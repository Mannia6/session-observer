const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const test = require("node:test");

const { createState, extractRecord, emptyFacts, resetFromMessage } = require("../server/efficiency/extract");
const { createStore } = require("../server/efficiency/store");
const { aggregate, quotaUsage } = require("../server/efficiency/aggregate");
const { createEfficiencyQuery, parseEfficiencyQuery } = require("../server/efficiency/service");
const { createProcessSampler, cpuDeltas, agentOf } = require("../server/efficiency/process-sampler");

const MINUTE = 60_000, HOUR = 60 * MINUTE;
const BASE = Date.parse("2026-12-10T08:00:00.000Z");
const iso = (seconds) => new Date(BASE + seconds * 1000).toISOString();
const temp = () => fs.mkdtempSync(path.join(os.tmpdir(), "efficiency-"));

const codex = {
  meta: (id, extra = {}, t = 0) => ({ timestamp: iso(t), type: "session_meta", payload: { id, session_id: id, cwd: "/work/app", ...extra } }),
  context: (t, model = "gpt-test", effort = "high") => ({ timestamp: iso(t), type: "turn_context", payload: { model, effort, cwd: "/work/app" } }),
  event: (t, payload) => ({ timestamp: iso(t), type: "event_msg", payload }),
  item: (t, payload) => ({ timestamp: iso(t), type: "response_item", payload }),
  usage: (t, id, usage = {}) => ({ timestamp: iso(t), type: "token_usage_record",
    payload: { response_id: id, usage: { input_tokens: 100, cached_input_tokens: 80, output_tokens: 10, reasoning_output_tokens: 4, ...usage } } }),
  limits: (t, used, reset, total) => ({ timestamp: iso(t), type: "event_msg", payload: { type: "token_count",
    info: total == null ? null : { total_token_usage: { total_tokens: total }, last_token_usage: { input_tokens: 50, cached_input_tokens: 40, output_tokens: 5 } },
    rate_limits: { limit_id: "codex", primary: { used_percent: used, window_minutes: 300, resets_at: reset } } } }),
};
const claude = {
  prompt: (t, text = "do it") => ({ type: "user", timestamp: iso(t), sessionId: "c1", cwd: "/work/app", message: { content: text } }),
  sent: (t) => ({ type: "api-request", timestamp: iso(t) }),
  answer: (t, id, content, extra = {}) => ({ type: "assistant", timestamp: iso(t), requestId: id, effort: "medium", cwd: "/work/app",
    message: { model: "claude-test", content, stop_reason: extra.stop || "tool_use",
      usage: { input_tokens: 2, cache_read_input_tokens: 900, cache_creation_input_tokens: 100, output_tokens: extra.output || 50 } } }),
  result: (t, id, details) => ({ type: "user", timestamp: iso(t), message: { content: [{ type: "tool_result", tool_use_id: id }] }, toolUseResult: details }),
  duration: (t, ms) => ({ type: "system", subtype: "turn_duration", timestamp: iso(t), durationMs: ms, uuid: `d${t}` }),
};

function extract(provider, records, file = "/logs/session.jsonl") {
  const state = createState(file, provider), facts = emptyFacts();
  for (const record of records) extractRecord(record, state, facts);
  return facts;
}

const writeLines = (file, records) => {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.appendFileSync(file, records.map((record) => `${JSON.stringify(record)}\n`).join(""));
};

function fixture() {
  const root = temp();
  const records = () => fs.readdirSync(path.join(root, "logs"), { recursive: true })
    .filter((name) => name.endsWith(".jsonl"))
    .map((name) => {
      const file = path.join(root, "logs", name), stat = fs.statSync(file);
      return { file, size: stat.size, mtimeMs: stat.mtimeMs, signature: `${stat.size}:${stat.mtimeMs}`, format: "jsonl",
        sourceType: name.startsWith("claude") ? "claude" : "codex" };
    });
  const store = () => createStore({ file: path.join(root, "efficiency.sqlite"), listFiles: records, budgetMs: Infinity });
  return { root, store, log: (name) => path.join(root, "logs", name) };
}

const report = (facts, extra = {}) => aggregate({ facts: { requests: [], spans: [], quota: [], hits: [], titles: [], ...facts },
  from: BASE, to: BASE + HOUR, ...extra });
const request = (start, end, extra = {}) => ({ provider: "codex", session: "s1", agent: "s1", sub: 0, project: "/work/app", model: "gpt-test",
  effort: "high", start: start == null ? null : BASE + start * 1000, end: BASE + end * 1000, quality: "derived", origin: "record",
  afterCheck: 0, input: 10, cacheRead: 90, cacheWrite: 0, output: 5, reasoning: 1, ...extra });
const work = (kind, start, end, extra = {}) => ({ provider: "codex", session: "s1", agent: "s1", sub: 0, project: "/work/app", model: "gpt-test",
  effort: "high", kind, name: "", quality: "measured", checks: 0, done: 1, start: BASE + start * 1000, end: BASE + end * 1000, ...extra });

test("codex: a request is counted per response, never by adding cumulative totals", () => {
  const facts = extract("codex", [
    codex.meta("s1"), codex.context(1),
    codex.event(2, { type: "task_started", turn_id: "t1" }),
    codex.item(12, { type: "reasoning" }),
    codex.usage(20, "r1", { input_tokens: 100, cached_input_tokens: 70, cache_write_input_tokens: 10 }),
    codex.limits(20, 10, 4000, 5000),
    codex.event(21, { type: "task_complete", turn_id: "t1", duration_ms: 19000 }),
  ]);
  assert.equal(facts.requests.length, 1, "the token_count after a usage record adds nothing");
  const [row] = facts.requests;
  assert.deepEqual([row.input, row.cacheRead, row.cacheWrite, row.output, row.reasoning], [20, 70, 10, 10, 4]);
  assert.deepEqual([row.start, row.end, row.model, row.effort], [BASE + 2000, BASE + 20000, "gpt-test", "high"]);
  assert.equal(row.quality, "derived");
  assert.equal(facts.spans.filter((span) => span.kind === "turn" && span.done).length, 1);
});

test("codex: without usage records repeated token_count totals count once", () => {
  const facts = extract("codex", [codex.meta("s1"), codex.context(1),
    codex.limits(2, 1, 4000, 100), codex.limits(3, 1, 4000, 100), codex.limits(4, 2, 4000, 200)]);
  assert.equal(facts.requests.length, 2);
  assert.ok(facts.requests.every((row) => row.origin === "count"));
});

test("codex: waiting and status checks are separated from local work", () => {
  const facts = extract("codex", [
    codex.meta("s1"), codex.context(1),
    codex.item(2, { type: "custom_tool_call", name: "exec", call_id: "a", input: "await tools.write_stdin({session_id: 3, chars: ''})" }),
    codex.item(32, { type: "custom_tool_call_output", call_id: "a" }),
    codex.item(33, { type: "function_call", name: "wait", call_id: "b", arguments: "{}" }),
    codex.item(93, { type: "function_call_output", call_id: "b" }),
    codex.usage(100, "r1"),
    codex.event(3700, { type: "item_completed", item: { type: "CommandExecution", id: "cmd" }, started_at_ms: BASE + 1000, completed_at_ms: BASE + 3_600_000 }),
  ]);
  const calls = facts.spans.filter((span) => span.kind === "wait");
  assert.deepEqual(calls.map((span) => [span.check, (span.end - span.start) / 1000]), [[1, 30], [1, 60]]);
  const process = facts.spans.find((span) => span.kind === "process");
  assert.equal(process.end - process.start, 3_599_000, "an hour long test run is kept whole");
  assert.equal(facts.requests[0].afterCheck, 0);
});

test("claude: repeated usage lines are one request and the send time makes it measured", () => {
  const facts = extract("claude", [
    claude.prompt(0), claude.sent(1),
    claude.answer(5, "q1", [{ type: "thinking" }], { output: 20 }),
    claude.answer(8, "q1", [{ type: "tool_use", id: "bash", name: "Bash", input: { command: "npm test" } }], { output: 60 }),
    claude.result(68, "bash", {}),
    claude.answer(70, "q2", [{ type: "text" }], { stop: "end_turn" }),
    claude.duration(71, 71_000),
  ], "/logs/c1.jsonl");
  assert.deepEqual(facts.requests.map((row) => row.key), ["claude|q1", "claude|q1", "claude|q2"]);
  assert.equal(facts.requests[0].quality, "measured");
  assert.equal(facts.requests[0].start, BASE + 1000);
  assert.equal(facts.requests[2].quality, "derived");
  const bash = facts.spans.find((span) => span.name === "Bash");
  assert.deepEqual([bash.kind, bash.quality, bash.end - bash.start], ["process", "derived", 60_000]);
});

test("claude: hours between an answer and the next wake-up are not one turn", () => {
  const facts = extract("claude", [
    claude.prompt(0), claude.answer(5, "q1", [{ type: "text" }], { stop: "end_turn" }),
    claude.sent(7200), claude.answer(7210, "q2", [{ type: "text" }], { stop: "end_turn" }),
  ], "/logs/c1.jsonl");
  const turns = facts.spans.filter((span) => span.kind === "turn");
  assert.ok(turns.every((span) => span.end - span.start <= 10_000), JSON.stringify(turns));
});

test("claude: a limit message gives the reset time", () => {
  const reset = resetFromMessage("You've hit your 5-hour limit · resets 11:40am (Europe/Prague)", BASE);
  assert.equal(new Date(reset).toISOString(), "2026-12-10T10:40:00.000Z");
  assert.equal(resetFromMessage("Something else", BASE), null);
});

test("overlapping sessions and subagents are counted once in wall time", () => {
  const data = report({ requests: [
    request(0, 100), request(50, 150, { session: "s2", agent: "s2" }),
    request(60, 90, { agent: "child", sub: 1 }),
  ], spans: [work("process", 80, 200), work("process", 90, 210, { session: "s2", agent: "s2" })] });
  const [provider] = data.providers;
  assert.equal(provider.modelMs, 150_000);
  assert.equal(provider.modelSummedMs, 230_000);
  assert.equal(provider.localMs, 130_000);
  assert.equal(provider.overlapMs, 70_000);
  assert.equal(provider.activeMs, 210_000);
  assert.equal(provider.sessions, 2);
  assert.equal(provider.subagents, 1);
  assert.equal(provider.requests, 3);
});

test("unexplained time inside a turn and idle time between turns are separate", () => {
  const data = report({ requests: [request(0, 10), request(1000, 1010)],
    spans: [work("turn", 0, 100), work("user", 20, 50), work("turn", 1000, 1010)] });
  const [provider] = data.providers;
  assert.equal(provider.unknownMs, 60_000, "90 s without a record minus 30 s of waiting for the person");
  assert.equal(provider.idleMs, 930_000);
});

test("sleep of the computer is taken out of every interval", () => {
  const data = report({ requests: [], spans: [work("process", 0, 1000)] },
    { samples: { samples: [], quota: [], gaps: [{ start: BASE + 100_000, end: BASE + 900_000 }] } });
  assert.equal(data.providers[0].processMs, 200_000);
  assert.equal(data.sleepMs, 800_000);
});

test("missing data is null, not zero", () => {
  const data = report({ requests: [request(null, 10, { reasoning: null, input: 0, cacheRead: 0 })] });
  const codexRow = data.providers.find((row) => row.provider === "codex");
  assert.equal(codexRow.modelMs, null);
  assert.equal(codexRow.tokens.reasoning, null);
  assert.equal(codexRow.tokens.cacheShare, null);
  assert.equal(codexRow.quota.fiveHour.consumed, null);
  assert.equal(codexRow.quota.week.perHour, null);
  assert.equal(data.load.rows[0].codex, null);
});

test("quota: a reset starts again from zero and stale values do not count twice", () => {
  const five = 5 * HOUR;
  const sample = (t, used, reset) => ({ t: BASE + t * MINUTE, used, reset: BASE + reset });
  const usage = quotaUsage([
    sample(-10, 40, five), sample(1, 45, five), sample(2, 41, five), sample(30, 60, five + 30_000),
    // The window resets early and both values keep arriving from parallel sessions.
    sample(40, 5, five + HOUR), sample(41, 60, five), sample(50, 12, five + HOUR),
  ], "fiveHour", BASE, BASE + HOUR);
  assert.equal(usage.consumed, 20 + 12);
  assert.equal(usage.partial, false);
});

test("quota with a history that starts inside the range is a lower bound", () => {
  const day = 24 * HOUR;
  const sample = { t: BASE + 30 * MINUTE, used: 40, reset: BASE + 3 * day };
  const usage = quotaUsage([sample], "week", BASE, BASE + HOUR);
  assert.deepEqual([usage.consumed, usage.partial], [null, true]);
  const fresh = quotaUsage([{ t: BASE + 30 * MINUTE, used: 40, reset: BASE + 5 * HOUR + 10 * MINUTE }], "fiveHour", BASE, BASE + HOUR);
  assert.deepEqual([fresh.consumed, fresh.partial, fresh.since], [40, true, BASE + 10 * MINUTE]);
});

test("a narrowed filter does not attribute the account quota", () => {
  const facts = { requests: [request(0, 10)], quota: [{ provider: "codex", window: "week", t: BASE + 5000, used: 3, reset: BASE + 7 * 24 * HOUR }] };
  assert.equal(report(facts).providers[0].quota.week.consumed, 3);
  const narrowed = report(facts, { filters: { model: "gpt-test" } }).providers[0];
  assert.equal(narrowed.quota.week.consumed, null);
  assert.ok(narrowed.quota.week.points.length);
  assert.equal(narrowed.unknownMs, null);
});

test("store reads only the appended part, keeps history and survives a restart", async () => {
  const { store, log } = fixture();
  const file = log("codex.jsonl");
  writeLines(file, [codex.meta("s1"), codex.context(1), codex.usage(10, "r1")]);
  await store().ingest();
  // A line still being written is left for the next pass.
  fs.appendFileSync(file, JSON.stringify(codex.usage(20, "r2")).slice(0, 40));
  await store().ingest();
  assert.equal(store().read(BASE, BASE + HOUR).requests.length, 1);
  fs.appendFileSync(file, `${JSON.stringify(codex.usage(20, "r2")).slice(40)}\n`);
  await store().ingest();
  const rows = store().read(BASE, BASE + HOUR).requests;
  assert.equal(rows.length, 2);
  assert.ok(rows.every((row) => row.model === "gpt-test" && row.effort === "high"), "context survives in the saved state");
  fs.unlinkSync(file);
  await store().ingest();
  assert.equal(store().read(BASE, BASE + HOUR).requests.length, 2);
});

test("store counts history copied into a forked or subagent log once", async () => {
  const { store, log } = fixture();
  writeLines(log("codex-a.jsonl"), [codex.meta("s1"), codex.context(1), codex.usage(10, "r1")]);
  writeLines(log("codex-b.jsonl"), [codex.meta("child", { session_id: "s1", parent_thread_id: "s1", subagent_history_start_ordinal: 5 }, 30),
    { ...codex.usage(10, "r1"), ordinal: 1 }, { ...codex.context(31), ordinal: 5 }, { ...codex.usage(40, "r2"), ordinal: 6 }]);
  await store().ingest();
  const rows = store().read(BASE, BASE + HOUR).requests.sort((a, b) => a.end - b.end);
  assert.deepEqual(rows.map((row) => [row.agent, row.sub]), [["s1", 0], ["child", 1]]);
});

test("a rewritten log is read again from the start without duplicates", async () => {
  const { store, log } = fixture();
  const file = log("codex.jsonl");
  writeLines(file, [codex.meta("s1"), codex.context(1), codex.usage(10, "r1"), codex.usage(11, "r2")]);
  await store().ingest();
  fs.unlinkSync(file);
  writeLines(file, [codex.meta("s1"), codex.context(1), codex.usage(10, "r1")]);
  await store().ingest();
  assert.equal(store().read(BASE, BASE + HOUR).requests.length, 2);
});

test("query combines logs with sampled data and validates its input", async () => {
  const { root, store, log } = fixture();
  writeLines(log("claude.jsonl"), [claude.prompt(0), claude.sent(1), claude.answer(9, "q1", [{ type: "text" }], { stop: "end_turn" })]);
  const query = createEfficiencyQuery({ store: store(), samplesFile: path.join(root, "none.sqlite"), clock: () => BASE + HOUR });
  const data = await query({ range: "5h" });
  assert.equal(data.status, "ready");
  assert.equal(data.providers.find((row) => row.provider === "claude").requests, 1);
  assert.deepEqual(data.options.efforts, ["medium"]);
  assert.throws(() => parseEfficiencyQuery(new URLSearchParams("range=2y")), RangeError);
  assert.throws(() => parseEfficiencyQuery(new URLSearchParams("range=custom&from=x")), RangeError);
  assert.throws(() => parseEfficiencyQuery(new URLSearchParams("provider=other")), RangeError);
});

test("agent processes are recognised", () => {
  assert.equal(agentOf(["claude", "--resume"]), "claude");
  assert.equal(agentOf(["/home/u/.local/share/claude/versions/2.1.0"]), "claude");
  assert.equal(agentOf(["/home/u/.codex/packages/x/bin/codex", "app-server"]), "codex");
  assert.equal(agentOf(["codex-linux-sandbox"]), "codex");
  assert.equal(agentOf(["node", "server.js"]), null);
  assert.equal(agentOf(["vim", "/home/u/.claude/CLAUDE.md"]), null);
});

test("CPU of a finished child is counted once", () => {
  const process = (ppid, cpu, start = 1) => ({ ppid, cpu, start, ageSec: 100, elapsed: 5 });
  const before = new Map([[10, process(1, 4)], [11, process(10, 3)]]);
  // The child used two more seconds and was reaped: its 5 s are now part of the parent.
  const after = new Map([[10, process(1, 4 + 0.5 + 5)]]);
  assert.equal(cpuDeltas(after, before).get(10), 2.5);
});

test("sampler groups processes, excludes itself, records sleep gaps and survives restart", () => {
  const root = temp();
  let now = BASE, tick = 0;
  const table = () => new Map([
    [1, { pid: 1, ppid: 0, cpu: 0, argv: ["init"] }],
    [10, { pid: 10, ppid: 1, cpu: tick * 1, argv: ["claude"], cwd: "/work/app" }],
    [11, { pid: 11, ppid: 10, cpu: tick * 2, argv: ["bash"], cwd: "/work/app" }],
    [20, { pid: 20, ppid: 11, cpu: tick * 4, argv: ["node", "server.js"], cwd: "/work/app" }],
  ].map(([pid, row]) => [pid, { ...row, start: 1, ageSec: 500, rss: 1000, info: { agent: agentOf(row.argv) }, cwd: () => row.cwd || "" }]));
  const reader = { supported: () => true, processes: () => table(), system: () => ({ total: tick * 20, idle: tick * 10, memTotal: 100, memUsed: 40 }) };
  const options = { file: path.join(root, "samples.sqlite"), settingsFile: path.join(root, "settings.json"),
    claudeSessionsDir: root, reader, clock: () => now, selfPid: 20, cores: 4, home: "/home/u",
    readClaudeLimits: () => ({ fiveHour: { usedPercent: 12, resetsAt: iso(18000), capturedAt: iso(0) }, week: null }) };
  let sampler = createProcessSampler(options);
  const step = (ms) => { now += ms; tick += 1; return sampler.sample(); };
  sampler.sample();
  const live = step(5000);
  const agent = live.agents[0];
  assert.deepEqual([agent.provider, agent.processes, agent.rssBytes, agent.cpuPercent], ["claude", 2, 2000, 60]);
  assert.deepEqual(agent.projects, ["/work/app"]);
  assert.equal(live.system.cpuPercent, 50);
  const woken = step(600_000);
  assert.equal(woken.agents[0].cpuPercent, null, "no rate across a sleep");
  step(5000);
  assert.equal(sampler.setInterval(1), 2);
  sampler.close();
  sampler = createProcessSampler(options);
  assert.equal(sampler.state().intervalSeconds, 2);
  sampler.sample();
  step(2000);
  sampler.close();

  const { openDatabase } = require("../server/efficiency/store");
  const db = openDatabase(options.file);
  assert.equal(db.prepare("SELECT count(*) n FROM gaps").get().n, 1);
  assert.equal(db.prepare("SELECT sum(cpuSec) n FROM samples WHERE provider='claude'").get().n, 9);
  assert.equal(db.prepare("SELECT count(*) n FROM quota").get().n, 1);
  db.close();
});
