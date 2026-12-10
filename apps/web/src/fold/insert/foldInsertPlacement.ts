/**
 * Where a step committed from the step on screen goes
 * (`implementation-plans/fold-insert-step.md`): after the path's tip; in
 * between the step on screen and the next step on the path (Insert); on a
 * branch of its own; or in place of the saved step a tool is rebuilding.
 *
 * The one answer to "what does a commit here do": the tool window's Insert |
 * New branch row, the strip's pending card, the Step pane's sentence and the
 * commit read it, so none of them guesses from the cursor alone.
 *
 * Pure: no React, no store.
 */
import type { FoldOp, FoldSequenceDocument } from '../document/foldSequenceDocument';
import {
  canInsertFoldOp,
  foldInsertTarget,
  type FoldInsertTarget,
} from '../document/foldSequenceEdits';
import { foldStepTree, parentKey, subtreeIds } from '../document/foldStepTree';
import { foldedStepCount, type FoldPathEntry } from '../sequence/foldSequencePath';
import type { FoldSessionSnapshot } from '../session/foldSessionState';
import type { FoldToolId } from '../tools/foldToolCatalog';
import type { FoldToolState } from '../tools/foldToolState';

/** The folder's choice where both are possible (plan D1: Insert by default, remembered for the session). */
export type FoldInsertChoice = 'insert' | 'branch';

/**
 * What a commit does: `append` at the path's tip, `branch` from a step that
 * is not the tip, `insert` before the next step on the path, or `replace` the
 * saved step a tool rebuilds in place.
 */
export type FoldCommitPlacement = 'append' | 'branch' | 'insert' | 'replace';

export interface FoldPlacement {
  placement: FoldCommitPlacement;
  /** The Insert | New branch row, showing the choice; null where the commit can go only one way. */
  row: { value: FoldInsertChoice } | null;
}

export interface FoldCommitPlacementInput {
  /** The op being committed — the kind control can turn a Precrease into a Valley — or null while there is none. */
  op: Pick<FoldOp, 'kind'> | null;
  /** The tool rebuilds a saved step in place: an Unfold's, a Repeat's. */
  rebuilding: boolean;
  readOnly: boolean;
  /** What a commit after the step on screen does with the next step on the path (`foldInsertTarget`). */
  target: FoldInsertTarget;
  /** The folder's choice, kept for the session (`FoldToolState.insertPlacement`). */
  chosen: FoldInsertChoice;
}

const APPEND: FoldInsertTarget = { status: 'append' };
const PRECREASE: Pick<FoldOp, 'kind'> = { kind: 'precrease' };

/**
 * Where the commit goes, and whether the folder chooses it. In order: a
 * rebuild replaces its step; at the path's tip a step is appended; an op that
 * cannot go in part way (`canInsertFoldOp`), a read-only sequence, or a step
 * below that this build cannot record again (`locked`) can only branch — the
 * row offers only what works; anything else goes where the folder chose.
 */
export function foldCommitPlacement({
  op,
  rebuilding,
  readOnly,
  target,
  chosen,
}: FoldCommitPlacementInput): FoldPlacement {
  if (rebuilding) return { placement: 'replace', row: null };
  if (target.status === 'append') return { placement: 'append', row: null };
  if (!op || !canInsertFoldOp(op) || readOnly) return { placement: 'branch', row: null };
  if (target.status === 'locked') return { placement: 'branch', row: null };
  return { placement: chosen, row: { value: chosen } };
}

/**
 * The Insert | New branch row's value for a precrease committed after the
 * step on screen — the folder's choice, where both work — or null where it
 * can go only one way: at the path's tip, under a locked step, on a
 * read-only sequence ({@link foldCommitPlacement}). What the Precrease
 * tool's row shows, and what the Step pane says with no fold in hand.
 */
export function foldPrecreaseRow(
  input: Omit<FoldCommitPlacementInput, 'op' | 'rebuilding'>
): FoldInsertChoice | null {
  return foldCommitPlacement({ op: PRECREASE, rebuilding: false, ...input }).row?.value ?? null;
}

/**
 * The op the tool window's commit makes, as {@link foldCommitPlacement} reads
 * it: the step the tools built, or — while that is still to come (an
 * extent's points being clicked, the top flap being found, a retaken line
 * answered) — the Precrease tool's own, so the Insert | New branch row comes
 * with the window's footer and stays with it. Once a step is built its op
 * decides: the kind control changes the tool, and the step with it.
 */
export function foldWindowCommitOp(
  tool: FoldToolId,
  built: Pick<FoldOp, 'kind'> | null
): Pick<FoldOp, 'kind'> | null {
  return built ?? (tool === 'precrease' ? PRECREASE : null);
}

/** The session's snapshot, as far as where a commit goes reads it. */
export type FoldPlacementSnapshot = Pick<
  FoldSessionSnapshot,
  'sequence' | 'activePath' | 'cursor' | 'readOnly'
>;

/** The tools' state, as far as where a commit goes reads it. */
export type FoldPlacementTools = Pick<FoldToolState, 'tool' | 'rebuild' | 'insertPlacement'>;

/**
 * Where a commit of `built` — the step the tools built; null while there is
 * none, the window's commit then being the tool's own
 * ({@link foldWindowCommitOp}) — goes from the step on screen, after which
 * `target` says what follows on the path: the one reading the tool window,
 * the strip, the Step pane (`useFoldInsert`) and the commit all make.
 */
export function foldPlacementAt(
  target: FoldInsertTarget,
  readOnly: boolean,
  tools: FoldPlacementTools,
  built: Pick<FoldOp, 'kind'> | null
): FoldPlacement {
  const op = foldWindowCommitOp(tools.tool, built);
  return foldCommitPlacement({
    op,
    rebuilding: op !== null && tools.rebuild?.tool === op.kind,
    readOnly,
    target,
    chosen: tools.insertPlacement,
  });
}

/**
 * {@link foldPlacementAt} as the session's snapshot and the tools' state
 * stand now: read when a verb runs rather than when a surface draws, so a
 * commit reads it before it moves the cursor onto its step.
 */
export function foldPlacementOf(
  snapshot: FoldPlacementSnapshot,
  tools: FoldPlacementTools,
  built: Pick<FoldOp, 'kind'> | null
): FoldPlacement {
  const target = foldPathInsertTarget(snapshot.sequence, snapshot.activePath, snapshot.cursor);
  return foldPlacementAt(target, snapshot.readOnly, tools, built);
}

/**
 * Where a step went that a verb added which cannot put one in part way — a
 * sequence tool's, a menu's turn over — as `fold step added` says it.
 */
export type FoldAddedPlacement = Extract<FoldCommitPlacement, 'append' | 'branch'>;

/**
 * Where a step committed after the session's `cursor` goes on its path, for
 * `fold step added`: after the path's tip, or from a step before it as the
 * first of a new branch. Read before the commit, which moves the cursor onto
 * the new step — after it, every commit reads as appended.
 */
export function foldAddedPlacement({
  activePath,
  cursor,
}: Pick<FoldSessionSnapshot, 'activePath' | 'cursor'>): FoldAddedPlacement {
  return cursor === (activePath.at(-1) ?? null) ? 'append' : 'branch';
}

/** Where a canvas commit puts its step, as the commit routes it and `fold step added` says it. */
export type FoldCommittedPlacement = Exclude<FoldCommitPlacement, 'replace'>;

/**
 * Where a commit of `op` from the step on screen goes, by the placement read
 * before it (`useFoldInsert`, as the window, the strip and the pane read
 * it): in part way only for an op that can go there — a turn over pressed
 * while Precrease is in hand starts a branch, as any other fold does — and
 * null for a step rebuilt in place, which the canvas's commit does not add.
 */
export function foldCommittedPlacement(
  placement: FoldCommitPlacement,
  op: Pick<FoldOp, 'kind'>
): FoldCommittedPlacement | null {
  if (placement === 'replace') return null;
  if (placement === 'insert' && !canInsertFoldOp(op)) return 'branch';
  return placement;
}

/**
 * How many steps an insert after the step on screen folds again: the next
 * step on the path and every step under it, whatever their branch, as
 * `insertStep` counts them (`subtreeIds`); none where nothing can go in.
 */
export function foldInsertRefoldCount(
  document: FoldSequenceDocument | null,
  target: FoldInsertTarget
): number {
  if (!document || target.status !== 'insert') return 0;
  return subtreeIds(foldStepTree(document.steps), target.before).size;
}

/**
 * The number path entry `index` is shown with once a step that takes a
 * number goes in after entry `after`: the entry's own (`foldPathEntries`
 * numbers the path: the sheet is 0, a turn has none), moved on by one past
 * `after`. The one reading of "the numbers once it is written": the strip's
 * later cards while the step being folded would go in, and an insert's
 * review ({@link foldInsertNumberOf}).
 */
export function foldNumberAfterInsert(
  entries: readonly Pick<FoldPathEntry, 'number'>[],
  after: number,
  index: number
): number | null {
  const number = entries[index]?.number ?? null;
  return number !== null && index > after ? number + 1 : number;
}

/**
 * Each step's number, by id, once an insert puts its crease after `after` —
 * null for the flat sheet — on the path `entries` ({@link foldNumberAfterInsert};
 * the crease is a precrease, plan D2, so it always takes a number): what the
 * review names the steps it asks about by. A step off the path has none, and
 * where `after` is off it nothing on it moves.
 */
export function foldInsertNumberOf(
  entries: readonly Pick<FoldPathEntry, 'id' | 'number'>[],
  after: string | null
): (id: string) => number | null {
  const at = entries.findIndex((entry) => entry.id === after);
  const from = at < 0 ? entries.length : at;
  return (id) => {
    const index = entries.findIndex((entry) => entry.id === id);
    return index < 0 ? null : foldNumberAfterInsert(entries, from, index);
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
  if (!document) return APPEND;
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
 * Appended, inserted or the first of a branch, a fold takes the same number;
 * an insert moves every later number on by one.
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

/**
 * What the Step pane says where the step on screen is not the path's tip
 * (`foldPlacementSentence`):
 *
 * - `insert`: the precrease in hand goes in before the next step, Insert chosen;
 * - `branch`: what is folded here starts a new branch — New branch chosen, or
 *   a fold that can only branch;
 * - `insertAny`: no step is being folded, Insert is chosen, and a precrease
 *   could go in here.
 */
export interface FoldPlacementNotice {
  kind: 'insert' | 'branch' | 'insertAny';
  /** The number of the step on screen: the last numbered entry up to it; 0 at the sheet. */
  at: number;
  /** How many of the path's steps fold (`foldedStepCount`). */
  total: number;
  /** The number the new step takes. */
  next: number;
  /**
   * The path's later numbered steps, by their numbers now: those an insert
   * folds again, or those a branch leaves where they are. None where only
   * turns follow, which have no number, and none where no insert is
   * possible: the branch's sentence is then said alone, as it was before
   * Insert.
   */
  later: readonly number[];
  /**
   * How many steps an insert here folds again ({@link foldInsertRefoldCount}):
   * every step under the next one, turns and other branches included. The
   * commit counts to it while they refold ("Refolding 3 of 19"), so the pane
   * says the same number.
   */
  refolds: number;
}

export interface FoldPlacementNoticeInput {
  entries: readonly FoldPathEntry[];
  /** The step on screen, by entry index. */
  cursor: number;
  /**
   * Where the step a tool is folding goes (null for one rebuilt in place,
   * which starts nothing); undefined while no step is being folded.
   */
  pending: FoldCommitPlacement | null | undefined;
  /**
   * Where a precrease committed here goes, where it can go in part way: the
   * folder's choice ({@link foldPrecreaseRow}). Null where it cannot — under
   * a locked step, on a read-only sequence — so every fold here branches.
   * With no step being folded, New branch chosen is what every fold here
   * does, a precrease's too.
   */
  precrease: FoldInsertChoice | null;
  /** How many steps an insert after the step on screen folds again ({@link foldInsertRefoldCount}). */
  refolds: number;
}

/** The Step pane's {@link FoldPlacementNotice}, or null where it has nothing to say: at the tip, or for a rebuild. */
export function foldPlacementNotice({
  entries,
  cursor,
  pending,
  precrease,
  refolds,
}: FoldPlacementNoticeInput): FoldPlacementNotice | null {
  if (cursor >= entries.length - 1) return null;
  if (pending === null || pending === 'append' || pending === 'replace') return null;
  const next = foldNextStepNumber(entries, cursor);
  const position = { at: next - 1, total: foldedStepCount(entries), next, refolds };
  const later = entries.slice(cursor + 1).flatMap((entry) => entry.number ?? []);
  const insertable = precrease !== null;
  if (pending === 'insert') return { kind: 'insert', ...position, later };
  if (pending === 'branch' || precrease !== 'insert')
    return { kind: 'branch', ...position, later: insertable ? later : [] };
  return { kind: 'insertAny', ...position, later };
}
