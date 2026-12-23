# Diagram capture bench

The Diagram half of the 3D view performance bench
(`implementation-plans/3d-view-performance.md`, items 4–6, and the "stored
scenes byte-identical" proof Wave 3 needs again): what importing a Fold step's
3D state, opening it in Pose, resting the view and asking Spread Layers cost in
Node, phase by phase, and whether two builds store the same pictures. Local and
on demand, never in CI, no goldens. Every output goes under `artifacts/perf/`
(ignored by git); outputs drawn from a private model stay there.

Node 22 throughout (`~/.nvm/versions/node/v22.14.0/bin/node`). Paths are from
the repository root.

```sh
NODE=~/.nvm/versions/node/v22.14.0/bin/node
MODEL="/path/to/model.osf"   # read-only; never copied into tracked paths
```

**Each side.** A label names the app code measured, by convention the commit it
comes from. `setup.mjs` bundles one tree's own modules, unchanged, with the
wasm it has built:

```sh
# The working copy.
$NODE scripts/perf-3d/diagram/setup.mjs --label <after>
# Another tree: a worktree, or `git archive <base> apps/web/src apps/web/package.json tests/fixtures/fold-examples`
# extracted under artifacts/ with the base's built wasm copied into its apps/web/src/generated/.
$NODE scripts/perf-3d/diagram/setup.mjs --label <base> --src <tree> --modules .
```

**One run.** `captures.mjs` replays the model's Fold sequence in-process, then
imports its last step's state as the app does (the From Fold… card, then Add),
opens Pose (the read, the skins mesh), rests the view at three cameras and asks
Spread Layers twice. Each phase records its time, the engine calls it made
(scenes, step actions, summaries), the spread solves and spatial captures it
ran, and the Sentry reports it made. `--all-steps` also captures every step of
the path, before and after, and a 3D one at an orbit; `--scenes` keeps each
stored scene.

```sh
$NODE scripts/perf-3d/diagram/captures.mjs --label <base> --osf "$MODEL" --all-steps --scenes
$NODE scripts/perf-3d/diagram/captures.mjs --label <after> --osf "$MODEL" --all-steps --scenes
$NODE scripts/perf-3d/diagram/compare.mjs artifacts/perf/<base>/diagram/<model>.json artifacts/perf/<after>/diagram/<model>.json
```

`compare.mjs` compares every stored scene by its sha256 and every swept step's
status, render, words and marks, and exits 1 on any difference; `cmp` on the
`--scenes` files says the same byte for byte. Run it over the fold fixtures
(`tests/fixtures/fold-examples/*.osf`) as well as the model.

A 3D step compares only between two builds of one orbit convention
(`../README.md`, Cameras). Its import is at the state's default view, which
Facing you changed (`implementation-plans/fold-3d-hold-still.md`, L9). The
rests and the sweep's orbit are offsets from that view, and a stored camera's
angles and orient are its convention's. So a table build and a facing build
store different scenes for it by design, and its words can differ where they
read a letter at the default view.

**Timing.** `series.mjs` runs both sides interleaved, a fresh process per run,
each started only under `--max-load` (the 1-minute load average, default 4),
and prints each phase's median with every run and the loads:

```sh
$NODE scripts/perf-3d/diagram/series.mjs --base <base> --after <after> --osf "$MODEL" --runs 3
```

Compare medians only at a similar load: here a run at a load above 3 was ~35%
slower.

**What it stands in for.** The workers run in-process: the spread solves answer
as the tree's own workers do (its `answerSolve`, or every failure `unavailable`
for a tree that has none), and a spread's vector picture is drawn as the spatial
capture worker draws it. Its raster picture needs a GPU canvas, so it fails as
a spread that could not be drawn, on both sides alike. The times are V8's on
the main thread: no browser, no reply cloning, no WebKit. The model is read as
it is on disk (`lib.mjs`, `readModel`).
