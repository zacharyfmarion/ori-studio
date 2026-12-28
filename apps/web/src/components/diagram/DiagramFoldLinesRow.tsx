import { useTranslation } from 'react-i18next';
import type { DiagramStep } from '../../diagram/document/diagramDocument';
import { useStepFoldLines } from '../../diagram/foldLines/useStepFoldLines';
import { ToggleRow } from '../ui/fieldRows';

/**
 * Whether the app draws a step's fold lines, from what the next step folds
 * (`implementation-plans/diagram-fold-lines-between-steps.md`), and what came
 * of it: how many there are, or why there are none. Nothing for a step that
 * can have none.
 */
export function DiagramFoldLinesRow({ step }: { step: DiagramStep }) {
  const { t } = useTranslation();
  const foldLines = useStepFoldLines(step);
  if (!foldLines) return null;
  return (
    <ToggleRow
      label={t('panels:diagram.foldLines.automatic', 'Automatic Fold Lines')}
      note={foldLines.note.text}
      noteKind={foldLines.note.kind}
      checked={foldLines.on}
      disabled={foldLines.readOnly}
      divider={false}
      onChange={foldLines.set}
    />
  );
}
