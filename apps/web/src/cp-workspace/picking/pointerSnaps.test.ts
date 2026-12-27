import { describe, expect, it } from 'vitest';
import type {
  OristudioCpDocumentSnapshot,
  OristudioCpLineSegment,
} from '../../engine/oristudioCpTypes';
import {
  ORIEDITA_PAPER_BOUNDS,
  type OristudioCpViewportOptions,
} from '../../lib/creasePatternViewport';
import type { Point } from '../../lib/geometry';
import {
  firstPickKind,
  selectionMoveSnapSurroundings,
  snapDrawPoint,
  snapDrawPointToCrease,
  snapSelectionMove,
} from './pointerSnaps';

const crease = (ax: number, ay: number, bx: number, by: number) =>
  ({ a: { x: ax, y: ay }, b: { x: bx, y: by }, color: 'Red1' }) as OristudioCpLineSegment;

/** Two creases that cross at the origin with no vertex there, and one apart from them. */
const ACROSS = crease(-120, 0, 120, 0);
const DOWN = crease(0, -120, 0, 120);
const APART = crease(60, 60, 90, 60);

/** On a grid of 50 model units. */
const PATTERN = {
  title: 'fixture',
  metadata: {},
  crease_pattern: {
    line_segments: [ACROSS, DOWN, APART],
    circles: [],
    points: [],
    aux_line_segments: [],
    texts: [],
    grid: {
      interval_grid_size: 2,
      grid_size: 8,
      grid_xa: 1,
      grid_xb: 0,
      grid_xc: 1,
      grid_ya: 1,
      grid_yb: 0,
      grid_yc: 1,
      grid_angle: 90,
      base_state: 'WithinPaper',
      vertical_scale_position: 0,
      horizontal_scale_position: 0,
      draw_diagonal_gridlines: false,
    },
  },
} as unknown as OristudioCpDocumentSnapshot;

const NOTHING: OristudioCpViewportOptions = {
  gridVisible: true,
  snapToGrid: false,
  snapToVertices: false,
  snapToLines: false,
};
const VERTICES = { ...NOTHING, snapToVertices: true };
const GRID = { ...NOTHING, snapToGrid: true };

describe('snapSelectionMove', () => {
  const move = (rawDelta: Point, viewport: OristudioCpViewportOptions, selected = [3]) =>
    snapSelectionMove(
      selectionMoveSnapSurroundings(PATTERN, selected),
      [APART],
      rawDelta,
      ORIEDITA_PAPER_BOUNDS,
      viewport,
      4
    );

  it('brings the nearest end of what is dragged onto the pattern around it', () => {
    expect(move({ x: -58, y: 59 }, VERTICES)).toEqual({
      delta: { x: -60, y: 60 },
      snapLabel: 'line 2 end',
    });
  });

  it('leaves the drag alone out of reach, with snapping off or with nothing selected', () => {
    const near = { x: -58, y: 59 };
    const far = { x: -45, y: 45 };
    expect(move(far, VERTICES)).toEqual({ delta: far, snapLabel: null });
    expect(move(near, NOTHING)).toEqual({ delta: near, snapLabel: null });
    expect(move(near, VERTICES, [])).toEqual({ delta: near, snapLabel: null });
  });

  it('never snaps the selection to where it was', () => {
    const back = { x: 1, y: 1 };
    expect(move(back, VERTICES)).toEqual({ delta: back, snapLabel: null });
  });
});

describe('snapDrawPoint', () => {
  const snap = (
    point: Point,
    viewport: OristudioCpViewportOptions,
    operation: Parameters<typeof snapDrawPoint>[5] = 'DrawCreaseFree'
  ) => snapDrawPoint(PATTERN, point, ORIEDITA_PAPER_BOUNDS, viewport, 4, operation);

  it('lands on a vertex or a grid point, and says which', () => {
    expect(snap({ x: 118, y: 1 }, VERTICES)).toEqual({
      point: { x: 120, y: 0 },
      snapped: true,
      kind: 'vertex',
    });
    expect(snap({ x: 99, y: 51 }, GRID)).toEqual({
      point: { x: 100, y: 50 },
      snapped: true,
      kind: 'grid',
    });
  });

  it('says when it landed on nothing', () => {
    const point = { x: 30, y: 30 };
    expect(snap(point, VERTICES)).toEqual({ point, snapped: false, kind: undefined });
    expect(
      snapDrawPoint(null, point, ORIEDITA_PAPER_BOUNDS, VERTICES, 4, 'DrawCreaseFree')
    ).toEqual({ point, snapped: false });
  });

  it('lands where creases cross with no vertex, unless the tool picks a vertex', () => {
    const point = { x: 1, y: 1 };
    const crossing = { point: { x: 0, y: 0 }, snapped: true, kind: 'crossing' };
    expect(snap(point, VERTICES)).toEqual(crossing);
    expect(snap(point, VERTICES, 'VertexInsertOnCreases')).toEqual(crossing);
    expect(snap(point, VERTICES, 'DeletePoint').snapped).toBe(false);
    expect(snap(point, NOTHING).snapped).toBe(false);
  });
});

describe('snapDrawPointToCrease', () => {
  const snap = (point: Point) =>
    snapDrawPointToCrease(PATTERN, point, ORIEDITA_PAPER_BOUNDS, NOTHING, 4);

  it('lands on a crease whatever the snapping is set to, and says when that is its end', () => {
    expect(snap({ x: 40, y: 2 })).toEqual({ point: { x: 40, y: 0 }, snappedToVertex: false });
    expect(snap({ x: 121, y: 0 })).toEqual({ point: { x: 120, y: 0 }, snappedToVertex: true });
    expect(snap({ x: 30, y: 30 })).toEqual({ point: { x: 30, y: 30 }, snappedToVertex: false });
  });
});

describe('firstPickKind', () => {
  const kind = (point: Point, viewport: OristudioCpViewportOptions, pointPriority = 3) =>
    firstPickKind(PATTERN, point, ORIEDITA_PAPER_BOUNDS, viewport, 5, pointPriority);

  it('is a crease along its length', () => {
    expect(kind({ x: 40, y: 2 }, NOTHING)).toBe('line');
  });

  it('is a point close to a crease’s own end, though the crease is nearer', () => {
    const nearEnd = { x: 115, y: 1 };
    expect(kind(nearEnd, NOTHING, 6)).toBe('point');
    expect(kind(nearEnd, NOTHING, 3)).toBe('line');
  });

  it('is a point where two creases cross with no vertex, if the click can snap there', () => {
    expect(kind({ x: 2, y: 1 }, VERTICES)).toBe('point');
    expect(kind({ x: 9, y: 1 }, VERTICES)).toBe('line');
    expect(kind({ x: 2, y: 1 }, NOTHING)).toBe('line');
  });

  it('is a point where a grid point sits on a crease, and in the open', () => {
    const onGrid = { x: 50, y: 1 };
    expect(kind(onGrid, GRID)).toBe('point');
    expect(kind(onGrid, NOTHING)).toBe('line');
    expect(kind({ x: 30, y: 30 }, NOTHING)).toBe('point');
  });
});
