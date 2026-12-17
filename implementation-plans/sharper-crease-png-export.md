# Sharper crease pattern PNG export

## Goal

A crease pattern's PNG export is soft on dense patterns, and its lines cannot
go thinner than line width 1 (feedback, 2026-12-04). Let the PNG be saved
large enough to stay sharp when zoomed in, and let the export's line width go
below 1.

The thinner line width was tried as a renormalized scale first (1 drawn at
half today's pen) and rejected: today's weight looked better on every pattern.
So the scale stays as it is, and the field gains values under it.

A first cut saved every PNG at 4× (4096 px). That was judged too much for a
default, and the menu shipped with today's size, 1×, as its default. A
follow-up moved the default to 2× (2048 px), with 1× still in the menu.

## Approach

**Resolution.** `renderCreasePatternPng` rasterises the page at 1 px per page
unit, so a plain pattern comes out at 1024 px however many creases it holds.
The image-modal plan (`export-image-modal-improvements.md`) kept it at 1× "to
avoid surprising file sizes" and named a resolution control as the follow-up.
That control is a Resolution menu in the PNG dialog's Appearance section,
offering 1× to 4×, each labelled only with the pixel size of the whole image it
makes, as the page stands (`1024 × 1024 px` … `4096 × 4096 px`; a scale prefix
was dropped as unhelpful): the labels follow a caption or a folded figure as
they grow the page. 2× is the default, 2048 px for a plain pattern (it
shipped at 1×, the file the export always made, and moved to 2× in a
follow-up); 1× stays in the menu. The menu offers only the sizes the platform's canvas holds,
through the same `pngFitsCanvas` check and platform split the diagram export
uses (`pngCanvasLimitForPlatform`, shared now): on an iPhone or iPad, whose
canvas holds 4096² px, a captioned page goes to 3×. A size picked before the
page grew past it saves at the largest offered size under it, which is the one
the menu then shows. Measured on a 9,396-edge pattern, 4× takes about 200 ms to
rasterise and 1.2 MB, against 307 KB at 1×.

The SVG export is unchanged: it is resolution-free already, and its dialog has
no Resolution row.

**Line width and point size.** The dialog's line width and point size become
`NumberRow` steppers, the control the View panel uses for the same two
settings, and both step by quarters everywhere: line width from 0.25 to 8,
point size from 0 to 10. A typed value is held to the nearest quarter. Both
fields make room for four digits, and `NumberField` now sizes that room in
digits rather than padding the draft (a point is narrower than a digit), so
0.75 takes the room 1 does and the buttons stay put as the value steps. The
pen formula is unchanged, so 1 still draws what it drew. The View panel keeps
its whole numbers; the dialog still opens at its line width.

**One kind of control.** With the steppers and Resolution as rows, the rest
of the dialog's older controls (Theme with no label, Line style and Fold angle
style over full-width fields, bold switch labels, Title/Subtitle/Description
over plain inputs) became the same rows, so the dialog reads as the View panel
does: `SegmentedRow` (labelled Theme), `SelectRow`, `ToggleRow` with its note
for a switch that cannot be used, and `TextAreaRow` for the text, committing as
it is typed so the preview still follows every keystroke. A fold that fails
says why in a danger `Notice` under its switch. Its sections are the panes'
`CollapsibleSection`, which gains an optional held `open` (the dialog opens
Folded figure as its switch turns on), in place of the dialog's own disclosure:
headers line up with the rows, and each section ends in one rule. The
`export-modal` input, textarea and section-toggle rules go with their last
user.

**Analytics.** `crease pattern exported` gains `line_width` (`<1`, `1`, `>1`),
so we can see whether widths under 1 are used, and for a PNG `png_scale` (`1x`
to `4x`), so we can see whether the larger sizes are.

## Affected Areas

- `apps/web/src/lib/creaseExport.ts`: `pngScale` option, PNG sizes, quarter clamps
- `apps/web/src/lib/paper/pngCanvasLimits.ts`: `pngCanvasLimitForPlatform`
- `apps/web/src/diagram/export/useDiagramExport.ts`: uses the shared helper
- `apps/web/src/components/ui/NumberField.tsx`: the sizer's room is in digits
- `apps/web/src/components/CreaseExportDialog.tsx` (+ module): every control a row, in `CollapsibleSection`s
- `apps/web/src/components/ui/CollapsibleSection.tsx`: optional held `open` / `onOpenChange`
- `apps/web/src/styles/theme.css`, `styles/globalStylesheets.test.ts`: the
  slider row's, input's, textarea's and section toggle's rules go with their
  last user
- `apps/web/src/analytics/`, `docs/analytics.md`, `projectSlice.ts`: `line_width`, `png_scale`
- `apps/web/public/locales/*/dialogs.json`: Resolution strings; Theme label

## Checklist

- [x] `pngScale` option, 1× by default; sizes 1×–4× the platform's canvas holds
- [x] Follow-up: 2× (2048 px) by default, tests and analytics docs
- [x] `pngCanvasLimitForPlatform` shared with the diagram export
- [x] Resolution menu in the PNG dialog, labelled with the page's pixel size
- [x] Line width and point size step by quarters, with tests
- [x] `NumberField` sizes its room in digits, with tests
- [x] Dialog: line width and point size as `NumberRow`s; slider row rules removed
- [x] `line_width` and `png_scale` on `crease pattern exported`, docs and tests
- [x] Translations for the Resolution strings
- [x] Every dialog control a row; sections are `CollapsibleSection`s; dead rules removed
- [x] Relevant vitest, typecheck, lint, i18n check
- [x] Browser: steppers, Resolution menu, 1024 px default and a larger export
- [x] Browser: the rows, a typed title in the preview, Dark, a folded figure export
- [x] Draft PR
