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

/** Is there a pattern to work on, and an engine to work on it? */
export function patternIsEditable({
  document,
  engine,
}: Pick<PrivateCpEditorState, 'document' | 'engine'>): boolean {
  return document !== null && engine !== 'lost';
}

/** {@link patternIsEditable}, followed. */
export function usePatternEditable(editor: PrivateCpEditor): boolean {
  return usePrivateCpEditor(editor, patternIsEditable);
}
