# Betty Dashboard BoardUI bundle

This folder builds the self-contained Betty Dashboard App artifact. Its output is
`../betty_dashboard_app.html`; the artifact embeds the React runtime, the free
BoardUI component subset, and the compiled Tailwind v4 CSS. It has no CDN, remote
font, or runtime asset request.

The output remains an HTML artifact, so it uses the existing HTML serving path.
Upstream React artifact publishing is a separate, flag-gated path; if that builder
is enabled before a future publish, the existing HTML format must be requested
explicitly to avoid the new-artifact React default.

The package versions are exact pins. After `package-lock.json` is generated and
committed, reproduce the artifact with:

```sh
npm ci
npm install-scripts approve esbuild
npm run build
```

The isolated build environment blocks dependency install scripts until they are
approved. The `esbuild` approval installs the pinned platform binary required by
the build; without it, the bundle cannot be produced.

The runtime uses the App's existing `agenticos.onData` subscription. The legacy
view factories still validate and shape their existing binding data; their
small-cell and differencing protections stay in those factories. The React
components only render the already-formatted values.

See `UPSTREAM.md` for component provenance and `BOARDUI-LICENSE` for the MIT
notice. No BoardUI Pro component, template, chart, or asset is included.
