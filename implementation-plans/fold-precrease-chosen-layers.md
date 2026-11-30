# Fold: a precrease through chosen layers

## Goal

Let a Fold workspace Precrease crease only the layers the user chooses, as a
fold and unfold that could really be made, for the whole line and for a
segment or a pinch. Today a precrease folds its seed with the fold's closure
and back, so it creases every ply joined to the seed anywhere on the moving
side — round a flap's tip, across a cover — whatever the seed. Tutorials say
"crease only the top flap", and a later Collapse often needs a crease in one
hidden layer group. The private Fold corpus has three kinds of step this
blocks: Import CP steps that only add crease marks in a few flap layers, the
Precrease + Collapse fallback for swivel-like steps (stray flat creases, or no
precrease that reaches the plies under a body), and a precrease seeded on a
thin tail that creased far more than the tail.

## Approach

**Why every joined ply is creased today.** `State::precrease` is
`fold_as(seed)` then a fold back of exactly the faces that moved. The fold's
closure (`fold/closure.rs`) grows the seed by rule (i), adjacency across every
crease with an end on the moving side — a flap's tip, its far edges — and rule
(ii), the paper above it that it cannot rotate through. A seed is a flap or a
depth, both closed by those rules, so the precrease splits every face of the
closure that the line crosses. A partial precrease marks the same faces.

**The rule for chosen layers.** A precrease through chosen layers splits (or,
with an extent, marks) a set S of the faces the line crosses within the
extent. It is a fold of S's moving pieces and back, with paper free to bend
everywhere except on the line: a join the crease never reaches drags nothing
in, and a cover is lifted. On the line the paper cannot bend, so S must be a
union of classes of one relation, *joined on the line within the extent*:

- two faces sharing a crease the line crosses at a point inside the extent
  (a folded edge between two layers, or a flat crease inside one layer);
- at a vertex on the line inside the extent, two crossed faces whose moving
  parts meet there, through creases whose images leave the line on the moving
  side (and the uncrossed faces between them), with no crease along the line
  between them — the moving parts of one fold, which cannot part at a point.

Joins on the stationary side do not count: the paper there does not move. The
local flat-foldability argument (each vertex on the line is a cycle of pieces
whose groups switch only at a split face or a crease along the line) is in
`fold/chosen.rs`'s module docs. S is the chosen faces closed under that
relation, so a chosen set can always be completed; the closure policy says
what to do when it must be: include the joined faces (the default, reported
as added), or refuse with `layers_joined` ("can't be creased alone"). A chosen
layer the line does not cross within the extent refuses with
`layer_not_crossed`. Creases already along the line are left as they are.

**What is chosen.** The op's seed, as for every fold, read as layers: a flaps
seed's points name the display layers (faces joined across flat creases) they
lie on, a depth seed the top layers at its point, `all` every crossed layer.
Stored as `layers: 'chosen'` on the precrease op beside its seed; without the
key a precrease reads exactly as before. An older build reads a key it does
not know and locks the step, as for the swivel's `otherEnd` and the pleat's
`end`, so the format version stays. Repeat carries it with the op.

**Landing.** The whole line splits S along the line in place — nothing turns —
with flat chords carrying the letter the fold would leave (valley iff the fold
turns the face's front toward itself); the order is carried pair by pair. A
partial one marks S within the extent, as today's marks.

**The tool.** The Precrease tool's Layers section picks layers: a row, a flap
chip (all of its rows) or a click on the paper (the top layers there) chooses
them. Nothing picked is today's default, the top flap carried as before.

**Joined layers are one pick.** Layers joined on the line can only crease
together, so the section never lets one be picked without the others: the
engine answers the classes of crossed faces for the line, side and extent
(`State::chosen_layer_groups`, with the folded edges that join each), and a
row picks every row holding a face of its class. Both rows read as selected,
the count is the rows selected, and what is creased is what is selected, never
more. While a pick joins several layers, a line under the rows says why
("Layers 1 and 2 are joined by a fold the line crosses, so they crease
together.") and the joining folded edges are lit on both panes; hovering a row
lights only the faces its pick creases. The step sentence names the layers:
"…, creasing only the 2 layers shown."

## Affected Areas

- `crates/oristudio-fold`: `fold/chosen.rs` (rule, landing, depth choices),
  `fold/partial.rs` (marks of a given face set), `anchored.rs`, `refusal.rs`,
  cross-section rows' witnesses.
- `crates/oristudio-fold-wasm`: the precrease op's `layers`, analyse / action /
  apply / depth choices through the chosen path.
- `apps/web/src/fold`: document types and file reader/writer, step builder,
  tool state and Layers section, refusal notices, step sentence, analytics,
  i18n.
- Diagram marks come from the step's picture, so they follow.

## Checklist

- [x] Engine: rule, whole-line landing, partial marks, refusals, depth choices.
- [x] Engine tests on synthetic models (top flap, under a cover, join drags,
      refusal, extent, every existing precrease unchanged).
- [x] Bridge: `layers: 'chosen'` through analyse, action, apply, depth choices.
- [x] Web: document, reader/writer, older-build lock, step builder, Repeat
      (carried by the op's spread, unchanged).
- [x] Web: Precrease Layers section picks layers; preview, commit, notices.
- [x] Analytics property (`precrease_layers`) and i18n.
- [x] Lint, typecheck, vitest over the fold folders; cargo fmt/clippy/test.
- [x] In-app check with screenshots; Diagram marks.
- [x] Private corpus: two Import CP swaps, two blocked designs retried,
      stray-crease check, 113-model replay.
- [x] Draft PR (#701).
- [x] Joined layers one pick: engine groups query and bridge, picker groups,
      reason line, lit joining edges, hover lights the pick, tests.
- [x] Step sentences name chosen layers (22 sentences × 9 locales).
- [x] Before/after page (main and the first build against this one).

## Follow-ups

- Partial precreases are still marks, which a later Collapse cannot fold
  along; chosen layers did not need that changed.
- Creases already along the line are left as they are by a chosen-layer
  precrease; re-lettering only the chosen layers' flat creases there would
  need a canonical choice of which run turns at each crease along the line.
