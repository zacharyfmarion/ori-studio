import { describe, expect, it } from 'vitest';
import type { FoldNodeReplay, FoldReplayProgress, FoldStepStatus } from '../document/foldReplay';
import { sequenceOf, step } from '../document/foldSequence.fixtures';
import { foldInsertViolations } from './foldRebase.fixtures';

/** A settled replay whose steps read as given. */
function replay(statuses: Readonly<Record<string, FoldStepStatus>>): FoldReplayProgress<number> {
  const node = (status: FoldStepStatus): FoldNodeReplay<number> => ({
    status,
    path: `path-${status}` as FoldNodeReplay<number>['path'],
    state: status === 'ok' || status === 'changed' ? 1 : null,
    fingerprint: null,
    refusal: null,
  });
  return {
    loadId: 1,
    sequenceId: 'fold-a',
    sheet: node('ok'),
    steps: new Map(Object.entries(statuses).map(([id, status]) => [id, node(status)])),
    done: true,
  };
}

/** A chain of steps by id, each under the one before. */
const chain = (ids: readonly string[]) =>
  sequenceOf(ids.map((id, index) => step(id, ids[index - 1] ?? null)));

describe('foldInsertViolations: what Insert anyway wrote, held to D9 over a fresh replay', () => {
  it('holds a step that was OK to OK, and one that was Changed to folding (D9)', () => {
    const old = replay({ a: 'ok', b: 'ok', c: 'ok', d: 'changed', e: 'changed', f: 'broken' });
    const now = replay({ a: 'ok', b: 'changed', c: 'broken', d: 'broken', e: 'ok', f: 'broken' });
    const written = chain(['a', 'b', 'c', 'd', 'e', 'f']);
    expect(
      foldInsertViolations({ old, deleted: new Set(), written, now }).map(({ what, id, now }) => ({
        what,
        id,
        now,
      }))
    ).toEqual([
      { what: 'not_ok', id: 'b', now: 'changed' },
      { what: 'not_ok', id: 'c', now: 'broken' },
      // A Changed step may fold as it was saved again, never break.
      { what: 'broken', id: 'd', now: 'broken' },
    ]);
  });

  it('finds a step it deletes still there, and nothing of one gone', () => {
    const old = replay({ a: 'ok', b: 'ok', c: 'ok' });
    const kept = foldInsertViolations({
      old,
      deleted: new Set(['b', 'c']),
      written: chain(['a', 'b']),
      now: replay({ a: 'ok', b: 'ok' }),
    });
    expect(kept.map(({ what, id }) => ({ what, id }))).toEqual([{ what: 'kept', id: 'b' }]);
  });
});
