// @vitest-environment jsdom
/**
 * How the app says why a hand-off did not happen: as the error it is. A 3D
 * path is no reason any more: Send to Edit and the FOLD export both take one
 * (`implementation-plans/fold-3d-folds.md`, "Downstream"). And Export video,
 * whose window opens before anything is known of the steps.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { FoldEntryStatus } from '../sequence/foldSequencePath';

const toasts = vi.hoisted(() => ({ info: vi.fn(), error: vi.fn() }));
vi.mock('sonner', () => ({ toast: toasts }));
const pattern = vi.hoisted(() => ({ drawFoldPattern: vi.fn(() => new Promise<void>(() => {})) }));
vi.mock('../pattern/drawFoldPattern', () => pattern);
/** How the last step of the path on screen stands. */
const tip = vi.hoisted(() => ({ status: 'ok' as FoldEntryStatus }));
vi.mock('../sequence/foldCommands', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../sequence/foldCommands')>()),
  currentFoldPath: () => ({ entries: [{ status: tip.status }] }),
}));

import { useWorkspaceStore } from '../../store/workspaceStore';
import { useFoldVideoUiStore } from '../video/foldVideoUiStore';
import { foldHandOffDeps, runFoldIoCommand } from './foldIoCommands';

afterEach(() => {
  toasts.info.mockReset();
  toasts.error.mockReset();
  useFoldVideoUiStore.setState({ request: null });
  tip.status = 'ok';
  document.body.replaceChildren();
});

describe('foldHandOffDeps', () => {
  it('says every block as an error', () => {
    const deps = foldHandOffDeps();
    deps.blocked('unavailable');
    expect(toasts.error).toHaveBeenCalledExactlyOnceWith(
      'The fold engine stopped before it finished. Try again.'
    );
    deps.blocked('too-large');
    expect(toasts.error).toHaveBeenLastCalledWith(
      'This sequence is too large to export as one FOLD file.'
    );
    expect(toasts.info).not.toHaveBeenCalled();
  });
});

describe('Export video', () => {
  it('opens its window at once, while the steps still fold, and gives focus back where it came from', async () => {
    tip.status = 'pending';
    const button = document.body.appendChild(document.createElement('button'));
    button.focus();
    await expect(runFoldIoCommand({ kind: 'export-video' })).resolves.toBe(true);
    expect(useFoldVideoUiStore.getState().request).toMatchObject({
      returnFocus: button,
      loadId: useWorkspaceStore.getState().foldLoadId,
    });
  });

  it('leaves an open window as it is, so an export under way goes on', async () => {
    await runFoldIoCommand({ kind: 'export-video' });
    const { request } = useFoldVideoUiStore.getState();
    await runFoldIoCommand({ kind: 'export-video' });
    expect(useFoldVideoUiStore.getState().request).toBe(request);
  });

  it.each(['broken', 'brokenAbove', 'locked'] as const)(
    'says that a step no longer folds rather than open on it (%s)',
    async (status) => {
      tip.status = status;
      await expect(runFoldIoCommand({ kind: 'export-video' })).resolves.toBe(false);
      expect(useFoldVideoUiStore.getState().request).toBeNull();
      expect(toasts.error).toHaveBeenCalledExactlyOnceWith(
        'A step of this sequence no longer folds, so the steps cannot be sent or exported.'
      );
    }
  );
});

describe('runFoldIoCommand', () => {
  it('opens Draw pattern’s window without waiting for it to close', async () => {
    await expect(runFoldIoCommand({ kind: 'draw-pattern' })).resolves.toBe(true);
    expect(pattern.drawFoldPattern).toHaveBeenCalledOnce();
  });
});
