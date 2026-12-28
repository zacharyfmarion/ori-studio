import { describe, expect, it } from 'vitest';
import type { OristudioCpLineSegment } from '../engine/oristudioCpTypes';
import {
  buildCpSnapIndex,
  cpSnapIndexFor,
  DEFAULT_CP_SNAP_INDEX_TUNING,
  type CpSnapIndexTuning,
} from './cpSnapIndex';

type Point = { x: number; y: number };

function line(a: Point, b: Point): OristudioCpLineSegment {
  return {
    a,
    b,
    active: 'Inactive0',
    color: 'Red1',
    selected: 0,
    customized: 0,
    customized_color: { red: 0, green: 0, blue: 0 },
  };
}

/** A small deterministic generator, so a failure names its seed. */
function random(seed: number): () => number {
  let state = seed >>> 0 || 1;
  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 2 ** 32;
  };
}

/** The ends and lines a query must visit: what measuring every one keeps. */
function endsWithin(
  segments: readonly OristudioCpLineSegment[],
  p: Point,
  reach: number
): number[] {
  const found: number[] = [];
  segments.forEach((segment, index) => {
    for (const [end, q] of [segment.a, segment.b].entries()) {
      if (Math.hypot(q.x - p.x, q.y - p.y) <= reach) found.push(index * 2 + end);
    }
  });
  return found;
}

function nearestOn(segment: OristudioCpLineSegment, p: Point): Point {
  const dx = segment.b.x - segment.a.x;
  const dy = segment.b.y - segment.a.y;
  const lengthSquared = dx * dx + dy * dy;
  if (lengthSquared === 0) return segment.a;
  const t = Math.max(
    0,
    Math.min(1, ((p.x - segment.a.x) * dx + (p.y - segment.a.y) * dy) / lengthSquared)
  );
  return { x: segment.a.x + dx * t, y: segment.a.y + dy * t };
}

function linesWithin(
  segments: readonly OristudioCpLineSegment[],
  p: Point,
  reach: number
): number[] {
  const found: number[] = [];
  segments.forEach((segment, index) => {
    const q = nearestOn(segment, p);
    if (Math.hypot(q.x - p.x, q.y - p.y) <= reach) found.push(index);
  });
  return found;
}

function visited(query: (visit: (item: number) => void) => void): {
  items: number[];
  repeats: number;
} {
  const items: number[] = [];
  query((item) => items.push(item));
  return { items, repeats: items.length - new Set(items).size };
}

function expectCovers(
  segments: readonly OristudioCpLineSegment[],
  tuning: CpSnapIndexTuning,
  queries: readonly { p: Point; reach: number }[]
): void {
  const index = buildCpSnapIndex(segments, tuning);
  for (const { p, reach } of queries) {
    const ends = visited((visit) => index.forEachEndNear(p.x, p.y, reach, visit));
    const lines = visited((visit) => index.forEachLineNear(p.x, p.y, reach, visit));
    const context = { p, reach, tuning };
    expect({ ...context, repeats: ends.repeats }).toEqual({ ...context, repeats: 0 });
    expect({ ...context, repeats: lines.repeats }).toEqual({ ...context, repeats: 0 });
    const endSet = new Set(ends.items);
    const lineSet = new Set(lines.items);
    expect({
      ...context,
      missed: endsWithin(segments, p, reach).filter((e) => !endSet.has(e)),
    }).toEqual({ ...context, missed: [] });
    expect({
      ...context,
      missed: linesWithin(segments, p, reach).filter((l) => !lineSet.has(l)),
    }).toEqual({ ...context, missed: [] });
  }
}

const TUNINGS: readonly CpSnapIndexTuning[] = [
  DEFAULT_CP_SNAP_INDEX_TUNING,
  // Cells as small as one end each, and every line visited by every query.
  { endsPerCell: 1, maxLineEntries: 0 },
  // Room in the cells for only the shortest lines.
  { endsPerCell: 2, maxLineEntries: 60 },
  // A handful of huge cells, every line entered in them.
  { endsPerCell: 1000, maxLineEntries: Number.POSITIVE_INFINITY },
];

function randomPattern(seed: number, count: number): OristudioCpLineSegment[] {
  const next = random(seed);
  const segments: OristudioCpLineSegment[] = [];
  for (let i = 0; i < count; i++) {
    const a = { x: next() * 400 - 200, y: next() * 400 - 200 };
    const length = next() < 0.1 ? next() * 400 : next() * 20;
    const angle = next() * Math.PI * 2;
    segments.push(
      line(a, { x: a.x + Math.cos(angle) * length, y: a.y + Math.sin(angle) * length })
    );
  }
  return segments;
}

function randomQueries(seed: number, segments: readonly OristudioCpLineSegment[]) {
  const next = random(seed);
  const reaches = [0, 1e-9, 0.5, 3, 12, 60, 500];
  const queries: { p: Point; reach: number }[] = [];
  for (let i = 0; i < 80; i++) {
    const reach = reaches[i % reaches.length];
    const segment = segments[Math.floor(next() * segments.length)];
    const kind = i % 4;
    const p =
      kind === 0
        ? { x: segment.a.x, y: segment.a.y }
        : kind === 1
          ? { x: segment.b.x + (next() - 0.5) * reach, y: segment.b.y + (next() - 0.5) * reach }
          : kind === 2
            ? {
                x: (segment.a.x + segment.b.x) / 2 + (next() - 0.5) * reach,
                y: (segment.a.y + segment.b.y) / 2 + (next() - 0.5) * reach,
              }
            : { x: next() * 900 - 450, y: next() * 900 - 450 };
    queries.push({ p, reach });
  }
  return queries;
}

describe('snap index', () => {
  it('visits every line end and line within reach, each line once', () => {
    for (const seed of [1, 2, 3, 4, 5, 6]) {
      const segments = randomPattern(seed, 40 + seed * 70);
      const queries = randomQueries(seed + 100, segments);
      for (const tuning of TUNINGS) expectCovers(segments, tuning, queries);
    }
  });

  it('finds what lies exactly on a cell border, whichever way it rounds', () => {
    // 256 lines whose ends span [0, 64]² exactly, at 8 ends a cell: 64 cells of
    // exactly 8, so every multiple of 8 below is a cell border.
    const segments: OristudioCpLineSegment[] = [line({ x: 0, y: 0 }, { x: 64, y: 64 })];
    for (let i = 1; i < 256; i++) {
      const x = (i * 8) % 72;
      const y = Math.floor((i * 8) / 72) * 8;
      segments.push(
        line({ x: Math.min(x, 64), y: Math.min(y, 64) }, { x: Math.min(x, 64), y: 64 })
      );
    }
    const tuning = { endsPerCell: 8 };
    const queries: { p: Point; reach: number }[] = [];
    for (const x of [8, 16, 24, 31.999999999999996, 32, 32.00000000000001, 40]) {
      for (const y of [0, 8, 24, 56, 64]) {
        for (const reach of [0, 8, 16, 7.999999999999999, 8.000000000000002]) {
          queries.push({ p: { x, y }, reach });
          queries.push({ p: { x: x + reach, y }, reach });
          queries.push({ p: { x, y: y - reach }, reach });
        }
      }
    }
    expectCovers(segments, tuning, queries);
  });

  it('walks a pattern too large to grid, and a cursor or reach that is not finite', () => {
    const huge = [
      line({ x: 0, y: 0 }, { x: 1e13, y: 0 }),
      line({ x: 5, y: 5 }, { x: 6, y: 5 }),
      line({ x: 3, y: 3 }, { x: 3, y: 3 }),
    ];
    const index = buildCpSnapIndex(huge);
    expect(visited((visit) => index.forEachEndNear(5, 5, 1, visit)).items).toEqual([
      0, 1, 2, 3, 4, 5,
    ]);
    expect(visited((visit) => index.forEachLineNear(5, 5, 1, visit)).items).toEqual([0, 1, 2]);

    const segments = randomPattern(9, 200);
    const small = buildCpSnapIndex(segments);
    for (const [x, y, reach] of [
      [Number.NaN, 0, 5],
      [0, Number.POSITIVE_INFINITY, 5],
      [0, 0, Number.POSITIVE_INFINITY],
      [0, 0, Number.NaN],
      [0, 0, -1],
    ]) {
      expect(visited((visit) => small.forEachEndNear(x, y, reach, visit)).items).toHaveLength(400);
      expect(visited((visit) => small.forEachLineNear(x, y, reach, visit)).items).toHaveLength(200);
    }
  });

  it('leaves out only what can never be within a finite reach: ends that are not finite', () => {
    const segments = [
      line({ x: Number.NaN, y: 0 }, { x: 4, y: 4 }),
      line({ x: Number.POSITIVE_INFINITY, y: 0 }, { x: 0, y: 0 }),
      ...randomPattern(11, 300),
    ];
    expectCovers(segments, DEFAULT_CP_SNAP_INDEX_TUNING, randomQueries(12, segments));
    const index = buildCpSnapIndex(segments);
    const ends = visited((visit) => index.forEachEndNear(4, 4, 0.5, visit)).items;
    expect(ends).toContain(1);
    expect(ends).not.toContain(0);
  });

  it('grids a pattern with no area along its length', () => {
    const flat = Array.from({ length: 50 }, (_, i) => line({ x: i, y: 7 }, { x: i + 0.5, y: 7 }));
    const point = Array.from({ length: 10 }, () => line({ x: 2, y: 2 }, { x: 2, y: 2 }));
    for (const segments of [flat, point]) {
      for (const tuning of TUNINGS) {
        expectCovers(segments, tuning, [
          { p: { x: 3, y: 7 }, reach: 0.25 },
          { p: { x: 2, y: 2 }, reach: 0 },
          { p: { x: 49.5, y: 7.1 }, reach: 0.2 },
          { p: { x: -10, y: 7 }, reach: 5 },
        ]);
      }
    }
  });

  it('enters the long lines of a real pattern in their cells, so a query visits few', () => {
    // As in real patterns, most lines are short and a few cross much of the
    // paper: here one in ten covers some seventy cells.
    const next = random(15);
    const segments = Array.from({ length: 3300 }, (_, i) => {
      const a = { x: next() * 400 - 200, y: next() * 400 - 200 };
      const length = i % 11 === 0 ? 100 + next() * 50 : 2 + next() * 8;
      const angle = next() * Math.PI * 2;
      return line(a, { x: a.x + Math.cos(angle) * length, y: a.y + Math.sin(angle) * length });
    });
    const index = buildCpSnapIndex(segments);
    let most = 0;
    for (const { p } of randomQueries(16, segments)) {
      const near = visited((visit) => index.forEachLineNear(p.x, p.y, 2, visit)).items;
      most = Math.max(most, near.length);
    }
    expect(most).toBeLessThan(150);
  });

  it('builds one index per line list and keeps it', () => {
    const segments = randomPattern(13, 20);
    expect(cpSnapIndexFor(segments)).toBe(cpSnapIndexFor(segments));
    expect(cpSnapIndexFor(segments)).not.toBe(cpSnapIndexFor([...segments]));
  });
});
