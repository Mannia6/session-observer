import { act, renderHook } from "@testing-library/react";
import { expect, test, vi } from "vitest";
import { apiClient } from "../api/client";
import { useObservabilityData } from "./use-observability-data";

test("automatická obnova nepřeruší probíhající počáteční načítání", async () => {
  let finish;
  const fetcher = vi.spyOn(apiClient, "fetchObservability").mockImplementation(() => new Promise((resolve) => { finish = resolve; }));
  const { result, unmount } = renderHook(() => useObservabilityData({ dataSource: "server", localEvents: [], notify: () => {}, enabled: false }));
  let first;
  act(() => { first = result.current.loadObservability(); });
  const signal = fetcher.mock.calls[0][0].signal;
  await act(async () => { expect(await result.current.loadObservability({ background: true })).toBeNull(); });
  expect(signal.aborted).toBe(false);
  expect(fetcher).toHaveBeenCalledTimes(1);
  await act(async () => { finish({ generatedAt: "now" }); await first; });
  expect(result.current.observabilityPayload.generatedAt).toBe("now");
  unmount();
  fetcher.mockRestore();
});
