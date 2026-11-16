// Isolated preview only. No backend, importer, authentication or live data access.
import { createServer } from "../../../frontend/node_modules/vite/dist/node/index.js";
import tailwind from "../../../frontend/node_modules/@tailwindcss/postcss/dist/index.mjs";
import { fileURLToPath } from "node:url";
import path from "node:path";
import { existsSync, realpathSync, symlinkSync } from "node:fs";

const root = fileURLToPath(new URL(".", import.meta.url));
const frontend = path.resolve(root, "../../../frontend");
if (!existsSync(path.join(root, "node_modules"))) {
  symlinkSync(
    path.join(frontend, "node_modules"),
    path.join(root, "node_modules"),
    process.platform === "win32" ? "junction" : "dir",
  );
}
const server = await createServer({
  configFile: false,
  cacheDir: path.resolve(root, "../../../.dev-agent/preview-cache"),
  root,
  server: {
    host: "127.0.0.1",
    port: 5188,
    strictPort: true,
    fs: {
      allow: [
        path.resolve(root, "../../.."),
        realpathSync(path.join(frontend, "node_modules", "..")),
      ],
    },
  },
  resolve: {
    alias: [
      {
        find: "@/hooks/use-betty-market",
        replacement: path.join(root, "market-hook.ts"),
      },
      {
        find: "@/lib/locale-navigation",
        replacement: path.join(root, "navigation.tsx"),
      },
      {
        find: "next/navigation",
        replacement: path.join(root, "navigation.tsx"),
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
  "Synthetic Pipeline/Clients preview: http://127.0.0.1:5188/betty/pipeline?country=SG",
);
