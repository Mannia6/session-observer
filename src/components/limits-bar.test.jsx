import { afterEach, describe, expect, it } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { MantineProvider } from "@mantine/core";
import { evaluateLimit } from "../lib/limits";
import { LimitsBar } from "./limits-bar";

const sample = (usedPercent, ageMinutes = 1, resetInMinutes = 60) => ({
  usedPercent,
  capturedAt: new Date(Date.now() - ageMinutes * 60_000).toISOString(),
  resetsAt: new Date(Date.now() + resetInMinutes * 60_000).toISOString(),
});

describe("lišta limitů", () => {
  afterEach(cleanup);

  it("barví podle zbývající části a po resetu nic neodhaduje", () => {
    expect(evaluateLimit(sample(50))).toMatchObject({ remaining: 50, tone: "green", stale: false });
    expect(evaluateLimit(sample(50.5))).toMatchObject({ remaining: 49, tone: "yellow" });
    expect(evaluateLimit(sample(80))).toMatchObject({ remaining: 20, tone: "yellow" });
    expect(evaluateLimit(sample(81))).toMatchObject({ remaining: 19, tone: "red" });
    expect(evaluateLimit(sample(10, 31)).stale).toBe(true);
    expect(evaluateLimit(sample(100, 600, -1))).toMatchObject({ available: false });
    expect(evaluateLimit(null)).toMatchObject({ available: false });
  });

  it("ukáže hodnoty, nedostupnost a výrazně zastaralý údaj", () => {
    render(<MantineProvider><LimitsBar limits={{ codex: { fiveHour: sample(100, 600, -1), week: sample(66, 600) }, claude: { fiveHour: sample(29), week: null } }} /></MantineProvider>);
    expect(screen.getByLabelText("Pětihodinový limit Codex: nedostupné")).toHaveTextContent("Nedostupné");
    expect(screen.getByLabelText("Týdenní limit Codex: zbývá nejvýše 34 %, zastaralý údaj")).toHaveClass("is-yellow");
    expect(screen.getByRole("group", { name: "Limity Codex" })).toHaveClass("is-stale");
    expect(screen.getByRole("group", { name: "Limity Codex" })).toHaveTextContent("Zastaralé");
    expect(screen.getByLabelText("Pětihodinový limit Claude: zbývá nejvýše 71 %")).toHaveClass("is-green");
    expect(screen.getByRole("group", { name: "Limity Claude" })).not.toHaveClass("is-stale");
  });
});
