import { describe, expect, it } from 'vitest';
import type { Point } from '../../lib/geometry';
import { applyIsometry, invertIsometry } from '../canvas/foldCanvasGeometry';
import type { FoldIsometry } from '../engine/foldEngineWire';
import {
  compose,
  composePose,
  embedPose,
  IDENTITY_POSE,
  invertPose,
  liftSheetMap,
  placedApart,
  placePoint,
  poseOnTable,
  turnsOver,
  turnsTableOver,
  type RepeatPose,
} from './repeatPose';

/** A seeded generator (mulberry32): the same isometries on every run. */
function random(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const QUARTER_TURNS: readonly (readonly [number, number])[] = [
  [1, 0],
  [0, 1],
  [-1, 0],
  [0, -1],
];

/**
 * A plane isometry as Repeat meets them: turned by any angle, or by a whole
 * number of quarter turns exactly — whose zeros, and the −0s their products
 * make, are where a zero's sign can slip — reflected or not (`reflected`
 * forces it), and moved by any amount, a half, or nothing.
 */
function isometry(next: () => number, reflected = next() < 0.5): FoldIsometry {
  const angle = next() * 2 * Math.PI;
  const [c, s] =
    next() < 0.5 ? QUARTER_TURNS[Math.floor(next() * 4)]! : [Math.cos(angle), Math.sin(angle)];
  const flip = reflected ? -1 : 1;
  const shift = () => {
    const r = next();
    return r < 0.2 ? 0 : r < 0.3 ? -0 : r < 0.5 ? Math.round(next() * 8 - 4) / 2 : next() * 4 - 2;
  };
  return [c, -s * flip, shift(), s, c * flip, shift()];
}

/** A sheet point: on a quarter grid, which meets the zeros, or anywhere on the sheet. */
function point(next: () => number): Point {
  const coordinate = () => (next() < 0.5 ? Math.round(next() * 4) / 4 : next());
  return { x: coordinate(), y: coordinate() };
}

/**
 * Each composition Repeat's checks make of flat paper's maps, in the plane
 * and as poses: a model map read through the view (`modelMap`), a frame
 * between two states (`correspondingFrame`), the symmetry's own frame
 * squared (`mirrorSide`), a face's expected pose (`verifiedSymmetry`,
 * `verifyMirrored`), a step's motion and its putting back (`heldGauge`), and
 * a face moved by a gauge and read back through the view (`regauged`).
 * `lifts`: how many sheet maps lifted with z kept — reflections of space — the pose holds.
 */
function compositions(next: () => number) {
  const [a, b, c, g] = [isometry(next), isometry(next), isometry(next), isometry(next)];
  const view = isometry(next);
  const sheet = isometry(next, true);
  const [A, B, C, G, V] = [a, b, c, g, view].map(embedPose) as [
    RepeatPose,
    RepeatPose,
    RepeatPose,
    RepeatPose,
    RepeatPose,
  ];
  const S = liftSheetMap(sheet);
  const back = invertIsometry(sheet);
  const h = compose(a, compose(sheet, invertIsometry(b)));
  const H = composePose(A, composePose(S, invertPose(B)));
  return [
    { plane: a, pose: A, lifts: 0 },
    { plane: invertIsometry(a), pose: invertPose(A), lifts: 0 },
    { plane: compose(a, b), pose: composePose(A, B), lifts: 0 },
    { plane: compose(invertIsometry(view), a), pose: composePose(invertPose(V), A), lifts: 0 },
    { plane: h, pose: H, lifts: 1 },
    { plane: invertIsometry(h), pose: invertPose(H), lifts: 1 },
    { plane: compose(h, h), pose: composePose(H, H), lifts: 2 },
    { plane: compose(h, compose(c, sheet)), pose: composePose(H, composePose(C, S)), lifts: 2 },
    {
      plane: compose(h, compose(c, back)),
      pose: composePose(H, composePose(C, liftSheetMap(back))),
      lifts: 2,
    },
    { plane: compose(a, invertIsometry(b)), pose: composePose(A, invertPose(B)), lifts: 0 },
    {
      plane: compose(
        invertIsometry(view),
        compose(view, compose(invertIsometry(compose(a, invertIsometry(b))), c))
      ),
      pose: composePose(
        invertPose(V),
        composePose(V, composePose(invertPose(composePose(A, invertPose(B))), C))
      ),
      lifts: 0,
    },
    { plane: compose(g, c), pose: composePose(G, C), lifts: 0 },
  ];
}

describe('pose helpers', () => {
  it('give flat paper the plane helpers’ numbers to the last bit, zero signs included', () => {
    const next = random(20261202);
    let numbers = 0;
    const differ: string[] = [];
    const fail = (what: string) => {
      if (differ.length < 10) differ.push(what);
    };
    const shown = (value: number) => (Object.is(value, -0) ? '-0' : String(value));
    const same = (what: string, plane: number, pose: number) => {
      numbers += 1;
      if (!Object.is(plane, pose)) fail(`${what}: ${shown(plane)} against ${shown(pose)}`);
    };
    for (let trial = 0; trial < 100_000; trial++) {
      const cases = compositions(next);
      const points = [point(next), point(next)];
      for (const [k, { plane, pose, lifts }] of cases.entries()) {
        const flat = poseOnTable(pose);
        if (!flat) throw new Error(`composition ${k} left the table`);
        flat.forEach((value, i) => same(`composition ${k} entry ${i}`, plane[i]!, value));
        // It turns the table over where its plane map turns the paper, but
        // for each sheet reflection lifted with z kept.
        if (turnsTableOver(pose) !== (turnsOver(plane) !== (lifts % 2 === 1)))
          fail(`composition ${k} turns over`);
        for (const p of points) {
          const at = applyIsometry(plane, p);
          const [x, y, z] = placePoint(pose, p);
          same(`composition ${k} x`, at.x, x);
          same(`composition ${k} y`, at.y, y);
          if (z !== 0) fail(`composition ${k} off the table`);
        }
      }
      // A distance between two images, as `sameImages` measures it.
      for (let k = 1; k < cases.length; k++) {
        const [u, v] = [cases[k - 1]!, cases[k]!];
        for (const p of points) {
          const [x, y] = [applyIsometry(u.plane, p), applyIsometry(v.plane, p)];
          same(`distance ${k}`, Math.hypot(x.x - y.x, x.y - y.y), placedApart(u.pose, v.pose, p));
        }
      }
    }
    expect(differ).toEqual([]);
    // 600,000 random isometries, six a trial: 12 compositions of 6 entries
    // and 2 points each, and 11 distances at 2 points, every trial.
    expect(numbers).toBe(100_000 * (12 * (6 + 2 * 2) + 11 * 2));
  }, 60_000);

  it('embed a map as the engine does: its entries copied, its z row the side it shows', () => {
    const turned: FoldIsometry = [-1, 0, 1, 0, 1, 0];
    expect(embedPose(turned)).toEqual([-1, 0, 0, 1, 0, 1, 0, 0, 0, 0, -1, 0]);
    expect(liftSheetMap(turned)).toEqual([-1, 0, 0, 1, 0, 1, 0, 0, 0, 0, 1, 0]);
    expect(turnsTableOver(embedPose(turned))).toBe(true);
    // A sheet reflection lifted keeps the table's up: a mirror stood on it.
    expect(turnsTableOver(liftSheetMap(turned))).toBe(false);
    expect(composePose(IDENTITY_POSE, embedPose(turned))).toEqual(embedPose(turned));
  });

  it('give a pose that tilts the table no plane isometry', () => {
    // A quarter turn about the x axis: the sheet stood up on its bottom edge.
    const raised: RepeatPose = [1, 0, 0, 0, 0, 0, -1, 0, 0, 1, 0, 0];
    expect(poseOnTable(raised)).toBeNull();
    expect(placePoint(raised, { x: 0.5, y: 1 })).toEqual([0.5, 0, 1]);
    expect(placedApart(raised, IDENTITY_POSE, { x: 0, y: 1 })).toBeCloseTo(Math.SQRT2, 15);
    // `+ 0` reads −0 as 0: the zeros' signs are not what this asks.
    expect(composePose(raised, invertPose(raised)).map((v) => v + 0)).toEqual([...IDENTITY_POSE]);
  });
});
