import { useCallback, useState } from "react";
import { apiClient } from "../api/client";
import { formatNumber } from "../lib/formatters";

export function useSessionActions({ loadSessions, loadEvents, notify }) {
  const [selectedSessionIds, setSelectedSessionIds] = useState([]);
  const [renameTarget, setRenameTarget] = useState(null);
  const [renameValue, setRenameValue] = useState("");
  const [deleteTarget, setDeleteTarget] = useState(null);

  const openRename = useCallback((session) => {
    setRenameTarget(session);
    setRenameValue(session?.title || "");
  }, []);

  const openDelete = useCallback((session) => {
    setDeleteTarget(session);
  }, []);

  const confirmRename = useCallback(async () => {
    if (!renameTarget || !renameValue.trim()) return;
    const nextName = renameValue.trim();
    try {
      await apiClient.renameSession(renameTarget.sessionId, nextName);
      setRenameTarget(null);
      setRenameValue("");
      await loadSessions();
      await loadEvents();
      notify({
        title: "Relace byla přejmenována",
        message: nextName,
        color: "blue",
      });
    } catch (error) {
      notify({
        title: "Přejmenování selhalo",
        message: String(error.message || error),
        color: "red",
      });
    }
  }, [loadEvents, loadSessions, notify, renameTarget, renameValue]);

  const confirmDelete = useCallback(async () => {
    if (!deleteTarget) return;
    try {
      await apiClient.deleteSession(deleteTarget.sessionId);
      setDeleteTarget(null);
      setSelectedSessionIds((current) => current.filter((id) => id !== deleteTarget.sessionId));
      await loadSessions();
      await loadEvents();
      notify({
        title: "Relace byla odstraněna",
        message: deleteTarget.title || deleteTarget.sessionTitle || deleteTarget.fallbackTitle || deleteTarget.sessionId,
        color: "red",
      });
    } catch (error) {
      notify({
        title: "Odstranění selhalo",
        message: String(error.message || error),
        color: "red",
      });
    }
  }, [deleteTarget, loadEvents, loadSessions, notify]);

  const toggleSessionSelection = useCallback((sessionId) => {
    const ids = Array.isArray(sessionId) ? sessionId.filter(Boolean) : [sessionId].filter(Boolean);
    if (!ids.length) return;
    setSelectedSessionIds((current) => (
      ids.every((id) => current.includes(id))
        ? current.filter((id) => !ids.includes(id))
        : [...new Set([...current, ...ids])]
    ));
  }, []);

  const clearSessionSelection = useCallback(() => {
    setSelectedSessionIds([]);
  }, []);

  const batchDelete = useCallback(async () => {
    if (selectedSessionIds.length === 0) return;
    const count = selectedSessionIds.length;
    try {
      await apiClient.batchDeleteSessions(selectedSessionIds);
      setSelectedSessionIds([]);
      await loadSessions();
      await loadEvents();
      notify({
        title: "Hromadné odstranění dokončeno",
        message: `Zpracováno ${formatNumber(count)} relací`,
        color: "red",
      });
    } catch (error) {
      notify({
        title: "Hromadné odstranění selhalo",
        message: String(error.message || error),
        color: "red",
      });
    }
  }, [loadEvents, loadSessions, notify, selectedSessionIds]);

  return {
    selectedSessionIds,
    renameTarget,
    renameValue,
    deleteTarget,
    setRenameValue,
    setRenameTarget,
    setDeleteTarget,
    setSelectedSessionIds,
    openRename,
    openDelete,
    confirmRename,
    confirmDelete,
    toggleSessionSelection,
    clearSessionSelection,
    batchDelete,
  };
}
