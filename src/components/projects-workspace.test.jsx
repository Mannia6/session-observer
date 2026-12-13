import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MantineProvider } from "@mantine/core";
import { buildProjectRows } from "../lib/project-stats";
import { projectSummary } from "./project-groups";
import { ProjectsWorkspace } from "./projects-workspace";

const id = "12345678-1234-1234-1234-123456789abc";
const usage = { input: 10, output: 5, total: 15, cacheReadInput: 100, cacheCreationInput: 0 };
const sessions = [
  { sessionId: id, cwd: "/w/alfa", sourceType: "codex", startedAt: "2026-01-01T09:00:00Z", latest: "2026-01-01T10:00:00Z", aggregateToken: usage, estimatedUsd: 1, knownTokenTotal: 115 },
  { sessionId: "child", cwd: "/w/alfa", sourceType: "claude", isSubagent: true, startedAt: "2026-01-01T08:00:00Z", latest: "2026-01-01T11:00:00Z", aggregateToken: usage, estimatedUsd: 2, knownTokenTotal: 115 },
  { sessionId: "2", cwd: "/w/beta", sourceType: "claude", latest: "2026-01-03T10:00:00Z", aggregateToken: usage, estimatedUsd: 0, knownTokenTotal: 0 },
  { sessionId: "3", cwd: "/w/web", sourceType: "qwen", latest: "2026-01-02T10:00:00Z" },
  { sessionId: "4", cwd: "", latest: "2026-01-04T10:00:00Z" },
];
const rowsOf = (list, projects = []) => buildProjectRows(projectSummary(projects, list), list);
const names = () => [...document.querySelectorAll("tr[data-project]")].map((row) => row.dataset.project);
const view = () => render(<MantineProvider><ProjectsWorkspace sessions={sessions} /></MantineProvider>);

describe("statistiky projektů", () => {
  it("počítá každou relaci jednou, sjednocuje cache a skrývá neúplný odhad", () => {
    const [alfa, beta, web] = rowsOf([...sessions, sessions[0]]);
    expect(alfa).toMatchObject({ sessions: 1, subagents: 1, first: "2026-01-01T08:00:00Z", tokens: { codex: 15, claude: 115 }, totalTokens: 130, costUsd: 3 });
    expect(beta.costUsd).toBeNull();
    expect(web).toMatchObject({ totalTokens: null, withoutTokens: 1, costUsd: null });
  });
});

describe("záložka Projekty", () => {
  beforeEach(() => window.localStorage.clear());
  afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

  it("řadí, filtruje a trvale ukládá stav s oblíbenými (včetně dřívějších)", () => {
    window.localStorage.setItem("ai-monitor.favorite-projects", JSON.stringify(["dir:/w/web"]));
    const first = view();
    expect(names()).toEqual(["beta", "web", "alfa"]);
    fireEvent.click(screen.getByRole("button", { name: /^Název projektu/ }));
    expect(names()).toEqual(["alfa", "beta", "web"]);
    fireEvent.click(screen.getByRole("button", { name: /^Tokeny celkem/ }));
    expect(names()).toEqual(["alfa", "beta", "web"]);
    fireEvent.change(screen.getByLabelText("Stav projektu alfa"), { target: { value: "testing" } });
    first.unmount();
    view();
    expect(screen.getByLabelText("Stav projektu alfa")).toHaveValue("testing");
    expect(screen.getByRole("button", { name: "Oblíbený projekt: web" })).toHaveAttribute("aria-pressed", "true");
    fireEvent.change(screen.getByLabelText("Filtr stavu projektu"), { target: { value: "testing" } });
    expect(names()).toEqual(["alfa"]);
    fireEvent.change(screen.getByLabelText("Filtr stavu projektu"), { target: { value: "all" } });
    fireEvent.click(screen.getByLabelText("Jen oblíbené"));
    expect(names()).toEqual(["web"]);
  });

  it("zvýrazní aktivní projekty a přesune je nahoru jen při výchozím řazení", async () => {
    const activity = [
      { provider: "codex", session: id, cwd: "/w/alfa", state: "working" },
      { provider: "claude", session: "child", cwd: "/w/alfa", state: "working" },
      { provider: "claude", session: "3", cwd: "/w/web", state: "unverified" },
    ];
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ intervalSeconds: 5, live: { sampledAt: Date.now(), activity } }), { headers: { "Content-Type": "application/json" } })));
    view();
    await waitFor(() => expect(names()).toEqual(["alfa", "beta", "web"]));
    const row = document.querySelector('tr[data-project="alfa"]');
    expect(row).toHaveAttribute("data-activity", "codex claude");
    expect(within(row).getByText("Codex pracuje")).toBeInTheDocument();
    expect(within(row).getByText("Claude pracuje")).toBeInTheDocument();
    expect(document.querySelector('tr[data-project="web"]')).not.toHaveAttribute("data-activity");
    expect(screen.getByText("Claude neověřeno")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /^Poslední aktivita/ }));
    expect(names()).toEqual(["alfa", "web", "beta"]);
    fireEvent.click(screen.getByRole("button", { name: /^Poslední aktivita/ }));
    expect(names()).toEqual(["beta", "web", "alfa"]);
  });

  it("po rozbalení řádku přepíná adresář a kopíruje příkazy", async () => {
    window.localStorage.setItem("ai-dilna-projects-v1", JSON.stringify([{ id: "p", name: "Dílna", directories: ["/w/alfa", "/w/beta"] }]));
    const writeText = vi.fn().mockResolvedValue(undefined);
    vi.stubGlobal("navigator", { ...navigator, clipboard: { writeText } });
    view();
    expect(screen.queryByText("Příkazy pro Ubuntu")).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Podrobnosti a Ubuntu: Dílna" }));
    const detail = within(document.querySelector(".projects-detail"));
    fireEvent.change(detail.getByLabelText("Pracovní adresář projektu"), { target: { value: "/w/alfa" } });
    fireEvent.click(detail.getByRole("button", { name: "Kopírovat: Pokračovat v relaci" }));
    await waitFor(() => expect(writeText).toHaveBeenCalledWith(`cd '/w/alfa' && codex resume '${id}'`));
  });
});
