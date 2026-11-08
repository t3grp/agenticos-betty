// Captures the Betty pages for the PR evidence folder.
// Needs: the stub backend (stub_backend.py) on :8000 and `next start` on :3000 from the frontend folder.
// Env: BASE (default http://127.0.0.1:3000), FRONTEND_DIR (default: ../../../../frontend),
//      CHROME_PATH (optional Chromium executable; default is Playwright's own).
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const frontend = process.env.FRONTEND_DIR ?? path.resolve(here, "../../../../frontend");
const outDir = path.resolve(here, "..");
const base = process.env.BASE ?? "http://127.0.0.1:3000";
const { chromium } = await import(pathToFileURL(path.join(frontend, "node_modules/playwright/index.mjs")).href);

const shots = [
  { name: "exec-1440-light", path: "/betty?country=SG&sector=all", width: 1440, height: 900, dark: false },
  { name: "exec-1440-dark", path: "/betty?country=SG&sector=all", width: 1440, height: 900, dark: true },
  { name: "exec-390-light", path: "/betty?country=SG&sector=all", width: 390, height: 844, dark: false },
  { name: "exec-390-dark", path: "/betty?country=SG&sector=all", width: 390, height: 844, dark: true },
  { name: "filters-th-hps-1440-light", path: "/betty?country=TH&sector=hps", width: 1440, height: 900, dark: false },
  { name: "filters-th-hps-390-light", path: "/betty?country=TH&sector=hps", width: 390, height: 844, dark: false },
  { name: "coming-soon-architecture-390-light", path: "/betty/architecture?country=SG&sector=all", width: 390, height: 844, dark: false },
  { name: "coming-soon-architecture-1440-light", path: "/betty/architecture?country=SG&sector=all", width: 1440, height: 900, dark: false },
];

const browser = await chromium.launch(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : {});
try {
  for (const shot of shots) {
    const context = await browser.newContext({ viewport: { width: shot.width, height: shot.height }, deviceScaleFactor: 1 });
    await context.addCookies([{ name: "agenticos_access_token", value: "fixture-token", url: base }]);
    const page = await context.newPage();
    const errors = [];
    page.on("pageerror", (e) => errors.push(String(e)));
    await page.goto(`${base}${shot.path}`, { waitUntil: "networkidle" });
    const gotIt = page.getByRole("button", { name: "Got it" });
    if (await gotIt.isVisible().catch(() => false)) await gotIt.click();
    await page.evaluate((dark) => document.documentElement.classList.toggle("dark", dark), shot.dark);
    await page.waitForSelector(shot.path.startsWith("/betty/architecture") ? "#betty-coming-soon-title" : "#betty-exec-title", { timeout: 60000 });
    await page.waitForTimeout(800);
    await page.screenshot({ path: path.join(outDir, `${shot.name}.png`), fullPage: true });
    console.log(shot.name, "ok", errors.length ? errors.slice(0, 2) : "no page errors");
    await context.close();
  }
} finally {
  await browser.close();
}
