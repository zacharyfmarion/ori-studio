/**
 * Where a step made from the step on screen goes
 * (`implementation-plans/fold-insert-step.md`, D7, D8): after the path's tip;
 * in between the step on screen and the next step on the path (Insert); in
 * place of the saved step a tool is rebuilding; or nowhere, and why. No step
 * starts a branch any more: the branches a file already holds load, draw and
 * navigate as they did, but a commit from a step that is not the tip goes in
 * before the next step — any one step tries to (D8), and the refold says what
 * that does to the steps after it.
 *
 * The one answer to "what does a commit here do": the tool window, the
 * strip's pending card, the Step pane's sentence and every commit read it,
 * so none of them guesses from the cursor alone.
 *
 * Pure: no React, no store.
 */
import {
  isFoldTurnOp,
  type FoldOp,
  type FoldRepeatOp,
  type FoldSequenceDocument,
} from '../document/foldSequenceDocument';
import type { FoldEngineOp } from '../engine/foldEngineWire';
import { foldInsertTarget, type FoldInsertTarget } from '../document/foldSequenceEdits';
import { foldStepTree, parentKey, subtreeIds } from '../document/foldStepTree';
import { foldedStepCount, type FoldPathEntry } from '../sequence/foldSequencePath';
import { selectFoldCursorAtTip, type FoldSessionSnapshot } from '../session/foldSessionState';
import type { FoldToolId } from '../tools/foldToolCatalog';
import type { FoldToolState } from '../tools/foldToolState';
import {
  foldInsertSubject,
  type FoldInsertSubject,
  type FoldInsertSubjectOp,
} from './foldInsertSubject';

/**
 * Why no step can be made at the step on screen:
 *
 * - `locked`: the next step, or one under it, is a newer build's, whose pins
 *   cannot be recorded again;
 * - `read_only`: the sequence is a newer build's, and nothing in it changes.
 *
 * Being part way along the path is no reason (D8): any one step tries the
 * insert there.
 */
export type FoldBlockedReason = 'locked' | 'read_only';

/**
 * What a commit does: `append` at the path's tip, `insert` before the next
 * step on the path, `replace` the saved step a tool rebuilds in place — or
 * nothing (`blocked`), and why.
 */
export type FoldPlacement =
  | { readonly placement: 'append' | 'insert' | 'replace' }
  | { readonly placement: 'blocked'; readonly reason: FoldBlockedReason };

export type FoldCommitPlacement = FoldPlacement['placement'];

export interface FoldCommitPlacementInput {
  /** The tool rebuilds a saved step in place: an Unfold's, a Repeat's. */
  rebuilding: boolean;
  readOnly: boolean;
  /** What a commit after the step on screen does with the next step on the path (`foldInsertTarget`). */
  target: FoldInsertTarget;
}

const APPEND_TARGET: FoldInsertTarget = { status: 'append' };
const PRECREASE: Pick<FoldOp, 'kind'> = { kind: 'precrease' };
const APPEND: FoldPlacement = { placement: 'append' };
const INSERT: FoldPlacement = { placement: 'insert' };
const REPLACE: FoldPlacement = { placement: 'replace' };

const blocked = (reason: FoldBlockedReason): FoldPlacement => ({ placement: 'blocked', reason });

/**
 * Where the commit goes. In order: nothing changes in a read-only sequence;
 * a rebuild replaces its step; at the path's tip a step is appended; under a
 * step this build cannot record again nothing goes in; anywhere else the
 * step goes in before the next step (D8) — any one step can
 * (`canInsertFoldOp`), and the refold says what that does to the steps
 * after it.
 */
export function foldCommitPlacement({
  rebuilding,
  readOnly,
  target,
}: FoldCommitPlacementInput): FoldPlacement {
  if (readOnly) return blocked('read_only');
  if (rebuilding) return REPLACE;
  if (target.status === 'append') return APPEND;
  if (target.status === 'locked') return blocked('locked');
  return INSERT;
}

/**
 * The op the tool window's commit makes, as {@link foldCommitPlacement} reads
 * it: the step the tools built, or — while that is still to come (a line
 * being located, an extent's points being clicked, a turn not yet set, a
 * repeat not yet prepared) — the step the tool in hand makes: a precrease
 * for Precrease, and for every other tool that adds a step one of its own
 * kind. Once a step is built its op decides: the kind control changes the
 * tool, and the step with it. Null for the Divide line, which adds marks to
 * the step on screen and no step.
 */
export function foldWindowCommitOp(
  tool: FoldToolId,
  built: Pick<FoldOp, 'kind'> | FoldRepeatOp | null
): Pick<FoldOp, 'kind'> | FoldRepeatOp | null {
  if (built) return built;
  if (tool === 'precrease') return PRECREASE;
  return tool === 'divide-line' ? null : { kind: tool };
}

/** The session's snapshot, as far as where a commit goes reads it. */
export type FoldPlacementSnapshot = Pick<
  FoldSessionSnapshot,
  'sequence' | 'activePath' | 'cursor' | 'readOnly'
>;

/** The tools' state, as far as where a commit goes reads it. */
export type FoldPlacementTools = Pick<FoldToolState, 'tool' | 'rebuild'>;

/**
 * Where a commit of `built` — the step the tools built; null while there is
 * none, the window's commit then being the tool's own
 * ({@link foldWindowCommitOp}) — goes from the step on screen, after which
 * `target` says what follows on the path: the one reading the tool window,
 * the strip, the Step pane (`useFoldInsert`) and every commit make. Null
 * where the tool in hand makes no step (the Divide line).
 */
export function foldPlacementAt(
  target: FoldInsertTarget,
  readOnly: boolean,
  tools: FoldPlacementTools,
  built: Pick<FoldOp, 'kind'> | null
): FoldPlacement | null {
  const op = foldWindowCommitOp(tools.tool, built);
  return op && placementFor(op, target, readOnly, tools);
}

/** The step the session is folding — what a placement is of — or null while none is. */
export function foldBuiltOp(snapshot: Pick<FoldSessionSnapshot, 'pending'>): FoldEngineOp | null {
  return snapshot.pending.status === 'idle' ? null : snapshot.pending.request.op;
}

/**
 * {@link foldPlacementAt} of `built` — the step the tools are folding, or
 * null while there is none — as the session and the tools stand now: what a
 * verb reads when it runs — Enter, before it commits anything or waits to —
 * as `useFoldInsert` reads it for the surfaces that draw.
 */
export function foldPlacementNow(
  snapshot: FoldPlacementSnapshot,
  tools: FoldPlacementTools,
  built: Pick<FoldOp, 'kind'> | null
): FoldPlacement | null {
  const target = foldPathInsertTarget(snapshot.sequence, snapshot.activePath, snapshot.cursor);
  return foldPlacementAt(target, snapshot.readOnly, tools, built);
}

/**
 * Where a commit of `op` goes, as the session's snapshot and the tools'
 * state stand now: read when a verb runs rather than when a surface draws,
 * so a commit reads it before it moves the cursor onto its step.
 */
export function foldPlacementOf(
  snapshot: FoldPlacementSnapshot,
  tools: Pick<FoldToolState, 'rebuild'>,
  op: Pick<FoldOp, 'kind'>
): FoldPlacement {
  const target = foldPathInsertTarget(snapshot.sequence, snapshot.activePath, snapshot.cursor);
  return placementFor(op, target, snapshot.readOnly, tools);
}

/** {@link foldCommitPlacement} of `op`, a rebuild being the tools' rebuild of a step of its kind. */
function placementFor(
  op: Pick<FoldOp, 'kind'>,
  target: FoldInsertTarget,
  readOnly: boolean,
  tools: Pick<FoldToolState, 'rebuild'>
): FoldPlacement {
  return foldCommitPlacement({ rebuilding: tools.rebuild?.tool === op.kind, readOnly, target });
}

/**
 * Where a step a verb added went on the path, as `fold step added` says it:
 * after the path's tip, in before the next step, or — the insert failed — in
 * place of the steps after the step on screen, which Replace deleted (D8).
 */
export type FoldAddedPlacement = 'append' | 'insert' | 'replace';

/** Where a step is to go, read before it is added: Replace is only ever the folder's answer to a failed insert. */
export type FoldAddPlacement = Exclude<FoldAddedPlacement, 'replace'>;

/**
 * Where a step committed after the session's `cursor` goes on its path, for
 * `fold step added`: after the path's tip, or from a step before it, in
 * before the next step — the only way a step goes in there, since none
 * starts a branch. Read before the commit, which moves the cursor onto the
 * new step: after it, every commit reads as appended.
 */
export function foldAddedPlacement(
  snapshot: Pick<FoldSessionSnapshot, 'activePath' | 'cursor'>
): FoldAddPlacement {
  return selectFoldCursorAtTip(snapshot) ? 'append' : 'insert';
}

/**
 * How many steps an insert after the step on screen folds again: the next
 * step on the path and every step under it, whatever their branch, as
 * `insertStep` counts them (`subtreeIds`) — the steps a Replace deletes;
 * none where nothing can go in.
 */
export function foldInsertRefoldCount(
  document: FoldSequenceDocument | null,
  target: FoldInsertTarget
): number {
  if (!document || target.status !== 'insert') return 0;
  return subtreeIds(foldStepTree(document.steps), target.before).size;
}

/**
 * The number path entry `index` is shown with once a step goes in after
 * entry `after`: the entry's own (`foldPathEntries` numbers the path: the
 * sheet is 0, a turn has none), moved on by one past `after` when the step
 * put in takes a number (`numbered`; a turn takes none). The one reading of
 * "the numbers once it is written": the strip's later cards while the step
 * being folded would go in, and an insert's review ({@link foldInsertNumberOf}).
 */
export function foldNumberAfterInsert(
  entries: readonly Pick<FoldPathEntry, 'number'>[],
  after: number,
  index: number,
  numbered = true
): number | null {
  const number = entries[index]?.number ?? null;
  return number !== null && numbered && index > after ? number + 1 : number;
}

/**
 * Each step's number, by id, once an insert puts `op` after `after` — null
 * for the flat sheet — on the path `entries` ({@link foldNumberAfterInsert}):
 * what the review and a failed insert name the steps they speak of by. A
 * step off the path has none, and where `after` is off it nothing on it
 * moves. A turn put in takes no number, and moves none on.
 */
export function foldInsertNumberOf(
  entries: readonly Pick<FoldPathEntry, 'id' | 'number'>[],
  after: string | null,
  op: Pick<FoldOp, 'kind'>
): (id: string) => number | null {
  const at = entries.findIndex((entry) => entry.id === after);
  const from = at < 0 ? entries.length : at;
  const numbered = !isFoldTurnOp(op);
  return (id) => {
    const index = entries.findIndex((entry) => entry.id === id);
    return index < 0 ? null : foldNumberAfterInsert(entries, from, index, numbered);
  };
}

/**
 * The {@link FoldInsertTarget} of a commit after `after` — null for the flat
 * sheet — on a path given by its step ids from the first, as the session
 * holds it: each step on it is its parent's active child. With no document
 * (the blank square before the first edit) nothing follows the sheet.
 */
export function foldPathInsertTarget(
  document: FoldSequenceDocument | null,
  path: readonly string[],
  after: string | null
): FoldInsertTarget {
  if (!document) return APPEND_TARGET;
  const tree = foldStepTree(document.steps);
  const activeChild: Record<string, string> = {};
  for (const id of path) {
    const node = tree.byId.get(id);
    if (node) activeChild[parentKey(node)] = id;
  }
  return foldInsertTarget(document, activeChild, after);
}

/**
 * The number a step committed at path entry `index` takes: one on from the
 * last numbered entry up to it (the sheet is 0; a turn has no number).
 * Appended or inserted, a fold takes the same number; an insert moves every
 * later number on by one.
 */
export function foldNextStepNumber(
  entries: readonly { readonly number: number | null }[],
  index: number
): number {
  for (let at = index; at >= 0; at -= 1) {
    const number = entries[at]?.number;
    if (number !== null && number !== undefined) return number + 1;
  }
  return 1;
}

/** Where the step on screen is on the path, as the Step pane says it. */
interface FoldPlacementPosition {
  /** The number of the step on screen: the last numbered entry up to it; 0 at the sheet. */
  at: number;
  /** How many of the path's steps fold (`foldedStepCount`). */
  total: number;
  /** The number the new step takes. */
  next: number;
}

/**
 * What the Step pane says where the step on screen is not the path's tip
 * (`foldPlacementSentence`):
 *
 * - `insert`: the step being folded goes in before the next step;
 * - `next`: no step is being folded, and a step made here would go in
 *   before the next one (D8);
 * - `blocked`: nothing can go in here — under a newer build's step, or in a
 *   read-only sequence — and why.
 */
export type FoldPlacementNotice =
  | (FoldPlacementPosition & {
      kind: 'insert';
      /**
       * The path's later numbered steps, by their numbers now: those an
       * insert folds again. None where only turns follow, which have no
       * number.
       */
      later: readonly number[];
      /**
       * How many steps an insert here folds again ({@link foldInsertRefoldCount}):
       * every step under the next one, turns and other branches included. The
       * commit counts to it while they refold ("Refolding 3 of 19"), so the
       * pane says the same number.
       */
      refolds: number;
      /** What goes in, as the words name it: a crease, a Repeat's creases, a fold, a step. */
      subject: FoldInsertSubject;
      /** It takes a number of its own; a turn takes none, and goes in between the numbers. */
      numbered: boolean;
    })
  | (FoldPlacementPosition & { kind: 'next'; later: readonly number[] })
  | (FoldPlacementPosition & { kind: 'blocked'; reason: FoldBlockedReason });

export interface FoldPlacementNoticeInput {
  entries: readonly FoldPathEntry[];
  /** The step on screen, by entry index. */
  cursor: number;
  /**
   * Where the step a tool is folding goes (null where the tool makes no
   * step); undefined while no step is being folded.
   */
  pending: FoldPlacement | null | undefined;
  /** The step being folded, when one is: what the words name. */
  op?: FoldInsertSubjectOp;
  /**
   * Where a step committed here goes: what the pane says with no step being
   * folded — in before the next step, or nowhere, and why.
   */
  here: FoldPlacement;
  /** How many steps an insert after the step on screen folds again ({@link foldInsertRefoldCount}). */
  refolds: number;
}

/**
 * The Step pane's {@link FoldPlacementNotice}, or null where it has nothing
 * to say: at the tip, where a step is appended; for a rebuild, which
 * changes the step it rebuilds and adds none; and on a step that no longer
 * folds, or one after it, which has no paper to fold — its own notice says
 * what can be done there.
 */
export function foldPlacementNotice({
  entries,
  cursor,
  pending,
  op,
  here,
  refolds,
}: FoldPlacementNoticeInput): FoldPlacementNotice | null {
  if (cursor >= entries.length - 1) return null;
  const status = entries[cursor]?.status;
  if (status === 'broken' || status === 'brokenAbove') return null;
  const folding = pending !== undefined;
  const placed = folding ? pending : here;
  if (placed === null || placed.placement === 'append' || placed.placement === 'replace')
    return null;
  const next = foldNextStepNumber(entries, cursor);
  const position = { at: next - 1, total: foldedStepCount(entries), next };
  if (placed.placement === 'blocked')
    return { kind: 'blocked', reason: placed.reason, ...position };
  const later = entries.slice(cursor + 1).flatMap((entry) => entry.number ?? []);
  if (!folding || !op) return { kind: 'next', ...position, later };
  return {
    kind: 'insert',
    ...position,
    later,
    refolds,
    subject: foldInsertSubject(op),
    numbered: !isFoldTurnOp(op),
  };
}
