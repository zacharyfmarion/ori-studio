import { useCallback, useMemo, useState } from 'react';
import type { TFunction } from 'i18next';
import { useTranslation } from 'react-i18next';
import {
  trackDiagramStepsActedOn,
  trackDiagramStepsReordered,
  type DiagramStepsActionVia,
} from '../analytics';
import i18n from '../i18n';
import { useWorkspaceStore } from '../store/workspaceStore';
import { diagramStepCommand, type DiagramStepActionId } from './actions/diagramActions';
import {
  buildDiagramBatchActions,
  type DiagramBatchActions,
  type DiagramBatchActionState,
} from './actions/diagramBatchActions';
import { refreshDiagramSteps } from './capture/captureQueue';
import type { DiagramLinkStatus } from './capture/linkStatus';
import { selectedRefreshKind } from './capture/stepPaperFaces';
import { stopStepsRun } from './capture/stepsRun';
import { isStepViewMode, stepViewModeOf } from './capture/stepViewCarry';
import { linkStatusNow, useDiagramLinkStatuses } from './capture/useLinkStatus';
import {
  isLockedStep,
  isLockedTurn,
  isStep,
  isTurn,
  type DiagramDocument,
  type DiagramStep,
} from './document/diagramDocument';
import { canDuplicateSteps, canNudgeSteps } from './document/stepOrder';
import { isPlacedStep } from './document/stepPlace';
import { switchStepsFoldLines } from './foldLines/foldLineActions';
import { foldLineVerbs } from './foldLines/foldLineStatus';

/**
 * The batch verbs (`actions/diagramBatchActions.ts`) bound to the store, for
 * the Step pane's batch pane, the batch context menu and the keys: one list,
 * so the three agree on what is offered and what it does.
 *
 * Each verb acts on the entries selected when the list was built — what its
 * label counts — and says it was used where it was pressed ("diagram steps
 * acted on", "diagram steps reordered"), once it changed something.
 */

/** What the batch verbs are gated on, from the diagram as it is and each selected step's link. */
function batchGate(
  diagram: DiagramDocument,
  ids: readonly string[],
  readOnly: boolean,
  run: DiagramBatchActionState['run'],
  statusOf: (step: DiagramStep) => DiagramLinkStatus | null | undefined,
  adding = false
): DiagramBatchActionState {
  const selected = new Set(ids);
  const numbers: number[] = [];
  const lockedNumbers: number[] = [];
  let turns = 0;
  let lockedTurns = 0;
  let refreshable = 0;
  let poseAgain = 0;
  let placed = false;
  let takesView = false;
  const foldLines = { add: false, remove: false, adding };
  let number = 0;
  for (const entry of diagram.steps) {
    if (isTurn(entry)) {
      if (!selected.has(entry.id)) continue;
      turns += 1;
      // A newer build's turn keeps Duplicate away as a newer build's step does (`canDuplicateSteps`).
      if (isLockedTurn(entry)) lockedTurns += 1;
      continue;
    }
    number += 1;
    if (!selected.has(entry.id)) continue;
    numbers.push(number);
    // A newer build's step is neither refreshed nor reset (`resetStepPlaces`).
    if (isLockedStep(entry)) {
      lockedNumbers.push(number);
      continue;
    }
    if (isPlacedStep(entry)) placed = true;
    if (isStepViewMode(stepViewModeOf(entry))) takesView = true;
    const { add, remove } = foldLineVerbs(diagram, entry);
    foldLines.add ||= add;
    foldLines.remove ||= remove;
    const kind = selectedRefreshKind(entry, statusOf(entry) ?? undefined, diagram.style);
    if (kind === 'refresh') refreshable += 1;
    else if (kind === 'pose') poseAgain += 1;
  }
  return {
    numbers,
    turns,
    lockedNumbers,
    lockedTurns,
    stepCount: number,
    readOnly,
    canDuplicate: canDuplicateSteps(diagram, selected),
    canMoveEarlier: canNudgeSteps(diagram, selected, -1),
    canMoveLater: canNudgeSteps(diagram, selected, 1),
    refreshable,
    poseAgain,
    run,
    placed,
    takesView,
    foldLines,
  };
}

/** Whether the entries `ids` names lie in more than one run of the diagram's order: a move to a number gathers them. */
function isSplit(diagram: DiagramDocument, ids: readonly string[]): boolean {
  const selected = new Set(ids);
  let runs = 0;
  let inRun = false;
  for (const entry of diagram.steps) {
    const has = selected.has(entry.id);
    if (has && !inRun) runs += 1;
    inRun = has;
  }
  return runs > 1;
}

/** The batch verbs on `ids`, bound to the store, counted as pressed `via`. */
function bindBatchActions(
  ids: readonly string[],
  gate: DiagramBatchActionState,
  t: TFunction,
  via: DiagramStepsActionVia,
  /** Told of Add Fold Lines while it runs, for a surface that shows it waiting. */
  onAdding?: (running: Promise<unknown>) => void
): DiagramBatchActions {
  const store = useWorkspaceStore.getState;
  const count = ids.length;
  return buildDiagramBatchActions(gate, {
    t,
    refresh: () => {
      void refreshDiagramSteps(ids).then((refreshed) => {
        if (refreshed > 0) trackDiagramStepsActedOn('refresh', refreshed, via);
      });
    },
    stopRefreshing: stopStepsRun,
    duplicate: () => {
      if (store().duplicateDiagramSteps(ids)) trackDiagramStepsActedOn('duplicate', count, via);
    },
    move: (direction) => {
      if (store().nudgeDiagramSteps(ids, direction === 'earlier' ? -1 : 1))
        trackDiagramStepsReordered(via === 'keys' ? 'keys' : 'menu', count, false);
    },
    moveTo: (number) => {
      const diagram = store().diagram;
      const gathered = diagram !== null && isSplit(diagram, ids);
      if (store().moveDiagramStepsToNumber(ids, number))
        trackDiagramStepsReordered('position', count, gathered);
    },
    switchFoldLines: (on) => {
      const switching = switchStepsFoldLines(ids, on).then((switched) => {
        if (switched)
          trackDiagramStepsActedOn(on ? 'add_fold_lines' : 'remove_fold_lines', count, via);
      });
      if (on) onAdding?.(switching);
    },
    resetLayout: () => {
      if (store().resetDiagramStepPlaces(ids)) trackDiagramStepsActedOn('reset_layout', count, via);
    },
    remove: () => {
      void store()
        .confirmDeleteDiagramSteps(ids)
        .then((deleted) => {
          if (deleted) trackDiagramStepsActedOn('delete', count, via);
        });
    },
  });
}

/**
 * The batch verbs for the selection as it is in the store right now, or null
 * with fewer than two entries selected: for a surface that builds its list at
 * the moment it needs it — the batch menu opening, a key.
 */
export function diagramBatchActions(
  t: TFunction,
  via: DiagramStepsActionVia
): DiagramBatchActions | null {
  const state = useWorkspaceStore.getState();
  const { diagram, diagramSelectedStepIds: ids } = state;
  if (!diagram || ids.length < 2) return null;
  const gate = batchGate(diagram, ids, state.diagramReadOnly, state.diagramStepsRun, linkStatusNow);
  return bindBatchActions(ids, gate, t, via);
}

/**
 * One batch verb on the selection, by the keys: run as the menu would run it,
 * when the menu would offer it. Whether it ran.
 */
export function runDiagramBatchCommand(id: DiagramStepActionId): boolean {
  const batch = diagramBatchActions(i18n.t, 'keys');
  const command = batch ? diagramStepCommand(batch.actions, id) : null;
  if (!command || command.disabled) return false;
  command.run();
  return true;
}

const NO_STEPS: readonly DiagramStep[] = [];

/**
 * {@link diagramBatchActions} for the Step pane, which shows them all the
 * time: rebuilt whenever the selection, the diagram, a selected step's link
 * or the run going changes.
 *
 * The selected steps' links are checked in the background, as the grid checks
 * every card's (`useDiagramLinkStatuses`): ⌘A can select hundreds, and
 * checking them all in a render blocks the pane. Refresh's count lands a
 * moment later; its section is the pane's last, so landing moves nothing.
 */
export function useDiagramBatchActions(): DiagramBatchActions | null {
  const { t } = useTranslation();
  const diagram = useWorkspaceStore((state) => state.diagram);
  const ids = useWorkspaceStore((state) => state.diagramSelectedStepIds);
  const readOnly = useWorkspaceStore((state) => state.diagramReadOnly);
  const run = useWorkspaceStore((state) => state.diagramStepsRun);
  const several = ids.length > 1;
  const steps = useMemo(() => {
    if (!diagram || !several) return NO_STEPS;
    const selected = new Set(ids);
    return diagram.steps.filter(
      (entry): entry is DiagramStep => isStep(entry) && selected.has(entry.id)
    );
  }, [diagram, ids, several]);
  const statuses = useDiagramLinkStatuses(steps, true);
  // The selection whose fold lines are being worked out: hundreds of steps take a moment.
  const [addingTo, setAddingTo] = useState<readonly string[] | null>(null);
  const onAdding = useCallback(
    (running: Promise<unknown>) => {
      setAddingTo(ids);
      void running.finally(() => setAddingTo((current) => (current === ids ? null : current)));
    },
    [ids]
  );
  const adding = addingTo === ids;
  return useMemo(
    () =>
      !diagram || !several
        ? null
        : bindBatchActions(
            ids,
            batchGate(diagram, ids, readOnly, run, (step) => statuses.get(step.id), adding),
            t,
            'pane',
            onAdding
          ),
    [diagram, ids, several, readOnly, run, statuses, adding, onAdding, t]
  );
}
