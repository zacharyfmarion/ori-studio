import { useTranslation } from 'react-i18next';
import { useAllFoldLines } from '../../diagram/foldLines/useAllFoldLines';
import { ToggleRow } from '../ui/fieldRows';

/**
 * Whether the app draws fold lines in this diagram: every step's, and those of
 * the steps to come (`implementation-plans/diagram-fold-lines-between-steps.md`,
 * "Three switches"). One step's own switch is `DiagramFoldLinesRow`.
 */
export function DiagramAllFoldLinesRow() {
  const { t } = useTranslation();
  const foldLines = useAllFoldLines();
  return (
    <ToggleRow
      label={t('panels:diagram.foldLines.automatic', 'Automatic Fold Lines')}
      help={t(
        'panels:diagram.foldLines.allHelp',
        'Draws the folds that make each step on the step before it, as mountain and valley lines. A step you turned off yourself stays off.'
      )}
      note={foldLines.note}
      noteKind="status"
      checked={foldLines.checked}
      disabled={foldLines.readOnly}
      divider={false}
      onChange={foldLines.set}
    />
  );
}
