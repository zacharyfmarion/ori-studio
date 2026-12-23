import { describe, expect, it } from 'vitest';
import type { FoldGrip, FoldIsometry } from '../../fold/engine/foldEngineWire';
import type { Point } from '../../lib/geometry';
import { actionSeenIn } from './foldRunCapture';
import type {
  FoldArrowTail,
  FoldFarthestCorner,
  FoldFreeEdge,
  FoldStepAction,
} from './foldStepMarkPlan';

const IDENTITY: FoldIsometry = [1, 0, 0, 0, 1, 0];
/** A quarter turn about the origin. */
const TURNED: FoldIsometry = [0, -1, 0, 1, 0, 0];
/** A mirror in the x axis: the paper turned over. */
const MIRRORED: FoldIsometry = [1, 0, 0, 0, -1, 0];
/** A quarter turn about the origin, then moved by (2, 3). */
const MOVED: FoldIsometry = [0, -1, 2, 1, 0, 3];

const grip = (at: Point, image: Point): FoldGrip => ({
  at,
  image,
  hidden_at: 0,
  hidden_image: null,
});

/**
 * A mountain fold whose free edge leaves the paper at a tip it lands off the paper that stays still, and a
 * tuck's pocket on each side, with its flap as the front sees it drawn.
 */
const action: FoldStepAction = {
  kind: 'fold',
  direction: 'mountain',
  line: [
    { x: 0, y: 0 },
    { x: 2, y: 0 },
  ],
  spans: [],
  moving: [0],
  grip: grip({ x: 1, y: 1 }, { x: 1, y: -1 }),
  freeEdges: {
    grip: {
      front: {
        from: { x: 1, y: 0 },
        at: { x: 1, y: 2 },
        ends: [
          { x: 0, y: 2 },
          { x: 2, y: 2 },
        ],
        tip: grip({ x: 1, y: 2 }, { x: 1, y: -2 }),
        across: {
          from: { x: 1, y: 0 },
          sides: [
            { x: 0, y: 1 },
            { x: 2, y: 1 },
          ],
        },
        landsOff: { x: 1, y: -1 },
      },
    },
  },
  pocket: {
    front: [
      [
        { x: 0, y: 0 },
        { x: 1, y: 0 },
        { x: 1, y: -1 },
      ],
    ],
    back: [],
  },
  tuckFlap: {
    front: {
      corners: [{ x: 0, y: 2 }],
      edges: [
        [
          { x: 0, y: 2 },
          { x: 2, y: 2 },
        ],
      ],
    },
  },
};

/** A point with any signed zero made plain, so a turned point compares as written. */
const plain = (point: Point | undefined): Point | undefined =>
  point && { x: point.x + 0, y: point.y + 0 };

describe('actionSeenIn', () => {
  it("keeps a free edge's tip, the U on it, where it lands off the paper and a tuck's pocket, each turned with the picture", () => {
    const seen = actionSeenIn(action, IDENTITY, TURNED);
    const edge = seen.freeEdges?.grip?.front;
    expect(plain(edge?.tip?.at)).toEqual({ x: -2, y: 1 });
    expect(plain(edge?.tip?.image)).toEqual({ x: 2, y: 1 });
    expect(plain(edge?.across?.from)).toEqual({ x: 0, y: 1 });
    expect(edge?.across?.sides.map(plain)).toEqual([
      { x: -1, y: 0 },
      { x: -1, y: 2 },
    ]);
    expect(plain(edge?.landsOff)).toEqual({ x: 1, y: 1 });
    expect(edge?.farthest).toBeUndefined();
    // A tip that is the corner travelling farthest stays one, which its arrow takes only as the U standing on it.
    const farthest = actionSeenIn(
      {
        ...action,
        freeEdges: { grip: { front: { ...action.freeEdges!.grip!.front!, farthest: true } } },
      },
      IDENTITY,
      TURNED
    );
    expect(farthest.freeEdges?.grip?.front?.farthest).toBe(true);
    expect(seen.pocket?.front.map((ring) => ring.map(plain))).toEqual([
      [
        { x: 0, y: 0 },
        { x: 0, y: 1 },
        { x: 1, y: 1 },
      ],
    ]);
    expect(seen.pocket?.back).toEqual([]);
    // The flap its arrow runs from where it would land off the pocket: its corners and edges turned too.
    expect(seen.tuckFlap?.front?.corners.map(plain)).toEqual([{ x: -2, y: 0 }]);
    expect(seen.tuckFlap?.front?.edges.map((edge) => edge.map(plain))).toEqual([
      [
        { x: -2, y: 0 },
        { x: -2, y: 2 },
      ],
    ]);
    expect(seen.tuckFlap?.back).toBeUndefined();
  });

  it('keeps where each arrow may run from — its corner, one set aside, its room — a point moved, a way only turned', () => {
    const corner = (x: number, y: number): FoldFarthestCorner => ({
      grip: grip({ x, y }, { x: -x, y }),
      flap: [
        [
          { x, y },
          { x: 0, y: 0 },
          { x: 0, y },
        ],
      ],
    });
    const tail: FoldArrowTail = {
      onEdge: true,
      inward: { x: 1, y: 0 },
      corner: corner(0.5, 0.25),
      farthest: corner(1, 0.75),
      roomier: {
        ...corner(1, 0.75),
        along: true,
        fromEdge: { grip: grip({ x: 1, y: 0.5 }, { x: -1, y: 0.5 }), inward: { x: -1, y: 0 } },
      },
    };
    const seen = actionSeenIn({ ...action, tails: { grip: { front: tail } } }, IDENTITY, MOVED)
      .tails?.grip?.front;
    expect(seen?.onEdge).toBe(true);
    expect(plain(seen?.inward)).toEqual({ x: 0, y: 1 });
    expect(seen?.corner?.grip.at).toEqual({ x: 1.75, y: 3.5 });
    expect(seen?.corner?.flap[0]?.[1]).toEqual({ x: 2, y: 3 });
    expect(seen?.farthest?.grip.at).toEqual({ x: 1.25, y: 4 });
    expect(seen?.roomier?.along).toBe(true);
    expect(seen?.roomier?.fromEdge?.grip.at).toEqual({ x: 1.5, y: 4 });
    expect(plain(seen?.roomier?.fromEdge?.inward)).toEqual({ x: 0, y: -1 });
  });

  it('keeps every fact of a free edge, each moved with the picture: a corner wider than a tip that an edge U stands across too', () => {
    const everyFact: FoldFreeEdge = {
      ...action.freeEdges!.grip!.front!,
      farthest: true,
      under: [
        [
          { x: 0, y: 1 },
          { x: 2, y: 1 },
          { x: 1, y: 2 },
        ],
      ],
      wide: {
        at: { x: 1, y: 2 },
        from: { x: 1, y: 0 },
        sides: [
          { x: 0, y: 1 },
          { x: 2, y: 1 },
        ],
      },
    };
    const seen = actionSeenIn(
      { ...action, freeEdges: { grip: { front: everyFact } } },
      IDENTITY,
      MOVED
    ).freeEdges?.grip?.front;
    // None left behind: a merged or repeated step's U stands across a wide corner as the step drawn alone does.
    expect(Object.keys(seen ?? {}).sort()).toEqual(Object.keys(everyFact).sort());
    // Moved as the U on a tip is: (x, y) to (2 - y, x + 3).
    expect(plain(seen?.wide?.at)).toEqual({ x: 0, y: 4 });
    expect(plain(seen?.wide?.from)).toEqual({ x: 2, y: 4 });
    expect(seen?.wide?.sides.map(plain)).toEqual([
      { x: 1, y: 3 },
      { x: 1, y: 5 },
    ]);
    expect(seen?.under?.map((ring) => ring.map(plain))).toEqual([
      [
        { x: 1, y: 3 },
        { x: 1, y: 5 },
        { x: 0, y: 4 },
      ],
    ]);
    expect(seen?.farthest).toBe(true);
  });

  it('sees the pocket from the other side where the map turns the paper over', () => {
    const seen = actionSeenIn(action, IDENTITY, MIRRORED);
    expect(seen.pocket?.front).toEqual([]);
    expect(seen.pocket?.back).toHaveLength(1);
    expect(plain(seen.freeEdges?.grip?.back?.tip?.at)).toEqual({ x: 1, y: -2 });
    expect(seen.freeEdges?.grip?.front).toBeUndefined();
    expect(seen.tuckFlap?.front).toBeUndefined();
    expect(seen.tuckFlap?.back?.corners.map(plain)).toEqual([{ x: 0, y: -2 }]);
  });
});
