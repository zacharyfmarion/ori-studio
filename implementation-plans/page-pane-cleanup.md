# Page pane cleanup

## Goal

The Diagram workspace's Page pane grew by accretion: Style sat last, the title
block's eight rows sat indented inside Header & footer (H-16 A in
`diagram-title-block.md`), and the order followed no rule. Regroup the same
settings by what they cover, as designed and approved with Zach (2026-12-08,
updated 2026-12-09):

1. **Diagram**: Title and Style open the pane, the two settings that cover the
   whole diagram. Han characters follows Style, shown only while it changes
   something.
2. **Paper**: as it is.
3. **Layout**: First page goes after the rows the cards change, so switching
   Flow and Grid changes the rows right under the cards.
4. **Packing** and **On the page**: as they are (Step numbers stays in Packing,
   where #782 put it).
5. **Path**: its switch moves into the section header; Width (mm) and Color drop
   the repeated word.
6. **Header & footer**: Title tab, Page numbers, First number.
7. **Title block**: a section of its own, last, with its switch and help in the
   header and its rows lined up with every other row. Turning it on or off
   moves nothing under it.
8. A credit's remove is the trash icon, like every other delete.
9. The style list ends in **New style…**, which opens Settings ▸ Paper as it is
   (Zach chose this over a per-document style slot, 2026-12-09).

Nothing is removed, and no setting changes what it does.

## Approach

**The section CSS moves first, in this PR** (Zach, 2026-12-09). The header
switch needs new rules on `collapsible-section`, a shared block
(`scoped-css.md`). It moves to `CollapsibleSection.module.css` as a commit of
its own that changes nothing on screen:

- Simulate's two header resets wore `collapsible-section__action`; they become
  `CollapsibleSectionAction`, exported beside the section.
- The property sheet's untitled section wore `collapsible-section__hint`; it
  becomes `CollapsibleSectionHint`.
- Tests that looked up the classes find the section by `data-collapsible-section`,
  its title by `data-section-title`, its toggle by role and name, its body by
  its group role.
- The ratchet in `globalStylesheets.test.ts` drops by the block's lines.
- Proof: every section's computed styles, snapshotted on `main` and after the
  move, in both themes, on the Diagram Page and Step panes, Simulate's options
  (open sections with their resets and hint) and Edit's View pane.

**Then the section learns two things:**

- `help`: the field rows' help mark (`FieldRowHelp`) beside the title.
- `toggle`: a switch in the header, named by the title. Off, the section is
  its header, plus its hint when it has one (the title block's "Needs two rows
  or more", tied to the switch by `aria-describedby`). The header's padding is
  even around the switch, on or off, so the switch never moves.

**The pane** is then a reordering in `DiagramPagePanel`, plus:

- `DiagramTitleBlockRows` becomes `DiagramTitleBlockSection`: the section, its
  header switch, and the rows without `nested`.
- `DiagramTitleBlockCredits` and `DiagramTitleBlockBandColorRow` lose `nested`.
  The credit remove button shows `Trash2`.
- **Han characters** shows while `diagramUsesHanStyle(document)` holds: some text
  the page sets has CJK characters and no kana or Hangul to say which language
  they are (`textUsesHanStyle`, beside `textCjkKey`), or a label's or an
  upload's run is stored in `UPLOAD_HAN_KEY`. One pass, over the texts the font
  loader reads (`diagramFontTexts`), and cached per document, so it is worked
  out once per edit rather than on every store change.

**New style…** is the last entry of `PaperStyleChoiceRow`, so Fold's Paper tab
gets it too. It shows a plus in the check column (`SelectItem`'s new `icon`,
passed through `SelectRowOption`), never shows as picked, and opens
`openSettings('paper')` once the list has closed. Focus goes back to the
trigger first, so the dialog returns it there when it closes (the same pattern
as `DiagramColorSelect`'s Custom…). Analytics: `paper style settings opened`
with `surface` (`diagram`/`fold`). Settings' own `settings section viewed`
can't tell where the user came from.

## Affected Areas

- `apps/web/src/components/ui/CollapsibleSection.tsx` (+ new `.module.css`),
  `src/styles/theme.css`, `src/styles/globalStylesheets.test.ts`
- `components/panels/SimulatorViewControlsPanel.tsx`,
  `components/properties/PropertySheetView.tsx`, and the tests that looked up
  the section's classes
- `components/panels/DiagramPagePanel.tsx`,
  `components/diagram/DiagramTitleBlockSection.tsx` (was `…Rows`),
  `DiagramTitleBlockCredits.tsx`, `DiagramTitleBlockBandColorRow.tsx`,
  `DiagramPathColorRow.tsx`
- `components/paper/PaperStyleChoiceRow.tsx`, `components/ui/Select.tsx`,
  `components/ui/fieldRows/SelectRow.tsx`
- `diagram/fonts/fontScripts.ts`, `diagram/pages/diagramPages.ts`,
  `diagram/pages/useDiagramPageSetup.ts`
- `analytics/` + `docs/analytics.md`
- `public/locales/*/panels.json`

## Checklist

- [x] Capture the pane on `main` and snapshot section styles in both themes
- [x] Move the `collapsible-section` block into a module; prove no change; lower the ratchet
- [x] `CollapsibleSection`: `help` and `toggle`
- [x] Reorder the pane; Path and Title block switch in their headers
- [x] Title block rows un-indented; credit remove is the trash icon
- [x] Han characters only while the Han style sets a text
- [x] New style… in the paper-style list, opening Settings ▸ Paper; analytics
- [x] Translations for new and changed strings
- [x] Tests: section header switch, pane order, New style…, Han predicate
- [x] Lint, typecheck, unit tests
- [x] Browser check: before/after shots of the pane, New style… in Diagram and Fold
- [ ] Draft PR
