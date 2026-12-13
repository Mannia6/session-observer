/**
 * Account rate limits from local files only: no credentials, no network, no AI requests.
 * Codex writes rate_limits into its session logs; Claude Code values come from the
 * statusLine wrapper in integrations/claude-statusline.
 */
const fs = require("fs");
const os = require("os");
const path = require("path");

const WINDOW_MINUTES = { fiveHour: 300, week: 10080 };
const SAME_WINDOW_S = 600;
const TAIL_BYTES = 256 * 1024;
const LOOKBACK_MS = 8 * 24 * 60 * 60 * 1000;
const MAX_FILES = 200;
const CLAUDE_FILE_MAX_BYTES = 4096;

const finite = (value) => typeof value === "number" && Number.isFinite(value);
const iso = (ms) => new Date(ms).toISOString();

// The newest record names the current window; usage inside it only grows, so the
// highest value seen is the most cautious one.
function currentWindow(samples) {
  if (!samples.length) return null;
  const newest = samples.reduce((best, item) => (item.at > best.at ? item : best));
  const same = samples.filter((item) => Math.abs(item.reset - newest.reset) <= SAME_WINDOW_S);
  return { used: Math.max(...same.map((item) => item.used)), reset: newest.reset, at: newest.at };
}

function tailSamples(file, size) {
  const length = Math.min(size, TAIL_BYTES);
  const buffer = Buffer.alloc(length);
  const handle = fs.openSync(file, fs.constants.O_RDONLY | fs.constants.O_NOFOLLOW);
  try { fs.readSync(handle, buffer, 0, length, size - length); }
  finally { fs.closeSync(handle); }
  const samples = { fiveHour: [], week: [] };
  for (const line of buffer.toString("utf8").split("\n")) {
    if (!line.includes('"rate_limits"')) continue;
    let record;
    try { record = JSON.parse(line); } catch { continue; }
    const limits = record?.payload?.rate_limits;
    const at = Date.parse(record?.timestamp);
    // Other limit ids (premium, per-model) are separate quotas.
    if (!limits || (limits.limit_id && limits.limit_id !== "codex") || !Number.isFinite(at)) continue;
    for (const window of [limits.primary, limits.secondary]) {
      const key = Object.keys(WINDOW_MINUTES).find((name) => WINDOW_MINUTES[name] === window?.window_minutes);
      if (key && finite(window.used_percent) && finite(window.resets_at)) samples[key].push({ used: window.used_percent, reset: window.resets_at, at });
    }
  }
  return { fiveHour: currentWindow(samples.fiveHour), week: currentWindow(samples.week) };
}

const publicSample = (sample) => (sample ? { usedPercent: sample.used, resetsAt: iso(sample.reset * 1000), capturedAt: iso(sample.at) } : null);

function readClaude(file) {
  let stored = {};
  try {
    const stat = fs.lstatSync(file);
    if (stat.isFile() && stat.size <= CLAUDE_FILE_MAX_BYTES) stored = JSON.parse(fs.readFileSync(file, "utf8")) || {};
  } catch { /* The wrapper has not recorded anything yet. */ }
  const read = (window) => (finite(window?.used_percentage) && finite(window.resets_at) && finite(window.captured_at)
    ? publicSample({ used: window.used_percentage, reset: window.resets_at, at: window.captured_at * 1000 })
    : null);
  return { fiveHour: read(stored.five_hour), week: read(stored.seven_day) };
}

function createLimitsReader({ listFiles, claudeFile = path.join(os.homedir(), ".claude", "ai-monitor", "limits.json"), clock = Date.now }) {
  const cache = new Map();
  function readCodex() {
    const records = listFiles()
      .filter((record) => record.sourceType === "codex" && record.format !== "zstd" && clock() - record.mtimeMs <= LOOKBACK_MS)
      .sort((left, right) => right.mtimeMs - left.mtimeMs)
      .slice(0, MAX_FILES);
    const live = new Set(records.map((record) => record.signature));
    for (const key of cache.keys()) if (!live.has(key)) cache.delete(key);
    const samples = { fiveHour: [], week: [] };
    for (const record of records) {
      try {
        if (!cache.has(record.signature)) cache.set(record.signature, tailSamples(record.file, record.size));
      } catch { continue; }
      const found = cache.get(record.signature);
      for (const key of Object.keys(samples)) if (found[key]) samples[key].push(found[key]);
    }
    return { fiveHour: publicSample(currentWindow(samples.fiveHour)), week: publicSample(currentWindow(samples.week)) };
  }
  return () => ({ generatedAt: iso(clock()), codex: readCodex(), claude: readClaude(claudeFile) });
}

module.exports = { createLimitsReader, readClaude };
