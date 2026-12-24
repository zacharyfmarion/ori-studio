import type { CpToolMemory } from '../../cp-workspace/editing/useCpToolLifecycle';
import { offersInPatternEditor } from '../../cp-workspace/toolCatalog/patternEditorTools';
import { useWorkspaceStore } from './store';

/** The crease-pattern tool last picked, which is one for the whole app. */
export const cpToolMemory: CpToolMemory = {
  last: () => useWorkspaceStore.getState().oristudioCpActiveToolId,
  keep: (tool) => useWorkspaceStore.getState().setOristudioCpActiveToolId(tool),
};

/** The same tool, for the pattern editor's window: one it does not have is not taken up there, and stays Edit's. */
export const patternEditorToolMemory: CpToolMemory = {
  last: () => {
    const tool = cpToolMemory.last();
    return tool !== null && offersInPatternEditor(tool) ? tool : null;
  },
  keep: cpToolMemory.keep,
};
