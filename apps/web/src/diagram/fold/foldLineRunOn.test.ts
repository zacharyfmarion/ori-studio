import { describe, expect, it } from 'vitest';
import type { PictureFrame, PicturePoint } from '../annotate/annotationModel';
import { annotationDrawing } from '../annotate/annotationPrimitives';
import { mmInPictureUnits } from '../annotate/canvasInk';
import {
  DEFAULT_DIAGRAM_STYLE,
  type DiagramLineRunOn,
  type KnownDiagramAnnotation,
} from '../document/diagramDocument';
import { linesRunOn } from './foldLineRunOn';
import { leastLineLength } from './foldLineLength';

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

  it('never runs onto the model past the end that opens onto it, where the other opens onto blank page (rule 1)', () => {
    const atTheEdge = line('short', 'mountain-line', [0.75, 0.5], [0.8, 0.5]);
    const runsOn = runOf([atTheEdge]);
    // Past the end on the paper it has no room: its room goes only as far as its page stays blank.
    expect(runsOn?.from).toBe(0);
    expect(runsOn?.to).toBeCloseTo(NEED / LENGTH, 6);
  });

  it('opens onto blank page only where the page stays blank all along its share, not just past it (rule 3)', () => {
    // Another piece of the model 1 mm past the square's edge: within the line's half of what it lacks.
    const near = ([u, v]: PicturePoint) => SQUARE([u, v]) || (u >= 0.82 && u <= 0.9);
    const atTheEdge = line('short', 'mountain-line', [0.75, 0.5], [0.8, 0.5]);
    expect(runOf([atTheEdge], near)?.first).toBeUndefined();
    // Past its share, the page past that end is blank all along it.
    const beyond = ([u, v]: PicturePoint) => SQUARE([u, v]) || (u >= 0.82 + NEED / 2 && u <= 1);
    expect(runOf([atTheEdge], beyond)?.first).toBe('to');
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
  /** `SHORT`'s twin in a valley pen, which has no dot to centre on. */
  const VALLEY = { ...SHORT, kind: 'valley-line' } as const;
  /** The line as the drawing runs `mark` on, 5 px long at 100 px across the frame. */
  const drawnLine = (runsOn: DiagramLineRunOn, framePx = FRAME_PX, mark = SHORT) =>
    annotationDrawing([{ ...mark, runsOn }], FRAME, framePx, DEFAULT_DIAGRAM_STYLE).lines[0]!;
  /** How far the drawing runs `mark` on past each end, in px. */
  const past = (runsOn: DiagramLineRunOn, framePx = FRAME_PX, mark = SHORT) => {
    const drawn = drawnLine(runsOn, framePx, mark);
    return { from: 0.45 * framePx - drawn.a[0], to: drawn.b[0] - 0.5 * framePx };
  };
  /** What a line lacks of two whole cycles of its pen's dash, drawn: all the room it is given past both ends. */
  const lacksOf = (mark: KnownDiagramAnnotation) =>
    (({ from, to }) => from + to)(past({ from: 100, to: 100 }, FRAME_PX, mark));
  const lacks = lacksOf(SHORT);
  const valleyLacks = lacksOf(VALLEY);
  const near = (actual: { from: number; to: number }, from: number, to: number) => {
    expect(actual.from).toBeCloseTo(from, 9);
    expect(actual.to).toBeCloseTo(to, 9);
  };

  it('lengthens it half past each end, until it shows two whole cycles of its dash', () => {
    // Two whole cycles of the style's mountain dash, less the line's 5 px: more than the 10 px of room below.
    expect(lacks).toBeGreaterThan(10);
    near(past({ from: 100, to: 100 }), lacks / 2, lacks / 2);
  });

  it('lengthens it past the end on blank page alone, where the other has no room there for its half (rule 1)', () => {
    near(past({ from: 0, to: 100, first: 'to' }, FRAME_PX, VALLEY), 0, valleyLacks);
    near(past({ from: 100, to: 0, first: 'from' }, FRAME_PX, VALLEY), valleyLacks, 0);
    // Room for less than its half past the other end is no room for it.
    const less = (valleyLacks / 2 - 1) / 5;
    near(past({ from: less, to: 100, first: 'to' }, FRAME_PX, VALLEY), 0, valleyLacks);
  });

  it('lengthens it half past each end after all where the other end has room for its half at that size', () => {
    // The import found its `from` end on the model at the smallest print; drawn here, the page holds its half.
    near(
      past({ from: 100, to: 100, first: 'to' }, FRAME_PX, VALLEY),
      valleyLacks / 2,
      valleyLacks / 2
    );
  });

  it('runs an end on only as far as its room, the other its half: no end takes the other’s share (rule 1)', () => {
    // Half a length of room: 2.5 px, less than half of what it lacks.
    expect(valleyLacks / 2).toBeGreaterThan(2.5);
    near(past({ from: 0.5, to: 100 }, FRAME_PX, VALLEY), 2.5, valleyLacks / 2);
    near(past({ from: 100, to: 0.5 }, FRAME_PX, VALLEY), valleyLacks / 2, 2.5);
  });

  it('runs it on as far as its ends have room where they together have less than it lacks', () => {
    // 2 px of room past each end: a line hemmed in reads as nearly as it can.
    near(past({ from: 0.4, to: 0.4 }, FRAME_PX, VALLEY), 2, 2);
    // Past its end on blank page alone, never onto the model past the other.
    near(past({ from: 0.4, to: 0.4, first: 'to' }, FRAME_PX, VALLEY), 0, 2);
  });

  it('centres a mountain line on its dot, run on to dash, dot, dash, where two cycles would put a gap on its own end (rule 4)', () => {
    // Run on past `to` alone to two cycles of 8:2:1:2 — 26 widths — centred on a dash, the pattern would put a gap at
    // the line's `to` end; dash, dot, dash is 21 widths, which puts a dash on both of its own.
    const width = (lacks + 5) / 26;
    const drawn = drawnLine({ from: 0, to: 100, first: 'to' });
    expect(drawn.dashCentre).toBe('dot');
    near(past({ from: 0, to: 100, first: 'to' }), 0, 21 * width - 5);
    // Run on equally, two cycles centred on a dash put a dash on both of its own ends already.
    expect(drawnLine({ from: 100, to: 100 }).dashCentre).toBeUndefined();
  });

  it('draws it between its ends at a size it is long enough at', () => {
    near(past({ from: 100, to: 100 }, 20 * FRAME_PX), 0, 0);
  });
});
