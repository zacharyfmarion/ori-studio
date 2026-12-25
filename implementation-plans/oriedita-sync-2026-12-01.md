# Oriedita Sync 2026-12-01

## Goal

Record the 2026-12-01 upstream drift check for Oriedita and plan the porting
work it found. Result: **no commits in the watch paths**, but **6 commits
outside them change behavior in tools we have already ported**:
`MouseHandlerCreaseFixInaccurate` (5 commits) and `CREASE_MOVE_21` /
`CREASE_COPY_22` (1 commit). This plan tracks that work. It does not port
anything itself.

## Approach

Cloned `oriedita/oriedita` at `master` (HEAD `71e4c9bb`, 2026-11-08) and listed
`c02a5442..71e4c9bb`: 15 commits (4 merges of PRs #506, #508, #509 and #511,
plus 11 non-merge commits). None of them touch the watch paths
(`origami/src/main/`, `oriedita-data/.../save/`, `oriedita-data/.../export/`).
No tolerance changes in `Epsilon.java`, and no new save version.

The reference file says nothing outside the watch paths matters. That does not
hold here. Our kernel ports some editor-module handlers directly:
`crates/oristudio-cp/src/checks.rs` (`fix_inaccurate_for_indices`, a port of
`MouseHandlerCreaseFixInaccurate`) and
`crates/oristudio-cp/src/operations/transform.rs`
(`move_selected_lines` / `copy_selected_lines`, ports of the `CREASE_MOVE_21`
and `CREASE_COPY_22` handlers). So I read every one of the 11 diffs.

### Triage

| SHA | Bucket | Reasoning |
| --- | --- | --- |
| `a57a1d39` | PORT | FixInaccurate: the `getXform` square/default-square tolerance `allowedError` changes from `0.001` to `1e-4` (a tolerance constant). `undoXform` now runs on every candidate before the best one is picked. "Fixed lines" is now counted by comparing against the original lines at `1e-11`, and the per-fixer `allowedError` skip is gone. |
| `5fc70c15` | PORT | FixInaccurate: `fixData_22_5.bin` is deleted. The 22.5° data is now generated at runtime by `make(ranks, bound)` (`(a+b√2)/(c+d√2)`, deduplicated). Our port still embeds the old binary (`FIX_DATA_22_5_BYTES` in `checks.rs`). |
| `dc574f7e` | PORT | Fixes a bug in the generator from `5fc70c15`: the sign flips used to mutate the loop variables, so some `a,b,c,d` combinations were never produced. The final data set therefore differs from both the old binary and the first version of the generator. |
| `560d62f5` | PORT | FixInaccurate BP path: the early-exit threshold goes from `0.9` to `0.95`. Adds a grid-halving pass after the grid search, and "local 22.5° within BP" fixing of fractional parts (`fixBP_22_5`, using `make(10, 1)` data). |
| `2dc03d19` | PORT | FixInaccurate: the grid search now tries `gridModel.getGridSize() * 12` first (iteration 0). Fixes the halving pass (it now tests `gridSize/2` and recomputes `precision`). Splits the settings into `precision_22_5`, `precision_BPLocal22_5` and `use_BPLocal22_5` (default `false`, both precisions default `0.05`). |
| `34cb875d` | SKIP-REFACTOR | Renames `FixPrecisionModel` to `FixInaccurateModel` and `FixPrecisionUi` to `FixInaccurateUI`. No semantic change. |
| `a58584f5` | PORT | Move/Copy gain two-point selection, and their `doAction` also drops `d.unselect_all(false)` and the `Epsilon.high.gt0(delta)` guard. After a single Move, the moved lines now stay selected. After a Copy, the originals stay selected and the copies are not. Our port unselects everything (`transform.rs:316`, `:364`). |
| `e553d645` | SKIP-REFACTOR | Folds the Move/Copy step logic from `a58584f5` back into `BaseMouseHandlerLineTransform`. Same behavior. |
| `4f259aa6` | SKIP-UNPORTED | New interaction: hold Shift to place several Move/Copy destinations, applied in sequence. **A product decision for the maintainer, not a parity gap.** |
| `a994698c` | SKIP-UI | `StepMouseHandler` applies the "display point offset" to step-handler input. Pointer input only; we have our own frontend and no such setting. |
| `453b05a9` | SKIP-UNPORTED | Bugfix in `MouseHandlerCircleDrawApolloniusRadius`. The Apollonius tools are unported (already listed in `unported_upstream_features`); there are no matches in `crates/` or `apps/web/src`. |
| `71e4c9bb`, `8f33a81f`, `a9011409`, `25e84df7` | n/a | Merge commits for #506, #508, #509 and #511. Their content is covered by the rows above. |

### PORT items, by risk

1. **FixInaccurate xform tolerance and result selection** (`a57a1d39`).
   - **What changed:** the square and in-default-square detection tolerance
     goes from `0.001` to `1e-4`. Candidates are un-transformed before
     selection, and the fixed-line count is recomputed against the original
     coordinates.
   - **Affected:** `crates/oristudio-cp/src/checks.rs` (`fix_inaccurate_xform`
     `allowed_error = 0.001`; `fix_inaccurate_values`;
     `fix_inaccurate_with_data`; the BP fixer's `allowed_error` counting).
   - **Risk if skipped:** this is the tolerance class. A selection that is
     nearly square, or slightly outside ±200, takes a different transform path
     in our port than in Oriedita, and so gets different fixed coordinates. The
     reported "Fixed N lines" count also differs.
2. **FixInaccurate 22.5° data set** (`5fc70c15` + `dc574f7e`).
   - **What changed:** the embedded binary is replaced by runtime generation
     with the sign-flip bug fixed.
   - **Affected:** `checks.rs` (`FIX_DATA_22_5_BYTES`,
     `fix_inaccurate_data_22_5`). Port `make(15, 200)` with order-preserving
     deduplication; the order matters because the first match within precision
     wins.
   - **Risk if skipped:** pure 22.5° fixes snap to a different candidate
     whenever the corrected generator adds a closer or earlier position.
3. **FixInaccurate BP path and grid search** (`560d62f5` + `2dc03d19`).
   - **What changed:** the `0.95` early exit, the grid-size-first search
     (iteration 0 uses the document grid size × 12), the grid-halving pass with
     precision recomputed, and optional local 22.5° fixing.
   - **Affected:** `checks.rs` (`fix_inaccurate_bp`, `FixInaccurateOptions`).
     The wasm bridge and web UI also need the new options:
     `crates/oristudio-cp-wasm`, `apps/web/src/components/panels/CpContextToolPanel.tsx`.
     The grid-size input needs the document grid size passed into the
     operation (`fix_inaccurate_options` in `crates/oristudio-cp/src/lib.rs`).
   - **Risk if skipped:** BP selections choose a different grid (for example,
     a coarser grid after halving) and snap differently. Local 22.5° is opt-in
     upstream, so its default output is unaffected.
4. **Move/Copy post-operation selection** (`a58584f5`).
   - **What changed:** the moved lines (Move) or the originals (Copy) stay
     selected, and the zero-delta guard is gone.
   - **Affected:** `crates/oristudio-cp/src/operations/transform.rs`
     (`move_selected_lines`, `copy_selected_lines`).
   - **Risk if skipped:** low. Geometry is identical; only the selection state
     after the operation differs. Confirm upstream intends this (the Copy path
     has no comment saying so) before porting.

### Recommendation for the watch list

This run found real drift in `oriedita/src/main/java/oriedita/editor/handler/`
and `oriedita-data/src/main/java/oriedita/editor/databinding/`. The current
watch paths do not cover either one. Consider adding the specific handler
files we port (`MouseHandlerCreaseFixInaccurate.java`,
`BaseMouseHandlerLineTransform.java`, `MouseHandlerCreaseMove.java`,
`MouseHandlerCreaseCopy.java`) and `FixInaccurateModel.java` to
`watch_paths` and to `references/oriedita.md`. That is a maintainer decision,
so this run does not change it.

## Affected Areas

- `crates/oristudio-cp/src/checks.rs`: FixInaccurate port
- `crates/oristudio-cp/src/lib.rs`: `fix_inaccurate_options`, grid size input
- `crates/oristudio-cp/src/operations/transform.rs`: Move/Copy selection state
- `crates/oristudio-cp-wasm`, `apps/web/src/components/panels/CpContextToolPanel.tsx`: new FixInaccurate options
- `crates/oristudio-cp/tests/oriedita_operations_oracle.rs`, `tools/oriedita-oracle`: parity coverage once re-vendored
- `third_party/oriedita/` and `vendored_commit` are **untouched**. Porting
  these items requires re-vendoring to `71e4c9bb` first, which is a separate
  step that runs the oracles.

## Checklist

- [x] Read `upstream-sync.json` state
- [x] Fetch upstream and list commits in watch paths (0 found)
- [x] Read all 11 non-merge diffs outside the watch paths that touch ported handlers
- [x] Advance `last_checked_commit` to `71e4c9bb` and `last_checked_date` to 2026-12-01
- [ ] Re-vendor `third_party/oriedita` to `71e4c9bb` and update the oracle
- [ ] Port `a57a1d39`: xform tolerance `1e-4`, undo-xform before selection, recount fixed lines
- [ ] Port `5fc70c15` + `dc574f7e`: runtime 22.5° data generation (replace `FIX_DATA_22_5_BYTES`)
- [ ] Port `560d62f5` + `2dc03d19`: BP grid search (grid size × 12 first, halving, `0.95` exit), local 22.5° option and split precisions
- [ ] Port `a58584f5`: Move/Copy post-operation selection state (after confirming upstream intent)
- [ ] Decide whether to adopt Shift multi-destination Move/Copy (`4f259aa6`)
- [ ] Decide whether to widen the Oriedita watch paths
