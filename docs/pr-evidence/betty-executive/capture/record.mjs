// Records a short walkthrough of the Betty scope filters and module nav (1440 px, light).
// Same env as shot.mjs: BASE, FRONTEND_DIR, CHROME_PATH. Writes betty-scope-nav.webm into ../recording/.
import { mkdirSync, copyFileSync, rmSync, readdirSync } from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const frontend = process.env.FRONTEND_DIR ?? path.resolve(here, "../../../../frontend");
const base = process.env.BASE ?? "http://127.0.0.1:3000";
const outDir = path.resolve(here, "../recording");
const tmpDir = path.join(outDir, ".tmp-video");
const { chromium } = await import(pathToFileURL(path.join(frontend, "node_modules/playwright/index.mjs")).href);

mkdirSync(tmpDir, { recursive: true });
const browser = await chromium.launch(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : {});
try {
  const context = await browser.newContext({
    viewport: { width: 1440, height: 900 },
    recordVideo: { dir: tmpDir, size: { width: 1440, height: 900 } },
  });
  await context.addCookies([{ name: "agenticos_access_token", value: "fixture-token", url: base }]);
  const page = await context.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(String(e)));
  await page.goto(`${base}/betty?country=SG&sector=all`, { waitUntil: "networkidle" });
  const gotIt = page.getByRole("button", { name: "Got it" });
  if (await gotIt.isVisible().catch(() => false)) await gotIt.click();
  await page.waitForSelector("#betty-exec-title", { timeout: 60000 });
  await page.waitForTimeout(1000);

  // Dismiss any welcome or "What's new" dialog so it does not cover the walkthrough.
  const dismissDialogs = async () => {
    for (let i = 0; i < 3; i++) {
      const dialog = page.getByRole("dialog");
      if (!(await dialog.isVisible().catch(() => false))) return;
      const gotIt = page.getByRole("button", { name: "Got it" });
      if (await gotIt.isVisible().catch(() => false)) await gotIt.click();
      else await page.keyboard.press("Escape");
      await page.waitForTimeout(400);
    }
  };

  // 1. Country filter: SG -> TH, then sector: all -> hps. Each write goes to the URL.
  const selects = page.locator("select");
  await selects.nth(0).selectOption("TH");
  await page.waitForURL(/country=TH/);
  await page.waitForTimeout(800);
  await selects.nth(1).selectOption("hps");
  await page.waitForURL(/sector=hps/);
  await page.waitForTimeout(1000);

  // 2. Module nav: open Architecture (not built, so it shows the coming-soon state).
  await dismissDialogs();
  await page.locator('a[href^="/betty/architecture"]').first().click();
  await page.waitForSelector("#betty-coming-soon-title", { timeout: 60000 });
  await page.waitForTimeout(1200);

  await dismissDialogs();

  // 3. Back to the Executive page, keeping the scope in the URL.
  await page.locator('section[aria-labelledby="betty-coming-soon-title"] a').first().click();
  await page.waitForSelector("#betty-exec-title", { timeout: 60000 });
  await page.waitForTimeout(1200);

  await page.close();
  await context.close();
  const video = readdirSync(tmpDir).find((f) => f.endsWith(".webm"));
  copyFileSync(path.join(tmpDir, video), path.join(outDir, "betty-scope-nav.webm"));
  console.log("recording ok", errors.length ? errors.slice(0, 2) : "no page errors", "final URL checked by waitForURL");
} finally {
  await browser.close();
  rmSync(tmpDir, { recursive: true, force: true });
}
