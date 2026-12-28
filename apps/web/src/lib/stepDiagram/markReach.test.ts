import { describe, expect, it } from 'vitest';
import { HEAD_TUCK_MM } from './arrowheadUnder';
import { DIAGRAM_LINE_INK, DIAGRAM_REPEAT_INK, DIAGRAM_WHITE_ARROW_INK } from './diagramInk';
import { EDGE_HOOK_REACH_MM, HOOK_INK_MM } from './hookedArrowGeometry';
import { arrowRuns, markReach, type DiagramMarkPrimitive } from './markReach';
import {
  arcThroughPoints,
  createOverlayProjector,
  pathArrowPath,
  type DiagramCubic,
  type SheetPoint,
} from './stepDiagramGeometry';

/** The box a mark's ink takes, as a page measures it. */
function reachBox(primitive: DiagramMarkPrimitive, ink: number) {
  const project = createOverlayProjector({ origin: [0, 0], ex: [400, 0], ey: [0, -400] }, ink);
  const box = { minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity };
  markReach(primitive, project, [], (x, y, pad) => {
    box.minX = Math.min(box.minX, x - pad);
    box.minY = Math.min(box.minY, y - pad);
    box.maxX = Math.max(box.maxX, x + pad);
    box.maxY = Math.max(box.maxY, y + pad);
  });
  return box;
}

describe('a repeat arrow’s reach', () => {
  it('takes half its pen past every stroke’s end, and its head’s tip mitred out past that', () => {
    const ink = 2;
    const pen = DIAGRAM_LINE_INK.arrow.width * ink;
    const box = reachBox(
      { kind: 'repeat-arrow', from: [0.1, 0.5], to: [0.9, 0.5], repeats: 2 },
      ink
    );
    // Its tail's cap, half the pen behind it.
    expect(box.minX).toBeCloseTo(40 - pen / 2, 9);
    // Its head's tip, a right angle mitred √2 halves of the pen past it.
    expect(box.maxX).toBeCloseTo(360 + (Math.SQRT2 * pen) / 2, 9);
    // Across its stem, as far as its head and its strokes are wide, and half the pen.
    const across = Math.max(DIAGRAM_REPEAT_INK.head, DIAGRAM_REPEAT_INK.tick) * ink + pen / 2;
    expect(box.minY).toBeCloseTo(-200 - across, 9);
    expect(box.maxY).toBeCloseTo(-200 + across, 9);
  });

  it('takes nothing for one whose ends meet', () => {
    const box = reachBox({ kind: 'repeat-arrow', from: [0.5, 0.5], to: [0.5, 0.5], repeats: 1 }, 2);
    expect(box.minX).toBe(Infinity);
  });
});

describe('a hooked arrow’s reach', () => {
  // Its tail and tip, y up; the path standing in for its hook a straight line between them.
  const tail: [number, number] = [0.2, 0.5];
  const tip: [number, number] = [0.6, 0.5];
  const straight: DiagramCubic[] = [[tail, tail, tip, tip]];

  it('takes its hook as drawn at the page’s ink: a valley fold’s loop behind its tail, a mountain fold’s U out past its side', () => {
    for (const [fold, look] of [
      ['valley', 'loop'],
      ['mountain', 'edge'],
    ] as const) {
      for (const ink of [1, 2]) {
        const hooked: DiagramMarkPrimitive = {
          kind: 'path-arrow',
          path: straight,
          fold,
          hook: { from: tail, to: tip, side: 1, look },
        };
        const project = createOverlayProjector(
          { origin: [0, 0], ex: [400, 0], ey: [0, -400] },
          ink
        );
        // As far as the same arrow drawn along its hook as written out, and no further.
        const along: DiagramMarkPrimitive = {
          kind: 'path-arrow',
          path: pathArrowPath(hooked, project),
          fold,
        };
        expect(reachBox(hooked, ink)).toEqual(reachBox(along, ink));
        const box = reachBox(hooked, ink);
        // Up the page: the left of its travel. Its tail is at (80, −200).
        if (look === 'loop') {
          expect(box.minX).toBeLessThan(80 - 4 * ink);
        } else {
          const pen = DIAGRAM_LINE_INK.arrow.width * ink;
          expect(box.minY).toBeCloseTo(
            -200 - (EDGE_HOOK_REACH_MM / HOOK_INK_MM) * ink - pen / 2,
            9
          );
        }
      }
    }
  });
});

/** A stretch of an arrow from one share of it to another that goes under the paper, no edge of that said. */
const under = (start: number, end: number) =>
  ({ hidden: [[start, end]], goesUnder: [{ cover: [], edge: 0 }] }) as const;

describe('a fold arrow’s reach under the paper', () => {
  // Straight across the middle, 40 px to 360 px.
  const arrow: DiagramMarkPrimitive = {
    kind: 'path-arrow',
    path: [
      [
        [0.1, 0.5],
        [0.3, 0.5],
        [0.7, 0.5],
        [0.9, 0.5],
      ],
    ],
    fold: 'valley',
  };

  it('ends at its head’s point, a tuck past where it goes under, where it is left out there', () => {
    const ink = 2;
    const front = reachBox(arrow, ink);
    expect(front.maxX).toBeCloseTo(360, 1);
    const left = reachBox({ ...arrow, ...under(0.5, 1), leftOut: true }, ink);
    // To within how finely a path is measured along.
    expect(left.maxX).toBeCloseTo(200 + (HEAD_TUCK_MM / HOOK_INK_MM) * ink, 2);
    expect(left.minX).toBeCloseTo(front.minX, 1);
    // One saved with its end behind a flap reaches as it does in front.
    expect(reachBox({ ...arrow, hidden: [[0.5, 1]] }, ink)).toEqual(front);
  });

  it('takes in the dots on a head’s corners', () => {
    const ink = 2;
    const pen = DIAGRAM_LINE_INK.arrow.width * ink;
    const front = reachBox(arrow, ink);
    const dotted = reachBox({ ...arrow, ...under(0.5, 1), headDotted: true }, ink);
    for (const past of [dotted.maxX - front.maxX, front.minY - dotted.minY]) {
      expect(past).toBeGreaterThan(0.4 * pen);
      expect(past).toBeLessThan(pen);
    }
    expect(dotted.minX).toBeCloseTo(front.minX, 1);
  });

  it('takes a short arrow’s smaller head as it is drawn there, solid', () => {
    const tail: [number, number] = [0.5, 0.5];
    const tip: [number, number] = [0.55, 0.5];
    const short: DiagramMarkPrimitive = { ...arrow, path: [[tail, tail, tip, tip]] };
    const hidden = { ...short, ...under(0, 1), headDotted: true } as const;
    const [solid, whole] = [reachBox(hidden, 2), reachBox(short, 2)];
    for (const side of ['maxX', 'minY', 'maxY'] as const)
      expect(solid[side]).toBeCloseTo(whole[side], 6);
    const [full, dotted] = [short, hidden].map((each) =>
      reachBox({ ...each, constantHead: true }, 2)
    );
    expect(dotted!.maxX).toBeGreaterThan(full!.maxX);
  });

  it('takes nothing for one with nothing in front', () => {
    const box = reachBox({ ...arrow, ...under(0, 1), leftOut: true }, 2);
    expect(box.minX).toBe(Infinity);
  });

  it('is a white arrow’s as it is drawn: the whole of it dotted, and hidden no further than its tucked head', () => {
    const cover: [number, number][][] = [
      [
        [0.5, 0],
        [1, 0],
        [1, 1],
        [0.5, 1],
      ],
    ];
    const white: DiagramMarkPrimitive = {
      kind: 'white-arrow',
      path: arrow.path,
      width: 'regular',
      tail: 'square',
      fill: 'white',
    };
    const front = reachBox(white, 2);
    const papers = [{ cover, edge: 0, part: [0, 1] as const }];
    expect(reachBox({ ...white, under: { papers, tip: 0.5 } }, 2)).toEqual(front);
    const left = reachBox({ ...white, under: { papers, tip: 0.5, leftOut: true } }, 2);
    expect(left.minX).toBeCloseTo(front.minX, 6);
    expect(left.minY).toBeCloseTo(front.minY, 6);
    // A quarter of its head past the edge, and the corner its pen has there:
    // to within how finely a path is measured along.
    const past = (DIAGRAM_WHITE_ARROW_INK.regular.headLength / 4) * 2;
    expect(left.maxX - (200 + past)).toBeCloseTo(front.maxX - 360, 1);
    const none = reachBox({ ...white, under: { papers, tip: 0, leftOut: true } }, 2);
    expect(none.minX).toBe(Infinity);
  });
});

describe('the runs an arrow is drawn in', () => {
  const project = createOverlayProjector({ origin: [0, 0], ex: [400, 0], ey: [0, -400] }, 2);

  /** How far a point is from the nearest of an arrow's runs, on screen. */
  function offRuns(primitive: DiagramMarkPrimitive, at: SheetPoint): number {
    const point = project(at);
    const off = arrowRuns(primitive, project, []).flatMap((run) =>
      run.slice(1).map((b, i) => {
        const a = run[i]!;
        const [dx, dy] = [b.x - a.x, b.y - a.y];
        const along = ((point.x - a.x) * dx + (point.y - a.y) * dy) / (dx * dx + dy * dy || 1);
        const t = Math.min(1, Math.max(0, along));
        return Math.hypot(a.x + t * dx - point.x, a.y + t * dy - point.y);
      })
    );
    return Math.min(...off);
  }

  const [tail, top, tip] = [
    [0.1, 0.5],
    [0.5, 0.7],
    [0.9, 0.5],
  ] as const satisfies readonly SheetPoint[];
  const out = arcThroughPoints(tail, top, tip)!;

  it('follow a fold arrow’s curve, and its head to its tip', () => {
    const valley: DiagramMarkPrimitive = { kind: 'one-way-arrow', out, fold: 'valley' };
    for (const at of [tail, top, tip]) expect(offRuns(valley, at)).toBeLessThan(0.5);
    // Off the curve, a third of the way up to it.
    expect(offRuns(valley, [0.5, 0.57])).toBeGreaterThan(40);
    // A U round an edge: as far out as it goes, whatever its path says.
    const [from, to] = [[0.45, 0.5] as SheetPoint, [0.55, 0.5] as SheetPoint];
    const u: DiagramMarkPrimitive = {
      kind: 'path-arrow',
      path: [[from, from, to, to]],
      fold: 'mountain',
      hook: { from, to, side: 1, look: 'edge' },
    };
    const reach = ((EDGE_HOOK_REACH_MM / HOOK_INK_MM) * project.ink) / 400;
    expect(offRuns(u, [0.5, 0.5 + reach])).toBeLessThan(0.5);
    // A fold-and-unfold's way back, beside its way out.
    const back: DiagramMarkPrimitive = { kind: 'fold-arrow', out };
    expect(arrowRuns(back, project, []).length).toBe(arrowRuns(valley, project, []).length + 1);
  });

  it('leave out what is not drawn: a stretch under the paper, not one dotted there', () => {
    const straight: DiagramMarkPrimitive = {
      kind: 'path-arrow',
      path: [[tail, [0.3, 0.5], [0.7, 0.5], tip]],
      fold: 'valley',
      ...under(0.5, 1),
    };
    // Round all that is drawn: a point between two dots is a pen off one at the most, and one on a stroke half a pen.
    const pen = project.pens.arrow.width * project.ink;
    expect(offRuns(straight, [0.8, 0.5])).toBeLessThan(pen);
    const tucked: DiagramMarkPrimitive = { ...straight, leftOut: true };
    expect(offRuns(tucked, [0.3, 0.5])).toBeCloseTo(pen / 2, 6);
    expect(offRuns(tucked, [0.8, 0.5])).toBeGreaterThan(80);
    expect(arrowRuns({ ...tucked, ...under(0, 1) }, project, [])).toEqual([]);
  });

  it('go round a push and a white arrow, and along a pleat’s bolt; a ring has none', () => {
    const glyphs: DiagramMarkPrimitive[] = [
      { kind: 'push-arrow', from: tail, to: tip, look: 'fishtail' },
      {
        kind: 'white-arrow',
        path: [[tail, tail, tip, tip]],
        width: 'narrow',
        tail: 'square',
        fill: 'black',
      },
    ];
    for (const glyph of glyphs) {
      const [round, ...more] = arrowRuns(glyph, project, []);
      expect(more).toEqual([]);
      expect(round!.at(-1)).toEqual(round![0]);
    }
    const pleat: DiagramMarkPrimitive = {
      kind: 'pleat-arrow',
      from: tail,
      to: tip,
      kinks: 1,
      mirrored: false,
    };
    for (const at of [tail, tip]) expect(offRuns(pleat, at)).toBeLessThan(0.5);
    expect(arrowRuns(pleat, project, [])[0]).toHaveLength(4);
    expect(arrowRuns({ kind: 'point', at: tail, style: 'highlight' }, project, [])).toEqual([]);
  });
});
