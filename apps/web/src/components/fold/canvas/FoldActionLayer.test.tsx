import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { FoldArrowSizes, FoldPreviewArrows } from '../../../fold/canvas/foldPreviewArrows';
import type { FoldActionGeometry } from '../../../fold/engine/foldEngineWire';
import { DEFAULT_ORISTUDIO_CP_LINE_WIDTH } from '../../../lib/creasePatternViewport';
import { applyPaperStylePolicy, PAPER_STYLE_POLICIES } from '../../../lib/paper/paperStyleResolve';
import { DEFAULT_PAPER_STYLE, PT_TO_CSS_PX } from '../../../lib/paper/paperStyle';
import {
  canvasDiagramInk,
  CP_CREASE_WIDTH_FACTOR,
  DIAGRAM_FISHTAIL_PUSH_INK,
  DIAGRAM_MARKS,
  DIAGRAM_PLEAT_INK,
  REFERENCES_VIEW_MARKS,
} from '../../../lib/stepDiagram/diagramInk';
import type { FoldPlacedArrowPicture } from '../../../fold/canvas/placed/foldPlacedArrow';
import { arcThroughPoints, type SheetPoint } from '../../../lib/stepDiagram/stepDiagramGeometry';
import type { StepDiagramPrimitive } from '../../../lib/stepDiagram/stepDiagramModel';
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
const PAPER = [{ polygon: SQUARE }];

/** 400 px to the unit, y up. */
const VIEW = { origin: [100, 500] as const, ex: [400, 0] as const, ey: [0, -400] as const };

/** The arrows of a step on a flat picture, laid in the state's own space. */
const laid = (...primitives: StepDiagramPrimitive[]): FoldPreviewArrows => ({
  space: { origin: { x: 0, y: 0 }, unit: 1 },
  drawnAt: () => ({ primitives, arrows: primitives.map((_, i) => i) }),
});

/** The points of an outline or a run of lines, off its path. */
const pointsOf = (path: Element | undefined) => {
  const numbers = (path?.getAttribute('d')?.match(/-?\d+(\.\d+)?/g) ?? []).map(Number);
  return numbers.flatMap((_, k) => (k % 2 === 0 ? [{ x: numbers[k]!, y: numbers[k + 1]! }] : []));
};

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

  it('draws its letters that size — larger than the print size it had', () => {
    act(() =>
      root.render(
        <FoldActionLayer
          action={null}
          letters={[{ kind: 'point', at: { x: 0.2, y: 0.2 }, letter: 'A' }]}
          view={VIEW as never}
          style={DEFAULT_PAPER_STYLE}
          cells={PAPER}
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
  });

  it('draws the push as Lang’s fishtail, on a flat picture and a 3D one alike: its tip stood off the engine’s, its own length beside the arrowheads, whatever the pen', () => {
    const push = { at: { x: 0.45, y: 0.05 }, toward: { x: 0.7, y: 0.3 } };
    const flat = {
      arrows: laid({
        kind: 'push-arrow',
        from: [push.at.x, push.at.y],
        to: [push.toward.x, push.toward.y],
        look: 'fishtail',
      }),
    };
    const in3d = { placed: { out: null, outline: SQUARE, direction: 'mountain', push } as const };
    const outlineOf = (picture: typeof flat | typeof in3d, style: typeof DEFAULT_PAPER_STYLE) => {
      act(() =>
        root.render(
          <FoldActionLayer
            action={null}
            {...picture}
            view={VIEW as never}
            style={style}
            cells={PAPER}
            ground="#ffffff"
          />
        )
      );
      return pointsOf([...host.querySelectorAll('path[stroke-miterlimit="10"]')].at(-1));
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
    for (const picture of [flat, in3d])
      for (const style of [DEFAULT_PAPER_STYLE, heavier]) {
        const outline = outlineOf(picture, style);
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
          cells={[]}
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

  it('takes a notch in the paper for the ground, where an arrow crossing it is inked', () => {
    const quarter = (x: number, y: number) => ({
      polygon: [
        { x, y },
        { x: x + 0.5, y },
        { x: x + 0.5, y: y + 0.5 },
        { x, y: y + 0.5 },
      ],
    });
    const arrows = laid({
      kind: 'one-way-arrow',
      out: arcThroughPoints([0.2, 0.9], [0.8, 0.8], [0.9, 0.2])!,
      fold: 'valley',
    });
    act(() =>
      root.render(
        <FoldActionLayer
          action={null}
          arrows={arrows}
          view={VIEW as never}
          style={DEFAULT_PAPER_STYLE}
          // The square without its upper right quarter.
          cells={[quarter(0, 0), quarter(0.5, 0), quarter(0, 0.5)]}
          ground="#202020"
        />
      )
    );
    const paper = [...host.querySelectorAll('defs [id$="-paper"] polygon')].map((ring) =>
      ring.getAttribute('points')!.split(' ')
    );
    expect(paper).toHaveLength(1);
    expect(paper[0]).toContain('300,300');
    expect(paper[0]).not.toContain('500,100');
    const [ground, over] = [...host.querySelectorAll('g[clip-path]')].map((copy) =>
      copy.querySelector('path')!.getAttribute('stroke')
    );
    expect(ground).not.toBe(over);
  });

  it('draws a flat step’s arrows where they were laid, in the pane’s pen and at its marks’ size however near the camera', () => {
    const asked: FoldArrowSizes[] = [];
    const arrows: FoldPreviewArrows = {
      // A space whose unit is two of the state's, from the state's point (0.5, 0.25).
      space: { origin: { x: 0.5, y: 0.25 }, unit: 2 },
      drawnAt: (sizes) => {
        asked.push(sizes);
        return {
          primitives: [
            { kind: 'point', at: [0.1, 0.1], style: 'normal' },
            {
              kind: 'one-way-arrow',
              out: arcThroughPoints([0.1, 0.1], [0.2, 0.25], [0.3, 0.1])!,
              fold: 'valley',
            },
          ],
          arrows: [1],
        };
      },
    };
    const pathsAt = (scale: number, panned = 0) => {
      act(() =>
        root.render(
          <FoldActionLayer
            action={null}
            arrows={arrows}
            view={{ origin: [100 + panned, 500], ex: [scale, 0], ey: [0, -scale] } as never}
            style={DEFAULT_PAPER_STYLE}
            cells={PAPER}
            ground="#ffffff"
          />
        )
      );
      // The circle an arrow stops at is the letters' to draw.
      expect(host.querySelector('circle')).toBeNull();
      const [shaft, head, ...more] = host.querySelectorAll('path');
      expect(more).toEqual([]);
      const at = (head!.getAttribute('d')!.match(/-?\d+(\.\d+)?/g) ?? []).map(Number);
      const [tip, wing, other] = [at.slice(0, 2), at.slice(2, 4), at.slice(6, 8)] as [
        number[],
        number[],
        number[],
      ];
      return {
        start: shaft!.getAttribute('d')!.split(' A ')[0],
        pen: Number(shaft!.getAttribute('stroke-width')),
        head: Math.hypot(
          tip[0]! - (wing[0]! + other[0]!) / 2,
          tip[1]! - (wing[1]! + other[1]!) / 2
        ),
      };
    };
    const sheetInk = canvasDiagramInk(DEFAULT_ORISTUDIO_CP_LINE_WIDTH);
    // From the state's (0.7, 0.45).
    const starts = { 400: 'M 380 320', 800: 'M 660 140' };
    for (const scale of [400, 800] as const) {
      const { start, pen, head } = pathsAt(scale);
      expect(start).toBe(starts[scale]);
      expect(pen).toBeCloseTo(DEFAULT_PAPER_STYLE.arrows.width * PT_TO_CSS_PX, 6);
      expect(head).toBeCloseTo(REFERENCES_VIEW_MARKS.arrowheadLength * sheetInk, 2);
      const { ink, ringRadius, pens } = asked.at(-1)!;
      // A diagram's arrowhead in that ink, and the pane's ring, on a space 2 × `scale` px to the unit.
      expect(ink * 2 * scale * DIAGRAM_MARKS.arrowheadLength).toBeCloseTo(
        REFERENCES_VIEW_MARKS.arrowheadLength * sheetInk,
        9
      );
      expect(ringRadius * 2 * scale).toBeCloseTo(REFERENCES_VIEW_MARKS.ringRadius * sheetInk, 9);
      // The pens the pane draws in, which one that goes under the paper is cut beside.
      const seen = applyPaperStylePolicy(DEFAULT_PAPER_STYLE, PAPER_STYLE_POLICIES.fold);
      for (const [pen, { width, color }] of [
        [pens.edge, seen.edges],
        [pens.valley, seen.valleyDiagramCreases],
        [pens.mountain, seen.mountainDiagramCreases],
        [pens.arrow, seen.arrows],
      ] as const) {
        expect(pen.width * 2 * scale).toBeCloseTo(width * PT_TO_CSS_PX, 9);
        expect(pen.color).toBe(color);
      }
    }
    // Moved but no nearer: drawn there as they were, nothing worked out again.
    expect(pathsAt(800, 30).start).toBe('M 690 140');
    expect(asked).toHaveLength(2);
  });

  it('on a 3D picture draws the picture’s arrow, its head as the eye reads it; none for null, and none of its own from the grip', () => {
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
            cells={PAPER}
            ground="#ffffff"
          />
        )
      );
    const starts = () =>
      [...host.querySelectorAll('path')]
        .map((path) => path.getAttribute('d') ?? '')
        .filter((d) => d.includes(' A '));
    // Flat: the arrows are the step's (`arrows`), and there are none here.
    render(undefined);
    expect(host.querySelector('[data-fold-action]')).toBeNull();
    // 3D: the picture's arc, from (0.1, 0.1): (140, 460) on the canvas.
    render({ out, outline: SQUARE, direction: 'valley' });
    expect(starts().every((d) => d.startsWith('M 140 460'))).toBe(true);
    expect(starts()).not.toHaveLength(0);
    const valley = host.innerHTML;
    // The head as the eye reads the fold, whatever the picture's letter.
    render({ out, outline: SQUARE, direction: 'mountain' });
    expect(host.innerHTML).not.toBe(valley);
    // A 3D picture with no arrow to place: none.
    render(null);
    expect(host.querySelector('[data-fold-action]')).toBeNull();
  });

  it('draws a compound fold’s pleat: a bolt in the arrow’s pen, stepping across as far beside its head as a diagram’s', () => {
    const pleat = { from: { x: 0.2, y: 0.5 }, to: { x: 0.8, y: 0.5 }, kinks: 1 };
    const render = (picture: {
      arrows?: FoldPreviewArrows;
      placed?: FoldPlacedArrowPicture | null;
    }) =>
      act(() =>
        root.render(
          <FoldActionLayer
            // What the engine says of the fold, which on its own draws nothing.
            action={{
              kind: 'fold',
              direction: 'valley',
              line: null,
              spans: [],
              moving: [1],
              grip: null,
              pleat,
            }}
            {...picture}
            view={VIEW as never}
            style={DEFAULT_PAPER_STYLE}
            cells={PAPER}
            ground="#ffffff"
          />
        )
      );
    const bolt = () =>
      [...host.querySelectorAll('path')].find(
        (path) => path.getAttribute('stroke-linejoin') === 'miter'
      );
    // Nothing else to draw, and still drawn.
    render({ placed: { out: null, outline: SQUARE, direction: 'valley', pleat } });
    expect(bolt()).toBeDefined();
    render({});
    expect(host.querySelector('[data-fold-action]')).toBeNull();
    render({
      arrows: laid({
        kind: 'pleat-arrow',
        from: [pleat.from.x, pleat.from.y],
        to: [pleat.to.x, pleat.to.y],
        kinks: pleat.kinks,
        mirrored: false,
      }),
    });
    const across = pointsOf(bolt()).map(({ y }) => y);
    const head =
      REFERENCES_VIEW_MARKS.arrowheadLength * canvasDiagramInk(DEFAULT_ORISTUDIO_CP_LINE_WIDTH);
    const ink = head / DIAGRAM_MARKS.arrowheadLength;
    expect((Math.max(...across) - Math.min(...across)) / ink).toBeGreaterThan(
      DIAGRAM_PLEAT_INK.step * 0.9
    );
  });

  it('stands a letter off an arrow over its place, and moves no other', () => {
    const letters = [
      { kind: 'point', at: { x: 0.2, y: 0.8 }, letter: 'P' },
      { kind: 'point', at: { x: 0.5, y: 0.5 }, letter: 'Q' },
    ] as const;
    const placesWith = (arrows: FoldPreviewArrows | null) => {
      act(() =>
        root.render(
          <FoldActionLayer
            action={null}
            arrows={arrows}
            letters={letters}
            view={VIEW as never}
            style={DEFAULT_PAPER_STYLE}
            cells={PAPER}
            ground="#ffffff"
          />
        )
      );
      const place = (letter: string) => {
        const text = [...host.querySelectorAll('text')].find((each) => each.textContent === letter);
        return { x: Number(text!.getAttribute('x')), y: Number(text!.getAttribute('y')) };
      };
      return { p: place('P'), q: place('Q') };
    };
    const alone = placesWith(null);
    // Q, in the middle of the sheet, is straight above its point, which is at (300, 300).
    expect(alone.q.x).toBeCloseTo(300, 6);
    expect(alone.q.y).toBeLessThan(300);
    // An arrow from P round onto Q from above.
    const from: SheetPoint = [0.2, 0.8];
    const onto = laid({
      kind: 'one-way-arrow',
      out: arcThroughPoints(from, [0.42, 0.72], [0.5, 0.5])!,
      fold: 'valley',
    });
    const beside = placesWith(onto);
    expect(beside.p).toEqual(alone.p);
    expect(Math.abs(beside.q.x - 300)).toBeGreaterThan(3);
    // Nor when it comes in from the other side.
    const clear = laid({
      kind: 'one-way-arrow',
      out: arcThroughPoints(from, [0.3, 0.4], [0.5, 0.5])!,
      fold: 'valley',
    });
    expect(placesWith(clear)).toEqual(alone);
  });
});
