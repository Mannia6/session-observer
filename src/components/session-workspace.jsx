import {
  ActionIcon,
  Badge,
  Button,
  Checkbox,
  Group,
  Paper,
  Progress,
  ScrollArea,
  SegmentedControl,
  Select,
  Stack,
  Tabs,
  Text,
  TextInput,
  Textarea,
  ThemeIcon,
  Title,
  Tooltip,
  Tree,
  useTree,
} from "@mantine/core";
import { useEffect, useMemo, useRef, useState } from "react";
import { ProjectGroups } from "./project-groups";
import { UbuntuCommands } from "./ubuntu-commands";
import { useAnalysisRequest } from "../hooks/use-analysis-request";
import {
  IconArrowRight,
  IconArrowDown,
  IconChevronRight,
  IconChevronDown,
  IconCopy,
  IconEdit,
  IconFileText,
  IconFolder,
  IconFolders,
  IconLayersIntersect,
  IconMessage2,
  IconCoin,
  IconPlayerTrackNext,
  IconStar,
  IconRoute,
  IconSearch,
  IconTerminal2,
  IconTrash,
  IconX,
} from "@tabler/icons-react";
import {
  callTypeLabel,
  clipText,
  formatCompactNumber,
  formatDateTime,
  formatNumber,
  platformLabel,
  platformBadgeColor,
  shortSessionId,
} from "../lib/formatters";
import { buildSessionArtifacts, buildSessionPresentation } from "../lib/activity-models";
import { buildConversationTurns } from "../lib/conversation-models";
import { ConversationEntry } from "./conversation-drawer";
import { SessionAnalysisPanel } from "./analysis/analysis-panels";
import { apiClient } from "../api/client";
import { AnimatedSymbol } from "./animated-symbol";
import { useInterfaceMotion } from "./interface-motion";
import { INFO_HEIGHT_RANGE, LIST_WIDTH_RANGE, ResizeHandle, SessionLayoutControls, useSessionLayout } from "./session-layout";

const SESSION_VIRTUAL_THRESHOLD = 24;
const SESSION_ROW_HEIGHT = 108;
const SESSION_ROW_OVERSCAN = 4;
function formatTokenText(value, hasTokenData = true) {
  return hasTokenData ? `${formatCompactNumber(value)} Tok` : "Tokeny nejsou zaznamenány";
}

function toFiniteNumber(value) {
  const number = Number(value);
  return Number.isFinite(number) ? number : 0;
}

function percentValue(value, total) {
  const denominator = toFiniteNumber(total);
  if (denominator <= 0) return 0;
  return Math.max(0, Math.min(100, (toFiniteNumber(value) / denominator) * 100));
}

function percentLabel(value, total) {
  return `${Math.round(percentValue(value, total))}%`;
}

function formatDurationText(start, end) {
  const startMs = Date.parse(start || "");
  const endMs = Date.parse(end || "");
  if (!Number.isFinite(startMs) || !Number.isFinite(endMs) || endMs <= startMs) return "-";
  const minutes = Math.max(1, Math.round((endMs - startMs) / 60000));
  if (minutes < 60) return `${formatNumber(minutes)} min`;
  if (minutes >= 1440) {
    const days = Math.floor(minutes / 1440);
    const hours = Math.floor((minutes % 1440) / 60);
    return hours ? `${formatNumber(days)} d ${formatNumber(hours)} h` : `${formatNumber(days)} d`;
  }
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  return rest ? `${formatNumber(hours)} h ${formatNumber(rest)} min` : `${formatNumber(hours)} h`;
}

function formatDurationMs(value) {
  const milliseconds = Math.max(0, Number(value) || 0);
  if (milliseconds < 1000) return `${Math.round(milliseconds)} ms`;
  if (milliseconds < 60000) return `${(milliseconds / 1000).toFixed(milliseconds < 10000 ? 1 : 0)} s`;
  const minutes = Math.floor(milliseconds / 60000);
  const seconds = Math.round((milliseconds % 60000) / 1000);
  return seconds ? `${formatNumber(minutes)} min ${seconds} s` : `${formatNumber(minutes)} min`;
}

function sessionMatchesId(session, selectedSessionId) {
  if (!selectedSessionId || !session) return false;
  return session.sessionId === selectedSessionId || (session.sessionIds || []).includes(selectedSessionId);
}

function getSessionTitle(session, selectedSessionId) {
  if (session?.titleSource === "empty") return "Nepojmenovaná relace";
  return session?.displayTitle
    || session?.title
    || session?.sessionTitle
    || session?.fallbackTitle
    || shortSessionId(selectedSessionId)
    || "Není vybrána relace";
}

function sessionTitleSourceLabel(session) {
  if (session?.titleSource === "custom") return "Vlastní název";
  if (session?.titleSource === "codex-app") return "Název Codexu";
  if (session?.titleSource === "current-topic") return "Aktuální téma";
  return "Název relace";
}

function getSessionIds(session) {
  const ids = Array.isArray(session?.sessionIds) && session.sessionIds.length
    ? session.sessionIds
    : [session?.sessionId];
  return [...new Set(ids)].filter(Boolean);
}

function groupedEventText(session) {
  const groupedCount = Number(session?.groupedCount || 0);
  const eventCount = Number(session?.count || 0);
  if (groupedCount > 1) {
    const average = Math.max(1, Math.round(eventCount / groupedCount));
    return `${formatNumber(groupedCount)} původních relací · přibližně ${formatNumber(average)} událostí`;
  }
  return `${formatNumber(eventCount)} událostí`;
}

function formatAgeText(ageMs) {
  const minutes = Math.max(0, Math.round(Number(ageMs || 0) / 60000));
  if (minutes < 1) return "právě teď";
  if (minutes < 60) return `před ${minutes} min`;
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  return rest ? `před ${hours} h ${rest} min` : `před ${hours} h`;
}

function ActiveSessionsPanel({ overview, onOpenSessionDetail }) {
  const sessions = overview?.sessions || [];
  const total = Number(overview?.total || 0);
  const hiddenCount = Math.max(0, total - sessions.length);

  return (
    <Paper radius="md" p="md" className="active-sessions-panel">
      <Group justify="space-between" align="flex-start" gap="md" className="active-sessions-panel__head">
        <Group gap="sm" align="flex-start" wrap="nowrap">
          <div className="active-sessions-panel__copy">
            <Title order={3}>Nedávno zaznamenané hlavní relace</Title>
            <Text className="active-sessions-panel__subline">
              {total ? `Nové události za posledních ${formatNumber(overview?.windowMinutes || 30)} min; podřízení agenti patří k hlavním relacím` : "Aktuálnímu filtru neodpovídají žádné nedávné hlavní relace"}
            </Text>
          </div>
        </Group>
        <div className="active-sessions-panel__summary">
          <strong>{formatNumber(total)}</strong>
          <span>Hlavní relace</span>
        </div>
      </Group>

      {sessions.length ? (
        <div className="active-session-list">
          {sessions.map((session) => (
            <div
              key={session.sessionId}
              className="active-session-row"
            >
              <button
                type="button"
                className="active-session-row__open"
                aria-label={`Zobrazit detail nedávné relace ${session.titleSource === "empty" ? "Nepojmenovaná relace" : session.title}`}
                onClick={() => onOpenSessionDetail?.(session)}
              >
                <span className="active-session-row__pulse" aria-hidden="true" />
                <span className="active-session-row__main">
                  <strong>{clipText(session.titleSource === "empty" ? "Nepojmenovaná relace" : session.title, 56)}</strong>
                  <span>{clipText(session.cwd || "Neznámý adresář", 72)}</span>
                  {session.activeChildCount > 0 ? <span className="active-session-row__children">Nedávná aktivita podřízených agentů: {formatNumber(session.activeChildCount)}</span> : null}
                </span>
                <span className="active-session-row__meta">
                  <Badge radius="xl" size="xs" variant="light" color={platformBadgeColor(session.sourceType)}>
                    {platformLabel(session.sourceType)}
                  </Badge>
                  <span>{formatAgeText(session.ageMs)}</span>
                </span>
                <IconArrowRight size={16} className="active-session-row__arrow" />
              </button>
            </div>
          ))}
        </div>
      ) : null}

      {hiddenCount ? (
        <Text className="active-sessions-panel__more">Další nedávné relace: {formatNumber(hiddenCount)}</Text>
      ) : null}
    </Paper>
  );
}

function DetailRankRows({ rows, total, valueFormatter = formatNumber, emptyLabel = "Žádná data" }) {
  const peak = Math.max(1, ...rows.map((row) => toFiniteNumber(row.value)));
  if (!rows.length) return <Text className="session-detail-empty">{emptyLabel}</Text>;

  return (
    <div className="session-detail-rank">
      {rows.map((row) => (
        <div key={row.key} className="session-detail-rank__row">
          <span>{row.key}</span>
          <em>{percentLabel(row.value, total || peak)}</em>
          <b style={{ width: `${Math.max(7, percentValue(row.value, peak))}%` }} />
          <strong>{valueFormatter(row.value)}</strong>
        </div>
      ))}
    </div>
  );
}

function conversationTurnText(turn) {
  return [
    ...(turn?.userMessages || []).map((entry) => entry.content),
    ...(turn?.assistantMessages || []).map((entry) => entry.content),
    ...(turn?.toolEntries || []).map((entry) => `${entry.toolName} ${entry.content || ""}`),
  ].join(" ").toLocaleLowerCase();
}

function groupTurnEntries(turn) {
  const source = turn?.entries?.length
    ? turn.entries
    : [
        ...(turn?.userMessages || []),
        ...(turn?.assistantMessages || []),
        ...(turn?.toolEntries || []),
        ...(turn?.thinkingEntries || []),
      ];
  const groups = [];
  for (const entry of source) {
    const type = entry.kind === "tool" || entry.kind === "thinking" ? "process" : "messages";
    const previous = groups.at(-1);
    const speaker = previous?.entries[0];
    if (previous?.type === type && (type === "process" || (
      speaker.role === entry.role && speaker.sessionId === entry.sessionId && speaker.agentPrefix === entry.agentPrefix
    ))) {
      previous.entries.push(entry);
      continue;
    }
    groups.push({ type, entries: [entry] });
  }
  return groups;
}

function SessionChatProcess({ entries, query }) {
  const [opened, setOpened] = useState(false);
  const toolEntries = entries.filter((entry) => entry.kind === "tool");
  const thinkingEntries = entries.filter((entry) => entry.kind === "thinking");
  const errors = toolEntries.filter((entry) => entry.isError).length;
  const toolNames = [...new Set(toolEntries.map((entry) => entry.toolName).filter(Boolean))];
  const label = [
    toolEntries.length ? `${formatNumber(toolEntries.length)} aktivit nástrojů` : "",
    thinkingEntries.length ? `${formatNumber(thinkingEntries.length)} záznamů uvažování` : "",
  ].filter(Boolean).join(" · ");

  useEffect(() => {
    const normalizedQuery = String(query || "").trim().toLocaleLowerCase();
    if (!normalizedQuery) return;
    const processText = entries.map((entry) => `${entry.toolName || ""} ${entry.content || ""} ${JSON.stringify(entry.display || {})}`)
      .join(" ")
      .toLocaleLowerCase();
    if (processText.includes(normalizedQuery)) setOpened(true);
  }, [entries, query]);

  return (
    <details className={`session-chat-process${errors ? " is-error" : ""}`} open={opened}>
      <summary onClick={(event) => {
        event.preventDefault();
        setOpened((current) => !current);
      }}>
        <span><IconTerminal2 size={14} />Průběh</span>
        <em>{label}{toolNames.length ? ` · ${toolNames.slice(0, 3).join(" / ")}` : ""}{errors ? ` · ${formatNumber(errors)} chyb` : ""}</em>
        <IconChevronRight size={14} aria-hidden="true" />
      </summary>
      {opened ? (
        <div className="session-chat-process__entries">
          {entries.map((entry) => (
            <ConversationEntry key={entry.id} entry={entry} highlightQuery={query} />
          ))}
        </div>
      ) : null}
    </details>
  );
}

function SessionChatTurn({ turn, defaultOpen, query, focus }) {
  const [opened, setOpened] = useState(defaultOpen);
  const prompt = turn.userMessages?.[0]?.content || turn.assistantMessages?.[0]?.content || "Souhrn konverzace není dostupný";
  const groups = groupTurnEntries(turn);

  useEffect(() => {
    if (String(query || "").trim() || focus) setOpened(true);
  }, [query, focus]);
  return (
    <section data-search-target={focus || undefined} className={`session-chat-turn${opened ? " is-open" : ""}`} aria-label={`Kolo konverzace ${turn.index}`}>
      <button className="session-chat-turn__toggle" type="button" onClick={() => setOpened((current) => !current)} aria-expanded={opened}>
        <span className="session-chat-turn__number">{String(turn.index).padStart(2, "0")}</span>
        <span className="session-chat-turn__summary">
          <strong>{clipText(prompt, 92)}</strong>
          <em>{formatDateTime(turn.startedAt)}{turn.toolSummary?.total ? ` · ${formatNumber(turn.toolSummary.total)} kroků` : ""}</em>
        </span>
        <IconChevronRight size={16} aria-hidden="true" />
      </button>
      {opened ? (
        <div className="session-chat-turn__body">
          {groups.map(({ type, entries }) => type === "messages" ? (
            <div className="session-chat-messages" key={entries[0].id}>
              {entries.map((entry, index) => (
                <ConversationEntry key={entry.id} entry={entry} highlightQuery={query} compact continued={index > 0} />
              ))}
            </div>
          ) : (
            <SessionChatProcess key={entries[0].id} entries={entries} query={query} />
          ))}
        </div>
      ) : null}
    </section>
  );
}

const OUTCOME_OPTIONS = [
  { value: "unreviewed", label: "Nehodnoceno" },
  { value: "success", label: "Dokončeno" },
  { value: "partial", label: "Částečně dokončeno" },
  { value: "failed", label: "Nedokončeno" },
];

function SessionReplay({ payload, loading, error, onOpenEvent, focusCallId }) {
  const replay = payload?.replay;
  const slowest = new Set(replay?.slowestStepIds || []);
  const focusRef = useRef(null);
  const focused = focusCallId && replay?.steps?.find((step) => step.kind === "tool-call" && step.callId === focusCallId);
  const focusedId = focused?.id;
  useEffect(() => {
    if (!focusedId) return undefined;
    const frame = window.requestAnimationFrame(() => focusRef.current?.scrollIntoView?.({ block: "center" }));
    return () => window.cancelAnimationFrame(frame);
  }, [focusedId]);
  if (loading && !replay) return <Text className="session-detail-empty">Příprava přehrání průběhu...</Text>;
  if (error) return <Text className="session-detail-empty is-error">{error}</Text>;
  if (!replay?.steps?.length) return <Text className="session-detail-empty">V načtených záznamech nejsou kroky k přehrání.</Text>;

  return (
    <div className="session-replay">
      <div className="session-replay__summary">
        <div><span>Doba průběhu</span><strong>{formatDurationMs(replay.durationMs)}</strong></div>
        <div><span>Kroky nástrojů</span><strong>{formatNumber(replay.toolSteps)}</strong></div>
        <div><span>Neúspěšné kroky</span><strong className={replay.errors ? "is-error" : ""}>{formatNumber(replay.errors)}</strong></div>
        <div><span>Rozsah přehrání</span><strong>{formatNumber(replay.total)} záznamů</strong></div>
      </div>
      <div className="session-replay__timeline">
        {focusCallId && !focused && !loading && <Text className="session-detail-empty">Původní volání není dostupné; zobrazuje se nedávný průběh.</Text>}
        {replay.steps.map((step, index) => (
          <button
            key={step.id}
            type="button"
            ref={step.id === focusedId ? focusRef : undefined}
            aria-current={step.id === focusedId ? "true" : undefined}
            className={`session-replay-step is-${step.kind}${step.status === "error" ? " is-error" : ""}${slowest.has(step.id) ? " is-slow" : ""}${step.id === focusedId ? " is-focused" : ""}`}
            onClick={() => step.eventId && onOpenEvent?.({ eventId: step.eventId, contentTruncated: true })}
            disabled={!step.eventId}
          >
            <span className="session-replay-step__rail"><i />{index < replay.steps.length - 1 ? <b /> : null}</span>
            <span className="session-replay-step__time">{formatDateTime(step.time)}</span>
            <span className="session-replay-step__body">
              <strong>{step.toolName || (step.kind === "tool-call" && step.title === "工具调用" ? "Volání nástroje" : step.kind === "tool-result" && step.title === "工具结果" ? "Výsledek nástroje" : callTypeLabel(step.title))}</strong>
              <em>{clipText(step.preview || "Shrnutí obsahu není dostupné", 150)}</em>
            </span>
            <span className="session-replay-step__metrics">
              {step.tokenTotal ? <b>{formatCompactNumber(step.tokenTotal)} Tok</b> : null}
              {step.gapMs ? <small>{slowest.has(step.id) ? "Čekání " : "+"}{formatDurationMs(step.gapMs)}</small> : null}
            </span>
          </button>
        ))}
      </div>
    </div>
  );
}

function SessionAnnotationEditor({ sessionId, annotation, onSaved }) {
  const [draft, setDraft] = useState(annotation || { outcome: "unreviewed", favorite: false, tags: [], note: "" });
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState("");

  useEffect(() => {
    setDraft(annotation || { outcome: "unreviewed", favorite: false, tags: [], note: "" });
  }, [annotation, sessionId]);

  async function save() {
    setSaving(true);
    setSaveError("");
    try {
      const payload = await apiClient.saveSessionAnnotation(sessionId, draft);
      setDraft(payload.annotation);
      onSaved?.(payload.annotation);
    } catch (error) {
      setSaveError(String(error.message || error));
    } finally {
      setSaving(false);
    }
  }

  return (
    <section className="session-review-editor">
      <div className="session-detail-section-head">
        <Text>Místní hodnocení</Text>
        <span>Ukládají se pouze štítky a poznámky, nikoli obsah konverzace</span>
      </div>
      <div className="session-review-editor__controls">
        <Select
          label="Stav dokončení"
          data={OUTCOME_OPTIONS}
          value={draft.outcome || "unreviewed"}
          onChange={(value) => setDraft((current) => ({ ...current, outcome: value || "unreviewed" }))}
          size="xs"
        />
        <TextInput
          label="Štítky"
          placeholder="frontend, výkon, ladění"
          value={(draft.tags || []).join(", ")}
          onChange={(event) => setDraft((current) => ({
            ...current,
            tags: event.currentTarget.value.split(/[,，]/).map((tag) => tag.trim()).filter(Boolean),
          }))}
          size="xs"
        />
        <Checkbox
          label="Označit relaci záložkou"
          checked={Boolean(draft.favorite)}
          onChange={(event) => setDraft((current) => ({ ...current, favorite: event.currentTarget.checked }))}
        />
      </div>
      <Textarea
        label="Poznámky k vyhodnocení"
        placeholder="Zaznamenejte výsledek, příčinu problému nebo další kroky"
        value={draft.note || ""}
        onChange={(event) => setDraft((current) => ({ ...current, note: event.currentTarget.value }))}
        rows={3}
      />
      <div className="session-review-editor__actions">
        <Button size="xs" color="teal" loading={saving} onClick={save}>Uložit hodnocení</Button>
        {saveError ? <span className="is-error">{saveError}</span> : annotation?.updatedAt ? <span>Naposledy uloženo {formatDateTime(annotation.updatedAt)}</span> : <span>Zatím nehodnoceno</span>}
      </div>
    </section>
  );
}

function SessionComparisonPanel({ payload, loading, onClose }) {
  const rows = [
    ["Token", "tokens", (value) => formatTokenText(value, true)],
    ["Odhadované náklady", "cost", (value) => `$${toFiniteNumber(value).toFixed(2)}`],
    ["Doba trvání", "durationMs", formatDurationMs],
    ["Události", "events", formatNumber],
    ["Volání nástrojů", "toolCalls", formatNumber],
    ["Chyby nástrojů", "toolErrors", formatNumber],
    ["Upravené soubory", "editedFiles", formatNumber],
    ["Komprimace kontextu", "compactions", formatNumber],
  ];
  if (loading) return <Paper className="session-detail-panel session-detail-panel--empty" p="lg"><Text>Porovnávání relací...</Text></Paper>;
  if (!payload) return null;
  return (
    <Paper className="session-detail-panel session-comparison" radius="md" p="md">
      <div className="session-comparison__head">
        <div><Text className="eyebrow">Porovnání relací</Text><Title order={3}>Rozdíly ve výkonu a výsledcích</Title></div>
        <ActionIcon variant="subtle" color="gray" onClick={onClose} aria-label="Zavřít porovnání relací"><IconX size={16} /></ActionIcon>
      </div>
      <div className="session-comparison__identity">
        {[payload.left, payload.right].map((item, index) => (
          <div key={item.sessionId}>
            <span>{index ? "Porovnání" : "Základ"}</span>
            <strong>{clipText(item.displayTitle || item.sessionTitle || item.sessionId, 52)}</strong>
            <em>{shortSessionId(item.sessionId)} · {platformLabel(item.sourceType)}</em>
          </div>
        ))}
      </div>
      <div className="session-comparison__table">
        <div className="session-comparison__row is-head"><span>Ukazatel</span><span>Základ</span><span>Porovnání</span><span>Rozdíl</span></div>
        {rows.map(([label, key, formatter]) => {
          const left = payload.comparison.left[key];
          const right = payload.comparison.right[key];
          const delta = payload.comparison.delta[key];
          const deltaLabel = delta === 0
            ? "0"
            : `${delta > 0 ? "+" : "-"}${formatter(Math.abs(delta))}`;
          return (
            <div className="session-comparison__row" key={key}>
              <span>{label}</span><strong>{formatter(left)}</strong><strong>{formatter(right)}</strong>
              <b className={delta > 0 ? "is-up" : delta < 0 ? "is-down" : ""}>{deltaLabel}</b>
            </div>
          );
        })}
      </div>
      <Text className="session-comparison__hint">Rozdíl je porovnávaná hodnota minus základ; nižší náklady, čas a počet chyb jsou obvykle příznivější.</Text>
    </Paper>
  );
}

function SessionDetailPanel({
  layout,
  relations,
  historyDay,
  session,
  selectedSessionId,
  replayCallId,
  events,
  loading,
  page,
  onFocusStreamSession,
  onClearSessionFocus,
  onLoadMore,
  onCopySessionId,
  onOpenEvent,
  onAnnotationSaved,
  onOpenSessionDetail,
  dialogueFocus,
  onReturnToSearch,
  onExitDialogueFocus,
}) {
  const [detailTab, setDetailTab] = useState(replayCallId ? "replay" : "conversation");
  const [conversationQuery, setConversationQuery] = useState("");
  const [conversationLimit, setConversationLimit] = useState(8);
  const [chatAwayFromLatest, setChatAwayFromLatest] = useState(false);
  const motionEnabled = useInterfaceMotion();
  const { data: replayPayload, loading: replayLoading, error: replayError } = useAnalysisRequest(
    (options) => apiClient.fetchSessionReplay(selectedSessionId, 500, options, replayCallId), JSON.stringify([selectedSessionId, replayCallId]),
    `${session?.latest || ""}:${session?.count || 0}`, detailTab === "replay" && Boolean(selectedSessionId),
  );
  const [annotation, setAnnotation] = useState(session?.annotation || null);
  const chatScrollRef = useRef(null);
  const chatSessionRef = useRef("");
  const latestConversationTimeRef = useRef("");
  const presentation = useMemo(() => buildSessionPresentation(session, events, page), [events, page, session]);
  const artifacts = useMemo(() => buildSessionArtifacts(session, events), [events, session]);
  const turns = useMemo(() => buildConversationTurns(events), [events]);
  const normalizedQuery = conversationQuery.trim().toLocaleLowerCase();
  const matchingTurns = useMemo(
    () => normalizedQuery ? turns.filter((turn) => conversationTurnText(turn).includes(normalizedQuery)) : turns,
    [normalizedQuery, turns],
  );
  const visibleTurns = dialogueFocus ? matchingTurns : matchingTurns.slice(-conversationLimit);
  const loadedPrompts = matchingTurns.reduce((sum, turn) => sum + turn.userMessages.length, 0);
  const latestConversationTime = turns.at(-1)?.endedAt || turns.at(-1)?.startedAt || "";

  function scrollChatToLatest(behavior = motionEnabled ? "smooth" : "auto") {
    const viewport = chatScrollRef.current;
    if (!viewport) return;
    if (typeof viewport.scrollTo === "function") {
      viewport.scrollTo({ top: viewport.scrollHeight, behavior });
    } else {
      viewport.scrollTop = viewport.scrollHeight;
    }
    setChatAwayFromLatest(false);
  }

  useEffect(() => {
    setDetailTab(replayCallId ? "replay" : "conversation");
    setConversationQuery("");
    setConversationLimit(8);
    setChatAwayFromLatest(false);
    setAnnotation(session?.annotation || null);
  }, [selectedSessionId, replayCallId]);

  useEffect(() => {
    if (detailTab !== "conversation" || dialogueFocus) return undefined;
    const sessionChanged = chatSessionRef.current !== selectedSessionId;
    const previousLatestTime = latestConversationTimeRef.current;
    const latestChanged = previousLatestTime !== latestConversationTime;
    const initialConversationLoad = !previousLatestTime && Boolean(latestConversationTime);
    const viewport = chatScrollRef.current;
    const wasNearLatest = !viewport || viewport.scrollHeight - viewport.scrollTop - viewport.clientHeight < 120;
    chatSessionRef.current = selectedSessionId;
    latestConversationTimeRef.current = latestConversationTime;
    if (!sessionChanged && (!latestChanged || (!wasNearLatest && !initialConversationLoad))) return undefined;
    const frame = window.requestAnimationFrame(() => scrollChatToLatest("auto"));
    return () => window.cancelAnimationFrame(frame);
  }, [detailTab, latestConversationTime, selectedSessionId, dialogueFocus]);

  useEffect(() => {
    if (!dialogueFocus || loading || detailTab !== "conversation") return undefined;
    const viewport = chatScrollRef.current;
    if (!viewport) return undefined;
    const scrollTo = (target) => {
      const stickyHeight = viewport.querySelector("[data-search-target] .session-chat-turn__toggle")?.offsetHeight || 48;
      if (target) viewport.scrollTop += target.getBoundingClientRect().top - viewport.getBoundingClientRect().top - stickyHeight - 32;
    };
    const observer = new MutationObserver(() => {
      const hit = viewport.querySelector("[data-search-target] mark");
      if (hit) { scrollTo(hit); observer.disconnect(); }
    });
    observer.observe(viewport, { childList: true, subtree: true });
    const frame = window.requestAnimationFrame(() => {
      scrollTo(viewport.querySelector("[data-search-target] [data-dialogue-event-id]:has(mark)") || viewport.querySelector("[data-search-target] .conv-row--agent"));
    });
    return () => { observer.disconnect(); window.cancelAnimationFrame(frame); };
  }, [dialogueFocus, loading, detailTab]);

  if (!selectedSessionId) {
    return (
      <Paper className="session-detail-panel session-detail-panel--empty" radius="md" p="lg" data-session-detail-panel>
        <AnimatedSymbol name="messageCircle" size={40} play />
        <div>
          <Text className="eyebrow">Pracovní plocha relací</Text>
          <Title order={3}>Vyberte relaci pro zobrazení úplného kontextu</Title>
          <Text className="session-detail-empty__copy">Konverzace, průběh, využití a změny souborů jsou v jednom detailním panelu.</Text>
        </div>
      </Paper>
    );
  }

  const title = getSessionTitle(session, selectedSessionId);
  const chatStart = historyDay ? events?.[0]?.time : presentation.first;
  const chatEnd = historyDay ? events?.at(-1)?.time : presentation.latest;
  const tokenTotal = presentation.tokens.total || toFiniteNumber(session?.totalTokens || session?.tokens);
  const loadedLabel = dialogueFocus
    ? `Načteno kolem nalezeného místa ${formatNumber(presentation.loadedEventCount)} záznamů konverzace`
    : `Načteno ${formatNumber(presentation.loadedEventCount)} původních událostí${page?.hasMore ? " · lze načíst starší záznamy" : ""}`;
  const interactionTotal = presentation.userEvents + presentation.agentEvents;
  const tokenRows = [
    ["Vstup", presentation.tokens.input],
    ["Načtení z cache", presentation.tokens.cacheReadInput],
    ["Zápis do cache", presentation.tokens.cacheCreationInput],
    ["Výstup", presentation.tokens.output],
    ["Výstup uvažování", presentation.tokens.reasoningOutput],
  ];
  const tokenDenominator = Math.max(tokenTotal, ...tokenRows.map(([, value]) => toFiniteNumber(value)), 1);

  return (
    <Paper className="session-detail-panel session-detail-workbench" radius="md" p="md" data-session-detail-panel>
      <div className="session-detail-head">
        <div className="session-detail-head__copy">
          <Title
            order={3}
            className="session-detail-title"
            title={`${sessionTitleSourceLabel(session)}: ${title}${session?.sessionTitle && session.sessionTitle !== title ? ` · Původní název: ${session.sessionTitle}` : ""}`}
          >
            {clipText(title, 92)}
          </Title>
          <Text className="session-detail-subline">
            {platformLabel(session?.sourceType)} · {shortSessionId(selectedSessionId)} · {loadedLabel}
          </Text>
        </div>
        <Group gap={4} wrap="nowrap" className="session-detail-actions">
          <Tooltip label="Kopírovat ID relace" withArrow>
            <ActionIcon variant="subtle" radius="sm" color="gray" onClick={() => onCopySessionId?.(selectedSessionId)} aria-label="Kopírovat ID aktuální relace">
              <IconCopy size={16} />
            </ActionIcon>
          </Tooltip>
          <Tooltip label="Zaměřit v událostech" withArrow>
            <ActionIcon variant="subtle" radius="sm" color="teal" onClick={() => onFocusStreamSession?.(session || { sessionId: selectedSessionId })} aria-label="Zaměřit aktuální relaci v událostech">
              <IconRoute size={16} />
            </ActionIcon>
          </Tooltip>
          <Tooltip label="Zavřít detail" withArrow>
            <ActionIcon variant="subtle" radius="sm" color="gray" onClick={onClearSessionFocus} aria-label="Zrušit zaměření aktuální relace">
              <IconX size={16} />
            </ActionIcon>
          </Tooltip>
        </Group>
      </div>

      <div className="session-detail-info" style={layout.infoHeight ? { height: layout.infoHeight } : undefined} hidden={layout.infoCollapsed || layout.maximized}>
      <UbuntuCommands session={session} sessionId={selectedSessionId} />

      {session?.isSubagent || relations?.parent || relations?.children?.length ? (
        <div className="session-relations" aria-label="Související relace agentů">
          {session?.isSubagent || relations?.parent ? (
            <Group gap="xs">
              <Badge variant="light" color="gray" size="sm">Podřízený agent</Badge>
              {relations?.parent ? (
                <Button size="compact-xs" variant="subtle" onClick={() => onOpenSessionDetail?.(relations.parent)}>
                  Zpět na nadřazenou relaci · {clipText(relations.parent.title || relations.parent.sessionTitle || shortSessionId(relations.parent.sessionId), 36)}
                </Button>
              ) : <Text size="xs" c="dimmed">Nadřazená relace není dostupná</Text>}
            </Group>
          ) : null}
          {relations?.children?.length ? (
            <details key={selectedSessionId}>
              <summary>Podřízení agenti ({relations.children.length})</summary>
              <div className="session-relations__list">
                {relations.children.map((child) => (
                  <button type="button" key={child.sessionId} onClick={() => onOpenSessionDetail?.(child)}>
                    <span title={child.title}>{child.title === "未命名会话" ? child.agentId || shortSessionId(child.sessionId) : child.title}</span>
                    <small>{child.depth > 1 ? `úroveň ${child.depth} · ` : ""}{formatTokenText(child.totalTokens, child.hasTokenData)}</small>
                    <IconArrowRight size={14} />
                  </button>
                ))}
              </div>
            </details>
          ) : null}
        </div>
      ) : null}

      <details className="product-session-context">
        <summary className="session-detail-context__facts" aria-label="Přehled relace">
          <div><span>Začátek</span><strong>{presentation.first ? formatDateTime(presentation.first) : "-"}</strong></div>
          <div><span>Trvání</span><strong>{formatDurationText(presentation.first, presentation.latest)}</strong></div>
          <div><span>{historyDay ? "Celkem konverzací" : "Konverzace"}</span><strong>{formatNumber(interactionTotal)}</strong></div>
          <div><span>{historyDay ? "Celkem tokenů" : "Token"}</span><strong>{formatTokenText(tokenTotal, Boolean(tokenTotal || session?.hasTokenData))}</strong></div>
          <IconChevronDown size={14} aria-hidden="true" />
        </summary>
        <div className="session-detail-context__topic">
          <span>Cíl relace</span>
          <p title={session?.currentTopic || artifacts.goal || ""}>
            {session?.currentTopic || artifacts.goal || "Jasný cíl nebyl nalezen"}
          </p>
        </div>
      </details>

      </div>
      {!layout.infoCollapsed && !layout.maximized ? (
        <ResizeHandle axis="y" range={INFO_HEIGHT_RANGE} onResize={(infoHeight) => layout.update({ infoHeight })} label="Změnit výšku informací o relaci" className="session-info-handle" />
      ) : null}

      <Tabs value={detailTab} onChange={setDetailTab} className="session-detail-tabs" keepMounted={false}>
        <Tabs.List>
          <Tabs.Tab value="conversation" leftSection={<IconMessage2 size={14} />}>Konverzace</Tabs.Tab>
          <Tabs.Tab value="replay" leftSection={<IconPlayerTrackNext size={14} />}>Přehrání</Tabs.Tab>
          <Tabs.Tab value="usage" leftSection={<IconCoin size={14} />}>Využití</Tabs.Tab>
          <Tabs.Tab value="artifacts" leftSection={<IconStar size={14} />}>Výsledky</Tabs.Tab>
        </Tabs.List>

        <Tabs.Panel value="conversation" className="session-detail-tab-panel session-detail-tab-panel--chat">
          {dialogueFocus ? <Group gap="xs" p="xs" className="search-context-toolbar">
            <Text size="xs">Konverzace kolem nalezeného místa · {dialogueFocus.query}</Text>
            <Button size="compact-xs" variant="light" onClick={onReturnToSearch}>Zpět na výsledky hledání</Button>
            <Button size="compact-xs" variant="subtle" onClick={onExitDialogueFocus}>Zobrazit nejnovější konverzaci</Button>
          </Group> : null}
          <div className="session-detail-tab-toolbar">
            <TextInput
              leftSection={<IconSearch size={14} />}
              placeholder="Hledat v načtené konverzaci"
              value={conversationQuery}
              onChange={(event) => setConversationQuery(event.currentTarget.value)}
              size="xs"
              aria-label="Hledat v načtené konverzaci"
            />
            <span>{normalizedQuery ? "Shody" : "Načteno"} {formatNumber(matchingTurns.length)} kol · {formatNumber(loadedPrompts)} dotazů</span>
          </div>
          <div
            ref={chatScrollRef}
            className="session-chat-scroll"
            role="log"
            aria-label="Historie konverzace relace"
            onScroll={(event) => {
              const viewport = event.currentTarget;
              setChatAwayFromLatest(viewport.scrollHeight - viewport.scrollTop - viewport.clientHeight > 180);
            }}
          >
            <div className="session-chat-reader">
              <div className="session-chat-boundary">
                {dialogueFocus ? <span>Konverzace před nalezeným místem</span> : conversationLimit < matchingTurns.length ? (
                  <Button variant="subtle" size="xs" color="gray" onClick={() => setConversationLimit((current) => current + 8)}>
                    Zobrazit starších {formatNumber(Math.min(8, matchingTurns.length - conversationLimit))} kol
                  </Button>
                ) : page?.hasMore ? (
                  <Button variant="subtle" size="xs" color="gray" loading={loading} onClick={onLoadMore}>
                    Načíst starší záznamy ze souboru
                  </Button>
                ) : chatStart ? <span>{historyDay ? "První záznam dne" : "Začátek relace"} · {formatDateTime(chatStart)}</span> : null}
              </div>
              {visibleTurns.map((turn, index) => (
                <SessionChatTurn
                  key={turn.id}
                  turn={turn}
                  defaultOpen={index >= visibleTurns.length - 3}
                  query={conversationQuery || dialogueFocus?.query || ""}
                  focus={Boolean(dialogueFocus && turn.entries.some((entry) => entry.eventId === dialogueFocus.eventId))}
                />
              ))}
              {!loading && !visibleTurns.length ? <Text className="session-detail-empty">V načteném rozsahu nejsou konverzace k zobrazení.</Text> : null}
              {loading && !visibleTurns.length ? <Text className="session-detail-empty">Načítání poslední konverzace...</Text> : null}
              {visibleTurns.length ? <div className="session-chat-latest-marker">{dialogueFocus ? "Konec okolní konverzace" : historyDay ? "Poslední záznam dne" : "Poslední aktivita"} · {formatDateTime(chatEnd)}</div> : null}
            </div>
          </div>
          {chatAwayFromLatest && !dialogueFocus ? (
            <Button
              className="session-chat-jump-latest"
              variant="default"
              size="xs"
              leftSection={<IconArrowDown size={14} />}
              onClick={() => scrollChatToLatest()}
            >
              Zpět na nejnovější
            </Button>
          ) : null}
        </Tabs.Panel>

        <Tabs.Panel value="replay" className="session-detail-tab-panel">
          <SessionReplay payload={replayPayload} loading={replayLoading} error={replayError} onOpenEvent={onOpenEvent} focusCallId={replayCallId} />
        </Tabs.Panel>

        <Tabs.Panel value="usage" className="session-detail-tab-panel">
          <SessionAnalysisPanel sessionId={selectedSessionId} revision={session?.latest} view="usage" onOpenEvent={onOpenEvent} />
          <section className="session-detail-token">
            <div className="session-detail-section-head">
              <Text>Složení tokenů celé relace</Text>
              <span>{formatTokenText(tokenTotal, Boolean(tokenTotal))}</span>
            </div>
            <div className="session-detail-token__bars">
              {tokenRows.map(([label, value]) => (
                <div key={label}>
                  <span>{label}</span>
                  <Progress value={percentValue(value, tokenDenominator)} color="teal" size="xs" radius="xs" />
                  <strong>{formatCompactNumber(value)}</strong>
                </div>
              ))}
            </div>
          </section>
          <div className="session-detail-grid">
            <section>
              <div className="session-detail-section-head"><Text>Model</Text><span>{formatNumber(presentation.modelRows.length)} položek</span></div>
              <DetailRankRows rows={presentation.modelRows} total={presentation.modelRows.reduce((sum, row) => sum + row.value, 0)} />
            </section>
            <section>
              <div className="session-detail-section-head"><Text>Změny modelu</Text><span>{formatNumber(artifacts.modelTimeline.length)} záznamů</span></div>
              <div className="session-model-timeline">
                {artifacts.modelTimeline.map((item, index) => (
                  <div key={`${item.model}-${item.time}-${index}`}><strong>{item.model}</strong><span>{formatDateTime(item.time)}</span></div>
                ))}
                {!artifacts.modelTimeline.length ? <Text className="session-detail-empty">Žádné zaznamenané změny modelu</Text> : null}
              </div>
            </section>
          </div>
        </Tabs.Panel>

        <Tabs.Panel value="artifacts" className="session-detail-tab-panel">
          <SessionAnalysisPanel sessionId={selectedSessionId} revision={session?.latest} view="artifacts" onOpenSession={onOpenSessionDetail} />
          <SessionAnnotationEditor
            sessionId={selectedSessionId}
            annotation={annotation}
            onSaved={(nextAnnotation) => {
              setAnnotation(nextAnnotation);
              onAnnotationSaved?.(nextAnnotation);
            }}
          />
          <div className="session-detail-health-strip">
            <div><span>Chyby nástrojů</span><strong>{formatNumber(artifacts.toolErrors)}</strong></div>
            <div><span>Komprimace kontextu</span><strong>{formatNumber(artifacts.compactions)}</strong></div>
            <div><span>Změny souborů</span><strong>{formatNumber(artifacts.editedFiles.length)}</strong></div>
            <div><span>Druhy nástrojů</span><strong>{formatNumber(artifacts.tools.length)}</strong></div>
          </div>
          <div className="session-detail-grid">
            <section>
              <div className="session-detail-section-head"><Text>Volání nástrojů</Text><span>{formatNumber(artifacts.tools.length)} druhů</span></div>
              <DetailRankRows
                rows={artifacts.tools.map((row) => ({ key: row.key, value: row.calls }))}
                total={artifacts.tools.reduce((sum, row) => sum + toFiniteNumber(row.calls), 0)}
                emptyLabel="Žádná volání nástrojů"
              />
            </section>
            <section>
              <div className="session-detail-section-head"><Text>Upravené soubory</Text><span>{formatNumber(artifacts.editedFiles.length)} položek</span></div>
              <div className="session-artifact-list">
                {artifacts.editedFiles.map((file) => <code key={file} title={file}>{file}</code>)}
                {!artifacts.editedFiles.length ? <Text className="session-detail-empty">Žádný souhrn změn souborů</Text> : null}
              </div>
            </section>
          </div>
          {artifacts.commands.length ? (
            <section className="session-command-list">
              <div className="session-detail-section-head"><Text>Poslední příkazy</Text><span>{formatNumber(artifacts.commands.length)} záznamů</span></div>
              {artifacts.commands.map((command, index) => <code key={`${command}-${index}`}>{command}</code>)}
            </section>
          ) : null}
        </Tabs.Panel>

      </Tabs>
    </Paper>
  );
}

function cx(...classes) {
  return classes.filter(Boolean).join(" ");
}

function basename(path) {
  const text = String(path || "").trim().replace(/\/+$/, "");
  if (!text) return "";
  const segments = text.split("/").filter(Boolean);
  return segments[segments.length - 1] || text;
}

function normalizeWorkspaceTreeNode(node, depth = 1, rootPath = "", unassigned = false) {
  const children = (node.children || []).map((child) => normalizeWorkspaceTreeNode(child, depth + 1, rootPath, unassigned));
  const workspace = node.workspace || (!children.length && node.cwd ? node : null);
  const path = workspace?.cwd || node.path || node.cwd || node.label || "";
  const rawLabel = node.label && !String(node.label).includes("/") ? node.label : basename(path) || node.label || "Pracovní adresář";
  const label = rawLabel === "当前目录" && node.path === rootPath ? "Aktuální adresář"
    : rawLabel === "未分类" && unassigned ? "Nezařazeno" : rawLabel;
  const value = String(node.key || path || label);

  return {
    label,
    value,
    children,
    nodeProps: {
      label,
      path,
      unassignedPlaceholder: rawLabel === "未分类" && unassigned,
      workspace,
      sessions: Number(node.sessions || workspace?.sessions || 0),
      tokens: Number(node.tokens || workspace?.tokens || 0),
      hasTokenData: Boolean(node.hasTokenData ?? workspace?.hasTokenData ?? node.tokens),
      depth,
    },
  };
}

function buildWorkspaceTreeData(workspaceTree, workspaceIndex, unassigned) {
  const sourceNodes = (workspaceTree?.children || []).length
    ? workspaceTree.children
    : (workspaceIndex || []).map((item) => ({
      key: item.key || item.cwd,
      label: item.cwd,
      path: item.cwd,
      sessions: item.sessions,
      tokens: item.tokens,
      hasTokenData: item.hasTokenData,
      workspace: item,
      children: [],
    }));

  return sourceNodes.map((node) => normalizeWorkspaceTreeNode(node, 1, workspaceTree?.path, unassigned));
}

function getInitialWorkspaceExpandedState(nodes, maxLevel = 2) {
  const state = {};

  function visit(items, level = 1) {
    items.forEach((item) => {
      if ((item.children || []).length) {
        state[item.value] = level <= maxLevel;
        visit(item.children, level + 1);
      }
    });
  }

  visit(nodes);
  return state;
}

function WorkspaceTreeView({ data, onFocusWorkspace }) {
  const treeController = useTree({
    initialExpandedState: getInitialWorkspaceExpandedState(data),
  });

  const renderNode = ({ node, level, expanded, hasChildren, selected, elementProps, tree }) => {
    const meta = node.nodeProps || {};
    const hasWorkspace = Boolean(meta.workspace);
    const isLeaf = hasWorkspace && !hasChildren;
    const isBranch = hasChildren;
    const Icon = hasChildren ? IconFolders : IconFolder;
    const fullPath = meta.unassignedPlaceholder ? "Nezařazeno" : meta.path || String(node.label || "");
    const handleClick = (event) => {
      elementProps.onClick?.(event);
      const clickedTwisty = event.target?.closest?.(".workspace-tree-item__twisty");

      if (hasChildren && (!hasWorkspace || clickedTwisty)) {
        tree.toggleExpanded(node.value);
        return;
      }

      if (hasWorkspace) {
        tree.select(node.value);
        onFocusWorkspace?.(meta.workspace.cwd);
      }
    };

    return (
      <button
        {...elementProps}
        type="button"
        title={fullPath}
        aria-label={hasWorkspace ? `Přejít na pracovní adresář ${fullPath}` : `${expanded ? "Sbalit" : "Rozbalit"} pracovní adresář ${fullPath}`}
        aria-expanded={hasChildren ? expanded : undefined}
        className={cx(
          elementProps.className,
          "workspace-tree-item",
          isBranch && "workspace-tree-item--branch",
          hasWorkspace && "workspace-tree-item--workspace",
          isLeaf && "workspace-tree-item--leaf",
          expanded && "workspace-tree-item--expanded",
          selected && "workspace-tree-item--selected",
        )}
        style={{ ...elementProps.style, "--workspace-tree-level": level - 1 }}
        onClick={handleClick}
      >
        <span className="workspace-tree-item__twisty" aria-hidden="true">
          {hasChildren ? <IconChevronRight size={14} /> : <IconArrowRight size={14} />}
        </span>
        <ThemeIcon
          radius="md"
          size={hasWorkspace ? 30 : 28}
          variant={hasWorkspace ? "light" : "subtle"}
          color={hasWorkspace ? "blue" : "gray"}
          className="workspace-tree-item__icon"
        >
          <Icon size={15} stroke={1.9} />
        </ThemeIcon>
        <span className="workspace-tree-item__copy">
          <strong>{meta.label || node.label}</strong>
          <span>{formatNumber(meta.sessions)} relací · {formatTokenText(meta.tokens, meta.hasTokenData)}</span>
        </span>
        {hasWorkspace ? (
          <Badge radius="xl" variant="filled" color="blue" className="workspace-tree-item__count">
            {formatNumber(meta.sessions)}
          </Badge>
        ) : null}
      </button>
    );
  };

  return (
    <Tree
      data={data}
      tree={treeController}
      renderNode={renderNode}
      expandOnClick={false}
      selectOnClick={false}
      levelOffset="md"
      className="workspace-tree"
      classNames={{
        node: "workspace-tree__node",
        subtree: "workspace-tree__subtree",
        label: "workspace-tree__label",
      }}
    />
  );
}

function SessionRow({
  canMutate,
  session,
  selectedSet,
  selectedSessionId,
  onToggleSelect,
  onOpenSessionDetail,
  onRename,
  onDelete,
  onCopySessionId,
}) {
  const sessionIds = getSessionIds(session);
  const selectedCount = sessionIds.filter((id) => selectedSet.has(id)).length;
  const checked = sessionIds.length > 0 && selectedCount === sessionIds.length;
  const indeterminate = selectedCount > 0 && selectedCount < sessionIds.length;
  const active = sessionMatchesId(session, selectedSessionId);

  return (
    <div className={`session-card session-row${active ? " is-active" : ""}`}>
      <div className="session-row__select">
        <Checkbox
          checked={checked}
          indeterminate={indeterminate}
          onChange={() => onToggleSelect(sessionIds)}
          aria-label={`Vybrat ${session.titleSource === "empty" ? "Nepojmenovaná relace" : session.title}`}
        />
      </div>

      <button
        type="button"
        className="session-row__main"
        onClick={() => onOpenSessionDetail(session)}
      >
        <div className="session-row__title-line">
          <Text fw={700} className="session-card__title">{session.titleSource === "empty" ? "Nepojmenovaná relace" : session.title}</Text>
        </div>
        {session.dayActivity ? <span className="session-row__preview">V daný den {formatNumber(session.dayActivity.events)} událostí</span>
        : <span className="session-row__preview" title={session.latestAgentMessage || session.latestUserMessage || session.firstUserMessage || session.cwd}>
          {clipText(session.latestAgentMessage || session.latestUserMessage || session.firstUserMessage || session.cwd || "Obsah konverzace není dostupný", 120)}
        </span>}
        <div className="session-row__meta-line">
          <Badge radius="xl" color={platformBadgeColor(session.sourceType)} variant="light" size="xs">
            {platformLabel(session.sourceType)}
          </Badge>
          <span>{formatDateTime(session.latest)}</span>
          <span title={groupedEventText(session)}>{formatTokenText(session.totalTokens, session.hasTokenData)}</span>
          {session.childSessionCount > 0 ? <span>Podřízených agentů: {session.childSessionCount}</span> : null}
          {session.isSubagent ? <span title={session.parentTitle}>Podřízený agent · {session.parentTitle || "Nadřazená relace není dostupná"}</span> : null}
        </div>
      </button>

      <Group gap={4} className="session-row__quick-actions" wrap="nowrap">
        <Tooltip label="Kopírovat ID relace" withArrow>
          <ActionIcon
            variant="light"
            radius="xl"
            color="gray"
            aria-label={`Kopírovat ID relace · ${shortSessionId(session.sessionId)}`}
            onClick={() => onCopySessionId?.(session.sessionId)}
          >
            <IconCopy size={16} />
          </ActionIcon>
        </Tooltip>
        {canMutate ? <Tooltip label="Přejmenovat" withArrow>
          <ActionIcon
            disabled={!canMutate}
            variant="light"
            radius="xl"
            color="gray"
            aria-label={`Přejmenovat · ${shortSessionId(session.sessionId)}`}
            onClick={() => onRename(session)}
          >
            <IconEdit size={16} />
          </ActionIcon>
        </Tooltip> : null}
        {canMutate ? <Tooltip label="Odstranit" withArrow>
          <ActionIcon
            disabled={!canMutate}
            variant="light"
            radius="xl"
            color="red"
            aria-label={`Odstranit · ${shortSessionId(session.sessionId)}`}
            onClick={() => onDelete(session)}
          >
            <IconTrash size={16} />
          </ActionIcon>
        </Tooltip> : null}
      </Group>

    </div>
  );
}

function VirtualSessionList({ sessions, renderSession }) {
  const viewportRef = useRef(null);
  const [scrollTop, setScrollTop] = useState(0);
  const [viewportHeight, setViewportHeight] = useState(620);
  const shouldVirtualize = (sessions || []).length > SESSION_VIRTUAL_THRESHOLD;

  useEffect(() => {
    if (!shouldVirtualize) return undefined;
    const viewport = viewportRef.current;
    if (!viewport) return undefined;

    const syncViewportHeight = () => setViewportHeight(viewport.clientHeight || 620);
    syncViewportHeight();

    if (typeof ResizeObserver === "undefined") return undefined;
    const observer = new ResizeObserver(syncViewportHeight);
    observer.observe(viewport);
    return () => observer.disconnect();
  }, [shouldVirtualize]);

  if (!shouldVirtualize) {
    return (
      <div className="session-list">
        {(sessions || []).map((session) => (
          <div key={session.sessionId}>
            {renderSession(session)}
          </div>
        ))}
      </div>
    );
  }

  const sessionList = sessions || [];
  const totalHeight = sessionList.length * SESSION_ROW_HEIGHT;
  const startIndex = Math.max(0, Math.floor(scrollTop / SESSION_ROW_HEIGHT) - SESSION_ROW_OVERSCAN);
  const visibleCount = Math.ceil(viewportHeight / SESSION_ROW_HEIGHT) + SESSION_ROW_OVERSCAN * 2;
  const endIndex = Math.min(sessionList.length, startIndex + visibleCount);
  const visibleSessions = sessionList.slice(startIndex, endIndex);

  return (
    <div
      ref={viewportRef}
      className="session-list session-list-virtual-scroll"
      onScroll={(event) => setScrollTop(event.currentTarget.scrollTop)}
      style={{ "--session-row-height": `${SESSION_ROW_HEIGHT}px` }}
    >
      <div className="session-list-virtual-scroll__spacer" style={{ height: totalHeight }}>
        {visibleSessions.map((session, index) => {
          const absoluteIndex = startIndex + index;
          return (
            <div
              key={session.sessionId}
              className="session-list-virtual-scroll__item"
              style={{ transform: `translateY(${absoluteIndex * SESSION_ROW_HEIGHT}px)` }}
            >
              {renderSession(session)}
            </div>
          );
        })}
      </div>
    </div>
  );
}

export function SessionWorkspace({
  projectSessions,
  canMutate = false,
  activeOverview,
  historyDay,
  listLoading,
  onClearDay,
  sections,
  selectedSessionId,
  replayCallId,
  detailSession,
  detailRelations,
  detailEvents,
  dialogueFocus,
  onReturnToSearch,
  onExitDialogueFocus,
  detailLoading,
  detailPage,
  selectedIds,
  onToggleSelect,
  onOpenSessionDetail,
  onFocusStreamSession,
  onClearSessionFocus,
  onFocusWorkspace,
  onRename,
  onDelete,
  onCopySessionId,
  onOpenEvent,
  onLoadMoreSessionDetail,
  onAnnotationSaved,
  comparison,
  comparisonLoading,
  onCloseComparison,
  workspaceIndex,
  workspaceTree,
}) {
  const selectedSet = new Set(selectedIds || []);
  const layout = useSessionLayout();
  const GroupIcon = {
    cwd: IconFolder,
    sourceFile: IconFileText,
    platform: IconLayersIntersect,
  };
  const unassigned = (sections || []).flatMap((section) => section.sessions || []).filter((session) => !session.cwd || session.cwd === "未分类").every((session) => !session.cwd);
  const workspaceTreeData = useMemo(() => buildWorkspaceTreeData(workspaceTree, workspaceIndex, unassigned), [workspaceTree, workspaceIndex, unassigned]);
  const workspaceTreeKey = workspaceTreeData.map((node) => node.value).join("|") || "empty";
  const workspaceRootLabel = workspaceTree?.label === "工作目录" && !workspaceTree?.path ? "Pracovní adresář" : workspaceTree?.label || "Související relace";
  const [sideView, setSideView] = useState(selectedSessionId ? "detail" : "workspace");

  useEffect(() => {
    setSideView(selectedSessionId ? "detail" : "workspace");
  }, [selectedSessionId]);

  useEffect(() => {
    if (comparison || comparisonLoading) setSideView("compare");
  }, [comparison, comparisonLoading]);

  function openSessionDetail(session) {
    setSideView("detail");
    onOpenSessionDetail?.(session);
  }

  return (
    <div
      className="session-workspace-layout"
      role="region"
      aria-label="Pracovní plocha relací"
      data-layout="session-library"
      data-selected={selectedSessionId ? "true" : "false"}
      data-list-collapsed={layout.listCollapsed}
      data-maximized={Boolean(selectedSessionId) && layout.maximized}
      style={layout.listWidth ? { "--session-list-width": `${layout.listWidth}px` } : undefined}
    >
      <ScrollArea offsetScrollbars className="sessions-page">
        <Stack gap="md">
          {!sections?.length && <div className="session-list-empty" role="status">
            <IconFolder size={24} aria-hidden="true" />
            <strong>{listLoading ? "Načítání relací…" : historyDay ? "V daný den nejsou relace odpovídající filtru" : "Žádné relace neodpovídají filtru"}</strong>
            {!listLoading && historyDay && <button type="button" onClick={onClearDay}>Zrušit filtr data</button>}
          </div>}
          {Number(activeOverview?.total || 0) > 0 ? (
            <details className="product-active-disclosure" open={!selectedSessionId}>
              <summary>{formatNumber(activeOverview.total)} nedávných hlavních relací</summary>
            <ActiveSessionsPanel
              overview={activeOverview}
              onOpenSessionDetail={openSessionDetail}
            />
            </details>
          ) : null}
          {(sections || []).map((section) => {
            const sectionTokenTotal = section.sessions.reduce((sum, session) => sum + Number(session.totalTokens || 0), 0);
            const sectionHasTokenData = section.sessions.some((session) => session.hasTokenData);
            const SectionIcon = GroupIcon[section.groupType] || IconFolder;
            const sectionPath = section.label || section.cwd || "";
            const missingDirectory = section.groupType === "cwd" && sectionPath === "未分类" && section.sessions.every((session) => !session.cwd);
            const missingFile = section.groupType === "sourceFile" && sectionPath === "未知文件" && section.sessions.every((session) => !session.sourceFiles?.length);
            const sectionTitle = missingDirectory ? "Nezařazeno" : missingFile ? "Neznámý soubor" : section.groupType === "platform" ? sectionPath : basename(sectionPath) || sectionPath;

            return (
              <Paper
                key={section.key || section.cwd}
                radius="md"
                p="md"
                className="session-section"
                data-session-section-key={section.key || section.cwd}
              >
              <Group justify="space-between" align="flex-start" mb="md" className="session-section__head">
                <Group gap="sm" align="flex-start" className="session-section__identity">
                  <SectionIcon size={16} stroke={1.7} aria-hidden="true" />
                  <div className="session-section__copy">
                    <Title order={3} className="session-section__title" title={missingDirectory || missingFile ? sectionTitle : sectionPath}>{clipText(sectionTitle, 72)}</Title>
                    {section.groupType !== "platform" && <Text className="session-section__subline" title={missingDirectory || missingFile ? sectionTitle : sectionPath}>
                      {missingDirectory || missingFile ? sectionTitle : clipText(sectionPath, 92)}
                    </Text>}
                  </div>
                </Group>
                <div className="session-section__metrics" title={`${sectionHasTokenData ? formatCompactNumber(sectionTokenTotal) : "Nezaznamenáno"} Token`}>
                  <strong>{formatNumber(section.total)}</strong><span>Relace</span>
                </div>
              </Group>

              <VirtualSessionList
                sessions={section.sessions}
                renderSession={(session) => (
                  <SessionRow
                    canMutate={canMutate && !["qwen", "dsh"].includes(session.sourceType)}
                    session={session}
                    selectedSet={selectedSet}
                    selectedSessionId={selectedSessionId}
                    onToggleSelect={onToggleSelect}
                    onOpenSessionDetail={openSessionDetail}
                    onRename={onRename}
                    onDelete={onDelete}
                    onCopySessionId={onCopySessionId}
                  />
                )}
              />
            </Paper>
            );
          })}
        </Stack>
      </ScrollArea>

      {selectedSessionId ? (
        <ResizeHandle axis="x" range={LIST_WIDTH_RANGE} onResize={(listWidth) => layout.update({ listWidth })} label="Změnit šířku seznamu relací" className="session-list-handle" />
      ) : null}

      <aside className="session-workspace-side">
        <div className="session-side-switch" aria-label="Pravý panel">
          <SegmentedControl
            radius="xl"
            value={sideView}
            onChange={setSideView}
            data={[
              { label: selectedSessionId ? `Detail ${shortSessionId(selectedSessionId)}` : "Detail relace", value: "detail" },
              { label: "Pracovní adresář", value: "workspace" },
              ...(comparison || comparisonLoading ? [{ label: "Porovnání relací", value: "compare" }] : []),
            ]}
            fullWidth
          />
          {selectedSessionId ? <SessionLayoutControls layout={layout} /> : null}
        </div>

        <div className="session-side-content" data-side-view={sideView}>
          {sideView === "compare" ? (
            <SessionComparisonPanel payload={comparison} loading={comparisonLoading} onClose={() => {
              onCloseComparison?.();
              setSideView(selectedSessionId ? "detail" : "workspace");
            }} />
          ) : sideView === "detail" ? (
            <SessionDetailPanel
              layout={layout}
              historyDay={historyDay}
              relations={detailRelations}
              onOpenSessionDetail={openSessionDetail}
              session={detailSession}
              selectedSessionId={selectedSessionId}
              replayCallId={replayCallId}
              events={detailEvents}
              dialogueFocus={dialogueFocus}
              onReturnToSearch={onReturnToSearch}
              onExitDialogueFocus={onExitDialogueFocus}
              loading={detailLoading}
              page={detailPage}
              onFocusStreamSession={onFocusStreamSession}
              onClearSessionFocus={onClearSessionFocus}
              onLoadMore={onLoadMoreSessionDetail}
              onCopySessionId={onCopySessionId}
              onOpenEvent={onOpenEvent}
              onAnnotationSaved={onAnnotationSaved}
            />
          ) : (
            <Paper className="session-workspace-index" radius="xl" p="md">
              <ProjectGroups sessions={projectSessions} onFocusWorkspace={onFocusWorkspace} />
              <Group gap="sm" align="flex-start" mb="md" wrap="nowrap">
                <div className="workspace-index__head-copy">
                  <Title order={3} className="workspace-index__title">Pracovní adresář</Title>
                  <Text className="workspace-index__hint" title={workspaceRootLabel}>{workspaceRootLabel}</Text>
                </div>
              </Group>

              <ScrollArea offsetScrollbars className="workspace-index-tree-scroll">
                <WorkspaceTreeView key={workspaceTreeKey} data={workspaceTreeData} onFocusWorkspace={onFocusWorkspace} />
              </ScrollArea>
            </Paper>
          )}
        </div>
      </aside>
    </div>
  );
}
