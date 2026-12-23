import { useTranslation } from 'react-i18next';
import type { PrivateCpEditor } from '../../cp-editor/privateCpEditor';
import { CanvasHistoryPills } from '../CanvasHistoryPills';
import { CanvasPillLane } from '../CanvasPillLane';
import { usePrivateCpEditor } from './usePrivateCpEditor';

/** The pills over the window's pattern, on touch: Edit's, for the pattern of `editor`. */
export function CpEditorPills({
  editor,
  editable,
}: {
  editor: PrivateCpEditor;
  /** There is a pattern to work on. Until then the pills are there and do nothing. */
  editable: boolean;
}) {
  const { t } = useTranslation();
  const undoable = usePrivateCpEditor(editor, ({ past }) => past.length > 0);
  const redoable = usePrivateCpEditor(editor, ({ future }) => future.length > 0);
  return (
    <CanvasPillLane>
      <CanvasHistoryPills
        undo={{
          label: t('common:capability.undo', 'Undo'),
          enabled: editable && undoable,
          run: () => void editor.undo(),
        }}
        redo={{
          label: t('common:capability.redo', 'Redo'),
          enabled: editable && redoable,
          run: () => void editor.redo(),
        }}
      />
    </CanvasPillLane>
  );
}
