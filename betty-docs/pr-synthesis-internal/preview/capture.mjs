// Captures the synthetic before/after previews. Start serve.mjs twice first:
// after on 5189 (this checkout), before on 5190 (PREVIEW_FRONTEND = a base-commit checkout).
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import path from "node:path";

const root = fileURLToPath(new URL(".", import.meta.url));
const require = createRequire(
  path.join(root, "../../../frontend/package.json"),
);
const { chromium } = require("@playwright/test");
const out = path.join(root, "../screens");

const shots = [];
for (const moduleId of ["synthesis", "internal"])
  for (const width of [1440, 390]) {
    if (!process.env.PREVIEW_AFTER_ONLY) shots.push({
      name: `before-${moduleId}-${width}`,
      port: 5190,
      moduleId,
      width,
      before: true,
    });
    shots.push({
      name: `after-${moduleId}-${width}`,
      port: 5189,
      moduleId,
      width,
      before: false,
    });
  }

// PREVIEW_CHROME selects an installed Chromium when the pinned one is not downloaded.
const browser = await chromium.launch({
  executablePath: process.env.PREVIEW_CHROME,
});
const results = [];
for (const shot of shots) {
  const page = await browser.newPage({
    viewport: { width: shot.width, height: 900 },
  });
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  const query = `country=SG${shot.before ? "&before=1" : ""}`;
  await page.goto(
    `http://127.0.0.1:${shot.port}/betty/${shot.moduleId}?${query}`,
    {
      waitUntil: "commit",
      timeout: 240_000,
    },
  );
  await page.getByText("SYNTHETIC DATA").waitFor({ timeout: 240_000 });
  await page.waitForLoadState("networkidle", { timeout: 240_000 });
  const overflow = await page.evaluate(
    () =>
      document.documentElement.scrollWidth -
      document.documentElement.clientWidth,
  );
  // The shell scrolls inside its own container, so grow the viewport to the tallest one.
  const height = await page.evaluate(() =>
    Math.max(
      ...[...document.querySelectorAll("*")].map(
        (node) => node.scrollHeight + node.getBoundingClientRect().top,
      ),
    ),
  );
  await page.setViewportSize({
    width: shot.width,
    height: Math.min(Math.ceil(height) + 40, 12_000),
  });
  await page.waitForTimeout(500);
  await page.screenshot({
    path: path.join(out, `${shot.name}.png`),
    fullPage: true,
  });
  results.push({ name: shot.name, overflowPx: overflow, pageErrors: errors });
  await page.close();
}
await browser.close();
console.log(JSON.stringify(results, null, 1));
