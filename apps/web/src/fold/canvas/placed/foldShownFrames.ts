/**
 * How the model frame moved between two states the folded pane showed
 * (`implementation-plans/fold-3d-folds.md`, D5): the re-bases of the steps
 * between them on the step tree, a sequence tool's preview counted as a step
 * folded from the step on screen. What the camera follows at the switch.
 *
 * Pure: no React, no store.
 */
import type { FoldOp, FoldStepNode } from '../../document/foldSequenceDocument';
import type { FoldRigidMotion } from '../../engine/foldEngineSpatialWire';
import {
  foldFrameMotionBetween,
  type FoldFrameMotion,
  type FoldFrameSteps,
} from './foldPlacedViews';

/** A state the pane showed: the step on screen, and a preview shown in its place. */
export interface FoldShownAt {
  cursor: string | null;
  preview: { op: FoldOp; rebase: FoldRigidMotion | null } | null;
}

/** A key that is the same exactly when two shown states are the same state of the tree. */
export function foldShownKey(shown: FoldShownAt): string {
  return `${shown.cursor ?? ''}|${shown.preview ? JSON.stringify(shown.preview.op) : ''}`;
}

const LAST = '\u0000preview:last';
const NEXT = '\u0000preview:next';

/**
 * The motion from the frame of `last` to the frame of `next`: identity when no
 * re-base lies between them. `rebaseOf` is what the session holds of each
 * landed step (`FoldSessionNode.rebase`).
 */
export function foldShownFrameMotion(
  steps: readonly FoldStepNode[],
  rebaseOf: (id: string) => FoldRigidMotion | null | undefined,
  last: FoldShownAt,
  next: FoldShownAt
): FoldFrameMotion {
  const byId = new Map(steps.map((step) => [step.id, step]));
  const previewOf = (id: string) => (id === LAST ? last : id === NEXT ? next : null);
  const tree: FoldFrameSteps = {
    parentOf: (id) => {
      const shown = previewOf(id);
      if (shown) return shown.cursor;
      const step = byId.get(id);
      return step ? step.parent : undefined;
    },
    rebaseOf: (id) => {
      const shown = previewOf(id);
      return shown ? shown.preview?.rebase : rebaseOf(id);
    },
    returnTargetOf: (id) => {
      const op = previewOf(id)?.preview?.op ?? byId.get(id)?.op;
      return op?.kind === 'unfold-to' ? op.target : undefined;
    },
  };
  const at = (shown: FoldShownAt, id: string) => (shown.preview ? id : shown.cursor);
  return foldFrameMotionBetween(tree, at(last, LAST), at(next, NEXT));
}
