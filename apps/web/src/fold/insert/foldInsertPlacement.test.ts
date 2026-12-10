import { describe, expect, it } from 'vitest';
import { precreaseAt, sequenceOf, step, valleyAt } from '../document/foldSequence.fixtures';
import type { FoldLockedStep, FoldOp, FoldRepeatOp } from '../document/foldSequenceDocument';
import type { FoldInsertTarget } from '../document/foldSequenceEdits';
import { foldPathEntries } from '../sequence/foldSequencePath';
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
  foldRepeatsPartWay,
  foldToolOnlyAtTip,
  foldWindowCommitOp,
  selectFoldRepeatOffered,
  type FoldCommitPlacementInput,
  type FoldPlacement,
  type FoldPlacementNoticeInput,
} from './foldInsertPlacement';

const PRECREASE = { kind: 'precrease' } as const;
const VALLEY = { kind: 'valley' } as const;
const INSERT: FoldInsertTarget = { status: 'insert', before: 'c' };

const at = (input: Partial<FoldCommitPlacementInput> = {}) =>
  foldCommitPlacement({
    op: PRECREASE,
    rebuilding: false,
    readOnly: false,
    target: INSERT,
    ...input,
  });

const APPENDED: FoldPlacement = { placement: 'append' };
const INSERTED: FoldPlacement = { placement: 'insert' };
const REPLACED: FoldPlacement = { placement: 'replace' };
const blocked = (reason: 'not_insertable' | 'locked' | 'read_only'): FoldPlacement => ({
  placement: 'blocked',
  reason,
});

describe('foldCommitPlacement (D7: insert only, no new branches)', () => {
  it('puts a precrease in before the next step, from a step that is not the tip', () => {
    expect(at()).toEqual(INSERTED);
  });

  it('replaces a step rebuilt in place, before anything but a read-only sequence', () => {
    expect(at({ rebuilding: true })).toEqual(REPLACED);
    expect(at({ rebuilding: true, op: VALLEY })).toEqual(REPLACED);
    expect(at({ rebuilding: true, target: { status: 'append' } })).toEqual(REPLACED);
  });

  it('appends at the path’s tip, whatever the op', () => {
    for (const op of [PRECREASE, VALLEY, { kind: 'turn' } as const, { kind: 'repeat' } as const])
      expect(at({ op, target: { status: 'append' } })).toEqual(APPENDED);
  });

  it('makes nothing of an op that cannot go in part way, away from the tip: never a branch', () => {
    // The kind control can turn a Precrease into a Valley: the op decides, not the tool.
    for (const kind of ['valley', 'mountain', 'turn', 'rotate', 'unfold-to', 'collapse'] as const)
      expect(at({ op: { kind } })).toEqual(blocked('not_insertable'));
  });

  it('puts a repeat of precreases in, and makes nothing of a repeat of anything else (D7)', () => {
    const repeatOf = (...ops: FoldOp[]): FoldRepeatOp => ({
      kind: 'repeat',
      source: { first: 'a', last: 'b', revision: 'fh1:b' },
      parentState: 'fs1:b',
      axis: { n: [1, 0], d: 0.5 },
      steps: ops.map((op) => ({ op, expect: 'fs1:x', sourceStep: 'a' })),
    });
    expect(at({ op: repeatOf(precreaseAt(0.25), precreaseAt(0.75)) })).toEqual(INSERTED);
    expect(at({ op: repeatOf(precreaseAt(0.25), valleyAt(0.5)) })).toEqual(
      blocked('not_insertable')
    );
    expect(at({ op: repeatOf() })).toEqual(blocked('not_insertable'));
    // A Repeat named by its kind alone holds no entries to read: it goes in nowhere part way.
    expect(at({ op: { kind: 'repeat' } })).toEqual(blocked('not_insertable'));
  });

  it('makes nothing above a newer build’s step, whatever the op', () => {
    expect(at({ target: { status: 'locked', before: 'c' } })).toEqual(blocked('locked'));
    expect(at({ op: VALLEY, target: { status: 'locked', before: 'c' } })).toEqual(
      blocked('locked')
    );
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
    expect(at({ op: foldWindowCommitOp('precrease', null)! })).toEqual(INSERTED);
    // A valley before its line is located is still a valley, which cannot go in part way.
    expect(foldWindowCommitOp('valley', null)).toEqual(VALLEY);
    expect(at({ op: foldWindowCommitOp('valley', null)! })).toEqual(blocked('not_insertable'));
  });

  it('is the step built, once there is one, and none for the Divide line, which makes no step', () => {
    expect(foldWindowCommitOp('precrease', PRECREASE)).toEqual(PRECREASE);
    expect(foldWindowCommitOp('precrease', VALLEY)).toEqual(VALLEY);
    expect(foldWindowCommitOp('divide-line', null)).toBeNull();
  });

  it('is none for Repeat until its repeat is prepared, whose entries decide whether it goes in (D7)', () => {
    // Its kind alone would say a repeat goes in nowhere part way, before Repeat has read the range.
    expect(foldWindowCommitOp('repeat', null)).toBeNull();
    expect(foldWindowCommitOp('repeat', { kind: 'repeat' })).toEqual({ kind: 'repeat' });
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

  it('gives every reader the same answer: append at the tip; away from it, insert or nothing', () => {
    const target = foldPathInsertTarget(sequence, ['a', 'b', 'c'], 'a');
    expect(foldPlacementAt(target, false, tools('precrease'), null)).toEqual(INSERTED);
    expect(foldPlacementNow(snapshot('a'), tools('precrease'), null)).toEqual(INSERTED);
    expect(foldPlacementOf(snapshot('a'), tools('precrease'), PRECREASE)).toEqual(INSERTED);
    expect(foldPlacementNow(snapshot('a'), tools('valley'), VALLEY)).toEqual(
      blocked('not_insertable')
    );
    expect(foldPlacementOf(snapshot('a'), tools('valley'), VALLEY)).toEqual(
      blocked('not_insertable')
    );
    // From the flat sheet too: the first step is the next one.
    expect(foldPlacementOf(snapshot(null), tools('valley'), VALLEY)).toEqual(
      blocked('not_insertable')
    );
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
    // Another kind than the rebuild's is no rebuild.
    expect(foldPlacementOf(snapshot('a'), tools('repeat', true), VALLEY)).toEqual(
      blocked('not_insertable')
    );
  });
});

describe('foldToolOnlyAtTip', () => {
  it('keeps the tools held for a step that never goes in part way out of hand away from the tip', () => {
    for (const tool of ['rotate', 'adjust-order', 'collapse', 'unfold-to'] as const)
      expect(foldToolOnlyAtTip(tool)).toBe(true);
  });

  it('leaves a fold’s tool, whose kind can make a precrease, and Repeat, which can repeat precreases', () => {
    for (const tool of ['valley', 'mountain', 'precrease', 'squash', 'repeat'] as const)
      expect(foldToolOnlyAtTip(tool)).toBe(false);
  });
});

describe('where Repeat is offered part way (D7)', () => {
  // a precrease, a valley, a precrease, a valley: and f, a valley at the sheet.
  const sequence = sequenceOf([
    step('p1', null, precreaseAt(0.25)),
    step('f2', 'p1', valleyAt(0.5)),
    step('p3', 'f2', precreaseAt(0.75)),
    step('f4', 'p3', valleyAt(0.1)),
    step('f', null, valleyAt(0.5)),
  ]);
  const offered = (activePath: string[], cursor: string | null) =>
    selectFoldRepeatOffered({ sequence, activePath, cursor });

  it('is offered at the tip, whatever comes before it', () => {
    expect(offered(['p1', 'f2', 'p3', 'f4'], 'f4')).toBe(true);
    expect(offered(['f'], 'f')).toBe(true);
    expect(offered([], null)).toBe(true);
  });

  it('is offered away from the tip where a precrease comes at or before the step on screen', () => {
    expect(offered(['p1', 'f2', 'p3', 'f4'], 'p1')).toBe(true);
    expect(offered(['p1', 'f2', 'p3', 'f4'], 'f2')).toBe(true);
    expect(offered(['p1', 'f2', 'p3', 'f4'], 'p3')).toBe(true);
  });

  it('is not offered away from the tip where only folds come before, nor at the sheet', () => {
    expect(offered(['p1', 'f2', 'p3', 'f4'], null)).toBe(false);
    expect(foldRepeatsPartWay([valleyAt(0.5), { kind: 'turn' }, null, undefined])).toBe(false);
    expect(foldRepeatsPartWay([valleyAt(0.5), precreaseAt(0.5)])).toBe(true);
    expect(foldRepeatsPartWay([])).toBe(false);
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

  it('numbers each entry its own number, moved on by one past where the crease goes in', () => {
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
  });

  it('names the review’s steps by those numbers, past a turn, from where the crease goes in', () => {
    const numbers = (after: string | null) => {
      const numberOf = foldInsertNumberOf(entries, after);
      return path.map((id) => [id, numberOf(id)]);
    };
    // After step 1: the crease is 2, b is 3 and c is 4; the turn has none.
    expect(numbers('a')).toEqual([
      ['a', 1],
      ['t', null],
      ['b', 3],
      ['c', 4],
    ]);
    // After the turn, the crease takes the number after a's.
    expect(numbers('t')).toEqual(numbers('a'));
    // After the sheet, every step moves on.
    expect(numbers(null)).toEqual([
      ['a', 2],
      ['t', null],
      ['b', 3],
      ['c', 4],
    ]);
    // A step off the path has none; a crease after one moves nothing on.
    expect(foldInsertNumberOf(entries, 'a')('d')).toBeNull();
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
   * The notice where a precrease can go in; an insert folds 3 steps again
   * unless a case says otherwise: the turn and steps 2 and 3.
   */
  const notice = (input: Partial<FoldPlacementNoticeInput>) =>
    foldPlacementNotice({
      entries,
      cursor: 1,
      pending: undefined,
      precrease: INSERTED,
      refolds: 3,
      ...input,
    });
  /** At step 1 of 3, where the next step takes 2. */
  const AT_STEP_1 = { at: 1, total: 3, next: 2 };

  it('says nothing at the tip, for a step rebuilt in place, nor for a tool that makes no step', () => {
    expect(notice({ cursor: 4 })).toBeNull();
    expect(notice({ cursor: 4, pending: INSERTED })).toBeNull();
    expect(notice({ pending: null })).toBeNull();
    expect(notice({ pending: REPLACED })).toBeNull();
    expect(notice({ pending: APPENDED })).toBeNull();
  });

  it('says where the step being folded goes: in before the next step, the steps it folds again', () => {
    expect(notice({ pending: INSERTED })).toEqual({
      kind: 'insert',
      ...AT_STEP_1,
      later: [2, 3],
      refolds: 3,
      repeat: false,
    });
    // The refold's own count, which takes in steps on other branches the path does not show.
    expect(notice({ pending: INSERTED, refolds: 7 })).toEqual({
      kind: 'insert',
      ...AT_STEP_1,
      later: [2, 3],
      refolds: 7,
      repeat: false,
    });
    // A repeat of precreases goes in as one step, named by its creases (D7).
    expect(notice({ pending: INSERTED, repeat: true })).toEqual({
      kind: 'insert',
      ...AT_STEP_1,
      later: [2, 3],
      refolds: 3,
      repeat: true,
    });
  });

  it('says where a precrease goes with no fold in hand, every other fold being made at the tip', () => {
    expect(notice({})).toEqual({ kind: 'precrease', ...AT_STEP_1, later: [2, 3] });
    expect(notice({ cursor: 0 })).toEqual({
      kind: 'precrease',
      at: 0,
      total: 3,
      next: 1,
      later: [1, 2, 3],
    });
    // At a turn, the step before it is the one the pane is at.
    expect(notice({ cursor: 2 })).toEqual({ kind: 'precrease', ...AT_STEP_1, later: [2, 3] });
  });

  it('says why the step being folded cannot be made here, a repeat said as one', () => {
    expect(notice({ pending: blocked('not_insertable') })).toEqual({
      kind: 'blocked',
      ...AT_STEP_1,
      reason: 'not_insertable',
      repeat: false,
    });
    expect(notice({ pending: blocked('not_insertable'), repeat: true })).toEqual({
      kind: 'blocked',
      ...AT_STEP_1,
      reason: 'not_insertable',
      repeat: true,
    });
  });

  it('says why nothing goes in with no fold in hand, under a newer build’s step or read-only', () => {
    expect(notice({ precrease: blocked('locked') })).toEqual({
      kind: 'blocked',
      ...AT_STEP_1,
      reason: 'locked',
      repeat: false,
    });
    expect(notice({ precrease: blocked('read_only'), repeat: true })).toEqual({
      kind: 'blocked',
      ...AT_STEP_1,
      reason: 'read_only',
      // Nothing being folded is no repeat.
      repeat: false,
    });
  });
});
