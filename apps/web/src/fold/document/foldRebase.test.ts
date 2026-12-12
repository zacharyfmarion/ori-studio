import { describe, expect, it } from 'vitest';

import { canonicalJson, foldNodeDigest, foldStateFingerprint } from './foldDigest';
import {
  foldInsertNeedsReview,
  rebaseFoldSteps,
  type FoldRebaseComparison,
  type FoldRebaseInput,
  type FoldRebasePort,
  type FoldRebaseProgress,
  type FoldRebaseRebuildRepeatInput,
  type FoldRebaseRecordRepeatInput,
  type FoldRebaseReport,
  type FoldRebaseResult,
} from './foldRebase';
import {
  createFoldReplayer,
  type FoldEngineOutcome,
  type FoldEnginePort,
  type FoldNodeReplay,
  type FoldReplayProgress,
} from './foldReplay';
import type {
  FoldChoices,
  FoldCpJumpOp,
  FoldLockedStep,
  FoldOp,
  FoldPrecreaseOp,
  FoldRepeatOp,
  FoldReturnOp,
  FoldSequenceDocument,
  FoldStep,
} from './foldSequenceDocument';
import { insertFoldStep } from './foldSequenceEdits';
import { foldStepTree, subtreeIds, type FoldActiveChildren } from './foldStepTree';
import { sequenceOf, step, valleyAt } from './foldSequence.fixtures';

/** A fake state: what landed it, the sheet first, one label per fold or crease. */
interface Trail {
  readonly trail: readonly string[];
}

/** A crease X made, as the fake names it: X's label, or its mirror's. */
type Crease = string;

const SHEET = 'sheet:square:front';
const fingerprintOf = (trail: readonly string[]) =>
  foldStateFingerprint({ keys: trail.map((label, k) => `${k}:${label}`) });
/** The fingerprint of the flat sheet with these folds on it, in order. */
const landedAt = (...labels: string[]) => fingerprintOf([SHEET, ...labels]);
/** An expect no landing has: a step holding it replays `changed`. */
const STALE = 'fs1:00000000000000ff';

/** X: a valley precrease along the vertical line at 0.5. */
const crease: FoldPrecreaseOp = {
  kind: 'precrease',
  line: {
    via: 'free',
    through: [
      [0.5, 0],
      [0.5, 1],
    ],
  },
  direction: 'valley',
  moving: [0.75, 0.5],
  seed: { scope: 'all' },
};
const CREASE = 'crease@0.5';
const importCp: FoldCpJumpOp = {
  kind: 'cp-jump',
  cpJson: '{"vertices_coords":[]}',
  orderJson: '[]',
  origin: 'cp',
};

/** `valley@0.25` for a valley along the free line at 0.25, `crease@0.5` for X; the kind otherwise. */
function labelOf(op: FoldOp): string {
  if ((op.kind === 'valley' || op.kind === 'mountain') && op.line.via === 'free') {
    return `${op.kind}@${op.line.through[0][1]}`;
  }
  if (op.kind === 'precrease' && op.line.via === 'free') return `crease@${op.line.through[0][0]}`;
  return op.kind;
}

interface FakeOptions {
  /** A refusal for a fold that lands `label` on `parent`, or null to land it. */
  refuse?: (label: string, parent: Trail) => string | null;
  /** The folds that land otherwise once X's crease is under them. */
  drift?: (label: string) => boolean;
  /** The op the port re-seats an op to; the op itself by default. */
  reseat?: (op: FoldOp) => FoldOp;
  /** The landings the port cannot judge. */
  unchecked?: (label: string) => boolean;
  /** A fold whose engine call rejects once X's crease is under it. */
  throwAt?: string;
  /** Repeat's port refuses to record or build again, with this code. */
  repeatRefusal?: string;
}

/**
 * The engine in memory: a fold appends its label to its parent's trail, an
 * import starts the trail over, a Repeat appends its entries mirrored, and a
 * return unfolds to its target keeping every precrease made since. Both
 * ports run over it — replay's, and the refold's.
 */
function fakeEngine(options: FakeOptions = {}) {
  const calls: string[] = [];
  const released: Trail[] = [];
  const reseats: {
    label: string;
    inserted: readonly Crease[];
    oldParent: Trail | null;
    oldResult: Trail | null;
    newParent: Trail;
  }[] = [];
  const compares: { label: string; inserted: readonly Crease[]; parentPlaced: boolean }[] = [];
  const records: FoldRebaseRecordRepeatInput<Trail, Crease>[] = [];
  const rebuilds: FoldRebaseRebuildRepeatInput<Trail, Crease>[] = [];
  const returns: { target: Trail; history: readonly Trail[] }[] = [];
  const landed = (trail: readonly string[]): FoldEngineOutcome<Trail> => ({
    landed: true,
    state: { trail },
    fingerprint: fingerprintOf(trail),
  });

  const fold = async (
    parent: Trail,
    { op }: { op: FoldOp; choices?: FoldChoices }
  ): Promise<FoldEngineOutcome<Trail>> => {
    const label = labelOf(op);
    calls.push(`step ${label}`);
    if (label === options.throwAt && parent.trail.includes(CREASE)) {
      throw new Error(`The engine went away at ${label}`);
    }
    if (op.kind === 'cp-jump') return landed([`import:${op.origin}`]);
    if (op.kind === 'repeat') {
      if (fingerprintOf(parent.trail) !== op.parentState)
        return { landed: false, code: 'repeat_failed' };
      return landed([...parent.trail, ...op.steps.map((entry) => `mirror:${labelOf(entry.op)}`)]);
    }
    const code = options.refuse?.(label, parent) ?? null;
    if (code) return { landed: false, code };
    const drifts = parent.trail.includes(CREASE) && (options.drift?.(label) ?? false);
    return landed([...parent.trail, drifts ? `${label}~` : label]);
  };

  const returnTo = async (
    _parent: Trail,
    target: Trail,
    history: readonly Trail[]
  ): Promise<FoldEngineOutcome<Trail>> => {
    calls.push('return');
    returns.push({ target, history });
    const kept = [...new Set(history.flatMap((state) => state.trail))].filter(
      (label) => label.startsWith('crease@') && !target.trail.includes(label)
    );
    return landed([...target.trail, ...kept, 'unfold-to']);
  };

  const engine = {
    engineVersion: 1,
    async sheet() {
      calls.push('sheet');
      return landed([SHEET]);
    },
    step: fold,
    returnTo,
    release(state: Trail) {
      released.push(state);
    },
  } satisfies FoldEnginePort<Trail>;

  const rebase: FoldRebasePort<Trail, Crease> = {
    step: fold,
    returnTo,
    release: engine.release,
    async inserted(_state, op) {
      calls.push('inserted');
      // A Repeat made a crease for each entry it landed, as the engine's poses count them.
      return op.kind === 'repeat'
        ? op.steps.map((entry) => `mirror:${labelOf(entry.op)}`)
        : [labelOf(op)];
    },
    async reseat({ op, choices, inserted, oldParent, oldResult, newParent }) {
      calls.push(`reseat ${labelOf(op)}`);
      reseats.push({ label: labelOf(op), inserted, oldParent, oldResult, newParent });
      return { op: options.reseat?.(op) ?? op, choices };
    },
    async compare({ old, oldFingerprint, now, nowFingerprint, inserted, parentPlaced }) {
      const label = now.trail[now.trail.length - 1] ?? '';
      calls.push('compare');
      compares.push({ label, inserted, parentPlaced });
      if (options.unchecked?.(label)) {
        return {
          outcome: 'unchecked',
          placed: false,
          code: 'too_far',
        } satisfies FoldRebaseComparison;
      }
      if (oldFingerprint === nowFingerprint)
        return { outcome: 'same', placed: parentPlaced, by: 'fingerprint' };
      const relative = now.trail.filter((entry) => !inserted.includes(entry));
      return canonicalJson(relative) === canonicalJson(old.trail)
        ? { outcome: 'same', placed: parentPlaced, by: 'relative' }
        : { outcome: 'differs', placed: false, code: 'moved' };
    },
    async recordRepeat(input) {
      calls.push('record');
      records.push(input);
      if (options.repeatRefusal) return { status: 'refused', code: options.repeatRefusal };
      const { op, revision, parent } = input;
      return {
        status: 'ok',
        op: { ...op, source: { ...op.source, revision }, parentState: fingerprintOf(parent.trail) },
      };
    },
    async rebuildRepeat(input) {
      calls.push('rebuild');
      rebuilds.push(input);
      if (options.repeatRefusal) return { status: 'refused', code: options.repeatRefusal };
      // As Repeat's preparation does, a Repeat in the range is never mirrored.
      if (input.steps.some((entry) => entry.op.kind === 'repeat'))
        return { status: 'refused', code: 'repeat_unsupported' };
      const op: FoldRepeatOp = {
        ...input.saved,
        source: input.source,
        parentState: fingerprintOf(input.parent.trail),
        steps: input.steps.map((entry) => ({
          op: entry.op,
          ...(entry.choices ? { choices: entry.choices } : {}),
          expect: fingerprintOf(entry.after.trail),
          sourceStep: entry.id,
        })),
      };
      const mirrored = input.inserted.map((label) => `mirror:${label}`);
      return { status: 'ok', op, carried: [...input.inserted, ...mirrored] };
    },
  };

  return { engine, rebase, calls, released, reseats, compares, records, rebuilds, returns };
}

type Setup = ReturnType<typeof fakeEngine> & {
  options: FakeOptions;
  old: FoldReplayProgress<Trail>;
  input: FoldRebaseInput<Trail>;
};

/**
 * `document` replayed, and X — the precrease `crease` unless `at.x` makes
 * another of `after`'s landing — folded from `after`'s landing, ready to go
 * in before `before`.
 */
async function setUp(
  document: FoldSequenceDocument,
  at: {
    after: string | null;
    before: string;
    activeChild?: FoldActiveChildren;
    x?: (parent: Trail) => FoldOp;
  },
  options: FakeOptions = {}
): Promise<Setup> {
  const fake = fakeEngine(options);
  const activeChild = at.activeChild ?? {};
  const old = await createFoldReplayer(fake.engine).run({
    loadId: 1,
    sequence: document,
    activeChild,
  });
  if (!old) throw new Error('The replay did not finish');
  const parent = at.after === null ? old.sheet : old.steps.get(at.after);
  const op = parent?.state && at.x ? at.x(parent.state) : crease;
  const x = parent?.state ? await fake.engine.step(parent.state, { op }) : null;
  if (!x?.landed) throw new Error('X did not land');
  // Forget what the set-up asked: the tests read what the refold asks.
  fake.calls.length = 0;
  fake.returns.length = 0;
  const input: FoldRebaseInput<Trail> = {
    document,
    activeChild,
    after: at.after,
    before: at.before,
    inserted: { id: 'x', op, state: x.state, fingerprint: x.fingerprint },
    old,
    current: () => true,
  };
  return { ...fake, options, old, input };
}

function finished(result: FoldRebaseResult<Trail>) {
  if (result.status !== 'done') throw new Error(`The refold ended ${result.status}`);
  return result;
}

/**
 * What the walk says it writes is what writing it gives. With every step
 * kept, as the walk folded it, a fresh replay says of each step what the walk
 * said, a break included, at the path that document spells for it. As
 * Insert anyway writes it (`result.document`: the insert with its re-pins
 * and its deletes, D9), each step it deletes is gone, and every other step
 * replays as the walk said. A step the file would not keep as it folded
 * (`unkept`) no write holds as the walk folded it: neither holds the walk to
 * its word on it, or on a step under it.
 */
async function expectWrittenAsPredicted(
  setup: Setup,
  result: Extract<FoldRebaseResult<Trail>, { status: 'done' }>
) {
  const { input } = setup;
  expect(result.draft).toEqual({
    after: input.after,
    before: input.before,
    op: input.inserted.op,
    expect: input.inserted.fingerprint,
  });
  const write = (deletes: readonly string[]) =>
    insertFoldStep(input.document, result.draft, { repins: result.repins, deletes }, () => 'x')
      ?.document;
  expect(result.document).toEqual(write(result.deletes));
  const tree = foldStepTree(input.document.steps);
  const under = (ids: readonly string[]) => new Set(ids.flatMap((id) => [...subtreeIds(tree, id)]));
  const unkept = [...result.nodes.values()].filter((node) => node.unkept).map((node) => node.id);
  const unsaid = under(unkept);
  const kept = write(unkept);
  if (!kept) throw new Error('the write with every step kept was refused');
  const replayOf = (sequence: FoldSequenceDocument) =>
    createFoldReplayer(fakeEngine(setup.options).engine).run({
      loadId: 2,
      sequence,
      activeChild: input.activeChild,
    });
  const said = (replay: FoldNodeReplay<Trail> | undefined) => ({
    status: replay?.status,
    fingerprint: replay?.fingerprint,
    refusal: replay?.refusal,
  });

  const all = await replayOf(kept);
  expect(all?.steps.get('x')).toMatchObject({
    status: 'ok',
    fingerprint: input.inserted.fingerprint,
  });
  for (const [id, node] of result.nodes) {
    if (unsaid.has(id)) continue;
    expect(node.replay.path, id).toBe(foldNodeDigest(kept, id));
    expect(said(all?.steps.get(id)), id).toEqual(said(node.replay));
  }

  const accepted = await replayOf(result.document);
  const deleted = under(result.deletes);
  for (const [id, node] of result.nodes) {
    if (deleted.has(id)) expect(accepted?.steps.has(id), `${id}, deleted`).toBe(false);
    else if (!unsaid.has(id)) expect(said(accepted?.steps.get(id)), id).toEqual(said(node.replay));
  }
}

const outcomes = (result: { nodes: ReadonlyMap<string, { outcome: string }> }) =>
  Object.fromEntries([...result.nodes].map(([id, node]) => [id, node.outcome]));
const quiet: FoldRebaseReport = {
  path: { broken: null, differs: [], unchecked: [], stopsAt: null },
  offPath: { brokenBranches: 0, differsBranches: 0, uncheckedBranches: 0 },
  total: 0,
};

/** An Unfold to step from `parent` back to `target`, its source as the replay of `steps` lands them. */
function returnTo(
  steps: readonly FoldStep[],
  parent: string,
  target: string | null,
  landings: { parent: string[]; target: string[] }
): FoldReturnOp {
  const path = foldNodeDigest(sequenceOf(steps), parent);
  if (!path) throw new Error(`No step ${parent}`);
  return {
    kind: 'unfold-to',
    target,
    source: {
      path,
      state: landedAt(...landings.parent),
      targetState: landedAt(...landings.target),
    },
  };
}

/** A Repeat of the steps `first` to `last` of `steps`, mirrored across x = 0.5, folding from `parent`'s landing. */
function repeatOf(
  steps: readonly FoldStep[],
  first: string,
  last: string,
  parentLanding: string[]
): FoldRepeatOp {
  const revision = foldNodeDigest(sequenceOf(steps), last);
  if (!revision) throw new Error(`No step ${last}`);
  const ids = steps.map((node) => node.id);
  const range = steps.slice(ids.indexOf(first), ids.indexOf(last) + 1);
  return {
    kind: 'repeat',
    source: { first, last, revision },
    parentState: landedAt(...parentLanding),
    axis: { n: [1, 0], d: 0.5 },
    steps: range.map((node) => ({ op: node.op, expect: STALE, sourceStep: node.id })),
  };
}

/** A valley precrease along the vertical line at `x`, as X is at 0.5. */
const creaseAt = (x: number): FoldPrecreaseOp => ({
  ...crease,
  line: {
    via: 'free',
    through: [
      [x, 0],
      [x, 1],
    ],
  },
});

/**
 * X as a Repeat of two precreases (D7), repeating step `first` of
 * `document` and stored as folding from the parent it is made on: the
 * creases it makes are `mirror:crease@0.3` and `mirror:crease@0.7`.
 */
function repeatX(document: FoldSequenceDocument, first: string): (parent: Trail) => FoldRepeatOp {
  const revision = foldNodeDigest(document, first);
  if (!revision) throw new Error(`No step ${first}`);
  return (parent) => ({
    kind: 'repeat',
    source: { first, last: first, revision },
    parentState: fingerprintOf(parent.trail),
    axis: { n: [1, 0], d: 0.5 },
    steps: [creaseAt(0.3), creaseAt(0.7)].map((op) => ({ op, expect: STALE, sourceStep: first })),
  });
}
const REPEAT_X_CREASES = ['mirror:crease@0.3', 'mirror:crease@0.7'];

describe('rebaseFoldSteps', () => {
  it('refolds every step on X; where all fold as they did, records again only the expects of steps that were OK', async () => {
    const document = sequenceOf([
      step('a', null, valleyAt(0.5)),
      step('b', 'a', valleyAt(0.25), { expect: landedAt('valley@0.5', 'valley@0.25') }),
      step('c', 'b', valleyAt(0.1)),
      step('d', 'c', valleyAt(0.05), { expect: STALE }),
    ]);
    const setup = await setUp(document, { after: 'a', before: 'b' });
    const result = finished(await rebaseFoldSteps(setup.rebase, setup.input));

    expect(
      [...result.nodes.values()].map((node) => [
        node.id,
        node.outcome,
        node.before,
        node.replay.status,
      ])
    ).toEqual([
      ['b', 'same', 'ok', 'ok'],
      ['c', 'same', 'ok', 'ok'],
      ['d', 'same', 'changed', 'changed'],
    ]);
    expect([...result.repins]).toEqual([
      [
        'b',
        {
          expected: valleyAt(0.25),
          op: valleyAt(0.25),
          choices: undefined,
          expect: landedAt('valley@0.5', CREASE, 'valley@0.25'),
        },
      ],
    ]);
    expect(result.report).toEqual({ ...quiet, total: 3 });
    expect(foldInsertNeedsReview(result.report)).toBe(false);
    // Every step folds on X's landing, re-seated against X's crease from its old parent and result.
    expect(setup.calls).toEqual([
      'inserted',
      'compare',
      'reseat valley@0.25',
      'step valley@0.25',
      'compare',
      'reseat valley@0.1',
      'step valley@0.1',
      'compare',
      'reseat valley@0.05',
      'step valley@0.05',
      'compare',
    ]);
    expect(setup.reseats[0]).toEqual({
      label: 'valley@0.25',
      inserted: [CREASE],
      oldParent: setup.old.steps.get('a')?.state,
      oldResult: setup.old.steps.get('b')?.state,
      newParent: setup.input.inserted.state,
    });
    expect(setup.reseats[1].newParent).toBe(result.nodes.get('b')?.replay.state);
    // The states it landed are the caller's now; X's always was.
    expect(result.owned.map((state) => state.trail.at(-1))).toEqual([
      'valley@0.25',
      'valley@0.1',
      'valley@0.05',
    ]);
    expect(result.owned).not.toContain(setup.input.inserted.state);
    expect(setup.released).toEqual([]);
    await expectWrittenAsPredicted(setup, result);
  });

  it('records again the expect of every step that was OK and lands, differing or unchecked too; keeps a changed step’s; gives none to a step that had none (D9)', async () => {
    const document = sequenceOf([
      step('a', null, valleyAt(0.5)),
      step('b', 'a', valleyAt(0.25), { expect: STALE }),
      step('c', 'b', valleyAt(0.1), {
        expect: landedAt('valley@0.5', 'valley@0.25', 'valley@0.1'),
      }),
      step('d', 'c', valleyAt(0.05), {
        expect: landedAt('valley@0.5', 'valley@0.25', 'valley@0.1', 'valley@0.05'),
      }),
      step('e', 'd', valleyAt(0.02)),
    ]);
    const setup = await setUp(
      document,
      { after: 'a', before: 'b' },
      { drift: (label) => label === 'valley@0.1', unchecked: (label) => label === 'valley@0.05' }
    );
    const result = finished(await rebaseFoldSteps(setup.rebase, setup.input));

    expect(
      [...result.nodes.values()].map((node) => [node.id, node.outcome, node.before, node.code])
    ).toEqual([
      ['b', 'same', 'changed', undefined],
      ['c', 'differs', 'ok', 'moved'],
      ['d', 'unchecked', 'ok', 'too_far'],
      ['e', 'differs', 'ok', 'moved'],
    ]);
    // Written, the steps that were OK take how they fold now; the changed one keeps what it was
    // saved at, as the insert did not change it; one with nothing saved stays without.
    expect(Object.fromEntries([...result.repins].map(([id, repin]) => [id, repin.expect]))).toEqual(
      {
        c: landedAt('valley@0.5', CREASE, 'valley@0.25', 'valley@0.1~'),
        d: landedAt('valley@0.5', CREASE, 'valley@0.25', 'valley@0.1~', 'valley@0.05'),
      }
    );
    expect(
      Object.fromEntries([...result.nodes].map(([id, node]) => [id, node.replay.status]))
    ).toEqual({
      b: 'changed',
      c: 'ok',
      d: 'ok',
      e: 'ok',
    });
    expect(result.report).toEqual({
      ...quiet,
      path: { ...quiet.path, differs: ['c', 'e'], unchecked: ['d'] },
      total: 4,
    });
    expect(foldInsertNeedsReview(result.report)).toBe(true);
    await expectWrittenAsPredicted(setup, result);
  });

  it('names a step that folded before and could not be checked, with none that differs, and asks about it; not one that had not landed (D8)', async () => {
    const document = sequenceOf([
      step('a', null, valleyAt(0.5)),
      step('b', 'a', valleyAt(0.25)),
      step('c', 'b', valleyAt(0.1), {
        expect: landedAt('valley@0.5', 'valley@0.25', 'valley@0.1'),
      }),
      // Refused until X's crease is under it: it lands now, with nothing it landed before to be checked against.
      step('d', 'c', valleyAt(0.05)),
    ]);
    const setup = await setUp(
      document,
      { after: 'a', before: 'b' },
      {
        unchecked: (label) => label === 'valley@0.1',
        refuse: (label, parent) =>
          label === 'valley@0.05' && !parent.trail.includes(CREASE) ? 'no_line' : null,
      }
    );
    expect(setup.old.steps.get('d')?.status).toBe('broken');
    const result = finished(await rebaseFoldSteps(setup.rebase, setup.input));

    expect(
      [...result.nodes.values()].map((node) => [node.id, node.outcome, node.before, node.code])
    ).toEqual([
      ['b', 'same', 'ok', undefined],
      ['c', 'unchecked', 'ok', 'too_far'],
      ['d', 'unchecked', 'broken', 'no_old_state'],
    ]);
    expect(result.report).toEqual({
      ...quiet,
      path: { ...quiet.path, unchecked: ['c'] },
      total: 3,
    });
    expect(foldInsertNeedsReview(result.report)).toBe(true);
    // Inserted anyway, it takes how it lands now, as a step that differs does (D9).
    expect(result.repins.get('c')?.expect).toBe(
      landedAt('valley@0.5', CREASE, 'valley@0.25', 'valley@0.1')
    );
    expect(result.nodes.get('c')?.replay.status).toBe('ok');
    await expectWrittenAsPredicted(setup, result);
  });

  it('counts a branch off the path holding a step that could not be checked, and asks about it (D8)', async () => {
    const document = sequenceOf([
      step('a', null, valleyAt(0.5)),
      step('b', 'a', valleyAt(0.25)),
      step('c', 'b', valleyAt(0.75)),
      step('f', 'b', valleyAt(0.6)),
      step('g', 'f', valleyAt(0.3)),
    ]);
    const setup = await setUp(
      document,
      { after: 'a', before: 'b', activeChild: { b: 'c' } },
      { unchecked: (label) => label === 'valley@0.3' }
    );
    const result = finished(await rebaseFoldSteps(setup.rebase, setup.input));

    expect(outcomes(result)).toEqual({ b: 'same', c: 'same', f: 'same', g: 'unchecked' });
    expect(result.report).toEqual({
      ...quiet,
      offPath: { ...quiet.offPath, uncheckedBranches: 1 },
      total: 4,
    });
    expect(foldInsertNeedsReview(result.report)).toBe(true);
    await expectWrittenAsPredicted(setup, result);
  });

  it('asks whether each step is placed from its parent: the step after X from X, and a step after one that differs not', async () => {
    const document = sequenceOf([
      step('a', null, valleyAt(0.5)),
      step('b', 'a', valleyAt(0.25)),
      step('c', 'b', valleyAt(0.1)),
      step('d', 'c', valleyAt(0.05)),
    ]);
    const setup = await setUp(
      document,
      { after: 'a', before: 'b' },
      { drift: (label) => label === 'valley@0.1' }
    );
    const result = finished(await rebaseFoldSteps(setup.rebase, setup.input));

    expect(setup.compares).toEqual([
      { label: CREASE, inserted: [CREASE], parentPlaced: true },
      { label: 'valley@0.25', inserted: [CREASE], parentPlaced: true },
      { label: 'valley@0.1~', inserted: [CREASE], parentPlaced: true },
      { label: 'valley@0.05', inserted: [CREASE], parentPlaced: false },
    ]);
    expect(Object.fromEntries([...result.nodes].map(([id, node]) => [id, node.placed]))).toEqual({
      b: true,
      c: false,
      d: false,
    });
  });

  it('breaks a step that no longer folds, and everything after it, and writes it deleted with them: the steps before it kept (D9)', async () => {
    const document = sequenceOf([
      step('a', null, valleyAt(0.5)),
      step('b', 'a', valleyAt(0.25)),
      step('c', 'b', valleyAt(0.1), {
        expect: landedAt('valley@0.5', 'valley@0.25', 'valley@0.1'),
      }),
      step('d', 'c', valleyAt(0.05)),
      step('e', 'd', valleyAt(0.02)),
    ]);
    const setup = await setUp(
      document,
      { after: 'a', before: 'b' },
      {
        reseat: (op) => (labelOf(op) === 'valley@0.1' ? valleyAt(0.11) : op),
        refuse: (label) => (label === 'valley@0.11' ? 'no_line' : null),
      }
    );
    const result = finished(await rebaseFoldSteps(setup.rebase, setup.input));

    expect(outcomes(result)).toEqual({ b: 'same', c: 'broken', d: 'inherited', e: 'inherited' });
    expect(result.nodes.get('c')).toMatchObject({ before: 'ok', code: 'no_line', placed: false });
    expect(result.nodes.get('e')?.replay).toMatchObject({
      status: 'broken',
      state: null,
      fingerprint: null,
      refusal: { at: 'c', code: 'no_line' },
    });
    expect([...result.repins]).toEqual([
      [
        'c',
        {
          expected: valleyAt(0.1),
          op: valleyAt(0.11),
          choices: undefined,
          expect: landedAt('valley@0.5', 'valley@0.25', 'valley@0.1'),
        },
      ],
    ]);
    expect(result.report).toEqual({
      ...quiet,
      path: { ...quiet.path, broken: { id: 'c', code: 'no_line' } },
      total: 4,
    });
    expect(foldInsertNeedsReview(result.report)).toBe(true);
    // Nothing after the break is folded or asked about.
    expect(setup.calls.slice(-2)).toEqual(['reseat valley@0.1', 'step valley@0.11']);
    // Written, the break goes with everything after it, and the step before it stays.
    expect(result.deletes).toEqual(['c']);
    expect(result.document.steps.map((node) => [node.id, node.parent])).toEqual([
      ['a', null],
      ['x', 'a'],
      ['b', 'x'],
    ]);
    await expectWrittenAsPredicted(setup, result);
  });

  it('does not report a step that was broken before the insert, and leaves it as it is', async () => {
    const document = sequenceOf([
      step('a', null, valleyAt(0.5)),
      step('b', 'a', valleyAt(0.25)),
      step('c', 'b', valleyAt(0.1)),
      step('d', 'c', valleyAt(0.05)),
    ]);
    const setup = await setUp(
      document,
      { after: 'a', before: 'b' },
      { refuse: (label) => (label === 'valley@0.1' ? 'no_line' : null) }
    );
    const result = finished(await rebaseFoldSteps(setup.rebase, setup.input));

    expect(outcomes(result)).toEqual({ b: 'same', c: 'broken', d: 'inherited' });
    expect(result.nodes.get('c')?.before).toBe('broken');
    expect(result.report).toEqual({ ...quiet, total: 3 });
    expect(foldInsertNeedsReview(result.report)).toBe(false);
    // The insert did not break it: it is written as it was, broken, and nothing goes.
    expect(result.deletes).toEqual([]);
    expect(result.document.steps.map((node) => node.id)).toEqual(['a', 'x', 'b', 'c', 'd']);
    await expectWrittenAsPredicted(setup, result);
  });

  it('records an Unfold to step back to a step above X again, its return passing through X', async () => {
    const above = [
      step('a', null, valleyAt(0.5)),
      step('b', 'a', valleyAt(0.25)),
      step('c', 'b', valleyAt(0.1)),
    ];
    const back = returnTo(above, 'c', 'a', {
      parent: ['valley@0.5', 'valley@0.25', 'valley@0.1'],
      target: ['valley@0.5'],
    });
    const document = sequenceOf([...above, step('r', 'c', back), step('k', 'r', valleyAt(0.05))]);
    const setup = await setUp(document, { after: 'b', before: 'c' });
    expect(setup.old.steps.get('r')?.status).toBe('ok');
    const result = finished(await rebaseFoldSteps(setup.rebase, setup.input));

    expect(outcomes(result)).toEqual({ c: 'same', r: 'same', k: 'same' });
    expect(result.repins.get('r')?.op).toEqual({
      ...back,
      source: {
        path: foldNodeDigest(result.document, 'c'),
        state: landedAt('valley@0.5', 'valley@0.25', CREASE, 'valley@0.1'),
        targetState: landedAt('valley@0.5'),
      },
    });
    // The paper it unfolds keeps X's crease: the history runs from the target through X.
    const [{ target, history }] = setup.returns;
    expect(target).toBe(setup.old.steps.get('a')?.state);
    expect(history).toEqual([
      setup.old.steps.get('a')?.state,
      setup.old.steps.get('b')?.state,
      setup.input.inserted.state,
      result.nodes.get('c')?.replay.state,
    ]);
    expect(history).toContain(setup.input.inserted.state);
    expect(setup.reseats.map((call) => call.label)).toEqual(['valley@0.1', 'valley@0.05']);
    await expectWrittenAsPredicted(setup, result);
  });

  it('records an Unfold to step back to a step under X against that step’s new state', async () => {
    const above = [
      step('a', null, valleyAt(0.5)),
      step('b', 'a', valleyAt(0.25)),
      step('c', 'b', valleyAt(0.1)),
    ];
    const back = returnTo(above, 'c', 'b', {
      parent: ['valley@0.5', 'valley@0.25', 'valley@0.1'],
      target: ['valley@0.5', 'valley@0.25'],
    });
    const document = sequenceOf([...above, step('r', 'c', back)]);
    const setup = await setUp(document, { after: 'a', before: 'b' });
    const result = finished(await rebaseFoldSteps(setup.rebase, setup.input));

    expect(outcomes(result)).toEqual({ b: 'same', c: 'same', r: 'same' });
    expect(result.repins.get('r')?.op).toEqual({
      ...back,
      source: {
        path: foldNodeDigest(result.document, 'c'),
        state: landedAt('valley@0.5', CREASE, 'valley@0.25', 'valley@0.1'),
        targetState: landedAt('valley@0.5', CREASE, 'valley@0.25'),
      },
    });
    expect(setup.returns[0].target).toBe(result.nodes.get('b')?.replay.state);
    await expectWrittenAsPredicted(setup, result);
  });

  it('breaks an Unfold to step whose return does not resolve, as its replay does', async () => {
    const steps = [
      step('a', null, valleyAt(0.5)),
      step('b', 'a', valleyAt(0.25)),
      step('c', 'b', valleyAt(0.1)),
      step('s', 'b', valleyAt(0.75)),
    ];
    // Back to a step off its own path: no return.
    const astray = returnTo(steps, 'c', 's', {
      parent: ['valley@0.5', 'valley@0.25', 'valley@0.1'],
      target: ['valley@0.5', 'valley@0.25', 'valley@0.75'],
    });
    const document = sequenceOf([...steps, step('r', 'c', astray), step('k', 'r', valleyAt(0.05))]);
    const setup = await setUp(document, { after: 'a', before: 'b', activeChild: { b: 'c' } });
    const result = finished(await rebaseFoldSteps(setup.rebase, setup.input));

    expect(outcomes(result)).toEqual({
      b: 'same',
      c: 'same',
      r: 'broken',
      k: 'inherited',
      s: 'same',
    });
    expect(result.nodes.get('r')).toMatchObject({
      before: 'broken',
      code: 'return_target_invalid',
      replay: { status: 'broken', refusal: { at: 'r', code: 'return_target_invalid' } },
    });
    expect(setup.returns).toEqual([]);
    expect(result.report).toEqual({ ...quiet, total: 5 });
    await expectWrittenAsPredicted(setup, result);
  });

  it('builds a Repeat whose range now holds X again, X included, and carries its mirror on', async () => {
    const range = [
      step('a', null, valleyAt(0.5)),
      step('b', 'a', valleyAt(0.25)),
      step('c', 'b', valleyAt(0.1)),
    ];
    const repeat = repeatOf(range, 'b', 'c', ['valley@0.5', 'valley@0.25', 'valley@0.1']);
    const document = sequenceOf([
      ...range,
      step('rp', 'c', repeat),
      step('k', 'rp', valleyAt(0.05)),
    ]);
    const setup = await setUp(document, { after: 'b', before: 'c' });
    expect(setup.old.steps.get('rp')?.status).toBe('ok');
    const result = finished(await rebaseFoldSteps(setup.rebase, setup.input));

    expect(outcomes(result)).toEqual({ c: 'same', rp: 'same', k: 'same' });
    expect(result.nodes.get('rp')?.rebuilt).toBe(true);
    const [rebuild] = setup.rebuilds;
    expect(rebuild.steps.map((entry) => entry.id)).toEqual(['b', 'x', 'c']);
    expect(rebuild.steps.map((entry) => [entry.before, entry.after])).toEqual([
      [setup.old.steps.get('a')?.state, setup.old.steps.get('b')?.state],
      [setup.old.steps.get('b')?.state, setup.input.inserted.state],
      [setup.input.inserted.state, result.nodes.get('c')?.replay.state],
    ]);
    expect(rebuild).toMatchObject({
      parent: result.nodes.get('c')?.replay.state,
      parentNode: { id: 'c', parent: 'x' },
      saved: repeat,
      source: { first: 'b', last: 'c', revision: foldNodeDigest(result.document, 'c') },
      baseline: 'a',
      oldParent: setup.old.steps.get('c')?.state,
      inserted: [CREASE],
      parentPlaced: true,
    });
    // What the rebuilt Repeat carries — X's crease and its mirror — is what the step after it re-seats against.
    expect(setup.reseats.at(-1)).toMatchObject({
      label: 'valley@0.05',
      inserted: [CREASE, `mirror:${CREASE}`],
    });
    expect(setup.compares.find((call) => call.label === `mirror:valley@0.1`)?.inserted).toEqual([
      CREASE,
      `mirror:${CREASE}`,
    ]);
    expect(setup.records).toEqual([]);
    await expectWrittenAsPredicted(setup, result);
  });

  it('records a Repeat whose range does not hold X again: at the range’s new revision when it lies under X', async () => {
    const range = [
      step('a', null, valleyAt(0.5)),
      step('b', 'a', valleyAt(0.25)),
      step('c', 'b', valleyAt(0.1)),
    ];
    const repeat = repeatOf(range, 'c', 'c', ['valley@0.5', 'valley@0.25', 'valley@0.1']);
    const document = sequenceOf([...range, step('rp', 'c', repeat)]);
    const setup = await setUp(document, { after: 'a', before: 'b' });
    const result = finished(await rebaseFoldSteps(setup.rebase, setup.input));

    expect(outcomes(result)).toEqual({ b: 'same', c: 'same', rp: 'same' });
    expect(setup.records).toEqual([
      {
        parent: result.nodes.get('c')?.replay.state,
        oldParent: setup.old.steps.get('c')?.state,
        op: repeat,
        revision: foldNodeDigest(result.document, 'c'),
        inserted: [CREASE],
      },
    ]);
    expect(setup.records[0].revision).not.toBe(repeat.source.revision);
    expect(result.nodes.get('rp')?.rebuilt).toBeUndefined();
    expect(result.repins.get('rp')?.op).toMatchObject({
      source: { revision: foldNodeDigest(result.document, 'c') },
      parentState: landedAt('valley@0.5', CREASE, 'valley@0.25', 'valley@0.1'),
    });
    await expectWrittenAsPredicted(setup, result);
  });

  it('records a Repeat whose range lies above X again at the revision it holds', async () => {
    const range = [
      step('a', null, valleyAt(0.5)),
      step('b', 'a', valleyAt(0.25)),
      step('c', 'b', valleyAt(0.1)),
    ];
    const repeat = repeatOf(range, 'a', 'b', ['valley@0.5', 'valley@0.25', 'valley@0.1']);
    const document = sequenceOf([...range, step('rp', 'c', repeat)]);
    const setup = await setUp(document, { after: 'b', before: 'c' });
    const result = finished(await rebaseFoldSteps(setup.rebase, setup.input));

    expect(setup.records.map((call) => call.revision)).toEqual([repeat.source.revision]);
    expect(outcomes(result)).toEqual({ c: 'same', rp: 'same' });
    await expectWrittenAsPredicted(setup, result);
  });

  it('breaks a Repeat its port cannot record or build again, keeping its op: the review hears the port’s reason, the prediction the replay’s', async () => {
    const range = [
      step('a', null, valleyAt(0.5)),
      step('b', 'a', valleyAt(0.25)),
      step('c', 'b', valleyAt(0.1)),
    ];
    const recorded = repeatOf(range, 'c', 'c', ['valley@0.5', 'valley@0.25', 'valley@0.1']);
    const document = sequenceOf([
      ...range,
      step('rp', 'c', recorded),
      step('k', 'rp', valleyAt(0.05)),
    ]);
    // A reason of the port's own, which no replay gives.
    const setup = await setUp(
      document,
      { after: 'a', before: 'b' },
      { repeatRefusal: 'repeat_choice' }
    );
    const result = finished(await rebaseFoldSteps(setup.rebase, setup.input));
    expect(outcomes(result)).toEqual({ b: 'same', c: 'same', rp: 'broken', k: 'inherited' });
    expect(setup.records).toHaveLength(1);
    expect(setup.rebuilds).toEqual([]);
    expect(result.repins.has('rp')).toBe(false);
    // The file keeps the op it holds, which its replay folds on the new parent and the engine refuses.
    expect(result.nodes.get('rp')).toMatchObject({
      code: 'repeat_choice',
      replay: { status: 'broken', refusal: { at: 'rp', code: 'repeat_failed' } },
    });
    expect(result.nodes.get('k')?.replay.refusal).toEqual({ at: 'rp', code: 'repeat_failed' });
    expect(result.report.path.broken).toEqual({ id: 'rp', code: 'repeat_choice' });
    // Written, it goes, and k after it (D9).
    expect(result.deletes).toEqual(['rp']);
    expect(setup.calls.slice(-2)).toEqual(['record', 'step repeat']);
    await expectWrittenAsPredicted(setup, result);

    const rebuilt = repeatOf(range, 'b', 'c', ['valley@0.5', 'valley@0.25', 'valley@0.1']);
    const holding = await setUp(
      sequenceOf([...range, step('rp', 'c', rebuilt)]),
      { after: 'b', before: 'c' },
      { repeatRefusal: 'repeat_choice' }
    );
    const broken = finished(await rebaseFoldSteps(holding.rebase, holding.input));
    expect(outcomes(broken)).toEqual({ c: 'same', rp: 'broken' });
    expect(holding.rebuilds).toHaveLength(1);
    expect(holding.records).toEqual([]);
    expect(broken.repins.has('rp')).toBe(false);
    expect(broken.nodes.get('rp')).toMatchObject({
      code: 'repeat_choice',
      replay: { status: 'broken', refusal: { at: 'rp', code: 'repeat_failed' } },
    });
    expect(broken.nodes.get('rp')?.rebuilt).toBeUndefined();
    await expectWrittenAsPredicted(holding, broken);
  });

  it('puts a Repeat of precreases in as X: every crease it made is carried on, and it is written as predicted (D7)', async () => {
    const document = sequenceOf([
      step('a', null, valleyAt(0.5)),
      step('b', 'a', valleyAt(0.25), { expect: landedAt('valley@0.5', 'valley@0.25') }),
      step('c', 'b', valleyAt(0.1)),
    ]);
    const setup = await setUp(document, { after: 'a', before: 'b', x: repeatX(document, 'a') });
    expect(setup.input.inserted.op.kind).toBe('repeat');
    const result = finished(await rebaseFoldSteps(setup.rebase, setup.input));

    expect(outcomes(result)).toEqual({ b: 'same', c: 'same' });
    expect(foldInsertNeedsReview(result.report)).toBe(false);
    // Both of its creases, not only the last entry's: every step under it re-seats against them.
    expect(setup.calls.slice(0, 2)).toEqual(['inserted', 'compare']);
    expect(setup.reseats.map((call) => [call.label, call.inserted])).toEqual([
      ['valley@0.25', REPEAT_X_CREASES],
      ['valley@0.1', REPEAT_X_CREASES],
    ]);
    expect(result.repins.get('b')?.expect).toBe(
      landedAt('valley@0.5', ...REPEAT_X_CREASES, 'valley@0.25')
    );
    expect(result.document.steps.find((node) => node.id === 'x')).toMatchObject({
      parent: 'a',
      op: setup.input.inserted.op,
      expect: setup.input.inserted.fingerprint,
    });
    expect(result.document.steps.find((node) => node.id === 'b')?.parent).toBe('x');
    await expectWrittenAsPredicted(setup, result);
  });

  it('folds as stored a later Repeat whose range now holds a Repeat X, which Repeat never mirrors: it breaks, and the review hears why (D4, D7)', async () => {
    const range = [
      step('a', null, valleyAt(0.5)),
      step('b', 'a', valleyAt(0.25)),
      step('c', 'b', valleyAt(0.1)),
    ];
    const repeat = repeatOf(range, 'b', 'c', ['valley@0.5', 'valley@0.25', 'valley@0.1']);
    const document = sequenceOf([
      ...range,
      step('rp', 'c', repeat),
      step('k', 'rp', valleyAt(0.05)),
    ]);
    const setup = await setUp(document, { after: 'b', before: 'c', x: repeatX(document, 'b') });
    const result = finished(await rebaseFoldSteps(setup.rebase, setup.input));

    expect(outcomes(result)).toEqual({ c: 'same', rp: 'broken', k: 'inherited' });
    // Built again from its range, X included, as for a precrease X — which the port refuses.
    expect(setup.rebuilds.map((call) => call.steps.map((entry) => entry.id))).toEqual([
      ['b', 'x', 'c'],
    ]);
    expect(setup.rebuilds[0]?.steps[1]?.op).toEqual(setup.input.inserted.op);
    expect(setup.records).toEqual([]);
    expect(result.repins.has('rp')).toBe(false);
    // The file keeps the op it holds, which its replay folds on the new parent and the engine refuses.
    expect(result.nodes.get('rp')).toMatchObject({
      code: 'repeat_unsupported',
      replay: { status: 'broken', refusal: { at: 'rp', code: 'repeat_failed' } },
    });
    expect(result.nodes.get('rp')?.rebuilt).toBeUndefined();
    expect(result.report.path.broken).toEqual({ id: 'rp', code: 'repeat_unsupported' });
    expect(result.deletes).toEqual(['rp']);
    expect(foldInsertNeedsReview(result.report)).toBe(true);
    await expectWrittenAsPredicted(setup, result);
  });

  it('judges a Repeat its port cannot record again as any step when the op it keeps still lands: its parent as it was, below an Import CP', async () => {
    const above = [
      step('a', null, valleyAt(0.5)),
      step('b', 'a', valleyAt(0.25)),
      step('j', 'b', importCp),
      step('k', 'j', valleyAt(0.05)),
    ];
    const stored: FoldRepeatOp = {
      ...repeatOf(above, 'k', 'k', []),
      parentState: fingerprintOf(['import:cp', 'valley@0.05']),
    };
    const document = sequenceOf([
      ...above,
      step('rp', 'k', stored),
      step('m', 'rp', valleyAt(0.02)),
    ]);
    const setup = await setUp(
      document,
      { after: 'a', before: 'b' },
      { repeatRefusal: 'repeat_choice' }
    );
    expect(setup.old.steps.get('rp')?.status).toBe('ok');
    const result = finished(await rebaseFoldSteps(setup.rebase, setup.input));

    expect(setup.records).toHaveLength(1);
    expect(outcomes(result)).toEqual({ b: 'same', j: 'same', k: 'same', rp: 'same', m: 'same' });
    expect(result.nodes.get('rp')).toMatchObject({ replay: { status: 'ok', refusal: null } });
    expect(result.nodes.get('rp')?.code).toBeUndefined();
    expect(result.repins.has('rp')).toBe(false);
    expect(result.report).toEqual({ ...quiet, path: { ...quiet.path, stopsAt: 'j' }, total: 5 });
    await expectWrittenAsPredicted(setup, result);
  });

  it('folds as it is stored a Repeat whose range ends on a branch it has not refolded yet', async () => {
    const steps = [
      step('a', null, valleyAt(0.5)),
      step('b', 'a', valleyAt(0.25)),
      step('c', 'b', valleyAt(0.1)),
      step('d', 'c', valleyAt(0.05)),
    ];
    // Its range, b to d, ends off its own path: d folds from c beside it, and comes after it.
    const astray = repeatOf(steps, 'b', 'd', ['valley@0.5', 'valley@0.25', 'valley@0.1']);
    const document = sequenceOf([...steps, step('rp', 'c', astray)]);
    const setup = await setUp(document, { after: 'b', before: 'c', activeChild: { c: 'rp' } });
    expect(setup.old.steps.get('rp')?.status).toBe('ok');
    const result = finished(await rebaseFoldSteps(setup.rebase, setup.input));

    expect(outcomes(result)).toEqual({ c: 'same', rp: 'broken', d: 'same' });
    expect(setup.rebuilds).toEqual([]);
    expect(result.nodes.get('rp')).toMatchObject({
      code: 'repeat_state_unavailable',
      replay: { status: 'broken', refusal: { at: 'rp', code: 'repeat_failed' } },
    });
    await expectWrittenAsPredicted(setup, result);
  });

  it('stops X’s crease at an Import CP: the import is re-seated, the steps after it carry nothing', async () => {
    const document = sequenceOf([
      step('a', null, valleyAt(0.5)),
      step('b', 'a', valleyAt(0.25)),
      step('j', 'b', importCp),
      step('k', 'j', valleyAt(0.05)),
    ]);
    const setup = await setUp(document, { after: 'a', before: 'b' });
    const result = finished(await rebaseFoldSteps(setup.rebase, setup.input));

    expect(outcomes(result)).toEqual({ b: 'same', j: 'same', k: 'same' });
    expect(setup.reseats.map((call) => [call.label, call.inserted])).toEqual([
      ['valley@0.25', [CREASE]],
      ['cp-jump', [CREASE]],
    ]);
    expect(setup.compares.map((call) => call.inserted)).toEqual([[CREASE], [CREASE], [], []]);
    expect(result.report).toEqual({ ...quiet, path: { ...quiet.path, stopsAt: 'j' }, total: 3 });
    expect(foldInsertNeedsReview(result.report)).toBe(true);
    await expectWrittenAsPredicted(setup, result);
  });

  it('refolds the path through X first, then the branches off it, and counts the branches a change reaches', async () => {
    const document = sequenceOf([
      step('a', null, valleyAt(0.5)),
      step('b', 'a', valleyAt(0.25)),
      step('c', 'b', valleyAt(0.75)),
      step('d', 'c', valleyAt(0.1)),
      step('f', 'b', valleyAt(0.6)),
      step('g', 'f', valleyAt(0.3)),
      step('h', 'b', valleyAt(0.4)),
    ]);
    const setup = await setUp(
      document,
      { after: 'a', before: 'b', activeChild: { b: 'c' } },
      {
        drift: (label) => label === 'valley@0.1' || label === 'valley@0.4',
        refuse: (label, parent) =>
          label === 'valley@0.6' && parent.trail.includes(CREASE) ? 'no_line' : null,
      }
    );
    const progress: FoldRebaseProgress<Trail>[] = [];
    const result = finished(
      await rebaseFoldSteps(setup.rebase, {
        ...setup.input,
        onProgress: (step) => progress.push(step),
      })
    );

    expect(progress.map(({ done, total, node }) => [done, total, node.id])).toEqual([
      [1, 6, 'b'],
      [2, 6, 'c'],
      [3, 6, 'd'],
      [4, 6, 'f'],
      [5, 6, 'h'],
      [6, 6, 'g'],
    ]);
    expect(progress.map(({ node }) => node)).toEqual([...result.nodes.values()]);
    expect(setup.calls.filter((call) => call.startsWith('step'))).toEqual([
      'step valley@0.25',
      'step valley@0.75',
      'step valley@0.1',
      'step valley@0.6',
      'step valley@0.4',
    ]);
    expect(outcomes(result)).toEqual({
      b: 'same',
      c: 'same',
      d: 'differs',
      f: 'broken',
      h: 'differs',
      g: 'inherited',
    });
    expect(result.report).toEqual({
      path: { broken: null, differs: ['d'], unchecked: [], stopsAt: null },
      offPath: { brokenBranches: 1, differsBranches: 1, uncheckedBranches: 0 },
      total: 6,
    });
    // The branch's step that broke goes with the step under it; the others stay (D9).
    expect(result.deletes).toEqual(['f']);
    expect(result.document.steps.map((node) => node.id)).toEqual(['a', 'x', 'b', 'c', 'd', 'h']);
    await expectWrittenAsPredicted(setup, result);
  });

  it('puts X in from the flat sheet, before the first step', async () => {
    const document = sequenceOf([step('a', null, valleyAt(0.5)), step('b', 'a', valleyAt(0.25))]);
    const setup = await setUp(document, { after: null, before: 'a' });
    const result = finished(await rebaseFoldSteps(setup.rebase, setup.input));

    expect(outcomes(result)).toEqual({ a: 'same', b: 'same' });
    expect(setup.reseats[0]).toMatchObject({
      oldParent: setup.old.sheet.state,
      newParent: setup.input.inserted.state,
    });
    expect(result.document.steps.map((node) => [node.id, node.parent])).toEqual([
      ['x', null],
      ['a', 'x'],
      ['b', 'a'],
    ]);
    await expectWrittenAsPredicted(setup, result);
  });

  it('predicts each step’s path from the ops above it as they are written', async () => {
    const document = sequenceOf([
      step('a', null, valleyAt(0.5)),
      step('b', 'a', valleyAt(0.25)),
      step('c', 'b', valleyAt(0.1)),
    ]);
    const setup = await setUp(
      document,
      { after: 'a', before: 'b' },
      { reseat: (op) => (labelOf(op) === 'valley@0.25' ? valleyAt(0.26) : op) }
    );
    const result = finished(await rebaseFoldSteps(setup.rebase, setup.input));

    expect(result.repins.get('b')?.op).toEqual(valleyAt(0.26));
    expect(result.nodes.get('c')?.replay.path).toBe(foldNodeDigest(result.document, 'c'));
    expect(result.nodes.get('c')?.replay.path).not.toBe(
      foldNodeDigest(
        insertFoldStep(document, result.draft, { repins: new Map(), deletes: [] }, () => 'x')!
          .document,
        'c'
      )
    );
    await expectWrittenAsPredicted(setup, result);
  });

  it('stops when cancelled, after the call it was waiting on, and asks the port nothing more', async () => {
    const document = sequenceOf([
      step('a', null, valleyAt(0.5)),
      step('b', 'a', valleyAt(0.25)),
      step('c', 'b', valleyAt(0.1)),
    ]);
    const setup = await setUp(document, { after: 'a', before: 'b' });
    let asked = 0;
    const stopped = await rebaseFoldSteps(setup.rebase, {
      ...setup.input,
      current: () => (asked += 1) < 2,
    });
    expect(stopped).toEqual({ status: 'stopped', owned: [] });
    expect(setup.calls).toEqual(['inserted', 'compare']);

    // Stopped once a state has landed, it hands that state over.
    const later = await setUp(document, { after: 'a', before: 'b' });
    let answered = 0;
    const handed = await rebaseFoldSteps(later.rebase, {
      ...later.input,
      current: () => (answered += 1) < 4,
    });
    expect(handed).toEqual({
      status: 'stopped',
      owned: [{ trail: [SHEET, 'valley@0.5', CREASE, 'valley@0.25'] }],
    });
    expect(later.calls).toEqual(['inserted', 'compare', 'reseat valley@0.25', 'step valley@0.25']);
    expect(later.released).toEqual([]);
  });

  it('stops, and does not fail, when a call it was waiting on fails once the insert is cancelled', async () => {
    const document = sequenceOf([
      step('a', null, valleyAt(0.5)),
      step('b', 'a', valleyAt(0.25)),
      step('c', 'b', valleyAt(0.1)),
      step('d', 'c', valleyAt(0.05)),
    ]);
    const setup = await setUp(document, { after: 'a', before: 'b' });
    let cancelled = false;
    const port: FoldRebasePort<Trail, Crease> = {
      ...setup.rebase,
      async step(parent, request) {
        if (labelOf(request.op) !== 'valley@0.1') return setup.rebase.step(parent, request);
        // The insert is cancelled — the engine lost, or Esc — and the call under way fails with it.
        cancelled = true;
        throw new Error('The call was abandoned');
      },
    };
    const result = await rebaseFoldSteps(port, { ...setup.input, current: () => !cancelled });

    // What landed is the caller's to let go of: an engine that is gone has nothing to release.
    expect(result).toEqual({
      status: 'stopped',
      owned: [{ trail: [SHEET, 'valley@0.5', CREASE, 'valley@0.25'] }],
    });
    expect(setup.released).toEqual([]);
  });

  it('refuses, before it folds anything, an insert that cannot go in where it was asked', async () => {
    const document = sequenceOf([
      step('a', null, valleyAt(0.5)),
      step('b', 'a', valleyAt(0.25)),
      step('c', 'b', valleyAt(0.1)),
    ]);
    const setup = await setUp(document, { after: 'a', before: 'b' });
    const refusal = async (change: Partial<FoldRebaseInput<Trail>>) => {
      const result = await rebaseFoldSteps(setup.rebase, { ...setup.input, ...change });
      return result.status === 'refused' ? result.code : result.status;
    };
    const locked: FoldLockedStep = {
      id: 'l',
      parent: 'c',
      unknown: { id: 'l', parent: 'c', op: { kind: 'sink' } },
    };
    const { inserted, old } = setup.input;

    // A Repeat known only by its kind, its entries not prepared yet, is no step to put in (D8).
    expect(
      await refusal({ inserted: { ...inserted, op: { kind: 'repeat' } as unknown as FoldOp } })
    ).toBe('insert_not_insertable');
    expect(await refusal({ inserted: { ...inserted, id: 'c' } })).toBe('insert_not_insertable');
    expect(await refusal({ document: { ...document, steps: [...document.steps, locked] } })).toBe(
      'insert_locked_later'
    );
    expect(await refusal({ before: 'c' })).toBe('insert_target_moved');
    expect(await refusal({ after: 'c', before: 'b' })).toBe('insert_target_moved');
    expect(await refusal({ old: { ...old, done: false } })).toBe('insert_target_moved');
    expect(await refusal({ old: { ...old, sequenceId: 'fold-b' } })).toBe('insert_target_moved');
    const unreplayed = new Map([...old.steps].filter(([id]) => id !== 'c'));
    expect(await refusal({ old: { ...old, steps: unreplayed } })).toBe('insert_target_moved');
    expect(setup.calls).toEqual([]);
  });

  it('refuses, before it folds anything, a finished replay of another revision of the sequence', async () => {
    const stepsWith = (c: FoldOp) => [
      step('a', null, valleyAt(0.5)),
      step('b', 'a', valleyAt(0.25)),
      step('c', 'b', c),
      step('d', 'c', valleyAt(0.05)),
    ];
    const document = sequenceOf(stepsWith(valleyAt(0.1)));
    const setup = await setUp(document, { after: 'a', before: 'b' });
    const refusal = async (change: Partial<FoldRebaseInput<Trail>>) => {
      const result = await rebaseFoldSteps(setup.rebase, { ...setup.input, ...change });
      return result.status === 'refused' ? result.code : result.status;
    };
    // The same sequence, finished, but replayed before c was edited: c and d landed another op.
    const earlier = await createFoldReplayer(fakeEngine().engine).run({
      loadId: 1,
      sequence: sequenceOf(stepsWith(valleyAt(0.12))),
    });
    if (!earlier) throw new Error('The replay did not finish');
    expect(earlier).toMatchObject({ sequenceId: document.id, done: true });
    expect(await refusal({ old: earlier })).toBe('insert_target_moved');

    // Nor a replay that has the step X folds from, or the sheet, at a path the document does not give it.
    const { old } = setup;
    const elsewhere = 'fh1:00000000000000ff' as const;
    const a = old.steps.get('a');
    if (!a) throw new Error('No replay of a');
    const moved = new Map(old.steps).set('a', { ...a, path: elsewhere });
    expect(await refusal({ old: { ...old, steps: moved } })).toBe('insert_target_moved');
    const sheet = { ...old.sheet, path: elsewhere };
    expect(await refusal({ after: null, before: 'a', old: { ...old, sheet } })).toBe(
      'insert_target_moved'
    );
    expect(setup.calls).toEqual([]);
  });

  it('lets go of every state it landed when the port fails, and fails with it', async () => {
    const document = sequenceOf([
      step('a', null, valleyAt(0.5)),
      step('b', 'a', valleyAt(0.25)),
      step('c', 'b', valleyAt(0.1)),
      step('d', 'c', valleyAt(0.05)),
    ]);
    const setup = await setUp(document, { after: 'a', before: 'b' }, { throwAt: 'valley@0.1' });
    await expect(rebaseFoldSteps(setup.rebase, setup.input)).rejects.toThrow(
      'The engine went away at valley@0.1'
    );
    expect(setup.released).toEqual([{ trail: [SHEET, 'valley@0.5', CREASE, 'valley@0.25'] }]);
    expect(setup.released).not.toContain(setup.input.inserted.state);
  });

  it('breaks a step that lands as the file would not keep it, and writes it deleted with the steps after it; the walk goes on (D9)', async () => {
    const document = sequenceOf([
      step('a', null, valleyAt(0.5)),
      step('b', 'a', valleyAt(0.25)),
      step('c', 'b', valleyAt(0.1)),
      step('d', 'c', valleyAt(0.05)),
      step('f', 'b', valleyAt(0.6)),
    ]);
    // A key the tools use and the file does not write, which would change the fold once read back.
    const unkept = { ...valleyAt(0.1), closure: 'refuse' } as unknown as FoldOp;
    const setup = await setUp(
      document,
      { after: 'a', before: 'b', activeChild: { b: 'c' } },
      { reseat: (op) => (labelOf(op) === 'valley@0.1' ? unkept : op) }
    );
    const result = finished(await rebaseFoldSteps(setup.rebase, setup.input));

    // c lands, but no write can hold it as it landed: it breaks there, and d under it.
    expect(outcomes(result)).toEqual({ b: 'same', c: 'broken', d: 'inherited', f: 'same' });
    expect(result.nodes.get('c')).toMatchObject({
      before: 'ok',
      code: 'repin_not_kept',
      placed: false,
      unkept: true,
      replay: { status: 'broken', state: null, refusal: { at: 'c', code: 'repin_not_kept' } },
    });
    expect(result.nodes.get('d')?.replay.refusal).toEqual({ at: 'c', code: 'repin_not_kept' });
    // The branch beside it is folded all the same.
    expect(setup.calls.filter((call) => call.startsWith('step'))).toEqual([
      'step valley@0.25',
      'step valley@0.1',
      'step valley@0.6',
    ]);
    // Nothing the file would not keep is recorded, and nothing refuses the insert: c goes as a break goes.
    expect(result.repins.has('c')).toBe(false);
    expect(result.report).toEqual({
      ...quiet,
      path: { ...quiet.path, broken: { id: 'c', code: 'repin_not_kept' } },
      total: 4,
    });
    expect(result.deletes).toEqual(['c']);
    expect(result.document.steps.map((node) => [node.id, node.parent])).toEqual([
      ['a', null],
      ['x', 'a'],
      ['b', 'x'],
      ['f', 'b'],
    ]);
    // c's landing is the caller's, which no replay is handed.
    expect(result.owned).toContainEqual({
      trail: [SHEET, 'valley@0.5', CREASE, 'valley@0.25', 'valley@0.1'],
    });
    expect(setup.released).toEqual([]);
    await expectWrittenAsPredicted(setup, result);
  });

  it('writes no re-pin the file would not keep for a step that no longer folds: it is deleted all the same, and nothing is refused (D9)', async () => {
    const document = sequenceOf([
      step('a', null, valleyAt(0.5)),
      step('b', 'a', valleyAt(0.25)),
      step('c', 'b', valleyAt(0.1)),
      step('d', 'c', valleyAt(0.05)),
    ]);
    const unkept = { ...valleyAt(0.11), closure: 'refuse' } as unknown as FoldOp;
    const setup = await setUp(
      document,
      { after: 'a', before: 'b' },
      {
        reseat: (op) => (labelOf(op) === 'valley@0.1' ? unkept : op),
        refuse: (label) => (label === 'valley@0.11' ? 'no_line' : null),
      }
    );
    const result = finished(await rebaseFoldSteps(setup.rebase, setup.input));

    expect(outcomes(result)).toEqual({ b: 'same', c: 'broken', d: 'inherited' });
    expect(result.nodes.get('c')).toMatchObject({ before: 'ok', code: 'no_line', unkept: true });
    expect(result.repins.has('c')).toBe(false);
    expect(result.report.path.broken).toEqual({ id: 'c', code: 'no_line' });
    expect(result.deletes).toEqual(['c']);
    expect(result.document.steps.map((node) => node.id)).toEqual(['a', 'x', 'b']);
    await expectWrittenAsPredicted(setup, result);
  });

  it.each([
    {
      now: 'breaks again',
      refuse: (label: string) => (label === 'valley@0.1' ? 'no_line' : null),
      code: 'no_line',
    },
    {
      now: 'lands',
      refuse: (label: string, parent: Trail) =>
        label === 'valley@0.1' && !parent.trail.includes(CREASE) ? 'no_line' : null,
      code: 'repin_not_kept',
    },
  ])(
    'leaves a step that was broken before as it is stored where the file would not keep it as it folds now, and it $now: nothing refused, nothing deleted',
    async ({ refuse, code }) => {
      const document = sequenceOf([
        step('a', null, valleyAt(0.5)),
        step('b', 'a', valleyAt(0.25)),
        step('c', 'b', valleyAt(0.1)),
        step('d', 'c', valleyAt(0.05)),
      ]);
      const unkept = { ...valleyAt(0.1), closure: 'refuse' } as unknown as FoldOp;
      const setup = await setUp(
        document,
        { after: 'a', before: 'b' },
        { reseat: (op) => (labelOf(op) === 'valley@0.1' ? unkept : op), refuse }
      );
      const result = finished(await rebaseFoldSteps(setup.rebase, setup.input));

      expect(outcomes(result)).toEqual({ b: 'same', c: 'broken', d: 'inherited' });
      expect(result.nodes.get('c')).toMatchObject({ before: 'broken', code, unkept: true });
      expect(result.nodes.get('c')?.replay.state).toBeNull();
      expect(result.repins.has('c')).toBe(false);
      // The insert did not break it: it is not reported, and is written as it was stored.
      expect(result.report).toEqual({ ...quiet, total: 3 });
      expect(result.deletes).toEqual([]);
      expect(result.document.steps.map((node) => [node.id, node.op])).toEqual([
        ['a', valleyAt(0.5)],
        ['x', crease],
        ['b', valleyAt(0.25)],
        ['c', valleyAt(0.1)],
        ['d', valleyAt(0.05)],
      ]);
      await expectWrittenAsPredicted(setup, result);
    }
  );
});

describe('foldInsertNeedsReview', () => {
  it('asks about anything beyond X: a break, a step that folds otherwise or could not be checked, an import, a branch', () => {
    expect(foldInsertNeedsReview(quiet)).toBe(false);
    expect(foldInsertNeedsReview({ ...quiet, total: 12 })).toBe(false);
    for (const report of [
      { ...quiet, path: { ...quiet.path, broken: { id: 'c', code: 'no_line' } } },
      { ...quiet, path: { ...quiet.path, differs: ['c'] } },
      { ...quiet, path: { ...quiet.path, unchecked: ['c'] } },
      { ...quiet, path: { ...quiet.path, stopsAt: 'j' } },
      { ...quiet, offPath: { ...quiet.offPath, brokenBranches: 1 } },
      { ...quiet, offPath: { ...quiet.offPath, differsBranches: 2 } },
      { ...quiet, offPath: { ...quiet.offPath, uncheckedBranches: 1 } },
    ]) {
      expect(foldInsertNeedsReview(report), JSON.stringify(report)).toBe(true);
    }
  });
});
