import { expect, test } from "@playwright/test";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

// Synthetic transcript with remote resources; created only for this spec so other specs keep their fixture counts.
function writePrivacySession() {
  const { codex } = JSON.parse(fs.readFileSync(path.join(os.tmpdir(), "observer-e2e-live-8878.json"), "utf8"));
  const file = path.join(codex, "privacy-session.jsonl");
  const now = Date.now();
  const privacyMarkdown = [
    "## Kontrola soukromí",
    "![Externí obrázek](https://observer-audit.invalid/absolute.png)",
    "![Relativní k protokolu](//observer-audit.invalid/relative.png)",
    "![Místní obrázek](/observer-audit-local.svg)",
    "[Externí odkaz](https://observer-audit.invalid/manual)",
  ].join("\n\n");
  fs.writeFileSync(file, [
    { type: "session_meta", timestamp: new Date(now - 3600000).toISOString(), payload: { id: "privacy-session", title: "Kontrola soukromí", cwd: "/fixture/privacy" } },
    { type: "response_item", timestamp: new Date(now - 3599000).toISOString(), payload: { type: "message", role: "user", content: [{ type: "input_text", text: privacyMarkdown }] } },
  ].map((row) => JSON.stringify(row)).join("\n") + "\n");
  return file;
}

test("production UI renders local assets and keeps transcript resources offline", async ({ page, request, baseURL }) => {
  const origin = new URL(baseURL).origin;
  const externalRequests = [];
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  const privacyFile = writePrivacySession();
  try {
    await page.route("**/*", (route) => {
      const url = new URL(route.request().url());
      if (url.origin !== origin) {
        externalRequests.push(url.href);
        return route.abort();
      }
      if (url.pathname === "/observer-audit-local.svg") {
        return route.fulfill({
          contentType: "image/svg+xml",
          body: '<svg xmlns="http://www.w3.org/2000/svg" width="12" height="12"><rect width="12" height="12"/></svg>',
        });
      }
      return route.continue();
    });

    const sourceEvents = page.waitForRequest((req) => new URL(req.url()).pathname === "/api/source-events");
    await page.goto("/?tab=overview");
    await sourceEvents;
    const liveSpeed = page.getByTestId("live-speed-panel");
    await expect(liveSpeed.getByRole("status")).toHaveText("Připojeno", { timeout: 20_000 });
    await expect(liveSpeed.locator(".live-speed__throughput .data-chart__plot svg")).toBeVisible();
    await page.getByRole("radio", { name: "Události", exact: true }).click();
    await page.getByRole("textbox", { name: "Hledat", exact: true }).fill("Kontrola soukromí");
    await page.getByRole("button", { name: "Hledat", exact: true }).click();
    await expect(page.locator(".event-row__open").filter({ hasText: "Kontrola soukromí" }).first()).toBeVisible();
    await page.goto("/?tab=sessions&session=privacy-session");
    await page.getByRole("tab", { name: "Konverzace", exact: true }).click();

    const conversation = page.locator(".conv-markdown");
    const blocked = conversation.getByText(/^Obrázek byl zablokován/);
    await expect(blocked).toHaveCount(2);
    const localImage = conversation.getByRole("img", { name: "Místní obrázek" });
    await expect(localImage).toBeVisible();
    await expect.poll(() => localImage.evaluate((image) => image.naturalWidth)).toBe(12);
    await expect(conversation.getByRole("link", { name: "Externí odkaz" })).toHaveAttribute("rel", "noreferrer");
    expect(externalRequests).toEqual([]);
    expect(errors).toEqual([]);

    const usage = await request.post("/api/codex-usage/refresh", { headers: { "X-Observer-Request": "1" } });
    expect(usage.status()).toBe(403);

    // Exercise the HTTP policy separately from the Markdown renderer.
    await page.evaluate(() => {
      window.observerPrivacyViolations = [];
      document.addEventListener("securitypolicyviolation", (event) => {
        if (event.blockedURI.includes("observer-audit.invalid")) window.observerPrivacyViolations.push(event.effectiveDirective);
      });
      const external = "https://observer-audit.invalid";
      const image = new Image();
      image.src = external + "/csp.png";
      document.body.append(image);
      const script = document.createElement("script");
      script.src = external + "/csp.js";
      document.head.append(script);
      void new FontFace("ObserverAudit", `url(${external}/csp.woff2)`).load().catch(() => {});
      void fetch(external + "/csp").catch(() => {});
    });
    await expect.poll(() => page.evaluate(() => [...new Set(window.observerPrivacyViolations)].sort())).toEqual([
      "connect-src", "font-src", "img-src", "script-src-elem",
    ]);
    await page.setViewportSize({ width: 390, height: 844 });
    await expect(blocked.first()).toBeVisible();
    await expect(localImage).toBeVisible();
  } finally {
    fs.rmSync(privacyFile, { force: true });
  }
});
