# Fold: "Too close to a point" limits

## Goal

Fold refuses ordinary folds with "Too close to a point" in two situations
where no person could see a near miss, let alone fold around one:

1. **A crease pattern with float noise in its coordinates** (the Discord report,
   `fox_in_the_clouds_fold_lines_too_close_bug.cp`). The fold line runs through
   21 places that line up only to 2.4e-9 of the sheet, and the snap demands
   1e-9 (`EXACT`). The imported state's own residual is 3.36e-9, so no line
   through several of its places can pass that check. The message then says
   the line misses a point, when it goes through it. This is a bug.
2. **Complex models** (`broken_bodo.osf`, 49 to 960 faces). Any point between
   1e-6 and 1e-3 of the sheet off the line, on paper the fold touches, is a
   near miss. As layers pile up, almost every line has one: 11.5% of random
   landmark lines are refused at 49 faces and 76% at 960; 2 of the designer's
   own 62 plain folds are refused outright. 1e-3 of a 15 cm sheet is 0.15 mm.

Both are fixed by changing a limit, not by turning the refusal into a warning:
a fold that cuts paper within the minimum feature of a point makes creases and
pieces the engine cannot keep consistent, so below the new limits it still
refuses.

## Approach

- **`EXACT` 1e-9 → 1e-8**, the largest the bands allow (`TOL / EXACT ≥ 100`).
  It is the engine's one "exactly on this line" distance: the snap check, the
  axiom ranking that ties roots landing alike, and the convex-panel test all
  read it, and all three misjudge a noisy model the same way. 1e-8 is above
  the noise of every imported model measured, and a fold that snaps through a
  point that far off its line still moves it by at most 2e-8, far below `TOL`.
- **`MIN_FEATURE` (μ) 1e-3 → 1e-4**, the smallest the bands allow
  (`MIN_FEATURE / TOL ≥ 100`). Everything defined by μ follows: near misses,
  short creases (< μ), thin pieces (< μ/2), the sliver guard, crease marks and
  free-line points on import, and the wasm operations that read it.
  Measured over random campaigns (40 seeds × 400 sequences × 12 steps): every
  landed state passes the full check and `State::make`. Research §6 chose 1e-3
  from spike campaigns before the structural validity gate and the image–image
  guard existed; its 1e-4 failures were sub-tol events those gates now refuse.
- **The two snap refusals get their own words.** `near_miss` carries its
  `cause`; the notice says "passes just beside a point" only for `band`, the
  case it describes. `snap_ambiguous` and `snap_changes_side` say what
  actually happened. A near miss's landmark fix reads "Fold through the
  point", which is what it does.
- **The fix button works on a fold its layer orders refused.** Its line is
  put in place of the step's, but a fold the engine refuses while resolving
  its layer orders hands on no step (`useFoldOrderResolution`), so the
  button took the path meant for an axiom with no roots, which on a free
  line does nothing. It now takes the step the picks built. This predates
  the change; found with real clicks, a free line 2.7e-5 from a corner.
- **The one `layer_order` refusal at μ = 1e-4** (1 of 129k campaign folds):
  two stacked faces about 1.04e-4 thick, their apexes 5e-5 apart, overlap by
  more than tol but share no overlay cell (`NoSharedCell`), so the order
  between them is ambiguous and the fold is refused. It is a refusal, not an
  invalid state. At 1e-3 faces that thin could not exist: pieces under μ/2,
  5e-4, were refused.
- **The web's mirrors of μ follow it**: the offsets that step beside a crease
  to find its face (`repeatOperation.ts`, `foldStepBuilder.ts`) stay under
  μ/2, the thinnest piece; the swivel meeting's slack is μ/2 as the engine's
  `SEEN_SLACK` is.
- **Random campaigns re-drawn.** The random generator reads μ, so every seeded
  campaign draws other states. Tests that named a case or counted a kind of
  outcome were moved to cases and samples that still hold one. The 3D tuck
  campaign turned up a gap that predates this change (its state's smallest
  crease is 0.08 of the sheet, so neither limit comes into it): where a
  tuck's block hinges on a crease already folded flat, the plane view refuses
  `folds_past_flat` before completing an order, and flat paper says
  `tuck_infeasible`. Both refuse; the test now counts it, and a follow-up
  should make the plane view answer as flat paper does.
- **`FOLD_ENGINE_VERSION` 8 → 9**: the same inputs can now land a state that
  version 8 refused.
- Fix the ignored `random_campaign` test's snap invariant, which predates
  deferring near misses on paper the fold leaves alone and fails at either μ.

## Affected Areas

- `crates/oristudio-fold/src/numerics.rs` — the two constants and their docs.
- `crates/oristudio-fold/src/lib.rs` — `FOLD_ENGINE_VERSION`.
- `crates/oristudio-fold/src/fold/line.rs` — unit tests sized to μ.
- `crates/oristudio-fold/tests/` — near-miss tests sized to μ; `random.rs`
  invariant; a regression test for the noisy crease pattern.
- `crates/oristudio-fold-wasm/tests/` — near-miss and short-line bridge
  tests, the reverse campaign case.
- Seeded campaign tests: `tuck.rs`, `reverse.rs`, `motion/`,
  `spatial_fold_campaigns.rs`, `spatial_hand_picked_tucks.rs`,
  `vertex_picture.rs`, `partial_precrease.rs`, the thin-face fixture.
- `apps/web/src/fold/tools/refusalNotice.ts` and its tests; locale files.
- `apps/web/src/fold/canvas/useFoldCanvasVerbs.ts` — the fix's `useLine`
  falls back to the built step; a regression test beside its others.
- `apps/web/src/fold/` — the offsets and slack that mirror μ, and the wasm
  tests sized to it.
- Docs: `crates/oristudio-fold/README.md`, `implementation-plans/fold-workspace.md`
  D5, `research/2026-10-08-fold-workspace.md` §6 (a dated note, not a rewrite).

## Checklist

- [x] Explain the one `layer_order` refusal seen at μ = 1e-4
- [x] `EXACT` → 1e-8, `MIN_FEATURE` → 1e-4, docs on both constants
- [x] Bump `FOLD_ENGINE_VERSION`
- [x] Rust tests resized to the new μ; regression test for the noisy pattern
- [x] `random_campaign` snap invariant follows the deferral rule
- [x] Seeded campaign tests re-drawn; the 3D tuck gap counted, not hidden
- [x] Notice words per near-miss cause, with tests and translations
- [x] "Fold through the point" works when the orders refused the fold
- [x] The web's mirrors of μ scaled with it
- [x] Docs updated (README, plan D5, research §6 note)
- [x] Validation: fmt, clippy, fold crate tests, wasm build, web lint, typecheck, tests, i18n
- [x] Draft PR against `main`
