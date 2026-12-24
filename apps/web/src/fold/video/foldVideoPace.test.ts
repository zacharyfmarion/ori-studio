import { describe, expect, it } from 'vitest';
import { precreaseAt, valleyAt } from '../document/foldSequence.fixtures';
import type { FoldOp, FoldRepeatOp } from '../document/foldSequenceDocument';
import { foldVideoPace } from './foldVideoPace';
import { FOLD_VIDEO_BETWEEN_MS } from './foldVideoPlan';

const pinch: FoldOp = {
  ...precreaseAt(0.5),
  extent: { kind: 'pinch', at: { kind: 'point', at: [0.5, 0.5] }, length: 1 / 16 },
};
const segment: FoldOp = {
  ...precreaseAt(0.5),
  extent: {
    kind: 'segment',
    from: { kind: 'point', at: [0, 0.5] },
    to: { kind: 'point', at: [0.5, 0.5] },
  },
};
const pleat: FoldOp = {
  kind: 'pleat',
  line: valleyAt(0.6).line,
  second: valleyAt(0.7).line,
  seed: { scope: 'all' },
};
const reverse: FoldOp = {
  kind: 'inside-reverse',
  line: valleyAt(0.5).line,
  seed: { scope: 'all' },
};

function repeatOf(...ops: FoldOp[]): FoldRepeatOp {
  return {
    kind: 'repeat',
    source: { first: 'a', last: 'b', revision: 'r' },
    parentState: 's',
    axis: { n: [1, 0], d: 0.5 },
    steps: ops.map((op, k) => ({ op, expect: 'e', sourceStep: `s${k}` })),
  };
}

const played = (lengths: readonly number[]) =>
  lengths.reduce((sum, length) => sum + length, 0) + FOLD_VIDEO_BETWEEN_MS * (lengths.length - 1);

describe('foldVideoPace', () => {
  it('plays a fold once, and a fold and unfold there and back', () => {
    expect(foldVideoPace(valleyAt(0.5))).toHaveLength(1);
    expect(foldVideoPace(precreaseAt(0.5))).toHaveLength(2);
  });

  it('plays a pleat as the one fold it moves as', () => {
    expect(foldVideoPace(pleat)).toHaveLength(1);
  });

  it('plays a crease along part of a line once and briefly: it lands marks, and no paper goes over', () => {
    for (const partial of [pinch, segment]) {
      const lengths = foldVideoPace(partial);
      expect(lengths).toHaveLength(1);
      expect(lengths[0]).toBeLessThan(foldVideoPace(valleyAt(0.5))[0]!);
    }
  });

  it('gives a reverse fold longer than a plain one', () => {
    expect(foldVideoPace(reverse)[0]).toBeGreaterThan(foldVideoPace(valleyAt(0.5))[0]!);
  });

  it('plays each fold of a short Repeat at its own length', () => {
    expect(foldVideoPace(repeatOf(valleyAt(0.5), precreaseAt(0.4)))).toEqual([
      ...foldVideoPace(valleyAt(0.5)),
      ...foldVideoPace(precreaseAt(0.4)),
    ]);
  });

  it('plays the folds of a Repeat inside a Repeat in their place', () => {
    expect(foldVideoPace(repeatOf(pinch, repeatOf(valleyAt(0.5), pinch), valleyAt(0.4)))).toEqual([
      ...foldVideoPace(pinch),
      ...foldVideoPace(valleyAt(0.5)),
      ...foldVideoPace(pinch),
      ...foldVideoPace(valleyAt(0.4)),
    ]);
  });

  it('quickens the folds of a long Repeat alike, to play within four seconds', () => {
    const nested = repeatOf(reverse, repeatOf(reverse, precreaseAt(0.5)), valleyAt(0.5));
    const lengths = foldVideoPace(nested);
    const own = [reverse, reverse, precreaseAt(0.5), valleyAt(0.5)].flatMap(foldVideoPace);
    expect(lengths).toHaveLength(own.length);
    expect(played(lengths)).toBeCloseTo(4000, 6);
    lengths.forEach((length, k) => expect(length / own[k]!).toBeCloseTo(lengths[0]! / own[0]!, 12));
  });

  it('still shows every fold of a very long Repeat', () => {
    const lengths = foldVideoPace(repeatOf(...Array.from({ length: 60 }, () => valleyAt(0.5))));
    expect(lengths).toHaveLength(60);
    // Four pictures of the file at the normal speed.
    expect(Math.min(...lengths)).toBeGreaterThan((4 * 1000) / 30);
  });
});
