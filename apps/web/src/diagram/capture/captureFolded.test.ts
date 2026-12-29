// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest';
import type {
  OristudioCpFold3dFoldResult,
  OristudioCpFold3dGivenOrder,
  OristudioCpFoldedPaperScene,
} from '../../engine/oristudioCpTypes';
import { regionReferenceFor } from '../../cp-workspace/regions/regionReference';
import { DEFAULT_FOLDED_3D_CAMERA, antipodalCamera } from '../../paper3d/folded3dCamera';
import { folded3dSceneStyleKey } from '../../paper3d/folded3dScene';
import type { LayerSpreadOptions } from '../../cp-workspace/folded/foldedLayerSpread';
import { sheetRegions } from '../../cp-workspace/sheets/cpSheetRegions';
import { line, sceneOf, sheetWithCrease } from '../../lib/paper/paperScene.fixtures';
import {
  createDiagram,
  DEFAULT_DIAGRAM_STYLE,
  insertSteps,
  createStep,
  type DiagramCpRender,
  type DiagramCpScope,
  type DiagramHeldFace,
  type DiagramPaperFaces,
} from '../document/diagramDocument';
import { readDiagram, writeDiagram } from '../document/diagramFile';
import { diagramPaperStyle } from '../pictures/diagramPaperStyle';
import { paintScene } from '../pictures/paintDiagramStep';
import { simulatorSceneStyleKey } from '../../simulator/simulatorExportTarget';
import { encodeSimulatorShapeState } from '../../simulator/simulatorShape';
import { heldSpotFor, NO_HELD_SPOTS, type HeldSpotEntry } from '../../cp-workspace/held/heldSpots';
import { relationsHeldBy } from '../../cp-workspace/held/heldOrder';
import { layerOrderSceneRelations } from '../../layer-order/engine/layerOrderSceneRelations';
import { followSheetHold, keepStepHold, NEW_LINK_HOLD } from './stepHold';
import {
  BEFORE_HELD_FACES,
  cpDocument,
  fakeCaptureRuntime,
  fakeFoldSource,
  fakeLayerOrderResolutions,
  halfFoldOnSheetKernelScene,
  LEFT_FOLD_LINE_IDS,
  movedLines,
  ORDERED_HANDLE,
  STEP_LAYER_ORDER,
  STEP_LAYER_ORDER_IN_SOURCE,
  stepLayerOrderJson,
  TWO_SQUARES,
  twoSquaresIndex,
} from './capture.fixtures';
import {
  captureModel,
  captureStep,
  readFlatPicture,
  SCENE_BUDGET_BYTES,
  storeScene,
  type CaptureStepRequest,
  type SimulateShape,
} from './captureFolded';
import { chooseStepCreases } from './captureCreases';
import {
  diagramLayerOrderFrame,
  stepLayerOrderOf,
  type CaptureLayerOrderResolve,
} from './captureLayerOrder';
import type { LayerOrderResolution } from '../../layer-order/host/hostEngineGateway';
import type { LayerOrderAttention } from '../../lib/layerOrder/layerOrderRecord';
import type { LayerOrderSource } from '../../lib/layerOrder/layerOrderRequest';
import { layerOrderSourceOf } from '../../lib/layerOrder/layerOrderSource';
import { CAPTURE_PX_PER_UNIT, storedSceneStep } from './captureGeometry';
import { foldedOrderOfScene } from './stepFoldedOrder';
import { cpSource, stepsIn } from '../document/diagramSteps.fixtures';
import { affineSpread, layerSpread } from '../../cp-workspace/folded/foldedLayerSpread';
import { foldedPaintOrder, foldedSceneEpsilon } from '../../cp-workspace/folded/foldedFlatScene';

const folded3dStoredScene = vi.hoisted(() => ({ folded3dFigureScene: vi.fn() }));
vi.mock('../../cp-workspace/folded/folded3dStoredScene', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../cp-workspace/folded/folded3dStoredScene')>()),
  ...folded3dStoredScene,
  settledFolded3dFigureScene: folded3dStoredScene.folded3dFigureScene,
}));

const sheets = twoSquaresIndex();
const [left] = sheetRegions(sheets);
const scope: DiagramCpScope = { kind: 'segment', region: regionReferenceFor(left!) };

function request(
  render: DiagramCpRender,
  patch: Partial<CaptureStepRequest> = {}
): CaptureStepRequest {
  return {
    document: cpDocument(),
    sheets,
    scope,
    render,
    style: DEFAULT_DIAGRAM_STYLE,
    hold: BEFORE_HELD_FACES,
    heldSpots: NO_HELD_SPOTS,
    ...patch,
  };
}

const FLAT: DiagramCpRender = { mode: 'folded-flat', side: 'front', rotationDeg: 0, foldCase: 1 };

/** The left square's diagonal as a partial fold: the pattern folds in 3D. */
const partial = () =>
  cpDocument(undefined, (cp, id) => (id === 8 ? { ...cp, fold_magnitude: 90 } : cp));

describe('captureStep, a crease pattern', () => {
  it('draws the creases with no fold, and records what it was made from', async () => {
    const runtime = fakeCaptureRuntime();
    const result = await captureStep(runtime, request({ mode: 'crease-pattern', rotationDeg: 30 }));
    expect(runtime.fold).not.toHaveBeenCalled();
    expect(result.status).toBe('captured');
    if (result.status !== 'captured') return;
    expect(result.source).toMatchObject({
      kind: 'cp',
      scope,
      render: { mode: 'crease-pattern', rotationDeg: 30 },
    });
    expect(result.source.thumbnail.strokes.length).toBeGreaterThan(0);
    expect(result.captured).toMatchObject({
      kind: 'picture',
      picture: { kind: 'scene', paperScale: CAPTURE_PX_PER_UNIT },
    });
  });

  it('names the pattern it was asked of on the source, and nothing for the open one', async () => {
    const CP: DiagramCpRender = { mode: 'crease-pattern', rotationDeg: 0 };
    const sourceOf = async (patch: Partial<CaptureStepRequest>) => {
      const result = await captureStep(fakeCaptureRuntime(), request(CP, patch));
      if (result.status !== 'captured') throw new Error('captured');
      return result.source;
    };
    expect((await sourceOf({ pattern: 'asset-cp' })).pattern).toBe('asset-cp');
    expect('pattern' in (await sourceOf({}))).toBe(false);
  });

  // The stored scene lost every line's `joined` flags on its way through the
  // file's reader, so the border's corners painted with butt-cap notches.
  it('paints its stored picture with the joins its lines were captured with', async () => {
    const result = await captureStep(
      fakeCaptureRuntime(),
      request({ mode: 'crease-pattern', rotationDeg: 0 })
    );
    if (result.status !== 'captured' || result.captured.kind !== 'picture')
      throw new Error('captured');
    const picture = result.captured.picture;
    if (picture.kind !== 'scene') throw new Error('a scene');
    expect(picture.sceneJson).toContain('"joined"');
    const painted = paintScene({ kind: 'scene', picture, pattern: true }, DEFAULT_DIAGRAM_STYLE)!;
    // Round joins at the shared ends, where the diagram's butt-capped pens would notch.
    expect(painted.svg).toMatch(/stroke-linecap="round"/);
  });

  // Refresh, Show as or a Pose verb on a step whose pattern moved since it was captured.
  it('captures a moved sheet by what the step remembers, its fingerprint unchanged, and follows it there', async () => {
    const CP: DiagramCpRender = { mode: 'crease-pattern', rotationDeg: 0 };
    const before = await captureStep(fakeCaptureRuntime(), request(CP));
    if (before.status !== 'captured') throw new Error('captured');
    const known = { fingerprint: before.source.fingerprint, drawn: true };
    const moved = twoSquaresIndex({ dx: 750.3, dy: -12.9 });
    const after = await captureStep(
      fakeCaptureRuntime(),
      request(CP, {
        document: cpDocument(movedLines(TWO_SQUARES, 750.3, -12.9)),
        sheets: moved,
        known,
      })
    );
    if (after.status !== 'captured') throw new Error('captured after the move');
    expect(after.source.fingerprint).toBe(before.source.fingerprint);
    expect(after.source.scope.region).toEqual(regionReferenceFor(sheetRegions(moved)[0]!));
    // In its place, the scope it was asked with stands — a stale id hint and
    // all, which a re-anchor to the segment would have replaced.
    const asked: DiagramCpScope = {
      kind: 'segment',
      region: { ...regionReferenceFor(left!), segmentIdHint: 99 },
    };
    const again = await captureStep(fakeCaptureRuntime(), request(CP, { scope: asked, known }));
    if (again.status !== 'captured') throw new Error('captured in place');
    expect(again.source.scope).toEqual(asked);
  });

  // A sheet's paper is its outline until its own faces say otherwise: an empty
  // border loop inside it is a hole wherever the kernel certifies the faces,
  // and the picture leaves it unfilled, as the whole canvas's faces did.
  it("fills the paper its sheet's faces cover, a hole left out", async () => {
    const outline = left!.boundary[0]!;
    const hole = [
      { x: 30, y: 30 },
      { x: 30, y: 60 },
      { x: 60, y: 60 },
      { x: 60, y: 30 },
    ];
    const rings = async (sheetPaper?: CaptureStepRequest['sheetPaper']) => {
      const result = await captureStep(
        fakeCaptureRuntime(),
        request({ mode: 'crease-pattern', rotationDeg: 0 }, { sheetPaper })
      );
      if (result.status !== 'captured' || result.captured.kind !== 'picture')
        throw new Error('captured');
      const picture = result.captured.picture;
      if (picture.kind !== 'scene') throw new Error('a scene');
      const scene = JSON.parse(picture.sceneJson) as {
        items: { kind: string; rings?: unknown[] }[];
      };
      return scene.items.find((item) => item.kind === 'face')?.rings?.length;
    };
    expect(await rings()).toBe(1);
    expect(await rings(async () => null)).toBe(1);
    expect(await rings(async () => [outline, hole])).toBe(2);
  });

  it('says why when there is nothing to capture', async () => {
    const runtime = fakeCaptureRuntime();
    expect(await captureStep(runtime, request(FLAT, { sheets: null }))).toEqual({
      status: 'unknown',
    });
    expect(
      await captureStep(runtime, request(FLAT, { sheets: twoSquaresIndex({ left: false }) }))
    ).toEqual({ status: 'missing' });
    expect(runtime.fold).not.toHaveBeenCalled();
  });
});

describe('captureStep, simulated (D19)', () => {
  const VIEW = { yaw: 0.5, pitch: -0.7, zoom: 1.4 };
  const SIMULATED: DiagramCpRender = { mode: 'simulated', foldPercent: 0, view: VIEW };

  it('takes the simulator’s flat sheet for the region at its camera, folding nothing, in the simulator’s light', async () => {
    const runtime = fakeCaptureRuntime();
    const simulateFlat = vi.fn(async () => sheetWithCrease());
    const result = await captureStep(runtime, request(SIMULATED, { simulateFlat }));
    expect(runtime.fold).not.toHaveBeenCalled();
    expect(simulateFlat).toHaveBeenCalledOnce();
    const [segment, view, style] = simulateFlat.mock.calls[0]! as unknown as [
      { id: number },
      unknown,
      unknown,
    ];
    expect(segment.id).toBe(left!.id);
    expect(view).toEqual(VIEW);
    expect(style).toEqual(diagramPaperStyle(DEFAULT_DIAGRAM_STYLE));
    if (result.status !== 'captured' || result.captured.kind !== 'picture')
      throw new Error('captured');
    expect(result.source.render).toEqual(SIMULATED);
    expect(result.captured.picture).toMatchObject({
      kind: 'scene',
      paperScale: null,
      styleKey: simulatorSceneStyleKey(diagramPaperStyle(DEFAULT_DIAGRAM_STYLE)),
    });
  });

  // Relink asks again at 0% with the step's render, Pose's positions and all,
  // and Refresh with the render as it stands: they were the old picture's.
  it('leaves Pose’s stored positions behind with the picture they were for, and keeps Folded layer order, the step’s', async () => {
    const shape = { sheet: 'sk1:sheet', state: 'ss1:AAAAAA==', settled: false };
    const result = await captureStep(
      fakeCaptureRuntime(),
      request({ ...SIMULATED, foldedOrder: true, shape } as DiagramCpRender, {
        simulateFlat: async () => sheetWithCrease(),
      })
    );
    if (result.status !== 'captured') throw new Error('captured');
    expect(result.source.render).toEqual({ ...SIMULATED, foldedOrder: true });
  });

  it('leaves a fold above 0% to Pose, and says when the region cannot be simulated', async () => {
    const runtime = fakeCaptureRuntime();
    const simulateFlat = vi.fn(async () => sheetWithCrease());
    expect(
      await captureStep(
        runtime,
        request({ ...SIMULATED, foldPercent: 40 } as DiagramCpRender, { simulateFlat })
      )
    ).toEqual({
      status: 'needs-pose',
    });
    expect(simulateFlat).not.toHaveBeenCalled();
    expect(
      await captureStep(runtime, request(SIMULATED, { simulateFlat: async () => null }))
    ).toEqual({ status: 'unavailable' });
    expect(await captureStep(runtime, request(SIMULATED))).toEqual({ status: 'unavailable' });
  });

  describe('given another step’s view (Copy view from)', () => {
    /** One node off the sheet, one crease turned, as Pose saves them. */
    const POSITIONS = new Float32Array([0.5, 0, -0.25, 1.5]);
    const shape = {
      sheet: 'sk1:sheet',
      state: encodeSimulatorShapeState(POSITIONS)!,
      settled: false,
    };
    const KEPT: DiagramCpRender = { ...SIMULATED, foldPercent: 75, shape };
    const given = (
      render: DiagramCpRender,
      patch: Partial<CaptureStepRequest>,
      runtime = fakeCaptureRuntime()
    ) => captureStep(runtime, request(render, { viewApplied: true, ...patch }));

    it('is drawn in the positions it keeps, by depth, from its new camera, and goes on keeping them', async () => {
      const simulateShape = vi.fn<SimulateShape>(async () => sheetWithCrease());
      const simulateFlat = vi.fn(async () => sheetWithCrease());
      const runtime = fakeCaptureRuntime();
      const result = await given(KEPT, { simulateShape, simulateFlat }, runtime);
      const [sheet, opened, view, style, foldedOrder] = simulateShape.mock.calls[0]!;
      expect(sheet.id).toBe(left!.id);
      expect(opened).toEqual({ sheet: 'sk1:sheet', pins: [], posed: false, state: POSITIONS });
      expect(view).toEqual(VIEW);
      expect(style).toEqual(diagramPaperStyle(DEFAULT_DIAGRAM_STYLE));
      expect(foldedOrder).toBeNull();
      expect(simulateFlat).not.toHaveBeenCalled();
      expect(runtime.fold).not.toHaveBeenCalled();
      if (result.status !== 'captured' || result.captured.kind !== 'picture')
        throw new Error('captured');
      // Unsettled as they were saved, at the fold % they were saved at.
      expect(result.source.render).toEqual(KEPT);
      expect(result.captured.picture).toMatchObject({ kind: 'scene', paperScale: null });
    });

    it('is the flat sheet from its new camera at 0% with none kept', async () => {
      const simulateFlat = vi.fn(async () => sheetWithCrease());
      const result = await given(SIMULATED, { simulateFlat });
      expect(simulateFlat).toHaveBeenCalledWith(
        expect.objectContaining({ id: left!.id }),
        VIEW,
        expect.anything()
      );
      expect(result).toMatchObject({ status: 'captured', source: { render: SIMULATED } });
    });

    it('is refused when only Pose has its model, or at 0% a Refresh would draw it', async () => {
      const scene = vi.fn(async () => sheetWithCrease());
      const stills = { simulateFlat: scene, simulateShape: scene };
      const toPose = { status: 'view-refused', needsPose: true };
      // Folded, and saved before positions were kept, or by another build.
      const { shape: _none, ...without } = KEPT as Extract<DiagramCpRender, { mode: 'simulated' }>;
      expect(await given(without, stills)).toEqual(toPose);
      const another = { ...without, shape: { ...shape, more: 1 } } as DiagramCpRender;
      expect(await given(another, stills)).toEqual(toPose);
      expect(await given({ ...another, foldPercent: 0 } as DiagramCpRender, stills)).toEqual({
        status: 'view-refused',
      });
      expect(scene).not.toHaveBeenCalled();
      // Of another mesh than its sheet has now, which only the simulator can say.
      const simulateShape = async () => 'mismatch' as const;
      expect(await given(KEPT, { simulateShape })).toEqual(toPose);
      expect(await given(KEPT, { simulateShape: async () => null })).toEqual({
        status: 'unavailable',
      });
    });

    describe('set to its Folded layer order (simulated-folded-order.md)', () => {
      const ORDERED: DiagramCpRender = { ...KEPT, foldedOrder: true };
      const onItsPaper = () =>
        fakeCaptureRuntime({ paperScene: vi.fn(async () => halfFoldOnSheetKernelScene()) });

      it('is drawn in the order of its creases folded flat, freed once read, and stays set to it', async () => {
        const runtime = onItsPaper();
        const simulateShape = vi.fn<SimulateShape>(async () => sheetWithCrease());
        const result = await given(ORDERED, { simulateShape }, runtime);
        const [face, , model, lineIds] = vi.mocked(runtime.fold).mock.calls[0]!;
        expect(face).toBe(1);
        expect(lineIds).toEqual(LEFT_FOLD_LINE_IDS);
        expect(model).toMatchObject({ state: 'Front0' });
        expect(runtime.fold).toHaveBeenCalledOnce();
        expect(simulateShape).toHaveBeenCalledOnce();
        expect(simulateShape.mock.calls[0]![4]).toEqual(
          foldedOrderOfScene(halfFoldOnSheetKernelScene())
        );
        expect(runtime.free).toHaveBeenCalledExactlyOnceWith(7);
        expect(result).toMatchObject({ status: 'captured', noLayerOrder: false });
        expect(result.status === 'captured' && result.source.render).toEqual(ORDERED);
      });

      it('takes the order its flat pose was left in, the kernel’s first with none', async () => {
        const simulateShape = async () => sheetWithCrease();
        const first = onItsPaper();
        await given(ORDERED, { simulateShape }, first);
        expect(first.foldToCase).not.toHaveBeenCalled();
        const second = onItsPaper();
        const remembered = { folded: { ...FLAT, foldCase: 2 } as DiagramCpRender };
        await given(ORDERED, { simulateShape, remembered }, second);
        expect(second.foldToCase).toHaveBeenCalledWith(7, 2);
      });

      it('is drawn by depth, and stays set to it, when its creases fold in 3D or have no layer order', async () => {
        const unordered = fakeCaptureRuntime({
          fold: vi.fn(async () => ({
            handle: 7,
            discoveredCases: 0,
            displayStyle: 'Transparent3' as const,
            outcome: 'NoSolutions' as const,
          })),
        });
        const spatial = fakeCaptureRuntime();
        for (const [runtime, patch] of [
          [unordered, {}],
          [spatial, { document: partial() }],
        ] as const) {
          const simulateShape = vi.fn<SimulateShape>(async () => sheetWithCrease());
          const result = await given(ORDERED, { simulateShape, ...patch }, runtime);
          expect(simulateShape.mock.calls[0]![4]).toBeNull();
          expect(result.status === 'captured' && result.source.render).toEqual(ORDERED);
          expect(runtime.paperScene).not.toHaveBeenCalled();
        }
        expect(unordered.free).toHaveBeenCalledWith(7);
        expect(spatial.fold).not.toHaveBeenCalled();
        expect(spatial.fold3d).not.toHaveBeenCalled();
      });

      it('folds nothing for its flat sheet, whose layers lie beside each other', async () => {
        const runtime = onItsPaper();
        const simulateFlat = vi.fn(async () => sheetWithCrease());
        const flat = { ...SIMULATED, foldedOrder: true } as DiagramCpRender;
        const result = await given(flat, { simulateFlat }, runtime);
        expect(result.status === 'captured' && result.source.render).toEqual(flat);
        expect(runtime.fold).not.toHaveBeenCalled();
      });
    });
  });
});

describe('captureStep, flat', () => {
  it('folds exactly the scope’s foldable creases, at rotation 0 and scale 1, and frees the figure', async () => {
    const runtime = fakeCaptureRuntime();
    const result = await captureStep(runtime, request({ ...FLAT, side: 'back', rotationDeg: 90 }));
    expect(runtime.fold).toHaveBeenCalledOnce();
    const [startingFace, , model, lineIds] = vi.mocked(runtime.fold).mock.calls[0]!;
    expect(startingFace).toBe(1);
    expect(lineIds).toEqual(LEFT_FOLD_LINE_IDS);
    expect(model).toMatchObject({ rotation: 0, scale: 1, state: 'Back1' });
    expect(runtime.free).toHaveBeenCalledWith(7);
    expect(result.status).toBe('captured');
    if (result.status !== 'captured' || result.captured.kind !== 'picture')
      throw new Error('expected a picture');
    const scene = JSON.parse((result.captured.picture as { sceneJson: string }).sceneJson);
    // The buried face is left out.
    expect(scene.items.filter((item: { kind: string }) => item.kind === 'face')).toHaveLength(1);
    // Turned a quarter: the 100 × 50 fold stands 100 tall.
    expect(scene.bounds.maxY - scene.bounds.minY).toBeCloseTo(100 * CAPTURE_PX_PER_UNIT, 1);
    expect(result.noLayerOrder).toBe(false);
  });

  it('steps to the solution asked for, and keeps the last one found when there are fewer', async () => {
    const runtime = fakeCaptureRuntime();
    const result = await captureStep(runtime, request({ ...FLAT, foldCase: 5 }));
    expect(runtime.foldToCase).toHaveBeenCalledWith(7, 5);
    expect(result.status === 'captured' && result.source.render).toMatchObject({ foldCase: 2 });
  });

  it('keeps a fold with no layer order as its sanitized development, which the file reads back unchanged', async () => {
    const runtime = fakeCaptureRuntime({
      fold: vi.fn(async () => ({
        handle: 3,
        discoveredCases: 0,
        displayStyle: 'Transparent3' as const,
        outcome: 'NoSolutions' as const,
      })),
    });
    const result = await captureStep(runtime, request(FLAT));
    expect(runtime.paperScene).not.toHaveBeenCalled();
    if (result.status !== 'captured' || result.captured.kind !== 'picture')
      throw new Error('expected a picture');
    expect(result.noLayerOrder).toBe(true);
    const picture = result.captured.picture;
    expect(picture.kind).toBe('fixed');
    expect(picture.key).toMatch(/^fixed-/);
    const document = insertSteps(
      createDiagram({ title: 'Fixed' }),
      [{ ...createStep(() => 'step-1'), source: result.source, picture }],
      0
    );
    const read = readDiagram(JSON.parse(JSON.stringify(writeDiagram(document))))!;
    expect(stepsIn(read.document)[0]!.picture).toEqual(picture);
    expect(runtime.free).toHaveBeenCalledWith(3);
  });

  it('frees the figure even when reading it fails', async () => {
    const runtime = fakeCaptureRuntime({ renderSnapshot: vi.fn(async () => null) });
    await expect(captureStep(runtime, request(FLAT))).rejects.toThrow(/nothing to draw/);
    expect(runtime.free).toHaveBeenCalledWith(7);
  });

  it('keeps a render’s spread through a Refresh, and draws every face spread (Phase 13)', async () => {
    const render: DiagramCpRender = {
      ...FLAT,
      rotationDeg: 90,
      spread: { kind: 'depth' as const, amount: 0.05, toward: 'up-left' },
    };
    const result = await captureStep(fakeCaptureRuntime(), request(render));
    if (result.status !== 'captured' || result.captured.kind !== 'picture')
      throw new Error('expected a picture');
    expect(result.source.render).toEqual(render);
    const scene = JSON.parse((result.captured.picture as { sceneJson: string }).sceneJson);
    expect(scene.items.filter((item: { kind: string }) => item.kind === 'face')).toHaveLength(2);
  });

  it('captures a 3D request flat when every crease is a full fold', async () => {
    const runtime = fakeCaptureRuntime();
    const result = await captureStep(
      runtime,
      request({ mode: 'folded-3d', side: 'back', camera: DEFAULT_FOLDED_3D_CAMERA })
    );
    expect(runtime.fold3d).not.toHaveBeenCalled();
    expect(result.status === 'captured' && result.source.render).toEqual({
      mode: 'folded-flat',
      side: 'back',
      rotationDeg: 0,
      foldCase: 1,
    });
  });

  it('starts that flat fold with the spread it is handed, as every new flat pose starts (13g)', async () => {
    const spreadStart = {
      kind: 'affine' as const,
      amount: 0.04,
      keep: 'top' as const,
      skew: 1,
      axisDeg: 81,
    };
    const result = await captureStep(
      fakeCaptureRuntime(),
      request(
        { mode: 'folded-3d', side: 'front', camera: DEFAULT_FOLDED_3D_CAMERA },
        { spreadStart }
      )
    );
    expect(result.status === 'captured' && result.source.render).toEqual({
      mode: 'folded-flat',
      side: 'front',
      rotationDeg: 0,
      foldCase: 1,
      spread: spreadStart,
    });
    // A flat fold asked for keeps its own pose, spread or not.
    const flat = await captureStep(fakeCaptureRuntime(), request(FLAT, { spreadStart }));
    expect(flat.status === 'captured' && flat.source.render).toEqual(FLAT);
  });
});

describe('readFlatPicture with a spread', () => {
  /** The stored scene's faces, by kernel face. */
  async function facesOf(rotationDeg: number, spread?: LayerSpreadOptions) {
    const captured = await readFlatPicture(
      fakeCaptureRuntime(),
      7,
      { displayStyle: 'Paper5' },
      rotationDeg,
      undefined,
      spread
    );
    if (captured.kind !== 'picture' || captured.picture.kind !== 'scene')
      throw new Error('expected a scene');
    const scene = JSON.parse(captured.picture.sceneJson) as {
      items: Array<{ kind: string; face: number; rings: number[][][] }>;
    };
    return new Map(
      scene.items.filter((item) => item.kind === 'face').map((item) => [item.face, item.rings[0]!])
    );
  }

  it('keeps the buried face, stepped by its depth on the screen however the picture is turned', async () => {
    // The half fold: face 0 over face 1. They share the fold's ends (corners
    // 2 and 3, sheet vertices 2 and 3), which step half as far as face 1's
    // own corners; face 0's own corners stay. The model is 100 units across,
    // so 5% steps the deepest layer 5 units, on the screen whatever the turn.
    expect([...(await facesOf(0)).keys()]).toEqual([0]);
    const reach = 5 * CAPTURE_PX_PER_UNIT;
    const depth = new Map([
      [0, [0, 0, 0.5, 0.5]],
      [1, [1, 1, 0.5, 0.5]],
    ]);
    const unit = { 'up-left': [-Math.SQRT1_2, -Math.SQRT1_2], down: [0, 1] } as const;
    for (const rotationDeg of [0, 90]) {
      const plain = (await facesOf(rotationDeg)).get(0)!;
      for (const toward of ['up-left', 'down'] as const) {
        const spread = await facesOf(rotationDeg, { kind: 'depth', amount: 0.05, toward });
        expect([...spread.keys()].sort()).toEqual([0, 1]);
        for (const [face, fractions] of depth) {
          fractions.forEach((fraction, corner) => {
            const at = spread.get(face)![corner]!;
            expect(at[0]).toBeCloseTo(plain[corner]![0] + fraction * reach * unit[toward][0], 1);
            expect(at[1]).toBeCloseTo(plain[corner]![1] + fraction * reach * unit[toward][1], 1);
          });
        }
      }
    }
  });
});

describe('a flat capture’s faces on the paper (Revision 2)', () => {
  /** A flat picture of the half fold on its sheet, and its stored faces. */
  async function captured(
    rotationDeg: number,
    spread?: LayerSpreadOptions,
    flipped = false,
    auxLines: OristudioCpFoldedPaperScene['aux_lines'] = []
  ) {
    const runtime = fakeCaptureRuntime({
      paperScene: vi.fn(async () => halfFoldOnSheetKernelScene({ flipped, auxLines })),
    });
    const picture = await readFlatPicture(
      runtime,
      7,
      { displayStyle: 'Paper5' },
      rotationDeg,
      undefined,
      spread
    );
    if (picture.kind !== 'picture' || picture.picture.kind !== 'scene')
      throw new Error('expected a scene');
    const faces = JSON.parse(picture.picture.paperFaces!) as DiagramPaperFaces;
    const scene = JSON.parse(picture.picture.sceneJson) as {
      items: Array<{ kind: string; face: number; rings: number[][][] }>;
    };
    const drawn = new Map<number, number[][]>();
    for (const item of scene.items)
      if (item.kind === 'face' && !drawn.has(item.face)) drawn.set(item.face, item.rings[0]!);
    return { picture: picture.picture, faces, drawn };
  }
  const turned = (rotationDeg: number, { x, y }: { x: number; y: number }) => {
    const r = (rotationDeg * Math.PI) / 180;
    return [
      (x * Math.cos(r) - y * Math.sin(r)) * CAPTURE_PX_PER_UNIT,
      (x * Math.sin(r) + y * Math.cos(r)) * CAPTURE_PX_PER_UNIT,
    ];
  };

  it('keeps each point once, on the paper about its centre and on the unspread picture, and every face, buried ones too', async () => {
    const { faces, drawn } = await captured(30);
    const kernel = halfFoldOnSheetKernelScene();
    expect(faces.rings).toEqual([
      [0, 1, 2, 3],
      [4, 5, 2, 3],
    ]);
    // The near half on top; the far one beneath it, at the back.
    expect(faces.levels).toEqual([0, 1]);
    // The buried face is not drawn, but it is kept.
    expect([...drawn.keys()]).toEqual([0]);
    const paperStep =
      10 **
      Math.floor(Math.log10(storedSceneStep(100 * CAPTURE_PX_PER_UNIT) / CAPTURE_PX_PER_UNIT));
    faces.points.forEach(([px, py, ux, uy], vertex) => {
      expect([px, py]).toEqual([
        kernel.sheet_points[vertex]!.x - 50,
        kernel.sheet_points[vertex]!.y - 50,
      ]);
      // Where the fold lays it, turned with the pose, to the stored scene's step.
      const face = vertex < 4 ? 0 : 1;
      const corner = kernel.faces[face]!.points.indexOf(vertex);
      const [x, y] = turned(30, kernel.faces[face]!.outline[corner]!);
      expect(ux).toBeCloseTo(x!, 2);
      expect(uy).toBeCloseTo(y!, 2);
      for (const [value, step] of [
        [px, paperStep],
        [ux, storedSceneStep(100 * CAPTURE_PX_PER_UNIT)],
      ] as const) {
        expect(Math.abs(Math.round(value / step) * step - value)).toBeLessThan(1e-9);
      }
    });
  });

  it('with no spread, places each face where the stored scene draws it', async () => {
    const { faces, drawn } = await captured(90);
    expect(faces.rings[0]!.map((vertex) => faces.points[vertex]!.slice(2))).toEqual(drawn.get(0));
  });

  it('keeps each face’s own aux creases on the unspread picture, with the ends erode pulls back, buried faces’ too (R3-16b B)', async () => {
    // On the buried half, a crease from its border to the fold: both ends on the outline of its layer, so both
    // retreat. On the top half, one inside it: neither does.
    const auxLines = [
      { face: 1, from: { x: 20, y: 0 }, to: { x: 20, y: 50 } },
      { face: 0, from: { x: 10, y: 10 }, to: { x: 40, y: 40 } },
    ];
    const { faces } = await captured(30, undefined, false, auxLines);
    const step = storedSceneStep(100 * CAPTURE_PX_PER_UNIT);
    const at = (point: { x: number; y: number }) =>
      turned(30, point).map((value) => Math.round(value / step) * step);
    expect(faces.creases).toHaveLength(2);
    const [buried, top] = faces.creases!;
    expect(buried![0]).toBe(1);
    expect(buried![5]).toBe(3);
    expect(top![0]).toBe(0);
    expect(top![5]).toBe(0);
    for (const [crease, line] of [
      [buried!, auxLines[0]!],
      [top!, auxLines[1]!],
    ] as const) {
      const [[ax, ay], [bx, by]] = [at(line.from), at(line.to)];
      expect(crease[1]).toBeCloseTo(ax!, 6);
      expect(crease[2]).toBeCloseTo(ay!, 6);
      expect(crease[3]).toBeCloseTo(bx!, 6);
      expect(crease[4]).toBeCloseTo(by!, 6);
    }
    // A fold with none keeps the field empty, so its capture is told from one made before creases were kept.
    expect((await captured(30)).faces.creases).toEqual([]);
  });

  it.each([
    ['a depth spread', { kind: 'depth', amount: 0.05, toward: 'up-left' } as LayerSpreadOptions],
    [
      'an affine spread',
      { kind: 'affine', amount: 0.04, keep: 'top', skew: 1, axisDeg: 81 } as LayerSpreadOptions,
    ],
  ])(
    'with %s on, keeps the unspread places, and the stored scene draws every face whole, corner for corner, where the painter spreads it',
    async (_label, spread) => {
      const { faces, drawn } = await captured(45, spread);
      const plain = await captured(45);
      expect(faces.points).toEqual(plain.faces.points);
      const kernel = halfFoldOnSheetKernelScene();
      const order = foldedPaintOrder(kernel);
      const scale = CAPTURE_PX_PER_UNIT;
      const epsilon = foldedSceneEpsilon(kernel);
      // The painter's own field: where it moves each corner of each face.
      const painted = (face: number, point: { x: number; y: number }) => {
        if (spread.kind === 'depth') {
          const [dx, dy] = layerSpread(kernel, order, spread, { scale, epsilon }).offset(
            face,
            point
          );
          const [x, y] = turned(45, point);
          return [x! + dx, y! + dy];
        }
        if (spread.kind !== 'affine') throw new Error('Legacy fixture expected affine');
        const { x, y } = affineSpread(kernel, spread, { epsilon }).offset(face, point);
        return turned(45, { x: point.x + x, y: point.y + y });
      };
      faces.rings.forEach((ring, face) => {
        const whole = drawn.get(face)!;
        expect(whole).toHaveLength(ring.length);
        ring.forEach((_vertex, corner) => {
          const [x, y] = painted(face, kernel.faces[face]!.outline[corner]!);
          expect(whole[corner]![0]).toBeCloseTo(x!, 2);
          expect(whole[corner]![1]).toBeCloseTo(y!, 2);
        });
      });
    }
  );

  it('ranks a back pass from its own side: its stacks read from the back', async () => {
    const { faces } = await captured(0, undefined, true);
    expect(faces.levels).toEqual([1, 0]);
  });

  // Link, Refresh and Show as capture through `captureStep`; Pose commits through its session (linkedPose.test.ts).
  it('is kept by every flat capture of a linked step, the same faces its picture is read with', async () => {
    const runtime = fakeCaptureRuntime({
      paperScene: vi.fn(async () => halfFoldOnSheetKernelScene()),
    });
    const render: DiagramCpRender = { ...FLAT, rotationDeg: 30 };
    const result = await captureStep(runtime, request(render));
    if (
      result.status !== 'captured' ||
      result.captured.kind !== 'picture' ||
      result.captured.picture.kind !== 'scene'
    ) {
      throw new Error('expected a scene');
    }
    const { picture } = await captured(30);
    expect(result.captured.picture.paperFaces).toBe(picture.paperFaces);
  });

  it('keeps none for a fold named nowhere on its paper', async () => {
    const picture = await readFlatPicture(fakeCaptureRuntime(), 7, { displayStyle: 'Paper5' }, 0);
    expect(
      picture.kind === 'picture' && picture.picture.kind === 'scene' && picture.picture.paperFaces
    ).toBeUndefined();
  });

  it('is written in the file as a load reads it back, and does not change the picture’s key', async () => {
    const { picture } = await captured(30, { kind: 'depth', amount: 0.05, toward: 'down' });
    const source = cpSource({
      mode: 'folded-flat',
      side: 'front',
      rotationDeg: 30,
      foldCase: 1,
      spread: { kind: 'depth', amount: 0.05, toward: 'down' },
    });
    const diagram = insertSteps(
      createDiagram({ title: 'Faces' }),
      [{ ...createStep(() => 'step-1'), source, picture }],
      0
    );
    const written = JSON.parse(JSON.stringify(writeDiagram(diagram), null, 2));
    expect(typeof written.steps[0].picture.paperFaces).toBe('string');
    const read = readDiagram(written)!;
    expect(JSON.stringify(read.document)).toBe(JSON.stringify(diagram));
    const { paperFaces: _faces, ...without } = picture;
    expect(storeScene(JSON.parse(picture.sceneJson), CAPTURE_PX_PER_UNIT, null)).toEqual({
      kind: 'picture',
      picture: without,
    });
  });
});

describe('captureStep, 3D', () => {
  const placed: OristudioCpFold3dFoldResult = {
    status: 'placed',
    handle: 11,
    snapshot: {} as never,
    render: { cell_points: [0, 0, 0, 1, 0, 0, 0, 1, 0], span: 1 } as never,
  };

  it('folds a pattern with a partial fold in 3D, in the diagram’s light, and frees the figure', async () => {
    folded3dStoredScene.folded3dFigureScene.mockReturnValue(sheetWithCrease());
    const runtime = fakeCaptureRuntime({ fold3d: vi.fn(async () => placed) });
    const result = await captureStep(runtime, request(FLAT, { document: partial() }));
    expect(runtime.fold).not.toHaveBeenCalled();
    expect(runtime.fold3d).toHaveBeenCalledOnce();
    expect(vi.mocked(runtime.fold3d).mock.calls[0]![1]).toMatchObject({
      state: 'Front0',
      rotation: 0,
    });
    const [, , options] = folded3dStoredScene.folded3dFigureScene.mock.calls[0]!;
    expect(options).toMatchObject({ markHidden: true, space: 'document' });
    expect(runtime.free).toHaveBeenCalledWith(11);
    if (result.status !== 'captured' || result.captured.kind !== 'picture')
      throw new Error('expected a picture');
    // A flat request from the front: Edit's default camera.
    expect(result.source.render).toEqual({
      mode: 'folded-3d',
      side: 'front',
      camera: { ...DEFAULT_FOLDED_3D_CAMERA },
    });
    expect(result.captured.picture).toMatchObject({
      kind: 'scene',
      paperScale: null,
      styleKey: folded3dSceneStyleKey(diagramPaperStyle(DEFAULT_DIAGRAM_STYLE)),
    });
  });

  it('turns a flat request from the back into the camera on the back', async () => {
    folded3dStoredScene.folded3dFigureScene.mockReturnValue(sheetWithCrease());
    const runtime = fakeCaptureRuntime({ fold3d: vi.fn(async () => placed) });
    const result = await captureStep(
      runtime,
      request({ ...FLAT, side: 'back' }, { document: partial() })
    );
    const { yaw, pitch, zoom } = antipodalCamera(DEFAULT_FOLDED_3D_CAMERA);
    expect(result.status === 'captured' && result.source.render).toMatchObject({
      camera: { yaw, pitch, zoom },
    });
  });

  it('hands back a refusal, with nothing to free', async () => {
    const refusal = { code: 'self_intersection' } as never;
    const runtime = fakeCaptureRuntime({
      fold3d: vi.fn(async () => ({ status: 'refused' as const, refusal })),
    });
    expect(await captureStep(runtime, request(FLAT, { document: partial() }))).toEqual({
      status: 'refused',
      refusal,
    });
    expect(runtime.free).not.toHaveBeenCalled();
  });

  describe('given another step’s view (diagram-batch-copy-view.md)', () => {
    const spread = { kind: 'spatial', version: 1, amount: 0.5 } as const;
    const unspread = {
      mode: 'folded-3d',
      side: 'front',
      camera: DEFAULT_FOLDED_3D_CAMERA,
    } as const satisfies DiagramCpRender;
    const view: DiagramCpRender = { ...unspread, spread };

    it.each([
      ['takes its spread while the fold has a layer order', 'folded', view, spread],
      ['takes its spread on paper that passes through itself', 'local_crossing', view, spread],
      ['takes none on a fold with no layer order', 'no_layer_order', unspread, undefined],
    ])('%s', async (_what, verdict, kept, drawn) => {
      folded3dStoredScene.folded3dFigureScene.mockClear().mockReturnValue(sheetWithCrease());
      const fold = { ...placed, snapshot: { verdict: { verdict } } as never };
      const runtime = fakeCaptureRuntime({ fold3d: vi.fn(async () => fold) });
      const result = await captureStep(
        runtime,
        request(view, { document: partial(), viewApplied: true })
      );
      expect(result.status === 'captured' && result.source.render).toEqual(kept);
      const [figure] = folded3dStoredScene.folded3dFigureScene.mock.calls[0]!;
      expect(figure.spread).toEqual(drawn);
    });

    it('is refused where the creases fold another way than the step is shown, and nothing folds', async () => {
      const runtime = fakeCaptureRuntime();
      expect(await captureStep(runtime, request(view, { viewApplied: true }))).toEqual({
        status: 'view-refused',
      });
      expect(runtime.fold).not.toHaveBeenCalled();
      expect(runtime.fold3d).not.toHaveBeenCalled();
    });
  });

  // Creases a 3D Send to Edit landed (fold-3d-folds plan, Phase 3: "the Diagram's capture of a 3D pattern folds
  // with a given order"): drawn in the order Fold sent, as Edit's figure of the send draws them.
  it('folds creases Fold sent an order with in that order, and never searches them', async () => {
    folded3dStoredScene.folded3dFigureScene.mockReturnValue(sheetWithCrease());
    const order: OristudioCpFold3dGivenOrder = {
      faces: [
        [25, 75],
        [75, 25],
      ],
      orders: [[0, 1, 1]],
    };
    const givenOrder = vi.fn(() => order);
    const runtime = fakeCaptureRuntime({
      fold3d: vi.fn(async () => placed),
      fold3dWithOrder: vi.fn(async () => placed),
    });
    const result = await captureStep(runtime, request(FLAT, { document: partial(), givenOrder }));
    expect(result.status).toBe('captured');
    // Asked for the creases it folds, and folded them in the order it was given.
    expect(givenOrder).toHaveBeenCalledWith(LEFT_FOLD_LINE_IDS);
    expect(runtime.fold3dWithOrder).toHaveBeenCalledOnce();
    expect(vi.mocked(runtime.fold3dWithOrder!).mock.calls[0]!.slice(0, 2)).toEqual([
      LEFT_FOLD_LINE_IDS,
      order,
    ]);
    expect(runtime.fold3d).not.toHaveBeenCalled();
    expect(runtime.free).toHaveBeenCalledWith(11);
  });

  it('searches creases no figure was given an order for, as every 3D capture did before', async () => {
    folded3dStoredScene.folded3dFigureScene.mockReturnValue(sheetWithCrease());
    const runtime = fakeCaptureRuntime({
      fold3d: vi.fn(async () => placed),
      fold3dWithOrder: vi.fn(async () => placed),
    });
    const result = await captureStep(
      runtime,
      request(FLAT, { document: partial(), givenOrder: () => null })
    );
    expect(result.status).toBe('captured');
    expect(runtime.fold3d).toHaveBeenCalledOnce();
    expect(runtime.fold3dWithOrder).not.toHaveBeenCalled();
  });
});

// Bug 2 (since 2026-10-03): a folded picture draws its sheet's aux lines on its
// paper, but its link kept only the lines it folds, so an aux edit never marked
// it out of date.
describe('a capture’s drawn lines', () => {
  const placed: OristudioCpFold3dFoldResult = {
    status: 'placed',
    handle: 11,
    snapshot: {} as never,
    render: { cell_points: [0, 0, 0, 1, 0, 0, 0, 1, 0], span: 1 } as never,
  };
  const SIMULATED: DiagramCpRender = {
    mode: 'simulated',
    foldPercent: 0,
    view: { yaw: 0.5, pitch: -0.7, zoom: 1.4 },
  };

  it.each([
    ['a flat fold', FLAT, cpDocument()],
    ['a 3D fold', FLAT, partial()],
    ['a simulated sheet', SIMULATED, cpDocument()],
  ])(
    'keeps every line of the sheet beside the lines folded, for %s',
    async (_label, render, document) => {
      folded3dStoredScene.folded3dFigureScene.mockReturnValue(sheetWithCrease());
      const runtime = fakeCaptureRuntime({ fold3d: vi.fn(async () => placed) });
      const result = await captureStep(
        runtime,
        request(render, { document, simulateFlat: async () => sheetWithCrease() })
      );
      if (result.status !== 'captured') throw new Error('captured');
      const choice = chooseStepCreases(document, scope, sheets);
      if (choice.status !== 'found') throw new Error('found');
      expect(result.source.fingerprint).toBe(choice.creases.fingerprint);
      expect(result.source.drawnFingerprint).toBe(choice.creases.drawnFingerprint);
      // The aux line is what tells them apart.
      expect(result.source.drawnFingerprint).not.toBe(result.source.fingerprint);
    }
  );

  it('keeps none for a crease pattern, whose fingerprint is of every line already', async () => {
    const result = await captureStep(
      fakeCaptureRuntime(),
      request({ mode: 'crease-pattern', rotationDeg: 0 })
    );
    if (result.status !== 'captured') throw new Error('captured');
    expect(result.source).not.toHaveProperty('drawnFingerprint');
  });
});

describe('a capture in the file', () => {
  it.each([
    [
      'a crease pattern',
      { mode: 'crease-pattern', rotationDeg: 15 } as DiagramCpRender,
      cpDocument(),
    ],
    ['a flat fold', FLAT, cpDocument()],
    [
      'a flat fold with its layers spread',
      {
        ...FLAT,
        spread: { kind: 'depth' as const, amount: 0.075, toward: 'down' },
      } as DiagramCpRender,
      cpDocument(),
    ],
    // Asked for flat from the back: routed to 3D, its render built by the capture.
    ['a 3D fold', { ...FLAT, side: 'back' } as DiagramCpRender, partial()],
  ])('writes %s exactly as a load reads it back', async (_label, render, document) => {
    folded3dStoredScene.folded3dFigureScene.mockReturnValue(sheetWithCrease());
    const runtime = fakeCaptureRuntime({
      fold3d: vi.fn(async () => ({
        status: 'placed' as const,
        handle: 11,
        snapshot: {} as never,
        render: { cell_points: [0, 0, 0, 1, 0, 0, 0, 1, 0], span: 1 } as never,
      })),
    });
    const result = await captureStep(runtime, request(render, { document }));
    if (result.status !== 'captured' || result.captured.kind !== 'picture')
      throw new Error('expected a picture');
    const diagram = insertSteps(
      createDiagram({ title: 'Linked' }),
      [{ ...createStep(() => 'step-1'), source: result.source, picture: result.captured.picture }],
      0
    );
    const read = readDiagram(JSON.parse(JSON.stringify(writeDiagram(diagram))))!;
    // Field for field and in order, so a save of what was loaded is the same bytes.
    expect(JSON.stringify(read.document)).toBe(JSON.stringify(diagram));
  });
});

describe('storeScene', () => {
  it('keys a scene by what it draws, and sends one past the budget back to be kept as a bitmap', () => {
    const scene = sheetWithCrease();
    const first = storeScene(scene, 3, null);
    const again = storeScene(sheetWithCrease(), 3, null);
    expect(first.kind === 'picture' && first.picture.key).toBe(
      again.kind === 'picture' && again.picture.key
    );
    const lines = Array.from({ length: Math.ceil(SCENE_BUDGET_BYTES / 60) }, (_, i) =>
      line('mountain', [i, 0], [i, 100.5])
    );
    expect(storeScene(sceneOf(lines, 400), 3, null)).toMatchObject({
      kind: 'over-budget',
      paperScale: 3,
    });
  });

  it('sends a spread picture past the budget back to be kept as a bitmap: every face is kept with a spread', async () => {
    // A sheet cut into many small faces, none of them buried: too much to keep as vector.
    const side = 130;
    const faces = Array.from({ length: side * side }, (_, index) => {
      const [x, y] = [index % side, Math.floor(index / side)];
      const outline = [
        { x, y },
        { x: x + 1, y },
        { x: x + 1, y: y + 1 },
        { x, y: y + 1 },
      ];
      const edges = outline.map((from, corner) => ({
        from,
        to: outline[(corner + 1) % 4]!,
        kind: 'border' as const,
      }));
      return {
        outline,
        points: [0, 1, 2, 3].map((corner) => index * 4 + corner),
        front_up: true,
        edges,
      };
    });
    const runtime = fakeCaptureRuntime({
      paperScene: vi.fn(async () => ({
        schema_version: 2,
        flipped: false,
        sheet: side,
        faces,
        subfaces: [],
        aux_lines: [],
        sheet_points: [],
      })),
    });
    const spread = await readFlatPicture(runtime, 7, { displayStyle: 'Paper5' }, 0, undefined, {
      kind: 'depth',
      amount: 0.05,
      toward: 'up-left',
    });
    expect(spread).toMatchObject({ kind: 'over-budget', paperScale: CAPTURE_PX_PER_UNIT });
  });

  it('refuses a scene with nothing in it', () => {
    expect(() => storeScene(sceneOf([]), null, null)).toThrow(/nothing to draw/);
  });
});

describe('captureStep, a step’s layer order (H7)', () => {
  /** The fake kernel, every call it gets written down in turn, with the handle it names. */
  function recordingRuntime(overrides: Parameters<typeof fakeCaptureRuntime>[0] = {}) {
    const runtime = fakeCaptureRuntime(overrides);
    const calls: string[] = [];
    // These fold from the creases: their first argument is no handle.
    const folds = new Set(['fold', 'fold3d', 'foldWithOrder']);
    const wrapped = Object.fromEntries(
      Object.entries(runtime).map(([name, call]) => [
        name,
        (...args: unknown[]) => {
          calls.push(folds.has(name) ? name : `${name}(${String(args[0])})`);
          return (call as (...rest: unknown[]) => unknown)(...args);
        },
      ])
    ) as unknown as typeof runtime;
    return { runtime: wrapped, spies: runtime, calls };
  }
  const json = stepLayerOrderJson();
  /** The record as the host engine takes it, about the crease pattern's origin. */
  const inSource = STEP_LAYER_ORDER_IN_SOURCE;
  const resolver = (answer: (source: LayerOrderSource) => LayerOrderResolution) =>
    vi.fn<CaptureLayerOrderResolve>(async (source) => answer(source));
  const withRecord = (
    resolve: CaptureLayerOrderResolve,
    stop?: AbortSignal,
    kept = json
  ): Partial<CaptureStepRequest> => ({
    layerOrder: { kind: 'record', json: kept, resolve, ...(stop ? { stop } : {}) },
  });

  // The parity guard: with no record, every kernel call is the one it always was, in its order.
  it('with no record, makes exactly today’s kernel calls in today’s order', async () => {
    const first = recordingRuntime();
    const flat = await captureStep(first.runtime, request(FLAT));
    expect(first.calls).toEqual(['fold', 'renderSnapshot(7)', 'paperScene(7)', 'free(7)']);
    const later = recordingRuntime();
    await captureStep(later.runtime, request({ ...FLAT, foldCase: 2 }));
    expect(later.calls).toEqual([
      'fold',
      'foldToCase(7)',
      'renderSnapshot(7)',
      'paperScene(7)',
      'free(7)',
    ]);
    expect(flat.status === 'captured' && 'layerOrder' in flat.source).toBe(false);
    expect(flat.status === 'captured' && flat.attention).toBeNull();
  });

  it('restores the record, folds its order into a new figure, draws that and frees both', async () => {
    const { runtime, calls } = recordingRuntime();
    const resolve = resolver((source) => fakeLayerOrderResolutions.applied(inSource, source));
    const stop = new AbortController().signal;
    const result = await captureStep(
      runtime,
      request({ ...FLAT, foldCase: 3 }, withRecord(resolve, stop))
    );
    expect(calls).toEqual([
      'fold',
      'source(7)',
      'paperScene(7)',
      'free(7)',
      'foldWithOrder',
      `renderSnapshot(${ORDERED_HANDLE})`,
      `paperScene(${ORDERED_HANDLE})`,
      `free(${ORDERED_HANDLE})`,
    ]);
    expect(resolve).toHaveBeenCalledWith(
      expect.objectContaining({ digest: 'fixture-digest' }),
      inSource,
      stop
    );
    if (result.status !== 'captured' || result.captured.kind !== 'picture')
      throw new Error('expected a picture');
    // The record of the order shown, back in the step's frame; the case the new figure reports.
    expect(stepLayerOrderOf(result.source.layerOrder)?.record.faces.map((face) => face.at)).toEqual(
      [
        [-24, 25],
        [26, -25],
      ]
    );
    expect(result.source.render).toMatchObject({ mode: 'folded-flat', foldCase: 1 });
    expect(result.attention).toBeNull();
    // Drawn in the record's order: not the picture the kernel's first order makes.
    const unconstrained = await captureStep(fakeCaptureRuntime(), request(FLAT));
    if (unconstrained.status !== 'captured' || unconstrained.captured.kind !== 'picture')
      throw new Error('expected a picture');
    expect(result.captured.picture.key).not.toBe(unconstrained.captured.picture.key);
  });

  it.each(['load', 'crashed', 'unavailable'] as const)(
    'with no host engine (%s) writes nothing: no picture read, no record flagged, the cause said',
    async (cause) => {
      const { runtime, calls } = recordingRuntime();
      const result = await captureStep(
        runtime,
        request(FLAT, withRecord(resolver(() => fakeLayerOrderResolutions.lost(inSource, cause))))
      );
      expect(result).toEqual({ status: 'layer-order-lost', cause });
      expect(calls).toEqual(['fold', 'source(7)', 'paperScene(7)', 'free(7)']);
    }
  );

  it('refuses an order the dialog applied that the kernel cannot draw: nothing to keep, nothing flagged (D3)', async () => {
    const { runtime, calls } = recordingRuntime({
      foldWithOrder: vi.fn(async () => ({
        status: 'refused' as const,
        refusal: { code: 'not_found' as const },
      })),
    });
    const source = layerOrderSourceOf(fakeFoldSource(), captureModel(cpDocument(), 'front'));
    const frame = diagramLayerOrderFrame({
      sheet_points: [
        { x: 0, y: 0 },
        { x: 100, y: 100 },
      ],
    });
    const result = await captureStep(
      runtime,
      request(FLAT, {
        layerOrder: {
          kind: 'applied',
          applied: { record: inSource, relations: new Uint32Array([1, 0]), source },
          frame,
        },
      })
    );
    expect(result).toEqual({ status: 'order-refused' });
    // No figure came back: nothing drawn, nothing to free.
    expect(calls).toEqual(['foldWithOrder']);
  });

  it.each(['clash', 'timed_out', 'refused'] as const)(
    'keeps the step’s picture on %s: no picture read, the record flagged (D10)',
    async (outcome) => {
      const { runtime, calls } = recordingRuntime();
      const result = await captureStep(
        runtime,
        request(FLAT, withRecord(resolver(() => fakeLayerOrderResolutions.kept(outcome, inSource))))
      );
      expect(result.status).toBe('needs-attention');
      if (result.status !== 'needs-attention') return;
      const flagged = stepLayerOrderOf(result.layerOrder)!.record;
      expect(flagged.faces).toEqual(STEP_LAYER_ORDER.faces);
      expect(flagged.attention).toEqual(result.attention);
      expect(calls).toEqual(['fold', 'source(7)', 'paperScene(7)', 'free(7)']);
    }
  );

  it('answers a Stop as stopped, with nothing drawn', async () => {
    const { runtime, calls } = recordingRuntime();
    const result = await captureStep(
      runtime,
      request(FLAT, withRecord(resolver(() => ({ outcome: 'cancelled' }))))
    );
    expect(result).toEqual({ status: 'stopped' });
    expect(calls).not.toContain('foldWithOrder');
  });

  it('carries the record through a crease pattern and a simulation as it is, checking nothing', async () => {
    const resolve = resolver(() => {
      throw new Error('nothing to resolve');
    });
    const pattern = await captureStep(
      fakeCaptureRuntime(),
      request({ mode: 'crease-pattern', rotationDeg: 0 }, withRecord(resolve))
    );
    expect(pattern.status === 'captured' && pattern.source.layerOrder).toBe(json);
    expect(pattern.status === 'captured' && pattern.attention).toBeNull();
    expect(resolve).not.toHaveBeenCalled();
  });

  describe('with a simulated step given another’s view, set to its Folded layer order', () => {
    const shape = {
      sheet: 'sk1:sheet',
      state: encodeSimulatorShapeState(new Float32Array([0.5, 0, -0.25, 1.5]))!,
      settled: true,
    };
    const render: DiagramCpRender = {
      mode: 'simulated',
      foldPercent: 75,
      view: { yaw: 0.5, pitch: -0.7, zoom: 1.4 },
      foldedOrder: true,
      shape,
    };
    const viewGiven = async (
      resolution: (source: LayerOrderSource) => LayerOrderResolution,
      kept?: string
    ) => {
      const { runtime, calls } = recordingRuntime({
        paperScene: vi.fn(async (handle: number) =>
          halfFoldOnSheetKernelScene({ farOver: handle === ORDERED_HANDLE })
        ),
      });
      const simulateShape = vi.fn<SimulateShape>(async () => sheetWithCrease());
      const patch = {
        viewApplied: true,
        simulateShape,
        ...withRecord(resolver(resolution), undefined, kept),
      } as const;
      return { calls, simulateShape, result: await captureStep(runtime, request(render, patch)) };
    };

    it('draws it in its record’s order, and carries the record as it is', async () => {
      const { calls, simulateShape, result } = await viewGiven((source) =>
        fakeLayerOrderResolutions.applied(inSource, source)
      );
      expect(calls).toEqual([
        'fold',
        'source(7)',
        'paperScene(7)',
        'free(7)',
        'foldWithOrder',
        `paperScene(${ORDERED_HANDLE})`,
        `free(${ORDERED_HANDLE})`,
      ]);
      expect(simulateShape.mock.calls[0]![4]).toEqual(
        foldedOrderOfScene(halfFoldOnSheetKernelScene({ farOver: true }))
      );
      if (result.status !== 'captured') throw new Error('captured');
      expect(result.source).toMatchObject({ render, layerOrder: json });
    });

    it('says on the record what drawing it found, and no longer what it could not draw before', async () => {
      const timedOut = { reason: 'timeout', count: 1 } as const;
      const unresolved = { reason: 'unresolved', count: 1 } as const;
      const flagged = (attention: LayerOrderAttention) =>
        stepLayerOrderJson({ ...STEP_LAYER_ORDER, attention });
      for (const [kept, found, after] of [
        [flagged(timedOut), null, json],
        [json, unresolved, flagged(unresolved)],
        [flagged(unresolved), unresolved, flagged(unresolved)],
      ] as const) {
        const { result } = await viewGiven(
          (source) => fakeLayerOrderResolutions.applied(inSource, source, found),
          kept
        );
        if (result.status !== 'captured') throw new Error('captured');
        expect(result.source.layerOrder).toBe(after);
        expect(result.attention).toEqual(found);
      }
    });

    it.each([
      ['needs-attention', () => fakeLayerOrderResolutions.kept('clash', inSource)],
      ['layer-order-lost', () => fakeLayerOrderResolutions.lost(inSource)],
      ['stopped', () => ({ outcome: 'cancelled' }) as const],
    ])('keeps its picture when the record is not drawn: %s', async (status, resolution) => {
      const { calls, simulateShape, result } = await viewGiven(resolution);
      expect(result.status).toBe(status);
      expect(simulateShape).not.toHaveBeenCalled();
      expect(calls).toEqual(['fold', 'source(7)', 'paperScene(7)', 'free(7)']);
    });
  });

  it('keeps the record of a step whose creases now fold in 3D, waiting for them to fold flat (D13)', async () => {
    folded3dStoredScene.folded3dFigureScene.mockReturnValue(sheetWithCrease());
    const runtime = fakeCaptureRuntime({
      fold3d: vi.fn(async () => ({
        status: 'placed' as const,
        handle: 11,
        snapshot: {} as never,
        render: { cell_points: [0, 0, 0, 1, 0, 0, 0, 1, 0], span: 1 } as never,
      })),
    });
    const resolve = resolver(() => {
      throw new Error('nothing to resolve');
    });
    const result = await captureStep(
      runtime,
      request(FLAT, { document: partial(), ...withRecord(resolve) })
    );
    if (result.status !== 'captured') throw new Error('captured');
    expect(result.source.render.mode).toBe('folded-3d');
    const waiting = stepLayerOrderOf(result.source.layerOrder)!.record;
    expect(waiting.attention).toEqual({ reason: 'route-3d', count: 1 });
    expect(waiting.constraints).toEqual(STEP_LAYER_ORDER.constraints);
    expect(result.attention).toEqual({ reason: 'route-3d', count: 1 });
    expect(resolve).not.toHaveBeenCalled();
  });

  it('folds an order the dialog applied as it is, with no restore', async () => {
    const { runtime, calls } = recordingRuntime();
    const source = layerOrderSourceOf(fakeFoldSource(), captureModel(cpDocument(), 'front'));
    const frame = diagramLayerOrderFrame({
      sheet_points: [
        { x: 0, y: 0 },
        { x: 100, y: 100 },
      ],
    });
    const result = await captureStep(
      runtime,
      request(FLAT, {
        layerOrder: {
          kind: 'applied',
          applied: { record: inSource, relations: new Uint32Array([1, 0]), source },
          frame,
        },
      })
    );
    expect(calls).toEqual([
      'foldWithOrder',
      `renderSnapshot(${ORDERED_HANDLE})`,
      `paperScene(${ORDERED_HANDLE})`,
      `free(${ORDERED_HANDLE})`,
    ]);
    expect(result.status === 'captured' && result.source.layerOrder).toBe(json);
  });

  it('is written in the file as a load reads it back', async () => {
    const result = await captureStep(
      fakeCaptureRuntime(),
      request(
        FLAT,
        withRecord(resolver((source) => fakeLayerOrderResolutions.applied(inSource, source)))
      )
    );
    if (result.status !== 'captured' || result.captured.kind !== 'picture')
      throw new Error('expected a picture');
    const document = insertSteps(
      createDiagram({ title: 'Constrained' }),
      [{ ...createStep(() => 'step-1'), source: result.source, picture: result.captured.picture }],
      0
    );
    const read = readDiagram(JSON.parse(JSON.stringify(writeDiagram(document))))!;
    expect(stepsIn(read.document)[0]!.source).toEqual(result.source);
  });
});

// `implementation-plans/hold-still-face.md`, build decision 11: a step records the face its fold holds
// still, keeps face 1 until its sheet's spot is picked, and a Refresh then holds the spot, keeping its
// turn, side and layer order.
describe('captureStep, the face its fold holds still', () => {
  /** The kernel's answer for the face a fold holds: face `id`. */
  const heldFace = (id: number) => ({
    starting_face_id: id,
    point: { x: 0, y: 0 },
    found: 'spot' as const,
    ring: [],
  });
  const leftCreases = () => {
    const choice = chooseStepCreases(cpDocument(), scope, sheets);
    if (choice.status !== 'found') throw new Error('found');
    return choice.creases;
  };
  /** A spot picked on the left square at (30, 70): kept as (30, 70) from its corner. */
  const picked: HeldSpotEntry[] = [
    { kind: 'spot', spot: heldSpotFor(leftCreases(), { x: 30, y: 70 }) },
  ];
  const PICKED_AT: DiagramHeldFace = { at: [30, 70] };
  const POSED: DiagramCpRender = {
    mode: 'folded-flat',
    side: 'back',
    rotationDeg: 135,
    foldCase: 1,
  };

  it('folds a step captured before held faces from face 1, asks nothing, and records nothing', async () => {
    const runtime = fakeCaptureRuntime();
    const result = await captureStep(runtime, request(POSED));
    expect(runtime.startingFaceAt).not.toHaveBeenCalled();
    expect(vi.mocked(runtime.fold).mock.calls[0]![0]).toBe(1);
    expect(result.status === 'captured' && result.source).not.toHaveProperty('held');
  });

  it('folds a link made now from the face under the middle of its paper, and records the middle', async () => {
    const runtime = fakeCaptureRuntime({ startingFaceAt: vi.fn(async () => heldFace(3)) });
    const result = await captureStep(runtime, request(FLAT, { hold: NEW_LINK_HOLD }));
    expect(runtime.startingFaceAt).toHaveBeenCalledWith(LEFT_FOLD_LINE_IDS, null);
    expect(vi.mocked(runtime.fold).mock.calls[0]![0]).toBe(3);
    expect(result.status === 'captured' && result.source.held).toBe('middle');
  });

  it('folds a link made now on a picked sheet from the face under its spot, and records the spot', async () => {
    const runtime = fakeCaptureRuntime({ startingFaceAt: vi.fn(async () => heldFace(2)) });
    const result = await captureStep(
      runtime,
      request(FLAT, { hold: NEW_LINK_HOLD, heldSpots: picked })
    );
    expect(runtime.startingFaceAt).toHaveBeenCalledWith(LEFT_FOLD_LINE_IDS, { x: 30, y: 70 });
    expect(vi.mocked(runtime.fold).mock.calls[0]![0]).toBe(2);
    expect(result.status === 'captured' && result.source.held).toEqual(PICKED_AT);
  });

  it('holds a 3D fold the same way: face 1 before held faces, the kernel’s face for a link made now', async () => {
    folded3dStoredScene.folded3dFigureScene.mockReturnValue(sheetWithCrease());
    const placed: OristudioCpFold3dFoldResult = {
      status: 'placed',
      handle: 11,
      snapshot: {} as never,
      render: { cell_points: [0, 0, 0, 1, 0, 0, 0, 1, 0], span: 1 } as never,
    };
    const before = fakeCaptureRuntime({ fold3d: vi.fn(async () => placed) });
    const kept = await captureStep(before, request(FLAT, { document: partial() }));
    expect(vi.mocked(before.fold3d).mock.calls[0]![2]).toBe(1);
    expect(kept.status === 'captured' && kept.source).not.toHaveProperty('held');
    const now = fakeCaptureRuntime({
      fold3d: vi.fn(async () => placed),
      startingFaceAt: vi.fn(async () => heldFace(4)),
    });
    const linked = await captureStep(
      now,
      request(FLAT, { document: partial(), hold: NEW_LINK_HOLD, heldSpots: picked })
    );
    expect(vi.mocked(now.fold3d).mock.calls[0]![2]).toBe(4);
    expect(linked.status === 'captured' && linked.source.held).toEqual(PICKED_AT);
  });

  // Creases a 3D Send to Edit landed fold in the order Fold sent (fold-3d-folds plan, "Send to Edit"): from the
  // face the step holds, as every other fold of its paper is, and searched from it where the order no longer fits.
  it('holds a 3D fold drawn in the order Fold sent the same way, and a search where that order no longer fits', async () => {
    folded3dStoredScene.folded3dFigureScene.mockReturnValue(sheetWithCrease());
    const placed: OristudioCpFold3dFoldResult = {
      status: 'placed',
      handle: 11,
      snapshot: {} as never,
      render: { cell_points: [0, 0, 0, 1, 0, 0, 0, 1, 0], span: 1 } as never,
    };
    const order: OristudioCpFold3dGivenOrder = {
      faces: [
        [25, 75],
        [75, 25],
      ],
      orders: [[0, 1, 1]],
    };
    const sent = {
      document: partial(),
      hold: NEW_LINK_HOLD,
      heldSpots: picked,
      givenOrder: () => order,
    };
    const given = fakeCaptureRuntime({
      fold3d: vi.fn(async () => placed),
      fold3dWithOrder: vi.fn(async () => placed),
      startingFaceAt: vi.fn(async () => heldFace(4)),
    });
    const drawn = await captureStep(given, request(FLAT, sent));
    expect(vi.mocked(given.fold3dWithOrder!).mock.calls[0]!.slice(1)).toEqual([
      order,
      expect.anything(),
      4,
    ]);
    expect(given.fold3d).not.toHaveBeenCalled();
    expect(drawn.status === 'captured' && drawn.source.held).toEqual(PICKED_AT);
    const moved = fakeCaptureRuntime({
      fold3d: vi.fn(async () => placed),
      fold3dWithOrder: vi.fn(async () => {
        throw Object.assign(new Error('the order does not fit these creases'), {
          code: 'fold_3d_given_order',
        });
      }),
      startingFaceAt: vi.fn(async () => heldFace(4)),
    });
    const searched = await captureStep(moved, request(FLAT, sent));
    expect(searched.status).toBe('captured');
    expect(vi.mocked(moved.fold3d).mock.calls[0]![2]).toBe(4);
  });

  it('keeps the hold a picture of no fold has: its folded pose is relative to it', async () => {
    const runtime = fakeCaptureRuntime();
    const CP: DiagramCpRender = { mode: 'crease-pattern', rotationDeg: 0 };
    const kept = await captureStep(
      runtime,
      request(CP, { hold: followSheetHold({ held: 'middle' }), heldSpots: picked })
    );
    expect(kept.status === 'captured' && kept.source.held).toBe('middle');
    const before = await captureStep(runtime, request(CP, { heldSpots: picked }));
    expect(before.status === 'captured' && before.source).not.toHaveProperty('held');
    // A link made now records its sheet's, to fold from when it is shown folded.
    const linked = await captureStep(
      runtime,
      request(CP, { hold: NEW_LINK_HOLD, heldSpots: picked })
    );
    expect(linked.status === 'captured' && linked.source.held).toEqual(PICKED_AT);
    expect(runtime.startingFaceAt).not.toHaveBeenCalled();
  });

  /** A kernel whose fold from face 1 shows the near half on top, and holds the spot by face 2, across the paper. */
  function rehold(overrides: Parameters<typeof fakeCaptureRuntime>[0] = {}) {
    const held = { ...fakeFoldSource(), starting_face_id: 2, digest: 'held-by-face-2' };
    return fakeCaptureRuntime({
      fold: vi.fn(async () => ({
        handle: 7,
        discoveredCases: 2,
        displayStyle: 'Paper5' as const,
        outcome: 'Solved' as const,
        currentCase: 1,
        hasNext: true,
      })),
      paperScene: vi.fn(async (handle: number) =>
        handle === ORDERED_HANDLE
          ? halfFoldOnSheetKernelScene({ flipped: true })
          : halfFoldOnSheetKernelScene()
      ),
      startingFaceAt: vi.fn(async () => heldFace(2)),
      holdSourceAt: vi.fn(async () => ({ source: held, held: heldFace(2), other_side: true })),
      ...overrides,
    });
  }

  /** The host engine, making exactly the record of the order seeded. */
  const recording = () =>
    vi.fn<CaptureLayerOrderResolve>(async (source, record) =>
      fakeLayerOrderResolutions.applied(record, source)
    );

  it('on a Refresh after a pick, folds from the spot keeping the order shown, swapped across the paper, and the turn and side', async () => {
    const runtime = rehold();
    const result = await captureStep(
      runtime,
      request(POSED, { heldSpots: picked, reheld: { resolve: recording() } })
    );
    // The order the step showed: its fold from face 1, at its case, read before it is let go.
    expect(vi.mocked(runtime.fold).mock.calls[0]![0]).toBe(1);
    expect(runtime.holdSourceAt).toHaveBeenCalledWith(fakeFoldSource(), { x: 30, y: 70 });
    // Near half over far, from face 1's front: from face 2's, across the paper, the far over the near.
    expect(runtime.foldWithOrder).toHaveBeenCalledWith(
      expect.objectContaining({ starting_face_id: 2, digest: 'held-by-face-2' }),
      relationsHeldBy(layerOrderSceneRelations(halfFoldOnSheetKernelScene()), true),
      expect.objectContaining({ state: 'Back1' })
    );
    expect(runtime.free).toHaveBeenCalledWith(7);
    expect(runtime.free).toHaveBeenCalledWith(ORDERED_HANDLE);
    if (result.status !== 'captured') throw new Error('captured');
    expect(result.source.held).toEqual(PICKED_AT);
    expect(result.source.render).toMatchObject({ side: 'back', rotationDeg: 135, foldCase: 1 });
  });

  it('keeps a record of no constraints of that order for a fold that may have another, when the engine shows it exactly', async () => {
    const resolve = recording();
    const result = await captureStep(
      rehold(),
      request(POSED, { heldSpots: picked, reheld: { resolve } })
    );
    // The order shown, named by its faces on the paper, asked of the held source.
    expect(resolve).toHaveBeenCalledWith(
      expect.objectContaining({ startingFaceId: 2, digest: 'held-by-face-2' }),
      // The near half over the far one, which shows its back: FOLD's paper-relative sign.
      expect.objectContaining({ constraints: [], order: [[0, 1, -1]] }),
      undefined
    );
    if (result.status !== 'captured') throw new Error('captured');
    const kept = stepLayerOrderOf(result.source.layerOrder);
    expect(kept?.record.constraints).toEqual([]);
    expect(kept?.record.faces).toHaveLength(2);
  });

  // Never a picture whose order nothing folds again: Pose and the step's dialog fold the new face's own.
  it('refuses the move when no record of the order kept can be made: the step keeps its picture and its face', async () => {
    const runtime = rehold();
    const lost = vi.fn<CaptureLayerOrderResolve>(async (_source, record) =>
      fakeLayerOrderResolutions.lost(record, 'load')
    );
    expect(
      await captureStep(runtime, request(POSED, { heldSpots: picked, reheld: { resolve: lost } }))
    ).toEqual({
      status: 'layer-order-lost',
      cause: 'load',
    });
    expect(lost).toHaveBeenCalledTimes(1);
    // Nothing drawn: the fold the step showed is let go, and no other is made.
    expect(runtime.foldWithOrder).not.toHaveBeenCalled();
    expect(runtime.free).toHaveBeenCalledWith(7);

    // An engine that shows another order than the one seeded, or none to ask.
    const other = vi.fn<CaptureLayerOrderResolve>(async (source, record) => ({
      ...fakeLayerOrderResolutions.applied(record, source),
      applied: { record, relations: new Uint32Array([0, 1]), source },
    }));
    const unrecorded = { status: 'order-not-kept' };
    expect(
      await captureStep(rehold(), request(POSED, { heldSpots: picked, reheld: { resolve: other } }))
    ).toEqual(unrecorded);
    expect(await captureStep(rehold(), request(POSED, { heldSpots: picked }))).toEqual(unrecorded);
    // A Stop while the record was being made.
    const stop = vi.fn<CaptureLayerOrderResolve>(async () => ({ outcome: 'cancelled' }));
    expect(
      await captureStep(rehold(), request(POSED, { heldSpots: picked, reheld: { resolve: stop } }))
    ).toEqual({
      status: 'stopped',
    });
  });

  it('moves a fold that proved its order the only one with no record, asking the engine nothing', async () => {
    const resolve = recording();
    const runtime = rehold({
      fold: vi.fn(async () => ({
        handle: 7,
        discoveredCases: 1,
        displayStyle: 'Paper5' as const,
        outcome: 'Solved' as const,
        currentCase: 1,
        hasNext: false,
      })),
    });
    const result = await captureStep(
      runtime,
      request(POSED, { heldSpots: picked, reheld: { resolve } })
    );
    expect(resolve).not.toHaveBeenCalled();
    expect(runtime.foldWithOrder).toHaveBeenCalledTimes(1);
    if (result.status !== 'captured') throw new Error('captured');
    expect(result.source.held).toEqual(PICKED_AT);
    expect(result.source.render).toMatchObject({ foldCase: 1 });
    expect(result.source).not.toHaveProperty('layerOrder');
  });

  it('folds a step whose sheet holds what it does from that face alone, with no re-hold', async () => {
    const runtime = rehold();
    const result = await captureStep(
      runtime,
      request(POSED, { hold: followSheetHold({ held: PICKED_AT }), heldSpots: picked })
    );
    expect(vi.mocked(runtime.fold).mock.calls[0]![0]).toBe(2);
    expect(runtime.holdSourceAt).not.toHaveBeenCalled();
    expect(runtime.foldWithOrder).not.toHaveBeenCalled();
    expect(result.status === 'captured' && result.source.held).toEqual(PICKED_AT);
  });

  it('moves to the new face by the plain fold when the old one showed no layer order to keep', async () => {
    const runtime = rehold({
      fold: vi.fn(async () => ({
        handle: 7,
        discoveredCases: 0,
        displayStyle: 'Transparent3' as const,
        outcome: 'NoSolutions' as const,
      })),
    });
    const result = await captureStep(runtime, request(POSED, { heldSpots: picked }));
    expect(vi.mocked(runtime.fold).mock.calls.map(([face]) => face)).toEqual([1, 2]);
    expect(runtime.foldWithOrder).not.toHaveBeenCalled();
    expect(result.status === 'captured' && result.source.held).toEqual(PICKED_AT);
  });

  it('changes nothing when the kernel will not fold the order kept', async () => {
    const runtime = rehold({
      foldWithOrder: vi.fn(async () => ({
        status: 'refused' as const,
        refusal: { code: 'not_found' as const },
      })),
    });
    expect(
      await captureStep(
        runtime,
        request(POSED, { heldSpots: picked, reheld: { resolve: recording() } })
      )
    ).toEqual({
      status: 'order-refused',
    });
    expect(runtime.free).toHaveBeenCalledWith(7);
  });

  it('keeps the step’s own hold for the order the Layer order dialog applied on it', async () => {
    const runtime = rehold();
    const source = layerOrderSourceOf(fakeFoldSource(), captureModel(cpDocument(), 'front'));
    const frame = diagramLayerOrderFrame({
      sheet_points: [
        { x: 0, y: 0 },
        { x: 100, y: 100 },
      ],
    });
    const result = await captureStep(
      runtime,
      request(FLAT, {
        hold: keepStepHold({ held: 'middle' }),
        heldSpots: picked,
        layerOrder: {
          kind: 'applied',
          applied: {
            record: STEP_LAYER_ORDER_IN_SOURCE,
            relations: new Uint32Array([1, 0]),
            source,
          },
          frame,
        },
      })
    );
    expect(runtime.startingFaceAt).not.toHaveBeenCalled();
    expect(result.status === 'captured' && result.source.held).toBe('middle');
  });
});
