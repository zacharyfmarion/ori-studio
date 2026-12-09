# Fold examples

Five Ori Studio projects that show how the Fold workspace's petal fold,
swivel fold and crimp tools are used. Each was folded through the real tools
in a browser (clicks on the folded pane, keys, the tool window) and saved
with File ▸ Save, the native `.osf` project format. The petal fold's petal
steps and the whole swivel were folded again when those tools changed
(2026-10-12): the petal fold names its hinge by its two endpoints, and the
swivel is made by its edge. `swivel-on-edge.osf` was added the same day, for
the swivel whose creases meet on a folded edge, and `swivel-inside.osf` for
the inside swivel, its strip tucked between the layers. Since 2026-12-08 the
Swivel fold tool lays one line onto another (**Line onto line**): click the
line that moves, any crease or edge, then the line it lands on, and the tool
finds where the creases meet. It makes no swivel at a free point any more;
`swivel-fold.osf`, which holds two, still replays. Open one with File ▸
Open and the Fold workspace replays it. Step through the strip at the top to
see each step.

Every step's `note` field says which tool and which clicks made it. The Fold
workspace keeps notes but does not show them, so the click paths are repeated
below. Where the two differ, the clicks below are the current ones: since
2026-10-13 a valley, mountain, precrease or tuck takes only the top flap at
its line until more flaps are picked, so the kite creases of
`petal-fold.osf` need no chip pressed, where their notes still say to leave
out Flap 2.
`apps/web/src/fold/canvas/foldExampleFlows.wasm.test.tsx` makes the first
steps of `swivel-on-edge.osf` and `petal-fold.osf` afresh through the tools
with these clicks and checks each against the step the file stores.
`apps/web/src/fold/document/foldExamples.wasm.test.ts` opens each file the
way the app reads a project and replays every step through the real engine.
Every step must come back `ok`: none broken, locked or changed.

## Generated technique examples

Eight more projects, each a few folds chosen to reach what one check needs.
They are generated rather than folded by hand:
`apps/web/src/fold/document/foldTechniqueFixtures.wasm.test.ts` builds each
from its ops through the real engine and checks the committed file is
exactly what it builds (`FOLD_FIXTURES_WRITE=1` writes them again). Every
step's note says what it folds.

- `rabbit-ear-precreased.osf`: the diagonal and four corner bisectors precreased, then the two rabbit ears along them (the fish base), for a rabbit ear made through existing precreases and its Diagram marks.
- `squash-precreased-flap.osf`: a four-layer triangle precreased across its top flap, then that flap squashed twice from the same parent, once from each side of the precrease, for a squash that lands the same from either subdivision.
- `kite-outside-reverse.osf`: a kite folded in half, its point outside-reversed at the even opening (where the inside kind is infeasible), then outside-reversed again near its tip.
- `tuck-under-two-flaps.osf`: two bottom corners folded in on steep lines, then the top folded down and tucked under both corner flaps.
- `inside-reverse-nested-pairs.osf`: a square folded in half twice into two nested pairs, an inside reverse of the corner through both, and beside it a branch with an Import CP of the crease pattern written by hand: the control the reverse is checked against.
- `crimp-lines-meet-on-fold.osf`: a square folded in half, an inside crimp whose two lines meet on the folded edge, and its Import CP control as a branch beside it.
- `chain-fish-base-outside-reverse.osf`: the fish base of `rabbit-ear-precreased.osf`, folded in half, a point outside-reversed: a longer sequence chaining two techniques, replayed for identical results.
- `chain-tuck-turn-fold.osf`: the tuck of `tuck-under-two-flaps.osf`, turned over and folded in half, replayed the same way.
- `raise-flap-3d.osf`: 3D steps, for checking the folded pane in 3D by hand. Step 1 raises the square's right half to stand at 90° along x = 0.5. Three branches grow from it: the bottom left corner raised to 90° beside it (the file opens there, the pane in 3D, two flaps standing); the left half folded up flat against the standing half, which lays the model flat where the right half stood, so the frame is re-based (D5, `up: front`); and the standing half folded down flat onto the left, the book folded. Open it with File ▸ Open in the Fold workspace; step to card 1 and press ↓ to move between the branches. Every step is folded through the real engine, as the files above are.

Positions are as seen on the folded pane when the click is made. "Enter"
commits the fold the window previews; the window's own button does the same.

## petal-fold.osf: the preliminary base, then the bird base

1. **Valley fold** (V). Locate line **Axiom 2: point onto point**. Click the
   top-right corner, then the bottom-left corner. Press Enter. The square
   folds along its diagonal.
2. **Valley fold**, Axiom 2. Click the triangle's bottom-right corner, then
   its top-left corner. Press Enter. This leaves a small triangle of four
   layers.
3. **Squash fold**. Click anywhere on the top flap. Its spine lands on the
   hinge line by default. Press Enter. The flap opens into a square.
4. **Turn over** (Model group).
5. **Squash fold**. Click the flap now on top and press Enter. This is the
   preliminary base: a square with its open corner (the paper's four corners)
   at the bottom right and its closed point at the top left.
6. **Precrease** (P), **Axiom 3: edge onto edge**. Click the bottom edge,
   then the diagonal crease (the centre line). Two flaps lie at this line;
   under Layers only **Flap 1**, the top flap, is pressed, so only it folds.
   Press Enter. This is the first kite crease.
7. **Precrease**, Axiom 3. Click the right edge, then the centre line. Again
   only Flap 1 is pressed; press Enter. This is the second kite crease.
8. **Petal fold**. The window starts on **Select the hinge crease**; under
   **Hinge**, choose **Two endpoints** instead. Click where the first kite
   crease meets the left edge, then where the second meets the top edge:
   the hinge, drawn in the valley pen as you go. The fold creases the hinge
   itself, through the top layer only, so it needs no precrease. Then move
   the pointer below the hinge: the kite between the two kite creases lights
   up, with the hinge and the kite creases in their pens, and the window
   says the fold will crease the hinge. Click it, keep Direction Valley and
   press Enter.
9. **Turn over**.
10. **Precrease**, Axiom 3. Click the bottom edge, then the centre line, and
    press Enter. Only the top flap lies at this line.
11. **Precrease**, Axiom 3. Click the left edge, then the centre line, and
    press Enter.
12. **Petal fold**. Hinge stays on Two endpoints. Click where this side's
    two kite creases meet the flap's edges, then the kite below them, and
    press Enter. This is the bird base.

With a precrease through every layer along the hinge first (Precrease,
**Axiom 1: through two points**, the same two points), keep **Hinge crease**
and click that precrease instead: the fold then refolds it and creases
nothing itself. The bird base this file ends on has 20 faces rather than 24,
since each hinge is creased through the top layer alone.

## swivel-fold.osf: an edge swivelled onto a line, both ridges

The clicks below are the Swivel fold tool's until 2026-12-08. It now lays one
line onto another, its creases meeting on a folded edge, and makes no swivel
at a free point, so these two steps can no longer be made afresh; the file
still replays both branches as it always did.

A swivel as folders diagram it: *swivel this edge onto that line, pivoting
at this point*. You click where the creases meet, the edge to swing onto a
line and the line it lands on; the four creases are computed. They meet where the pivot sits
moved onto the line halfway between the edge and the line it lands on (one
of the two bisectors of the edge and that line), which the window draws as
a dot in place of the click. A rabbit ear is the swivel whose creases meet
at its triangle's incenter. The file precreases the diagonal, then has two
branches from it, one per ridge: the crease the paper rises along, folded
the other way from the other three. With step 2 on screen, switch between
them with the ↑ and ↓ beside "Branch 2 of 2" (the file opens on the last)
under the strip.

1. **Precrease** (P), **Axiom 2: point onto point**. Click the top-left
   corner, then the bottom-right corner. Press Enter. This is the diagonal
   from the bottom-left corner to the top-right, the line the edge will
   land on.
2. **Branch 1.** Take the **Swivel fold** tool. Hold Option (Alt on Windows
   and Linux) and click about four fifths of the way across and a third of
   the way up: where the creases meet. The point need not be a landmark,
   which is why it is placed with Option rather than snapped. The edges that
   can swing from there light up: the bottom edge and the right edge. Click
   the bottom edge, the edge to swing. The lines it can land on light up in
   its place: the diagonal precrease and the right edge, never the top edge,
   parallel to it. Point at the diagonal: the swivel is previewed before the
   click, and the click previews the same one: the dot where the creases
   meet, the four creases in their pens, where the edge lands on the
   diagonal in bold, and the paper that moves lit, the part that turns in
   place brightest. Both ridges land, so **Ridge** is offered and reads
   **Square to the edge**. Press Enter.
3. **Branch 2.** Click card 1 (the precrease) first, so that the next swivel
   starts a new branch. Make the same three clicks, then step **Ridge** with
   its › button to **Toward the edge’s end**: the paper rises along the
   crease to the bottom-right corner instead. Click the **Swivel fold**
   button. Enter would press › again while › has the focus.

Under **Lands on**, **Two points** names the line by two points clicked on
it instead of a crease or edge already there. A swivel stored by its rays
(the vertex and three points its creases run toward, the fourth computed,
and the paper that stays), as this file held before, still replays and
shows; the Swivel fold tool now makes a swivel by its edge.

## swivel-on-edge.osf: a squashed flap's edge swivelled onto the centre line

The classic swivel where the creases meet on a folded edge, after Abrashi's
"What is Swivel fold?" diagram. On a preliminary base with one flap squashed
into a kite, two valley folds meet at a point on the kite's upper-left edge.
One runs to the kite's right corner: the top layer folds up along it. The
other runs down to the bottom tip: the layers underneath swivel about the
tip, so the model's lower-left edge lies along the centre line. The kite's
upper-left edge unfolds where it is swivelled, and a third crease, a
mountain as seen from the front, lies along the second valley in the other
layer. The result is a
narrow triangle along the centre line at the bottom.

1. **Valley fold** (V), **Axiom 2: point onto point**. Click the bottom-left
   corner, then the top-right corner. The axiom moves the point clicked
   first; this file folds the other half, so press **Swap** (S) and the
   top-right half folds down onto the bottom-left. Press Enter. The square
   folds on its diagonal.
2. **Precrease** (P), Axiom 2. Click the bottom-right corner, then the
   top-left corner. Press Enter: the other diagonal, creased and unfolded.
   Each half of the triangle is one flap, its two layers joined by the
   fold, so every layer is creased.
3. **Inside reverse fold**, Axiom 2. Click the triangle's bottom-right
   corner, then its right-angled corner (bottom left). The corner folds in
   between the layers onto it. Press Enter.
4. **Inside reverse fold**, Axiom 2. Click the top corner, then the
   right-angled corner (bottom left). Press Enter. This is the preliminary
   base, its closed point the sheet's centre.
5. **Rotate** (Model group): ⅛ of a turn counterclockwise, so the open
   corner points down. Press Enter.
6. **Squash fold**. Click the front flap on the right and press Enter. The
   flap opens into a kite on the centre line.
7. **Swivel fold**, **Line onto line**. Click the model's lower-left edge,
   anywhere along it: the line that moves. The lines it can land on light
   up, the centre line among them. Click the centre line, the line it lands
   on. The window shows a dot where the creases meet, on the kite's
   upper-left edge, where the line halfway between the two crosses it, with
   the creases in their pens and the paper that moves lit. **Kind** offers
   Open and Inside, Open taken, and **Direction** Valley and Mountain,
   Valley taken: Mountain swings the edge behind onto the centre line
   instead. There is no Ridge: the ridge is the folded edge itself. Press
   Enter.

The stored step names the folded edge by `fold`, a point on it, in place of
a pivot and the paper that stays. An older build that does not know `fold`
locks the step rather than folding something else. Made today, the step
also stores `lineOntoLine: true` and lands the state the file stores; the
file's step, from before that key, replays as it always did.

## swivel-inside.osf: the same swivel, its strip tucked inside

Abrashi's figure 2, the closed or inside swivel. The same squashed flap and
the same three clicks as `swivel-on-edge.osf`, but the top layer's strip
folds under the rest of its layer, between the two layers, instead of up on
top. The line from where the creases meet to the kite's right corner is a
mountain now, and the whole line down to the bottom tip a valley. The
model's lower-left edge still lies along the centre line; the strip is out of
sight, and the line to the right corner is an edge with the right flap's
back showing below it.

1. to 6. As in `swivel-on-edge.osf`: the valley fold on the diagonal, the
   other diagonal precreased, the two inside reverse folds, Rotate ⅛ of a
   turn counterclockwise, and the squash of the front flap on the right.
7. **Swivel fold**, **Line onto line**. Click the model's lower-left edge,
   the line that moves, then the centre line, the line it lands on. The
   preview shows the open swivel. Both kinds fold flat here, so the window
   offers **Kind**: choose **Inside**. The preview redraws its creases: the
   line to the right corner in the mountain pen, the line to the bottom tip
   in the valley pen. Leave **Direction** on Valley and press Enter.

The stored step is `swivel-on-edge.osf`'s with `swivel: "inside"` added. An
open swivel stores no `swivel` and reads as it always did. A build from
before the inside swivel does not know `swivel`, so it locks the step rather
than folding it open.

## crimp.osf: the bird's-head crimp, inside and outside

1. **Valley fold**, Axiom 2. Click the top-left corner, then the bottom-left
   corner. Press Enter. This is the book fold: a strip two layers thick, 1
   wide and ½ tall, with the fold along its top.
2. **Crimp**. Choose **Free line** on the rail; it sets the First line, and
   the Second line is Free line by default. Click the top edge at its middle,
   then the bottom edge 7/10 of the way along. That is the first line, where
   the strip turns in. Click the top edge 8/10 of the way along, then the
   bottom edge straight below it. That is the second line, where the strip
   turns back out. The window says **Only the inside crimp fits here** and
   picks Kind **Inside**. Press Enter. The end turns down, its paper tucked
   between the layers: a bird's head.
3. **Branch 2.** Click card 1 (the book fold) first, so that the next crimp
   starts a new branch. Take **Crimp**. Draw the first line from the top
   edge 7/10 of the way along down to the bottom edge's middle, and the
   second from the top edge 8/10 of the way along straight down. With the
   first line leaning this way, only the outside crimp fits, so Kind is
   **Outside**. Press Enter. The end turns up, its paper wrapped round the
   outside of the strip.

The kind is usually forced by the lines (research §5.2). Lines leaning one
way take only the inside crimp, and lines leaning the other way take only the
outside crimp. Two lines square to the fold take both. Lines that close in on
each other near the strip take neither, and the window says to draw them
closer to parallel.

## Pleat and Squash on standing paper

- `pleat-on-standing-paper.osf` has two branches. In one the short strip stands and the pleat is on the table. In the other the long panel stands and the pleat is on it. Select the preceding Valley step to try the Pleat yourself. In Free line mode, locate the mountain at sheet height 0.65 and the valley at 0.85.
- `squash-on-standing-paper.osf` opens on a squashed upright pocket. Select its parent, face the back of the left flap and use Squash with its folded hinge. The material point (0.1, 0.9) is inside that flap. The other branches let you try the same squash on the table, with its wall held by the base, and with the base leaning at 105° into the closing flap.
- `squash-beside-raised-corner.osf` has the same two folds in both orders. Select the **90°** step just before the final Squash. Choose **Squash fold**, **Folded edge** and **Valley**. Click inside the small upper-right triangle in the folded view. The dashed crease starts at the blue vertex and ends at the edge of the flap. Press Enter. The opposite corner stays at 90°. The other branch squashes the same pocket first and raises the corner afterward.

## More fold tools on standing paper

- `compound-folds-on-standing-paper.osf` pairs each construction with two 90° setups. Try an inside or outside reverse, either crimp, a petal fold, a rabbit ear, and the free and folded-edge swivels. Select the step before a finished fold to try it on the upright panel or beside the raised corner.
- `pockets-on-standing-paper.osf` has a drawn squash hinge, a four-ply opening, both single-ended and paired valley-and-mountain swivels, and a tuck under two separate flaps.
- `sinks-on-standing-paper.osf` starts from the traditional square base. Each orientation has an open sink, its unsink, and a closed sink in each of the two available pockets. Select either 90° step to start from the unsunk point.
- `closed-squash-on-standing-paper.osf` opens a paper hat between its third and fourth layers. A corner of its brim stands at 90°. The final two branches show the two brim orders that leave room for it.
- `stacked-reverse-on-standing-paper.osf` has two independent, two-layer flaps with coincident tips. From the 90° step, bring the tip onto the middle with Inside reverse fold. The three branches show the upper flap alone, the lower flap alone, and both together.
