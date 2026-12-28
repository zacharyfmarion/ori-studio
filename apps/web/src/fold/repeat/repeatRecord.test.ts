import { describe, expect, it } from 'vitest';
import { foldStateFingerprint } from '../document/foldDigest';
import type {
  FoldChoices,
  FoldOp,
  FoldPlainOp,
  FoldRepeatEntry,
  FoldRepeatOp,
} from '../document/foldSequenceDocument';
import { createFoldEngineCalls, type FoldWasmEngine } from '../engine/foldEngineCalls';
import type { FoldEngineOp } from '../engine/foldEngineWire';
import { foldOpLabel } from '../session/foldSession.fixtures';
import type { RepeatSegment } from './repeatGeometry';
import { recordRepeat, type RepeatEntryReseat, type RepeatRecorded } from './repeatRecord';

/**
 * A saved Repeat's pins recorded again over the engine's own calls
 * (`createFoldEngineCalls`), on a wasm engine faked by labelled states: a
 * state is the labels of the steps that landed it, so its fingerprint is its
 * path, and a nested Repeat runs through the Repeat's real execution, its
 * pins checked. Every test ends with as many states held as it began with.
 */

/** A fake wasm `FoldEngine`: each state the labels of what landed it, `>`-joined, its root's first. */
function fakeWasm(
  options: {
    refuse?: (trail: string, op: FoldEngineOp) => string | null;
    fail?: (op: FoldEngineOp) => boolean;
  } = {}
) {
  const trails = new Map<number, string>();
  /** Every return asked: the trails of its state, its target and its history. */
  const returns: { current: string; target: string; history: string[] }[] = [];
  /** The trail of every state a step was folded from. */
  const folded: string[] = [];
  let last = 0;
  const land = (trail: string) => {
    last += 1;
    trails.set(last, trail);
    return { status: 'ok', state: last, report: null, summary: {} };
  };
  const held = (state: number): string => {
    const trail = trails.get(state);
    if (trail === undefined) throw { code: 'unknown_state', message: `no state ${state}` };
    return trail;
  };
  const engine = {
    apply(state: number, op: FoldEngineOp) {
      const trail = held(state);
      folded.push(trail);
      if (options.fail?.(op)) throw { code: 'engine_trap', message: 'the engine failed' };
      const code = options.refuse?.(trail, op) ?? null;
      if (code) return { status: 'refused', refusal: { code }, fixes: [], faces: [], vertices: [] };
      return land(`${trail}>${foldOpLabel(op)}`);
    },
    return_to(current: number, target: number, history: Uint32Array) {
      returns.push({
        current: held(current),
        target: held(target),
        history: [...history].map(held),
      });
      return land(`${held(current)}>back to ${held(target)}`);
    },
    canonical_keys: (state: number) => [held(state)],
    summary: (state: number) => ({ trail: held(state) }),
    release(states: Uint32Array) {
      return [...states].filter((state) => trails.delete(state)).length;
    },
    live: () => trails.size,
    clear: () => trails.clear(),
  };
  return {
    calls: createFoldEngineCalls(engine as unknown as FoldWasmEngine),
    /** A state of the test's own, which it holds throughout. */
    root(trail: string): number {
      return land(trail).state;
    },
    trail: held,
    returns,
    folded,
  };
}

/** The fingerprint of the state at `trail`, as the fake's calls take it. */
const print = (trail: string) => foldStateFingerprint({ keys: [trail] });

/** A valley along the free line y = `y`, labelled `valley@y`. */
const valley = (y: number): FoldPlainOp => ({
  kind: 'valley',
  line: {
    via: 'free',
    through: [
      [0, y],
      [1, y],
    ],
  },
  seed: { scope: 'all' },
  moving: [0.5, y / 2],
});

/** The re-seat the tests ask for: a valley moved up by a half. */
const raised = (op: FoldOp): FoldOp =>
  op.kind === 'valley' && op.line.via === 'free' ? valley(op.line.through[0][1] + 0.5) : op;

const INSERTED: readonly RepeatSegment[] = [{ a: { x: 0, y: 0.5 }, b: { x: 1, y: 0.5 } }];
const ROOT_CHOICE: FoldChoices = { root: { n: [0, 1], d: 0.25 } };

type Saved = { op: FoldOp; sourceStep: string; choices?: FoldChoices; returnTo?: number };

/**
 * A Repeat saved on the state at `base`: its pins the fingerprints of the
 * states its entries land on the fake, and with them the trail it ends at.
 */
function saved(
  base: string,
  entries: readonly Saved[],
  revision = 'fh1:old'
): { op: FoldRepeatOp; trail: string } {
  const trails = [base];
  const steps: FoldRepeatEntry[] = entries.map((entry, i) => {
    const current = trails[i]!;
    const trail =
      entry.op.kind === 'unfold-to'
        ? `${current}>back to ${trails[entry.returnTo!]}`
        : entry.op.kind === 'repeat'
          ? entry.op.steps.reduce((at, inner) => `${at}>${foldOpLabel(inner.op)}`, current)
          : `${current}>${foldOpLabel(entry.op)}`;
    trails.push(trail);
    return {
      ...entry,
      ...(entry.op.kind === 'unfold-to'
        ? {
            op: {
              ...entry.op,
              source: {
                path: revision,
                state: print(current),
                targetState: print(trails[entry.returnTo!]!),
              },
            },
          }
        : {}),
      expect: print(trail),
    };
  });
  return {
    op: {
      kind: 'repeat',
      source: { first: entries[0]!.sourceStep, last: entries.at(-1)!.sourceStep, revision },
      parentState: print(base),
      axis: { n: [1, 0], d: 0.5 },
      side: 'behind',
      steps,
    },
    trail: trails.at(-1)!,
  };
}

const UNFOLD: FoldOp = {
  kind: 'unfold-to',
  target: 'sA',
  source: { path: 'fh1:old', state: 'fs1:0', targetState: 'fs1:0' },
};

/** What a re-seat was asked, the states by their trails. */
interface Asked {
  op: string;
  choices?: FoldChoices;
  inserted: readonly RepeatSegment[];
  oldParent: string;
  oldResult: string;
  newParent: string;
}

function recording(fake: ReturnType<typeof fakeWasm>) {
  const asked: Asked[] = [];
  const reseat = (input: RepeatEntryReseat) => {
    asked.push({
      op: foldOpLabel(input.op),
      ...(input.choices ? { choices: input.choices } : {}),
      inserted: input.inserted,
      oldParent: fake.trail(input.oldParent),
      oldResult: fake.trail(input.oldResult),
      newParent: fake.trail(input.newParent),
    });
    return { op: raised(input.op), ...(input.choices ? { choices: input.choices } : {}) };
  };
  return { asked, reseat };
}

function recordedOp(result: RepeatRecorded): FoldRepeatOp {
  if (result.status !== 'recorded') throw new Error(JSON.stringify(result));
  return result.op;
}

/**
 * The recorded Repeat folded where it was recorded, as the walk then folds
 * it, its pins checked as a replay checks them: what it landed, the state
 * let go again.
 */
function landing(fake: ReturnType<typeof fakeWasm>, parent: number, result: RepeatRecorded) {
  const landed = fake.calls.step(parent, recordedOp(result));
  if (landed.status === 'ok') fake.calls.release([landed.state]);
  return landed;
}

describe('recordRepeat', () => {
  it('re-seats each entry in turn against the states it was folded between before the insert, and records its pins as it folds now', () => {
    const fake = fakeWasm();
    const [oldParent, parent] = [fake.root('old'), fake.root('new')];
    const live = fake.calls.live();
    const { op } = saved('old', [
      { op: valley(0.125), sourceStep: 'sA' },
      { op: valley(0.25), sourceStep: 'sB', choices: ROOT_CHOICE },
    ]);
    const { asked, reseat } = recording(fake);

    const result = recordRepeat(
      fake.calls,
      { parent, oldParent, op, revision: 'fh1:new', inserted: INSERTED },
      reseat
    );

    expect(asked).toEqual([
      {
        op: 'valley@0.125',
        inserted: INSERTED,
        oldParent: 'old',
        oldResult: 'old>valley@0.125',
        newParent: 'new',
      },
      {
        op: 'valley@0.25',
        choices: ROOT_CHOICE,
        inserted: INSERTED,
        oldParent: 'old>valley@0.125',
        oldResult: 'old>valley@0.125>valley@0.25',
        newParent: 'new>valley@0.625',
      },
    ]);
    expect(result).toEqual({
      status: 'recorded',
      op: {
        kind: 'repeat',
        source: { first: 'sA', last: 'sB', revision: 'fh1:new' },
        parentState: print('new'),
        axis: op.axis,
        side: 'behind',
        steps: [
          { op: valley(0.625), expect: print('new>valley@0.625'), sourceStep: 'sA' },
          {
            op: valley(0.75),
            choices: ROOT_CHOICE,
            expect: print('new>valley@0.625>valley@0.75'),
            sourceStep: 'sB',
          },
        ],
      },
    });
    expect(fake.calls.live()).toBe(live);
    expect(landing(fake, parent, result)).toMatchObject({
      status: 'ok',
      fingerprint: print('new>valley@0.625>valley@0.75'),
    });
    expect(fake.calls.live()).toBe(live);
  });

  it('keeps the choices the re-seat gives, and leaves them out where it gives none', () => {
    const fake = fakeWasm();
    const [oldParent, parent] = [fake.root('old'), fake.root('new')];
    const live = fake.calls.live();
    const { op } = saved('old', [{ op: valley(0.25), sourceStep: 'sB', choices: ROOT_CHOICE }]);

    const result = recordRepeat(
      fake.calls,
      { parent, oldParent, op, revision: 'fh1:new', inserted: INSERTED },
      (input) => ({ op: raised(input.op) })
    );

    expect(recordedOp(result).steps).toEqual([
      { op: valley(0.75), expect: print('new>valley@0.75'), sourceStep: 'sB' },
    ]);
    expect(fake.calls.live()).toBe(live);
  });

  it('returns an unfold entry through the history the Repeat’s execution passes, and names the states it now unfolds between, re-seating none of it', () => {
    const fake = fakeWasm();
    const [oldParent, parent] = [fake.root('old'), fake.root('new')];
    const live = fake.calls.live();
    const { op } = saved('old', [
      { op: valley(0.125), sourceStep: 'sA' },
      { op: valley(0.25), sourceStep: 'sB' },
      { op: UNFOLD, sourceStep: 'sU', returnTo: 1 },
      { op: valley(0.375), sourceStep: 'sC' },
    ]);
    const { asked, reseat } = recording(fake);

    const result = recordRepeat(
      fake.calls,
      { parent, oldParent, op, revision: 'fh1:new', inserted: INSERTED },
      reseat
    );

    const raisedTwice = 'new>valley@0.625>valley@0.75';
    const returned = `${raisedTwice}>back to new>valley@0.625`;
    expect(
      asked.map(({ op: label, oldParent: from, oldResult, newParent }) => [
        label,
        from,
        oldResult,
        newParent,
      ])
    ).toEqual([
      ['valley@0.125', 'old', 'old>valley@0.125', 'new'],
      ['valley@0.25', 'old>valley@0.125', 'old>valley@0.125>valley@0.25', 'new>valley@0.625'],
      [
        'valley@0.375',
        'old>valley@0.125>valley@0.25>back to old>valley@0.125',
        'old>valley@0.125>valley@0.25>back to old>valley@0.125>valley@0.375',
        returned,
      ],
    ]);
    // Back to the state after the first entry, its creases rebuilt from there on (`foldReturnHistory`).
    expect(fake.returns.at(-1)).toEqual({
      current: raisedTwice,
      target: 'new>valley@0.625',
      history: ['new>valley@0.625', raisedTwice],
    });
    expect(recordedOp(result).steps[2]).toEqual({
      op: {
        kind: 'unfold-to',
        target: 'sA',
        source: {
          path: 'fh1:new',
          state: print(raisedTwice),
          targetState: print('new>valley@0.625'),
        },
      },
      returnTo: 1,
      expect: print(returned),
      sourceStep: 'sU',
    });
    expect(recordedOp(result).steps[3]!.expect).toBe(print(`${returned}>valley@0.875`));
    expect(fake.calls.live()).toBe(live);
    expect(landing(fake, parent, result)).toMatchObject({
      status: 'ok',
      fingerprint: print(`${returned}>valley@0.875`),
    });
    expect(fake.calls.live()).toBe(live);
  });

  it('records a nested Repeat again, under its own revision, without re-seating it', () => {
    const fake = fakeWasm();
    const [oldParent, parent] = [fake.root('old'), fake.root('new')];
    const live = fake.calls.live();
    const nested = saved(
      'old>valley@0.125',
      [
        { op: valley(0.25), sourceStep: 'sB' },
        { op: valley(0.375), sourceStep: 'sC' },
      ],
      'fh1:nested'
    );
    const { op } = saved('old', [
      { op: valley(0.125), sourceStep: 'sA' },
      { op: nested.op, sourceStep: 'sR' },
      { op: valley(0.25), sourceStep: 'sD' },
    ]);
    const { asked, reseat } = recording(fake);

    const result = recordRepeat(
      fake.calls,
      { parent, oldParent, op, revision: 'fh1:new', inserted: INSERTED },
      reseat
    );

    // The old states pass through the nested Repeat as it was saved, its pins checked.
    expect(
      asked.map(({ op: label, oldParent: from, oldResult, newParent }) => [
        label,
        from,
        oldResult,
        newParent,
      ])
    ).toEqual([
      ['valley@0.125', 'old', 'old>valley@0.125', 'new'],
      [
        'valley@0.25',
        nested.trail,
        `${nested.trail}>valley@0.25`,
        'new>valley@0.625>valley@0.25>valley@0.375',
      ],
    ]);
    const steps = recordedOp(result).steps;
    expect(steps[1]).toEqual({
      op: {
        ...nested.op,
        parentState: print('new>valley@0.625'),
        steps: [
          { op: valley(0.25), expect: print('new>valley@0.625>valley@0.25'), sourceStep: 'sB' },
          {
            op: valley(0.375),
            expect: print('new>valley@0.625>valley@0.25>valley@0.375'),
            sourceStep: 'sC',
          },
        ],
      },
      expect: print('new>valley@0.625>valley@0.25>valley@0.375'),
      sourceStep: 'sR',
    });
    expect(steps[2]!.expect).toBe(print('new>valley@0.625>valley@0.25>valley@0.375>valley@0.75'));
    expect(fake.calls.live()).toBe(live);
    expect(landing(fake, parent, result)).toMatchObject({
      status: 'ok',
      fingerprint: print('new>valley@0.625>valley@0.25>valley@0.375>valley@0.75'),
    });
    expect(fake.calls.live()).toBe(live);
  });

  it('refuses an entry that no longer folds, by the engine’s code and the entry’s index, and lets every state go', () => {
    const fake = fakeWasm({
      refuse: (trail, op) =>
        trail.startsWith('new') && foldOpLabel(op) === 'valley@0.75' ? 'no_root' : null,
    });
    const [oldParent, parent] = [fake.root('old'), fake.root('new')];
    const live = fake.calls.live();
    const { op } = saved('old', [
      { op: valley(0.125), sourceStep: 'sA' },
      { op: valley(0.25), sourceStep: 'sB' },
      { op: valley(0.375), sourceStep: 'sC' },
    ]);

    expect(
      recordRepeat(
        fake.calls,
        { parent, oldParent, op, revision: 'fh1:new', inserted: INSERTED },
        recording(fake).reseat
      )
    ).toEqual({ status: 'refused', code: 'no_root', at: 1 });
    expect(fake.calls.live()).toBe(live);
  });

  it('refuses a nested Repeat whose entry no longer folds, at the nested Repeat', () => {
    const fake = fakeWasm({
      refuse: (trail, op) =>
        trail.startsWith('new') && foldOpLabel(op) === 'valley@0.375' ? 'no_root' : null,
    });
    const [oldParent, parent] = [fake.root('old'), fake.root('new')];
    const live = fake.calls.live();
    const nested = saved('old>valley@0.125', [
      { op: valley(0.25), sourceStep: 'sB' },
      { op: valley(0.375), sourceStep: 'sC' },
    ]);
    const { op } = saved('old', [
      { op: valley(0.125), sourceStep: 'sA' },
      { op: nested.op, sourceStep: 'sR' },
    ]);

    expect(
      recordRepeat(
        fake.calls,
        { parent, oldParent, op, revision: 'fh1:new', inserted: INSERTED },
        recording(fake).reseat
      )
    ).toEqual({ status: 'refused', code: 'no_root', at: 1 });
    expect(fake.calls.live()).toBe(live);
  });

  it('refuses where the saved entries no longer fold on the old parent, with nothing to re-seat against', () => {
    const fake = fakeWasm({
      refuse: (trail, op) =>
        trail.startsWith('old') && foldOpLabel(op) === 'valley@0.25' ? 'no_root' : null,
    });
    const [oldParent, parent] = [fake.root('old'), fake.root('new')];
    const live = fake.calls.live();
    const { op } = saved('old', [
      { op: valley(0.125), sourceStep: 'sA' },
      { op: valley(0.25), sourceStep: 'sB' },
    ]);
    const { asked, reseat } = recording(fake);

    expect(
      recordRepeat(
        fake.calls,
        { parent, oldParent, op, revision: 'fh1:new', inserted: INSERTED },
        reseat
      )
    ).toEqual({ status: 'refused', code: 'no_root', at: 1 });
    expect(asked).toEqual([]);
    expect(fake.calls.live()).toBe(live);
  });

  it.each([
    ['with creases inserted', INSERTED],
    ['with none inserted', []],
  ] as const)(
    'refuses a Repeat made on other paper than the old parent, %s: broken before the insert, it is not re-pinned',
    (_label, inserted) => {
      const fake = fakeWasm();
      const [oldParent, parent] = [fake.root('old'), fake.root('new')];
      const live = fake.calls.live();
      // Saved on `older`: its execution refused it on the old parent, so it was broken before the insert.
      const { op } = saved('older', [
        { op: valley(0.125), sourceStep: 'sA' },
        { op: valley(0.25), sourceStep: 'sB' },
      ]);
      expect(fake.calls.step(oldParent, op)).toMatchObject({
        status: 'refused',
        refusal: { code: 'repeat_failed', reason: 'repeat_parent_changed' },
      });
      const { asked, reseat } = recording(fake);
      const folds = fake.folded.length;

      expect(
        recordRepeat(fake.calls, { parent, oldParent, op, revision: 'fh1:new', inserted }, reseat)
      ).toEqual({ status: 'refused', code: 'repeat_parent_changed', at: 0 });
      expect(asked).toEqual([]);
      expect(fake.folded.slice(folds)).toEqual([]);
      expect(fake.calls.live()).toBe(live);
    }
  );

  it.each([
    ['with creases inserted', INSERTED],
    ['with none inserted', []],
  ] as const)(
    'refuses a Repeat an entry of which lands elsewhere than saved on the old parent, %s: broken before the insert, it is not re-pinned',
    (_label, inserted) => {
      const fake = fakeWasm();
      const [oldParent, parent] = [fake.root('old'), fake.root('new')];
      const live = fake.calls.live();
      const { op: made } = saved('old', [
        { op: valley(0.125), sourceStep: 'sA' },
        { op: valley(0.25), sourceStep: 'sB' },
        { op: valley(0.375), sourceStep: 'sC' },
      ]);
      // Its second entry saved landing elsewhere: its execution refused it there before the insert.
      const op: FoldRepeatOp = {
        ...made,
        steps: made.steps.map((entry, i) =>
          i === 1 ? { ...entry, expect: print('old>valley@0.125>elsewhere') } : entry
        ),
      };
      expect(fake.calls.step(oldParent, op)).toMatchObject({
        status: 'refused',
        refusal: { code: 'repeat_failed', reason: 'repeat_step_changed', step: 1 },
      });
      const { asked, reseat } = recording(fake);
      const folds = fake.folded.length;

      expect(
        recordRepeat(fake.calls, { parent, oldParent, op, revision: 'fh1:new', inserted }, reseat)
      ).toEqual({ status: 'refused', code: 'repeat_step_changed', at: 1 });
      expect(asked).toEqual([]);
      // Stopped where the execution stops: the third entry is never folded, nor anything on the new parent.
      expect(fake.folded.slice(folds)).toEqual(['old', 'old>valley@0.125']);
      expect(fake.calls.live()).toBe(live);
    }
  );

  it('lets every state go when the engine fails part way', () => {
    const fake = fakeWasm({ fail: (op) => foldOpLabel(op) === 'valley@0.875' });
    const [oldParent, parent] = [fake.root('old'), fake.root('new')];
    const live = fake.calls.live();
    const { op } = saved('old', [
      { op: valley(0.125), sourceStep: 'sA' },
      { op: valley(0.25), sourceStep: 'sB' },
      { op: valley(0.375), sourceStep: 'sC' },
    ]);

    let thrown: unknown = null;
    try {
      recordRepeat(
        fake.calls,
        { parent, oldParent, op, revision: 'fh1:new', inserted: INSERTED },
        recording(fake).reseat
      );
    } catch (error) {
      thrown = error;
    }
    expect(thrown).toMatchObject({ code: 'engine_trap' });
    expect(fake.calls.live()).toBe(live);
  });

  it('lets every state go when the engine fails while the saved entries fold on the old parent', () => {
    // The saved second entry: the old pass folds it as saved; on the new parent it folds re-seated, at 0.75.
    const fake = fakeWasm({ fail: (op) => foldOpLabel(op) === 'valley@0.25' });
    const [oldParent, parent] = [fake.root('old'), fake.root('new')];
    const live = fake.calls.live();
    const { op } = saved('old', [
      { op: valley(0.125), sourceStep: 'sA' },
      { op: valley(0.25), sourceStep: 'sB' },
      { op: valley(0.375), sourceStep: 'sC' },
    ]);
    const { asked, reseat } = recording(fake);

    let thrown: unknown = null;
    try {
      recordRepeat(
        fake.calls,
        { parent, oldParent, op, revision: 'fh1:new', inserted: INSERTED },
        reseat
      );
    } catch (error) {
      thrown = error;
    }
    expect(thrown).toMatchObject({ code: 'engine_trap' });
    // It failed on the old parent, past its first entry, before any re-seat.
    expect(fake.folded).toEqual(['old', 'old>valley@0.125']);
    expect(asked).toEqual([]);
    expect(fake.calls.live()).toBe(live);
  });

  it('lets every state go when the re-seat throws part way', () => {
    const fake = fakeWasm();
    const [oldParent, parent] = [fake.root('old'), fake.root('new')];
    const live = fake.calls.live();
    const { op } = saved('old', [
      { op: valley(0.125), sourceStep: 'sA' },
      { op: valley(0.25), sourceStep: 'sB' },
      { op: valley(0.375), sourceStep: 'sC' },
    ]);
    const seated: string[] = [];
    const failure = new Error('the re-seat failed');

    expect(() =>
      recordRepeat(
        fake.calls,
        { parent, oldParent, op, revision: 'fh1:new', inserted: INSERTED },
        (input) => {
          seated.push(foldOpLabel(input.op));
          if (seated.length === 2) throw failure;
          return { op: raised(input.op) };
        }
      )
    ).toThrow(failure);
    // The old pass's three states and the first entry's new one were held when it threw.
    expect(seated).toEqual(['valley@0.125', 'valley@0.25']);
    expect(fake.calls.live()).toBe(live);
  });

  it('with nothing inserted, re-seats nothing, and folds the saved entries on the old parent only to check its pins', () => {
    const fake = fakeWasm();
    const [oldParent, parent] = [fake.root('old'), fake.root('new')];
    const live = fake.calls.live();
    const { op } = saved('old', [
      { op: valley(0.125), sourceStep: 'sA' },
      { op: valley(0.25), sourceStep: 'sB' },
    ]);
    const { asked, reseat } = recording(fake);

    const result = recordRepeat(
      fake.calls,
      { parent, oldParent, op, revision: op.source.revision, inserted: [] },
      reseat
    );

    expect(asked).toEqual([]);
    // Its saved entries as they are, each landing checked against its saved pin.
    expect(fake.folded.filter((trail) => trail.startsWith('old'))).toEqual([
      'old',
      'old>valley@0.125',
    ]);
    expect(result).toEqual({
      status: 'recorded',
      op: {
        ...op,
        parentState: print('new'),
        steps: [
          { op: valley(0.125), expect: print('new>valley@0.125'), sourceStep: 'sA' },
          { op: valley(0.25), expect: print('new>valley@0.125>valley@0.25'), sourceStep: 'sB' },
        ],
      },
    });
    expect(fake.calls.live()).toBe(live);
  });
});
