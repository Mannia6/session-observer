import { useEffect, useState } from "react";
import { Button, Drawer, Group, NumberInput, Progress, Select, TextInput } from "@mantine/core";
import { apiClient, errorMessage } from "../../api/client";
import { formatBytes, formatFullDateTime, formatNumber } from "../../lib/formatters";
import { useAnalysisRequest } from "../../hooks/use-analysis-request";
import { ResponsePerformancePanel } from "./response-performance-panel";
import styles from "./analysis.module.css";

const money = (value) => `$${Number(value || 0).toFixed(4)}`;

function RequestState({ loading, error, reload }) {
  if (loading) return <p role="status" className={styles.muted}>Načítání analytických dat...</p>;
  if (error) return <Group><p role="alert" className={styles.error}>{error}</p><Button size="xs" variant="subtle" onClick={reload}>Zkusit znovu</Button></Group>;
  return null;
}

export function SessionAnalysisPanel({ sessionId, revision, view, onOpenSession, onOpenEvent }) {
  const state = useAnalysisRequest((options) => apiClient.fetchSessionAnalysis(sessionId, options), sessionId, revision);
  const data = state.data;
  return <div className={styles.root}>
    <RequestState {...state} />
    {data && view === "usage" ? <ResponsePerformancePanel key={sessionId} performance={data.performance} onOpenEvent={onOpenEvent} /> : null}
    {data && view === "usage" ? <section className={styles.section}>
      <div className={styles.heading}><h3>Náklady kol a doba nástrojů</h3><Button size="xs" variant="subtle" onClick={state.reload}>Aktualizovat analýzu</Button></div>
      <p className={styles.muted}>Posledních {formatNumber(data.events)} událostí{data.hasEarlierEvents ? ", bez starších záznamů" : ""}. Doba se páruje podle ID volání; součet paralelních volání není délkou relace.</p>
      <div className={styles.scroll}><table className={styles.table}><thead><tr><th>Dotaz / kolo</th><th>Token</th><th>Odhad nákladů</th><th>Spárováno / volání</th><th>Celková doba nástrojů</th></tr></thead>
        <tbody>{data.turns.slice().reverse().map((turn, i) => <tr key={turn.id || i}>
          <td><button className={styles.link} onClick={() => onOpenEvent?.({ eventId: turn.id })}>{turn.partial && turn.title === "窗口开始前的轮次" ? "Kolo začalo před načteným rozsahem" : turn.title || "Dotaz bez textu"}</button><br /><small>{formatFullDateTime(turn.time)}{turn.partial ? " · Neúplné kolo" : ""}</small></td>
          <td>{formatNumber(turn.tokens)}</td><td>{money(turn.cost)}{turn.unpricedTokens > 0 ? <small><br />{formatNumber(turn.unpricedTokens)} Neoceněno</small> : null}</td>
          <td>{turn.pairedTools} / {turn.tools}</td><td>{turn.pairedTools ? `${(turn.toolTimeMs / 1000).toFixed(1)} s` : "Neznámé"}</td>
        </tr>)}</tbody></table></div>
    </section> : null}
    {data && view === "artifacts" ? <>
      <section className={styles.section}><h3>Přiřazení agentů</h3>
        <div className={styles.metrics}><div><small>Tokeny této relace</small><strong>{formatNumber(data.relations.ownTokens)}</strong></div>
          <div><small>Tokeny podřízených agentů</small><strong>{formatNumber(data.relations.childTokens)}</strong></div>
          <div><small>Odhad nákladů podřízených agentů</small><strong>{money(data.relations.childCost)}</strong></div></div>
        <p className={styles.muted}>Podřízení agenti se počítají zvlášť; součet včetně podřízených se znovu nezapočítává do celkového přehledu.</p>
        {data.relations.parent ? <Button variant="subtle" size="xs" onClick={() => onOpenSession?.(data.relations.parent)}>Otevřít nadřazenou relaci</Button> : null}
        {data.relations.children.length ? <table className={styles.table}><thead><tr><th>Podřízený agent</th><th>Úroveň</th><th>Token</th><th>Odhad nákladů</th></tr></thead><tbody>
          {data.relations.children.map((child) => <tr key={child.sessionId}><td><button className={styles.link} onClick={() => onOpenSession?.(child)}>{child.displayTitle || child.agentId || child.sessionId}</button></td>
            <td>{child.depth}</td><td>{formatNumber(child.attributedTokens)}</td><td>{money(child.estimatedUsd)}</td></tr>)}
        </tbody></table> : <p className={styles.muted}>Nebyly nalezeny záznamy podřízených agentů</p>}
      </section>
      <section className={styles.section}><h3>Doklady výsledků z Gitu</h3><p className={styles.muted}>{({
        "工作目录不存在": "Pracovní adresář neexistuje",
        "会话时间不完整": "Čas relace je neúplný",
        "会话时间窗口内的仓库提交；时间相关不代表由该会话创建": "Commity v časovém rozsahu relace; časová souvislost neprokazuje, že je vytvořila tato relace.",
        "无 Git 仓库、查询超时或输出超出限制": "Chybí Git repozitář, vypršel čas dotazu nebo byl překročen limit výstupu.",
      })[data.git.basis || data.git.reason] || data.git.basis || data.git.reason}</p>
        {data.git.available ? <><p><small>{data.git.root}</small></p><table className={styles.table}><thead><tr><th>Commit</th><th>Čas</th><th>Popis</th></tr></thead><tbody>
          {data.git.commits.map((commit) => <tr key={commit.hash}><td><code title={commit.hash}>{commit.hash.slice(0, 10)}</code></td><td>{formatFullDateTime(commit.time)}</td><td>{commit.subject}</td></tr>)}
        </tbody></table>{!data.git.commits.length ? <p className={styles.muted}>V tomto časovém rozsahu nebyl nalezen commit; z toho nelze usuzovat na výsledek relace.</p> : null}
        {data.git.truncated ? <p>Zobrazeno jen posledních 50 položek</p> : null}</> : null}
      </section>
    </> : null}
  </div>;
}

function PricebookEditor() {
  const state = useAnalysisRequest(apiClient.fetchPricebook, "pricebook");
  const [draft, setDraft] = useState({ model: "", from: "", until: "", serviceTier: "standard", input: 0, output: 0, cacheRead: 0, cacheCreation: 0 });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [saved, setSaved] = useState(false);
  async function save(rates) {
    setBusy(true); setError(""); setSaved(false);
    try { await apiClient.savePricebook(rates); state.reload(); setSaved(true); }
    catch (reason) { setError(reason.message); }
    finally { setBusy(false); }
  }
  return <section className={styles.section}><h4>Vlastní historické ceny</h4><p className={styles.muted}>USD / milion tokenů. Název modelu musí přesně odpovídat; koncové datum se nezahrnuje. Bez historické ceny jde pouze o orientační odhad, nikoli skutečnou fakturu.</p>
    <RequestState {...state} />
    {state.data ? <>
      <Group grow align="end"><TextInput size="xs" label="Název modelu" value={draft.model} onChange={(event) => setDraft({ ...draft, model: event.currentTarget.value })} />
        <TextInput type="date" size="xs" label="Platnost od" value={draft.from} onChange={(event) => setDraft({ ...draft, from: event.currentTarget.value })} />
        <TextInput type="date" size="xs" label="Platnost do" value={draft.until} onChange={(event) => setDraft({ ...draft, until: event.currentTarget.value })} />
        <Select size="xs" label="Úroveň služby" value={draft.serviceTier} data={[{ value: "standard", label: "Standard" }, { value: "fast", label: "Fast / Priority" }]} onChange={(value) => setDraft({ ...draft, serviceTier: value })} />
      </Group>
      <Group grow align="end" mt="xs">{[["input", "Vstup mimo cache"], ["cacheRead", "Čtení z cache"], ["cacheCreation", "Zápis do cache"], ["output", "Výstup"]].map(([key, label]) =>
        <NumberInput key={key} size="xs" label={label} min={0} decimalScale={6} value={draft[key]} onChange={(value) => setDraft({ ...draft, [key]: value })} />)}
        <Button size="xs" loading={busy} disabled={!draft.model.trim()} onClick={() => save([...state.data.rates, { ...draft, model: draft.model.trim() }])}>Přidat cenu</Button></Group>
      {state.data.rates.length ? <table className={styles.table}><thead><tr><th>Model / období platnosti</th><th>Vstup / čtení / zápis / výstup</th><th>Akce</th></tr></thead><tbody>
        {state.data.rates.map((rate, i) => <tr key={`${rate.model}-${i}`}><td>{rate.model}<br /><small>{rate.from || "Bez omezení"} až {rate.until || "Bez omezení"} · {rate.serviceTier || "Všechny úrovně"}</small></td>
          <td>{[rate.input, rate.cacheRead, rate.cacheCreation, rate.output].join(" / ")}</td><td><Button size="xs" variant="subtle" color="red" disabled={busy} onClick={() => save(state.data.rates.filter((_, index) => index !== i))}>Odebrat</Button></td></tr>)}
      </tbody></table> : null}
    </> : null}
    {error ? <p className={styles.error} role="alert">{error}</p> : null}{saved ? <p role="status">Cena byla uložena. Historii upravíte tlačítkem přepočtu nahoře na stránce.</p> : null}
  </section>;
}

function AuditBody({ summary, revision }) {
  const state = useAnalysisRequest(apiClient.fetchAudit, revision);
  const provenance = summary?.provenance;
  return <div className={styles.root}>
    <p className={styles.muted}>Verze parseru {provenance?.parserVersion || "Neznámé"} · Verze ceníku {provenance?.pricingVersion || "Neznámé"}. Rozdíly při přepočtu mohou zahrnovat i přidané, odstraněné nebo změněné záznamy.</p>
    <RequestState {...state} />
    {(state.data?.runs || []).map((run) => <details key={run.id} className={styles.section}>
      <summary>{formatFullDateTime(run.at)} · {run.changeCount} změněných relací · {(run.durationMs / 1000).toFixed(1)} s</summary>
      <div className={styles.metrics}><div><small>Tokeny před → po</small><strong>{run.before ? formatNumber(run.before.tokens) : "Bez základu"} → {formatNumber(run.after.tokens)}</strong></div>
        <div><small>Odhad nákladů před → po</small><strong>{run.before ? money(run.before.cost) : "Bez základu"} → {money(run.after.cost)}</strong></div><div><small>Zdrojové soubory</small><strong>{run.sourceCount}</strong></div></div>
      <table className={styles.table}><thead><tr><th>Relace</th><th>Změna tokenů</th><th>Změna nákladů</th></tr></thead><tbody>{run.changes.map((change) =>
        <tr key={change.id}><td>{change.id}</td><td>{formatNumber(change.after.tokens - change.before.tokens)}</td><td>{money(change.after.cost - change.before.cost)}</td></tr>)}</tbody></table>
      {run.changesTruncated ? <small>Zobrazeno pouze prvních 200 rozdílů</small> : null}
    </details>)}
    {!state.loading && !state.data?.runs.length ? <p className={styles.muted}>Přepočet zatím neproběhl; první přepočet vytvoří základ pro audit.</p> : null}
    <details className={styles.section}><summary>Podklad pro ocenění</summary><p className={styles.muted}>Přednost mají částky ze záznamu, potom místní historické ceny; ostatní částky jsou pouze orientační. Hodnota assumed značí chybějící úroveň služby v záznamu.</p>
      <table className={styles.table}><thead><tr><th>Model</th><th>Zdroj ceny</th><th>Podklad úrovně</th></tr></thead><tbody>{(summary?.tokens?.cost?.byModel || []).map((row) =>
        <tr key={row.model}><td>{row.model}</td><td>{row.pricingSources?.join(" / ") || "Neznámé"}</td><td>{row.tierSources?.join(" / ") || "Neznámé"}</td></tr>)}</tbody></table>
    </details>
    <details className={styles.section}><summary>Zdrojové soubory a pokrytí parseru</summary><p className={styles.muted}>{provenance?.sourceCount || 0} zdrojových souborů · {provenance?.oversizedLines || 0} příliš velkých záznamů · {provenance?.invalidLines || 0} neplatných záznamů</p>
      <div className={styles.scroll}>{(provenance?.files || []).map((file) => <div key={file.file} className={styles.source}>
        <span title={`${file.file}\n${file.signature}`}>{file.file}</span><code>{formatBytes(file.bytes)}</code></div>)}</div>{provenance?.filesTruncated ? <small>Zobrazeno pouze prvních 200 souborů</small> : null}</details>
    <PricebookEditor />
  </div>;
}

export function StatisticsAudit({ summary, revision }) {
  const [opened, setOpened] = useState(false);
  return <details className={styles.disclosure} onToggle={(event) => setOpened(event.currentTarget.open)}>
    <summary>Audit statistik a historické ceny</summary>{opened ? <AuditBody summary={summary} revision={revision} /> : null}
  </details>;
}

export function DiagnosticsDrawer({ opened, onClose, onCapabilities }) {
  const [data, setData] = useState(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (!opened) return undefined;
    const controller = new AbortController();
    let timer;
    const read = async () => {
      try { const next = await apiClient.fetchDiagnostics({ signal: controller.signal }); if (!controller.signal.aborted) { setData(next); setError(""); onCapabilities?.(next); } }
      catch (reason) { if (!controller.signal.aborted) setError(reason.message); }
      if (!controller.signal.aborted) timer = setTimeout(read, 2000);
    };
    read();
    return () => { controller.abort(); clearTimeout(timer); };
  }, [opened, onCapabilities]);
  async function action(kind) {
    setBusy(true);
    try { if (kind === "cancel") await apiClient.cancelQuery(data.active.id); else await apiClient.recoverDiagnostics(); }
    catch (reason) { setError(reason.message); }
    finally { setBusy(false); }
  }
  return <Drawer opened={opened} onClose={onClose} position="right" title="Diagnostika služby" size="lg"><div className={styles.root}>
    {error ? <p role="alert" className={styles.error}>{error}</p> : null}
    {!data ? <p role="status">Načítání provozního stavu...</p> : <>
      <div className={styles.metrics}><div><small>Celkové RSS</small><strong>{formatBytes(data.combinedRss)}</strong></div><div><small>Hlavní proces</small><strong>{formatBytes(data.mainRss)}</strong></div><div><small>Proces dotazů</small><strong>{formatBytes(data.workerRss)}</strong></div></div>
      <Progress value={Math.min(100, data.combinedRss / data.budget * 100)} color={data.combinedRss > data.budget * 0.85 ? "orange" : "teal"} size="sm" />
      <p className={styles.muted}>Naměřené maximum {formatBytes(data.peakRss)} · Ochranný limit dotazu {formatBytes(data.budget)}</p>
      <section className={styles.section}><h3>Aktuální úloha</h3><p>{data.active?.operation || "Nečinný"} · Ve frontě {data.queued}</p>
        {data.active?.progress ? <p>{data.active.progress.phase} · {data.active.progress.completed} / {data.active.progress.total}</p> : null}
        {data.active ? <Button size="xs" variant="light" color="orange" loading={busy} onClick={() => action("cancel")}>Zrušit aktuální dotaz</Button> : null}
      </section>
      <section className={styles.section}><h3>Sledování souborů</h3><p>Poslední kontrola {formatFullDateTime(data.watchers?.lastCheckedAt)}</p><p>Poslední změna {formatFullDateTime(data.watchers?.lastChangeAt)}</p>
        <p className={styles.muted}>Původní relace {data.allowSourceMutations ? "Ruční změny povoleny" : "Pouze pro čtení"} · {data.watchers?.watchedPaths?.length || 0} sledovaných adresářů</p>
        {data.watchers?.lastError ? <p className={styles.error}>{data.watchers.lastError}</p> : null}
        <Button variant="light" size="xs" loading={busy} onClick={() => action("recover")}>Obnovit sledování a proces dotazů</Button>
      </section>
      <section className={styles.section}><h3>Poslední úlohy</h3>{data.history.map((job) => <div className={styles.job} key={job.id}>
        <span>{job.operation} · {({ completed: "Dokončeno", cancelled: "Zrušeno", failed: "Selhalo" })[job.status] || job.status} · {(job.durationMs / 1000).toLocaleString("cs-CZ", { minimumFractionDigits: 1, maximumFractionDigits: 1 })} s</span><small>{formatFullDateTime(job.endedAt)}</small>{job.error ? <small className={styles.error}>{errorMessage(job.error)}</small> : null}
      </div>)}</section>
    </>}
  </div></Drawer>;
}
