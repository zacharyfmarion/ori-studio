# Settings as a window, and paper styles you can see

## Goal

Settings ▸ Paper was hard to follow: two slots behind a switch, presets that could
be "modified", "unsaved", updated or reverted, a small dialog, and small samples of
each pen instead of what a style does to a drawing.

1. Settings becomes a large window with room to breathe on a computer, and a
   screen of its own on a phone.
2. Making and changing a paper style is direct: pick one, change it, done.
3. What a style does shows as it is changed, on real pictures: a crease pattern, a
   simulation, a folded figure and a diagram step.

The design was agreed as a clickable mockup, computer and phone, in four rounds.

## Approach

### The window

- `ModalFrame` gets a `window` size (the whole window less a gutter, up to
  1960 × 1280) and a `back` button for a dialog with pages on a phone. Settings is
  mounted in it, so focus, Escape, nested dialogs and undo are the frame's, and the
  dialog's own copies of them go (`SettingsNestedDialogContext` with them).
- On a computer: the sections at the side, icons only when the window is narrow.
  On a tablet, which has no tooltips, each name is under its icon. On a phone: the
  list of sections, each with its current value where it has one, then the section,
  with Back. Opening Settings on a section (New style… in a document's style list)
  opens that section, and Back goes to the list.
- `SettingsModal.tsx` is only the switch; `settings/SettingsWindow.tsx` is the
  window. Each section is a file of its own under `components/settings/`, built
  from `SettingsPage` (its heading), `SettingsGroup` (a title over a card),
  `SettingsRow` and `SettingsToggleRow`.

### Paper styles

- **One style is in use on screen**, and it is always one of the list: the
  built-ins Default and Diagram, or the person's own. Exports use the same one, or
  another picked under "Exported pictures use".
- **Changes save as they are made.** An edit writes the style in use, and every
  slot showing it. A built-in is never written to: an edit to one makes a copy
  ("My Default") and uses that. Every change can be undone while Settings is open:
  one press is one step, however long it rests, and so is a run of a slider's keys.
- Edits made in Simulate, the one other place that changes the style on screen,
  write the person's own style in use too. On a built-in they stay the slot's own
  values, as now, so flipping the light off and on again there leaves Default;
  Settings ▸ Paper gives such values a name when it opens. Simulate's Reset puts
  its rows back to Default on screen and leaves the person's style as it is.
- **What is stored does not change shape** (`PaperStyleSettings`, version 1): the
  style in use is `display`'s values with `appliedPreset.display` naming it. An
  older build reads the same store. `lib/paperStyleList.ts` holds the rules: edit,
  copy, rename, delete, name what has no name.
- A person who had edited a preset without saving keeps both: the preset as it
  was, and what they had on screen as a style of its own.
- A saved style's name is what other settings know it by, so a rename carries the
  export dialogs' remembered styles with it. An import never replaces a style: a
  taken name gets a number.
- Deleting the style in use goes to Default; deleting the exports' goes back to
  "Same as on screen". Both can be undone.

### The pictures

- `scripts/generate-paper-style-pictures.mjs` works the four pictures out once, by
  the code the app draws each with, and keeps them before any ink
  (`paperPictures.json`, 28 KB). The page paints them with the shared painter, each
  under its surface's own policy, so they cannot drift from what the app draws.
- The pattern, the simulation and the step are the example crane's. The folded
  figure is Brandon Wong's penguin, in 3D with its layers spread, credited as on
  the start screen. Only the paper that shows is kept; its pattern stays out of the
  repository.
- They load with Settings ▸ Paper, not with the app.
- Pointing at a control shows what it changes: a side of the paper gets a ring, a
  kind of line stands out and the others fade. Clicking a line or a face in a
  picture opens its controls.
- One part is open at a time, and the rest of the inspector goes quiet around it.
- The auxiliary creases' pen stays at hand while they are hidden: a diagram's crease
  patterns and References draw them all the same.
- On a phone the picture and its tabs stay at the top and everything else scrolls
  under them. A part opens in place of the list, with Back right under the tabs.

### Styles

The redesign gives every section of Settings a new look, so the classes they share
(`settings-modal`, `settings-section`, `settings-toggle-row`, `settings-shortcuts`,
`settings-paper`, `settings-theme-grid`) leave `theme.css` for the modules of the
components that replace them. Outside Settings only `settings-checkbox` is worn, by
the command dialog and the CP detector's rights question, so it stays.

`OrieditaImportDialog` keeps its look: the rules it borrowed from the shortcut
list move into its own module unchanged, with its own block, in a commit of their
own.

### What changes elsewhere

The window uses three shared pieces more than anything did before, and what was wrong
with them is mended for every screen:

- Safari on an iPhone and an iPad opens a color picker only for a field that has the
  keyboard: `openColorPicker` gives it that first. The Diagram's color buttons opened
  nothing there either.
- A `Slider`'s empty track is `--slider-track`, of the text's color: a subtle border's
  is the panel's own in some themes. Under a finger it waits to see whether it is slid
  or scrolled past: Chrome on Android moves it the moment the finger lands.
- A press on a dialog's backdrop leaves the field with the keyboard before it closes, so
  what was typed is kept. An empty search field leaves Escape to its dialog.

### Analytics

- `paper preset saved` gets `how` (`new`, `duplicate`, `edit`): whether styles are
  made on purpose or by editing a built-in.
- `paper preset unsaved changes` and `paper preset updated` go: nothing is ever
  unsaved. `paper preset exported` loses `unsaved` for the same reason.
- `paper style part opened` with `part` and `from` (`row`, `picture`): whether
  clicking in a picture is how people find a control.

## Affected Areas

- `apps/web/src/components/SettingsModal.tsx`, `components/settings/**`
- `apps/web/src/components/ui/ModalFrame.tsx`, `ui/Slider.tsx` (+modules),
  `ui/openColorPicker.ts`, `keyboard/shortcutDispatcher.ts` (`usesEscape`)
- `apps/web/src/components/paper/PaperLightDisc.tsx` (from Settings),
  `components/diagram/DiagramStepLight.tsx` (shows the light's angles itself)
- `apps/web/src/lib/paperStyleList.ts` (new), `lib/paperPresetRows.ts`,
  `store/settingsStore.ts`
- `apps/web/src/lib/paper/paperThumbnail.ts` (goes, with the cards that used it)
- `apps/web/src/analytics/`, `docs/analytics.md`
- `apps/web/src/styles/theme.css`, its ratchet, `safeAreaOverlays.test.ts`,
  `implementation-plans/scoped-css.md`
- `scripts/generate-paper-style-pictures.mjs`, `scripts/lib/web-app-modules.mjs`,
  `scripts/lib/kernel-fold.mjs`, `scripts/generate-start-figure.mjs` (shares them)
- `scripts/layer-order-dialog-check.mjs` (finds a shortcut row by class)
- `apps/web/public/locales/**`

## Checklist

- [x] The pictures: script, data, the start figures still reproduce byte for byte
- [x] `paperStyleList` and the store's actions, with tests
- [x] The pictures' reader and painter, with tests
- [x] `ModalFrame`: the `window` size and Back
- [x] The rules `OrieditaImportDialog` borrows, into its module
- [x] The window and the five other sections
- [x] Settings ▸ Paper: cards, pictures, inspector, undo, import, export
- [x] The phone
- [x] Analytics and `docs/analytics.md`
- [x] Strings: eight locales, stamped, `i18n:check`
- [x] Old styles out of `theme.css`, the ratchet lowered
- [x] Browser: computer, narrow window, phone upright and on its side, dark and light;
      Chrome, Safari and Firefox; an iPhone and an iPad in the iOS Simulator
- [x] Two independent reviews, what they found mended
- [x] Lint, typecheck, unit tests, build; draft PR
