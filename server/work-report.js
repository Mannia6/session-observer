/**
 * Work segments of Codex and Claude sessions, reconstructed from local logs.
 *
 * A segment is activity with no silent gap over one minute. `turn` marks a segment
 * that follows waiting for the user, which is never counted as work; the browser
 * joins the other segments according to the chosen idle limit. A tool call counts
 * for its whole length only when the log records how long it actually ran.
 */
const fs = require("fs");
const path = require("path");
const ObserverCore = require("../shared/observer-core");
const { forEachCompleteJsonlLine, resolveParserForFile } = require("./fs-scanner");
const { readCompactJsonRecord } = require("./compact-json-record");

const VERSION = 1;
const SOURCES = ["codex", "claude"];
const JOIN_MS = 60_000;
const TIME_ZONE = "Europe/Prague";
const dayFormat = new Intl.DateTimeFormat("sv-SE", { timeZone: TIME_ZONE });

function createSegmenter() {
  const segments = [];
  let current = null;
  let waiting = true;
  let day = "";
  let dayUntil = 0;
  const dayOf = (time) => {
    // Formatting is slow; the same hour always has the same date.
    if (time >= dayUntil || time < dayUntil - 3_600_000) {
      day = dayFormat.format(time);
      dayUntil = Math.floor(time / 3_600_000) * 3_600_000 + 3_600_000;
    }
    return day;
  };
  function add(from, to, turn = false) {
    const boundary = turn || waiting;
    waiting = false;
    if (current && !boundary && from - current[1] <= JOIN_MS && to >= current[0] && current[4] === dayOf(to)) {
      current[1] = Math.max(current[1], to);
      return;
    }
    current = [from, to, 0, boundary ? 1 : 0, dayOf(to)];
    segments.push(current);
  }
  return {
    point: (time, turn) => add(time, time, turn),
    span: (from, to) => add(from, to),
    tokens: (value) => { if (current) current[2] += value; },
    end: () => { waiting = true; },
    result: () => segments.map(([from, to, tokens, turn]) => [from, to, tokens, turn]),
  };
}

const finite = (value) => typeof value === "number" && Number.isFinite(value) && value >= 0;

function codexRecord(record, state, time, segmenter) {
  const payload = record.payload || {};
  if (record.type === "session_meta" && state.metaAt == null) {
    state.metaAt = time;
    state.ordinal = Number.isSafeInteger(payload.subagent_history_start_ordinal) ? payload.subagent_history_start_ordinal : null;
    return;
  }
  // Subagent logs start with a copy of the parent's history.
  if ((state.metaAt != null && time < state.metaAt - 2000)
    || (state.ordinal != null && Number.isSafeInteger(record.ordinal) && record.ordinal < state.ordinal)) return false;
  if (record.type === "event_msg") {
    if (payload.type === "task_started") { state.taskEvents = true; segmenter.point(time, true); return; }
    if (payload.type === "user_message") { segmenter.point(time, !state.taskEvents); return; }
    segmenter.point(time);
    if (payload.type === "task_complete" || payload.type === "turn_aborted") segmenter.end();
    return;
  }
  if (record.type !== "response_item") return;
  if (payload.type?.endsWith("_call") && payload.call_id) state.calls.set(payload.call_id, time);
  if (payload.type?.endsWith("_output") && state.calls.has(payload.call_id)) {
    const started = state.calls.get(payload.call_id);
    state.calls.delete(payload.call_id);
    const output = typeof payload.output === "string" ? payload.output : Array.isArray(payload.output) ? String(payload.output[0]?.text || "") : "";
    const wall = /Wall time:? ([0-9]+(?:\.[0-9]+)?) seconds/.exec(output.slice(0, 400));
    if (wall) { segmenter.span(Math.max(started, time - Number(wall[1]) * 1000), time); return; }
  }
  segmenter.point(time);
}

function claudeRecord(record, state, time, segmenter) {
  if (record.type === "system") {
    if (record.subtype === "turn_duration") { segmenter.point(time); segmenter.end(); }
    return;
  }
  const content = record.message?.content;
  const parts = Array.isArray(content) ? content : [];
  if (record.type === "assistant") {
    if (record.message?.model === "<synthetic>") return;
    for (const part of parts) if (part?.type === "tool_use") state.calls.set(part.id, time);
    segmenter.point(time);
    return;
  }
  if (record.type !== "user") return;
  const result = parts.find((part) => part?.type === "tool_result");
  if (!result) { if (!record.isMeta) segmenter.point(time, true); return; }
  const started = state.calls.get(result.tool_use_id);
  state.calls.delete(result.tool_use_id);
  const details = record.toolUseResult || {};
  const duration = [details.durationMs, details.totalDurationMs, finite(details.durationSeconds) ? details.durationSeconds * 1000 : null].find(finite);
  if (started != null && duration != null) segmenter.span(Math.max(started, time - duration), time);
  else segmenter.point(time);
}

function scanFile(record, parsers) {
  const { parser } = resolveParserForFile(record.file, parsers);
  const context = { model: "unknown", sessionId: "unknown", sourceFile: record.file, cwd: "", sessionTitle: "", compactContent: true, contentLimit: 800 };
  const state = { calls: new Map(), metaAt: null, ordinal: null, taskEvents: false };
  const segmenters = new Map();
  const sessions = new Map();
  let skipped = 0;
  const handle = record.sourceType === "codex" ? codexRecord : claudeRecord;
  forEachCompleteJsonlLine(record.file, (line, _number, locator) => {
    if (!line.trim()) return;
    try {
      const value = locator.truncated
        ? readCompactJsonRecord(record.file, locator.byteOffset, locator.byteLength, { stringLimit: 800 }).value
        : JSON.parse(line);
      const parsed = parser ? (parser.parseLine ? parser.parseLine(value, context) : parser(value, context)) : null;
      const events = (Array.isArray(parsed) ? parsed : [parsed]).filter(Boolean);
      const time = Date.parse(value.timestamp);
      if (!Number.isFinite(time)) return;
      const sessionId = events.find((event) => event.sessionId && event.sessionId !== "unknown")?.sessionId || context.sessionId;
      if (!sessionId || sessionId === "unknown") return;
      if (!segmenters.has(sessionId)) {
        segmenters.set(sessionId, createSegmenter());
        sessions.set(sessionId, { sessionId, source: record.sourceType, cwd: "", isSubagent: false });
      }
      const segmenter = segmenters.get(sessionId);
      const session = sessions.get(sessionId);
      for (const event of events) {
        if (event.cwd) session.cwd = event.cwd;
        if (event.isSubagent || event.agentId) session.isSubagent = true;
      }
      if (handle(value, state, time, segmenter) === false) return;
      for (const event of events) {
        if (ObserverCore.hasTokenUsageData(event.tokenUsage)) segmenter.tokens(ObserverCore.tokenCountedTotal(event.tokenUsage, record.sourceType));
      }
    } catch { skipped += 1; }
  }, { maxLineBytes: 128 * 1024, endOffset: record.size, regularFileOnly: true });
  return { skipped, sessions: [...sessions.values()].map((session) => ({ ...session, segments: segmenters.get(session.sessionId).result() })) };
}

// Files of one session are united; history copied into a forked session keeps its
// timestamps, so a segment starting at the same millisecond is counted once.
function combine(results) {
  const sessions = new Map();
  for (const result of results) {
    for (const part of result.sessions) {
      const key = `${part.source}|${part.sessionId}`;
      const session = sessions.get(key) || { ...part, segments: [] };
      session.cwd ||= part.cwd;
      session.isSubagent ||= part.isSubagent;
      session.segments.push(...part.segments);
      sessions.set(key, session);
    }
  }
  const ordered = [...sessions.values()];
  for (const session of ordered) session.segments.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  ordered.sort((a, b) => (a.segments[0]?.[0] || 0) - (b.segments[0]?.[0] || 0) || a.segments.length - b.segments.length);
  const claimed = new Map();
  for (const session of ordered) {
    const merged = [];
    for (const [from, to, tokens, turn] of session.segments) {
      const key = `${session.source}|${from}`;
      const earlier = claimed.get(key);
      if (earlier && earlier.session !== session) {
        earlier.segment[1] = Math.max(earlier.segment[1], to);
        earlier.segment[2] = Math.max(earlier.segment[2], tokens);
        continue;
      }
      const last = merged.at(-1);
      if (last && from <= last[1]) {
        // Overlap within one session, e.g. the same history present in two files.
        last[1] = Math.max(last[1], to);
        last[2] = from === last[0] ? Math.max(last[2], tokens) : last[2] + tokens;
        continue;
      }
      const segment = [from, to, tokens, turn];
      merged.push(segment);
      claimed.set(key, { session, segment });
    }
    session.segments = merged;
  }
  return ordered.filter((session) => session.segments.length);
}

function createWorkReport({ listFiles, parsers, cacheFile, onProgress = () => {}, clock = Date.now }) {
  let cache = null;
  function load() {
    if (cache) return;
    cache = new Map();
    try {
      const stored = JSON.parse(fs.readFileSync(cacheFile, "utf8"));
      if (stored.version === VERSION) for (const [file, entry] of stored.files) cache.set(file, entry);
    } catch { /* Missing or damaged cache is rebuilt from the logs. */ }
  }
  function save() {
    fs.mkdirSync(path.dirname(cacheFile), { recursive: true });
    fs.writeFileSync(`${cacheFile}.tmp`, JSON.stringify({ version: VERSION, files: [...cache] }), { mode: 0o600 });
    fs.renameSync(`${cacheFile}.tmp`, cacheFile);
  }
  return function read() {
    load();
    const records = listFiles().filter((record) => SOURCES.includes(record.sourceType) && record.format !== "zstd");
    const live = new Set(records.map((record) => record.file));
    let changed = 0;
    for (const file of cache.keys()) if (!live.has(file)) { cache.delete(file); changed += 1; }
    let unreadable = 0;
    let savedAt = clock();
    for (const [index, record] of records.entries()) {
      if (cache.get(record.file)?.signature === record.signature) continue;
      onProgress({ completed: index, total: records.length, phase: "work-report" });
      try { cache.set(record.file, { signature: record.signature, ...scanFile(record, parsers) }); changed += 1; }
      catch { unreadable += 1; }
      // A cancelled request ends the worker; keep what has been read so far.
      if (clock() - savedAt > 10_000) { save(); savedAt = clock(); }
    }
    if (changed) save();
    const results = [...cache.values()];
    return {
      generatedAt: new Date(clock()).toISOString(),
      files: records.length,
      unreadableFiles: unreadable,
      skippedLines: results.reduce((sum, result) => sum + result.skipped, 0),
      sessions: combine(results),
    };
  };
}

module.exports = { createWorkReport };
