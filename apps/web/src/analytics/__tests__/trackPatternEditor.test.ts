import { beforeEach, describe, expect, it, vi } from 'vitest';

const runtime = vi.hoisted(() => ({ track: vi.fn() }));

vi.mock('../runtime', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../runtime')>();
  return { ...actual, track: runtime.track };
});

const { trackPatternEditorClosed, trackPatternEditorOpened } =
  await import('../trackPatternEditor');

beforeEach(() => {
  runtime.track.mockClear();
});

describe('the crease pattern editor’s events', () => {
  it('say where it opened from, and on what', () => {
    trackPatternEditorOpened({ surface: 'diagram', start: 'empty' });
    expect(runtime.track).toHaveBeenCalledExactlyOnceWith('pattern editor opened', {
      surface: 'diagram',
      start: 'empty',
    });
  });

  it('say how it closed, and leave out a verdict there never was', () => {
    const surface = 'fold';
    trackPatternEditorClosed({ surface, outcome: 'committed', gate: 'warn', start: 'file' });
    trackPatternEditorClosed({ surface, outcome: 'cancelled', gate: null, start: 'none' });
    expect(runtime.track.mock.calls).toEqual([
      ['pattern editor closed', { surface, outcome: 'committed', gate: 'warn', start: 'file' }],
      ['pattern editor closed', { surface, outcome: 'cancelled', start: 'none' }],
    ]);
  });
});
