import { describe, expect, it } from 'vitest';
import type { OristudioCpDocumentSnapshot } from '../engine/oristudioCpTypes';
import type { Point } from './geometry';
import {
  closestOrieditaGridPoint,
  CP_EDITABLE_CANVAS_RECT,
  CP_EDITABLE_FIT_RECT,
  CP_PAPER_RECT,
  advanceOristudioCpLineStyle,
  clampOristudioCpFineLineWidth,
  clampOristudioCpLineWidth,
  clampOristudioCpPointSize,
  cpLineAssignmentLabel,
  cpLineColorClass,
  cpLineStyleColorKind,
  cpSelectionSize,
  cpSvgPointToModel,
  expandedModelBoundsFromPoints,
  getCpGridLines,
  getCpVertexPoints,
  getEditableCpModelBounds,
  getOrieditaGridBasis,
  modelPointToCpSvg,
  nearestCpSnapTarget,
  nearestCpSnapTargetOfAnchors,
  cpKernelSnapCandidates,
  nearestCpJunctionTarget,
  nearestOrieditaDrawPointTarget,
  normalizeOrieditaGridSize,
  ORIEDITA_PAPER_BOUNDS,
  ORIEDITA_PAPER_MAX,
  ORIEDITA_PAPER_MIN,
  POINT_SNAP_DISTANCE_MULTIPLIER,
  orieditaGridBaseState,
  orieditaGridLinesForModelBounds,
  resolveOristudioCpAuxLineWidth,
  snappableOrieditaGrid,
  toggleCpSelectionList,
  visibleOrieditaGridMetadata,
} from './creasePatternViewport';

const document: OristudioCpDocumentSnapshot = {
  title: 'fixture',
  metadata: {},
  crease_pattern: {
    line_segments: [
      {
        a: { x: 0, y: 0 },
        b: { x: 10, y: 0 },
        active: 'Inactive0',
        color: 'Red1',
        selected: 0,
        customized: 0,
        customized_color: { red: 100, green: 200, blue: 200 },
      },
      {
        a: { x: 0, y: 0 },
        b: { x: 0, y: 10 },
        active: 'Inactive0',
        color: 'Blue2',
        selected: 0,
        customized: 0,
        customized_color: { red: 100, green: 200, blue: 200 },
      },
    ],
    circles: [],
    points: [{ x: 5, y: 5 }],
    aux_line_segments: [],
    texts: [],
    grid: {
      interval_grid_size: 2,
      grid_size: 10,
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
};

describe('crease pattern viewport helpers', () => {
  it('uses Oriedita paper bounds for active-grid documents and reversible SVG mapping', () => {
    const bounds = getEditableCpModelBounds(document);
    expect(bounds).toEqual(ORIEDITA_PAPER_BOUNDS);

    expect(modelPointToCpSvg({ x: -200, y: -200 }, bounds)).toEqual({
      x: CP_PAPER_RECT.x,
      y: CP_PAPER_RECT.y,
    });
    expect(modelPointToCpSvg({ x: 200, y: 200 }, bounds)).toEqual({
      x: CP_PAPER_RECT.x + CP_PAPER_RECT.width,
      y: CP_PAPER_RECT.y + CP_PAPER_RECT.height,
    });

    const svg = modelPointToCpSvg({ x: 5, y: 5 }, bounds);
    const model = cpSvgPointToModel(svg, bounds);
    expect(model.x).toBeCloseTo(5);
    expect(model.y).toBeCloseTo(5);
  });

  it('generates Oriedita paper-coordinate grid lines with interval offsets', () => {
    const bounds = getEditableCpModelBounds(document);
    const lines = getCpGridLines(bounds, document.crease_pattern.grid);

    expect(lines).toHaveLength(22);
    expect(lines.filter((line) => line.major)).toHaveLength(12);
    const leftLine = lines.find((line) => line.id === 'oriedita-a-0');
    expect(leftLine?.a.x).toBeCloseTo(-200);
    expect(leftLine?.a.y).toBeCloseTo(200);
    expect(leftLine?.b.x).toBeCloseTo(-200);
    expect(leftLine?.b.y).toBeCloseTo(-200);
    expect(leftLine?.major).toBe(true);
    const bottomLine = lines.find((line) => line.id === 'oriedita-b-10');
    expect(bottomLine?.a.x).toBeCloseTo(-200);
    expect(bottomLine?.a.y).toBeCloseTo(-200);
    expect(bottomLine?.b.x).toBeCloseTo(200);
    expect(bottomLine?.b.y).toBeCloseTo(-200);
    expect(bottomLine?.major).toBe(true);
  });

  it('hides the grid and keeps geometry bounds when Oriedita grid state is hidden', () => {
    const hiddenDocument: OristudioCpDocumentSnapshot = {
      ...document,
      crease_pattern: {
        ...document.crease_pattern,
        grid: { ...document.crease_pattern.grid, base_state: 'Hidden' },
      },
    };
    const bounds = getEditableCpModelBounds(hiddenDocument);

    expect(bounds.minX).toBeLessThan(0);
    expect(bounds.maxX).toBeLessThan(11);
    expect(getCpGridLines(bounds, hiddenDocument.crease_pattern.grid)).toEqual([]);
    expect(closestOrieditaGridPoint({ x: 0, y: 0 }, hiddenDocument.crease_pattern.grid)).toBeNull();

    const visibleGrid = visibleOrieditaGridMetadata(hiddenDocument.crease_pattern.grid);
    expect(visibleGrid.base_state).toBe('Full');
    expect(getCpGridLines(ORIEDITA_PAPER_BOUNDS, visibleGrid).length).toBeGreaterThan(22);
  });

  it('frames a document with more standalone points than a call can take as arguments', () => {
    const boundsWith = (points: { x: number; y: number }[]) =>
      getEditableCpModelBounds({
        ...document,
        crease_pattern: {
          ...document.crease_pattern,
          points,
          grid: { ...document.crease_pattern.grid, base_state: 'Hidden' },
        },
      });
    const points = Array.from({ length: 500_000 }, (_, i) => ({ x: i / 1000, y: -i / 2000 }));

    expect(boundsWith(points)).toEqual(boundsWith([points[0]!, points.at(-1)!]));
  });

  it('ports Oriedita non-square and angled grid basis math', () => {
    const basis = getOrieditaGridBasis({
      ...document.crease_pattern.grid,
      grid_size: 4,
      grid_xa: 2,
      grid_xb: 1,
      grid_xc: 4,
      grid_ya: 1,
      grid_yb: 1,
      grid_yc: 9,
      grid_angle: 60,
      base_state: 'Full',
    });

    expect(basis.gridWidth).toBe(100);
    expect(basis.a).toEqual({ x: 400, y: 0 });
    expect(basis.b.x).toBeCloseTo(200);
    expect(basis.b.y).toBeCloseTo(-346.41016151377545);
    expect(basis.baseState).toBe('full');

    expect(
      getOrieditaGridBasis({
        ...document.crease_pattern.grid,
        grid_angle: 60,
        base_state: 'WithinPaper',
      }).baseState
    ).toBe('full');
  });

  it('normalizes Oriedita grid size input with a minimum of one division', () => {
    expect(normalizeOrieditaGridSize(32.8)).toBe(32);
    expect(normalizeOrieditaGridSize(0)).toBe(1);
    expect(normalizeOrieditaGridSize(-8)).toBe(1);
    expect(normalizeOrieditaGridSize(Number.NaN)).toBe(1);
    expect(
      getOrieditaGridBasis({
        ...document.crease_pattern.grid,
        grid_size: 0,
      }).gridWidth
    ).toBe(400);
  });

  it('extends full-state grids across the visible CP viewport', () => {
    const withinPaperLines = getCpGridLines(ORIEDITA_PAPER_BOUNDS, {
      ...document.crease_pattern.grid,
      grid_size: 2,
      base_state: 'WithinPaper',
    });
    const fullLines = getCpGridLines(ORIEDITA_PAPER_BOUNDS, {
      ...document.crease_pattern.grid,
      grid_size: 2,
      base_state: 'Full',
    });

    expect(withinPaperLines).toHaveLength(6);
    expect(fullLines.length).toBeGreaterThan(withinPaperLines.length);
    expect(fullLines.some((line) => line.a.x < -200 || line.a.y > 200)).toBe(true);
  });

  it('extends full-state grids across the larger editable CP canvas', () => {
    const compactLines = getCpGridLines(ORIEDITA_PAPER_BOUNDS, {
      ...document.crease_pattern.grid,
      grid_size: 4,
      base_state: 'Full',
    });
    const editableLines = getCpGridLines(
      ORIEDITA_PAPER_BOUNDS,
      {
        ...document.crease_pattern.grid,
        grid_size: 4,
        base_state: 'Full',
      },
      1,
      {
        canvasRect: CP_EDITABLE_CANVAS_RECT,
        paperRect: CP_PAPER_RECT,
      }
    );

    expect(CP_EDITABLE_CANVAS_RECT.width).toBeGreaterThan(CP_EDITABLE_FIT_RECT.width);
    expect(editableLines.length).toBeGreaterThan(compactLines.length);
    expect(editableLines.some((line) => line.a.x < -200 || line.b.x > 200)).toBe(true);
  });

  it('caps dense full-canvas grid rendering for performance', () => {
    const lines = getCpGridLines(
      ORIEDITA_PAPER_BOUNDS,
      {
        ...document.crease_pattern.grid,
        grid_size: 160,
        base_state: 'Full',
        draw_diagonal_gridlines: true,
      },
      1,
      {
        canvasRect: CP_EDITABLE_CANVAS_RECT,
        paperRect: CP_PAPER_RECT,
      }
    );

    expect(lines.length).toBeLessThanOrEqual(520);
  });

  it('draws optional diagonal grid lines from the Oriedita index ranges', () => {
    const lines = getCpGridLines(ORIEDITA_PAPER_BOUNDS, {
      ...document.crease_pattern.grid,
      grid_size: 2,
      interval_grid_size: 2,
      draw_diagonal_gridlines: true,
    });

    expect(lines.filter((line) => line.id.startsWith('oriedita-a-'))).toHaveLength(3);
    expect(lines.filter((line) => line.id.startsWith('oriedita-b-'))).toHaveLength(3);
    expect(lines.filter((line) => line.id.startsWith('oriedita-diagonal-'))).toHaveLength(6);
    expect(lines.find((line) => line.id === 'oriedita-diagonal-a-1')).toMatchObject({
      a: { x: 0, y: 200 },
      b: { x: -200, y: 0 },
    });
  });

  it('finds nearest snap candidates without mutating selection state', () => {
    const bounds = getEditableCpModelBounds(document);
    const vertices = getCpVertexPoints(document);

    // Deduplicated endpoint positions (order is irrelevant — they render as dots).
    expect(vertices).toHaveLength(3);
    expect(vertices).toEqual(
      expect.arrayContaining([
        { x: 0, y: 0 },
        { x: 0, y: 10 },
        { x: 10, y: 0 },
      ])
    );

    expect(
      nearestCpSnapTarget(document, { x: 0.03, y: 0.02 }, bounds, {
        gridVisible: true,
        snapToGrid: true,
        snapToVertices: true,
        snapToLines: true,
      })
    ).toMatchObject({ kind: 'line', label: 'line 1' });

    expect(toggleCpSelectionList([2], 1)).toEqual([1, 2]);
    expect(toggleCpSelectionList([1, 2], 1)).toEqual([2]);
    expect(toggleCpSelectionList(['0:0'], '1:0')).toEqual(['0:0', '1:0']);
    expect(
      cpSelectionSize({
        lines: [1, 2],
        points: [1],
        circles: [],
        texts: [],
        faces: [],
      })
    ).toBe(3);
  });

  it('uses Oriedita draw snapping without snapping endpoints to line interiors', () => {
    const bounds = getEditableCpModelBounds(document);

    expect(
      nearestCpSnapTarget(document, { x: 2, y: 0.2 }, bounds, {
        gridVisible: false,
        snapToGrid: false,
        snapToVertices: true,
        snapToLines: true,
      })
    ).toMatchObject({ kind: 'line', label: 'line 1' });

    expect(
      nearestOrieditaDrawPointTarget(
        document,
        { x: 2, y: 0.2 },
        bounds,
        {
          gridVisible: false,
          snapToGrid: false,
          snapToVertices: true,
          snapToLines: true,
        },
        3
      )
    ).toMatchObject({ kind: 'vertex', label: 'line 1 start', point: { x: 0, y: 0 } });
  });

  it('uses a larger capture radius for Oriedita draw vertex snapping', () => {
    const bounds = getEditableCpModelBounds(document);

    expect(
      nearestOrieditaDrawPointTarget(
        document,
        { x: 16.5, y: 0 },
        bounds,
        {
          gridVisible: false,
          snapToGrid: false,
          snapToVertices: true,
          snapToLines: false,
        },
        5
      )
    ).toMatchObject({ kind: 'vertex', label: 'line 1 end', point: { x: 10, y: 0 } });

    expect(
      nearestOrieditaDrawPointTarget(
        document,
        { x: 16.5, y: 0 },
        bounds,
        {
          gridVisible: false,
          snapToGrid: false,
          snapToVertices: false,
          snapToLines: false,
        },
        5
      )
    ).toBeNull();
  });

  it('ignores an endpoint with a non-finite coordinate instead of snapping to it', () => {
    // A crease copied with a coincident source pair once landed in the document
    // with NaN endpoints. Its NaN distance passed the `> max` rejection, became
    // the best candidate wherever no valid vertex came first in the list, and
    // could never be displaced — so every snap below the pattern resolved to
    // (NaN, NaN), the copy ghost vanished and the commit was refused.
    const damaged: OristudioCpDocumentSnapshot = {
      ...document,
      crease_pattern: {
        ...document.crease_pattern,
        line_segments: [
          {
            ...document.crease_pattern.line_segments[0],
            a: { x: Number.NaN, y: Number.NaN },
            b: { x: Number.NaN, y: Number.NaN },
          },
          ...document.crease_pattern.line_segments,
        ],
      },
    };
    const bounds = getEditableCpModelBounds(document);
    const options = {
      gridVisible: true,
      snapToGrid: true,
      snapToVertices: true,
      snapToLines: true,
    };

    // Far from every vertex, the grid point is still the answer.
    expect(
      nearestOrieditaDrawPointTarget(damaged, { x: 38, y: 42 }, bounds, options)
    ).toMatchObject({ kind: 'grid', point: { x: 40, y: 40 } });
    expect(nearestCpSnapTarget(damaged, { x: 38, y: 42 }, bounds, options)).toMatchObject({
      kind: 'grid',
      point: { x: 40, y: 40 },
    });
    // And a vertex listed after the damaged crease is still reachable.
    expect(
      nearestOrieditaDrawPointTarget(damaged, { x: 10.2, y: 0.1 }, bounds, options, 3)
    ).toMatchObject({ kind: 'vertex', point: { x: 10, y: 0 } });
  });

  it('snaps to the same Oriedita paper grid basis used for rendering', () => {
    expect(closestOrieditaGridPoint({ x: 2, y: -3 }, document.crease_pattern.grid)).toEqual({
      x: 0,
      y: 0,
    });
    expect(
      nearestCpSnapTarget(document, { x: 38, y: 42 }, getEditableCpModelBounds(document), {
        gridVisible: true,
        snapToGrid: true,
        snapToVertices: false,
        snapToLines: false,
      })
    ).toMatchObject({ kind: 'grid', point: { x: 40, y: 40 } });
  });

  it('offers no grid point once the grid is hidden, though the document keeps its own state', () => {
    // Same pointer as above, which lands well inside the capture radius of the
    // lattice point (40, 40); only the Grid toggle changes. The document still
    // declares WITHIN_PAPER, and used to go on snapping because of it.
    const bounds = getEditableCpModelBounds(document);
    const gridOff = {
      gridVisible: false,
      snapToGrid: true,
      snapToVertices: false,
      snapToLines: false,
    };

    expect(nearestCpSnapTarget(document, { x: 38, y: 42 }, bounds, gridOff)).toBeNull();
    expect(nearestOrieditaDrawPointTarget(document, { x: 38, y: 42 }, bounds, gridOff)).toBeNull();
  });

  it('treats paper corners as point-like snap targets', () => {
    const options = {
      gridVisible: false,
      snapToGrid: false,
      snapToVertices: true,
      snapToLines: false,
    };

    expect(
      nearestCpSnapTarget(document, { x: 198, y: 199 }, ORIEDITA_PAPER_BOUNDS, options, 4)
    ).toMatchObject({
      kind: 'vertex',
      label: 'paper bottom right',
      point: { x: 200, y: 200 },
    });
    expect(
      nearestOrieditaDrawPointTarget(
        document,
        { x: -198, y: -199 },
        ORIEDITA_PAPER_BOUNDS,
        options,
        4
      )
    ).toMatchObject({
      kind: 'vertex',
      label: 'paper top left',
      point: { x: -200, y: -200 },
    });
  });

  it('uses the visible viewport grid for grid snapping when saved grid state is hidden', () => {
    const hiddenDocument: OristudioCpDocumentSnapshot = {
      ...document,
      crease_pattern: {
        ...document.crease_pattern,
        grid: { ...document.crease_pattern.grid, base_state: 'Hidden' },
      },
    };

    expect(
      nearestCpSnapTarget(hiddenDocument, { x: 38, y: 42 }, getEditableCpModelBounds(document), {
        gridVisible: true,
        snapToGrid: true,
        snapToVertices: false,
        snapToLines: false,
      })
    ).toMatchObject({ kind: 'grid', point: { x: 40, y: 40 } });
    expect(
      nearestCpSnapTarget(hiddenDocument, { x: 38, y: 42 }, getEditableCpModelBounds(document), {
        gridVisible: false,
        snapToGrid: true,
        snapToVertices: false,
        snapToLines: false,
      })
    ).toBeNull();
  });

  it('maps Oriedita line colors to existing CP render classes', () => {
    expect(orieditaGridBaseState('WITHIN_PAPER')).toBe('within-paper');
    expect(cpLineColorClass('Red1', 'mvf')).toBe(
      'crease crease--fold-mountain crease--line-color-mountain'
    );
    expect(cpLineColorClass('Blue2', 'mvf')).toBe(
      'crease crease--fold-valley crease--line-color-valley'
    );
    expect(cpLineColorClass('Cyan3', 'mvf')).toBe(
      'crease crease--fold-flat crease--line-color-flat'
    );
    expect(cpLineColorClass('None', 'mvf')).toBe('crease crease--line-color-unassigned');
    expect(cpLineColorClass('Purple8', 'mvf')).toBe('crease crease--line-color-purple');
    expect(cpLineColorClass('Red1', 'agrh')).toBe('crease crease--kind-axial');
    expect(cpLineAssignmentLabel('Black0')).toBe('edge');
    expect(cpLineAssignmentLabel('Purple8')).toBe('purple');
  });
});

describe('kernel-side snap policy', () => {
  const grid = { ...document.crease_pattern.grid, base_state: 'WithinPaper' };
  const allOn = {
    gridVisible: true,
    snapToGrid: true,
    snapToVertices: true,
    snapToLines: true,
  };

  it('lets a visible grid snap everywhere, as the canvas snapper does', () => {
    expect(cpKernelSnapCandidates(grid, allOn)).toEqual({ grid: 'Full', vertices: true });
  });

  it('drops the grid when it is hidden, whatever the document declares', () => {
    // The document's own grid state is deliberately *not* consulted. Nothing in
    // the UI writes it and a new document defaults to WITHIN_PAPER, so falling
    // back to it left the Grid toggle unable to stop a grid snap — the endpoint
    // kept landing on lattice points nobody could see.
    for (const baseState of ['WithinPaper', 'Full', 'Hidden', 'within_paper', 'nonsense']) {
      expect(
        cpKernelSnapCandidates({ ...grid, base_state: baseState }, { ...allOn, gridVisible: false })
      ).toEqual({ grid: 'Hidden', vertices: true });
    }
  });

  it('drops the grid when snapping to it is off, however the grid is displayed', () => {
    expect(cpKernelSnapCandidates(grid, { ...allOn, snapToGrid: false })).toEqual({
      grid: 'Hidden',
      vertices: true,
    });
    expect(
      cpKernelSnapCandidates(grid, { ...allOn, snapToGrid: false, gridVisible: false })
    ).toEqual({ grid: 'Hidden', vertices: true });
  });

  it('carries vertex snapping independently, so Snapping off means neither', () => {
    expect(cpKernelSnapCandidates(grid, { ...allOn, snapToVertices: false })).toEqual({
      grid: 'Full',
      vertices: false,
    });
    expect(
      cpKernelSnapCandidates(grid, {
        gridVisible: true,
        snapToGrid: false,
        snapToVertices: false,
        snapToLines: false,
      })
    ).toEqual({ grid: 'Hidden', vertices: false });
  });

  it('answers the same question the canvas snappers ask', () => {
    // One predicate, three callers. A policy that names the grid while the
    // canvas snapper ignores it is the ring-vs-endpoint disagreement this
    // shared helper exists to prevent.
    expect(snappableOrieditaGrid(grid, allOn)).toMatchObject({ base_state: 'Full' });
    expect(snappableOrieditaGrid(grid, { ...allOn, gridVisible: false })).toBeNull();
    expect(snappableOrieditaGrid(grid, { ...allOn, snapToGrid: false })).toBeNull();
  });
});

describe('Oriedita line-style helpers', () => {
  it('maps line colors to crease kinds for dash targeting', () => {
    expect(cpLineStyleColorKind('Red1')).toBe('mountain');
    expect(cpLineStyleColorKind('Blue2')).toBe('valley');
    expect(cpLineStyleColorKind('Black0')).toBe('edge');
    expect(cpLineStyleColorKind('Cyan3')).toBe('aux');
    expect(cpLineStyleColorKind('Purple8')).toBe('other');
  });

  it('separates the undecided crease from the spare palette colours', () => {
    // Both fell in `other` until the undecided crease needed a dash of its own,
    // and the spare colours must not follow it there.
    expect(cpLineStyleColorKind('None')).toBe('unassigned');
    for (const color of ['Orange4', 'Magenta5', 'Green6', 'Yellow7', 'Other9', 'Grey10']) {
      expect(cpLineStyleColorKind(color)).toBe('other');
    }
  });

  it('cycles through the five Oriedita line styles', () => {
    expect(advanceOristudioCpLineStyle('color')).toBe('black-white');
    expect(advanceOristudioCpLineStyle('black-white')).toBe('color-and-shape');
    expect(advanceOristudioCpLineStyle('color-and-shape')).toBe('black-one-dot');
    expect(advanceOristudioCpLineStyle('black-one-dot')).toBe('black-two-dot');
    expect(advanceOristudioCpLineStyle('black-two-dot')).toBe('color');
  });

  it('clamps line width and point size to Oriedita ranges', () => {
    expect(clampOristudioCpLineWidth(0)).toBe(1);
    expect(clampOristudioCpLineWidth(3.4)).toBe(3);
    expect(clampOristudioCpLineWidth(99)).toBe(8);
    expect(clampOristudioCpPointSize(-2)).toBe(0);
    expect(clampOristudioCpPointSize(4)).toBe(4);
    expect(clampOristudioCpPointSize(50)).toBe(10);
  });

  it('clamps a fine line width to the nearest quarter, from a quarter to 8', () => {
    expect(clampOristudioCpFineLineWidth(0)).toBe(0.25);
    expect(clampOristudioCpFineLineWidth(0.6)).toBe(0.5);
    expect(clampOristudioCpFineLineWidth(1.3)).toBe(1.25);
    expect(clampOristudioCpFineLineWidth(99)).toBe(8);
    expect(clampOristudioCpFineLineWidth(Number.NaN)).toBe(1);
  });

  it('draws aux lines at three quarters of Line width until someone sets them', () => {
    expect(resolveOristudioCpAuxLineWidth(null, 1)).toBe(0.75);
    expect(resolveOristudioCpAuxLineWidth(null, 2)).toBe(1.5);
    // To the nearest quarter: 3 × 0.75 = 2.25 exactly, 5 × 0.75 = 3.75.
    expect(resolveOristudioCpAuxLineWidth(null, 5)).toBe(3.75);
    // Set, it holds whatever Line width does.
    expect(resolveOristudioCpAuxLineWidth(0.5, 1)).toBe(0.5);
    expect(resolveOristudioCpAuxLineWidth(0.5, 4)).toBe(0.5);
    expect(resolveOristudioCpAuxLineWidth(2, 1)).toBe(2);
  });
});

describe('viewport-following (infinite) grid generation', () => {
  const visibleGrid = visibleOrieditaGridMetadata(document.crease_pattern.grid);

  it('tracks the visible region so the grid extends past the paper as it grows', () => {
    // A region larger than the paper (which spans [-200, 200]) must produce grid
    // lines well outside the paper, unlike a fixed paper-bounded grid.
    const wide = orieditaGridLinesForModelBounds(
      { minX: -1000, minY: -1000, maxX: 1000, maxY: 1000, spanX: 2000, spanY: 2000 },
      visibleGrid
    );
    const maxCoordinate = Math.max(
      ...wide.flatMap((line) => [line.a.x, line.a.y, line.b.x, line.b.y])
    );
    const minCoordinate = Math.min(
      ...wide.flatMap((line) => [line.a.x, line.a.y, line.b.x, line.b.y])
    );
    expect(maxCoordinate).toBeGreaterThan(400);
    expect(minCoordinate).toBeLessThan(-400);

    // A smaller visible region generates a grid confined to that region, proving
    // the extent follows the viewport rather than a fixed world.
    const narrow = orieditaGridLinesForModelBounds(
      { minX: -50, minY: -50, maxX: 50, maxY: 50, spanX: 100, spanY: 100 },
      visibleGrid
    );
    const narrowMax = Math.max(
      ...narrow.flatMap((line) => [line.a.x, line.a.y, line.b.x, line.b.y])
    );
    expect(narrowMax).toBeLessThan(400);
    expect(wide.length).toBeGreaterThan(narrow.length);
  });

  it('caps line count for very large visible regions like Oriedita', () => {
    const huge = orieditaGridLinesForModelBounds(
      { minX: -100000, minY: -100000, maxX: 100000, maxY: 100000, spanX: 200000, spanY: 200000 },
      visibleGrid
    );
    expect(huge.length).toBeGreaterThan(0);
    expect(huge.length).toBeLessThan(1000);
  });

  it('pads viewport corners into a model region by the requested margin', () => {
    const bounds = expandedModelBoundsFromPoints(
      [
        { x: 0, y: 0 },
        { x: 100, y: 0 },
        { x: 0, y: 40 },
        { x: 100, y: 40 },
      ],
      0.5
    );
    expect(bounds.minX).toBeCloseTo(-50);
    expect(bounds.maxX).toBeCloseTo(150);
    expect(bounds.minY).toBeCloseTo(-20);
    expect(bounds.maxY).toBeCloseTo(60);
    expect(bounds.spanX).toBeCloseTo(200);
    expect(bounds.spanY).toBeCloseTo(80);
  });
});

describe('nearestCpJunctionTarget', () => {
  const segment = (
    ax: number,
    ay: number,
    bx: number,
    by: number
  ): OristudioCpDocumentSnapshot['crease_pattern']['line_segments'][number] => ({
    a: { x: ax, y: ay },
    b: { x: bx, y: by },
    active: 'Inactive0',
    color: 'Red1',
    selected: 0,
    customized: 0,
    customized_color: { red: 0, green: 0, blue: 0 },
  });

  const patternOf = (
    segments: OristudioCpDocumentSnapshot['crease_pattern']['line_segments']
  ): OristudioCpDocumentSnapshot => ({
    ...document,
    crease_pattern: {
      ...document.crease_pattern,
      line_segments: segments,
      points: [],
      grid: { ...document.crease_pattern.grid, base_state: 'Hidden' },
    },
  });

  const options = {
    gridVisible: false,
    snapToGrid: false,
    snapToVertices: true,
    snapToLines: false,
  };

  /**
   * The dominant repair, and the whole reason this function exists: nothing is
   * *at* a crossing, so every existing snap target misses it and the insert lands
   * on one crease instead of the junction.
   */
  it('finds the point two crossing creases pass through', () => {
    const crossing = patternOf([segment(-10, 0, 10, 0), segment(0, -10, 0, 10)]);

    expect(
      nearestCpJunctionTarget(crossing, { x: 1.5, y: 1.5 }, ORIEDITA_PAPER_BOUNDS, options, 4)
    ).toMatchObject({ kind: 'crossing', point: { x: 0, y: 0 } });

    expect(
      nearestOrieditaDrawPointTarget(
        crossing,
        { x: 1.5, y: 1.5 },
        ORIEDITA_PAPER_BOUNDS,
        options,
        4
      )
    ).toBeNull();
  });

  it('reports which two creases cross, so the answer is checkable', () => {
    const crossing = patternOf([segment(-10, 0, 10, 0), segment(0, -10, 0, 10)]);

    expect(
      nearestCpJunctionTarget(crossing, { x: 0.2, y: 0.2 }, ORIEDITA_PAPER_BOUNDS, options, 4)
        ?.label
    ).toBe('line 1 x line 2');
  });

  /**
   * Crossings join the vertex class rather than outranking it. A vertex a hair
   * away must not be shouldered aside by a crossing further off, or clicking a
   * junction that already exists would move the pick somewhere else.
   */
  it('prefers a nearer existing vertex to a further crossing', () => {
    const both = patternOf([
      segment(-10, 0, 10, 0),
      segment(0, -10, 0, 10),
      // Endpoint at (3, 0.2): closer to the cursor below than the crossing is.
      segment(3, 0.2, 3, 10),
    ]);

    expect(
      nearestCpJunctionTarget(both, { x: 3, y: 0.3 }, ORIEDITA_PAPER_BOUNDS, options, 4)
    ).toMatchObject({ kind: 'vertex', point: { x: 3, y: 0.2 } });
  });

  it('prefers the nearer of two crossings', () => {
    const two = patternOf([segment(-10, 0, 10, 0), segment(0, -10, 0, 10), segment(4, -10, 4, 10)]);

    expect(
      nearestCpJunctionTarget(two, { x: 3.4, y: 0 }, ORIEDITA_PAPER_BOUNDS, options, 4)
    ).toMatchObject({ kind: 'crossing', point: { x: 4, y: 0 } });
  });

  /**
   * A T is not a crossing: the meeting point is already an endpoint, so the
   * vertex snap owns it and reporting it twice would only make the two answers
   * race. The kernel agrees — it refuses to split within tolerance of an end.
   */
  it('does not call a touch at an endpoint a crossing', () => {
    const tee = patternOf([segment(-10, 0, 10, 0), segment(0, 0, 0, 10)]);

    expect(
      nearestCpJunctionTarget(tee, { x: 0.4, y: 0.4 }, ORIEDITA_PAPER_BOUNDS, options, 4)
    ).toMatchObject({ kind: 'vertex', point: { x: 0, y: 0 } });
  });

  /**
   * Real files are full of these: an end computed onto another line lands a
   * rounding to one side of it. The vertex is there, and it is what was hit.
   */
  it('calls an end that rounding carried past the other line that end', () => {
    const tee = patternOf([segment(-10, 0, 10, 0), segment(0, -1e-12, 0, 10)]);

    expect(
      nearestCpJunctionTarget(tee, { x: 0.4, y: 0.4 }, ORIEDITA_PAPER_BOUNDS, options, 4)
    ).toMatchObject({ kind: 'vertex', point: { x: 0, y: -1e-12 } });
  });

  /**
   * A crease traced along an aux line, or a line drawn twice. Rounding sets the
   * two a hair apart, to cross in the middle of nowhere.
   */
  it('sees no crossing between two lines that lie along each other', () => {
    const traced = patternOf([segment(-20, 0, 20, 0), segment(-10, 1e-12, 10, -1e-12)]);

    expect(
      nearestCpJunctionTarget(traced, { x: 0, y: 0.5 }, ORIEDITA_PAPER_BOUNDS, options, 4)
    ).toBeNull();
  });

  it('ignores parallel creases and creases that do not reach each other', () => {
    const apart = patternOf([
      segment(-10, 0, 10, 0),
      segment(-10, 1, 10, 1),
      segment(2, 40, 8, 40),
    ]);

    expect(
      nearestCpJunctionTarget(apart, { x: 0, y: 0.5 }, ORIEDITA_PAPER_BOUNDS, options, 4)
    ).toBeNull();
  });

  /** Out of reach is out of reach; the radius is not widened for crossings. */
  it('offers no crossing beyond the point-snap reach', () => {
    const crossing = patternOf([segment(-10, 0, 10, 0), segment(0, -10, 0, 10)]);

    expect(
      nearestCpJunctionTarget(crossing, { x: 6, y: 6 }, ORIEDITA_PAPER_BOUNDS, options, 1)
    ).toBeNull();
  });

  it('stays quiet when the user has turned vertex snapping off', () => {
    const crossing = patternOf([segment(-10, 0, 10, 0), segment(0, -10, 0, 10)]);

    expect(
      nearestCpJunctionTarget(
        crossing,
        { x: 1, y: 1 },
        ORIEDITA_PAPER_BOUNDS,
        { ...options, snapToVertices: false },
        4
      )
    ).toBeNull();
  });
});

describe('snapping near the cursor', () => {
  type Segment = OristudioCpDocumentSnapshot['crease_pattern']['line_segments'][number];
  type Target = NonNullable<ReturnType<typeof nearestCpSnapTarget>>;
  type Options = Parameters<typeof nearestCpSnapTarget>[3];

  const corners = [
    { point: { x: ORIEDITA_PAPER_MIN, y: ORIEDITA_PAPER_MIN }, label: 'paper top left' },
    { point: { x: ORIEDITA_PAPER_MAX, y: ORIEDITA_PAPER_MIN }, label: 'paper top right' },
    { point: { x: ORIEDITA_PAPER_MIN, y: ORIEDITA_PAPER_MAX }, label: 'paper bottom left' },
    { point: { x: ORIEDITA_PAPER_MAX, y: ORIEDITA_PAPER_MAX }, label: 'paper bottom right' },
  ];

  function nearestOn(segment: Segment, point: Point): Point {
    const dx = segment.b.x - segment.a.x;
    const dy = segment.b.y - segment.a.y;
    const lengthSquared = dx * dx + dy * dy;
    if (lengthSquared === 0) return segment.a;
    const t = Math.max(
      0,
      Math.min(1, ((point.x - segment.a.x) * dx + (point.y - segment.a.y) * dy) / lengthSquared)
    );
    return { x: segment.a.x + dx * t, y: segment.a.y + dy * t };
  }

  /** How far `p` is off the line, to its left or (negative) its right. */
  function offLine(p: Point, { a, b }: Segment): number {
    const run = { x: b.x - a.x, y: b.y - a.y };
    return (run.x * (p.y - a.y) - run.y * (p.x - a.x)) / Math.hypot(run.x, run.y);
  }

  /** Where the two cross: each ends on both sides of the other, by more than the weld distance. */
  function crossingOf(first: Segment, second: Segment): Point | null {
    const spans = (line: Segment, other: Segment) => {
      const [a, b] = [offLine(line.a, other), offLine(line.b, other)];
      return Math.min(a, b) < -2.5e-4 && Math.max(a, b) > 2.5e-4;
    };
    if (!spans(first, second) || !spans(second, first)) return null;
    const r = { x: first.b.x - first.a.x, y: first.b.y - first.a.y };
    const s = { x: second.b.x - second.a.x, y: second.b.y - second.a.y };
    const offset = { x: second.a.x - first.a.x, y: second.a.y - first.a.y };
    const t = (offset.x * s.y - offset.y * s.x) / (r.x * s.y - r.y * s.x);
    return { x: first.a.x + r.x * t, y: first.a.y + r.y * t };
  }

  /**
   * Snapping as it was written before the index, kept as the reference: every
   * candidate in document order, the nearest within its reach kept, and a later
   * one replacing it only when strictly nearer.
   */
  function walk(
    doc: OristudioCpDocumentSnapshot,
    point: Point,
    options: Options,
    maxDistance: number,
    tool: 'snap' | 'draw point'
  ): Target | null {
    const pointReach = maxDistance * POINT_SNAP_DISTANCE_MULTIPLIER;
    // `best` lives in an object so that TypeScript sees `consider` change it.
    const found: { best: Target | null } = { best: null };
    // The label is built only for a new best, which changes nothing it decides.
    const consider = (
      candidate: Point,
      kind: Target['kind'],
      label: () => string,
      reach: number
    ) => {
      const distance = Math.hypot(candidate.x - point.x, candidate.y - point.y);
      if (!(distance <= reach)) return;
      if (found.best && !(distance < found.best.distance)) return;
      found.best = { point: candidate, kind, label: label(), distance };
    };
    if (options.snapToVertices) {
      doc.crease_pattern.line_segments.forEach((segment, i) => {
        consider(segment.a, 'vertex', () => `line ${i + 1} start`, pointReach);
        consider(segment.b, 'vertex', () => `line ${i + 1} end`, pointReach);
      });
      doc.crease_pattern.points.forEach((candidate, i) => {
        consider(candidate, 'point', () => `point ${i + 1}`, pointReach);
      });
      if (tool === 'draw point') {
        doc.crease_pattern.circles.forEach((circle, i) => {
          const center = { x: circle.x, y: circle.y };
          consider(center, 'point', () => `circle ${i + 1} center`, pointReach);
        });
      }
      for (const corner of corners)
        consider(corner.point, 'vertex', () => corner.label, pointReach);
    }
    if (tool === 'snap' && options.snapToLines) {
      doc.crease_pattern.line_segments.forEach((segment, i) => {
        consider(nearestOn(segment, point), 'line', () => `line ${i + 1}`, maxDistance);
      });
    }
    const grid = snappableOrieditaGrid(doc.crease_pattern.grid, options);
    const gridPoint = grid ? closestOrieditaGridPoint(point, grid) : null;
    if (gridPoint) consider(gridPoint, 'grid', () => 'grid', maxDistance);
    return found.best;
  }

  function walkJunction(
    doc: OristudioCpDocumentSnapshot,
    point: Point,
    options: Options,
    maxDistance: number
  ): Target | null {
    const best = walk(doc, point, options, maxDistance, 'draw point');
    if (!options.snapToVertices) return best;
    const reach = maxDistance * POINT_SNAP_DISTANCE_MULTIPLIER;
    const near = doc.crease_pattern.line_segments
      .map((segment, index) => ({ segment, index }))
      .filter(({ segment }) => {
        const q = nearestOn(segment, point);
        return Math.hypot(q.x - point.x, q.y - point.y) <= reach;
      });
    let crossing = best;
    for (let i = 0; i < near.length; i++) {
      for (let j = i + 1; j < near.length; j++) {
        const at = crossingOf(near[i].segment, near[j].segment);
        if (!at) continue;
        const distance = Math.hypot(at.x - point.x, at.y - point.y);
        if (distance > reach) continue;
        if (!crossing || distance < crossing.distance) {
          const label = `line ${near[i].index + 1} x line ${near[j].index + 1}`;
          crossing = { point: at, kind: 'crossing', label, distance };
        }
      }
    }
    return crossing;
  }

  function random(seed: number): () => number {
    let state = seed >>> 0 || 1;
    return () => {
      state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
      return state / 2 ** 32;
    };
  }

  const line = (a: Point, b: Point): Segment => ({
    a,
    b,
    active: 'Inactive0',
    color: 'Red1',
    selected: 0,
    customized: 0,
    customized_color: { red: 0, green: 0, blue: 0 },
  });

  /**
   * Lines whose ends mostly sit on a coarse lattice, so many share a vertex and
   * distances tie exactly, with duplicates, lines of no length, lines that span
   * the paper, ends that are not numbers, bare points and circles.
   */
  function pattern(seed: number, count: number): OristudioCpDocumentSnapshot {
    const next = random(seed);
    const onLattice = (value: number, step: number) => Math.round(value / step) * step;
    const anywhere = (): Point => {
      const roll = next();
      if (roll < 0.6)
        return { x: onLattice(next() * 400 - 200, 10), y: onLattice(next() * 400 - 200, 10) };
      if (roll < 0.98) return { x: next() * 400 - 200, y: next() * 400 - 200 };
      return { x: Number.NaN, y: next() };
    };
    const segments: Segment[] = [];
    for (let i = 0; i < count; i++) {
      const a = anywhere();
      const roll = next();
      const b =
        roll < 0.05
          ? { ...a }
          : roll < 0.6
            ? {
                x: onLattice(a.x + (next() - 0.5) * 60, 10),
                y: onLattice(a.y + (next() - 0.5) * 60, 10),
              }
            : roll < 0.93
              ? { x: a.x + (next() - 0.5) * 30, y: a.y + (next() - 0.5) * 30 }
              : anywhere();
      segments.push(line(a, b));
      if (next() < 0.03) segments.push(line({ ...a }, { ...b }));
    }
    const points = Array.from({ length: 12 }, anywhere);
    const circles = Array.from({ length: 6 }, () => ({
      ...anywhere(),
      r: 5,
      color: 'Red1',
      customized: 0,
      customized_color: { red: 0, green: 0, blue: 0 },
    }));
    return {
      ...document,
      crease_pattern: { ...document.crease_pattern, line_segments: segments, points, circles },
    };
  }

  /** At line ends, at exactly a reach from them, on lines, and anywhere. */
  function cursors(seed: number, doc: OristudioCpDocumentSnapshot, maxDistance: number): Point[] {
    const next = random(seed);
    const segments = doc.crease_pattern.line_segments;
    const reach = maxDistance * POINT_SNAP_DISTANCE_MULTIPLIER;
    const found: Point[] = [];
    for (let i = 0; i < 96; i++) {
      const { a, b } = segments[Math.floor(next() * segments.length)];
      const t = next();
      switch (i % 6) {
        case 0:
          found.push({ x: a.x, y: a.y });
          break;
        case 1:
          found.push({ x: b.x + reach, y: b.y });
          break;
        case 2:
          found.push({ x: a.x - maxDistance, y: a.y + maxDistance });
          break;
        case 3:
          found.push({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t + maxDistance * next() });
          break;
        case 4:
          found.push({ x: onGrid(a.x + next() * 3), y: onGrid(a.y - next() * 3) });
          break;
        default:
          found.push({ x: next() * 440 - 220, y: next() * 440 - 220 });
      }
    }
    return found;
  }

  const onGrid = (value: number) => Math.round(value * 4) / 4;

  const OPTIONS: Options[] = [
    { gridVisible: true, snapToGrid: true, snapToVertices: true, snapToLines: true },
    { gridVisible: false, snapToGrid: false, snapToVertices: true, snapToLines: true },
    { gridVisible: true, snapToGrid: true, snapToVertices: false, snapToLines: true },
  ];

  /** What each answer is, field by field; and the same object when it is the document's own. */
  function differs(
    actual: Target | null,
    expected: Target | null,
    own: ReadonlySet<Point>
  ): boolean {
    if (!actual || !expected) return actual !== expected;
    if (own.has(expected.point) && actual.point !== expected.point) return true;
    return !(
      actual.kind === expected.kind &&
      actual.label === expected.label &&
      Object.is(actual.distance, expected.distance) &&
      Object.is(actual.point.x, expected.point.x) &&
      Object.is(actual.point.y, expected.point.y)
    );
  }

  it('answers exactly what walking every line answers', () => {
    const mismatches: unknown[] = [];
    let compared = 0;
    for (const [seed, count] of [
      [1, 40],
      [2, 300],
      [3, 1200],
      [4, 2400],
    ]) {
      const doc = pattern(seed, count);
      const own = new Set<Point>([
        ...doc.crease_pattern.line_segments.flatMap((segment) => [segment.a, segment.b]),
        ...doc.crease_pattern.points,
      ]);
      for (const maxDistance of [0, 0.5, 2.5, 12]) {
        for (const cursor of cursors(seed * 10 + maxDistance, doc, maxDistance)) {
          for (const options of OPTIONS) {
            const answers: [string, Target | null, Target | null][] = [
              [
                'snap',
                nearestCpSnapTarget(doc, cursor, ORIEDITA_PAPER_BOUNDS, options, maxDistance),
                walk(doc, cursor, options, maxDistance, 'snap'),
              ],
              [
                'draw point',
                nearestOrieditaDrawPointTarget(
                  doc,
                  cursor,
                  ORIEDITA_PAPER_BOUNDS,
                  options,
                  maxDistance
                ),
                walk(doc, cursor, options, maxDistance, 'draw point'),
              ],
              [
                'junction',
                nearestCpJunctionTarget(doc, cursor, ORIEDITA_PAPER_BOUNDS, options, maxDistance),
                walkJunction(doc, cursor, options, maxDistance),
              ],
            ];
            for (const [tool, actual, expected] of answers) {
              compared++;
              if (differs(actual, expected, own)) {
                mismatches.push({ seed, tool, cursor, maxDistance, options, actual, expected });
              }
            }
          }
        }
      }
    }
    expect(mismatches.slice(0, 3)).toEqual([]);
    expect(compared).toBe(4 * 4 * 96 * OPTIONS.length * 3);
  });

  it('snaps a dragged selection by each distinct anchor once, as asking every anchor does', () => {
    const doc = pattern(6, 800);
    const segments = doc.crease_pattern.line_segments;
    const next = random(17);
    const options = {
      gridVisible: true,
      snapToGrid: true,
      snapToVertices: true,
      snapToLines: true,
    };
    for (let round = 0; round < 40; round++) {
      // Anchors that repeat, as shared line ends do, including 0 beside -0 and
      // coordinates that are not numbers.
      const anchors: Point[] = [];
      for (let i = 0; i < 30; i++) {
        const roll = next();
        if (roll < 0.4 && anchors.length > 0) {
          anchors.push({ ...anchors[Math.floor(next() * anchors.length)] });
        } else if (roll < 0.45) {
          anchors.push(next() < 0.5 ? { x: -0, y: 0 } : { x: 0, y: -0 });
        } else if (roll < 0.48) {
          anchors.push({ x: Number.NaN, y: 3 });
        } else {
          const { a } = segments[Math.floor(next() * segments.length)];
          anchors.push({ x: a.x + (next() - 0.5) * 4, y: a.y + (next() - 0.5) * 4 });
        }
      }
      for (const maxDistance of [0.5, 3]) {
        let expected: { target: Target; anchor: Point } | null = null;
        for (const anchor of anchors) {
          const target = nearestCpSnapTarget(
            doc,
            anchor,
            ORIEDITA_PAPER_BOUNDS,
            options,
            maxDistance
          );
          if (target && (!expected || target.distance < expected.target.distance)) {
            expected = { target, anchor };
          }
        }
        const actual = nearestCpSnapTargetOfAnchors(
          doc,
          anchors,
          ORIEDITA_PAPER_BOUNDS,
          options,
          maxDistance
        );
        expect(actual?.anchor).toBe(expected?.anchor);
        expect(actual?.target).toEqual(expected?.target);
      }
    }
  });

  it('takes the first line listed when two lie equally near', () => {
    // Three creases through one vertex, and the same crease twice: every tie is
    // settled by the lower line number, as walking them in order does.
    const shared = { x: 20, y: 20 };
    const doc = pattern(5, 600);
    const segments = [
      ...doc.crease_pattern.line_segments,
      line({ x: 20, y: 20 }, { x: 40, y: 20 }),
      line(shared, { x: 20, y: 40 }),
      line({ x: 0, y: 20 }, shared),
      line({ x: 15, y: 25 }, { x: 25, y: 25 }),
      line({ x: 15, y: 25 }, { x: 25, y: 25 }),
    ];
    const tied = { ...doc, crease_pattern: { ...doc.crease_pattern, line_segments: segments } };
    const options = {
      gridVisible: false,
      snapToGrid: false,
      snapToVertices: true,
      snapToLines: true,
    };
    for (const cursor of [
      { x: 20, y: 20 },
      { x: 20.5, y: 20 },
      { x: 20, y: 24 },
      { x: 18, y: 25.5 },
    ]) {
      for (const maxDistance of [1, 2, 4]) {
        expect(
          nearestCpSnapTarget(tied, cursor, ORIEDITA_PAPER_BOUNDS, options, maxDistance)
        ).toEqual(walk(tied, cursor, options, maxDistance, 'snap'));
        expect(
          nearestCpJunctionTarget(tied, cursor, ORIEDITA_PAPER_BOUNDS, options, maxDistance)
        ).toEqual(walkJunction(tied, cursor, options, maxDistance));
      }
    }
  });
});
