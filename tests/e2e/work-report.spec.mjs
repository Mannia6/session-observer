import { test, expect } from "@playwright/test";

test("work report is read from local logs, filterable and usable on a 1366px laptop", async ({ page, request }, testInfo) => {
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  const response = await request.get("/api/work-report");
  expect(response.status()).toBe(200);
  const data = await response.json();
  const demo = data.sessions.find((session) => session.sessionId === "demo-session");
  expect(demo.source).toBe("codex");
  expect(demo.segments.length).toBeGreaterThan(0);
  expect(JSON.stringify(data)).not.toContain("检查演示功能");
  expect((await request.get("/api/work-report", { headers: { "sec-fetch-site": "cross-site" } })).status()).toBe(403);

  await page.setViewportSize({ width: 1366, height: 768 });
  await page.goto("/?tab=tokens");
  await page.getByRole("radiogroup", { name: "Pohled na spotřebu tokenů" }).getByText("Pracovní výkaz", { exact: true }).click();
  const report = page.getByRole("region", { name: "Pracovní výkaz" });
  await report.getByRole("radiogroup", { name: "Období výkazu" }).getByText("Měsíc", { exact: true }).click();
  await expect(report.getByRole("table", { name: "Chronologický výkaz" }).getByRole("row").filter({ hasText: "demo-project" }).first()).toBeVisible();
  await expect(report).toContainText("odhad");
  for (const label of ["Codex ≈", "Claude ≈", "Součet pracovních časů ≈", "Uplynulý čas bez překryvů ≈"]) await expect(report.getByText(label, { exact: true })).toBeVisible();
  await expect(report.getByLabel("Hranice nečinnosti")).toHaveValue("10");
  expect(await report.getByLabel("Hranice nečinnosti").locator("option").evaluateAll((options) => options.map((option) => option.value))).toEqual(["1", "5", "10", "15", "30"]);
  await report.getByLabel("Hranice nečinnosti").selectOption("1");
  await expect(report).toContainText("pauzy delší než 1 min");
  await expect(report.locator(".data-chart__plot svg")).toBeVisible();
  await page.screenshot({ path: testInfo.outputPath("work-report-1366.png"), fullPage: true });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await report.getByRole("combobox", { name: "Agent", exact: true }).selectOption("claude");
  await expect(report.getByRole("table", { name: "Chronologický výkaz" }).getByRole("row").filter({ hasText: "Codex" })).toHaveCount(0);
  await report.getByRole("radiogroup", { name: "Období výkazu" }).getByText("Vlastní období", { exact: true }).click();
  await report.getByLabel("Od data").fill("2020-01-01");
  await report.getByLabel("Do data").fill("2020-01-02");
  await expect(report.getByText("V tomto období není zaznamenaná žádná práce.")).toBeVisible();
  await page.setViewportSize({ width: 390, height: 844 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390);
  expect(errors).toEqual([]);
});
