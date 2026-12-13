import { expect, test } from "vitest";
import { errorMessage } from "./client";

test("překládá známou chybu služby a zachovává neznámé technické detaily", () => {
  expect(errorMessage("Query cancelled")).toBe("Dotaz byl zrušen.");
  expect(errorMessage("E_CUSTOM_DETAIL")).toContain("E_CUSTOM_DETAIL");
});
