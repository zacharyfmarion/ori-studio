# File ▸ Save a Copy

## Goal

File ▸ Save a Copy… writes the whole project to another `.osf` and leaves the
open project as it was: the same file, the same name in the title bar, and the
same unsaved mark if it had one. Save As moves the project to the new file;
until now there was no way to put a version aside and carry on in the original.

## Approach

- **One save path, three commands.** Save, Save As and Save a Copy write the
  same contents, so `saveNativeWorkspaceProject` and `saveEditableCreasePattern`
  take the command (`file.save` / `file.saveAs` / `file.saveCopy`) where they
  took `forceSaveAs`. It picks the dialog's title, the name it offers and
  whether it asks at all (`nativeSaveTarget`). A copy returns as soon as the
  file is written, before anything the session keeps about its own file is
  touched. The three store actions share one body, `runSave`.
- **Always `.osf`,** as Save As is, also for a project opened from an `.ori` or
  `.orh`. Those formats have their exports, which already leave the project
  where it is.
- **The name offered is the one Save As offers, marked as a copy**
  (`Crane copy.osf`), so accepting the dialog as it stands never lands on the
  open file. Translated, since it is what the reader sees on disk.
- **It says it was saved, on desktop too.** Save As shows itself in the title
  bar; a copy changes nothing on screen, so the toast is its only sign. A
  browser download still says nothing: the browser announces it.
- **A copy that cannot be written says why, every time,** and changes nothing
  else. Its failure goes straight to a toast (`showErrorToast`): on the project's
  own error it would grey out Optimize Scale, and a second failure in the same
  words would not be shown.
- **No default key.** ⌥⌘S, the usual one, is Oriedita's Save As. The command is
  in Settings ▸ Shortcuts for anyone who wants to give it one.
- **Analytics.** The menu chokepoint counts the command. `project saved` carries
  `copy: true` for a copy, and is unchanged for the other two.

## Affected Areas

- `apps/web/src/store/workspaceStore/slices/projectSlice.ts` and `types.ts`
- `apps/web/src/commands/menuActions.ts`, `menus/menuDefinition.ts`,
  `lib/workspaceCapabilities.ts`, `keyboard/shortcuts.ts`
- `apps/web/src/platform/fileService.ts` (command name and a doc comment)
- `apps/web/src/components/GlobalToasts.tsx` (comment)
- `menu`, `common` and `dialogs` in all nine locales
- `docs/analytics.md`

The desktop menu is built from the same definition, so the Tauri shell does not
change.

## Checklist

- [x] Store action and save modes
- [x] Menu entry, dispatch, capability and shortcut registration
- [x] Strings and eight translations
- [x] Tests: store, dispatch, capability, menu order
- [x] Verified in the browser
- [x] Draft PR
