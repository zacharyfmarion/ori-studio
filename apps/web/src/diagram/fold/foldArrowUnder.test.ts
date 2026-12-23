import { describe, expect, it } from 'vitest';
import { arrowPolyline } from '../annotate/annotationHit';
import { ARROW_BEND, type PicturePoint } from '../annotate/annotationModel';
import { CANVAS_SIZES, underPaper } from '../annotate/markUnder';
import { pictureCover } from '../annotate/pictureFlaps';
import type { PictureLayers } from '../annotate/pictureGeometry';
import { withDepths, type FoldMark } from './foldArrowUnder';

const rect = (x0: number, y0: number, x1: number, y1: number): PicturePoint[] => [
  [x0, y0],
  [x1, y0],
  [x1, y1],
  [x0, y1],
];
/** A sheet a unit square, and a flap on the right of it. */
const SHEET = rect(0, 0, 1, 1);
const FLAP = rect(0.6, 0.3, 0.9, 0.7);
const FOLDED: PictureLayers = {
  orders: [],
  covers: [pictureCover(SHEET, 0), pictureCover(FLAP, 1)],
};

const arrow = (from: PicturePoint, to: PicturePoint, rest: Partial<FoldMark> = {}): FoldMark => ({
  id: 'a-1',
  kind: 'valley-arrow',
  from,
  to,
  bend: 0.02,
  ...rest,
});
/** The mark as the import leaves it, among the step's `others`. */
const settled = (
  mark: FoldMark,
  { layers = FOLDED, others = [] }: { layers?: PictureLayers | null; others?: FoldMark[] } = {}
) => withDepths([mark, ...others], layers)[0]!;
/** The one stretch of the mark that is under the paper at the Depths it is given, and where on the picture it starts. */
function under(mark: FoldMark, others: FoldMark[] = []) {
  const drawn = settled(mark, { others });
  const { stretches } = underPaper(drawn, {
    layers: FOLDED,
    marks: [drawn, ...others],
    ...CANVAS_SIZES,
  })!;
  expect(stretches).toHaveLength(1);
  const [start, end] = stretches[0]!;
  return { start, end, from: pointAlong(arrowPolyline(drawn), start) };
}

function pointAlong(line: readonly PicturePoint[], share: number): PicturePoint {
  const runs = line.slice(1).map(([x, y], i) => Math.hypot(x - line[i]![0], y - line[i]![1]));
  let left = share * runs.reduce((sum, run) => sum + run, 0);
  for (const [i, run] of runs.entries()) {
    const [a, b] = [line[i]!, line[i + 1]!];
    if (left <= run)
      return [a[0] + ((b[0] - a[0]) * left) / run, a[1] + ((b[1] - a[1]) * left) / run];
    left -= run;
  }
  return line[line.length - 1]!;
}

describe('the Depths a step’s own marks are given', () => {
  it('leaves a mark in front as it was laid, and takes what the import laid it by off every mark', () => {
    const front = arrow([0.1, 0.5], [0.7, 0.5]);
    expect(settled(front)).toEqual(front);
    expect(settled({ ...front, behind: { to: 1 }, pocket: [FLAP] })).toEqual({
      ...front,
      under: { to: 1 },
    });
  });

  it('puts an end under as many flaps as the fold takes it behind, and leaves the other in front', () => {
    const way: [PicturePoint, PicturePoint] = [
      [0.1, 0.5],
      [0.7, 0.5],
    ];
    expect(settled(arrow(...way, { behind: { to: 1 } })).under).toEqual({ to: 1 });
    // Behind the sheet too, on which it starts: from the fold line, not from its tail.
    expect(settled(arrow(...way, { behind: { to: 2 } })).under).toEqual({ to: 2 });
    expect(under(arrow(...way, { behind: { to: 2 } })).start).toBeCloseTo(0.5, 6);
    const [from, to] = way;
    expect(settled(arrow(to, from, { behind: { from: 1 } })).under).toEqual({ from: 1 });
    expect(settled(arrow(to, from, { behind: { from: 2 } })).under).toEqual({ from: 2 });
  });

  it('gives each end its own, from one pocket into another', () => {
    const left = rect(0.05, 0.3, 0.3, 0.7);
    const layers = { ...FOLDED, covers: [...FOLDED.covers, pictureCover(left, 2)] };
    const mark = arrow([0.2, 0.5], [0.8, 0.5], { behind: { from: 1, to: 1 } });
    expect(settled(mark, { layers }).under).toEqual({ from: 1, to: 1 });
  });

  it('reads nothing at the far end of a fold and unfold, whose paper has come back', () => {
    // Its tail under the sheet it runs across: a valley fold’s tip lies in front, past the fold line.
    const behind = { from: 1 };
    const across: [PicturePoint, PicturePoint] = [
      [0.1, 0.2],
      [0.5, 0.2],
    ];
    expect(settled(arrow(...across, { behind })).under).toEqual({ from: 1 });
    const both = settled(arrow(...across, { kind: 'fold-unfold-arrow', behind }));
    expect(both.under).toEqual({ from: 1, to: 1 });
  });

  /** A tip on the sheet's top edge folded behind along y = 0.65, to where it lands past the sheet's bottom. */
  const loop = arrow([0.3, 0], [0.3, 1.3], {
    kind: 'mountain-arrow',
    hook: 'tip',
    bend: ARROW_BEND,
    behind: { to: 1 },
  });
  const foldLine: FoldMark = { id: 'l-1', kind: 'mountain-line', from: [0, 0.65], to: [1, 0.65] };

  it('runs a tip loop behind the paper from where it comes back onto it, and out again past it', () => {
    expect(settled(loop, { others: [foldLine] }).under).toEqual({ to: 1 });
    const { start, end, from } = under(loop, [foldLine]);
    // Back over the sheet's top edge, which its tail stands on.
    expect(start).toBeGreaterThan(0.1);
    expect(from[1]).toBeCloseTo(0, 3);
    expect(end).toBeLessThan(0.9);
  });

  it('takes a tuck’s head under its pocket’s edge, where it stops just short of it too', () => {
    const into = arrow([0.1, 0.5], [0.7, 0.5], { behind: { to: 1 }, pocket: [FLAP] });
    expect(under(into).from[0]).toBeCloseTo(0.6, 3);
    // Half a millimetre short of the flap: only its head goes in.
    const short = arrow([0.1, 0.5], [0.59, 0.5], { behind: { to: 1 }, pocket: [FLAP] });
    expect(settled(short).under).toEqual({ to: 1 });
    expect(under(short)).toMatchObject({ start: 1, end: 1 });
    // Well short of it, it goes under nothing: not under the sheet it lies on.
    const off = arrow([0.1, 0.5], [0.5, 0.5], { behind: { to: 1 }, pocket: [FLAP] });
    expect(settled(off)).not.toHaveProperty('under');
  });

  it('leaves out a mountain arrow looped round an edge from where it goes under, and dots every other', () => {
    // Up over the sheet’s top edge and back, its tail on the sheet and its tip under it.
    const u = arrow([0.34, 0.02], [0.42, 0.014], {
      kind: 'mountain-arrow',
      hook: true,
      bend: ARROW_BEND,
      behind: { to: 1 },
      pocket: [SHEET],
    });
    expect(settled(u).under).toEqual({ to: 1, hidden: true });
    const { from, end } = under(u);
    expect(from[1]).toBeCloseTo(0, 3);
    expect(end).toBe(1);
    expect(settled(loop, { others: [foldLine] }).under).not.toHaveProperty('hidden');
  });

  it('counts the flaps over a circled point', () => {
    const circle: FoldMark = { id: 'c-1', kind: 'circle', from: [0.7, 0.5], to: [0.7, 0.5] };
    expect(settled(circle)).toEqual(circle);
    expect(settled({ ...circle, behind: { from: 1 } }).under).toEqual({ from: 1 });
    expect(settled({ ...circle, behind: { from: 2 } }).under).toEqual({ from: 1 });
  });

  it('puts every mark in front on a picture that knows no flaps', () => {
    const mark = arrow([0.1, 0.5], [0.7, 0.5]);
    const laid = { ...mark, behind: { to: 1 }, pocket: [FLAP] };
    expect(settled(laid, { layers: null })).toEqual(mark);
  });
});
