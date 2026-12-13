import { startTransition, useCallback, useEffect, useMemo, useRef, useState } from "react";
import ObserverCore from "../../shared/observer-core.js";
import { apiClient } from "../api/client";

const { buildObservabilitySummary } = ObserverCore;

const EMPTY_OBSERVABILITY_PAYLOAD = {
  generatedAt: "",
  mode: "observe",
  index: null,
  runtime: null,
  sources: null,
  summary: {},
};

export function useObservabilityData({ dataSource, localEvents, notify, enabled = true, view }) {
  const requestId = useRef(0);
  const controllerRef = useRef(null);
  const loadingRef = useRef(false);
  const rebuildingRef = useRef(false);
  const [observabilityPayload, setObservabilityPayload] = useState(EMPTY_OBSERVABILITY_PAYLOAD);
  const [loadingObservability, setLoadingObservability] = useState(false);
  const [observabilityError, setObservabilityError] = useState("");
  const [recalculatingObservability, setRecalculatingObservability] = useState(false);

  const localPayload = useMemo(() => dataSource === "server" ? null : ({
    ...EMPTY_OBSERVABILITY_PAYLOAD,
    generatedAt: new Date().toISOString(),
    summary: buildObservabilitySummary(localEvents || []),
  }), [dataSource, localEvents]);

  const loadObservability = useCallback(async ({ background = false } = {}) => {
    if (rebuildingRef.current) return null;
    if (background && loadingRef.current) return null;
    if (dataSource !== "server") {
      startTransition(() => {
        setObservabilityPayload(localPayload);
      });
      return localPayload;
    }

    const currentRequestId = ++requestId.current;
    controllerRef.current?.abort();
    const controller = new AbortController();
    controllerRef.current = controller;
    loadingRef.current = true;
    setObservabilityError("");
    setLoadingObservability(true);
    try {
      const payload = await apiClient.fetchObservability({
        signal: controller.signal,
        headers: view ? { "X-Observer-View": view } : {},
      });
      if (currentRequestId !== requestId.current) return null;
      startTransition(() => {
        setObservabilityPayload(payload);
      });
      return payload;
    } catch (error) {
      if (error.name === "AbortError") return null;
      if (currentRequestId !== requestId.current) return null;
      setObservabilityError(String(error.message || error));
      notify({
        title: "Načtení přehledu selhalo",
        message: String(error.message || error),
        color: "red",
      });
      return null;
    } finally {
      if (currentRequestId === requestId.current) {
        loadingRef.current = false;
        setLoadingObservability(false);
      }
    }
  }, [dataSource, localPayload, notify, view]);

  const recalculateObservability = useCallback(async () => {
    if (dataSource !== "server" || rebuildingRef.current) return null;
    rebuildingRef.current = true;
    controllerRef.current?.abort();
    const controller = new AbortController();
    controllerRef.current = controller;

    const currentRequestId = ++requestId.current;
    setLoadingObservability(true);
    setRecalculatingObservability(true);
    try {
      const payload = await apiClient.recalculateObservability({ signal: controller.signal });
      if (currentRequestId !== requestId.current) return null;
      startTransition(() => {
        setObservabilityPayload(payload);
      });
      const result = payload?.recalculation || {};
      notify({
        title: "Historické tokeny byly přepočítány",
        message: `Znovu načteno ${Number(result.scannedFiles || 0).toLocaleString("cs-CZ")} souborů za ${(Number(result.durationMs || 0) / 1000).toLocaleString("cs-CZ", { minimumFractionDigits: 1, maximumFractionDigits: 1 })} s.`,
        color: "teal",
      });
      return payload;
    } catch (error) {
      if (error.name === "AbortError") return null;
      notify({
        title: "Přepočet historických tokenů selhal",
        message: String(error.message || error),
        color: "red",
      });
      return null;
    } finally {
      rebuildingRef.current = false;
      if (currentRequestId === requestId.current) {
        loadingRef.current = false;
        setLoadingObservability(false);
        setRecalculatingObservability(false);
      }
    }
  }, [dataSource, notify]);
  useEffect(() => () => controllerRef.current?.abort(), []);

  useEffect(() => {
    if (!enabled) return undefined;
    const timer = window.setTimeout(() => {
      loadObservability();
    }, 140);
    return () => {
      window.clearTimeout(timer);
      if (!rebuildingRef.current) controllerRef.current?.abort();
    };
  }, [enabled, loadObservability]);

  return {
    observabilityPayload,
    loadingObservability,
    observabilityError,
    loadObservability,
    recalculateObservability,
    recalculatingObservability,
  };
}
