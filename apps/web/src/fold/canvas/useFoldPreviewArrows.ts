import { useContext, useMemo } from 'react';
import { reportError } from '../../monitoring';
import type { FoldStepNode } from '../document/foldSequenceDocument';
import type { FoldSessionSnapshot } from '../session/foldSessionState';
import { useFoldSessionState } from '../session/useFoldSession';
import {
  FoldPreviewArrowsContext,
  type FoldPreviewArrows,
  type FoldPreviewStep,
} from './foldPreviewArrows';

const NO_STEPS: readonly FoldStepNode[] = [];
const selectSteps = (snapshot: FoldSessionSnapshot) => snapshot.sequence?.steps ?? NO_STEPS;

/**
 * The arrows of the step the folded pane previews (`foldPreviewArrows.ts`),
 * laid once for each: null for no step, for one that has none, and where
 * nothing lays them. A step whose arrows fail to be laid is drawn without: a
 * fold can be made with no arrow, and not with the canvas gone.
 */
export function useFoldPreviewArrows(step: FoldPreviewStep | null): FoldPreviewArrows | null {
  const lay = useContext(FoldPreviewArrowsContext);
  const steps = useFoldSessionState(selectSteps);
  return useMemo(() => {
    if (!lay || !step) return null;
    try {
      return lay(step, steps);
    } catch (error) {
      reportError(error, { surface: 'fold:preview-arrows' });
      return null;
    }
  }, [lay, step, steps]);
}
