import type { CpToolMemory } from '../../cp-workspace/editing/useCpToolLifecycle';
import { useWorkspaceStore } from './store';

/** The crease-pattern tool last picked, which is one for the whole app. */
export const cpToolMemory: CpToolMemory = {
  last: () => useWorkspaceStore.getState().oristudioCpActiveToolId,
  keep: (tool) => useWorkspaceStore.getState().setOristudioCpActiveToolId(tool),
};
