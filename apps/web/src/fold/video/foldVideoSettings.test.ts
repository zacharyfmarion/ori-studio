import { describe, expect, it } from 'vitest';
import {
  DEFAULT_FOLD_VIDEO_SETTINGS,
  FOLD_VIDEO_NAMED_SIZES,
  FOLD_VIDEO_RESOLUTIONS,
  foldVideoPixels,
  foldVideoRate,
  longestFoldVideoSide,
  nearestFoldVideoResolution,
  normalizeFoldVideoSettings,
  type FoldVideoResolution,
  type FoldVideoSettings,
} from './foldVideoSettings';

const settings = (some: Partial<FoldVideoSettings>) => ({
  ...DEFAULT_FOLD_VIDEO_SETTINGS.fold,
  ...some,
});
/** What is read of a sequence's stored choices. */
const normalize = (stored: unknown) => normalizeFoldVideoSettings(stored, 'fold');

describe('foldVideoPixels', () => {
  it.each([
    ['square', ['720 × 720', '1080 × 1080', '1440 × 1440', '2160 × 2160']],
    ['youtube', ['1280 × 720', '1920 × 1080', '2560 × 1440', '3840 × 2160']],
    ['reels', ['720 × 1280', '1080 × 1920', '1440 × 2560', '2160 × 3840']],
    ['post', ['720 × 900', '1080 × 1350', '1440 × 1800', '2160 × 2700']],
  ] as const)('gives the shorter side of a %s the pixels of its resolution', (size, pixels) => {
    const sizes = FOLD_VIDEO_RESOLUTIONS.map((resolution) =>
      foldVideoPixels(settings({ size, resolution }))
    );
    expect(sizes.map(({ width, height }) => `${width} × ${height}`)).toEqual(pixels);
    for (const each of sizes) expect(FOLD_VIDEO_NAMED_SIZES).toContainEqual(each);
  });

  it('takes a custom size as it is, whatever the resolution', () => {
    const custom = settings({ size: 'custom', resolution: '4k', width: 1000, height: 642 });
    expect(foldVideoPixels(custom)).toEqual({ width: 1000, height: 642 });
  });
});

describe('longestFoldVideoSide', () => {
  it('leaves a side its full length until the two have as many pixels as 4K, and keeps it even', () => {
    expect(longestFoldVideoSide(240)).toBe(3840);
    expect(longestFoldVideoSide(2160)).toBe(3840);
    expect(longestFoldVideoSide(2880)).toBe(2880);
    expect(longestFoldVideoSide(3000)).toBe(2764);
    expect(longestFoldVideoSide(3840)).toBe(2160);
  });
});

describe('nearestFoldVideoResolution', () => {
  const nearest = (asked: FoldVideoResolution, ...refused: FoldVideoResolution[]) =>
    nearestFoldVideoResolution(asked, (each) => refused.includes(each));

  it('is the one asked for, whatever is refused beside it', () => {
    expect(nearest('1440p')).toBe('1440p');
    expect(nearest('1440p', '720p', '1080p', '4k')).toBe('1440p');
  });

  it('is the largest below one that is refused, or the smallest above where there is none', () => {
    expect(nearest('4k', '4k')).toBe('1440p');
    expect(nearest('4k', '1440p', '4k')).toBe('1080p');
    expect(nearest('720p', '720p', '1080p')).toBe('1440p');
  });

  it('stays the one asked for where every one is refused', () => {
    expect(nearest('1080p', ...FOLD_VIDEO_RESOLUTIONS)).toBe('1080p');
  });
});

describe('foldVideoRate', () => {
  it('is that of the speed chosen, or the custom one', () => {
    const rates = (['slow', 'normal', 'fast', 'custom'] as const).map((speed) =>
      foldVideoRate({ speed, rate: 2.35 })
    );
    expect(rates).toEqual([0.6, 1, 1.7, 2.35]);
  });
});

describe('normalizeFoldVideoSettings', () => {
  it('is a square 1080p video at normal speed, captioned, on white, where nothing usable is kept', () => {
    for (const nothing of [null, undefined, 'tall', 3, [], {}]) {
      expect(normalize(nothing)).toEqual({
        size: 'square',
        resolution: '1080p',
        width: 1080,
        height: 1080,
        speed: 'normal',
        rate: 1,
        captions: true,
        background: '#ffffff',
        diagrams: false,
        diagramSeconds: 2,
        pattern: false,
      });
    }
  });

  it('opens each step of a diagram as its card shows it, until that is turned off', () => {
    expect(normalizeFoldVideoSettings(null, 'diagram')).toEqual(settings({ diagrams: true }));
    const off = normalizeFoldVideoSettings({ diagrams: false }, 'diagram');
    expect(off).toEqual(settings({ diagrams: false }));
  });

  it('keeps every choice that can be made', () => {
    const made: FoldVideoSettings = {
      size: 'custom',
      resolution: '4k',
      width: 3840,
      height: 2160,
      speed: 'custom',
      rate: 0.25,
      captions: false,
      background: '#102030',
      diagrams: true,
      diagramSeconds: 10,
      pattern: true,
    };
    expect(normalize(made)).toEqual(made);
    const named = settings({ size: 'reels', resolution: '720p' });
    expect(normalize(named)).toEqual(named);
  });

  it('puts the default in place of what cannot be, field by field', () => {
    const kept = normalize({
      size: 'round',
      resolution: '8k',
      width: '1200',
      height: NaN,
      speed: 'toString',
      rate: null,
      captions: 'yes',
      background: 'white',
      diagrams: 1,
      diagramSeconds: Infinity,
      pattern: 'on',
      sound: true,
    });
    expect(kept).toEqual(settings({}));
    expect(normalize({ size: 'post', speed: null, captions: false })).toEqual(
      settings({ size: 'post', captions: false })
    );
  });

  it('holds a custom size to even sides, in range, and to no more pixels than 4K', () => {
    const sides = (width: number, height: number) => {
      const kept = normalize({ size: 'custom', width, height });
      return [kept.width, kept.height];
    };
    expect(sides(1000.4, 801)).toEqual([1000, 802]);
    expect(sides(-5, 9000)).toEqual([240, 3840]);
    expect(sides(9000, 9000)).toEqual([3840, 2160]);
    expect(sides(3000, 3000)).toEqual([3000, 2764]);
  });

  it('holds the other numbers to their ranges, and rounds them', () => {
    const rate = (value: number) => normalize({ rate: value }).rate;
    expect([0, 1.333, 1.7, 99].map(rate)).toEqual([0.25, 1.33, 1.7, 4]);
    const seconds = (value: number) => normalize({ diagramSeconds: value }).diagramSeconds;
    expect([0, 1.25, 3, 60].map(seconds)).toEqual([0.5, 1.3, 3, 10]);
  });

  it('writes a color as a color input does', () => {
    expect(normalize({ background: '#AABBCC' }).background).toBe('#aabbcc');
    expect(normalize({ background: '#abc' }).background).toBe('#ffffff');
  });
});
