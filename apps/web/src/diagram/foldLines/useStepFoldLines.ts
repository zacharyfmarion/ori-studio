import { useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { useWorkspaceStore } from '../../store/workspaceStore';
import type { DiagramStep } from '../document/diagramDocument';
import { switchStepFoldLines } from './foldLineActions';
import { foldLineSwitch, takesFoldLines } from './foldLineSwitches';
import { foldLineNote, type FoldLineNote } from './foldLineWords';

/** Nothing to say of lines switched off, on the line it would take. */
const UNSAID: FoldLineNote = { text: '', kind: 'status' };

/** The Step pane's switch for a step's fold lines, bound to the store; null for a step that can have none. */
export function useStepFoldLines(step: DiagramStep) {
  const { t } = useTranslation();
  const diagram = useWorkspaceStore((state) => state.diagram);
  const readOnly = useWorkspaceStore((state) => state.diagramReadOnly);
  return useMemo(() => {
    if (!diagram || !takesFoldLines(step)) return null;
    const on = foldLineSwitch(diagram, step.id)?.on === true;
    return {
      on,
      note: on ? foldLineNote(diagram, step, t) : UNSAID,
      readOnly,
      set: (next: boolean) => switchStepFoldLines(step.id, next, 'pane'),
    };
  }, [diagram, step, readOnly, t]);
}
