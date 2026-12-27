import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createGlStateMachine } from '@treemaker/origami-simulator/testing';
import type { PaperScene, ScenePoint } from '../../lib/paper/paperScene';
import { face, line, sceneOf } from '../../lib/paper/paperScene.fixtures';
import { FOLD_VIDEO_SIZES } from './foldVideo';
import { foldVideoLayout, type FoldVideoBox } from './foldVideoLayout';
import { FoldVideoPatternOverPaper } from './foldVideoPatternOverPaper';

interface Stroke {
  color: string;
  width: number;
  points: ScenePoint[];
  dash: number[];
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
    beginPath: () => {
      this.points = [];
    },
    moveTo: (x: number, y: number) => this.points.push([x, y]),
    lineTo: (x: number, y: number) => this.points.push([x, y]),
    stroke: () => {
      const { strokeStyle: color, lineWidth: width } = this.pen;
      strokes.push({ color, width, points: this.points, dash: this.dash });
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
  background: '#ffffff',
  size: FOLD_VIDEO_SIZES.tall,
};

/** A painter that says how often it has drawn a pattern, and which pixels of the picture one takes up. */
function easel() {
  const machine = createGlStateMachine();
  const painter = new FoldVideoPatternOverPaper(machine.gl);
  return {
    drawn: () => machine.calls.get('texImage2D') ?? 0,
    draw({ pattern, background, size }: typeof FIRST): FoldVideoBox {
      const box = foldVideoLayout(ABOVE, size).pattern!;
      painter.draw({ step: 0, pattern, box }, background, size);
      const event = machine.events.at(-1)!;
      if (event.kind !== 'draw') throw new Error('Nothing was laid over the picture.');
      const [x, up, width, height] = event.draw.state.viewport;
      return { x, y: size.height - up - height, width, height };
    },
  };
}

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
    const pen = Math.max(...strokes.map((stroke) => stroke.width));
    expect(left - taken.x).toBeGreaterThanOrEqual(pen / 2);
    expect(taken.y + taken.height - bottom).toBeGreaterThanOrEqual(pen / 2);
  });

  it.each([1080, 2160])(
    'tells mountains from valleys by color alone, and what the step folds by its weight, in a picture %d wide',
    (width) => {
      const looks = [
        ['aux', '#d3d5da', 0.35],
        ['mountain', '#f2aeb0', 0.5],
        ['valley', '#adc4f1', 0.5],
        ['diagram-mountain', '#db1f24', 1.125],
        ['diagram-valley', '#1c5cd9', 1.125],
        ['edge', '#231f20', 0.5],
      ] as const;
      const lines = looks.map(([role], k) => line(role, [0, 10 * k], [100, 10 * k]));
      const size = { width, height: (width * 16) / 9 };
      easel().draw({ ...FIRST, pattern: sceneOf(lines), size });
      expect(strokes.map(({ color, width, dash }) => [color, width, dash])).toEqual(
        // A point is a 405th of the picture.
        looks.map(([, color, points]) => [color, expect.closeTo((points * width) / 405, 9), []])
      );
    }
  );

  it('is drawn once, and again for another step, background or size', () => {
    const { draw, drawn } = easel();
    let shown = FIRST;
    [
      {},
      { pattern: patternOf() },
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
