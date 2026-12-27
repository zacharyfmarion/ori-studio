import { beforeAll, describe, expect, it } from 'vitest';
import {
  startCpKernel,
  wasmAvailable,
  type CpWasm,
} from '../../cp-editor/inProcessCpKernel.testSupport';
import type {
  OristudioCpDocumentSnapshot,
  OristudioCpLineSegment,
} from '../../engine/oristudioCpTypes';
import { transformCpLineSegments } from '../../lib/creasePatternClipboard';
import {
  DEFAULT_ORISTUDIO_CP_VIEWPORT_OPTIONS,
  ORIEDITA_PAPER_BOUNDS,
} from '../../lib/creasePatternViewport';
import type { Point } from '../../lib/geometry';
import type { OristudioCpOperationId } from '../../lib/oristudioCpCommands';
import { snapDrawPoint } from './pointerSnaps';

/**
 * A line drawn to where a crease crosses an aux line, however the two came to
 * cross. The kernel cuts lines there as they are drawn, not as they are pasted
 * or rotated into place, and Delete Extra Vertices once joined the aux line back
 * up, which left the Line tool nothing to land on.
 */
describe.skipIf(!wasmAvailable)('drawing to where a crease crosses an aux line', () => {
  let wasm: CpWasm;
  beforeAll(async () => {
    wasm = await startCpKernel();
  });

  const PAPER =
    '1 -200 -200 200 -200\n1 200 -200 200 200\n1 200 200 -200 200\n1 -200 200 -200 -200';
  const CROSSING = { x: -100, y: 0 };
  const VIEW = { ...DEFAULT_ORISTUDIO_CP_VIEWPORT_OPTIONS, snapToGrid: false };

  const lines = (sheet: number) =>
    (wasm.document_snapshot(sheet) as OristudioCpDocumentSnapshot).crease_pattern.line_segments;
  const draw = (sheet: number, a: Point, b: Point, line_color: string) =>
    wasm.execute_cp_command(sheet, 'DrawCreaseFree', { points: [a, b], line_color });
  const upright = (sheet: number, x: number) => draw(sheet, { x, y: -200 }, { x, y: 200 }, 'Red1');
  const at = (line: OristudioCpLineSegment, x: number) => ({
    ...line,
    a: { x, y: -200 },
    b: { x, y: 200 },
  });
  /** A line to paste: the paper's own edge, made a crease. */
  const crease = (sheet: number): OristudioCpLineSegment => ({
    ...lines(sheet)[0]!,
    color: 'Red1',
  });

  const WAYS: Record<string, (sheet: number) => void> = {
    'was drawn': (sheet) => upright(sheet, CROSSING.x),
    'was drawn, then had its extra vertices deleted': (sheet) => {
      upright(sheet, CROSSING.x);
      wasm.execute_cp_command(sheet, 'DeleteExtraVertices', {});
    },
    'was pasted': (sheet) => {
      wasm.insert_line_segments(sheet, [at(crease(sheet), CROSSING.x)]);
    },
    'was rotated there': (sheet) => {
      const level = { a: { x: -200, y: 100 }, b: { x: 200, y: 100 } };
      wasm.insert_line_segments(sheet, [{ ...crease(sheet), ...level }]);
      const last = lines(sheet).length;
      const upright = transformCpLineSegments([lines(sheet)[last - 1]!], {
        kind: 'rotate',
        angleDegrees: 90,
        center: { x: 0, y: 0 },
      });
      wasm.replace_line_segments(sheet, [last], upright);
    },
  };

  it.each(Object.keys(WAYS))('lands on it and cuts both, when the crease %s', (way) => {
    const sheet = wasm.load_cp(PAPER, 'sheet');
    draw(sheet, { x: -200, y: 0 }, { x: 200, y: 0 }, 'Cyan3');
    WAYS[way]!(sheet);

    const beside = { x: -98, y: 1.5 };
    const document = wasm.document_snapshot(sheet) as OristudioCpDocumentSnapshot;
    const { point, snapped } = snapDrawPoint(
      document,
      beside,
      ORIEDITA_PAPER_BOUNDS,
      VIEW,
      4,
      'DrawCreaseFree'
    );
    expect(snapped).toBe(true);
    expect(point.x).toBeCloseTo(CROSSING.x, 9);
    expect(point.y).toBeCloseTo(CROSSING.y, 9);

    draw(sheet, { x: -200, y: -100 }, point, 'Blue2');
    const ending = lines(sheet).filter((line) =>
      [line.a, line.b].some((end) => Math.hypot(end.x - CROSSING.x, end.y - CROSSING.y) < 1e-6)
    );
    expect(ending.map((line) => line.color).sort()).toEqual([
      'Blue2',
      'Cyan3',
      'Cyan3',
      'Red1',
      'Red1',
    ]);
  });

  describe('a tool that acts on the lines its points are on', () => {
    /** Three creases across one aux line, which is cut at none of them. */
    const crossed = () => {
      const sheet = wasm.load_cp(PAPER, 'sheet');
      const lying = { a: { x: -200, y: 0 }, b: { x: 200, y: 0 }, color: 'Cyan3' as const };
      const across = [-100, 0, 100].map((x) => at(crease(sheet), x));
      wasm.insert_line_segments(sheet, [{ ...crease(sheet), ...lying }, ...across]);
      return sheet;
    };
    /** The lines inside the paper, by colour and how long each is. */
    const inside = (sheet: number) =>
      lines(sheet)
        .slice(4)
        .map(({ color, a, b }) => `${color} ${Math.round(Math.hypot(b.x - a.x, b.y - a.y))}`)
        .sort();
    const run = (sheet: number, operation: OristudioCpOperationId, clicks: Point[]) => {
      const document = wasm.document_snapshot(sheet) as OristudioCpDocumentSnapshot;
      const points = clicks.map(
        (click) => snapDrawPoint(document, click, ORIEDITA_PAPER_BOUNDS, VIEW, 4, operation).point
      );
      wasm.execute_cp_command(sheet, operation, { points, line_color: 'Blue2' });
      return inside(sheet);
    };
    /** From just outside the first crease to just outside the last, by the aux line. */
    const SWEEP = [
      { x: -103, y: 2 },
      { x: 103, y: 2 },
    ];

    it('deletes the creases a guide runs over, and not the aux line it starts beside', () => {
      expect(run(crossed(), 'CreaseDeleteIntersecting', SWEEP)).toEqual(['Cyan3 400']);
    });

    it('recolours the creases a guide runs over, and not the aux line it starts beside', () => {
      expect(run(crossed(), 'CreasesAlternateMv', SWEEP)).toEqual([
        'Blue2 400',
        'Blue2 400',
        'Cyan3 400',
        'Red1 400',
      ]);
      expect(run(crossed(), 'CreaseMakeMv', SWEEP)).toEqual([
        'Cyan3 400',
        'Red1 400',
        'Red1 400',
        'Red1 400',
      ]);
    });

    it('cuts the line that Draw Point is clicked on', () => {
      expect(run(crossed(), 'DrawPoint', [{ x: 2, y: 0.2 }])).toEqual([
        'Cyan3 198',
        'Cyan3 202',
        'Red1 400',
        'Red1 400',
        'Red1 400',
      ]);
      expect(run(crossed(), 'DrawPoint', [{ x: 0.2, y: 2 }])).toEqual([
        'Cyan3 400',
        'Red1 198',
        'Red1 202',
        'Red1 400',
        'Red1 400',
      ]);
    });
  });
});
