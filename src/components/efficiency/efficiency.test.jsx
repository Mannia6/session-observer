import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MantineProvider } from "@mantine/core";
import { formatDuration, formatRate, modelTimeQuality, UNAVAILABLE } from "../../lib/efficiency";
import { EfficiencySummary } from "./efficiency-summary";
import { EfficiencyWorkspace } from "./efficiency-workspace";
import aggregateModule from "../../../server/efficiency/aggregate.js";

vi.mock("../data-chart", () => ({ ChartPlot: ({ label }) => <div role="img" aria-label={label} /> }));

const now = Date.now();
const request = (provider, extra = {}) => ({ provider, session: `${provider}-s`, agent: `${provider}-s`, sub: 0, project: "/work/app",
  model: `${provider}-model`, effort: "high", start: now - 120_000, end: now - 60_000, quality: provider === "claude" ? "measured" : "derived",
  origin: "record", afterCheck: 0, input: 10, cacheRead: 90, cacheWrite: 0, output: 5, reasoning: null, ...extra });
// The same aggregation as the server, so the views are tested against its real shape.
const report = (requests) => ({ generatedAt: now, status: "ready", source: { pendingFiles: 0, failedFiles: 0, skippedLines: 0 },
  ...aggregateModule.aggregate({ facts: { requests, spans: [], quota: [], hits: [], titles: [] }, from: now - 3_600_000, to: now }) });
const live = { supported: true, intervalSeconds: 5, live: { system: { cpuPercent: 12, memUsedBytes: 2 * 1024 ** 3, memTotalBytes: 8 * 1024 ** 3 },
  agents: [{ provider: "claude", processes: 3, cpuPercent: 40, rssBytes: 512 * 1024 ** 2, longestRunSec: 90 }], monitor: null } };

function stubFetch(requests) {
  const fetch = vi.fn(async (url) => ({ ok: true, json: async () => (String(url).startsWith("/api/efficiency/live") ? live
    : String(url).startsWith("/api/efficiency/settings") ? { ...live, intervalSeconds: 10 } : report(requests)) }));
  vi.stubGlobal("fetch", fetch);
  return fetch;
}
const show = (node) => render(<MantineProvider>{node}</MantineProvider>);

describe("efektivita agentů", () => {
  afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

  it("neznámé hodnoty nikdy nezobrazí jako nulu", () => {
    expect(formatDuration(null)).toBe(UNAVAILABLE);
    expect(formatRate(undefined)).toBe(UNAVAILABLE);
    expect(formatDuration(0)).toBe("0 s");
    expect(modelTimeQuality({ measuredShare: 0 })).toBe("odvozeno z časových značek");
  });

  it("přehled ukáže karty vedle sebe, chybějící kvótu a odkaz na porovnání", async () => {
    stubFetch([request("codex"), request("claude")]);
    const open = vi.fn();
    show(<EfficiencySummary limits={null} onOpenDetail={open} />);
    const claude = await screen.findByRole("article", { name: "Claude Code" });
    await waitFor(() => expect(claude).toHaveTextContent("Běží · 3 proc."));
    expect(claude).toHaveTextContent("claude-model");
    expect(claude).toHaveTextContent("512 MiB");
    const codex = screen.getByRole("article", { name: "Codex" });
    expect(codex).toHaveTextContent("Neběží");
    expect(within(codex).getByText("Zbývá z 5 h").nextSibling).toHaveTextContent(UNAVAILABLE);
    fireEvent.click(screen.getByRole("button", { name: "Podrobné porovnání" }));
    expect(open).toHaveBeenCalled();
  });

  it("záložka porovná agenty, posílá filtry a mění interval měření", async () => {
    const fetch = stubFetch([request("codex"), request("claude")]);
    show(<EfficiencyWorkspace />);
    const comparison = await screen.findByRole("region", { name: "Porovnání agentů" });
    expect(within(comparison).getByRole("columnheader", { name: "Codex" })).toBeInTheDocument();
    expect(within(comparison).getByRole("columnheader", { name: "Claude Code" })).toBeInTheDocument();
    expect(within(comparison).getByRole("row", { name: /z toho uvažování/ })).toHaveTextContent(UNAVAILABLE);
    fireEvent.change(screen.getByLabelText("Model"), { target: { value: "codex-model" } });
    await waitFor(() => expect(fetch.mock.calls.some(([url]) => url === "/api/efficiency?range=24h&model=codex-model")).toBe(true));
    fireEvent.change(screen.getByLabelText("Měření CPU a RAM po"), { target: { value: "10" } });
    await waitFor(() => expect(fetch.mock.calls.some(([url, options]) => url === "/api/efficiency/settings" && options.method === "PUT")).toBe(true));
  });
});
