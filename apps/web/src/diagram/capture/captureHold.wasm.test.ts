import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import { heldSpotFor, NO_HELD_SPOTS, type HeldSpotEntry } from '../../cp-workspace/held/heldSpots';
import {
  relationsHeldBy,
  sameRelations,
  shownOrderRecord,
} from '../../cp-workspace/held/heldOrder';
import { regionReferenceFor } from '../../cp-workspace/regions/regionReference';
import { sheetRegions } from '../../cp-workspace/sheets/cpSheetRegions';
import { decodeCpGeometryToSnapshot } from '../../engine/oristudioCpGeometry';
import { CpSheetIndex } from '../../engine/oristudioCpSheetIndex';
import type {
  OristudioCpDocumentSnapshot,
  OristudioCpFoldedPaperScene,
} from '../../engine/oristudioCpTypes';
import { layerOrderSceneRelations } from '../../layer-order/engine/layerOrderSceneRelations';
import { FOLD_RUN_NONE } from '../../lib/foldCancellation';
import type { Point } from '../../lib/geometry';
import type { LayerOrderRecord } from '../../lib/layerOrder/layerOrderRecord';
import type { LayerOrderSource } from '../../lib/layerOrder/layerOrderRequest';
import { createBoundCpCaptureRuntime } from '../../store/workspaceStore/cpFoldRuntimeBindings';
import type { OristudioCpWorkerApi } from '../../workers/oristudioCpWorkerApi';
import {
  DEFAULT_DIAGRAM_STYLE,
  type DiagramCpRender,
  type DiagramCpScope,
} from '../document/diagramDocument';
import { BEFORE_HELD_FACES } from './capture.fixtures';
import { chooseStepCreases, knownCreasesOf } from './captureCreases';
import {
  captureModel,
  captureStep,
  type CaptureStepRequest,
  type CpCaptureRuntime,
} from './captureFolded';
import {
  stepFoldSource,
  stepLayerOrderOf,
  type CaptureLayerOrderResolve,
} from './captureLayerOrder';
import { linkStatus } from './linkStatus';
import { followSheetHold, NEW_LINK_HOLD } from './stepHold';

/**
 * A Diagram step's held face with the real kernels in Node
 * (`implementation-plans/hold-still-face.md`, D6 and build decision 11): the
 * capture over the built CP bridge, called in-process as the corpus does
 * (`diagram/dataset/datasetKernel.ts`), and the host engine over the built
 * Fold bridge on in-process workers.
 *
 * - **The pleated strip** (`oristudio-cp/pleated-strip.cp`, synthetic, one
 *   order): a step captured before held faces keeps face 1 and its picture;
 *   a link made now holds face 9, under the middle of its paper, and records
 *   the middle.
 * - **The kabuto** (`flat-folder/kabuto.fold`, 9 orders): a spot picked on
 *   face 2, across the paper from face 1, makes a step captured before held
 *   faces out of date; Refresh holds it, keeping the step's turn and side and
 *   the order it showed — where a fold from scratch from face 2 shows
 *   another (measured: 14 of 22 spots) — with a record of no constraints of
 *   it, made by the engine, which the next Refresh keeps.
 *
 * Skipped when either bridge has not been built; CI builds them first.
 */
const ROOT = process.cwd();
const CP_WASM = resolve(ROOT, 'src/generated/oristudio-cp-wasm/oristudio_cp_wasm_bg.wasm');
const FOLD_WASM = resolve(ROOT, 'src/generated/oristudio-fold-wasm/oristudio_fold_wasm_bg.wasm');
const FIXTURES = resolve(ROOT, '../../tests/fixtures');
const available = existsSync(CP_WASM) && existsSync(FOLD_WASM);

interface Opened {
  document: OristudioCpDocumentSnapshot;
  sheets: CpSheetIndex;
  scope: DiagramCpScope;
  /** The capture's kernel, every fold's starting face written down, and the scene of the last figure it let go. */
  runtime: CpCaptureRuntime;
  folds: number[];
  lastScene: () => OristudioCpFoldedPaperScene | null;
  handle: number;
}

describe.skipIf(!available)(
  'a Diagram step held by its sheet’s face, with the real kernels',
  () => {
    let kernel: OristudioCpWorkerApi;
    let resolveOrder: CaptureLayerOrderResolve;

    beforeAll(async () => {
      const { cpKernel } = await import('../dataset/datasetKernel');
      kernel = cpKernel();
      const fold = await import('../../generated/oristudio-fold-wasm/oristudio_fold_wasm');
      fold.initSync({ module: readFileSync(FOLD_WASM) });
      const { createLayerOrderResolveBatch } =
        await import('../../layer-order/host/layerOrderHostEngine');
      const { inProcessLayerOrderWorkers } =
        await import('../../layer-order/engine/layerOrderEngine.fixtures');
      const { createLayerOrderBridgeBackend } =
        await import('../../workers/layerOrderBridgeBackend');
      resolveOrder = async (source: LayerOrderSource, record: LayerOrderRecord) => {
        const workers = inProcessLayerOrderWorkers(() =>
          createLayerOrderBridgeBackend(new fold.FoldEngine())
        );
        const batch = createLayerOrderResolveBatch({ spawn: workers.spawn });
        try {
          return await batch.resolve(source, record);
        } finally {
          batch.close();
        }
      };
    });

    async function open(fixture: string): Promise<Opened> {
      const text = readFileSync(resolve(FIXTURES, fixture), 'utf8');
      const handle = fixture.endsWith('.cp')
        ? await kernel.loadCp(text)
        : await kernel.loadFold(text);
      const document = decodeCpGeometryToSnapshot(await kernel.documentGeometry(handle));
      const sheets = new CpSheetIndex(await kernel.sheetIndex(handle));
      const [sheet] = sheetRegions(sheets);
      const bound = createBoundCpCaptureRuntime(kernel, handle, FOLD_RUN_NONE);
      const folds: number[] = [];
      let last: OristudioCpFoldedPaperScene | null = null;
      const runtime: CpCaptureRuntime = {
        ...bound,
        fold: (face, order, model, lines) => {
          folds.push(face);
          return bound.fold(face, order, model, lines);
        },
        free: async (figure) => {
          last = await bound.paperScene(figure);
          return bound.free(figure);
        },
      };
      return {
        document,
        sheets,
        scope: { kind: 'segment', region: regionReferenceFor(sheet!) },
        runtime,
        folds,
        lastScene: () => last,
        handle,
      };
    }

    function request(
      at: Opened,
      render: DiagramCpRender,
      patch: Partial<CaptureStepRequest> = {}
    ): CaptureStepRequest {
      return {
        document: at.document,
        sheets: at.sheets,
        scope: at.scope,
        render,
        style: DEFAULT_DIAGRAM_STYLE,
        hold: BEFORE_HELD_FACES,
        heldSpots: NO_HELD_SPOTS,
        ...patch,
      };
    }

    async function captured(at: Opened, ask: CaptureStepRequest) {
      const result = await captureStep(at.runtime, ask);
      if (result.status !== 'captured' || result.captured.kind !== 'picture')
        throw new Error(`not captured: ${result.status}`);
      return { source: result.source, key: result.captured.picture.key, scene: at.lastScene()! };
    }

    /** A spot inside face `face` (1-based) of a fold of every line, keyed to the sheet as Edit keeps one. */
    function spotOnFace(
      at: Opened,
      scene: OristudioCpFoldedPaperScene,
      face: number
    ): HeldSpotEntry {
      const ring = scene.faces[face - 1]!.points.map((point) => scene.sheet_points[point]!);
      const choice = chooseStepCreases(at.document, at.scope, at.sheets);
      if (choice.status !== 'found') throw new Error('found');
      return { kind: 'spot', spot: heldSpotFor(choice.creases, centroid(ring)) };
    }

    const FLAT: DiagramCpRender = {
      mode: 'folded-flat',
      side: 'front',
      rotationDeg: 0,
      foldCase: 1,
    };

    it('keeps face 1 and its picture for a step captured before held faces, and holds the middle for a link made now', async () => {
      const strip = await open('oristudio-cp/pleated-strip.cp');
      const before = await captured(strip, request(strip, FLAT));
      const again = await captured(
        strip,
        request(strip, FLAT, { hold: followSheetHold(before.source) })
      );
      expect(strip.folds).toEqual([1, 1]);
      expect(before.source).not.toHaveProperty('held');
      expect(again.key).toBe(before.key);
      expect(linkStatus(before.source, strip.document, strip.sheets, NO_HELD_SPOTS)).toBe(
        'current'
      );

      const linked = await captured(strip, request(strip, FLAT, { hold: NEW_LINK_HOLD }));
      // The middle of the strip lies in face 9 (measured).
      expect(strip.folds.at(-1)).toBe(9);
      expect(linked.source.held).toBe('middle');
      // On its side from face 1, upright from face 9: another picture.
      expect(linked.key).not.toBe(before.key);
      expect(linkStatus(linked.source, strip.document, strip.sheets, NO_HELD_SPOTS)).toBe(
        'current'
      );
      await kernel.freeDocument(strip.handle);
    }, 60_000);

    it('puts a step out of date when its sheet’s spot is picked, and Refresh holds it, keeping its turn, side and order', async () => {
      const kabuto = await open('flat-folder/kabuto.fold');
      const posed: DiagramCpRender = {
        mode: 'folded-flat',
        side: 'back',
        rotationDeg: 45,
        foldCase: 1,
      };
      const before = await captured(kabuto, request(kabuto, posed));
      expect(kabuto.folds).toEqual([1]);
      const shown = layerOrderSceneRelations(before.scene);

      // Face 2 lies across the paper from face 1 (measured).
      const picked = [spotOnFace(kabuto, before.scene, 2)];
      expect(linkStatus(before.source, kabuto.document, kabuto.sheets, NO_HELD_SPOTS)).toBe(
        'current'
      );
      expect(linkStatus(before.source, kabuto.document, kabuto.sheets, picked)).toBe('stale');

      const refreshed = await captured(
        kabuto,
        request(kabuto, before.source.render, {
          scope: before.source.scope,
          known: knownCreasesOf(before.source),
          hold: followSheetHold(before.source),
          heldSpots: picked,
          reheld: { resolve: resolveOrder },
        })
      );
      const spot = picked[0]!.kind === 'spot' ? picked[0]!.spot.at : null;
      expect(refreshed.source.held).toEqual({ at: [spot!.x, spot!.y] });
      expect(refreshed.source.render).toMatchObject({ side: 'back', rotationDeg: 45 });
      // The order it showed, read from face 2's front: every pair swapped.
      const kept = relationsHeldBy(shown, true);
      expect(sameRelations(layerOrderSceneRelations(refreshed.scene), kept)).toBe(true);
      // Where a fold from scratch from face 2 shows another: the test has teeth.
      const scratch = await kabuto.runtime.fold(2, 'Order5', undefined, lineIdsOf(kabuto));
      const scratchScene = await kabuto.runtime.paperScene(scratch.handle);
      await kabuto.runtime.free(scratch.handle);
      expect(sameRelations(layerOrderSceneRelations(scratchScene!), kept)).toBe(false);
      // A record of no constraints of the order kept, which it carries from here on.
      const record = stepLayerOrderOf(refreshed.source.layerOrder);
      expect(record?.record.constraints).toEqual([]);
      expect(record?.record.order.length).toBeGreaterThan(0);
      expect(linkStatus(refreshed.source, kabuto.document, kabuto.sheets, picked)).toBe('current');

      // The next Refresh holds the same face and restores the record: the same picture.
      const next = await captured(
        kabuto,
        request(kabuto, refreshed.source.render, {
          scope: refreshed.source.scope,
          known: knownCreasesOf(refreshed.source),
          hold: followSheetHold(refreshed.source),
          heldSpots: picked,
          reheld: { resolve: resolveOrder },
          layerOrder: { kind: 'record', json: refreshed.source.layerOrder!, resolve: resolveOrder },
        })
      );
      expect(next.key).toBe(refreshed.key);
      expect(next.source.held).toEqual(refreshed.source.held);
      await kernel.freeDocument(kabuto.handle);
    }, 120_000);

    // The Hold still pin on one step (P3–P5): what `applyHeldToStep` asks a capture for, the dialog's Apply
    // answered as the dialog answers it.
    it('holds a face picked across the paper for one step, keeping the order on screen, as a fresh capture from it draws it', async () => {
      const kabuto = await open('flat-folder/kabuto.fold');
      const posed: DiagramCpRender = {
        mode: 'folded-flat',
        side: 'back',
        rotationDeg: 45,
        foldCase: 1,
      };
      const before = await captured(kabuto, request(kabuto, posed));
      const lineIds = lineIdsOf(kabuto);
      // What the dialog opened on: the step's fold from face 1, and the order it shows, from face 1's front.
      const opened = await stepFoldSource(
        kabuto.runtime,
        lineIds,
        captureModel(kabuto.document, 'back'),
        { startingFace: 1 }
      );
      const shown = layerOrderSceneRelations(opened.scene!);
      expect(sameRelations(shown, layerOrderSceneRelations(before.scene))).toBe(true);
      // The record Apply saves: the engine's save of the order shown, no constraints.
      const saved = await resolveOrder(opened.source, shownOrderRecord(opened.scene!)!, undefined);
      if (saved.outcome !== 'applied') throw new Error(`not applied: ${saved.outcome}`);
      // The pin moved to face 2, across the paper from face 1 (measured), and the dialog turned it.
      const spot = pointInFace(before.scene, 2);
      const capture = (render: DiagramCpRender, patch: Partial<CaptureStepRequest>) =>
        captured(
          kabuto,
          request(kabuto, render, {
            scope: before.source.scope,
            known: knownCreasesOf(before.source),
            ...patch,
          })
        );
      const held = await capture(
        { mode: 'folded-flat', side: 'front', rotationDeg: 30, foldCase: 1 },
        {
          hold: { follow: 'pick', spot },
          layerOrder: {
            kind: 'applied',
            applied: { record: saved.record, relations: shown, source: opened.source },
            frame: opened.frame,
            held: { spot, startingFaceId: 2 },
          },
        }
      );
      // The order on screen, read from face 2's front: every pair swapped.
      const kept = relationsHeldBy(shown, true);
      expect(sameRelations(layerOrderSceneRelations(held.scene), kept)).toBe(true);
      // Where a fold from scratch from face 2 shows another: the test has teeth.
      const scratch = await kabuto.runtime.fold(2, 'Order5', undefined, lineIds);
      const scratchScene = await kabuto.runtime.paperScene(scratch.handle);
      await kabuto.runtime.free(scratch.handle);
      expect(sameRelations(layerOrderSceneRelations(scratchScene!), kept)).toBe(false);
      // Held for the step alone, from its sheet's least corner; from the front at the dialog's turn; its record kept.
      const choice = chooseStepCreases(kabuto.document, kabuto.scope, kabuto.sheets);
      if (choice.status !== 'found') throw new Error('found');
      const { minX, minY } = choice.creases.sheet.bounds;
      expect(held.source.held).toEqual({ at: [spot.x - minX, spot.y - minY], own: true });
      expect(held.source.render).toMatchObject({ side: 'front', rotationDeg: 30 });
      expect(stepLayerOrderOf(held.source.layerOrder)?.record.constraints).toEqual([]);
      // Never out of date for a hold, whatever the sheet picks.
      for (const spots of [NO_HELD_SPOTS, [spotOnFace(kabuto, before.scene, 3)]]) {
        expect(linkStatus(held.source, kabuto.document, kabuto.sheets, spots)).toBe('current');
      }

      // A fresh capture from that face — a Refresh, which keeps it — draws the very picture.
      kabuto.folds.length = 0;
      const fresh = await capture(held.source.render, {
        hold: followSheetHold(held.source),
        heldSpots: [spotOnFace(kabuto, before.scene, 3)],
        reheld: { resolve: resolveOrder },
        layerOrder: { kind: 'record', json: held.source.layerOrder!, resolve: resolveOrder },
      });
      expect(kabuto.folds).toEqual([2]);
      expect(fresh.key).toBe(held.key);
      expect(fresh.source.held).toEqual(held.source.held);
      await kernel.freeDocument(kabuto.handle);
    }, 120_000);

    /** Every foldable line of the opened pattern's one sheet, as its capture folds them. */
    function lineIdsOf(at: Opened): number[] {
      const choice = chooseStepCreases(at.document, at.scope, at.sheets);
      if (choice.status !== 'found') throw new Error('found');
      return [...choice.creases.foldLineIds];
    }
  }
);

/** A point inside face `face` (1-based) of a fold's paper scene, in the crease pattern's coordinates. */
function pointInFace(scene: OristudioCpFoldedPaperScene, face: number): Point {
  return centroid(scene.faces[face - 1]!.points.map((point) => scene.sheet_points[point]!));
}

function centroid(ring: Point[]): Point {
  let twice = 0;
  let x = 0;
  let y = 0;
  ring.forEach((a, at) => {
    const b = ring[(at + 1) % ring.length]!;
    const cross = a.x * b.y - b.x * a.y;
    twice += cross;
    x += (a.x + b.x) * cross;
    y += (a.y + b.y) * cross;
  });
  return { x: x / (3 * twice), y: y / (3 * twice) };
}
