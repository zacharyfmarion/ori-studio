import { useTranslation } from 'react-i18next';
import type { DiagramPageSetup } from '../../diagram/document/diagramDocument';
import {
  stepNumberChoice,
  stepNumberChoices,
  type DiagramStepNumberChoice,
} from '../../diagram/pages/stepNumberDisplay';
import { SelectRow } from '../ui/fieldRows';

/**
 * The Step numbers row: how each step's number prints, `choices` of the ways
 * there are. The Page pane shows one for the diagram's pages and the export
 * dialog one for its step files, so the two say each choice the same way.
 */
export function StepNumbersRow({
  value,
  choices,
  help,
  disabled,
  onChange,
}: {
  value: DiagramStepNumberChoice;
  choices: readonly DiagramStepNumberChoice[];
  help: string;
  disabled?: boolean;
  onChange: (choice: DiagramStepNumberChoice) => void;
}) {
  const { t } = useTranslation();
  const labels: Record<DiagramStepNumberChoice, string> = {
    box: t('panels:diagram.pagePane.stepNumbersBox', 'At corner'),
    ink: t('panels:diagram.pagePane.stepNumbersInk', 'By drawing'),
    caption: t('panels:diagram.pagePane.stepNumbersCaption', 'Before text'),
    hidden: t('panels:diagram.pagePane.stepNumbersHidden', 'Hidden'),
  };
  return (
    <SelectRow
      label={t('panels:diagram.pagePane.stepNumbers', 'Step numbers')}
      help={help}
      value={value}
      disabled={disabled}
      options={choices.map((id) => ({ id, label: labels[id] }))}
      onChange={(id) => onChange(id as DiagramStepNumberChoice)}
    />
  );
}

/**
 * The Page pane's Step numbers row, in its Layout section
 * (`implementation-plans/step-number-display.md`): how each step's number
 * prints, on either layout — apart, at its box's or cell's corner or, in the
 * flow, by its drawing (`step-number-placement.md`); in bold before its
 * text; or not at all. A grid's numbers apart are always at the corner, so it
 * offers no By drawing.
 */
export function DiagramStepNumbersRow({
  page,
  readOnly,
  setStepNumbers,
}: {
  page: DiagramPageSetup;
  readOnly: boolean;
  /** How the step numbers print: one undo step, a number moved by hand kept where it is. */
  setStepNumbers: (choice: DiagramStepNumberChoice) => Promise<void>;
}) {
  const { t } = useTranslation();
  return (
    <StepNumbersRow
      help={
        page.layout === 'flow'
          ? t(
              'panels:diagram.pagePane.stepNumbersFlowHelp',
              'How each step’s number prints: at the top left corner of its box, 4 mm from the top left of what the step draws, in bold before its text, or not at all. Switching keeps every page as it is; re-pack the pages to fit the numbers the new way.'
            )
          : t(
              'panels:diagram.pagePane.stepNumbersGridHelp',
              'How each step’s number prints: at the top left corner of its cell, in bold before its text, or not at all.'
            )
      }
      value={stepNumberChoice(page)}
      choices={stepNumberChoices(page.layout)}
      disabled={readOnly}
      onChange={(choice) => void setStepNumbers(choice)}
    />
  );
}
