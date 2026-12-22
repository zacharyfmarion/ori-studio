import { useSyncExternalStore } from 'react';
import type { PrivateCpEditor, PrivateCpEditorState } from '../../cp-editor/privateCpEditor';

/**
 * Part of the state only the window's own editor has (`useCpEditor` reads what
 * any editor has). `selector` must not make a new object each time it is read.
 */
export function usePrivateCpEditor<T>(
  editor: PrivateCpEditor,
  selector: (state: PrivateCpEditorState) => T
): T {
  return useSyncExternalStore(editor.subscribe, () => selector(editor.getState()));
}
