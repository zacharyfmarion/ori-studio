# Diagram: Copy view from gives the layer spread too

## Goal

Zach, 2026-12-14: "Copy view should also copy spread settings in the
diagramming pose workspace."

Copy view from (`diagram-copy-step-view.md`) gives the step open in Pose
another step's view, and only its view: in 3D the camera's direction, flat the
side and turn, a crease pattern's turn, side and Flip creases. The spread was
left as the target's own on purpose ("What the target keeps of its own").
Matching a run of steps, as Zach did for steps 36–41 of the milk file, then
takes an Apply on each step and the Spread layers rows set again by hand on
each: on or off, the kind, Amount, Direction, or Keep still, Skew and Axis.

After this, Apply gives the step the chosen step's layer spread with its view,
in the same one undo step.

## Approach

### What Apply gives

| The step open in Pose | The view (as before) | The spread (new) |
| --- | --- | --- |
| 3D | The camera's yaw, pitch and orient | Spread layers on with the chosen step's Amount, or off |
| Flat | Side and turn | On or off; the kind (Default, Depth, Affine); every value — Default's Amount and reveal, with its version, which says what its Amount means; Depth's Amount and Direction; Affine's Amount, Keep still, Skew and Axis |
| Crease pattern | Turn, side, Flip creases | — (no layers) |

Still the step's own: in 3D its zoom and side; flat its layer order, its held
face, and its Presentation's kept Perspective camera. Copy view holds in
Perspective at either end, so neither step is drawn in Perspective.

### The values are copied, not carried by the paper

A view is carried by the paper because two steps hold different paper still.
A spread needs no carry: it is a choice about the picture that every pose verb
keeps as it is (`linkedPose.ts`). Turn Over and the turns keep a Depth
Direction and a Default reveal on the screen ("deeper layers step the same way
after it"), and an Affine Axis lies on the sheet. Once the step shows the
chosen step's view, the same values show its layers spread the way the chosen
step shows them — the cards between included, which turn the model as a turn
verb does and leave the spread on the screen as that verb does.

### One rule, two places

`withSpreadOf` (`applyView.ts`) gives a render another's spread. Both places a
view is taken use it:

- `carriedStepView` (`stepViewCarry.ts`): the render Apply would make, and
  whether the step shows it already;
- `withAppliedView` (`applyView.ts`): the carried render taken onto the step
  as it stands when the Apply runs, a linked pattern's (`linkedPose.ts`,
  `apply-view`) and a Fold step's (`applyDiagramFoldStepView`).

**A Perspective presentation left behind.** A flat fold keeps its
presentation when its spread goes off or changes kind; it is drawn in
Perspective only while spread Default (`drawnInPerspective`). A Default spread
copied onto such a step would draw it in Perspective, which the chosen step is
not drawn in. The presentation then goes back to Diagram, its kept camera the
step's own — as the Presentation row's Diagram leaves it.

### Same view

The view alike, as before, and the spread alike: `sameSpread` flat, the same
spatial spread in 3D, none on either. A step that shows the chosen step's view
under another spread is no longer held as "Same view as step N": Apply gives
it the spread.

### Where the step cannot take the spread

- **A linked 3D fold with no layer order.** Its 3D pose refuses a spread
  (`unavailable`), so Apply would land nothing. It takes the view alone,
  unspread — as its Spread layers is held there ("This fold has no layer
  order…"), and as a Fold state whose spread cannot be solved keeps none
  (`foldStep3dPicture`).
- **Layers a Default spread cannot spread.** Drawn unspread, the spread kept
  to say so, and said, as when Default is chosen by hand (`spreadFailedRender`,
  `saySpreadFailed`).
- **A flat fold drawn see-through** keeps a spread it cannot show, as it does
  after any pose verb.

### Around it

- **Marks** follow the picture as after any pose (`withCarriedAnnotations`):
  a copied spread moves them as a spread set by hand does. One undo step,
  "Apply view", for the view and the spread together.
- **The row** is unchanged: no option to leave the spread out (Zach's ask is
  that Apply copies it). Apply's tooltip on a 3D or flat step names it: "Give
  this step the view and layer spread of step {{number}}"; a crease pattern's
  keeps "Give this step the view of step {{number}}".
- **Analytics.** `diagram view copied` gains `spread_changed` (`true`, sent
  only then): the Apply gave the step another spread than its own. Whether
  copying the spread is what Apply is used for.

## Affected Areas

- `apps/web/src/diagram/capture/applyView.ts`: `withSpreadOf`, `spreadAlike`;
  `withAppliedView` takes the spread.
- `apps/web/src/diagram/capture/stepViewCarry.ts`: the carried render with the
  source's spread; same view includes it.
- `apps/web/src/diagram/capture/linkedPose.ts`: `apply-view` in 3D passes the
  spread, and takes the view alone on a fold with no layer order.
- `apps/web/src/diagram/capture/useDiagramCopyView.ts`: the event's
  `spread_changed`.
- `apps/web/src/diagram/actions/diagramCopyViewActions.ts`: Apply's tooltip
  on a folded step.
- `apps/web/src/analytics/trackDiagram.ts`, `docs/analytics.md`: the property.
- `apps/web/public/locales/*/panels.json`: the tooltip, in all nine catalogs.
- `implementation-plans/diagram-copy-step-view.md`: what the target keeps.
- Tests beside each: `applyView.test.ts`, `stepViewCarry.test.ts`,
  `linkedPose.test.ts`, `foldStepPose.test.ts`,
  `diagramCopyViewActions.test.ts`, `trackDiagramViewCopied.test.ts`,
  `DiagramCopyViewFromRow.seam.test.tsx`.

No file-format change: an applied spread is an ordinary spread.

## Checklist

- [x] Plan
- [x] `withSpreadOf` and `spreadAlike`; `withAppliedView` and `carriedStepView`
      give the spread; same view includes it
- [x] A linked 3D Apply passes the spread, and takes the view alone on a fold
      with no layer order
- [x] Apply's tooltip; i18n extract, translations, stamp, check
- [x] `spread_changed` on `diagram view copied`; docs
- [x] Unit tests: the rule (3D, flat by each kind, off, a Perspective
      presentation left behind), same view, the linked 3D fallback, a Fold
      step's Apply, the seam over the real core
- [x] tsc, ESLint, Prettier, the nearby vitest suites
- [x] Browser: a linked flat step, a linked 3D step and a Fold step take the
      chosen step's view and spread in one Apply, one undo step; Undo puts
      both back
- [x] Draft PR
