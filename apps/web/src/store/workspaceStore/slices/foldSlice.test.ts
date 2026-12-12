import { beforeEach, describe, expect, it } from 'vitest';
import { initialFoldReaderState, withFoldCursor } from '../../../fold/document/foldReaderState';
import { step, valleyAt, writtenSequence } from '../../../fold/document/foldSequence.fixtures';
import {
  FOLD_SEQUENCE_FORMAT_VERSION,
  isLockedStep,
  regularPolygonShape,
  type FoldMark,
  type FoldOp,
} from '../../../fold/document/foldSequenceDocument';
import { readFoldSequences, writeFoldSequences } from '../../../fold/document/foldSequenceFile';
import type {
  FoldInsertDraft,
  FoldStepDraft,
  FoldStepRepin,
} from '../../../fold/document/foldSequenceEdits';
import { selectWorkspaceCapabilities } from '../capabilities';
import { useWorkspaceStore } from '../store';

/** The Fold slice through the store's entry points (plan D6, D7). */
const state = () => useWorkspaceStore.getState();
const shown = () => state().foldSequences[0]!.document;
const stepIds = () => shown().steps.map((node) => node.id);
const cursor = () => state().foldReader?.cursor;

const valley = (parent: string | null, y = 0.5): FoldStepDraft => ({ parent, op: valleyAt(y) });

/** sheet → a → b, as the author folds it. */
function foldTwo() {
  const a = state().commitFoldStep(valley(null))!;
  const b = state().commitFoldStep(valley(a, 0.25))!;
  return { a, b };
}

/** A whole-line precrease: the one kind of step an insert puts in. */
const CREASE: FoldOp = {
  kind: 'precrease',
  line: {
    via: 'free',
    through: [
      [0.5, 0],
      [0.5, 1],
    ],
  },
  direction: 'valley',
  moving: [0.75, 0.5],
  seed: { scope: 'all' },
};

/** X, the crease, between `after` and `before`, at the state its refold landed. */
const insertAfter = (after: string | null, before: string): FoldInsertDraft => ({
  after,
  before,
  op: CREASE,
  expect: 'fs1:inserted',
});

/** A valley at `y` as an insert's refold re-pins it: the same op, at a new state. */
const again = (y: number): FoldStepRepin => ({
  expected: valleyAt(y),
  op: valleyAt(y),
  choices: undefined,
  expect: `fs1:again-${y}`,
});

beforeEach(() => {
  useWorkspaceStore.setState(useWorkspaceStore.getInitialState(), true);
});

describe('the Fold slice', () => {
  it('creates the sequence with its first step, and undoing that step removes it again', () => {
    expect(state().foldSequences).toEqual([]);
    expect(state().foldReader).toBeNull();

    const a = state().commitFoldStep(valley(null))!;

    expect(stepIds()).toEqual([a]);
    expect(shown().paper.shape).toEqual({ kind: 'square' });
    expect(state().dirty).toBe(true);
    expect(state().foldHistory.past.map((entry) => entry.label)).toEqual(['Valley fold']);
    // The step just folded is the one on screen.
    expect(state().foldReader).toMatchObject({ sequenceId: shown().id, cursor: a });

    expect(state().undoFold()).toBe(true);
    expect(state().foldSequences).toEqual([]);
    expect(state().foldReader).toBeNull();

    // A redo moves the cursor to the step it restores.
    expect(state().redoFold()).toBe(true);
    expect(stepIds()).toEqual([a]);
    expect(cursor()).toBe(a);
    expect(state().redoFold()).toBe(false);
  });

  it('records nothing for an edit that changes nothing, and makes no sequence for one', () => {
    expect(state().commitFoldStep(valley('missing'))).toBeNull();
    expect(state().setFoldPaperShape({ kind: 'square' })).toBe(false);
    expect(state().setFoldStepSpread('missing', 'off')).toBe(false);
    expect(state().setFoldMarks(null, [])).toBe(false);
    expect(state().deleteFoldStep('missing')).toBe(false);
    expect(state().foldSequences).toEqual([]);
    expect(state().dirty).toBe(false);

    const { a } = foldTwo();
    const past = state().foldHistory.past.length;
    // Fold's default is no spread, so a step's first spread is the change; the same again is none.
    const spread = { kind: 'depth' as const, amount: 0.05, toward: 'down' as const };
    expect(state().setFoldStepSpread(a, spread)).toBe(true);
    expect(state().setFoldStepSpread(a, spread)).toBe(false);
    expect(state().foldHistory.past).toHaveLength(past + 1);
  });

  it('makes no branch: a step committed where one already follows records nothing (fold-insert-step D7)', () => {
    const { a, b } = foldTwo();
    const past = state().foldHistory.past.length;
    expect(state().commitFoldStep(valley(a, 0.75))).toBeNull();
    // Nor after the sheet of a sequence that has steps.
    expect(state().commitFoldStep(valley(null, 0.75))).toBeNull();
    // An undo, then a redo while a step folds from where the undo left the reader: the redo's step
    // is back after it, so the step that folded makes no branch beside it.
    state().undoFold();
    expect(cursor()).toBe(a);
    state().redoFold();
    expect(state().commitFoldStep(valley(a, 0.75))).toBeNull();

    expect(shown().steps.map((node) => [node.id, node.parent])).toEqual([
      [a, null],
      [b, a],
    ]);
    expect(state().foldHistory.past).toHaveLength(past);
    expect(cursor()).toBe(b);
    // At the tip, a step is appended as ever.
    const c = state().commitFoldStep(valley(b, 0.75))!;
    expect(state().foldReader).toMatchObject({ cursor: c });
  });

  it('treats where the reader is as neither history nor unsaved work', () => {
    const { a, b } = foldTwo();
    useWorkspaceStore.setState({ dirty: false });
    const past = state().foldHistory.past.length;

    expect(state().moveFoldCursor(a)).toBe(true);
    expect(state().moveFoldCursor(a)).toBe(false);
    expect(state().moveFoldCursor(null)).toBe(true);
    // A step the sequence does not hold cannot be put on screen.
    expect(state().moveFoldCursor('missing')).toBe(false);
    expect(cursor()).toBeNull();

    expect(state().dirty).toBe(false);
    expect(state().foldHistory.past).toHaveLength(past);
    expect(state().moveFoldCursor(b)).toBe(true);
  });

  it('deletes a step and what follows as one undo step, the cursor going to what survives', () => {
    const { a, b } = foldTwo();
    const c = state().commitFoldStep(valley(b, 0.1))!;
    state().moveFoldCursor(c);
    const past = state().foldHistory.past.length;

    expect(state().deleteFoldStep(b)).toBe(true);
    expect(stepIds()).toEqual([a]);
    expect(state().foldHistory.past).toHaveLength(past + 1);
    expect(state().foldHistory.past.at(-1)?.label).toBe('Delete step');
    expect(cursor()).toBe(a);

    // Undo brings both back and leaves the reader where it is.
    state().undoFold();
    expect(stepIds()).toEqual([a, b, c]);
    expect(cursor()).toBe(a);
    // Redoing the delete takes the cursor off the steps it removes again.
    state().moveFoldCursor(c);
    state().redoFold();
    expect(stepIds()).toEqual([a]);
    expect(cursor()).toBe(a);
  });

  it('moves the cursor off a step an undo takes away, to its parent', () => {
    const { a, b } = foldTwo();
    expect(cursor()).toBe(b);
    state().undoFold();
    expect(stepIds()).toEqual([a]);
    expect(cursor()).toBe(a);
    // And an active child that is gone is dropped.
    expect(state().foldReader?.activeChild).toEqual({ '': a });
  });

  it('makes one sitting at a step’s spread one undo step, until something else is recorded', () => {
    const { a, b } = foldTwo();
    const past = state().foldHistory.past.length;
    const amount = (value: number) => ({
      kind: 'depth' as const,
      amount: value,
      toward: 'down' as const,
    });

    for (const value of [0.03, 0.05, 0.08])
      state().setFoldStepSpread(a, amount(value), { session: 7 });
    expect(state().foldHistory.past).toHaveLength(past + 1);
    expect(shown().steps[0]).toMatchObject({ spread: amount(0.08) });

    state().undoFold();
    expect(shown().steps[0]).not.toHaveProperty('spread');
    // Another step, or another session, is an entry of its own.
    state().setFoldStepSpread(a, amount(0.04), { session: 7 });
    state().setFoldStepSpread(b, amount(0.06), { session: 7 });
    state().setFoldStepSpread(b, amount(0.09), { session: 8 });
    expect(state().foldHistory.past).toHaveLength(past + 3);
  });

  it('makes the steps of one batch one undo step, each moving the cursor on', () => {
    const { b } = foldTwo();
    const past = state().foldHistory.past.length;

    // A drop of three crease patterns: each step after the one before.
    const c = state().commitFoldStep(valley(b, 0.6), { batch: 41 })!;
    const d = state().commitFoldStep(valley(c, 0.7), { batch: 41 })!;
    const e = state().commitFoldStep(valley(d, 0.8), { batch: 41 })!;
    expect(cursor()).toBe(e);
    expect(state().foldHistory.past).toHaveLength(past + 1);
    expect(state().foldHistory.past.at(-1)?.label).toBe('Valley fold');

    // One undo takes the whole batch back, and one redo brings it again.
    expect(state().undoFold()).toBe(true);
    expect(stepIds()).not.toContain(c);
    expect(cursor()).toBe(b);
    expect(state().redoFold()).toBe(true);
    expect(stepIds()).toEqual(expect.arrayContaining([c, d, e]));

    // Another batch, or a step of none, is an entry of its own.
    const f = state().commitFoldStep(valley(e, 0.9), { batch: 42 })!;
    const g = state().commitFoldStep(valley(f, 0.95))!;
    state().commitFoldStep(valley(g, 0.1), { batch: 42 });
    expect(state().foldHistory.past).toHaveLength(past + 4);
  });

  it('starts a new undo step for a batch once something else was recorded between its steps', () => {
    const { b } = foldTwo();
    const past = state().foldHistory.past.length;
    const c = state().commitFoldStep(valley(b, 0.6), { batch: 9 })!;
    expect(state().setFoldSequenceTitle('Crane')).toBe(true);
    state().commitFoldStep(valley(c, 0.7), { batch: 9 });
    expect(state().foldHistory.past).toHaveLength(past + 3);
  });

  it('makes a drag of a step’s spread one undo step, and a toggle another', () => {
    const { a, b } = foldTwo();
    const past = state().foldHistory.past.length;
    const amount = (value: number) => ({
      kind: 'depth' as const,
      amount: value,
      toward: 'down' as const,
    });

    // A drag: every value it passes is one entry, landing on the last.
    for (const value of [0.03, 0.05, 0.08])
      state().setFoldStepSpread(b, amount(value), { session: 3 });
    expect(state().foldHistory.past).toHaveLength(past + 1);
    expect(shown().steps[1]).toMatchObject({ spread: amount(0.08) });
    // A toggle on the step before — its spread on, as Fold starts every step off — is an entry of its own,
    // and reaches the step no more than its own setting lets it.
    expect(state().setFoldStepSpread(a, amount(0.04))).toBe(true);
    expect(state().foldHistory.past).toHaveLength(past + 2);
    expect(shown().steps[1]).toMatchObject({ spread: amount(0.08) });
    expect(state().setFoldStepSpread(a, amount(0.04))).toBe(false);

    state().undoFold();
    expect(shown().steps[0]).not.toHaveProperty('spread');
    state().undoFold();
    expect(shown().steps[1]).not.toHaveProperty('spread');
    expect(state().foldHistory.past).toHaveLength(past);
  });

  it('marks a step or the sheet as one undo step each, and clears them', () => {
    const { a } = foldTwo();
    const mark: FoldMark = {
      id: 'fmark-1',
      from: [0, 0],
      to: [1, 0],
      divide: { mode: 'count', parts: 3 },
    };
    const another: FoldMark = {
      id: 'fmark-2',
      from: [0, 0],
      to: [0, 1],
      divide: { mode: 'count', parts: 2 },
    };
    const past = state().foldHistory.past.length;

    expect(state().setFoldMarks(null, [mark])).toBe(true);
    expect(state().setFoldMarks(a, [mark])).toBe(true);
    // A second mark on the same step, as the Divide line appends it, is an entry of its own.
    expect(state().setFoldMarks(a, [mark, another])).toBe(true);
    expect(state().foldHistory.past).toHaveLength(past + 3);
    expect(shown().sheetMarks).toEqual([mark]);
    expect(shown().steps[0]).toMatchObject({ marks: [mark, another] });

    // Clearing every mark made on a step is one entry, and one undo brings them all back.
    expect(state().setFoldMarks(a, [])).toBe(true);
    expect(state().foldHistory.past).toHaveLength(past + 4);
    expect(shown().steps[0]).not.toHaveProperty('marks');
    expect(state().undoFold()).toBe(true);
    expect(shown().steps[0]).toMatchObject({ marks: [mark, another] });
    expect(state().undoFold()).toBe(true);
    expect(shown().steps[0]).toMatchObject({ marks: [mark] });
  });

  it('changes the shape as one undo step that empties the steps, and the reader goes to the sheet', () => {
    foldTwo();
    const steps = shown().steps;
    const hexagon = regularPolygonShape(6)!;

    expect(state().setFoldPaperShape(hexagon)).toBe(true);
    expect(shown().paper.shape).toEqual(hexagon);
    expect(shown().steps).toEqual([]);
    expect(state().foldReader).toMatchObject({ cursor: null, activeChild: {} });

    state().undoFold();
    expect(shown().steps).toBe(steps);
    expect(shown().paper.shape).toEqual({ kind: 'square' });
  });

  it('turns the sheet over before the first step as one undo step, keeping the steps and the reader', () => {
    const { b } = foldTwo();
    const reader = state().foldReader;

    expect(state().setFoldStartSide('back')).toBe(true);
    expect(shown().paper.startSide).toBe('back');
    expect(stepIds()).toHaveLength(2);
    expect(state().foldReader).toBe(reader);
    expect(state().foldHistory.past.at(-1)?.label).toBe('Change start side');
    expect(state().setFoldStartSide('back')).toBe(false);

    state().undoFold();
    expect(shown().paper.startSide).toBe('front');
    expect(cursor()).toBe(b);
  });

  it('renames the sequence as one undo step, and the same name records nothing', () => {
    expect(state().setFoldSequenceTitle('Crane')).toBe(true);
    expect(shown().title).toBe('Crane');
    expect(state().setFoldSequenceTitle('Crane')).toBe(false);
    expect(state().foldHistory.past.map((entry) => entry.label)).toEqual(['Rename sequence']);
  });

  it('creates the sequence with a shape chosen before the first step', () => {
    const rectangle = { kind: 'rectangle', aspect: [1, 0.5] } as const;
    expect(state().setFoldPaperShape(rectangle)).toBe(true);
    expect(shown().paper.shape).toEqual(rectangle);
    expect(state().foldReader).toEqual(initialFoldReaderState(shown().id));
  });

  it('drops a step folded against sequences that have since been replaced', () => {
    const { b } = foldTwo();
    const loadId = state().foldLoadId;
    state().installFoldSequences(state().foldSequences, state().foldReader);

    expect(state().commitFoldStep(valley(b, 0.9), { loadId })).toBeNull();
    expect(state().setFoldStepSpread(stepIds()[0], 'off', { loadId })).toBe(false);
    expect(stepIds()).toHaveLength(2);
    expect(state().commitFoldStep(valley(b, 0.9), { loadId: state().foldLoadId })).not.toBeNull();
  });

  it('commits only a step the project file keeps: one along a tool’s model-frame line is refused, recording nothing', () => {
    // The tools' own form, which the document never writes: saved, the step would come back locked.
    const op = {
      kind: 'valley',
      line: { via: 'model', line: { n: [0, 1], d: 0.5 } },
      side: 'positive',
      seed: { scope: 'all' },
    };
    expect(state().commitFoldStep({ parent: null, op: op as unknown as FoldOp })).toBeNull();
    expect(state().foldSequences).toEqual([]);
    expect(state().dirty).toBe(false);

    // What the store does commit comes back from the file as it was, never locked.
    const { a, b } = foldTwo();
    const reread = readFoldSequences(writeFoldSequences(state().foldSequences));
    expect(reread[0]!.document.steps.map((node) => [node.id, isLockedStep(node)])).toEqual([
      [a, false],
      [b, false],
    ]);
  });

  it('installs sequences read from a file over an empty history, the reader held to the one shown', () => {
    foldTwo();
    const loadId = state().foldLoadId;
    const read = readFoldSequences([writtenSequence()]);
    const reader = { ...initialFoldReaderState('fold-full'), cursor: 'fstep-4' };

    state().installFoldSequences(read, reader);

    expect(state().foldSequences).toBe(read);
    expect(state().foldHistory).toEqual({ past: [], future: [] });
    expect(state().foldLoadId).not.toBe(loadId);
    expect(state().foldReader).toEqual(reader);
    // A reader state of no sequence it holds starts at the sheet of the first.
    state().installFoldSequences(read, initialFoldReaderState('fold-elsewhere'));
    expect(state().foldReader).toEqual(initialFoldReaderState('fold-full'));
    state().installFoldSequences([], reader);
    expect(state().foldReader).toBeNull();
  });

  it('changes nothing in a newer build’s sequence, and still lets the reader move', () => {
    // Newer than this build writes, whatever that is now.
    const raw = { ...writtenSequence(), formatVersion: FOLD_SEQUENCE_FORMAT_VERSION + 1 };
    const read = readFoldSequences([raw]);
    state().installFoldSequences(read, null);
    expect(read[0].readOnlyRaw).toBe(raw);

    expect(state().commitFoldStep(valley('fstep-9'))).toBeNull();
    expect(state().deleteFoldStep('fstep-9')).toBe(false);
    expect(state().setFoldStepSpread('fstep-1', 'off')).toBe(false);
    expect(state().setFoldPaperShape({ kind: 'square' })).toBe(false);
    expect(state().foldSequences).toBe(read);
    expect(state().foldHistory.past).toEqual([]);
    expect(state().moveFoldCursor('fstep-9')).toBe(true);
  });

  it('inserts a step between the one on screen and its active child as one undo step, the cursor on it', () => {
    const { a, b } = foldTwo();
    expect(state().moveFoldCursor(a)).toBe(true);
    const past = state().foldHistory.past.length;

    const id = state().insertFoldStep(
      insertAfter(a, b),
      { repins: new Map([[b, again(0.25)]]), deletes: [] },
      { loadId: state().foldLoadId, id: 'fstep-inserted' }
    );

    expect(id).toBe('fstep-inserted');
    // X takes b's slot; b folds from X, at the state its refold recorded.
    expect(shown().steps.map((node) => [node.id, node.parent])).toEqual([
      [a, null],
      [id, a],
      [b, id],
    ]);
    expect(shown().steps[1]).toMatchObject({ op: CREASE, expect: 'fs1:inserted' });
    expect(shown().steps[2]).toMatchObject({ op: valleyAt(0.25), expect: 'fs1:again-0.25' });
    expect(state().foldHistory.past).toHaveLength(past + 1);
    expect(state().foldHistory.past.at(-1)?.label).toBe('Insert step');
    expect(state().dirty).toBe(true);
    expect(cursor()).toBe(id);
    expect(state().foldReader?.activeChild[a]).toBe(id);

    // Undo takes X out, the cursor back on a; redo puts it back, the cursor on X.
    expect(state().undoFold()).toBe(true);
    expect(shown().steps.map((node) => [node.id, node.parent])).toEqual([
      [a, null],
      [b, a],
    ]);
    expect(cursor()).toBe(a);
    expect(state().redoFold()).toBe(true);
    expect(stepIds()).toEqual([a, id, b]);
    expect(cursor()).toBe(id);
  });

  it('writes nothing for an insert the sequences, the reader or the document have moved on from', () => {
    const { a, b } = foldTwo();
    const write = (
      draft: FoldInsertDraft,
      repins: ReadonlyMap<string, FoldStepRepin> = new Map(),
      loadId = state().foldLoadId
    ) => state().insertFoldStep(draft, { repins, deletes: [] }, { loadId, id: 'fstep-inserted' });
    const recorded = () => ({
      sequences: state().foldSequences,
      past: state().foldHistory.past.length,
    });

    // The cursor is on b, not on a.
    let before = recorded();
    expect(write(insertAfter(a, b))).toBeNull();
    expect(recorded()).toEqual(before);

    // The sequences were replaced since.
    expect(state().moveFoldCursor(a)).toBe(true);
    const loadId = state().foldLoadId;
    state().installFoldSequences(state().foldSequences, state().foldReader);
    before = recorded();
    expect(write(insertAfter(a, b), new Map(), loadId)).toBeNull();
    expect(recorded()).toEqual(before);

    // A newer branch at a, as a file may hold one, is a's active child now: an insert after a goes
    // before it, not b. (No commit makes one any more, D7.)
    const c = 'fstep-c';
    const branched = { ...shown(), steps: [...shown().steps, step(c, a, valleyAt(0.75))] };
    state().installFoldSequences(
      [{ document: branched, readOnlyRaw: null }],
      withFoldCursor(initialFoldReaderState(branched.id), branched, c)
    );
    expect(state().moveFoldCursor(a)).toBe(true);
    before = recorded();
    expect(write(insertAfter(a, b))).toBeNull();
    // A re-pin of a step that no longer holds the op its refold read.
    expect(write(insertAfter(a, c), new Map([[c, again(0.25)]]))).toBeNull();
    expect(recorded()).toEqual(before);
    expect(stepIds()).toEqual([a, b, c]);
    expect(cursor()).toBe(a);
  });

  it('deletes the first step that no longer folds and what follows it in the insert’s own undo step, the cursor on X; undo brings them back (D9)', () => {
    const { a, b } = foldTwo();
    const c = state().commitFoldStep(valley(b, 0.75))!;
    const d = state().commitFoldStep(valley(c, 0.1))!;
    // A branch a file may hold at c, under the step that goes, and one at a, beside X.
    const branched = {
      ...shown(),
      steps: [
        ...shown().steps,
        step('fstep-s', c, valleyAt(0.9)),
        step('fstep-o', a, valleyAt(0.3)),
      ],
    };
    // The path runs through b, c and d, not the newer branch at a.
    state().installFoldSequences(
      [{ document: branched, readOnlyRaw: null }],
      withFoldCursor(initialFoldReaderState(branched.id), branched, d)
    );
    expect(state().moveFoldCursor(a)).toBe(true);
    expect(state().foldReader?.activeChild[a]).toBe(b);
    const before = shown();
    const past = state().foldHistory.past.length;

    // b folds again from X; c no longer folds: it goes with d and the branch under it.
    const id = state().insertFoldStep(
      insertAfter(a, b),
      { repins: new Map([[b, again(0.25)]]), deletes: [c] },
      { loadId: state().foldLoadId, id: 'fstep-x' }
    );

    expect(id).toBe('fstep-x');
    expect(shown().steps.map((node) => [node.id, node.parent])).toEqual([
      [a, null],
      [id, a],
      [b, id],
      ['fstep-o', a],
    ]);
    expect(shown().steps[2]).toMatchObject({ op: valleyAt(0.25), expect: 'fs1:again-0.25' });
    expect(state().foldHistory.past).toHaveLength(past + 1);
    expect(state().foldHistory.past.at(-1)?.label).toBe('Insert step');
    expect(cursor()).toBe(id);
    expect(state().foldReader?.activeChild[a]).toBe(id);

    // Undo brings every deleted step back, the cursor on a again; redo writes the insert again.
    expect(state().undoFold()).toBe(true);
    expect(shown()).toEqual(before);
    expect(cursor()).toBe(a);
    expect(state().foldReader?.activeChild[a]).toBe(b);
    expect(state().redoFold()).toBe(true);
    expect(stepIds()).toEqual([a, id, b, 'fstep-o']);
    expect(cursor()).toBe(id);
  });

  it('makes X the last step where the step after the one on screen goes, the next step appended after it (D9)', () => {
    const { a, b } = foldTwo();
    const c = state().commitFoldStep(valley(b, 0.75))!;
    expect(state().moveFoldCursor(a)).toBe(true);
    const before = shown();

    const id = state().insertFoldStep(
      { after: a, before: b, op: valleyAt(0.6), expect: 'fs1:last' },
      { repins: new Map(), deletes: [b] },
      { loadId: state().foldLoadId, id: 'fstep-x' }
    );

    expect(id).toBe('fstep-x');
    expect(stepIds()).toEqual([a, id]);
    expect(state().foldHistory.past.at(-1)?.label).toBe('Insert step');
    expect(cursor()).toBe(id);
    // Nothing follows X: the next step is appended after it, and starts no branch.
    expect(state().commitFoldStep(valley(id, 0.1))).not.toBeNull();
    expect(state().undoFold()).toBe(true);
    // Undo puts b back after a, and the path runs through it to c.
    expect(state().undoFold()).toBe(true);
    expect(shown()).toEqual(before);
    expect(cursor()).toBe(a);
    expect(state().foldReader?.activeChild[a]).toBe(b);
    expect(state().moveFoldCursor(c)).toBe(true);
  });

  it('inserts nothing into a newer build’s sequence', () => {
    const raw = { ...writtenSequence(), formatVersion: FOLD_SEQUENCE_FORMAT_VERSION + 1 };
    const read = readFoldSequences([raw]);
    state().installFoldSequences(read, null);
    expect(state().moveFoldCursor('fstep-6')).toBe(true);

    expect(
      state().insertFoldStep(
        insertAfter('fstep-6', 'fstep-7'),
        { repins: new Map(), deletes: [] },
        { id: 'fstep-inserted' }
      )
    ).toBeNull();
    expect(state().foldSequences).toBe(read);
    expect(state().foldHistory.past).toEqual([]);
  });

  it('keeps the reader where it is while an insert is under way, though the insert’s own write moves it', () => {
    const { a, b } = foldTwo();
    expect(state().moveFoldCursor(a)).toBe(true);
    expect(state().foldInsertBusy).toBe(false);
    useWorkspaceStore.setState({ dirty: false });
    const past = state().foldHistory.past.length;

    state().setFoldInsertBusy(true);
    expect(state().foldInsertBusy).toBe(true);
    // Every way to move the cursor comes through here: none moves it.
    expect(state().moveFoldCursor(b)).toBe(false);
    expect(state().moveFoldCursor(null)).toBe(false);
    expect(cursor()).toBe(a);
    // The flag is neither history nor unsaved work.
    expect(state().foldHistory.past).toHaveLength(past);
    expect(state().dirty).toBe(false);

    // The insert lands X and puts the cursor on it, busy or not.
    const id = state().insertFoldStep(
      insertAfter(a, b),
      { repins: new Map([[b, again(0.25)]]), deletes: [] },
      { loadId: state().foldLoadId, id: 'fstep-inserted' }
    );
    expect(id).toBe('fstep-inserted');
    expect(cursor()).toBe(id);

    state().setFoldInsertBusy(false);
    expect(state().moveFoldCursor(b)).toBe(true);
    expect(cursor()).toBe(b);
    // Undoing the insert leaves the flag alone.
    state().setFoldInsertBusy(true);
    expect(state().undoFold()).toBe(true);
    expect(state().foldInsertBusy).toBe(true);
  });

  it('undoes and redoes the sequence from Fold, and Edit’s Undo is live off its stack', async () => {
    state().setActivePanelId('fold');
    expect(state().activeEditingContext).toBe('fold');
    expect(selectWorkspaceCapabilities(state())['edit.undo'].enabled).toBe(false);
    const { a } = foldTwo();
    const cpPast = state().oristudioCpHistoryPast;

    expect(selectWorkspaceCapabilities(state())['edit.undo'].enabled).toBe(true);
    expect(selectWorkspaceCapabilities(state())['edit.redo'].enabled).toBe(false);
    await state().undo();
    expect(stepIds()).toEqual([a]);
    expect(selectWorkspaceCapabilities(state())['edit.redo'].enabled).toBe(true);
    await state().redo();
    expect(stepIds()).toHaveLength(2);
    expect(state().oristudioCpHistoryPast).toBe(cpPast);
  });
});
