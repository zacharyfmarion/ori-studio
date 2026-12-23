import { useEffect, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { closeCpEditor, type CpEditorOpening } from '../../cp-editor/cpEditorGateway';
import { registerUnsavedDraft } from '../../lib/unsavedWork';
import {
  cancelCommandDialog,
  requestConfirmation,
  useCommandDialogStore,
} from '../../store/commandDialogStore';

/**
 * Leaving the editor's window: stops a commit under way first, and asks before
 * it loses a pattern that was changed. The app asks too, while one is open.
 */
export function useCpEditorClosing({ id, request, editor, committing }: CpEditorOpening) {
  const { t } = useTranslation();
  const question = useRef<number | null>(null);

  useEffect(() => registerUnsavedDraft(editor.isChanged), [editor]);
  // The window can go without an answer: the browser's Back.
  useEffect(
    () => () => {
      if (question.current !== null) cancelCommandDialog(question.current);
    },
    []
  );

  return async (): Promise<void> => {
    if (committing.stop()) return;
    if (editor.isChanged()) {
      const answer = requestConfirmation({
        title: t('dialogs:closeGuard.title', 'Discard unsaved changes?'),
        message: request.discardMessage,
        confirmLabel: t('dialogs:closeGuard.discard', 'Discard'),
        cancelLabel: t('dialogs:cpEditor.keepEditing', 'Keep editing'),
        tone: 'danger',
      });
      question.current = useCommandDialogStore.getState().dialog?.id ?? null;
      const discard = await answer;
      question.current = null;
      if (!discard) return;
    }
    closeCpEditor(id, 'cancelled');
  };
}
