const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const os = require("os");
const path = require("path");
const core = require("../shared/observer-core");
const { createWorkReport } = require("../server/work-report");

const parsers = { parseCodexLineToEvent: core.parseCodexLineToEvent, parseClaudeCodeLineToEvent: core.parseClaudeCodeLineToEvent };
const base = Date.parse("2026-01-05T09:00:00Z");
const stamp = (seconds) => new Date(base + seconds * 1000).toISOString();
const relative = (segments) => segments.map(([from, to, tokens, turn]) => [(from - base) / 1000, (to - base) / 1000, tokens, turn]);

function setup(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "monitor-work-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const files = [];
  const write = (sourceType, name, rows) => {
    const folder = path.join(dir, sourceType === "codex" ? ".codex/sessions" : ".claude/projects/p");
    fs.mkdirSync(folder, { recursive: true });
    const file = path.join(folder, name);
    fs.writeFileSync(file, rows.map((row) => JSON.stringify(row)).join("\n") + "\n");
    const { size, mtimeMs } = fs.statSync(file);
    files.push({ file, size, mtimeMs, signature: `${file}:${size}:${mtimeMs}`, sourceType, format: "jsonl" });
  };
  const report = () => createWorkReport({ listFiles: () => files, parsers, cacheFile: path.join(dir, "cache.json") })();
  return { dir, files, write, report };
}

test("codex: a tool counts for its recorded run time only, waiting for the user never", (t) => {
  const { write, report } = setup(t);
  const event = (seconds, payload) => ({ timestamp: stamp(seconds), type: "event_msg", payload });
  const item = (seconds, payload) => ({ timestamp: stamp(seconds), type: "response_item", payload });
  write("codex", "rollout-a.jsonl", [
    { timestamp: stamp(0), type: "session_meta", payload: { id: "a", cwd: "/p" } },
    event(1, { type: "task_started" }),
    item(5, { type: "function_call", call_id: "1", name: "exec", arguments: "{}" }),
    // Approved late: 30 minutes passed, the command itself ran 20.
    item(5 + 1800, { type: "function_call_output", call_id: "1", output: "Wall time: 1200 seconds\nOutput: done" }),
    item(1810, { type: "function_call", call_id: "2", name: "exec", arguments: "{}" }),
    item(3000, { type: "function_call_output", call_id: "2", output: "no duration here" }),
    event(3001, { type: "task_complete" }),
    event(3010, { type: "task_started" }),
    event(3020, { type: "task_complete" }),
  ]);
  const [session] = report().sessions;
  assert.equal(session.cwd, "/p");
  assert.deepEqual(relative(session.segments).map(([from, to, , turn]) => [from, to, turn]),
    [[1, 5, 1], [605, 1810, 0], [3000, 3001, 0], [3010, 3020, 1]]);
});

test("claude: forked history is counted once and results are cached", (t) => {
  const { write, report, dir } = setup(t);
  const rows = (sessionId) => [
    { type: "user", timestamp: stamp(0), sessionId, cwd: "/p", uuid: "u1", message: { role: "user", content: "otázka" } },
    { type: "assistant", timestamp: stamp(20), sessionId, cwd: "/p", uuid: "u2", message: { id: "m1", model: "claude-x", content: [{ type: "tool_use", id: "t", name: "Agent", input: {} }], usage: { input_tokens: 10, output_tokens: 5 } } },
    { type: "user", timestamp: stamp(920), sessionId, cwd: "/p", uuid: "u3", toolUseResult: { totalDurationMs: 890_000 }, message: { role: "user", content: [{ type: "tool_result", tool_use_id: "t", content: "ok" }] } },
  ];
  write("claude", "original.jsonl", rows("original"));
  write("claude", "fork.jsonl", [...rows("fork"), { type: "user", timestamp: stamp(2000), sessionId: "fork", cwd: "/p", uuid: "u4", message: { role: "user", content: "další" } }]);
  const first = report();
  const segments = first.sessions.flatMap((session) => session.segments);
  // 920 s: the 10 s between the call and the recorded run is below the one-minute join.
  assert.equal(segments.reduce((sum, [from, to]) => sum + to - from, 0), 920_000);
  assert.equal(segments.reduce((sum, item) => sum + item[2], 0), 15);
  const cache = fs.readFileSync(path.join(dir, "cache.json"), "utf8");
  assert.doesNotMatch(cache, /otázka|další/);
  assert.deepEqual(report().sessions, first.sessions);
});
