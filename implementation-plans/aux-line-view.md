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

**Hidden means gone from the eraser too.** Oriedita draws a vertex's mark as
part of each line that ends there, so hidden aux lines take along the dots only
they make (`cpHiddenAuxVertexIdx`); a dot a crease also ends at stays, as
does a pinned one, so Pin Vertex can take the pin back. That one set is what
the point buffer leaves out and what Move Vertex and Pin Vertex cannot grab. The eraser leaves hidden aux lines alone, which Oriedita does not: a click is
resolved against the lines Edit draws (`cpErasableLine`), so a click beside a
hidden aux line takes the crease next to it, and a box sends the kernel
`skip_auxiliary`, since the kernel finds what a box holds. Snapping and
selection still reach hidden aux lines, as in Oriedita.

## Affected Areas

- `apps/web/src/lib/oristudioCpLineStyle.ts` — the draw layer rule.
- `apps/web/src/lib/creasePatternViewport.ts` — quarter-step width clamp
  (shared with the export dialog), aux width default.
- `apps/web/src/cp-workspace/adapters/` — draw order helper, appearance
  resolver, both scene builders, `cpPatternStrokes`.
- `apps/web/src/cp-workspace/auxLines/useCpAuxLineView.ts` — store binding.
- `apps/web/src/cp-workspace/auxLines/hiddenAuxLines.ts` — the dots and erase
  rules for hidden aux lines; `adapters/cpPointsToScene.ts`,
  `picking/lineHitIndex.ts` carry them out.
- `crates/oristudio-cp/src/lib.rs` — the eraser's `skip_auxiliary` flag.
- `apps/web/src/components/panels/CreasePatternPanel.tsx` — both erase boxes
  send it.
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
- [x] The eraser leaves hidden aux lines alone: clicks in the canvas, boxes in
      the kernel (QA round 1)
- [x] Tests for both, browser before/after
