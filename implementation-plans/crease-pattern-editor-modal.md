# Crease pattern editor modal

## Goal

A full-screen modal for editing one crease pattern. It has Edit's tool rail and
Edit's foldability (CAMV) checks. The code that opens it decides how check
results gate its commit button. For example, Diagram can refuse a step whose
pattern has Kawasaki errors.

It is built to be opened from anywhere that needs one pattern edited. v0 opens
it from the Diagram only. There it makes a step's pattern without going
through Edit, starting from one of:

- the previous step's pattern;
- an imported `.cp`, `.fold`, `.ori` or `.orh` file;
- a blank square.

**The step owns its pattern.** It is stored with the diagram and is never a
sheet in Edit's document, hidden or not. Zach, 2026-12-21: "To be clear I DONT
want a new crease pattern in the edit workspace visible when i do this. It
should be separate".

**Not in v0:**

- simulation, folded figures or layer order inside the modal;
- opening it over Edit or from Fold.

It works on phones too (section 4, "On a phone"). Zach, 2026-12-22: "can you
design for mobile as well?"

Its keys are Edit's (section 4, "Keys"). Zach, 2026-12-22: "Note that
shortcuts should work in the same way as edit."

The designs are on the canvas "Crease pattern editor modal"
(https://claude.ai/artifact/H9W6ZotgoZKXva3MDEEwB6). Zach, 2026-12-22: "Okay
please start building". Sections 1 to 9 are the design, section 10 is the build
plan, step by step, and section 11 lists the decisions. The checklist at the end
says what is done.

## Approach

### 1. A private kernel session for each opening

- `createCpTaskSession` (`apps/web/src/engines/cpTaskSession.ts`) gives an
  independent engine: its own worker on the web, `cp_create_session` on
  desktop.
- Its `run()` closes the session on abort or after 30 s. A long-lived editor
  therefore holds `.client` itself and closes it when the modal closes.
- **Opening a pattern.** Load the starting lines as a document snapshot with
  `loadDocument`, not through FOLD import: FOLD import rescales into the
  −200..200 frame (`crates/oristudio-cp/src/io/fold.rs:542-559`), so the
  coordinates would differ from the source.
- **A blank square** is `loadDocument(createStarterOristudioCpDocument())`:
  Edit's starter sheet, 400 units square with grid size 8.
  `createBlankOristudioCpDocument` only works on Edit's handle.

### 2. One controller, two implementations

- Edit's editing actions are bound to the one module-level handle
  (`store/workspaceStore/oristudioCpRuntime.ts:56`): commands, line edits, the
  select tools, the grid, undo and redo. A click on a crease, the toggles and
  Select All write only the store (`creasePatternSlice.ts:6050-6096`), so the
  kernel's own `selected` flags are not the selection on screen.
- `executeOristudioCpCommand` (`projectSlice.ts:2753-2887`) does far more than
  change the pattern:
  - it counts the tool's use (it also refused while a Diagram import ran, until
    7.2: an import no longer touches Edit);
  - it writes the document, lineage, carried-over CAMV, selection, revision,
    active finding, list of operations, both error fields and `dirty`;
  - it adds a history entry that also carries annotations, folded figures,
    inline simulations and held spots, and marks fold artifacts stale;
  - it frames the finding, takes the canvas's selection away from annotations
    and figures, and schedules the foldability check.
- **What is shared is the code, not the state.** Edit's document is written in
  about 20 places across seven store files, and about 75 test files set it up.
  A controller that held it would leave Edit with two copies. So:
  - what a command, a line edit, a selection, a grid change or an undo does to
    the pattern becomes functions that take the current state and return what
    changed;
  - the kernel's calls are bound to a `{ client, handle }`;
  - the tool code reads one interface, `CpEditorController`, from React
    context: the document, the selection, the view options, the camera, the
    check, and the verbs that change them.
- **The controller as built** (2.1) is in `cp-editor/cpEditorController.ts`.
  `CpEditorProvider` hands it down, and the tool code reads it with
  `useCpEditor(selector)` and `useCpEditorController()`, which throw when there is
  none above them. Edit's is `store/workspaceStore/editCpEditor.ts`.
  - It holds only what has a reader. Undo and redo, setting the selection, a
    preview, and inserting or replacing lines join it as wave 3 moves the code
    that calls them.
  - Whoever implements it keeps two promises. The state and each of its fields
    stay the same object until they change, and `line_segments` is a new array
    only when the creases are. The controller and its verbs are made once.
- **Edit's controller is a view of its store,** and its slices keep their own
  writes around the shared functions. **The modal's holds its own state,** in a
  small store made for each opening, with no figures, simulations or
  annotations.
- **Prior art.** The unmerged commit `a517b1f4d` ("Add crease-pattern document
  slots", on `origin/claude/app-tutorial-plan-a3a81f`) grouped each document's
  store fields into slots for a tutorial canvas. It is likely stale. A private
  session keeps Edit's store untouched, which suits "separate" better.

### 3. One editing surface, reused

- `CreasePatternWebglCanvas` is driven by its props. From the store it reads
  only app-wide settings (the theme, the aux lines), and one thing of Edit's:
  the Hold still pick, below.
- What feeds it is global and assumes one mounted surface:
  - the camera registry, surface press and gestures;
  - the overlay view store, the transform preview, the wheel-burst claim and
    the Shift latch;
  - the shortcut executor slots and the sheet-index cache;
  - class-name lookups (`.cp-webgl-layer`, `.cp-panel__viewport`), all in parts
    the modal leaves out.
- **In the Diagram, Edit's canvas is not mounted.** Switching workspace clears
  Dockview (`store/layoutStore.ts:670-684`), so v0 may use those singletons,
  but for two it leaves alone. Its keys come by a dialog's own route (section 4,
  "Keys"), not by the executor slots, and the sheet-index cache answers for
  Edit's document. The modal refuses to open while an Edit canvas is mounted.
- **Hosting it over Edit later** means making each singleton per-surface. That
  is the price of "other places" and is not in v0.
- **The tool-session code leaves the panel.** It has to move out of
  `CreasePatternPanel` into hooks that both Edit and the modal use: Phases 4
  and 5 of `implementation-plans/crease-pattern-panel-decomposition.md`, which
  have not started. Phase 4 also leaves several pieces behind, and those move
  too:
  - snaps;
  - `handleCpShortcutAction` and `handleApplyActiveContextCommand`;
  - `handleWebglToolCommit`;
  - vertex-solve and propagation drafts;
  - viewport shortcuts.

  This is the largest single piece of the work. tsc, ESLint and unit tests do
  not see its failures, so every input mode needs a browser pass.
- **The tool code reads one object, the controller** (section 2), in place of
  the fifteen or so inputs that stopped Phase 4.
- **Five pieces reach Edit on their own today.** Reused as they are, the first
  three would change Edit's pattern from inside the modal, and the last two
  would follow Edit instead of the modal:
  - *The tool window's fold angle and direction hint.* They act on Edit's
    selected creases whoever shows them
    (`cp-workspace/foldAngle/useFoldAngleSelection.ts:69-72`), and the Square
    tool's options read Edit's grid.
  - *The canvas menu.* Paste on blank paper calls Edit's paste directly
    (`cp-workspace/contextMenu/useCpCanvasContextMenu.ts:150-152`), and
    whether a row is enabled is worked out from Edit's store
    (`menus/context/useContextMenuController.ts:152`).
  - *The Hold still pick.* It stays armed when the user leaves Edit, and takes
    the first press ahead of every tool
    (`CreasePatternWebglCanvas.tsx:3602-3607`), so a click in the modal would
    hold a face of Edit's figure. It becomes a prop only Edit passes.
  - *The fold-angle labels.* Edit's view option shows or hides them
    (`cp-workspace/foldAngle/CpFoldAngleLayer.tsx:124-126`), so the modal's own
    switch for them would do nothing.
  - *The region Open in Edit asks for.* It waits in a module variable for the
    next crease-pattern canvas to draw
    (`cp-workspace/regions/regionFocusRequest.ts:14-34`). One that Edit never
    took would move the modal's camera as it opens, so the modal's door drops
    it.

  The tool window, the menu and the labels read the controller instead, and
  throw when there is none. Falling back to Edit would hide exactly this
  mistake.

### 4. The frame (boards Main, TitleBar, Empty, Discard)

- **`ModalFrame` gains `size="viewport"`** (D18). It fills the window inside
  the same 16px gutter. At 720px wide or less it is already full screen.
- **The title bar.** The title (section 7), then the step: "Step {{number}}"
  (`panels:diagram.card.number`), followed by "from step {{number}}" only
  while the pattern still starts from that step's lines. A file or a blank
  square has no byline, and Import CP… takes it away.
- **The title bar's tools, with a mouse** (board TitleBar). On touch they are
  in the View sheet instead ("On a phone", below).
  - **Import CP…** (FileUp, the drop zone's icon) replaces the pattern as one
    undo step, so it needs no prompt. A file dropped on the frame does the
    same: the modal passes `onDragOver`, `onDragLeave` and `onDrop` to
    `ModalFrame`, as `FoldImportDialog` does.
  - **Grid, Grid size and Snapping**, the way the Layer order dialog shows its
    view tools (`LayerOrderViewTools`): Buttons with `aria-pressed`, each a Tab
    stop, with Grid size as Edit's NumberField between them. Until there is a
    pattern they are inert, as the rail is.
  - **No View popover.** Nothing in the app can host one inside a `ModalFrame`
    with working focus: there is no Radix Popover, `InfoPopover` portals to
    `body` where the modal's trap pulls focus back, and a Radix menu blocks
    Tab, so a field inside one cannot be reached from the keyboard.
  - **No Foldability issues switch.** The markers show whenever the gate uses
    them, so the reason for a disabled commit button is never off screen.
- **The view options are the modal's own.** Edit keeps its in
  `oristudioCpViewport`, which is saved with the project, so the modal never
  writes there.
  - The first opening in a session copies Edit's. Later openings keep what the
    last one left, until the app reloads or another project is opened, because
    each project has view options of its own (`projectSlice.ts:1477-1480`).
    Nothing is stored.
  - Two are not copied: `camvIssuesVisible` and `suppressedCheckClasses`. They
    hide foldability issues, and copied here they would block the commit
    button over errors nobody can see.
  - Grid size and the grid's other settings belong to the pattern, as in Edit.
  - Aux lines and Aux line width are app-wide settings already
    (`settingsStore`), so a change to them here shows in Edit too.
- **The canvas bar** is Edit's without its Fold group, since v0 folds nothing:
  zoom out, the zoom readout, zoom in; Fit, Pan, rotate left, the rotation
  input, rotate right; then the crease-angle field and its caret.
- **On the canvas,** from what Edit's panel mounts there
  (`CreasePatternPanel.tsx:3043-3330`):
  - the creases, the grid, the markers, the measure layer, the fold-angle
    labels and the window a solving tool opens;
  - the canvas's menu (right-click or the Menu key; a long press opens nothing
    on this canvas, in Edit either): Edit's, without its two Insert rows. Its
    rows are menu commands and reach the modal's pattern the way its keys do
    ("Keys", below), except Paste, which has to stop calling Edit first
    (section 3);
  - not the bar over a selection, whose every action (fold, export, simulate,
    references, share) belongs to Edit;
  - not text, images, regions, folded figures or simulations.
- **What counts as a change.** The pattern has changed when its normalised
  snapshot differs from the baseline, the commit's own test. The baseline is
  the opening pattern, or the first sheet taken from the empty state. So:
  - undoing back to the baseline counts as unchanged;
  - view, tool, line type, selection and camera never count;
  - Grid size counts, because it is an undoable change to the pattern
    (`updateOristudioCpGrid`, `projectSlice.ts:2948-3012`).
- **Closing.** `closeOnBackdrop={false}`. Cancel, the close button and Escape
  close straight away when nothing has changed. Otherwise they ask through
  `requestConfirmation({ title, message, confirmLabel, cancelLabel, tone:
  'danger' })`, as `confirmDiscardUnsavedWork` does (board Discard):
  - the title "Discard unsaved changes?" and the button "Discard" are the
    close guard's keys (`dialogs:closeGuard.*`);
  - the message: "Your changes to this pattern aren’t in the diagram yet.
    Close and discard them?";
  - the safe button reads "Keep editing" (a new key) and takes focus, as a
    danger confirmation's safe button does;
  - the editor mounts right after the Layer order dialog in `App.tsx`
    (`App.tsx:206-211`), so the confirmation shows over it. So do Settings, Help
    and the exports, which the app opens over a dialog on purpose.
- **Escape** is the frame's `onEscape`, a ladder:
  1. If the foldability list is open, close it and put focus back on its
     headline.
  2. Otherwise run both of Edit's cancels, as one press does there:
     - the ladder that section 3 moves out of the panel: the hand tool, a
       propagation draft, a vertex-solve review, the selection while nothing
       is half placed, then the active tool, back to Box Select. Its first rung
       stops Edit's running folds, and stays Edit's
       (`CreasePatternPanel.tsx:2668-2673`);
     - the canvas's own, which drops a half-placed sequence, line pick,
       lengthen or line (`CreasePatternWebglCanvas.tsx:4187-4199`). It listens
       on `window`, which Escape never reaches from inside a dialog, so the
       modal calls it.

     Each has to say whether it did anything, and neither does today. The
     ladder would always say yes: Box Select is armed again after every
     cancel, so there is always a tool to cancel.
  3. Only when neither did anything, close: at once if unchanged, otherwise
     ask first.
- **Undo.** The modal's `history` is its own undo stack. Cmd+Z and the Edit
  menu's Undo/Redo reach it through `ModalFrame`, as every other key and menu
  command reaches the modal ("Keys", below).
- **Floating parts render inside the modal.** The tool window
  (`ToolHintWindow`) and the crease-angle popover portal to `body` at z 900,
  under the modal. `ModalFrame` gets a layer of its own, after its surface, and
  they go into that, with the two sheets a phone has. The modal passes `inside`
  to `ToolHintWindow`, so the window
  keeps 12px inside the canvas's right edge, as board Main draws it.
  `CpContextToolPanel` renders the window and passes no `inside` today
  (`CpContextToolPanel.tsx:266-275`), so it gains props that pass `inside` and
  `height` through. Without `inside` the window ends 8px from the screen's
  edge, over the gutter on desktop.
- **The app's messages come up above the foot.** Their corner is where Cancel
  and the commit button are, so a `viewport` frame says how tall its foot is
  and the toaster starts above it (`useToastsAbove`): over the canvas, as in
  Edit. What the window itself has to say comes up there too.
- **The opening tool** is the one last picked this session, else Box Select.
  Edit asks the pattern's own mouse mode in between
  (`CreasePatternPanel.tsx:1288-1302`). That comes from an `.ori` file's
  metadata, which a step's pattern does not keep (section 6). One tool is
  active for Edit and the modal, as the favourites are one list. So picking one
  here also ends a Hold still pick left waiting in Edit, as picking one there
  does (`heldFacePickLifetime.ts:42-51`). Box Select at rest has no tool window, so the boards, which show
  Line's window, assume Line was the last tool picked. A last tool that the
  modal leaves out (D16) opens on Box Select here and is still Edit's when Edit
  opens next.

#### Keys

Zach, 2026-12-22: "Note that shortcuts should work in the same way as edit."
So a key that does something to the pattern in Edit does the same here, with
the user's own bindings and the Oriedita key layout applied. Of the 60 commands
with a key by default, 55 do here what they do in Edit. The other five do
nothing here: Fold, Fold with layer order, Simulate, New and Open.

Today a dialog gets two keys. While one is open, `handleAppKeyDown` hands
every key to `handleDialogShortcutKeyDown`, which lets only Undo and Redo
through (`inBarrierDialogs`), and only for a dialog that keeps a history
(`keyboard/dialogShortcuts.ts`). Left alone, the rail would advertise keys
that do nothing.

**One registry, one dispatcher, one set of handlers.** Nothing below adds a
second list of keys.

- `registerModalShortcuts(root, shortcuts)` goes beside `registerModalHistory`,
  and `ModalFrame` takes it as a prop, as it takes `history`. For a dialog that
  registered, `handleDialogShortcutKeyDown` resolves keys with Edit's scopes,
  `['viewport', 'crease-pattern', 'global']`, so all of Edit's keys pass and not
  only Undo and Redo. Every other dialog keeps today's rule.
- **While a menu is open, today's rule holds here too:** only Undo and Redo
  pass. A Cmd key pressed in an open menu does reach the dispatcher
  (`shortcutDispatcher.ts:229-255`), so without this Cmd+B would pick Rabbit Ear
  and Cmd+V would paste behind the menu.
- **Every key Edit claims is claimed here,** also one that does nothing. Left
  unclaimed on the web, Cmd+R would reload the page.
- The handlers are Edit's own, moved out of the panel (section 3):
  `handleCpShortcutAction` for the tools and `handleViewportShortcut` for the
  view. Edit binds them to its controller and camera, the modal to its own. The
  modal takes none of the slots Edit registers them in.
- The document's verbs (undo, copy, paste, delete, select all and the
  `cp.*` commands) go through `handleMenuAction`, the menu bar's route, as
  Undo does today. While the modal is on top, it is asked before the
  Diagram's own answer and before the capability check, which speaks for the
  workspace behind (`menuActions.ts:592-596`).

**What the default keys do.** The Oriedita layout moves some of the letters,
in the modal as in Edit.

| Keys | In the modal, as in Edit |
|---|---|
| A, S, D, F | Line type: Mountain, Valley, Edge, Auxiliary |
| Q, W, 2 | Box Select, Move selected creases, Copy selected creases |
| Z, Space, R | Line, Grid Restricted Line, Angle Restricted Line |
| Y, B, M, E, T, H | Perpendicular Line, Angle Bisector, Mirror Line, Extend Line, Foldable Line, Parallel Alternating Lines |
| Cmd+B, Cmd+R, Cmd+G, Cmd+M | Rabbit Ear, Crease Through Layers, Reflect Over Line, Reflect selection over line |
| C, X, Shift+F | Flip Mountain/Valley, Make alternating M/V, Set fold angle |
| Shift+M, Shift+N | Measure Length, Measure Angle |
| Cmd+Shift+V, Cmd+Shift+M, Shift+A | Delete Extra Vertices, check foldability, set the crease angle |
| Cmd+Z, Cmd+Shift+Z | Undo and Redo, on the pattern's own history |
| Cmd+C, Cmd+V, Cmd+A, Delete | Copy, Paste, Select All, Delete, on the pattern's creases. The clipboard is the app's one clipboard, so creases copied in Edit paste here |
| Cmd+= or 6, Cmd+- or 5, Cmd+0, Cmd+1 | Zoom in, zoom out, Fit, actual size |
| 1, 3, 4 | The hand tool, rotate left, rotate right |
| Left, Right | Step through a fold-angle solve's answers, only while it is choosing |
| Enter | Apply that answer, or a Propagate fold angles draft. Otherwise it presses the focused button |
| Menu, Shift+F10 | The canvas's menu |
| Cmd+S, Cmd+Shift+S, Cmd+P, Cmd+, | Save, Save As, Print Diagram…, Settings: the app's own, as over any dialog. Print takes the diagram as it stands, without the draft |

**What does nothing here,** and nothing behind the modal takes it either:

- G, Shift+G and Shift+S: v0 folds and simulates nothing.
- Cmd+N and Cmd+O, which would replace the project behind. No dialog lets them
  through today (`menuActions.ts:500-501`).
- Cmd+X, as in Edit, which has no Cut for creases
  (`lib/workspaceCapabilities.ts:697-709`).
- The key of a tool the modal leaves out (D16), if the user gave it one.

**What comes with "the same way as edit".** The first three were tried in
Edit on 2026-12-22.

- **Focus does not matter.** After a click on a rail button, Z still picks
  Line.
- **Space is always Grid Restricted Line,** even with a button focused, and
  Enter presses the button. Edit has no Cancel or Add step, so those two are
  D28.
- **An open sheet does not stop keys.** With Edit's View sheet open, C picks
  Flip Mountain/Valley and the sheet stays. The modal's sheets are dialogs
  inside it, and today the topmost dialog takes every key
  (`topmostModalDialog`). So a sheet whose root is inside a registered dialog
  counts as that dialog, and so does the crease-angle popover. Escape still
  closes the sheet first.
- **A field keeps its typing** and its own Cmd+Z, X, C, V and A. A slider or a
  checkbox keeps only the plain keys it moves with.
- **Held keys and the wheel.** Shift+click, Cmd+drag, a right drag and Cmd+wheel
  are the canvas's own, so they come with it. Three more reach the canvas from
  Edit's panel, and the modal has to hand them over itself:
  - held Control, which swaps mountain and valley and is switched on only in
    Edit (`CreasePatternPanel.tsx:802-805`);
  - Add to selection, touch's stand-in for Shift
    (`CreasePatternPanel.tsx:1868-1873, 3055-3090`);
  - whether a plain wheel zooms or pans, the user's setting
    (`CreasePatternPanel.tsx:3140`).
- **The rail's tooltips** show each tool's key, as they do in Edit.

**Shift+F had a bug in Edit,** found on 2026-12-22 and fixed there first (#838),
because the modal runs the same code. It asked for no angle, so a selected crease
at 90° went back to 180°. It opens the tool's window now, which shows the
selected creases' own angle, and changes nothing until an angle is picked.

**Escape does one thing more.** In Edit, Escape with nothing left to cancel
does nothing. Here it closes the modal, and asks first when the pattern has
changed ("Escape", above). A key the user binds to Cancel instead of Escape
only cancels.

**Cmd+S saves the project,** as in Edit. The draft is not in it until Add
step, so the project still counts as unsaved (section 6), and closing the app
still asks.

**The Mac app's menu bar is a second way in.** The keys are safe there: the
page sees a ⌘ key before the menu does (`menus/nativeMenu.ts:42-53`). The menu
itself follows the workspace behind. Over the Diagram it has no Crease Pattern
menu, and Undo, Cut, Copy, Paste, Delete and Select All are enabled by the
Diagram (`DIAGRAM_VISIBLE_EDIT`, `lib/workspaceCapabilities.ts:1711-1719`).
All but Undo and Redo also act on it, because only a fixed list is refused
behind a dialog (`HELD_BEHIND_MODAL_ACTIONS`, `menuActions.ts:495-511`). So:

- **While the modal is on top, the Edit and Crease Pattern menus show Edit's
  rows, for its pattern.** The canvas's own menu asks the same question
  (`useTauriNativeMenu.ts:78`, `useContextMenuController.ts:152`) and would have
  no crease rows at all, because over the Diagram they are hidden
  (`lib/workspaceCapabilities.ts:1770-1774`). So one new function answers both:
  the dialog on top first, then the workspace.
  - The modal answers with the function Edit's own rows come from,
    `getWorkspaceCapabilities`, given Edit's context and the modal's selection
    and history. The other menus stay as they are.
  - It stays out of `useWorkspaceCapabilities`, which the web's menu bar reads
    too: behind the modal, that bar would grow a Crease Pattern menu.
- **What is chosen goes to the modal,** by the route above. A command that is
  neither the modal's nor one of the app's own (Save, Print, Settings, About and
  the exports) is refused.
- **With another dialog over the modal, nothing acts.** Settings answers no
  command, so today Edit › Delete would ask to delete the selected Diagram step
  behind both. Cut, Copy, Paste, Delete, Select All, Deselect All and Select By
  Index join the refused list, for every dialog.

**A test holds the two together.** It walks all 178 commands of Edit's three
scopes, 60 of which have a default key, through the modal's handlers. Each
must be answered, or be on a short list of those left out, with the reason. A
command added to Edit later fails the test until someone decides.

#### On a phone (boards PhoneMain, PhoneTools, PhoneView, PhoneMore, PhoneBlocked, PhoneEmpty, PhoneDiscard)

Zach, 2026-12-22: "can you design for mobile as well?" The modal opens on a
phone and is laid out the way Edit lays itself out there. "A phone" is
`isPhoneLayout`, the predicate every piece of phone chrome uses: a coarse
pointer, and a shorter side of 600px or less.

- **The frame** is `ModalFrame`'s own phone layout. At 720px wide or less it
  fills the screen, with no border or radius.
  - The bar is one line: the title, the step and the close button (44×44).
    The title truncates first. The first board wrapped Import CP…, Grid, Grid
    size and Snapping onto two more lines. Zach, 2026-12-22: "on phone all
    this crap in the header shoud just be in a view button next to tools that
    pops out on the right hand side, like in edit".
  - In a 390×844 viewport (the boards) that is a 53px bar, 730px of canvas
    and a 61px footer. On a 390×844 iPhone, Safari's own bars leave roughly
    545–635px of canvas. Installed from the home screen the page has the
    whole screen, and the frame keeps clear of the safe areas (about 47px at
    the top and 34px at the bottom), which leaves about 650px.
  - A landscape phone (844×390) has the phone layout but not the full-screen
    frame, because the frame's rule is the width. That leaves about 243px of
    canvas (D22).
- **No rail**, as in Edit on a phone:
  - **A pill row** 12px in from the canvas's top-right corner, in Edit's
    order: Undo, Redo, Tools, which wears the current tool's glyph, and View.
    The pills are the modal's own: Edit's row is shell chrome, under the modal
    (`WorkspaceShell.tsx:479-486`).
    - The lane (`CanvasPillLane`) is the first in-flow child of a plain
      `position: relative` block that wraps the canvas. Its CSS is written
      for the shell's grid (`grid-row: 2`, `theme.css:5801-5813`), so it must
      not sit in `.cp-panel__viewport`, the frame's fill body or any other
      grid, nor in a row flex container: there the pills land below the
      canvas, halfway down it, or off its left edge. If the canvas has to be
      one of those, the lane needs a rule (D14).
    - Undo and Redo read the modal's history, as the Layer order dialog's
      buttons do (`LayerOrderConstraintList.tsx:96-139`). `CanvasHistoryPills`
      takes no props today and dispatches Edit's menu actions, so it becomes
      props-driven: the shell passes Edit's binding (`useCanvasHistoryPills`),
      the modal its own history.
    - Tools is `ToolsTriggerButton` with a trigger hook of the modal's own,
      because `useCpToolsTrigger` answers only in Edit
      (`useCpToolsTrigger.ts:38-46`). With no pattern there is no Tools pill,
      as in Edit (`useCpToolsTrigger.ts:43`), and no View pill, which would
      have nothing to be about.
    - View is Edit's own pill. Today it is built into the drawer
      (`WorkspaceViewDrawer.tsx:99-113`); it comes out as a component both use
      (3.8). It then wears `canvas-pill`, as the other pills do, in place of a
      class of its own that shares that rule (`theme.css:5846-5847`), so no
      rule is added.
  - **The Tools sheet** is Edit's (`CpToolPickerSheet`): 346px wide from the
    left, with the Add-to-selection latch in its modes row.
    - It lists the modal's tools (D16). Today it lists every rail group, and
      its Favorites section looks favourites up in the whole catalogue
      (`CpToolPickerSheet.tsx:86`, `cpToolFavorites.ts:123-129`), so both
      take the modal's catalogue as a filter. A drag in the filtered
      Favorites list maps its index to the stored list's before it moves
      (`lib/toolFavorites.ts:127-137` indexes the whole list).
    - It renders in the frame's layer (above), never beside its trigger, as
      Edit renders it: inside the lane it would take the lane's `pointer-events: none`
      and its z 900 (`CpToolsTrigger.tsx:57-68`). It does not go through
      `SheetPortal`: the sheet layer sits under every modal, outside its
      focus trap and its Escape (`SheetLayer.tsx:5-34`,
      `useModalDialog.ts:100-106`).
    - While it is open it is the topmost dialog, and Escape closes the sheet
      first. The frame's focus pull and Tab wrap would stand down until it
      closes (`useModalDialog.ts:100-106, 162`), and Tab could walk out to the
      page behind, so the frame has to count a sheet in its layer as its own
      (1.3). The editor's keys keep working, as
      Edit's do with a sheet open ("Keys", above).
  - **The View sheet** (board PhoneView) is Edit's View drawer: from the
    right, `min(340px, 88vw)` wide, titled "View options", with a 44px close
    button. It has no Properties tab: v0 has no canvas objects.
    - **Import CP…** comes first, in a row of its own, as Add to selection
      does in the Tools sheet. A press opens the file picker, which a browser
      allows only inside the press, and closes the sheet, as picking a tool
      closes the Tools sheet.
    - **Edit's view rows** follow: Grid, Grid size, More grid settings, Fold
      angle style, Fold angle labels, Snapping, Line style, Line width, Aux
      lines, Aux line width and Point size. They are Edit's own
      `CpViewControlsPanel`, reading the controller (section 2) instead of
      Edit's store.
      That is more than the four things the bar held, because it is the same
      panel. Its two foldability rows stay out: nothing hides the errors
      (section 5).
    - **It shows on every touch device,** tablets included, because that is
      Edit's rule for its View pill (`useIsCoarsePointerSurface`). So on touch
      the bar is one line at any width.
    - It renders where the Tools sheet does, and for the same reasons.
  - **The favourites bar** is Edit's phone bar (`ViewportToolbar` with
    `phoneViewControls="collapsed"`, and `useCpFavoriteToolbarGroup`). It
    holds the first five favourites the modal offers, then "…". The list is
    app-wide, but `useCpFavoriteToolbarGroup` takes the same filter as the
    sheet, so a user who starred a tool v0 leaves out sees a different bar
    than in Edit. The "…" menu's groups are the modal's own: Edit builds its
    list, Fold and Properties… among them, in
    `CreasePatternPanel.tsx:2877-2958`, so `ViewportToolbar` needs no change.
    v0 folds nothing, and Properties… opens a drawer of Edit's
    (`requestSidePane('cp-properties')`).
  - **The tool window** sits 12px in from the right (`inside`, as on
    desktop) and steps over the favourites bar. On touch it carries "Cancel
    this step", the on-screen form of Escape's tool rungs, so the modal mounts
    `CpContextToolPanel` as Edit does, with the props it gains above. On a
    phone the modal also passes `height="capped"`, as Fold's windows do
    (`FoldToolWindow.tsx:237`): in landscape a window at the default cap,
    stepped over the bar, would reach above the canvas into the title bar.
    It starts open and shares Edit's collapse key, as Edit's does.
- **The foldability panel** is top right, as in Edit, and comes with Edit's
  touch rule, which drops it below the pill row
  (`CpDiagnosticHud.module.css:182-196`). Open, it is 358px wide. In landscape
  its open list runs past the canvas (D22).
- **The empty state** (board PhoneEmpty) is the desktop one: the drop zone,
  which already reads "or tap to browse" on touch, and "Start with a blank
  square". Undo and Redo are inert. The Tools and View pills, the favourites
  bar and the tool window wait for a pattern. The disabled Add step's reason is
  a tooltip, which a finger never sees. Here the screen is the reason: the
  drop zone and the blank square are the ways in.
- **Import CP…** opens files the way the drop zone does, with `mimeTypes:
  ['application/octet-stream']`; otherwise an iPhone greys out `.cp` files
  (`FoldImportPicker.tsx:68-103`).
- **The discard question** (board PhoneDiscard) is the app's confirm card,
  360px wide and centred, with "Keep editing" focused. No ring shows: the
  ring is `:focus-visible` only, and focus a script moves after a tap is
  not. Nothing new.
- **Back.** Today Back goes to the previous workspace or the start screen:
  `workspaceUrlSync` pushes a history entry per workspace
  (`routing/workspaceUrlSync.ts:27-35`). Nothing closes a modal when the
  route changes unless it opts in. So the modal closes when the route or the
  workspace leaves the Diagram, as the Layer order dialog does
  (`useClosedWhenLeft`, moved out of `LayerOrderDialogMount.tsx` into a
  shared hook). Otherwise it would stay open over Edit, with Edit's canvas
  mounting under it (section 3). Asking first while the pattern has
  changed, and what Back should do on a phone, is D23.
- **Leaving the page.** On a phone, closing the tab or losing it in the
  background can drop the draft with no question: mobile browsers do not
  reliably fire `beforeunload`. v0 accepts this, as the app already does for
  the project.
- **Tablets** get the desktop boards at touch size, with the one-line bar and
  the View sheet. From 721px wide the frame is a window, with Edit's 200px
  touch rail and the latch in its header, 44px controls, and pills of its own
  for Undo, Redo and View, as Edit shows them on touch. From 601 to 720px wide
  on touch (an unfolded foldable, half of a large iPad in Split View), the
  frame is full screen, and the rail is Edit's narrow touch rail, 152px with
  three columns.

### 5. Checks, and the gate the opener sets

- **Same kernel, same verdicts.** `CheckCamv` runs on the private handle, with
  the same 1e-6° Kawasaki tolerance. Per session the modal needs:
  - the 120 ms debounce;
  - a revision of its own, moved by every change to the pattern: a command, the
    grid, an import, undo and redo. Edit's `oristudioCpRevision` would not do,
    because undo, redo and a grid change leave it as it was; Edit compares the
    snapshot object instead (`projectSlice.ts:3051-3055`);
  - its own result state, which can also say that the check failed. The active
    finding is cleared on every change, as in Edit, so a finding's id never
    outlives its result.
- **The gate reads the background check only.** The panel also lists what a check
  run by hand found (`visibleEntries.ts:115-145`), and that must not block.
- **The gate**, `checkGate.ts`, is pure and tested:
  - `evaluateCpCheckGate(check, revision, policy, suppression?)` returns
    `'ok' | 'warn' | 'blocked' | 'checking'`. It gives no reasons: the panel
    lists the findings, and nothing else would read them.
  - `CpGateKey` is `numberOfFolds | maekawa | kawasaki | bigLittleBig |
    vertexClosure | interiorBorder | undecided | unexamined`.
  - `CpGateAction` is `block | warn | ignore`.
  - A result for an older revision counts as `checking`.
  - **An entry's keys** are `cpDiagnosticCheckClasses(entry)`, plus
    `numberOfFolds` for NumberOfFolds, `interiorBorder` for InteriorBorder,
    and `undecided` or `unexamined` from `cpDiagnosticClass` for info entries:

    | Key | Kernel rules |
    |---|---|
    | `numberOfFolds` | NumberOfFolds (colour Unknown = edge lines) |
    | `maekawa` | Maekawa (Unknown = edge lines); Angles or BigLittleBig carrying NotEnoughMountain, NotEnoughValley or Equal |
    | `kawasaki` | Angles |
    | `bigLittleBig` | BigLittleBig |
    | `vertexClosure` | Closure, ClosureUnreachable, Rigid, SelfIntersection |
    | `interiorBorder` | InteriorBorder (a warning) |
    | `undecided` | Undecided, UndecidedChoice |
    | `unexamined` | UnsplitJunction, NotEnoughCreases, TooManyUnknowns, NoUniqueAnswer |

  - An entry takes the strictest action among its keys: block, then warn,
    then ignore. The suppression argument is applied first, through
    `partitionCpDiagnosticsBySuppression` (`checkSuppression.ts:248`), as the
    pre-fold check (`creasePatternSlice.ts:2401-2476`) does.
  - **A rule with no key falls back on its severity:** error blocks, warning
    warns, anything else counts as unexamined. A test iterates
    `FOLDABILITY_RULES` and `SPATIAL_RULES` and fails on any rule without a
    key but `None`, which is no fault. So a new or renamed kernel rule breaks a
    test instead of the gate guessing, and an unknown error still blocks.
  - A second test: the Blocked board's circle (Angles with
    NotEnoughMountain) under `{ kawasaki: warn, maekawa: block }` is blocked.
- **Diagram's v0 policy.** Zach, 2026-12-22: "lets just always block on
  foldability errors for now".
  - **Block, whatever the step shows:** number of folds, Maekawa, Kawasaki,
    big-little-big, vertex closure. A stray E line inside the sheet blocks
    through `numberOfFolds` and `maekawa`.
  - **Warn:** interior border, and a check that fails to run.
  - **Ignore:** undecided and unexamined vertices. The Type segment keeps U:
    a vertex with a U line is unexamined, and the panel says so as Edit's
    does ("3 vertices not checked", `hudStatus.ts:245-252`) without blocking.
  - The panel's error count is `countCpDiagnostics(visible).error`
    (`severity.ts:72`), not the number of markers.
- **On the empty state the modal blocks the button itself:** "Import a pattern
  or start with a blank square first", naming the two controls on screen (board
  Empty).
- **The opener can add conditions of its own,** asked once there is a pattern.
  Diagram adds the sheet count, which also blocks:
  - no sheet, because its border was erased or the file has none: "No sheet of
    paper was found: the pattern needs a closed border", which is what
    importing several patterns says too (D21). The tools stay live, or the
    border could not be drawn again;
  - two or more: "A step shows one sheet of paper: delete the others".
- **On screen** (boards Main, Blocked, BlockedList). Zach, 2026-12-22, of the
  first board's list of errors: "can you just use the same foldability ui in
  the top left instead of this"; and later that day: "foldability should be
  top right, i misspoke earlier".
  - The markers are drawn on the canvas as in Edit.
  - **Edit's foldability panel** (`CpDiagnosticHud`), unchanged, sits where
    Edit has it: the canvas's top-right corner, 16px in. Closed, it reads
    "3 Foldability Errors" with a chevron; open, it lists each error with its
    glyph, and a row makes its finding the active one and frames it, as in
    Edit. A clean pattern shows no panel, as in Edit (board Main). The
    headline is the HUD's own string (`diagnosticHudStatusForEntries` with
    `issueOnly`, as Edit's overlay uses it), so the singular "1 Foldability
    Error", the ", 1 Warning" suffix and all 8 locales come with it.
  - Edit's lane rule (`hudPlacement.ts`) drops the panel below the status
    readout on a narrow pane. The modal has no readout, so it does not apply.
  - **No switch hides them.** Edit's "Foldability issues" switch empties the
    panel and the markers; the modal does not offer it (section 4), because
    here the panel is the only place that says why the commit button is
    disabled.
  - **The commit button is one element, never natively disabled.** Blocked,
    it is `aria-disabled` with the tooltip "Fix the foldability errors to add
    this step" (on "Apply": "…to apply this pattern"), and `aria-describedby`
    points at the panel's headline. On touch, a press on it opens the panel's
    list: its `onClick` still runs while `aria-disabled`. Blocked by anything
    else, the tooltip is that reason, and `aria-describedby` points at a
    visually hidden copy of it. The footer has nothing else.
  - **Checking** (the 120 ms debounce after every edit): the button and the
    panel keep the last verdict, so nothing flickers. A press while checking
    waits for the result, then commits or refuses.
  - **Warn:** the panel shows the warning in the HUD's warning tone ("1
    Foldability Warning"), and the button stays live. A check that fails to
    run shows one line in the same place, "The foldability check couldn’t
    run", and the button stays live.
- **The panel is reused, not copied:**
  - The markers, glyphs, messages and severity helpers are pure.
  - `CpDiagnosticHud` takes no props, and `useCpDiagnosticList` reads Edit's
    store in one place (`useCpDiagnosticList.ts:46-60`). It reads the
    controller instead (section 2), so one panel serves both screens.
  - A row today calls `setOristudioCpActiveDiagnostic`, which frames the
    finding through Edit's store and the global camera
    (`frameActiveCpDiagnostic`). That becomes a verb of the controller, so a
    row in the modal frames on the modal's own camera.
  - The disclosure comes with it: the headline is a button with
    `aria-expanded`, the list follows it as a `role="group"` labelled with the
    count and announced politely, and rows are buttons marked `data-active`.
    They are about 29px tall on touch too, as in Edit (D24).
  - The modal opens and closes it from outside: Escape closes the list and puts
    focus back on the headline, a press on the blocked button opens it on
    touch, and `aria-describedby` names the headline. Today that is state of the
    panel's own (`CpDiagnosticHud.tsx:101`).

#### What an opener passes

The modal knows nothing about steps. The Diagram, and any place after it, opens
it through one door, `cp-editor/cpEditorGateway.ts` (new), built like the Layer
order dialog's (`layerOrderDialogGateway.ts`): every opening answers, and none
rejects.

```ts
openCpEditor(request: CpEditorRequest): Promise<
  | 'committed' | 'unchanged' | 'cancelled'
  /** Another one is open. */
  | 'busy'
  /** Its engine did not start, or Edit's canvas is on screen. The user has been told. */
  | 'unavailable'
>;

interface CpEditorRequest {
  /** For analytics only (section 9). */
  readonly surface: 'diagram';
  /** The title bar: "Draw pattern", then "Step 7". */
  readonly title: string;
  readonly subject?: string;
  readonly start:
    | { readonly kind: 'empty' }
    | {
        /** The pattern before this one, or the step's own. Analytics keeps which. */
        readonly kind: 'previous' | 'step';
        /** Or a function that fetches it, when it is not at hand: the modal opens and waits. */
        readonly document:
          | OristudioCpDocumentSnapshot
          | (() => Promise<OristudioCpDocumentSnapshot>);
        /** "from step 6", shown until a file takes the pattern's place. */
        readonly byline?: string;
      };
  /** "Add step", or "Apply". */
  readonly commitLabel: string;
  /** The discard question: "Your changes to this pattern aren’t in the diagram yet. …" */
  readonly discardMessage: string;
  readonly gate: {
    /** What each kind of finding does to the commit button, and a check that did not run. */
    readonly checks: Record<CpGateKey | 'checkFailed', CpGateAction>;
    /** The button's tooltip while they block: "Fix the foldability errors to add this step". */
    readonly blockedReason: string;
    /** A condition of the opener's own, once there is a pattern: why it is disabled, or null. */
    condition?(sheets: CpSheetIndex): string | null;
  };
  /** Runs with the modal still open, so a refusal loses nothing. `instead`: the way it then named. */
  commit(draft: CpEditorDraft, signal: AbortSignal, instead: boolean): Promise<CpEditorCommit>;
  returnFocus(): HTMLElement | null;
}

interface CpEditorDraft {
  readonly document: OristudioCpDocumentSnapshot;
  readonly sheets: CpSheetIndex;
  readonly changed: boolean;
  /** Runs on the modal's engine: a picture asks it for the sheet's own faces. */
  withKernel<T>(work: (client: CpClient) => Promise<T>): Promise<T>;
}

type CpEditorCommit =
  | { readonly status: 'committed' | 'unchanged' | 'stopped' }
  | {
      readonly status: 'refused' | 'failed';
      readonly title: string;
      readonly detail?: string;
      /** The name of another way to land it: "Add as crease pattern". */
      readonly instead?: string;
    };
```

- **A pattern that has to be fetched.** The modal has to open in the press
  itself, or the menu row cannot hand it the focus
  (`DiagramImportMenu.tsx:63-66`, `ActionMenu.tsx:14-19`). But a linked step's
  sheet is cut out of Edit's document, and which lines are on it may first have
  to be asked of Edit's kernel (`cpSheetIndex.ts:41`). So `document` may be a
  function. The modal opens at once and waits: Cancel works, and the rest is
  off. If the pattern cannot be had, it shows the empty state and says why.
- `committed` and `unchanged` close the modal. The other three leave it open
  with the drawing as it was, and the footer says what happened (section 6,
  "The commit's states").
- Nothing can take the opener away meanwhile. Commands that act on the project
  behind are refused (section 4), and so is a project opened from Finder
  (`useTauriOpenedFiles.ts:34-39`). Only Back leaves, and it asks first (D23).

### 6. Storage: the step owns its pattern (boards Edit, OwnedStepPane, OwnedStepMenu)

Everything such a step needs lives in the Diagram document. Edit's store and
kernel are never read or written for it.

**What is stored**

- **The pattern is a new asset kind**, `cp-document`, in the Diagram's
  `assets` table. It holds the kernel document snapshot as one JSON string,
  with two fingerprints of its one sheet beside it: one of its fold lines,
  which a folded picture keeps, and one of every drawn line, which a
  crease-pattern picture keeps (`captureCreases.ts:49-54`). Cyan3 lines make
  the two differ, and one pattern can serve steps shown both ways.
  - **It is normalised as it is stored,** with the keys in one fixed order, so
    one pattern has one text. This is new code: Edit's `.osf` stores a snapshot
    as it is given (`nativeProjectFile.ts:923`).
    - Kept: the lines, aux lines, circles, points and grid.
    - Left out: the selection, the active flags, `operation_frame`, the title
      (where an imported file's name would sit), text labels (D27) and
      `metadata`. The metadata alone can be as large as the file: a FOLD import
      keeps its whole source there (`crates/oristudio-cp/src/io/fold.rs:148-151`),
      and an `.ori` file its camera and settings.
  - **It is read on first use,** not when the file opens, and then kept. The
    reader drops lines with a coordinate that is not a number, as the `.osf`
    reader does (`creasePatternDocumentField`, `nativeProjectFile.ts:1170`,
    private today).
  - The existing `crease-pattern` asset cannot hold it. That asset is a
    thumbnail fitted to a 1000-unit box and cut at 20,000 strokes
    (`diagramDocument.ts:1603-1627`, `sheetThumbnail.ts:132`).
  - It has a size cap, as `DEFOX_SNAPSHOT_MAX` caps Defox snapshots
    (`diagramFile.ts:1421`), but sized from the external corpus. A stored
    snapshot takes about 180–220 bytes a line, three to four times a `.cp`,
    so Defox's 2 MiB would hold only about 9,500–11,500 lines and refuse
    large designs that a user can draw today. Start at 8 MiB, about
    38,000–46,000 lines. The largest of the 484 real designs kept locally has
    9,396 lines and takes 1.8 MB (measured 2026-12-22).
  - Every edited step stores a whole pattern, so a long diagram grows: 40
    separately edited steps of a 1,000-line pattern are about 8 MB of project,
    and of a 10,000-line one about 80 MB. A smaller form would be a second
    format to keep for ever, so v0 keeps the plain one.
  - Ids stay random. A commit reuses an existing asset only when the text is
    identical, compared as a string, so an unchanged pattern adds nothing. A
    hash used as the id could collide; this cannot.
  - **Copy-on-write.** A changed pattern is always a new asset. A duplicated
    step shares its asset until one of the two is edited, and that edit
    changes only that step.
- **The step's source stays `kind: 'cp'` and gains `pattern: <asset id>`.**
  Its scope is the pattern's one sheet, `{ kind: 'segment', region }`, built
  as `prepareCp.ts:93` builds it. Its fingerprint and thumbnail are real
  values.
  - *Why not a new source kind?* An older build drops the picture of a source
    kind it does not know (`diagramFile.ts:1547-1568`, `:1275-1276`). Given a
    `cp` source with a key it does not know, it keeps the picture and locks the
    step (`:1340-1352`). About 50 of this build's 61 `kind === 'cp'` checks
    also keep working unchanged.
  - *The cost:* a check that reads Edit would treat an owned step as linked.
    Every such read goes behind one seam (below), and a test fails on any new
    Edit read under `diagram/` or in the Diagram's store code
    (`store/workspaceStore/diagram*.ts`), where the import's commit lives.
- **One sheet per step**, the rule Defox import already follows. A pattern
  with no closed border, or with two sheets, cannot be committed, and the gate
  says why. A blank square is one sheet, and the kernel folds it, front and back
  (tried on 2026-12-22).

**Two traps in today's code**

- `isPictureAsset` is a negative test (`kind !== 'crease-pattern'`,
  `diagramDocument.ts:1645-1647`), so it would call the new asset a picture.
  Make it a positive test: `svg` or `raster`.
- `withReferencedAssets` (`diagramDocument.ts:3296-3321`) prunes any known
  asset that no step's picture names. It must keep every asset that a
  source's `pattern` names. Saving prunes through it too: `writeDiagram`
  (`diagramFile.ts:598`) and the save-size count
  (`projectDocuments.ts:102-105`). Missing the key there would silently drop
  every owned pattern on save, so save-and-reopen is a required test.

**Reading and writing**

- `DiagramCpSource` gains `pattern?`, and `SOURCE_KEYS.cp` and `readCpSource`
  read it. Without the key, this build would lock its own steps.
- `ASSET_KEYS` gains the new kind, with a reader and a writer.
- A `pattern` whose asset is gone is kept, and the step reads "Pattern
  missing". Dropped, the step would quietly become one linked to Edit.
- Two places rebuild a source and must carry `pattern` across: `captureStep`'s
  `source()` (`captureFolded.ts:701-790`) and Pose's `linkedSource`
  (`poseController.ts:1820-1848`).
- Undo's 64 MB cap and the save notice already count assets.

**Older builds** read the source, lock the step, keep its picture and carry the
asset untouched. They cannot edit or refresh the step.

**Status needs no kernel:**

- the asset is gone: `missing`;
- the source's fingerprint matches the asset's fingerprint for the way the
  step is shown: `current`;
- the two were made by different rules (`fingerprintRule`,
  `regionIdentity.ts:55-59`): `current` too. A later build that changes the
  rule must not put every owned step out of date, and links already compare
  this way (`regionCreases.ts:153-165`);
- otherwise `stale`, which only an edited pattern without a new picture can
  be (a part-folded Simulated step, below).

The rules for steps behind on lighting or x-ray creases stay in `refreshKind`.
A change in Edit never makes an owned step out of date, because Edit has
nothing to do with it.

**Making its pictures without Edit**

Painting a picture reads only what the step stores, the assets and the style.
Making one reads Edit: capture, status, Refresh, Pose, the layer order dialog
and the verb gates. Counted by call site, 74 lines in 13 files read Edit and
have to go through one object, the pattern source (step 4.1 has its shape).
Five more files read Edit on purpose and stay: three for References, the title
block's list of sheets, and the import until step 7.1. Two only watch Edit's
document for a change (`stepSolutionCursor.ts:156-160`,
`slices/diagramSlice.ts:183`).

- **A pattern source.** For a linked step it is Edit's, which is today's code
  moved behind it. For an owned step it is the step's own. These take it:
  - the captures (`diagramCapture.ts`), the Refresh queue and Pose;
  - the layer order dialog, and Copy view, which folds the other step again
    (`stepViewModels.ts:196-231`);
  - the live Simulated view, the x-ray's standing, `stepSheetNow`, the link
    status hook and the verb gates.
- **A capture's request names the pattern,** as the step's asset or as Edit's.
  It cannot be read off the step: Link Pattern… on an owned step captures from
  Edit while the step still names its own pattern, and a new step is not in
  the diagram yet.
- **The paper-faces backfill skips owned steps.** It compares a step with
  Edit's sheets (`diagramZoom.ts:60-90`), and an owned step is stored with its
  faces from the start.
- **A crease pattern needs no fold.** Shown as a crease pattern, a step is
  captured with no call to the kernel but its sheet's holes
  (`captureFolded.ts:762-769`). So storage, and a drawn step shown as its
  crease pattern, need neither the source nor an engine of their own.
- **Edit's sheet helpers never touch an owned pattern.** `ensureCpSheetIndex`
  and `ensureCpSheet*Artifacts` fetch from Edit's handle, whatever document
  they are given (`cpSheetIndex.ts:41`, `cpSheetArtifacts.ts:68,169`). An
  owned pattern would get Edit's sheets, cached under its own fingerprint.
  Owned artifacts come from `exportFoldLines(handle, lineIds)` and the pure
  `sheetArtifactsFromFold`, as `dataset/datasetKernel.ts:80-96` already does.
- **Held face.** An owned step has no held spots (`NO_HELD_SPOTS`), like an
  imported file (`prepareCp.ts:114-115`), so Auto holds the middle of the
  paper. Pose's per-step Hold still is unchanged.
- **Simulated draws aux lines on the paper.** Whether they are built in as
  facets is a switch of Edit's (`selectCpAuxLinesAreFacets`), and a step that
  is separate must not change with it.
- **The seam changes no picture,** and neither the diagram corpus nor today's
  tests can prove it. The corpus calls the capture itself, on a kernel of its
  own (`dataset/datasetCapture.ts:86-106`), so it never runs the code the seam
  moves, and the store's capture tests stub the kernel. So step 4.1 starts with
  a test that captures through the store with the real one. Pose and Simulated
  need a GPU, and get a pass in the browser.

**Kernel sessions**

- **The modal** holds one task session for as long as it is open.
- **The commit never folds on the modal's session.** Stopping a fold closes
  the session it runs on, and the draft would go with it. Only a crease
  pattern, which folds nothing, is captured there.
- **One-off work on an owned step** opens a session for each run: the
  commit's fold, Refresh, Refresh all, and opening the layer order dialog.
  Each run loads the snapshot, captures and closes, as `prepareCp.ts` does.
  Refresh all loads each step into the one session in turn and frees each
  step's handle. A fold that fails or times out closes the session
  (`cpTaskSession.ts:111-114`); the next step opens a new one, as
  `prepareCp.ts:97-101` does.
- **Stop closes the session.** A task session's fold run id is always 1, and
  a stopped session is never reused (`cpTaskSession.ts:21-37`). The kernel
  matches a stop by run id, so a reused session would stop every later fold.
- **`CpTaskSession` gains a no-timeout mode** for folds the user can stop.
  Today `run()` closes the session after 30 s. `Infinity` is no fix, because
  `setTimeout` treats it as 0.
- **Pose on an owned step** holds one session while it is open, with its own
  folded-figure handle registry.
  - Today's registry frees every handle through Edit's kernel
    (`foldedFigureHandles.ts:81-86`, bound at `creasePatternSlice.ts:505-511`),
    so a private handle in it would be freed, by number, in Edit.
  - `CaptureSessionDeps` is already injected, so this is a change to its
    dependencies, not a rewrite.
- **Desktop allowed 4 task sessions,** shared with import and the title block.
  The limit is 8 now (`cp_engine.rs:42`), so a step stays open in Pose or
  Annotate behind the modal: Pose's session, the modal, its commit's fold, a
  Refresh all still running and a title-block upload make five.
- **Edit's events stop reaching owned work.** Today, Edit replacing its
  document, Edit's undo, and Edit's engine loss all end Diagram work
  (`useDiagramLinkedPose.ts:266-275`, `captureQueue.ts:128-130`). Owned work
  listens for its own session failing instead.

**Committing**

- **One undo entry** holds the asset, the source and the picture. Edit's
  history gets nothing.
- **The capture comes first,** then one commit. No capture verb of today's can
  make a step: each needs the step in the diagram already and Edit's pattern
  open (`diagramCapture.ts:283-314`).
- **A new step** lands where the Add step anchor pointed when the modal
  opened; the anchor is checked again at commit.
  - It is shown the way the nearest earlier step is shown
    (`nearestEarlierShowAs`, else the last linked step's way).
  - That rule, the default spread and the pose it carries on from all look the
    step up in a diagram. So the step is placed in a copy of the diagram in
    memory first, and they are asked about that copy.
  - It gets a new link's hold.
  - It lands even when its pattern is still the one it opened on, and then
    shares that step's asset. That is how "the next step starts here" looks
    before its first crease.
- **Edit Pattern…** replaces that step's pattern.
  - If nothing changed, there is no undo entry.
  - If it changed: a new asset, and a new capture in the step's current Show
    as. The step's layer order is dropped, because it described the old lines,
    and the toast a relink shows today says so ("…was for its old pattern, so
    it was removed. Undo brings it back.").
  - The step's annotations stay, and later steps do not change.
- **When the picture cannot be made:**
  - **The pattern does not fold the way the step shows it.** The modal stays
    open with the reason beside its button, in the existing words ("This
    pattern doesn't fold" and the reason). It offers "Add as crease pattern",
    or "Apply as crease pattern" where the button says Apply. That is one more
    press of the same commit, so it has its spinner, its Stop and its focus.
  - **Simulated beyond 0% needs Pose,** and so does a saved Defox view. Only
    Edit Pattern… meets this, because a new step is captured at 0%. The step
    keeps its old picture, reads "Out of date" and asks for Pose Again, as
    linked steps do today.
  - **A timeout or a lost engine.** The modal stays open with the error, and
    the draft is intact. A fold that failed so offers the crease pattern too.
- **The commit's states** (D3), all in the footer, so neither Cancel nor the
  commit button moves:
  - **Capturing:** the button shows progress and keeps focus
    (`aria-disabled`, like ActionList's waiting row): the app's `Spinner`
    before its label. It is as wide at rest as with the spinner, so Cancel
    does not move. The canvas is read-only meanwhile, and Cancel or Escape
    stops the capture instead of closing.
  - **Refused:** the reason goes in a foot note left of the buttons, as
    `role="alert"`, as the Layer order dialog's refusal does: what happened,
    and under it why, together as high as a button, then "Add as crease
    pattern". Under the words, where `Notice` puts its actions, it would make
    the foot higher and move the buttons. On touch the note takes a line of its
    own above the buttons, as the Layer order dialog's does, with the action
    under its words. Focus stays on the commit button, and goes there from the
    action.
  - **Failed:** the error goes in the same place.
- **Unsaved work.** While the modal holds changes, `hasUnsavedWork`
  (`lib/unsavedWork.ts`) must say so. Otherwise closing the tab or the app
  loses the draft without a prompt.
  - Today it reads only `dirty`.
  - A pending-edit flush is the wrong tool: it commits, and the pattern may
    not fold yet.

**Not in v0, and what each costs the user:**

| Left out | What the user meets |
|---|---|
| Turning an Edit-linked step into one that owns its pattern | A diagram can mix both kinds of step |
| A pattern with two sheets | Delete one first |
| Starting from a Fold step, or from a linked step with Edit closed | The empty state: import once |
| Re-posing a part-folded Simulated step after a commit | Pose Again, one click |
| "Copy pattern to Edit" | Export a `.cp` and open it |
| Aux lines built in as facets on a Simulated step | They are drawn on the paper |

### 7. Where it opens from (boards AddStepMenu, EmptyStepCard, DiagramEmpty, EmptyStepPane, OwnedStepPane, OwnedStepMenu)

This section is a proposal, for agreeing. The quotes are Zach's calls.

**Making a step** (the commit button reads "Add step")

- **The Add step menu:** "Draw pattern…", right after "Link pattern…". It is
  never disabled for want of an Edit pattern.
  - It carries `opensDialog: true`, as From References… and From Fold… do:
    the modal mounts as the row is chosen, and takes the focus.
  - With one empty step selected it fills that step, and the button reads
    "Apply". Upload, Import steps…, From References… and From Fold… do the
    same (`diagramAddAnchor`, `diagramState.ts:222-228`); only Link pattern…
    always adds one.
- **The empty diagram:** "Draw a pattern…", after "Add step".

**Filling an empty step** (the commit button reads "Apply", because the step
exists already)

- **An empty step's card:** "Draw…", beside "Upload…". The card's buttons are
  out of the tab order (`tabIndex={-1}`), as today; the keyboard route is the
  Step pane.
- **An empty step's Step pane:** "Draw Pattern…", after "Upload Picture…".
- **An empty step opened in its detail view:** "Draw Pattern…", after its
  "Upload Picture…" button (`DiagramStepDetail.tsx:528-561`).
- The first two are a new `draw-pattern` action in `diagramActions.ts`. It goes right
  after `upload-picture` in the empty step's first list, so the card menu and
  the pane agree. It goes in the same place in `WAYS_IN`
  (`DiagramStepPicture.tsx:52-57`).

**Where focus goes afterwards**

- After Add step or Apply, focus goes to that step's card
  (`[role="option"][data-step-id]`, as `stepCard` finds it). When the modal was
  opened from the Step pane, focus goes to the pane's Picture actions instead:
  ActionList writes `data-action`, so focus can find its way back.
- After Cancel, focus goes back to the opener, or to the step's card if the
  opener is gone.
- `useModalDialog` can only return focus to an element it was given as it
  mounted (`useModalDialog.ts:115-120`), and a new step's card does not exist
  yet. So `returnFocus` takes a function too, asked as the dialog closes. In
  the Pages view a new step is laid out a moment later, so there the opener
  gets the focus.

**A step that owns its pattern**

Zach, 2026-12-22, of the card menu: "i think edit pattern should be a root
level item here. And there should be a new icon in top right of the card next
to annotate and pose if the step is crease pattern".

- **The card's icons** (board OwnedStepMenu): a new Edit Pattern icon, left
  of Adjust Pose, so the hover row reads Edit Pattern, Adjust Pose, Annotate,
  Delete Step.
  - The icons are anchored to the card's right edge, so none of today's icons
    moves on any card. The order reads pattern, pose, annotate.
  - "If the step is crease pattern" is read as a step that owns its pattern,
    whatever Show as says: that is what the icon opens. A linked step keeps
    Open in Edit in its menu and gets no icon.
  - Hidden on a locked step ("Made with a newer Ori Studio"), as Adjust Pose
    and Annotate are (`DiagramStepCard.tsx:259-273`).
- **The card menu:** "Edit Pattern…" leads the top group: Edit Pattern…,
  Adjust Pose, Annotate, Duplicate Step, Show As ›. It is not repeated under
  Picture ›, which keeps:
  - Replace Picture…;
  - Link Pattern…, disabled while Edit has no pattern;
  - Refresh Picture, disabled while the picture is current, with today's
    reason "Already shows its pattern as it is";
  - Export Picture… and Remove Picture.
- **The page inspector's header** shows Adjust Pose and Annotate as icons
  today (`DiagramPageStepInspector.tsx:71-72`). It gets Edit Pattern in the
  same place as the card, so the two agree.
- **The Step pane** (board OwnedStepPane):
  - Source reads "Its own pattern · Crease pattern"; the second half is how
    the step is shown.
  - The Pattern row keeps its thumbnail, and says nothing while the step is up
    to date. "Out of date", "Pattern missing" and "Checking…" stay: a
    part-folded step whose pattern was edited needs the first.
  - "Edit Pattern…" leads the pattern verbs, in the card's order: Edit
    Pattern…, Adjust Pose, Link Pattern…. There is no "Open in Edit".
  - "Relink Pattern…" becomes "Link Pattern…". It is disabled while Edit has
    no pattern, with the reason "Open a crease pattern in Edit to link it".
  - Refresh Picture is left out while the picture is current, as the pane
    already does for every step.
  - Show as and its Side row are today's (`DiagramStepShowAs`), unchanged.
- **Card chips** never say "Out of date" or "Pattern missing" because of a
  change in Edit.
- **The held-face hints.** Two name Edit: Auto's "Holds the same face as Edit"
  (`DiagramStepPose.tsx:278`) and Reset's "Hold the same face as Edit again"
  (`diagramStepHeldFaceActions.ts:99`). For an owned step they read "Holds the
  face at the middle of the paper" and "Hold the face at the middle of the
  paper again".

**On a phone** (boards PhoneCard, PhoneAddStep, PhoneStepDrawer,
PhoneDiagramEmpty)

Each entry point renders as it does on a computer, at the size its neighbours
have on touch:

- The card's Edit Pattern verb is 26×26 with a 14px icon, like Adjust Pose,
  Annotate and Delete Step beside it (`StepCard.module.css:176-188`; D24).
  Like theirs, its name is only a `title` on an `aria-hidden` button with no
  press-and-hold label, so on touch it is an unnamed icon. Its words are on
  the Step pane's row, and on the card menu's where that menu opens (below).
- The Add step menu's "Draw pattern…" is a 44px row, as every row of that
  menu is on touch.
- In the Settings drawer, the Step pane's "Edit Pattern…" leads the Picture
  rows. Those rows are 28px on touch (`ActionList.module.css:24-43`; D24).
- The empty diagram's buttons wrap: Add step and "Draw a pattern…" on one
  line, Import and Go to Edit on the next.
- The card menu opens on a long press only where the browser sends
  `contextmenu` for one (`DiagramPanel.tsx:261-263`), and Safari does not. Held
  for 1.2 seconds on an iPad (Simulator, iPadOS 17.2, 2026-12-22), a card was
  only selected; a bare test page got `touchstart`, `pointerup`, `touchend` and
  a click. A newer iOS is not checked yet.
  - So an iPhone reaches Edit Pattern… through the card's verb and the Step
    pane, and today has no way to the card's menu, for any of its verbs.
  - Opening these menus from a finger held still is a fix of its own, outside
    this plan. `canvas-context-menus.md:239` says Safari sends the event.

**Words and icon**

- **The icon.** Zach, 2026-12-22: "the icon should be a crease pattern (like
  idk a bird base or preliminary base with an pencil next to it / over it or
  something)". It is the preliminary base. Zach, 2026-12-22: "preliminary
  base definitely the right icon". Board Icon draws it at every size it is
  used.
  - It is a new `DrawPatternIcon` in `components/ui/`, drawn like
    `SolveFoldAnglesIcon` (lucide's 24 grid, `currentColor`, round caps and
    joins) but written as `forwardRef<SVGSVGElement, LucideProps>`, which
    makes it a `LucideIcon`. It has to be one: the slots it goes in are typed
    `LucideIcon` (`DIAGRAM_ACTION_ICONS`, `ActionListItem.icon`, the page
    inspector's `CommandIcon`), and a plain function component such as
    `SolveFoldAnglesIcon` does not type-check there.
  - It shows a preliminary base's crease pattern. The square's edge is stroke
    2 with corner radius 1.5. Both diagonals and both midlines are stroke 1.5,
    the lighter weight `FoldFlatCreasesIcon` gives its creases.
  - A pencil lies along the diagonal that runs from the bottom-left corner,
    over the top-right corner. That crease stops at the pencil's tip, so the
    pencil reads as drawing it. The square's edge opens around the pencil, as
    lucide's `SquarePen` does.
  - It is one icon for one concept, `draw-pattern` and `edit-pattern`,
    wherever they appear with an icon:
    - the card's Edit Pattern icon and its Draw…;
    - the card menu's rows;
    - the Step pane's rows;
    - the empty diagram's Draw a pattern….

    `PenTool` stays Edit's mark, and `Link2` a link.
  - The Add step menu's Draw pattern… stays text-only, like its other eight
    rows. One icon in an `ActionMenu` gives every row a 16px slot and an 8px
    gap (`ActionMenu.tsx:44, 67`), so every label would move 24px right
    behind eight blank slots.
- **Title:** "Draw pattern" for a step without a pattern, and "Edit pattern"
  for a step that owns one. The detail is "Step {{number}}"
  (`panels:diagram.card.number`). It is followed by "from step {{number}}"
  only while the pattern still starts from that step's lines (section 4).
- **Commit button (D8):** "Add step" when the modal makes a step. "Apply" when
  it changes a step that exists: filling an empty step, or Edit Pattern….
  "Apply" is the Layer order dialog's word. The alternative names the step:
  "Add step after step {{number}}" and "Fill step {{number}}".

**Importing several patterns (D13)**

Zach, 2026-12-22: "the import flow if you import a bunch of crease patterns
should import them so they can be edited in modals individually, instead of
importing all the stuff into the edit workspace".

*Today.* Every way in opens one dialog:

- File › Import Diagram Steps…;
- Add step ▾ › Import steps…;
- the Import menus on an empty diagram and on an empty step;
- the Step pane's From File (CP, Defox)…;
- a drop.

Each sheet of each `.cp` becomes a step, folded flat or shown as its crease
pattern. The capture already works without Edit: one private task session and
no held spots (`prepareCp.ts:38-61, 114-115`). Only the commit touches Edit:

- it makes an Edit document if there is none;
- it appends every file to Edit's canvas (`appendDisjoint`);
- it writes Edit's document, history and selection;
- it records an undo pair across Edit and the Diagram.

Defox views go the same way.

*Owned instead:*

- **Each file** is loaded and its sheets indexed. Each sheet is cut out as a
  pattern of its own:
  - the file's snapshot, with `line_segments` replaced by that sheet's lines
    (`cpLinesByIds`) and their selection flags cleared, and without its circles,
    points and helper lines when the file holds several sheets;
  - plus every border line along the sheet's outline, clipped to it.

  The sheet index gives each whole line to the sheet that holds its midpoint
  (`crates/oristudio-cp/src/sheets.rs:397-430`). So a border line that
  overshoots its corner, or serves two sheets, belongs to none, and a plain
  cut reloads with no sheet. The verifier checked this on the kernel: a square
  whose left edge runs past its corner is one sheet whole, and none after a
  plain cut.

  The import loads the cut, requires exactly one sheet, captures from it and
  frees its handle. After a failed fold, the next sheet opens a new session,
  as today (`prepareCp.ts:97-101`).

  It captures as a Refresh does, with the sheet's holes. Today's import leaves
  them out (`prepareCp.ts:163-171`), so its crease-pattern picture would
  change on the first Refresh.
- **Each sheet gives one `cp-document` asset and one owned step** (section 6),
  with its region in the file's own coordinates. Identical cuts share one
  asset. Lines outside every sheet are left out, with one notice per file:
  "12 lines outside the paper were left out."
- **Defox** works the same way, one sheet per view, and the step keeps its
  saved view. A Defox view cannot be captured again
  (`captureFolded.ts:706-707`). So after Edit Pattern… the step lands out of
  date and asks for Pose, as Simulated steps do.
- **The commit** is one Diagram commit with no kernel call:
  - it adds the assets, reusing identical ones;
  - it places the steps (`placeImportedSteps`);
  - it makes one undo entry and selects the first step.

  Edit's document, revision and histories stay as they were. A change in Edit
  during the run no longer rejects the import; a change to the Diagram still
  does.
- **Refusals** get one row each, and the rest still commits:
  - a file with no sheet;
  - a sheet over the asset cap;
  - a cut that is not exactly one sheet.

*What goes:*

- Edit provisioning and its refusals, and the Edit half of the commit.
- Compound undo: `compoundImportTravel`, `compoundHistory.ts`, `compoundId`
  and their hooks.
- `diagramImportBusy` and its guards.
- The dialog's Edit layout (Columns, Gap and the preview) and its CSS, with
  `batchPlacement`. Its guard moves into `prepareCp.ts` first: it is what
  refuses an empty file, and one with a coordinate that is not a number.
- `countOristudioCpDocumentChange`.
- Optionally, the kernel's `append_disjoint`, with its session method, its
  wasm and Tauri bridges, the worker's and the Mac client's methods, its bench
  and its paragraph in `PORTING.md`. Only this import uses it, and it has no
  parity tie.

`implementation-plans/diagram-import-defox-and-batch.md` gets marked
superseded.

*Words*, in 8 locales:

- the dialog's description ("appended together to Edit") and "Adding to
  workspaces…";
- the no-sheet notice and the Defox "can't be linked" refusal;
- the new refusals and the outside-the-paper notice.

The Edit-only keys go. *Analytics* keeps the same event and enums;
`docs/analytics.md:399` is reworded.

*What the user gives up:* an imported pattern is no longer in Edit. So
References, Fold and Simulate cannot use it, and there is no Open in Edit.
Steps imported before this change stay linked to Edit, and nothing migrates
them (D12). D21 holds the details still to agree.

### 8. Opening on the previous pattern

Walk back from where the step lands, skipping turns, to the nearest step whose
lines can be had exactly:

- **A step that owns its pattern:** its stored snapshot.
- **An up-to-date `cp` step, with Edit's pattern open:** its sheet's lines,
  copied from Edit's document snapshot. Edit is read, never changed.
  `ensureCpSheetIndex` is safe here because the document is Edit's.
  - The sheet is cut out as the import cuts one (section 7, "Owned instead"),
    with its border lines clipped to it. A plain copy of its lines can open
    with no sheet at all.
  - Edit's circles, points and helper lines come along when its document holds
    one sheet. With several they stay behind: nothing says which sheet they
    belong to. Texts always stay behind (D27).
- **An out-of-date `cp` step:** Edit has only today's lines, not the ones its
  picture shows. See decision D6.
- **Skipped:**
  - uploads and empty steps;
  - References steps, which know only the final pattern;
  - Fold steps, in v0.

With nothing found, the modal opens on its empty state (board Empty): drop a
file, or "Start with a blank square".

- **The drop zone is `FoldImportPicker`'s drop button, reused.** It keeps the
  same dashed box, FileUp icon and words: "Drop a .cp, .fold, .ori or .orh
  file", then "or click to browse" ("or tap to browse" on touch). With two
  users it moves to `components/ui/` as a component of its own, and
  `FoldImportPicker` uses it from there.
- The drop zone takes focus when the modal opens.
- "Start with a blank square" is a secondary Button with no icon, under it:
  no icon means a blank sheet, and `Square` already means two other things.
  There is no "or" divider. Both sit centred in the canvas: the drop zone up
  to 420px wide (the canvas less 16px each side on a phone), the button under
  it at its own width.
- Until there is a sheet, the rail and the title bar's view tools are inert
  (section 4).

### 9. Analytics and words

- **Hand-placed events**, enums and bucketed numbers only. Both are named like
  `layer order dialog opened`:
  - `pattern editor opened`, with `surface` (`diagram`) and `start`
    (`previous | step | empty`). `step` means Edit Pattern… on a step that
    owns its pattern.
  - `pattern editor closed`, with `outcome`
    (`committed | unchanged | cancelled | failed`), `gate`
    (`ok | warn | blocked`) and the `start` that was used
    (`previous | step | file | blank | none`): on the empty state nobody has
    chosen a file or a blank square yet when the modal opens.
- **Diagram's enums:**
  - `DiagramStepAddedSource` gains `pattern`.
  - `DiagramStepAddedVia` and `DiagramCaptureVia` gain `pattern_editor`.
- **Tool use.** Edit's command action sends `cp tool used`, counted in windows
  (`analytics/countedUses.ts`). The modal's controller sends it too, with a
  `surface`. The counter keys a use by its operation alone (`:38-41, 98`), so a
  Line drawn here would be added to Edit's count. Its key has to take in the
  surface.
- **The phone's Tools sheet** sends an event of its own, `pattern editor tool
  picker opened`, as Fold's and Simulate's sheets have theirs. `cp tool
  picker opened` is Edit's, and dashboards compare it across releases
  (`events.ts:1930-1935`), so the modal's opens stay out of it. The favourite
  events the modal's sheet sends carry a new surface, `pattern-editor-sheet`,
  beside `picker-sheet` (`CpFavoriteSurface`). PostHog's `$device_type`
  already tells phones apart, so the modal's own events need no layout
  property.
- **The View sheet** sends `view drawer opened`, as every View sheet in the
  app does, with a `pane` of its own, `pattern-editor`. That event already
  tells panes apart (`docs/analytics.md:353`), so it needs no new name.
- **The canvas menu** sends `context menu opened`, as every canvas's menu does,
  with a `surface` of its own, `pattern-editor` (`ContextMenuSurface`).
- **Words** go in the `dialogs` and `panels` namespaces, in all 8 locales:
  about 40–70 strings. The rail reuses its tool strings.
- **Two reused strings name an upstream tool.** The Measure tool's window
  offers "Model units (Oriedita)" (`tools:cpContext.measureUnitModel`,
  `CpContextToolPanel.tsx:103`), and the tooltip of "Concentric from two
  circles" says "the two Oriedita concentric offset circles"
  (`oristudioCpCommands.ts:802`). They become "Model units" and "Create the two
  concentric offset circles from selected circles" in all 8 locales before the
  modal reuses them. Their own small PR is fine.

### 10. The build plan

Line numbers in this plan are as of `44ee32fa9`. `main` has since taken #834
(a 3D step's own light), which changes `poseController.ts`,
`diagramCapture.ts`, `diagramDocument.ts` and `diagramFile.ts`, so the first
step of each track re-reads what it touches.

#### How it lands

- **One feature branch,** `claude/crease-pattern-editor-modal`, cut from
  `main`, with this plan as its first commit. `main` gets one pull request for
  it at the end, after Zach's pass on its preview.
- **Edit's side goes to `main` first** (D26): 1.1 to 1.3, 2.1 and wave 3, on
  `claude/cp-editor-edit-side`, in a pull request of its own (#844, on `main`
  since 2026-12-23). The feature branch merged it in after every step the modal
  needed.
- **Each step below is one branch** unless it says otherwise, built in a
  worktree of its own. Agents push branches, not pull requests. Each gets one
  review and one fix.
- **Each wave is one integration pull request** into the feature branch. It is
  merged once the checks pass locally and the browser checks are done, without
  waiting for CI. What CI finds later is fixed in a later commit, at the
  latest on the final pull request.
- **`main` is merged in,** never rebased on, at the start of each wave.
- **What had to be on `main` first is there,** since 2026-12-22: #825, which
  changes the canvas code that 2.1 and wave 3 take apart; #835, without which the
  foldability check reports errors on straight creases far from the origin, so
  that such an imported pattern could never be added; and the fix for Shift+F
  (#838), which 1.1's table would otherwise pin.
- **Other open pull requests wait for this one,** not the other way round. Zach,
  2026-12-22: "lets hold off on anything else, they can deal with merging in your
  code once it lands on main".
  - #694 and #695 edit `CreasePatternWebglCanvas.tsx`, and #694 edits
    `projectSlice.ts` too. #492 is an older take on the list 3.7 adds to
    (`menuActions.ts:495-510`), with conflicts since October.
  - #837 (`diagramDocument.ts`, `diagramFile.ts`), #616 (`poseController.ts`,
    `DiagramStepPose.tsx`, `diagramDocument.ts`) and #820 (`diagramCapture.ts`)
    overlap in smaller places.
  - The pull request for Edit's side says where each piece of moved code went,
    so that they can follow it.
- **`main` never holds half of it.** What goes there early (D26) changes
  nothing on screen but for two small fixes: the Mac's Edit menu stops acting
  behind an open dialog (3.7), and Edit's foldability list fits a short canvas
  (1.3).

#### The order

| Wave | Steps | What works after it | Hours |
|---|---|---|---|
| 1. Groundwork | 1.1 Edit's tools pinned · 1.2 editing, apart from Edit's store · 1.3 the frame, the drop zone and the panel · 1.4 the pattern in the file · 1.5 an engine an editor can hold | Nothing new | 8.5–12 |
| 2. The first try | 2.1 the controller · 2.2 the modal's own editor · 2.3 the door, the frame and a view · 2.4 checks and the gate · 2.5 start, import, close · 2.6 owned steps told apart · 2.7 landing a pattern · 2.8 Draw pattern… | **Add step ▸ Draw pattern…,** on a computer: import a `.cp` or `.fold` file or start from a blank square, be stopped by a foldability error, add the step. No drawing yet | 9.5–13 |
| 3. Edit's tools, for a second screen | 3.1 Edit on the shared edits · 3.2–3.6 the tool code out of its panel · 3.7 keys and menus in a dialog · 3.8 the rail's column, the pills and the View sheet · 3.9 the menus and the tool list | Nothing new: Edit draws as before | 13–18 |
| 4. A step that needs nothing from Edit | 4.1, 4.2 the pattern source · 4.3 an engine of the step's own · 4.4 folded, Simulated and Refresh · 4.5 Pose · 4.6 shown like the step before | A drawn step shown every way, refreshed and posed with nothing open in Edit | 10–14 |
| 5. Drawing in the modal | 5.1 the canvas, the rail and the bar · 5.2 every key answered · 5.3 Edit left alone | **Drawing,** with Edit's tools and keys | 3.5–5 |
| 6. Phones and the ways in | 6.1 the phone layout · 6.2 Edit Pattern… · 6.3 empty steps and the empty diagram · 6.4 the previous pattern · 6.5 layer order and Copy view | The same on a phone; reopening a step's pattern; starting from the step before | 6.5–10.5 |
| 7. Importing several patterns | 7.1 the import · 7.2 what it leaves behind | Importing a folder of patterns, one step each | 3–4 |
| 8. Proof | 8.1 web, Mac app, phones, corpus | The final pull request's preview | 2–3.5 |

- **There is something to try after wave 2,** about a third of the way in.
  Importing, the gate and Add step need to show the pattern, but none of Edit's
  tools. The app has a view for that, `PaperPane`, which Fold and the Layer
  order dialog use: it draws creases and error markers as Edit does and shares
  none of Edit's canvas state (`useCpSurface.ts:52-76`, `FoldCanvas.tsx:761`).
  Wave 5 replaces it with the real canvas, which throws away about half an
  hour's work.
- **Waves 3 and 4 run side by side,** and can start before wave 2 is done:
  3 needs 1.1, 1.2 and 2.1, and 4 needs 1.5, 2.6 and 2.7. They share no file.
  Inside each, most steps go one at a time, because they edit the same files.
- **They meet afterwards:** wave 5 needs 2 and 3, and 6.2 to 6.5 need 4.

#### Wave 1: groundwork

These five touch different files, so they are built at the same time. The first
two branches of 1.2 are merged after 1.1, because Edit runs on them from then
on.

**1.1 Edit's tools, pinned** (2.5–4 h). Two nets under the tool code before
any of it moves. tsc, ESLint and today's unit tests do not see that kind of
break: a dropped dependency shows as a preview that stops following the
pointer, or a commit that sends an old setting. Nothing in CI draws on the
canvas at all.

- **What each tool sends,** as tests. `components/panels/cpToolContract.test.tsx`
  (new) mounts the real panel with a stub canvas, one row per tool on the rail
  and the two polygon tools that have no button. A tool with no row fails. Two
  more rows are commands with a key and no button: E, which picks Extend Line
  so that each crease keeps its colour, and Shift+F, Set fold angle
  (`lib/oristudioCpCommands.ts:465`), whose bug is fixed before this is written
  (section 4).
  - A row holds the tool's input mode, what its preview asks for and what its
    commit sends. Each then commits again after the selection, grid, snapping,
    an option, the line type and the angle change with the tool still armed:
    the new values have to go out.
  - Beside the rows: the tool Edit opens with, the tools that act at once, a
    refused command, a preview answered too late, every step of Escape, every
    view key, and what must never reach the kernel (measures, Propagate's
    seed, the fold-angle solves).
  - The table and what mounts it sit in `cpToolContract.testSupport.tsx`, because
    5.3 runs the same table on the modal.
- **What each gesture draws,** as a script. `scripts/cp-tools-check.mjs` (new)
  is built like `scripts/layer-order-dialog-check.mjs`, whose frame-settling
  helpers move to `scripts/lib/canvasShots.mjs`: Playwright's Chromium against
  a running dev server, locally, never in CI.
  - It takes a picture in the middle of each gesture and one after, and keeps
    the creases, the selection and the tool window's words as text. The
    creases come from the workspace store, which a dev build puts on `window`
    (`store.ts:129-134`).
  - It compares two servers on the same Mac, one on the commit before and one
    on the working copy. Pictures differ between machines, so none are stored.
  - Its groups: click sequences, drags, angle picks, line picks, lengthen,
    boxes, lassos, moving creases, images and text, Apply, measures, colour and
    angle, Escape, and leaving Edit and coming back.
  - A touch group: a one-finger draw, a second finger that takes over the view,
    a cancelled touch, and the Shift latch. Playwright's own touch only taps,
    so the drags go through Chromium's `Input.dispatchTouchEvent`, which
    nothing here has used yet. If it proves unreliable, they move to the
    simulator pass in 8.1.
  - `--surface edit | modal`: from wave 5 the same cases run in the modal and
    must leave the same creases.
  - Measure Length of a crease is in the touch group: with a mouse, Edit measures
    from a point instead once the pointer has crossed bare canvas. That is so
    today and stays as it is here.
- **A third table** (`cpToolCanvas.test.tsx`): what the panel hands the canvas to
  snap to and to draw a preview in. The review found that a stale snap or colour
  passed the other two.
- **Done when** both pass on today's code, a value left stale in a tool's
  callbacks fails a test, and an empty preview fails the script. One kind of slip
  no test can see: `handleWebglToolCommit` lists `buildCpCommandPayload` and
  `vertexSolve`, which is rebuilt with it, so dropping one alone changes nothing.
  Only ESLint's `exhaustive-deps` warning says so, and in wave 3 a new one counts
  as a failure.

**1.2 Editing, apart from Edit's store** (2.5–3.25 h). What an edit does to a
pattern, written once and given a handle (section 2). The modal is the first to
use all of it, and Edit follows in 3.1. Three branches: the first two touch
different files, the third needs both.

- **The rules,** `cp-editor/cpCommandRules.ts` (new): what a command does to
  the selection, the grid and the undo stack, moved word for word out of
  `projectSlice.ts:477-609` and `cpSelectedLines.ts:22-79`. With them goes
  `cpCheckRunner.ts` (new), the foldability check's 120 ms wait as an object.
  Today its timer is one variable for the whole module (`projectSlice.ts:438`),
  so two screens would cancel each other's checks.
- **The kernel's calls,** `cp-editor/cpDocumentBinding.ts` (new), for any
  `{ client, handle }`. The source, the load and change counters and the cached
  list of operations go into it with the handle
  (`oristudioCpRuntime.ts:56-71`): with one change counter for both, an edit in
  the modal would look like an edit in Edit. `oristudioCpRuntime.ts` keeps every
  export, by name and signature, as a call on Edit's one binding, because 22
  test files mock it by name.
- **The edits,** `cp-editor/cpDocumentEdits.ts` and `cpUndo.ts` (new): a
  command, a line edit, a selection, a grid change, an undo and a redo, as
  functions that take the current state and return what changed. Everything
  else Edit writes stays in its slices. Until 3.1 Edit keeps its own version,
  and a test holds the two to the same result.
- **Traps:**
  - Every change is counted twice: when it is asked for, and again right before
    its call goes out (`oristudioCpRuntime.ts:73-86`). A missed count lets a
    selection write into the snapshot an undo entry holds, and nothing reports
    it. Both counts go in one function.
  - Edit reads its history, annotations, figures and held spots after the kernel
    has answered (`projectSlice.ts:2835-2851`). Read sooner, two edits that
    overlap lose an undo step.
  - A failed check says nothing in Edit and leaves the old markers
    (`projectSlice.ts:3060-3062`). That stays, but the runner reports it,
    because the gate has to know (section 5).
- **Tests:**
  - every test in `store/workspaceStore/` passes unedited, except that
    `cpSelectionCommands.wasm.test.ts` imports its kernel from a shared file;
  - one script of edits on the real kernel, run through Edit's store and through
    the bare functions, leaves the same document and the same undo entries;
  - two bindings whose handles both start at 0 never reach each other's kernel.

**1.3 The frame, the drop zone and the panel** (1–1.75 h). What wave 2 needs of
the parts that Edit, Fold and the Layer order dialog already have, made to serve
a second screen. One thing changes on screen, and only where Edit's canvas is
short: the foldability panel, below.

- **`ModalFrame`:** `size="viewport"`; a title that gives way before the step,
  which today happens only in a bar with a lead or tools
  (`ModalFrame.module.css:169-172`); and a layer after its surface, which
  `ToolHintWindow` and the crease-angle popover render into when there is one.
- **The foldability panel** can be opened from outside (section 5), and takes
  its height from the canvas instead of the window (D22). In Edit that shows
  only where the canvas is shorter than today's list allows for, as on a phone
  held sideways.
- **The drop zone** leaves `FoldImportPicker.tsx` for `components/ui/`, and what
  Fold's dialog does with a file dragged over it goes along
  (`FoldImportDialog.tsx:352-379`).
- **`DrawPatternIcon`** goes in `components/ui/`.
- **Traps:**
  - The layer has no size and no z-index. With a z-index, everything in it would
    stack as one, and a sheet would end up under the pills.
  - `returnFocus` becomes a function, asked once as the dialog closes. In
    today's effect (`useModalDialog.ts:115-120`), a function written inline
    would throw focus out of the dialog at every render.
- **Tests:** each part's tests move with it. The foldability panel is looked at
  with 1, 3 and 200 errors, because a wrong height would hide the last ones.

**1.4 The pattern in the file** (1.75–2.25 h). Section 6's storage. Nothing in
the app writes one until wave 2.

- **First, a pattern as text,** in `lib/cpPatternText.ts` (new): what is kept,
  what is left out, and reading it back. With the real kernel, a `.cp`, a
  `.fold` with fold angles, an `.ori` and an `.orh` are each written, loaded,
  read back and written again, and the two texts have to match. "Nothing
  changed" and "the same pattern" both rest on that.
  - It holds today. Tried outside the repository on 2026-12-22: all 105 pattern
    files in `tests/fixtures`, 484 real designs kept locally, and a pattern with
    every colour, fold angle and mark came back as the same text. No file is
    written in this form before the test that keeps it so.
  - A field added to the kernel's type later fails the typecheck until someone
    decides whether the text keeps it.
  - It says whether the pattern had text labels, for D27's line (2.5).
- **Files:** `diagram/document/diagramDocument.ts` (the `cp-document` asset,
  `pattern` on the source, `isPictureAsset` as a positive test, and
  `withReferencedAssets` keeping what a source names);
  `diagram/document/diagramFile.ts` (keys, reader, writer);
  `diagram/document/cpDocumentAsset.ts` (new: the stored form, reading it on
  first use, the size cap); `diagram/capture/ownedPattern.ts` (new: a draft
  made into an asset, or why not); and the two places that rebuild a source
  (section 6).
- **Traps:**
  - `setLinkedPicture` compares sources as JSON
    (`diagramDocument.ts:2493-2497`), so `pattern` is written in the same
    place by the reader and by both builders.
  - A linked step's source has no `pattern` key at all, never a null one: the
    corpus compares sources as text.
  - A `pattern` that names a kind of asset this build cannot read locks the
    step, as anything else from a newer build does.
- **Tests,** in `diagramFile.test.ts`, `diagramFileSize.test.ts`,
  `diagramDocument.test.ts` and beside the two new files:
  - a round trip that loses nothing, and one with the asset gone;
  - an asset nobody names is dropped, and one over the cap is carried
    untouched, as a newer build's would be;
  - a duplicated step shares the asset until one of them is edited.
- **Done when** `main`'s own reader, in a checkout of its own, opens such a
  file with the step locked and its picture kept, and saves it back unchanged.
  That check comes before anything else builds on this: a format cannot be
  taken back once a file has been saved with it.

**1.5 An engine an editor can hold** (0.75–1 h). Today a worker's crash reaches
only a caller inside `run()`, so an editor that holds the client would wait for
ever.

- **`engines/cpLongSession.ts`** (new) rejects every call still waiting and says
  once why the engine went, as the Layer order dialog's does
  (`layerOrderRuntime.ts:93-135`).
- **`engines/cpTaskSession.ts`** gains a run with no time limit, for a fold the
  user can stop, and says whether the session is still open.
- **`apps/tauri/src-tauri/src/cp_engine.rs`:** 8 sessions, from 4. The modal
  counts on it (section 6).
- **Trap:** a crash inside the kernel is not a worker's event. It comes back as
  a failed call: `oristudio_cp_wasm_error` on the web
  (`oristudioCpWorkerApi.ts:135-149`), and `engine_task`, then
  `engine_poisoned`, in the desktop app (`cp_engine.rs:197-215`). Any other
  code is the kernel refusing one call, and the session goes on. The web's code
  also covers an error that has none of its own, so one cheap call decides. It
  has to be one that changes the kernel (freeing a document that does not
  exist): a crash leaves the kernel's session borrowed
  (`crates/oristudio-cp-wasm/src/lib.rs:30-41`), and after a crash in a read,
  reads still answer.
- **Tests,** with a made-up worker: no call is left waiting after a crash or a
  close, the loss is told once, and a refused call loses nothing.

#### Wave 2: the first try

Two tracks, side by side: the modal (2.1 to 2.5) and the Diagram (2.6, then
2.7). They meet in 2.8.

**2.1 The controller** (1.25–1.75 h). `CpEditorController` and the React context
that hands it down, in `cp-editor/` (new), and Edit's own, a view of its store.
The exported panel wraps itself in Edit's, so nothing that mounts it changes.

- **What reads it instead of Edit's store:** the pick reset, the grid width, the
  fold angle and direction hint, the fold-angle labels, the foldability list,
  the camera hook and the view options panel. The last gains two props: one
  leaves out its two foldability rows, one puts a row above Grid (Import CP… in
  the modal's sheet). The canvas menu follows in 3.9. An ESLint rule keeps
  the store out of `cp-editor/` and `cp-workspace/editing/`, but for Edit's own
  provider.
- **Traps:**
  - Its verbs are one object for as long as the controller lives, or every
    callback is rebuilt on each selection.
  - A view that builds a new object each time it is read makes React loop. The
    suppression rules are one: `cpCheckSuppressionRules` returns a new array
    whenever something is suppressed (`checkSuppression.ts:106-133`).
  - A fold-angle solve or a Propagate draft waiting for Apply is cancelled when
    `line_segments` becomes a new array (`useVertexSolve.ts:62-65`). In Edit a
    check run by hand and a grid change already do that. The modal must not add
    a third.
  - After a command fails, the panel reads Edit's error at nine places and passes
    it on to a tool state that never reads it. Those read the controller's, and go
    in 3.2.
- **Tests:** each hook throws when there is no controller; every field of Edit's
  is the store's; moving an annotation leaves the document, the selection and
  the rules the same objects. The seven tests that mount one of these parts
  alone get a wrapper, and the panels' own tests pass unedited.

**2.2 The modal's own editor** (1.25–1.75 h). `cp-editor/privateCpEditor.ts`
(new) is the modal's controller: a store made for each opening, over an engine
of its own (1.5), with the shared edits and the check (1.2). Nothing draws it
yet; its tests drive it.

- **Every change waits its turn** in one queue, and reads the state when its
  turn comes. In the desktop app, calls sent together can run in any order
  (`cp_engine.rs:197-215`).
- **While a commit takes its picture,** it accepts no edits.
- **One module knows both sides,** `store/workspaceStore/patternEditorPorts.ts`
  (new): the view options kept from one opening to the next, and later the app's
  clipboard (3.9), the tool last picked and the counting of a tool's use (5.1).
- **If its engine dies,** it says so and offers to reopen the pattern as it
  last stood. It has the last snapshot and the undo stack, which holds patterns
  and not handles, so Undo still works afterwards.
- **A press on the commit button right after an edit** waits for that edit
  (`hold()`), and hands over nothing if the engine died under it. The review
  found that it handed over the pattern without the edit.
- **Tests:**
  - opening, importing, undoing and closing leave every field of Edit's store
    the same object;
  - with a made-up engine whose handles also start at 0, no call of the modal's
    reaches Edit's;
  - nothing in `cp-editor/` imports the store, `components/` or `diagram/`.

**2.3 The door, the frame and a view** (1.25–1.5 h).
`components/cp-editor/CpEditorModal.tsx` (new), with its module: 1.3's frame, the
pattern, and the footer.

- **Its one door** is `cp-editor/cpEditorGateway.ts` (section 5, "What an
  opener passes"), built as the Layer order dialog's is. Every opening is
  answered once, and a crash answers `cancelled` and leaves a notice on screen
  (`LayerOrderDialogMount.tsx:52-65`).
  - The gateway makes the editor when it accepts a request, and closes it when
    the request settles. Made in an effect, StrictMode would open two engines
    (`main.tsx:102`).
  - It may not import the store, so its mount in `components/cp-editor/` hands
    it a function that makes one with its ports, as it registers itself
    (`LayerOrderDialogMount.tsx:41`).
- **It mounts in `App.tsx`** in an `OverlayErrorBoundary` of its own, right
  after the Layer order dialog and so under every other: Settings, the exports
  and the discard question have to show over it.
- **Its code loads with the workspace.** The canvas and the tools are there
  already, for Edit. The Layer order dialog loads its code on first use,
  because it brings an engine of its own; opening at once is what lets a menu
  row hand over the focus (`opensDialog`, `DiagramImportMenu.tsx:63-66`).
- **A start that has to be fetched** (section 5) opens at once too, and waits:
  the frame is up, Cancel works, and nothing else is on yet. If it cannot be
  had, the modal shows the empty state and says why.
- **It refuses to open while Edit's canvas is mounted,** because the camera,
  gesture and press registries hold one surface (section 3).
- **The view** is `PaperPane` with the pattern's lines (`cpPatternStrokes`):
  pan, zoom, Fit, and a frame round a finding (`useCpSurface.ts:213-222`). No
  rail, no tool and no grid controls: what does not work yet is left out.
- **Test:** five openings in a row end as many sessions as they started. Only
  the Mac app limits them, so it gets the same five by hand.
- **To measure:** how long an engine takes to start. Every opening waits for it
  here, and from wave 4 every one-off capture does.

**2.4 Checks and the gate** (1–1.5 h). `cp-workspace/diagnostics/checkGate.ts`
with the two tests in section 5 (built), the markers, the panel, and a commit
button that is blocked but never natively disabled. With #835 in, one more
test: a clean pattern moved 83,550 units along and 19,050 up, as in the report
behind it, can still be added. The footer's note, for a refusal or a failure,
is `components/ui/DialogFootNote.tsx`, out of the Layer order dialog (built).

**2.5 Start, import and close** (1.75–2.25 h). The empty state, Import CP… and
a dropped file as one undo step, what counts as a change, the discard question,
the Escape ladder (the foldability list, then the modal), and the draft counted
in `lib/unsavedWork.ts`, so that a closing tab asks.

- **A file** is read in an engine of its own, as the title block's patterns are,
  so one that hangs or crashes its engine costs the drawing nothing. One over
  64 MiB is refused unread, as in Fold.
  - It is brought to its stored form (1.4), and only then put in the pattern's
    place, and the camera fits it. Undo brings back the old pattern with its
    byline and its view.
  - From the empty state there is nothing to go back to: the first pattern makes
    no undo step.
  - A file whose text labels were left out says so in one line (D27).
- **The baseline** is kept as text, because a selection writes its flags into
  the snapshot itself (`cpSelectedLines.ts:42-79`). It is the text of what the
  kernel answered after the load, not of what went in, because loading may fill
  in defaults.
- **Whether it has changed** is asked while the page closes
  (`lib/unsavedWork.ts:5-18`, `App.tsx:90-124`), so the answer cannot wait for
  the kernel.
- **Which files are crease patterns** was decided in three places. It is one
  now, `lib/fileFormats.ts`, and `engines/readCpFile.ts` reads a file in an
  engine of its own (built).
- **Tests:** all four formats open with the right number of lines; a file that
  is refused changes nothing; undoing back to the start reads as unchanged; the
  grid counts, and the selection, the view, the tool and the camera do not.

**2.6 Owned steps told apart** (1–1.5 h). No status, action or hint of an owned
step reads Edit. What cannot work yet is left out, not greyed: Refresh, Show
as, Duplicate as and Adjust Pose come back in 4.4 and 4.5.

- **Files:** `diagram/capture/linkStatus.ts` (an owned step's status, with no
  kernel call), `useLinkStatus.ts`, `diagramLinks.ts`, `stepCaptureActions.ts`,
  `stepSheetNow.ts` and `useDiagramPatternSheets.ts`;
  `diagram/actions/diagramActions.ts`, `diagramStepHeldFaceActions.ts` and
  `diagram/useDiagramActions.ts`; `DiagramStepCard.tsx`,
  `DiagramStepPicture.tsx` and `DiagramStepPose.tsx`.
- **Link Pattern…** on an owned step is a new link, never a relink: it captures
  from Edit and lets go of the step's own pattern, in one undo entry.
- **Trap:** about 60 lines ask whether a source is `cp`. One missed line shows
  Edit's pattern in a step that has nothing to do with it. As a backstop, a
  capture of an owned step that names no pattern is refused, unless it is Link
  Pattern…, the one caller of nine that means Edit's.
- **A pattern that is not in the file,** or that this build cannot read, is
  `missing`: its card says "Pattern missing", whatever is open in Edit.
- **Tests,** on a fixture:
  - with another pattern of the same outline open in Edit, editing it changes
    nothing about the step: not its status, its chip or its actions;
  - with nothing open in Edit, no label or hint of the step names Edit, apart
    from Link Pattern…'s.

**2.7 Landing a drawn pattern** (1.5–2 h). The commit, built and tested on a
fixture, without the modal.

- **The landing,** in `store/workspaceStore/diagramPatternStep.ts` (new): the
  pattern, the step and its picture go into the diagram as one undo entry. They
  go at the end, after a step, into an empty step, or back into the step the
  pattern came from. The step is framed as a linked one is
  (`zoomFrames.ts:923-940`), so an empty step that was enlarged stays enlarged.
- **What leads up to it,** in `diagram/pattern/commitPattern.ts` (new): the
  draft becomes an asset, then a picture, then lands. For now it is always
  shown as a crease pattern.
- **`diagram/capture/loadedCpDocument.ts`** (new) is how the corpus already
  binds a document of its own (`diagram/dataset/datasetKernel.ts:60-101`),
  moved out so that the modal, the import and the corpus share it. `HARNESS` in
  `scripts/diagram-dataset/run.mjs` lists the new file, or the corpus's
  "before" side lacks it.
- **Traps:**
  - The Diagram's commit says the same thing when nothing changed and when the
    diagram is read-only. The landing checks for read-only, and for another
    project having been opened, before it calls anything unchanged.
  - A pattern with a coordinate that is not a number has no fingerprint, so
    keeping it throws. The landing has to answer with a failure, not leave the
    modal waiting.
- **Tests:** each of the four places; the place gone or filled meanwhile; one
  undo that takes back all of it; a pattern identical to a stored one shares
  its asset; save and reopen; and Edit's document, revision and history
  untouched, also with nothing open there.

**2.8 Draw pattern…** (0.5–1 h). The first way in: the Add step menu's row,
opening on the empty state, landing the step as its crease pattern (2.7),
focus afterwards, and the two events.

- **`diagram/pattern/patternEditorActions.ts`** (new) builds the request, opens
  the modal and lands what comes back.
- **The step's number in the title** comes from a copy of the diagram with the
  step in place, so "Step 7" is right whether it is added after one or fills
  one.
- **If it cannot land,** the modal stays open and says why (D3), so no step
  arrives broken and the drawing is not lost.
- **Trap:** an anchor being picked in the Diagram is put down first. While one is
  armed, a sheet leaves Escape to it (`useSheetEscape.ts:39-44`), and behind the
  modal nothing would answer. It is the app's only such mode
  (`diagram/useDiagramShortcuts.ts:248`).
- **Done when** a pattern can be imported, or a blank square taken, on the web
  and in the Mac app; its errors stop it; a clean one lands, is undone and
  redone in one press, saved and reopened; and Edit has nothing new.
- **Then it is there for Zach to try.** Not in it yet: drawing (wave 5), a step
  shown folded (wave 4) and phones (wave 6). Waves 3 and 4 do not wait for the
  answer.

#### Wave 3: Edit's tools, for a second screen

3.2 to 3.6 and 3.9 are Phases 4 and 5 of
`crease-pattern-panel-decomposition.md`, into `cp-workspace/editing/` (new).
Phase 4 stopped because one hook needed about fifteen inputs; the controller
(section 2) makes them one. They go one at a time, because nearly all of them
edit `CreasePatternPanel.tsx`. 3.1, 3.7 and 3.8 run beside them, but for the
rail's column in 3.8, which edits the panel too and takes a turn of its own.
After every step the tests of 1.1 pass unedited and its script shows no
difference.

**3.1 Edit on the shared edits** (0.5–0.75 h). `projectSlice.ts` and
`historySlice.ts` call 1.2's functions, and their own versions go. Its branch
holds nothing else, because from then on every edit in Edit goes through them.

- **Trap:** `cpHistoryEntry` exists twice, and the copies treat a figure's
  handle differently (`projectSlice.ts:393`, `historySlice.ts:191-198`). They
  become one, and that difference stays with the callers.
- **Done when** every test in `store/workspaceStore/` passes unedited, 1.2's
  script of edits among them.

**3.2 Dead code, then pure code** (1–1.5 h).

- Five of the seven branches in `handleEditableLineClick` can no longer be
  reached from the canvas: Reflect, Extend Line, Eraser, the kernel's box
  select and Angle Bisector (`CreasePatternPanel.tsx:2309-2420` and
  `2482-2564`). They go, with the state only they fill, instead of moving.
- What depends only on its arguments becomes tested modules: the payload
  defaults, the table from a tool to its input mode, the preview geometry, the
  four snaps and the measure prompts.
- **The error text after a failed command** goes too, with the nine reads of it:
  nothing reads it (`lib/oristudioCpToolState.ts:80-83`).
- **Trap:** the canvas drops a half-placed sequence whenever the tool's list of
  steps is a new array (`CreasePatternWebglCanvas.tsx:1165-1199`). That memo
  keeps its three dependencies exactly; a wider list would drop the user's
  points on every selection change.

**3.3 The armed tool** (1–1.5 h). `useCpToolLifecycle.ts`: which tool is armed,
its options, line type and angle, what it has collected so far, and building
its payload. What it has collected lives here, because arming, committing and
cancelling all clear it. An option changed in the last 300 ms before the screen
closes is lost today (`usePersistedCpToolOptions.ts:29-32`). A modal closes far
more often than Edit does, so it is written on the way out.

**3.4 Input on the canvas** (1.5–2 h). `useCpCanvasInput.ts` and
`useCpMeasureSession.ts`: snaps, previews, commits, clicks, Apply and the two
fold-angle drafts. It reads 3.3 and never the other way round. The riskiest
step, so its branch holds nothing else.

**3.5 Escape, keys and the camera** (1.75–2.5 h). `useCpEditingSession.ts` joins
the hooks. The cancel ladder and the canvas each say whether they did anything
(section 4, "Escape"), and the two key handlers become plain functions that
Edit registers and the modal hands to its dialog. Two lines stay with Edit: the
rung that stops its folds, and letting go of a selected picture when a tool is
picked (`CreasePatternPanel.tsx:1348`).

- **First,** a test of what Escape does today in each of the canvas's ten input
  modes, on the real canvas: it cancels six of them and does nothing for boxes,
  lassos, text and a picked vertex (`CreasePatternWebglCanvas.tsx:4187-4199`).
  Only three of the ten have any test that mounts it.

**3.6 The shared surface and its bar** (1.75–2.5 h). `CpEditingSurface.tsx`
draws the canvas and the layers both screens have; Edit's own go in as children.

- It is a component, not hooks alone, because the canvas takes 83 props, 71 of
  them shared, and eight of those are optional. A forgotten one still
  compiles, which has already happened here once
  (`CreasePatternPanel.tsx:3240-3247`).
- **The canvas bar comes out as well:** its wiring, the crease-angle field with
  its popover and its row on a phone, and the zoom, the rotation, the hand tool
  and the overlay state behind them. All of it is written inside the panel
  (`CreasePatternPanel.tsx:488-523, 2877-2926, 3350-3394`). Fold, Properties…
  and the status readout stay Edit's.
- **`CpContextToolPanel`** passes `inside` and `height` on to the tool window
  (section 4).
- The Hold still pick becomes a prop that only Edit passes.
- **Trap:** the store that places labels and measures over the canvas is never
  cleared (`cpOverlayViewStore.ts:36-53`), so the modal's would first draw where
  the last canvas's camera left them. It is cleared as its canvas goes.
- **Test:** with a made-up controller, one tool of each input mode leaves Edit's
  store the same object it was.

**3.7 Keys and menus in a dialog** (2.25–3.25 h). `registerModalShortcuts`, the
menu's route and what the menus show (section 4, "Keys"). No dialog in the app
registers yet, so with one exception every dialog behaves as it does today.

- **The exception goes first, as a commit of its own.** Cut, Copy, Paste, Delete,
  Select All, Deselect All and Select By Index, chosen from the Mac's menu bar,
  act on the workspace behind an open dialog today. They join
  `HELD_BEHIND_MODAL_ACTIONS`. No dialog runs any of the seven itself, a field
  in a dialog keeps its own editing, and a sheet that is not a barrier holds
  nothing back.
- **Files:**
  - `keyboard/dialogShortcuts.ts`: the registration, beside
    `registerModalHistory`; a sheet or a popover inside a registered dialog
    counts as that dialog.
  - `keyboard/shortcutDispatcher.ts`: a registered dialog's scopes. The
    `inBarrierDialogs` filter stays for a dialog that did not register, and for a
    key pressed in a menu the dialog opened.
  - `components/ui/ModalFrame.tsx`: a `shortcuts` prop beside `history`. Its
    object is made once and reads the latest state when a key comes, or every
    render would register again.
  - `commands/menuActions.ts`: `handleMenuAction` asks the dialog on top
    first, before the held list and before the capabilities of the workspace
    behind. A command the dialog refuses is not counted, as a held one is not.
  - `store/workspaceStore/capabilities.ts` and `useWorkspaceCapabilities.ts`: the
    function that answers for the dialog on top, and a hook of its own beside
    today's, which does not change. `menus/useTauriNativeMenu.ts` and
    `menus/context/useContextMenuController.ts` read it.
- **Trap:** the Mac's menu is rebuilt when its rows change, so the dialog has to
  say when its selection or its history did. A missed one leaves a stale row; the
  command behind it is still answered by the dialog.
- **Tests,** in the files beside them, on a test dialog:
  - a tool key; Space with a button focused; a key with a sheet open; a menu of
    the dialog open, where only Undo and Redo pass; typing in a field; Cmd+S from
    a field; the Oriedita layout; a key the user moved;
  - Copy, Paste, Delete, Select All and a `cp.*` command chosen from the
    menu bar reach the dialog, and never the Diagram behind it. With a second
    dialog over it, nothing reaches either;
  - the Mac's Edit and Crease Pattern menus and the canvas menu show the dialog's
    rows while it is open, and the Diagram's again when it closes. The web's
    menu bar never changes;
  - every other dialog still answers only Undo and Redo, and the tests it has
    today pass unedited.

**3.8 The rail's column, the pills and the View sheet** (1.25–1.75 h). Nothing
changes on screen.

- **The pills and the View sheet.** `CanvasHistoryPills` takes props, and the
  shell gets a small binding of it. `ViewSheet` and `ViewTriggerButton` (new,
  `components/ui/`) come out of `WorkspaceViewDrawer`, with no portal of their
  own. Their styles have one owner but sit in three places
  (`theme.css:548-551`, `5846-5847` and `5886-5956`). All three move, in a
  commit of their own.
- **`ToolRailLayout`** (new, `components/ui/`): the rail's column with the
  canvas beside it. Edit has it as five rules in `theme.css`
  (`.cp-panel__body--with-tools`) and Annotate as a copy of four
  (`DiagramStepDetail.module.css:112-135`). Both use the component, and the
  modal is spared a third copy (D14).
- **Trap:** the View sheet closes on `click` and not on the press. On an iPad
  the same tap also reached the tool behind it
  (`WorkspaceViewDrawer.tsx:142-160`).
- **Tests:** each part's tests move with it; Tab stays inside a sheet that is
  open in a dialog; `globalStylesheets.test.ts` comes down by what the two moves
  remove. The computed styles match before and after: Edit, Annotate, and the
  View sheet in every workspace that has one, in both themes, with a mouse, on a
  tablet and on a phone.

**3.9 The menus and the tool list** (1.75–2.5 h). The canvas menu takes its
selection and its paste from the controller, and its rows from 3.7. The rail, the
Tools sheet and the favourites bar take a filter, `offersInPatternEditor`, that
Edit does not pass, and keys and menus ask the same one.

- **The filter names what the modal leaves out** and lets everything else
  through: Text annotation, the suppression region, Pin Vertex and the four
  folding commands. It does not go by which tools have a button. E and Shift+F
  have a key and no button, and the user can give a key to 22 more like them.
- **`cp-editor/cpEditorVerbs.ts`** (new) is what the menu bar's commands for a
  crease pattern do, over any controller: the five tables in `menuActions.ts`
  (338-403), Delete, Select All, Deselect and Organize Circles. Edit and the
  modal call the same one, and `getWorkspaceCapabilities` answers what is
  enabled in both.
- **Copy and Paste** pick their document by the active workspace, which is the
  Diagram under the modal (`clipboardSlice.ts:115-128, 220-242`). Their crease
  branches become two functions that take the pattern, `copyCpLines` and
  `pasteCpLines`. Edit's branches call them, and the modal is handed them
  (2.2).
- **Traps:**
  - Picking a tool or opening the crease-angle field from a menu is a request in
    Edit's store (`menuActions.ts:680, 686`). The modal's version acts on its
    own tool, and never writes that request.
  - The bar shows the first five favourites, so the filter comes before the cut
    (`useCpFavoriteToolbarGroup.tsx:70`), and dragging one has to find its place
    in the whole list.

#### Wave 4: a step that needs nothing from Edit

One step at a time, because nearly all of them edit the Diagram's capture code.
It starts when 2.6 and 2.7 are merged, since they edit some of the same files.

**4.1 The pattern source, for captures** (1.5–2.5 h). What a step's picture is
made from is read through one object instead of from Edit's store. It still
knows only Edit.

- **The object,** in `diagram/capture/patternSource.ts` (new, types only):

  ```ts
  interface DiagramPattern {
    /** The step's asset, or null for Edit's pattern. */
    readonly id: string | null;
    /** The same object while the pattern is the same: Pose compares it. */
    readonly document: OristudioCpDocumentSnapshot;
    sheets(): Promise<CpSheetIndex | null>;
    /** The index if it is ready: status and previews never wait. */
    sheetsNow(): CpSheetIndex | null;
    /** Both read when asked. A step's own pattern has neither. */
    heldSpots(): readonly HeldSpotEntry[];
    givenOrder(): CaptureGivenOrder | undefined;
    readonly sheetPaper: SheetPaper;
    readonly simulateFlat: SimulateFlat;
    simulationFold(sheet: CpSheetRegion): Promise<FoldDocument | null>;
    /** Kernel calls outside a fold, and a fold the user can see and stop. */
    runtime(): CpCaptureRuntime;
    runFold<T>(
      kind: OristudioCpFoldRunKind,
      work: PatternFold<T>,
      options?: FoldRunOptions
    ): Promise<T>;
    /** Gives up when this pattern's engine is lost. */
    whileAlive<T>(work: Promise<T>): Promise<T>;
    readonly handles: Pick<CaptureSessionDeps, 'retain' | 'release' | 'epoch'>;
    /** The Layer order dialog's pens: Edit's view options, or the defaults for a step's own. */
    layerOrderViewport(): StepLayerOrderView;
    close(): Promise<void>;
  }
  ```

- **First, a test that sees the pictures.** Nothing does today: the corpus
  never runs this code (section 6), and the store's capture tests stub the
  kernel (`diagramCapture.test.ts:30-49`).
  `store/workspaceStore/diagramCaptureSeam.wasm.test.ts` (new) captures through
  the store with the real kernel and compares the picture, byte for byte, with
  the same capture made directly: as a crease pattern, flat from both sides, in
  3D with aux lines, with a held face, with a saved layer order, with a given
  one, and a blank square. It keeps no pictures of its own, so it does not
  depend on the machine. It passes before anything moves.
- **Edit's version** is `store/workspaceStore/diagramPatternSources.ts` (new),
  from then on the one Diagram module that reads Edit.
- **Files:** 26 of the 74 reads (section 6), in
  `store/workspaceStore/diagramCapture.ts` (12), `diagramZoom.ts` (5),
  `diagram/capture/stepLayerOrderActions.ts` (3) and `stepViewModels.ts` (6).
- **Traps:**
  - Held spots and the given layer order are read late, inside the capture
    (`diagramCapture.ts:548, 554`). Read sooner, a change made while the
    sheets were being indexed is missed.
  - `ensureCpSheetIndex` and `ensureCpSheetArtifacts` look as if they take a
    document, but they always ask Edit's handle (section 6).
- **Done when** the new test passes, with these five not edited at all:
  `diagramCapture.test.ts`, `diagramLayerOrderCapture.test.ts`,
  `diagramZoom.test.ts`, `stepLayerOrderActions.test.ts` and
  `stepViewModels.test.ts`. Dropping the paper, a held spot or the given order
  has to fail the new one. The corpus runs too, for what it does cover: its
  harness is copied into the older checkout, so the functions it calls may only
  gain optional fields.

**4.2 The rest of the pattern source** (2–2.25 h). The other 48 reads:
`poseController.ts` (24), `captureQueue.ts`, `useLinkStatus.ts`,
`stepSheetNow.ts`, `useDiagramSimulatedPose.ts`, `useDiagramLinkedPose.ts` and
`useStepLink.ts` in `diagram/capture/`, then `diagram/xray/useXRayStanding.ts`
and `diagram/useDiagramActions.ts`.

- **Trap:** two reads in `poseController.ts` (`1225` and `1252`) run on every
  frame of a drag. They read the pattern's `document` and never wait.
- **The guard,** `diagram/editBoundary.test.ts` (new), fails with a path and a
  line on any new read of Edit in the Diagram's code. Most reads are store
  fields and import nothing, so it looks for names, not imports. What stays is
  on a list with a reason each, and an entry nothing uses fails too, so the
  list can only shrink. It starts with section 6's five files and the two that
  only watch Edit's document (`stepSolutionCursor.ts:156-160`, until 6.5, and
  `slices/diagramSlice.ts:183`).
- **Done when** the tests beside those files pass with not one edited, and in
  the browser Rotation drags, a 3D step turns, solutions page and Simulated
  opens as before.

**4.3 An engine of the step's own** (1.25–1.75 h). An owned pattern is loaded,
folded, stopped and freed without Edit's kernel.

- **Files:**
  - `diagram/capture/ownedPatternSession.ts` (new): opens an engine on first
    use, and again after a Stop or a crash (1.5).
  - `lib/handleCounts.ts` (new): the counting inside
    `foldedFigureHandles.ts`, so that each engine counts its own.
  - `store/workspaceStore/diagramPatternSources.ts`: the owned half.
  - `cp-workspace/sheets/cpSheetArtifacts.ts`: the exporter as an argument.
- **Traps:**
  - The folded-figure registry frees every handle through Edit's kernel
    (`foldedFigureHandles.ts:81-86`), and handles are only numbers. An owned
    fold in it would free Edit's figure of the same number.
  - A Stop comes back as an error that reads "Import cancelled"
    (`cpTaskSession.ts:107-115`), which a card would show as a failure. It has
    to come back as a fold that was stopped.
- **Tests,** with the real kernel: the same pattern through Edit and through an
  engine of its own makes the same picture, flat, in 3D and as a crease
  pattern; and a stopped fold reads as stopped, and the next one works.

**4.4 Folded, Simulated and Refresh on owned steps** (1.5–2 h). Every Show as
from the card, Duplicate as, Refresh, and Refresh all.

- **Files:** `diagramCapture.ts` (a capture takes the pattern its request
  names), `stepCaptureActions.ts` (three of its four callers pass the step's
  own; Link does not), `captureQueue.ts`, and the two action files.
- **Refresh all** loads owned steps one after another into one engine. They
  never wait for Edit, and losing Edit's engine ends only the linked steps'
  part of the run.
- **X-ray needs nothing:** a flat fold keeps its paper faces, and the x-ray
  draws from them.
- **Done when,** with nothing open in Edit, an owned step can be shown every
  way, x-rayed when flat, and stopped in the middle of a fold; and one Refresh
  all brings owned and linked steps up to date in one undo entry.

**4.5 Pose on owned steps** (2.5–3.75 h). `poseController.ts` holds one pattern
and one engine for its step, from the first use of a control until the step is
left; the live Simulated view takes its model from the same pattern. Two
branches: a flat step, then 3D and Simulated.

- **Traps:**
  - The pattern can change under an open Pose, by an undo or by Link Pattern….
    The old one closes and the new one opens at the next use of a control.
  - A step left in the middle of a fold lets its session go only when that
    fold settles (`poseController.ts:707-714`). The engine closes there, not
    before.
  - Edit replacing its document, or losing its engine, no longer ends the
    session. An undo still does, because the Diagram's own undo arrives by the
    same route (`useDiagramLinkedPose.ts:266-273`).
- **Tests:** `poseController.test.ts` gains each of those, and
  `useDiagramSimulatedPose.test.tsx` that Edit's aux-lines switch changes
  nothing.
- **Done when** every Pose control works on a flat and on a 3D owned step with
  nothing open in Edit, in Chrome and in Safari.

**4.6 Shown like the step before** (1–1.5 h). A new step takes the Show as, the
spread and the pose of the step it follows, as a linked step does today.

- **`linkDiagramStep`'s pure half** comes out of `stepCaptureActions.ts`, so
  that linking and drawing decide it with the same code.
- **It folds on an engine of its own,** never the modal's (section 6), and the
  footer shows the capture, a refusal and a failure (section 6, "The commit's
  states").
- **Tests,** one for each way a capture can end: refused and stopped leave the
  diagram as it was, and "Add as crease pattern" lands. And a blank square
  after a folded step: the kernel folds one, front and back (tried on
  2026-12-22).
- **Done when** drawing after a folded step gives a folded step in the same
  pose.

#### Wave 5: drawing in the modal

One step at a time: all three edit `CpEditorModal.tsx` or test it. It is mostly
assembly.

**5.1 The canvas, the rail and the bar** (1.25–1.75 h). 2.3's view gives way to
the editing session and the surface (3.5, 3.6), with the rail and the menus of
the modal's tools (3.9), the canvas bar, the tool window, and Grid, Grid size
and Snapping in the title bar. The Escape ladder gains the tools' rungs.

- **Before it opens,** it drops what an earlier canvas may have left behind: the
  region Open in Edit asked for, the wheel burst and the Shift latch.
- **Traps:**
  - It takes none of Edit's slots: not the key handlers, not the tool surface
    the phone's Tools button reads (`cpToolSurface.ts`), not the sheet index's
    one cache (`cpSheetIndex.ts:30`), and not the viewport claim, which outlives
    whoever made it (`shortcutRuntime.ts:203-215`).
  - The key that swaps the line colour works only while Edit is the active
    workspace (`CreasePatternPanel.tsx:802-805`), so the controller says when the
    pattern is the one being edited.
  - A tool picked from a menu travels as a request in the workspace store
    (`menuActions.ts:680, 686`), and Edit's panel acts on whatever it finds
    there. The modal answers the command itself (3.7). One request left behind
    would arm a tool the next time Edit opens.
- **Done when** a step can be drawn from a blank square on the web and in the Mac
  app.

**5.2 Every key answered** (1–1.25 h). The modal registers Edit's keys through
3.7, with the handlers of 3.5 and the verbs of 3.9.

- **The contract test** (section 4): each of Edit's 178 commands is answered, or
  is on the list with a reason. A command added to Edit later fails it until
  someone decides.
- **Space** on Cancel and the commit button is D28's rule, tried with Tab and
  with a click.

**5.3 Edit left alone** (1.25–2 h). The nets of wave 1, on the modal.

- **1.1's table,** with no row changed but for the three tools the modal leaves
  out, which neither a button nor a key may arm.
- **Edit's store:** opening, drawing, importing, undoing and closing leave every
  field the same object, but for what belongs to the app: the tool last picked
  (with a Hold still pick waiting in Edit, which goes down with it), and what a
  copy or a paste writes, which is the clipboard, its paste count, the status
  line and a cleared error (`clipboardSlice.ts:121-126, 232-240`).
- **The drawing script** runs on both surfaces and must leave the same creases.
  For it, a dev build puts the controller's state on `window` while the modal is
  open, as the workspace store does. `node scripts/cp-tools-check.mjs --server
  <dev server>` does its 83 gestures in Edit and in the modal, and compares the
  patterns they leave (2026-12-22: no difference, in Chromium and in WebKit).

#### Wave 6: phones and the ways in

6.2 to 6.4 follow one another, because they share the Diagram's action files.
6.1 needs wave 5; it and 6.5 run beside them.

**6.1 The phone layout** (2.5–4 h). Section 4's "On a phone": the one-line bar,
the pill row, the Tools and View sheets inside the modal, the favourites bar,
the tool window's `inside` and `height`, landscape (D22) and Back (D23).

- **Trap:** a sheet must not go through `SheetPortal`, which sits under every
  modal, nor inside the pill lane, which ignores touches.
- **Back** (D23), on the web only: the desktop app's router has no Back
  (`appRouter.tsx:154-158`).
  - The gateway pushes the history entry, once. An effect would push two in
    development. `navigateTo` learns to carry the state that marks the entry
    (`appRouter.tsx:64-66`).
  - The app's one blocker ignores a move that keeps the path, which is what this
    Back is (`useWelcomeDiscardGuard.ts:20-24`). Its three strings are English
    only, and get their translations here.
  - Closing any other way settles the opening first and goes back after, or the
    blocker would ask about a pattern that is gone.
  - With a sheet open, Back closes the sheet, as Escape does.
  - Two quick Backs on a busy page: the router turns the first round and takes
    the second for that turn, so it never hears it. The modal hears each move
    before the router does (`routing/movesFirst.ts`) and turns that one round.
  - Left as they are: one Forward that does nothing after Back, and one Back
    that does nothing after a reload with the modal open.
- **Done when** a step can be drawn and added on an iPhone (Simulator, Safari
  and installed) and on Android Chrome, upright and on its side, and Back
  behaves in Chrome and in Safari: by the time it is blocked, the browser has
  already moved, which jsdom does not show.

**6.2 Edit Pattern…** (1.5–2.5 h). The card's icon, the top of its menu, the
page inspector's header and the Step pane's row, and a commit that replaces the
step's pattern.

- **On a phone** the card's icon and the Step pane are the ways in: an iPhone
  does not open the card's menu (section 7). Hold a card on a current iOS and on
  Android before building this, to know which phones do.
- **Files:** `diagramActions.ts`, `diagramActionIcons.tsx`,
  `useDiagramActions.ts`, `DiagramStepCard.tsx`, `DiagramStepsGrid.tsx`,
  `DiagramStepPicture.tsx`, `DiagramPageStepInspector.tsx` and
  `components/panels/DiagramPanel.tsx`.
- **Traps:**
  - A step stays open in Pose behind the modal, and its last turn can land
    after the modal has opened. So the way the step is shown is read at the
    commit, not at the opening.
  - A face the user picked to hold still stays held only while its spot is on
    the new paper. The commit has to check. With a spot off the paper the
    kernel folds about the middle, but the step would go on saying that it
    holds a face of its own.
  - Focus afterwards goes to the row in the pane, or to the card, by which one
    opened the modal. `document.activeElement` can be another card.
- **Tests:** `diagramActions.test.ts` and `diagramContextMenu.test.ts` for the
  order, the words and a locked step; editing one of two duplicates changes
  only that one; Apply without a change adds no undo entry; a part-folded
  Simulated step and a Defox step ask for Pose Again.

**6.3 Empty steps and the empty diagram** (0.5–1 h). Draw… on the card, Draw
Pattern… in the Step pane and in the step's detail view
(`DiagramStepDetail.tsx`), and "Draw a pattern…" on the empty diagram
(`DiagramEmptyState.tsx`).

**6.4 The previous pattern** (1–1.5 h). Section 8's walk back to the nearest
pattern, in `diagram/pattern/previousPattern.ts` (new), and the cut that takes
one sheet out of a document, in `cp-workspace/sheets/cutSheet.ts` (new), which
the import uses too. A step's own pattern is there at once; a linked step's
sheet may have to be fetched from Edit's kernel first (`cpSheetIndex.ts:41`), so
the request carries a function that does it (section 5). Two halves: the walk and
the cut touch no other step's files and can go early; Draw pattern… takes them
once 2.8 is in.

- **Traps:**
  - Border lines are clipped from the ones the author drew, never rebuilt from
    the outline. The kernel drops a point that only splits a straight edge
    (`sheets.rs:343-365`), so a rebuilt border would lose it.
  - "Changed since" compares the lines. A step's link status will not do: it
    also reads "Out of date" when only the held face changed.
- **Tests:** the walk over turns, uploads, References and Fold steps, and an
  out-of-date step; Edit's document and history the same before and after.
- **Done when** every sheet of every file in the local corpus, cut out and
  loaded again, is exactly one sheet with the same outline.

**6.5 Layer order and Copy view on owned steps** (1–1.5 h). The Layer order
dialog from the Step pane and from Pose, the solutions pager, and Copy view
between an owned step and a linked one, both ways.

- **Files:** `stepLayerOrderActions.ts`, `poseController.ts`,
  `stepViewModels.ts`, `useDiagramStepLayerOrder.ts` and
  `stepSolutionCursor.ts`.
- **Trap:** the solutions pager asks Edit's document whether the step's creases
  are still the ones it is paging (`stepSolutionCursor.ts:156-161`). For an
  owned step that has to be the step's own pattern.
- Its pens come from the pattern source (4.1), not from Edit's view options, in
  both places that open it (`stepLayerOrderActions.ts:318`,
  `poseController.ts:1118`).
- The dialog checks that the step still has the pattern it opened on. For an
  owned step it compares the asset, because a changed pattern is always a new
  one.

#### Wave 7: importing several patterns

After 6.2, because without Edit Pattern… an imported step could not be edited
at all.

**7.1 The import** (2.25–3 h). Section 7's import: each file loaded and its
sheets cut (6.4), each cut loaded again and captured on its own (4.3), and all
of it landed in one Diagram commit. Two branches: preparing the sheets, then the
commit, the dialog and the words.

- **Files:** `diagram/import/prepareCp.ts`, `importJob.ts` and
  `DiagramImportDialog.tsx`, `store/workspaceStore/diagramBatchImport.ts` and
  `docs/analytics.md`.
- **Trap:** when a fold fails, its session is closed, and the crease pattern it
  falls back to needs one again for the sheet's holes.
- **Tests:** the import lands with nothing open in Edit, and after an edit made
  in Edit during the run; a Refresh right after it changes no picture; an old
  project's linked imports open as before. Then
  `scripts/diagram-import-check.mjs`, over a folder with a multi-sheet file, a
  Defox project and pictures. It reads the links through Edit's document today
  (166, 170), which this import leaves empty, so that part is rewritten on the
  steps' own patterns first.

**7.2 What it leaves behind** (0.5–1.25 h). Commits of their own, so that the
switch and the clean-up can be read apart: the paired undo between Edit and the
Diagram, `diagramImportBusy`, and making an Edit document when there is none.
The kernel's `append_disjoint` is optional and last. (Done: it is gone, with its
bridge calls and its Tauri command.)

#### Wave 8: proof

**8.1** (2.25–3.5 h).

- **The web and the Mac app:** every way in, every Show as, save and reopen,
  undo across the commit, a pattern with errors, a worker killed mid-draw.
- **An iPhone and an Android phone,** in the iOS Simulator and an Android
  emulator, upright and on their sides: draw, undo, Tools, View, the open
  foldability list, turn it with a sheet open, Back with and without a change,
  hold a step's card, and pick a `.cp` file. Then five minutes on a real phone
  with the preview, for what a simulator lacks: a thumb, Safari's moving
  toolbar and the app on a home screen.
- **The keys, by hand,** in Chrome, Safari and Firefox and in both layouts: with
  one moved in Settings, right after a click on a rail button, and with a sheet
  open. Held Control, Shift+click and both wheel settings. Then an iPad with a
  keyboard, and Ctrl+S, Ctrl+P and Ctrl+R on Windows. What there was no machine
  for, the pull request says.
- **The Mac's menu bar:** Undo, Redo, Copy, Paste, Delete, Select All and the
  Crease Pattern menu follow the modal's pattern and act on it, with a field
  focused and without. Cut is off. With Settings open over the modal, nothing in
  the Diagram changes.
- **The numbers:** `npm run diagram-corpus` (no step changed) and the drawing
  script on both surfaces.
- **The final pull request,** a draft until its preview has been through all
  of this.

#### What each branch runs

| Command | When |
|---|---|
| `npm run format:check`, `npm run lint:web`, `npm run typecheck:web`, `npm run i18n:check` | every branch |
| `npm run i18n:extract`, the 8 translations, then `npm --workspace @treemaker/web run i18n:stamp` | a branch with new words |
| `npm run test:web` | every integration pull request; on a branch, the tests near the change |
| `node scripts/cp-tools-check.mjs` | before and after 1.2, 2.1, 3.1–3.6 and 3.9, then on both surfaces from 5.1 |
| `npm run test:scripts` | 1.1, 2.7, 7.1 |
| `npm run diagram-corpus` (about two minutes a side) | 1.4, 2.7, 4.1, 4.2, 4.4, 4.5, the final pull request |
| `npm run check:desktop`, and the app itself | 1.5, 2.3, 2.8, 3.7, 4.5, 5.1, 8.1 |
| `cargo fmt --check`, `cargo clippy --workspace --all-targets -- -D warnings`, `cargo test --workspace`, and the wasm bridge rebuilt | 7.2, if the kernel's append goes |
| `npm run build:web`, then `node scripts/landing-budget.mjs apps/web/dist` | every integration pull request |

Node 22 throughout: under a newer one jsdom's storage breaks, and the corpus
refuses to run.

#### Risks

- **A tool breaks in Edit and nothing notices.** The biggest one, and why 1.1
  comes before any of the moves.
- **The modal reaches Edit's document.** One forgotten store read is enough.
  The tests in 2.2 and 5.3 compare Edit's whole store before and after.
- **A key or a menu command acts on the Diagram behind the modal.** The
  contract test covers the keys; the menu bar needs a check by hand in the Mac
  app.
- **Pose on owned steps** (4.5) is the least certain size: 1,907 lines, and no
  precedent for a fold the user can stop inside a private session.
- **The diagram corpus proves less than it seems to.** It never runs the code
  that 4.1 and 4.2 move. For 4.1 its own new test stands in. For 4.2 there are
  only the tests nobody edited and a pass in the browser, because Pose and
  Simulated need a real GPU.
- **Phones.** No committed script here can hold a finger down, move Safari's
  own bars or run the installed app. An agent can do the first two in the
  simulators; the rest needs a real phone.
- **Merges.** `main` moves fast under `CreasePatternPanel.tsx` and
  `diagram/capture/`, so waves 3 and 4 should each land in one go. D26 takes
  the first of the two out of the race.

#### How long

**About 55 to 80 hours with agents at work,** the sum of the steps above.

- **On the calendar it is longer.** On five finished features here the calendar
  ran 1.4 to 6 times the working hours.
- **The unit.** Earlier drafts of this plan said "37–49 agent-days", which
  overstated the time and understated the work. Two finished features were
  planned in that unit: Repeat on 3D (#740) at 16–18 days and Hold still (#773)
  at about 28. Their commits show about 15 and 25 working hours, so a planned
  day has been about 0.9 of an hour, and the old figure means 33–44 hours.
- **Why it grew from there:** reading the code step by step found more to do in
  the tool moves (wave 3), in the tests that have to exist before anything
  moves (1.1 and 4.1), in Pose and layer order on owned steps, in the commit,
  and last in the modal itself (2.2, 2.3 and wave 5), which is 6 to 8 hours and
  not 4 to 5.
- **Steps built side by side are not taken off again.** Those two features
  were built that way too, so the ratio already has it.
- **Least certain:** 3.4, 4.5 and 6.1.

### 11. Decisions

Zach was told on 2026-12-22 that starting accepts the recommendations here, and
said "Okay please start building". So each recommendation below is the decision
until he says otherwise. The ones he made himself are at the end.

**Before the build**

- **D2. Show as in the modal?** Recommend: no Show as control in v0. A new
  step takes the nearest earlier step's way, and the Step pane changes it
  afterwards. The control was proposed only because, under the first D1
  recommendation, Show as decided whether errors block. Errors now always
  block, so nothing in the modal depends on it. *Replaced 2026-12-24 by two
  buttons, Add as folded figure and Add as crease pattern
  (`draw-pattern-add-as.md`).*
- **D3. A picture that cannot be made.** Recommend what section 6 says: the
  modal stays open with the reason and offers "Add as crease pattern", so an
  edit is never lost and no step lands broken.
- **D4. When is the new step made?** Recommend: at commit. Cancel leaves the
  diagram as it was.
- **D5. Drawing from scratch.** Recommend: Edit's square only, 400 units with
  grid 8. Fold's paper shapes can come later. (O1 of the first pass.)
- **D6. An out-of-date linked step before the new one.** Recommend: open on
  Edit's lines for that sheet as they are now, and say in the byline that
  they changed after the step was captured. (O3.)
- **D7. A file with several sheets, imported in the modal.** Recommend:
  import the whole file; the gate blocks with "A step shows one sheet of
  paper: delete the others". (O4.) Importing several patterns from the
  Diagram makes one step per sheet instead (D21).
- **D27. Text labels in an imported file.** `.fold`, `.ori` and `.orh` files can
  carry them, and Edit turns them into text boxes on its canvas. Recommend:
  leave them out, with one line saying so when a file had any (2.5). v0 draws no
  text, and labels kept but never drawn would still stretch Fit
  (`lib/creasePatternViewport.ts:553-555`). They do not come back when the step
  is edited later.
- **D26. Should Edit's side go to `main` first** (1.1 to 1.3, 2.1 and wave 3),
  in a pull request of its own? Recommend yes. It changes nothing on screen but
  for two small fixes (1.3 and 3.7), most work on Edit touches the same files,
  and Edit would run on the moved code for a while before the modal leans on it.
  - The tool moves cannot go alone: the menus need 3.7, a paste needs 1.2, and
    both need the controller. So these steps are built on a branch of their own,
    which the feature branch merges in.
  - The cost is one more pull request to try, with nothing new to see in it. The
    alternative is the usual way: everything on the feature branch, and one pull
    request at the end.

**Words, which the boards show**

- **D8.** The commit button reads "Add step", or "Apply" when it changes a
  step that exists (section 7). That includes Add step ▾ › Draw pattern… with
  one empty step selected, which fills it. The alternative names the step:
  "Add step after step {{number}}" and "Fill step {{number}}". *Since
  2026-12-24 a new step and an empty one have two buttons, which say how the
  step is shown (`draw-pattern-add-as.md`). Edit pattern… keeps "Apply".*
- **D9.** Source reads "Its own pattern · {Show as}", and Pattern says nothing
  while the step is up to date.
- **D10.** With no Edit pattern, an empty step's card offers "Go to Edit" in
  place of "Link…".
- **D11.** With no Edit pattern, the empty step's pattern picker stays in the
  Step pane, with the line "Open a crease pattern in Edit to link one." The
  alternative is to hide it.

**Scope, which can wait**

- **D12.** Turning a linked step into one that owns its pattern: later.
- **D14. The shared CSS.** AGENTS.md says to ask before a shared block moves.
  Recommend moving only the rail's column, out of `cp-panel` and into
  `ToolRailLayout`, as a commit of its own in 3.8. (O7.) The alternative is to
  write that column a third time, inside the modal. The rest stays where it is:
  - `cp-webgl-layer`, `cp-context-panel` and `cp-tool-option` come with the
    components that wear them, and the modal adds no rule to any.
  - `canvas-pill` and its lane, the same: `CanvasHistoryPills`,
    `ToolsTriggerButton` and `PanePill` wear it, and the modal reuses those
    (section 4). The View pill comes to wear it too, in place of its own class
    that shares the rule. If the lane turns out to need a rule, because it cannot sit in
    a plain block, the same question comes back.
- **D15.** Hosting the modal over Edit or Fold later makes every canvas
  singleton per-surface. Not v0. (O10.)
- **D16.** The rail's tool list is the one on board ToolRail: 59 of the 62
  tools on Edit's rail. (The folding commands have no button on Edit's rail.
  They come by key and menu, and the modal refuses them there.) It leaves out
  three tools:
  - Text annotation and the check suppression region, which make canvas
    annotations that the modal's controller does not carry;
  - Pin Vertex, whose pins live in Edit's store, not in the pattern.

  Confirm it at the build. (O13.)

**Raised by the review of the boards**

- **D17. What Edit Pattern… does to the step.** Zach's card call settles that
  an owned step can be edited again. Recommend what section 6 says: Apply
  keeps the step's annotations and changes no later step. It drops the step's
  layer order, which described the old lines, and a toast says so.
  Annotations drawn on the old picture may no longer sit where they pointed.
  The alternative is to ask before applying when the step has annotations.
- **D18. The frame's size.** Recommend a new `size="viewport"`: the whole
  window inside the 16px gutter, because the rail, the canvas and its bar
  need the room (board Main). The alternative is the Layer order dialog's
  `workspace` size, at most 1320 × 880.
- **D20. Grid size in the title bar, with a mouse.** Recommend Grid, Grid size
  and Snapping there (board TitleBar), because with a mouse the modal has no
  View panel (`CpViewControlsPanel.tsx`, where Edit keeps Grid size). On touch
  the View sheet has them. The alternative puts a View button in the bar for a
  mouse too, opening the same sheet, which would also bring line style, line
  width and the rest.

- **D28. Space on Cancel and Add step.** In Edit, Space picks Grid Restricted
  Line even with a button focused, and Enter presses the button. But Edit has no
  Cancel or Add step. Recommend: Space presses a button in the modal's title bar
  or footer that was reached with Tab, as in every other dialog. After a click,
  and on the rail and the canvas bar, it picks the tool, as in Edit. The app can
  already tell the two apart (`focusedByPointer`, `keyboard/focusOrigin.ts:50-52`).
  The alternative is Edit's rule everywhere: Space never presses a button.

**Phones** (section 4, "On a phone")

- **D22. A landscape phone.** Recommend that `size="viewport"` also fill the
  screen under the phone query, so a landscape phone gets the whole screen:
  about 255px of canvas at 844×390, where the bar stays one line. The
  alternative leaves it a window about 358px tall, with about 243px of
  canvas. Phones up to 720px wide are full screen already: about 261px of
  canvas at 667×375.
  - The rule needs the backdrop to know the size (a `data-size` of its
    own), because the 16px gutter is the backdrop's padding (`--gutter`) and
    only the surface carries `data-size` today. The module then restates
    the phone query, so it joins the list in `phoneLayout.test.ts`. So should
    the four modules that already restate it, which the test does not know:
    `ToolRail`, `ToolPickerSheet`, `ViewportToolbar` and `StepFilmstrip`.
  - The open foldability list is capped at min(320px, 100vh − 170px), 220px
    at 390px tall, and starts 64px down. In landscape its last rows run past
    the canvas, where the frame's body clips them
    (`CpDiagnosticHud.module.css:82`). Recommend the panel take its cap from
    the canvas's height rather than the viewport's, in Edit too (1.3). The
    alternative accepts the cut.
- **D23. Back.** Recommend that Back close the modal and stay in the
  Diagram, as a phone expects of a dialog: the modal pushes a history entry
  when it opens and takes it back when it closes another way. While the
  pattern has changed, Back asks the discard question first. The app keeps
  one route blocker: `useWelcomeDiscardGuard`'s predicate also blocks while
  the modal's pattern has changed, and asks the pattern's question first,
  then the project's when the next path is the start screen. A second
  `useBlocker` would silence it: React Router (7.18.1) runs only the last
  blocker registered. The same holds on a computer, for the browser's Back.
  The alternative is the Layer order dialog's way: Back leaves the Diagram
  as it does today, and the modal closes with it, asking first while the
  pattern has changed.
- **D24. Touch sizes.** The card's verbs (26px), the Step pane's rows (28px)
  and the foldability panel's rows (about 29px) are under the 44px touch
  target, and what this work adds to them inherits that. Recommend leaving
  them as their neighbours are, and sizing those components for touch in a
  change of their own, because it changes every card, pane and panel. The
  alternative grows them in this work.

**Importing several patterns** (section 7)

- **D21. The details.** Each has a recommendation.
  - *A file with no closed border.* Today it adds an empty "Fold unavailable"
    step and puts the lines in Edit. Recommend: refuse it, with "No sheet of
    paper was found: the pattern needs a closed border."
  - *The asset cap.* Recommend 8 MiB (section 6). Over the
    cap, only that sheet is refused, with its size and the limit. Defox's
    2 MiB holds about 9,500–11,500 lines and would refuse designs that import
    today.
  - *Formats.* Recommend `.cp` and Defox only, as today. `.fold`, `.ori` and
    `.orh` carry aux lines, circles and texts, and the sheet index places only
    lines.
  - *A file with several sheets* makes one step per sheet here, while the
    modal's own import blocks until the others are deleted (D7). Recommend
    keeping both.
  - *Undoing the delete of a very large import.* Diagram history is capped at
    64 MB, so a big enough delete cannot be undone. Today those lines sit in
    Edit's document, untouched by the delete. Recommend accepting it: pictures
    already work this way.

**Settled by Zach**

- **D1. Foldability errors always block**, whatever the step shows. Zach,
  2026-12-22: "lets just always block on foldability errors for now". Section
  5 has the rules. The case that may bring this back: "Valley fold in half
  both ways" is two crossing valleys, and its centre breaks Maekawa (four
  valleys, no mountains), so while the rule blocks that step cannot be added
  with both drawn as folds. With the earlier fold drawn as an aux line it
  passes: the check counts only edges, mountains and valleys
  (`crates/oristudio-cp/src/checks.rs:416-424`). *Changed by Zach on
  2026-12-24, for that very step: errors block a folded figure, and not a
  crease pattern (`draw-pattern-add-as.md`).*
- **D25. The panel** is Edit's foldability panel, where Edit has it: the
  canvas's top-right corner (section 5). Zach, 2026-12-22: "can you just use
  the same foldability ui in the top left instead of this", then "foldability
  should be top right, i misspoke earlier".
- **The phone's header** holds the title, the step and the close button. The
  rest is in a View sheet that a pill next to Tools opens (section 4, "On a
  phone"). Zach, 2026-12-22: "on phone all this crap in the header shoud just
  be in a view button next to tools that pops out on the right hand side, like
  in edit".
- **The keys** are Edit's (section 4, "Keys"). Zach, 2026-12-22: "Note that
  shortcuts should work in the same way as edit."
- **Edit Pattern…** is at the top of the card menu, and the card has an icon
  for it (section 7). Zach, 2026-12-22: "i think edit pattern should be a root
  level item here. And there should be a new icon in top right of the card
  next to annotate and pose if the step is crease pattern".
- **D13. Importing several patterns makes a step that owns its pattern for
  each one**, and adds nothing to Edit (section 7, "Importing several
  patterns"). Zach, 2026-12-22: "the import flow if you import a bunch of
  crease patterns should import them so they can be edited in modals
  individually, instead of importing all the stuff into the edit workspace".
- **The icon** is a crease pattern with a pencil (section 7, "Words and
  icon"). Zach, 2026-12-22: "the icon should be a crease pattern (like idk a
  bird base or preliminary base with an pencil next to it / over it or
  something)", and "preliminary base definitely the right icon".
- Edit's suppressions do not carry over, because the pattern is a document of
  its own.
- **D19. Phones get the modal**, laid out as Edit lays itself out on a phone
  (section 4, "On a phone"). Zach, 2026-12-22: "can you design for mobile as
  well?" The plan had recommended refusing there, as Annotate does.

**Settled since the first pass:** O12 (a private session, not document slots)
and O5 (editing one step's pattern never changes another's) by "It should be
separate". O2 is section 8. O9 does not arise in v0. O8 and O11 are
measurements for the build.

## Affected Areas

- `apps/web/src/engines/cpTaskSession.ts`, a no-timeout mode for folds a user
  can stop, and `cpLongSession.ts` (new), a session the modal holds.
- In `apps/web/src/store/workspaceStore/`: `slices/projectSlice.ts`,
  `slices/historySlice.ts`, `cpHistory.ts`, `cpSelectedLines.ts` and
  `oristudioCpRuntime.ts` give their editing code to `cp-editor/` and keep what
  only Edit does (section 2). New beside them: `editCpEditor.ts`, Edit's
  controller, and `patternEditorPorts.ts`, what the modal shares with the app.
- **The tool code** (section 3): `components/panels/CreasePatternPanel.tsx`
  gives it up to `cp-workspace/editing/` (new: Edit's provider, the hooks and
  `CpEditingSurface.tsx`), with pure pieces going to `cp-workspace/tools/` and
  `cp-workspace/picking/`. The parts that stop reading Edit's store:
  `cp-workspace/foldAngle/`, `cp-workspace/toolOptions/useCpGridWidth.ts`,
  `cp-workspace/tools/usePickToolSelectionReset.ts`,
  `cp-workspace/camera/useCpDocumentCamera.ts`,
  `cp-workspace/contextMenu/useCpCanvasContextMenu.ts` and
  `menus/context/useContextMenuController.ts`. In
  `CreasePatternWebglCanvas.tsx`, the Hold still pick as a prop and a cancel
  the modal can call. The panel's line cap in `apps/web/eslint.config.js`
  comes down with each step.
- `apps/web/src/cp-workspace/diagnostics/`: `checkGate.ts` (new), and
  `useCpDiagnosticList.ts` reading the controller.
- `apps/web/src/components/ui/ModalFrame.tsx` and its module: the `viewport`
  size and its layer. `components/ui/useModalDialog.ts`:
  `returnFocus` may be a function, asked as the dialog closes.
- **The canvas bar** (3.6), out of the panel into `cp-workspace/`: its wiring, the
  crease-angle field and the camera state behind them; and
  `cp-workspace/cpOverlayViewStore.ts`, cleared as its canvas goes.
- **New in `components/ui/`:** `DrawPatternIcon.tsx`, the footer's note out of
  `components/layer-order/LayerOrderDialogFrame.tsx`, and the drop zone,
  moved out of `components/fold/import/FoldImportPicker.tsx` into a component
  of its own.
- `apps/web/src/App.tsx`: the editor mounts right after the Layer order dialog,
  so Settings, the exports and the discard confirmation show over it.
- The Measure tool's "Model units (Oriedita)" string, in all 8 locales
  (section 9).
- **Keys and menus** (section 4, "Keys"): `keyboard/dialogShortcuts.ts` (a
  dialog's scopes and handlers), `keyboard/shortcutDispatcher.ts` (which keys a
  registered dialog gets), `components/ui/ModalFrame.tsx` (the prop),
  `commands/menuActions.ts` (the dialog on top is asked first, and seven more
  commands are held behind any dialog), `store/workspaceStore/capabilities.ts`
  and `useWorkspaceCapabilities.ts` (the dialog's rows), `menus/useTauriNativeMenu.ts`
  and `menus/context/useContextMenuController.ts` (which show them), and
  `store/workspaceStore/slices/clipboardSlice.ts` (copy and paste for a pattern
  they are given).
- **The View sheet:** `components/WorkspaceViewDrawer.tsx` and its rules in
  `theme.css`, split into a shared `components/ui/ViewSheet.tsx` and
  `components/ui/ViewTriggerButton.tsx`, each with a module of its own;
  `components/panels/CpViewControlsPanel.tsx` reading the controller.
- **New:** `apps/web/src/cp-editor/` (the door `cpEditorGateway.ts`, the
  controller's type and context, the shared rules, edits and undo, the kernel
  binding, the menu verbs, and the modal's own `privateCpEditor.ts`),
  `lib/cpPatternText.ts`, and `components/cp-editor/`: `CpEditorModal.tsx` with
  its module, and the mount that registers it. Until wave 5 it shows the pattern
  in `cp-workspace/surface/PaperPane.tsx`, which does not change.
- **One test for "is this a crease pattern file"** (2.5): `lib/fileDrop.ts`,
  `fold/io/foldImportFiles.ts` and `diagram/pages/titleBlockPatternFile.ts`.
- **Storage** (section 6): `diagram/document/diagramDocument.ts` (the source
  marker, the asset kind, `isPictureAsset`, `withReferencedAssets`, commits)
  and `diagram/document/diagramFile.ts` (keys, readers, writers, size cap).
- **Pictures without Edit** (section 6). New: `patternSource.ts`,
  `ownedPattern.ts`, `ownedPatternSession.ts` and `loadedCpDocument.ts` in
  `diagram/capture/`; `diagramPatternSources.ts` and `diagramPatternStep.ts` in
  `store/workspaceStore/`; `lib/handleCounts.ts`; and
  `diagram/editBoundary.test.ts`. Changed:
  `store/workspaceStore/diagramCapture.ts`, and in `diagram/capture/`:
  `captureFolded.ts`, `poseController.ts`, `useDiagramLinkedPose.ts`,
  `useDiagramSimulatedPose.ts`, `diagramLinks.ts`, `useLinkStatus.ts`,
  `useStepLink.ts`, `captureQueue.ts`, `stepCaptureActions.ts`,
  `stepLayerOrderActions.ts`, `stepViewModels.ts`, `stepSheetNow.ts` and
  `stepSolutionCursor.ts`. Also
  `diagram/xray/useXRayStanding.ts`, `store/workspaceStore/diagramZoom.ts`,
  `cp-workspace/folded/foldedFigureHandles.ts` (a registry per session),
  `cp-workspace/sheets/cpSheetArtifacts.ts`, `scripts/diagram-dataset/run.mjs`
  and `apps/tauri/src-tauri/src/cp_engine.rs` (8 sessions).
- **The way in and out** (sections 6 to 8): `diagram/pattern/` (new:
  `patternEditorActions.ts`, `commitPattern.ts`, `previousPattern.ts`) and
  `cp-workspace/sheets/cutSheet.ts` (new).
- **Diagram UI:** `diagram/actions/diagramActions.ts` (`draw-pattern` and
  `edit-pattern`, and the menu's top group), `diagram/actions/diagramActionIcons.tsx`,
  `diagram/useDiagramActions.ts`, `diagram/capture/useDiagramPatternSheets.ts`,
  `diagram/actions/diagramStepHeldFaceActions.ts` (two hints that name Edit),
  `components/diagram/*` (among them `DiagramStepCard.tsx` for the card icon,
  `DiagramPageStepInspector.tsx` for the header icon, `DiagramStepPicture.tsx`
  for the pane's verbs and `DiagramStepDetail.tsx` for an empty step opened on
  its own), `components/panels/DiagramPanel.tsx`, and `lib/unsavedWork.ts` (the
  modal's draft counts as unsaved work).
- **Importing several patterns** (D13):
  - `diagram/import/`: `importJob.ts`, `prepareCp.ts`, `stepImportActions.ts`,
    and `DiagramImportDialog.tsx` with its module;
  - `store/workspaceStore/diagramBatchImport.ts` and `batchPlacement.ts`;
  - compound undo: `compoundHistory.ts`, `historySlice.ts`, `diagramSlice.ts`,
    `snapshotHistory.ts`, `diagramState.ts`, `store.ts` and `types.ts`;
  - optionally the kernel's append: `crates/oristudio-cp/src/batch_append.rs`,
    the wasm bridge, and the Tauri command and its lists;
  - `docs/analytics.md`, and `implementation-plans/diagram-import-defox-and-batch.md`
    marked superseded.
- `apps/web/src/analytics/events.ts`, `trackDiagram.ts` and `countedUses.ts` (a
  use counted by operation and surface), and `apps/web/public/locales/*`.
- **Phones** (section 4, "On a phone"):
  - `components/CanvasPillLane.tsx` and `components/ui/tools/ToolsTriggerButton.tsx`,
    reused; `components/CanvasHistoryPills.tsx` and
    `hooks/useCanvasHistoryPills.ts` (the pills taking props);
  - `cp-workspace/toolCatalog/`: `CpToolPickerSheet.tsx` and
    `CpToolPickerFavorites.tsx` (rendered in the modal, the catalogue filter,
    the drag's index), `useCpFavoriteToolbarGroup.tsx` (the filter), and a
    trigger hook that is not Edit's, since `useCpToolsTrigger` answers only
    in Edit;
  - `components/panels/CpContextToolPanel.tsx` (`inside` and `height` passed
    through; the desktop frame needs `inside` too);
  - `components/ui/ModalFrame.tsx` and its module, and `phoneLayout.test.ts`
    (D22: the backdrop's size); `CpDiagnosticHud` (D22: the list's cap);
  - `routing/useWelcomeDiscardGuard.ts` (D23: the one blocker, widened),
    `routing/appRouter.tsx` (`navigateTo` with state), and
    `useClosedWhenLeft` moved out of
    `components/layer-order/LayerOrderDialogMount.tsx` into a shared hook;
  - `analytics/events.ts` and `docs/analytics.md` (the sheet's event and the
    favourites' surface).
- **Tests and scripts:** `components/panels/cpToolContract.test.tsx` and its
  support file (new), `store/workspaceStore/diagramCaptureSeam.wasm.test.ts`
  (new), `scripts/cp-tools-check.mjs` (new: draws in Edit and in the modal and
  compares), `scripts/lib/canvasShots.mjs` (new: helpers out of
  `layer-order-dialog-check.mjs`), and `scripts/diagram-import-check.mjs` (the
  import no longer adds to Edit).
- **Shared CSS:** the rail's column in `cp-panel`, into
  `components/ui/ToolRailLayout.tsx` (new), which `CreasePatternPanel.tsx` and
  `DiagramStepDetail.tsx` then use (D14;
  `implementation-plans/scoped-css.md`). AGENTS.md says to ask first, and D14 is
  the answer.

## Checklist

A tick says a step is built and reviewed, not that it is on `main`. Steps 1.1 to
1.3, 2.1 and 3.1 to 3.9 are Edit's side and go to `main` first, in a pull request
of their own (D26). The others are on `claude/crease-pattern-editor-modal`.

- [x] Feasibility research: runtime, tools, CAMV, Diagram, Fold, modals, visual kit
- [x] Storage decision: the step owns its pattern (Zach, 2026-12-21)
- [x] Storage research for a step-owned pattern, cross-checked (section 6)
- [x] Boards on the canvas: the editor, blocked, empty, discard, the rail, the title bar (it replaced the View menu), entry points
- [x] Boards for a step that owns its pattern: Edit pattern, its Step pane, its card menu
- [x] D1, the panel, Edit Pattern… at the menu's top with a card icon, and D13 settled (Zach, 2026-12-22)
- [x] Boards redrawn for them: Edit's panel, closed and open (Blocked, BlockedList); the card's icon and menu (OwnedStepMenu); the pane's verbs (OwnedStepPane)
- [x] Importing several patterns: design and estimate (D13), cross-checked (section 7)
- [x] The icon drawn: a preliminary base with a pencil (board Icon); the base settled (Zach, 2026-12-22)
- [x] Two reviews of the boards and this plan against the code, each finding checked by a second agent; the fixes applied
- [x] D19 settled: the modal works on phones (Zach, 2026-12-22)
- [x] Phone boards drawn: the modal, its Tools sheet and "…" menu, blocked, empty, discard; the Diagram's entry points on a phone
- [x] The phone boards and their plan text reviewed against the code, each finding checked by a second agent; the fixes applied
- [x] D25 settled: the panel is top right, as in Edit (Zach, 2026-12-22)
- [x] Phone boards redrawn: a one-line bar, and the View pill and its sheet (PhoneView) (Zach, 2026-12-22)
- [x] The other decisions, D2–D12, D14–D18, D20–D24 and D26–D28: as recommended, by Zach's go (2026-12-22)
- [x] The keys are Edit's: read in the code and tried in Edit (Zach, 2026-12-22)
- [x] The build plan, step by step (section 10)
- [x] #825, #835 and the Shift+F fix (#838) on `main` (2026-12-22)
- [x] The Shift+F fix in Edit (#838)
- [x] 1.1 Edit's tools pinned: the tests and the drawing script
- [x] 1.2 Editing, apart from Edit's store
- [x] 1.3 The frame, the drop zone and the panel
- [x] 1.4 The pattern in the file
- [x] 1.5 An engine an editor can hold
- [x] 2.1 The controller
- [x] 2.2 The modal's own editor
- [x] 2.3 The door, the frame and a view
- [x] 2.4 Checks and the gate
- [x] 2.5 Start, import and close
- [x] 2.6 Owned steps told apart
- [x] 2.7 Landing a drawn pattern
- [x] 2.8 Draw pattern… (the first try)
- [x] 3.1 Edit on the shared edits
- [x] 3.2 Dead code, then pure code
- [x] 3.3 The armed tool
- [x] 3.4 Input on the canvas
- [x] 3.5 Escape, keys and the camera
- [x] 3.6 The shared surface and its bar
- [x] 3.7 Keys and menus in a dialog
- [x] 3.8 The rail's column, the pills and the View sheet
- [x] 3.9 The menus and the tool list
- [x] 4.1 The pattern source, for captures
- [x] 4.2 The rest of the pattern source, and its guard
- [x] 4.3 An engine of the step's own
- [x] 4.4 Folded, Simulated and Refresh on owned steps
- [x] 4.5 Pose on owned steps
- [x] 4.6 Shown like the step before
- [x] 5.1 The canvas, the rail and the bar in the modal
- [x] 5.2 Every key answered
- [x] 5.3 Edit left alone
- [x] 6.1 The phone layout
- [x] 6.2 Edit Pattern…
- [x] 6.3 Empty steps and the empty diagram
- [x] 6.4 The previous pattern
- [x] 6.5 Layer order and Copy view on owned steps
- [x] 7.1 Importing several patterns
- [x] 7.2 What the old import leaves behind
- [ ] 8.1 Checked on the web, the Mac app, an iPhone and an Android phone
  - [x] The web, in Chromium, WebKit and Firefox, on a development and a
    production build: every way in, every Show as, save and reopen, undo across
    the commit, a pattern with errors, an engine that dies mid-draw, the
    browser's Back (2026-12-23)
  - [x] Keys and both wheel settings beside Edit, with keys moved in Settings and
    with a sheet open; an iPad simulator with a keyboard; Control instead of
    Command, in a Chromium that says it is Windows (2026-12-23)
  - [x] The Mac app, a debug build, with its menu bar (2026-12-23)
  - [x] A phone's layout in an Android 14 emulator, a tablet's in an iPad
    simulator, both turned on their sides; all nine languages down to 320 px
    (2026-12-23)
  - [x] The numbers: 0 of 420 diagram steps changed, no difference in 83
    gestures, about 10,000 creases as fast as in Edit (2026-12-23)
  - [x] 38 real diagrams: drawing on from a step, adding it, undoing it; and
    random walks through the window, 15,000 actions in the three browsers
    (2026-12-23)
  - [x] The final pull request's preview (2026-12-23)
  - [ ] An iPhone, and five minutes with a real phone
  - Windows and Linux: no machine for them; the pull request says so
