import { beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * The video export's events carry enums and buckets only: never how many steps
 * there are, how long the file took, or a word of the sequence.
 */

const runtime = vi.hoisted(() => ({ track: vi.fn() }));

vi.mock('../runtime', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../runtime')>();
  return { ...actual, track: runtime.track };
});

const { trackFoldVideoExportDismissed, trackFoldVideoExported, trackFoldVideoExportFailed } =
  await import('../trackFoldVideo');

beforeEach(() => {
  runtime.track.mockClear();
});

describe('trackFoldVideoExported', () => {
  it('reports the choices as enums, and the steps and the time in buckets', () => {
    trackFoldVideoExported({
      scope: 'all',
      shape: 'tall',
      speed: 'slow',
      captions: true,
      turned: false,
      cuts: true,
      steps: 26,
      encodeMs: 14321,
    });
    expect(runtime.track).toHaveBeenCalledExactlyOnceWith('fold video exported', {
      scope: 'all',
      shape: 'tall',
      speed: 'slow',
      captions: 'on',
      turned: 'no',
      cuts: 'some',
      step_count_bucket: '<=50',
      encode_ms_bucket: '<=15000',
    });
  });

  it('says so of a turned model without captions or cuts', () => {
    trackFoldVideoExported({
      scope: 'this',
      shape: 'square',
      speed: 'normal',
      captions: false,
      turned: true,
      cuts: false,
      steps: 1,
      encodeMs: 400_000,
    });
    expect(runtime.track.mock.calls[0]?.[1]).toMatchObject({
      captions: 'off',
      turned: 'yes',
      cuts: 'none',
      step_count_bucket: '<=1',
      encode_ms_bucket: '>300000',
    });
  });
});

describe('a window that ends without a file', () => {
  it('says how the last press of Export went', () => {
    trackFoldVideoExportDismissed('this', 'stopped');
    expect(runtime.track).toHaveBeenCalledExactlyOnceWith('fold video export dismissed', {
      scope: 'this',
      last_save: 'stopped',
    });
  });

  it('says at which stage it failed, and no more', () => {
    trackFoldVideoExportFailed('draw');
    expect(runtime.track).toHaveBeenCalledExactlyOnceWith('fold video export failed', {
      stage: 'draw',
    });
  });
});
