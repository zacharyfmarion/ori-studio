import { useMemo } from 'react';
import { useKeptAtCommit } from '../../hooks/useKeptAtCommit';
import {
  foldStepLandsAtTurnView,
  type FoldPaper,
  type FoldSequenceDocument,
} from '../document/foldSequenceDocument';
import type { FoldRebaseNode } from '../document/foldRebase';
import { foldedLineOf, squashPocketsOf } from '../engine/foldEngineCompoundWire';
import type { FoldEngineStateHandle } from '../engine/foldEnginePort';
import type { FoldEngineOp, FoldReport } from '../engine/foldEngineWire';
import type { FoldCommitPlacement } from '../insert/foldInsertPlacement';
import { useFoldInsert, type FoldInsertBinding } from '../insert/useFoldInsert';
import { useFoldSessionState } from '../session/useFoldSession';
import {
  sameFoldState,
  type FoldPendingStep,
  type FoldSessionProgress,
} from '../session/foldSessionState';
import type { FoldSentenceStep } from '../stepSentence';
import { foldNodeSentenceStep, foldSentenceStepOf, repeatEarlierOf } from './foldSentenceStep';
import type { FoldPathEntry } from './foldSequencePath';
import type { FoldStateFrame } from './foldStateFrame';
import { useFoldPath } from './useFoldPath';
import { useFoldPlacedSides, useFoldStateFrames } from './useFoldStateFrames';

/** The step a tool is folding, as the sequence chrome shows it. */
export interface FoldSequencePending {
  /** Landed and ready to commit, or refused; a step still folding or failed is not shown. */
  status: 'landed' | 'refused';
  op: FoldEngineOp;
  words: FoldSentenceStep;
  /** Its state, while landed. */
  state: FoldEngineStateHandle | null;
  frame: FoldStateFrame | null;
  report: FoldReport | null;
  /**
   * Where committing it puts it (`foldCommitPlacement`): after the path's tip,
   * in before the next step on the path, or on a new branch. Null for a step
   * rebuilt in place — an unfold's, a repeat's — which starts nothing.
   */
  placement: FoldCommitPlacement | null;
}

/** The sequence on screen as the strip, the Step pane and the Diagram's From Fold… read it. */
export interface FoldSequenceView {
  /** The shown sequence, or the blank square before the first edit. */
  document: FoldSequenceDocument;
  /** There is a sequence in the project: the blank square is not one. */
  exists: boolean;
  paper: FoldPaper;
  readOnly: boolean;
  /** The sheet and the active path. */
  entries: readonly FoldPathEntry[];
  /** Each entry's state, once landed; aligned with `entries`. */
  frames: readonly (FoldStateFrame | null)[];
  /** Each entry's words; aligned with `entries` (the sheet's is unused). */
  words: readonly FoldSentenceStep[];
  /** The step on screen, by entry index. */
  cursor: number;
  /** Where a commit goes, the Insert | New branch row and an insert under way (`useFoldInsert`). */
  insert: FoldInsertBinding;
  /**
   * While an insert is under way (`insert.busy`): the steps its refold has
   * folded again so far, by id, each with the state it landed at and what it
   * came out as — every later step on the path is shown from here, and as
   * still folding until its node arrives. Null while no insert runs.
   */
  refolded: ReadonlyMap<string, FoldRebaseNode<FoldEngineStateHandle>> | null;
  pending: FoldSequencePending | null;
  progress: FoldSessionProgress;
  /** The replay stopped short, and a retry is offered. */
  failed: boolean;
}

/** An insert under way that has folded nothing again yet: it waits for the replay, or lands its step. */
const NOTHING_REFOLDED: ReadonlyMap<string, FoldRebaseNode<FoldEngineStateHandle>> = new Map();

/**
 * The shown sequence, its active path, each step's picture and words, and the
 * step a tool is folding (plan D14). Every Fold surface that lists steps reads
 * this, so a step is numbered, pictured and worded alike wherever it appears.
 */
export function useFoldSequenceView(): FoldSequenceView {
  const { sequence, document, entries, cursor } = useFoldPath();
  const readOnly = useFoldSessionState((snapshot) => snapshot.readOnly);
  const pendingStep = useAnsweredPendingStep(useFoldSessionState((snapshot) => snapshot.pending));
  const insert = useFoldInsert();
  const { placement } = insert;
  const refolded = insert.busy
    ? insert.insert.status === 'idle'
      ? NOTHING_REFOLDED
      : insert.insert.nodes
    : null;
  const progress = useFoldSessionState((snapshot) => snapshot.progress);
  const failed = useFoldSessionState((snapshot) => snapshot.error !== null);
  const pendingState = pendingStep.status === 'landed' ? pendingStep.state : null;
  const states = useMemo(
    () => [...entries.map((entry) => entry.session.state), pendingState],
    [entries, pendingState]
  );
  const allFrames = useFoldStateFrames(states);
  const frames = useMemo(() => allFrames.slice(0, entries.length), [allFrames, entries.length]);
  const pendingFrame = allFrames[entries.length] ?? null;
  // The 3D states' faces as their pictures show them: what a 3D step's letter is said by. A state a 3D turn
  // landed is pictured at the turn view (L28). The pending state's are read by no step: it is no step's parent.
  const atTurnView = useMemo(
    () => entries.map((entry) => foldStepLandsAtTurnView(entry.node)),
    [entries]
  );
  const sides = useFoldPlacedSides(states, atTurnView);

  const words = useMemo(
    () =>
      entries.map((entry, index): FoldSentenceStep =>
        entry.node
          ? foldNodeSentenceStep(entry.node, {
              returnStep:
                entry.node.op?.kind === 'unfold-to'
                  ? entries.find(
                      (e) => entry.node?.op?.kind === 'unfold-to' && e.id === entry.node.op.target
                    )?.number
                  : null,
              repeatEarlier: repeatEarlierOf(entry.node.op, entry.node.parent, entries),
              parent: frames[index - 1] ?? null,
              child: frames[index] ?? null,
              report: foldedLineOf(entry.session),
              pockets: squashPocketsOf(entry.session),
              spatial: entry.session.spatial ?? null,
              placedParent: sides[index - 1] ?? null,
            })
          : { op: 'unknown' }
      ),
    [entries, frames, sides]
  );

  const pending = useMemo((): FoldSequencePending | null => {
    if (pendingStep.status !== 'landed' && pendingStep.status !== 'refused') return null;
    const op = pendingStep.request.op;
    const report = pendingStep.status === 'landed' ? pendingStep.report : null;
    const folded = pendingStep.status === 'landed' ? foldedLineOf(pendingStep) : null;
    const pockets = pendingStep.status === 'landed' ? squashPocketsOf(pendingStep) : null;
    return {
      status: pendingStep.status,
      op,
      words: foldSentenceStepOf(op, {
        returnStep:
          op.kind === 'unfold-to' ? entries.find((e) => e.id === op.target)?.number : null,
        // A repeat is added after the step on screen, wherever its range ends.
        repeatEarlier: repeatEarlierOf(op, entries[cursor]?.id ?? null, entries),
        parent: frames[cursor] ?? null,
        child: pendingFrame,
        report: folded,
        pockets,
        spatial: pendingStep.status === 'landed' ? (pendingStep.spatial ?? null) : null,
        placedParent: sides[cursor] ?? null,
      }),
      state: pendingStep.status === 'landed' ? pendingStep.state : null,
      frame: pendingFrame,
      report,
      // Where a commit goes, as the window and the Step pane say it (`useFoldInsert`).
      placement: placementOf(placement.placement),
    };
  }, [pendingStep, frames, sides, cursor, pendingFrame, entries, placement]);

  return {
    document,
    exists: sequence !== null,
    paper: document.paper,
    readOnly,
    entries,
    frames,
    words,
    cursor,
    insert,
    refolded,
    pending,
    progress,
    failed,
  };
}

/** A commit's placement as the pending step carries it: a rebuild replaces its step, and goes nowhere new. */
function placementOf(placement: FoldCommitPlacement): FoldCommitPlacement | null {
  return placement === 'replace' ? null : placement;
}

type AnsweredPendingStep = Extract<FoldPendingStep, { status: 'landed' | 'refused' }>;

/**
 * The session's pending step, or — while the next is folding from the same
 * state, a new seed's or another order's — the last one answered: the
 * strip's card, the sentence over the canvas and the Step pane's pending
 * fold stay as they were until the new one lands, rather than going and
 * coming back under the folder's click. Let go the moment nothing is folding.
 */
export function useAnsweredPendingStep(pending: FoldPendingStep): FoldPendingStep {
  const settled = pending.status === 'landed' || pending.status === 'refused' ? pending : null;
  // Kept as of the last commit; the frame that brings a new answer shows it, as the pending step itself.
  const answered = useKeptAtCommit<AnsweredPendingStep>(
    (last) => settled ?? (pending.status === 'working' ? last : null)
  );
  return pending.status === 'working' && answered && sameFoldState(answered.parent, pending.parent)
    ? answered
    : pending;
}
