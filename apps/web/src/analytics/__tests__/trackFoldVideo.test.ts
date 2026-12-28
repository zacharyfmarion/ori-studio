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
    trackFoldVideoExported('fold', {
      ...DEFAULT_FOLD_VIDEO_SETTINGS.fold,
      size: 'reels',
      resolution: '4k',
      speed: 'slow',
      scope: 'all',
      style: 'diagram',
      styleChanged: false,
      turned: false,
      cuts: true,
      recognised: [],
      steps: 26,
      encodeMs: 14321,
    });
    expect(runtime.track).toHaveBeenCalledExactlyOnceWith('fold video exported', {
      workspace: 'fold',
      scope: 'all',
      size: 'reels',
      resolution: '4k',
      speed: 'slow',
      captions: 'on',
      style: 'diagram',
      style_changed: 'no',
      background: 'white',
      diagrams: 'off',
      pattern: 'off',
      turned: 'no',
      cuts: 'some',
      recognised: 'no_patterns',
      step_count_bucket: '<=50',
      encode_ms_bucket: '<=15000',
    });
  });

  it('says of a custom size, speed or color that it is one, and no more', () => {
    trackFoldVideoExported('fold', {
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
      pattern: false,
      scope: 'all',
      style: 'custom',
      styleChanged: true,
      turned: false,
      cuts: false,
      recognised: [],
      steps: 26,
      encodeMs: 14321,
    });
    const [, sent] = runtime.track.mock.calls[0]!;
    expect(sent).toMatchObject({
      size: 'custom',
      resolution: 'custom',
      speed: 'custom',
      style: 'custom',
      style_changed: 'yes',
      background: 'other',
      diagrams: 'on',
    });
    expect(JSON.stringify(sent)).not.toMatch(/1234|876|2\.35|123456|7\.5/);
  });

  it('says so of a turned model without captions or cuts, of crease patterns, and of steps made out from some', () => {
    trackFoldVideoExported('diagram', {
      ...DEFAULT_FOLD_VIDEO_SETTINGS.diagram,
      captions: false,
      pattern: true,
      scope: 'this',
      style: 'export-style',
      styleChanged: true,
      turned: true,
      cuts: false,
      recognised: [true, false],
      steps: 1,
      encodeMs: 400_000,
    });
    expect(runtime.track.mock.calls[0]?.[1]).toMatchObject({
      workspace: 'diagram',
      captions: 'off',
      style: 'export-style',
      diagrams: 'on',
      pattern: 'on',
      turned: 'yes',
      cuts: 'none',
      recognised: 'some',
      step_count_bucket: '<=1',
      encode_ms_bucket: '>300000',
    });
  });

  it.each([
    [[false, false], 'none'],
    [[false, true], 'some'],
    [[true, true], 'all'],
  ])('says of how many steps drawn from crease patterns the folds were made out', (each, told) => {
    trackFoldVideoExported('diagram', {
      ...DEFAULT_FOLD_VIDEO_SETTINGS.diagram,
      ...{ scope: 'all', style: 'diagram', styleChanged: false, turned: false, cuts: false },
      ...{ recognised: each, steps: 2, encodeMs: 1 },
    });
    expect(runtime.track.mock.calls[0]?.[1]).toMatchObject({ recognised: told });
  });
});

describe('a window that ends without a file', () => {
  it('says how the last press of Export went', () => {
    trackFoldVideoExportDismissed('diagram', 'this', 'stopped');
    expect(runtime.track).toHaveBeenCalledExactlyOnceWith('fold video export dismissed', {
      workspace: 'diagram',
      scope: 'this',
      last_save: 'stopped',
    });
  });

  it('says at which stage it failed, and no more', () => {
    trackFoldVideoExportFailed('fold', 'draw');
    expect(runtime.track).toHaveBeenCalledExactlyOnceWith('fold video export failed', {
      workspace: 'fold',
      stage: 'draw',
    });
  });
});
