import { describe, expect, it } from 'vitest';
import { flapOver } from '../../fold/video/foldMovingPaper.testSupport';
import type { PlanePoint } from '../player/recordedDiagram';
import { footingsOnPieces } from './markFootings';
import type { PaperPiece } from './picturedPaper';

const [STRIP, END] = [0, 1];
const box = (left: number, right: number, bottom = 0, top = 1): PlanePoint[] => [
  [left, bottom],
  [right, bottom],
  [right, top],
  [left, top],
];
/** A strip, x 0 to 0.6, with its end folded back over it as far as 0.2. */
const pieces: PaperPiece[] = [
  { panel: END, ring: box(0.2, 0.6) },
  { panel: STRIP, ring: box(0, 0.6) },
];
const footings = footingsOnPieces(flapOver(3), pieces, 1);
const line = (...points: PlanePoint[]) => footings({ points, isLine: true, near: 0.01 });
const panelOf = (foot: ReturnType<typeof line>[number]) =>
  foot && (foot.sheet[0] > 0.6 ? END : STRIP);

describe('what a mark is on', () => {
  it('is the layer in front, unless it is on the corner of another', () => {
    const on = (at: PlanePoint) => footings({ points: [at], isLine: false, near: 0 })[0]!;
    expect(panelOf(on([0.4, 0.5]))).toBe(END);
    expect(panelOf(on([0.1, 0.5]))).toBe(STRIP);
    expect(panelOf(on([0, 1]))).toBe(STRIP);
    expect(on([0.4, 0.5])!.at).toEqual([0.4, 0.5]);
    expect(on([0.4, 1.5])).toBeNull();
  });

  it('is, for a line along an edge, the paper that the edge is of', () => {
    // A little to the left of the end's own edge, where the strip under it shows.
    const [from, to] = line([0.195, 0.1], [0.195, 0.9]);
    expect([from, to].map(panelOf)).toEqual([END, END]);
    expect(from!.at).toEqual([0.2, expect.closeTo(0.1)]);
    expect(line([0.15, 0.1], [0.15, 0.9]).map(panelOf)).toEqual([STRIP, STRIP]);
  });

  it('is, for an end past the paper, what the line meets first', () => {
    const [from, to] = line([-0.3, 0.5], [0.9, 0.5]);
    expect([from, to].map(panelOf)).toEqual([STRIP, END]);
    expect(from!.at).toEqual([expect.closeTo(0), 0.5]);
    expect(to!.at).toEqual([expect.closeTo(0.6), 0.5]);
    expect(line([-0.3, 0.5], [-0.1, 0.5])).toEqual([null, null]);
  });
});
