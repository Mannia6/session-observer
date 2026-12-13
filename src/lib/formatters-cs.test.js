import { describe, expect, it } from "vitest";
import { formatCompactNumber, formatHumanNumber, formatBytes, formatNumber } from "./formatters";

describe("české formátování", () => {
  it("používá evropské řády a desetinnou čárku", () => {
    expect(formatHumanNumber(12500)).toBe("12,5 tis.");
    expect(formatCompactNumber(1500000)).toBe("1,5 mil.");
    expect(formatCompactNumber(1200000000)).toBe("1,2 mld.");
    expect(formatBytes(1536)).toBe("1,5 KB");
    expect(formatNumber(1234)).toBe(new Intl.NumberFormat("cs-CZ").format(1234));
  });
});
