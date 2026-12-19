import { describe, expect, it } from 'vitest';
import { craneStep, defaultSpreadStep } from '../zoom/zoom.fixtures';
import {
  faceSpreadMove,
  holds,
  offSpread,
  paperFacesOf,
  pointToPicture,
  pointToScene,
  topDrawn,
  unspreadOn,
  type StepFaces,
} from '../zoom/zoomImprint';
import { PICTURE_REACH, type PicturePoint } from './annotationModel';
import { drawingSide, foldedPaperOf, lineThroughSpread } from './foldedPaper';
import { distanceToDrawnGuide, guideAcross, type GuideLine } from './pictureGeometry';
import { pointOntoPointLine } from './axiomLine';

const near = ([x, y]: PicturePoint, digits = 9) => [
  expect.closeTo(x, digits),
  expect.closeTo(y, digits),
];

const lerp = (a: PicturePoint, b: PicturePoint, t: number): PicturePoint => [
  a[0] + t * (b[0] - a[0]),
  a[1] + t * (b[1] - a[1]),
];

/** How far `point` is off `line`, in its units. */
function offLine({ at, along }: GuideLine, [x, y]: PicturePoint): number {
  return Math.abs((x - at[0]) * along[1] - (y - at[1]) * along[0]) / Math.hypot(along[0], along[1]);
}

describe('the folded paper under a picture drawn as the paper lies', () => {
  it('is the picture: a point where it is drawn, and a line one straight run across the reach', () => {
    const line: GuideLine = { at: [0.5, 0.25], along: [0, 1] };
    for (const step of [
      defaultSpreadStep({ spread: false }),
      craneStep('S.none'),
      // Spread, but captured before faces were kept: nothing to read the paper from.
      craneStep('S.affine', { faces: false }),
    ]) {
      const paper = foldedPaperOf(step);
      expect(paper.paperPoint([0.3, 0.4])).toEqual([0.3, 0.4]);
      expect(paper.drawnLine(line, PICTURE_REACH)).toEqual(guideAcross(line, PICTURE_REACH));
      // A line where it is drawn, the press's foot on it: on the line, or at the end it is pressed past.
      const picked = { a: [0.2, 0.2] as PicturePoint, b: [0.8, 0.2] as PicturePoint };
      expect(paper.paperLine(picked, [0.5, 0.25])).toEqual({ ...picked, at: [0.5, 0.2] });
      expect(paper.paperLine(picked, [1.2, 0.3])).toEqual({ ...picked, at: [0.8, 0.2] });
    }
  });
});

describe('the folded paper under Spread layers: a fold in half, spread by Default', () => {
  // Unspread, both halves lie on (2, 2)–(98, 48) of a 100 px sheet, one picture unit; the spread draws the top half
  // (face 0) 2 px right of and below where it lies, and the bottom half (face 1) as far left and up, showing in the
  // strips along the top half's top and left edges.
  const step = defaultSpreadStep();
  const paper = foldedPaperOf(step);

  it('takes a point picked to where its layer lies: the two layers’ corners are one corner', () => {
    expect(paper.paperPoint([0.04, 0.04])).toEqual(near([0.02, 0.02]));
    expect(paper.paperPoint([0, 0])).toEqual(near([0.02, 0.02]));
    // In the strip the bottom layer shows in, and on the top layer.
    expect(paper.paperPoint([0.48, 0.02])).toEqual(near([0.5, 0.04]));
    expect(paper.paperPoint([0.5, 0.3])).toEqual(near([0.48, 0.28]));
  });

  it('draws a line of the paper on each layer where its spread puts it, where the layer shows, and on past the paper', () => {
    // x = 0.5 on the paper: the bottom layer's stretch at x = 0.48 shows only in the strip above the top layer, and
    // the guide runs on up from there; the top layer's, at x = 0.52, shows all the way, and runs on down.
    const [bottom, top, ...rest] = paper.drawnLine(
      { at: [0.5, 0.25], along: [0, 1] },
      PICTURE_REACH
    );
    expect(rest).toEqual([]);
    expect(bottom).toEqual([near([0.48, -4]), near([0.48, 0]), near([0.48, 0.04])]);
    // Its pieces, one per triangle of the face, in one run.
    expect(top).toEqual([
      near([0.52, 0.04]),
      near([0.52, 0.27]),
      near([0.52, 0.5]),
      near([0.52, 4]),
    ]);
  });

  it('draws a line that misses the paper as it lies', () => {
    const line: GuideLine = { at: [0.5, 0.7], along: [1, 0] };
    const [run, ...rest] = paper.drawnLine(line, PICTURE_REACH);
    expect(rest).toEqual([]);
    expect(run).toEqual([near([-4, 0.7]), near([4, 0.7])]);
  });

  it('takes a line picked back through the layer that draws it: the two layers’ top edges, drawn apart, are one edge', () => {
    // The bottom layer's top edge, along the strip above the top layer; and the top layer's, below it.
    const bottom = paper.paperLine({ a: [0, 0], b: [0.96, 0] }, [0.5, 0.01]);
    expect(bottom).toEqual({
      a: near([0.02, 0.02]),
      b: near([0.98, 0.02]),
      at: near([0.52, 0.02]),
    });
    const top = paper.paperLine({ a: [0.04, 0.04], b: [1, 0.04] }, [0.5, 0.05]);
    expect(top).toEqual({ a: near([0.02, 0.02]), b: near([0.98, 0.02]), at: near([0.48, 0.02]) });
    // The top layer's left edge, and the bottom one's beside it.
    expect(paper.paperLine({ a: [0.04, 0.04], b: [0.04, 0.5] }, [0.03, 0.3]).at).toEqual(
      near([0.02, 0.28])
    );
    expect(paper.paperLine({ a: [0, 0], b: [0, 0.46] }, [0.01, 0.3]).at).toEqual(
      near([0.02, 0.32])
    );
  });

  it('takes a line off the paper — a mark drawn there — back as its points are', () => {
    const mark = { a: [0.2, 0.7] as PicturePoint, b: [0.8, 0.7] as PicturePoint };
    const back = paper.paperLine(mark, [0.5, 0.7]);
    expect(back.a).toEqual(near(paper.paperPoint(mark.a)));
    expect(back.b).toEqual(near(paper.paperPoint(mark.b)));
  });
});

describe('the layer that draws a line picked under Spread layers', () => {
  // Three layers, back to front 2, 1, 0: the front two one square, the back one twice as wide, under both and on past
  // them. The spread draws the front one 2 px right of and below where it lies, the middle one where it lies, and the
  // back one 2 px left of and above.
  const square: PicturePoint[] = [
    [0, 0],
    [10, 0],
    [10, 10],
    [0, 10],
  ];
  const wide: PicturePoint[] = [
    [0, 0],
    [20, 0],
    [20, 10],
    [0, 10],
  ];
  const moved = (ring: PicturePoint[], [dx, dy]: PicturePoint) =>
    ring.map(([x, y]): PicturePoint => [x + dx, y + dy]);
  const drawn = [moved(square, [2, 2]), square, moved(wide, [-2, -2])];
  const faces: StepFaces = {
    kind: 'flat',
    paper: [square, square, wide],
    unspread: [square, square, wide],
    drawn,
    levels: [0, 1, 2],
    spread: true,
    clipped: false,
    order: [2, 1, 0],
    pieces: [2, 1, 0].map((face) => ({ face, ring: drawn[face]! })),
    creases: [],
    bounds: { minX: -2, minY: -2, maxX: 18, maxY: 12 },
    epsilon: 1e-6,
  };

  it('is the layer whose edge it is, though a point on it would be taken to another', () => {
    // The middle layer's top edge, drawn above the front one. Near its right end, the point there is taken to the back
    // layer, the one on top unspread where that layer's spread puts the point back: past the front two.
    expect(drawingSide(faces, [0, 0], [10, 0], [9, 0])).toEqual({ face: 1, a: [0, 0], b: [10, 0] });
    expect(offSpread(faces, [9, 0])).toEqual(near([11, 2]));
    expect(unspreadOn(faces, 1, [9, 0])).toEqual(near([9, 0]));
  });

  it('is none for a line along no layer’s edge — a crease on a layer, or a mark off the paper', () => {
    expect(drawingSide(faces, [3, 5], [7, 5], [5, 5])).toBeNull();
    expect(drawingSide(faces, [30, 30], [40, 30], [35, 30])).toBeNull();
  });
});

describe('the layer that draws a line two layers’ edges are drawn along, each over its own stretch', () => {
  // A square, and in front of it the lower half of another drawn 3 px right of where it lies: both bottom edges drawn
  // along y = 10, the back one's from x = 0 to 10, the front one's from 3 to 13 — one line, put back by two spreads.
  const back: PicturePoint[] = [
    [0, 0],
    [10, 0],
    [10, 10],
    [0, 10],
  ];
  const half: PicturePoint[] = [
    [0, 5],
    [10, 5],
    [10, 10],
    [0, 10],
  ];
  const front = half.map(([x, y]): PicturePoint => [x + 3, y]);
  const faces: StepFaces = {
    kind: 'flat',
    paper: [back, half],
    unspread: [back, half],
    drawn: [back, front],
    levels: [1, 0],
    spread: true,
    clipped: false,
    order: [0, 1],
    pieces: [
      { face: 0, ring: back },
      { face: 1, ring: front },
    ],
    creases: [],
    bounds: { minX: 0, minY: 0, maxX: 13, maxY: 10 },
    epsilon: 1e-6,
  };

  it('is the one drawn where it was pressed — the front one where both are — and only over its own stretch', () => {
    expect(drawingSide(faces, [0, 10], [13, 10], [1, 10])).toEqual({
      face: 0,
      a: [0, 10],
      b: [10, 10],
    });
    for (const at of [
      [5, 10],
      [12, 10],
    ] as PicturePoint[]) {
      expect(drawingSide(faces, [0, 10], [13, 10], at)).toEqual({
        face: 1,
        a: [3, 10],
        b: [13, 10],
      });
    }
    // A line that meets the front one's edge only at its end, pressed there: the stretch is that edge.
    expect(drawingSide(faces, [0, 10], [3, 10], [3, 10])).toEqual({
      face: 1,
      a: [13, 10],
      b: [3, 10],
    });
  });
});

describe('a line through a spread, across a gap in the paper', () => {
  // Two flaps side by side, 10 px apart: the spread draws the left one 1 px right, the right one 1 px down.
  const square = (x: number): PicturePoint[] => [
    [x, 0],
    [x + 10, 0],
    [x + 10, 10],
    [x, 10],
  ];
  const moved = (ring: PicturePoint[], [dx, dy]: PicturePoint) =>
    ring.map(([x, y]): PicturePoint => [x + dx, y + dy]);
  const left = square(0);
  const right = square(20);
  const faces: StepFaces = {
    kind: 'flat',
    paper: [left, right],
    unspread: [left, right],
    drawn: [moved(left, [1, 0]), moved(right, [0, 1])],
    levels: [0, 0],
    spread: true,
    clipped: false,
    order: [0, 1],
    pieces: [
      { face: 0, ring: moved(left, [1, 0]) },
      { face: 1, ring: moved(right, [0, 1]) },
    ],
    creases: [],
    bounds: { minX: 0, minY: 0, maxX: 31, maxY: 11 },
    epsilon: 1e-6,
  };
  const box = { min: [-50, -50] as PicturePoint, max: [80, 80] as PicturePoint };

  it('runs straight from where it leaves the paper to where it comes back, and on past both ends', () => {
    expect(lineThroughSpread(faces, { at: [15, 5], along: [1, 0] }, box)).toEqual([
      [near([-50, 5]), near([1, 5]), near([11, 5]), near([20, 6]), near([30, 6]), near([80, 6])],
    ]);
  });
});

describe('the folded paper under the crane’s spreads', () => {
  /** Points along each piece of the runs, a fifth apart, as drawn: in scene px. */
  function samplesOf(faces: StepFaces, runs: readonly (readonly PicturePoint[])[]): PicturePoint[] {
    const samples: PicturePoint[] = [];
    for (const run of runs) {
      for (let k = 1; k < run.length; k += 1) {
        for (const t of [0.1, 0.3, 0.5, 0.7, 0.9])
          samples.push(pointToScene(faces, lerp(run[k - 1]!, run[k]!, t)));
      }
    }
    return samples;
  }

  // An affine spread moves each face by one map, so its line is drawn exactly; a depth spread's move curves inside a
  // face, and the guide, as the picture's own creases, is drawn straight between its ends there: a hair off.
  for (const [key, within] of [
    ['S.affine', 1e-5],
    ['S.depth', 5e-4],
    ['C.affine', 1e-5],
    ['C.depth', 5e-4],
  ] as const) {
    it(`${key}: the guide lies, on the paper, on the line that folds a front layer’s corner onto a back one’s`, () => {
      const step = craneStep(key);
      const faces = paperFacesOf(step)!;
      const paper = foldedPaperOf(step);
      const front = faces.order[faces.order.length - 1]!;
      const back = faces.order[0]!;
      const from = paper.paperPoint(pointToPicture(faces, faces.drawn[front]![0]!));
      const onto = paper.paperPoint(pointToPicture(faces, faces.drawn[back]![1]!));
      const line = pointOntoPointLine(from, onto)!;
      const runs = paper.drawnLine(line, PICTURE_REACH);
      // Every point of the guide drawn on the paper is, on the face drawn on top there, a point of the line: on C the
      // line leaves the paper between two flaps where the spread draws a layer, and runs on under it there.
      let worst = 0;
      let onPaper = 0;
      for (const drawn of samplesOf(faces, runs)) {
        const face = topDrawn(faces, drawn);
        if (face === null) continue;
        onPaper += 1;
        worst = Math.max(
          worst,
          offLine(line, pointToPicture(faces, unspreadOn(faces, face, drawn)))
        );
      }
      // And every point of the line on the paper is on the guide, where the face it lies on shows.
      let missed = 0;
      let shown = 0;
      const unit = 1 / Math.hypot(line.along[0], line.along[1]);
      for (let t = -1.5; t <= 1.5; t += 0.01) {
        const point = pointToScene(faces, [
          line.at[0] + t * unit * line.along[0],
          line.at[1] + t * unit * line.along[1],
        ]);
        faces.order.forEach((face) => {
          const ring = faces.unspread[face]!;
          if (ring.length < 3 || !holds(ring, point, faces.epsilon)) return;
          const drawn = faceSpreadMove(faces, face, point);
          if (topDrawn(faces, drawn) !== face) return;
          shown += 1;
          missed = Math.max(missed, distanceToDrawnGuide(runs, pointToPicture(faces, drawn)));
        });
      }
      expect(onPaper).toBeGreaterThan(20);
      expect(worst).toBeLessThan(within);
      expect(shown).toBeGreaterThan(20);
      expect(missed).toBeLessThan(within);
    });
  }
});
