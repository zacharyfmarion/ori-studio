# Recognise the folds between two crease patterns

Status: built, 2026-12-28.

## Goal

Given the crease patterns of two steps of a diagram, say which fold takes the paper
from one to the other, as the step Fold's own tool would make: a valley fold along
this line, an inside reverse fold of that point, a squash. Where a step makes several
folds, say them all, one after another. Where it is no fold we know, say that.

Two uses, the first of them in this change:

1. **Video export.** In a diagram's video only steps linked to Fold move today. Steps
   drawn from a crease pattern stand still. They are to fold too.
2. **Arrows and marks, later.** The Diagram draws a Fold step's arrow and fold line,
   and writes its words, from the step's operation and what it landed. A recognised
   fold is such an operation, landed, so a step drawn from a crease pattern can have them
   the same way. No part of this change draws any.

Not in this version: steps shown in 3D or simulated, uploads, and folds Fold has no
tool for.

## Approach

```
card k ──► pattern + the layers its picture shows ─┐
                                                   ├─► recognise ─► folds, each a landed Fold step
card k+1 ► pattern + the layers its picture shows ─┘                    │
                                                                        ├─► motion ─► video (now)
                                                                        └─► marks, words (later)
```

### 1. The recogniser (`crates/oristudio-fold/src/recognise/`)

Pure engine code. It knows nothing of diagrams, cards or videos.

- `recognise(from, pattern, picture, limits)` reads a step's crease pattern after `from`,
  the folded state the step before left, with what its picture shows (part 2). A first
  step comes after nothing. A pattern that does not fold flat is refused, as Import CP
  refuses it.
- It answers with a `Step`: what was `Done`, and the step's own folded `state`, which
  the next step is read after.
- `Done` is `Nothing`, `Creased` (precreases), `Folded`, `Undone` or `Unknown`. The
  middle three hold the folds, each one of the engine's operations with everything it
  asks answered, and the state it leaves. `Creased` holds none where nobody could say which
  folds left the creases: a whole grid drawn in one step.

**Lay the pattern on the sheet** (`laid.rs`). The outline says where it lies, but a
square turned a quarter is the same square. A pattern is taken as it is drawn, unless
that loses a good part of the paper's creases and one of the other ways round has them:
paper keeps its creases, and some authors go on with a turned copy.

**Read the change** (`change.rs`). Cut the sheet along the creases of both patterns.
Each panel then has one motion from where it lay to where it lies: still, over a line,
along the table, or a glide. Between two panels lies a seam, with the letter it had
and the letter it gets.

**Guess** (`moving.rs`, `propose/`). The motions that a piece of joined paper makes
narrow it down to a few of Fold's tools:

| Motions beside still paper | Could be |
| --- | --- |
| over one line | valley, mountain, unfold, tuck; with creases inside it that turn round, a reverse fold or a sink |
| over a line, and along the table | crimp |
| over two lines, and about a point | squash, swivel, rabbit ear |
| over three lines, and about two points | petal, a swivel's two ends |
| none, only new flat creases | precreases, one for each line (`creases.rs`) |

Each guess is one of the engine's own operations: the line from the seams, the flap
from the paper that moves, the side from the letters. A family of tools is a file, so
another can be added without touching the rest.

A new flat crease does not say how it was folded. It is taken for the side with less
paper, turned toward the viewer unless the picture shows it folded behind, and for a flap
where not every layer has it. A flap goes the way that it is free to, whatever is shown.
Near an edge with a strip folded behind it, the flap with the crease in its top layer alone
would be all the rest of the model. Then it is the edge that was turned over, and the strip
with it.

**Fold and compare** (`fold.rs`, `search.rs`). Nothing is named on the strength of its
motions. The engine makes the fold, and where the fold asks something (which way a
flap opens, which order the layers take) the pattern answers (`aim.rs`). A guess
stands when it only helps: less crease is left to change, none that was right has
changed, and no face that shows in the picture is covered. When nothing is left the
folds are the step.

**Several folds.** Paper that is not joined is asked about by itself, and so is the
paper beyond each line that changes, for a flap folded and its tip turned back. A
guess that stands is folded, and the rest is read again from there. What is found first
can be a roundabout way: of two flaps folded over one another the upper one, and then the
lower one tucked under it. So plain folds alone are looked for as well, in as few as can
be, and they are the answer where they need no more folds. How few that is can be read
off: a plain fold is over one line, and paper that moved one way moves in two ways after
it at most.

**Folds undone.** A step that opens something is often no operation of its own. Read
backwards it is one, and is told as that fold undone, when that is the simpler
account.

Work is bounded by counts, never by a clock, so the same two patterns always get the
same answer.

### 2. What a picture says (`picture.rs`, `goal.rs`, `layers.rs`)

A crease pattern does not say how its layers lie, which side is seen, or which paper
held still. The step's picture does. For each face it is told a point of it, its turn
on the page, which side is up and how deep it lies, and what the picture paints, back
to front.

- **Which side, which way up.** The states are seen as the picture is, so a fold is a
  valley or a mountain as someone looking at it has it.
- **What held still** (`held.rs`): the most paper that is drawn as it was, turned only
  as the diagram says the model is turned in between. If that is only a small flap, it is
  first taken to be the most paper that moved as one: a flap folded behind looks as it did
  once the model is turned over. Where the one explains nothing, the other is tried.
- **What nobody could tell** (`symmetry.rs`). A square, or a base that is the same from
  both sides, can lie another way in the next picture, and its author may not know: they
  have the crease pattern of each step folded anew. Taken at its word, the model would
  turn over by itself in the middle of a fold. So the step is told as if the model had
  been turned whichever way leaves the most paper as it was drawn. For that every fold
  and every layer has to lie where one like it did. Creases that lie flat only have to
  where they show: paper keeps one of every fold that was opened again.
- **What shows.** Wherever faces lie on one another, the one painted last lies on
  top. Pictures are kept rounded, so that is read away from where a piece of them ends. No
  fold may leave it otherwise. How deep hidden faces lie is only a guess, for a
  first step.
- **A picture of parts.** One whose layers are spread keeps only the parts of its faces that
  show, cut apart and in no order. There a part drawn within the outline of another face
  lies on that. What peeks out from under the layer that covers it does so because of the
  spread, so how it lies is a guess again.
- **What is hidden** lies as it did in the paper that moved as one, and otherwise as
  the folds leave it. When a step cannot be folded from there, the hidden layers of the
  step before are put as this step shows them to have been, and it is tried again.
- **Pictures that contradict one another.** Paper that showed lay as it was drawn. Where the
  next picture has it otherwise and no fold can have put it so, the step says that too: its
  first operation is Fold's own for putting layers in another order, and the folds are found
  from there. It is told so only when nothing else explains the step. A picture that
  contradicts its own crease pattern, showing a flap in front that the pattern has behind,
  is of no paper there could be. It is refused.

A step can also be shown as its crease pattern. Then its picture is of the sheet lying
open, and the mountains and valleys on it are folds still to be made: the paper has a
crease there only where the step before left one. So it is with a crease that the step
itself is to make (part 4). Once that is made, the picture can say it was folded behind.

### 3. The bridge (`crates/oristudio-fold-wasm/src/recognise.rs`)

One call: from a state (or none), a pattern as rows of numbers, and the faces of its
picture, it answers with

- the state the pattern folds to, stacked as the folds leave it, and where the pattern
  lies on its sheet;
- the state the folds start from, where that is not the one given: turned as nobody
  could tell, or with its hidden layers put right;
- the folds, each a real step: its operation and choices as the document stores them,
  landed the ordinary way, with its handle. Whatever asks a Fold step for its motion,
  its action or its scene can ask one of these.

A fold is written as someone would have picked it (`recognise/written.rs`): along a
crease the paper has, where it follows one, and otherwise through two points of the
paper. What lands is compared with what was found, so a step that would not make the
fold is never handed on: the answer is then `unknown`.

`Op` learns to be written as well as read. A test makes each operation from its own
text again, so the two cannot drift.

The state of one card is the start of the next, so each pattern is read once, and the
layers nobody sees follow from the folds that made them.

### 4. The diagram (`apps/web/src/diagram/recognise/`)

- **A step's paper** (`stepPapers.ts`, `stepPaper.ts`) is its pattern and what its picture
  shows. A step that owns its pattern has exact lines. A linked step keeps a drawing of it
  to a millionth of the sheet, which is too coarse to fold; it reads Edit's exact lines
  while its link is current (`stepLines.ts`). Once the pattern has changed or is gone it is
  out of date, as a step linked to Fold is. With no pattern open in Edit there is no
  telling, and the step stands still.
- **Shown as its crease pattern**, a step has its sheet lying open if its folds are not
  there in the step before and are in the next one (`openSheet.ts`). Otherwise that is the
  whole pattern of a model already folded, which says nothing of how the paper lies.
- **Creases of a step's own** (`foldLines/creasesToMake.ts`). A step's pattern is the paper
  as the step finds it, but a diagram is also drawn with it as the step leaves it: "fold and
  unfold", a dashed line, and under that line the crease, there from the start. By the
  patterns alone the step before made it, and the video folds it before the step that shows
  how. What tells the two apart are the mountain and valley lines the author drew. A new
  crease that lies flat under one is that step's to make, folded the way the line says,
  unless the step before has a line along it too. The paper starts without it. That is said
  crease by crease, for a step can come with some that it makes and some that the one before
  made. A line can also show what the step folds along a crease that the one before made. It
  is taken for that where the next step has the crease folded and the one before does
  nothing but make creases, by the patterns, unless that one has lines of its own that run
  along none of them.
- **An older picture** does not say which piece of the paper each of its faces is. It is
  folded once more to learn that, before the video is planned. If its paper comes out
  drawn elsewhere, the step is out of date.
- **The engine** is asked by `stepRecogniser.ts`, which holds a state for as long as the
  next step may need it. What it answers says where the picture lies on the paper
  (`pictureOnPaper.ts`): the picture's faces laid on the state's give the side, the turn
  and the size. A picture that does not fit its paper gets none.
- **Turns between two steps** go to the engine as how the model lies by then
  (`turnedView.ts`), so a fold after "turn over" is found on the side that shows.
- **How the paper gets there** is `recognisedMoves.ts`: the folds as moves from one state to
  the next, each with the fold it makes. The folds of an undone step were found the other
  way round, from the later paper to the earlier, so its moves run against them. The moves
  are what arrows and words can be made from later.

### 5. The video (`apps/web/src/diagram/video/`)

A step's paper comes from one of two places, the Fold sequence it is linked to
(`diagramVideoSequence.ts`) or the crease patterns (`diagramVideoRecognised.ts`), behind
one interface (`diagramVideoEngine.ts`), so the reader, the camera and the film do not
care which. As in a sequence, a step plays what takes its paper to the next picture:

- **Between two crease patterns**, the folds found, one after another, each as long as the
  same fold takes in a sequence, several quickened as today.
- **A new crease** is folded and unfolded where that is all a step does. One that a fold
  leaves as well only comes up once the fold is made, and so does one that a picture adds
  after the folds of a Fold step. A grid comes up at once.
- **Creases that a step tells to make** are made by that step, and what else it does is
  told from the paper that has them. They are folded and unfolded where that is all it does.
  Where it moves paper too, that starts without them and lands with them. They are made all
  the same where there is no next picture, or no telling what leads to it.
- **From a Fold step to a crease pattern**, the step's own folds, then what is found.
- **From a crease pattern to a Fold step**, the paper in one go, if there is a motion for
  that. The sequence says how its state was folded, not how it follows from the picture.
  Where only creases tell the two apart, the step makes those it tells to make, and the
  others come up at once.
- **With no fold recognised** the paper moves in one go if there is a motion for that. If
  not, it jumps, where the next pattern is known to grow out of this one. The window names
  the steps that jump, as it does now.
- **Layers in another order** and nothing else, where two pictures contradict one another:
  a jump too, as that step is in a sequence, for nothing is seen to move.
- **Layers that a picture hid** and the next one shows are put right without a word: nothing
  of them can be seen before.
- **A pattern of another design** starts anew, and fades in. The comparison the lines
  between steps use says so at a glance, whichever way round the next one is drawn, and the
  engine, which can take long over two dense patterns, is not asked. Nor is it for a picture
  whose paper nothing is done to before the next one starts anew: that is shown as the
  picture it is.

A step's camera is its picture's. Its marks, words, zoom, light and crease pattern stay as
they are. Steps that are out of date stand still and are named with those of Fold.

A diagram without crease pattern steps does nothing new. The recogniser is made only once
some step starts from one.

### Choices made, and why

- **Land it, then compare.** Naming a step from its motions alone is fast and often
  wrong: a tuck and a valley fold move alike. The engine is the only judge that the
  answer can be folded, and it hands us the state, the motion and the marks for free.
- **Fold's own operations as the answer**, not a list of names. Everything downstream
  of a Fold step already works from them.
- **"Unknown" is an answer.** A wrong name would draw a wrong arrow.
- **One fold after another**, not all at once: that is how a sequence's Repeat and
  merged steps play today.
- **The picture's layers win.** Where the folds would show another layer than the card
  does, they are not the answer. The film stops at every card, and must show what is on it.
- **The author's lines say whose a crease is.** What the app drew says nothing here: it was
  drawn by the patterns. To make the new creases first and then the folds, whatever step it
  is, would need no lines, but where the next picture has a crease folded the fold is what
  makes it.
- **A turn that nobody could see is not one.** Of the ways a model that looks the same can
  have been turned, the one with the least to explain is told.

## Affected Areas

- `crates/oristudio-fold/src/recognise/`, new
- `crates/oristudio-fold/src/`: `crease_marks.rs`, `sheet_faces.rs` and `import/`,
  faster; `unordered.rs`, a layer order looked for around what is open; the compound
  folds, landed without their fixes for a search; `fold/halfway.rs`, how a precrease
  through chosen layers is folded on the way, where it jumped before
- `crates/treemaker-flatfold/src/tables.rs`: the solver's tables, built faster
- `crates/oristudio-fold-wasm/src/recognise.rs`, new; `wire.rs` and the op modules
- `apps/web/src/fold/engine/`, `workers/foldSequenceWorker.ts`: the call and its wire types
- `apps/web/src/diagram/recognise/`, new; `apps/web/src/diagram/video/`
- `apps/web/src/diagram/foldLines/creasesToMake.ts`, new
- `apps/web/src/diagram/`: `annotate/faceOverlap.ts`, `capture/linkStatus.ts`,
  `capture/stepPaperFaces.ts`, `document/neighbourSteps.ts`,
  `foldLines/`, `pictures/storedScene.ts` and `zoom/faceStretches.ts`, which the video now
  shares; `zoom/areaStatus.ts`, whose enlarged steps can only be placed by pictures that
  have the faces of their paper; `store/workspaceStore/diagramPatternSources.ts`, where the
  Diagram reads Edit
- `apps/web/src/analytics/`: whether a diagram's exported video had such steps, and for how
  many it was made out how their paper moves
- `crates/oristudio-fold/src/spatial/transition/`, `apps/web/src/fold/video/`: a motion can
  change the order its layers are drawn in on the way, for a step that opens or closes many
  folds at once (`stacking.rs`); a crease that ends within the paper is drawn until the
  paper folds along it, where it was gone from the first moment (`marks.rs`); a step can
  turn out to start anew once it is read
- `implementation-plans/fold-video-export.md`, part 7
- `scripts/recognise-corpus.mjs`: counts what is recognised over a folder of files

## Measured

On an M1 Max with ten cores and little else to do. The private diagrams are all there
are at hand: 28 with steps drawn from crease patterns, 951 steps, each counted once where
several files hold it. Two numbers with "then" between them are from before and after this
change.

| What | Result |
| --- | --- |
| Folds of the external corpus, each made with one of Fold's tools, told from the two crease patterns and their pictures | 2,481 of 2,493 (99.5%): 2,350 by the same name, 131 as another fold that leaves the same paper, such as a tuck for a mountain fold |
| The same from the crease patterns alone | 2,470 (99.1%) |
| Steps of the private diagrams that change the paper | 602; it is told what was done in 402 (67%), and the paper moves in 351 (58%) |
| New creases that are all a step makes | folded and unfolded in 95 of 98 steps |
| Steps that tell to make creases their own pattern has already | 42, in 5 of the diagrams |
| Folds that are told | the paper moves in 234 of 304 steps; it jumps in the others, for the motion engine has no way for it |
| Steps that nobody could name | the paper moves in one go in 22 of 200, and jumps in the others |
| Telling one step | median 23 ms, 9 in 10 under 0.3 s, longest 2.7 s |
| Working out its motion | median 10 ms, 9 in 10 under 0.2 s, longest 2.2 s |
| Press to play, nine diagrams of 16 to 66 steps | 1.1 to 2.6 s, then 1.1 to 2.8 s; none more than 0.4 s later |
| The same, 10 steps with dense patterns | 1.1 s, then 3.0 s |
| The same, 151 steps | 7.8 s, then 18.5 s |
| The same for the largest diagram, whose 205 steps now make 17 minutes of video | 7 s, then 78 s, while the window counts the steps |
| Memory at the most | about 1 GB either way; for the two largest 2.2, then 2.3 GB, and 2.5, then 2.6 GB |
| WebKit, the built site | the diagram of 16 steps ready in 0.9 s, that of 151 in 21 s; 74 s of video at 1080 × 1080 made in 6.3 s |
| Fold's engine, gzipped | 2.57 MB, then 2.73 MB |
| Motions there already were, in Fold's sequences and between those steps | 11,027 compared; none that moved jumps now |

Of the 78 s, telling the steps takes 40 and their motions 29. No one part of either stands
out. Half of the telling goes to steps that end unknown, once everything has been tried.
To try less does not help much: with 6 guesses for a step in place of 30 it is a seventh
quicker, and below 20 some answers change. To try more does not help at all: with 1,000 no
other real step is told. What would help is to keep the answers from one opening of the
window to the next, or a second engine that works out the motions meanwhile.

## Checklist

- [x] An import spends its time on the pattern, not on its unfolded lines
- [x] The change between two states: panels, motions, seams
- [x] Guesses: one mirror, crimps, turns about a point, petals, precreases
- [x] Folding them: choices answered by the pattern, nothing made wrong
- [x] Several folds, folds undone, hidden layers put right
- [x] Our own fixtures, and random folds that lead to the pattern again
- [x] The bridge: operations written, each fold a landed step
- [x] A step's pattern and layers, owned and linked, older pictures too
- [x] The camera of a crease pattern step
- [x] The video: folds, precreases, jumps, turns, mixed diagrams, notes
- [x] Models that look the same turned do not turn by themselves
- [x] A pattern drawn turned round is laid as its creases lie
- [x] Layers that part one after another in one step are always drawn in order
- [x] Pictures that keep only what shows, and pictures that contradict one another
- [x] Creases that a step's own lines tell to make are made by that step
- [x] Measured: recognised steps, time to the first picture, memory
- [x] Looked at in the browser, start to end
