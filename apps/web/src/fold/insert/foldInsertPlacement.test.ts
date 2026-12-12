import { describe, expect, it } from 'vitest';
import { precreaseAt, sequenceOf, step, valleyAt } from '../document/foldSequence.fixtures';
import type { FoldLockedStep, FoldOp, FoldRepeatOp } from '../document/foldSequenceDocument';
import type { FoldInsertTarget } from '../document/foldSequenceEdits';
import { foldPathEntries, type FoldEntryStatus } from '../sequence/foldSequencePath';
import { FOLD_PENDING_NODE } from '../session/foldSessionState';
import {
  foldAddedPlacement,
  foldCommitPlacement,
  foldInsertNumberOf,
  foldInsertRefoldCount,
  foldNextStepNumber,
  foldNumberAfterInsert,
  foldPathInsertTarget,
  foldPlacementAt,
  foldPlacementNotice,
  foldPlacementNow,
  foldPlacementOf,
  foldWindowCommitOp,
  type FoldCommitPlacementInput,
  type FoldPlacement,
  type FoldPlacementNoticeInput,
} from './foldInsertPlacement';

const PRECREASE = { kind: 'precrease' } as const;
const VALLEY = { kind: 'valley' } as const;
const TURN = { kind: 'turn' } as const;
const INSERT: FoldInsertTarget = { status: 'insert', before: 'c' };

const at = (input: Partial<FoldCommitPlacementInput> = {}) =>
  foldCommitPlacement({
    rebuilding: false,
    readOnly: false,
    target: INSERT,
    ...input,
  });

const APPENDED: FoldPlacement = { placement: 'append' };
const INSERTED: FoldPlacement = { placement: 'insert' };
const REPLACED: FoldPlacement = { placement: 'replace' };
const blocked = (reason: 'locked' | 'read_only'): FoldPlacement => ({
  placement: 'blocked',
  reason,
});

describe('foldCommitPlacement (D7: no new branches; D8: any one step tries the insert)', () => {
  it('puts the step in before the next step, from a step that is not the tip', () => {
    expect(at()).toEqual(INSERTED);
  });

  it('replaces a step rebuilt in place, before anything but a read-only sequence', () => {
    expect(at({ rebuilding: true })).toEqual(REPLACED);
    expect(at({ rebuilding: true, target: { status: 'append' } })).toEqual(REPLACED);
  });

  it('appends at the path’s tip', () => {
    expect(at({ target: { status: 'append' } })).toEqual(APPENDED);
  });

  it('makes nothing above a newer build’s step', () => {
    expect(at({ target: { status: 'locked', before: 'c' } })).toEqual(blocked('locked'));
  });

  it('makes nothing in a read-only sequence, at the tip as anywhere', () => {
    expect(at({ readOnly: true })).toEqual(blocked('read_only'));
    expect(at({ readOnly: true, target: { status: 'append' } })).toEqual(blocked('read_only'));
    expect(at({ readOnly: true, rebuilding: true })).toEqual(blocked('read_only'));
  });
});

describe('foldWindowCommitOp', () => {
  it('is the tool’s own op while its step is still to come: a precrease for Precrease', () => {
    // An extent's points still being clicked, the top flap still being found: no step yet.
    expect(foldWindowCommitOp('precrease', null)).toEqual(PRECREASE);
    // A valley before its line is located is still a valley.
    expect(foldWindowCommitOp('valley', null)).toEqual(VALLEY);
    // A repeat not yet prepared is a repeat.
    expect(foldWindowCommitOp('repeat', null)).toEqual({ kind: 'repeat' });
  });

  it('is the step built, once there is one, and none for the Divide line, which makes no step', () => {
    expect(foldWindowCommitOp('precrease', PRECREASE)).toEqual(PRECREASE);
    expect(foldWindowCommitOp('precrease', VALLEY)).toEqual(VALLEY);
    expect(foldWindowCommitOp('divide-line', null)).toBeNull();
  });
});

describe('one reading for the window, the verbs and every commit', () => {
  // a → b → c, the reader on `cursor`.
  const sequence = sequenceOf([
    step('a', null, valleyAt(0.5)),
    step('b', 'a', valleyAt(0.25)),
    step('c', 'b', valleyAt(0.4)),
  ]);
  const snapshot = (cursor: string | null, readOnly = false) => ({
    sequence,
    activePath: ['a', 'b', 'c'],
    cursor,
    readOnly,
  });
  const tools = (tool: 'precrease' | 'valley' | 'repeat' | 'divide-line', rebuild = false) => ({
    tool,
    rebuild: rebuild
      ? {
          tool: 'repeat' as const,
          id: 'b',
          parent: 'a',
          expected: { kind: 'repeat' } as never,
        }
      : null,
  });

  it('gives every reader the same answer: append at the tip, insert anywhere before it', () => {
    const target = foldPathInsertTarget(sequence, ['a', 'b', 'c'], 'a');
    expect(foldPlacementAt(target, false, tools('precrease'), null)).toEqual(INSERTED);
    expect(foldPlacementNow(snapshot('a'), tools('precrease'), null)).toEqual(INSERTED);
    expect(foldPlacementOf(snapshot('a'), tools('precrease'), PRECREASE)).toEqual(INSERTED);
    // A fold goes in part way too (D8), as a turn does.
    expect(foldPlacementNow(snapshot('a'), tools('valley'), VALLEY)).toEqual(INSERTED);
    expect(foldPlacementOf(snapshot('a'), tools('valley'), VALLEY)).toEqual(INSERTED);
    expect(foldPlacementOf(snapshot('a'), tools('valley'), TURN)).toEqual(INSERTED);
    // From the flat sheet too: the first step is the next one.
    expect(foldPlacementOf(snapshot(null), tools('valley'), VALLEY)).toEqual(INSERTED);
    expect(foldPlacementOf(snapshot('c'), tools('valley'), VALLEY)).toEqual(APPENDED);
    expect(foldPlacementNow(snapshot('c', true), tools('valley'), VALLEY)).toEqual(
      blocked('read_only')
    );
  });

  it('has no answer where the tool makes no step, and replaces where a tool rebuilds its own kind', () => {
    expect(foldPlacementNow(snapshot('a'), tools('divide-line'), null)).toBeNull();
    expect(foldPlacementOf(snapshot('a'), tools('repeat', true), { kind: 'repeat' })).toEqual(
      REPLACED
    );
    // Another kind than the rebuild's is no rebuild: it goes in.
    expect(foldPlacementOf(snapshot('a'), tools('repeat', true), VALLEY)).toEqual(INSERTED);
  });

  it('puts a repeat in part way whatever it repeats (D8)', () => {
    const repeatOf = (...ops: FoldOp[]): FoldRepeatOp => ({
      kind: 'repeat',
      source: { first: 'a', last: 'b', revision: 'fh1:b' },
      parentState: 'fs1:b',
      axis: { n: [1, 0], d: 0.5 },
      steps: ops.map((op) => ({ op, expect: 'fs1:x', sourceStep: 'a' })),
    });
    expect(foldPlacementNow(snapshot('a'), tools('repeat'), repeatOf(precreaseAt(0.25)))).toEqual(
      INSERTED
    );
    expect(foldPlacementNow(snapshot('a'), tools('repeat'), repeatOf(valleyAt(0.5)))).toEqual(
      INSERTED
    );
  });
});

describe('foldAddedPlacement', () => {
  it('appends after the path’s tip, the sheet’s with no steps, and goes in from any step before it', () => {
    expect(foldAddedPlacement({ activePath: ['a', 'b'], cursor: 'b' })).toBe('append');
    expect(foldAddedPlacement({ activePath: [], cursor: null })).toBe('append');
    expect(foldAddedPlacement({ activePath: ['a', 'b'], cursor: 'a' })).toBe('insert');
    expect(foldAddedPlacement({ activePath: ['a', 'b'], cursor: null })).toBe('insert');
  });
});

describe('what an insert folds again, and the numbers after it', () => {
  // a → t (a turn) → b → c, with b2 forked from t and d under b2.
  const document = sequenceOf([
    step('a', null, valleyAt(0.5)),
    step('t', 'a', { kind: 'turn', axis: 'vertical' }),
    step('b', 't', valleyAt(0.25)),
    step('b2', 't', valleyAt(0.75)),
    step('c', 'b', valleyAt(0.4)),
    step('d', 'b2', valleyAt(0.6)),
  ]);
  const path = ['a', 't', 'b', 'c'];

  it('counts the next step and every step under it, every branch’s, as insertStep does', () => {
    expect(foldInsertRefoldCount(document, { status: 'insert', before: 'a' })).toBe(6);
    expect(foldInsertRefoldCount(document, { status: 'insert', before: 't' })).toBe(5);
    expect(foldInsertRefoldCount(document, { status: 'insert', before: 'c' })).toBe(1);
  });

  it('counts none where nothing goes in', () => {
    expect(foldInsertRefoldCount(document, { status: 'append' })).toBe(0);
    expect(foldInsertRefoldCount(document, { status: 'locked', before: 'a' })).toBe(0);
    expect(foldInsertRefoldCount(null, { status: 'insert', before: 'a' })).toBe(0);
  });

  // The path as the strip numbers it: the sheet 0, a 1, the turn none, b 2, c 3.
  const entries = foldPathEntries(document, path, FOLD_PENDING_NODE, new Map(), FOLD_PENDING_NODE);

  it('numbers each entry its own number, moved on by one past where a numbered step goes in', () => {
    // After step 1 (entry 1): the crease is 2, b is 3 and c is 4; the turn has none.
    expect(entries.map((_, index) => foldNumberAfterInsert(entries, 1, index))).toEqual([
      0,
      1,
      null,
      3,
      4,
    ]);
    // After the sheet: every step moves on, and the sheet stays 0.
    expect(entries.map((_, index) => foldNumberAfterInsert(entries, 0, index))).toEqual([
      0,
      2,
      null,
      3,
      4,
    ]);
    // A turn put in takes no number, and moves none on.
    expect(entries.map((_, index) => foldNumberAfterInsert(entries, 1, index, false))).toEqual([
      0,
      1,
      null,
      2,
      3,
    ]);
  });

  it('names the review’s steps by those numbers, past a turn, from where the step goes in', () => {
    const numbers = (after: string | null, op: Pick<FoldOp, 'kind'> = PRECREASE) => {
      const numberOf = foldInsertNumberOf(entries, after, op);
      return path.map((id) => [id, numberOf(id)]);
    };
    // After step 1: the crease is 2, b is 3 and c is 4; the turn has none.
    expect(numbers('a')).toEqual([
      ['a', 1],
      ['t', null],
      ['b', 3],
      ['c', 4],
    ]);
    // A fold goes in as a crease does.
    expect(numbers('a', VALLEY)).toEqual(numbers('a'));
    // After the turn, the crease takes the number after a's.
    expect(numbers('t')).toEqual(numbers('a'));
    // After the sheet, every step moves on.
    expect(numbers(null)).toEqual([
      ['a', 2],
      ['t', null],
      ['b', 3],
      ['c', 4],
    ]);
    // A turn put in moves nothing on.
    expect(numbers('a', TURN)).toEqual([
      ['a', 1],
      ['t', null],
      ['b', 2],
      ['c', 3],
    ]);
    // A step off the path has none; a crease after one moves nothing on.
    expect(foldInsertNumberOf(entries, 'a', PRECREASE)('d')).toBeNull();
    expect(numbers('d')).toEqual([
      ['a', 1],
      ['t', null],
      ['b', 2],
      ['c', 3],
    ]);
  });
});

describe('foldPathInsertTarget', () => {
  const locked: FoldLockedStep = { id: 'l', parent: 'd', unknown: { op: { kind: 'sink' } } };
  // a → b, with a fork at a: b and b2; d holds a newer build's step below it.
  const document = sequenceOf([
    step('a', null, valleyAt(0.5)),
    step('b', 'a', valleyAt(0.25)),
    step('b2', 'a', valleyAt(0.75)),
    step('c', 'b', valleyAt(0.4)),
    step('d', null, valleyAt(0.6)),
    locked,
  ]);

  it('finds the next step on the path the session follows, not the newest child', () => {
    expect(foldPathInsertTarget(document, ['a', 'b', 'c'], null)).toEqual({
      status: 'insert',
      before: 'a',
    });
    expect(foldPathInsertTarget(document, ['a', 'b', 'c'], 'a')).toEqual({
      status: 'insert',
      before: 'b',
    });
    expect(foldPathInsertTarget(document, ['a', 'b2'], 'a')).toEqual({
      status: 'insert',
      before: 'b2',
    });
  });

  it('appends at the tip, and with no sequence at all', () => {
    expect(foldPathInsertTarget(document, ['a', 'b', 'c'], 'c')).toEqual({ status: 'append' });
    expect(foldPathInsertTarget(null, [], null)).toEqual({ status: 'append' });
  });

  it('says a step with a newer build’s step below it is locked', () => {
    expect(foldPathInsertTarget(document, ['d', 'l'], null)).toEqual({
      status: 'locked',
      before: 'd',
    });
  });
});

describe('foldNextStepNumber', () => {
  it('numbers on from the last numbered entry up to the one given', () => {
    // The sheet, step 1, a turn, step 2.
    const entries = [{ number: 0 }, { number: 1 }, { number: null }, { number: 2 }];
    expect(foldNextStepNumber(entries, 0)).toBe(1);
    expect(foldNextStepNumber(entries, 1)).toBe(2);
    // After a turn, the number after the fold before it.
    expect(foldNextStepNumber(entries, 2)).toBe(2);
    expect(foldNextStepNumber(entries, 3)).toBe(3);
    expect(foldNextStepNumber([], 0)).toBe(1);
  });
});

describe('foldPlacementNotice', () => {
  // The sheet, step 1, a turn, steps 2 and 3.
  const entries = foldPathEntries(
    sequenceOf([
      step('a', null, valleyAt(0.5)),
      step('t', 'a', { kind: 'turn', axis: 'vertical' }),
      step('b', 't', valleyAt(0.25)),
      step('c', 'b', valleyAt(0.4)),
    ]),
    ['a', 't', 'b', 'c'],
    FOLD_PENDING_NODE,
    new Map(),
    FOLD_PENDING_NODE
  );
  /**
   * The notice where a step can go in; an insert folds 3 steps again unless
   * a case says otherwise: the turn and steps 2 and 3.
   */
  const notice = (input: Partial<FoldPlacementNoticeInput>) =>
    foldPlacementNotice({
      entries,
      cursor: 1,
      pending: undefined,
      here: INSERTED,
      refolds: 3,
      ...input,
    });
  /** At step 1 of 3, where the next step takes 2. */
  const AT_STEP_1 = { at: 1, total: 3, next: 2 };

  it('says nothing at the tip, for a step rebuilt in place, nor for a tool that makes no step', () => {
    expect(notice({ cursor: 4 })).toBeNull();
    expect(notice({ cursor: 4, pending: INSERTED, op: PRECREASE })).toBeNull();
    expect(notice({ pending: null })).toBeNull();
    expect(notice({ pending: REPLACED, op: PRECREASE })).toBeNull();
    expect(notice({ pending: APPENDED, op: PRECREASE })).toBeNull();
  });

  it('says where the step being folded goes, named for what it is, and the steps it folds again', () => {
    expect(notice({ pending: INSERTED, op: PRECREASE })).toEqual({
      kind: 'insert',
      ...AT_STEP_1,
      later: [2, 3],
      refolds: 3,
      subject: 'crease',
      numbered: true,
    });
    // The refold's own count, which takes in steps on other branches the path does not show.
    expect(notice({ pending: INSERTED, op: VALLEY, refolds: 7 })).toEqual({
      kind: 'insert',
      ...AT_STEP_1,
      later: [2, 3],
      refolds: 7,
      subject: 'fold',
      numbered: true,
    });
    // A turn goes in between the numbers.
    expect(notice({ pending: INSERTED, op: TURN })).toEqual({
      kind: 'insert',
      ...AT_STEP_1,
      later: [2, 3],
      refolds: 3,
      subject: 'step',
      numbered: false,
    });
  });

  it('says a step made here goes in before the next one, with nothing being folded (D8)', () => {
    expect(notice({})).toEqual({ kind: 'next', ...AT_STEP_1, later: [2, 3] });
    expect(notice({ cursor: 0 })).toEqual({
      kind: 'next',
      at: 0,
      total: 3,
      next: 1,
      later: [1, 2, 3],
    });
    // At a turn, the step before it is the one the pane is at.
    expect(notice({ cursor: 2 })).toEqual({ kind: 'next', ...AT_STEP_1, later: [2, 3] });
  });

  it('says nothing on a step that no longer folds, nor on one after it: there is no paper to fold', () => {
    const at = (status: FoldEntryStatus) =>
      notice({
        entries: entries.map((entry, index) => (index === 1 ? { ...entry, status } : entry)),
      });
    expect(at('broken')).toBeNull();
    expect(at('brokenAbove')).toBeNull();
    // A Changed step still folds: a step made there goes in.
    expect(at('changed')).toEqual({ kind: 'next', ...AT_STEP_1, later: [2, 3] });
  });

  it('says why nothing goes in, under a newer build’s step or read-only, folding or not', () => {
    expect(notice({ here: blocked('locked') })).toEqual({
      kind: 'blocked',
      ...AT_STEP_1,
      reason: 'locked',
    });
    expect(notice({ pending: blocked('read_only'), op: VALLEY })).toEqual({
      kind: 'blocked',
      ...AT_STEP_1,
      reason: 'read_only',
    });
  });
});
