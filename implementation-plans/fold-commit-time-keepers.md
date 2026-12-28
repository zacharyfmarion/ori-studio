# Fold canvas: keep last values at commit

## Goal

Make the Fold canvas's render loop impossible where it happened, not just
named. Both production crashes (React #301, fixed in #734 and #736) were
hooks that keep their last value by setting state while rendering
(`if (value !== kept) setKept(value)`), which never settles when handed a
value rebuilt on every render. `useRenderLoopGuard` (#736) turns that into a
named error; this removes the set.

A kept value never needs to trigger a render: it is read only as a fallback,
or to hold an old object's identity, while the component is already
rendering. So it can live in a ref written at commit, and a value rebuilt on
every render then costs that render's work and nothing more.

## Approach

**Helper.** `useKeptAtCommit(keep)` in `src/hooks/`: `keep(last)` is handed
what the last committed render kept (null before one has) and returns what
this render keeps, which is also what the hook returns. `last` itself holds
it by identity; a new value replaces it; null lets it go. The value is
written in a layout effect, so a render React throws away (StrictMode's
second call, a render retried after it threw) is never what the next render
is handed. It is the only place that reads the ref while rendering, with the
one `react-hooks/refs` exception and the reasons in its doc comment.

**Sites.** Each keeper's rule moves into its `keep` unchanged: when it keeps,
when it replaces, when it clears to null, and which object it returns. Its
state, its render-phase set and its `useRenderLoopGuard` go.

What changes is when a kept value advances: at each commit, rather than at
each render pass. The two differ only inside one render whose passes hand a
keeper different inputs, which takes another render-phase set in the same
component to change them. The old keepers could then keep a value from a
pass React threw away; these keep only what was committed. The sets left in
the canvas are the out-of-scope ones below; each was traced against the
keepers downstream of it (see the PR).

**Out of scope, left guarded:** the string- and boolean-keyed sets
(`useFoldRepeatTool`, `useFoldOrderInspection`, `useFoldOrderResolution`,
`useFoldCardPictures`, `useFoldPlacedPane`'s `held`) and the camera state
machines (`useFoldCameraFrame`, `foldCameraSequence`).

## Affected Areas

- `apps/web/src/hooks/useKeptAtCommit.ts` (new), with tests
- `apps/web/src/fold/canvas/placed/useFoldPlacedPane.ts`: `useLastPresent`
  (the placed scene, the kernel, the last flat scene)
- `apps/web/src/fold/canvas/useFoldStateView.ts`: `usePicture`, the landed
  return, `useKept`
- `apps/web/src/fold/canvas/placed/useFoldPosedPreview.ts`
- `apps/web/src/fold/canvas/placed/useFoldPlacedSpread.ts`
- `apps/web/src/fold/canvas/placed/useFoldPlacedArrow.ts`
- `apps/web/src/fold/sequence/useFoldSequenceView.ts`:
  `useAnsweredPendingStep`

## Checklist

- [x] Helper and tests: a value new on every render settles in one render;
      falls back to the last commit; never to a render thrown away
- [x] Convert the eight keepers, each rule unchanged
- [x] Fold, Fold component and hooks tests (the every-tool test's 21 cases)
- [x] With the Collapse and Pleat fixes reverted: no loop, nothing thrown or
      reported; only the `flatScene` identity checks fail
- [x] Typecheck, lint on the changed files
- [ ] Browser check on the branch (the lead session)
- [x] Draft PR (#743), against main: #736 merged before it opened
