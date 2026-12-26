// @vitest-environment jsdom
/**
 * How the app says why a hand-off did not happen: as the error it is. A 3D
 * path is no reason any more: Send to Edit and the FOLD export both take one
 * (`implementation-plans/fold-3d-folds.md`, "Downstream"). And the export
 * window, which opens before anything is known of the steps.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { FoldPathEntry } from '../sequence/foldSequencePath';

const toasts = vi.hoisted(() => ({ info: vi.fn(), error: vi.fn() }));
vi.mock('sonner', () => ({ toast: toasts }));
const pattern = vi.hoisted(() => ({ drawFoldPattern: vi.fn(() => new Promise<void>(() => {})) }));
vi.mock('../pattern/drawFoldPattern', () => pattern);
/** The path on screen: what is on it, which of it is shown, and how it stands. */
const path = vi.hoisted(() => ({
  kinds: [] as FoldPathEntry['kind'][],
  cursor: 0,
  status: 'ok' as FoldPathEntry['status'],
}));
vi.mock('../sequence/foldCommands', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../sequence/foldCommands')>()),
  currentFoldPath: () => ({
    entries: path.kinds.map((kind) => ({ kind, status: path.status })),
    cursor: path.cursor,
  }),
}));

import { useFoldExportUiStore } from '../../store/foldExportUiStore';
import { useWorkspaceStore } from '../../store/workspaceStore';
import { foldHandOffDeps, runFoldIoCommand } from './foldIoCommands';

beforeEach(() => {
  Object.assign(path, { kinds: ['sheet', 'fold', 'fold'], cursor: 1, status: 'ok' });
});

afterEach(() => {
  toasts.info.mockReset();
  toasts.error.mockReset();
  useFoldExportUiStore.setState({ request: null });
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

describe('the export window', () => {
  const request = () => useFoldExportUiStore.getState().request;

  it('opens at once on the video, while the steps still fold, and gives focus back where it came from', async () => {
    path.status = 'pending';
    const button = document.body.appendChild(document.createElement('button'));
    button.focus();
    await expect(runFoldIoCommand({ kind: 'export' })).resolves.toBe(true);
    const { foldLoadId: loadId } = useWorkspaceStore.getState();
    expect(request()).toMatchObject({ returnFocus: button, loadId, tab: 'video' });
  });

  it('is one window: a verb that names a tab turns it there, and any other leaves it as it is', async () => {
    await runFoldIoCommand({ kind: 'export' });
    const { id } = request()!;
    await runFoldIoCommand({ kind: 'export', tab: 'steps', scope: 'this' });
    expect(request()).toMatchObject({ id, tab: 'steps', scope: 'this' });
    await runFoldIoCommand({ kind: 'export' });
    expect(request()).toMatchObject({ id, tab: 'steps', scope: 'this' });
  });

  it.each(['broken', 'brokenAbove', 'locked'] as const)(
    'says that a step no longer folds rather than open on it (%s)',
    async (status) => {
      path.status = status;
      await expect(runFoldIoCommand({ kind: 'export' })).resolves.toBe(false);
      expect(request()).toBeNull();
      expect(toasts.error).toHaveBeenCalledExactlyOnceWith(
        'A step of this sequence no longer folds, so the steps cannot be sent or exported.'
      );
    }
  );

  it.each([
    ['the flat sheet', ['sheet', 'fold'], 0],
    ['a turn before the first step', ['sheet', 'turn', 'fold'], 1],
  ] as const)(
    'has no step to open on with %s on screen, but every step for all of them',
    async (_name, kinds, cursor) => {
      Object.assign(path, { kinds, cursor });
      const steps = { kind: 'export', tab: 'steps' } as const;
      await expect(runFoldIoCommand({ ...steps, scope: 'this' })).resolves.toBe(false);
      expect(request()).toBeNull();
      expect(toasts.error).toHaveBeenCalledExactlyOnceWith('Go to a step to export it.');
      await expect(runFoldIoCommand({ ...steps, scope: 'all' })).resolves.toBe(true);
      expect(request()).toMatchObject({ tab: 'steps', scope: 'all' });
    }
  );

  it('has no step to draw on a path of turns alone, which is still a video and a file', async () => {
    Object.assign(path, { kinds: ['sheet', 'turn'], cursor: 1 });
    await expect(runFoldIoCommand({ kind: 'export', tab: 'steps' })).resolves.toBe(false);
    expect(toasts.error).toHaveBeenCalledExactlyOnceWith('There is no step to export yet.');
    await expect(runFoldIoCommand({ kind: 'export', tab: 'fold' })).resolves.toBe(true);
    expect(request()).toMatchObject({ tab: 'fold' });
  });
});

describe('runFoldIoCommand', () => {
  it('opens Draw pattern’s window without waiting for it to close', async () => {
    await expect(runFoldIoCommand({ kind: 'draw-pattern' })).resolves.toBe(true);
    expect(pattern.drawFoldPattern).toHaveBeenCalledOnce();
  });
});
