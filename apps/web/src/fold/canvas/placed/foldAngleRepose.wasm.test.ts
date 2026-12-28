import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { FoldPaper, FoldPlainOp, SheetPoint } from '../../document/foldSequenceDocument';
import { createFoldEngineCalls, type FoldEngineCalls } from '../../engine/foldEngineCalls';
import {
  createFoldEngineReachCalls,
  type FoldEngineReachCalls,
} from '../../engine/foldEngineReachCalls';
import {
  isPlacedFoldScene,
  type FoldEngineOutcome,
  type FoldPlacedScene,
} from '../../engine/foldEngineWire';
import { foldAngleReach, foldBlockerOf } from '../../tools/foldAngleReach';
import { foldReposedScene, foldReposeTurn } from './foldReposedScene';

/**
 * The posed preview over the real bridge (`implementation-plans/fold-3d-folds.md`,
 * "Setting the angle", Live preview; "Collisions"): the client's re-pose of
 * the last answer under a drag draws what the engine then answers at that
 * angle, and the reach read into the row names what is in the way on the
 * state it is asked of. Skipped when the bridge has not been built.
 */
const ROOT = process.cwd();
const WASM = resolve(ROOT, 'src/generated/oristudio-fold-wasm/oristudio_fold_wasm_bg.wasm');
const available = existsSync(WASM);
const SQUARE: FoldPaper = { shape: { kind: 'square' }, startSide: 'front' };

async function engine(): Promise<FoldEngineCalls & FoldEngineReachCalls> {
  const wasm = await import('../../../generated/oristudio-fold-wasm/oristudio_fold_wasm');
  wasm.initSync({ module: readFileSync(WASM) });
  const fold = new wasm.FoldEngine();
  return { ...createFoldEngineCalls(fold), ...createFoldEngineReachCalls(fold) };
}

function landed<T>(outcome: FoldEngineOutcome<T>): { status: 'ok' } & T {
  if (outcome.status !== 'ok') throw new Error(`refused: ${JSON.stringify(outcome.refusal)}`);
  return outcome;
}

function along(
  x: number,
  [low, high]: [number, number],
  moving: SheetPoint,
  extra: Partial<FoldPlainOp> = {}
): FoldPlainOp {
  return {
    kind: 'valley',
    line: {
      via: 'free',
      through: [
        [x, low],
        [x, high],
      ],
    },
    moving,
    seed: { scope: 'all' },
    landing: { kind: 'outer' },
    ...extra,
  };
}

function placedScene(calls: FoldEngineCalls, state: number): FoldPlacedScene {
  const scene = calls.scene(state);
  if (!isPlacedFoldScene(scene)) throw new Error('not 3D');
  return scene;
}

/** Each face's ring, by Fold's face id: what two scenes of one fold are compared by. */
function ringsById(scene: FoldPlacedScene): Map<number, number[]> {
  const { render, face_ids: ids } = scene.spatial;
  const rings = new Map<number, number[]>();
  for (let face = 0; face < render.face_count; face += 1) {
    const start = render.face_attr[face * 4 + 1] ?? 0;
    const length = render.face_attr[face * 4 + 2] ?? 0;
    rings.set(ids[face] ?? -1, render.ring_points.slice(start * 3, (start + length) * 3));
  }
  return rings;
}

describe.skipIf(!available)('the posed preview over the real bridge', () => {
  it('re-posed by the client from one answer, draws what the engine answers at the dragged angle', async () => {
    const calls = await engine();
    const sheet = landed(calls.sheet(SQUARE)).state;
    const at = (angle: number) =>
      landed(calls.step(sheet, along(0.5, [0, 1], [0.75, 0.5], { angle, on: [0.75, 0.5] })));
    const answer = at(90);
    if (!answer.spatial) throw new Error('no 3D report');
    const scene = placedScene(calls, answer.state);
    for (const dragged of [60, 135, 15]) {
      const turn = foldReposeTurn(answer.spatial, {
        along: 'line',
        kind: 'valley',
        answered: { angle: 90, kind: 'valley' },
        dragged,
      });
      expect(turn).toBe(dragged - 90);
      const reposed = foldReposedScene(scene, answer.spatial, turn ?? 0);
      if (!reposed) throw new Error('not re-posed');
      const engineAt = ringsById(placedScene(calls, at(dragged).state));
      const ours = ringsById(reposed);
      expect([...ours.keys()].sort()).toEqual([...engineAt.keys()].sort());
      // The kernel frame is 400 units across the sheet: within a millionth of the sheet.
      for (const [face, ring] of ours) {
        const theirs = engineAt.get(face) ?? [];
        expect(ring.length).toBe(theirs.length);
        ring.forEach((value, k) => expect(Math.abs(value - (theirs[k] ?? NaN))).toBeLessThan(4e-4));
      }
      // The paper that stayed has not moved, and the frame of the answer is kept for everything but the moving paper.
      expect(reposed.spatial.render.face_count).toBe(scene.spatial.render.face_count);
    }
  });

  it('reads a stop on a 3D state into the row: its range, its touch angle, and the paper in the way named', async () => {
    const calls = await engine();
    const sheet = landed(calls.sheet(SQUARE)).state;
    // The right half raised 90° and, on it, the paper beyond sheet x = 0.75 turned 135°: lifting the left
    // quarter meets that paper face on at 135° (the reach's own test case).
    const raised = landed(
      calls.step(sheet, along(0.5, [0, 1], [0.75, 0.5], { angle: 90, on: [0.75, 0.5] }))
    ).state;
    const leaning = landed(
      calls.step(raised, along(0.75, [0.2, 0.8], [0.9, 0.5], { angle: 135, on: [0.6, 0.5] }))
    ).state;
    const up = along(0.25, [0, 1], [0.4, 0.5], { on: [0.4, 0.5], angle: 90 });
    const reached = landed(calls.reach(leaning, up));
    const offer = foldAngleReach(reached, up);
    expect(offer).toMatchObject({
      range: { from: 1, to: 135 },
      touch: 135,
      standing: null,
      below: null,
    });
    // The carried flap comes down on the quarter that stays, on the table.
    expect(offer.above?.faces).toHaveLength(2);
    expect(foldBlockerOf(offer.above, placedScene(calls, leaning))).toBe('base');
    // The left half folded toward the half standing at 90°: what it meets there stands.
    const halfUp = landed(
      calls.step(sheet, along(0.5, [0, 1], [0.75, 0.5], { angle: 90, on: [0.75, 0.5] }))
    ).state;
    const toward = along(0.5, [0, 1], [0.25, 0.5], { on: [0.25, 0.5], angle: 45 });
    const valley = landed(landed(calls.reach(halfUp, toward)).valley);
    expect(foldBlockerOf(valley.at_limit ?? null, placedScene(calls, halfUp))).toBe('standing');
    // On flat paper the whole half turn, nothing in the way.
    const flat = along(0.5, [0, 1], [0.75, 0.5], { on: [0.75, 0.5], angle: 90 });
    expect(foldAngleReach(landed(calls.reach(sheet, flat)), flat)).toEqual({
      range: { from: 1, to: 180 },
      touch: null,
      standing: null,
      below: null,
      above: null,
    });
  });

  it('names the base when a standing flap leant over meets the paper on the table, and reads the crease’s angle now', async () => {
    const calls = await engine();
    const sheet = landed(calls.sheet(SQUARE)).state;
    const quartered = landed(calls.step(sheet, along(0.25, [0, 1], [0.1, 0.5]))).state;
    const standing = landed(
      calls.step(quartered, along(0.75, [0, 1], [0.9, 0.5], { angle: 90, on: [0.9, 0.5] }))
    ).state;
    const edged = landed(
      calls.step(standing, along(0.875, [0.2, 0.8], [0.95, 0.5], { angle: 90, on: [0.8, 0.5] }))
    ).state;
    const flap: FoldPlainOp = {
      kind: 'valley',
      line: { via: 'crease', at: [0.75, 0.5] },
      moving: [0.8, 0.5],
      seed: { scope: 'all' },
      landing: { kind: 'outer' },
      angle: 150,
      on: [0.8, 0.5],
    };
    const offer = foldAngleReach(landed(calls.reach(edged, flap)), flap);
    expect(offer).toMatchObject({
      range: { from: 0, to: 134.9999999 },
      touch: 134.9999999,
      standing: 90,
    });
    expect(foldBlockerOf(offer.above, placedScene(calls, edged))).toBe('base');
  });
});
