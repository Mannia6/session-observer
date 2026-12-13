import { useState } from "react";
import { formatFullDateTime, formatNumber } from "../../lib/formatters";
import styles from "./analysis.module.css";

const seconds = (value) => value == null ? "—" : `${(value / 1000).toFixed(2)} s`;
const unavailable = { "missing-start": "Chybí začátek", "invalid-interval": "Neplatný interval", "missing-usage": "Chybí využití", unfinished: "Nedokončeno" };

export function ResponsePerformancePanel({ performance, onOpenEvent }) {
  const [expanded, setExpanded] = useState(false);
  if (!performance) return null;
  const rows = performance.responses || [];
  const measured = performance.measuredResponses || 0;
  const visible = rows.slice(expanded ? -100 : -20).reverse();
  return <section className={styles.performance} aria-label="Výkon odpovědí">
    <div className={styles.heading}><h3>Výkon odpovědí</h3><span className={styles.basis}>Odhad podle časů v záznamech</span></div>
    <p className={styles.muted}>Rychlost výstupu zahrnuje čekání na první obsah; měří se podle záznamů, nástroje se počítají zvlášť.</p>
    <div className={styles.performanceMetrics}>
      <div><small>Rychlost výstupu odpovědí</small><strong>{performance.outputTokensPerSecond == null ? "—" : performance.outputTokensPerSecond.toFixed(1)}<span>tok/s</span></strong><small>Platný výstup ÷ celková doba platných odpovědí</small></div>
      <div><small>Čekání na první obsah · medián</small><strong>{seconds(performance.firstContentP50Ms)}</strong><small>{formatNumber(performance.firstContentSamples || 0)} časových vzorků obsahu</small></div>
      <div><small>Platné / rozpoznané odpovědi</small><strong>{measured} / {rows.length}</strong><small>Pouze aktuální načtený rozsah, nejvýše 1 000 událostí</small></div>
    </div>
    {!measured ? <p className={styles.muted}>Žádné měřitelné odpovědi</p> : null}
    {rows.length ? <details className={styles.responseDetails}>
      <summary>Podrobnosti odpovědí</summary>
      <p className={styles.muted}>První obsah je čas prvního zápisu do záznamu, nikoli doba do prvního tokenu serveru. Intervaly pod 0,5 s se počítají jako 0,5 s.</p>
      <div className={styles.scroll}><table className={`${styles.table} ${styles.responseTable}`}>
        <thead><tr><th>Odpověď / model</th><th>Výstupní tokeny</th><th>Doba odpovědi</th><th>Čekání na začátek</th><th>Rychlost výstupu</th></tr></thead>
        <tbody>{visible.map((row, i) => <tr key={row.id || row.eventId || i}>
          <td><button className={styles.link} disabled={!row.eventId} aria-label={`Zobrazit záznam odpovědi ${rows.indexOf(row) + 1}`} onClick={() => onOpenEvent?.({ eventId: row.eventId })}>{formatFullDateTime(row.time)}</button><br /><small>{row.model}</small></td>
          <td>{row.outputTokens == null ? "—" : formatNumber(row.outputTokens)}</td>
          <td title={row.durationAdjusted ? "Vypočteno s minimálním intervalem 0,5 s" : undefined}>{seconds(row.durationMs)}{row.durationAdjusted ? " *" : ""}</td>
          <td>{seconds(row.firstContentMs)}</td>
          <td>{row.outputTokensPerSecond == null ? <small>{unavailable[row.reason] || "Neznámé"}</small> : `${row.outputTokensPerSecond.toFixed(1)} tok/s`}</td>
        </tr>)}</tbody>
      </table></div>
      {rows.length > 20 ? <button className={`${styles.link} ${styles.moreResponses}`} onClick={() => setExpanded((value) => !value)}>
        {expanded ? "Zobrazit jen posledních 20" : `Zobrazit posledních ${Math.min(100, rows.length)} odpovědí`}
      </button> : null}
    </details> : null}
  </section>;
}
