/**
 * Insert as the Fold session runs it (`implementation-plans/fold-insert-step.md`,
 * "Session: insertStep"): what the snapshot says of an insert under way, how
 * one ends, the run every way of ending one goes through, the gate its review
 * or its failure waits at, and what the session hands the replay once it has
 * written. The session (`foldSession.ts`) drives them.
 *
 * Pure: no React, no store, no engine.
 */
import type { WasmErrorEnvelope } from '../../engine/types';
import type { FoldStateFingerprint } from '../document/foldDigest';
import {
  foldInsertNeedsReview,
  type FoldRebaseNode,
  type FoldRebaseReport,
} from '../document/foldRebase';
import {
  isLockedStep,
  type FoldChoices,
  type FoldOp,
  type FoldSequenceDocument,
} from '../document/foldSequenceDocument';
import type { FoldInsertRefusalCode, FoldReplaceDeletes } from '../document/foldSequenceEdits';
import { childrenOf, foldStepTree } from '../document/foldStepTree';
import type { FoldEngineStateHandle } from '../engine/foldEnginePort';
import type { FoldEngineRefused } from '../engine/foldEngineWire';
import type { FoldUnavailable } from './foldSession';
import {
  foldAdoptionKey,
  type FoldAdoptedState,
  type FoldEngineStepInput,
} from './foldSessionEngine';
import type { FoldLandedNode, FoldStateDetails } from './foldSessionState';

/**
 * An insert under way (D5: one at a time): X between `after` and `before`,
 * landed at `state`; how far the refold of the steps under it has come, and
 * what each came out as; and, once it asks, the report it asks about.
 */
export interface FoldInsertUnderWay {
  readonly after: string | null;
  readonly before: string;
  readonly stepId: string;
  readonly op: FoldOp;
  readonly state: FoldEngineStateHandle;
  readonly fingerprint: FoldStateFingerprint;
  readonly done: number;
  readonly total: number;
  readonly nodes: ReadonlyMap<string, FoldRebaseNode<FoldEngineStateHandle>>;
  /** What the refold found; null while it runs, and where it could not keep X (`refused`). */
  readonly report: FoldRebaseReport | null;
}

/**
 * Why an insert failed (D8): a step on the active path no longer folds with
 * X in place (`broken`), or the refold could not keep X there — a later
 * step the file would not keep as it now folds (`refused`).
 */
export type FoldInsertFailureCause = 'broken' | 'refused';

/** An insert that failed, as it asks whether to Replace (D8). */
export interface FoldInsertFailure {
  readonly cause: FoldInsertFailureCause;
  /** What Replace deletes: the path's steps from `before` to its tip, and the branches that leave them. */
  readonly deletes: FoldReplaceDeletes;
}

/**
 * What an insert does once its refold has ended (D3, D8): writes X at once
 * (`write`); asks first about what the later steps do differently, or what
 * it could not check (`review`); fails, and asks whether to Replace (`fail`,
 * and why); or cannot go in there at all (`block`, the walk's code) — the
 * step on screen moved on, or a newer build's step is under it, or Replace
 * could not write X either.
 */
export type FoldInsertNext =
  | { readonly next: 'write' | 'review' }
  | { readonly next: 'fail'; readonly cause: FoldInsertFailureCause }
  | { readonly next: 'block'; readonly code: FoldInsertRefusalCode };

/**
 * {@link FoldInsertNext} for a refold that ended so: done with its report,
 * or refused with its code. `replaceable`: whether Replace could write X in
 * place of the steps after the step on screen (`replaceFoldSteps`). A step on
 * the path that no longer folds fails the insert only where Replace is there
 * to offer; anywhere else it is asked about in the review. A step the refold
 * could not check never fails it: it is asked about (`foldInsertNeedsReview`).
 */
export function foldInsertNext(
  ended:
    | { readonly status: 'done'; readonly report: FoldRebaseReport }
    | { readonly status: 'refused'; readonly code: FoldInsertRefusalCode },
  replaceable: boolean
): FoldInsertNext {
  if (ended.status === 'refused') {
    return ended.code === 'insert_not_insertable' && replaceable
      ? { next: 'fail', cause: 'refused' }
      : { next: 'block', code: ended.code };
  }
  if (ended.report.path.broken !== null && replaceable) return { next: 'fail', cause: 'broken' };
  return { next: foldInsertNeedsReview(ended.report) ? 'review' : 'write' };
}

/**
 * An insert's phase: `refolding` the steps under X; in `review`, asking
 * about what changed (D3); `failed`, asking whether to Replace (D8).
 */
export type FoldInsertProgress =
  | { readonly status: 'idle' }
  | (FoldInsertUnderWay & { readonly status: 'refolding' })
  | (FoldInsertUnderWay & { readonly status: 'review' })
  | (FoldInsertUnderWay & { readonly status: 'failed'; readonly failure: FoldInsertFailure });

/** Where an insert under way is: refolding, or asking. */
export type FoldInsertPhase = Exclude<FoldInsertProgress['status'], 'idle'>;

/**
 * How an insert ended: written (`inserted`), or written in place of the
 * steps after the step on screen, which it deleted (`replaced`, D8);
 * stopped before it wrote (`cancelled`) by the folder, by a change to what
 * it folds from, or by the engine going or being let go; X refused by the
 * engine (`refused`); not possible there (`blocked`); a failure (`failed`);
 * the document gone on meanwhile, so nothing was written (`stale`); or
 * nothing could be folded.
 */
export type FoldInsertOutcome =
  | {
      readonly status: 'inserted';
      readonly stepId: string;
      readonly fingerprint: FoldStateFingerprint;
      readonly report: FoldRebaseReport;
    }
  | {
      readonly status: 'replaced';
      readonly stepId: string;
      readonly fingerprint: FoldStateFingerprint;
      /** Why the insert failed, and what Replace deleted. */
      readonly failure: FoldInsertFailure;
    }
  | {
      readonly status: 'cancelled';
      readonly by: 'user' | 'change' | 'engine';
      readonly during: FoldInsertPhase;
    }
  | { readonly status: 'refused'; readonly refused: FoldEngineRefused }
  | { readonly status: 'blocked'; readonly code: FoldInsertRefusalCode }
  | { readonly status: 'failed'; readonly error: WasmErrorEnvelope }
  | { readonly status: 'stale' }
  | FoldUnavailable;

export const FOLD_INSERT_IDLE: FoldInsertProgress = Object.freeze({ status: 'idle' });

/** Who stopped an insert before it wrote. */
export type FoldInsertCancelCause = Extract<FoldInsertOutcome, { status: 'cancelled' }>['by'];

/**
 * An answer to what an insert asks: write it anyway (`confirm`: the
 * review's Insert anyway, or a failed insert's whose refold ran), write
 * Replace (a failed insert's, D8), or neither.
 */
export type FoldInsertAnswer = 'confirm' | 'cancel' | 'replace';

export interface FoldInsertGate {
  /** The answer, once given. */
  wait(): Promise<FoldInsertAnswer>;
  /** Give the answer: true for the first, the one kept; every later one is ignored. */
  settle(answer: FoldInsertAnswer): boolean;
}

/** One answer to one review: the first settles it. */
export function createFoldInsertGate(): FoldInsertGate {
  let settled = false;
  let resolve: (answer: FoldInsertAnswer) => void = () => undefined;
  const answer = new Promise<FoldInsertAnswer>((given) => {
    resolve = given;
  });
  return {
    wait: () => answer,
    settle(given) {
      if (settled) return false;
      settled = true;
      resolve(given);
      return true;
    },
  };
}

/**
 * One insert, from its ask to its end, as the session follows it. Every way
 * the session ends one — `cancelInsert`, a change to the document, the
 * reader or the load, a lost engine, a stop — is a {@link FoldInsertRun.cancel},
 * which wakes whatever the insert waits on: the replay it needs settled, or
 * the folder's answer.
 */
export interface FoldInsertRun {
  /** Who stopped it; null while it is current. */
  readonly cancelled: FoldInsertCancelCause | null;
  /** Where it is: refolding until it asks, then in review or failed. */
  readonly during: FoldInsertPhase;
  /** Not stopped: the walk's `current`. */
  current(): boolean;
  /** Stop it, and wake what it waits on. False when it was stopped already. */
  cancel(by: FoldInsertCancelCause): boolean;
  /** Called once, when it is stopped. Returns the unsubscribe. */
  onCancel(listener: () => void): () => void;
  /**
   * Wait until `ready` holds — asked now, then on each call `subscribe`
   * passes on — or the run is stopped: true for ready, false for stopped.
   */
  until(ready: () => boolean, subscribe: (listener: () => void) => () => void): Promise<boolean>;
  /**
   * Ask the folder, in review or failed: the answer, `cancel` when the run
   * is stopped meanwhile. Only `takes` answer it; Cancel always does.
   */
  ask(
    during: Exclude<FoldInsertPhase, 'refolding'>,
    takes: readonly Exclude<FoldInsertAnswer, 'cancel'>[]
  ): Promise<FoldInsertAnswer>;
  /** Answer what it asks. False when it asks nothing, or takes no such answer. */
  answer(given: Exclude<FoldInsertAnswer, 'cancel'>): boolean;
}

export function createFoldInsertRun(): FoldInsertRun {
  let cancelled: FoldInsertCancelCause | null = null;
  let during: FoldInsertPhase = 'refolding';
  let gate: FoldInsertGate | null = null;
  let takes: readonly FoldInsertAnswer[] = [];
  const listeners = new Set<() => void>();
  const onCancel = (listener: () => void) => {
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  };
  return {
    get cancelled() {
      return cancelled;
    },
    get during() {
      return during;
    },
    current: () => cancelled === null,
    cancel(by) {
      if (cancelled !== null) return false;
      cancelled = by;
      gate?.settle('cancel');
      for (const listener of [...listeners]) listener();
      listeners.clear();
      return true;
    },
    onCancel,
    until(ready, subscribe) {
      if (cancelled !== null) return Promise.resolve(false);
      if (ready()) return Promise.resolve(true);
      return new Promise<boolean>((resolve) => {
        const finish = (answer: boolean) => {
          unsubscribe();
          stopListening();
          resolve(answer);
        };
        const unsubscribe = subscribe(() => {
          if (cancelled === null && ready()) finish(true);
        });
        const stopListening = onCancel(() => finish(false));
      });
    },
    ask(asked, answers) {
      during = asked;
      takes = answers;
      gate = createFoldInsertGate();
      if (cancelled !== null) gate.settle('cancel');
      return gate.wait();
    },
    answer: (given) =>
      cancelled === null && gate !== null && takes.includes(given) && gate.settle(given),
  };
}

/** X as the session landed it: its id, the state on screen it folds from, its step, and what it landed. */
export interface FoldInsertedStep {
  readonly id: string;
  readonly parent: FoldEngineStateHandle;
  readonly op: FoldOp;
  readonly choices?: FoldChoices;
  readonly state: FoldEngineStateHandle;
  readonly fingerprint: FoldStateFingerprint;
  readonly details: FoldStateDetails;
}

/** A state an insert landed, offered to the replay as the step it will ask for (`FoldSessionEngine.adopt`). */
export interface FoldInsertAdoption {
  readonly parent: FoldEngineStateHandle;
  readonly step: FoldEngineStepInput;
  readonly landed: FoldAdoptedState;
}

/** What an insert hands the replay of the document it wrote. */
export interface FoldInsertHandOff {
  /** X first, then the steps under it, each after its parent. */
  readonly adoptions: readonly FoldInsertAdoption[];
  /** The same steps, as the session shows them until that replay reaches them. */
  readonly landed: readonly FoldLandedNode[];
}

/**
 * Every state an insert landed that the replay of `written` will ask for, as
 * it will ask: X from the step on screen, and each step under X that landed,
 * from its parent's new state, with its op and choices as written. A step the
 * replay will not ask for is left out, to be let go: one with no state (it
 * broke, or a break above it stops it), one whose details the session does
 * not hold, one whose parent is left out (the replay folds from another
 * state there), and a step from the same state as one already offered (a
 * second offer would take its slot; the replay lands both at one path).
 */
export function foldInsertHandOff(
  written: FoldSequenceDocument,
  nodes: ReadonlyMap<string, FoldRebaseNode<FoldEngineStateHandle>>,
  x: FoldInsertedStep,
  details: (state: FoldEngineStateHandle) => FoldStateDetails | undefined
): FoldInsertHandOff {
  const tree = foldStepTree(written.steps);
  const first = stepOf(x.op, x.choices);
  const adoptions: FoldInsertAdoption[] = [
    {
      parent: x.parent,
      step: first,
      landed: { state: x.state, fingerprint: x.fingerprint, details: x.details },
    },
  ];
  const landed: FoldLandedNode[] = [
    { id: x.id, state: x.state, fingerprint: x.fingerprint, status: 'ok' },
  ];
  const slots = new Set([foldAdoptionKey(x.parent, first)]);
  const queue: { id: string; state: FoldEngineStateHandle }[] = [{ id: x.id, state: x.state }];
  for (let next = queue.shift(); next !== undefined; next = queue.shift()) {
    for (const child of childrenOf(tree, next.id)) {
      const replay = nodes.get(child.id)?.replay;
      if (isLockedStep(child) || !replay?.state || !replay.fingerprint) continue;
      if (replay.status !== 'ok' && replay.status !== 'changed') continue;
      const known = details(replay.state);
      const step = stepOf(child.op, child.choices);
      const slot = foldAdoptionKey(next.state, step);
      if (!known || slots.has(slot)) continue;
      slots.add(slot);
      adoptions.push({
        parent: next.state,
        step,
        landed: { state: replay.state, fingerprint: replay.fingerprint, details: known },
      });
      landed.push({
        id: child.id,
        state: replay.state,
        fingerprint: replay.fingerprint,
        status: replay.status,
      });
      queue.push({ id: child.id, state: replay.state });
    }
  }
  return { adoptions, landed };
}

/** A step's request as the replay spells it: no `choices` key for none. */
function stepOf(op: FoldOp, choices: FoldChoices | undefined): FoldEngineStepInput {
  return choices ? { op, choices } : { op };
}
