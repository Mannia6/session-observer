import { lazy, startTransition, Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ActionIcon,
  AppShell,
  Badge,
  Button,
  Checkbox,
  Divider,
  Group,
  MantineProvider,
  Modal,
  Paper,
  SegmentedControl,
  Select,
  Stack,
  Text,
  TextInput,
  Title,
  createTheme,
} from "@mantine/core";
import { Notifications, notifications } from "@mantine/notifications";
import { useLocalStorage } from "@mantine/hooks";
import {
  IconActivity,
  IconBookmark,
  IconAdjustmentsHorizontal,
  IconAlertCircle,
  IconArrowLeft,
  IconChevronRight,
  IconMoon,
  IconSearch,
  IconStack2,
  IconSun,
  IconX,
} from "@tabler/icons-react";
import { apiClient } from "./api/client";
import { formatNumber, platformLabel, PLATFORM_OPTIONS, shortSessionId } from "./lib/formatters";
import { mergeEventPages } from "./lib/event-pages";
import { BookmarkLibrary, LibraryProvider, SavedViews } from "./components/analysis/library-context";
import { DiagnosticsDrawer } from "./components/analysis/analysis-panels";
import { InterfaceMotionProvider, MotionSkeleton, RefreshIcon, ViewTransition } from "./components/interface-motion";
import { AnimatedSymbol } from "./components/animated-symbol";
import {
  DEFAULT_SESSION_FILTERS,
  DEFAULT_STREAM_FILTERS,
  DEFAULT_TOKEN_THRESHOLD,
  parseUrlState,
} from "./lib/url-state";
import {
  buildActiveSessionOverview,
  buildDashboardSummary,
  buildLowContentSessionIds,
  buildSessionSections,
  buildSessionCatalog,
  buildSessionRelations,
  buildSessionWorkspaceIndex,
  buildSessionWorkspaceTree,
  buildStreamSessionRailItems,
  buildStreamScope,
} from "./lib/workspace-models";
import { useConversationData } from "./hooks/use-conversation-data";
import { useCodexUsage } from "./hooks/use-codex-usage";
import { useObservabilityData } from "./hooks/use-observability-data";
import { useSessionActions } from "./hooks/use-session-actions";
import { useSessionData } from "./hooks/use-session-data";
import { useLimits } from "./hooks/use-limits";
import { LimitsBar } from "./components/limits-bar";
import { useSourceChangeStream } from "./hooks/use-source-change-stream";
import { useStreamData } from "./hooks/use-stream-data";
import { useUrlStateSync } from "./hooks/use-url-state-sync";

const DATA_SOURCE = "server";
const EMPTY_LOCAL_EVENTS = [];
const NAV_ITEMS = [
  { value: "overview", label: "总览", detail: "运行总览", shortcut: "1", symbol: "activity" },
  { value: "projects", label: "项目", detail: "项目台账", shortcut: "2", symbol: "database" },
  { value: "tokens", label: "Token", detail: "用量分析", shortcut: "3", symbol: "barChart" },
  { value: "stream", label: "事件流", detail: "检索与追踪", shortcut: "4", symbol: "list" },
  { value: "sessions", label: "会话", detail: "归档与详情", shortcut: "5", symbol: "messageCircle" },
  { value: "efficiency", label: "效率", detail: "代理效率", shortcut: "6", symbol: "cpu" },
];

const VIEW_META = {
  overview: { title: "运行总览", description: "今日使用情况与最近活动" },
  projects: { title: "项目台账", description: "项目、状态与用量" },
  tokens: { title: "用量分析", description: "Token、缓存与成本归因" },
  stream: { title: "事件检索", description: "用户与 Agent 问答记录" },
  sessions: { title: "会话管理", description: "主会话、子 Agent 与完整对话" },
  efficiency: { title: "代理效率", description: "代理活动、配额与本机负载" },
};

// Originální texty zůstávají v NAV_ITEMS a VIEW_META pro budoucí jazyky.
const CS_NAV = {
  overview: { label: "Přehled", detail: "Provozní přehled", description: "Dnešní využití a poslední aktivita" },
  projects: { label: "Projekty", detail: "Projekty", description: "Evidence pracovních projektů, jejich stavu a spotřeby" },
  tokens: { label: "Tokeny", detail: "Analýza využití", description: "Tokeny, cache a náklady" },
  stream: { label: "Události", detail: "Hledání a sledování", description: "Záznamy uživatele a agenta" },
  sessions: { label: "Relace", detail: "Archiv a podrobnosti", description: "Hlavní relace, podřízení agenti a konverzace" },
  efficiency: { label: "Efektivita", detail: "Efektivita agentů", description: "Skutečná práce agentů, kvóty a zatížení notebooku" },
};

const StreamWorkspace = lazy(() => import("./components/stream-workspace").then((module) => ({
  default: module.StreamWorkspace,
})));
const SessionWorkspace = lazy(() => import("./components/session-workspace").then((module) => ({
  default: module.SessionWorkspace,
})));
const ProjectsWorkspace = lazy(() => import("./components/projects-workspace").then((module) => ({
  default: module.ProjectsWorkspace,
})));
const ObservabilityWorkspace = lazy(() => import("./components/observability-workspace").then((module) => ({
  default: module.ObservabilityWorkspace,
})));
const EfficiencySummary = lazy(() => import("./components/efficiency/efficiency-summary").then((module) => ({
  default: module.EfficiencySummary,
})));
const EfficiencyWorkspace = lazy(() => import("./components/efficiency/efficiency-workspace").then((module) => ({
  default: module.EfficiencyWorkspace,
})));
const EventDrawer = lazy(() => import("./components/event-drawer").then((module) => ({
  default: module.EventDrawer,
})));
const ConversationDrawer = lazy(() => import("./components/conversation-drawer").then((module) => ({
  default: module.ConversationDrawer,
})));

const theme = createTheme({
  primaryColor: "blue",
  defaultRadius: "sm",
  fontFamily: '-apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", "Microsoft YaHei", sans-serif',
  fontSizes: { xs: "12px", sm: "13px", md: "14px", lg: "16px", xl: "20px" },
  headings: {
    fontFamily: 'inherit',
    sizes: { h1: { fontSize: "24px" }, h2: { fontSize: "18px" }, h3: { fontSize: "15px" } },
  },
});

function isEditableShortcutTarget(target) {
  if (!(target instanceof Element)) return false;
  return Boolean(target.closest("input, textarea, select, [contenteditable='true'], [contenteditable='']"));
}

function hasShortcutModifier(event) {
  return event.metaKey || event.ctrlKey || event.altKey || event.shiftKey;
}

function getNavigationSessionId(target) {
  if (!target) return "";
  if (typeof target === "string") return target;
  return target.sessionId || target.id || "";
}

function buildSessionDetailSeed(target) {
  if (!target || typeof target === "string") return null;
  const sessionId = getNavigationSessionId(target);
  if (!sessionId) return null;
  return {
    ...target,
    sessionId,
    title: target.displayTitle || target.title || target.sessionTitle || target.fallbackTitle || target.summary || "Nepojmenovaná relace",
    sessionTitle: target.sessionTitle || target.title || target.fallbackTitle || target.summary || "",
    fallbackTitle: target.fallbackTitle || target.title || target.summary || "",
    latest: target.latest || target.time || "",
    count: Number(target.count || target.events || 0),
    totalTokens: Number(target.totalTokens || target.tokens || target.tokenUsage?.total || 0),
    sourceFiles: target.sourceFiles || (target.sourceFile ? [target.sourceFile] : []),
    models: target.models || (target.model ? [target.model] : []),
  };
}

function sessionMatchesId(session, sessionId) {
  if (!session || !sessionId) return false;
  return session.sessionId === sessionId || (session.sessionIds || []).includes(sessionId);
}

function findSessionInSections(sections, sessionId) {
  if (!sessionId) return null;
  for (const section of sections || []) {
    const match = (section.sessions || []).find((session) => sessionMatchesId(session, sessionId));
    if (match) return match;
  }
  return null;
}

function createSessionDetailPage() {
  return {
    total: 0,
    offset: 0,
    limit: 400,
    order: "desc",
    hasMore: false,
    nextOffset: 0,
  };
}

function hasVisibleConversationBoundary(events) {
  return (events || []).some((event) => {
    if (!["Prompt", "User"].includes(event?.callType)) return false;
    const content = String(event?.content || event?.summary || "");
    return content && !/<turn_aborted>|the user interrupted the previous turn on purpose/i.test(content);
  });
}

export function App() {
  const initialUrlState = useRef(
    parseUrlState(typeof window !== "undefined" ? window.location.search : ""),
  ).current;
  const searchRef = useRef(null);
  const [tab, setTab] = useState(initialUrlState.tab);
  const [overviewPanel, setOverviewPanel] = useState(initialUrlState.overviewPanel);
  const [themeMode, setThemeMode] = useLocalStorage({
    key: "observer-theme-mode",
    defaultValue: "light",
  });
  const [mode, setMode] = useState(initialUrlState.mode);
  const [quickFilter, setQuickFilter] = useState(initialUrlState.quickFilter);
  const [streamView, setStreamView] = useState(
    initialUrlState.mode === "raw" ? "raw" : initialUrlState.quickFilter === "high_token" ? "usage" : "activity",
  );
  const [tokenThreshold, setTokenThreshold] = useState(initialUrlState.tokenThreshold || DEFAULT_TOKEN_THRESHOLD);
  const [streamFilters, setStreamFilters] = useState(initialUrlState.streamFilters || DEFAULT_STREAM_FILTERS);
  const [sessionFilters, setSessionFilters] = useState(initialUrlState.sessionFilters || DEFAULT_SESSION_FILTERS);
  const [selectedSessionId, setSelectedSessionId] = useState(initialUrlState.selectedSessionId);
  const [sessionComparison, setSessionComparison] = useState(null);
  const [sessionComparisonLoading, setSessionComparisonLoading] = useState(false);
  const dataSource = DATA_SOURCE;
  const localEvents = EMPTY_LOCAL_EVENTS;
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [sessionFiltersOpen, setSessionFiltersOpen] = useState(false);
  const [helpOpen, setHelpOpen] = useState(false);
  const [diagnosticsOpen, setDiagnosticsOpen] = useState(false);
  const [bookmarksOpen, setBookmarksOpen] = useState(false);
  const [capabilities, setCapabilities] = useState(null);
  useEffect(() => { apiClient.fetchDiagnostics().then(setCapabilities).catch(() => {}); }, []);
  const [detailEvent, setDetailEvent] = useState(null);
  const [sessionDetailSeed, setSessionDetailSeed] = useState(null);
  const [replayFocus, setReplayFocus] = useState(null);
  const [sessionDetailEvents, setSessionDetailEvents] = useState([]);
  const [sessionDetailLoading, setSessionDetailLoading] = useState(false);
  const [sessionDetailPage, setSessionDetailPage] = useState(createSessionDetailPage());
  const [sessionDetailOrder, setSessionDetailOrder] = useState("desc");
  const [dialogueFocus, setDialogueFocus] = useState(null);
  const streamReturn = useRef(null);
  const streamScrollState = useRef(0);
  useEffect(() => { streamScrollState.current = 0; }, [streamFilters.query, streamFilters.model, streamFilters.type, streamFilters.platform]);
  const [pendingWorkspaceKey, setPendingWorkspaceKey] = useState("");
  const sessionDetailRequestId = useRef(0);
  const sessionDetailController = useRef(null);
  useEffect(() => () => sessionDetailController.current?.abort(), []);
  const [streamSearchDraft, setStreamSearchDraft] = useState(initialUrlState.streamFilters?.query || "");
  const submittedStreamQuery = streamFilters.query || "";
  const normalizedStreamSearchDraft = streamSearchDraft.trim();
  const streamSearchDirty = normalizedStreamSearchDraft !== submittedStreamQuery.trim();
  const notify = useCallback((options) => notifications.show(options), []);
  const isObservabilityTab = tab === "overview" || tab === "tokens";
  const observabilityView = tab === "tokens" ? "tokens" : overviewPanel;
  const { streamPayload, loadingEvents, loadEvents, cancelEvents, sourceChanged, markSourceChanged, searchProgress } = useStreamData({
    dataSource,
    enabled: tab === "stream",
    mode,
    quickFilter,
    tokenThreshold,
    selectedSessionId,
    streamFilters,
    notify,
  });
  const [efficiencyRevision, setEfficiencyRevision] = useState(0);
  const { limits, loadLimits } = useLimits();
  const streamSearchBusy = dataSource === "server" && loadingEvents && !streamSearchDirty;
  const { sessionsPayload, loadingSessions, loadSessions } = useSessionData({
    dataSource,
    notify,
  });
  const {
    conversationSession,
    conversationEvents,
    conversationLoading,
    conversationLoadingMore,
    conversationPage,
    openConversation,
    loadMoreConversation,
    closeConversation,
  } = useConversationData({
    dataSource,
    localEvents,
    notify,
  });
  const {
    observabilityPayload,
    observabilityError,
    loadingObservability,
    loadObservability,
    recalculateObservability,
    recalculatingObservability,
  } = useObservabilityData({
    dataSource,
    localEvents,
    notify,
    enabled: isObservabilityTab,
    view: observabilityView,
  });
  const { codexUsagePayload, queryCodexUsage } = useCodexUsage({
    enabled: dataSource === "server" && tab === "overview" && overviewPanel === "live",
  });
  const {
    selectedSessionIds,
    renameTarget,
    renameValue,
    deleteTarget,
    setRenameValue,
    setRenameTarget,
    setDeleteTarget,
    setSelectedSessionIds,
    openRename,
    openDelete,
    confirmRename,
    confirmDelete,
    toggleSessionSelection,
    batchDelete,
  } = useSessionActions({
    loadSessions,
    loadEvents,
    notify,
  });

  const currentStream = streamPayload;
  const currentStreamIndex = currentStream?.index || {};
  const summaryCache = observabilityPayload.summary?.cache || {};
  const liveIndexState = (
    Number(currentStreamIndex.cachedFiles)
    || Number(currentStreamIndex.totalFiles)
    || Number(currentStreamIndex.scannedFiles)
  )
    ? currentStreamIndex
    : (observabilityPayload?.index || {});
  const cachedFileCountFromIndex = Number(liveIndexState.cachedFiles)
    || Number(summaryCache.cachedFiles)
    || Number(liveIndexState.totalFiles)
    || Number(summaryCache.totalFiles)
    || 0;
  const observabilitySessionGroups = useMemo(
    () => observabilityPayload.summary?.sessions?.byCwd
      || observabilityPayload.summary?.sessions?.groups
      || {},
    [observabilityPayload.summary?.sessions?.byCwd, observabilityPayload.summary?.sessions?.groups],
  );
  const streamSourceSessions = useMemo(
    () => streamFilters.platform
      ? currentStream.sessions.filter((session) => session.sourceType === streamFilters.platform)
      : currentStream.sessions,
    [currentStream.sessions, streamFilters.platform],
  );
  const streamSummary = useMemo(() => buildDashboardSummary({
    events: currentStream.events,
    sessions: selectedSessionId ? streamSourceSessions.filter((session) => session.sessionId === selectedSessionId) : streamSourceSessions,
    totalVisible: currentStream.totalVisible,
    totalMatching: currentStream.totalMatching,
    totalLoaded: currentStream.events.length,
    tokenWindows: currentStream.tokenWindows,
  }), [currentStream, selectedSessionId, streamSourceSessions]);
  const streamScope = useMemo(() => buildStreamScope({
    selectedSessionId,
    sessions: currentStream.sessions,
    quickFilter,
    platform: streamFilters.platform,
    query: submittedStreamQuery,
    mode,
  }), [currentStream.sessions, submittedStreamQuery, mode, quickFilter, selectedSessionId, streamFilters.platform]);
  const streamSessions = useMemo(
    () => submittedStreamQuery ? streamSourceSessions.map((session) => ({ ...session,
      title: session.sessionTitle || session.title || shortSessionId(session.sessionId), latest: session.lastEventTime,
    })) : buildStreamSessionRailItems(buildSessionCatalog(streamSourceSessions).filter((session) => !session.isSubagent)),
    [streamSourceSessions, submittedStreamQuery],
  );

  const sessionGroups = sessionsPayload.groups;
  const sessionCatalog = useMemo(() => buildSessionCatalog(sessionGroups), [sessionGroups]);
  const detailRelations = useMemo(() => buildSessionRelations(sessionCatalog, selectedSessionId), [sessionCatalog, selectedSessionId]);
  const activeOverviewGroups = isObservabilityTab
    ? observabilitySessionGroups
    : tab === "stream"
      ? currentStream.sessions
      : sessionGroups;
  const activeSessionOverview = useMemo(() => buildActiveSessionOverview(activeOverviewGroups, {
    filters: tab === "sessions" ? sessionFilters : {},
  }), [activeOverviewGroups, sessionFilters, tab]);
  const sessionSections = useMemo(
    () => buildSessionSections(sessionGroups, sessionFilters, sessionCatalog),
    [sessionGroups, sessionFilters, sessionCatalog],
  );
  const sessionSourceFileCount = useMemo(() => {
    const files = new Set();
    for (const section of sessionSections || []) {
      for (const session of section.sessions || []) {
        for (const file of session.sourceFiles || []) {
          if (file) files.add(file);
        }
      }
    }
    return files.size;
  }, [sessionSections]);
  const cachedFileCount = cachedFileCountFromIndex || sessionSourceFileCount;
  const sessionWorkspaceIndex = useMemo(
    () => buildSessionWorkspaceIndex(sessionSections),
    [sessionSections],
  );
  const sessionWorkspaceTree = useMemo(
    () => buildSessionWorkspaceTree(sessionWorkspaceIndex),
    [sessionWorkspaceIndex],
  );
  const selectedDetailSession = useMemo(
    () => sessionCatalog.find((session) => session.sessionId === selectedSessionId) || findSessionInSections(sessionSections, selectedSessionId) || sessionDetailSeed,
    [selectedSessionId, sessionDetailSeed, sessionSections, sessionCatalog],
  );

  async function loadSessionDetailEvents(sessionId = selectedSessionId, options = {}) {
    sessionDetailController.current?.abort();
    const controller = new AbortController();
    sessionDetailController.current = controller;
    if (!sessionId) {
      sessionDetailRequestId.current += 1;
      setSessionDetailEvents([]);
      setSessionDetailPage(createSessionDetailPage());
      setSessionDetailLoading(false);
      return;
    }

    const append = Boolean(options.append);
    const order = options.order || (append ? sessionDetailPage.order : sessionDetailOrder) || "desc";
    const limit = sessionDetailPage.limit || 400;
    const offset = append ? sessionDetailPage.nextOffset : 0;
    const requestId = ++sessionDetailRequestId.current;
    setSessionDetailLoading(true);

    if (dataSource !== "server") {
      const allEvents = localEvents
        .filter((event) => event.sessionId === sessionId)
        .sort((left, right) => String(left.time).localeCompare(String(right.time)));
      if (requestId !== sessionDetailRequestId.current) return;
      setSessionDetailEvents(allEvents);
      setSessionDetailPage({
        total: allEvents.length,
        offset: 0,
        limit: allEvents.length,
        order: "asc",
        hasMore: false,
        nextOffset: allEvents.length,
      });
      setSessionDetailLoading(false);
      return;
    }

    try {
      if (dialogueFocus?.eventId && !append) {
        const context = await apiClient.fetchDialogueContext(dialogueFocus.eventId, { signal: controller.signal });
        if (requestId !== sessionDetailRequestId.current) return null;
        setSessionDetailEvents(context.events.map((event) => event.eventId === dialogueFocus.eventId
          ? { ...event, matchOffset: dialogueFocus.matchOffset } : event));
        setSessionDetailPage({ ...createSessionDetailPage(), total: context.events.length, hasMore: false, focused: true });
        return context;
      }
      const payload = await apiClient.fetchEvents({
        sessionId,
        day: sessionFilters.day,
        order,
        limit,
        offset: append && sessionDetailPage.nextCursor ? 0 : offset,
        cursor: append ? sessionDetailPage.nextCursor : "",
        mode: "raw",
        summary: 0,
      }, { signal: controller.signal });
      if (requestId !== sessionDetailRequestId.current) return;
      let nextEvents = payload.events || [];
      let total = Number(payload.totalMatching) || nextEvents.length;
      let hasTurnBoundary = hasVisibleConversationBoundary(nextEvents);
      let boundaryAttempts = 0;
      let boundaryPageHasMore = Boolean(payload.page?.hasMore);
      let nextCursor = payload.page?.nextCursor;
      while (!append && order === "desc" && boundaryPageHasMore && !hasTurnBoundary && boundaryAttempts < 4) {
        const boundaryOffset = offset + nextEvents.length;
        const boundaryPayload = await apiClient.fetchEvents({
          sessionId,
          day: sessionFilters.day,
          order,
          limit: 160,
          offset: nextCursor ? 0 : boundaryOffset,
          cursor: nextCursor,
          mode: "raw",
          summary: 0,
        }, { signal: controller.signal });
        if (requestId !== sessionDetailRequestId.current) return;
        const boundaryEvents = boundaryPayload.events || [];
        if (!boundaryEvents.length) break;
        nextEvents = [...nextEvents, ...boundaryEvents];
        hasTurnBoundary = hasVisibleConversationBoundary(boundaryEvents);
        boundaryPageHasMore = Boolean(boundaryPayload.page?.hasMore);
        nextCursor = boundaryPayload.page?.nextCursor;
        total = Math.max(
          total,
          Number(boundaryPayload.totalMatching) || 0,
          boundaryOffset + boundaryEvents.length + (boundaryPageHasMore ? 1 : 0),
        );
        boundaryAttempts += 1;
      }
      const nextOffset = offset + nextEvents.length;
      if (requestId !== sessionDetailRequestId.current) return;
      setSessionDetailEvents((current) => mergeEventPages(append || options.refresh ? current : [], nextEvents, "desc", 4000, undefined, append ? "end" : "start")
        .sort((left, right) => String(left?.time || "").localeCompare(String(right?.time || ""))));
      setSessionDetailPage((current) => options.refresh && current.nextCursor ? current : ({
        total,
        offset,
        limit,
        order,
        hasMore: boundaryPageHasMore,
        nextCursor,
        nextOffset,
      }));
      return payload;
    } catch (error) {
      if (requestId !== sessionDetailRequestId.current) return;
      if (error.name === "AbortError") return null;
      notify({
        title: "Načtení detailu relace selhalo",
        message: String(error.message || error),
        color: "red",
      });
      return null;
    } finally {
      if (requestId === sessionDetailRequestId.current) setSessionDetailLoading(false);
    }
  }

  async function refreshActiveView(change = {}) {
    const refresh = Boolean(change.reason);
    loadLimits();
    if (refresh && submittedStreamQuery.trim() && (tab === "stream" || dialogueFocus)) {
      markSourceChanged();
      return true;
    }
    // The efficiency view polls its own data; the button reloads it by remounting.
    if (tab === "efficiency") {
      if (!refresh) setEfficiencyRevision((value) => value + 1);
      return true;
    }
    if (tab === "projects") return (await loadSessions()) !== null;
    if (tab === "overview" || tab === "tokens") {
      return loadObservability({ background: refresh });
    }
    if (tab === "sessions") {
      const refreshes = [loadSessions()];
      if (selectedSessionId) {
        refreshes.push(loadSessionDetailEvents(selectedSessionId, {
          append: false,
          order: sessionDetailOrder,
          refresh,
        }));
      }
      const results = await Promise.all(refreshes);
      return results.every((result) => result !== null);
    }
    return loadEvents({ refresh });
  }

  const sourceChangeStream = useSourceChangeStream({
    enabled: dataSource === "server",
    onChange: refreshActiveView,
  });
  const currentViewLoading = tab === "efficiency" ? false : tab === "stream"
    ? loadingEvents
    : tab === "projects"
      ? loadingSessions
      : tab === "sessions"
      ? loadingSessions || sessionDetailLoading
      : loadingObservability;
  const refreshStatus = useMemo(() => {
    const refreshedAt = sourceChangeStream.lastRefreshAt
      ? new Date(sourceChangeStream.lastRefreshAt).toLocaleTimeString("cs-CZ", { hour12: false })
      : "";
    if (currentViewLoading) {
      return {
        label: "Aktualizace",
        color: "blue",
        tone: "ondemand",
        title: "Načítají se aktuální data této stránky.",
      };
    }
    if (sourceChangeStream.pending) {
      return {
        label: "Čeká na aktualizaci",
        color: "blue",
        tone: "ondemand",
        title: "Byla zjištěna nová data; po návratu na stránku se automaticky načtou.",
      };
    }
    if (sourceChangeStream.connected) {
      return {
        label: "Automatická aktualizace",
        color: "teal",
        tone: "live",
        title: refreshedAt
          ? `Sledují se místní soubory; poslední automatická aktualizace: ${refreshedAt}.`
          : "Sledují se místní soubory; při změně se stránka automaticky aktualizuje.",
      };
    }
    return {
      label: "Automatický pokus",
      color: "yellow",
      tone: "pending",
      title: "Spojení není dostupné; aplikace se automaticky připojí znovu a každých 30 sekund zkontroluje změny.",
    };
  }, [currentViewLoading, sourceChangeStream.connected, sourceChangeStream.lastRefreshAt, sourceChangeStream.pending]);

  useEffect(() => {
    if (!pendingWorkspaceKey || tab !== "sessions" || sessionFilters.groupBy !== "cwd") return undefined;
    const frame = window.requestAnimationFrame(() => {
      const target = [...document.querySelectorAll("[data-session-section-key]")].find((element) => (
        element.dataset.sessionSectionKey === pendingWorkspaceKey
      ));
      target?.scrollIntoView({ behavior: "smooth", block: "start" });
      setPendingWorkspaceKey("");
    });
    return () => window.cancelAnimationFrame(frame);
  }, [pendingWorkspaceKey, sessionFilters.groupBy, sessionSections, tab]);

  useEffect(() => {
    setSessionDetailEvents([]);
    setSessionDetailPage(createSessionDetailPage());
    if (tab !== "sessions" || !selectedSessionId) {
      setSessionDetailLoading(false);
      return undefined;
    }
    void loadSessionDetailEvents(selectedSessionId, { append: false, order: sessionDetailOrder });
    return () => { sessionDetailController.current?.abort(); sessionDetailRequestId.current += 1; };
  }, [dataSource, selectedSessionId, sessionDetailOrder, tab, dialogueFocus, sessionFilters.day]);

  useEffect(() => {
    document.documentElement.dataset.observerTheme = themeMode;
    return () => {
      delete document.documentElement.dataset.observerTheme;
    };
  }, [themeMode]);

  useUrlStateSync({
    dataSource,
    tab,
    overviewPanel,
    selectedSessionId,
    mode,
    quickFilter,
    tokenThreshold,
    streamFilters,
    sessionFilters,
  });

  useEffect(() => {
    if (dataSource !== "server" || (tab !== "sessions" && tab !== "projects")) return;
    loadSessions();
  }, [dataSource, loadSessions, tab]);

  useEffect(() => {
    function onKeyDown(event) {
      if (event.defaultPrevented || event.isComposing) return;
      const isEditing = isEditableShortcutTarget(event.target);
      const hasModifier = hasShortcutModifier(event);

      if (event.key === "/" && !hasModifier && !isEditing) {
        event.preventDefault();
        searchRef.current?.focus();
      }
      if (event.key === "r" && !hasModifier && !isEditing && dataSource === "server") {
        event.preventDefault();
        void refreshActiveView();
      }
      if (event.key === "t" && !hasModifier && !isEditing) {
        event.preventDefault();
        setThemeMode((value) => (value === "dark" ? "light" : "dark"));
      }
      if (event.key === "m" && !hasModifier && !isEditing) {
        event.preventDefault();
        setMode((value) => (value === "observe" ? "raw" : "observe"));
      }
      if (event.key === "Escape") {
        setFiltersOpen(false);
        setSessionFiltersOpen(false);
        setHelpOpen(false);
        setDetailEvent(null);
        closeConversation();
        setRenameTarget(null);
        setDeleteTarget(null);
      }
    }

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [dataSource, loadEvents, loadObservability, loadSessions, selectedSessionId, sessionDetailOrder, setThemeMode, tab]);

  function toggleTheme() {
    setThemeMode((value) => (value === "dark" ? "light" : "dark"));
  }

  function selectSession(sessionId) {
    setReplayFocus(null);
    setSelectedSessionId((current) => (current === sessionId ? "" : sessionId));
  }

  function clearSessionFocus() {
    sessionDetailController.current?.abort();
    sessionDetailRequestId.current += 1;
    setSessionDetailLoading(false);
    setDialogueFocus(null);
    setReplayFocus(null);
    setSelectedSessionId("");
    setSessionDetailSeed(null);
    setSessionDetailEvents([]);
    setSessionDetailPage(createSessionDetailPage());
    setSessionDetailOrder("asc");
  }

  function changeHistoryDay(day, fromOverview = false) {
    if (day || fromOverview) clearSessionFocus();
    setSelectedSessionIds([]);
    setSessionComparison(null);
    setSessionFilters((current) => ({
      ...(fromOverview ? { ...DEFAULT_SESSION_FILTERS, agentScope: "all" } : current), day,
    }));
    setTab("sessions");
  }

  function refreshCurrentView() {
    void refreshActiveView();
  }

  function submitStreamSearch(event) {
    event?.preventDefault();
    const query = streamSearchDraft.trim();
    setStreamSearchDraft(query);

    if (query === submittedStreamQuery.trim()) {
      if (tab === "stream") loadEvents();
      return;
    }

    setStreamFilters((current) => ({ ...current, query }));
  }

  function clearStreamSearch() {
    setStreamSearchDraft("");
    setStreamFilters((current) => (current.query ? { ...current, query: "" } : current));
    window.requestAnimationFrame(() => searchRef.current?.focus());
  }

  function selectLowContentSessions() {
    const uniqueIds = buildLowContentSessionIds(sessionGroups, sessionFilters);
    setSelectedSessionIds(uniqueIds);
    notifications.show({
      title: "Vybrány relace s malým obsahem",
      message: uniqueIds.length
        ? `Vybráno ${formatNumber(uniqueIds.length)} původních relací. Seznam nadále slučuje stejné názvy.`
        : "Aktuálnímu filtru neodpovídají žádné relace.",
      color: uniqueIds.length ? "blue" : "gray",
    });
  }

  function focusWorkspaceSessions(cwd) {
    setTab("sessions");
    setPendingWorkspaceKey(cwd);
    setSessionFilters((current) => ({
      ...current,
      groupBy: "cwd",
    }));
  }

  function openSessionDetail(target, options = {}) {
    const sessionId = getNavigationSessionId(target);
    if (!sessionId) return;
    if (sessionFilters.day && (tab !== "sessions" || !sessionCatalog.find((item) => item.sessionId === sessionId)?.activityByDay?.[sessionFilters.day])) {
      setSessionFilters((current) => ({ ...current, day: "" }));
    }
    const seed = buildSessionDetailSeed(target);
    setReplayFocus(options.replayCallId ? { sessionId, callId: options.replayCallId } : null);
    const preferredOrder = options.order || "desc";
    if (tab === "stream" && submittedStreamQuery.trim()) {
      streamReturn.current = { selectedSessionId, scrollTop: document.scrollingElement?.scrollTop || 0 };
    }
    setDialogueFocus(target?.searchIndexed && target?.eventId ? { eventId: target.eventId, query: submittedStreamQuery,
      matchOffset: target.matchOffset || 0 } : null);
    setSessionDetailSeed(seed);
    setSessionDetailOrder(preferredOrder);
    if (options.closeEventDrawer) setDetailEvent(null);
    startTransition(() => {
      setSelectedSessionId(sessionId);
      setTab("sessions");
    });
  }

  function returnToSearch() {
    setDialogueFocus(null);
    setSessionDetailEvents([]);
    setSelectedSessionId(streamReturn.current?.selectedSessionId || "");
    setTab("stream");
    window.requestAnimationFrame(() => window.scrollTo({ top: streamReturn.current?.scrollTop || 0 }));
  }

  function focusStreamSession(target) {
    const sessionId = getNavigationSessionId(target);
    if (!sessionId) return;
    const seed = buildSessionDetailSeed(target);
    setSessionDetailSeed(seed);
    setSelectedSessionId(sessionId);
    startTransition(() => {
      setTab("stream");
    });
  }

  const canMutateSessions = capabilities?.allowSourceMutations === true;
  const canDeleteSelection = canMutateSessions
    && !sessionCatalog.some((session) => ["qwen", "dsh"].includes(session.sourceType) && selectedSessionIds.includes(session.sessionId));
  const activeStreamFilters = [
    streamFilters.model ? {
      key: "model",
      label: `Model ${streamFilters.model}`,
      clear: () => setStreamFilters((current) => ({ ...current, model: "" })),
    } : null,
    streamFilters.type ? {
      key: "type",
      label: `Typ ${streamFilters.type}`,
      clear: () => setStreamFilters((current) => ({ ...current, type: "" })),
    } : null,
    streamFilters.platform ? {
      key: "platform",
      label: `Platforma ${platformLabel(streamFilters.platform)}`,
      clear: () => setStreamFilters((current) => ({ ...current, platform: "" })),
    } : null,
    streamFilters.start ? {
      key: "start",
      label: `Od ${streamFilters.start}`,
      clear: () => setStreamFilters((current) => ({ ...current, start: "" })),
    } : null,
    streamFilters.end ? {
      key: "end",
      label: `Do ${streamFilters.end}`,
      clear: () => setStreamFilters((current) => ({ ...current, end: "" })),
    } : null,
    streamFilters.order !== DEFAULT_STREAM_FILTERS.order ? {
      key: "order",
      label: streamFilters.order === "asc" ? "Nejstarší první" : "Nejnovější první",
      clear: () => setStreamFilters((current) => ({ ...current, order: DEFAULT_STREAM_FILTERS.order })),
    } : null,
    quickFilter !== "all" ? {
      key: "quick",
      label: "Vysoký počet tokenů",
      clear: () => setQuickFilter("all"),
    } : null,
    selectedSessionId ? {
      key: "session",
      label: `Relace ${selectedSessionId.slice(0, 8)}`,
      clear: clearSessionFocus,
    } : null,
  ].filter(Boolean);
  const streamSearchStatus = streamSearchDirty
    ? "Změny se použijí po stisknutí Hledat"
    : streamSearchBusy
      ? "Probíhá hledání podle aktuálních podmínek..."
      : submittedStreamQuery
        ? `Aktuální hledání: ${submittedStreamQuery}`
        : "Zadejte hledaný text uživatele nebo agenta a stiskněte Hledat";

  async function copySessionId(sessionId) {
    if (!sessionId) return;
    await navigator.clipboard.writeText(sessionId);
    notifications.show({
      title: "ID relace zkopírováno",
      message: shortMessage(sessionId),
      color: "blue",
    });
  }

  async function compareSelectedSessions() {
    if (selectedSessionIds.length !== 2) return;
    setSessionComparisonLoading(true);
    try {
      const payload = await apiClient.compareSessions(selectedSessionIds[0], selectedSessionIds[1]);
      setSessionComparison(payload);
    } catch (error) {
      notify({
        title: "Porovnání relací selhalo",
        message: String(error.message || error),
        color: "red",
      });
    } finally {
      setSessionComparisonLoading(false);
    }
  }

  function openEventDetail(event) {
    setDetailEvent(event);
  }

  const currentView = VIEW_META[tab] || VIEW_META.overview;

  return (
    <MantineProvider theme={theme} forceColorScheme={themeMode}>
      <InterfaceMotionProvider>
      <Notifications position="top-right" />
      <LibraryProvider>
      <div className={`observer-root product-shell theme-${themeMode}`}>
        <AppShell
          layout="alt"
          transitionDuration={0}
          header={{ height: 60 }}
          navbar={{ width: 208, breakpoint: 0 }}
          padding={0}
        >
          <AppShell.Navbar component="nav" className="product-sidebar" data-testid="instrument-rail" aria-label="Hlavní navigace">
            <div className="product-brand" title="AI MONITOR V1.2">
              <span className="product-brand__symbol">
                <svg width="24" height="24" viewBox="4 4 24 26" fill="none" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <path stroke="currentColor" d="M6 7h20a1 1 0 0 1 1 1v13a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1V8a1 1 0 0 1 1-1zM12 27h8M16 22v5" />
                  <path stroke="#4ade80" d="M8 15h4l2-4 4 7 2-3h4" />
                </svg>
              </span>
              <div><strong>AI MONITOR V1.2</strong><span>Lokální přehled agentů</span></div>
            </div>
            <span className="product-nav-caption">Pracovní prostor</span>
            <div className="product-navigation" aria-label="Hlavní pohledy" role="radiogroup">
              {NAV_ITEMS.map(({ value, symbol }) => {
                const { label, detail } = CS_NAV[value];
                const active = tab === value;
                return (
                  <AnimatedSymbol key={value} name={symbol} size={26} play={active} render={(events, icon) => <button
                    {...events}
                    type="button"
                    role="radio"
                    aria-checked={active}
                    aria-label={label}
                    title={`${label} · ${detail}`}
                    className={`product-nav-item${active ? " is-active" : ""}`}
                    onClick={() => setTab(value)}
                  >
                    <span {...icon} />
                    <span>{detail}</span>
                    {active ? <span className="product-nav-item__dot" /> : null}
                  </button>} />
                );
              })}
            </div>

            <div className="product-sidebar__utilities">
              <button type="button" aria-label="Otevřít záložky zpráv" onClick={() => setBookmarksOpen(true)}><IconBookmark size={18} />Záložky zpráv</button>
              <button type="button" onClick={() => setDiagnosticsOpen(true)}><IconActivity size={18} />Diagnostika služby</button>
            </div>
            <div className="product-local-state" title={refreshStatus.title}>
              <div><IconStack2 size={17} /><strong>Lokální data</strong><span className={`refresh-status-dot is-${refreshStatus.tone}`} /></div>
              <span>{PLATFORM_OPTIONS.map(({ label }) => label).join(" · ")}</span>
              <small>{formatNumber(cachedFileCount)} souborů · načítání podle potřeby</small>
            </div>
          </AppShell.Navbar>

          <AppShell.Header className="product-topbar">
            <div className="product-topbar__inner">
              <div className="product-breadcrumb">
                <span>Pracovní prostor</span><IconChevronRight size={14} /><strong>{CS_NAV[tab]?.detail || currentView.title}</strong>
              </div>
                <LimitsBar limits={limits} />
                <Group gap={8} align="center" className="product-topbar__actions" wrap="nowrap">
                  <Badge
                    radius="sm"
                    variant="outline"
                    color={refreshStatus.color}
                    title={refreshStatus.title}
                    className="refresh-status-badge"
                    leftSection={<span className={`refresh-status-dot is-${refreshStatus.tone}`} />}
                  >
                    {refreshStatus.label}
                  </Badge>
                  <ActionIcon
                    aria-label="Obnovit aktuální pohled"
                    title="Ihned obnovit aktuální pohled"
                    radius="sm"
                    variant="subtle"
                    color="blue"
                    size="lg"
                    onClick={refreshCurrentView}
                  >
                    <RefreshIcon loading={currentViewLoading} />
                  </ActionIcon>
                  <ActionIcon aria-label="Změnit motiv" title="Změnit motiv" radius="sm" variant="subtle" color="gray" size="lg" onClick={toggleTheme}>
                    {themeMode === "dark" ? <IconSun size={18} /> : <IconMoon size={18} />}
                  </ActionIcon>
                  <ActionIcon aria-label="Otevřít nápovědu" title="Otevřít nápovědu" radius="sm" variant="subtle" color="gray" size="lg" onClick={() => setHelpOpen(true)}>
                    <IconAlertCircle size={18} />
                  </ActionIcon>
                </Group>
            </div>
          </AppShell.Header>

          <AppShell.Main className="product-canvas" data-testid="workspace-canvas" data-workbench-view={tab}>
            <Stack component={ViewTransition} viewKey={tab} gap="md" className="app-main">
              {capabilities?.codexStateMetadata === "disabled" && <Paper role="status" p="sm">Doplňková metadata z databáze Codexu jsou nedostupná. Názvy a adresáře se načítají ze záznamů a indexu, pokud jsou v nich uvedeny. Dotaz na stav účtu a zjišťování verzí agentů jsou v tomto režimu vypnuté.</Paper>}
              <header className="product-page-heading">
                <div><Title order={1}>{CS_NAV[tab]?.detail || currentView.title}</Title><Text>{tab === "overview" && overviewPanel === "history" ? "Historie využití a aktivních dnů" : CS_NAV[tab]?.description || currentView.description}</Text></div>
                <span>{new Intl.DateTimeFormat("cs-CZ", { year: "numeric", month: "long", day: "numeric", weekday: "long" }).format(new Date())}</span>
              </header>
              {tab === "overview" || tab === "tokens" ? (<>
                <Suspense fallback={<WorkspaceFallback label="Načítání přehledu…" />}>
                  {!observabilityPayload.generatedAt ? (
                    observabilityError ? <Paper className="control-shelf product-error-state" role="alert" p="lg">
                      <IconAlertCircle size={24} />
                      <div><Title order={3}>Statistiky nejsou dostupné</Title><Text>{observabilityError}</Text></div>
                      <Button variant="default" onClick={loadObservability}>Znovu načíst statistiky</Button>
                    </Paper> : <WorkspaceFallback label="Načítání místních statistik…" />
                  ) : <ObservabilityWorkspace
                    payload={observabilityPayload}
                    view={tab}
                    overviewPanel={overviewPanel}
                    onPanelChange={setOverviewPanel}
                    onOpenDay={(day) => changeHistoryDay(day, true)}
                    pendingContent={observabilityPayload.view && observabilityPayload.view !== observabilityView
                      ? observabilityError
                        ? <Paper role="alert" p="md">{observabilityError} <Button variant="default" onClick={loadObservability}>Znovu načíst statistiky</Button></Paper>
                        : <WorkspaceFallback label="Načítání dat panelu…" />
                      : null}
                    activeOverview={activeSessionOverview}
                    codexUsagePayload={codexUsagePayload}
                    onQueryCodexUsage={queryCodexUsage}
                    loading={loadingObservability}
                    recalculating={recalculatingObservability}
                    onRefresh={loadObservability}
                    onRecalculate={recalculateObservability}
                    onOpenConversation={openConversation}
                    onOpenSessionDetail={openSessionDetail}
                    onOpenUsageHistory={() => setTab("tokens")}
                  />}
                </Suspense>
                {tab === "overview" && <Suspense fallback={<WorkspaceFallback label="Načítání efektivity agentů…" />}>
                  <EfficiencySummary limits={limits} onOpenDetail={() => { setTab("efficiency"); window.scrollTo?.(0, 0); }} />
                </Suspense>}
              </>) : tab === "efficiency" ? (
                <Suspense fallback={<WorkspaceFallback label="Načítání efektivity agentů…" />}>
                  <EfficiencyWorkspace refreshSignal={efficiencyRevision} />
                </Suspense>
              ) : tab === "projects" ? (
                <Suspense fallback={<WorkspaceFallback label="Načítání projektů…" />}>
                  <ProjectsWorkspace sessions={sessionCatalog} loading={loadingSessions} />
                </Suspense>
              ) : tab === "stream" ? (
                <>
                  <Paper component="section" aria-label="Hledání událostí" className="control-shelf command-deck command-deck--stream" radius="md" p="md">
                    <div className="stream-query-grid">
                      <div className="command-deck__modes">
                        <SegmentedControl
                          size="xs"
                          radius="sm"
                          value={streamView}
                          onChange={(value) => {
                            setStreamView(value);
                            setMode(value === "raw" ? "raw" : "observe");
                            setQuickFilter("all");
                          }}
                          data={[
                            { label: "Aktivita", value: "activity" },
                            { label: "Konverzace", value: "dialogue" },
                            { label: "Nástroje", value: "tools" },
                            { label: "Využití", value: "usage" },
                            { label: "Surová data", value: "raw" },
                          ]}
                        />
                      </div>
                      <form className="stream-search-form" onSubmit={submitStreamSearch}>
                        <TextInput
                          ref={searchRef}
                          label="Hledat"
                          placeholder="Obsah konverzace uživatele / agenta"
                          leftSection={<IconSearch size={16} />}
                          value={streamSearchDraft}
                          onChange={(event) => {
                            setStreamSearchDraft(event.currentTarget.value);
                          }}
                          aria-describedby="stream-search-status"
                          className="control-field control-field--wide stream-search-form__input"
                        />
                        <Button
                          className="interface-query-button"
                          type="submit"
                          variant="filled"
                          radius="sm"
                          color="blue"
                          leftSection={streamSearchBusy ? <RefreshIcon loading size={15} /> : <IconSearch size={15} />}
                          disabled={streamSearchBusy}
                          aria-busy={streamSearchBusy}
                        >
                          {streamSearchBusy ? "Hledání" : "Hledat"}
                        </Button>
                        <ActionIcon title="Zrušit hledání" aria-label="Zrušit hledání" variant="subtle" onClick={cancelEvents}
                          disabled={!loadingEvents} style={{ visibility: loadingEvents ? "visible" : "hidden" }}>
                          <IconX size={16} />
                        </ActionIcon>
                        {submittedStreamQuery || streamSearchDraft ? (
                          <Button
                            type="button"
                            variant="subtle"
                            radius="sm"
                            color="gray"
                            onClick={clearStreamSearch}
                            disabled={streamSearchBusy}
                          >
                            Vymazat
                          </Button>
                        ) : null}
                      </form>
                      <Select
                        label="Model"
                        placeholder="Všechny modely"
                        data={(currentStream.meta.models || []).map((item) => ({ value: item, label: item }))}
                        value={streamFilters.model}
                        onChange={(value) => setStreamFilters((current) => ({ ...current, model: value || "" }))}
                        clearable
                        className="control-field stream-filter-field"
                      />
                      <Select
                        label="Typ"
                        placeholder="Všechny typy"
                        data={(currentStream.meta.types || []).map((item) => ({ value: item, label: item }))}
                        value={streamFilters.type}
                        onChange={(value) => setStreamFilters((current) => ({ ...current, type: value || "" }))}
                        clearable
                        className="control-field stream-filter-field"
                      />
                      <Select
                        label="Platforma"
                        placeholder="Všechny platformy"
                        data={PLATFORM_OPTIONS}
                        value={streamFilters.platform}
                        onChange={(value) => setStreamFilters((current) => ({ ...current, platform: value || "" }))}
                        clearable
                        className="control-field stream-filter-field"
                      />
                      <Button
                        variant="subtle"
                        radius="sm"
                        color="gray"
                        leftSection={<IconAdjustmentsHorizontal size={15} />}
                        onClick={() => setFiltersOpen(true)}
                        className="stream-query-grid__advanced"
                      >
                        Další podmínky
                      </Button>
                    </div>
                    <Text id="stream-search-status" className="stream-search-form__status" aria-live="polite">
                      {streamSearchStatus}
                    </Text>
                    {activeStreamFilters.length ? (
                      <Group gap="xs" className="active-filter-bar">
                        <Text className="active-filter-bar__label">Aktuální filtry</Text>
                        {activeStreamFilters.map((filter) => (
                          <Button
                            key={filter.key}
                            variant="light"
                            color="gray"
                            radius="sm"
                            size="xs"
                            rightSection={<IconX size={13} />}
                            onClick={filter.clear}
                          >
                            {filter.label}
                          </Button>
                        ))}
                        <Button
                          variant="subtle"
                          color="gray"
                          radius="sm"
                          size="xs"
                          onClick={() => {
                            setStreamSearchDraft("");
                            setStreamFilters({ ...DEFAULT_STREAM_FILTERS });
                            setQuickFilter("all");
                            setSelectedSessionId("");
                          }}
                        >
                          Vymazat vše
                        </Button>
                      </Group>
                    ) : null}
                  </Paper>

                  <Suspense fallback={<WorkspaceFallback label="Načítání událostí…" />}>
                    <details className="product-disclosure product-saved-views">
                    <summary>Uložená hledání</summary>
                    <SavedViews filters={{ ...streamFilters, q: streamFilters.query, sessionId: selectedSessionId, mode, quickFilter, view: streamView }} onApply={(value) => {
                      setStreamFilters({ ...DEFAULT_STREAM_FILTERS, ...value, query: value.q || "" });
                      setStreamSearchDraft(value.q || ""); setSelectedSessionId(value.sessionId || "");
                      setMode(value.mode || "observe"); setQuickFilter(value.quickFilter || "all");
                      setStreamView(value.view || (value.mode === "raw" ? "raw" : "activity"));
                    }} />
                    </details>
                    {searchProgress?.phase === "dialogue-cache" && loadingEvents ? <Text size="xs" role="status">Příprava cache konverzací: {searchProgress.completedFiles} / {searchProgress.totalFiles} souborů. Dokončené soubory zůstanou zachovány; po zrušení lze pokračovat.</Text> : null}
                    {sourceChanged && submittedStreamQuery ? <Group gap="xs"><Text size="xs">Záznamy se změnily; výsledky hledání zůstávají zachovány.</Text><Button size="compact-xs" variant="light" onClick={() => loadEvents()} loading={loadingEvents}>Aktualizovat výsledky</Button></Group> : null}
                    {(currentStreamIndex.oversizedLines || currentStreamIndex.incomplete) ? <Text size="xs" c="orange">Některé záznamy se nepodařilo načíst; výsledky mohou být neúplné. Původní záznamy zůstaly beze změny.</Text> : null}
                    <StreamWorkspace
                      scope={streamScope}
                      summary={streamSummary}
                      sessions={streamSessions}
                      scrollState={streamScrollState}
                      events={currentStream.events}
                      selectedSessionId={selectedSessionId}
                      onSelectSession={selectSession}
                      onClearSessionFocus={clearSessionFocus}
                      onOpenFilters={() => setFiltersOpen(true)}
                      onOpenEvent={openEventDetail}
                      onOpenSessionDetail={openSessionDetail}
                      onLoadMore={() => loadEvents({ append: true })}
                      hasMore={Boolean(currentStream.page?.hasMore) && dataSource === "server"}
                      loading={loadingEvents}
                      generatedAt={currentStream.generatedAt}
                      searchQuery={submittedStreamQuery}
                      viewMode={streamView}
                    />
                  </Suspense>
                </>
              ) : (
                <>
                  {selectedSessionId && <div className="session-mobile-back">
                    <Button size="compact-sm" variant="subtle" leftSection={<IconArrowLeft size={16} />} onClick={clearSessionFocus}>Zpět na seznam relací</Button>
                    {sessionFilters.day && <button type="button" onClick={() => changeHistoryDay("")}>{sessionFilters.day} · Zobrazit všechna data</button>}
                  </div>}
                  <Paper component="section" aria-label="Hledání relací" data-has-detail={Boolean(selectedSessionId)} className="control-shelf command-deck command-deck--sessions" radius="md" p="md">
                    <div className="session-scope-toolbar">
                      <SegmentedControl
                        aria-label="Úroveň relací"
                        size="xs"
                        value={sessionFilters.agentScope || "main"}
                        onChange={(agentScope) => setSessionFilters((current) => ({ ...current, agentScope }))}
                        data={[{ value: "main", label: "Hlavní relace" }, { value: "all", label: "Vše" }, { value: "children", label: "Podřízení agenti" }]}
                      />
                      <Text className="command-deck__summary">
                        {formatNumber(sessionSections.reduce((sum, section) => sum + section.sessions.reduce((total, session) => total + (session.groupedCount || 1), 0), 0))} relací
                      </Text>
                    </div>
                    <Group wrap="nowrap" align="flex-end" className="session-command-fields session-command-fields--primary">
                      <TextInput
                        aria-label="Hledat relace"
                        placeholder="Název relace / adresář / ID relace"
                        leftSection={<IconSearch size={16} />}
                        value={sessionFilters.query}
                        onChange={(event) => {
                          const query = event.currentTarget.value;
                          setSessionFilters((current) => ({ ...current, query }));
                        }}
                        className="control-field control-field--wide"
                      />
                      <Select
                        aria-label="Platforma relace"
                        placeholder="Všechny platformy"
                        data={PLATFORM_OPTIONS}
                        value={sessionFilters.platform}
                        onChange={(value) => setSessionFilters((current) => ({ ...current, platform: value || "" }))}
                        clearable
                        className="control-field"
                      />
                      <Select
                        aria-label="Seskupení"
                        placeholder="Způsob seskupení"
                        data={[
                          { value: "cwd", label: "Pracovní adresář" },
                          { value: "sourceFile", label: "Umístění souboru" },
                          { value: "platform", label: "Platforma" },
                        ]}
                        value={sessionFilters.groupBy}
                        onChange={(value) => setSessionFilters((current) => ({ ...current, groupBy: value || "cwd" }))}
                        className="control-field"
                      />
                      <label className="session-day-field">
                        <span>Datum aktivity</span>
                        <input type="date" aria-label="Datum aktivity" value={sessionFilters.day}
                          onChange={(event) => changeHistoryDay(event.currentTarget.value)} />
                      </label>
                      <Group gap="xs" wrap="nowrap" className="session-query-actions">
                        <ActionIcon
                          variant="subtle"
                          radius="sm"
                          color="gray"
                          aria-label="Další podmínky relací"
                          title="Další podmínky relací"
                          size="lg"
                          onClick={() => setSessionFiltersOpen(true)}
                        >
                          <IconAdjustmentsHorizontal size={18} />
                        </ActionIcon>
                        {selectedSessionId ? (
                          <ActionIcon
                            variant="subtle"
                            radius="sm"
                            color="gray"
                            title="Zrušit zaměření relace"
                            aria-label={`Zrušit zaměření ${selectedSessionId.slice(0, 8)}`}
                            size="lg"
                            onClick={clearSessionFocus}
                          >
                            <IconX size={18} />
                          </ActionIcon>
                        ) : null}
                      </Group>
                    </Group>
                    {sessionFilters.day && <div className="session-history-scope">
                      <span><strong>{sessionFilters.day}</strong> Relace se záznamem · konverzace za vybraný den</span>
                      <button type="button" onClick={() => changeHistoryDay("")}>Zobrazit všechna data</button>
                    </div>}
                    {selectedSessionIds.length > 0 ? (
                      <div className="session-selection-bar">
                        <Text>Vybráno {formatNumber(selectedSessionIds.length)} původních relací</Text>
                        <Button
                          variant="light"
                          radius="sm"
                          color="teal"
                          size="xs"
                          onClick={compareSelectedSessions}
                          loading={sessionComparisonLoading}
                          disabled={selectedSessionIds.length !== 2}
                        >
                          Porovnat relace
                        </Button>
                        <Button variant="light" radius="sm" color="red" size="xs" onClick={batchDelete} disabled={!canDeleteSelection}>
                          Hromadné odstranění
                        </Button>
                      </div>
                    ) : null}
                  </Paper>

                  <Suspense fallback={<WorkspaceFallback label="Načítání seznamu relací…" />}>
                    <SessionWorkspace
                      projectSessions={sessionCatalog}
                      canMutate={canMutateSessions}
                      activeOverview={sessionFilters.day ? null : activeSessionOverview}
                      historyDay={sessionFilters.day}
                      listLoading={loadingSessions && !sessionsPayload.generatedAt}
                      onClearDay={() => changeHistoryDay("")}
                      sections={sessionSections}
                      detailRelations={detailRelations}
                      workspaceIndex={sessionWorkspaceIndex}
                      workspaceTree={sessionWorkspaceTree}
                      selectedIds={selectedSessionIds}
                      selectedSessionId={selectedSessionId}
                      detailSession={selectedDetailSession}
                      replayCallId={replayFocus?.sessionId === selectedSessionId ? replayFocus.callId : ""}
                      detailEvents={sessionDetailEvents}
                      dialogueFocus={dialogueFocus}
                      onReturnToSearch={returnToSearch}
                      onExitDialogueFocus={() => setDialogueFocus(null)}
                      detailLoading={sessionDetailLoading}
                      detailPage={sessionDetailPage}
                      onToggleSelect={toggleSessionSelection}
                      onOpenConversation={openConversation}
                      onOpenSessionDetail={openSessionDetail}
                      onFocusStreamSession={focusStreamSession}
                      onClearSessionFocus={clearSessionFocus}
                      onFocusWorkspace={focusWorkspaceSessions}
                      onRename={(session) => {
                        if (canMutateSessions) openRename(session);
                      }}
                      onDelete={(session) => {
                        if (canMutateSessions) openDelete(session);
                      }}
                      onCopySessionId={copySessionId}
                      onOpenEvent={openEventDetail}
                      onLoadMoreSessionDetail={() => loadSessionDetailEvents(selectedSessionId, { append: true })}
                      onAnnotationSaved={loadSessions}
                      comparison={sessionComparison}
                      comparisonLoading={sessionComparisonLoading}
                      onCloseComparison={() => setSessionComparison(null)}
                    />
                  </Suspense>
                </>
              )}
            </Stack>
          </AppShell.Main>
        </AppShell>

        <Modal opened={filtersOpen} onClose={() => setFiltersOpen(false)} title="Pokročilé filtry" centered>
          <Stack>
            <TextInput
              label="Čas od"
              type="datetime-local"
              value={streamFilters.start}
              onChange={(event) => {
                const start = event.currentTarget.value;
                setStreamFilters((current) => ({ ...current, start }));
              }}
            />
            <TextInput
              label="Čas do"
              type="datetime-local"
              value={streamFilters.end}
              onChange={(event) => {
                const end = event.currentTarget.value;
                setStreamFilters((current) => ({ ...current, end }));
              }}
            />
            <Select
              label="Řazení"
              data={[
                { value: "desc", label: "Nejnovější první" },
                { value: "asc", label: "Nejstarší první" },
              ]}
              value={streamFilters.order}
              onChange={(value) => setStreamFilters((current) => ({ ...current, order: value || "desc" }))}
            />
            <TextInput
              label="Práh vysokého počtu tokenů"
              value={tokenThreshold}
              onChange={(event) => setTokenThreshold(event.currentTarget.value)}
            />
            <Group justify="space-between">
              <Button
                variant="subtle"
                color="gray"
                onClick={() => {
                  setStreamSearchDraft("");
                  setStreamFilters({ ...DEFAULT_STREAM_FILTERS });
                  setQuickFilter("all");
                  setTokenThreshold(DEFAULT_TOKEN_THRESHOLD);
                }}
              >
                Obnovit
              </Button>
              <Button onClick={() => setFiltersOpen(false)}>Hotovo</Button>
            </Group>
          </Stack>
        </Modal>

        <Modal opened={sessionFiltersOpen} onClose={() => setSessionFiltersOpen(false)} title="Pokročilé filtry relací" centered>
          <Stack>
            <Group grow align="flex-start">
              <TextInput
                label="Minimum tokenů"
                placeholder="Např. 1000"
                value={sessionFilters.tokenMin}
                onChange={(event) => setSessionFilters((current) => ({ ...current, tokenMin: event.currentTarget.value }))}
              />
              <TextInput
                label="Maximum tokenů"
                placeholder="Např. 100000"
                value={sessionFilters.tokenMax}
                onChange={(event) => setSessionFilters((current) => ({ ...current, tokenMax: event.currentTarget.value }))}
              />
            </Group>
            <TextInput
              label="Maximum událostí"
              placeholder="Např. 6"
              value={sessionFilters.maxEvents}
              onChange={(event) => setSessionFilters((current) => ({ ...current, maxEvents: event.currentTarget.value }))}
            />
            <Checkbox
              label="Pouze pojmenované"
              checked={sessionFilters.namedOnly}
              onChange={(event) => setSessionFilters((current) => ({ ...current, namedOnly: event.currentTarget.checked }))}
            />
            <Divider />
            <Group justify="space-between">
              <Button variant="subtle" color="gray" onClick={selectLowContentSessions}>Vybrat relace s malým obsahem</Button>
              <Group gap="xs">
                <Button
                  variant="subtle"
                  color="gray"
                  onClick={() => setSessionFilters((current) => ({
                    ...DEFAULT_SESSION_FILTERS,
                    query: current.query,
                    platform: current.platform,
                    groupBy: current.groupBy,
                  }))}
                >
                  Obnovit podmínky
                </Button>
                <Button onClick={() => setSessionFiltersOpen(false)}>Hotovo</Button>
              </Group>
            </Group>
          </Stack>
        </Modal>

        <Modal opened={helpOpen} onClose={() => setHelpOpen(false)} title="Klávesové zkratky a nápověda" centered>
          <Stack gap="sm">
            <Text>/ Zaměřit hledání</Text>
            <Text>r Obnovit aktuální pohled</Text>
            <Text>t Změnit motiv</Text>
            <Text>m Přepnout zobrazení / surový režim</Text>
            <Divider />
            <Text>Při otevření událostí se sledují změny místních souborů. Ostatní stránky načítají souhrny podle potřeby. Tlačítko obnovy načte pouze aktuální pohled.</Text>
          </Stack>
        </Modal>

        <Modal opened={Boolean(renameTarget)} onClose={() => setRenameTarget(null)} title="Přejmenovat relaci" centered>
          <Stack>
            <TextInput value={renameValue} onChange={(event) => setRenameValue(event.currentTarget.value)} />
            <Group justify="flex-end">
              <Button variant="subtle" color="gray" onClick={() => setRenameTarget(null)}>Zrušit</Button>
              <Button onClick={confirmRename}>Uložit</Button>
            </Group>
          </Stack>
        </Modal>

        <Modal opened={Boolean(deleteTarget)} onClose={() => setDeleteTarget(null)} title="Potvrdit odstranění" centered>
          <Stack>
            <Text>Bude odstraněna relace {deleteTarget?.title || deleteTarget?.sessionTitle || deleteTarget?.fallbackTitle || deleteTarget?.sessionId}，Tuto akci nelze vrátit.</Text>
            <Group justify="flex-end">
              <Button variant="subtle" color="gray" onClick={() => setDeleteTarget(null)}>Zrušit</Button>
              <Button color="red" onClick={confirmDelete}>Odstranit</Button>
            </Group>
          </Stack>
        </Modal>

        {detailEvent ? (
          <Suspense fallback={null}>
            <EventDrawer
              event={detailEvent}
              opened={Boolean(detailEvent)}
              onClose={() => setDetailEvent(null)}
              onCopySessionId={copySessionId}
              onOpenSessionDetail={(event) => openSessionDetail(event, { closeEventDrawer: true })}
              onCopy={(event) => {
                navigator.clipboard.writeText(JSON.stringify(event, null, 2));
                notifications.show({
                  title: "JSON zkopírován",
                  message: shortMessage(event.summary || event.callType),
                  color: "blue",
                });
              }}
            />
          </Suspense>
        ) : null}

        {conversationSession ? (
          <Suspense fallback={null}>
            <ConversationDrawer
              opened={Boolean(conversationSession)}
              onClose={closeConversation}
              session={conversationSession}
              events={conversationEvents}
              loading={conversationLoading}
              loadingMore={conversationLoadingMore}
              hasMore={conversationPage.hasMore}
              page={conversationPage}
              onLoadMore={loadMoreConversation}
              onCopySessionId={copySessionId}
            />
          </Suspense>
        ) : null}
      </div>
      <DiagnosticsDrawer opened={diagnosticsOpen} onClose={() => setDiagnosticsOpen(false)} onCapabilities={setCapabilities} />
      <BookmarkLibrary opened={bookmarksOpen} onClose={() => setBookmarksOpen(false)} onOpenEvent={openEventDetail} onOpenSession={openSessionDetail} />
      </LibraryProvider>
      </InterfaceMotionProvider>
    </MantineProvider>
  );
}

function WorkspaceFallback({ label }) {
  return (
    <Paper className="control-shelf product-loading-state" radius="md" p="xl" role="status" aria-busy="true">
      <Text c="dimmed">{label}</Text>
      <div className="product-loading-state__lines" aria-hidden="true">
        <MotionSkeleton height={100} radius="sm" />
        <MotionSkeleton height={100} radius="sm" />
        <MotionSkeleton height={100} radius="sm" />
      </div>
    </Paper>
  );
}

function shortMessage(text) {
  return String(text || "").trim().replace(/\s+/g, " ").slice(0, 80);
}
