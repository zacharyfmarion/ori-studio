# What to build next in Fold

Status: change 1 is built (`fold-keep-still-layers.md`). Each of the others waits for a go.

## Goal

62 unfinished designs of the external corpus were folded on past the step where each had stopped, to the last step in 56
of them, and every place the tools got in the way was written down. This plan ranks what to change in Fold by how many
designs it got in the way of, how sure the fix is and how big it is.

The measurements were run on those designs' real steps. The designs, the findings and the scripts stay outside the
repo; this file holds only what the changes need.

## Approach

Collapse is what gets a sequence past a hard step, with Import CP behind it. Both land almost everything. They fall
short in how they land it, so four of the first six changes are about that.

"Right" below means the same layers as the step that was kept after checking it against the tutorial.

### 1. Collapse and Import CP keep the layers that did not move

**Built**, with somewhat better numbers than the trial below: `fold-keep-still-layers.md`.

A Collapse lists its layer orders in the engine's own sequence and opens on the first, which often repacks paper the step
never touched. Into 3D both offer a single order, found by a search that never looks at the step before.

| | Today | Still layers kept |
| --- | ---: | ---: |
| Flat Collapse with several orders (59): the first is right | 11 | 44 |
| The first changes more than 1% of the picture | 32 | 4 |
| Orders listed, median | 20 | 1 |
| Collapse into 3D (23): the one offered is right | 13 | 21 |
| Import CP into 3D (25): the one offered is right | 4 | 18 |

- **Flat.** #853 brought the rule for Draw pattern: `kept_order`, now in `import/keep.rs`, and `keepOrder` on
  `collapse_open`. Use it in Collapse's own window. The full list stays one click away: in 3 of the 59 the right order
  is not among the kept ones, and in 2 the rule finds none.
- **3D.** Hand the same pairs to the 3D order search as seeds, for Collapse and Import CP, after a flat or a 3D step. Tried
  on a scratch copy: all 48 land, each in under a second. Without an order that keeps them all, it falls back to
  today's search.
- **To settle.** A landing can also take the order of the same Collapse folded flat, with no search, and
  `opened_paper_is_stacked_as_the_same_collapse_folds_flat` asserts that. In the scratch copy the kept layers are tried
  first, so that test fails although the order it gets is the right one. Decide which goes first.
- Nothing changes for saved files: a landed Collapse or Import CP stores its whole order.

### 2. Collapse works out the other angles

Every crease that ends part way needs its angle typed, to about six decimals, or Collapse refuses. This is "Solving
angles" under Later in `fold-collapse-fold-angles.md`.

Edit's `PropagateFoldAngles` gave the exact angles back for 40 of 42 openings made by hand, from a median of 3 typed
angles, in milliseconds. It needs three unknowns at a corner; `DEFAULT_MAX_COMMIT_K` is 2.

- A crease can carry a letter without an angle.
- Build the Edit model `collapse_flat_findings` already builds, call the solver with Collapse's own closing tolerance, and
  put the answers back as ordinary angles, so the file format stays as it is.
- With no answer, or more than one, say which crease to type next.
- **Open:** how the window shows a crease that waits for its angle.

### 3. 3D step pictures

Two faults that never stop a step but show on most 3D endings.

- **Camera.** When the raised flap is at the front, the default view goes round to look from behind, so the next card is
  upside down. In 45 designs the first 3D card comes from a fold; the still paper turns by more than 90° in 25 of them, and
  in 2 if the eye stays in front. Keep the table, the height and the lean, and drop the walk behind. This changes part of
  D9 in `fold-3d-folds.md`, so it needs Zach's yes. Valley and mountain are read from that view: 7 of 122 folds made on 3D
  paper would change word.
- **Outlines.** Where two or more plies fold on one line, neither draws its edge on a step card. 75 of 188 new 3D cards
  miss a piece of outline. Count the plies on one line as one edge, in the step pictures and the live view together. The
  hidden bends that today's rule keeps out must stay out.

### 4. Start a plain fold on the right side, and say which flaps can fold

A valley or mountain through two points, along a crease or along a free line first moves the side with less paper in the whole
model (`defaultMovingSign` in `tools/foldStepBuilder.ts`) and takes the top flap where the picks lie. When that choice can't
fold there is no preview, and the button opens "No order found yet", which says nothing about the flaps.

Every valley and mountain kept on flat paper in the 62 designs with more than one flap at its line (662 folds) was checked for
what the app would have chosen, with the line drawn from end to end of the crease:

| | Today | Side by the picked flap |
| --- | ---: | ---: |
| The right side moves | 69% | 87% |
| The right flaps are taken | 81% | 81% |
| Both: nothing to correct | 55% | 73% |
| The right flaps, with the line 0.2% of the sheet too long at each end | 39% | |

- **Side.** Move the side on which the flaps under the picks have less paper, and fall back on today's rule when they are even.
  It helps valleys (67% to 89%) and precreases (72% to 86%), not mountains (78% to 74%). Changes which side starts, so it
  needs Zach's yes.
- **Flaps.** Keep the default. When it can't fold, try the other sets at the line and mark the ones that can. On 26 folds,
  with 0.7 s for each set, a median of 2 in 7 sets could fold and the right one was among them in 17. Trying them all took
  0.6 s in the median case, 10 s at worst, and a set that can fold says so within 0.2 s.
- **Edges.** `CROSSES` in `tools/crossSection.ts` is `1e-7`, so a line that grazes a flap takes it along. Leave out a flap the
  line covers for less than a pixel or so.
- **Not settled.** For a mountain the top flap is the wanted one in 38 of 102 folds, the one at the back in 52. Neither is good
  enough to be the rule. And nearly all these folds were free lines made by scripts; a person who brings a point to a point
  has already said which side moves.

### 5. Repeat over a Collapse, and turned repeats

25 of the 122 steps worked out by hand repeat an earlier one: 18 on the other side, 7 turned. Repeat refuses a range with a
Collapse in it, and it only mirrors.

- A Collapse stores its creases as places on the sheet, so they can be mirrored or turned. Its order has to be found again.
  20 of the 25 are flat Collapses: the right order comes first in 5 of them today, and in 16 with change 1. For the rest,
  prefer the order that mirrors the first side's.
- Add a turn about a point beside the mirror.
- Import CP stays refused: it stores the whole sheet and would undo the first side.

### 6. Creases on chosen layers, then finish the corner

A new crease in Collapse goes into the top layer or into every layer. Of the 60 flat steps with new creases, one of the two
was right in 13. In the other 47 the rest has to be drawn one crease at a time on the crease pattern, or "every layer" used
and the extra creases clicked off again. In all 60 each layer is creased along the whole drawn line or not at all, so a
choice of layers per line always gives exactly the right creases.

- Give Collapse the Layers control Precrease has.
- When a corner can't fold flat because one crease is missing, offer to add it. In 52 flat steps some of the
  folds are out of sight. From the ones in sight this finds the rest exactly in 31, in 29 of them among its first three
  suggestions. `fanHingeRay` already finds a corner's fourth crease for a swivel.

### 7. When a tool refuses, name the fold that works; then close the real gaps

72 flat steps had been kept as a Collapse, nearly always because a tool had refused. All 72 were tried again with the ordinary
tools, and every route was folded a second time and compared layer by layer:

| The ordinary tools give | Steps |
| --- | ---: |
| The same paper: 13 in one fold, 11 in two, 14 in three, 3 in more | 41 |
| The same picture, with other hidden layers | 4 |
| A different fold | 2 |
| Nothing found, by a search of a few folds at most | 25 |

A refusal says why this tool can't, never which one can. The ones that did:

| Wanted | What does it |
| --- | --- |
| A rabbit ear on a flap that is already creased | Valley on one bisector, then Swivel by valley and mountain with the valley on the layer behind |
| A petal fold with two flaps meeting on the centre line, or a point past the corner | Swivel by valley and mountain, then "Swivel there too" |
| A squash with thick walls | Inside reverse, then a valley |
| A swivel of several layers | The same Swivel with its valley on the layer behind; where that refuses too, Inside reverse twice on one crease, then a Squash with its hinge on an existing crease |
| A folded flap at a new angle | Unsink at its base, then the reverse fold or crimp again |

- **Name the other fold (S each).** In the refusal, with a button that starts it. Petal and Rabbit ear first, because the other
  fold uses the same lines. It can only say that the other fold often works; trying it in the background first is M and is
  not tested.
- **Swivel a strip about the corner where its folded edges end (M).** `compound/swivel_hinge_end.rs` takes one end of a hinge and
  exactly four folds. It needs both ends together, more folds at the corner, and an edge that lands on an existing fold.
  7 of the 25 steps, in two designs.
- **Rabbit ear through the stack (M to L).** The plies behind crease along the ear's own lines. M if it can use Swivel's search
  as it is. It turns two folds into one in two steps, and should give two more that ordinary folds don't.
- **Corners made of flaps nested in each other (L).** Sink, reverse fold and crimp open a corner into two blocks only. 4 steps in
  two designs. #619 doesn't change this: no single reverse fold gives any of the 72, with it or without.

"Nothing found" is not a proof. The search was uneven, two of the 25 were hardly searched, and it was stopped before it was
complete. More of them may turn out to have a route.

Changes 1 and 6 were measured on all 72 steps. On the 31 without an exact ordinary route they matter more, not less: the right
order comes first in 2 of 27 today and in 22 with change 1, and one of today's two layer choices is right in 7 of 28.

### 8. Turn or pull out a flap that is already folded

On paper this is one motion: the flap turns about a point and the folds beside it move with it. No tool does it, and it came
up in 15 designs. Of the 29 flat steps that turn one flap about a point, 17 can be done with one to three ordinary folds, 8 of
them by unsinking the flap at its base and folding it again, through a shape no diagram draws. For 10 nothing was found.

A small search was tried on the same 29. Told only the flap, the point and the angle, it finds 15, 11 as its first answer. Told
which creases at the point change, it finds 26, though in 18 of those there was nothing left to find.

Taking the old fold back and making it again at the new angle does it for one of the 10. In six the paper can't lie flat with
just the old creases open: either more of the model is opened and folded again, or the old folds open while the new ones close.
Three open nothing.

How a person says which creases move is the open question. Picking the earlier fold is not enough: most of these steps open
only a part of what it folded. Settle it on worked examples, then prototype, before any engine work.

**Perhaps a smaller first version.** Four of the 10 only take an old pleat out: at every corner they turn about, three folds open
and one closes, which is a Swivel backwards. The closing fold's direction follows from the three, so a tool that pulls a pleat
out, the way Unsink takes a sink out, would need no angle from the person. Not tried.

### 9. Later

- **Collapse and Adjust order on a 3D step**: milestone 4 of `fold-tools-on-3d-steps.md`. Met in 11 designs, always with a
  way round.
- **A curl as one step.** 37 straight bends in 7 designs stand in for curls.
- **Paper that bends.** It is what stops all 13 designs that are still short of their last step. No pattern made of flat
  pieces gives those shapes, so it means a new kind of model. Leave it.

### Small fixes

- `TRANSVERSE_EPSILON` in `checks_spatial.rs` is finer than stored angles resolve to, so paper that only touches is refused
  as crossing itself. At `1e-7` two refused steps land and 62 designs replay with the same hashes.
- When a flat Collapse's order search runs out, the window says "These creases can't collapse as set."
- Rabbit ear's "Paper is in the way" points to a fourth-crease control that is not there.
- Repeat's refusal names a Collapse also when the step is an Import CP or Adjust order.
- Say between which layers an opening is, not only its number. The engine already returns them.
- Offer the place where a flap lies right against the layer it hangs from, under layers that stay. For the fold's own letter
  the search finds nothing, and for the other letter `FoldPlacementSearch::insert` (`fold/placements.rs`) drops it, because the
  fold reads the other way at its own join. Five steps in three designs were built by hand for it. The engine lands the place
  when it is named.
- Import CP: let the person say which paper stays still after a step, as Collapse does. Without it the model can come back
  tilted.
- Swivel says "It cannot swivel flat here. Pick other points" when only its second end is missing. Point to "Swivel there too",
  and keep that button in view.
- Unsink stops at "No sunk point here" and shows no Layers list when the flap is the top or bottom layer along the line:
  `sunk_points` in `compound/sink.rs` looks only for points hidden inside the model. The tool folds that flap once told which.
  Show the layers and offer each flap, as Open sink does. Today the way round is to pick the flap in Open sink first and then
  take Unsink; 5 of the 13 steps that Unsink solves need it.
- Take back one earlier fold or pleat and leave the rest as it is (M). Unfold swings other paper along, or folds more. It could
  be a Collapse filled in with the creases that step made.
- The click that says where a Squash's spine lands takes the bare pointer position (`aimSquash` in `useFoldCanvasVerbs.ts`), so
  an exact aim can't be hit: a little off is refused, further off is another fold. Snap it to corners, creases and edges.
- Adjust order keeps every crease a mountain or a valley, so it can't bring a flap from under to over. Say so.
- Rotate: "make this edge level". Precrease: a line at a typed angle.

### Possible engine bugs

- Collapse refuses with `import_3d_no_order` a pattern that Import CP lands. The cause is known: a pleat that ends inside the
  paper makes two faces meet across two lines in one plane, and the helper relations the search adds for that pair point both
  ways (`ContradictorySeeds` in `folding3d/order.rs`, foreseen in the comment on `above_in_plane` in `constraints.rs`).
  `ended` in `spatial/search.rs` then reports it as "no order exists". Import CP lands it because it reads unfolded creases
  as marks, where Collapse keeps them as borders between faces. Tested both ways: with the borders Import CP is refused as
  well, and with the earlier step's unfolded creases turned into marks Collapse lands. So the search should take the paper on
  both sides of an unfolded crease as one face.
- Swivel can refuse (`no_order`) the exact mirror image of a swivel it folds. `assign` in `compound/folded_swivel.rs` keeps the
  first way it finds of carrying the paper around the swivel. In the case found, that way drags along two thirds of the
  sheet on the mirrored side and has no layer order, and the next way is never tried. Trying further ways on a scratch copy
  folds the mirrored side and leaves the 36 swivels saved in the corpus as they are. With the other side already folded it
  still finds none, so that alone is not the whole fix.
- A swivel with both ends named can fail with `internal` where a refusal belongs: the paper that stays is in two parts
  (`compound/folded_swivel.rs`, `compound/swivel_hinge_end.rs`).

## Affected Areas

| Change | Where |
| --- | --- |
| 1 | `crates/oristudio-fold/src/{collapse.rs, import/hold.rs, import/spatial.rs, spatial/search.rs}`, `crates/oristudio-cp/src/folding3d/order.rs`, `crates/oristudio-fold-wasm/src/io/imports.rs`, `apps/web/src/fold/creaseCollapse/` |
| 2 | `crates/oristudio-cp/src/operations/native/{fold_propagation.rs, solve_fold_angles.rs}`, `crates/oristudio-fold/src/kernel.rs`, `apps/web/src/fold/creaseCollapse/` |
| 3, camera | `apps/web/src/fold/canvas/placed/foldPlacedViews.ts` |
| 3, outlines | `apps/web/src/paper3d/{folded3dModelReader.ts, spatialInkOwnership.ts, folded3dScene.ts}` |
| 4 | `apps/web/src/fold/tools/{foldStepBuilder.ts, topFlapSeed.ts, crossSection.ts}`, `apps/web/src/fold/orders/`, `crates/oristudio-fold-wasm/src/order_selection.rs` |
| 5 | `apps/web/src/fold/repeat/`, `apps/web/src/fold/creaseCollapse/` |
| 6 | `apps/web/src/fold/creaseCollapse/`, `apps/web/src/fold/tools/vertex/fanGeometry.ts`, `crates/oristudio-fold/src/collapse.rs` |
| 7 | `apps/web/src/fold/tools/{refusalNotice.ts, vertex/}`, `crates/oristudio-fold/src/compound/` |
| 8 | A new tool in `apps/web/src/fold/tools/` and `crates/oristudio-fold/src/compound/` |

## Checklist

- [x] 1. Collapse's window uses the still-layers rule on flat paper
- [x] 1. The 3D search takes the still layers as seeds, for Collapse and Import CP
- [ ] 2. Collapse works out the angles that follow from the typed ones
- [ ] 3. Zach's yes on the camera, then the view rule
- [ ] 3. One edge per line, in step pictures and the live view
- [ ] 4. Zach's yes on the side rule, then the side by the picked flap
- [ ] 4. Mark the flaps that can fold when the picked ones can't; leave out a flap the line only grazes
- [ ] 5. Repeat over a Collapse, mirrored and turned
- [ ] 6. Layers for Collapse's new creases
- [ ] 6. Offer the crease a corner is missing
- [ ] 7. Refusals name the fold that works, Petal and Rabbit ear first
- [ ] 7. Swivel a strip about the corner where its folded edges end
- [ ] 7. Rabbit ear through the stack
- [ ] 8. Worked examples of a turned flap, then a prototype
- [ ] Small fixes
