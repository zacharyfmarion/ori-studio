import type { MenuActionId } from '../commands/menuActions';
import { cpVariantHostAction } from '../lib/cpToolVariants';
import {
  cpActionById,
  ORISTUDIO_CP_ACTIONS,
  type OristudioCpActionId,
} from '../lib/oristudioCpActions';
import { ORIEDITA_DEFAULT_HOTKEYS } from '../lib/orieditaImport/orieditaDefaultHotkeys.generated';
import { parseOrieditaKeyStrokeStrict } from '../lib/orieditaImport/parseKeyStroke';
import { isApplePlatform } from '../lib/platform';
import { isDesktopRuntime, isWindowsPlatform } from '../platform/runtime';
import type { EditingContext } from '../workspaces/editingContext';

/**
 * Scopes are searched front-to-back, so a more specific one wins a chord it
 * shares with a broader one. The conditional scopes come first, each pushed
 * only while its surface owns the keyboard ({@link CONDITIONAL_SHORTCUT_SCOPES});
 * then the ones a stack has by its editing context
 * ({@link CONTEXT_SHORTCUT_SCOPES}).
 */
export type ShortcutScope = ConditionalShortcutScope | (typeof CONTEXT_SHORTCUT_SCOPES)[number];

/**
 * The scopes in the stack only while a surface holds the keyboard, front to
 * back: the order `shortcutScopeStackForContext` pushes them in, and the
 * precedence the conflict rules read. A surface holds the keyboard by
 * registering an executor for the scope's `target`, which is also the target
 * its bindings dispatch to (`registerConditionalScopeExecutor`). `onlyIn`
 * names the one editing context a scope is pushed in; `null`, any.
 *
 * Every executor answers whether it claims the chord, and a decline lets the
 * next scope have it (`ShortcutExecutors`):
 *
 * - `simulator` — a focused inline window on the Edit canvas, or the Simulate
 *   workspace. Ahead of everything: without it, the simulator's bare letters
 *   (F, C, R, L) and Space would fight the CP tools bound to the same keys, and
 *   Space is already space-to-pan on the Edit canvas. It declines the tool
 *   verbs where there are no tools — an inline window has none — so its Escape
 *   never swallows `viewport.cancel`, and O and P stay live beneath it.
 * - `references` — the References workspace, so its arrows and zoom keys never
 *   reach the Edit canvas. It claims every chord: none of its verbs ever
 *   stands down.
 * - `diagram-place`, `diagram-path`, then `diagram` — the Diagram workspace,
 *   one executor for all three, and only in the Diagram's own context, so none
 *   ever stacks with `crease-pattern`. The Pages view's placement claims the
 *   arrows and Undo in `diagram-place` to nudge a placed part, and declines
 *   them otherwise. Annotate's Edit Path claims the arrows in `diagram-path`
 *   to nudge a selected node (decision 6), and declines them otherwise, so they
 *   fall through to the steps. The steps' arrows and Enter decline in turn
 *   while a focused control uses the key — a tab strip its arrows, a button
 *   its Enter — instead of taking it away.
 * - `fold` — the Fold workspace, only in its own context, as the Diagram's:
 *   its steps' arrows, tool letters and Enter (`implementation-plans/fold-workspace.md`,
 *   D14) never stack with `crease-pattern`, and its executor declines while a
 *   focused control owns the key. Registered before its bindings, which land
 *   with the Fold panel ({@link FOLD_SHORTCUTS}).
 */
export const CONDITIONAL_SHORTCUT_SCOPES = [
  { scope: 'simulator', target: 'simulator', onlyIn: null },
  { scope: 'references', target: 'references', onlyIn: null },
  { scope: 'diagram-place', target: 'diagram', onlyIn: 'diagram' },
  { scope: 'diagram-path', target: 'diagram', onlyIn: 'diagram' },
  { scope: 'diagram', target: 'diagram', onlyIn: 'diagram' },
  { scope: 'fold', target: 'fold', onlyIn: 'fold' },
] as const satisfies readonly {
  scope: string;
  target: ConditionalShortcutTarget;
  onlyIn: EditingContext | null;
}[];

export type ConditionalShortcutScope = (typeof CONDITIONAL_SHORTCUT_SCOPES)[number]['scope'];

/**
 * Behind every conditional scope, front to back, the ones a stack has by its
 * editing context: `viewport` and `global` always, `crease-pattern` while the
 * crease pattern is what is being edited. All three are what a dialog that
 * edits a crease pattern answers (`registerModalShortcuts`).
 */
export const CONTEXT_SHORTCUT_SCOPES = ['viewport', 'crease-pattern', 'global'] as const;

export type ViewportShortcutId =
  | 'viewport.zoomIn'
  | 'viewport.zoomOut'
  | 'viewport.fit'
  | 'viewport.actualSize'
  | 'viewport.pan'
  | 'viewport.rotateCcw'
  | 'viewport.rotateCw'
  | 'viewport.resetRotation'
  | 'viewport.cancel'
  | 'viewport.delete'
  | 'viewport.simulateSelectionInline'
  | 'viewport.contextMenu'
  | 'viewport.solveAnglesPrevious'
  | 'viewport.solveAnglesNext'
  | 'viewport.solveAnglesApply';
export type SimulatorShortcutId =
  | 'simulator.playPause'
  | 'simulator.foldForward'
  | 'simulator.foldBackward'
  | 'simulator.foldEnd'
  | 'simulator.foldStart'
  | 'simulator.replay'
  | 'simulator.resetView'
  | 'simulator.zoomIn'
  | 'simulator.zoomOut'
  | 'simulator.toggleFaces'
  | 'simulator.toggleCreases'
  | 'simulator.toggleLighting'
  | 'simulator.exportView'
  | 'simulator.setUpright'
  | 'simulator.tool.orbit'
  | 'simulator.tool.pin'
  | 'simulator.tool.pull'
  | 'simulator.tool.exit'
  | 'simulator.pins.clear'
  | 'simulator.pins.throughLayers'
  | 'simulator.pull.springBack';
export type ReferencesShortcutId =
  | 'references.nextStep'
  | 'references.previousStep'
  | 'references.nextCandidate'
  | 'references.previousCandidate'
  | 'references.nextWay'
  | 'references.previousWay'
  | 'references.recompute'
  | 'references.toggleLandmarksFirst'
  | 'references.resetView'
  | 'references.zoomIn'
  | 'references.zoomOut'
  | 'references.clearTarget'
  | 'references.playFold'
  | 'references.exportStep'
  | 'references.exportAllSteps'
  | 'references.exportStepSvg'
  | 'references.exportStepPng';
export type DiagramShortcutId =
  | 'diagram.previousStep'
  | 'diagram.nextStep'
  | 'diagram.firstStep'
  | 'diagram.lastStep'
  | 'diagram.openStep'
  | 'diagram.moveStepEarlier'
  | 'diagram.moveStepLater'
  | 'diagram.extendSelectionEarlier'
  | 'diagram.extendSelectionLater'
  | DiagramAnnotateShortcutId
  | DiagramPathShortcutId
  | DiagramPlacementShortcutId;

export type DiagramPlacementShortcutId =
  | `diagram.nudgePlacement${'Left' | 'Right' | 'Up' | 'Down'}${'' | 'Large'}`
  | 'diagram.placementUndo';

/** Annotate's tools and Flip arc: live only while a step is open in Annotate. */
export type DiagramAnnotateShortcutId =
  | 'diagram.toolEditPath'
  | 'diagram.toolValleyArrow'
  | 'diagram.toolMountainArrow'
  | 'diagram.toolFoldUnfoldArrow'
  | 'diagram.toolPleatArrow'
  | 'diagram.toolPushArrow'
  | 'diagram.toolWhiteArrow'
  | 'diagram.toolSolidArrow'
  | 'diagram.toolRepeatArrow'
  | 'diagram.toolLine'
  | 'diagram.toolValleyLine'
  | 'diagram.toolMountainLine'
  | 'diagram.toolHiddenLine'
  | 'diagram.toolSolidLine'
  | 'diagram.toolLabel'
  | 'diagram.toolCircle'
  | 'diagram.toolStar'
  | 'diagram.toolEye'
  | 'diagram.toolRightAngle'
  | 'diagram.toolCallout'
  | 'diagram.toolAngleBisector'
  | 'diagram.toolDivisions'
  | 'diagram.toolCloseUp'
  | 'diagram.toolEnlarge'
  | 'diagram.toolEnlargeFrame'
  | 'diagram.toolOval'
  | 'diagram.toolRectangle'
  | 'diagram.toolShade'
  | 'diagram.toolXRay'
  | 'diagram.flipArc';

/** Nudging the node Edit Path has selected: live only while it has one (`diagram-path`). */
export type DiagramPathShortcutId =
  | 'diagram.nudgeNodeLeft'
  | 'diagram.nudgeNodeRight'
  | 'diagram.nudgeNodeUp'
  | 'diagram.nudgeNodeDown'
  | 'diagram.nudgeNodeLeftLarge'
  | 'diagram.nudgeNodeRightLarge'
  | 'diagram.nudgeNodeUpLarge'
  | 'diagram.nudgeNodeDownLarge';
/**
 * The Fold workspace's verbs ({@link FOLD_SHORTCUTS}), one block per surface
 * that binds them, answered by the one executor the Fold panel registers
 * (`fold/sequence/foldKeys.ts`), which hands each id to the surface that owns
 * it.
 */
export type FoldShortcutId =
  // The steps and their branches (the sequence chrome).
  | 'fold.previousStep'
  | 'fold.nextStep'
  | 'fold.previousBranch'
  | 'fold.nextBranch'
  // The canvas's tools: the folds and the Divide line, the line modes, the
  // model verbs, the moving side, the axiom's roots and the commit.
  | 'fold.toolValley'
  | 'fold.toolMountain'
  | 'fold.toolPrecrease'
  | 'fold.toolInsideReverse'
  | 'fold.toolCrimp'
  | 'fold.toolPleat'
  // The vertex folds.
  | 'fold.toolSquash'
  | 'fold.toolPetal'
  | 'fold.toolRabbitEar'
  | 'fold.toolSwivel'
  | 'fold.toolDivideLine'
  // The sinks.
  | 'fold.toolOpenSink'
  | 'fold.toolClosedSink'
  | 'fold.toolUnsink'
  | 'fold.adjustSpread'
  | 'fold.turnOver'
  | 'fold.rotate'
  | 'fold.toolAdjustOrder'
  | 'fold.toolCollapse'
  | 'fold.lineAxiom1'
  | 'fold.lineAxiom2'
  | 'fold.lineAxiom3'
  | 'fold.lineAxiom4'
  | 'fold.lineAxiom5'
  | 'fold.lineAxiom6'
  | 'fold.lineAxiom7'
  | 'fold.lineFree'
  | 'fold.lineCrease'
  | 'fold.swapSide'
  // A precrease's extent: the whole line, a segment, a pinch.
  | 'fold.cycleExtent'
  | 'fold.previousCandidate'
  | 'fold.nextCandidate'
  | 'fold.commit'
  // The sequence verbs a key runs through their menu rows (`fold.repeat`,
  // `fold.unfold-to`): Repeat on the other side, Unfold to step.
  | 'fold.toolRepeat'
  | 'fold.toolUnfoldTo'
  // The folded pane's 3D views, on a 3D state: Top view, Reset view, Face this paper.
  | 'fold.topView'
  | 'fold.resetView'
  | 'fold.facePaper'
  // The 3D Rotate window's Set upright, while that window is open.
  | 'fold.setUpright';
export type ShortcutActionId =
  | MenuActionId
  | OristudioCpActionId
  | ViewportShortcutId
  | SimulatorShortcutId
  | ReferencesShortcutId
  | DiagramShortcutId
  | FoldShortcutId;

/**
 * The ids each conditional surface's executor answers, by the `target` its
 * bindings dispatch to — one executor per surface, though the Diagram's
 * answers two scopes ({@link CONDITIONAL_SHORTCUT_SCOPES}).
 */
export interface ConditionalShortcutIds {
  simulator: SimulatorShortcutId;
  references: ReferencesShortcutId;
  diagram: DiagramShortcutId;
  fold: FoldShortcutId;
}
export type ConditionalShortcutTarget = keyof ConditionalShortcutIds;
export type ShortcutTarget = 'menu' | 'cp-action' | 'viewport' | ConditionalShortcutTarget;
export type ReservedKeyClassification = 'allowed' | 'soft-reserved' | 'hard-reserved';

export interface KeyChord {
  key: string;
  primary?: boolean;
  ctrl?: boolean;
  meta?: boolean;
  alt?: boolean;
  shift?: boolean;
}

export interface ShortcutDefinition {
  id: ShortcutActionId;
  label: string;
  category: string;
  scope: ShortcutScope;
  target: ShortcutTarget;
  defaultChord: KeyChord | null;
  defaultChords: KeyChord[];
  upstreamAction?: string;
  /**
   * Whether the chord, held with ⌘/Ctrl, still reaches the app while a form
   * control has focus. A control keeps the keys it uses; Save is not one of
   * them, and a browser left to answer ⌘S itself opens Save Page As.
   */
  inFormControls?: boolean;
  /**
   * Whether the chord still reaches the app from inside the barrier dialog on
   * top (`data-shortcut-barrier`), when that dialog answers it. Every other key
   * aimed into one is the dialog's alone, unless it answers all of Edit's keys
   * (`registerModalShortcuts`).
   *
   * Undo and Redo only. A dialog that keeps a history of its own
   * (`registerModalHistory`) takes them for that history, through these same
   * bindings, so a chord the user added to Undo works there too, and the key
   * and the menu bar's Undo stay one verb.
   */
  inBarrierDialogs?: boolean;
}

export type ShortcutOverrides = Partial<Record<ShortcutActionId, KeyChord[] | null>>;

/**
 * Which keyboard layout `defaultChords` resolves against. A standing preference,
 * not a per-lookup detail: `oriedita` puts M/V/L on the line types, F on fold and
 * R on mirror, the way upstream ships them.
 */
export type ShortcutDefaultsSource = 'ori-studio' | 'oriedita';

/** Everything a lookup needs: the active layout, and what the user changed on it. */
export interface ShortcutResolution {
  overrides?: ShortcutOverrides;
  /** Defaults to `'ori-studio'`. */
  defaultsSource?: ShortcutDefaultsSource;
}

/**
 * A bare overrides map is still accepted, because the render sites that only
 * ever had overrides read worse wrapped in `{ overrides }`. The two shapes never
 * collide: neither key is a {@link ShortcutActionId}.
 */
export type ShortcutResolutionInput = ShortcutOverrides | ShortcutResolution;

function resolutionOf(input: ShortcutResolutionInput): ShortcutResolution {
  if ('overrides' in input) return input;
  if ('defaultsSource' in input) return input;
  // `ShortcutActionId` includes a `cp.action.${string}` pattern, so TypeScript
  // cannot rule the resolution shape out of the remaining branch on its own.
  return { overrides: input as ShortcutOverrides };
}

const ALWAYS_AVAILABLE_DEFAULT_SHORTCUTS = new Set<ShortcutActionId>(['edit.undo', 'edit.redo']);

export interface ShortcutRegistryDiagnostics {
  unmappedOrieditaActions: string[];
  duplicateDefaultChords: Array<{
    scope: ShortcutScope;
    chord: string;
    actionIds: ShortcutActionId[];
  }>;
  reservedDefaultChords: Array<{
    actionId: ShortcutActionId;
    chord: string;
    classification: Exclude<ReservedKeyClassification, 'allowed'>;
  }>;
}

/**
 * Default keystrokes keyed by Oriedita `upstreamAction`.
 *
 * Only crease-pattern tool actions are *driven* by this table (see
 * {@link defaultChordForCpAction}); the menu/global entries below are kept as
 * upstream reference, since those chords are declared in {@link MENU_SHORTCUTS}.
 *
 * The single-key layout follows Robert Brandon Wong's Oriedita-optimized
 * scheme: the left hand rests on the home row and drives the frequent tool and
 * line-type switches while the right hand stays on the mouse. Departures from
 * upstream Oriedita are marked "Ori Studio deviation".
 */
const ORIEDITA_DEFAULTS: Record<string, string> = {
  // -- Tool / mode (left hand, upper row) --------------------------------
  selectAction: 'Q',
  moveAction: 'W',
  copyAction: '2',

  // -- Line types (left-hand home row) -----------------------------------
  colRedAction: 'A', // Mountain
  colBlueAction: 'S', // Valley
  colBlackAction: 'D', // Edge
  colCyanAction: 'F', // Auxiliary
  // Ori Studio addition: no Oriedita equivalent, because Oriedita creases are
  // always a full +/-180. Shift+F sits in the same left-hand family as the line
  // types it complements and leaves A/S/D/F untouched.
  //
  // This is the *selection* verb — set the angle on what is selected. Its
  // sibling is `cp.setActiveCreaseAngle` in MENU_SHORTCUTS, the pen: what an
  // angle the creases you are about to draw. Two chords because they are two
  // moments, not two ways of saying one thing.
  OriStudioSetFoldAngle: 'shift F',

  // -- Draw / construct --------------------------------------------------
  drawCreaseFreeAction: 'Z', // free line
  // Ori Studio addition: upstream Oriedita has no Space handler at all, but the
  // grid-restricted line is frequent enough to deserve the biggest key, and it
  // pairs with Z for the free line.
  drawCreaseRestrictedAction: 'SPACE',
  perpendicularDrawAction: 'Y',
  angleBisectorAction: 'B',
  // Upstream's own binding, kept exactly. Ori Studio merges the two lengthen
  // tools into one rail tool whose colour mode is a tool param, and a chord
  // bound to a variant by name arms the merged tool *in that variant's mode* --
  // so E still means "extend, keeping each crease's colour", and the rail lights
  // up on Extend Line while it does.
  lengthenCrease2Action: 'E',
  makeFlatFoldableAction: 'T', // flat-foldable line (the rail-visible tool)
  deg2Action: 'R', // radial / angle-restricted snapping (22.5, 30, 15 deg)
  fishBoneDrawAction: 'H', // Oriedita labels this button "gridFill"
  rabbitEarAction: 'ctrl B',
  // Upstream's chord, restored when Reflect Through Lines returned to the rail.
  // `primary+r` is soft-reserved — browsers reload on it — so on the web build
  // this is a chord the user may well have to move. It is upstream's, the rail
  // button reaches the tool without it, and the alternative is inventing a
  // different default for an action Oriedita users already have muscle memory
  // for; `classifyReservedKey` is what warns them if they capture it by hand.
  continuousSymmetricDrawAction: 'ctrl R',
  doubleSymmetricDrawAction: 'ctrl G',
  reflectAction: 'ctrl M',
  // Brandon's layout claims R for radial snapping, so Mirror Line takes M —
  // mnemonic, and freed when the line types moved onto the home row.
  symmetricDrawAction: 'M',

  // -- Measure -----------------------------------------------------------
  // Ori Studio addition: upstream ships no hotkey for these (hotkey.properties is
  // empty for both). `l1Action` / `a1Action` are the two visible measure tools'
  // upstream identities — the other three measure operations are hidden from the
  // UI. Length takes Shift+M so the mirror family keeps the bare key (M mirror
  // line, Ctrl+M reflect). The dispatcher records `shift` on every event, so M
  // and Shift+M stay distinct.
  //
  // The angle readout had the matching Shift+A, and gave it up: the active
  // crease angle is a thing you set *between* strokes, dozens of times in a
  // transcription session, where the three-point readout is something you reach
  // for to answer one question. The pairing was tidy but it was not paying for
  // the better key. Shift+N is free, and `N` is otherwise unclaimed here, so the
  // readout keeps a bare Shift+letter of its own.
  l1Action: 'shift M',
  a1Action: 'shift N',

  // -- Mountain / valley -------------------------------------------------
  senbun_henkan2Action: 'C', // flip M/V of the selection
  in_L_col_changeAction: 'X', // alternate M/V along a line (ridges)

  // -- Fold --------------------------------------------------------------
  foldAction: 'G',

  // -- Upstream reference (chords declared in MENU_SHORTCUTS) -------------
  selectAllAction: 'ctrl A',
  deleteSelectedLineSegmentAction: 'DELETE',
  v_del_allAction: 'ctrl shift V',
  // Unmapped: no CP action carries this upstream yet, so it yields no chord.
  // Binding it would need a key other than G, which fold now owns.
  gridConfigureAction: 'G',
  undoAction: 'ctrl Z',
  redoAction: 'ctrl shift Z',
  foldedFigureFlipAction: 'ctrl alt F',
  haltAction: 'ESCAPE',
  foldedFigureTrashAction: 'ctrl F',
  newAction: 'ctrl N',
  openAction: 'ctrl O',
  saveAction: 'ctrl S',
  saveAsAction: 'ctrl alt S',
  prefAction: 'ctrl shift P',
  exitAction: 'ctrl Q',
  copyClipboardAction: 'ctrl C',
  cutClipboardAction: 'ctrl X',
  pasteClipboardAction: 'ctrl V',
  pasteOffsetClipboardAction: 'ctrl shift V',
};

const MENU_SHORTCUTS: ShortcutDefinition[] = [
  menuShortcut('file.new', 'New', 'File', { primary: true, key: 'n' }, 'newAction'),
  menuShortcut('file.open', 'Open...', 'File', { primary: true, key: 'o' }, 'openAction'),
  {
    ...menuShortcut('file.save', 'Save', 'File', { primary: true, key: 's' }, 'saveAction'),
    inFormControls: true,
  },
  {
    ...menuShortcut(
      'file.saveAs',
      'Save As...',
      'File',
      { primary: true, shift: true, key: 's' },
      'saveAsAction'
    ),
    inFormControls: true,
  },
  // Unbound: the usual chord, Mod+Alt+S, is Oriedita's Save As. Listed so that
  // anyone who wants a key can give it one.
  { ...menuShortcut('file.saveCopy', 'Save a Copy...', 'File', null), inFormControls: true },
  menuShortcut('file.printDiagram', 'Print Diagram...', 'File', { primary: true, key: 'p' }),
  menuShortcut('file.settings', 'Settings', 'File', { primary: true, key: ',' }, 'prefAction'),
  {
    ...menuShortcut('edit.undo', 'Undo', 'Edit', { primary: true, key: 'z' }, 'undoAction'),
    inBarrierDialogs: true,
  },
  {
    ...menuShortcut(
      'edit.redo',
      'Redo',
      'Edit',
      { primary: true, shift: true, key: 'z' },
      'redoAction'
    ),
    inBarrierDialogs: true,
  },
  menuShortcut('edit.cut', 'Cut', 'Edit', { primary: true, key: 'x' }, 'cutClipboardAction'),
  menuShortcut('edit.copy', 'Copy', 'Edit', { primary: true, key: 'c' }, 'copyClipboardAction'),
  menuShortcut('edit.paste', 'Paste', 'Edit', { primary: true, key: 'v' }, 'pasteClipboardAction'),
  menuShortcut(
    'edit.delete',
    'Delete Selected',
    'Edit',
    [{ key: 'delete' }, { key: 'backspace' }],
    'deleteSelectedLineSegmentAction'
  ),
  menuShortcut(
    'edit.selectAll',
    'Select All',
    'Edit',
    { primary: true, key: 'a' },
    'selectAllAction'
  ),
  menuShortcut('optimize.scale', 'Optimize Scale', 'Design', { primary: true, key: 'r' }),
  menuShortcut('cp.build', 'Build Crease Pattern', 'Design', { primary: true, key: 'b' }),
  // The other half of `cp.action.crease-make-unassigned`, which keeps the
  // direction. Bound through the menu id rather than as a CP action because the
  // two verbs are one kernel operation and a payload flag, and
  // `buildCpShortcutDefinitions` is one-per-operation.
  menuShortcut('cp.makeUnassigned', 'Make Unassigned', 'Crease Pattern', null),
  menuShortcut('cp.checkCamv', 'Check foldability', 'Crease Pattern', {
    primary: true,
    shift: true,
    key: 'm',
  }),
  // Upstream binds this chord twice — `v_del_allAction` and
  // `pasteOffsetClipboardAction` both claim `ctrl shift V` in
  // hotkey.properties. Neither is bound here yet, so the sweep takes it; if
  // paste-offset is ever wired it needs a different chord, because duplicate
  // chords fail silently in the dispatcher.
  menuShortcut(
    'cp.deleteExtraVertices',
    'Delete Extra Vertices',
    'Crease Pattern',
    { primary: true, shift: true, key: 'v' },
    'v_del_allAction'
  ),
  // The pen: what angle the creases you draw next take. Here rather than in
  // ORIEDITA_DEFAULTS because that table is keyed by Oriedita `upstreamAction`
  // and drives CP *tool* actions — this arms no tool and has no kernel
  // operation, it opens a control. Going through a menu id also makes it
  // focus-independent and picks up the `command invoked` analytics event that
  // `handleMenuAction` already emits.
  //
  // Shift+A took this from `a1Action`; see the note there for why.
  menuShortcut('cp.setActiveCreaseAngle', 'Set Crease Angle', 'Crease Pattern', {
    shift: true,
    key: 'a',
  }),
];

function simulatorShortcut(
  id: SimulatorShortcutId,
  label: string,
  defaultChord: KeyChord | KeyChord[] | null
): ShortcutDefinition {
  const defaultChords = normalizeDefaultChords(defaultChord);
  return {
    id,
    label,
    category: 'Simulator',
    scope: 'simulator',
    target: 'simulator',
    defaultChord: defaultChords[0] ?? null,
    defaultChords,
  };
}

/**
 * Simulator bindings. These used to be a bare `window` keydown listener inside
 * the Simulate panel, justified by the panel only ever mounting in its own
 * workspace — which stopped being true when inline simulation windows arrived on
 * the Edit canvas. Going through the registry also means they finally honour the
 * user's shortcut overrides, which the ad-hoc listener bypassed entirely.
 */
const SIMULATOR_SHORTCUTS: ShortcutDefinition[] = [
  simulatorShortcut('simulator.playPause', 'Play / Pause Fold', { key: ' ' }),
  simulatorShortcut('simulator.foldForward', 'Fold Forward', { key: 'arrowright' }),
  simulatorShortcut('simulator.foldBackward', 'Fold Backward', { key: 'arrowleft' }),
  // Cmd/Ctrl+arrow, the "start of line / end of line" idiom: either end of the
  // fold, camera untouched. Restart (R) is the one that also puts the view back.
  simulatorShortcut('simulator.foldEnd', 'Jump To Folded', { primary: true, key: 'arrowright' }),
  simulatorShortcut('simulator.foldStart', 'Jump To Flat', { primary: true, key: 'arrowleft' }),
  // The id predates the label: it is what saved overrides are keyed by.
  simulatorShortcut('simulator.replay', 'Restart Simulation', { key: 'r' }),
  simulatorShortcut('simulator.resetView', 'Reset Simulator View', [{ key: '0' }, { key: 'home' }]),
  simulatorShortcut('simulator.zoomIn', 'Zoom In Simulator', [{ key: '=' }, { key: '+' }]),
  simulatorShortcut('simulator.zoomOut', 'Zoom Out Simulator', [{ key: '-' }, { key: '_' }]),
  simulatorShortcut('simulator.toggleFaces', 'Toggle Faces', { key: 'f' }),
  simulatorShortcut('simulator.toggleCreases', 'Toggle Crease Lines', { key: 'c' }),
  simulatorShortcut('simulator.toggleLighting', 'Toggle Lighting', { key: 'l' }),
  // Unbound, as References' exports are: these are the Simulate rail's buttons,
  // not keys one reaches for while turning a model. Registered all the same so
  // the rail reaches the view through its executor (`runSimulatorCommand`), and
  // a chord the user binds is the same verb as the button.
  simulatorShortcut('simulator.exportView', 'Export view…', null),
  simulatorShortcut('simulator.setUpright', 'Set upright', null),
  // The tools. Only the Simulate workspace and a Simulated step in Diagram Pose
  // have any, and an inline window on the Edit canvas declines every tool verb,
  // so O, P, U and Escape reach the canvas beneath it as though no simulation
  // were in hand. O, P and U are free in every scope (G is Oriedita's Fold
  // estimate in Edit; U is for unfold); the Diagram's own O, P and U are
  // Annotate's, which never shows beside Pose's stage, and decline elsewhere.
  simulatorShortcut('simulator.tool.orbit', 'Orbit Tool', { key: 'o' }),
  simulatorShortcut('simulator.tool.pin', 'Pin Tool', { key: 'p' }),
  simulatorShortcut('simulator.tool.pull', 'Pull Tool', { key: 'u' }),
  // Cancel a box or a pull in flight, else back to Orbit. Declined when there is
  // neither, so an idle Escape still reaches whatever answered it before there
  // were tools.
  simulatorShortcut('simulator.tool.exit', 'Exit Tool', { key: 'escape' }),
  // Unbound: a pin holds the pose it was made in, which Clear throws away, so it
  // is not one stray key away. The window's button and the context menu are the
  // routes; a chord is there for anyone who binds one.
  simulatorShortcut('simulator.pins.clear', 'Clear Pins', null),
  simulatorShortcut('simulator.pins.throughLayers', 'Pin Through All Layers', null),
  // Unbound for the same reason as Clear Pins: it throws away a pose made by hand.
  simulatorShortcut('simulator.pull.springBack', 'Spring Back', null),
];

function referencesShortcut(
  id: ReferencesShortcutId,
  label: string,
  defaultChord: KeyChord | KeyChord[] | null
): ShortcutDefinition {
  const defaultChords = normalizeDefaultChords(defaultChord);
  return {
    id,
    label,
    category: 'References',
    scope: 'references',
    target: 'references',
    defaultChord: defaultChords[0] ?? null,
    defaultChords,
  };
}

/**
 * References-workspace bindings. Same arrangement as the simulator's: the scope
 * is pushed only while the References panel holds an executor, so these chords
 * are free to reuse the simulator's arrows and zoom keys (the two are never in
 * the stack together) without touching the CP tools' bare letters —
 * `toggleLandmarksFirst` takes Shift+L rather than the L the simulator uses,
 * because L is a CP tool and the point of this scope is to shadow nothing.
 */
const REFERENCES_SHORTCUTS: ShortcutDefinition[] = [
  referencesShortcut('references.nextStep', 'Next Step', { key: 'arrowright' }),
  referencesShortcut('references.previousStep', 'Previous Step', { key: 'arrowleft' }),
  referencesShortcut('references.nextCandidate', 'Next Candidate', {
    shift: true,
    key: 'arrowright',
  }),
  referencesShortcut('references.previousCandidate', 'Previous Candidate', {
    shift: true,
    key: 'arrowleft',
  }),
  // The active card's other ways, down the strip as the steps run across it.
  referencesShortcut('references.nextWay', 'Next Way', { key: 'arrowdown' }),
  referencesShortcut('references.previousWay', 'Previous Way', { key: 'arrowup' }),
  referencesShortcut('references.recompute', 'Recompute References', {
    primary: true,
    shift: true,
    key: 'r',
  }),
  referencesShortcut('references.toggleLandmarksFirst', 'Toggle Landmarks First', {
    shift: true,
    key: 'l',
  }),
  referencesShortcut('references.resetView', 'Reset References View', [
    { key: '0' },
    { key: 'home' },
  ]),
  referencesShortcut('references.zoomIn', 'Zoom In References', [{ key: '=' }, { key: '+' }]),
  referencesShortcut('references.zoomOut', 'Zoom Out References', [{ key: '-' }, { key: '_' }]),
  // Escape is `viewport.cancel` elsewhere, and the two scopes are never in the
  // stack together — References has no selection, no tool and no drag to cancel,
  // so the one thing Escape can mean here is "stop asking about this vertex".
  referencesShortcut('references.clearTarget', 'Clear Reference Target', { key: 'escape' }),
  // Space, as the simulator's play/pause: the two scopes are never in the
  // stack together, and space-to-pan belongs to the crease-pattern scope
  // beneath this one.
  referencesShortcut('references.playFold', 'Play Fold', { key: ' ' }),
  // Unbound: an export is a menu row and a toolbar button, not a key one
  // reaches for while reading. Registered all the same so the row, the button
  // and a chord the user binds are one verb through the panel's executor.
  // The dialog opens on the format last used; the two below open it on theirs,
  // and stay for anyone who bound them before there was a dialog to choose in.
  referencesShortcut('references.exportStep', 'Export step…', null),
  referencesShortcut('references.exportAllSteps', 'Export all steps…', null),
  referencesShortcut('references.exportStepSvg', 'Export step as SVG…', null),
  referencesShortcut('references.exportStepPng', 'Export step as PNG…', null),
];

function diagramShortcut(
  id: DiagramShortcutId,
  label: string,
  defaultChord: KeyChord | KeyChord[] | null,
  scope: 'diagram' | 'diagram-path' | 'diagram-place' = 'diagram'
): ShortcutDefinition {
  const defaultChords = normalizeDefaultChords(defaultChord);
  return {
    id,
    label,
    category: 'Diagram',
    scope,
    target: 'diagram',
    defaultChord: defaultChords[0] ?? null,
    defaultChords,
  };
}

/**
 * Diagram-workspace bindings. The References arrangement — the scope is pushed
 * only while the Diagram holds an executor — so the arrows are free to mean
 * "the step before / after" there and the fold-angle solutions on the Edit
 * canvas, without either knowing about the other.
 *
 * Its executor declines while a control that uses arrows has focus — a tab
 * strip, a radio group, a toolbar, a slider (`focusOwnsArrowKeys`): a scope
 * executor that always claimed would take their keys. That decline is why
 * these may be arrows at all. The steps read in one sequence, so both axes
 * walk it — the grid wraps, and on a phone it is one column; `[` and `]` walk
 * it too, for the step detail, where a simulation's own scope (ahead of this
 * one) takes the arrows. Enter opens the selected step, and declines for any
 * focused control, so a focused button still clicks. Escape is not here: it is
 * `viewport.cancel`, and the Diagram's viewport executor runs one cancel ladder
 * for every view the workspace has.
 */
const DIAGRAM_SHORTCUTS: ShortcutDefinition[] = [
  diagramShortcut('diagram.previousStep', 'Previous Step', [
    { key: 'arrowleft' },
    { key: 'arrowup' },
    { key: '[' },
  ]),
  diagramShortcut('diagram.nextStep', 'Next Step', [
    { key: 'arrowright' },
    { key: 'arrowdown' },
    { key: ']' },
  ]),
  diagramShortcut('diagram.openStep', 'Open Step', { key: 'enter' }),
  diagramShortcut('diagram.firstStep', 'First Step', { key: 'home' }),
  diagramShortcut('diagram.lastStep', 'Last Step', { key: 'end' }),
  diagramShortcut('diagram.moveStepEarlier', 'Move Step Earlier', [
    { alt: true, key: 'arrowleft' },
    { alt: true, key: 'arrowup' },
  ]),
  diagramShortcut('diagram.moveStepLater', 'Move Step Later', [
    { alt: true, key: 'arrowright' },
    { alt: true, key: 'arrowdown' },
  ]),
  // Shift+arrows grow or shrink the selection by one entry, as Finder's do
  // (`diagram-batch-step-actions.md`, D1). `diagram-place` and `diagram-path`,
  // ahead of this scope, take them only while they nudge a part or a node.
  diagramShortcut('diagram.extendSelectionEarlier', 'Extend Selection Earlier', [
    { shift: true, key: 'arrowleft' },
    { shift: true, key: 'arrowup' },
  ]),
  diagramShortcut('diagram.extendSelectionLater', 'Extend Selection Later', [
    { shift: true, key: 'arrowright' },
    { shift: true, key: 'arrowdown' },
  ]),
  // Annotate's tools (D8). Letters a crease-pattern tool also has: the
  // diagram scope is pushed only in the Diagram, never with `crease-pattern`,
  // and its executor declines outside Annotate. A for Edit Path, as Affinity's
  // Node tool and Illustrator's Direct Selection are.
  diagramShortcut('diagram.toolEditPath', 'Edit Path', { key: 'a' }),
  diagramShortcut('diagram.toolValleyArrow', 'Valley Fold Arrow', { key: 'v' }),
  diagramShortcut('diagram.toolMountainArrow', 'Mountain Fold Arrow', { key: 'm' }),
  diagramShortcut('diagram.toolFoldUnfoldArrow', 'Fold and Unfold Arrow', { key: 'u' }),
  // Z for the zig-zag in its shaft (15c).
  diagramShortcut('diagram.toolPleatArrow', 'Pleat Arrow', { key: 'z' }),
  diagramShortcut('diagram.toolPushArrow', 'Push Arrow', { key: 'p' }),
  // W for white, a letter no other Diagram key or the view's has.
  diagramShortcut('diagram.toolWhiteArrow', 'White Arrow', { key: 'w' }),
  // S for the solid arrow (15d): plain S is free; Shift+S is the canvas's own.
  diagramShortcut('diagram.toolSolidArrow', 'Solid Arrow', { key: 's' }),
  // Shift+R for repeat, the Fold workspace's Repeat key: the two scopes are
  // never live together, and plain R is the Rectangle's.
  diagramShortcut('diagram.toolRepeatArrow', 'Repeat Arrow', { shift: true, key: 'r' }),
  diagramShortcut('diagram.toolValleyLine', 'Valley Line', { shift: true, key: 'v' }),
  diagramShortcut('diagram.toolMountainLine', 'Mountain Line', { shift: true, key: 'm' }),
  diagramShortcut('diagram.toolHiddenLine', 'Hidden Line', { key: 'h' }),
  // Shift+L for the solid line, as Shift+V and Shift+M pick theirs.
  // References' scope has a Shift+L of its own, and the
  // two scopes are never live together.
  diagramShortcut('diagram.toolSolidLine', 'Solid Line', { shift: true, key: 'l' }),
  diagramShortcut('diagram.toolLabel', 'Label', { key: 't' }),
  diagramShortcut('diagram.toolLine', 'Line', { key: 'space' }),
  // O for the ring it draws.
  diagramShortcut('diagram.toolCircle', 'Circle', { key: 'o' }),
  // K for the star (Revision 3, R3-25 A): S is the solid arrow's, and K is
  // free in this scope. Zach plans a shortcut pass before merge.
  diagramShortcut('diagram.toolStar', 'Star', { key: 'k' }),
  // Q for the square it draws in a corner.
  diagramShortcut('diagram.toolRightAngle', 'Right Angle', { key: 'q' }),
  // C for the callout: a line to a box of words.
  diagramShortcut('diagram.toolCallout', 'Callout', { key: 'c' }),
  // B for the bisector, as Edit's Angle Bisector is (15b).
  diagramShortcut('diagram.toolAngleBisector', 'Angle Bisector', { key: 'b' }),
  // D for divide: Edit's Edge line type is in the crease pattern's scope,
  // never live with this one (Revision 2, ED8).
  diagramShortcut('diagram.toolDivisions', 'Equal Divisions', { key: 'd' }),
  // I for the inset a close-up draws (15f).
  diagramShortcut('diagram.toolCloseUp', 'Close-Up', { key: 'i' }),
  // Y for the eye (Revision 3, R3-25 A): E is Enlarge's, and Y is free in
  // this scope and the global one. Zach plans a shortcut pass before merge.
  diagramShortcut('diagram.toolEye', 'Eye', { key: 'y' }),
  // E for enlarge, as Sturm and Lang name it (Revision 2, Z1): Edit's Extend
  // Line is in the crease pattern's scope, never live with this one.
  diagramShortcut('diagram.toolEnlarge', 'Enlarge', { key: 'e' }),
  diagramShortcut('diagram.toolEnlargeFrame', 'Enlarge in Frame', { shift: true, key: 'e' }),
  // Shift+O for the oval, paired with the Circle's O as Shift+E pairs with E,
  // and R for the rectangle (Revision 3, R3-25 A): both free in this scope,
  // where R is otherwise only the simulator's and ⌘R. Zach plans a shortcut
  // pass before merge.
  diagramShortcut('diagram.toolOval', 'Oval', { shift: true, key: 'o' }),
  diagramShortcut('diagram.toolRectangle', 'Rectangle', { key: 'r' }),
  // G for the grey a shade lays: free in this scope, where G is otherwise
  // only the Fold workspace's Squash, never live with it.
  diagramShortcut('diagram.toolShade', 'Shade', { key: 'g' }),
  // X for the x-ray (Revision 3, R3-25 A): free in this scope, where X is
  // otherwise only ⌘X. Zach plans a shortcut pass before merge.
  diagramShortcut('diagram.toolXRay', 'X-Ray', { key: 'x' }),
  diagramShortcut('diagram.flipArc', 'Flip Arc', { key: 'f' }),
  // The Pages view's nudges of a selected frame or part, and the Undo key that
  // takes back a nudge still in its pause: in a scope of their own ahead of
  // Edit Path's, whose executor claims a nudge only while a part of the
  // selected step is selected on the pages, and Undo only while a nudge or a
  // drag is in hand. Delete is not among them: it deletes the step, through
  // `edit.delete`, as it does on the cards.
  diagramShortcut(
    'diagram.nudgePlacementLeft',
    'Nudge Placement Left',
    { key: 'arrowleft' },
    'diagram-place'
  ),
  diagramShortcut(
    'diagram.nudgePlacementLeftLarge',
    'Nudge Placement Left (Large)',
    { shift: true, key: 'arrowleft' },
    'diagram-place'
  ),
  diagramShortcut(
    'diagram.nudgePlacementRight',
    'Nudge Placement Right',
    { key: 'arrowright' },
    'diagram-place'
  ),
  diagramShortcut(
    'diagram.nudgePlacementRightLarge',
    'Nudge Placement Right (Large)',
    { shift: true, key: 'arrowright' },
    'diagram-place'
  ),
  diagramShortcut(
    'diagram.nudgePlacementUp',
    'Nudge Placement Up',
    { key: 'arrowup' },
    'diagram-place'
  ),
  diagramShortcut(
    'diagram.nudgePlacementUpLarge',
    'Nudge Placement Up (Large)',
    { shift: true, key: 'arrowup' },
    'diagram-place'
  ),
  diagramShortcut(
    'diagram.nudgePlacementDown',
    'Nudge Placement Down',
    { key: 'arrowdown' },
    'diagram-place'
  ),
  diagramShortcut(
    'diagram.nudgePlacementDownLarge',
    'Nudge Placement Down (Large)',
    { shift: true, key: 'arrowdown' },
    'diagram-place'
  ),
  diagramShortcut(
    'diagram.placementUndo',
    'Cancel Page Placement',
    { primary: true, key: 'z' },
    'diagram-place'
  ),
  // Edit Path's nudges (decision 6), on the step keys' own arrows: in a scope
  // of their own ahead of `diagram`, whose executor claims them only while
  // Edit Path has a node selected. Anywhere else it declines, and the arrows
  // fall through to the steps — one scope could not hold both, as the
  // dispatcher takes a scope's first match. Shift for ten times the step.
  diagramShortcut('diagram.nudgeNodeLeft', 'Nudge Node Left', { key: 'arrowleft' }, 'diagram-path'),
  diagramShortcut(
    'diagram.nudgeNodeRight',
    'Nudge Node Right',
    { key: 'arrowright' },
    'diagram-path'
  ),
  diagramShortcut('diagram.nudgeNodeUp', 'Nudge Node Up', { key: 'arrowup' }, 'diagram-path'),
  diagramShortcut('diagram.nudgeNodeDown', 'Nudge Node Down', { key: 'arrowdown' }, 'diagram-path'),
  diagramShortcut(
    'diagram.nudgeNodeLeftLarge',
    'Nudge Node Left (Large)',
    { shift: true, key: 'arrowleft' },
    'diagram-path'
  ),
  diagramShortcut(
    'diagram.nudgeNodeRightLarge',
    'Nudge Node Right (Large)',
    { shift: true, key: 'arrowright' },
    'diagram-path'
  ),
  diagramShortcut(
    'diagram.nudgeNodeUpLarge',
    'Nudge Node Up (Large)',
    { shift: true, key: 'arrowup' },
    'diagram-path'
  ),
  diagramShortcut(
    'diagram.nudgeNodeDownLarge',
    'Nudge Node Down (Large)',
    { shift: true, key: 'arrowdown' },
    'diagram-path'
  ),
];

function foldShortcut(
  id: FoldShortcutId,
  label: string,
  defaultChord: KeyChord | KeyChord[] | null
): ShortcutDefinition {
  const defaultChords = normalizeDefaultChords(defaultChord);
  return {
    id,
    label,
    category: 'Fold Workspace',
    scope: 'fold',
    target: 'fold',
    defaultChord: defaultChords[0] ?? null,
    defaultChords,
  };
}

/**
 * Fold-workspace bindings, in the `fold` scope (plan D14's keyboard table):
 * pushed only in Fold's own context, so its letters never meet the
 * crease-pattern tools' bound to the same keys. The steps on ←/→ and `[`/`]`
 * as the Diagram's, the active step's branches on ↑/↓ as References' ways,
 * candidate roots on Shift+←/→, Enter to commit.
 * Escape stays `viewport.cancel`, through Fold's cancel ladder, as it is in
 * the Diagram. The steps' and branches' keys decline while a focused control
 * owns the arrows (`focusOwnsArrowKeys`), as the Diagram's do.
 */
const FOLD_SHORTCUTS: ShortcutDefinition[] = [
  // The steps and their branches (the sequence chrome).
  foldShortcut('fold.previousStep', 'Previous Step', [{ key: 'arrowleft' }, { key: '[' }]),
  foldShortcut('fold.nextStep', 'Next Step', [{ key: 'arrowright' }, { key: ']' }]),
  foldShortcut('fold.previousBranch', 'Previous Branch', { key: 'arrowup' }),
  foldShortcut('fold.nextBranch', 'Next Branch', { key: 'arrowdown' }),
  // The canvas's tools, every one under the left hand while the right holds
  // the pointer, as Edit's layout is (`ORIEDITA_DEFAULTS`):
  //
  // - the home row the folds made most, in the rail's order: A valley,
  //   S mountain, D precrease; F reverse fold; G squash fold. The keys follow
  //   the buttons on screen, so A is the first: Edit's line types run
  //   mountain first, and its A and S follow its own order (owner, 2026-10-20);
  // - the row above: Q pleat, W swivel, E a precrease's extent, R Rotate,
  //   T Turn over;
  // - the row below: Z a free line, as Edit's free line is; X swaps the moving
  //   side; C an existing crease; V the Divide line; B the rabbit ear, Edit's
  //   Ctrl+B without the modifier, which Fold leaves to the app (⌘B is Build);
  // - Shift for a fold's relations: Shift+F the crimp (two reverse folds),
  //   Shift+G the petal fold (the squash's), and the three sinks in the
  //   rail's order on Shift+Z, X, C;
  // - the sequence verbs beside each other: Shift+E Unfold to step, Shift+R
  //   Repeat on the other side; and Shift+T Adjust order, beside Turn over;
  // - Shift+D Collapse, beside Precrease: the precreases folded together;
  //
  // The axioms on the bare digits, as the rail numbers them: in Fold they
  // shadow the viewport's digit keys (pan, rotate, zoom), whose verbs the
  // canvas reaches by ⌘= / ⌘−, the toolbar and a pinch — the shadowing D14
  // left to the design, which numbers the line modes.
  foldShortcut('fold.toolValley', 'Valley Fold', { key: 'a' }),
  foldShortcut('fold.toolMountain', 'Mountain Fold', { key: 's' }),
  foldShortcut('fold.toolPrecrease', 'Precrease', { key: 'd' }),
  foldShortcut('fold.toolInsideReverse', 'Reverse Fold', { key: 'f' }),
  foldShortcut('fold.toolSquash', 'Squash Fold', { key: 'g' }),
  foldShortcut('fold.toolPleat', 'Pleat', { key: 'q' }),
  foldShortcut('fold.toolSwivel', 'Swivel Fold', { key: 'w' }),
  foldShortcut('fold.toolCrimp', 'Crimp', { shift: true, key: 'f' }),
  foldShortcut('fold.toolPetal', 'Petal Fold', { shift: true, key: 'g' }),
  foldShortcut('fold.toolRabbitEar', 'Rabbit Ear', { key: 'b' }),
  foldShortcut('fold.toolDivideLine', 'Divide Line', { key: 'v' }),
  foldShortcut('fold.toolOpenSink', 'Open Sink', { shift: true, key: 'z' }),
  foldShortcut('fold.toolClosedSink', 'Closed Sink', { shift: true, key: 'x' }),
  foldShortcut('fold.toolUnsink', 'Unsink', { shift: true, key: 'c' }),
  foldShortcut('fold.adjustSpread', 'Adjust spread', null),
  foldShortcut('fold.turnOver', 'Turn Over', { key: 't' }),
  // R takes the Rotate tool in hand: its window sets how far and which way, Enter applies.
  foldShortcut('fold.rotate', 'Rotate', { key: 'r' }),
  // Shift+T takes Adjust order in hand, beside Turn over, the other model step
  // that folds nothing: Enter opens the Layer order dialog.
  foldShortcut('fold.toolAdjustOrder', 'Adjust Order', { shift: true, key: 't' }),
  // Shift+D takes Collapse in hand, beside Precrease (D): clicks set creases the
  // model has, Enter collapses along them.
  foldShortcut('fold.toolCollapse', 'Collapse', { shift: true, key: 'd' }),
  foldShortcut('fold.lineAxiom1', 'Axiom 1', { key: '1' }),
  foldShortcut('fold.lineAxiom2', 'Axiom 2', { key: '2' }),
  foldShortcut('fold.lineAxiom3', 'Axiom 3', { key: '3' }),
  foldShortcut('fold.lineAxiom4', 'Axiom 4', { key: '4' }),
  foldShortcut('fold.lineAxiom5', 'Axiom 5', { key: '5' }),
  foldShortcut('fold.lineAxiom6', 'Axiom 6', { key: '6' }),
  foldShortcut('fold.lineAxiom7', 'Axiom 7', { key: '7' }),
  foldShortcut('fold.lineFree', 'Free Line', { key: 'z' }),
  foldShortcut('fold.lineCrease', 'Existing Crease', { key: 'c' }),
  foldShortcut('fold.swapSide', 'Swap Moving Side', { key: 'x' }),
  // A precrease's extent, on E: the whole line, a segment, a pinch, round
  // again. Only with the Precrease tool in hand; otherwise E falls through.
  foldShortcut('fold.cycleExtent', 'Next Precrease Extent', { key: 'e' }),
  // Through their menu rows (`fold.unfold-to`, `fold.repeat`), so the key, the
  // row and the header run the one verb, gated as the catalog gates it.
  foldShortcut('fold.toolUnfoldTo', 'Unfold to Step', { shift: true, key: 'e' }),
  foldShortcut('fold.toolRepeat', 'Repeat on the Other Side', { shift: true, key: 'r' }),
  // The axiom's roots, on Shift+arrows: the arrows alone are the steps'.
  foldShortcut('fold.previousCandidate', 'Previous Root', { shift: true, key: 'arrowleft' }),
  foldShortcut('fold.nextCandidate', 'Next Root', { shift: true, key: 'arrowright' }),
  // Declines while a focused control owns Enter, as the Diagram's does.
  foldShortcut('fold.commit', 'Commit Fold', { key: 'enter' }),
  // The folded pane's 3D views (implementation-plans/fold-3d-folds.md, "View
  // controls"), on a 3D state only; on a flat one they fall through. Home is
  // the simulator's own key for its opening view, so the face-on view is
  // Home here, the state's default tilt Shift+Home beside it, and P faces
  // the paper under the pointer: free in Fold's scope.
  foldShortcut('fold.topView', 'Top View', { key: 'home' }),
  foldShortcut('fold.resetView', 'Reset 3D View', { shift: true, key: 'home' }),
  foldShortcut('fold.facePaper', 'Face This Paper', { key: 'p' }),
  // The 3D Rotate window's Set upright (fold-3d-hold-still.md §6): bindable, with no
  // default key, as the simulator's is; it acts only while that window is open.
  foldShortcut('fold.setUpright', 'Set upright', null),
];

/**
 * The viewport verbs whose executor can answer `false` and let the chord fall
 * through to the next scope.
 *
 * This is the property the conflict rules actually care about, and for a long
 * time they asked `scope === 'viewport'` instead. Those are not the same
 * question: `viewport.zoomOut` claims its chord every single time, so a
 * crease-pattern tool bound to the same key is dead — but it was exempted from
 * eviction anyway, on the reasoning that only holds for the four below. That
 * made eleven chords (`Mod+=` `6` `Mod+-` `5` `Mod+0` `Mod+1` `1` `3` `4`
 * `Escape` `Shift+S`) permanently unassignable in both Settings and the Oriedita
 * import.
 *
 * Membership is read off the *crease-pattern* executor's switch, because that is
 * the surface live in the same context as the bindings these collide with. It
 * cannot be read off every surface at once: `tree` and `bp-editor` implement
 * only the four camera verbs and decline the rest outright, so "declines
 * somewhere" would sweep in nearly everything.
 *
 * Declared here while the truth lives in `handleCpViewportShortcut`, so the
 * two can drift. The set is typed to `ViewportShortcutId`, which stops a
 * non-viewport id being added at all. Menu and CP-action executors cannot
 * decline, so the claim would be a lie for them.
 *
 * The simulator's executor can decline too (its tool verbs, on a surface with no
 * tools), and its verbs are still not in here, on purpose. The `simulator` scope
 * is conditional, which the conflict rules already treat as transparent to every
 * other scope — so membership would add nothing across scopes. Within its own
 * scope it would be wrong: a declined chord moves on to the next *scope*, never
 * to a sibling definition, and the capture check reads membership as licence to
 * stack a second binding on a chord only the first can ever answer.
 */
const DECLINING_VIEWPORT_SHORTCUTS: ReadonlySet<ViewportShortcutId> = new Set([
  'viewport.delete',
  'viewport.solveAnglesPrevious',
  'viewport.solveAnglesNext',
  'viewport.solveAnglesApply',
]);

/**
 * Whether this binding may hand its chord back instead of claiming it.
 *
 * A claimant that may decline does not make a lower-scope binding dead, so it is
 * not a blocker — it is *transparent*, and whatever claims the chord beneath it
 * is the thing a conflict warning should name.
 */
export function shortcutMayDecline(id: ShortcutActionId): boolean {
  return (DECLINING_VIEWPORT_SHORTCUTS as ReadonlySet<string>).has(id);
}

const VIEWPORT_SHORTCUTS: ShortcutDefinition[] = [
  // Ori Studio's own defaults, not Oriedita's: upstream ships both zoom actions
  // unbound (`hotkey.properties` has empty `creasePatternZoomOutAction=` /
  // `creasePatternZoomInAction=`, and no Java source hardcodes a digit handler).
  // The bare 6/5 chords let the left hand zoom without reaching for a modifier.
  viewportShortcut(
    'viewport.zoomIn',
    'Zoom In',
    [{ primary: true, key: '=' }, { key: '6' }],
    'creasePatternZoomInAction'
  ),
  viewportShortcut(
    'viewport.zoomOut',
    'Zoom Out',
    [{ primary: true, key: '-' }, { key: '5' }],
    'creasePatternZoomOutAction'
  ),
  viewportShortcut('viewport.fit', 'Fit To View', { primary: true, key: '0' }),
  viewportShortcut('viewport.actualSize', 'Actual Size', { primary: true, key: '1' }),
  viewportShortcut('viewport.pan', 'Pan (hand tool)', { key: '1' }),
  // Upstream turns the camera by `angleSystemModel.getAngleStep()` per press
  // rather than our fixed step, so the two agree on the verb and not on the
  // amount. The chord is what an import carries, and the verb is what it names.
  viewportShortcut(
    'viewport.rotateCcw',
    'Rotate View Left',
    { key: '3' },
    'rotateAnticlockwiseAction'
  ),
  viewportShortcut('viewport.rotateCw', 'Rotate View Right', { key: '4' }, 'rotateClockwiseAction'),
  viewportShortcut('viewport.resetRotation', 'Reset View Rotation', null),
  // Escape is a viewport shortcut like any other, so it dispatches
  // focus-independently. A viewport that scopes it to its own container instead
  // loses it to whatever floating editor, toolbar, or portalled menu took focus
  // last — see AGENTS.md > "Panel components".
  //
  // Deliberately carries no `upstreamAction`. Oriedita's Escape is `haltAction`,
  // which stops the CAMV and folding task executors and nothing else
  // (`HaltAction.java`); this cancels in-progress canvas input and clears the
  // selection. Claiming the pair would let an Oriedita user who moved "stop the
  // running fold" silently move "cancel what I am drawing" instead.
  viewportShortcut('viewport.cancel', 'Cancel / Deselect', { key: 'escape' }),
  // The keyboard route to a context menu, on the two chords every desktop
  // platform already uses for it. Without this the menus below are pointer-only
  // — and a menu that is the *only* home for a verb (the tree canvas's "Add leaf
  // here", the simulator's view toggles) would then be unreachable without a
  // mouse. `contextmenu` is the dedicated key where a keyboard has one; Shift+F10
  // is the equivalent everywhere else, including every Mac keyboard.
  viewportShortcut('viewport.contextMenu', 'Open Context Menu', [
    { key: 'contextmenu' },
    { shift: true, key: 'f10' },
  ]),
  // Delete is shared with `edit.delete` at global scope, which deletes creases.
  // Viewport scope resolves first, so this one is asked whether the *viewport*
  // owns the press — a selected canvas object, or a measurement to drop — and
  // declines when it does not, letting the chord fall through. That decline is
  // what makes one binding safe here; both of these verbs used to be raw
  // `keydown` listeners on the panel precisely because it did not exist, and
  // both then fired *alongside* crease deletion rather than instead of it.
  //
  // One definition rather than one per verb: the dispatcher takes the first
  // match in a scope, so a second Delete binding here would be unreachable. The
  // ladder lives in the executor, as it already does for `viewport.cancel`.
  // Stepping through the fold-angle solutions for a vertex, and applying one.
  // Scoped to the viewport and *declined* whenever that tool is not holding a
  // set of answers, so the arrows and Enter fall through to whatever else wants
  // them — the same decline `viewport.delete` relies on. A container `keydown`
  // listener would instead go dead the moment the context panel's own buttons
  // took focus, which is exactly where the user's hands are while stepping.
  viewportShortcut('viewport.solveAnglesPrevious', 'Previous Fold-Angle Solution', {
    key: 'arrowleft',
  }),
  viewportShortcut('viewport.solveAnglesNext', 'Next Fold-Angle Solution', { key: 'arrowright' }),
  viewportShortcut('viewport.solveAnglesApply', 'Apply Fold-Angle Solution', { key: 'enter' }),
  viewportShortcut('viewport.delete', 'Delete Selected Object', [
    { key: 'delete' },
    { key: 'backspace' },
  ]),
  // Shift+<letter> is where the crease-pattern surface's own verbs live —
  // Shift+A and Shift+M are the measure tools. Plain S is free; Mod+Shift+S is
  // Save As, which is a different chord.
  viewportShortcut('viewport.simulateSelectionInline', 'Simulate Selection Inline', {
    shift: true,
    key: 's',
  }),
];

/**
 * "Fold with layer order…" (`implementation-plans/layer-order-dialog.md`, row
 * H5): fold the selected creases with a layer order chosen in the Layer order
 * dialog. Ori Studio's own verb, so no upstream action. Shift+G, Fold's G
 * with Shift, under either layout (the owner's ask, 2026-10-26): upstream
 * binds no Shift+G, so the Oriedita layout keeps it
 * ({@link buildOrieditaDefaultChords}). Fold's Petal Fold holds Shift+G too,
 * in the `fold` scope, which is pushed only in Fold's own context and so is
 * never in a stack beside `crease-pattern`.
 *
 * In the crease-pattern scope and through its executor, as Fold estimate's G
 * is (`handleCpShortcutAction`), so the key acts on the creases selected on
 * the Edit canvas and nowhere else. Its id is in that executor's `cp.action.`
 * space, though no Oriedita tool carries it: the executor runs it before
 * looking the id up as a tool.
 */
export const FOLD_WITH_LAYER_ORDER_SHORTCUT_ID =
  'cp.action.fold-with-layer-order' satisfies OristudioCpActionId;

const FOLD_WITH_LAYER_ORDER_CHORDS = normalizeDefaultChords({ shift: true, key: 'g' });

const FOLD_WITH_LAYER_ORDER_SHORTCUT: ShortcutDefinition = {
  id: FOLD_WITH_LAYER_ORDER_SHORTCUT_ID,
  label: 'Fold with layer order…',
  category: cpCategoryLabel('folding'),
  scope: 'crease-pattern',
  target: 'cp-action',
  defaultChord: FOLD_WITH_LAYER_ORDER_CHORDS[0] ?? null,
  defaultChords: FOLD_WITH_LAYER_ORDER_CHORDS,
};

/** The crease-pattern tools' bindings, with Fold with layer order… right after Fold estimate, the one with G. */
function withFoldWithLayerOrder(definitions: ShortcutDefinition[]): ShortcutDefinition[] {
  const at = definitions.findIndex((definition) => definition.id === 'cp.action.folding-estimate');
  if (at < 0) return [...definitions, FOLD_WITH_LAYER_ORDER_SHORTCUT];
  return [
    ...definitions.slice(0, at + 1),
    FOLD_WITH_LAYER_ORDER_SHORTCUT,
    ...definitions.slice(at + 1),
  ];
}

export const SHORTCUT_DEFINITIONS: ShortcutDefinition[] = [
  ...MENU_SHORTCUTS,
  ...withFoldWithLayerOrder(buildCpShortcutDefinitions()),
  ...SIMULATOR_SHORTCUTS,
  ...REFERENCES_SHORTCUTS,
  ...DIAGRAM_SHORTCUTS,
  ...FOLD_SHORTCUTS,
  ...VIEWPORT_SHORTCUTS,
];

const SHORTCUT_DEFINITION_BY_ID = new Map(
  SHORTCUT_DEFINITIONS.map((definition) => [definition.id, definition])
);

/**
 * Where an imported Oriedita binding lands when more than one definition claims
 * the same `upstreamAction`.
 *
 * `upstreamAction` is a label, not a key: the inverse is not a function. Four
 * upstream actions are claimed twice, so an importer that walked the registry
 * would bind whichever happened to come first in `SHORTCUT_DEFINITIONS` — an
 * ordering nobody chose. Naming the winner here makes the choice reviewable, and
 * `shortcuts.test.ts` asserts this table covers *exactly* the duplicate set, so
 * a fifth collision fails CI rather than picking a target by accident.
 *
 * Only duplicates belong here. Anything claimed once resolves through the
 * inverse index below.
 */
export const ORIEDITA_ACTION_TARGETS: Readonly<Record<string, ShortcutActionId>> = {
  // `cp.action.fold` is a hidden not-implemented stub; folding-estimate is the
  // one carrying G and the one `handleCpShortcutAction` routes to the real fold.
  foldAction: 'cp.action.folding-estimate',
  // The direct port of upstream's MOVE_CALCULATED_SHAPE_102 mouse mode.
  // `folded-figure-move-camera` is our own re-expression of it as a camera verb,
  // marked out-of-scope because the grid viewport already owns that.
  foldedFigureMoveAction: 'cp.action.move-calculated-shape',
  // Likewise CHANGE_STANDARD_FACE_103: `change-standard-face` is the mouse mode,
  // `folded-figure-set-starting-face` the folded-figure-model wrapper over it.
  koteimen_siteiAction: 'cp.action.change-standard-face',
  // Global scope, so the chord answers from every context the way Oriedita's
  // single keymap does; the crease-pattern sibling only answers on the CP
  // canvas. Both run the same sweep, and both ship Mod+Shift+V by default.
  v_del_allAction: 'cp.deleteExtraVertices',
};

const SHORTCUT_ID_BY_UNIQUE_UPSTREAM_ACTION = buildUniqueUpstreamActionIndex();

function buildUniqueUpstreamActionIndex(): Map<string, ShortcutActionId> {
  const claims = new Map<string, ShortcutActionId[]>();
  for (const definition of SHORTCUT_DEFINITIONS) {
    if (!definition.upstreamAction) continue;
    claims.set(definition.upstreamAction, [
      ...(claims.get(definition.upstreamAction) ?? []),
      definition.id,
    ]);
  }
  const unique = new Map<string, ShortcutActionId>();
  for (const [upstreamAction, ids] of claims) {
    const [only] = ids;
    if (ids.length === 1 && only) unique.set(upstreamAction, only);
  }
  return unique;
}

/**
 * The action an Oriedita hotkey key names here, or `null` when we have no
 * counterpart — which is the common case, since 198 of upstream's 232 actions
 * ship unbound and many have no Ori Studio equivalent at all.
 *
 * `hasOwnProperty` rather than a bare index because `action` comes from a parsed
 * `hotkey.properties`, where `constructor` is as valid a key as any other.
 */
export function shortcutIdForOrieditaAction(action: string): ShortcutActionId | null {
  if (Object.prototype.hasOwnProperty.call(ORIEDITA_ACTION_TARGETS, action)) {
    return ORIEDITA_ACTION_TARGETS[action] ?? null;
  }
  return SHORTCUT_ID_BY_UNIQUE_UPSTREAM_ACTION.get(action) ?? null;
}

/**
 * Hidden crease-pattern actions that may still hold a chord: `handleCpShortcutAction`
 * intercepts them and drives the real path — the fold, or Hold still's pick on
 * the selected folded figure (`cp.action.change-standard-face`, upstream's
 * Change standard face, which ships no chord) — so the key lands on something
 * visible after all. The same exemption `shortcutRegistry.test.ts` and
 * `importPlan.ts` grant, for the same reason.
 */
export const ROUTED_CP_SHORTCUT_ACTIONS: ReadonlySet<ShortcutActionId> = new Set<ShortcutActionId>([
  'cp.action.folding-estimate',
  'cp.action.fold',
  'cp.action.change-standard-face',
]);

/**
 * Whether a definition may carry a *default* chord at all.
 *
 * The shipped table is curated, so `shortcutRegistry.test.ts` can enforce this
 * from the outside; the Oriedita layout below is derived from upstream, so the
 * rule has to be applied on the way in. A chord on a not-yet-implemented action
 * does nothing, and a chord on a hidden action arms a tool the rail cannot show
 * as active — unless it is a merged tool's non-host variant, which arms its host.
 */
function acceptsDerivedDefaultChord(definition: ShortcutDefinition): boolean {
  if (definition.target !== 'cp-action' || !isCpActionId(definition.id)) return true;
  if (ROUTED_CP_SHORTCUT_ACTIONS.has(definition.id)) return true;
  const action = cpActionById(definition.id);
  if (!action || action.uiStatus !== 'ready') return false;
  if (action.placement !== 'hidden-ui-only') return true;
  return action.kind === 'command' && cpVariantHostAction(action).id !== action.id;
}

/**
 * Upstream's layout, derived from the vendored `hotkey.properties` snapshot
 * rather than hand-written, so the drift guard on that snapshot protects this
 * too. Entries that name no Ori Studio action, do not parse, or name an action
 * that cannot hold a default are dropped — the predicates the importer already
 * uses, so the two cannot disagree about a key.
 *
 * Ori Studio-only tools (radial snapping, the measure tools, the inline
 * simulator) keep their own default where it does not collide, since upstream
 * has no opinion about them and unbinding forty tools to be "pure" would be
 * worse than the half-migration this exists to fix. Where one *does* collide,
 * Oriedita wins: its keys being where the user expects them is the whole point.
 *
 * Collisions are judged within a scope, matching the duplicate-free invariant
 * `getShortcutRegistryDiagnostics` reports. Across scopes a shared chord is
 * ordinary — `viewport.delete` shares Delete with `edit.delete` by design.
 */
function buildOrieditaDefaultChords(): Map<ShortcutActionId, KeyChord[]> {
  const assigned = new Map<ShortcutActionId, KeyChord[]>();
  const claimed = new Set<string>();

  for (const [orieditaAction, keyStroke] of Object.entries(ORIEDITA_DEFAULT_HOTKEYS)) {
    const id = shortcutIdForOrieditaAction(orieditaAction);
    if (!id || assigned.has(id)) continue;
    const definition = getShortcutDefinition(id);
    if (!definition || !acceptsDerivedDefaultChord(definition)) continue;
    if (!ORIEDITA_LAYOUT_SCOPES.has(definition.scope)) continue;
    const parsed = parseOrieditaKeyStrokeStrict(keyStroke);
    if (!parsed.ok) continue;
    // Upstream binds `ctrl shift V` twice; first claimant in file order wins, so
    // the derived table stays duplicate-free the way the shipped one is.
    const claim = scopedChordId(definition.scope, parsed.chord);
    if (claimed.has(claim)) continue;
    claimed.add(claim);
    assigned.set(id, [parsed.chord]);
  }

  for (const definition of SHORTCUT_DEFINITIONS) {
    if (assigned.has(definition.id)) continue;
    assigned.set(
      definition.id,
      definition.defaultChords.filter(
        (chord) => !claimed.has(scopedChordId(definition.scope, chord))
      )
    );
  }
  return assigned;
}

/**
 * The layout swap covers the drawing surface only.
 *
 * What a user coming from Oriedita has in their hands is M/V/L, F, R — the tools.
 * Their app chrome is the platform's, not Oriedita's, and taking that over does
 * real damage for no muscle-memory gain: upstream's `prefAction` is Ctrl+Shift+P,
 * which would move Settings off the macOS-standard Cmd+comma, and its
 * `deleteSelectedLineSegmentAction` is DELETE alone, which would drop Backspace —
 * the only delete key most Mac laptops have.
 *
 * So `global` (menus), `viewport` (canvas navigation) and `simulator` keep Ori
 * Studio's chords under either source. In practice only `global` differs;
 * upstream ships no binding for the viewport verbs at all.
 */
const ORIEDITA_LAYOUT_SCOPES: ReadonlySet<ShortcutScope> = new Set(['crease-pattern']);

function scopedChordId(scope: ShortcutScope, chord: KeyChord): string {
  return `${scope}:${keyChordId(chord)}`;
}

function isCpActionId(id: ShortcutActionId): id is OristudioCpActionId {
  return id.startsWith('cp.action.');
}

/**
 * Built on first use rather than at module load: `parseKeyStroke` imports back
 * from this module, and calling into it while this module's body is still
 * running would read its tables before they exist.
 */
let orieditaDefaultChords: Map<ShortcutActionId, KeyChord[]> | null = null;

export function getDefaultShortcutChords(
  id: ShortcutActionId,
  defaultsSource: ShortcutDefaultsSource = 'ori-studio'
): KeyChord[] {
  const definition = getShortcutDefinition(id);
  if (!definition) return [];
  if (defaultsSource !== 'oriedita') return definition.defaultChords;
  orieditaDefaultChords ??= buildOrieditaDefaultChords();
  return orieditaDefaultChords.get(id) ?? definition.defaultChords;
}

/**
 * Whether an override may name this action at all.
 *
 * Lives here rather than beside either caller, because the two ways a user
 * assigns a key — the Oriedita import and capturing a chord in Settings — must
 * not disagree about it. They did: the import refused a not-implemented stub
 * while capture happily bound one, destroying a working default to do it.
 *
 * Overrides bypass every invariant `shortcutRegistry.test.ts` enforces on the
 * *default* table, so the rules that table encodes have to be re-applied: a
 * chord on a not-yet-implemented action does nothing, and a chord on an action
 * with no button arms a tool the rail cannot show as active.
 *
 * `edit.undo` / `edit.redo` are unbindable for a different reason —
 * {@link getResolvedShortcuts} *merges* their overrides with the defaults rather
 * than replacing, so an override there can only ever add a second chord. Any UI
 * claiming to move or clear them would be promising something that cannot happen.
 */
export function isShortcutBindable(id: ShortcutActionId): boolean {
  const definition = getShortcutDefinition(id);
  if (!definition) return false;
  if (shortcutKeepsDefaultChords(id)) return false;
  if (ROUTED_CP_SHORTCUT_ACTIONS.has(id)) return true;
  if (definition.target !== 'cp-action' || !isCpActionId(id)) return true;
  const action = cpActionById(id);
  if (!action) return true;
  if (action.uiStatus !== 'ready') return false;
  // A merged tool's non-host variant is hidden only because it has no button of
  // its own; `handleCpToolAction` arms its host, so the rail does light up. That
  // exemption is how `lengthenCrease2Action` keeps E.
  if (action.placement !== 'hidden-ui-only') return true;
  return action.kind === 'command' && cpVariantHostAction(action).id !== action.id;
}

function menuShortcut(
  id: MenuActionId,
  label: string,
  category: string,
  defaultChord: KeyChord | KeyChord[] | null,
  upstreamAction?: string
): ShortcutDefinition {
  const defaultChords = normalizeDefaultChords(defaultChord);
  return {
    id,
    label,
    category,
    scope: 'global',
    target: 'menu',
    defaultChord: defaultChords[0] ?? null,
    defaultChords,
    upstreamAction,
  };
}

function viewportShortcut(
  id: ViewportShortcutId,
  label: string,
  defaultChord: KeyChord | KeyChord[] | null,
  upstreamAction?: string
): ShortcutDefinition {
  const defaultChords = normalizeDefaultChords(defaultChord);
  return {
    id,
    label,
    category: 'Viewport',
    scope: 'viewport',
    target: 'viewport',
    defaultChord: defaultChords[0] ?? null,
    defaultChords,
    upstreamAction,
  };
}

function buildCpShortcutDefinitions(): ShortcutDefinition[] {
  const seen = new Set<string>();
  return ORISTUDIO_CP_ACTIONS.map((action) => {
    const defaultChord = defaultChordForCpAction(action.upstreamAction);
    const duplicate = defaultChord ? keyChordId(defaultChord) : null;
    const safeDefaultChord = duplicate && seen.has(duplicate) ? null : defaultChord;
    const defaultChords = normalizeDefaultChords(safeDefaultChord);
    if (duplicate && safeDefaultChord) seen.add(duplicate);
    return {
      id: action.id,
      label: action.label,
      category: action.group === 'line-type' ? 'Line Type' : cpCategoryLabel(action.group),
      scope: 'crease-pattern',
      target: 'cp-action',
      defaultChord: defaultChords[0] ?? null,
      defaultChords,
      upstreamAction: action.upstreamAction,
    };
  });
}

function normalizeDefaultChords(chords: KeyChord | KeyChord[] | null): KeyChord[] {
  if (!chords) return [];
  const values = Array.isArray(chords) ? chords : [chords];
  return values.map(normalizeKeyChord).filter((chord) => chord.key);
}

function defaultChordForCpAction(upstreamAction: string): KeyChord | null {
  const raw = ORIEDITA_DEFAULTS[upstreamAction];
  return raw ? parseOrieditaKeyStroke(raw, { ctrlAsPrimary: true }) : null;
}

function cpCategoryLabel(group: string): string {
  switch (group) {
    case 'select-edit':
      return 'Select And Edit';
    case 'draw':
      return 'Draw';
    case 'construct':
      return 'Construct';
    case 'transform':
      return 'Transform';
    case 'color':
      return 'Color';
    case 'annotations':
      return 'Annotations';
    case 'generators':
      return 'Generators';
    case 'measure':
      return 'Measure';
    case 'check-fix':
      return 'Check And Fix';
    case 'folding':
      return 'Fold';
    default:
      return 'Crease Pattern';
  }
}

export function getShortcutDefinition(id: ShortcutActionId): ShortcutDefinition | undefined {
  return SHORTCUT_DEFINITION_BY_ID.get(id);
}

/**
 * `reservedDefaultChords` is the only host-dependent field, and the host has to
 * be a parameter for the registry guard to mean anything: the invariant it
 * checks ("no shipped default is unreachable") is true on one host and false on
 * another, so a single answer would just be the answer for whoever ran it.
 */
export function getShortcutRegistryDiagnostics(
  host: ReservedKeyHost = currentReservedKeyHost()
): ShortcutRegistryDiagnostics {
  const mappedOrieditaActions = new Set(
    SHORTCUT_DEFINITIONS.map((definition) => definition.upstreamAction).filter(Boolean)
  );
  const duplicateBuckets = new Map<string, ShortcutActionId[]>();
  const reservedDefaultChords: ShortcutRegistryDiagnostics['reservedDefaultChords'] = [];

  for (const definition of SHORTCUT_DEFINITIONS) {
    for (const defaultChord of definition.defaultChords) {
      const duplicateKey = `${definition.scope}:${keyChordId(defaultChord)}`;
      duplicateBuckets.set(duplicateKey, [
        ...(duplicateBuckets.get(duplicateKey) ?? []),
        definition.id,
      ]);
      const classification = classifyReservedKey(defaultChord, host);
      if (classification !== 'allowed') {
        reservedDefaultChords.push({
          actionId: definition.id,
          chord: formatKeyChord(defaultChord),
          classification,
        });
      }
    }
  }

  return {
    unmappedOrieditaActions: Object.keys(ORIEDITA_DEFAULTS).filter(
      (action) => !mappedOrieditaActions.has(action)
    ),
    duplicateDefaultChords: Array.from(duplicateBuckets.entries())
      .filter((entry) => entry[1].length > 1)
      .map(([key, actionIds]) => {
        const [scope, chord] = key.split(':', 2) as [ShortcutScope, string];
        return { scope, chord, actionIds };
      }),
    reservedDefaultChords,
  };
}

export function getResolvedShortcut(
  id: ShortcutActionId,
  resolution: ShortcutResolutionInput = {}
): KeyChord | null {
  return getResolvedShortcuts(id, resolution)[0] ?? null;
}

export function getResolvedShortcuts(
  id: ShortcutActionId,
  resolution: ShortcutResolutionInput = {}
): KeyChord[] {
  const { overrides = {}, defaultsSource } = resolutionOf(resolution);
  const definition = getShortcutDefinition(id);
  if (!definition) return [];
  const defaultChords = getDefaultShortcutChords(id, defaultsSource);
  if (Object.prototype.hasOwnProperty.call(overrides, id)) {
    const overrideChords = (overrides[id] ?? [])
      .map(normalizeKeyChord)
      .filter((chord) => chord.key);
    // Merging against the *active* source's defaults, so Undo never picks up a
    // chord from the layout the user is not on.
    return shortcutKeepsDefaultChords(id)
      ? mergeKeyChords(defaultChords, overrideChords)
      : overrideChords;
  }
  return defaultChords;
}

export function shortcutKeepsDefaultChords(id: ShortcutActionId): boolean {
  return ALWAYS_AVAILABLE_DEFAULT_SHORTCUTS.has(id);
}

function mergeKeyChords(defaultChords: KeyChord[], overrideChords: KeyChord[]): KeyChord[] {
  const seen = new Set<string>();
  const merged: KeyChord[] = [];
  for (const chord of [...defaultChords, ...overrideChords]) {
    const key = keyChordId(chord);
    if (seen.has(key)) continue;
    seen.add(key);
    merged.push(chord);
  }
  return merged;
}

export function shortcutLabelForAction(
  id: ShortcutActionId,
  resolution: ShortcutResolutionInput = {}
): string | undefined {
  const chords = getResolvedShortcuts(id, resolution);
  return chords.length > 0 ? chords.map((chord) => formatKeyChord(chord)).join(' / ') : undefined;
}

export function findShortcutConflict(
  actionId: ShortcutActionId,
  chord: KeyChord,
  resolution: ShortcutResolutionInput = {}
): ShortcutDefinition | null {
  const definition = getShortcutDefinition(actionId);
  if (!definition) return null;

  for (const candidate of SHORTCUT_DEFINITIONS) {
    if (candidate.id === actionId) continue;
    if (!shortcutScopesOverlap(definition.scope, candidate.scope)) continue;
    if (
      getResolvedShortcuts(candidate.id, resolution).some((candidateChord) =>
        keyChordEquals(candidateChord, chord)
      )
    ) {
      return candidate;
    }
  }
  return null;
}

function shortcutScopesOverlap(a: ShortcutScope, b: ShortcutScope): boolean {
  if (a === b) return true;
  if (a === 'global' || b === 'global') return false;
  // Page placement exists only inside Diagram and declines otherwise.
  if (a === 'diagram-place' || b === 'diagram-place') return false;
  return a === 'viewport' || b === 'viewport';
}

export interface ShortcutShadowing {
  /** The other definition resolving to the same chord. */
  definition: ShortcutDefinition;
  /**
   * Which of the two the dispatcher actually reaches. Compare against the id you
   * asked about: not equal means that binding is dead while the other is live.
   */
  winnerId: ShortcutActionId;
  /**
   * Whether the loser is dead outright, or merely deferred.
   *
   * Two claimants defer rather than kill. The conditional scopes are not always
   * in the stack — `shortcutScopeStackForContext` pushes each only while its
   * surface owns the keyboard ({@link CONDITIONAL_SHORTCUT_SCOPES}). So a simulator binding
   * over a non-simulator one takes the chord *while a simulation is focused* and
   * gives it back otherwise, which is the documented intent at the top of this
   * file rather than a collision. A viewport binding that {@link shortcutMayDecline} is the same
   * story by a different mechanism: always in the stack, but it answers `false`
   * when it does not apply and dispatch continues past it.
   *
   * The shipped defaults already depend on it: `colCyanAction` F, `senbun_henkan2Action`
   * C and `deg2Action` R coexist with `simulator.toggleFaces`/`toggleCreases`/`replay`,
   * and the duplicate-chord test passes because they sit in different scopes.
   * A caller that refuses every shadowed chord — the Oriedita import did — throws
   * away keys over a conflict that does not exist; measured on that import, `C`
   * and `L` are recovered by drawing this distinction. (`F` and `R` are *not*:
   * each has a second crease-pattern claimant underneath the simulator one, which
   * is exactly why `kind` is computed from the highest-precedence *always-present*
   * claimant rather than from the top one.)
   */
  kind: 'hard' | 'conditional';
}

/**
 * Scope precedence exactly as the dispatcher sees it — the order
 * `shortcutScopeStackForContext` builds, with every optional scope present at
 * once, which is the arrangement in which shadowing actually happens. Every
 * {@link ShortcutScope} is in one of the two lists, so each has a place.
 */
const SHORTCUT_SCOPE_ORDER: readonly ShortcutScope[] = [
  ...CONDITIONAL_SHORTCUT_SCOPES.map(({ scope }) => scope),
  ...CONTEXT_SHORTCUT_SCOPES,
];

/**
 * The scopes `shortcutScopeStackForContext` pushes only while a surface has
 * registered an executor. A claim from one of these is a deferral rather than a
 * death for anything beneath it — see {@link ShortcutShadowing.kind}.
 */
const CONDITIONAL_SCOPES: ReadonlySet<ShortcutScope> = new Set(
  CONDITIONAL_SHORTCUT_SCOPES.map(({ scope }) => scope)
);

/**
 * Whether bindings in `scope` are dispatched only while their surface owns the
 * keyboard. A claim from such a scope defers a chord rather than killing it, so
 * conflict rules treat it the way they treat a declining viewport binding.
 */
export function isConditionalShortcutScope(scope: ShortcutScope): boolean {
  return CONDITIONAL_SCOPES.has(scope);
}

/** True when `a` is the definition `handleShortcutKeyDown` reaches first. */
function shortcutDispatchPrecedes(a: ShortcutDefinition, b: ShortcutDefinition): boolean {
  const scopeDelta = SHORTCUT_SCOPE_ORDER.indexOf(a.scope) - SHORTCUT_SCOPE_ORDER.indexOf(b.scope);
  if (scopeDelta !== 0) return scopeDelta < 0;
  // Within one scope the dispatcher takes `SHORTCUT_DEFINITIONS.find`'s answer,
  // so registry order decides.
  return SHORTCUT_DEFINITIONS.indexOf(a) < SHORTCUT_DEFINITIONS.indexOf(b);
}

/**
 * Conflict detection for bulk imports, modelling the resolution
 * {@link findShortcutConflict} deliberately does not.
 *
 * `findShortcutConflict` asks `shortcutScopesOverlap`, which answers `false` for
 * global↔crease-pattern. That is right for the manual capture UI — a CP tool
 * chord and a menu chord genuinely coexist most of the time, and warning on
 * every one of them would be noise. It is wrong for an import, because
 * `handleShortcutKeyDown` walks the scope stack and takes the *first* match: a
 * crease-pattern binding on Mod+S does not coexist with Save, it replaces it
 * whenever the CP canvas is the editing context. An Oriedita keymap is
 * single-scope and full of bare letters, so it produces exactly that collision
 * in bulk.
 *
 * Returns the other definition *and* the winner, because the two outcomes need
 * different words in the preview: an import that loses its own chord, and an
 * import that quietly takes one away from something else.
 */
export function findShortcutShadowing(
  actionId: ShortcutActionId,
  chord: KeyChord,
  resolution: ShortcutResolutionInput = {}
): ShortcutShadowing | null {
  const definition = getShortcutDefinition(actionId);
  if (!definition) return null;

  let leader = definition;
  let shadowed: ShortcutDefinition | null = null;
  // Tracked separately from `leader` on purpose. Classifying from the single
  // highest-precedence claimant is wrong whenever a `simulator` binding sits on
  // top of an always-in-stack one: the simulator claim reads "conditional" and
  // hides the collision underneath, so a caller that tolerates conditional
  // shadows applies a chord that is dead whenever no simulation is focused.
  // That shipped Oriedita's Fold key onto `F` and had it run the Auxiliary line
  // type instead, because `cp.action.line-type.auxiliary` also holds `F` in the
  // crease-pattern scope.
  let alwaysPresentLeader = definition;
  /**
   * A claimant that may not answer the chord, and so does not make `definition`
   * dead. Two kinds, for two different reasons:
   *
   * - **A conditional scope** (`simulator`, `references`), which is in the stack
   *   only while its surface owns the keyboard. This one is relative to `asked`:
   *   a simulator binding is never dispatched from a stack without its own scope,
   *   so from its point of view its own scope is always there and a sibling
   *   simulator claim is an ordinary same-scope collision, not a deferral.
   * - **A declining viewport binding**, which is always in the stack but hands
   *   the chord on when it does not apply. Not relative to anything — it is a
   *   property of the candidate alone, so no `asked`-side exemption applies.
   *
   * Both were once a single hard-coded scope check, which is why `Delete` used to
   * read as a collision with `viewport.delete` when the binding it really costs
   * is `edit.delete` underneath.
   */
  const mayNotAnswer = (candidate: ShortcutDefinition): boolean =>
    (candidate.scope !== definition.scope && isConditionalShortcutScope(candidate.scope)) ||
    shortcutMayDecline(candidate.id);

  for (const candidate of SHORTCUT_DEFINITIONS) {
    if (candidate.id === actionId) continue;
    if (
      !getResolvedShortcuts(candidate.id, resolution).some((candidateChord) =>
        keyChordEquals(candidateChord, chord)
      )
    ) {
      continue;
    }
    if (!shadowed || shortcutDispatchPrecedes(candidate, shadowed)) shadowed = candidate;
    if (shortcutDispatchPrecedes(candidate, leader)) leader = candidate;
    if (!mayNotAnswer(candidate) && shortcutDispatchPrecedes(candidate, alwaysPresentLeader)) {
      alwaysPresentLeader = candidate;
    }
  }

  if (!shadowed) return null;
  const kind = shortcutShadowingKind(definition, alwaysPresentLeader);

  // Report the claimant that *explains the classification*, which is not always
  // the top one. On a hard shadow the caller needs the always-in-stack blocker —
  // naming the simulator binding sitting above it points the user at something
  // that is not the reason their key is dead. On a conditional shadow the
  // simulator binding is the whole story, so the top claimant is right.
  if (kind === 'hard' && alwaysPresentLeader.id !== actionId) {
    return { definition: alwaysPresentLeader, winnerId: alwaysPresentLeader.id, kind };
  }
  return { definition: shadowed, winnerId: leader.id, kind };
}

/**
 * A loss to a claimant that may not answer is a deferral, not a death — see
 * {@link ShortcutShadowing.kind} and {@link shortcutMayDecline}. Anything else is
 * hard: `global` is always in the stack, `viewport` is too unless the binding
 * declines, and `crease-pattern` is whenever the CP canvas is the editing
 * context, which is the context these bindings exist to serve.
 */
function shortcutShadowingKind(
  asked: ShortcutDefinition,
  alwaysPresentLeader: ShortcutDefinition
): 'hard' | 'conditional' {
  // Conditional only when nothing that shares every stack with `asked` beats it —
  // i.e. the chord reaches `asked` in every stack its own scope appears in. Any
  // such winner makes it hard, however many simulator claimants happen to
  // outrank that winner.
  return alwaysPresentLeader.id !== asked.id ? 'hard' : 'conditional';
}

export function parseOrieditaKeyStroke(
  value: string,
  options: { ctrlAsPrimary?: boolean } = {}
): KeyChord | null {
  const parts = value.trim().split(/\s+/u).filter(Boolean);
  if (parts.length === 0) return null;

  const chord: KeyChord = { key: '' };
  for (const part of parts) {
    const token = part.toLowerCase();
    if (token === 'ctrl' || token === 'control') {
      if (options.ctrlAsPrimary) chord.primary = true;
      else chord.ctrl = true;
    } else if (token === 'meta' || token === 'cmd' || token === 'command') {
      chord.meta = true;
    } else if (token === 'alt' || token === 'option') {
      chord.alt = true;
    } else if (token === 'shift') {
      chord.shift = true;
    } else if (token === 'pressed') {
      continue;
    } else {
      chord.key = normalizeKey(token);
    }
  }

  return chord.key ? normalizeKeyChord(chord) : null;
}

export function keyChordFromKeyboardEvent(event: KeyboardEvent): KeyChord | null {
  const key = normalizeKey(event.key);
  if (!key || isModifierKey(key)) return null;
  const primary = event.metaKey || event.ctrlKey;
  return normalizeKeyChord({
    key,
    primary,
    ctrl: event.ctrlKey && !primary,
    meta: event.metaKey && !primary,
    alt: event.altKey,
    shift: event.shiftKey,
  });
}

export function normalizeKeyChord(chord: KeyChord): KeyChord {
  return {
    key: normalizeKey(chord.key),
    primary: chord.primary || undefined,
    ctrl: chord.ctrl || undefined,
    meta: chord.meta || undefined,
    alt: chord.alt || undefined,
    shift: chord.shift || undefined,
  };
}

export function keyChordEquals(a: KeyChord, b: KeyChord): boolean {
  return keyChordId(a) === keyChordId(b);
}

export function keyChordId(chord: KeyChord): string {
  const normalized = normalizeKeyChord(chord);
  return [
    normalized.primary ? 'primary' : '',
    normalized.ctrl ? 'ctrl' : '',
    normalized.meta ? 'meta' : '',
    normalized.alt ? 'alt' : '',
    normalized.shift ? 'shift' : '',
    normalized.key,
  ]
    .filter(Boolean)
    .join('+');
}

export function formatKeyChord(
  chord: KeyChord,
  options: { platform?: 'mac' | 'other' } = {}
): string {
  const platform = options.platform ?? (isApplePlatform() ? 'mac' : 'other');
  const normalized = normalizeKeyChord(chord);
  const parts = [
    normalized.primary ? (platform === 'mac' ? 'Cmd' : 'Ctrl') : '',
    normalized.ctrl ? 'Ctrl' : '',
    normalized.meta ? (platform === 'mac' ? 'Cmd' : 'Meta') : '',
    normalized.alt ? (platform === 'mac' ? 'Option' : 'Alt') : '',
    normalized.shift ? 'Shift' : '',
    displayKey(normalized.key),
  ].filter(Boolean);
  return parts.join('+');
}

/**
 * Chords the browser's own chrome takes before the page sees them.
 *
 * `primary+n` is here on a user report: it opens a new browser window and the
 * page never sees the keydown. Its neighbour `primary+,` is *not* — Chrome's
 * Preferences does not claim it away from a focused page, verified by hand.
 * Neither is guessable from the shape of the chord, so nothing else belongs here
 * without the same check.
 */
const WEB_HARD_RESERVED = new Set([
  'primary+l',
  'primary+n',
  'primary+w',
  'primary+t',
  'primary+shift+t',
  'primary+shift+i',
  'f5',
]);

/** Reload. Delivered to the page by some browsers and not others. */
const WEB_SOFT_RESERVED = new Set(['primary+r', 'primary+shift+r']);

/**
 * The predefined items in the macOS app submenu (`menus/nativeMenu.ts`).
 *
 * Hard-reserved for the opposite reason to the web list: the chord *is*
 * capturable, and capturing it is the problem. A page-level `preventDefault`
 * beats a native menu key equivalent in WKWebView — measured — and the
 * dispatcher preventDefaults every chord it claims, so binding Cmd+Q here would
 * silently stop Quit working from the keyboard.
 */
const MAC_DESKTOP_HARD_RESERVED = new Set(['primary+q', 'primary+h', 'primary+alt+h']);

/**
 * WebView2's built-in accelerator keys, which Windows desktop still has because
 * Tauri installs no native menu off macOS and nothing else claims them.
 *
 * Soft rather than hard, and this is a deliberate honesty about evidence: the
 * macOS entries above were measured in a real WKWebView, these are read off
 * Microsoft's `AreBrowserAcceleratorKeysEnabled` documentation and have not been
 * run on Windows. A warning is the right strength for that. `primary+s` and
 * `primary+o` are shipped defaults, so if the list is right they are already
 * broken on Windows — see the plan for the escape hatch that would turn the
 * whole set off.
 */
const WINDOWS_DESKTOP_SOFT_RESERVED = new Set([
  'f5',
  'f12',
  'primary+r',
  'primary+shift+r',
  'primary+shift+i',
  'primary+f',
  'primary+o',
  'primary+p',
  'primary+s',
  'primary+u',
]);

/**
 * Which host is answering. Desktop is split by OS because the two desktop
 * platforms reserve for unrelated reasons — our own menu on macOS, the webview
 * engine on Windows — and neither list applies to the other.
 */
export type ReservedKeyHost = 'web' | 'desktop-macos' | 'desktop-windows' | 'desktop-other';

export function currentReservedKeyHost(): ReservedKeyHost {
  if (!isDesktopRuntime()) return 'web';
  if (isApplePlatform()) return 'desktop-macos';
  if (isWindowsPlatform()) return 'desktop-windows';
  return 'desktop-other';
}

/**
 * Whether a chord can be bound on a given host, and how strongly.
 *
 * The host is a parameter with a live default rather than a module-level
 * constant: the settings capture and the Oriedita import both want the answer
 * for wherever they are running, and the tests want to pin each host without
 * touching globals.
 *
 * `desktop-other` (Linux/WebKitGTK) reserves nothing. It has no native menu, and
 * WebKitGTK's own bindings are editing commands plus the inspector, which is
 * only reachable when developer extras are on — a debug build.
 */
export function classifyReservedKey(
  chord: KeyChord,
  host: ReservedKeyHost = currentReservedKeyHost()
): ReservedKeyClassification {
  return describeReservedKey(chord, host).classification;
}

/**
 * Who takes the chord. Four reasons rather than one, because the message a user
 * needs is different in each case — "the desktop app can use this" is help on
 * the web and nonsense on desktop.
 *
 * The reason lives here, beside the tables that know it, so the copy cannot
 * drift: a settings dialog branching on the host itself would be a second
 * implementation of the same question.
 */
export type ReservedKeyReason =
  /** Browser chrome takes it before the page: new tab, address bar, DevTools. */
  | 'browser-chrome'
  /** Browser reload. Delivered by some browsers and not others. */
  | 'browser-reload'
  /** A predefined item in our own macOS app menu — Quit, Hide, Hide Others. */
  | 'app-menu'
  /** WebView2's built-in accelerator keys on Windows desktop. */
  | 'webview-accelerator';

export interface ReservedKeyDescription {
  classification: ReservedKeyClassification;
  /** Null exactly when the classification is `allowed`. */
  reason: ReservedKeyReason | null;
}

const ALLOWED: ReservedKeyDescription = { classification: 'allowed', reason: null };

export function describeReservedKey(
  chord: KeyChord,
  host: ReservedKeyHost = currentReservedKeyHost()
): ReservedKeyDescription {
  const id = keyChordId(chord);
  switch (host) {
    case 'web':
      if (WEB_HARD_RESERVED.has(id)) {
        return { classification: 'hard-reserved', reason: 'browser-chrome' };
      }
      if (WEB_SOFT_RESERVED.has(id)) {
        return { classification: 'soft-reserved', reason: 'browser-reload' };
      }
      return ALLOWED;
    case 'desktop-macos':
      return MAC_DESKTOP_HARD_RESERVED.has(id)
        ? { classification: 'hard-reserved', reason: 'app-menu' }
        : ALLOWED;
    case 'desktop-windows':
      return WINDOWS_DESKTOP_SOFT_RESERVED.has(id)
        ? { classification: 'soft-reserved', reason: 'webview-accelerator' }
        : ALLOWED;
    case 'desktop-other':
      return ALLOWED;
  }
}

function normalizeKey(key: string): string {
  const lower = key.toLowerCase();
  switch (lower) {
    case ' ':
    case 'spacebar':
      return 'space';
    case 'esc':
      return 'escape';
    case 'del':
      return 'delete';
    case 'return':
      return 'enter';
    case 'plus':
      return '+';
    case 'minus':
      return '-';
    default:
      return lower;
  }
}

/**
 * A key as a *hint*, for a menu row or a settings table.
 *
 * The `default` arm only knows single characters and `F<n>`, so every other
 * multi-character `KeyboardEvent.key` used to fall through as the raw
 * lowercase name — the simulator's menu read "Shift+arrowleft". Everything the
 * registry can bind, and everything a rebind can produce, is named here.
 *
 * Arrows are the glyphs rather than words. They are what every other
 * application prints, they are the symbol on the key itself, and they keep a
 * chord to one narrow column — "Shift+←" against "Shift+Arrow Left", in a
 * right-aligned slot that sits beside a label. Plain text, so nothing needs a
 * component: the same string works in a menu row, the settings table, and the
 * conflict messages. The native macOS menu is unaffected — Tauri accelerators
 * are built by `acceleratorKey` in `menus/nativeMenu.ts`, not by this.
 */
function displayKey(key: string): string {
  switch (key) {
    case 'arrowleft':
      return '←';
    case 'arrowright':
      return '→';
    case 'arrowup':
      return '↑';
    case 'arrowdown':
      return '↓';
    case 'delete':
      return 'Delete';
    case 'backspace':
      return 'Backspace';
    case 'escape':
      return 'Esc';
    case 'enter':
      return 'Enter';
    case 'space':
      return 'Space';
    case 'tab':
      return 'Tab';
    case 'home':
      return 'Home';
    case 'end':
      return 'End';
    case 'pageup':
      return 'Page Up';
    case 'pagedown':
      return 'Page Down';
    case 'insert':
      return 'Insert';
    case 'capslock':
      return 'Caps Lock';
    // The dedicated context-menu key. "Menu" is what the keycap says; the glyph
    // (☰) is not on every keyboard's key and reads as a hamburger elsewhere.
    case 'contextmenu':
      return 'Menu';
    case ',':
    case '.':
    case '/':
    case '-':
    case '=':
    case '+':
      return key;
    default:
      return key.length === 1 ? key.toUpperCase() : key.replace(/^f(\d+)$/u, 'F$1');
  }
}

function isModifierKey(key: string): boolean {
  return key === 'control' || key === 'ctrl' || key === 'meta' || key === 'shift' || key === 'alt';
}
