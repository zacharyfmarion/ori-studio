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
import {
  insertFoldStep,
  type FoldInsertDeletes,
  type FoldInsertDraft,
  type FoldInsertLater,
  type FoldInsertRefusalCode,
  type FoldStepRepin,
} from '../document/foldSequenceEdits';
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
 * Why an insert failed (D8, D9): a step that folded no longer folds with X
 * in place, or lands as the file would not keep it (`broken`); or the refold
 * could not keep the steps after X — the write it ends with did not go in
 * (`refused`).
 */
export type FoldInsertFailureCause = 'broken' | 'refused';

/** An insert that failed, as it asks whether to insert anyway (D9). */
export interface FoldInsertFailure {
  readonly cause: FoldInsertFailureCause;
  /** What Insert anyway deletes: the path's steps from the first that goes to its tip, and the branches. */
  readonly deletes: FoldInsertDeletes;
}

/**
 * What Insert anyway writes once the refold has ended (D9): the steps under
 * X as they folded again, re-pinned, and the steps it deletes; the document
 * so written; and what the refold found, null where it could not keep the
 * steps after X.
 */
export interface FoldInsertWrite {
  readonly later: FoldInsertLater;
  readonly document: FoldSequenceDocument;
  readonly report: FoldRebaseReport | null;
}

/**
 * What an insert does once its refold has ended (D3, D9), with what Insert
 * anyway writes: writes X at once (`write`); asks first about what the later
 * steps do differently, or what it could not check (`review`); fails, as
 * Insert anyway deletes steps, and asks first (`fail`, and why); or cannot
 * go in there at all (`block`, the walk's code) — the step on screen moved
 * on, a newer build's step is under it, or the file would not keep X even as
 * the last step.
 */
export type FoldInsertNext =
  | { readonly next: 'write' | 'review'; readonly write: FoldInsertWrite }
  | {
      readonly next: 'fail';
      readonly cause: FoldInsertFailureCause;
      readonly write: FoldInsertWrite;
    }
  | { readonly next: 'block'; readonly code: FoldInsertRefusalCode };

/**
 * {@link FoldInsertNext} for X, `id`, as `draft` puts it in `document`,
 * once the refold ended so: done, with its write, or refused, with its code.
 * Done, Insert anyway writes what the walk wrote — every step under X as it
 * folded again, each that no longer folds deleted with every step after it —
 * and fails where that deletes any step; otherwise it asks first only about
 * what the folder would see (`foldInsertNeedsReview`). Refused because the
 * write the refold ended with did not go in, Insert anyway makes X the last
 * step, every step after the step on screen deleted, where the file keeps X
 * so; it fails, and asks first. Refused for any other reason, it is blocked.
 */
export function foldInsertNext(
  document: FoldSequenceDocument,
  draft: FoldInsertDraft,
  ended:
    | {
        readonly status: 'done';
        readonly document: FoldSequenceDocument;
        readonly repins: ReadonlyMap<string, FoldStepRepin>;
        readonly deletes: readonly string[];
        readonly report: FoldRebaseReport;
      }
    | { readonly status: 'refused'; readonly code: FoldInsertRefusalCode },
  id: string
): FoldInsertNext {
  if (ended.status === 'refused') {
    const later: FoldInsertLater = { repins: new Map(), deletes: [draft.before] };
    const last =
      ended.code === 'insert_not_insertable'
        ? insertFoldStep(document, draft, later, () => id)
        : null;
    return last
      ? { next: 'fail', cause: 'refused', write: { later, document: last.document, report: null } }
      : { next: 'block', code: ended.code };
  }
  const write: FoldInsertWrite = {
    later: { repins: ended.repins, deletes: ended.deletes },
    document: ended.document,
    report: ended.report,
  };
  if (ended.deletes.length > 0) return { next: 'fail', cause: 'broken', write };
  return { next: foldInsertNeedsReview(ended.report) ? 'review' : 'write', write };
}

/**
 * An insert's phase: `refolding` the steps under X; in `review`, asking
 * about what changed (D3); `failed`, asking whether to insert anyway, which
 * deletes steps (D9).
 */
export type FoldInsertProgress =
  | { readonly status: 'idle' }
  | (FoldInsertUnderWay & { readonly status: 'refolding' })
  | (FoldInsertUnderWay & { readonly status: 'review' })
  | (FoldInsertUnderWay & { readonly status: 'failed'; readonly failure: FoldInsertFailure });

/** Where an insert under way is: refolding, or asking. */
export type FoldInsertPhase = Exclude<FoldInsertProgress['status'], 'idle'>;

/**
 * How an insert ended: written (`inserted`), any step that no longer folded
 * deleted with what follows it (D9); stopped before it wrote (`cancelled`)
 * by the folder, by a change to what it folds from, or by the engine going
 * or being let go; X refused by the engine (`refused`); not possible there
 * (`blocked`); a failure (`failed`); the document gone on meanwhile, so
 * nothing was written (`stale`); or nothing could be folded.
 */
export type FoldInsertOutcome =
  | {
      readonly status: 'inserted';
      readonly stepId: string;
      readonly fingerprint: FoldStateFingerprint;
      /** What its refold found; null where it could not keep the steps after X, made the last step. */
      readonly report: FoldRebaseReport | null;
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
 * An answer to what an insert asks: write it anyway (`confirm`, Insert
 * anyway, the review's or a failed insert's), or not.
 */
export type FoldInsertAnswer = 'confirm' | 'cancel';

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
   * is stopped meanwhile.
   */
  ask(during: Exclude<FoldInsertPhase, 'refolding'>): Promise<FoldInsertAnswer>;
  /** Insert anyway, the answer to what it asks. False when it asks nothing. */
  confirm(): boolean;
}

export function createFoldInsertRun(): FoldInsertRun {
  let cancelled: FoldInsertCancelCause | null = null;
  let during: FoldInsertPhase = 'refolding';
  let gate: FoldInsertGate | null = null;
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
    ask(asked) {
      during = asked;
      gate = createFoldInsertGate();
      if (cancelled !== null) gate.settle('cancel');
      return gate.wait();
    },
    confirm: () => cancelled === null && gate !== null && gate.settle('confirm'),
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
 * replay will not ask for is left out, to be let go: one `written` deleted,
 * one with no state (it broke, or a break above it stops it), one whose
 * details the session does not hold, one whose parent is left out (the
 * replay folds from another state there), and a step from the same state as
 * one already offered (a second offer would take its slot; the replay lands
 * both at one path).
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
