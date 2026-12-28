# Fold Collapse: whole lines, letters on the face clicked, Edit's inks

> **Change 1 was taken back (2026-12-10).** Asked to break every line into
> segments again, since new creases change how lines work, a click sets the
> piece under it once more, and Option goes back to meaning "put it anywhere".
> Changes 2 and 3 stay. What replaced it is
> `implementation-plans/fold-collapse-new-creases.md`.

## Goal

Three fixes to Fold's Collapse tool (`implementation-plans/fold-collapse-existing-creases.md`):

1. **A click sets a line, not a segment.** Today a click sets one edge of the
   face graph, so a line that crosses two flat precreases takes three clicks,
   and a Collapse with only one of them set cannot fold (Maekawa fails at the
   crossing). A click should set the whole straight line through crossings
   with flat creases.
2. **Valley and Mountain are read on the face clicked.** Today the letter in
   hand is stored in the sheet's frame (the crease pattern, front up) whichever
   pane is clicked, so Valley clicked on paper that shows its back sets a
   mountain there. Confirmed on a book fold: the top layer shows its back
   (`frontUp: false`), Valley stored `to: 'valley'` on the sheet, and the
   folded pane drew it as a mountain.
3. **Creases set are drawn on the model as Edit draws them.** Today the folded
   pane draws them in the paper style's diagram pens (0.825 pt, dashed), which
   read as a hairline at a working zoom. Draw them as the crease-pattern pane
   already does: Edit's mountain red, valley blue and auxiliary cyan, solid,
   at the crease-pattern pane's instruction width.

## Approach

**Lines (`creaseCollapsePieces.ts`).** Pieces stay the unit a pick names and a
step stores (the engine merges contiguous stretches with one letter). The index
also groups pieces into lines: two pieces join at a shared end when they run on
along one line, are the same thing now (folded with one letter, or open), and
nothing else meeting there is folded and the end is not on the paper's edge —
only flat creases cross there, so a fold through it must carry on. Where a fold
meets the line, it stops: across a fold the letter may change (both layers
folded together read opposite on the sheet), or the line may end.

A click sets the line under the pointer (`clickLine`): every piece to the
letter in hand, or, when every piece is already set to it, lets them all go.
Alt-click (Fold's existing "exactly here, not snapped" modifier, and its touch
latch) sets one piece, for a line that changes letter partway. The hover lights
the whole line a click would set. The window counts creases set as runs along a
line, so one click on a line reads "1 crease set".

**Letters (`useFoldCreaseCollapseTool.ts`).** The hit carries whether the paper
under the pointer shows its front: the image's face on the folded pane, always
the front on the crease pattern. The letter in hand is turned into the sheet's
frame there before it is stored (`collapseLetterOnSheet`). The marks already
draw a piece by its letter as the viewer sees it, so what is clicked is what is
drawn. Once the preview lands, a crease set that became a folded edge is drawn
as the paper on top there sees it, as before: a valley set from the front
reads as a mountain on the back-up layer over it.

**Inks (`useFoldCreaseCollapseMarks.ts`).** The folded pane's creases set move
from the paper scene (`pending.folded`) to the overlay's stroke channel, in
Edit's line colours read off the theme (`resolveCpLineColor`, the call the
crease-pattern pane makes), at the crease-pattern pane's instruction width over
the folded pane's stroke width, so a line set reads the same on both panes. A
piece behind paper is drawn faint. The crease-pattern pane is unchanged. Scope:
Collapse only; the other tools' previews keep the diagram pens.

## Affected Areas

- `apps/web/src/fold/creaseCollapse/creaseCollapsePieces.ts` — lines in the index
- `apps/web/src/fold/creaseCollapse/creaseCollapsePicks.ts` — `clickLine`, letter on the sheet, count
- `apps/web/src/fold/creaseCollapse/useFoldCreaseCollapseTool.ts` — hit/pick with line, side, Alt
- `apps/web/src/fold/creaseCollapse/useFoldCreaseCollapseMarks.ts` — overlay strokes in Edit's inks
- `apps/web/src/fold/creaseCollapse/creaseCollapseToolWindow.ts` — Alt note
- `apps/web/src/fold/canvas/foldPicking.ts`, `foldPaneOverlays.ts` — the hit's lit stretches
- `apps/web/src/fold/canvas/useFoldCanvasVerbs.ts` — pass Alt to Collapse
- `apps/web/src/fold/canvas/useFoldCanvasInks.ts` — Edit's crease inks
- `apps/web/src/fold/canvas/useFoldCreasePatternStrokes.ts` — folded instruction width
- Tests beside each; locales for the new note

## Checklist

- [x] Lines in the piece index, with unit tests (aux crossings join, folds and the edge stop)
- [x] `clickLine` and the letter on the sheet, with unit tests
- [x] Tool hook: hit carries piece, side and lit stretches; pick uses Alt
- [x] Overlay draws the lit stretches as the hover
- [x] Marks: overlay strokes in Edit's inks, hidden faint
- [x] Window: count by lines, Alt note, i18n
- [x] Engine-backed test: a line through precreases folds in one click; a valley on a turned-over layer folds with the layer under it
- [x] Lint, typecheck, relevant vitest
- [x] Browser: before/after on a book fold (line, letter, inks), real clicks
- [x] Draft PR
