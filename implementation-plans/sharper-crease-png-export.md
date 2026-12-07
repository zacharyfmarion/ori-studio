# Sharper crease pattern PNG export

## Goal

A crease pattern's PNG export is soft on dense patterns, and its lines cannot
go thinner than line width 1 (feedback, 2026-12-04). Make the PNG sharp when
zoomed in, and let the export's line width go below 1.

The thinner line width was tried as a renormalized scale first (1 drawn at
half today's pen) and rejected: today's weight looked better on every pattern.
So the scale stays as it is, and the field gains values under it.

## Approach

**Resolution.** `renderCreasePatternPng` rasterised the page at 1 px per page
unit, so a plain pattern came out at 1024 px however many creases it held. The
image-modal plan (`export-image-modal-improvements.md`) kept it at 1× "to avoid
surprising file sizes" and named a resolution control as the follow-up. The PNG
now rasterises at 4× the page (4096 px for a plain pattern), with no new
control. A page too large for the platform's canvas at 4× (a captioned page on
an iPhone or iPad, whose canvas holds 4096² px) drops to the largest whole scale
that fits, through the same `pngFitsCanvas` check and platform split the diagram
export uses (`pngCanvasLimitForPlatform`, shared now). Measured on a 9,396-edge
pattern: about 200 ms to rasterise and 1.2 MB, against 307 KB at 1×.

The SVG export is unchanged: it is resolution-free already.

**Line width.** The dialog's line width and point size become `NumberRow`
steppers, the control the View panel uses for the same two settings. Line
width steps by quarters below 1 and by whole numbers from 1 (0.25, 0.5, 0.75,
1, 2 … 8), so 1 − goes to 0.75, then 0.5, then 0.25, and 1 + still goes to 2.
`NumberField` gains a `steps` ladder for a field whose steps are not even; a
typed value is held to quarters between 0.25 and 8. The field makes room for
the ladder's longest value in digits, so its buttons stay put from 1 to 0.75,
and Point size takes the same four digits so the two steppers line up. The pen formula is
unchanged, so 1 still draws what it drew. The View panel keeps whole numbers
from 1; the dialog still opens at its value.

**Analytics.** `crease pattern exported` gains `line_width` (`<1`, `1`, `>1`),
so we can see whether widths under 1 are used.

## Affected Areas

- `apps/web/src/lib/creaseExport.ts`: PNG scale, export line width ladder and clamp
- `apps/web/src/lib/paper/pngCanvasLimits.ts`: `pngCanvasLimitForPlatform`
- `apps/web/src/diagram/export/useDiagramExport.ts`: uses the shared helper
- `apps/web/src/components/ui/NumberField.tsx`, `ui/fieldRows/NumberRow.tsx`: `steps`
- `apps/web/src/components/CreaseExportDialog.tsx` (+ module): steppers in rows
- `apps/web/src/styles/theme.css`, `styles/globalStylesheets.test.ts`: the
  slider row's rules go with their last user
- `apps/web/src/analytics/`, `docs/analytics.md`, `projectSlice.ts`: `line_width`

## Checklist

- [x] PNG rasterises at 4×, falling back to the largest whole scale the platform's canvas holds
- [x] `pngCanvasLimitForPlatform` shared with the diagram export
- [x] `NumberField` / `NumberRow` `steps` ladder, with tests
- [x] Export line width ladder and clamp, with tests (0.25 draws a 0.53-unit pen)
- [x] Dialog: line width and point size as `NumberRow`s; slider row rules removed
- [x] `line_width` on `crease pattern exported`, docs and tests
- [x] Relevant vitest, typecheck, lint
- [x] Browser: stepper sequence, 4096 px export, before/after crops, WebKit check
- [x] Draft PR
