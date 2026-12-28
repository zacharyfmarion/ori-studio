import type { TFunction } from 'i18next';
import type { ShortcutActionId } from '../../keyboard/shortcuts';
import { formatStepRanges } from '../../lib/steps/stepRanges';
import type { DiagramStepsRun } from '../../store/workspaceStore/diagramCapture';
import {
  addFoldLinesLabel,
  removeFoldLinesLabel,
  type DiagramStepAction,
  type DiagramStepActionId,
  type DiagramStepCommand,
  type DiagramStepGroup,
} from './diagramActions';

/**
 * The verbs several selected steps and turns offer at once
 * (`implementation-plans/diagram-batch-step-actions.md`, D2): Refresh their
 * pictures, Duplicate, Move Earlier and Later, Position, Add and Remove Fold
 * Lines, Reset Layout and Delete. The Step pane's batch pane, the batch
 * context menu and the keys all read this list, so they agree.
 *
 * `foldedFigureActions.ts`'s shape, as the one-step catalog
 * (`diagramActions.ts`) has it: React-free and store-free, taking what the
 * selection is plus bound callbacks and returning plain data. The commands
 * are the one-step catalog's, so a menu draws them by `diagramStepMenuItems`
 * and a pane finds them by `diagramStepCommand`.
 *
 * A verb that cannot act on the selection is left out rather than greyed
 * (D2): Duplicate with a newer build's entry among them, or turns alone;
 * Move Earlier at the start and Later at the end; Refresh with nothing
 * behind; Add Fold Lines with every step's drawn already, and Remove with
 * none; Reset Layout with nothing placed by hand. On a diagram that opens
 * read-only, the verbs that would change it are offered greyed, saying why,
 * as one step's are.
 */

/** What the verbs are gated on: the selection, as it stands in the diagram. */
export interface DiagramBatchActionState {
  /** The selected steps' numbers, in order; turns have none. */
  numbers: readonly number[];
  /** How many turns are selected. */
  turns: number;
  /**
   * The numbers of the selected steps a newer build made: they move and go,
   * but are neither copied nor changed.
   */
  lockedNumbers: readonly number[];
  /** How many of the selected turns a newer build made, which are just as locked. */
  lockedTurns: number;
  /** How many steps the diagram has: Position's "of M". */
  stepCount: number;
  /** The whole diagram came from a newer build and nothing may change it. */
  readOnly: boolean;
  /** Duplicate copies something (`canDuplicateSteps`): no newer build's entry, and not turns alone. */
  canDuplicate: boolean;
  /** Move Earlier moves something (`canNudgeSteps`): the diagram's first entry is not selected. */
  canMoveEarlier: boolean;
  /** Move Later moves something: the diagram's last entry is not selected. */
  canMoveLater: boolean;
  /**
   * How many selected steps Refresh captures again: those linked to a
   * pattern or a Fold step that are behind it (`selectedRefreshKind`). Never a step
   * from References, whose picture is a snapshot (D6).
   */
  refreshable: number;
  /** How many selected steps are behind but folded part way in the simulator: only Pose captures them again (D19). */
  poseAgain: number;
  /**
   * The run over steps' pictures that is going, one at a time, and how far it
   * is: a refresh — this selection's, or the header's Refresh out-of-date
   * steps — or a view given to the selected steps (Copy view from); null for
   * none.
   */
  run: DiagramStepsRun | null;
  /** A selected step this build may change is placed by hand on the pages: Reset Layout has something to take back. */
  placed: boolean;
  /** A selected step is shown flat, in 3D or as a crease pattern: it can take another's view. */
  takesView: boolean;
  /**
   * What Add and Remove Fold Lines have to do on a selected step
   * (`foldLineVerbs`); and whether they are being worked out, which Add waits for.
   */
  foldLines: { add: boolean; remove: boolean; adding: boolean };
}

export interface DiagramBatchActionDeps {
  t: TFunction;
  /** Capture the selected steps that are behind again, as one undo step. */
  refresh: () => void;
  /** Stop the refresh run that is going. */
  stopRefreshing: () => void;
  duplicate: () => void;
  /** Move each run of the selection one place. */
  move: (direction: 'earlier' | 'later') => void;
  /** Move the selection, gathered, so its first step is this 1-based number. */
  moveTo: (number: number) => void;
  /** Have the app draw the selected steps' fold lines, or take them away. */
  switchFoldLines: (on: boolean) => void;
  /** Take back every selected step's hand placement. */
  resetLayout: () => void;
  remove: () => void;
}

/** The Order section's Position field: the first selected step's number, of how many. */
export interface DiagramBatchPosition {
  number: number;
  count: number;
  disabled: boolean;
  /** Why it is disabled. */
  hint?: string;
  moveTo: (number: number) => void;
}

export interface DiagramBatchActions {
  /** What is selected, in a few words: "Steps 6–8, 10 · 1 turn" (`formatStepRanges`). */
  title: string;
  /**
   * The verbs, in the batch menu's order: Refresh N Pictures (or Stop
   * Refreshing while a run goes), Duplicate, Move › Earlier / Later, Add and
   * Remove Fold Lines, Reset Layout, then Delete after a rule. The pane takes
   * each where it shows it.
   */
  actions: DiagramStepAction[];
  /** Position, for the Order section; null for turns alone, which have no number. */
  position: DiagramBatchPosition | null;
  /** Whether any of them can take another step's view: the Pose section has Copy view from. */
  takesView: boolean;
  /**
   * The selected steps and turns a newer build made, named — the steps by
   * number, the turns counted — and what that leaves them; null for none.
   */
  lockedNote: string | null;
}

/** The verbs that have a key of their own, shown beside them in a menu. */
const BATCH_SHORTCUTS: Partial<Record<DiagramStepActionId, ShortcutActionId>> = {
  'move-earlier': 'diagram.moveStepEarlier',
  'move-later': 'diagram.moveStepLater',
  delete: 'edit.delete',
};

/**
 * "4 Steps", "2 Steps and 1 Turn", "2 Turns": what a verb names it acts on,
 * counted. Each count is a plural of its own, so a language counts steps and
 * turns by its own rules.
 */
export function countedEntries(steps: number, turns: number, t: TFunction): string {
  const stepWords =
    steps > 0
      ? t('panels:diagram.batch.stepsCounted', {
          count: steps,
          defaultValue_one: '{{count}} Step',
          defaultValue_other: '{{count}} Steps',
        })
      : '';
  const turnWords =
    turns > 0
      ? t('panels:diagram.batch.turnsCounted', {
          count: turns,
          defaultValue_one: '{{count}} Turn',
          defaultValue_other: '{{count}} Turns',
        })
      : '';
  if (stepWords === '' || turnWords === '') return stepWords || turnWords;
  return t('panels:diagram.batch.stepsAndTurnsCounted', '{{steps}} and {{turns}}', {
    steps: stepWords,
    turns: turnWords,
  });
}

export function buildDiagramBatchActions(
  state: DiagramBatchActionState,
  deps: DiagramBatchActionDeps
): DiagramBatchActions {
  const { t } = deps;
  const readOnlyHint = t(
    'panels:diagram.actions.readOnlyHint',
    'This diagram was made with a newer Ori Studio and opens read-only'
  );
  /** A verb that changes the diagram: greyed on one that opens read-only, saying why. */
  const command = (
    id: DiagramStepActionId,
    label: string,
    run: () => void,
    extra: Partial<Pick<DiagramStepCommand, 'hint' | 'danger' | 'disabled' | 'waiting'>> = {}
  ): DiagramStepCommand => {
    const shortcutId = BATCH_SHORTCUTS[id];
    return {
      kind: 'command',
      id,
      label,
      disabled: state.readOnly || !!extra.disabled,
      ...(state.readOnly ? { hint: readOnlyHint } : extra.hint ? { hint: extra.hint } : {}),
      ...(extra.danger ? { danger: true } : {}),
      ...(extra.waiting ? { waiting: true } : {}),
      ...(shortcutId ? { shortcutId } : {}),
      run,
    };
  };
  const entries = countedEntries(state.numbers.length, state.turns, t);

  // While any refresh goes — this one or the header's — its Stop takes the row's place.
  // A view being given to steps, whose Stop is Copy view from's, is waited for.
  const refreshing = state.run?.kind === 'refresh' ? state.run : null;
  const refresh: DiagramStepCommand | null = refreshing
    ? {
        kind: 'command',
        id: 'stop-refreshing',
        label: t('panels:diagram.batch.stopRefreshing', 'Stop Refreshing ({{done}} of {{total}})', {
          done: refreshing.done,
          total: refreshing.total,
        }),
        disabled: false,
        run: deps.stopRefreshing,
      }
    : state.refreshable > 0
      ? command(
          'refresh-picture',
          t('panels:diagram.batch.refreshPictures', {
            count: state.refreshable,
            defaultValue_one: 'Refresh {{count}} Picture',
            defaultValue_other: 'Refresh {{count}} Pictures',
          }),
          deps.refresh,
          state.run !== null
            ? {
                disabled: true,
                hint: t(
                  'panels:diagram.batch.waitForView',
                  'Steps are being given a view. Wait for that to finish, or stop it.'
                ),
              }
            : // The steps it leaves for Pose, named as the header's Refresh names them.
              state.poseAgain > 0
              ? {
                  hint: t('panels:diagram.header.onlyPoseAgain', {
                    count: state.poseAgain,
                    defaultValue_one: '1 step folded part way in the simulator needs Pose Again.',
                    defaultValue_other:
                      '{{count}} steps folded part way in the simulator need Pose Again.',
                  }),
                }
              : {}
        )
      : null;

  const duplicate = state.canDuplicate
    ? command(
        'duplicate',
        t('panels:diagram.batch.duplicate', 'Duplicate {{entries}}', { entries }),
        deps.duplicate
      )
    : null;

  const moves = [
    state.canMoveEarlier
      ? command('move-earlier', t('panels:diagram.actions.move.earlier', 'Earlier'), () =>
          deps.move('earlier')
        )
      : null,
    state.canMoveLater
      ? command('move-later', t('panels:diagram.actions.move.later', 'Later'), () =>
          deps.move('later')
        )
      : null,
  ].filter((verb): verb is DiagramStepCommand => verb !== null);
  const move: DiagramStepGroup | null =
    moves.length === 0
      ? null
      : {
          kind: 'group',
          id: 'move',
          label: t('panels:diagram.actions.groups.move', 'Move'),
          disabled: state.readOnly,
          ...(state.readOnly ? { hint: readOnlyHint } : {}),
          items: moves,
        };

  const { foldLines } = state;
  const addFoldLines = foldLines.add
    ? command(
        'add-fold-lines',
        addFoldLinesLabel(t),
        () => deps.switchFoldLines(true),
        foldLines.adding
          ? {
              waiting: true,
              hint: t('panels:diagram.foldLines.adding', 'Finding the folds between these steps'),
            }
          : {}
      )
    : null;
  const removeFoldLines = foldLines.remove
    ? command('remove-fold-lines', removeFoldLinesLabel(t), () => deps.switchFoldLines(false))
    : null;

  const resetLayout = state.placed
    ? command(
        'reset-layout',
        t('panels:diagram.placement.resetLayout', 'Reset Layout'),
        deps.resetLayout
      )
    : null;

  const remove = command(
    'delete',
    t('panels:diagram.batch.delete', 'Delete {{entries}}', { entries }),
    deps.remove,
    { danger: true }
  );

  const first = state.numbers[0];
  const position: DiagramBatchPosition | null =
    first === undefined
      ? null
      : {
          number: first,
          count: state.stepCount,
          disabled: state.readOnly,
          ...(state.readOnly ? { hint: readOnlyHint } : {}),
          moveTo: deps.moveTo,
        };

  return {
    title: formatStepRanges(state.numbers, state.turns, t),
    actions: [
      ...(refresh ? [refresh] : []),
      ...(duplicate ? [duplicate] : []),
      ...(move ? [move] : []),
      ...(addFoldLines ? [addFoldLines] : []),
      ...(removeFoldLines ? [removeFoldLines] : []),
      ...(resetLayout ? [resetLayout] : []),
      { kind: 'separator', id: 'before-delete' },
      remove,
    ],
    position,
    takesView: state.takesView,
    lockedNote: lockedNoteOf(state.lockedNumbers, state.lockedTurns, t),
  };
}

/**
 * What the selected steps and turns a newer build made can still do, naming
 * them — why Duplicate is not offered. Steps by number, turns counted, as the
 * title names them. Each mix is a sentence of its own, so a language can make
 * the words agree with a turn's word as well as a step's.
 */
function lockedNoteOf(numbers: readonly number[], turns: number, t: TFunction): string | null {
  const steps = formatStepRanges(numbers, 0, t);
  if (turns === 0) {
    return numbers.length === 0
      ? null
      : t('panels:diagram.batch.lockedNote', {
          count: numbers.length,
          steps,
          defaultValue_one:
            '{{steps}} was made with a newer Ori Studio. It can be moved or deleted here, not copied or changed.',
          defaultValue_other:
            '{{steps}} were made with a newer Ori Studio. They can be moved or deleted here, not copied or changed.',
        });
  }
  if (numbers.length === 0) {
    return t('panels:diagram.batch.lockedTurnNote', {
      count: turns,
      defaultValue_one:
        '{{count}} turn was made with a newer Ori Studio. It can be moved or deleted here, not copied or changed.',
      defaultValue_other:
        '{{count}} turns were made with a newer Ori Studio. They can be moved or deleted here, not copied or changed.',
    });
  }
  return t('panels:diagram.batch.lockedStepsAndTurnsNote', {
    count: turns,
    steps,
    defaultValue_one:
      '{{steps}} and {{count}} turn were made with a newer Ori Studio. They can be moved or deleted here, not copied or changed.',
    defaultValue_other:
      '{{steps}} and {{count}} turns were made with a newer Ori Studio. They can be moved or deleted here, not copied or changed.',
  });
}
