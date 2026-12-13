import { useEffect, useState } from "react";
import { ActionIcon, Group, Tooltip } from "@mantine/core";
import {
  IconLayoutNavbarCollapse,
  IconLayoutNavbarExpand,
  IconLayoutSidebarLeftCollapse,
  IconLayoutSidebarLeftExpand,
  IconMaximize,
  IconMinimize,
  IconRestore,
} from "@tabler/icons-react";

const STORAGE_KEY = "ai-monitor.session-layout";
const DEFAULT_LAYOUT = { listWidth: null, infoHeight: null, listCollapsed: false, infoCollapsed: false };
export const LIST_WIDTH_RANGE = [220, 560];
export const INFO_HEIGHT_RANGE = [32, 420];

const clamp = (value, [min, max]) => Math.round(Math.min(max, Math.max(min, value)));
const storedSize = (value, range) => (Number.isFinite(value) ? clamp(value, range) : null);

function readLayout() {
  try {
    const saved = JSON.parse(window.localStorage.getItem(STORAGE_KEY)) || {};
    return {
      listWidth: storedSize(saved.listWidth, LIST_WIDTH_RANGE),
      infoHeight: storedSize(saved.infoHeight, INFO_HEIGHT_RANGE),
      listCollapsed: saved.listCollapsed === true,
      infoCollapsed: saved.infoCollapsed === true,
    };
  } catch {
    return DEFAULT_LAYOUT;
  }
}

export function useSessionLayout() {
  const [layout, setLayout] = useState(readLayout);
  const [maximized, setMaximized] = useState(false);

  useEffect(() => {
    try { window.localStorage.setItem(STORAGE_KEY, JSON.stringify(layout)); } catch { /* storage unavailable */ }
  }, [layout]);

  useEffect(() => {
    if (!maximized) return undefined;
    const onKeyDown = (event) => {
      if (event.key === "Escape" && !document.querySelector('[role="dialog"]')) setMaximized(false);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [maximized]);

  return {
    ...layout,
    maximized,
    update: (patch) => setLayout((current) => ({ ...current, ...patch })),
    toggleMaximized: () => setMaximized((current) => !current),
    reset: () => { setLayout(DEFAULT_LAYOUT); setMaximized(false); },
  };
}

// Draggable divider; `axis` "x" resizes the width of the preceding element, "y" its height.
export function ResizeHandle({ axis, range, onResize, label, className }) {
  const sizeOf = (handle) => {
    const rect = handle.previousElementSibling.getBoundingClientRect();
    return axis === "x" ? rect.width : rect.height;
  };

  function startDrag(event) {
    if (event.button !== 0) return;
    event.preventDefault();
    const handle = event.currentTarget;
    const origin = axis === "x" ? event.clientX : event.clientY;
    const size = sizeOf(handle);
    const move = (next) => onResize(clamp(size + (axis === "x" ? next.clientX : next.clientY) - origin, range));
    const stop = () => {
      handle.removeEventListener("pointermove", move);
      handle.removeEventListener("lostpointercapture", stop);
    };
    handle.setPointerCapture(event.pointerId);
    handle.addEventListener("pointermove", move);
    handle.addEventListener("lostpointercapture", stop);
  }

  function onKeyDown(event) {
    const [back, forward] = axis === "x" ? ["ArrowLeft", "ArrowRight"] : ["ArrowUp", "ArrowDown"];
    if (event.key !== back && event.key !== forward) return;
    event.preventDefault();
    onResize(clamp(sizeOf(event.currentTarget) + (event.key === forward ? 24 : -24), range));
  }

  return (
    <div
      className={`session-resize-handle is-${axis} ${className}`}
      role="separator"
      aria-orientation={axis === "x" ? "vertical" : "horizontal"}
      aria-label={label}
      title={label}
      tabIndex={0}
      onPointerDown={startDrag}
      onKeyDown={onKeyDown}
    />
  );
}

export function SessionLayoutControls({ layout }) {
  const controls = [
    {
      key: "list",
      className: "session-layout-controls__list",
      label: layout.listCollapsed ? "Zobrazit seznam relací" : "Sbalit seznam relací",
      Icon: layout.listCollapsed ? IconLayoutSidebarLeftExpand : IconLayoutSidebarLeftCollapse,
      onClick: () => layout.update({ listCollapsed: !layout.listCollapsed }),
      hidden: layout.maximized,
    },
    {
      key: "info",
      label: layout.infoCollapsed ? "Zobrazit informace o relaci" : "Sbalit informace o relaci",
      Icon: layout.infoCollapsed ? IconLayoutNavbarExpand : IconLayoutNavbarCollapse,
      onClick: () => layout.update({ infoCollapsed: !layout.infoCollapsed }),
      hidden: layout.maximized,
    },
    {
      key: "maximize",
      label: layout.maximized ? "Obnovit zobrazení" : "Maximalizovat obsah",
      Icon: layout.maximized ? IconMinimize : IconMaximize,
      onClick: layout.toggleMaximized,
    },
    { key: "reset", label: "Výchozí rozložení", Icon: IconRestore, onClick: layout.reset },
  ];

  return (
    <Group gap={2} wrap="nowrap" className="session-layout-controls">
      {controls.filter((control) => !control.hidden).map(({ key, className, label, Icon, onClick }) => (
        <Tooltip key={key} label={label} withArrow>
          <ActionIcon className={className} variant="subtle" color="gray" radius="sm" aria-label={label} onClick={onClick}>
            <Icon size={17} />
          </ActionIcon>
        </Tooltip>
      ))}
    </Group>
  );
}
