import { describe, expect, it } from 'vitest';
import { precreaseAt, valleyAt } from '../document/foldSequence.fixtures';
import type { FoldRepeatOp } from '../document/foldSequenceDocument';
import { FOLD_PENDING_NODE, type FoldSessionNode } from '../session/foldSessionState';
import type { FoldPathEntry } from '../sequence/foldSequencePath';
import type { RepeatSymmetry } from './repeatGeometry';
import { repeatAxisIndex, repeatRange, sameRepeatLine, type RepeatRange } from './repeatRange';

/** A path entry, landed unless `pending`: the sheet for a null id. */
function entry(id: string | null, pending = false): FoldPathEntry {
  const session: FoldSessionNode = pending
    ? FOLD_PENDING_NODE
    : {
        ...FOLD_PENDING_NODE,
        status: 'ok',
        state: { generation: 1, id: id === null ? 0 : Number(id.slice(1)) },
        fingerprint: `fs1:${id}`,
        path: `fh1:${id}`,
      };
  return {
    id,
    key: id ?? 'sheet',
    node: null,
    kind: id === null ? 'sheet' : 'fold',
    number: null,
    status: session.status,
    session,
    branches: null,
  };
}

/** A landed Repeat step `id`, after `parent`, of the range `first` through `last`. */
function repeatOf(id: string, parent: string, first: string, last: string): FoldPathEntry {
  const op: FoldRepeatOp = {
    kind: 'repeat',
    source: { first, last, revision: `fh1:${last}` },
    parentState: `fs1:${parent}`,
    axis: { n: [1, 0], d: 0.5 },
    steps: [],
  };
  return { ...entry(id), node: { id, parent, op } };
}

const vertical: RepeatSymmetry = { sheet: { n: [1, 0], d: 0.5 }, side: 'same' };
const horizontal: RepeatSymmetry = { sheet: { n: [0, 1], d: 0.5 }, side: 'behind' };

describe('repeatRange', () => {
  const path = [entry(null), entry('s1'), entry('s2'), entry('s3')];

  it('runs from the step on screen alone, until a first step is chosen', () => {
    expect(repeatRange(path, 3, null, null)).toMatchObject({
      first: { id: 's3' },
      start: 3,
      last: { id: 's3' },
      end: 3,
      baseline: { id: 's2' },
      count: 1,
    });
    expect(repeatRange(path, 3, 's1', null)).toMatchObject({
      first: { id: 's1' },
      start: 1,
      last: { id: 's3' },
      baseline: { id: null },
      count: 3,
    });
    expect(repeatRange(path, 3, 's1', null)?.starts.map((each) => each.id)).toEqual([
      's1',
      's2',
      's3',
    ]);
  });

  it('starts at the step on screen when the first step chosen is past it, or off the path', () => {
    expect(repeatRange(path, 2, 's3', null)).toMatchObject({ first: { id: 's2' }, count: 1 });
    expect(repeatRange(path, 2, 'elsewhere', null)).toMatchObject({
      first: { id: 's2' },
      count: 1,
    });
  });

  it('ends at the last step chosen, before the step on screen, which the repeat is added after', () => {
    const range = repeatRange(path, 3, 's1', 's2');
    expect(range).toMatchObject({
      first: { id: 's1' },
      last: { id: 's2' },
      end: 2,
      baseline: { id: null },
      count: 2,
    });
    // A range of one, the step on screen two steps on.
    expect(repeatRange(path, 3, 's1', 's1')).toMatchObject({
      first: { id: 's1' },
      last: { id: 's1' },
      count: 1,
    });
    // It may end at its first step or any after it, through the step on screen.
    expect(range?.ends.map((each) => each.id)).toEqual(['s1', 's2', 's3']);
    expect(repeatRange(path, 3, 's2', null)?.ends.map((each) => each.id)).toEqual(['s2', 's3']);
  });

  it('ends at the step on screen when the last step chosen is before the first, past the step on screen, or off the path', () => {
    expect(repeatRange(path, 3, 's2', 's1')).toMatchObject({
      first: { id: 's2' },
      last: { id: 's3' },
      count: 2,
    });
    expect(repeatRange(path, 2, 's1', 's3')).toMatchObject({
      first: { id: 's1' },
      last: { id: 's2' },
      count: 2,
    });
    expect(repeatRange(path, 3, 's1', 'elsewhere')).toMatchObject({ last: { id: 's3' }, count: 3 });
  });

  it('offers only the starts a repeat can be prepared from, and none at the flat sheet or before the step lands', () => {
    const waiting = [entry(null), entry('s1', true), entry('s2'), entry('s3')];
    // Neither s1 (not landed) nor s2 (its parent has not) can start the range.
    expect(repeatRange(waiting, 3, 's1', null)?.starts.map((each) => each.id)).toEqual(['s3']);
    expect(repeatRange(waiting, 3, 's1', null)?.first.id).toBe('s3');
    expect(repeatRange(path, 0, null, null)).toBeNull();
    expect(repeatRange([entry(null), entry('s1', true)], 1, null, null)).toBeNull();
    // The step on screen still folding: there is nothing yet to add the repeat after.
    expect(repeatRange([entry(null), entry('s1'), entry('s2', true)], 2, 's1', 's1')).toBeNull();
  });

  it('offers no end past a step still folding', () => {
    const folding = [entry(null), entry('s1'), entry('s2', true), entry('s3')];
    expect(repeatRange(folding, 3, 's1', 's1')?.ends.map((each) => each.id)).toEqual(['s1']);
    // Through the step on screen, the range waits for the step between to land.
    expect(repeatRange(folding, 3, 's1', null)).toBeNull();
  });

  it('runs, with a Repeat on screen and no start chosen, over the range it repeated', () => {
    // s3 repeats s2 alone, s4 repeats s1 through s2: each range again, across another axis.
    const repeated = [
      entry(null),
      entry('s1'),
      entry('s2'),
      repeatOf('s3', 's2', 's2', 's2'),
      repeatOf('s4', 's3', 's1', 's2'),
    ];
    expect(repeatRange(repeated, 3, null, null)).toMatchObject({
      first: { id: 's2' },
      last: { id: 's2' },
      end: 2,
      baseline: { id: 's1' },
      count: 1,
    });
    expect(repeatRange(repeated, 4, null, null)).toMatchObject({
      first: { id: 's1' },
      last: { id: 's2' },
      baseline: { id: null },
      count: 2,
    });
    // It may still end anywhere from its first step through the step on screen, the Repeat itself among them.
    expect(repeatRange(repeated, 4, null, null)?.ends.map((each) => each.id)).toEqual([
      's1',
      's2',
      's3',
      's4',
    ]);
    expect(repeatRange(repeated, 4, null, 's3')).toMatchObject({
      first: { id: 's1' },
      last: { id: 's3' },
      count: 3,
    });
    // A start chosen wins, the Repeat on screen among the starts.
    expect(repeatRange(repeated, 3, 's1', 's1')).toMatchObject({
      first: { id: 's1' },
      last: { id: 's1' },
      count: 1,
    });
    expect(repeatRange(repeated, 3, 's3', 's3')).toMatchObject({
      first: { id: 's3' },
      last: { id: 's3' },
      count: 1,
    });
    // A start off the path is none chosen.
    expect(repeatRange(repeated, 3, 'elsewhere', null)).toMatchObject({
      first: { id: 's2' },
      last: { id: 's2' },
    });
  });

  it('runs from a Repeat on screen alone when the range it repeated cannot start now', () => {
    // Its first step gone from the path.
    expect(
      repeatRange([entry(null), entry('s1'), repeatOf('s2', 's1', 'gone', 's1')], 2, null, null)
    ).toMatchObject({ first: { id: 's2' }, last: { id: 's2' } });
    // Its last step gone, or before its first.
    expect(
      repeatRange(
        [entry(null), entry('s1'), entry('s2'), repeatOf('s3', 's2', 's2', 'gone')],
        3,
        null,
        null
      )
    ).toMatchObject({ first: { id: 's3' }, count: 1 });
    expect(
      repeatRange(
        [entry(null), entry('s1'), entry('s2'), repeatOf('s3', 's2', 's2', 's1')],
        3,
        null,
        null
      )
    ).toMatchObject({ first: { id: 's3' }, count: 1 });
    // Its first step's parent still folding: no start there.
    expect(
      repeatRange(
        [entry(null), entry('s1', true), entry('s2'), repeatOf('s3', 's2', 's2', 's2')],
        3,
        null,
        null
      )
    ).toMatchObject({ first: { id: 's3' }, count: 1 });
    // A step of it still folding: no end there.
    const folding = [
      entry(null),
      entry('s1'),
      entry('s2', true),
      entry('s3'),
      repeatOf('s4', 's3', 's1', 's2'),
    ];
    expect(repeatRange(folding, 4, null, null)).toMatchObject({ first: { id: 's4' }, count: 1 });
  });
});

describe('a range part way along the path (fold-insert-step D7)', () => {
  /** A landed precrease step `id`, after `parent`. */
  const precrease = (id: string, parent: string | null): FoldPathEntry => ({
    ...entry(id),
    node: { id, parent, op: precreaseAt(0.25) },
  });
  /** A landed valley fold step `id`, after `parent`. */
  const fold = (id: string, parent: string | null): FoldPathEntry => ({
    ...entry(id),
    node: { id, parent, op: valleyAt(0.5) },
  });
  // sheet → p1 → p2 → f3 → p4 → f5
  const path = [
    entry(null),
    precrease('p1', null),
    precrease('p2', 'p1'),
    fold('f3', 'p2'),
    precrease('p4', 'f3'),
    fold('f5', 'p4'),
  ];
  const ids = (entries: readonly FoldPathEntry[] | undefined) => entries?.map((each) => each.id);

  it('runs from the precrease on screen alone, or else from the last precrease before it', () => {
    expect(repeatRange(path, 2, null, null, true)).toMatchObject({
      first: { id: 'p2' },
      last: { id: 'p2' },
      baseline: { id: 'p1' },
      count: 1,
    });
    // A fold on screen: the precrease before it, which the repeat goes in after it with.
    expect(repeatRange(path, 3, null, null, true)).toMatchObject({
      first: { id: 'p2' },
      last: { id: 'p2' },
      count: 1,
    });
    expect(repeatRange(path, 5, null, null, true)).toMatchObject({
      first: { id: 'p4' },
      last: { id: 'p4' },
      baseline: { id: 'f3' },
    });
  });

  it('starts and ends only at precreases, and never runs past a fold', () => {
    const range = repeatRange(path, 5, 'p1', null, true);
    expect(ids(range?.starts)).toEqual(['p1', 'p2', 'p4']);
    // From p1 it may end at p1 or p2: f3 is no precrease, so no range from p1 holds it or p4.
    expect(ids(range?.ends)).toEqual(['p1', 'p2']);
    expect(range).toMatchObject({ first: { id: 'p1' }, last: { id: 'p2' }, count: 2 });
    expect(repeatRange(path, 5, 'p1', 'p4', true)).toMatchObject({ last: { id: 'p2' } });
    // A fold chosen as the first step gives way to the default.
    expect(repeatRange(path, 5, 'f3', null, true)).toMatchObject({ first: { id: 'p4' } });
  });

  it('is null where no precrease comes at or before the step on screen', () => {
    const folds = [entry(null), fold('f1', null), fold('f2', 'f1'), precrease('p3', 'f2')];
    expect(repeatRange(folds, 2, null, null, true)).toBeNull();
    expect(repeatRange(folds, 2, null, null)).toMatchObject({ first: { id: 'f2' } });
    // A Repeat on screen whose range holds a fold: the range it repeated is not offered part way.
    const repeated = [...folds.slice(0, 3), repeatOf('r3', 'f2', 'f1', 'f2')];
    expect(repeatRange(repeated, 3, null, null, true)).toBeNull();
  });
});

describe('a range through a 3D state (fold-3d-repeat R1)', () => {
  /** A landed step whose state is 3D: a flap left standing. */
  const raised = (id: string): FoldPathEntry => {
    const flat = entry(id);
    const session = { ...flat.session, summary: { spatial: true } } as unknown as FoldSessionNode;
    return { ...flat, session };
  };
  // s2 raises a flap, s3 folds it flat again, s4 folds on.
  const path = [entry(null), entry('s1'), raised('s2'), entry('s3'), entry('s4')];
  const ids = (list: readonly { id: string | null }[] | undefined) => list?.map((each) => each.id);

  it('starts at any landed step, a 3D one and one folded from it among them, its axes found on a 3D state', () => {
    const range = repeatRange(path, 4, null, null);
    expect(ids(range?.starts)).toEqual(['s1', 's2', 's3', 's4']);
    expect(range).toMatchObject({ first: { id: 's4' }, last: { id: 's4' }, count: 1 });
    // The raise itself, from the flat state before it.
    expect(repeatRange(path, 4, 's2', null)).toMatchObject({
      first: { id: 's2' },
      baseline: { id: 's1' },
      last: { id: 's4' },
      count: 3,
    });
    // The step folded flat from it: the range starts on the 3D state.
    expect(repeatRange(path, 4, 's3', null)).toMatchObject({
      first: { id: 's3' },
      baseline: { id: 's2' },
      count: 2,
    });
  });

  it('ends at any step through the one on screen, past a 3D step or at one', () => {
    const range = repeatRange(path, 4, 's1', null);
    expect(ids(range?.ends)).toEqual(['s1', 's2', 's3', 's4']);
    expect(range).toMatchObject({ first: { id: 's1' }, last: { id: 's4' }, count: 4 });
    expect(repeatRange(path, 4, 's1', 's2')).toMatchObject({
      first: { id: 's1' },
      last: { id: 's2' },
      end: 2,
      count: 2,
    });
  });

  it('has a range with a 3D step on screen: the step alone, or the range a Repeat on screen repeated', () => {
    expect(repeatRange(path, 2, null, null)).toMatchObject({
      first: { id: 's2' },
      last: { id: 's2' },
      baseline: { id: 's1' },
      count: 1,
    });
    // A wall raised, then repeated across a diagonal: the Repeat on screen stands too, and offers the wall again.
    const walls = [
      entry(null),
      entry('s1'),
      raised('s2'),
      { ...repeatOf('s3', 's2', 's2', 's2'), session: raised('s3').session },
    ];
    const again = repeatRange(walls, 3, null, null);
    expect(again).toMatchObject({
      first: { id: 's2' },
      last: { id: 's2' },
      baseline: { id: 's1' },
      count: 1,
    });
    expect(ids(again?.ends)).toEqual(['s2', 's3']);
  });

  it('reads no summary: a path with 3D steps has every range it would have if they lay flat', () => {
    const flat = [entry(null), entry('s1'), entry('s2'), entry('s3'), entry('s4')];
    const shape = (range: RepeatRange | null) =>
      range && {
        ...range,
        starts: ids(range.starts),
        ends: ids(range.ends),
        first: range.first.id,
        last: range.last.id,
        baseline: range.baseline.id,
      };
    const chosen = [null, 's1', 's2', 's3', 's4', 'elsewhere'];
    for (let cursor = 0; cursor < flat.length; cursor++) {
      for (const first of chosen) {
        for (const last of chosen) {
          expect(
            shape(repeatRange(path, cursor, first, last)),
            `${cursor} ${first} ${last}`
          ).toEqual(shape(repeatRange(flat, cursor, first, last)));
        }
      }
    }
  });
});

describe('the axis Repeat takes', () => {
  it('is the one last chosen while the range has it, else the first, else none', () => {
    expect(repeatAxisIndex([vertical, horizontal], horizontal.sheet)).toBe(1);
    // Written the other way round, it is the same line.
    expect(repeatAxisIndex([vertical, horizontal], { n: [0, -1], d: -0.5 })).toBe(1);
    expect(repeatAxisIndex([vertical], horizontal.sheet)).toBe(0);
    expect(repeatAxisIndex([vertical, horizontal], null)).toBe(0);
    expect(repeatAxisIndex([], vertical.sheet)).toBe(-1);
  });

  it('compares lines within Repeat’s tolerance, whichever way each is written', () => {
    expect(sameRepeatLine({ n: [1, 0], d: 0.5 }, { n: [-1, 0], d: -0.5 })).toBe(true);
    expect(sameRepeatLine({ n: [1, 0], d: 0.5 }, { n: [1, 0], d: 0.5 + 1e-4 })).toBe(false);
  });
});
