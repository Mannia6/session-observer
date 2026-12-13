function shellQuote(value) {
  return `'${value.replace(/'/g, "'\\''")}'`;
}

export function sessionCommands(session, selectedSessionId) {
  const cwd = typeof session?.cwd === "string" && session.cwd.startsWith("/") && !session.cwd.includes("\0") ? session.cwd : "";
  const agent = session?.sourceType === "codex" ? "codex" : session?.sourceType === "claude" ? "claude" : "";
  const id = !session?.isSubagent && session?.sessionId === selectedSessionId && /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(selectedSessionId || "") ? selectedSessionId : "";
  const prefix = cwd && agent ? `cd ${shellQuote(cwd)} && ${agent}` : "";
  return { cwd, start: prefix, resume: prefix && id ? `${prefix} ${agent === "codex" ? "resume" : "--resume"} ${shellQuote(id)}` : "" };
}
