import { describe, expect, it } from 'vitest';
import type { FoldPlainOp, FoldStep } from '../../document/foldSequenceDocument';
import type { FoldRigidMotion } from '../../engine/foldEngineSpatialWire';
import { applyMat3, rotationAbout, type Vec3 } from './foldPlacedCamera';
import { foldFrameMotionOf, isFrameMotionIdentity, type FoldFrameMotion } from './foldPlacedViews';
import { foldShownFrameMotion, foldShownKey } from './foldShownFrames';

const op: FoldPlainOp = {
  kind: 'valley',
  line: {
    via: 'free',
    through: [
      [0.5, 0],
      [0.5, 1],
    ],
  },
  moving: [0.75, 0.5],
  seed: { scope: 'all' },
  landing: { kind: 'outer' },
};
const REBASE: FoldRigidMotion = (() => {
  const r = rotationAbout([0, 1, 0], -Math.PI / 2);
  return {
    r: [
      [r[0], r[1], r[2]],
      [r[3], r[4], r[5]],
      [r[6], r[7], r[8]],
    ],
    t: [0.5, 0, 0.5],
  };
})();
const apply = (motion: FoldFrameMotion, x: Vec3): Vec3 => {
  const turned = applyMat3(motion.r, x);
  return [turned[0] + motion.t[0], turned[1] + motion.t[1], turned[2] + motion.t[2]];
};

/** s1 raises a half; s2 lays the rest against it, flat and re-based; s3 returns from s2 to s1. */
const steps: FoldStep[] = [
  { id: 's1', parent: null, op: { ...op, angle: 90, on: [0.75, 0.5] } },
  {
    id: 's2',
    parent: 's1',
    op: {
      ...op,
      line: { via: 'crease', at: [0.5, 0.5] },
      angle: 180,
      on: [0.25, 0.5],
      up: 'front',
    },
  },
  {
    id: 's3',
    parent: 's2',
    op: { kind: 'unfold-to', target: 's1', source: { path: 'p', state: 'a', targetState: 'b' } },
  },
];
const rebaseOf = (id: string) => (id === 's2' ? REBASE : null);

describe('foldShownFrameMotion: how the frame moved between two states the pane showed', () => {
  it('composes the steps’ re-bases, a return undoing those between it and its target', () => {
    const x: Vec3 = [0.3, 0.6, 0.1];
    const down = foldShownFrameMotion(
      steps,
      rebaseOf,
      { cursor: 's1', preview: null },
      { cursor: 's2', preview: null }
    );
    // Down the tree from s1 to s2: s2's own re-base, x_s2 = r · x_s1 + t.
    expect(isFrameMotionIdentity(down)).toBe(false);
    const turned = applyMat3(foldFrameMotionOf(REBASE).r, x);
    apply(down, x).forEach((v, i) => expect(v).toBeCloseTo(turned[i]! + REBASE.t[i]!, 12));
    // From the re-based flat step to the return, which lands in s1's frame.
    const back = foldShownFrameMotion(
      steps,
      rebaseOf,
      { cursor: 's2', preview: null },
      { cursor: 's3', preview: null }
    );
    apply(back, apply(down, x)).forEach((v, i) => expect(v).toBeCloseTo(x[i]!, 12));
    expect(
      isFrameMotionIdentity(
        foldShownFrameMotion(
          steps,
          rebaseOf,
          { cursor: 's1', preview: null },
          { cursor: 's3', preview: null }
        )
      )
    ).toBe(true);
  });

  it('counts Unfold to step’s preview as a return folded from the step on screen', () => {
    const preview = { op: steps[2]!.op, rebase: null };
    const x: Vec3 = [0.9, 0.2, 0];
    const down = foldShownFrameMotion(
      steps,
      rebaseOf,
      { cursor: 's1', preview: null },
      { cursor: 's2', preview: null }
    );
    const toPreview = foldShownFrameMotion(
      steps,
      rebaseOf,
      { cursor: 's2', preview: null },
      { cursor: 's2', preview }
    );
    apply(toPreview, apply(down, x)).forEach((v, i) => expect(v).toBeCloseTo(x[i]!, 12));
    expect(foldShownKey({ cursor: 's2', preview })).not.toBe(
      foldShownKey({ cursor: 's2', preview: null })
    );
  });

  it('is the identity where no re-base lies between, or the steps are unknown', () => {
    expect(
      isFrameMotionIdentity(
        foldShownFrameMotion(
          steps,
          rebaseOf,
          { cursor: null, preview: null },
          { cursor: 's1', preview: null }
        )
      )
    ).toBe(true);
    expect(
      isFrameMotionIdentity(
        foldShownFrameMotion(
          [],
          rebaseOf,
          { cursor: 'x', preview: null },
          { cursor: 'y', preview: null }
        )
      )
    ).toBe(true);
  });
});
