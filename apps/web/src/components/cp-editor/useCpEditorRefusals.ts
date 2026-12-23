import { useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import type { PrivateCpEditor } from '../../cp-editor/privateCpEditor';
import { showErrorToast } from '../../lib/errorToast';

/** Says each command the editor could not run, as Edit's are said, once. */
export function useCpEditorRefusals(editor: PrivateCpEditor): void {
  const { t } = useTranslation();
  useEffect(() => {
    let { refusal: said } = editor.getState();
    return editor.subscribe(() => {
      const { refusal } = editor.getState();
      if (refusal === said) return;
      said = refusal;
      showErrorToast(refusal, t);
    });
  }, [editor, t]);
}
