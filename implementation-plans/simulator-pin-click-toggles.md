# Pin Clicks Toggle, and a List of Pins

## Goal

In the Pin tool (Simulate, and a Diagram step's Pose), a plain click pins the
face under the cursor or unpins it, so building a set of pins needs no Shift.
Asked for on 2026-12-07, after feedback that pinning several faces meant
Shift-clicking.

Asked for in the same breath: the tool window lists the pins, one row per
face. Hovering a row lights that face up on the model, and an × at the row's
right unpins it.

## Approach

### Clicks toggle

The mouse takes the rules a finger already had (decision 2 of
`simulator-tool-rail-and-pins.md`):

| Gesture | Before | Now |
| --- | --- | --- |
| Click a face | pins that face alone | pins it, or unpins it if it was pinned |
| Click empty space | clears the pins | nothing |
| Drag a box | pins only what it reaches | adds what it reaches |
| Shift+click, Shift+drag | toggle, add | the same as without Shift |

- **A box adds rather than replaces.** Once clicks build a set, a box that
  replaced it would throw those clicks away. Clear (the tool window, the
  context menu, its shortcut) is how a set is emptied; no gesture empties it.
- **Nothing replaces any more**, so `replace` leaves `PinMode`, and Shift leaves
  the pointer samples and gestures, which nothing else reads. Shift with the
  Meta key or the middle button still rolls, which the press routing reads
  from the press, not from the samples.
- **The tool window says so:** "Drag a box to pin the faces inside it." and
  "Click a face to pin or unpin it." ("Tap" on touch), then how to turn the
  model. The box line is now the same on both, so the touch-only key folds
  into `pin.box`.
- **Analytics:** `simulator pins edited` keeps its `mode` property. It now reads
  `add` for a box and `toggle` for a click or tap, so `replace` stops appearing
  from this release, and an `empty` pick never changes the set.

### The pin list

- **Where:** the pins section of the tool window, above Clear, wherever Clear
  shows: the Pin tool's window, and the pins window under Orbit and Pull. One
  row per pinned face, in face order: "Face 12" (the crease-pattern face's
  index, counted from 1, so a row keeps its name while others come and go),
  and an × that unpins it. The list scrolls past a handful of rows, so Clear
  stays in reach after a box through all layers.
- **Hover lights the face up.** Pointing at a row, or focusing its ×, draws
  that face in the pin tint at a much stronger mix (`EMPHASIS_MIX`), **over
  every layer**: a box through all layers pins faces no one can see, and a
  row for one of those must still show where it is. Interactive frames only,
  as the pin tint is; an export never draws it.
- **GPU:** `MeshRenderer` gets a second triangle subset beside the highlight,
  `setEmphasisTriangles`, drawn after it with the depth test passing always and
  no depth write, so the creases still draw over it as they do over the paper.
  The highlight's subset code is shared by both. The worker's session takes
  `setEmphasizedFaces(faces, token)` and redraws, as `setPinnedFaces` does; the
  runtime sends it through the same queue as the pins, so the two stay in order.
- **Canvas-2D:** `SimulatorHighlights.emphasized`, filled over the finished
  frame at the same mix.
- **Hook:** the emphasized face is the hook's state, never stored. It holds
  only while that face is pinned, so a row removed under the pointer, or a
  face unpinned some other way, drops it. `removePin(face)` is a verb beside
  `clearPins`.
- **Analytics:** a new `simulator pin removed` event (`surface`,
  `pinned_count_bucket` after), so the list's × is told apart from a Clear and
  from a click on the model. Hover sends nothing.

## Affected Areas

- `apps/web/src/simulator/tools/`: `intents.ts`, `pinSet.ts`, `types.ts`,
  `engines/boxGesture.ts`, `actions.ts`, and their tests
- `apps/web/src/simulator/SimulatorViewport.tsx`: pointer samples lose Shift
- `apps/web/src/simulator/useSimulatorTools.test.tsx`,
  `useSimulatorToolBinding.test.tsx`, `SimulatorViewport.toolInput.test.tsx`
- `packages/origami-simulator/src/webgl/meshRenderer.ts`, `webglSolver.ts`:
  the emphasis pass
- `apps/web/src/simulator/simulatorSession.ts`, `useSimulatorRuntime.ts`:
  `setEmphasizedFaces`
- `apps/web/src/simulator/canvas2dFrame.ts`: the canvas-2D emphasis
- `apps/web/src/simulator/useSimulatorTools.ts`, `tools/actions.ts`,
  `SimulatorToolWindow.tsx` (+ its module): the rows
- `apps/web/src/analytics/`: `simulator pin removed`
- `apps/web/public/locales/*/panels.json`: the instructions and the rows
- `docs/analytics.md`, `implementation-plans/simulator-tool-rail-and-pins.md`,
  `implementation-plans/diagram-pose-simulator-tools.md`

## Checklist

- [x] A click toggles and a box adds, in `pinIntentFor`
- [x] Drop `replace` and the Shift plumbing
- [x] The emphasis pass in the renderer, the session and the runtime
- [x] The canvas-2D emphasis
- [x] Rows, hover and × in the tool window; `removePin`
- [x] `simulator pin removed`
- [x] Instructions, row strings and their translations
- [x] Tests
- [x] Docs: the analytics rows, the two pin plans
- [x] Verify in the browser
- [x] Draft PR ([#766](https://github.com/zacharyfmarion/ori-studio/pull/766))
