# DDSS SEA synthetic preview

Run `bun serve.mjs` from this directory to preview the branch under review at `http://127.0.0.1:5189/`. This Vite page uses only committed synthetic fixture rows and has no backend, authentication or live API.

The preview mirrors the server-projected DDSS response: a current scope marker and one synthetic total-count field. Role breakdowns, filters and competitor panels are deferred; no retained historical payload or live table is loaded.

For a baseline comparison, set `BETTY_PREVIEW_FRONTEND` to a clean worktree at the PR base commit and run the same command. `BETTY_PREVIEW_PORT` can select a different local port.
