# Diagram: Copy view from, for several selected steps

## Goal

Zach, 2026-12-23, after importing steps 188–205 and wanting them all turned
the same way: "I think what i really want is "copy view from" to be a bulk
action for steps."

Copy view from works on one step, the one open in Pose
(`diagram-copy-step-view.md`). Giving 18 steps one view means opening them one
after another and pressing Apply 17 times. The batch Step pane
(`diagram-batch-step-actions.md`) has nothing for a view.

With several steps selected, the Step pane gets the same **Copy view from**
row. Turn one step, select the run, press Apply: every step in it shows the
model the way that one does, as one undo step.

With one step selected the row is there too, without opening Pose (see "One
step selected").

Status: built 2026-12-23 (#852). A rough version was tried first in a throwaway
copy of the app, on Zach's 205-step `bodo_beta.osf` and on `milk_bodo_haag.osf`;
the numbers below come from it.

## Approach

### The row

A **Pose** section in the batch Step pane, between Order and On the Page, holds
the one-step pane's row as it is: the list with its thumbnails, Apply, and the
one line of text kept under them.

```text
Pose
Copy view from
[ Step 188              v ]  [ Apply ]
8 steps aren't shown flat
```

- **The list** has Previous step first (the step before the first selected
  one), then every step that is shown a way at least one selected step is:
  flat, in 3D, or as a crease pattern. Selected steps are in it too. The step
  chosen is never changed itself.
- **Apply** gives the view to every selected step that can take it. A view
  carries what it does for one step: flat, the turn, the side and the layer
  spread; in 3D, the angle, the spread and the light; for a crease pattern, the
  turn, the side and Flip creases. Marks move with the picture as they do now.
- **A step that cannot take it is left as it is**, and never holds Apply for
  the others.
- **The line under the row** says only what blocks, as today:

  | When | It says |
  |---|---|
  | All show it already | Same view as step 188 (Apply is greyed) |
  | Some are shown another way | 8 steps aren't shown flat (or: in 3D, as a crease pattern) |
  | Some are out of date, or keep no faces | 3 steps need a Refresh first (the pane's Refresh takes both) |
  | Some share too little paper | 2 steps share too little of the paper |
  | Some have lost their pattern or Fold step | 1 step couldn't be read |
  | More than one of these | 5 steps can't take it (each reason in its tooltip) |
  | Steps are being folded again | 7 of 17 (Apply is Stop) |

- With no step selected that could take any view, the section is left out, as
  the pane's others are.

### One step selected

Zach, 2026-12-23, with the row for several steps in hand: "copy view should also
show up in step view when a single step is selected."

One step had the row only while it was open in Pose. Now it is in the Step pane
as soon as the step is selected, in a **Pose** section right under Show as, which
is where Pose's own section is once the step is opened. It is the row for several
steps with a selection of one, so the step gets the same view from it as from
Pose.

- It says what Pose's row says: "Give this step the view of step 193", "This is
  the first step", "Refresh this step to copy a view onto it". One step is never
  counted.
- The list starts on Previous step, as in Pose, whatever was turned last.
- While the picture is captured again Apply is Stop, and the line under it stays
  empty: the card says it is being captured.
- There is no toast when it worked: the card shows the view, and the row says
  "Same view as step 193". What only the press could find is still said in one.
- It is left out for a step that has no view to take: an upload, a References
  step, Simulated, Defox, a flat fold in Perspective, a newer build's step. Pose
  and Annotate are as they were.
- The row is shown again for each step selected, so it has to be cheap. Going
  through the 205 steps with the arrow keys takes about 50 ms a press without
  it, and took 100 ms with it as first built: the closed list laid out an entry
  for every step. They are laid out from the list's first use on, and a press
  takes 58 ms.

### What the list starts on

The main use is: turn one step, select the run, press Apply. So the list has to
start on the step just turned, however the run was selected. In order:

1. The step you just turned: the last edit that changed any view changed this
   selected step's, and no other's. What was done after it, such as writing its
   instruction or moving a mark, does not hide it, and in 3D its light counts,
   since Apply gives it.
2. Otherwise the first selected step that has a view to give.
3. Or Previous step, when the rest match that first step already. This is the
   case of turning 187, then selecting 188–205.

It is worked out once for each selection, so applying never moves it, and a
choice made by hand stays until the selection changes. Tried on eight cases
(188 turned, then the run or ⌘A; 205 turned; 187 turned; nothing turned; one
step out of line): each started where it should.

Starting on the step clicked first was tried and dropped. After turning 188 and
pressing ⌘A that is step 1, and Apply would undo the turn just made.

### How the view reaches each step: passed along

A view is carried by the paper the steps share, never as numbers
(`diagram-copy-step-view.md`). Over a run it can go straight from the chosen
step to each one, or be **passed along**, each step taking it from the one
before. This plan passes it along, as an import does, and as pressing Previous
step and Apply down the run does today.

- From the chosen step, through the steps after it in order, then through the
  steps before it. Turn and rotate cards on the way count, as they do now.
- Steps that are not selected pass it along too, without being changed. So what
  a step gets never depends on what else is selected.
- A step shown another way, one whose picture keeps no faces, or one sharing too
  little paper is passed over. The next one takes the view from the last step
  that had it.
- A step that is out of date passes the view on by the picture it has, and is
  only left unchanged itself.
- An unselected 3D step linked to a pattern is passed over as well: reading it
  would mean folding it.
- A crease pattern takes the view straight from the chosen step. It is the paper
  itself, so nothing is lost on the way and there is nothing to vote on.

Both ways were compared on the flat steps of seven diagrams, against the view
the author's file has: from every fifth step of the 205, and from every step of
the others, onto all the rest.

| Diagram | Straight: matches / differs / can't tell | Passed along |
|---|---|---|
| `bodo_beta`, 205 steps | 66 % / 2 % / 33 % | 100 % / 0 / 0 |
| `milk_bodo_haag`, 34 flat steps | 91 % / 1 % / 7 % | 100 % / 0 / 0 |
| Five others, 10–51 steps | 42–54 % / 2–47 % / 0–47 % | 31–54 % / 6–50 % / 0–47 % |

In the other five the authors turned some steps by hand part way, which no rule
can know, so neither scores well there, and in two of them straight matched
more. What settles it is how a run reads. Passed along, two neighbours that
share most of their paper (70 % or more) were never shown two different ways.
Straight, that happened 2–4 times in five of the seven. Mixing the two rules
did no better.

In 3D the two gave the same view, within 1°, on all 111 pairs in two files.

### Turned in place, or folded again

**A step that only needs turning is not folded again.** It must be linked,
shown flat, up to date, and kept as a drawing with its faces; its side must
stay; and neither it nor the chosen step may have a layer spread. Its saved
drawing is turned, with the faces and creases it keeps, and stored the way a
capture is.

- Against folding the same steps again: at a quarter turn all 17 drawings were
  identical. At 127.5° the eight compared were at most 0.01 px apart, which is
  what pictures are rounded to, on a picture 588 px wide.
- Turned a full circle in 15° steps, a picture ends 0.05 px from where it
  began. Any Refresh folds it afresh.
- As built, on the development server: 17 steps turned take 0.5 s from the
  press to the last card redrawn. Folding again takes 1.1–1.4 s a step: 24 s
  for the same 17 when their side changed. From step 1 onto the whole file (204
  steps, all turned): the row knows what it will do after 0.9 s, and the press
  takes about 2 s.

**Everything else is captured again**, one step at a time, in the view it was
given: a change of side, a layer spread, a 3D step, a Fold step, a crease
pattern (which folds nothing, so it is quick).

### The run

Refresh already has the loop this needs (`captureQueue.ts`): one engine for the
steps that own their patterns, the wait while Edit is active, one layer-order
worker, progress, Stop, one undo entry and one toast. It is made to take either
job rather than copied.

- The turns land first, in one edit. The captures join that undo entry.
- One run at a time: while one goes, Refresh and Apply are greyed for the
  other. `diagramRefreshAll` becomes a run with a `kind`.
- While steps fold, Apply is Stop, the same width, so nothing moves. The second
  click of a double-click on Apply does not press it.
- The Add step menu offers this run's Stop as it does Refresh's, since the
  selection can change while it goes.
- Any Stop ends the run: the row's, the menu's, a card's, or Cancel on the
  "Folding…" toast. What is done stays, and one undo takes all of it back.
- An undo of what it has done so far ends it too, and so does another diagram
  opened in its place. Neither leaves a toast: there is nothing left to say it
  about. An edit made part way is kept as its own undo step: what the run does
  after it is a second one.
- A step edited while the run goes is left as it was edited.
- Like one step's Apply, it asks nothing first.
- At the end, one toast: "17 steps now show step 188's view", and under it any
  that were left and why: "Steps 35–42 aren't shown flat".

What Apply would do is worked out before the press for flat steps, crease
patterns and Fold steps, in slices in the background, as the links are checked.
A 3D step linked to a pattern has to be folded to be read, so it is found out
on the press and said in the toast.

### 3D and Fold steps

They need three small things the capture outside Pose does not do yet:

- take the light with a 3D view: `captureDiagramStep`'s request gets `light`,
  which its commit can already land;
- take the view without the spread on a 3D fold that has no layer order, as the
  one-step row does. That rule is in `linkedPose.ts` alone today, so it moves
  where both can use it;
- join a Fold step's capture to the run's undo entry:
  `applyDiagramFoldStepView` takes `joinEntry`, as `refreshDiagramFoldStep`
  does.

A 3D step linked to a pattern is folded twice, once to read it and once to draw
it: 0.2 s and 0.7 s for the one in these files. Fold steps are replayed: at most
67 ms each, after about a second for the first.

### The one-step row takes the same walk

Today it copies straight. From step 188 to 205 the two agree, but from step 100
to 205 it says "Too little of the paper lines up with step 100", where passing
along gets it right. With one shared function, a step gets the same answer alone
or in a selection. Previous step, its usual use, gives exactly what it gives
now, since there is nothing between the two.

### What the rough version got wrong

Each of these is a test in the build:

- Stop on the card of the step being folded skipped that step and went on,
  leaving a gap in the run. Refresh's loop ends there.
- It started on the step clicked first (above).
- It listed only steps shown the way the first selected step is, so a mixed
  selection could not use its others.
- It took a flat fold in Perspective for a flat one. It cannot take a flat
  view, so it counts as not shown flat.
- It asked for a Refresh of a step whose Fold step is gone (the milk's step 46),
  which a Refresh cannot bring back.
- It kept its progress in the row, so clearing the selection lost the Stop.

It did not give a view to a 3D step, a Fold step or a crease pattern. Those are
planned from the code, and from reading and capturing the milk's.

### Decisions

| # | Question | Answer | Instead of |
|---|---|---|---|
| D1 | Where is it? | The batch Step pane, where the one-step row's place is | A menu entry or a shortcut, which the one-step row does not have either |
| D2 | How does the view reach each step? | Passed along from step to step | Straight from the chosen step |
| D3 | What does the list start on? | The step just turned, else the first selected, else Previous step | The step clicked first, or always Previous step |
| D4 | What of steps that cannot take it? | Left as they are and counted; the rest go ahead | Refusing the whole Apply |
| D5 | What of steps that only need turning? | Their pictures are turned as they are | Folding each again, a second or more a step for the same picture |
| D6 | What does Stop leave? | What is done stays; one undo takes it all back | Putting everything back by itself |
| D7 | Does one step's Copy view from change? | It takes the same walk | Two rules for one question |
| D8 | Is there a Rotate for several steps too? | Not in this plan: turning one and copying its view does it | A row that turns each step by an amount, offered to Zach first |
| D9 | Does one step selected have the row outside Pose? | Yes, asked for by Zach: the same row, in Pose's words, starting on Previous step | Only in Pose |

### Follow-ups (not in this plan)

- Show as and Side for several steps, which the shared run makes possible.
- A light for several steps (`diagram-step-light.md` lists it).
- Views to and from a step in Perspective (`diagram-copy-step-view.md` lists
  it).

## Affected Areas

Paths are under `apps/web/src/`.

- `diagram/capture/passedStepViews.ts` (new, pure): the walk.
- `diagram/capture/paperVote.ts`, `poseCarry.ts`: each page's samples are kept,
  so a vote takes 0.1–0.25 ms instead of 4–13 ms.
- `diagram/capture/turnedFlatPicture.ts` (new): a saved flat picture, turned.
- `diagram/capture/batchCopyViewStart.ts` (new, pure): what the list starts on.
- `diagram/capture/copyViewSources.ts`: the sources for several steps.
- `diagram/capture/useStepViewWalk.ts` (new): a walk taken a few milliseconds at
  a time while a row is shown.
- `diagram/capture/stepsRun.ts` (new): the run itself: one at a time, its
  progress, its Stop, its undo entry, and whether its diagram is still open.
- `diagram/capture/captureQueue.ts`: the loop both jobs capture through.
- `diagram/capture/applyViewToSteps.ts` (new): the press: the view worked out,
  the turns landed, the rest captured, and its toast.
- `diagram/capture/stepsGivenView.ts` (new, pure): what each step comes to.
- `diagram/capture/stepViewWalk.ts` (new): a walk's slices, and its wait for a
  replay.
- `diagram/capture/captureFolded.ts`: a view given without its spread to a 3D
  fold with no layer order.
- `diagram/capture/useDiagramBatchCopyView.ts` (new): the row's store binding,
  for one step selected or several.
- `diagram/capture/useDiagramCopyView.ts`: the one-step row on the same walk.
- `diagram/capture/stepPaperFaces.ts`: what the selected steps' Refresh does for
  each, which now takes flat pictures that keep no faces, as one step's does.
  Without it the row would ask for a Refresh the pane does not offer.
- `diagram/actions/diagramCopyViewActions.ts`: the counted lines, Stop, and the
  tooltip for several steps.
- `diagram/fold/foldStepActions.ts`: `joinEntry` for an applied view.
- `store/workspaceStore/diagramCapture.ts`: the light, and the applied view.
- `store/workspaceStore/types.ts`, `diagramState.ts`,
  `slices/diagramSlice.ts`: the run with its `kind`; several pictures set in one
  edit.
- `components/diagram/DiagramCopyViewFromRow.tsx`: the drawing split from the
  one-step binding, so both panes draw one row, and the Pose section with that
  row alone; its list's entries laid out from its first use on.
- `components/panels/DiagramStepPanel.tsx`: that section for one step selected
  outside Pose.
- `components/diagram/DiagramBatchStepPane.tsx`, `diagramBatchActions.ts`: the
  Pose section, and when it is there.
- `components/diagram/DiagramHeader.tsx`, `components/panels/DiagramPanel.tsx`,
  `diagram/useDiagramBatchActions.ts`: the run's `kind`, and its Stop.
- `analytics/events.ts`, `trackDiagram.ts`, `docs/analytics.md`: `diagram view
  copied` gets `count_bucket` and `from: selected`, sent once for each Apply.
- `lib/steps/stepRanges.ts`: a count of steps, on its own.
- `styles/sonner.css`: a toast's description keeps its line breaks, so each
  reason has a line. The element is sonner's, so the rule is global.
- `public/locales/*/`: the new strings, in all nine catalogs.

No file-format change: an applied view is an ordinary pose.

## Checklist

- [x] Plan, with a rough version tried on two real files
- [x] Zach's go
- [x] The walk, with each page's samples kept. Node tests: both directions,
      unselected steps between, cards, each kind passed over, too little paper
      part way, a mixed selection, Perspective
- [x] What the list starts on. Node tests: the eight cases
- [x] A flat picture turned in place. Tests against a real capture: quarter
      turns identical, other angles within one rounding step, marks the same, an
      enlarged step the same, and no turn for a spread, an image, or a picture
      with no faces
- [x] The shared run. Refresh's own tests pass unchanged but for the renamed
      state. New: one undo entry for turns and captures together; every Stop
      ends it and keeps what is done; Refresh and Apply wait for each other; a
      diagram replaced part way; an undo part way; a step edited part way
- [x] The row in the batch pane, for flat steps and crease patterns; the toast
- [x] Fold steps and 3D steps: the light, a fold with no layer order, one undo
- [x] The one-step row on the same walk. Its tests pass, and Previous step gives
      what it gave before
- [x] Analytics and `docs/analytics.md`; i18n extract, eight translations,
      stamp, check
- [x] tsc, ESLint, Prettier and the nearby tests; `npm run diagram-corpus`
- [x] In the browser: Zach's run of 188–205 turned and turned over; the milk's
      flat and 3D steps; Stop from all four places; the one-step row and Refresh
      again
- [x] The follow-up line in `diagram-copy-step-view.md` points here
- [x] Draft PR (#852)
- [x] One step selected outside Pose: the row, in Pose's words. Tests: the same
      row as Pose's for everything Apply can come to; the section there and not
      there; the list on Previous step for each step selected; Stop; no toast
      when it worked
- [x] In the browser: one step of Zach's run, a 3D Fold step, a step folded in 3D
      to be read, with Stop part way, and a step selected in the Pages view; the
      list by mouse, by keys and typed at while shut. The 3D step in WebKit too,
      by mouse and by touch at tablet size
- [x] What selecting a step costs, measured with the row and without it
