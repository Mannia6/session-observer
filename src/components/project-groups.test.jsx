import { describe, expect, it } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { MantineProvider } from "@mantine/core";
import { ProjectGroups, projectSummary } from "./project-groups";

describe("vlastní projekty", () => {
  it("započte relaci jen jednou a přiřadí adresář pouze prvnímu projektu", () => {
    const projects = [
      { id: "a", name: "A", directories: ["/a", "/b"] },
      { id: "b", name: "B", directories: ["/b"] },
    ];
    const sessions = [
      { sessionId: "1", cwd: "/a", latest: "2026-01-01T10:00:00Z" },
      { sessionId: "1", cwd: "/a", latest: "2026-01-01T10:00:00Z" },
      { sessionId: "2", cwd: "/b", latest: "2026-01-02T10:00:00Z" },
      { sessionId: "3", cwd: "/c", latest: "" },
    ];
    const result = projectSummary(projects, sessions);
    expect(result.groups[0].count).toBe(2);
    expect(result.groups[0].latest).toBe("2026-01-02T10:00:00Z");
    expect(result.groups[1].count).toBe(0);
    expect(result.unassigned.map((row) => row.cwd)).toEqual(["/c"]);
  });
  it("ukládá projekt i přiřazení a obnoví je po opětovném otevření", () => {
    window.localStorage.clear();
    const sessions = [{ sessionId: "1", cwd: "/a", latest: "2026-01-02T10:00:00Z" }];
    const view = render(<MantineProvider><ProjectGroups sessions={sessions} /></MantineProvider>);
    fireEvent.change(screen.getByLabelText("Název projektu"), { target: { value: "Dílna" } });
    fireEvent.click(screen.getByText("Přidat projekt"));
    const projectId = JSON.parse(window.localStorage.getItem("ai-dilna-projects-v1"))[0].id;
    fireEvent.change(screen.getByLabelText("Projekt pro /a"), { target: { value: projectId } });
    expect(screen.getByText(/Dílna · 1 relací/)).toBeInTheDocument();
    view.unmount();
    render(<MantineProvider><ProjectGroups sessions={sessions} /></MantineProvider>);
    expect(screen.getByText(/Dílna · 1 relací/)).toBeInTheDocument();
    expect(JSON.parse(window.localStorage.getItem("ai-dilna-projects-v1"))[0].id).toBe(projectId);
  });
});
