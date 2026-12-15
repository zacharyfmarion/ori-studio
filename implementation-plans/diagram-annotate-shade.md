# Shade: a translucent fill for areas in Annotate

## Goal

A diagrammer can shade an area of a step's picture — the part of the model a
sink pushes in, a flap to be squashed, a region to look at — as published
diagrams do with a grey tone, without leaving Annotate. Asked for in the
feedback channel ("add the option to add a grey fill to areas that need to be
sunk … bonus points if the fill color can be set manually").

The shade's colour reads well on the paper behind it with nothing chosen
(**Auto**), and the author can pick their own colour instead, for one shade or
for every new one.

## Approach

### The mark

- A new annotation kind, `shade`: a polygon of 3–64 corners, in picture units,
  stored as `points` (`[x, y][]`). `from` is the first corner and `to` is
  `from`, as for the other marks without a second point, so every generic
  path (bounds, reach, clipboard, selection) keeps working.
- An optional `color` (`#rrggbb`): absent is Auto.
- File format: `points` and `color` are the kind's fields. A list with fewer
  than three corners, a corner that is not a point, or `from` that is not the
  first corner is damage (the mark is dropped); more corners than the cap is a
  newer build's (kept verbatim), as for a path's nodes.
- Painted first, under every other mark (its own `shades` list in
  `AnnotationDrawing`), so the outlines, arrows and words drawn over it stay
  crisp. No outline of its own: a shade is a tone, not a shape.
- Painted with `fill` and `fill-opacity` only — no blend mode — so the
  canvas, cards, pages, print, the PDF pipeline (usvg → krilla) and the step
  files all draw it the same.

### Its colour

- **Auto** is a translucent black (or, on dark paper, white) chosen from the
  diagram style's two paper colours: the lightest overlay, from a short list
  of strengths, that leaves each face clearly darker than it was *and* not
  mistaken for the other face. One rule from the style alone, so every
  surface draws a shade alike. Lavender paper takes about 25% black (as in the
  feedback's example); the Diagram preset's white and grey take a stronger
  grey, so a shaded white does not read as the grey side. When no overlay
  serves both faces (white on black), the front's is used.
- **Custom** is a colour the author picks; it is painted as a highlighter
  is: exactly that colour on white paper, and darkened by the paper's own
  colour elsewhere (the colour as the most transparent black-to-colour tint
  that gives it on white). Lines under the shade stay as dark as they were.
- New shades take the tool window's **Shade Color**, remembered across
  sessions as Star Fill is. One shade's colour is changed in the Layers
  inspector's Color row.
- Both are a **colour well** (`DiagramColorWell`, after QA on 2026-12-15: a
  colour picked from a list's Custom… could not be changed, only chosen
  again): the swatch and Auto or the hex, opening the engine's picker on the
  colour shown, every move live and one pick one undo step. A ↺ beside it,
  while a colour is picked, goes back to Auto: before the well in a Layers row
  (its room held), after it in the tool window. The well is as wide whatever
  it shows, so nothing moves as the colour or the reset changes.
- Auto's swatch is the tone it lays on each side of the paper, split corner to
  corner, since one overlay reads differently on the two sides; the picker
  starts at the front's.
- A shade's edge that a line is drawn along (an annotation line or a Solid
  line) goes out to that line's far side, not its middle (QA, 2026-12-15): a
  dashed line's gaps showed paper. Corners turned out are joined flat, from one
  line's square end to the other's; corners turned in meet where the pushed
  edges cross. An edge with no line along it stays on its corners
  (`shadeOutline.ts`).

### The tool

- **Shade** in the rail's Shapes group, after Rectangle; key **G** (for grey;
  free in the Diagram's scope).
- Click each corner; each snaps as every Annotate point does (picture
  vertices, line ends, crossings with drawn lines — so a sink line's ends and
  where it meets an edge are there to hit); ⌘/Ctrl puts one down freely.
- The shade under the pointer is previewed as it would be, in its colour;
  the corners picked so far are shown as picks are.
- Click the first corner (or double-click the last) to finish. Escape takes
  the last corner back, as the pick tools' Escape does. The tool window says
  what the next click does.
- Select presses inside a shade to select it (it is hit after every other
  mark, being under them), drags its body to move it, and drags a corner to
  move that corner (snapping as it goes). Copy, paste, delete, flip and a
  picture's move carry every corner.

### Instrumentation

- `diagram annotation added` with `mark: shade` and the snap outcome, and a
  `color` of `auto` or `custom`.
- `diagram annotation recolored` for a shade's Color row, `auto` or `custom`.

## Affected Areas

- `apps/web/src/diagram/document/diagramDocument.ts`, `diagramFile.ts`: the
  kind, its fields, reading and writing.
- `apps/web/src/diagram/annotate/`: `annotationModel.ts` (shape, clean, move,
  carry, flip, bounds), `annotationPrimitives.tsx` (compile + scene markup),
  `shadeColor.ts` (new: Auto and Custom paint), `annotationHit.ts`,
  `pictureSnap.ts`, `annotateTools.ts`, `annotateToolParameters.ts`,
  `shadePicks.ts` (new: the corners a press lays), `usePickTool.ts` /
  `pickProgress.ts`, `useAnnotateCanvas.ts`, `annotateSnap.ts`,
  `transformGrips.ts`, `applyAnnotationEdit.ts`, `annotationEventKind.ts`.
- `apps/web/src/diagram/zoom/`: `stepView.ts`, `zoomFrames.ts` (a shade's
  extent is its corners).
- `apps/web/src/components/diagram/`: `DiagramAnnotationLayer.tsx`,
  `DiagramAnnotateCanvas.tsx`, `DiagramAnnotateToolGlyph.tsx`,
  `DiagramAnnotateToolParameters.tsx`, `DiagramShadeColorControl.tsx` (new),
  `DiagramColorWell.tsx` (new), `DiagramLayers.tsx`; `DiagramColorSelect.tsx`
  shares the pick numbering (`diagram/annotate/colorPicks.ts`).
- `apps/web/src/keyboard/shortcuts.ts`, `apps/web/src/i18n/shortcutLabels.ts`,
  `apps/web/src/diagram/actions/diagramShortcuts.ts`,
  `apps/web/src/store/settingsStore.ts`, `apps/web/src/lib/storage.ts`.
- `apps/web/src/analytics/` and `docs/analytics.md`.
- Locale catalogs (`panels`, `tools`) for all eight languages.

## Checklist

- [x] `shade` kind, `points`, file read/write with damage and newer-build rules
- [x] Model: clean, move, move a corner, carry, flip, bounds, degenerate
- [x] Auto and Custom paint (`shadeColor.ts`) with unit tests
- [x] Compile and paint under every mark on the canvas and in the scene markup
- [x] Hit testing (inside, under other marks) and corner grips
- [x] Tool: corners with snapping, preview, finish, Escape, tool window text
- [x] Rail entry, glyph, key G, Layers rows and glyph
- [x] Shade Color in the tool window (remembered) and the Layers Color row
- [x] Analytics events and `docs/analytics.md`
- [x] i18n extract, eight locales, stamp, check
- [x] Lint, typecheck, web tests
- [x] QA: the edge out to a drawn line's far side (`shadeOutline.ts`)
- [x] QA: Shade Color as a colour well with a reset, in Layers and the tool window
- [ ] `npm run diagram-corpus` (no change to existing pictures expected)
- [x] Browser check: draw, edit, recolour; light and dark theme
- [x] A shade through the real PDF writer (`diagramPdf.wasm.test.ts`)
