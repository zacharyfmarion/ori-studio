import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  DEFAULT_DIAGRAM_STYLE,
  DEFAULT_PAGE_SETUP,
  PAGE_SETTINGS,
  STEPS_PER_PAGE_RANGE,
  type DiagramPageArrangement,
  type DiagramPageSetup,
} from '../document/diagramDocument';
import {
  FIT_RUN_BREAK,
  FOOTER_MM,
  HEADER_MM,
  FIT_SAME,
  FIT_ZOOM,
  flowShape,
  frameFit,
  GLYPH_CLEAR_MM,
  layoutDiagramPages,
  MARKS_FLOOR,
  overrunFit,
  pageGrid,
  PICTURE_HEIGHT_SHARE,
  pictureFit,
  pictureFloor,
  pictureOverrun,
  runLevels,
  scaleRuns,
  STEP_TEXT_LEADING_MM,
  STEP_TEXT_SIZE_MM,
  TURN_GUTTER_MM,
  TURN_STACK_CLEAR_MM,
  turnGlyphMm,
  type DiagramPagesLayout,
  type LayoutCell,
  type LayoutPage,
  type LayoutStep,
  type LayoutTurn,
  type LayoutZoom,
} from './diagramPageLayout';
import { enlargeArrowMm, enlargeArrowSizes } from '../zoom/enlargeArrow';
import { readFontMetrics, type FontMetrics } from '../fonts/fontMetrics';
import { curvePoint, curveStart, type Lane } from './flowLane';
import { estimateTextSetter } from './estimateTextSetter';
import { PACKED_TURN_GUTTER_MM, packingArea } from './flowPacking';
import { pastItsBox } from './pageOverflow.fixtures';
import { captionStartShift } from './captionMeasure';
import { fontTextSetter } from './fontTextSetter';
import { pageCapacity } from './pagePlan';
import { partBox } from './pagePlacement';
import { printPaper } from './printPaper';
import { emptyTitleBlockLook, type DiagramTitles, type TitleBlockLook } from './titleBlockColumn';

const SHORT = 'Fold in half.';
const LONG =
  'Fold the bottom edge up to the top edge, crease firmly, unfold, then fold both sides in to meet the centre line and turn the model over carefully.';

const NO_MARKS = { width: 0, height: 0 };
/** The diagram's title alone. */
const CRANE: DiagramTitles = { title: 'Crane' };
/** A new diagram's page setup with no title block: but for the block's own cases, these are the pages as drawn before it. */
const NO_BLOCK_SETUP: DiagramPageSetup = {
  ...DEFAULT_PAGE_SETUP,
  flowContinuation: 'spread',
  titleBlock: PAGE_SETTINGS.titleBlock.legacy,
};

function step(index: number, patch: Partial<LayoutStep> = {}): LayoutStep {
  return {
    id: `step-${index}`,
    text: SHORT,
    breakBefore: false,
    picture: {
      kind: 'paper',
      width: 400,
      height: 400,
      frame: { width: 400, height: 400 },
      marks: NO_MARKS,
    },
    turnsBefore: [],
    turnsAfter: [],
    ...patch,
  };
}

const steps = (count: number, patch: (index: number) => Partial<LayoutStep> = () => ({})) =>
  Array.from({ length: count }, (_, index) => step(index, patch(index)));

/** The pages under a setup: the grid unless it says, as these cases were written for (a new diagram's is the flow). */
function layout(list: LayoutStep[], setup: Partial<DiagramPageSetup> = {}, title = 'Crane') {
  return layoutDiagramPages(
    list,
    { ...NO_BLOCK_SETUP, layout: 'grid', ...setup },
    { title },
    estimateTextSetter
  );
}

const paper = (width: number, height: number = width): LayoutStep['picture'] => ({
  kind: 'paper',
  width,
  height,
  frame: { width, height },
  marks: NO_MARKS,
});
/** A picture `width` × `height` in its units, its marks reaching `marks` mm past that at their pt size. */
const marked = (
  width: number,
  height: number,
  marks: { width: number; height: number }
): LayoutStep['picture'] => ({
  kind: 'paper',
  width,
  height,
  frame: { width, height },
  marks,
});
const upload = (width: number, height: number): LayoutStep['picture'] => ({
  kind: 'fit',
  width,
  height,
  frame: { width, height },
  marks: NO_MARKS,
});

/** How near the lane comes to a point, mm: sampled finely along each of its curves. */
function laneDistance(lane: Lane, point: { x: number; y: number }): number {
  let nearest = Infinity;
  lane.curves.forEach((curve, index) => {
    const from = curveStart(lane, index);
    for (let n = 0; n <= 2000; n += 1) {
      const at = curvePoint(from, curve, n / 2000);
      nearest = Math.min(nearest, Math.hypot(at.x - point.x, at.y - point.y));
    }
  });
  return nearest;
}

/**
 * Where a glyph stands along the lane between two steps, by arc length (mm): from where the lane last leaves the
 * step before's picture, to where it first reaches the next's; and how far off the lane it stands. Sampled finely.
 */
function alongLane(lane: Lane, before: LayoutCell, next: LayoutCell, at: { x: number; y: number }) {
  const points: { x: number; y: number; s: number }[] = [{ ...lane.from, s: 0 }];
  lane.curves.forEach((curve, index) => {
    const from = curveStart(lane, index);
    for (let n = 1; n <= 2000; n += 1) {
      const point = curvePoint(from, curve, n / 2000);
      const last = points.at(-1)!;
      points.push({ ...point, s: last.s + Math.hypot(point.x - last.x, point.y - last.y) });
    }
  });
  const nearest = (p: { x: number; y: number }, from: number, to: number) => {
    let best = from;
    for (let i = from; i <= to; i += 1) {
      if (
        Math.hypot(points[i]!.x - p.x, points[i]!.y - p.y) <
        Math.hypot(points[best]!.x - p.x, points[best]!.y - p.y)
      )
        best = i;
    }
    return best;
  };
  const centre = (cell: LayoutCell) => ({
    x: cell.pictureMm.x + cell.pictureMm.size / 2,
    y: cell.drawMm.y + cell.drawMm.h / 2,
  });
  const inside = (
    p: { x: number; y: number },
    box: { x: number; y: number; w: number; h: number }
  ) => p.x >= box.x && p.x <= box.x + box.w && p.y >= box.y && p.y <= box.y + box.h;
  const a = nearest(centre(before), 0, points.length - 1);
  const b = nearest(centre(next), a, points.length - 1);
  let reach = b;
  for (let i = a; i <= b; i += 1) {
    if (inside(points[i]!, partBox(next, 'picture'))) {
      reach = i;
      break;
    }
  }
  let leave = a;
  for (let i = reach; i >= a; i -= 1) {
    if (inside(points[i]!, partBox(before, 'picture'))) {
      leave = i;
      break;
    }
  }
  const g = nearest(at, a, b);
  const half = (points[leave]!.s + points[reach]!.s) / 2;
  // The way the lane heads there, across the page: its tangent's x, from the points either side.
  const [p, q] = [points[Math.max(0, g - 20)]!, points[Math.min(points.length - 1, g + 20)]!];
  return {
    fromBefore: points[g]!.s - points[leave]!.s,
    toNext: points[reach]!.s - points[g]!.s,
    offLane: Math.hypot(points[g]!.x - at.x, points[g]!.y - at.y),
    midway: points.find((point) => point.s >= half)!,
    stretch: points.slice(leave, reach + 1),
    s: points[g]!.s,
    across: (q.x - p.x) / Math.hypot(q.x - p.x, q.y - p.y),
  };
}

/** Where a cell draws its picture, at its scale, centred in its room. */
function drawnOf(cell: LayoutCell, picture: LayoutStep['picture']) {
  const scale = cell.mmPerUnit ?? cell.frameMm;
  if (!picture || scale === null) return null;
  const w = picture.width * scale;
  const h = picture.height * scale;
  return {
    x: cell.drawMm.x + (cell.drawMm.w - w) / 2,
    y: cell.drawMm.y + (cell.drawMm.h - h) / 2,
    w,
    h,
  };
}

describe('printPaper', () => {
  it('turns the sheet for landscape, B5 being the JIS size', () => {
    expect(printPaper({ size: 'a4', orientation: 'landscape', marginMm: 12 })).toEqual({
      widthMm: 297,
      heightMm: 210,
      marginMm: 12,
    });
    expect(printPaper({ size: 'b5-jis', orientation: 'portrait', marginMm: 0 })).toMatchObject({
      widthMm: 182,
      heightMm: 257,
    });
  });
});

describe('one column and a custom sheet (diagram-custom-paper-and-one-column.md)', () => {
  /** Every number in `value` that is not finite, by its path. */
  const notFinite = (value: unknown, path = ''): string[] => {
    if (typeof value === 'number') return Number.isFinite(value) ? [] : [path];
    if (value === null || typeof value !== 'object') return [];
    return Object.entries(value).flatMap(([key, entry]) => notFinite(entry, `${path}.${key}`));
  };

  it('lays a one-column grid out a step to a row, each cell the printable width, its picture centred across it', () => {
    const result = layout(steps(5), { columns: 1, rows: 3 });
    expect(result.pages.map((page) => page.cells.map((cell) => cell.number))).toEqual([
      [1, 2, 3],
      [4, 5],
    ]);
    const { widthMm, marginMm } = result.paper;
    for (const cell of result.pages.flatMap((page) => page.cells)) {
      expect(cell.cellMm.x).toBeCloseTo(marginMm, 9);
      expect(cell.cellMm.w).toBeCloseTo(widthMm - 2 * marginMm, 9);
      expect(cell.pictureMm.x + cell.pictureMm.size / 2).toBeCloseTo(widthMm / 2, 9);
    }
    // Each under the one before.
    const [first, second, third] = result.pages[0]!.cells;
    expect(second!.cellMm.y).toBeCloseTo(first!.cellMm.y + first!.cellMm.h, 9);
    expect(third!.cellMm.y).toBeCloseTo(second!.cellMm.y + second!.cellMm.h, 9);
    // As large a picture as three rows give, where two columns halve the room across.
    expect(first!.pictureMm.size).toBeGreaterThanOrEqual(
      layout(steps(5), { columns: 2, rows: 3 }).pages[0]!.cells[0]!.pictureMm.size
    );
  });

  it('prints a custom sheet at its sides, turned for landscape', () => {
    const customSize = { widthMm: 170, heightMm: 240 };
    const upright = layout(steps(4), { size: 'custom', customSize });
    expect(upright.paper).toMatchObject({ widthMm: 170, heightMm: 240 });
    const turned = layout(steps(4), { size: 'custom', customSize, orientation: 'landscape' });
    expect(turned.paper).toMatchObject({ widthMm: 240, heightMm: 170 });
    // Its cells are cut from it: two columns of 240 less the margins.
    expect(
      layout(steps(4), { size: 'custom', customSize, orientation: 'landscape', columns: 2 }).cellMm
        .w
    ).toBeCloseTo((240 - 2 * NO_BLOCK_SETUP.marginMm) / 2, 9);
  });

  it('lays out the smallest sheet at the widest margin, grid and flow, with its title block, every number finite', () => {
    const smallest: Partial<DiagramPageSetup> = {
      size: 'custom',
      customSize: { widthMm: 100, heightMm: 100 },
      marginMm: 30,
    };
    const block = { titleBlock: { enabled: true, heightShare: 0.5 } };
    for (const setup of [
      { layout: 'grid', columns: 5, rows: 6 },
      { layout: 'grid', columns: 1, rows: 1 },
      { layout: 'grid', columns: 1, rows: 2, ...block },
      { layout: 'flow', stepsPerPage: 30 },
      { layout: 'flow', stepsPerPage: 2, ...block },
    ] as const) {
      const result = layout(steps(31), { ...smallest, ...setup });
      const label = JSON.stringify(setup);
      expect(
        result.pages.flatMap((page) => page.cells),
        label
      ).toHaveLength(31);
      expect(notFinite(result), label).toEqual([]);
    }
  });
});

describe('a flow page’s cells, from its steps per page (Phase 1b), where its pictures find their reference scales', () => {
  /** The paper inside its margins, as `pageGrid` hands `flowShape` it. */
  const area = (setup: Partial<DiagramPageSetup>) => {
    const { widthMm, heightMm, marginMm } = printPaper({ ...DEFAULT_PAGE_SETUP, ...setup });
    return { w: widthMm - 2 * marginMm, h: heightMm - 2 * marginMm };
  };
  const shape = (steps: number, setup: Partial<DiagramPageSetup> = {}) => {
    const { columns, rows } = flowShape(steps, area(setup));
    return `${columns}×${rows}`;
  };
  /** A picture box on that area, as the layout sizes one in a diagram with turns. */
  const box = ({ w, h }: { w: number; h: number }, columns: number, rows: number) =>
    Math.min(w / columns - TURN_GUTTER_MM, (h / rows) * PICTURE_HEIGHT_SHARE);
  const PAPERS: Partial<DiagramPageSetup>[] = (['a4', 'letter', 'b5-jis', 'a5'] as const).flatMap(
    (size) => (['portrait', 'landscape'] as const).map((orientation) => ({ size, orientation }))
  );

  it('takes the shape that prints the largest pictures: on A4 upright, 7 steps are 3 · 3 · 1, and 6, 9 and 12 are 2 × 3, 3 × 3 and 3 × 4', () => {
    // Zach, 2026-10-07: 7 steps are 3·3·1, the short row last. The squarest cell made them 2 · 2 · 2 · 1, at 41 mm where 9 print at 48.
    expect([6, 7, 8, 9, 12].map((steps) => shape(steps))).toEqual([
      '2×3',
      '3×3',
      '3×3',
      '3×3',
      '3×4',
    ]);
    // 16 fill 4 × 4, not 3 · 3 · 3 · 3 · 3 · 1 at smaller pictures than 17 get.
    expect([15, 16, 17].map((steps) => shape(steps))).toEqual(['3×5', '4×4', '4×5']);
    // Letter, much the same.
    expect([7, 9, 12, 16].map((steps) => shape(steps, { size: 'letter' }))).toEqual([
      '3×3',
      '3×3',
      '3×4',
      '4×4',
    ]);
    // On its side, wider rows; 4 are 2 × 2, never 3 · 1.
    expect([4, 6, 7, 12].map((steps) => shape(steps, { orientation: 'landscape' }))).toEqual([
      '2×2',
      '3×2',
      '4×2',
      '4×3',
    ]);
    // The fewest and the most.
    expect([shape(2), shape(2, { orientation: 'landscape' })]).toEqual(['1×2', '2×1']);
    expect([shape(30), shape(30, { orientation: 'landscape' })]).toEqual(['5×6', '6×5']);
  });

  it('fills its rows, the last one short, and finds no larger picture, for 2 to 30 steps on every paper either way up', () => {
    for (const paper of PAPERS) {
      const room = area(paper);
      let before = Infinity;
      for (let steps = STEPS_PER_PAGE_RANGE.min; steps <= STEPS_PER_PAGE_RANGE.max; steps += 1) {
        const label = `${JSON.stringify(paper)} ${steps}`;
        const { columns, rows } = flowShape(steps, room);
        // Every row holds steps, and only the last may be short: 7 in 3 columns are 3 · 3 · 1.
        expect(rows, label).toBe(Math.ceil(steps / columns));
        expect(columns * (rows - 1), label).toBeLessThan(steps);
        const best = box(room, columns, rows);
        for (let other = 1; other <= steps; other += 1) {
          expect(
            box(room, other, Math.ceil(steps / other)),
            `${label} ${other}`
          ).toBeLessThanOrEqual(best + 1e-9);
        }
        // So a page of more steps never prints larger pictures than one of fewer.
        expect(best, label).toBeLessThanOrEqual(before + 1e-9);
        before = best;
      }
    }
    // A landscape page never takes fewer columns than the same paper upright.
    for (const size of ['a4', 'letter', 'b5-jis', 'a5'] as const) {
      for (let steps = STEPS_PER_PAGE_RANGE.min; steps <= STEPS_PER_PAGE_RANGE.max; steps += 1) {
        expect(
          flowShape(steps, area({ size, orientation: 'landscape' })).columns,
          `${size} ${steps}`
        ).toBeGreaterThanOrEqual(flowShape(steps, area({ size, orientation: 'portrait' })).columns);
      }
    }
  });

  it('gives a tie to fewer columns', () => {
    // 4 steps on A4 on its side: 2 × 2 and 3 × 2 print the same pictures, the rows' height their limit.
    const side = area({ orientation: 'landscape' });
    expect(box(side, 3, 2)).toBeCloseTo(box(side, 2, 2), 9);
    expect(flowShape(4, side)).toEqual({ columns: 2, rows: 2 });
    // 9 on Letter on its side: 3 × 3 or 4 × 3.
    expect(flowShape(9, area({ size: 'letter', orientation: 'landscape' }))).toEqual({
      columns: 3,
      rows: 3,
    });
  });

  it('is what a flow page is cut by to find its pictures’ reference scales, from the steps per page, the paper and its margins alone', () => {
    // The default: 9 steps, 3 × 3, as every flow page was before it could choose.
    expect(DEFAULT_PAGE_SETUP.stepsPerPage).toBe(9);
    expect(pageGrid({ ...DEFAULT_PAGE_SETUP, layout: 'flow' })).toEqual({ columns: 3, rows: 3 });
    const seven: DiagramPageSetup = { ...DEFAULT_PAGE_SETUP, layout: 'flow', stepsPerPage: 7 };
    expect([pageGrid(seven), pageCapacity(seven)]).toEqual([{ columns: 3, rows: 3 }, 7]);
    // A flow page's columns and rows are the grid's: it does not read them.
    expect(pageGrid({ ...seven, columns: 5, rows: 1 })).toEqual(pageGrid(seven));
    // Nor the title or the page numbers, which take room from its cells but never re-cut them.
    expect(
      pageGrid({ ...seven, showTitle: false, pageNumbers: { enabled: false, first: 1 } })
    ).toEqual(pageGrid(seven));
    // The paper and its margins do.
    expect(pageGrid({ ...seven, size: 'letter' })).toEqual({ columns: 3, rows: 3 });
    expect(pageGrid({ ...seven, orientation: 'landscape' })).toEqual({ columns: 4, rows: 2 });
    expect(pageGrid({ ...seven, marginMm: 30 })).toEqual({ columns: 2, rows: 4 });
    // A grid's are its own, and it holds every cell, whatever its steps per page say.
    const grid: DiagramPageSetup = { ...seven, layout: 'grid', columns: 4, rows: 2 };
    expect([pageGrid(grid), pageCapacity(grid)]).toEqual([{ columns: 4, rows: 2 }, 8]);
  });
});

describe('flow pages packed by their steps’ shapes, and held (`diagram-flow-packing.md`)', () => {
  const flowLayout = (
    list: LayoutStep[],
    setup: Partial<DiagramPageSetup> = {},
    arrangements: Readonly<Record<string, DiagramPageArrangement>> = {}
  ) =>
    layoutDiagramPages(
      list,
      { ...NO_BLOCK_SETUP, layout: 'flow', ...setup },
      CRANE,
      estimateTextSetter,
      arrangements
    );
  const bandsOf = (page: LayoutPage) => [...new Set(page.cells.map((cell) => cell.band!))];
  const bandCells = (page: LayoutPage, band: number) =>
    page.cells.filter((cell) => cell.band === band && !cell.bend);
  /** Where each step is at home: its box, its number and its caption's start. */
  const homes = (result: DiagramPagesLayout) =>
    result.pages.flatMap((page) =>
      page.cells.map((cell) => [cell.stepId, cell.cellMm, cell.numberAt, cell.text.x])
    );
  /** Where a page's bands may go, with its title and page numbers shown. */
  const areaOf = (result: DiagramPagesLayout) => packingArea(result.paper, HEADER_MM, FOOTER_MM);
  const lowest = (page: LayoutPage) =>
    Math.max(...page.cells.map((cell) => cell.cellMm.y + cell.cellMm.h));

  it('packs each page of its steps per page into bands, odd on a page that hands the lane on, step 1 at the top left', () => {
    const result = flowLayout(steps(16), { stepsPerPage: 7 });
    expect(result.pages.map((page) => page.cells.length)).toEqual([7, 7, 2]);
    const [one] = result.pages;
    // Page 1 hands over at its spine, page 2 at its page turn: odd bands, the first read left to right from the
    // left, the last on to the spine or the outer edge.
    for (const page of result.pages.slice(0, -1)) {
      expect(bandsOf(page).length % 2).toBe(1);
      expect(page.cells.at(-1)!.rightToLeft).toBe(false);
    }
    const first = one!.cells[0]!;
    expect(first.band).toBe(0);
    expect(first.rightToLeft).toBe(false);
    expect(first.cellMm.x).toBe(Math.min(...bandCells(one!, 0).map((cell) => cell.cellMm.x)));
    expect(one!.cells.at(-1)!.rightToLeft).toBe(false);
    const area = areaOf(result);
    for (const page of result.pages) {
      // Each band reads the other way from the one before; every box inside the page's area.
      for (const cell of page.cells) expect(cell.rightToLeft).toBe(cell.band! % 2 === 1);
      page.cells.slice(1).forEach((b, index) => {
        const a = page.cells[index]!;
        if (a.band === b.band && !a.bend && !b.bend)
          expect((b.cellMm.x - a.cellMm.x) * (a.rightToLeft ? -1 : 1)).toBeGreaterThan(0);
      });
      for (const { cellMm: box } of page.cells) {
        expect(box.x).toBeGreaterThanOrEqual(area.x - 0.01);
        expect(box.x + box.w).toBeLessThanOrEqual(area.x + area.w + 0.01);
        expect(box.y).toBeGreaterThanOrEqual(area.y - 0.01);
        expect(box.y + box.h).toBeLessThanOrEqual(area.y + area.h + 0.01);
      }
      expect(page.packing).toMatchObject({ packed: true, fits: true });
    }
    // Packed afresh, each kept under the step its page starts with.
    expect(Object.keys(result.packed!)).toEqual(result.pages.map((page) => page.cells[0]!.stepId));
  });

  it('keeps Fit each’s scale from step to step: pictures of one paper in one run print at one mm per unit, the page’s', () => {
    const result = flowLayout(
      steps(9, (index) => ({ picture: paper(index % 2 ? 600 : 300, 400) }))
    );
    const page = result.pages[0]!;
    const scales = new Set(page.cells.map((cell) => cell.mmPerUnit));
    expect(scales.size).toBe(1);
    // Wider by its units, wider by as much.
    const [narrow, wide] = page.cells;
    expect(wide!.drawMm.w / narrow!.drawMm.w).toBeCloseTo(2, 9);
  });

  it('finds every step’s reference scale in the diagram’s one cell, whichever side page 1 falls on, so a page turn changes a picture’s size only by its page’s scale and Fit each’s zooms', () => {
    // The chipmunk (`artifacts/layout-review/chipmunk.osf`) as the layout reads it at a card's measure: each
    // picture's extent and frame in units, its marks' reach in mm, its caption, and the turn before step 12.
    const CHIPMUNK: readonly (readonly [number, number, number, number, number, number, string])[] =
      [
        [400, 400, 400, 400, 0.26, 0.26, 'Fold diagonals and unfold'],
        [
          400,
          400,
          400,
          400,
          0.26,
          0.26,
          'Mark on the center line by folding the top corner to the center point',
        ],
        [
          400,
          400,
          400,
          400,
          0.26,
          0.26,
          'Mark on the center line by folding the bottom corner to the mark made in step 2',
        ],
        [400, 400, 400, 400, 0.26, 0.26, ''],
        [400, 400, 400, 400, 0.26, 0.26, ''],
        [400, 400, 400, 400, 0.26, 0.26, ''],
        [
          438.77,
          522.52,
          400,
          400,
          0.23,
          0.23,
          'Valley fold the flaps inward. Note that the top of each crease does not line up with the top corner of the paper',
        ],
        [237.5, 408.88, 237.5, 400, 0.26, 0.26, ''],
        [237.5, 200, 237.5, 202.02, 0.26, 1.32, ''],
        [168.33, 281.23, 168.33, 281.23, 0.26, 0.26, ''],
        [168.33, 401.37, 168.33, 401.37, 0.26, 0.26, ''],
        [168.33, 401.37, 168.33, 401.37, 0.26, 0.26, ''],
        [233.86, 296.21, 170.19, 257.46, 0.23, 0.23, 'Unfold everything'],
        [400, 400, 400, 400, 1.32, 0.26, 'Fold in half.'],
        [
          400,
          270.74,
          400,
          200,
          0.26,
          0.17,
          'Fold at the existing crease line. Model will not lie flat.',
        ],
      ];
    const chipmunk = CHIPMUNK.map(([width, height, frameW, frameH, marksW, marksH, text], index) =>
      step(index, {
        text,
        picture: {
          kind: 'paper',
          width,
          height,
          frame: { width: frameW, height: frameH },
          marks: { width: marksW, height: marksH },
        },
        turnsBefore:
          index === 11 ? [{ id: 'turn-11', turn: { kind: 'turn-over', axis: 'vertical' } }] : [],
      })
    );
    // The review's case (F2): A4 on its side, seven a page, page 1 on the left and on the right. Page 1 on the
    // left hands over at its spine, so its own rows were odd and its references were cut from other cells than
    // page 2's: step 7's reference was 0.6 times what it was with page 1 on the right, and steps 7 → 8 printed
    // 3.14 times larger across the page turn, against 0.99 times.
    const setup = { size: 'a4', orientation: 'landscape', stepsPerPage: 7 } as const;
    const [left, right] = (['left', 'right'] as const).map((firstPageSide) =>
      flowLayout(chipmunk, { ...setup, firstPageSide })
    );
    /** Each step's printed scale, and its reference: that over its page's scale. */
    const scalesOf = (result: DiagramPagesLayout) =>
      new Map(
        result.pages.flatMap((page) =>
          page.cells.map(
            (cell) =>
              [
                cell.stepId,
                { printed: cell.mmPerUnit!, reference: cell.mmPerUnit! / page.packing!.k },
              ] as const
          )
        )
      );
    const [fromLeft, fromRight] = [scalesOf(left!), scalesOf(right!)];
    expect(fromLeft.size).toBe(15);
    // Whichever side page 1 falls on, every step's reference is the same (to the six figures a page keeps): the
    // two sides print each picture alike but for their pages' scales.
    for (const [id, { reference }] of fromLeft)
      expect(reference / fromRight.get(id)!.reference, id).toBeCloseTo(1, 4);
    // Across a page turn, two steps of one Fit each run (one reference) print within a zoom of each other, the
    // page scale's steadiness now the printed size's. Steps 7 → 8 are one run: step 7's paper is 400 units square
    // and step 8's 400 tall, and the marks reaching 122 units past step 7's paper size its box, not its paper
    // (`pack-9`). Before, Fit each zoomed in at step 8, past step 7 shrunk to hold its arrow.
    for (const result of [left!, right!]) {
      expect(result.pages.length).toBe(3);
      const turns = result.pages
        .slice(1)
        .map((page, index) => [result.pages[index]!.cells.at(-1)!, page.cells[0]!] as const);
      const inOneRun = turns.filter(
        ([before, after]) =>
          Math.abs(
            fromLeft.get(after.stepId)!.reference / fromLeft.get(before.stepId)!.reference - 1
          ) < 1e-4
      );
      expect(inOneRun.map(([before, after]) => `${before.number} → ${after.number}`)).toEqual([
        '7 → 8',
        '14 → 15',
      ]);
      // At most a zoom, to the six figures a page keeps: at the default steadiness a page's scale may grow by a
      // zoom exactly (`STEADY_GROWTH`), as page 1 on the left's pages each do.
      for (const [before, after] of inOneRun) {
        const change = after.mmPerUnit! / before.mmPerUnit!;
        expect(
          Math.max(change, 1 / change),
          `${before.number} → ${after.number}`
        ).toBeLessThanOrEqual(FIT_ZOOM * (1 + 1e-5));
      }
    }
  });

  it('packs the automatic last page for its count, its few steps in the first places, room left under them', () => {
    // Step 10 starts a page of four, which fills its page; the four left over are packed for the default nine.
    const result = flowLayout(steps(17, (index) => (index === 9 ? { pageSteps: 4 } : {})));
    expect(result.pages.map((page) => page.cells.length)).toEqual([9, 4, 4]);
    const [, two, three] = result.pages;
    const area = areaOf(result);
    expect(two!.side).toBe('right');
    expect(lowest(two!)).toBeGreaterThan(area.y + 0.85 * area.h);
    expect(three!.cells[0]!.band).toBe(0);
    expect(lowest(three!)).toBeLessThan(area.y + 0.75 * area.h);
  });

  it('nests a band’s steps: every other one rises and the rest dip, by the nesting share of the room the band leaves', () => {
    const list = steps(9, (index) => ({ picture: paper(400, index % 3 === 1 ? 700 : 300) }));
    const centred = flowLayout(list, { flowNesting: 0 }).pages[0]!;
    const nested = flowLayout(list).pages[0]!;
    const middle = (cell: LayoutCell) => cell.cellMm.y + cell.cellMm.h / 2;
    let moved = 0;
    for (const band of bandsOf(centred)) {
      const flat = bandCells(centred, band);
      // With no nesting a band's boxes stand on one middle line, to the hundredth of a mm a box is kept to.
      for (const cell of flat)
        expect(Math.abs(middle(cell) - middle(flat[0]!))).toBeLessThanOrEqual(0.005 + 1e-9);
      // Nested, the first rises, the next dips, and so on, the band where it was.
      bandCells(nested, band).forEach((cell, index) => {
        const shift = middle(cell) - middle(flat[index]!);
        expect(Math.sign(shift) * (index % 2 === 0 ? -1 : 1)).toBeGreaterThanOrEqual(0);
        if (Math.abs(shift) > 0.5) moved += 1;
      });
    }
    expect(moved).toBeGreaterThan(0);
  });

  it('ends the band just past the diagram’s last step, at its box’s edge, the way its band reads', () => {
    for (const count of [11, 13]) {
      const result = flowLayout(steps(count));
      const page = result.pages.at(-1)!;
      const last = page.cells.at(-1)!;
      const end = page.band!.curves.at(-1)!.to;
      const half = result.bandWidthMm / 2;
      expect(last.bend).toBeUndefined();
      expect(end.y).toBeCloseTo(last.drawMm.y + last.drawMm.h / 2, 9);
      if (last.rightToLeft) expect(end.x - half).toBeCloseTo(last.cellMm.x, 9);
      else expect(end.x + half).toBeCloseTo(last.cellMm.x + last.cellMm.w, 9);
      // A page the lane leaves runs it off the paper.
      expect(result.pages[0]!.band!.curves.at(-1)!.to.x).toBeCloseTo(result.paper.widthMm + 10, 9);
    }
  });

  it('holds every page as it was packed: an edit of a caption or a picture moves no step', () => {
    const list = steps(16);
    const first = flowLayout(list, { stepsPerPage: 7 });
    const held = first.packed!;
    // Held, a page draws as it was packed, and nothing is packed again.
    const again = flowLayout(list, { stepsPerPage: 7 }, held);
    expect(again.packed).toBeUndefined();
    expect(again.pages.map((page) => page.packing!.packed)).toEqual([false, false, false]);
    expect(again.pages.map((page) => [page.cells, page.band, page.turns])).toEqual(
      first.pages.map((page) => [page.cells, page.band, page.turns])
    );
    // A caption that grows, one that empties, and a picture twice as wide: every step keeps its box, its number
    // and its caption's start, the edited ones too.
    const edited = list.map((step, index) =>
      index === 4
        ? { ...step, text: `${LONG} ${LONG}` }
        : index === 9
          ? { ...step, text: '' }
          : index === 12
            ? { ...step, picture: paper(800, 400) }
            : step
    );
    const after = flowLayout(edited, { stepsPerPage: 7 }, held);
    expect(after.packed).toBeUndefined();
    expect(homes(after)).toEqual(homes(first));
    // Every step keeps its scale, the wider picture at it too.
    expect(after.pages.flatMap((page) => page.cells.map((cell) => cell.mmPerUnit))).toEqual(
      first.pages.flatMap((page) => page.cells.map((cell) => cell.mmPerUnit))
    );
    // Not held, the same edit packs the pages afresh.
    expect(homes(flowLayout(edited, { stepsPerPage: 7 }))).not.toEqual(homes(first));
  });

  it('draws a held step whose own picture or caption no longer fits its box whole, past the box, and marks nothing of it', () => {
    const list = steps(16);
    const first = flowLayout(list, { stepsPerPage: 7 });
    for (const cell of first.pages.flatMap((page) => page.cells))
      expect(pastItsBox(cell), cell.stepId).toBeNull();
    const edited = list.map((step, index) =>
      index === 4
        ? { ...step, text: `${LONG} ${LONG}` }
        : index === 9
          ? { ...step, text: '' }
          : index === 12
            ? { ...step, picture: paper(800, 400) }
            : step
    );
    const cells = new Map(
      flowLayout(edited, { stepsPerPage: 7 }, first.packed!).pages.flatMap((page) =>
        page.cells.map((cell) => [cell.stepId, cell])
      )
    );
    expect(pastItsBox(cells.get('step-4')!)).toBe('caption');
    expect(pastItsBox(cells.get('step-12')!)).toBe('picture');
    // An emptied caption leaves room to spare; every other step prints inside its box.
    expect(
      [...cells.values()].filter((cell) => pastItsBox(cell)).map((cell) => cell.stepId)
    ).toEqual(['step-4', 'step-12']);
    // Nothing is carried on a cell to say so (Zach, 2026-10-12): the page shows it.
    for (const cell of cells.values())
      expect(Object.keys(cell), cell.stepId).not.toContain('overflow');
    // The caption in full, at the measure its box was packed for; the picture at its kept scale.
    const grown = cells.get('step-4')!;
    expect(grown.text.lines.length).toBe(
      estimateTextSetter.paragraph(`${LONG} ${LONG}`, grown.text.widthMm, STEP_TEXT_SIZE_MM, 99)
        .lines.length
    );
    expect(grown.textOverflow).toBe(false);
    expect(cells.get('step-12')!.drawMm.w).toBeGreaterThan(cells.get('step-12')!.cellMm.w);
  });

  it('cuts each box a page packs to hold its picture measured at the scale it prints at, so no step it just packed prints past its box', () => {
    // Pictures whose marks reach 2 mm further at any scale but the one they are packed by (their reference):
    // a mark's pt-size part need not keep its reach as the picture's scale changes.
    const reaching = (index: number): Partial<LayoutStep> => {
      let reference: number | null = null;
      return {
        picture: marked(400, 400, { width: 2, height: 2 }),
        pictureAt: (scale) => {
          reference ??= scale;
          return marked(400, 400, { width: 2, height: scale === reference ? 2 : 4 + (index % 3) });
        },
      };
    };
    const list = steps(16, reaching);
    const first = flowLayout(list, { stepsPerPage: 7 });
    const kept = (cell: LayoutCell) => cell.mmPerUnit!;
    // Laid out again as every later layout measures it: each picture at the scale it prints at.
    const measured = list.map((step) => {
      const cell = first.pages
        .flatMap((page) => page.cells)
        .find((each) => each.stepId === step.id)!;
      expect(first.pages.flatMap((page) => page.packing!.k)).not.toContain(1);
      return { ...step, picture: step.pictureAt!(kept(cell)) };
    });
    const held = flowLayout(measured, { stepsPerPage: 7 }, first.packed!);
    expect(held.packed).toBeUndefined();
    for (const cell of held.pages.flatMap((page) => page.cells))
      expect(pastItsBox(cell), cell.stepId).toBeNull();
    // Every box still inside its page's area.
    expect(held.pages.map((page) => page.packing!.fits)).toEqual([true, true, true]);
  });

  it('fits a held step’s picture of another measure — a new one — to the room its box leaves it', () => {
    const list = steps(9);
    const first = flowLayout(list);
    const swapped = list.map((step, index) =>
      index === 4 ? { ...step, picture: upload(300, 500) } : step
    );
    const page = flowLayout(swapped, {}, first.packed!).pages[0]!;
    const cell = page.cells[4]!;
    expect(cell.mmPerUnit).toBeNull();
    expect(cell.frameMm).toBeGreaterThan(0);
    expect(pastItsBox(cell)).toBeNull();
    expect(cell.cellMm).toEqual(first.pages[0]!.cells[4]!.cellMm);
    expect(cell.drawMm.x).toBeGreaterThanOrEqual(cell.cellMm.x);
    expect(cell.drawMm.x + cell.drawMm.w).toBeLessThanOrEqual(cell.cellMm.x + cell.cellMm.w + 1e-9);
  });

  it('packs a page afresh when its structure changes, and holds the rest', () => {
    const list = steps(16);
    const first = flowLayout(list, { stepsPerPage: 7 });
    // A turn before step 9 changes page 2's structure, and no other's.
    const turned = list.map((step, index) =>
      index === 8
        ? {
            ...step,
            turnsBefore: [{ id: 'turn-a', turn: { kind: 'turn-over', axis: 'vertical' } } as const],
          }
        : step
    );
    const after = flowLayout(turned, { stepsPerPage: 7 }, first.packed!);
    expect(Object.keys(after.packed!)).toEqual(['step-7']);
    expect(after.pages.map((page) => page.packing!.packed)).toEqual([false, true, false]);
    // One that has lost a step's place is not held: it is packed afresh.
    const { 'step-3': _gone, ...rest } = first.packed!['step-0']!.steps;
    const lacking = { ...first.packed!, 'step-0': { ...first.packed!['step-0']!, steps: rest } };
    expect(
      flowLayout(list, { stepsPerPage: 7 }, lacking).pages.map((page) => page.packing!.packed)
    ).toEqual([true, false, false]);
  });

  it('says a page no plan fits, drawn at the least scale and overflowing', () => {
    const result = flowLayout(
      steps(30, () => ({ text: `${LONG} ${LONG}` })),
      { stepsPerPage: 30, size: 'a5' }
    );
    expect(result.pages[0]!.packing).toMatchObject({ k: 0.25, fits: false });
    expect(lowest(result.pages[0]!)).toBeGreaterThan(areaOf(result).y + areaOf(result).h);
  });
});

describe('a caption’s pinned measure (`diagram-caption-resize.md`)', () => {
  const flowLayout = (
    list: LayoutStep[],
    setup: Partial<DiagramPageSetup> = {},
    arrangements: Readonly<Record<string, DiagramPageArrangement>> = {}
  ) =>
    layoutDiagramPages(
      list,
      { ...NO_BLOCK_SETUP, layout: 'flow', ...setup },
      CRANE,
      estimateTextSetter,
      arrangements
    );
  const pin = (list: readonly LayoutStep[], index: number, textWidth: number) =>
    list.map((each, at) =>
      at === index ? { ...each, place: { ...each.place, textWidth } } : each
    );
  const cellsById = (result: DiagramPagesLayout) =>
    new Map(result.pages.flatMap((page) => page.cells.map((cell) => [cell.stepId, cell] as const)));
  const setLines = (text: string, widthMm: number) =>
    estimateTextSetter
      .paragraph(text, widthMm, STEP_TEXT_SIZE_MM, Number.MAX_SAFE_INTEGER)
      .lines.map((line) => line.text);

  it('sets a grid step’s caption at its pin, whole, from where its cell starts it, and changes nothing else', () => {
    const list = steps(6, (index) => (index === 2 ? { text: LONG } : {}));
    const before = cellsById(layout(list));
    const at = before.get('step-2')!;
    for (const textWidth of [70, 25]) {
      const cells = cellsById(layout(pin(list, 2, textWidth)));
      const cell = cells.get('step-2')!;
      expect(cell.text).toMatchObject({
        x: at.text.x,
        firstBaseline: at.text.firstBaseline,
        widthMm: textWidth,
      });
      expect(cell.text.lines.map((line) => line.text)).toEqual(setLines(LONG, textWidth));
      // Its picture as the layout drew it, and what Auto would set it at.
      expect([cell.drawMm, cell.inkMm, cell.pictureMm, cell.mmPerUnit]).toEqual([
        at.drawMm,
        at.inkMm,
        at.pictureMm,
        at.mmPerUnit,
      ]);
      expect(cell.placed!.auto.textWidthMm).toBe(at.text.widthMm);
      for (const [id, other] of before)
        if (id !== 'step-2') expect(cells.get(id), id).toEqual(other);
    }
    expect(cellsById(layout(pin(list, 2, 70))).get('step-2')!.text.lines.length).toBeLessThan(
      at.text.lines.length
    );
  });

  it('never cuts a grid caption it pins, which the cell cut with "…"', () => {
    const list = steps(4, () => ({ text: `${LONG} ${LONG}` }));
    const setup = { columns: 4, rows: 6 };
    const cut = layout(list, setup).pages[0]!.cells[0]!;
    expect(cut.textOverflow).toBe(true);
    const pinned = layout(pin(list, 0, cut.text.widthMm), setup).pages[0]!.cells[0]!;
    expect(pinned.textOverflow).toBe(false);
    expect(pinned.text.lines.map((line) => line.text)).toEqual(
      setLines(`${LONG} ${LONG}`, cut.text.widthMm)
    );
    expect(pinned.text.lines.some((line) => line.ellipsis)).toBe(false);
  });

  it('holds a pin to the paper inside its margins and to a short word’s room', () => {
    const list = steps(4);
    const wide = layout(pin(list, 0, 5000));
    expect(wide.pages[0]!.cells[0]!.text.widthMm).toBe(
      wide.paper.widthMm - 2 * wide.paper.marginMm
    );
    expect(layout(pin(list, 0, 1)).pages[0]!.cells[0]!.text.widthMm).toBe(10);
  });

  it('sets a held flow step’s caption at its pin, keeps its box, picture and left edge, and moves no other step nor the band', () => {
    const list = steps(16, (index) => (index === 4 ? { text: LONG } : {}));
    const first = flowLayout(list, { stepsPerPage: 7 });
    const before = cellsById(first);
    const at = before.get('step-4')!;
    for (const textWidth of [80, 20]) {
      const after = flowLayout(pin(list, 4, textWidth), { stepsPerPage: 7 }, first.packed!);
      expect(after.packed).toBeUndefined();
      const cells = cellsById(after);
      const cell = cells.get('step-4')!;
      expect([cell.cellMm, cell.drawMm, cell.numberAt, cell.mmPerUnit]).toEqual([
        at.cellMm,
        at.drawMm,
        at.numberAt,
        at.mmPerUnit,
      ]);
      expect(cell.text.widthMm).toBe(textWidth);
      // Its left edge where its box's caption starts; under a picture wider than the automatic cap, a pin past the
      // cap stands centred under it as far as the picture reaches (`captionCentreWidth`).
      expect(cell.text.x).toBeCloseTo(at.text.x + captionStartShift(at, undefined, textWidth), 9);
      expect(cell.text.firstBaseline).toBe(at.text.firstBaseline);
      expect(cell.text.lines.map((line) => line.text)).toEqual(setLines(LONG, textWidth));
      expect(cell.placed!.auto.textWidthMm).toBe(at.text.widthMm);
      // Every other step byte for byte, and the band as it ran: the step's picture has not moved.
      for (const [id, other] of before)
        if (id !== 'step-4') expect(JSON.stringify(cells.get(id)), id).toBe(JSON.stringify(other));
      expect(after.pages.map((page) => page.band)).toEqual(first.pages.map((page) => page.band));
    }
    // Narrower than its box was cut for, its lines run past its box's foot: only a re-pack moves anything.
    expect(
      pastItsBox(
        cellsById(flowLayout(pin(list, 4, 20), { stepsPerPage: 7 }, first.packed!)).get('step-4')!
      )
    ).toBe('caption');
    // In a box no wider than the automatic cap and the side room, its left edge never moves, whatever its pin.
    const narrowBoxes = steps(16, (index) => ({
      text: index === 4 ? LONG : SHORT,
      picture: paper(400, 400),
    }));
    const packedNarrow = flowLayout(narrowBoxes, { stepsPerPage: 12 });
    const home = cellsById(packedNarrow).get('step-4')!;
    expect(home.cellMm.w).toBeLessThanOrEqual(54);
    for (const textWidth of [18, 44, 96]) {
      const cell = cellsById(
        flowLayout(pin(narrowBoxes, 4, textWidth), { stepsPerPage: 12 }, packedNarrow.packed!)
      ).get('step-4')!;
      expect(cell.text.x, String(textWidth)).toBe(home.text.x);
    }
  });

  it('packs a flow step’s box for its pin, its caption inside it, and keeps it out of the page’s signature', () => {
    const list = steps(16, (index) => (index === 4 ? { text: LONG } : {}));
    const packed = flowLayout(pin(list, 4, 70), { stepsPerPage: 7 });
    const cell = cellsById(packed).get('step-4')!;
    expect(cell.text.widthMm).toBe(70);
    expect(cell.text.lines.map((line) => line.text)).toEqual(setLines(LONG, 70));
    expect(cell.cellMm.w).toBeGreaterThanOrEqual(74 - 0.01);
    expect(cell.text.x).toBeGreaterThanOrEqual(cell.cellMm.x + 1.75 - 0.01);
    expect(cell.text.x + 70).toBeLessThanOrEqual(cell.cellMm.x + cell.cellMm.w - 1.75 + 0.01);
    expect(pastItsBox(cell)).toBeNull();
    expect(packed.packed!['step-0']!.signature).toBe(
      flowLayout(list, { stepsPerPage: 7 }).packed!['step-0']!.signature
    );
  });
});

describe('scaleRuns', () => {
  const fit = (shared: number, own = shared) => ({ own, shared });
  const scales = (fits: { own: number; shared: number }[]) =>
    scaleRuns(fits).map(({ scale }) => scale);
  const each = (values: number[]) => values.map((value) => fit(value));

  it('keeps one scale while each fits it, the smallest of them', () => {
    expect(scales(each([1, 1.1, 0.95]))).toEqual([0.95, 0.95, 0.95]);
    expect(scaleRuns([])).toEqual([]);
  });

  it('draws a model smaller for one step at its neighbours’ scale, and zooms in where it stays smaller', () => {
    expect(scales(each([1, 1, 2, 1, 1]))).toEqual([1, 1, 1, 1, 1]);
    expect(scales(each([1, 1, 1, 2, 2, 2]))).toEqual([1, 1, 1, 2, 2, 2]);
  });

  it('lowers a run for a step needing a little more room, and lets one needing much more stand alone', () => {
    expect(scales(each([1, 1, 0.85, 1, 1]))).toEqual([0.85, 0.85, 0.85, 0.85, 0.85]);
    expect(scales(each([1, 1, 1, 1, 0.3, 1, 1, 1, 1]))).toEqual([1, 1, 1, 1, 0.3, 1, 1, 1, 1]);
    // Unfolded for good: a run of its own.
    expect(scales(each([1, 1, 1, 0.4, 0.4, 0.4]))).toEqual([1, 1, 1, 0.4, 0.4, 0.4]);
  });

  it('draws one model alike however its steps’ instructions vary its room (review)', () => {
    // The square base, then five bird bases whose three-line instructions leave them less room.
    expect(new Set(scales(each([0.1979, 0.1741, 0.1538, 0.1741, 0.1538, 0.1741])))).toEqual(
      new Set([0.1538])
    );
  });

  it('never flickers between two scales every step all fit (review)', () => {
    expect(new Set(scales(each([1, 0.85, 1.2, 0.96, 1])))).toEqual(new Set([0.85]));
    expect(new Set(scales(each([1, 0.85, 1.2, 0.85, 1])))).toEqual(new Set([0.85]));
  });

  it('gives the same answer read from either end', () => {
    let seed = 11;
    const random = () => {
      seed = (seed * 16807) % 2147483647;
      return seed / 2147483647;
    };
    for (let trial = 0; trial < 200; trial += 1) {
      const values = Array.from(
        { length: 2 + Math.floor(random() * 12) },
        () => 0.2 + random() * 2
      );
      const forward = scales(each(values));
      const backward = scales(each([...values].reverse())).reverse();
      expect(backward).toEqual(forward);
      // And never past what a picture fits, nor changing from one step to the next by less than a zoom.
      forward.forEach((scale, index) => expect(scale).toBeLessThanOrEqual(values[index]!));
      forward.slice(1).forEach((scale, index) => {
        const before = forward[index]!;
        if (scale !== before)
          expect(Math.max(scale, before) / Math.min(scale, before)).toBeGreaterThanOrEqual(
            FIT_ZOOM * (1 - 1e-9)
          );
      });
    }
  });

  it('gives the same answer from either end where costs tie: a model back at a size it had, or shrinking by equal steps (review)', () => {
    const runs = (...parts: [number, number][]) =>
      parts.flatMap(([steps, fit]) => Array<number>(steps).fill(fit));
    const cases = [
      runs([10, 1], [10, 0.8], [10, 0.64], [10, 0.512]),
      runs([10, 1], [10, 1.25], [10, 1.5625]),
      runs([10, 1], [10, 0.8], [10, 1.03], [10, 0.7]),
      runs([6, 0.172], [6, 0.144], [6, 0.175], [6, 0.125]),
      Array.from({ length: 40 }, (_, k) => 1.03 ** k),
      // Ratios that tie exactly: 0.9 / 0.6 = 0.6 / 0.4 (third review).
      [0.9, 1.8, 0.6, 1.3, 0.4, 0.6, 1.9, 1.2, 2, 2],
    ];
    for (const values of cases) {
      expect(scales(each([...values].reverse())).reverse()).toEqual(scales(each(values)));
    }
    // A model that shrinks and grows back as it shrank is drawn the same both ways, not with the zoom at one end (third review).
    for (const values of [
      [2, 1, 0.5, 0.5, 1, 2],
      [2, 1, 0.5, 1.2, 0.5, 1.2, 0.5, 1, 2],
      [1.93, 1.69, 1.3, 1.3, 1, 1, 1.3, 1.3, 1.69, 1.93],
    ]) {
      const drawn = scales(each(values));
      expect([...drawn].reverse(), values.join(' ')).toEqual(drawn);
      // As real fits are: the same picture a row lower, its room a few ulps off (review 4).
      const bumped = (at: number, ulps: number) =>
        values.map((value, index) => (index === at ? value * (1 + ulps * Number.EPSILON) : value));
      for (const nudged of [bumped(values.length - 1, 1), bumped(0, 1), bumped(1, -2)]) {
        const near = scales(each(nudged));
        expect([...near].reverse(), nudged.join(' ')).toEqual(near);
      }
      let seed = 7;
      for (let trial = 0; trial < 200; trial += 1) {
        const noisy = values.map((value) => {
          seed = (seed * 16807) % 2147483647;
          return value * (1 + (Math.floor((seed / 2147483647) * 9) - 4) * Number.EPSILON);
        });
        const near = scales(each(noisy));
        expect(
          near.map((scale) => Number(scale.toPrecision(12))).reverse(),
          noisy.join(' ')
        ).toEqual(near.map((scale) => Number(scale.toPrecision(12))));
      }
    }
  });

  it('finds the cut and the scales that cost least, as every one tried in turn does (review)', () => {
    // Fits more than FIT_SAME apart, a zoom under each included, so nothing is snapped after.
    const FITS = [0.5, 1, 1.2, 1.45];
    const zoom = Math.log(FIT_ZOOM);
    const costOf = (values: number[], drawn: number[]) =>
      values.reduce((sum, value, index) => sum + Math.log(value / drawn[index]!), 0) +
      drawn.slice(1).filter((scale, index) => scale !== drawn[index]).length * FIT_RUN_BREAK;
    /**
     * The least cost of every cut into runs, each run at any level its pictures fit but a whole zoom under
     * its smallest, each a zoom from the next: a picture's own, or any number of zooms under it, as a run
     * held under one held under another is (third review).
     */
    const cheapest = (values: number[]) => {
      const levels = [
        ...new Set(
          FITS.flatMap((fit) => Array.from({ length: 7 }, (_, k) => Math.log(fit) - k * zoom))
        ),
      ];
      let least = Infinity;
      const walk = (start: number, previous: number | null, cost: number) => {
        if (start === values.length) {
          least = Math.min(least, cost);
          return;
        }
        for (let end = start + 1; end <= values.length; end += 1) {
          const run = values.slice(start, end);
          const low = Math.log(Math.min(...run));
          for (const level of levels) {
            if (level > low + 1e-12) continue;
            if (level <= low - zoom * (1 - 1e-9)) continue;
            if (previous !== null && Math.abs(level - previous) < zoom * (1 - 1e-9)) continue;
            const spent =
              run.reduce((sum, value) => sum + Math.log(value) - level, 0) +
              (previous === null ? 0 : FIT_RUN_BREAK);
            walk(end, level, cost + spent);
          }
        }
      };
      walk(0, null, 0);
      return least;
    };
    let seed = 5;
    const random = () => {
      seed = (seed * 16807) % 2147483647;
      return seed / 2147483647;
    };
    for (let trial = 0; trial < 150; trial += 1) {
      const values = Array.from(
        { length: 2 + Math.floor(random() * 5) },
        () => FITS[Math.floor(random() * FITS.length)]!
      );
      expect(costOf(values, scales(each(values))), values.join(' ')).toBeCloseTo(
        cheapest(values),
        9
      );
    }
  });

  it('never changes scale by less than a zoom reads as, from one step to the next (review)', () => {
    // The crane: the square base, the bird base, and the kite, a fifth smaller, for its last seven steps.
    const crane = each([
      0.096, 0.096, 0.085, 0.168, 0.168, 0.168, 0.168, 0.144, 0.172, 0.172, 0.172, 0.172, 0.172,
      0.172, 0.236,
    ]);
    expect(scales(crane)).toEqual([...Array(3).fill(0.085), ...Array(12).fill(0.144)]);
    // A model half the size for long enough still zooms in.
    expect(scales(each([1, 1, 1, 1.5, 1.5, 1.5, 1.5]))).toEqual([1, 1, 1, 1.5, 1.5, 1.5, 1.5]);
    // Shrinking a fifth at a time: one zoom, between the two that are furthest apart.
    expect(
      scales(each([...Array(5).fill(0.5), ...Array(5).fill(0.6), ...Array(5).fill(0.75)]))
    ).toEqual([...Array(10).fill(0.5), ...Array(5).fill(0.75)]);
  });

  it('zooms where the model ends much smaller, though it got there by steps each too small to read (review)', () => {
    const fill = (steps: number, fit: number) => Array<number>(steps).fill(fit);
    // A fifth, then a fifth more: the last twenty drawn half as large again, not all at the first.
    expect(scales(each([...fill(20, 1), ...fill(5, 1.25), ...fill(20, 1.5)]))).toEqual([
      ...fill(25, 1),
      ...fill(20, 1.5),
    ]);
    const stepped = scales(each([...fill(5, 0.5), ...fill(5, 0.625), ...fill(5, 0.75)]));
    expect(new Set(stepped).size).toBe(2);
    expect(stepped[14]! / stepped[0]!).toBeGreaterThanOrEqual(FIT_ZOOM);
    // A model growing 3.5% a step for thirty steps zooms as it goes: no picture drawn at half its size.
    const growing = Array.from({ length: 30 }, (_, k) => 1 / 1.035 ** k);
    const drawn = scales(each(growing));
    expect(new Set(drawn).size).toBeGreaterThan(2);
    growing.forEach((fit, index) => expect(fit / drawn[index]!).toBeLessThan(1.5));
  });

  it('draws a step needing a little more room a zoom under its neighbours, rather than draw every one at its scale (review)', () => {
    const fill = (steps: number, fit: number) => Array<number>(steps).fill(fit);
    expect(scales(each([...fill(20, 1), 0.78, ...fill(20, 1)]))).toEqual([
      ...fill(20, 1),
      1 / FIT_ZOOM,
      ...fill(20, 1),
    ]);
    // Needing much more: alone at its own.
    expect(scales(each([...fill(20, 1), 0.5, ...fill(20, 1)]))).toEqual([
      ...fill(20, 1),
      0.5,
      ...fill(20, 1),
    ]);
  });

  it('draws a run under a chain of zooms where that costs least, not only one zoom under a picture (third review)', () => {
    const fill = (steps: number, fit: number) => Array<number>(steps).fill(fit);
    // One step a little smaller than six a zoom under twenty: two zooms under the twenty, not alone at a third.
    const chain = scales(
      each([fill(1, FIT_ZOOM ** -1.9), fill(6, FIT_ZOOM ** -0.5), fill(20, 1)].flat())
    );
    expect(chain[0]).toBeCloseTo(FIT_ZOOM ** -2, 9);
    expect(chain[1]).toBeCloseTo(1 / FIT_ZOOM, 9);
    expect(chain[26]).toBe(1);
    // A model shrinking a fifth at a time: a zoom at each, the first ten at their own.
    const staircase = scales(
      each([fill(10, 1), fill(10, 0.8), fill(10, 0.6), fill(10, 0.46)].flat())
    );
    expect(staircase.slice(0, 10)).toEqual(fill(10, 1));
    expect(staircase[10]).toBeCloseTo(1 / FIT_ZOOM, 9);
    expect(staircase[20]).toBeCloseTo(FIT_ZOOM ** -2, 9);
    expect(staircase[30]).toBeCloseTo(FIT_ZOOM ** -3, 9);
  });

  it('never draws a run a whole zoom under its own pictures, to part two scales by less than a zoom (review)', () => {
    const fill = (steps: number, fit: number) => Array<number>(steps).fill(fit);
    // A model a seventh or a tenth smaller for long: one scale, not one step dipped a zoom between two.
    expect(scales(each([...fill(20, 1), ...fill(20, 1.14)]))).toEqual(fill(40, 1));
    expect(scales(each([...fill(20, 1.14), ...fill(20, 1)]))).toEqual(fill(40, 1));
    expect(scales(each([...fill(40, 1), ...fill(40, 1.1)]))).toEqual(fill(80, 1));
    // Nor where the scale past it would have been snapped to the one before it.
    expect(scales(each([...fill(60, 1), ...fill(60, 1.06)]))).toEqual(fill(120, 1));
    // Nor snapped there after the cut: a step a zoom under the run before it is not snapped down to a
    // scale near that, more than a zoom under its own fit (review 4).
    expect(
      scales(each([...fill(10, 0.73), ...fill(10, 0.3), ...fill(50, 1), 0.97])).at(-1)
    ).toBeCloseTo(1 / FIT_ZOOM, 9);

    // Phases of a model changing size, each step a little off: a run is drawn under both its
    // neighbours only where a picture in it needs the room.
    let seed = 11;
    const random = () => {
      seed = (seed * 16807) % 2147483647;
      return seed / 2147483647;
    };
    for (let trial = 0; trial < 200; trial += 1) {
      let level = 0;
      const values: number[] = [];
      for (let phase = 2 + Math.floor(random() * 3); phase > 0; phase -= 1) {
        level += (random() * 2 - 1) * 0.8 * Math.log(FIT_ZOOM);
        for (let step = 8 + Math.floor(random() * 40); step > 0; step -= 1)
          values.push(Math.exp(level) * (1 + (random() * 2 - 1) * 0.04));
      }
      const drawn = scales(each(values));
      const runs: { from: number; to: number }[] = [];
      drawn.forEach((scale, index) => {
        if (index > 0 && scale === drawn[index - 1]) runs[runs.length - 1]!.to = index + 1;
        else runs.push({ from: index, to: index + 1 });
      });
      runs.forEach((run, k) => {
        const [left, right] = [runs[k - 1], runs[k + 1]];
        if (!left || !right) return;
        const lower = Math.min(drawn[left.from]!, drawn[right.from]!);
        if (!(drawn[run.from]! < lower)) return;
        expect(
          Math.min(...values.slice(run.from, run.to)),
          `trial ${trial}, steps ${run.from}–${run.to}`
        ).toBeLessThan(lower);
      });
      // And no run a whole zoom under its own smallest picture, snapped or not (review 4).
      runs.forEach((run) => {
        expect(
          Math.min(...values.slice(run.from, run.to)) / drawn[run.from]!,
          `trial ${trial}, steps ${run.from}–${run.to}`
        ).toBeLessThan(FIT_ZOOM);
      });
    }
  });

  it('runs only at levels a picture is less than a zoom above, however far under the rest one fit is (review 4)', () => {
    // One picture drawn at nearly nothing among 300: a level for every zoom between would be 79,000.
    const shares = Array.from({ length: 300 }, (_, index) =>
      index === 150 ? 1e-30 : 1 + (index % 7) * 0.01
    );
    const { levels, scaleAt } = runLevels(shares);
    expect(levels.length).toBeLessThan(2 * shares.length);
    const zoom = Math.log(FIT_ZOOM);
    for (const level of levels) {
      expect(
        shares.some((share) => Math.log(share) >= level && Math.log(share) < level + zoom)
      ).toBe(true);
      expect(Math.log(scaleAt.get(level)!)).toBeCloseTo(level, 9);
    }
    // Each picture's own, and the levels a zoom under one that another is less than a zoom above.
    expect(runLevels([1, 1 / 1.2]).levels.map(Math.exp)).toEqual(
      [1 / 1.3, 1 / 1.2, 1].map((value) => expect.closeTo(value, 12))
    );
    // And the cut is the same: a step at nearly nothing alone, the rest one run.
    const drawn = scales(each(shares));
    expect(drawn[150]).toBe(1e-30);
    expect(new Set(drawn.filter((_, index) => index !== 150))).toEqual(new Set([1]));
  });

  it('draws runs whose scales are near one another at one, wherever they are', () => {
    expect(scales(each([1, 1, 1, 0.3, 0.3, 0.3, 1.04, 1.04, 1.04]))).toEqual([
      1, 1, 1, 0.3, 0.3, 0.3, 1, 1, 1,
    ]);
    expect(FIT_SAME).toBeGreaterThan(1.04);
  });

  it('draws a chain of near scales at the first of each, not one drifting into the next (review)', () => {
    const runs = (...parts: number[]) => parts.flatMap((fit) => Array<number>(3).fill(fit));
    expect(scales(each(runs(1.1, 0.5, 1.05, 0.5, 1)))).toEqual(runs(1.1, 0.5, 1, 0.5, 1));
  });

  it('keeps a zoom a run far off would take back, snapped to a scale too near its neighbour’s (review)', () => {
    const runs = (...parts: number[]) => parts.flatMap((fit) => Array<number>(10).fill(fit));
    // 1.37 is within FIT_SAME of 1.295, but 1.295 is no zoom from the 1 beside it.
    expect(scales(each(runs(1.295, 0.5, 1, 1.37)))).toEqual(runs(1.295, 0.5, 1, 1.37));
  });

  it('draws one whose own room is smaller than its share at its own, alone', () => {
    const runs = scaleRuns([fit(1), fit(1, 0.6), fit(1)]);
    expect(runs.map(({ scale }) => scale)).toEqual([1, 0.6, 1]);
    expect(runs.map(({ reduced }) => reduced)).toEqual([false, true, false]);
  });

  it('draws a picture that fits nothing at nothing, and the rest as though it were not there', () => {
    expect(scales([fit(1), fit(0), fit(1)])).toEqual([1, 0, 1]);
    const broken = scales([fit(1), fit(Number.NaN), fit(1)]);
    expect([broken[0], broken[2]]).toEqual([1, 1]);
  });
});

describe('pictureOverrun and pictureFloor', () => {
  const line = (grows: number, beyond: number) => ({ grows, beyond });
  /** A unit-square paper picture, its marks past each side as given. */
  const square = (left: number, right: number, top = 0, bottom = 0) => ({
    kind: 'paper' as const,
    width: 1,
    height: 1,
    frame: { width: 1, height: 1 },
    marks: { width: left + right, height: top + bottom },
    sides: {
      left: line(0, left),
      right: line(0, right),
      top: line(0, top),
      bottom: line(0, bottom),
    },
  });

  it('is how far a picture hangs out of its room as the page places it: nothing that fits, its marks split where they are even', () => {
    expect(pictureOverrun(square(1, 1), 20, 20, 15)).toBe(0);
    // 15 mm of paper and 4 mm past each side in a 20 mm room: 3 mm over, 1.5 out of each side.
    expect(pictureOverrun(square(4, 4), 20, 20, 15)).toBeCloseTo(1.5, 12);
    // All of it on one side: the paper against the far side of the room, its marks 4 mm out of the near one.
    expect(pictureOverrun(square(9, 0), 20, 20, 15)).toBeCloseTo(4, 12);
    // The worse way of the two.
    expect(pictureOverrun(square(0, 0, 4, 4), 30, 20, 15)).toBeCloseTo(1.5, 12);
    // At the scale its fit gives it, as little as it can.
    const fit = overrunFit(20, 1, line(0, 4), line(0, 4));
    expect(pictureOverrun(square(4, 4), 20, 20, fit)).toBeCloseTo(0, 9);
  });

  it('is the least scale the fit draws a picture at: what grows with it half the room, the way that lets it shrink more', () => {
    const grown = {
      ...square(0, 0),
      sides: { left: line(0.5, 0), right: line(0.5, 0), top: line(0, 0), bottom: line(0, 0) },
    };
    // Across, 2 per scale grows in 20 mm; down, the paper alone in 30 mm.
    expect(pictureFloor(grown, 20, 30)).toBeCloseTo(((1 - MARKS_FLOOR) * 20) / 2, 12);
    expect(pictureFloor(square(1, 1), 20, 30)).toBeCloseTo((1 - MARKS_FLOOR) * 20, 12);
  });
});

describe('frameFit', () => {
  const line = (grows: number, beyond: number) => ({ grows, beyond });
  /** A 400-unit square of paper, its pen 0.66 mm past each edge, and past that what each side's marks reach. */
  const square = (reach: { grows: number; beyond: number }) => {
    const side = { grows: reach.grows, beyond: Math.max(0.66, reach.beyond) };
    return {
      kind: 'paper' as const,
      width: 400 + 2 * reach.grows,
      height: 400 + 2 * reach.grows,
      frame: { width: 400, height: 400 },
      ink: 0.66,
      marks: { width: 2 * side.beyond, height: 2 * side.beyond },
      sides: { left: side, right: side, top: side, bottom: side },
    };
  };

  it('fits a picture by its paper and its pen, as pictureFit fits one with nothing past its paper, to the bit', () => {
    const bare = square(line(0, 0));
    for (const [across, down] of [
      [48, 75],
      [62, 40],
      [12, 12],
    ] as const) {
      expect(frameFit(bare, across, down)).toBe(pictureFit(bare, across, down));
    }
    expect(frameFit(bare, 48, 75)).toBeCloseTo((48 - 2 * 0.66) / 400, 12);
    expect(frameFit(null, 48, 75)).toBeNull();
  });

  it('leaves out whatever its marks reach past it, which pictureFit draws it smaller for', () => {
    // The whale's step 6: four arrows reaching 37 units past each edge, their heads 1.2 mm past that.
    const arrowed = square(line(37, 1.2));
    expect(frameFit(arrowed, 48, 75)).toBe(frameFit(square(line(0, 0)), 48, 75));
    expect(pictureFit(arrowed, 48, 75)!).toBeLessThan(0.87 * frameFit(arrowed, 48, 75)!);
  });
});

describe('overrunFit', () => {
  const line = (grows: number, beyond: number) => ({ grows, beyond });

  it('fits marks even on both sides as it always did: as large as fits, else the floor (third review)', () => {
    // A unit frame, past each side a tenth of it and a mm: 1.2 × scale + 2 in all.
    expect(overrunFit(20, 1, line(0.1, 1), line(0.1, 1))).toBeCloseTo((20 - 2) / 1.2, 9);
    // Marks of 15 mm in a room of 20: the floor, what grows with the paper half the room.
    expect(overrunFit(20, 1, line(0.1, 7.5), line(0.1, 7.5))).toBeCloseTo(
      (20 * (1 - MARKS_FLOOR)) / 1.2,
      9
    );
    // Nothing past it: the paper fills the room.
    expect(overrunFit(20, 1, line(0, 0), line(0, 0))).toBeCloseTo(20, 9);
  });

  it('leaves a glyph larger than its paper the room where it is centred, and centres it where it is not (third review)', () => {
    // A glyph 11.6 mm tall, as large past either side as the paper is small: the paper fills its room.
    expect(overrunFit(10.2, 1, line(-0.5, 5.8), line(-0.5, 5.8))).toBeCloseTo(10.2, 9);
    // At the paper's foot it reaches past the top by 0.95 of the paper less, the bottom by 0.05: the paper
    // as large as lets it be centred, 1 + 0.9 of it in the room.
    expect(overrunFit(10.2, 1, line(-0.95, 5.8), line(-0.05, 5.8))).toBeCloseTo(10.2 / 1.9, 9);
    // Hanging wholly below the paper, it can be centred by no scale: the paper shrinks to its floor.
    expect(overrunFit(10, 1, line(0, 0), line(0, 8))).toBeCloseTo(10 * (1 - MARKS_FLOOR), 9);
  });

  it('counts a lip either side the reach may hang into for nothing', () => {
    // 2 mm past the bottom of a room of 10, with a lip of 1 mm: the paper 9 mm.
    expect(overrunFit(10, 1, line(0, 0), line(0, 2), 1)).toBeCloseTo(9, 9);
  });
});

describe('layoutDiagramPages', () => {
  it('puts every step in exactly one cell, in order, across pages, and no text below its cell', () => {
    const sizes: DiagramPageSetup['size'][] = ['a4', 'a5', 'b5-jis', 'letter'];
    for (const size of sizes) {
      for (const orientation of ['portrait', 'landscape'] as const) {
        for (const layoutKind of ['grid', 'flow'] as const) {
          for (const [columns, rows] of [
            [2, 1],
            [3, 3],
            [5, 6],
          ] as const) {
            // Square, tall and wide models, with no text, a line or a long instruction.
            const shapes = [paper(400), paper(200, 600), paper(600, 150)];
            const list = steps(23, (index) => ({
              text: index % 4 === 3 ? '' : index % 3 ? SHORT : LONG,
              picture: shapes[index % shapes.length]!,
            }));
            const result = layout(list, { size, orientation, layout: layoutKind, columns, rows });
            const placed = result.pages.flatMap((page) => page.cells.map((cell) => cell.stepId));
            expect(placed).toEqual(list.map((s) => s.id));
            for (const cell of result.pages.flatMap((page) => page.cells)) {
              // Every picture fits the room it is drawn in, at its scale.
              const drawn = drawnOf(cell, list.find((each) => each.id === cell.stepId)!.picture)!;
              expect(drawn.w).toBeLessThanOrEqual(cell.drawMm.w + 1e-9);
              expect(drawn.h).toBeLessThanOrEqual(cell.drawMm.h + 1e-9);
            }
            for (const page of result.pages) {
              for (const cell of page.cells) {
                const lastBaseline =
                  cell.text.firstBaseline + (cell.text.lines.length - 1) * STEP_TEXT_LEADING_MM;
                if (cell.text.lines.length > 0)
                  expect(lastBaseline).toBeLessThanOrEqual(cell.cellMm.y + cell.cellMm.h + 1e-9);
                // The picture box and the room it is drawn in are inside the cell, under the number, over the text.
                expect(cell.pictureMm.x).toBeGreaterThanOrEqual(cell.cellMm.x - 1e-9);
                expect(cell.pictureMm.x + cell.pictureMm.size).toBeLessThanOrEqual(
                  cell.cellMm.x + cell.cellMm.w + 1e-9
                );
                expect(cell.pictureMm.y).toBeGreaterThan(cell.numberAt!.y);
                expect(cell.drawMm.x).toBeGreaterThanOrEqual(cell.cellMm.x - 1e-9);
                expect(cell.drawMm.x + cell.drawMm.w).toBeLessThanOrEqual(
                  cell.cellMm.x + cell.cellMm.w + 1e-9
                );
                expect(cell.drawMm.h).toBeGreaterThanOrEqual(cell.pictureMm.size - 1e-9);
                // Never past the cell further than the box itself (12 mm at least) already is: a flow step's box
                // kept to a hundredth of a mm, as its page's arrangement keeps it.
                const floor = Math.max(
                  cell.cellMm.y + cell.cellMm.h,
                  cell.pictureMm.y + cell.pictureMm.size
                );
                expect(cell.drawMm.y + cell.drawMm.h).toBeLessThanOrEqual(
                  floor + (layoutKind === 'flow' ? 0.01 : 1e-9)
                );
                if (cell.text.lines.length > 0)
                  expect(cell.text.firstBaseline).toBeGreaterThan(cell.drawMm.y + cell.drawMm.h);
                // Every line fits its slot.
                for (const line of cell.text.lines)
                  expect(line.widthMm).toBeLessThanOrEqual(cell.text.widthMm + 1e-9);
              }
            }
          }
        }
      }
    }
  });

  it('keeps every line inside its slot with the fonts’ own advances too', () => {
    const read = (path: string) =>
      readFontMetrics(readFileSync(resolve(process.cwd(), 'src/diagram/fonts', path)));
    const fonts: Partial<Record<string, FontMetrics>> = {
      'latin-400': read('NotoSans-Regular.ttf'),
      'latin-700': read('NotoSans-Bold.ttf'),
      'sc-400': read('fixtures/NotoSansSC-Regular.fixture.ttf'),
    };
    const setter = fontTextSetter((key, weight) => fonts[`${key}-${weight}`] ?? null, 'sc');
    const CJK = '将底角向上折至顶角，压实折痕后展开。将底角向上折至顶角，压实折痕后展开。';
    for (const [columns, rows] of [
      [2, 1],
      [3, 3],
      [5, 6],
    ] as const) {
      const list = steps(12, (index) => ({ text: [SHORT, LONG, CJK][index % 3]! }));
      const result = layoutDiagramPages(
        list,
        { ...DEFAULT_PAGE_SETUP, layout: 'grid', columns, rows },
        CRANE,
        setter
      );
      for (const cell of result.pages.flatMap((page) => page.cells)) {
        for (const line of cell.text.lines)
          expect(line.widthMm).toBeLessThanOrEqual(cell.text.widthMm + 1e-9);
        const last = cell.text.firstBaseline + (cell.text.lines.length - 1) * STEP_TEXT_LEADING_MM;
        if (cell.text.lines.length > 0)
          expect(last).toBeLessThanOrEqual(cell.cellMm.y + cell.cellMm.h + 1e-9);
      }
    }
  });

  it('starts a new page at a step that asks for one', () => {
    const list = steps(5, (index) => ({ breakBefore: index === 2 }));
    const result = layout(list);
    expect(result.pages.map((page) => page.cells.map((cell) => cell.number))).toEqual([
      [1, 2],
      [3, 4, 5],
    ]);
    // A break on a page's first step is no extra page.
    expect(layout(steps(2, (index) => ({ breakBefore: index === 0 }))).pages).toHaveLength(1);
  });

  it('fits each step, keeping the paper one scale while it can, a taller model running taller', () => {
    // Zach's crane in paper units: the square base, its kite, the bird base taller than both, no words under it.
    const list = [
      step(0, { picture: paper(283, 285) }),
      step(1, { picture: paper(283, 285) }),
      step(2, { picture: paper(166, 403), text: '' }),
    ];
    const result = layout(list);
    const [base, kite, bird] = result.pages[0]!.cells;
    expect(kite!.mmPerUnit).toBe(base!.mmPerUnit);
    expect(bird!.mmPerUnit).toBe(base!.mmPerUnit);
    for (const cell of [base, kite, bird]) expect(cell!.scaleReduced).toBe(false);
    // The bird base is drawn taller than its box at the run's scale, not shrunk into it.
    expect(bird!.drawMm.h).toBeCloseTo(403 * bird!.mmPerUnit!, 9);
    expect(bird!.drawMm.h).toBeGreaterThan(bird!.pictureMm.size);
    // The square base alone would be drawn larger: the run gave a little for the bird base.
    const alone = layout([list[0]!]).pages[0]!.cells[0]!;
    expect(alone.mmPerUnit!).toBeGreaterThan(base!.mmPerUnit!);
  });

  it('zooms in where the model stays much smaller, and draws pictures with no paper by their frames', () => {
    const small = (index: number) => step(index, { picture: paper(150) });
    const list = [
      step(0, { picture: paper(400) }),
      step(1, { picture: paper(400) }),
      small(2),
      small(3),
      small(4),
    ];
    const [a, b, c, d] = layout(list).pages[0]!.cells;
    expect(b!.mmPerUnit).toBe(a!.mmPerUnit);
    expect(c!.mmPerUnit! / a!.mmPerUnit!).toBeGreaterThan(2);
    expect(d!.mmPerUnit).toBe(c!.mmPerUnit);
    expect(c!.scaleReduced).toBe(false);
    // Smaller for one step only: drawn at its neighbours' scale.
    const blip = layout([
      step(0, { picture: paper(400) }),
      small(1),
      step(2, { picture: paper(400) }),
    ]).pages[0]!.cells;
    expect(new Set(blip.map((cell) => cell.mmPerUnit)).size).toBe(1);
    // Uploads keep one frame among themselves, apart from the paper.
    const mixed = layout([
      step(0, { picture: upload(1, 0.5) }),
      step(1, { picture: paper(400) }),
      step(2, { picture: upload(1, 1) }),
    ]);
    const [wide, cp, square] = mixed.pages[0]!.cells;
    expect(wide!.frameMm).toBe(square!.frameMm);
    expect(wide!.mmPerUnit).toBeNull();
    expect(cp!.frameMm).toBeNull();
  });

  it('draws a step that needs much more room smaller alone between steps that do not, and starts a run when it lasts', () => {
    const run = [step(0, { picture: paper(400) }), step(1, { picture: paper(400) })];
    const once = layout([
      ...run,
      step(2, { picture: paper(400, 900) }),
      step(3, { picture: paper(400) }),
      step(4, { picture: paper(400) }),
    ]);
    const [a, , far, after] = once.pages[0]!.cells;
    expect(far!.mmPerUnit!).toBeLessThan(a!.mmPerUnit! * 0.6);
    expect(after!.mmPerUnit).toBe(a!.mmPerUnit);
    // Unfolded for good: the steps from it are a run of their own.
    const unfolded = layout([
      ...run,
      step(2, { picture: paper(400, 900) }),
      step(3, { picture: paper(400, 900) }),
    ]);
    const [, , first, second] = unfolded.pages[0]!.cells;
    expect(first!.scaleReduced).toBe(false);
    expect(second!.mmPerUnit).toBe(first!.mmPerUnit);
  });

  it('gives marks that keep their pt size up to their floor of the room, and where marks lie always', () => {
    // A square picture's room is its cell's width less the gutter: under the height its short text leaves.
    const room = (cell: LayoutCell) => cell.drawMm.w;
    // Letters 10 mm across past a 400-unit sheet: they take 10 mm, the sheet the rest.
    const near = layout([step(0, { picture: marked(400, 400, { width: 10, height: 10 }) })])
      .pages[0]!.cells[0]!;
    expect(near.mmPerUnit! * 400).toBeCloseTo(room(near) - 10, 6);
    // Letters wider than the room: the sheet keeps its floor's share of it, the letters reach out.
    const over = layout([step(0, { picture: marked(400, 400, { width: 200, height: 200 }) })])
      .pages[0]!.cells[0]!;
    expect(over.mmPerUnit! * 400).toBeCloseTo(room(over) * (1 - MARKS_FLOOR), 6);
    // A mark lying far from the picture grows with it: the picture shrinks as far as it must, no floor.
    const far = layout([step(0, { picture: marked(1600, 400, { width: 0, height: 0 }) })]).pages[0]!
      .cells[0]!;
    expect(far.mmPerUnit! * 1600).toBeCloseTo(far.drawMm.w, 6);
  });

  it('draws a picture whose box gave room to long text smaller alone, and never anything that is not a number', () => {
    const list = [
      step(0, { picture: paper(400) }),
      step(1, { picture: paper(400), text: `${LONG} ${LONG} ${LONG} ${LONG}` }),
      step(2, { picture: paper(400) }),
      step(3, {
        picture: {
          kind: 'paper',
          width: 0,
          height: Number.NaN,
          frame: { width: 0, height: 0 },
          marks: NO_MARKS,
        },
      }),
    ];
    const [a, long, c, broken] = layout(list).pages[0]!.cells;
    expect(c!.mmPerUnit).toBe(a!.mmPerUnit);
    expect(long!.scaleReduced).toBe(true);
    expect(long!.mmPerUnit!).toBeLessThan(a!.mmPerUnit!);
    expect(broken!.mmPerUnit).toBeNull();
    expect(broken!.drawMm.h).toBe(broken!.pictureMm.size);
  });

  it('gives a long instruction room from its picture, to half of it, then cuts it with "…"', () => {
    const fits = layout([step(0)]).pages[0]!.cells[0]!;
    const longer = layout([step(0, { text: LONG })]).pages[0]!.cells[0]!;
    expect(longer.pictureMm.size).toBeLessThan(fits.pictureMm.size);
    expect(longer.pictureMm.size).toBeGreaterThanOrEqual(fits.pictureMm.size * 0.5 - 1e-9);
    expect(longer.textOverflow).toBe(false);
    const endless = layout([step(0, { text: `${LONG} ${LONG} ${LONG} ${LONG}` })]).pages[0]!
      .cells[0]!;
    expect(endless.pictureMm.size).toBeCloseTo(fits.pictureMm.size * 0.5, 9);
    expect(endless.textOverflow).toBe(true);
    expect(endless.text.lines.at(-1)?.ellipsis).toBe(true);
    // Its picture is drawn smaller than the shared scale, alone.
    expect(endless.scaleReduced).toBe(true);
  });

  it('gives a short instruction its lines in a cell too small for them, and none it does not need', () => {
    // A4 landscape, six rows: at the full box the first baseline is below the
    // slot by more than a leading — the instruction must still be printed.
    const cell = layout([step(0)], { orientation: 'landscape', rows: 6 }).pages[0]!.cells[0]!;
    expect(cell.text.lines.map((line) => line.text)).toEqual([SHORT]);
    expect(cell.textOverflow).toBe(false);
    // Three to a row, every setup prints a short instruction whole; and no
    // setup leaves a cell with no text at all, even five to a row.
    for (const size of ['a4', 'a5', 'b5-jis', 'letter'] as const) {
      for (const orientation of ['portrait', 'landscape'] as const) {
        for (const layoutKind of ['grid', 'flow'] as const) {
          for (const rows of [1, 3, 6]) {
            const where = `${size} ${orientation} ${layoutKind} ${rows}`;
            const setup = { size, orientation, layout: layoutKind, rows };
            for (const placed of layout(steps(6), { ...setup, columns: 3 }).pages.flatMap(
              (page) => page.cells
            )) {
              expect(placed.text.lines.map((line) => line.text).join(' '), where).toBe(SHORT);
              expect(placed.textOverflow, where).toBe(false);
            }
            for (const placed of layout(steps(6), { ...setup, columns: 5 }).pages.flatMap(
              (page) => page.cells
            )) {
              expect(placed.text.lines.length, where).toBeGreaterThan(0);
            }
          }
        }
      }
    }
  });

  it('runs every other band back in flow, with a band that leaves the page where the sequence goes on', () => {
    const result = layout(steps(10), { layout: 'flow', stepsPerPage: 6, orientation: 'landscape' });
    const [first, second] = result.pages;
    // The left page ends its bands at the spine (`diagram-flow-packing.md`, odd bands on a page that hands
    // over): the first read left to right from the top left, the next back, the last on to the spine.
    const bands = [...new Set(first!.cells.map((cell) => cell.band!))];
    expect(bands.length % 2).toBe(1);
    for (const band of bands) {
      const xs = first!.cells
        .filter((cell) => cell.band === band && !cell.bend)
        .map((cell) => cell.cellMm.x);
      expect(xs).toEqual([...xs].sort((a, b) => (band % 2 === 1 ? b - a : a - b)));
    }
    expect(first!.cells.map((cell) => cell.rightToLeft)).toEqual(
      first!.cells.map((cell) => cell.band! % 2 === 1)
    );
    expect(first!.band?.curves.at(-1)?.to).toMatchObject({ x: result.paper.widthMm + 10 });
    expect(second!.band?.from).toMatchObject({ x: -10 });
    expect(layout(steps(3), { layout: 'flow', showPath: false }).pages[0]!.band).toBeNull();
  });

  it('numbers pages from the first number, each at its outer corner', () => {
    const result = layout(steps(12), { pageNumbers: { enabled: true, first: 4 } });
    expect(result.pages.map((page) => [page.number, page.side, page.pageNumberAt?.anchor])).toEqual(
      [
        [4, 'left', 'start'],
        [5, 'right', 'end'],
      ]
    );
    // The first page on the right: its number at the right, whatever it is.
    const right = layout(steps(12), { firstPageSide: 'right' });
    expect(right.pages.map((page) => [page.number, page.side, page.pageNumberAt?.anchor])).toEqual([
      [1, 'right', 'end'],
      [2, 'left', 'start'],
    ]);
    expect(
      layout(steps(1), { pageNumbers: { enabled: false, first: 1 } }).pages[0]!.pageNumberAt
    ).toBeNull();
  });

  it('cuts a title too long for the page with "…", inside its tab', () => {
    const long =
      'Traditional Crane, folded from one fifteen centimetre square with a colour change on both wings';
    const result = layout(steps(1), { size: 'a5' }, long);
    const { tab, line, textAt, rule } = result.title!;
    expect(line.ellipsis).toBe(true);
    expect(tab.x + tab.w).toBeLessThanOrEqual(result.paper.widthMm - result.paper.marginMm + 1e-9);
    expect(textAt.x + line.widthMm).toBeLessThanOrEqual(tab.x + tab.w + 1e-9);
    expect(rule.x2).toBeGreaterThanOrEqual(rule.x1);
  });

  it('sizes the title tab to the title, and has no header without one', () => {
    const titled = layout(steps(1), {}, 'Crane');
    expect(titled.title?.tab.w).toBeCloseTo(titled.title!.line.widthMm + 8, 9);
    expect(layout(steps(1), {}, '   ').title).toBeNull();
    expect(layout(steps(1), { showTitle: false }).title).toBeNull();
    // Without the header the cells start at the margin.
    expect(layout(steps(1), { showTitle: false }).pages[0]!.cells[0]!.cellMm.y).toBe(
      DEFAULT_PAGE_SETUP.marginMm
    );
  });

  it('runs the title tab and rule on past the paper’s edge on a page with no margin, for a print shop’s bleed', () => {
    const edge = layout(steps(1), { marginMm: 0 }, 'Crane');
    const { tab, textAt, rule } = edge.title!;
    expect(tab.x).toBeLessThan(-3);
    expect(tab.y).toBeLessThan(-3);
    // The tab's inner edges and its text stay where the paper puts them.
    expect(tab.x + tab.w).toBeCloseTo(edge.title!.line.widthMm + 8, 9);
    expect(tab.y + tab.h).toBeCloseTo(7, 9);
    expect(textAt.x).toBe(4);
    expect(rule.x2).toBeGreaterThan(edge.paper.widthMm + 3);
    // With a margin, nothing reaches the edge, and nothing runs past it.
    const kept = layout(steps(1), {}, 'Crane').title!;
    expect(kept.tab.x).toBe(DEFAULT_PAGE_SETUP.marginMm);
    expect(kept.rule.x2).toBe(layout(steps(1)).paper.widthMm - DEFAULT_PAGE_SETUP.marginMm);
  });

  it('lays out an empty diagram as one empty page', () => {
    const result = layout([]);
    expect(result.pages).toHaveLength(1);
    expect(result.pages[0]!.cells).toEqual([]);
  });
});

describe('the title block on the first page (`diagram-title-block.md`, section 2)', () => {
  const ON = { enabled: true, heightShare: 0.27 } as const;
  const flowLayout = (
    list: LayoutStep[],
    setup: Partial<DiagramPageSetup> = {},
    titles = CRANE,
    arrangements: Readonly<Record<string, DiagramPageArrangement>> = {}
  ) =>
    layoutDiagramPages(
      list,
      { ...DEFAULT_PAGE_SETUP, layout: 'flow', titleBlock: ON, ...setup },
      titles,
      estimateTextSetter,
      arrangements
    );
  const within = (
    box: { x: number; y: number; w: number; h: number },
    area: { x: number; y: number; w: number; h: number }
  ) =>
    box.x >= area.x - 0.01 &&
    box.x + box.w <= area.x + area.w + 0.01 &&
    box.y >= area.y - 0.01 &&
    box.y + box.h <= area.y + area.h + 0.01;

  it('packs the first flow page under the block, step 1 at the top left of what is left, and the other pages as every page', () => {
    const result = flowLayout(steps(20), { stepsPerPage: 9 });
    const [one, ...rest] = result.pages;
    const block = one!.titleBlock!.geometry.block;
    // Seven steps under the block (`firstPageCapacity`), in an area that starts 3 mm under it.
    expect(result.pages.map((page) => page.cells.length)).toEqual([7, 9, 4]);
    const area = packingArea(result.paper, block.h, FOOTER_MM);
    expect(area.y).toBeCloseTo(block.y + block.h + 3, 9);
    for (const cell of one!.cells) expect(within(cell.cellMm, area), cell.stepId).toBe(true);
    const first = one!.cells[0]!;
    expect(first.band).toBe(0);
    expect(first.cellMm.x).toBe(
      Math.min(...one!.cells.filter((cell) => cell.band === 0).map((cell) => cell.cellMm.x))
    );
    expect(one!.packing).toMatchObject({ packed: true, fits: true });
    // The other pages keep the area every page has, and no block.
    for (const page of rest) {
      expect(page.titleBlock).toBeUndefined();
      for (const cell of page.cells)
        expect(
          within(cell.cellMm, packingArea(result.paper, HEADER_MM, FOOTER_MM)),
          cell.stepId
        ).toBe(true);
    }
  });

  it('leaves the title tab to the other pages: the block carries the title, set large', () => {
    const result = flowLayout(steps(12), { stepsPerPage: 9 });
    expect(result.title).not.toBeNull();
    expect(result.pages.map((page) => Boolean(page.titleBlock))).toEqual([true, false]);
    expect(result.pages[0]!.titleBlock!.title).toMatchObject({
      sizeMm: 16,
      lines: [{ text: 'Crane' }],
    });
    // Off, or in a grid of one row with no room for it, there is no block, and page 1 keeps its tab.
    expect(
      flowLayout(steps(12), { titleBlock: { enabled: false, heightShare: 0.27 } }).pages[0]!
        .titleBlock
    ).toBeUndefined();
    expect(
      layout(steps(4), { rows: 1, columns: 4, titleBlock: ON }).pages[0]!.titleBlock
    ).toBeUndefined();
  });

  it('sets the header it is handed in the block: the subtitle, the credits and the note, the art at its sizes', () => {
    const block: TitleBlockLook = {
      subtitle: 'ORIGAMI DIAGRAM',
      credits: [{ label: 'AUTHOR', value: 'Traditional' }],
      note: 'Traditional\nDiagrams: Zach',
      sizes: { modelSize: 0.5, patternSize: 0.7 },
      art: true,
      modelOnly: false,
    };
    const set = flowLayout(steps(3), {}, { title: 'Crane', block }).pages[0]!.titleBlock!;
    expect(set.subtitle!.line.text).toBe('ORIGAMI DIAGRAM');
    expect(set.credits!.columns.map(({ label, value }) => [label.text, value.text])).toEqual([
      ['AUTHOR', 'Traditional'],
    ]);
    expect(set.note!.lines.map((line) => line.text)).toEqual(['Traditional', 'Diagrams: Zach']);
    const { block: band, pattern, model } = set.geometry;
    expect(pattern.w).toBeCloseTo(0.7 * band.h, 9);
    expect(model.h).toBeCloseTo(0.5 * band.h, 9);
  });

  it('holds the first page as packed whatever the title and the header: the block’s parts never change its area', () => {
    const list = steps(16);
    const packed = flowLayout(list, { stepsPerPage: 9 }).packed!;
    const cellsOf = (result: DiagramPagesLayout) =>
      result.pages[0]!.cells.map((cell) => [cell.stepId, cell.cellMm]);
    const header = (patch: Partial<TitleBlockLook>): TitleBlockLook => ({
      ...emptyTitleBlockLook(),
      ...patch,
    });
    const looks = [
      header({}),
      header({
        subtitle: 'ORIGAMI DIAGRAM',
        credits: [{ label: 'AUTHOR', value: 'Traditional' }],
        note: 'Design: traditional',
      }),
      header({
        credits: Array.from({ length: 9 }, () => ({
          label: 'RECOMMENDED SIZE',
          value: '60 cm × 60 cm',
        })),
        note: LONG.repeat(6),
      }),
      header({ sizes: { modelSize: 1, patternSize: 1 } }),
      header({ sizes: { modelSize: 0.3, patternSize: 0.3 } }),
    ];
    for (const titles of [
      { title: '' },
      ...looks.map((block) => ({ title: 'Crane, folded', block })),
    ]) {
      const again = flowLayout(list, { stepsPerPage: 9 }, titles, packed);
      expect(again.pages[0]!.packing!.packed, JSON.stringify(titles)).toBe(false);
      expect(cellsOf(again)).toEqual(cellsOf(flowLayout(list, { stepsPerPage: 9 }, CRANE, packed)));
      // Packed afresh, the same: the area is the band's alone.
      expect(cellsOf(flowLayout(list, { stepsPerPage: 9 }, titles))).toEqual(
        cellsOf(flowLayout(list, { stepsPerPage: 9 }))
      );
      expect(again.pages[0]!.titleBlock!.geometry.block).toEqual(
        flowLayout(list, { stepsPerPage: 9 }).pages[0]!.titleBlock!.geometry.block
      );
    }
    // Without the block, clearing the title takes the tab's room away, and page 1 is packed again.
    const off = { stepsPerPage: 9, titleBlock: { enabled: false, heightShare: 0.27 } };
    const tabbed = flowLayout(list, off).packed!;
    expect(flowLayout(list, off, { title: '' }, tabbed).pages[0]!.packing!.packed).toBe(true);
  });

  it('keeps an empty title’s room: the first page packs as it does under a title', () => {
    const cellsOf = (result: DiagramPagesLayout) =>
      result.pages[0]!.cells.map((cell) => cell.cellMm);
    const untitled = flowLayout(steps(9), { stepsPerPage: 9 }, { title: '' });
    expect(untitled.pages[0]!.titleBlock).toMatchObject({ title: null });
    expect(cellsOf(untitled)).toEqual(cellsOf(flowLayout(steps(9), { stepsPerPage: 9 })));
  });

  it('cuts a grid’s first page under the rows the block takes, every cell the size of every page’s', () => {
    for (const [rows, taken] of [
      [3, 1],
      [4, 1],
      [6, 2],
    ] as const) {
      const result = layout(steps(30), { columns: 3, rows, titleBlock: ON });
      const [one, two] = result.pages;
      const { block } = one!.titleBlock!.geometry;
      const cellH = (result.paper.heightMm - 2 * 12 - HEADER_MM - FOOTER_MM) / rows;
      expect(one!.cells).toHaveLength(3 * (rows - taken));
      expect(block.h).toBeCloseTo(HEADER_MM + taken * cellH, 9);
      // Its first row starts at the block's foot, under the rows it takes; each cell is every page's size.
      expect(one!.cells[0]!.cellMm.y).toBeCloseTo(block.y + block.h, 9);
      expect(one!.cells[0]!.cellMm.y).toBeCloseTo(two!.cells[0]!.cellMm.y + taken * cellH, 9);
      for (const cell of [...one!.cells, ...two!.cells]) {
        expect(cell.cellMm.w).toBeCloseTo(result.cellMm.w, 9);
        expect(cell.cellMm.h).toBeCloseTo(cellH, 9);
      }
      // The last row's foot where every page's is.
      expect(one!.cells.at(-1)!.cellMm.y).toBeCloseTo(two!.cells.at(-1)!.cellMm.y, 9);
    }
  });
});

describe('turns between steps on the page (D22)', () => {
  const over = (id: string): LayoutTurn => ({ id, turn: { kind: 'turn-over', axis: 'vertical' } });
  const centreOf = (cell: { pictureMm: { x: number; y: number; size: number } }) => ({
    x: cell.pictureMm.x + cell.pictureMm.size / 2,
    y: cell.pictureMm.y + cell.pictureMm.size / 2,
  });
  /** Whether a glyph `box` centred at `at` comes nearer than {@link GLYPH_CLEAR_MM} to a step's number, picture or caption as drawn. */
  const onAStep = (page: LayoutPage, at: { x: number; y: number }, box: { w: number; h: number }) =>
    page.cells.some((cell) =>
      (['number', 'picture', 'text'] as const).some((part) => {
        if (part === 'text' && cell.text.lines.length === 0) return false;
        const { x, y, w, h } = partBox(cell, part);
        const clear = GLYPH_CLEAR_MM - 1e-6;
        return !(
          at.x + box.w / 2 + clear <= x ||
          at.x - box.w / 2 - clear >= x + w ||
          at.y + box.h / 2 + clear <= y ||
          at.y - box.h / 2 - clear >= y + h
        );
      })
    );

  it('keeps a gutter between all the pictures of a diagram with a turn: one scale, a little smaller', () => {
    // Landscape A4 at 5 × 2: cells narrow enough that their width, not their height, sets the box.
    const setup = { orientation: 'landscape', columns: 5, rows: 2 } as const;
    const plain = layout(steps(4), setup);
    const turning = layout(
      steps(4, (index) => (index === 2 ? { turnsBefore: [over('turn-a')] } : {})),
      setup
    );
    const box = (result: typeof plain) => result.pages[0]!.cells[0]!.pictureMm.size;
    expect(box(turning)).toBeCloseTo(box(plain) - (TURN_GUTTER_MM - 6), 6);
    // Every picture, not only the two beside the turn.
    expect(new Set(turning.pages[0]!.cells.map((cell) => cell.pictureMm.size)).size).toBe(1);
  });

  it('prints a turn midway between two pictures on a row, at their height', () => {
    const result = layout(
      steps(3, (index) => (index === 1 ? { turnsBefore: [over('turn-a')] } : {}))
    );
    const [a, b] = result.pages[0]!.cells;
    const [turn] = result.pages[0]!.turns;
    expect(turn).toMatchObject({ id: 'turn-a', turn: { kind: 'turn-over' } });
    const right = a!.pictureMm.x + a!.pictureMm.size;
    expect(turn!.at.x).toBeCloseTo((right + b!.pictureMm.x) / 2, 6);
    expect(turn!.at.y).toBeCloseTo(centreOf(a!).y, 6);
  });

  it('prints one across a grid’s row or a page at the next picture’s leading edge, and one after the last at its trailing edge', () => {
    const list = steps(4, (index) =>
      index === 3 ? { turnsBefore: [over('turn-row')], turnsAfter: [over('turn-end')] } : {}
    );
    const result = layout(list, { columns: 3, rows: 3 });
    const cells = result.pages[0]!.cells;
    const byId = new Map(result.pages[0]!.turns.map((turn) => [turn.id, turn]));
    const fourth = cells[3]!;
    // Step 4 starts the second row: the turn before it sits at its left, half a gutter out.
    const gutter = fourth.cellMm.w - fourth.pictureMm.size;
    expect(byId.get('turn-row')!.at.x).toBeCloseTo(fourth.pictureMm.x - gutter / 2, 6);
    expect(byId.get('turn-row')!.at.y).toBeCloseTo(centreOf(fourth).y, 6);
    expect(byId.get('turn-end')!.at.x).toBeCloseTo(
      fourth.pictureMm.x + fourth.pictureMm.size + gutter / 2,
      6
    );
  });

  it('prints one across a flow page’s bend on the band, inside the margin, going the way of the band it leads into', () => {
    // Zach, 2026-10-06, the X-ray Heart's page 1: "the turn over step between
    // 3 and 4 should be rendered in the flow lane between steps 3 and 4, not
    // to the right of step 4." The prototype he chose stands it on the bend.
    const list = steps(9, (index) => (index > 0 ? { turnsBefore: [over(`turn-${index}`)] } : {}));
    const result = layout(list, { layout: 'flow', stepsPerPage: 9 });
    const page = result.pages[0]!;
    const { widthMm: W, marginMm: m } = result.paper;
    let bends = 0;
    for (const turn of page.turns) {
      const k = page.cells.findIndex((cell) => cell.stepId === turn.beforeStepId);
      const [before, next] = [page.cells[k - 1]!, page.cells[k]!];
      expect(turn.rightToLeft, turn.id).toBe(Boolean(next.rightToLeft));
      if (before.band === next.band || before.bend || next.bend) continue;
      bends += 1;
      // On the ribbon, whose band's edge comes no further out than the margin (Zach, 2026-10-13: the margin is kept
      // for marks like it; 2026-10-14, "(b4)"), so its glyph stands inside the margin too. Where along it: below.
      expect(laneDistance(page.band!, turn.at), turn.id).toBeLessThan(0.01);
      expect(turn.at.x - turn.box.w / 2, turn.id).toBeGreaterThanOrEqual(m - 1e-9);
      expect(turn.at.x + turn.box.w / 2, turn.id).toBeLessThanOrEqual(W - m + 1e-9);
    }
    expect(bends).toBeGreaterThan(0);
  });

  it('stands one across a flow page’s bend midway along the ribbon between the two pictures, however unlike they are', () => {
    // Zach, 2026-10-15, his crane's page 2: "it feels like the flip over / rotate symbol isn't placed correctly
    // between step 14 and 15 ... its really close to 14 - it should be equidistant between the two steps along the
    // ribbon path." Step 14, tall and narrow, ends its row hard by the margin; 15 starts the next further in. The
    // turn's middle is the bend's deepest point, halfway between the two in height, not halfway along the ribbon.
    const tall = paper(150, 600);
    const wide = paper(700, 300);
    const cases = [
      [paper(400), paper(400), tall, wide, paper(400), paper(400), tall, wide, paper(400)],
      [wide, paper(400), tall, paper(400), wide, tall, paper(400), wide, tall],
      [tall, tall, tall, wide, wide, wide, tall, tall, tall],
    ];
    let [midway, slid] = [0, 0];
    for (const [n, shapes] of cases.entries()) {
      const list = steps(9, (index) => ({
        picture: shapes[index]!,
        ...(index > 0 ? { turnsBefore: [over(`turn-${index}`)] } : {}),
      }));
      const page = layout(list, { layout: 'flow', stepsPerPage: 9 }).pages[0]!;
      for (const turn of page.turns) {
        const k = page.cells.findIndex((cell) => cell.stepId === turn.beforeStepId);
        const [before, next] = [page.cells[k - 1]!, page.cells[k]!];
        if (before.band === next.band || before.bend || next.bend) continue;
        const along = alongLane(page.band!, before, next, turn.at);
        const label = `case ${n} ${turn.id}: ${along.fromBefore.toFixed(2)} / ${along.toNext.toFixed(2)} mm`;
        // On the ribbon, clear of every step.
        expect(along.offLane, label).toBeLessThan(0.05);
        expect(onAStep(page, turn.at, turn.box), label).toBe(false);
        if (!onAStep(page, along.midway, turn.box)) {
          // Midway along it, from where it leaves the one picture to where it reaches the other.
          midway += 1;
          expect(Math.abs(along.fromBefore - along.toNext), label).toBeLessThan(0.25);
        } else {
          // Midway would stand it on a step's number, picture or caption: it slides along the ribbon off it.
          slid += 1;
        }
      }
    }
    expect(midway).toBeGreaterThan(2);
    expect(slid).toBeGreaterThan(0);
  });

  it('stands one between two steps on a flow row midway along the ribbon between their pictures, however unlike they are', () => {
    // Zach, 2026-10-15: "equidistant between the two steps along the ribbon path", within a row as across a bend.
    // The middle of the gutter between two boxes is that only where the two pictures fill their boxes alike: the
    // crane's 19 → 20 stood 16.9 mm along the ribbon from 19's picture and 9.7 mm from 20's.
    const tall = paper(150, 600);
    const wide = paper(700, 300);
    const cases = [
      [paper(400), tall, wide, paper(400), wide, tall, paper(400), tall, wide],
      [tall, wide, tall, wide, tall, wide, tall, wide, tall],
    ];
    let midway = 0;
    for (const [n, shapes] of cases.entries()) {
      const list = steps(9, (index) => ({
        picture: shapes[index]!,
        text: index % 3 === 0 ? LONG : SHORT,
        ...(index > 0 ? { turnsBefore: [over(`turn-${index}`)] } : {}),
      }));
      const page = layout(list, { layout: 'flow', stepsPerPage: 9 }).pages[0]!;
      for (const turn of page.turns) {
        const k = page.cells.findIndex((cell) => cell.stepId === turn.beforeStepId);
        const [before, next] = [page.cells[k - 1]!, page.cells[k]!];
        if (before.band !== next.band || before.bend || next.bend) continue;
        const along = alongLane(page.band!, before, next, turn.at);
        const label = `case ${n} ${turn.id}: ${along.fromBefore.toFixed(2)} / ${along.toNext.toFixed(2)} mm`;
        expect(along.offLane, label).toBeLessThan(0.05);
        if (onAStep(page, along.midway, turn.box)) continue;
        midway += 1;
        expect(Math.abs(along.fromBefore - along.toNext), label).toBeLessThan(0.25);
      }
    }
    expect(midway).toBeGreaterThan(4);
  });

  it('centres glyphs that stand clear nowhere along the ribbon on its middle all the same, over what they overlap', () => {
    // Zach, 2026-10-15, the crane's enlarge arrow before step 24: "the middle of the arrow should kinda be sitting
    // over the green centre", not moved off the ribbon to clear a caption and a number. Fourteen turn-overs stacked
    // (98 mm) stand clear nowhere along most stretches between two pictures.
    const stack = Array.from({ length: 14 }, (_, n) => over(`turn-${n}`));
    const plain = layout(steps(9), { layout: 'flow', stepsPerPage: 9 }).pages[0]!;
    const { widthMm: W, heightMm: H } = layout(steps(9), { layout: 'flow', stepsPerPage: 9 }).paper;
    let centred = 0;
    for (const k of plain.cells.keys()) {
      if (k === 0) continue;
      const list = steps(9, (index) => (index === k ? { turnsBefore: stack } : {}));
      const page = layout(list, { layout: 'flow', stepsPerPage: 9 }).pages[0]!;
      const [before, next] = [page.cells[k - 1]!, page.cells[k]!];
      const [first, last] = [page.turns[0]!, page.turns.at(-1)!];
      const size = {
        w: Math.max(...page.turns.map((turn) => turn.box.w)),
        h: last.at.y + last.box.h / 2 - (first.at.y - first.box.h / 2),
      };
      const middle = {
        x: first.at.x,
        y: (first.at.y - first.box.h / 2 + last.at.y + last.box.h / 2) / 2,
      };
      const along = alongLane(page.band!, before, next, middle);
      const onPaper = (at: { x: number; y: number }) =>
        at.x >= TURN_GUTTER_MM / 2 &&
        at.x <= W - TURN_GUTTER_MM / 2 &&
        at.y >= size.h / 2 &&
        at.y <= H - size.h / 2;
      if (along.stretch.some((point) => onPaper(point) && !onAStep(page, point, size))) continue;
      centred += 1;
      const label = `step ${k}: ${along.fromBefore.toFixed(2)} / ${along.toNext.toFixed(2)} mm, ${along.offLane.toFixed(2)} mm off`;
      expect(along.offLane, label).toBeLessThan(0.05);
      expect(Math.abs(along.fromBefore - along.toNext), label).toBeLessThan(0.25);
    }
    expect(centred).toBeGreaterThan(1);
  });

  it('faces a glyph across a bend the way the ribbon heads where it stands: the row it leaves before the bend’s deepest point, the next from there on', () => {
    // Zach, 2026-10-15, the crane's 2 → 3 turn-over, moved midway along the ribbon to before the bend: "Now the
    // turnover symbol between two and three is backwards". It faced the row it leads into, as it did at the bend's
    // deepest point, where the ribbon runs upright and that is the way on; before that point the ribbon still heads
    // the way of the row it leaves.
    const tall = paper(150, 600);
    const wide = paper(700, 300);
    const cases = [
      [paper(400), paper(400), tall, wide, paper(400), paper(400), tall, wide, paper(400)],
      [wide, paper(400), tall, paper(400), wide, tall, paper(400), wide, tall],
      [tall, tall, tall, wide, wide, wide, tall, tall, tall],
      [wide, wide, paper(250), tall, tall, wide, wide, paper(250), tall],
      [paper(250), paper(250), paper(250), tall, paper(400), tall, wide, wide, wide],
    ];
    let [leaving, entering] = [0, 0];
    for (const [n, shapes] of cases.entries()) {
      const list = steps(9, (index) => ({
        picture: shapes[index]!,
        ...(index > 0 ? { turnsBefore: [over(`turn-${index}`)] } : {}),
      }));
      const page = layout(list, { layout: 'flow', stepsPerPage: 9 }).pages[0]!;
      for (const turn of page.turns) {
        const k = page.cells.findIndex((cell) => cell.stepId === turn.beforeStepId);
        const [before, next] = [page.cells[k - 1]!, page.cells[k]!];
        if (before.band === next.band || before.bend || next.bend) continue;
        const along = alongLane(page.band!, before, next, turn.at);
        // The bend's deepest point: where the lane stands furthest out toward the side the row before reads to.
        const outward = before.rightToLeft ? -1 : 1;
        const deepest = along.stretch.reduce((best, point) =>
          outward * point.x > outward * best.x ? point : best
        );
        const label = `case ${n} ${turn.id}: ${(along.s - deepest.s).toFixed(2)} mm from the deepest point, heading ${along.across.toFixed(2)} across`;
        if (along.s < deepest.s - 0.5) {
          leaving += 1;
          expect(turn.rightToLeft, label).toBe(Boolean(before.rightToLeft));
        } else {
          entering += 1;
          expect(turn.rightToLeft, label).toBe(Boolean(next.rightToLeft));
        }
        // Never against a ribbon that runs more across the page than up or down it there.
        if (Math.abs(along.across) > Math.SQRT1_2)
          expect(turn.rightToLeft, label).toBe(along.across < 0);
      }
    }
    expect(leaving).toBeGreaterThan(0);
    expect(entering).toBeGreaterThan(0);
  });

  it('stands one across a bend midway along the ribbon past a step dragged off its home, clear of the steps as drawn', () => {
    // Zach's crane, page 2: every step placed by hand, step 15 dragged 32.5 mm in from where the layout put it. The
    // ribbon follows the pictures as placed; the glyph on it keeps clear of them as drawn, not of where 15 would
    // have stood, which is empty paper.
    const list = steps(9, (index) => (index > 0 ? { turnsBefore: [over(`turn-${index}`)] } : {}));
    const plain = layout(list, { layout: 'flow', stepsPerPage: 9 }).pages[0]!;
    const afterBends = plain.cells.flatMap((cell, k) => {
      const before = plain.cells[k - 1];
      return before && before.band !== cell.band && !before.bend && !cell.bend ? [k] : [];
    });
    expect(afterBends.length).toBeGreaterThan(0);
    let homeInTheWay = 0;
    for (const along of [20, 30, 40]) {
      const placed = list.map((step, k) =>
        afterBends.includes(k)
          ? { ...step, place: { frame: [along, 0] as [number, number] } }
          : step
      );
      const page = layout(placed, { layout: 'flow', stepsPerPage: 9 }).pages[0]!;
      for (const k of afterBends) {
        const [before, next] = [page.cells[k - 1]!, page.cells[k]!];
        const turn = page.turns.find((each) => each.beforeStepId === next.stepId)!;
        const measured = alongLane(page.band!, before, next, turn.at);
        const label = `${along} mm, ${turn.id}: ${measured.fromBefore.toFixed(2)} / ${measured.toNext.toFixed(2)} mm`;
        expect(onAStep(page, turn.at, turn.box), label).toBe(false);
        if (onAStep(page, measured.midway, turn.box)) continue;
        // Where it stood at home, the step would have been in the way.
        const home = plain.cells[k]!;
        const { x, y, w, h } = partBox(home, 'picture');
        const [hw, hh] = [turn.box.w / 2 + GLYPH_CLEAR_MM, turn.box.h / 2 + GLYPH_CLEAR_MM];
        const { midway } = measured;
        if (
          midway.x + hw > x &&
          midway.x - hw < x + w &&
          midway.y + hh > y &&
          midway.y - hh < y + h
        )
          homeInTheWay += 1;
        expect(measured.offLane, label).toBeLessThan(0.05);
        expect(Math.abs(measured.fromBefore - measured.toNext), label).toBeLessThan(0.25);
      }
    }
    expect(homeInTheWay).toBeGreaterThan(0);
  });

  describe.each(['stacked', 'spine', 'outer edge'] as const)(
    'a page break at the %s',
    (boundary) => {
      const stacked = boundary === 'stacked';
      const count = stacked ? 3 : 1;
      const setup: DiagramPageSetup = {
        ...NO_BLOCK_SETUP,
        layout: 'flow',
        flowContinuation: stacked ? 'stacked' : 'spread',
        firstPageSide: boundary === 'spine' ? 'left' : 'right',
        stepsPerPage: 3,
      };
      const rotation: LayoutTurn = {
        id: 'rotate',
        turn: { kind: 'rotate', rotate: { amount: 'quarter', direction: 'ccw' } },
      };
      describe.each([over('flip'), rotation])('$turn.kind', (glyph) => {
        it.each([
          { side: 'outgoing', owner: 0 },
          { side: 'incoming', owner: 1 },
        ])('prints once on the longer $side ribbon', ({ owner }) => {
          const moved = owner === 0 ? count - 1 : count;
          const offset = owner === 0 ? -55 : 65;
          const list = steps(count * 2, (index) => ({
            text: '',
            turnsBefore: index === count ? [glyph] : [],
            ...(stacked ? {} : { pageSteps: count }),
            place: stacked
              ? { frame: [0, index === moved ? offset : 0] }
              : { scale: { mmPerUnit: 0.06 }, frame: [owner === 0 ? 45 : 115, 0] },
          }));
          const result = layoutDiagramPages(list, setup, CRANE, estimateTextSetter);
          // Walk from each paper edge toward its picture, measuring the visible part of the printed curve.
          const sections = result.pages.map((page, index) => {
            const band = page.band!;
            const outgoing = index === 0;
            const picture = partBox(outgoing ? page.cells.at(-1)! : page.cells[0]!, 'picture');
            const curve = outgoing ? band.curves.length - 2 : 1; // Skip the bleed beyond the paper.
            const from = curveStart(band, curve);
            const samples: { x: number; y: number; length: number }[] = [];
            let length = 0;
            for (let n = 0; n <= 2000; n++) {
              const p = curvePoint(from, band.curves[curve]!, outgoing ? 1 - n / 2000 : n / 2000);
              if (
                p.x >= picture.x &&
                p.x <= picture.x + picture.w &&
                p.y >= picture.y &&
                p.y <= picture.y + picture.h
              )
                break;
              const prev = samples.at(-1);
              if (prev) length += Math.hypot(p.x - prev.x, p.y - prev.y);
              samples.push({ ...p, length });
            }
            return { length, middle: samples.find((p) => p.length >= length / 2)! };
          });
          expect(sections[owner]!.length).toBeGreaterThan(sections[1 - owner]!.length);
          expect(result.pages.flatMap((page) => page.turns)).toHaveLength(1);
          const page = result.pages[owner]!;
          const [turn] = page.turns;
          expect(turn).toMatchObject({
            ...glyph,
            beforeStepId: `step-${count}`,
            rightToLeft: (owner === 0 ? page.cells.at(-1)! : page.cells[0]!).rightToLeft,
          });
          const { middle } = sections[owner]!;
          expect(Math.hypot(turn!.at.x - middle.x, turn!.at.y - middle.y)).toBeLessThan(0.15);
          const hidden = layoutDiagramPages(
            list,
            { ...setup, showPath: false },
            CRANE,
            estimateTextSetter
          );
          expect(hidden.pages.map((page) => page.turns)).toEqual(
            result.pages.map((page) => page.turns)
          );
        });
      });
    }
  );

  it.each([
    { outgoingX: 161, incomingX: -8, dy: 25, room: 'a narrow gap' },
    { outgoingX: 170, incomingX: -12, dy: 4, room: 'less than half a glyph' },
  ])(
    'keeps the whole symbol on the printed curve when the spine leaves $room',
    ({ outgoingX, incomingX, dy }) => {
      const list = steps(2, (index) => ({
        text: '',
        pageSteps: 1,
        turnsBefore: index === 1 ? [over('flip')] : [],
        place: {
          scale: { mmPerUnit: 0.06 },
          frame: index === 0 ? [outgoingX, 0] : [incomingX, dy],
        },
      }));
      const result = layout(list, {
        layout: 'flow',
        firstPageSide: 'left',
        flowContinuation: 'spread',
      });
      const page = result.pages.find((p) => p.turns.length)!;
      const [turn] = page.turns;
      expect(turn!.at.x - turn!.box.w / 2).toBeGreaterThanOrEqual(0);
      expect(turn!.at.x + turn!.box.w / 2).toBeLessThanOrEqual(result.paper.widthMm);
      expect(laneDistance(page.band!, turn!.at)).toBeLessThan(0.05);
    }
  );

  it('uses the incoming ribbon when the last row runs away from the outer edge', () => {
    // Packed now, a right page with a page after it takes odd bands and runs its lane off the outer edge
    // (`handsLaneOn`). A page saved before `pack-10` may end its last band right to left, by the spine, and holds
    // so: page 1 as it packs as the diagram's only page, signed for the page with a page after it.
    const list = steps(12, (index) => (index === 6 ? { turnsBefore: [over('flip')] } : {}));
    const setup = {
      layout: 'flow',
      flowContinuation: 'spread',
      firstPageSide: 'right',
      stepsPerPage: 6,
      orientation: 'landscape',
    } as const;
    const alone = layout(list.slice(0, 6), setup).packed!['step-0']!;
    const { signature } = layout(list, setup).packed!['step-0']!;
    const result = layoutDiagramPages(
      list,
      { ...NO_BLOCK_SETUP, ...setup },
      { title: 'Crane' },
      estimateTextSetter,
      { 'step-0': { ...alone, signature } }
    );
    const [outgoing, incoming] = result.pages;
    expect(outgoing!.packing).toMatchObject({ packed: false });
    expect(outgoing!.cells.at(-1)!.rightToLeft).toBe(true);
    expect(outgoing!.band!.curves.at(-1)!.to.x).toBeLessThan(result.paper.widthMm);
    expect(outgoing!.turns).toEqual([]);
    const [turn] = incoming!.turns;
    expect(turn).toMatchObject({ id: 'flip', beforeStepId: 'step-6' });
    expect(laneDistance(incoming!.band!, turn!.at)).toBeLessThan(0.05);
    expect(turn!.at.x).toBeLessThan(partBox(incoming!.cells[0]!, 'picture').x);
  });

  it('prints a turn before the very first step at its leading edge', () => {
    const result = layout([step(0, { turnsBefore: [over('first')] })], { layout: 'flow' });
    const page = result.pages[0]!;
    const first = page.cells[0]!;
    const [turn] = page.turns;
    expect(turn!.at.x).toBeCloseTo(
      Math.max(TURN_GUTTER_MM / 2, first.cellMm.x - PACKED_TURN_GUTTER_MM / 2),
      6
    );
    expect(turn!.at.y).toBeCloseTo(first.drawMm.y + first.drawMm.h / 2, 6);
  });

  it('reads a flow band that runs right to left from its right, and says which way each turn’s band reads', () => {
    const list = steps(6, (index) =>
      index === 1
        ? { turnsBefore: [over('turn-first-row')] }
        : index === 2
          ? { turnsBefore: [over('turn-into')] }
          : index === 3
            ? { turnsBefore: [over('turn-a')] }
            : index === 4
              ? { turnsBefore: [over('turn-across')] }
              : index === 5
                ? { turnsAfter: [over('turn-end')] }
                : {}
    );
    const result = layout(list, { layout: 'flow', stepsPerPage: 6 });
    const page = result.pages[0]!;
    const byId = new Map(page.turns.map((turn) => [turn.id, turn]));
    // Each in the band of the step it comes before, or after the last; one across a bend reads as the ribbon
    // heads where it stands (`faces a glyph across a bend`). Between two steps of a band read right to left,
    // between their boxes, the later on the left.
    let backwards = 0;
    for (const turn of page.turns) {
      const k =
        turn.beforeStepId === null
          ? page.cells.length - 1
          : page.cells.findIndex((cell) => cell.stepId === turn.beforeStepId);
      const [before, next] = [page.cells[k - 1], page.cells[k]!];
      const acrossBend = Boolean(
        before &&
        turn.beforeStepId !== null &&
        (before.band !== next.band || before.bend || next.bend)
      );
      if (!acrossBend) expect(turn.rightToLeft, turn.id).toBe(Boolean(next.rightToLeft));
      else
        expect([Boolean(before!.rightToLeft), Boolean(next.rightToLeft)], turn.id).toContain(
          turn.rightToLeft
        );
      if (
        turn.beforeStepId === null ||
        !before ||
        before.band !== next.band ||
        before.bend ||
        next.bend ||
        !next.rightToLeft
      )
        continue;
      backwards += 1;
      expect(next.cellMm.x, turn.id).toBeLessThan(before.cellMm.x);
      expect(turn.at.x, turn.id).toBeGreaterThan(next.cellMm.x + next.cellMm.w);
      expect(turn.at.x, turn.id).toBeLessThan(before.cellMm.x);
    }
    expect(byId.size).toBe(5);
    expect(backwards).toBeGreaterThan(0);
    // A grid reads every row left to right.
    expect(
      layout(list, { columns: 2, rows: 3 }).pages[0]!.turns.every((turn) => !turn.rightToLeft)
    ).toBe(true);
  });

  it('stands several turns in one place one above another, each clear of the next, and keeps them on the paper', () => {
    const upright: LayoutTurn = { id: 'turn-b', turn: { kind: 'turn-over', axis: 'horizontal' } };
    const rotate: LayoutTurn = {
      id: 'turn-c',
      turn: { kind: 'rotate', rotate: { amount: 'quarter', direction: 'cw' } },
    };
    const list = steps(2, (index) =>
      index === 1 ? { turnsBefore: [over('turn-a'), upright, rotate] } : {}
    );
    const result = layout(list, { marginMm: 0 });
    const turns = result.pages[0]!.turns;
    expect(turns.map((turn) => turn.id)).toEqual(['turn-a', 'turn-b', 'turn-c']);
    expect(new Set(turns.map((turn) => turn.at.x)).size).toBe(1);
    // Each glyph's box, by how it stands: the top-to-bottom turn-over upright.
    expect(turns.map((turn) => turn.box)).toEqual(turns.map((turn) => turnGlyphMm(turn.turn)));
    expect(turns[1]!.box.h).toBeGreaterThan(turns[1]!.box.w);
    for (let n = 1; n < turns.length; n += 1) {
      const above = turns[n - 1]!;
      const below = turns[n]!;
      expect(below.at.y - below.box.h / 2 - (above.at.y + above.box.h / 2)).toBeCloseTo(
        TURN_STACK_CLEAR_MM,
        6
      );
    }
    // The stack is centred where one would be.
    const [a, b] = result.pages[0]!.cells;
    const top = turns[0]!.at.y - turns[0]!.box.h / 2;
    const bottom = turns[2]!.at.y + turns[2]!.box.h / 2;
    expect((top + bottom) / 2).toBeCloseTo((centreOf(a!).y + centreOf(b!).y) / 2, 6);
  });

  it('keeps every glyph off the pictures and on the paper, whatever the margin, grid or flow', () => {
    const rotate: LayoutTurn = {
      id: 'turn-r',
      turn: { kind: 'rotate', rotate: { amount: 'half', direction: 'ccw' } },
    };
    const shapes = [paper(400), paper(150, 600), paper(700, 200)];
    const list = steps(9, (index) => ({
      picture: shapes[index % shapes.length]!,
      ...(index === 0
        ? { turnsBefore: [over('turn-first')] }
        : index === 3
          ? { turnsBefore: [over('turn-row'), rotate] }
          : index === 8
            ? { turnsAfter: [over('turn-end')] }
            : {}),
    }));
    const clash = (
      box: { x: number; y: number; w: number; h: number },
      picture: { x: number; y: number; w: number; h: number }
    ) =>
      box.x < picture.x + picture.w &&
      picture.x < box.x + box.w &&
      box.y < picture.y + picture.h &&
      picture.y < box.y + box.h;
    const square = ({ x, y, size }: { x: number; y: number; size: number }) => ({
      x,
      y,
      w: size,
      h: size,
    });
    for (const pageLayout of ['grid', 'flow'] as const) {
      for (const marginMm of [0, 3, 5, 8, 12, 20, 30]) {
        const result = layout(list, { layout: pageLayout, marginMm });
        const { widthMm } = result.paper;
        for (const turn of result.pages[0]!.turns) {
          const box = {
            x: turn.at.x - turn.box.w / 2,
            y: turn.at.y - turn.box.h / 2,
            w: turn.box.w,
            h: turn.box.h,
          };
          expect(box.x, `${pageLayout} ${marginMm} ${turn.id}`).toBeGreaterThanOrEqual(0);
          expect(box.x + box.w, `${pageLayout} ${marginMm} ${turn.id}`).toBeLessThanOrEqual(
            widthMm
          );
          for (const cell of result.pages[0]!.cells) {
            expect(
              clash(box, square(cell.pictureMm)),
              `${pageLayout} ${marginMm} ${turn.id} over step ${cell.number}`
            ).toBe(false);
            // Nor the picture as it is drawn, wider or taller than its box.
            const picture = list.find((each) => each.id === cell.stepId)!.picture;
            expect(
              clash(box, drawnOf(cell, picture)!),
              `${pageLayout} ${marginMm} ${turn.id} over drawn ${cell.number}`
            ).toBe(false);
          }
        }
      }
    }
  });

  it('says which step each turn comes before, none for those after the last', () => {
    const list = steps(4, (index) =>
      index === 0
        ? { turnsBefore: [over('turn-a')] }
        : index === 3
          ? { turnsBefore: [over('turn-b')], turnsAfter: [over('turn-c')] }
          : {}
    );
    const turns = layout(list).pages[0]!.turns;
    expect(turns.map((turn) => [turn.id, turn.beforeStepId])).toEqual([
      ['turn-a', 'step-0'],
      ['turn-b', 'step-3'],
      ['turn-c', null],
    ]);
  });

  it('prints none on a diagram without turns, and keeps its pictures their size', () => {
    const result = layout(steps(3));
    expect(result.pages[0]!.turns).toEqual([]);
  });
});

describe('enlarged steps on the page (Revision 2)', () => {
  const ARROW = enlargeArrowMm(DEFAULT_DIAGRAM_STYLE);
  const SIZES = enlargeArrowSizes(DEFAULT_DIAGRAM_STYLE);
  /** A window `width` × `height` of its own units, its marks reaching `marks` mm past it. */
  const window = (width = 1, height = 1, marks = NO_MARKS): LayoutStep['picture'] => ({
    kind: 'zoom',
    width,
    height,
    frame: { width, height },
    marks,
  });
  /** An area on step `stepId`, 0.3 of its picture's frame across. */
  const from = (stepId: string, share = 0.3) => ({
    stepId,
    areaId: `area-${stepId}`,
    share,
    ...SIZES,
  });
  /** An enlarged step: its window, a frame 0.3 of its 400-unit picture across, Fill unless it says. */
  const enlarged = (zoom: Partial<LayoutZoom> = {}, picture = window()): Partial<LayoutStep> => ({
    picture,
    zoom: {
      arrowFrom: null,
      frameShare: 0.3,
      windowShare: 0.3,
      whole: { kind: 'paper', units: 400 },
      scale: null,
      ...zoom,
    },
  });
  const over = (id: string): LayoutTurn => ({ id, turn: { kind: 'turn-over', axis: 'vertical' } });
  const cellsOf = (result: ReturnType<typeof layout>) => result.pages.flatMap((page) => page.cells);
  const byId = (result: ReturnType<typeof layout>) =>
    new Map(cellsOf(result).map((cell) => [cell.stepId, cell]));

  it('keeps the other steps’ scales as they were: an enlarged step joins no Fit each run, paper or fitted', () => {
    // A tall upload and a short one, which share one run; and an enlarged step whose room is smaller than
    // either, which as a fitted picture would have taken their run down with it.
    const reaching = window(1, 1, { width: 20, height: 0 });
    const plain = steps(5, (index) =>
      index === 0 || index === 4
        ? { picture: upload(300, 400) }
        : index === 3
          ? { turnsAfter: [over('turn-end')] }
          : {}
    );
    const withZoom = [
      ...plain.slice(0, 3),
      step(9, enlarged({ arrowFrom: from('step-2') }, reaching)),
      ...plain.slice(3),
    ];
    const [before, after] = [byId(layout(plain)), byId(layout(withZoom))];
    for (const id of ['step-0', 'step-1', 'step-2', 'step-3', 'step-4']) {
      expect(after.get(id)!.mmPerUnit, id).toBe(before.get(id)!.mmPerUnit);
      expect(after.get(id)!.frameMm, id).toBe(before.get(id)!.frameMm);
    }
    // Only the enlarged step is drawn by its window, at a size of its own.
    const zoomed = after.get('step-9')!;
    expect(zoomed.mmPerUnit).toBeNull();
    expect(zoomed.frameMm).toBeGreaterThan(0);
    expect(zoomed.frameMm).not.toBe(after.get('step-0')!.frameMm);
  });

  it('fills its room under Fill, at most six times the area as it prints, and says how many times it prints', () => {
    const list = steps(3, (index) => (index === 1 ? enlarged({ arrowFrom: from('step-0') }) : {}));
    const result = layout(list);
    const [area, zoomed] = cellsOf(result);
    // The area: 0.3 of the 400-unit frame, at the area's step's scale.
    const areaMm = 0.3 * 400 * area!.mmPerUnit!;
    // Its window fills its room's width (the room is as wide as the gutter leaves).
    expect(zoomed!.frameMm).toBeCloseTo(zoomed!.drawMm.w, 6);
    expect(zoomed!.zoom).toEqual({
      asked: null,
      printed: expect.closeTo(zoomed!.frameMm! / areaMm, 9),
      reduced: false,
    });
    // A tiny area: six times it, no more.
    const tiny = cellsOf(
      layout(
        steps(3, (index) => (index === 1 ? enlarged({ arrowFrom: from('step-0', 0.02) }) : {}))
      )
    );
    expect(tiny[1]!.frameMm).toBeCloseTo(6 * 0.02 * 400 * tiny[0]!.mmPerUnit!, 6);
    expect(tiny[1]!.zoom!.printed).toBeCloseTo(6, 9);
    // An area larger than the room: Fill asks for it whole, the room holds less, and the read-out says so.
    const huge = cellsOf(
      layout(steps(3, (index) => (index === 1 ? enlarged({ arrowFrom: from('step-0', 1.5) }) : {})))
    );
    const hugeMm = 1.5 * 400 * huge[0]!.mmPerUnit!;
    expect(huge[1]!.frameMm).toBeCloseTo(huge[1]!.drawMm.w, 6);
    expect(huge[1]!.zoom).toEqual({
      asked: null,
      printed: expect.closeTo(huge[1]!.drawMm.w / hugeMm, 9),
      reduced: true,
    });
    expect(huge[1]!.zoom!.printed).toBeLessThan(1);
  });

  /** The paper a cell prints, mm²: its frame at its scale — a fitted picture's longer side at `frameMm`, an enlarged step's window `frameMm` across. */
  const paperArea = (cell: LayoutCell, picture: NonNullable<LayoutStep['picture']>) => {
    const { width, height } = picture.frame;
    const per =
      cell.mmPerUnit ??
      (picture.kind === 'zoom' ? cell.frameMm! : cell.frameMm! / Math.max(width, height));
    return width * per * height * per;
  };

  it('prints its paper under Fill as large as the steps either side of it, not as large as its room (Zach, 2026-12-09)', () => {
    // Long, flat models either side, as a whole model's views are, and a close-up its paper fills the window
    // of: as large as its room, it printed as wide as they do and twice their paper.
    const flat = upload(400, 150)!;
    for (const setup of [{}, { layout: 'flow' as const }]) {
      const list = steps(3, (index) =>
        index === 1 ? enlarged({ arrowFrom: from('step-0') }) : { picture: flat }
      );
      const [before, zoomed, after] = cellsOf(layout(list, setup));
      const around = (paperArea(before!, flat) + paperArea(after!, flat)) / 2;
      // A flow page keeps its scales as the store does, rounded.
      expect(paperArea(zoomed!, window()!) / around, setup.layout).toBeCloseTo(1, 4);
      expect(zoomed!.frameMm!, setup.layout).toBeLessThan(0.7 * before!.frameMm!);
      // Its read-out against its area as that prints: 0.3 of the flat step's frame.
      expect(zoomed!.zoom).toEqual({
        asked: null,
        printed: expect.closeTo(zoomed!.frameMm! / (0.3 * before!.frameMm!), 9),
        reduced: false,
      });
    }
  });

  it('prints its paper under Fill only as large as its room holds, where the steps either side are larger', () => {
    // A tall, narrow close-up between square steps: as large as their paper, it would stand twice their height.
    const narrow = window(0.25, 1);
    const list = steps(3, (index) =>
      index === 1 ? enlarged({ arrowFrom: from('step-0') }, narrow) : {}
    );
    const [before, zoomed, after] = cellsOf(layout(list));
    const square = paper(400)!;
    const around = (paperArea(before!, square) + paperArea(after!, square)) / 2;
    expect(paperArea(zoomed!, narrow!) / around).toBeLessThan(0.9);
    expect(zoomed!.frameMm!).toBeLessThan(1.5 * 400 * before!.mmPerUnit!);
    expect(zoomed!.zoom!.reduced).toBe(false);
  });

  it('prints a run of enlarged steps at one size, the run’s least room, and a long caption makes only its own step smaller', () => {
    const narrow = window(1, 1, { width: 16, height: 0 });
    const list = steps(5, (index) =>
      index === 1
        ? enlarged({ arrowFrom: from('step-0') })
        : index === 2
          ? enlarged({}, narrow)
          : index === 3
            ? { ...enlarged(), text: `${LONG} ${LONG} ${LONG}` }
            : {}
    );
    const cells = byId(layout(list));
    const [first, second, third] = ['step-1', 'step-2', 'step-3'].map((id) => cells.get(id)!);
    // The narrow one's room sets the run's size.
    expect(first!.frameMm).toBeCloseTo(second!.frameMm!, 9);
    expect(second!.frameMm).toBeCloseTo(second!.drawMm.w - 16, 6);
    expect(first!.zoom!.reduced).toBe(false);
    // The long caption took its picture's room: it alone is drawn smaller, and says so.
    expect(third!.frameMm).toBeLessThan(first!.frameMm!);
    expect(third!.zoom!.reduced).toBe(true);
    expect(third!.scaleReduced).toBe(true);
    // The step after the run is back at its own scale.
    expect(cells.get('step-4')!.mmPerUnit).toBe(cells.get('step-0')!.mmPerUnit);
  });

  it('prints at a typed Size times the area, past its room as a pin is, every other step where it was', () => {
    const sized = (last: number) =>
      steps(4, (index) =>
        index === 1
          ? enlarged({ arrowFrom: from('step-0'), scale: 2 })
          : index === 2
            ? enlarged({ scale: 2 })
            : index === 3
              ? enlarged({ scale: last })
              : {}
      );
    const cells = cellsOf(layout(sized(6)));
    const areaMm = 0.3 * 400 * cells[0]!.mmPerUnit!;
    expect(cells[1]!.frameMm).toBeCloseTo(2 * areaMm, 9);
    expect(cells[1]!.zoom).toEqual({ asked: 2, printed: expect.closeTo(2, 9), reduced: false });
    // The same Size after it: the same run, the same size.
    expect(cells[2]!.frameMm).toBeCloseTo(2 * areaMm, 9);
    // Six times the run's area is more than its room holds: drawn so all the same, as a size pinned by hand is
    // (Zach, 2026-10-12) — wider than the room, its caption pushed down under it, and nothing said of a room.
    expect(cells[3]!.frameMm).toBeCloseTo(6 * areaMm, 9);
    expect(cells[3]!.zoom).toEqual({ asked: 6, printed: expect.closeTo(6, 9), reduced: false });
    expect(cells[3]!.scaleReduced).toBe(false);
    expect(cells[3]!.drawMm.w).toBeCloseTo(6 * areaMm, 6);
    expect(cells[3]!.drawMm.w).toBeGreaterThan(cells[0]!.drawMm.w);
    expect(cells[3]!.text.firstBaseline).toBeGreaterThan(cells[3]!.drawMm.y + cells[3]!.drawMm.h);
    expect(cells[3]!.drawMm.y + cells[3]!.drawMm.h).toBeGreaterThan(
      cells[3]!.cellMm.y + cells[3]!.cellMm.h
    );
    // Nothing else moves for it: every other step is drawn as with a Size its room holds.
    const small = cellsOf(layout(sized(1.25)));
    const smallAreaMm = 0.3 * 400 * small[0]!.mmPerUnit!;
    expect(small[3]!.frameMm).toBeCloseTo(1.25 * smallAreaMm, 9);
    expect(small[3]!.drawMm.h).toBeLessThan(cells[3]!.drawMm.h);
    for (const at of [0, 1, 2]) expect(cells[at], `step ${at}`).toEqual(small[at]);
  });

  it('packs a fresh flow page for an enlarged step’s Size, however large: its box holds it as it prints', () => {
    // Six times the area is more than the reference cell's room: packed at it all the same, so Re-pack Page,
    // which packs as a fresh page does, gives a Size grown past its box room for it.
    const list = steps(4, (index) =>
      index === 1 ? enlarged({ arrowFrom: from('step-0'), scale: 6 }) : {}
    );
    const result = layout(list, { layout: 'flow', stepsPerPage: 4 });
    expect(result.pages[0]!.packing!.packed).toBe(true);
    const [area, zoomed] = cellsOf(result);
    const areaMm = 0.3 * 400 * area!.mmPerUnit!;
    // To the arrangement's rounding: a packed page keeps its scales to a ten-thousandth of a mm.
    expect(zoomed!.frameMm).toBeCloseTo(6 * areaMm, 3);
    expect(zoomed!.zoom).toEqual({ asked: 6, printed: expect.closeTo(6, 4), reduced: false });
    const { cellMm: box, drawMm: drawn } = zoomed!;
    expect(drawn.x).toBeGreaterThanOrEqual(box.x - 1e-6);
    expect(drawn.x + drawn.w).toBeLessThanOrEqual(box.x + box.w + 1e-6);
    expect(drawn.y + drawn.h).toBeLessThanOrEqual(box.y + box.h + 1e-6);
  });

  it('measures every step of a run against the run’s area, whatever Size it asks for', () => {
    // Zach, 2026-10-07: step 2 was captured from step 1, its frame half as large in their whole picture; a
    // Size on it, or on the step after it, is still so many times the area the run was enlarged from.
    const later = { frameShare: 0.15, windowShare: 0.15 };
    const list = steps(5, (index) =>
      index === 1
        ? enlarged({ arrowFrom: from('step-0') })
        : index === 2
          ? enlarged({ ...later, scale: 2 })
          : index === 3
            ? enlarged({ ...later, scale: 1.5 })
            : {}
    );
    const cells = byId(layout(list));
    const areaMm = 0.3 * 400 * cells.get('step-0')!.mmPerUnit!;
    expect(cells.get('step-2')!.frameMm).toBeCloseTo(2 * areaMm, 9);
    expect(cells.get('step-2')!.zoom).toEqual({
      asked: 2,
      printed: expect.closeTo(2, 9),
      reduced: false,
    });
    expect(cells.get('step-3')!.frameMm).toBeCloseTo(1.5 * areaMm, 9);
    expect(cells.get('step-3')!.zoom!.printed).toBeCloseTo(1.5, 9);
    // Fill after a Size, in the same run: held to six times the run's area, not its own frame's.
    const tiny = from('step-0', 0.02);
    const filled = byId(
      layout(
        steps(4, (index) =>
          index === 1 ? enlarged({ arrowFrom: tiny, scale: 2 }) : index === 2 ? enlarged(later) : {}
        )
      )
    );
    const tinyMm = 0.02 * 400 * filled.get('step-0')!.mmPerUnit!;
    expect(filled.get('step-1')!.frameMm).toBeCloseTo(2 * tinyMm, 9);
    expect(filled.get('step-2')!.frameMm).toBeCloseTo(6 * tinyMm, 9);
    expect(filled.get('step-2')!.zoom!.printed).toBeCloseTo(6, 9);
  });

  it('measures a run with no arrow by its frame as its whole picture would print among its neighbours', () => {
    const list = steps(3, (index) => (index === 1 ? enlarged({ scale: 2 }) : {}));
    const cells = cellsOf(layout(list));
    // Its 0.3 of a 400-unit picture, at the paper scale beside it, twice.
    expect(cells[1]!.frameMm).toBeCloseTo(2 * 0.3 * 400 * cells[0]!.mmPerUnit!, 9);
  });

  it('lets an enlarged step with no window yet join no run and part none', () => {
    // Seeded by Insert Step After between two steps of one Size, before its first picture: the run
    // goes on past it, the last step measured by the first's area, not by its own frame.
    const list = steps(4, (index) =>
      index === 1
        ? enlarged({ arrowFrom: from('step-0'), scale: 2 })
        : index === 2
          ? { picture: null, zoomPending: true }
          : index === 3
            ? enlarged({ scale: 2, frameShare: 0.15, windowShare: 0.15 })
            : {}
    );
    const cells = byId(layout(list));
    const areaMm = 0.3 * 400 * cells.get('step-0')!.mmPerUnit!;
    expect(cells.get('step-1')!.frameMm).toBeCloseTo(2 * areaMm, 9);
    expect(cells.get('step-3')!.frameMm).toBeCloseTo(2 * areaMm, 9);
    expect(cells.get('step-3')!.zoom).toEqual({
      asked: 2,
      printed: expect.closeTo(2, 9),
      reduced: false,
    });
    expect(cells.get('step-2')!.zoom).toBeUndefined();
    // A step that is not enlarged still ends the run: the step after it measures by its own frame.
    const parted = byId(
      layout(steps(4, (index) => (index === 2 ? { picture: null } : list[index]!)))
    );
    expect(parted.get('step-3')!.frameMm).toBeCloseTo(
      2 * 0.15 * 400 * parted.get('step-0')!.mmPerUnit!,
      9
    );
  });

  it('measures a turned frame by its own side, not its window’s', () => {
    // A rectangle turned in a window 1.25 times its longer side.
    const list = steps(2, (index) =>
      index === 1
        ? enlarged({ arrowFrom: from('step-0'), scale: 2, frameShare: 0.3, windowShare: 0.375 })
        : {}
    );
    const cells = cellsOf(layout(list));
    const areaMm = 0.3 * 400 * cells[0]!.mmPerUnit!;
    // The frame prints at twice the area: its window, 1.25 times that.
    expect(cells[1]!.frameMm).toBeCloseTo(1.25 * 2 * areaMm, 9);
    expect(cells[1]!.zoom!.printed).toBeCloseTo(2, 9);
  });

  describe('the enlarge arrow', () => {
    const arrowed = (
      count: number,
      areaAt: number,
      extra: (index: number) => Partial<LayoutStep> = () => ({})
    ) =>
      steps(count, (index) => ({
        ...(index === areaAt + 1 ? enlarged({ arrowFrom: from(`step-${areaAt}`) }) : {}),
        ...extra(index),
      }));

    it('keeps a turn’s gutter between all the pictures, and prints none where no arrow leads', () => {
      const setup = { orientation: 'landscape', columns: 5, rows: 2 } as const;
      const plain = layout(
        steps(4, (index) => (index === 2 ? enlarged() : {})),
        setup
      );
      const arrowedLayout = layout(arrowed(4, 1), setup);
      expect(plain.pages[0]!.zoomArrows).toEqual([]);
      expect(arrowedLayout.pages[0]!.cells[0]!.pictureMm.size).toBeCloseTo(
        plain.pages[0]!.cells[0]!.pictureMm.size - (TURN_GUTTER_MM - 6),
        6
      );
    });

    it('stands midway between two pictures on a row, at their height, alone there and so liftable', () => {
      const result = layout(arrowed(3, 0));
      const [a, b] = result.pages[0]!.cells;
      const [arrow] = result.pages[0]!.zoomArrows;
      expect(arrow).toMatchObject({
        beforeStepId: 'step-1',
        areaStepId: 'step-0',
        areaId: 'area-step-0',
        rightToLeft: false,
        liftable: true,
      });
      expect(arrow!.box).toEqual(ARROW);
      expect(arrow!.at.x).toBeCloseTo((a!.pictureMm.x + a!.pictureMm.size + b!.pictureMm.x) / 2, 6);
      expect(arrow!.at.y).toBeCloseTo(
        (a!.drawMm.y + a!.drawMm.h / 2 + b!.drawMm.y + b!.drawMm.h / 2) / 2,
        6
      );
    });

    /**
     * A flow diagram of `count` steps, 9 a page, with an arrow before the step after `areaAt`: the first
     * `areaAt` whose step lands, on page `pageIndex`, where `where` says the packing puts it — in a band read
     * right to left, at a bend.
     */
    const flowArrowed = (
      count: number,
      where: (before: LayoutCell, next: LayoutCell) => boolean,
      pageIndex = 0
    ) => {
      for (let areaAt = 0; areaAt < count - 1; areaAt += 1) {
        const result = layout(arrowed(count, areaAt), { layout: 'flow', stepsPerPage: 9 });
        const page = result.pages[pageIndex]!;
        const k = page.cells.findIndex((cell) => cell.stepId === `step-${areaAt + 1}`);
        if (k > 0 && where(page.cells[k - 1]!, page.cells[k]!))
          return { result, page, before: page.cells[k - 1]!, next: page.cells[k]!, areaAt };
      }
      throw new Error('no such place');
    };
    const inBand = (before: LayoutCell, next: LayoutCell) =>
      before.band === next.band && !before.bend && !next.bend;
    const atBend = (before: LayoutCell, next: LayoutCell) =>
      before.band !== next.band && !before.bend && !next.bend;

    it('reads a flow band right to left: between the two pictures, mirrored', () => {
      const { page, before, next } = flowArrowed(
        9,
        (before, next) => inBand(before, next) && Boolean(next.rightToLeft)
      );
      const [arrow] = page.zoomArrows;
      expect(before.cellMm.x).toBeGreaterThan(next.cellMm.x);
      expect(arrow!.rightToLeft).toBe(true);
      expect(arrow!.liftable).toBe(true);
      // On the band between the two boxes, the later on the left.
      expect(arrow!.at.x).toBeGreaterThan(next.cellMm.x + next.cellMm.w);
      expect(arrow!.at.x).toBeLessThan(before.cellMm.x);
      expect(laneDistance(page.band!, arrow!.at)).toBeLessThan(0.01);
    });

    it('prints across a flow page’s bend on the band, where a turn would', () => {
      const { page, areaAt } = flowArrowed(9, atBend);
      const [arrow] = page.zoomArrows;
      expect(laneDistance(page.band!, arrow!.at)).toBeLessThan(0.01);
      expect(arrow!.liftable).toBe(false);
      // Where a turn there prints.
      const turned = layout(
        steps(9, (index) => (index === areaAt + 1 ? { turnsBefore: [over('turn-a')] } : {})),
        { layout: 'flow', stepsPerPage: 9 }
      );
      expect(arrow!.at.x).toBeCloseTo(turned.pages[0]!.turns[0]!.at.x, 1);
      expect(arrow!.at.y).toBeCloseTo(turned.pages[0]!.turns[0]!.at.y, 1);
    });

    it('points across a flow page’s bend at the enlarged step it leads to, its bow on the outside of the bend', () => {
      // Zach, 2026-10-07: in the lane's bend it is turned toward the step, not mirrored the next row's way.
      const { page, next } = flowArrowed(9, atBend);
      const [arrow] = page.zoomArrows;
      const middle = {
        x: next.pictureMm.x + next.pictureMm.size / 2,
        y: next.drawMm.y + next.drawMm.h / 2,
      };
      expect(arrow!.aim).not.toBeNull();
      expect(arrow!.aim!.angle).toBeCloseTo(
        Math.atan2(middle.y - arrow!.at.y, middle.x - arrow!.at.x),
        9
      );
      // Down and in to the next band, which lies below the bend at the right-hand end of the first.
      expect(Math.sin(arrow!.aim!.angle)).toBeGreaterThan(0);
      expect(Math.cos(arrow!.aim!.angle)).toBeLessThan(0);
      // The band before read left to right: the bow on the bend's outside, the page's right, which a turn
      // down puts the arrow's up on unflipped.
      expect(arrow!.aim!.flipped).toBe(false);
      expect(arrow!.box).toEqual(SIZES.aimedBox(arrow!.aim!));
      // On a right page, read from the bottom up, the next band is above: up, and flipped to keep the bow outside.
      const { page: up } = flowArrowed(18, (before, next) => atBend(before, next), 1);
      expect(up.side).toBe('right');
      const [rising] = up.zoomArrows;
      expect(Math.sin(rising!.aim!.angle)).toBeLessThan(0);
      expect(rising!.aim!.flipped).toBe(true);
      // Along a row, in a grid's row break and across a page it points along its row, as before.
      expect(layout(arrowed(3, 0)).pages[0]!.zoomArrows[0]!.aim).toBeNull();
      expect(
        layout(arrowed(4, 2), { columns: 3, rows: 3 }).pages[0]!.zoomArrows[0]!.aim
      ).toBeNull();
      expect(
        layout(arrowed(10, 8), { columns: 3, rows: 3 }).pages[1]!.zoomArrows[0]!.aim
      ).toBeNull();
    });

    it('prints across a grid’s row at the next picture’s leading edge', () => {
      const result = layout(arrowed(4, 2), { columns: 3, rows: 3 });
      const fourth = result.pages[0]!.cells[3]!;
      const [arrow] = result.pages[0]!.zoomArrows;
      expect(arrow!.at.x).toBeCloseTo(
        fourth.pictureMm.x - (fourth.cellMm.w - fourth.pictureMm.size) / 2,
        6
      );
      expect(arrow!.at.y).toBeCloseTo(fourth.drawMm.y + fourth.drawMm.h / 2, 6);
      expect(arrow!.liftable).toBe(false);
    });

    it('prints across a page at the next picture’s leading edge', () => {
      const result = layout(arrowed(10, 8), { columns: 3, rows: 3 });
      expect(result.pages[0]!.zoomArrows).toEqual([]);
      const first = result.pages[1]!.cells[0]!;
      const [arrow] = result.pages[1]!.zoomArrows;
      expect(arrow).toMatchObject({
        beforeStepId: 'step-9',
        areaStepId: 'step-8',
        liftable: false,
      });
      expect(arrow!.at.x).toBeCloseTo(
        first.pictureMm.x - (first.cellMm.w - first.pictureMm.size) / 2,
        6
      );
    });

    it('stands after the turns before its step, each clear of the next, and then is not lifted', () => {
      const result = layout(
        arrowed(3, 0, (index) => (index === 1 ? { turnsBefore: [over('turn-a')] } : {}))
      );
      const [turn] = result.pages[0]!.turns;
      const [arrow] = result.pages[0]!.zoomArrows;
      expect(turn!.at.x).toBeCloseTo(arrow!.at.x, 9);
      expect(arrow!.at.y - arrow!.box.h / 2 - (turn!.at.y + turn!.box.h / 2)).toBeCloseTo(
        TURN_STACK_CLEAR_MM,
        6
      );
      expect(arrow!.liftable).toBe(false);
      // The stack centred where one glyph alone would be.
      const alone = layout(arrowed(3, 0)).pages[0]!.zoomArrows[0]!;
      expect((turn!.at.y - turn!.box.h / 2 + arrow!.at.y + arrow!.box.h / 2) / 2).toBeCloseTo(
        alone.at.y,
        6
      );
    });

    it('keeps off every picture and on the paper, whatever the margin, grid or flow', () => {
      const shapes = [paper(400), paper(150, 600), paper(700, 200)];
      const list = steps(9, (index) => ({
        picture: shapes[index % shapes.length]!,
        ...(index === 1 || index === 3 || index === 7
          ? enlarged({ arrowFrom: from(`step-${index - 1}`) })
          : {}),
      }));
      const clash = (
        box: { x: number; y: number; w: number; h: number },
        picture: { x: number; y: number; w: number; h: number }
      ) =>
        box.x < picture.x + picture.w &&
        picture.x < box.x + box.w &&
        box.y < picture.y + picture.h &&
        picture.y < box.y + box.h;
      for (const pageLayout of ['grid', 'flow'] as const) {
        for (const marginMm of [0, 5, 12, 30]) {
          const result = layout(list, { layout: pageLayout, marginMm });
          const page = result.pages[0]!;
          expect(page.zoomArrows, `${pageLayout} ${marginMm}`).toHaveLength(3);
          for (const arrow of page.zoomArrows) {
            const box = {
              x: arrow.at.x - arrow.box.w / 2,
              y: arrow.at.y - arrow.box.h / 2,
              w: arrow.box.w,
              h: arrow.box.h,
            };
            expect(box.x).toBeGreaterThanOrEqual(0);
            expect(box.x + box.w).toBeLessThanOrEqual(result.paper.widthMm);
            for (const cell of page.cells) {
              const picture = list.find((each) => each.id === cell.stepId)!.picture;
              expect(
                clash(box, drawnOf(cell, picture)!),
                `${pageLayout} ${marginMm} ${arrow.beforeStepId} over ${cell.number}`
              ).toBe(false);
            }
          }
        }
      }
    });
  });
});
