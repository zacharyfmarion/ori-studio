import { useMemo } from 'react';
import { useSettingsStore } from '../../store/settingsStore';
import { useWorkspaceStore } from '../../store/workspaceStore';
import { stepById, stepNumber } from '../document/diagramDocument';
import { stepAfter } from '../document/neighbourSteps';
import { stepWithFoldLines } from './settleFoldLines';

/**
 * The step whose fold lines its author is asked about, as it would be with
 * them, and the step they are from; null while nothing is asked. A question an
 * edit raised stands until it is answered, or there is nothing left to ask: its
 * step gone, or whether to draw them said in Settings.
 */
export function useFoldLineQuestion() {
  const stepId = useWorkspaceStore((state) => state.diagramFoldLineQuestion);
  const diagram = useWorkspaceStore((state) => state.diagram);
  const unsaid = useSettingsStore((state) => state.diagramAutoFoldLines === null);
  return useMemo(() => {
    if (!unsaid || !diagram || stepId === null || diagram.foldLines?.on !== undefined) return null;
    const step = stepById(diagram, stepId);
    const drawn = step ? stepWithFoldLines(diagram, step) : null;
    const next = stepAfter(diagram, stepId);
    if (!drawn || !next) return null;
    return {
      step: drawn,
      number: stepNumber(diagram, stepId) ?? 0,
      next: stepNumber(diagram, next.id) ?? 0,
      assets: diagram.assets,
      style: diagram.style,
    };
  }, [unsaid, diagram, stepId]);
}

export type FoldLineQuestion = NonNullable<ReturnType<typeof useFoldLineQuestion>>;
