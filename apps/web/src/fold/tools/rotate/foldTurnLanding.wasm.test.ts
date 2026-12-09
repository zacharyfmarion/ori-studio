import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { multiplyMat3, viewRotationFor, type Mat3 } from '@treemaker/origami-simulator';
import { describe, expect, it } from 'vitest';
import {
  foldHomeOrient,
  foldHomeRotation,
  foldKernelFrame,
  foldOrbitView,
  normalize,
  rotationAbout,
  type FoldKernelFrame,
  type FoldOrbitAngles,
} from '../../canvas/placed/foldPlacedCamera';
import type {
  FoldOp,
  FoldPaper,
  FoldPlainOp,
  FoldTurn3d,
} from '../../document/foldSequenceDocument';
import { createFoldEngineCalls, type FoldEngineCalls } from '../../engine/foldEngineCalls';
import { isPlacedFoldScene, type FoldEngineOutcome } from '../../engine/foldEngineWire';
import { foldTurnStepOp } from './foldTurnCommit';
import { foldPendingRotation, foldTurnKept } from './foldTurnGimbal';
import type { FoldTurnPendingState } from './foldTurnPending';

/**
 * The preview is the landing (`implementation-plans/fold-3d-hold-still.md`,
 * section 5, "Why the landing equals the preview"): the camera the pane draws
 * a pending turn with — the user's orbit, the model turned by T·P after the
 * state's home — is the camera the step Apply adds is drawn with, its home
 * the engine's, the orbit the same. Over the real bridge, from states seen
 * from three homes.
 *
 * With the fields' turn alone (T) the step stores exactly the angles shown,
 * and the two cameras agree to 1e-12. After a Set upright press (P) the step
 * stores T·P's angles kept to a millionth of a degree (1.7e-8 rad each), so
 * the two agree to that precision instead: well under the 1e-7 rad a step
 * must turn to be recorded at all.
 *
 * Skipped when the bridge has not been built (a fresh worktree before
 * `build:wasm`); CI builds it before the web tests run.
 */
const ROOT = process.cwd();
const WASM = resolve(ROOT, 'src/generated/oristudio-fold-wasm/oristudio_fold_wasm_bg.wasm');
const available = existsSync(WASM);

const SQUARE: FoldPaper = { shape: { kind: 'square' }, startSide: 'front' };

/** The book fold's right half raised to stand at 90°. */
const RAISE: FoldPlainOp = {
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
  angle: 90,
  on: [0.75, 0.5],
};

function landed<T>(outcome: FoldEngineOutcome<T>): T {
  if (outcome.status !== 'ok') throw new Error(`refused: ${JSON.stringify(outcome.refusal)}`);
  return outcome;
}

async function engine(): Promise<FoldEngineCalls> {
  const wasm = await import('../../../generated/oristudio-fold-wasm/oristudio_fold_wasm');
  wasm.initSync({ module: readFileSync(WASM) });
  return createFoldEngineCalls(new wasm.FoldEngine());
}

/** A seeded generator, so a failure names the same case every run. */
function random(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state * 1664525 + 1013904223) >>> 0;
    return state / 2 ** 32;
  };
}

function turn(next: () => number): FoldTurn3d {
  return {
    frontBack: foldTurnKept(Math.round((next() - 0.5) * 3600) / 10),
    leftRight: foldTurnKept(Math.round((next() - 0.5) * 3600) / 10),
    spin: foldTurnKept(Math.round((next() - 0.5) * 3600) / 10),
  };
}

function orbit(next: () => number): FoldOrbitAngles {
  return {
    yaw: (next() - 0.5) * 2 * Math.PI,
    pitch: -next() * Math.PI,
    roll: (next() - 0.5) * 0.6,
  };
}

function upright(next: () => number): Mat3 {
  const axis = normalize([next() - 0.5, next() - 0.5, next() - 0.5]) ?? [0, 1, 0];
  return rotationAbout(axis, (next() - 0.5) * 2 * Math.PI);
}

const pendingOf = (fields: FoldTurn3d, pressed: Mat3 | null): FoldTurnPendingState => ({
  on: null,
  turn: fields,
  upright: pressed,
  inputs: [],
  dragging: null,
  applied: null,
});

function largest(a: Mat3, b: Mat3): number {
  let most = 0;
  for (let k = 0; k < 9; k += 1) most = Math.max(most, Math.abs(a[k]! - b[k]!));
  return most;
}

function homeAndKernel(
  calls: FoldEngineCalls,
  state: number
): { home: Mat3; kernel: FoldKernelFrame } {
  const scene = calls.scene(state);
  if (!isPlacedFoldScene(scene)) throw new Error('flat');
  return {
    home: foldHomeRotation(calls.summary(state).view),
    kernel: foldKernelFrame(scene.spatial),
  };
}

describe.skipIf(!available)('a pending 3D turn’s preview is its landing', () => {
  it('draws the step Apply adds with the camera the preview drew', async () => {
    const calls = await engine();
    const sheet = landed(calls.sheet(SQUARE)).state;
    const raised = landed(calls.step(sheet, RAISE)).state;
    const parents: FoldOp[][] = [
      [],
      [{ kind: 'turn', axis: 'vertical' }],
      [{ kind: 'rotate', rotate: { amount: 'quarter', direction: 'ccw' } }],
      // Stage 1–4's {35, −20, 140}, re-expressed in the table's angles (section 15): the same home.
      [
        {
          kind: 'rotate-3d',
          turn: { frontBack: -161.012895, leftRight: 37.158554, spin: 154.586233 },
        },
      ],
    ];
    const next = random(23);
    let fieldsOnly = 0;
    let pressed = 0;
    for (const ops of parents) {
      let parent = raised;
      for (const op of ops) parent = landed(calls.step(parent, op)).state;
      const { home, kernel } = homeAndKernel(calls, parent);
      for (let i = 0; i < 40; i += 1) {
        const eye = orbit(next);
        const fields = turn(next);
        const press = i % 2 === 0 ? null : upright(next);
        const pending = pendingOf(fields, press);
        const op = foldTurnStepOp(pending);
        if (!op) continue;
        const preview = viewRotationFor(
          foldOrbitView(
            eye,
            foldHomeOrient(multiplyMat3(foldPendingRotation(fields, press), home), kernel)
          )
        );
        const child = landed(calls.step(parent, op)).state;
        const after = homeAndKernel(calls, child);
        expect(after.kernel).toEqual(kernel);
        const landing = viewRotationFor(
          foldOrbitView(eye, foldHomeOrient(after.home, after.kernel))
        );
        const apart = largest(landing, preview);
        if (press) pressed = Math.max(pressed, apart);
        else fieldsOnly = Math.max(fieldsOnly, apart);
        calls.release([child]);
      }
    }
    expect(fieldsOnly).toBeLessThanOrEqual(1e-12);
    // Three angles each within half a millionth of a degree: at most 2.6e-8 an entry.
    expect(pressed).toBeLessThanOrEqual(3e-8);
  });
});
