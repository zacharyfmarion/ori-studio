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
- **Behind: Dotted | Hidden.** A Layers row for a fold arrow that goes under
  a flap. Hidden draws nothing under the paper: the arrow stops where
  it goes under, and its head sits there with its point tucked under, so the
  paper hides the point. Imported mountain hooks are laid Hidden.

Arrow ends stay where the engine puts them today: only the rabbit ear's two
arrows choose their own starting points. Saved diagrams keep the arrows they
have, through a refresh too while the fold is unchanged; new imports get the new
ones, and so does a step whose fold changed once it is refreshed.

## Approach

### The rules, every round

Every rule agreed in review so far, with the steps of the external corpus that
set it, so none is lost between rounds. Steps are numbered as our corpus render
numbers them (a published diagram's own numbers differ). Quotes are from the
review. Sizes are at the canvas's 50 mm frame. Status:

- **built**: on this branch. The round-4 and round-5 prototypes (their own
  `claude/arrow-r4-*` and `claude/arrow-r5-*` branches, reviewed) and the
  rules the round-5 review asked for were merged here in round 6.
- **open**: a call still to make. Each says what the build draws there now.
- **to build**: agreed in review, or a pick of mine on the review page that
  he did not object to; being built in the round named.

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
- **An arrow crosses where the paper travels farthest** (round 4; built). It
  does not sit at the middle of the longest run between creases.
  - Cat 4: "it should follow the same principle and be closer to the right
    side where it can be longer".
  - Lily 47: "same rule of maximizing distance".
  - Also cat 34 (its U sat off to the left) and pumpkin 4.
  - The cause is the engine's grip: the middle of the longest run of the fold
    line between creases, at 70% of the reach (`grip()`). Where a crease cuts
    the line, that lands on a narrow sliver (cat 1, cat 4, sitting crane 1
    and 8).
- **Room before removal** (round 6; built). An arrow that would be long enough
  elsewhere on its flap moves there instead of being left out. Giraffe 11
  (and 10, 12, 13): "the arrow would be long enough if it was just higher up
  on the model so thats just a bug in the positioning of the arrow. same wiht
  Cat · step 4".
  - Out-of-reach corners (round 6b; built). Where the paper's farthest corner
    lands out of reach, the arrow takes room where the paper whose landing is
    within reach travels farthest, before it is left out: giraffe 22 is drawn.
- **Mirrored folds draw mirror-image arrows** (built). Sides are round 1's,
  fold-and-unfold sets round 4's, and positions round 6's.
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
  - Heads aimed where the corners land (round 7; built). Wallet 5's four
    loops keep their turn, but each head points at where its corner lands
    and stops short of the lines there, as round 5 drew them; round 6 left
    each head 2 mm to the side (round-6 page, my plan, not objected to).
    Built so: a turn's heads move together back along their own arrows by
    one distance; wallet 5 draws its four heads at their corners again.
- **Rabbit ears: two arrows, one per piece that turns, hooked** (round 1;
  built). Review: "i prefer the one on the right". That is four hooks, each
  loop outside its own edge, even on a bare sheet.
  - Rabbit-ear tails (round 6b; built). A fold drawn with others in one step
    keeps every fact its tail is set in by, so whale 3's four tails are set in
    off the square's edge, not on it.
  - Open: whale 3's four arcs now bow the other way round.
- **Points a fold brings together are circled, one arrow per pair**
  (round 3; built): angel 3, "showing the circles and the two arrows, one per
  circle".
  - Lines set by hand (round 7; built). Angel 3's line was set by hand,
    not found by its points, so it still draws one loop and no circles. The
    points are found for a hand-set line too, where the fold brings a corner
    onto a crease's end or a crossing (round-6 page, my pick, not objected
    to). Built so: angel 3 draws two circled pairs, an arrow each; lucky-cat
    9 gains its second arrow the same way. The fold lands a point of an edge
    of the moving paper, not only a corner, within 1e-6 of a crossing or a
    crease end on the still paper; an edge some line already places is left
    bare.
- **An arrow starts on its circled point** (round 9; built). Step 3 of one of
  his own models: "if there is a specific point to point with circles, the
  start of the shaft should be on the circle not offset". Nothing slides such
  an end or mirrors it off its circle, and it goes in from its point only
  inside the circle's ring, which the stroke still starts on: as far as takes
  a there-and-back arrow's head off an edge the point is on. Beside a corner
  that head lies just off the paper.
- **A mountain fold loops, whether or not its points are circled** (round 11;
  built). One circled point folded behind onto another drew an arc from the
  one to the other, dotted from the fold line on: "the dotted changes in the
  middle which doesn't make sense because the whole fold is behind - it just be
  the top loop with the tip hidden". It takes the loop any mountain fold does,
  one for each flap however many pairs of points are on it, and the circles say
  which points meet.
  - It stands where the same line's loop does with no point named. Looked for
    from the named point, the way out can miss the paper that moves, or meet it
    only under paper that stays, and the arc came back.
  - A point that moves along an edge has the loop right over it. A corner at
    the end of the edge that moves does not: a sheet folded in half keeps its
    loop over the middle of the edge.
  - It keeps off the circles: on a circled corner it turns toward the corner's
    middle by up to 25°, so its ends come down either side, and round an edge
    that ends at one it stops short.
  - Where the picture shows none of the paper that moves there is no edge to
    loop over, and the arrow still runs from circle to circle, dotted.
- **A loop stands on the paper's edge, never along a crease** (round 11;
  built). Where creases end at the spot a mountain fold's loop goes round, it
  was laid along one of them and leaned over. It now takes the paper's own
  edge there, for every mountain fold.

**Keeping arrows readable**

- **A plain arc's ends are set in from corners** (round 3; built): 3 mm, at
  most a fifth of the arrow. Rabbit 1: "we shouldn't put the arrow right on
  the corner it should be offset for visibility if we are not doing the loop".
- **No end of a plain arc touches an edge** (round 6; built). The set-in takes
  the tail off the edge it starts on; it must not slide the tail along that
  edge.
  - Waterbomb 5: "the bottom edge of both arrows sits right on the edge, it
    should be offset so its not touching".
  - It covered reverse-fold arcs too, after 5-petal-lily 3 (round 5): "the
    arrow edge should be offset off the corner". Round 7 takes a reverse
    fold's tail out of it; only its head stays off the corner it lands on
    (see "Reverse folds: the tail on the edge that swings").
  - Loops, U's and circled points still start on their edge or point by
    design.
- **Tails off lines** (round 6b; built). A plain arc's tail within 1.5 mm of
  a crease or a fold line moves off it, along its way in or sideways, to the
  nearest spot 1.5 mm clear within 3 mm, else 0.75 mm clear, else it stays:
  heart-card-2 8's tail 1.5 mm off the middle crease, sitting crane 2's and
  angel 1's 0.8 mm off the line they started on.
- **Heads stay off edges** (round 4; built, agreed): about 1.5 mm.
  - Sparrow 12: "the arrowhead is also really close to the edge which makes
    it read not as well".
  - Cat 20: "if the arrowhead was a little further to the right it would read
    better".
  - Rabbit 2.
  - Of the two clearances shown, review said "either looks good".
  - Every kind (round 6b; built). Every head — valley, mountain, reverse,
    squash and unfold arrows, and a fold-and-unfold arrow's return head
    beside its tail — keeps 1.5 mm clear of every edge, crease and fold line
    at the 50 mm frame, and 0.5 mm as a 30 mm page prints it where a move
    allows (rules 11 and 12), judged on the arrow as every other rule has
    moved it. Now off their lines: sparrow 8, giraffe 10, panda 1 and 2,
    5-petal-lily 3, lazy-susan 10 and 11, rose 5, sitting crane 2.
  - A head is never moved off the paper it lands on (round 7; built).
    If nothing on that paper clears it, it stays where it was. Leviathan
    17's head moved 4 mm, off the model, and no longer showed where it
    lands; review of that plan: "worse agree". Built so: leviathan 17's
    head stays where it lands. A move may cross only an edge the tip lands
    by, within its 1.5 mm. Where this meets the reverse folds' tails, the
    heads stay where they land too: traditional-frog 29's two heads on the
    legs' edges (the reverse branch alone had moved them 3.7 mm out beside
    the legs), phoenix 13's at the point the corners meet, elephant 11's on
    the end of its line.
  - Heads that touch at the frame (round 7; not built). Fox 6's outer barb
    meets the flap's right edge and its arc's bow runs along that edge;
    skull-advanced 35's return head crosses the flap's right edge. Both are
    fixed at the 50 mm frame; checking each step at its own print size
    waits (round-6 page, my pick, not objected to). Nothing changed for
    either: both arrows draw as round 6b did (fox 6's line runs on as the
    run-on rules now draw it).
  - Seen and left (round 7): tulip 18, "eh looks fine to me", and skull 1,
    "looks fine". Tulip 18's plan to draw its pair as published is dropped.
  - Open: sitting crane 7's return heads are clear at the frame but 0.34 mm
    from the edge at its 29.6 mm print; celebration-crane 18's head left the
    mountain line but touches the thin crease beside it. Where the bow cap
    returns an arc to an arc's own bow inside the model (bird 18 and 19,
    crow 16, lion 13, sitting crane 14, shark 13, traditional-frog 29), its
    head lands in a narrow tip no move clears, and stays there.
- **An arrow never lies along a line already drawn** (rounds 4–6; built).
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
  - Slides never left on a line (round 6b; built). An arc on a line tries
    slides of 1.5, 2, 2.5 and 3 mm, each way, and takes the first that leaves
    its tail and head 1.5 mm clear of every other line, no stretch along one;
    failing that, the one whose ends lie farthest from the lines, at least
    0.5 mm. A line a move only slides an end along does not count.
    Heart-card-2 16 and snowflake 61 now slide off their creases (1.5 and
    3 mm).
  - Open: bird 18 stays on its line. Its tail is in a narrow tip, and its
    published diagram's arrow also runs along that line. The build draws it
    on its line at an arc's own bow, 0.134 (rule 10 finds no raise that
    clears the edge without crossing the outline more), its tail 0.8 mm off
    the middle crease, its head on the narrow tip, where no move of 2.5 mm
    clears it.
- **Small arrows are left out** (rounds 4–5; built). An arrow whose own drawn
  path is under 1.5 × the arrowhead (4.22 mm) is not drawn.
  - Panda 9: "if the distance that the paper would move is smaller than maybe
    1.5x the length of the arrowhead, the arrow should be ommitted
    altogether".
  - Giraffe 25: "based on our arrow hiding rule this arrow should be hidden".
  - The whole path counts, so loops and U's stay. Panda 31: "the rule should
    only applied if we are not looping...its basically just if the length of
    the whole path of the arrow is smaller than 1.5x of the arrow head".
  - Placement comes first (see "Room before removal"). Mirror-image arrows
    are therefore kept or left out together.
  - Set-ins never drop an arrow (round 6b; withdrawn in round 7). An arrow
    its set-in would take under 4.22 mm was laid again with its tail set in
    only as deep as keeps it 4.22 mm. That drew arrows that are nearly all
    head: sparrow 14, dragon-advanced 24, ghost 12, santa 7, snake 19 and
    panda 10. Chicken 16, giraffe 25 and squirrel 22 stayed out.
  - A slightly higher cut, measured as drawn (round 7; built). Sparrow 14
    (4.3 mm before its set-in): "hmm yeah arrow should be hidden, maybe
    slighly more than 1.5x?". Dragon v2 (dragon-advanced) 24: "arrow should
    be hidden here". Ghost 12: "arrrow should be hidden here". No arrow is
    laid again; an arrow whose drawn path, after every move, is under the
    cut is left out. The same rule decides the arrows that are nearly all
    head, gained and lost alike; each one it newly hides is shown for
    review. Measured as drawn, 1.5 × the head already hides all three, so
    the cut stays at 1.5 × (4.22 mm). The branch first drew it at 1.75 ×
    (4.92 mm); asked which to keep, review answered "Keep 1.5×". Built so:
    sparrow 14 (4.1 mm as drawn), dragon-advanced 24 and ghost 12 (3.3 mm)
    draw their lines alone, as do santa 7, snake 19 and panda 10. The test
    reads each arrow as finally drawn, an inside reverse fold's from its
    tip, so crocodile 32 and 35 keep theirs, and giraffe 25 (4.5 mm) and
    squirrel 22 (7.8 mm) are drawn again. Giraffe 25 is drawn against its
    round-5 note because from the tip it now measures over the cut; where
    its head may sit is the round-7 page's question. Over the corpus the cut
    leaves out 20 arrows round 6b drew, in 17 steps; chameleon 10's and
    squid 15's pairs, which round 5 drew and which read, are among them.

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
  "A"; built; review: "I like A").
  - Sparrow 4: "the loop just doesn't look nice, and the arrow being tangent
    to edge makes it not read well".
  - Rabbit 9: "the moutain loop shape looking ugly and arrowhead being right
    on the edge".
  - It replaces round 3c's in-sight loop on sparrow 4, cat 12 and rabbit 9.
    The flip rule still picks the side of a tip loop.
- **A short tip loop becomes a plain arc** (round 6; built). A tip loop under
  15 mm is drawn as a plain mountain arc from the tip to where it lands.
  Whale 9: "M1: plain arc" (round 4: "the loop just looks bad here").
  - Tucks keep their loop (round 6b; built). A tuck keeps its loop over its
    tip however near the tip lands; only a fold that tucks nothing becomes a
    plain arc. The build draws heart-envelope 20 and snail 33–34 as loops
    again, their heads in their pockets.
  - It bows round the outside, to the side with less of it over the paper
    (round 8), where it took the side its undrawn loop would have.
- **A tip loop is drawn as a valley fold's loop is** (round 8; built, for
  review): one bowed stroke from a small loop over the tip, where it was a
  round cap and a nearly straight body. Angel 4: "the loop looks bad still on
  this one - i thought we fixed the curve, it looks nice in other places".
  Its head, its dotted stretch and its tail on the tip stay.
- **A head tucks only under the paper it goes behind** (round 4; built,
  agreed). Cat 37: "we should take into account what we are
  mountain folding behind and in front of". There the flap tucks in front of
  the tail.

**Fold and unfold**

- **Fold-and-unfold arrows follow the valley rules, as symmetric sets**
  (round 4; built, agreed): sitting crane 1–2, cat 1, and
  sparrow 8 ("did we not apply the changes to fold and unfold arrows?").
- **The fold-and-unfold loop's shape** (round 5; built), after a reference
  picture supplied in review.
  - The arrow starts on the tip itself and makes a small cap over it. It runs
    to where the tip lands and turns in a sharp V. It comes back on the outer
    side as its own curve, its head beside the cap.
  - Sitting crane 8 and crocodile 14: "the start of the arrow shaft should
    not be offset outside of the corner, and also the "back" arrow should not
    come back around so much , it should just finish to the right of the
    start of the shaft".
  - Sitting crane 8 (round 4): "id expect a loop and folded and unfold from
    the top for this step".
  - The loop drawn after the reference pictures (round 7; built). Round
    6 draws the outgoing stroke as the mountain tip loop: a 4.4 mm round
    cap, then a nearly straight body, with a long return ending well past
    the tip. Sitting crane 8: "the path looks bad, like the loop is not nice
    looking, can you please go back and look at the references [...] and
    make the loop look more like that. If an extra control point is
    necessary that is okay but ideally we could do it with as few as
    possible". 5-petal-lily 44, a valley hook: "that loop looks pretty
    good".
  - The reference's 36 looped fold-and-unfold arrows (medians): a small
    narrow loop, 3.35 mm along its stroke, turning 133°, that crosses back
    over its own start beside the tail; a gentle bow, 0.19 of the chord at
    0.23 of the way, to a sharp V; the return on the outer side, bowed 0.11
    at its middle, its head 5.6 mm beside the tail and 1.8 mm past it. The
    valley hook's own medians are close (3.7 mm, 136°, 0.25 at 0.16).
  - To build: the outgoing stroke as the valley hook's one cubic, fitted to
    those medians, and the return refit to them. The mountain tip loop keeps
    its shape (until round 8). Built so (`unfoldLoopCubic`, `unfoldReturnCubic`): sitting
    crane 8 and crocodile 14 draw the narrow loop and a return bowed 0.11,
    its head 5.6 mm beside the tail and 1.8 mm past it; 5-petal-lily 44's
    valley hook is unchanged.
  - Vase 2's return (round 7; not built for vase 2). Its return runs 1–2 mm
    outside the left edge for about 25 mm; a return that would run along an
    edge is drawn tighter, keeping the agreed placement (round-6 page, my
    pick, not objected to). Rule 12's tight return is built (a return within
    1 mm and 10° of an edge for over 3 mm, at prints 0.6 to 1.2 of the
    frame, is drawn beside its arrow), but it does not take vase 2, which
    draws exactly as round 6b did.
- **A there-and-back arrow turns short of the line it lands on** (round 5;
  built), unless a circle marks that exact point. Sitting crane 7: "the turn
  of the there and back arrow should be offset from the edge (unless its
  connected to a circle showing the exact point)".
- **Arrows from a shared tip do not cross** (round 5; built).
  Each arrow keeps to its own half. Sparrow 3: "worse - why was it changed?
  please fix".

**Reverse folds**

- **From the tip, round the outside of the model** (round 4; built, agreed).
  Sparrow 17: "shown from the point at the top right and the arrow sweeping
  down the right side outside of the model". Also crocodile 22 and duck 6.
- **The tail on the edge that swings** (round 7; built). Round 6 set a
  reverse fold's tail in 3 mm and on until clear of edges, so 5-petal-lily
  3's tail sits 5 mm inside the right corner and duck 10's 2.5 mm below the
  neck's tip. Review: "for inside reverse folds, i dont think we want the
  start of the shaft to be inside the paper, because it makes it look like
  a valley fold. we want it on the edge (like the edge on the side that is
  swinging). Duck · step 10 is a good example of where the old one had the
  right path starting from the corner, but it should be a valley
  arrowhead".
  - An inside reverse fold's arrow starts on the flap that swings, at its
    tip, as round 5 drew duck 10, never set in. Its head keeps round 6's
    offset off the corner it lands on, and the valley head.
  - Also traditional-frog 33 (each arm's tail, set in 2 mm, left a stub),
    celebration-crane 39, sparrow 17, crocodile 22, duck 6, pig 35 and
    crow 18.
  - Outside reverse folds were not named: the build lists the ones whose
    tails sit inside the paper, for review, and leaves them.
  - Outside reverse folds too (round 8; built, for review). Sparrow 5:
    "outside reverse fold should have same arrow treatment as inside reverse
    fold - so in this case the arrow should start at the tbottom right corner
    and be outside the model as it travels up the right hand side". Its arrow
    starts on the tip that swings and is the valley arrow from either side.
  - A reverse fold's arrow follows its tip however far off the paper it lands
    (round 8; built, for review). The limit on that, a quarter of the paper's
    size, was why sparrow 5's arrow sat in the middle of its flap; it still
    holds for every other fold.
  - Built so: all 90 inside reverse folds' arrows over the corpus start on
    their tips, and no later rule moves a tail. 5-petal-lily 3 starts on
    the right corner, duck 10 on the neck's tip, traditional-frog 33 on each
    arm's tip. Hummingbird 22 is the exception: its arrow was too short, and
    room before removal draws it from where its paper travels farthest, an
    edge, not a tip.
- **The usual bend, a little more to clear the model** (rounds 4–6; built).
  - Never bend an arc a lot to keep it off the model; overlap is fine.
    Waterbomb 4: "its okay if it overlaps".
  - The dotted parts of these arrows come in a later pass.
  - Round 6, pig 35: "allow for some increased bend to let the arc clear the
    model, but cap it so its not extreme". Ditto 23 hugs an edge the same
    way.
  - The bow cap (round 6b; built). A plain arc that runs along an edge is
    raised only through the same steps, 0.144 to the cap 0.25, to a bow that
    runs along no edge and crosses the paper's outline no more often than
    its own; failing that it bows the other way where the side rules allow;
    failing both it keeps its bow over the edge. Bat 4 and sunglasses 1 drop
    from 0.36 to 0.134, dog 3 from 0.30 to 0.174, angel 6 from 0.24 to
    0.134.
  - The crossing test counts layer edges (round 7; built). Rhinoceros
    16's arc was raised to 0.25 and runs out over the small diamond's corner
    and along its edge, because the test counted only the paper's outline.
    Review of that plan: "agree worse for right reason". Built so: rhinoceros
    16's arc keeps its own bow inside the diamond.
  - A reverse fold keeps its own bend (round 7; built). Traditional-frog
    29's leg arrows lost the 0.24 bow that swung them round the thin legs:
    the edge rule for plain arcs refused it. A reverse fold's arrow keeps
    its own bend rule, up to 0.25 to clear the model (round-6 page, my plan,
    not objected to). Built so: they bow 0.234 round the legs again, but
    their heads stay on the legs' edges, where they land; no head leaves the
    paper it lands on, and round 5 drew them out beside the legs.
- **No arrow where it lies wholly on the model** (round 4; built). Lion 7:
  "if the entirety of the arrow is inside of the model (like the flap would
  be entirely encased as it is inside reversing), then lets just omit the
  arrows entirely". Also tiger 16.
  - Open: waterbomb 4 (and its twins) and chick 9. Review's "its okay if it
    overlaps" may mean these keep their arrows. The build draws their lines
    only, no arrow, as round 5 did.
  - Open: jumping-frog 7, whose published diagram draws its arrows over the
    model. The build draws its line only.
- **Inside reverse folds use the valley arrow** (round 6; built).
  5-petal-lily 3: "inside reverse folds use the valley arrow, not the
  mountain arrow".

**Fold lines**

- **A line shows more than one cycle of its dash** (round 4; built). Where a
  line is shorter, it runs on.
  - Star 3: "we want more than one cycle of the dash...if there is not
    enough room for that we should extend the line in one direction to show
    it".
  - Panda 9: "the line should be extended so we can see whether it is
    mountain or valley".
  - Pig 35 (round 6): "the crease isn't long enoguh so you can't tell if its
    mountain or valley".
- **Which way a line runs on** (round 6; built). It runs on equally past both
  ends, unless one end opens onto blank page and the other onto the model;
  then it runs on only past the end on blank page. Review: "extend it
  symmetrically on both sides instead of extending only one side until its
  long enough UNLESS one side is off the model and the other side is on the
  model, in which case only extendo nthe side that is off the model. Crow ·
  step 18 is confusing because it does not do this".
  - Built (round 6b): crow 18 and pig 35 now run on past their end on blank
    page only, across their own reverse fold's arc.
  - The run-on crosses its own arrow (round 6b; built). A line's own fold's
    arrows no longer stop its run-on, nor do the step number's corner and the
    caption's band; the run keeps 1.5 mm from every arrowhead as the page
    draws it, its own fold's too. A line whose ends have less room together
    than it needs runs on as far as they go: kissing-lips 16's mirrored pair
    now shows two whole cycles. A line whose arrow is left out runs on as any
    line: giraffe 25's runs on equally past both ends.
  - Strict sides and arrows that give way (round 7; built, but two of its
    three named steps are not as asked).
    - Leviathan 20: "the crease line isn't long enough for me to tell
      whether its mountain or valley - it should be extended like in round 5
      , but for bto hthe top and bottom crease". Each line's own U's head
      sits just past its end on blank page, and the run keeps 1.5 mm from
      every head, so round 6 runs each 1.3 mm onto the model instead.
    - Celebration crane 39: "the line extenion is on the wrong side - it
      should be extended up and left because there is no model behind that
      part". Its arrow sits at the end on blank page, so the end on the
      model took the rest.
    - Frog (traditional-frog) 33: "both sides on the mountain line should be
      equally extended". Both ends open alike, but its arrow's head cut one
      end short and the other took the rest.
    - The rule: where one end opens onto blank page, the line runs on past
      that end only, never onto the model; where both ends are alike, it
      runs on equally past both. No end hands its share to the other. A
      head in the way gives way: the heads keep off the stretch a short
      line needs, as off any line. A U's head, which no rule moves, is
      passed beside, as round 5 passed leviathan 20's, never crossed.
    - Built so: celebration-crane 39's line runs on only up and left, onto
      blank page, the 0.5 mm it lacks; its arrow's head moved 2.2 mm out of
      the way. A head keeps off the stretch only on the paper it lands on:
      where clearing a stretch would take it off that paper, it stays.
    - Not as asked, as the lines branch drew them and the merge keeps them:
      leviathan 20's bottom line runs on 5.8 mm past its end on blank page,
      beside its U's head, but the top line does not run on at all. By the
      marks, the top U's head lies about 0.25 mm from the top line's path
      (the bottom one 0.47 mm), inside the 0.4 mm the drawing keeps from a
      head, so the run stops short of it, and nothing moves a U's head.
      Traditional-frog 33's lines no longer hand one end's share to the
      other (6.0 mm past one end before), but they still run on unequally:
      0.1 mm past the end by the arm's head, which did not give way, and
      2.4 mm past the other.
  - An end is open only if the page stays blank (round 7; built).
    Whether an end opens onto blank page was read 0.5 mm past it, so
    styracosaurus 30's 2 mm gap counted, and its run-on crossed the gap onto
    the model. An end is open only where the page is blank all along the
    stretch the line would run on past it (round-6 page, my pick; built
    without a new file field). Built so: styracosaurus 30's line runs on
    past its open end only, no longer across the gap onto the model.
  - Dash, dot, dash (round 7; built). Kissing-lips 16's two lines and
    crow 23's, run on to two cycles, put their dots exactly on their own
    ends, under the edges, so they read as valley lines. Where a dot would
    land on an end, the pattern is centred on a dot instead: dash, dot,
    dash, 5.6 mm long (round-6 page, my pick, not objected to). Built so:
    kissing-lips 16's and crow 23's lines start and end with a dash; a
    line cut short by a head runs on until a dash sits on each of its ends.
- **A precreased segment's line is dotted across the rest of the sheet**
  (round 4; built, agreed). Panda 2: "if its a segment that is
  precreased, the rest of the line as it crosses the sheet should be dotted".
  - Segment precreases cross their segment (round 6b; built). A precrease
    that creases a fifth of its line or more creases a segment, and its arrow
    crosses the line within that segment, on the side whose drawn path does:
    panda 2's arrow bows up across the creased upper half.
  - High on the flap (round 7; built). Giraffe 10 and 12 crease a
    segment, yet each arrow still runs from the bottom tip, off the creased
    part: giraffe 11's review asks for it "higher up". Their arrows cross
    the creased segment high on the flap, as giraffe 10's published picture
    does (round-6 page, my plan, not objected to). Built so: each draws a
    small fold-and-unfold arrow across the middle of its creased segment.
  - The nearest corner that crosses (round 7; built). Dragon-advanced 7
    starts from the bottom corners, so it draws two 33 mm arrows whose
    returns lie almost on top of each other. Its arrows start from the
    nearest corner whose way crosses the segment, small near the crease, as
    published; panda 2 keeps its agreed arrow (round-6 page, my pick, not
    objected to). Built so: dragon-advanced 7 draws two small arrows from
    the top corners. Manta-ray 25's pair, creased in the narrow strip at the
    bottom, is now left out, its dashed lines alone; round 6b drew two loops
    across the whole model.

**Behind and dotted**

- **Behind means behind paper that stays still** (round 2; built): whale 3's
  rabbit ears, bat 4's head.
- **Tucks are dotted from where the arrow goes into the pocket** (rounds 2–3;
  built).
- **Behind: Dotted | Hidden** (round 1; built), a Layers row.

**Seen, not ruled on yet**

- Published diagrams place some arrows better than our grip:
  celebration-crane 18, santa 12, lucky-cat 10, panda 5. Review: "maybe this
  is out of scope" (round 2). The build draws a tip loop from the tip to
  where it lands in santa 12, lucky-cat 10 and panda 5 (round 3), and moves
  celebration-crane 18's squash arc off its line the other way, bowed away
  from it (round 6).
- Published diagrams draw plain arcs where we keep loops: ghost 32,
  sparrow 21, pig 3, seal 3, bird 8. Lazy-susan 4's pinwheel turns opposite
  to its published one. The build still loops all five, and turns
  lazy-susan 4 as before, its four tails 0.7 mm farther in.
- An independent read of ten whole diagrams (round 3) found these, still to
  fix. What the build draws now follows each.
  - panda 20/25's squash-behind arc runs across the face: still a plain
    mountain arc across it;
  - star 3's edge U is oversized on a narrow flap: still the 4 mm edge U;
  - cat 11's fold in half drops into the cluttered base: the same plain arc,
    its tail 1 mm farther in;
  - 5-petal-lily 44–51's loops are oversized on small pictures: 44, 46, 48,
    49 and 51 still loop; 45, 47 and 50 are plain arcs, 45 now bowed the
    other way off its line (round 6);
  - angel 8 loops though its mirror, angel 6, does not: still so, angel 6's
    plain arc bowed 0.24 off the edge and its tail 1 mm farther in;
  - cat 37/38's U is unclear: still the U standing on the tip;
  - sitting-crane 31's head lands on a hanging flap: unchanged.

### The curves (`lib/stepDiagram/hookedArrowGeometry.ts`, done)

Sizes are print millimetres, as an arrowhead's are, so a function takes the
caller's units to one ink: `project.ink` on a page, `INK_UNITS` on the
Annotate canvas, the hit test's own. `side` is the sign of `bend`: +1 loops
to the left of travel as the page shows it.

- Valley hook: one cubic. Frame: x from tail to tip, y to the side, L the
  length in mm. P0 = tail; P1 = tail + Lb·(−cos 12°, −sin 12°) with
  Lb = 0.85 + 0.138·min(L, 40); P2 = (−2.18, 2.0 + 0.44·L); P3 = tip.
- Mountain tip loop: the valley hook's cubic (round 8).
- Mountain edge hook: one cubic (round 10), a U whose width w is the chord and
  whose reach, over the chord's middle, is 7.35 mm to its side (6.5 mm past the
  edge from ends laid about 0.85 mm inside it). P0 = tail;
  P1 = (−2.2 − 0.1·w, h1); P2 = (w + 0.9 + 0.1·w, h2); P3 = tip, with h1 and h2
  such that it reaches 7.35 mm, and turns back, at its parameter
  0.5 + 0.3 / (w + 2): 7.7 and 11.7 mm for a U 4 mm wide.

### The file (done)

- `hook?: true` on a valley or mountain arrow. Its side is the sign of
  `bend`. Edit Path bakes the hook into `path` and keeps `hook` and `bend`, so
  Reset Shape brings the hook back; the reader accepts `bend` beside `path`
  only on a hooked arrow.
- `under?: { from?, to?, hidden?: true }` on a mark that goes under the paper
  (`arrow-depth.md`): how many flaps at its tail and at its tip, and whether
  what is under them is left out, on a valley, mountain or fold-and-unfold
  arrow. In place of this change's first `behindLook` and `pocket`, which the
  reader still takes.
- Both are written only when set, so a saved diagram is written as it was. An
  older build keeps a hooked or hidden arrow as a newer build's mark and does
  not draw it; its Layers pane says so.

### Annotate (hook look)

`ArrowShape` gains a third kind, the hook, and every switch over it handles
it: the compile to the `path-arrow` primitive (the curve worked out where the
page's ink is known), hit testing, a mark's reach, Edit Path's nodes, flips
(which negate `bend`, so the side follows), the carry. Reset Shape removes a
hooked arrow's `path`. A Shape row in the Layers inspector for valley,
mountain and fold-and-unfold arrows, Arc | Hook, as the push arrow has. A
hooked fold-and-unfold arrow's return is worked out in one place
(`hookedArrowReturn`, the curve the painter draws), which the hit test, Edit
Path and a short line's run-on read.

### Annotate (Behind: Hidden)

The one painter every surface uses (`diagramPrimitiveShape`) skips hidden
stretches instead of dotting them. When the head's end is hidden, the head
moves to where the arrow goes under the paper, pointing along the curve there,
its point 0.7 mm under; the flap whose edge it goes under (`headCover`,
`markDepth.ts`) clips it, so only the point goes under. A head that stops
within a millimetre of a flap runs on to that edge. A Layers row in "In the
folds", shown once the arrow's Tail Depth or Tip Depth is above 0.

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
    and placed in the picture (`foldTuckPocket.ts`). The arrow's tip goes
    under the flaps that dot it most nearly where it runs over those outlines
    (`foldArrowUnder.ts`, `arrow-depth.md`). A head that lands on the pocket's
    edge, or stops within 1 mm of it, goes in under it, as when the tip lands
    on a point and only the flap's sides go under. Two dotted stretches of one
    arrow nearer than half a millimetre are drawn as one. A mountain tuck
    drawn as an edge hook or a tip loop keeps that look, and an arrow with no
    pocket draws as it did.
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
    (`standingHookEnds`, `edgeHookCubic`), and the file keeps only the tip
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

### Round 6: what the round-5 pictures showed

The owner's review of the round-5 prototypes' pictures asked for the rules
below. The six prototypes were merged (`claude/arrow-r6-combined`), and four
branches built the rules on that merge, each drawn over all 112 designs of
the external corpus against it — `claude/arrow-r6-ends` (the first three
rules), `-place` (the next two), `-reverse` and `-lines` — then merged here
in that order. Where a rule below disagrees with one above, this one holds.
Sizes are at the 50 mm frame.

- **A short tip loop becomes a plain arc.** Whale 9: "M1: plain arc".
  - As built (`foldArrowLooks.ts`, `laidFoldArrows`, rule 5): a mountain
    arrow laid as a tip loop whose tip lands less than 15 mm from where it
    was (`SHORTEST_TIP_LOOP`) is laid instead as a plain mountain arc from the
    tip to where it lands. Its tail is set in 3 mm along the middle of the
    tip, at most a fifth of the arrow (`setInOnItsWay`), and goes on in clear
    of the edges as every plain arc's does (the next rule). It is bowed 0.134
    on the side its loop was laid on among the step's other arrows, and kept
    there (`plainTip`): it joins no turn or mirrored pair. It is dotted where
    it runs behind paper that stays still, as any mountain arc is, and a
    tuck keeps its pocket.
  - Measured over the external corpus: five arrows in four steps — whale 9,
    heart-envelope 20 (two) and snail 33 and 34, whose arcs then run along
    an edge and are bowed 0.24 (rule 10).
  - Open: heart-envelope 20 and snail 33–34 are tucks, small on their
    pictures, and read worse as arcs than as their loops. Round 3 keeps a
    mountain tuck laid as a tip loop in that look; leaving tucks out of this
    rule would leave whale 9 the only arc it draws.
- **No end of a plain arc touches an edge or a corner, reverse folds
  included.** Waterbomb 5: "the bottom edge of both arrows sits right on the
  edge, it should be offset so its not touching". 5-petal-lily 3: "the arrow
  edge should be offset off the corner".
  - As built (`keptClear`, `clearance`, `tailWay`, rule 1): once every other
    rule has placed a plain arc — a valley arc, a mountain arc from the
    corner that travels farthest or from a short tip loop, a fold-and-unfold
    drawn plain, a reverse fold's arc — its tail goes on in the way it was
    set in (`TailWay`: along the middle of its corner, inside the paper that
    moves, or square in from its edge), 0.1 mm at a time (`TAIL_STEP`), until
    it is 1.5 mm clear (`TAIL_CLEARANCE`, the clearance heads keep) of every
    edge and corner the viewer sees: where the paper the picture draws ends,
    read on six rings round it out to 1.5 mm (`CLEARANCE_RINGS`), and the
    edges among the picture's lines, layers lying over other paper
    included. It stays on the paper that moves, and goes no deeper than a
    quarter of the arrow from where the tail was (`MOST_TAIL_SET_IN`), or
    the 3 mm set-in where that is more; where the paper is too narrow, it
    stops where it is clearest. An edge within 10° of
    its way in is not counted (`ALONG_A_LINE`): going on along it gains
    nothing. This runs last, after rule 11, so every head stays where the
    rules put it. Loops, U's, circled points and tucks' heads keep their
    ends, and a tail with no way in (inside a face, an arc a squash draws
    plain) stays. `setInEnds` takes the lines to keep clear of as an optional
    last argument.
  - A reverse fold's arc chooses its bend and its head from its tail as set
    in 3 mm, and its tail goes on in last, in the same pass as every plain
    arc's (decided in the merge). Going on in before the bend search widened
    the stretch by the tail that the search does not judge (rule 8) by the
    extra depth, so a lower bend passed: the two arcs of each of three
    triangles (ditto 4, sanbou-box 7, witch-hat-bookmark 5) fell from 0.144
    to 0.134, their heads onto the triangle's edges, and ditto 27 and 33 fell
    from 0.194 to 0.134. The cost: near its tail the drawn arc can come
    nearer the model than 1 mm, by about half the extra depth.
  - Measured over the external corpus: 515 tails in 426 steps went on in on
    the ends branch (383 valley, 130 fold-and-unfold, 2 mountain arrows) —
    380 by up to 1 mm, 34 by 1–2 mm, 17 by 2–3 mm, 84 by more, at most
    4.75 mm — and no head moved. In the merge, 65 reverse folds' arcs in 55
    steps also go on in past their 3 mm set-in, by 0.2 to 4.7 mm, their
    bends and heads as the reverse branch drew them.
  - Open: whale 9's 22.6° tip cannot hold a tail 1.5 mm clear within a
    quarter of its 8.7 mm arrow (that needs 7.65 mm in), so its tail sits
    about 0.4 mm under the top edge. Sparrow 14's arrow is left out: going on
    in takes it under 4.22 mm. The quarter of the arrow is the builder's
    number, not the review's.
- **An arc moved off a line bows away from it, and no move puts an end on
  another line.** Pig 18: "flipping the arrows arc would fix that it is
  tangent / touching the centerline and look better (like reference
  diagram)". Heart-card-2 11 (round 5).
  - As built (`offTheLines`, rule 9): a plain arc, not a reverse fold's,
    whose two ends lie within 1.5 mm of one crease, edge or step line
    (`ON_A_LINE`), its chord within 10° of it, still moves whole, square to
    the line, toward its bow first, until both ends are 1.5 mm clear
    (`CLEAR_OF_A_LINE`). Where it moves the other way, its bow flips to the
    side it moved to. A move is not made, and the other way is tried, where
    it brings the tail within 1.5 mm of another line the page shows — a tail
    already that near may move if it comes no nearer, and the edges of its
    own corner do not count — or lays a stretch of the arc along another
    line, read from the tail as set in and as it goes on in (rule 10 reads
    the first). Where neither way is made, the arc stays. Only the tail is
    tested: rule 11 moves a head off a line.
  - Measured on the ends branch: 8 bows flipped (pig 18, pig 26, skull 11,
    5-petal-lily 45, celebration-crane 18 and 29, squirrel 9 and 12); 5 arcs
    that round 5 moved off a line now stay on it (ghost 27, skull 16,
    snowflake 9 and 58, vampire-mouth 5), and about 14 more, their tails
    about 1.5 mm and their heads elsewhere, look like the same refusal
    (heart-card-2 16 and snowflake 61 and 62 viewed, not each). Arcs along a
    line, both ends within 0.3 mm of it: 98 before, 106 after; the new ones
    are rhinoceros 26, skull 16, skull-advanced 24, snail 33 and 34,
    snowflake 9 and 58, vampire-mouth 5.
  - Open: the arcs that now stay on their line read worse than the move
    they had. Take the move that leaves the tail least near a line, or
    refuse a move only within 0.5 mm?
- **Room before removal.** Giraffe 11 (and 10, 12, 13): "the arrow would be
  long enough if it was just higher up on the model so thats just a bug in
  the positioning of the arrow. same wiht Cat · step 4".
  - The cause, giraffe 10–13 and cat 4: in the round-5 pictures each arrow
    sat at the engine's grip — the middle of the longest visible run of its
    line between creases, 70% of the way out — low on its flap, where the
    paper hardly travels, and the small-arrow test left it out. Round 4's
    travel rule, merged in round 6, already crosses the line where the paper
    travels farthest: giraffe 11 is drawn 10.21 mm long, cat 4 10.26 mm, giraffe 10,
    12 and 13 27.09, 26.12 and 10.66 mm. This rule covers the arrows that
    rule leaves at the engine's grip.
  - As built (`foldStepMarkPlan.ts`, `farthestPaperGrip`, `roomierGrip`;
    `foldStepPicture.ts`, `foldStepMarks`, `shortArrows`,
    `withRoomierArrows`): every arrow is placed as before first. The plan
    also says a second place where the paper gives more room: for a valley
    or mountain fold along a whole edge, the arrow from that edge itself to
    where it lands (`fromEdge`), its tail set in a fifth of the arrow, at most
    3 mm; for a fold-and-unfold the engine leaves at its grip — no one corner
    of its paper clear — the arrow where its paper travels farthest
    (`roomier`), unless that lands more than a quarter of the paper's size
    past it (`FARTHEST_REACH`). Once the looks are laid, an arrow whose drawn
    path is under 4.22 mm that has such a place is drawn from there, and the
    whole step is laid again; only an arrow still under 4.22 mm is left out.
    An arrow long enough where it was first placed never moves — moving every
    such fold-and-unfold read worse on six unflagged steps — nor does one
    another rule places: a corner's tail (already where its paper travels
    farthest), a circled point, a U on a tip, a tuck. A reverse fold at the
    engine's grip stays: in the corpus each one's farthest point lands past
    the reach.
  - Measured: 60 arrows were left out, now 57. Envelope 14 (4.50 mm),
    paper-envelope 4 (4.53 mm) and kimono 5 (5.55 mm) are drawn. Of the 57,
    39 start at a corner, already where their paper travels farthest; 7 are
    compound folds with no travel; 6 are folds along a whole edge still
    under 4.22 mm from the edge; 1 moves its paper 3.13 mm in all; and 4 land
    their farthest point past the reach (giraffe 22, leviathan 31, swan 5,
    and leviathan 30 by its look).
  - Open: a place partway out, at the reach, for those four.
- **Mirrored folds draw mirror-image arrows.** Envelope 6, one valley fold
  made on both sides, whose two arrows were 3.8 and 7.6 mm long: "the left
  arrow should be a mirror image of the left, root cause and fix".
  - The cause: each arrow of a pair was placed on its own, at its engine
    grip, and creases and layers cut the two mirrored lines into different
    visible runs, so the two grips were not mirror images. Round 4's travel
    rule placed envelope 6's two as mirror images already, but nothing paired
    valley, mountain, reverse or unfold arrows (ghost 5: 5.5 and 12.4 mm;
    pinwheel 4), and the looks moved an end of one fold-and-unfold arrow of
    a pair alone (vase 21, squid 2: about 1.5 mm off).
  - As built (`foldStepPicture.ts`, `mirroredFolds`, `foldsMirror`,
    `mirroredMark`, `keptMirrorImages`, `shortArrows`; `foldArrowLooks.ts`,
    `chosenSides`): two arrows of one kind are a pair where one mirror lays
    their fold lines on each other end onto end, and the paper each moves is
    the other's mirror image — mirrored, they share 95% of the larger one's
    area (`SAME_PAPER`, `sharedArea`; a polygon of no area, under 1e-12,
    shares none) — or, for fold-and-unfold arrows, where the paper the
    picture draws is its own mirror image (`paperMirrored`, 97% of a grid:
    round 4's sets). A pair is drawn as one arrow and its mirror image,
    bowing and dotted the mirrored way (`mirroredFacts`): of plain folds the
    longer arrow, where its copy's tail lies on the paper the other fold
    moves and it keeps to its own half (`acrossTheMirror`), and the shorter
    otherwise; of fold-and-unfolds the shorter, set by set. The looks lay a
    pair on mirrored sides (`laidFoldArrows`'s `mirrored`, `chosenSides`), an
    end the looks move on one arrow is moved the same on its image
    (`keptMirrorImages`), and the small-arrow test keeps or leaves out a pair
    together. The arrows a turn takes keep the turn, not a pair
    (`turnedArrows`): three or more of one kind that are one arrow turned
    (`FEWEST_TURNED`), and plain folds that are one fold turned
    (`foldTurns`). A pinwheel keeps its turn.
  - Measured: of 611 mirrored pairs, 173 were not mirror images; now 164 of
    610. Mirror images now: ghost 5, pinwheel 4, 6-pointed-star 15,
    heart-card-2 9, squid 2, vase 21 and 23, and one more; a false pair in
    leviathan 14 no longer counts, and leviathan 13's pair bows apart rather
    than crossing. Still not mirror images, outside turns: 27 in sets read
    as turns (skull 2, skull-advanced 2, snowflake 2, wallet 5), 4 half
    turns (chameleon 4, lucky-cat 12, manta-ray 25, vase 4), 8 in
    fold-and-unfold sets of four (kissing-lips 8; leviathan 2 and 3 and
    whale 2, whose drawn paper is not mirrored), 5 not traced (leviathan 14,
    fan 1, fan 2, vase 6).
  - Open: a rule of their own for fold-and-unfold sets of four; whether half
    turns should take mirrored sides.
- **Reverse folds: inside reverse folds use the valley arrow; a little more
  bend, capped; ends off the corners.** 5-petal-lily 3: "inside reverse folds
  use the valley arrow, not the mountain arrow". Pig 35: "allow for some
  increased bend to let the arc clear the model, but cap it so its not
  extreme".
  - As built, the arrow (`foldStepPicture.ts`, `arrowKind`): an inside
    reverse fold's arrow is the valley arrow, its head solid, seen from
    either side; its line still shows the near layer turning, a mountain
    from the front. An outside reverse fold's arrow follows its fold as any
    fold's does. Every inside reverse arrow, the plain arcs from a tucked or
    cornerless tip too (lion 8, camel 15, ghost 5).
  - As built, the bend (`foldArrowLooks.ts`, `sweepOn`, `clearsTheModel`,
    rule 8): the arc keeps an arc's own 0.134 (`ARROW_BEND`) where that
    clears the model, and otherwise takes the least of 0.144 to 0.244, in
    steps of 0.01 (`SWEEP_BEND_STEP`), then 0.25 (`MOST_SWEEP_BEND`), that
    does; where none does it keeps 0.134 and crosses the model. It clears
    where every point of the arc as drawn, read at 48 points
    (`SWEEP_STEPS`), is off the paper and more than 1 mm from it
    (`CLEAR_OF_THE_MODEL`, 16 reads round each), but within 1.5 mm of each
    end (`SWEEP_ENDS`) and as much farther as that end was set in. Its side
    is chosen as before, where fewest of its points at 0.134 lie over the
    paper (`sweepTerms`); the bend is searched on each side. No arrow, as in
    round 4, where every point of the fold's own arc at 0.134 lies over the
    paper on both sides, 1.5 mm left at each end, and no bend up to 0.25
    clears either.
  - As built, the ends: set in as a plain arc's (`setInOnItsWay`), the tail
    3 mm into the tip along the middle of its angle and the head 3 mm short
    where it lands on an edge or a corner, each at most a fifth of the
    arrow; then the tail goes on in clear of the edges, last (the second
    rule above). A reverse fold's arc is not slid off a line (rule 9): with
    its tail set in, sliding it out took the tail off its paper, and sliding
    it in took it onto the model (ditto 4, sanbou-box 7).
  - Measured: every inside reverse fold's arrow, 91 in the corpus, is the
    valley arrow. Of 83 arcs, 49 clear at 0.134 and 20 bend more: 0.144
    ditto 4 (two), lazy-susan 10 and 11 (two each), sanbou-box 7 (two),
    witch-hat-bookmark 5 (two) and squirrel 19; 0.154 camellia 6 and
    crocodile 24; 0.174 crocodile 25; 0.194 ditto 27 and 33 and pig 35;
    0.234 5-petal-lily 3; 0.244 ditto 23 and 29. Squirrel 20 (needs 0.284)
    and squid 10 (0.384) keep 0.134 and cross the model, and 12 clear at no
    bend up to 0.49. The set-in takes three arrows under 4.22 mm, left out:
    chicken 16, giraffe 25 (round 5: "should be hidden") and squirrel 22.
  - Open: the keepers (sparrow 17, crocodile 22, duck 6) now start inside
    their tips rather than on them; lazy-susan 10 and 11's heads sit on the
    top edge, stopped short along a chord that runs just under it; a cap of
    0.3 would clear squirrel 20; ditto 27 reads cramped.
- **Short lines run on equally past both ends, or only past the end on blank
  page.** Pig 35: "the crease isn't long enoguh so you can't tell if its
  mountain or valley". Crow 18, and the review quoted at "Which way a line
  runs on".
  - As built (`foldLineRunOn.ts`, `linesRunOn`; `foldStepPicture.ts`,
    `withLinesRunOn`; the painter, `annotationPrimitives.tsx`): a valley or
    mountain fold line shows two whole cycles of its dash (`LINE_CYCLES`) at
    the size it prints: 12 pen widths for a valley, 26 for a mountain, 9 pt
    (3.2 mm) and 19.5 pt (6.9 mm) in the Diagram style's 0.75 pt pen. The
    import does not know the print size, so it measures at the smallest
    print, a third of the 50 mm frame (`SMALLEST_PRINTED_PICTURE`), in the
    widest built-in pen (0.825 pt): at the frame, a valley line under about
    10.5 mm and a mountain line under about 22.7 mm get a run-on
    (`leastLineLength`). Each end is read 0.5 mm past it (`PAST_THE_END`): no
    paper there, it opens onto open page. Where exactly one end opens onto
    open page, all the length the line lacks goes past that end first
    (`first`); otherwise half goes past each end. An end's room is how far
    past it the run stays clear of the step's other marks, read every 0.5 mm
    (`READ_EVERY`): 0.5 mm short of another fold line or a precrease's
    dotted line (`LINE_REACH`), arrows and glyphs by the test the arrows'
    sides keep clear by (`markObstacle`, `clearOf`), and the step number's
    corner and the caption's band. An end that meets another line, within
    0.25 mm (`MEET`), has no room into the paper; past it on the paper's
    edge it may still run into open page. An end that cannot take its share
    takes its room, and the other end the rest as far as its own room goes;
    where both rooms together fall short, the line is drawn between its
    ends. Two lines of one kind that are mirror images, end onto end within
    0.5 mm (`MIRRORED`), share their rooms end by end, each the smaller, and
    an end opens onto open page only where both do. The rooms are measured
    last, on the picture as drawn — spread where the step is spread, once
    its marks are carried onto it (`marksCarriedOntoSpread`) — so they are
    read round the arrows as finally laid. A line keeps them as
    `runsOn: {from, to, first?}`, each end's room in lengths of the line
    (`diagramDocument.ts`, `diagramFile.ts`), which turning or scaling the
    picture leaves true, and every drawing turns them into lengths at the
    size it prints. The bare `'from'` or `'to'` earlier builds wrote reads as
    running on past that end only, as far as it needs.
  - The cause of star 3's change in the first build: the run-on was measured
    on the flat picture before the marks were carried onto the spread one,
    where an end read as open page that is not.
  - Measured on the lines branch, every line matched by its ends and its
    drawn dashes: of 3065 lines, 195 are shorter than two cycles at the
    render's print, and 111 draw differently. 48 ran on past one end and now
    run on past both equally; 22 past both unequally, an end held to its
    room; 10 now past the other end; 17 now run on that did not (whale 9,
    elephant-head 9, frog 30, leviathan 15–17, squirrel 20 and 22, ghost 23);
    14 are now drawn between their ends (10 petal-fold lines whose ends are
    where folds meet on the paper, shark 15, fox 6, and the mirror pairs
    kissing-lips 16 and leviathan 20, one line of each hemmed in). Short
    lines that show two cycles: 153 of 195, from 150.
  - In the merge the rooms are read round the merged arrows, so 82 lines in
    70 steps take other rooms than the lines branch read round round 5's.
    Crow 18: its reverse fold's arc, set into the tip, passes nearer the
    line's end on blank page, whose room falls from 2.99 to 1.50 mm, so more
    of the run-on crosses the centre line. Pig 35: its arc, bent to 0.194,
    leaves 2 mm past the end on blank page, where there was none.
  - Open: crow 18 and pig 35 run past the end on blank page only as far as
    their arrows leave room, and the rest past the end on the model; one
    line of a mirror pair hemmed in keeps both short (kissing-lips 16,
    leviathan 20); petal-fold lines no longer run on through where folds
    meet; a picture printed smaller than the smallest print may not run on;
    squirrel 28's run-on stops 0.6 pt from a barb.
- **The order it all runs in, as built.**
  1. The mark plan, per fold (`foldStepMarkPlan.ts`, `withArrowTails`): the
     engine's grip, or the corner and travel rules (`farthestBy`: valley,
     mountain and unfold folds where their paper travels farthest,
     precreases and reverse folds from the corner that travels farthest,
     squashes by where the edge lands). Each tail says its way in, and
     `fromEdge` or `roomier` where it has one; a reverse fold says inside or
     outside.
  2. Per action (`actionMarks`): the marks and arrows, each arrow's kind (an
     inside reverse fold's is the valley arrow), and an arc from the tip
     (`sweep`) for a reverse fold with a clear corner, not tucked.
  3. Per step (`foldStepMarks`): `ownHalves`, `landingLines`,
     `crossedAtTheMiddle`, `mirroredFolds` (the pairs), `completedTurns`;
     then `laidFoldArrows`: reverse folds' arcs (set in, their bend) and
     every other look, plain arcs' ends set in, short tip loops drawn plain;
     sides, with the pairs and turns; rule 9's moves and flips; buried
     reverse arcs dropped; rule 10's bows; rule 6's heads that meet; rule
     11's heads off lines; and last, every plain arc's tail on in clear of
     the edges. Then `turnsShort` and `keptMirrorImages`.
  4. `shortArrows`: arrows whose drawn path is under 4.22 mm, a mirrored pair
     only together. Where one has a roomier place it is drawn from there
     (`withRoomierArrows`) and step 3 runs again; only arrows still short are
     left out. Then the stored marks.
  5. `foldStepPicture`: the marks carried onto the spread picture, then
     `withLinesRunOn`, last.
- **The merge.** The four branches merged without dropping either side of a
  conflict. In `foldArrowLooks.ts`: the short tip loop's sides
  (`laidSides`, ends) take the mirrored pairs (place), and an arrow kept on
  its side joins neither a turn nor a pair; rules 8 and 9's notes were
  joined. In `foldStepPicture.ts`: a reverse fold read as inside or outside
  (reverse) inside the drawing of an arrow and its mirror image (`laidOut`,
  place); and the pairs and room before removal stay in `foldStepMarks`
  while the run-on moves out of it into `withLinesRunOn` (lines). One
  change was made in the merge: a reverse fold's tail goes on in last (the
  second rule above). Two tests pinned what that changes. The
  room-before-removal tests measure the arrow's drawn path, not its chord,
  which the tail going on in leaves a hair under 4.22 mm (4.20 mm). The
  reverse fold tests expect the tail 4 mm into a 45° tip — set in 3 mm,
  then on until 1.5 mm clear of both edges — and a new test pins that going
  on in keeps the bend and the head.
  - Drawn again over all 112 designs (2196 steps) against the merged
    prototypes. Every step no branch changed (1350) is unchanged. Of the
    steps one branch changed, every one is as that branch drew it — ends
    332 of 332, lines 267 of 267, place 24 of 26, reverse 10 of 19 — but
    for 11 where a tail went on in, its head and bend as that branch drew
    them: kimono 5 and paper-envelope 4, the two arrows room before removal
    now draws, by 0.1 and 0.2 mm, and nine reverse folds' arcs, by 0.4 to
    4.7 mm. Of the 202 steps two or more branches changed, 126 are each
    branch's change exactly. The other 76 differ only where one branch's
    change meets another's: a reverse fold's tail going on in (46 steps; no
    head or bend moved), run-on rooms read round the merged arrows (70
    steps), or both; and ghost 5, whose pair is drawn where the place branch
    mirrors it, as the reverse branch's valley arrows.
  - Arrows over the corpus: 2515 drawn by the merged prototypes, 2514 now —
    four left out (chicken 16, giraffe 25 and squirrel 22 by the set-in of
    a reverse fold's arc, sparrow 14 by its tail going on in), three drawn
    (envelope 14, kimono 5, paper-envelope 4). All 91 inside reverse arrows
    drawn are valley arrows; 572 arrows moved their tails with their heads
    where they were, 72 moved their heads, 23 changed their bend and 12
    their bow.

### Round 6b: what the check of round 6 found

An independent check of round 6's build compared every example step named
above with its rule, round 3's pictures and, where one is kept, the
published picture. It found 11 named steps against a rule, 4 regressions in
a sample of 40 changed steps, and rule 10's raised bows reading worse. Five
branches fixed them, each drawn over all 112 designs against
`claude/arrow-r6-final` — `claude/arrow-r6b-ends`, `-place`, `-arcs`,
`-heads` and `-lines` — then merged here in that order
(`claude/arrow-r6b-final`). Where a rule below disagrees with one above,
this one holds. Sizes are at the 50 mm frame.

- **Heads on edges and lines.** Rose 5, giraffe 10, sitting crane 2 and 7,
  sparrow 8, panda 1 and 2, 5-petal-lily 3, lazy-susan 10 and 11, and
  celebration-crane 18, whose slid arc put its head on the mountain line.
  - Cause: rule 11 kept a head clear only as the frame draws it, so a head,
    which prints one size on every page, covered lines on a small picture;
    it did not count the fold line an arrow lands on; and nothing kept a
    fold-and-unfold arrow's return head, drawn beside its tail, off the
    lines.
  - As built (heads; rules 11, 12 and 2): see "Heads stay off edges" above.
    Rule 11 keeps every head 1.5 mm clear of every edge, crease and fold
    line on the frame and, where a move allows, 0.5 mm as a 30 mm page
    prints it, counting a fold line its arrow meets within 1.5 mm of its
    tip; the least move in 0.25 mm steps, at most 2.5 mm (back along an
    arrow that comes from off the paper, up to 4 mm and a quarter of it).
    Rule 12 keeps a return head clear the same way, the whole arrow slid
    along its fold line up to 4 mm or shortened from its tail by up to a
    quarter, its bow and its turn kept; a return that runs along an edge
    goes on the arrow's other side. Rule 2 scores a fold-and-unfold arrow's
    side by where its return head lands, after `creased`.
  - Measured over the corpus, heads within 0.05 mm of an edge: 572 on BASE,
    326 on the heads branch, 346 merged; of any line 894, 618 and 661.
- **Raised bows swing off the model.** Bat 4 and sunglasses 1 at 0.36, cup
  4, dog 3 and elephant 3 at 0.30, angel 6 at 0.24 under its flap's edge.
  - Cause: rule 10 raised a bow until the arc ran along no edge, with no
    cap, so an arc hugging one edge swung out to hug another.
  - As built (arcs, rule 10): see "The bow cap" above — 0.144 to 0.25 on its
    own side, judged from the tail as rule 1 draws it, else the other way,
    else 0.134.
- **Slides and tails left on lines.** Heart-card-2 8, whose tail sat on the
  centre crease; heart-card-2 16 and snowflake 61, slid 1.5 mm and still on
  a line.
  - Cause: rule 9 tried only 1.5 mm and kept a slide that left an end on
    another line, and rule 1 took tails off edges only.
  - As built (arcs, rules 9 and 1): see "Slides never left on a line" and
    "Tails off lines" above — slides of 1.5, 2, 2.5 and 3 mm; tails 1.5 mm
    off creases and fold lines within 3 mm, else 0.75 mm, else where they
    are.
- **Tucks drawn as arcs** (heart-envelope 20, snail 33–34). Cause: round
  6's short-tip-loop rule did not tell a tuck from a fold that tucks
  nothing. As built (ends): see "Tucks keep their loop" above.
- **Rabbit-ear tails on the edge** (whale 3). Cause: a run of folds drawn
  as one step kept the first fold's tail facts only, so the later folds'
  tails, with no way in, were not set in. As built (ends): a run carries
  every tail fact — its edge and way in, its corner, its roomier place.
- **A set-in dropped an arrow** (sparrow 14). Cause: the set-in and going
  on in took a 4.3 mm arrow under 4.22 mm, and the small-arrow test then
  left it out. As built (ends): see "Set-ins never drop an arrow" above.
- **A segment precrease's arrow over the dotted rest** (panda 2). Cause:
  the corner that travels farthest was taken whatever the stretch it
  crosses, and rule 2 chose its side without the segment. As built (place):
  see "Segment precreases cross their segment" above; 38 arrows in 32
  steps moved on the place branch.
- **Out-of-reach corners** (giraffe 22). Cause: room before removal looked
  only where the paper travels farthest, which here lands out of reach. As
  built (place): see "Out-of-reach corners" above.
- **Run-ons short of their own arrow** (crow 18, pig 35; kissing-lips 16's
  two short lines read as solid strokes). Cause: a line's room stopped 1 mm
  short of its own fold's arrow and of the number's corner and the
  caption's band, and a line whose rooms fell short was drawn between its
  ends. As built (lines): see "The run-on crosses its own arrow" above; on
  the lines branch 68 lines in 54 steps changed, and short lines that show
  two cycles rose from 153 to 166 of 195.
- **Where the rules meet, as built in the merge.**
  - The order in `laidFoldArrows` is now: rule 9's slides and rule 10's
    bows, both judged from the tail as rule 1 will draw it; the heads that
    meet; every plain arc's tail, on in clear of the edges and then off the
    creases (`keptClear`), each no deeper than keeps a kept-drawn arrow
    4.22 mm long (`keepsItDrawn`); and last rule 11, so a head is judged on
    the arc from its tail as drawn. Round 6 ran rule 11 before the tail.
    Rule 2's head term reads the return head from the tail as rule 1 will
    draw it (`plainUnfoldOn`).
  - Rule 12 runs after `turnsShort`. It never brings a tail rule 1 moved
    back within 1.5 mm of a crease or fold line it was farther from, and it
    shortens an arrow along the crease or fold line its tail lies within
    1.5 mm of, where that runs within 10° of the arrow (`shortenedWay`), so
    the tail goes on in no nearer it. It never turns a segment precrease's
    arrow, nor moves it, off the segment it crosses.
  - The run-on is read last, round the heads as finally placed
    (`withLinesRunOn`), and the small-arrow test follows every placement.
  - Two problems the merge itself made, and their causes: with only the
    guard, a tail rule 1 had moved 0.8 mm beside a line along its arrow
    could not be shortened, as the chord leans toward that line, and 67
    steps lost their return heads' clearance (most designs' first
    fold-and-unfold steps; sitting crane 2, angel 1) — hence
    `shortenedWay`. With that, rule 12 found a clearing move on the turned
    side of panda 2 and bookmark 2 and turned them off their segments —
    hence the segment guard.
  - Two tests pinned what the order changes: a squash's head, moved by
    rule 11 after the tail goes on in, lies 39.98 mm from where it was
    bounded at 40.00 (`foldStepMarks.wasm.test.ts`); a corner's
    fold-and-unfold arrow is shortened along the corner's way
    (`foldSegmentArrows.wasm.test.ts`). `foldArrowRulesMeet.test.ts` pins
    where the rules meet, on pictures built in the test.
- **Measured: the merge against each branch**, drawn over all 112 designs
  (2196 steps, 2625 arrows).
  - Steps changed against BASE: ends 19, place 38, arcs 559, heads 405,
    lines 214; merged 946, of which 869 in their marks and the rest only in
    their picture's scale.
  - Of the 743 steps one branch changed, 601 are as that branch drew them.
    88 differ only in scale: a page sizes its pictures to the mark that
    reaches farthest, and rule 12 shortens one on another step of the page
    (seven designs). 54 differ in their marks: 20 of the heads branch's, 33
    of the arcs branch's, 1 of the lines branch's — rule 11 judged after
    the tail (heads moved up to 2.5 mm), rule 12's guard (six as BASE), the
    run-on read round the merged arrows (chicken 4, dove 4 and 8,
    dragon-advanced 20, panda 17, 22 and 23), and twelve first
    fold-and-unfold steps that rule 2's head term lays on the other side,
    their tails 0.8 mm off the line the other way. Not explained: vase 26's
    tail, 1.2 mm off its crease where the arcs branch takes it 1.5 mm.
  - Of the 1220 steps no branch changed, 1172 are as BASE. 47 differ by
    rule 11 judged after the tail; panda 10 draws an arrow only the merge
    draws, 3.91 mm across, its head on a line.
  - Of the 233 steps two or more branches changed, every named example and
    16 more were looked at; each branch's rule shows in each.
  - 18 steps draw arrows BASE left out (sparrow 14, giraffe 22, and arrows
    a set-in no longer drops); heart-envelope 19 leaves its pair out: rule
    11, judged after the tail, has only its fold line to move the heads
    onto.
- **Open.**
  - The bow cap and the heads: where rule 10 returns an arc to its own bow
    inside the model, its head lands in a narrow tip no 2.5 mm move clears
    (bird 18 and 19, crow 16, lion 13, sitting crane 14, shark 13,
    traditional-frog 29).
  - Heart-envelope 19's pair left out, and panda 10's arrow drawn with its
    head on a line: is a cramped arrow better than none?
  - 5-petal-lily 14: its segment's short arrow lands on a line on either
    side — on the corner's edge as the place branch drew it, on the end of
    the segment merged.
  - Sitting crane 7 at its 29.6 mm print, celebration-crane 18's thin
    crease, vase 2, fox 6 and skull-advanced 35 at their small prints;
    whale 3's arcs bowing the other way; kissing-lips 16's dash phase;
    leviathan 20 and styracosaurus 30.
- **Found writing the round-6 review page** (all open):
  - Giraffe 10 and 12 each crease a segment, yet each arrow still runs from the
    bottom tip, off the creased segment: giraffe 11's review asks for it
    "higher up", and giraffe 10's published picture draws a small arrow
    across the dashed part. The segment rule does not hold here yet.
  - Lion 13's published picture runs its arc over the model, as the plain
    bow does, and circles both tips: circles may answer a head in a narrow
    tip better than a raised bow.
  - A tail beside a line that runs along its arrow stays under 1.5 mm off
    it: cat 1 and candy-box 1 at 0.4 mm, each arc crossing its line just
    past the tail; panda 2 and camellia 1 at 1.2 mm; sitting crane 2 at
    1.4 mm.
  - Arrows that are nearly all head are both gained (santa 7, snake 19,
    panda 10) and lost (heart-envelope 19): one rule should decide.

### Round 7: what the round-6 pictures showed

The round-6 page (139 rows: his round-6 notes, what changed, and my picks
on the calls) went to review on 2026-12-21. His notes, as written, against a
picture of 5-petal-lily 3 whose tail starts inside the paper:

> for inside reverse folds, i dont think we want the start of the shaft to
> be inside the paper, because it makes it look like a valley fold. we want
> it on the edge (like the edge on the side that is swinging). Duck · step
> 10 is a good example of where the old one had the right path starting
> from the corner, but it should be a valley arrowhead
>
> Sparrow · step 14 - hmm yeah arrow should be hidden, maybe slighly more
> than 1.5x?
>
> Leviathan · step 20 - the crease line isn't long enough for me to tell
> whether its mountain or valley - it should be extended like in round 5 ,
> but for bto hthe top and bottom crease
>
> Celebration Crane · step 39 - the line extenion is on the wrong side - it
> should be extended up and left because there is no model behind that part
>
> Dragon v2 · step 24 - arrow should be hidden here
>
> Ghost · step 12 - arrrow should be hidden here
>
> Frog · step 33 - both sides on the mountain line should be equally
> extended
>
> Rhinoceros · step 16 - agree worse for right reason
>
> Leviathan · step 17 - worse agree
>
> Tulip · step 18 - eh looks fine to me
>
> Skull · step 1 - looks fine
>
> Sitting Crane · step 8 - the path looks bad, like the loop is not nice
> looking, can you please go back and look at the references [...] and make
> the loop look more like that. If an extra control point is necessary that
> is okay but ideally we could do it with as few as possible
>
> 5-Petal Lily · step 44 - that loop looks pretty good

"Dragon v2" is dragon-advanced, "Frog" traditional-frog. Each note became a
rule in "The rules, every round", marked "round 7; to build" (now "built" or
"not built"; see "Round 7 as built"):

- Inside reverse folds: the tail on the edge that swings ("Reverse folds").
- Sparrow 14, dragon-advanced 24, ghost 12: no arrow laid again, and a
  slightly higher cut ("Small arrows are left out").
- Leviathan 20, celebration-crane 39, traditional-frog 33: strict sides and
  arrows that give way ("Which way a line runs on").
- Rhinoceros 16: the crossing test counts layer edges ("The bow cap").
- Leviathan 17: a head never leaves the paper it lands on ("Heads stay off
  edges").
- Sitting crane 8, with 5-petal-lily 44: the loop after the reference ("The
  fold-and-unfold loop's shape").
- Tulip 18 and skull 1: left as drawn.

The picks of mine he did not object to stand. Those that need building:
giraffe 10 and 12 high on the flap, dragon-advanced 7's nearest corner,
angel 3's circles for a hand-set line, wallet 5's heads, traditional-frog
29's bend, fox 6 and skull-advanced 35 at the frame, vase 2's return,
styracosaurus 30's open ends, and kissing-lips 16's and crow 23's dash,
dot, dash. Those that keep the build as it is: giraffe 25, chicken 16 and
squirrel 22 left out; whale 3, cat 1, bird 18 and squirrel 20's cap as
drawn; waterbomb 4, chick 9 and jumping-frog 7 with no arrow for now.

Six branches build them from this commit, each drawn over all 112 designs:
`claude/arrow-r7-reverse`, `-small`, `-lines`, `-loop`, `-heads` and
`-place`, then merged on `claude/arrow-r7-final`.

### Round 7 as built

The six branches merged in that order on `claude/arrow-r7-final`, each
named step checked against the branch that drew it.

- **Inside reverse folds start on the tip** (`claude/arrow-r7-reverse`).
  Root cause: rule 1's set-in (3 mm, then on in until 1.5 mm clear of the
  edges) took every reverse fold's tail into the paper. Built: an inside
  reverse fold's arc gets no tail way (`sweptEnds` hands it to `endsSetIn`
  with none), so its tail stays on the tip of the flap that swings; only its
  head is set in, 3 mm short of where it lands. Rule 1's tails pass, rule 9's
  slides and rule 10's bows pass it by, so nothing moves the tail later.
- **A reverse fold keeps its own bend**. Root cause: rule 10's edge rule
  for plain arcs refused traditional-frog 29's 0.234. Built: rules 9 and 10
  no longer change a reverse fold's bend; rule 8's least bend from 0.134 in
  0.01 steps up to 0.25 that clears the model by 1 mm (`reverseBendOn`) is
  judged on the arc from the tip, and, for an arc that keeps the engine's
  grip, from where it first gets 1 mm clear of the paper.
- **No arrow laid again; the cut at 1.5 × the head** (`-small`, then
  `claude/arrow-r7-small-cut`). Root cause: round 6b set an arrow's ends in
  only as deep as kept it 4.22 mm, so arrows were drawn nearly all head.
  Built: the re-lay is gone (`keptDrawn`, the depth search and the
  exemption for folds small where the engine grips them), and `shortArrows`
  (`foldStepPicture.ts`) leaves out an arrow whose whole path as finally
  drawn (`drawnPathLength`) is shorter than `SHORTEST_ARROW_PATH`. The
  branch set that to 1.75 × 2.81 mm = 4.92 mm; review kept 1.5 ×
  (4.22 mm), "Keep 1.5×", set on top of the merge. Room before removal and
  mirrored pairs stand.
- **Run-ons by their sides** (`-lines`). Root cause: an end with a head in
  its way handed its share to the other end; an end counted as open from
  0.5 mm past it; and heads ignored the stretch a short line needs. Built
  (`foldLineSides.ts`, read by the import and rule 11 alike): a short line
  runs on equally past both ends, or past an end on blank page alone, never
  onto the model; an end is open only where the page stays blank along its
  whole share at the smallest print; no end hands its share on. Rule 11
  keeps heads 1.5 mm off each page's stretch (`runOnStretches`), a 30 mm
  page's run-on let go before that page's lines; the drawing passes a head
  no nearer than 0.4 mm and stops 1.5 mm short of one in its way.
- **Dash, dot, dash**. Root cause: a dash-centred pattern put a dot or a gap
  on the line's own ends. Built (`runOnDrawn.ts`): such a mountain line is
  centred on its dot and run on to dash, dot, dash (21 pen widths), carried
  to the painter as `dashCentre: 'dot'`; one cut short by a head lacks, half
  a pen width at a time, as much more as puts a dash on both ends.
- **The fold-and-unfold loop** (`-loop`). Root cause: the loop was the
  mountain tip loop, a 4.4 mm round cap and a long return. Built:
  `unfoldLoopCubic`, one cubic shaped as the valley hook, fitted to the
  reference medians, its handles held at their 30 mm sizes on longer
  arrows; imports write `hook: true` and the look follows from the kind
  (`'unfold'`); `unfoldReturnCubic` bows 0.11 of its chord, its head 5.6 mm
  beside the tail and 1.8 mm past it (in proportion under 13 mm). Rule 12's
  tight return (`tightReturn`, in the file) is drawn beside its arrow where
  a return runs within 1 mm and 10° of an edge for over 3 mm at prints 0.6
  to 1.2 of the frame, and only where that runs along the edges less.
- **Layer edges and heads on their paper** (`-heads`). Root causes: rule
  10's crossing test counted only the paper's outline (rhinoceros 16);
  rule 11 could move a head anywhere a move cleared it (leviathan 17); a
  turn's farthest move was turned onto its copies (wallet 5). Built: rule
  10 counts every drawn edge; rule 11 (`headRoom`) never takes a tip off
  the paper it lands on, nor across an edge onto other paper, a tip on
  blank page staying there; the one edge a move may cross is one the tip
  lands by, within 1.5 mm, with its shaft off the paper; a turn's heads move
  back along their own arrows by one distance.
- **Placement** (`-place`). Root causes: a segment precrease no corner's way
  crosses kept the engine's grip and found room off the segment; the
  farthest crossing corner drew dragon-advanced 7's 33 mm arrows; circles
  were found only for lines found by their points. Built
  (`foldStepMarkPlan.ts`): the engine's ends (0.7 of the paper's reach)
  across the middle of the segment, room across the quarter whose paper
  reaches farther; the nearest corner whose way crosses the segment
  (`nearestCornerAcross`), the farthest kept as room; a hand-set fold
  circles the points it brings together (`handSetPairs`) where it lands a
  point of an edge of the moving paper within 1e-6 of a crossing or a
  crease end on the still paper, an edge some line already places left
  bare.

Where the rules meet, in the merge:

- An inside reverse fold's tail sits on its tip and nothing later moves it:
  all 90 such arrows over the corpus start where the reverse branch put
  them.
- Rule 11 is one pass after every other move: each head's room holds the
  stretches among the lines it keeps clear of (none of them stops a move)
  and the paper it may not leave. Four tiers, each tried only if the one
  before finds no move: every line on the frame and a 30 mm page, run-ons
  included; the 30 mm page's run-on let go; the frame alone; the frame's
  edges and fold lines alone. On reverse folds' new arcs it places ten
  heads, in eight steps, otherwise than the reverse branch alone did:
  traditional-frog 29 (3.7 and 3.8 mm), phoenix 13 (6.6 and 6.0 mm),
  elephant 11 (3.5 mm) and rabbit 12 (1.9 mm) keep their heads where they
  were laid, as only a move off their paper would clear them; seal 16,
  ditto 27 and 33 and leviathan 29 move theirs 1.5 to 2.6 mm off their
  lines' stretches.
- The small-arrow test reads the arrows as finally drawn: the reverse
  tails, rule 11's moves and the new loop's path. Crocodile 32 and 35 keep
  their arrows, long enough from the tip. At 1.75 × giraffe 25 and
  squirrel 22 stayed out; at 1.5 × both are drawn (4.5 and 7.8 mm).
- The run-on is read last, round the heads as finally placed.

Counts over the 112 designs (2196 steps), against round 6b, as merged with
the cut at 1.75 ×:

- Marks: 325 steps change. 282 are as the one branch that changed them drew
  them, 2 as one of the two that did. 41 differ from round 6b and from
  every branch: in 32 each mark is as one branch drew it (a reverse fold's
  arrow with the lines branch's run-on, mostly); in 9 a mark is no branch's
  own: the eight steps above, and chameleon 10's run-on read with its
  arrows left out. Giraffe 25 is the one step a branch changed that draws
  as round 6b.
- Drawings: 621 steps change, 376 of them with round 6b's marks: the new
  loop on every looped fold-and-unfold arrow, dash, dot, dash, and pages
  scaled to their farthest-reaching mark. 81 of the 325 whose marks change
  draw byte for byte as round 6b: only the room a short line may run on
  into changed, and their drawings do not need it.
- By step kind, steps whose marks change and then steps drawn otherwise
  with the same marks: inside reverse folds 69 and 14 of 116, precreases
  118 and 97 of 543, valley folds 64 and 179 of 995, mountain folds 18 and
  17 of 125, squashes 18 and 6 of 88, swivels 14 and 10 of 49, collapses 8
  and 10 of 50, unfolds 2 and 18 of 102, outside reverse folds 2 and 1 of
  18 (two run-ons and one page's scale; every outside reverse fold's arrow
  keeps round 6b's marks, its tail included).
- Arrows: 47 that round 6b drew are left out (45 by the cut, in 38 steps;
  manta-ray 25's pair by the segment rule); 2 are new (angel 3 and lucky-cat
  9's second arrows): 2580 fold arrows in all.
- Not built: fox 6 and skull-advanced 35 at the frame, and vase 2's return.

With the cut at 1.5 × (`claude/arrow-r7-small-cut`, merged on top), against
round 6b:

- Marks: 299 steps change, in 83 designs; 84 of them draw byte for byte as
  round 6b.
- Drawings: 603 steps change, 388 of them with round 6b's marks.
- By step kind, steps whose marks change: inside reverse folds 69 of 116,
  precreases 113 of 543, valley folds 52 of 995, mountain folds 17 of 125,
  squashes 16 of 88, swivels 13 of 49, collapses 8 of 50, outside reverse
  folds 2 of 18, unfolds 1 of 102; petals, turns and rotations none.
- Arrows: 22 that round 6b drew are left out (20 by the cut, in 17 steps:
  chameleon 10, dragon-advanced 24, 25, 29 and 30, ghost 12 and 15,
  heart-corner-bookmark 9, panda 10, santa 7, skull-advanced 14 and 22,
  snake 19, sparrow 9 and 14, squid 15 and sunglasses 7; manta-ray 25's
  pair by the segment rule); 4 are new (angel 3's and lucky-cat 9's second
  arrows, giraffe 25 and squirrel 22): 2607 fold arrows in all.
- Against the merge at 1.75 ×, 34 steps change: 27 arrows return, in 23
  steps, and 11 steps draw as round 6b again, as room before removal no
  longer moves their arrows (hummingbird 22 among them).

The round-7 page (sent 12-21; private, local):

- The one question: may an inside reverse fold's head sit on blank page
  beside where its tip goes in? Rule 11 keeps a head on the paper it lands
  on (leviathan 17), so giraffe 25's head stays on the beak, its arrow
  4.5 mm and nearly all head; elephant 11's stays on the end of its line,
  and traditional-frog 29's on the legs' edges. The reverse branch alone
  had moved each out onto blank page beside where the tip goes in, where
  they read clearly (giraffe 25 a 7.2 mm swing; elephant 11 3.5 mm out,
  frog 29 3.7 mm), and the published pictures of giraffe 25 and frog 29
  put the heads there. Phoenix 13's heads, moved across flap edges onto
  other paper by the reverse branch alone, read worse. My pick: yes, onto
  blank page only, never onto other paper. It replaces the question on
  giraffe 25 and squirrel 22: at 1.5 × squirrel 22's arrow is 7.8 mm and
  reads clearly.
- My picks, shown for review: manta-ray 25 keeps its dashed lines with no
  arrow, as the segment rule gives (round 6b drew two loops across the
  whole model; the published picture two arrows of about 4.6 mm);
  lucky-cat 9 keeps its two circled pairs, an arrow each, as angel 3's
  published picture draws them (lucky-cat 9's published picture also draws
  the corner's long arrow).
- Fan 2 (8 of 8), leviathan 25 (2 of 2) and hummingbird 22 (as round 6b)
  need nothing at 1.5 ×.
- Not yet as asked: leviathan 20's top line and traditional-frog 33's ends
  (see "Strict sides and arrows that give way").

Later, my fixes (standing recommendations):

- Leviathan 20: the top U's head moves back about 0.2 mm along its own
  stroke, so the top line runs on.
- Traditional-frog 33: find why the arm's head by the upper end did not
  give way.
- Short lines at small prints: traditional-frog 34's and snail 32's lines
  are specks and rabbit 12's is short, stopped by heads that clear them at
  the frame. Heads give way at prints under 30 mm too.
- Tight returns keep a gap from their own arrows (dragon 8 and envelope 3
  are cramped), and the test takes vase 2's.
- Heart-card 5: the edge its head would cross lies 1.56 mm from the tip,
  just past the 1.5 mm a move may cross.
- Manta-ray 27: a reverse fold's bow keeps off an edge it would run along
  (at 0.134 it runs 0.2 mm beside one for about 8 mm).
- Fox 6 and skull-advanced 35 at their own print sizes; the hook `'tip'`
  migration; room before removal keeping to the segment rule. (The Annotate
  hit test for the new loop was fixed before the merge to main; outside
  reverse folds' tails are round 8's.)

### Round 8: what the twenty before-and-after designs showed

The pull request's before-and-after PDF of twenty designs of the external
corpus went to review on 2026-12-22. His notes, as written:

> sparrow step 5 - outside reverse fold should have same arrow treatment as
> inside reverse fold - so in this case the arrow should start at the
> tbottom right corner and be outside the model as it travels up the right
> hand side
>
> angel step 4 - the loop looks bad still on this one - i thought we fixed
> the curve, it looks nice in other places

As built, for review:

- **An outside reverse fold's arrow is an inside one's** (rule 8). Root
  cause: round 7 kept only an inside one's tail on the tip; an outside one's
  was set in 3 mm and went on in, and drew its kind's own head. Built: both
  start on the tip that swings, only the head set in, bowed round the outside
  by the least bend that clears the model, and both are the valley arrow from
  either side (`foldStepPicture.ts`, `arrowKind`).
- **A reverse fold's arrow follows its tip however far it lands.** Root cause
  of sparrow 5: its tip lands 0.41 of the paper's size past the paper, and a
  corner landing more than 0.25 past it does not start the arrow
  (`FARTHEST_REACH`), so the arrow kept the engine's grip in the middle of
  the flap. Built: no limit for a reverse fold, inside or outside; every other
  fold keeps it, so a page still sizes its pictures as it did for them.
- **A mountain tip loop is the valley hook** (rule 5,
  `hookedArrowGeometry.ts`, `tipLoopCubic`). Root cause of angel 4: round 7
  refit the fold-and-unfold loop alone, so a tip loop was still a round cap
  and a nearly straight body. Built: the valley hook's one cubic. The
  fold-and-unfold loop's flatter one was drawn beside it on the same steps and
  not taken: it runs almost along the paper's edges where the valley hook
  crosses them cleanly.
- **A short tip's arc bows round the outside.** Found in the check: the new
  loop turned whale 9's arc over onto the paper, since a short tip's arc took
  the side of a loop it does not draw. Built: it is weighed as a reverse
  fold's arc is, as it is drawn, and whale 9 draws as it did; the pass that
  laid such arrows twice is gone.
- Measured over the external corpus (112 designs, 2,196 steps), against the
  pull request before this round: 29 steps' arrows changed — 15 outside
  reverse folds, 3 inside ones (hummingbird 22, pig 30 and seal 8, whose tips
  also land far off the paper) and 11 mountain tip loops (star 3 now runs
  round the outside, where its curl crossed the flap). No design draws its
  paper smaller to fit a longer arrow; star's is 0.9% larger, its loop
  narrower.
- **Open: chicken 16.** It had no arrow and now has one from the tip of its
  beak, 4.6 mm at the frame — past the 4.22 mm cut — that prints 2.3 mm on
  its own page, shorter than its head. Fourteen other plain arrows over the
  corpus print shorter than their heads already. A cut at the printed size
  would leave them all out.
- Every outside reverse fold that shows its fold draws an arrow: the three
  without one (chicken 17, leviathan 33 and penguin 7) are the closing
  pictures of finished models, which carry no marks.

### Round 9: arrows that start on a circle

Sent on 2026-12-22 with one of his own models, whose step 3 folds the
square's two bottom corners to its middle and back, as written:

> step 3 of this file - if there is a specific point to point with circles,
> the start of the shaft should be on the circle not offset

As built, for review:

- **No pass takes an arrow off the point its tail is circled at.** Root cause:
  rule 1 leaves a circled tail on its point, but rule 12 then shortened the
  whole arrow from that end, up to a quarter of it, until the head of its
  return cleared the paper's edge: 7.25 mm in step 3, 8.25 mm in step 2.
  Rule 12 now slides no arrow with an end on a circle, and takes a tail in
  only inside its ring (`movedReturn`). The return's head then lies beside the
  corner, just off the paper, as published diagrams draw it.
- **A point on an edge leaves its head a gap.** A return's head ends level
  with its tail, so beside a point in the middle of an edge it would lie on
  that edge, as the first build of this round drew it. The tail goes in from
  such a point by the least that keeps the head 0.5 mm clear as each page
  prints it, 0.85 mm for an arrow square to the edge (`ON_ITS_CIRCLE`). The
  ring is 1 mm in radius, so the stroke still starts on it. The ring prints at
  one size, so where a page draws the paper much over 70 mm across a gap of a
  few tenths of a millimetre shows between the two; his pages draw it at 46 mm.
- **Three more passes could, and no longer do.** Sliding two arrows to cross
  at the middle (`crossedAtTheMiddle`) leaves a circled one where it is, and
  an arrow is never drawn as the mirror image of another where that would take
  it off its circle (`mirroredFolds`, `keptMirrorImages`): the other is drawn
  as its image, and two that each start on a circle stay as placed. Found with
  the engine, not in a file: a diagonal precreased by its corners beside one
  precreased by two points short of them drew its arrow 60 mm away, from the
  other's circle.
- **A return held there is drawn closer where that takes it off an edge.** With
  its tail on the corner, step 2's return ran along the top edge for 8 to
  14 mm, and rule 12's closer return was refused, as its head comes nearer
  the side edge than 1.5 mm. It may now come within the same 0.5 mm, but only
  for a return that then runs along no edge at all. A pentagon's corner folded
  to one across from it still runs along the edge drawn closer, so it keeps
  its wider return.
- One check, `isCircled`, now answers whether an end sits on a circle; five
  places had their own.
- **Checked over 58 of his own files and the external corpus.** 52 of 1,332
  steps change in his, 2 of 2,196 in the corpus, all of them fold-and-unfold
  arrows on steps with circles. Of the 233 such arrows in his files 162 started
  on a ring before and 229 do now. The other four are in two steps whose
  circles mark a crease through two points, which draws no arrow, so they are
  not those arrows' circles. No step moves to another page. A step file draws
  every step at one scale, so six of his files draw 1 to 2.4% smaller there,
  to fit the heads beside a corner.
- Left as it is: two circles 3 mm apart leave only a stub of the shaft to see
  between them (one step).

### Round 10: the mountain U as one curve

Sent on 2026-12-23, about the points Edit Path shows on a mountain fold's U,
as written:

> why is the top control point necessary? You should only need 2 to make that
> shape right?

> lets actually just make it 2 points instead of 3 and keep the existing
> behavior of it only working like bezier if you double click

- **The U is one cubic, its two ends each with a handle.** It was two, joined at
  the top, because each side's bow was set apart; nothing needed the third
  point. On a picture 50 mm across nine in ten of the external corpus's U's are
  2.8 to 4.6 mm wide, and there one cubic of the same width and reach is at most
  0.1 mm off the two; on the widest, 5.8 mm, 0.15 mm, and at 7.35 mm, the widest
  Hook draws, 0.21 mm. The line is 0.26 mm thick in the Diagram style.
- **Its head points where it did.** On a U 1.5 to 5 mm wide the line comes in to
  its tip within 1.5° of as it did, and the head, as the import reads it, points
  within 0.5°. That is why the tip's handle is the longer. With the two level,
  the closest fit turned the head 2 to 3°, which changed what is read off it:
  one of a pair of heads that stop just off the paper went under it, and two
  steps' fold lines stopped at a head they had run on past. Level handles that
  keep the head draw a U visibly narrower at its top, 0.2 to 0.3 mm off the two.
- **Its handles reach past it,** as a valley hook's do: the tip's stands
  4 to 5 mm past the U's far turn. On a third to a half of the external corpus's
  U's, by the window's size, one of the two is off the canvas as Annotate opens
  the step, and is reached by zooming out. The three points' handles were not.
- **A wide U stays even.** Its two ends flare by the same share of its width and
  its handles grow alike, so one dragged 20 or 30 mm wide keeps its far turn
  over its chord's middle.
- **Where a U is laid is unchanged.** Rule 4 still measures its lean to its
  reach over the middle of its chord.
- A click still selects an arrow and a double click still opens its points. A U
  shaped by hand before this keeps the three points it was saved with.

## Affected Areas

- `apps/web/src/lib/stepDiagram/` — the curves; the painter
  (`DiagramPrimitives.tsx`), `stepDiagramGeometry.ts`, `markReach.ts`.
- `apps/web/src/diagram/document/` — the two fields.
- `apps/web/src/diagram/annotate/` — `annotationModel.ts` (ArrowShape, flips,
  Reset Shape), `annotationPrimitives.tsx`, `annotationHit.ts`,
  `annotationPath.ts`, `behindFlaps.ts`, `useStepAnnotations.ts`.
- `apps/web/src/components/diagram/` — `DiagramLayers.tsx` (Shape row),
  `DiagramDepthControls.tsx` (Behind row).
- `apps/web/src/diagram/fold/` — `foldStepPicture.ts`, `foldStepMarkPlan.ts`,
  and a new module for the step's arrow looks.
- Locales (8) and analytics for the two rows.

## Checklist

- [x] Hook curves, pinned to the measured table
- [x] File fields `hook` and `under`, round-trip tests
- [x] Hook look in Annotate: shape kind, painter, hit test, reach, Edit Path, flips, Reset Shape
- [x] Shape row (Arc | Hook) in Layers, with analytics and locales
- [x] Behind: Hidden in the painter, the head tucked and clipped
- [x] Behind row (Dotted | Hidden) in Layers, with analytics and locales
- [x] Import: hook or not, sides, mirrored pairs
- [x] Import: rabbit ears' two arrows per ear
- [x] Import: mountain edge hooks, Hidden
- [x] Lint, typecheck, unit tests, i18n check
- [x] Browser check on the dev server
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
- [x] Before/after diagrams over the external corpus (round 3)

Rounds 4–5 (prototypes, each on its own branch, reviewed on corpus pictures):

- [x] Heads off edges; a corner that lands on paper gets the edge U (`claude/arrow-r5-edges`)
- [x] An arrow crosses where the paper travels farthest, and slides off a line it lies along (`claude/arrow-r5-travel`)
- [x] Fold-and-unfold arrows follow the valley rules as symmetric sets; the loop's shape; the turn short of the line; no crossing from a shared tip (`claude/arrow-r5-unfold`)
- [x] Reverse folds from the tip, at the usual bend; no arrow when it lies wholly on the model (`claude/arrow-r5-reverse`)
- [x] A head tucks only under the paper it goes behind (`claude/arrow-r4-behind`)
- [x] Small arrows left out by their whole drawn path; short lines run on; a precreased segment dotted across the sheet (`claude/arrow-r5-small`)

Round 6:

- [x] Merge the six prototypes onto this branch and take out their prototype-only switches
- [x] A short tip loop becomes a plain arc
- [x] No end of a plain arc touches an edge or corner, reverse folds included
- [x] An arc that slides off a line bows away from it; a move never lands an end on another line or an edge
- [x] Room before removal: arrows placed where the paper travels farthest before the small-arrow test (giraffe 10–13, cat 4)
- [x] Mirror-image arrows for mirrored folds (envelope 6), with the root cause
- [x] Reverse folds: a capped extra bend to clear the model; inside reverse folds use the valley arrow
- [x] Short lines run on equally past both ends, or only past the end on blank page
- [x] Merge the four round-6 branches, each rule checked over the corpus against its own branch
- [x] Before/after pictures of every example in "The rules, every round"
- [x] Lint, typecheck, unit tests, i18n check; browser check; `npm run diagram-corpus` (all at the merge to main, below)

Round 6b:

- [x] Every head off the lines on the frame and a 30 mm page, return heads too (rules 11, 12, 2; `claude/arrow-r6b-heads`)
- [x] Bows capped at 0.25; slides up to 3 mm; tails off creases (rules 10, 9, 1; `claude/arrow-r6b-arcs`)
- [x] The run-on crosses its own arrow, keeps clear of heads as drawn, runs as far as its rooms go (`claude/arrow-r6b-lines`)
- [x] Tucks keep their loop; a run carries every tail fact; set-ins never drop an arrow (`claude/arrow-r6b-ends`)
- [x] Segment precreases cross their segment; room within reach (`claude/arrow-r6b-place`)
- [x] Merge the five branches: rule 11 after the tail; rule 12 keeps rule 1's tails off their lines and a segment's arrow across it
- [x] Each step checked over the corpus against the branch that changed it; named examples beside BASE
- [x] Lint, typecheck, unit tests (no strings changed, so no i18n check)
- [x] Browser check; `npm run diagram-corpus` (at the merge to main, below)

Round 7:

- [x] Inside reverse folds start on the tip of the flap that swings; a reverse fold keeps its own bend (`claude/arrow-r7-reverse`)
- [x] No arrow laid again; the small-arrow cut at 1.5 × the head ("Keep 1.5×"), measured as drawn (`claude/arrow-r7-small`, `claude/arrow-r7-small-cut`)
- [x] Run-ons: strict sides, equal ends, heads give way, open ends read along the stretch, dash-dot-dash (`claude/arrow-r7-lines`; leviathan 20's top line and traditional-frog 33's equal ends not as asked)
- [x] The fold-and-unfold loop as the valley hook, fitted to the reference; the return refit; vase 2 (`claude/arrow-r7-loop`; rule 12's tight return is built but does not take vase 2, which draws as round 6b)
- [x] Layer edges in the crossing test; heads stay on their paper; wallet 5; fox 6 and skull-advanced 35 (`claude/arrow-r7-heads`; fox 6 and skull-advanced 35 not built, both draw as round 6b)
- [x] Segment precreases high on the flap; the nearest corner that crosses; angel 3's circles (`claude/arrow-r7-place`)
- [x] Merge the six; each named step checked; the cut at 1.5 × on top; the round-7 page (sent 12-21)

Merge to main (round 7 accepted as it stands, 12-21):

- [x] Main merged in twice (`26fc03bb7`, `eb1b26bf2`)
- [x] The mergeability check's fixes: the Shape row's help and the analytics doc cover fold-and-unfold arrows; Annotate presses, Edit Path and a run-on's heads read a hooked fold-and-unfold arrow's return where it is drawn; Hidden tucks keep their heads, clipped by their pocket, painted without React's clipPath warning; a Hidden fold-and-unfold arrow's stroke starts at its tail; merged and repeated steps keep the U across a wide corner; Pose slider previews draw the picture alone
- [x] A run's two-sided facts carried through the field maps too, so the compiler checks every field
- [x] Lint, typecheck, unit tests, i18n check, build and the site checks; `npm run diagram-corpus`: 0 of 420 steps changed, 9 problems already broken before
- [x] Browser check: Behind on a tuck, Dotted and Hidden; a hooked fold-and-unfold arrow pressed on its return and opened in Edit Path; the Rotation slider on a Fold step
- [x] The fold landing page's figures retaken with the new arrows
- [x] Side-by-side PDFs, main beside the branch, over the repo's fold examples
- [x] Draft PR

Round 8:

- [x] Outside reverse folds start on the tip, the valley arrow from either side; reverse folds' arrows follow their tip however far it lands
- [x] The mountain tip loop drawn as the valley hook
- [x] A short tip's arc bows round the outside
- [x] Every changed step of the external corpus checked beside the pull request as it stood
- [x] Lint, typecheck, unit tests
- [x] The fold landing page's outside reverse figure retaken; the other fold figures came out unchanged
- [x] `npm run diagram-corpus`: 0 of 420 steps changed; 9 problems already broken before
- [x] In the app, Annotate: a press along the new loops and the outside reverse arrow selects them, and Edit Path's nodes sit on them
- [ ] His review of the changed steps

Round 9:

- [x] An arrow that starts on a circled point stays on its circle through every pass
- [x] From a point on an edge, its tail goes in inside the ring, its head clear of the edge
- [x] Its return drawn closer where that takes it off an edge
- [x] Every changed step of his files and the external corpus checked beside round 8
- [x] Lint, typecheck, unit tests
- [x] `npm run diagram-corpus`
- [ ] His review of the changed steps

Round 10:

- [x] The mountain U drawn as one cubic, two points in Edit Path
- [x] The external corpus before and after: no mark moved
- [x] In the app: one click, dragged ends, a double click, its points and
      handles, Reset Shape, and a U shaped with three points
- [x] `npm run diagram-corpus`

Round 11:

- [x] A mountain fold between circled points takes the loop, one for each flap
- [x] Its place found as the same line's with no point named
- [x] Off the circles, and on the paper's edge rather than along a crease
- [x] Fourteen folds with circled points and three with none, before and after,
      as a mountain, a valley and a valley seen from the back: each one that
      goes behind loops, and no valley seen from the front moved
- [x] 1,054 random folds between points, beside the same lines with none named:
      each loops where the unnamed line does. Looked for from the named point
      alone, the loop was not found on 39 of them
- [x] The external corpus before and after: of 2,608 marks on 947 steps one
      moved, a loop that leaned along a crease and now stands square to its fold
- [x] `npm run diagram-corpus`

## Follow-ups

Left for later, none of them in the PR:

- His answer: may an inside reverse fold's head sit on blank page beside where its tip goes in? As built, a head never leaves the paper it lands on, so giraffe 25's, elephant 11's and frog 29's heads stay on their paper and their arrows come out short (giraffe 25's is 4.5 mm, nearly all head).
- The fixes listed at the end of round 7: leviathan 20's top line, traditional-frog 33's ends, short lines at small prints, tight returns, heart-card 5, manta-ray 27, fox 6 and skull-advanced 35.
- Whether an arrow that would print shorter than its own head is left out (chicken 16, round 8).
- The hook `'tip'` migration.
- Split `foldArrowLooks.ts`.
- Annotate polish: a Hook head on an edge, U to Arc keeping 4 mm, the too-short limit, the Behind row's name, a press on a tip loop's barb.
- `carriedFacts`, `turnedFacts` and `mirroredFacts` (`foldStepPicture.ts`) do not carry a fold arrow's `creased`, and the first two not its `under`: check whether that is the same slip as the wide corner.
- `diagramToPaperScene.ts` renders marks with no `<svg>` around them, so React warns about the clipPath's casing; main's paper clip does it already, and a tucked head's clip adds one.
- The Shape row's help does not mention the tip loop or the fold-and-unfold return.
- An analytics property for steps pulled with the new arrows.
- On main: a pull error drops every step; the Rotation slider stays on the drag after a turn that ends on a stop at a fractional angle (the range input rounds the stop, and React reports the rounding as a new move after the commit).
