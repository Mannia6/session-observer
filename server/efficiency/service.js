/** Query side of the agent efficiency view: request parsing and the report itself. */
const fs = require("node:fs");
const { aggregate } = require("./aggregate");
const { openDatabase } = require("./store");

const HOUR = 3_600_000;
const RANGES = { "1h": HOUR, "5h": 5 * HOUR, "24h": 24 * HOUR, "7d": 7 * 24 * HOUR, "30d": 30 * 24 * HOUR };
const MAX_CUSTOM_MS = 92 * 24 * HOUR;
const FILTERS = ["provider", "model", "effort", "project", "session"];

function parseEfficiencyQuery(params) {
  const range = params.get("range") || "24h";
  if (range !== "custom" && !Object.hasOwn(RANGES, range)) throw new RangeError("Invalid efficiency range");
  const query = { range };
  if (range === "custom") {
    query.from = Date.parse(params.get("from"));
    query.to = Date.parse(params.get("to"));
    if (!(query.to > query.from) || query.to - query.from > MAX_CUSTOM_MS) throw new RangeError("Invalid efficiency range");
  }
  for (const name of FILTERS) {
    const value = params.get(name) || "";
    if (value.length > 500) throw new RangeError("Invalid efficiency filter");
    if (value) query[name] = value;
  }
  if (query.provider && !["codex", "claude"].includes(query.provider)) throw new RangeError("Invalid efficiency filter");
  return query;
}

function readSamples(file, from, to) {
  const empty = { samples: [], gaps: [], quota: [] };
  if (!fs.existsSync(file)) return empty;
  const db = openDatabase(file);
  try {
    return {
      samples: db.prepare("SELECT * FROM samples WHERE minute>=? AND minute<=?").all(from - 60_000, to),
      gaps: db.prepare("SELECT * FROM gaps WHERE end>=? AND start<=?").all(from, to),
      quota: db.prepare("SELECT * FROM quota WHERE t>=? AND t<=? ORDER BY t").all(from - 8 * 24 * HOUR, to),
    };
  } catch (error) {
    // The sampler has not created its tables yet.
    if (/no such table/.test(error.message)) return empty;
    throw error;
  } finally { db.close(); }
}

function createEfficiencyQuery({ store, samplesFile, clock = Date.now }) {
  return async function query({ range = "24h", from, to, ...filters } = {}) {
    const source = await store.ingest();
    const now = clock();
    const end = range === "custom" ? Math.min(to, now) : now;
    const start = range === "custom" ? from : now - RANGES[range];
    const report = aggregate({ facts: store.read(start, end), samples: readSamples(samplesFile, start, end), filters, from: start, to: Math.max(end, start + 1) });
    return { generatedAt: now, status: source.pendingFiles ? "loading" : "ready", source, ...report };
  };
}

module.exports = { createEfficiencyQuery, parseEfficiencyQuery };
