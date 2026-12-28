import { describe, expect, it } from 'vitest';
import { ANNOTATION_INK_MM } from '../../diagram/annotate/canvasInk';
import {
  EDGE_HOOK_REACH_MM,
  edgeHookCubic,
  HOOK_INK_MM,
  HOOK_PAST_THE_PAPER_MM,
  hookCubic,
  hookSideOf,
  standingHookEnds,
  tipLoopCubic,
  unfoldLoopCubic,
  unfoldReturnCubic,
  valleyHookCubic,
  type HookCubic,
} from './hookedArrowGeometry';
import type { SvgPoint } from './stepDiagramGeometry';

/** Drawing units in a millimetre: one ink of 1 unit, so a mm is 1 / HOOK_INK_MM units. */
const INK = 1;
const MM = INK / HOOK_INK_MM;

function pointOn([a, b, c, d]: HookCubic, t: number): SvgPoint {
  const s = 1 - t;
  return {
    x: s ** 3 * a.x + 3 * s * s * t * b.x + 3 * s * t * t * c.x + t ** 3 * d.x,
    y: s ** 3 * a.y + 3 * s * s * t * b.y + 3 * s * t * t * c.y + t ** 3 * d.y,
  };
}

function sampled(cubics: readonly HookCubic[], per = 2000): SvgPoint[] {
  return cubics.flatMap((cubic) =>
    Array.from({ length: per + 1 }, (_, k) => pointOn(cubic, k / per))
  );
}

/** The far turn of a U whose chord is level: its point farthest from it. */
const farTurn = (hook: HookCubic) =>
  sampled([hook]).reduce((far, at) =>
    Math.abs(at.y - hook[0].y) > Math.abs(far.y - hook[0].y) ? at : far
  );

/** A hook along +x from the origin, `lengthMm` long; the page's y is down, so its left is −y. */
function valleyAlongX(lengthMm: number, side: 1 | -1) {
  const cubic = valleyHookCubic({ x: 0, y: 0 }, { x: lengthMm * MM, y: 0 }, side, INK);
  if (!cubic) throw new Error('no hook');
  return cubic;
}

describe('valleyHookCubic', () => {
  it('reads millimetres in the ink a mark prints in', () => {
    expect(HOOK_INK_MM).toBeCloseTo(ANNOTATION_INK_MM, 12);
  });

  it.each([
    // length, reach behind the tail, crosses back beside it, highest point, all mm
    [6, 0.99, 1.93, 1.99],
    [10, 1.1, 2.44, 2.74],
    [15, 1.29, 3.01, 3.69],
    [20, 1.48, 3.56, 4.64],
    [30, 1.9, 4.65, 6.53],
    [40, 2.33, 5.74, 8.42],
  ])(
    'a %i mm hook loops %f mm behind its tail, crosses back %f mm beside it and rises %f mm',
    (length, behind, beside, highest) => {
      // Looping to the left of travel along +x is toward −y on the page.
      const points = sampled([valleyAlongX(length, 1)]).map(({ x, y }) => ({
        along: x / MM,
        out: -y / MM,
      }));
      expect(-Math.min(...points.map((p) => p.along))).toBeCloseTo(behind, 1);
      expect(Math.max(...points.map((p) => p.out))).toBeCloseTo(highest, 1);
      const crossing = points.findIndex(
        (p, k) => k > 0 && points[k - 1]!.along < 0 && p.along >= 0 && p.out > 0
      );
      expect(points[crossing]!.out).toBeCloseTo(beside, 1);
    }
  );

  it('starts on the tail, ends on the tip, and loops to the side it is given', () => {
    const left = valleyAlongX(20, 1);
    const right = valleyAlongX(20, -1);
    expect(left[0]).toEqual({ x: 0, y: 0 });
    expect(left[3]).toEqual({ x: 20 * MM, y: 0 });
    // The other side is the same hook mirrored across the chord.
    for (const [index, point] of left.entries()) {
      expect(right[index]!.x).toBeCloseTo(point.x, 12);
      expect(right[index]!.y).toBeCloseTo(-point.y, 12);
    }
  });

  it('keeps its loop in print millimetres at any drawing scale', () => {
    const small = valleyHookCubic({ x: 0, y: 0 }, { x: 20 * MM, y: 0 }, 1, INK)!;
    const large = valleyHookCubic({ x: 0, y: 0 }, { x: 40 * MM, y: 0 }, 1, 2 * INK)!;
    // Twice the ink per unit is the same 20 mm arrow drawn twice as large.
    for (const [index, point] of small.entries()) {
      expect(large[index]!.x).toBeCloseTo(2 * point.x, 9);
      expect(large[index]!.y).toBeCloseTo(2 * point.y, 9);
    }
  });

  it('turns with the arrow', () => {
    const along = valleyHookCubic({ x: 0, y: 0 }, { x: 0, y: 20 * MM }, -1, INK)!;
    const reference = valleyAlongX(20, -1);
    // A quarter turn clockwise on the page (y down): (x, y) → (−y, x).
    for (const [index, point] of reference.entries()) {
      expect(along[index]!.x).toBeCloseTo(-point.y, 9);
      expect(along[index]!.y).toBeCloseTo(point.x, 9);
    }
  });

  it('is none when its ends meet or the ink is no size', () => {
    expect(valleyHookCubic({ x: 1, y: 1 }, { x: 1, y: 1 }, 1, INK)).toBeNull();
    expect(valleyHookCubic({ x: 0, y: 0 }, { x: 1, y: 0 }, 1, 0)).toBeNull();
  });
});

/** A point in a hook's frame, mm: along the arrow from its tail, and out to the side it loops to. */
interface FramePoint {
  along: number;
  out: number;
}

/** A point of a hook along +x from the origin in its frame, looping to its left (−y on the page). */
function frameOf({ x, y }: SvgPoint): FramePoint {
  return { along: x / MM, out: -y / MM };
}

/** A loop's points in its frame ({@link frameOf}). */
function inFrame(cubics: readonly HookCubic[]): FramePoint[] {
  return sampled(cubics).map(frameOf);
}

/** Whether two segments in a hook's frame cross, each strictly between its ends. */
function segmentsCross(a: FramePoint, b: FramePoint, c: FramePoint, d: FramePoint): boolean {
  const turn = (p: FramePoint, q: FramePoint, r: FramePoint) =>
    (q.along - p.along) * (r.out - p.out) - (q.out - p.out) * (r.along - p.along);
  return turn(a, b, c) * turn(a, b, d) < 0 && turn(c, d, a) * turn(c, d, b) < 0;
}

/** How far a loop reaches behind its tail, how far beside the tail it crosses back, and how far out it rises, mm. */
function loopMeasures(cubic: HookCubic) {
  const points = inFrame([cubic]);
  const crossing = points.findIndex(
    (p, k) => k > 0 && points[k - 1]!.along < 0 && p.along >= 0 && p.out > 0
  );
  return {
    behind: -Math.min(...points.map((p) => p.along)),
    beside: points[crossing]!.out,
    highest: Math.max(...points.map((p) => p.out)),
  };
}

describe('unfoldLoopCubic', () => {
  const loop = (lengthMm: number, side: 1 | -1 = 1, ink = INK) => {
    const cubic = unfoldLoopCubic({ x: 0, y: 0 }, { x: lengthMm * MM, y: 0 }, side, ink);
    if (!cubic) throw new Error('no loop');
    return cubic;
  };

  it.each([
    // length, reach behind the tail, crosses back beside it, highest point, all mm
    [6, 0.65, 1.56, 1.65],
    [10, 0.79, 1.82, 2.15],
    [15, 1.0, 2.14, 2.79],
    [20, 1.23, 2.48, 3.42],
    [30, 1.7, 3.18, 4.69],
    // Past 30 mm it keeps a 30 mm arrow's handles: it rises no farther out, its loop a little tighter.
    [40, 1.59, 2.75, 4.69],
    [50, 1.5, 2.42, 4.69],
  ])(
    'a %i mm fold-and-unfold arrow loops %f mm behind its tail, crosses back %f mm beside it and rises %f mm',
    (length, behind, beside, highest) => {
      const measures = loopMeasures(loop(length));
      expect(measures.behind).toBeCloseTo(behind, 1);
      expect(measures.beside).toBeCloseTo(beside, 1);
      expect(measures.highest).toBeCloseTo(highest, 1);
    }
  );

  it('is narrower and bows less than a valley fold’s hook of the same length', () => {
    for (const length of [6, 12, 18, 25, 40]) {
      const unfold = loopMeasures(loop(length));
      const valley = loopMeasures(valleyAlongX(length, 1));
      expect(unfold.beside).toBeLessThan(valley.beside);
      expect(unfold.behind).toBeLessThan(valley.behind);
      expect(unfold.highest).toBeLessThan(valley.highest);
    }
  });

  it('starts on the tail, ends on the tip, mirrors on the other side, and keeps its size in print millimetres', () => {
    const left = loop(20);
    expect(left[0]).toEqual({ x: 0, y: 0 });
    expect(left[3]).toEqual({ x: 20 * MM, y: 0 });
    const right = loop(20, -1);
    // Twice the ink per unit, twice as many units long: the same 20 mm arrow drawn twice as large.
    const large = loop(40, 1, 2 * INK);
    for (const [index, point] of left.entries()) {
      expect(right[index]!.x).toBeCloseTo(point.x, 12);
      expect(right[index]!.y).toBeCloseTo(-point.y, 12);
      expect(large[index]!.x).toBeCloseTo(2 * point.x, 9);
      expect(large[index]!.y).toBeCloseTo(2 * point.y, 9);
    }
  });

  it('is what an unfold look draws, and none when its ends meet', () => {
    const from = { x: 0, y: 0 };
    const to = { x: 20 * MM, y: 0 };
    expect(hookCubic(from, to, 1, 'unfold', INK)).toEqual(unfoldLoopCubic(from, to, 1, INK));
    expect(unfoldLoopCubic({ x: 1, y: 1 }, { x: 1, y: 1 }, 1, INK)).toBeNull();
  });
});

describe('unfoldReturnCubic', () => {
  const along = (lengthMm: number, side: 1 | -1 = 1, ink = INK, tight = false) => {
    const from = { x: 0, y: 0 };
    const to = { x: lengthMm * MM, y: 0 };
    const back = unfoldReturnCubic(from, to, side, ink, tight);
    const out = unfoldLoopCubic(from, to, side, ink);
    if (!back || !out) throw new Error('no arrow');
    return { back, out };
  };

  /** How far out from its chord a return bows at most, as a share of it. */
  const bowOf = (back: HookCubic) => {
    const points = inFrame([back]);
    const [turn, end] = [frameOf(back[0]), frameOf(back[3])];
    const span = Math.hypot(end.along - turn.along, end.out - turn.out);
    const away = { along: (end.out - turn.out) / span, out: -(end.along - turn.along) / span };
    return (
      Math.max(
        ...points.map((p) => (p.along - turn.along) * away.along + (p.out - turn.out) * away.out)
      ) / span
    );
  };

  it('drawn beside its loop, bows 0.073 of its chord to the same head', () => {
    for (const length of [13, 30, 50]) {
      const [usual, tight] = [along(length).back, along(length, 1, INK, true).back];
      expect(tight[0]).toEqual(usual[0]);
      expect(tight[3]).toEqual(usual[3]);
      expect(bowOf(tight)).toBeCloseTo(0.073, 3);
      expect(bowOf(usual)).toBeCloseTo(0.11, 3);
    }
  });

  it('runs from the turn to its head’s tip 5.6 mm out beside the tail and 1.8 mm back past it', () => {
    for (const length of [13, 18, 30, 50]) {
      const { back } = along(length);
      expect(back[0]).toEqual({ x: length * MM, y: 0 });
      const end = frameOf(back[3]);
      expect(end.out).toBeCloseTo(5.6, 9);
      expect(end.along).toBeCloseTo(-1.8, 9);
    }
  });

  it('ends nearer on an arrow shorter than 13 mm, in proportion to its length', () => {
    const end = frameOf(along(6.5).back[3]);
    expect(end.out).toBeCloseTo(2.8, 9);
    expect(end.along).toBeCloseTo(-0.9, 9);
  });

  it('bows out away from the arrow 0.11 of its chord, never back round past its head, nor over the loop', () => {
    for (const length of [6, 13, 18, 30, 50]) {
      const { back, out } = along(length);
      const points = inFrame([back]);
      const [turn, end] = [frameOf(back[0]), frameOf(back[3])];
      const span = Math.hypot(end.along - turn.along, end.out - turn.out);
      // Square to its chord, out away from the arrow: toward the loop's side and on along the arrow.
      const away = { along: (end.out - turn.out) / span, out: -(end.along - turn.along) / span };
      const bows = points.map(
        (p) => (p.along - turn.along) * away.along + (p.out - turn.out) * away.out
      );
      expect(Math.max(...bows) / span).toBeCloseTo(0.11, 3);
      expect(Math.min(...points.map((p) => p.along))).toBeGreaterThanOrEqual(end.along - 1e-9);
      // On the loop's side all the way, and never across the loop: they meet only at the turn.
      for (const p of points.slice(1)) expect(p.out).toBeGreaterThan(0);
      const [returning, looping] = [points, inFrame([out])].map((run) =>
        run.filter((_, k) => k % 20 === 0)
      );
      for (const [i, p] of returning.slice(2).entries())
        for (const [j, q] of looping.slice(1, -1).entries())
          expect(segmentsCross(returning[i + 1]!, p, looping[j]!, q)).toBe(false);
    }
  });

  it('mirrors on the other side and keeps its size in print millimetres', () => {
    const { back: left } = along(20);
    const { back: right } = along(20, -1);
    const { back: large } = along(40, 1, 2 * INK);
    for (const [index, point] of left.entries()) {
      expect(right[index]!.x).toBeCloseTo(point.x, 12);
      expect(right[index]!.y).toBeCloseTo(-point.y, 12);
      expect(large[index]!.x).toBeCloseTo(2 * point.x, 9);
      expect(large[index]!.y).toBeCloseTo(2 * point.y, 9);
    }
    expect(unfoldReturnCubic({ x: 1, y: 1 }, { x: 1, y: 1 }, 1, INK)).toBeNull();
  });
});

describe('edgeHookCubic', () => {
  const hook = (widthMm: number, side: 1 | -1) => {
    const cubic = edgeHookCubic({ x: 0, y: 0 }, { x: widthMm * MM, y: 0 }, side, INK);
    if (!cubic) throw new Error('no hook');
    return cubic;
  };

  it.each([
    // width, back past its tail, out past its tip, all mm
    [0.75, 0.711, 0.156],
    [2, 0.613, 0.147],
    [4, 0.529, 0.146],
    [7.35, 0.467, 0.155],
    [20, 0.443, 0.218],
  ])(
    'a %f mm wide U runs from its tail out to its reach and back to its tip, bowing %f mm back past the tail and %f mm out past the tip',
    (width, back, past) => {
      const cubic = hook(width, 1);
      expect(cubic[0]).toEqual({ x: 0, y: 0 });
      expect(cubic[3]).toEqual({ x: width * MM, y: 0 });
      // Out to the left of travel along +x: −y on the page. Its far turn is there, over the middle of its chord.
      const top = farTurn(cubic);
      expect(-top.y / MM).toBeCloseTo(EDGE_HOOK_REACH_MM, 5);
      expect(Math.abs(top.x / MM - width / 2)).toBeLessThan(0.1);
      const points = sampled([cubic]).map(({ x, y }) => ({ along: x / MM, out: -y / MM }));
      expect(-Math.min(...points.map((p) => p.along))).toBeCloseTo(back, 3);
      expect(Math.max(...points.map((p) => p.along)) - width).toBeCloseTo(past, 3);
      // Never back across the chord: the whole hook is on its side of the line between its ends.
      expect(Math.min(...points.map((p) => p.out))).toBeGreaterThanOrEqual(-1e-9);
    }
  );

  it('comes down onto its tip from its side, so the head points back into the paper', () => {
    const [, , handle, tip] = hook(4, 1);
    // From its last handle to the tip: toward +y (back across from the side it reached out to).
    expect(tip.y - handle.y).toBeGreaterThan(0);
    expect(Math.abs(tip.x - handle.x)).toBeLessThan(Math.abs(tip.y - handle.y));
  });

  it.each([2.8, 4, 5.8])(
    'brings a %f mm wide U in to its tip nearly square to its chord, as its head points',
    (width) => {
      const cubic = hook(width, 1);
      const tip = cubic[3];
      // A head lies along about the last 2.35 mm of its line. Turned 2° more, one that stops just off the paper goes
      // under it, and a fold line beside one stops at it.
      const notch = sampled([cubic])
        .filter((p) => Math.hypot(p.x - tip.x, p.y - tip.y) >= 2.35 * MM)
        .at(-1)!;
      const turned = (Math.atan2(notch.x - tip.x, tip.y - notch.y) * 180) / Math.PI;
      expect(Math.abs(turned - 3.5)).toBeLessThan(0.5);
    }
  );

  it('mirrors across the chord on the other side', () => {
    const left = hook(4, 1);
    const right = hook(4, -1);
    left.forEach((point, k) => {
      expect(right[k]!.x).toBeCloseTo(point.x, 12);
      expect(right[k]!.y).toBeCloseTo(-point.y, 12);
    });
  });

  it('is none when its ends meet', () => {
    expect(edgeHookCubic({ x: 1, y: 1 }, { x: 1, y: 1 }, 1, INK)).toBeNull();
  });
});

describe('standingHookEnds', () => {
  // A right-angled tip at the origin, the walk out to it up the page, its edges running down from it at 45°.
  const tip: SvgPoint = { x: 0, y: 0 };
  const stand = { at: tip, deepestInk: 3 * INK };
  const inset = 0.7 * Math.SQRT2;
  /** A U's ends `depthMm` under the tip: its tail on the left edge, its tip 0.7 mm inside the right one. */
  const under = (depthMm: number, mm = MM) => ({
    from: { x: -depthMm * mm, y: depthMm * mm },
    to: { x: (depthMm - inset) * mm, y: depthMm * mm },
  });
  // Where the arch rises above the tip as far as the ends lie apart: reach − d = 2d − inset.
  const printDepth = (EDGE_HOOK_REACH_MM + inset) / 3;
  const expectAt = (
    ends: { from: SvgPoint; to: SvgPoint },
    want: { from: SvgPoint; to: SvgPoint }
  ) => {
    for (const end of ['from', 'to'] as const) {
      expect(ends[end].x).toBeCloseTo(want[end].x, 12);
      expect(ends[end].y).toBeCloseTo(want[end].y, 12);
    }
  };

  it('leaves ends laid at their print depth where they are, at the ink they were laid at', () => {
    const { from, to } = under(printDepth);
    expectAt(standingHookEnds(from, to, 1, stand, INK), { from, to });
  });

  it('slides them out from the tip on a smaller print, so the U is drawn there at its print size', () => {
    const { from, to } = under(printDepth);
    // A picture printed at half its size: twice as many of its units to an ink and to a millimetre.
    const ends = standingHookEnds(from, to, 1, stand, 2 * INK);
    expectAt(ends, under(printDepth, 2 * MM));
    // Its arch rises above the tip as far as its ends lie apart, in print millimetres.
    const rise = -farTurn(edgeHookCubic(ends.from, ends.to, 1, 2 * INK)!).y / (2 * MM);
    expect(rise).toBeCloseTo((ends.to.x - ends.from.x) / (2 * MM), 5);
    expect(rise).toBeCloseTo(4.57, 2);
    // Its ends written twice as far from the tip are drawn where they were laid: the depth is the U's own.
    const twice = (point: SvgPoint) => ({ x: 2 * point.x, y: 2 * point.y });
    expectAt(standingHookEnds(twice(from), twice(to), 1, stand, INK), { from, to });
  });

  it('stands no deeper than keeps its far turn 3 mm past the tip, nor than at the smallest print', () => {
    // A tip 45° wide: the arch as high as the ends are apart would stand it about 4.44 mm deep, past its reach
    // less 3 mm.
    const half = Math.tan(Math.PI / 8);
    const set = 0.7 / Math.cos(Math.PI / 8);
    const sharp = (depthMm: number, mm = MM) => ({
      from: { x: -depthMm * half * mm, y: depthMm * mm },
      to: { x: (depthMm * half - set) * mm, y: depthMm * mm },
    });
    const deepest = EDGE_HOOK_REACH_MM - HOOK_PAST_THE_PAPER_MM;
    const { from: tail, to: head } = sharp(deepest);
    expectAt(standingHookEnds(tail, head, 1, stand, INK), sharp(deepest));
    const ends = standingHookEnds(tail, head, 1, stand, 2 * INK);
    expectAt(ends, sharp(deepest, 2 * MM));
    const top = farTurn(edgeHookCubic(ends.from, ends.to, 1, 2 * INK)!);
    expect(-top.y / (2 * MM)).toBeCloseTo(HOOK_PAST_THE_PAPER_MM, 5);
    // Printed at a fifth of its size, its ends slide out only as far as at a third: the stand's deepest ink.
    const { from, to } = under(printDepth);
    expectAt(standingHookEnds(from, to, 1, stand, 5 * INK), under(printDepth, 3 * MM));
  });

  it('leaves its ends as they are where the tip is not out on its side, between them', () => {
    const { from, to } = under(printDepth);
    // Flipped to the other side, the U loops away from the tip.
    expect(standingHookEnds(from, to, -1, stand, 2 * INK)).toEqual({ from, to });
    // A tip past either end of the chord.
    const aside = { ...stand, at: { x: 10 * MM, y: 0 } };
    expect(standingHookEnds(from, to, 1, aside, 2 * INK)).toEqual({ from, to });
    // Ends that meet.
    expect(standingHookEnds(from, from, 1, stand, 2 * INK)).toEqual({ from, to: from });
  });

  it('is where a U standing on a tip is drawn, and only a U', () => {
    const { from, to } = under(printDepth);
    const slid = standingHookEnds(from, to, 1, stand, 2 * INK);
    expect(hookCubic(from, to, 1, 'edge', 2 * INK, stand)).toEqual(
      edgeHookCubic(slid.from, slid.to, 1, 2 * INK)
    );
    expect(hookCubic(from, to, 1, 'edge', 2 * INK)).toEqual(edgeHookCubic(from, to, 1, 2 * INK));
    expect(hookCubic(from, to, 1, 'tip', 2 * INK, stand)).toEqual(
      tipLoopCubic(from, to, 1, 2 * INK)
    );
  });
});

describe('tipLoopCubic', () => {
  const loop = (lengthMm: number, side: 1 | -1, ink = INK) => {
    const cubic = tipLoopCubic({ x: 0, y: 0 }, { x: lengthMm * MM, y: 0 }, side, ink);
    if (!cubic) throw new Error('no loop');
    return cubic;
  };
  /** Its points along the arrow from the tip and out to its side, mm. Looping to the left of travel along +x is toward −y on the page. */
  const inMm = (cubic: HookCubic, side: 1 | -1) =>
    sampled([cubic]).map(({ x, y }) => ({ along: x / MM, out: (-y * side) / MM }));

  it('loops round just past the tip it starts on and crosses back beside it, like a valley hook', () => {
    for (const length of [15, 24, 50, 77]) {
      const points = inMm(loop(length, 1), 1);
      const crossesBack = points.findIndex((p, k) => k > 0 && p.along >= 0);
      const looped = points.slice(1, crossesBack);
      // Past the tip by a small loop, whatever the arrow's length: never a tall cane over it.
      const past = -Math.min(...looped.map((p) => p.along));
      expect(past).toBeGreaterThan(1);
      expect(past).toBeLessThan(4);
      // Back beside the tip on its own side, not over it.
      expect(points[crossesBack]!.out).toBeGreaterThan(1);
    }
  });

  it('runs on to where the fold lands the tip as one bowed stroke, not a straight body', () => {
    for (const length of [24, 50, 77]) {
      const cubic = loop(length, 1);
      expect(cubic[0]).toEqual({ x: 0, y: 0 });
      expect(cubic[3].x).toBeCloseTo(length * MM, 9);
      expect(cubic[3].y).toBeCloseTo(0, 9);
      const points = inMm(cubic, 1);
      const bow = Math.max(...points.map((p) => p.out)) / length;
      expect(bow).toBeGreaterThan(0.08);
      expect(bow).toBeLessThan(0.3);
    }
  });

  it('mirrors across the chord on the other side, and keeps its loop in print millimetres at any scale', () => {
    const left = loop(24, 1);
    const right = loop(24, -1);
    const large = tipLoopCubic({ x: 0, y: 0 }, { x: 48 * MM, y: 0 }, 1, 2 * INK)!;
    left.forEach((point, k) => {
      expect(right[k]!.x).toBeCloseTo(point.x, 12);
      expect(right[k]!.y).toBeCloseTo(-point.y, 12);
      expect(large[k]!.x).toBeCloseTo(2 * point.x, 9);
      expect(large[k]!.y).toBeCloseTo(2 * point.y, 9);
    });
  });

  it('is what a tip look draws, and none when its ends meet', () => {
    const from = { x: 0, y: 0 };
    const to = { x: 20 * MM, y: 0 };
    expect(hookCubic(from, to, 1, 'tip', INK)).toEqual(tipLoopCubic(from, to, 1, INK));
    expect(tipLoopCubic({ x: 1, y: 1 }, { x: 1, y: 1 }, 1, INK)).toBeNull();
  });
});

describe('hookSideOf', () => {
  it('reads the side from the sign of a bend, left when it has none', () => {
    expect(hookSideOf(0.13)).toBe(1);
    expect(hookSideOf(-0.13)).toBe(-1);
    expect(hookSideOf(undefined)).toBe(1);
  });
});
