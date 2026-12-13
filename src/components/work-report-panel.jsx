import { useCallback, useEffect, useMemo, useState } from "react";
import { Button, NativeSelect, Paper, SegmentedControl, Text, useComputedColorScheme } from "@mantine/core";
import { IconRefresh } from "@tabler/icons-react";
import { ChartPlot } from "./data-chart";
import { readProjects } from "./project-groups";
import { apiClient } from "../api/client";
import { formatHumanNumber, formatNumber, platformLabel } from "../lib/formatters";
import { buildWorkReport, DEFAULT_IDLE_LIMIT, durationLabel, IDLE_LIMITS, periodRange, pragueDate, pragueTime } from "../lib/work-report";

const PRESETS = [
  { value: "today", label: "Dnes" }, { value: "yesterday", label: "Včera" }, { value: "day", label: "Den" },
  { value: "week", label: "Týden" }, { value: "month", label: "Měsíc" }, { value: "custom", label: "Vlastní období" },
];
const PAGE = 100;
const dateLabel = (date) => new Date(`${date}T12:00:00Z`).toLocaleDateString("cs-CZ", { timeZone: "UTC" });

// Same project identity as on the Projects tab.
function projectResolver() {
  const custom = new Map();
  for (const project of readProjects()) for (const cwd of project.directories) if (!custom.has(cwd)) custom.set(cwd, { id: `project:${project.id}`, name: project.name });
  return (cwd) => custom.get(cwd) || { id: `dir:${cwd}`, name: String(cwd || "").split("/").filter(Boolean).at(-1) || "Neznámý projekt" };
}

function SummaryTable({ label, rows, name }) {
  const max = Math.max(1, ...rows.map((row) => row.work));
  return (
    <table className="work-table work-summary" aria-label={label}>
      <thead><tr><th>{name}</th><th className="is-numeric">Součet práce*</th><th className="is-numeric">Uplynulý čas</th><th className="is-numeric">Tokeny</th></tr></thead>
      <tbody>{rows.map((row) => (
        <tr key={row.key}>
          <td>{name === "Agent" ? platformLabel(row.label) : row.label}<span className="work-bar" style={{ width: `${(row.work / max) * 100}%` }} /></td>
          <td className="is-numeric">{durationLabel(row.work)}</td>
          <td className="is-numeric">{durationLabel(row.elapsed)}</td>
          <td className="is-numeric" title={formatNumber(row.tokens)}>{formatHumanNumber(row.tokens)}</td>
        </tr>
      ))}</tbody>
    </table>
  );
}

export function WorkReportPanel() {
  const [state, setState] = useState({ data: null, loading: true, error: "" });
  const [preset, setPreset] = useState("today");
  const [anchor, setAnchor] = useState(() => pragueDate(Date.now()));
  const [custom, setCustom] = useState(() => ({ from: pragueDate(Date.now()), to: pragueDate(Date.now()) }));
  const [source, setSource] = useState("all");
  const [project, setProject] = useState("all");
  const [idleMinutes, setIdleMinutes] = useState(DEFAULT_IDLE_LIMIT);
  const [shown, setShown] = useState(PAGE);
  const [projectOf] = useState(projectResolver);
  const dark = useComputedColorScheme("light") === "dark";

  const load = useCallback(async (signal) => {
    setState((current) => ({ ...current, loading: true, error: "" }));
    try { setState({ data: await apiClient.fetchWorkReport({ signal }), loading: false, error: "" }); }
    catch (error) {
      if (error.name !== "AbortError") setState((current) => ({ ...current, loading: false, error: String(error.message || error) }));
    }
  }, []);
  useEffect(() => {
    const controller = new AbortController();
    load(controller.signal);
    return () => controller.abort();
  }, [load]);

  const range = periodRange(preset, anchor, custom);
  const report = useMemo(() => buildWorkReport(state.data?.sessions, { from: range.from, to: range.to, source, project, idleMinutes, projectOf }),
    [state.data, range.from, range.to, source, project, idleMinutes, projectOf]);
  useEffect(() => setShown(PAGE), [range.from, range.to, source, project, idleMinutes]);

  const option = useMemo(() => ({
    grid: { left: 40, right: 8, top: 28, bottom: 24 },
    legend: { top: 0, textStyle: { color: dark ? "#cbd5e1" : "#475569" } },
    tooltip: { trigger: "axis", valueFormatter: (value) => durationLabel(value * 3_600_000) },
    xAxis: { type: "category", data: report.days.map((date) => `${Number(date.slice(8))}. ${Number(date.slice(5, 7))}.`) },
    yAxis: { type: "value", name: "h" },
    series: ["codex", "claude"].map((name) => ({ id: name, name: platformLabel(name), type: "bar", stack: "work", barMaxWidth: 36,
      itemStyle: { color: name === "codex" ? "#315ad8" : "#d97706" }, data: report.daily[name].map((ms) => Math.round(ms / 36_000) / 100) })),
  }), [report, dark]);

  const agent = (name) => report.agents.find((row) => row.key === name)?.work || 0;
  const projectOptions = [{ value: "all", label: "Všechny projekty" }, ...report.projectOptions];
  if (project !== "all" && !projectOptions.some((item) => item.value === project)) projectOptions.push({ value: project, label: "Vybraný projekt (bez práce v období)" });

  return (
    <section className="work-report" aria-label="Pracovní výkaz">
      <Paper className="work-card" radius="md" p="sm">
        <div className="work-controls">
          <SegmentedControl size="xs" aria-label="Období výkazu" value={preset} onChange={setPreset} data={PRESETS} />
          {["day", "week", "month"].includes(preset) && <input type="date" aria-label="Datum v období" value={anchor} onChange={(event) => setAnchor(event.target.value)} />}
          {preset === "custom" && <>
            <input type="date" aria-label="Od data" value={custom.from} onChange={(event) => setCustom({ ...custom, from: event.target.value })} />
            <input type="date" aria-label="Do data" value={custom.to} onChange={(event) => setCustom({ ...custom, to: event.target.value })} />
          </>}
          <NativeSelect size="xs" aria-label="Agent" value={source} onChange={(event) => setSource(event.target.value)} data={[{ value: "all", label: "Všichni agenti" }, { value: "codex", label: "Codex" }, { value: "claude", label: "Claude" }]} />
          <NativeSelect size="xs" aria-label="Projekt" value={project} onChange={(event) => setProject(event.target.value)} data={projectOptions} />
          <NativeSelect size="xs" aria-label="Hranice nečinnosti" value={String(idleMinutes)} onChange={(event) => setIdleMinutes(Number(event.target.value))} data={IDLE_LIMITS.map((minutes) => ({ value: String(minutes), label: `Nečinnost od ${minutes} min` }))} />
          <Button size="xs" variant="default" leftSection={<IconRefresh size={14} />} loading={state.loading} onClick={() => load()}>Aktualizovat</Button>
        </div>
        <Text size="xs" c="dimmed" mt={6}>
          {range.from === range.to ? dateLabel(range.from) : `${dateLabel(range.from)} – ${dateLabel(range.to)}`} · Europe/Prague ·
          všechny časy práce jsou <strong>odhad</strong> z událostí v záznamech: čekání na váš dotaz a pauzy delší než {idleMinutes} min se nepočítají, nástroj se zaznamenanou dobou běhu se počítá celý.
        </Text>
      </Paper>

      {state.error && <Paper className="work-card" p="sm" role="alert">Výkaz nelze načíst: {state.error}. Po aktualizaci aplikace je nutné restartovat server.</Paper>}
      {!state.data && state.loading && <Paper className="work-card" p="sm" role="status">Načítání záznamů… První výpočet může trvat několik minut.</Paper>}

      {state.data && <>
        <dl className="work-totals">
          <div><dt>Codex ≈</dt><dd>{durationLabel(agent("codex"))}</dd></div>
          <div><dt>Claude ≈</dt><dd>{durationLabel(agent("claude"))}</dd></div>
          <div><dt>Součet pracovních časů ≈</dt><dd>{durationLabel(report.work)}</dd><small>souběžné relace a podřízení agenti se sčítají</small></div>
          <div><dt>Uplynulý čas bez překryvů ≈</dt><dd>{durationLabel(report.elapsed)}</dd><small>kdy pracoval alespoň jeden agent</small></div>
          <div><dt>Tokeny</dt><dd title={formatNumber(report.tokens)}>{formatHumanNumber(report.tokens)}</dd></div>
        </dl>
        {!report.rows.length ? <Paper className="work-card" p="sm" role="status">V tomto období není zaznamenaná žádná práce.</Paper> : <>
          {report.days.length > 1 && <Paper className="work-card" p="sm"><ChartPlot option={option} height={170} label="Odhad pracovního času po dnech" /></Paper>}
          <div className="work-summaries">
            <Paper className="work-card" p="sm"><SummaryTable label="Souhrn podle agentů" name="Agent" rows={report.agents} /></Paper>
            <Paper className="work-card work-card--scroll" p="sm"><SummaryTable label="Souhrn podle projektů" name="Projekt" rows={report.projects} /></Paper>
          </div>
          <Paper className="work-card work-card--wide" p="sm">
            <table className="work-table" aria-label="Chronologický výkaz">
              <thead><tr><th>Projekt</th><th>Agent</th><th>Datum</th><th>Od</th><th>Do</th><th className="is-numeric">Délka práce ≈</th><th className="is-numeric">Tokeny</th></tr></thead>
              <tbody>{report.rows.slice(0, shown).map((row) => (
                <tr key={row.key} title={`Relace ${row.sessionId.slice(0, 8)}: záznam od ${new Date(row.openFrom).toLocaleString("cs-CZ")} do ${new Date(row.openTo).toLocaleString("cs-CZ")} (doba otevřené relace není pracovní čas).`}>
                  <td className="work-project">{row.project}</td>
                  <td>{platformLabel(row.source)}{row.isSubagent ? " · podřízený" : ""}</td>
                  <td>{dateLabel(row.date)}</td>
                  <td>{pragueTime(row.from)}</td>
                  <td>{pragueTime(row.to)}</td>
                  <td className="is-numeric">{durationLabel(row.ms)}</td>
                  <td className="is-numeric" title={formatNumber(row.tokens)}>{formatHumanNumber(row.tokens)}</td>
                </tr>
              ))}</tbody>
            </table>
            {report.rows.length > shown && <Button size="xs" variant="subtle" mt="xs" onClick={() => setShown(shown + PAGE * 5)}>Zobrazit další ({formatNumber(report.rows.length - shown)})</Button>}
          </Paper>
        </>}
        <Text size="xs" c="dimmed">*Součet času agentů není uplynulý čas. „Od–Do“ může obsahovat krátká čekání, která se do délky práce nepočítají. Zahrnuty jsou jen záznamy Codex a Claude Code dostupné na tomto počítači.</Text>
      </>}
    </section>
  );
}
