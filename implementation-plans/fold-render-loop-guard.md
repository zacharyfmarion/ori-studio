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
real Fold session on the in-process engine bridge (`inProcessFoldRuntime`).
For each tool in the catalog, a recipe selects it and clicks sheet points
through the canvas's own `hitTest` and `pick`, as the crease-pattern pane
does. Once the engine has answered, the canvas re-renders with nothing
changed: it must not throw, and the folded pane's `view`, `flatScene`,
`faceFills` and `style` must be the same objects. A tool with no recipe
fails the test, so a new tool needs one.

## Affected Areas

- `apps/web/src/hooks/useRenderLoopGuard.ts` (new), with tests
- Render-phase setters in `apps/web/src/fold/**` (about 15 sites)
- `apps/web/src/components/fold/canvas/FoldCanvas.tools.wasm.test.tsx` (new)

## Checklist

- [ ] Guard hook, its error, and tests (throws named; settles; survives redaction)
- [ ] Wrap every render-phase setter in the Fold tree
- [ ] Every-tool canvas test over real states
- [ ] Prove the test and the guard both name the Collapse loop with #734's fix removed
- [ ] Lint, typecheck, nearby tests
- [ ] Draft PR stacked on #734
