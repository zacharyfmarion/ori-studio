# Diagram: fold lines between steps

## Goal

When a step is drawn, linked from Edit or imported, the step before it gets
mountain and valley lines on the creases that change between the two, wherever
they can be seen. An imported crease pattern sequence arrives with them on every
step. They are ordinary annotations: move them, restyle them, delete them. Outside
an import, none is drawn before the author has said they want them.

Zach, 2026-12-23: "I want to automatically create mountain / valley lines for
visible creases that changed from the previous step (kind of like importing a
collpase step from the fold workspace) like defox does. [...] Basically this
would be if you were to draw / link a new diagram step. [...] It should
automatically add them for imported crease pattern sequences as well".

The lines go on the **earlier** of the two steps, because its picture shows what
to fold next. A card pulled from Fold already works this way.

**Not in the first version:** arrows, captions, and lines on 3D, simulated or
saved views (see Later).

## The rule

Compare a step's creases with the next step's, on the sheet.

1. **Draw the folds that are new**, each as a mountain or a valley as the viewer
   sees it.
2. **If nothing is folded, draw the creases that are new**, as valley lines: the
   step is a fold and unfold.

Nothing else is drawn. In particular:

- **A folded edge that turns the other way gets no line.** It lies on a solid
  outline, so its dashes only thicken the outline. Authors never draw it (0 of 9
  in the diagrams below). A collapse pulled from Fold does draw it today.
- **A fold that opens gets no line.**
- **Hidden stretches get no line.** If all of a step's folds are hidden, the step
  gets none, even if a new crease shows: the crease is not the instruction. A new
  crease has one exception, below: a layer over it that is creased there already.

**When the next step is shown as a crease pattern, only rule 2 applies.** Its
mountains and valleys are its own instruction. Of the 14 flat steps checked that
come right before such a picture, none has its new folds drawn by hand. One author
does draw them on three simulated steps, where the crease pattern is a second view
of the same step. The first version leaves simulated steps alone.

**A crease that the next step tells to make itself is left to that step.** Some
authors give a fold and unfold step the pattern it ends with: the new crease is there
from the start, under the line they drew along it. By the patterns alone, the step
before made it. So a new crease along a mountain or valley line that its author drew on
the next step is not drawn a step early, unless this step has one along it as well.
`creasesToMake.ts` is the rule, which the diagram's video goes by too
(`recognise-folds-between-patterns.md`).

### How a line is drawn

- One fold is one line, end to end, even where the next pattern cuts it into
  pieces or layers cross it. Its pieces are joined on each layer first, and only
  then with those of the layers beside it, so a fold through several layers of a
  spread picture stays straight.
- It runs on past the paper that is creased, where two flaps only meet along it and
  the next step folds one onto the other over it. A page of the model turned over is
  one fold from end to end. It stops where a layer runs across it, or where the two
  flaps do anything else.
- A fold along the edge of the layer over it is drawn on that edge, or on the edge of
  a layer under that one if both end along the fold and the lower one shows. So is one
  where two flaps meet, as when a cupboard fold is folded in half down the middle.
- A new crease under a layer that has a crease there already is drawn on that layer,
  where it runs along the whole of that crease: the two are folded and unfolded
  together. Along only part of it, the line would stop in the middle of the layer.
- On a picture with its layers spread, a line follows its layer.
- On an enlarged step, a line stops at the frame.
- A piece shorter than about 1% of the picture is a speck, and is not drawn. On the
  strip of a layer behind that a spread opens, a line has to be long enough to show
  its letter: about 7% of the picture for a valley, 15% for a mountain. Shorter, it
  is a tick beside the line on the layer in front.
- The line has no style of its own, so it follows the diagram's.

### Which step is "next"

The step right after it. A turn sign and a step with no picture yet are passed
over. Every step is compared with that one step only, so a line always describes
the very next fold.

## What the author sees

**Drawing or linking a step.** Finish the pattern window, or link a sheet. The
new step appears, and the lines appear on the card before it. One undo takes back
both. The first time, they are asked whether they want this.

**Importing a sequence.** The steps land with their lines, unless **Draw fold
lines** is switched off in the dialog. The step they land after gets its lines to
the first of them. The dialog's last message adds "Steps with fold lines: 138" to
"Steps added: 205".

**Changing something later.** Editing a pattern, refreshing a picture, turning
the view, or reordering, inserting and deleting steps redraws the lines of the
steps involved, in the same undo step.

**Changing the lines.**

- One the author moves or restyles is theirs from then on, and stays.
- One the author deletes stays deleted. Turning the switch off and on brings it
  back.
- Where the author has already drawn a line along a fold, no second one is added,
  and none is drawn there when they delete theirs.

### Asked first

Zach, 2026-12-24: "im a bit worried about this happening automatically by default -
i think the ideal UX would be that the first time that we *would* add an automatic
mark, we ask the user if that is what they want".

The first time a step the author adds would put lines on the one before it, a dialog
asks **Draw fold lines automatically?**, over their own step as it would look with
its lines. Until then the steps wait: nothing is drawn on them.

| Answer | What happens |
| --- | --- |
| Draw Fold Lines | The setting goes on. The steps that waited get their lines, as an undo step of its own. |
| No Thanks | The setting goes off, and they are not asked again. The diagram stays as it is. |
| × or Escape | Neither. They are asked again once the app is next opened. |

- A press outside the dialog does nothing, so no stray press is an answer.
- Only an edit that adds or changes a step raises it. Opening a file does not, nor
  does an import, which has a switch of its own, or any of the switches below.
- It shows over the Diagram alone, once the pattern window has closed. A step sent
  from another workspace asks when its author is back in the Diagram.

### Three switches

| Where | Switch | For |
| --- | --- | --- |
| Settings, Diagram Workspace | **Draw fold lines automatically** | The steps to come, in any diagram whose own switch has not been used |
| Step pane, no step selected | **Automatic Fold Lines** | Every step of this diagram, and the steps to come in it |
| Step pane, one step selected | **Automatic Fold Lines**, with a line of text under it | That step |

- **The setting is not copied into a diagram.** It decides for each step as it is
  added. Turned on, it changes no step there is: that is the diagram's switch.
- **The diagram's switch, once used, decides for that diagram**, whatever the setting
  is. Turned on, every step gets its lines except those turned off by hand (all of
  them, if every one was). Turned off, the app's lines go. Lines the author deleted
  stay deleted either way.
- **It says which steps differ from the rest**: "On for 37 of 38 steps", "New steps
  only", "Off for new steps". It shows halfway then, unless they are only steps turned
  off by hand.
- **An import has its own**, Draw fold lines, on each time unless the diagram's switch
  is off. It is for the steps it adds and the one they land after, and changes neither
  the setting nor the diagram's switch.

With several steps selected, and in a card's menu, the step's switch is **Add Fold
Lines** and **Remove Fold Lines**, each only while it can act.

The text under the step's switch says what happened, so a step without lines
never looks broken:

| Case | Text |
| --- | --- |
| Lines drawn, moved ones counted | 10 lines from step 8 |
| Some deleted | 8 lines from step 8, 2 removed |
| All deleted | You removed the lines from step 8 |
| The author's own along every fold | You drew these folds yourself |
| Last step | Drawn once a step follows |
| Nothing new | Step 6 makes no new fold |
| All hidden | The folds to step 133 are hidden in this picture |
| Next step is a crease pattern, or has its author's lines along all it creases | Step 4 shows its own folds |
| This step is a crease pattern with folds | This picture shows its own folds |
| Next step comes from Fold or References, or is an upload | Step 8 has no crease pattern to compare |
| Another model, or a sheet of another shape | Step 8 is a different crease pattern |
| Picture saved before faces were stored | Refresh this picture to draw them |
| Kept as an image, too detailed to store as lines | This picture can’t have them |
| 3D or simulated | Only flat pictures can have them |
| Past the 500 annotations a step holds | Too many to draw |

A step that can never have them (an upload, a card from Fold or References) does
not show the switch. While the switch is off, its line of text keeps its place, so
nothing under it moves.

A card's menu has no room for that text, so when Add Fold Lines draws nothing there,
a message says "No fold lines to draw on step 6" and why. For several steps, or the
whole diagram, a message says how many steps have lines, and how many have a picture
from before faces were stored: "13 steps need a Refresh first".

**Add Fold Lines** shows on a flat step whose switch is off, **Remove Fold Lines** on
one with lines on it. A step whose lines were all deleted by hand offers neither, so
adding lines to a whole diagram never brings back what its author took away.

## Edge cases

| Case | What happens |
| --- | --- |
| A diagram saved before this | Nothing changes when it opens. |
| A new step added to one | The new step is switched on, or waits for the answer, and so does the step before it, unless that one has mountain or valley lines of its author's own. |
| A step switched off by hand | Stays off, whatever is added after it, and when the whole diagram is switched on. |
| The step asked about is deleted or changed before an answer | The question goes with it. The next step to get lines raises it again. |
| Yes, then undo | The lines go, and the setting stays on for the next step. |
| No, or closed | The steps keep waiting. The diagram's switch, or their own, still draws their lines. |
| A diagram made where the setting is on, opened where it is off | Its lines are in the file and stay. Steps added there follow the setting there, unless the diagram's own switch says. |
| Duplicate Step | The two show the same creases, so the lines sit on the copy, right before the fold. |
| The same state shown twice, or again from the other side | The same: the lines are on the later picture. |
| A step seen from the back | Mountain and valley swap, as they do for the viewer. |
| A step turned or mirrored | The lines turn with it. |
| Files drawn at different sizes | Compared on the sheet, so they still match. |
| An unrelated next pattern | If the step has four folds or more and less than half their length is in the next pattern, nothing is drawn. |
| A step whose folding failed or waits, on import | It has no lines itself until it folds. The step before it still gets its own. |
| The picture replaced by an upload, or removed | Its automatic lines go with it. Edited ones stay. |
| Lines pasted on another step | They are the author's there. |
| A line that is selected when its step's lines are drawn again | It stays selected if it stays. If it goes, the selection lets it go. |
| Printing, PDF and image export | The lines are in them, as any annotation is. |
| A picture that stacks its layers in another order than the next | A line shows the letter of the layer seen here. One line in the Crane example (step 25) differs from its author's for this reason. |
| A pattern that already holds the crease its step makes | With a line of its author's along the crease, it is that step's, and nothing is drawn on the one before. Without, the line lands one step early, where the crease is not there yet. Two of the eight authors checked keep their fold and unfold steps this way, and draw the lines. |
| Such a line drawn, moved or deleted later | The lines of the step before follow, in the same undo step. |
| A step that adds creases and also unfolds | The new creases are drawn. One author checked does the same, another does not. |
| A step from a newer version (locked), or a read-only diagram | Never touched. |
| Opened in an older version | The lines show as ordinary annotations, and the switches' state is kept in the file. |

## What was checked

Over real files. No designer's file or picture is in the repository.

**A 205-step sequence**, imported whole, with the code as built. All 204 pairs could
be compared. 139 steps get lines: 401 lines, two on a typical step and 71 on the
largest collapse. Of the 65 others, 48 are followed by a step with no new fold (the
same picture again, or one that only unfolds or turns an edge) and 17 have
everything hidden. With the layers of 70 of these steps spread, each has the lines it
has on its flat picture, 193 in all.

**The lines Fold draws itself.** 124 sequences folded in the Fold workspace, 112 of
them from the external corpus, were pulled into a diagram, exported as crease
patterns and imported again with the same views. Fold knows which fold each of its
steps is, and draws its lines from that. 2,370 steps have a line on at least one side,
and on 2,122 of them (90%) the lines are the same. Of the other 248:

- 128 have a line only from Fold. On 84 it is a fold that opens, which the rule leaves
  out.
- 89 have lines on both sides that differ: most often in a letter (34), in which of
  the layers lies on top (17), or by an edge that turns the other way (10).
- 31 have a line only here, nearly all where Fold draws none on the step: a repeat, a
  jump to an imported pattern, an arrow alone.

Lines used to stop where the creased paper does. Running on across flaps that turn
together, and drawing a hidden crease on the layer creased over it, took this from
2,045 steps (86%) to 2,122, and made no step worse. Two more rules were tried and left
out: running a line on along any old crease that continues it, and drawing a hidden
crease on only part of the one over it, which left four lines ending in the middle of a
layer and gained nothing.

The rule itself was agreed on throwaway code first. That is where the numbers below
come from.

**Eight diagrams whose authors drew lines by hand**, on 47 flat-folded steps:

- 88 of their 107 lines are drawn with the same letter; 26 steps come out exactly
  as their author drew them, among them steps 8 and 20 of the Crane example.
- 19 are not drawn. 11 lie on creases the step's own pattern already had, 6 on
  creases the next pattern does not have, and 2 on edges already folded.
- 37 more are drawn: 25 folds of the same move that the author left out, and 12
  new creases.
- Rule 2 applied on nine of the steps. On all nine the author drew the same kind of
  step: valley lines with a fold and unfold arrow. On five, 8 of the author's 9
  lines come out the same. On the other four the step's own pattern already had the
  creases, so the rule drew the ones after them.

So roughly three lines in ten are ones an author might delete. That is why a
deleted line has to stay deleted.

On 47 more flat steps the rule draws lines where the author has none. 41 of them
are in one diagram where 95 of the 111 flat steps have nothing drawn on them. Of the
other six, two only say to repeat earlier steps, and one only unfolds.

**Creases that a step tells to make.** With the lines turned on for every step of 28
diagrams, 20 steps in three of them no longer get the creases of the next, 88 lines in
all. 19 of those have lines of their author's on them already. No other step changed.
Turning them all on takes as long as before, but for one diagram of 146 steps with many
such creases: 1.5 s where it took 1.2.

**Speed**, as first built: 12 ms for a typical pair of the long sequence and under
100 ms for the largest; all 204 take 2.8 s, spread over the import. In the app, Add
Fold Lines on all 205 steps at once takes 1.8 s. Lines from end to end and creases
under creased layers add about a tenth, and joining on each layer first 4%. An edit
that touches neither a picture nor a pattern compares a few objects and stops.

**File size.** On the same sequence the 401 lines add 80 KB and the switches 12 KB, to
a file of 160 MB. Steps that wait take 47 bytes each.

## Approach

### 1. Compare and place: pure functions

New folder `apps/web/src/diagram/foldLines/`.

- **Creases of a step** (`stepPattern.ts`). A step that owns its pattern has the
  exact creases. A linked one has its small stored drawing. Both are put on the
  sheet's own scale. Never read Edit's live sheet: it may have moved on.
- **What changed** (`changedCreases.ts`). `uncoveredStretches`
  (`fold/creaseStretches.ts`, moved out of `foldCreaseCoverage.ts` so that this can
  use it without loading Fold's code at startup) says what is left of a crease that
  another set does not cover. Identical creases are skipped first, and the rest looked
  up by their line: compared one by one, two unrelated patterns take 90 ms.
- **Where it shows** (`placeFoldLines.ts`). `zoom/zoomImprint.ts` places paper on a
  stored picture without folding again, and `zoom/faceStretches.ts` follows a stretch
  of paper across the faces it crosses, along the layer it is on when layers are
  spread, saying which side is up, which swaps the letter. On a flat sheet shown as a
  crease pattern the place is the sheet's own. `shownStretches.ts` says which parts of
  a line show, and how: on its own paper, on a strip that only the spread opened, or
  along the edge of a layer over it. It reads what the picture draws rather than the
  layers' stored levels, since the kernel leaves some buried layers without one.
- **How far a fold runs on** (`foldedSheet.ts`). Whether two flaps turn over a line is
  told from the next step's crease pattern alone: on a way over the paper from the one
  to the other, each fold crossed turns what lies past it over. So the lines are the
  same whatever the next step shows, another side, a 3D view or no picture yet.
- **A crease under a creased layer** is looked for from the new crease: where it lies on
  the paper of each layer there, and only then among the creases the sheet had, of
  which a complex model has thousands.
- **The answer for a pair** (`foldLinesBetween.ts`): the lines, each with its place
  on the paper and in the picture, or the reason there are none. Remembered by the
  step's picture and the next step's pattern, so asking twice costs nothing. Where the
  next step has lines of its author's, also by those, by the picture they are on and by
  the pattern after it.
- **Whose a new crease is** (`creasesToMake.ts`), by the lines the author drew.
- **What a step has of them** (`linesOnStep.ts`): each line drawn, taken over by its
  author, taken away or missing, which `foldLineStatus.ts` counts and
  `foldLineWords.ts` says.

### 2. One rule, on every edit

`beforeCommit` in `diagramSlice.ts` already settles page counts, arrangements and
frames after every edit, "so no verb can forget it". `settleFoldLines(base,
edited)` joins it, before `withReferencedAssets`:

1. Switch on each step that just got its first crease pattern, and the step before
   it (`foldLineSwitches.ts`), or leave them waiting while their author has not said
   whether they want any.
2. Find the steps whose picture or pattern changed, or whose next step did, with the
   mountain and valley lines its author drew there. An edit to text, style or layout
   finds none and costs an identity check.
3. Note each automatic line the edit deleted.
4. Replace the untouched lines of those steps, keeping any that are the same.

Undo and redo restore whole documents, so they need nothing.

While steps wait, the same commit finds the first with a line to draw
(`foldLinesToAskAbout`) and names it in the store, which is what
`DiagramFoldLinesQuestion.tsx` shows. Loading a file is not a commit, so it asks
nothing.

The controls ask the store to switch steps (`setDiagramFoldLines`), all of them
(`setDiagramAllFoldLines`) or those that wait (`drawWaitingDiagramFoldLines`), and the
lines follow as with any edit. `foldLineActions.ts` adds what is said and counted.

### 3. What is stored

- **The lines** are `mountain-line` and `valley-line` annotations with the tag
  cards from Fold and References already use: `imported: 'untouched'`, then
  `'edited'`. On a step with a crease pattern of its own, `'untouched'` means
  automatic. Older versions read the tag already.
- **The switches** are one new field of the document, `foldLines`: the diagram's own
  switch, written once it is used, and for each step whether it is on, off by hand or
  waiting (neither), with the places on the paper of the lines its author deleted. A
  new field of a **step** would lock that step in older versions. A new field of the
  document is carried through untouched.
- **The setting** is the app's own, not a diagram's: one key in local storage, absent
  until the author has answered or set it. That the question was closed is not stored.

### 4. Import

`runImportJob` works out each pair as soon as its second step is ready, in the time
it already spends between files. The landing is one commit, as today, and finds
every answer remembered. It is told whether to draw them, so it raises no question.
Adding lines to a whole existing diagram works them out in small slices, then commits
once.

### 5. Finer creases for linked steps

A linked step's drawing is rounded to a thousandth of the sheet. Two drawings
rounded like that disagreed about what changed on 11 of 85 pairs. Rounded to a
millionth, they agreed on all 85. `captureThumbnail.ts` stores new ones that way.
The drawing grows by a fifth (204 KB to 245 KB for the largest pattern measured). Steps
drawn or imported keep their exact pattern and need nothing.

Old drawings are compared with a wider tolerance, and specks are dropped. The title
block's list of patterns reads the same drawings, and still tells them apart to a
tenth of a unit, so no pattern shows up twice there.

### 6. Traps in today's code

- `releaseCardMarks` runs wherever a picture is replaced or removed, and hands
  tagged lines to the author. An untouched automatic line must go instead. Left
  alone, every Refresh would turn the lines into the author's, and the next edit
  would find nothing left to update.
- `annotationsOutOfStep` counts every mark that is not a card's, so automatic lines
  would raise "The picture changed since these annotations were drawn". They are
  made for the picture they are on, and must not count.
- `swapCardMarks` replaces edited marks too, and offers them back in a message. A
  redraw here never touches an edited line.
- A Fold card's small drawing shows the state **after** its fold while its picture
  shows the state before. It cannot stand in for the next step's creases.
- `ToggleRow` does not pass `noteKind` on to `FieldRow`. The count needs the quiet
  style.
- The first step of a diagram is shown the way a pattern was last linked, which may be
  as a crease pattern. Two crease patterns in a row show their own folds, so neither
  gets lines.

## Affected Areas

- `apps/web/src/diagram/foldLines/` (new)
- `apps/web/src/store/workspaceStore/slices/diagramSlice.ts`: the commit rule, and
  the actions behind the three controls
- `apps/web/src/diagram/document/`: `diagramDocument.ts`, `diagramFile.ts` and
  `cardMarks.ts`, for the new field and the tag's second meaning
- `apps/web/src/diagram/capture/captureThumbnail.ts`,
  `cp-workspace/sheets/sheetThumbnail.ts`: finer creases
- `apps/web/src/diagram/import/importJob.ts`, `DiagramImportDialog.tsx`
- `apps/web/src/diagram/fold/creaseStretches.ts`, `fold/foldLineLength.ts`,
  `diagram/zoom/faceStretches.ts`: shared with Fold's creases and with the Line tool,
  which use them for the same questions
- `apps/web/src/fold/canvas/foldCanvasGeometry.ts`: a point's mirror image in a line
- `apps/web/src/diagram/zoom/zoomImprint.ts`: on a spread picture, a buried layer the
  kernel could not place no longer counts as the one on top. Enlarged frames and the
  Line tool read the same order
- `DiagramFoldLinesRow.tsx` (new, in `DiagramStepAnnotations.tsx`),
  `DiagramAllFoldLinesRow.tsx` (new, in `DiagramStepPanel.tsx`),
  `DiagramBatchStepPane.tsx`, `actions/diagramActions.ts`,
  `actions/diagramBatchActions.ts`, `ui/FoldLinesIcon.ts` (new),
  `ui/fieldRows/ToggleRow.tsx`
- `DiagramFoldLinesQuestion.tsx` (new, in `App.tsx`)
- `components/SettingsModal.tsx`: the Diagram Workspace tab. Workspace is now Edit
  Workspace, and the layout reset, which resets whichever workspace is open, moves
  from it to General. `store/settingsStore.ts` and `lib/storage.ts` hold the setting
- `apps/web/src/analytics/trackFoldLines.ts` (new), `events.ts`, `docs/analytics.md`,
  the nine locales

Open pull requests that touch some of the same files:
[#853](https://github.com/zacharyfmarion/ori-studio/pull/853) (draw pattern in Fold),
[#815](https://github.com/zacharyfmarion/ori-studio/pull/815) (angle steps) and
[#580](https://github.com/zacharyfmarion/ori-studio/pull/580) (gallery import fixes).
Whichever lands second merges main.

## Checklist

- [x] Try the rule on a long sequence and on hand-drawn diagrams
- [x] Agree the rule on real pictures (Zach, 2026-12-24: "Build it")
- [x] Compare and place, with unit tests: split and joined creases, back view,
      hidden, spread, enlarged, flat sheet, crease pattern next, unrelated pattern
- [x] The Crane example as a test: steps 8 and 20 as drawn by hand, none on step 3
- [x] The commit rule, the tag and the stored field, with tests for edit, delete,
      off and on, reorder, insert, duplicate, undo, and a file whose reader does
      not know the field
- [x] Finer creases for linked steps
- [x] Switch and its text in the Step pane
- [x] Import: lines on arrival, the step before included; the dialog's message
- [x] Add and Remove Fold Lines on a selection and in the card's menu
- [x] Analytics (`diagram fold lines drawn` by drawing, link, import or switch, with
      counts in buckets; `diagram fold lines switched`; `diagram fold lines edited`),
      strings in nine languages
- [x] Lines on spread layers: along the edge of the layer over them, where two flaps
      meet, and no ticks on the strips behind
- [x] Browser check: draw, link, import, edit, turn over, spread, undo, phone width,
      German and Russian. The desktop app runs the same code; not run separately
- [x] `npm run diagram-corpus`, lint, typecheck, tests; draft PR
- [x] Compare with the lines Fold draws, on 124 sequences
- [x] Draw the whole fold line (Zach, 2026-12-24: "yes, add it"): on past the creased
      paper, on the layer creased over a new crease, and where two layers over a fold
      end along it
- [x] Ask before the first lines, a setting, a switch for the whole diagram (in place
      of the Page pane's) and one for each import (Zach, 2026-12-24)
- [x] Browser check of those: each answer, reload, undo and redo, import with and
      without, an older diagram, phone width, nine languages
- [x] A crease that the next step tells to make is left to it (Zach, 2026-12-28:
      "Fold lines too"), with tests and a check over 28 diagrams

## Later

- **Part-folded and 3D steps.** One author drew about 400 lines by hand on 26 of
  them, so this is the most valuable next step. It needs the faces of a 3D picture
  stored, and its own rule: the lines there are often the step's own folds, or the
  ones on the crease pattern after it.
- **A next step that comes from Fold.** Its new folds can be read from its
  picture's faces. Its creases that lie flat cannot.
- **Turned edges in a collapse pulled from Fold.** Leave them out there too, so both
  draw the same lines.
- **Arrows.** The fold and unfold arrow comes first: all nine steps above have one.
  Then an arrow for a step with a single fold.
