/** The app's one clipboard, for a pattern of the editor's window: what is copied here pastes in Edit, and back. */
import { copyCpLines, pasteCpLines } from '../../cp-editor/cpClipboard';
import type { CpEditorController } from '../../cp-editor/cpEditorController';
import type { Point } from '../../lib/geometry';
import { useWorkspaceStore } from '../../store/workspaceStore';

/** Whether anything was selected to copy. */
export function copyFromPattern({ getState }: Pick<CpEditorController, 'getState'>): boolean {
  const copied = copyCpLines(getState());
  if (copied) useWorkspaceStore.setState(copied);
  return copied !== null;
}

/** Whether there were creases to paste, and the pattern took them. */
export async function pasteIntoPattern(
  { insertLines }: Pick<CpEditorController, 'insertLines'>,
  at?: Point
): Promise<boolean> {
  const pasted = await pasteCpLines(
    useWorkspaceStore.getState().clipboard,
    () => useWorkspaceStore.getState().clipboardPasteCount,
    insertLines,
    at
  );
  if (pasted) useWorkspaceStore.setState(pasted);
  return pasted !== null;
}
