/** Section at the bottom of the overview page. */
import { useState } from "react";
import { Alert, Button, SegmentedControl, Title, Text } from "@mantine/core";
import { IconArrowRight } from "@tabler/icons-react";
import { useEfficiency } from "../../hooks/use-efficiency";
import { AgentCards } from "./agent-cards";
import { QuotaChart } from "./charts";

const RANGES = [{ value: "5h", label: "5 h" }, { value: "24h", label: "24 h" }, { value: "7d", label: "7 dní" }];

export function EfficiencySummary({ limits, onOpenDetail }) {
  const [range, setRange] = useState("24h");
  const [quotaWindow, setQuotaWindow] = useState("fiveHour");
  const { report, stale, error, live } = useEfficiency({ range });
  const shown = report || stale;
  return (
    <section className="eff-summary" aria-label="Efektivita agentů – přehled">
      <header className="eff-section-head">
        <div>
          <Title order={2}>Efektivita agentů</Title>
          <Text size="xs" c="dimmed">Aktivní agenti, jejich práce a kvóty. Hodnoty se obnovují samy.</Text>
        </div>
        <div className="eff-section-head__controls">
          <SegmentedControl size="xs" aria-label="Období přehledu agentů" data={RANGES} value={range} onChange={setRange} />
          <Button variant="light" size="xs" rightSection={<IconArrowRight size={14} />} onClick={onOpenDetail}>Podrobné porovnání</Button>
        </div>
      </header>
      {error ? <Alert color="red" role="alert">Statistiky agentů nejsou dostupné: {error}</Alert> : null}
      {!shown ? (!error && <Text size="sm" c="dimmed" role="status">Načítají se záznamy agentů…</Text>) : <>
        {shown.status === "loading" && <Text size="xs" c="dimmed" role="status">Zpracovávají se starší záznamy, zbývá souborů: {shown.source.pendingFiles}. Čísla nejsou úplná.</Text>}
        <AgentCards report={shown} live={live} limits={limits} />
        <QuotaChart report={shown} window={quotaWindow} title="Průběh čerpání kvóty"
          controls={<SegmentedControl size="xs" aria-label="Okno kvóty" value={quotaWindow} onChange={setQuotaWindow}
            data={[{ value: "fiveHour", label: "5 h" }, { value: "week", label: "Týden" }]} />} />
      </>}
    </section>
  );
}
