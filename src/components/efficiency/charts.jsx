/** Charts shared by the overview section and the efficiency tab. */
import { useState } from "react";
import { ActionIcon, Paper, SegmentedControl, Text, Tooltip, useComputedColorScheme } from "@mantine/core";
import { IconChartBar, IconTable } from "@tabler/icons-react";
import { ChartPlot } from "../data-chart";
import { loadOptions, quotaOptions, timelineOptions, tokenOptions, TOKEN_METRICS, ACTIVITY_SERIES } from "../../lib/efficiency-options";
import { agentLabel, formatBytes, formatDuration, formatPercent, formatTime, formatTokens, QUOTA_WINDOWS, UNAVAILABLE } from "../../lib/efficiency";

const useDark = () => useComputedColorScheme("light") === "dark";

function ChartCard({ title, note, controls, empty, headers, rows, children }) {
  const [table, setTable] = useState(false);
  return (
    <Paper component="section" className="eff-card" aria-label={title} p="sm">
      <header className="eff-card__head">
        <div>
          <h3>{title}</h3>
          {note ? <Text size="xs" c="dimmed">{note}</Text> : null}
        </div>
        <div className="eff-card__controls">
          {controls}
          {!empty && <Tooltip label={table ? "Zpět na graf" : "Zobrazit tabulku hodnot"}>
            <ActionIcon variant="subtle" color="gray" size="sm" aria-pressed={table}
              aria-label={table ? `Zpět na graf: ${title}` : `Tabulka hodnot: ${title}`} onClick={() => setTable((value) => !value)}>
              {table ? <IconChartBar size={16} /> : <IconTable size={16} />}
            </ActionIcon>
          </Tooltip>}
        </div>
      </header>
      {empty ? <div className="eff-card__empty">{empty}</div> : table ? (
        <div className="eff-scroll" tabIndex={0}>
          <table className="eff-table">
            <thead><tr>{headers.map((heading) => <th key={heading}>{heading}</th>)}</tr></thead>
            <tbody>{rows.map((row, index) => <tr key={index}>{row.map((value, column) => <td key={column}>{value}</td>)}</tr>)}</tbody>
          </table>
        </div>
      ) : children}
    </Paper>
  );
}

export function QuotaChart({ report, window, controls, note, title }) {
  const dark = useDark();
  const label = title || QUOTA_WINDOWS.find((item) => item.key === window).label;
  const providers = report.providers.filter((provider) => provider.quota[window].points.length);
  const span = report.range.to - report.range.from;
  const missing = report.providers.filter((provider) => !provider.quota[window].points.length).map((provider) => agentLabel(provider.provider));
  return (
    <ChartCard title={label} controls={controls}
      note={[note, "Využitá část limitu celého účtu.", missing.length && providers.length ? `Bez záznamu: ${missing.join(", ")}.` : ""].filter(Boolean).join(" ")}
      empty={providers.length ? null : "Pro zvolené období není žádný záznam kvóty."}
      headers={["Agent", "Čas", "Využito"]}
      rows={providers.flatMap((provider) => provider.quota[window].points.map(([t, used]) => [agentLabel(provider.provider), formatTime(t, span), formatPercent(used)])).slice(-200)}>
      <ChartPlot option={quotaOptions(providers, window, report.range, dark)} height={220} label={label} />
    </ChartCard>
  );
}

export function ActivityTimeline({ report, provider }) {
  const dark = useDark();
  const span = report.range.to - report.range.from;
  const rows = report.timeline.filter((row) => ACTIVITY_SERIES.some((series) => row[provider]?.[series.key]));
  const label = `Časová osa: ${agentLabel(provider)}`;
  return (
    <ChartCard title={label} note={`Jeden sloupec = ${formatDuration(report.bucketMs)}. Souběžné relace se v čase počítají jednou.`}
      empty={rows.length ? null : "V období není žádná doložená aktivita."}
      headers={["Začátek", ...ACTIVITY_SERIES.map((series) => series.label)]}
      rows={rows.map((row) => [formatTime(row.t, span), ...ACTIVITY_SERIES.map((series) => formatDuration(row[provider][series.key]))])}>
      <ChartPlot option={timelineOptions(report.timeline, provider, report.bucketMs, report.range, dark)} height={210} label={label} />
    </ChartCard>
  );
}

export function TokenChart({ report }) {
  const dark = useDark();
  const [metric, setMetric] = useState("output");
  const providers = report.providers.filter((provider) => provider.requests).map((provider) => provider.provider);
  const span = report.range.to - report.range.from;
  const value = (entry) => (!entry ? 0 : metric === "total" ? entry.input + entry.cacheRead + entry.cacheWrite + entry.output : entry[metric]);
  return (
    <ChartCard title="Spotřeba tokenů" note="Vstup je bez cache. Výstup zahrnuje tokeny uvažování."
      controls={<SegmentedControl size="xs" aria-label="Druh tokenů" data={TOKEN_METRICS} value={metric} onChange={setMetric} />}
      empty={providers.length ? null : "V období nejsou žádné požadavky na model."}
      headers={["Začátek", ...providers.map(agentLabel)]}
      rows={report.tokens.filter((row) => providers.some((provider) => row[provider]))
        .map((row) => [formatTime(row.t, span), ...providers.map((provider) => formatTokens(value(row[provider])))])}>
      <ChartPlot option={tokenOptions(report.tokens, providers, metric, report.range, dark)} height={220} label="Spotřeba tokenů" />
    </ChartCard>
  );
}

export function LoadChart({ report, metric }) {
  const dark = useDark();
  const cpu = metric === "cpuPercent";
  const title = cpu ? "Zatížení CPU agenty" : "Paměť RAM agentů";
  const providers = ["codex", "claude"].filter((provider) => report.load.totals[provider]
    && (!report.filters.provider || report.filters.provider === provider));
  const span = report.range.to - report.range.from;
  const format = cpu ? formatPercent : formatBytes;
  return (
    <ChartCard title={title}
      note={cpu ? "Průměr za interval, 100 % = jedno jádro." : "Součet RSS procesů; sdílená paměť se může započítat vícekrát."}
      empty={providers.length ? null : "Pro zvolené období nejsou měření procesů. Měří se jen za běhu monitoru."}
      headers={["Začátek", ...providers.map(agentLabel)]}
      rows={report.load.rows.filter((row) => row.system).map((row) => [formatTime(row.t, span),
        ...providers.map((provider) => (row[provider] ? format(row[provider][metric]) : UNAVAILABLE))])}>
      <ChartPlot option={loadOptions(report.load, metric, providers, report.range, dark)} height={200} label={title} />
    </ChartCard>
  );
}
