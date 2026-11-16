import { mkdirSync, writeFileSync } from "node:fs";
import { randomUUID } from "node:crypto";
import path from "node:path";
import { createRequire } from "node:module";
import { createViteServer as createServer } from "vitest/node";
import react from "@vitejs/plugin-react";
import tailwind from "@tailwindcss/postcss";
import sharp from "sharp";
import { chromium } from "@playwright/test";
import { acquireReference, referencePlugin, REFERENCE_SHA } from "./shell-reference.mjs";
import { acquireReferenceHeader, referenceHeaderPlugin } from "./shell-reference-header.mjs";

console.log(`Frozen reference ${REFERENCE_SHA}: ${acquireReference().length} source files`);
console.log(`Frozen header: ${acquireReferenceHeader().files.length} source files`);
const root = process.cwd();
const output = path.resolve("../docs/pr-shell");
mkdirSync(output, { recursive: true });
const routeShim = `import React from 'react'; const p=new URLSearchParams(location.search); export const usePathname=()=>p.get('module')==='exec'?'/betty':'/betty/'+(p.get('module')||'exec'); export const useSearchParams=()=>new URLSearchParams('country=SG&sector=all'); export const useRouter=()=>({replace:()=>{},push:()=>{}}); export const Link=({href,children,...props})=>React.createElement('a',{href,...props},children); export default Link;`;
const fixturePlugin = {
  name: "native-shell-fixture-boundaries",
  enforce: "pre",
  async resolveId(source, importer) {
    if (["next/navigation", "next/link", "@/lib/locale-navigation"].includes(source))
      return "\0routes";
    if (source === "next/image") return "\0image";
    if (source === "@/components/layout/sidebar-user") return "\0account";
    if (source === "@/hooks/use-organizations") return "\0organization";
    if (source === "@/hooks/use-auth") return "\0auth";
    if (source === "@/lib/notifications-api") return "\0notifications";
    if (source.startsWith("@/"))
      return this.resolve(path.resolve("src", source.slice(2)), importer, { skipSelf: true });
  },
  load(id) {
    if (id === "\0routes") return routeShim;
    if (id === "\0image")
      return `import React from 'react'; export default ({unoptimized,...props})=>React.createElement('img',props);`;
    if (id === "\0account") return `export const SidebarUser=()=>null;`;
    if (id === "\0organization")
      return `const org={id:'synthetic-org',name:'Synthetic Betty',is_personal:false,is_default:true}; export const useOrganizations=()=>({activeOrg:org,organizations:[org]}); export const useOrganizationList=()=>({data:[org],isPending:false,isError:false}); export const useTenantId=()=>org.id; export const useTenantGuard=()=>startedIn=>startedIn===org.id; export const serverFallbackOrg=orgs=>orgs.find(item=>item.id===org.id)||null; export const preferredOrg=serverFallbackOrg;`;
    if (id === "\0auth")
      return `const unavailable=()=>{throw new Error('No authentication requests in shell visual fixture');}; export const SIGN_IN_TIMEOUT_MS=20000; export const readSession=unavailable; export const useAdoptSession=()=>unavailable; export const useReauthenticate=()=>unavailable; export const sessionUnavailable=unavailable; export const stayOffline=unavailable; export const useAuth=()=>({user:{id:'synthetic-user',email:'visual@example.test',full_name:'Synthetic User',is_app_admin:false},logout:unavailable});`;
    if (id === "\0notifications")
      return `export const getUnreadNotificationCount=async()=>({count:0,approximate:false}); export const listNotifications=async()=>({items:[],next_cursor:null}); const unavailable=async()=>{throw new Error('No notification mutations in the synthetic fixture');}; export {unavailable as clearNotifications,unavailable as dismissNotification,unavailable as markAllNotificationsRead,unavailable as markNotificationRead};`;
  },
  configureServer(server) {
    server.middlewares.use((req, res, next) => {
      if (req.url?.startsWith("/fixture")) {
        res.setHeader("Content-Type", "text/html");
        server
          .transformIndexHtml(
            req.url,
            '<html><head><meta name="viewport" content="width=device-width, initial-scale=1"><link rel="icon" href="data:,"></head><body><div id="root"></div><script type="module" src="/scripts/shell-visual-fixture.jsx"></script></body></html>',
          )
          .then((html) => res.end(html))
          .catch(next);
      } else next();
    });
  },
};
const runtimeRequire = createRequire(path.resolve("scripts/shell-visual-runtime/package.json"));
const server = await createServer({
  root,
  configFile: false,
  plugins: [referenceHeaderPlugin(), referencePlugin(), fixturePlugin, react()],
  resolve: {
    dedupe: ["react", "react-dom"],
    alias: {
      "react-aria-components": runtimeRequire.resolve("react-aria-components"),
      "@remixicon/react": runtimeRequire.resolve("@remixicon/react"),
      "tw-animate-css": path.resolve(
        "scripts/shell-visual-runtime/node_modules/tw-animate-css/dist/tw-animate.css",
      ),
      "shadcn/tailwind.css": path.resolve(
        "scripts/shell-visual-runtime/node_modules/shadcn/dist/tailwind.css",
      ),
    },
  },
  css: { postcss: { plugins: [tailwind()] } },
  server: { host: "127.0.0.1", port: 0 },
  define: {
    "process.env": JSON.stringify({
      NEXT_PUBLIC_BETTY_DATA_SOURCE: "fixture",
      NODE_ENV: "development",
    }),
  },
});
await server.listen();
const base = `http://127.0.0.1:${server.httpServer.address().port}`;
const browser = await chromium.launch({ channel: process.env.PLAYWRIGHT_CHANNEL || undefined });
const results = [];
const runId = `${new Date().toISOString().replaceAll(/[:.]/g, "-")}-${randomUUID().slice(0, 8)}`;
const modules = [
  "exec",
  "landscape",
  "readiness",
  "skills-gap",
  "reskilling",
  "market",
  "ddss-sea",
  "pipeline",
  "clients",
  "automation",
  "scenario",
  "jtbd",
];
async function compare(captures, filename) {
  const metadata = await Promise.all(captures.map((buffer) => sharp(buffer).metadata()));
  if (metadata[0].width !== metadata[1].width || metadata[0].height !== metadata[1].height)
    throw new Error(
      `Geometry differs for ${filename}: ${JSON.stringify(metadata.map(({ width, height }) => ({ width, height })))}`,
    );
  const { width: w, height: h } = metadata[0];
  const pixels = await Promise.all(
    captures.map((buffer) => sharp(buffer).ensureAlpha().raw().toBuffer()),
  );
  const diff = Buffer.alloc(w * h * 4);
  let different = 0;
  for (let i = 0; i < diff.length; i += 4) {
    const mismatch = pixels[0].subarray(i, i + 4).some((value, c) => value !== pixels[1][i + c]);
    if (mismatch) different++;
    diff[i] = mismatch ? 255 : Math.round(pixels[0][i] * 0.25 + 190);
    diff[i + 1] = mismatch ? 0 : Math.round(pixels[0][i + 1] * 0.25 + 190);
    diff[i + 2] = mismatch ? 255 : Math.round(pixels[0][i + 2] * 0.25 + 190);
    diff[i + 3] = 255;
  }
  await sharp({ create: { width: w * 2, height: h, channels: 4, background: "white" } })
    .composite(captures.map((input, i) => ({ input, left: i * w, top: 0 })))
    .png()
    .toFile(path.join(output, `${filename}-side-by-side.png`));
  await sharp(diff, { raw: { width: w, height: h, channels: 4 } })
    .png()
    .toFile(path.join(output, `${filename}-diff.png`));
  return {
    imageWidth: w,
    imageHeight: h,
    differentPixels: different,
    totalPixels: w * h,
    percent: (different / (w * h)) * 100,
  };
}
try {
  for (const width of [1440, 390]) {
    for (const moduleId of modules) {
      const captures = [];
      const shellCaptures = [];
      const interactionCaptures = [];
      for (const surface of ["reference", "native"]) {
        const page = await browser.newPage({
          viewport: { width, height: 1000 },
          isMobile: width === 390,
          hasTouch: width === 390,
          deviceScaleFactor: 1,
          colorScheme: "light",
          reducedMotion: "reduce",
        });
        const errors = [];
        page.on("pageerror", (error) => {
          errors.push(error.message);
          console.error(error.message);
        });
        page.on("console", (message) => {
          if (message.type() === "error") console.error(message.text());
        });
        console.log(`Capturing ${surface} ${moduleId} at ${width}px`);
        await page.goto(`${base}/fixture?surface=${surface}&module=${moduleId}`, {
          waitUntil: "commit",
        });
        try {
          await page.locator("[data-boardui-workspace-nav]").waitFor({ timeout: 60000 });
        } catch (error) {
          await page.screenshot({
            path: path.resolve(`work/logs/visual-failure-${Date.now()}.png`),
          });
          throw error;
        }
        await page.evaluate(() => document.fonts.ready);
        if (width === 390) {
          if (moduleId === "exec") interactionCaptures.push(await page.screenshot());
          await page.getByRole("button", { name: /Browse.*modules/ }).click();
        }
        await page.getByRole("link", { name: "Executive Summary", exact: true }).waitFor();
        if (errors.length) throw new Error(errors.join("\n"));
        captures.push(await page.locator("[data-boardui-workspace-nav]").screenshot());
        shellCaptures.push(await page.screenshot());
        if (width === 1440 && moduleId === "exec") {
          await page.getByRole("link", { name: "Talent Landscape", exact: true }).hover();
          interactionCaptures.push(await page.locator("[data-boardui-workspace-nav]").screenshot());
        }
        if (surface === "native") {
          await page.goto(`${base}/fixture?surface=native&module=${moduleId}&panels=1`, {
            waitUntil: "commit",
          });
          const content = page.locator("#main-dashboard-content");
          if (moduleId === "automation") {
            // The real default is Metrics Summary. Its imported aggregate views remain in the source's disclosure.
            await content.getByRole("heading", { name: "Metrics Summary", exact: true }).waitFor();
            await content.locator("details > summary").click();
          }
          await content.getByRole("heading", { level: 1 }).waitFor();
          const evidence =
            moduleId === "exec"
              ? "Fixture insight A"
              : moduleId === "automation"
                ? "1,200"
                : moduleId === "scenario"
                  ? "Synthetic cloud"
                  : moduleId === "jtbd"
                    ? "Synthetic growth"
                    : moduleId === "ddss-sea"
                      ? "240"
                      : ["market", "pipeline"].includes(moduleId)
                        ? "1,240"
                        : moduleId === "clients"
                          ? "Synthetic"
                          : moduleId === "landscape"
                            ? "Synthetic Core"
                            : "Synthetic cloud";
          await content.getByText(evidence, { exact: false }).first().waitFor();
          if (await content.getByRole("alert").count())
            throw new Error(`Native module ${moduleId} has an error alert`);
          if (errors.length) throw new Error(errors.join("\n"));
          console.log(
            `Native module PASS ${moduleId} ${width}px: heading and synthetic evidence (${evidence})`,
          );
        }
        await page.close();
      }
      const prefix = moduleId === "exec" ? "" : `${moduleId}-`;
      const nav = await compare(captures, `${prefix}nav-${width}`);
      const shell = await compare(shellCaptures, `${prefix}shell-${width}`);
      const interaction =
        moduleId === "exec"
          ? await compare(
              interactionCaptures,
              width === 390 ? "collapsed-shell-390" : "hover-nav-1440",
            )
          : undefined;
      results.push({
        width,
        moduleId,
        nav,
        shell,
        interaction,
      });
      console.log(JSON.stringify(results.at(-1)));
    }
  }
  writeFileSync(
    path.resolve(`work/logs/${runId}-shell-visual-results.json`),
    JSON.stringify({ reference: REFERENCE_SHA, results }, null, 2),
  );
  if (results.some((result) => result.nav.percent > 0.5))
    throw new Error("Nav pixel difference exceeds 0.5%");
} finally {
  await browser.close();
  await server.close();
}
