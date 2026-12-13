import { useEffect, useState } from "react";
import { Tooltip } from "@mantine/core";
import { formatDateTime } from "../lib/formatters";
import { evaluateLimit } from "../lib/limits";

const GROUPS = [{ key: "codex", label: "Codex" }, { key: "claude", label: "Claude" }];
const WINDOWS = [{ key: "fiveHour", label: "5 h", name: "Pětihodinový limit" }, { key: "week", label: "Týden", name: "Týdenní limit" }];

const timeLabel = (value, now) => (new Date(value).toDateString() === new Date(now).toDateString()
  ? new Date(value).toLocaleTimeString("cs-CZ", { hour: "2-digit", minute: "2-digit" })
  : formatDateTime(value));

export function LimitsBar({ limits }) {
  const [now, setNow] = useState(() => Date.now());
  // Local clock only: staleness and passed resets must show without new data.
  useEffect(() => {
    setNow(Date.now());
    const timer = window.setInterval(() => setNow(Date.now()), 60_000);
    return () => window.clearInterval(timer);
  }, [limits]);

  return (
    <div className="limits-bar" role="group" aria-label="Zbývající limity účtů">
      {GROUPS.map((group) => {
        const values = WINDOWS.map((window) => ({ ...window, ...evaluateLimit(limits?.[group.key]?.[window.key], now) }));
        const captured = values.map((value) => value.capturedAt).filter(Boolean).sort().at(-1);
        const stale = values.some((value) => value.stale);
        return (
          <div key={group.key} className={`limits-group${stale ? " is-stale" : ""}`} role="group" aria-label={`Limity ${group.label}`}>
            <strong>{group.label}</strong>
            {values.map((value) => (
              <Tooltip key={value.key} multiline w={270} withArrow label={value.available ? (
                <>
                  {value.name}: zbývá nejvýše {value.remaining} %. Konzervativní údaj z nejvyšší zaznamenané spotřeby, nikoli potvrzený aktuální stav.
                  <br />Získáno: {formatDateTime(value.capturedAt)}{value.stale ? " (zastaralé)" : ""}
                  <br />Obnovení: {formatDateTime(value.resetsAt)}
                </>
              ) : `${value.name}: ${value.reason}${value.capturedAt ? ` Poslední záznam ${formatDateTime(value.capturedAt)}.` : ""}`}>
                <span className={`limits-value limits-value--${value.key}${value.available ? ` is-${value.tone}` : ""}`} tabIndex={0}
                  aria-label={`${value.name} ${group.label}: ${value.available ? `zbývá nejvýše ${value.remaining} %${value.stale ? ", zastaralý údaj" : ""}` : "nedostupné"}`}>
                  <em>{value.label}</em>{value.available ? `≤ ${value.remaining} %` : "Nedostupné"}
                </span>
              </Tooltip>
            ))}
            <small>{captured ? `${stale ? "Zastaralé · " : ""}${timeLabel(captured, now)}` : "bez záznamu"}</small>
          </div>
        );
      })}
    </div>
  );
}
