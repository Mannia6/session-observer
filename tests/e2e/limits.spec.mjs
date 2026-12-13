import { test, expect } from "@playwright/test";

test("header shows local account limits, marks old data and fits a 1366px laptop", async ({ page, request }, testInfo) => {
  const real = await (await request.get("/api/limits")).json();
  expect(Object.keys(real)).toEqual(["generatedAt", "codex", "claude"]);
  expect((await request.get("/api/limits", { headers: { "sec-fetch-site": "cross-site" } })).status()).toBe(403);

  const sample = (usedPercent, ageMinutes, resetInMinutes) => ({ usedPercent,
    capturedAt: new Date(Date.now() - ageMinutes * 60_000).toISOString(), resetsAt: new Date(Date.now() + resetInMinutes * 60_000).toISOString() });
  await page.route("**/api/limits", (route) => route.fulfill({ json: {
    codex: { fiveHour: sample(100, 1100, -5), week: sample(66, 1100, 4000) },
    claude: { fiveHour: sample(29, 1, 200), week: sample(85, 1, 4000) },
  } }));
  await page.setViewportSize({ width: 1366, height: 768 });
  await page.goto("/?tab=overview");
  const bar = page.getByRole("group", { name: "Zbývající limity účtů" });
  await expect(bar.getByLabel("Pětihodinový limit Codex: nedostupné")).toBeVisible();
  await expect(bar.getByLabel("Týdenní limit Codex: zbývá nejvýše 34 %, zastaralý údaj")).toBeVisible();
  await expect(bar.getByLabel("Pětihodinový limit Claude: zbývá nejvýše 71 %")).toBeVisible();
  await expect(bar.getByLabel("Týdenní limit Claude: zbývá nejvýše 15 %")).toHaveClass(/is-red/);
  await expect(bar.getByRole("group", { name: "Limity Codex" })).toContainText("Zastaralé");
  await bar.getByLabel("Týdenní limit Codex: zbývá nejvýše 34 %, zastaralý údaj").hover();
  await expect(page.getByRole("tooltip")).toContainText("nikoli potvrzený aktuální stav");
  const fits = () => page.evaluate(() => {
    const boxes = [".product-breadcrumb", ".limits-bar", ".product-topbar__actions"].map((query) => document.querySelector(query).getBoundingClientRect());
    return document.documentElement.scrollWidth <= innerWidth && boxes[0].right <= boxes[1].left && boxes[1].right <= boxes[2].left;
  });
  expect(await fits()).toBe(true);
  await page.screenshot({ path: testInfo.outputPath("limits-1366.png") });
  await page.setViewportSize({ width: 1024, height: 768 });
  expect(await fits()).toBe(true);
  // Widest state: nothing recorded at all.
  await page.unroute("**/api/limits");
  await page.route("**/api/limits", (route) => route.fulfill({ json: { codex: {}, claude: {} } }));
  await page.reload();
  await expect(bar.getByText("Nedostupné")).toHaveCount(4);
  for (const width of [1024, 1280, 1366, 1499, 1500, 1920]) {
    await page.setViewportSize({ width, height: 768 });
    expect(await fits(), `header at ${width}px`).toBe(true);
  }
  await page.setViewportSize({ width: 390, height: 844 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390);
});
