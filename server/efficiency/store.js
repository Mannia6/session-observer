/**
 * Local database of facts read from agent logs. Files are read on from the last
 * offset; facts stay after their source log is deleted, so history is preserved.
 */
const crypto = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");
const { forEachCompleteJsonlLine } = require("../fs-scanner");
const { readCompactJsonRecord } = require("../compact-json-record");
const { readCompressedJsonl } = require("../compressed-jsonl");
const { createState, extractRecord, emptyFacts } = require("./extract");

const VERSION = 4;
const PROVIDERS = ["codex", "claude"];
const OVERLAP_HEAD = 512;

function openDatabase(file) {
  const { DatabaseSync } = require("node:sqlite");
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.closeSync(fs.openSync(file, fs.constants.O_CREAT | fs.constants.O_APPEND | fs.constants.O_WRONLY | fs.constants.O_NOFOLLOW, 0o600));
  const db = new DatabaseSync(file);
  db.exec("PRAGMA journal_mode=WAL; PRAGMA synchronous=NORMAL; PRAGMA busy_timeout=3000; PRAGMA cache_size=-2048; PRAGMA mmap_size=0;");
  return db;
}

function createSchema(db) {
  db.exec("CREATE TABLE IF NOT EXISTS meta(key TEXT PRIMARY KEY, value TEXT)");
  const stored = db.prepare("SELECT value FROM meta WHERE key='version'").get()?.value;
  if (stored && Number(stored) !== VERSION) db.exec("DROP TABLE IF EXISTS files; DROP TABLE IF EXISTS requests; DROP TABLE IF EXISTS spans; DROP TABLE IF EXISTS quota; DROP TABLE IF EXISTS hits; DROP TABLE IF EXISTS titles;");
  db.exec(`
    CREATE TABLE IF NOT EXISTS files(id TEXT PRIMARY KEY, signature TEXT, offset INTEGER, head TEXT, state TEXT, skipped INTEGER);
    CREATE TABLE IF NOT EXISTS requests(key TEXT PRIMARY KEY, provider TEXT, session TEXT, agent TEXT, sub INTEGER, project TEXT,
      model TEXT, effort TEXT, start INTEGER, end INTEGER, quality TEXT, origin TEXT, afterCheck INTEGER,
      input INTEGER, cacheRead INTEGER, cacheWrite INTEGER, output INTEGER, reasoning INTEGER) WITHOUT ROWID;
    CREATE INDEX IF NOT EXISTS requests_end ON requests(end);
    CREATE TABLE IF NOT EXISTS spans(key TEXT PRIMARY KEY, provider TEXT, session TEXT, agent TEXT, sub INTEGER, project TEXT,
      model TEXT, effort TEXT, kind TEXT, name TEXT, quality TEXT, checks INTEGER, done INTEGER, start INTEGER, end INTEGER) WITHOUT ROWID;
    CREATE INDEX IF NOT EXISTS spans_end ON spans(end);
    CREATE TABLE IF NOT EXISTS quota(provider TEXT, window TEXT, t INTEGER, used REAL, reset INTEGER, PRIMARY KEY(provider,window,t)) WITHOUT ROWID;
    CREATE TABLE IF NOT EXISTS hits(key TEXT PRIMARY KEY, provider TEXT, t INTEGER, reset INTEGER) WITHOUT ROWID;
    CREATE TABLE IF NOT EXISTS titles(provider TEXT, session TEXT, title TEXT, PRIMARY KEY(provider,session)) WITHOUT ROWID;
  `);
  db.prepare("INSERT OR REPLACE INTO meta VALUES('version',?)").run(String(VERSION));
}

function createWriter(db) {
  const requests = db.prepare(`INSERT INTO requests VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?) ON CONFLICT(key) DO UPDATE SET
    start=COALESCE(min(requests.start,excluded.start),requests.start,excluded.start), end=max(requests.end,excluded.end),
    model=CASE WHEN requests.model IN ('','unknown') THEN excluded.model ELSE requests.model END,
    effort=CASE WHEN requests.effort='' THEN excluded.effort ELSE requests.effort END,
    input=max(requests.input,excluded.input), cacheRead=max(requests.cacheRead,excluded.cacheRead),
    cacheWrite=max(requests.cacheWrite,excluded.cacheWrite), output=max(requests.output,excluded.output),
    reasoning=COALESCE(max(requests.reasoning,excluded.reasoning),requests.reasoning,excluded.reasoning)`);
  const spans = db.prepare(`INSERT INTO spans VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?) ON CONFLICT(key) DO UPDATE SET
    start=min(spans.start,excluded.start), end=max(spans.end,excluded.end), done=max(spans.done,excluded.done)`);
  const quota = db.prepare("INSERT OR IGNORE INTO quota VALUES(?,?,?,?,?)");
  const hits = db.prepare("INSERT OR IGNORE INTO hits VALUES(?,?,?,?)");
  const titles = db.prepare("INSERT INTO titles VALUES(?,?,?) ON CONFLICT(provider,session) DO UPDATE SET title=excluded.title");
  return (facts) => {
    for (const r of facts.requests) requests.run(r.key, r.provider, r.session, r.agent, r.sub, r.project, r.model, r.effort, r.start, r.end,
      r.quality, r.origin, r.afterCheck, r.input, r.cacheRead, r.cacheWrite, r.output, r.reasoning);
    for (const s of facts.spans) spans.run(s.key, s.provider, s.session, s.agent, s.sub, s.project, s.model, s.effort, s.kind, s.name,
      s.quality, s.check, s.done, s.start, s.end);
    for (const q of facts.quota) quota.run(q.provider, q.window, q.t, q.used, q.reset);
    for (const h of facts.hits) hits.run(h.key, h.provider, h.t, h.reset);
    for (const t of facts.titles) titles.run(t.provider, t.session, t.title);
  };
}

function headHash(file, length) {
  const buffer = Buffer.alloc(length);
  const handle = fs.openSync(file, fs.constants.O_RDONLY | fs.constants.O_NOFOLLOW);
  try { fs.readSync(handle, buffer, 0, length, 0); }
  finally { fs.closeSync(handle); }
  return `${length}:${crypto.createHash("sha256").update(buffer).digest("hex")}`;
}

// Repeats of one fact inside a batch (every record of an open turn) are merged before writing.
function compact(facts) {
  const unique = (list, merge) => {
    const found = new Map();
    for (const item of list) found.set(item.key, found.has(item.key) ? merge(found.get(item.key), item) : item);
    return [...found.values()];
  };
  facts.spans = unique(facts.spans, (a, b) => ({ ...a, start: Math.min(a.start, b.start), end: Math.max(a.end, b.end), done: Math.max(a.done, b.done) }));
}

async function readFile(record, state, offset) {
  const facts = emptyFacts();
  let next = offset, skipped = 0, limit = 4000;
  const take = (value) => {
    try { extractRecord(value, state, facts); }
    catch { skipped += 1; }
    if (facts.spans.length > limit) {
      compact(facts);
      // Grow with the number of distinct spans, or a long log would be compacted on every line.
      limit = Math.max(4000, facts.spans.length * 2);
    }
  };
  if (record.format === "zstd") {
    await readCompressedJsonl(record.file, record.size, take, { onMalformed: () => { skipped += 1; } });
    next = record.size;
  } else {
    forEachCompleteJsonlLine(record.file, (line, _number, locator) => {
      next = locator.byteOffset + locator.byteLength + 1;
      if (!line.trim()) return;
      let value;
      try {
        value = locator.truncated ? readCompactJsonRecord(record.file, locator.byteOffset, locator.byteLength, { stringLimit: 8192 }).value : JSON.parse(line);
      } catch { skipped += 1; return; }
      take(value);
    }, { startOffset: offset, endOffset: record.size, maxLineBytes: 128 * 1024, regularFileOnly: true });
  }
  compact(facts);
  return { facts, offset: next, skipped };
}

function readCodexTitles(file, write) {
  let text = "";
  try { if (fs.statSync(file).size <= 4 * 1024 * 1024) text = fs.readFileSync(file, "utf8"); } catch { return; }
  const titles = [];
  for (const line of text.split("\n")) {
    try {
      const value = JSON.parse(line);
      if (value.id && value.thread_name) titles.push({ provider: "codex", session: String(value.id), title: String(value.thread_name).slice(0, 200) });
    } catch { /* Partial or empty line. */ }
  }
  write({ ...emptyFacts(), titles });
}

function createStore({ file, listFiles, codexIndexFile, budgetMs = 4000, onProgress = () => {} }) {
  /** Reads new log data, newest files first, within the time budget. */
  async function ingest() {
    const db = openDatabase(file);
    try {
      createSchema(db);
      const write = createWriter(db);
      const records = listFiles().filter((record) => PROVIDERS.includes(record.sourceType)).sort((a, b) => b.mtimeMs - a.mtimeMs);
      const previous = db.prepare("SELECT signature,offset,head,state,skipped FROM files WHERE id=?");
      const save = db.prepare(`INSERT INTO files VALUES(?,?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET
        signature=excluded.signature,offset=excluded.offset,head=excluded.head,state=excluded.state,skipped=excluded.skipped`);
      const started = Date.now();
      let pending = 0, read = 0, failed = 0;
      for (const record of records) {
        const id = crypto.createHash("sha256").update(record.file).digest("hex");
        const row = previous.get(id);
        if (row?.signature === record.signature) continue;
        if (read > 0 && Date.now() - started > budgetMs) { pending += 1; continue; }
        onProgress({ kind: "efficiency", completed: read, total: records.length });
        try {
          let offset = 0, state = createState(record.file, record.sourceType), skipped = 0, head = row?.head || "";
          const rewritten = row && (record.size < row.offset || (head && headHash(record.file, Number(head.split(":")[0])) !== head));
          if (row && !rewritten && record.format !== "zstd") {
            offset = row.offset;
            state = JSON.parse(row.state);
            skipped = row.skipped;
          }
          const result = await readFile(record, state, offset);
          if (!head || rewritten) head = record.size ? headHash(record.file, Math.min(record.size, OVERLAP_HEAD)) : "";
          db.exec("BEGIN");
          try {
            write(result.facts);
            save.run(id, record.signature, result.offset, head, JSON.stringify(state), skipped + result.skipped);
            db.exec("COMMIT");
          } catch (error) { db.exec("ROLLBACK"); throw error; }
          read += 1;
        } catch (error) {
          if (error.code?.startsWith("ERR_SQLITE")) throw error;
          failed += 1;
        }
      }
      if (codexIndexFile) readCodexTitles(codexIndexFile, write);
      const skippedLines = db.prepare("SELECT COALESCE(sum(skipped),0) AS n FROM files").get().n;
      return { files: records.length, pendingFiles: pending, failedFiles: failed, skippedLines };
    } finally { db.close(); }
  }

  // Rows from node:sqlite have no prototype and are slow to work with, and names repeat in
  // every row. Each row becomes a plain object with one shared copy of each name.
  function rows(statement, shape, ...values) {
    const names = new Map(), result = [];
    const name = (value) => {
      const known = names.get(value);
      if (known !== undefined) return known;
      names.set(value, value);
      return value;
    };
    for (const row of statement.iterate(...values)) result.push(shape(row, name));
    return result;
  }
  const requestRow = (r, name) => ({ provider: name(r.provider), session: name(r.session), agent: name(r.agent), sub: r.sub,
    project: name(r.project), model: name(r.model), effort: name(r.effort), start: r.start, end: r.end, quality: name(r.quality),
    origin: name(r.origin), afterCheck: r.afterCheck, input: r.input, cacheRead: r.cacheRead, cacheWrite: r.cacheWrite,
    output: r.output, reasoning: r.reasoning });
  const spanRow = (r, name) => ({ provider: name(r.provider), session: name(r.session), agent: name(r.agent), sub: r.sub,
    project: name(r.project), model: name(r.model), effort: name(r.effort), kind: name(r.kind), name: name(r.name),
    quality: name(r.quality), checks: r.checks, done: r.done, start: r.start, end: r.end, item: r.item });

  /** Facts that touch the range. Quota keeps earlier samples to know the window's starting level. */
  function read(from, to) {
    const db = openDatabase(file);
    try {
      createSchema(db);
      return {
        requests: rows(db.prepare("SELECT * FROM requests WHERE end>=? AND end<=?"), requestRow, from, to),
        // item: a measured run reported besides its tool call, so it is not counted as another call.
        spans: rows(db.prepare("SELECT *, instr(key,'|item|')>0 AS item FROM spans WHERE end>=? AND start<=?"), spanRow, from, to),
        quota: db.prepare("SELECT * FROM quota WHERE t>=? AND t<=? ORDER BY t").all(from - 8 * 86_400_000, to),
        hits: db.prepare("SELECT * FROM hits WHERE t>=? AND t<=? ORDER BY t").all(from - 8 * 86_400_000, to),
        titles: db.prepare("SELECT * FROM titles").all(),
      };
    } finally { db.close(); }
  }

  return { ingest, read };
}

module.exports = { createStore, openDatabase };
