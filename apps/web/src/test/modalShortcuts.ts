import type { ModalShortcuts } from '../keyboard/dialogShortcuts';
import type { WorkspaceCapabilities } from '../lib/workspaceCapabilities';

/** What a test dialog that edits a crease pattern registers: it takes every key, and no command is its own. */
export function modalShortcuts(overrides: Partial<ModalShortcuts> = {}): ModalShortcuts {
  return {
    cpAction: () => {},
    viewport: () => true,
    command: () => null,
    capabilities: () => ({}) as WorkspaceCapabilities,
    subscribe: () => () => {},
    ...overrides,
  };
}
