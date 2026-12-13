/** Czech labels and formatting for the agent efficiency views. Unknown values stay unknown. */
export const UNAVAILABLE = "Nedostupné";

export const AGENTS = [{ key: "codex", label: "Codex" }, { key: "claude", label: "Claude Code" }];
export const agentLabel = (key) => AGENTS.find((agent) => agent.key === key)?.label || key;

export const RANGE_OPTIONS = [
  { value: "1h", label: "1 h" }, { value: "5h", label: "5 h" }, { value: "24h", label: "24 h" },
  { value: "7d", label: "7 dní" }, { value: "30d", label: "30 dní" }, { value: "custom", label: "Vlastní" },
];

export const QUOTA_WINDOWS = [{ key: "fiveHour", label: "Pětihodinová kvóta" }, { key: "week", label: "Týdenní kvóta" }];

const known = (value) => value !== null && value !== undefined && Number.isFinite(Number(value));
const decimal = (value, digits) => Number(value).toLocaleString("cs-CZ", { maximumFractionDigits: digits });

export const formatCount = (value) => (known(value) ? decimal(value, 0) : UNAVAILABLE);
export const formatRate = (value, unit = "", digits = 1) => (known(value) ? `${decimal(value, digits)}${unit}` : UNAVAILABLE);
export const formatShare = (value) => (known(value) ? `${decimal(value * 100, 1)} %` : UNAVAILABLE);
export const formatPercent = (value) => (known(value) ? `${decimal(value, 1)} %` : UNAVAILABLE);

export function formatDuration(ms) {
  if (!known(ms)) return UNAVAILABLE;
  const seconds = Math.round(ms / 1000);
  if (seconds < 60) return `${seconds} s`;
  const minutes = Math.round(seconds / 60);
  if (minutes < 60) return `${minutes} min`;
  return `${decimal(Math.floor(minutes / 60), 0)} h ${String(minutes % 60).padStart(2, "0")} min`;
}

export function formatBytes(bytes) {
  if (!known(bytes)) return UNAVAILABLE;
  return bytes >= 1024 ** 3 ? `${decimal(bytes / 1024 ** 3, 2)} GiB` : `${decimal(bytes / 1024 ** 2, 0)} MiB`;
}

export function formatTokens(value) {
  if (!known(value)) return UNAVAILABLE;
  if (value >= 1e9) return `${decimal(value / 1e9, 2)} mld.`;
  if (value >= 1e6) return `${decimal(value / 1e6, 2)} mil.`;
  if (value >= 1e3) return `${decimal(value / 1e3, 1)} tis.`;
  return decimal(value, 0);
}

export const projectName = (path) => (path ? path.split(/[/\\]/).filter(Boolean).at(-1) || path : "Neznámý projekt");

export const sessionName = (session) => session.title || `${agentLabel(session.provider)} ${String(session.id || session.session).slice(0, 8)}`;

export function formatTime(value, rangeMs = 0) {
  const options = rangeMs > 36 * 3_600_000
    ? { day: "numeric", month: "numeric", hour: "2-digit", minute: "2-digit" }
    : { hour: "2-digit", minute: "2-digit" };
  return new Date(value).toLocaleString("cs-CZ", options);
}

/** How the model time of a provider was obtained. */
export function modelTimeQuality(row) {
  if (row?.measuredShare == null) return "";
  if (row.measuredShare === 0) return "odvozeno z časových značek";
  if (row.measuredShare === 1) return "změřeno";
  return `změřeno u ${Math.round(row.measuredShare * 100)} % požadavků, zbytek odvozen`;
}
