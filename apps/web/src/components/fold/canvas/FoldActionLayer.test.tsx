import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { FoldActionGeometry } from '../../../fold/engine/foldEngineWire';
import { DEFAULT_ORISTUDIO_CP_LINE_WIDTH } from '../../../lib/creasePatternViewport';
import { applyPaperStylePolicy, PAPER_STYLE_POLICIES } from '../../../lib/paper/paperStyleResolve';
import { DEFAULT_PAPER_STYLE, PT_TO_CSS_PX } from '../../../lib/paper/paperStyle';
import {
  canvasDiagramInk,
  CP_CREASE_WIDTH_FACTOR,
  DIAGRAM_FISHTAIL_PUSH_INK,
  DIAGRAM_MARKS,
  REFERENCES_VIEW_MARKS,
} from '../../../lib/stepDiagram/diagramInk';
import type { FoldPlacedArrowPicture } from '../../../fold/canvas/placed/foldPlacedArrow';
import { arcThroughPoints } from '../../../lib/stepDiagram/stepDiagramGeometry';
import { FoldActionLayer, foldActionMarks } from './FoldActionLayer';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let host: HTMLDivElement;
let root: Root;

beforeEach(() => {
  host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host);
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
});

/** The References view's letter, on screen: what the folded pane's must match. */
const REFERENCES_LETTER_PX =
  REFERENCES_VIEW_MARKS.labelSize * canvasDiagramInk(DEFAULT_ORISTUDIO_CP_LINE_WIDTH);

const SQUARE = [
  { x: 0, y: 0 },
  { x: 1, y: 0 },
  { x: 1, y: 1 },
  { x: 0, y: 1 },
];

/** 400 px to the unit, y up. */
const VIEW = { origin: [100, 500] as const, ex: [400, 0] as const, ey: [0, -400] as const };

describe('FoldActionLayer', () => {
  it('sizes letters, rings and arrowheads like the References view whatever the pen it draws with', () => {
    for (const ink of [0.4, 1, 2.5]) {
      const marks = foldActionMarks(ink);
      for (const mark of ['labelSize', 'ringRadius', 'arrowheadLength'] as const) {
        expect(marks[mark] * ink).toBeCloseTo(
          REFERENCES_VIEW_MARKS[mark] * canvasDiagramInk(DEFAULT_ORISTUDIO_CP_LINE_WIDTH),
          9
        );
      }
    }
  });

  it('draws its letters that size — larger than the print size it had — and a reverse fold’s push', () => {
    const action: FoldActionGeometry = {
      kind: 'fold',
      direction: 'mountain',
      line: [
        { x: 0, y: 0.5 },
        { x: 1, y: 0.5 },
      ],
      spans: [],
      moving: [1],
      grip: { at: { x: 0.8, y: 0.3 }, image: { x: 0.8, y: 0.7 }, hidden_at: 0, hidden_image: null },
      push: { at: { x: 0.45, y: 0.05 }, toward: { x: 0.7, y: 0.3 } },
    };
    act(() =>
      root.render(
        <FoldActionLayer
          action={action}
          letters={[{ kind: 'point', at: { x: 0.2, y: 0.2 }, letter: 'A' }]}
          view={VIEW as never}
          style={DEFAULT_PAPER_STYLE}
          outline={SQUARE}
          ground="#ffffff"
        />
      )
    );
    const label = [...host.querySelectorAll('text')].find((text) => text.textContent === 'A');
    const size = Number(label?.getAttribute('font-size'));
    expect(size).toBeCloseTo(REFERENCES_LETTER_PX, 6);
    // The style's own edge pen gave the old, unreadable size.
    const seen = applyPaperStylePolicy(DEFAULT_PAPER_STYLE, PAPER_STYLE_POLICIES.fold);
    const printInk = canvasDiagramInk((seen.edges.width * PT_TO_CSS_PX) / CP_CREASE_WIDTH_FACTOR);
    expect(size).toBeGreaterThan(DIAGRAM_MARKS.labelSize * printInk);
    // The push is drawn: a hollow outline, filled with the paper and stroked, beside the fold's arrow.
    const withPush = host.querySelectorAll('path').length;
    const { push: _push, ...plain } = action;
    act(() =>
      root.render(
        <FoldActionLayer
          action={plain}
          view={VIEW as never}
          style={DEFAULT_PAPER_STYLE}
          outline={SQUARE}
          ground="#ffffff"
        />
      )
    );
    expect(withPush - host.querySelectorAll('path').length).toBeGreaterThanOrEqual(2);
  });

  it('draws the push as Lang’s fishtail: its tip stood off the engine’s, its own length beside the arrowheads, whatever the pen', () => {
    const action: FoldActionGeometry = {
      kind: 'fold',
      direction: 'mountain',
      line: [
        { x: 0, y: 0.5 },
        { x: 1, y: 0.5 },
      ],
      spans: [],
      moving: [1],
      grip: null,
      push: { at: { x: 0.45, y: 0.05 }, toward: { x: 0.7, y: 0.3 } },
    };
    const outlineOf = (style: typeof DEFAULT_PAPER_STYLE) => {
      act(() =>
        root.render(
          <FoldActionLayer
            action={action}
            view={VIEW as never}
            style={style}
            outline={SQUARE}
            ground="#ffffff"
          />
        )
      );
      const stroked = [...host.querySelectorAll('path[stroke-miterlimit="10"]')].at(-1);
      const numbers = (stroked?.getAttribute('d')?.match(/-?\d+(\.\d+)?/g) ?? []).map(Number);
      return numbers.flatMap((_, k) =>
        k % 2 === 0 ? [{ x: numbers[k]!, y: numbers[k + 1]! }] : []
      );
    };
    // On screen: 400 px to the unit, y up.
    const pushed = { x: 100 + 400 * 0.7, y: 500 - 400 * 0.3 };
    const way = { x: Math.SQRT1_2, y: -Math.SQRT1_2 };
    // As large as the References view's arrowheads make it, at the size print gives an arrowhead.
    const scale =
      (REFERENCES_VIEW_MARKS.arrowheadLength * canvasDiagramInk(DEFAULT_ORISTUDIO_CP_LINE_WIDTH)) /
      DIAGRAM_MARKS.arrowheadLength;
    const length = DIAGRAM_FISHTAIL_PUSH_INK.length * scale;
    // Its tip short of the engine's by its gap, at the same scale.
    const standoff = DIAGRAM_FISHTAIL_PUSH_INK.standoff * scale;
    const tip = { x: pushed.x - way.x * standoff, y: pushed.y - way.y * standoff };
    const heavier = {
      ...DEFAULT_PAPER_STYLE,
      edges: { ...DEFAULT_PAPER_STYLE.edges, width: DEFAULT_PAPER_STYLE.edges.width * 3 },
    };
    for (const style of [DEFAULT_PAPER_STYLE, heavier]) {
      const outline = outlineOf(style);
      expect(outline[0]!.x).toBeCloseTo(tip.x, 2);
      expect(outline[0]!.y).toBeCloseTo(tip.y, 2);
      const behind = Math.max(
        ...outline.map((point) => -((point.x - tip.x) * way.x + (point.y - tip.y) * way.y))
      );
      expect(behind).toBeCloseTo(length, 2);
    }
    // Not stretched back to where the engine's push starts.
    expect(length).toBeLessThan(400 * 0.25 * Math.SQRT2 * 0.5);
  });

  it('draws each visible crease in its diagram pen, including while the action arrows are pending', () => {
    const line = [
      { x: 0.25, y: 0.5 },
      { x: 0.75, y: 0.75 },
    ] as const;
    const style = {
      ...DEFAULT_PAPER_STYLE,
      valleyDiagramCreases: {
        ...DEFAULT_PAPER_STYLE.valleyDiagramCreases,
        color: '#345678',
        width: 1.5,
        dash: [3, 2],
      },
      mountainDiagramCreases: {
        ...DEFAULT_PAPER_STYLE.mountainDiagramCreases,
        color: '#654321',
        width: 3,
        dash: null,
      },
    };
    act(() =>
      root.render(
        <FoldActionLayer
          action={null}
          placed={null}
          creases={[
            { line, letter: 'valley' },
            { line, letter: 'mountain' },
          ]}
          view={VIEW as never}
          style={style}
          outline={[]}
          ground="#ffffff"
        />
      )
    );
    const valley = host.querySelector('[data-fold-preview-crease="valley"]')!;
    expect(valley.getAttribute('stroke')).toBe('#345678');
    expect(valley.getAttribute('stroke-dasharray')).toBe('6 4');
    expect(['x1', 'y1', 'x2', 'y2'].map((a) => valley.getAttribute(a))).toEqual([
      '200',
      '300',
      '400',
      '200',
    ]);
    const mountain = host.querySelector('[data-fold-preview-crease="mountain"]')!;
    expect(mountain.getAttribute('stroke')).toBe('#654321');
    expect(mountain.getAttribute('stroke-width')).toBe('4');
    expect(mountain.hasAttribute('stroke-dasharray')).toBe(false);
  });

  it('on a 3D picture draws the picture’s arrow, never the flat frame’s, its head as the eye reads it; none for null', () => {
    const action: FoldActionGeometry = {
      kind: 'fold',
      direction: 'valley',
      line: null,
      spans: [],
      moving: [1],
      grip: { at: { x: 0.8, y: 0.3 }, image: { x: 0.8, y: 0.7 }, hidden_at: 0, hidden_image: null },
    };
    const out = arcThroughPoints([0.1, 0.1], [0.2, 0.25], [0.3, 0.1])!;
    const render = (placed: FoldPlacedArrowPicture | null | undefined) =>
      act(() =>
        root.render(
          <FoldActionLayer
            action={action}
            placed={placed}
            view={VIEW as never}
            style={DEFAULT_PAPER_STYLE}
            outline={SQUARE}
            ground="#ffffff"
          />
        )
      );
    const starts = () =>
      [...host.querySelectorAll('path')]
        .map((path) => path.getAttribute('d') ?? '')
        .filter((d) => d.includes(' A '));
    // Flat: the grip's arc, from (0.8, 0.3): (420, 380) on the canvas.
    render(undefined);
    expect(starts().some((d) => d.startsWith('M 420 380'))).toBe(true);
    // 3D: the picture's arc, from (0.1, 0.1): (140, 460); the flat one is gone.
    render({ out, outline: SQUARE, direction: 'valley' });
    expect(starts().some((d) => d.startsWith('M 140 460'))).toBe(true);
    expect(starts().some((d) => d.startsWith('M 420 380'))).toBe(false);
    const valley = host.innerHTML;
    // The head as the eye reads the fold, whatever the picture's letter.
    render({ out, outline: SQUARE, direction: 'mountain' });
    expect(host.innerHTML).not.toBe(valley);
    // A 3D picture with no arrow to place: none, and no flat one in its stead.
    render(null);
    expect(host.querySelector('[data-fold-action]')).toBeNull();
  });

  it('draws a compound fold’s pleat: a bolt in the arrow’s pen with its head, alone or beside the arrow', () => {
    const action: FoldActionGeometry = {
      kind: 'fold',
      direction: 'valley',
      line: null,
      spans: [],
      moving: [1],
      grip: null,
      pleat: { from: { x: 0.2, y: 0.5 }, to: { x: 0.8, y: 0.5 }, kinks: 1 },
    };
    const render = (shown: FoldActionGeometry) =>
      act(() =>
        root.render(
          <FoldActionLayer
            action={shown}
            view={VIEW as never}
            style={DEFAULT_PAPER_STYLE}
            outline={SQUARE}
            ground="#ffffff"
          />
        )
      );
    render(action);
    // Nothing else to draw, and still drawn: its shaft and its head.
    expect(host.querySelector('[data-fold-action]')).not.toBeNull();
    const shafts = [...host.querySelectorAll('path')].filter(
      (path) => path.getAttribute('stroke-linejoin') === 'miter'
    );
    expect(shafts.length).toBeGreaterThan(0);
    const { pleat: _pleat, ...without } = action;
    render(without);
    expect(host.querySelector('[data-fold-action]')).toBeNull();
  });
});
