import { describe, expect, it } from 'vitest';
import { cameraUniforms, projectVertices } from '@treemaker/origami-simulator';
import { toSimBasis, type Folded3dMesh } from '../../../paper3d/folded3dMesh';
import type { FoldPlainOp } from '../../document/foldSequenceDocument';
import {
  FOLD_FRAME_REACH,
  foldFramedMesh,
  foldFrameReach,
  foldMeshFrame,
  foldNextFrame,
  foldOneFoldApart,
  type FoldCameraFrame,
  type FoldFrameNext,
  type FoldHeldFrame,
} from './foldCameraFrame';
import { foldKernelFrame, type Vec3 } from './foldPlacedCamera';
import type { FoldPlacedMesh } from './foldPlacedMesh';
import { FOLD_NO_MOTION, foldFrameMotionOf } from './foldPlacedViews';
import type { FoldShownAt } from './foldShownFrames';

/**
 * The 3D camera's frame (`foldCameraFrame.ts`): what it turns about and stands
 * back from, kept from one state to the next while they are one fold apart,
 * so the paper the fold left where it was holds its place on screen.
 */

const valley = (angle: number): FoldPlainOp => ({
  kind: 'valley',
  line: {
    via: 'free',
    through: [
      [0.5, 0],
      [0.5, 1],
    ],
  },
  moving: [0.75, 0.5],
  seed: { scope: 'all' },
  landing: { kind: 'outer' },
  angle,
  on: [0.75, 0.5],
});
const at = (cursor: string | null): FoldShownAt => ({ cursor, preview: null });
const answer = (cursor: string | null, angle: number): FoldShownAt => ({
  cursor,
  preview: { op: valley(angle), rebase: null },
});

/** s1 and s4 fold the sheet; s2 folds s1, s3 folds s2. */
const PARENTS = new Map<string, string | null>([
  ['s1', null],
  ['s2', 's1'],
  ['s3', 's2'],
  ['s4', null],
]);
const parentOf = (id: string) => (PARENTS.has(id) ? PARENTS.get(id) : undefined);

const kernel = foldKernelFrame({
  model_to_kernel: [
    [400, 0, 0, -200],
    [0, -400, 0, 200],
    [0, 0, 400, 0],
  ],
});
const frameAt = (centre: Vec3, radius: number): FoldCameraFrame => ({ kernel, centre, radius });

describe('foldOneFoldApart', () => {
  it('holds for a state and itself, a preview of the step on screen, and a step and the step it folds', () => {
    expect(foldOneFoldApart(at('s2'), at('s2'), parentOf)).toBe(true);
    expect(foldOneFoldApart(answer('s2', 84), answer('s2', 84), parentOf)).toBe(true);
    expect(foldOneFoldApart(at('s2'), answer('s2', 84), parentOf)).toBe(true);
    expect(foldOneFoldApart(answer('s2', 84), at('s2'), parentOf)).toBe(true);
    expect(foldOneFoldApart(at('s1'), at('s2'), parentOf)).toBe(true);
    expect(foldOneFoldApart(at('s3'), at('s2'), parentOf)).toBe(true);
    // The flat sheet and a first step; a fold previewed on the sheet.
    expect(foldOneFoldApart(at(null), at('s1'), parentOf)).toBe(true);
    expect(foldOneFoldApart(at(null), answer(null, 84), parentOf)).toBe(true);
  });

  it('holds for two folds of one state: two answers of one angle, and an answer and the step it was committed as', () => {
    expect(foldOneFoldApart(answer(null, 84), answer(null, 45), parentOf)).toBe(true);
    expect(foldOneFoldApart(answer(null, 45), at('s1'), parentOf)).toBe(true);
    expect(foldOneFoldApart(answer('s1', 30), at('s2'), parentOf)).toBe(true);
    expect(foldOneFoldApart(at('s1'), at('s4'), parentOf)).toBe(true);
  });

  it('fails across a jump: two folds away, a preview of another step, or a step not on the tree', () => {
    expect(foldOneFoldApart(at('s1'), at('s3'), parentOf)).toBe(false);
    expect(foldOneFoldApart(at(null), at('s2'), parentOf)).toBe(false);
    expect(foldOneFoldApart(answer('s1', 84), answer('s2', 84), parentOf)).toBe(false);
    expect(foldOneFoldApart(answer(null, 84), at('s2'), parentOf)).toBe(false);
    expect(foldOneFoldApart(at('s1'), at('gone'), parentOf)).toBe(false);
    expect(foldOneFoldApart(at('gone'), at('lost'), parentOf)).toBe(false);
  });
});

describe('foldNextFrame', () => {
  const KEPT = frameAt([0, 0, 60], 260);
  const OWN = frameAt([40, 0, 30], 300);
  const held = (shown: FoldShownAt, frame = KEPT): FoldHeldFrame => ({
    frame,
    sequence: 'seq',
    frameKey: 'false|0',
    shown,
  });
  const next = (shown: FoldShownAt, overrides: Partial<FoldFrameNext> = {}): FoldFrameNext => ({
    sequence: 'seq',
    frameKey: 'false|0',
    shown,
    own: OWN,
    reach: () => 280,
    parentOf,
    motion: () => FOLD_NO_MOTION,
    ...overrides,
  });

  it('keeps the frame from one answer of a fold’s angle to the next, and through the commit', () => {
    const first = held(answer(null, 84));
    expect(foldNextFrame(first, next(answer(null, 45)))).toBe(first.frame);
    expect(foldNextFrame(first, next(at('s1')))).toBe(first.frame);
    // From the committed step to the next fold on it, and back to the step.
    expect(foldNextFrame(held(at('s1')), next(answer('s1', 60)))).toBe(first.frame);
    expect(foldNextFrame(held(answer('s1', 60)), next(at('s1')))).toBe(first.frame);
  });

  it('takes the state’s own frame coming into 3D, in another sequence, after Turn over or Rotate, and across a jump', () => {
    const own = next(answer(null, 84)).own;
    expect(foldNextFrame(null, next(answer(null, 84)))).toBe(own);
    expect(
      foldNextFrame({ ...held(answer(null, 84)), sequence: 'other' }, next(answer(null, 45)))
    ).toBe(own);
    expect(foldNextFrame(held(at('s1')), next(at('s2'), { frameKey: 'true|0' }))).toBe(own);
    expect(foldNextFrame(held(at('s1')), next(at('s3')))).toBe(own);
  });

  it('keeps the frame through a 3D turn, whose key leaves out the tilt the turn adds (L14)', () => {
    // A 3D turn's step tilts the view and keeps its untilted part, so the key
    // the pane passes is the same before and after it: the turn moves the eye,
    // never the point it turns about.
    const before = held(at('s1'));
    expect(foldNextFrame(before, next(at('s2'), { frameKey: 'false|0' }))).toBe(before.frame);
  });

  it('takes the state’s own frame across a re-base, which the switch follows (D5)', () => {
    const rebase = foldFrameMotionOf({
      r: [
        [0, 0, -1],
        [0, 1, 0],
        [1, 0, 0],
      ],
      t: [0.5, 0, 0.5],
    });
    const own = next(at('s2')).own;
    expect(foldNextFrame(held(at('s1')), next(at('s2'), { motion: () => rebase }))).toBe(own);
  });

  it('takes the state’s own frame once its paper reaches past what the kept frame draws whole', () => {
    const first = held(answer(null, 84));
    expect(
      foldNextFrame(first, next(answer(null, 1), { reach: () => FOLD_FRAME_REACH * 260 }))
    ).toBe(first.frame);
    const grown = next(answer(null, 1), { reach: () => FOLD_FRAME_REACH * 260 + 1 });
    expect(foldNextFrame(first, grown)).toBe(grown.own);
  });
});

describe('foldFramedMesh', () => {
  /** A stand-in mesh whose positions are `points` (kernel) relative to `centroid`, in the renderer's basis. */
  function meshOf(
    points: Vec3[],
    centroid: Vec3,
    radius: number
  ): { built: FoldPlacedMesh; mesh: Folded3dMesh } {
    const positions = Float32Array.from(
      points.flatMap((p) =>
        toSimBasis([p[0] - centroid[0], p[1] - centroid[1], p[2] - centroid[2]])
      )
    );
    const mesh = { positions, center: [0, 0, 0], radius } as unknown as Folded3dMesh;
    return { built: { mesh, kind: 'material', kernel, centroid }, mesh };
  }

  it('draws the paper two states share at the same pixels when the second is drawn in the first’s frame', () => {
    // The paper that stayed, on the table, in both; the flap that moved, in each its own way.
    const stayed: Vec3[] = [
      [-200, 200, 0],
      [0, 200, 0],
      [0, -200, 0],
      [-200, -200, 0],
    ];
    const before = meshOf([...stayed, [0, 200, 190], [0, -200, 190]], [-60, 0, 40], 270);
    const after = meshOf([...stayed, [140, 200, 140], [140, -200, 140]], [-30, 0, 25], 250);
    const frame = foldMeshFrame(before.built);
    expect(foldFramedMesh(before.mesh, before.built, frame)).toBe(before.mesh);
    const framed = foldFramedMesh(after.mesh, after.built, frame);
    expect(framed.positions).toBe(after.mesh.positions);
    expect(framed.radius).toBe(270);
    framed.center.forEach((v, i) => expect(v).toBeCloseTo(toSimBasis([-30, 0, 15])[i]!, 12));
    // The core's camera for each, as the worker builds it from the mesh it draws: one camera.
    const view = { yaw: -0.52, pitch: -0.7, roll: 0, zoom: 1.3 };
    const draw = (mesh: Folded3dMesh) =>
      projectVertices(
        mesh.positions,
        cameraUniforms(view, mesh.center, mesh.radius, 900, 640, [-40, 25])
      ).screen;
    const a = draw(before.mesh);
    const b = draw(framed);
    for (let k = 0; k < stayed.length * 2; k += 1) expect(b[k]).toBeCloseTo(a[k]!, 3);
    // The flap that moved is drawn where it now is: elsewhere.
    expect(Math.hypot(b[8]! - a[8]!, b[9]! - a[9]!)).toBeGreaterThan(10);
    // Drawn in its own frame instead, the same paper slides: what a new answer did before.
    const own = draw(after.mesh);
    expect(Math.hypot(own[0]! - a[0]!, own[1]! - a[1]!)).toBeGreaterThan(10);
  });
});

describe('foldFrameReach', () => {
  it('is the farthest cell corner from a point', () => {
    expect(foldFrameReach({ cell_points: [0, 0, 0, 3, 4, 0, -1, 0, 0] }, [0, 0, 0])).toBe(5);
    expect(foldFrameReach({ cell_points: [0, 0, 0, 3, 4, 0] }, [3, 0, 0])).toBe(4);
    expect(foldFrameReach({ cell_points: [] }, [3, 0, 0])).toBe(0);
  });
});
