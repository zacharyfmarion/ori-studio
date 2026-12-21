import { describe, expect, it } from 'vitest';
import { mmToCssPx } from '../../lib/paper/paperSvg';
import type { DrawnArrowhead } from './annotationHit';
import { dashDotDash, dashesOnOwnEnds, drawnRunOn, type DashPen } from './runOnDrawn';
import { RUN_ON_HEAD_ROOM_MM } from './runOnHeads';

/** A mountain pen 0.75 pt wide: one px a width, its 8:2:1:2 dash 13 px a cycle. */
const MOUNTAIN: DashPen = { width: 0.75, dash: [8, 2, 1, 2] };
const RUNS = [8, 2, 1, 2];

const noHeads = () => [];

describe('a short mountain line’s pattern on its own ends (rule 4)', () => {
  it('is at least dash, dot, dash: 21 widths of 8:2:1:2; a pen with no dot has none', () => {
    expect(dashDotDash(RUNS)).toBe(21);
    expect(dashDotDash([4, 2])).toBeNull();
  });

  it('reads whether a line run on puts a dash on both of its own ends', () => {
    // 5 px long, run on equally to 26 px: centred on a dash, its own ends fall in the middle dash.
    expect(dashesOnOwnEnds(RUNS, 5, { from: 10.5, to: 10.5 }, 'dash')).toBe(true);
    // Run on past one end alone to 26 px: its other own end falls in a gap.
    expect(dashesOnOwnEnds(RUNS, 5, { from: 0, to: 21 }, 'dash')).toBe(false);
    // Centred on its dot, run on to 21 px: a dash on both.
    expect(dashesOnOwnEnds(RUNS, 5, { from: 0, to: 16 }, 'dot')).toBe(true);
  });
});

describe('how a drawing runs a short fold line on', () => {
  const [a, b]: [number, number][] = [
    [0, 0],
    [5, 0],
  ];

  it('runs it on equally past both ends to two cycles, centred on a dash, where that puts dashes on its own ends', () => {
    expect(drawnRunOn(a, b, { from: 100, to: 100 }, MOUNTAIN, noHeads)).toEqual({
      a: [-10.5, 0],
      b: [15.5, 0],
    });
  });

  it('centres it on its dot, run on to dash, dot, dash, where two cycles past one end would put a gap on its own', () => {
    expect(drawnRunOn(a, b, { from: 0, to: 100, first: 'to' }, MOUNTAIN, noHeads)).toEqual({
      a: [0, 0],
      b: [21, 0],
      dashCentre: 'dot',
    });
  });

  it('stops short of a head in its way, centred on its dot all the same where that still puts dashes on its own ends', () => {
    // A head across its way 18 px past its `to` end.
    const head: DrawnArrowhead = [
      [23, -4],
      [30, -4],
      [30, 4],
      [23, 4],
    ];
    const drawn = drawnRunOn(a, b, { from: 0, to: 100, first: 'to' }, MOUNTAIN, () => [head]);
    expect(drawn.dashCentre).toBe('dot');
    expect(drawn.a).toEqual([0, 0]);
    expect(drawn.b[0]).toBeLessThan(21);
    expect(23 - drawn.b[0]).toBeGreaterThanOrEqual(mmToCssPx(RUN_ON_HEAD_ROOM_MM));
    expect(dashesOnOwnEnds(RUNS, 5, { from: 0, to: drawn.b[0] - 5 }, 'dot')).toBe(true);
  });

  it('runs the other end on further, centred on its dot, where one end has no room and dash, dot, dash would leave a gap on its own end', () => {
    // 4.1 px, no room past `from`: its half of dash, dot, dash (8.45 px past `to`) puts its own `to` end in the gap by the dot.
    const own: [number, number] = [4.1, 0];
    expect(dashesOnOwnEnds(RUNS, 4.1, { from: 0, to: 8.45 }, 'dot')).toBe(false);
    const drawn = drawnRunOn(a, own, { from: 0, to: 100 }, MOUNTAIN, noHeads);
    expect(drawn.dashCentre).toBe('dot');
    expect(drawn.a).toEqual([0, 0]);
    const past = drawn.b[0] - 4.1;
    expect(dashesOnOwnEnds(RUNS, 4.1, { from: 0, to: past }, 'dot')).toBe(true);
    // The shortest that does, sought a quarter of a width at a time past `to`; drawn no longer than dash, dot, dash.
    expect(dashesOnOwnEnds(RUNS, 4.1, { from: 0, to: past - 0.25 }, 'dot')).toBe(false);
    expect(drawn.b[0]).toBeLessThanOrEqual(21);
  });

  it('runs it on to two cycles centred on a dash after all, where no run up to dash, dot, dash puts dashes on its own ends', () => {
    // 9 px, no room past `from`: centred on its dot, its own `to` end falls by the dot however far it runs.
    const own: [number, number] = [9, 0];
    expect(drawnRunOn(a, own, { from: 0, to: 100 }, MOUNTAIN, noHeads)).toEqual({
      a: [0, 0],
      b: [17.5, 0],
    });
  });

  it('leaves a line long enough, or drawn solid, as it is', () => {
    const long: [number, number] = [26, 0];
    expect(drawnRunOn(a, long, { from: 100, to: 100 }, MOUNTAIN, noHeads)).toEqual({ a, b: long });
    expect(drawnRunOn(a, b, { from: 100, to: 100 }, { width: 0.75, dash: null }, noHeads)).toEqual({
      a,
      b,
    });
  });
});
