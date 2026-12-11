# Fold Collapse: new creases, and creasing through all layers

## Goal

Fold's Collapse tool can only set creases the paper already has
(`implementation-plans/fold-collapse-existing-creases.md`). This plan lets it
draw new ones and fold a whole stack in one go. It builds on draft PR #797
(`implementation-plans/fold-collapse-lines-and-letters.md`) and replaces that
PR's first change.

1. **One segment per click again.** #797 made a click set a whole line through
   flat creases. That is taken back: a click sets the piece under it, from
   crossing to crossing. A collapse often changes a line's letter partway along
   it, and new creases cut existing lines, so the piece is the right unit.
   #797's other two changes stay: Valley and Mountain are read on the face
   clicked, and the model's creases are drawn in Edit's inks.
2. **Two modes.** *Existing* sets a crease the paper already has, as today.
   *New* draws a crease the paper doesn't have, by placing its two ends, on
   either pane.
3. **Three letters: Mountain, Valley, Auxiliary.** Auxiliary is today's
   "Open" under the name Edit uses: a flat line. For an existing fold it means
   unfold it; for a new line it means a flat crease that isn't folded.
4. **Crease through all layers.** With this toggle on, a line drawn on the
   folded figure creases every layer under it. Each layer is folded the way
   the line was drawn, as seen from the viewer. A rabbit ear through three
   layers is then four lines, not twelve.

## Approach

### What a click and a line do

|                      | Toggle off                                                          | Crease through all layers                                            |
| -------------------- | ------------------------------------------------------------------- | -------------------------------------------------------------------- |
| Existing, either pane | Sets the piece clicked                                             | Sets the piece clicked, and every piece lying on it in the other layers |
| New, folded figure   | Creases the top layer where the line starts, as far as that layer lies flat along it | Creases every layer the line crosses                                 |
| New, crease pattern  | Creases the line as drawn on the sheet                              | Creases the line as drawn, and every layer lying on it in the folded figure |

**Letters.** A layer facing the viewer takes the letter in hand, and a
turned-over layer takes the other one. This is the rule #797 already uses for
the face clicked (`collapseLetterOnSheet`). It is the physics of folding a
stack together: every layer bends toward the viewer, so a layer showing its
back gets a mountain on the sheet. Where the layers alternate which side faces
up, the letters alternate down the stack. A roll fold, where two neighbouring
layers face the same way, gives them the same letter. On the crease-pattern
pane a letter is the sheet's front, as today. Layers added by the toggle take
their letter from their facing, relative to the face of the part drawn.
Auxiliary has no letter to set, but a new flat line remembers one, as a
precrease does: valley as seen, by the same rule.

**Why "the top layer where it starts" when the toggle is off.** The other
reading, "the paper you see at each point along the line", fails in the common
case. A line overshoots the edge of a flap onto the paper below, and that paper
gets a crease starting inside it, which can't fold, so it is refused at a
point the user cannot see. Following the layer where the line starts makes an
overshoot past a raw edge harmless: it is clipped. The line stops at a folded
edge, because creasing one layer up to a fold isn't flat-foldable (it is a T),
and the engine says so at that point.

**What gets refused, and why that is right.** The engine's vertex check
(Maekawa, Kawasaki) already judges new folds once they are part of the derived
pattern. No new geometry rules are needed:

- A fold that ends inside the paper is refused at its end. The status line gets
  its own wording for this case: "A new crease ends inside the paper here."
- A straight fold across an existing fold must be perpendicular to it, with
  opposite letters on its two sides.
- With the toggle on, every vertex the line passes through stays
  flat-foldable, because folding the whole stack along a line is a real fold.
  The pieces in two layers joined by a folded edge meet on it as mirror
  images, which always passes. What can still fail: an end inside a lower
  layer that reaches past the line, or layers that can't move because
  something holds them. The engine's order check reports the second.

**Lines along lines.**

- A part of a new line that runs along an existing crease or crease mark sets
  that crease. It becomes an Existing pick, and nothing new is added there.
- A part along the paper's edge adds nothing.
- With the toggle on, a part along a folded edge adds nothing to that edge's
  layers. They aren't crossed (the "crossed" test in
  `crates/oristudio-fold/src/fold/chosen.rs`), and folding the stack there
  doesn't bend them.
- With the toggle on and drawing on the crease pattern, two parts of the line
  can land on each other in the folded figure and need opposite letters, for
  example a line drawn across a book fold. That line is refused at once and
  nothing is added. The status line says: "This line folds onto itself. Draw
  it on one side of the fold, or turn off Crease through all layers."
- With the toggle on in Existing mode, pieces lying on the clicked piece are
  set whole. A piece whose two sides face opposite ways (a folded edge) is
  left alone, since no letter is right for it.

### Drawing a new crease

- **Gesture: click, then click.** This is the second of Edit's two gestures
  (`cp-workspace/tools/dragLineTool.ts`). The first click places the start,
  shown as a dot, and a live line follows the pointer. The second click places
  the end. Clicking the start again lets go of it. On touch it is tap, then
  tap. A drag on a Fold pane pans it, so press–drag–release is not in this
  version. Adding it needs an opt-in drag claim on the shared surface input,
  shaped like `orbit` in `cpSurfaceInput.ts`, and panning would need another
  route while New is in hand. It is listed as a follow-up.
- **Snapping.** These apply while Snap to points is on (the switch Free line
  uses, shown in New mode). An end snaps first to a crease end or crossing,
  including those of new lines drawn so far, a piece's midpoint or a paper
  corner. Failing those, it snaps to the nearest point on a crease, a crease
  mark, a new line or the paper's edge. Snapping onto a line is new in Fold.
  Without it, a line through all layers can't end exactly on a flap's side,
  and overshooting the side would crease the paper under it. Option, or the
  Free point latch on touch, puts an end anywhere, as everywhere else in Fold.
  An end may lie off the paper; the line is clipped to it.
- **Snap targets come from Collapse's own pieces**, built in the tool, never
  from the worker's pick index. The worker rebuilds that index after every
  landed preview and it is null meanwhile, which is why Collapse already keeps
  its own pieces (`useFoldCanvasVerbs.ts` `hitIn`). Snap reach is Fold's radii,
  as Free line uses, not Edit's wider reach.
- **Feedback at every step.**
  - Hovering shows a ring at the snap.
  - While the end is being placed, the line is drawn in its letter's ink on the
    pane drawn on.
  - The other pane shows, live, exactly the pieces the line will crease. That
    is one piece or many: drawn on the figure, a line through all layers lands
    in several places on the sheet; drawn on the sheet, a line bends where it
    crosses folds.
  - New pieces, once added, are drawn like picks, faint behind paper.
  - In Existing mode with the toggle on, hovering a piece lights every piece a
    click would set.
- While Collapse asks for a layer order (several fit), drawing is off, as
  picks are.

### Pieces, picks and new creases

- **Tool state** gains four things: the mode, the toggle, the placed start of a
  line, and the new creases (sheet stretches with a letter). Picks of existing
  creases are kept as today. Like the rest of `foldToolState.ts`, none of it is
  saved or put on the document's undo history; Enter commits one step.
- **Pieces** are the parent's creases and crease marks plus the new creases,
  all cut wherever two cross or one ends on another. A new line cuts an
  existing crease into two pieces that can be set separately (a reverse fold
  changes a crease's letter at the new line), and is itself cut at every crease
  it crosses.
- **Picks are kept by the stretch of sheet they cover**, not by piece ends, so
  when new lines re-cut the pieces, both halves of a picked piece stay picked.
  Today `picksOn` would drop them.
- **Removing a new line.** Clicking a new piece in Existing mode with its own
  letter removes it, and with another letter changes it. So drawing a line long
  and then trimming it works as in Edit.
- **The toggle is worked out when the line is drawn**, through the figure on
  screen, and stored as plain sheet stretches. Once a preview lands, the user
  draws on the collapsed figure, which a replay from the step before cannot
  see. Storing intent ("through all layers along this segment") and expanding
  it in the engine on replay, as Precrease's chosen layers does, would fold a
  different stack from the one drawn on. Stored stretches keep the step exactly
  what was drawn, replay it unchanged, and keep layer logic out of the engine.
  The geometry follows `fanGivenCreases` (`fold/tools/vertex/fanGeometry.ts`),
  which already creases through layers in TypeScript:
  - Each face the line crosses gets the chord of the line inside it.
  - The chord is mapped back to the sheet through the inverse of that face's
    transform.
  - Its letter flips where the transform's determinant is negative.
  - Faces that share one transform (a layer cut by precreases) are merged, so
    a layer gets one stretch rather than many.
  - The crossed test and tolerances mirror the engine's (`TOL`,
    `MIN_FEATURE`), so the two agree on what is crossed.
- Moving to another step lets go of everything Collapse holds, since it was
  drawn on that step's figure.

### Undo and Esc

- **While Collapse holds anything, Undo and Redo step through its own edits.**
  Each click or line is one entry, a line through all layers included.
  Undo does not reach the document while Collapse holds anything. Today Cmd+Z
  undoes the step before, which changes the step Collapse works on and drops
  its picks; with lines drawn, that loses more work. This is new behaviour. It
  follows the rule from the hold-still review that a pick is undone with Undo.
  The hook is the Fold workspace's `undo`, reached from `edit.undo` in
  `commands/menuActions.ts`. A dialog takes its history the same way
  (`registerModalHistory`).
- **Esc** first lets go of a placed start, then clears everything set, then
  puts Collapse down. Today it does the last two.

### The window

The mockup is linked from the PR. The window is pinned by its bottom edge, so a
row that appears or disappears moves only what is above it. Everything that
changes between the modes therefore sits above the mode row, and nothing below
it moves when the mode changes (the "nothing that appears may move the control
being edited" rule).

```text
Collapse                                    4 settings
INSTRUCTIONS
Fold along creases it has or new ones you draw.
  1. Click where the new crease starts.
  2. Click where it ends.
Hold Option to put an end anywhere.
Enter collapses; Esc lets go of the creases set.
──────────────────────────────────────────────
Snap to points                     ( on)   ← New mode only
──────────────────────────────────────────────
Crease                 [ Existing |  New  ]
Set to                 [  V  |  M  |  A   ]
Crease through all layers          (off )
3 creases set
Folds flat.
──────────────────────────────────────────────
[ Cancel ]                     [ Collapse ]
```

- **Crease** is a `SegmentedRow` with "Existing" and "New", whose tooltips are
  "Existing crease" and "New crease". It is the first row of Collapse's own
  section, which renders below the shared Snap to points section
  (`FoldToolWindow.tsx`). So Snap to points appearing in New mode is above it,
  as the pinning needs.
- **Set to** keeps Fold's kind order and marks for Valley and Mountain
  (`FoldKindMark`, as the Valley and Mountain fold tools draw them).
  Auxiliary takes the Precrease kind's mark, since a flat crease is what a
  precrease leaves. That frees the solid line, which means "existing crease"
  elsewhere in Fold.
- **Crease through all layers** uses the same words as Precrease's fix of that
  name, under a key of its own. It works in both modes.
- **Defaults and memory.** The mode and the toggle are kept between Collapses,
  as Snap to points is. They default to Existing and off: today's behaviour.
- **Keys.** While Collapse is in hand, Z picks New and C picks Existing. These
  are Fold's Free line and Existing crease keys, routed through
  `selectLineMode` as Repeat's are. No letter keys are added: Edit's A, S, D
  and F already mean other things in Fold.
- **Words.**
  - Existing mode keeps "Click a crease to set it to the letter below."
    (#797's "line" wording is reverted).
  - New mode: "Click where the new crease starts." (touch: "Tap…"), then the
    existing "Click where it ends."
  - #797's one-segment notes are removed, and Option goes back to meaning "put
    it anywhere".
  - The tool's help becomes "Fold along creases it has or new ones you draw:
    set each to valley, mountain or auxiliary."

### Engine and file

The op gains two optional lists:

```ts
interface FoldCollapseOp {
  kind: 'collapse';
  creases: FoldCollapseCrease[]; // existing creases set, as today
  newCreases?: FoldCollapseNewCrease[]; // { a, b, to: 'mountain' | 'valley' }
  newMarks?: FoldCollapseNewMark[]; // { a, b, letter: 'mountain' | 'valley' }: a new flat line and the letter it remembers
  orderJson: string;
}
```

- **Written only when not empty**, so every existing step keeps its bytes and
  its fh1 digest (`foldDigest.ts`), and there is no format bump. A build
  without these keys locks such a step as newer (`readOp`) rather than misread
  it. `creases` may now be empty, and the reader's "at least one crease" rule
  becomes "at least one in any list".
- **Engine** (`crates/oristudio-fold/src/collapse.rs`):
  - Accept both lists, and refuse an empty Collapse only when all three are
    empty.
  - Make each list canonical (merged and sorted) on its own, as `creases` is.
  - Insert new folds into the derived pattern as Mountain/Valley segments, so
    the existing vertex check and Import judge them.
  - Add new marks after the import, trimmed by existing lines, with `made_at`
    set to this step. Import stamps marks with 0, which would hide them from
    the Step pane's "Adds N crease marks" and from the step highlight.
  - New folds get this step's `made_at` from the existing retime, so the Step
    pane's counts, the instruction lines and the Diagram's marks need no
    change.
  - Refusals that carry an index name their list.
  - Add one new guard code for a new line that runs along an existing line or
    the paper's edge. The tool never sends one; it exists so a hand-edited
    file fails clearly.
  - Rewrite the module docs: Collapse no longer "draws no line".
- **Bridge and registries.** The wasm request takes the lists. The wire op
  writes them with `skip_serializing_if` empty and `deny_unknown_fields` on the
  new entries. Both key registries (`crates/oristudio-fold-wasm/src/keys.rs`
  and `OP_KEYS` in `foldSequenceFile.ts`) learn the keys. The reader and writer
  change too. The engine client re-maps the request field by field
  (`foldEngineIoCalls.ts`), so it would silently drop the lists if missed. The
  worker and the refusal mirror change too; the mirror's parity test
  hard-codes the code count.
- **Words.** "Collapse along existing creases." (`stepSentence.ts`) becomes
  "Collapse, adding new creases." when the step adds any. The Diagram's
  "Collapse." stays.

### Analytics

The collapse branch of `fold step added` gains:

- `new_creases`: a bucketed count, with 0 as its own bucket;
- `through_all_layers`: a boolean;
- `drawn_on`: `none`, `folded`, `crease_pattern` or `both`.

All are enums or buckets, and no geometry is sent. `docs/analytics.md` is
updated.

### Delivery

#797's branch is the feature branch. The revert is its first new commit, and
#797 stays the one PR for QA, retitled. Ultracode is on, so the build runs as
waves of agents in worktrees off this branch, merged here on local green:

1. **Revert** (me, inline).
2. **In parallel:**
   - **A, engine and file:** Rust, wasm and the TS document, with their tests.
   - **B, geometry:** pure TypeScript with no UI. It turns a line into sheet
     stretches with letters, builds the cut pieces, keeps picks by coverage,
     finds the pieces lying on a clicked piece, and supplies snap targets.
3. **C, tool, window and words**, once A and B are merged: state, keys,
   Undo/Esc, hit testing and picking, marks and previews, the window, words in
   nine languages, analytics, and flow tests on both panes.
4. **Integration and QA** (me): build the wasm, validate everything locally,
   and check in the browser on both panes. Cases:
   - the book fold below;
   - a rabbit ear through every layer of a three-layer flap;
   - drawing on the crease pattern, with the toggle off and on;
   - Existing mode with the toggle on;
   - each refusal;
   - Undo and Esc.

   Then one review and one fix.

**The example the mockup draws.** A sheet is folded in half (the right half
over the left, so it shows its back), and a valley is drawn across the folded
figure through all layers:

- On the sheet, the left half's crease is a valley and the right half's a
  mountain.
- At the centre that is three valleys and one mountain, all at right angles,
  so it folds flat: the sheet folded in quarters.
- With the toggle off, only the top layer (the right half) is creased, and the
  engine refuses at the folded edge: a T, two valleys and a mountain.

### Not in this PR

- Press–drag–release drawing, if wanted after QA.
- Line modes for New crease: angle bisector, perpendicular, the axioms. They
  would make a rabbit ear's lines one click each instead of placed ends.
- Repeat over a Collapse, which is still `repeat_unsupported`.
- Fold Insert (draft PR #799) must map the new lists in `foldOpPoints`,
  whichever PR merges second.
- To check separately: after any Collapse, the parent's crease marks seem to
  come out with `made_at` 0 (Import stamps them, and retime skips marks). If
  that is visible, fix it with a diagram-corpus before/after.

## Affected Areas

- `crates/oristudio-fold/src/collapse.rs` and
  `crates/oristudio-fold/tests/collapse.rs`: new lists, canonical forms, the
  derived pattern, marks added after the import, refusals and docs.
- `crates/oristudio-fold-wasm/src/io/{bindings,imports,wire,collapse}.rs`,
  `src/keys.rs`, `tests/collapse.rs`: the request, the wire op and the keys.
- `apps/web/src/fold/document/foldSequenceDocument.ts`,
  `foldSequenceFile.ts` (with tests), and `foldDigest.test.ts`: types, keys,
  the reader and the writer.
- `apps/web/src/fold/engine/foldEngineIoCalls.ts`, `foldEngineIoWire.ts` (with
  its test) and `apps/web/src/workers/foldSequenceWorker.ts`.
- `apps/web/src/fold/tools/refusalNotice.ts`, `apps/web/src/fold/stepSentence.ts`.
- `apps/web/src/fold/creaseCollapse/`:
  - `creaseCollapsePieces.ts`: revert lines, cut pieces;
  - `creaseCollapsePicks.ts`: revert `clickLine`, picks by coverage;
  - new `creaseCollapseNewCrease.ts`: line to stretches, layers, snap targets;
  - `useFoldCreaseCollapseTool.ts`: modes, requests, problem wording;
  - `useFoldCreaseCollapseMarks.ts`: live line, start dot, new pieces;
  - `creaseCollapseToolWindow.ts`: rows and words.
- `apps/web/src/components/fold/creaseCollapse/FoldCreaseCollapseControls.tsx`
  and its CSS module: the Crease row, the toggle row, and the Auxiliary mark.
- `apps/web/src/fold/tools/foldToolState.ts`: mode, toggle, start, new creases,
  history; `hasToolInput`, `located`; Z and C.
- `apps/web/src/fold/tools/foldToolWindow.ts`: the Snap to points gate.
- `apps/web/src/fold/canvas/useFoldCanvasVerbs.ts`: hit radii, Option, the Esc
  ladder and commit analytics.
- The Fold workspace's undo route, `apps/web/src/analytics/` and
  `docs/analytics.md`.
- `apps/web/public/locales/*/tools.json` and `panels.json`.
- `implementation-plans/fold-collapse-lines-and-letters.md`: note the revert.

## Checklist

- [x] Revert #797's whole-line click: pieces again, the Option meaning
      restored, "Click a crease…"; keep letters read on the face and Edit's
      inks; update #797's plan (its PR body is rewritten at the end).
- [ ] A: engine accepts `newCreases` and `newMarks` (canonical forms, derived
      pattern, marks after import at this step, refusals with lists, the guard
      code, docs).
- [ ] A: wasm request, wire op (empty lists omitted), both key registries.
- [ ] A: TS types, reader (strict entries, any list non-empty), writer, engine
      client, worker, refusal mirror and notices, step sentence.
- [ ] A: Rust, wasm and file tests, plus unchanged fh1 for an existing collapse
      step.
- [x] B: a line becomes stretches: top layer, through all layers, as drawn on
      the sheet, and on the sheet through all layers with the fold-onto-itself
      refusal. Letters by facing; layers merged per transform; edges and folds
      dropped; parts along existing lines become picks.
- [x] B: cut pieces from the parent plus new creases, picks kept by coverage,
      pieces lying on a clicked piece, snap targets (ends, crossings,
      midpoints, corners, a point on a line).
- [x] B: unit tests on synthetic scenes (book fold, three-layer zigzag, roll
      fold, overshoot clipped, stop at a fold) and wasm tests on real states.
- [ ] C: tool state, Z/C, Esc ladder, Collapse's own Undo/Redo, letting go on
      a step change.
- [ ] C: mode-aware hit test and pick; requests carry the new lists; status
      wording for an end inside paper, a line that folds onto itself, and a
      line that creases nothing.
- [ ] C: live line, start dot, the other pane's live pieces, and new pieces on
      both panes.
- [ ] C: the window (Snap to points in New, the Crease row, Auxiliary, the
      toggle); words in eight more languages; analytics and docs.
- [ ] C: flow tests drawing on each pane with real wasm (`clickPane`),
      including the book fold and a rabbit ear through three layers.
- [ ] Integration: merge A, B and C; build the wasm; cargo fmt, clippy and
      tests for the fold crates; web lint, typecheck, tests and i18n check.
- [ ] Browser QA on both panes with screenshots in the PR; one review and one
      fix.
- [ ] #797 retitled, body rewritten; this checklist and the memory note updated.
