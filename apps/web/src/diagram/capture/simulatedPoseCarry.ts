/**
 * The Simulated pose carry
 * (`implementation-plans/diagram-simulated-copy-view-and-turn-model.md`, "The
 * rule"): how the model turned between two simulated steps, read off where the
 * same places on the paper are in each, so a view copied between them shows
 * the paper from the same side.
 *
 * The simulator holds no face still. The paper bends all over, and the model
 * swings about whatever holds it as it folds — a pin, or nothing — so one
 * camera shows two simulations from two sides, and no two share enough paper
 * at one angle to vote by, as two 3D folds do (`spatialPoseCarry.ts`). So the
 * rotation is fitted instead:
 *
 * - Where most of the paper still fits together as one piece, that piece says:
 *   it is shown just as the source shows it, however far the rest has moved. A
 *   flap folded over turns nothing.
 * - Where none does, all the paper says: the rotation that lays the whole
 *   model closest to where the source has it.
 *
 * Pure: no React, no store, no engine.
 */
import { IDENTITY_MAT3, type Mat3 } from '@treemaker/origami-simulator';
import { rotationApart, rotationOnto } from '../../paper3d/rotationFit';
import { applyMat3, type Vec3 } from '../../paper3d/roomCamera';
import { sheetSpanOf } from '../../simulator/sheetSamples';
import { paperSamples, samePaperSize } from './paperVote';

/** A simulated step's paper: where each of {@link SIMULATED_SAMPLES} is in its model. */
export interface SimulatedPaperMap {
  /** Each sample's x, y and z in the frame the step's camera turns (`sampleSheet`); NaN for one off the paper. */
  positions: Float32Array;
  /** The paper's extent, in its pattern's units. */
  width: number;
  height: number;
}

/**
 * The places on the paper a simulated step is read at, as the simulator takes
 * them (`sampleSheet`): the samples a 3D step's faces are voted at
 * (`paperSamples`), each as how far across the sheet's box it lies, 0 to 1
 * each way.
 */
export const SIMULATED_SAMPLES: Float32Array = Float32Array.from(
  paperSamples({ width: 1, height: 1 }).flatMap(([x, y]) => [x + 0.5, y + 0.5])
);

/** The paper of a step simulated from `fold`, its samples at `positions`. */
export function simulatedPaperOf(
  fold: { vertices_coords?: readonly (readonly number[])[] },
  positions: Float32Array
): SimulatedPaperMap {
  return { positions, ...sheetSpanOf(fold.vertices_coords ?? []) };
}

/** How a simulated model turned from one step to another, or why that cannot be said. */
export type SimulatedPaperRotation =
  | {
      status: 'carried';
      /** `R`, with `p_T ≈ R · p_S` about the two models' centres, in the frame their cameras turn. */
      rotation: Mat3;
      /** The share of the paper it keeps where it was, 0–1. */
      kept: number;
    }
  | { status: 'not-carried'; why: 'paper-size' | 'too-little-kept'; kept: 0 };

/** The least share of the paper that decides alone, fitting together as one piece in both models. */
const MOST = 0.6;

/** Paper is where it was within this, of the model's size: a sheet simulated bends a little even where nothing folds it. */
const WHERE_IT_WAS = 0.05;

/**
 * How far a fit over all the paper leans toward no turn, of the two models'
 * sizes: a degree or two off what the paper says, and enough where it says
 * nothing for the view to stay about as it is. A flat sheet lies on the same
 * sheet folded in half and shut as well after a quarter turn about its fold as
 * before one, so the least bend in either would swing the view that far.
 */
const LEAN = 0.01;

/** The best-fitting paper stops changing within a few rounds; it is taken as it is after this many. */
const MOST_ROUNDS = 30;

/** Below this angle, in radians, the model has not turned: a hundredth of a degree, as two views are one within (`sameSpatialView`). */
const NO_TURN = (0.01 * Math.PI) / 180;

/** Fewer samples than this on both papers say nothing. */
const FEWEST = 3;

/** One model laid on another: turned about its own centre, `from`, onto the other's, `to`. */
interface Fit {
  rotation: Mat3;
  from: Vec3;
  to: Vec3;
}

const at = (positions: Float32Array, sample: number): Vec3 => [
  positions[sample * 3]!,
  positions[sample * 3 + 1]!,
  positions[sample * 3 + 2]!,
];

const away = (a: Vec3, b: Vec3): Vec3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];

function centreOf(positions: Float32Array, samples: readonly number[]): Vec3 {
  const sum = [0, 0, 0] as [number, number, number];
  for (const sample of samples)
    for (let axis = 0; axis < 3; axis += 1) sum[axis] += positions[sample * 3 + axis]!;
  return [sum[0] / samples.length, sum[1] / samples.length, sum[2] / samples.length];
}

/** The rotation that lays `samples` of the source's paper closest to the target's, leaning toward none by `lean`. */
function fitOver(
  source: Float32Array,
  target: Float32Array,
  samples: readonly number[],
  lean = 0
): Fit {
  const from = centreOf(source, samples);
  const to = centreOf(target, samples);
  const products = [0, 0, 0, 0, 0, 0, 0, 0, 0];
  let [ofSource, ofTarget] = [0, 0];
  for (const sample of samples) {
    const a = away(at(source, sample), from);
    const b = away(at(target, sample), to);
    for (let row = 0; row < 3; row += 1) {
      ofSource += a[row] ** 2;
      ofTarget += b[row] ** 2;
      for (let column = 0; column < 3; column += 1)
        products[row * 3 + column] += a[row] * b[column];
    }
  }
  const leaning = lean * Math.sqrt(ofSource * ofTarget);
  for (const diagonal of [0, 4, 8]) products[diagonal] += leaning;
  return { rotation: rotationOnto(products as unknown as Mat3), from, to };
}

/** How far the target has each of `samples` from where `fit` lays the source's. */
function missesOf(
  { rotation, from, to }: Fit,
  source: Float32Array,
  target: Float32Array,
  samples: readonly number[]
): number[] {
  return samples.map((sample) => {
    const laid = applyMat3(rotation, away(at(source, sample), from));
    return Math.hypot(...away(laid, away(at(target, sample), to)));
  });
}

/**
 * How the paper that still fits together as one piece in both models moved,
 * and how much of the paper moved so: fitted to the {@link MOST} of it that
 * fits best, and again to what then fits best, until that stays the same.
 */
function pieceFit(
  source: Float32Array,
  target: Float32Array,
  samples: readonly number[]
): { fit: Fit; kept: number } {
  const count = Math.ceil(MOST * samples.length);
  let fit = fitOver(source, target, samples);
  let misses = missesOf(fit, source, target, samples);
  let best: readonly number[] = [];
  for (let round = 0; round < MOST_ROUNDS; round += 1) {
    const most = [...misses].sort((a, b) => a - b)[count - 1]!;
    const next = samples.filter((_, index) => misses[index]! <= most);
    if (next.length === best.length && next.every((sample, index) => sample === best[index])) break;
    best = next;
    fit = fitOver(source, target, best);
    misses = missesOf(fit, source, target, samples);
  }
  const near = WHERE_IT_WAS * sizeOf(target, samples);
  return { fit, kept: misses.filter((miss) => miss < near).length / samples.length };
}

/** How far the paper reaches from its own centre, over all of it. */
function sizeOf(positions: Float32Array, samples: readonly number[]): number {
  const centre = centreOf(positions, samples);
  const square = (sample: number) => Math.hypot(...away(at(positions, sample), centre)) ** 2;
  return Math.sqrt(samples.reduce((sum, sample) => sum + square(sample), 0) / samples.length);
}

/**
 * How the model turned from `source` to `target`, two simulations of one
 * paper: by the paper that kept its shape where that is most of it, and by all
 * of it otherwise (see the module's comment). None between papers of two
 * sizes, as between two 3D steps. A turn too small to see is none, exactly.
 */
export function simulatedPaperRotation(
  source: SimulatedPaperMap,
  target: SimulatedPaperMap
): SimulatedPaperRotation {
  if (!samePaperSize(source, target)) return { status: 'not-carried', why: 'paper-size', kept: 0 };
  const samples: number[] = [];
  const count = Math.min(source.positions.length, target.positions.length) / 3;
  for (let sample = 0; sample < count; sample += 1)
    if (Number.isFinite(source.positions[sample * 3]! + target.positions[sample * 3]!))
      samples.push(sample);
  if (samples.length < FEWEST) return { status: 'not-carried', why: 'too-little-kept', kept: 0 };

  const { fit, kept } = pieceFit(source.positions, target.positions, samples);
  const { rotation } =
    kept >= MOST ? fit : fitOver(source.positions, target.positions, samples, LEAN);
  return {
    status: 'carried',
    rotation: rotationApart(rotation, IDENTITY_MAT3) <= NO_TURN ? IDENTITY_MAT3 : rotation,
    kept,
  };
}
