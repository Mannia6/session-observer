const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { spawn } = require("node:child_process");
const net = require("node:net");

test("server odmítne změny syntetických relací i s parametry URL", async (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "observer-readonly-"));
  const codex = path.join(root, ".codex", "sessions");
  const claude = path.join(root, ".claude", "projects", "demo");
  fs.mkdirSync(codex, { recursive: true });
  fs.mkdirSync(claude, { recursive: true });
  const files = [path.join(codex, "rollout-demo.jsonl"), path.join(claude, "demo.jsonl"), path.join(root, ".codex", "session_index.jsonl")];
  const auth = path.join(root, ".codex", "auth.json");
  const configLink = path.join(root, ".codex", "config.toml");
  const attempts = path.join(root, "sensitive-access");
  const fileGuard = path.join(root, "file-guard.cjs");
  fs.writeFileSync(auth, '{"tokens":{"access_token":"synthetic-only"}}\n');
  fs.symlinkSync(auth, configLink);
  fs.writeFileSync(fileGuard, `
    const fs = require("node:fs");
    const guarded = new Set(${JSON.stringify([auth, configLink])});
    for (const [module, methods] of [[fs, ["readFileSync", "openSync", "readFile", "open"]], [fs.promises, ["readFile", "open"]]]) {
      for (const method of methods) {
        const original = module[method];
        module[method] = function (file, ...args) {
          if (guarded.has(file)) {
            fs.appendFileSync(${JSON.stringify(attempts)}, method + "\\n");
            throw new Error("Synthetic auth access");
          }
          return original.call(module, file, ...args);
        };
      }
    }
  `);
  for (const file of files) fs.writeFileSync(file, '{"id":"demo"}\n');
  fs.writeFileSync(files[0], JSON.stringify({ type: "session_meta", timestamp: new Date().toISOString(), payload: { id: "demo", cwd: "/tmp/synthetic-project" } }) + "\n" + JSON.stringify({ type: "event_msg", timestamp: new Date().toISOString(), payload: { type: "user_message", message: "syntetický dotaz" } }) + "\n");
  fs.writeFileSync(files[2], JSON.stringify({ id: "demo", thread_name: "Syntetická relace", updated_at: new Date().toISOString() }) + "\n");
  const before = files.map((file) => fs.readFileSync(file, "utf8"));
  const listener = net.createServer();
  await new Promise((resolve) => listener.listen(0, "127.0.0.1", resolve));
  const port = listener.address().port;
  await new Promise((resolve) => listener.close(resolve));
  const child = spawn(process.execPath, [path.join(__dirname, "..", "server.js")], {
    env: {
      PATH: process.env.PATH, HOME: root, HOST: "127.0.0.1", PORT: String(port), NODE_OPTIONS: `--require=${fileGuard}`,
      OBSERVER_DISABLE_CODEX_STATE: "1", OBSERVER_ALLOW_SOURCE_MUTATIONS: "1",
      OBSERVER_RUNTIME_DIR: path.join(root, "runtime"), OBSERVER_DATA_DIR: path.join(root, "data"),
      CODEX_CONFIG_FILE: auth, CODEX_SESSION_INDEX: auth, CODEX_AUTH_FILE: auth, CODEX_STATE_DB: auth,
      OBSERVER_CODEX_USAGE_CACHE_FILE: auth, OBSERVER_SUMMARY_CACHE_FILE: auth,
      OBSERVER_SESSION_TITLE_OVERRIDES_FILE: auth, OBSERVER_SESSION_ANNOTATIONS_FILE: auth,
      OBSERVER_DIALOGUE_SEARCH_DB: auth, OBSERVER_SOURCE_ADAPTERS_FILE: auth,
      OBSERVER_SOURCE_LOCATIONS_FILE: auth, OBSERVER_PRICEBOOK_FILE: auth,
    },
    stdio: "ignore",
  });
  t.after(() => { child.kill(); fs.rmSync(root, { recursive: true, force: true }); });
  const base = `http://127.0.0.1:${port}`;
  let ready = false;
  for (let i = 0; i < 100; i++) {
    try { await fetch(`${base}/api/diagnostics`); ready = true; break; } catch { await new Promise((resolve) => setTimeout(resolve, 50)); }
  }
  assert.ok(ready, "server se musí spustit");
  const shell = await fetch(base);
  assert.equal(shell.status, 200);
  const csp = shell.headers.get("content-security-policy")?.split("; ");
  for (const directive of ["default-src 'none'", "script-src 'self'", "img-src 'self' data:", "font-src 'self'", "connect-src 'self'"]) {
    assert.ok(csp?.includes(directive), directive);
  }
  assert.equal(shell.headers.get("x-dns-prefetch-control"), "off");
  await shell.arrayBuffer();
  const diagnostics = await (await fetch(`${base}/api/diagnostics`)).json();
  assert.equal(diagnostics.codexStateMetadata, "disabled");
  assert.equal(diagnostics.allowSourceMutations, false);
  const sessions = await (await fetch(`${base}/api/sessions`)).json();
  const entries = Object.values(sessions.groups || {}).flat();
  assert.ok(entries.some((session) => session.sessionId === "demo" && session.cwd === "/tmp/synthetic-project" && session.sessionTitle === "Syntetická relace"), "relace musí být dostupná z JSONL a indexu bez databáze");
  const usage = await fetch(`${base}/api/codex-usage/refresh`, { method: "POST", headers: { "x-observer-request": "1" } });
  assert.equal(usage.status, 403);
  const cachedUsage = await (await fetch(`${base}/api/codex-usage`)).json();
  assert.equal(cachedUsage.status, "idle");
  for (const [method, url, body] of [
    ["POST", "/api/sessions/rename?x=1", { sessionId: "demo", newName: "changed" }],
    ["POST", "/api/sessions/batch-delete?x=1", { sessionIds: ["demo"] }],
    ["DELETE", "/api/sessions/demo?x=1", null],
    ["DELETE", "/api/sessions/demo", null],
  ]) {
    const response = await fetch(base + url, { method, headers: { "x-observer-request": "1", "content-type": "application/json" }, body: body && JSON.stringify(body) });
    assert.equal(response.status, 403, `${method} ${url}`);
  }
  assert.deepEqual(files.map((file) => fs.readFileSync(file, "utf8")), before);
  assert.equal(fs.existsSync(attempts), false, "server a worker nesmějí otevřít syntetickou autentizaci ani odkaz na ni");
});
