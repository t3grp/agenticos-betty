# DDSS SEA synthetic preview

Run `bun serve.mjs` from this directory to preview the branch under review at `http://127.0.0.1:5189/`. This Vite page uses only committed synthetic fixture rows and has no backend, authentication or live API.

The competitor preview includes an empty-replacement case: a retained synthetic competitor row is older than a newer `__scope__` marker. The preview passes both through the same snapshot selection used by the source path, so the stale row disappears.

For a baseline comparison, set `BETTY_PREVIEW_FRONTEND` to a clean worktree at the PR base commit and run the same command. `BETTY_PREVIEW_PORT` can select a different local port.
