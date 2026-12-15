import { describe, expect, it } from 'vitest';
import {
  createDiagram,
  createStep,
  createTurn,
  indexForStepNumber,
  insertSteps,
  isTurn,
  moveStep,
  stepById,
  stepIndex,
  type DiagramDocument,
  type DiagramEntry,
  type DiagramStep,
} from './diagramDocument';
import {
  beforeIdForStepNumber,
  canDuplicateSteps,
  canNudgeSteps,
  duplicateSteps,
  moveSteps,
  moveStepsToNumber,
  nudgeSteps,
} from './stepOrder';
import { orderGestureBetween } from './orderGesture';

/**
 * Several entries of a diagram moved or duplicated at once
 * (`implementation-plans/diagram-batch-step-actions.md`): a split selection
 * gathered (D4), turns moved and copied as steps are, a newer build's entries
 * moved but never copied (D6), and no-ops that return the document itself.
 */

const step = (id: string): DiagramStep => createStep(() => id);
const turn = (id: string) => createTurn({ kind: 'turn-over', axis: 'vertical' }, () => id);
const locked = (id: string): DiagramStep => ({ ...step(id), unknown: { id, hologram: true } });

/** A diagram of these entries, in order: `t…` are turns. */
function diagram(...entries: DiagramEntry[]): DiagramDocument {
  return insertSteps(createDiagram({ newId: () => 'diagram-1' }), entries, 0);
}

const ids = (document: DiagramDocument) => document.steps.map((entry) => entry.id);

/** `s1 t1 s2 s3 s4 t2 s5 s6`: six steps, numbered 1–6, and two turns. */
const SIX = diagram(
  step('s1'),
  turn('t1'),
  step('s2'),
  step('s3'),
  step('s4'),
  turn('t2'),
  step('s5'),
  step('s6')
);

describe('moveSteps', () => {
  it('moves a block before an entry, or to the end', () => {
    expect(ids(moveSteps(SIX, ['s2', 's3'], 's6'))).toEqual([
      's1',
      't1',
      's4',
      't2',
      's5',
      's2',
      's3',
      's6',
    ]);
    expect(ids(moveSteps(SIX, ['s2', 's3'], null))).toEqual([
      's1',
      't1',
      's4',
      't2',
      's5',
      's6',
      's2',
      's3',
    ]);
    expect(ids(moveSteps(SIX, ['s5', 's6'], 's1'))).toEqual([
      's5',
      's6',
      's1',
      't1',
      's2',
      's3',
      's4',
      't2',
    ]);
  });

  it('gathers a split selection into one block, in the diagram’s order, whatever order it is named in (D4)', () => {
    expect(ids(moveSteps(SIX, ['s6', 's2', 's4'], 's1'))).toEqual([
      's2',
      's4',
      's6',
      's1',
      't1',
      's3',
      't2',
      's5',
    ]);
    // Gathered where its first entry stood: before s3, which is where s2 stands among the rest.
    expect(ids(moveSteps(SIX, ['s2', 's5'], 's2'))).toEqual([
      's1',
      't1',
      's2',
      's5',
      's3',
      's4',
      't2',
      's6',
    ]);
  });

  it('moves turns, and a newer build’s steps, as any entry', () => {
    expect(ids(moveSteps(SIX, ['t1', 't2'], null))).toEqual([
      's1',
      's2',
      's3',
      's4',
      's5',
      's6',
      't1',
      't2',
    ]);
    const withLocked = diagram(step('s1'), locked('lk'), step('s2'));
    expect(ids(moveSteps(withLocked, ['lk'], null))).toEqual(['s1', 's2', 'lk']);
    // Moved, a newer build's step is the step it was: never edited.
    expect(stepById(moveSteps(withLocked, ['lk'], null), 'lk')).toBe(stepById(withLocked, 'lk'));
  });

  it('returns the document itself where nothing moves', () => {
    expect(moveSteps(SIX, ['s2', 's3'], 's4')).toBe(SIX);
    expect(moveSteps(SIX, ['s2', 's3'], 's3')).toBe(SIX);
    expect(moveSteps(SIX, ['s5', 's6'], null)).toBe(SIX);
    expect(moveSteps(SIX, [], 's1')).toBe(SIX);
    expect(moveSteps(SIX, ['missing'], 's1')).toBe(SIX);
    expect(moveSteps(SIX, ['s2'], 'missing')).toBe(SIX);
  });

  it('tells the page rules which entries it picked up, as one entry’s move does', () => {
    const moved = moveSteps(SIX, ['s6', 't1', 'missing'], 's1');
    expect(orderGestureBetween(SIX, moved)).toEqual({ kind: 'moved', ids: new Set(['t1', 's6']) });
    expect(orderGestureBetween(SIX, moveStep(SIX, 's6', 0))).toEqual({
      kind: 'moved',
      ids: new Set(['s6']),
    });
    // Any other edit says nothing: a document that is no order edit's, a copy of one, or one
    // made from another document — several edits in a row, which only the orders tell.
    expect(orderGestureBetween(SIX, SIX)).toBeNull();
    expect(orderGestureBetween(SIX, { ...moved })).toBeNull();
    expect(orderGestureBetween(SIX, moveSteps(moved, ['s5'], 's1'))).toBeNull();
  });
});

describe('beforeIdForStepNumber and moveStepsToNumber', () => {
  it('lands a block so its first step is that number, counted with the block taken out', () => {
    // Without s2 and s3: s1 s4 s5 s6 — number 3 is s5's place, after the turn before it.
    expect(beforeIdForStepNumber(SIX, ['s2', 's3'], 3)).toBe('s5');
    expect(beforeIdForStepNumber(SIX, ['s2', 's3'], 1)).toBe('s1');
    expect(ids(moveStepsToNumber(SIX, ['s2', 's3'], 4))).toEqual([
      's1',
      't1',
      's4',
      't2',
      's5',
      's2',
      's3',
      's6',
    ]);
  });

  it('lands just before the step that will follow it, so a turn before that step stays before it', () => {
    // Number 2 without s5 and s6 is s2's place, and the turn before s2 stays before it.
    expect(beforeIdForStepNumber(SIX, ['s5', 's6'], 2)).toBe('s2');
    expect(ids(moveStepsToNumber(SIX, ['s5', 's6'], 2))).toEqual([
      's1',
      't1',
      's5',
      's6',
      's2',
      's3',
      's4',
      't2',
    ]);
  });

  it('as the last number, lands just after the last step, before the turns after it', () => {
    const trailing = diagram(step('s1'), step('s2'), step('s3'), turn('t1'));
    expect(beforeIdForStepNumber(trailing, ['s1'], 3)).toBe('t1');
    expect(ids(moveStepsToNumber(trailing, ['s1'], 99))).toEqual(['s2', 's3', 's1', 't1']);
    expect(beforeIdForStepNumber(SIX, ['s1', 's2'], 5)).toBe(null);
  });

  it('places a block of every step at the start, and clamps the number', () => {
    expect(beforeIdForStepNumber(SIX, ['s1', 's2', 's3', 's4', 's5', 's6'], 3)).toBe('t1');
    expect(beforeIdForStepNumber(SIX, ['s4'], -2)).toBe('s1');
    expect(beforeIdForStepNumber(SIX, ['s4'], 2.6)).toBe('s3');
  });

  it('agrees with one step’s Position (`indexForStepNumber`)', () => {
    const trailing = insertSteps(SIX, [turn('t3')], SIX.steps.length);
    for (const document of [SIX, trailing]) {
      for (const id of ['s1', 's3', 's6']) {
        for (let number = 0; number <= 7; number += 1) {
          const block = moveStepsToNumber(document, [id], number);
          const single = moveStep(document, id, indexForStepNumber(document, id, number));
          expect(ids(block), `${id} to ${number}`).toEqual(ids(single));
        }
      }
    }
  });
});

describe('nudgeSteps', () => {
  it('moves each run one entry earlier or later, a split selection staying split', () => {
    expect(ids(nudgeSteps(SIX, ['s3', 's4', 's6'], -1))).toEqual([
      's1',
      't1',
      's3',
      's4',
      's2',
      't2',
      's6',
      's5',
    ]);
    expect(ids(nudgeSteps(SIX, ['s1', 's3'], 1))).toEqual([
      't1',
      's1',
      's2',
      's4',
      's3',
      't2',
      's5',
      's6',
    ]);
  });

  it('moves one entry as one step’s Move Earlier and Later do, a turn included', () => {
    for (const id of ids(SIX)) {
      const at = stepIndex(SIX, id);
      if (at > 0) expect(ids(nudgeSteps(SIX, [id], -1))).toEqual(ids(moveStep(SIX, id, at - 1)));
      if (at < SIX.steps.length - 1)
        expect(ids(nudgeSteps(SIX, [id], 1))).toEqual(ids(moveStep(SIX, id, at + 1)));
    }
  });

  it('moves nothing when the first or last selected entry is already at that edge', () => {
    expect(nudgeSteps(SIX, ['s1', 's4'], -1)).toBe(SIX);
    expect(nudgeSteps(SIX, ['s3', 's6'], 1)).toBe(SIX);
    expect(nudgeSteps(SIX, [], 1)).toBe(SIX);
    expect(canNudgeSteps(SIX, ['s1', 's4'], -1)).toBe(false);
    expect(canNudgeSteps(SIX, ['s1', 's4'], 1)).toBe(true);
    expect(canNudgeSteps(SIX, ['missing'], 1)).toBe(false);
  });

  it('tells the page rules which runs swapped with which entry', () => {
    expect(orderGestureBetween(SIX, nudgeSteps(SIX, ['s3', 's4', 's6'], -1))).toEqual({
      kind: 'nudged',
      direction: -1,
      swaps: [
        { run: ['s3', 's4'], past: 's2' },
        { run: ['s6'], past: 's5' },
      ],
    });
  });
});

describe('duplicateSteps', () => {
  const counter = () => {
    let n = 0;
    return (kind: string) => `${kind}-copy-${(n += 1)}`;
  };

  it('puts each run’s copies right after that run, turns copied too, and names the copies in order', () => {
    const result = duplicateSteps(SIX, ['s2', 's3', 't2', 's5'], counter())!;
    expect(ids(result.document)).toEqual([
      's1',
      't1',
      's2',
      's3',
      'step-copy-1',
      'step-copy-2',
      's4',
      't2',
      's5',
      'turn-copy-3',
      'step-copy-4',
      's6',
    ]);
    expect(result.copyIds).toEqual(['step-copy-1', 'step-copy-2', 'turn-copy-3', 'step-copy-4']);
    expect(result.originalIds).toEqual(['s2', 's3', 't2', 's5']);
    // A copied turn is the turn it copies, under its own id.
    const copiedTurn = result.document.steps[9]!;
    expect(copiedTurn).toEqual({ ...turn('t2'), id: 'turn-copy-3' });
  });

  it('copies no turn right after a turn: a run from turn to turn without its first, a lone turn not at all', () => {
    const result = duplicateSteps(SIX, ['t1', 's2', 's3', 's4', 't2'], counter())!;
    expect(ids(result.document)).toEqual([
      's1',
      't1',
      's2',
      's3',
      's4',
      't2',
      'step-copy-1',
      'step-copy-2',
      'step-copy-3',
      'turn-copy-4',
      's5',
      's6',
    ]);
    expect(result.originalIds).toEqual(['s2', 's3', 's4', 't2']);
    // Turns alone copy nothing, and beside a step only the step is copied.
    expect(duplicateSteps(SIX, ['t1'])).toBeNull();
    expect(canDuplicateSteps(SIX, ['t1', 't2'])).toBe(false);
    const beside = duplicateSteps(SIX, ['t1', 's5'], counter())!;
    expect(beside.copyIds).toEqual(['step-copy-1']);
    expect(beside.originalIds).toEqual(['s5']);
  });

  it('copies every selection of a diagram with no turns in a row into one with none', () => {
    const all = ids(SIX);
    for (let mask = 1; mask < 1 << all.length; mask += 1) {
      const picked = all.filter((_, index) => mask & (1 << index));
      const result = duplicateSteps(SIX, picked, counter());
      expect(result !== null, picked.join(' ')).toBe(canDuplicateSteps(SIX, picked));
      if (!result) continue;
      const entries = result.document.steps;
      const twoInARow = entries.some(
        (entry, index) => index > 0 && isTurn(entry) && isTurn(entries[index - 1]!)
      );
      expect(twoInARow, picked.join(' ')).toBe(false);
      expect(result.originalIds).toHaveLength(result.copyIds.length);
    }
  });

  it('copies a step as Duplicate does: no page start of its own, its own annotation ids', () => {
    const started = diagram(
      step('s1'),
      { ...step('s2'), breakBefore: true, pageSteps: 4, text: 'Fold.' },
      step('s3')
    );
    const { document, copyIds } = duplicateSteps(started, ['s2'], counter())!;
    const copy = stepById(document, copyIds[0]!)!;
    expect(copy).toMatchObject({ breakBefore: false, text: 'Fold.', revision: 0 });
    expect(copy.pageSteps).toBeUndefined();
  });

  it('refuses a selection holding a newer build’s step or turn (D6), or naming none', () => {
    const withLocked = diagram(step('s1'), locked('lk'), step('s2'));
    expect(duplicateSteps(withLocked, ['s1', 'lk'])).toBeNull();
    expect(canDuplicateSteps(withLocked, ['s1', 'lk'])).toBe(false);
    const lockedTurn = { ...turn('lt'), unknown: { id: 'lt', kind: 'spin' } };
    expect(duplicateSteps(diagram(step('s1'), lockedTurn), ['lt'])).toBeNull();
    expect(duplicateSteps(SIX, ['missing'])).toBeNull();
    expect(canDuplicateSteps(SIX, ['s1', 't1'])).toBe(true);
  });
});
