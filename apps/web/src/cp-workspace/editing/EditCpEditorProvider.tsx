import type { ReactNode } from 'react';
import { CpEditorProvider } from '../../cp-editor/CpEditorContext';
import { editCpEditor } from '../../store/workspaceStore/editCpEditor';

/** Everything inside edits the pattern open in Edit. */
export function EditCpEditorProvider({ children }: { children: ReactNode }) {
  return <CpEditorProvider controller={editCpEditor}>{children}</CpEditorProvider>;
}
