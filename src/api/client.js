/**
 * API client for the Session Observer backend.
 * @module apiClient
 */

/**
 * @typedef {Object} FetchEventsParams
 * @property {string} [mode] - "observe" | "raw"
 * @property {string} [platform]
 * @property {string} [model]
 * @property {string} [type]
 * @property {string} [sessionId]
 * @property {string} [q] - Search query
 * @property {number} [offset]
 * @property {number} [limit]
 * @property {string} [order] - "asc" | "desc"
 */

/** Build URL query string from params, omitting empty values */
function buildQuery(params = {}) {
  const search = new URLSearchParams();
  Object.entries(params).forEach(([key, value]) => {
    if (value === "" || value == null) return;
    search.set(key, String(value));
  });
  return search.toString();
}

const ERROR_MESSAGES = {
  "Source record changed; reload the session before opening this event": "Zdrojový záznam se změnil; před otevřením události obnovte relaci.",
  "Event not found; reload search results": "Událost nebyla nalezena; obnovte výsledky hledání.",
  "Dialogue cache requires Node.js with SQLite support": "Cache konverzací vyžaduje Node.js s podporou SQLite.",
  "Dialogue not found; reload the session": "Konverzace nebyla nalezena; obnovte relaci.",
  "Dialogue changed or is unavailable; reload the session": "Konverzace se změnila nebo není dostupná; obnovte relaci.",
  "Dialogue changed or is unavailable; reload search results": "Konverzace se změnila nebo není dostupná; obnovte výsledky hledání.",
  "Query exceeded its memory budget": "Dotaz překročil paměťový limit.",
  "Query worker could not start": "Proces dotazu se nepodařilo spustit.",
  "Query worker stopped; retry the operation": "Proces dotazu skončil; zkuste operaci znovu.",
  "Query timed out; narrow the range and retry": "Dotaz překročil časový limit; zúžte rozsah a zkuste to znovu.",
  "Query cancelled": "Dotaz byl zrušen.",
  "Query queue is full; retry shortly": "Fronta dotazů je plná; zkuste to za chvíli znovu.",
  "Combined memory budget reached; operation cancelled safely": "Byl dosažen společný paměťový limit; operace byla bezpečně zrušena.",
  "Query cancelled by recovery action": "Dotaz byl zrušen při obnově služby.",
  "Query cancelled by user": "Dotaz byl zrušen uživatelem.",
  "Server stopped": "Server byl zastaven.",
  "Event not found or source was removed": "Událost nebyla nalezena nebo byl zdroj odstraněn.",
  "Session not found": "Relace nebyla nalezena.",
  "Invalid event cursor; reload this view": "Neplatná pozice události; obnovte tento pohled.",
  "Source transcripts are read-only; enable OBSERVER_ALLOW_SOURCE_MUTATIONS explicitly": "Zdrojové relace jsou pouze pro čtení.",
  "Request body exceeds 64 KiB": "Tělo požadavku překračuje 64 KiB.",
  "Invalid JSON body": "Tělo požadavku není platný JSON.",
  "Authentication required": "Je vyžadováno přihlášení.",
  "Internal server error": "Vnitřní chyba serveru.",
  "Codex usage request failed": "Načtení využití Codexu selhalo.",
  "Cross-site requests are not allowed": "Požadavky z jiného webu nejsou povoleny.",
  "Index window switch failed": "Změna časového rozsahu indexu selhala.",
  "Invalid URL": "Neplatná adresa URL.",
  "Invalid live speed history range": "Neplatný časový rozsah historie rychlosti.",
  "Invalid live speed history source": "Neplatný zdroj historie rychlosti.",
  "Invalid tool call id": "Neplatné ID volání nástroje.",
  "Invalid efficiency range": "Neplatný časový rozsah statistik efektivity.",
  "Invalid efficiency filter": "Neplatný filtr statistik efektivity.",
  "Missing request protection header": "Chybí ochranná hlavička požadavku.",
  "Search text must be 512 characters or fewer": "Hledaný text může mít nejvýše 512 znaků.",
  "Source changed during dialogue caching; retry search": "Zdroj se při vytváření cache změnil; opakujte hledání.",
  "Transcript export is no longer provided": "Export přepisu již není dostupný.",
  "Unsupported query operation": "Nepodporovaná operace dotazu.",
  "Untrusted Host": "Nedůvěryhodný hostitel.",
  "Untrusted Origin": "Nedůvěryhodný původ požadavku.",
  "eventId required": "Je vyžadováno ID události.",
  "left and right session ids required": "Jsou vyžadována ID obou relací.",
  "sessionId and newName required": "Je vyžadováno ID relace a nový název.",
  "sessionId required": "Je vyžadováno ID relace.",
  "sessionIds array required": "Je vyžadován seznam ID relací.",
  "not found": "Nenalezeno.",
};

export function errorMessage(message, status) {
  if (!message) return `Požadavek selhal: ${status}`;
  return ERROR_MESSAGES[message] || `Chyba služby: ${message}`;
}

async function request(url, options) {
  let response;
  try {
    response = await fetch(url, { ...options, headers: { "X-Observer-Request": "1", ...options?.headers } });
  } catch (error) {
    if (error.name === "AbortError") throw error;
    throw new Error(`Chyba připojení: ${error.message || "požadavek selhal"}`);
  }

  let payload;
  try {
    payload = await response.json();
  } catch {
    throw new Error(`Neplatná odpověď JSON: ${response.status} ${response.statusText}`);
  }

  if (!response.ok) {
    throw new Error(errorMessage(payload?.error, response.status));
  }
  return payload;
}

async function requestDownload(url) {
  let response;
  try {
    response = await fetch(url);
  } catch (error) {
    throw new Error(`Chyba připojení: ${error.message || "požadavek selhal"}`);
  }

  if (!response.ok) {
    let payload = null;
    try {
      payload = await response.json();
    } catch {
      // fall back to status text below
    }
    throw new Error(errorMessage(payload?.error, response.status));
  }

  const disposition = response.headers.get("content-disposition") || "";
  const filenameMatch = disposition.match(/filename="([^"]+)"/i);
  return {
    blob: await response.blob(),
    filename: filenameMatch?.[1] || "session-export.md",
  };
}

export const apiClient = {
  fetchUsageHistory(params, options) { return request(`/api/usage-history?${buildQuery(params)}`, options); },
  fetchUsageHistoryStatus(options) { return request("/api/usage-history/status", options); },
  refreshUsageHistory() { return request("/api/usage-history/refresh", { method: "POST" }); },
  downloadUsageHistory(params, format = "csv") { return requestDownload(`/api/usage-history?${buildQuery({ ...params, format })}`); },
  fetchDiagnostics(options) { return request("/api/diagnostics", options); },
  recoverDiagnostics() { return request("/api/diagnostics/recover", { method: "POST" }); },
  cancelQuery(id) { return request("/api/diagnostics/cancel", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id }) }); },
  fetchLibrary(options) { return request("/api/library", options); },
  saveLibrary(kind, value) { return request("/api/library", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ...value, kind }) }); },
  fetchAudit(options) { return request("/api/audit", options); },
  fetchPricebook(options) { return request("/api/pricebook", options); },
  savePricebook(rates) { return request("/api/pricebook", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ rates }) }); },
  fetchSessionAnalysis(id, options) { return request(`/api/sessions/${encodeURIComponent(id)}/analysis`, options); },
  fetchEvents(params = {}, options = {}) {
    const query = buildQuery(params);
    return request(`/api/events${query ? `?${query}` : ""}`, options);
  },

  fetchEventDetail(eventId, options) {
    const query = buildQuery({ eventId });
    return request(`/api/events/detail?${query}`, options);
  },
  fetchDialogueBody(eventId, params = {}, options) {
    return request(`/api/events/body?${buildQuery({ eventId, ...params })}`, options);
  },
  fetchDialogueContext(eventId, options) {
    return request(`/api/events/context?${buildQuery({ eventId })}`, options);
  },

  fetchWorkReport(options) {
    return request("/api/work-report", options);
  },

  fetchLimits(options) {
    return request("/api/limits", options);
  },

  fetchEfficiency(params, options) {
    return request(`/api/efficiency?${buildQuery(params)}`, options);
  },

  fetchEfficiencyLive(options) {
    return request("/api/efficiency/live", options);
  },

  setEfficiencyInterval(intervalSeconds) {
    return request("/api/efficiency/settings", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ intervalSeconds }),
    });
  },

  fetchSessions(options) {
    return request("/api/sessions", options);
  },

  fetchSessionReplay(sessionId, limit = 500, options, callId) {
    const query = buildQuery({ limit, callId });
    return request(`/api/sessions/${encodeURIComponent(sessionId)}/replay?${query}`, options);
  },

  compareSessions(left, right) {
    const query = buildQuery({ left, right });
    return request(`/api/sessions/compare?${query}`);
  },

  fetchSessionAnnotation(sessionId) {
    return request(`/api/sessions/${encodeURIComponent(sessionId)}/annotation`);
  },

  saveSessionAnnotation(sessionId, annotation) {
    return request(`/api/sessions/${encodeURIComponent(sessionId)}/annotation`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(annotation || {}),
    });
  },

  fetchObservability(options) {
    return request("/api/observability", options);
  },

  recalculateObservability(options) {
    return request("/api/observability/recalculate", {
      method: "POST",
      ...options,
    });
  },

  fetchCodexUsage() {
    return request("/api/codex-usage");
  },

  refreshCodexUsage() {
    return request("/api/codex-usage/refresh", {
      method: "POST",
    });
  },

  fetchIndexWindow() {
    return request("/api/index-window");
  },

  setIndexWindow(days) {
    return request("/api/index-window", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ days }),
    });
  },

  renameSession(sessionId, newName) {
    return request("/api/sessions/rename", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ sessionId, newName }),
    });
  },

  deleteSession(sessionId) {
    return request(`/api/sessions/${encodeURIComponent(sessionId)}`, {
      method: "DELETE",
    });
  },

  batchDeleteSessions(sessionIds) {
    return request("/api/sessions/batch-delete", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ sessionIds }),
    });
  },

  exportSession(sessionId, options = {}) {
    const query = buildQuery({
      format: options.format || "markdown",
      sanitize: options.sanitize === false ? 0 : 1,
    });
    return requestDownload(`/api/sessions/${encodeURIComponent(sessionId)}/export?${query}`);
  },
};
