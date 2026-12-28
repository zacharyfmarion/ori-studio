# Web CI speed

## Goal

The owner, 2026-12-07: "web ci is really slow … Ideally I don't want to massively
increase the number of compute I use every PR, but if we need to use two jobs and
it finishes much faster then that's okay."

Cut the wall time of a PR's web CI from 18–38 min (median about 26) to about 11–13
min, at about the same runner-minutes, and without weakening any check: the
same lint, typecheck, unit tests, builds and browser lanes run on every PR, each on
the bytes it ran on before.

## Where the time goes

Measured from the `web-client` step timings of nine CI runs on 2026-12-07 (run ids
47893911572 to 47930631960), on `ubuntu-24.04` (4 vCPU):

| Step | Time | Notes |
| --- | --- | --- |
| Unit test web client | 9.2–13.8 min | 1595 files; summed per-file costs: import 564 s, tests 526 s, jsdom 334 s, transform 79 s, setup 77 s |
| Build wasm | 6.8–8.1 min on a miss, 0 on a hit | missed in 6 of 9 runs; `wasm-opt` is ~5 of the ~7 min |
| Install Playwright browsers | 0.4–8.9 min | 138 MB of WebKit system packages from the Ubuntu mirror: 7 s on a good day, 8 min at 280 kB/s on four of the nine runs |
| Lint | 1.3–1.7 min | |
| Build web client | 1.1–1.5 min | runs `tsc --noEmit` again after the typecheck step |
| Typecheck | 0.7–1.0 min | |
| Prettier | 0.7–1.0 min | |
| Setup (checkout → `npm ci`) | ~1.5 min | |

The unit tests are CPU-bound: each test file runs in a fresh process
(`isolate: true`), and three workers already use about 3.6 cores. Locally, the
`threads` pool was 5% faster and Node's compile cache 0%, so the suite's own cost is
left alone; running it beside the other checks is what shortens the wall time.

`wasm-opt` uses every core on its own (one bridge: 50 s on 1 core, 29 s on 2, 17 s
on 4, measured locally), so building bridges in parallel would gain little. The
win is not building the ones that did not change: recent PRs mostly touch
`oristudio-fold`, which only `oristudio-fold-wasm` depends on, while a miss rebuilt
all nine units.

## Approach

1. **Two web jobs.** `web-client` keeps every check except the web unit tests:
   Prettier, lint, i18n, the ReferenceFinder oracle and cross-check, typecheck,
   simulator and script tests, the production build and the browser lanes.
   `web-tests` runs the web unit tests. Both set up the same way through two
   composite actions, `setup-web` (toolchains, `npm ci`, the simulator build) and
   `build-wasm`. Lint and Prettier move ahead of the wasm build in `web-client`, so
   a formatting or lint failure reports in about three minutes.
2. **Rebuild only stale wasm units.** `scripts/wasm-bridges.mjs` reads the
   `build:wasm` chain from `apps/web/package.json`, and fingerprints each unit
   from what it reads: the toolchain versions, the shared Cargo files and CI
   files, the unit's expanded npm command, and every file of the crates in its
   Cargo path-dependency closure (plus any file an `include_*!` in them names
   outside that closure). The cache restores the most recent build, a manifest in
   it records each unit's fingerprint, and only units whose fingerprint differs
   are rebuilt. A unit is reused only on an exact fingerprint match, so the
   guarantee of the old single key ("built from exactly these inputs") holds per
   unit.
3. **Cache the Playwright system packages.** The `.deb` cache `native-oracle`
   already uses for Tauri's packages becomes the `cached-apt-install` composite
   action, used for both. Playwright's own dry run lists the packages, so nothing
   is hand-maintained, and `--with-deps` still runs afterwards to install anything
   the cache missed.
4. **No second `tsc`.** `web-client` runs `vite build` directly after its typecheck
   step instead of `npm run build:web`, whose script starts with the same
   `tsc --noEmit`.
5. **ESLint cache.** Lint runs with `--cache --cache-strategy content`, restoring
   the cache `main` last saved. Every rule in `apps/web/eslint.config.js` reads only
   the file it lints (none is type-aware), and the cache key carries the lockfile,
   `apps/web/package.json` and the config, so a cached result is the result ESLint
   would give.

Not changed: Prettier still checks every file (`--all`, the baseline set on
2026-12-04), the vitest configuration, and every check's commands.

## Affected Areas

- `.github/workflows/ci.yml`
- `.github/actions/setup-web/`, `.github/actions/build-wasm/`,
  `.github/actions/cached-apt-install/` (new)
- `scripts/wasm-bridges.mjs`, `scripts/wasm-bridges.test.mjs` (new)
- `AGENTS.md`, `CONTRIBUTING.md` (the CI description)

## Checklist

- [x] Measure where the web job's time goes (step timings, vitest breakdown, wasm per bridge)
- [x] `scripts/wasm-bridges.mjs` with tests
- [x] `setup-web`, `build-wasm` and `cached-apt-install` composite actions
- [x] Split `web-client` into `web-client` and `web-tests`; `native-oracle` on the shared apt action
- [x] ESLint cache; `vite build` without the second `tsc`
- [x] Update `AGENTS.md` and `CONTRIBUTING.md`
- [x] Validate locally (script tests, actionlint, a local stale/reuse run)
- [ ] Draft PR; compare its CI timings with the baseline above
