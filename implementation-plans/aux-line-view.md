# Aux line view

## Goal

On a dense crease pattern the aux lines bury the mountain and valley creases.
Reported from Discord (2026-12-11), on a box-pleated grid: no way to change the
aux lines' colour or width, and the teal grid makes the red and blue creases
hard to follow.

Three changes to Edit's canvas:

1. **Aux lines paint under the creases.** Today every line is painted in
   document order, so an aux line drawn after a crease covers it at every
   crossing (measured on the reported screenshot: teal on top at all nine
   crossings sampled). Oriedita paints in four layers, back to front
   (`CreasePattern_Worker_Impl.drawWithCamera`): every `CYAN_3` aux line, then
   every crease that is not mountain or edge, then mountains, then the edge.
   Ported as it is.
2. **Aux line width**, a row under Line width in the View pane. Quarter steps,
   0.25 to 8, as the export dialog's Line width steps. Until someone sets it,
   it follows Line width at three quarters, so aux lines start a little
   thinner than the creases and stay so at any Line width.
3. **Aux lines toggle** in the View pane: hides the aux lines on Edit's
   canvas. Oriedita's View menu has the same switch (`displayAuxLines`); like
   upstream it only stops the drawing, so a hidden aux line can still be
   snapped to and selected, and a selected one still shows the selection.

## Approach

**Global, not per project.** Both new settings are app preferences in the
settings store (local storage), as Oriedita keeps `auxLineWidth` and
`displayAuxLines` in its application model rather than in the file. They are
how this person likes to see crease patterns, not part of a design. (Line
width, Line style and Point size are still saved in the project; moving them is
a separate question.)

**Layers.** `cpLineDrawLayer(color)` in `lib/oristudioCpLineStyle.ts` states
Oriedita's order. Edit's appearance resolver (`createCpLineAppearanceResolver`)
gives every appearance its layer, and the aux appearance its width multiplier
and visibility. Both scene builders (`cpSnapshotToScene`,
`cpGeometryStrokesToScene`) paint in the order `cpLayeredDrawOrder` returns:
layer by layer, document order within a layer. An appearance without a layer
(the References view's own resolver) keeps document order, so References is
unchanged. Selection keeps the layer of the line's colour, as Oriedita's
selection underlay sits beneath every line.

**Width.** The canvas draws every crease at Line width; an aux line's stroke
carries `widthMul = auxWidth / lineWidth`. Fold's crease-pattern pane and the
Layer order dialog draw "as Edit's canvas draws", so they take the same
multiplier. Visibility is a switch on Edit's canvas only, like Grid and
Foldability issues.

**Hidden aux lines take their dots along.** Oriedita draws a vertex's mark as
part of each line that ends there, so hidden aux lines take along the dots only
they make (`cpHiddenAuxVertexIdx`); a dot a crease also ends at stays, as
does a pinned one, so Pin Vertex can take the pin back. That one set is what
the point buffer leaves out and what Move Vertex and Pin Vertex cannot grab.
Snapping and selection still reach hidden aux lines, as in Oriedita.

**The eraser is Oriedita's, highlight included.** The switch only changes what
is drawn: the eraser takes hidden aux lines like any other line. (QA round 1
had it leave them alone; round 2 found that worse, since an area you cleared
was not clear once aux lines showed again.) What Oriedita does instead is show
what an erase will take: `MouseHandlerLineSegmentDelete` lights up the line a
click takes as you hover, and every line a box takes as you drag it, hidden
ones included. Edit had that on its SVG surface (`eraseHoverLineId`) and lost
it with the move to WebGL (8f5644ffa); it comes back through the line-pick
highlight, so a line about to go reads as picked, as Lengthen's do. The
Eraser's Filter went the same way for clicks and comes back with it: a click
takes the nearest line, and nothing if that line is not of the Filter's type,
which is Oriedita's per-type eraser (`lineColorMatchesCustomType`). A
right-click or right-drag still takes everything, as Oriedita's does from any
other tool.

What lights up is worked out by the same rules the release acts on, so the two
cannot disagree: until the pointer passes the click threshold the click target
(for a right-press, nothing when the release would open a menu instead), and
after it the box. The right button's release used to send a box a pixel wide
for any wobble under the threshold; it now takes the click target there, as
the menu rule and the Eraser's own click already split it. A circle an erase
would take draws as a selected circle does, which some themes (One Dark among
them) ring in the same colour as any other circle.

## Affected Areas

- `apps/web/src/lib/oristudioCpLineStyle.ts` — the draw layer rule.
- `apps/web/src/lib/creasePatternViewport.ts` — quarter-step width clamp
  (shared with the export dialog), aux width default.
- `apps/web/src/cp-workspace/adapters/` — draw order helper, appearance
  resolver, both scene builders, `cpPatternStrokes`.
- `apps/web/src/cp-workspace/auxLines/useCpAuxLineView.ts` — store binding.
- `apps/web/src/cp-workspace/auxLines/hiddenAuxLines.ts` — which dots hide
  with the aux lines; `adapters/cpPointsToScene.ts`,
  `picking/lineHitIndex.ts` carry it out.
- `apps/web/src/cp-workspace/erase/eraseTargets.ts` — what a click or a box
  will erase, mirroring the kernel; the canvas lights it up and erases it.
- `apps/web/src/cp-workspace/tools/viewAlignedBox.ts` — the corners back from a
  drawn box, so the highlight's box is the one the commit sends.
- `apps/web/src/cp-workspace/CreasePatternWebglCanvas.tsx`,
  `apps/web/src/fold/canvas/useFoldCreasePatternStrokes.ts`,
  `apps/web/src/layer-order/panes/useLayerOrderPanes.ts` — callers.
- `apps/web/src/store/settingsStore.ts`, `apps/web/src/lib/storage.ts` — the
  two preferences.
- `apps/web/src/components/panels/CpViewControlsPanel.tsx` — the two rows.
- `apps/web/src/analytics/events.ts`, `docs/analytics.md` — preference events.
- Locales — two new strings.

## Checklist

- [x] Draw layer rule + draw order helper, with tests
- [x] Both scene builders paint by layer; parity gate covers it
- [x] Aux width multiplier and visibility through the appearance resolver
- [x] Settings: aux line width (follows Line width × ¾ until set) and aux lines visible
- [x] View pane rows; export dialog shares the quarter clamp
- [x] Fold pane and Layer order dialog take the aux width
- [x] Analytics events + docs
- [x] i18n extract, translate, stamp, check
- [x] Lint, typecheck, tests
- [x] Browser check on a dense aux grid
- [x] Hidden aux lines take their vertex dots along (QA round 1)
- [x] Tests for the dots, browser before/after
- [x] QA round 2: the eraser takes hidden aux lines again, as Oriedita's does
- [x] The Eraser's Filter applies to clicks again
- [x] A right-click that wobbles under the click threshold takes what is under it
- [x] The eraser lights up what it will take: hover, Eraser box, right-drag
- [x] Tests for the Filter, the wobble and the highlight
- [x] Browser before/after
