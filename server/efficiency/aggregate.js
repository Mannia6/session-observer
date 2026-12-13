/**
 * Statistics over stored facts for one time range. Unknown values are null, never zero.
 * Intervals that overlap (parallel sessions, subagents) are counted once in wall time.
 */
const HOUR = 3_600_000;
const PROVIDERS = ["codex", "claude"];
const WINDOW_MS = { fiveHour: 5 * HOUR, week: 7 * 24 * HOUR };
const SAME_WINDOW_MS = 600_000;
const BUCKETS_MS = [60_000, 300_000, 900_000, 1_800_000, HOUR, 3 * HOUR, 6 * HOUR, 24 * HOUR];
const MIN_RATE_MS = 5 * 60_000;
const KINDS = ["model", "process", "tool", "wait", "user", "turn"];
const MAX_SESSIONS = 100;
const MAX_DETAIL_SPANS = 300;
const MAX_POINTS = 300;

function union(intervals) {
  const sorted = [...intervals].sort((a, b) => a[0] - b[0]);
  const merged = [];
  for (const [from, to] of sorted) {
    if (!(to > from)) continue;
    const last = merged.at(-1);
    if (last && from <= last[1]) last[1] = Math.max(last[1], to);
    else merged.push([from, to]);
  }
  return merged;
}

function subtract(a, b) {
  const result = [];
  let index = 0;
  for (const [from, to] of a) {
    let start = from;
    while (index < b.length && b[index][1] <= start) index += 1;
    for (let at = index; at < b.length && b[at][0] < to; at += 1) {
      if (b[at][0] > start) result.push([start, b[at][0]]);
      start = Math.max(start, b[at][1]);
    }
    if (start < to) result.push([start, to]);
  }
  return result;
}

const length = (intervals) => intervals.reduce((sum, [from, to]) => sum + (to - from), 0);
const intersection = (a, b) => length(a) - length(subtract(a, b));
const sumBy = (list, value) => list.reduce((sum, item) => sum + (value(item) || 0), 0);
const groupBy = (list, key) => {
  const groups = new Map();
  for (const item of list) {
    const name = key(item);
    if (!groups.has(name)) groups.set(name, []);
    groups.get(name).push(item);
  }
  return groups;
};

function tokenTotals(requests) {
  const reasoning = requests.filter((row) => row.reasoning != null);
  const totals = {
    input: sumBy(requests, (row) => row.input), cacheRead: sumBy(requests, (row) => row.cacheRead),
    cacheWrite: sumBy(requests, (row) => row.cacheWrite), output: sumBy(requests, (row) => row.output),
    reasoning: reasoning.length ? sumBy(reasoning, (row) => row.reasoning) : null,
  };
  const prompt = totals.input + totals.cacheRead + totals.cacheWrite;
  return { ...totals, cacheShare: prompt ? totals.cacheRead / prompt : null };
}

/** Intervals of each kind, clipped to the range and without the time the machine slept. */
function activity(requests, spans, from, to, gaps) {
  const lists = Object.fromEntries(KINDS.map((kind) => [kind, []]));
  const add = (kind, start, end) => lists[kind]?.push([Math.max(from, start), Math.min(to, end)]);
  for (const span of spans) add(span.kind, span.start, span.end);
  for (const request of requests) if (request.start != null) add("model", request.start, request.end);
  return Object.fromEntries(KINDS.map((kind) => [kind, subtract(union(lists[kind]), gaps)]));
}

// Each instant gets one category: model, else local work, else waiting, else unexplained.
function layers(parts) {
  const local = union([...parts.process, ...parts.tool]);
  const model = parts.model;
  const onlyLocal = subtract(local, model);
  const busy = union([...model, ...local]);
  const wait = subtract(parts.wait, busy);
  const covered = union([...busy, ...wait]);
  // Waiting for the person's answer inside a turn is idle time, not unexplained activity.
  const turn = subtract(parts.turn, parts.user);
  return { model, local, onlyLocal, busy, wait, covered, turn, unknown: subtract(turn, covered) };
}

function durations(requests, spans, from, to, gaps, { attributable }) {
  const parts = activity(requests, spans, from, to, gaps);
  const { model, local, busy, wait } = layers(parts);
  let unknownMs = null, idleMs = null;
  if (attributable) {
    // Waiting and unexplained time make sense per session only; sessions are then added up.
    unknownMs = 0;
    idleMs = 0;
    const bySession = groupBy([...spans, ...requests], (row) => `${row.provider}|${row.session}`);
    for (const rows of bySession.values()) {
      const own = activity(rows.filter((row) => !row.kind), rows.filter((row) => row.kind), from, to, gaps);
      const part = layers(own);
      const all = union([...part.covered, ...own.turn, ...own.user]);
      if (!all.length) continue;
      unknownMs += length(part.unknown);
      idleMs += length(subtract(subtract([[all[0][0], all.at(-1)[1]]], union([...part.covered, ...part.turn])), gaps));
    }
  }
  const modelMs = length(model), localMs = length(local);
  const summed = sumBy(requests, (row) => (row.start != null ? Math.max(0, row.end - Math.max(from, row.start)) : 0));
  return {
    modelMs: requests.some((row) => row.start != null) || model.length ? modelMs : null,
    modelSummedMs: summed || null,
    processMs: length(parts.process), toolMs: length(parts.tool), localMs,
    overlapMs: intersection(model, local), waitMs: length(wait), activeMs: length(busy),
    unknownMs, idleMs,
    remoteToLocal: localMs > 0 && modelMs > 0 ? modelMs / localMs : null,
  };
}

function metrics(requests, spans, context) {
  const { from, to, gaps, attributable } = context;
  const time = durations(requests, spans, from, to, gaps, { attributable });
  const timed = requests.filter((row) => row.start != null);
  const hours = (to - from) / HOUR;
  const turns = spans.filter((row) => row.kind === "turn" && row.done && !row.sub && row.end <= to);
  return {
    requests: requests.length,
    measuredShare: timed.length ? timed.filter((row) => row.quality === "measured").length / timed.length : null,
    timedRequests: timed.length,
    requestsPerHour: hours > 0 ? requests.length / hours : null,
    requestsPerActiveHour: time.activeMs >= MIN_RATE_MS ? requests.length / (time.activeMs / HOUR) : null,
    tokens: tokenTotals(requests),
    ...time,
    checks: sumBy(spans, (row) => row.checks),
    requestsAfterCheck: requests.filter((row) => row.afterCheck).length,
    toolCalls: spans.filter((row) => row.kind !== "turn" && row.kind !== "model" && row.kind !== "user" && !row.item).length,
    completedTurns: turns.length,
    sessions: new Set(requests.map((row) => row.session)).size,
    subagents: new Set(requests.filter((row) => row.sub).map((row) => row.agent)).size,
  };
}

/** Percentage points of the account quota used inside the range. */
function quotaUsage(samples, window, from, to) {
  const windows = [];
  for (const sample of [...samples].sort((a, b) => a.t - b.t)) {
    let current = windows.find((item) => Math.abs(item.reset - sample.reset) <= SAME_WINDOW_MS);
    if (!current) windows.push(current = { reset: sample.reset, samples: [] });
    current.samples.push(sample);
  }
  const points = [];
  // Without a record from before the range, earlier use may be missing.
  let consumed = 0, firstAt = null, since = null, known = false, partial = !samples.some((row) => row.t < from);
  for (const item of windows) {
    let high = 0, before = null, firstInRange = null;
    for (const sample of item.samples) {
      if (sample.t > to) break;
      // Parallel sessions repeat older values; use inside one window only grows.
      high = Math.max(high, sample.used);
      if (sample.t < from) { before = high; continue; }
      firstInRange ??= high;
      firstAt = firstAt == null ? sample.t : Math.min(firstAt, sample.t);
      points.push([sample.t, high]);
    }
    if (firstInRange == null) continue;
    known = true;
    const windowStart = item.reset - WINDOW_MS[window];
    let base = before;
    if (base == null) {
      if (windowStart >= from - SAME_WINDOW_MS) base = 0;
      else { base = firstInRange; partial = true; }
    }
    consumed += Math.max(0, high - base);
    // The time from which the counted use is known.
    const start = base === 0 && before == null ? Math.max(from, windowStart) : before == null ? firstAt : from;
    since = since == null ? start : Math.min(since, start);
  }
  points.sort((a, b) => a[0] - b[0]);
  const latest = samples.filter((row) => row.t <= to).reduce((best, row) => (!best || row.t > best.t ? row : best), null);
  return {
    // Nothing counted on top of an incomplete history says nothing about the use.
    consumed: known && !(partial && consumed === 0) ? consumed : null, partial, since: partial ? since : from, points,
    latest: latest ? { usedPercent: latest.used, resetsAt: latest.reset, capturedAt: latest.t } : null,
  };
}

// Enough points for a chart; the last value of each slice is kept.
function thin(points, from, to) {
  if (points.length <= MAX_POINTS) return points;
  const size = (to - from) / MAX_POINTS;
  return [...new Map(points.map((point) => [Math.floor((point[0] - from) / size), point])).values()];
}

function quotaWait(hits, requests, from, to) {
  if (!hits.length) return { hits: 0, ms: 0, unknownHits: 0 };
  const times = requests.map((row) => row.end).sort((a, b) => a - b);
  const waits = [];
  const seen = new Set();
  let unknown = 0;
  for (const hit of hits) {
    const next = times.find((time) => time > hit.t + 1000);
    const end = Math.min(hit.reset ?? Infinity, next ?? Infinity);
    if (end <= from || hit.t >= to) continue;
    seen.add(hit.reset ?? hit.t);
    if (!Number.isFinite(end)) { unknown += 1; continue; }
    waits.push([Math.max(from, hit.t), Math.min(to, end)]);
  }
  // Waiting includes the time the machine slept; the quota does not care.
  return { hits: seen.size, ms: length(union(waits)), unknownHits: unknown };
}

function bucketSize(from, to) {
  return BUCKETS_MS.find((size) => (to - from) / size <= 120) || BUCKETS_MS.at(-1);
}

function spread(intervals, start, size, rows, assign) {
  for (const [from, to] of intervals) {
    for (let index = Math.max(0, Math.floor((from - start) / size)); index < rows.length; index += 1) {
      const low = start + index * size;
      if (low >= to) break;
      const part = Math.min(to, low + size) - Math.max(from, low);
      if (part > 0) assign(rows[index], part);
    }
  }
}

function series(requests, spans, context) {
  const { from, to, gaps } = context;
  const size = bucketSize(from, to);
  const start = Math.floor(from / size) * size;
  const count = Math.min(200, Math.ceil((to - start) / size));
  const blank = (create) => Array.from({ length: count }, (_, index) => ({ t: start + index * size, ...create() }));
  const timeline = blank(() => ({}));
  const tokens = blank(() => ({}));
  for (const provider of PROVIDERS) {
    const own = requests.filter((row) => row.provider === provider);
    const part = layers(activity(own, spans.filter((row) => row.provider === provider), from, to, gaps));
    for (const row of timeline) row[provider] = { model: 0, local: 0, wait: 0, unknown: 0 };
    spread(part.model, start, size, timeline, (row, ms) => { row[provider].model += ms; });
    spread(part.onlyLocal, start, size, timeline, (row, ms) => { row[provider].local += ms; });
    spread(part.wait, start, size, timeline, (row, ms) => { row[provider].wait += ms; });
    spread(part.unknown, start, size, timeline, (row, ms) => { row[provider].unknown += ms; });
    for (const request of own) {
      const row = tokens[Math.floor((request.end - start) / size)];
      if (!row) continue;
      const entry = row[provider] ||= { input: 0, cacheRead: 0, cacheWrite: 0, output: 0 };
      entry.input += request.input; entry.cacheRead += request.cacheRead;
      entry.cacheWrite += request.cacheWrite; entry.output += request.output;
    }
  }
  return { bucketMs: size, timeline, tokens };
}

/** Sampled CPU and memory. Buckets without any sample stay empty: the monitor was not running. */
function load(samples, context, filters) {
  const { from, to } = context;
  const size = bucketSize(from, to);
  const start = Math.floor(from / size) * size;
  const covered = new Map();
  for (const row of samples) {
    if (row.provider !== "system" || row.minute < from - 60_000 || row.minute > to) continue;
    covered.set(row.minute, row.seconds);
  }
  const buckets = new Map();
  const bucketOf = (minute) => {
    const t = Math.floor(minute / size) * size;
    if (!buckets.has(t)) buckets.set(t, { t, seconds: 0, minutes: 0, values: {} });
    return buckets.get(t);
  };
  for (const [minute, seconds] of covered) { const bucket = bucketOf(minute); bucket.seconds += seconds; bucket.minutes += 1; }
  const totals = {};
  for (const row of samples) {
    if (!covered.has(row.minute)) continue;
    if (row.provider !== "system") {
      if (filters.provider && row.provider !== filters.provider) continue;
      if (filters.project && row.project !== filters.project) continue;
      if (filters.session && row.session !== filters.session) continue;
    }
    const value = bucketOf(row.minute).values[row.provider] ||= { cpuSec: 0, rss: 0, rssMax: 0 };
    value.cpuSec += row.cpuSec;
    value.rss += row.n ? row.rssSum / row.n : 0;
    const total = totals[row.provider] ||= { cpuSec: 0, cpuMaxPercent: 0, rssMaxBytes: 0, processesMax: 0 };
    total.cpuSec += row.cpuSec;
    total.cpuMaxPercent = Math.max(total.cpuMaxPercent, row.cpuMax);
    total.rssMaxBytes = Math.max(total.rssMaxBytes, row.rssMax);
    total.processesMax = Math.max(total.processesMax, row.processes);
  }
  const count = Math.min(200, Math.ceil((to - start) / size));
  const rows = Array.from({ length: count }, (_, index) => {
    const bucket = buckets.get(start + index * size);
    const row = { t: start + index * size };
    for (const provider of [...PROVIDERS, "system"]) {
      const value = bucket?.values[provider];
      row[provider] = bucket?.seconds
        ? { cpuPercent: ((value?.cpuSec || 0) / bucket.seconds) * 100, rssBytes: (value?.rss || 0) / bucket.minutes }
        : null;
    }
    return row;
  });
  return { bucketMs: size, rows, totals, monitoredMs: sumBy([...covered.values()], (seconds) => seconds * 1000) };
}

function sessionList(requests, spans, titles, context) {
  const bySession = groupBy([...requests, ...spans], (row) => `${row.provider}|${row.session}`);
  const list = [];
  for (const rows of bySession.values()) {
    const own = rows.filter((row) => !row.kind), ownSpans = rows.filter((row) => row.kind);
    const { provider, session } = rows[0];
    const main = rows.find((row) => !row.sub) || rows[0];
    list.push({
      provider, session, title: titles.get(`${provider}|${session}`) || "", project: main.project,
      start: Math.max(context.from, Math.min(...rows.map((row) => row.start ?? row.end))),
      end: Math.min(context.to, Math.max(...rows.map((row) => row.end))),
      models: [...new Set(own.map((row) => row.model).filter(Boolean))],
      efforts: [...new Set(own.map((row) => row.effort).filter(Boolean))],
      ...metrics(own, ownSpans, { ...context, attributable: true }),
    });
  }
  // A lone prompt or summary without any model or tool work is not worth a row.
  return list.filter((row) => row.requests || row.localMs).sort((a, b) => b.end - a.end);
}

function sessionDetail(requests, spans, context) {
  const agents = [...groupBy([...requests, ...spans], (row) => row.agent).entries()].map(([agent, rows]) => {
    const own = rows.filter((row) => !row.kind);
    return {
      agent, subagent: Boolean(rows[0].sub),
      model: own.at(-1)?.model || "", effort: own.at(-1)?.effort || "",
      ...metrics(own, rows.filter((row) => row.kind), { ...context, attributable: true }),
    };
  }).sort((a, b) => Number(a.subagent) - Number(b.subagent) || b.requests - a.requests);
  const recent = [
    ...spans.filter((row) => row.kind !== "turn").map((row) => ({ kind: row.kind, name: row.name, start: row.start, end: row.end, quality: row.quality, subagent: Boolean(row.sub) })),
    ...requests.filter((row) => row.start != null).map((row) => ({ kind: "model", name: row.model, start: row.start, end: row.end, quality: row.quality, subagent: Boolean(row.sub) })),
  ].sort((a, b) => b.start - a.start).slice(0, MAX_DETAIL_SPANS);
  return { agents, spans: recent };
}

function aggregate({ facts, samples = { samples: [], gaps: [], quota: [] }, filters = {}, from, to }) {
  const gaps = union(samples.gaps.map((row) => [row.start, row.end]));
  // Logs from older Codex versions have no usage record; where records exist, they win.
  const recorded = new Set(facts.requests.filter((row) => row.origin === "record").map((row) => `${row.provider}|${row.agent}`));
  const allRequests = facts.requests.filter((row) => (row.origin === "record" || !recorded.has(`${row.provider}|${row.agent}`)) && row.end >= from && row.end <= to);
  const allSpans = facts.spans.filter((row) => row.end >= from && row.start <= to);
  const titles = new Map(facts.titles.map((row) => [`${row.provider}|${row.session}`, row.title]));

  const distinct = (values) => [...new Set(values.filter(Boolean))].sort();
  const sessionKeys = groupBy([...allRequests, ...allSpans], (row) => `${row.provider}|${row.session}`);
  const options = {
    providers: distinct(allRequests.map((row) => row.provider)),
    models: distinct(allRequests.map((row) => row.model)),
    efforts: distinct(allRequests.map((row) => row.effort)),
    projects: distinct(allRequests.map((row) => row.project)),
    sessions: [...sessionKeys.values()].map((rows) => ({
      id: rows[0].session, provider: rows[0].provider, title: titles.get(`${rows[0].provider}|${rows[0].session}`) || "",
      end: Math.max(...rows.map((row) => row.end)),
    })).sort((a, b) => b.end - a.end).slice(0, 300),
  };

  const matches = (row) => (!filters.provider || row.provider === filters.provider)
    && (!filters.model || row.model === filters.model)
    && (!filters.effort || row.effort === filters.effort)
    && (!filters.project || row.project === filters.project)
    && (!filters.session || row.session === filters.session);
  const requests = allRequests.filter(matches);
  const spans = allSpans.filter(matches);
  const narrowed = Boolean(filters.model || filters.effort || filters.project || filters.session);
  const context = { from, to, gaps, attributable: !(filters.model || filters.effort) };
  const wanted = PROVIDERS.filter((provider) => !filters.provider || filters.provider === provider);

  const quotaRows = [...facts.quota, ...samples.quota];
  const monitored = sumBy(samples.samples.filter((row) => row.provider === "system" && row.minute >= from), (row) => row.seconds * 1000);
  const providers = wanted.map((provider) => {
    const own = requests.filter((row) => row.provider === provider);
    const ownSpans = spans.filter((row) => row.provider === provider);
    const result = metrics(own, ownSpans, context);
    const latest = own.filter((row) => !row.sub).reduce((best, row) => (!best || row.end > best.end ? row : best), null);
    // The quota belongs to the whole account, so it is related to all of the provider's work.
    const accountSince = (since) => metrics(allRequests.filter((row) => row.provider === provider && row.end >= since),
      allSpans.filter((row) => row.provider === provider && row.end >= since), { ...context, from: since, attributable: false });
    const quota = Object.fromEntries(Object.keys(WINDOW_MS).map((window) => {
      const usage = quotaUsage(quotaRows.filter((row) => row.provider === provider && row.window === window), window, from, to);
      // Claude Code logs hold no quota history: it is complete only while the monitor was running.
      if (provider === "claude" && monitored < 0.9 * (to - from)) usage.partial = true;
      const since = usage.since ?? from;
      const covered = usage.consumed == null ? 0 : to - since;
      const account = usage.consumed == null || narrowed ? null : accountSince(since);
      const usable = !narrowed && usage.consumed != null;
      return [window, {
        consumed: usable ? usage.consumed : null,
        perHour: usable && covered >= MIN_RATE_MS ? usage.consumed / (covered / HOUR) : null,
        perActiveHour: usable && account.activeMs >= MIN_RATE_MS ? usage.consumed / (account.activeMs / HOUR) : null,
        perTurn: usable && account.completedTurns > 0 ? usage.consumed / account.completedTurns : null,
        partial: usage.partial, since, latest: usage.latest, points: thin(usage.points, from, to),
      }];
    }));
    const hits = facts.hits.filter((row) => row.provider === provider);
    return {
      provider, ...result,
      latest: latest ? { model: latest.model, effort: latest.effort, project: latest.project, at: latest.end } : null,
      quota, quotaNarrowed: narrowed,
      quotaWait: quotaWait(hits, allRequests.filter((row) => row.provider === provider), from, to),
    };
  });

  const modelKey = (row) => `${row.provider}|${row.model}|${row.effort}`;
  const spansByModel = groupBy(spans, modelKey);
  const models = [...groupBy(requests, modelKey).values()].map((rows) => {
    const { provider, model, effort } = rows[0];
    const ownSpans = spansByModel.get(modelKey(rows[0])) || [];
    return { provider, model, effort, ...metrics(rows, ownSpans, { ...context, attributable: false }) };
  }).sort((a, b) => b.requests - a.requests);

  const sessions = sessionList(requests, spans, titles, context);
  return {
    range: { from, to },
    filters,
    options,
    providers,
    models,
    ...series(requests, spans, context),
    load: load(samples.samples, context, filters),
    sleepMs: length(union(gaps.map(([a, b]) => [Math.max(from, a), Math.min(to, b)]))),
    sessions: sessions.slice(0, MAX_SESSIONS),
    sessionCount: sessions.length,
    detail: filters.session ? sessionDetail(requests, spans, context) : null,
  };
}

module.exports = { aggregate, union, subtract, quotaUsage, quotaWait, bucketSize };
