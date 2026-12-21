import { describe, expect, it } from 'vitest';
import { mmToCssPx } from '../../lib/paper/paperSvg';
import type { DrawnArrowhead } from './annotationHit';
import { clearOfHeads, RUN_ON_HEAD_ROOM_MM, RUN_ON_PASSES_HEAD_MM } from './runOnHeads';

const px = mmToCssPx;

/** A head 2 mm square, its near side `gap` mm ahead of the origin along +x, centred on the x axis. */
const headAhead = (gap: number): DrawnArrowhead => [
  [px(gap), px(-1)],
  [px(gap + 2), px(-1)],
  [px(gap + 2), px(1)],
  [px(gap), px(1)],
];

describe('how far a run-on keeps clear of the arrowheads a drawing draws', () => {
  it(`stops ${RUN_ON_HEAD_ROOM_MM} mm short of a head in its way, read every tenth of a mm`, () => {
    const reached = clearOfHeads([0, 0], [1, 0], px(10), [headAhead(4)]);
    expect(reached).toBeLessThanOrEqual(px(4 - RUN_ON_HEAD_ROOM_MM));
    expect(reached).toBeGreaterThan(px(4 - RUN_ON_HEAD_ROOM_MM - 0.1));
  });

  it('runs all the way where no head is near, and nowhere with nothing to run', () => {
    expect(clearOfHeads([0, 0], [1, 0], px(2), [headAhead(4)])).toBe(px(2));
    expect(clearOfHeads([0, 0], [-1, 0], px(10), [headAhead(4)])).toBe(px(10));
    expect(clearOfHeads([0, 0], [1, 0], 0, [headAhead(4)])).toBe(0);
  });

  it('leads away from a head its end lies nearer than that already, never toward it', () => {
    // The end half a mm from the head: a line that passes close by its own arrow's head.
    expect(clearOfHeads([0, 0], [-1, 0], px(10), [headAhead(0.5)])).toBe(px(10));
    expect(clearOfHeads([0, 0], [1, 0], px(10), [headAhead(0.5)])).toBe(0);
  });

  it('runs nowhere from an end that lies in a head', () => {
    expect(clearOfHeads([px(1), 0], [1, 0], px(10), [headAhead(0)])).toBe(0);
    expect(clearOfHeads([px(1), 0], [-1, 0], px(10), [headAhead(0)])).toBe(0);
  });

  it(`passes a head beside its way no nearer than ${RUN_ON_PASSES_HEAD_MM} mm, as one no rule moves (rule 2)`, () => {
    // A head 2 mm square, 4 mm ahead, its near side `off` mm beside the way.
    const beside = (off: number): DrawnArrowhead => [
      [px(4), px(off)],
      [px(6), px(off)],
      [px(6), px(off + 2)],
      [px(4), px(off + 2)],
    ];
    expect(clearOfHeads([0, 0], [1, 0], px(10), [beside(RUN_ON_PASSES_HEAD_MM)])).toBe(px(10));
    // Nearer, it is in the way: the run keeps its room from it.
    const off = RUN_ON_PASSES_HEAD_MM - 0.1;
    const reached = clearOfHeads([0, 0], [1, 0], px(10), [beside(off)]);
    const stop = 4 - Math.sqrt(RUN_ON_HEAD_ROOM_MM ** 2 - off ** 2);
    expect(reached).toBeLessThanOrEqual(px(stop));
    expect(reached).toBeGreaterThan(px(stop - 0.1));
  });
});
