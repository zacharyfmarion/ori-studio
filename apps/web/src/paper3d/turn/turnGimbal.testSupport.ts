/**
 * What the gimbal's tests measure with: shared by its tests here
 * (`turnGimbal.test.ts`) and the ones that pin it against Fold's named views
 * and file format (`fold/tools/rotate/foldTurnGimbal.test.ts`), which this
 * core's tests may not import (`implementation-plans/pose-floor-rotation.md`,
 * L17).
 */
import type { Mat3 } from '@treemaker/origami-simulator';
import { expect } from 'vitest';

export function expectMat3Close(actual: Mat3, expected: Mat3, digits = 12) {
  for (let i = 0; i < 9; i += 1) expect(actual[i]).toBeCloseTo(expected[i]!, digits);
}

/** The largest difference between two matrices or vectors, entry by entry. */
export function apart(a: readonly number[], b: readonly number[]): number {
  return Math.max(...a.map((x, i) => Math.abs(x - b[i]!)));
}

/** A seeded generator, so a failure names the same turns every run. */
export function random(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state * 1664525 + 1013904223) >>> 0;
    return state / 2 ** 32;
  };
}
