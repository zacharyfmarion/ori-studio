import { describe, expect, it } from 'vitest';
import type { FoldOp } from '../../fold/document/foldSequenceDocument';
import type { FoldActionGeometry } from '../../fold/engine/foldEngineWire';
import { diagonalHalfScene, squareScene } from '../../fold/sequence/foldScene.fixtures';
import type { Point } from '../../lib/geometry';
import { foldStepAction } from './foldStepMarkPlan';
import { sunkArea } from './foldSunkArea';

/** A sink's picture: the line `from`–`to`, the faces that move, pushed in from `at`. */
function sinkAction(
  from: [number, number],
  to: [number, number],
  moving: number[],
  at: [number, number] | null
): FoldActionGeometry {
  const [a, b] = [
    { x: from[0], y: from[1] },
    { x: to[0], y: to[1] },
  ];
  return {
    kind: 'fold',
    direction: 'mountain',
    line: [a, b],
    spans: [{ from: a, to: b, hidden: false }],
    moving,
    grip: null,
    ...(at ? { push: { at: { x: at[0], y: at[1] }, toward: { x: at[0], y: 0.9 } } } : {}),
  };
}

function area(ring: readonly Point[]): number {
  let twice = 0;
  for (let i = 0; i < ring.length; i += 1) {
    const a = ring[i]!;
    const b = ring[(i + 1) % ring.length]!;
    twice += a.x * b.y - b.x * a.y;
  }
  return Math.abs(twice) / 2;
}

const sink = (kind: 'open-sink' | 'closed-sink' | 'unsink'): FoldOp => ({
  kind,
  line: {
    via: 'free',
    through: [
      [0, 0.6],
      [1, 0.6],
    ],
  },
  seed: { scope: 'all' },
});

describe('the paper a sink pushes in', () => {
  it('is the moving paper past the sink line on the side the push comes from', () => {
    const sunk = sunkArea(sinkAction([0, 0.6], [1, 0.6], [0], [0.5, 1.4]), squareScene());
    expect(sunk?.front).toHaveLength(1);
    const [ring] = sunk!.front;
    expect(area(ring!)).toBeCloseTo(0.4, 9);
    expect(ring!.every((p) => p.y >= 0.6 - 1e-9)).toBe(true);
    // One layer: seen from behind, the same paper.
    expect(area(sunk!.back[0]!)).toBeCloseTo(0.4, 9);
    // Pushed from the other side, the other part.
    const below = sunkArea(sinkAction([0, 0.6], [1, 0.6], [0], [0.5, -0.4]), squareScene());
    expect(area(below!.front[0]!)).toBeCloseTo(0.6, 9);
  });

  it('tones only where the moving paper lies on top, as each side sees it', () => {
    // The top-left half folded over the bottom-right: its face 1 on top, face 0 under it.
    const action = (moving: number[]) =>
      sunkArea(sinkAction([0.5, 0], [0.5, 1], moving, [1.4, 0.5]), diagonalHalfScene());
    const top = action([1])!;
    expect(top.front).toHaveLength(1);
    // The triangle past x = 0.5: x from 0.5 to 1, y from 0 up to the diagonal.
    expect(area(top.front[0]!)).toBeCloseTo(0.375, 9);
    expect(top.back).toEqual([]);
    const under = action([0])!;
    expect(under.front).toEqual([]);
    expect(area(under.back[0]!)).toBeCloseTo(0.375, 9);
    // None of it moving: nothing toned.
    expect(action([7])).toBeNull();
  });

  it('is none without a push or a line to push past', () => {
    expect(sunkArea(sinkAction([0, 0.6], [1, 0.6], [0], null), squareScene())).toBeNull();
    // A push on the line itself names no side.
    expect(sunkArea(sinkAction([0, 0.6], [1, 0.6], [0], [0.5, 0.6]), squareScene())).toBeNull();
    expect(
      sunkArea({ ...sinkAction([0, 0.6], [1, 0.6], [0], [0.5, 1.4]), line: null }, squareScene())
    ).toBeNull();
  });

  it('is carried on an open or a closed sink’s picture, and not on an unsink’s', () => {
    const action = sinkAction([0, 0.6], [1, 0.6], [0], [0.5, 1.4]);
    const placed = (kind: 'open-sink' | 'closed-sink' | 'unsink') =>
      foldStepAction(action, { op: sink(kind), parent: squareScene() }).sunk;
    expect(placed('open-sink')?.front).toHaveLength(1);
    expect(placed('closed-sink')?.front).toHaveLength(1);
    expect(placed('unsink')).toBeUndefined();
  });

  it('leaves a sink its push, solid, and its tone alone: no line, no fold arrow; an unsink keeps both', () => {
    const grip = {
      at: { x: 0.5, y: 0.9 },
      image: { x: 0.5, y: 0.3 },
      hidden_at: 0,
      hidden_image: 0,
    };
    const action = { ...sinkAction([0, 0.6], [1, 0.6], [0], [0.5, 1.4]), grip };
    const placed = (
      kind: 'open-sink' | 'closed-sink' | 'unsink',
      from: FoldActionGeometry = action
    ) => foldStepAction(from, { op: sink(kind), parent: squareScene() });
    for (const kind of ['open-sink', 'closed-sink'] as const) {
      const sunk = placed(kind);
      expect(sunk.line).toBeNull();
      expect(sunk.spans).toEqual([]);
      expect(sunk.grip).toBeNull();
      expect(sunk.push).toEqual(action.push);
      expect(sunk.solidPush).toBe(true);
      expect(sunk.sunk?.front).toHaveLength(1);
    }
    const pulled = placed('unsink');
    expect(Object.hasOwn(pulled, 'solidPush')).toBe(false);
    expect(pulled.line).toEqual(action.line);
    expect(pulled.spans).toEqual(action.spans);
    expect(pulled.grip).toEqual(grip);
    // A sink the engine gives no push keeps its line and arrow: a step is never left without marks.
    const bare = placed('open-sink', { ...sinkAction([0, 0.6], [1, 0.6], [0], null), grip });
    expect(bare.line).toEqual(action.line);
    expect(bare.grip).toEqual(grip);
    expect(Object.hasOwn(bare, 'solidPush')).toBe(false);
  });
});
