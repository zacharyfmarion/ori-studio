import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import type { TFunction } from 'i18next';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import type {
  OristudioCpEstimationOrder,
  OristudioCpFoldedFigureDisplayStyle,
  OristudioCpFoldedFigureEntry,
  OristudioCpFoldedFigureModel,
  OristudioCpFoldedFigureRenderOptions,
  OristudioCpFoldedPaperScene,
  OristudioCpFoldSource,
} from '../../engine/oristudioCpTypes';
import type { Point } from '../../lib/geometry';
import type { LayerOrderRecord } from '../../lib/layerOrder/layerOrderRecord';
import type { LayerOrderSource } from '../../lib/layerOrder/layerOrderRequest';

/**
 * Holding a face still with the real kernels in Node
 * (`implementation-plans/hold-still-face.md`, D6 and build decision 7): the
 * store and the verbs over the built CP bridge, standing in for the worker as
 * an in-process client, and the host engine over the built Fold bridge on
 * in-process workers.
 *
 * - **The kabuto** (`flat-folder/kabuto.fold`, 9 orders) folded from the
 *   middle of its paper holds face 1; picked on a face across the paper, it
 *   is held by that face and still shows the order it showed — where a fold
 *   from scratch from that face shows another (measured: 14 of 22 spots) —
 *   and it gets a record of no constraints of that order, made by the engine.
 * - **The pleated strip** (`oristudio-cp/pleated-strip.cp`, synthetic, one
 *   order) folds from face 9 under its middle; picked on face 10, across the
 *   paper, the figure picked on starts its pose over, front up, while a
 *   second figure of the same sheet is held by face 10 from its back, its
 *   picture exactly where it was.
 *
 * Skipped when either bridge has not been built; CI builds them first.
 */
const ROOT = process.cwd();
const CP_WASM = resolve(ROOT, 'src/generated/oristudio-cp-wasm/oristudio_cp_wasm_bg.wasm');
const FOLD_WASM = resolve(ROOT, 'src/generated/oristudio-fold-wasm/oristudio_fold_wasm_bg.wasm');
const FIXTURES = resolve(ROOT, '../../tests/fixtures');
const available = existsSync(CP_WASM) && existsSync(FOLD_WASM);
type CpWasm = typeof import('../../generated/oristudio-cp-wasm/oristudio_cp_wasm');
type FoldWasm = typeof import('../../generated/oristudio-fold-wasm/oristudio_fold_wasm');

const kernel = vi.hoisted(() => ({ client: null as unknown, resolve: null as unknown }));

vi.mock('../../engines/engineHost', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../engines/engineHost')>();
  return {
    ...actual,
    connectEngine: async () => kernel.client,
    isEngineConnected: () => kernel.client !== null,
  };
});

// The host engine's door, onto in-process workers over the Fold bridge (no `Worker` in Node).
vi.mock('../../layer-order/host/hostEngineGateway', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../layer-order/host/hostEngineGateway')>()),
  resolveLayerOrder: (source: LayerOrderSource, record: LayerOrderRecord) =>
    (kernel.resolve as (source: LayerOrderSource, record: LayerOrderRecord) => Promise<unknown>)(
      source,
      record
    ),
}));

/** As the worker answers: in a later task. */
function later<T>(call: () => T): Promise<T> {
  let outcome: { value: T } | { error: unknown };
  try {
    outcome = { value: call() };
  } catch (error) {
    outcome = { error };
  }
  return new Promise((done, fail) =>
    setTimeout(() => ('error' in outcome ? fail(outcome.error) : done(outcome.value)), 0)
  );
}

/** The worker's API, the parts these verbs reach, over the wasm calls the worker makes. */
function inProcessClient(wasm: CpWasm) {
  const client = {
    operationDescriptors: () => later(() => wasm.cp_operation_descriptors()),
    loadCp: (text: string, title = '') => later(() => wasm.load_cp(text, title)),
    loadFoldFile: (text: string) => later(() => wasm.load_fold_file(text)),
    documentGeometry: (handle: number) => later(() => wasm.document_geometry(handle)),
    summary: (handle: number) => later(() => wasm.document_summary(handle)),
    sheetIndex: (handle: number) => later(() => wasm.sheet_index(handle)),
    freeDocument: (handle: number) => later(() => wasm.free_document(handle)),
    foldFigure: (
      handle: number,
      startingFaceId = 1,
      order: OristudioCpEstimationOrder = 'Order5',
      model?: OristudioCpFoldedFigureModel,
      selectedLineIds: number[] = [],
      runId = 0
    ) =>
      later(() =>
        selectedLineIds.length > 0
          ? wasm.folded_figure_fold_selected(
              handle,
              selectedLineIds,
              startingFaceId,
              order,
              model ?? null,
              runId
            )
          : wasm.folded_figure_fold(handle, startingFaceId, order, model ?? null, runId)
      ),
    foldedFigureSnapshot: (handle: number) => later(() => wasm.folded_figure_snapshot(handle)),
    foldedFigureRenderSnapshot: (
      handle: number,
      displayStyle?: OristudioCpFoldedFigureDisplayStyle,
      options?: OristudioCpFoldedFigureRenderOptions
    ) =>
      later(() =>
        wasm.folded_figure_render_snapshot(handle, displayStyle ?? null, options ?? null)
      ),
    setFoldedFigureModel: (handle: number, model: OristudioCpFoldedFigureModel) =>
      later(() => wasm.folded_figure_set_model(handle, model)),
    freeFoldedFigure: (handle: number) => later(() => wasm.free_folded_figure(handle)),
    foldedFigureSource: (handle: number, documentHandle?: number | null) =>
      later(() => wasm.folded_figure_source(handle, documentHandle ?? undefined)),
    foldedFigurePaperScene: (handle: number, documentHandle?: number | null) =>
      later(() => wasm.folded_figure_paper_scene(handle, documentHandle ?? undefined)),
    foldedFigureDigest: (handle: number) => later(() => wasm.folded_figure_digest(handle)),
    foldSourceOfSelection: (handle: number, lineIds: number[], startingFaceId = 1) =>
      later(() => wasm.fold_source_of_selection(handle, lineIds, startingFaceId)),
    startingFaceAt: (handle: number, lineIds: number[], spot?: Point | null) =>
      later(() => wasm.starting_face_at(handle, lineIds, spot ?? null)),
    foldSourceHeldAt: (source: OristudioCpFoldSource, spot?: Point | null) =>
      later(() => wasm.fold_source_held_at(source, spot ?? null)),
    foldFigureWithOrder: (
      source: OristudioCpFoldSource,
      relations: Uint32Array,
      model?: OristudioCpFoldedFigureModel,
      runId = 0
    ) => later(() => wasm.folded_figure_fold_with_order(source, relations, model ?? null, runId)),
    foldFigureToCase: (
      handle: number,
      objective: number,
      order: OristudioCpEstimationOrder = 'Order5',
      runId = 0
    ) => later(() => wasm.folded_figure_fold_to_case(handle, objective, order, runId)),
  };
  // A call these verbs were not expected to make fails loudly.
  return new Proxy(client, {
    get: (target, name) =>
      name in target || name === 'then'
        ? target[name as keyof typeof target]
        : () => Promise.reject(new Error(`the in-process kernel has no ${String(name)}`)),
  });
}

const t = ((_key: string, fallback: string) => fallback) as unknown as TFunction;

/** Each face's ring on the sheet, by kernel face index. */
function sheetRings(scene: OristudioCpFoldedPaperScene): Point[][] {
  return scene.faces.map((face) => face.points.map((point) => scene.sheet_points[point]!));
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

describe.skipIf(!available)('holding a face still, with the real kernels', () => {
  let wasm: CpWasm;
  let fold: FoldWasm;
  let store: typeof import('./store').useWorkspaceStore;
  let verbs: typeof import('../../cp-workspace/folded/foldedFigureVerbs');
  let handles: typeof import('../../cp-workspace/folded/foldedFigureHandles');
  let relationsOf: typeof import('../../layer-order/engine/layerOrderSceneRelations').layerOrderSceneRelations;
  let held: typeof import('../../cp-workspace/held/heldOrder');
  let placed: typeof import('../../cp-workspace/adapters/cpFoldedToScene');
  let cpModelToSvg: typeof import('../../lib/creasePatternViewport').cpModelToSvg;

  beforeAll(async () => {
    wasm = await import('../../generated/oristudio-cp-wasm/oristudio_cp_wasm');
    wasm.initSync({ module: readFileSync(CP_WASM) });
    fold = await import('../../generated/oristudio-fold-wasm/oristudio_fold_wasm');
    fold.initSync({ module: readFileSync(FOLD_WASM) });
    kernel.client = inProcessClient(wasm);
    const { createLayerOrderResolveBatch } =
      await import('../../layer-order/host/layerOrderHostEngine');
    const { inProcessLayerOrderWorkers } =
      await import('../../layer-order/engine/layerOrderEngine.fixtures');
    const { createLayerOrderBridgeBackend } = await import('../../workers/layerOrderBridgeBackend');
    kernel.resolve = async (source: LayerOrderSource, record: LayerOrderRecord) => {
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
    store = (await import('./store')).useWorkspaceStore;
    verbs = await import('../../cp-workspace/folded/foldedFigureVerbs');
    handles = await import('../../cp-workspace/folded/foldedFigureHandles');
    relationsOf = (await import('../../layer-order/engine/layerOrderSceneRelations'))
      .layerOrderSceneRelations;
    held = await import('../../cp-workspace/held/heldOrder');
    placed = await import('../../cp-workspace/adapters/cpFoldedToScene');
    cpModelToSvg = (await import('../../lib/creasePatternViewport')).cpModelToSvg;
    const { useSettingsStore } = await import('../settingsStore');
    useSettingsStore.getState().setFoldWarningEnabled(false);
  });

  const state = () => store.getState();
  const figureOf = (id: string) =>
    state().oristudioCpFoldedFigures.find((figure) => figure.id === id)!;
  const sceneOf = (figure: OristudioCpFoldedFigureEntry) =>
    wasm.folded_figure_paper_scene(figure.handle!) as OristudioCpFoldedPaperScene;

  async function open(fixture: string, format: 'fold' | 'cp'): Promise<number[]> {
    await handles.resetFoldedFigureHandles();
    const { loadOristudioCpDocumentFromText } = await import('./oristudioCpRuntime');
    const document = await loadOristudioCpDocumentFromText(
      readFileSync(resolve(FIXTURES, fixture), 'utf8'),
      {
        format,
        filename: fixture,
      }
    );
    store.setState({
      oristudioCpDocument: document,
      oristudioCpFoldedFigures: [],
      oristudioCpActiveFoldedFigureId: null,
      oristudioCpHeldSpots: [],
      oristudioCpHistoryPast: [],
      oristudioCpHistoryFuture: [],
      activePanelId: 'crease-pattern',
    });
    return Array.from({ length: document.summary.line_segments }, (_, index) => index + 1);
  }

  it('keeps the order the kabuto shows when held by a face across the paper, with a record of it', async () => {
    const lines = await open('flat-folder/kabuto.fold', 'fold');
    await verbs.foldCreases(lines, t);
    const before = state().oristudioCpFoldedFigures[0]!;
    // Its middle is a vertex, where the tie-break holds face 1.
    expect(before).toMatchObject({ startingFaceId: 1, heldAt: null });
    const shown = sceneOf(before);
    const faces = sheetRings(shown);

    // Face 2 lies across the paper from face 1 (measured).
    const outcome = await verbs.holdFoldedFigureFaceAsEntry(before.id, centroid(faces[1]!), t);
    expect(outcome).toEqual({ status: 'held', sideChanged: true, left: 0 });
    const after = figureOf(before.id);
    expect(after.startingFaceId).toBe(2);
    expect(after.snapshot?.shown_order).toBe('given');

    // The order on screen is the one it showed, read from the face held now: every pair swapped.
    const kept = held.relationsHeldBy(relationsOf(shown), true);
    expect(held.sameRelations(relationsOf(sceneOf(after)), kept)).toBe(true);
    // Where folding from scratch from face 2 shows another order: the test has teeth.
    const document = state().oristudioCpDocument!.handle;
    const scratch = wasm.folded_figure_fold_selected(document, lines, 2, 'Order5', null, 0) as {
      handle: number;
    };
    const scratchScene = wasm.folded_figure_paper_scene(
      scratch.handle
    ) as OristudioCpFoldedPaperScene;
    wasm.free_folded_figure(scratch.handle);
    expect(held.sameRelations(relationsOf(scratchScene), kept)).toBe(false);

    // And a record of no constraints of that order, made by the engine, which the figure keeps.
    expect(after.layerOrder?.kind).toBe('record');
    if (after.layerOrder?.kind !== 'record') throw new Error('a record');
    expect(after.layerOrder.record.constraints).toEqual([]);
    expect(after.layerOrder.record.order.length).toBeGreaterThan(0);
  }, 60_000);

  it('turns the strip over for the figure picked on, and keeps its sheet’s other figure where it is drawn', async () => {
    const lines = await open('oristudio-cp/pleated-strip.cp', 'cp');
    await verbs.foldCreases(lines, t);
    await verbs.foldCreases(lines, t);
    const [first, second] = state().oristudioCpFoldedFigures;
    // The middle of the strip is in face 9.
    expect(first).toMatchObject({ startingFaceId: 9, heldAt: null });
    expect(second).toMatchObject({ startingFaceId: 9, heldAt: null });
    const secondScene = sceneOf(second!);
    const whereDrawn = (
      figure: OristudioCpFoldedFigureEntry,
      scene: OristudioCpFoldedPaperScene
    ) => {
      const pivot = placed.foldedFigurePivot(figure);
      const at = new Map<number, Point>();
      scene.faces.forEach((face) =>
        face.points.forEach((point, k) =>
          at.set(
            point,
            placed.applyFoldedPlacementToPoint(
              cpModelToSvg(face.outline[k]!),
              figure.placement,
              pivot
            )
          )
        )
      );
      return at;
    };
    const secondBefore = whereDrawn(second!, secondScene);

    // Face 10, centred on (40, 40), lies across the paper from face 9.
    const outcome = await verbs.holdFoldedFigureFaceAsEntry(first!.id, { x: 40, y: 40 }, t);
    expect(outcome).toEqual({ status: 'held', sideChanged: true, left: 0 });
    expect(state().oristudioCpHistoryPast.map((entry) => entry.label)).toEqual([
      'Fold model',
      'Fold model',
      'Hold face still',
    ]);

    // The figure picked on: face 10 front up, Rotation 0.
    const picked = figureOf(first!.id);
    expect(picked.startingFaceId).toBe(10);
    expect(picked.snapshot?.model.state).toBe('Front0');
    expect(picked.placement.rotation).toBe(0);
    // The spot kept is the inside of face 10, never the click.
    const document = state().oristudioCpDocument!.handle;
    expect(wasm.starting_face_at(document, lines, picked.heldAt)).toMatchObject({
      starting_face_id: 10,
      found: 'spot',
    });
    expect(picked.heldAt).not.toEqual({ x: 40, y: 40 });

    // The other: face 10 from its back, every corner where it was drawn.
    const other = figureOf(second!.id);
    expect(other.startingFaceId).toBe(10);
    expect(other.snapshot?.model.state).toBe('Back1');
    const secondAfter = whereDrawn(other, sceneOf(other));
    expect(secondAfter.size).toBe(secondBefore.size);
    for (const [point, was] of secondBefore) {
      const now = secondAfter.get(point)!;
      expect(Math.hypot(now.x - was.x, now.y - was.y)).toBeLessThan(1e-6);
    }

    // One undo puts the spot and both figures back.
    await state().undo();
    expect(state().oristudioCpHeldSpots).toEqual([]);
    expect(figureOf(first!.id).startingFaceId).toBe(9);
    expect(figureOf(second!.id).startingFaceId).toBe(9);
  }, 60_000);
});
