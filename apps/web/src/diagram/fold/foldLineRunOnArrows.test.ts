import { describe, expect, it } from 'vitest';
import type { FoldActionGeometry } from '../../fold/engine/foldEngineWire';
import { diagonalHalfScene, squareScene } from '../../fold/sequence/foldScene.fixtures';
import { mmToCssPx } from '../../lib/paper/paperSvg';
import { canvasDiagramInk } from '../../lib/stepDiagram/diagramInk';
import { arrowheadDistance } from '../annotate/annotationHit';
import type { PictureFrame, PicturePoint } from '../annotate/annotationModel';
import { annotationDrawing } from '../annotate/annotationPrimitives';
import { mmInPictureUnits, STEP_DIAGRAM_LINE_WIDTH } from '../annotate/canvasInk';
import { drawnHeads, RUN_ON_HEAD_ROOM_MM, RUN_ON_PASSES_HEAD_MM } from '../annotate/runOnHeads';
import {
  DEFAULT_DIAGRAM_STYLE,
  type DiagramCpRender,
  type DiagramIdFactory,
  type DiagramLineRunOn,
  type KnownDiagramAnnotation,
} from '../document/diagramDocument';
import { markObstacle } from './foldArrowLooks';
import { linesRunOn } from './foldLineRunOn';
import { leastLineLength } from './foldLineLength';
import { foldStepPicture } from './foldStepPicture';

const mm = mmInPictureUnits;
const FRAME: PictureFrame = { width: 1, height: 1 };

/** The paper: a square in the middle of the frame, 30 mm a side at the 50 mm frame. */
const SQUARE = ([u, v]: PicturePoint) => u >= 0.2 && u <= 0.8 && v >= 0.2 && v <= 0.8;

const line = (id: string, from: PicturePoint, to: PicturePoint): KnownDiagramAnnotation => ({
  id,
  kind: 'mountain-line',
  from,
  to,
});

/** A straight valley fold arrow, its head print-sized as every imported arrow's is. */
const arrow = (id: string, from: PicturePoint, to: PicturePoint): KnownDiagramAnnotation => ({
  id,
  kind: 'valley-arrow',
  from,
  to,
  bend: 0,
  constantHead: true,
});

/** A mountain line 2.5 mm long at the 50 mm frame, across the square's middle. */
const SHORT = line('short', [0.45, 0.5], [0.5, 0.5]);
const LENGTH = 0.05;
/** What it lacks of two whole cycles of its dash at the smallest print. */
const NEED = leastLineLength('mountain-line') - LENGTH;

describe('a short fold line among its step’s arrows', () => {
  /** An arrow square across `SHORT`'s way 1.5 mm past its `to` end. */
  const ACROSS = arrow('across', [0.5 + mm(1.5), 0.6], [0.5 + mm(1.5), 0.4]);

  it('runs on across its own fold’s arrow, where another fold’s stops it short', () => {
    const runOf = (folds: ReadonlySet<string>[]) =>
      linesRunOn([SHORT, ACROSS], { onPaper: SQUARE }, folds)[0]?.runsOn;
    expect(runOf([new Set(['short', 'across'])])?.to).toBeCloseTo(NEED / LENGTH, 6);
    for (const folds of [[new Set(['short']), new Set(['across'])], []]) {
      const runsOn = runOf(folds);
      expect((runsOn?.to ?? Infinity) * LENGTH).toBeLessThan(mm(1.5));
      expect(runsOn?.from).toBeCloseTo(NEED / LENGTH, 6);
    }
  });

  it('runs on past the picture’s frame, the step number’s corner and the caption’s band too', () => {
    // A strip of paper down the frame's left edge, the line across it at the top, where the number stands.
    const strip = ([u]: PicturePoint) => u >= 0 && u <= LENGTH;
    const corner = line('short', [0, 0.02], [LENGTH, 0.02]);
    const runsOn = linesRunOn([corner], { onPaper: strip })[0]?.runsOn;
    expect(runsOn?.from).toBeCloseTo(NEED / LENGTH, 6);
    expect(runsOn?.to).toBeCloseTo(NEED / LENGTH, 6);
  });

  it('runs two mirror images on alike where one is hemmed in: both as far as it can', () => {
    const left = line('left', [0.3, 0.5], [0.35, 0.5]);
    const right = line('right', [0.7, 0.5], [0.65, 0.5]);
    // Another fold's lines square across the left line's way, 1.2 mm past each of its ends.
    const walls = [0.3 - mm(1.2), 0.35 + mm(1.2)].map((u, k) =>
      line(`wall-${k}`, [u, 0.3], [u, 0.7])
    );
    const marks = linesRunOn([left, right, ...walls], { onPaper: SQUARE });
    const framePx = mmToCssPx(50);
    const drawn = annotationDrawing(marks, FRAME, framePx, DEFAULT_DIAGRAM_STYLE).lines;
    const [ofLeft, ofRight] = ['left', 'right'].map((id) => drawn.find((one) => one.id === id)!);
    // Each runs on past both its ends, less than it lacks, as its image does: the frame's mirror lays one on the other.
    expect(ofLeft!.a[0]).toBeLessThan(0.3 * framePx);
    expect(ofLeft!.b[0]).toBeGreaterThan(0.35 * framePx);
    expect(ofLeft!.b[0] - ofLeft!.a[0]).toBeLessThan(mmToCssPx(6.5));
    expect(framePx - ofRight!.a[0]).toBeCloseTo(ofLeft!.a[0], 6);
    expect(framePx - ofRight!.b[0]).toBeCloseTo(ofLeft!.b[0], 6);
  });
});

describe('a short fold line as a drawing runs it on among arrowheads', () => {
  /** How far a drawing `print` mm across runs `SHORT` on past each end among `arrows`, in mm as it prints. */
  const past = (
    arrows: readonly KnownDiagramAnnotation[],
    print = 50,
    runsOn: DiagramLineRunOn = { from: 100, to: 100 }
  ) => {
    const framePx = mmToCssPx(print);
    const marks = [{ ...SHORT, runsOn }, ...arrows];
    const drawn = annotationDrawing(marks, FRAME, framePx, DEFAULT_DIAGRAM_STYLE).lines.find(
      (one) => one.id === 'short'
    )!;
    const heads = drawnHeads(marks, framePx, canvasDiagramInk(STEP_DIAGRAM_LINE_WIDTH));
    return {
      from: (0.45 * framePx - drawn.a[0]) / mmToCssPx(1),
      to: (drawn.b[0] - 0.5 * framePx) / mmToCssPx(1),
      /** How near the end run on past `to` comes to a head, in mm. */
      toHead: Math.min(...heads.map((head) => arrowheadDistance(drawn.b, head))) / mmToCssPx(1),
    };
  };
  /** What the line lacks at a 50 mm print, in mm: all it runs on with no head near. */
  const LACKS = (({ from, to }) => from + to)(past([]));
  /** A head pointing down at the line, its tip `above` mm over it, 2.5 mm past its `to` end. */
  const over = (above: number) =>
    arrow('over', [0.5 + mm(2.5), 0.5 - mm(8)], [0.5 + mm(2.5), 0.5 - mm(above)]);
  /** One beside its way, 1 mm over it; one in its way, 0.2 mm over it. */
  const [BESIDE, IN_THE_WAY] = [over(1), over(0.2)];

  it(`passes a head beside its way, no nearer than ${RUN_ON_PASSES_HEAD_MM} mm (rule 2)`, () => {
    const marks = [{ ...SHORT, runsOn: { from: 100, to: 100 } }, BESIDE];
    const { from, to } = past([BESIDE]);
    expect(from).toBeCloseTo(LACKS / 2, 9);
    expect(to).toBeCloseTo(LACKS / 2, 9);
    // Every point of the run past `to` keeps that far from the head.
    const framePx = mmToCssPx(50);
    const [head] = drawnHeads(marks, framePx, canvasDiagramInk(STEP_DIAGRAM_LINE_WIDTH));
    for (let k = 0; k <= 20; k += 1) {
      const at: PicturePoint = [(0.5 + ((to / 50) * k) / 20) * framePx, 0.5 * framePx];
      expect(arrowheadDistance(at, head!) / mmToCssPx(1)).toBeGreaterThanOrEqual(
        RUN_ON_PASSES_HEAD_MM
      );
    }
  });

  it(`keeps ${RUN_ON_HEAD_ROOM_MM} mm from a head in its way past an end, and never runs the rest on past the other (rules 1 and 2)`, () => {
    const { from, to, toHead } = past([IN_THE_WAY]);
    expect(to).toBeGreaterThan(0);
    expect(to).toBeLessThan(LACKS / 2);
    expect(toHead).toBeGreaterThanOrEqual(RUN_ON_HEAD_ROOM_MM - 1e-9);
    expect(from).toBeCloseTo(LACKS / 2, 9);
  });

  it('keeps clear of a head at the size it prints: twice the print sets it twice as far off', () => {
    const { from, to } = past([IN_THE_WAY], 100);
    expect(from).toBeGreaterThan(0);
    expect(to).toBeCloseTo(from, 9);
  });

  it('runs on away from a head in its way that its end lies near, never toward it', () => {
    // A head pointing up at the line 0.2 mm below it: 0.3 mm short of its `to` end, or 1 mm past it.
    const below = (by: number) =>
      arrow('below', [0.5 + mm(by), 0.5 + mm(8)], [0.5 + mm(by), 0.5 + mm(0.2)]);
    const away = past([below(-0.3)]);
    expect(away.to).toBeCloseTo(LACKS / 2, 9);
    expect(away.from).toBeCloseTo(LACKS / 2, 9);
    const toward = past([below(1)]);
    expect(toward.to).toBe(0);
    // Past `from` it runs on as it would were there no room past `to` at all: no end takes the other's share.
    expect(toward.from).toBeCloseTo(past([], 50, { from: 100, to: 0 }).from, 9);
    expect(toward.from).toBeLessThan(LACKS);
  });
});

function sequentialIds(): DiagramIdFactory {
  let next = 0;
  return (prefix) => `${prefix}-${(next += 1)}`;
}

const FLAT: DiagramCpRender = { mode: 'folded-flat', side: 'front', rotationDeg: 0, foldCase: 1 };

/**
 * A square's diagonal valley fold, its line drawn along a short stretch of
 * the diagonal up to the middle, its arrow crossing the diagonal just past it.
 */
const SHORT_STRETCH: FoldActionGeometry = {
  kind: 'fold',
  direction: 'valley',
  line: [
    { x: 0, y: 0 },
    { x: 1, y: 1 },
  ],
  spans: [{ from: { x: 0.44, y: 0.44 }, to: { x: 0.5, y: 0.5 }, hidden: false }],
  moving: [0],
  grip: { at: { x: 0.25, y: 0.75 }, image: { x: 0.75, y: 0.25 }, hidden_at: 0, hidden_image: 1 },
};

/** How far past an end of `fold` its run first crosses `curve`, and past which end; null where it does not. */
function crossing(
  fold: KnownDiagramAnnotation,
  curve: readonly PicturePoint[]
): { end: 'from' | 'to'; past: number } | null {
  const [a, b] = [fold.from, fold.to];
  const length = Math.hypot(b[0] - a[0], b[1] - a[1]);
  const [ux, uy] = [(b[0] - a[0]) / length, (b[1] - a[1]) / length];
  const side = ([x, y]: PicturePoint) => (x - a[0]) * uy - (y - a[1]) * ux;
  const along = ([x, y]: PicturePoint) => (x - a[0]) * ux + (y - a[1]) * uy;
  for (let k = 1; k < curve.length; k += 1) {
    const [p, q] = [curve[k - 1]!, curve[k]!];
    if (side(p) > 0 === side(q) > 0) continue;
    const t = side(p) / (side(p) - side(q));
    const at = along(p) + (along(q) - along(p)) * t;
    if (at > length) return { end: 'to', past: at - length };
    if (at < 0) return { end: 'from', past: -at };
  }
  return null;
}

describe('a Fold step’s short fold line, run on across its own arrow', () => {
  it('runs on past the arrow the step draws for its fold, which would stop another fold’s line', () => {
    const { marks } = foldStepPicture(
      {
        shown: squareScene(),
        own: {
          scene: diagonalHalfScene(),
          step: 1,
          sheet: [
            [0, 0],
            [1, 0],
            [1, 1],
            [0, 1],
          ],
        },
        moment: 'before',
        action: SHORT_STRETCH,
      },
      FLAT,
      sequentialIds()
    );
    const fold = marks.find((mark) => mark.kind === 'valley-line')!;
    const own = marks.find((mark) => mark.kind === 'valley-arrow')!;
    const length = Math.hypot(fold.to[0] - fold.from[0], fold.to[1] - fold.from[1]);
    const crossed = crossing(fold, markObstacle(own)!.points);
    // The arrow crosses the line's run within what it lacks at the smallest print.
    expect(crossed).not.toBeNull();
    expect(crossed!.past).toBeLessThan(leastLineLength('valley-line') - length);
    expect(fold.runsOn![crossed!.end] * length).toBeGreaterThan(crossed!.past);
    // Were it another fold's arrow, it would stop the run short of it.
    const bare = { ...fold, runsOn: undefined };
    const another = linesRunOn([bare, own], { onPaper: () => true })[0]!.runsOn;
    expect((another?.[crossed!.end] ?? 0) * length).toBeLessThan(crossed!.past);
  });
});
