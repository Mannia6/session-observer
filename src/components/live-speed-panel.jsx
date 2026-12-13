import { useId, useMemo, useState } from "react";
import { useComputedColorScheme } from "@mantine/core";
import { useLocalStorage } from "@mantine/hooks";
import responsePerformance from "../../shared/response-performance.js";
import { useLiveSpeed } from "../hooks/use-live-speed";
import { ChartPlot } from "./data-chart";
import { PerformanceScorePanel } from "./performance-score-panel";
import { usePerformanceBaseline } from "../hooks/use-performance-baseline";
import { modeEvidence, modeLabel } from "../lib/execution-mode-labels";
import { PLATFORM_OPTIONS, platformLabel } from "../lib/formatters";
import "../styles/live-speed.css";

const { DEFAULT_HISTORY_MINUTES, LIVE_HISTORY_MINUTES } = responsePerformance;
const EMPTY_HISTORY = [];
const rate = (value) => Number(value || 0).toLocaleString("cs-CZ", { minimumFractionDigits: 1, maximumFractionDigits: 1 });
const usd = new Intl.NumberFormat("cs-CZ", { maximumFractionDigits: 6 });
const formatRate = (metric, value) => metric !== "cost" ? rate(value)
  : value > 0 && value < 0.000001 ? "<0,000001" : usd.format(value);
const cs = {
  "当前输出": "Aktuální výstup", "输出速度": "Rychlost výstupu", "输出 Token": "Výstupní tokeny",
  "总吞吐": "Celková propustnost", "输入＋输出": "Vstup a výstup",
  "推理速度": "Rychlost uvažování", "输出中的推理 Token": "Tokeny uvažování ve výstupu",
  "每秒费用": "Náklady za sekundu", "按日志金额与本地价格估算": "Odhad podle záznamů a místních cen",
  "生成中": "Generování", "工具执行": "Nástroj", "空闲": "Nečinná",
  "正在连接": "Připojování", "实时连接": "Připojeno", "连接中断 · 重连中": "Obnovení spojení", "已暂停显示": "Zobrazení pozastaveno",
};
const metrics = {
  output: { label: cs["当前输出"], name: cs["输出速度"], unit: "tok/s", detail: cs["输出 Token"], id: "live-speed-total" },
  total: { label: cs["总吞吐"], name: cs["总吞吐"], unit: "tok/s", detail: cs["输入＋输出"], id: "live-speed-throughput" },
  reasoning: { label: cs["推理速度"], name: cs["推理速度"], unit: "tok/s", detail: cs["输出中的推理 Token"], id: "live-speed-reasoning" },
  cost: { label: cs["每秒费用"], name: cs["每秒费用"], unit: "USD/s", detail: cs["按日志金额与本地价格估算"], id: "live-speed-cost" },
};
const phaseNames = { generating: cs["生成中"], tools: cs["工具执行"], idle: cs["空闲"] };
const statusNames = { connecting: cs["正在连接"], connected: cs["实时连接"], reconnecting: cs["连接中断 · 重连中"], paused: cs["已暂停显示"] };

const metricRates = (data, metric) => metric === "output" ? data : data?.rates?.[metric];
const sum = (values) => (values?.measured || 0) + (values?.estimated || 0);

function currentRate(row, metric, fresh) {
  const values = metricRates(row, metric);
  if (!fresh || !values || values.available === false) return null;
  const value = sum(values);
  return row.unknown > 0 && value === 0 ? null : value;
}

function readoutDetail(data, metric, fresh) {
  const { detail } = metrics[metric];
  if (!fresh) return detail;
  const values = metricRates(data, metric);
  if (values?.available === false) return metric === "cost" ? "Chybí cena modelu" : "Chybí záznam tokenů uvažování";
  if (values?.partial) {
    if (metric === "reasoning") return "U části odpovědí chybí tokeny uvažování";
    const percent = Math.floor(values.knownShare * 100);
    return percent < 100 ? `Oceněno ${percent} % výstupu` : "U části požadavků chybí cena";
  }
  if (data.unknown) {
    if (currentRate(data, metric, fresh) == null) return metric === "output" ? "Čekání na měřitelnou odpověď" : "Čekání na vzorek";
    return `${Number(data.unknown)} relací čeká na měření · pouze známá část`;
  }
  if (metric === "output") return `Naměřeno ${rate(values?.measured)} · odhad ${rate(values?.estimated)}`;
  if (metric === "cost" && values?.estimated > 0) return "Včetně průběžného odhadu";
  return values?.estimated > 0 ? `${detail} · včetně průběžného odhadu` : detail;
}

function seriesNames(metric) {
  return metric === "cost" ? ["Dokončeno", "Probíhá"] : ["Naměřeno", "Odhad"];
}

export function liveSpeedOptions(history, dark = false, metric = "output") {
  const text = dark ? "#b0b7c4" : "#737d8c";
  const [measured, estimated] = seriesNames(metric);
  const seriesData = (key) => history.map((bucket) => {
    const values = metricRates(bucket, metric);
    return values?.available === false ? null : values?.[key] ?? null;
  });
  return {
    animation: false,
    textStyle: { fontFamily: "-apple-system, BlinkMacSystemFont, sans-serif", fontSize: 11, color: text },
    grid: { left: metric === "cost" ? 70 : 49, right: 12, top: 20, bottom: 26 },
    tooltip: { trigger: "axis", renderMode: "richText", confine: true,
      valueFormatter: (v) => typeof v === "number" ? `${formatRate(metric, v)} ${metrics[metric].unit}` : "—" },
    xAxis: { type: "category", boundaryGap: false, data: history.map((r) => new Date(r.time).toLocaleTimeString("cs-CZ", { hour12: false })),
      axisLabel: { color: text, interval: Math.max(0, Math.floor(history.length / 5) - 1), hideOverlap: true },
      axisLine: { show: false }, axisTick: { show: false } },
    yAxis: { type: "value", min: 0, minInterval: metric === "cost" ? 0.000001 : 1, splitNumber: 2,
      axisLabel: { color: text, ...(metric === "cost" ? { formatter: (v) => formatRate(metric, v) } : {}) },
      splitLine: { lineStyle: { color: dark ? "#303743" : "#e8ecf1", type: "dashed" } } },
    series: [
      { id: "measured", name: measured, type: "line", stack: "speed", symbol: "none", lineStyle: { width: 1.5 }, itemStyle: { color: "#4774ce" }, areaStyle: { opacity: 0.12 }, data: seriesData("measured") },
      { id: "estimated", name: estimated, type: "line", stack: "speed", symbol: "none", lineStyle: { width: 1.5, type: "dashed" }, itemStyle: { color: dark ? "#a8b8dd" : "#8b9bbd" }, areaStyle: { opacity: 0.08 }, data: seriesData("estimated") },
    ],
  };
}

export function LiveSpeedView({ data, status, historyMinutes = DEFAULT_HISTORY_MINUTES, onHistoryChange,
  onOpenSessionDetail, baseline, onRefreshBaseline, baselineError, historySource = "", onSourceChange, onOpenHistory }) {
  const [showIdle, setShowIdle] = useState(false);
  const [metric, setMetric] = useState("output");
  const metricGroup = useId();
  const dark = useComputedColorScheme("light") === "dark";
  const receivedMinutes = (data?.historyWindowMs ?? DEFAULT_HISTORY_MINUTES * 60_000) / 60_000;
  const changingRange = receivedMinutes !== historyMinutes || (data?.historySource || "") !== historySource;
  const history = changingRange ? EMPTY_HISTORY : data?.history || EMPTY_HISTORY;
  const option = useMemo(() => liveSpeedOptions(history, dark, metric), [history, dark, metric]);
  const fresh = status === "connected" && Boolean(data) && !data.monitor?.warming;
  const selected = metrics[metric];
  const [measuredLabel, estimatedLabel] = seriesNames(metric);
  const sessionMetric = metric === "cost" ? "output" : metric;
  const signalPriority = { looping: 2, recovered: 1 };
  const priority = (row) => fresh ? signalPriority[row.toolSignal?.kind] || 0 : 0;
  const rows = (data?.agents || []).filter((row) => showIdle || row.phase !== "idle" || priority(row))
    .sort((left, right) => priority(right) - priority(left));
  const scopeLabel = historySource ? platformLabel(historySource) : "Všechny zdroje";
  const peak = metric === "output" || metric === "total" ? Math.max(0, ...history.map((r) => sum(metricRates(r, metric)))) : null;
  const limited = data?.monitor && (data.monitor.skippedLines || data.monitor.omittedFiles || data.monitor.readErrors || data.evictedResponses);
  return <section className="live-speed" aria-label="Sledování rychlosti" data-testid="live-speed-panel">
    <header className="live-speed__header">
      <div><h2>Průběžná rychlost</h2><p>Všechny místní relace · okno 3 s · aktualizace každou sekundu</p></div>
      <span className={`live-speed__connection ${fresh ? "is-live" : ""}`} role="status"><i />{data?.monitor?.warming ? "Načítání posledních záznamů" : statusNames[status]}</span>
    </header>
    <div className="live-speed__readouts" role="radiogroup" aria-label="Průběžné ukazatele">
      {Object.entries(metrics).map(([key, item]) => {
        const value = currentRate(data, key, fresh);
        return <label key={key} className={`live-speed__readout${metric === key ? " is-selected" : ""}`}>
          <input type="radio" name={metricGroup} value={key} checked={metric === key} aria-label={item.label} onChange={() => setMetric(key)} />
          <span className="live-speed__readout-label">{item.label}</span>
          <span className="live-speed__readout-value"><strong data-testid={item.id}>{value == null ? "—" : formatRate(key, value)}</strong><small>{item.unit}</small></span>
          <span className="live-speed__readout-detail">{readoutDetail(data, key, fresh)}</span>
        </label>;
      })}
    </div>
    <div className="live-speed__body">
      <div className="live-speed__throughput">
        <dl className="live-speed__sources" aria-label={`${selected.name} podle zdroje`}>{PLATFORM_OPTIONS.map(({ value: key, label }) => {
          const source = data?.sources?.find((s) => s.sourceType === key);
          const value = currentRate(source, metric, fresh);
          return <div key={key} className={historySource === key ? "is-selected" : undefined}>
            <dt><button type="button" title={label} aria-label={`Zobrazit trend ${label}`} aria-pressed={historySource === key} onClick={() => onSourceChange?.(key)}>
              <i className={`is-${key}`} /><span>{label}</span>
            </button></dt>
            <dd title={source && readoutDetail(source, metric, fresh)}>{value == null ? "—" : formatRate(metric, value)}<small> {selected.unit}</small></dd></div>;
        })}</dl>
        <div className="live-speed__chart-head">
          <div className="live-speed__chart-title">
            <span>{scopeLabel} · {selected.name}</span>
            <select aria-label="Časový rozsah trendu" value={historyMinutes} onChange={(event) => onHistoryChange?.(Number(event.currentTarget.value))}>
              {LIVE_HISTORY_MINUTES.map((minutes) => <option key={minutes} value={minutes}>Posledních {minutes} min</option>)}
            </select>
          </div>
          <div className="live-speed__chart-legend">
            {changingRange ? <span>Načítání trendu</span> : <>
              {data?.historyBucketMs && <span title="Každý bod je průměrem intervalu">Bod po {data.historyBucketMs / 1000} s</span>}
              <span><i />{measuredLabel}</span><span><i className="is-estimated" />{estimatedLabel}</span>
              {peak != null && <span title="Nejvyšší bod ve zvoleném rozsahu">Maximum {rate(peak)}</span>}
            </>}
          </div>
        </div>
        <ChartPlot option={option} height={142} label={`${selected.name} za posledních ${historyMinutes} min${historySource ? ` · ${scopeLabel}` : ""}`} />
        <div className="live-speed__chart-actions">
          {historySource && <button type="button" onClick={() => onSourceChange?.("")}>Všechny zdroje</button>}
          {onOpenHistory && <button type="button" onClick={() => onOpenHistory(historySource)}>Denní historie</button>}
        </div>
      </div>
      <div className="live-speed__sessions">
        <div className="live-speed__session-head"><div><h3>Stav relací <span>{data?.generating || 0} generování · {data?.tools || 0} nástroj</span></h3>
          <p>{metrics[sessionMetric].name} · tok/s</p></div>
          <label><input type="checkbox" checked={showIdle} onChange={(e) => setShowIdle(e.target.checked)} />Zobrazit nečinné</label></div>
        <div className="live-speed__list">
          {rows.length ? rows.map((row) => {
            const value = currentRate(row, sessionMetric, fresh);
            const estimated = metricRates(row, sessionMetric)?.estimated > 0;
            const signal = fresh ? row.toolSignal : null;
            const signalLabel = signal?.kind === "looping" ? "Opakované selhání" : signal?.kind === "recovered" ? "Obnoveno" : "Opakované volání";
            return <div key={row.id} className="live-speed__session-row">
              <button type="button" className="live-speed__session" onClick={() => onOpenSessionDetail?.(row)} aria-label={`Zobrazit relaci ${row.title}`}>
                <span className="live-speed__identity">
                  <strong title={row.title}>{row.parentSessionId ? "↳ " : ""}{row.title === row.sessionId ? row.project : row.title}</strong>
                  <span title={`${row.project} · ${row.model}`}>{platformLabel(row.sourceType)} · {row.project} · {row.model}{row.parentSessionId ? " · podřízený agent" : ""}</span>
                  {fresh && (row.modes?.tier || row.modes?.effort) && <span className="live-speed__modes" title={[["Úroveň", row.modes.tier], ["Intenzita uvažování", row.modes.effort]].map(([kind, mode]) => `${kind}: ${mode ? `${modeLabel(mode.value)} · ${modeEvidence(mode.evidence)}` : "Neznámé"}`).join("; ")}>
                    {[row.modes.tier, row.modes.effort].filter(Boolean).map((mode) => `${modeLabel(mode.value)} (${modeEvidence(mode.evidence)})`).join(" · ")}
                  </span>}
                </span>
                <span className={`live-speed__phase is-${row.phase}`}>{phaseNames[row.phase]}</span>
                <span className="live-speed__row-rate" title={readoutDetail(row, sessionMetric, fresh)}>
                  {value == null ? "—" : `${estimated ? "≈ " : ""}${rate(value)}`}<small>{value == null ? "" : "tok/s"}</small>
                </span>
              </button>
              {signal && <button type="button" className={`live-speed__tool-signal is-${signal.kind}`}
                title={signal.kind === "repeating" ? "Nebylo zjištěno selhání, může jít o běžné opakování" : signal.tool}
                aria-label={`${signalLabel} · ${signal.tool} · zobrazit průběh nástroje`}
                onClick={() => onOpenSessionDetail?.(row, { replayCallId: signal.callId })}>
                {signalLabel} <span>{signal.tool}{signal.repeats ? ` ×${signal.repeats}` : ""}</span>
              </button>}
            </div>;
          }) : <div className="live-speed__empty">{fresh ? "Žádné relace právě negenerují ani nespouštějí nástroj" : "Čekání na připojení k záznamům"}<span>{fresh ? "Po zápisu do záznamu se přehled automaticky aktualizuje." : "Po obnovení spojení bude sledování pokračovat."}</span></div>}
        </div>
      </div>
    </div>
    <PerformanceScorePanel live={data} baseline={baseline} fresh={fresh} onRefresh={onRefreshBaseline} error={baselineError} />
    <footer className="live-speed__footer">
      <span>Rychlost podle časů v záznamech zahrnuje počáteční čekání. Podřízení agenti se počítají samostatně.</span>
      <details>
        <summary>Metoda měření{limited ? " · některé záznamy chybí" : ""}</summary>
        <p>Naměřená rychlost rozděluje spotřebu dokončené odpovědi do doby požadavku. U Qwen Code přednostně používá zaznamenanou dobu požadavku. Průběžný odhad vychází z posledních tří odpovědí relace, případně ze vzorků stejného modelu nebo platformy. Po dokončení jej nahradí měření. Po pěti minutách bez události je relace považována za nečinnou.</p>
        <p>Celková propustnost zahrnuje vstup i výstup; tokeny uvažování jsou součástí výstupu. Náklady přednostně vycházejí ze záznamu, jinak z místního ceníku. Pokud údaje chybí, zobrazuje se známá část.</p>
        <p>Čte se nejvýše {data?.monitor?.maxFiles || 64} záznamů z posledních 30 minut. Běžné soubory se čtou od konce, komprimované záznamy DSH po celých rámcích. Sledovaných souborů: {data?.monitor?.trackedFiles || 0}, měřitelných odpovědí: {data?.measuredResponses || 0}, nezměřených: {data?.unmeasuredResponses || 0}. {limited ? `Přeskočených řádků: ${data.monitor.skippedLines}, nesledovaných souborů: ${data.monitor.omittedFiles}, chyb čtení: ${data.monitor.readErrors}.` : ""}</p>
        {data?.monitor?.peakWriteFailed && <p>Denní maximum se nepodařilo uložit.</p>}
      </details>
    </footer>
  </section>;
}

export function LiveSpeedPanel({ onOpenSessionDetail, onOpenHistory }) {
  const [preferredMinutes, setPreferredMinutes] = useLocalStorage({
    key: "observer-live-history-minutes", defaultValue: DEFAULT_HISTORY_MINUTES, getInitialValueInEffect: false,
  });
  const historyMinutes = LIVE_HISTORY_MINUTES.includes(preferredMinutes) ? preferredMinutes : DEFAULT_HISTORY_MINUTES;
  const [preferredSource, setHistorySource] = useLocalStorage({
    key: "observer-live-history-source", defaultValue: "", getInitialValueInEffect: false,
  });
  const historySource = PLATFORM_OPTIONS.some(({ value }) => value === preferredSource) ? preferredSource : "";
  const state = useLiveSpeed(true, historyMinutes, historySource);
  const baseline = usePerformanceBaseline(state.data?.performanceBaseline?.generatedAt, state.data?.performanceBaseline?.status);
  return <LiveSpeedView {...state} historyMinutes={historyMinutes} onHistoryChange={setPreferredMinutes}
    historySource={historySource} onSourceChange={setHistorySource} onOpenHistory={onOpenHistory}
    onOpenSessionDetail={onOpenSessionDetail} baseline={baseline.data} onRefreshBaseline={baseline.refresh} baselineError={baseline.requestError} />;
}
