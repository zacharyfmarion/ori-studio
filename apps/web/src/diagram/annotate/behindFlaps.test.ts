import { describe, expect, it } from 'vitest';
import type { PicturePoint } from './annotationModel';
import {
  facesAt,
  facesOver,
  hiddenArcs,
  hiddenStretches,
  shareUnder,
  tipLoopHiddenStretches,
  tuckHiddenStretches,
} from './behindFlaps';
import { ANNOTATION_INK_MM } from './canvasInk';
import type { PictureCover, PictureLayers } from './pictureGeometry';

/** A face, painted `order`th, its box from its ring. */
function face(ring: PicturePoint[], order: number): PictureCover {
  const xs = ring.map(([x]) => x);
  const ys = ring.map(([, y]) => y);
  return { ring, order, box: [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)] };
}

const square = (x0: number, y0: number, x1: number, y1: number, order: number) =>
  face(
    [
      [x0, y0],
      [x1, y0],
      [x1, y1],
      [x0, y1],
    ],
    order
  );

/**
 * The base (0), a flap folded over it (1), a smaller flap over that and past
 * it (2), and a face apart from both (3): painted back to front.
 */
const BASE = square(0, 0, 1, 1, 0);
const FLAP = square(0.2, 0.2, 0.6, 0.6, 1);
const OVER = square(0.5, 0.3, 0.8, 0.5, 2);
const APART = square(0.7, 0.7, 0.9, 0.9, 3);
const layers = (...covers: PictureCover[]): PictureLayers => ({ orders: [], covers });
const LAYERS = layers(BASE, FLAP, OVER, APART);

describe('the faces at a point', () => {
  it('are the faces it is inside, the top first; on a rim, not that face, unless rims count', () => {
    expect(facesAt(LAYERS, [0.3, 0.3])).toEqual([FLAP, BASE]);
    expect(facesAt(LAYERS, [0.55, 0.4])).toEqual([OVER, FLAP, BASE]);
    expect(facesAt(LAYERS, [0.2, 0.3])).toEqual([BASE]);
    expect(facesAt(LAYERS, [0.2, 0.3], true)).toEqual([FLAP, BASE]);
    expect(facesAt(LAYERS, [1.5, 0.5])).toEqual([]);
  });
});

describe('the faces over a face', () => {
  it('are those painted after it and overlapping it, and those over them in turn', () => {
    expect(facesOver(LAYERS, [FLAP])).toEqual([FLAP, OVER]);
    // Over the smaller flap but not the first: over it all the same.
    const top = square(0.7, 0.35, 0.95, 0.45, 4);
    expect(facesOver(layers(BASE, FLAP, OVER, APART, top), [FLAP])).toEqual([FLAP, OVER, top]);
    // The base: everything painted after it lies on it.
    expect(new Set(facesOver(LAYERS, [BASE]))).toEqual(new Set([BASE, FLAP, OVER, APART]));
  });

  it('count a face laid exactly on another, or along a shared side and past it, and never one beside it', () => {
    const stacked = square(0.2, 0.2, 0.6, 0.6, 5);
    expect(facesOver(layers(FLAP, stacked), [FLAP])).toEqual([FLAP, stacked]);
    // Along the same two lines, half over it: no side crosses another, no corner is inside.
    const left = square(0, 0, 2, 2, 0);
    const right = square(1, 0, 3, 2, 1);
    expect(facesOver(layers(left, right), [left])).toEqual([left, right]);
    // Beside it, sharing a side: not over it.
    const beside = square(0.6, 0.2, 1, 0.6, 6);
    expect(facesOver(layers(FLAP, beside), [FLAP])).toEqual([FLAP]);
  });
});

describe('a mark behind a flap', () => {
  const line: PicturePoint[] = [
    [0.3, 0.4],
    [0.95, 0.4],
  ];

  it('is dotted from its end until it comes out from under the flap and every face over it', () => {
    // Under the flap to x 0.6, under the face over it on to 0.8.
    const [[start, end]] = hiddenStretches(line, { from: 1 }, LAYERS) as [
      readonly [number, number],
    ];
    expect(start).toBe(0);
    expect(end).toBeCloseTo(0.5 / 0.65, 12);
    // Two layers down, under the base too: dotted to its end.
    expect(hiddenStretches(line, { from: 2 }, LAYERS)).toEqual([[0, 1]]);
  });

  it('stays solid once it is out, though it crosses the flap again in front', () => {
    const crimp: PicturePoint[] = [
      [0.3, 0.25],
      [0.9, 0.25],
      [0.9, 0.22],
      [0.3, 0.22],
    ];
    expect(shareUnder(crimp, facesOver(LAYERS, [FLAP]))).toBeCloseTo(0.3 / 1.23, 12);
  });

  it('is dotted from its tip back, from both ends as two stretches, and not at all from an end on no face', () => {
    const across: PicturePoint[] = [
      [0.3, 0.4],
      [0.9, 0.8],
    ];
    // Its tip on the rim of the face apart from the rest, read a hair inside:
    // dotted back to where it comes out, through that face's bottom side (y 0.7).
    const [[start, end]] = hiddenStretches(across, { to: 1 }, LAYERS) as [
      readonly [number, number],
    ];
    expect(end).toBe(1);
    expect(start).toBeCloseTo((0.7 - 0.4) / 0.4, 12);
    expect(hiddenStretches(across, { from: 1, to: 1 }, LAYERS)).toHaveLength(2);
    expect(
      hiddenStretches(
        [
          [1.5, 0.4],
          [0.95, 0.4],
        ],
        { from: 1 },
        LAYERS
      )
    ).toEqual([]);
  });

  it('reads an end on a corner in the face the mark goes into', () => {
    // From the flap's corner, into it: under the flap.
    const into: PicturePoint[] = [
      [0.2, 0.2],
      [0.4, 0.4],
    ];
    expect(hiddenStretches(into, { from: 1 }, LAYERS)).toEqual([[0, 1]]);
    // From the same corner, away from it: under nothing but the base, which is the top there.
    const away: PicturePoint[] = [
      [0.2, 0.2],
      [0.1, 0.1],
    ];
    expect(hiddenStretches(away, { from: 1 }, LAYERS)).toEqual([[0, 1]]);
    expect(hiddenStretches(away, { from: 1 }, layers(FLAP))).toEqual([]);
  });

  it('reads an end snapped just outside the face it goes into as under it', () => {
    // A crease's end on the flap's side, stored a rounding step (1e-5) outside it.
    const rounded: PicturePoint[] = [
      [0.2 - 1e-5, 0.25],
      [0.45, 0.25],
    ];
    expect(hiddenStretches(rounded, { from: 1 }, LAYERS)).toEqual([[0, 1]]);
    // A corner of a face in another layer, a spread's step outside, still inside the hair the end is read at.
    const spread: PicturePoint[] = [
      [0.2 - 1.2e-4, 0.25],
      [0.45, 0.25],
    ];
    expect(hiddenStretches(spread, { from: 1 }, LAYERS)).toEqual([[0, 1]]);
    // From its tip back, the same.
    expect(hiddenStretches([...rounded].reverse(), { to: 1 }, LAYERS)).toEqual([[0, 1]]);
  });

  it('passes from one face over its end to the next across the rounding between them, and comes out in a gap', () => {
    const line: PicturePoint[] = [
      [0.3, 0.4],
      [1, 0.4],
    ];
    const left = square(0.2, 0.2, 0.6, 0.6, 1);
    // Their shared side stored a rounding step apart: under both, out past the second, at x 0.9.
    expect(shareUnder(line, [left, square(0.6 + 2e-5, 0.2, 0.9, 0.6, 2)])).toBeCloseTo(
      0.6 / 0.7,
      12
    );
    // Paper apart: out at the first one's side.
    expect(shareUnder(line, [left, square(0.62, 0.2, 0.9, 0.6, 2)])).toBeCloseTo(0.3 / 0.7, 12);
  });
});

describe('a tip loop behind the paper', () => {
  /**
   * A flap whose tip, at the top, folds behind down the page onto paper that
   * stays still: one face in the picture before the fold, either side of the
   * fold line, over a strip of paper apart below it.
   */
  const FLAP_FACE = square(0.3, 0, 0.7, 0.6, 1);
  const STRIP = square(0.3, 0.7, 0.7, 0.8, 2);
  const TIP_LAYERS = layers(FLAP_FACE, STRIP);
  /** Its centreline: out past the tip, round, and on down to the head. */
  const loop = (head: PicturePoint): PicturePoint[] => [
    [0.5, 0],
    [0.5, -0.05],
    [0.45, -0.05],
    [0.45, 0.02],
    head,
  ];
  const along = (line: PicturePoint[], [x, y]: PicturePoint) => {
    // How far along the line's last run a point on it is, as a share of the whole line.
    let walked = 0;
    for (let i = 0; i + 1 < line.length - 1; i += 1)
      walked += Math.hypot(line[i + 1]![0] - line[i]![0], line[i + 1]![1] - line[i]![1]);
    const before = line[line.length - 2]!;
    const total = walked + Math.hypot(line.at(-1)![0] - before[0], line.at(-1)![1] - before[1]);
    return (walked + Math.hypot(x - before[0], y - before[1])) / total;
  };

  it('is dotted from the fold line to its head where the head lands on the paper, not back over the tip', () => {
    const line = loop([0.5, 0.5]);
    // The fold line: square to the chord through its middle, y 0.25 — the face over the head runs on past it.
    const crossing: PicturePoint = [0.45 + (0.05 * (0.25 - 0.02)) / 0.48, 0.25];
    const [[start, end], ...rest] = tipLoopHiddenStretches(line, { to: 1 }, TIP_LAYERS);
    expect(rest).toEqual([]);
    expect(start).toBeCloseTo(along(line, crossing), 9);
    expect(end).toBe(1);
    // As any mark, it is dotted back from its head until it comes out from under the face over it: over the tip.
    expect(hiddenStretches(line, { to: 1 }, TIP_LAYERS)[0]![0]).toBeLessThan(start - 0.1);
  });

  it('is dotted over every piece of the paper past the fold line, and solid across a gap and past the paper', () => {
    const line = loop([0.5, 0.95]);
    const stretches = tipLoopHiddenStretches(line, { to: 2 }, TIP_LAYERS);
    // Over the flap's face from the fold line (y 0.475) to its edge (0.6), then over the strip (0.7 to 0.8).
    expect(stretches).toHaveLength(2);
    const y = (share: number) => {
      const before = line[line.length - 2]!;
      const head = line.at(-1)!;
      const lastStart = along(line, before);
      const t = (share - lastStart) / (1 - lastStart);
      return before[1] + (head[1] - before[1]) * t;
    };
    expect(y(stretches[0]![0])).toBeCloseTo(0.475, 9);
    expect(y(stretches[0]![1])).toBeCloseTo(0.6, 9);
    expect(y(stretches[1]![0])).toBeCloseTo(0.7, 9);
    expect(y(stretches[1]![1])).toBeCloseTo(0.8, 9);
  });

  it('keeps its tail’s stretch as any mark’s, and has none past the fold line where its head lands in front', () => {
    const line = loop([0.5, 0.5]);
    const over = square(0.4, -0.1, 0.6, 0.1, 3);
    const covered = layers(FLAP_FACE, STRIP, over);
    const [first] = tipLoopHiddenStretches(line, { from: 1 }, covered);
    expect(first![0]).toBe(0);
    expect(tipLoopHiddenStretches(line, { from: 1 }, covered)).toEqual(
      hiddenStretches(line, { from: 1 }, covered)
    );
    expect(tipLoopHiddenStretches(line, {}, TIP_LAYERS)).toEqual([]);
  });
});

describe('a tuck’s arrow over its pocket', () => {
  /** Straight across, 0.8 long: a share of it is a tenth of a unit for every 0.08. */
  const LINE: PicturePoint[] = [
    [0.1, 0.5],
    [0.9, 0.5],
  ];
  const ring = (x0: number, y0: number, x1: number, y1: number): PicturePoint[] => [
    [x0, y0],
    [x1, y0],
    [x1, y1],
    [x0, y1],
  ];
  const NONE = layers();

  it('is solid until it passes under the edge of the paper the flap is tucked under, dotted from there to its head', () => {
    const stretches = tuckHiddenStretches(LINE, { to: 1 }, [ring(0.6, 0.3, 1, 0.7)], NONE, 0);
    expect(stretches).toHaveLength(1);
    expect(stretches[0]![0]).toBeCloseTo(0.625, 9);
    expect(stretches[0]![1]).toBe(1);
  });

  it('is dotted wherever it runs over the pocket, and solid across the flap that lies on top', () => {
    const stretches = tuckHiddenStretches(
      LINE,
      { to: 1 },
      [ring(0.3, 0.3, 0.4, 0.7), ring(0.7, 0.3, 1, 0.7)],
      NONE,
      0
    );
    expect(stretches.map(([a, b]) => [a.toFixed(4), b.toFixed(4)])).toEqual([
      ['0.2500', '0.3750'],
      ['0.7500', '1.0000'],
    ]);
  });

  /** The ink, in picture units, a head's run (6 mm as printed) of `run` units is drawn at. */
  const runOf = (run: number) => (run / 6) * ANNOTATION_INK_MM;

  it('goes in at its head where it lands on the pocket’s edge, never more than half of it', () => {
    // Its head on the pocket's edge: only its head's run, a tenth of it.
    const stretches = tuckHiddenStretches(
      LINE,
      { to: 1 },
      [ring(0.9, 0.3, 1.2, 0.7)],
      NONE,
      runOf(0.08)
    );
    expect(stretches).toHaveLength(1);
    expect(stretches[0]![0]).toBeCloseTo(0.9, 9);
    expect(stretches[0]![1]).toBe(1);
    // A run longer than the way it is dotted over the pocket takes the stretch back further.
    expect(
      tuckHiddenStretches(LINE, { to: 1 }, [ring(0.85, 0.3, 1, 0.7)], NONE, runOf(0.16))
    ).toEqual([[expect.closeTo(0.8, 9), 1]]);
    // A run longer than the arrow: half of it.
    expect(tuckHiddenStretches(LINE, { to: 1 }, [ring(0.85, 0.3, 1, 0.7)], NONE, runOf(5))).toEqual(
      [[0.5, 1]]
    );
  });

  it('dots its head’s run only where its head lands in the pocket or within a millimetre of its rim', () => {
    // A millimetre as printed is 0.08 / 6 units: three quarters of one off the rim, the head still goes in.
    expect(
      tuckHiddenStretches(LINE, { to: 1 }, [ring(0.91, 0.3, 1.2, 0.7)], NONE, runOf(0.08))
    ).toEqual([[expect.closeTo(0.9, 9), 1]]);
    // Farther off, beside its pocket, or with no paper over it at all: no run, nothing over the pocket dotted.
    for (const pocket of [ring(0.92, 0.3, 1.2, 0.7), ring(0.3, 0.6, 0.5, 0.9)]) {
      expect(tuckHiddenStretches(LINE, { to: 1 }, [pocket], NONE, runOf(0.08))).toEqual([]);
    }
    // Off its pocket, an arrow that crosses one is still dotted over it, and only there.
    const crossed = tuckHiddenStretches(
      LINE,
      { to: 1 },
      [ring(0.3, 0.3, 0.4, 0.7)],
      NONE,
      runOf(0.08)
    );
    expect(crossed.map(([a, b]) => [a.toFixed(4), b.toFixed(4)])).toEqual([['0.2500', '0.3750']]);
  });

  it('goes under only at its pocket’s rim without its head’s run, as an arrow whose stretches behind are left out', () => {
    const noRun = { headRun: false };
    // Its head 0.05 in: behind from the rim, not from where a run back from its head would start.
    expect(
      tuckHiddenStretches(LINE, { to: 1 }, [ring(0.85, 0.3, 1, 0.7)], NONE, runOf(0.16), noRun)
    ).toEqual([[expect.closeTo(0.9375, 9), 1]]);
    // Its head on the rim or a hair off it: nothing of it behind, though its run would be.
    for (const pocket of [ring(0.9, 0.3, 1.2, 0.7), ring(0.91, 0.3, 1.2, 0.7)]) {
      expect(tuckHiddenStretches(LINE, { to: 1 }, [pocket], NONE, runOf(0.08))).toHaveLength(1);
      expect(tuckHiddenStretches(LINE, { to: 1 }, [pocket], NONE, runOf(0.08), noRun)).toEqual([]);
    }
  });

  it('is one dotted stretch where two of its stretches are nearer than a millimetre and a half as printed', () => {
    // A millimetre is 0.08 / 6 units: 0.005 apart, one stretch; 0.03 apart, two.
    const near = tuckHiddenStretches(
      LINE,
      { to: 1 },
      [ring(0.3, 0.3, 0.4, 0.7), ring(0.405, 0.3, 1, 0.7)],
      NONE,
      runOf(0.08)
    );
    expect(near.map(([a, b]) => [a.toFixed(4), b.toFixed(4)])).toEqual([['0.2500', '1.0000']]);
    const apart = tuckHiddenStretches(
      LINE,
      { to: 1 },
      [ring(0.3, 0.3, 0.4, 0.7), ring(0.43, 0.3, 1, 0.7)],
      NONE,
      runOf(0.08)
    );
    expect(apart.map(([a, b]) => [a.toFixed(4), b.toFixed(4)])).toEqual([
      ['0.2500', '0.3750'],
      ['0.4125', '1.0000'],
    ]);
    // Its tail's stretch and the pocket's join the same way.
    const tail = layers(square(0, 0.4, 0.3, 0.6, 1));
    expect(
      tuckHiddenStretches(LINE, { from: 1, to: 1 }, [ring(0.305, 0.3, 1, 0.7)], tail, runOf(0.08))
    ).toEqual([[0, 1]]);
  });

  it('keeps its tail’s stretch as any mark’s', () => {
    const over = layers(square(0, 0.4, 0.3, 0.6, 1));
    const pocket = [ring(0.6, 0.3, 1, 0.7)];
    const stretches = tuckHiddenStretches(LINE, { from: 1, to: 1 }, pocket, over, 0);
    expect(stretches[0]).toEqual(hiddenStretches(LINE, { from: 1 }, over)[0]);
    expect(stretches[0]![1]).toBeCloseTo(0.25, 9);
    expect(stretches).toHaveLength(2);
  });
});

describe('a circle behind a flap', () => {
  it('is dotted along the arcs under the faces over its centre, its centre on a corner on each face that meets there', () => {
    // On the flap's corner: the quarter of its ring up and to the left, as the page turns clockwise from the right.
    const [[start, end]] = hiddenArcs([0.6, 0.6], 0.05, 1, LAYERS) as [readonly [number, number]];
    expect(start).toBeCloseTo(0.5, 2);
    expect(end).toBeCloseTo(0.75, 2);
    // On no face: nothing over it.
    expect(hiddenArcs([1.5, 0.5], 0.05, 1, LAYERS)).toEqual([]);
  });
});
