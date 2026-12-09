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
Predicted from the code, not yet seen; see "What Insert writes".

## Approach

### The rule

Insert puts the new step **X** between the step on screen **B** and the next
step on the path, **C**: X folds from B, C now folds from X, and everything
that folds from C moves with it, its own branches included. B's other
branches stay as they are. Step ids do not change, so every link to a later
step — a Diagram step, an Unfold's target, a Repeat's range — still names it.

**Only a precrease can be inserted** (D2; other steps may follow later, so
what may be inserted is one predicate, not an assumption spread through the
refold): the whole line, a segment,
a pinch, through all layers or chosen ones. Every later step names paper by
sheet points and draws its lines in its parent's frame, and a precrease
leaves every piece of paper where it was, so those inputs mean what they
meant. A fold that stays folded, a turn or a rotation moves the paper under
them, and the later steps would fold something else without saying so.

### Interaction

1. Click the step the crease belongs after, and precrease, as today. The step
   being folded is drawn after the step on screen, as today.
2. When the step on screen has later steps, the Precrease tool's window shows
   one choice above Cancel / Precrease: **Insert** | **New branch** (D1:
   Insert by default, the last choice remembered for the session). It
   follows the window's existing aside slot (`.aside`: a row of the window's
   width above the pair). No other tool shows it: they can only branch, as
   today.
   - **Insert**: the later cards stay in line after the new one, numbered one
     on, and the tag under the strip reads "Insert".
   - **New branch**: the later cards are dimmed, because the new path will
     not hold them. (Today they look as if they stay, which is the confusion
     in the report.)
   - The Step pane's "folding here starts a new branch" says what the chosen
     option does: "You are at step 2 of 21: this crease goes in as step 3,
     and the 19 steps after it fold again on top of it." / "… folding here
     starts a new branch. Steps 3–21 stay on the branch they are on."
3. **Precrease** (or Enter) with Insert chosen: the new step is the one
   previewed; the later steps fold again, the path on screen first. Each
   later card shows that it is refolding until its new picture is in. The
   commit button reads "Refolding 3 of 19" beside a spinner, and Cancel (or
   Esc) stops it.
   **Nothing is written until the refold is done**, so a save, an undo or a
   crash meanwhile finds the sequence as it was.
4. Every later step folds as it did, plus the crease: the sequence is written
   as one undo entry, "Insert step", and that is all. No message.
5. Otherwise, the window says so in its refusal slot, once, after the refold:
   - "Step 14 no longer folds with this crease. The 8 steps after it can't be
     shown." — **Cancel** | **Insert anyway**;
   - "Steps 9 and 10 fold differently with this crease." — same buttons.

   Insert anyway keeps them as they are (broken, or **Changed**) for the
   author to fix (D3).
6. Undo takes the whole insert back, at once: the old states are still
   cached.

### What Insert writes

One edit, `insertFoldStep`:

- **X**: parent B, its op, choices and `expect`, as any commit.
- **C**: its parent becomes X.
- For every step that folds from X, from the refold:
  - `expect` := its new `fs1` when it folds as it did; kept when it folds
    differently, so the step shows **Changed** until it is fixed — the
    existing words fit: "This step folds differently than when it was saved.
    Check its inputs and the steps above it."
  - **Unfold to step**: `source` := its parent's `fh1` and `fs1` and its
    target's `fs1`. The target keeps its id. The unfolded paper keeps the
    crease: seen in the spike for an insert before the target; for one
    between the target and the Unfold, it follows from an Unfold rebuilding
    every crease made from its target on (`foldReturnHistory`).
  - **Repeat**: `parentState` and every entry's `expect` re-recorded. When its
    source range now holds X, it is rebuilt from its source steps, as Update
    from source steps does, so it repeats the new crease too (D4).
  - **Points on the new crease**: a stored point that names paper (a witness,
    a seed, `moving`, `on`, a crease picked by a point) and now lies on the
    inserted crease moves to the middle of the larger of the two parts of
    the face it named. The two parts lie in one layer, joined flat, so the
    point names the same paper.
- **No file format change.** The tree stays flat and parent-linked; every
  build that reads these ops reads the result.

### What "folds as it did" means

The same move, step for step: old step k (old parent → old state) and new
step k (new parent → new state) move the same paper to the same place in the
same order, the new states holding the extra crease. Repeat already has this
test, `verifyMaterial(before, after, tb, ta, map, side, creases)`; with the
identity map and the `'angles'` crease test it should say exactly this — to
be confirmed first (Checklist). If it cannot ignore the extra flat crease, a
small bridge query compares two states' placements and orders instead.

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
| Not a precrease | Branch only, as today; the choice is not shown. |
| A later Unfold to step | Re-recorded; keeps the crease. |
| A later Repeat | Re-recorded; rebuilt from its source when its range holds X (D4). If the mirror of the new crease is refused (on the axis, or already there), the Repeat breaks and is reported. |
| A later Import CP | The import replaces the paper, so the crease stops there; steps after it are unchanged. Reported once: "The crease stops at step 30, which imports a crease pattern." |
| A later Collapse | It rebuilds its pattern from its parent each replay, so it takes the crease and leaves it flat (it names only the creases it changes). Its order's witnesses are re-seated if on the crease. |
| A later step's line within snapping distance of the crease | It may now snap onto the crease and fold slightly differently: reported as folding differently. |
| A later step's choice no longer resolves to one result | Broken, reported. Flat creases only add forced orders, so this should be rare. |
| The crease splits a face past the face cap (4,096) | That step is refused (`too_many_faces`), reported as broken. |
| A locked step (newer build) under C | Insert refused, "Steps after this one were made with a newer Ori Studio." Its pins cannot be re-recorded. |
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
- **D4. A Repeat whose range now holds the new step.** It repeats the new
  step too ("repeat should work how you would expect").
- **D5. Several steps at once.** One inserted step at a time. No "Bring steps
  40–60 here" in this build.
- **D6. The Diagram.** Follow-up: Send Step to Diagram still appends an
  inserted step at the end.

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
  `insert`); `fold step inserted` with a bucketed `later_steps` and
  `outcome` (`same`, `differs`, `broken`, `cancelled`).
- `public/locales/*` — the new words, eight locales.

## Checklist

- [x] Spike: re-parent + re-record pins refolds a real sequence with an
      Unfold and Repeats (`envelop.osf`, all 23 steps OK)
- [x] Decisions D1–D5 answered (D6 a follow-up)
- [ ] Confirm `verifyMaterial` with the identity map ignores an extra flat
      crease; otherwise the bridge query
- [ ] `foldRebase` + unit tests: `expect`, Unfold `source`, Repeat pins and
      rebuild, points on the crease, outcomes, other branches, locked steps
- [ ] `insertFoldStep` + unit tests: re-parent, siblings untouched, one undo
      entry, refusals
- [ ] Headless Repeat rebuild + test
- [ ] Session `insertStep`: progress, cancel on change, adopt; a
      `.wasm.test.ts` that inserts into a fixture with an Unfold and a Repeat
      and replays it in a fresh session
- [ ] Tool window choice, refold progress, result notice; strip cards and
      tag; Step pane words
- [ ] Analytics events + i18n (8 locales)
- [ ] Corpus run: insert a precrease after each step of every local fold
      file (the replay-every-file recipe); count same / differs / broken
- [ ] Browser check: insert into `envelop.osf` and a petal-fold example;
      Undo; Diagram Refresh all after an insert
