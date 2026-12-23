import { useCallback, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { trackDiagramInstructionEdited, type DiagramInstructionEditedVia } from '../analytics';
import { useWorkspaceStore } from '../store/workspaceStore';
import { isLockedStep, type DiagramStep } from './document/diagramDocument';

/**
 * Longest instruction a field takes. A guard against a paste of something
 * that was never an instruction, not a format rule: a page shows five lines of
 * one, and a longer one is cut there with a notice (Phase 5).
 */
const INSTRUCTION_MAX_LENGTH = 1000;

/**
 * A step's instruction as a field edits it, wherever the field is — the Step
 * pane, the Layers pane, the step's own card — so they never drift: what it is
 * called, how long it may be, whether it can change, and its commit. A sitting
 * at a field is one undo step, and counted once, if it changed anything.
 */
export function useStepInstruction(step: DiagramStep, via: DiagramInstructionEditedVia) {
  const { t } = useTranslation();
  const readOnly = useWorkspaceStore((state) => state.diagramReadOnly);
  const loadId = useWorkspaceStore((state) => state.diagramLoadId);
  const setStepText = useWorkspaceStore((state) => state.setDiagramStepText);
  const counted = useRef<number | null>(null);
  const stepId = step.id;
  const onCommit = useCallback(
    (text: string, session: number) => {
      if (!setStepText(stepId, text, { loadId, session })) return;
      if (counted.current === session) return;
      counted.current = session;
      trackDiagramInstructionEdited(via);
    },
    [setStepText, stepId, loadId, via]
  );
  return {
    label: t('panels:diagram.stepPane.instructionLabel', 'Instruction'),
    placeholder: t('panels:diagram.stepPane.instructionPlaceholder', 'Describe this step…'),
    value: step.text,
    maxLength: INSTRUCTION_MAX_LENGTH,
    disabled: readOnly || isLockedStep(step),
    onCommit,
  };
}
