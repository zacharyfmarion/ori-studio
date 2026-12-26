import { describe, expect, it } from 'vitest';
import { drawPaperScene, type PaperCanvasContext } from './paperCanvas';
import { builtInPaperPreset } from './paperPresets';
import type { ScenePoint } from './paperScene';
import { SQUARE, face, line, markup, sceneOf } from './paperScene.fixtures';
import { DEFAULT_PAPER_STYLE, type PaperStyle } from './paperStyle';
import { paperSceneSvgBody } from './paperSvg';

const DIAGRAM = builtInPaperPreset('diagram').style;
/** Hides the aux creases, and pulls the others back from the edges. */
const BARE: PaperStyle = {
  ...DIAGRAM,
  erode: 0.05,
  auxCreases: { ...DIAGRAM.auxCreases, visible: false },
};

const PAGE = {
  project: ([x, y]: ScenePoint): ScenePoint => [3 * x + 7, 3 * y + 5],
  unitsPerPt: 8 / 3,
  foldedFigure: false,
};

const num = (value: number) => value.toFixed(2);

/** A canvas that writes down what is drawn on it, as the SVG page would. */
function standInCanvas(): PaperCanvasContext & { drawn: string[] } {
  const drawn: string[] = [];
  let points: ScenePoint[] = [];
  let [path, filled, dash] = ['', '', ''];
  const go = (step: string) => (x: number, y: number) => {
    points.push([x, y]);
    path += `${step}${num(x)},${num(y)}`;
  };
  const context: PaperCanvasContext & { drawn: string[] } = {
    drawn,
    fillStyle: '',
    strokeStyle: '',
    lineWidth: 1,
    lineCap: 'butt',
    lineJoin: 'miter',
    lineDashOffset: 0,
    beginPath: () => {
      points = [];
      path = filled = '';
    },
    moveTo: go('M'),
    lineTo: go('L'),
    closePath: () => {
      path += 'Z';
    },
    arc: (x, y, radius, from, to) => {
      expect(to - from).toBeCloseTo(2 * Math.PI, 12);
      path = `cx="${num(x)}" cy="${num(y)}" r="${num(radius)}"`;
    },
    fill: (rule) => {
      const fill = `fill="${String(context.fillStyle)}"`;
      if (path.startsWith('cx')) drawn.push(`  <circle ${path} ${fill}/>`);
      else filled = `${rule === 'evenodd' ? ' fill-rule="evenodd"' : ''} ${fill}`;
    },
    setLineDash: (runs) => {
      dash = Array.from(runs, num).join(' ');
    },
    stroke: () => {
      expect(context.lineJoin).toBe('round');
      const pen = `stroke="${String(context.strokeStyle)}" stroke-width="${num(context.lineWidth)}"`;
      if (filled) {
        expect(dash).toBe('');
        drawn.push(`  <path d="${path}"${filled} ${pen}/>`);
        return;
      }
      const [[x1, y1], [x2, y2]] = points as [ScenePoint, ScenePoint];
      const dashes = dash
        ? ` stroke-dasharray="${dash}" stroke-dashoffset="${num(context.lineDashOffset)}"`
        : '';
      drawn.push(
        `  <line x1="${num(x1)}" y1="${num(y1)}" x2="${num(x2)}" y2="${num(y2)}" ` +
          `${pen} stroke-linecap="${context.lineCap}"${dashes}/>`
      );
    },
  };
  return context;
}

const HOLE: ScenePoint[] = [
  [30, 30],
  [30, 60],
  [60, 60],
  [60, 30],
];

const SCENE = sceneOf([
  face([SQUARE, HOLE], { side: 'back' }),
  face([HOLE], { outline: 'edge', shade: 0.8 }),
  face([HOLE], { outline: 'diagram-mountain' }),
  face([SQUARE], { hidden: true }),
  line('aux', [20, 0], [20, 100], { onBoundary: [true, false] }),
  line('mountain', [0, 50], [100, 50], { onBoundary: [true, true] }),
  line('diagram-valley', [10, 10], [90, 35]),
  line('diagram-mountain', [10, 20], [90, 45], { dashCentre: 'dot' }),
  line('valley', [0, 0], [50, 50], { joined: [true, false] }),
  line('valley', [50, 50], [100, 80], { joined: [true, true] }),
  line('valley', [100, 80], [100, 80.01], { joined: [true, true] }),
]);

describe('drawPaperScene', () => {
  it.each([
    ['default', DEFAULT_PAPER_STYLE],
    ['diagram', DIAGRAM],
    ['bare', BARE],
  ])('draws what the SVG page says, line for line, in the %s style', (_, style) => {
    const canvas = standInCanvas();
    drawPaperScene(canvas, SCENE, style, PAGE);
    expect(canvas.drawn.join('\n')).toBe(
      paperSceneSvgBody(SCENE, style, { ...PAGE, keepHiddenFaces: false })
    );
  });

  it('refuses markup, which only a page can hold', () => {
    const scene = sceneOf([markup('<path d="M0 0L1 1"/>')]);
    const canvas = standInCanvas();
    expect(() => drawPaperScene(canvas, scene, DEFAULT_PAPER_STYLE, PAGE)).toThrow(/SVG/);
  });
});
