import { test, expect } from "@playwright/test";

/**
 * E2E smoke tests for the packaged launcher UI.
 * Run against the built renderer served by `vite preview` or the Electron app
 * (`pnpm dist`, then point executablePath at the installed binary).
 */
test("home page renders AtlasCraft branding", async ({ page }) => {
  await page.goto("/");
  await expect(page.locator(".hero-kicker")).toHaveText("ATLASCRAFT");
  await expect(page.getByRole("button", { name: /play|install|update/i })).toBeVisible();
});

test("main navigation reaches all seven pages", async ({ page }) => {
  await page.goto("/");
  const pages = ["Versions", "Worlds", "Downloads", "Settings", "Diagnostics", "About"];
  for (const label of pages) {
    await page.getByRole("link", { name: label }).click();
    await expect(page.locator(".page-title")).toHaveText(label);
  }
});
