// Isolated preview only. No backend, importer, authentication or live data access.
// PREVIEW_FRONTEND points at another checkout's frontend (the base commit, for "before" captures).
import { fileURLToPath, pathToFileURL } from "node:url";
import path from "node:path";
import { existsSync, realpathSync, symlinkSync } from "node:fs";

const root = fileURLToPath(new URL(".", import.meta.url));
const frontend = path.resolve(
  process.env.PREVIEW_FRONTEND ?? path.join(root, "../../../frontend"),
);
const port = Number(process.env.PREVIEW_PORT ?? 5189);
const { createServer } = await import(
  pathToFileURL(path.join(frontend, "node_modules/vite/dist/node/index.js"))
    .href
);
const { default: tailwind } = await import(
  pathToFileURL(
    path.join(frontend, "node_modules/@tailwindcss/postcss/dist/index.mjs"),
  ).href
);
if (!existsSync(path.join(root, "node_modules"))) {
  symlinkSync(
    path.join(frontend, "node_modules"),
    path.join(root, "node_modules"),
    process.platform === "win32" ? "junction" : "dir",
  );
}
const server = await createServer({
  configFile: false,
  cacheDir: path.resolve(root, "../../../.dev-agent/preview-cache-" + port),
  root,
  server: {
    host: "127.0.0.1",
    port,
    strictPort: true,
    fs: {
      allow: [
        root,
        frontend,
        realpathSync(path.join(frontend, "node_modules", "..")),
      ],
    },
  },
  resolve: {
    alias: [
      // The base checkout has no Synthesis or Internal component; "before" never renders them.
      ...["betty-synthesis", "betty-internal"]
        .filter(
          (name) =>
            !existsSync(
              path.join(frontend, `src/components/betty/${name}.tsx`),
            ),
        )
        .map((name) => ({
          find: `@/components/betty/${name}`,
          replacement: path.join(root, "absent.ts"),
        })),
      {
        find: "@/hooks/use-betty-synthesis",
        replacement: path.join(root, "synthesis-hook.ts"),
      },
      {
        find: "@/hooks/use-betty-internal",
        replacement: path.join(root, "internal-hook.ts"),
      },
      {
        find: "@/lib/locale-navigation",
        replacement: path.join(root, "navigation.tsx"),
      },
      {
        find: "next/navigation",
        replacement: path.join(root, "navigation.tsx"),
      },
      {
        find: "@messages",
        replacement: path.join(frontend, "messages/en.json"),
      },
      { find: "@", replacement: path.join(frontend, "src") },
    ],
    dedupe: ["react", "react-dom"],
  },
  esbuild: { jsx: "automatic" },
  css: { postcss: { plugins: [tailwind({ base: frontend })] } },
  define: { "process.env.NEXT_PUBLIC_BETTY_DATA_SOURCE": '"fixture"' },
});
await server.listen();
console.log(
  `Synthetic Synthesis/Internal preview: http://127.0.0.1:${port}/betty/synthesis?country=SG`,
);
