import { describe, expect, it } from 'vitest';
import type { PicturePoint } from './annotationModel';
import { ringLine } from './behindFlaps';
import { INK_UNITS, mmInPictureUnits } from './canvasInk';
import {
  arrowDepths,
  foldLineCrossing,
  lineDepths,
  nearestDepths,
  type CoverOver,
  type MarkDepths,
} from './markDepth';
import { pictureCover } from './pictureFlaps';
import type { PictureFlap } from './pictureGeometry';

const rect = (x0: number, y0: number, x1: number, y1: number): PicturePoint[] => [
  [x0, y0],
  [x1, y0],
  [x1, y1],
  [x0, y1],
];
/** A flap painted `order`th, of one face for each ring. */
const flap = (order: number, ...rings: PicturePoint[][]): PictureFlap => ({
  faces: rings.map((ring) => pictureCover(ring, order)),
});
const segment = (from: PicturePoint, to: PicturePoint) => [from, to] as const;
/** Straight across the page, 40 mm long: a tenth of the page is an eighth of it. */
const ACROSS: PicturePoint[] = [
  [0.1, 0.5],
  [0.9, 0.5],
];
const round = (share: number) => Number(share.toFixed(6));
const at = (x: number) => round((x - 0.1) / 0.8);
const rounded = (stretches: readonly (readonly [number, number])[]) =>
  stretches.map((stretch) => stretch.map(round));
/** How far round a mark the paper over it is read: 5 mm. */
const room = mmInPictureUnits(5);
/** The paper over the one stretch a mark hides at some Depths. */
const paperOver = (depths: MarkDepths, at: Parameters<MarkDepths['covers']>[0]) => {
  const [over, ...more] = depths.covers(at);
  expect(more).toEqual([]);
  return over!.cover;
};
/** Where some paper starts and ends, across the page. */
const acrossOf = (paper: CoverOver['cover']) => {
  const xs = paper.flat().map(([x]) => x);
  return [Math.min(...xs), Math.max(...xs)].map(round);
};

describe('how deep an arrow goes at its tail and at its tip', () => {
  /** The flap the arrow moves, and one that stays still, past a gap. */
  const MOVES = flap(0, rect(0, 0, 0.4, 1));
  const STAYS = flap(1, rect(0.5, 0.2, 1, 0.8));

  it('hides nothing in front, and from where the tip goes under a flap to the head at its first Depth', () => {
    const depths = arrowDepths(ACROSS, [MOVES, STAYS], { room });
    expect(depths.most).toEqual({ from: 1, to: 1 });
    expect(depths.hidden({})).toEqual({ stretches: [], head: false });
    expect(depths.covers({})).toEqual([]);
    const { stretches, head } = depths.hidden({ to: 1 });
    expect(rounded(stretches)).toEqual([[at(0.5), 1]]);
    expect(head).toBe(true);
    // The paper over that is the flap, from its edge to a little past the tip.
    expect(acrossOf(paperOver(depths, { to: 1 }))).toEqual([0.5, 1]);
  });

  it('takes the tail’s side from under the flap the tail stands on, the head left in front', () => {
    const depths = arrowDepths(ACROSS, [MOVES, STAYS], { room });
    const { stretches, head } = depths.hidden({ from: 1 });
    expect(rounded(stretches)).toEqual([[0, at(0.4)]]);
    expect(head).toBe(false);
    expect(acrossOf(paperOver(depths, { from: 1 }))).toEqual([0, 0.4]);
  });

  it('takes the front flap first where two lie over the tip, whichever the arrow comes to first', () => {
    const over = flap(2, rect(0.7, 0.2, 1, 0.8));
    const depths = arrowDepths(ACROSS, [MOVES, STAYS, over], { room });
    expect(depths.most.to).toBe(2);
    expect(rounded(depths.hidden({ to: 1 }).stretches)).toEqual([[at(0.7), 1]]);
    expect(rounded(depths.hidden({ to: 2 }).stretches)).toEqual([[at(0.5), 1]]);
    expect(paperOver(depths, { to: 1 }).map((ring) => acrossOf([ring]))).toEqual([[0.7, 1]]);
    // Its head goes under the edge of the one behind, and under the front one with it.
    expect(paperOver(depths, { to: 2 }).map((ring) => acrossOf([ring]))).toEqual([
      [0.7, 1],
      [0.5, 1],
    ]);
    // The same flap in front and reaching farther back: the one behind it shows no more, and goes with it.
    const wide = arrowDepths(ACROSS, [
      MOVES,
      flap(1, rect(0.7, 0.2, 1, 0.8)),
      flap(2, rect(0.5, 0.2, 1, 0.8)),
    ]);
    expect(wide.most.to).toBe(1);
    expect(rounded(wide.hidden({ to: 1 }).stretches)).toEqual([[at(0.5), 1]]);
  });

  it('comes out the far side of a flap its tip has passed, its head in front', () => {
    const depths = arrowDepths(ACROSS, [MOVES, flap(1, rect(0.5, 0.2, 0.7, 0.8))], { room });
    const { stretches, head } = depths.hidden({ to: 1 });
    expect(rounded(stretches)).toEqual([[at(0.5), at(0.7)]]);
    expect(head).toBe(false);
    expect(acrossOf(paperOver(depths, { to: 1 }))).toEqual([0.5, 0.7]);
  });

  it('starts under a flap and ends in front of it, or the other way about: the fold line parts its two sides', () => {
    const sheet = flap(0, rect(0, 0, 1, 1));
    const folds = [segment([0.4, 0.1], [0.4, 0.9])];
    const depths = arrowDepths(ACROSS, [sheet], { folds, room });
    expect(depths.most).toEqual({ from: 1, to: 1 });
    expect(rounded(depths.hidden({ from: 1 }).stretches)).toEqual([[0, at(0.4)]]);
    expect(rounded(depths.hidden({ to: 1 }).stretches)).toEqual([[at(0.4), 1]]);
    expect(depths.hidden({ from: 1, to: 1 }).stretches).toEqual([[0, 1]]);
    // The paper over each side ends at the fold line, where it is dotted.
    expect(acrossOf(paperOver(depths, { from: 1 }))).toEqual([0, 0.4]);
    expect(acrossOf(paperOver(depths, { to: 1 }))).toEqual([0.4, 1]);
    // Left out there, it goes under at the fold line, not at an edge of the paper: its head is whole.
    expect(depths.hidden({ to: 1, hidden: true }).head).toBe(true);
    expect(paperOver(depths, { to: 1, hidden: true })).toEqual([]);
    // So it does past a flap nearer its head: a fold-and-unfold arrow's, back at its tail.
    const nearer = arrowDepths(ACROSS, [sheet, flap(1, rect(0, 0, 0.25, 1))], {
      head: 'from',
      folds: [segment([0.5, 0.1], [0.5, 0.9])],
      room,
    });
    expect(acrossOf(paperOver(nearer, { from: 1, hidden: true }))).toEqual([0, 0.25]);
    expect(nearer.hidden({ from: 2, hidden: true }).head).toBe(true);
    expect(paperOver(nearer, { from: 2, hidden: true })).toEqual([]);
  });

  it('ends at an edge that happens to be where it is cut in two, all along that edge', () => {
    // Both the arrow’s middle and where it goes under the flap, whose edge leans there.
    const lean = flap(1, [
      [0.4, 0],
      [1, 0],
      [1, 1],
      [0.6, 1],
    ]);
    const depths = arrowDepths(ACROSS, [lean], { room });
    expect(rounded(depths.hidden({ to: 1 }).stretches)).toEqual([[0.5, 1]]);
    // 5 mm to either side of it, where the edge is 1 mm on or back.
    const [first] = acrossOf(paperOver(depths, { to: 1 }));
    expect(first).toBeCloseTo(0.5 - 0.2 * room, 6);
    expect(paperOver(depths, { to: 1, hidden: true })).not.toEqual([]);
  });

  it('is the tip’s where it goes under a flap just past its tail, though that ends short of the tip', () => {
    const depths = arrowDepths(ACROSS, [MOVES, flap(1, rect(0.12, 0.2, 0.5, 0.8))]);
    expect(depths.most).toEqual({ from: 1, to: 1 });
    expect(rounded(depths.hidden({ to: 1 }).stretches)).toEqual([[at(0.12), at(0.5)]]);
  });

  describe('on a flap it leaves and comes back onto', () => {
    /** Off the flap over its top edge, and back down onto it: in tenths of the page. */
    const over = (tip: PicturePoint): PicturePoint[] => [[0.3, 0.5], [0.3, 0.1], [0.6, 0.1], tip];
    const TOP = 0.2;
    /** How far along it is, on its way out and on its way back, at a height on the page. */
    const out = (y: number) => 0.5 - y;
    const back = (y: number) => 0.7 + y - 0.1;
    // Folded lower down than the edge, across both its ways.
    const folds = [segment([0, 0.4], [1, 0.4])];

    it('goes under at the edge where it comes back, not at the fold line past it', () => {
      const sheet = flap(0, rect(0, TOP, 1, 1));
      const depths = arrowDepths(over([0.6, 0.7]), [sheet], { folds, room });
      const long = back(0.7);
      expect(depths.most).toEqual({ from: 1, to: 1 });
      expect(depths.hidden({ to: 1 }).head).toBe(true);
      const ys = paperOver(depths, { to: 1, hidden: true }).flatMap((ring) =>
        ring.map(([, y]) => y)
      );
      expect(Math.min(...ys)).toBeCloseTo(TOP, 6);
      expect(rounded(depths.hidden({ to: 1 }).stretches)).toEqual([[round(back(TOP) / long), 1]]);
      // Its tail's side is as far as the edge it leaves over.
      expect(rounded(depths.hidden({ from: 1 }).stretches)).toEqual([[0, round(out(TOP) / long)]]);
    });

    it('comes out past the flap’s far side, its head in front', () => {
      const depths = arrowDepths(over([0.6, 0.7]), [flap(0, rect(0, TOP, 1, 0.6))], { folds });
      const { stretches, head } = depths.hidden({ to: 1 });
      const long = back(0.7);
      expect(rounded(stretches)).toEqual([[round(back(TOP) / long), round(back(0.6) / long)]]);
      expect(head).toBe(false);
    });

    it('has left it only where a stroke along its edge no longer touches it', () => {
      /** Along the flap's edge, off it by `mm` in the middle. */
      const beside = (mm: number): PicturePoint[] => [
        [0.1, 0.51],
        [0.3, 0.5 - mmInPictureUnits(mm)],
        [0.5, 0.5 - mmInPictureUnits(mm)],
        [0.9, 0.51],
      ];
      const sheet = flap(0, rect(0, 0.5, 1, 1));
      const starts = (line: PicturePoint[], ink = INK_UNITS) =>
        arrowDepths(line, [sheet], { ink }).hidden({ to: 1 }).stretches[0]![0];
      expect(starts(beside(0.15))).toBeCloseTo(0.5, 2);
      expect(starts(beside(0.5))).toBeGreaterThan(0.6);
      // Enlarged, the same arrow is drawn farther off it.
      expect(starts(beside(0.15), INK_UNITS / 4)).toBeGreaterThan(0.6);
    });
  });

  describe('where it crosses no edge it could go under', () => {
    const fold = [segment([0.4, 0], [0.4, 1])];

    it('goes under at the fold line, and out again where it leaves the paper', () => {
      const depths = arrowDepths(ACROSS, [flap(0, rect(0, 0, 0.7, 1))], { folds: fold });
      expect(depths.most).toEqual({ from: 1, to: 1 });
      expect(rounded(depths.hidden({ to: 1 }).stretches)).toEqual([[at(0.4), at(0.7)]]);
      // Its tail comes out from under it at its edge, wherever it is folded.
      expect(rounded(depths.hidden({ from: 1 }).stretches)).toEqual([[0, at(0.7)]]);
      // With no fold line it only comes out.
      expect(arrowDepths(ACROSS, [flap(0, rect(0, 0, 0.7, 1))]).most).toEqual({ from: 1, to: 0 });
    });

    it('does not go under one hidden beneath the flap its tail is on', () => {
      const own = flap(1, rect(0, 0, 0.5, 1));
      const beneath = rect(0.3, 0, 1, 1);
      const covered = arrowDepths(ACROSS, [own, flap(0, beneath)], { folds: fold });
      expect(covered.most).toEqual({ from: 1, to: 2 });
      expect(rounded(covered.hidden({ to: 1 }).stretches)).toEqual([[at(0.4), at(0.5)]]);
      expect(rounded(covered.hidden({ to: 2 }).stretches)).toEqual([[at(0.4), 1]]);
      // In front of that flap instead, its edge shows.
      const shown = arrowDepths(ACROSS, [own, flap(2, beneath)], { folds: fold });
      expect(rounded(shown.hidden({ to: 1 }).stretches)).toEqual([[at(0.3), 1]]);
    });

    it('does not come out where a flap in front hides the edge, but from under both', () => {
      const own = flap(0, rect(0, 0, 0.5, 1));
      const tail = (reach: number) => {
        const over = flap(1, rect(0.2, 0, reach, 1));
        return rounded(
          arrowDepths(ACROSS, [own, over], { folds: fold }).hidden({ from: 1 }).stretches
        );
      };
      expect(tail(0.7)).toEqual([[0, at(0.7)]]);
      // The one in front runs on past the tip: out at the fold line.
      expect(tail(1)).toEqual([[0, at(0.4)]]);
      // It stops short of the edge, which shows.
      expect(tail(0.45)).toEqual([[0, at(0.5)]]);
    });

    it('comes out from under a deep pile, each flap over the edge of the last, in no time', () => {
      const pile = Array.from({ length: 500 }, (_, i) => flap(i, rect(0, 0, 0.2 + i / 1000, 1)));
      const started = performance.now();
      const { stretches } = arrowDepths(ACROSS, pile).hidden({ from: 1 });
      // Seconds even on a slow machine, if each edge is read again from under every flap beneath it.
      expect(performance.now() - started).toBeLessThan(3000);
      expect(rounded(stretches)).toEqual([[0, at(0.699)]]);
    });
  });

  it('parts at its middle where no fold line crosses it, and at one it would cross if that ran on', () => {
    const sheet = flap(0, rect(0, 0, 1, 1));
    expect(rounded(arrowDepths(ACROSS, [sheet]).hidden({ to: 1 }).stretches)).toEqual([[0.5, 1]]);
    const parted = (x: number) => {
      const folds = [segment([x, 0.1], [x, 0.2])];
      return rounded(arrowDepths(ACROSS, [sheet], { folds }).hidden({ to: 1 }).stretches);
    };
    expect(parted(0.51)).toEqual([[at(0.51), 1]]);
    // One too far off the middle is some other fold's.
    expect(parted(0.7)).toEqual([[0.5, 1]]);
  });

  it('reads one flap across the creases it leaves flat', () => {
    const creased = flap(1, rect(0.5, 0.2, 0.7, 0.8), rect(0.7, 0.2, 1, 0.8));
    const { most, hidden } = arrowDepths(ACROSS, [MOVES, creased]);
    expect(most.to).toBe(1);
    expect(rounded(hidden({ to: 1 }).stretches)).toEqual([[at(0.5), 1]]);
  });

  /** A flap whose edge is `mm` past the arrow's tip, or short of it. */
  const edgeAt = (mm: number, order = 1) =>
    flap(order, rect(0.9 + mmInPictureUnits(mm), 0.2, 1.2, 0.8));

  /** Where the paper starts that is over an arrow at its tip’s first Depth. */
  const startOf = (depths: MarkDepths) => acrossOf(paperOver(depths, { to: 1 }))[0];

  it('puts a head that stops just short of a flap under its edge, and one any farther off in front', () => {
    const depths = arrowDepths(ACROSS, [MOVES, edgeAt(0.5)], { room });
    expect(depths.hidden({ to: 1 })).toEqual({ stretches: [[1, 1]], head: true });
    expect(startOf(depths)).toBeCloseTo(0.9 + mmInPictureUnits(0.5), 6);
    expect(arrowDepths(ACROSS, [MOVES, edgeAt(1.5)]).most.to).toBe(0);
  });

  it('puts a head under the edge it stops at before the paper it lies on', () => {
    const both = arrowDepths(ACROSS, [MOVES, STAYS, edgeAt(0.5, 2)], { room });
    expect(both.most.to).toBe(2);
    expect(both.hidden({ to: 1 }).stretches).toEqual([[1, 1]]);
    expect(startOf(both)).toBeCloseTo(0.9 + mmInPictureUnits(0.5), 6);
    expect(rounded(both.hidden({ to: 2 }).stretches)).toEqual([[at(0.5), 1]]);
    // Its tip just over that edge, it is still only the head.
    const over = arrowDepths(ACROSS, [MOVES, STAYS, edgeAt(-0.1, 2)], { room });
    expect(over.most.to).toBe(2);
    expect(rounded(over.hidden({ to: 1 }).stretches)).toEqual([[at(0.898), 1]]);
    expect(startOf(over)).toBeCloseTo(0.9 - mmInPictureUnits(0.1), 6);
  });

  it('has no edge to stop at where the next flap starts beneath another, or its head lies over one already', () => {
    const wide = flap(2, rect(0.5, 0.2, 1.2, 0.8));
    expect(arrowDepths(ACROSS, [MOVES, wide, edgeAt(0.5)]).most.to).toBe(1);
    const at1mm = arrowDepths(ACROSS, [MOVES, edgeAt(-1), edgeAt(0.5, 2)], { room });
    expect(at1mm.most.to).toBe(1);
    expect(startOf(at1mm)).toBeCloseTo(0.9 - mmInPictureUnits(1), 6);
  });

  it('counts no flap that would change nothing seen: one under its head alone, or in a gap drawn closed', () => {
    const underHead = flap(1, rect(0.862, 0.2, 0.885, 0.8));
    expect(arrowDepths(ACROSS, [MOVES, underHead]).most.to).toBe(0);
    // Enlarged, its head covers less of it, and leaves that flap showing.
    expect(arrowDepths(ACROSS, [MOVES, underHead], { ink: INK_UNITS / 4 }).most.to).toBe(1);
    // Two flaps 0.4 mm apart, and one beneath them both.
    const gap = 0.7 + mmInPictureUnits(0.4);
    const apart = [flap(1, rect(0.5, 0.2, 0.7, 0.8)), flap(1, rect(gap, 0.2, 1, 0.8))];
    const depths = arrowDepths(ACROSS, [MOVES, flap(0, rect(0.6, 0.2, 0.8, 0.8)), ...apart]);
    expect(depths.most.to).toBe(2);
    expect(rounded(depths.hidden({ to: 2 }).stretches)).toEqual([[at(0.5), 1]]);
  });

  it('goes under the same flaps in a drawing that runs it elsewhere, at their edges there', () => {
    // Its tip farther on, over a flap it does not reach on the canvas.
    const drawn: PicturePoint[] = [
      [0.1, 0.5],
      [1.1, 0.5],
    ];
    const wide = flap(1, rect(0.5, 0.2, 1.2, 0.8));
    const next = flap(2, rect(1, 0.2, 1.2, 0.8));
    const depths = arrowDepths(ACROSS, [MOVES, wide, next], { drawn, room });
    expect(depths.most).toEqual({ from: 1, to: 1 });
    expect(rounded(depths.hidden({ to: 1 }).stretches)).toEqual([[0.4, 1]]);
    // Under the one alone, as far past its tip as it is drawn.
    expect(paperOver(depths, { to: 1 }).map((ring) => acrossOf([ring]))).toEqual([[0.5, 1.2]]);
    expect(rounded(depths.hidden({ from: 1 }).stretches)).toEqual([[0, 0.3]]);
  });

  it('has a fold-and-unfold arrow’s head at its tail', () => {
    const depths = arrowDepths(ACROSS, [MOVES, STAYS], { head: 'from' });
    expect(depths.hidden({ from: 1 }).head).toBe(true);
    expect(depths.hidden({ to: 1 }).head).toBe(false);
  });

  it('goes no deeper than it can, and has nowhere to go over bare page', () => {
    const depths = arrowDepths(ACROSS, [MOVES, STAYS]);
    expect(depths.hidden({ from: 5, to: 9 })).toEqual(depths.hidden({ from: 1, to: 1 }));
    expect(arrowDepths(ACROSS, []).most).toEqual({ from: 0, to: 0 });
    // Along a flap's edge it is under nothing.
    expect(arrowDepths(ACROSS, [flap(0, rect(0, 0, 1, 0.5))]).most).toEqual({ from: 0, to: 0 });
  });
});

describe('how deep a line or a circle goes', () => {
  const SHEET = flap(0, rect(0, 0, 1, 1));
  const OVER = flap(1, rect(0.5, 0.2, 1, 0.8));

  it('counts the flaps over it: under the front one alone, then under those beneath too', () => {
    const depths = lineDepths(ACROSS, [SHEET, OVER]);
    expect(depths.most).toEqual({ from: 2, to: 0 });
    expect(rounded(depths.hidden({ from: 1 }).stretches)).toEqual([[at(0.5), 1]]);
    expect(depths.hidden({ from: 2 }).stretches).toEqual([[0, 1]]);
  });

  it('goes under two flaps apart at once, neither over the other', () => {
    const depths = lineDepths(ACROSS, [
      flap(1, rect(0.2, 0, 0.3, 1)),
      flap(2, rect(0.6, 0, 0.7, 1)),
    ]);
    expect(depths.most.from).toBe(1);
    expect(rounded(depths.hidden({ from: 1 }).stretches)).toEqual([
      [at(0.2), at(0.3)],
      [at(0.6), at(0.7)],
    ]);
  });

  it('is hidden round the arc of a circle’s ring that a flap lies over', () => {
    const ring = ringLine([0.5, 0.5], 0.1);
    const depths = lineDepths(ring, [flap(1, rect(0.5, 0, 1, 1))], { closed: true });
    const { stretches } = depths.hidden({ from: 1 });
    // Its right half, which starts and ends at its rightmost point.
    expect(rounded(stretches)).toEqual([
      [0, 0.25],
      [0.75, 1],
    ]);
    expect(nearestDepths(depths, [[0.1, 0.15]])).toEqual({ from: 1, to: 0 });
    expect(nearestDepths(depths, [])).toEqual({ from: 0, to: 0 });
    // Its rightmost point is no end of it: an arc that starts just past there starts just past it.
    const past = 0.5 + mmInPictureUnits(0.25);
    const below = lineDepths(ring, [flap(1, rect(0, past, 1, 1))], { closed: true });
    const [[start, end]] = below.hidden({ from: 1 }).stretches as [[number, number]];
    expect(start).toBeCloseTo(Math.asin(0.05) / (2 * Math.PI), 4);
    expect(end).toBeCloseTo(0.5 - Math.asin(0.05) / (2 * Math.PI), 4);
  });

  it('has the paper of the flaps its Depth counts over it, and round a circle all of it', () => {
    const depths = lineDepths(ACROSS, [SHEET, OVER], { room });
    expect(paperOver(depths, { from: 1 }).map((ring) => acrossOf([ring]))).toEqual([[0.5, 1]]);
    expect(paperOver(depths, { from: 2 })).toHaveLength(2);
    const ring = ringLine([0.5, 0.5], 0.1);
    const half = lineDepths(ring, [flap(1, rect(0.45, 0, 1, 1))], { closed: true, room });
    // Both where it starts and where it ends, at its rightmost point, and past its top and bottom.
    const papers = half.covers({ from: 1 }).map(({ cover }) => cover);
    expect(papers).toHaveLength(2);
    for (const paper of papers) {
      expect(acrossOf(paper)).toEqual([0.45, expect.closeTo(0.6 + room, 2)]);
      const ys = paper.flatMap((each) => each.map(([, y]) => y));
      expect(Math.min(...ys)).toBeCloseTo(0.4 - room, 2);
      expect(Math.max(...ys)).toBeCloseTo(0.6 + room, 2);
    }
  });

  it('is under something still where it was hidden less than any Depth hides', () => {
    expect(nearestDepths(lineDepths(ACROSS, [OVER]), [[0.9, 0.92]])).toEqual({ from: 1, to: 0 });
  });
});

describe('the Depths nearest to what a mark hid before it had them', () => {
  const depths = arrowDepths(ACROSS, [
    flap(0, rect(0, 0, 0.4, 1)),
    flap(1, rect(0.5, 0.2, 1, 0.8)),
    flap(2, rect(0.7, 0.2, 1, 0.8)),
  ]);

  it('are the ones that hide most nearly as much', () => {
    expect(nearestDepths(depths, [])).toEqual({ from: 0, to: 0 });
    expect(nearestDepths(depths, [[at(0.52), 1]])).toEqual({ from: 0, to: 2 });
    expect(nearestDepths(depths, [[at(0.68), 1]])).toEqual({ from: 0, to: 1 });
    expect(
      nearestDepths(depths, [
        [0, at(0.3)],
        [at(0.5), 1],
      ])
    ).toEqual({ from: 1, to: 2 });
  });

  it('put an end under the paper that was, however little of the arrow was', () => {
    expect(nearestDepths(depths, [[1, 1]])).toEqual({ from: 0, to: 1 });
    expect(nearestDepths(depths, [[0, 0]])).toEqual({ from: 1, to: 0 });
  });
});

describe('where an arrow crosses the fold that carries its tail onto its tip', () => {
  it('is halfway along a straight one, the last crossing of one that loops, and nowhere where its ends meet', () => {
    expect(foldLineCrossing(ACROSS)).toBeCloseTo(0.4, 9);
    expect(
      foldLineCrossing([
        [0, 0],
        [0.6, 0],
        [0.6, 0.1],
        [0.2, 0.1],
        [0.2, 0.2],
        [1, 0],
      ])
    ).toBeCloseTo(1.2 + Math.hypot(0.8, 0.2) * 0.375, 1);
    expect(
      foldLineCrossing([
        [0.5, 0.5],
        [0.6, 0.5],
        [0.5, 0.5],
      ])
    ).toBeNull();
  });
});
