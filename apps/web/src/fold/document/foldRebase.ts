/**
 * Insert's refold (`implementation-plans/fold-insert-step.md`, "The walk").
 * With a step X put in between the step on screen, B, and the next step on
 * the path, C, everything that folds from C folds again on top of X, and the
 * pins each step saved are recorded again from that refold: its `expect`, an
 * Unfold to step's `source`, a Repeat's `parentState` and entries. Written
 * together (`insertFoldStep`), the steps replay as they now fold, plus X —
 * but for each step that no longer folds, which goes with everything after
 * it, so an insert never leaves a broken step (D9).
 *
 * It folds nothing and reads no state itself: a {@link FoldRebasePort} does
 * both, as a `FoldEnginePort` does for the replay. `S` names a landed state
 * and `G` a crease X made; both are opaque here. Nor does it write anything.
 * It ends with the document `insertFoldStep` makes of its re-pins and its
 * deletes, each step's outcome, what the replay of that document will say of
 * each step — by the replay's own rules (`foldLanding`) — and the report
 * Insert asks about before it writes (D3).
 *
 * Pure orchestration, as `foldReplay` and `foldReturn` are: no React, no
 * store, no engine.
 */

import {
  canonicalJson,
  foldNodeDigest,
  foldPathDigest,
  type FoldPathDigest,
  type FoldStateFingerprint,
} from './foldDigest';
import {
  foldInheritedStatus,
  foldLanding,
  foldUnlanded,
  type FoldEngineOutcome,
  type FoldNodeReplay,
  type FoldReplayProgress,
  type FoldStepStatus,
} from './foldReplay';
import { foldReaderActivePath, initialFoldReaderState, withFoldCursor } from './foldReaderState';
import { resolveFoldReturn } from './foldReturn';
import {
  isLockedStep,
  type FoldChoices,
  type FoldOp,
  type FoldRepeatOp,
  type FoldReturnOp,
  type FoldSequenceDocument,
  type FoldStep,
  type FoldStepNode,
} from './foldSequenceDocument';
import {
  canInsertFoldOp,
  foldInsertTarget,
  foldRepinKept,
  insertFoldStep,
  repinnedFoldStep,
  type FoldInsertDraft,
  type FoldInsertRefusalCode,
  type FoldStepRepin,
} from './foldSequenceEdits';
import {
  childrenOf,
  foldStepTree,
  lockedIds,
  pathBetween,
  replayOrder,
  subtreeIds,
  type FoldActiveChildren,
  type FoldStepTree,
} from './foldStepTree';

/** A step's new landing beside its old one, for the port to judge whether it folds as it did. */
export interface FoldRebaseCompareInput<S, G> {
  /** The old parent's state: null for X, whose parent is the same before and after. */
  oldParent: S | null;
  old: S;
  oldFingerprint: FoldStateFingerprint;
  newParent: S | null;
  now: S;
  nowFingerprint: FoldStateFingerprint;
  /** X's creases that `now` holds, which `old` does not. */
  inserted: readonly G[];
  /** The parent landed where it did before, so the step can be judged in place. */
  parentPlaced: boolean;
}

/**
 * Whether a step folds as it did (plan, "What "folds as it did" means"):
 * `same`, and `placed` when it also landed where it did; `differs`; or
 * `unchecked`, when the port cannot tell.
 */
export type FoldRebaseComparison =
  | { outcome: 'same'; placed: boolean; by: 'fingerprint' | 'placement' | 'relative' }
  | { outcome: 'differs'; placed: false; code: string }
  | { outcome: 'unchecked'; placed: false; code: string };

/** A step's stored points to move off X's creases, against its old parent and result and its new parent. */
export interface FoldRebaseReseatInput<S, G> {
  op: FoldOp;
  choices: FoldChoices | undefined;
  inserted: readonly G[];
  oldParent: S | null;
  oldResult: S | null;
  newParent: S;
}

/** A Repeat whose range does not hold X, to record again on its new parent. */
export interface FoldRebaseRecordRepeatInput<S, G> {
  parent: S;
  oldParent: S;
  op: FoldRepeatOp;
  /** The `fh1` its source range ends at now. */
  revision: string;
  inserted: readonly G[];
}

/** A Repeat whose range now holds X, to build again from its range, X included (D4). */
export interface FoldRebaseRebuildRepeatInput<S, G> {
  parent: S;
  parentNode: FoldStepNode | null;
  saved: FoldRepeatOp;
  /** Its first and last step, and the new `fh1` of the last. */
  source: FoldRepeatOp['source'];
  /** The range, X included: old states above X, X's own, and new states below it. */
  steps: readonly {
    id: string;
    before: S;
    after: S;
    op: FoldOp;
    choices: FoldChoices | undefined;
  }[];
  /** The step before the range; null for the sheet. */
  baseline: string | null;
  oldParent: S;
  inserted: readonly G[];
  parentPlaced: boolean;
}

/** A Repeat recorded or built again; `carried`, a rebuilt one's: X's creases and their mirrors. */
export type FoldRebaseRepeatResult<G> =
  { status: 'ok'; op: FoldRepeatOp; carried?: readonly G[] } | { status: 'refused'; code: string };

/** The engine as the refold drives it. `step`, `returnTo` and `release` are the replay port's. */
export interface FoldRebasePort<S, G> {
  step(parent: S, step: { op: FoldOp; choices?: FoldChoices }): Promise<FoldEngineOutcome<S>>;
  returnTo(
    parent: S,
    target: S,
    history: readonly S[],
    step: { op: FoldOp; choices?: FoldChoices }
  ): Promise<FoldEngineOutcome<S>>;
  release(state: S): void;
  /** The creases `op` made, landing `state`. */
  inserted(state: S, op: FoldOp): Promise<readonly G[]>;
  reseat(
    input: FoldRebaseReseatInput<S, G>
  ): Promise<{ op: FoldOp; choices: FoldChoices | undefined }>;
  compare(input: FoldRebaseCompareInput<S, G>): Promise<FoldRebaseComparison>;
  recordRepeat(input: FoldRebaseRecordRepeatInput<S, G>): Promise<FoldRebaseRepeatResult<G>>;
  rebuildRepeat(input: FoldRebaseRebuildRepeatInput<S, G>): Promise<FoldRebaseRepeatResult<G>>;
}

export interface FoldRebaseInput<S> {
  document: FoldSequenceDocument;
  activeChild: FoldActiveChildren;
  /** The step on screen, which X folds from; null for the flat sheet. */
  after: string | null;
  /** `after`'s active child, which will fold from X. */
  before: string;
  /** X, folded from `after`'s state. Its state stays the caller's. */
  inserted: {
    id: string;
    op: FoldOp;
    choices?: FoldChoices;
    state: S;
    fingerprint: FoldStateFingerprint;
  };
  /**
   * The settled replay of `document`: `after`, and every step under `before`,
   * replayed at the path `document` gives it. Any other is refused.
   */
  old: FoldReplayProgress<S>;
  /** False once the insert is cancelled: asked after every port call. */
  current(): boolean;
  onProgress?(progress: FoldRebaseProgress<S>): void;
}

/**
 * How a step under X came out: it folds as it did (`same`), lands
 * otherwise (`differs`), lands with nothing to judge it by (`unchecked`), no
 * longer folds (`broken`), or takes a break above it (`inherited`).
 */
export type FoldRebaseOutcome = 'same' | 'differs' | 'unchecked' | 'broken' | 'inherited';

export interface FoldRebaseNode<S> {
  id: string;
  outcome: FoldRebaseOutcome;
  /** Its status in the old replay. */
  before: FoldStepStatus;
  /**
   * What the replay of the written document will say of it; of a step the
   * write deletes, or one under it, what the replay would say of it kept.
   */
  replay: FoldNodeReplay<S>;
  /** It landed where it did before. */
  placed: boolean;
  /**
   * Why it broke, differs or went unchecked. For a Repeat the walk could not
   * record or build again, the walk's reason, while `replay` holds what the
   * engine says of the op the file keeps. `repin_not_kept` for one that
   * landed as the file would not keep it (`unkept`).
   */
  code?: string;
  /** A Repeat built again from a range that now holds X (D4). */
  rebuilt?: true;
  /**
   * The file would not keep it as it folded now ({@link foldRepinKept}), so
   * it is not re-pinned: it stays as it is stored, and `replay` speaks of it
   * as it folded, not as the file holds it. One that landed is broken here
   * (`repin_not_kept`), so its landing is handed to no replay, and Insert
   * anyway deletes it, as any step that no longer folds, where it folded
   * before (D9).
   */
  unkept?: true;
}

export interface FoldRebaseProgress<S> {
  done: number;
  total: number;
  node: FoldRebaseNode<S>;
}

/** What an insert changes beyond X, for the review (D3); `total` counts every step under X. */
export interface FoldRebaseReport {
  path: {
    /** The first step on the path that newly broke, and why. */
    broken: { id: string; code: string } | null;
    /** The path's steps that fold differently. */
    differs: readonly string[];
    /**
     * The path's steps that folded before and land now, but could not be
     * checked: too many creases to compare (D8).
     */
    unchecked: readonly string[];
    /** The Import CP the crease stops at: the path's first, ahead of any break. */
    stopsAt: string | null;
  };
  /**
   * The branches off the path holding a newly broken step, those holding one
   * that differs, and those holding one that could not be checked.
   */
  offPath: { brokenBranches: number; differsBranches: number; uncheckedBranches: number };
  total: number;
}

export type FoldRebaseResult<S> =
  | {
      status: 'done';
      document: FoldSequenceDocument;
      draft: FoldInsertDraft;
      repins: ReadonlyMap<string, FoldStepRepin>;
      /**
       * The steps the write deletes, each with every step under it: those
       * that folded before and no longer do (D9). None is under another.
       */
      deletes: readonly string[];
      nodes: ReadonlyMap<string, FoldRebaseNode<S>>;
      report: FoldRebaseReport;
      /** Every state the walk landed, now the caller's. X's was the caller's all along. */
      owned: readonly S[];
    }
  | { status: 'stopped'; owned: readonly S[] }
  /**
   * Nothing to write. Decided before anything is folded, but for the write
   * the walk ends with: that refusal follows progress, and every state the
   * walk landed — those `onProgress` handed out too — is released by then.
   */
  | { status: 'refused'; code: FoldInsertRefusalCode };

/**
 * Whether an insert that deletes nothing asks before it writes (D3): anything
 * in its report beyond X itself, a step it could not check included (D8). A
 * step that no longer folds is no part of it: that fails the insert before
 * this is asked (`foldInsertNext`, D9).
 */
export function foldInsertNeedsReview({ path, offPath }: FoldRebaseReport): boolean {
  return (
    path.differs.length > 0 ||
    path.unchecked.length > 0 ||
    path.stopsAt !== null ||
    offPath.differsBranches > 0 ||
    offPath.uncheckedBranches > 0
  );
}

/**
 * Fold every step under `input.before` again on top of X, the path through X
 * first, and record what each step's pins become.
 *
 * - `refused` before anything is folded when X cannot go in there; or, once
 *   every step is folded, when the write it ends with does not go in, having
 *   released every state it landed;
 * - `stopped` once `current()` turns false, with every state landed so far —
 *   also when a call under way then fails, as one does when the engine is lost;
 * - rejects when the port does, having released those states.
 */
export async function rebaseFoldSteps<S, G>(
  port: FoldRebasePort<S, G>,
  input: FoldRebaseInput<S>
): Promise<FoldRebaseResult<S>> {
  const start = startInsert(input);
  if ('code' in start) return { status: 'refused', code: start.code };
  const walk = new RebaseWalk(port, input, start);
  try {
    return await walk.run();
  } catch (error) {
    // Cancelled, whatever a call under way then did: stopped, as a superseded replay is, and the caller lets go of what landed.
    if (error instanceof RebaseStopped || !input.current()) {
      return { status: 'stopped', owned: [...walk.owned] };
    }
    for (const state of walk.owned) port.release(state);
    if (error instanceof RebaseRefused) return { status: 'refused', code: error.code };
    throw error;
  }
}

/** What the walk starts from, once nothing refuses the insert. */
interface InsertStart<S> {
  draft: FoldInsertDraft;
  /** The document with X in, and nothing re-pinned yet. */
  working: FoldSequenceDocument;
  /** B's old landing, which X folded from. */
  parent: { state: S; fingerprint: FoldStateFingerprint };
}

/**
 * The walk's start, or why it refuses before folding anything: X is no step
 * that can go in, a step under `before` is locked, `before` is not
 * `after`'s active child any more, or `old` is not the settled replay of the
 * document — B landed, and it and every step under `before` replayed at the
 * path the document gives it, so no state the walk compares against is one
 * an earlier revision landed.
 */
function startInsert<S>(
  input: FoldRebaseInput<S>
): InsertStart<S> | { code: FoldInsertRefusalCode } {
  const { document, activeChild, after, before, inserted, old } = input;
  if (!canInsertFoldOp(inserted.op)) return { code: 'insert_not_insertable' };
  const target = foldInsertTarget(document, activeChild, after);
  if (target.status === 'locked') return { code: 'insert_locked_later' };
  if (target.status !== 'insert' || target.before !== before) {
    return { code: 'insert_target_moved' };
  }
  if (!old.done || old.sequenceId !== document.id) return { code: 'insert_target_moved' };
  const parent = replayedAsIs(old, document, after);
  if (parent?.state == null || parent.fingerprint === null) return { code: 'insert_target_moved' };
  for (const id of subtreeIds(foldStepTree(document.steps), before)) {
    if (!replayedAsIs(old, document, id)) return { code: 'insert_target_moved' };
  }
  const draft: FoldInsertDraft = {
    after,
    before,
    op: inserted.op,
    ...(inserted.choices ? { choices: inserted.choices } : {}),
    expect: inserted.fingerprint,
  };
  // Null only when the file would not keep X as it folds, or its id is taken.
  const working = insertFoldStep(
    document,
    draft,
    { repins: new Map(), deletes: [] },
    () => inserted.id
  );
  if (!working) return { code: 'insert_not_insertable' };
  return {
    draft,
    working: working.document,
    parent: { state: parent.state, fingerprint: parent.fingerprint },
  };
}

/**
 * `old`'s replay of step `id` of `document`, or of the sheet for null; none
 * when `old` replayed it at another path than the document gives it.
 */
function replayedAsIs<S>(
  old: FoldReplayProgress<S>,
  document: FoldSequenceDocument,
  id: string | null
): FoldNodeReplay<S> | null {
  const replay = id === null ? old.sheet : old.steps.get(id);
  const path = id === null ? foldPathDigest(document.paper, []) : foldNodeDigest(document, id);
  return replay !== undefined && replay.path === path ? replay : null;
}

/** Thrown inside a walk once `current()` turns false; {@link rebaseFoldSteps} turns it into `stopped`. */
class RebaseStopped extends Error {}

/** Thrown inside a walk that has nothing it can write; {@link rebaseFoldSteps} turns it into `refused`. */
class RebaseRefused extends Error {
  constructor(readonly code: FoldInsertRefusalCode) {
    super(code);
  }
}

/** What the walk holds of X, and of each step it has decided. */
interface Decided<S, G> {
  /** What the replay of the written document will say of it. */
  readonly replay: FoldNodeReplay<S>;
  /** It landed where it did, so the steps from it are judged in place (`parentPlaced`). */
  readonly placed: boolean;
  /** X's creases its state holds, which the steps from it re-seat against and are judged by. */
  readonly carried: readonly G[];
}

/** How a step folded: the op and choices it folded with, and the engine's answer; or why the walk did not ask. */
type Folded<S, G> =
  | {
      op: FoldOp;
      choices: FoldChoices | undefined;
      outcome: FoldEngineOutcome<S>;
      carried: readonly G[];
      rebuilt?: true;
      /** Why a Repeat folded as it is stored, not recorded again: the review's code when it breaks. */
      reason?: string;
    }
  | { op: FoldOp; choices: FoldChoices | undefined; refused: string };

/** A step's parent as the walk folds from it. */
interface Parent<S, G> {
  readonly id: string;
  readonly decided: Decided<S, G>;
  readonly state: S;
  /** Its old state: B's for C. Null when it had not landed before. */
  readonly old: S | null;
}

class RebaseWalk<S, G> {
  /** Every state the walk landed, so far. */
  readonly owned: S[] = [];
  /** The tree with X in: its shape is fixed through the walk, while ops are read from `working`. */
  private readonly tree: FoldStepTree;
  private readonly working: WorkingDocument;
  /** Every step that folds from X. */
  private readonly under: ReadonlySet<string>;
  private readonly locked: ReadonlySet<string>;
  private readonly path: readonly FoldStepNode[];
  /** The replays a return resolves against: the new one of every step decided, X's, and the old one of every other step. */
  private readonly replays: Map<string, FoldNodeReplay<S>>;
  private readonly decided = new Map<string, Decided<S, G>>();
  private readonly nodes = new Map<string, FoldRebaseNode<S>>();
  private readonly repins = new Map<string, FoldStepRepin>();

  constructor(
    private readonly port: FoldRebasePort<S, G>,
    private readonly input: FoldRebaseInput<S>,
    private readonly start: InsertStart<S>
  ) {
    this.tree = foldStepTree(start.working.steps);
    this.working = new WorkingDocument(start.working);
    this.under = subtreeIds(this.tree, input.before);
    this.locked = lockedIds(this.tree);
    this.path = pathThrough(start.working, input.activeChild, input.inserted.id);
    this.replays = new Map(input.old.steps);
  }

  async run(): Promise<FoldRebaseResult<S>> {
    const { port, input, start } = this;
    const x = input.inserted;
    const xCreases = await this.ask(port.inserted(x.state, x.op));
    // A precrease moves no paper, so X is placed; a fold or a turn moves it, and asking says
    // so, its children then judged without their parent in place (D2, D8).
    const { placed } = await this.ask(
      port.compare({
        oldParent: null,
        old: start.parent.state,
        oldFingerprint: start.parent.fingerprint,
        newParent: null,
        now: x.state,
        nowFingerprint: x.fingerprint,
        inserted: xCreases,
        parentPlaced: true,
      })
    );
    const landed = { landed: true as const, state: x.state, fingerprint: x.fingerprint };
    this.decide(x.id, {
      replay: foldLanding(this.working.digest(x.id), landed, x.fingerprint, x.id),
      placed,
      carried: xCreases,
    });

    const order = replayOrder(this.tree, this.path).filter((node) => this.under.has(node.id));
    for (const { id } of order) {
      const node = await this.rebase(id);
      this.nodes.set(id, node);
      input.onProgress?.({ done: this.nodes.size, total: this.under.size, node });
    }

    // A step that no longer folds goes, with everything after it: the insert leaves none (D9).
    const deletes = [...this.nodes.values()].filter(newlyBroken).map((node) => node.id);
    const later = { repins: this.repins, deletes };
    const written = insertFoldStep(input.document, start.draft, later, () => x.id);
    // The walk records only a re-pin the file keeps, so this is null only for a re-pinned op that loses an Unfold to step its return.
    if (!written) throw new RebaseRefused('insert_not_insertable');
    return {
      status: 'done',
      document: written.document,
      draft: start.draft,
      repins: this.repins,
      deletes,
      nodes: this.nodes,
      report: rebaseReport(this.tree, this.path, this.nodes),
      owned: [...this.owned],
    };
  }

  /** Fold one step again, judge it, and record what it is written with. */
  private async rebase(id: string): Promise<FoldRebaseNode<S>> {
    const node = this.working.node(id);
    const old = this.input.old.steps.get(id);
    const before = old?.status ?? 'pending';
    const parentId = node?.parent ?? null;
    const decided = parentId === null ? undefined : this.decided.get(parentId);
    const state = decided?.replay.state ?? null;
    // Nothing under X is locked, and X and every step decided before its children: only a break above stops a step here.
    const inherited = decided ? foldInheritedStatus(decided.replay, id, this.locked) : 'broken';
    if (
      inherited !== null ||
      node === undefined ||
      isLockedStep(node) ||
      parentId === null ||
      decided === undefined ||
      state === null
    ) {
      const status = inherited ?? 'broken';
      const refusal = status === 'broken' ? (decided?.replay.refusal ?? null) : null;
      const replay = foldUnlanded<S>(status, this.working.digest(id), refusal);
      this.decide(id, { replay, placed: false, carried: [] });
      return { id, outcome: 'inherited', before, replay, placed: false };
    }
    const oldParent =
      parentId === this.input.inserted.id
        ? this.start.parent.state
        : (this.input.old.steps.get(parentId)?.state ?? null);
    const parent: Parent<S, G> = { id: parentId, decided, state, old: oldParent };
    const folded = await this.fold(node, parent, old?.state ?? null);

    let outcome: FoldRebaseOutcome = 'broken';
    let placed = false;
    let code: string | undefined;
    let expect = node.expect;
    if ('refused' in folded) code = folded.refused;
    else if (!folded.outcome.landed) code = folded.reason ?? folded.outcome.code;
    else {
      const comparison = await this.compare(old, parent, folded.outcome, folded.carried);
      outcome = comparison.outcome;
      placed = comparison.placed;
      if (comparison.outcome !== 'same') code = comparison.code;
      // A step that was OK takes the state it lands now, whether it folds as it did or not: once
      // the insert is written, that is the step (D9). A changed one keeps what it was saved at.
      if (before === 'ok' && node.expect !== undefined) expect = folded.outcome.fingerprint;
    }

    // A re-pin the file would not keep as it folds is never written: the step stays as it is
    // stored. One that landed so is broken here, its landing handed to no replay, and Insert
    // anyway deletes it where it folded before (D9).
    const repin = repinOf(node, folded.op, folded.choices, expect);
    const unkept = repin !== null && !foldRepinKept(node, repin);
    if (repin !== null && !unkept) {
      this.repins.set(id, repin);
      this.working.write(repinnedFoldStep(node, repin));
    }
    const path = this.working.digest(id);
    let replay: FoldNodeReplay<S>;
    if ('refused' in folded) {
      replay = foldUnlanded('broken', path, { at: id, code: folded.refused });
    } else if (unkept && folded.outcome.landed) {
      outcome = 'broken';
      placed = false;
      code = 'repin_not_kept';
      replay = foldUnlanded('broken', path, { at: id, code });
    } else {
      replay = foldLanding(path, folded.outcome, expect, id);
    }
    const carried = 'refused' in folded || replay.state === null ? [] : folded.carried;
    this.decide(id, { replay, placed, carried });
    return {
      id,
      outcome,
      before,
      replay,
      placed,
      ...(code !== undefined ? { code } : {}),
      ...('outcome' in folded && folded.rebuilt ? { rebuilt: true as const } : {}),
      ...(unkept ? { unkept: true as const } : {}),
    };
  }

  /** Re-seat a step against X's creases, then fold it as its kind is folded. */
  private async fold(
    node: FoldStep,
    parent: Parent<S, G>,
    oldResult: S | null
  ): Promise<Folded<S, G>> {
    const carried = parent.decided.carried;
    let { op, choices } = node;
    if (op.kind !== 'repeat' && op.kind !== 'unfold-to' && carried.length > 0) {
      ({ op, choices } = await this.ask(
        this.port.reseat({
          op,
          choices,
          inserted: carried,
          oldParent: parent.old,
          oldResult,
          newParent: parent.state,
        })
      ));
    }
    switch (op.kind) {
      case 'unfold-to':
        return this.foldReturn(op, choices, parent);
      case 'repeat':
        return this.foldRepeat(op, choices, parent);
      case 'cp-jump':
        // An import replaces the paper: X's creases stop here, and the steps after it carry none.
        return { op, choices, outcome: await this.step(parent.state, op, choices), carried: [] };
      default:
        return { op, choices, outcome: await this.step(parent.state, op, choices), carried };
    }
  }

  /**
   * An Unfold to step: its source recorded from its parent's new landing and
   * its target's — the new one under X, the old one above it — then resolved
   * as the replay resolves it. A return above X passes through X's state, so
   * the paper it unfolds keeps X's crease.
   */
  private async foldReturn(
    op: FoldReturnOp,
    choices: FoldChoices | undefined,
    parent: Parent<S, G>
  ): Promise<Folded<S, G>> {
    const { old } = this.input;
    const { target } = op;
    const targetState =
      target === null
        ? old.sheet.fingerprint
        : this.under.has(target)
          ? (this.decided.get(target)?.replay.fingerprint ?? null)
          : (old.steps.get(target)?.fingerprint ?? null);
    const source = parent.decided.replay;
    const recorded: FoldReturnOp = {
      ...op,
      source: {
        path: source.path,
        state: source.fingerprint ?? op.source.state,
        targetState: targetState ?? op.source.targetState,
      },
    };
    const dependency = resolveFoldReturn(
      this.working.document(),
      parent.id,
      recorded,
      old.sheet,
      this.replays
    );
    if ('code' in dependency) return { op: recorded, choices, refused: dependency.code };
    const outcome = await this.landed(
      this.port.returnTo(
        parent.state,
        dependency.target,
        dependency.history,
        request(recorded, choices)
      )
    );
    return { op: recorded, choices, outcome, carried: parent.decided.carried };
  }

  /**
   * A Repeat: built again from its range when the range now holds X (D4),
   * else recorded again on its new parent; then folded with what came back.
   * One whose parent had not landed before has no old states to record its
   * entries against: it folds as it is, and breaks as it did.
   */
  private async foldRepeat(
    op: FoldRepeatOp,
    choices: FoldChoices | undefined,
    parent: Parent<S, G>
  ): Promise<Folded<S, G>> {
    const carried = parent.decided.carried;
    const oldParent = parent.old;
    if (oldParent === null) return this.foldStored(op, choices, parent);
    const range = pathBetween(this.tree, op.source.first, op.source.last);
    if (range?.some((step) => step.id === this.input.inserted.id)) {
      return this.rebuildRepeat(op, choices, parent, oldParent, range);
    }
    const { last } = op.source;
    const revision = this.under.has(last) ? this.working.digest(last) : op.source.revision;
    const recorded = await this.ask(
      this.port.recordRepeat({ parent: parent.state, oldParent, op, revision, inserted: carried })
    );
    if (recorded.status === 'refused') return this.foldStored(op, choices, parent, recorded.code);
    const outcome = await this.step(parent.state, recorded.op, choices);
    return { op: recorded.op, choices, outcome, carried };
  }

  /**
   * A Repeat folded as it is stored: the op the file keeps when the walk does
   * not record it again, so the engine's answer is its replay's. Recorded on
   * the old parent, it breaks on a new one, with the walk's `reason` for the
   * review; on a parent that lands as it did — below an Import CP — it may
   * still land, and is judged as any step that lands.
   */
  private async foldStored(
    op: FoldRepeatOp,
    choices: FoldChoices | undefined,
    parent: Parent<S, G>,
    reason?: string
  ): Promise<Folded<S, G>> {
    const outcome = await this.step(parent.state, op, choices);
    const carried = parent.decided.carried;
    return { op, choices, outcome, carried, ...(reason !== undefined ? { reason } : {}) };
  }

  private async rebuildRepeat(
    op: FoldRepeatOp,
    choices: FoldChoices | undefined,
    parent: Parent<S, G>,
    oldParent: S,
    range: readonly FoldStepNode[]
  ): Promise<Folded<S, G>> {
    const steps: FoldRebaseRebuildRepeatInput<S, G>['steps'][number][] = [];
    for (const { id, parent: from } of range) {
      const step = this.working.node(id);
      const before = this.stateOf(from);
      const after = this.stateOf(id);
      if (!step?.op || before === null || after === null) {
        return this.foldStored(op, choices, parent, 'repeat_state_unavailable');
      }
      steps.push({ id, before, after, op: step.op, choices: step.choices });
    }
    const { first, last } = op.source;
    const rebuilt = await this.ask(
      this.port.rebuildRepeat({
        parent: parent.state,
        parentNode: this.working.node(parent.id) ?? null,
        saved: op,
        source: { first, last, revision: this.working.digest(last) },
        steps,
        baseline: range[0]?.parent ?? null,
        oldParent,
        inserted: parent.decided.carried,
        parentPlaced: parent.decided.placed,
      })
    );
    if (rebuilt.status === 'refused') return this.foldStored(op, choices, parent, rebuilt.code);
    const outcome = await this.step(parent.state, rebuilt.op, choices);
    const carried = rebuilt.carried ?? parent.decided.carried;
    return { op: rebuilt.op, choices, outcome, carried, rebuilt: true };
  }

  /** Whether a step that landed folds as it did; `unchecked` when it had not landed before. */
  private async compare(
    old: FoldNodeReplay<S> | undefined,
    parent: Parent<S, G>,
    now: { state: S; fingerprint: FoldStateFingerprint },
    carried: readonly G[]
  ): Promise<FoldRebaseComparison> {
    if (old?.state == null || old.fingerprint === null) {
      return { outcome: 'unchecked', placed: false, code: 'no_old_state' };
    }
    return this.ask(
      this.port.compare({
        oldParent: parent.old,
        old: old.state,
        oldFingerprint: old.fingerprint,
        newParent: parent.state,
        now: now.state,
        nowFingerprint: now.fingerprint,
        inserted: carried,
        parentPlaced: parent.decided.placed,
      })
    );
  }

  private decide(id: string, decided: Decided<S, G>): void {
    this.decided.set(id, decided);
    this.replays.set(id, decided.replay);
  }

  /** A state a rebuilt range folds from or lands: old above X, X's own, new under it. */
  private stateOf(id: string | null): S | null {
    if (id === null) return this.input.old.sheet.state;
    if (this.under.has(id)) return this.decided.get(id)?.replay.state ?? null;
    return this.replays.get(id)?.state ?? null;
  }

  private step(parent: S, op: FoldOp, choices: FoldChoices | undefined) {
    return this.landed(this.port.step(parent, request(op, choices)));
  }

  /** An engine answer, its state owned the moment it lands. */
  private async landed(call: Promise<FoldEngineOutcome<S>>): Promise<FoldEngineOutcome<S>> {
    const outcome = await call;
    if (outcome.landed) this.owned.push(outcome.state);
    this.live();
    return outcome;
  }

  private async ask<T>(call: Promise<T>): Promise<T> {
    const value = await call;
    this.live();
    return value;
  }

  private live(): void {
    if (!this.input.current()) throw new RebaseStopped();
  }
}

/**
 * The document as the walk has decided it so far: X in, and every step it
 * has decided with its final op, choices and expect. Path digests and
 * returns read every step above a step as it will be written.
 */
class WorkingDocument {
  private readonly byId: Map<string, FoldStepNode>;
  private written: FoldSequenceDocument | null;

  constructor(private readonly base: FoldSequenceDocument) {
    this.byId = new Map(base.steps.map((node) => [node.id, node]));
    this.written = base;
  }

  node(id: string): FoldStepNode | undefined {
    return this.byId.get(id);
  }

  /** Replace a step, keeping its place in the steps. */
  write(step: FoldStep): void {
    this.byId.set(step.id, step);
    this.written = null;
  }

  document(): FoldSequenceDocument {
    this.written ??= { ...this.base, steps: [...this.byId.values()] };
    return this.written;
  }

  /** The `fh1` of a step the document holds: the walk asks of no other. */
  digest(id: string): FoldPathDigest {
    const digest = foldNodeDigest(this.document(), id);
    if (digest === null) {
      throw new Error(`The refold asked for the path of ${id}, which it does not hold`);
    }
    return digest;
  }
}

function request(
  op: FoldOp,
  choices: FoldChoices | undefined
): { op: FoldOp; choices?: FoldChoices } {
  return choices ? { op, choices } : { op };
}

/** The re-pin of a step folded with another op, choices or expect than it stores; null for none. */
function repinOf(
  node: FoldStep,
  op: FoldOp,
  choices: FoldChoices | undefined,
  expect: string | undefined
): FoldStepRepin | null {
  return canonicalJson(op) !== canonicalJson(node.op) ||
    canonicalJson(choices) !== canonicalJson(node.choices) ||
    expect !== node.expect
    ? { expected: node.op, op, choices, expect }
    : null;
}

/**
 * The path the reader follows once the insert puts its cursor on X, by the
 * reader's own rule: every step down to X active, then each step's active
 * child. Its steps under X fold first, and are the steps the report calls on
 * the path.
 */
function pathThrough(
  document: FoldSequenceDocument,
  activeChild: FoldActiveChildren,
  id: string
): FoldStepNode[] {
  const reader = { ...initialFoldReaderState(document.id), activeChild };
  return foldReaderActivePath(document, withFoldCursor(reader, document, id));
}

/**
 * A step that folded before the insert and does not now: what the question
 * speaks of, and what Insert anyway deletes (D9). One broken before is left
 * as it is: the insert did not break it.
 */
function newlyBroken<S>(node: FoldRebaseNode<S>): boolean {
  return node.outcome === 'broken' && (node.before === 'ok' || node.before === 'changed');
}

/**
 * A step that folded before the insert and lands now, but could not be
 * checked: the review names it (D8). While only precreases went in it never
 * asked alone — X was placed, and only a step under one that differed was
 * measured from its parent, where the crease check has its limit. A step
 * that had not landed before has nothing to be checked against, and is not
 * named.
 */
function newlyUnchecked<S>(node: FoldRebaseNode<S>): boolean {
  return node.outcome === 'unchecked' && (node.before === 'ok' || node.before === 'changed');
}

function rebaseReport<S>(
  tree: FoldStepTree,
  path: readonly FoldStepNode[],
  nodes: ReadonlyMap<string, FoldRebaseNode<S>>
): FoldRebaseReport {
  // The path's steps under X: every one the walk decided.
  const later = path.filter((step) => nodes.has(step.id));
  const onPath = new Set(later.map((step) => step.id));
  let broken: FoldRebaseReport['path']['broken'] = null;
  let stopsAt: string | null = null;
  let interrupted = false;
  const differs: string[] = [];
  const unchecked: string[] = [];
  for (const step of later) {
    const node = nodes.get(step.id);
    if (!node) continue;
    if (node.outcome === 'differs') differs.push(node.id);
    if (newlyUnchecked(node)) unchecked.push(node.id);
    if (broken === null && newlyBroken(node)) broken = { id: node.id, code: node.code ?? '' };
    if (node.outcome === 'broken' || node.outcome === 'inherited') interrupted = true;
    else if (!interrupted && stopsAt === null && step.op?.kind === 'cp-jump') stopsAt = node.id;
  }

  // A branch: a child of a path step that is not on the path, with everything under it.
  let brokenBranches = 0;
  let differsBranches = 0;
  let uncheckedBranches = 0;
  for (const step of later) {
    for (const child of childrenOf(tree, step.id)) {
      if (onPath.has(child.id)) continue;
      const branch = [...subtreeIds(tree, child.id)].flatMap((id) => nodes.get(id) ?? []);
      if (branch.some(newlyBroken)) brokenBranches += 1;
      if (branch.some((node) => node.outcome === 'differs')) differsBranches += 1;
      if (branch.some(newlyUnchecked)) uncheckedBranches += 1;
    }
  }
  return {
    path: { broken, differs, unchecked, stopsAt },
    offPath: { brokenBranches, differsBranches, uncheckedBranches },
    total: nodes.size,
  };
}
