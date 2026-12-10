import { describe, expect, it } from 'vitest';
import { sequenceOf, step, valleyAt } from '../document/foldSequence.fixtures';
import type { FoldLockedStep } from '../document/foldSequenceDocument';
import type { FoldInsertTarget } from '../document/foldSequenceEdits';
import {
  foldCommitPlacement,
  foldNextStepNumber,
  foldPathInsertTarget,
  type FoldCommitPlacementInput,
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
