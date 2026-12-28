import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import { decodeCpGeometryToSnapshot } from '../../engine/oristudioCpGeometry';
import { holdAt, MIDDLE_OF_THE_PAPER } from '../../lib/cpFoldRuntime';
import { foldSegmentForExport } from '../../lib/creaseExportFold';
import { FOLD_RUN_NONE } from '../../lib/foldCancellation';
import { encodeLayerOrderRecord } from '../../lib/layerOrder/layerOrderRecord';
import { DEFAULT_FOLDED_MODEL } from '../../lib/orieditaNativeMetadata';
import { createBoundCpCaptureRuntime } from '../../store/workspaceStore/cpFoldRuntimeBindings';
import type { OristudioCpWorkerApi } from '../../workers/oristudioCpWorkerApi';
import {
  exportLayerOrderFor,
  exportLayerOrderOf,
  rememberExportLayerOrder,
  resetExportLayerOrdersForTest,
} from './exportLayerOrders';

/**
 * The export preview's fold held by its sheet's spot, with the real CP kernel
 * in Node (`implementation-plans/hold-still-face.md`, build decision 10): the
 * pleated strip (`oristudio-cp/pleated-strip.cp`, synthetic) folds from face
 * 9 under the middle of its paper, and from face 1 under a spot picked in it.
 * The two folds' sources have different digests — the digest hashes the face
 * held — so an order or a turn the session kept for the one is never found,
 * and never drawn, for the other.
 *
 * Skipped when the bridge has not been built; CI builds it first.
 */
const CP_WASM = resolve(process.cwd(), 'src/generated/oristudio-cp-wasm/oristudio_cp_wasm_bg.wasm');
const STRIP = resolve(process.cwd(), '../../tests/fixtures/oristudio-cp/pleated-strip.cp');

describe.skipIf(!existsSync(CP_WASM))(
  'an export fold held by its sheet’s spot, with the real kernel',
  () => {
    let kernel: OristudioCpWorkerApi;

    beforeAll(async () => {
      const { cpKernel } = await import('../../diagram/dataset/datasetKernel');
      kernel = cpKernel();
      resetExportLayerOrdersForTest();
    });

    it('folds from the face under the spot, and keeps an order chosen for another face to that face', async () => {
      const handle = await kernel.loadCp(readFileSync(STRIP, 'utf8'));
      const document = decodeCpGeometryToSnapshot(await kernel.documentGeometry(handle));
      const runtime = createBoundCpCaptureRuntime(kernel, handle, FOLD_RUN_NONE);
      const model = { ...DEFAULT_FOLDED_MODEL, state: 'Front0' as const };

      const middle = await foldSegmentForExport(
        runtime,
        document,
        null,
        MIDDLE_OF_THE_PAPER,
        model
      );
      // Face 1's middle, on the strip's top band (measured).
      const picked = await foldSegmentForExport(
        runtime,
        document,
        null,
        holdAt({ x: -80, y: -120 }),
        model
      );
      expect(middle.source?.startingFaceId).toBe(9);
      expect(picked.source?.startingFaceId).toBe(1);
      expect(picked.source?.digest).not.toBe(middle.source?.digest);

      // An order and a turn chosen in the dialog on the fold from the middle, kept for the session.
      const record = { faces: [], constraints: [], order: [] };
      const encoded = encodeLayerOrderRecord(record);
      if (!encoded.ok) throw new Error('encodes');
      const applied = { record, relations: new Uint32Array(), source: middle.source! };
      rememberExportLayerOrder(middle.source!.digest, {
        chosen: exportLayerOrderOf(applied, encoded.json),
        turnDeg: 90,
      });
      expect(exportLayerOrderFor(middle.source!.digest)?.turnDeg).toBe(90);
      // The fold from the spot finds none of it: its own kernel order, at no turn.
      expect(exportLayerOrderFor(picked.source!.digest)).toBeNull();
      await kernel.freeDocument(handle);
    });
  }
);
