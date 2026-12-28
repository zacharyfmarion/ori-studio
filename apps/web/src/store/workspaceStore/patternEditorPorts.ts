/** What the crease pattern editor takes from the app: the one module that knows both it and the store. */
import type { CpEditorPorts } from '../../cp-editor/privateCpEditor';
import type { OristudioCpViewportOptions } from '../../lib/creasePatternViewport';
import { useWorkspaceStore } from './store';

/** The view options as the last opening left them, and the project it was over. */
let kept: { project: number; options: OristudioCpViewportOptions } | null = null;

function keepViewOptions(options: OristudioCpViewportOptions): OristudioCpViewportOptions {
  // The diagram's load id is the project's: a sheet opened in Edit leaves it as it is.
  kept = { project: useWorkspaceStore.getState().diagramLoadId, options };
  return options;
}

export const patternEditorPorts: CpEditorPorts = {
  viewOptions: () => {
    const { diagramLoadId, oristudioCpViewport } = useWorkspaceStore.getState();
    if (kept?.project === diagramLoadId) return kept.options;
    return keepViewOptions({
      ...oristudioCpViewport,
      // What hides a finding is not copied: the finding would still block the commit.
      camvIssuesVisible: true,
      suppressedCheckClasses: [],
    });
  },
  keepViewOptions,
};
