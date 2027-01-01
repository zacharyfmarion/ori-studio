# Box Pleating Studio sync — 2026-12-01

## Goal

Record the drift found in `bp-studio/box-pleating-studio` (`main` at
`d9b880a07275`, `v1934: v0.8.7`) since the last check (`5029782af057`,
`v0.7.17`), flag the one confirmed highest-priority break — the new `.bps`
format version `0.8` — and hand the rest of the backlog to a human for
triage. Nothing is ported here.

## Approach

Cloned upstream and listed `5029782a..main` restricted to `src/core/`,
`src/shared/json/`, `src/client/patches/migrations/`: **39 commits**
(90 commits in all), spanning the whole `v0.8.0`–`v0.8.7` release line.
`src/core/` alone is 151 files, +10,304/−2,983.

That is over the drift skill's 25-commit stop threshold, so this run does
**not** classify every commit and does **not** advance `last_checked_commit`
(advancing it would bury 38 untriaged commits). It does read the
highest-risk change class for this upstream in full: every diff under
`src/shared/json/` and `src/client/patches/`.

### Confirmed PORT — highest priority: `.bps` format 0.8

`eae23366` *Foundations for 4-flap fan patterns* (2026-10-02, first released
in `v0.8.0`, 2026-10-10):

- `src/client/patches/index.ts` registers
  `Migration.$add(StrategyMigration, "0.8")` — the first new format version
  since `0.7` (2024-12-31). `Migration.$getCurrentVersion()` is now `"0.8"`.
- New `src/client/patches/migrations/strategyMigration.ts`: for every stretch
  (`design.layout.stretches`, each `stretch.configuration` and every
  `stretch.repo.configurations[]`) **and** every stretch memento in
  `history.steps[].construct/destruct` (tag starting with `s`), it moves
  `partition.strategy` onto the overlaps and deletes it:
  - single-overlap partition: `overlaps[0].gadget = strategy` (if set);
  - multi-overlap partition: every *joined* overlap (`c[0]` or `c[2]` is
    `CornerType.coincide`) gets `join = strategy ?? "SIMPLE"`.
- `src/shared/json/enum.ts`: `Strategy` split into
  `GadgetStrategy { HALFINTEGRAL, UNIVERSAL }` and
  `JoinStrategy { SIMPLE (new), PERFECT, BASE_JOIN, STANDARD_JOIN }`.
- `src/shared/json/layout.ts`: `JOverlap` gains `gadget?: GadgetStrategy` and
  `join?: JoinStrategy` (present iff the overlap is joined).
- `src/shared/json/pattern.ts`: `JPartition.strategy` removed.
- `src/client/patches/migrations/rc1Migration.ts`: now emits a local
  `LegacyPartition` (still carries `strategy`), so the chain feeds 0.8.

Effect on Ori Studio: `crates/oristudio-bp/src/io/migrations.rs:5` knows
versions up to `"0.7"` and `CURRENT_VERSION` is `"0.7"`
(`crates/oristudio-bp/src/model.rs:3`). Every `.bps` saved by BP Studio
v0.8.0+ (since 2026-10-10) is rejected with
`BpError::IncompatibleProject("Unrecognized version")`. Files we save at
`0.7` still open upstream (it migrates them forward). Porting is more than a
migration step: our kernel reads the strategy per partition
(`crates/oristudio-bp/src/layout.rs`, `layout/joiner.rs`,
`layout/generators.rs`), and 0.8 lets each join in a partition carry its
own strategy, plus an explicit `SIMPLE`.

### Other format-path commits (read in full)

| SHA | Bucket | Reasoning |
| --- | --- | --- |
| `308279b5` Improve linting | `SKIP-REFACTOR` (for json/patches) | Line-wrapping and comment reflow in `hardLimitCheck.ts`, `migration.ts`, `rc0Migration.ts`, `index.ts`, `history.ts`, `layout.ts`, `pattern.ts`. Touches 121 files overall, so its `src/core/` part still needs a read for hidden semantic edits. |
| `32eee0e3` Add Core timing and device info to error reports | `SKIP-UI` (for json) | `project.ts` adds `JProjectLike` alias and `CoreError.device/timeout/recentCalls` (error-report telemetry, not the saved `JProject` shape). Its `src/core/` part is untriaged. |

### Untriaged backlog (`src/core/`, needs a human)

Oldest first: `00e067f2` CSP solver · `a82d5bbf` Carving rough contour ·
`8a2b7af0` Improve carving logic · `9cacc528` merge into release0800 ·
`f577a96e` Migrate to Rstest · `b8bd6869` Update documentations ·
`e321ae60` Fix start/end resolution in raw trace contours · `c3a311de` Use
stricter carving rule · `f1a24709`, `f84b3eab`, `81f9661c` Improve contour
algorithm · `599c9af1` debugAssert utilities · `c9cca038` Remove restriction
about T in standardJoinLogic · `506e80c8` Clarify triangleTransform ·
`db81654c` Implementing fan patterns (+2177/−1781) · `913570e2` Implementing
nested relay · `dd272122` Fix two minor bugs · `9f24ec4c` Fix tracing
regression · `1ce877ab` Improve carving logic · `00138d8a` Add health check
feature · `8fadcf83` Core HMR failure handling · `b5947d44` Generic CP
exporting (+1426) · `6ed6afa2` Fix invalid junction check in raw trace ·
`851828f6` Split shared leaves by quadrants and fix virtual start tracing ·
`1b177906` Render check tool and fix river ridge matching · `d82591fd` Keep
inner paths uncarved for covered invasions · `be38a3c0` Bridged joints with
nested overlaps of a common side · `1199dc8d` Join universal GPS halves and
fix contour tracing in three-flap layouts · `3e9b6c4e` Fix fan joins of
overlaps nested with a common side · `f85ad57a` Fix crashes found by random
group moves · `5bbab74d` GeneralUnion robust against very short edges ·
`88dd9d88` Prune device combinations exceeding junction spans ·
`83b44257` Fix unnecessary rotations in RAVL tree insertion · `7836ea4c`
From-scratch consistency checks and four incremental update bugs ·
`9abae6de` River regularization (+1016) · `fec9e653` Improve unsolved
stretch reporting.

Calibration says ~1 portable change per release; this is eight releases
with new pattern families (fan patterns, nested relay, bridged joints) and
a rewritten contour/carving pipeline, so expect many PORT commits. New
features (fan patterns, nested relay, generic CP export, river
regularization, health check) are product decisions as well as parity
gaps.

## Affected Areas

- `crates/oristudio-bp/src/io/migrations.rs` — add `"0.8"` to `VERSIONS`, a
  `strategy_migration` covering stretches, repo configurations and history
  mementos; rc1 migration must keep emitting partition `strategy` for it.
- `crates/oristudio-bp/src/model.rs` — `CURRENT_VERSION`, overlap
  `gadget`/`join` fields, drop partition `strategy`.
- `crates/oristudio-bp/src/layout.rs`, `layout/joiner.rs`,
  `layout/generators.rs` — read strategy per overlap / per join.
- `tests` + `tools/bp-studio-oracle` — round-trip a v0.8 `.bps` and a
  0.7 → 0.8 migration fixture against the oracle.
- `crates/oristudio-bp/src/` broadly (layout, trace, contours) for the
  untriaged core backlog.
- Re-vendoring `third_party/box-pleating-studio` (still `507981157194`,
  v0.7.15) is a separate deliberate step with the oracle.

## Checklist

- [x] Cloned upstream, listed 39 watch-path commits (`5029782a..d9b880a0`)
- [x] Read every `src/shared/json/` and `src/client/patches/` diff; confirmed format moved to `0.8` (`eae23366`)
- [x] Recorded the 0.8 migration in `open_port_candidates`; pointer **not** advanced (backlog over threshold)
- [ ] Human: triage the 37 remaining `src/core/` commits into buckets
- [ ] Decide on new features (fan patterns, nested relay, generic CP export, river regularization)
- [ ] Re-vendor upstream and run the BP oracle
- [ ] Port `.bps` format 0.8 (`eae23366` StrategyMigration + `JOverlap.gadget/join`)
- [ ] Advance `last_checked_commit` once triage is complete
