import { useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import type { PrivateCpEditor } from '../../cp-editor/privateCpEditor';
import { showErrorToast } from '../../lib/errorToast';

/** Says each command the editor could not run, as Edit's are said, once. What it said goes with the window. */
export function useCpEditorRefusals(editor: PrivateCpEditor): void {
  const { t } = useTranslation();
  useEffect(() => {
    let { refusal: said } = editor.getState();
    const shown = new Set<string | number>();
    const leave = editor.subscribe(() => {
      const { refusal } = editor.getState();
      if (refusal === said) return;
      said = refusal;
      shown.add(showErrorToast(refusal, t));
    });
    return () => {
      leave();
      for (const id of shown) toast.dismiss(id);
    };
  }, [editor, t]);
}
