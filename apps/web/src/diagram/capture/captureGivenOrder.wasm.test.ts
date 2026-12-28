import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import { resolveFoldRoute } from '../../cp-workspace/folded/foldRoute';
import { placedSentOrder } from '../../cp-workspace/folded/openSentFoldedFigure';
import type {
  OristudioCpDocumentSnapshot,
  OristudioCpFold3dFoldResult,
  OristudioCpFold3dGivenOrder,
  OristudioCpLineSegment,
} from '../../engine/oristudioCpTypes';
import { initCpWasm } from '../../engine/oristudioCpTestSupport';
import type { FoldPaper, FoldPlainOp } from '../../fold/document/foldSequenceDocument';
import { createFoldEngineCalls } from '../../fold/engine/foldEngineCalls';
import { createFoldEngineIoCalls } from '../../fold/engine/foldEngineIoCalls';
import { foldSendToEditPayload } from '../../fold/engine/foldEngineIoSendToEdit';
import type { FoldEngineOutcome } from '../../fold/engine/foldEngineWire';
import {
  document_snapshot,
  folded_figure_fold_3d,
  folded_figure_fold_3d_with_order,
  free_document,
  free_folded_figure,
  load_fold,
} from '../../generated/oristudio-cp-wasm/oristudio_cp_wasm';
import { capture3dFold, captureModel, type CpCaptureRuntime } from './captureFolded';
import { figuresGivenOrder } from './captureGivenOrder';

/**
 * The Diagram's capture of creases a 3D Send to Edit landed, over both built
 * bridges (`implementation-plans/fold-3d-folds.md`, Phase 3 checklist: "the
 * Diagram's capture of a 3D pattern folds with a given order"): a book raised
 * to 90°, whose two stacks give Fold an order to send. Edit's figure of the
 * send keeps that order; a capture of the same creases finds it and draws
 * it, rather than searching, and searches where none fits.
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
/** The book raised to 90° about y = ½: two stacks of two, so an order to send. */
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

function landed<T>(outcome: FoldEngineOutcome<T>): T {
  if (outcome.status !== 'ok') throw new Error(`refused: ${JSON.stringify(outcome)}`);
  return outcome;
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

/** The capture's 3D calls on the real kernel, counted: which of them a capture made, from the face it held. */
function countingRuntime(document: number) {
  const calls = { searched: 0, given: 0 };
  const runtime = {
    fold3d: async (lineIds: number[], _model: unknown, startingFace: number) => {
      calls.searched += 1;
      return folded_figure_fold_3d(
        document,
        lineIds,
        startingFace,
        null,
        0
      ) as OristudioCpFold3dFoldResult;
    },
    fold3dWithOrder: async (
      lineIds: number[],
      order: OristudioCpFold3dGivenOrder,
      _model: unknown,
      startingFace: number
    ) => {
      calls.given += 1;
      return folded_figure_fold_3d_with_order(
        document,
        lineIds,
        startingFace,
        order,
        null,
        0
      ) as OristudioCpFold3dFoldResult;
    },
  } as unknown as CpCaptureRuntime;
  return { runtime, calls };
}

/** The face these captures hold still (`heldStartingFace`): face 1, which every 3D fold held before held faces. */
const HELD_FACE = 1;

describe.skipIf(!available)('the Diagram’s capture of creases a 3D Send to Edit landed', () => {
  beforeAll(async () => {
    await initCpWasm();
  });

  it('draws them in the order Fold sent, as Edit’s figure of the send keeps it, and searches what has none', async () => {
    const wasm = await import('../../generated/oristudio-fold-wasm/oristudio_fold_wasm');
    wasm.initSync({ module: readFileSync(FOLD_WASM) });
    const raw = new wasm.FoldEngine();
    const calls = { ...createFoldEngineCalls(raw), ...createFoldEngineIoCalls(raw) };
    const sheet = landed(calls.sheet(SQUARE)).state;
    const raised = landed(calls.step(landed(calls.step(sheet, BOOK)).state, BOOK_RAISED)).state;
    const sent = calls.sendToEdit(raised, 'Book');
    if (!sent.folded) throw new Error('a 3D state sends an order');
    expect(sent.folded.order.orders.length).toBeGreaterThan(0);

    const handle = load_fold(
      foldSendToEditPayload(sent.text, { label: 'Send to Edit', filename: 'Book.fold' }).text,
      'Book'
    );
    try {
      const document = document_snapshot(handle) as OristudioCpDocumentSnapshot;
      const segments = document.crease_pattern.line_segments;
      const bounds = box(segments);
      const order = placedSentOrder(sent.folded.order, sent.folded.bounds, bounds);
      // Edit's figure of the send: folded over every crease the send brought, its order kept.
      const figure = {
        sourceBounds: bounds,
        folded3d: { given_order: JSON.stringify(order) },
      } as never;
      const route = resolveFoldRoute(
        document,
        segments.map((_, index) => index + 1)
      );
      if (route.kind !== 'spatial') throw new Error('the send folds in 3D');

      // Its creases, exactly: the figure's order.
      const lookup = figuresGivenOrder(document, [figure]);
      expect(lookup(route.lineIds)).toEqual(order);
      // Fewer creases, or a figure with no order given (searched in Edit): none.
      expect(lookup(route.lineIds.slice(1))).toBeNull();
      expect(
        figuresGivenOrder(document, [{ sourceBounds: bounds, folded3d: {} } as never])(
          route.lineIds
        )
      ).toBeNull();

      const model = captureModel(document, 'front');
      const drawn = countingRuntime(handle);
      const given = await capture3dFold(
        drawn.runtime,
        route.lineIds,
        model,
        HELD_FACE,
        lookup(route.lineIds)
      );
      expect(drawn.calls).toEqual({ searched: 0, given: 1 });
      expect(given.status).toBe('placed');
      if (given.status === 'placed') {
        expect(given.snapshot.given_order).toBeDefined();
        free_folded_figure(given.handle);
      }

      // No order: Edit's search, as every capture made before.
      const searched = countingRuntime(handle);
      const result = await capture3dFold(searched.runtime, route.lineIds, model, HELD_FACE, null);
      expect(searched.calls).toEqual({ searched: 1, given: 0 });
      if (result.status === 'placed') {
        expect(result.snapshot.given_order).toBeUndefined();
        free_folded_figure(result.handle);
      }

      // An order that no longer fits the creases — a face's witness moved off the paper — is searched too.
      const moved: OristudioCpFold3dGivenOrder = JSON.parse(JSON.stringify(order));
      expect(moved.faces.length).toBeGreaterThan(0);
      moved.faces[0] = [
        bounds.maxX + 10 * (bounds.maxX - bounds.minX),
        bounds.maxY + 10 * (bounds.maxY - bounds.minY),
      ];
      const stale = countingRuntime(handle);
      const fallback = await capture3dFold(stale.runtime, route.lineIds, model, HELD_FACE, moved);
      expect(stale.calls).toEqual({ searched: 1, given: 1 });
      if (fallback.status === 'placed') free_folded_figure(fallback.handle);
    } finally {
      free_document(handle);
    }
  });
});
