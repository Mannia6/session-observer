/** One data source for the overview section and the efficiency tab. */
import { useCallback, useEffect, useRef, useState } from "react";
import { apiClient } from "../api/client";

export const REPORT_REFRESH_MS = 120_000;
const LOADING_REFRESH_MS = 1_000;
const DEFAULT_LIVE_MS = 5_000;

const visible = () => document.visibilityState !== "hidden";

// Polls only while the page is visible and never overlaps a slow request.
function usePolling(load, delay, key) {
  useEffect(() => {
    let timer, stopped = false;
    const controller = new AbortController();
    async function run() {
      if (stopped) return;
      const next = visible() ? await load(controller.signal) : null;
      if (!stopped) timer = window.setTimeout(run, next ?? delay.current);
    }
    void run();
    const wake = () => { if (visible()) { window.clearTimeout(timer); void run(); } };
    document.addEventListener("visibilitychange", wake);
    return () => {
      stopped = true;
      controller.abort();
      window.clearTimeout(timer);
      document.removeEventListener("visibilitychange", wake);
    };
  }, [load, delay, key]);
}

// The sampler's latest reading, polled at its own interval. Cheap: no log is read for it.
export function useEfficiencyLive(revision = 0) {
  const [live, setLive] = useState(null);
  const [liveError, setLiveError] = useState("");
  const liveDelay = useRef(DEFAULT_LIVE_MS);

  const loadLive = useCallback(async (signal) => {
    try {
      const next = await apiClient.fetchEfficiencyLive({ signal });
      if (signal.aborted) return null;
      setLive(next);
      setLiveError("");
      liveDelay.current = (next.intervalSeconds || 5) * 1000;
    } catch (failure) {
      if (!signal.aborted) { setLive(null); setLiveError(String(failure.message || failure)); }
    }
    return null;
  }, []);

  usePolling(loadLive, liveDelay, revision);
  return { live, liveError, setLive };
}

export function useEfficiency(query) {
  const [report, setReport] = useState(null);
  const [error, setError] = useState("");
  const [revision, setRevision] = useState(0);
  const reportDelay = useRef(REPORT_REFRESH_MS);
  const key = JSON.stringify(query);
  const { live, liveError, setLive } = useEfficiencyLive(revision);

  const loadReport = useCallback(async (signal) => {
    const params = JSON.parse(key);
    if (params.range === "custom" && !(params.from && params.to)) return null;
    try {
      const next = await apiClient.fetchEfficiency(params, { signal });
      if (signal.aborted) return null;
      setReport({ ...next, query: params });
      setError("");
      return next.status === "loading" ? LOADING_REFRESH_MS : REPORT_REFRESH_MS;
    } catch (failure) {
      if (!signal.aborted) setError(String(failure.message || failure));
      return null;
    }
  }, [key]);

  usePolling(loadReport, reportDelay, revision);

  const setSamplingInterval = useCallback(async (intervalSeconds) => {
    setLive(await apiClient.setEfficiencyInterval(intervalSeconds));
    setRevision((value) => value + 1);
  }, [setLive]);

  // A report of another range must not be shown under the new filters.
  const current = report && JSON.stringify(report.query) === key ? report : null;
  return {
    report: current, stale: current ? null : report, error, live, liveError, setSamplingInterval,
    refresh: useCallback(() => setRevision((value) => value + 1), []),
  };
}
