import { useMemo, useState } from "react";
import { Button, NativeSelect, Text, TextInput } from "@mantine/core";
import { formatDateTime, formatNumber } from "../lib/formatters";

const STORAGE_KEY = "ai-dilna-projects-v1";

export function projectSummary(projects, sessions) {
  const directories = new Map();
  const seen = new Set();
  for (const session of sessions || []) {
    if (!session.sessionId || seen.has(session.sessionId)) continue;
    seen.add(session.sessionId);
    const cwd = session.cwd || "";
    const row = directories.get(cwd) || { cwd, count: 0, latest: "" };
    row.count += 1;
    if (String(session.latest || "") > row.latest) row.latest = session.latest;
    directories.set(cwd, row);
  }
  const assigned = new Set();
  const groups = projects.map((project) => {
    const rows = [];
    for (const cwd of project.directories || []) {
      if (assigned.has(cwd)) continue;
      assigned.add(cwd);
      rows.push(directories.get(cwd) || { cwd, count: 0, latest: "" });
    }
    return { ...project, rows, count: rows.reduce((sum, row) => sum + row.count, 0), latest: rows.map((row) => row.latest).sort().at(-1) || "" };
  });
  return { groups, unassigned: [...directories.values()].filter((row) => !assigned.has(row.cwd)) };
}

export function readProjects() {
  try {
    const value = JSON.parse(window.localStorage.getItem(STORAGE_KEY) || "[]");
    return Array.isArray(value) ? value.filter((item) => item && typeof item.id === "string" && typeof item.name === "string" && Array.isArray(item.directories)) : [];
  } catch { return []; }
}

export function ProjectGroups({ sessions, onFocusWorkspace }) {
  const [projects, setProjects] = useState(readProjects);
  const [name, setName] = useState("");
  const [error, setError] = useState("");
  const { groups, unassigned } = useMemo(() => projectSummary(projects, sessions), [projects, sessions]);

  function save(next) {
    try { window.localStorage.setItem(STORAGE_KEY, JSON.stringify(next)); setProjects(next); setError(""); }
    catch { setError("Mapování se nepodařilo uložit do místního úložiště prohlížeče."); }
  }

  function assign(cwd, id) {
    save(projects.map((project) => ({ ...project, directories: [...project.directories.filter((path) => path !== cwd), ...(project.id === id ? [cwd] : [])] })));
  }

  function directory(row, projectId = "") {
    return <li key={row.cwd}>
      <Button size="compact-xs" variant="subtle" onClick={() => onFocusWorkspace?.(row.cwd)} disabled={!row.cwd}>{row.cwd || "Neznámý adresář"}</Button>{" "}
      <Text size="xs" c="dimmed">{formatNumber(row.count)} relací · {row.latest ? formatDateTime(row.latest) : "bez zaznamenané aktivity"}</Text>
      <NativeSelect size="xs" aria-label={`Projekt pro ${row.cwd || "neznámý adresář"}`} value={projectId} onChange={(event) => assign(row.cwd, event.target.value)} data={[{ value: "", label: "Nezařazeno" }, ...projects.map((project) => ({ value: project.id, label: project.name }))]} />
    </li>;
  }

  return <section aria-label="Vlastní projekty">
    <Text fw={600}>Vlastní projekty</Text>
    <form onSubmit={(event) => { event.preventDefault(); if (!name.trim()) return; save([...projects, { id: crypto.randomUUID(), name: name.trim(), directories: [] }]); setName(""); }}>
      <TextInput size="xs" label="Název projektu" value={name} onChange={(event) => setName(event.target.value)} /><Button size="compact-xs" variant="light" type="submit" mt="xs">Přidat projekt</Button>
    </form>
    {error && <p role="alert">{error}</p>}
    {groups.map((project) => <details key={project.id}>
      <summary>{project.name} · {formatNumber(project.count)} relací · Poslední zaznamenaná aktivita: {project.latest ? formatDateTime(project.latest) : "neznámá"}</summary>
      <ul>{project.rows.map((row) => directory(row, project.id))}</ul>
      <Button size="compact-xs" variant="subtle" color="gray" onClick={() => save(projects.filter((item) => item.id !== project.id))}>Odebrat projekt</Button>
    </details>)}
    <details><summary>Nezařazené adresáře ({unassigned.length})</summary><ul>{unassigned.map((row) => directory(row))}</ul></details>
  </section>;
}
