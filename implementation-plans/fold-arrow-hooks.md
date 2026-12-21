# Hooked fold arrows

## Goal

Fold steps brought into a diagram draw their fold arrows the way published
diagrams do, and a reader can hide an arrow's stretch behind the paper:

- **Valley arrows are hooked.** The line starts at the tail, loops round just
  behind it, crosses back beside it, and runs on to the tip. It is worked out
  from the two ends and the side it loops to, every time it is drawn: nothing
  else is stored, so dragging an end redraws the whole curve.
- **A mirrored pair loops the mirrored way.** Two arrows that mirror each
  other on the paper loop to mirrored sides; the mirror is broken only to keep
  them from crossing.
- **A rabbit ear has two arrows**, one for each piece of paper that turns on
  its own valley fold, each from a point on that piece to where that point
  lands in the folded result.
- **A mountain arrow hooks round the paper's free edge.** A U from the moving
  paper, out past its free edge farthest from the fold line, and back, its tip
  tucked just under that edge. The head is today's mountain head.
- **Behind: Dotted | Hidden.** A Layers row for a fold arrow with an end
  behind a flap. Hidden draws nothing under the paper: the arrow stops where
  it goes under, and its head sits there with its point tucked under, so the
  paper hides the point. Imported mountain hooks are laid Hidden.

Arrow ends stay where the engine puts them today: only the rabbit ear's two
arrows choose their own starting points. Saved diagrams keep the arrows they
have; new imports and a refresh get the new ones.

## Approach

### The rules, every round

Every rule agreed in review so far, with the steps of the external corpus that
set it, so none is lost between rounds. Steps are numbered as our corpus render
numbers them (a published diagram's own numbers differ). Quotes are from the
review. Sizes are at the canvas's 50 mm frame. Status:

- **built**: on this branch.
- **prototype**: on its own `claude/arrow-r4-*` or `claude/arrow-r5-*`
  branch, reviewed; merged in round 6.
- **round 6**: asked for in the round-5 review, being built.
- **open**: a call still to make.

The round sections after this one keep how each rule was built.

**Where an arrow goes**

- **Ends trace the paper that travels farthest** (round 2; built). At a
  corner, the tail is the corner and the head is where it lands: fish 2,
  angel 3, butterfly 9, chameleon 7, balloon-rabbit 5. For squashes:
  celebration-crane 18. Along a whole edge the engine's ends stay. Round 1's
  ends on the edges were turned down: "ive never seen a diagram where the end
  arrow is like right on the edge when folding an edge to an edge from square".
- **Flaps that share a tip each take the longest way** (round 3; built):
  lazy-susan 4, rose 5.
- **An arrow crosses where the paper travels farthest** (round 4; prototype
  `-travel`). It does not sit at the middle of the longest run between
  creases.
  - Cat 4: "it should follow the same principle and be closer to the right
    side where it can be longer".
  - Lily 47: "same rule of maximizing distance".
  - Also cat 34 (its U sat off to the left) and pumpkin 4.
  - The cause is the engine's grip: the middle of the longest run of the fold
    line between creases, at 70% of the reach (`grip()`). Where a crease cuts
    the line, that lands on a narrow sliver (cat 1, cat 4, sitting crane 1
    and 8).
- **Room before removal** (round 6). An arrow that would be long enough
  elsewhere on its flap moves there instead of being left out. Giraffe 11
  (and 10, 12, 13): "the arrow would be long enough if it was just higher up
  on the model so thats just a bug in the positioning of the arrow. same wiht
  Cat · step 4".
- **Mirrored folds draw mirror-image arrows.** Sides are built (round 1);
  fold-and-unfold sets are prototype `-unfold` (round 4); positions are
  round 6.
  - Two arrows that mirror take mirrored sides. The mirror breaks only to
    avoid a crossing (round 1).
  - Sitting crane 1–2: "these fold and unfold arrows should be symmetric but
    they are not".
  - Cat 1: "why are the two arrows not kind of symmetric?"
  - Envelope 6 (round 6): the two arrows of "valley fold on both sides" are
    3.8 and 7.6 mm long. Review: the two arrows should be mirror images,
    "root cause and fix".
- **Turned repeats keep their turn** (rounds 2–3; built). Three or more
  turned copies bow one way round, as a pinwheel, and two mirrored pairs make
  one turn. Fortune-teller 2 disliked mirroring "on some arbitrary axis".
  Also lazy-susan 4, rose 5 and rose 8.
- **Rabbit ears: two arrows, one per piece that turns, hooked** (round 1;
  built). Review: "i prefer the one on the right". That is four hooks, each
  loop outside its own edge, even on a bare sheet.
- **Points a fold brings together are circled, one arrow per pair**
  (round 3; built): angel 3, "showing the circles and the two arrows, one per
  circle".

**Keeping arrows readable**

- **A plain arc's ends are set in from corners** (round 3; built): 3 mm, at
  most a fifth of the arrow. Rabbit 1: "we shouldn't put the arrow right on
  the corner it should be offset for visibility if we are not doing the loop".
- **No end of a plain arc touches an edge** (round 6). The set-in takes the
  tail off the edge it starts on; it must not slide the tail along that edge.
  - Waterbomb 5: "the bottom edge of both arrows sits right on the edge, it
    should be offset so its not touching".
  - It covers reverse-fold arcs too. 5-petal-lily 3: "the arrow edge should
    be offset off the corner".
  - Loops, U's and circled points still start on their edge or point by
    design.
- **Heads stay off edges** (round 4; prototype `-edges`, agreed): about
  1.5 mm.
  - Sparrow 12: "the arrowhead is also really close to the edge which makes
    it read not as well".
  - Cat 20: "if the arrowhead was a little further to the right it would read
    better".
  - Rabbit 2.
  - Of the two clearances shown, review said "either looks good".
- **An arrow never lies along a line already drawn** (rounds 4–5; prototype
  `-travel`).
  - An arc whose two ends lie within 1.5 mm of one crease or edge, running
    within 10° of it, slides 1.5 mm off that line, toward the side it bows to.
  - Waterbomb 3: "would look better if it was offset a bit towards the
    direction of the curve (so the right in this case)".
  - Round 6: an arc that has to slide the other way flips its bow, so it
    bows away from the line it left. Pig 18: "flipping the arrows arc would
    fix that it is tangent / touching the centerline and look better (like
    reference diagram)".
  - Round 6: a move may not put an end on another line or against an edge
    (heart-card-2 11, seen in round 5).
  - Open: bird 18 stays on its line. Its tail is in a narrow tip, and its
    published diagram's arrow also runs along that line.
- **Small arrows are left out** (rounds 4–5; prototype `-small`). An arrow
  whose own drawn path is under 1.5 × the arrowhead (4.22 mm) is not drawn.
  - Panda 9: "if the distance that the paper would move is smaller than maybe
    1.5x the length of the arrowhead, the arrow should be ommitted
    altogether".
  - Giraffe 25: "based on our arrow hiding rule this arrow should be hidden".
  - The whole path counts, so loops and U's stay. Panda 31: "the rule should
    only applied if we are not looping...its basically just if the length of
    the whole path of the arrow is smaller than 1.5x of the arrow head".
  - Placement comes first (see "Room before removal"). Mirror-image arrows
    are therefore kept or left out together.

**Valley arrows**

- **The hook** (round 1; built): the one-cubic loop in "The curves" below,
  worked out from the two ends and a side.
- **A loop only from a tip folded straight across** (round 3; built).
  - Liked: fish 2, wallet 5, bird 8.
  - Drawn plain instead: bat 4, balloon-rabbit 5 and 10, angel 6, camel 11.
    Review: for a valley fold these should be "the simpler ones inside".
  - A loop starts on an edge, never inside a face (round 2).
- **A fold in half across a bare sheet is a plain arc** (round 1; built),
  except rabbit ears.

**Mountain arrows**

- **The mountain head stays as it is** (round 1).
- **The edge U goes round the free edge, square to the fold** (rounds 1–2;
  built). Cat 12 and chameleon 6 looked right. Angel 4 and 5-petal-lily 2
  were turned toward the fold.
- **For a tip, where it lands decides** (round 3; built).
  - Lands behind still paper, or on its outline: the U stands on the tip (the
    compact U, round 2).
  - Lands clear of it: the tip loop, dotted behind, its head where the tip
    lands (whale 4).
- **A corner that lands on paper gets the edge U, not a loop** (round 4,
  "A"; prototype `-edges`; review: "I like A").
  - Sparrow 4: "the loop just doesn't look nice, and the arrow being tangent
    to edge makes it not read well".
  - Rabbit 9: "the moutain loop shape looking ugly and arrowhead being right
    on the edge".
  - It replaces round 3c's in-sight loop on sparrow 4, cat 12 and rabbit 9.
    The flip rule still picks the side of a tip loop.
- **A short tip loop becomes a plain arc** (round 6). A tip loop under 15 mm
  is drawn as a plain mountain arc from the tip to where it lands. Whale 9:
  "M1: plain arc" (round 4: "the loop just looks bad here").
  - The same threshold also catches heart-envelope 20 and snail 33–34. Review
    has not looked at those two on their own.
- **A head tucks only under the paper it goes behind** (round 4; prototype
  `-behind`, agreed). Cat 37: "we should take into account what we are
  mountain folding behind and in front of". There the flap tucks in front of
  the tail.

**Fold and unfold**

- **Fold-and-unfold arrows follow the valley rules, as symmetric sets**
  (round 4; prototype `-unfold`, agreed): sitting crane 1–2, cat 1, and
  sparrow 8 ("did we not apply the changes to fold and unfold arrows?").
- **The fold-and-unfold loop's shape** (round 5; prototype `-unfold`), after a
  reference picture supplied in review.
  - The arrow starts on the tip itself and makes a small cap over it. It runs
    to where the tip lands and turns in a sharp V. It comes back on the outer
    side as its own curve, its head beside the cap.
  - Sitting crane 8 and crocodile 14: "the start of the arrow shaft should
    not be offset outside of the corner, and also the "back" arrow should not
    come back around so much , it should just finish to the right of the
    start of the shaft".
  - Sitting crane 8 (round 4): "id expect a loop and folded and unfold from
    the top for this step".
- **A there-and-back arrow turns short of the line it lands on** (round 5;
  prototype `-unfold`), unless a circle marks that exact point. Sitting crane
  7: "the turn of the there and back arrow should be offset from the edge
  (unless its connected to a circle showing the exact point)".
- **Arrows from a shared tip do not cross** (round 5; prototype `-unfold`).
  Each arrow keeps to its own half. Sparrow 3: "worse - why was it changed?
  please fix".

**Reverse folds**

- **From the tip, round the outside of the model** (round 4; prototype
  `-reverse`, agreed). Sparrow 17: "shown from the point at the top right and
  the arrow sweeping down the right side outside of the model". Also
  crocodile 22 and duck 6.
- **The usual bend, a little more to clear the model** (rounds 4–6).
  - Never bend an arc a lot to keep it off the model; overlap is fine.
    Waterbomb 4: "its okay if it overlaps".
  - The dotted parts of these arrows come in a later pass.
  - Round 6, pig 35: "allow for some increased bend to let the arc clear the
    model, but cap it so its not extreme". Ditto 23 hugs an edge the same
    way.
- **No arrow where it lies wholly on the model** (round 4; prototype
  `-reverse`). Lion 7: "if the entirety of the arrow is inside of the model
  (like the flap would be entirely encased as it is inside reversing), then
  lets just omit the arrows entirely". Also tiger 16.
  - Open: waterbomb 4 (and its twins) and chick 9. Review's "its okay if it
    overlaps" may mean these keep their arrows.
  - Open: jumping-frog 7, whose published diagram draws its arrows over the
    model.
- **Inside reverse folds use the valley arrow** (round 6). 5-petal-lily 3:
  "inside reverse folds use the valley arrow, not the mountain arrow".

**Fold lines**

- **A line shows more than one cycle of its dash** (round 4; prototype
  `-small`). Where a line is shorter, it runs on.
  - Star 3: "we want more than one cycle of the dash...if there is not
    enough room for that we should extend the line in one direction to show
    it".
  - Panda 9: "the line should be extended so we can see whether it is
    mountain or valley".
  - Pig 35 (round 6): "the crease isn't long enoguh so you can't tell if its
    mountain or valley".
- **Which way a line runs on** (round 6). It runs on equally past both ends,
  unless one end opens onto blank page and the other onto the model; then it
  runs on only past the end on blank page. Review: "extend it symmetrically
  on both sides instead of extending only one side until its long enough
  UNLESS one side is off the model and the other side is on the model, in
  which case only extendo nthe side that is off the model. Crow · step 18 is
  confusing because it does not do this".
- **A precreased segment's line is dotted across the rest of the sheet**
  (round 4; prototype `-small`, agreed). Panda 2: "if its a segment that is
  precreased, the rest of the line as it crosses the sheet should be dotted".

**Behind and dotted**

- **Behind means behind paper that stays still** (round 2; built): whale 3's
  rabbit ears, bat 4's head.
- **Tucks are dotted from where the arrow goes into the pocket** (rounds 2–3;
  built).
- **Behind: Dotted | Hidden** (round 1; built), a Layers row.

**Seen, not ruled on yet**

- Published diagrams place some arrows better than our grip:
  celebration-crane 18, santa 12, lucky-cat 10, panda 5. Review: "maybe this
  is out of scope" (round 2).
- Published diagrams draw plain arcs where we keep loops: ghost 32,
  sparrow 21, pig 3, seal 3, bird 8. Lazy-susan 4's pinwheel turns opposite
  to its published one.
- An independent read of ten whole diagrams (round 3) found these, still to
  fix:
  - panda 20/25's squash-behind arc runs across the face;
  - star 3's edge U is oversized on a narrow flap;
  - cat 11's fold in half drops into the cluttered base;
  - 5-petal-lily 44–51's loops are oversized on small pictures;
  - angel 8 loops though its mirror, angel 6, does not;
  - cat 37/38's U is unclear;
  - sitting-crane 31's head lands on a hanging flap.

### The curves (`lib/stepDiagram/hookedArrowGeometry.ts`, done)

Sizes are print millimetres, as an arrowhead's are, so a function takes the
caller's units to one ink: `project.ink` on a page, `INK_UNITS` on the
Annotate canvas, the hit test's own. `side` is the sign of `bend`: +1 loops
to the left of travel as the page shows it.

- Valley hook: one cubic. Frame: x from tail to tip, y to the side, L the
  length in mm. P0 = tail; P1 = tail + Lb·(−cos 12°, −sin 12°) with
  Lb = 0.85 + 0.138·min(L, 40); P2 = (−2.18, 2.0 + 0.44·L); P3 = tip.
- Mountain edge hook: two cubics, a U whose width is the chord and whose reach
  is 7.35 mm to its side (6.5 mm past the edge from ends laid about 0.85 mm
  inside it).

### The file (done)

- `hook?: true` on a valley or mountain arrow. Its side is the sign of
  `bend`. Edit Path bakes the hook into `path` and keeps `hook` and `bend`, so
  Reset Shape brings the hook back; the reader accepts `bend` beside `path`
  only on a hooked arrow.
- `behindLook?: 'hidden'` on a valley, mountain or fold-and-unfold arrow.
  Unsaid is dotted. Any other word is a newer build's.
- Both are written only when set, so a saved diagram is written as it was. An
  older build shows a hooked or hidden arrow as a newer build's mark.

### Annotate (hook look)

`ArrowShape` gains a third kind, the hook, and every switch over it handles
it: the compile to the `path-arrow` primitive (the curve worked out where the
page's ink is known), hit testing, a mark's reach, Edit Path's nodes, flips
(which negate `bend`, so the side follows), the carry. Reset Shape removes a
hooked arrow's `path`. A Shape row in the Layers inspector for valley and
mountain arrows, Arc | Hook, as the push arrow has.

### Annotate (Behind: Hidden)

The one painter every surface uses (`diagramPrimitiveShape`) skips hidden
stretches instead of dotting them. When the head's end is hidden, the head
moves to where the arrow goes under the paper, pointing along the curve there,
its point 0.7 mm under; the paper over that end (the faces `behindFlaps.ts`
reads) clips it. A Layers row in "In the folds", under Under, shown once an
end is Behind.

### Import rules (`diagram/fold/`)

After every action of a step has made its marks (`foldStepPicture.ts`,
`marksOn`), one pass over the step's arrows decides each look and side.

- **Hook or not.** A valley arrow is hooked unless: its tail is behind a flap;
  it is shorter than 5 mm (the canvas's 50 mm frame); its tail is circled; or
  the step folds a bare sheet (one layer everywhere) and moves at least 40% of
  it — a fold in half or along a diagonal, which diagrams draw as a plain arc.
  Fold-and-unfold arrows stay as they are.
- **Side.** Each side is scored: a loop or bow running into another mark (a
  head, an arrow, a push) or past the picture where the step number (its
  top-left) or the caption (below it) goes is ruled out first; then the side
  whose loop lies off the paper; then, for an arrow running sideways, the side
  that bows down; then today's side.
- **Mirrored pairs.** Two arrows whose ends mirror across one line take
  mirrored sides (opposite signs), the pair scored together; the mirror breaks
  only where mirrored sides would cross and another choice does not.
- **Rabbit ears.** Two grips per ear, read off the landed state as the ear's
  tip is today: for each leg from the ear's tip, a point on it and where that
  point lands. One ear in the step: the points where the triangle's incircle
  touches the legs (both land on one point). Two or more ears in the step: the
  middle of each leg. Two heads landing on one point each stop 0.6 mm short.
- **Mountain edge hooks.** From the fold line through the grip, out to where
  the moving paper as the viewer sees it ends: the hook is centred there along
  that edge, 4 mm wide (canvas frame), tail 1.0 mm and tip 0.7 mm inside the
  edge, reaching out past it; its tip is behind one layer, Hidden. It runs
  along the edge toward the longer stretch of it; mirrored pairs mirror. Where
  no edge is found, today's arc.

### Round 2: what the corpus pictures showed

Round 1 drew the rules above over every design in the external corpus, main
beside this branch. The review of those pictures changed these rules. Where a
rule below disagrees with one above, this one holds.

- **An arrow traces the paper that travels farthest.** A fold turns paper
  about its line, so the moving paper farthest from the line travels farthest.
  Read the moving paper as the viewer sees it (the stacks whose top layer, or
  bottom layer from the back, moves) and find its point farthest from the fold
  line; for a squash, the point the fold moves farthest between the two
  states.
  - At a corner: the tail is that corner and the head is where the fold lands
    it. This replaces a tail off to one side of a folded point, and a short
    arrow beside a corner that the moving paper reaches.
  - Along a whole edge (an edge of that outline lies at the farthest distance
    along its whole length): today's ends, set in from the edge. A tail is not
    put on an edge folded to an edge.
  - A fold of a bare sheet stays a plain arc, its ends by the same rule.
  - As built: paper within 3% of the farthest distance travels as far. As-far
    points close together are one corner (a blunt tip); joined by an edge
    longer than that share, a whole edge; apart, no one corner, and the
    engine's grip stays. A squash's whole edge turns rather than folds, so its
    arrow runs from the end that travels farthest. The engine's grip also stays
    where the corner would land more than a quarter of the paper's size off it
    (a page shrinks every picture on it to hold its farthest-reaching mark),
    and where two arrows of one step would start at one corner, such as a pair
    of flaps' common tip. The paper that moves is what the engine names or what
    the state after shows moved: the engine names one side of a rabbit ear.
- **A loop starts on an edge.** A valley arrow loops only when its tail sits on
  an edge of the moving paper: the paper's outline, or a layer's edge lying over
  other paper, never a crease. A tail inside a face is a plain arc. A tail at a
  corner loops round that corner, off the paper. Rabbit-ear arrows loop only
  where their tails lie on such an edge.
- **A mountain fold of a tip.** Where the line out from the fold leaves the
  moving paper at a corner, how far the tip goes picks the arrow. Either
  replaces the U, which slid along one edge beside the tip.
  - A short way behind, landing with still paper well beyond it: the arrow
    starts at that tip, rises just past it, loops back over it off the paper,
    and runs back across the paper to where the tip lands, its head there. Its
    stretch behind paper that stays still is dotted; past the paper it is solid
    again.
  - Across the model, as in folding it in half: the U stands on the tip, its
    tail on one edge just beside it and its head on the other, its middle
    square to the fold line. A long arrow there would cross the whole model
    dotted and say no more than the U does. Across means the tip's distance
    from the fold line is at least about 0.6 of the still paper's farthest
    reach on the other side; tune that on the corpus.
  - As built: the line runs square to the fold from the middle of the fold's
    whole stretch over the moving paper, not from the engine's grip, which can
    sit off to one side of a tip a crease splits down its middle.
  - As built, a tip a flap in front hides from the walk (owner, 2026-12-20):
    the stretch and the walk out from its middle count the moving paper
    whether the side sees it or not, so a flap that stays still in front of
    the moving paper no longer stops the walk short of the tip beyond it,
    which first left an edge U leaning 45° off the fold beside that flap. The
    tip itself must be a corner the side sees, and its angle and the edges
    either side of it are still read off the paper the side sees: a corner
    under paper that stays still is no tip, and the arrow keeps to the edge
    its grip's walk finds. Over the external corpus this changed three drawn
    steps, each from an edge U to the U on a tip, and no other drawn arrow;
    the tips it now finds under still layers it leaves alone.
  - A tip is a corner of at most a right angle (100°, for rounding). A wider
    corner, such as the 135° where two edges of a flap meet, keeps the U.
  - The dots start where the loop crosses the fold line, measured along the
    loop as each drawing draws it: the curl is a print size, so its share of
    the arrow changes with the size of the picture. Stored as `hook: 'tip'`;
    Annotate's Shape row shows it as Hook.
  - As built, Hook brings a tip loop back: on a mountain arrow whose ends lie
    farther apart than the U reaches (7.35 mm on the 50 mm frame, where a U
    would be wider than it is tall), Hook makes the tip loop; a shorter one
    gets the U. Every U the import lays is narrower (an edge U 4 mm, a U on a
    tip under 7.35 mm), and the tip loops it laid over the corpus run 6.2 to
    35 mm, so Arc then Hook gives back what the import laid, except the one
    under 7.35 mm, which comes back a U. A valley arrow's Hook is its loop.
  - As built, across: the share is the tip's distance from the fold line over
    the farthest the paper that stays still reaches past the line on its other
    side, in the state before the fold (`FOLDED_ACROSS`, 0.6). Over the
    external corpus it splits cleanly: eleven tips at 0.71 to 4.8 stand the U
    (eight before the walk counted hidden paper), sixteen at 0.07 to 0.5 keep
    the loop, none between, so 0.6 has needed no tuning yet.
  - The U on the tip is the edge U (`hook: true`) standing on the tip: its
    tail on one edge beside the tip, its tip 0.7 mm inside the other so its
    head goes under it, Hidden on a front view. Its chord runs square to the
    walk. It keeps the side it was laid with; it stands either way round. A
    tip too narrow for a U 2 mm wide there (under about 35°) keeps the loop;
    none in the corpus is.
  - As first built it was laid 4 mm wide at the 50 mm frame and drawn as the
    edge U is, its height a print size while its width was a share of the
    picture: on the corpus pages its feet were 1.7 to 2.6 mm apart and its
    far turn 3.4 to 5.9 mm past the tip, taller for its width than the
    owner's sketch, where the arch rises about as far as the feet are apart.
  - As built now, at its print size (owner, 2026-12-20): the U keeps the tip
    (`standsOn`, picture units; `from` and `to` stay its ends as the canvas
    draws them). Every drawing slides its ends along the lines from the tip
    through them to its print depth, where the arch rises above the tip as
    far as the ends lie apart: a right-angled tip's 2.78 mm deep, its ends
    4.57 mm apart. That counts the 0.7 mm its head sits inside its edge,
    which the sketch's c = R / (1 + 2·tan(θ/2)) leaves out (2.45 mm deep,
    4.9 mm apart, the head then on the edge). Its far turn stays at least
    3 mm past the tip (a 45° tip stands 4.35 mm deep). The import lays the
    ends at that depth on the frame, so the canvas draws them where they
    are, and a page at any size draws the same U. It stands on the tip only
    where both edges run straight as deep as a picture printed at a third of
    the frame slides the ends (`SMALLEST_PRINTED_PICTURE`), and no drawing
    slides them deeper; elsewhere it is laid as before, 4 mm wide, and drawn
    between its ends. Its stretch behind and the faces its head goes under
    are read along the U as each drawing draws it.
  - Editing it in Annotate: moving either end (a drag, a nudge, a snap)
    makes it a plain U between the ends the canvas showed. Moving, turning,
    flipping or mirroring it, a picture's carry and a step view's copy take
    the tip along, the ends put back at the print depth about it after a
    move that scales the picture. A spread carries the tip with the face
    under it and each end with its own, and the ends are put back about it
    the same way: every step pulled from Fold is drawn spread, so a first
    build that dropped the tip when a carry changed the U's shape at all lost
    it on every pulled step. Only a carry that takes the tip out of reach
    leaves a plain U. Arc drops the tip with the hook; Edit Path keeps it
    beside the path, so Reset Shape stands the U on it again. The file
    writes it only when set, on a mountain arrow's U; anywhere else it reads
    as a newer build's.
- **A mountain fold of an edge** keeps the U round the free edge, where its
  middle runs about square to the fold line, the way the paper moves. Where it
  would run well off that (an edge at 45° to the fold), the U leans the way
  that brings it closer, and turns toward the fold's direction when leaning is
  not enough, its ends still inside the paper. The U's that already run square
  to the fold do not change.
- **Behind means behind paper that stays still.** An end is drawn behind only
  paper that does not move in that fold. The flap's own other layers, folded
  over the point it lands, hide nothing of its way there. This holds for the
  engine's grip, the grips the import places, and a rabbit ear's.
  - As built for tucks (a valley or mountain fold landing `against` layers):
    the arrow is solid until it passes under the edge of the paper the flap
    is tucked under, and dotted from there. The import works out the pocket
    from the landed state: every place where paper that stays still lies over
    the moved flap, the flap's own layers never counted, joined into outlines
    and placed in the picture (`foldTuckPocket.ts`). The arrow stores it as
    `pocket`, and the painter dots the drawn arrow wherever it runs over those
    outlines (`tuckHiddenStretches`). Where its head lands in the pocket or
    within 1 mm of its rim, its last 6 mm, at most half of it, are dotted too,
    so the head goes in even where the grip lands on the pocket's edge, as
    when the tip lands on a point and only the flap's sides go under. A head
    that lands farther off has no such run, which would dot open paper. Two
    dotted stretches of one arrow nearer than 1.5 mm as printed are drawn as
    one, so a short arrow is not dotted, solid for a millimetre, then dotted
    again. A mountain tuck drawn as an edge hook or a tip loop keeps that
    look, and an arrow with no pocket draws as it did. The pocket is dropped
    once the Behind count at the arrow's tip is set by hand.
  - As built, a tuck's arrow ends in its pocket. Where a plain fold's arrow,
    from the corner that travels farthest or the engine's grip, would land its
    head more than 1 mm outside its pocket, it runs instead from the paper of
    the flap that goes in (`foldTuckTail.ts`): the flap as the picture draws
    it, each stack's top face cut by the fold line (`tuckFlap` on the mark
    plan's action). Its tail is the corner of that paper that travels
    farthest among those that go in, and failing one a point on its edges (of
    the points that travel as far, the middle of the longest stretch), so a
    loop still starts on an edge. A point goes in when the fold lands it in
    the pocket and the last 2 mm of the straight way there lie inside the
    pocket, off its rim. A corner of the flap's outline lands on the
    pocket's rim, the pocket being part of the landed flap, so the 2 mm are
    how far in the head lands from where its way goes under the paper over
    the pocket, measured as the import measures, a millimetre of a picture
    50 mm across. A way along the pocket's rim, as from an edge square to the
    fold line, never goes under that paper and does not count. Where nothing
    of the flap as drawn goes in, because the paper that goes in is hidden
    under other paper in the step's picture, the arrow stays, and keeps no
    head run. Mirrored and turned runs carry the flap through the same turn
    as the pocket (`foldRunCapture.ts`), and a moved arrow keeps the facts
    the turned-copy check reads.
- **Turned repeats keep their turn.** Three or more arrows of one step that are
  one arrow turned about a point, such as four corners folded to the middle,
  bow the same way round, a pinwheel. Only two arrows that mirror each other,
  and are not such a turn, take mirrored sides.
  - As built: a turn one arrow short is completed. Where three or more of a
    step's folds are one fold turned (each fold's line and the paper it moves,
    as the picture shows it, turned onto the next), and all their arrows but
    one are turned copies, that one is drawn as its neighbour's arrow turned:
    tail, head, side and look. Four folds sharing the corner that travels
    farthest keep the engine's grips, and those can turn three and mirror the
    fourth. The copy must be true to its own fold, its tail on the paper that
    fold moves and its head where the fold lands that tail; otherwise the
    arrow stays as it was. The fold check is the picture's
    (`foldStepPicture.ts`, `completedTurns`), before the looks lay the sides,
    on the moving paper the mark plan now says for each plain fold
    (`movingPaper`).

### Round 3: what the round-2 pictures showed

Round 2 was drawn over every design in the external corpus again, beside the
designer's own diagram of each step where one is kept. The owner's review of
those pictures changed these rules. Where a rule below disagrees with one
above, this one holds.

- **A mountain fold of a tip: where the tip lands decides.** Where the tip
  lands behind paper that stays still, or on that paper's outline as folding
  in half lands it, the U stands on the tip, however far the tip goes. Where
  it lands clear of that paper, where a reader would see it, the arrow runs
  from the tip to where it lands: the tip loop, dotted where it runs behind
  the paper that stays still and solid past it, its head where the tip lands.
  This replaces how far across the model the fold takes the tip
  (`FOLDED_ACROSS`), which gave short trips the loop and long ones the U.
  Measured over the external corpus: every tip loop round 2 laid lands behind
  paper (to within 0.1 mm), five of the eleven U's on a tip land 12 to 23 mm
  clear, and none lands between 1 and 12 mm clear.
  - A tip whose sides run too short for a U at its print size keeps a U on
    the tip, smaller, rather than a U on an edge beside it: the arrow belongs
    at the corner, where it is longest and its middle squarest to the fold.
  - As built: beside a tip, the mark plan says the point of the paper that
    stays still nearest where the fold lands it (`landsOff`), and nothing
    where it lands on that paper or its rim (`nearestStillPaper`). The
    picture measures the two apart in picture units: more than 1 mm at the
    50 mm frame (`CLEAR_OF_THE_PAPER`) and the arrow is the tip loop from the
    tip to where it lands; within that, the U stands on the tip where the
    tip's edges take it, as round 2 said. `FOLDED_ACROSS` and `shareAcross`
    are gone. The layer count where the tip lands (`hidden_image`,
    `landedUnderStill`) is not the test: for a tip that lands past the paper
    it counts where its way last passes behind the paper, which the loop
    needs for its dots, and it has no tolerance. That count missed a still
    flap in front of the moving paper: it read the flap's layer, found it
    still, and left those loops solid. It now reads the moving layer nearest
    the eye there (`tipGrip`).
  - Measured by the import's own geometry over the external corpus: five
    mountain arrows' tips land clear, 12.5 to 27.3 mm off the paper that
    stays still, and every other lands on it. Drawn again over all 112
    designs against round 2, 25 of 2196 steps changed, 33 arrows, each a
    mountain arrow of a tip, and nothing else: the five U's whose tips land
    clear became tip loops, dotted behind the paper that stays still; 18 tip
    loops became the U standing on the tip; 10 tip loops on short-sided tips
    became round 2's U laid between the tip's edges, not standing. Four tip
    loops stay: two 22.5° tips too narrow for a U, and two tips whose edges
    do not run back either side of the walk.
  - Not built: the smaller U on a short-sided tip. A U standing on a tip is
    drawn at one print size wherever it is drawn: every drawing slides its
    ends to the print depth and draws its arch 7.35 mm tall
    (`standingHookEnds`, `edgeHookCubics`), and the file keeps only the tip
    (`standsOn`). A smaller U needs its size kept: in the file, or read by
    every drawing off where its ends were laid, which a move that scales the
    picture undoes. This round changes neither the file nor how a standing U
    is drawn, so those ten tips (right angles whose edges run 4.6 to 7.2 mm
    deep at the frame, against the 8.35 mm the smallest print needs) keep
    round 2's U laid 4 mm wide between their edges, drawn at the edge U's
    height: on the small pictures late in a sequence, tall and narrow. The
    owner's call.
  - As built, the corner that travels farthest (owner, 2026-12-20): the step
    the sub-rule above was written for is not a short-sided tip. The walk out
    from the middle of the fold's stretch leaves its paper by the long edge
    about 5 mm short of a right-angled corner, so round 2 drew an edge U
    beside the corner. Where that walk finds no tip — it leaves the paper
    across an edge, or at a corner wider than 100° or hidden — the mark plan
    now takes as the tip the one corner of the paper that moves that travels
    farthest from the fold line (`farthestTip`, by a valley arrow's
    `farthestOf`, within 3%), where the side sees that corner and it is the
    far end of the paper the fold moves: no wider than 100°, one corner rather
    than a whole edge, and its foot on the fold line within the fold's
    stretch over that paper, short of its ends. The corner is read off all
    the paper that moves, seen or hidden, and must be the one the side sees:
    where paper that stays still hides it, the farthest point of only the
    paper the side sees is where the edge of the paper over it crosses, no
    corner of the paper at all, and the arrow keeps its edge U. Over the
    corpus that changes nothing, as the two readings pick the same corners
    there; it guards the picture, not a step of it. The walk out to it starts
    from its foot, so the U standing on it runs the longest way the paper
    travels, its middle square to the fold line. The plan says so
    (`farthest`). The picture takes that corner only as the U standing on it
    (`standsOnTip`). Where it lands clear of the paper that stays still, or
    no U stands on it either way round (a corner too narrow, or an edge
    running nearly square to the walk), the arrow keeps round 2's edge U
    where the grip's walk leaves the edge, and never loops (until the way a
    mountain loop turns, below). A long straight edge folded behind, as far
    all along it, keeps its edge U, and so does a corner the fold swings round
    the end of its line.
  - Measured over the external corpus: 60 mountain arrows are drawn as an
    edge U (70 U's, less the ten short-sided tips). Taking the corner nearest
    where the walk leaves would move 30 of them, ten of those off a whole
    edge folded behind, one with its corner as near as the step this was
    asked for. The corner that travels farthest moves 22, and no whole edge.
    Drawn beside round 3, 12 of the 22 read better at the corner: where the
    designer's own diagram of the step is kept and draws that fold, its arrow
    starts at or beside that corner. One was a toss-up, and nine read worse:
    every one of those the round-3 rule turned into a tip loop. The foot test
    leaves out seven of those ten (corners the fold swings round the end of
    its line, and two whose foot is the line's end). The picture leaves out
    the other three: two 22.5° corners no U fits, and one that lands 2.4 mm
    clear. Drawn again over all 112 designs against round 3, only those 12
    arrows changed, each now a U standing on the corner.
  - The way a mountain loop turns (owner, 2026-12-20, on a fold in half behind
    whose corner the loop above would have been drawn from): "If flipping the
    loop direction would result in the arrow not having to go behind the
    paper at all, do that". A tip loop's side is now scored, after its curl
    off the paper, by whether it goes behind no paper at all: past the fold —
    the perpendicular bisector of its ends, past which the paper stays still
    — none of its way over the paper but its head, and its tail under no flap
    (`inSight`, `tipLoopInSight`). Only then by keeping out of the step
    number's and the caption's room, which the page makes room for as it does
    for a loop, and by its body over the paper. Every tip loop the corpus drew
    in round 3 crosses the paper that stays still either way round, so the
    rule turns none of them; it decides where a loop runs along the outline
    of that paper.
  - So the corner that travels farthest is taken by a loop too, where no U
    stands on it and one way round goes behind no paper: as from a corner a
    fold in half takes along the outline of the paper that stays still. The
    plan now finds that corner whatever its foot (`farthestTip`), and says
    how a U is placed on it (`across`) only where its foot is within the
    fold's stretch, short of its ends. Elsewhere the arrow keeps the edge U,
    as before.
  - Not in the corpus: a long edge folded behind along a line a few degrees
    off it. Its far corner travels more than 3% farther than the near one,
    so it is the tip. Folding the square's top strip, 0.3 deep, along lines
    tilted off its edge, the U stands on that corner, at the end of the
    strip, from about 4°; nearer parallel, the edge runs too nearly square to
    the walk for a U to stand on the corner, and the arrow keeps its edge U.
    The owner's call.
- **A valley arrow loops only from a tip folded straight across.** A valley
  arrow is hooked only where all of these hold, beside round 2's rules: its
  tail is a tip of the paper that moves (a corner of at most a right angle,
  100° for rounding, on that paper's outline as the viewer sees it, with open
  page round it); the arrow runs within about 10° of the middle of the tip's
  angle, so the fold takes the tip straight across rather than along one of
  its edges; and the fold does not fold the model in half (the paper that
  moves is less than about 45% of the paper the picture draws). Every other
  valley arrow is a plain arc: a fold in half, a tip folded along one of its
  edges to a point farther along it, a corner wider than a right angle, a tail
  on an edge or inside a face.
  - Measured on the owner's picks: the loops he kept have tips of 90° to 95°,
    arrows within 2° of the tip's middle, and move 1% to 37% of the paper;
    each loop he turned down misses one test (13° to 23° off the tip's
    middle, a corner of 115° to 145°, or 48% to 50% of the paper). Over the
    external corpus about a quarter of round 2's valley loops stay.
  - As built (`foldArrowLooks.ts`, `mayHook`, rule 1). The tip is read off
    the stacks of the paper that moves (`flap`): the angle at the tail summed
    over the stacks that have a corner there (`cornerOf`), at most 100°; open
    page is at least 9 of 12 points 1 mm out round the outside of the corner,
    15° clear of either edge, off the paper the picture draws, so a hair of a
    lower layer along an edge is no paper beyond it; the arrow within 10° of
    the corner's middle; the stacks' area under 45% of the area of the
    paper the picture draws (`paperArea`, from its cells). A corner several
    flaps of the step share is plain too. The import's own numbers agree with
    those read off the pictures to a few degrees, with one exception: a
    corner the pictures read as 145° the import reads as a 45° tip lying
    over other paper, plain all the same, with no open page round it. Over
    the external corpus 209 of round 2's 755 valley loops stay and none is
    added; of the 546 dropped, 177 miss only the tip's middle, 66 only open
    page, 45 only the corner's width, 30 only the fold in half, 17 have their
    tail on an edge, and 211 miss more than one test. Moving the thresholds
    (95° to 105°, 40% to 50% of the paper) keeps 198 to 234. The owner's
    three loops stay exactly as round 2 drew them; no mountain arrow changes.
- **A plain arc's ends are set in.** An arc that does not loop does not sit on
  a corner or an edge: its tail is set in from them, inside the paper, and its
  head stops short of a corner it lands on, so both ends can be seen. About
  2 mm at the 50 mm frame, to tune on the corpus. Its bow goes over the paper
  where it can, not round the outside of the model.
  - As built (`foldArrowLooks.ts`, `setInEnds`, rule 1): 3 mm at the 50 mm
    frame, each end by at most a fifth of the arrow. Tuned by eye beside the
    designers' diagrams of the steps the owner picked, which set ends in by
    about 2 mm (the step he asked about) to about 10 mm; at 2 mm the four
    tails of a pinwheel crowd the point they share. The tail moves
    along the middle of its corner, or square in from its edge: the mark
    plan says the way in (`FoldArrowTail.inward`, the edges' normals at the
    tail turned toward their stack's middle), and a tuck's tail takes it from
    its flap's sides (`inwardFrom`). The head stops short along the arrow
    where it lands on the outline of the paper the picture draws (on that
    paper to within 0.1 mm, its edge within 0.5 mm), and lands where it
    points inside the paper or off it, on a circled point, or in a tuck's
    pocket. Mountain arrows and loops keep their ends. The bow needed no new
    rule: once an arrow is plain its side is scored as round 2 scores an
    arc's (`arcOverPaper`), over the paper first, and mirrored pairs and turns
    still take one side. Where both sides lie over the paper, a sideways
    arrow sags down as before, where designers often bow it up.
- **The longest way, also for flaps that share a tip.** Where several flaps of
  one step share the corner that travels farthest, such as four flaps whose
  tips meet at the centre, each arrow runs from that corner, set in along its
  own flap, to where the fold lands it, rather than from the engine's grip. A
  tail buried in paper never loops, so these are plain arcs. This replaces
  round 2's "where two arrows of one step would start at one corner … the
  engine's grip stays".
  - As built (`foldStepPicture.ts`): the exception is gone. A corner two or
    more arrows of the step start from is still found (`sharedCorners`), and
    marks its arrows plain; each runs from that corner, set in along the
    middle of its own flap's corner there, to where its fold lands it, its
    head set in as any plain arc's. The turn is still seen (`completedTurns`,
    `turnGroups`): four flaps whose tips meet at the middle, folded back out,
    give four tails standing 3 mm apart from the middle, each on its own
    flap, and four arcs bowed the same way round (engine test
    `foldArrowLoops.wasm.test.ts`). The two steps of the external corpus the
    owner named come out as one pinwheel, as their designers drew them.
  - Where flaps that share a tip land it together, from the round-3
    pictures: two arrows from one point to one point are a lens, one arrow
    drawn twice — both halves of a flap folded up to one point. Where the
    heads of two arrows that would share a tip land nearer each other than
    half the shorter of them (`LAND_TOGETHER`), each fold keeps its grip on
    its own flap, as round 2 did; flaps that fan out from the tip still run
    from it. Over the external corpus that is four steps, whose heads land
    within 0.3 of their length of each other; every other shared tip fans
    out, 0.9 of it and more apart.
- **Points a fold brings together are circled, one arrow per pair.** A step
  whose fold brings named points together (a point of the paper that moves
  onto a crease's end or a crossing of creases) circles both points of each
  pair and draws one arrow per pair, both pairs of a symmetric fold. Today
  only a fold whose line an axiom located circles anything, and a point onto
  point fold draws one pair. Investigate first: a step whose line was set by
  hand names no points, so circling its pairs means finding them; build only
  what the corpus shows designers circle.
  - As built: only the symmetric point-onto-point fold. A fold by Axiom 2
    whose paper has a mirror at right angles to the fold line, through the
    middle of the line's stretch across the paper, circles the two points'
    mirror images too and joins them with an arrow of their own, the two
    arrows laid as a mirrored pair (`foldMirrorPair.ts`). The mirror counts
    only where the paper the fold moves, and the paper that paper lands over,
    map onto themselves piece for piece with as many layers stacked, to a
    millionth of the sheet; the images must be paper the fold lands exactly
    on each other, as deep in its stack as the point each mirrors. A point on
    the mirror is its own image, so a corner folded to the middle or along a
    diagonal keeps one pair, and a precrease keeps its one pair and its one
    fold-and-unfold arrow. A fold in half keeps its one pair too: one that
    moves 45% of the paper the picture draws or more (`FOLDED_IN_HALF`, the
    share that keeps its arrow plain), such as a sheet folded in half by two
    corners, which designers seldom circle at all and which four circles and
    two arrows would say twice. Over the external corpus one step of its 123
    point-onto-point folds gains a pair, two flaps' top points folded down
    together.
  - Not built: the pairs a line set by hand brings together. Over the
    external corpus 1,144 of the 1,284 plain folds (89%) set their line by
    hand. A finder replaying each step with the engine reads their pairs
    exactly (765 steps bring a named point, or a point of an edge, onto a
    crossing, a crease's end or a corner), but designers rarely circle them:
    of the 543 of those steps with the designer's picture, 26 circle anything,
    and 31 of the 57 plain folds the designer circles have no pair it finds.
    No narrower rule agrees with designers in most of its steps. A pair
    landing on a crossing or a crease's end inside the paper, at most two
    pairs, the line not along a crease (239 steps), was checked against the
    designer on a seeded sample of 24: the same circles in 1, the landing
    alone circled in 2, no circles in 21. Only a point of an edge onto a named
    point (12 steps, 8 pictured): the same in 1, the landings alone in 1, a
    different pair in 2, none in 4. Designers circle for three reasons — a
    landing with nothing else to aim at (the landing alone), both points of a
    pair, or the two points a fold line runs through — and no kind of point
    separates the folds they circle from the corner-to-corner and
    corner-to-middle folds they leave bare. The best ratio found, a moving
    point that is not a corner of the paper that moves onto a crossing or a
    crease's end, at most two pairs (61 steps), has the designer circling
    anything in only 8 of its 38 pictured steps: a proposal for the owner,
    not a rule.
- **Turned repeats: two mirrored pairs make one turn.** Four folds that are
  one fold turned, whose arrows split two and two between turned and mirrored,
  are drawn as one turn, a pinwheel, as a turn one arrow short already is.
  - As built: `completedTurns` (`foldStepPicture.ts`) sorts a turn's arrows
    into halves of turned copies (`offTheTurn`). Where there are two halves of
    one size, the half the step's first fold is not in is redrawn as that
    fold's arrow turned onto each of its folds: the first fold's, as rule 3
    lays a turn tied between two sides on its first arrow's side. Only where
    every copy is true to its own fold (its tail on the paper that fold moves,
    its head the tail's mirror image in its line); otherwise the turn is left
    as it is. A turn one arrow short is completed as before. Over the external
    corpus this changes one step, four flaps round a centre folded out: its
    four arrows now turn one way, the other way from the designer's pinwheel,
    whose tails also start at the flaps' shared tip (the item on flaps that
    share a tip decides those). A split that alternates, each arrow mirrored to
    both its neighbours, has no two neighbours turned onto each other, so no
    turn is found and it is left as it is; the corpus has none.
- **A tuck's arrow moves into its pocket only where it keeps most of its
  length.** Where the arrow from the paper that goes in would be much shorter
  than the fold's own arrow (a stub, because the flap mostly swings
  elsewhere), the fold's own arrow stays, solid.
  - As built: the arrow from the paper that goes in replaces the fold's own
    only where it is longer than half of it (`keepsMostOfItsLength`,
    `MOST_OF_ITS_LENGTH` = 0.5, `foldTuckTail.ts`). Otherwise the fold's own
    arrow stays without its pocket: solid, nothing dotted over the pocket, its
    tip not sent behind. Of the 14 steps round 2 ran into their pockets, the
    three stubs (0.22 and 0.39 of the fold's own arrow) go back; every arrow
    the owner kept is 0.77 of it or more. A step the owner turned down, and
    its mirror twin, keep their arrows into their pockets, at 1.11 of their
    own: an arrow along the top of a strip whose own runs across its middle.
    No measure of how much of the flap goes in tells them from the kept ones
    (a kept step has less of its flap in its pocket), and the designer draws
    no tuck there at all, which is a question of whether the fold has a
    pocket rather than where its arrow runs: left open. A fold none of whose
    flap as drawn goes in keeps its arrow and its dots, as before.

Not in round 3: a squash arrow placed across the middle of its flap, the
arrow of an inside reverse fold, arrowheads, pushes, fold-and-unfold arrows.

## Affected Areas

- `apps/web/src/lib/stepDiagram/` — the curves; the painter
  (`DiagramPrimitives.tsx`), `stepDiagramGeometry.ts`, `markReach.ts`.
- `apps/web/src/diagram/document/` — the two fields.
- `apps/web/src/diagram/annotate/` — `annotationModel.ts` (ArrowShape, flips,
  Reset Shape), `annotationPrimitives.tsx`, `annotationHit.ts`,
  `annotationPath.ts`, `behindFlaps.ts`, `useStepAnnotations.ts`.
- `apps/web/src/components/diagram/` — `DiagramLayers.tsx` (Shape row),
  `DiagramBehindControls.tsx` (Behind row).
- `apps/web/src/diagram/fold/` — `foldStepPicture.ts`, `foldStepMarkPlan.ts`,
  and a new module for the step's arrow looks.
- Locales (8) and analytics for the two rows.

## Checklist

- [x] Hook curves, pinned to the measured table
- [x] File fields `hook` and `behindLook`, round-trip tests
- [x] Hook look in Annotate: shape kind, painter, hit test, reach, Edit Path, flips, Reset Shape
- [x] Shape row (Arc | Hook) in Layers, with analytics and locales
- [x] Behind: Hidden in the painter, the head tucked and clipped
- [x] Behind row (Dotted | Hidden) in Layers, with analytics and locales
- [x] Import: hook or not, sides, mirrored pairs
- [x] Import: rabbit ears' two arrows per ear
- [x] Import: mountain edge hooks, Hidden
- [ ] Lint, typecheck, unit tests, i18n check
- [ ] Browser check on the dev server
- [x] Before/after diagrams over the external corpus (round 1)

Round 2:

- [x] Rabbit ears: an arrow goes behind only paper that stays still
- [x] Ends at the paper that travels farthest (valley folds, squashes); loops start on an edge
- [x] Mountain folds: the tip loop; the U square to the fold
- [x] Mountain folds across the model: the U on the tip
- [x] Behind counts only paper that stays still (engine grip and import grips)
- [x] Tucks: dotted from the pocket's edge, the head always going in
- [x] Turned repeats keep their turn
- [x] A turn one arrow short is completed: the odd arrow drawn as its neighbour's, turned
- [x] The U on a tip at its print size: the tip kept (`standsOn`), Annotate and the file
- [x] Hook brings back a tip loop on a mountain arrow longer than a U is tall
- [x] A tip a flap in front hides from the walk: the walk from the middle of the fold's whole stretch over the moving paper
- [x] Tucks end in their pocket: the head run only at the pocket; an arrow that lands off it runs from the flap's paper that goes in; near dotted stretches join
- [x] Before/after diagrams over the external corpus (round 2)

Round 3:

- [x] Mountain folds of a tip: the U where the tip lands behind paper, the tip loop where it lands clear; a short-sided tip keeps a smaller U (not built: see As built)
- [x] Valley arrows loop only from a tip folded straight across, never on a fold in half
- [x] Plain arcs' ends set in from corners and edges; bow over the paper
- [x] Flaps that share a tip: each arrow from that tip, set in along its own flap
- [x] Points a fold brings together circled, one arrow per pair (investigate first)
- [x] Two mirrored pairs of one turn drawn as one pinwheel
- [x] A tuck's arrow moves into its pocket only where it keeps most of its length
- [x] A mountain fold of a corner past where the walk leaves: the U stands on the corner that travels farthest
- [x] A mountain loop turns the way that goes behind no paper, where one way does; a corner no U stands on takes such a loop
- [ ] Before/after diagrams over the external corpus (round 3)

Rounds 4–5 (prototypes, each on its own branch, reviewed on corpus pictures):

- [x] Heads off edges; a corner that lands on paper gets the edge U (`claude/arrow-r5-edges`)
- [x] An arrow crosses where the paper travels farthest, and slides off a line it lies along (`claude/arrow-r5-travel`)
- [x] Fold-and-unfold arrows follow the valley rules as symmetric sets; the loop's shape; the turn short of the line; no crossing from a shared tip (`claude/arrow-r5-unfold`)
- [x] Reverse folds from the tip, at the usual bend; no arrow when it lies wholly on the model (`claude/arrow-r5-reverse`)
- [x] A head tucks only under the paper it goes behind (`claude/arrow-r4-behind`)
- [x] Small arrows left out by their whole drawn path; short lines run on; a precreased segment dotted across the sheet (`claude/arrow-r5-small`)

Round 6:

- [ ] Merge the six prototypes onto this branch and take out their prototype-only switches
- [ ] A short tip loop becomes a plain arc
- [ ] No end of a plain arc touches an edge or corner, reverse folds included
- [ ] An arc that slides off a line bows away from it; a move never lands an end on another line or an edge
- [ ] Room before removal: arrows placed where the paper travels farthest before the small-arrow test (giraffe 10–13, cat 4)
- [ ] Mirror-image arrows for mirrored folds (envelope 6), with the root cause
- [ ] Reverse folds: a capped extra bend to clear the model; inside reverse folds use the valley arrow
- [ ] Short lines run on equally past both ends, or only past the end on blank page
- [ ] Before/after pictures of every example in "The rules, every round"
- [ ] Lint, typecheck, unit tests, i18n check; browser check; `npm run diagram-corpus`
