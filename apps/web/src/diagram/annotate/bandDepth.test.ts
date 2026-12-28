import { describe, expect, it } from 'vitest';
import type { DiagramWhiteArrowWidth } from '../../lib/stepDiagram/diagramInk';
import {
  whiteArrowBand,
  whiteArrowSize,
  type WhiteArrowTail,
} from '../../lib/stepDiagram/stepDiagramGeometry';
import type { PicturePoint } from './annotationModel';
import { bandDepths } from './bandDepth';
import { INK_UNITS, mmInPictureUnits } from './canvasInk';
import type { FoldLine } from './edgeCover';
import { arrowDepths, type CoverOver, type MarkDepths } from './markDepth';
import { pictureCover } from './pictureFlaps';
import type { PictureFlap } from './pictureGeometry';

const rect = (x0: number, y0: number, x1: number, y1: number): PicturePoint[] => [
  [x0, y0],
  [x1, y0],
  [x1, y1],
  [x0, y1],
];
/** A flap painted `order`th, of one face for each ring. */
const flap = (order: number, ...rings: PicturePoint[][]): PictureFlap => ({
  faces: rings.map((ring) => pictureCover(ring, order)),
});
const band = (
  line: PicturePoint[],
  { width = 'regular', tail = 'square', ink = INK_UNITS }: Partial<Look> = {}
) => whiteArrowBand(line, whiteArrowSize(width, { ink }), tail)!;
interface Look {
  width: DiagramWhiteArrowWidth;
  tail: WhiteArrowTail;
  ink: number;
}
/** Straight across the page, 40 mm long; a regular arrow is 3.6 mm wide, and its head 8 mm wide and 4 mm long. */
const ACROSS: PicturePoint[] = [
  [0.1, 0.5],
  [0.9, 0.5],
];
const at = (x: number) => (x - 0.1) / 0.8;
const near = (share: number) => expect.closeTo(share, 6);
/** The paper over an arrow at some Depths. */
const paperOver = (depths: MarkDepths, at: Parameters<MarkDepths['covers']>[0]) => {
  const papers = depths.covers(at);
  expect(papers.length).toBeLessThan(2);
  return papers.flatMap(({ cover }) => cover);
};
/** Whether a point of the page is under it. */
const covers = (paper: CoverOver['cover'], [x, y]: PicturePoint) =>
  paper.some((ring) => {
    const sides = ring.map(([ax, ay], i) => {
      const [bx, by] = ring[(i + 1) % ring.length]!;
      return Math.sign((bx - ax) * (y - ay) - (by - ay) * (x - ax));
    });
    return !sides.includes(1) || !sides.includes(-1);
  });
const SHEET = flap(0, rect(0, 0, 1, 1));
/** A seeded generator (mulberry32): the same flaps on every run. */
function seeded(seed: number): () => number {
  let state = seed;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

describe('how deep a white or solid arrow goes at its tail and at its tip', () => {
  const MOVES = flap(0, rect(0, 0, 0.4, 1));
  const STAYS = flap(1, rect(0.5, 0.2, 1, 0.8));

  it('goes under a flap at its edge, all its width, and out from under the one its tail is on', () => {
    const depths = bandDepths(band(ACROSS), [MOVES, STAYS]);
    expect(depths.most).toEqual({ from: 1, to: 1 });
    expect(depths.hidden({})).toEqual({ stretches: [], head: false });
    expect(paperOver(depths, {})).toEqual([]);
    expect(depths.hidden({ to: 1 })).toEqual({
      stretches: [[near(at(0.5)), 1]],
      head: true,
      tip: near(at(0.5)),
    });
    const tip = paperOver(depths, { to: 1 });
    for (const y of [0.43, 0.5, 0.57]) {
      expect(covers(tip, [0.51, y])).toBe(true);
      expect(covers(tip, [0.49, y])).toBe(false);
    }
    expect(depths.hidden({ from: 1 })).toEqual({ stretches: [[0, near(at(0.4))]], head: false });
    const tail = paperOver(depths, { from: 1 });
    expect([covers(tail, [0.39, 0.5]), covers(tail, [0.6, 0.5])]).toEqual([true, false]);
  });

  it('takes the flaps a fold arrow there does, one at a time in the same order', () => {
    const random = seeded(37);
    const pick = (from: number, to: number) => from + Math.floor(random() * (to - from + 1));
    let deepest = 0;
    for (let round = 0; round < 300; round += 1) {
      // Strips across the arrow, none of their edges under its head, where only a wide one shows more.
      const flaps = Array.from({ length: pick(1, 4) }, (_, order) => {
        const start = pick(0, 14);
        return flap(
          order,
          rect(start / 20, 0, (random() < 0.4 ? 20 : pick(start + 1, 15)) / 20, 1)
        );
      });
      const folds =
        random() < 0.5
          ? [[[0.375, 0.1] as PicturePoint, [0.375, 0.9] as PicturePoint] as const]
          : [];
      const [wide, thin] = [
        bandDepths(band(ACROSS), flaps, { folds }),
        arrowDepths(ACROSS, flaps, { folds }),
      ];
      expect(wide.most).toEqual(thin.most);
      const { from, to } = thin.most;
      deepest = Math.max(deepest, from, to);
      for (let i = 0; i <= from; i += 1)
        for (let j = 0; j <= to; j += 1) {
          const [here, there] = [wide, thin].map((each) => each.hidden({ from: i, to: j }));
          expect(here!.head).toBe(there!.head);
          expect(here!.stretches).toEqual(there!.stretches.map((run) => run.map(near)));
        }
    }
    expect(deepest).toBeGreaterThan(2);
  });

  it('goes under both the flaps it is drawn up the seam of at one Depth', () => {
    const [left, right] = [flap(1, rect(0.1, 0.3, 0.5, 1)), flap(1, rect(0.5, 0.3, 0.9, 1))];
    const up: PicturePoint[] = [
      [0.5, 0.1],
      [0.5, 0.8],
    ];
    const depths = bandDepths(band(up), [SHEET, left, right]);
    expect(depths.most.to).toBe(1);
    expect(depths.hidden({ to: 1 }).stretches).toEqual([[near(2 / 7), 1]]);
    const under = paperOver(depths, { to: 1 });
    expect([0.46, 0.54].map((x) => covers(under, [x, 0.7]))).toEqual([true, true]);
    expect([0.46, 0.54].map((x) => covers(under, [x, 0.29]))).toEqual([false, false]);
    // One flap over the other is one more Depth.
    const over = flap(2, rect(0.5, 0.3, 0.9, 1));
    const under1 = flap(1, rect(0.1, 0.3, 0.6, 1));
    expect(bandDepths(band(up), [SHEET, under1, over]).most.to).toBe(2);
  });

  it('puts no more than a barb under a flap beside it, its tip in front', () => {
    const depths = bandDepths(band(ACROSS), [flap(0, rect(0, 0.54, 1, 1))]);
    expect(depths.most).toEqual({ from: 0, to: 1 });
    expect(depths.hidden({ to: 1 })).toEqual({ stretches: [], head: false });
    expect(covers(paperOver(depths, { to: 1 }), [0.83, 0.56])).toBe(true);
  });

  it('comes onto a flap over its edge where only a corner of its tail is on it', () => {
    // Its lower corner starts on the flap, and its middle comes onto it a millimetre and a half on.
    const slant = flap(0, [
      [0, 0.53],
      [0.3, 0.46],
      [1, 0.46],
      [1, 0.9],
      [0, 0.9],
    ]);
    const depths = bandDepths(band(ACROSS), [slant]);
    expect(depths.most).toEqual({ from: 0, to: 1 });
    expect(covers(paperOver(depths, { to: 1 }), [0.101, 0.534])).toBe(true);
  });

  it('leaves in front no scrap too small to count, beside what it goes under', () => {
    // Its lower barb’s point is a fifth of a millimetre over another flap.
    const barb = 0.5 + (24 / 2) * INK_UNITS;
    const next = flap(1, rect(0, barb - mmInPictureUnits(0.2), 1, 1));
    const depths = bandDepths(band(ACROSS), [flap(1, rect(0.5, 0, 1, barb - 0.004)), next]);
    expect(depths.most).toEqual({ from: 0, to: 1 });
    const point: PicturePoint = [0.9 - 12 * INK_UNITS + 0.0005, barb - 0.0008];
    const under = paperOver(depths, { to: 1 });
    expect([covers(under, point), covers(under, [0.3, barb])]).toEqual([true, false]);
  });

  it('goes under one that stops just short of a flap’s edge, past its end', () => {
    const short = flap(0, rect(0.9 + mmInPictureUnits(0.6), 0, 1.4, 1));
    const depths = bandDepths(band(ACROSS), [short]);
    expect(depths.most).toEqual({ from: 0, to: 1 });
    const under = depths.hidden({ to: 1 });
    expect(under).toMatchObject({ stretches: [], head: true });
    expect(under.tip).toBeCloseTo(1 + mmInPictureUnits(0.6) / 0.8, 6);
    expect(covers(paperOver(depths, { to: 1 }), [0.93, 0.5])).toBe(true);
    const far = flap(0, rect(0.9 + mmInPictureUnits(1.2), 0, 1.4, 1));
    expect(bandDepths(band(ACROSS), [far]).most.to).toBe(0);
  });
});

describe('a white or solid arrow cut in two at the fold line', () => {
  const fold = (from: PicturePoint, to: PicturePoint) => [from, to] as const;
  const cutBy = (folds: MarkFold[], line = ACROSS) => bandDepths(band(line), [SHEET], { folds });
  type MarkFold = ReturnType<typeof fold>;

  it('is cut along it, the tail’s side and the tip’s', () => {
    // Leaning 30° from square across, through the middle of the arrow.
    const lean = Math.tan(Math.PI / 6);
    const depths = cutBy([fold([0.5 - 0.4 * lean, 0.1], [0.5 + 0.4 * lean, 0.9])]);
    const [tail, tip] = [paperOver(depths, { from: 1 }), paperOver(depths, { to: 1 })];
    for (const y of [0.44, 0.5, 0.56]) {
      const x = 0.5 + (y - 0.5) * lean;
      expect([covers(tail, [x - 0.002, y]), covers(tail, [x + 0.002, y])]).toEqual([true, false]);
      expect([covers(tip, [x - 0.002, y]), covers(tip, [x + 0.002, y])]).toEqual([false, true]);
    }
  });

  it('is cut square across where that runs nearly in line with it, and in its middle with none', () => {
    for (const folds of [[fold([0.1, 0.42], [0.9, 0.58])], []]) {
      const tip = paperOver(cutBy(folds), { to: 1 });
      for (const y of [0.45, 0.55])
        expect([covers(tip, [0.498, y]), covers(tip, [0.502, y])]).toEqual([false, true]);
    }
  });

  it('is under the paper to its end where it bends back over the fold line', () => {
    // Over the fold line and back down past it, its two legs 20 mm apart.
    const legs: PicturePoint[] = [
      [0.3, 0.8],
      [0.3, 0.3],
      [0.7, 0.3],
      [0.7, 0.9],
    ];
    const depths = cutBy([fold([0.2, 0.5], [0.4, 0.5])], legs);
    expect(depths.hidden({ to: 1 }).stretches).toEqual([[near(0.3 / 1.5), 1]]);
    const under = paperOver(depths, { to: 1 });
    expect([covers(under, [0.3, 0.45]), covers(under, [0.7, 0.8])]).toEqual([true, true]);
    expect(covers(under, [0.3, 0.6])).toBe(false);
  });

  it('has its whole head past it when it is left out there, and no paper over that', () => {
    const depths = cutBy([fold([0.4, 0.1], [0.4, 0.9])]);
    expect(depths.hidden({ to: 1, hidden: true })).toEqual({
      stretches: [[near(at(0.4)), 1]],
      head: true,
      tip: near(at(0.4)),
    });
    expect(paperOver(depths, { to: 1, hidden: true })).toEqual([]);
    expect(paperOver(depths, { to: 1 })).not.toEqual([]);
    // Its tail left out is cut at the fold line still.
    expect(covers(paperOver(depths, { from: 1, hidden: true }), [0.39, 0.5])).toBe(true);
  });
});

describe('the paper over a white or solid arrow', () => {
  const FLAP = flap(1, rect(0.5, 0.2, 1, 0.5), rect(0.5, 0.5, 1, 0.8));

  /** The box a ring of the paper takes. */
  const boxOf = (ring: readonly PicturePoint[]) => pictureCover(ring, 0).box;

  it('is a flap’s faces as far as they lie near it, reaching to the outside of the line the edge it goes under is drawn in', () => {
    const edge = 0.003;
    const left = (depths: MarkDepths) =>
      Math.min(...paperOver(depths, { to: 1 }).map((ring) => boxOf(ring)[0]));
    expect(left(bandDepths(band(ACROSS), [FLAP]))).toBeCloseTo(0.5, 9);
    expect(left(bandDepths(band(ACROSS), [FLAP], { edge }))).toBeCloseTo(0.5 - edge, 9);
    const paper = paperOver(bandDepths(band(ACROSS), [FLAP], { edge }), { to: 1 });
    // Over the crease between its two faces too: they reach into each other.
    expect(paper).toHaveLength(2);
    expect(paper.map(boxOf).filter(([, y0, , y1]) => y0 < 0.5 && y1 > 0.5)).toHaveLength(2);
    // And no further than an arrow of any size on it can reach.
    expect(Math.min(...paper.map((ring) => boxOf(ring)[1]))).toBeGreaterThan(0.35);
  });

  it('is not over the end of an arrow in front of the flap both its ends are on', () => {
    // Off the flap to its left and back onto it.
    const back: PicturePoint[] = [
      [0.8, 0.3],
      [0.3, 0.3],
      [0.3, 0.7],
      [0.8, 0.7],
    ];
    const depths = bandDepths(band(back, { width: 'narrow' }), [flap(1, rect(0.5, 0.1, 1, 0.9))]);
    expect(depths.most).toEqual({ from: 1, to: 1 });
    const tip = paperOver(depths, { to: 1 });
    expect([covers(tip, [0.7, 0.7]), covers(tip, [0.7, 0.3])]).toEqual([true, false]);
    const tail = paperOver(depths, { from: 1 });
    expect([covers(tail, [0.7, 0.7]), covers(tail, [0.7, 0.3])]).toEqual([false, true]);
  });

  it('is where a page draws the arrow, through the flaps the canvas takes it under', () => {
    const page = band(ACROSS, { ink: INK_UNITS / 3 });
    const [there, here] = [
      bandDepths(band(ACROSS), [FLAP]),
      bandDepths(band(ACROSS), [FLAP], { drawn: page }),
    ];
    expect(here.most).toEqual(there.most);
    expect(here.hidden({ to: 1 }).stretches).toEqual([[near(at(0.5)), 1]]);
    // Near the smaller arrow only.
    const top = (depths: MarkDepths) =>
      Math.min(...paperOver(depths, { to: 1 }).map((ring) => boxOf(ring)[1]));
    expect(top(here)).toBeGreaterThan(top(there));
  });
});

describe('the part of a white or solid arrow some paper can hide', () => {
  const FLAP = flap(1, rect(0.5, 0.1, 1.5, 0.9));
  /** Off the flap to its left, down, and back to it as far as `x`: its legs 20 mm apart. */
  const back = (x: number) =>
    band(
      [
        [0.8, 0.3],
        [0.3, 0.3],
        [0.3, 0.7],
        [x, 0.7],
      ],
      { width: 'narrow' }
    );
  const partsAt = (depths: MarkDepths, at: Parameters<MarkDepths['covers']>[0]) =>
    depths.covers(at).map(({ part }) => part);

  it('is all of it where no other of its ends is on the same flap', () => {
    const depths = bandDepths(band(ACROSS), [
      flap(0, rect(0, 0, 0.4, 1)),
      flap(1, rect(0.5, 0.2, 1, 0.8)),
    ]);
    expect(partsAt(depths, { from: 1 })).toEqual([[0, 1]]);
    expect(partsAt(depths, { to: 1 })).toEqual([[0, 1]]);
    // Each end under its own flap, and its own paper.
    expect(partsAt(depths, { from: 1, to: 1 })).toEqual([
      [0, 1],
      [0, 1],
    ]);
  });

  it('is up to half way to the end of it that is in front of the same flap', () => {
    // Of 1.4 of it, 0.3 at either end is on the flap.
    const depths = bandDepths(back(0.8), [FLAP]);
    const half = near(0.5);
    expect(partsAt(depths, { to: 1 })).toEqual([[half, 1]]);
    expect(partsAt(depths, { from: 1 })).toEqual([[0, half]]);
    const [tail, tip] = depths.covers({ from: 1, to: 1 });
    expect([tail!.part, tip!.part]).toEqual([
      [0, half],
      [half, 1],
    ]);
    // Each the paper over its own end, not the other's.
    const ends: PicturePoint[] = [
      [0.7, 0.3],
      [0.7, 0.7],
    ];
    expect(ends.map((end) => covers(tail!.cover, end))).toEqual([true, false]);
    expect(ends.map((end) => covers(tip!.cover, end))).toEqual([false, true]);
  });

  it('leaves in front a tip that only comes up to the flap its tail is under', () => {
    const [on, long] = [0.3, 0.5 + 0.4 + 0.2 - mmInPictureUnits(0.6)];
    const depths = bandDepths(back(0.5 - mmInPictureUnits(0.6)), [FLAP]);
    expect(depths.most).toEqual({ from: 1, to: 1 });
    const half = near((on + long) / 2 / long);
    expect(partsAt(depths, { from: 1 })).toEqual([[0, half]]);
    expect(partsAt(depths, { to: 1 })).toEqual([[half, 1]]);
  });

  it('ends past the line round its paper where it is cut in two over one flap', () => {
    const [edge, pen] = [0.002, 0.003];
    const at = (folds: Parameters<typeof bandDepths>[2] = {}) =>
      bandDepths(band(ACROSS), [SHEET], { edge, pen, ...folds });
    const clear = (edge + pen) / 0.8;
    expect(partsAt(at(), { to: 1 })).toEqual([[near(0.5 - clear), 1]]);
    expect(partsAt(at(), { from: 1 })).toEqual([[0, near(0.5 + clear)]]);
    // As far on as a fold line that leans 45° is in crossing it, on a thicker line of its own.
    const line = 0.004;
    const fold: FoldLine = [[0.3, 0.3], [0.7, 0.7], line];
    const wide = whiteArrowSize('regular', { ink: INK_UNITS }).headWidth / 2;
    const [[from]] = partsAt(at({ folds: [fold] }), { to: 1 }) as [[number, number]];
    expect(from).toBeCloseTo(0.5 - (halfAtMiddle() + line + pen) / 0.8, 6);
    expect(from).toBeGreaterThan(0.5 - (wide + line + pen) / 0.8);
  });
});

/** Half the width of a regular arrow's shaft. */
function halfAtMiddle(): number {
  return whiteArrowSize('regular', { ink: INK_UNITS }).neck / 2;
}
