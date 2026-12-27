# Recognise the folds between two crease patterns

Status: in progress, 2026-12-27.

## Goal

Given the crease patterns of two steps of a diagram, say which fold takes the paper
from one to the other, as the step Fold's own tool would make: a valley fold along
this line, an inside reverse fold of that point, a squash. Where a step makes several
folds, say them all, one after another. Where it is no fold we know, say that.

Two uses, the first of them in this change:

1. **Video export.** In a diagram's video only steps linked to Fold move today. Steps
   drawn from a crease pattern stand still. They are to fold too.
2. **Arrows and marks, later.** The Diagram draws a Fold step's arrow and fold line,
   and writes its words, from the step's operation. A recognised fold is such an
   operation, so a step drawn from a crease pattern can have them the same way. No
   part of this change draws any, but the answer holds all that they need.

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
  asks answered, and the state it leaves.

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

**Fold and compare** (`fold.rs`, `search.rs`). Nothing is named on the strength of its
motions. The engine makes the fold, and where the fold asks something (which way a
flap opens, which order the layers take) the pattern answers (`aim.rs`). A guess
stands when it only helps: less crease is left to change, none that was right has
changed, and no face that shows in the picture is covered. When nothing is left the
folds are the step.

**Several folds.** Paper that is not joined is asked about by itself, and so is the
paper beyond each line that changes, for a flap folded and its tip turned back. A
guess that stands is folded, and the rest is read again from there.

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
- **What held still**: the most paper that is drawn as it was, neither turned nor
  turned over. When that explains nothing, the most paper that moved as one.
- **What shows.** Wherever faces lie on one another, the one painted last lies on
  top. No fold may leave it otherwise. How deep hidden faces lie is only a guess, for a
  first step.
- **What is hidden** lies as it did in the paper that moved as one, and otherwise as
  the folds leave it. When a step cannot be folded from there, the hidden layers of the
  step before are put as this step shows them to have been, and it is tried again.

A picture made before faces were kept says none of this. Such a step moves only if
its pattern stacks in one way.

### 3. The bridge (`crates/oristudio-fold-wasm/src/recognise.rs`)

One call: from a state (or none), a pattern as rows of numbers, and the faces of its
picture, it answers with

- the state the pattern folds to, stacked as the folds leave it;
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

`stepPaperSource` gives a card's pattern and what its picture shows. A step that owns
its pattern has exact lines. A linked step keeps a drawing of it to a millionth of the
sheet, which is too coarse to fold; it reads Edit's exact lines while its link is
current, and otherwise counts as out of date, as a step linked to Fold does.

### 5. The video (`apps/web/src/diagram/video/`)

A step's paper comes from one of two places, the Fold sequence it is linked to or the
crease patterns, behind one interface, so the reader, the camera and the film do not
care which. For a crease pattern step:

- it plays its folds one after another, each as long as the same fold takes in a
  sequence, several quickened as today. A new crease is folded and unfolded;
- with no fold recognised, the paper moves in one go if there is a motion for that,
  and otherwise jumps, as a Fold step with no motion does. The window names the steps
  that jump, as it does now;
- its camera is its picture's: the picture's faces are laid on the state's, which
  gives the side, the turn and the size exactly;
- its marks, words, zoom, light and crease pattern stay as they are.

A diagram without crease pattern steps does nothing new: no engine is started for it.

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
  does, they are not the answer.

## Affected Areas

- `crates/oristudio-fold/src/recognise/`, new
- `crates/oristudio-fold/src/`: `crease_marks.rs`, `sheet_faces.rs` and `import/`,
  faster; `unordered.rs`, a layer order looked for around what is open; the compound
  folds, landed without their fixes for a search
- `crates/treemaker-flatfold/src/tables.rs`: the solver's tables, built faster
- `crates/oristudio-fold-wasm/src/recognise.rs`, new; `wire.rs` and the op modules
- `apps/web/src/fold/engine/`: the call and its wire types
- `apps/web/src/diagram/recognise/`, new; `apps/web/src/diagram/video/`
- `apps/web/src/fold/video/`: a step can turn out to start anew once it is read
- `implementation-plans/fold-video-export.md`, part 7
- `scripts/recognise-corpus.mjs`: counts what is recognised over a folder of files

## Checklist

- [x] An import spends its time on the pattern, not on its unfolded lines
- [x] The change between two states: panels, motions, seams
- [x] Guesses: one mirror, crimps, turns about a point, petals, precreases
- [x] Folding them: choices answered by the pattern, nothing made wrong
- [x] Several folds, folds undone, hidden layers put right
- [x] Our own fixtures, and random folds that lead to the pattern again
- [x] The bridge: operations written, each fold a landed step
- [ ] A card's pattern and layers, owned and linked
- [ ] The camera of a crease pattern step
- [ ] The video: folds, precreases, jumps, turns, mixed diagrams, notes
- [ ] Measured: recognised steps, time to the first picture, memory
- [ ] Looked at in the browser, start to end
