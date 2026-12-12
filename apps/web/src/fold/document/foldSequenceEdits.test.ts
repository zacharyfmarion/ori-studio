import { describe, expect, it } from 'vitest';

import {
  FOLD_OP_KINDS,
  isLockedStep,
  rectangleShape,
  type FoldLockedStep,
  type FoldMark,
  type FoldOp,
  type FoldRepeatOp,
  type FoldReturnOp,
  type FoldSequenceDocument,
  type FoldStep,
} from './foldSequenceDocument';
import { readFoldSequence } from './foldSequenceFile';
import {
  appendFoldStep,
  canInsertFoldOp,
  deleteFoldStep,
  foldInsertDeletes,
  foldInsertTarget,
  insertFoldStep,
  setFoldMarks,
  setFoldPaperShape,
  setFoldPaperStyle,
  setFoldSequenceTitle,
  setFoldStartSide,
  setFoldStepNote,
  type FoldInsertDraft,
  type FoldInsertLater,
  type FoldStepRepin,
} from './foldSequenceEdits';
import { childrenOf, foldStepTree } from './foldStepTree';
import { builtInPaperPreset } from '../../lib/paper/paperPresets';
import {
  precreaseAt,
  sequenceOf,
  sequentialIds,
  step,
  valleyAt,
  writtenSequence,
} from './foldSequence.fixtures';

const locked: FoldLockedStep = {
  id: 'l',
  parent: 'a',
  unknown: { id: 'l', parent: 'a', op: { kind: 'sink' } },
};
const document = () =>
  sequenceOf([step('a', null), step('b', 'a', valleyAt(0.25)), locked, step('m', 'l')]);
const mark: FoldMark = {
  id: 'fmark-9',
  from: [0, 0],
  to: [1, 0],
  divide: { mode: 'count', parts: 3 },
};
const ids = (steps: readonly { id: string }[]) => steps.map((node) => node.id);

describe('appendFoldStep', () => {
  it('appends a step under its parent, making a branch at a step that has children', () => {
    const committed = appendFoldStep(
      document(),
      { parent: 'a', op: valleyAt(0.6), expect: 'fs1:0000000000000000' },
      sequentialIds()
    )!;
    expect(committed.id).toBe('fstep-1');
    expect(ids(committed.document.steps)).toEqual(['a', 'b', 'l', 'm', 'fstep-1']);
    expect(committed.document.steps[4]).toEqual({
      id: 'fstep-1',
      parent: 'a',
      op: valleyAt(0.6),
      expect: 'fs1:0000000000000000',
    });
  });

  it('commits from the flat sheet', () => {
    expect(
      appendFoldStep(document(), { parent: null, op: valleyAt(0.6) })?.document.steps
    ).toHaveLength(5);
  });

  it('refuses a parent the sequence does not hold, or one that is locked', () => {
    for (const parent of ['missing', 'l', 'm']) {
      expect(appendFoldStep(document(), { parent, op: valleyAt(0.6) }), parent).toBeNull();
    }
  });

  it('adopts a sheet with the first step of an empty sequence, in the same edit (plan D16)', () => {
    const rectangle = rectangleShape(1, 0.5)!;
    const empty = { ...sequenceOf([]), sheetMarks: [mark] };
    const adopted = appendFoldStep(
      empty,
      { parent: null, op: valleyAt(0.25), adopt: rectangle },
      sequentialIds()
    )!;
    expect(adopted.document.paper).toEqual({ shape: rectangle, startSide: 'front' });
    // The shape changed, so the marks made on the old sheet go, as a change of shape takes them.
    expect(adopted.document.sheetMarks).toBeUndefined();
    // What the step stores is the op, never the sheet it adopted.
    expect(adopted.document.steps).toEqual([{ id: 'fstep-1', parent: null, op: valleyAt(0.25) }]);

    // The same shape is no change of shape: the marks stay.
    const square = appendFoldStep(empty, {
      parent: null,
      op: valleyAt(0.25),
      adopt: { kind: 'square' },
    })!;
    expect(square.document.paper).toBe(empty.paper);
    expect(square.document.sheetMarks).toEqual([mark]);
  });

  it('refuses to adopt a sheet for a sequence that already has steps, or for a step after another', () => {
    const adopt = rectangleShape(1, 0.5)!;
    expect(appendFoldStep(document(), { parent: null, op: valleyAt(0.6), adopt })).toBeNull();
    expect(appendFoldStep(document(), { parent: 'a', op: valleyAt(0.6), adopt })).toBeNull();
  });

  it('appends every op and choice the file keeps, of every kind', () => {
    const steps = readFoldSequence(writtenSequence())!.document.steps.filter(
      (node): node is FoldStep => !isLockedStep(node)
    );
    expect(new Set(steps.map((node) => node.op.kind))).toEqual(
      new Set(FOLD_OP_KINDS.filter((kind) => kind !== 'tuck'))
    );
    for (const node of steps) {
      const history = node.op.kind === 'unfold-to' ? [step('a', null)] : [];
      const draft = {
        parent: history.at(-1)?.id ?? null,
        op: node.op,
        ...(node.choices ? { choices: node.choices } : {}),
      };
      expect(
        appendFoldStep(sequenceOf(history), draft)?.document.steps.at(-1),
        node.id
      ).toMatchObject(draft);
    }
  });

  it('refuses a step the file would not keep as it folds: it would come back locked, or folding otherwise', () => {
    const model = { via: 'model', line: { n: [0, 1], d: 0.5 } };
    const reverse = {
      kind: 'inside-reverse',
      line: valleyAt(0.5).line,
      moving: [0.5, 0.9],
      seed: { scope: 'all' },
    };
    const tuck = {
      kind: 'tuck',
      line: valleyAt(0.5).line,
      direction: 'valley',
      seed: { scope: 'flaps', at: [[0.5, 0.9]] },
      target: [0.5, 0.25],
    };
    const ops = [
      // The tools' line in the parent's model frame, which the document never writes, and its side.
      { kind: 'valley', line: model, side: 'positive', seed: { scope: 'all' } },
      { ...reverse, line: model },
      {
        kind: 'crimp',
        line: valleyAt(0.5).line,
        second: model,
        crimp: 'inside',
        moving: [0.5, 0.9],
        seed: { scope: 'all' },
      },
      // The tools' other additions, which change how the step folds.
      { ...valleyAt(0.5), closure: 'refuse' },
      { ...tuck, placement: { placement: 'on_top' } },
    ];
    for (const op of ops) {
      expect(
        appendFoldStep(document(), { parent: 'a', op: op as unknown as FoldOp }),
        JSON.stringify(op)
      ).toBeNull();
    }
    // Choices the file would not read: a root whose normal is no direction.
    const choices = { root: { n: [0, 0] as [number, number], d: 0.5 } };
    expect(appendFoldStep(document(), { parent: 'a', op: valleyAt(0.6), choices })).toBeNull();
  });
});

/** A at the sheet; B and C under A (C the newer); D under B; E at the sheet beside A. */
const forked = () =>
  sequenceOf([
    step('a', null, valleyAt(0.5)),
    step('b', 'a', valleyAt(0.25), { note: 'Kept.', expect: 'fs1:000000000000000b' }),
    step('c', 'a', valleyAt(0.75)),
    step('d', 'b', valleyAt(0.1)),
    step('e', null, valleyAt(0.3)),
  ]);

describe('canInsertFoldOp', () => {
  it('lets any one step go in part way, of every kind but a Repeat not yet prepared (D2, D8)', () => {
    expect(canInsertFoldOp(precreaseAt(0.5))).toBe(true);
    for (const kind of FOLD_OP_KINDS.filter((known) => known !== 'repeat')) {
      expect(canInsertFoldOp({ kind }), kind).toBe(true);
    }
  });

  it('lets a Repeat go in part way whatever it repeats, as the one step it is saved as (D8)', () => {
    const repeatOf = (...ops: FoldOp[]): FoldRepeatOp => ({
      kind: 'repeat',
      source: { first: 'a', last: 'b', revision: 'fh1:r' },
      parentState: 'fs1:p',
      axis: { n: [1, 0], d: 0.5 },
      steps: ops.map((op, k) => ({ op, expect: `fs1:${k}`, sourceStep: 'a' })),
    });
    expect(canInsertFoldOp(repeatOf(precreaseAt(0.25)))).toBe(true);
    expect(canInsertFoldOp(repeatOf(precreaseAt(0.25), precreaseAt(0.75)))).toBe(true);
    expect(canInsertFoldOp(repeatOf(precreaseAt(0.25), valleyAt(0.75)))).toBe(true);
    expect(canInsertFoldOp(repeatOf(valleyAt(0.75)))).toBe(true);
    // One with nothing in it, and one known only by its kind, its entries not prepared yet.
    expect(canInsertFoldOp(repeatOf())).toBe(false);
    expect(canInsertFoldOp({ kind: 'repeat' })).toBe(false);
  });
});

describe('foldInsertTarget', () => {
  it('appends at the tip of the path', () => {
    expect(foldInsertTarget(forked(), { a: 'b' }, 'd')).toEqual({ status: 'append' });
    expect(foldInsertTarget(forked(), {}, 'c')).toEqual({ status: 'append' });
  });

  it('inserts before the next step on the path, part way along', () => {
    expect(foldInsertTarget(forked(), { '': 'a', a: 'b' }, 'b')).toEqual({
      status: 'insert',
      before: 'd',
    });
  });

  it('inserts before the active child at a fork, or the newest child where none is named', () => {
    expect(foldInsertTarget(forked(), { a: 'b' }, 'a')).toEqual({ status: 'insert', before: 'b' });
    expect(foldInsertTarget(forked(), {}, 'a')).toEqual({ status: 'insert', before: 'c' });
    expect(foldInsertTarget(forked(), { a: 'gone' }, 'a')).toEqual({
      status: 'insert',
      before: 'c',
    });
  });

  it('inserts from the flat sheet, before its active step', () => {
    expect(foldInsertTarget(forked(), { '': 'a' }, null)).toEqual({
      status: 'insert',
      before: 'a',
    });
    expect(foldInsertTarget(forked(), {}, null)).toEqual({ status: 'insert', before: 'e' });
    expect(foldInsertTarget(sequenceOf([]), {}, null)).toEqual({ status: 'append' });
  });

  it('is locked when the next step, or any step under it, is a newer build’s', () => {
    // Under A: B, and the locked L (the newer), with M under L.
    expect(foldInsertTarget(document(), {}, 'a')).toEqual({ status: 'locked', before: 'l' });
    expect(foldInsertTarget(document(), {}, null)).toEqual({ status: 'locked', before: 'a' });
    expect(foldInsertTarget(document(), { a: 'b' }, 'a')).toEqual({
      status: 'insert',
      before: 'b',
    });
  });
});

describe('insertFoldStep', () => {
  const x = precreaseAt(0.5);
  const landedAt = 'fs1:00000000000000aa';
  const draft = (
    after: string | null,
    before: string,
    rest: Partial<FoldInsertDraft> = {}
  ): FoldInsertDraft => ({ after, before, op: x, expect: landedAt, ...rest });
  const repin = (
    expected: FoldOp,
    op: FoldOp,
    expect: string | undefined = undefined
  ): FoldStepRepin => ({ expected, op, choices: undefined, expect });
  /** Nothing re-pinned, nothing deleted: the steps under X folded as they were. */
  const NONE: FoldInsertLater = { repins: new Map(), deletes: [] };
  const repinning = (entries: readonly (readonly [string, FoldStepRepin])[]): FoldInsertLater => ({
    repins: new Map(entries),
    deletes: [],
  });

  it('puts X in the slot of the step it goes in before, so a fork’s siblings keep their order', () => {
    const inserted = insertFoldStep(forked(), draft('a', 'b'), NONE, sequentialIds())!;
    expect(inserted.id).toBe('fstep-1');
    expect(ids(inserted.document.steps)).toEqual(['a', 'fstep-1', 'b', 'c', 'd', 'e']);
    expect(inserted.document.steps[1]).toEqual({
      id: 'fstep-1',
      parent: 'a',
      op: x,
      expect: landedAt,
    });
    const tree = foldStepTree(inserted.document.steps);
    expect(ids(childrenOf(tree, 'a'))).toEqual(['fstep-1', 'c']);
    expect(ids(childrenOf(tree, 'fstep-1'))).toEqual(['b']);
  });

  it('moves the step under X, applies the re-pins, and leaves every other step alone', () => {
    const original = forked();
    const moved = { ...valleyAt(0.1), moving: [0.5, 0.6] as const };
    const inserted = insertFoldStep(
      original,
      draft('a', 'b'),
      repinning([['d', repin(valleyAt(0.1), moved, 'fs1:000000000000000d')]]),
      sequentialIds()
    )!;
    const [a, , b, c, d, e] = inserted.document.steps;
    expect(a).toBe(original.steps[0]);
    expect(c).toBe(original.steps[2]);
    expect(e).toBe(original.steps[4]);
    expect(b).toEqual({ ...original.steps[1], parent: 'fstep-1' });
    expect(d).toEqual({ id: 'd', parent: 'b', op: moved, expect: 'fs1:000000000000000d' });
  });

  it('re-pins the step it goes in before too, which keeps its note, marks and spread', () => {
    const marks = [mark];
    const spread = 'off' as const;
    const original = sequenceOf([
      step('a', null, valleyAt(0.5)),
      step('b', 'a', valleyAt(0.25), {
        choices: { root: { n: [0, 1], d: 0.25 } },
        expect: 'fs1:000000000000000b',
        note: 'Kept.',
        marks,
        spread,
      }),
    ]);
    const inserted = insertFoldStep(
      original,
      draft('a', 'b'),
      repinning([['b', repin(valleyAt(0.25), valleyAt(0.25), 'fs1:00000000000000bb')]]),
      () => 'x'
    )!;
    // Final values, not a patch: the choices it no longer has are gone.
    expect(inserted.document.steps[2]).toEqual({
      id: 'b',
      parent: 'x',
      op: valleyAt(0.25),
      expect: 'fs1:00000000000000bb',
      note: 'Kept.',
      marks,
      spread,
    });
  });

  it('inserts from the flat sheet', () => {
    const original = forked();
    const inserted = insertFoldStep(original, draft(null, 'a'), NONE, () => 'x')!;
    expect(inserted.document.steps.slice(0, 2)).toEqual([
      { id: 'x', parent: null, op: x, expect: landedAt },
      { ...original.steps[0], parent: 'x' },
    ]);
  });

  it('refuses a step that the one it goes in before does not fold from, or that is gone', () => {
    expect(insertFoldStep(forked(), draft('b', 'c'), NONE)).toBeNull();
    expect(insertFoldStep(forked(), draft(null, 'b'), NONE)).toBeNull();
    expect(insertFoldStep(forked(), draft('a', 'missing'), NONE)).toBeNull();
    const orphaned: FoldSequenceDocument = { ...forked(), steps: [step('b', 'a', valleyAt(0.25))] };
    expect(insertFoldStep(orphaned, draft('a', 'b'), NONE)).toBeNull();
  });

  it('refuses when a step at or under the one it goes in before is locked', () => {
    expect(insertFoldStep(document(), draft('a', 'l'), NONE)).toBeNull();
    expect(insertFoldStep(document(), draft(null, 'a'), NONE)).toBeNull();
    expect(insertFoldStep(document(), draft('a', 'b'), NONE)).not.toBeNull();
  });

  it('refuses a re-pin of a step that holds another op now, or of a step outside what moves', () => {
    const stale = repin(valleyAt(0.9), valleyAt(0.1));
    expect(insertFoldStep(forked(), draft('a', 'b'), repinning([['d', stale]]))).toBeNull();
    const sibling = repin(valleyAt(0.75), valleyAt(0.75), 'fs1:000000000000000c');
    expect(insertFoldStep(forked(), draft('a', 'b'), repinning([['c', sibling]]))).toBeNull();
    expect(insertFoldStep(forked(), draft('a', 'b'), repinning([['missing', sibling]]))).toBeNull();
    const above = repin(valleyAt(0.5), valleyAt(0.5));
    expect(insertFoldStep(forked(), draft('a', 'b'), repinning([['a', above]]))).toBeNull();
  });

  it('refuses an Unfold to step that would lose its return, and keeps one that had none', () => {
    const back: FoldReturnOp = {
      kind: 'unfold-to',
      target: 'a',
      source: {
        path: 'fh1:0000000000000001',
        state: 'fs1:0000000000000001',
        targetState: 'fs1:0000000000000002',
      },
    };
    const returning = (op: FoldReturnOp) =>
      sequenceOf([
        step('a', null, valleyAt(0.5)),
        step('b', 'a', valleyAt(0.25)),
        step('s', 'a', valleyAt(0.75)),
        step('r', 'b', op),
      ]);
    expect(insertFoldStep(returning(back), draft('a', 'b'), NONE)).not.toBeNull();
    const resourced = repin(back, {
      ...back,
      source: { ...back.source, state: 'fs1:0000000000000003' },
    });
    expect(
      insertFoldStep(returning(back), draft('a', 'b'), repinning([['r', resourced]]))
    ).not.toBeNull();
    const astray = repin(back, { ...back, target: 's' });
    expect(insertFoldStep(returning(back), draft('a', 'b'), repinning([['r', astray]]))).toBeNull();
    // One that could not return before is not the insert's doing: its replay breaks it as before.
    expect(
      insertFoldStep(returning({ ...back, target: 's' }), draft('a', 'b'), NONE)
    ).not.toBeNull();
  });

  it('puts a fold in as it puts a precrease in (D8)', () => {
    const fold = insertFoldStep(
      forked(),
      draft('a', 'b', { op: valleyAt(0.6) }),
      NONE,
      () => 'x'
    )!;
    expect(fold.document.steps[1]).toEqual({
      id: 'x',
      parent: 'a',
      op: valleyAt(0.6),
      expect: landedAt,
    });
    expect(fold.document.steps[2]).toMatchObject({ id: 'b', parent: 'x' });
    const turn = insertFoldStep(
      forked(),
      draft('a', 'b', { op: { kind: 'turn', axis: 'vertical' } }),
      NONE,
      () => 'x'
    );
    expect(turn?.document.steps[1]).toMatchObject({ id: 'x', op: { kind: 'turn' } });
  });

  it('refuses an Unfold to step put in that returns to no step above it', () => {
    const returning = (target: string): FoldReturnOp => ({
      kind: 'unfold-to',
      target,
      source: {
        path: 'fh1:0000000000000001',
        state: 'fs1:0000000000000001',
        targetState: 'fs1:0000000000000002',
      },
    });
    // X between b and d. Back to a, above b: kept. Back to b, its own parent, to c on
    // another branch, or to d, which now folds from X: not.
    const between = (target: string) =>
      insertFoldStep(forked(), draft('b', 'd', { op: returning(target) }), NONE);
    expect(between('a')).not.toBeNull();
    for (const target of ['b', 'c', 'd']) expect(between(target), target).toBeNull();
  });

  it('refuses an op that cannot go in part way, and one the file would not keep as it folds', () => {
    expect(
      insertFoldStep(forked(), draft('a', 'b', { op: { kind: 'repeat' } as FoldOp }), NONE)
    ).toBeNull();
    const model = {
      ...x,
      line: { via: 'model', line: { n: [0, 1], d: 0.5 } },
    } as unknown as FoldOp;
    expect(insertFoldStep(forked(), draft('a', 'b', { op: model }), NONE)).toBeNull();
    const choices = { root: { n: [0, 0] as [number, number], d: 0.5 } };
    expect(insertFoldStep(forked(), draft('a', 'b', { choices }), NONE)).toBeNull();
    const unkept = repin(valleyAt(0.1), {
      ...valleyAt(0.1),
      closure: 'refuse',
    } as unknown as FoldOp);
    expect(insertFoldStep(forked(), draft('a', 'b'), repinning([['d', unkept]]))).toBeNull();
  });

  it('makes X’s id with the factory it is given, never one the document holds', () => {
    expect(insertFoldStep(forked(), draft('a', 'b'), NONE, () => 'fstep-new')?.id).toBe(
      'fstep-new'
    );
    expect(insertFoldStep(forked(), draft('a', 'b'), NONE, () => 'c')).toBeNull();
    expect(insertFoldStep(forked(), draft('a', 'b'), NONE)?.id).toMatch(/^fstep-/);
  });

  /** A → B → C → D on the path; S (T under it) off B; U off C; O off A, above X. */
  const branched = () =>
    sequenceOf([
      step('a', null, valleyAt(0.5)),
      step('b', 'a', valleyAt(0.25)),
      step('c', 'b', valleyAt(0.75)),
      step('d', 'c', valleyAt(0.1)),
      step('s', 'b', valleyAt(0.9)),
      step('t', 's', valleyAt(0.2)),
      step('u', 'c', valleyAt(0.3)),
      step('o', 'a', valleyAt(0.4)),
    ]);

  it('deletes each step it is given with every step under it, as Delete step does, and keeps the steps before it (D9)', () => {
    const original = branched();
    const inserted = insertFoldStep(
      original,
      draft('a', 'b'),
      {
        repins: new Map([['b', repin(valleyAt(0.25), valleyAt(0.25), 'fs1:00000000000000bb')]]),
        deletes: ['c'],
      },
      () => 'x'
    )!;
    // C goes with D and U, as Delete step takes them; B, re-pinned, folds from X.
    expect(ids(inserted.document.steps)).toEqual(ids(deleteFoldStep(original, 'c').steps).flatMap(
      (id) => (id === 'b' ? ['x', 'b'] : [id])
    ));
    expect(ids(inserted.document.steps)).toEqual(['a', 'x', 'b', 's', 't', 'o']);
    expect(inserted.document.steps[2]).toEqual({
      id: 'b',
      parent: 'x',
      op: valleyAt(0.25),
      expect: 'fs1:00000000000000bb',
    });
    expect(inserted.document.steps[3]).toBe(original.steps[4]);
  });

  it('deletes a branch’s step with what is under it, and leaves the path as it is (D9)', () => {
    const inserted = insertFoldStep(
      branched(),
      draft('a', 'b'),
      { repins: new Map(), deletes: ['s', 'u'] },
      () => 'x'
    )!;
    expect(ids(inserted.document.steps)).toEqual(['a', 'x', 'b', 'c', 'd', 'o']);
  });

  it('makes X the last step where the step it goes in before is deleted, X in its slot (D9)', () => {
    const original = forked();
    const inserted = insertFoldStep(
      original,
      draft('a', 'b'),
      { repins: new Map(), deletes: ['b'] },
      sequentialIds()
    )!;
    // B and D, under it, are gone; C, the other branch at A, and E stay as they were.
    expect(ids(inserted.document.steps)).toEqual(['a', 'fstep-1', 'c', 'e']);
    expect(inserted.document.steps[1]).toEqual({
      id: 'fstep-1',
      parent: 'a',
      op: x,
      expect: landedAt,
    });
    expect(inserted.document.steps[0]).toBe(original.steps[0]);
    expect(inserted.document.steps[2]).toBe(original.steps[2]);
    const tree = foldStepTree(inserted.document.steps);
    expect(ids(childrenOf(tree, 'a'))).toEqual(['fstep-1', 'c']);
    expect(childrenOf(tree, 'fstep-1')).toEqual([]);
    // From the flat sheet too.
    const first = insertFoldStep(
      original,
      draft(null, 'e'),
      { repins: new Map(), deletes: ['e'] },
      () => 'x'
    )!;
    expect(ids(first.document.steps)).toEqual(['a', 'b', 'c', 'd', 'x']);
  });

  it('drops a re-pin of a step it deletes, and refuses to delete a step that does not move with X', () => {
    const moot = insertFoldStep(
      forked(),
      draft('a', 'b'),
      {
        repins: new Map([['d', repin(valleyAt(0.1), valleyAt(0.1), 'fs1:000000000000000d')]]),
        deletes: ['d'],
      },
      () => 'x'
    )!;
    expect(ids(moot.document.steps)).toEqual(['a', 'x', 'b', 'c', 'e']);
    // C is a branch beside B, A is above X, and the last is no step at all.
    for (const deleted of ['c', 'a', 'missing']) {
      expect(
        insertFoldStep(forked(), draft('a', 'b'), { repins: new Map(), deletes: [deleted] }),
        deleted
      ).toBeNull();
    }
  });
});

describe('foldInsertDeletes', () => {
  /** A → B → C → D on the path; S (T under it) off B; U off C; O off A, above X. */
  const tree = sequenceOf([
    step('a', null, valleyAt(0.5)),
    step('b', 'a', valleyAt(0.25)),
    step('c', 'b', valleyAt(0.75)),
    step('d', 'c', valleyAt(0.1)),
    step('s', 'b', valleyAt(0.9)),
    step('t', 's', valleyAt(0.2)),
    step('u', 'c', valleyAt(0.3)),
    step('o', 'a', valleyAt(0.4)),
  ]);
  const path = { a: 'b', b: 'c', c: 'd' };

  it('names the path’s steps that go, from the first to the tip, and counts the branches it deletes steps of (D9)', () => {
    // C goes with D, and U off it.
    expect(foldInsertDeletes(tree, path, 'b', ['c'])).toEqual({
      path: ['c', 'd'],
      branches: 1,
      count: 3,
    });
    // X made the last step: B goes with everything under it, S's branch and U's too.
    expect(foldInsertDeletes(tree, path, 'b', ['b'])).toEqual({
      path: ['b', 'c', 'd'],
      branches: 2,
      count: 6,
    });
  });

  it('counts a branch’s steps where none on the path goes, and nothing where nothing does', () => {
    expect(foldInsertDeletes(tree, path, 'b', ['t'])).toEqual({
      path: [],
      branches: 1,
      count: 1,
    });
    expect(foldInsertDeletes(tree, path, 'b', [])).toEqual({ path: [], branches: 0, count: 0 });
  });

  it('follows the path as it is taken, the newest child where none is named', () => {
    expect(foldInsertDeletes(tree, { a: 'b' }, 'b', ['b'])).toEqual({
      path: ['b', 's', 't'],
      branches: 1,
      count: 6,
    });
    expect(foldInsertDeletes(tree, {}, 'missing', [])).toEqual({
      path: [],
      branches: 0,
      count: 0,
    });
  });
});

describe('deleteFoldStep', () => {
  it('deletes a step and what follows it, locked or not', () => {
    expect(ids(deleteFoldStep(document(), 'l').steps)).toEqual(['a', 'b']);
    expect(ids(deleteFoldStep(document(), 'a').steps)).toEqual([]);
  });

  it('changes nothing for a step it does not hold', () => {
    const original = document();
    expect(deleteFoldStep(original, 'missing')).toBe(original);
  });
});

describe('notes and marks', () => {
  it('sets a note, and clears it when empty', () => {
    const noted = setFoldStepNote(document(), 'b', 'Fold\u000b down.');
    expect((noted.steps[1] as FoldStep).note).toBe('Fold down.');
    expect(noted.steps[1]).not.toBe(document().steps[1]);
    expect(setFoldStepNote(noted, 'b', '').steps[1]).not.toHaveProperty('note');
    expect(setFoldStepNote(noted, 'b', 'Fold down.')).toBe(noted);
  });

  it('edits nothing locked', () => {
    const original = document();
    expect(setFoldStepNote(original, 'l', 'x')).toBe(original);
    expect(setFoldStepNote(original, 'm', 'x')).toBe(original);
    expect(setFoldMarks(original, 'm', [mark])).toBe(original);
  });

  it('sets and clears the marks of a step and of the sheet', () => {
    const marked = setFoldMarks(setFoldMarks(document(), 'b', [mark]), null, [mark]);
    expect((marked.steps[1] as FoldStep).marks).toEqual([mark]);
    expect(marked.sheetMarks).toEqual([mark]);
    const cleared = setFoldMarks(setFoldMarks(marked, 'b', []), null, []);
    expect(cleared.steps[1]).not.toHaveProperty('marks');
    expect(cleared).not.toHaveProperty('sheetMarks');
    expect(setFoldMarks(cleared, null, [])).toBe(cleared);
  });
});

describe('setFoldPaperShape', () => {
  it('replaces the shape and empties the steps and the sheet’s marks, as one edit', () => {
    const changed = setFoldPaperShape(
      setFoldMarks(document(), null, [mark]),
      rectangleShape(1, Math.SQRT2)!
    );
    expect(changed.paper).toEqual({ shape: rectangleShape(1, Math.SQRT2), startSide: 'front' });
    expect(changed.steps).toEqual([]);
    expect(changed).not.toHaveProperty('sheetMarks');
  });

  it('changes nothing for the same shape', () => {
    const original = document();
    expect(setFoldPaperShape(original, { kind: 'square' })).toBe(original);
  });
});

describe('setFoldPaperStyle', () => {
  it('draws the sequence in another style and keeps its steps', () => {
    const original = document();
    const changed = setFoldPaperStyle(original, { preset: 'default' });
    expect(changed.style).toEqual({
      preset: 'default',
      style: builtInPaperPreset('default').style,
    });
    expect(changed.steps).toBe(original.steps);
    expect(changed.paper).toBe(original.paper);
  });

  it('changes nothing for the style it has, the default included', () => {
    const original = document();
    // A sequence with no style is drawn in the default, the Diagram style: picking it changes nothing.
    expect(setFoldPaperStyle(original, { preset: 'diagram' })).toBe(original);
    const styled = setFoldPaperStyle(original, { preset: 'default' });
    expect(setFoldPaperStyle(styled, { preset: 'default' })).toBe(styled);
  });

  it('lets go of a newer build’s style once another is chosen', () => {
    const held = { ...document(), carried: { style: { preset: 'satin' }, other: 1 } };
    const changed = setFoldPaperStyle(held, { preset: 'diagram' });
    expect(changed.carried).toEqual({ other: 1 });
    expect(changed.style).toEqual({
      preset: 'diagram',
      style: builtInPaperPreset('diagram').style,
    });
  });
});

describe('setFoldSequenceTitle', () => {
  it('sets the title as text a file can hold, without surrounding space', () => {
    expect(setFoldSequenceTitle(document(), '  Crane\u000b base ').title).toBe('Crane base');
  });

  it('changes nothing for the same title', () => {
    const original = document();
    expect(setFoldSequenceTitle(original, 'Test ')).toBe(original);
  });
});

describe('setFoldStartSide', () => {
  const expecting = () =>
    sequenceOf([
      step('a', null, valleyAt(0.5), { expect: 'fs1:0000000000000000', note: 'Kept.' }),
      step('b', 'a', valleyAt(0.25)),
      locked,
    ]);

  it('turns the sheet over and keeps the steps, letting go of where each landed', () => {
    const original = expecting();
    const turned = setFoldStartSide(original, 'back');
    expect(turned.paper).toEqual({ shape: { kind: 'square' }, startSide: 'back' });
    expect(ids(turned.steps)).toEqual(['a', 'b', 'l']);
    // Each step now lands as the mirror of what it was committed at: no drift to report.
    expect(turned.steps[0]).toEqual(step('a', null, valleyAt(0.5), { note: 'Kept.' }));
    // A step with nothing to let go of, and one this build cannot read, are carried as they came.
    expect(turned.steps[1]).toBe(original.steps[1]);
    expect(turned.steps[2]).toBe(locked);
  });

  it('changes nothing for the side already up', () => {
    const original = expecting();
    expect(setFoldStartSide(original, 'front')).toBe(original);
  });
});
