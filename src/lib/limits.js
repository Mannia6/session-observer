export const LIMIT_STALE_MS = 30 * 60 * 1000;

// Never guesses: once the recorded window has reset, the remaining share is unknown.
export function evaluateLimit(sample, now = Date.now()) {
  const used = Number(sample?.usedPercent);
  const captured = Date.parse(sample?.capturedAt);
  const reset = Date.parse(sample?.resetsAt);
  if (!sample || !Number.isFinite(used) || !Number.isFinite(captured)) return { available: false, reason: "Údaj zatím nebyl zaznamenán." };
  if (!Number.isFinite(reset) || reset <= now) return { available: false, reason: "Limit se od posledního záznamu obnovil.", capturedAt: sample.capturedAt };
  const remaining = Math.max(0, Math.min(100, 100 - used));
  return {
    available: true,
    remaining: Math.floor(remaining),
    tone: remaining >= 50 ? "green" : remaining >= 20 ? "yellow" : "red",
    stale: now - captured > LIMIT_STALE_MS,
    capturedAt: sample.capturedAt,
    resetsAt: sample.resetsAt,
  };
}
