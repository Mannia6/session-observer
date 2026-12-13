/** Assigns the agents' live states (from the efficiency sampler) to project rows. */
export const AGENT_NAMES = {
  codex: { name: "Codex", title: {
    working: "Codex má v tomto projektu rozpracované kolo.",
    waiting: "Codex se ptá a čeká na odpověď.",
    unverified: "Kolo není uzavřené, ale nelze ověřit, že Codex pracuje (např. čeká na schválení).",
  } },
  claude: { name: "Claude", title: {
    working: "Claude Code hlásí, že pracuje.",
    waiting: "Claude Code hlásí, že čeká na uživatele.",
    unverified: "Claude Code běží, ale svůj stav neuvádí.",
  } },
};
const TEXT = { working: "pracuje", waiting: "čeká na vás", unverified: "neověřeno" };
const PROVIDERS = Object.keys(AGENT_NAMES);

// Older readings are not shown: the sampler stopped or the computer slept.
const isFresh = (live, now) => now - (live?.live?.sampledAt || 0) <= Math.max(30_000, (live?.intervalSeconds || 5) * 3000);

export function projectActivity(rows, sessions, live, now = Date.now()) {
  const result = new Map();
  const entries = isFresh(live, now) ? live.live.activity || [] : [];
  if (!entries.length) return result;
  const rowOf = new Map();
  for (const row of rows) for (const { cwd } of row.directories) rowOf.set(cwd, row.id);
  const directoryOf = new Map(sessions.map((session) => [session.sessionId, session.cwd]));

  const found = new Map();
  for (const { provider, session, cwd, state } of entries) {
    // The session's own project first; a session not listed yet is placed by its directory.
    const id = rowOf.get(directoryOf.get(session)) ?? rowOf.get(cwd);
    if (!id || !AGENT_NAMES[provider]) continue;
    if (!found.has(id)) found.set(id, new Set());
    found.get(id).add(`${provider}:${state}`);
  }
  for (const [id, states] of found) {
    const having = (state) => PROVIDERS.filter((provider) => states.has(`${provider}:${state}`));
    result.set(id, {
      working: having("working"),
      waiting: having("waiting"),
      // A confirmed state of the same agent outweighs an unverified one.
      unverified: having("unverified").filter((provider) => !having("working").includes(provider) && !having("waiting").includes(provider)),
    });
  }
  return result;
}

export const isActive = (agents) => Boolean(agents && (agents.working.length || agents.waiting.length));

export function activityLabels(agents) {
  if (!agents) return [];
  return ["working", "waiting", "unverified"].flatMap((state) => agents[state].map((provider) => (
    { provider, state, text: `${AGENT_NAMES[provider].name} ${TEXT[state]}` })));
}
