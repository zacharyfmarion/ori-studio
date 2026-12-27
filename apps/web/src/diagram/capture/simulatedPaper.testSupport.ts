/**
 * Simulated paper for the pose-carry tests, folded by a formula rather than a
 * solver: where each sample of the sheet is in a model (`SimulatedPaperMap`).
 */
import type { Mat3 } from '@treemaker/origami-simulator';
import { applyMat3, type Vec3 } from '../../paper3d/roomCamera';
import { SIMULATED_SAMPLES, type SimulatedPaperMap } from './simulatedPoseCarry';

/** A fold of a sheet that reaches from −1 to 1 along x and z, flat at y = 0. */
export type PaperFold = (x: number, z: number) => Vec3;

/** The sheet as it lies before it is folded. */
export const FLAT_SHEET: PaperFold = (x, z) => [x, 0, z];

/** The sheet folded along the line x = `at`, what lies past it turned up by `angle`; the rest where it was. */
export const flapUp =
  (at: number, angle: number): PaperFold =>
  (x, z) =>
    x <= at ? [x, 0, z] : [at + (x - at) * Math.cos(angle), (x - at) * Math.sin(angle), z];

/** The sheet rolled about its middle line, every bit of it bent: `angle` from edge to edge. */
export const rolled =
  (angle: number): PaperFold =>
  (x, z) => {
    const radius = 2 / angle;
    const along = x / radius;
    return [radius * Math.sin(along), radius * (1 - Math.cos(along)), z];
  };

/** `fold`, the whole model then turned by `rotation` and moved by `by`. */
export const turnedFold =
  (fold: PaperFold, rotation: Mat3, by: Vec3 = [0, 0, 0]): PaperFold =>
  (x, z) => {
    const [a, b, c] = applyMat3(rotation, fold(x, z));
    return [a + by[0], b + by[1], c + by[2]];
  };

/** `fold`'s paper as a step's is read, on a sheet `width` by `height`; off the paper where `off` says so. */
export function simulatedPaper(
  fold: PaperFold,
  {
    width = 200,
    height = 200,
    off = () => false,
  }: {
    width?: number;
    height?: number;
    off?: (x: number, z: number) => boolean;
  } = {}
): SimulatedPaperMap {
  const positions: number[] = [];
  for (let at = 0; at < SIMULATED_SAMPLES.length; at += 2) {
    const [x, z] = [SIMULATED_SAMPLES[at]! * 2 - 1, SIMULATED_SAMPLES[at + 1]! * 2 - 1];
    positions.push(...(off(x, z) ? [NaN, NaN, NaN] : fold(x, z)));
  }
  return { positions: Float32Array.from(positions), width, height };
}
