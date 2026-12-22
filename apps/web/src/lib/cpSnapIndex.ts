import type { OristudioCpLineSegment } from '../engine/oristudioCpTypes';

/**
 * Where a crease pattern's line ends and lines are, so that snapping looks only
 * near the cursor.
 *
 * Snapping asks on every pointer move which line end, or which point on a line,
 * is nearest the cursor within a reach. Walking every line answers that in time
 * linear in the pattern: 9–11 ms a move on a 144k-line pattern, more than a frame
 * on its own. This index answers it from the few cells of a uniform grid that
 * the reach covers.
 *
 * It only narrows the search. A query visits every line end (or line) the reach
 * could touch, and some it cannot; the caller measures each one exactly as the
 * walk does and breaks a tie the way the walk does, by the lower index. So the
 * snap is the walk's snap by construction, and `creasePatternViewport.test.ts`
 * holds the two to that over random patterns.
 *
 * # Why nothing within reach is missed
 *
 * A line end within `reach` of the cursor is within `reach` of it along each
 * axis (`Math.hypot` is never less than either of its arguments), so its cell is
 * among the cells the reach covers. The point of a line nearest the cursor lies
 * in the line's bounding box, and a line is entered in every cell its box covers
 * (or, when that would make the grid too large, visited by every query). Both
 * distances are computed in floating point, so a cell border can be off by a
 * rounding: a query takes one more ring of cells on every side, and cells are
 * kept many orders of magnitude wider than a rounding at the coordinates
 * involved. For a pattern or query where that cannot be promised, such as a
 * cursor or reach that is not finite, a query visits everything, which is the
 * walk.
 *
 * An index is cached per `line_segments` array. A document snapshot is never
 * changed in place, since an edit makes a new one, so an array cannot change
 * under its index.
 */
export interface CpSnapIndex {
  /**
   * Calls `visit` once for every line end that may lie within `reach` of
   * (`x`, `y`), in no particular order. An end is numbered `2 × line + 0` for
   * the line's `a` and `+ 1` for its `b`, which is the order the walk meets them.
   */
  forEachEndNear(x: number, y: number, reach: number, visit: (end: number) => void): void;
  /**
   * Calls `visit` once for every line (by index) whose nearest point to
   * (`x`, `y`) may lie within `reach`, in no particular order. Not re-entrant:
   * `visit` must not query this index.
   */
  forEachLineNear(x: number, y: number, reach: number, visit: (line: number) => void): void;
}

export interface CpSnapIndexTuning {
  /** How many line ends a cell holds on average. */
  endsPerCell: number;
  /**
   * How many (line, cell) entries the lines' grid may hold. Lines are entered in
   * every cell their box covers, those covering the fewest cells first, while
   * this lasts; the rest are visited by every query. Absent: 8 a line, and at
   * least 65,536. Real patterns need about 2.5 a line.
   */
  maxLineEntries?: number;
}

export const DEFAULT_CP_SNAP_INDEX_TUNING: CpSnapIndexTuning = { endsPerCell: 4 };

/** The most cells a grid has, whatever the pattern. */
const MAX_CELLS = 1 << 22;
/** A line whose box covers more cells than this is always visited by every query. */
const MAX_LINE_CELLS = 4096;
/**
 * Past this magnitude a coordinate is not gridded: the pattern is walked
 * instead.
 */
const MAX_COORDINATE = 2 ** 40;
/**
 * How many times wider a cell is than the largest coordinate it is compared
 * with, at the least: a rounding there is 2⁻⁵³ of that coordinate, so a cell
 * border is never more than a rounding's width from where exact arithmetic would
 * put it.
 */
const MIN_CELL_FRACTION = 2 ** -30;

const cache = new WeakMap<readonly OristudioCpLineSegment[], CpSnapIndex>();

/** The index for these lines, built the first time it is asked for. */
export function cpSnapIndexFor(segments: readonly OristudioCpLineSegment[]): CpSnapIndex {
  let index = cache.get(segments);
  if (!index) {
    index = buildCpSnapIndex(segments);
    cache.set(segments, index);
  }
  return index;
}

/** A fresh index over these lines; {@link cpSnapIndexFor} is the cached one. */
export function buildCpSnapIndex(
  segments: readonly OristudioCpLineSegment[],
  tuning: CpSnapIndexTuning = DEFAULT_CP_SNAP_INDEX_TUNING
): CpSnapIndex {
  const layout = gridLayout(segments, tuning.endsPerCell);
  if (!layout) return walkEverything(segments.length);
  const maxLineEntries = tuning.maxLineEntries ?? Math.max(8 * segments.length, 1 << 16);
  // Each half is built the first time it is asked for: most tools only ever
  // snap to ends.
  let ends: Grid | null = null;
  let lines: Grid | null = null;
  return {
    forEachEndNear(x, y, reach, visit) {
      ends ??= buildEndGrid(segments, layout);
      ends.forEachNear(x, y, reach, visit);
    },
    forEachLineNear(x, y, reach, visit) {
      lines ??= buildLineGrid(segments, layout, maxLineEntries);
      lines.forEachNear(x, y, reach, visit);
    },
  };
}

/** The index of a pattern that is not gridded: every query visits everything. */
function walkEverything(lineCount: number): CpSnapIndex {
  return {
    forEachEndNear(_x, _y, _reach, visit) {
      for (let end = 0; end < lineCount * 2; end++) visit(end);
    },
    forEachLineNear(_x, _y, _reach, visit) {
      for (let line = 0; line < lineCount; line++) visit(line);
    },
  };
}

interface GridLayout {
  minX: number;
  minY: number;
  cell: number;
  columns: number;
  rows: number;
}

function isGriddable(point: { x: number; y: number }): boolean {
  return Number.isFinite(point.x) && Number.isFinite(point.y);
}

/**
 * The grid over the pattern's finite line ends, or null when it should be
 * walked: no finite ends, or a coordinate too large to grid safely.
 *
 * A line end that is not finite is never within a finite reach of a finite
 * cursor, and a line with one never has a distance to it at all (its nearest
 * point is not a number), so neither is entered in a cell.
 */
function gridLayout(
  segments: readonly OristudioCpLineSegment[],
  endsPerCell: number
): GridLayout | null {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  let gridded = 0;
  for (const segment of segments) {
    for (const point of [segment.a, segment.b]) {
      if (!isGriddable(point)) continue;
      if (Math.abs(point.x) > MAX_COORDINATE || Math.abs(point.y) > MAX_COORDINATE) return null;
      if (point.x < minX) minX = point.x;
      if (point.x > maxX) maxX = point.x;
      if (point.y < minY) minY = point.y;
      if (point.y > maxY) maxY = point.y;
      gridded++;
    }
  }
  if (gridded === 0) return null;

  const spanX = maxX - minX;
  const spanY = maxY - minY;
  const magnitude = Math.max(1, Math.abs(minX), Math.abs(maxX), Math.abs(minY), Math.abs(maxY));
  const target = Math.min(MAX_CELLS, Math.max(1, Math.ceil(gridded / endsPerCell)));
  let cell = Math.sqrt((spanX * spanY) / target);
  // A pattern with no area (its ends on one line, or all at one point) is
  // gridded along its length.
  if (!(cell > 0)) cell = Math.max(spanX, spanY) / target;
  cell = Math.max(cell, magnitude * MIN_CELL_FRACTION);
  let columns = Math.floor(spanX / cell) + 1;
  let rows = Math.floor(spanY / cell) + 1;
  while (columns * rows > MAX_CELLS) {
    cell *= 2;
    columns = Math.floor(spanX / cell) + 1;
    rows = Math.floor(spanY / cell) + 1;
  }
  return { minX, minY, cell, columns, rows };
}

function columnOf(layout: GridLayout, x: number): number {
  return clampIndex(Math.floor((x - layout.minX) / layout.cell), layout.columns);
}

function rowOf(layout: GridLayout, y: number): number {
  return clampIndex(Math.floor((y - layout.minY) / layout.cell), layout.rows);
}

function clampIndex(value: number, count: number): number {
  if (!(value > 0)) return 0;
  return value < count - 1 ? value : count - 1;
}

/** The cells a query visits, in columns and rows, ends included. */
interface CellWindow {
  firstColumn: number;
  lastColumn: number;
  firstRow: number;
  lastRow: number;
}

/**
 * The cells the reach covers and one more ring on every side, or null when the
 * query should visit everything instead: a cursor or reach that is not finite
 * or is too large beside a cell to locate safely, or a window over every cell.
 */
function cellWindow(layout: GridLayout, x: number, y: number, reach: number): CellWindow | null {
  const scale = Math.max(Math.abs(x), Math.abs(y), reach);
  if (!(reach >= 0) || !(scale * MIN_CELL_FRACTION <= layout.cell)) return null;
  const window = {
    firstColumn: Math.max(0, columnOf(layout, x - reach) - 1),
    lastColumn: Math.min(layout.columns - 1, columnOf(layout, x + reach) + 1),
    firstRow: Math.max(0, rowOf(layout, y - reach) - 1),
    lastRow: Math.min(layout.rows - 1, rowOf(layout, y + reach) + 1),
  };
  const cells =
    (window.lastColumn - window.firstColumn + 1) * (window.lastRow - window.firstRow + 1);
  return cells >= layout.columns * layout.rows ? null : window;
}

interface Grid {
  forEachNear(x: number, y: number, reach: number, visit: (item: number) => void): void;
}

/**
 * Items listed per cell, cells in column-major order: cell `c` holds
 * `items[start[c] .. start[c + 1]]`, so a column's run of rows is one stretch.
 */
interface CellLists {
  start: Uint32Array;
  items: Uint32Array;
}

function forEachInWindow(
  lists: CellLists,
  layout: GridLayout,
  window: CellWindow,
  visit: (item: number) => void
): void {
  const { start, items } = lists;
  for (let column = window.firstColumn; column <= window.lastColumn; column++) {
    const first = column * layout.rows + window.firstRow;
    const last = column * layout.rows + window.lastRow;
    for (let k = start[first]; k < start[last + 1]; k++) visit(items[k]);
  }
}

function buildEndGrid(segments: readonly OristudioCpLineSegment[], layout: GridLayout): Grid {
  const endCount = segments.length * 2;
  const cellCount = layout.columns * layout.rows;
  const cellOfEnd = new Int32Array(endCount);
  const start = new Uint32Array(cellCount + 1);
  let gridded = 0;
  for (let end = 0; end < endCount; end++) {
    const segment = segments[end >> 1];
    const point = end & 1 ? segment.b : segment.a;
    if (!isGriddable(point)) {
      cellOfEnd[end] = -1;
      continue;
    }
    const cell = columnOf(layout, point.x) * layout.rows + rowOf(layout, point.y);
    cellOfEnd[end] = cell;
    start[cell + 1]++;
    gridded++;
  }
  for (let cell = 0; cell < cellCount; cell++) start[cell + 1] += start[cell];
  const items = new Uint32Array(gridded);
  const next = start.slice(0, cellCount);
  for (let end = 0; end < endCount; end++) {
    const cell = cellOfEnd[end];
    if (cell >= 0) items[next[cell]++] = end;
  }
  const lists: CellLists = { start, items };

  return {
    forEachNear(x, y, reach, visit) {
      const window = cellWindow(layout, x, y, reach);
      if (!window) {
        // Everything, as the walk: an end that is not finite included, since a
        // cursor or reach that is not finite is exactly when it could matter.
        for (let end = 0; end < endCount; end++) visit(end);
        return;
      }
      forEachInWindow(lists, layout, window, visit);
    },
  };
}

function buildLineGrid(
  segments: readonly OristudioCpLineSegment[],
  layout: GridLayout,
  maxEntries: number
): Grid {
  const lineCount = segments.length;
  const cellCount = layout.columns * layout.rows;
  // A line's box in cells: first and last column, first and last row.
  const box = new Int32Array(lineCount * 4);
  // How many cells the box covers, capped at one past the most a line may
  // take; zero for a line with an end that is not finite, which is in no cell
  // and never visited, since it can have no distance.
  const boxCells = new Uint32Array(lineCount);
  // Entries by box size: `spentOn[k]` is what entering every line whose box
  // covers k cells would take.
  const spentOn = new Float64Array(MAX_LINE_CELLS + 1);
  for (let line = 0; line < lineCount; line++) {
    const { a, b } = segments[line];
    if (!isGriddable(a) || !isGriddable(b)) continue;
    const firstColumn = columnOf(layout, Math.min(a.x, b.x));
    const lastColumn = columnOf(layout, Math.max(a.x, b.x));
    const firstRow = rowOf(layout, Math.min(a.y, b.y));
    const lastRow = rowOf(layout, Math.max(a.y, b.y));
    box[line * 4] = firstColumn;
    box[line * 4 + 1] = lastColumn;
    box[line * 4 + 2] = firstRow;
    box[line * 4 + 3] = lastRow;
    const cells = (lastColumn - firstColumn + 1) * (lastRow - firstRow + 1);
    boxCells[line] = Math.min(cells, MAX_LINE_CELLS + 1);
    if (cells <= MAX_LINE_CELLS) spentOn[cells] += cells;
  }
  // The largest box that is entered in its cells: every smaller one fits too.
  let largestEntered = 0;
  let spent = 0;
  for (let cells = 1; cells <= MAX_LINE_CELLS; cells++) {
    if (spent + spentOn[cells] > maxEntries) break;
    spent += spentOn[cells];
    largestEntered = cells;
  }

  const start = new Uint32Array(cellCount + 1);
  const long: number[] = [];
  for (let line = 0; line < lineCount; line++) {
    const cells = boxCells[line];
    if (cells === 0) continue;
    if (cells > largestEntered) {
      long.push(line);
      continue;
    }
    forEachBoxCell(box, line, layout.rows, (cell) => start[cell + 1]++);
  }
  for (let cell = 0; cell < cellCount; cell++) start[cell + 1] += start[cell];
  const items = new Uint32Array(start[cellCount]);
  const next = start.slice(0, cellCount);
  for (let line = 0; line < lineCount; line++) {
    const cells = boxCells[line];
    if (cells === 0 || cells > largestEntered) continue;
    forEachBoxCell(box, line, layout.rows, (cell) => {
      items[next[cell]++] = line;
    });
  }
  const lists: CellLists = { start, items };
  const longLines = Uint32Array.from(long);

  // A line in several of the visited cells is visited once: `seen[line]` holds
  // the number of the last query that visited it.
  const seen = new Uint32Array(lineCount);
  let query = 0;

  return {
    forEachNear(x, y, reach, visit) {
      const window = cellWindow(layout, x, y, reach);
      if (!window) {
        for (let line = 0; line < lineCount; line++) visit(line);
        return;
      }
      if (query === 0xffffffff) {
        seen.fill(0);
        query = 0;
      }
      query++;
      const thisQuery = query;
      for (const line of longLines) visit(line);
      forEachInWindow(lists, layout, window, (line) => {
        if (seen[line] === thisQuery) return;
        seen[line] = thisQuery;
        visit(line);
      });
    },
  };
}

function forEachBoxCell(
  box: Int32Array,
  line: number,
  rows: number,
  visit: (cell: number) => void
): void {
  for (let column = box[line * 4]; column <= box[line * 4 + 1]; column++) {
    for (let row = box[line * 4 + 2]; row <= box[line * 4 + 3]; row++) {
      visit(column * rows + row);
    }
  }
}
