const labels = { standard: "Standard", fast: "Fast", ultrafast: "Ultrafast", ultracode: "Ultracode",
  off: "Off", minimal: "Minimal", low: "Low", medium: "Medium", high: "High", xhigh: "XHigh", max: "Max", unknown: "Neznámé" };
const evidence = { configured: "Konfigurace", selected: "Vybráno", recorded: "Záznam", served: "Skutečně použito", unknown: "Nezaznamenáno" };
export const modeLabel = (value) => labels[value] || labels.unknown;
export const modeEvidence = (value) => evidence[value] || evidence.unknown;
