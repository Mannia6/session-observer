import { Fragment, useEffect, useMemo, useState } from "react";
import { ActionIcon, Badge, Button, Checkbox, NativeSelect, Paper, Text, TextInput } from "@mantine/core";
import { IconChevronDown, IconChevronUp, IconSearch, IconStar, IconStarFilled } from "@tabler/icons-react";
import { formatDateTime, formatHumanNumber, formatNumber, platformLabel } from "../lib/formatters";
import { AGENT_NAMES, activityLabels, isActive, projectActivity } from "../lib/project-activity";
import { buildProjectRows, RECENT_WRITE_WINDOW_MS } from "../lib/project-stats";
import { useEfficiencyLive } from "../hooks/use-efficiency";
import { projectSummary, readProjects } from "./project-groups";
import { UbuntuCommands } from "./ubuntu-commands";

const STORAGE_KEY = "ai-monitor.projects";
const LEGACY_FAVORITES_KEY = "ai-monitor.favorite-projects";

const STATUSES = [
  { value: "idea", label: "Nápad", color: "#8b5cf6" },
  { value: "planning", label: "Příprava", color: "#0ea5e9" },
  { value: "development", label: "Vývoj", color: "#2563eb" },
  { value: "testing", label: "Testování", color: "#f59e0b" },
  { value: "done", label: "Dokončeno", color: "#16a34a" },
  { value: "paused", label: "Pozastaveno", color: "#ea580c" },
  { value: "archived", label: "Archivováno", color: "#6b7280" },
];
const statusOf = (value) => STATUSES.find((status) => status.value === value);

const COLUMNS = [
  { key: "name", label: "Název projektu" },
  { key: "first", label: "První relace" },
  { key: "latest", label: "Poslední aktivita" },
  { key: "sessions", label: "Relace", numeric: true },
  { key: "codex", label: "Tokeny Codex", numeric: true },
  { key: "claude", label: "Tokeny Claude", numeric: true },
  { key: "totalTokens", label: "Tokeny celkem", numeric: true },
];

// { [projectId]: { favorite, status } }
function readSettings() {
  try {
    const stored = window.localStorage.getItem(STORAGE_KEY);
    if (stored) {
      const value = JSON.parse(stored);
      return value && typeof value === "object" && !Array.isArray(value) ? value : {};
    }
    const legacy = JSON.parse(window.localStorage.getItem(LEGACY_FAVORITES_KEY) || "[]");
    return Object.fromEntries((Array.isArray(legacy) ? legacy : []).filter((id) => typeof id === "string").map((id) => [id, { favorite: true }]));
  } catch { return {}; }
}

const sortValue = (row, key) => (key === "codex" || key === "claude" ? row.tokens[key] : row[key]);

function compareRows(key, direction) {
  return (left, right) => {
    const a = sortValue(left, key);
    const b = sortValue(right, key);
    const missingA = a === null || a === undefined || a === "";
    const missingB = b === null || b === undefined || b === "";
    // Unavailable values stay at the bottom in both directions.
    if (missingA || missingB) return Number(missingA) - Number(missingB);
    const order = typeof a === "number" ? a - b : String(a).localeCompare(String(b), "cs");
    return direction === "asc" ? order : -order;
  };
}

const dateLabel = (value) => (value ? new Date(value).toLocaleDateString("cs-CZ") : "Nedostupné");
const usdLabel = (value) => (value === null ? "Nedostupné" : `${value.toLocaleString("cs-CZ", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} USD`);
const tokenCell = (row, value) => {
  if (value !== undefined && value !== null) return <span title={formatNumber(value)}>{formatHumanNumber(value)}</span>;
  return row.withoutTokens ? "Nedostupné" : "—";
};

function ProjectDetail({ row }) {
  const [selected, setSelected] = useState("");
  const directory = row.directories.find((item) => item.cwd === selected) || row.directories[0];
  const sources = Object.entries(row.tokens);

  return (
    <div className="projects-detail">
      <dl>
        <div><dt>Hlavní relace</dt><dd>{formatNumber(row.sessions)}</dd></div>
        <div><dt>Relace podřízených agentů</dt><dd>{formatNumber(row.subagents)}</dd></div>
        <div><dt>Relace bez údajů o tokenech</dt><dd>{formatNumber(row.withoutTokens)}</dd></div>
        <div><dt>Pracovní adresáře</dt><dd>{formatNumber(row.directories.length)}</dd></div>
        {sources.map(([source, value]) => <div key={source}><dt>Tokeny {platformLabel(source)}</dt><dd>{formatNumber(value)}</dd></div>)}
        <div><dt>Odhad nákladů (není účtováno)</dt><dd>{usdLabel(row.costUsd)}</dd></div>
      </dl>
      {directory ? (
        <div className="projects-detail__commands">
          {row.directories.length > 1 ? (
            <NativeSelect size="xs" label="Pracovní adresář projektu" value={directory.cwd} data={row.directories.map((item) => item.cwd)} onChange={(event) => setSelected(event.target.value)} />
          ) : null}
          <UbuntuCommands open key={directory.cwd} session={directory.commandSession || { cwd: directory.cwd }} sessionId={directory.commandSession?.sessionId} />
        </div>
      ) : <Text size="xs" c="dimmed">Projekt nemá přiřazený žádný adresář.</Text>}
    </div>
  );
}

export function ProjectsWorkspace({ sessions = [], loading = false }) {
  const [projects] = useState(readProjects);
  const [settings, setSettings] = useState(readSettings);
  const [query, setQuery] = useState("");
  const [onlyFavorites, setOnlyFavorites] = useState(false);
  const [statusFilter, setStatusFilter] = useState("all");
  const [sort, setSort] = useState({ key: "latest", direction: "desc" });
  const [expanded, setExpanded] = useState("");
  const [error, setError] = useState("");
  const [now, setNow] = useState(() => Date.now());
  const rows = useMemo(() => buildProjectRows(projectSummary(projects, sessions), sessions), [projects, sessions]);
  const { live } = useEfficiencyLive();
  const activity = projectActivity(rows, sessions, live);

  // Local clock only, so the "recent write" mark expires; data refresh stays with the app.
  useEffect(() => {
    setNow(Date.now());
    const timer = window.setInterval(() => setNow(Date.now()), 60_000);
    return () => window.clearInterval(timer);
  }, [sessions]);

  const needle = query.trim().toLocaleLowerCase("cs");
  const visible = rows
    .filter((row) => !onlyFavorites || settings[row.id]?.favorite)
    .filter((row) => statusFilter === "all" || (statusOf(settings[row.id]?.status)?.value || "") === statusFilter)
    .filter((row) => !needle || [row.name, ...row.directories.map((item) => item.cwd)].some((text) => text.toLocaleLowerCase("cs").includes(needle)))
    .sort(compareRows(sort.key, sort.direction));
  // Only the untouched default order lifts active projects; a chosen order is left alone.
  if (!sort.manual) visible.sort((left, right) => Number(isActive(activity.get(right.id))) - Number(isActive(activity.get(left.id))));
  const showCost = rows.some((row) => row.costUsd !== null);
  const columnCount = COLUMNS.length + 3 + Number(showCost);

  function update(id, patch) {
    const next = { ...settings, [id]: { ...settings[id], ...patch } };
    setSettings(next);
    try { window.localStorage.setItem(STORAGE_KEY, JSON.stringify(next)); setError(""); }
    catch { setError("Nastavení se nepodařilo uložit do místního úložiště prohlížeče."); }
  }

  function sortBy(key) {
    setSort((current) => (current.key === key
      ? { key, direction: current.direction === "asc" ? "desc" : "asc", manual: true }
      : { key, direction: key === "name" || key === "first" ? "asc" : "desc", manual: true }));
  }

  return (
    <Paper component="section" className="projects-workspace" aria-label="Projekty" radius="md" p="sm">
      <div className="projects-toolbar">
        <TextInput size="xs" leftSection={<IconSearch size={14} />} placeholder="Hledat projekt nebo adresář" aria-label="Hledat projekt" value={query} onChange={(event) => setQuery(event.currentTarget.value)} />
        <NativeSelect size="xs" aria-label="Filtr stavu projektu" value={statusFilter} onChange={(event) => setStatusFilter(event.target.value)}
          data={[{ value: "all", label: "Všechny stavy" }, { value: "", label: "Bez stavu" }, ...STATUSES.map(({ value, label }) => ({ value, label }))]} />
        <Checkbox size="xs" label="Jen oblíbené" checked={onlyFavorites} onChange={(event) => setOnlyFavorites(event.currentTarget.checked)} />
        <span>{formatNumber(visible.length)} z {formatNumber(rows.length)} projektů</span>
      </div>
      {error && <Text size="xs" c="red" role="alert">{error}</Text>}
      <div className="projects-table-scroll">
        <table className="projects-table">
          <thead>
            <tr>
              <th aria-label="Oblíbený projekt"><IconStar size={13} /></th>
              <th>Stav</th>
              {COLUMNS.map((column) => (
                <th key={column.key} className={column.numeric ? "is-numeric" : undefined} aria-sort={sort.key === column.key ? (sort.direction === "asc" ? "ascending" : "descending") : "none"}>
                  <button type="button" onClick={() => sortBy(column.key)}>{column.label}{sort.key === column.key ? (sort.direction === "asc" ? " ↑" : " ↓") : ""}</button>
                </th>
              ))}
              {showCost && <th className="is-numeric" title="Orientační odhad z místního ceníku, nikoli účtovaná částka">Odhad nákladů*</th>}
              <th>Ubuntu</th>
            </tr>
          </thead>
          <tbody>
            {visible.map((row) => {
              const favorite = Boolean(settings[row.id]?.favorite);
              const status = statusOf(settings[row.id]?.status);
              const open = expanded === row.id;
              const recent = row.latest && now - Date.parse(row.latest) <= RECENT_WRITE_WINDOW_MS;
              const path = row.directories.length > 1 ? `${formatNumber(row.directories.length)} adresáře` : row.directories[0]?.cwd || "Bez adresáře";
              const agents = activity.get(row.id);
              return (
                <Fragment key={row.id}>
                  <tr data-project={row.name} className={open ? "is-open" : undefined} data-activity={agents?.working.join(" ") || undefined}>
                    <td>
                      <ActionIcon variant="subtle" size="sm" color={favorite ? "yellow" : "gray"} aria-pressed={favorite} aria-label={`Oblíbený projekt: ${row.name}`} onClick={() => update(row.id, { favorite: !favorite })}>
                        {favorite ? <IconStarFilled size={15} /> : <IconStar size={15} />}
                      </ActionIcon>
                    </td>
                    <td>
                      <span className="projects-status" style={{ "--project-status": status?.color || "var(--line)" }}>
                        <select aria-label={`Stav projektu ${row.name}`} value={status?.value || ""} onChange={(event) => update(row.id, { status: event.target.value })}>
                          <option value="">Bez stavu</option>
                          {STATUSES.map(({ value, label }) => <option key={value} value={value}>{label}</option>)}
                        </select>
                      </span>
                    </td>
                    <td className="projects-name">
                      <div className="projects-name__title">
                        <strong title={row.name}>{row.name}</strong>
                        {activityLabels(agents).map(({ provider, state, text }) => (
                          <span key={`${provider}-${state}`} className="projects-agent" data-agent={provider} data-state={state} title={AGENT_NAMES[provider].title[state]}>{text}</span>
                        ))}
                      </div>
                      <span title={row.directories.map((item) => item.cwd).join("\n")}>{path}</span>
                    </td>
                    <td>{dateLabel(row.first)}</td>
                    <td>
                      {row.latest ? formatDateTime(row.latest) : "Nedostupné"}
                      {recent ? <Badge size="xs" variant="light" color="teal" title="Záznam se změnil v posledních 30 minutách. Neznamená to potvrzený běh agenta.">Nedávný zápis</Badge> : null}
                    </td>
                    <td className="is-numeric">{formatNumber(row.sessions)}</td>
                    <td className="is-numeric">{tokenCell(row, row.tokens.codex)}</td>
                    <td className="is-numeric">{tokenCell(row, row.tokens.claude)}</td>
                    <td className="is-numeric">{tokenCell(row, row.totalTokens)}</td>
                    {showCost && <td className="is-numeric">{usdLabel(row.costUsd)}</td>}
                    <td>
                      <Button size="compact-xs" variant="subtle" aria-expanded={open} aria-label={`Podrobnosti a Ubuntu: ${row.name}`} rightSection={open ? <IconChevronUp size={13} /> : <IconChevronDown size={13} />} onClick={() => setExpanded(open ? "" : row.id)}>Ubuntu</Button>
                    </td>
                  </tr>
                  {open ? <tr className="projects-detail-row"><td colSpan={columnCount}><ProjectDetail row={row} /></td></tr> : null}
                </Fragment>
              );
            })}
          </tbody>
        </table>
      </div>
      {!visible.length && <Text size="sm" c="dimmed" p="sm">{loading ? "Načítání projektů…" : rows.length ? "Žádný projekt neodpovídá filtru." : "Zatím nejsou evidované žádné projekty."}</Text>}
      <Text size="xs" c="dimmed" mt="xs">
        „Relace“ jsou hlavní relace. Tokeny zahrnují cache i podřízené agenty; „celkem“ obsahuje všechny platformy.{" "}
        {showCost ? "*Odhad nákladů není účtovaná částka." : "Odhad nákladů nyní není spolehlivě dostupný (chybí ceny použitých modelů)."}
      </Text>
    </Paper>
  );
}
