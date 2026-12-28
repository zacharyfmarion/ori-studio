import { registerModalShortcuts } from '../keyboard/dialogShortcuts';
import { getWorkspaceCapabilities } from '../lib/workspaceCapabilities';
import { useWorkspaceStore } from '../store/workspaceStore';
import { workspaceCapabilityInput } from '../store/workspaceStore/capabilities';
import { modalShortcuts } from './modalShortcuts';

/**
 * Open a test dialog on a crease pattern of its own, over the workspace:
 * `select` picks that many of its creases, and says so to the menus.
 */
export function openPatternDialog() {
  let lines = 0;
  let changed = () => {};
  const root = document.createElement('div');
  root.setAttribute('role', 'dialog');
  root.setAttribute('aria-modal', 'true');
  root.setAttribute('data-shortcut-barrier', '');
  document.body.append(root);
  const unregister = registerModalShortcuts(
    root,
    modalShortcuts({
      capabilities: () =>
        getWorkspaceCapabilities({
          ...workspaceCapabilityInput(useWorkspaceStore.getState()),
          activeEditingContext: 'crease-pattern',
          status: 'ready',
          hasEditableCreasePattern: true,
          oristudioCpSelectedLineCount: lines,
        }),
      subscribe: (onChange) => {
        changed = onChange;
        return () => {
          changed = () => {};
        };
      },
    })
  );
  return {
    select: (count: number) => {
      lines = count;
      changed();
    },
    close: () => {
      unregister();
      root.remove();
    },
  };
}
