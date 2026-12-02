import type { SpreadInput, SpreadSolution } from '@oristudio/layer-spread';

export type SpreadRequest = { generation: number; input: SpreadInput };
/**
 * A worker's answer. `refused`: the solver itself refused the input, or gave
 * a result that fails its check — asking again answers the same, so the
 * service keeps it (`SpreadService`). `unavailable`: no answer, which another
 * try may give (the solver never loaded, or trapped).
 */
export type SpreadResponse =
  | { generation: number; kind: 'ready'; solution: SpreadSolution }
  | { generation: number; kind: 'refused' | 'unavailable'; message: string };

/**
 * Whether a solve threw its solver's own refusal: the wasm bridge answers one
 * as its `Err`, a string (`crates/oristudio-layer-spread-wasm`). Anything else
 * thrown — a trap, an allocation that failed — may not happen on another try.
 */
export function isSolverRefusal(error: unknown): boolean {
  return typeof error === 'string';
}

/** Reject corrupt/stale bridge output before any renderer can consume it. */
export function validSolution(value: SpreadSolution, input: SpreadInput): boolean {
  return (
    value.version === 'normalized-50-v1' &&
    value.heights.length === input.xy.length &&
    value.heights.every((z) => Number.isFinite(z) && Math.abs(z) <= 0.301) &&
    value.references.length === 2 &&
    value.references.every((r) => [...r.plane, ...r.center, r.rms].every(Number.isFinite)) &&
    // A side the solver could not shift is empty and draws unshifted.
    (value.shifts === undefined ||
      (value.shifts.length === 2 &&
        value.shifts.every(
          (shift) =>
            (shift.length === 0 || shift.length === 2 * input.xy.length) &&
            shift.every((v) => Number.isFinite(v) && Math.abs(v) <= 1),
        ))) &&
    value.diagnostics.max_relative_warp <= 0.051 &&
    value.diagnostics.max_slope <= 0.351
  );
}
