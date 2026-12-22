import { EditCpEditorProvider } from '../../cp-workspace/editing/EditCpEditorProvider';
import { CpViewControlsPanel } from './CpViewControlsPanel';

/** Edit's View pane. It has a provider of its own because it mounts apart from the canvas. */
export function EditCpViewControlsPanel() {
  return (
    <EditCpEditorProvider>
      <CpViewControlsPanel />
    </EditCpEditorProvider>
  );
}
