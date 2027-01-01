# Box Pleating Studio sync — 2027-01-01

## Goal

Record the drift in `bp-studio/box-pleating-studio` (`main` at `b54ead239876`,
v0.9.0) since the last completed triage (`5029782af057`, v0.7.17), name the
changes confirmed to need porting, and hand the rest of the backlog to a human.
Nothing is ported here.

This supersedes the 2026-12-01 check (draft PR #727, issue #728), which covered
`5029782a..d9b880a0` and was not merged.

## Approach

Cloned upstream and listed `5029782a..main` restricted to `src/core/`,
`src/shared/json/` and `src/client/patches/migrations/`: **47 commits** (120 in
all). `src/core/` alone is 155 files, +10,364/−3,030.

That is over the drift skill's 25-commit stop threshold, so this run does not
classify every commit and **does not advance `last_checked_commit`**: advancing
it would bury the untriaged ones. What it did read in full:

- the eight watch-path commits added since the December check (the two merges
  were checked for conflict-resolution changes in the watch paths; none);
- the `.bps` format path, `src/client/patches/` and `src/shared/json/`;
- `5bbab74d`, found by searching the whole range for changes to tolerances.

### Confirmed PORT, highest risk first

| SHA | First release | What changed | Ours | Risk of skipping |
| --- | --- | --- | --- | --- |
| `eae23366` Foundations for 4-flap fan patterns | v0.8.0 | Registers `Migration.$add(StrategyMigration, "0.8")` in `src/client/patches/index.ts`. Strategy moves from `JPartition.strategy` to `JOverlap.gadget` (single-overlap partitions) or `JOverlap.join` (joined overlaps, default `SIMPLE`), in stretches, repo configurations and history mementos. Its `src/core/` half is not triaged. | `io/migrations.rs:5`, `model.rs:3`, and the strategy readers in `layout.rs`, `layout/joiner.rs`, `layout/generators.rs` | Every `.bps` saved by v0.8.0 or later is refused with `IncompatibleProject("Unrecognized version")`. |
| `5bbab74d` Make GeneralUnion robust against very short edges | v0.8.0 | Changes how tolerances are applied, not their values: `$containsPtOnLine` compares each difference with `EPSILON` instead of their product (`lineSegment.ts`); collinearity uses normalized distances instead of raw determinants, and crossing points snap to endpoints (`generalIntersector.ts`); slopes come from the original line (`generalComparators.ts`). | `sweep/mod.rs:74`, `sweep/general_union.rs:267`; `sweep/clip.rs` and `sweep/overlap.rs` share the line-segment predicate | Borderline union results differ silently. Our code still has the old forms. |
| `5d489967` + `f2519aa9` Reject stretches with crossing junctions | v0.8.8 | `Repository.$checkValidity` (`layout/repository.ts`) also fails when the tip-to-tip segments of two junctions among four distinct flaps cross. `f2519aa9` replaces the first version of the test, so port only the final form. | `layout.rs:1006` (`check_validity`) | We keep searching, and may accept a pattern, where upstream reports none. |
| `1f27490e` Reject files with non-integral values as corrupted | v0.8.8 | New `src/client/patches/checks/integralityCheck.ts`, run before the hard-limit check: edge lengths, flap positions and sizes, and sheet sizes must be safe integers. **Outside the watch paths** (`patches/checks/`, `patches/index.ts`). | `io/migrations.rs` (`process_value`, beside `hard_limit_check`) | The migration chain accepts files upstream refuses. Upstream's stated reason is that such values can cause infinite loops in the core. |
| `2045692e` Find the scale of universal GPS directly | v0.9.0 | `universalGPS.ts` computes the smallest usable scale instead of trying 2, 4, 6, … in turn. Same scale, so the same gadgets; upstream puts the old cost at about p³ steps for a large prime p × p overlap. Returns nothing when no scale fits. | `layout/generators.rs:1027` (`universal_gps`) | Slow searches on large prime overlaps. We already guard the no-fit case. |

### Other commits since the December check

| SHA | Bucket | Reasoning |
| --- | --- | --- |
| `649d0e01` Fix linting | `SKIP-REFACTOR` | Removes one blank line after a comment banner in each file. |
| `a7f58caa` Skip Core timeouts on too slow devices | `SKIP-UI` | In the watch paths, only adds `DeviceInfo.fps` to error reports (`project.ts`); the saved `JProject` shape is unchanged. |
| `105bca9f` Don't time out Core requests when overloaded | `SKIP-UI` | In the watch paths, only adds `CoreError.timerDelays` to error reports (`project.ts`). |
| `25266aad`, `fe9837ca` merges | `SKIP-REFACTOR` | No conflict-resolution edits in the watch paths. |

### Format and tolerance status

- The format is still `0.8`; v0.9.0 registers no newer version.
- The values of the shared `EPSILON` (1e-10, `math/geometry/float.ts`) and
  `RELAXED_EPSILON` (1e-9, `generalIntersector.ts`) are unchanged. New local
  constants arrive in `00138d8a` (`design/health/utils.ts`, 1e-6), `1b177906`
  (`design/tasks/graphics.ts`, 1e-9) and `9abae6de` (`layout/contour/glue.ts`
  and `regularization.ts`, 1e-9), all in untriaged commits.

### Outside the watch paths: the optimizer

`f660cdfb` *Replace SLSQP with L-BFGS penalty solver* (v0.9.0) drops NLopt and
rewrites basin hopping under `src/client/plugins/optimizer/`. Our
`crates/oristudio-bp/src/optimizer.rs` still uses SLSQP. The optimizer is not in
this upstream's watch paths, so no drift check would report it. Only the commit
message and file list were read. Two decisions for the maintainer: whether to
follow the new solver, and whether to watch that directory (and
`src/client/patches/`, rather than only `migrations/`).

### Untriaged: 37 `src/core/` commits

Oldest first: `00e067f2` CSP solver · `a82d5bbf` Carving rough contour ·
`8a2b7af0` Improve carving logic · `9cacc528` merge into release0800 ·
`f577a96e` Migrate to Rstest · `b8bd6869` Update documentations · `e321ae60` Fix
start/end resolution in raw trace contours · `c3a311de` Use stricter carving
rule · `f1a24709` Improve contour algorithm · `308279b5` Improve linting (json
and patches part is reflow only) · `f84b3eab` Improve contour algorithm ·
`599c9af1` debugAssert utilities · `c9cca038` Remove restriction about T in
standardJoinLogic · `506e80c8` Clarify triangleTransform · `db81654c` Fan
patterns · `81f9661c` Improve contour algorithm · `913570e2` Nested relay ·
`dd272122` Fix two minor bugs · `9f24ec4c` Fix tracing regression · `1ce877ab`
Improve carving logic · `00138d8a` Health check · `8fadcf83` Core HMR failure
handling · `b5947d44` Generic CP exporting · `6ed6afa2` Fix invalid junction
check in raw trace · `851828f6` Split shared leaves by quadrants · `1b177906`
Render check tool, river ridge matching · `d82591fd` Keep inner paths uncarved ·
`be38a3c0` Bridged joints · `1199dc8d` Join universal GPS halves · `3e9b6c4e`
Fix fan joins · `f85ad57a` Fix crashes found by random group moves · `88dd9d88`
Prune device combinations · `32eee0e3` Core timing in error reports (json part
is telemetry only) · `83b44257` RAVL tree rotations · `7836ea4c` Consistency
checks, four incremental update bugs · `9abae6de` River regularization ·
`fec9e653` Unsolved stretch reporting.

Fan patterns, nested relay, generic CP export and river regularization are
also product decisions.

## Affected Areas

Paths are under `crates/oristudio-bp/src/`.

- `io/migrations.rs`, `model.rs` — format 0.8 and the integrality check. The
  rc1 migration must keep emitting the partition strategy for the 0.8 step.
- `layout.rs`, `layout/joiner.rs`, `layout/generators.rs` — strategy per
  overlap, crossing-junction rejection, universal GPS scale.
- `sweep/` — union robustness.
- `tools/bp-studio-oracle` — 0.7 → 0.8 migration and 0.8 round-trip fixtures.
- `third_party/box-pleating-studio` is still v0.7.15 (`507981157194`).
  Re-vendoring is a separate, deliberate step that runs the oracle.

## Checklist

- [x] List watch-path commits (47) and confirm the format version (`0.8`)
- [x] Read the eight commits added since the December check
- [x] Record candidates in `upstream-sync.json`; pointer not advanced
- [ ] Triage the 37 remaining `src/core/` commits and the core half of `eae23366`
- [ ] Decide on the new features, the optimizer, and the watch paths
- [ ] Re-vendor and run the BP oracle
- [ ] Port `eae23366` (format 0.8)
- [ ] Port `5bbab74d` (union tolerances)
- [ ] Port `5d489967` + `f2519aa9` (crossing junctions)
- [ ] Port `1f27490e` (integrality check)
- [ ] Port `2045692e` (universal GPS scale)
- [ ] Advance `last_checked_commit` once triage is complete
