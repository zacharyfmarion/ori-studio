import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createGlStateMachine } from '@treemaker/origami-simulator/testing';
import type { PaperScene, ScenePoint } from '../../lib/paper/paperScene';
import { face, line, sceneOf, SQUARE } from '../../lib/paper/paperScene.fixtures';
import {
  DEFAULT_PAPER_STYLE,
  PT_TO_CSS_PX,
  type PaperStyle,
  type Pen,
} from '../../lib/paper/paperStyle';
import { mmToCssPx } from '../../lib/paper/paperSvg';
import { FOLD_VIDEO_SIZES } from './foldVideo';
import { foldVideoLayout, type FoldVideoBox } from './foldVideoLayout';
import { FoldVideoPatternOverPaper } from './foldVideoPatternOverPaper';

interface Stroke {
  color: string;
  width: number;
  points: ScenePoint[];
  dash: number[];
  offset: number;
}

/** What the pattern was last drawn with, in the picture's own pixels. */
let strokes: Stroke[] = [];

/** A canvas that keeps the strokes made on it. */
class StandInCanvas {
  private points: ScenePoint[] = [];
  private dash: number[] = [];
  private readonly pen = {
    canvas: this,
    strokeStyle: '',
    lineWidth: 1,
    lineDashOffset: 0,
    beginPath: () => {
      this.points = [];
    },
    moveTo: (x: number, y: number) => this.points.push([x, y]),
    lineTo: (x: number, y: number) => this.points.push([x, y]),
    stroke: () => {
      const { strokeStyle: color, lineWidth: width, lineDashOffset: offset } = this.pen;
      strokes.push({ color, width, points: this.points, dash: this.dash, offset });
    },
    fillRect: () => {
      strokes = [];
    },
    translate: () => undefined,
    closePath: () => undefined,
    fill: () => undefined,
    setLineDash: (runs: number[]) => {
      this.dash = runs;
    },
  };

  constructor(
    public width: number,
    public height: number
  ) {}

  getContext() {
    return this.pen;
  }
}

beforeEach(() => vi.stubGlobal('OffscreenCanvas', StandInCanvas));
afterEach(() => vi.unstubAllGlobals());

/** A sheet folded across its middle, with a crease it has already. */
function patternOf(width = 100, height = 100): PaperScene {
  const corners: ScenePoint[] = [
    [0, 0],
    [width, 0],
    [width, height],
    [0, height],
  ];
  return sceneOf([
    face([corners]),
    line('aux', [0, height / 4], [width, height / 4]),
    line('diagram-valley', [0, height / 2], [width, height / 2]),
  ]);
}

const ABOVE = { captions: true, pattern: 'above', phone: true } as const;
const FIRST = {
  pattern: patternOf(),
  style: DEFAULT_PAPER_STYLE,
  background: '#ffffff',
  size: FOLD_VIDEO_SIZES.tall,
};

/** A painter that says how often it has drawn a pattern, and which pixels of the picture one takes up. */
function easel() {
  const machine = createGlStateMachine();
  const painter = new FoldVideoPatternOverPaper(machine.gl);
  return {
    drawn: () => machine.calls.get('texImage2D') ?? 0,
    draw({ pattern, style, background, size }: typeof FIRST): FoldVideoBox {
      const box = foldVideoLayout(ABOVE, size).pattern!;
      painter.draw({ step: 0, pattern, box }, style, background, size);
      const event = machine.events.at(-1)!;
      if (event.kind !== 'draw') throw new Error('Nothing was laid over the picture.');
      const [x, up, width, height] = event.draw.state.viewport;
      return { x, y: size.height - up - height, width, height };
    },
  };
}

/** Where ink lies along a crease the step folds that is so many widths of its pen long: from which width to which. */
function inkAlong(role: 'diagram-mountain' | 'diagram-valley', widths: number): string {
  const drawn = (length: number): Stroke => {
    const crease = line(role, [0, 50], [length, 50]);
    easel().draw({ ...FIRST, pattern: sceneOf([face([SQUARE]), crease]) });
    return strokes.at(-1)!;
  };
  const across = drawn(100);
  const [[from], [to]] = across.points as [ScenePoint, ScenePoint];
  const { width, dash, offset } = drawn((100 * widths * across.width) / (to - from));
  const ink: string[] = [];
  let at = -offset / width;
  for (let run = 0; at < widths; run += 1) {
    const next = at + dash[run % dash.length]! / width;
    const ends = [Math.max(at, 0), Math.min(next, widths)].map((end) => Number(end.toFixed(6)));
    if (run % 2 === 0 && next > 0) ink.push(ends.join('-'));
    at = next;
  }
  return ink.join(' ');
}

const strokeOf = (pen: Pen) => strokes.find(({ color }) => color === pen.color);
const middle = ({ x, y, width, height }: FoldVideoBox) => [x + width / 2, y + height / 2] as const;

describe('drawing a crease pattern next to the model', () => {
  it.each([
    ['a square', 100, 100],
    ['a long strip', 400, 100],
    ['a tall sheet', 50, 100],
  ])('gives %s as much of its room as it can, edges and all, in the middle of it', (_, w, h) => {
    const { pattern: room } = foldVideoLayout(ABOVE, FIRST.size);
    const taken = easel().draw({ ...FIRST, pattern: patternOf(w, h) });
    const [wide, high] = [taken.width / room!.width, taken.height / room!.height];
    expect(Math.max(wide, high)).toBeCloseTo(1, 2);
    middle(taken).forEach((at, axis) =>
      expect(Math.abs(at - middle(room!)[axis]!)).toBeLessThanOrEqual(1)
    );
    const [[left, top], , [right, bottom]] = strokes[0]!.points as [
      ScenePoint,
      ScenePoint,
      ScenePoint,
    ];
    expect((right - left) / (bottom - top)).toBeCloseTo(w / h, 9);
    const pen = (DEFAULT_PAPER_STYLE.edges.width * 1080) / 405;
    expect(left - taken.x).toBeGreaterThanOrEqual(pen / 2);
    expect(taken.y + taken.height - bottom).toBeGreaterThanOrEqual(pen / 2);
  });

  it.each([1080, 2160])(
    'has each line as heavy as the same line on the model, in a picture %d wide',
    (width) => {
      const pen = (color: string, points: number): Pen => ({
        ...DEFAULT_PAPER_STYLE.edges,
        color,
        width: points,
      });
      const style: PaperStyle = {
        ...DEFAULT_PAPER_STYLE,
        edges: pen('#000001', 0.5),
        mountainFolds: pen('#000002', 0.25),
        valleyFolds: pen('#000003', 0.6),
        mountainDiagramCreases: pen('#000004', 0.75),
        valleyDiagramCreases: pen('#000005', 1.2),
        auxCreases: { visible: true, pen: pen('#000006', 0.25) },
      };
      const roles = [
        'edge',
        'mountain',
        'valley',
        'diagram-mountain',
        'diagram-valley',
        'aux',
      ] as const;
      const lines = roles.map((role, k) => line(role, [0, 10 * k], [100, 10 * k]));
      const size = { width, height: (width * 16) / 9 };
      easel().draw({ ...FIRST, pattern: sceneOf(lines), style, size });

      /** The paper's lines there: a point is a 405th of the picture. */
      const onPaper = (points: number) => (points * width) / 405;
      /** Its marks: as on a card, 50 mm across, that is three quarters of the picture. */
      const inMarks = (points: number) => (0.75 * points * PT_TO_CSS_PX * width) / mmToCssPx(50);
      const near = (px: number) => expect.closeTo(px, 9) as number;
      expect(strokes.map((stroke) => [stroke.color, stroke.width])).toEqual(
        expect.arrayContaining([
          ['#000001', near(onPaper(0.5))],
          // A fold is an edge there: in that pen where its own is thinner.
          ['#000002', near(onPaper(0.5))],
          ['#000003', near(onPaper(0.6))],
          ['#000004', near(inMarks(0.75))],
          ['#000005', near(inMarks(1.2))],
          ['#000006', near(onPaper(0.25))],
        ])
      );
    }
  );

  it.each([
    ['valley', 14, '0-3 5-9 11-14'],
    ['valley', 3, '0.7-2.3'],
    ['mountain', 20, '0-1 3-4 6-14 16-17 19-20'],
    ['mountain', 13, '0-4.5 6.1-6.9 8.5-13'],
  ] as const)('shows a new %s as one, %d widths of its pen long', (fold, widths, ink) => {
    expect(inkAlong(`diagram-${fold}`, widths)).toBe(ink);
  });

  it('shows the creases the paper has already, though the style hides a model’s', () => {
    const { pen } = DEFAULT_PAPER_STYLE.auxCreases;
    const style = { ...DEFAULT_PAPER_STYLE, auxCreases: { visible: false, pen } };
    easel().draw({ ...FIRST, style });
    expect(strokeOf(pen)).toBeDefined();
  });

  it('is drawn once, and again for another step, style, background or size', () => {
    const { draw, drawn } = easel();
    let shown = FIRST;
    [
      {},
      { pattern: patternOf() },
      { style: { ...DEFAULT_PAPER_STYLE } },
      { background: '#000000' },
      { size: { width: 540, height: 960 } },
    ].forEach((change, k) => {
      shown = { ...shown, ...change };
      draw(shown);
      draw(shown);
      expect(drawn()).toBe(k + 1);
    });
  });
});
