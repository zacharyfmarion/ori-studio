import { beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * The video export's events carry enums and buckets only: never how many steps
 * there are, how long the file took, a word of the sequence, or the numbers and
 * the color of a choice.
 */

const runtime = vi.hoisted(() => ({ track: vi.fn() }));

vi.mock('../runtime', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../runtime')>();
  return { ...actual, track: runtime.track };
});

const { trackFoldVideoExportDismissed, trackFoldVideoExported, trackFoldVideoExportFailed } =
  await import('../trackFoldVideo');
const { DEFAULT_FOLD_VIDEO_SETTINGS } = await import('../../fold/video/foldVideoSettings');

beforeEach(() => {
  runtime.track.mockClear();
});

describe('trackFoldVideoExported', () => {
  it('reports the choices as enums, and the steps and the time in buckets', () => {
    trackFoldVideoExported({
      ...DEFAULT_FOLD_VIDEO_SETTINGS,
      size: 'reels',
      resolution: '4k',
      speed: 'slow',
      scope: 'all',
      turned: false,
      cuts: true,
      steps: 26,
      encodeMs: 14321,
    });
    expect(runtime.track).toHaveBeenCalledExactlyOnceWith('fold video exported', {
      scope: 'all',
      size: 'reels',
      resolution: '4k',
      speed: 'slow',
      captions: 'on',
      background: 'white',
      diagrams: 'off',
      turned: 'no',
      cuts: 'some',
      step_count_bucket: '<=50',
      encode_ms_bucket: '<=15000',
    });
  });

  it('says of a custom size, speed or color that it is one, and no more', () => {
    trackFoldVideoExported({
      size: 'custom',
      resolution: '1080p',
      width: 1234,
      height: 876,
      speed: 'custom',
      rate: 2.35,
      captions: true,
      background: '#123456',
      diagrams: true,
      diagramSeconds: 7.5,
      scope: 'all',
      turned: false,
      cuts: false,
      steps: 26,
      encodeMs: 14321,
    });
    const [, sent] = runtime.track.mock.calls[0]!;
    expect(sent).toMatchObject({
      size: 'custom',
      resolution: 'custom',
      speed: 'custom',
      background: 'other',
      diagrams: 'on',
    });
    expect(JSON.stringify(sent)).not.toMatch(/1234|876|2\.35|123456|7\.5/);
  });

  it('says so of a turned model without captions or cuts', () => {
    trackFoldVideoExported({
      ...DEFAULT_FOLD_VIDEO_SETTINGS,
      captions: false,
      scope: 'this',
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
