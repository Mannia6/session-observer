import { useMemo, useState } from "react";
import { Button, SegmentedControl, useComputedColorScheme } from "@mantine/core";
import { IconDownload, IconRefresh } from "@tabler/icons-react";
import { ChartPlot } from "./data-chart";
import { apiClient } from "../api/client";
import { useDailyHistory } from "../hooks/use-daily-history";
import { downloadBlob, formatDateTime, formatHumanNumber, formatNumber, PLATFORM_OPTIONS } from "../lib/formatters";
import { modeEvidence, modeLabel } from "../lib/execution-mode-labels";
import "../styles/daily-history.css";

const fmt = (value) => formatNumber(value || 0);
const speed = (value) => value == null ? "—" : Number(value).toLocaleString("cs-CZ", { minimumFractionDigits: 1, maximumFractionDigits: 1 });
const cost = (row) => row.pricedRequests ? `${Number(row.estimatedUsd).toLocaleString("cs-CZ", { minimumFractionDigits: 2, maximumFractionDigits: 4 })} USD` : "—";
const metricTitle = { tokens: "Celkem tokenů", speed: "Průměrná rychlost výstupu", score: "Souhrnné skóre" };

function dateShift(day, offset) {
  const date = new Date(`${day}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + offset);
  return date.toISOString().slice(0, 10);
}

function HistoryPlot({ days, metric }) {
  const dark = useComputedColorScheme("light") === "dark";
  const option = useMemo(() => {
    const values = days.slice().reverse().map((row) => ({ day: row.day, peak: row.peakOutputTokS,
      value: metric === "tokens" ? (row.peakOnly ? null : row.input + row.output) : metric === "speed" ? row.outputTokS : row.score }));
    const rows = values.flatMap((row, i) => i && dateShift(values[i - 1].day, 1) < row.day ? [{ day: "", value: null }, row] : [row]);
    const color = dark ? "#8ca8ff" : "#315ad8", muted = dark ? "#b0b7c4" : "#606979";
    return { animation: false, grid: { left: 52, right: 18, top: 14, bottom: 25 },
      tooltip: { trigger: "axis", renderMode: "richText", confine: true, valueFormatter: (value) => value == null ? "—" : metric === "speed" ? `${speed(value)} tok/s` : fmt(value) },
      xAxis: { type: "category", data: rows.map((row) => row.day), axisLabel: { color: muted, hideOverlap: true, formatter: (day) => day.slice(5) }, axisTick: { show: false }, axisLine: { show: false } },
      yAxis: { type: "value", min: 0, splitNumber: 3, axisLabel: { color: muted, formatter: formatHumanNumber }, splitLine: { lineStyle: { color: dark ? "#32363f" : "#e6e8ed", type: "dashed" } } },
      series: [{ id: "history", name: metricTitle[metric], type: metric === "tokens" ? "bar" : "line", data: rows.map((row) => row.value),
        itemStyle: { color }, barMaxWidth: 28, symbolSize: 5, connectNulls: false, lineStyle: { width: 1.5 } },
      ...(metric === "speed" && days.some((day) => day.peakOutputTokS != null) ? [{
        id: "peak", name: "Naměřené maximum", type: "line", data: rows.map((row) => row.peak ?? null),
        symbolSize: 5, connectNulls: false, lineStyle: { width: 1.5, type: "dashed" }, itemStyle: { color: dark ? "#efae72" : "#b46b31" },
      }] : [])],
    };
  }, [days, metric, dark]);
  return <ChartPlot option={option} height={176} label={`Trend: ${metricTitle[metric]}`} />;
}

function DailyTable({ days, hasScore, showPeak }) {
  return <table className="usage-history__table" aria-label="Denní podrobnosti využití">
    <thead><tr><th scope="col">Datum</th><th scope="col">Požadavky</th><th scope="col">Vstup</th><th scope="col">Čtení z cache</th>
      <th scope="col">Výstup</th><th scope="col">Průměr výstupu tok/s</th>{showPeak && <th scope="col">Naměřené maximum tok/s</th>}
      <th scope="col">Odhad nákladů</th>{hasScore && <th scope="col">Souhrnné skóre</th>}</tr></thead>
    <tbody>{days.map((row) => <tr key={row.day}>
      <th scope="row"><time dateTime={row.day}>{row.day}</time></th>
      <td title={row.peakOnly ? "Zachovalo se jen denní maximum" : row.unfinalized ? `${row.unfinalized} nedokončených odpovědí` : undefined}>{row.peakOnly ? "—" : fmt(row.requests)}{row.unfinalized > 0 && <sup>*</sup>}</td>
      <td>{row.peakOnly ? "—" : fmt(row.input)}</td><td>{row.peakOnly ? "—" : fmt(row.cachedInput)}</td><td>{row.peakOnly ? "—" : fmt(row.output)}</td>
      <td title={`${fmt(row.measured)} měřitelných odpovědí`}>{speed(row.outputTokS)}</td>
      {showPeak && <td title="Nejvyšší třísekundová rychlost naměřená během sledování">{speed(row.peakOutputTokS)}</td>}
      <td title={`${fmt(row.pricedRequests)} / ${fmt(row.requests)} ocenitelných požadavků`}>{cost(row)}</td>
      {hasScore && <td data-testid="history-day-score">{row.score == null ? "—" : fmt(row.score)}</td>}
    </tr>)}</tbody>
  </table>;
}

function ModeTable({ modes, exportModes, disabled }) {
  return <details className="usage-history__modes">
    <summary>Úroveň provádění a intenzita uvažování</summary>
    <div className="usage-history__mode-head"><p>Souhrn vybraného rozsahu. Každý požadavek je započten zvlášť do úrovně i intenzity uvažování.</p>
      <Button size="xs" variant="default" onClick={exportModes} disabled={disabled}>Exportovat režimy do CSV</Button></div>
    <div className="usage-history__mode-grid">{[["tier", "Úroveň provádění"], ["effort", "Intenzita uvažování"]].map(([kind, label]) => <div key={kind}>
      <h3>{label}</h3><table className="usage-history__table" aria-label={label}><thead><tr><th scope="col">Režim</th><th scope="col">Podklad</th>
        <th scope="col">Požadavky</th><th scope="col">Průměr tok/s</th></tr></thead><tbody>{modes.filter((row) => row.kind === kind).map((row) => (
        <tr key={`${row.value}:${row.evidence}`}><th scope="row">{modeLabel(row.value)}</th><td>{modeEvidence(row.evidence)}</td><td>{fmt(row.requests)}</td><td>{speed(row.outputTokS)}</td></tr>
      ))}</tbody></table></div>)}</div>
  </details>;
}

export function DailyHistoryPanel({ initialSource = "", initialMetric = "tokens" }) {
  const [filters, setFilters] = useState(initialSource ? { source: initialSource } : {});
  const [draft, setDraft] = useState({});
  const [metric, setMetric] = useState(initialMetric);
  const [filterError, setFilterError] = useState("");
  const [exporting, setExporting] = useState(false);
  const [exportError, setExportError] = useState("");
  const { data, status, loading, refreshing, refresh, retry, requestError, refreshError } = useDailyHistory(filters);
  const range = data?.range || filters;
  const values = { from: range.from || "", to: range.to || "", source: range.source || "", model: range.model || "", ...draft };
  const hasScore = Boolean(range.source && range.model);
  const shownMetric = hasScore || metric !== "score" ? metric : "tokens";
  const scan = data?.scan;
  const totals = data?.totals;
  const stats = scan?.coverage;
  const pendingFilters = Object.keys(draft).some((key) => draft[key] !== range[key]);
  const exportDisabled = exporting || !(totals?.requests || data?.totalDays) || loading || pendingFilters;
  const models = [...new Set([values.model, ...(data?.models || [])].filter(Boolean))];
  const error = filterError || exportError || refreshError;

  function updateDraft(patch) {
    setDraft((value) => ({ ...value, ...patch }));
    setFilterError("");
  }
  function apply(next) {
    if (!next.from || !next.to || next.from > next.to) { setFilterError("Vyberte platné počáteční a koncové datum."); return; }
    setFilterError(""); setExportError("");
    setFilters({ from: next.from, to: next.to, source: next.source, model: next.model, offset: 0 });
    setDraft({});
  }
  async function download(format) {
    setExporting(true); setExportError("");
    try {
      const { filename, blob } = await apiClient.downloadUsageHistory(range, format);
      downloadBlob(filename, blob);
    } catch { setExportError("Stažení CSV selhalo, zkuste to znovu."); }
    finally { setExporting(false); }
  }
  const today = data?.today || range.to;
  return <section className="usage-history" aria-labelledby="daily-history-title" aria-busy={loading || undefined}>
    <header className="usage-history__head">
      <div><h2 id="daily-history-title">Denní historie využití</h2><p>Denní využití a rychlost. Uložené souhrny zůstávají dostupné i po odstranění původních záznamů.</p></div>
      <div className="usage-history__actions">
        <Button size="xs" variant="default" leftSection={<IconRefresh size={14} />} loading={refreshing} onClick={refresh}>Aktualizovat historii</Button>
        <Button size="xs" leftSection={<IconDownload size={14} />} disabled={exportDisabled} onClick={() => download("csv")}>Exportovat CSV</Button>
      </div>
    </header>
    <div className="usage-history__filters">
      <form onSubmit={(event) => { event.preventDefault(); apply(values); }}>
        <label>Datum od<input type="date" value={values.from} onChange={(e) => updateDraft({ from: e.target.value })} /></label>
        <label>Datum do<input type="date" value={values.to} onChange={(e) => updateDraft({ to: e.target.value })} /></label>
        <label>Zdroj<select value={values.source} onChange={(e) => updateDraft({ source: e.target.value, model: "" })}>
          <option value="">Všechny zdroje</option>{PLATFORM_OPTIONS.map(({ value, label }) => <option key={value} value={value}>{label}</option>)}</select></label>
        <label>Model<select value={values.model} onChange={(e) => updateDraft({ model: e.target.value })}>
          <option value="">Všechny modely</option>{models.map((model) => <option value={model} key={model}>{model}</option>)}</select></label>
        <Button size="xs" variant="default" type="submit" disabled={loading}>Použít filtry</Button>
      </form>
      <div className="usage-history__shortcuts">
        <div>{[7, 30, 90].map((days) => <button key={days} type="button" disabled={!today || loading}
          onClick={() => apply({ ...values, from: dateShift(today, 1 - days), to: today })}>Posledních {days} dní</button>)}
          <button type="button" disabled={!data?.available?.first || loading}
            onClick={() => apply({ ...values, from: data.available.first, to: today })}>Všechna data</button></div>
        <span>{scan?.timezone || status?.timezone || "Místní datum serveru"}{scan?.generatedAt ? ` · Aktualizováno ${formatDateTime(scan.generatedAt)}` : ""}</span>
      </div>
    </div>
    {error && <p className="usage-history__notice is-error" role="alert">{error}</p>}
    {status?.status === "error" && <p className="usage-history__notice is-error" role="status">Aktualizace historie selhala{scan ? ", zobrazuje se předchozí souhrn" : ""}.</p>}
    {status?.status === "loading" && <p className="usage-history__notice" role="status">Zpracování záznamů{status.progress ? ` · ${fmt(status.progress.completed)} / ${fmt(status.progress.total)} souborů` : ""}{scan ? ", zobrazuje se uložený souhrn" : ""}.</p>}
    {scan?.status === "partial" && <p className="usage-history__notice" role="status">Některé záznamy chybí: chyby čtení {fmt(stats?.failedFiles)} souborů, přeskočeno {fmt(stats?.skippedLines)} řádků, nedokončených {fmt(stats?.partialFiles)} souborů.</p>}
    {requestError ? <div className="usage-history__empty" role="alert"><strong>Historii nelze načíst</strong><Button size="xs" variant="default" onClick={retry}>Zkusit znovu</Button></div>
      : !data || (!scan && status?.status === "loading") ? <div className="usage-history__empty" role="status"><strong>Načítání denních souhrnů</strong></div>
        : !totals.requests && !data.totalDays ? <div className="usage-history__empty"><strong>Ve vybraném rozsahu nejsou záznamy</strong><p>Rozšiřte datum nebo změňte zdroj či model.</p></div>
          : <>
            <dl className="usage-history__totals">
              <div><dt>Požadavky</dt><dd>{fmt(totals.requests)}</dd><small>{totals.unfinalized ? `${fmt(totals.unfinalized)} nedokončených` : "Vybraný rozsah"}</small></div>
              <div><dt>Vstupní a výstupní tokeny</dt><dd>{fmt(totals.input + totals.output)}</dd><small>Včetně vstupu z cache</small></div>
              <div><dt>Průměrná rychlost výstupu</dt><dd>{speed(totals.outputTokS)}<span> tok/s</span></dd><small>{fmt(totals.measured)} měřitelných odpovědí</small></div>
              <div><dt>Odhad nákladů</dt><dd>{cost(totals)}</dd><small>{fmt(totals.pricedRequests)} / {fmt(totals.requests)} oceněných požadavků</small></div>
            </dl>
            <div className="usage-history__plot">
              <div className="usage-history__plot-head"><div><h3>Trend na této stránce</h3><p>{shownMetric === "speed" && !range.model
                ? "Modrá čára značí průměr výstupu, čárkovaná naměřené třísekundové maximum během sledování." : hasScore ? "Denní skóre vyžaduje alespoň 20 měřitelných odpovědí" : "Pro zobrazení skóre vyberte zdroj a model"}</p></div>
                <SegmentedControl size="xs" aria-label="Ukazatel grafu historie" value={shownMetric} onChange={setMetric}
                  data={[{ value: "tokens", label: "Token" }, { value: "speed", label: "Rychlost" }, { value: "score", label: "Souhrnné skóre", disabled: !hasScore }]} /></div>
              <HistoryPlot days={data.days} metric={shownMetric} />
            </div>
            <DailyTable days={data.days} hasScore={hasScore} showPeak={!range.model} />
            <div className="usage-history__pagination"><span>{fmt(data.totalDays)} dnů se záznamem{totals.unfinalized ? " · * obsahuje nedokončené požadavky" : ""}</span>
              {data.totalDays > data.pageSize && <div><Button size="xs" variant="default" disabled={loading || data.offset === 0}
                onClick={() => setFilters({ ...range, offset: Math.max(0, data.offset - data.pageSize) })}>Předchozí stránka</Button>
              <span>{fmt(data.offset + 1)}–{fmt(data.offset + data.days.length)}</span>
              <Button size="xs" variant="default" disabled={loading || data.offset + data.pageSize >= data.totalDays}
                onClick={() => setFilters({ ...range, offset: data.offset + data.pageSize })}>Další stránka</Button></div>}
            </div>
            <ModeTable modes={data.modes} disabled={exportDisabled} exportModes={() => download("modes-csv")} />
          </>}
  </section>;
}
