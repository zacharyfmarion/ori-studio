// @vitest-environment jsdom
/**
 * How the app says why a hand-off did not happen: a 3D state's hint as the
 * disabled buttons show it, a note rather than an error; everything else as
 * the error it is.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';

const toasts = vi.hoisted(() => ({ info: vi.fn(), error: vi.fn() }));
vi.mock('sonner', () => ({ toast: toasts }));

import { foldHandOffDeps } from './foldIoCommands';

afterEach(() => {
  toasts.info.mockReset();
  toasts.error.mockReset();
});

describe('foldHandOffDeps', () => {
  it('says a 3D state’s hint, in the buttons’ words, as a note', () => {
    const deps = foldHandOffDeps();
    deps.blocked('placed-step');
    expect(toasts.info).toHaveBeenLastCalledWith('This step stands up out of flat. Send to Edit takes flat steps for now.');
    deps.blocked('placed-path');
    expect(toasts.info).toHaveBeenLastCalledWith(
      'A step on this path stands up out of flat. FOLD export takes flat steps for now.'
    );
    expect(toasts.error).not.toHaveBeenCalled();
  });

  it('says every other block as an error, as before', () => {
    foldHandOffDeps().blocked('unavailable');
    expect(toasts.error).toHaveBeenCalledExactlyOnceWith('The fold engine stopped before it finished. Try again.');
    expect(toasts.info).not.toHaveBeenCalled();
  });
});
