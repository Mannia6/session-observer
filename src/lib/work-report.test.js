import { describe, expect, it } from "vitest";
import { buildWorkReport, durationLabel, periodRange, pragueDate, pragueMidnight, unionMs } from "./work-report";

const at = (value) => Date.parse(value);
const minute = 60_000;
const projectOf = (cwd) => ({ id: `dir:${cwd}`, name: cwd.slice(1) });
const session = (sessionId, source, cwd, segments, isSubagent = false) => ({ sessionId, source, cwd, isSubagent, segments });
const segment = (from, minutes, tokens = 0, turn = 0) => [at(from), at(from) + minutes * minute, tokens, turn];

describe("pracovní výkaz", () => {
  it("počítá dny v pražském čase včetně změny času", () => {
    expect(pragueDate(at("2026-01-01T23:30:00Z"))).toBe("2026-01-02");
    expect(pragueMidnight("2026-01-02")).toBe(at("2026-01-01T23:00:00Z"));
    expect(pragueMidnight("2026-07-02")).toBe(at("2026-07-01T22:00:00Z"));
    expect(pragueMidnight("2026-03-30") - pragueMidnight("2026-03-29")).toBe(23 * 60 * minute);
    expect(pragueMidnight("2026-10-26") - pragueMidnight("2026-10-25")).toBe(25 * 60 * minute);
    const now = at("2026-12-09T10:00:00Z");
    expect(periodRange("today", "", null, now)).toEqual({ from: "2026-12-09", to: "2026-12-09" });
    expect(periodRange("yesterday", "", null, now)).toEqual({ from: "2026-12-08", to: "2026-12-08" });
    expect(periodRange("week", "2026-12-13", null, now)).toEqual({ from: "2026-12-07", to: "2026-12-13" });
    expect(periodRange("month", "2026-02-11", null, now)).toEqual({ from: "2026-02-01", to: "2026-02-28" });
    expect(periodRange("custom", "", { from: "2026-02-05", to: "2026-02-01" }, now)).toEqual({ from: "2026-02-01", to: "2026-02-05" });
  });

  it("uplatní hranici nečinnosti, ale nikdy nezapočítá čekání na dotaz", () => {
    const sessions = [session("a", "codex", "/p", [
      segment("2026-01-05T09:00:00Z", 2, 10, 1),
      segment("2026-01-05T09:09:00Z", 1, 20),
      segment("2026-01-05T09:11:00Z", 3, 30, 1),
    ])];
    const run = (idleMinutes) => buildWorkReport(sessions, { from: "2026-01-05", to: "2026-01-05", idleMinutes, projectOf });
    expect(run(10).work).toBe(13 * minute);
    expect(run(5).work).toBe(6 * minute);
    expect(run(10).rows).toHaveLength(1);
    expect(run(5).rows).toHaveLength(2);
    expect(run(10).tokens).toBe(60);
  });

  it("dělí přes půlnoc a odlišuje součet agentů od uplynulého času", () => {
    const sessions = [
      session("a", "codex", "/p", [segment("2026-01-05T22:50:00Z", 30, 5, 1)]),
      session("child", "codex", "/p", [segment("2026-01-05T22:50:00Z", 20, 1, 1)], true),
      session("b", "claude", "/q", [segment("2026-01-05T23:00:00Z", 10, 7, 1)]),
    ];
    const both = buildWorkReport(sessions, { from: "2026-01-05", to: "2026-01-06", projectOf });
    expect(both.rows.map((row) => [row.date, row.sessionId, row.ms / minute])).toEqual([
      ["2026-01-05", "a", 10], ["2026-01-05", "child", 10], ["2026-01-06", "b", 10], ["2026-01-06", "a", 20], ["2026-01-06", "child", 10]]);
    expect(both.work).toBe(60 * minute);
    expect(both.elapsed).toBe(30 * minute);
    expect(both.agents.map((row) => [row.key, row.work / minute, row.elapsed / minute])).toEqual([["codex", 50, 30], ["claude", 10, 10]]);
    expect(both.tokens).toBe(13);
    const filtered = buildWorkReport(sessions, { from: "2026-01-06", to: "2026-01-06", source: "claude", project: "dir:/q", projectOf });
    expect(filtered.work).toBe(10 * minute);
    expect(filtered.projectOptions).toEqual([{ value: "dir:/q", label: "q" }]);
    expect(unionMs([[0, 10], [5, 7], [8, 20], [30, 31]])).toBe(21);
    expect(durationLabel(65 * minute)).toBe("1 h 05 min");
  });
});
