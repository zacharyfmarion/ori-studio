/**
 * A saved Repeat rebuilt from its source steps once an inserted step lies in
 * its range (`implementation-plans/fold-insert-step.md`, D4: it repeats the
 * new step too). The Repeat is prepared again, as Update from source steps
 * prepares it, over the range as it is now; the caller builds that request
 * from the walk's states, X's among them.
 *
 * Where the preparation asks which of several landings a mirrored step means,
 * the one that folds as the saved entry for that source step did is taken
 * (`compare`, the caller's "folds as it did"); none or several, and the
 * Repeat is refused (`repeat_choice`): the choice is the author's to make.
 *
 * A search (`engine/foldSearch.ts`), as {@link prepareRepeatSearch} is: it
 * yields between engine calls, and releases every trial state it folds
 * however it ends. Out of time it is refused as too long (`repeat_limit`), as
 * the preparation is; a cancel it lets through.
 *
 * Pure orchestration over the engine's calls: no React, no store.
 */
import { applyIsometry } from '../canvas/foldCanvasGeometry';
import type { FoldModelLine, FoldRepeatOp } from '../document/foldSequenceDocument';
import type { FoldEngineCalls } from '../engine/foldEngineCalls';
import type { FoldEngineCompoundCalls } from '../engine/foldEngineCompoundCalls';
import { FoldSearchStopped, type FoldSearch } from '../engine/foldSearch';
import { reflection, RepeatFailure, type RepeatSegment } from './repeatGeometry';
import { prepareRepeatSearch, type RepeatPrepared, type RepeatRequest } from './repeatPreparation';
import { foldRepeatEntriesSearch, foldRepeatEntry } from './repeatRecord';

export interface RepeatRebuildInput {
  /**
   * The preparation's request over the range as it is now: `parent`, `source`
   * (first, last, the new revision), `steps` (X among them), `axis` (the
   * saved one), `baseline` (the parent of first) and `eye`.
   */
  request: RepeatRequest;
  /** The Repeat as it was saved: its entries name the paper before the insert. */
  saved: FoldRepeatOp;
  /** The state it folded from before the insert: the one its saved pins name. */
  oldParent: number;
  /** The inserted creases its parent carries, in sheet coordinates. */
  inserted: readonly RepeatSegment[];
}
/** Whether a step folded from `now.parent` to `now.result` as it did from `old.parent` to `old.result`. */
export type RepeatCandidateCompare = (
  old: { parent: number; result: number },
  now: { parent: number; result: number }
) => boolean;
export type RepeatRebuilt =
  /** `carried`: the inserted creases and their mirrors, what the Repeat's children carry. */
  | { status: 'rebuilt'; op: FoldRepeatOp; carried: readonly RepeatSegment[] }
  | { status: 'refused'; code: string; step?: number };

/**
 * The inserted creases a Repeat across `axis` carries on to its children:
 * the creases themselves, then their mirrors, which its entry for the
 * inserted step makes. What a rebuilt Repeat's result carries, and what the
 * comparison of a candidate under it is told was inserted. Throws
 * `RepeatFailure` (`repeat_axis`) for an axis that is no line.
 */
export function repeatCarried(
  axis: FoldModelLine,
  inserted: readonly RepeatSegment[]
): RepeatSegment[] {
  const mirror = reflection(axis);
  const reflected = inserted.map((segment): RepeatSegment => ({
    a: applyIsometry(mirror, segment.a),
    b: applyIsometry(mirror, segment.b),
  }));
  return [...inserted, ...reflected];
}

/**
 * The saved Repeat prepared again over its range as it is now. A choice the
 * preparation asks is answered by the candidate that folds as the saved entry
 * did, and the preparation run again with it: at most once per source step.
 */
export function* rebuildSavedRepeatSearch(
  engine: FoldEngineCalls & FoldEngineCompoundCalls,
  input: RepeatRebuildInput,
  compare: RepeatCandidateCompare
): FoldSearch<RepeatRebuilt> {
  let carried: RepeatSegment[];
  try {
    carried = repeatCarried(input.saved.axis, input.inserted);
  } catch (error) {
    if (error instanceof RepeatFailure) return { status: 'refused', code: error.code };
    throw error;
  }
  const { request } = input;
  const selections: Record<number, string> = { ...request.selections };
  for (let round = 0; ; round += 1) {
    const prepared = yield* prepareRepeatSearch(engine, {
      ...request,
      selections: { ...selections },
    });
    if (prepared.status === 'ready') return { status: 'rebuilt', op: prepared.op, carried };
    if (prepared.status === 'blocked')
      return { status: 'refused', code: prepared.code, step: prepared.step };
    const unresolved = { status: 'refused', code: 'repeat_choice', step: prepared.step } as const;
    // A choice asked again where one was taken would only ask it again.
    if (round >= request.steps.length || selections[prepared.step] !== undefined) return unresolved;
    let chosen: string | null;
    try {
      chosen = yield* foldingAsSaved(engine, input, prepared, compare);
    } catch (error) {
      if (error instanceof FoldSearchStopped && error.reason === 'budget')
        return { status: 'refused', code: 'repeat_limit', step: prepared.step };
      throw error;
    }
    if (chosen === null) return unresolved;
    selections[prepared.step] = chosen;
  }
}

/**
 * The fingerprint of the one candidate at `choice` that folds as the saved
 * entry for its source step did, or null where none does, more than one does,
 * or no one saved entry is that step's (an inserted step has none).
 *
 * The saved entry is read between the states it was folded between before
 * the insert (the saved entries folded again on the old parent); each
 * candidate between the state the preparation's prefix lands now and the
 * state the candidate lands there. A candidate counts only where it lands the
 * fingerprint the preparation recorded for it, so the one taken is the one
 * compared.
 */
function* foldingAsSaved(
  engine: FoldEngineCalls,
  input: RepeatRebuildInput,
  choice: Extract<RepeatPrepared, { status: 'choice' }>,
  compare: RepeatCandidateCompare
): FoldSearch<string | null> {
  const { request, saved, oldParent } = input;
  const id = request.steps[choice.step]?.id;
  const entries = saved.steps.flatMap((entry, j) => (entry.sourceStep === id ? [j] : []));
  if (id === undefined || entries.length !== 1) return null;
  const j = entries[0]!;
  const owned: number[] = [];
  try {
    // Entry by entry, a yield before each fold, as before each candidate below.
    const before = yield* foldRepeatEntriesSearch(engine, oldParent, saved.steps.slice(0, j + 1));
    owned.push(...before.states);
    if (before.refused) return null;
    const old = { parent: j === 0 ? oldParent : before.states[j - 1]!, result: before.states[j]! };
    const prefix = yield* foldRepeatEntriesSearch(engine, request.parent, choice.prefix.steps);
    owned.push(...prefix.states);
    if (prefix.refused) return null;
    const states = [request.parent, ...prefix.states];
    const from = states[states.length - 1]!;
    const matching: string[] = [];
    for (const candidate of choice.candidates) {
      yield;
      const landed = foldRepeatEntry(engine, states, candidate);
      if (landed.status !== 'ok') continue;
      owned.push(landed.state);
      if (
        landed.fingerprint === candidate.expect &&
        compare(old, { parent: from, result: landed.state })
      )
        matching.push(candidate.expect);
    }
    return matching.length === 1 ? matching[0]! : null;
  } finally {
    engine.release(owned);
  }
}
