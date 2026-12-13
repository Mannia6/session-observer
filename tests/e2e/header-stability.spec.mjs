import { test, expect } from "@playwright/test";

const sample = (usedPercent, ageMinutes, resetInMinutes) => ({ usedPercent,
  capturedAt: new Date(Date.now() - ageMinutes * 60_000).toISOString(), resetsAt: new Date(Date.now() + resetInMinutes * 60_000).toISOString() });
const STATES = [
  { codex: {}, claude: {} },
  { codex: { fiveHour: sample(0, 1, 5), week: sample(100, 1, 5) }, claude: { fiveHour: sample(91, 1, 300), week: sample(45, 1, 9000) } },
  { codex: { fiveHour: sample(10, 3000, -1), week: sample(66, 3000, 4000) }, claude: { fiveHour: sample(5, 90, 200), week: null } },
];

for (const width of [1280, 1366, 1920]) {
  test(`header stays still while status texts and limit values change at ${width}px`, async ({ page }, testInfo) => {
    let state = 0;
    await page.route("**/api/limits", (route) => route.fulfill({ json: STATES[state] }));
    await page.route("**/api/observability", async (route) => {
      await new Promise((resolve) => setTimeout(resolve, 800));
      await route.continue();
    });
    await page.setViewportSize({ width, height: 768 });
    await page.goto("/?tab=overview");
    const badge = page.locator(".refresh-status-badge");
    await expect(badge).toHaveText("Automatická aktualizace");
    const positions = () => page.evaluate(() => [".limits-group", ".limits-value", ".refresh-status-badge", ".product-topbar__actions button"]
      .flatMap((query) => [...document.querySelectorAll(query)].map((node) => {
        const box = node.getBoundingClientRect();
        return `${query} ${Math.round(box.x)}+${Math.round(box.width)}`;
      })));
    const initial = await positions();
    const refresh = page.getByRole("button", { name: "Obnovit aktuální pohled" });

    // Repeated refreshes with changing values; the indicator really switches its text.
    for (let round = 0; round < 6; round++) {
      state = round % STATES.length;
      await refresh.click();
      await expect(badge).toHaveText("Aktualizace");
      expect(await positions()).toEqual(initial);
      await expect(badge).toHaveText("Automatická aktualizace");
      expect(await positions()).toEqual(initial);
    }
    // Every indicator text fits its reserved space.
    for (const text of ["Aktualizace", "Čeká na aktualizaci", "Automatická aktualizace", "Automatický pokus"]) {
      const fits = await page.evaluate((value) => {
        const label = document.querySelector(".refresh-status-badge .mantine-Badge-label");
        if (!label.offsetParent) return true; // indicator hidden on narrow windows
        label.textContent = value;
        return label.scrollWidth <= label.clientWidth;
      }, text);
      expect(fits, text).toBe(true);
      expect(await positions()).toEqual(initial);
    }
    // Switching views changes the title on the left, not the limits.
    for (const view of ["Projekty", "Události", "Relace", "Přehled"]) {
      await page.getByRole("radio", { name: view, exact: true }).click();
      await expect(page.locator("[data-workbench-view]")).toBeVisible();
      expect(await positions(), view).toEqual(initial);
    }
    expect(await page.evaluate(() => {
      const [title, bar, actions] = [".product-breadcrumb strong", ".limits-bar", ".product-topbar__actions"].map((query) => document.querySelector(query).getBoundingClientRect());
      return document.documentElement.scrollWidth <= innerWidth && title.right <= bar.left && bar.right <= actions.left;
    })).toBe(true);
    await page.screenshot({ path: testInfo.outputPath(`header-${width}.png`) });
  });
}
