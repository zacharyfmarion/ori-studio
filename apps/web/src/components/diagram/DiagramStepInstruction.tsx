import { useId } from 'react';
import { useTranslation } from 'react-i18next';
import type { DiagramInstructionEditedVia } from '../../analytics';
import type { DiagramStep } from '../../diagram/document/diagramDocument';
import { useStepInstruction } from '../../diagram/useStepInstruction';
import { CollapsibleSection } from '../ui/CollapsibleSection';
import { StackedRow } from '../ui/fieldRows';
import { DiagramStepLinkButton, DiagramStepLinkField } from './DiagramStepLinkField';
import styles from './DiagramStepInstruction.module.css';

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
  // One field per step: a draft never carries over to the next one.
  return <InstructionSection key={step.id} step={step} via={via} />;
}

function InstructionSection({
  step,
  via,
}: {
  step: DiagramStep;
  via: DiagramInstructionEditedVia;
}) {
  const { t } = useTranslation();
  const fieldId = useId();
  const { link, look } = useStepInstruction(step, via);
  const { label, ...field } = look;
  return (
    <CollapsibleSection
      title={t('panels:diagram.stepPane.instruction', 'Instruction')}
      action={
        <span className={styles.action}>
          <DiagramStepLinkButton link={link} disabled={field.disabled} />
        </span>
      }
    >
      <StackedRow label={label} labelFor={fieldId} labelHidden disabled={field.disabled}>
        <DiagramStepLinkField {...field} id={fieldId} link={link} lines="many" rows={4} />
      </StackedRow>
    </CollapsibleSection>
  );
}
