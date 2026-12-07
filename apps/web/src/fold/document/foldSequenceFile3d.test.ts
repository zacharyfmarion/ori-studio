import { describe, expect, it } from 'vitest';
import { foldStepKey } from './foldDigest';
import {
  isLockedStep,
  type FoldLockedStep,
  type FoldOp,
  type FoldStep,
} from './foldSequenceDocument';
import { appendFoldStep } from './foldSequenceEdits';
import {
  readBackFoldStep,
  readFoldSequence,
  writeFoldOp,
  writeFoldSequence,
  type HeldFoldSequence,
} from './foldSequenceFile';
import { sequenceOf, step } from './foldSequence.fixtures';
import { foldStepTree, lockedIds } from './foldStepTree';

/**
 * A 3D step's fields as the file reads and writes them
 * (`implementation-plans/fold-3d-folds.md`, "Document and compatibility"):
 * a plain fold's `angle`, `on` and `up`, a precrease's `on` and an import's
 * `up` and `spatial` (a pattern with creases folded short of flat, which lands
 * a 3D state). Each is written only when present, after every other field, so a step
 * on flat paper is written byte for byte as it was; a field that does not
 * read locks its step, as any field that does not read does; and a build from
 * before them locks the step and its subtree, never folding it flat. No
 * version moves: the sequence's `formatVersion` stays 2.
 */

const LINE = {
  via: 'free',
  through: [
    [0, 0.5],
    [1, 0.5],
  ],
};
const ALL = { scope: 'all' };
const PLANE = { on: [0.1, 0.9], seen: 'back' };
const PLEAT = {
  kind: 'pleat',
  line: LINE,
  second: {
    via: 'free',
    through: [
      [0, 0.75],
      [1, 0.75],
    ],
  },
  moving: [0.5, 0.65],
  seed: ALL,
  plane: PLANE,
};
const SQUASH = { kind: 'squash', flap: [0.1, 0.9], plane: PLANE, direction: 'valley' };

/** A flap raised to 90° off the flat sheet, as this build writes it: every key in its written order. */
const RAISE = {
  kind: 'valley',
  line: LINE,
  moving: [0.5, 0.75],
  seed: ALL,
  landing: { kind: 'outer' },
  angle: 90,
  on: [0.5, 0.75],
};

/** A precrease on the raised flap, read on the flap's front. */
const PRECREASE = {
  kind: 'precrease',
  line: {
    via: 'free',
    through: [
      [0.5, 0.5],
      [0.5, 1],
    ],
  },
  direction: 'mountain',
  moving: [0.75, 0.75],
  seed: ALL,
  on: [0.75, 0.75],
};

/** A pinch on the raised flap: its extent, then its face. */
const PINCH = {
  ...without(PRECREASE, 'on'),
  extent: { kind: 'pinch', at: { kind: 'point', at: [0.5, 0.75] }, length: 0.0625 },
  on: [0.75, 0.75],
};

/** An import after a 3D state: the side of the root face that faces the viewer. */
const JUMP = {
  kind: 'cp-jump',
  cpJson: '{"vertices_coords":[]}',
  orderJson: '[]',
  origin: 'cp',
  up: 'back',
};

/** An import from a project crease pattern, turned in the Layer order dialog, after a 3D state. */
const LINKED_JUMP = {
  ...without(JUMP, 'up'),
  source: { documentId: 'cp-1', revision: 'r2' },
  turnDeg: -90,
  up: 'front',
};

/** An import of a pattern with creases folded short of flat: it lands a 3D state. */
const SPATIAL_JUMP = { ...without(JUMP, 'up'), spatial: true };

/** The same from the project's Edit pattern, after a 3D state. */
const LINKED_SPATIAL_JUMP = {
  ...without(JUMP, 'up'),
  source: { documentId: 'cp-1', revision: 'r3' },
  up: 'back',
  spatial: true,
};

/** A fold on flat paper, as every build writes it. */
const FLAT = without(without(RAISE, 'angle'), 'on');

/** `op` without `key`. */
function without(op: Record<string, unknown>, key: string): Record<string, unknown> {
  return Object.fromEntries(Object.entries(op).filter(([k]) => k !== key));
}

const node = (id: string, parent: string | null, op: unknown) => ({ id, parent, op });

/** A sequence of these raw nodes, read as a project file's: never copied, so a locked one is written back as the same value. */
function readSteps(steps: Record<string, unknown>[]): HeldFoldSequence {
  const held = readFoldSequence({ formatVersion: 2, id: 'fold-a', title: '', steps });
  if (!held) throw new Error('expected a sequence');
  return held;
}

/** The step a lone raw op reads as; it must read. */
function readOne(op: Record<string, unknown>, id = 'a'): FoldStep {
  const read = readSteps([node(id, null, op)]).document.steps[0];
  if (!read || isLockedStep(read)) throw new Error(`${JSON.stringify(op)} does not read`);
  return read;
}

describe('a 3D step’s fields in the file', () => {
  const ops: Record<string, unknown>[] = [
    RAISE,
    { ...RAISE, kind: 'mountain', angle: 22.5 },
    { ...RAISE, angle: 33.3333333 },
    // Along a crease that stands: the angle it is set to, open and folded flat.
    { ...RAISE, line: { via: 'crease', at: [0.5, 0.5] }, angle: 0 },
    { ...RAISE, line: { via: 'crease', at: [0.5, 0.5] }, angle: 180, up: 'front' },
    // On a 3D parent, turned all the way: its face, and the side up once the frame is re-based.
    without(RAISE, 'angle'),
    { ...without(RAISE, 'angle'), up: 'back' },
    // Landing against stationary layers in its own plane.
    { ...without(RAISE, 'angle'), landing: { kind: 'against', targets: [[0.5, 0.25]] } },
    PRECREASE,
    PINCH,
    JUMP,
    LINKED_JUMP,
    SPATIAL_JUMP,
    LINKED_SPATIAL_JUMP,
    PLEAT,
    SQUASH,
    ...['inside-reverse', 'outside-reverse', 'open-sink', 'closed-sink', 'unsink'].map((kind) => ({
      kind,
      line: LINE,
      moving: [0.5, 0.75],
      seed: ALL,
      plane: PLANE,
    })),
  ];

  it('reads each on the ops that take it, and writes the op back byte for byte', () => {
    for (const op of ops) {
      const held = readSteps([node('a', null, op)]);
      const read = held.document.steps[0]!;
      expect(isLockedStep(read), JSON.stringify(op)).toBe(false);
      expect((read as FoldStep).op, JSON.stringify(op)).toEqual(op);
      const written = (writeFoldSequence(held).steps as { op: unknown }[])[0]!.op;
      expect(JSON.stringify(written)).toBe(JSON.stringify(op));
      expect(readFoldSequence(writeFoldSequence(held))!.document).toEqual(held.document);
    }
  });

  it('writes each last, and only when present: an op on flat paper is written as it always was', () => {
    const keys = (op: Record<string, unknown>) => Object.keys(writeFoldOp(readOne(op).op));
    expect(keys(FLAT)).toEqual(['kind', 'line', 'moving', 'seed', 'landing']);
    expect(keys({ ...RAISE, up: 'front' })).toEqual([
      'kind',
      'line',
      'moving',
      'seed',
      'landing',
      'angle',
      'on',
      'up',
    ]);
    expect(keys(without(PRECREASE, 'on'))).toEqual(['kind', 'line', 'direction', 'moving', 'seed']);
    expect(keys(PINCH)).toEqual(['kind', 'line', 'direction', 'moving', 'seed', 'extent', 'on']);
    expect(keys(without(JUMP, 'up'))).toEqual(['kind', 'cpJson', 'orderJson', 'origin']);
    expect(keys(LINKED_JUMP)).toEqual([
      'kind',
      'cpJson',
      'orderJson',
      'origin',
      'source',
      'turnDeg',
      'up',
    ]);
    expect(keys(LINKED_SPATIAL_JUMP)).toEqual([
      'kind',
      'cpJson',
      'orderJson',
      'origin',
      'source',
      'up',
      'spatial',
    ]);
    // An import that lands flat is written as it always was: an unset `spatial` is none.
    const jump = readOne(without(JUMP, 'up')).op;
    expect(JSON.stringify(writeFoldOp({ ...jump, spatial: undefined } as FoldOp))).toBe(
      JSON.stringify(writeFoldOp(jump))
    );
    // A field a document holds as undefined is none: the same bytes, the same fh1.
    const flat = readOne(FLAT).op;
    const unset = { ...flat, angle: undefined, on: undefined, up: undefined } as FoldOp;
    expect(JSON.stringify(writeFoldOp(unset))).toBe(JSON.stringify(writeFoldOp(flat)));
    expect(foldStepKey(step('a', null, unset))).toBe(foldStepKey(step('a', null, flat)));
  });

  it('reads a precrease’s `on` beside a chosen-layer precrease’s `layers`, each as the build that made it wrote it', () => {
    // A 3D precrease as this branch writes it, and a chosen-layer precrease as flat paper's build writes it.
    const chosen = { ...without(PINCH, 'on'), layers: 'chosen' };
    const keys = (op: Record<string, unknown>) => Object.keys(writeFoldOp(readOne(op).op));
    for (const op of [
      PRECREASE,
      PINCH,
      chosen,
      { ...without(PRECREASE, 'on'), layers: 'chosen' },
    ]) {
      const held = readSteps([node('a', null, op)]);
      expect(isLockedStep(held.document.steps[0]!), JSON.stringify(op)).toBe(false);
      expect(JSON.stringify((writeFoldSequence(held).steps as { op: unknown }[])[0]!.op)).toBe(
        JSON.stringify(op)
      );
    }
    expect(keys(chosen)).toEqual([
      'kind',
      'line',
      'direction',
      'moving',
      'seed',
      'extent',
      'layers',
    ]);
    // Both on one op is read and written back as it came, `layers` last: the
    // engine refuses it on a 3D parent (`placed_parent`), and no tool makes one.
    const both = { ...PINCH, layers: 'chosen' };
    expect(readOne(both).op).toEqual(both);
    expect(keys(both)).toEqual([
      'kind',
      'line',
      'direction',
      'moving',
      'seed',
      'extent',
      'on',
      'layers',
    ]);
  });

  it('locks a step whose field does not read, with its subtree, and writes it back as it came', () => {
    const refold = {
      kind: 'refold',
      crease: [0.5, 0.5],
      direction: 'valley',
      moving: [0.5, 0.75],
      seed: ALL,
    };
    const reverse = { kind: 'inside-reverse', line: LINE, moving: [0.5, 0.75], seed: ALL };
    const tuck = {
      kind: 'tuck',
      line: LINE,
      direction: 'valley',
      moving: [0.5, 0.75],
      seed: ALL,
      target: [0.5, 0.25],
    };
    const malformed = [
      // An angle that is no number of degrees from 0 to 180, or not its one spelling.
      { ...RAISE, angle: '90' },
      { ...RAISE, angle: null },
      { ...RAISE, angle: [90] },
      { ...RAISE, angle: true },
      { ...RAISE, angle: -1 },
      { ...RAISE, angle: -1e-7 },
      { ...RAISE, angle: 180.0000001 },
      { ...RAISE, angle: 270 },
      { ...RAISE, angle: 1 / 3 },
      { ...RAISE, angle: 90.00000001 },
      { ...RAISE, angle: 1e-8 },
      // A reference face that is no sheet point.
      { ...RAISE, on: [0.5] },
      { ...RAISE, on: [0.5, 0.75, 0] },
      { ...RAISE, on: '0.5,0.75' },
      { ...RAISE, on: { x: 0.5, y: 0.75 } },
      { ...RAISE, on: null },
      { ...PRECREASE, on: [0.75] },
      { ...PRECREASE, on: null },
      // An up that is neither side.
      { ...RAISE, up: 'top' },
      { ...RAISE, up: 'Front' },
      { ...RAISE, up: true },
      { ...RAISE, up: null },
      { ...JUMP, up: 'top' },
      { ...JUMP, up: null },
      // An angle or an up read on no face.
      without(RAISE, 'on'),
      { ...FLAT, up: 'front' },
      // A field on an op that does not take it: the rule that makes a build before them lock one.
      { ...PRECREASE, angle: 90 },
      { ...PRECREASE, up: 'front' },
      { ...JUMP, on: [0.5, 0.5] },
      { ...JUMP, angle: 90 },
      // A 3D import says so with `true` alone, and is never turned nor turned over: the Layer order
      // dialog never turns one.
      { ...JUMP, spatial: false },
      { ...JUMP, spatial: 'true' },
      { ...JUMP, spatial: 1 },
      { ...JUMP, spatial: null },
      { ...SPATIAL_JUMP, turnDeg: 90 },
      { ...SPATIAL_JUMP, turnedOver: true },
      { ...RAISE, spatial: true },
      { ...PLEAT, plane: { seen: 'back' } },
      { ...PLEAT, plane: { ...PLANE, on: [0.1] } },
      { ...SQUASH, plane: null },
      { ...SQUASH, plane: { ...PLANE, seen: 'left' } },
      { ...SQUASH, plane: { ...PLANE, depth: 1 } },
      { ...reverse, plane: { ...PLANE, seen: 1 } },
      { kind: 'adjust-order', orderJson: '[]', spatial: true },
      { ...refold, angle: 90 },
      { ...refold, on: [0.5, 0.75] },
      { ...reverse, on: [0.5, 0.75] },
      { ...tuck, angle: 90, on: [0.5, 0.75] },
    ];
    for (const op of malformed) {
      const entry = node('a', null, op);
      const held = readSteps([entry, node('b', 'a', FLAT)]);
      expect(isLockedStep(held.document.steps[0]!), JSON.stringify(op)).toBe(true);
      expect([...lockedIds(foldStepTree(held.document.steps))].sort(), JSON.stringify(op)).toEqual([
        'a',
        'b',
      ]);
      expect((writeFoldSequence(held).steps as unknown[])[0], JSON.stringify(op)).toBe(entry);
    }
  });

  it('keeps an op through a commit only as the file spells it', () => {
    const commit = (op: Record<string, unknown>) =>
      appendFoldStep(sequenceOf([]), { parent: null, op: op as unknown as FoldOp });
    for (const op of [RAISE, PRECREASE, JUMP])
      expect(commit(op), JSON.stringify(op)).not.toBeNull();
    // An angle the tool has not rounded to Edit's unit, or one read on no face, would come back locked.
    const unkept = [
      { ...RAISE, angle: 33.33333333 },
      { ...RAISE, angle: Number.NaN },
      without(RAISE, 'on'),
      { ...RAISE, on: [0.5, Number.NaN] },
    ];
    for (const op of unkept) {
      expect(commit(op), JSON.stringify(op)).toBeNull();
      expect(readBackFoldStep(op as unknown as FoldOp), JSON.stringify(op)).toBeNull();
    }
  });
});

describe('a 3D step in a build from before its fields', () => {
  it('locks a fold with a key newer than the build, and its subtree, and writes both back as they came', () => {
    // A build before these fields knew a valley's keys to be the line's,
    // `moving`, the seed's and `landing` — a precrease's, those and
    // `direction` and `extent`; an import's, none of them `up` — and locked a
    // step with any other: an angled step there is never folded flat. This
    // build applies the same rule to a key newer than it.
    const newer = {
      id: 'a',
      parent: null,
      op: { ...RAISE, bend: 'curved' },
      note: 'Curve the flap.',
    };
    const child = node('b', 'a', FLAT);
    const sibling = node('c', null, FLAT);
    const held = readSteps([newer, child, sibling]);
    expect(held.document.steps.map(isLockedStep)).toEqual([true, false, false]);
    expect(held.document.steps[0]).toMatchObject({ id: 'a', note: 'Curve the flap.' });
    expect([...lockedIds(foldStepTree(held.document.steps))].sort()).toEqual(['a', 'b']);
    const written = writeFoldSequence(held).steps as unknown[];
    expect(written[0]).toBe(newer);
    expect(written).toEqual([newer, child, sibling]);
  });

  it('spells fh1 as a build that locks the step does, so a link to a 3D step holds in either build', () => {
    // A build that locks the step spells it from the raw node, as it came.
    for (const op of [
      RAISE,
      { ...RAISE, kind: 'mountain', angle: 22.5, up: 'front' },
      PRECREASE,
      PINCH,
      JUMP,
      LINKED_JUMP,
      SPATIAL_JUMP,
      LINKED_SPATIAL_JUMP,
      PLEAT,
      SQUASH,
    ]) {
      const raw = node('a', null, op);
      const locked: FoldLockedStep = { id: 'a', parent: null, unknown: raw };
      expect(foldStepKey(locked), JSON.stringify(op)).toBe(foldStepKey(readOne(op)));
    }
    // Each field decides what the step folds: another value is another path.
    const variants = [
      RAISE,
      { ...RAISE, angle: 45 },
      { ...RAISE, on: [0.25, 0.75] },
      { ...RAISE, up: 'front' },
      { ...RAISE, up: 'back' },
      without(RAISE, 'angle'),
      FLAT,
      PRECREASE,
      without(PRECREASE, 'on'),
      JUMP,
      { ...JUMP, up: 'front' },
      without(JUMP, 'up'),
      SPATIAL_JUMP,
      PLEAT,
      without(PLEAT, 'plane'),
      { ...PLEAT, plane: { ...PLANE, seen: 'front' } },
      SQUASH,
      without(SQUASH, 'plane'),
    ];
    const keys = variants.map((op) => foldStepKey(readOne(op)));
    expect(new Set(keys).size).toBe(keys.length);
  });
});
