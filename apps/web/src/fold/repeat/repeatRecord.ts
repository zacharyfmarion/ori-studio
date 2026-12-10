/**
 * A saved Repeat's pins recorded again on paper that now holds an inserted
 * step (`implementation-plans/fold-insert-step.md`, "Repeat steps: re-pinning
 * and the headless rebuild"). A Repeat replays only on the paper it was made
 * on: its `parentState` and each entry's `expect` are the fingerprints of the
 * states it landed (`repeatExecution.ts`), and a precrease inserted above it
 * changes every one of them, though each entry folds as it did.
 *
 * {@link recordRepeat} folds the entries again on the new parent, as the
 * Repeat's execution folds them, and records what each lands:
 *
 * - an entry's stored points are re-seated first, by the caller's rule,
 *   against the two states the entry was folded between before the insert
 *   and the state it folds from now; the old states come from folding the
 *   saved entries again on the old parent;
 * - a nested Repeat is recorded again the same way, its points as they are;
 * - an unfold entry's source names the states it now unfolds between.
 *
 * Every state it lands is released, however it ends. The caller folds the
 * recorded op once more to land it, as a replay does, so each entry folds
 * twice; that costs only time.
 *
 * Pure orchestration over the engine's calls: no React, no store.
 */
import type { FoldStateFingerprint } from '../document/foldDigest';
import { foldReturnHistory } from '../document/foldReturn';
import type {
  FoldChoices,
  FoldOp,
  FoldRepeatEntry,
  FoldRepeatOp,
} from '../document/foldSequenceDocument';
import type { FoldEngineCalls } from '../engine/foldEngineCalls';
import type { RepeatSegment } from './repeatGeometry';

/** What re-seating one entry is asked: its op, the inserted creases, and the states around it. */
export interface RepeatEntryReseat {
  op: FoldOp;
  choices?: FoldChoices;
  inserted: readonly RepeatSegment[];
  /** The state the entry was folded from before the insert. */
  oldParent: number;
  /** The state it landed then. */
  oldResult: number;
  /** The state it folds from now. */
  newParent: number;
}
/** How an entry's stored points are re-seated: the op and choices it folds with now. */
export type RepeatReseat = (input: RepeatEntryReseat) => { op: FoldOp; choices?: FoldChoices };
export interface RepeatRecordInput {
  /** The state the Repeat folds from now. */
  parent: number;
  /** The state it folded from before the insert: the one its saved pins name. */
  oldParent: number;
  op: FoldRepeatOp;
  /** Its source's revision now: the path digest of its last source step. */
  revision: string;
  /** The inserted creases its parent carries, in sheet coordinates. */
  inserted: readonly RepeatSegment[];
}
export type RepeatRecorded =
  | { status: 'recorded'; op: FoldRepeatOp }
  /** The entry at `at` no longer folds: the engine's code, or Repeat's own. */
  | { status: 'refused'; code: string; at: number };

/** One entry landed, or the code it was refused with. */
export type RepeatEntryLanded =
  | { status: 'ok'; state: number; fingerprint: FoldStateFingerprint }
  | { status: 'refused'; code: string };

/**
 * One entry folded on the last of `states` (the Repeat's parent, then each
 * state an entry before it landed) as the Repeat's execution folds it
 * (`repeatExecution.ts`): an unfold entry returns to the state it names, its
 * creases rebuilt from there on (`foldReturnHistory`); any other entry, a
 * nested Repeat with its own pins among them, folds through `engine.step`.
 * The caller owns the state it lands.
 */
export function foldRepeatEntry(
  engine: FoldEngineCalls,
  states: readonly number[],
  entry: FoldRepeatEntry
): RepeatEntryLanded {
  const current = states[states.length - 1]!;
  const to = entry.returnTo;
  if (entry.op.kind === 'unfold-to' && !(Number.isInteger(to) && to! >= 0 && to! < states.length))
    // A return to a state the Repeat has not reached: what the execution refuses it with.
    return { status: 'refused', code: 'repeat_limit' };
  const landed =
    entry.op.kind === 'unfold-to'
      ? engine.returnTo(current, states[to!]!, foldReturnHistory(states, to!))
      : engine.step(current, entry.op, entry.choices);
  return landed.status === 'ok'
    ? { status: 'ok', state: landed.state, fingerprint: landed.fingerprint }
    : { status: 'refused', code: landed.refusal.code };
}

/** The states a Repeat's entries landed, in order, and where they stopped, if they did. */
export interface RepeatEntriesFolded {
  /** Each state an entry landed, in entry order: the caller's to release, however they ended. */
  states: number[];
  /** The first entry that did not land, and the code it was refused with; null when all landed. */
  refused: { code: string; at: number } | null;
}

/**
 * A Repeat's entries folded in turn from `parent` (`foldRepeatEntry`), a
 * nested Repeat's with its saved pins: the states the Repeat passed through,
 * as it stood. Stops at the first entry that is refused. Should the engine
 * throw, the states landed so far are released before it rethrows.
 */
export function foldRepeatEntries(
  engine: FoldEngineCalls,
  parent: number,
  entries: readonly FoldRepeatEntry[]
): RepeatEntriesFolded {
  const states: number[] = [];
  try {
    for (const [at, entry] of entries.entries()) {
      const landed = foldRepeatEntry(engine, [parent, ...states], entry);
      if (landed.status !== 'ok') return { states, refused: { code: landed.code, at } };
      states.push(landed.state);
    }
    return { states, refused: null };
  } catch (error) {
    engine.release(states);
    throw error;
  }
}

/**
 * A saved Repeat's pins recorded again on `parent`: its `parentState`, its
 * source's `revision`, and each entry as it folds there (re-seated, nested
 * Repeats recorded again, unfold sources named anew) with the fingerprint it
 * lands as its `expect`. Its axis, side, source steps and returns are kept.
 *
 * With no inserted creases there is nothing to re-seat, so the old states are
 * not folded at all, as the walk re-seats no step then either. Every state
 * this folds is released, in every path.
 */
export function recordRepeat(
  engine: FoldEngineCalls,
  input: RepeatRecordInput,
  reseat: RepeatReseat
): RepeatRecorded {
  const owned: number[] = [];
  try {
    return recordOn(
      engine,
      { state: input.parent, fingerprint: engine.fingerprint(input.parent) },
      input.op,
      input.revision,
      owned,
      input.inserted.length
        ? { oldParent: input.oldParent, inserted: input.inserted, reseat }
        : null
    );
  } finally {
    engine.release(owned);
  }
}

/** What re-seating a Repeat's entries needs; null for a Repeat whose points stay as they are. */
interface Reseating {
  oldParent: number;
  inserted: readonly RepeatSegment[];
  reseat: RepeatReseat;
}

/**
 * `op` recorded again on `parent`, every state it lands added to `owned`. A
 * nested Repeat is recorded by the same rule, without re-seating, under its
 * own revision: its source is a range of its own.
 */
function recordOn(
  engine: FoldEngineCalls,
  parent: { state: number; fingerprint: FoldStateFingerprint },
  op: FoldRepeatOp,
  revision: string,
  owned: number[],
  reseating: Reseating | null
): RepeatRecorded {
  // The states the entries were folded between before the insert, each one's result by its index.
  let old: readonly number[] = [];
  if (reseating) {
    const folded = foldRepeatEntries(engine, reseating.oldParent, op.steps);
    owned.push(...folded.states);
    if (folded.refused) return { status: 'refused', ...folded.refused };
    old = folded.states;
  }
  const states = [parent.state];
  const prints = [parent.fingerprint];
  const steps: FoldRepeatEntry[] = [];
  for (const [at, entry] of op.steps.entries()) {
    const current = { state: states[at]!, fingerprint: prints[at]! };
    let folded = entry;
    if (entry.op.kind === 'repeat') {
      const nested = recordOn(engine, current, entry.op, entry.op.source.revision, owned, null);
      if (nested.status !== 'recorded') return { status: 'refused', code: nested.code, at };
      folded = { ...entry, op: nested.op };
    } else if (entry.op.kind !== 'unfold-to' && reseating) {
      // An unfold entry stores no points: it names a state by its index.
      const seated = reseating.reseat({
        op: entry.op,
        ...(entry.choices ? { choices: entry.choices } : {}),
        inserted: reseating.inserted,
        oldParent: at === 0 ? reseating.oldParent : old[at - 1]!,
        oldResult: old[at]!,
        newParent: current.state,
      });
      folded = withStep(entry, seated.op, seated.choices);
    }
    const landed = foldRepeatEntry(engine, states, folded);
    if (landed.status !== 'ok') return { status: 'refused', code: landed.code, at };
    owned.push(landed.state);
    if (folded.op.kind === 'unfold-to')
      // As the preparation names them: the source's revision, the state it unfolds, and its target.
      folded = {
        ...folded,
        op: {
          ...folded.op,
          source: {
            path: revision,
            state: current.fingerprint,
            targetState: prints[folded.returnTo!]!,
          },
        },
      };
    steps.push({ ...folded, expect: landed.fingerprint });
    states.push(landed.state);
    prints.push(landed.fingerprint);
  }
  return {
    status: 'recorded',
    op: { ...op, parentState: parent.fingerprint, source: { ...op.source, revision }, steps },
  };
}

/** `entry` folding `op` with `choices`: choices left out where there are none, as a document writes them. */
function withStep(
  entry: FoldRepeatEntry,
  op: FoldOp,
  choices: FoldChoices | undefined
): FoldRepeatEntry {
  const { choices: _saved, ...kept } = entry;
  return { ...kept, op, ...(choices ? { choices } : {}) };
}
