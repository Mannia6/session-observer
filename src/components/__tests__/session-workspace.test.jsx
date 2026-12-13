import { MantineProvider } from "@mantine/core";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, test, vi } from "vitest";
import { formatDateTime } from "../../lib/formatters";
import { SessionWorkspace } from "../session-workspace";

describe("SessionWorkspace", () => {
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  test("překládá pouze zástupný adresář a ponechává skutečný název", () => {
    const section = (cwd) => ({ key: "未分类", cwd: "未分类", label: "未分类", groupType: "cwd", total: 1,
      sessions: [{ sessionId: "s", title: "Relace", cwd, sourceType: "codex" }] });
    const renderWorkspace = (cwd) => <MantineProvider><SessionWorkspace sections={[section(cwd)]} workspaceIndex={[]} selectedIds={[]} /></MantineProvider>;
    const view = render(renderWorkspace(""));
    expect(screen.getAllByText("Nezařazeno").length).toBeGreaterThan(0);
    view.rerender(renderWorkspace("未分类"));
    expect(screen.getAllByText("未分类").length).toBeGreaterThan(0);
  });

  test("zobrazí a zkopíruje bezpečný příkaz pro konkrétní relaci", async () => {
    const id = "12345678-1234-1234-1234-123456789abc";
    const writeText = vi.fn().mockResolvedValue(undefined);
    vi.stubGlobal("navigator", { ...navigator, clipboard: { writeText } });
    render(<MantineProvider><SessionWorkspace sections={[]} workspaceIndex={[]} selectedIds={[]} selectedSessionId={id}
      detailSession={{ sessionId: id, cwd: "/tmp/a'b", sourceType: "codex" }} detailEvents={[]} detailPage={{}} /></MantineProvider>);
    fireEvent.click(screen.getByText("Příkazy pro Ubuntu"));
    expect(screen.getByText(/cd '\/tmp\/a'\\''b' && codex resume/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Kopírovat: Pokračovat v relaci" }));
    await waitFor(() => expect(writeText).toHaveBeenCalledWith(`cd '/tmp/a'\\''b' && codex resume '${id}'`));
  });

  test("renders the session library workbench landmark", () => {
    render(
      <MantineProvider>
        <SessionWorkspace
          sections={[]}
          workspaceIndex={[]}
          selectedIds={[]}
          onToggleSelect={() => {}}
          onOpenConversation={() => {}}
          onFocusWorkspace={() => {}}
          onRename={() => {}}
          onDelete={() => {}}
          onCopySessionId={() => {}}
        />
      </MantineProvider>,
    );

    expect(screen.getByRole("region", { name: "Pracovní plocha relací" })).toHaveAttribute("data-layout", "session-library");
  });

  test("renders active sessions above the grouped session list", () => {
    const onOpenConversation = vi.fn();
    const onOpenSessionDetail = vi.fn();

    render(
      <MantineProvider>
        <SessionWorkspace
          activeOverview={{
            total: 2,
            windowMinutes: 30,
            hasMore: true,
            platforms: [
              { key: "codex", sessions: 1 },
              { key: "claude", sessions: 1 },
            ],
            sessions: [
              {
                sessionId: "active-1",
                sourceType: "codex",
                title: "当前项目 UI 调整",
                latest: "2026-05-25T15:30:00.000Z",
                ageMs: 120000,
                activeChildCount: 2,
                count: 42,
                totalTokens: 1200,
                hasTokenData: true,
                cwd: "/Users/me/code/session-observer",
                sourceFiles: [],
                models: ["gpt-5.4"],
              },
            ],
          }}
          sections={[]}
          workspaceIndex={[]}
          selectedIds={[]}
          onToggleSelect={() => {}}
          onOpenConversation={onOpenConversation}
          onOpenSessionDetail={onOpenSessionDetail}
          onFocusWorkspace={() => {}}
          onRename={() => {}}
          onDelete={() => {}}
          onCopySessionId={() => {}}
        />
      </MantineProvider>,
    );

    expect(screen.getByText("2 nedávných hlavních relací")).toBeInTheDocument();
    expect(screen.getByText("Nedávno zaznamenané hlavní relace")).toBeInTheDocument();
    expect(screen.getByText("Nové události za posledních 30 min; podřízení agenti patří k hlavním relacím")).toBeInTheDocument();
    expect(screen.getByText("Nedávná aktivita podřízených agentů: 2")).toBeInTheDocument();
    expect(screen.getByText("Další nedávné relace: 1")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /Zobrazit detail nedávné relace 当前项目 UI 调整/ }));
    expect(onOpenSessionDetail).toHaveBeenCalledWith(expect.objectContaining({ sessionId: "active-1" }));
    expect(screen.queryByRole("button", { name: /查看活跃会话对话 当前项目 UI 调整/ })).not.toBeInTheDocument();
  });

  test("keeps a session id copy action on session cards", () => {
    const onCopySessionId = vi.fn();
    const onFocusWorkspace = vi.fn();

    render(
      <MantineProvider>
        <SessionWorkspace
          sections={[
            {
              key: "/Users/me/.codex/sessions/2026/04/19/session.jsonl",
              cwd: "/Users/me/.codex/sessions/2026/04/19/session.jsonl",
              label: "/Users/me/.codex/sessions/2026/04/19/session.jsonl",
              groupType: "sourceFile",
              total: 1,
              sessions: [
                {
                  sessionId: "019da544-e133-7b71-9e63-79d2bbba8713",
                  sourceType: "codex",
                  title: "优化session-observer",
                  latest: "2026-04-19T18:28:36.000Z",
                  count: 6552,
                  totalTokens: 132100000,
                  cwd: "/Users/me/code/session-observer",
                  sourceFiles: ["/Users/me/.codex/sessions/2026/04/19/session.jsonl"],
                  models: ["gpt-5.4"],
                },
              ],
            },
          ]}
          workspaceIndex={[
            {
              key: "/Users/me/code/session-observer",
              cwd: "/Users/me/code/session-observer",
              sessions: 3,
              events: 6552,
              tokens: 132100000,
            },
          ]}
          selectedIds={[]}
          onToggleSelect={() => {}}
          onOpenConversation={() => {}}
          onFocusWorkspace={onFocusWorkspace}
          onRename={() => {}}
          onDelete={() => {}}
          onCopySessionId={onCopySessionId}
        />
      </MantineProvider>,
    );

    fireEvent.click(screen.getByRole("button", { name: /Kopírovat ID relace · 019da544/i }));
    expect(onCopySessionId).toHaveBeenCalledWith("019da544-e133-7b71-9e63-79d2bbba8713");
    expect(screen.getByRole("heading", { name: "session.jsonl" })).toBeInTheDocument();
    expect(screen.getAllByText(/session\.jsonl/).length).toBeGreaterThan(0);
    fireEvent.click(screen.getByRole("button", { name: /Přejít na pracovní adresář .*session-observer/i }));
    expect(onFocusWorkspace).toHaveBeenCalledWith("/Users/me/code/session-observer");
  });

  test("shows missing token data distinctly and toggles all ids in a grouped row", () => {
    const onToggleSelect = vi.fn();

    render(
      <MantineProvider>
        <SessionWorkspace
          sections={[
            {
              key: "/Users/me",
              cwd: "/Users/me",
              label: "/Users/me",
              groupType: "cwd",
              total: 1,
              sessions: [
                {
                  sessionId: "newer",
                  sessionIds: ["older", "newer"],
                  sourceType: "claude",
                  title: "这个 npm script 怎么启动",
                  latest: "2026-04-29T13:23:25.806Z",
                  count: 12,
                  totalTokens: 0,
                  hasTokenData: false,
                  groupedCount: 2,
                  cwd: "/Users/me",
                  sourceFiles: [],
                  models: [],
                },
              ],
            },
          ]}
          workspaceIndex={[]}
          selectedIds={[]}
          onToggleSelect={onToggleSelect}
          onOpenConversation={() => {}}
          onFocusWorkspace={() => {}}
          onRename={() => {}}
          onDelete={() => {}}
          onCopySessionId={() => {}}
        />
      </MantineProvider>,
    );

    expect(screen.getAllByText("Tokeny nejsou zaznamenány").length).toBeGreaterThan(0);
    expect(screen.getByTitle("2 původních relací · přibližně 6 událostí")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("checkbox", { name: "Vybrat 这个 npm script 怎么启动" }));
    expect(onToggleSelect).toHaveBeenCalledWith(["older", "newer"]);
  });

  test("virtualizes large session groups while preserving scroll access", async () => {
    const sessions = Array.from({ length: 80 }, (_, index) => ({
      sessionId: `sess-${index}`,
      sourceType: "codex",
      title: `Session ${index}`,
      latest: `2026-05-31T10:${String(index).padStart(2, "0")}:00.000Z`,
      count: index + 1,
      totalTokens: 1000 + index,
      hasTokenData: true,
      cwd: "/Users/me/code/session-observer",
      sourceFiles: [],
      models: ["gpt-5.4"],
    }));

    render(
      <MantineProvider>
        <SessionWorkspace
          sections={[
            {
              key: "/Users/me/code/session-observer",
              cwd: "/Users/me/code/session-observer",
              label: "/Users/me/code/session-observer",
              groupType: "cwd",
              total: sessions.length,
              sessions,
            },
          ]}
          workspaceIndex={[]}
          selectedIds={[]}
          onToggleSelect={() => {}}
          onOpenConversation={() => {}}
          onFocusWorkspace={() => {}}
          onRename={() => {}}
          onDelete={() => {}}
          onCopySessionId={() => {}}
        />
      </MantineProvider>,
    );

    expect(screen.getByText("Session 0")).toBeInTheDocument();
    expect(screen.queryByText("Session 79")).not.toBeInTheDocument();

    const virtualScroll = document.querySelector(".session-list-virtual-scroll");
    expect(virtualScroll).toBeTruthy();
    const rowHeight = Number.parseFloat(virtualScroll.style.getPropertyValue("--session-row-height"));
    Object.defineProperty(virtualScroll, "scrollTop", { value: rowHeight * 75, configurable: true });
    fireEvent.scroll(virtualScroll);

    await waitFor(() => {
      expect(screen.getByText("Session 79")).toBeInTheDocument();
    });
  });

  test("renders a rich selected session detail panel", () => {
    const onOpenEvent = vi.fn();
    const onOpenConversation = vi.fn();
    const onFocusStreamSession = vi.fn();
    const onClearSessionFocus = vi.fn();

    const { container } = render(
      <MantineProvider>
        <SessionWorkspace
          selectedSessionId="sess-1"
          detailSession={{
            sessionId: "sess-1",
            sourceType: "codex",
            title: "Codex app session name",
            sessionTitle: "Codex app session name",
            displayTitle: "Codex app session name",
            titleSource: "codex-app",
            currentTopic: "A later message that must not replace the title",
            latest: "2026-05-31T10:10:00.000Z",
            count: 4,
            totalTokens: 4200,
            hasTokenData: true,
            cwd: "/Users/me/code/session-observer",
            sourceFiles: ["/Users/me/.codex/sessions/detail.jsonl"],
            models: ["gpt-5.4"],
          }}
          detailEvents={[
            {
              time: "2026-05-31T10:00:00.000Z",
              callType: "Prompt",
              sourceType: "codex",
              model: "gpt-5.4",
              sessionId: "sess-1",
              summary: "用户输入 · 改造详情页",
              content: "用户输入 · 改造详情页",
            },
            {
              time: "2026-05-31T10:01:00.000Z",
              callType: "Agent",
              sourceType: "codex",
              model: "gpt-5.4",
              sessionId: "sess-1",
              summary: "Agent 回复 · 已补充详情布局",
              content: "Agent 回复 · 已补充详情布局",
            },
            {
              time: "2026-05-31T10:01:01.000Z",
              callType: "Agent",
              sourceType: "codex",
              model: "gpt-5.4",
              sessionId: "sess-1",
              summary: "Agent 回复 · 已补充详情布局",
              content: "Agent 回复 · 已补充详情布局",
            },
            {
              time: "2026-05-31T10:01:08.000Z",
              callType: "Agent",
              sourceType: "codex",
              model: "gpt-5.4",
              sessionId: "sess-1",
              content: "随后检查窄屏的长代码显示",
            },
            {
              time: "2026-05-31T10:02:00.000Z",
              callType: "Tool_Call",
              sourceType: "codex",
              model: "gpt-5.4",
              sessionId: "sess-1",
              toolName: "exec_command",
              summary: "tool=exec_command args={\"cmd\":\"npm test\"}",
              content: "tool=exec_command args={\"command\":\"npm test\"}",
            },
            {
              time: "2026-05-31T10:04:00.000Z",
              callType: "Token_Usage",
              sourceType: "codex",
              model: "gpt-5.4",
              sessionId: "sess-1",
              summary: "Token usage",
              tokenUsage: {
                input: 3000,
                output: 500,
                total: 3500,
                cachedInput: 1200,
                cacheCreationInput: 100,
                reasoningOutput: 200,
              },
            },
          ]}
          detailPage={{ total: 6, hasMore: false, nextOffset: 6, limit: 500 }}
          detailLoading={false}
          sections={[]}
          workspaceIndex={[]}
          selectedIds={[]}
          onToggleSelect={() => {}}
          onOpenConversation={onOpenConversation}
          onOpenSessionDetail={() => {}}
          onFocusStreamSession={onFocusStreamSession}
          onClearSessionFocus={onClearSessionFocus}
          onFocusWorkspace={() => {}}
          onRename={() => {}}
          onDelete={() => {}}
          onCopySessionId={() => {}}
          onOpenEvent={onOpenEvent}
        />
      </MantineProvider>,
    );

    expect(screen.getByRole("heading", { name: "Codex app session name" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Codex app session name" })).toHaveAttribute("title", "Název Codexu: Codex app session name");
    expect(screen.queryByRole("heading", { name: "A later message that must not replace the title" })).not.toBeInTheDocument();
    expect(screen.getByText("Cíl relace")).toBeInTheDocument();
    expect(screen.getByRole("log", { name: "Historie konverzace relace" })).toBeInTheDocument();
    expect(screen.getByRole("tab", { name: "Konverzace" })).toHaveAttribute("aria-selected", "true");
    expect(screen.getByLabelText("Zpráva uživatele")).toBeInTheDocument();
    expect(screen.queryByText("你")).not.toBeInTheDocument();
    expect(screen.getByText("Agent")).toBeInTheDocument();
    expect(screen.getAllByText(/用户输入 · 改造详情页/).length).toBeGreaterThan(0);
    expect(screen.getAllByText(/Agent 回复 · 已补充详情布局/).length).toBeGreaterThan(0);
    expect([...container.querySelectorAll(".session-chat-turn .conv-message-body")]
      .filter((node) => node.textContent.includes("Agent 回复 · 已补充详情布局"))).toHaveLength(1);
    const continuation = screen.getByText("随后检查窄屏的长代码显示").closest(".conv-row");
    expect(continuation).toHaveClass("is-grouped");
    expect(continuation.querySelector("time")).toHaveAttribute("datetime", "2026-05-31T10:01:08.000Z");
    expect(screen.getByText("Průběh")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /用户输入 · 改造详情页/ }));
    expect(container.querySelector(".session-chat-turn__body")).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /用户输入 · 改造详情页/ }));
    expect(container.querySelector(".session-chat-turn__body")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("tab", { name: "Využití" }));
    expect(screen.getByText("Složení tokenů celé relace")).toBeInTheDocument();
    expect(screen.getByText("Model")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("tab", { name: "Výsledky" }));
    expect(screen.getByText("exec_command")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Zaměřit aktuální relaci v událostech" }));
    expect(onFocusStreamSession).toHaveBeenCalledWith(expect.objectContaining({ sessionId: "sess-1" }));
    expect(screen.getByRole("tab", { name: "Přehrání" })).toBeInTheDocument();
    expect(screen.getByText("Místní hodnocení")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Zrušit zaměření aktuální relace" }));
    expect(onClearSessionFocus).toHaveBeenCalledOnce();
  });

  test("shows the selected session start time from summary data before events are loaded", () => {
    render(
      <MantineProvider>
        <SessionWorkspace
          selectedSessionId="sess-start"
          detailSession={{
            sessionId: "sess-start",
            sourceType: "codex",
            title: "Session start time",
            startedAt: "2026-05-30T08:15:00.000Z",
            latest: "2026-06-01T10:10:00.000Z",
            count: 12,
            totalTokens: 1200,
            hasTokenData: true,
            cwd: "/Users/me/code/session-observer",
            sourceFiles: ["/Users/me/.codex/sessions/start.jsonl"],
            models: ["gpt-5.4"],
          }}
          detailEvents={[]}
          detailPage={{ total: 12, hasMore: true, nextOffset: 0, limit: 500 }}
          detailLoading={false}
          sections={[]}
          workspaceIndex={[]}
          selectedIds={[]}
          onToggleSelect={() => {}}
          onOpenConversation={() => {}}
          onOpenSessionDetail={() => {}}
          onFocusWorkspace={() => {}}
          onRename={() => {}}
          onDelete={() => {}}
          onCopySessionId={() => {}}
        />
      </MantineProvider>,
    );

    expect(screen.getAllByText("Začátek").length).toBeGreaterThan(0);
    expect(screen.getByText(formatDateTime("2026-05-30T08:15:00.000Z"))).toBeInTheDocument();
  });
});
