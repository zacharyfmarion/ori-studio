import { describe, expect, it } from 'vitest';
import { FOLD_PENDING_NODE, type FoldSessionNode } from '../session/foldSessionState';
import type { FoldPathEntry } from '../sequence/foldSequencePath';
import { repeatPaper } from './repeatPaper';

/** A landed path entry, its state 3D when `raised`; the sheet for a null id. */
function entry(id: string | null, raised = false): FoldPathEntry {
  const session = {
    ...FOLD_PENDING_NODE,
    status: 'ok',
    state: { generation: 1, id: id === null ? 0 : Number(id.slice(1)) },
    summary: raised ? { spatial: true } : {},
  } as unknown as FoldSessionNode;
  return {
    id,
    key: id ?? 'sheet',
    node: null,
    kind: id === null ? 'sheet' : 'fold',
    number: null,
    status: 'ok',
    session,
    branches: null,
  };
}

/** The sheet, then `s1`… with the steps named in `raised` 3D. */
function path(count: number, ...raised: number[]): FoldPathEntry[] {
  return [
    entry(null),
    ...Array.from({ length: count }, (_, k) => entry(`s${k + 1}`, raised.includes(k + 1))),
  ];
}

/** `entries` with the step at `index` not landed yet: pending, its summary unknown. */
function landing(entries: FoldPathEntry[], index: number): FoldPathEntry[] {
  return entries.map((landed, k) =>
    k === index ? { ...landed, status: 'pending', session: FOLD_PENDING_NODE } : landed
  );
}

describe('repeatPaper (fold-3d-repeat R19)', () => {
  it('is flat while every state the preparation reads is flat', () => {
    expect(repeatPaper(path(3), { start: 1, end: 3 }, 3)).toBe('flat');
  });

  it('is told nothing by a 3D step it does not read: before the state before the range, or after the step it is added after', () => {
    expect(repeatPaper(path(4, 1), { start: 3, end: 3 }, 3)).toBe('flat');
    expect(repeatPaper(path(4, 4), { start: 2, end: 3 }, 3)).toBe('flat');
    // A range that ended earlier, the step it is added after the last read: the steps between are not.
    expect(repeatPaper(path(4, 3), { start: 1, end: 2 }, 4)).toBe('flat');
  });

  it('counts a state it reads whose summary is not known yet as flat', () => {
    // The state before the range, a step of the range, the step it is added after.
    expect(repeatPaper(landing(path(3), 1), { start: 2, end: 3 }, 3)).toBe('flat');
    expect(repeatPaper(landing(path(3), 2), { start: 1, end: 3 }, 3)).toBe('flat');
    expect(repeatPaper(landing(path(3), 3), { start: 1, end: 2 }, 3)).toBe('flat');
    // One still landing says nothing of the rest: a 3D one read beside it still makes it 3d.
    expect(repeatPaper(landing(path(3, 3), 2), { start: 1, end: 3 }, 3)).toBe('3d');
  });

  it('is 3d where the range lands, passes through or starts from a 3D state', () => {
    // T1: the range lands 3D, and the repeat is added after it.
    expect(repeatPaper(path(1, 1), { start: 1, end: 1 }, 1)).toBe('3d');
    // T5: through 3D and back flat.
    expect(repeatPaper(path(2, 1), { start: 1, end: 2 }, 2)).toBe('3d');
    // A range that starts on a 3D model: the state before it.
    expect(repeatPaper(path(3, 1), { start: 2, end: 3 }, 3)).toBe('3d');
  });

  it('is 3d where the step it is added after is 3D, its range flat (T12), and where the range ended earlier', () => {
    expect(repeatPaper(path(2, 2), { start: 1, end: 1 }, 2)).toBe('3d');
    // A range that went through 3D, repeated onto flat paper after it was laid flat: through 3D again.
    expect(repeatPaper(path(4, 3), { start: 3, end: 3 }, 4)).toBe('3d');
  });
});
