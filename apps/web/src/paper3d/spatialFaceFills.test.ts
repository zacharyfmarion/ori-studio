import { describe, expect, it } from 'vitest';
import { resolveSpatialFaceTints, type SpatialFaceFill } from './spatialFaceFills';

type Rgb = readonly [number, number, number];

/** The GPU's rule: `mix(paper, tint, a)`. */
const mixed = (paper: Rgb, tint: readonly [number, number, number, number]): Rgb =>
  [0, 1, 2].map((i) => paper[i]! * (1 - tint[3]) + tint[i]! * tint[3]) as unknown as Rgb;

/** The flat painter's: each fill laid over in order, source-over at its alpha. */
const overlaid = (paper: Rgb, fills: readonly SpatialFaceFill[]): Rgb =>
  fills.reduce<Rgb>(
    (under, fill) => [0, 1, 2].map((i) => under[i]! * (1 - fill.mix) + fill.color[i]! * fill.mix) as unknown as Rgb,
    paper
  );

const ACCENT: Rgb = [0.33, 0.69, 0.64];
const DANGER: Rgb = [0.86, 0.33, 0.36];

describe('resolving face fills to one tint per draw', () => {
  it('is null with nothing to tint, so a plain frame draws as before', () => {
    expect(resolveSpatialFaceTints(null, 4)).toBeNull();
    expect(resolveSpatialFaceTints([], 4)).toBeNull();
    expect(resolveSpatialFaceTints([{ faces: [1], color: ACCENT, mix: 0 }], 4)).toBeNull();
    expect(resolveSpatialFaceTints([{ faces: [9, -1, 1.5], color: ACCENT, mix: 0.3 }], 4)).toBeNull();
  });

  it('tints exactly the faces named, with the fill’s own colour and mix', () => {
    const tints = resolveSpatialFaceTints([{ faces: [0, 2], color: DANGER, mix: 0.32 }], 4)!;
    expect(tints).toHaveLength(4);
    expect(tints[1]).toBeUndefined();
    expect(tints[3]).toBeUndefined();
    for (const face of [0, 2]) {
      expect(tints[face]![3]).toBeCloseTo(0.32, 12);
      for (let i = 0; i < 3; i++) expect(tints[face]![i]).toBeCloseTo(DANGER[i]!, 12);
    }
  });

  it('lays later fills over earlier ones exactly as the flat painter does, whatever the paper', () => {
    // The moving set, then the flap under the pointer over it, then refused paper.
    const fills: SpatialFaceFill[] = [
      { faces: [0, 1, 2], color: ACCENT, mix: 0.3 },
      { faces: [1], color: ACCENT, mix: 0.5 },
      { faces: [1, 2], color: DANGER, mix: 0.32 },
    ];
    const tints = resolveSpatialFaceTints(fills, 3)!;
    for (const paper of [[1, 1, 1], [0.2, 0.4, 0.9], [0, 0, 0]] as Rgb[]) {
      for (let face = 0; face < 3; face++) {
        const expected = overlaid(paper, fills.filter((fill) => fill.faces.includes(face)));
        const got = mixed(paper, tints[face]!);
        for (let i = 0; i < 3; i++) expect(got[i]).toBeCloseTo(expected[i]!, 12);
      }
    }
  });

  it('counts a face named twice in one fill once, and clamps a mix past 1', () => {
    const twice = resolveSpatialFaceTints([{ faces: [0, 0], color: ACCENT, mix: 0.3 }], 1)!;
    expect(twice[0]![3]).toBeCloseTo(0.3, 12);
    const painted = resolveSpatialFaceTints([{ faces: [0], color: DANGER, mix: 7 }], 1)!;
    expect(painted[0]).toEqual([...DANGER, 1]);
  });
});
