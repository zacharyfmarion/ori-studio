import { useMemo } from 'react';
import type { FoldEngineStateHandle } from '../engine/foldEnginePort';
import {
  isPlacedFoldScene,
  type FoldActionGeometry,
  type FoldScene,
} from '../engine/foldEngineWire';
import { FOLD_SCENE_QUERY, FOLD_STEP_ACTION_QUERY } from '../session/foldStateQueries';
import { useFoldStateQuery, type FoldSessionSurface } from '../session/useFoldSession';
import type { FoldPreviewStep } from './foldPreviewArrows';
import type { FoldToolStep } from './useFoldToolPreview';

/**
 * What the arrows of the step a tool is previewing are drawn from
 * (`foldPreviewArrows.ts`): the step as it landed, or one that did not as it
 * was asked. Null until that is known, so its arrows are drawn once and never
 * changed as the rest of the answer comes in.
 */
export function useFoldArrowStep(
  session: Pick<FoldSessionSurface, 'cursorId' | 'peek' | 'query'>,
  /** Null for none, and for one with no picture (`foldPreviewWants`). */
  step: FoldToolStep | null,
  {
    parent,
    landed,
    asked,
  }: {
    /** The state on screen; null for a 3D one, whose picture has an arrow of its own (`useFoldPlacedArrow`). */
    parent: FoldScene | null;
    /** The state the step landed. */
    landed: FoldEngineStateHandle | null;
    /** The step's picture as asked before it is made; null while the step may still land. */
    asked: FoldActionGeometry | null;
  }
): FoldPreviewStep | null {
  const state = step && landed;
  const scene = useFoldStateQuery(state, FOLD_SCENE_QUERY, session);
  const made = useFoldStateQuery(state, FOLD_STEP_ACTION_QUERY, session);
  const child = scene && !isPlacedFoldScene(scene) ? scene : null;
  const action = landed ? scene && made : asked;
  const { cursorId: follows } = session;
  return useMemo(
    () => (parent && step && action ? { parent, child, op: step.op, action, follows } : null),
    // The step is read through its key: an equal step has the same arrows.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [parent, child, step?.key, action, follows]
  );
}
