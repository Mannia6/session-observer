const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const os = require("node:os");
const { spawnSync } = require("node:child_process");

const script = fs.readFileSync(path.join(__dirname, "..", "manage.sh"), "utf8");

test("manage.sh defaults to a constrained Node heap for lower RSS", () => {
  const oldSpaceMatch = script.match(/OBSERVER_NODE_MAX_OLD_SPACE_MB="\$\{OBSERVER_NODE_MAX_OLD_SPACE_MB:-(\d+)\}"/);
  const semiSpaceMatch = script.match(/OBSERVER_NODE_SEMI_SPACE_MB="\$\{OBSERVER_NODE_SEMI_SPACE_MB:-(\d+)\}"/);

  assert.ok(oldSpaceMatch, "old-space default should be configurable");
  assert.ok(semiSpaceMatch, "semi-space default should be configurable");
  assert.ok(Number(oldSpaceMatch[1]) <= 192);
  assert.ok(Number(semiSpaceMatch[1]) <= 8);
});

test("manage.sh starts Node with memory-oriented V8 flags", () => {
  assert.match(script, /--max-old-space-size=\{max_old_space_mb\}/);
  assert.match(script, /--max-semi-space-size=\{semi_space_mb\}/);
  assert.match(script, /"--optimize-for-size"/);
  assert.match(script, /"--expose-gc"/);
});

test("vývojový spouštěč používá vlastní runtime a ověřuje režim naslouchajícího procesu", (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "observer-launcher-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const bin = path.join(root, "bin");
  fs.mkdirSync(bin);
  for (const file of ["manage.sh", "manage-dev.sh"]) {
    fs.copyFileSync(path.join(__dirname, "..", file), path.join(root, file));
    fs.chmodSync(path.join(root, file), 0o755);
  }
  const mock = (name, body) => fs.writeFileSync(path.join(bin, name), `#!/bin/bash\n${body}\n`, { mode: 0o755 });
  mock("node", 'printf "%s\\n" "$HOST" "$PORT" "$OBSERVER_DISABLE_CODEX_STATE" "$OBSERVER_RUNTIME_DIR" "$OBSERVER_DATA_DIR" "${CODEX_CONFIG_FILE-unset}" "${OBSERVER_ALLOW_SOURCE_MUTATIONS-unset}" "$*"');
  mock("lsof", `case "$1" in
    -tiTCP:8787|-tiTCP:8788) test ! -f listener || cat listener ;;
    -a) printf 'n%s\\n' "$PWD" ;;
  esac`);
  mock("ps", "cat command");
  const options = {
    cwd: root, encoding: "utf8",
    env: { PATH: `${bin}:${process.env.PATH}`, HOME: root, HOST: "0.0.0.0", PORT: "8787",
      OBSERVER_DISABLE_CODEX_STATE: "0", OBSERVER_ALLOW_SOURCE_MUTATIONS: "1",
      OBSERVER_RUNTIME_DIR: root, CODEX_CONFIG_FILE: path.join(root, "auth.json") },
  };
  const run = (script, command, overrides = {}) => spawnSync("bash", [script, command], { ...options, env: { ...options.env, ...overrides } });
  const result = run("manage-dev.sh", "run");
  assert.equal(result.status, 0, result.stderr);
  const runtime = path.join(root, ".runtime", "dev");
  const output = result.stdout.trim().split("\n");
  assert.deepEqual(output.slice(0, -1), ["127.0.0.1", "8788", "1", runtime, path.join(runtime, "data"), "unset", "unset"]);
  assert.match(output.at(-1), / server\.js --safe-dev$/);
  assert.notEqual(run("manage.sh", "status", { PORT: "8788" }).status, 0);

  fs.mkdirSync(runtime, { recursive: true });
  fs.writeFileSync(path.join(runtime, "server.pid"), String(process.pid));
  fs.writeFileSync(path.join(root, "command"), "node server.js");
  assert.match(run("manage-dev.sh", "status").stdout, /not running/);
  fs.writeFileSync(path.join(root, "listener"), String(process.pid));
  assert.match(run("manage-dev.sh", "status").stdout, /not running/);
  assert.notEqual(run("manage-dev.sh", "open").status, 0);
  fs.writeFileSync(path.join(root, "command"), "node server.js --safe-dev");
  assert.match(run("manage-dev.sh", "status").stdout, /127\.0\.0\.1:8788/);
  assert.match(run("manage.sh", "status").stdout, /not running/);
});

test("start vývojové instance načte data po jednom a bez klientského limitu", (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "observer-warmup-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const bin = path.join(root, "bin");
  fs.mkdirSync(bin);
  for (const file of ["manage.sh", "manage-dev.sh"]) {
    fs.copyFileSync(path.join(__dirname, "..", file), path.join(root, file));
    fs.chmodSync(path.join(root, file), 0o755);
  }
  const mock = (name, body) => fs.writeFileSync(path.join(bin, name), `#!/bin/bash\n${body}\n`, { mode: 0o755 });
  mock("node", ":");
  mock("sleep", ":");
  mock("lsof", `case "$1" in
    -tiTCP:*) echo ${process.pid} ;;
    -a) printf 'n%s\\n' "${root}" ;;
  esac`);
  mock("ps", 'echo "node server.js $MODE"');
  mock("curl", `echo "$*" >> "${root}/calls"; test ! -f "${root}/fail"`);
  const calls = path.join(root, "calls");
  const start = (script, mode) => {
    fs.rmSync(calls, { force: true });
    // manage-dev.sh čistí prostředí, proto režim procesu určuje náhradní ps.
    mock("ps", `echo "node server.js ${mode}"`);
    return spawnSync("bash", [path.join(root, script), "start"], {
      encoding: "utf8", env: { PATH: `${bin}:${process.env.PATH}`, HOME: root },
    });
  };
  const requested = () => fs.readFileSync(calls, "utf8").trim().split("\n");

  const ready = start("manage-dev.sh", "--safe-dev");
  assert.equal(ready.status, 0, ready.stderr);
  assert.deepEqual(requested().map((line) => line.split(" ").at(-1)),
    ["http://127.0.0.1:8788/api/sessions", "http://127.0.0.1:8788/api/observability"]);
  assert.ok(requested().every((line) => !/--max-time| -m /.test(line)));

  fs.writeFileSync(path.join(root, "fail"), "");
  const failed = start("manage-dev.sh", "--safe-dev");
  assert.notEqual(failed.status, 0);
  assert.equal(requested().length, 3, "po neúspěchu první adresy se další nevolá");

  assert.equal(start("manage.sh", "").status, 0);
  assert.equal(fs.existsSync(calls), false, "běžná instance se neinicializuje");
});

test("port 8788 patří bezpečnému režimu i při přímém spuštění", (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "observer-port-guard-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const options = {
    cwd: path.join(__dirname, ".."), encoding: "utf8",
    env: { PATH: process.env.PATH, HOME: root, PORT: "8788", OBSERVER_DISABLE_CODEX_STATE: "0" },
  };
  const source = 'if (!require("./server/config").SAFE_MODE) process.exit(1);';
  const regular = spawnSync(process.execPath, ["-e", source], options);
  assert.notEqual(regular.status, 0);
  assert.match(regular.stderr, /8788 je vyhrazen/);
  const safe = spawnSync(process.execPath, ["-e", source, "--", "--safe-dev"], options);
  assert.equal(safe.status, 0, safe.stderr);
});

test("bezpečný režim nezpracovává nastavenou databázi a nespouští Codex CLI", (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "observer-state-guard-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const database = path.join(root, "state.sqlite");
  fs.writeFileSync(database, "syntetická databáze");
  const env = { PATH: process.env.PATH, HOME: root, OBSERVER_DISABLE_CODEX_STATE: "1" };
  const child = spawnSync(process.execPath, ["-e", 'const m = require("./server/session-meta"); if (m.loadThreadMetadataMap().size) process.exit(1);'], {
    cwd: path.join(__dirname, ".."), env: { ...env, CODEX_STATE_DB: database }, encoding: "utf8",
  });
  assert.equal(child.status, 0, child.stderr);
  assert.equal(fs.readFileSync(database, "utf8"), "syntetická databáze");
  const marker = path.join(root, "called");
  const executable = path.join(root, "codex");
  fs.writeFileSync(executable, `#!/bin/sh\ntouch '${marker}'\n`, { mode: 0o755 });
  const versions = spawnSync(process.execPath, ["-e", 'require("./server/versions")'], {
    cwd: path.join(__dirname, ".."), env: { ...env, CODEX_BIN: executable }, encoding: "utf8",
  });
  assert.equal(versions.status, 0, versions.stderr);
  assert.equal(fs.existsSync(marker), false, "v bezpečném režimu se Codex nespouští ani pro zjištění verze");
});
