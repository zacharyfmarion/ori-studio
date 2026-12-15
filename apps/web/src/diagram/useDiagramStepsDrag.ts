import { useMemo } from 'react';
import { trackDiagramStepsReordered } from '../analytics';
import type { StepsGridDragOptions } from '../components/ui/steps/useStepsGridDrag';
import { standTogether } from '../lib/steps/gatherOrder';
import { useIsPhoneSurface } from '../platform/mobileSurface';
import { useWorkspaceStore } from '../store/workspaceStore';
import { registerDiagramGestureCancel } from './useDiagramShortcuts';

/**
 * Cards dragged in the Diagram's Steps grid, dropped just before entry
 * `beforeId` (null: the end): the entries `ids` move there as one block, in
 * one undo, and stay selected (`moveDiagramSteps`). Counted as "diagram steps
 * reordered" by drag, with whether a split selection was gathered. Whether
 * anything moved.
 */
export function dropDiagramSteps(ids: readonly string[], beforeId: string | null): boolean {
  const state = useWorkspaceStore.getState();
  const gathered = !standTogether(state.diagram?.steps.map((entry) => entry.id) ?? [], ids);
  if (!state.moveDiagramSteps(ids, beforeId)) return false;
  trackDiagramStepsReordered('drag', ids.length, gathered);
  return true;
}

/** A drag from a card that was not selected: that card alone, selected as the drag starts. */
const pickDiagramStep = (id: string) => useWorkspaceStore.getState().selectDiagramStep(id);

/**
 * The Steps grid's drag of its cards, for a diagram that can change
 * (`implementation-plans/diagram-batch-step-actions.md`, D9): a mouse drags
 * any card, and a finger (or a pen) on a tablet a card already selected — its
 * long press on any other still opens the card's menu, and so does its long
 * press on a selected card let go where it held (`onMenu`). A phone has no
 * drag: its long press is the menu's, and a finger on its narrow grid is a
 * scroll. Escape gives the drag up, through the Diagram's Escape
 * (`registerDiagramGestureCancel`).
 */
export function useDiagramStepsDrag(
  readOnly: boolean,
  onMenu?: StepsGridDragOptions['onMenu']
): StepsGridDragOptions | undefined {
  const phone = useIsPhoneSurface();
  return useMemo(
    () =>
      readOnly || phone
        ? undefined
        : {
            onDrop: dropDiagramSteps,
            onPick: pickDiagramStep,
            onMenu,
            touch: true,
            registerCancel: registerDiagramGestureCancel,
          },
    [readOnly, phone, onMenu]
  );
}
