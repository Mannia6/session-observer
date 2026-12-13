const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { createActivityDetector } = require("../server/efficiency/activity");

const NOW = Date.parse("2026-01-01T12:00:00Z");
const ID = "01a26999-1ed5-7bb1-b170-d30e3f81831a";
const at = (seconds) => new Date(NOW + seconds * 1000).toISOString();
const line = (type, payload, seconds = -60) => `${JSON.stringify({ timestamp: at(seconds), type, payload })}\n`;
const proc = (agent, extra = {}) => ({ start: 7, ageSec: 3600, info: { agent }, ...extra });

function setup() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "activity-"));
  const rollout = path.join(root, `rollout-2026-01-01T10-00-00-${ID}.jsonl`);
  const detect = createActivityDetector({ claudeSessionsDir: root, openFiles: () => [rollout, "/dev/null"] });
  return { root, rollout, detect };
}

test("Codex: only an unfinished turn in a held log counts, approvals and questions are told apart", () => {
  const { rollout, detect } = setup();
  const states = (process = proc("codex")) => detect(new Map([[1, process]]), new Map(), NOW).map((entry) => entry.state);
  // Old history larger than one read chunk, then a finished turn.
  fs.writeFileSync(rollout, line("event_msg", { type: "task_started" }, -900)
    + line("response_item", { type: "message", content: "x".repeat(1_500_000) })
    + line("event_msg", { type: "task_complete" }, -800));
  assert.deepEqual(states(), [], "a recent write without an open turn is not work");

  fs.appendFileSync(rollout, line("event_msg", { type: "task_started" })
    + line("turn_context", { cwd: "/w/a", approval_policy: "on-request" }));
  assert.deepEqual(detect(new Map([[1, proc("codex")]]), new Map(), NOW),
    [{ provider: "codex", session: ID, cwd: "/w/a", state: "working" }]);

  fs.appendFileSync(rollout, line("response_item", { type: "function_call", name: "request_user_input", call_id: "q" }));
  assert.deepEqual(states(), ["waiting"]);
  fs.appendFileSync(rollout, line("response_item", { type: "function_call_output", call_id: "q" })
    + line("response_item", { type: "function_call", name: "exec_command", call_id: "e", arguments: '{"sandbox_permissions":"require_escalated"}' }));
  assert.deepEqual(states(), ["working"], "kept through a short escalated call");
  assert.deepEqual(detect(new Map([[1, proc("codex")]]), new Map(), NOW + 31_000).map((entry) => entry.state), ["unverified"]);
  fs.appendFileSync(rollout, line("response_item", { type: "function_call_output", call_id: "e" }));
  assert.deepEqual(states(), ["working"]);
  assert.deepEqual(states(proc("codex", { start: 9, ageSec: 10 })), ["unverified"], "turn older than the process");
  assert.deepEqual(states(), ["working"]);
  assert.deepEqual(detect(new Map([[1, proc("codex")]]), new Map([[1, "monitor"]]), NOW), []);

  // A half written record is read on the next pass.
  const done = line("event_msg", { type: "task_complete" });
  fs.appendFileSync(rollout, done.slice(0, 20));
  assert.deepEqual(states(), ["working"]);
  fs.appendFileSync(rollout, done.slice(20));
  assert.deepEqual(states(), []);
});

test("a confirmed state outlasts a short unverified one, confirmed changes show at once", () => {
  const { rollout, detect } = setup();
  const states = (seconds, process = proc("codex")) => detect(new Map([[1, process]]), new Map(), NOW + seconds * 1000).map((entry) => entry.state);
  const escalated = (id) => line("response_item", { type: "function_call", name: "exec_command", call_id: id, arguments: '{"sandbox_permissions":"require_escalated"}' });
  const output = (id) => line("response_item", { type: "function_call_output", call_id: id });
  const question = line("response_item", { type: "function_call", name: "request_user_input", call_id: "q" });
  const open = line("event_msg", { type: "task_started" }) + line("turn_context", { cwd: "/w/a", approval_policy: "on-request" });

  fs.writeFileSync(rollout, open + escalated("a"));
  assert.deepEqual(states(0), ["unverified"], "nothing was confirmed before");
  fs.appendFileSync(rollout, output("a"));
  assert.deepEqual(states(5), ["working"]);
  fs.appendFileSync(rollout, escalated("b"));
  assert.deepEqual(states(10), ["working"]);
  assert.deepEqual(states(35), ["working"]);
  assert.deepEqual(states(36), ["unverified"], "the grace period does not renew itself");

  fs.appendFileSync(rollout, output("b"));
  assert.deepEqual(states(40), ["working"]);
  fs.appendFileSync(rollout, question);
  assert.deepEqual(states(45), ["waiting"], "a question shows at once");
  fs.appendFileSync(rollout, output("q") + escalated("c"));
  assert.deepEqual(states(50), ["working"], "an answered question is not waiting any more");

  fs.appendFileSync(rollout, line("event_msg", { type: "task_complete" }));
  assert.deepEqual(states(55), [], "a finished turn shows at once");
  fs.appendFileSync(rollout, open + escalated("d"));
  assert.deepEqual(states(60), ["unverified"], "the previous turn is not carried over");

  fs.appendFileSync(rollout, output("d"));
  assert.deepEqual(states(65), ["working"]);
  fs.appendFileSync(rollout, escalated("e"));
  assert.deepEqual(states(70, proc("codex", { start: 8 })), ["unverified"], "another process inherits nothing");
});

test("Claude: the reported status decides, a stale or silent session file is not trusted", () => {
  const { root, detect } = setup();
  const read = (session) => {
    fs.writeFileSync(path.join(root, "1.json"), JSON.stringify({ sessionId: "s", cwd: "/w/a", procStart: "7", ...session }));
    return detect(new Map([[1, proc("claude")]]), new Map(), NOW).map((entry) => entry.state);
  };
  assert.deepEqual(read({ status: "busy" }), ["working"]);
  assert.deepEqual(read({ status: "waiting" }), ["waiting"]);
  assert.deepEqual(read({ status: "idle" }), []);
  assert.deepEqual(read({ status: "shell" }), [], "a background shell is not agent work");
  assert.deepEqual(read({}), ["unverified"]);
  assert.deepEqual(read({ status: "waiting" }), ["waiting"]);
  assert.deepEqual(read({}), ["waiting"], "the last confirmed colour is kept");
  assert.deepEqual(read({ status: "idle" }), []);
  assert.deepEqual(read({ status: "busy", procStart: "99" }), []);
});
