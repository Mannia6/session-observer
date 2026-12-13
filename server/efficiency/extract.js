/**
 * Turns one Codex or Claude Code log record into facts: model requests, time spans,
 * quota samples and limit hits. No transcript text is retained.
 *
 * `state` is plain JSON so a growing log can be read on from the last offset.
 * Every fact has a key that stays the same when the record is read again or was
 * copied into a forked or subagent log, so it is counted once.
 */
const path = require("node:path");

const MAX_REQUEST_MS = 30 * 60_000;
const QUIET_MS = 15 * 60_000;
const WINDOWS = { 300: "fiveHour", 10080: "week" };
const WAIT_TOOLS = new Set(["wait", "wait_agent", "sleep"]);
const CHECK_TOOLS = new Set(["wait", "wait_agent", "list_agents", "TaskOutput", "BashOutput"]);
// Time spent waiting for the person is idle time, not work.
const USER_TOOLS = new Set(["AskUserQuestion", "ExitPlanMode", "request_user_input", "request_user_input_async"]);
const AGENT_TOOLS = new Set(["Agent", "Task"]);

const count = (value) => (Number.isFinite(Number(value)) && Number(value) > 0 ? Math.trunc(Number(value)) : 0);
const known = (value) => (Number.isFinite(Number(value)) && value !== null && value !== "" ? Math.max(0, Math.trunc(Number(value))) : null);
const bounded = (value, size = 200) => String(value || "").slice(0, size);

function createState(file, provider) {
  const state = { provider, session: "", agent: "", sub: 0, project: "", model: "", effort: "", inputAt: null,
    requestStart: null, afterCheck: false, checkNext: false, calls: {} };
  const child = provider === "claude" && file.match(/[/\\]([^/\\]+)[/\\]subagents[/\\]agent-([^/\\]+)\.jsonl$/);
  if (child) Object.assign(state, { session: child[1], agent: child[2], sub: 1 });
  else if (provider === "claude") state.session = state.agent = path.basename(file, ".jsonl");
  return state;
}

function span(state, facts, key, kind, start, end, extra = {}) {
  if (!Number.isFinite(start) || !Number.isFinite(end) || end < start) return;
  facts.spans.push({ key: `${state.provider}|${key}`, kind, start: Math.round(start), end: Math.round(end),
    quality: "measured", check: 0, name: "", done: 1, model: state.model, effort: state.effort, ...extra });
}

// A tool call that has its result: how much of it was local work, waiting or a status check.
function closeCall(state, facts, id, time, measuredMs) {
  const call = state.calls[id];
  if (!call) return;
  delete state.calls[id];
  const [started, name, kind, check] = call;
  const start = Number.isFinite(measuredMs) && measuredMs >= 0 ? Math.max(started, time - measuredMs) : started;
  span(state, facts, `call|${id}`, kind, start, time, { name, check, quality: Number.isFinite(measuredMs) ? "measured" : "derived" });
  if (check || kind === "wait") state.checkNext = true;
}

function parseArguments(value) {
  if (value && typeof value === "object") return value;
  try { return JSON.parse(value) || {}; } catch { return {}; }
}

// `wait` and an empty write_stdin only ask whether a running process has finished.
function classifyCodexCall(name, args, input) {
  if (USER_TOOLS.has(name)) return { kind: "user", check: 0 };
  if (name === "write_stdin") return parseArguments(args).chars ? { kind: "tool", check: 0 } : { kind: "wait", check: 1 };
  if (WAIT_TOOLS.has(name) || name === "list_agents") return { kind: "wait", check: CHECK_TOOLS.has(name) ? 1 : 0 };
  if (name === "exec" && typeof input === "string") {
    const writes = input.match(/tools\.write_stdin\s*\(\s*\{[^}]*\}/g) || [];
    const checks = writes.filter((call) => !/chars\s*:\s*(["'`])(?!\1)/.test(call)).length;
    const onlyChecks = checks > 0 && checks === writes.length && !/tools\.(exec_command|apply_patch|web__run)/.test(input);
    return { kind: onlyChecks ? "wait" : "tool", check: checks };
  }
  return { kind: "tool", check: 0 };
}

function classifyClaudeCall(name, input) {
  if (USER_TOOLS.has(name)) return { kind: "user", check: 0 };
  if (CHECK_TOOLS.has(name)) return { kind: "wait", check: 1 };
  if (AGENT_TOOLS.has(name)) return { kind: "wait", check: 0 };
  if (name === "Bash") return /^\s*sleep\s+[\d.]+\s*[smh]?\s*($|;|&&)/.test(input?.command || "")
    ? { kind: "wait", check: 0 } : { kind: "process", check: 0 };
  return { kind: "tool", check: 0 };
}

function request(state, facts, key, time, values) {
  facts.requests.push({ key: `${state.provider}|${key}`, end: time, start: null, quality: "derived", origin: "record",
    model: state.model, effort: state.effort, afterCheck: state.afterCheck ? 1 : 0, ...values });
}

// The first output after an input starts the next request at that input.
function modelOutput(state) {
  if (state.responding) return;
  state.responding = true;
  state.requestStart = state.inputAt;
  state.afterCheck = state.checkNext;
  state.checkNext = false;
}

function validStart(start, end) {
  return Number.isFinite(start) && start <= end && end - start <= MAX_REQUEST_MS ? start : null;
}

// Every response repeats the limits; only a change within this file is stored.
function quotaSamples(limits, state, time, facts) {
  if (!limits || (limits.limit_id && limits.limit_id !== "codex")) return;
  for (const window of [limits.primary, limits.secondary]) {
    const name = WINDOWS[window?.window_minutes];
    if (!name || !Number.isFinite(window.used_percent) || !Number.isFinite(window.resets_at)) continue;
    const value = `${window.used_percent}@${Math.round(window.resets_at / 600)}`;
    state.quota ||= {};
    if (state.quota[name] === value) continue;
    state.quota[name] = value;
    facts.quota.push({ provider: "codex", window: name, t: time, used: window.used_percent, reset: window.resets_at * 1000 });
    if (window.used_percent >= 100) {
      facts.hits.push({ key: `codex|${name}|${window.resets_at}`, provider: "codex", t: time, reset: window.resets_at * 1000 });
    }
  }
}

function codexTokens(usage) {
  const cacheRead = count(usage.cached_input_tokens), cacheWrite = count(usage.cache_write_input_tokens);
  return { input: Math.max(0, count(usage.input_tokens) - cacheRead - cacheWrite), cacheRead, cacheWrite,
    output: count(usage.output_tokens), reasoning: known(usage.reasoning_output_tokens) };
}

function codexRecord(obj, state, time, facts) {
  const p = obj.payload || {};
  if (obj.type === "session_meta") {
    if (state.startedAt != null) return;
    state.startedAt = time;
    state.agent = bounded(p.id);
    state.session = bounded(p.session_id || p.parent_thread_id || p.id);
    state.sub = p.parent_thread_id || p.source?.subagent || p.thread_source === "subagent" ? 1 : 0;
    state.project = bounded(p.cwd, 500);
    state.ordinal = Number.isSafeInteger(p.subagent_history_start_ordinal) ? p.subagent_history_start_ordinal : null;
    return;
  }
  // Subagent and forked logs start with a copy of the parent's history.
  if ((state.startedAt != null && time < state.startedAt - 2000)
    || (state.ordinal != null && Number.isSafeInteger(obj.ordinal) && obj.ordinal < state.ordinal)) return;

  if (obj.type === "turn_context") {
    state.model = bounded(p.model) || state.model;
    state.effort = bounded(p.effort) || state.effort;
    state.project = bounded(p.cwd, 500) || state.project;
    return;
  }
  if (obj.type === "token_usage_record") {
    if (!p.response_id) return;
    state.hasRecords = true;
    const start = validStart(state.requestStart ?? state.inputAt, time);
    request(state, facts, p.response_id, time, { start, model: bounded(p.model) || state.model, ...codexTokens(p.usage || {}) });
    state.requestStart = null;
    state.responding = false;
    return;
  }
  if (obj.type === "event_msg") {
    if (p.type === "thread_settings_applied") {
      state.model = bounded(p.thread_settings?.model) || state.model;
      state.effort = bounded(p.thread_settings?.reasoning_effort) || state.effort;
    } else if (p.type === "task_started") {
      state.turn = { id: bounded(p.turn_id), start: time };
      state.inputAt = time;
      state.requestStart = null;
      state.responding = false;
      state.checkNext = false;
    } else if (p.type === "task_complete" || p.type === "turn_aborted") {
      const id = bounded(p.turn_id) || state.turn?.id;
      const start = state.turn?.start ?? (Number.isFinite(p.duration_ms) ? time - p.duration_ms : null);
      if (id && start != null) span(state, facts, `turn|${id}`, "turn", start, time, { done: p.type === "task_complete" ? 1 : 0 });
      state.turn = null;
      state.calls = {};
    } else if (p.type === "user_message") {
      state.inputAt = time;
    } else if (p.type === "item_completed") {
      const item = p.item || {}, from = p.started_at_ms, to = p.completed_at_ms;
      // Shorter runs add nothing measurable. Message streaming already lies inside its request.
      if (item.type === "CommandExecution" && to - from >= 50) span(state, facts, `item|${item.id}`, "process", from, to, { name: "exec_command" });
      else if (item.type === "McpToolCall") span(state, facts, `item|${item.id}`, "tool", from, to, { name: bounded(item.tool, 80) });
      else if (item.type === "ContextCompaction") {
        span(state, facts, `item|${item.id}`, "model", from, to, { name: item.type });
      }
    } else if (p.type === "raw_response_completed" && p.response_id && p.guardian) {
      request(state, facts, p.response_id, time, { model: bounded(p.guardian.model) || state.model, ...codexTokens(p.token_usage || {}) });
    } else if (p.type === "token_count") {
      quotaSamples(p.rate_limits, state, time, facts);
      // Older logs have no usage record; the cumulative total tells repeats apart.
      const total = p.info?.total_token_usage?.total_tokens;
      if (state.hasRecords || !p.info?.last_token_usage || total == null || total === state.total) return;
      state.total = total;
      request(state, facts, `count|${state.agent}|${total}`, time, { origin: "count",
        start: validStart(state.requestStart ?? state.inputAt, time), ...codexTokens(p.info.last_token_usage) });
      state.requestStart = null;
      state.responding = false;
    }
    return;
  }
  if (obj.type !== "response_item") return;
  const type = p.type || "";
  if (type === "message" && p.role !== "assistant") { state.inputAt = time; return; }
  if (type.endsWith("_call_output")) {
    closeCall(state, facts, p.call_id, time);
    state.inputAt = time;
    return;
  }
  if (type === "reasoning" || type === "message" || type.endsWith("_call")) modelOutput(state);
  if (type.endsWith("_call") && p.call_id) {
    const name = bounded(p.name || type, 80);
    const { kind, check } = classifyCodexCall(p.name, p.arguments, p.input);
    state.calls[p.call_id] = [time, name, kind, check];
  }
}

// "You've hit your 5-hour limit · resets 3:40pm (Europe/Prague)"
function resetFromMessage(text, time) {
  const match = /resets (?:at )?(\d{1,2})(?::(\d{2}))?\s*(am|pm)\s*\(([^)]+)\)/i.exec(text || "");
  if (!match) return null;
  try {
    const parts = new Intl.DateTimeFormat("en-GB", { timeZone: match[4], hourCycle: "h23", hour: "2-digit", minute: "2-digit" }).formatToParts(time);
    const now = Number(parts.find((part) => part.type === "hour").value) * 60 + Number(parts.find((part) => part.type === "minute").value);
    const then = (Number(match[1]) % 12 + (match[3].toLowerCase() === "pm" ? 12 : 0)) * 60 + Number(match[2] || 0);
    return time - (time % 60_000) + ((then - now + 1440) % 1440) * 60_000;
  } catch { return null; }
}

function claudeRecord(obj, state, time, facts) {
  if (obj.cwd) state.project = bounded(obj.cwd, 500);
  if (obj.type === "custom-title" || obj.type === "ai-title") {
    const title = bounded(obj.customTitle || obj.aiTitle);
    if (title && (obj.type === "custom-title" || !state.custom)) {
      state.custom = obj.type === "custom-title";
      facts.titles.push({ provider: "claude", session: state.session, title });
    }
    return;
  }
  if (!Number.isFinite(time)) return;
  if (obj.type === "api-request") {
    state.sentAt = time;
    return;
  }
  const openTurn = () => `turn|${state.agent}|${state.turn.start}`;
  if (obj.type === "system") {
    if (obj.subtype === "turn_duration" && Number.isFinite(obj.durationMs)) {
      const key = state.turn ? openTurn() : `turn|${obj.uuid}`;
      span(state, facts, key, "turn", state.turn?.start ?? time - obj.durationMs, time, { done: 1 });
      state.turn = null;
    }
    return;
  }
  const content = obj.message?.content;
  const parts = Array.isArray(content) ? content : [];
  if (obj.type !== "assistant" && obj.type !== "user") return;
  // Long silence with no tool running: the earlier turn ended at its last record.
  if (state.turn && time - state.lastAt > QUIET_MS && !Object.keys(state.calls).length) state.turn = null;
  state.lastAt = time;
  if (obj.type === "assistant") {
    if (obj.message?.model === "<synthetic>") {
      if (obj.apiErrorStatus === 429) {
        facts.hits.push({ key: `claude|${obj.uuid || time}`, provider: "claude", t: time,
          reset: resetFromMessage(parts[0]?.text, time) });
      }
      return;
    }
    const id = obj.requestId || obj.message?.id;
    if (!id) return;
    state.model = bounded(obj.message?.model) || state.model;
    state.effort = bounded(obj.effort || obj.perTurnEffort) || state.effort;
    if (state.request !== id) {
      state.request = id;
      // The logged send time is measured; without it the last input is the closest bound.
      const sent = validStart(state.sentAt, time);
      state.requestStart = sent ?? validStart(state.inputAt, time);
      state.quality = sent != null ? "measured" : "derived";
      state.sentAt = null;
      state.afterCheck = state.checkNext;
      state.checkNext = false;
      // A background notification wakes the agent without any user record: a new turn starts here.
      if (!state.turn || state.turn.ended) state.turn = { start: state.requestStart ?? time };
    }
    const usage = obj.message?.usage || {};
    request(state, facts, id, time, { start: state.requestStart, quality: state.quality,
      input: count(usage.input_tokens), cacheRead: count(usage.cache_read_input_tokens),
      cacheWrite: count(usage.cache_creation_input_tokens), output: count(usage.output_tokens),
      reasoning: known(usage.output_tokens_details?.thinking_tokens) });
    for (const part of parts) {
      if (part?.type !== "tool_use") continue;
      const { kind, check } = classifyClaudeCall(part.name, part.input);
      state.calls[part.id] = [time, bounded(part.name, 80), kind, check];
    }
    // The answer is complete. Without this, hours until the next wake-up would count as the same turn.
    if (obj.message?.stop_reason === "end_turn") state.turn.ended = true;
  } else {
    const results = parts.filter((part) => part?.type === "tool_result");
    const details = obj.toolUseResult || {};
    const measured = [details.durationMs, details.totalDurationMs].find((value) => Number.isFinite(value));
    for (const result of results) closeCall(state, facts, result.tool_use_id, time, measured);
    if (!results.length) {
      if (obj.isMeta) return;
      state.turn = { start: time };
    }
    state.inputAt = time;
  }
  // Kept open until turn_duration arrives; subagents and interrupted turns have none.
  if (state.turn) span(state, facts, openTurn(), "turn", state.turn.start, time, { done: 0 });
}

function extractRecord(obj, state, facts) {
  const time = Date.parse(obj.timestamp);
  const before = [facts.requests.length, facts.spans.length];
  if (state.provider === "claude") claudeRecord(obj, state, time, facts);
  else if (Number.isFinite(time)) {
    codexRecord(obj, state, time, facts);
    // A running turn has no completion record yet.
    if (state.turn && time >= state.turn.start) span(state, facts, `turn|${state.turn.id}`, "turn", state.turn.start, time, { done: 0 });
  }
  for (const [index, list] of [facts.requests, facts.spans].entries()) {
    for (let at = before[index]; at < list.length; at += 1) {
      Object.assign(list[at], { provider: state.provider, session: state.session, agent: state.agent, sub: state.sub, project: state.project });
    }
  }
}

const emptyFacts = () => ({ requests: [], spans: [], quota: [], hits: [], titles: [] });

module.exports = { createState, extractRecord, emptyFacts, classifyCodexCall, resetFromMessage };
