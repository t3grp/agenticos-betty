import { chromium } from "/home/omb/work-juno-betty/repo/frontend/node_modules/playwright/index.mjs";

const base = "http://127.0.0.1:3000";
const shots = [
  { name: "exec-1440-light", width: 1440, height: 900, dark: false },
  { name: "exec-1440-dark", width: 1440, height: 900, dark: true },
  { name: "exec-390-light", width: 390, height: 844, dark: false },
  { name: "exec-390-dark", width: 390, height: 844, dark: true },
];

const browser = await chromium.launch({ executablePath: "/home/omb/.cache/ms-playwright/chromium_headless_shell-1234/chrome-headless-shell-linux64/chrome-headless-shell" });
try {
  for (const shot of shots) {
    const context = await browser.newContext({ viewport: { width: shot.width, height: shot.height }, deviceScaleFactor: 1 });
    await context.addCookies([{ name: "agenticos_access_token", value: "fixture-token", url: base }]);
    const page = await context.newPage();
    const errors = [];
    page.on("pageerror", (e) => errors.push(String(e)));
    await page.goto(`${base}/betty?country=SG&sector=all`, { waitUntil: "networkidle" });
    const gotIt = page.getByRole("button", { name: "Got it" });
    if (await gotIt.isVisible().catch(() => false)) await gotIt.click();
    await page.evaluate((dark) => document.documentElement.classList.toggle("dark", dark), shot.dark);
    await page.waitForSelector("#betty-exec-title", { timeout: 60000 });
    await page.waitForTimeout(800);
    if (await gotIt.isVisible().catch(() => false)) await gotIt.click();
    await page.waitForTimeout(400);
    await page.screenshot({ path: `/home/omb/work-juno-betty/shots/${shot.name}.png`, fullPage: true });
    console.log(shot.name, "ok", errors.length ? errors.slice(0, 2) : "no page errors");
    await context.close();
  }
} finally {
  await browser.close();
}
