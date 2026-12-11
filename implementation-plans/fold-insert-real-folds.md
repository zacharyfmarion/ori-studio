# Fold Insert: real folds that leave later steps alone

## Goal

Zach, 2026-12-11: "The next thing I would like to work on, and this will
probably land as a subsequent PR, is allowing for actual fold operations if
they don't affect future steps, not just precreasing. So like, you know, for
example, if only one half of the model has like a rabbit ear, and then I go
back and I add a little mountain fold on the other side of the paper that
doesn't interact with that rabbit ear at all, then ideally I should be able to
insert that step."

A real fold (valley, mountain, rabbit ear, reverse fold, …) put in part way
goes in with no question when every later step folds as it did. When a later
step is affected, the app says which step and why, truthfully.

- The worst failure is a step judged "folds as it did" that doesn't.
- The failure this work removes is a step judged "differs" or "broken" that
  really folds as it did.

This builds on [Fold Insert](fold-insert-step.md) and its D8 (lane K,
`claude/fold-insert-replace`, in flight). Under D8 any one step can be tried
part way:

- a clean refold writes the insert;
- a later step that folds differently opens the review (Cancel | Insert
  anyway);
- a later step that no longer folds, or a fold the walk refuses, opens
  "Insertion failed" (Cancel | Replace, and Insert anyway where the refold
  ran).

D8 makes the attempt possible. This plan makes real folds succeed where they
should, and makes the verdicts true.

## What happens today

Line numbers are at 1e9940145; lane K moves a few. Paths are under
`apps/web/src/` unless they start with `apps/`, `crates/`, `docs/`,
`implementation-plans/`, `scripts/` or `tests/`. Tags:

- **[code]**: read at the line cited;
- **[measured]**: a run measured it;
- **[inferred]**: follows from the code, but nothing ran it;
- **[unmeasured]**: nothing ran it.

What the code does with a real fold X:

- **The gate.** At 1e9940145, `canInsertFoldOp` takes a precrease or a Repeat
  of precreases (`fold/document/foldSequenceEdits.ts:180-188`). Lane K widens
  it to any one step (305042b9f). [code]
- **X is not placed.** Everything after the gate is written for any op (D2).
  The walk compares X with its parent (`fold/document/foldRebase.ts:432-451`).
  A real fold moves paper, so `samePlacement` fails on placement
  (`fold/rebase/foldSameStep.ts:107-115`) and X is not placed. [code]
- **So a later step that changed goes to the relative test**
  (`foldSameStep.ts:146-164`). [code]
  - With a precrease X it decided 156 of 2,691 "same" verdicts on the
    fixtures. In the spike below it gave every "same" (5,290 + 3,441
    external). [measured]
- **It refuses a later step that carries X's flap.** It expects each piece of
  the old result at frame ∘ old pose, the frame read between the old and the
  new parent at that piece (`fold/repeat/repeatVerification.ts:242-249`,
  `fold/repeat/repeatGeometry.ts:205-216`). [code; measured below]
  - On X's flap that frame is X's own reflection R.
  - A later step that moves the flap with the paper it hangs from, by M,
    lands the flap at M∘R∘P. The test expects R∘M∘P, and refuses with
    `repeat_material` unless M and R commute.
- **It has two gaps a real fold reaches.** [code]
  - It compares only the layer pairs the old state held
    (`repeatGeometry.ts:609-617`), so a pair a later step now forms with X's
    flap is never compared.
  - A step it cannot compare (over 2,400 crease segments,
    `repeatVerification.ts:450`) is `unchecked`. The Fold Insert build
    decided not to report it (`implementation-plans/fold-insert-step.md:391-394`):
    it opens no review (`foldRebase.ts:253-261`) and is missing from the
    report (`foldRebase.ts:852-891`).
- **The re-seat assumes X moves nothing.** [code]
  - A stored point on X's crease goes into the larger part of its face
    (`fold/rebase/foldReseat.ts:517-531`), a crease point to the longer part
    of its crease (`:541-563`), an axiom edge to its longer half
    (`:344-361`).
  - In a stored order, every part of a cut face keeps that face's old pose
    (`:395-438`, the pose at 409).
  - For a real fold, the larger part can be the flap X moved away.
- **X's crease along an existing crease is missed.** X's creases are those
  `made_at` after its parent (`foldReseat.ts:87-102`). Folding an existing
  crease changes only its kind (`crates/oristudio-fold/src/fold/apply.rs:170-180`),
  and split halves keep their `made_at`
  (`crates/oristudio-fold/src/fold/score.rs:250-254`). So a fold along a
  precrease leaves no footprint. [code]

### The spike (2026-12-11)

Branch `claude/fold-insert-real-folds-spike` (3d2a971cd, 8612e10b0),
reference only. It widened `canInsertFoldOp` to valley, mountain and rabbit
ear, and changed nothing else.

- **X**: a small fold of corner K, built the way the Valley and Mountain
  tools build one, valley and mountain both. Its line runs through the points
  0.07 × the sheet's shorter side from K along K's two edges.
- **Where X went**: after the sheet; a third and two thirds along the path;
  before the tip; and, for a disjoint X only, after every step.
- **Classes**, against every later step's old state:
  - skipped: a corner already folded, covered or overhung at X's parent, and
    any path with a later Import CP, locked step, Unfold to step above X,
    Repeat whose range holds X, or 3D state;
  - **disjoint** when X's flap and its image stay one layer of their own
    paper, in place, with no later crease crossing them and no stored point
    of a later step on them;
  - **interacting** otherwise.
- **The run**: the refold, then the written document replayed afresh.
- **Commutation**: on each later step's old state where X can still be folded
  as it was (its flap flat in one piece, flap and image one layer of their
  own paper, nothing else beyond its line), X folded there must land the
  walk's new state: equal `fs1`, a digest with no face, vertex or edge
  numbers in it (`fold/document/foldDigest.ts:12-15`).

| | Fixtures (37 files) | External corpus (113 sequences) |
| --- | --- | --- |
| Disjoint inserts walked | 46 | 420 |
| … clean | 46 | 420 |
| … their later path steps, all "same" | 98 | 5,290 |
| … commutation asked / commutes | 98 / 98 | 5,284 / 5,284 (6 not askable) |
| Interacting inserts: clean / differs / broken | 6 / 41 / 55 | 0 / 185 / 185 |
| Steps called different where X commutes | 6 | 48 |
| Candidate false "same" | 0 | 0 |
| Mismatches / leaks | 0 / 0 | 0 / 0 |

[measured]

- **The only too-strict verdict found is the carried flap.** [measured]
  - 54 steps: valley 32, mountain 12, unfold 8, refold 2, every one refused
    `repeat_material`.
  - The flap's corners lie within 7.5e-16 of M∘R∘P, and 0.11–2.63 sheet units
    from R∘M∘P.
  - Example: the mountain step of
    `tests/fixtures/fold-examples/closed-squash-on-standing-paper.osf`, with X
    at corner 0 after the sheet.
- **No false "same" was found.** [measured]
  - The 6 clean interacting fixture inserts commute at the tip.
  - Wherever X first stops commuting, the walk had already called some step
    since it last commuted different (18 + 154 times).
- **Many steps can't be decided by commutation.** [counts measured; whether
  those verdicts are right, unmeasured]
  - 5,308 of the 7,506 external interacting path steps: X's flap folded
    3,058, covered 2,194, other paper beyond its line 56.
  - The walk called 972 of the covered ones "same". Nothing yet shows whether
    a later flap laid over X's flap kept the right order there.
- **Zach's example**: `tests/fixtures/fold-examples/rabbit-ear-precreased.osf`,
  steps 1–5 precreases, 6 and 7 rabbit ears on the two triangles. X is a
  mountain or valley fold of corner (0,1) after step 5. [measured]
  - With step 7 removed: clean. Step 6 is "same" and commutes. The walk took
    2.8 ms (mountain) and 5.9 ms (valley).
  - With step 7: it breaks there (`fan_center`). Step 7's ear is made on the
    corner X folds: a real interaction.
  - In `tests/fixtures/fold-regressions/rabbit-ear-folded-corner.osf`,
    corners 0, 2 and 3 are clean at every position; corner 1 interacts with
    step 3's valley fold.
- **Timings**, external; Node, in process, 8 workers on 10 cores. [measured]
  - Per later step, under 50 faces: p50 2.1, p90 5.1, p99 10.9, max 49.8 ms;
    50–200 faces: p50 10.6, p90 19.8, max 69.8 ms.
  - Per insert: the walk p50 38.1, p90 107.1, max 716.2 ms; the commutation
    check p50 4.1 ms.
  - A precrease insert's later step costs p50 1.0 ms under 50 faces (the
    lead's external run): the relative test now runs on almost every step.
- **The relative test's own noise.** In the lead's external precrease run it
  disagreed with the absolute check on 146 of the 40,367 steps the absolute
  check called the same: 119 Import CPs with equal fingerprints, and 27 others
  (precrease 8, inside reverse 6, valley 4, mountain 3, collapse 2, crimp 2,
  outside reverse 2). With a real fold it judges nearly every step, so this
  noise now reaches the verdict. [measured]

Not covered [unmeasured]: folds through more than one layer; a compound fold,
Collapse or Import CP as X; 3D; later Import CPs (skipped); which part the
re-seat picks for a moved point (the disjoint family moved none; it refined
192 stored orders and stayed clean).

### Where the research disagreed

- **A later fold that carries the flap.** One report calls `differs` correct
  there under its brief's definition, and asks for a decision; two call it
  too strict. The code says `differs` (`repeatVerification.ts:243-249`);
  commutation holds on all 54 measured cases. Which it should be is R1.
- **A later step made on X's flap.** One report reads each step's frame at
  its anchor, the point Repeat reads an op's frame at
  (`fold/repeat/repeatOperation.ts:199-218`), and where X moved that paper,
  carries the op through the frame (`mirrorOperation`, `:155` onward) and
  judges it there. Read against the code, a step anchored on the flap that
  also folds paper beside it would then pass, though that paper lands
  elsewhere. [inferred] This plan reads the frame on paper X left in place,
  and asks R2 about steps made on the flap.
- **"A later Import CP silently erases X."** It is already reported
  (`stopsAt`, `foldRebase.ts:861-872`). A later Unfold to step that returns
  above X is not. [code]
- **Two numbers.** The crease limit is at `repeatVerification.ts:450` (the
  Fold Insert plan's 407 is at 0de5412ac). The research's two Import CP counts
  (47 and 119) are both right: one is the fixtures run, the other the
  external run. [code; measured]
- **Root drift**, a later Collapse or Import CP landing moved whole because X
  changed the root it anchors on: one report expects real folds to hit it
  more than precreases did, nothing measured it. The anchor is the parent
  root's witness and isometry
  (`crates/oristudio-fold/src/import/mod.rs:369-377`), and a held point
  counts only at step 0 (`:384-389`). [code; unmeasured for real folds]

## Approach

### What "doesn't affect later steps" means

X doesn't affect a later step S when S, folded after X, does to the paper what
it did before:

1. it moves every piece of paper it moved before by the same motion, and no
   other paper; X's flap counts as part of the paper it hangs from (R1);
2. it makes the same creases, X's apart;
3. every pair of layers it ordered before is ordered the same;
4. any pair it now forms with X's flap is one its fold forces, not one a
   stored choice decides;
5. the view is the same.

X doesn't affect the sequence when that holds for every step under it, and
the insert is then written with no question, as D8 has it.

Physically, S's new state is then its old state with X folded last
(commutation). The refold can't check that where X's flap is covered or
folded, so it uses the test below; the corpus check uses commutation as its
oracle wherever it can be asked.

### The test the refold uses

`compareFoldSteps` (`fold/rebase/foldSameStep.ts:138-165`) asks, in order:

1. **Equal `fs1`**: same, placed. Unchanged.
2. **`samePlacement` passes**, X's footprint creases left out: same, placed.
   Unchanged but for the footprint.
3. **The parent was placed**: differs, by aspect. Unchanged.
4. **X moved no paper** (a precrease, a Repeat of precreases, a turn, a
   rotation, an order): today's relative test, unchanged, so their verdicts
   can't move.
5. **X moved paper, and S is an Import CP**: differs. Import CPs take no
   relative test, which called 119 imports with equal fingerprints different.
6. **X moved paper, any other step**: the one-frame test.
   - **Frames.** The frame at a sheet point is the new parent's pose there
     composed with the inverse of the old parent's (`frameBetween`). It is
     the identity on paper X left in place, X's motion on paper X moved (a
     reflection, for a plain fold), and one rigid motion everywhere when X
     moved the whole model.
   - **G, the step's frame**: the frame at S's anchor, by Repeat's rule
     (`repeatOperation.ts:199-218`), made one helper that both call. An
     anchor on X's crease is read on the side X left in place. An op with no
     located anchor (a turn, an Unfold to step, an order, a Collapse) reads
     it on the root's paper.
   - **Made on X's paper**: where the frame at the anchor is not the frame on
     the root's paper (for a fold: the anchor lies on X's flap), S differs,
     `made_on_moved_paper`, as R2 recommends. If R2 says follow the flap, S
     is judged with G read at its anchor instead. A whole model moved has one
     frame, so this never fires there.
   - **Material**: each piece S moved before must land at G ∘ M ∘ G⁻¹ applied
     to where it lies now, M being its old motion (old result pose ∘ old
     parent pose⁻¹).
     - With G the identity this says every piece moves as it moved before,
       so X's flap is carried with its hinge (R1; if R1 says no, X's flap
       keeps today's per-piece frame).
     - With one frame for the whole model, it is today's test.
     - Extra paper and creases are read as today
       (`repeatVerification.ts:255-261`, `:284`).
   - **Order.**
     - Old pairs are compared as today, except a pair with one piece on X's
       moved paper and one off it, which X moved apart: skipped.
     - A pair S now forms or changes between X's moved paper and other paper
       passes where its order is forced: by a plain fold's placement, on top
       for a valley and under for a mountain
       (`crates/oristudio-fold/src/fold/apply.rs:323-337`); or by a stored
       order or completion the engine replays only when it is the one order
       (`crates/oristudio-fold/src/witness.rs:171-203`,
       `crates/oristudio-fold/src/reorder.rs:48-73`,
       `fold/document/foldSequenceDocument.ts:1268-1273`).
     - Where a stored choice decides it, S differs,
       `inserted_paper_in_layer_choice`: a landing or tuck target
       (`crates/oristudio-fold/src/fold/closure.rs:179-190`,
       `apply.rs:327-330`), an opening or a pocket
       (`foldSequenceDocument.ts:1274-1277`).
     - Lane L confirms, with one test per op kind, which kinds replay their
       order only when it is forced.
   - **View**: equal. A fold keeps its parent's view (`apply.rs:153`), so a
     later step whose view changed really changed.
7. **Too many creases (`repeat_limit`), or no parent**: unchecked (R4).

The test needs S's op and X's footprint added to its input. It reads the same
four states' poses as today, so it makes no new engine call. [inferred]

### Re-seating for a fold that moved paper

- **X's footprint** has two parts:
  - the sheet segments whose crease value differs between B and X, rather
    than those by `made_at`;
  - the paper X moved, as sheet rings (`changedFaces(B, X)`,
    `repeatVerification.ts:85-95`).

  It rides down the walk as X's creases do (`foldRebase.ts:525-526`,
  `:544-568`): cleared at an Import CP, and a rebuilt Repeat adds its mirror
  (`:697`).
- **Lies where it lay.** A stored point on X's crease goes into the part of
  its face that lies where it lay; a crease point along its crease to that
  part; an axiom edge to that half. Size decides only when both parts stayed,
  as for a precrease today.
- **Stored orders.** A part X moved does not take its old face's pose. Adjust
  order moves no paper, so it takes that part's pose and pairs from the new
  parent. Elsewhere the part's pairs are dropped: the engine's replay must
  force its place, or the step breaks.

### Interaction: changes over D8

D8 stands, with lane K's word for the op ("this fold",
`fold/insert/foldInsertSubject.ts` on lane K's branch). Over it:

1. More real folds go in with no question: a later step that carries the
   flap counts as folding as it did (R1), and a stored point on the new
   crease is seated on the paper that stayed.
2. The review and "Insertion failed" add one sentence saying why, for the
   first step on the path that differs or breaks.
3. With R4, a step the refold could not check is named and opens the review.
4. The Step pane says, before the commit, which later Unfold to step undoes
   the fold, which later Repeat will repeat it (D4), and at which Import CP it
   stops.
5. As decided: Insert anyway keeps the listed steps as they now fold (R3);
   the window checks while the fold is a preview (R5); Send Step to Diagram
   puts the inserted step in order (R6).

### Words

Plain, no upstream tool names, the typographic ’. Each line names X by lane
K's word for it; "this fold" stands for it here. Lane O picks the keys.

- "Step {{step}} now folds this fold’s flap too." (extra paper)
- "Step {{step}} no longer folds the paper this fold moves." (missing paper)
- "Step {{step}} is made on paper this fold moves." (R2)
- "Step {{step}} now has this fold’s flap among the layers it arranges." (a
  stored layer choice)
- "Step {{step}} needs flat paper, and this fold stops short of flat."
- "Step {{step}} couldn’t be checked: it has too many creases." / "Steps
  {{steps}} couldn’t be checked: they have too many creases." (R4)
- Step pane: "This fold comes undone at step {{step}}, which returns to step
  {{target}}." / "…which unfolds to the flat sheet."; "Step {{step}} repeats
  steps {{range}}, so it repeats this fold too."

## Edge cases

| Case | What happens |
| --- | --- |
| No later step touches the fold's paper | Same; written (the spike: 466 of 466). |
| A later step moves the flap with the paper it hangs from | Same with R1. Today it differs (54 measured steps). |
| The fold moves its flap into or out of a later step's reach | That step moves more or less paper: differs, with the extra or missing paper sentence. |
| A later step's line or anchor lies on the fold's flap | Differs (R2), or broken where the engine refuses, as Zach's step 7 does (`fan_center`). |
| A later plain fold lays paper over the flap | Same: a valley lays it on top, a mountain under. |
| The flap lands where a later step's stored choice decides (a tuck or landing target, an opening, a pocket) | Differs, `inserted_paper_in_layer_choice`. |
| A later Adjust order or Collapse | Its stored order must force the flap's place. Otherwise it breaks, or differs if it lands moved whole. |
| A later step stores a point on the fold's crease | Seated on the paper that stayed. |
| A later Unfold to step returns above the fold | The fold comes undone there and its crease stays: same, placed. The Step pane says so before the commit. |
| A later Unfold to step returns below the fold | It returns to the new target, flap included, and is judged as any step. |
| A later Import CP | The fold stops there (today's stop). Where the fold splits the root's face, the import's anchor shifts; it can land moved, and then differs (R7). |
| A later Repeat whose range holds the fold | Rebuilt to repeat it mirrored (D4); its candidates take the new test (`fold/rebase/foldRebaseCalls.ts:152-175`). No corpus run has had a rebuild. |
| A fold along an existing precrease | Its footprint is read from the crease values. |
| A fold left short of flat | Later steps that need flat paper break: "Insertion failed". Not made to succeed here. |
| A compound fold, Collapse or Import CP as X, or X on a 3D parent | The same walk. Wasm tests on fixtures; unmeasured on the corpus. |
| Turn over or Rotate part way (D8) | Unchanged here. X moves no paper, so today's test runs, and it has no view check (`repeatVerification.ts:269-272`): a later step whose only change is a turned picture counts as the same. A question for lane K, not this plan. |
| A later step over 2,400 crease segments | Unchecked: silent as today, or named in the review (R4). |
| Several folds to insert | One at a time (D5). |

## Decisions (pending)

None of these is decided. Each is to be asked of Zach, one at a time, in this
order.

- **R1. Should a later step that carries the new fold's flap, along with the
  paper it hangs from, count as folding as it did?** (pending)
  - Recommendation: yes.
  - Why: it is the same move, and commutation agrees on all 54 measured
    steps. Without it, any later fold that carries the flap along (a fold in
    half, say) opens the review though it folds as it did.
- **R2. A later step made on the flap the new fold moved (its line or anchor
  on the flap): should it count as folding differently, or be judged in the
  flap's frame, following the flap?** (pending)
  - Recommendation: count it as folding differently.
  - Why: it is an interaction in Zach's own sense. His example's second
    rabbit ear is made on the corner the new fold moves, and the engine
    refuses it there.
  - Why, too: following the flap is sound only while the step stays on the
    flap. A step anchored on the flap that also folds paper beside it would
    pass while that paper lands elsewhere [inferred], and telling the two
    apart is new code with new risk. Insert anyway still lets him keep it.
- **R3. After Insert anyway, should the steps the review listed keep their
  Changed mark, as the Fold Insert build decided
  (`implementation-plans/fold-insert-step.md:399-400`), or keep how they now
  fold?** (pending)
  - Recommendation: keep how they now fold, for steps that were OK. Broken
    steps stay broken.
  - Why: a Changed fold step has no fix but deleting it and every step after
    it. Its notice has no action
    (`components/fold/FoldStepPane.tsx:343-351`), and only Unfold to step and
    Repeat rebuild in place (`fold/sequence/foldCommands.ts:249-268`).
  - Why, too: with real folds the differences run on. 370 interacting
    inserts in the spike left 1,518 later steps different, and the review has
    already named them.
- **R4. Should a later step the refold could not check (more than 2,400
  crease segments to compare) be named and open the review, rather than pass
  silently as the Fold Insert build decided
  (`fold-insert-step.md:391-394`)?** (pending)
  - Recommendation: yes.
  - Why: a real fold sends almost every later step to the test that has this
    limit, so on a large model an insert could write with steps nobody
    checked: the worst failure in another form.
  - Why, too: neither corpus run hit it (no unchecked step in the lead's
    external precrease run or in the spike), so it costs nothing measured.
- **R5. Should the window check the later steps while the fold is still a
  preview, rather than only after the commit?** (pending)
  - Recommendation: not in this PR.
  - Why: the loop after the commit is already short (in the spike the walk
    took p50 38 ms, p90 107 ms, at most 716 ms), and Cancel goes back to the
    preview.
  - Why, too: a check during the preview needs a second refold under it,
    about 2–3 agent-days [estimate]. Revisit once he has tried the loop.
- **R6. Should Send Step to Diagram put an inserted step after the Diagram
  step that shows the step before it, rather than at the end?** (pending)
  - Recommendation: yes.
  - Why: after a real fold, Refresh all draws the flap into every later
    linked Diagram step, while no Diagram step folds it [inferred].
  - Why, too: the Diagram can already place a pulled step after another
    (`diagram/document/diagramDocument.ts:2519-2523`; From Fold… does,
    `diagram/fold/foldBrowserActions.ts:54-57`). Send pulls to the end
    (`:317`), which D6 named a follow-up.
- **R7. Asked only if lane N measures it. When a later Collapse or Import CP
  lands moved whole because the new fold shifted the point it anchors on,
  should those steps store the point they keep still?** (pending)
  - Recommendation: not in this PR; report them as folding differently.
  - Why: it needs Rust and a new op field, which older builds would not
    read, and how often it happens after a real fold is unknown.
  - For doing it: it would cure the precrease case too. There, a Collapse
    landing moved whole was 7 of the 8 breaks left in the witness spike
    (`fold-insert-step.md:75-78`), and `moved_whole` was 50 of 44,853 steps
    in the lead's external precrease run.

## Affected Areas

- `fold/rebase/foldSameStep.ts`: the order of the test, the one-frame branch,
  Import CP, the view, the inputs (S's op, X's footprint).
- `fold/repeat/repeatVerification.ts`: a step-frame option for
  `verifyMaterial`, covering `expected` (242-249) and `turned` (275-281). The
  default is unchanged, so Repeat is unchanged.
- `fold/repeat/repeatGeometry.ts`: `orderKept` learns which pairs to skip and
  which new pairs to judge.
- `fold/repeat/repeatOperation.ts`: the anchor rule, as one exported helper.
- `fold/rebase/foldInsertFootprint.ts` (new): X's footprint.
- `fold/rebase/foldReseat.ts`: lies where it lay; orders for parts X moved.
- `fold/document/foldRebase.ts`: the footprint down the walk; the compare
  input; `foldInsertNeedsReview` (R4).
- `fold/rebase/foldRebaseCalls.ts`, `fold/rebase/foldRebaseInProcess.ts`,
  `workers/foldSequenceWorker.ts`, `fold/session/foldRebasePort.ts`: the
  footprint, read from B and X; the D4 candidate compare.
- `fold/repeat/repeatRebuild.ts`: a rebuilt Repeat's footprint.
- `fold/insert/foldInsertWords.ts` (lane K is rewriting it) and
  `fold/insert/foldInsertReason.ts` (new): the reasons and the unchecked line.
- `fold/sequence/useFoldStepPane.ts`, `components/fold/FoldStepPane.tsx`: the
  Step pane's facts.
- `analytics/trackFold.ts`, `docs/analytics.md`: `fold insert ended` gains
  `difference` (the reason shown, an enum), and its `report` gains
  `unchecked` (R4). Adoption is already counted: `fold step added` carries
  `op_kind` and `placement` (`analytics/trackFold.ts:105-115`).
- `apps/web/public/locales/*`: English and the eight translations.
- `scripts/fold-insert-corpus.mjs`, `scripts/fold-insert-corpus.test.mjs`,
  `tests/corpus/README.md`: the real-fold families, the oracle, the shadow
  comparison, the gates.
- As decided:
  - R3: `fold/session/foldSessionInsert.ts`, `foldRebase.ts`.
  - R5: `fold/session/foldSession.ts`, `fold/insert/useFoldInsert.ts`,
    `components/fold/FoldToolWindow.tsx`.
  - R6: `diagram/fold/foldBrowserActions.ts`.
  - R7: `crates/oristudio-fold/src/import/mod.rs`,
    `crates/oristudio-fold/src/collapse.rs`, `crates/oristudio-fold-wasm`,
    `fold/document/foldSequenceDocument.ts`.
- `implementation-plans/fold-insert-step.md`: a pointer from D2 and D8 to
  this plan when this lands. Lane K is editing that file now.

## Implementation

### Lanes and waves

**Branch**: `claude/fold-insert-real-folds`, which holds this plan.

1. Before wave 1, merge in `claude/fold-insert-step` once lane K is
   integrated there.
2. Each lane branches from this branch at its wave's start. It is
   implemented, reviewed once and fixed once.
3. Each wave lands as one integration PR into this branch.
4. One draft PR goes to main for Zach's QA, opened only after #799 has merged
   (check with `gh pr view 799 --json state`).

**Wave 1**, TypeScript only. Its lanes run in parallel, and none uses
another's work.

- **L. "Folds as it did" for a fold that moved paper**, about 2–3 agent-days
  [estimate].
  - **Builds**, as R1, R2 and R4 decide: X's footprint; the one-frame test,
    with the anchor helper shared with Repeat; Import CP judged by the
    absolute check only; the made-on-X's-paper rule; the order rules; the view
    check; unchecked in the review; the D4 candidate compare, and a rebuilt
    Repeat's footprint.
  - **Tests**, on hand-built states and in wasm on fixtures:
    - a corner fold, then a fold in half that carries it: same;
    - a flap folded across a later line: differs (extra paper);
    - a later step anchored on the flap: differs;
    - the flap in a later tuck target's layers: differs;
    - the flap under a later plain fold: same;
    - a later flap laid over the flap's image, read side by side;
    - X moving the whole model: today's verdicts;
    - more than 2,400 crease segments: as R4 decides;
    - Zach's example with step 7 dropped by the test: clean; whole: broken
      at step 7;
    - a precrease, a Repeat of precreases, a turn and an order as X: every
      verdict unchanged.
- **M. The re-seat for a fold that moved paper**, about 1 agent-day
  [estimate].
  - **Builds**: lies where it lay, for paper, crease and edge points; orders
    for parts X moved. It reads where each part lies in the old and new
    parent itself, so it needs nothing from L.
  - **Tests**: unit tests per rule; a wasm test where a stored seed on X's
    crease would have gone into X's flap; a wasm test of a later Adjust order
    over a two-layer flap; precrease re-seats unchanged.
- **N. The corpus check for real folds**, about 1–2 agent-days [estimate].
  - **Families**, each with its clean, review and failed counts and every
    gate below:
    - the corner X, classed disjoint, carried or interacting. Carried means
      the first interaction is a later step that moves the flap and its image
      rigidly with the paper across X's crease;
    - a valley along lane K's lines through the top layer only, beside lane
      K's through all layers;
    - a valley along an existing precrease.
  - **Checks**: the commutation oracle, and a shadow comparison of today's
    relative test beside the new test on every later step.
  - Written fresh from the spike's spec
    (`apps/web/src/fold/rebase/foldInsertRealFolds.spike.ts` on the spike
    branch: X :416-503, commutation :505-556, classes :979-1042).

**Integration 1**, by the lead: N on both data sets with L and M, and the
gates. Then, with the wasm built from this branch, a browser check with proof
shared: Zach's example both ways, a corner fold then a fold in half, a fold
under a later tuck.

**Wave 2**, TypeScript.

- **O. Words and facts**, about 1–2 agent-days [estimate].
  - The reason pass: for the first path step that differs or breaks, which of
    its stored points, extra paper, flipped pairs and new pairs touch X's
    moved paper, by the verifier's own overlap test and tolerance.
  - The review's and the failure's lines, the Step pane's facts, analytics
    and i18n.
- **P (R3)**: Insert anyway records the listed steps' new `fs1` when he
  answers.
- **Q (R5)**: the check during the preview.
- **S (R6)**: Send Step to Diagram puts the step in order.

**Wave 3**, Rust, only if R7 is asked and answered yes.

- **T. The anchor kept still.**
  - An Import CP honours a held sheet point after any flat state
    (`import/mod.rs:378-393`). Collapse, which imports after its parent
    (`collapse.rs:190`), takes one too.
  - The bridge, and the op field.
  - The walk writes the old parent's root witness where X left that paper
    still.

Only T needs Rust. Two Rust changes stay out of this plan: falling back to
unfiltered roots when a stored root finds none (`no_root` broke 2
interacting inserts), and 3D X.

### Validation

**Each lane** validates as the Fold Insert plan's lanes did
(`fold-insert-step.md`, "Validation"). Only T changes Rust. O also runs the
i18n scripts. The lead runs `lint:web`, `typecheck:web`,
`test:web` and `build:web` at each integration.

**Corpus gates**, at each integration, on both data sets
(`tests/fixtures/fold-regressions` with `tests/fixtures/fold-examples`, and
the external corpus):

1. **Disjoint**: 100% clean. The spike had 46 of 46 and 420 of 420.
2. **Carried.**
   - No step is called different or broken where X commutes there and at the
     step before. The spike had 6 + 22, all the carried flap.
   - Every step called different where X commutes there alone is listed with
     why. The spike had 6 + 48.
3. **No false "same", by commutation.**
   - Every clean insert's tip commutes, where that can be asked.
   - At each step where X first stops commuting, some step since it last
     commuted is not "same".
   - The spike had 0 exceptions to either.
4. **Shadow.**
   - Every verdict the new test changes is listed by op kind and code.
   - A change to "same" must commute where that can be asked. Otherwise, 10
     such changes are compared side by side, base against branch.
   - Steps judged "same" where X's flap is covered and new pairs formed (the
     972 kind) are counted and sampled.
5. **Mismatches, leaks and errors**: 0, 0 and 0.
6. **Precrease and Repeat-of-precreases variants**: every count equals the
   base run's, but for changes the footprint fix explains (a precrease along
   an existing crease), each listed.
7. **Timings**, per later step by face band, per insert, and for the
   commutation check: no band's p90 above 1.25 × the spike's, and no step
   under 200 faces over 200 ms.

Also report lane K's through-all-layers variants by op kind (clean, review,
failed), before and after. Only counts go into the PR; no corpus file is
named.

## Risks

- **The oracle's reach.** Commutation can't be asked where the flap is
  covered or folded: 5,308 of 7,506 external interacting steps. There, "no
  false same" rests on the order rule, the fixtures and the side-by-side
  sample.
- **The relative path's noise.** In the precrease shadow, 27 of 40,367 steps
  disagreed without an Import CP (0.07%). The new test reuses that machinery,
  so on a long sequence a needless review is plausible. [inferred]
- **Narrow measurement.** Only single-layer corner folds were measured.
  Multi-layer, compound and 3D X wait for lane N or fixtures.
- **Stored orders after a real fold.** In the precrease witness spike the
  largest break classes were stored orders: 15 with a witness on the crease,
  14 in a face it cut (`fold-insert-step.md:69-70`). M's rule for moved parts
  is new and unmeasured.
- **Root drift.** Unmeasured for real folds. The fix needs Rust and a field
  older builds don't read (R7).
- **Cost.** Under 50 faces a later step costs p50 2.1 ms, against 1.0 ms for
  a precrease [measured]. A long, large model may take seconds. [inferred]
- **Lane K is in flight.** Its report, its answer and its words may change
  shape. L and O build on whatever lands.

## Checklist

- [x] Research: what later steps read, the refold with a real fold, the
      spike, the UX (2026-12-11)
- [x] Plan
- [ ] R1–R6 answered (R7 only if lane N measures root drift)
- [ ] Lane K integrated on `claude/fold-insert-step`, and merged into this
      branch
- [ ] L: footprint; one-frame test; Import CP absolute only; made on X's
      paper; order rules; view; unchecked as R4 says; D4 candidates; tests
- [ ] M: lies where it lay; orders for moved parts; tests
- [ ] N: real-fold families, the commutation oracle, the shadow comparison,
      the gates, the README
- [ ] Wave 1 integrated; gates met on both data sets; browser check with
      proof
- [ ] O: reasons, the unchecked line, the Step pane's facts, analytics, i18n
- [ ] P, Q and S as decided
- [ ] Wave 2 integrated; lint, typecheck, tests and `build:web` green;
      browser check
- [ ] T, only if R7 says yes
- [ ] Draft PR to main after #799 merges, with the corpus counts in its
      description only
