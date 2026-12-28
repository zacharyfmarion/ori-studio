import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import { placedSentOrder, sentLineIds } from '../../cp-workspace/folded/openSentFoldedFigure';
import {
  FOLDED_3D_CELL_ATTR_STRIDE,
  FOLDED_3D_FACE_ATTR_STRIDE,
  type OristudioCpDocumentSnapshot,
  type OristudioCpFold3dFoldResult,
  type OristudioCpFolded3dRenderModel,
  type OristudioCpLineSegment,
} from '../../engine/oristudioCpTypes';
import { initCpWasm } from '../../engine/oristudioCpTestSupport';
import {
  document_snapshot,
  folded_figure_fold_3d,
  folded_figure_fold_3d_with_order,
  free_document,
  import_add,
  load_cp,
  load_fold,
} from '../../generated/oristudio-cp-wasm/oristudio_cp_wasm';
import { foldMagnitudeToDegrees } from '../../lib/foldAngle';
import { cellStack, planeFrame } from '../../paper3d/folded3dModelReader';
import type { FoldPaper, FoldPlainOp } from '../document/foldSequenceDocument';
import { createFoldEngineCalls } from '../engine/foldEngineCalls';
import { createFoldEngineIoCalls } from '../engine/foldEngineIoCalls';
import type { FoldEngineOutcome } from '../engine/foldEngineWire';
import { foldSendToEditPayload } from '../engine/foldEngineIoSendToEdit';

/**
 * Send to Edit of a 3D state, from Fold's engine to Edit's kernel, both real
 * wasm in-process (`implementation-plans/fold-3d-folds.md`, "Downstream",
 * "Send to Edit"): the fixture's two 3D steps
 * (`tests/fixtures/fold-examples/raise-flap-3d.osf`), whose paper stacks
 * nowhere, and a book raised to 90°, whose two stacks give an order to send.
 *
 * Each send's text is what the payload hands Edit's import, with its open
 * creases at 90°; Edit's kernel merges it beside a pattern already on the
 * canvas, Edit's receiving side (`openSentFoldedFigure.ts`) names the added
 * creases and moves the order's witnesses with them, and Edit's kernel folds
 * them in 3D with that order: placed, the order kept on its snapshot, every
 * cell stacked, and the faces where its own search's fold puts them. A flat
 * step sends no order.
 *
 * Skipped when either bridge has not been built.
 */
const ROOT = process.cwd();
const FOLD_WASM = resolve(ROOT, 'src/generated/oristudio-fold-wasm/oristudio_fold_wasm_bg.wasm');
const CP_WASM = resolve(ROOT, 'src/generated/oristudio-cp-wasm/oristudio_cp_wasm_bg.wasm');
const available = existsSync(FOLD_WASM) && existsSync(CP_WASM);

const SQUARE: FoldPaper = { shape: { kind: 'square' }, startSide: 'front' };
const BOOK: FoldPlainOp = {
  kind: 'valley',
  line: {
    via: 'free',
    through: [
      [0.5, 0],
      [0.5, 1],
    ],
  },
  moving: [0.75, 0.5],
  seed: { scope: 'all' },
  landing: { kind: 'outer' },
};
/** The fixture's steps 1 and 4. */
const RAISE: FoldPlainOp = { ...BOOK, angle: 90, on: [0.75, 0.5] };
const CORNER: FoldPlainOp = {
  ...BOOK,
  line: {
    via: 'free',
    through: [
      [0, 0.25],
      [0.25, 0],
    ],
  },
  moving: [0.05, 0.05],
  angle: 90,
  on: [0.05, 0.05],
};
/** The book raised to 90° about y = 0.5. */
const BOOK_RAISED: FoldPlainOp = {
  ...BOOK,
  line: {
    via: 'free',
    through: [
      [0, 0.5],
      [0.5, 0.5],
    ],
  },
  moving: [0.25, 0.75],
  angle: 90,
  on: [0.25, 0.75],
};
/** A square already on Edit's canvas. */
const SQUARE_CP =
  '1 -200 -200 200 -200\n1 200 -200 200 200\n1 200 200 -200 200\n1 -200 200 -200 -200\n';

async function engine() {
  const wasm = await import('../../generated/oristudio-fold-wasm/oristudio_fold_wasm');
  wasm.initSync({ module: readFileSync(FOLD_WASM) });
  const raw = new wasm.FoldEngine();
  return { ...createFoldEngineCalls(raw), ...createFoldEngineIoCalls(raw) };
}

function landed<T>(outcome: FoldEngineOutcome<T>): T {
  if (outcome.status !== 'ok') throw new Error(`refused: ${JSON.stringify(outcome)}`);
  return outcome;
}

function lines(handle: number): OristudioCpLineSegment[] {
  return (document_snapshot(handle) as OristudioCpDocumentSnapshot).crease_pattern.line_segments;
}

function box(segments: readonly OristudioCpLineSegment[]) {
  const xs = segments.flatMap((s) => [s.a.x, s.b.x]);
  const ys = segments.flatMap((s) => [s.a.y, s.b.y]);
  return {
    minX: Math.min(...xs),
    minY: Math.min(...ys),
    maxX: Math.max(...xs),
    maxY: Math.max(...ys),
  };
}

/**
 * The cells of a figure that do not lie on every face they stack: each
 * cell's vertex average, in its plane's frame, outside a face of its stack by
 * more than `1e-6` of the span. A cell lifted through the wrong placement
 * stacks the order on paper drawn somewhere else.
 */
function cellsOffTheirFaces(render: OristudioCpFolded3dRenderModel): string[] {
  const tolerance = 1e-6 * render.span;
  const onPlane = (
    plane: number,
    points: ArrayLike<number>,
    start: number,
    length: number
  ): [number, number][] => {
    const { origin, u, v } = planeFrame(render, plane);
    return Array.from({ length }, (_, i) => {
      const d = [0, 1, 2].map((k) => (points[(start + i) * 3 + k] ?? 0) - origin[k]!);
      return [
        d[0]! * u[0] + d[1]! * u[1] + d[2]! * u[2],
        d[0]! * v[0] + d[1]! * v[1] + d[2]! * v[2],
      ];
    });
  };
  const within = (ring: [number, number][], [x, y]: [number, number]): boolean => {
    let odd = false;
    let near = false;
    ring.forEach(([ax, ay], i) => {
      const [bx, by] = ring[(i + 1) % ring.length]!;
      if (ay > y !== by > y && x < ax + ((y - ay) / (by - ay)) * (bx - ax)) odd = !odd;
      const length = (bx - ax) ** 2 + (by - ay) ** 2;
      const t =
        length > 0
          ? Math.min(1, Math.max(0, ((x - ax) * (bx - ax) + (y - ay) * (by - ay)) / length))
          : 0;
      if (Math.hypot(x - ax - t * (bx - ax), y - ay - t * (by - ay)) <= tolerance) near = true;
    });
    return odd || near;
  };
  const off: string[] = [];
  for (let cell = 0; cell < render.cell_count; cell += 1) {
    const attr = cell * FOLDED_3D_CELL_ATTR_STRIDE;
    const plane = render.cell_attr[attr]!;
    const ring = onPlane(
      plane,
      render.cell_points,
      render.cell_attr[attr + 1]!,
      render.cell_attr[attr + 2]!
    );
    const at: [number, number] = [
      ring.reduce((sum, p) => sum + p[0], 0) / ring.length,
      ring.reduce((sum, p) => sum + p[1], 0) / ring.length,
    ];
    for (const face of cellStack(render, cell)) {
      const base = face * FOLDED_3D_FACE_ATTR_STRIDE;
      const faceRing = onPlane(
        plane,
        render.ring_points,
        render.face_attr[base + 1]!,
        render.face_attr[base + 2]!
      );
      if (render.face_attr[base] !== plane || !within(faceRing, at))
        off.push(`cell ${cell} off face ${face}`);
    }
  }
  return off;
}

/** Degrees of every crease the text holds short of flat. */
function openDegrees(segments: readonly OristudioCpLineSegment[]): number[] {
  return segments
    .map((s) => s.fold_magnitude)
    .filter((m): m is number => m != null)
    .map(foldMagnitudeToDegrees);
}

describe.skipIf(!available)(
  'Send to Edit of a 3D state, Fold to Edit, over both built bridges',
  () => {
    beforeAll(async () => {
      await initCpWasm();
    });

    it('opens each 3D state in Edit’s 3D figure with Fold’s order, merged beside a pattern already there', async () => {
      const calls = await engine();
      const sheet = landed(calls.sheet(SQUARE)).state;
      const raised = landed(calls.step(sheet, RAISE)).state;
      const corner = landed(calls.step(raised, CORNER)).state;
      const book = landed(calls.step(sheet, BOOK)).state;
      const bookRaised = landed(calls.step(book, BOOK_RAISED)).state;

      // A flat step sends its text alone, as it always did.
      expect(calls.sendToEdit(book, 'Book').folded).toBeUndefined();

      const cases = [
        { name: 'the right half raised (fixture step 1)', state: raised, open: 1, pairs: 0 },
        { name: 'the corner raised beside it (fixture step 4)', state: corner, open: 2, pairs: 0 },
        { name: 'the book raised', state: bookRaised, open: 2, pairs: 2 },
      ];
      for (const { name, state, open, pairs } of cases) {
        const sent = calls.sendToEdit(state, 'Raise a flap');
        const folded = sent.folded;
        expect(folded, name).toBeDefined();
        if (!folded) continue;
        expect(folded.order.orders, name).toHaveLength(pairs);
        // The payload Edit's import takes is the text, as every send's.
        const payload = foldSendToEditPayload(sent.text, {
          label: 'Send to Edit',
          filename: 'Raise a flap.fold',
        });
        expect(payload).toMatchObject({ format: 'fold', unassignedAsAuxiliary: true });

        // Edit's kernel: a square on the canvas, the send merged beside it.
        const target = load_cp(SQUARE_CP, 'Canvas');
        const imported = load_fold(payload.text, 'Raise a flap');
        try {
          const sentLines = lines(imported);
          expect(openDegrees(sentLines), name).toHaveLength(open);
          for (const degrees of openDegrees(sentLines)) expect(degrees, name).toBeCloseTo(90, 9);
          expect(Object.values(box(sentLines)), name).toEqual(folded.bounds);
          const before = lines(target).length;
          import_add(target, imported);
          const merged = lines(target);
          // Edit's receiving side: the lines the merge added, and the witnesses moved with them.
          const lineIds = sentLineIds(before, merged.length);
          expect(lineIds, name).toHaveLength(sentLines.length);
          const order = placedSentOrder(folded.order, folded.bounds, box(merged.slice(before)));
          const given = folded_figure_fold_3d_with_order(
            target,
            lineIds,
            1,
            order,
            null,
            0
          ) as OristudioCpFold3dFoldResult;
          expect(given.status, name).toBe('placed');
          if (given.status !== 'placed') continue;
          expect(given.snapshot.verdict, name).toEqual({ verdict: 'folded' });
          // Kept as one compact string, which reads back to the order sent: the
          // project file pretty-prints the figure, and writes it on one line.
          const kept = given.snapshot.given_order;
          expect(typeof kept, name).toBe('string');
          expect(JSON.parse(kept ?? 'null'), name).toEqual(order);
          expect(JSON.stringify({ given_order: kept }, null, 2).split('\n'), name).toHaveLength(3);
          expect(
            [given.snapshot.current_fold_case, given.snapshot.has_next_solution],
            name
          ).toEqual([1, false]);
          expect(given.render.undetermined_cells, name).toBe(0);
          // Edit's own 3D fold of the same creases puts the faces in the same places.
          const searched = folded_figure_fold_3d(
            target,
            lineIds,
            1,
            null,
            0
          ) as OristudioCpFold3dFoldResult;
          expect(searched.status, name).toBe('placed');
          if (searched.status !== 'placed') continue;
          expect(searched.snapshot.given_order, name).toBeUndefined();
          expect(Array.from(given.render.ring_points), name).toEqual(
            Array.from(searched.render.ring_points)
          );
        } finally {
          free_document(imported);
          free_document(target);
        }
      }
    });

    it('stacks Fold’s own cells where paper only touches, where Edit’s own leave the figure with no layer order', async () => {
      // Two flaps folded in to touch along a strip narrower than Fold's
      // tolerance (`spatial_scene.rs`, `edits_own_cells_fail_where_paper_only_touches`),
      // then the bottom of the model raised 90°, every layer: the strip on the table and standing.
      const calls = await engine();
      const w = 1e-7;
      const vertical = (x: number, moving: [number, number]): FoldPlainOp => ({
        ...BOOK,
        line: {
          via: 'free',
          through: [
            [x, 0],
            [x, 1],
          ],
        },
        moving,
      });
      const sheet = landed(calls.sheet(SQUARE)).state;
      const left = landed(calls.step(sheet, vertical(0.25, [0.1, 0.5]))).state;
      const touching = landed(calls.step(left, vertical(0.75 - w / 2, [0.9, 0.5]))).state;
      const raised = landed(
        calls.step(touching, {
          ...BOOK,
          line: {
            via: 'free',
            through: [
              [0.3, 0.3],
              [0.6, 0.3],
            ],
          },
          moving: [0.5, 0.1],
          angle: 90,
          on: [0.5, 0.1],
        })
      ).state;
      const sent = calls.sendToEdit(raised, 'Touching');
      const folded = sent.folded;
      expect(folded).toBeDefined();
      if (!folded) return;
      expect(folded.order.orders.length).toBeGreaterThan(0);
      expect(folded.order.cells?.length ?? 0).toBeGreaterThan(0);

      const target = load_cp(SQUARE_CP, 'Canvas');
      const imported = load_fold(
        foldSendToEditPayload(sent.text, { label: 'Send to Edit', filename: 'Touching.fold' }).text,
        'Touching'
      );
      try {
        const before = lines(target).length;
        import_add(target, imported);
        const merged = lines(target);
        const lineIds = sentLineIds(before, merged.length);
        const order = placedSentOrder(folded.order, folded.bounds, box(merged.slice(before)));
        // Fold's cells: every cell stacked, Fold's order drawn, and kept to fold again.
        const given = folded_figure_fold_3d_with_order(
          target,
          lineIds,
          1,
          order,
          null,
          0
        ) as OristudioCpFold3dFoldResult;
        expect(given.status).toBe('placed');
        if (given.status !== 'placed') return;
        expect(given.snapshot.verdict).toEqual({ verdict: 'folded' });
        expect(given.render.undetermined_cells).toBe(0);
        expect(given.render.cell_count).toBeGreaterThanOrEqual(order.cells!.length);
        // Each cell drawn where its paper is: on every face it stacks.
        expect(cellsOffTheirFaces(given.render)).toEqual([]);
        expect(JSON.parse(given.snapshot.given_order ?? 'null')).toEqual(order);
        // Edit's own cells of the same send: no layer order.
        const { cells: _cells, ...bare } = order;
        const own = folded_figure_fold_3d_with_order(
          target,
          lineIds,
          1,
          bare,
          null,
          0
        ) as OristudioCpFold3dFoldResult;
        expect(own.status).toBe('placed');
        if (own.status !== 'placed') return;
        expect(own.snapshot.verdict).toMatchObject({ verdict: 'no_layer_order' });
      } finally {
        free_document(imported);
        free_document(target);
      }
    });
  }
);
