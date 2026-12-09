import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import type { SpreadInput, SpreadSolution } from '@oristudio/layer-spread';
import { answerSolve, isSolverRefusal, validSolution, type SpreadSolver } from './protocol';

const input: SpreadInput = {
  xy: [
    [0, 0],
    [1, 0],
    [0, 1],
  ],
  faces: [[0, 1, 2]],
  triangles: [[0, 1, 2]],
  triangleFaces: [0],
  orders: [],
  cells: [],
};
const solution = {
  version: 'normalized-50-v1',
  heights: [0, 0.1, 0],
  references: [
    { plane: [0, 0, 0], center: [0, 0, 0], samples: 1, rms: 0 },
    { plane: [0, 0, 0], center: [0, 0, 0], samples: 1, rms: 0 },
  ],
  diagnostics: { max_relative_warp: 0, max_slope: 0.1 },
} as SpreadSolution;
const withShifts = (shifts: unknown) => ({ ...solution, shifts }) as SpreadSolution;

it('accepts a solution with no shift, a whole one, or a side the solver left empty', () => {
  expect(validSolution(solution, input)).toBe(true);
  expect(
    validSolution(
      withShifts([
        [0, 0, -0.01, 0, 0, 0],
        [0, 0, 0.01, 0, 0, 0],
      ]),
      input
    )
  ).toBe(true);
  expect(validSolution(withShifts([[0, 0, -0.01, 0, 0, 0], []]), input)).toBe(true);
});

it('refuses a shift that does not fit the model or is not a credible number', () => {
  expect(validSolution(withShifts([[0, 0, 0, 0], []]), input)).toBe(false);
  expect(validSolution(withShifts([[0, 0, 0, 0, 0, 0]]), input)).toBe(false);
  expect(validSolution(withShifts([[0, 0, Number.NaN, 0, 0, 0], []]), input)).toBe(false);
  expect(validSolution(withShifts([[0, 0, 1.5, 0, 0, 0], []]), input)).toBe(false);
});

describe('a worker’s answer: kept only when every try answers the same', () => {
  const solver = (
    over: Partial<SpreadSolver<SpreadInput, SpreadSolution>> = {}
  ): SpreadSolver<SpreadInput, SpreadSolution> => ({
    ready: Promise.resolve(),
    solve: () => solution,
    valid: validSolution,
    failedCheck: 'unavailable',
    failedCheckMessage: 'Invalid layer spread result',
    ...over,
  });
  const throwing = (error: unknown) =>
    solver({
      solve: () => {
        throw error;
      },
    });
  const ask = (of: SpreadSolver<SpreadInput, SpreadSolution>) =>
    answerSolve({ generation: 7, input }, of);

  it('answers the solution, under the generation it was asked in', async () => {
    expect(await ask(solver())).toEqual({ generation: 7, kind: 'ready', solution });
  });

  it('refuses an input the solver judged before its QP: its geometry, its size, or the bridge’s reading of it', async () => {
    for (const message of [
      'Invalid spread geometry: non-convex spatial cell piece',
      'Spread resource limit exceeded: spatial overlap pairs',
      'Invalid spread input: missing field `xy`',
    ]) {
      expect(await ask(throwing(message))).toEqual({ generation: 7, kind: 'refused', message });
    }
  });

  it('keeps nothing of a solve that failed, which can turn on the clock: a time limit, a pose rejected after one', async () => {
    for (const message of [
      'Spread solve failed: spatial MaxTime',
      'Spread solve failed: non-finite heights',
      'Spread solve failed: pose rejected: relative warp 0.06, slope 0.2',
      'Spread solve failed: spatial residual 0.001',
    ]) {
      expect(await ask(throwing(message))).toEqual({ generation: 7, kind: 'unavailable', message });
    }
  });

  it('keeps nothing of a trap, a thrown Error, or a solver that never loaded', async () => {
    expect(await ask(throwing(new WebAssembly.RuntimeError('unreachable')))).toEqual({
      generation: 7,
      kind: 'unavailable',
      message: 'unreachable',
    });
    expect((await ask(throwing(new RangeError('Out of memory')))).kind).toBe('unavailable');
    const solve = vi.fn(() => solution);
    const failed = Promise.reject(new Error('the wasm did not load'));
    expect(await ask(solver({ ready: failed, solve }))).toEqual({
      generation: 7,
      kind: 'unavailable',
      message: 'the wasm did not load',
    });
    expect(solve).not.toHaveBeenCalled();
  });

  it('answers a solution that fails the check as the solver says: refused only when every try returns it', async () => {
    const bad = { ...solution, heights: [0, 0.5, 0] } as SpreadSolution;
    expect(await ask(solver({ solve: () => bad }))).toEqual({
      generation: 7,
      kind: 'unavailable',
      message: 'Invalid layer spread result',
    });
    expect(
      await ask(
        solver({
          solve: () => bad,
          failedCheck: 'refused',
          failedCheckMessage: 'Invalid spatial spread result',
        })
      )
    ).toEqual({
      generation: 7,
      kind: 'refused',
      message: 'Invalid spatial spread result',
    });
  });
});

describe('the bridge’s own refusals', () => {
  it('throws each refusal of an input as a string the protocol keeps, from both solves', async () => {
    const { initSync, solve_layer_spread, solve_spatial_spread } =
      await import('../generated/oristudio-layer-spread-wasm/oristudio_layer_spread_wasm');
    initSync({
      module: readFileSync(
        resolve('src/generated/oristudio-layer-spread-wasm/oristudio_layer_spread_wasm_bg.wasm')
      ),
    });
    const thrown = (solve: () => unknown) => {
      try {
        solve();
      } catch (error) {
        return error;
      }
      throw new Error('expected the solve to refuse');
    };
    const spatial = { faces: [], triangles: [], triangle_faces: [], groups: [], cells: [] };
    const refusals = [
      thrown(() => solve_layer_spread({})),
      thrown(() =>
        solve_spatial_spread({
          ...spatial,
          positions: [
            [0, 0, 0],
            [1, 0, 0],
          ],
        })
      ),
      thrown(() =>
        solve_spatial_spread({
          ...spatial,
          positions: Array.from({ length: 10_001 }, () => [0, 0, 0]),
        })
      ),
    ];
    expect(refusals.map((error) => String(error).split(':')[0])).toEqual([
      'Invalid spread input',
      'Invalid spread geometry',
      'Spread resource limit exceeded',
    ]);
    expect(refusals.every(isSolverRefusal)).toBe(true);
  });
});
