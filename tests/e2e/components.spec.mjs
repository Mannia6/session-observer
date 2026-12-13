import { test, expect } from "@playwright/test";

test("animated navigation changes SVG paths on hover and respects reduced motion", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await page.goto("/?tab=overview");
  const target = page.getByRole("navigation", { name: "Hlavní navigace" }).getByRole("radio", { name: "Tokeny", exact: true });
  const symbol = target.locator("[data-animated-symbol] svg");
  await expect(symbol).toBeVisible();
  // Hovering while the overview is still rendering lets the one-shot animation skip to its last frame unseen.
  await expect(page.getByTestId("overview-activity-chart").locator(".data-chart__plot svg")).toBeVisible();
  await expect(page.getByTestId("workspace-canvas").locator("[aria-busy=true]")).toHaveCount(0);
  // Let late rendering settle; the app keeps a live connection, so this wait is capped at 5 s.
  await page.waitForLoadState("networkidle", { timeout: 5000 }).catch(() => {});
  const before = await symbol.innerHTML();
  await target.hover();
  await expect.poll(() => symbol.innerHTML()).not.toBe(before);
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.mouse.move(900, 10);
  await page.waitForTimeout(100);
  const still = await symbol.innerHTML();
  await target.hover();
  await page.waitForTimeout(150);
  expect(await symbol.innerHTML()).toBe(still);
  await target.click();
  await expect(page.getByTestId("token-trend-chart").locator(".data-chart__plot svg")).toBeVisible();
});

test("chart values, metric switches and theme changes remain usable", async ({ page }, testInfo) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/?tab=tokens");
  const trend = page.getByTestId("token-trend-chart");
  await expect(trend.locator(".data-chart__plot svg")).toBeVisible();
  await expect(trend.locator("svg").getByText("Qwen Code", { exact: true })).toBeVisible();
  const qwenUsage = page.getByRole("list", { name: "Podíl tokenů podle platforem" }).getByRole("listitem").filter({ hasText: "Qwen Code" });
  await expect(qwenUsage).toContainText("Bez využití");
  await trend.getByRole("button", { name: "Zobrazit podrobnosti dat" }).click();
  await expect(trend.getByRole("columnheader", { name: "Codex", exact: true })).toBeVisible();
  await expect(trend.getByRole("columnheader", { name: "Qwen Code", exact: true })).toBeVisible();
  await expect(trend.getByRole("cell", { name: "50 400", exact: true }).first()).toBeVisible();
  await trend.getByRole("button", { name: "Zpět na graf" }).click();
  await page.locator(".mantine-SegmentedControl-label").getByText("Náklady", { exact: true }).click();
  await trend.getByRole("button", { name: "Zobrazit podrobnosti dat" }).click();
  await expect(trend.getByRole("columnheader", { name: "Odhad nákladů (USD)", exact: true })).toBeVisible();
  await trend.getByRole("button", { name: "Zpět na graf" }).click();
  await page.getByRole("button", { name: "Změnit motiv", exact: true }).click();
  await expect(trend.locator(".data-chart__plot svg")).toBeVisible();
  await page.screenshot({ path: testInfo.outputPath("token-charts-theme.png"), fullPage: true });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});
