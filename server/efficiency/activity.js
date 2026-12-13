/**
 * What each running agent says it is doing, for the live view. A running process
 * or a recent write is never enough: Claude Code must report its own status, and
 * a Codex log held open by a running process must contain an unfinished turn.
 *
 * States: "working", "waiting" (for the user), "unverified". Idle sessions are not listed.
 * A confirmed state that turns unverified is kept for GRACE_MS, so that a short
 * command does not make the live view blink. This affects the live view only.
 */
const fs = require("node:fs");
const path = require("node:path");

const CHUNK = 1 << 20;
const GRACE_MS = 30_000;
const TURN_MARKER = Buffer.from('"type":"task_started"');
const CLAUDE_STATES = { busy: "working", waiting: "waiting", idle: null, shell: null };
const ROLLOUT = /rollout-[^/\\]*([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\.jsonl$/;

function readClaudeState(directory, pid) {
  try { return JSON.parse(fs.readFileSync(path.join(directory, `${pid}.json`), "utf8")); }
  catch { return null; }
}

function readAt(fd, start, end) {
  const buffer = Buffer.alloc(end - start);
  return buffer.subarray(0, fs.readSync(fd, buffer, 0, buffer.length, start));
}

// Offset of the line with the last turn start; earlier history cannot change the state.
function lastTurnStart(fd, size) {
  for (let end = size; end > 0; end -= CHUNK) {
    const start = Math.max(0, end - CHUNK);
    const at = readAt(fd, start, Math.min(size, end + TURN_MARKER.length)).lastIndexOf(TURN_MARKER);
    if (at < 0) continue;
    const head = Math.max(0, start + at - 500);
    return head + readAt(fd, head, start + at).lastIndexOf(10) + 1;
  }
  return size;
}

function codexLine(state, line) {
  const relevant = line.includes('"type":"task_') || line.includes('"type":"turn_') || line.includes("request_user_input")
    || line.includes("require_escalated") || (state.pending.size && line.includes("_call_output"));
  if (!relevant) return;
  let record;
  try { record = JSON.parse(line); } catch { return; }
  const p = record.payload || {};
  if (record.type === "turn_context") {
    state.cwd = String(p.cwd || "") || state.cwd;
    state.approval = p.approval_policy;
  } else if (record.type === "event_msg") {
    if (p.type === "task_started") state.turn = Date.parse(record.timestamp);
    else if (p.type === "task_complete" || p.type === "turn_aborted") state.turn = null;
    else return;
    state.pending.clear();
  } else if (record.type === "response_item") {
    const type = p.type || "";
    if (type.endsWith("_call_output")) state.pending.delete(p.call_id);
    else if (type.endsWith("_call") && p.call_id) {
      if (p.name === "request_user_input") state.pending.set(p.call_id, "user");
      // Such a call may sit at an approval prompt, which the log does not record.
      else if (state.approval !== "never" && `${p.arguments || ""}${p.input || ""}`.includes("require_escalated")) {
        state.pending.set(p.call_id, "approval");
      }
    }
  }
}

// Reads only what was appended since the previous call.
function followRollout(cache, file) {
  const fd = fs.openSync(file, "r");
  try {
    const { size } = fs.fstatSync(fd);
    let state = cache.get(file);
    if (!state || size < state.offset) {
      state = { offset: lastTurnStart(fd, size), turn: null, cwd: "", approval: "", pending: new Map() };
      cache.set(file, state);
    }
    let rest = Buffer.alloc(0);
    for (let at = state.offset; at < size; at += CHUNK) {
      const data = Buffer.concat([rest, readAt(fd, at, Math.min(size, at + CHUNK))]);
      let from = 0;
      for (let end = data.indexOf(10); end >= 0; end = data.indexOf(10, from)) {
        codexLine(state, data.toString("utf8", from, end));
        from = end + 1;
      }
      state.offset += from;
      rest = data.subarray(from);
    }
    return state;
  } finally { fs.closeSync(fd); }
}

function codexState(rollout, processStartedAt) {
  if (!rollout.turn) return null;
  // A turn older than the process that holds the log was cut off and never closed.
  if (rollout.turn < processStartedAt - 5000) return "unverified";
  const pending = [...rollout.pending.values()];
  if (pending.includes("user")) return "waiting";
  return pending.length ? "unverified" : "working";
}

/** `processes` and `owner` come from the sampler's reading of /proc. */
function createActivityDetector({ claudeSessionsDir, openFiles }) {
  const rollouts = new Map();
  let confirmed = new Map();
  return function detect(processes, owner, now) {
    const found = [];
    const held = new Set();
    const kept = new Map();
    const add = (process, entry) => {
      const key = `${entry.provider}:${entry.session}:${process.start}`;
      let { state } = entry;
      if (state !== "unverified") kept.set(key, { state, at: now });
      else {
        const last = confirmed.get(key);
        if (last && now - last.at <= GRACE_MS) {
          kept.set(key, last);
          // Codex leaves "waiting" for "unverified" only after its question was answered.
          state = entry.provider === "codex" ? "working" : last.state;
        }
      }
      found.push({ ...entry, state });
    };
    for (const [pid, process] of processes) {
      const agent = process.info.agent;
      if (!agent || owner.get(pid) === "monitor") continue;
      if (agent === "claude") {
        const session = readClaudeState(claudeSessionsDir, pid);
        // A file left behind by an earlier process with the same number says nothing.
        if (!session || (session.procStart && Number(session.procStart) !== process.start)) continue;
        const state = Object.hasOwn(CLAUDE_STATES, session.status) ? CLAUDE_STATES[session.status] : "unverified";
        if (state) add(process, { provider: "claude", session: String(session.sessionId || ""), cwd: String(session.cwd || ""), state });
        continue;
      }
      for (const file of openFiles(pid)) {
        const id = ROLLOUT.exec(file)?.[1];
        if (!id || held.has(file)) continue;
        held.add(file);
        try {
          const rollout = followRollout(rollouts, file);
          const state = codexState(rollout, now - process.ageSec * 1000);
          if (state) add(process, { provider: "codex", session: id, cwd: rollout.cwd, state });
        } catch { /* The log was removed while being read. */ }
      }
    }
    for (const file of rollouts.keys()) if (!held.has(file)) rollouts.delete(file);
    // A session that was not listed this time is over: nothing of it is kept.
    confirmed = kept;
    return found;
  };
}

module.exports = { createActivityDetector, readClaudeState };
