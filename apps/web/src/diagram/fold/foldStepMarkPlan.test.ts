import { describe, expect, it } from 'vitest';
import type { FoldOp, FoldPointRef, FoldRef } from '../../fold/document/foldSequenceDocument';
import type { FoldActionGeometry, FoldScene } from '../../fold/engine/foldEngineWire';
import { diagonalHalfScene, squareScene } from '../../fold/sequence/foldScene.fixtures';
import {
  foldStepAction,
  foldStepMarkAction,
  foldStepStates,
  landedUnderStill,
  stepFoldedCreases,
  stillLayersOver,
} from './foldStepMarkPlan';

const all = { scope: 'all' } as const;
const pt = (x: number, y: number): FoldPointRef => ({ kind: 'point', at: [x, y] });
const edge = (a: [number, number], b: [number, number]): FoldRef => ({ kind: 'edge', a, b });

/** The engine's picture of a precrease of the flat unit square along the line `from`–`to`, its grip at `at` on the moving side. */
function engineAction(
  from: [number, number],
  to: [number, number],
  at: [number, number],
  image: [number, number]
): FoldActionGeometry {
  const [a, b] = [
    { x: from[0], y: from[1] },
    { x: to[0], y: to[1] },
  ];
  return {
    kind: 'precrease',
    direction: 'valley',
    line: [a, b],
    spans: [{ from: a, to: b, hidden: false }],
    moving: [0],
    grip: {
      at: { x: at[0], y: at[1] },
      image: { x: image[0], y: image[1] },
      hidden_at: 0,
      hidden_image: null,
    },
  };
}

const precrease = (
  axiom: 1 | 2 | 3,
  inputs: FoldRef[],
  extent?: Extract<FoldOp, { kind: 'precrease' }>['extent']
): FoldOp => ({
  kind: 'precrease',
  direction: 'valley',
  line: { via: 'axiom', axiom, inputs },
  seed: all,
  ...(extent ? { extent } : {}),
});

const close = (point: { x: number; y: number }, x: number, y: number) => {
  expect(point.x).toBeCloseTo(x, 6);
  expect(point.y).toBeCloseTo(y, 6);
};

describe('where a Fold step’s marks go in the Diagram', () => {
  it('circles both points of a point-onto-point fold and runs the arrow from the one that moves to the other', () => {
    // O2, the top-left corner onto the bottom-right: the diagonal y = x, the engine's grip partway along.
    const action = engineAction([0, 0], [1, 1], [0.3, 0.7], [0.7, 0.3]);
    for (const inputs of [
      [pt(0, 1), pt(1, 0)],
      [pt(1, 0), pt(0, 1)],
    ]) {
      const placed = foldStepAction(action, { op: precrease(2, inputs), parent: squareScene() });
      close(placed.grip!.at, 0, 1);
      close(placed.grip!.image, 1, 0);
      expect(placed.rings!.map((ring) => [ring.at.x, ring.at.y]).sort()).toEqual([
        [0, 1],
        [1, 0],
      ]);
      expect(placed.rings!.every((ring) => ring.behind === 0)).toBe(true);
    }
  });

  it('draws a segment through two points as its circled ends and the line between them, with no arrow', () => {
    const action = { ...engineAction([0.2, 0.2], [0.8, 0.8], [0.4, 0.6], [0.6, 0.4]) };
    const op = precrease(1, [pt(0.2, 0.2), pt(0.8, 0.8)], {
      kind: 'segment',
      from: pt(0.2, 0.2),
      to: pt(0.8, 0.8),
    });
    const placed = foldStepAction(action, { op, parent: squareScene() });
    expect(placed.grip).toBeNull();
    expect(placed.rings!.map((ring) => ring.at)).toEqual([
      { x: 0.2, y: 0.2 },
      { x: 0.8, y: 0.8 },
    ]);
    // A whole line through two points keeps its arrow.
    expect(
      foldStepAction(action, {
        op: precrease(1, [pt(0.2, 0.2), pt(0.8, 0.8)]),
        parent: squareScene(),
      }).grip
    ).toEqual(action.grip);
  });

  it('leaves the ends of a segment or a pinch uncircled, circling only the points its axiom names', () => {
    // O2, the bottom-left corner onto the top-right, creased from the middle to the bottom-right corner only.
    const action = engineAction([0.5, 0.5], [1, 0], [0.6, 0.2], [0.8, 0.4]);
    const segment = foldStepAction(action, {
      op: precrease(2, [pt(0, 0), pt(1, 1)], { kind: 'segment', from: pt(0.5, 0.5), to: pt(1, 0) }),
      parent: squareScene(),
    });
    // The corners it brings together; the segment's own ends are not circled.
    expect(segment.rings!.map((ring) => [ring.at.x, ring.at.y])).toEqual([
      [0, 0],
      [1, 1],
    ]);
    const pinch = foldStepAction(
      engineAction([0.48, 0.52], [0.52, 0.48], [0.45, 0.45], [0.55, 0.55]),
      {
        op: precrease(2, [pt(0, 0), pt(1, 1)], { kind: 'pinch', at: pt(0.5, 0.5), length: 0.0625 }),
        parent: squareScene(),
      }
    );
    expect(pinch.rings!.map((ring) => [ring.at.x, ring.at.y])).toEqual([
      [0, 0],
      [1, 1],
    ]);
  });

  it('puts a bisector’s arrow halfway along the shorter of the two edges it brings together', () => {
    // O3, the bottom edge onto the diagonal from the bottom-left corner: the bisector of the corner's 45°.
    const tan = Math.tan(Math.PI / 8);
    const action = engineAction([0, 0], [1, tan], [0.9, 0.05], [0.85, 0.25]);
    for (const inputs of [
      [edge([0, 0], [1, 0]), edge([0, 0], [1, 1])],
      [edge([1, 1], [0, 0]), edge([1, 0], [0, 0])],
    ]) {
      const placed = foldStepAction(action, { op: precrease(3, inputs), parent: squareScene() });
      // The edge is 1 long and the diagonal √2: halfway along the edge, onto the diagonal as far out.
      close(placed.grip!.at, 0.5, 0);
      close(placed.grip!.image, 0.5 * Math.SQRT1_2, 0.5 * Math.SQRT1_2);
      expect(placed.rings).toBeUndefined();
    }
    // The other side moving: the diagonal swung down onto the edge.
    const other = foldStepAction(engineAction([0, 0], [1, tan], [0.6, 0.5], [0.77, 0.08]), {
      op: precrease(3, [edge([0, 0], [1, 0]), edge([0, 0], [1, 1])]),
      parent: squareScene(),
    });
    close(other.grip!.at, 0.5 * Math.SQRT1_2, 0.5 * Math.SQRT1_2);
    close(other.grip!.image, 0.5, 0);
  });

  it('runs a line-onto-parallel-line arrow from one line to the other, as long as it can be', () => {
    // O3, the bottom edge onto the top: the middle line y = 0.5, the engine's grip a short way either side.
    const action = engineAction([0, 0.5], [1, 0.5], [0.5, 0.15], [0.5, 0.85]);
    const placed = foldStepAction(action, {
      op: precrease(3, [edge([0, 0], [1, 0]), edge([0, 1], [1, 1])]),
      parent: squareScene(),
    });
    close(placed.grip!.at, 0.5, 0);
    close(placed.grip!.image, 0.5, 1);
    // Larger than the engine's: the whole distance between the lines.
    const length = (grip: NonNullable<FoldActionGeometry['grip']>) =>
      Math.hypot(grip.image.x - grip.at.x, grip.image.y - grip.at.y);
    expect(length(placed.grip!)).toBeCloseTo(1, 6);
    expect(length(placed.grip!)).toBeGreaterThan(length(action.grip!));
  });

  it('takes a segment’s line-onto-line arrow across the part of the line it creases', () => {
    // O3, the left edge onto the right: x = 0.5, creased from the bottom edge to the middle only.
    const action = engineAction([0.5, 0], [0.5, 0.5], [0.2, 0.25], [0.8, 0.25]);
    const op = precrease(3, [edge([0, 0], [0, 1]), edge([1, 0], [1, 1])], {
      kind: 'segment',
      from: pt(0.5, 0),
      to: pt(0.5, 0.5),
    });
    const placed = foldStepAction(action, { op, parent: squareScene() });
    close(placed.grip!.at, 0, 0.25);
    close(placed.grip!.image, 1, 0.25);
    // Its ends are not circled: line onto line names no point.
    expect(placed.rings).toBeUndefined();
  });

  it('draws every crease a petal fold folds, each in its letter, and keeps the engine’s arrow', () => {
    // The engine's picture names one line; the states either side say what was folded.
    const action = engineAction([0, 0.5], [1, 0.5], [0.5, 0.15], [0.5, 0.85]);
    const op: FoldOp = {
      kind: 'petal',
      ends: [
        [0, 0.5],
        [1, 0.5],
      ],
      petal: [0.5, 0.2],
      direction: 'valley',
    };
    const placed = foldStepAction(action, {
      op,
      parent: squareScene(),
      child: diagonalHalfScene(),
    });
    expect(placed.spans).toEqual(stepFoldedCreases(squareScene(), diagonalHalfScene()));
    expect(placed.grip).toEqual(action.grip);
    // Without the state it lands, the engine's own line. The engine pictures it as a fold-and-unfold, whose arrow
    // follows a valley fold's rules: this one folds much of the bare sheet, which its arrow is laid by.
    expect(foldStepAction(action, { op, parent: squareScene() })).toEqual({
      ...action,
      bareSheetFold: true,
    });
  });

  const engineArrowAndPush = (): FoldActionGeometry => ({
    ...engineAction([0, 0.5], [1, 0.5], [0.5, 0.15], [0.5, 0.85]),
    push: { at: { x: 0.5, y: 0.4 }, toward: { x: 0.5, y: 0.5 } },
  });

  /** Each op drawn by the creases it folds: the states either side say them; the engine's arrow and push stay. */
  function drawnByItsCreases(op: FoldOp) {
    const action = engineArrowAndPush();
    const placed = foldStepAction(action, {
      op,
      parent: squareScene(),
      child: diagonalHalfScene(),
    });
    expect(placed.spans).toEqual(stepFoldedCreases(squareScene(), diagonalHalfScene()));
    expect(placed.spans.length).toBeGreaterThan(0);
    expect(placed.spans.some((span) => span.hidden)).toBe(false);
    expect(placed.grip).toEqual(action.grip);
    expect(placed.push).toEqual(action.push);
    // Its push drawn as the Fold pane draws one: only a sink's is the Solid Arrow.
    expect(Object.hasOwn(placed, 'solidPush')).toBe(false);
  }

  it('draws every crease a squash folds, each in its letter, in either form, and keeps the engine’s arrow and push', () => {
    drawnByItsCreases({ kind: 'squash', flap: [0.7, 0.3], direction: 'valley' });
    drawnByItsCreases({ kind: 'squash', flap: [0.7, 0.3], target: [0, 1], direction: 'valley' });
    // A drawn hinge.
    drawnByItsCreases({
      kind: 'squash',
      flap: [0.7, 0.3],
      direction: 'valley',
      hinge: {
        line: {
          via: 'free',
          through: [
            [0, 0.5],
            [1, 0.5],
          ],
        },
      },
    });
  });

  const reverseFold = (kind: 'inside-reverse' | 'outside-reverse'): FoldOp => ({
    kind,
    line: {
      via: 'free',
      through: [
        [0, 0.5],
        [1, 0.5],
      ],
    },
    moving: [0.5, 0.15],
    seed: all,
  });

  it('draws a reverse fold, inside or outside, with the engine’s line and arrow and no push, as Kamiya does', () => {
    const action = engineArrowAndPush();
    for (const kind of ['inside-reverse', 'outside-reverse'] as const) {
      const placed = foldStepAction(action, { op: reverseFold(kind), parent: squareScene() });
      expect(placed.line).toEqual(action.line);
      expect(placed.spans).toEqual(action.spans);
      expect(placed.grip).toEqual(action.grip);
      expect(Object.hasOwn(placed, 'push')).toBe(false);
    }
  });

  it('keeps the push of a reverse fold the engine gives no fold arrow, so it is never left without one', () => {
    const action = { ...engineArrowAndPush(), grip: null };
    for (const kind of ['inside-reverse', 'outside-reverse'] as const) {
      const placed = foldStepAction(action, { op: reverseFold(kind), parent: squareScene() });
      expect(placed.push).toEqual(action.push);
    }
  });

  it('keeps the push of any other step the engine gives one', () => {
    const action = engineArrowAndPush();
    const op: FoldOp = {
      kind: 'petal',
      crease: [0.5, 0.5],
      petal: [0.5, 0.2],
      direction: 'valley',
    };
    expect(foldStepAction(action, { op, parent: squareScene() }).push).toEqual(action.push);
  });

  it('draws every crease a swivel folds, each in its letter, in every form, and keeps the engine’s arrow', () => {
    // By its rays.
    drawnByItsCreases({
      kind: 'swivel',
      vertex: [0.5, 0.5],
      toward: [
        [0, 0.5],
        [1, 0.5],
        [0.5, 1],
      ],
      emergent: [0, -1],
      seed: all,
      stayer: [0.1, 0.9],
      direction: 'valley',
    });
    // By its edge, about a pivot.
    drawnByItsCreases({
      kind: 'swivel',
      via: 'edge',
      pivot: [0.5, 0.5],
      edge: [0.5, 0],
      target: { via: 'crease', at: [0.5, 0.5] },
      seed: all,
      direction: 'valley',
    });
    // On a folded edge, open and inside.
    drawnByItsCreases({
      kind: 'swivel',
      via: 'edge',
      fold: [0.5, 0.5],
      edge: [0.5, 0],
      target: { via: 'crease', at: [0.5, 0.5] },
      direction: 'valley',
    });
    drawnByItsCreases({
      kind: 'swivel',
      via: 'edge',
      fold: [0.5, 0.5],
      edge: [0.5, 0],
      target: { via: 'crease', at: [0.5, 0.5] },
      direction: 'valley',
      swivel: 'inside',
    });
    // By its valley and mountain.
    drawnByItsCreases({
      kind: 'swivel',
      via: 'valley-mountain',
      valley: {
        line: {
          via: 'free',
          through: [
            [0, 0.5],
            [1, 0.5],
          ],
        },
      },
      mountain: {
        line: {
          via: 'free',
          through: [
            [0.5, 0],
            [0.5, 1],
          ],
        },
      },
    });
  });

  it('draws a pinch or a segment as its crease and the rest of its line across the paper it folds, the two never overlapping', () => {
    // O3, the bottom edge onto the top: the middle line y = 0.5, pinched in the middle only.
    const action = engineAction([0.45, 0.5], [0.55, 0.5], [0.5, 0.3], [0.5, 0.7]);
    const inputs = [edge([0, 0], [1, 0]), edge([0, 1], [1, 1])];
    const op = precrease(3, inputs, { kind: 'pinch', at: pt(0.5, 0.5), length: 0.1 });
    const placed = foldStepAction(action, { op, parent: squareScene() });
    // The pinch, as the engine draws it.
    expect(placed.spans).toEqual(action.spans);
    expect(placed.uncreased).toHaveLength(2);
    const [left, right] = placed.uncreased!;
    close(left!.from, 0, 0.5);
    close(left!.to, 0.45, 0.5);
    close(right!.from, 0.55, 0.5);
    close(right!.to, 1, 0.5);
    // Its arrow and circles as before.
    expect(placed.grip).toEqual(
      foldStepAction(action, { op: precrease(3, inputs), parent: squareScene() }).grip
    );
    // A segment draws the rest of its line too, whatever locates its line: the paper the fold would carry on
    // across, past the crease it makes.
    const segment = foldStepAction(engineAction([0, 0.5], [0.5, 0.5], [0.25, 0.3], [0.25, 0.7]), {
      op: precrease(3, [edge([0, 0], [1, 0]), edge([0, 1], [1, 1])], {
        kind: 'segment',
        from: pt(0, 0.5),
        to: pt(0.5, 0.5),
      }),
      parent: squareScene(),
    });
    expect(segment.uncreased).toHaveLength(1);
    close(segment.uncreased![0]!.from, 0.5, 0.5);
    close(segment.uncreased![0]!.to, 1, 0.5);
    // Through two points, its line on to each corner.
    const twoPoints = foldStepAction(engineAction([0.2, 0.2], [0.8, 0.8], [0.4, 0.6], [0.6, 0.4]), {
      op: precrease(1, [pt(0.2, 0.2), pt(0.8, 0.8)], {
        kind: 'segment',
        from: pt(0.2, 0.2),
        to: pt(0.8, 0.8),
      }),
      parent: squareScene(),
    });
    const rest = [...twoPoints.uncreased!].sort((a, b) => a.from.x - b.from.x);
    expect(rest).toHaveLength(2);
    close(rest[0]!.from, 0, 0);
    close(rest[0]!.to, 0.2, 0.2);
    close(rest[1]!.from, 0.8, 0.8);
    close(rest[1]!.to, 1, 1);
  });

  it('draws a pinch’s rest only where the paper it folds is on top', () => {
    // Folded in half: the top-left half over the bottom-right. A pinch on y = x/2's line from the corner, x = 0.5 across it.
    const pinch = (moving: number[]) =>
      foldStepAction(
        { ...engineAction([0.5, 0.2], [0.5, 0.3], [0.6, 0.25], [0.4, 0.25]), moving },
        {
          op: precrease(2, [pt(0, 0), pt(1, 0)], { kind: 'pinch', at: pt(0.5, 0.25), length: 0.1 }),
          parent: diagonalHalfScene(),
        }
      ).uncreased;
    // Both layers fold: across the triangle, x = 0.5 from the bottom edge to the diagonal, less the pinch.
    const both = pinch([0, 1])!;
    expect(both).toHaveLength(2);
    close(both[0]!.from, 0.5, 0);
    close(both[0]!.to, 0.5, 0.2);
    close(both[1]!.from, 0.5, 0.3);
    close(both[1]!.to, 0.5, 0.5);
    // Only the layer underneath: the viewer sees none of it.
    expect(pinch([0])).toBeUndefined();
  });

  it('keeps the engine’s picture of a line it cannot place by: a free line, a newer build’s step', () => {
    const action = engineAction([0, 0.5], [1, 0.5], [0.5, 0.15], [0.5, 0.85]);
    const free: FoldOp = {
      kind: 'precrease',
      direction: 'valley',
      line: {
        via: 'free',
        through: [
          [0, 0.5],
          [1, 0.5],
        ],
      },
      seed: all,
    };
    // Its picture as the engine's. A fold-and-unfold's arrow follows a valley fold's rules, so what its arrow is
    // laid by is said beside it: it folds much of the bare sheet, and the paper it carries over.
    const { bareSheetFold, movingPaper, tails, ...picture } = foldStepAction(action, {
      op: free,
      parent: squareScene(),
    });
    expect(picture).toEqual(action);
    expect(bareSheetFold).toBe(true);
    expect(movingPaper?.front).toHaveLength(1);
    // Its grip stays the engine's, a whole edge having no one corner to start from; beside it, where that paper
    // travels farthest — its edge — for an arrow too short at the grip to be drawn from instead (room before
    // removal, round 6).
    for (const side of ['front', 'back'] as const) {
      const { roomier, ...tail } = tails!.grip![side]!;
      expect(tail).toEqual({});
      expect(roomier?.along).toBe(true);
      close(roomier!.fromEdge!.grip.at, 0.5, 0);
      close(roomier!.fromEdge!.grip.image, 0.5, 1);
    }
    expect(foldStepAction(action, { op: null, parent: squareScene() })).toEqual(action);
  });
});

describe('what a step’s fold arrows are laid by', () => {
  /** The engine's picture of a fold of `kind` along the line `from`–`to`, moving `moving`, its grip at `at`. */
  function foldAction(
    kind: 'valley' | 'mountain',
    from: [number, number],
    to: [number, number],
    at: [number, number],
    moving: number[] = [0]
  ): FoldActionGeometry {
    return { ...engineAction(from, to, at, at), kind: 'fold', direction: kind, moving };
  }

  const freeFold = (
    kind: 'valley' | 'mountain',
    from: [number, number],
    to: [number, number]
  ): FoldOp => ({
    kind,
    line: { via: 'free', through: [from, to] },
    seed: all,
  });

  it('says a fold of a bare sheet that moves much of it is a fold in half or along a diagonal', () => {
    const diagonal = foldAction('valley', [0, 0], [1, 1], [0.25, 0.75]);
    const op = freeFold('valley', [0, 0], [1, 1]);
    expect(foldStepAction(diagonal, { op, parent: squareScene() }).bareSheetFold).toBe(true);
    // A corner folded in moves a little of the sheet.
    const corner = foldAction('valley', [0.7, 0], [1, 0.3], [0.9, 0.05]);
    const cornerOp = freeFold('valley', [0.7, 0], [1, 0.3]);
    expect(
      foldStepAction(corner, { op: cornerOp, parent: squareScene() }).bareSheetFold
    ).toBeUndefined();
    // Two layers are no bare sheet.
    const layered = foldAction('valley', [0.5, 0], [1, 0.5], [0.9, 0.2], [1]);
    const layeredOp = freeFold('valley', [0.5, 0], [1, 0.5]);
    expect(
      foldStepAction(layered, { op: layeredOp, parent: diagonalHalfScene() }).bareSheetFold
    ).toBeUndefined();
    // A fold-and-unfold follows a valley fold's rules: along the diagonal, it folds much of the sheet too.
    const scored = engineAction([0, 0], [1, 1], [0.25, 0.75], [0.75, 0.25]);
    const scoredOp: FoldOp = {
      kind: 'precrease',
      direction: 'valley',
      line: {
        via: 'free',
        through: [
          [0, 0],
          [1, 1],
        ],
      },
      seed: all,
    };
    expect(foldStepAction(scored, { op: scoredOp, parent: squareScene() }).bareSheetFold).toBe(
      true
    );
  });

  it('finds the free edge a grip’s arrow hooks round: out from the fold line through the grip, to the edge of the paper that moves', () => {
    const strip = foldAction('mountain', [0, 0.75], [1, 0.75], [0.5, 0.875]);
    const placed = foldStepAction(strip, {
      op: freeFold('mountain', [0, 0.75], [1, 0.75]),
      parent: squareScene(),
    });
    // The engine's grip is left as it was.
    expect(placed.grip).toEqual(strip.grip);
    for (const side of ['front', 'back'] as const) {
      const edge = placed.freeEdges!.grip![side]!;
      close(edge.from, 0.5, 0.75);
      close(edge.at, 0.5, 1);
      const ends = [...edge.ends].sort((a, b) => a.x - b.x);
      close(ends[0]!, 0, 1);
      close(ends[1]!, 1, 1);
    }
  });

  it('finds each side’s free edge on the paper that side sees moving', () => {
    // The half folded over along the diagonal, its top layer folded again along x = 0.75: the front sees that
    // layer, the back only the one under it, which stays.
    const flap = foldAction('valley', [0.75, 0], [0.75, 1], [0.875, 0.5], [1]);
    const placed = foldStepAction(flap, {
      op: freeFold('valley', [0.75, 0], [0.75, 1]),
      parent: diagonalHalfScene(),
    });
    const { front, back } = placed.freeEdges!.grip!;
    // Out square from the middle of the fold's stretch over the paper that moves, not from the grip's foot: the
    // line crosses the triangle from y = 0 to 0.75.
    close(front!.at, 1, 0.375);
    // Along the edge to the paper's corners, read a hair inside the edge: short of the acute corner by a hair.
    const ends = [...front!.ends].sort((a, b) => a.y - b.y);
    for (const [end, [x, y]] of [
      [ends[0]!, [1, 0]],
      [ends[1]!, [1, 1]],
    ] as const) {
      expect(end.x).toBeCloseTo(x, 5);
      expect(end.y).toBeCloseTo(y, 5);
    }
    expect(back).toBeUndefined();
  });

  it('says the paper a plain fold moves as each side sees it, on its grip’s side of the line', () => {
    const strip = foldAction('valley', [0, 0.75], [1, 0.75], [0.5, 0.875]);
    const placed = foldStepAction(strip, {
      op: freeFold('valley', [0, 0.75], [1, 0.75]),
      parent: squareScene(),
    });
    // The bare sheet's top strip, from either side.
    for (const side of ['front', 'back'] as const) {
      const [ring, ...more] = placed.movingPaper![side]!;
      expect(more).toHaveLength(0);
      const [xs, ys] = [ring!.map(({ x }) => x), ring!.map(({ y }) => y)];
      expect([Math.min(...xs), Math.max(...xs)]).toEqual([0, 1]);
      expect(Math.min(...ys)).toBeCloseTo(0.75, 9);
      expect(Math.max(...ys)).toBeCloseTo(1, 9);
    }
    // The half's top layer folded along x = 0.75: the back sees only the layer under it, which stays.
    const flap = foldAction('valley', [0.75, 0], [0.75, 1], [0.875, 0.5], [1]);
    const layered = foldStepAction(flap, {
      op: freeFold('valley', [0.75, 0], [0.75, 1]),
      parent: diagonalHalfScene(),
    }).movingPaper!;
    expect(layered.front!.flat().every(({ x }) => x >= 0.75 - 1e-9)).toBe(true);
    expect(layered.back).toBeUndefined();
    // None for an arrow between the points a fold names, nor a squash's, which turns its paper.
    const pointToPoint: FoldOp = {
      kind: 'valley',
      line: { via: 'axiom', axiom: 2, inputs: [pt(0, 1), pt(1, 0)] },
      seed: all,
    };
    const diagonal = foldAction('valley', [0, 0], [1, 1], [0.3, 0.7]);
    expect(
      foldStepAction(diagonal, { op: pointToPoint, parent: squareScene() }).movingPaper
    ).toBeUndefined();
    const squash: FoldOp = { kind: 'squash', flap: [0.3, 0.7], direction: 'valley' };
    expect(foldStepAction(diagonal, { op: squash, parent: squareScene() }).movingPaper).toBe(
      undefined
    );
  });

  it('finds no free edge for a reverse fold, a swivel or a squash: its arrow shows where its paper goes', () => {
    const strip = foldAction('mountain', [0, 0.75], [1, 0.75], [0.5, 0.875]);
    const line = {
      via: 'free',
      through: [
        [0, 0.75],
        [1, 0.75],
      ],
    } as const;
    for (const op of [
      { kind: 'inside-reverse', line, moving: [0.5, 0.875], seed: all },
      { kind: 'outside-reverse', line, moving: [0.5, 0.875], seed: all },
    ] as const satisfies readonly FoldOp[]) {
      const placed = foldStepAction(strip, { op, parent: squareScene() });
      expect(placed.freeEdges).toBeUndefined();
      expect(placed.bareSheetFold).toBeUndefined();
    }
  });

  it('finds no free edge for a grip on the fold line', () => {
    const on = foldAction('mountain', [0, 0.75], [1, 0.75], [0.5, 0.75]);
    const placed = foldStepAction(on, {
      op: freeFold('mountain', [0, 0.75], [1, 0.75]),
      parent: squareScene(),
    });
    expect(placed.freeEdges).toBeUndefined();
  });

  it('runs a fold’s arrow from the corner of the paper that travels farthest to where the fold lands it', () => {
    // The bottom-right corner folded in along x − y = 0.7: the corner is the paper farthest from the line.
    const corner = foldAction('valley', [0.7, 0], [1, 0.3], [0.9, 0.05]);
    const placed = foldStepAction(corner, {
      op: freeFold('valley', [0.7, 0], [1, 0.3]),
      parent: squareScene(),
    });
    // The engine's grip is left as it was; the corner beside it, as each side sees the one layer.
    expect(placed.grip).toEqual(corner.grip);
    for (const side of ['front', 'back'] as const) {
      const tail = placed.tails!.grip![side]!;
      close(tail.corner!.grip.at, 1, 0);
      close(tail.corner!.grip.image, 0.7, 0.3);
      // Seen, so nothing over it; where it lands, unknown without the state it lands.
      expect(tail.corner!.grip.hidden_at).toBe(0);
      expect(tail.corner!.grip.hidden_image).toBeNull();
      // The paper it moves, on the corner's side of the line: the triangle it folds over.
      expect(tail.corner!.flap).toHaveLength(1);
      expect(tail.onEdge).toBeUndefined();
    }
    // A mountain fold's tells the same, for whichever side sees it as a valley fold.
    const mountain = foldStepAction(
      { ...corner, direction: 'mountain' },
      { op: freeFold('mountain', [0.7, 0], [1, 0.3]), parent: squareScene() }
    );
    close(mountain.tails!.grip!.back!.corner!.grip.at, 1, 0);
  });

  it('crosses the line at the middle of a whole edge that travels farthest, as far out as the engine’s grip, within a few percent', () => {
    // The top strip, folded along y = 0.75: its whole top edge travels as far.
    const strip = foldAction('valley', [0, 0.75], [1, 0.75], [0.5, 0.875]);
    const placed = foldStepAction(strip, {
      op: freeFold('valley', [0, 0.75], [1, 0.75]),
      parent: squareScene(),
    });
    expect(placed.grip).toEqual(strip.grip);
    // The middle of the edge's stretch along the line, 0.7 of the strip's reach out from it — the engine's first
    // try — to its mirror image: not from a corner, as the arrow does not start an edge folded onto an edge there.
    for (const side of ['front', 'back'] as const) {
      const { corner } = placed.tails!.grip![side]!;
      expect(corner!.along).toBe(true);
      close(corner!.grip.at, 0.5, 0.925);
      close(corner!.grip.image, 0.5, 0.575);
    }
    // A line 2% off square to the edge still folds it whole; 5% off, its far corner travels farthest.
    const slant = (rise: number) =>
      foldStepAction(foldAction('valley', [0, 0.75], [1, 0.75 + rise], [0.5, 0.875]), {
        op: freeFold('valley', [0, 0.75], [1, 0.75 + rise]),
        parent: squareScene(),
      });
    expect(slant(0.005).tails!.grip!.front!.corner!.along).toBe(true);
    const corner = slant(-0.0125).tails!.grip!.front!.corner!;
    close(corner.grip.at, 1, 1);
    expect(corner.along).toBeUndefined();
  });

  it('keeps the engine’s grip where the corner that travels farthest lands far off the paper', () => {
    // Most of the square folded up along y = 0.7 + 0.2x: its bottom-right corner, the farthest from the line,
    // lands at y ≈ 1.73, past the top edge by more than a quarter of the square.
    const most = foldStepAction(foldAction('valley', [0, 0.7], [1, 0.9], [0.5, 0.4]), {
      op: freeFold('valley', [0, 0.7], [1, 0.9]),
      parent: squareScene(),
    });
    expect(most.tails?.grip?.front?.corner).toBeUndefined();
    // Along y = 0.3 + 0.1x, the same corner lands at y ≈ 0.79: on the paper.
    const less = foldStepAction(foldAction('valley', [0, 0.3], [1, 0.4], [0.5, 0.1]), {
      op: freeFold('valley', [0, 0.3], [1, 0.4]),
      parent: squareScene(),
    });
    close(less.tails!.grip!.front!.corner!.grip.at, 1, 0);
  });

  it('follows a reverse fold’s tip however far off the paper it lands, but not a precrease’s corner', () => {
    // The same line and corner as the fold that keeps the engine's grip above, landing at y ≈ 1.73.
    const engine = foldAction('valley', [0, 0.7], [1, 0.9], [0.5, 0.4]);
    const line = {
      via: 'free',
      through: [
        [0, 0.7],
        [1, 0.9],
      ],
    } as const;
    for (const kind of ['inside-reverse', 'outside-reverse'] as const) {
      const placed = foldStepAction(engine, {
        op: { kind, line, moving: [0.5, 0.4], seed: { scope: 'all' } },
        parent: squareScene(),
      });
      for (const side of ['front', 'back'] as const) {
        const { corner } = placed.tails!.grip![side]!;
        close(corner!.grip.at, 1, 0);
        expect(corner!.grip.image.y).toBeGreaterThan(1.7);
      }
    }
    const precrease = foldStepAction(
      { ...engine, kind: 'precrease' },
      {
        op: { kind: 'precrease', direction: 'valley', line, seed: { scope: 'all' } },
        parent: squareScene(),
      }
    );
    expect(precrease.tails?.grip?.front?.corner).toBeUndefined();
  });

  it('runs from the corner nearest the middle of the line where two corners apart travel as far', () => {
    // Two triangular flaps side by side, each standing on the line y = 0.5 with its tip 0.4 above it, on a strip
    // of paper below the line that stays.
    const flap = (left: number) => [
      { x: left, y: 0.5 },
      { x: left + 0.2, y: 0.5 },
      { x: left + 0.1, y: 0.9 },
    ];
    const strip = [
      { x: 0, y: 0 },
      { x: 1, y: 0 },
      { x: 1, y: 0.5 },
      { x: 0, y: 0.5 },
    ];
    const [a, b] = [flap(0.1), flap(0.6)];
    const scene: FoldScene = {
      ...squareScene(),
      faces: [a, b, strip].map((ring) => ({
        outline: ring,
        points: [],
        front_up: true,
        edges: ring.map((from, k) => ({
          from,
          to: ring[(k + 1) % ring.length]!,
          kind: 'border' as const,
        })),
      })),
      subfaces: [
        { polygon: a, faces_top_to_bottom: [0] },
        { polygon: b, faces_top_to_bottom: [1] },
        { polygon: strip, faces_top_to_bottom: [2] },
      ],
      face_transforms: [
        [1, 0, 0, 0, 1, 0],
        [1, 0, 0, 0, 1, 0],
        [1, 0, 0, 0, 1, 0],
      ],
      lineage: [
        { id: 0, parent: null, born: 0 },
        { id: 1, parent: null, born: 0 },
        { id: 2, parent: null, born: 0 },
      ],
    };
    const both = foldAction('valley', [0, 0.5], [1, 0.5], [0.2, 0.6], [0, 1]);
    const placed = foldStepAction(both, {
      op: freeFold('valley', [0, 0.5], [1, 0.5]),
      parent: scene,
    });
    // The line runs from x = 0 to 1: the right flap's tip stands 0.2 off its middle, the left one's 0.3.
    for (const side of ['front', 'back'] as const) {
      const { corner } = placed.tails!.grip![side]!;
      close(corner!.grip.at, 0.7, 0.9);
      close(corner!.grip.image, 0.7, 0.1);
    }
    // One flap alone: its tip.
    const one = foldStepAction(
      { ...both, moving: [0] },
      { op: freeFold('valley', [0, 0.5], [1, 0.5]), parent: scene }
    );
    close(one.tails!.grip!.front!.corner!.grip.at, 0.2, 0.9);
  });

  it('says a tail lies on an edge of the paper that moves, as each side sees it, and never on a crease', () => {
    const op = freeFold('valley', [0.75, 0], [0.75, 1]);
    // On the edge of the top layer, a hair inside it: that layer moves, and the front sees it; the back sees the
    // layer under it, which stays.
    const onEdge = foldAction('valley', [0.75, 0], [0.75, 1], [0.9995, 0.5], [1]);
    const placed = foldStepAction(onEdge, { op, parent: diagonalHalfScene() });
    expect(placed.tails!.grip!.front!.onEdge).toBe(true);
    expect(placed.tails!.grip!.back).toBeUndefined();
    // On the fold the top layer turns under along: an edge as drawn.
    const onFold = foldAction('valley', [0.75, 0], [0.75, 1], [0.8, 0.8], [1]);
    expect(
      foldStepAction(onFold, { op, parent: diagonalHalfScene() }).tails!.grip!.front!.onEdge
    ).toBe(true);
    // On a crease across a face: two faces of one layer, joined flat along x = 0.5.
    const halves: FoldScene = {
      ...squareScene(),
      faces: [
        [0, 0.5],
        [0.5, 1],
      ].map(([lo, hi]) => {
        const ring = [
          { x: lo!, y: 0 },
          { x: hi!, y: 0 },
          { x: hi!, y: 1 },
          { x: lo!, y: 1 },
        ];
        return {
          outline: ring,
          points: [],
          front_up: true,
          edges: ring.map((from, k) => ({
            from,
            to: ring[(k + 1) % 4]!,
            kind:
              from.x === 0.5 && ring[(k + 1) % 4]!.x === 0.5
                ? ('flat' as const)
                : ('border' as const),
          })),
        };
      }),
      face_transforms: [
        [1, 0, 0, 0, 1, 0],
        [1, 0, 0, 0, 1, 0],
      ],
      lineage: [
        { id: 0, parent: null, born: 0 },
        { id: 1, parent: null, born: 0 },
      ],
    };
    halves.subfaces = halves.faces.map((face, k) => ({
      polygon: face.outline,
      faces_top_to_bottom: [k],
    }));
    const onCrease = foldAction('valley', [0, 0.25], [1, 0.25], [0.5, 0.6], [0, 1]);
    const creased = foldStepAction(onCrease, {
      op: freeFold('valley', [0, 0.25], [1, 0.25]),
      parent: halves,
    });
    expect(creased.tails?.grip?.front?.onEdge).toBeUndefined();
  });

  it('takes paper the state after shows moved as paper that moves, where the engine does not name its face', () => {
    // The engine names the faces of one side of a rabbit ear as moving, though all the ear's paper turns. Here it
    // names none: the square folded along its diagonal, the top-left half over.
    const op = freeFold('valley', [0, 0], [1, 1]);
    const context = { op, parent: squareScene(), child: diagonalHalfScene() };
    const turned = foldStepAction(foldAction('valley', [0, 0], [1, 1], [0.0005, 0.6], []), context);
    expect(turned.tails!.grip!.front!.onEdge).toBe(true);
    close(turned.tails!.grip!.front!.corner!.grip.at, 0, 1);
    // The bottom edge, in the half that stays: no edge of the paper that moves.
    const still = foldStepAction(foldAction('valley', [0, 0], [1, 1], [0.6, 0.0005], []), context);
    expect(still.tails?.grip?.front?.onEdge).toBeUndefined();
  });

  it('runs a squash’s arrow from the corner it moves farthest between the two states, its arrow a plain arc', () => {
    // The states either side of a fold along the diagonal stand in for a squash's: the top-left corner goes
    // farthest, onto the bottom-right one.
    const squash: FoldOp = { kind: 'squash', flap: [0.3, 0.7], direction: 'valley' };
    const action = foldAction('valley', [0, 0], [1, 1], [0.3, 0.7]);
    const placed = foldStepAction(action, {
      op: squash,
      parent: squareScene(),
      child: diagonalHalfScene(),
    });
    expect(placed.squash).toBe(true);
    expect(placed.grip).toEqual(action.grip);
    const { corner } = placed.tails!.grip!.front!;
    close(corner!.grip.at, 0, 1);
    close(corner!.grip.image, 1, 0);
    // Where it lands, it lies on top: nothing over it.
    expect(corner!.grip.hidden_image).toBe(0);
    // Without the state it lands, nothing says where its paper goes.
    expect(
      foldStepAction(action, { op: squash, parent: squareScene() }).tails?.grip?.front?.corner
    ).toBeUndefined();
  });

  it('says where a rabbit ear’s and any other step’s arrows start, a fold-and-unfold’s as a valley fold’s', () => {
    // A reverse fold's engine grip, on the square's bottom edge: on an edge, but at no corner of its own.
    const strip = foldAction('valley', [0, 0.25], [1, 0.25], [0.5, 0.0004]);
    const reverse: FoldOp = {
      kind: 'inside-reverse',
      line: {
        via: 'free',
        through: [
          [0, 0.25],
          [1, 0.25],
        ],
      },
      moving: [0.5, 0.1],
      seed: all,
    };
    const placed = foldStepAction(strip, { op: reverse, parent: squareScene() });
    // And the way square in from that edge, up into the paper: where a plain arc's tail is set in to.
    const { inward, ...onEdge } = placed.tails!.grip!.front!;
    expect(onEdge).toEqual({ onEdge: true });
    close(inward!, 0, 1);
    const scored = engineAction([0, 0.25], [1, 0.25], [0.5, 0.0004], [0.5, 0.4996]);
    const scoredOp: FoldOp = {
      kind: 'precrease',
      direction: 'valley',
      line: {
        via: 'free',
        through: [
          [0, 0.25],
          [1, 0.25],
        ],
      },
      seed: all,
    };
    // Its grip on the same edge: set in square from it, as a valley fold's plain arc is. Beside it, where the paper
    // travels farthest along that whole edge, for an arrow too short at the grip (room before removal, round 6).
    const scoredTail = foldStepAction(scored, { op: scoredOp, parent: squareScene() }).tails!.grip!;
    for (const side of ['front', 'back'] as const) {
      const { inward, roomier, ...onItsEdge } = scoredTail[side]!;
      expect(onItsEdge).toEqual({ onEdge: true });
      close(inward!, 0, 1);
      expect(roomier?.along).toBe(true);
      close(roomier!.fromEdge!.grip.at, 0.5, 0);
    }
  });
});

describe('what a step’s marks are drawn from', () => {
  const collapse: FoldOp = { kind: 'cp-jump', cpJson: '{}', orderJson: '[]', origin: 'project_cp' };

  it('draws a collapse, which the engine pictures none of, by every crease it folds — no line of its own, no arrow', () => {
    const placed = foldStepMarkAction(null, {
      op: collapse,
      parent: squareScene(),
      child: diagonalHalfScene(),
    });
    expect(placed).toEqual({
      kind: 'fold',
      direction: 'valley',
      line: null,
      spans: stepFoldedCreases(squareScene(), diagonalHalfScene()),
      moving: [],
      grip: null,
    });
    expect(placed!.spans).toHaveLength(1);
  });

  it('brings no marks for a collapse that folds nothing new, or whose landed state is not known', () => {
    expect(
      foldStepMarkAction(null, {
        op: collapse,
        parent: diagonalHalfScene(),
        child: diagonalHalfScene(),
      })
    ).toBeNull();
    expect(foldStepMarkAction(null, { op: collapse, parent: squareScene() })).toBeNull();
  });

  it('brings none for a step the engine pictures nothing of — a turn — and places the engine’s picture of any other', () => {
    const turn: FoldOp = { kind: 'turn', axis: 'vertical' };
    expect(
      foldStepMarkAction(null, { op: turn, parent: squareScene(), child: diagonalHalfScene() })
    ).toBeNull();
    const action = engineAction([0, 0.5], [1, 0.5], [0.5, 0.15], [0.5, 0.85]);
    const free: FoldOp = {
      kind: 'precrease',
      direction: 'valley',
      line: {
        via: 'free',
        through: [
          [0, 0.5],
          [1, 0.5],
        ],
      },
      seed: all,
    };
    expect(foldStepMarkAction(action, { op: free, parent: squareScene() })).toEqual(
      foldStepAction(action, { op: free, parent: squareScene() })
    );
  });
});

describe('the creases a step folds, as the state before it shows them', () => {
  it('reads each crease folded since the state before, where that state puts it, in the letter the viewer sees', () => {
    expect(stepFoldedCreases(squareScene(), diagonalHalfScene())).toEqual([
      { from: { x: 0, y: 0 }, to: { x: 1, y: 1 }, direction: 'valley', hidden: false },
    ]);
    // Paper showing its back shows a crease's other letter.
    const back = squareScene();
    back.faces[0] = { ...back.faces[0]!, front_up: false };
    expect(stepFoldedCreases(back, diagonalHalfScene())[0]!.direction).toBe('mountain');
  });

  it('draws only what the viewer sees: a crease under a layer is left out, not drawn behind', () => {
    // Folded in half, then both layers creased at one place: the bottom-right half under the top-left.
    const child = diagonalHalfScene();
    const folded = {
      kind: 'fold' as const,
      letter: 'valley' as const,
      made_at: 2,
      vertices: [0, 0] as [number, number],
    };
    const under = { ...folded, id: 5, from: { x: 0.5, y: 0 }, to: { x: 1, y: 0.5 } };
    const over = { ...folded, id: 6, from: { x: 0, y: 0.5 }, to: { x: 0.5, y: 1 } };
    // The layer on top shows its back: its valley is a mountain as the viewer sees it.
    expect(
      stepFoldedCreases(diagonalHalfScene(), { ...child, creases: [...child.creases, under, over] })
    ).toEqual([
      { from: { x: 0.5, y: 0 }, to: { x: 1, y: 0.5 }, direction: 'mountain', hidden: false },
    ]);
    // The one underneath alone: nothing to draw.
    expect(
      stepFoldedCreases(diagonalHalfScene(), { ...child, creases: [...child.creases, under] })
    ).toEqual([]);
  });

  it('leaves out a crease that was folded the same way already', () => {
    expect(stepFoldedCreases(diagonalHalfScene(), diagonalHalfScene())).toEqual([]);
  });

  it('leaves out a crease folded the same way already in pieces, as a precrease that met it cut it', () => {
    const parent = diagonalHalfScene();
    const diagonal = parent.creases[4]!;
    const met = { x: 0.3, y: 0.3 };
    parent.creases.splice(4, 1, { ...diagonal, to: met }, { ...diagonal, id: 5, from: met });
    expect(stepFoldedCreases(parent, diagonalHalfScene())).toEqual([]);
    // One of the pieces folded the other way: that much of it is this step's.
    parent.creases[4] = { ...diagonal, to: met, letter: 'mountain' };
    const [turned, ...others] = stepFoldedCreases(parent, diagonalHalfScene());
    expect(others).toEqual([]);
    close(turned!.from, 0, 0);
    close(turned!.to, 0.3, 0.3);
  });

  it('draws a crease folded before along part of it only where the step folds it', () => {
    // On the layer on top, which the diagonal carries from (0, 0.5)–(0.5, 1) to (0.5, 0)–(1, 0.5).
    const child = diagonalHalfScene();
    const whole = {
      id: 5,
      kind: 'fold' as const,
      letter: 'valley' as const,
      made_at: 2,
      vertices: [0, 0] as [number, number],
      from: { x: 0, y: 0.5 },
      to: { x: 0.5, y: 1 },
    };
    const parent = diagonalHalfScene();
    parent.creases.push({ ...whole, to: { x: 0.2, y: 0.7 } });
    const spans = stepFoldedCreases(parent, { ...child, creases: [...child.creases, whole] });
    expect(spans).toHaveLength(1);
    close(spans[0]!.from, 0.7, 0.2);
    close(spans[0]!.to, 1, 0.5);
  });

  it('draws a crease that crosses a fold of the state before on each layer where it lies there', () => {
    // The square unfolded and folded across, along the diagonal the half was not folded on.
    const child = diagonalHalfScene();
    child.creases[4] = { ...child.creases[4]!, from: { x: 0, y: 1 }, to: { x: 1, y: 0 } };
    // Its far half is under the layer on top, whose half runs from the folded edge to the corner.
    const [over, ...others] = stepFoldedCreases(diagonalHalfScene(), child);
    expect(others).toEqual([]);
    expect(over!.direction).toBe('mountain');
    close(over!.from, 1, 0);
    close(over!.to, 0.5, 0.5);
    // The same with the other layer on top, front up: the other half.
    const turned = diagonalHalfScene();
    turned.subfaces[0]!.faces_top_to_bottom = [0, 1];
    const [under, ...rest] = stepFoldedCreases(turned, child);
    expect(rest).toEqual([]);
    expect(under!.direction).toBe('valley');
    close(under!.from, 0.5, 0.5);
    close(under!.to, 1, 0);
  });

  it('letters a crease along the paper’s folded edge as the layer on top shows it', () => {
    const child = diagonalHalfScene();
    child.creases[4] = { ...child.creases[4]!, letter: 'mountain' };
    // The layer on top shows its back; put behind, the other shows its front.
    const parent = diagonalHalfScene();
    expect(stepFoldedCreases(parent, child).map(({ direction }) => direction)).toEqual(['valley']);
    parent.subfaces[0]!.faces_top_to_bottom = [0, 1];
    expect(stepFoldedCreases(parent, child).map(({ direction }) => direction)).toEqual([
      'mountain',
    ]);
  });

  it('draws no speck: a line shorter than a line is wide', () => {
    const child = diagonalHalfScene();
    child.creases[4] = { ...child.creases[4]!, to: { x: 5e-4, y: 5e-4 } };
    expect(stepFoldedCreases(squareScene(), child)).toEqual([]);
  });
});

describe('what a step’s arrow ends are drawn behind: only paper that stays still', () => {
  // The top-left half folded onto the bottom-right: its point (0.1, 0.9) lands on (0.9, 0.1).
  const folded = foldStepStates(squareScene(), diagonalHalfScene());
  const lands = { x: 0.9, y: 0.1 };

  it('counts over a point where the fold lands it the layers it leaves still, and none it moves', () => {
    // On top of the half that stays: nothing over it.
    expect(landedUnderStill(folded, [0.1, 0.9], lands)).toBe(0);
    // The half that stays is under the half that moved over it: paper of the same fold, not counted.
    expect(landedUnderStill(folded, [0.9, 0.1], lands)).toBe(0);
    // Folded behind instead, the half that stays is over it.
    const behind = diagonalHalfScene();
    behind.subfaces = [{ ...behind.subfaces[0]!, faces_top_to_bottom: [0, 1] }];
    expect(landedUnderStill(foldStepStates(squareScene(), behind), [0.1, 0.9], lands)).toBe(1);
    // Not where the fold lands it: no count.
    expect(landedUnderStill(folded, [0.1, 0.9], { x: 0.1, y: 0.9 })).toBeNull();
  });

  it('counts over a point before the fold the layers it leaves still, and none it moves', () => {
    const half = diagonalHalfScene();
    // The half over the point stays where it is.
    expect(stillLayersOver(foldStepStates(half, diagonalHalfScene()), [0.9, 0.1], lands)).toBe(1);
    // Unfolded, it moves off it.
    expect(stillLayersOver(foldStepStates(half, squareScene()), [0.9, 0.1], lands)).toBe(0);
  });
});
