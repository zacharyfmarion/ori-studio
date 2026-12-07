import type { SpreadInput, SpreadSolution } from '@oristudio/layer-spread';

/** What a spread worker is asked: an input to solve, under the service's generation. */
export type SolveRequest<I> = { generation: number; input: I };
/**
 * A worker's answer. `refused`: the solver refused the input, and would again
 * however fast it ran — the service keeps it (`SpreadService`). `unavailable`:
 * no answer, which another try may give — the solver never loaded, it trapped,
 * or the solve itself failed, which can turn on the clock (`isSolverRefusal`).
 */
export type SolveResponse<S> =
  | { generation: number; kind: 'ready'; solution: S }
  | { generation: number; kind: 'refused' | 'unavailable'; message: string };

export type SpreadRequest = SolveRequest<SpreadInput>;
export type SpreadResponse = SolveResponse<SpreadSolution>;

/**
 * The refusals a solver throws for its input alone, before its QP runs: the
 * input's geometry (`SpreadError::Invalid`), its size (`SpreadError::Limit`),
 * and the flat bridge's reading of it (`crates/oristudio-layer-spread-wasm`).
 */
const INPUT_REFUSALS = [
  'Invalid spread geometry:',
  'Spread resource limit exceeded:',
  'Invalid spread input:',
];

/**
 * Whether a solve threw a refusal it would throw again on any try: one of
 * {@link INPUT_REFUSALS}, the bridge's `Err`, a string. Not a failure of the
 * solve itself (`Spread solve failed: …`): both QPs run under a wall-clock
 * `time_limit`, which Clarabel keeps in wasm too, so a solve slowed by a busy
 * machine can fail or stop early where another try would not. Not anything
 * else thrown either — a trap, an allocation that failed.
 */
export function isSolverRefusal(error: unknown): boolean {
  return typeof error === 'string' && INPUT_REFUSALS.some((prefix) => error.startsWith(prefix));
}

/** A spread worker's solver, as its worker answers with it (`answerSolve`). */
export interface SpreadSolver<I, S> {
  /** Settles once the solver has loaded: a rejection is `unavailable`. */
  ready: Promise<unknown>;
  /** The bridge's solve: it throws its refusals as strings (`isSolverRefusal`). */
  solve: (input: I) => S;
  /** Whether a solution may be drawn. */
  valid: (solution: S, input: I) => boolean;
  /**
   * What a solution that fails `valid` is: `refused` only when every solve of
   * the input returns that same solution — the spatial solve, which returns
   * none unless it converged — and `unavailable` when it may not: the flat
   * solve accepts one its time limit stopped.
   */
  failedCheck: 'refused' | 'unavailable';
  /** What a solution that fails `valid` says. */
  failedCheckMessage: string;
}

const messageOf = (error: unknown) => (error instanceof Error ? error.message : String(error));

/** A spread worker's answer to `request`, from `solver`: its solution, its refusal, or none (`SolveResponse`). */
export async function answerSolve<I, S>(
  { generation, input }: SolveRequest<I>,
  solver: SpreadSolver<I, S>
): Promise<SolveResponse<S>> {
  try {
    await solver.ready;
  } catch (error) {
    return { generation, kind: 'unavailable', message: messageOf(error) };
  }
  let solution: S;
  try {
    solution = solver.solve(input);
  } catch (error) {
    return {
      generation,
      kind: isSolverRefusal(error) ? 'refused' : 'unavailable',
      message: messageOf(error),
    };
  }
  if (!solver.valid(solution, input))
    return { generation, kind: solver.failedCheck, message: solver.failedCheckMessage };
  return { generation, kind: 'ready', solution };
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
            shift.every((v) => Number.isFinite(v) && Math.abs(v) <= 1)
        ))) &&
    value.diagnostics.max_relative_warp <= 0.051 &&
    value.diagnostics.max_slope <= 0.351
  );
}
