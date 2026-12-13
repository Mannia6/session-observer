import { within, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { App } from "../app";

function jsonResponse(payload) {
  return {
    ok: true,
    json: async () => payload,
  };
}

function mockFetch() {
  return vi.fn(async (input) => {
    const url = String(input);

    if (url.startsWith("/api/events")) {
      return jsonResponse({
        events: [],
        sessions: [
          {
            sessionId: "sess-42",
            sessionTitle: "rename flow",
            fallbackTitle: "rename flow",
            sourceType: "claude",
            latest: "2026-04-20T00:00:00.000Z",
            count: 24,
            cwd: "/Users/me/code/session-observer",
            aggregateToken: {
              input: 3200,
              output: 420,
              total: 3620,
              cachedInput: 1200,
              reasoningOutput: 0,
            },
            models: ["gpt-5.4"],
          },
        ],
        meta: {
          models: ["gpt-5.4"],
          types: ["Tool_Call"],
          platforms: ["codex", "claude"],
        },
        totalVisible: 0,
        totalMatching: 0,
        page: { offset: 0, limit: 250, hasMore: false },
        generatedAt: "2026-04-20T00:00:00.000Z",
        codexVersion: "0.1.0",
        claudeVersion: "1.0.0",
      });
    }

    if (url.startsWith("/api/sessions")) {
      return jsonResponse({
        groups: {},
        total: 0,
        generatedAt: "2026-04-20T00:00:00.000Z",
      });
    }

    if (url.startsWith("/api/observability")) {
      return jsonResponse({
        generatedAt: "2026-04-20T00:00:00.000Z",
        summary: {
          health: { eventsTotal: 0, sessionsTotal: 0, alertEvents: 0 },
          tokens: {
            effectiveTotal: 0,
            windows: { day: { total: 0, platforms: [] }, week: { total: 0, platforms: [] } },
          },
          alerts: { total: 0, recent: [], byType: [], byPlatform: [] },
          tools: { totalCalls: 0, totalResults: 0, topTools: [] },
          workspaces: { topWorkspaces: [] },
        },
      });
    }

    if (url.startsWith("/api/codex-usage/refresh")) {
      return jsonResponse({
        status: "not-installed",
        installed: false,
        limits: [],
      });
    }

    if (url === "/api/codex-usage") {
      return jsonResponse({
        status: "idle",
        installed: null,
        limits: [],
      });
    }

    throw new Error(`Unexpected fetch: ${url}`);
  });
}

function fetchedUrls() {
  return fetch.mock.calls.map(([input]) => String(input));
}

function fetchedEventUrls() {
  return fetchedUrls().filter((url) => url.startsWith("/api/events"));
}

function mockFetchWithDelayedSearch() {
  const baseFetch = mockFetch();
  let resolveSearch;
  const fetcher = vi.fn((input) => {
    const url = String(input);
    if (url.startsWith("/api/events") && url.includes("q=incident")) {
      return new Promise((resolve) => {
        resolveSearch = () => resolve(jsonResponse({
          events: [],
          sessions: [],
          meta: { models: [], types: [], platforms: [] },
          totalVisible: 0,
          totalMatching: 0,
          page: { offset: 0, limit: 250, hasMore: false },
          generatedAt: "2026-04-20T00:00:01.000Z",
        }));
      });
    }
    return baseFetch(input);
  });
  fetcher.resolveSearch = () => resolveSearch?.();
  return fetcher;
}

function mockFetchWithStreamSessionEvent() {
  return vi.fn(async (input) => {
    const url = String(input);

    if (url.startsWith("/api/events") && url.includes("sessionId=sess-event")) {
      return jsonResponse({
        events: [
          {
            eventId: "detail-event",
            time: "2026-04-20T10:10:00.000Z",
            sessionId: "sess-event",
            sessionTitle: "Incident triage",
            sourceType: "codex",
            model: "gpt-5.5",
            callType: "Agent",
            summary: "Agent answered the incident",
            content: "Agent answered the incident",
          },
        ],
        sessions: [],
        meta: { models: [], types: [], platforms: [] },
        totalVisible: 1,
        totalMatching: 1,
        page: { offset: 0, limit: 500, hasMore: false },
        generatedAt: "2026-04-20T10:11:00.000Z",
      });
    }

    if (url.startsWith("/api/events")) {
      return jsonResponse({
        events: [
          {
            eventId: "stream-event",
            time: "2026-04-20T10:10:00.000Z",
            sessionId: "sess-event",
            sessionTitle: "Incident triage",
            sourceType: "codex",
            model: "gpt-5.5",
            callType: "Agent",
            summary: "Agent answered the incident",
            content: "Agent answered the incident",
          },
        ],
        sessions: [
          {
            sessionId: "sess-event",
            sessionTitle: "Incident triage",
            fallbackTitle: "Incident triage",
            sourceType: "codex",
            latest: "2026-04-20T10:10:00.000Z",
            count: 1,
            cwd: "/repo",
            models: ["gpt-5.5"],
          },
        ],
        meta: { models: ["gpt-5.5"], types: ["Agent"], platforms: ["codex"] },
        totalVisible: 1,
        totalMatching: 1,
        page: { offset: 0, limit: 250, hasMore: false },
        generatedAt: "2026-04-20T10:11:00.000Z",
        codexVersion: "0.1.0",
        claudeVersion: "1.0.0",
      });
    }

    if (url.startsWith("/api/sessions")) {
      return jsonResponse({
        groups: {},
        total: 0,
        generatedAt: "2026-04-20T10:11:00.000Z",
      });
    }

    if (url.startsWith("/api/observability")) {
      return jsonResponse({
        generatedAt: "2026-04-20T10:11:00.000Z",
        summary: {
          health: { eventsTotal: 1, sessionsTotal: 1, alertEvents: 0 },
          tokens: {
            effectiveTotal: 0,
            windows: { day: { total: 0, platforms: [] }, week: { total: 0, platforms: [] } },
          },
          alerts: { total: 0, recent: [], byType: [], byPlatform: [] },
          tools: { totalCalls: 0, totalResults: 0, topTools: [] },
          workspaces: { topWorkspaces: [] },
        },
      });
    }

    throw new Error(`Unexpected fetch: ${url}`);
  });
}

function waitForStartupTimers() {
  return new Promise((resolve) => {
    window.setTimeout(resolve, 220);
  });
}

describe("App URL state", () => {
  beforeEach(() => {
    vi.stubGlobal("fetch", mockFetch());
    window.history.replaceState(null, "", "/");
  });

  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
    window.history.replaceState(null, "", "/");
  });

  test("upozorní na nedostupná metadata Codexu v izolovaném režimu", async () => {
    const baseFetch = mockFetch();
    vi.stubGlobal("fetch", vi.fn((input) => String(input) === "/api/diagnostics"
      ? Promise.resolve(jsonResponse({ codexStateMetadata: "disabled", allowSourceMutations: false }))
      : baseFetch(input)));
    render(<App />);
    expect(await screen.findByText(/Doplňková metadata z databáze Codexu jsou nedostupná/)).toBeInTheDocument();
  });

  test("hydrates the current interface from URL search params", async () => {
    window.history.replaceState(
      null,
      "",
      "/?tab=sessions&q=observer&model=gpt-5.4&type=Tool_Call&platform=claude&qf=alert&mode=raw&sort=asc&from=2026-04-19T10:00&to=2026-04-19T11:00&tt=35000&sq=rename&sp=claude&named=1&session=sess-42",
    );

    render(<App />);

    expect(await screen.findByDisplayValue("rename")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Další podmínky relací" }));
    expect(await screen.findByLabelText("Pouze pojmenované")).toBeChecked();
    expect(screen.getByDisplayValue("Claude Code")).toBeInTheDocument();
  });

  test("renders a persistent workspace navigation with the current view selected", async () => {
    window.history.replaceState(null, "", "/?tab=stream");

    render(<App />);

    const navigation = await screen.findByRole("navigation", { name: "Hlavní navigace" });
    expect(navigation).toBeInTheDocument();
    expect(screen.getByTestId("instrument-rail")).toBeInTheDocument();
    expect(screen.getByTestId("workspace-canvas")).toHaveAttribute("data-workbench-view", "stream");
    expect(screen.getByRole("radio", { name: "Události" })).toBeChecked();
    expect(screen.getByText("AI MONITOR V1.2")).toBeInTheDocument();
    expect(screen.getByRole("navigation", { name: "Hlavní navigace" })).toBeInTheDocument();
  });

  test("writes key workspace state back into the URL", async () => {
    render(<App />);

    const searchInput = await screen.findByPlaceholderText("Obsah konverzace uživatele / agenta");
    fireEvent.change(searchInput, { target: { value: "incident" } });
    fireEvent.click(screen.getByRole("button", { name: "Hledat" }));
    fireEvent.click(screen.getByRole("radio", { name: "Surová data" }));
    fireEvent.click(screen.getByRole("radio", { name: "Relace" }));

    await waitFor(() => {
      expect(window.location.search).toContain("tab=sessions");
      expect(window.location.search).toContain("q=incident");
      expect(window.location.search).toContain("mode=raw");
    });
  });

  test("submits stream search only when the search button is clicked", async () => {
    render(<App />);

    const searchInput = await screen.findByPlaceholderText("Obsah konverzace uživatele / agenta");
    await waitForStartupTimers();
    const initialEventFetchCount = fetchedEventUrls().length;

    fireEvent.change(searchInput, { target: { value: "incident" } });

    expect(screen.getByText("Změny se použijí po stisknutí Hledat")).toBeInTheDocument();
    await waitForStartupTimers();
    expect(fetchedEventUrls()).toHaveLength(initialEventFetchCount);
    expect(window.location.search).not.toContain("q=incident");

    fireEvent.click(screen.getByRole("button", { name: "Hledat" }));

    await waitFor(() => {
      expect(fetchedEventUrls().some((url) => url.includes("q=incident"))).toBe(true);
      expect(window.location.search).toContain("q=incident");
    });
  });

  test("shows loading feedback while a submitted stream search is running", async () => {
    const delayedFetch = mockFetchWithDelayedSearch();
    vi.stubGlobal("fetch", delayedFetch);

    render(<App />);

    const searchInput = await screen.findByPlaceholderText("Obsah konverzace uživatele / agenta");
    await waitForStartupTimers();

    fireEvent.change(searchInput, { target: { value: "incident" } });
    fireEvent.click(screen.getByRole("button", { name: "Hledat" }));

    await waitFor(() => {
      expect(screen.getByText("Probíhá hledání podle aktuálních podmínek...")).toBeInTheDocument();
    });

    delayedFetch.resolveSearch();

    await waitFor(() => {
      expect(screen.getByText("Aktuální hledání: incident")).toBeInTheDocument();
    });
  });

  test("opens session details from a stream event with recent context first", async () => {
    const eventFetch = mockFetchWithStreamSessionEvent();
    vi.stubGlobal("fetch", eventFetch);

    render(<App />);

    expect(await screen.findByText("Agent answered the incident", {}, { timeout: 10000 })).toBeInTheDocument();
    fireEvent.click(screen.getAllByRole("button", { name: /Zobrazit detail relace Incident triage/ })[0]);

    await waitFor(() => {
      expect(fetchedEventUrls().some((url) => (
        url.includes("sessionId=sess-event") &&
        url.includes("order=desc") &&
        url.includes("summary=0")
      ))).toBe(true);
    });

    expect(await screen.findByRole("heading", { name: "Incident triage" }, { timeout: 10000 })).toBeInTheDocument();
    expect(screen.getByRole("tab", { name: "Konverzace" })).toHaveAttribute("aria-selected", "true");
    expect(screen.queryByRole("button", { name: "打开完整对话" })).not.toBeInTheDocument();
  }, 20000);

  test("clears the focused session from the sessions page", async () => {
    window.history.replaceState(null, "", "/?tab=sessions&session=sess-42");

    render(<App />);

    fireEvent.click(await screen.findByRole("button", { name: "Zrušit zaměření sess-42" }));

    await waitFor(() => {
      expect(window.location.search).not.toContain("session=sess-42");
    });
  });

  test("hydrates observability tabs from URL state", async () => {
    window.history.replaceState(null, "", "/?tab=tokens");

    render(<App />);

    expect(await screen.findByRole("heading", { name: "Analýza využití" })).toBeInTheDocument();
    expect(screen.getByRole("radio", { name: "Tokeny" })).toBeChecked();
    await waitFor(() => {
      expect(window.location.search).toContain("tab=tokens");
    });
  });

  test("loads observability and the local Codex usage snapshot in overview", async () => {
    window.history.replaceState(null, "", "/?tab=overview");

    render(<App />);

    expect(await screen.findByRole("heading", { name: "Provozní přehled" })).toBeInTheDocument();
    await waitForStartupTimers();

    // The agent section at the bottom loads lazily and is checked on its own.
    expect(fetchedUrls().filter((url) => !url.startsWith("/api/efficiency")).sort())
      .toEqual(["/api/codex-usage", "/api/diagnostics", "/api/library", "/api/limits", "/api/observability"]);
    await waitFor(() => expect(fetchedUrls()).toContain("/api/efficiency?range=24h"), { timeout: 10_000 });
  }, 20_000);

  test("opens the projects tab in second place and loads only session data", async () => {
    window.history.replaceState(null, "", "/?tab=projects");

    render(<App />);

    expect(await screen.findByRole("region", { name: "Projekty" }, { timeout: 10_000 })).toBeInTheDocument();
    await waitForStartupTimers();

    const items = within(screen.getByRole("radiogroup", { name: "Hlavní pohledy" })).getAllByRole("radio");
    expect(items.map((item) => item.getAttribute("aria-label"))).toEqual(["Přehled", "Projekty", "Tokeny", "Události", "Relace", "Efektivita"]);
    // The live agent state is the sampler's last reading; no log is read for it.
    expect(fetchedUrls().sort()).toEqual(["/api/diagnostics", "/api/efficiency/live", "/api/library", "/api/limits", "/api/sessions"]);
  });

  test("loads only session data when refreshing directly into sessions", async () => {
    window.history.replaceState(null, "", "/?tab=sessions");

    render(<App />);

    expect(await screen.findByRole("textbox", { name: "Hledat relace" })).toBeInTheDocument();
    await waitForStartupTimers();

    expect(fetchedUrls().sort()).toEqual(["/api/diagnostics", "/api/library", "/api/limits", "/api/sessions"]);
  });

  test("maps retired insight URLs to the consolidated overview", async () => {
    window.history.replaceState(null, "", "/?tab=alerts");

    render(<App />);

    expect(await screen.findByRole("heading", { name: "Provozní přehled" })).toBeInTheDocument();
    expect(screen.getByRole("radio", { name: "Přehled" })).toBeChecked();
    await waitFor(() => {
      expect(window.location.search).toContain("tab=overview");
    });
  });

  test("does not trigger global shortcuts while typing in search inputs", async () => {
    render(<App />);

    const searchInput = await screen.findByPlaceholderText("Obsah konverzace uživatele / agenta");
    searchInput.focus();

    expect(screen.getByRole("radio", { name: "Aktivita" })).toBeChecked();
    const fetchCountBeforeTyping = fetch.mock.calls.length;

    fireEvent.keyDown(searchInput, { key: "m" });
    fireEvent.keyDown(searchInput, { key: "t" });
    fireEvent.keyDown(searchInput, { key: "r" });
    fireEvent.keyDown(searchInput, { key: "a" });

    expect(screen.getByRole("radio", { name: "Aktivita" })).toBeChecked();
    expect(fetch).toHaveBeenCalledTimes(fetchCountBeforeTyping);

    const slashEvent = new KeyboardEvent("keydown", {
      key: "/",
      bubbles: true,
      cancelable: true,
    });
    searchInput.dispatchEvent(slashEvent);

    expect(slashEvent.defaultPrevented).toBe(false);
  });

  test("clears the focused session from URL when returning to the global stream", async () => {
    window.history.replaceState(null, "", "/?session=sess-42");

    render(<App />);

    fireEvent.click(await screen.findByRole("button", { name: "Zpět na všechny relace" }));

    await waitFor(() => {
      expect(window.location.search).not.toContain("session=sess-42");
    });
  });
});
