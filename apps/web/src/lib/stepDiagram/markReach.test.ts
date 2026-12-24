import { describe, expect, it } from 'vitest';
import { DIAGRAM_LINE_INK, DIAGRAM_REPEAT_INK } from './diagramInk';
import { EDGE_HOOK_REACH_MM, HOOK_INK_MM } from './hookedArrowGeometry';
import { markReach, type DiagramMarkPrimitive } from './markReach';
import { createOverlayProjector, pathArrowPath, type DiagramCubic } from './stepDiagramGeometry';
import { HEAD_TUCK_MM } from './tuckedArrowGeometry';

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

describe('a fold arrow’s reach with its stretches behind a flap left out', () => {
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

  it('ends at its head’s point, a tuck past where it goes under, where dotted it reaches as in front', () => {
    const ink = 2;
    const front = reachBox(arrow, ink);
    expect(front.maxX).toBeCloseTo(360, 1);
    expect(reachBox({ ...arrow, hidden: [[0.5, 1]] }, ink)).toEqual(front);
    const left = reachBox({ ...arrow, hidden: [[0.5, 1]], leftOut: true }, ink);
    // To within how finely a path is measured along.
    expect(left.maxX).toBeCloseTo(200 + (HEAD_TUCK_MM / HOOK_INK_MM) * ink, 2);
    expect(left.minX).toBe(front.minX);
  });

  it('takes in a dotted head’s outline', () => {
    const ink = 2;
    const [front, dotted] = [false, true].map((headDotted) =>
      reachBox({ ...arrow, hidden: [[0.5, 1]], ...(headDotted ? { headDotted } : {}) }, ink)
    );
    expect(dotted!.maxX).toBeGreaterThan(front!.maxX);
    expect(dotted!.minY).toBeLessThan(front!.minY);
    expect(dotted!.minX).toBe(front!.minX);
  });

  it('takes a short arrow’s smaller head as it is drawn there, solid', () => {
    const tail: [number, number] = [0.5, 0.5];
    const tip: [number, number] = [0.55, 0.5];
    const short: DiagramMarkPrimitive = { ...arrow, path: [[tail, tail, tip, tip]] };
    const under = { hidden: [[0.5, 1]], headDotted: true } as const;
    expect(reachBox({ ...short, ...under }, 2)).toEqual(reachBox(short, 2));
    const [whole, dotted] = [short, { ...short, ...under }].map((each) =>
      reachBox({ ...each, constantHead: true }, 2)
    );
    expect(dotted!.maxX).toBeGreaterThan(whole!.maxX);
  });

  it('takes nothing for one with nothing in front', () => {
    const box = reachBox({ ...arrow, hidden: [[0, 1]], leftOut: true }, 2);
    expect(box.minX).toBe(Infinity);
  });
});
