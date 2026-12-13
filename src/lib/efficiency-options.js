/** ECharts options of the efficiency views. Provider colours match the rest of the monitor. */
import { CHART_COLORS } from "./chart-options";
import { AGENTS, formatBytes, formatDuration, formatPercent, formatTime, formatTokens } from "./efficiency";

export const AGENT_COLORS = {
  light: { codex: CHART_COLORS.codex, claude: CHART_COLORS.claude, system: "#8b93a1" },
  dark: { codex: "#90b4ed", claude: "#dfb78d", system: "#7d8695" },
};
// Validated for colour blindness on both surfaces.
export const ACTIVITY_SERIES = [
  { key: "model", label: "Vzdálený model", light: "#4a5fd0", dark: "#6f7fe0" },
  { key: "local", label: "Lokální nástroje a procesy", light: "#1f9d6e", dark: "#21996b" },
  { key: "wait", label: "Čekání a kontroly", light: "#c2851f", dark: "#b57d1e" },
  { key: "unknown", label: "Neznámá aktivita", light: "#c2528f", dark: "#c4568f" },
];

function base(dark) {
  const text = dark ? "#b0b7c4" : "#667181", line = dark ? "#303743" : "#e8ecf1";
  return {
    text, line,
    option: {
      backgroundColor: "transparent", animation: false,
      textStyle: { color: text, fontSize: 11 },
      grid: { left: 56, right: 16, top: 34, bottom: 26 },
      legend: { top: 0, right: 0, textStyle: { color: text, fontSize: 11 }, itemWidth: 14, itemHeight: 8 },
      tooltip: {
        trigger: "axis", renderMode: "richText", confine: true,
        backgroundColor: dark ? "#222831" : "#ffffff", borderColor: line,
        textStyle: { color: dark ? "#f0f2f5" : "#202733", fontSize: 12 },
      },
    },
  };
}

const valueAxis = (style, formatter, extra = {}) => ({
  type: "value", min: 0, splitNumber: 3, ...extra,
  axisLabel: { color: style.text, formatter },
  splitLine: { lineStyle: { color: style.line, type: "dashed" } },
});
const categoryAxis = (style, times, range) => ({
  type: "category", data: times.map((t) => formatTime(t, range)),
  axisLabel: { color: style.text }, axisTick: { show: false }, axisLine: { lineStyle: { color: style.line } },
});
const timeAxis = (style, range) => ({
  type: "time", min: range.from, max: range.to,
  axisLabel: { color: style.text, hideOverlap: true, formatter: (value) => formatTime(value, range.to - range.from) },
  axisLine: { lineStyle: { color: style.line } }, splitLine: { show: false },
});

/** Used share of one quota window; the line holds its value until the next record. */
export function quotaOptions(providers, window, range, dark) {
  const style = base(dark), colors = AGENT_COLORS[dark ? "dark" : "light"];
  return {
    ...style.option,
    tooltip: { ...style.option.tooltip, valueFormatter: (value) => formatPercent(value) },
    xAxis: timeAxis(style, range),
    yAxis: valueAxis(style, (value) => `${value} %`, { max: 100 }),
    series: providers.map((provider) => ({
      name: AGENTS.find((agent) => agent.key === provider.provider)?.label,
      type: "line", step: "end", showSymbol: provider.quota[window].points.length < 3, symbolSize: 8,
      lineStyle: { width: 2, color: colors[provider.provider] }, itemStyle: { color: colors[provider.provider] },
      data: provider.quota[window].points,
    })),
  };
}

export function timelineOptions(timeline, provider, bucketMs, range, dark) {
  const style = base(dark);
  return {
    ...style.option,
    tooltip: { ...style.option.tooltip, valueFormatter: (value) => formatDuration(value * 60_000) },
    xAxis: categoryAxis(style, timeline.map((row) => row.t), range.to - range.from),
    yAxis: valueAxis(style, (value) => `${value} min`, { max: bucketMs / 60_000 }),
    series: ACTIVITY_SERIES.map((series) => ({
      name: series.label, type: "bar", stack: "activity", barCategoryGap: "20%",
      itemStyle: { color: series[dark ? "dark" : "light"] },
      data: timeline.map((row) => Math.round((row[provider]?.[series.key] || 0) / 600) / 100),
    })),
  };
}

export const TOKEN_METRICS = [
  { value: "total", label: "Vše" }, { value: "input", label: "Vstup" }, { value: "cacheRead", label: "Cache read" },
  { value: "cacheWrite", label: "Cache write" }, { value: "output", label: "Výstup" },
];

export function tokenOptions(rows, providers, metric, range, dark) {
  const style = base(dark), colors = AGENT_COLORS[dark ? "dark" : "light"];
  const value = (entry) => (metric === "total"
    ? (entry?.input || 0) + (entry?.cacheRead || 0) + (entry?.cacheWrite || 0) + (entry?.output || 0)
    : entry?.[metric] || 0);
  return {
    ...style.option,
    tooltip: { ...style.option.tooltip, valueFormatter: formatTokens },
    xAxis: categoryAxis(style, rows.map((row) => row.t), range.to - range.from),
    yAxis: valueAxis(style, formatTokens),
    series: providers.map((provider) => ({
      name: AGENTS.find((agent) => agent.key === provider)?.label, type: "bar", barGap: "10%",
      itemStyle: { color: colors[provider] }, data: rows.map((row) => value(row[provider])),
    })),
  };
}

export function loadOptions(load, metric, providers, range, dark) {
  const style = base(dark), colors = AGENT_COLORS[dark ? "dark" : "light"];
  const bytes = metric === "rssBytes";
  return {
    ...style.option,
    tooltip: { ...style.option.tooltip, valueFormatter: (value) => (bytes ? formatBytes(value) : formatPercent(value)) },
    xAxis: timeAxis(style, range),
    yAxis: valueAxis(style, bytes ? formatBytes : (value) => `${value} %`),
    series: providers.map((provider) => ({
      name: AGENTS.find((agent) => agent.key === provider)?.label, type: "line", connectNulls: false, symbolSize: 6,
      // With only a few measured intervals a line alone would be invisible.
      showSymbol: load.rows.filter((row) => row[provider]).length < 30,
      lineStyle: { width: 2, color: colors[provider] }, itemStyle: { color: colors[provider] },
      // A missing sample breaks the line instead of drawing a zero.
      data: load.rows.map((row) => [row.t, row[provider]?.[metric] ?? null]),
    })),
  };
}
