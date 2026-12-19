import { describe, expect, it } from 'vitest';
import type { PicturePoint } from './annotationModel';
import {
  axiomGuide,
  axiomPick,
  axiomStep,
  axiomUnpick,
  axiomWants,
  axiomWould,
  isAxiomLineMode,
  lineOntoLine,
  NO_AXIOM_PICKS,
  perpendicularThrough,
  pointOntoPointLine,
  withFirstEnd,
  type AxiomInput,
  type AxiomPicks,
  type PaperLine,
  type PlacedEnd,
} from './axiomLine';
import type { GuideLine } from './pictureGeometry';

type Pt = PicturePoint;

const distance = (a: Pt, b: Pt) => Math.hypot(a[0] - b[0], a[1] - b[1]);

/** `p` reflected across `line`: where a fold along it lays `p`. */
function reflected(p: Pt, line: GuideLine): Pt {
  const [ux, uy] = line.along;
  const squared = ux * ux + uy * uy;
  const t = ((p[0] - line.at[0]) * ux + (p[1] - line.at[1]) * uy) / squared;
  const foot: Pt = [line.at[0] + ux * t, line.at[1] + uy * t];
  return [2 * foot[0] - p[0], 2 * foot[1] - p[1]];
}

/** The distance from `p` to the line through `a` and `b`, run on past both. */
function offLine(p: Pt, a: Pt, b: Pt): number {
  const [dx, dy] = [b[0] - a[0], b[1] - a[1]];
  return Math.abs((p[0] - a[0]) * dy - (p[1] - a[1]) * dx) / Math.hypot(dx, dy);
}

/** A point picked on a picture drawn as the paper lies, or — given — lying elsewhere on the folded paper. */
const point = (at: Pt, paper: Pt = at): AxiomInput => ({ kind: 'point', at, paper });

/** A line picked at `at`: as the picture draws it, and on the folded paper where it is drawn unless given. */
const line = (a: Pt, b: Pt, at: Pt, paper: PaperLine = { a, b, at }): AxiomInput => ({
  kind: 'line',
  drawn: { a, b },
  paper,
});

const paperOf = (input: AxiomInput): PaperLine => {
  if (input.kind !== 'line') throw new Error('not a line');
  return input.paper;
};

/** The picks `inputs` make one after another, each taken. */
function picked(mode: Parameters<typeof axiomPick>[0], ...inputs: AxiomInput[]): AxiomPicks {
  return inputs.reduce((picks, input) => {
    const next = axiomPick(mode, picks, input);
    expect(next.refused).toBeUndefined();
    return next.picks;
  }, NO_AXIOM_PICKS);
}

describe('the line that folds one point onto another (Axiom 2)', () => {
  it('runs through their middle, square to the way between them, so a fold along it lays each on the other', () => {
    const from: Pt = [0, 0];
    const onto: Pt = [0.5, 0.5];
    const line = pointOntoPointLine(from, onto)!;
    expect(line.at).toEqual([0.25, 0.25]);
    expect(line.along[0] * 0.5 + line.along[1] * 0.5).toBeCloseTo(0, 12);
    for (const t of [-3, 0.4, 2]) {
      const on: Pt = [line.at[0] + t * line.along[0], line.at[1] + t * line.along[1]];
      expect(distance(on, from)).toBeCloseTo(distance(on, onto), 12);
    }
  });

  it('is none for one point, which no fold moves', () => {
    expect(pointOntoPointLine([0.3, 0.3], [0.3, 0.3])).toBeNull();
    // Closer than two points of a stored picture are told apart.
    expect(pointOntoPointLine([0.3, 0.3], [0.3 + 1e-5, 0.3])).toBeNull();
  });
});

describe('the line that folds one line onto another (Axiom 3)', () => {
  // The paper's bottom edge and its left edge, meeting at its bottom-left corner.
  const bottom = (at: Pt): PaperLine => ({ a: [0, 1], b: [1, 1], at });
  const left = (at: Pt): PaperLine => ({ a: [0, 0], b: [0, 2], at });

  it('lays the part of the first line picked on the part of the second picked: the bisector of the angle between them, from where they cross', () => {
    const fold = lineOntoLine(bottom([0.5, 1]), left([0, 0.5]))!;
    expect(fold.at).toEqual([0, 1]);
    // The diagonal up from the corner, which lays the bottom edge right of the corner on the left edge above it.
    expect(
      offLine([0.5, 0.5], fold.at, [fold.at[0] + fold.along[0], fold.at[1] + fold.along[1]])
    ).toBeCloseTo(0, 12);
    const landed = reflected([0.5, 1], fold);
    expect(landed[0]).toBeCloseTo(0, 12);
    expect(landed[1]).toBeCloseTo(0.5, 12);
  });

  it('takes the other bisector for the other part: where the second line was picked says which', () => {
    // The left edge picked below the corner: the part of the bottom edge picked lands there.
    const fold = lineOntoLine(bottom([0.5, 1]), left([0, 1.5]))!;
    const landed = reflected([0.5, 1], fold);
    expect(landed[0]).toBeCloseTo(0, 12);
    expect(landed[1]).toBeCloseTo(1.5, 12);
    // Square to the first.
    const first = lineOntoLine(bottom([0.5, 1]), left([0, 0.5]))!;
    expect(first.along[0] * fold.along[0] + first.along[1] * fold.along[1]).toBeCloseTo(0, 12);
  });

  it('reads a line picked on the crossing itself by its far end', () => {
    // The bottom edge pressed at the corner: its far end, right of it, is the part.
    expect(lineOntoLine(bottom([0, 1]), left([0, 0.5]))).toEqual(
      lineOntoLine(bottom([0.5, 1]), left([0, 0.5]))
    );
  });

  it('is the midline between parallel lines, wherever they were picked', () => {
    const fold = lineOntoLine(
      { a: [0, 0.2], b: [1, 0.2], at: [0.9, 0.2] },
      { a: [0.3, 0.6], b: [0.7, 0.6], at: [0.4, 0.6] }
    )!;
    expect(fold.at[1]).toBeCloseTo(0.4, 12);
    expect(fold.along[1]).toBeCloseTo(0, 12);
  });

  it('is none for one line, which every fold square to it lays on itself', () => {
    expect(
      lineOntoLine(
        { a: [0, 0.5], b: [0.4, 0.5], at: [0.2, 0.5] },
        { a: [0.6, 0.5], b: [1, 0.5], at: [0.8, 0.5] }
      )
    ).toBeNull();
    // Closer than two points of a stored picture are told apart.
    expect(
      lineOntoLine(
        { a: [0, 0.5], b: [1, 0.5], at: [0.2, 0.5] },
        { a: [0, 0.5 + 1e-5], b: [1, 0.5 + 1e-5], at: [0.8, 0.5 + 1e-5] }
      )
    ).toBeNull();
  });
});

describe('the line through a point, perpendicular to a line (Axiom 4)', () => {
  it('runs through the point, square to the line', () => {
    const fold = perpendicularThrough({ a: [0, 0], b: [1, 1] }, [0.2, 0.6])!;
    expect(fold.at).toEqual([0.2, 0.6]);
    expect(fold.along[0] + fold.along[1]).toBeCloseTo(0, 12);
  });

  it('is none for a line with no length', () => {
    expect(perpendicularThrough({ a: [0.3, 0.3], b: [0.3, 0.3] }, [0.2, 0.6])).toBeNull();
  });
});

describe('the axiom picks', () => {
  const end: PlacedEnd = { at: [0.5, 0], target: null, free: false };

  it('locate by an axiom in every way but a free line', () => {
    expect(
      ['free', 'axiom-2', 'axiom-3', 'axiom-4'].map((mode) => isAxiomLineMode(mode as never))
    ).toEqual([false, true, true, true]);
  });

  it('take Axiom 2’s point to move, then where it lands; then the line stands for its ends', () => {
    let picks = NO_AXIOM_PICKS;
    expect([axiomWants('axiom-2', picks), axiomStep('axiom-2', picks)]).toEqual([
      'point',
      'point-to-move',
    ]);
    expect(axiomGuide('axiom-2', picks)).toBeNull();
    picks = axiomPick('axiom-2', picks, point([0, 0])).picks;
    expect([axiomWants('axiom-2', picks), axiomStep('axiom-2', picks)]).toEqual(['point', 'land']);
    expect(axiomGuide('axiom-2', picks)).toBeNull();
    picks = axiomPick('axiom-2', picks, point([0.5, 0.5])).picks;
    expect([axiomWants('axiom-2', picks), axiomStep('axiom-2', picks)]).toEqual(['end', 'ends']);
    expect(axiomGuide('axiom-2', picks)).toEqual(pointOntoPointLine([0, 0], [0.5, 0.5]));
    // A press once the line stands is an end, the canvas's to put down: the picks are as they were.
    expect(axiomPick('axiom-2', picks, point([0.9, 0.9]))).toEqual({ picks });
    picks = withFirstEnd('axiom-2', picks, end);
    expect(axiomStep('axiom-2', picks)).toBe('other-end');
    expect(picks.end).toBe(end);
  });

  it('take Axiom 3’s line to move, then the line to lay it on', () => {
    const move = line([0, 1], [1, 1], [0.5, 1]);
    const onto = line([0, 0], [0, 1], [0, 0.5]);
    let picks = NO_AXIOM_PICKS;
    expect([axiomWants('axiom-3', picks), axiomStep('axiom-3', picks)]).toEqual([
      'line',
      'line-to-move',
    ]);
    picks = axiomPick('axiom-3', picks, move).picks;
    expect([axiomWants('axiom-3', picks), axiomStep('axiom-3', picks)]).toEqual([
      'line',
      'line-onto',
    ]);
    picks = axiomPick('axiom-3', picks, onto).picks;
    expect(axiomStep('axiom-3', picks)).toBe('ends');
    expect(axiomGuide('axiom-3', picks)).toEqual(lineOntoLine(paperOf(move), paperOf(onto)));
  });

  it('take Axiom 4’s line, then the point the line passes through', () => {
    const square = line([0, 0], [1, 1], [0.5, 0.5]);
    let picks = NO_AXIOM_PICKS;
    expect([axiomWants('axiom-4', picks), axiomStep('axiom-4', picks)]).toEqual([
      'line',
      'perpendicular-to',
    ]);
    picks = axiomPick('axiom-4', picks, square).picks;
    expect([axiomWants('axiom-4', picks), axiomStep('axiom-4', picks)]).toEqual([
      'point',
      'through',
    ]);
    picks = axiomPick('axiom-4', picks, point([0.2, 0.6])).picks;
    expect(axiomStep('axiom-4', picks)).toBe('ends');
    expect(axiomGuide('axiom-4', picks)).toEqual(perpendicularThrough(paperOf(square), [0.2, 0.6]));
  });

  it('pick nothing of another kind than the next input wants', () => {
    expect(axiomPick('axiom-3', NO_AXIOM_PICKS, point([0.2, 0.3]))).toEqual({
      picks: NO_AXIOM_PICKS,
    });
    const square = picked('axiom-4', line([0, 0], [1, 1], [0.5, 0.5]));
    expect(axiomPick('axiom-4', square, line([0, 1], [1, 1], [0.5, 1]))).toEqual({ picks: square });
  });

  it('refuse where a point lands on itself, or a line on itself, and keep the first pick', () => {
    const one = picked('axiom-2', point([0.2, 0.3]));
    expect(axiomPick('axiom-2', one, point([0.2, 0.3]))).toEqual({
      picks: one,
      refused: 'same-point',
    });
    const piece = picked('axiom-3', line([0, 0.5], [0.4, 0.5], [0.2, 0.5]));
    expect(axiomPick('axiom-3', piece, line([0.6, 0.5], [1, 0.5], [0.8, 0.5]))).toEqual({
      picks: piece,
      refused: 'same-line',
    });
  });

  it('show the line the last pick would make, before it is made: none for an earlier pick, or one refused', () => {
    const move = line([0, 1], [1, 1], [0.5, 1]);
    expect(axiomWould('axiom-3', NO_AXIOM_PICKS, move)).toBeNull();
    const one = picked('axiom-3', move);
    const onto = line([0, 0], [0, 2], [0, 0.5]);
    expect(axiomWould('axiom-3', one, onto)).toEqual(lineOntoLine(paperOf(move), paperOf(onto)));
    // Along the second line past the crossing: the other bisector, shown before the click.
    const below = line([0, 0], [0, 2], [0, 1.5]);
    expect(axiomWould('axiom-3', one, below)).toEqual(lineOntoLine(paperOf(move), paperOf(below)));
    expect(axiomWould('axiom-3', one, line([0.2, 1], [0.8, 1], [0.5, 1]))).toBeNull();
    expect(axiomWould('axiom-3', one, point([0, 0.5]))).toBeNull();
  });

  it('work on the folded paper: the line is the paper’s, wherever its picks are drawn', () => {
    // Under Spread layers: the top layer's bottom edge drawn 0.1 below where it lies, and the back layer's left edge.
    const top = line([0, 1.1], [1, 1.1], [0.5, 1.1], { a: [0, 1], b: [1, 1], at: [0.5, 1] });
    const back = line([0, 0], [0, 1], [0, 0.5]);
    const picks = picked('axiom-3', top, back);
    expect(axiomGuide('axiom-3', picks)!.at).toEqual([0, 1]);
    // Two pieces drawn apart that are one line on the folded paper: no fold lays one on the other.
    const under = line([0.5, 1.2], [0.9, 1.2], [0.7, 1.2], {
      a: [0.5, 1],
      b: [0.9, 1],
      at: [0.7, 1],
    });
    expect(axiomPick('axiom-3', picked('axiom-3', top), under).refused).toBe('same-line');
    // Axiom 4's point is the paper's too.
    const through = picked('axiom-4', top, point([0.3, 0.45], [0.3, 0.4]));
    expect(axiomGuide('axiom-4', through)!.at).toEqual([0.3, 0.4]);
  });

  it('put no end down before the line stands', () => {
    const one = picked('axiom-4', line([0, 0], [1, 1], [0.5, 0.5]));
    expect(withFirstEnd('axiom-4', one, end)).toBe(one);
  });

  it('are taken back one at a time for Escape: the first end, then each input', () => {
    const both = picked('axiom-3', line([0, 1], [1, 1], [0.5, 1]), line([0, 0], [0, 1], [0, 0.5]));
    let picks: AxiomPicks | null = withFirstEnd('axiom-3', both, end);
    picks = axiomUnpick(picks);
    expect(picks).toEqual(both);
    picks = axiomUnpick(picks!);
    expect(picks).toEqual({ inputs: both.inputs.slice(0, 1), end: null });
    picks = axiomUnpick(picks!);
    expect(picks).toEqual(NO_AXIOM_PICKS);
    expect(axiomUnpick(picks!)).toBeNull();
  });
});
