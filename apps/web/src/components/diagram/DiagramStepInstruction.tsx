import { useTranslation } from 'react-i18next';
import type { DiagramInstructionEditedVia } from '../../analytics';
import type { DiagramStep } from '../../diagram/document/diagramDocument';
import { useStepInstruction } from '../../diagram/useStepInstruction';
import { CollapsibleSection } from '../ui/CollapsibleSection';
import { TextAreaRow } from '../ui/fieldRows';

/**
 * A step's instruction, in a section of its own: the Step pane's, and the
 * Pages view's Layers inspector's (Zach, 2026-10-19) — one field, so the two
 * never drift, and the card's in the Steps view beside them
 * (`useStepInstruction`). A step of a newer build, or a diagram that cannot
 * change, shows it without taking edits.
 */
export function DiagramStepInstruction({
  step,
  via,
}: {
  step: DiagramStep;
  /** Which pane it is in, for the count of where instructions are written. */
  via: Exclude<DiagramInstructionEditedVia, 'card'>;
}) {
  const { t } = useTranslation();
  const field = useStepInstruction(step, via);
  return (
    <CollapsibleSection title={t('panels:diagram.stepPane.instruction', 'Instruction')}>
      <TextAreaRow
        // One field per step: a draft never carries over to the next one.
        key={step.id}
        {...field}
        labelHidden
        rows={4}
      />
    </CollapsibleSection>
  );
}
