/**
 * The Fold session: the one place the document, the replay and the engine
 * meet (plan D6, D7, D14). Every Fold surface reads it.
 *
 * - **Replay follows the document.** While a surface holds the session, every
 *   change to folding inputs — a commit, a delete, the paper, an undo, a
 *   redo, a load — replays it through `foldReplay`. Presentation-only edits
 *   (spread, notes, marks) publish directly without replay. Replay takes the
 *   active path first, reporting progress; every path cached by `fh1`, so an
 *   undo or a note edit asks the engine nothing; a run for a document since
 *   replaced is superseded by the run its replacement starts, and its
 *   progress, which names the load it replayed, is never shown for another.
 * - **Kept a while after the last surface** (`linger`): leaving Fold for the
 *   Diagram and coming back finds every state where it was, so the step on
 *   screen is shown at once and nothing is replayed — or, after an edit made
 *   meanwhile, only what it changed. Nothing runs while it waits, and a load
 *   or a lost engine ends it at once.
 * - **Handles die with their engine.** A worker that is terminated or crashes
 *   takes every state with it, and its successor numbers states from 1 again
 *   (the generation rule, `foldEnginePort`). The session forgets every handle
 *   and everything folded from one, and replays. A crash that keeps
 *   recurring stops that after {@link MAX_RESTARTS} tries, until the next
 *   change or a retry.
 * - **The step a tool is folding** (D14 tier 3) is folded from the step on
 *   screen, latest request wins: `preview` lands it or says why not, with the
 *   engine's fixes; `commitStep` appends it through the store with `expect`
 *   the state's `fs1`, and hands the landed state to the replay that follows,
 *   so committing folds nothing twice. A commit is made only at the active
 *   path's tip: anywhere else it is refused (`not-at-tip`) before anything
 *   folds, and again once it has folded, should a step have come after it
 *   meanwhile (a redo), as no step starts a branch any more
 *   (`implementation-plans/fold-insert-step.md`, D7). The branches a file
 *   already holds still load, replay and navigate.
 * - **Insert** puts any one step in before the next step on the path
 *   instead, from a step that is not the tip (D8): `insertStep` folds it,
 *   or `insertLanded` takes it as the engine landed it, and every step after
 *   it is folded again on top of it (`rebaseFoldSteps`); it asks first when
 *   that changes anything the folder sees (D3), and writes it all as one
 *   undo step. It is the one edit that moves steps under their ids — each
 *   step below gets a new path — so what the replay said of them is dropped,
 *   and every state the refold landed is shown at once and handed to the
 *   replay, as a commit's is. One at a time, and never beside a commit (D5).
 * - **Queries** on any landed state go through {@link FoldSession.withState}:
 *   one line per call the bridge offers, and a handle that outlived its engine
 *   comes back unavailable rather than naming some other state.
 *
 * The document and the engine are injected (`FoldSessionDocumentSource`,
 * `FoldSessionRuntime`): the store and the worker in the app
 * (`store/workspaceStore/foldSession.ts`), fakes or the in-process bridge in
 * tests. No React.
 */

import { createStore, type StoreApi } from 'zustand/vanilla';
import type { WasmErrorEnvelope } from '../../engine/types';
import type {
  FoldPreviewResult,
  FoldSequenceClientLossListener,
  FoldSequenceClientLossReason,
} from '../../store/workspaceStore/foldSequenceRuntime';
import type { FoldSequenceWorkerApi } from '../../workers/foldSequenceWorker';
import { resolveFoldReturn } from '../document/foldReturn';
import type { FoldStateFingerprint } from '../document/foldDigest';
import { foldReaderActivePath, type FoldReaderState } from '../document/foldReaderState';
import {
  foldInsertNeedsReview,
  rebaseFoldSteps,
  type FoldRebaseResult,
} from '../document/foldRebase';
import {
  createFoldReplayer,
  type FoldReplayer,
  type FoldReplayProgress,
} from '../document/foldReplay';
import {
  randomFoldId,
  type FoldChoices,
  type FoldOp,
  type FoldPaperShape,
  type SheetPoint,
} from '../document/foldSequenceDocument';
import type { HeldFoldSequence } from '../document/foldSequenceFile';
import { foldStepTree, subtreeIds } from '../document/foldStepTree';
import {
  canInsertFoldOp,
  foldInsertTarget,
  foldReplaceDeletes,
  replaceFoldSteps,
  type FoldInsertDraft,
  type FoldStepDraft,
  type FoldStepRepin,
} from '../document/foldSequenceEdits';
import type { FoldCompoundReport } from '../engine/foldEngineCompoundWire';
import type { FoldRigidMotion } from '../engine/foldEngineSpatialWire';
import {
  foldStateLostError,
  type FoldEngineSource,
  type FoldEngineStateHandle,
} from '../engine/foldEnginePort';
import type { FoldEngineCrashCause } from '../engine/foldEngineTrap';
import { sameFoldReplayInput } from './sameFoldReplayInput';
import { nextFoldTask, type FoldSearchTicket } from '../engine/foldSearch';
import type { FoldOrderQuery, FoldOrderSelection } from '../engine/foldEngineCompoundCalls';
import {
  foldPreviewWants,
  type FoldPreviewed,
  type FoldPreviewWants,
} from '../engine/foldEnginePreview';
import type { FoldRootSectionHint } from '../engine/foldEngineRoots';
import type {
  FoldAxiomCandidates,
  FoldAxiomLine,
  FoldEngineOp,
  FoldEngineOutcome,
  FoldEngineRefused,
  FoldStateSummary,
  FoldStepFingerprinted,
} from '../engine/foldEngineWire';
import { foldRebasePort } from './foldRebasePort';
import { createFoldSessionAnswers } from './foldSessionAnswers';
import {
  createFoldInsertRun,
  FOLD_INSERT_IDLE,
  foldInsertHandOff,
  type FoldInsertCancelCause,
  type FoldInsertedStep,
  type FoldInsertFailure,
  type FoldInsertFailureCause,
  type FoldInsertOutcome,
  type FoldInsertProgress,
  type FoldInsertRun,
  type FoldInsertUnderWay,
} from './foldSessionInsert';
import {
  FOLD_SCENE_QUERY,
  FOLD_STEP_SUMMARY_QUERY,
  foldActionQuery,
  foldCrossSectionQuery,
} from './foldStateQueries';
import {
  createFoldSessionEngine,
  foldStepInputKey,
  type FoldSessionEngine,
} from './foldSessionEngine';
import {
  deriveFoldSessionNodes,
  FOLD_BLANK_SEQUENCE,
  FOLD_IDLE,
  foldLandedAhead,
  foldProgressStillValid,
  foldProgressWithoutMoved,
  foldSessionProgress,
  foldStateDetailsOf,
  sameFoldState,
  sameIds,
  sameProgress,
  selectFoldCursorAtTip,
  selectFoldCursorNode,
  selectFoldNode,
  settlesLandedAhead,
  withLandedAhead,
  type FoldLandedAhead,
  type FoldPendingAnalysis,
  type FoldPendingStep,
  type FoldSessionSnapshot,
  type FoldStateDetails,
  type FoldStepRequest,
} from './foldSessionState';

// ---------------------------------------------------------------------------
// What the session is given

/** The engine's calls, as the worker exposes them: what a query is written against. */
export type FoldSessionWorker = FoldSequenceWorkerApi;

/** The shown sequence as the store holds it. */
export interface FoldSessionDocument {
  /** The slice's `foldLoadId`: a replacement of the sequences raises it. */
  loadId: number;
  /** The sequence shown; null for none, when the blank square is shown. */
  held: HeldFoldSequence | null;
  reader: FoldReaderState | null;
}

export interface FoldSessionDocumentSource {
  read(): FoldSessionDocument;
  /** Called after any change to what `read` returns. */
  subscribe(listener: () => void): () => void;
  /**
   * Commit a step under `draft.parent` of the shown sequence — creating it
   * for the first — and put the cursor on it: the slice's `commitFoldStep`.
   * Its id, or null when the parent is gone or locked, the sequence is a
   * newer build's, or `loadId` is no longer the current one. Steps of one
   * `batch` are one undo step (`FoldLandedStep.batch`).
   */
  commit(draft: FoldStepDraft, loadId: number, batch?: number): string | null;
  /**
   * Insert X, `id`, between `draft.after` and `draft.before` of the shown
   * sequence, every later step re-pinned as `repins` says, as one undo step,
   * and put the cursor on X: the slice's `insertFoldStep`. X's id, or null
   * when the cursor is no longer on `draft.after`, `draft.before` is no
   * longer its active child, the sequence is a newer build's, or `loadId` is
   * no longer the current one.
   */
  insert(
    draft: FoldInsertDraft,
    repins: ReadonlyMap<string, FoldStepRepin>,
    loadId: number,
    id: string
  ): string | null;
  /**
   * Replace (D8), where an insert failed: X, `id`, after `draft.after` of
   * the shown sequence in place of `draft.before`, which is deleted with
   * every step under it, as one undo step, the cursor put on X: the slice's
   * `replaceFoldSteps`. X's id, or null on the same guards as {@link insert}.
   */
  replace(draft: FoldInsertDraft, loadId: number, id: string): string | null;
  /**
   * An insert started (true) or ended (false): true from the moment
   * `insertStep` holds the commit, before it waits for the replay, until it
   * returns. The slice locks the reader's moves meanwhile (`foldInsertBusy`).
   */
  insertBusy(busy: boolean): void;
}

/** A latest-request-wins stream to the engine (`createFoldPreviewChannel`). */
export interface FoldSessionChannel {
  request<T>(
    ask: (engine: FoldSessionWorker) => Promise<T>,
    discard?: (value: T) => void
  ): Promise<FoldPreviewResult<T>>;
  cancel(): void;
}

/** The engine's lifetime, as `foldSequenceRuntime` runs the worker. */
export interface FoldSessionRuntime {
  /** Take a reference to the engine, starting it if needed. */
  retain(): void;
  release(): void;
  /** Which engine handles belong to; it moves the moment one goes away. */
  generation(): number;
  /** Called when the engine goes away, before any call it took with it rejects; a crash says what crashed it. */
  onLost(listener: FoldSequenceClientLossListener): () => void;
  /** One call, rejected as `fold_sequence_client_lost` if the engine goes away under it. */
  ask<T>(call: (engine: FoldSessionWorker) => Promise<T>): Promise<T>;
  createChannel(): FoldSessionChannel;
  /** The engine as replay's port reads it. */
  readonly source: FoldEngineSource;
}

/**
 * What became of the restart after a crash: the replay that followed
 * finished (`recovered`), the engine crashed again first (`crashed_again`),
 * the session stopped restarting (`gave_up`), the replay failed some other
 * way (`failed`), or no surface held the session any more (`left`).
 */
export type FoldEngineRestartOutcome =
  'recovered' | 'crashed_again' | 'gave_up' | 'failed' | 'left';

/** One crash of the engine, once the session knows what came of it. */
export interface FoldEngineRestart {
  readonly cause: FoldEngineCrashCause;
  /** How many times in a row the engine has crashed, this one included ({@link MAX_RESTARTS}). */
  readonly attempt: number;
  readonly outcome: FoldEngineRestartOutcome;
}

export interface FoldSessionOptions {
  document: FoldSessionDocumentSource;
  runtime: FoldSessionRuntime;
  /** An error the user should hear of: the app's error toast. */
  reportError?: (error: WasmErrorEnvelope) => void;
  /** Each crash of the engine, with what came of the restart: the app's analytics. */
  onEngineCrash?: (restart: FoldEngineRestart) => void;
  /** The replay cache's room beyond the states on screen (`createFoldReplayer`). */
  capacity?: number;
  /**
   * How long, in milliseconds, the engine and every state it landed are kept
   * once the last surface lets go, so a surface that holds the session again
   * within it shows the replayed sequence at once ({@link FoldSession.retain}).
   * 0, the default, stops the engine at once.
   */
  linger?: number;
}

// ---------------------------------------------------------------------------
// What it answers

/**
 * Why nothing can be folded from the step on screen right now: no surface
 * holds the session, the sequence is a newer build's, the step has no state
 * (pending, broken or locked), or a commit is already under way.
 */
export type FoldUnavailableReason = 'not-live' | 'read-only' | 'no-state' | 'busy';

export interface FoldUnavailable {
  readonly status: 'unavailable';
  readonly reason: FoldUnavailableReason;
}

/** A newer request, a cancel, or a move of the cursor replaced this one. */
export interface FoldSuperseded {
  readonly status: 'superseded';
}

export type FoldPreviewOutcome =
  | Extract<FoldPendingStep, { status: 'landed' | 'refused' | 'failed' }>
  | FoldSuperseded
  | FoldUnavailable;

export type FoldAnalyseOutcome =
  | Extract<FoldPendingAnalysis, { status: 'analysed' | 'refused' | 'failed' }>
  | FoldSuperseded
  | FoldUnavailable;

export type FoldCommitOutcome =
  | {
      readonly status: 'committed';
      readonly stepId: string;
      readonly fingerprint: FoldStateFingerprint;
    }
  /** The engine refused the step; the refusal is also the pending step, for the notice. */
  | { readonly status: 'refused'; readonly refused: FoldEngineRefused }
  | { readonly status: 'failed'; readonly error: WasmErrorEnvelope }
  /** The document or the engine moved on while the step was folding: nothing was committed. */
  | { readonly status: 'stale' }
  | FoldNotAtTip
  | FoldUnavailable;

/**
 * The step on screen is not the active path's tip: a step committed after it
 * would start a branch, which nothing makes any more
 * (`implementation-plans/fold-insert-step.md`, D7). Nothing was committed; a
 * step goes in there through `insertStep` or `insertLanded` (D8).
 */
export interface FoldNotAtTip {
  readonly status: 'not-at-tip';
}

/**
 * A step the engine landed outside the session's own folds — an Import CP or
 * Edit's folded figure (plan D16), or a compound fold its family's own call
 * landed (a crimp's or a tuck's order, a vertex fold's pick) — to commit as
 * it landed.
 */
export interface FoldLandedStep {
  /** The state it landed: a handle of the engine on now. */
  readonly state: FoldEngineStateHandle;
  /**
   * The state it was landed after: the step on screen when it was asked for.
   * Null for one that adopts a sheet, which lands from that sheet.
   */
  readonly parent: FoldEngineStateHandle | null;
  readonly op: FoldOp;
  /** What the step stores, when it landed one of several ways: the order picked, the openings chosen. */
  readonly choices?: FoldChoices;
  readonly fingerprint: FoldStateFingerprint;
  readonly summary: FoldStateSummary;
  /** What a compound fold did, of any family, kept as a replayed step's is. */
  readonly compound?: FoldCompoundReport;
  /** How an import after a 3D state re-based the frame (D5), kept as a replayed step's is. */
  readonly rebase?: FoldRigidMotion;
  /** The sheet an empty sequence takes with it (`FoldStepDraft.adopt`). */
  readonly adopt?: FoldPaperShape;
  /**
   * Steps landed one after another as one action share it (Import CP's
   * several files): they are one undo step, the first's.
   */
  readonly batch?: number;
}

/** A query on a state: its answer, or word that the state is not held (a re-replay brings a new handle). */
export type FoldStateQuery<T> =
  { readonly status: 'answered'; readonly value: T } | FoldUnavailable;

/** A query, given the engine and the state's number in it. */
export type FoldStateCall<T> = (engine: FoldSessionWorker, state: number) => Promise<T>;

export interface FoldSession {
  /** The snapshot, for `useStore` and plain subscribers. */
  readonly store: StoreApi<FoldSessionSnapshot>;
  /**
   * Hold the engine while a surface is open: the first hold starts it and
   * replays. Returns the release; the last one stops the engine and lets
   * every state go — after the session's `linger`, when it has one. A hold
   * taken within it finds every state where it was and asks the engine
   * nothing, unless the document changed meanwhile, when the replay asks only
   * for what changed. Nothing runs while it lingers, and it stops at once
   * when the sequences are replaced (a load) or the engine goes away.
   */
  retain(): () => void;
  /**
   * What a fold along a line would move, from the step on screen (D14 tier 2).
   * `choices` carries an axiom's root, which its line does not resolve without.
   */
  analyse(op: FoldEngineOp, choices?: FoldChoices): Promise<FoldAnalyseOutcome>;
  /** Fold a step from the step on screen without committing it (D14 tier 3). */
  preview(op: FoldEngineOp, choices?: FoldChoices): Promise<FoldPreviewOutcome>;
  /**
   * The layer orders a fold leaves from the step on screen (`orderSelection`).
   * The step they resolve is folded in the same turn of the engine and kept
   * for the {@link FoldSession.preview} that asks for it next, which then asks
   * the engine nothing; its analysis and picture are kept as the tool would
   * ask them (`foldEnginePreview.ts`).
   */
  resolveOrders(
    op: FoldEngineOp,
    choices: FoldChoices | undefined,
    query: FoldOrderQuery,
    search?: FoldSearchTicket
  ): Promise<FoldStateQuery<FoldEngineOutcome<FoldOrderSelection>>>;
  /**
   * An axiom line's roots on the step on screen (`axiomCandidates`), with the
   * layers at the root `hint` names asked in the same turn and kept for the
   * tool's `foldCrossSectionQuery` (`foldEngineRoots.ts`). With `on`, on a
   * 3D state, the roots of the plane of the face at `on`.
   */
  axiomRoots(
    line: FoldAxiomLine,
    hint: FoldRootSectionHint | null,
    on?: SheetPoint
  ): Promise<FoldStateQuery<FoldEngineOutcome<FoldAxiomCandidates>>>;
  /**
   * Fold a step from the step on screen and append it to the shown sequence,
   * the cursor moved onto it. `not-at-tip`, folding nothing, where the step
   * on screen is not the active path's tip: no commit starts a branch (D7).
   * `not-at-tip` too, its state let go, where a step came after it while it
   * folded — a redo.
   */
  commitStep(op: FoldOp, choices?: FoldChoices): Promise<FoldCommitOutcome>;
  /**
   * Fold a step from the step on screen and put it in before the next step
   * on the path, folding every step after it again (Insert, D1, D8): the
   * snapshot's `insert` says how far it has come. It waits for the replay of
   * the shown sequence to settle first, and takes the preview's state when
   * the preview landed this step; `insert` stays idle until then, though the
   * insert is busy for commits and can be cancelled from the start, so only
   * the promise shows that window. When the refold changes anything the
   * folder sees it waits in `review` for {@link FoldSession.confirmInsert}
   * (D3). Where a step on the path no longer folds, or the refold cannot keep
   * X there, the insert has `failed` (D8): it waits for
   * {@link FoldSession.replaceInsert} — or, where the refold ran,
   * `confirmInsert`, which inserts anyway. A cancel, a change to the document, the reader or the load, or the
   * engine going or losing the states it folds from stops it before anything
   * is written, the preview left as it was. Busy while a commit or another
   * insert runs (D5).
   */
  insertStep(op: FoldOp, choices?: FoldChoices): Promise<FoldInsertOutcome>;
  /**
   * {@link FoldSession.insertStep} of a step the engine already landed after
   * the step on screen (an Import CP, an order chosen in the Layer order
   * dialog), as it landed: nothing is folded twice. The state is the
   * insert's from here: written, handed to the replay, or let go however the
   * insert ends; `stale`, and let go, when the step on screen is no longer
   * the one it was landed after.
   */
  insertLanded(landed: FoldLandedStep): Promise<FoldInsertOutcome>;
  /**
   * Write the insert waiting in review, or failed where its refold ran
   * ("Insert anyway"). False when none waits.
   */
  confirmInsert(): boolean;
  /**
   * Write Replace for the insert that failed (D8): X after the step on
   * screen, the steps after it deleted. False when none waits.
   */
  replaceInsert(): boolean;
  /** Stop the insert under way, refolding, in review or failed. False when there is none. */
  cancelInsert(): boolean;
  /**
   * Append a step the engine already landed after the step on screen, as it
   * landed: nothing is folded twice. The state is handed to the replay that
   * follows, or let go. `stale` when the step on screen is no longer the one
   * it was landed after — or, for one that adopts a sheet, when the sequence
   * has a step by now — and the state is let go; `not-at-tip`, the state let
   * go too, where the step on screen is not the active path's tip (D7).
   */
  commitLanded(landed: FoldLandedStep): Promise<FoldCommitOutcome>;
  /** Let go of the pending step and the analysis. */
  cancel(): void;
  /**
   * Stop a search asked with this ticket (`engine/foldSearch.ts`) — a pleat's
   * orders, a repeat's preparation — at its next slice, letting go of every
   * state it landed. Its call rejects with `fold_search_cancelled`. Nothing
   * to stop is no error.
   */
  cancelSearch(ticket: FoldSearchTicket): void;
  /** Ask the engine about a landed state. */
  withState<T>(state: FoldEngineStateHandle, call: FoldStateCall<T>): Promise<FoldStateQuery<T>>;
  /**
   * A pure query on a landed state — one whose answer the state alone
   * decides: a scene, landmarks, a step's summary or picture. Asked of the
   * engine once however many surfaces ask it, and the answer kept for the
   * next ({@link FoldSession.peek}). `call` must be module-level or memoised.
   */
  query<T>(state: FoldEngineStateHandle, call: FoldStateCall<T>): Promise<FoldStateQuery<T>>;
  /** The answer {@link FoldSession.query} already has for `call` on `state`, if any. */
  peek<T>(state: FoldEngineStateHandle, call: FoldStateCall<T>): { value: T } | null;
  /** Ask the engine about a step's state — the sheet's for null. */
  withNode<T>(id: string | null, call: FoldStateCall<T>): Promise<FoldStateQuery<T>>;
  /** Ask the engine about the state on screen. */
  withCursor<T>(call: FoldStateCall<T>): Promise<FoldStateQuery<T>>;
  /** Try again after the replay stopped short (the snapshot's `error`). */
  retry(): void;
  /** Stop listening to the document and the engine, releasing any hold. */
  dispose(): void;
}

/**
 * How many times in a row the engine may be lost — a crash, or a state it no
 * longer holds — before the session stops replaying: a step that crashes the
 * worker every time it is folded, or a query a surface asks again as soon as
 * the replay lands, would otherwise restart it forever. Only the user ends a
 * run of losses: a change to the document resets the count, as do a retry
 * and the first hold. A replay that finishes does not.
 */
export const MAX_RESTARTS = 2;

/** Why the session stopped restarting a crashing engine: the snapshot's error, and the toast. */
export const FOLD_ENGINE_KEPT_STOPPING: WasmErrorEnvelope = Object.freeze({
  code: 'fold_engine_kept_stopping',
  message: 'The fold engine kept stopping.',
});

/** The engine went away under a call, or a handle outlived it: a replay recovers. */
function isEngineLoss(error: unknown): boolean {
  const code = errorCode(error);
  return code === 'fold_sequence_client_lost' || code === 'fold_state_lost';
}

function errorCode(error: unknown): string | null {
  return error && typeof error === 'object' && 'code' in error && typeof error.code === 'string'
    ? error.code
    : null;
}

/**
 * A plain envelope for the store and the toast. Not `engineError`: that lives
 * in the TreeMaker runtime, which a module with no store must not import.
 */
function envelopeOf(error: unknown): WasmErrorEnvelope {
  const code = errorCode(error);
  if (code !== null && error && typeof error === 'object' && 'message' in error) {
    return { code, message: String(error.message) };
  }
  return {
    code: code ?? 'fold_session',
    message: error instanceof Error ? error.message : String(error),
  };
}

const SUPERSEDED: FoldSuperseded = Object.freeze({ status: 'superseded' });
const NOT_AT_TIP: FoldNotAtTip = Object.freeze({ status: 'not-at-tip' });

const unavailable = (reason: FoldUnavailableReason): FoldUnavailable => ({
  status: 'unavailable',
  reason,
});

function requestOf(op: FoldEngineOp, choices: FoldChoices | undefined): FoldStepRequest {
  return choices ? { op, choices } : { op };
}

/** A state handle as a key: its engine and its number. */
function stateKey({ generation, id }: FoldEngineStateHandle): string {
  return `${generation}:${id}`;
}

/** An analysis the engine answered, which a later ask of the same line from the same state can reuse. */
type FoldAnalysisAnswer = Extract<FoldPendingAnalysis, { status: 'analysed' | 'refused' }>;

/** A preview the engine answered: landed, or refused. */
type FoldSettledPreview = Extract<FoldPendingStep, { status: 'landed' | 'refused' }>;

/** What a plain preview's turn reads besides the landed state: the tool asks the parent's own answers beside it. */
const LANDED_ONLY: FoldPreviewWants = { analysis: false, action: false };

/** How many analyses the session keeps. */
const ANALYSES_KEPT = 64;

/**
 * How many answers of each pure query the session keeps (`query`): the
 * states a reader steps among, with the one a tool previews. A scene is the
 * largest, a few hundred kilobytes for a busy model.
 */
const ANSWERS_KEPT = 48;

/** The step on screen, as a step folds from it. */
interface FoldingFrom {
  parent: FoldEngineStateHandle;
  /** The step's id; null for the sheet. */
  parentId: string | null;
  loadId: number;
}

/** A step folded from the state on screen, ready to stand for a step once written; or why not. */
type FoldLanding =
  | {
      readonly status: 'landed';
      /** The engine its state belongs to. */
      readonly engine: FoldSessionEngine;
      readonly request: FoldStepRequest;
      readonly state: FoldEngineStateHandle;
      readonly details: FoldStateDetails;
      readonly fingerprint: FoldStateFingerprint;
    }
  | Extract<FoldCommitOutcome, { status: 'refused' | 'failed' | 'stale' }>;

/**
 * The step an insert puts in, as the insert lands it once the replay it
 * reads has settled: folded then from the step on screen
 * ({@link FoldSession.insertStep}), or taken as the engine already landed it
 * ({@link FoldSession.insertLanded}).
 */
interface FoldInsertSource {
  readonly op: FoldOp;
  readonly choices: FoldChoices | undefined;
  land(from: FoldingFrom): Promise<FoldLanding>;
}

export function createFoldSession({
  document: source,
  runtime,
  reportError,
  onEngineCrash,
  capacity,
  linger: lingerMs = 0,
}: FoldSessionOptions): FoldSession {
  let input = source.read();
  let holders = 0;
  /** No surface holds the session, but the engine is kept until this runs out (`linger`). */
  let lingering: ReturnType<typeof setTimeout> | null = null;
  /**
   * What the session shows may not be all the document asks for — a replay
   * was cut short, or the document changed while nothing replayed it — so
   * the next hold replays. Kept states answer every path that did not change.
   */
  let replayOwed = false;
  let engine: FoldSessionEngine | null = null;
  let replayer: FoldReplayer<FoldEngineStateHandle> | null = null;
  /** Bumped to drop an engine-version answer that outlived the start that asked for it. */
  let startTicket = 0;
  let starting = false;
  /** The newest replay started: a run reports only while it is the newest. */
  let runTicket = 0;
  let replayScheduled = false;
  let replaying = false;
  let progress: FoldReplayProgress<FoldEngineStateHandle> | null = null;
  let restarts = 0;
  /** The crash the session last restarted from, until the replay after it says what came of it. */
  let restarting: Omit<FoldEngineRestart, 'outcome'> | null = null;
  /** Replay stopped after too many restarts, until the next change or a retry. */
  let halted = false;
  let lastLoss: FoldSequenceClientLossReason | null = null;
  let error: WasmErrorEnvelope | null = null;
  let pending: FoldPendingStep = FOLD_IDLE;
  /** Bumped whenever the pending step is let go, so an answer for the one let go lands nothing. */
  let pendingTicket = 0;
  let pendingAnswer: Promise<FoldPreviewOutcome> | null = null;
  /**
   * The landed pending step's fingerprint, asked for the moment it landed, so
   * a commit of it expects it without asking: null when it could not be read.
   */
  let pendingFingerprint: {
    state: FoldEngineStateHandle;
    fingerprint: Promise<FoldStateFingerprint | null>;
  } | null = null;
  /**
   * The step an order resolution folded in its own turn (`resolveOrders`),
   * kept until the tool previews it — or the cursor moves, the tool lets go,
   * or a newer resolution replaces it, when its state is released.
   */
  let offer: { key: string; settled: FoldSettledPreview } | null = null;
  let analysis: FoldPendingAnalysis = FOLD_IDLE;
  let analysisTicket = 0;
  /**
   * What the engine said of each line, by the state it was asked of and the
   * op (D14 tier 2: once per line, side and direction). A pointer that snaps
   * keeps landing on the same few lines, and a state's analyses never change,
   * so the newest are kept until the states go.
   */
  const analyses = new Map<string, FoldAnalysisAnswer>();
  /** The pure queries' answers (`query`), shared by every surface that asks. */
  const answers = createFoldSessionAnswers<FoldStateCall<unknown>>(ANSWERS_KEPT);
  let committing = false;
  /** A landed preview a commit took: still on screen until the commit lands it, and never released by a drop. */
  let taken: FoldEngineStateHandle | null = null;
  /** The step a commit just appended, shown at the state it landed until the replay settles it. */
  let ahead: FoldLandedAhead | null = null;
  /** The newest replay when it was committed: any run started after it has settled the step, or seen it go. */
  let aheadTicket = Number.POSITIVE_INFINITY;
  /** A commit is changing the document: publish once it is done, not on each of its changes. */
  let quiet = false;
  /** The insert under way, from its ask to its end (D5: one at a time, beside no commit). */
  let inserting: FoldInsertRun | null = null;
  /** What the snapshot says of it. */
  let insertProgress: FoldInsertProgress = FOLD_INSERT_IDLE;
  const previewChannel = runtime.createChannel();
  const analysisChannel = runtime.createChannel();

  const snapshotOf = (previous: FoldSessionSnapshot | null): FoldSessionSnapshot => {
    const { held, loadId } = input;
    const sequence = held?.document ?? null;
    const document = sequence ?? FOLD_BLANK_SEQUENCE;
    const reader = sequence && input.reader?.sequenceId === sequence.id ? input.reader : null;
    const path =
      sequence && reader ? foldReaderActivePath(sequence, reader).map((node) => node.id) : [];
    const activePath = previous ? sameIds(previous.activePath, path) : path;
    const { sheet, nodes } = deriveFoldSessionNodes(
      document,
      withLandedAhead(progress?.loadId === loadId ? progress : null, ahead, document),
      (state) => engine?.details(state),
      previous
    );
    const counts = foldSessionProgress(sheet, nodes, activePath, replaying);
    return {
      live: holders > 0,
      loadId,
      sequence,
      paper: document.paper,
      readOnly: held?.readOnlyRaw != null,
      cursor: reader?.cursor ?? null,
      activePath,
      sheet,
      nodes,
      progress: previous ? sameProgress(previous.progress, counts) : counts,
      pending,
      analysis,
      insert: insertProgress,
      error,
    };
  };

  const store = createStore<FoldSessionSnapshot>(() => snapshotOf(null));

  /**
   * Let go of the pending step: its answer, if still coming, lands nothing; a
   * landed state is released, unless a commit has taken it.
   */
  const dropPending = () => {
    pendingTicket += 1;
    previewChannel.cancel();
    if (pending.status === 'landed' && !sameFoldState(pending.state, taken))
      engine?.release(pending.state);
    pending = FOLD_IDLE;
    pendingAnswer = null;
    pendingFingerprint = null;
  };

  /** Let go of the step an order resolution folded, unpreviewed: its state is released. */
  const dropOffer = () => {
    if (offer?.settled.status === 'landed') engine?.release(offer.settled.state);
    offer = null;
  };

  const dropAnalysis = () => {
    analysisTicket += 1;
    analysisChannel.cancel();
    analysis = FOLD_IDLE;
  };

  /** Stop the insert under way, if one is, waking whatever it waits on: it ends `cancelled`. */
  const cancelInserting = (by: FoldInsertCancelCause): boolean => inserting?.cancel(by) ?? false;

  /** Folded from a state that is no longer on screen. */
  const outgrown = (
    slot: FoldPendingStep | FoldPendingAnalysis,
    here: FoldEngineStateHandle | null
  ) => slot.status !== 'idle' && !sameFoldState(slot.parent, here);

  /**
   * Publish what the session knows. The pending step and the analysis belong
   * to the state they were folded from: when the cursor moves, the document
   * is replaced or the state is lost, they go.
   */
  const render = () => {
    if (quiet) return;
    const previous = store.getState();
    let next = snapshotOf(previous);
    const here = selectFoldCursorNode(next).state;
    if (offer && outgrown(offer.settled, here)) dropOffer();
    if (outgrown(pending, here) || outgrown(analysis, here)) {
      if (outgrown(pending, here)) dropPending();
      if (outgrown(analysis, here)) dropAnalysis();
      next = { ...next, pending, analysis };
    }
    const changed = (Object.keys(next) as (keyof FoldSessionSnapshot)[]).some(
      (key) => next[key] !== previous[key]
    );
    if (changed) store.setState(next, true);
  };

  /** Say what came of the restart under way, if one is. */
  const settleRestart = (outcome: FoldEngineRestartOutcome) => {
    if (!restarting) return;
    const restart = { ...restarting, outcome };
    restarting = null;
    onEngineCrash?.(restart);
  };

  const fail = (failure: unknown) => {
    settleRestart('failed');
    error = envelopeOf(failure);
    render();
    reportError?.(error);
  };

  /** Forget every state, and everything folded from one: the engine lost them, or is being let go. */
  const forgetStates = () => {
    dropPending();
    dropOffer();
    dropAnalysis();
    analyses.clear();
    answers.clear();
    ahead = null;
    runTicket += 1;
    replaying = false;
    progress = null;
    startTicket += 1;
    starting = false;
  };

  const halt = (why: WasmErrorEnvelope) => {
    halted = true;
    error = why;
  };

  // -------------------------------------------------------------------------
  // Replay

  const replay = () => {
    const current = replayer;
    if (!current || holders === 0 || halted) return;
    replayOwed = false;
    const ticket = ++runTicket;
    const sequence = input.held?.document ?? FOLD_BLANK_SEQUENCE;
    const activeChild =
      input.reader?.sequenceId === sequence.id ? input.reader.activeChild : undefined;
    replaying = true;
    error = null;
    render();
    current
      .run({ loadId: input.loadId, sequence, activeChild }, (reported) => {
        if (ticket !== runTicket) return;
        progress = reported;
        render();
      })
      .then(
        (finished) => {
          if (ticket !== runTicket) return;
          replaying = false;
          if (finished) {
            progress = finished;
            // A run started after the commit settled the step, or the step is gone.
            if (ticket > aheadTicket || (ahead && settlesLandedAhead(finished, ahead)))
              ahead = null;
            settleRestart('recovered');
            engine?.releaseUnadopted(ticket);
          }
          render();
        },
        (failure: unknown) => {
          if (ticket !== runTicket) return;
          replaying = false;
          // The loss listener has already forgotten the states and replays.
          if (isEngineLoss(failure)) render();
          else if (errorCode(failure) === 'unknown_state') reland(failure);
          else fail(failure);
        }
      );
  };

  /**
   * Replay once the current turn's changes are all in — a commit sets the
   * sequences and the reader one after the other — in a task of its own, so
   * what the change publishes (a committed step, at the state its preview
   * landed) is painted before the replay's own publishes are rendered.
   */
  const scheduleReplay = () => {
    if (replayScheduled || !replayer || holders === 0 || halted) return;
    replayScheduled = true;
    void nextFoldTask().then(() => {
      replayScheduled = false;
      replay();
    });
  };

  /** Start the engine and replay: the engine's version first, once, since the cache is keyed by it. */
  const start = () => {
    if (holders === 0 || halted) return;
    if (replayer) {
      scheduleReplay();
      return;
    }
    if (starting) return;
    starting = true;
    const ticket = ++startTicket;
    runtime
      .ask((worker) => worker.engineVersion())
      .then(
        (version) => {
          if (ticket !== startTicket) return;
          starting = false;
          engine = createFoldSessionEngine(runtime.source, version);
          replayer = createFoldReplayer(engine.port, { capacity });
          scheduleReplay();
        },
        (failure: unknown) => {
          if (ticket !== startTicket) return;
          starting = false;
          // The loss listener starts again.
          if (!isEngineLoss(failure)) fail(failure);
        }
      );
  };

  /**
   * The engine no longer holds a state the session handed out — it was
   * released under a reader, which is a bug, but one a replay recovers from:
   * forget every state and land them again, as after a crash.
   */
  const reland = (failure: unknown) => {
    if (!replayer || holders === 0) return;
    // The states an insert folds from and compares against go too: it stops, as when the engine goes.
    cancelInserting('engine');
    forgetStates();
    replayer.clear();
    restarts += 1;
    if (restarts > MAX_RESTARTS) halt(envelopeOf(failure));
    else start();
    render();
  };

  /** The engine crashed: restart it and replay, or after too many in a row, stop and say so. */
  const crashed = (cause: FoldEngineCrashCause) => {
    settleRestart('crashed_again');
    restarts += 1;
    const crash = { cause, attempt: restarts };
    if (restarts <= MAX_RESTARTS) {
      restarting = crash;
      start();
      return;
    }
    // The document is not touched: its steps stay as they are, replayed after
    // the next change, a retry or a reload.
    const told = halted;
    halt(FOLD_ENGINE_KEPT_STOPPING);
    onEngineCrash?.({ ...crash, outcome: 'gave_up' });
    if (!told) reportError?.(FOLD_ENGINE_KEPT_STOPPING);
  };

  const stop = () => {
    cancelInserting('engine');
    if (lingering !== null) clearTimeout(lingering);
    lingering = null;
    replayOwed = false;
    settleRestart('left');
    forgetStates();
    // Released through the port's batch, which an engine stopped meanwhile drops.
    replayer?.clear();
    engine?.releaseUnadopted(Number.POSITIVE_INFINITY);
    runtime.release();
    render();
  };

  /**
   * The last surface let go: keep the engine, every state it landed and what
   * the surfaces asked of them for `lingerMs`, then stop. Nothing is left
   * running meanwhile: the replay under way stops after the step it is
   * folding (what it landed stays cached), and the step a tool was folding
   * goes with the tool.
   */
  const startLingering = () => {
    // An insert goes with the tool that asked for it.
    cancelInserting('engine');
    settleRestart('left');
    const shown = progress?.done === true && progress.loadId === input.loadId;
    if (replaying || replayScheduled || starting || !shown) replayOwed = true;
    dropPending();
    dropOffer();
    dropAnalysis();
    runTicket += 1;
    replaying = false;
    replayer?.cancel();
    lingering = setTimeout(stop, lingerMs);
    render();
  };

  /** A surface holds the session again within its linger: everything it kept is there. */
  const stopLingering = () => {
    if (lingering !== null) clearTimeout(lingering);
    lingering = null;
  };

  /** The session holds the engine — a surface does, or it is lingering after the last one — so its states can be asked. */
  const holdsEngine = () => holders > 0 || lingering !== null;

  const unsubscribeDocument = source.subscribe(() => {
    const before = input;
    input = source.read();
    // An insert folds from what was on screen when it began: anything but its own write stops it.
    if (
      !quiet &&
      (input.loadId !== before.loadId ||
        input.held !== before.held ||
        input.reader !== before.reader)
    ) {
      cancelInserting('change');
    }
    if (lingering !== null && input.loadId !== before.loadId) {
      // A load: nothing kept is the new sequences', so nothing is worth keeping.
      stop();
      return;
    }
    if (
      lingering !== null &&
      input.held !== before.held &&
      !sameFoldReplayInput(
        before.held?.document ?? FOLD_BLANK_SEQUENCE,
        input.held?.document ?? FOLD_BLANK_SEQUENCE
      )
    ) {
      // Replayed when a surface comes back; until then a step the change rewrote shows no stale state.
      replayOwed = true;
      if (progress)
        progress = foldProgressStillValid(progress, input.held?.document ?? FOLD_BLANK_SEQUENCE);
    }
    const changed = input.loadId !== before.loadId || input.held !== before.held;
    const replayChanged =
      input.loadId !== before.loadId ||
      !sameFoldReplayInput(
        before.held?.document ?? FOLD_BLANK_SEQUENCE,
        input.held?.document ?? FOLD_BLANK_SEQUENCE
      );
    const needsRetry = changed && (halted || error !== null);
    if (replayChanged && !quiet) {
      // Steps landed ahead were landed for the document as a commit or an insert left it. Any
      // other change to what folds leaves them to the replay it causes.
      ahead = null;
      // An insert's undo or redo moves steps under their ids: what the replay said of them
      // was said of their other path, so they are pending until that replay lands them.
      if (progress && before.held && input.held)
        progress = foldProgressWithoutMoved(progress, before.held.document, input.held.document);
    }
    // Another branch while a run is under way: put its path first.
    const rerouted = input.reader?.activeChild !== before.reader?.activeChild;
    // A change is worth another try after a halt or a start that failed —
    // one, since the restart count stays. Otherwise it ends a run of losses:
    // the document is no longer the one the engine crashed on.
    if (changed && halted) halted = false;
    else if (changed) restarts = 0;
    render();
    if (replayChanged || needsRetry) start();
    else if (rerouted && replaying) scheduleReplay();
  });

  const unsubscribeLoss = runtime.onLost((reason, cause) => {
    lastLoss = reason;
    cancelInserting('engine');
    // Every state went with the engine. Nothing is released: there is no one to tell.
    forgetStates();
    replayer?.clear();
    engine?.clear();
    if (holders > 0 && reason === 'crashed') crashed(cause ?? 'worker_error');
    else if (holders > 0 && reason === 'stopped') start();
    else if (lingering !== null) {
      // Nothing is left to keep, and no surface to restart it for: the next hold starts afresh.
      stop();
      return;
    }
    render();
  });

  // -------------------------------------------------------------------------
  // Folding from the step on screen

  /** The state on screen, if a step can be folded from it now. */
  const foldingFrom = (): FoldingFrom | FoldUnavailable => {
    const snapshot = store.getState();
    if (!snapshot.live) return unavailable('not-live');
    if (snapshot.readOnly) return unavailable('read-only');
    const state = selectFoldCursorNode(snapshot).state;
    if (!state || state.generation !== runtime.generation()) return unavailable('no-state');
    return { parent: state, parentId: snapshot.cursor, loadId: snapshot.loadId };
  };

  /** The step on screen is pending, and a replay under way or about to start will land it. */
  const landing = () =>
    (replaying || replayScheduled || starting) &&
    selectFoldCursorNode(store.getState()).status === 'pending';

  /**
   * The state on screen, waiting for it while a replay lands it: a commit
   * puts the cursor on a step the replay that follows has yet to land, and a
   * second commit, or the tool's next preview, folds from that step. Every
   * replay ends by publishing (`replaying` goes false, or the session stops),
   * so the wait always ends.
   */
  const foldableFrom = ():
    FoldingFrom | FoldUnavailable | Promise<FoldingFrom | FoldUnavailable> => {
    const ready = (from: FoldingFrom | FoldUnavailable) =>
      !('status' in from) || from.reason !== 'no-state' || !landing();
    const now = foldingFrom();
    if (ready(now)) return now;
    return new Promise((resolve) => {
      const unsubscribe = store.subscribe(() => {
        const next = foldingFrom();
        if (!ready(next)) return;
        unsubscribe();
        resolve(next);
      });
    });
  };

  /**
   * Whether a step committed after `from` adds no branch: its step is the
   * active path's tip, as the session shows it now. No commit starts one
   * (`implementation-plans/fold-insert-step.md`, D7).
   */
  const atTipFrom = ({ parentId }: Pick<FoldingFrom, 'parentId'>): boolean =>
    selectFoldCursorAtTip({ activePath: store.getState().activePath, cursor: parentId });

  /** `call`, unless `state` belongs to an engine that has since gone. */
  const guarded = <T>(state: FoldEngineStateHandle, call: () => Promise<T>): Promise<T> =>
    state.generation === runtime.generation() ? call() : Promise.reject(foldStateLostError(state));

  /** An unfold back to an earlier step: the states it returns through are the replay's (`resolveFoldReturn`). */
  const returnStep = (
    worker: FoldSessionWorker,
    parent: FoldEngineStateHandle,
    parentId: string | null,
    op: Extract<FoldEngineOp, { kind: 'unfold-to' }>
  ): Promise<FoldEngineOutcome<FoldStepFingerprinted>> => {
    const snapshot = store.getState();
    const dependency = snapshot.sequence
      ? resolveFoldReturn(snapshot.sequence, parentId, op, snapshot.sheet, snapshot.nodes)
      : { code: 'return_state_unavailable' as const };
    if ('code' in dependency)
      return Promise.resolve({
        status: 'refused' as const,
        refusal: { code: dependency.code },
        fixes: [],
        faces: [],
        vertices: [],
      });
    for (const state of [dependency.target, ...dependency.history]) {
      if (state.generation !== parent.generation) return Promise.reject(foldStateLostError(state));
    }
    return worker.returnTo(
      parent.id,
      dependency.target.id,
      dependency.history.map((s) => s.id)
    );
  };

  /** A step folded for a commit, with the fingerprint the commit expects: one call. */
  const foldStep = (
    worker: FoldSessionWorker,
    parent: FoldEngineStateHandle,
    parentId: string | null,
    op: FoldEngineOp,
    choices?: FoldChoices
  ): Promise<FoldEngineOutcome<FoldStepFingerprinted>> =>
    op.kind === 'unfold-to'
      ? returnStep(worker, parent, parentId, op)
      : worker.step(parent.id, op, choices);

  /**
   * A step folded for a preview, in one turn of the engine: what the preview
   * shows of it is read with it (`previewStep`). An unfold answers with its
   * fingerprint as well, and nothing more.
   */
  const previewTurn = async (
    worker: FoldSessionWorker,
    parent: FoldEngineStateHandle,
    parentId: string | null,
    op: FoldEngineOp,
    choices?: FoldChoices
  ): Promise<{ previewed: FoldPreviewed; fingerprint?: FoldStateFingerprint }> => {
    if (op.kind !== 'unfold-to')
      return { previewed: await worker.previewStep(parent.id, op, choices, LANDED_ONLY) };
    const landed = await returnStep(worker, parent, parentId, op);
    return {
      previewed: { op, ...(choices ? { choices } : {}), landed },
      ...(landed.status === 'ok' ? { fingerprint: landed.fingerprint } : {}),
    };
  };

  const analysisKeyOf = (
    parent: FoldEngineStateHandle,
    op: FoldEngineOp,
    choices: FoldChoices | undefined
  ) => `${parent.generation}:${parent.id}:${foldStepInputKey({ op, choices })}`;

  /**
   * What a preview's turn read of the parent — the fold's analysis and its
   * picture — kept where the tool asks for them (`analyse`, `foldActionQuery`).
   */
  const keepParentAnswers = (
    parent: FoldEngineStateHandle,
    request: FoldStepRequest,
    previewed: FoldPreviewed
  ) => {
    const { op, choices } = request;
    if (previewed.analysis && 'value' in previewed.analysis) {
      const key = analysisKeyOf(parent, op, choices);
      const value = previewed.analysis.value;
      if (!analyses.has(key)) {
        remember(
          key,
          value.status === 'ok'
            ? { status: 'analysed', ...request, parent, analysis: value.analysis }
            : { status: 'refused', ...request, parent, refused: value }
        );
      }
    }
    if (previewed.action && 'value' in previewed.action) {
      answers.put(
        parent,
        foldActionQuery(op, choices) as FoldStateCall<unknown>,
        previewed.action.value
      );
    }
  };

  /**
   * A preview the engine answered, as the pending step shows it, with what
   * its turn read kept for the surfaces that ask: the landed state's scene
   * and step summary (`FOLD_SCENE_QUERY`, `FOLD_STEP_SUMMARY_QUERY`), and the
   * parent's answers.
   */
  const settlePreviewed = (
    parent: FoldEngineStateHandle,
    request: FoldStepRequest,
    previewed: FoldPreviewed
  ): FoldSettledPreview => {
    keepParentAnswers(parent, request, previewed);
    const { landed } = previewed;
    if (landed.status !== 'ok') return { status: 'refused', request, parent, refused: landed };
    const state = { generation: parent.generation, id: landed.state };
    if (previewed.scene && 'value' in previewed.scene) {
      answers.put(state, FOLD_SCENE_QUERY as FoldStateCall<unknown>, previewed.scene.value);
    }
    if (previewed.stepSummary && 'value' in previewed.stepSummary) {
      answers.put(
        state,
        FOLD_STEP_SUMMARY_QUERY as FoldStateCall<unknown>,
        previewed.stepSummary.value
      );
    }
    return { status: 'landed', request, parent, state, ...foldStateDetailsOf(landed) };
  };

  /**
   * Ask the landed pending step's fingerprint now, so a commit of it asks
   * nothing; or keep the one its turn answered with. A failure is the
   * commit's to meet, when it asks again.
   */
  const askFingerprint = (state: FoldEngineStateHandle, known?: FoldStateFingerprint) => {
    const fingerprint = known
      ? Promise.resolve(known)
      : runtime
          .ask((worker) => guarded(state, () => worker.fingerprint(state.id)))
          .catch(() => null);
    pendingFingerprint = { state, fingerprint };
  };

  /** The step an order resolution folded, when it is this one from this parent: taken, so nothing releases it. */
  const takeOffer = (parent: FoldEngineStateHandle, key: string): FoldSettledPreview | null => {
    if (!offer || offer.key !== key || !sameFoldState(offer.settled.parent, parent)) return null;
    const { settled } = offer;
    offer = null;
    return settled;
  };

  /** Keep the step an order resolution folded from `parent`, until the tool previews it. */
  const keepOffer = (parent: FoldEngineStateHandle, previewed: FoldPreviewed) => {
    // The engine that landed it is gone, and its states with it.
    if (!holdsEngine() || parent.generation !== runtime.generation()) return;
    const request = requestOf(previewed.op, previewed.choices);
    const here = selectFoldCursorNode(store.getState()).state;
    if (holders === 0 || !sameFoldState(here, parent)) {
      // The tool has gone, or the cursor moved meanwhile: nobody will preview it.
      if (previewed.landed.status === 'ok')
        engine?.release({ generation: parent.generation, id: previewed.landed.state });
      return;
    }
    dropOffer();
    offer = {
      key: foldStepInputKey(request),
      settled: settlePreviewed(parent, request, previewed),
    };
  };

  const resolveOrders = async (
    op: FoldEngineOp,
    choices: FoldChoices | undefined,
    query: FoldOrderQuery,
    search?: FoldSearchTicket
  ): Promise<FoldStateQuery<FoldEngineOutcome<FoldOrderSelection>>> => {
    const parent = selectFoldCursorNode(store.getState()).state;
    if (!parent) return unavailable('no-state');
    // The step is folded with the orders only where a preview of it could be.
    const from = foldingFrom();
    const wants =
      !('status' in from) && sameFoldState(from.parent, parent) ? foldPreviewWants(op) : null;
    const answer = await withState(parent, (worker, at) =>
      worker.resolveOrders(at, op, choices, query, search, wants)
    );
    if (answer.status !== 'answered') return answer;
    const { selection, preview: previewed } = answer.value;
    if (previewed) keepOffer(parent, previewed);
    return { status: 'answered', value: selection };
  };

  const axiomRoots = async (
    line: FoldAxiomLine,
    hint: FoldRootSectionHint | null,
    on?: SheetPoint
  ): Promise<FoldStateQuery<FoldEngineOutcome<FoldAxiomCandidates>>> => {
    const parent = selectFoldCursorNode(store.getState()).state;
    if (!parent) return unavailable('no-state');
    const answer = await withState(parent, (worker, at) =>
      on ? worker.axiomRoots(at, line, hint, on) : worker.axiomRoots(at, line, hint)
    );
    if (answer.status !== 'answered') return answer;
    // The layers at the root the tool takes, where it will ask for them.
    for (const { line: at, side, section } of answer.value.sections) {
      if ('value' in section)
        answers.put(
          parent,
          foldCrossSectionQuery(at, side) as FoldStateCall<unknown>,
          section.value
        );
    }
    return { status: 'answered', value: answer.value.candidates };
  };

  const preview = (op: FoldEngineOp, choices?: FoldChoices): Promise<FoldPreviewOutcome> => {
    const from = foldableFrom();
    if (!(from instanceof Promise)) return previewFrom(from, op, choices);
    // A newer request while this one waits supersedes it.
    dropPending();
    const ticket = pendingTicket;
    return from.then((ready) =>
      ticket === pendingTicket ? previewFrom(ready, op, choices) : SUPERSEDED
    );
  };

  const previewFrom = (
    from: FoldingFrom | FoldUnavailable,
    op: FoldEngineOp,
    choices: FoldChoices | undefined
  ): Promise<FoldPreviewOutcome> => {
    if ('status' in from) return Promise.resolve(from);
    const { parent } = from;
    const request = requestOf(op, choices);
    // Folded already, in the turn that resolved its orders: nothing to ask.
    const offered = takeOffer(parent, foldStepInputKey(request));
    dropPending();
    if (offered) {
      pending = { ...offered, request };
      if (pending.status === 'landed') askFingerprint(pending.state);
      render();
      return Promise.resolve(pending);
    }
    const ticket = pendingTicket;
    pending = { status: 'working', request, parent };
    render();
    const answer = previewChannel
      .request(
        (worker) => guarded(parent, () => previewTurn(worker, parent, from.parentId, op, choices)),
        // Superseded on its way back: nobody will see it.
        ({ previewed: { landed: late } }) => {
          if (late.status === 'ok')
            engine?.release({ generation: parent.generation, id: late.state });
        }
      )
      .then(
        (result): FoldPreviewOutcome => {
          if (result.status === 'superseded') return SUPERSEDED;
          const { previewed, fingerprint } = result.value;
          if (ticket !== pendingTicket) {
            if (previewed.landed.status === 'ok')
              engine?.release({ generation: parent.generation, id: previewed.landed.state });
            return SUPERSEDED;
          }
          const settled = settlePreviewed(parent, request, previewed);
          pending = settled;
          pendingAnswer = null;
          if (settled.status === 'landed') askFingerprint(settled.state, fingerprint);
          render();
          return settled;
        },
        (failure: unknown): FoldPreviewOutcome => {
          if (ticket !== pendingTicket || isEngineLoss(failure)) return SUPERSEDED;
          const settled: FoldPreviewOutcome = {
            status: 'failed',
            request,
            parent,
            error: envelopeOf(failure),
          };
          pending = settled;
          pendingAnswer = null;
          render();
          return settled;
        }
      );
    pendingAnswer = answer;
    return answer;
  };

  const remember = (key: string, settled: FoldAnalysisAnswer) => {
    analyses.delete(key);
    analyses.set(key, settled);
    for (const oldest of analyses.keys()) {
      if (analyses.size <= ANALYSES_KEPT) break;
      analyses.delete(oldest);
    }
  };

  const analyse = (op: FoldEngineOp, choices?: FoldChoices): Promise<FoldAnalyseOutcome> => {
    const from = foldableFrom();
    if (!(from instanceof Promise)) return analyseFrom(from, op, choices);
    dropAnalysis();
    const ticket = analysisTicket;
    return from.then((ready) =>
      ticket === analysisTicket ? analyseFrom(ready, op, choices) : SUPERSEDED
    );
  };

  const analyseFrom = (
    from: FoldingFrom | FoldUnavailable,
    op: FoldEngineOp,
    choices: FoldChoices | undefined
  ): Promise<FoldAnalyseOutcome> => {
    if ('status' in from) return Promise.resolve(from);
    dropAnalysis();
    const ticket = analysisTicket;
    const { parent } = from;
    const key = analysisKeyOf(parent, op, choices);
    const known = analyses.get(key);
    if (known) {
      analysis = known;
      render();
      return Promise.resolve(known);
    }
    const asked = choices ? { op, choices } : { op };
    analysis = { status: 'working', ...asked, parent };
    render();
    return analysisChannel
      .request((worker) => guarded(parent, () => worker.analyse(parent.id, op, choices)))
      .then(
        (result): FoldAnalyseOutcome => {
          if (result.status === 'superseded' || ticket !== analysisTicket) return SUPERSEDED;
          const value = result.value;
          const settled: FoldAnalysisAnswer =
            value.status === 'ok'
              ? { status: 'analysed', ...asked, parent, analysis: value.analysis }
              : { status: 'refused', ...asked, parent, refused: value };
          remember(key, settled);
          analysis = settled;
          render();
          return settled;
        },
        (failure: unknown): FoldAnalyseOutcome => {
          if (ticket !== analysisTicket || isEngineLoss(failure)) return SUPERSEDED;
          const settled: FoldAnalyseOutcome = {
            status: 'failed',
            ...asked,
            parent,
            error: envelopeOf(failure),
          };
          analysis = settled;
          render();
          return settled;
        }
      );
  };

  /** The pending step as it stands now; read through this after an await, when it may have changed. */
  const pendingNow = (): FoldPendingStep => pending;

  /**
   * A step folded from the state on screen, as a commit or an insert takes
   * it: the preview's state when the preview landed this step — waited for
   * while it is still folding, and taken, so no drop of the preview releases
   * it — or folded now. A refusal is shown as the preview's would be; a
   * failure lets the state go, and so does a document or engine that moved
   * on meanwhile.
   */
  const landStep = async (
    { parent, loadId, parentId }: FoldingFrom,
    op: FoldOp,
    choices: FoldChoices | undefined
  ): Promise<FoldLanding> => {
    const request = requestOf(op, choices);
    const key = foldStepInputKey(request);
    const isThis = (slot: FoldPendingStep) =>
      slot.status !== 'idle' &&
      sameFoldState(slot.parent, parent) &&
      foldStepInputKey(slot.request) === key;

    // The preview on screen, when it is this step: wait for it if it is still folding.
    if (pendingNow().status === 'working' && isThis(pendingNow())) await pendingAnswer;
    const shown = pendingNow();
    let landed: { state: FoldEngineStateHandle; details: FoldStateDetails } | null = null;
    /** The fingerprint already asked for: the preview's, or the fold's own answer's. */
    let known: Promise<FoldStateFingerprint | null> | null = null;
    if (shown.status === 'landed' && isThis(shown)) {
      // Taken, not released: the commit hands it to the replay. It stays on
      // screen meanwhile, so nothing goes back to the step it folds from.
      landed = { state: shown.state, details: foldStateDetailsOf(shown) };
      taken = shown.state;
      if (pendingFingerprint && sameFoldState(pendingFingerprint.state, shown.state))
        known = pendingFingerprint.fingerprint;
    } else if (shown.status === 'refused' && isThis(shown)) {
      return { status: 'refused', refused: shown.refused };
    }

    let fingerprint: FoldStateFingerprint;
    try {
      if (!landed) {
        const answer = await runtime.ask((worker) =>
          guarded(parent, () => foldStep(worker, parent, parentId, op, choices))
        );
        if (answer.status !== 'ok') {
          // Shown as a preview's refusal is, with its fixes.
          dropPending();
          pending = { status: 'refused', request, parent, refused: answer };
          render();
          return { status: 'refused', refused: answer };
        }
        landed = {
          state: { generation: parent.generation, id: answer.state },
          details: foldStateDetailsOf(answer),
        };
        known = Promise.resolve(answer.fingerprint);
      }
      const { state } = landed;
      fingerprint =
        (await known) ??
        (await runtime.ask((worker) => guarded(state, () => worker.fingerprint(state.id))));
    } catch (failure) {
      if (landed) letGo(landed.state);
      const envelope = envelopeOf(failure);
      // A deliberate stop or teardown is no news; a crash under a commit is.
      if (!isEngineLoss(failure) || lastLoss === 'crashed') reportError?.(envelope);
      return { status: 'failed', error: envelope };
    }

    // The engine or the document may have moved on while it folded.
    if (!engine || input.loadId !== loadId || landed.state.generation !== runtime.generation()) {
      letGo(landed.state);
      return { status: 'stale' };
    }
    return { status: 'landed', engine, request, ...landed, fingerprint };
  };

  const commit = async (
    from: FoldingFrom,
    op: FoldOp,
    choices: FoldChoices | undefined
  ): Promise<FoldCommitOutcome> => {
    const landed = await landStep(from, op, choices);
    if (landed.status !== 'landed') return landed;
    // Asked again now it has landed: a redo while it folded can put a step back after `from`, and
    // this commit would start a branch beside it (D7). From here to the write nothing waits.
    if (!atTipFrom(from)) {
      letGo(landed.state);
      return NOT_AT_TIP;
    }
    const { engine: live, request, state, details, fingerprint } = landed;
    const withdraw = live.adopt(from.parent, request, { state, details, fingerprint }, runTicket);
    const draft: FoldStepDraft = {
      parent: from.parentId,
      op,
      ...(choices ? { choices } : {}),
      expect: fingerprint,
    };
    return committed(() => source.commit(draft, from.loadId), state, fingerprint, withdraw);
  };

  /**
   * Let go of a state a commit landed or took, and of the preview still
   * showing it: the commit did not happen.
   */
  const letGo = (state: FoldEngineStateHandle) => {
    if (sameFoldState(taken, state)) taken = null;
    if (pending.status === 'landed' && sameFoldState(pending.state, state)) {
      dropPending();
      render();
    } else {
      engine?.release(state);
    }
  };

  /** The preview showing `state` goes, without releasing it: an adoption holds it, and its withdrawal releases it. */
  const dropPreviewOf = (state: FoldEngineStateHandle) => {
    if (sameFoldState(taken, state)) taken = null;
    if (pending.status === 'landed' && sameFoldState(pending.state, state)) {
      pendingTicket += 1;
      pending = FOLD_IDLE;
      pendingAnswer = null;
    }
  };

  /**
   * Give back a state an insert took or landed, the insert not written: to
   * the preview, while it still shows it, so the tool can go back to it;
   * otherwise to the engine — only a state of the live one, as a state of an
   * engine that has gone went with it.
   */
  const giveBack = (state: FoldEngineStateHandle) => {
    if (sameFoldState(taken, state)) taken = null;
    if (pending.status === 'landed' && sameFoldState(pending.state, state)) return;
    if (state.generation === runtime.generation()) engine?.release(state);
  };

  /**
   * The end of a commit: the step `commitDraft` appends through the document,
   * published with the cursor on it at the state it landed, in one go — the
   * replay the commit causes adopts that state, and says the same when it
   * gets there. With no step appended (null), the state is let go.
   */
  const committed = (
    commitDraft: () => string | null,
    state: FoldEngineStateHandle,
    fingerprint: FoldStateFingerprint,
    withdraw: () => void
  ): FoldCommitOutcome => {
    // The document's own changes publish nothing until the step is known.
    quiet = true;
    let stepId: string | null;
    try {
      stepId = commitDraft();
    } finally {
      quiet = false;
    }
    if (stepId === null) {
      // The adoption held it: the withdrawal releases it, so only the preview goes.
      dropPreviewOf(state);
      withdraw();
      render();
      return { status: 'stale' };
    }
    const document = input.held?.document;
    // Committed at this fingerprint: its `expect`, so `ok`.
    const landedAhead =
      document &&
      foldLandedAhead(document, input.loadId, [{ id: stepId, state, fingerprint, status: 'ok' }]);
    if (landedAhead) {
      ahead = landedAhead;
      aheadTicket = runTicket;
    }
    // The cursor moved: the preview goes with this publish, its state now the step's.
    render();
    taken = null;
    return { status: 'committed', stepId, fingerprint };
  };

  /**
   * A landed step: offered to the replay under the state it was landed
   * after, as a preview is, with the choices it stores and what it did. An
   * import that adopts a sheet is offered under the sheet on screen: the
   * same sheet takes it, a new one lands the step again and the offer is let
   * go when that replay finishes. The sheet it was landed after is the
   * engine's own, already let go; an import keeps no parent (nothing about
   * it is asked of one), so the state stands for the step as well as one
   * landed after the sheet on screen.
   */
  const commitLandedFrom = (
    { parent, parentId, loadId }: FoldingFrom,
    landed: FoldLandedStep
  ): FoldCommitOutcome => {
    const empty = (store.getState().sequence?.steps.length ?? 0) === 0;
    const fits = landed.adopt ? parentId === null && empty : sameFoldState(landed.parent, parent);
    if (
      !engine ||
      !fits ||
      input.loadId !== loadId ||
      landed.state.generation !== runtime.generation()
    ) {
      engine?.release(landed.state);
      return { status: 'stale' };
    }
    if (!atTipFrom({ parentId })) {
      engine.release(landed.state);
      return NOT_AT_TIP;
    }
    const { op, choices, fingerprint, summary, compound, rebase, adopt, batch } = landed;
    const details = foldStateDetailsOf({ summary, report: null, compound, rebase });
    const withdraw = engine.adopt(
      parent,
      requestOf(op, choices),
      { state: landed.state, fingerprint, details },
      runTicket
    );
    const draft: FoldStepDraft = {
      parent: parentId,
      op,
      ...(choices ? { choices } : {}),
      expect: fingerprint,
      ...(adopt ? { adopt } : {}),
    };
    // An import that brings a new sheet is shown once the replay lands it again: no
    // progress for the old sheet holds anything of the new paper's.
    return committed(
      () => source.commit(draft, loadId, batch),
      landed.state,
      fingerprint,
      withdraw
    );
  };

  // -------------------------------------------------------------------------
  // Insert

  /**
   * The replay of sequence `sequenceId` in load `loadId` once it has settled,
   * with no other due: done, or failed. Null while one is under way or about
   * to start.
   */
  const settledReplay = (
    loadId: number,
    sequenceId: string
  ):
    | { readonly status: 'done'; readonly progress: FoldReplayProgress<FoldEngineStateHandle> }
    | { readonly status: 'failed'; readonly error: WasmErrorEnvelope }
    | null => {
    if (replaying || replayScheduled || starting) return null;
    if (error) return { status: 'failed', error };
    return progress?.done && progress.loadId === loadId && progress.sequenceId === sequenceId
      ? { status: 'done', progress }
      : null;
  };

  const showInsert = (next: FoldInsertProgress) => {
    insertProgress = next;
    render();
  };

  /**
   * The end of an insert stopped before it wrote: what the refold landed is
   * released and X given back — to the preview it came from, which stays on
   * screen — and only states of the live engine are released.
   */
  const insertCancelled = (
    run: FoldInsertRun,
    owned: readonly FoldEngineStateHandle[],
    x: FoldEngineStateHandle | null
  ): FoldInsertOutcome => {
    for (const state of owned) {
      if (state.generation === runtime.generation()) engine?.release(state);
    }
    if (x) giveBack(x);
    return { status: 'cancelled', by: run.cancelled ?? 'user', during: run.during };
  };

  /**
   * Replace (D8), the answer to a failed insert: X written after the step
   * on screen in place of the steps after it, at the state it landed, which
   * the replay that follows takes as it takes a commit's — nothing is folded
   * twice. Every state the refold landed is a deleted step's, and goes.
   * Nothing written, and `stale`, when the document moved on meanwhile.
   */
  const replaced = (
    live: FoldSessionEngine,
    from: FoldingFrom,
    x: FoldInsertedStep,
    draft: FoldInsertDraft,
    owned: readonly FoldEngineStateHandle[],
    failure: FoldInsertFailure
  ): FoldInsertOutcome => {
    const withdraw = live.adopt(
      x.parent,
      requestOf(x.op, x.choices),
      { state: x.state, fingerprint: x.fingerprint, details: x.details },
      runTicket
    );
    // Idle in the publish that moves the cursor onto X.
    insertProgress = FOLD_INSERT_IDLE;
    const written = committed(
      () => source.replace(draft, from.loadId, x.id),
      x.state,
      x.fingerprint,
      withdraw
    );
    for (const state of owned) live.release(state);
    return written.status === 'committed'
      ? { status: 'replaced', stepId: written.stepId, fingerprint: written.fingerprint, failure }
      : { status: 'stale' };
  };

  /** {@link FoldInsertSource} of a step the engine already landed, checked as `commitLanded` checks it. */
  const landedSource = (landed: FoldLandedStep): FoldInsertSource => ({
    op: landed.op,
    choices: landed.choices,
    land: ({ parent, loadId }) => {
      if (
        !engine ||
        !sameFoldState(landed.parent, parent) ||
        input.loadId !== loadId ||
        landed.state.generation !== runtime.generation()
      ) {
        engine?.release(landed.state);
        return Promise.resolve({ status: 'stale' });
      }
      const { op, choices, fingerprint, summary, compound, rebase } = landed;
      return Promise.resolve({
        status: 'landed',
        engine,
        request: requestOf(op, choices),
        state: landed.state,
        details: foldStateDetailsOf({ summary, report: null, compound, rebase }),
        fingerprint,
      });
    },
  });

  /** One insert, from the step on screen; `run` is how every way of stopping it reaches it. */
  const insertFrom = async (
    run: FoldInsertRun,
    { op, choices, land }: FoldInsertSource
  ): Promise<FoldInsertOutcome> => {
    // Where X goes: between the step on screen and its active child.
    const from = await foldableFrom();
    if (run.cancelled) return insertCancelled(run, [], null);
    if ('status' in from) return from;
    if (!canInsertFoldOp(op)) return { status: 'blocked', code: 'insert_not_insertable' };
    const document = input.held?.document ?? FOLD_BLANK_SEQUENCE;
    const activeChild = input.reader?.sequenceId === document.id ? input.reader.activeChild : {};
    const target = foldInsertTarget(document, activeChild, from.parentId);
    if (target.status === 'locked') return { status: 'blocked', code: 'insert_locked_later' };
    if (target.status !== 'insert') return { status: 'blocked', code: 'insert_target_moved' };
    const { before } = target;

    // The refold reads the settled replay of exactly this document.
    let replayed = settledReplay(from.loadId, document.id);
    while (!replayed) {
      const ready = await run.until(
        () => settledReplay(from.loadId, document.id) !== null,
        (listener) => store.subscribe(listener)
      );
      if (!ready) return insertCancelled(run, [], null);
      replayed = settledReplay(from.loadId, document.id);
    }
    if (replayed.status === 'failed') return { status: 'failed', error: replayed.error };

    const landed = await land(from);
    if (run.cancelled) {
      return insertCancelled(run, [], landed.status === 'landed' ? landed.state : null);
    }
    if (landed.status !== 'landed') return landed;
    const live = landed.engine;
    const x: FoldInsertedStep = {
      id: randomFoldId('fstep'),
      parent: from.parent,
      op,
      ...(choices ? { choices } : {}),
      state: landed.state,
      fingerprint: landed.fingerprint,
      details: landed.details,
    };

    let underWay: FoldInsertUnderWay = {
      after: from.parentId,
      before,
      stepId: x.id,
      op,
      state: x.state,
      fingerprint: x.fingerprint,
      done: 0,
      total: subtreeIds(foldStepTree(document.steps), before).size,
      nodes: new Map(),
      report: null,
    };
    showInsert({ ...underWay, status: 'refolding' });
    const port = foldRebasePort(
      live,
      (call) => runtime.ask(call),
      () => runtime.generation(),
      // X's details reach the engine only once it is written: the walk reads them from here.
      (state) => (sameFoldState(state, x.state) ? x.details : undefined)
    );
    // A Repeat built again searches for seconds: a cancel stops it at its next slice.
    const stopSearches = run.onCancel(() => port.cancelSearches());
    let result: FoldRebaseResult<FoldEngineStateHandle>;
    try {
      result = await rebaseFoldSteps(port, {
        document,
        activeChild,
        after: from.parentId,
        before,
        inserted: {
          id: x.id,
          op,
          ...(choices ? { choices } : {}),
          state: x.state,
          fingerprint: x.fingerprint,
        },
        old: replayed.progress,
        current: () => run.current(),
        onProgress: ({ done, total, node }) => {
          if (!run.current()) return;
          underWay = {
            ...underWay,
            done,
            total,
            nodes: new Map(underWay.nodes).set(node.id, node),
          };
          showInsert({ ...underWay, status: 'refolding' });
        },
      });
    } catch (failure) {
      // The walk let go of every state it landed.
      if (run.cancelled) return insertCancelled(run, [], x.state);
      giveBack(x.state);
      const envelope = envelopeOf(failure);
      if (!isEngineLoss(failure) || lastLoss === 'crashed') reportError?.(envelope);
      return { status: 'failed', error: envelope };
    } finally {
      stopSearches();
    }
    if (run.cancelled || result.status === 'stopped') {
      return insertCancelled(run, result.status === 'refused' ? [] : result.owned, x.state);
    }

    // Where Replace would write X, were the insert to fail (D8).
    const draft: FoldInsertDraft = {
      after: from.parentId,
      before,
      op,
      ...(choices ? { choices } : {}),
      expect: x.fingerprint,
    };
    const replaceable = replaceFoldSteps(document, draft, () => x.id) !== null;
    const failing = (cause: FoldInsertFailureCause): FoldInsertFailure => ({
      cause,
      deletes: foldReplaceDeletes(document, activeChild, before),
    });
    if (result.status === 'refused') {
      // The refold could not keep X there: the insert fails, and asks whether to Replace (D8).
      // Not where the step on screen moved on (stale), nor where Replace could not write X either.
      if (result.code !== 'insert_not_insertable' || !replaceable) {
        giveBack(x.state);
        return { status: 'blocked', code: result.code };
      }
      const failure = failing('refused');
      // The walk let go of every state it landed: none of them is shown any more.
      showInsert({ ...underWay, nodes: new Map(), status: 'failed', failure });
      const answer = await run.ask('failed', ['replace']);
      if (answer !== 'replace' || run.cancelled) return insertCancelled(run, [], x.state);
      return replaced(live, from, x, draft, [], failure);
    }

    if (result.report.path.broken && replaceable) {
      // A step on the path no longer folds: the insert fails, and asks whether to Replace, or to
      // insert anyway, the steps before the break kept as they folded again (D8).
      const failure = failing('broken');
      showInsert({ ...underWay, status: 'failed', report: result.report, failure });
      const answer = await run.ask('failed', ['confirm', 'replace']);
      if (answer === 'cancel' || run.cancelled) return insertCancelled(run, result.owned, x.state);
      if (answer === 'replace') return replaced(live, from, x, draft, result.owned, failure);
    } else if (foldInsertNeedsReview(result.report)) {
      // A change the folder would see beyond X is asked about first (D3).
      showInsert({ ...underWay, status: 'review', report: result.report });
      const answer = await run.ask('review', ['confirm']);
      if (answer === 'cancel' || run.cancelled) return insertCancelled(run, result.owned, x.state);
    }

    // Written as one undo step, X and every step it folded again offered to
    // the replay that follows at the states they landed, and shown at them
    // until it gets there.
    const handOff = foldInsertHandOff(result.document, result.nodes, x, (state) =>
      live.details(state)
    );
    const withdrawals = handOff.adoptions.map(({ parent, step, landed: offered }) =>
      live.adopt(parent, step, offered, runTicket)
    );
    const offered = new Set(handOff.adoptions.map(({ landed: kept }) => stateKey(kept.state)));
    quiet = true;
    let written: string | null;
    try {
      written = source.insert(result.draft, result.repins, from.loadId, x.id);
    } finally {
      quiet = false;
    }
    // A state no replay will ask for: a step left as it broke, or landed twice.
    for (const state of result.owned) {
      if (!offered.has(stateKey(state))) live.release(state);
    }
    if (written === null) {
      // Every adoption held its state: the withdrawals release them, so only the preview goes.
      dropPreviewOf(x.state);
      for (const withdraw of withdrawals) withdraw();
      showInsert(FOLD_INSERT_IDLE);
      return { status: 'stale' };
    }
    const shown = input.held?.document;
    // Every step under X has a new path: what the replay said of them is said of the old one.
    if (shown && progress) progress = foldProgressStillValid(progress, shown);
    const landedAhead = shown && foldLandedAhead(shown, input.loadId, handOff.landed);
    if (landedAhead) {
      ahead = landedAhead;
      aheadTicket = runTicket;
    }
    // The cursor moved onto X: the preview goes with this publish, its state now X's.
    showInsert(FOLD_INSERT_IDLE);
    taken = null;
    return {
      status: 'inserted',
      stepId: written,
      fingerprint: x.fingerprint,
      report: result.report,
    };
  };

  /** An insert of `step`, never beside a commit nor another insert (D5): busy from its start to its end. */
  const runInsert = async (step: FoldInsertSource): Promise<FoldInsertOutcome> => {
    // Never beside a commit, nor another insert (D5), its review included.
    if (committing) return unavailable('busy');
    committing = true;
    // Busy from here, though the slot stays idle while the replay settles and X lands.
    source.insertBusy(true);
    const run = createFoldInsertRun();
    inserting = run;
    try {
      return await insertFrom(run, step);
    } finally {
      inserting = null;
      committing = false;
      // Not busy however it ended: a publish that throws must not leave the store locked.
      try {
        showInsert(FOLD_INSERT_IDLE);
      } finally {
        source.insertBusy(false);
      }
    }
  };

  // A query is answered while the engine is kept, so a surface coming back
  // asks before its hold is taken (an effect of a child runs first) and is
  // answered rather than told the session is not live.
  const withState = async <T>(
    state: FoldEngineStateHandle,
    call: FoldStateCall<T>
  ): Promise<FoldStateQuery<T>> => {
    if (!holdsEngine()) return unavailable('not-live');
    if (state.generation !== runtime.generation()) return unavailable('no-state');
    try {
      return {
        status: 'answered',
        value: await runtime.ask((worker) => guarded(state, () => call(worker, state.id))),
      };
    } catch (failure) {
      if (isEngineLoss(failure)) return unavailable('no-state');
      if (errorCode(failure) === 'unknown_state') {
        reland(failure);
        return unavailable('no-state');
      }
      throw failure;
    }
  };

  const withNode = <T>(id: string | null, call: FoldStateCall<T>): Promise<FoldStateQuery<T>> => {
    const state = selectFoldNode(store.getState(), id)?.state;
    return state ? withState(state, call) : Promise.resolve(unavailable('no-state'));
  };

  const query = <T>(
    state: FoldEngineStateHandle,
    call: FoldStateCall<T>
  ): Promise<FoldStateQuery<T>> => {
    if (!holdsEngine()) return Promise.resolve(unavailable('not-live'));
    if (state.generation !== runtime.generation()) return Promise.resolve(unavailable('no-state'));
    return answers.get<T, FoldStateQuery<T>>(state, call as FoldStateCall<unknown>, () =>
      withState(state, call)
    );
  };

  const peek = <T>(state: FoldEngineStateHandle, call: FoldStateCall<T>): { value: T } | null =>
    holdsEngine() && state.generation === runtime.generation()
      ? answers.peek<T>(state, call as FoldStateCall<unknown>)
      : null;

  return {
    store,

    retain() {
      holders += 1;
      if (holders === 1) {
        const kept = lingering !== null;
        stopLingering();
        if (!kept) runtime.retain();
        halted = false;
        restarts = 0;
        error = null;
        if (!kept || replayOwed) start();
        render();
      }
      let held = true;
      return () => {
        if (!held) return;
        held = false;
        holders -= 1;
        if (holders > 0) return;
        // A halted engine is not worth keeping: the next hold starts it afresh.
        if (lingerMs > 0 && !halted) startLingering();
        else stop();
      };
    },

    analyse,
    preview,
    resolveOrders,
    axiomRoots,

    async commitStep(op, choices) {
      if (committing) return unavailable('busy');
      committing = true;
      try {
        const from = await foldableFrom();
        if ('status' in from) return from;
        // From a load gone by, the commit finds it stale, as it always has.
        if (from.loadId === input.loadId && !atTipFrom(from)) return NOT_AT_TIP;
        return await commit(from, op, choices);
      } finally {
        committing = false;
      }
    },

    async commitLanded(landed) {
      if (committing) {
        engine?.release(landed.state);
        return unavailable('busy');
      }
      committing = true;
      try {
        const from = await foldableFrom();
        if (!('status' in from)) return commitLandedFrom(from, landed);
        engine?.release(landed.state);
        return from;
      } finally {
        committing = false;
      }
    },

    insertStep: (op, choices) =>
      runInsert({ op, choices, land: (from) => landStep(from, op, choices) }),

    async insertLanded(landed) {
      let handed = false;
      const landing = landedSource(landed);
      try {
        return await runInsert({
          ...landing,
          land: (from) => {
            handed = true;
            return landing.land(from);
          },
        });
      } finally {
        // Ended before it took the state — busy, blocked, stopped while it waited: let go.
        if (!handed) engine?.release(landed.state);
      }
    },

    confirmInsert: () => inserting?.answer('confirm') ?? false,

    replaceInsert: () => inserting?.answer('replace') ?? false,

    cancelInsert: () => cancelInserting('user'),

    cancel() {
      dropPending();
      dropOffer();
      dropAnalysis();
      render();
    },

    cancelSearch(ticket) {
      // With no hold there is no worker, and no search on it. A lingering one
      // hears the cancel a tool sends as it goes, so nothing runs while it waits.
      if (!holdsEngine()) return;
      // An engine that has gone took its searches with it.
      runtime
        .ask((worker) => worker.cancelSearch?.(ticket.id) ?? Promise.resolve())
        .catch(() => undefined);
    },

    withState,
    withNode,
    withCursor: (call) => withNode(store.getState().cursor, call),
    query,
    peek,

    retry() {
      halted = false;
      restarts = 0;
      error = null;
      start();
      render();
    },

    dispose() {
      cancelInserting('engine');
      if (holdsEngine()) {
        holders = 0;
        stop();
      }
      unsubscribeDocument();
      unsubscribeLoss();
    },
  };
}
