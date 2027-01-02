# Arabic text in a diagram

## Goal

A diagram's words can be written in Arabic, and print. Today none of the
Diagram's fonts has an Arabic letter: a title or an instruction in Arabic is
drawn as missing-glyph boxes, and the PDF cannot be written.

Asked for by the author of an origami book that is printed from its diagrams in
several languages, for readers of Arabic who are beginners.

In scope: the title, the title block's words, the instructions, and the labels
and callouts on a step, in Pages, the PDF, the SVG and the step files. Out of
scope, each a change of its own:

- **Steps that run from right to left**, and a page mirrored for it: the
  number, the picture and the order of the steps stay where they are.
- **An interface in Arabic.**
- **Arabic inside an uploaded drawing.** It is reported as missing, as today.
  The PDF writer does not read an upload's own `direction`, so it would print a
  line off its place and say nothing.

No page of a diagram without Arabic letters may change, by a byte.

## Approach

### The font

Noto Sans Arabic, Regular and Bold, from the commit of google/fonts the other
faces are pinned to. It is **beside** the frozen v1 set, not in it: v1's lock,
sources, charsets, manifest and files are untouched, and this face has a source
list (`arabic-sources.json`), a build (`build_arabic.py`) and a lock
(`arabic-lock.json`) of its own. Its two files are bundled as Noto Sans's are,
117 KB each, and fetched for the first Arabic text.

They are frozen from the start, as v1 is. An Arabic line is as wide as this
build of the font makes it, so another build could break the lines of a saved
diagram elsewhere. `check_fonts.py` checks the lock wherever it checks v1's: at
every build of the fonts, and in the bundle before a deploy.

Two things differ from every other face:

- **Its layout features stay**, those that join letters and place their marks,
  and no others. Without them Arabic is not readable. Kerning and optional
  ligatures go, as they do elsewhere, so a line is as wide in every renderer.
- **Its Latin stays.** The font draws Latin letters, digits and signs as Noto
  Sans does, at the same widths. So a text with Arabic letters is set whole in
  it, and a line is one run, which the renderer puts in order by itself:
  brackets, digits and "A" among Arabic words. What it lacks (½, →) falls back
  to Noto Sans, then the CJK faces.

### Widths

A letter's shape, and so its advance, depends on its neighbours. A sum of
advances cannot measure a line, so a run in this face is shaped by HarfBuzz
(`harfbuzz.wasm`, from the package the subsetter already comes from, 175 KB
gzipped, fetched with the font). Every renderer shapes the run the same way from
a subset with the same rules. A line is measured again as it stands once broken:
the letter before a cut "…" takes another shape than it had in its word.

### Direction

bidi-js (MIT, 6 KB gzipped) gives the Unicode algorithm's answers: whether a
paragraph reads from right to left, by its first letter, and the order of the
runs on a line that has more than one face, such as a bold step number before
its caption.

A run that goes from right to left is written between U+202B and U+202C. They
draw nothing and tell every renderer which way the run goes. The `direction`
attribute would not do: usvg, under the PDF writer, does not read it, and always
starts from left to right. Each run of such a line is a `<text>` of its own, so
that no renderer puts two lines or two runs in order as if they were one.

### Where a line stands

A line that reads from right to left starts at the right of its room: a caption
at the right of its measure, the title and the subtitle at the band's right, a
credit over its value's right end. Letters that join are never tracked.

The note starts at the right of its own widest line, not of the column. The
model is drawn over the column's right end and moves no word, so a note at the
column's right would begin under it.

### Labels and callouts

They are measured where no font is loaded, from tables. `arabicAdvances.ts` is
the Arabic one: each letter's advance alone, at a word's end, at its start and
inside it, kept equal to the font by its test.

### Fields and lists

A text field and a step's card take their direction from their text
(`dir="auto"`), line by line, as the page does; so do the names in Layers and
in the list of steps a number can follow, which are cut at their own end.

A step's number in an Arabic instruction follows its step, as it does in the
app's languages (`diagram-linked-step-numbers.md`), and a file is named by its
title's own letters (`platform/exportFilename.ts`).

### Known limits

- Arabic copied out of the PDF comes out in broken words. It prints right. The
  font draws a letter's dots as glyphs of their own, and the writer places each
  glyph by itself.
- WebKitGTK, which the Linux desktop app runs on, drops the vertical offset of a
  mark in any text, HTML included and in any font (seen in 2.52.6): the vowel
  under a letter is drawn on it. The PDF is not affected.

## Affected Areas

- `scripts/diagram-fonts/`: `build_arabic.py`, `arabic-sources.json`,
  `arabic-lock.json`, which `check_fonts.py` checks; `cut` in `build_fonts.py`
  may keep features.
- `apps/web/src/diagram/fonts/`: the face and its files, `fontShaper.ts`, which
  text it sets (`fontScripts.ts`), its loading and its subsets.
- `apps/web/src/diagram/pages/`: `textDirection.ts`; setting, composing and
  placing lines; the title block; a caption's grips.
- `apps/web/src/diagram/annotate/`: labels and callouts.
- `apps/web/src/diagram/export/`: the PDF's fonts, step files.
- `apps/web/src/components/`: `TextFieldBox`, `StepCard`, `DiagramLayerList`,
  `DiagramStepLinkList`.
- `apps/web/vite.config.ts`, `NOTICE`, `LICENSING.md`, `RELEASE.md`.
- `crates/oristudio-pdf`: a test alone.

## Checklist

- [x] Build the Arabic face, twice, to the same bytes, and lock its two files
- [x] Load it and its shaper for an Arabic text alone, and report either missing
- [x] Measure joined runs; keep the joining rules in the page's and the PDF's subsets
- [x] Order the runs of a line; start it at the right of its room
- [x] Title block, captions' grips, step files, labels and callouts
- [x] Fields, cards and lists that follow their text
- [x] Licences and the warm list
- [x] Tests, and a test of the PDF writer's own reading of the two marks
- [x] A real diagram in the built app in Chrome, its pages against its PDF, and in WebKitGTK
- [x] 49 diagrams without Arabic composed before and after: the same bytes
- [ ] Safari and the macOS app
