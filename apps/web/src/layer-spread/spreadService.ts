import type { SpreadInput, SpreadSolution } from '@oristudio/layer-spread';
import { validSolution, type SolveRequest, type SolveResponse } from './protocol';

export interface SpreadWorker<I = SpreadInput, S = SpreadSolution> {
  postMessage(request: SolveRequest<I>): void;
  terminate(): void;
  /** `refused` and `unavailable` as `SolveResponse` says: only a refusal is kept. */
  onmessage: ((event: MessageEvent<SolveResponse<S>>) => void) | null;
  onerror: ((event: ErrorEvent) => void) | null;
}
export interface SpreadLease<S = SpreadSolution> {
  promise: Promise<S>;
  release(): void;
}
interface Pending<I, S> {
  input: I;
  key: string;
  refs: number;
  priority: number;
  promise: Promise<S>;
  resolve: (value: S) => void;
  reject: (reason: Error) => void;
}
/** An input's answer, kept: its solution, or the solver's refusal of it. */
type Cached<S> = { solution: S; bytes: number } | { refusal: Error; bytes: number };

/** One cancellable worker and a byte-bounded cache shared by Fold and Diagram.
 * Releasing a lease never cancels another consumer. Termination interrupts
 * synchronous WASM, rather than merely ignoring its eventual answer.
 *
 * The cache keeps the solver's refusals too, by the same content key and in the
 * same budget: asking again answers the same, so a refused input is answered at
 * once — every lease rejects with the one error kept, so a caller can tell a
 * refusal it has seen (`foldStep3dPicture` reports one once). Only a refusal of
 * the input itself is kept (`SolveResponse`, `isSolverRefusal`): a solver that
 * never loaded, a trap, a solve that failed or stopped on its clock, a timeout
 * or a worker that failed may answer on another try, and keeps nothing.
 */
export class SpreadService<I = SpreadInput, S = SpreadSolution> {
  private worker: SpreadWorker<I, S> | null = null;
  private generation = 0;
  private active: Pending<I, S> | null = null;
  private pending = new Map<string, Pending<I, S>>();
  private cache = new Map<string, Cached<S>>();
  private bytes = 0;
  private timer: ReturnType<typeof setTimeout> | null = null;
  constructor(
    private factory: () => SpreadWorker<I, S>,
    private budget = 32 * 1024 * 1024,
    private timeoutMs = 15_000,
    private validate: (solution: S, input: I) => boolean = validSolution as unknown as (
      solution: S,
      input: I
    ) => boolean,
    // Preserve the flat solver's O(1) accounting and cache capacity without
    // serializing its results. Other result shapes provide their own estimator.
    private solutionBytes: (solution: S) => number = (solution) => {
      const { heights, shifts } = solution as SpreadSolution;
      return 8 * (heights.length + (shifts?.[0].length ?? 0) + (shifts?.[1].length ?? 0));
    },
    private workerLifetime: 'reuse' | 'recycle' = 'reuse'
  ) {}

  acquire(input: I, priority = 1): SpreadLease<S> {
    // An exact content key, not a lossy hash. View/style are absent by contract.
    const key = JSON.stringify(input);
    const cached = this.cache.get(key);
    if (cached) {
      this.cache.delete(key);
      this.cache.set(key, cached);
      if ('refusal' in cached) {
        const refused = Promise.reject(cached.refusal);
        // As a pending lease's: a caller that no longer awaits it is no unhandled rejection.
        void refused.catch(() => {});
        return { promise: refused, release: () => {} };
      }
      return { promise: Promise.resolve(cached.solution), release: () => {} };
    }
    let request = this.pending.get(key);
    if (!request) {
      let resolve!: Pending<I, S>['resolve'], reject!: Pending<I, S>['reject'];
      const promise = new Promise<S>((yes, no) => {
        resolve = yes;
        reject = no;
      });
      // A cancelled component may no longer await its lease. Keep cancellation
      // from becoming a global unhandled rejection; callers still receive it.
      void promise.catch(() => {});
      request = { input, key, refs: 0, priority, promise, resolve, reject };
      this.pending.set(key, request);
    }
    request.refs++;
    request.priority = Math.max(request.priority, priority);
    // Visible interaction preempts a thumbnail solve. Its lease stays queued
    // and resumes later; terminating WASM is the only way to interrupt it.
    if (this.active && request.priority > this.active.priority) {
      this.stopWorker();
      this.active = null;
    }
    this.pump();
    let released = false;
    return {
      promise: request.promise,
      release: () => {
        if (released) return;
        released = true;
        if (--request.refs > 0 || !this.pending.has(key)) return;
        this.pending.delete(key);
        request.reject(new DOMException('Layer spread request released', 'AbortError'));
        if (this.active === request) {
          this.stopWorker();
          this.active = null;
        }
        this.pump();
      },
    };
  }

  peek(input: I): S | null {
    const cached = this.cache.get(JSON.stringify(input));
    return cached && 'solution' in cached ? cached.solution : null;
  }
  get retainedBytes(): number {
    return this.bytes;
  }
  dispose(): void {
    this.stopWorker();
    this.active = null;
    for (const request of this.pending.values())
      request.reject(new DOMException('Layer spread service disposed', 'AbortError'));
    this.pending.clear();
    this.cache.clear();
    this.bytes = 0;
  }
  private stopWorker(): void {
    this.generation++;
    if (this.timer !== null) clearTimeout(this.timer);
    this.timer = null;
    this.worker?.terminate();
    this.worker = null;
  }
  private pump(): void {
    if (this.active) return;
    const next = [...this.pending.values()].sort((a, b) => b.priority - a.priority)[0];
    if (!next) return;
    this.active = next;
    const generation = ++this.generation;
    try {
      this.worker ??= this.factory();
      this.worker.onmessage = ({ data }) => {
        if (data.generation !== generation || this.active !== next) return;
        if (data.kind !== 'ready')
          this.finish(next, new Error(data.message), undefined, data.kind === 'refused');
        else if (!this.validate(data.solution, next.input))
          this.finish(next, new Error('Invalid layer spread result'));
        else this.finish(next, null, data.solution);
      };
      this.worker.onerror = () => {
        if (this.active === next) this.finish(next, new Error('Layer spread worker failed'));
      };
      this.timer = setTimeout(() => {
        if (this.active === next)
          this.finish(next, new Error('Layer spread exceeded its time budget'));
      }, this.timeoutMs);
      this.worker.postMessage({ generation, input: next.input });
    } catch (error) {
      this.finish(next, error instanceof Error ? error : new Error(String(error)));
    }
  }
  private finish(request: Pending<I, S>, error: Error | null, solution?: S, refused = false): void {
    if (this.timer !== null) clearTimeout(this.timer);
    this.timer = null;
    this.active = null;
    this.pending.delete(request.key);
    if (error || !solution) {
      this.stopWorker();
      const failure = error ?? new Error('Missing layer spread result');
      if (refused)
        this.keep(request.key, {
          refusal: failure,
          bytes: 2 * (request.key.length + failure.message.length) + 2048,
        });
      request.reject(failure);
    } else {
      this.keep(request.key, {
        solution,
        bytes: 2 * request.key.length + this.solutionBytes(solution) + 2048,
      });
      // Free the worker's WASM high-water memory, retaining only the small
      // solution cache. Pump starts a fresh worker if another lease is queued.
      if (this.workerLifetime === 'recycle') this.stopWorker();
      request.resolve(solution);
    }
    this.pump();
  }
  /** Keep an answer under its key, the least recently used going first to fit the budget; one over it is not kept. */
  private keep(key: string, entry: Cached<S>): void {
    if (entry.bytes > this.budget) return;
    while (this.bytes + entry.bytes > this.budget) {
      const oldest = this.cache.entries().next().value;
      if (!oldest) break;
      this.cache.delete(oldest[0]);
      this.bytes -= oldest[1].bytes;
    }
    this.cache.set(key, entry);
    this.bytes += entry.bytes;
  }
}

let shared: SpreadService | undefined;
export function layerSpreadService(): SpreadService {
  return (shared ??= new SpreadService(
    () => new Worker(new URL('./spread.worker.ts', import.meta.url), { type: 'module' })
  ));
}
