import { useCallback, useEffect, useState } from "react";
import { apiClient } from "../api/client";

export function useLimits() {
  const [limits, setLimits] = useState(null);
  const loadLimits = useCallback(async () => {
    try { setLimits(await apiClient.fetchLimits()); }
    catch { setLimits(null); } // Shown as "Nedostupné"; never keep values that could not be re-read.
  }, []);
  useEffect(() => { loadLimits(); }, [loadLimits]);
  return { limits, loadLimits };
}
