# Fold render-loop guard and every-tool canvas test

## Goal

Two crashes of the Fold canvas (Sentry ORI-STUDIO-1X, 1Y; fixed in #734)
were React's "Too many re-renders" (#301): a hook that keeps the last value
by setting state while rendering (`if (value !== kept) setKept(value)`) was
handed a value rebuilt on every render, so it never settled. Nothing tested
the canvas with a real state and a tool in hand, and the error React throws
names neither the hook nor the value.

Close both halves of that gap:

- A loop names the place that set state, in tests and in crash reports.
- Every Fold tool is mounted on the real canvas over real engine states, and
  a render that changes nothing hands the folded pane the same inputs.

## Approach

**Guard.** `useRenderLoopGuard(label)` in `src/hooks/` returns `guard(value)`,
wrapped around each render-phase set: `setKept(guard(value))`. It counts the
sets made with no commit and no task between them. Past a limit well under
React's 25 re-renders, it throws a `RenderLoopError` naming the label. A
commit (layout effect) and a microtask both end the count, so a value that
settles in a set or two never comes near it. Labels are plain words, so they
survive the crash report's redaction (`lib/redact.ts`).

**Call sites.** Every state setter called directly in a Fold hook's body,
found by an AST pass over `src/fold` and `src/components/fold`, wraps its
value. The generic keepers (`useLastPresent`, `useKept`, `usePicture`) take
a label from their caller, so a loop names the value, not the helper.

**Test.** `FoldCanvas.tools.wasm.test.tsx` mounts the real canvas over the
real Fold session, its engine the Fold worker's own module run in process
(its `expose` caught) and the pick index's worker body run in process. For
each tool in the catalog, a recipe opens the smallest state the tool works
on (an example project's steps, or folds from the blank sheet), takes the
tool up, and clicks through the panes' own `hitTest` and `onPick`. Once the
step it previews has landed, the canvas re-renders with nothing changed: it
must not throw or report, the folded pane's `view` must hold the same field
values, and its `flatScene`, `faceFills` and `style` must be the same
objects. The recipes are a `Record<FoldToolId, Recipe>`, so a tool added
without one does not compile.

**Found on the way.** The test found a second live loop: Pleat on a flat
state. `pleatMaterialPoint` made a new point on every render, which rebuilt
the seed, the pleat's drawing and the folded pane's flat scene, and
`useFoldPlacedPane` looped the moment the preview landed. Fixed in
`useFoldLineSection` by reading the point once per pick.

## Affected Areas

- `apps/web/src/hooks/useRenderLoopGuard.ts` (new), with tests
- Render-phase setters in `apps/web/src/fold/**` (about 15 sites)
- `apps/web/src/components/fold/canvas/FoldCanvas.tools.wasm.test.tsx` (new)
- `apps/web/src/fold/canvas/useFoldLineSection.ts` (the Pleat loop)

## Checklist

- [x] Guard hook, its error, and tests (throws named; settles; survives redaction)
- [x] Wrap every render-phase setter in the Fold tree
- [x] Every-tool canvas test over real states
- [x] Fix the Pleat loop the test found
- [x] Prove the test and the guard both name the Collapse and Pleat loops with their fixes removed
- [x] Lint, typecheck, nearby tests
- [x] Draft PR stacked on #734
