import { describe, expect, it } from "vitest";
import { activityLabels, isActive, projectActivity } from "../project-activity";

const rows = [{ id: "a", directories: [{ cwd: "/w/a" }] }, { id: "b", directories: [{ cwd: "/w/b" }] }];
const sessions = [{ sessionId: "s1", cwd: "/w/a" }];
const live = (activity, sampledAt = 1_000_000) => ({ intervalSeconds: 5, live: { sampledAt, activity } });
const of = (activity, at = 1_000_000) => projectActivity(rows, sessions, live(activity), at);

describe("aktivita projektů", () => {
  it("přiřazuje podle relace, jinak podle přesného adresáře", () => {
    const result = of([
      { provider: "codex", session: "s1", cwd: "/w/a/sub", state: "working" },
      { provider: "claude", session: "new", cwd: "/w/a", state: "working" },
      { provider: "claude", session: "new2", cwd: "/w/b", state: "waiting" },
      { provider: "codex", session: "new3", cwd: "/elsewhere", state: "working" },
    ]);
    expect(result.get("a").working).toEqual(["codex", "claude"]);
    expect(activityLabels(result.get("b"))).toEqual([{ provider: "claude", state: "waiting", text: "Claude čeká na vás" }]);
    expect(result.size).toBe(2);
  });

  it("neověřený stav neznamená aktivitu a potvrzený má přednost", () => {
    const only = of([{ provider: "codex", session: "s1", cwd: "", state: "unverified" }]).get("a");
    expect(isActive(only)).toBe(false);
    expect(activityLabels(only)[0].text).toBe("Codex neověřeno");
    const both = of([{ provider: "codex", session: "s1", state: "unverified" }, { provider: "codex", session: "s1", state: "working" }]).get("a");
    expect(both).toEqual({ working: ["codex"], waiting: [], unverified: [] });
  });

  it("zastaralé nebo chybějící měření nic nezvýrazní", () => {
    expect(of([{ provider: "codex", session: "s1", state: "working" }], 1_000_000 + 31_000).size).toBe(0);
    expect(projectActivity(rows, sessions, null).size).toBe(0);
  });
});
