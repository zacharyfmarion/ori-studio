# Fold: insert a step and refold what follows

## Goal

From Discord (Bodo, 2026-12-09, "Changing sequence in fold tab"): "I forgot to
add a crease, is it possible to insert a step and changing all the future
steps accordingly (its just an additional precrease). It made a new branch
with the changed crease but idk if its possible to just change the existing
one."

Let a precrease be inserted part way through a sequence so that every later
step folds again on top of it: the crease shows in every later picture, Unfold
to step and Repeat steps keep working, and Diagram steps linked to later steps
go out of date, so Refresh all brings the crease into the diagram too.

Design mock: [Fold: insert a step](https://claude.ai/artifact/PSTMZSaRKvY7L1ewr6F1ka)
— five states of the real Fold screen (Insert chosen, New branch chosen,
refolding, a later step that can't follow, done). The step pictures and both
views are the app's own renders of `envelop.osf`, before and after the spike
below; the broken step in the fourth frame is made up.

## What happens today

- Folding at a step that has later steps always starts a branch (plan D6: the
  step tree is append-only). The strip even draws the step being folded
  between the step on screen and the next one, tagged "New branch"; once it is
  committed, the later steps drop off the path on screen.
- The later steps cannot simply be moved under a new step, because three
  things each step saved pin it to the paper it was made on:
  1. every step's `expect` (the `fs1` it landed at) — a mismatch shows
     **Changed**;
  2. an Unfold to step's `source` (its parent's `fh1` and `fs1`, its target's
     `fs1`) — a mismatch breaks it, `return_source_changed`;
  3. a Repeat's `parentState` and each entry's `expect` — a mismatch breaks
     it, `repeat_failed`.

### Evidence (spike, 2026-12-09)

On a local copy of `envelop.osf` (22 steps; an Unfold to step at 11; three
Repeats), a valley precrease along the sheet's midline was inserted after
step 2 by moving step 3 under it, then replayed in the browser:

| What was re-recorded | Result for the 19 later steps |
| --- | --- |
| Nothing | 3–9 fold, all **Changed**; the Unfold breaks (`return_source_changed`), and the 11 steps after it with it, the three Repeats included |
| Later steps' `expect`, the Unfold's `source` | 3–11 OK; the first Repeat breaks (`repeat_failed`, its parent's `fs1`), and everything after it |
| … and each Repeat's `parentState` and entry `expect` | **All 23 steps OK** |

The inserted crease (flat, valley, full length) is on the paper at every
later step: checked at the next valley fold, at the step before the Unfold,
at the Unfold, at the first Repeat and at the last step. Replaying the later
steps took about half a second.

So the engine folds every later step again; what Insert has to do is
re-record those pins from the refold, in the same edit.

Not exercised by that file: a later step that names faces by witness (a
compound fold's chosen order, Import CP, Collapse, Adjust order). Witnesses
are face centroids (`State::face_witness`), so a new crease through a face's
middle — a diagonal or a midline, the most common precreases — can put a
witness on the crease, and replay then breaks the step ("lies in no face").

A second spike measured it on 40 sequences of the external corpus, inserting a
valley along each diagonal and each midline right after the sheet (160 runs),
with only the pins above re-recorded:

- In 26 of the 40 files some later step broke or changed: 53 steps broke on
  their own, and most of the other problems were steps below one of them.
- 15 breaks were an order witness (Collapse, Adjust order) exactly on the
  crease, and 14 more a witness in a face the crease cuts. 12 were a point
  read by face (a seed, a squash flap) on the crease, 4 an edge input the
  crease crosses, and 2 an Unfold's crease pick.
- Moving points on the crease to the larger part of their face, cutting edge
  inputs at the crease, and re-recording stored orders on both parts of every
  face the crease cuts took the 53 breaks down to 8. Seven of those 8 follow
  one kind of Collapse that lands with the whole model moved (turned over),
  because the face that stays still is on other paper after the insert. Those
  are reported as folding differently (see "What "folds as it did" means").
- Replaying every written document agreed with the prediction for all 17,880
  steps. Refolding cost a median of 2.7 ms per later step, about 1.2 s for a
  72-step sequence.

## Approach

### The rule

Insert puts the new step **X** between the step on screen **B** and the next
step on the path, **C**: X folds from B, C now folds from X, and everything
that folds from C moves with it, its own branches included. B's other
branches stay as they are. Step ids do not change, so every link to a later
step — a Diagram step, an Unfold's target, a Repeat's range — still names it.

**Only a precrease could be inserted at first** (D2; other steps may follow
later, so what may be inserted is one predicate, not an assumption spread
through the refold): the whole line, a segment,
a pinch, through all layers or chosen ones. Every later step names paper by
sheet points and draws its lines in its parent's frame, and a precrease
leaves every piece of paper where it was, so those inputs mean what they
meant. A fold that stays folded, a turn or a rotation moves the paper under
them, and the later steps would fold something else without saying so.

**Since D8 (2026-12-11) any one step is tried.** The refold says what the
later steps make of it, as it always did for a precrease: where they fold as
they did, or the folder keeps what changed, X goes in, and every later step
that was OK takes how it folds now (D9). Where a step no longer folds, the
insert fails, and **Insert anyway** deletes the first step that no longer
folds with every step after it: an insert never leaves a broken step (D9,
which replaced D8's Replace).

### Interaction

1. Click the step the crease belongs after, and precrease, as today. The step
   being folded is drawn after the step on screen, as today.
2. When the step on screen has later steps, a step committed there goes in
   before the next one, or cannot be made: **no step starts a new branch**
   (D7, 2026-12-10, which replaced the Insert | New branch choice of D1).
   Branches already in a file still load, draw and switch. Whether a step
   appends, goes in, replaces or is blocked, and why, is one predicate
   (`foldCommitPlacement`, which `foldPlacementOf` reads from the session);
   every surface that adds a step reads it.
   - Any one step goes in (D8, which replaced D7's refusals): the later
     cards stay in line after the new one, numbered one on, and the tag
     under the strip reads "Insert". A Repeat of any range goes in as the
     one step it is saved as; so do Turn over, Rotate, Collapse, Adjust
     order, Unfold to step and an Import CP of one file.
   - Show as individual steps, which adds a step per entry, and an Import
     CP of several files stay disabled part way, each saying why (D5: one
     step at a time).
   - The Step pane says nothing of where a step goes (D9): its "You are at
     step 2 of 21: …" sentence pushed the pane's content down to say what
     the strip's Insert tag already shows. Everything else it shows stays.
   - Where nothing can go in (a step from a newer build below, a read-only
     sequence), every step is blocked, and the window says which; so does
     the Step pane, in a warning of the same words.
3. **Precrease** (or Enter, or Repeat's commit): the new step is the one
   previewed; the later steps fold again, the path on screen first. Each
   later card shows that it is refolding until its new picture is in. The
   commit button reads "Refolding…" beside a spinner, its face filling as
   the steps refold, and its tooltip counts them ("Refolding 3 of 19" — the
   count does not fit the button). Cancel (or Esc) stops it and goes back to
   the preview. While it refolds, and while it waits for an answer, the strip
   and the arrow keys don't move the cursor and the canvas takes no picks;
   the camera still moves.
   **Nothing is written until the refold is done**, so a save, an undo or a
   crash meanwhile finds the sequence as it was.
4. Every later step folds as it did, plus the crease: the sequence is written
   as one undo entry, "Insert step", and that is all. No message.
5. Otherwise, the window says so in its refusal slot (warning, not danger),
   once, after the refold: a title, and below it what happened. The footer
   reads **Cancel** | **Insert anyway**, the only answers (D9).
   - "Later steps change", where every later step still folds (D3):
     "Steps 9 and 10 fold differently with this crease."; "The crease stops
     at step 30, which imports a crease pattern."; "Steps on 2 other
     branches change too."
   - "Insertion failed", where a step no longer folds (D8), with what
     Insert anyway deletes and that undo brings it back (D9): "Step 14 no
     longer folds with this crease. Insert anyway deletes steps 14–22. Undo
     brings them back." A break on another branch fails the insert too:
     "… Steps on 2 other branches are deleted too." beside the path's, or
     on its own: "A step on another branch no longer folds with this
     crease. Insert anyway deletes it and the steps after it. Undo brings
     them back." ("Insert anyway deletes it. Undo brings it back." where
     that step goes alone; "Steps on 2 other branches no longer fold with
     this crease. Insert anyway deletes them and the steps after them." for
     several). Where the refold could not keep X at all: "The later steps
     can’t be kept with this crease in place. Insert anyway deletes steps
     3–22 and makes this crease the last step. Undo brings them back."

   The words name what was tried: this crease, this fold, these creases, or
   this step. Insert anyway takes a click (Enter does nothing here). It
   writes X; every later step that was OK and still folds takes how it
   folds now, so none shows **Changed**, now or once the file is saved and
   opened again; and the first step that no longer folds goes, with every
   step after it, on the path and on any branch (D9). Cancel goes back to
   the preview. Turn over and an Import CP of one file, which have no
   window, ask the same in one small dialog, its words the dialog's own
   body rather than a notice inside it.
6. Undo takes the whole insert back, at once, the steps Insert anyway
   deleted included: the old states are still cached.

### What Insert writes

One edit, `insertFoldStep`:

- **X**: parent B, its op, choices and `expect`, as any commit.
- **C**: its parent becomes X.
- For every step that folds from X, from the refold:
  - `expect` := its new `fs1` for a step that was OK, whether it folds as it
    did, differently, or could not be checked: once the insert is written,
    that is the step (D9). Until D9 one that folded differently kept its
    `expect` and showed **Changed** until it was fixed. A step that was
    **Changed** before keeps its own.
  - A step that newly breaks is not written: Insert anyway deletes it with
    every step under it (D9). A step that was broken before is written, as
    the refold re-seated it. A step the file would not keep as it now
    folds is never re-pinned: one that lands so breaks there and is
    deleted as any newly broken step, and one that was broken before is
    written as it is stored (the D9 fix round).
  - **Unfold to step**: `source` := its parent's `fh1` and `fs1` and its
    target's `fs1`. The target keeps its id. The unfolded paper keeps the
    crease: seen in the spike for an insert before the target; for one
    between the target and the Unfold, it follows from an Unfold rebuilding
    every crease made from its target on (`foldReturnHistory`).
  - **Repeat**: `parentState` and every entry's `expect` re-recorded. When its
    source range now holds X, it is rebuilt from its source steps, as Update
    from source steps does, so it repeats the new crease too (D4).
  - **Points on the new crease**: a stored point that names paper (a seed,
    `moving`, `on`, a flap, a crease picked by a point) and now lies on the
    inserted crease moves to the middle of the larger of the two parts of
    the face it named (a crease pick moves along its crease). The two parts
    lie in one layer, joined flat, so the point names the same paper.
  - **Stored layer orders** (Collapse, Adjust order, a compound fold's chosen
    order): a face the crease cuts is named again by both parts' middles,
    and each stored pair is kept for every pair of parts that still overlap.
    A witness names a whole face's place in the stack, so moving it to one
    part alone loses pairs (the spike: 13 of 15 still broke that way).
  - **Edge inputs** the crease crosses are cut to their longer half (same
    line).
- **No file format change.** The tree stays flat and parent-linked; every
  build that reads these ops reads the result.

### What "folds as it did" means

The same move, step for step: old step k (old parent → old state) and new
step k (new parent → new state) move the same paper to the same place in the
same order, the new states holding the extra crease. Asked in this order:

1. The same `fs1`: the same.
2. Otherwise every face lands where it did, keeps its place in the stack, and
   every crease off the inserted ones reads as before (an absolute check over
   both states' poses, ignoring the inserted creases): the same.
3. Otherwise, if the step's parent landed where it did: it folds
   differently. That includes a step whose whole model lands moved by one
   rigid motion, because the picture on the page changes.
4. Otherwise (the parent moved), Repeat's relative test decides:
   `verifyMaterial` with the identity map, the `'angles'` crease test and a
   new `axisRule: false` option. Without that option it refuses every
   crease a later step makes, even comparing a step with itself, because
   every point is "on the axis" of the identity; with it, it passed 19 of 19
   later steps of a real file and caught all 7 deliberately wrong controls.
   A step that passes is re-recorded and not reported.

No bridge query is needed: the engine's poses already carry each face's
pose, the sides and each crease's angle.

### How it runs

- `fold/document/foldRebase.ts` (new): the refold, pure orchestration over the
  engine port as `foldReplay` is — every node under X in replay order, the
  path on screen first; for each: re-pin its inputs, fold it, compare it with
  its old state; out come the re-pins and each node's outcome (`same`,
  `differs`, `broken`). Tested against a mocked port.
- `foldSession.insertStep(op, choices)`: runs the refold on the session's
  engine, reports progress to the session store, stops at any change to the
  document (an undo, a load, another edit), and hands each landed state over
  under its final `fh1` (as a commit does with `adopt`), so the replay after
  the write asks the engine nothing.
- Repeat's rebuild without the tool: the part of `repeatPreparation` that
  rebuilds a saved Repeat, callable with no React (today only
  `useFoldRepeatTool` drives it).

## Edge cases

| Case | What happens |
| --- | --- |
| Step on screen is the last one | No choice: it is an append, as today. |
| Insert before step 1 | Allowed from the flat sheet card: X folds from the sheet, the old first step from X. |
| The fork has other branches | Only the branch on screen moves under X. The others stay, and "Branch 1 of 2" now chooses between X and them. |
| Branches further down | Everything under C moves and refolds, every branch; problems are counted by branch. |
| Not a precrease | Tried, as a precrease is (D8): any fold, a Repeat of any range, Turn over, Rotate, Collapse, Adjust order, Unfold to step, an Import CP of one file. Until D7 it started a branch; from D7 until D8 it was blocked, with why and Go to last step. |
| Several steps at once part way | Show as individual steps and an Import CP of several files stay disabled part way, each saying why (D5). |
| A later step no longer folds | The insert fails (D8): "Insertion failed", what broke, what Insert anyway deletes, and that undo brings it back. Cancel or Insert anyway, which deletes the first step that no longer folds with every step after it (D9). An insert never leaves a broken step: D8's Replace, and D3's Insert anyway that kept the steps broken, are gone. |
| A step on another branch no longer folds | The insert fails as for one on the path (D9; D8 asked in the review): Insert anyway deletes that branch's first step that no longer folds with every step after it, and the ask says steps on other branches are deleted too. |
| A later step lands as the file would not keep it | Its re-pin is never written (D9 fix round): it is broken there (`repin_not_kept`), so the insert fails, and Insert anyway deletes it with what follows, as any step that no longer folds. One that was broken before stays as it is stored. Until the fix round such a re-pin refused the whole walk, and Insert anyway made X the last step. |
| The refold cannot keep X there | The write the refold ends with does not go in (`insert_not_insertable`; since the fix round only a re-pinned op that costs an Unfold to step its return could do it). The insert fails (D8): Cancel, or Insert anyway, which makes X the last step, deleting every step after the step on screen (D9). Where X cannot be written even as the last step, nothing is added. |
| Insert anyway at a fork | A deleted step goes with every step under it, its own branches too; the other branches at the step on screen stay. Where the step after the step on screen goes, X is the last step, the cursor on it, and the next fold appends. One undo brings every step back, the path through the step after the step on screen; a fork among the deleted steps opens on its newest branch, as after undoing Delete step. |
| Turn over, Import CP of one file | No window of their own: a failure or a review asks in one small dialog, with the window's words and buttons, the words its whole body (D9). |
| A later Unfold to step | Re-recorded; keeps the crease. |
| A later Repeat | Re-recorded; rebuilt from its source when its range holds X (D4). If the mirror of the new crease is refused (on the axis, or already there), the Repeat breaks: the insert fails, and Insert anyway deletes it with what follows (D9). |
| A later Import CP | The import replaces the paper, so the crease stops there; steps after it are unchanged. Reported once: "The crease stops at step 30, which imports a crease pattern." |
| A later Collapse | It rebuilds its pattern from its parent each replay, so it takes the crease and leaves it flat (it names only the creases it changes). Its stored order is re-recorded on the faces the crease cuts. A Collapse made since Hold still (`implementation-plans/fold-collapse-hold-still.md`) stores the sheet point whose paper it holds still (`heldAt`), re-seated as paper where the crease runs through it, so it lands where it did even where the crease moves the parent's root. One saved before stores none and continues the parent's root, the most fragile op in the spike: it can land with the whole model turned over, because the face that stays still is now on other paper; that is reported as folding differently. |
| A later step's line within snapping distance of the crease | It may now snap onto the crease and fold slightly differently: reported as folding differently. |
| A later step's choice no longer resolves to one result | Broken: the insert fails, and Insert anyway deletes it with what follows (D9). Flat creases only add forced orders, so this should be rare. |
| A later reverse fold or crimp whose raised paper the crease cuts | Its stored opening is chosen again among those the engine offers on the new parent: the one that raises the pieces of the same faces that still move ("Re-seating a stored opening"). With no one such opening, or none the engine finds again, its witnesses are re-seated as before: one on the crease moves into the larger part of its face. The step folds, or breaks, as it did without this choice. |
| The crease splits a face past the face cap (4,096) | That step is refused (`too_many_faces`): broken, so the insert fails, and Insert anyway deletes it with what follows (D9). |
| A locked step (newer build) under C | Nothing can go in there: every step is blocked, and the window says why (D7; D8 and D9 keep it). Its pins cannot be re-recorded, nor can it be deleted. |
| Read-only sequence | No insert, as no other edit. |
| Step on screen broken or still replaying | Blocked, as adding any step is. |
| Edit during the refold | The refold stops; nothing is written. |
| Engine crash during the refold | Stops; nothing written; the existing crash recovery replays. |
| Several forgotten creases | One Insert each; each refolds the later steps again (D5). |
| A later fold along the same line | It now folds an existing crease, so its words and the Step pane say "Refolds 1 precrease" rather than "Adds"; the paper is the same. |
| Marks, notes, spreads | Unchanged: marks and notes ride on their steps; X has no spread of its own, so every later step inherits as before. |
| Diagram steps linked to later steps | Out of date, not missing (`foldStepLink.ts` already treats a changed path under a step that still lands as stale); Refresh all captures the crease. A Diagram run spanning X now draws it too. |
| The inserted step in the Diagram | Not added. Send Step to Diagram appends it at the end today (D6). |
| Numbers | Every later step's number goes up by one in the strip; Repeat and Unfold sentences read the new numbers. Diagram numbers are the Diagram's own. |

## Decisions

Answered by Zach, 2026-12-09:

- **D1. Default.** Insert by default; New branch one click away; the last
  choice remembered for the session.
- **D2. What can be inserted.** Precreases only for the first build. Others
  may follow ("eventually i might add more"), so whether an op can be
  inserted is one predicate (`canInsertFoldOp`), and the refold, the re-pins
  and "folds as it did" are written for any op.
- **D3. When a later step breaks or folds differently.** Ask once, after the
  refold: Cancel or Insert anyway (the recommendation; not contradicted).
  Insert anyway kept those steps as they were, broken or **Changed**, until
  D9: since then a step that folds differently takes how it folds now, and
  one that no longer folds is deleted with every step after it.
- **D4. A Repeat whose range now holds the new step.** It repeats the new
  step too ("repeat should work how you would expect").
- **D5. Several steps at once.** One inserted step at a time. No "Bring steps
  40–60 here" in this build.
- **D6. The Diagram.** Follow-up: Send Step to Diagram still appends an
  inserted step at the end.

Answered by Zach, 2026-12-10:

- **D7. Insert only: no new branches.** "I think I want to remove the option
  for creating folding branches for now. Like I still want them to work on
  existing files, like be able to navigate them, but from now on, it should
  just only be insertions so that there's not like the switch back and forth
  option in the tool." And: "repeat on an old step does not appear to work
  properly - it just creates a new branch, but it should insert if precrease
  or be disabled if unable to replay".
  - A step committed at a step that is not the active path's tip goes in
    before the next step, or cannot be made. It never starts a branch. At
    the tip a commit appends, and a rebuild replaces, as before. Branches
    already in a file still load, draw and switch.
  - One predicate answers where a commit goes: `foldCommitPlacement`
    (`fold/insert/foldInsertPlacement.ts`) gives `append`, `insert`, `replace`,
    or `blocked` with a reason (`not_insertable`, `locked` or `read_only`). The session's `commitStep` and `commitLanded`
    refuse a commit away from the tip (`not-at-tip`) — `commitStep` again once
    its step has folded, as a redo meanwhile can put a step back after it —
    and so does the store's `commitFoldSteps`; the store's `commitFoldStep`
    writes nothing after a step that has one after it. D1's Insert | New
    branch row, the remembered choice and the strip's dimmed New branch state
    are gone.
  - What can go in stays one predicate, `canInsertFoldOp`: a precrease, or a
    Repeat whose stored entries are all precreases. Part way along the path,
    Repeat's range holds only precreases (`repeatRange`'s `partWay`); a Repeat
    of anything else is disabled there, with why.
  - Every verb that adds a step reads the predicate at a step that is not the
    tip, and goes in or is disabled with its reason: the tool window, Enter on
    the canvas, the rail and the tools' keys, the header and step menus, the
    Fold menu, Import CP (one file or several), Turn over, Rotate, Collapse,
    Adjust order, Unfold to step and Repeat. `fold step added` no longer sends
    `placement: branch`, and `fold step blocked` counts a fold reached for
    there that cannot go in — its line picked and folding, not a tool merely
    in hand while the reader steps back — by `op_kind`.
  - **Replaced by D8 (2026-12-11):** the refusals above of a step that is
    not a precrease, and `fold step blocked` with them. What D7 says of
    branches stands: no step starts one, and those a file holds still load,
    draw and switch.

Answered by Zach, 2026-12-11:

- **D8. Try any step part way; Replace when it fails.** "i dont like this
  UX - instead we should be allowing users to attempt to insert and then
  show a dialog saying "Insertion failed - would you like to replace?" or
  something like that, and if yes then that step replaces the sequence and
  they can build from there".
  - At a step that is not the tip, every verb that adds one step tries the
    insert instead of being refused: any fold or precrease from a tool, a
    Repeat of anything, Rotate, Collapse, Adjust order, Unfold to step, Turn
    over, and Import CP of one file. `canInsertFoldOp` takes every op.
    Show as individual steps, which adds a step per entry, and Import CP of
    several files stay disabled part way, with their reason (D5: one step
    at a time). A step from a newer build under the next step, or a
    read-only sequence, still blocks everything.
  - The refold runs as before. Where every later step folds as it did, X is
    written at once; where one folds differently, stops at an Import CP or
    changes another branch, the review asks as before (D3).
  - An unchecked later step opens the review; it was silent while only
    precreases went in.
  - Where a step on the path no longer folds, or the refold cannot keep X
    there (`insert_not_insertable`), **the insert fails**: the window is
    titled "Insertion failed" and says what broke in words for the step
    tried. A verb with no window of its own — Turn over, Import CP of one
    file — asks in one small dialog with the same words.
  - As D8 built it, the footer read **Cancel** | **Replace**, and **Insert
    anyway** stayed as the notice's own action, keeping the broken steps as
    D3 kept them. **Replace** deleted the step after the step on screen with
    every step under it, as Delete step deletes it, and wrote X there as the
    last step: one undo step, "Replace steps". A broken step where Replace
    could not write X was asked about in the review. **Replaced by D9
    (2026-12-11):** one Insert anyway in Replace's place, which deletes only
    from the first step that no longer folds, and makes X the last step only
    where the refold could not keep it; Replace, "Replace steps" and the
    notice's own Insert anyway are gone, and a broken step always fails the
    insert.
  - A failure Insert anyway cannot answer (the step on screen moved on, or
    X cannot be written even as the last step) adds nothing, as a blocked
    insert did.
  - What happens once the refold ends is one pure function,
    `foldInsertNext` (`fold/session/foldSessionInsert.ts`), which the
    session and the corpus check both ask.

Answered by Zach, 2026-12-11 (QA round 3):

- **D9. Insert anyway is the new state, and an insert never leaves a broken
  step.**
  - "this part feels wrong...like once we "insert anyway", thats just the
    new state, i wouldb't expect that to persist beyond saving and
    re-opening."
  - "Also this wording "You are at step 3 of 4..." feels unnecessary and is
    going to push a bunch of content down, please remove it"
  - "I like the dialog version but the design is wierd - it shouldn't be
    nested since its the only content, and the "Insert anyway" button
    should just take the place of the "Replace button" instead of being a
    separate button (they would do the same thing right?). Also I would't
    want "broken" state...i would just expect all steps after the first
    broken step to be deleted (but avaialble to come back after an undo).
    So no need for the "delete this step and what follows thing""

  What follows from them:

  - **The new state.** Once the insert is written, every later step that
    was OK and still folds takes how it folds now: the walk records its new
    `fs1` whether it folds as it did, differently, or could not be checked.
    It shows OK after the insert, and after the file is saved and opened
    again. A step that was **Changed** before keeps its own `expect`, and
    Cancel still writes nothing.
  - **No broken steps.** Insert anyway deletes the first step that no
    longer folds with every step after it — on the path, and on any branch
    where a step newly breaks — in the insert's one undo step, "Insert
    step"; undo brings them back. Where the refold could not keep X at all,
    it makes X the last step, deleting every step after the step on screen.
    So an insert that would delete a step fails ("Insertion failed"),
    whatever broke and wherever; a break only on another branch, which D8
    asked about in the review, fails too.
  - **One answer.** Insert anyway takes Replace's place: Cancel | Insert
    anyway are the only answers, in the window and in the dialog, for a
    failure as for a review. The ask says what broke, what Insert anyway
    deletes, and that undo brings it back: "Step 7 no longer folds with this
    fold. Insert anyway deletes steps 7–8. Undo brings them back." In the
    dialog those sentences are its own body, not a notice nested in it.
  - **No placement sentence.** The Step pane's "You are at step N of M: …"
    notice goes, whatever is being folded, with its words in every locale.
    Everything else the pane shows stays, its warning that nothing can go in
    included: part way along the path, under a newer build's step or in a
    read-only sequence, with a tool in hand or none, the pane still warns in
    the tool window's words (`foldBlockedHere`), and says nothing of it on a
    broken step or one after it, as before D9.
  - **Kept.** The broken-step notice and "Delete this step and what
    follows" stay as they are: they predate Fold Insert and serve steps
    that break other ways, such as an older file or too many faces. After
    D9 an insert never produces one. Everything else D8 does stays.
  - **Analytics.** `fold insert ended` drops the outcome `replaced` and
    adds `deleted_bucket`, how many steps Insert anyway deleted, sent only
    where it deleted some; `fold step added`'s `placement` drops `replace`.
    Neither D8 value shipped, so `docs/analytics.md` describes the current
    values only.

### Open

Left as it is after D9's one review:

- **Undo at a fork opens its newest branch.** Insert anyway drops the
  reader's choice of branch (`activeChild`) at every step it deletes, and
  undo brings the steps back but not those choices
  (`reconcileFoldReaderState`, `survivingChildren`). So a fork inside the
  deleted steps opens on its newest branch after undo, not on the one the
  folder had chosen. Likewise, where the first broken step on the path has a
  sibling that still folds, the path after Insert anyway runs on into that
  sibling. Delete step does both today, so the insert does as it does; the
  fix, if it matters, is to keep the reader's choices with the undo entry,
  for both verbs at once.

## Affected Areas

- `fold/document/foldSequenceEdits.ts` — `insertFoldStep`; the module comment
  (committing is append-only, except Insert).
- `fold/document/foldRebase.ts` (new) — the refold and its re-pins.
- `fold/document/foldSequenceDocument.ts` — the D6 comment on the tree.
- `fold/session/foldSession.ts`, `foldSessionState.ts` — `insertStep`,
  progress, cancel, adopt.
- `fold/repeat/repeatPreparation.ts` — a headless rebuild of a saved Repeat.
- `fold/repeat/repeatVerification.ts` — the identity-map comparison, or a
  bridge query (`crates/oristudio-fold-wasm`) if it cannot be used.
- `fold/tools/foldToolWindow.ts`, `components/fold/FoldToolWindow.tsx` — the
  choice, the refold progress on the commit button, the result notice.
- `fold/sequence/foldStripCards.ts`, `foldSequenceWords.ts`,
  `useFoldSequenceView.ts` — later cards renumbered or dimmed, refolding
  state, the tag.
- `components/fold/FoldStepPane.tsx` — the branch notice's words.
- `store/workspaceStore/slices/foldSlice.ts`, `types.ts` — the edit, undo
  label "Insert step".
- `diagram/fold/foldStepLink.ts` — the comment that a step's id never moves
  to another path.
- `analytics/` — `fold step added` gains `placement` (`append`, `branch`,
  `insert`); a new `fold insert ended` with `outcome` (`inserted`,
  `cancelled`), `report`, `cancelled_during` and a bucketed
  `later_steps_bucket`.
- `public/locales/*` — the new words, eight locales.
- D8 (lane K): `fold/document/foldSequenceEdits.ts` (`replaceFoldSteps`,
  `foldReplaceDeletes`); `fold/document/foldReaderState.ts` (undoing a
  Replace keeps the branch); `fold/session/foldSessionInsert.ts`,
  `foldSession.ts` (the `failed` phase, `replaceInsert`, `foldInsertNext`);
  the store's `replaceFoldSteps` ("Replace steps"); `fold/insert/` (where an
  insert asks, `foldInsertAsk.ts`, the window's Replace); the shared dialog
  `components/fold/insert/FoldInsertDialog.tsx`; every verb's add through
  `addFoldStep`; `analytics/`; `scripts/fold-insert-corpus.mjs` (real folds).
- D9 (lane L): `fold/document/foldRebase.ts` (every OK step takes its new
  `fs1`; the done walk's `deletes` and its Insert-anyway write);
  `fold/document/foldSequenceEdits.ts` (`insertFoldStep` deletes,
  `foldInsertDeletes`; `replaceFoldSteps` and `foldReplaceDeletes` gone);
  `fold/document/foldReaderState.ts` (comments only: undoing an insert that
  deleted the step after the step on screen keeps the branch, as undoing a
  Replace did); `fold/session/foldSessionInsert.ts`,
  `foldSession.ts`, the store's `insertFoldStep` (one write; `replaceInsert`
  and "Replace steps" gone); `fold/insert/` (the ask's words, Cancel | Insert
  anyway); `components/fold/insert/FoldInsertDialog.tsx` (its own body, its
  description too, through `ModalFrame`'s optional `describedBy`); the
  Step pane (`useFoldStepPane.ts`, `FoldStepPane.tsx`, no placement notice,
  the warning that nothing can go in kept through `foldBlockedHere`);
  `analytics/`, `docs/analytics.md`; the corpus check and its README.

## Implementation

Paths are under `apps/web/src/` unless they start with `scripts/`, `tests/`, `docs/` or `implementation-plans/`. Line numbers are at commit 0de5412ac. Each claim is marked with how sure it is:

- **[code]**: read in the code at the cited lines.
- **[measured]**: a spike or a corpus run measured it.
- **[unmeasured]**: an extension of the design that nothing has run yet.
- **[inferred]**: follows from the code, but nothing has run it.

The two spikes are reference only, and live outside the repository (in the
planning session's scratchpad, which may be gone):

- `insert-spike-witness/spike.mjs`: re-seating stored points and the absolute comparison. It made 160 runs over 40 sequences of the external corpus, all inserting after the sheet.
- `insert-spike-same-fold/`: the relative comparison, run on one user's file.

Write the code fresh from this section, which is the spec. Keep the spikes' tolerances exactly as they are.

### How the work is split

- **Wave 1** builds the core that talks to the engine, with no UI: lanes A, B
  and C, in parallel. None imports from another: C receives B's re-seat and
  comparison as callbacks.
- **Wave 2** has two lanes:
  - D wires the core to the engine and the store: the worker entries, the
    session's port, the in-process port for Node, the end-to-end wasm test,
    the session's `insertStep` and the store action. (The plan writer split
    this into D and E; it is one lane because the session's port calls the
    worker entries D adds.)
  - G1 builds the UI that needs only wave 1: the placement predicate, the
    Insert | New branch row and the remembered choice, the strip's
    numbering, tag and dimming, the Step pane's words, the shared Spinner,
    and `placement` on `fold step added`.
- **Wave 3** has two lanes:
  - F measures it on the repo's fixtures and the external corpus;
  - G2 wires the UI to the session: the commit routing, the refolding
    progress, Cancel and Esc, the review, locked navigation, the refolding
    cards, and `fold insert ended`.
- Every lane branches from `claude/fold-insert-step` at its wave's start. Each
  lane is implemented, reviewed once and fixed once. The lead integrates each
  wave once it is green locally: one integration PR per wave into
  `claude/fold-insert-step`, and one PR from it into main, which Zach QAs.

### Decisions taken for the build

Taken by the lead from the plan writer's recommendations (Zach's standing
rule: go with the recommendations unless a large fork):

- The comparison is the four-step test in "What "folds as it did" means":
  `fs1`, then the absolute check, then "differs" when the parent landed where
  it did, else the relative test (`repeat_limit` there counts as unchecked:
  the step folds and keeps its `expect`). While only precreases went in, an
  unchecked step was not reported; since D8 one that folded before opens
  the review (see "The report").
- A step whose whole model lands moved by one rigid motion folds
  differently: the picture changes.
- A rebuilt Repeat (D4) that asks for a choice takes the one candidate that
  folds as the saved entry did; none or several breaks it (`repeat_choice`).
- `expect` is recorded again only for a step judged the same that was OK and
  had one. Changed, differing and unchecked steps keep theirs. Since D9 a
  step that was OK and had one takes its new `fs1` whatever the comparison
  said, differing and unchecked ones too; a Changed step still keeps its own.
- A broken step is written with its re-seated op. Since D9 only one that was
  broken before the insert is written at all: Insert anyway deletes a newly
  broken one with everything under it.
- X goes at C's index in `document.steps`, so sibling order, "Branch n of m"
  and the newest-child fallback stay as they were.
- The insert waits for the running replay to settle, so it compares against
  settled old states.
- Undoing an insert at a fork hands B's active child back to C (the reader
  fix).
- Unfold entries inside Repeats get their sources recorded again.
- No face limit on the comparison; lane F measures the cost per node.
- The window's progress counts every node under C; the pane's sentence
  counts the path's numbered steps.
- The review opens for a new break, a difference, the Import CP stop, or a
  change on another branch. A clean insert writes straight away.
- The review's buttons are the footer's, not the notice's; Enter does
  nothing there; the tone is warning.
- Navigation is locked while an insert runs; any document, reader or load
  change cancels it and writes nothing.
- A shared `components/ui/Spinner`; `PictureLoading` composes it with no
  visible change.
- `formatStepRuns` moves to `lib/stepNumberList.ts`, so Fold code does not
  import from `diagram/`.
- The headless Repeat rebuild builds its own request from the walk's states;
  the Repeat tool keeps its own builder.
- Lane F's counts are read before G2 merges, and its mismatch count must be 0.

### Where the code goes

| Module | What it holds | Why it goes here | Lane |
|---|---|---|---|
| `fold/document/foldSequenceEdits.ts` | `canInsertFoldOp`, `foldInsertTarget`, `insertFoldStep` | Every document edit lives here: `appendFoldStep` (94–119) and the expected-op guard in `updateFoldRepeat` (155–171). `keptAsFolded` (79–82) is private to this file. | A |
| `fold/document/foldRebase.ts` (new) | `rebaseFoldSteps`, the walk | It is the replay's sibling: it drives the same port shape and shares its status rules and `resolveFoldReturn`. Like `foldReturn.ts`, it imports no store or engine code. | A |
| `fold/document/foldReplay.ts` | exports the replay's status rules | The walk must predict the replay with the same rule, not a copy of `landing` (355–371). | A |
| `fold/document/foldReaderState.ts` | undo at a fork keeps the branch | `reconcileFoldReaderState` (157–177) is where a removed active child is handled. | A |
| `fold/repeat/repeatVerification.ts` | an `axisRule` option and `verifySameStep` | The relative test is Repeat's material test: this adds a flag rather than a copy. | B |
| `fold/rebase/foldSameStep.ts`, `foldOpPoints.ts`, `foldReseat.ts` (new) | the comparator, the roles of stored points, re-seating, `insertedOf` | They read engine states (poses) and run in the worker. They reuse Repeat's geometry but are not Repeat's concern. | B |
| `fold/repeat/repeatRecord.ts`, `repeatRebuild.ts` (new) | re-pinning a Repeat, and rebuilding one whose range holds X | They sit next to what they drive: `repeatExecution.ts` and `prepareRepeatSearch` (`repeatPreparation.ts:597`). | C |
| `fold/rebase/foldRebaseCalls.ts`, `foldRebaseInProcess.ts` (new); `workers/foldSequenceWorker.ts` | worker entries, and a port that runs in-process for Node | The worker owns engine calls (`call`, `changing`, `searches`, 260–299). | D |
| `fold/session/foldRebasePort.ts`, `foldSessionInsert.ts` (new); `foldSession.ts`, `foldSessionState.ts` | `insertStep`, the insert slot, adoption, landed-ahead for many steps | The session owns folding, adoption and the replay: `commit` (1283–1357) and `committed` (1379–1414). | D |
| `store/workspaceStore/slices/foldSlice.ts`, `types.ts`, `store/workspaceStore/foldSession.ts` | the `insertFoldStep` action, undo label "Insert step" | Every sequence edit is one `commitShown` call (96–109). | D |
| `scripts/fold-insert-corpus.mjs` (new), `tests/corpus/README.md` | the corpus check | The corpus harnesses live there (`repeat-before-after.mjs`; README 663–683). | F |
| `fold/insert/` (new): `foldInsertPlacement.ts`, `foldInsertWords.ts`, `foldInsertWindow.ts`, `useFoldInsert.ts` | the placement predicate, the words, the window parts, the bindings | Panels only compose. Predicates and words are pure modules, and bindings go in a `use*` hook (AGENTS.md, "Panel components"). | G1 (predicate, words), G2 (`useFoldInsert`) |
| tool window, canvas verbs, strip, pane, new `components/ui/Spinner.tsx`, analytics, locales | the UI | Existing surfaces gain props, plus one new shared primitive. | G1, G2 |

### The document edit (lane A)

```ts
// fold/document/foldSequenceEdits.ts
/** Whether a step of this kind can go in part way through (D2: precreases, for now). The one predicate for it. */
export function canInsertFoldOp(op: Pick<FoldOp, 'kind'>): boolean; // op.kind === 'precrease'

/** What a commit after `after` does with the step below it on the active path. */
export type FoldInsertTarget =
  | { readonly status: 'append' }                           // `after` is the path's tip
  | { readonly status: 'insert'; readonly before: string }  // its active child, which will fold from the new step
  | { readonly status: 'locked'; readonly before: string }; // a step at or under `before` is a newer build's
export function foldInsertTarget(
  document: FoldSequenceDocument,
  activeChild: FoldActiveChildren,
  after: string | null
): FoldInsertTarget;

export interface FoldInsertDraft {
  readonly after: string | null; // the step on screen; null for the sheet
  readonly before: string;       // after's active child
  readonly op: FoldOp;
  readonly choices?: FoldChoices;
  readonly expect: string;       // fs1 of the state the new step landed
}

/** A later step as the insert leaves it: final values, not a patch. */
export interface FoldStepRepin {
  readonly expected: FoldOp;                // the op the walk read; refused if the step now holds another
  readonly op: FoldOp;
  readonly choices: FoldChoices | undefined;
  readonly expect: string | undefined;
}

export type FoldInsertRefusalCode =
  | 'insert_not_insertable' | 'insert_target_moved' | 'insert_locked_later';

export function insertFoldStep(
  document: FoldSequenceDocument,
  draft: FoldInsertDraft,
  repins: ReadonlyMap<string, FoldStepRepin>,
  newId: FoldIdFactory = randomFoldId
): { document: FoldSequenceDocument; id: string } | null;
```

**When `insertFoldStep` refuses.** It returns null unless every one of these holds:

- `canInsertFoldOp(draft.op)`.
- `keptAsFolded` holds for X and for every repin.
- `before` exists and `before.parent === draft.after`.
- `after` exists, when it is not null.
- No node of `subtreeIds(tree, before)` is locked. (`subtreeIds` is foldStepTree.ts:102; `lockedIds` is 171.)
- Every repin names a node of that subtree whose op equals `expected` by `canonicalJson`. This is the same guard `updateFoldRepeat` uses.
- Every unfold-to in the subtree still has a `foldReturnPath` in the result (foldReturn.ts:12–20). [code]

**What it writes.**

- X is `{id: newId('fstep'), parent: after, op, choices?, expect}`. It goes at `before`'s index in `document.steps`.
- `before.parent` becomes X's id.
- A repinned node keeps its id, note, marks and spread, and takes op, choices and expect from the repin. Omit keys whose value is undefined, as `appendFoldStep` does (108–113).
- Nothing else changes.

**Why X goes at C's index.** B's children keep their slots. So a fork's "Branch n of m" readout and the newest-child fallback (`activeChildOf`, 118–130) stay as they were, and every parent stays ahead of its children. The witness spike appended X at the end instead. [inferred]

**Comments that change.** Several comments say the tree is append-only, and they change with this edit:

- foldSequenceEdits.ts:6–9;
- foldSequenceDocument.ts:5–9, and the doc for `steps` ("siblings in the order they were made"): an inserted step takes the slot of the step it went in before;
- `diagram/fold/foldStepLink.ts`:16–22: a step's id keeps its step, but Insert can put a step above it (D6);
- foldSessionState.ts:365–376 and foldSession.ts:24–29, which lane E owns.

**Status rules.** `foldReplay.ts` exports three functions under new names, and the replay calls them by those names. There is no change in behaviour.

- `inheritedStatus` (337–344) becomes `foldInheritedStatus`.
- `unlanded` (346–352) becomes `foldUnlanded`.
- `landing` (355–371) becomes `foldLanding`. [code]

**Reader fix.** `reconcileFoldReaderState` drops an active child that no longer exists. So after an insert at a fork is undone, B would fall back to its newest child instead of C.

- The fix: before `survivingChildren` (191–200), check each key whose child is gone. Take that child's own active child in `before` (`activeChildOf(beforeTree, state.activeChild, gone)`). If that node now hangs from the same key in `after`, the key passes to it.
- Undo already moves the cursor from X to B (`survivingAncestor`, 180–188).
- Redo already lands on X, the topmost restored node (168–176). [code]

### The walk: `rebaseFoldSteps` (lane A)

```ts
// fold/document/foldRebase.ts — S names an engine state, G an inserted crease segment (opaque here)
export interface FoldRebaseCompareInput<S, G> {
  oldParent: S | null; old: S; oldFingerprint: FoldStateFingerprint;
  newParent: S | null; now: S; nowFingerprint: FoldStateFingerprint;
  inserted: readonly G[];
  parentPlaced: boolean;
}
export type FoldRebaseComparison =
  | { outcome: 'same'; placed: boolean; by: 'fingerprint' | 'placement' | 'relative' }
  | { outcome: 'differs'; placed: false; code: string }
  | { outcome: 'unchecked'; placed: false; code: string };
export interface FoldRebaseReseatInput<S, G> {
  op: FoldOp; choices: FoldChoices | undefined; inserted: readonly G[];
  oldParent: S | null; oldResult: S | null; newParent: S;
}
export interface FoldRebaseRecordRepeatInput<S, G> {
  parent: S; oldParent: S; op: FoldRepeatOp; revision: string; inserted: readonly G[];
}
export interface FoldRebaseRebuildRepeatInput<S, G> {
  parent: S; parentNode: FoldStepNode | null; saved: FoldRepeatOp;
  source: FoldRepeatOp['source'];             // first, last, the new revision
  steps: readonly { id: string; before: S; after: S; op: FoldOp; choices: FoldChoices | undefined }[];
  baseline: string | null; oldParent: S; inserted: readonly G[]; parentPlaced: boolean;
}
export type FoldRebaseRepeatResult<G> =
  | { status: 'ok'; op: FoldRepeatOp; carried?: readonly G[] }
  | { status: 'refused'; code: string };

export interface FoldRebasePort<S, G> {
  step(parent: S, step: { op: FoldOp; choices?: FoldChoices }): Promise<FoldEngineOutcome<S>>;
  returnTo(parent: S, target: S, history: readonly S[], step: { op: FoldOp; choices?: FoldChoices }): Promise<FoldEngineOutcome<S>>;
  release(state: S): void;
  inserted(state: S, op: FoldOp): Promise<readonly G[]>;
  reseat(input: FoldRebaseReseatInput<S, G>): Promise<{ op: FoldOp; choices: FoldChoices | undefined }>;
  compare(input: FoldRebaseCompareInput<S, G>): Promise<FoldRebaseComparison>;
  recordRepeat(input: FoldRebaseRecordRepeatInput<S, G>): Promise<FoldRebaseRepeatResult<G>>;
  rebuildRepeat(input: FoldRebaseRebuildRepeatInput<S, G>): Promise<FoldRebaseRepeatResult<G>>;
}

export interface FoldRebaseInput<S> {
  document: FoldSequenceDocument;
  activeChild: FoldActiveChildren;
  after: string | null;
  before: string;
  inserted: { id: string; op: FoldOp; choices?: FoldChoices; state: S; fingerprint: FoldStateFingerprint };
  old: FoldReplayProgress<S>;   // the settled replay of `document`
  current(): boolean;           // false once cancelled; checked after every await
  onProgress?(progress: FoldRebaseProgress<S>): void;
}
export type FoldRebaseOutcome = 'same' | 'differs' | 'unchecked' | 'broken' | 'inherited';
export interface FoldRebaseNode<S> {
  id: string; outcome: FoldRebaseOutcome;
  before: FoldStepStatus;        // its status in `old`
  replay: FoldNodeReplay<S>;     // what the replay of the written document will say
  placed: boolean; code?: string; rebuilt?: true;
}
export interface FoldRebaseProgress<S> { done: number; total: number; node: FoldRebaseNode<S> }
export interface FoldRebaseReport {
  path: { broken: { id: string; code: string; after: number } | null; differs: readonly string[]; stopsAt: string | null };
  offPath: { brokenBranches: number; differsBranches: number };
  total: number;
}
export type FoldRebaseResult<S> =
  | { status: 'done'; document: FoldSequenceDocument; draft: FoldInsertDraft;
      repins: ReadonlyMap<string, FoldStepRepin>; nodes: ReadonlyMap<string, FoldRebaseNode<S>>;
      report: FoldRebaseReport; owned: readonly S[] }
  | { status: 'stopped'; owned: readonly S[] }
  | { status: 'refused'; code: FoldInsertRefusalCode };
export function foldInsertNeedsReview(report: FoldRebaseReport): boolean;
export function rebaseFoldSteps<S, G>(port: FoldRebasePort<S, G>, input: FoldRebaseInput<S>): Promise<FoldRebaseResult<S>>;
```

`FoldEngineOutcome<S>` is the replay's own type (foldReplay.ts:52–59). [code]

**Before anything is folded**, the walk refuses in these cases:

- `!canInsertFoldOp` gives `insert_not_insertable`.
- `foldInsertTarget(document, activeChild, after)` is locked: `insert_locked_later`.
- That target is anything other than insert-before-`before`: `insert_target_moved`.
- `!old.done`, or `old.sequenceId !== document.id`: `insert_target_moved`.

**The walk, step by step:**

1. **Working document.** `working` = `insertFoldStep(document, draft, emptyMap, () => inserted.id)`. Write each node's final op into `working` as soon as it is decided. Later nodes then read final ancestors in two places:
   - their path digests (`foldPathDigest`, foldDigest.ts:90, which spells every ancestor's full op and choices, 75–88);
   - their `resolveFoldReturn`. [code]
2. **X's own creases and placement.**
   - `xCreases` = `port.inserted(X.state, X.op)`.
   - `placed(X)` = `port.compare({old: B_old, now: X, inserted: xCreases, parentPlaced: true, oldParent: null, newParent: null}).placed`. B_old is `old.sheet` when `after` is null.
   - For a precrease this is true, because a precrease moves no paper. Working it out anyway keeps the walk correct for any op (D2). [inferred]
3. **Order.** Take `replayOrder(workingTree, path)` (foldStepTree.ts:150) and keep only `subtreeIds(workingTree, before)`.
   - `path` is `activePath` with X as the active child of `after`.
   - Path steps come first, so the strip fills in order.
   - `total` is the size of the subtree.
4. **For each node N, whose parent is P** (P is X for C):
   - **Inherited.** If P is predicted broken or locked, N gets `foldInheritedStatus`, outcome `inherited`. It gets no repin.
   - **Carried creases.**
     - `carriedIn(N)` is `xCreases` for C, and `carriedOut(P)` otherwise.
     - `carriedOut(N)` is `[]` for a `cp-jump`, because an import replaces the pattern.
     - For a rebuilt Repeat it is that Repeat's `carried`.
     - Otherwise it is `carriedIn(N)`.
   - **Re-seat.** Applies to every op except `repeat` and `unfold-to`, and only when `carriedIn` is not empty: `port.reseat({op, choices, inserted: carriedIn, oldParent: P_old, oldResult: N_old, newParent: P_new})`. P_old is B's old state for C.
   - **Fold**, by kind: see the table below.
   - **Compare**, once N has landed:
     - If N had no state before, the outcome is `unchecked`.
     - Otherwise call `port.compare({oldParent: P_old, old: N_old, newParent: P_new, now, inserted: carriedOut(N), parentPlaced: placed(P)})`.
   - **Expect.** N takes the new fs1 when N's old status was `ok` and N had an `expect`, whatever the comparison says (D9; until D9, only when it was `same`). Otherwise N keeps its own.
   - **Prediction.** `foldLanding(path(N), outcome, expect, N.id)`, or `foldUnlanded('broken', …)` with the dependency code. A broken node keeps its re-seated op.
   - **Repin.** Record a repin when the op, choices or expect changed, and write it into `working`. A repin the file would not keep as N folds (`foldRepinKept`) is never recorded: N stays as it is stored (`unkept`), and where it landed it is broken there instead (`repin_not_kept`), so no replay is handed its landing, the steps under it inherit the break, and Insert anyway deletes it where it folded before (D9). Until the D9 fix round such a repin refused the whole walk (`insert_not_insertable`), and Insert anyway then made X the last step.
   - **Cancel.** If `!current()` after any await, return `stopped` with `owned`.
   - **Errors.** If the port rejects, release `owned` through `port.release` and rethrow.
   - **Progress.** Call `onProgress` after each node.

**How each kind of op is handled:**

| N's op | Re-seat | Pins recorded again | Folded by |
|---|---|---|---|
| precrease, valley, mountain, unfold, refold, inside/outside reverse, crimp, pleat, tuck, squash, petal, rabbit ear, swivel, the sinks | stored points by role | expect | `port.step(P_new, {op, choices})` |
| turn, rotate, rotate-3d | none (no points stored) | expect | `port.step` |
| adjust-order, collapse | `orderJson` refined on the faces X cuts; a collapse's `heldAt` (paper); the ends of its crease stretches, new folds and new marks are lines and are left | expect | `port.step` |
| cp-jump | `heldAt` (paper); its own pattern's witnesses are left | expect; its children carry nothing; the first one on the path becomes `stopsAt` | `port.step` |
| unfold-to | none | `source := {path: P's digest in working, state: P_new's fs1, targetState: the target's new fs1}`. If the target is not under X, its old fs1; if it is null, the sheet's. | `resolveFoldReturn(working, P, op, sheet, nodes)` (foldReturn.ts:45–86), then `port.returnTo`. A dependency code means broken. |
| repeat whose range holds X (`pathBetween(working, first, last)`, 91, contains X) | none | everything, through `port.rebuildRepeat` | `port.step(P_new, {op: rebuilt})`, marked `rebuilt` |
| any other repeat | its entries, inside `recordRepeat` | `parentState`, each entry's expect, the sources of unfold entries, and `revision := foldNodeDigest(working, last)` when `last` is under X | `port.step(P_new, {op: recorded})` |

An unfold-to that returns above X has a history that passes through X's state, so the paper it unfolds keeps X's crease. [code]

**The report:**

- `path.broken`: the first path step after X that newly broke (its old status was `ok` or `changed`), and its code. A step that was already broken before the insert is not reported. (Until D9 it also counted the path steps after it, which could not be shown; since D9 Insert anyway deletes them, and the ask counts what it deletes instead.)
- `path.differs`: the path steps whose outcome is `differs`.
- `path.unchecked` (D8): the path steps that folded before (old status `ok` or `changed`) and land now, but could not be checked, as they have too many creases to compare (outcome `unchecked`). A step that had not landed before has nothing to be checked against, and is not named.
- `path.stopsAt`: the first cp-jump on the path after X, if it comes before any break.
- `offPath`: the branches off the path that hold a newly broken step (`brokenBranches`), a step that differs (`differsBranches`), or a step that folded before and could not be checked (`uncheckedBranches`, D8). A branch is a child of a path step that is not on the path, together with its subtree.
- **What Insert anyway deletes** (D9), beside the report: `deletes`, every step that newly broke, on the path or off it, none under another; the write deletes each with every step under it. `foldInsertDeletes` says it as the ask words it: the path's steps from the first that goes, the branches it deletes steps of, and how many steps in all.
- **What follows the refold** (`foldInsertNext`): where Insert anyway deletes steps — any newly broken step, or, where the write the refold ends with did not go in (`insert_not_insertable`), every step after the step on screen, X made the last step — the insert fails and asks "Insertion failed" (D8, D9). Otherwise `foldInsertNeedsReview` decides: a difference, an unchecked step, the Import CP stop or a change on another branch opens the review, "Later steps change" (D3). A clean report writes straight away. Both asks are answered Cancel or Insert anyway.

### "Folds as it did" (lane B)

`compareFoldSteps(engine, input)` decides in this order:

1. **Equal fs1**: same, placed. No state is read.
2. **`samePlacement(old, now, inserted)` passes**: same, placed.
3. **Otherwise, if the parent was placed as before**: differs. The code is the first aspect that failed: `moved_whole`, `placement`, `order`, `creases` or `view`. Not placed.
4. **Otherwise** (the parent moved), run `verifySameStep(oldParent, old, newParent, now)`:
   - it passes: same, not placed (re-pinned, not reported);
   - a `RepeatFailure`: differs, with its code;
   - `repeat_limit` (more than 2400 crease segments, repeatVerification.ts:407): `unchecked`.

States are read with `posesRepeatState(engine.poses(n))` (repeatState.ts:210), for flat and 3D states alike. [code]

**`samePlacement`** is the witness spike's `compareAbs` (spike.mjs:716–797), changed so the inserted creases are a set of segments rather than one line:

- **Matching.** Each new face is matched to the old face that holds its centroid (`insideConvex`, margin 1e-9). A face with no match counts as `placement`.
- **Placement.** Every vertex of a matched face must land within 1e-6 of where the old pose put it.
  - Otherwise, check whether one rigid motion T, taken from the first matched pair, puts every new vertex within 1e-6. If so the aspect is `moved_whole`, else `placement`.
- **Order.** Every `sides` pair of the new state must keep its side for the two old faces it matched. Flip it when those two old faces face opposite ways.
  - This is compared only when both orders are `by: 'sides'` (repeatState.ts:86–87).
- **Creases.** This covers every non-border crease and every mark in either state, except those lying along an inserted segment (both ends within 1e-7 of it).
  - Sample each at t = 0.3 and t = 0.7, skipping samples within 1e-7 of an inserted segment.
  - Each sample must have the same `valueAt` set (tolerance 1e-7) in both states.
- **View.** The home camera must be equal.

**`verifySameStep`** is `verifyMaterial` (102–119) with these arguments:

- the identity map `[1, 0, 0, 0, 1, 0]`;
- side `same`;
- crease mode `'angles'`;
- `{axisRule: false}`, a new option. It is passed through `verified` (123–150) and `verifyMirrored` to `verifyCreases` (388–471). The default is `true`, so Repeat itself is unchanged.

**Why the flag is needed.** With the identity map, `onAxis` (436–439) is true at every point. So the axis branch (459–466) refuses every crease that a later step makes where its parent had none. [code]

**Evidence:**

- **Absolute check**, witness spike in refine mode, inserting after the sheet along four lines:
  - same 5673;
  - differs 12, every one a Collapse whose whole model moved;
  - 102 differ below a differing step;
  - broken 8: 7 below a differing step, and 1 `squash_no_flap`;
  - 165 broken below a broken step.
  - Replaying the written documents found 5787 ok, 173 broken and 0 mismatches. [measured]
- **Relative test with the axis rule on**, against the absolute check, on steps the absolute check called the same:
  - precreases: 1691 refused with `repeat_creases`, 72 passed;
  - Repeats: 184 refused, 49 passed;
  - other kinds: 37 refused, 2751 passed. [measured]
- **Where the absolute check said differs or moved whole**, the relative test passed:
  - 23 of the 38 differing rows;
  - 25 of the 38 moved-whole rows.
  - These are steps that fold as before relative to a parent that moved.
  - So the axis rule must be off, and the relative test judges only steps whose parent moved, where the absolute check cannot.
- **Axis rule off:**
  - 19 of 19 steps of a user's file came out the same;
  - 7 of 7 deliberately broken control steps came out different, 2 of them caught only by the material check;
  - 0.4–2.5 ms per step, at up to 38 faces. [measured, one file only]
- **Face limit.** The spike skipped its relative test above 900 faces. This plan sets no limit, and lane F measures the cost.

### Re-seating stored points (lane B)

**Roles.** `mapFoldOpPoints` is a typed port of spike.mjs:175–363, with one `case` per `FoldOp` kind (foldSequenceDocument.ts:1082) and a final `never` check:

- **paper**: seeds (`depth` `at`, `flaps` `at`), `moving`, `on`, landing `targets`, `plane.on`, a tuck's `target` and `additionalTargets`, a squash's `flap`, a petal's `petal`, a `stayer`, the `heldAt` of a cp-jump and of a collapse, and `choices.pocket`.
- **witness**: `completion.faces`, `opening[i].upper`, and a pleat's `resolved[i].completion.faces`.
- **order**: the `orderJson` faces of adjust-order and collapse.
- **import-order**: the `orderJson` faces of a cp-jump.
- **crease**: unfold and refold `crease`, petal `crease`, swivel `fold` and `edge`, and `at` on a line with `via: 'crease'`.
- **line**: free `through`, axiom inputs, extent refs, petal `ends`, rabbit-ear `corners`, swivel `pivot`, `vertex` and `toward`, and the ends of a collapse's crease stretches, new folds (`newCreases`) and new marks (`newMarks`): sheet stretches the engine draws as lines, never looked up by face.
- A Repeat's entries are visited only when the caller asks.

**Refine pass first** (spike.mjs:619–658). It reads the old result's faces and does two things:

- **`cutEdges`** (590–617). Some axiom `edge` inputs are crossed by an inserted segment between their ends. Cut each such edge to its longer half, when both ends are more than ON from the line and the crossing is creased in the new parent.
- **`refineOrder`** (501–541). Applies to `orderJson`, `choices.completion`, and also each pleat `resolved[i].completion` (an extension).
  - A face counts as cut when it has vertices beyond ±1e-9 on both sides of an inserted line and its chord middle is creased.
  - A cut face splits into its parts, each named by its centroid.
  - A stored pair survives for every pair of parts that still overlap (`partsOverlap`, 476–499). Two parts overlap when:
    - their fronts are parallel within 1e-9;
    - the gap between their planes is at most 1e-6;
    - each half-plane is shrunk by 1e-6;
    - the remaining area exceeds 1e-12.

**Move pass** (397–451). It skips the paths the refine pass owns: role `order`, or a path containing `.completion.`. A stored opening's witnesses (`opening[i].upper`) move with the rest; the opening's re-seat (below) replaces them where it chooses the opening again.

- **Which points move:** points within ON = 1e-6 of an inserted segment, at a spot where the new parent has a face-graph crease (`creasedIn`, 562–588).
- **Points on a pinch never move.** A crease mark cuts no face (foldEngineWire.ts:719–737). [code]
- **paper, witness and order points** move to the centroid of the larger part of the face that holds them. Look in the old result first, then the old parent (margin 1e-9). The face is cut by the line through the segment.
- **crease points** move along their crease, looking in the old parent first, then the old result:
  - `t = sa/(sa−sb)`;
  - `s = t > 0.5 ? t/2 : (1+t)/2`;
  - the point is left alone when `|sa−sb| < 1e-12`.
- **line and import-order points** are left alone.

**Inserted creases.** `insertedOf(engine, state, op)` returns the non-border creases and the marks of `engine.poses(state)` that have `made_at > poses.step − foldOpSteps(op)` (foldEngineSpatialWire.ts:257–321; foldSequenceDocument.ts:1041–1043). It returns them as `RepeatSegment`s (repeatGeometry.ts:142–145) in sheet coordinates. [code; a wasm test confirms the rule]

**Refine mode** across the 160 runs gave 0 mismatches in the confirmation replay. [measured]

**Extensions** [unmeasured; lane F measures them]:

- Segments rather than one line. An X made after a folded step lies on several sheet lines: each point is tested against each segment, and each line cuts the face in turn.
- Pleat completions.
- Repeat entries, re-seated against the old Repeat's intermediate states.
- Old intermediate states walked through nested Repeats.

**Re-seating a stored opening** (lane J, `foldReseatOpening.ts`). A reverse fold or a crimp stores, for each flap of its tip that opens more than one way, the opening it took: one witness per face of the upper block, that face's centroid on the sheet (`FoldOpeningChoice`; `reverse.rs` `Tip::choose` and `Tip::named` resolve it). X can cut a face of that block so that only one piece still moves, with the old centroid on the other piece. The stored opening then names a face outside the tip and the step breaks (`choice_broken`, `opening`), though neither the paper nor the fold changed. The move pass moves a witness on X's crease into "the larger part" of its face, which keeps most such steps the same, but the larger part can be the piece that no longer moves. So after the move pass, `reseatFoldStep` chooses the opening again, from the opening as stored, for a step that landed before. Every rule must find exactly one answer. The opening chosen replaces the witnesses the move pass left; with none chosen they stay as it left them, and the step folds, or breaks, as it did without this choice:

1. **The opening stored.** Ask the engine for the analysis on the old parent, with the op as stored and no opening named (`compoundAnalysis`, with the step's `root` only). For each stored opening, take the offered opening whose own witnesses equal the stored ones within 1e-9. Failing that, take the one whose upper block holds every face a witness lies in, provided no offered lower block also holds them all (the engine reads lower blocks for a step started the other way up). Each stored opening must name exactly one, no two of the same flap, and every flap that opens more than one way must be named. Every flap's openings are read, not only those of flaps that open several ways: a file can name the one opening of a flap that opens one way, and `Tip::named` accepts it. Some files in the external corpus do. A first version read only the flaps that open several ways, and it broke steps whose witness lay on X's crease, which the "larger part" move alone had kept the same. U is their upper faces.
2. **Only where X cut it.** Continue only if an inserted segment cuts a face of U, by the refine pass's test. Otherwise the stored value comes back untouched, the same object.
3. **The openings offered now.** Ask again on the new parent, with the re-seated op. The number of flaps that open more than one way must be unchanged.
4. **The pieces.** Each face of the new tip is a piece of one old face: the one holding its centroid more than 1e-9 inside, and holding every vertex within 1e-6. For each stored opening, T is the pieces of its block's faces. Every face of U must keep a piece in the new tip.
5. **The match.** Per stored opening, find the one offered opening whose upper block is T, no two of the same flap. Every flap that opens more than one way must be matched. Store each match's own witnesses, in the new parent's flap order.
6. **Found again.** Ask the new parent once more, with those openings named, as a replay will (`Tip::choose`). The engine's own witness is a face's centroid, and in a piece too thin to hold it more than the engine's tolerance (1e-6) inside, it names no face. Where the engine refuses them, nothing is chosen (`unresolved`).

The walk then folds and compares the step as any other, so a wrong pick would show as broken or different, never as the same. `FoldReseated.reopened` counts it, and so does the corpus check's re-seat line. Every ask reads the offered openings through `askOpeningTip` (`fold/engine/foldEngineOpenings.ts`), as Repeat's openings behind (`repeatPreparation.ts`) does. Sinks' pocket choices are not covered.

### Repeat steps: re-pinning and the headless rebuild (lane C)

`recordRepeat(engine, {parent, oldParent, op, revision, inserted}, reseat)` handles a Repeat that does not hold X:

1. **Old intermediate states.** Apply the saved entries from `oldParent`:
   - ordinary entries through `engine.step`;
   - unfold entries through `engine.returnTo(current, states[returnTo], foldReturnHistory(states, returnTo))`, as repeatExecution.ts:76–86 does;
   - a nested Repeat through `engine.step` with its saved pins.
2. **Re-seat each entry** against the old states before and after it, and the new state before it. A nested Repeat is re-pinned recursively without re-seating.
3. **Fold each entry** and record its `expect`.
4. **Unfold entries.** Re-record each one's `source` as `{path: revision, state, targetState}` (as repeatPreparation.ts:680–684 builds it).
5. **Pins.** Set `parentState` to the fingerprint of `parent` (checked at repeatExecution.ts:68), and set `source.revision`.
6. **Release** everything it made.
7. **Result:** `{status: 'recorded', op}`, or `{status: 'refused', code, at}`.

**Why entries fold twice.** The walk then executes the recorded op through `port.step`, so the replay can adopt it. Each entry is therefore folded twice; this costs only performance.

`rebuildSavedRepeatSearch(engine, {request, saved, oldParent, inserted}, compare)` handles a Repeat whose range holds X. It is a search (`engine/foldSearch.ts`), as `prepareRepeatSearch` is.

- **The request.** It calls `yield* prepareRepeatSearch(engine, request)`, where:
  - `request.axis` is `saved.axis`;
  - `request.steps` is the new range, X included;
  - `request.source.revision` is the new digest of `last`;
  - `request.baseline` is the parent of `first`;
  - `request.eye` comes from the caller.
- **`choice` result.** Find the saved entry for that source step (by `sourceStep`) and rebuild the prefix state.
  - Apply each candidate to the prefix state.
  - Ask `compare(old: {parent, result}, now: {parent, result})`, against the saved entry's old intermediate states.
  - If exactly one candidate matches, set `selections[step] = candidate.expect` and run again.
  - Otherwise the result is `refused`, `repeat_choice`.
- **`blocked` result:** refused, with its code.
- **`ready` result:** `{status: 'rebuilt', op, carried}`, where `carried` is `inserted` plus each segment reflected across `saved.axis` (`reflection`, repeatGeometry.ts:98–105).
  - A reflected segment with no crease under it never moves a point, because `creasedIn` guards the move.
- **Cleanup.** Every trial state is released.

The Repeat tool keeps its own request builder (useFoldRepeatTool.ts:471–520), because it reads session nodes through hooks. The rebuild builds its request from the walk's states.

### The worker and the port that runs in-process (lane D)

**New worker entries** (`workers/foldSequenceWorker.ts`). State handles are numbers.

- Run with `call`:
  - `rebaseInserted(state, op)`;
  - `rebaseReseat(input)`;
  - `rebaseCompare(input)`.
- Run with `changing`:
  - `rebaseRecordRepeat(input)`;
  - `rebaseRebuildRepeat(input, search?)`, through `searches.run(…, REPEAT_PREPARATION_MS, search)`, as `prepareRepeat` does (292–299).

**What they call.**

- `fold/rebase/foldRebaseCalls.ts` builds them from B's and C's functions.
- The re-seat that `recordRepeat` uses is `reseatFoldStep`.
- The candidate comparison that the rebuild uses is `compareFoldSteps`. It sets `parentPlaced` from `samePlacement` of the prefix states and passes `inserted` together with its reflections.

**In-process port.** `fold/rebase/foldRebaseInProcess.ts` builds a `FoldRebasePort<number, RepeatSegment>` over raw `FoldEngineCalls`. It is used by Node tests and the corpus script.

- `step`, `returnTo` and `release` go through `createFoldEnginePort`.
- It keeps the `rebase` motion of every state it lands, for `RepeatSourceStep.rebase`.
- When a rebuild's parent is placed in 3D, it computes the eye as `foldDefaultEye(engine.scene(parent), foldStepLandsAtTurnView(parentNode))`.
- `foldSeenSides.ts` imports the simulator, so it stays out of the worker bundle.

### Session: `insertStep` (lane D)

```ts
// fold/session/foldSessionInsert.ts
export type FoldInsertProgress =
  | { readonly status: 'idle' }
  | { readonly status: 'refolding' | 'review'; readonly after: string | null; readonly before: string;
      readonly stepId: string; readonly op: FoldOp; readonly state: FoldEngineStateHandle;
      readonly fingerprint: FoldStateFingerprint; readonly done: number; readonly total: number;
      readonly nodes: ReadonlyMap<string, FoldRebaseNode<FoldEngineStateHandle>>;
      readonly report: FoldRebaseReport | null };
export type FoldInsertOutcome =
  | { readonly status: 'inserted'; readonly stepId: string; readonly fingerprint: FoldStateFingerprint; readonly report: FoldRebaseReport }
  | { readonly status: 'cancelled'; readonly by: 'user' | 'change' | 'engine'; readonly during: 'refolding' | 'review' }
  | { readonly status: 'refused'; readonly refused: FoldEngineRefused }
  | { readonly status: 'blocked'; readonly code: FoldInsertRefusalCode }
  | { readonly status: 'failed'; readonly error: WasmErrorEnvelope }
  | { readonly status: 'stale' }
  | FoldUnavailable;
// FoldSession gains: insertStep(op: FoldOp, choices?: FoldChoices): Promise<FoldInsertOutcome>;
//                    confirmInsert(): boolean; cancelInsert(): boolean;
// FoldSessionSnapshot gains: insert: FoldInsertProgress
// FoldSessionDocumentSource (foldSession.ts:140–152) gains:
//   insert(draft: FoldInsertDraft, repins: ReadonlyMap<string, FoldStepRepin>, loadId: number, id: string): string | null;
```

**The flow:**

1. **Busy.** Return `unavailable('busy')` while `committing` is set. The flag is shared with `commitStep` and `commitLanded` (1545–1555): one insert at a time (D5), and no commit during one.
2. **Where it folds from.** Call `foldableFrom()` (907–921), then `foldInsertTarget`.
   - An op that cannot be inserted, a locked target, or a target that is a plain append each return `blocked`.
3. **Settled replay.** Wait until the replay for this load and document is done.
4. **X itself.** Take the preview's state when it landed this op, or fold it. Use a helper factored out of `commit` (1293–1341), with no change to its behaviour. X's id comes from `randomFoldId('fstep')`.
5. **Refold.** Publish the `refolding` state and run `rebaseFoldSteps(foldRebasePort(engine, worker), …)`.
   - Progress updates `done`, `total` and `nodes`.
6. **Cancelling.** `current()` turns false on any of:
   - a change to the document, the reader or the load, outside `quiet` (subscribe, 825–866);
   - engine loss;
   - stop, linger or dispose;
   - `cancelInsert()`.
   - Then release `owned`, and X unless the preview gave it, in which case it goes back to the preview. Release only states of the live generation.
   - The UI locks navigation while an insert runs (lane G2), so a cursor move is a safety net here, not the usual way out.
7. **Review.** When `foldInsertNeedsReview` is true, publish `review` and wait for `confirmInsert`, `cancelInsert` or a cancelling change.
8. **Write.**
   - Adopt X (under B's state) and every landed node (under its new parent, with the op and choices as written) at `runTicket` (`engine.adopt`, foldSessionEngine.ts:45–71).
   - Set `quiet` around `source.insert(…)`. If it returns null, withdraw everything and return `stale`.
   - Then set `progress = foldProgressStillValid(progress, written)` (348–363), set `ahead` to the landed-ahead for X and every landed node, set `aheadTicket = runTicket`, and render.
9. **Finish.** `insert` returns to `idle` in `finally`.

**Landed-ahead for many steps.**

- `FoldLandedAhead` (405–411) holds `replays: ReadonlyMap<string, FoldNodeReplay>`.
- `foldLandedAhead(document, loadId, landed[])` takes each step's id, state, fingerprint and status.
- `withLandedAhead` (454–467) overlays every node that the progress does not hold, with the same path and not pending.
- `settlesLandedAhead` (439–446) is true only when the progress holds all of them with the same paths.
- A single commit passes one node with status ok, so commits behave as before.

**Why this matters.** `deriveFoldSessionNodes` (377–399) reads a step's replay by id only. Without this, the step after X would show its pre-insert state until the new replay reaches it. [code]

### Store action (lane D)

```ts
// store/workspaceStore/types.ts, FoldSlice (beside commitFoldSteps, 3194)
insertFoldStep: (draft: FoldInsertDraft, repins: ReadonlyMap<string, FoldStepRepin>,
                 options: { loadId?: number; id: string }) => string | null;
```

**What it does** (foldSlice.ts):

- It returns null when `outlived(loadId)` is true, when the reader's cursor is not `draft.after`, or when `foldInsertTarget(shown, reader.activeChild, after)` is not an insert before `draft.before`.
- Otherwise it calls `commitShown('Insert step', doc => insertFoldStep(doc, draft, repins, () => options.id)?.document ?? doc)`. That gives one undo entry, marks the project dirty, and does nothing on a no-op.
- It then calls `withFoldCursor(reader, document, id)` (foldReaderState.ts:120–135).
- `store/workspaceStore/foldSession.ts` (29–49) maps the source's `insert` onto this action.

### UI (lanes G1 and G2)

As built in waves 2 and 3. D7 (lane I) has since removed the choice, the
`branch` placement and the New branch state, and D9 (lane L) the Step pane's
placement sentence and Replace: where this section and D7 or D9 differ, they
hold.

**Placement predicate** (`fold/insert/foldInsertPlacement.ts`):

```ts
export type FoldInsertChoice = 'insert' | 'branch';
export type FoldCommitPlacement = 'append' | 'branch' | 'insert' | 'replace';
export interface FoldPlacement {
  placement: FoldCommitPlacement;
  row: { value: FoldInsertChoice } | null;
}
export function foldCommitPlacement(input: { op: Pick<FoldOp, 'kind'> | null; rebuilding: boolean;
  readOnly: boolean; target: FoldInsertTarget; chosen: FoldInsertChoice }): FoldPlacement;
```

The predicate applies these rules:

- Rebuilding gives `replace`.
- A target of `append` gives `append`.
- An op that cannot be inserted, or a read-only sequence, gives `branch` with no row; today's branch notice stays.
- A locked target gives `branch` with no row: the window offers only what works (the Fold tools' rule: don't offer what will be refused).
- Anything else gives `chosen`, with the row enabled.

This replaces `branch: cursor !== entries.length - 1 && op.kind !== rebuilding` (useFoldSequenceView.ts:138).

**Tool window:**

- **Model fields.** `FoldToolWindowModel` (490–545) gains `placement?: FoldKindChoice<FoldInsertChoice> | null` (reverseToolWindow.ts:71–91) and `insert?`.
- **The row** sits in the footer's aside slot, as in the mock: `footer.placement?: FoldKindChoice<FoldInsertChoice> | null` beside `aside` (Rotate's aside is untouched). It is drawn as `<div className={styles.aside} data-fold-placement>` around `SegmentedControl size='sm' fill`, whose accessible name is "Where the crease goes"; there is no visible heading. The footer exists only once a line previews (foldToolWindow.ts:1195), so the row appears with it.
  - The row appears only in the Precrease tool's window (D2).
  - It stays in place, disabled, while refolding and during review, so nothing moves.
  - No row where no insert is possible: at the path's tip, under a locked step, in a read-only sequence, for any other tool.
- **Refolding.** `FoldWindowButton` (446–451) gains `busy?`.
  - While refolding, the commit button reads "Refolding…", its face filled as far as the refold has come; its title and accessible name say "Refolding {{done}} of {{total}}" (QA round 2: the count did not fit the button). It is disabled and busy: the new `components/ui/Spinner`, plus `aria-busy`.
  - Cancel (or Esc) runs `cancelInsert`: the refold stops and the window goes back to the preview, so the folder can pick New branch or move the line. A second Esc drops the line, as today.
  - The label must fit the commit column at the window's narrowest width with three-digit counts. If it does not, the label goes in a span styled by the component's own module with an ellipsis; never a new rule in the shared `ui-button` block.
- **Review.** The report's sentences show in the window's refusal slot: `model.refusal`, a `FoldWindowNotice` with code `insert_review` and the new `tone: 'warning'` (`FoldRefusalNotice` passes `notice.tone ?? 'danger'`, 19). The notice has no actions of its own, so the dock never shows two Cancels. The footer stays: Cancel goes back to the preview, and the commit button, primary, reads "Insert anyway". Since D9 a failure reads the same way, Cancel | Insert anyway in the footer and no action in the notice; the dialog for Turn over and an Import CP of one file shows the words as its own body, not in a notice.
- **Keys** stay in the shortcut registry. `viewport.cancel` and `fold.commit` already run the window's verbs (foldToolWindow.ts:1265–1284).
  - In `useFoldCanvasVerbs`, cancel tries `cancelInsert()` first.
  - The commit verb does nothing while an insert is running: Enter is swallowed, and Insert anyway needs a click.
  - The canvas ignores tool picks while an insert runs; the camera can still move.
  - Navigation is locked while an insert refolds or waits in review: strip clicks, the arrow keys and card-menu verbs that move the cursor do nothing. The cards still show the refold's pictures and outcomes.
- **Commit routing.** `commitOp` (631–673) calls `insertStep` when the placement is insert.
- **The remembered choice.** `foldToolState.ts` gains `insertPlacement` (default `'insert'`). It is kept out of `foldToolInputKey` (574–589), as `freeLineSnap` is.

**Strip:**

- **Placement field.** `FoldSequencePending.branch` (useFoldSequenceView.ts:36) and `FoldStripPending.branch` (foldStripCards.ts:54) become `placement`.
- **Tag.** `pendingTag` (foldSequenceWords.ts:136–140) says "Insert" for an insert.
- **Insert placement.**
  - The pending card stays right after the cursor's card (121–139), in state `preview` and tagged Insert.
  - Every later card is numbered one higher.
- **New-branch placement.** Later cards get `dimmed` and `data-dimmed` (StepFilmstrip.module.css).
- **While refolding or in review:**
  - each later card shows its picture from `insert.nodes` (`FoldCardPictureSource`, foldCardPictureSource.ts:5), and shows `pending` until its picture arrives;
  - a card that differs shows `changed`;
  - a card that is newly broken, or inherited, shows `blocked`.

**Step pane** (FoldStepPane.tsx:94–150; useFoldStepPane.ts:95–104). `branch` becomes `placement {kind, at, total}`:

- **Insert:** "You are at step {{at}} of {{total}}: this crease goes in as step {{next}}, and the {{count}} steps after it fold again on top of it." At the sheet, it starts "You are at the flat sheet: this crease goes in as step 1, …".
- **Branch** (New branch chosen, or a tool that can only branch): today's sentence, followed by "Steps {{steps}} stay on the branch they are on." (`formatStepRuns`). That function moves from `diagram/stepNumberList.ts` to `lib/stepNumberList.ts`, and its five importers follow.
- **No tool**, where an insert is possible: "You are at step {{at}} of {{total}}: a precrease here goes in before step {{next}}. Any other fold starts a new branch." (the mock's last frame), with a flat-sheet variant. Where no insert is possible, today's sentence stays.

**Removed by D9 (2026-12-11):** the Step pane says nothing of where a step goes. `placement` left `FoldStepPaneModel` and `FoldStepPane`, `foldPlacementNotice` and the pane's sentences left the code, and their words left every locale. The strip's Insert tag and the tool window say where a step goes. What stays is the pane's warning that nothing can go in, as before: `foldBlockedHere` (`foldInsertPlacement.ts`) reads the step being folded's placement, or with none the binding's `here`, and the pane shows `foldBlockedNotice(t, reason).text` as a warning, part way along the path and never on a broken step or one after it.

**Spinner.** The new `components/ui/Spinner.tsx` has its own module, and `PictureLoading` composes it with no visible change. The copies in `DiagramImportDialog.tsx:311` and `LayerOrderBuilder.tsx:500,511` move later.

### Analytics (lanes G1 and G2)

- `trackFoldStepAdded(opKind, details?, placement?)` (trackFold.ts:96–101) adds `placement`: `append`, `branch` or `insert`, read before the commit (the commit moves the cursor onto the new step). Canvas commits send it (`trackCommitted`, useFoldCanvasVerbs.ts:505–558); the other call sites pass `append` or `branch` where they know it. G1 adds the property and `append`/`branch`; G2 sends `insert`.
- A new event, `fold insert ended`, is sent once per insert that refolded, from the canvas verb. Its properties:
  - `outcome`: `inserted` or `cancelled`;
  - `report`: `clean`, `differs`, `broken` or `stops`, whichever is worst; absent when cancelled while refolding;
  - `cancelled_during`: `refolding` or `review`;
  - `later_steps_bucket`: `bucketCount(total, COUNT_BUCKETS)` (events.ts:2360); bucketed keys end in `_bucket` here.
- `docs/analytics.md`: the `fold step added` row (371) gains `placement`, and there is a new row for `fold insert ended`.
- No ids, step numbers or geometry are sent.
- D8 (lane K): `placement` gains `replace`, a step Replace wrote. `fold insert ended` is sent from every verb that adds a step (`runFoldInsert`) and gains `outcome` `replaced`; `asked` (`none`, `review`, `failed`: what it asked before it ended, so a clean insert, one kept after its review, one Replace wrote and one inserted anyway after it failed read apart); `reason` (`broken` or `refused`, where it failed); `op_kind` (as `fold step added` names it, `import_cp` for an Import CP's); and `cancelled_during` `failed`. `fold step blocked` is removed: nothing sends it once every one-step verb tries the insert, and it never shipped.
- D9 (lane L): `placement` loses `replace` and `outcome` loses `replaced`, neither of which shipped; an insert Insert anyway wrote once it failed is `insert`, and its `fold insert ended` reads `inserted` with `asked` `failed` and its `reason`. `fold insert ended` gains `deleted_bucket`, how many steps Insert anyway deleted, in `later_steps_bucket`'s buckets, sent only where it deleted some. `docs/analytics.md` describes the current values only.

### i18n (lanes G1 and G2)

**New keys:**

- In `tools`: `fold.window.placementLabel` ("Where the crease goes", the row's accessible name), `placementInsert`, `placementInsertTip`, `placementBranch`, `placementBranchTip`, `refolding`, `insertAnyway`, and `fold.insert.broken` / `differs` / `stops` / `offPath` (with plural forms).
- In `panels`: `fold.sequence.tagInsert`, `fold.step.insertSheet`, `fold.step.insertStep`, `fold.step.insertAnySheet`, `fold.step.insertAnyStep`, `fold.step.branchKeeps`. The existing `branchSheet` and `branchStep` keep their English, so their translations stay valid.
- D9 removed the Step pane's `fold.step.insert*` and `fold.step.next*` keys from every locale, and the window's Replace words; the ask's words in `tools` (`fold.insert.*`) say what Insert anyway deletes and that undo brings it back.

**Process**, run in apps/web:

1. `npm run i18n:extract`.
2. Translate the eight locales in `public/locales/<lng>/<ns>.json`.
3. `npm run i18n:stamp`.
4. `npm run i18n:check`.

Never edit `en` by hand.

### Tests

The `.wasm.test.ts` files follow the idiom of `fold/repeat/repeatBehind.wasm.test.ts`. They `initSync` the fold wasm, use `withFlatScenes({...createFoldEngineCalls, ...createFoldEngineCompoundCalls})`, read fixtures with `parseNativeProjectFile` and `readFoldSequences`, and skip when the bridge is not built.

**Lane A:**

- `foldSequenceEdits.test.ts`:
  - the insert target cases;
  - X lands at C's index and the sibling order is kept;
  - every refusal.
- `foldReaderState.test.ts`:
  - undo at a fork keeps C's branch;
  - the cursor moves from X to B;
  - redo lands on X.
- `foldRebase.test.ts`, against a fake port in memory:
  - the expect rules;
  - `parentPlaced` passed down the walk;
  - a break part way, its inherited steps, and the `after` count;
  - unfold-to above and under X;
  - a Repeat that holds X (rebuild) and one that does not (record, with the old or new revision);
  - the cp-jump stop;
  - forks and `offPath`;
  - cancel;
  - a port rejection;
  - predicted paths equal the written document's digests.

**Lane B:**

- `repeatVerification.test.ts` (or a `.wasm.test.ts`): the default is unchanged, and `verifySameStep` passes a later precrease that the axis rule refuses.
- `foldSameStep.test.ts`: each aspect on hand-built states, and the decision order.
- `foldSameStep.wasm.test.ts`: real sequences with and without X: a fold along the precrease, a fold across it, a mountain where the original was a valley, and a parent that moved.
- `foldOpPoints.test.ts`: roles per op kind; copies, never mutation.
- `foldReseat.test.ts`: the move, cut and refine rules, and several segments.
- `foldReseat.wasm.test.ts`:
  - `insertedOf` after the sheet and after a folded step, and marks for a segment precrease;
  - a re-seated seed lands.

**Lane C:**

- `repeatRecord.test.ts` and `repeatRebuild.test.ts`, on a fake engine.
- `.wasm.test.ts` on `tests/fixtures/fold-regressions/repeat-after-repeat`, `repeat-behind-diagonal` and `repeat-diagonal-precrease`:
  - the recorded op executes;
  - the rebuilt op has X's mirror and lands.

**Lane D:**

- `foldRebase.wasm.test.ts`, end to end on these fixtures:
  - `unfold-to-after-import`, `repeat-after-repeat`, `repeat-behind-diagonal`, `repeat-diagonal-precrease` and `collapse-person-step-28` (fold-regressions);
  - `petal-fold` and `raise-flap-3d` (fold-examples).
- Each test inserts after the sheet and after a step part way along the path, writes the document, and replays it from scratch.
- Every status must equal the prediction: no `return_source_changed`, and no refusal of a Repeat's pins.
- The worker routing is tested too.

**Lane D (session and store):**

- `foldSessionInsert.test.ts` and `.wasm.test.ts`:
  - the path where nothing changes;
  - review, confirm and cancel;
  - each cause of cancellation;
  - `busy`;
  - waiting for the replay;
  - landed-ahead before the replay arrives;
  - adoption (the engine is not asked again for adopted steps);
  - one undo entry, "Insert step".
- Store and hook tests.

**Lanes G1 and G2:**

- Predicate, words and window-model tests.
- `FoldToolWindow.test.tsx`: query by role, name or `data-fold-placement`.
- Canvas verbs and Enter: insert routing, Enter swallowed, Esc cancels, analytics.
- The strip, the filmstrip's `data-dimmed`, and the pane sentences.

### Corpus check (lane F)

`scripts/fold-insert-corpus.mjs` is modelled on the witness spike and on `repeat-before-after.mjs`:

- It bundles `foldRebaseInProcess.ts` and the file readers with esbuild, and runs the Fold wasm in worker threads.
- It reads the input paths in place.
- It writes JSONL rows, keyed by sequence and step id, to `artifacts/fold-insert-corpus/` (gitignored).

**Where it inserts.** In every sequence:

- after the sheet, along the spike's four lines;
- after the active path's steps at one third and two thirds of the way along. There it uses whole lines through the parent's middle at 0°, 45°, 90° and 135°, plus one segment precrease;
- since D8, at every position, after those, a valley and a mountain fold through every layer along each of those whole lines. The summary reads them under a heading of their own, so the precreases' and repeats' lines read as before, and counts every insert by X's kind as the session would end it: at once, after its review, failed and why, or blocked (`foldInsertNext`). Since D9 "failed" is every insert whose Insert anyway deletes steps, a break on another branch included.

**What it counts:**

- outcomes, by class and by op kind;
- which comparison rule decided each step (`by`);
- the relative test run alongside the absolute check on every landed step, through `verifySameStep` directly, and how often the two agree;
- milliseconds per node, against face count;
- since D9, for each kind of X, how many steps Insert anyway would delete per failed insert, bucketed as `deleted_bucket` is.

**The mismatch check.** After each insert, the script writes the document with `insertFoldStep` and replays it from scratch with `createFoldReplayer`. A mismatch is a step whose replayed status differs from the walk's prediction. There must be none. Since D9 this write keeps every step, newly broken ones included, so the walk's prediction is checked for each of them; but for a step the file would not keep as the walk folded it (`unkept`), which no write can hold so: it goes from this write with every step under it, and the walk's word on them is not checked (`foldInsertKeptWrite`).

**The D9 check.** For every insert, the ones that end in the review or "Insertion failed" above all, the script also writes the document as Insert anyway writes it (the walk's own write, which must equal `insertFoldStep` with the walk's deletes; for a refused walk, X made the last step) and replays it fresh, as opening the file does. A clean insert writes the same document both ways, so one replay answers for both. A D9 violation is a step that was OK before the insert and is now Changed or Broken (`not_ok`), a step that was Changed before and is now Broken (`broken`: an insert never leaves a step that no longer folds), or a step Insert anyway deleted that is still there (`kept`). There must be none; the summary counts them beside the mismatches, and a violation fails the run.

Only counts go into the PR. No corpus file is named or committed, and the reporter's file is never used as a fixture.

### Validation

**Each lane**, using Node 22:

- From apps/web: `npx vitest run <its tests>`, `npx tsc --noEmit`, and `npx eslint <changed files>`.
- From the repo root: `npm run format`.
- Before a `.wasm.test.ts`, run `npm --workspace @treemaker/web run build:oristudio-fold-wasm`.
- Lane G also runs the i18n scripts.

**At integration**, the lead runs `npm run lint:web`, `npm run typecheck:web`, `npm run test:web` and `npm run build:web`.

## Checklist

- [x] Spike: re-parent + re-record pins refolds a real sequence with an
      Unfold and Repeats (`envelop.osf`, all 23 steps OK)
- [x] Decisions D1–D5 answered (D6 a follow-up)
- [x] Witness spike (re-seat, 160 runs over 40 sequences) and same-fold
      spike (comparator)
- [x] `verifyMaterial` for "folds as it did": it needs `axisRule: false`,
      and is asked only when a step's parent moved
- [x] A: `canInsertFoldOp`, `foldInsertTarget`, `insertFoldStep` + tests
- [x] A: `rebaseFoldSteps` + tests against a fake port; status rules exported
- [x] A: reader fix for undo at a fork; the append-only comments updated
- [x] B: `axisRule` and `verifySameStep` + tests
- [x] B: `samePlacement` and `compareFoldSteps` + unit and wasm tests
- [x] B: `mapFoldOpPoints`, `insertedOf`, `reseatFoldStep` + unit and wasm
      tests. Known approximation: a pleat's first-leg completion is refined
      against the old result, not the state between its legs (F counts it)
- [x] C: `recordRepeat` and `rebuildSavedRepeatSearch` + unit and wasm tests
- [x] Wave 1 integrated on `claude/fold-insert-step`, green locally (#793)
- [x] D: worker entries, the session's port, the in-process port, and the
      end-to-end `foldRebase.wasm.test.ts`. Known limit: a Repeat whose
      range holds X cannot be rebuilt where X creases the paper its
      mirrored steps are located on (`segment_not_on_a_face`); the walk
      reports it broken and the replay agrees (F counts it)
- [x] D: session `insertStep`, `confirmInsert` and `cancelInsert`; the
      insert slot; adoption; landed-ahead for many steps + tests. The slot
      stays idle while `insertStep` waits for the replay and lands X, so G2
      sets the store's busy flag from its start (review finding D-5)
- [x] D: store `insertFoldStep` ("Insert step") + tests
- [x] G1: placement predicate, the row, the remembered choice; strip
      numbering, tag and dimming; the Step pane's words; Spinner;
      `formatStepRuns` moved; `placement` on `fold step added`; i18n
- [x] Wave 2 integrated; lint, typecheck, tests and `build:web` green
      (#795). The session's `insertStep` run through the real worker in the
      browser, after the sheet and after step 2, with undo and redo
- [x] F: corpus script and README section, run on `tests/fixtures` and the
      external corpus; 0 mismatches; counts kept out of the repository
- [x] Lead reads F's counts before G2 merges: inserts after a folded step,
      segment precreases, D4 rebuilds, nested Repeats (none in either data
      set, so not measured)
- [x] G2: commit routing, refolding progress, Cancel and Esc, the review,
      locked navigation, canvas ignores picks, refolding cards,
      `fold insert ended`; i18n
- [x] Wave 3 integrated; lint, typecheck, tests and `build:web` green
      (#798). The Step pane now counts the steps that fold again as the
      refold counts them
- [x] Browser check on the dev server, with proof shared: insert after the
      sheet and part way along a repo fixture and `envelop.osf`; a review of
      steps that differ; Cancel and Insert anyway; Esc while refolding; undo
      and redo at a fork; Diagram Refresh all after an insert
- [x] J: `foldReseatOpening.ts` chooses a reverse fold's or crimp's stored
      opening again where X cut its paper: the one opening the engine
      offers on the new parent that raises the same paper, or none. The
      re-seat takes the compound calls, through `foldRebaseCalls.ts`, the
      worker and the in-process port. Unit tests on a stand-in engine;
      wasm tests on `kite-outside-reverse.osf` (X along the vertical
      middle), `chain-fish-base-outside-reverse.osf` (X along the
      anti-diagonal, through a stored witness), and an opening X does not
      cut, kept byte for byte
- [x] J: corpus check on `tests/fixtures/fold-regressions` and
      `tests/fixtures/fold-examples`, before and after: `choice_broken` 19
      → 0 (each an outside reverse fold's `opening`); steps under X same
      2624 → 2653, broken 41 → 22, inherited 25 → 15; outside reverse folds
      the same 35 → 64 of 64; 29 openings chosen again; no step that was
      the same changed. On the external corpus no step that was the same
      changed and no `opening` break is left; both runs 0 mismatches, 0
      leaks, 0 errors; its counts kept out of the repository
- [x] J, after review: an opening not chosen again is re-seated as before
      lane J, its witnesses moved by the move pass (one on X's crease into
      the larger part of its face); the opening chosen replaces them. It
      is written only where the new parent, asked with it named, finds it
      again (`unresolved` otherwise: a piece too thin to hold its witness).
      One reading of a reverse fold's or crimp's offered openings,
      `askOpeningTip` (`fold/engine/foldEngineOpenings.ts`), shared with
      Repeat's openings behind. Tests for a face both of whose pieces stay
      in the tip, the 1e-9 bound, declines with a witness on X, the thin
      piece, and an opening X does not cut whose stored witnesses no
      engine gives (removing the rule fails it)
- [x] J, after review: the fixtures corpus counts are unchanged (29
      openings chosen again, `choice_broken` 0, no step that was the same
      changed); on the external corpus no step that was the same changed
      and no `opening` break is left; both runs 0 mismatches, 0 leaks, 0
      errors
- [x] D7 answered (2026-12-10): insert only, no new branches; Repeat
      inserts a repeat of precreases or is disabled
- [x] I: one placement predicate with a blocked reason; the session's and
      the store's commits refuse away from the tip; the Insert | New branch
      row, the remembered choice, the `branch` placement and the strip's New
      branch state removed, with their words in every locale; existing
      branches still navigate
- [x] I: every verb that adds a step goes in or is disabled with its reason
      away from the tip (tool window with Go to last step, canvas, rail,
      keys, header and step menus, Fold menu, Import CP one file or several,
      Turn over, Rotate, Collapse, Adjust order, Unfold to step, Repeat);
      the Step pane's and the strip's words; `fold step blocked`, and
      `placement` without `branch`
- [x] I: `canInsertFoldOp` takes a Repeat of precreases; Repeat's range part
      way holds precreases only; the walk, session `insertStep`, the worker
      port, `insertedOf`, re-seating and D4 handle a Repeat X, with unit
      tests, a wasm end-to-end test and the Repeat tool inserting at an old
      step; the corpus check builds a Repeat X after each folded step
- [x] I, review fixes: `commitStep` asks again once its step has folded, so a
      redo meanwhile starts no branch, and the canvas, the step menu's turn
      and the 3D Rotate say why; the store's `commitFoldStep` writes nothing
      after a step with one after it; `fold step blocked` counts a fold
      located away from the tip, not a tool in hand while the reader steps
      back
- [x] QA round 1 integrated (lanes I and J): lint, typecheck, i18n,
      format, script tests, the web unit suite and `build:web` green; the
      corpus check on both data sets with 0 mismatches, 0 leaks, 0 errors,
      a Repeat of precreases among the inserts
- [x] Browser check of round 1, with proof shared: no Insert | New branch
      row in the window or the review; a fold away from the tip refused
      with Go to last step; Rotate, Collapse, Adjust order, Unfold to step,
      Turn over and Repeat disabled with their reason where nothing can go
      in; Repeat inserting a repeat of a precrease at an old step, as one
      undo step; branches a file holds still navigate
- [x] D8 answered (2026-12-11): try any one step part way; a failed insert
      offers Replace
- [x] K: `canInsertFoldOp` takes every op; every one-step verb adds through
      `addFoldStep` and goes in part way (fold tools, Repeat over any range,
      Turn over, Rotate, Collapse, Adjust order, Unfold to step, an Import
      CP of one file); Show as individual steps and several Import CP files
      stay disabled there (D5); lane I's at-tip gates and their words gone
- [x] K: the failure: `failed` phase, Replace and Insert anyway in the
      window, the shared dialog for Turn over and an Import CP of one file,
      words in every locale; `foldInsertNext` decides what follows a refold
- [x] K: Replace: `replaceFoldSteps`, the store's "Replace steps", the
      session's `replaceInsert`; undo of a Replace at a fork keeps the
      reader's branch; wasm end-to-end tests of a valley fold put in part
      way and of Replace on a fixture whose next step breaks
- [x] K: `fold insert ended` gains `replaced`, `asked`, `reason`,
      `op_kind`; `fold step blocked` removed; `docs/analytics.md`
- [x] K: corpus check puts in a valley and a mountain fold through every
      layer along the precreases' whole lines, reported apart and by how the
      session would end each insert; on the repo's fixtures 0 mismatches,
      0 leaks, the precreases' and repeats' counts unchanged
- [ ] K: browser check of D8 at integration (the lead)
- [x] D9 answered (2026-12-11, QA round 3): Insert anyway is the new state;
      an insert never leaves a broken step; Insert anyway takes Replace's
      place; the Step pane's placement notice goes
- [x] L (A): every later step that was OK takes its new `fs1` on Insert
      anyway, whether it folds as it did, differently or unchecked; none
      shows Changed after the insert or after save and reopen; a Changed
      step keeps its own; unit, session and wasm tests
- [x] L (B): the walk's `deletes` (every newly broken step, on the path or
      off it) and its Insert-anyway write; `insertFoldStep` deletes them in
      the insert's one undo step, "Insert step", and undo brings them back;
      a refused refold makes X the last step; any newly broken step fails
      the insert; `replaceFoldSteps`, `replaceInsert`, "Replace steps" and
      Replace's words removed; wasm end-to-end tests through the session:
      a valley fold whose next step breaks on `collapse-person-step-28`, at
      a fork, undone and redone; a break part way along `petal-fold`, the
      step before it kept; a step
      that folds differently on `crimp-lines-meet-on-fold`, OK after a
      fresh replay
- [x] L (C): the ask is Cancel | Insert anyway in the window and the
      dialog, for a failure as for a review, with what Insert anyway
      deletes and that undo brings it back; the dialog's words its own body,
      not a nested notice; words in every locale
- [x] L (D): the Step pane's "You are at step N of M: …" notice, its model
      field, `foldPlacementNotice` and its words in every locale removed;
      a pane test at an earlier step, folding or not, finds no notice
- [x] L (E): the broken-step notice and "Delete this step and what follows"
      kept, for steps that break other ways
- [x] L (F): `fold insert ended` without `replaced`, with `deleted_bucket`
      only where Insert anyway deleted steps; `placement` without `replace`;
      `docs/analytics.md` with the current values only
- [x] L (G): the corpus check writes each insert as Insert anyway writes it
      too, replays it fresh and counts D9 violations beside the mismatches;
      it reports the steps Insert anyway would delete by X's kind; on the
      repo's fixtures 0 mismatches, 0 leaks, 0 D9 violations; one precrease
      and 11 valley and 11 mountain inserts whose only break is on another
      branch move from review to failed, every other count unchanged
- [x] L (H): D9 in this plan; D3, D8, the Interaction, Edge cases and the
      report updated
- [x] L fix 1: a re-pin the file would not keep no longer refuses the
      walk: a step that lands so breaks there (`repin_not_kept`) and is
      deleted as any newly broken step, one that no longer folds is
      deleted without it, and one broken before stays as it is stored; the
      corpus check and the wasm test leave such a step out of the write
      they hold the walk to (`foldInsertKeptWrite`); unit and session tests
- [x] L fix 2: the Step pane's warning that nothing can go in, under a
      newer build's step or read-only, back as before D9 (`foldBlockedHere`,
      the binding's `here`), with its pane, panel, words and unit tests
- [x] L fix 3: a failed insert whose only breaks are on other branches
      says a step there no longer folds, worded for what goes in, then
      deletes "it" or "them" (and the steps after); "change too" counts
      only the branches that fold differently; Undo's "it" or "them" by how
      many steps go; words in every locale
- [x] L fix 4: `reason: broken` described as a break on the path or on
      another branch, in `analytics/events.ts` and `docs/analytics.md`
- [x] L fix 5: the D9 check also holds a step that was Changed to folding
      (`broken`), in `foldInsertViolations` and so in the corpus check; a
      wasm session test saves the project and opens it again before its
      fresh replay
- [x] L fix 6: `foldInsertNeedsReview` no longer tests a break, which
      fails the insert before it is asked; `foldBlockedSentence`'s comment
      true again; `FoldInsertSubjectOp` no longer exported
- [x] L fix 7: the insert's own dialog is described by its words
      (`ModalFrame`'s `describedBy`, `aria-describedby`); other dialogs
      unchanged
- [x] L fix 8: undo at a fork opening its newest branch left as Delete
      step does it, in the Decisions' open list
- [x] Main merged (#797's Collapse new lines and Hold still, #800, #804):
      a Collapse's `heldAt` is re-seated as paper (D6 of
      `fold-collapse-hold-still.md`), and the ends of its new folds and
      marks are visited as lines and left; unit tests, and a wasm test of
      an insert that moves the root under a Collapse: with `heldAt` it
      lands where it did, its point moved off X. Known limit: a Collapse
      saved before Hold still stores no `heldAt` and continues the parent's
      root, so where X moves the root it still folds differently (moved
      whole); re-pinning one is that plan's "Not in this PR"
- [x] Main merged, Collapse's window: while a Collapse goes in, the
      window holds its mode, letter, Crease through all layers and Hold
      still pin still, the pin kept first in the footer's row so Cancel and
      the busy commit never move (a letter pressed would have stopped the
      insert); unit and rendered tests
- [x] Main merged, Undo and Redo: while a Collapse goes in it still holds
      its edits, so Undo (asked of the tool first, main's tool history)
      steps back its last one, which stops the insert with nothing
      written, and Redo with nothing of its own is held; once the step is
      in Collapse lets go, so Undo takes back "Insert step" whole. A
      Collapse part way goes in with its new lines and `heldAt` as asked,
      and the written step keeps them. Tests over the canvas's verbs and
      the wasm walk
- [ ] L: browser check of D9 at integration (the lead)
- [ ] Draft PR to main, with the corpus counts in its description only
