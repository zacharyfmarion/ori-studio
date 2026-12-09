# Native Menu Text-Field Editing

## Goal

On the macOS desktop app, ⌘V into a text field does nothing. A user reported it
on the Divided Line tool's ratio fields ("Pasting ratio", Discord, 2026-12-04),
but every field is affected, and so are ⌘C, ⌘X, ⌘A, ⌘Z and ⇧⌘Z. Text fields
should keep their own Undo, Redo, Cut, Copy, Paste and Select All on desktop as
they already do on the web. That rule was first set for the keyboard in
ae2d16727: "Text fields keep their own Cmd+Z, copy and paste."

## Approach

Why it fails: WKWebView gives the page the first look at a ⌘ key. The shortcut
dispatcher leaves a field's text keys alone (`ownsPrimaryChords`), so WebKit
passes the key on to the menu bar. A field only pastes when the menu item that
answers ⌘V is macOS's standard Paste (`paste:`, sent to the focused view). Ours
is a custom item that runs the app's `edit.paste`. That item is disabled until
crease lines have been copied, so ⌘V does nothing; with lines copied, it pastes
them into the document.

Fix: while focus is in a field that types (the dispatcher's own predicate), the
native menu shows macOS's standard items for those six commands, with the same
labels. Everywhere else they stay the app's commands, with the app's
enablement. Keyboard use outside a field doesn't change, because the dispatcher
takes those keys before the menu sees them.

- Track "focus owns text editing" with focus events. A MutationObserver runs
  while a field has focus, because WebKit fires no `focusout` when a focused
  field is removed.
- Rebuild the native menu when that answer changes: it is part of the menu
  signature.
- Guard the custom items. If focus reaches a field before the rebuild lands,
  they do nothing instead of running the app command.

## Affected Areas

- `apps/web/src/keyboard/shortcutDispatcher.ts`: export `ownsPrimaryChords`.
- `apps/web/src/menus/textEditingFocus.ts` (new): the focus predicate and its
  subscription.
- `apps/web/src/menus/nativeMenu.ts`: swaps the six items, adds the guard, and
  adds focus to the signature.
- `apps/web/src/menus/useTauriNativeMenu.ts`: subscribes to focus on macOS
  only.
- Tests beside each.

## Checklist

- [x] Export the dispatcher's predicate and add the focus subscription
- [x] Swap the six Edit items in the native menu while a field has focus
- [x] Guard the custom items against the rebuild race
- [x] Unit tests: options, signature, guard, focus subscription
- [x] Lint, typecheck, web tests for the touched modules (no Rust or Tauri
      config change, so no `check:desktop`; the desktop dev build compiled)
- [x] Run the Tauri dev app: ⌘V pastes both reported values into the ratio
      fields, ⌘Z undoes inside a field, and ⌘A outside a field still selects
      the document's lines
