import { expect, test } from "vitest";
import { readableDialogueContent, readableEventSummary } from "./event-display";

test("český popisek nemění obsah původní zprávy", () => {
  const event = { callType: "Prompt", content: "用户输入 · původní obsah" };
  expect(readableDialogueContent(event)).toBe("původní obsah");
  expect(readableEventSummary(event)).toContain("用户输入 · původní obsah");
  expect(readableEventSummary(event)).toMatch(/^Vstup uživatele/);
});
