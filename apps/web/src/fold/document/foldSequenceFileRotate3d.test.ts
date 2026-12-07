import { describe, expect, it } from 'vitest';
import { foldStepKey } from './foldDigest';
import {
  isFoldTurn3dAngle,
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
import { sequenceOf } from './foldSequence.fixtures';
import { foldStepTree, lockedIds } from './foldStepTree';

/**
 * A 3D turn as the file reads and writes it
 * (`implementation-plans/fold-3d-hold-still.md`, section 4): a `rotate-3d`
 * step and its three angles, each more than −180 and at most 180, kept to a
 * millionth of a degree, so a turn has one spelling. It is written in one key
 * order and read back byte for byte; an angle that does not read, or a key
 * this build does not know, locks the step and its subtree, written back as
 * it came. A build from before the kind locks it the same way and spells its
 * fh1 from the raw node, which is the fh1 this build spells. No version
 * moves: the sequence's `formatVersion` stays 2.
 */

/** A turn as this build writes it: front/back, then left/right, then spin. */
const TURN = { kind: 'rotate-3d', turn: { frontBack: 20, leftRight: -35.5, spin: 180 } };

/** A fold on flat paper, as every build writes it. */
const FLAT = {
  kind: 'valley',
  line: {
    via: 'free',
    through: [
      [0, 0.5],
      [1, 0.5],
    ],
  },
  moving: [0.5, 0.75],
  seed: { scope: 'all' },
  landing: { kind: 'outer' },
};

/** A `rotate-3d` op by these angles, as they are spelled. */
function turnBy(turn: unknown): Record<string, unknown> {
  return { kind: 'rotate-3d', turn };
}

const node = (id: string, parent: string | null, op: unknown) => ({ id, parent, op });

/** A sequence of these raw nodes, read as a project file's: never copied, so a locked one is written back as the same value. */
function readSteps(steps: Record<string, unknown>[]): HeldFoldSequence {
  const held = readFoldSequence({ formatVersion: 2, id: 'fold-a', title: '', steps });
  if (!held) throw new Error('expected a sequence');
  return held;
}

/** The step a lone raw op reads as; it must read. */
function readOne(op: Record<string, unknown>): FoldStep {
  const read = readSteps([node('a', null, op)]).document.steps[0];
  if (!read || isLockedStep(read)) throw new Error(`${JSON.stringify(op)} does not read`);
  return read;
}

describe('a 3D turn in the file', () => {
  it('reads a turn and writes it back byte for byte, its angles in one order', () => {
    const turns = [
      TURN,
      turnBy({ frontBack: 180, leftRight: 180, spin: 180 }),
      turnBy({ frontBack: -179.999999, leftRight: 0.000001, spin: 33.333333 }),
      turnBy({ frontBack: 0, leftRight: 90, spin: -90 }),
    ];
    for (const op of turns) {
      const held = readSteps([node('a', null, op)]);
      const read = held.document.steps[0]!;
      expect(isLockedStep(read), JSON.stringify(op)).toBe(false);
      expect((read as FoldStep).op, JSON.stringify(op)).toEqual(op);
      const written = (writeFoldSequence(held).steps as { op: unknown }[])[0]!.op;
      expect(JSON.stringify(written)).toBe(JSON.stringify(op));
      expect(readFoldSequence(writeFoldSequence(held))!.document).toEqual(held.document);
    }
    // A turn spelled in another key order reads as the same turn, and is written in this build's order.
    const shuffled = turnBy({ spin: 180, frontBack: 20, leftRight: -35.5 });
    expect(JSON.stringify(writeFoldOp(readOne(shuffled).op))).toBe(JSON.stringify(TURN));
    expect(Object.keys(writeFoldOp(readOne(TURN).op))).toEqual(['kind', 'turn']);
  });

  it('locks a turn that does not read, with its subtree, and writes it back as it came', () => {
    const angles = [
      // Out of range: a half turn is 180, never −180.
      -180,
      180.000001,
      270,
      -360,
      // Finer than a millionth of a degree: a newer build's.
      1e-7,
      -1e-7,
      33.3333333,
      // No number of degrees.
      Number.NaN,
      Number.POSITIVE_INFINITY,
      '30',
      null,
      true,
      [30],
    ];
    const malformed: unknown[] = [];
    for (const angle of angles) {
      malformed.push(
        turnBy({ ...TURN.turn, frontBack: angle }),
        turnBy({ ...TURN.turn, leftRight: angle }),
        turnBy({ ...TURN.turn, spin: angle })
      );
    }
    malformed.push(
      // An angle missing, or a key this build does not know: a newer build's turn.
      turnBy({ frontBack: 20, leftRight: -35.5 }),
      turnBy({ leftRight: -35.5, spin: 180 }),
      turnBy({ ...TURN.turn, roll: 0 }),
      // No turn at all.
      turnBy(null),
      turnBy([20, -35.5, 180]),
      turnBy('20,-35.5,180'),
      { kind: 'rotate-3d' },
      // A key the op does not take.
      { ...TURN, axis: 'vertical' },
      { ...TURN, rotate: { amount: 'quarter', direction: 'cw' } }
    );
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

  it('keeps a turn through a commit only as the file spells it', () => {
    const commit = (op: Record<string, unknown>) =>
      appendFoldStep(sequenceOf([]), { parent: null, op: op as unknown as FoldOp });
    expect(commit(TURN)?.document.steps.at(-1)).toMatchObject({ parent: null, op: TURN });
    const unkept = [
      turnBy({ ...TURN.turn, spin: -180 }),
      turnBy({ ...TURN.turn, frontBack: 180.5 }),
      turnBy({ ...TURN.turn, leftRight: 1e-7 }),
      turnBy({ ...TURN.turn, spin: Number.NaN }),
    ];
    for (const op of unkept) {
      expect(commit(op), JSON.stringify(op)).toBeNull();
      expect(readBackFoldStep(op as unknown as FoldOp), JSON.stringify(op)).toBeNull();
    }
  });

  it('names an angle a file keeps: finite, more than −180, at most 180, to a millionth', () => {
    for (const angle of [0, 180, -179.999999, 0.000001, 90, -33.5])
      expect(isFoldTurn3dAngle(angle), String(angle)).toBe(true);
    for (const angle of [
      -180,
      180.000001,
      1e-7,
      Number.NaN,
      Number.NEGATIVE_INFINITY,
      '0',
      null,
      undefined,
    ]) {
      expect(isFoldTurn3dAngle(angle), String(angle)).toBe(false);
    }
  });
});

describe('a 3D turn in a build from before it', () => {
  it('spells fh1 as a build that locks the step does, so a link to a turned step holds in either build', () => {
    // A build that does not know the kind locks the step and spells it from the raw node, as it came.
    for (const op of [
      TURN,
      turnBy({ frontBack: -179.999999, leftRight: 0.000001, spin: 33.333333 }),
    ]) {
      const raw = node('a', null, op);
      const locked: FoldLockedStep = { id: 'a', parent: null, unknown: raw };
      expect(foldStepKey(locked), JSON.stringify(op)).toBe(foldStepKey(readOne(op)));
    }
    // Each angle decides what the step shows: another value is another path.
    const variants = [
      TURN,
      turnBy({ ...TURN.turn, frontBack: 21 }),
      turnBy({ ...TURN.turn, leftRight: 35.5 }),
      turnBy({ ...TURN.turn, spin: 179.999999 }),
      turnBy({ frontBack: 180, leftRight: -35.5, spin: 20 }),
    ];
    const keys = variants.map((op) => foldStepKey(readOne(op)));
    expect(new Set(keys).size).toBe(keys.length);
  });
});
