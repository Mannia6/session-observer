/** The "Efektivita agentů" tab: comparison, history, filters and single session detail. */
import { useEffect, useState } from "react";
import { Alert, Button, NativeSelect, Paper, SegmentedControl, Text, TextInput } from "@mantine/core";
import { IconX } from "@tabler/icons-react";
import { useEfficiency } from "../../hooks/use-efficiency";
import {
  agentLabel, formatBytes, formatCount, formatDuration, formatPercent, formatRate, formatShare, formatTime,
  formatTokens, modelTimeQuality, projectName, QUOTA_WINDOWS, RANGE_OPTIONS, sessionName, UNAVAILABLE,
} from "../../lib/efficiency";
import { ActivityTimeline, LoadChart, QuotaChart, TokenChart } from "./charts";

const INTERVALS = [2, 5, 10, 30, 60];
const EMPTY_FILTERS = { provider: "", model: "", effort: "", project: "", session: "" };
const KIND_LABELS = { model: "Vzdálený model", process: "Lokální proces", tool: "Nástroj", wait: "Čekání / kontrola", user: "Čekání na uživatele" };

const points = (value) => (value == null ? UNAVAILABLE : `${formatRate(value)} p. b.`);
const quota = (window, key) => (row) => points(row.quota[window][key]);
const consumed = (window) => (row) => {
  const usage = row.quota[window];
  if (usage.consumed == null) return UNAVAILABLE;
  return usage.partial ? `nejméně ${points(usage.consumed)} (neúplná historie od ${formatTime(usage.since, 2 * 86_400_000)})` : points(usage.consumed);
};

// One definition per compared value: label, how to read it, and what it means.
const COMPARISON = [
  ["Požadavky a kontroly", [
    ["Požadavky na model", (row) => formatCount(row.requests)],
    ["Požadavky za hodinu období", (row) => formatRate(row.requestsPerHour)],
    ["Požadavky za hodinu doložené aktivity", (row) => formatRate(row.requestsPerActiveHour)],
    ["Kontroly běžících procesů", (row) => formatCount(row.checks), "wait, prázdný write_stdin, TaskOutput a podobná volání"],
    ["Požadavky bezprostředně po čekání či kontrole", (row) => formatCount(row.requestsAfterCheck)],
    ["Volání nástrojů", (row) => formatCount(row.toolCalls)],
    ["Dokončená kola", (row) => formatCount(row.completedTurns), "záznam task_complete / turn_duration; nedokládá splnění úkolu"],
    ["Relace / pomocní agenti", (row) => `${formatCount(row.sessions)} / ${formatCount(row.subagents)}`],
  ]],
  ["Tokeny", [
    ["Vstup bez cache", (row) => formatTokens(row.requests ? row.tokens.input : null)],
    ["Cache read", (row) => formatTokens(row.requests ? row.tokens.cacheRead : null)],
    ["Cache write", (row) => formatTokens(row.requests ? row.tokens.cacheWrite : null)],
    ["Výstup", (row) => formatTokens(row.requests ? row.tokens.output : null)],
    ["z toho uvažování", (row) => formatTokens(row.tokens.reasoning)],
    ["Podíl vstupu z cache", (row) => formatShare(row.tokens.cacheShare)],
  ]],
  ["Čas (souběh se počítá jednou)", [
    ["Zpracování vzdáleným modelem", (row) => formatDuration(row.modelMs), "měřeno od odeslání požadavku, jinak odvozeno od posledního vstupu"],
    ["Původ času modelu", (row) => modelTimeQuality(row) || UNAVAILABLE],
    ["Lokální procesy", (row) => formatDuration(row.requests ? row.processMs : null), "Codex: doba běhu příkazu; Claude: od volání po výsledek, i s čekáním na povolení"],
    ["Ostatní nástroje", (row) => formatDuration(row.requests ? row.toolMs : null)],
    ["Model a lokální práce současně", (row) => formatDuration(row.requests ? row.overlapMs : null)],
    ["Čekání bez jiné práce", (row) => formatDuration(row.requests ? row.waitMs : null), "sleep, wait a kontroly, během kterých neběžel model ani proces"],
    ["Neznámá aktivita uvnitř kola", (row) => formatDuration(row.requests ? row.unknownMs : null), "součet přes relace"],
    ["Nečinnost mezi koly", (row) => formatDuration(row.requests ? row.idleMs : null), "součet přes relace"],
    ["Poměr model : lokální práce", (row) => (row.remoteToLocal == null ? UNAVAILABLE : `${formatRate(row.remoteToLocal, "", 2)} : 1`)],
    ["Čekání na obnovení kvóty", (row) => (!row.requests ? UNAVAILABLE
      : row.quotaWait.hits ? `${formatDuration(row.quotaWait.ms)} (${row.quotaWait.hits}× vyčerpáno)${row.quotaWait.unknownHits ? ", část neznámá" : ""}`
        : "Žádné vyčerpání v záznamech")],
  ]],
  ...QUOTA_WINDOWS.map((window) => [window.label, [
    ["Spotřebováno v období", consumed(window.key), "procentní body limitu, součet přes obnovení"],
    ["Za hodinu období", quota(window.key, "perHour")],
    ["Za hodinu doložené aktivity", quota(window.key, "perActiveHour")],
    ["Na dokončené kolo", quota(window.key, "perTurn")],
  ]]),
];

function Comparison({ report }) {
  return (
    <Paper component="section" className="eff-card" aria-label="Porovnání agentů" p="sm">
      <h3>Porovnání agentů</h3>
      {report.providers.some((row) => row.quotaNarrowed) && <Text size="xs" c="dimmed">Kvóta patří celému účtu, proto se při filtru modelu, úrovně, projektu nebo relace nepřepočítává.</Text>}
      <div className="eff-scroll">
        <table className="eff-table eff-compare">
          <thead><tr><th scope="col">Metrika</th>{report.providers.map((row) => <th scope="col" key={row.provider} className={`eff-agent-head eff-agent--${row.provider}`}><i aria-hidden="true" />{agentLabel(row.provider)}</th>)}</tr></thead>
          {COMPARISON.map(([group, rows]) => (
            <tbody key={group}>
              <tr className="eff-group"><th scope="rowgroup" colSpan={report.providers.length + 1}>{group}</th></tr>
              {rows.map(([label, value, hint]) => (
                <tr key={label}>
                  <th scope="row">{label}{hint ? <small>{hint}</small> : null}</th>
                  {report.providers.map((row) => <td key={row.provider}>{value(row)}</td>)}
                </tr>
              ))}
            </tbody>
          ))}
        </table>
      </div>
    </Paper>
  );
}

function Table({ label, note, headers, children }) {
  return (
    <Paper component="section" className="eff-card" aria-label={label} p="sm">
      <h3>{label}</h3>
      {note ? <Text size="xs" c="dimmed">{note}</Text> : null}
      <div className="eff-scroll eff-scroll--tall" tabIndex={0}>
        <table className="eff-table">
          <thead><tr>{headers.map((heading) => <th scope="col" key={heading}>{heading}</th>)}</tr></thead>
          <tbody>{children}</tbody>
        </table>
      </div>
    </Paper>
  );
}

function Models({ report }) {
  if (!report.models.length) return null;
  return (
    <Table label="Porovnání modelů" headers={["Agent", "Model", "Uvažování", "Požadavky", "Vstup", "Cache read", "Cache write", "Výstup", "Uvažování (tokeny)", "Cache", "Čas modelu", "Na aktivní hodinu"]}>
      {report.models.map((row) => (
        <tr key={`${row.provider}|${row.model}|${row.effort}`}>
          <td>{agentLabel(row.provider)}</td><td>{row.model || UNAVAILABLE}</td><td>{row.effort || UNAVAILABLE}</td>
          <td>{formatCount(row.requests)}</td><td>{formatTokens(row.tokens.input)}</td><td>{formatTokens(row.tokens.cacheRead)}</td>
          <td>{formatTokens(row.tokens.cacheWrite)}</td><td>{formatTokens(row.tokens.output)}</td><td>{formatTokens(row.tokens.reasoning)}</td>
          <td>{formatShare(row.tokens.cacheShare)}</td><td title={modelTimeQuality(row)}>{formatDuration(row.modelMs)}</td>
          <td>{formatRate(row.requestsPerActiveHour)}</td>
        </tr>
      ))}
    </Table>
  );
}

function Sessions({ report, onSelect }) {
  if (!report.sessions.length) return null;
  const span = report.range.to - report.range.from;
  return (
    <Table label="Relace" note={report.sessionCount > report.sessions.length ? `Zobrazeno ${report.sessions.length} nejnovějších z ${report.sessionCount}.` : "Kliknutím na název zobrazíte detail."}
      headers={["Relace", "Agent", "Projekt", "Poslední aktivita", "Model", "Požadavky", "Model (čas)", "Lokálně", "Kontroly", "Kola", "Pomocní"]}>
      {report.sessions.map((row) => (
        <tr key={`${row.provider}|${row.session}`}>
          <td><button type="button" className="eff-link" onClick={() => onSelect(row.session)}>{sessionName(row)}</button></td>
          <td>{agentLabel(row.provider)}</td><td title={row.project}>{projectName(row.project)}</td><td>{formatTime(row.end, span)}</td>
          <td>{row.models.join(", ") || UNAVAILABLE}</td><td>{formatCount(row.requests)}</td><td>{formatDuration(row.modelMs)}</td>
          <td>{formatDuration(row.localMs)}</td><td>{formatCount(row.checks)}</td><td>{formatCount(row.completedTurns)}</td><td>{formatCount(row.subagents)}</td>
        </tr>
      ))}
    </Table>
  );
}

function Detail({ report }) {
  if (!report.detail) return null;
  const span = report.range.to - report.range.from;
  return (
    <>
      <Table label="Detail relace: hlavní a pomocní agenti" headers={["Agent", "Typ", "Model", "Uvažování", "Požadavky", "Výstup", "Čas modelu", "Lokálně", "Čekání", "Kontroly"]}>
        {report.detail.agents.map((row) => (
          <tr key={row.agent}>
            <td>{String(row.agent).slice(0, 12)}</td><td>{row.subagent ? "pomocný" : "hlavní"}</td><td>{row.model || UNAVAILABLE}</td><td>{row.effort || UNAVAILABLE}</td>
            <td>{formatCount(row.requests)}</td><td>{formatTokens(row.tokens.output)}</td><td>{formatDuration(row.modelMs)}</td>
            <td>{formatDuration(row.localMs)}</td><td>{formatDuration(row.waitMs)}</td><td>{formatCount(row.checks)}</td>
          </tr>
        ))}
      </Table>
      <Table label="Detail relace: poslední úseky" headers={["Začátek", "Druh", "Nástroj / model", "Trvání", "Původ", "Agent"]}>
        {report.detail.spans.map((row, index) => (
          <tr key={index}>
            <td>{formatTime(row.start, span)}</td><td>{KIND_LABELS[row.kind] || row.kind}</td><td>{row.name}</td>
            <td>{formatDuration(row.end - row.start)}</td><td>{row.quality === "measured" ? "změřeno" : "odvozeno"}</td><td>{row.subagent ? "pomocný" : "hlavní"}</td>
          </tr>
        ))}
      </Table>
    </>
  );
}

function Machine({ report, live, liveError }) {
  const system = live?.live?.system;
  const monitor = live?.live?.monitor;
  const totals = ["codex", "claude"].filter((provider) => report.load.totals[provider]);
  return (
    <Paper component="section" className="eff-card" aria-label="Notebook" p="sm">
      <h3>Notebook</h3>
      <Text size="xs" c="dimmed">Jen procesy prostředí, ve kterém běží monitor (ve WSL nejsou vidět procesy Windows).</Text>
      {liveError || (live && !live.supported) ? <Alert color="yellow" role="status">Sledování procesů není dostupné{liveError ? `: ${liveError}` : " na tomto systému"}.</Alert> : null}
      <dl className="eff-facts">
        <div><dt>CPU celkem nyní</dt><dd>{system ? formatPercent(system.cpuPercent) : UNAVAILABLE}</dd></div>
        <div><dt>RAM obsazená nyní</dt><dd>{system ? `${formatBytes(system.memUsedBytes)} z ${formatBytes(system.memTotalBytes)}` : UNAVAILABLE}</dd></div>
        <div><dt>Hlavní proces monitoru</dt><dd>{monitor?.cpuPercent != null ? `${formatPercent(monitor.cpuPercent)} CPU, ${formatBytes(monitor.rssBytes)}` : UNAVAILABLE}</dd></div>
        <div><dt>Monitorováno v období</dt><dd>{formatDuration(report.load.monitoredMs)}</dd></div>
        <div><dt>Uspání v období (zjištěné)</dt><dd>{formatDuration(report.sleepMs)}</dd></div>
        {totals.map((provider) => {
          const total = report.load.totals[provider];
          return <div key={provider}><dt>{agentLabel(provider)} v období</dt><dd>CPU čas {formatDuration(total.cpuSec * 1000)} · max {formatBytes(total.rssMaxBytes)} · max {total.processesMax} proc.</dd></div>;
        })}
      </dl>
    </Paper>
  );
}

export function EfficiencyWorkspace({ refreshSignal = 0 }) {
  const [range, setRange] = useState("24h");
  const [custom, setCustom] = useState({ from: "", to: "" });
  const [filters, setFilters] = useState(EMPTY_FILTERS);
  const toIso = (value) => (value ? new Date(value).toISOString() : "");
  const query = {
    range,
    ...(range === "custom" ? { from: toIso(custom.from), to: toIso(custom.to) } : {}),
    ...Object.fromEntries(Object.entries(filters).filter(([, value]) => value)),
  };
  const { report, stale, error, live, liveError, setSamplingInterval, refresh } = useEfficiency(query);
  useEffect(() => { if (refreshSignal) refresh(); }, [refreshSignal, refresh]);
  const shown = report || stale;
  const options = shown?.options;
  const set = (name) => (event) => {
    const { value } = event.currentTarget;
    setFilters((current) => ({ ...current, [name]: value }));
  };
  const select = (name, label, data) => (
    <NativeSelect label={label} value={filters[name]} onChange={set(name)}
      data={[{ value: "", label: "Vše" }, ...data,
        ...(filters[name] && !data.some((item) => item.value === filters[name]) ? [{ value: filters[name], label: filters[name] }] : [])]} />
  );
  const active = Object.values(filters).some(Boolean);
  const invalidRange = range === "custom" && custom.from && custom.to && !(new Date(custom.to) > new Date(custom.from));

  return (
    <div className="eff-workspace">
      <Paper component="section" className="eff-card eff-filters" aria-label="Filtry efektivity" p="sm">
        <div className="eff-filters__row">
          <SegmentedControl size="xs" aria-label="Časové období" data={RANGE_OPTIONS} value={range} onChange={setRange} />
          {range === "custom" && <>
            <TextInput type="datetime-local" label="Od" value={custom.from} onChange={(event) => { const { value } = event.currentTarget; setCustom((current) => ({ ...current, from: value })); }} />
            <TextInput type="datetime-local" label="Do" value={custom.to} onChange={(event) => { const { value } = event.currentTarget; setCustom((current) => ({ ...current, to: value })); }} />
          </>}
        </div>
        <div className="eff-filters__row">
          {select("provider", "Poskytovatel", [{ value: "codex", label: "Codex" }, { value: "claude", label: "Claude Code" }])}
          {select("model", "Model", (options?.models || []).map((value) => ({ value, label: value })))}
          {select("effort", "Úroveň uvažování", (options?.efforts || []).map((value) => ({ value, label: value })))}
          {select("project", "Projekt", (options?.projects || []).map((value) => ({ value, label: `${projectName(value)} (${value})` })))}
          {select("session", "Relace", (options?.sessions || []).map((session) => ({ value: session.id, label: sessionName(session) })))}
          <NativeSelect label="Měření CPU a RAM po" disabled={!live} value={String(live?.intervalSeconds || 5)}
            data={[...new Set([...INTERVALS, live?.intervalSeconds || 5])].sort((a, b) => a - b).map((value) => ({ value: String(value), label: `${value} s` }))}
            onChange={(event) => { setSamplingInterval(Number(event.currentTarget.value)).catch(() => {}); }} />
          {active && <Button variant="subtle" color="gray" size="xs" leftSection={<IconX size={14} />} onClick={() => setFilters(EMPTY_FILTERS)}>Zrušit filtry</Button>}
        </div>
      </Paper>

      {error ? <Alert color="red" role="alert">Statistiky nejsou dostupné: {error} <Button variant="default" size="xs" onClick={refresh}>Zkusit znovu</Button></Alert> : null}
      {invalidRange ? <Alert color="yellow" role="alert">Konec vlastního rozsahu musí být po začátku.</Alert> : null}
      {range === "custom" && !(custom.from && custom.to) ? <Text size="sm" c="dimmed">Zadejte začátek a konec vlastního rozsahu (nejvýše 92 dní).</Text> : null}
      {!shown ? (!error && range !== "custom" && <Text size="sm" c="dimmed" role="status">Načítají se záznamy agentů…</Text>) : (
        <div className={`eff-workspace__body${report ? "" : " is-stale"}`} aria-busy={!report}>
          <Text size="xs" c="dimmed" role="status">
            Období {formatTime(shown.range.from, 2 * 86_400_000)} – {formatTime(shown.range.to, 2 * 86_400_000)}, obnoveno {new Date(shown.generatedAt).toLocaleTimeString("cs-CZ")}.
            {shown.status === "loading" ? ` Zpracovávají se starší záznamy, zbývá souborů: ${shown.source.pendingFiles}. Čísla nejsou úplná.` : ""}
            {shown.source.failedFiles || shown.source.skippedLines ? ` Nečitelné soubory: ${shown.source.failedFiles}, přeskočené řádky: ${shown.source.skippedLines}.` : ""}
          </Text>
          <Comparison report={shown} />
          <Models report={shown} />
          <div className="eff-grid">{QUOTA_WINDOWS.map((window) => <QuotaChart key={window.key} report={shown} window={window.key} />)}</div>
          {shown.providers.map((provider) => <ActivityTimeline key={provider.provider} report={shown} provider={provider.provider} />)}
          <TokenChart report={shown} />
          <div className="eff-grid"><LoadChart report={shown} metric="cpuPercent" /><LoadChart report={shown} metric="rssBytes" /></div>
          {filters.model || filters.effort ? <Text size="xs" c="dimmed">Měření procesů nelze přiřadit modelu; grafy CPU a RAM jsou bez tohoto filtru.</Text> : null}
          <Machine report={shown} live={live} liveError={liveError} />
          <Detail report={shown} />
          <Sessions report={shown} onSelect={(session) => setFilters((current) => ({ ...current, session }))} />
        </div>
      )}
      <Paper component="section" className="eff-card" aria-label="Jak se hodnoty získávají" p="sm">
        <details>
          <summary>Jak se hodnoty získávají a co dostupné není</summary>
          <ul>
            <li>Vše se čte z místních záznamů Codex CLI a Claude Code a ze souborů systému /proc. Žádné dotazy na API ani na další modely.</li>
            <li>Požadavek na model = jedna odpověď s vlastním identifikátorem; opakované řádky a kopie historie ve větvených relacích se počítají jednou. Kumulativní čítače se nesčítají.</li>
            <li>Čas modelu u Claude Code je od zalogovaného odeslání po poslední blok odpovědi. U Codexu je odvozený od posledního vstupu po záznam spotřeby, zahrnuje i síť a frontu.</li>
            <li>Dokončené kolo není ověřeně splněná úloha. Spotřeba na úlohu proto není k dispozici; uvádí se jen na kolo.</li>
            <li>Kvóta je údaj celého účtu (i z jiných zařízení). Historii kvóty Claude Code logy neobsahují, sbírá ji monitor od svého nasazení.</li>
            <li>CPU a RAM se měří jen za běhu monitoru. Proces, který vznikne i skončí mezi dvěma měřeními, se započte jen tehdy, když jeho čas převezme rodič.</li>
            <li>Procesy sdílené služby Codexu nelze přiřadit konkrétní relaci.</li>
          </ul>
        </details>
      </Paper>
    </div>
  );
}
