import type { StoreApi } from 'zustand';
import type { OristudioCpFoldedFigureEntry } from '../../engine/oristudioCpTypes';
import { isFolded3dFigure } from '../../cp-workspace/folded/foldedFigureCapabilities';
import type { OristudioCpHeldFacePick, WorkspaceState } from './types';

/**
 * Whether Edit's Hold still pick `pick` still holds in `state`: its figure is
 * the one selected, is flat and ready, and is the fold it was armed on (the
 * same kernel handle; a Refold or an undo puts another there). A pick that
 * no longer holds is turned off, never re-aimed.
 */
export function heldFacePickHolds(
  state: Pick<WorkspaceState, 'oristudioCpActiveFoldedFigureId'> & {
    oristudioCpFoldedFigures: readonly OristudioCpFoldedFigureEntry[];
  },
  pick: OristudioCpHeldFacePick
): boolean {
  if (state.oristudioCpActiveFoldedFigureId !== pick.figureId) return false;
  const figure = state.oristudioCpFoldedFigures.find((candidate) => candidate.id === pick.figureId);
  return (
    figure !== undefined &&
    !isFolded3dFigure(figure) &&
    figure.status === 'ready' &&
    figure.snapshot !== null &&
    figure.handle === pick.handle
  );
}

/**
 * Turn Edit's Hold still pick off when it stops holding
 * (`implementation-plans/hold-still-face.md`, D3): its figure deselected,
 * deleted or folded again (a Refold, a step through its solutions, an undo
 * that puts another fold there), or a tool armed in its place, whose clicks
 * the pick would otherwise take. Esc has no part in it (Zach: "i don't think
 * esc should be involved"); an Escape that deselects the figure ends it as any
 * deselection does.
 *
 * Subscribed here, where the store's other cross-cutting reactions live,
 * rather than in each action that could end it: what ends it is a state, not
 * an action, and an undo restores states no action names.
 */
export function installHeldFacePickLifetime(store: StoreApi<WorkspaceState>): () => void {
  return store.subscribe((state, previous) => {
    const pick = state.oristudioCpHeldFacePick;
    if (pick === null) return;
    const toolArmed =
      previous.oristudioCpHeldFacePick !== null &&
      state.oristudioCpActiveToolId !== previous.oristudioCpActiveToolId;
    if (toolArmed || !heldFacePickHolds(state, pick)) state.disarmOristudioCpHeldFacePick();
  });
}
