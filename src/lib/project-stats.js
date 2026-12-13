import ObserverCore from "../../shared/observer-core.js";

// A recent write only says the log changed lately; it does not prove an agent is running.
export const RECENT_WRITE_WINDOW_MS = 30 * 60 * 1000;

const isDirectory = (cwd) => Boolean(cwd) && cwd !== "未分类";
const earlier = (left, right) => (!left || (right && right < left) ? right || left : left);
const later = (left, right) => (right && right > (left || "") ? right : left);

function emptyStats() {
  return { sessions: 0, subagents: 0, first: "", latest: "", tokens: {}, totalTokens: null, withoutTokens: 0, costUsd: 0, unpriced: 0, priced: 0 };
}

function addSession(stats, session) {
  stats[session.isSubagent ? "subagents" : "sessions"] += 1;
  stats.first = earlier(stats.first, session.startedAt);
  stats.latest = later(stats.latest, session.latest);
  const usage = session.aggregateToken;
  if (!ObserverCore.hasTokenUsageData(usage)) {
    stats.withoutTokens += 1;
    return;
  }
  const source = session.sourceType || "unknown";
  const total = ObserverCore.tokenCountedTotal(usage, source);
  stats.tokens[source] = (stats.tokens[source] || 0) + total;
  stats.totalTokens = (stats.totalTokens || 0) + total;
  // The estimate counts only when the server priced all of the session's tokens.
  const billable = ObserverCore.tokenInputTotal(usage, source) + (Number(usage.output) || 0);
  if (!billable) return;
  if (Number(session.knownTokenTotal) >= billable) {
    stats.priced += 1;
    stats.costUsd += Number(session.estimatedUsd) || 0;
  } else stats.unpriced += 1;
}

// `groups` and `unassigned` come from projectSummary(); every session is counted once.
export function buildProjectRows({ groups, unassigned }, sessions) {
  const byDirectory = new Map();
  const seen = new Set();
  for (const session of sessions) {
    if (!session.sessionId || seen.has(session.sessionId)) continue;
    seen.add(session.sessionId);
    const list = byDirectory.get(session.cwd) || [];
    list.push(session);
    byDirectory.set(session.cwd, list);
  }

  const entries = [
    ...groups.map((group) => ({ id: `project:${group.id}`, name: group.name, directories: group.rows.map((row) => row.cwd) })),
    ...unassigned.map((row) => ({ id: `dir:${row.cwd}`, name: String(row.cwd || "").split("/").filter(Boolean).at(-1) || row.cwd, directories: [row.cwd] })),
  ];

  return entries
    .filter((entry) => entry.id.startsWith("project:") || isDirectory(entry.directories[0]))
    .map((entry) => {
      const stats = emptyStats();
      const directories = entry.directories.filter(isDirectory).map((cwd) => {
        let latest = "";
        let commandSession = null;
        for (const session of byDirectory.get(cwd) || []) {
          addSession(stats, session);
          latest = later(latest, session.latest);
          const resumable = !session.isSubagent && ["codex", "claude"].includes(session.sourceType);
          if (resumable && (!commandSession || String(session.latest || "") > String(commandSession.latest || ""))) commandSession = session;
        }
        return { cwd, latest, commandSession };
      }).sort((left, right) => right.latest.localeCompare(left.latest));
      return { ...entry, ...stats, directories, costUsd: stats.priced && !stats.unpriced ? stats.costUsd : null };
    });
}
