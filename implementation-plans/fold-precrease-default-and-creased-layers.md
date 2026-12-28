# Precrease: default flap from the picks, and layers already creased on the line

## Goal

Fix two bugs in the Fold workspace's Precrease tool. The first also affects
Valley, Mountain, Tuck and Pleat.

1. **The default flap ignores the picks.** Axiom 1 points on the right flap, or
   an existing crease clicked there, still select the leftmost flap on the
   line. The default should be the flap where the picks are.
2. **A flap that already has a crease on the line in one layer can't be chosen
   whole.** Its chip selects only the layer the line crosses. The creased layer
   is greyed out with "The line doesn't cross this layer here, so it can't be
   creased." Choosing the flap should take both layers: the uncreased one gets
   the crease, and the creased one keeps it.

## Approach

### Bug 1: root cause

`topFlapOf` (`apps/web/src/fold/tools/crossSection.ts:221`) returns the flap of
`section.rows[0]`. Rows are ordered top to bottom (`order_rows` in
`crates/oristudio-fold/src/fold/section.rs`). Flaps that sit side by side along
the line never overlap, so nothing orders them against each other, and the tie
is broken by where each one starts along the line. Row 0 is therefore the top
layer of the first flap along the line. For a horizontal line folding its upper
half, that is the leftmost flap, wherever the picks are.

`topFlapSeed` (`topFlapSeed.ts:66`) is the default for every tool that takes the
top flap. It is resolved in `useFoldLineSection.ts:144`, and for a 3D state in
`placed/foldPlacedRefusedLines.ts:128`. Neither reads the picks. Inside Reverse
already reads its picks (`reverseSegmentSeed`, `reverseMaterialSeed`).

Reproduced on `tests/fixtures/fold-regressions/reverse-seed-segment.osf`, step 2
(the L shape). A free line drawn across the up arm, (0.55, 0.405) → (0.6, 0.45),
defaults to Flap 1, the left arm ("2 of 4 layers moving"). The same infinite
line drawn across the left arm gives the same answer, which there happens to be
right.

### Bug 1: fix

The default becomes the top flap where the picks are:

| Line mode | What the picks give | Default |
| --- | --- | --- |
| Free line, Axiom 1 | the stretch between the two picks | the top flap over that stretch |
| Existing crease | the clicked crease's stretch (`FoldSegmentPick.scene`) | the same |
| Axiom 4 | its point on the line | the top flap at that point |
| An axiom that moves a point (2, 5, 6, 7) | the point that moves | the flap holding that point, as Reverse already does for Axiom 2 |
| Axiom 3, or picks off the paper | nothing usable | as today: row 0 |

"The top flap over a stretch" means: for each interval of the section the
stretch covers, the flap of its top row. When the stretch covers flaps that sit
side by side, the default is all of them, so a line drawn across both arms of
the L folds both. Stacked flaps still give only the top one, as the owner rule
of 2026-10-13 says.

- `crossSection.ts`: add `topFlapsAlong(section, a, b)` beside `flapsAlong`, and
  the same for a single point.
- Generalize `reverseDrawnSegment` and `reverseMaterialPoint` into helpers that
  read the picks for any tool: a stretch on the line, or a moving point.
  Reverse keeps its own rule (every layer on the stretch).
- `topFlapSeed(section, focus)` uses that focus, and falls back to row 0 when
  there is none.
- `useFoldLineSection`: pass the focus. For a 3D state
  (`foldPlacedRefusedLines`), use the same focus where its picks carry a scene
  point, and otherwise keep today's default.
- Saved steps are unaffected. A committed step stores the resolved flaps seed
  (witness points, `seedOf` in `foldStepBuilder.ts`), never "top".

### Bug 2: root cause

In the reported model, P and Q lie on a precrease from an earlier step. Flap
3's top layer already has a crease exactly on this line, and its lower layer
doesn't. The chosen-layers engine (`crates/oristudio-fold/src/fold/chosen.rs`)
creases only layers the line *crosses*, meaning a face with corners on both
sides of the line (`crossed`, `chosen.rs:430`; `crossed` in `section.rs`). A
layer the line runs along an existing crease of has no such face, so:

- the section marks the row as not crossed, and `chosen_layer_groups`
  (`chosen.rs:233`) leaves it out;
- the web offers only crossed rows (`offeredRows`, `layerPicks` in
  `precrease/precreaseLayers.ts`). The row is drawn at 45% opacity with the
  "can't be creased" tooltip, clicks on it do nothing, and the Flap 3 chip
  (`flapLayerRows`) picks only the lower layer. That is where "1 of 14 layers
  moving" and "creasing only the layer shown" come from;
- a seed on that layer is refused with `layer_not_crossed` (`chosen.rs:326`).

The tooltip is wrong here: the layer is already creased there. Choosing the
whole flap is physically fine, because the creased layer turns about its
existing crease while the other layer takes the new one. The default fold
(through every layer, or the top flap) already does this. Only the layer picker
refuses it.

Reproduced on a four-face model: a precrease along x = 0.25, then a valley fold
along the diagonal, then Axiom 1 along the precrease. Layer 2 shows as
unavailable, and the flap chip gives "1 of 2 layers moving" and "creasing only
the layer shown".

### Bug 2: fix (engine and picker)

- **Engine.** A layer the line crosses nowhere within the extent, but runs
  along a *flat* crease of there, is *already creased* (`hinges` in
  `chosen.rs`). A folded edge along the line is not: folding along a bend
  turns both its layers together and creases nothing.
  - `SectionRow` gains `creased: bool`, and `chosen_layer_groups` offers the
    layer as a group of its own, by the faces that turn about its crease;
  - `precrease_chosen` accepts it in a chosen set and splits nothing;
    `chosen_depth_choices` offers it as a depth;
  - a new `already_creased` refusal applies only when the choice would change
    nothing: every chosen layer already creased there, with the letter this
    precrease leaves. With the other letter it lands and reverses the
    crease, as the precrease of the whole flap does.

  A layer that only ends at the line (a raw edge of the paper, or a bend)
  stays unavailable, as today.
- **Letters.** Recommended: a chosen layer's existing crease takes the new
  fold's letter, as re-creasing real paper would. Check first that the default
  flap fold already does this, and match it. For layers that are not chosen,
  the engine's rule that creases already on the line keep their letters stays.
  No saved step can change, because a seed on such a layer was always refused
  before.
- **Picker.** `offeredRows`, `layerPicks` and `flapLayerRows` include the
  creased rows:
  - the Flap 3 chip takes both layers and reads "2 of 14 layers moving";
  - the row loses the "can't be creased" tooltip and is picked like any
    other. (Built without a note of its own: a row's tooltip shows only on a
    flap's first row, which is the crossed layer in the reported model. The
    `already_creased` refusal says it where it matters.)
  - the canvas preview highlights the creased layer's moving part too.
- **Not in this fix.** Joining two crossed layers *through* a creased layer
  (one attached to the other by a layer that hinges on its crease). Today's
  joins run only through crossed faces. Changing that can refuse choices that
  saved steps made, so it needs its own change and a replay check over the
  external corpus.

## Affected Areas

- `apps/web/src/fold/tools/crossSection.ts`, `topFlapSeed.ts`,
  `reverse/reverseSegmentSeed.ts`, `reverse/reverseMaterialSeed.ts`
- `apps/web/src/fold/canvas/useFoldLineSection.ts`,
  `placed/foldPlacedRefusedLines.ts`
- `apps/web/src/fold/tools/precrease/precreaseLayers.ts`, `foldToolWindow.ts`,
  `components/fold/FoldCrossSectionPicker.tsx`
- `crates/oristudio-fold/src/fold/section.rs`, `chosen.rs`, and its refusal
  enum. `apps/web/src/fold/engine/foldEngineWire.ts` and the refusal notice.
  i18n in all 8 locales for the new row note and refusal.
- Tests that pin row 0 as the default: `crossSection.test.ts`,
  `topFlapSeed.test.ts`, `foldExampleFlows.wasm.test.tsx` (preliminary base),
  and the pleat and precrease flow tests. Update any whose picks now point
  elsewhere.

## Checklist

- [x] Bug 1: `topFlapsAlong` (stretch and point) with unit tests
- [x] Bug 1: pick-focus helpers generalized from Reverse; Reverse unchanged
- [x] Bug 1: `useFoldLineSection` and the 3D refused-lines default use the focus
- [x] Bug 1: flow test on `reverse-seed-segment.osf`: precrease and valley drawn across each arm pick that arm
- [x] Bug 1: flow test: an existing crease clicked on the right flap picks the right flap
- [x] Bug 1: update tests that pinned row 0 where the picks now say otherwise (`ghost-precrease.osf`: the strip's corner now takes the strip's flap; the moving-point fix is checked with the flap on top chosen by hand)
- [x] Bug 2: check whether the default flap fold re-letters a crease on the line (it does: the hinge is refolded with the new letter)
- [x] Bug 2: engine `creased` rows, accept and refuse, with tests (the folded precrease: valley and mountain match the precrease of the whole flap, from either side, whole line and segment)
- [x] Bug 2: wire type, picker, chip, count, refusal notice; i18n in 8 locales
- [x] Bug 2: flow test on the four-face model: choose the flap, 2 of 2, commit, and the new crease lands in the crossed layer only
- [x] `cargo test -p oristudio-fold`, clippy, web lint, typecheck and the touched tests; rebuild the fold wasm
- [x] Browser check of both bugs, with before and after screenshots (main and this branch, the same steps scripted in headless Chromium; the chosen precrease committed on the four-face model adds one crease)
