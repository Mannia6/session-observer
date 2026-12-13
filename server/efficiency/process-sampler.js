/**
 * CPU and memory of running agent processes, read from /proc only (Linux and WSL).
 * Every interval is kept in memory for the live view; the database gets one row
 * per minute, provider and project.
 */
const fs = require("node:fs");
const path = require("node:path");
const os = require("node:os");
const { openDatabase } = require("./store");
const { createActivityDetector, readClaudeState } = require("./activity");

const DEFAULT_INTERVAL_S = 5;
const MIN_INTERVAL_S = 2;
const MAX_INTERVAL_S = 60;
const RETENTION_MS = 40 * 86_400_000;
const CLOCK_TICKS = 100; // USER_HZ, fixed for the /proc interface.

const clampInterval = (value) => {
  const seconds = Math.round(Number(value));
  return Number.isFinite(seconds) && seconds > 0 ? Math.min(MAX_INTERVAL_S, Math.max(MIN_INTERVAL_S, seconds)) : DEFAULT_INTERVAL_S;
};

function agentOf(argv) {
  const first = argv[0] || "";
  const base = path.basename(first.split(" ")[0]);
  if (base === "claude" || first.includes("/claude/versions/") || (base === "node" && /claude-code[/\\]cli\.js$/.test(argv[1] || ""))) return "claude";
  if (base === "codex" || base.startsWith("codex-") || first.includes("/.codex/packages/")
    || (base === "node" && /[/\\]@openai[/\\]codex[/\\]bin[/\\]codex/.test(argv[1] || ""))) return "codex";
  return null;
}

function createProcReader(root = "/proc") {
  const known = new Map(); // pid -> { start, agent, cwd, checkedAt }
  const text = (file) => fs.readFileSync(file, "utf8");
  return {
    supported: () => fs.existsSync(path.join(root, "stat")),
    openFiles(pid) {
      const directory = path.join(root, String(pid), "fd");
      try {
        return fs.readdirSync(directory).map((name) => {
          try { return fs.readlinkSync(path.join(directory, name)); } catch { return ""; }
        });
      } catch { return []; }
    },
    processes(now) {
      const uptime = Number(text(path.join(root, "uptime")).split(" ")[0]);
      const found = new Map();
      for (const name of fs.readdirSync(root)) {
        const pid = Number(name);
        if (!Number.isInteger(pid)) continue;
        try {
          const stat = text(path.join(root, name, "stat"));
          const fields = stat.slice(stat.lastIndexOf(")") + 2).split(" ");
          const start = Number(fields[19]);
          let info = known.get(pid);
          if (!info || info.start !== start) {
            const argv = text(path.join(root, name, "cmdline")).split("\0").filter(Boolean);
            info = { start, agent: agentOf(argv), cwd: "", checkedAt: 0 };
            known.set(pid, info);
          }
          found.set(pid, {
            pid, ppid: Number(fields[1]), start,
            ageSec: Math.max(0, uptime - start / CLOCK_TICKS),
            // Own time plus that of already finished children.
            cpu: (Number(fields[11]) + Number(fields[12]) + Number(fields[13]) + Number(fields[14])) / CLOCK_TICKS,
            rss: Number(fields[21]) * 4096,
            info,
            cwd() {
              if (now - info.checkedAt > 60_000) {
                info.checkedAt = now;
                try { info.cwd = fs.readlinkSync(path.join(root, name, "cwd")); } catch { info.cwd = ""; }
              }
              return info.cwd;
            },
          });
        } catch { /* The process ended while it was being read. */ }
      }
      for (const pid of known.keys()) if (!found.has(pid)) known.delete(pid);
      return found;
    },
    system() {
      const cpu = text(path.join(root, "stat")).split("\n")[0].trim().split(/\s+/).slice(1).map(Number);
      const total = cpu.slice(0, 8).reduce((sum, value) => sum + value, 0);
      const memory = text(path.join(root, "meminfo"));
      const kb = (key) => Number(new RegExp(`^${key}:\\s+(\\d+)`, "m").exec(memory)?.[1] || 0) * 1024;
      return { total: total / CLOCK_TICKS, idle: (cpu[3] + cpu[4]) / CLOCK_TICKS, memTotal: kb("MemTotal"), memUsed: kb("MemTotal") - kb("MemAvailable") };
    },
  };
}

// Each process belongs to the nearest agent above it. The monitor itself is left out.
function groupProcesses(processes, selfPid) {
  const owner = new Map();
  function find(pid, depth = 0) {
    if (owner.has(pid)) return owner.get(pid);
    const process = processes.get(pid);
    let result = null;
    if (process && pid !== selfPid && depth < 64) {
      const above = find(process.ppid, depth + 1);
      if (above === "monitor") result = above;
      else if (process.info.agent && above?.agent !== process.info.agent) result = { agent: process.info.agent, root: pid };
      else result = above;
    } else if (pid === selfPid) result = "monitor";
    owner.set(pid, result);
    return result;
  }
  for (const pid of processes.keys()) find(pid);
  return owner;
}

/** CPU seconds each process used since the previous reading. */
function cpuDeltas(current, previous) {
  const deltas = new Map();
  for (const [pid, process] of current) {
    const before = previous.get(pid);
    deltas.set(pid, before?.start === process.start ? process.cpu - before.cpu : process.ageSec <= process.elapsed + 1 ? process.cpu : 0);
  }
  // A finished child adds its whole time to its parent; take off what was already counted.
  for (const [pid, before] of previous) {
    if (current.get(pid)?.start === before.start) continue;
    let above = before.ppid;
    for (let depth = 0; depth < 64 && above > 1; depth += 1) {
      if (current.get(above)?.start === previous.get(above)?.start && current.has(above)) {
        deltas.set(above, deltas.get(above) - before.cpu);
        break;
      }
      above = previous.get(above)?.ppid;
    }
  }
  return deltas;
}

function createProcessSampler({ file, settingsFile, claudeSessionsDir, readClaudeLimits, reader = createProcReader(),
  clock = Date.now, selfPid = process.pid, cores = os.cpus().length, home = os.homedir() }) {
  let interval = DEFAULT_INTERVAL_S;
  try { interval = clampInterval(JSON.parse(fs.readFileSync(settingsFile, "utf8")).intervalSeconds); }
  catch { interval = clampInterval(process.env.OBSERVER_SAMPLE_INTERVAL_SECONDS); }
  let timer = null, db = null, previous = new Map(), system = null, lastAt = 0, minute = null, live = null, limitsSeen = "";
  let own = { at: clock(), usage: process.cpuUsage() };
  let prunedDay = 0;
  const detectActivity = createActivityDetector({ claudeSessionsDir, openFiles: (pid) => reader.openFiles?.(pid) || [] });

  function database() {
    if (db) return db;
    db = openDatabase(file);
    db.exec(`
      CREATE TABLE IF NOT EXISTS samples(minute INTEGER, provider TEXT, project TEXT, session TEXT, seconds REAL, cpuSec REAL,
        cpuMax REAL, rssSum REAL, rssMax INTEGER, processes INTEGER, n INTEGER, PRIMARY KEY(minute,provider,project,session)) WITHOUT ROWID;
      CREATE TABLE IF NOT EXISTS gaps(start INTEGER PRIMARY KEY, end INTEGER) WITHOUT ROWID;
      CREATE TABLE IF NOT EXISTS quota(provider TEXT, window TEXT, t INTEGER, used REAL, reset INTEGER, PRIMARY KEY(provider,window,t)) WITHOUT ROWID;
    `);
    return db;
  }

  function flush() {
    if (!minute?.rows.size) return;
    const insert = database().prepare(`INSERT INTO samples VALUES(?,?,?,?,?,?,?,?,?,?,?) ON CONFLICT(minute,provider,project,session) DO UPDATE SET
      seconds=samples.seconds+excluded.seconds, cpuSec=samples.cpuSec+excluded.cpuSec, cpuMax=max(samples.cpuMax,excluded.cpuMax),
      rssSum=samples.rssSum+excluded.rssSum, rssMax=max(samples.rssMax,excluded.rssMax), processes=max(samples.processes,excluded.processes), n=samples.n+excluded.n`);
    for (const row of minute.rows.values()) {
      insert.run(minute.start, row.provider, row.project, row.session, row.seconds, row.cpuSec, row.cpuMax, row.rssSum, row.rssMax, row.processes, row.n);
    }
    minute.rows.clear();
  }

  function record(group, seconds) {
    const key = JSON.stringify([group.provider, group.project, group.session]);
    const row = minute.rows.get(key) || { ...group, seconds: 0, cpuSec: 0, cpuMax: 0, rssSum: 0, rssMax: 0, processes: 0, n: 0 };
    const percent = seconds > 0 ? (group.cpuSec / seconds) * 100 : 0;
    Object.assign(row, { seconds: row.seconds + seconds, cpuSec: row.cpuSec + group.cpuSec, cpuMax: Math.max(row.cpuMax, percent),
      rssSum: row.rssSum + group.rss, rssMax: Math.max(row.rssMax, group.rss), processes: Math.max(row.processes, group.processes), n: row.n + 1 });
    minute.rows.set(key, row);
  }

  // Claude Code keeps no quota history, so each new value of the status line file is stored.
  function sampleClaudeQuota() {
    const limits = readClaudeLimits?.();
    const signature = JSON.stringify(limits || null);
    if (!limits || signature === limitsSeen) return;
    limitsSeen = signature;
    const insert = database().prepare("INSERT OR IGNORE INTO quota VALUES('claude',?,?,?,?)");
    for (const window of ["fiveHour", "week"]) {
      const value = limits[window];
      if (value) insert.run(window, Date.parse(value.capturedAt), value.usedPercent, Date.parse(value.resetsAt));
    }
  }

  // Claude Code names the session of each running process; a shared Codex daemon does not.
  function claudeSession(pid) {
    return String(readClaudeState(claudeSessionsDir, pid)?.sessionId || "").slice(0, 80);
  }

  function sample() {
    const now = clock();
    const elapsed = lastAt ? (now - lastAt) / 1000 : 0;
    const gap = lastAt && elapsed > Math.max(interval * 3, interval + 30);
    const processes = reader.processes(now);
    for (const process of processes.values()) process.elapsed = elapsed;
    const owner = groupProcesses(processes, selfPid);
    const deltas = elapsed ? cpuDeltas(processes, previous) : new Map();
    const machine = reader.system();
    const agents = new Map(), groups = new Map(), sessions = new Map();
    const usable = (directory) => directory && directory !== "/" && directory !== home;
    for (const [pid, process] of processes) {
      const belongs = owner.get(pid);
      if (!belongs || belongs === "monitor") continue;
      const root = processes.get(belongs.root);
      let session = "", project = "";
      if (belongs.agent === "claude") {
        if (!sessions.has(belongs.root)) sessions.set(belongs.root, claudeSession(belongs.root));
        session = sessions.get(belongs.root);
        project = [root.cwd(), process.cwd()].find(usable) || "";
      } else {
        // The daemon starts in the home directory; its commands run in the project.
        for (let at = process; at && !project; at = at.pid === belongs.root ? null : processes.get(at.ppid)) {
          if (usable(at.cwd())) project = at.cwd();
        }
      }
      const cpuSec = Math.max(0, deltas.get(pid) || 0);
      const key = JSON.stringify([belongs.agent, project, session]);
      const group = groups.get(key) || { provider: belongs.agent, project, session, cpuSec: 0, rss: 0, processes: 0, longestSec: 0, cpuTotalSec: 0 };
      group.cpuSec += cpuSec;
      group.rss += process.rss;
      group.processes += 1;
      group.longestSec = Math.max(group.longestSec, process.ageSec);
      group.cpuTotalSec += process.cpu;
      groups.set(key, group);
      const agent = agents.get(belongs.agent) || { provider: belongs.agent, cpuSec: 0, rssBytes: 0, processes: 0, longestRunSec: 0, cpuTotalSec: 0 };
      agent.cpuSec += cpuSec;
      agent.rssBytes += process.rss;
      agent.processes += 1;
      agent.longestRunSec = Math.max(agent.longestRunSec, process.ageSec);
      agent.cpuTotalSec += process.cpu;
      agents.set(belongs.agent, agent);
    }

    const busy = system ? machine.total - machine.idle - (system.total - system.idle) : 0;
    const total = system ? machine.total - system.total : 0;
    const systemCpu = total > 0 ? Math.min(100, Math.max(0, (busy / total) * 100)) : null;

    if (gap) {
      // The timer did not fire: the computer or the WSL machine was asleep.
      database().prepare("INSERT OR REPLACE INTO gaps VALUES(?,?)").run(lastAt, now);
    }
    const minuteStart = now - (now % 60_000);
    if (!minute) minute = { start: minuteStart, rows: new Map() };
    else if (minute.start !== minuteStart) { flush(); minute.start = minuteStart; }
    if (elapsed && !gap) {
      for (const group of groups.values()) record(group, elapsed);
      // Machine CPU is stored in the same unit as the groups: CPU seconds.
      record({ provider: "system", project: "", session: "", cpuSec: ((systemCpu || 0) / 100) * cores * elapsed, rss: machine.memUsed, processes: processes.size }, elapsed);
    }
    sampleClaudeQuota();
    const day = Math.floor(now / 86_400_000);
    if (day !== prunedDay) {
      prunedDay = day;
      for (const [table, column] of [["samples", "minute"], ["gaps", "end"], ["quota", "t"]]) {
        database().prepare(`DELETE FROM ${table} WHERE ${column}<?`).run(now - RETENTION_MS);
      }
    }

    const usage = process.cpuUsage(), ownSeconds = (now - own.at) / 1000;
    const ownCpu = ownSeconds > 0 ? (usage.user + usage.system - own.usage.user - own.usage.system) / 1e6 / ownSeconds * 100 : null;
    own = { at: now, usage };
    live = {
      sampledAt: now,
      measuredSeconds: gap ? null : elapsed || null,
      system: { cpuPercent: systemCpu, cores, memUsedBytes: machine.memUsed, memTotalBytes: machine.memTotal },
      agents: [...agents.values()].map(({ cpuSec, ...agent }) => ({
        ...agent,
        // Share of one core; several busy cores exceed 100.
        cpuPercent: elapsed && !gap ? (cpuSec / elapsed) * 100 : null,
        projects: [...new Set([...groups.values()].filter((group) => group.provider === agent.provider && group.project).map((group) => group.project))],
      })),
      activity: detectActivity(processes, owner, now),
      monitor: { cpuPercent: ownCpu, rssBytes: process.memoryUsage().rss },
    };
    previous = processes;
    system = machine;
    lastAt = now;
    return live;
  }

  function schedule() {
    clearInterval(timer);
    timer = setInterval(() => {
      try { sample(); } catch (error) { console.warn(`[efficiency] Sampling failed: ${error.message}`); }
    }, interval * 1000);
    timer.unref?.();
  }

  return {
    sample,
    start() {
      if (!reader.supported()) return;
      try { sample(); } catch (error) { console.warn(`[efficiency] Sampling failed: ${error.message}`); }
      schedule();
    },
    setInterval(value) {
      const next = clampInterval(value);
      fs.mkdirSync(path.dirname(settingsFile), { recursive: true });
      fs.writeFileSync(settingsFile, JSON.stringify({ intervalSeconds: next }), { mode: 0o600 });
      interval = next;
      if (timer) schedule();
      return next;
    },
    state: () => ({ supported: reader.supported(), intervalSeconds: interval, limits: { min: MIN_INTERVAL_S, max: MAX_INTERVAL_S }, live }),
    close() {
      clearInterval(timer);
      try { flush(); db?.close(); } catch { /* Shutting down. */ }
      db = null;
    },
  };
}

module.exports = { createProcessSampler, createProcReader, groupProcesses, cpuDeltas, agentOf, clampInterval };
