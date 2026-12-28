import { useCallback, useEffect, useRef, type RefObject } from 'react';
import { useTranslation } from 'react-i18next';
import { closeCpEditor, type CpEditorOpening } from '../../cp-editor/cpEditorGateway';
import { registerUnsavedDraft } from '../../lib/unsavedWork';
import { holdLeaving } from '../../routing/leavingHold';
import {
  cancelCommandDialog,
  requestConfirmation,
  useCommandDialogStore,
} from '../../store/commandDialogStore';
import type { CpEditorDeskHandle } from './CpEditorDesk';

/**
 * Leaving the editor's window: stops a commit under way first, and asks before
 * it loses a pattern that was changed. The app asks too, while one is open, and
 * so does the browser's Back, which closes what is over the pattern first.
 */
export function useCpEditorClosing(
  { id, request, editor, committing }: CpEditorOpening,
  desk: RefObject<CpEditorDeskHandle | null>
) {
  const { t } = useTranslation();
  const question = useRef<number | null>(null);
  const gone = useRef(false);

  useEffect(() => registerUnsavedDraft(editor.isChanged), [editor]);
  // The window can go without an answer: the page it was opened on is left.
  useEffect(() => {
    gone.current = false;
    return () => {
      gone.current = true;
      if (question.current !== null) cancelCommandDialog(question.current);
    };
  }, []);

  const { discardMessage } = request;
  /** Whether the pattern can go: nothing in it to lose, or yes to losing it. */
  const mayLosePattern = useCallback(async (): Promise<boolean> => {
    if (!editor.isChanged()) return true;
    const answer = requestConfirmation({
      title: t('dialogs:closeGuard.title', 'Discard unsaved changes?'),
      message: discardMessage,
      confirmLabel: t('dialogs:closeGuard.discard', 'Discard'),
      cancelLabel: t('dialogs:cpEditor.keepEditing', 'Keep editing'),
      tone: 'danger',
    });
    question.current = useCommandDialogStore.getState().dialog?.id ?? null;
    const discard = await answer;
    question.current = null;
    return discard || gone.current;
  }, [editor, discardMessage, t]);

  useEffect(
    () =>
      holdLeaving({
        holds: (move) =>
          useCommandDialogStore.getState().dialog !== null ||
          editor.isChanged() ||
          (move === 'back' && (committing.getState().busy || !!desk.current?.sheetClose())),
        release: async (move) => {
          // Back is "Keep editing", and no to whatever else is asked.
          const asked = useCommandDialogStore.getState().dialog;
          if (asked) {
            cancelCommandDialog(asked.id);
            return false;
          }
          if (move === 'back') {
            const closeSheet = desk.current?.sheetClose();
            closeSheet?.();
            if (closeSheet) return false;
          }
          if (committing.stop() && move === 'back') return false;
          return mayLosePattern();
        },
      }),
    [editor, committing, desk, mayLosePattern]
  );

  return async (): Promise<void> => {
    if (committing.stop()) return;
    if (await mayLosePattern()) closeCpEditor(id, 'cancelled');
  };
}
