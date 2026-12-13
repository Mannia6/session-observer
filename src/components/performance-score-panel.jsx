import { useMemo, useState } from "react";
import { useComputedColorScheme } from "@mantine/core";
import { ChartPlot } from "./data-chart";
import { platformLabel as platform } from "../lib/formatters";

const LABELS = { T: "输出吞吐", L: "首段延迟", N: "工具节奏", R: "推理吞吐", H: "缓存命中", U: "工具耗时", S: "工具成功率" };
const CS_LABELS = { T: "Propustnost výstupu", L: "Čekání na začátek", N: "Četnost nástrojů", R: "Propustnost uvažování", H: "Využití cache", U: "Doba nástrojů", S: "Úspěšnost nástrojů" };
const WEIGHTS = { T: "30%", L: "20%", N: "15%", R: "10%", H: "10%", U: "10%", S: "5%" };
const number = (v, digits = 0) => Number(v).toLocaleString("cs-CZ", { maximumFractionDigits: digits });
const measure = (row) => row.id === "H" || row.id === "S" ? `${number(row.measure * 100, 1)}%`
  : row.id === "L" || row.id === "U" ? `${number(row.measure)} ms`
    : `${number(row.measure, 1)} ${row.id === "N" ? "za min" : "tok/s"}`;

export function PerformanceScorePanel({ live, baseline, fresh, onRefresh, error }) {
  const [selected, setSelected] = useState("");
  const [selectedModel, setSelectedModel] = useState("");
  const dark = useComputedColorScheme("light") === "dark";
  const agents = live?.agents || [];
  const agent = agents.find((a) => a.id === selected) || agents.find((a) => a.id === live?.performance?.agentId) || agents[0];
  const perf = agent?.performance;
  const comparable = baseline?.today === live?.performanceBaseline?.today && baseline?.generatedAt != null;
  const ownBaseline = comparable ? baseline.models?.find((row) => row.sourceType === agent?.sourceType && row.model === (perf?.model || "")) : null;
  const baseScore = ownBaseline?.score;
  const delta = fresh && perf?.score != null && baseScore != null ? perf.score / baseScore - 1 : null;
  const baselineRows = baseline?.models || [];
  const historyRow = baselineRows.find((r) => `${r.sourceType}|${r.model}` === selectedModel) || ownBaseline || baselineRows[0];
  const option = useMemo(() => ({
    animation: false, grid: { left: 45, right: 15, top: 14, bottom: 26 },
    tooltip: { trigger: "axis", renderMode: "richText", confine: true, valueFormatter: (v) => v == null ? "Nedostatek vzorků" : number(v) },
    xAxis: { type: "category", data: (historyRow?.trend || []).map((r) => r.day.slice(5)), axisLine: { show: false }, axisTick: { show: false }, axisLabel: { color: dark ? "#b0b7c4" : "#737d8c", fontSize: 10 } },
    yAxis: { type: "value", min: 0, splitNumber: 2, axisLabel: { color: dark ? "#b0b7c4" : "#737d8c", fontSize: 10 }, splitLine: { lineStyle: { color: dark ? "#303743" : "#e8ecf1", type: "dashed" } } },
    series: [{ id: "baseline", type: "line", name: "Denní skóre", connectNulls: false, symbolSize: 5, lineStyle: { width: 1.5 }, itemStyle: { color: "#4774ce" }, data: (historyRow?.trend || []).map((r) => r.score) }],
  }), [historyRow, dark]);
  const coverage = baseline?.coverage;
  const partial = coverage && (coverage.skippedLines || coverage.failedFiles || coverage.partialFiles);
  return <section className="performance-score" aria-label="Souhrnné skóre výkonu" data-testid="performance-score-panel">
    <div className="performance-score__head"><div><h3>Souhrnný výkon <span>1000 je pevná reference · měří efektivitu provádění</span></h3>
      {baseline?.status === "error" || error ? <p className="performance-score__error">Aktualizace základu selhala{baseline?.generatedAt ? " · zobrazuje se uložená hodnota" : ""}</p>
        : baseline?.status === "loading" ? <p>Aktualizace historického základu{baseline.generatedAt ? " · zobrazuje se uložená hodnota" : ""}</p>
          : partial ? <p>Část historie nebyla zahrnuta, podrobnosti jsou v přehledu ukazatelů.</p> : null}</div>
      <select aria-label="Hodnocená relace" value={agent?.id || ""} onChange={(e) => setSelected(e.target.value)} disabled={!agents.length}>
        {!agents.length ? <option value="">Žádné relace</option> : agents.map((a) => <option key={a.id} value={a.id}>{a.id === live?.performance?.agentId ? "Nejvyšší skóre · " : ""}{platform(a.sourceType)} · {a.title === a.sessionId ? a.project : a.title}</option>)}
      </select></div>
    <div className="performance-score__summary">
      <div><span>Aktuální skóre{perf?.form === "resting" ? " · nečinnost" : ""}</span><strong data-testid="performance-current">{fresh && perf?.shown != null ? number(perf.shown) : "—"}</strong><small>{perf?.n >= 3 ? `${perf.n} platných odpovědí${perf.provisional ? " · předběžné skóre" : ""}` : `Nedostatek vzorků · ${perf?.n || 0} / 3 platné odpovědi`}</small></div>
      <div><span>Čtrnáctidenní základ stejného modelu a platformy</span><strong data-testid="performance-baseline">{baseScore != null ? number(Math.round(baseScore)) : "—"}</strong><small>{baseline?.status === "loading" && !baseline.generatedAt ? "Prohledávání historie" : baseScore == null ? `Nedostatek vzorků · ${ownBaseline?.n || 0} / 20 platných odpovědí` : `${number(ownBaseline.n)} odpovědí · ${ownBaseline.days} dnů se vzorky`}</small></div>
      <div><span>Proti obvyklé hodnotě</span><strong className={delta > 0 ? "is-above" : delta < 0 ? "is-below" : ""} data-testid="performance-comparison">{delta == null ? "—" : `${delta > 0 ? "+" : delta < 0 ? "−" : "±"}${Math.floor(Math.abs(delta * 100) + 0.5)}%`}</strong><small>{perf?.model || "Čekání na vzorky modelu"}</small></div>
    </div>
    <details className="performance-score__details"><summary>Zobrazit 7 ukazatelů a historický základ</summary>
      <div className="performance-score__detail-grid">
        <div><h4>Složení aktuálního skóre</h4><table><thead><tr><th>Ukazatel</th><th>Váha</th><th>Naměřená hodnota</th><th>Dílčí skóre</th><th>Vzorky</th></tr></thead><tbody>
          {(perf?.components || Object.keys(LABELS).map((id) => ({ id, present: false, samples: 0 }))).map((row) => <tr key={row.id}><td>{CS_LABELS[row.id] || LABELS[row.id]}</td><td>{WEIGHTS[row.id]}</td><td>{row.present ? measure(row) : "Nedostatek vzorků"}</td><td>{row.present ? number(row.subScore) : "—"}</td><td>{row.samples}</td></tr>)}
        </tbody></table><p>Posledních 20 platných odpovědí za 30 minut; chybějící ukazatele se do vážení nezapočítávají. Při 3–9 vzorcích je skóre předběžné.</p></div>
        <div><div className="performance-score__history-head"><h4>Čtrnáctidenní základ modelu</h4><button type="button" onClick={onRefresh} disabled={!onRefresh || baseline?.status === "loading"}>{baseline?.status === "loading" ? "Aktualizace…" : baseline?.status === "error" || error ? "Zkusit znovu" : "Aktualizovat základ"}</button></div>
          <p>{baseline?.firstDay ? `${baseline.firstDay} — ${baseline.lastDay} · ${baseline.timezone}` : "Předchozích 14 úplných dnů bez dneška"}</p>
          {error || baseline?.error ? <p className="performance-score__error" role="alert">{(error || baseline.error) === "历史基线更新失败，可重试；已有缓存仍保留。" ? "Aktualizace historického základu selhala. Můžete ji zopakovat; uložená data zůstala zachována." : error || baseline.error}</p> : null}
          <select aria-label="Model historického základu" value={historyRow ? `${historyRow.sourceType}|${historyRow.model}` : ""} onChange={(e) => setSelectedModel(e.target.value)} disabled={!baselineRows.length}>
            {!baselineRows.length ? <option value="">Žádné historické vzorky</option> : baselineRows.map((r) => <option key={`${r.sourceType}|${r.model}`} value={`${r.sourceType}|${r.model}`}>{platform(r.sourceType)} · {r.model || "Neznámý model"} · {r.score == null ? "Nedostatek vzorků" : `${number(Math.round(r.score))} bodů`} · {r.n} odpovědí</option>)}
          </select>
          {historyRow ? <ChartPlot option={option} height={122} label="Denní výkon za 14 dní, dny s méně než 20 odpověďmi jsou prázdné" /> : <div className="performance-score__history-empty">Základ vznikne po 20 platných historických odpovědích.</div>}
          <p>Dny s méně než 20 odpověďmi jsou v grafu prázdné. Čtrnáctidenní základ se počítá ze všech vzorků, nikoli z průměru denních skóre.</p>
          <p>{coverage ? `Zpracováno ${coverage.scanned + coverage.cached} / ${coverage.files} záznamů${partial ? ` · přeskočeno řádků: ${coverage.skippedLines}, chybných souborů: ${coverage.failedFiles}, neúplných posledních řádků: ${coverage.partialFiles}` : ""}` : "Po prvním načtení se data ukládají do cache a aktualizují každých 10 minut a po změně dne."}</p>
        </div>
      </div><p className="performance-score__calibration">Pevné váhy a reference agent-speed vycházejí z osobních záznamů autora; nejsou průmyslovým standardem ani hodnocením kvality odpovědí. Přehled vybírá nejvyšší skóre z relací, které nejsou nečinné, a skóre agentů nesčítá.</p>
    </details>
  </section>;
}
