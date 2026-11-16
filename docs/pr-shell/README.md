# Native Betty shell parity

Frozen reference: [t3grp/Betty at 93d3354021cd1a8962d073785c47e060c531a733](https://github.com/t3grp/Betty/tree/93d3354021cd1a8962d073785c47e060c531a733/betty-next).
Native starting commit: `9fe3672d23600980d4e753f4c8b3e1281d866af6`.

## Measurements

Chrome, device scale 1, light theme, reduced motion, viewport height 1000px.
The 390px context also uses mobile emulation and touch input. Every pixel with
any unequal RGBA channel counts as different. No masks, alignment corrections,
color tolerances, or excluded footer pixels are used. Each image shows reference
on the left and native on the right. Magenta marks unequal pixels in diff images.

| Capture                               | Different pixels | Total pixels | Difference |
| ------------------------------------- | ---------------: | -----------: | ---------: |
| Desktop nav, 1440px viewport          |             1141 |       272000 |  0.419485% |
| Expanded mobile nav, 390px viewport   |             1141 |       305760 |  0.373168% |
| Desktop shell, 1440px viewport        |             1141 |      1440000 |  0.079236% |
| Expanded mobile shell, 390px viewport |             1141 |       390000 |  0.292564% |
| Desktop hovered nav                   |             1141 |       272000 |  0.419485% |
| Collapsed mobile shell                |                0 |       390000 |  0.000000% |

All 12 module routes produce the same nav and shell percentages at each width.
The branch also includes the already-local `betty` base at
`c995775b9e70df8389a9ff9c90a19eb74d2a590a`, whose parent
`df0d2c579a6d48bdfbf5e101855e0ba5dc5096ed` added the three planning modules.
The normal merge kept the base's inline fixture translation exemption; the
synthetic data and all shell feature changes remain intact.
Both nav sizes pass the maximum **0.5%** gate. The remaining nav pixels are the
disabled Library and How Betty works footer controls. Their reference destinations
are not implemented in native Betty. They retain their position and use the source
disabled treatment. The gate includes these pixels.

| Module route        | Desktop nav                                                                        | Mobile nav                                                                       | Native panel check               |
| ------------------- | ---------------------------------------------------------------------------------- | -------------------------------------------------------------------------------- | -------------------------------- |
| `/betty`            | [pair](nav-1440-side-by-side.png), [diff](nav-1440-diff.png)                       | [pair](nav-390-side-by-side.png), [diff](nav-390-diff.png)                       | Fixture insight A                |
| `/betty/landscape`  | [pair](landscape-nav-1440-side-by-side.png), [diff](landscape-nav-1440-diff.png)   | [pair](landscape-nav-390-side-by-side.png), [diff](landscape-nav-390-diff.png)   | Synthetic Core                   |
| `/betty/readiness`  | [pair](readiness-nav-1440-side-by-side.png), [diff](readiness-nav-1440-diff.png)   | [pair](readiness-nav-390-side-by-side.png), [diff](readiness-nav-390-diff.png)   | Synthetic cloud                  |
| `/betty/skills-gap` | [pair](skills-gap-nav-1440-side-by-side.png), [diff](skills-gap-nav-1440-diff.png) | [pair](skills-gap-nav-390-side-by-side.png), [diff](skills-gap-nav-390-diff.png) | Synthetic cloud                  |
| `/betty/reskilling` | [pair](reskilling-nav-1440-side-by-side.png), [diff](reskilling-nav-1440-diff.png) | [pair](reskilling-nav-390-side-by-side.png), [diff](reskilling-nav-390-diff.png) | Synthetic cloud                  |
| `/betty/market`     | [pair](market-nav-1440-side-by-side.png), [diff](market-nav-1440-diff.png)         | [pair](market-nav-390-side-by-side.png), [diff](market-nav-390-diff.png)         | 1,240 employees                  |
| `/betty/ddss-sea`   | [pair](ddss-sea-nav-1440-side-by-side.png), [diff](ddss-sea-nav-1440-diff.png)     | [pair](ddss-sea-nav-390-side-by-side.png), [diff](ddss-sea-nav-390-diff.png)     | 240 roles                        |
| `/betty/pipeline`   | [pair](pipeline-nav-1440-side-by-side.png), [diff](pipeline-nav-1440-diff.png)     | [pair](pipeline-nav-390-side-by-side.png), [diff](pipeline-nav-390-diff.png)     | 1,240 employees                  |
| `/betty/clients`    | [pair](clients-nav-1440-side-by-side.png), [diff](clients-nav-1440-diff.png)       | [pair](clients-nav-390-side-by-side.png), [diff](clients-nav-390-diff.png)       | Synthetic client-sector evidence |

The additional `/betty/automation`, `/betty/scenario`, and `/betty/jtbd` routes have
the same nav/shell image pairs, using `automation`, `scenario`, and `jtbd` prefixes.
Their real native panels pass checks for Metrics Summary and 1,200 aggregate roles,
Synthetic cloud, and Synthetic growth, respectively. Talent Planning omits header
scope and data status controls, as the frozen source does.

Each route also has matching `<module>-shell-<width>-side-by-side.png` and
`<module>-shell-<width>-diff.png` files. Executive uses no module prefix.
[Desktop shell](shell-1440-side-by-side.png), [mobile shell](shell-390-side-by-side.png),
[hovered nav](hover-nav-1440-side-by-side.png), and
[collapsed mobile shell](collapsed-shell-390-side-by-side.png) cover the shared chrome.

## Source values

Values come from the frozen `dashboard-sidebar.tsx`, `dashboard-header.tsx`,
`dashboard-nav.ts`, `precision-workspace.module.css`, `dashboard-shell.module.css`,
`pro/workspace/workspace.module.css`, BoardUI controls, and theme files.
The late label-padding override in `precision-workspace.module.css` applies.
Native platform Lucide stroke overrides are reset within Betty chrome.

| Element             | Frozen value                                                                             |
| ------------------- | ---------------------------------------------------------------------------------------- |
| Desktop rail        | 272px grid column; 260px card; 12px gutter; 24px radius                                  |
| Desktop card height | `calc(100dvh - 24px)`                                                                    |
| Mobile breakpoint   | 896px; in-flow expanding navigation; body capped at 55svh                                |
| Nav row             | Minimum 44px; padding 8px 12px; gap 12px; radius 10px                                    |
| Nav glyph           | 18px box; viewBox 24; stroke 2                                                           |
| Nav label           | Inter 13px/18px; weight 500; active 600; label padding 0                                 |
| Brand               | 36px mark; radius 10px; title 16px/22px, weight 600                                      |
| Header              | Desktop padding 20px 28px 4px; mobile 16px 16px 8px                                      |
| Header title        | 20px/26px, weight 600                                                                    |
| Content             | Desktop top 16px, horizontal clamp(16px, 2.5vw, 28px), bottom 28px; mobile 4px 16px 16px |
| Neutral surfaces    | White card; #f7f7f7 canvas; #ebebeb border                                               |
| Nav text            | oklch(.145 0 0) primary; oklch(.439 0 0) secondary; source tertiary color mix            |

Inter Latin variable is stored locally with its OFL license. Betty-specific CSS
is scoped; platform chrome outside `/betty` keeps its existing layout.

## Fixture boundaries and limits

`frontend/scripts/betty-shell-visual.mjs` loads immutable reference Sidebar and
Header source through read-only GitHub contents requests. Their rendered controls
and CSS remain source code. The profile menu declarations are extracted from the
original large shell module with TypeScript's parser. Reference source is cached
under ignored `frontend/node_modules/.cache/betty-reference`.

Both shell captures receive the same synthetic SG/all scope, account, pending
status, common body fixture, and module availability. The reference navigation
policy marks native-unbuilt entries unavailable through its own disabled UI.
No production data, authentication requests, or server are required. The inactive
reference Assistant panel is a fixture boundary and is not visually measured.

After each shell capture, the script mounts the real native module components
with existing synthetic aggregate fixtures in their real query cache. It checks
the module heading and data evidence at both widths. This is a native panel smoke
check. The screenshot comparisons measure shell and navigation, not reference
panel parity; panel drift remains a separate follow-up scope.

The native account menu, logout action, command palette and notification inbox
keep their platform implementations. Export and Save to Library remain disabled
because native implementations are absent. Pending/empty reference data disables
them through the original source availability helper. Snapshot reference data can
enable those source actions; this change does not port their server behavior.

The user chose exact reference navigation. Skills gap, Reskilling, Pipeline,
Clients, and DDSS SEA retain only their direct module URLs. Skills gap and
Reskilling highlight Skills Readiness; Pipeline and Clients highlight Market
Signals. DDSS SEA has no extra rail entry. Scope query parameters still work.

The existing dashboard AuthGuard and BettyAccessGate are unchanged. The current
native gate checks `tables:view`; the issue's `betty:view` wording does not name
the permission used by this starting commit. No permission catalog, server,
authentication, or importer code changes are included. The component fixture does
not claim a full authenticated end-to-end test.

## Reproduce

From `frontend/`, with authenticated read-only access to `t3grp/Betty` through `gh`:

```powershell
bun install --frozen-lockfile
bun install --cwd scripts/shell-visual-runtime --frozen-lockfile
$env:PLAYWRIGHT_CHANNEL = 'chrome'
node scripts/betty-shell-visual.mjs
```

Omit `PLAYWRIGHT_CHANNEL` to use an installed Playwright Chromium. The script starts
an ephemeral loopback fixture server, closes browser and server when done, writes
only comparison images here, and saves a unique results JSON under ignored
`frontend/work/logs/`. It exits nonzero for a nav result above 0.5%, a geometry
mismatch, a browser exception, or a failed native module check. Tooling and
fixture files live under `frontend/scripts/`; this folder contains no preview
server scaffolding.

The merge verification passed seven shell/planning files (67 tests) and the four
workflow test files (82 tests). The visual rerun passed all 12 routes at both
widths with unchanged metrics and byte-identical comparison images.

The local quick check is not fully green. Ruff formatting reports the unchanged
base file `scripts/betty/test_planning_native.py`. Full frontend ESLint reports
four existing `@next/next/no-img-element` warnings in unchanged metadata image
files; its zero-warning policy fails. Default Windows-target ty reports Unix-only
attributes; Linux-target ty passes. Canonical frontend formatting passes in this
checkout. `make` is unavailable here; the recipe commands and explicit Windows
adaptations are recorded in the PR. CI and full suites are separate evidence.
