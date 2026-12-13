const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { execFileSync, spawn } = require("child_process");
const { createLimitsReader } = require("../server/limits");

const temp = (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "monitor-limits-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
};
const now = Date.parse("2026-01-10T12:00:00Z");
const epoch = (ms) => Math.floor(ms / 1000);

test("codex limits: newest window wins and keeps its highest usage; other quotas are ignored", (t) => {
  const dir = temp(t);
  const window = (used, minutes, reset) => ({ used_percent: used, window_minutes: minutes, resets_at: epoch(reset) });
  const line = (offset, primary, secondary, id = "codex") => JSON.stringify({ timestamp: new Date(now + offset).toISOString(), type: "event_msg", payload: { type: "token_count", rate_limits: { limit_id: id, primary, secondary } } });
  const files = [
    [line(-7200_000, window(99, 300, now - 3600_000), window(40, 10080, now + 86400_000)), line(-600_000, window(30, 300, now + 3600_000), window(52, 10080, now + 86400_000))],
    [line(-60_000, window(28, 300, now + 3600_000 + 30_000), window(51, 10080, now + 86400_000)), line(-1000, window(5, 300, now + 3600_000), null, "premium")],
  ].map((lines, index) => {
    const file = path.join(dir, `${index}.jsonl`);
    fs.writeFileSync(file, lines.join("\n") + "\nnot json \"rate_limits\"\n");
    return { file, size: fs.statSync(file).size, mtimeMs: now, signature: file, sourceType: "codex", format: "jsonl" };
  });
  const result = createLimitsReader({ listFiles: () => files, claudeFile: path.join(dir, "missing"), clock: () => now })();
  assert.equal(result.codex.fiveHour.usedPercent, 30);
  assert.equal(result.codex.fiveHour.capturedAt, new Date(now - 60_000).toISOString());
  assert.equal(result.codex.week.usedPercent, 52);
  assert.deepEqual(result.claude, { fiveHour: null, week: null });
});

const scripts = path.join(__dirname, "..", "integrations", "claude-statusline");

test("installer changes only statusLine, backs up, forwards to the original command and restores it", (t) => {
  const config = temp(t);
  const env = { ...process.env, CLAUDE_CONFIG_DIR: config };
  const received = path.join(config, "received.json");
  const original = { type: "command", command: `cat > "${received}"; echo ORIGINAL`, padding: 1 };
  const before = { model: "x", theme: "dark", nested: { keep: [1, 2] }, statusLine: original };
  const settings = path.join(config, "settings.json");
  fs.writeFileSync(settings, JSON.stringify(before, null, 2));
  const run = (action) => execFileSync("python3", [path.join(scripts, "install.py"), action], { env, encoding: "utf8" });
  const read = () => JSON.parse(fs.readFileSync(settings, "utf8"));

  run("install");
  run("install");
  const after = read();
  assert.deepEqual({ ...after, statusLine: undefined }, { ...before, statusLine: undefined });
  assert.equal(after.statusLine.padding, 1);
  const backups = fs.readdirSync(config).filter((name) => name.startsWith("settings.json.backup-"));
  assert.equal(backups.length, 1);
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(config, backups[0]), "utf8")), before);

  const future = epoch(Date.now()) + 3600;
  const input = JSON.stringify({ session_id: "secret-session", cwd: "/private", prompt: "PRIVATE",
    rate_limits: { five_hour: { used_percentage: 40, resets_at: future }, seven_day: { used_percentage: 70, resets_at: future + 100 } } });
  const feed = (value) => execFileSync("bash", ["-c", after.statusLine.command], { env, input: value, encoding: "utf8" });
  assert.equal(feed(input), "ORIGINAL\n");
  assert.equal(fs.readFileSync(received, "utf8"), input);
  const limitsFile = path.join(config, "ai-monitor", "limits.json");
  const stored = fs.readFileSync(limitsFile, "utf8");
  assert.deepEqual(Object.keys(JSON.parse(stored).five_hour).sort(), ["captured_at", "resets_at", "used_percentage"]);
  assert.doesNotMatch(stored, /PRIVATE|private|secret/);

  // A lagging session reports less usage in the same window: keep the higher value.
  feed(JSON.stringify({ rate_limits: { five_hour: { used_percentage: 12, resets_at: future } } }));
  assert.equal(JSON.parse(fs.readFileSync(limitsFile, "utf8")).five_hour.used_percentage, 40);
  assert.equal(JSON.parse(fs.readFileSync(limitsFile, "utf8")).seven_day.used_percentage, 70);

  // Failures while recording never break the status line.
  assert.equal(feed("not json"), "ORIGINAL\n");
  fs.rmSync(limitsFile);
  fs.mkdirSync(limitsFile);
  assert.equal(feed(input), "ORIGINAL\n");
  fs.rmdirSync(limitsFile);

  run("uninstall");
  assert.deepEqual(read(), before);
});

test("concurrent sessions leave a valid file with the highest usage", async (t) => {
  const dir = temp(t);
  fs.copyFileSync(path.join(scripts, "statusline.py"), path.join(dir, "statusline.py"));
  const reset = epoch(Date.now()) + 3600;
  await Promise.all(Array.from({ length: 12 }, (_, i) => new Promise((resolve, reject) => {
    const child = spawn("python3", [path.join(dir, "statusline.py")], { stdio: ["pipe", "ignore", "inherit"] });
    child.on("error", reject);
    child.on("exit", (code) => (code === 0 ? resolve() : reject(new Error(`exit ${code}`))));
    child.stdin.end(JSON.stringify({ rate_limits: { five_hour: { used_percentage: 10 + i, resets_at: reset } } }));
  })));
  assert.equal(JSON.parse(fs.readFileSync(path.join(dir, "limits.json"), "utf8")).five_hour.used_percentage, 21);
  assert.deepEqual(fs.readdirSync(dir).filter((name) => name.startsWith("limits-")), []);
});
