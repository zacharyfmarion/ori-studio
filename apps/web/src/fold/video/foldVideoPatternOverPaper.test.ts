import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createGlStateMachine } from '@treemaker/origami-simulator/testing';
import type { PaperScene, ScenePoint } from '../../lib/paper/paperScene';
import { face, line, sceneOf } from '../../lib/paper/paperScene.fixtures';
import { DEFAULT_PAPER_STYLE, type Pen } from '../../lib/paper/paperStyle';
import { FOLD_VIDEO_SIZES } from './foldVideo';
import { foldVideoLayout, type FoldVideoBox } from './foldVideoLayout';
import { FoldVideoPatternOverPaper } from './foldVideoPatternOverPaper';

interface Stroke {
  color: string;
  width: number;
  points: ScenePoint[];
}

/** What the pattern was last drawn with, in the picture's own pixels. */
let strokes: Stroke[] = [];

/** A canvas that keeps the strokes made on it. */
class StandInCanvas {
  private points: ScenePoint[] = [];
  private readonly pen = {
    canvas: this,
    strokeStyle: '',
    lineWidth: 1,
    beginPath: () => {
      this.points = [];
    },
    moveTo: (x: number, y: number) => this.points.push([x, y]),
    lineTo: (x: number, y: number) => this.points.push([x, y]),
    stroke: () => {
      const { strokeStyle: color, lineWidth: width } = this.pen;
      strokes.push({ color, width, points: this.points });
    },
    fillRect: () => {
      strokes = [];
    },
    translate: () => undefined,
    closePath: () => undefined,
    fill: () => undefined,
    setLineDash: () => undefined,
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
    'has the model’s pens in a picture %d wide: a point is a 405th of that',
    (width) => {
      easel().draw({ ...FIRST, size: { width, height: (width * 16) / 9 } });
      const pen = DEFAULT_PAPER_STYLE.valleyDiagramCreases;
      expect(strokeOf(pen)!.width).toBeCloseTo((pen.width * width) / 405, 9);
    }
  );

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
