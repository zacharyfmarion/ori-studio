import type { TFunction } from 'i18next';
import type { ShortcutActionId } from '../../keyboard/shortcuts';
import { MAX_STEP_ANNOTATIONS } from '../annotate/annotationModel';
import type { DiagramLinkStatus } from '../capture/linkStatus';
import {
  DIAGRAM_FOLD_SHOW_AS,
  DIAGRAM_SHOW_AS,
  type DiagramShowAs,
  type DiagramStep,
} from '../document/diagramDocument';
import { importFromFileLabel } from './diagramImportWays';
import type { DiagramTurnActionId } from './diagramTurnActions';

/**
 * The verbs a diagram step offers, arranged as the card's context menu
 * presents them: the verbs used most at the top, the rest grouped under
 * Insert, Move, Picture and On the Page, then Delete. The Step pane picks its
 * verbs from the same list by id ({@link diagramStepCommand}), wherever they
 * sit in it.
 *
 * `foldedFigureActions.ts`'s shape: React-free and store-free, taking the
 * step's position plus bound callbacks and returning plain data, so the
 * surfaces cannot drift (a verb added here appears in each) and the gating is
 * testable on its own. Each surface owns only its rendering.
 */

/**
 * A step verb. The id is also its icon's name, resolved to a component by
 * `diagramActionIcons.tsx` (this module stays JSX-free).
 */
export type DiagramStepActionId =
  | 'insert-before'
  | 'insert-after'
  | 'insert-turn-over'
  | 'insert-rotate'
  | 'duplicate'
  | 'move-earlier'
  | 'move-later'
  | 'start-page'
  | 'reset-size'
  | 'reset-position'
  | 'reset-layout'
  | 'upload-picture'
  | 'draw-pattern'
  | 'edit-pattern'
  | 'link-pattern'
  | 'from-references'
  | 'from-fold'
  | 'import-steps'
  | 'make-turn-over'
  | 'make-rotate'
  | 'refresh-picture'
  /** Several selected steps' Refresh while a run goes (`diagramBatchActions.ts`). */
  | 'stop-refreshing'
  | 'update-enlarged'
  | 'update-all-enlarged'
  | 'open-in-edit'
  | 'open-in-references'
  | 'open-in-fold'
  | 'replace-from-references'
  | 'make-marks-editable'
  | 'add-fold-lines'
  | 'remove-fold-lines'
  | 'adjust-pose'
  | 'annotate'
  | 'export-picture'
  | 'remove-picture'
  | 'delete';

export interface DiagramStepCommand {
  kind: 'command';
  /** A step's verb — or a turn's (`diagramTurnActions.ts`), which shares the shape. */
  id: DiagramStepActionId | DiagramTurnActionId;
  label: string;
  disabled: boolean;
  /** Why it is disabled, for a tooltip or a menu row's hint; on a few verbs, what it does. */
  hint?: string;
  /**
   * Refusing for now — its request is running — but not disabled, so a pane
   * row keeps the focus and says so (`ActionList`'s `waiting`).
   */
  waiting?: boolean;
  danger?: boolean;
  /** An on/off verb's state, for a surface that shows it as a check. */
  checked?: boolean;
  /** `checked` marks one of a set rather than an on/off verb: a menu draws a radio row. */
  radio?: true;
  /**
   * The key that runs the same verb, for a surface that shows chords (a menu
   * row). Its own path: the key goes through the shortcut runtime, the row
   * through `run`; both end at the same store action.
   */
  shortcutId?: ShortcutActionId;
  run: () => void;
}

export interface DiagramStepSeparator {
  kind: 'separator';
  id: string;
}

/**
 * A verb with a choice of ways (D19): Show as and Duplicate as, one option per
 * way a linked pattern is shown. A menu draws it as a submenu; the Step pane
 * draws Show as as a segmented row.
 */
export interface DiagramStepChoice {
  kind: 'choice';
  id: 'show-as' | 'duplicate-as';
  label: string;
  disabled: boolean;
  hint?: string;
  options: { id: DiagramShowAs; label: string; checked?: boolean; run: () => void }[];
}

/**
 * Verbs kept together under one name, which a menu draws as a submenu: Insert,
 * Move, Picture, On the Page. Disabled, saying why, when none of its verbs can
 * run, since a closed submenu cannot show its rows' own reasons.
 */
export interface DiagramStepGroup {
  kind: 'group';
  id: 'insert' | 'move' | 'picture' | 'page';
  label: string;
  disabled: boolean;
  hint?: string;
  items: (DiagramStepCommand | DiagramStepSeparator)[];
}

export type DiagramStepAction =
  DiagramStepCommand | DiagramStepSeparator | DiagramStepChoice | DiagramStepGroup;

/** What the verbs are gated on. */
export interface DiagramStepActionState {
  /** The step's 0-based place among the steps and the turns between them (D22). */
  index: number;
  /** How many steps and turns the diagram has. */
  count: number;
  /** The step's number: its place among the steps alone. */
  number: number;
  /**
   * Made by a newer build and carried verbatim. It can move and go, but not be
   * copied: its stored form names its own id.
   */
  locked: boolean;
  /** The whole diagram came from a newer build and nothing may change it. */
  readOnly: boolean;
  /** The step has a picture this build can draw. */
  hasPicture: boolean;
  /** The step has a picture or a link to a pattern, which Remove picture takes away. */
  hasSource: boolean;
  /** How the step's link to the crease pattern stands; null for a step that is not linked. */
  link: DiagramLinkStatus | null;
  /**
   * What the step is linked to: a pattern of the crease pattern (`cp`), which
   * Refresh captures again, the sheet it was sent from in References, which
   * it never follows (D6), or a step of a Fold sequence (`fold`), which
   * Refresh captures again from the sequence (fold-workspace plan D17). `own`
   * for a step that owns its pattern, which every way of showing it and Refresh
   * capture from the file: Edit's is asked for nothing, Edit Pattern… opens it,
   * and Link Pattern… links the step anew. Null for a step that is not linked.
   */
  linkKind: 'cp' | 'own' | 'references' | 'fold' | null;
  /**
   * The project's Fold sequence has steps to pull into the diagram: From
   * Fold… is offered on an empty step only then — a project that never
   * folded in Fold has no use for it. Absent, none.
   */
  foldSteps?: boolean;
  /** The step starts a new page ("Start a new page here"). */
  breakBefore: boolean;
  /** A 3D picture whose light is not the diagram's style's any more: Refresh relights it. */
  lightingChanged: boolean;
  /**
   * A flat fold captured before its faces on the paper were kept (Revision
   * 2), which an enlarged step's frame anchors to: Refresh keeps them, so it
   * is offered even while the picture shows its pattern as it is — the way
   * the "Refresh step N to anchor the frame" notice points.
   */
  facesMissing: boolean;
  /**
   * A flat fold with an x-ray whose faces were kept before their creases
   * were (Revision 3, R3-16b B): Refresh keeps them, so its windows draw the
   * creases of the faces they show, and it is offered while the picture shows
   * its pattern as it is.
   */
  creasesMissing?: boolean;
  /**
   * A folded step linked before its link kept its sheet's drawn lines, on a
   * pattern with aux lines (`drawnLinesUntracked`): an aux edit since cannot
   * be told, so Refresh is offered while it reads current.
   */
  drawnLinesUntracked: boolean;
  /** A capture of this step is running. */
  capturing: boolean;
  /** A crease pattern is open to link to. */
  patternOpen: boolean;
  /**
   * How a step shows its pattern, linked or its own (D19); null for any other step.
   * `'none'` for a saved Defox view, which is none of the three ways: each is
   * offered, and choosing one replaces the view with Ori Studio's own picture.
   */
  showAs: DiagramShowAs | 'none' | null;
  /**
   * Shown Simulated above 0%: only Pose captures it again, so Refresh is
   * "Pose Again" and opens it (D19).
   */
  poseAgain: boolean;
  /**
   * A References step whose card's marks are part of its picture (17e): how
   * many marks it would lift, how many the step would hold with them, the
   * author's own beside them, and whether that fits — Make Marks Editable's
   * gate. Null for any other step, the verb then not offered.
   */
  cardMarks: CardMarksGate | null;
  /**
   * What Add and Remove Fold Lines have to do on the step (`foldLineVerbs`),
   * each offered only while it has something. Absent, neither is: the Step
   * pane has a switch in their place.
   */
  foldLines?: { add: boolean; remove: boolean };
  /**
   * An enlarged step whose area is in the diagram (review fix 4): the number
   * of the step it is on, which Update places the frame again from; whether
   * the step is out of date (`areaStatus.ts` `outOfDate`), which Update is
   * held for otherwise, as Refresh Picture is for a current picture; and
   * whether its Update is running. Null for any other step, the verb then not
   * offered.
   */
  enlargedArea: { number: number; outOfDate: boolean; updating: boolean } | null;
  /**
   * A step that holds areas with steps enlarged from them (review fix 4): how
   * many of those are out of date, which Update All places. Null for any
   * other step, the verb then not offered.
   */
  heldAreas: { outOfDate: number } | null;
  /**
   * A step placed by hand on the pages: whether its size is pinned, whether
   * any part is moved, and whether a newer build placed it — what Reset
   * Size, Reset Position and Reset Layout are offered by. Absent for a step
   * placed nowhere ({@link placementState}).
   */
  placement?: { size: boolean; position: boolean; newer: boolean };
}

/** A step's {@link DiagramStepActionState.placement}, to spread into its state: nothing for a step placed nowhere. */
export function placementState(
  step: Pick<DiagramStep, 'place' | 'placeNewer'>
): Pick<DiagramStepActionState, 'placement'> {
  const { place, placeNewer } = step;
  if (!place && !placeNewer) return {};
  return {
    placement: {
      size: !!place?.scale,
      position: !!(place?.frame || place?.number || place?.picture || place?.text),
      newer: !!placeNewer,
    },
  };
}

export interface DiagramStepActionDeps {
  t: TFunction;
  insert: (where: 'before' | 'after') => void;
  /** Add a turn after the step (D22). */
  insertTurn: (kind: 'turn-over' | 'rotate') => void;
  /** Make the empty step a turn in its place (D24). */
  makeTurn: (kind: 'turn-over' | 'rotate') => void;
  duplicate: () => void;
  move: (direction: 'earlier' | 'later') => void;
  /** Start a new page at the step, or stop doing so. */
  toggleBreak: () => void;
  resetPlacement?: (part: 'scale' | 'position' | 'all') => void;
  /** Pick a file for the step's picture: its first, or in place of the one it has. */
  uploadPicture: () => void;
  /** Draw an empty step's pattern, in the crease pattern editor. */
  drawPattern: () => void;
  /** Edit the pattern a step owns, in the crease pattern editor. */
  editPattern: () => void;
  /** Choose the pattern the step shows: the picker, in the Step pane. */
  linkPattern: () => void;
  /**
   * Capture a linked step's picture again from its pattern as it is now — or,
   * for a step that only Pose captures (`poseAgain`), open it in Pose.
   */
  refreshPicture: () => void;
  /** Place an enlarged step's frame again from its area as it is now (review fix 4). */
  updateEnlarged: () => void;
  /** Place every step enlarged from the step's areas that is out of date again (review fix 4). */
  updateAllEnlarged: () => void;
  /** Show a linked step's pattern in Edit. */
  openInEdit: () => void;
  /** Show the sheet a References step was sent from, in References. */
  openInReferences: () => void;
  /** Show a Fold step's step in Fold. */
  openInFold: () => void;
  /** Fill an empty step from the References browser. */
  fromReferences: () => void;
  /** Fill an empty step from the Fold browser. */
  fromFold: () => void;
  /** Fill an empty step from files: the step import dialog, its first step taking this one's place. */
  importSteps: () => void;
  /** Replace a References step's card from the References browser, its own card marked. */
  replaceFromReferences: () => void;
  /** Lift a References step's card's marks out of its picture into annotations (17e). */
  makeMarksEditable: () => void;
  /** Have the app draw the step's fold lines, or take them away. */
  switchFoldLines: (on: boolean) => void;
  /** Show a linked step's pattern another way (D19). */
  showAs: (way: DiagramShowAs) => void;
  /** A copy of a linked step after it, shown another way (D19). */
  duplicateAs: (way: DiagramShowAs) => void;
  /** Open the step in Pose (D5). */
  adjustPose: () => void;
  /** Open the step in Annotate (D8). */
  annotate: () => void;
  exportPicture: () => void;
  removePicture: () => void;
  remove: () => void;
}

/** The verbs that change nothing, offered on a read-only diagram too. */
const READ_ONLY_VERBS: ReadonlySet<DiagramStepActionId> = new Set([
  'export-picture',
  'open-in-edit',
  'open-in-references',
  'open-in-fold',
]);

/** The verbs that have a key of their own. */
const STEP_ACTION_SHORTCUTS: Partial<Record<DiagramStepActionId, ShortcutActionId>> = {
  'move-earlier': 'diagram.moveStepEarlier',
  'move-later': 'diagram.moveStepLater',
  delete: 'edit.delete',
};

export function buildDiagramStepActions(
  state: DiagramStepActionState,
  deps: DiagramStepActionDeps
): DiagramStepAction[] {
  const { t } = deps;
  const readOnlyHint = t(
    'panels:diagram.actions.readOnlyHint',
    'This diagram was made with a newer Ori Studio and opens read-only'
  );
  const lockedEditHint = t(
    'panels:diagram.actions.lockedEditHint',
    'Made with a newer Ori Studio: it can be moved or deleted, not changed'
  );
  const capturingHint = t('panels:diagram.actions.capturingHint', 'Its picture is being captured');
  const command = (
    id: DiagramStepActionId,
    label: string,
    run: () => void,
    blocked: boolean,
    hint?: string,
    danger?: boolean
  ): DiagramStepCommand => {
    // A verb that only reads the diagram is not held back by its being read-only.
    const gated = state.readOnly && !READ_ONLY_VERBS.has(id);
    const disabled = gated || blocked;
    const shortcutId = STEP_ACTION_SHORTCUTS[id];
    return {
      kind: 'command',
      id,
      label,
      disabled,
      hint: gated ? readOnlyHint : blocked ? hint : undefined,
      ...(danger ? { danger } : {}),
      ...(shortcutId ? { shortcutId } : {}),
      run,
    };
  };

  // A Fold step is captured from its sequence, and a step's own pattern from the file: neither from Edit's.
  const fold = state.linkKind === 'fold';
  const own = state.linkKind === 'own';
  const patternReady = fold || own || state.patternOpen;
  const missingHint = fold
    ? t('panels:diagram.fold.missingHint', 'Its step is gone from Fold, or no longer folds')
    : t('panels:diagram.actions.missingHint', 'Its pattern is gone: relink it to another');
  // A way to show the pattern needs a capture: the pattern open, the region there, no capture running.
  const showBlocked = state.locked || !patternReady || state.capturing || state.link === 'missing';
  const showHint = state.locked
    ? lockedEditHint
    : !patternReady
      ? t('panels:diagram.actions.noPatternOpenHint', 'Its crease pattern isn’t open')
      : state.capturing
        ? capturingHint
        : missingHint;
  // A Fold step is its crease pattern or its folded form, never simulated.
  const ways = fold ? DIAGRAM_FOLD_SHOW_AS : DIAGRAM_SHOW_AS;
  const choice = (
    id: DiagramStepChoice['id'],
    label: string,
    run: (way: DiagramShowAs) => () => void,
    current: DiagramShowAs | null
  ): DiagramStepChoice => {
    const gated = state.readOnly;
    const disabled = gated || showBlocked;
    return {
      kind: 'choice',
      id,
      label,
      disabled,
      ...(disabled ? { hint: gated ? readOnlyHint : showHint } : {}),
      options: ways.map((way) => ({
        id: way,
        label: showAsName(way, t),
        ...(current === null ? {} : { checked: way === current }),
        run: run(way),
      })),
    };
  };

  /** An enabled verb's tooltip: what it does, naming what it acts from. */
  const withHint = (action: DiagramStepCommand, hint: string): DiagramStepCommand =>
    action.disabled ? action : { ...action, hint };

  /** Update (review fix 4): held, saying so, while the step is up to date with its area; waiting while it runs. */
  const updateEnlargedCommand = ({
    number,
    outOfDate,
    updating,
  }: NonNullable<DiagramStepActionState['enlargedArea']>) => {
    const waiting = updating && !state.locked && !state.readOnly;
    const action = command(
      'update-enlarged',
      t('panels:diagram.actions.updateEnlarged', 'Update'),
      deps.updateEnlarged,
      state.locked || state.capturing || (!outOfDate && !waiting),
      state.locked
        ? lockedEditHint
        : state.capturing
          ? capturingHint
          : t(
              'panels:diagram.actions.updateEnlargedCurrent',
              'Up to date with step {{number}}’s area',
              { number }
            )
    );
    if (waiting) return { ...action, hint: capturingHint, waiting: true, run: () => {} };
    return withHint(
      action,
      t(
        'panels:diagram.actions.updateEnlargedHint',
        'Place the frame again from step {{number}}’s area as it is now',
        { number }
      )
    );
  };

  /**
   * Verbs under one name (a menu's submenu), or nothing when none applies to
   * the step. Disabled when none can run, with every reason its verbs give —
   * once each, one to a line — or the one `hint` that says it for them all.
   */
  const group = (
    id: DiagramStepGroup['id'],
    label: string,
    items: DiagramStepGroup['items'],
    hint?: string
  ): DiagramStepGroup[] => {
    const verbs = items.filter((item): item is DiagramStepCommand => item.kind === 'command');
    if (verbs.length === 0) return [];
    const disabled = verbs.every((verb) => verb.disabled);
    const why =
      hint ?? [...new Set(verbs.flatMap((verb) => (verb.hint ? [verb.hint] : [])))].join('\n');
    return [
      { kind: 'group', id, label, disabled, ...(disabled && why ? { hint: why } : {}), items },
    ];
  };
  const present = (...actions: (DiagramStepCommand | null)[]): DiagramStepCommand[] =>
    actions.filter((action): action is DiagramStepCommand => action !== null);

  const insert = [
    command(
      'insert-before',
      t('panels:diagram.actions.insert.stepBefore', 'Step Before'),
      () => deps.insert('before'),
      false
    ),
    command(
      'insert-after',
      t('panels:diagram.actions.insert.stepAfter', 'Step After'),
      () => deps.insert('after'),
      false
    ),
    command(
      'insert-turn-over',
      t('panels:diagram.actions.insert.turnOverAfter', 'Turn Over After'),
      () => deps.insertTurn('turn-over'),
      false
    ),
    command(
      'insert-rotate',
      t('panels:diagram.actions.insert.rotateAfter', 'Rotate After'),
      () => deps.insertTurn('rotate'),
      false
    ),
  ];
  const duplicate = command(
    'duplicate',
    t('panels:diagram.actions.duplicate', 'Duplicate Step'),
    deps.duplicate,
    state.locked,
    t(
      'panels:diagram.actions.lockedHint',
      'Made with a newer Ori Studio: it can be moved or deleted, not copied'
    )
  );
  const duplicateAs =
    state.showAs === null
      ? []
      : [
          choice(
            'duplicate-as',
            t('panels:diagram.actions.duplicateAs', 'Duplicate As'),
            (way) => () => deps.duplicateAs(way),
            null
          ),
        ];
  // How a linked pattern is shown: the Step pane's Show as row, as a submenu here.
  const showAs =
    state.showAs === null
      ? []
      : [
          choice(
            'show-as',
            t('panels:diagram.actions.showAs', 'Show As'),
            (way) => () => deps.showAs(way),
            state.showAs === 'none' ? null : state.showAs
          ),
        ];

  const move: DiagramStepGroup['items'] = [
    command(
      'move-earlier',
      t('panels:diagram.actions.move.earlier', 'Earlier'),
      () => deps.move('earlier'),
      state.index <= 0,
      t('panels:diagram.actions.firstHint', 'Already the first step')
    ),
    command(
      'move-later',
      t('panels:diagram.actions.move.later', 'Later'),
      () => deps.move('later'),
      state.index >= state.count - 1,
      t('panels:diagram.actions.lastHint', 'Already the last step')
    ),
    {
      ...command(
        'start-page',
        t('panels:diagram.actions.startPage', 'Start a New Page Here'),
        deps.toggleBreak,
        state.locked || state.number <= 1,
        state.locked
          ? lockedEditHint
          : t('panels:diagram.actions.firstPageHint', 'The first step always starts a page')
      ),
      checked: state.breakBefore,
    },
  ];

  // A step placed by hand on the pages: the way back, part by part.
  const { placement } = state;
  const page = placement
    ? [
        ...(placement.size && !placement.newer
          ? [
              command(
                'reset-size',
                t('panels:diagram.placement.resetSize', 'Reset Size'),
                () => deps.resetPlacement?.('scale'),
                state.locked,
                lockedEditHint
              ),
            ]
          : []),
        ...(placement.position && !placement.newer
          ? [
              command(
                'reset-position',
                t('panels:diagram.placement.resetPosition', 'Reset Position'),
                () => deps.resetPlacement?.('position'),
                state.locked,
                lockedEditHint
              ),
            ]
          : []),
        command(
          'reset-layout',
          t('panels:diagram.placement.resetLayout', 'Reset Layout'),
          () => deps.resetPlacement?.('all'),
          state.locked,
          lockedEditHint
        ),
      ]
    : [];

  const upload = command(
    'upload-picture',
    state.hasPicture
      ? t('panels:diagram.actions.replacePicture', 'Replace Picture…')
      : t('panels:diagram.actions.uploadPicture', 'Upload Picture…'),
    deps.uploadPicture,
    state.locked || state.capturing,
    state.locked ? lockedEditHint : capturingHint
  );
  const drawPattern = state.hasSource
    ? null
    : command(
        'draw-pattern',
        t('panels:diagram.actions.drawPattern', 'Draw Pattern…'),
        deps.drawPattern,
        state.locked || state.capturing,
        state.locked ? lockedEditHint : capturingHint
      );
  const editPattern = !own
    ? null
    : command(
        'edit-pattern',
        t('panels:diagram.actions.editPattern', 'Edit Pattern…'),
        deps.editPattern,
        state.locked || state.link === 'missing',
        state.locked ? lockedEditHint : missingHint
      );
  const link = command(
    'link-pattern',
    state.linkKind !== 'cp'
      ? t('panels:diagram.actions.linkPattern', 'Link Pattern…')
      : t('panels:diagram.actions.relinkPattern', 'Relink Pattern…'),
    deps.linkPattern,
    state.locked || !state.patternOpen || state.capturing,
    state.locked
      ? lockedEditHint
      : !state.patternOpen
        ? t('panels:diagram.actions.noPatternHint', 'Open a crease pattern in Edit to link it')
        : capturingHint
  );
  // An empty step's way to a picture from References, or from Fold: on a
  // step with one, the cards would go after it, which the header's From
  // References… and From Fold… already do.
  const fromReferences = state.hasSource
    ? null
    : command(
        'from-references',
        t('panels:diagram.actions.fromReferences', 'From References…'),
        deps.fromReferences,
        state.locked || !state.patternOpen || state.capturing,
        state.locked
          ? lockedEditHint
          : !state.patternOpen
            ? t(
                'panels:diagram.actions.noPatternReferencesHint',
                'Open a crease pattern in Edit to plan its folds'
              )
            : capturingHint
      );
  const fromFold =
    state.hasSource || !state.foldSteps
      ? null
      : command(
          'from-fold',
          t('panels:diagram.fold.fromFold', 'From Fold…'),
          deps.fromFold,
          state.locked || state.capturing,
          state.locked ? lockedEditHint : capturingHint
        );
  // And from files, through the step import dialog: its first step fills this one.
  const importSteps = state.hasSource
    ? null
    : command(
        'import-steps',
        importFromFileLabel(t),
        deps.importSteps,
        state.locked || state.capturing,
        state.locked ? lockedEditHint : capturingHint
      );
  // An empty step can be a turn instead (D24): the verbs are noise on any other.
  const makeTurn =
    state.hasSource || state.locked
      ? []
      : [
          command(
            'make-turn-over',
            t('panels:diagram.actions.makeTurnOver', 'Make Turn Over'),
            () => deps.makeTurn('turn-over'),
            false
          ),
          command(
            'make-rotate',
            t('panels:diagram.actions.makeRotate', 'Make Rotate'),
            () => deps.makeTurn('rotate'),
            false
          ),
        ];
  // Only a pattern, linked or its own, or a Fold step can be refreshed: on any other step the verb is noise.
  const patternLink = state.linkKind === 'cp' || own || fold ? state.link : null;
  const refresh =
    patternLink === null
      ? null
      : command(
          'refresh-picture',
          state.poseAgain
            ? t('panels:diagram.actions.poseAgain', 'Pose Again')
            : t('panels:diagram.actions.refreshPicture', 'Refresh Picture'),
          deps.refreshPicture,
          state.capturing || !refreshable(patternLink, stillBehind(state), patternReady),
          state.capturing
            ? capturingHint
            : fold && patternLink === 'missing'
              ? missingHint
              : fold && patternLink === 'current' && !stillBehind(state)
                ? t('panels:diagram.fold.currentHint', 'Already shows its step as it is')
                : refreshHint(patternLink, stillBehind(state), patternReady, t)
        );
  const openInEdit =
    patternLink === null || fold || own
      ? null
      : command(
          'open-in-edit',
          t('panels:diagram.actions.openInEdit', 'Open in Edit'),
          deps.openInEdit,
          !state.patternOpen,
          t('panels:diagram.actions.noPatternOpenHint', 'Its crease pattern isn’t open')
        );
  const openInFold =
    patternLink === null || !fold
      ? null
      : command(
          'open-in-fold',
          t('panels:diagram.fold.openInFold', 'Open in Fold'),
          deps.openInFold,
          patternLink === 'missing',
          missingHint
        );
  // An enlarged step's frame placed again from its area as it is now, over any move made on it (review
  // fix 4): what "Step N's area changed" asks for, as Refresh Picture is what "the pattern changed" does,
  // and held, as that is, while there is nothing to bring up to date.
  const update = state.enlargedArea === null ? null : updateEnlargedCommand(state.enlargedArea);
  // The area's own step: every step enlarged from it that is out of date, as its Enlarged section offers.
  const updateAll =
    state.heldAreas === null
      ? null
      : withHint(
          command(
            'update-all-enlarged',
            t('panels:diagram.annotations.updateAll', 'Update All'),
            deps.updateAllEnlarged,
            state.locked || state.heldAreas.outOfDate === 0,
            state.locked
              ? lockedEditHint
              : t(
                  'panels:diagram.annotations.updateAllCurrent',
                  'Every step enlarged from this area is up to date'
                )
          ),
          t(
            'panels:diagram.annotations.updateAllHint',
            'Place the frame again on each step enlarged from this area that is out of date, from the area as it is now'
          )
        );
  // A References step is never refreshed (D6): it leads back to its sheet.
  const sent = state.linkKind === 'references';
  const replaceFromReferences = !sent
    ? null
    : command(
        'replace-from-references',
        t('panels:diagram.actions.replaceFromReferences', 'Replace from References…'),
        deps.replaceFromReferences,
        state.locked || !state.patternOpen || state.capturing,
        state.locked
          ? lockedEditHint
          : !state.patternOpen
            ? t('panels:diagram.actions.noPatternOpenHint', 'Its crease pattern isn’t open')
            : capturingHint
      );
  // A step made before marks were lifted keeps them in its picture until asked (17e, RM8).
  const makeMarksEditable =
    !sent || state.cardMarks === null
      ? null
      : command(
          'make-marks-editable',
          t('panels:diagram.actions.makeMarksEditable', 'Make Marks Editable'),
          deps.makeMarksEditable,
          state.locked || !state.cardMarks.fits,
          state.locked ? lockedEditHint : tooManyMarksHint(state.cardMarks, t)
        );
  const addFoldLines = !state.foldLines?.add
    ? null
    : command(
        'add-fold-lines',
        addFoldLinesLabel(t),
        () => deps.switchFoldLines(true),
        state.capturing,
        capturingHint
      );
  const removeFoldLines = !state.foldLines?.remove
    ? null
    : command(
        'remove-fold-lines',
        removeFoldLinesLabel(t),
        () => deps.switchFoldLines(false),
        false
      );
  const openInReferences = !sent
    ? null
    : command(
        'open-in-references',
        t('panels:diagram.actions.openInReferences', 'Open in References'),
        deps.openInReferences,
        !state.patternOpen,
        t('panels:diagram.actions.noPatternOpenHint', 'Its crease pattern isn’t open')
      );
  // Pose needs something to pose: a picture, or a link whose picture it
  // chooses how to show.
  const adjustPose = command(
    'adjust-pose',
    t('panels:diagram.actions.adjustPose', 'Adjust Pose'),
    deps.adjustPose,
    state.locked || !state.hasSource,
    state.locked
      ? lockedEditHint
      : t('panels:diagram.actions.poseNeedsPicture', 'Give the step a picture to pose')
  );
  const annotate = command(
    'annotate',
    t('panels:diagram.actions.annotate', 'Annotate'),
    deps.annotate,
    state.locked || !state.hasPicture,
    state.locked
      ? lockedEditHint
      : t('panels:diagram.detail.annotateNeedsPicture', 'Give the step a picture to annotate')
  );
  const noPictureHint = t('panels:diagram.actions.noPictureHint', 'This step has no picture yet');
  const exportPicture = command(
    'export-picture',
    t('panels:diagram.actions.exportPicture', 'Export Picture…'),
    deps.exportPicture,
    !state.hasPicture,
    noPictureHint
  );
  const removePicture = command(
    'remove-picture',
    t('panels:diagram.actions.removePicture', 'Remove Picture'),
    deps.removePicture,
    state.locked || !state.hasSource || state.capturing,
    state.locked ? lockedEditHint : state.capturing ? capturingHint : noPictureHint
  );

  // What the card's chip says is behind — Out of date, Lighting or Style
  // changed, Area changed — leads the menu while Refresh or Update can bring it
  // up to date, and waits in Picture otherwise. Not a link that cannot be
  // checked yet, nor a flat fold missing its faces, which no chip names.
  const behind = state.link === 'stale' || (state.link === 'current' && state.lightingChanged);
  const refreshFirst = refresh !== null && !refresh.disabled && behind;
  const updateFirst = update !== null && !update.disabled && !update.waiting;
  // A step with a picture leads with what is done to it; an empty one with the
  // ways to give it one, or to make it a turn — what its Step pane offers.
  const first = state.hasSource
    ? present(editPattern, adjustPose, annotate)
    : [...present(upload, drawPattern, link, fromReferences, fromFold, importSteps), ...makeTurn];
  const picture: DiagramStepGroup['items'] = [
    ...(state.hasSource ? [upload, link] : present(adjustPose, annotate)),
    ...present(
      replaceFromReferences,
      makeMarksEditable,
      addFoldLines,
      removeFoldLines,
      refreshFirst ? null : refresh,
      updateFirst ? null : update,
      updateAll,
      openInEdit,
      openInFold,
      openInReferences
    ),
    { kind: 'separator', id: 'picture-file' },
    exportPicture,
    removePicture,
  ];

  return [
    ...first,
    duplicate,
    ...showAs,
    ...present(refreshFirst ? refresh : null, updateFirst ? update : null),
    { kind: 'separator', id: 'after-first' },
    ...group('insert', t('panels:diagram.actions.groups.insert', 'Insert'), insert),
    ...duplicateAs,
    ...group('move', t('panels:diagram.actions.groups.move', 'Move'), move),
    ...group(
      'picture',
      t('panels:diagram.actions.groups.picture', 'Picture'),
      picture,
      state.hasSource ? undefined : noPictureHint
    ),
    ...group('page', t('panels:diagram.actions.groups.page', 'On the Page'), page),
    { kind: 'separator', id: 'after-groups' },
    command(
      'delete',
      t('panels:diagram.actions.delete', 'Delete Step'),
      deps.remove,
      false,
      undefined,
      true
    ),
  ];
}

/** Add Fold Lines, named the same for one step and for several. */
export const addFoldLinesLabel = (t: TFunction): string =>
  t('panels:diagram.foldLines.add', 'Add Fold Lines');

/** Remove Fold Lines, likewise. */
export const removeFoldLinesLabel = (t: TFunction): string =>
  t('panels:diagram.foldLines.remove', 'Remove Fold Lines');

/** Make Marks Editable's gate (17e): the marks it would lift, the step's total with them, and whether that fits. */
export interface CardMarksGate {
  lifted: number;
  total: number;
  fits: boolean;
}

/**
 * Why Make Marks Editable cannot lift a step's card's marks (17e): with them,
 * the step would hold `total` marks — the author's among them, when it has
 * any, which deleting would make room for — and a step holds no more than
 * `MAX_STEP_ANNOTATIONS`.
 */
export function tooManyMarksHint({ lifted, total }: CardMarksGate, t: TFunction): string {
  const max = MAX_STEP_ANNOTATIONS;
  return total > lifted
    ? t(
        'panels:diagram.actions.tooManyMarksWithYoursHint',
        '{{count}} marks with yours: a step holds {{max}}',
        {
          count: total,
          max,
          defaultValue_one: '{{count}} mark with yours: a step holds {{max}}',
        }
      )
    : t('panels:diagram.actions.tooManyMarksHint', '{{count}} marks: a step holds {{max}}', {
        count: total,
        max,
        defaultValue_one: '{{count}} mark: a step holds {{max}}',
      });
}

/**
 * A picture that shows its pattern as it is but still gains from a capture:
 * a 3D picture's light is not the diagram's, a flat fold has no faces on the
 * paper or an x-rayed one none of their creases, or a folded link cannot tell
 * whether its aux lines changed.
 */
function stillBehind(state: DiagramStepActionState): boolean {
  return (
    state.lightingChanged ||
    state.facesMissing ||
    state.creasesMissing === true ||
    state.drawnLinesUntracked
  );
}

/**
 * Whether Refresh can do anything: the pattern changed, a current picture is
 * {@link stillBehind}, or a pattern is open and the link cannot be checked
 * yet (its segmentation is still coming), where a capture finds out. Not for
 * a current link with nothing to gain, or one whose pattern is gone.
 */
function refreshable(link: DiagramLinkStatus, behind: boolean, patternOpen: boolean): boolean {
  return link === 'stale' || (link === 'current' && behind) || (link === 'unknown' && patternOpen);
}

function refreshHint(
  link: DiagramLinkStatus,
  behind: boolean,
  patternOpen: boolean,
  t: TFunction
): string | undefined {
  switch (link) {
    case 'current':
      return behind
        ? undefined
        : t('panels:diagram.actions.currentHint', 'Already shows its pattern as it is');
    case 'missing':
      return t('panels:diagram.actions.missingHint', 'Its pattern is gone: relink it to another');
    case 'unknown':
      return patternOpen
        ? undefined
        : t(
            'panels:diagram.actions.noPatternRefreshHint',
            'Open its crease pattern in Edit to refresh it'
          );
    case 'stale':
      return undefined;
  }
}

/** A way of showing a linked pattern, by name, as every surface says it (D19). */
export function showAsName(way: DiagramShowAs, t: TFunction): string {
  switch (way) {
    case 'crease-pattern':
      return t('panels:diagram.pose.showCreasePattern', 'Crease Pattern');
    case 'folded':
      return t('panels:diagram.pose.showFolded', 'Folded');
    case 'simulated':
      return t('panels:diagram.pose.showSimulated', 'Simulated');
  }
}

/** The choice with this id, for a surface that places it on its own. */
export function diagramStepChoice(
  actions: readonly DiagramStepAction[],
  id: DiagramStepChoice['id']
): DiagramStepChoice | null {
  const action = actions.find((candidate) => candidate.kind === 'choice' && candidate.id === id);
  return action?.kind === 'choice' ? action : null;
}

/**
 * The command with this id, for a surface that places verbs one by one:
 * wherever the menu keeps it, at the top or in a group.
 */
export function diagramStepCommand(
  actions: readonly DiagramStepAction[],
  id: DiagramStepActionId
): DiagramStepCommand | null {
  for (const action of actions) {
    if (action.kind === 'command' && action.id === id) return action;
    if (action.kind === 'group') {
      const found = diagramStepCommand(action.items, id);
      if (found) return found;
    }
  }
  return null;
}
