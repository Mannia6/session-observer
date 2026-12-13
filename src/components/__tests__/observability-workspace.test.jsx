import { MantineProvider } from "@mantine/core";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, test, vi } from "vitest";
import { ObservabilityWorkspace } from "../observability-workspace";
import { formatDateTime } from "../../lib/formatters";

const payload = {
  generatedAt: "2026-04-23T12:00:00.000Z",
  index: {
    lastBuiltAt: "2026-04-23T11:59:00.000Z",
    lastError: "",
    cachedFiles: 20,
    reusedFiles: 18,
  },
  runtime: {
    uptimeSeconds: 120,
    memory: {
      rss: 142_400_000,
      heapTotal: 22_800_000,
      heapUsed: 13_100_000,
      external: 2_100_000,
      arrayBuffers: 12_000,
    },
    versions: { codex: "codex-cli 0.130.0", claude: "1.0.0" },
  },
  sources: {
    codex: {
      path: "/Users/me/.codex/sessions",
      exists: true,
      files: 12,
      updatedAt: "2026-04-23T11:50:00.000Z",
    },
    claude: {
      path: "/Users/me/.claude/projects",
      exists: true,
      files: 8,
      updatedAt: "2026-04-23T11:40:00.000Z",
    },
  },
  summary: {
    health: {
      eventsTotal: 1200,
      sessionsTotal: 32,
      platformCount: 2,
      modelCount: 4,
      lastEventAt: "2026-04-23T11:58:00.000Z",
      alertEvents: 3,
    },
    tokens: {
      input: 10_000,
      inputTotal: 16_000,
      output: 2000,
      cachedInput: 6000,
      cacheReadInput: 5000,
      cacheCreationInput: 1000,
      reasoningOutput: 800,
      effectiveTotal: 18_000,
      cost: {
        estimatedUsd: 0.0525,
        knownTokenTotal: 18_000,
        currency: "USD",
        source: "built-in-estimate",
        unknownModels: [],
        byModel: [
          { model: "gpt-5.4", estimatedUsd: 0.035, knownTokenTotal: 12_000 },
          { model: "claude-sonnet-4-6", estimatedUsd: 0.0175, knownTokenTotal: 6000 },
        ],
      },
      windows: {
        day: {
          total: 8000,
          estimatedUsd: 0.018,
          knownTokenTotal: 8000,
          rawTotal: 6000,
          input: 5000,
          inputTotal: 6800,
          output: 1000,
          cachedInput: 2000,
          cacheReadInput: 1800,
          cacheCreationInput: 200,
          reasoningOutput: 250,
          platforms: [
            { key: "codex", total: 5000 },
            { key: "claude", total: 3000 },
          ],
        },
        week: {
          total: 18_000,
          estimatedUsd: 0.0525,
          knownTokenTotal: 18_000,
          rawTotal: 12_000,
          input: 10_000,
          inputTotal: 16_000,
          output: 2000,
          cachedInput: 6000,
          cacheReadInput: 5000,
          cacheCreationInput: 1000,
          reasoningOutput: 800,
          platforms: [
            { key: "codex", total: 12_000 },
            { key: "claude", total: 6000 },
          ],
        },
      },
      byModel: [
        { key: "gpt-5.4", total: 12_000 },
        { key: "claude-sonnet-4-6", total: 6000 },
      ],
      byWorkspace: [
        { cwd: "/Users/me/code/session-observer", total: 14_000, estimatedUsd: 0.041, knownTokenTotal: 14_000 },
        { cwd: "/Users/me/docs", total: 4000, estimatedUsd: 0.0115, knownTokenTotal: 4000 },
      ],
      topSessions: [
        {
          sessionId: "sess-alert",
          title: "Investigate timeout",
          sourceType: "codex",
          events: 20,
          tokens: 12_000,
          estimatedUsd: 0.035,
          knownTokenTotal: 12_000,
        },
      ],
    },
    alerts: {
      total: 3,
      byType: [{ key: "Tool_Result", count: 3 }],
      byPlatform: [{ key: "codex", count: 3 }],
      recent: [
        {
          time: "2026-04-23T11:56:00.000Z",
          sessionId: "sess-alert",
          sourceType: "codex",
          callType: "Tool_Result",
          toolName: "Shell",
          summary: "failed with timeout",
        },
      ],
    },
    tools: {
      totalCalls: 9,
      totalResults: 7,
      topTools: [{ key: "Shell", calls: 4, results: 3, alerts: 2 }],
      categories: [{ key: "terminal", label: "终端执行", calls: 4, tools: 1 }],
    },
    workspaces: {
      topWorkspaces: [
        {
          cwd: "/Users/me/code/session-observer",
          events: 900,
          sessions: 12,
          tokens: 14_000,
          estimatedUsd: 0.041,
          knownTokenTotal: 14_000,
          alerts: 2,
        },
      ],
    },
    charts: {
      hourly: [
        { time: "2026-04-23T10:00:00.000Z", label: "10:00", events: 2, alerts: 0, prompts: 1, agentMessages: 1, interactions: 2, toolCalls: 0, sessions: 1, tokens: 3000, platforms: [{ key: "codex", total: 3000 }] },
        { time: "2026-04-23T11:00:00.000Z", label: "11:00", events: 4, alerts: 1, prompts: 1, agentMessages: 1, interactions: 2, toolCalls: 1, sessions: 2, tokens: 15000, platforms: [{ key: "codex", total: 9000 }, { key: "claude", total: 6000 }] },
      ],
      daily: [
        { time: "2026-04-22T00:00:00.000Z", label: "04/22", events: 5, alerts: 0, prompts: 1, agentMessages: 1, interactions: 2, toolCalls: 1, sessions: 1, tokens: 6000, estimatedUsd: 0.0175, knownTokenTotal: 6000, platforms: [{ key: "claude", total: 6000 }] },
        { time: "2026-04-23T00:00:00.000Z", label: "04/23", events: 6, alerts: 1, prompts: 2, agentMessages: 2, interactions: 4, toolCalls: 1, sessions: 3, tokens: 12000, estimatedUsd: 0.035, knownTokenTotal: 12000, platforms: [{ key: "codex", total: 12000 }] },
      ],
      dailySessions: [
        { time: "2026-04-22T00:00:00.000Z", label: "04/22", sessions: 1, events: 5, prompts: 1, agentMessages: 1, interactions: 2, toolCalls: 1, tokens: 6000, topWorkspace: { cwd: "/Users/me/docs" } },
        { time: "2026-04-23T00:00:00.000Z", label: "04/23", sessions: 3, events: 6, prompts: 2, agentMessages: 2, interactions: 4, toolCalls: 1, tokens: 12000, topWorkspace: { cwd: "/Users/me/code/session-observer" } },
      ],
      platformShare: [
        { key: "codex", total: 12000 },
        { key: "claude", total: 6000 },
      ],
      modelTokens: [
        { key: "gpt-5.4", total: 12000 },
        { key: "claude-sonnet-4-6", total: 6000 },
      ],
      alertTypes: [{ key: "Tool_Result", count: 3 }],
    },
    traces: {
      traces: 32,
      spans: 480,
      llmSpans: 300,
      toolSpans: 120,
      tokenSpans: 60,
      thinkingSpans: 0,
      maxDepth: 3,
    },
    usageStats: {
      today: { activeDays: 1, sessions: 3, events: 6, prompts: 2, agentMessages: 2, interactions: 4, toolCalls: 1, tokens: 12000, estimatedUsd: 0.035 },
      interactions: {
        prompts: 10,
        agentMessages: 12,
        toolCalls: 9,
        toolResults: 7,
        messages: 22,
        repliesPerPrompt: 1.2,
        toolCallsPerPrompt: 0.9,
        tokensPerPrompt: 1800,
      },
      sessions: {
        total: 32,
        measuredDurationSessions: 28,
        averageDurationMs: 2_700_000,
        medianDurationMs: 1_200_000,
        averagePrompts: 3.2,
        averageToolCalls: 2.8,
        averageEvents: 37.5,
        longest: { sessionId: "sess-active", title: "Active Codex session", sourceType: "codex", cwd: "/Users/me/code/session-observer", durationMs: 10_800_000, prompts: 4, toolCalls: 8, tokens: 12000 },
      },
      cadence: {
        activeDays7: 4,
        activeDays30: 12,
        recent7: { activeDays: 4, sessions: 8, events: 100, prompts: 20, agentMessages: 22, interactions: 42, toolCalls: 16, tokens: 18000, estimatedUsd: 0.0525 },
        previous7: { activeDays: 3, sessions: 6, events: 80, prompts: 15, agentMessages: 16, interactions: 31, toolCalls: 12, tokens: 12000, estimatedUsd: 0.035 },
        sessionChangePercent: 33.3,
        interactionChangePercent: 35.5,
        tokenChangePercent: 50,
        costChangePercent: 50,
        busiestHour: { hour: 11, label: "11:00", events: 40, interactions: 18, tokens: 15000 },
        recentFiveHours: { activeDays: 2, sessions: 2, events: 6, prompts: 2, agentMessages: 2, interactions: 4, toolCalls: 1, tokens: 18000, estimatedUsd: 0.0525 },
      },
      forecast: {
        monthCost: 0.0525,
        projectedMonthCost: 0.1575,
        dailyAverageCost: 0.00525,
        monthTokens: 18000,
        projectedMonthTokens: 54000,
        dayOfMonth: 10,
        daysInMonth: 30,
      },
    },
  },
};

function makeTokenRange({ key, label, days, total, cost, sessions, sessionTitle, model, workspace, timeline }) {
  return {
    key,
    label,
    days,
    startAt: timeline[0].time,
    endAt: timeline.at(-1).time,
    timelineGranularity: days === 1 ? "hour" : "day",
    timeline,
    history: {
      cachedHistoricalDays: Math.max(0, days - 1),
      strategy: "persisted-daily-summaries",
    },
    health: {
      eventsTotal: sessions * 10,
      sessionsTotal: sessions,
      activeDays: Math.min(days, sessions),
    },
    comparison: {
      tokenChangePercent: 25,
      costChangePercent: 20,
      sessionChangePercent: 10,
      previousTokens: total * 0.8,
      previousCost: cost * 0.8,
      previousSessions: Math.max(1, sessions - 1),
    },
    peak: timeline.at(-1),
    tokens: {
      input: total * 0.55,
      inputTotal: total * 0.8,
      output: total * 0.08,
      total,
      cachedInput: total * 0.25,
      cacheReadInput: total * 0.25,
      cacheCreationInput: total * 0.02,
      reasoningOutput: total * 0.03,
      effectiveTotal: total,
      cost: {
        estimatedUsd: cost,
        knownTokenTotal: total,
        currency: "USD",
        source: "built-in-estimate",
        unknownModels: [],
        byModel: [{ model, estimatedUsd: cost, knownTokenTotal: total }],
      },
      byPlatform: [{ key: "codex", total }],
      byModel: [{ key: model, total }],
      byWorkspace: [{ cwd: workspace, total, estimatedUsd: cost, knownTokenTotal: total }],
      topSessions: [{
        sessionId: `${key}-session`,
        title: sessionTitle,
        sourceType: "codex",
        cwd: workspace,
        events: sessions * 10,
        tokens: total,
        estimatedUsd: cost,
        knownTokenTotal: total,
      }],
    },
  };
}

const tokenRangePayload = {
  ...payload,
  summary: {
    ...payload.summary,
    cache: {
      ...payload.summary.cache,
      lastRecalculatedAt: "2026-07-13T08:30:00.000Z",
    },
    tokenRanges: {
      today: makeTokenRange({
        key: "today",
        label: "当天",
        days: 1,
        total: 8_000,
        cost: 0.018,
        sessions: 2,
        sessionTitle: "Today range session",
        model: "gpt-5.5",
        workspace: "/Users/me/code/today",
        timeline: [
          { time: "2026-04-23T10:00:00.000Z", label: "10:00", tokens: 3_000, estimatedUsd: 0.006 },
          { time: "2026-04-23T11:00:00.000Z", label: "11:00", tokens: 5_000, estimatedUsd: 0.012 },
        ],
      }),
      week: makeTokenRange({
        key: "week",
        label: "近 7 天",
        days: 7,
        total: 18_000,
        cost: 0.0525,
        sessions: 5,
        sessionTitle: "Week range session",
        model: "gpt-5.4",
        workspace: "/Users/me/code/week",
        timeline: [
          { time: "2026-04-22T00:00:00.000Z", label: "04/22", tokens: 6_000, estimatedUsd: 0.0175 },
          { time: "2026-04-23T00:00:00.000Z", label: "04/23", tokens: 12_000, estimatedUsd: 0.035 },
        ],
      }),
      month: makeTokenRange({
        key: "month",
        label: "近 30 天",
        days: 30,
        total: 40_000,
        cost: 0.12,
        sessions: 9,
        sessionTitle: "Month range session",
        model: "gpt-5.3-codex",
        workspace: "/Users/me/code/month",
        timeline: [
          { time: "2026-04-01T00:00:00.000Z", label: "04/01", tokens: 10_000, estimatedUsd: 0.03 },
          { time: "2026-04-23T00:00:00.000Z", label: "04/23", tokens: 30_000, estimatedUsd: 0.09 },
        ],
      }),
    },
  },
};

const activeOverview = {
  total: 1,
  windowMinutes: 30,
  latestAt: "2026-04-23T11:58:00.000Z",
  hasMore: false,
  platforms: [{ key: "codex", sessions: 1 }],
  sessions: [
    {
      sessionId: "sess-active",
      title: "Active Codex session",
      sourceType: "codex",
      cwd: "/Users/me/code/session-observer",
      latest: "2026-04-23T11:58:00.000Z",
      count: 42,
      ageMs: 120000,
      activity: {
        projectedHourlyTokens: 2400,
        tokensPerMinute: 40,
        eventsPerMinute: 1.4,
        confidence: "low",
      },
    },
  ],
};

const codexUsagePayload = {
  status: "ready",
  installed: true,
  version: "codex-cli 0.142.3",
  planType: "pro",
  updatedAt: "2026-07-11T13:20:00.000Z",
  defaultLimitId: "codex",
  resetCredits: {
    availableCount: 4,
    upcoming: [
      {
        title: "Full reset (Weekly + 5 hr)",
        grantedAt: "2026-06-12T01:13:49.745Z",
        expiresAt: "2026-07-12T01:13:49.745Z",
      },
      {
        title: "Full reset (Weekly + 5 hr)",
        grantedAt: "2026-06-18T00:28:24.834Z",
        expiresAt: "2026-07-18T00:28:24.834Z",
      },
      {
        title: "Full reset (Weekly + 5 hr)",
        grantedAt: "2026-06-26T23:06:47.568Z",
        expiresAt: "2026-07-26T23:06:47.568Z",
      },
    ],
  },
  limits: [
    {
      id: "codex",
      name: "Codex",
      primary: {
        usedPercent: 35,
        remainingPercent: 65,
        windowDurationMinutes: 300,
        resetsAt: "2026-07-11T18:04:00.000Z",
      },
      secondary: {
        usedPercent: 23,
        remainingPercent: 77,
        windowDurationMinutes: 10_080,
        resetsAt: "2026-07-18T03:30:00.000Z",
      },
    },
  ],
};

describe("ObservabilityWorkspace", () => {
  test.each([
    ["overview", "overview-pulse-v2"],
    ["tokens", "token-ledger-v2"],
  ])("renders a distinct %s workspace composition", (view, layout) => {
    const { container } = render(
      <MantineProvider>
        <ObservabilityWorkspace
          payload={payload}
          view={view}
          activeOverview={{ total: 0, sessions: [], windowMinutes: 30 }}
          onRefresh={() => {}}
        />
      </MantineProvider>,
    );

    expect(container.querySelector(`[data-layout="${layout}"]`)).toBeInTheDocument();
  });

  afterEach(() => {
    cleanup();
  });

  test("prioritizes today's activity and reveals secondary analyses on demand", () => {
    const { rerender } = render(
      <MantineProvider>
        <ObservabilityWorkspace
          payload={payload}
          view="overview"
          activeOverview={activeOverview}
          codexUsagePayload={codexUsagePayload}
          onQueryCodexUsage={() => {}}
          loading={false}
          onRefresh={() => {}}
        />
      </MantineProvider>,
    );

    expect(screen.getByRole("region", { name: "Pracovní plocha přehledu" })).toHaveAttribute("data-layout", "overview-pulse-v2");
    expect(screen.getByLabelText("Stav provozu")).toBeInTheDocument();
    expect(screen.getByLabelText("Souhrn provozu")).toBeInTheDocument();
    expect(screen.getByText("Limity Codexu")).toBeInTheDocument();
    expect(screen.getByText("Pětihodinový limit")).toBeInTheDocument();
    expect(screen.getByText("Zbývá 65%")).toBeInTheDocument();
    expect(screen.getByText(`Reset ${formatDateTime(codexUsagePayload.limits[0].primary.resetsAt)}`)).toBeInTheDocument();
    expect(screen.getByText("Dostupných resetů: 4")).toBeInTheDocument();
    expect(screen.getByText("Nejbližší tři vypršení")).toBeInTheDocument();
    expect(screen.getByText(`Poslední aktualizace ${formatDateTime(codexUsagePayload.updatedAt)}`)).toBeInTheDocument();
    for (const credit of codexUsagePayload.resetCredits.upcoming) {
      expect(screen.getAllByText(formatDateTime(credit.expiresAt)).length).toBeGreaterThan(0);
    }
    expect(screen.getByRole("button", { name: "Znovu načíst limity Codexu" })).toBeInTheDocument();
    expect(screen.getByText("Dnešní relace")).toBeInTheDocument();
    expect(screen.getByText("Nedávné relace")).toBeInTheDocument();
    expect(screen.getByText("Dnešní konverzace")).toBeInTheDocument();
    expect(screen.getByText("Dnešní tokeny")).toBeInTheDocument();
    expect(screen.queryByText("今日成本")).not.toBeInTheDocument();
    expect(screen.getAllByText("Využití cache").length).toBeGreaterThan(0);
    expect(screen.getByText("Aktivita za 24 hodin")).toBeInTheDocument();
    expect(screen.getByTestId("overview-activity-chart")).toBeInTheDocument();
    expect(screen.getByText("Nedávno zaznamenané relace")).toBeInTheDocument();
    expect(screen.getAllByText("Active Codex session").length).toBeGreaterThan(0);
    expect(screen.queryByTestId("daily-session-heatmap")).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Stav služby" }));
    expect(screen.getByText("Služba a zdroje dat")).toBeInTheDocument();
    expect(screen.getByText("RSS procesu")).toBeInTheDocument();
    expect(screen.getByText("Zpoždění dat")).toBeInTheDocument();
    expect(screen.getAllByText("Využití cache").length).toBeGreaterThan(0);
    expect(screen.getByText("Sledované soubory")).toBeInTheDocument();
    expect(screen.getAllByText("135,8 MB").length).toBeGreaterThan(0);
    expect(screen.getByText("Dnešní zátěž")).toBeInTheDocument();
    rerender(<MantineProvider><ObservabilityWorkspace payload={payload} view="overview" overviewPanel="history" /></MantineProvider>);
    expect(screen.queryByTestId("overview-activity-chart")).not.toBeInTheDocument();
    expect(screen.getByText("Aktivita relací za rok")).toBeInTheDocument();
    expect(screen.getByTestId("daily-session-heatmap")).toBeInTheDocument();
    expect(screen.getByText("Podíl aktivních dnů")).toBeInTheDocument();
    expect(screen.getByText("Nejaktivnější den v týdnu")).toBeInTheDocument();
    expect(screen.getByText("Aktuální řada")).toBeInTheDocument();
    expect(screen.getByText("Hlavní pracovní adresář")).toBeInTheDocument();
    expect(screen.getByText("Dny s nejvyššími hodnotami")).toBeInTheDocument();
    expect(screen.queryByText("预计 2,400/h")).not.toBeInTheDocument();
    expect(screen.queryByText("事件 / 分钟")).not.toBeInTheDocument();
    expect(screen.queryByText("Token / 分钟")).not.toBeInTheDocument();
    expect(screen.getByText("Zátěž pracovních adresářů")).toBeInTheDocument();
    expect(screen.queryByText("Složení volání nástrojů")).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("radio", { name: "Statistiky konverzací" }));
    expect(screen.getByText("Statistiky využití")).toBeInTheDocument();
    expect(screen.getByText("Dotazy celkem")).toBeInTheDocument();
    expect(screen.getByText("Medián délky relace")).toBeInTheDocument();
    expect(screen.getByText("Průběh za posledních 7 dní")).toBeInTheDocument();
    expect(screen.getByText("Posledních 5 hodin")).toBeInTheDocument();
    expect(screen.queryByText("/Users/me/.codex/sessions")).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("radio", { name: "Volání nástrojů" }));
    expect(screen.getByText("Způsob práce")).toBeInTheDocument();
    expect(screen.getByText("Složení volání nástrojů")).toBeInTheDocument();
    expect(screen.getByText("Volání na relaci")).toBeInTheDocument();
    expect(screen.getAllByText("Shell").length).toBeGreaterThan(0);
    expect(screen.queryByText("Trace Span")).not.toBeInTheDocument();
    expect(screen.queryByText("观测覆盖")).not.toBeInTheDocument();
    expect(screen.queryByText("按天 Token 趋势")).not.toBeInTheDocument();
  });

  test("uses today's cache coverage rather than lifetime totals", () => {
    const todayPayload = structuredClone(payload);
    todayPayload.summary.tokens.windows.day = { total: 1000, input: 100, inputTotal: 1000, cacheReadInput: 900 };
    render(<MantineProvider><ObservabilityWorkspace payload={todayPayload} view="overview" /></MantineProvider>);
    const kpis = screen.getByLabelText("Souhrn provozu");
    expect(within(kpis).getByText("90%")).toBeInTheDocument();
    expect(within(kpis).getByText("900 dnešní načtení z cache")).toBeInTheDocument();
  });

  test("keeps unavailable costs and undefined cache ratios honest across token attribution", () => {
    const unpricedPayload = structuredClone(payload);
    const tokens = unpricedPayload.summary.tokens;
    tokens.cacheCreationInput = 0;
    tokens.cost = { ...tokens.cost, estimatedUsd: 0, knownTokenTotal: 0, byModel: [] };
    tokens.byWorkspace = tokens.byWorkspace.map((row) => ({ ...row, estimatedUsd: 0, knownTokenTotal: 0 }));
    tokens.topSessions = tokens.topSessions.map((row) => ({ ...row, estimatedUsd: 0, knownTokenTotal: 0 }));
    const { container } = render(<MantineProvider><ObservabilityWorkspace payload={unpricedPayload} view="tokens" /></MantineProvider>);
    expect(screen.getByText("Neoceněno odhad za rozsah")).toBeInTheDocument();
    expect(screen.getByText("Bez záznamu o zápisu")).toBeInTheDocument();
    expect(screen.queryByText("0x")).not.toBeInTheDocument();
    for (const selector of [".mc-model-cost-matrix", ".mc-token-workspaces", ".v2-token-session-table"]) {
      expect(container.querySelector(selector).textContent).toContain("Neoceněno");
      expect(container.querySelector(selector).textContent).not.toContain("0 USD");
    }
  });

  test("warns prominently when a reset credit expires within three days", () => {
    const urgentExpiry = new Date(Date.now() + (36 * 60 * 60 * 1000)).toISOString();
    const urgentPayload = {
      ...codexUsagePayload,
      resetCredits: {
        ...codexUsagePayload.resetCredits,
        upcoming: [
          { ...codexUsagePayload.resetCredits.upcoming[0], expiresAt: urgentExpiry },
          ...codexUsagePayload.resetCredits.upcoming.slice(1),
        ],
      },
    };

    render(
      <MantineProvider>
        <ObservabilityWorkspace
          payload={payload}
          view="overview"
          activeOverview={activeOverview}
          codexUsagePayload={urgentPayload}
          onQueryCodexUsage={() => {}}
          loading={false}
          onRefresh={() => {}}
        />
      </MantineProvider>,
    );

    expect(screen.getByRole("alert")).toHaveTextContent("Vyprší do 2 dní");
    expect(screen.getByRole("alert")).toHaveTextContent(formatDateTime(urgentExpiry));
  });

  test("shows refresh failures alongside cached quota windows and permits retry", () => {
    const onQueryCodexUsage = vi.fn();
    render(
      <MantineProvider>
        <ObservabilityWorkspace
          payload={payload}
          view="overview"
          activeOverview={activeOverview}
          codexUsagePayload={{ ...codexUsagePayload, error: "未找到 Codex 可执行文件；当前显示上次结果" }}
          onQueryCodexUsage={onQueryCodexUsage}
        />
      </MantineProvider>,
    );
    expect(screen.getByRole("alert", { name: "Načtení limitů Codexu selhalo" })).toHaveTextContent("Spustitelný soubor Codexu nebyl nalezen.");
    expect(screen.getByText("Zbývá 65%")).toBeInTheDocument();
    expect(screen.getByText(`Poslední aktualizace ${formatDateTime(codexUsagePayload.updatedAt)}`)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Znovu načíst limity Codexu" }));
    expect(onQueryCodexUsage).toHaveBeenCalledTimes(1);
  });

  test("keeps Codex account usage idle until the query button is pressed", () => {
    const onQueryCodexUsage = vi.fn();
    render(
      <MantineProvider>
        <ObservabilityWorkspace
          payload={payload}
          view="overview"
          activeOverview={activeOverview}
          codexUsagePayload={{ status: "idle", installed: null, limits: [] }}
          onQueryCodexUsage={onQueryCodexUsage}
        />
      </MantineProvider>,
    );

    expect(screen.getByText("Limity účtu zatím nebyly načteny")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Načíst limity Codexu" }));
    expect(onQueryCodexUsage).toHaveBeenCalledTimes(1);
  });

  test("keeps cached quota readable during refresh with accessible progress and explicit pending state", () => {
    const onQuery = vi.fn();
    render(<MantineProvider><ObservabilityWorkspace payload={payload} view="overview"
      codexUsagePayload={{ ...codexUsagePayload, status: "loading" }} onQueryCodexUsage={onQuery} /></MantineProvider>);
    const band = screen.getByLabelText("Limity Codexu");
    expect(band).toHaveAttribute("aria-busy", "true");
    expect(within(band).getByRole("status", { name: "Stav načítání limitů" })).toHaveTextContent("Načítání");
    expect(within(band).getByRole("progressbar", { name: "Pětihodinový limit zbývající limit" })).toHaveAttribute("aria-valuenow", "65");
    expect(within(band).getByRole("button", { name: "Znovu načíst limity Codexu" })).toBeDisabled();
    expect(within(band).getByText("Zbývá 65%")).toBeInTheDocument();
    expect(onQuery).not.toHaveBeenCalled();
  });

  test("uses skeletons for the first quota query without inventing quota values", () => {
    render(<MantineProvider><ObservabilityWorkspace payload={payload} view="overview"
      codexUsagePayload={{ status: "loading", installed: true, limits: [] }} onQueryCodexUsage={() => {}} /></MantineProvider>);
    const band = screen.getByLabelText("Limity Codexu");
    expect(band.querySelector(".mantine-Skeleton-root")).toBeInTheDocument();
    expect(within(band).queryByRole("progressbar")).not.toBeInTheDocument();
    expect(within(band).getByRole("status", { name: "Stav načítání limitů" })).toHaveTextContent("Načítání");
  });

  test("switches the daily session heatmap color metric", () => {
    render(
      <MantineProvider>
        <ObservabilityWorkspace
          payload={payload}
          view="overview"
          overviewPanel="history"
          activeOverview={activeOverview}
          loading={false}
          onRefresh={() => {}}
        />
      </MantineProvider>,
    );

    const heatmap = screen.getByTestId("daily-session-heatmap");
    expect(within(heatmap).getByText("Barva podle: Denní počet relací")).toBeInTheDocument();
    expect(within(heatmap).getByText("4 relací")).toBeInTheDocument();

    const metricGroup = within(heatmap).getByRole("radiogroup", { name: "Změnit ukazatel grafu aktivity" });
    fireEvent.click(within(metricGroup).getByLabelText("Konverzace"));
    expect(within(heatmap).getByText("Barva podle: Denní počet dotazů a zpráv agentů")).toBeInTheDocument();
    expect(within(heatmap).getByText("6 zpráv")).toBeInTheDocument();

    fireEvent.click(within(metricGroup).getByLabelText("Token"));

    expect(within(metricGroup).getByLabelText("Token")).toBeChecked();
    expect(within(heatmap).getByText("Barva podle: Denní počet tokenů")).toBeInTheDocument();
    expect(within(heatmap).getByText("18 tis. Token")).toBeInTheDocument();
    expect(within(heatmap).getByText("Maximum tokenů")).toBeInTheDocument();
  });

  test("renders the consolidated token ledger, switchable trend, attribution, and sessions", () => {
    render(
      <MantineProvider>
        <ObservabilityWorkspace payload={tokenRangePayload} view="tokens" loading={false} onRefresh={() => {}} />
      </MantineProvider>,
    );

    expect(screen.getByRole("region", { name: "Pracovní plocha spotřeby tokenů" })).toHaveAttribute("data-layout", "token-ledger-v2");
    expect(screen.getByRole("radiogroup", { name: "Rozsah tokenových dat" })).toBeInTheDocument();
    expect(screen.getByRole("radio", { name: "Posledních 7 dní" })).toBeChecked();
    expect(screen.getByText("6 dnů historie v cache")).toBeInTheDocument();
    expect(screen.getByText("Složení tokenů")).toBeInTheDocument();
    expect(screen.getByText("Vstup dotazu a kontextu nenačtený z cache")).toBeInTheDocument();
    expect(screen.getByRole("img", { name: /^Efektivní tokeny / })).toBeInTheDocument();
    expect(screen.getAllByText("Vstup mimo cache").length).toBeGreaterThan(0);
    expect(screen.getAllByText("Čtení z cache").length).toBeGreaterThan(0);
    expect(screen.getAllByText("Zápis do cache").length).toBeGreaterThan(0);
    expect(screen.getAllByText("Výstup").length).toBeGreaterThan(0);
    expect(screen.getAllByText("Výstup uvažování").length).toBeGreaterThan(0);
    expect(screen.getByText("Odhad nákladů")).toBeInTheDocument();
    expect(screen.getAllByText("0,0525 USD").length).toBeGreaterThan(0);
    expect(screen.getByLabelText("Ukazatele efektivity tokenů")).toBeInTheDocument();
    expect(screen.getByText("Tokeny na relaci")).toBeInTheDocument();
    expect(screen.getByText("Náklady na relaci")).toBeInTheDocument();
    expect(screen.getByText("Náklady na milion tokenů")).toBeInTheDocument();
    expect(screen.getByText("Poměr čtení a zápisu cache")).toBeInTheDocument();
    expect(screen.queryByText("月度预测")).not.toBeInTheDocument();
    expect(screen.getByText("Náklady podle modelu")).toBeInTheDocument();
    expect(screen.getAllByText((_, element) => element.textContent.includes("/M")).length).toBeGreaterThan(0);
    expect(screen.getByText("Trend spotřeby: Posledních 7 dní")).toBeInTheDocument();
    expect(screen.getByText("Spotřeba podle pracovního adresáře")).toBeInTheDocument();
    expect(screen.getByTestId("token-trend-chart")).toBeInTheDocument();
    expect(screen.queryByTestId("token-cost-trend-chart")).not.toBeInTheDocument();
    expect(screen.getByText("Souhrn rozsahu")).toBeInTheDocument();
    expect(screen.getByText("Week range session")).toBeInTheDocument();
    expect(screen.getAllByText("gpt-5.4").length).toBeGreaterThan(0);
    expect(screen.getByText("Relace s vysokou spotřebou")).toBeInTheDocument();
    expect(screen.getAllByText("0,0525 USD").length).toBeGreaterThan(0);
    fireEvent.click(screen.getByRole("radio", { name: "Dnes" }));
    expect(screen.getByText("Trend spotřeby: Dnes")).toBeInTheDocument();
    expect(screen.getByText("Today range session")).toBeInTheDocument();
    expect(screen.getAllByText("gpt-5.5").length).toBeGreaterThan(0);
    expect(screen.getAllByText("today").length).toBeGreaterThan(0);
    expect(screen.queryByText("Week range session")).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("radio", { name: "Posledních 30 dní" }));
    expect(screen.getByText("Trend spotřeby: Posledních 30 dní")).toBeInTheDocument();
    expect(screen.getByText("Month range session")).toBeInTheDocument();
    expect(screen.getAllByText("gpt-5.3-codex").length).toBeGreaterThan(0);
    expect(screen.getAllByText("month").length).toBeGreaterThan(0);
    fireEvent.click(screen.getByRole("radio", { name: "Náklady" }));
    expect(screen.getByRole("radio", { name: "Náklady" })).toBeChecked();
  });

  test("runs a full historical Token recalculation from the range toolbar", () => {
    const onRecalculate = vi.fn();
    const { rerender } = render(
      <MantineProvider>
        <ObservabilityWorkspace
          payload={tokenRangePayload}
          view="tokens"
          loading={false}
          onRecalculate={onRecalculate}
        />
      </MantineProvider>,
    );

    fireEvent.click(screen.getByRole("button", { name: "Přepočítat" }));
    expect(onRecalculate).toHaveBeenCalledTimes(1);

    rerender(
      <MantineProvider>
        <ObservabilityWorkspace
          payload={tokenRangePayload}
          view="tokens"
          loading
          recalculating
          onRecalculate={onRecalculate}
        />
      </MantineProvider>,
    );
    expect(screen.getByRole("button", { name: "Přepočítávání" })).toBeDisabled();
  });
});
