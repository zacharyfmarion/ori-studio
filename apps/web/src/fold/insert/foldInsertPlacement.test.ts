import { describe, expect, it } from 'vitest';
import { sequenceOf, step, valleyAt } from '../document/foldSequence.fixtures';
import type { FoldLockedStep } from '../document/foldSequenceDocument';
import type { FoldInsertTarget } from '../document/foldSequenceEdits';
import { foldPathEntries } from '../sequence/foldSequencePath';
import { FOLD_PENDING_NODE } from '../session/foldSessionState';
import {
  foldAddedPlacement,
  foldCommitPlacement,
  foldNextStepNumber,
  foldPathInsertTarget,
  foldPlacementNotice,
  foldWindowCommitOp,
  type FoldCommitPlacementInput,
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
    chosen: 'insert',
    ...input,
  });

describe('foldCommitPlacement', () => {
  it('goes where the folder chose, and offers the row, for a precrease with a step after it', () => {
    expect(at()).toEqual({ placement: 'insert', row: { value: 'insert' } });
    expect(at({ chosen: 'branch' })).toEqual({ placement: 'branch', row: { value: 'branch' } });
  });

  it('replaces a step rebuilt in place, before anything else', () => {
    expect(at({ rebuilding: true })).toEqual({ placement: 'replace', row: null });
    expect(at({ rebuilding: true, target: { status: 'append' } })).toEqual({
      placement: 'replace',
      row: null,
    });
  });

  it('appends at the path’s tip, whatever the op and the choice', () => {
    const inputs: Partial<FoldCommitPlacementInput>[] = [
      {},
      { op: VALLEY },
      { op: null },
      { readOnly: true },
      { chosen: 'branch' },
    ];
    for (const input of inputs) {
      expect(at({ ...input, target: { status: 'append' } })).toEqual({
        placement: 'append',
        row: null,
      });
    }
  });

  it('branches with no row for an op that cannot go in part way, for none, and on a read-only sequence', () => {
    // The kind control can turn a Precrease into a Valley: the op decides, not the tool.
    expect(at({ op: VALLEY })).toEqual({ placement: 'branch', row: null });
    expect(at({ op: null })).toEqual({ placement: 'branch', row: null });
    expect(at({ readOnly: true })).toEqual({ placement: 'branch', row: null });
  });

  it('branches with no row above a locked step: the row offers only what works', () => {
    expect(at({ target: { status: 'locked', before: 'c' } })).toEqual({
      placement: 'branch',
      row: null,
    });
  });
});

describe('foldWindowCommitOp', () => {
  it('is the Precrease tool’s own while its step is still to come, so the row comes with the footer', () => {
    // An extent's points still being clicked, the top flap still being found: no step yet.
    expect(foldWindowCommitOp('precrease', null)).toEqual(PRECREASE);
    expect(at({ op: foldWindowCommitOp('precrease', null) })).toEqual({
      placement: 'insert',
      row: { value: 'insert' },
    });
  });

  it('is the step built, once there is one, and none for another tool before its step', () => {
    expect(foldWindowCommitOp('precrease', PRECREASE)).toEqual(PRECREASE);
    expect(foldWindowCommitOp('valley', VALLEY)).toEqual(VALLEY);
    expect(foldWindowCommitOp('valley', null)).toBeNull();
    expect(at({ op: foldWindowCommitOp('valley', null) })).toEqual({
      placement: 'branch',
      row: null,
    });
  });
});

describe('foldAddedPlacement', () => {
  it('appends after the path’s tip, the sheet’s with no steps, and branches from any step before it', () => {
    expect(foldAddedPlacement({ activePath: ['a', 'b'], cursor: 'b' })).toBe('append');
    expect(foldAddedPlacement({ activePath: [], cursor: null })).toBe('append');
    expect(foldAddedPlacement({ activePath: ['a', 'b'], cursor: 'a' })).toBe('branch');
    expect(foldAddedPlacement({ activePath: ['a', 'b'], cursor: null })).toBe('branch');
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
  const notice = (input: Partial<FoldPlacementNoticeInput>) =>
    foldPlacementNotice({
      entries,
      cursor: 1,
      pending: undefined,
      target: INSERT,
      readOnly: false,
      chosen: 'insert',
      ...input,
    });
  /** At step 1 of 3, where the next step takes 2; steps 2 and 3 come after it. */
  const AT_STEP_1 = { at: 1, total: 3, next: 2, later: [2, 3] };

  it('says nothing at the tip, nor for a step rebuilt in place', () => {
    expect(notice({ cursor: 4 })).toBeNull();
    expect(notice({ cursor: 4, pending: 'insert' })).toBeNull();
    expect(notice({ pending: null })).toBeNull();
    expect(notice({ pending: 'replace' })).toBeNull();
    expect(notice({ pending: 'append' })).toBeNull();
  });

  it('says where the step being folded goes: in before the next step, or on a new branch', () => {
    expect(notice({ pending: 'insert' })).toEqual({ kind: 'insert', ...AT_STEP_1 });
    expect(notice({ pending: 'branch' })).toEqual({ kind: 'branch', ...AT_STEP_1 });
  });

  it('says both ways with no fold in hand, where a precrease could go in', () => {
    expect(notice({})).toEqual({ kind: 'insertAny', ...AT_STEP_1 });
    expect(notice({ cursor: 0 })).toEqual({
      kind: 'insertAny',
      at: 0,
      total: 3,
      next: 1,
      later: [1, 2, 3],
    });
    // At a turn, the step before it is the one the pane is at.
    expect(notice({ cursor: 2 })).toEqual({ kind: 'insertAny', ...AT_STEP_1 });
  });

  it('says a new branch and the steps it leaves with New branch chosen and no fold in hand: every fold here branches', () => {
    expect(notice({ chosen: 'branch' })).toEqual({ kind: 'branch', ...AT_STEP_1 });
    expect(notice({ chosen: 'branch', cursor: 0 })).toEqual({
      kind: 'branch',
      at: 0,
      total: 3,
      next: 1,
      later: [1, 2, 3],
    });
    // Where nothing can go in, the branch alone, as with Insert chosen.
    expect(notice({ chosen: 'branch', readOnly: true })).toEqual({
      kind: 'branch',
      ...AT_STEP_1,
      later: [],
    });
  });

  it('says a branch alone, naming no later step, where nothing can go in', () => {
    const alone = { kind: 'branch', ...AT_STEP_1, later: [] };
    const locked: FoldInsertTarget = { status: 'locked', before: 't' };
    expect(notice({ target: locked })).toEqual(alone);
    expect(notice({ target: locked, pending: 'branch' })).toEqual(alone);
    expect(notice({ readOnly: true })).toEqual(alone);
  });
});
