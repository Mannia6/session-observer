/** Side by side cards of the agents that run or worked in the chosen period. */
import { Badge, Paper, Text } from "@mantine/core";
import { evaluateLimit } from "../../lib/limits";
import { agentLabel, AGENTS, formatBytes, formatCount, formatDuration, formatPercent, modelTimeQuality, projectName, UNAVAILABLE } from "../../lib/efficiency";

const WINDOWS = [{ key: "fiveHour", label: "Zbývá z 5 h" }, { key: "week", label: "Zbývá z týdne" }];

function remaining(sample) {
  const value = evaluateLimit(sample);
  if (!value.available) return UNAVAILABLE;
  return `≤ ${value.remaining} %${value.stale ? " (zastaralé)" : ""}`;
}

export function AgentCards({ report, live, limits }) {
  const running = new Map((live?.live?.agents || []).map((agent) => [agent.provider, agent]));
  const sampling = Boolean(live?.live);
  const cards = AGENTS.map(({ key }) => ({ key, stats: report?.providers.find((row) => row.provider === key), process: running.get(key) }))
    .filter((card) => card.process || card.stats?.requests);
  if (!cards.length) return <Paper p="md" role="status">V tomto období žádný agent nepracoval a žádný právě neběží.</Paper>;
  return (
    <div className="eff-agents">
      {cards.map(({ key, stats, process }) => (
        <Paper key={key} component="article" className={`eff-agent eff-agent--${key}`} aria-label={agentLabel(key)} p="sm">
          <header>
            <h3><i aria-hidden="true" />{agentLabel(key)}</h3>
            <Badge variant="outline" color={process ? "teal" : "gray"} radius="sm">
              {!sampling ? "Procesy neměřeny" : process ? `Běží · ${process.processes} proc.` : "Neběží"}
            </Badge>
          </header>
          <Text size="sm" className="eff-agent__model">
            {stats?.latest ? <><strong>{stats.latest.model || "neznámý model"}</strong> · uvažování {stats.latest.effort || UNAVAILABLE.toLowerCase()} · {projectName(stats.latest.project)}</> : "Model: nedostupný"}
          </Text>
          <dl>
            {WINDOWS.map((window) => <div key={window.key}><dt>{window.label}</dt><dd>{remaining(limits?.[key]?.[window.key])}</dd></div>)}
            <div title={modelTimeQuality(stats)}><dt>Práce modelu</dt><dd>{formatDuration(stats?.modelMs)}</dd></div>
            <div><dt>Lokální procesy</dt><dd>{formatDuration(stats?.requests ? stats.processMs : null)}</dd></div>
            <div><dt>Požadavky na model</dt><dd>{formatCount(stats?.requests)}</dd></div>
            <div><dt>CPU nyní</dt><dd>{process ? formatPercent(process.cpuPercent) : sampling ? "neběží" : UNAVAILABLE}</dd></div>
            <div><dt>RAM nyní</dt><dd>{process ? formatBytes(process.rssBytes) : sampling ? "neběží" : UNAVAILABLE}</dd></div>
            <div><dt>Nejdéle běžící proces</dt><dd>{process ? formatDuration(process.longestRunSec * 1000) : sampling ? "neběží" : UNAVAILABLE}</dd></div>
          </dl>
          {stats?.modelMs != null && <Text size="xs" c="dimmed">Čas modelu: {modelTimeQuality(stats)}.</Text>}
        </Paper>
      ))}
    </div>
  );
}
