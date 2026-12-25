// @vitest-environment jsdom
/**
 * How the app says why a hand-off did not happen: as the error it is. A 3D
 * path is no reason any more: Send to Edit and the FOLD export both take one
 * (`implementation-plans/fold-3d-folds.md`, "Downstream").
 */
import { afterEach, describe, expect, it, vi } from 'vitest';

const toasts = vi.hoisted(() => ({ info: vi.fn(), error: vi.fn() }));
vi.mock('sonner', () => ({ toast: toasts }));
const pattern = vi.hoisted(() => ({ drawFoldPattern: vi.fn(() => new Promise<void>(() => {})) }));
vi.mock('../pattern/drawFoldPattern', () => pattern);

import { foldHandOffDeps, runFoldIoCommand } from './foldIoCommands';

afterEach(() => {
  toasts.info.mockReset();
  toasts.error.mockReset();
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

describe('runFoldIoCommand', () => {
  it('opens Draw pattern’s window without waiting for it to close', async () => {
    await expect(runFoldIoCommand({ kind: 'draw-pattern' })).resolves.toBe(true);
    expect(pattern.drawFoldPattern).toHaveBeenCalledOnce();
  });
});
