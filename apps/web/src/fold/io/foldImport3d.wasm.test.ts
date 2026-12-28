import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import { placedSentOrder, sentLineIds } from '../../cp-workspace/folded/openSentFoldedFigure';
import type {
  OristudioCpDocumentSnapshot,
  OristudioCpFold3dFoldResult,
  OristudioCpFoldedFigureEntry,
  OristudioCpLineSegment,
} from '../../engine/oristudioCpTypes';
import { initCpWasm } from '../../engine/oristudioCpTestSupport';
import {
  document_snapshot,
  export_fold,
  folded_figure_fold_3d_with_order,
  free_document,
  import_add,
  load_cp,
  load_document,
  load_fold,
} from '../../generated/oristudio-cp-wasm/oristudio_cp_wasm';
import { foldStateFingerprint } from '../document/foldDigest';
import type { FoldPaper, FoldPlainOp } from '../document/foldSequenceDocument';
import { createFoldEngineCalls } from '../engine/foldEngineCalls';
import { createFoldEngineIoCalls } from '../engine/foldEngineIoCalls';
import { foldSendToEditPayload } from '../engine/foldEngineIoSendToEdit';
import type { FoldEngineOutcome } from '../engine/foldEngineWire';
import { foldEditGivenOrders } from './foldEditFigure';

/**
 * Import CP of a crease pattern with fold angles, Fold to Edit and back, both
 * real wasm in-process (`implementation-plans/fold-3d-folds.md`, Import CP of
 * a pattern with fold angles): the fixture's two 3D steps
 * (`tests/fixtures/fold-examples/raise-flap-3d.osf`) and a book raised to
 * 90°, whose two stacks give an order.
 *
 * Each 3D state is sent to Edit as the app sends it — its text merged beside
 * a square on Edit's canvas, folded in Edit's 3D figure with the order Fold
 * sent, moved with the creases — and Edit's pattern comes back as Import CP
 * of a linked Edit pattern reads it: the added lines as Edit's FOLD export
 * writes them (`exportOristudioCpCreasesAsFold`), with the orders Edit's
 * figures keep (`foldEditGivenOrders`). Imported after the step it was sent
 * from, it lands that step's state, `fs1` for `fs1`, with the figure's order;
 * with none, Edit's search finds the same. The step it stores replays to the
 * same `fs1`. Into an empty sequence the root is the face under the sheet's
 * centre, so the same paper lands turned another way: every key but the
 * view's is the same.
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
  return { raw, calls: { ...createFoldEngineCalls(raw), ...createFoldEngineIoCalls(raw) } };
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

describe.skipIf(!available)('Import CP of a 3D pattern from Edit, over both built bridges', () => {
  beforeAll(async () => {
    await initCpWasm();
  });

  it('brings each 3D state back from Edit as the same 3D state, and its step replays to it', async () => {
    const { raw, calls } = await engine();
    const fs1 = (state: number) => foldStateFingerprint({ keys: raw.canonical_keys(state) });
    const viewless = (state: number) =>
      [...raw.canonical_keys(state)].filter((key) => !key.startsWith('v:')).sort();
    const sheet = landed(calls.sheet(SQUARE)).state;
    const raised = landed(calls.step(sheet, RAISE)).state;
    const corner = landed(calls.step(raised, CORNER)).state;
    const book = landed(calls.step(sheet, BOOK)).state;
    const bookRaised = landed(calls.step(book, BOOK_RAISED)).state;

    const cases = [
      { name: 'the right half raised (fixture step 1)', state: raised, pairs: 0 },
      { name: 'the corner raised beside it (fixture step 4)', state: corner, pairs: 0 },
      { name: 'the book raised', state: bookRaised, pairs: 2 },
    ];
    for (const { name, state, pairs } of cases) {
      // Edit's side of the send, as `openSentFoldedFigure` does it.
      const sent = calls.sendToEdit(state, 'Raise a flap');
      const payload = foldSendToEditPayload(sent.text, {
        label: 'Send to Edit',
        filename: 'Raise a flap.fold',
      });
      const target = load_cp(SQUARE_CP, 'Canvas');
      const imported = load_fold(payload.text, 'Raise a flap');
      let scratch: number | null = null;
      try {
        const before = lines(target).length;
        import_add(target, imported);
        const merged = lines(target);
        const lineIds = sentLineIds(before, merged.length);
        const folded = sent.folded;
        if (!folded) throw new Error(`${name}: a 3D step sends its order`);
        const order = placedSentOrder(folded.order, folded.bounds, box(merged.slice(before)));
        const figure = folded_figure_fold_3d_with_order(
          target,
          lineIds,
          1,
          order,
          null,
          0
        ) as OristudioCpFold3dFoldResult;
        if (figure.status !== 'placed') throw new Error(`${name}: Edit refused the figure`);
        const entry = {
          id: 'fig-1',
          folded3d: figure.snapshot,
        } as unknown as OristudioCpFoldedFigureEntry;

        // Fold's Import CP of the linked Edit pattern: its lines, as Edit writes them, and its figures' orders.
        const model = (document_snapshot(target) as OristudioCpDocumentSnapshot).crease_pattern;
        scratch = load_document({
          crease_pattern: {
            ...model,
            line_segments: merged.slice(before),
            aux_line_segments: [],
            circles: [],
            points: [],
            texts: [],
          },
          metadata: {},
        });
        const text = export_fold(scratch);
        const orders = foldEditGivenOrders({
          oristudioCpFoldedFigures: [entry],
          oristudioCpActiveFoldedFigureId: 'fig-1',
        });
        expect(orders, name).toHaveLength(1);
        expect(orders[0]!.orders, name).toHaveLength(pairs);

        // Without Edit's order, the layers the step on screen has stay as they are.
        for (const [carrying, source] of [
          [orders, 'carried'],
          [[], pairs > 0 ? 'kept' : 'unstacked'],
        ] as const) {
          const opened = landed(
            calls.importCp({ format: 'fold', text, orders: carrying }, { kind: 'after', state })
          );
          expect(opened.spatial, name).toEqual({ order: source, others: false });
          expect([opened.count, opened.components], name).toEqual([{ orders: 1, exact: true }, []]);
          expect(opened.summary.open, name).toBeGreaterThan(0);
          const back = landed(calls.importPick(opened.import, []));
          expect(back.op, name).toMatchObject({ kind: 'cp-jump', origin: 'fold', spatial: true });
          expect(back.summary, name).toMatchObject({ spatial: true });
          // The same 3D state, fs1 for fs1.
          expect(back.fingerprint, `${name}, ${source}`).toBe(fs1(state));
          // And its step, replayed as the document stores it.
          const replayed = landed(calls.step(state, back.op));
          expect(fs1(replayed.state), `${name}, ${source}, replayed`).toBe(fs1(state));
        }

        // Into an empty sequence: the same paper, its root the face under the sheet's centre.
        const fresh = landed(calls.importCp({ format: 'fold', text, orders }, { kind: 'empty' }));
        expect(fresh.paper, name).toEqual({ kind: 'square' });
        const started = landed(calls.importPick(fresh.import, []));
        expect(viewless(started.state), name).toEqual(viewless(state));
      } finally {
        if (scratch !== null) free_document(scratch);
        free_document(imported);
        free_document(target);
      }
    }
  });

  it('holds still the face under a spot picked in Edit when a 3D pattern starts a sequence, and its step replays so', async () => {
    // `implementation-plans/hold-still-face.md`, build decision 12: a first
    // import holds the spot whether it lands flat or in 3D.
    const { raw, calls } = await engine();
    const fs1 = (state: number) => foldStateFingerprint({ keys: raw.canonical_keys(state) });
    // A square whose one valley, down the middle, is folded to 90°: two faces, nothing stacked.
    const text = JSON.stringify({
      file_spec: 1.1,
      vertices_coords: [
        [0, 0],
        [0.5, 0],
        [1, 0],
        [1, 1],
        [0.5, 1],
        [0, 1],
      ],
      edges_vertices: [
        [0, 1],
        [1, 2],
        [2, 3],
        [3, 4],
        [4, 5],
        [5, 0],
        [1, 4],
      ],
      edges_assignment: ['B', 'B', 'B', 'B', 'B', 'B', 'V'],
      edges_foldAngle: [0, 0, 0, 0, 0, 0, 90],
    });
    const middle = landed(
      calls.importPick(
        landed(calls.importCp({ format: 'fold', text }, { kind: 'empty' })).import,
        []
      )
    );
    expect(middle.op).toMatchObject({ kind: 'cp-jump', spatial: true });
    expect(middle.op).not.toHaveProperty('heldAt');
    const prints = new Set<string>();
    // Either half, as fractions of the border's box.
    for (const held of [
      [0.25, 0.5],
      [0.75, 0.5],
    ] as const) {
      const opened = landed(calls.importCp({ format: 'fold', text }, { kind: 'empty', held }));
      expect(opened.spatial, `${held}`).toEqual({ order: 'unstacked', others: false });
      const picked = landed(calls.importPick(opened.import, []));
      expect(picked.op, `${held}`).toMatchObject({
        kind: 'cp-jump',
        spatial: true,
        heldAt: expect.any(Array),
      });
      prints.add(picked.fingerprint);
      // Replayed from the sheet the document stores, the op as it stores it: the same state.
      const sheet = landed(calls.sheet(SQUARE)).state;
      const replayed = landed(calls.step(sheet, picked.op));
      expect(fs1(replayed.state), `${held}`).toBe(picked.fingerprint);
    }
    // Each half held lands a state of its own, one of them the middle's.
    expect(prints.size).toBe(2);
    expect(prints.has(middle.fingerprint)).toBe(true);
  });
});
