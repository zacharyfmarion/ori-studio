# External Corpus Testing

Real-user TreeMaker documents are intentionally not committed here unless their
authors explicitly permit redistribution. Keep large/private corpora outside the
repository and point the harness at those paths.

Useful commands:

```sh
cargo run -p treemaker-cli -- corpus /path/to/private/corpus --format json
cargo run -p treemaker-cli -- corpus /path/to/private/corpus --oracle tools/oracle/build/treemaker-oracle
TREEMAKER_CORPUS_DIR=/path/to/private/corpus TREEMAKER_CPP_ORACLE=tools/oracle/build/treemaker-oracle cargo test -p oracle-tests --test corpus -- --nocapture
```

The corpus command recursively scans `.tmd`, `.tmd4`, and `.tmd5` files,
deduplicates them by SHA-256, parses with the Rust engine, round-trips through
canonical v5 output, and optionally compares C++ oracle summaries.

## Oriedita Folded-Document Corpus Testing

The Oriedita folded-document harness scans `.cp`, `.fold`, `.ori`, and `.orh`
files. It always runs the checked-in public micro-corpus under
`tests/fixtures/oriedita`, and it can also scan a private corpus path.

Useful commands:

```sh
cargo test -p oristudio-cp --test oriedita_folded_document_corpus -- --nocapture
ORIEDITA_FOLDED_CORPUS_DIR=/path/to/private/oriedita-corpus \
  cargo test -p oristudio-cp --test oriedita_folded_document_corpus -- --nocapture
ORIEDITA_NATIVE_IO_ORACLE=tools/oriedita-oracle/build/oriedita-native-io-oracle \
  ORIEDITA_IO_ORACLE=tools/oriedita-oracle/build/oriedita-geometry-oracle \
  cargo test -p oristudio-cp --test oriedita_folded_document_corpus -- --nocapture
```

The harness validates the supported folded-document surface:

- `.fold` files parse and reserialize without dropping `file_frames`,
  `foldedForm` frames, `faceOrders`, frame parent/inherit metadata, or unknown
  extension fields represented by the preserving FOLD model.
- `.ori` files parse with Oriedita's open-anyway version behavior, reserialize
  as the supported save version, and preserve unknown Oriedita metadata such as
  folded model preference objects.
- `.orh` files parse, reserialize, and preserve Oriedita's legacy
  `<oriagarizu>` folded-view front/back/line color metadata.
- When the relevant oracle env vars are set, `.ori` and `.orh` imports are
  checked against Oriedita summaries. FOLD files with embedded `file_frames` are
  counted as oracle-unsupported because the pinned Oriedita `fold` dependency
  rejects `file_frames`; Rust preservation remains covered by the round-trip
  check.

The harness intentionally does not claim solved folded-geometry persistence for
`.ori` or `.orh`, because the Oriedita save formats preserve folded model
preferences, not the full solved folded figure list. Generated solved snapshots
are covered by the `.osf` project tests and Oriedita folded render oracle tests.

Last public micro-corpus run on June 30, 2026 with native and legacy Oriedita
IO oracles enabled:

```text
Oriedita folded-document corpus: scanned=4 imported=4 exported=4 roundtripped=4 failures=0
  cp: scanned=1 imported=1 exported=1 roundtripped=1 failed=0
  fold: scanned=1 imported=1 exported=1 roundtripped=1 failed=0
  ori: scanned=1 imported=1 exported=1 roundtripped=1 failed=0
  orh: scanned=1 imported=1 exported=1 roundtripped=1 failed=0
  fold_frames total=2 foldedForm=1 files_with_frames=1 max_depth=2 extra_keys=1 oriedita_extension_keys=1 frame_parent=1 frame_inherit=1 faceOrders=1
  ori_metadata keys=1 camera=0 canvas=0 foldedFigure=1 application=0 unknown=0 preserved_only=0 nested_model_keys=5 missing_versions_opened=0 unknown_versions_opened=0
  orh folded_color_files=1 folded_color_sections=3
  oracle checked=2 mismatches=0 unavailable=0 unsupported=1
```

Last external `origami-designer` corpus run on July 6, 2026 with native and
legacy Oriedita IO oracles enabled:

```text
Oriedita folded-document corpus: scanned=30 imported=30 exported=30 roundtripped=30 failures=0
  cp: scanned=4 imported=4 exported=4 roundtripped=4 failed=0
  fold: scanned=14 imported=14 exported=14 roundtripped=14 failed=0
  ori: scanned=11 imported=11 exported=11 roundtripped=11 failed=0
  orh: scanned=1 imported=1 exported=1 roundtripped=1 failed=0
  fold_frames total=15 foldedForm=1 files_with_frames=1 max_depth=2 extra_keys=18 oriedita_extension_keys=8 frame_parent=1 frame_inherit=1 faceOrders=2
  ori_metadata keys=41 camera=10 canvas=10 foldedFigure=11 application=10 unknown=0 preserved_only=30 nested_model_keys=345 missing_versions_opened=0 unknown_versions_opened=0
  orh folded_color_files=1 folded_color_sections=3
  oracle checked=25 mismatches=0 unavailable=0 unsupported=1
```

## Flat-Folder Corpus Testing

The Flat-Folder port uses Jason Ku's JavaScript implementation vendored at
`third_party/flat-folder` as the oracle. The wrapper lives at
`tools/flat-folder-oracle/oracle.mjs`.

Useful commands:

```sh
cargo run -p treemaker-cli -- flatfold tests/fixtures/flat-folder/kabuto.fold --limit 10 --format json
FLATFOLDER_ORACLE=tools/flat-folder-oracle/oracle.mjs cargo test -p oracle-tests --test flat_folder_oracle
FLATFOLDER_CORPUS_DIR=/Users/zacharymarion/Documents/datasets/create-pattern-detector/synthetic/cp_training_mix_v1/folds \
  FLATFOLDER_ORACLE=tools/flat-folder-oracle/oracle.mjs \
  cargo test -p oracle-tests --test flat_folder_corpus -- --nocapture
```

If `FLATFOLDER_CORPUS_DIR` is unset, the corpus test uses the local
`cp_training_mix_v1/folds` path above when it exists. The scanner follows
symlinks, keeps the symlink path as the case ID, and deduplicates by target
content SHA-256.

`FLATFOLDER_SOLVE_LIMIT` accepts `all`, `1`, `10`, `100`, or `1000`; the default
is `10`. `FLATFOLDER_CORPUS_MAX_CASES` can cap a local diagnostic run while
still scanning and reporting total corpus size. Full uncapped corpus validation
is intentionally opt-in and can take a long time because every unique case is
also solved by the JavaScript oracle.

The corpus harness fails on Rust/JavaScript status mismatches, constraint count
mismatches, component-size or solution-count mismatches, and first-solution
`faceOrders` hash mismatches.

## Fold Stacking-Cap Corpus Testing

Fold refuses a state whose faces overlap one another in more than
`oristudio_layer_order::MAX_STACKED_TRIPLES` triples, since working out its
layer order grows with the triples. The fixtures' models are
weighed against the cap on every run; an external corpus laid out as
`<case>/truth.fold` (the cpoogle cases of the CP-detect corpus below) is
weighed, imported and landed when it is under the cap, a row per case:

```sh
cargo test -p oristudio-fold-wasm --test stacking_corpus
FOLD_STACKING_CORPUS_DIR=/path/to/real_benchmark/cpoogle \
  cargo test -p oristudio-fold-wasm --release --test stacking_corpus -- --nocapture
```

Last cpoogle run on October 19, 2026, before the cap, natively on an Apple
Silicon Mac: 471 of 484 cases import; median 54,000 triples, 25 over 4
million (stacks 130–600 layers deep). Under the cap, landing an import — the
work every replay of its step repeats — took at most 3.0 s, and opening one at
most 18.7 s (rat-skeleton, whose search lists many components' orders); over
it, landing took 2.9–21.6 s and opening up to 67 s, and four cases at 51–80
million triples were not tried.

Rerun on October 19, 2026 after the solver's rework
(`implementation-plans/fold-solver-performance.md`), natively and through the
built bridge in Node with the cap lifted: everything up to 11.3 million
triples lands in at most 2.7 s in Node and 2.1 s natively, the first cases
over that (12.6 and 12.8 million) in 3.3–3.8 s in Node, so the cap is now 12
million and admits 463 of the 471. Landing in Node runs the step as every
replay of its `cp-jump` does (`import_pick`).

## Layer Order Census

Census 1 of the Layer order dialog (`implementation-plans/layer-order-dialog.md`,
row E4, Phase gate 1): what the dialog's solver source,
`oristudio_fold::steer::LayerSource::from_oriedita`, makes of every design
Oriedita folds flat. Per design it checks the source's letters against
Oriedita's initial hierarchy, records the source's refusal code, folds up to
four witness orders back through `fold_with_order` and reads them off the new
handle, rebuilds each from the plan's saved record on a fresh source, and
measures the record's bytes, the pairs only the solver sees as overlapping,
and native timings. The fixtures (kabuto, `solution_sample_1`, Oriedita's
`colorconstrainttest` and `solution_sample_1_black_valley`) run in the
workspace test step; iguana-c0 and an external corpus laid out as
`<case>/truth.fold` run locally, in release:

```sh
cargo test -p oracle-tests --test layer_order_witness
LAYER_ORDER_CENSUS_DIR=/path/to/real_benchmark/cpoogle \
  cargo test -p oracle-tests --release --test layer_order_witness -- --nocapture
```

It writes a per-design CSV and a summary to `artifacts/layer-order-census/`
(`LAYER_ORDER_CENSUS_OUT` moves them); `LAYER_ORDER_CENSUS_JOBS=n` runs `n`
designs at once and `LAYER_ORDER_CENSUS_ONLY=a,b` keeps matching cases.

Last run on October 23, 2026, natively on an Apple Silicon Mac, one design at
a time (616 s): all 484 cpoogle cases fold flat in Oriedita, and with the
fixtures and iguana-c0 that is 489 designs. Phase gate 1 passes on every
measure:

| Measure | Threshold | Measured |
| --- | --- | --- |
| Letter seeds equal Oriedita's initial hierarchy | every admitted design | 480 of 480 |
| Source refusals | ≤ 5% of designs | 9 of 489 (1.8%): 8 `source_stacked_too_deep`, 1 `source_too_many_faces` (4,722 faces) |
| `fold_with_order` reproduces a witness | ≥ 99%; every fixture | 1,467 of 1,467 |
| Reopen rebuild equals the witness | every witness | 1,467 of 1,467 |
| Record bytes, p50 / p95 / max | every record under 1 MB | corpus 3.8 KB / 46 KB / 249 KB; iguana-c0 863 KB |
| Fold-only pairs | reported | none on any design |

No design was refused as non-convex, ambiguous or for a tolerance failure.
Over the 475 corpus designs with a session, overlapping pairs are 3,540 /
63,610 / 163,352 and free pairs 96 / 2,432 / 16,352 (p50 / p95 / max), as
Fold's import measured them; the full order in the record's shape is 48 KB /
823 KB / 2.3 MB. The source plus the session's open took 17 / 657 / 2,751 ms
and a single-flip check at most 55 ms on the corpus; on iguana-c0 the open
took 1.0 s, checks a median of 0.6 s, and one of five ran out at its 30 s
deadline.

### The constraint session

`crates/oracle-tests/tests/layer_order_session.rs` (row E5) runs the dialog's
`ConstraintSession` over the same designs, read from the same
`LAYER_ORDER_CENSUS_DIR` (`LAYER_ORDER_SESSION_OUT` moves its report from
`artifacts/layer-order-session/`). Per design it opens the session on the
order Edit shows (`open_showing` with the figure's paper-scene relations),
which must be held and stack every spot as Edit's scene does whenever the
solver's problem accepts that order; builds up to three constraints on open
pairs, each the other way from the order on screen; and holds each preview to
changing nothing, a preview with no nodes to answering alike or timing out,
and Add (`commit_preview`, given no nodes) to landing on the previewed order;
then removal to keeping the order on screen, and a save, encode, read and
restore on a fresh source, and again on that session (`restore_record`), to
giving back the same constraints, order and open pairs with nothing carried:

```sh
cargo test -p oracle-tests --test layer_order_session
LAYER_ORDER_CENSUS_DIR=/path/to/real_benchmark/cpoogle \
  cargo test -p oracle-tests --release --test layer_order_session -- --nocapture
```

Last run on October 24, 2026, natively on an Apple Silicon Mac, one design at
a time (296 s): 480 of 489 designs admitted (the nine census 1 refuses), and
all 480 pass every gate, 376 of them with constraints (the other 104 have no
open pair).

- **The order Edit shows.** Opened on the solver's first order, 175 designs
  show another top face than Edit on some spot (2,785 spots in all). Opened on
  Edit's own order, 465 hold it and match Edit's scene on every spot. On the
  other 15, Edit's order breaks Flat-Folder's taco-tortilla rule as the
  solver's view states it (63 constraints; the first such crease runs 1–6% of
  the sheet into the face Oriedita stacks between its two sides, far past the
  1e-6 tolerance), so the session shows the closest order that fits and says
  so (`OpenedOn::Closest`): 163 spots off Edit's top face there, against 320
  on the first order.
- 1,033 previews: 999 fit, 34 could not (an offered object can have no
  fitting order); with no nodes, 559 timed out and the other 474 needed no
  search and answered alike.
- Corpus p50 / p95 / max: open 7.6 / 390 / 1,747 ms, `open_showing` (open
  included) 10 / 484 / 1,999 ms, preview 0.2 / 8.3 / 41 ms, Add by
  `commit_preview` 0.0 / 0.0 / 2.9 ms, restore 8.6 / 427 / 1,779 ms, record
  3.8 / 46 / 249 KB. iguana-c0: `open_showing` 1.5 s, previews 0.48 s,
  restore 2.0 s, record 863 KB.

### Solutions and explanations

`crates/oracle-tests/tests/layer_order_solutions.rs` (row E6) runs the
dialog's solution count, stepper and `explain` over the same designs, read
from the same `LAYER_ORDER_CENSUS_DIR` (`LAYER_ORDER_SOLUTIONS_OUT` moves its
report from `artifacts/layer-order-solutions/`). Per design it counts the
solutions with no constraints in one call within `LAYER_ORDER_COUNT_MS`
(10 s by default) and, when that took under 2 s, again in slices of 1,000
nodes, which must end equal and never be above the end on the way; steps
forward and back by picture and with X-ray; commits three constraints as the
session census does and counts again; and explains up to three candidates
that can't fit, each set checked on a second session (it can't fit, and
fits without any one member):

```sh
cargo test -p oracle-tests --test layer_order_solutions
LAYER_ORDER_CENSUS_DIR=/path/to/real_benchmark/cpoogle \
  cargo test -p oracle-tests --release --test layer_order_solutions -- --nocapture
```

Last run on October 24, 2026, natively on an Apple Silicon Mac shared with
other work, four designs at a time: 479 of 488 designs admitted (the nine
census 1 refuses), all 479 pass every gate.

- **"N solutions".** Of the 475 corpus designs, the pictures are exact from
  both sides on 473 within 10 s; the other two read "at least" (2,016 and
  135 from the front). The layer-order count is exact on 465: 8 more stopped
  at the deadline and 2 at a cap (one past 2⁶⁴), each "at least". With three
  constraints, 469 are exact. iguana-c0's one open component of 65,851 pairs
  gives one picture and no more in 10 s ("at least 1"); with three
  constraints its count is exact (1 picture, 5,120 orders) in 10 s.
- Count with no constraints p50 / p95 / max: 0.6 / 285 / 10,024 ms (14 over
  1 s); with constraints 0.2 / 52 / 10,025 ms. Pictures from the front, of
  the exact counts: 1 / 16 / 320. Components 2 / 11 / 58; 4 look groups of
  more than one component in the corpus.
- 464 designs counted again in slices: every one equal.
- Steps 0.0 / 2.4 / 2,531 ms (the slowest spend half their 5 s on the count
  that did not finish).
- 1,422 candidates explained, all minimal and checked; 6 smaller than the
  check's set; 0.0 / 0.2 / 49 ms (iguana-c0 0.40 s).

### Census 2, in wasm

`scripts/layer-order-census.mjs` (row E8, phase gate 2) makes the dialog's
calls through the built Fold bridge in Node, as its worker will, on the same
designs: per design, the CP bridge folds the sheet as Edit does, and a fresh
Fold-wasm instance (the dialog's worker) opens on Edit's order
(`layer_open_showing`), counts the solutions in the dialog's slices
(`{ maxNodes: 1000, deadlineMs: 30 }`, up to 30 s of slicing), previews eight
single flips of open pairs, steps by picture and with X-ray, builds three
constraints as the session census does (each added by its preview's token),
explains up to three candidates that can't fit, counts again and saves. A
second fresh instance (the host engine) restores the record, and a third
(Fold's own worker) imports the file through Import CP. Each instance runs in
a worker thread of its own, so its wasm memory is its own peak. It is local
only, never in CI; it needs Node 22 and both bridges built:

```sh
npm --workspace @treemaker/web run build:oristudio-fold-wasm
npm --workspace @treemaker/web run build:oristudio-cp-wasm
node scripts/layer-order-census.mjs --corpus /path/to/real_benchmark/cpoogle
```

Without `--corpus` (or `LAYER_ORDER_CENSUS_DIR`) it runs the fixtures and
iguana-c0 only. `--only a,b` keeps matching cases and `--jobs n` runs n at
once (timings are cleanest at 1); the caps (`--orders-per-component`,
`--combinations-per-group`, `--stored-bits`), the slice (`--slice-nodes`,
`--slice-ms`), `--count-ms` and `--previews` can be changed to try other
budgets, and `--no-fold-import` skips the third instance. It writes
`designs.csv`, `rows.json` and `summary.md` to
`artifacts/layer-order-census/wasm/` (`--out` moves them).

Last run on October 24, 2026, on an Apple Silicon Mac shared with other work,
one design at a time (985 s): 480 of 489 designs admitted (the nine census 1
refuses), all 480 through every call, every restore applied and back on the
dialog's order, every Add adopted. Corpus p50 / p95 / max (475 designs):

| | wasm | native, for comparison |
| --- | --- | --- |
| open on Edit's order (source built), ms | 24 / 818 / 2,317 | 17 / 657 / 2,751 (census 1) |
| preview, ms (3,966) | 0.31 / 10 / 57 | 0.2 / 8.3 / 41 |
| Add by token, ms | 0.04 / 0.10 / 0.81 | 0.0 / 0.0 / 2.9 |
| explain, ms (1,422) | 0.04 / 0.25 / 66 | 0.0 / 0.2 / 49 |
| restore, ms | 24 / 825 / 2,283 | 8.6 / 427 / 1,779 |
| the count, whole, ms | 0.9 / 409 / 30,027 (5 unfinished) | 0.6 / 285 / 10,024, in one call |
| the count's longest call, ms | 0.6 / 31 / 59 | – |
| wasm memory, dialog / host engine / Fold's Import CP, MiB | 3.6 / 46 / 118; 3.5 / 43 / 116; 4.2 / 56 / 155 | – |
| the three at once, MiB | 11 / 147 / 388 | – |

iguana-c0: open 2.3 s, previews 0.66 s at the median with one of eleven past
its 30 s deadline, Add 0.2 ms, explain up to 0.57 s, restore 2.8 s; the count
reads "at least 1" after 30 s, its slices up to 454 ms; memory 91 MiB
(dialog), 92 (host engine) and 168 (Fold's Import CP). Of the corpus's 34,397
pickable subjects, one offers 8 open objects at the median, 46 at p95 and 306
at most. These set `apps/web/src/layer-order/layerOrderBudgets.ts` (the label
cap, the size past which the count is not started, the slice) and the count's
stored-orders cap.

## FOLD Frame-Shape Corpus Testing

`file_frames` makes a FOLD document a tree of frames, and the importer has to
pick the one carrying the crease pattern. The checked-in shapes live in
`tests/fixtures/fold-frames` (see its README) and always run:

```sh
cargo test -p oristudio-cp --test fold_frame_corpus
```

To measure the importer against a larger third-party corpus — which is *not*
committed, for the usual reason plus a licence one, both noted in that README —
point the opt-in scan at a local checkout:

```sh
FOLD_FRAME_CORPUS_DIR=/path/to/fold/files \
  cargo test -p oristudio-cp --test fold_frame_corpus -- --nocapture
```

The scan reports per-file import results and a total rather than asserting: a
real corpus deliberately contains invalid documents (abstract graphs, edge-less
frames), so a nonzero failure count is information rather than a regression. The
committed fixtures are the gate.

## Non-Flat Corpus Testing (3D fold angles)

Crease patterns whose creases carry non-180° fold angles are what the computed
3D folded state reads, and there is almost none of it in the wild — every
`.fold` in the largest public collection carries only `0` and `±180`. The
material that does exist is a mix of the repo owner's own Ori Studio designs and
third-party patterns, so it lives outside git for the usual reason plus a
licence one.

The **committed** subset — the owner's own designs, nine files — is
`tests/fixtures/fold-angle-3d/` (see its README for the rule on what may go
there, and the recorded verdict of each). It always runs and it is the gate:

```sh
cargo test -p oristudio-cp --test verify_fold_fixtures
```

The **external** corpus adds breadth plus the one asset that cannot be committed
at all — the Mooser's Train 0%/100% pair, the only ground-truth folded state
within reach:

```sh
ORISTUDIO_NON_FLAT_CORPUS_DIR=/path/to/non-flat \
  cargo test -p oristudio-cp --test non_flat_corpus -- --nocapture
```

It scans `.fold` files and reads `.osf` projects directly (from
`workspace.documents[0].creasePattern.foldProjection`), recursively.

### Skipping is loud here, deliberately

`grep -rn ORIEDITA .github/workflows/` returns nothing, and roughly 62 Oriedita
parity tests print "skipping … is not set" and **pass** in every CI run because
of it. Green there means nothing was checked and nothing says so. This harness
is built so that cannot happen:

- The load-bearing assertions are on committed fixtures and need no environment.
  Nothing behind the variable is the only coverage of anything.
- Every skip prints a greppable `SKIPPED:` block naming the test, the variable
  and what was not checked. `corpus_coverage_is_stated` always runs and prints
  the whole roster.
- `ORISTUDIO_NON_FLAT_CORPUS_REQUIRED=1` turns every skip into a failure, which
  is the form CI or a release check can demand. A failing test's output is never
  captured, so the message is visible without `--nocapture`.
- A variable that points at a missing directory, or at one holding no `.fold` or
  `.osf`, **fails** rather than skipping. "The variable is set" and "the
  variable points at the corpus" are different claims and only the second buys
  coverage.

The scan itself reports rather than gates: much of the corpus is converted from
Origami Simulator SVGs whose fold angles are relaxation targets rather than
solved states, so closure failures there are a fact about the input. The
landmark test is what proves the harness is reading the corpus at all.

### Reproducing the 3D measurements

The census, the placement loop gap and the parallel-plane separation spectrum —
the three numbers the 3D-fold plan's decisions rest on — come out of one command:

```sh
cargo run -p oristudio-cp --release --example fold3d_census -- \
    tests/fixtures/fold-angle-3d
ORISTUDIO_NON_FLAT_CORPUS_DIR=/path/to/non-flat \
  cargo run -p oristudio-cp --release --example fold3d_census -- --corpus
```

Add `--csv` for machine-readable rows, `--flatcheck` to compare the placement
against the shipped flat folder on all-classic documents, `--sweep` for the
census under a plane-tolerance sweep, and `--selftest` for the polygon-overlap
primitive.

## CP-detect curated corpus

Real inputs to the detect dialog with truth a person established in the editor
(`curated/`), and native crease patterns rendered the way the editor exports
them and filtered to the ones that fold flat (`cpoogle/`); other designers'
patterns, so the corpus stays outside the repository. Point the harness at it
with `CP_DETECT_CURATED_CORPUS_DIR` and compare against the committed
scorecard, `cp-detect-curated-baseline.json` in this directory. Usage and the
scoring are in `scripts/cp-detect/README.md`, the case format in
`implementation-plans/cp-detect-curated-ground-truth.md` and the rendered
group in `implementation-plans/cp-detect-rendered-corpus.md`.

Last curated run on September 10, 2026 at the commit that solves a
box-pleated design by its lattice
(`crates/oristudio-cp-compiler/src/lattice.rs`, the lattice round in
`exact_solve.rs`), on top of the two rotated papers' re-curated truths
(`scripts/cp-detect/upright-curated-paper.py`), the box-pleat grid prior
for the paper border
(`crates/oristudio-cp-detect/src/candidate_generation/grid_prior.rs`), the
solve's work budget (`--budget-work`, below), the junction lever — the
junction peak floor at 0.25 with the weak-peak guards in
`crates/oristudio-cp-detect/src/candidate_generation/junction_carrier_v1.rs`
— the strict `recovered`, the paper-quad fix in the auto-rectifier
(`crates/oristudio-cp-detect/src/rectify.rs`) and the boundary-contact
re-localisation with its real-image hardening
(`crates/oristudio-cp-detect/src/candidate_generation/contact_relocalize.rs`),
with the model `scripts/cp-detect/current-model.json` named at that commit,
on an Apple Silicon Mac with CoreML, 982 s on 8 workers on a machine
carrying other load (the verdicts do not depend on it). 558 cases in two
```text
curated benchmark: 558 cases | decoder exact 356 of 539 (mean edge F1 0.970) | end to end recovered 340 | gate reproduced 451 | 982s
  curated: decoder exact 18 of 61 (mean edge F1 0.944); end to end recovered 18, accepted wrong 16, not accepted 6; gate reproduced 34, close 3, off 2, not solved 10, skipped 1, solved without a truth 11
  cpoogle: decoder exact 338 of 478 (mean edge F1 0.974); end to end recovered 322, accepted wrong 115, not accepted 39, skipped 6; gate reproduced 417, close 14, off 3, not solved 12, error 13, skipped 25
```

`recovered` is strict since September 9, 2026: accepted **and** the strict
topology metric at 2 px finds the truth's vertices, creases and assignments
in the solved answer. The vertex-correspondence verdict it replaces (every
paired vertex within 2 px, no junction unpaired) read 339 on this same run,
32 rendered cases and 3 real images of them accepted on a different crease
set or with wrong assignments; the numbers below from before that date are
in the old verdict where they say `recovered`.

Against the September 5 baseline (decoder exact 274, recovered 317): the
re-localisation of boundary contacts onto the crease's ink centreline moved 42
rendered cases (40 from near, two from off) and one real image to an exact
decode and 27 rendered cases from accepted-wrong to a strict, topology-exact
convergence, and gave back five. Four are the solver landing on another
exact configuration — wind-dragon, e-e-by-birb, nazgul-8-1 and
velociraptor, each with the same or an exact recognised topology whose
vertices moved under 1.2 px and a solve 2 px away across a sliding group,
the noise described below — and on reza-squirrel-1 a correct merge of a
doubled contact makes selection keep three auxiliary-line creases the
baseline had left out, so the solve is refused. Four real images (halibut,
markhor, volant-penguin, reza-squirrel-1) read `near` instead of `exact` at
the decoder and zebra-naoki-terao `off` instead of `near`, all with their
solved answer unchanged: their truths are the detection fixed up by eye and
carry the contact head's own positions, which the change moves by 2–3 px on
shallow creases. For contact placement this group is a regression test
against main's output, not a truth; the check that can judge it reads the
ink (`scripts/cp-detect/contact_ink_referee.py`, in
`scripts/cp-detect/README.md`), and on the real images the corrected
contacts sit 0.24 px from the crease's centreline against the head's 0.95.
The mechanism and the measurements are in
`implementation-plans/cp-detect-boundary-contact-decode.md`.

The paper-quad fix then took the nine real images whose auto-rectified
frame had one edge 3–7% out (the panel finder had ranked the true paper
first and preferred a larger box one edge wider; two more were the
full-frame shortcuts swallowing a 1.5–2.5% inset) from a decoder edge F1 of
0.01–0.24 to 0.82–1.00: common-wildebeest to an exact decode and a strict
convergence, ubu to a convergence, roadrunner to `recovered`, turkey-vulture
to `near`, the rest to ordinary detection cases. The curated group's mean
decoder edge F1 went 0.818 → 0.943 and its `recovered` 18 → 21, with no
rendered case touched; the diagnosis and the two forms of the rule the
rendered group rejected are in
`implementation-plans/cp-detect-rectify-paper-quad.md`.

The junction lever then took the decoder from 314 to 346 exact (29 near →
exact, 3 off → exact, 2 off → near, none the other way) and strict
`recovered` from 306 to 332: 29 conversions, cordyceps-ant among them,
against three losses. pegasus-naoki-terao's caption text under the paper
now yields two junction peaks and its solve ends ambiguous; squid and
tabby-cat have recognised graphs unchanged to the vertex and solves that
land elsewhere (ambiguous, and a different exact configuration 22 creases
apart) — the free-slide noise below, set off by the sub-pixel shift the
lower vote threshold gives every junction's centroid. The sweeps that chose
the guards are in `implementation-plans/cp-detect-junction-weak-peaks.md`.

The box-pleat grid prior then took the decoder from 346 to 356 exact (10
near → exact, 1 off → near, none the other way) and strict `recovered`
from 332 to 337, five conversions against no loss: after span proposal and
contact re-localisation, a graph whose proposed spans run at multiples of
45°, whose interior junctions sit on one square grid and whose contacts do
not contradict it gets a boundary contact at every empty grid position
where the ink shows a crease leaving the edge along the grid line or a
diagonal — a ridge of line evidence, not the solid ink of a dense pleat —
to a candidate vertex on that ray. On the 68 box-pleated cases' candidate
pools it completed 443 contacts, every one within 2 px of a truth contact,
and took 8 cases to an exact decode with none the other way. Four of the
new exact decodes (diamond-sword, earwig, origami-by-xiao-dai,
skeleton-shrimp) are over the solve's crease cap and stay `not_accepted`;
wizard-by-ryo7262 decodes exactly and its solve, which had accepted a
wrong answer on the near graph, now rejects its first stage — the start
carries an 8.6° Kawasaki error at a junction one cell inside the corner
that is the same in both runs, and the exact graph leaves the solver
nowhere else to go. The sweep that set the gates is in
`implementation-plans/cp-detect-box-pleat-grid-prior.md`.

The lattice then took strict `recovered` from 337 to 340 and the gate from
441 to 451, nothing the other way: a box-pleated design is drawn on a
square grid, and a solve of one converges within a fraction of a pixel of
that grid and no closer (the curated turtle 0.46 px at its worst vertex),
so the solve reads the lattice from the converged geometry, snaps every
vertex to it and judges the snapped pattern like any answer — exact by
everything but the carrier residual, or refused. Over the crease cap,
where the LM step alone outlasts any budget, the lattice's answer is tried
on the input alone, which is how three of the giants the grid prior had
brought to an exact decode (earwig on 48 cells, diamond-sword on 112,
skeleton-shrimp on 64) recover in 40–60 ms each and ten more truths pass
the gate; origami-by-xiao-dai keeps four junctions 8–11 px off its grid
and reads no lattice. Reading a lattice is a significance question, and
two full runs set its rules: strays are forgiven only over the cap, and
few (a 2% allowance snapped three hybrids whose truths sit off the lattice
read to a wrong exact configuration), and the input's geometry stands in
for the solve only where the solve cannot run (an input-stage snap under
the cap did the same to hatsune-miku). The sweep is in
`implementation-plans/cp-detect-lattice-exact-solve.md`.

The solve runs on a work budget, not a clock, since September 9, 2026:
5·10⁸ vertex²·checks by default (`--budget-work`), the 25 s the old clock
allowed at the corpus's median rate, so the same input stops at the same
place on any machine under any load. The clock had made the verdicts follow
the load — a contended run turned pseudoscorpion's 6 s solve into `failed`
where the same input solves and is recovered alone. The wall time still
follows the load (the same code ran in 568 s alone and 918 s beside a wasm
build), so run alone when the seconds matter, and read a slowdown against
`detection.inference_ms`, the same work every run. The product's own solve
has no deadline (it toasts a long solve and offers Stop), so a solve the
harness ends `ambiguous` at the budget may finish for a user.

The 13 gate errors are the solver's input builder refusing a paper it does
not support (7 non-square, 5 not a four-corner quadrilateral, 1 degenerate
edge). Seven of the rendered group's `not solved` gates are one solver
target: an already-exact pattern refused as `kawasaki_regressed_from_bar`
with its answer 0.0 px from the truth, the crocodile finding of the curated
group, now with seven reproductions.

## Diagram corpus

Real Ori Studio projects with Diagram workspaces, frozen copies kept with a
manifest in a private folder outside the repository (by default
`~/Documents/datasets/diagram-corpus`; its own README lists the files and the
bugs each one exercises). They hold other designers' work, so nothing from the
folder, the harness's results or its report goes into the repository or a PR.

`npm run diagram-corpus` runs every file twice: on the commit the branch
started from ("before", its merge-base with `origin/main`) and on the working
copy ("after", uncommitted edits included). It then writes a local page that
lists only the steps that changed, before and after side by side at one
framing with nothing drawn on top, and one line on why each is listed.

```sh
export PATH="$HOME/.nvm/versions/node/v22.14.0/bin:$PATH"   # Node 22, as CI
npm run diagram-corpus
npm run diagram-corpus -- --base <ref>          # another "before"
npm run diagram-corpus -- --case <slug>,<slug>  # some files only
npm run diagram-corpus -- --with-big            # adds the files over 400 MB
npm run diagram-corpus -- --web-pages           # adds the web pages they are exported as
```

Run it before opening a PR that changes how diagram pictures are captured,
painted, laid out or marked out of date: `apps/web/src/diagram/{capture,
pictures,pages,document,fold}`, `cp-workspace/{folded,regions,sheets}`,
`lib/paper`, `lib/nativeProjectFile.ts`, `layer-spread`, `simulator`,
`packages/{origami-simulator,layer-spread}`, and the CP, fold and layer-spread
crates. Say its one-line summary in the PR (`diagram corpus: 0 of 420 steps
changed`), never a file name, a picture or the page.

Add `--web-pages` when the change can reach a diagram exported as a web page:
`apps/web/src/diagram/{player,webPage,video}`, `fold/video`, `pose`, or any of
the above. Each side's app is built, exports every diagram from its Web page
tab, and Chromium opens each file and draws every step before it, after it and
with its layers apart (`scripts/diagram-dataset/webPages.mjs`). No clock is
involved, so the same code gives the same pixels, and the report's
`web-pages.html` lists every picture that is another, and every error that is
new. It takes about four minutes a side and most of the processor. Its line goes
in the PR too (`web pages: 36 of 38 diagrams exported, 0 of 1092 pictures
changed, 0 new problems`).

How the two sides run (`scripts/diagram-dataset/run.mjs`):

- **Before** is a detached checkout of the base commit under
  `~/Library/Caches/ori-studio-diagram-corpus/checkouts/`, reused per commit,
  with `node_modules` cloned from the working copy (copy-on-write) and the wasm
  bridges copied from it when the Rust they are built from is the same on both
  sides (built there otherwise). The working copy's harness is copied in, so
  both sides run the same checks. Its results are kept in the corpus's
  `results/` and reused while the commit, the harness and the corpus stay the
  same. A commit older than the harness cannot be a "before".
- **After** rebuilds the simulator and layer-spread packages, and any bridge
  whose Rust changed since it was built, then runs.
- The report goes to the corpus's `reports/`.

The harness is the vitest suite in `apps/web/src/diagram/dataset/`. It skips
when `ORI_DIAGRAM_DATASET_DIR` is unset, and `ORI_DIAGRAM_DATASET_REQUIRED=1`
makes that a failure. It refuses any output path inside the checkout. Each
side takes about two minutes for the 38 default files on an Apple Silicon Mac;
"before" is reused while its commit, the harness and the corpus stay the same.

What each side records, per file and per step:

- **File check.** The file opened as the app opens it (`parseNativeProjectFile`,
  then `readDiagram`): whether it opens writable, the steps that open locked
  against the manifest, steps and assets the reader drops, every scene key the
  digest of its scene and every scene in the form a read keeps, and what the
  first save writes for the diagram, which a second save must not change.
- **Repaint.** Every stored picture painted as Export picture writes it, and
  an enlarged step's window. A change here is a painter change.
- **Status.** Each link's status and Refresh kind, as the step cards and the
  Refresh all count work them out, and a digest of the paper faces, marks and
  zoom area as read.
- **Re-capture.** Each crease-pattern-linked step captured as Refresh captures
  it: crease patterns, flat folds with every spread (the Default spread's
  workers run in-process) and unspread 3D. The report compares two sides by
  picture key, paper faces and link record, then by items, so that the same
  items in a new order read as "draw order changed".
- **3D window check.** Each unspread 3D step's scene against the window's
  depth-tested draw passes, with the step's own aux lines and camera. Aux ink
  over paper the window shows bare is a problem on its own; other stray ink is
  held to the "before" side's.
- **Aux probe.** On a fresh copy, each sheet's steps refreshed, one aux line
  drawn inside a face, and each step captured again: a step whose picture
  changed must read out of date, and one whose picture did not must not.

Not yet: Fold-linked steps, spatial spreads, Simulated steps above 0% (they
need Pose) and layer-order records. They are listed as skipped, never passed.
The workers' time limits are not run either; a capture over 10 s is marked
timing-sensitive and not compared exactly.

## Repeat before and after

`scripts/repeat-before-after.mjs` prepares every range and axis of every Fold
sequence on two checkouts and compares the answers row for row
(`implementation-plans/fold-3d-repeat.md`, Validation 1): each Repeat's status,
code, refusal and whole recipe, and the Diagram's relation of each step and the
step it folds from. It walks every root-to-leaf path of a sequence's steps, so
a branch is asked about as the longest path is, and each range only once; rows
name steps by their ids. Each checkout runs its own TypeScript and its own Fold
wasm, copied aside, with no time budget. Run it on the fixtures and the
external Fold corpus, read in place:

```sh
export PATH="$HOME/.nvm/versions/node/v22.14.0/bin:$PATH"   # Node 22, as CI
node scripts/repeat-before-after.mjs --base <checkout> --after <checkout> \
  tests/fixtures <corpus>/models/completed <corpus>/models/in-progress <corpus>/models/regressions
```

Output goes to `artifacts/repeat-before-after/` (gitignored); the script's
header lists the columns and the options. Nothing from the corpus or the rows
goes into the repository or a PR beyond the counts.

## Insert across a corpus

`scripts/fold-insert-corpus.mjs` asks whether Insert's walk says, before
anything is written, exactly what a replay of the written document will say
(`implementation-plans/fold-insert-step.md`, "Corpus check (lane F)"). In each
Fold sequence it puts a precrease in after the sheet and after the steps a
third and two thirds along the path the project saved, along several lines as
the Precrease tool builds them (after a folded step, each through every layer
and on the top flap, the tool's default); lets the walk fold every step under
it again; writes the document twice — every step kept as the walk folded it
(but one the file would not keep so, which goes with the steps under it),
and as Insert anyway writes it, the first step that no longer folds deleted
with every step after it (D9) — and replays each from scratch. A step the
first replay sees otherwise than the walk predicted is a mismatch; a step
that was OK before and is Changed or Broken in the second, one that was
Changed and is Broken, or a deleted step still there, is a D9 violation; and
an insert that leaves a state held, or lets go of one it did not land, leaks:
there must be none of the three.
Beside that it counts how each step came out and by which comparison,
Repeat's relative test run in shadow against the walk's absolute one, what
became of each Repeat (recorded, rebuilt, refused), the walk's time per step
by face count, and how the session would end each insert and how many steps
Insert anyway would delete, by the kind of step put in. Run it on the
fixtures and the external Fold corpus, read in place:

```sh
export PATH="$HOME/.nvm/versions/node/v22.14.0/bin:$PATH"   # Node 22, as CI
node scripts/fold-insert-corpus.mjs tests/fixtures/fold-regressions tests/fixtures/fold-examples
node scripts/fold-insert-corpus.mjs \
  <corpus>/models/completed <corpus>/models/in-progress <corpus>/models/regressions
```

`--sample k` reads every k-th file, `--only` the files whose name holds a
substring, and `--jobs` sets how many run at once (the CPU count less two).
Output goes to `artifacts/fold-insert-corpus/` (gitignored): the rows, which
name steps by their ids, and the summary, which stdout prints too. The
script's header lists the columns and the options. The summary and the
progress are counts only, and only counts go into a PR: never a file name, a
step or a row.

## Motion across a corpus

`scripts/fold-motion-corpus.mjs` asks the engine how the paper of every step of
every Fold sequence moves, as the Export video window does
(`implementation-plans/fold-video-export.md`), and counts by kind of step how
many move, why the rest jump to where they land, and how long an answer takes.
Run it on the fixtures and the external Fold corpus, read in place:

```sh
export PATH="$HOME/.nvm/versions/node/v22.14.0/bin:$PATH"   # Node 22, as CI
node scripts/fold-motion-corpus.mjs tests/fixtures/fold-regressions tests/fixtures/fold-examples
node scripts/fold-motion-corpus.mjs \
  <corpus>/models/completed <corpus>/models/in-progress <corpus>/models/regressions
```

It keeps no goldens. After a change to how paper moves, run it on both builds:
`--before` takes the first run's rows, counts the steps whose answer changed, and
lists them in `changes.jsonl`. Output goes to `artifacts/fold-motion-corpus/`
(gitignored); the script's header lists the columns and the other options. Only
the summary, which is counts, goes into a PR.

## Recognised folds across a corpus

`scripts/recognise-corpus.mjs` asks the engine which folds lead to each step of a
diagram that is drawn from a crease pattern, told from the step before it, as the
Diagram's Export video window does
(`implementation-plans/recognise-folds-between-patterns.md`). It counts what was
done to the paper and by which folds, how many of those move it, why the rest
jump to where they land, how often the model comes to be turned with nothing in
the diagram that says so, and how long an answer takes. Run it on the app's own
example and the diagrams of the external corpus, read in place:

```sh
export PATH="$HOME/.nvm/versions/node/v22.14.0/bin:$PATH"   # Node 22, as CI
node scripts/recognise-corpus.mjs apps/web/public/examples
node scripts/recognise-corpus.mjs <corpus>/diagrams
```

It keeps no goldens. After a change to the recogniser, run it on both builds:
`--before` takes the first run's rows, counts the steps whose answer changed, and
lists them in `changes.jsonl`. Output goes to `artifacts/recognise-corpus/`
(gitignored); the script's header lists the columns and the other options. Only
the summary, which is counts, goes into a PR.
