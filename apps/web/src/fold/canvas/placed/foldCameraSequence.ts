/**
 * The sequence the folded pane keeps its camera for (`foldOrbitStore`,
 * `foldPaneSwitch`; `implementation-plans/fold-3d-folds.md`, D9: the user's
 * orbit is kept, and the camera never re-aims by itself).
 *
 * The shown sequence's id, held for the whole load. A blank sheet has no
 * sequence until its first step is committed, which brings one into being
 * with an id of its own (`createFoldSequence`): the same paper on screen, so
 * the camera's sequence does not change with it — a fold posed in 3D and
 * orbited on a fresh sheet keeps its orbit when it is committed — nor when an
 * undo takes the sheet back to blank. A file opened, or a new project, is a
 * new load (`foldLoadId`), and its camera starts afresh.
 */
import { useState } from 'react';
import { useRenderLoopGuard } from '../../../hooks/useRenderLoopGuard';
import { shownFoldSequence } from '../../../store/workspaceStore/foldState';
import { useWorkspaceStore } from '../../../store/workspaceStore/store';

export interface FoldCameraSequence {
  loadId: number;
  /** What the camera's orbit is kept under. */
  key: string;
}

/** The camera's sequence for `loadId`, the sequence shown now `sequenceId` (null for a blank sheet): the last one while the load is the same. */
export function foldCameraSequence(
  last: FoldCameraSequence | null,
  loadId: number,
  sequenceId: string | null
): FoldCameraSequence {
  if (last && last.loadId === loadId) return last;
  return { loadId, key: sequenceId ?? `blank:${loadId}` };
}

/** The camera's sequence (`foldCameraSequence`) for the Fold workspace's load. */
export function useFoldCameraSequence(): string {
  const loadId = useWorkspaceStore((state) => state.foldLoadId);
  const sequenceId = useWorkspaceStore((state) => shownFoldSequence(state)?.document.id ?? null);
  const guard = useRenderLoopGuard('useFoldCameraSequence');
  const [held, setHeld] = useState<FoldCameraSequence | null>(null);
  const next = foldCameraSequence(held, loadId, sequenceId);
  if (next !== held) setHeld(guard(next));
  return next.key;
}
