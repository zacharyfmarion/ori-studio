import { describe, expect, it } from 'vitest';
import type { PictureFrame, PicturePoint } from '../annotate/annotationModel';
import { annotationDrawing } from '../annotate/annotationPrimitives';
import { mmInPictureUnits } from '../annotate/canvasInk';
import {
  DEFAULT_DIAGRAM_STYLE,
  type DiagramLineRunOn,
  type KnownDiagramAnnotation,
} from '../document/diagramDocument';
import { leastLineLength, linesRunOn } from './foldLineRunOn';

const mm = mmInPictureUnits;
const FRAME: PictureFrame = { width: 1, height: 1 };

/** The paper: a square in the middle of the frame, 30 mm a side at the 50 mm frame. */
const SQUARE = ([u, v]: PicturePoint) => u >= 0.2 && u <= 0.8 && v >= 0.2 && v <= 0.8;

const line = (
  id: string,
  kind: 'valley-line' | 'mountain-line' | 'uncreased-line',
  from: PicturePoint,
  to: PicturePoint
): KnownDiagramAnnotation => ({ id, kind, from, to });

/** A mountain line 2.5 mm long at the 50 mm frame, on the square, across its middle. */
const SHORT = line('short', 'mountain-line', [0.45, 0.5], [0.5, 0.5]);
const LENGTH = 0.05;
/** What it lacks of two whole cycles of its dash at the smallest print. */
const NEED = leastLineLength('mountain-line') - LENGTH;

const runOf = (
  marks: readonly KnownDiagramAnnotation[],
  onPaper: (point: PicturePoint) => boolean = SQUARE,
  id = 'short'
): DiagramLineRunOn | undefined =>
  linesRunOn(marks, { onPaper }).find((mark) => mark.id === id)?.runsOn;

describe('how a fold line too short to read runs on', () => {
  it('may run on half past each end where both open onto the paper, as far as it lacks', () => {
    const runsOn = runOf([SHORT]);
    expect(runsOn?.first).toBeUndefined();
    expect(runsOn?.from).toBeCloseTo(NEED / LENGTH, 6);
    expect(runsOn?.to).toBeCloseTo(NEED / LENGTH, 6);
  });

  it('runs on half past each end where both open onto open page', () => {
    // Across a strip of paper 2 mm wide, end to end.
    const strip = ([u]: PicturePoint) => u >= 0.48 && u <= 0.52;
    const across = line('short', 'mountain-line', [0.48, 0.5], [0.52, 0.5]);
    const runsOn = runOf([across], strip);
    expect(runsOn?.first).toBeUndefined();
    expect(runsOn?.from).toBeCloseTo(runsOn?.to ?? 0, 6);
  });

  it('runs on past the end on open page first where the other opens onto the paper', () => {
    // Its end at the square's edge, the other inside it.
    const atTheEdge = line('short', 'mountain-line', [0.75, 0.5], [0.8, 0.5]);
    expect(runOf([atTheEdge])?.first).toBe('to');
    const turned = line('short', 'mountain-line', [0.8, 0.5], [0.75, 0.5]);
    expect(runOf([turned])?.first).toBe('from');
  });

  it('has room past an end only up to a mark in its way, and the other end all it lacks', () => {
    // A long valley line 2.5 mm past its `from` end, square across its way.
    const across = line('across', 'valley-line', [0.4, 0.3], [0.4, 0.7]);
    const runsOn = runOf([SHORT, across]);
    const from = (runsOn?.from ?? 0) * LENGTH;
    // Short of the 0.5 mm a run keeps from another line.
    expect(from).toBeGreaterThan(mm(1.5));
    expect(from).toBeLessThan(mm(2));
    expect(runsOn?.to).toBeCloseTo(NEED / LENGTH, 6);
    expect(runsOn?.first).toBeUndefined();
  });

  it('has no room into the paper past an end where it meets another line, as a precrease meets its dotted rest', () => {
    const rest = line('rest', 'uncreased-line', [0.5, 0.5], [0.7, 0.5]);
    const runsOn = runOf([SHORT, rest]);
    expect(runsOn?.to).toBe(0);
    expect(runsOn?.from).toBeCloseTo(NEED / LENGTH, 6);
    // Met at both ends, it does not run on at all.
    const before = line('before', 'uncreased-line', [0.3, 0.5], [0.45, 0.5]);
    expect(runOf([SHORT, rest, before])).toBeUndefined();
  });

  it('runs on into open page past a point on the paper’s edge where it meets another line', () => {
    const atTheEdge = line('short', 'mountain-line', [0.75, 0.5], [0.8, 0.5]);
    const fold = line('fold', 'valley-line', [0.8, 0.5], [0.6, 0.3]);
    const runsOn = runOf([atTheEdge, fold]);
    expect(runsOn?.first).toBe('to');
    expect(runsOn?.to).toBeCloseTo(NEED / LENGTH, 6);
  });

  it('runs two lines that are mirror images on as mirror images, each end with its image’s room', () => {
    const left = line('left', 'mountain-line', [0.3, 0.5], [0.35, 0.5]);
    const right = line('right', 'mountain-line', [0.7, 0.5], [0.65, 0.5]);
    // In the way of the left line's outer end only.
    const wall = line('wall', 'valley-line', [0.27, 0.3], [0.27, 0.7]);
    const marks = [left, right, wall];
    const [ofLeft, ofRight] = [runOf(marks, SQUARE, 'left'), runOf(marks, SQUARE, 'right')];
    expect((ofLeft?.from ?? Infinity) * LENGTH).toBeLessThan(mm(1.5));
    expect(ofRight?.from).toBeCloseTo(ofLeft?.from ?? Infinity, 6);
    expect(ofRight?.to).toBeCloseTo(ofLeft?.to ?? Infinity, 6);
    expect([ofLeft?.first, ofRight?.first]).toEqual([undefined, undefined]);
  });

  it('leaves a line long enough to read as it is', () => {
    const long = line('long', 'mountain-line', [0.25, 0.5], [0.75, 0.5]);
    expect(linesRunOn([long], { onPaper: SQUARE })).toEqual([long]);
  });
});

describe('a short fold line as a drawing runs it on', () => {
  const FRAME_PX = 100;
  /** How far the drawing runs `SHORT` on past each end, in px, 5 px long at 100 px across the frame. */
  const past = (runsOn: DiagramLineRunOn, framePx = FRAME_PX) => {
    const [drawn] = annotationDrawing(
      [{ ...SHORT, runsOn }],
      FRAME,
      framePx,
      DEFAULT_DIAGRAM_STYLE
    ).lines;
    return { from: 0.45 * framePx - drawn!.a[0], to: drawn!.b[0] - 0.5 * framePx };
  };
  /** What the line lacks of two whole cycles of its pen's dash, drawn: all the room it is given past both ends. */
  const lacks = (({ from, to }) => from + to)(past({ from: 100, to: 100 }));
  const near = (actual: { from: number; to: number }, from: number, to: number) => {
    expect(actual.from).toBeCloseTo(from, 9);
    expect(actual.to).toBeCloseTo(to, 9);
  };

  it('lengthens it half past each end, until it shows two whole cycles of its dash', () => {
    // Two whole cycles of the style's mountain dash, less the line's 5 px: more than the 10 px of room below.
    expect(lacks).toBeGreaterThan(10);
    near(past({ from: 100, to: 100 }), lacks / 2, lacks / 2);
  });

  it('lengthens it past its first end alone', () => {
    near(past({ from: 100, to: 100, first: 'to' }), 0, lacks);
    near(past({ from: 100, to: 100, first: 'from' }), lacks, 0);
  });

  it('runs an end on only as far as its room, the other end on the rest', () => {
    // Half a length of room: 2.5 px.
    near(past({ from: 0.5, to: 100 }), 2.5, lacks - 2.5);
    near(past({ from: 100, to: 0.5, first: 'to' }), lacks - 2.5, 2.5);
  });

  it('runs it on as far as its ends have room where they together have less than it lacks', () => {
    // 5 px of room past each end: a line hemmed in reads as nearly as it can.
    near(past({ from: 1, to: 1 }), 5, 5);
    near(past({ from: 1, to: 1, first: 'to' }), 5, 5);
  });

  it('draws it between its ends at a size it is long enough at', () => {
    near(past({ from: 100, to: 100 }, 20 * FRAME_PX), 0, 0);
  });
});
