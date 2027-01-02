import '../../layer-spread/captureWorker.testSupport';
import { DEFAULT_CONNECTED_SPREAD } from '../../cp-workspace/folded/layerSpreadSettings';
// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest';
import { regionReferenceFor } from '../../cp-workspace/regions/regionReference';
import { antipodalCamera, DEFAULT_FOLDED_3D_CAMERA } from '../../paper3d/folded3dCamera';
import { sheetRegions } from '../../cp-workspace/sheets/cpSheetRegions';
import { sheetWithCrease } from '../../lib/paper/paperScene.fixtures';
import type { PaperStyle } from '../../lib/paper/paperStyle';
import type { SpreadKind } from '../../cp-workspace/folded/foldedLayerSpread';
import { encodeSimulatorShapeState } from '../../simulator/simulatorShape';
import {
  DEFAULT_AFFINE_SPREAD,
  DEFAULT_DIAGRAM_STYLE,
  DEFAULT_DEPTH_SPREAD,
  DEFAULT_LAYER_SPREAD,
  DEFAULT_SIMULATED_VIEW,
  type DiagramCpRender,
  type DiagramCpSource,
  type DiagramSimulatedView,
  type DiagramSpreadStarts,
} from '../document/diagramDocument';
import type { OristudioCpFold3dGivenOrder } from '../../engine/oristudioCpTypes';
import type { LayerOrderResolution } from '../../layer-order/host/hostEngineGateway';
import type { LayerOrderAttention } from '../../lib/layerOrder/layerOrderRecord';
import type { LayerOrderApplied, LayerOrderSource } from '../../lib/layerOrder/layerOrderRequest';
import {
  cpDocument,
  fakeCaptureRuntime,
  fakeFoldSource,
  fakeLayerOrderResolutions,
  halfFoldKernelScene,
  halfFoldOnSheetKernelScene,
  LEFT_FOLD_LINE_IDS,
  ORDERED_HANDLE,
  STEP_LAYER_ORDER,
  STEP_LAYER_ORDER_IN_SOURCE,
  stepLayerOrderJson,
  twoSquaresIndex,
} from './capture.fixtures';
import { chooseStepCreases } from './captureCreases';
import {
  captureModel,
  capturedSpreadFailed,
  type CpCaptureRuntime,
  type SimulateShape,
} from './captureFolded';
import { layerOrderSourceOf } from '../../lib/layerOrder/layerOrderSource';
import { LayerOrderNotShownError, stepLayerOrderOf } from './captureLayerOrder';
import {
  CaptureSessionClosedError,
  createCaptureSession,
  type CaptureSessionDeps,
  type HeldLayerOrder,
} from './captureSession';
import { poseLinkedStep, type LinkedPoseRequest } from './linkedPose';
import { foldedOrderOfScene } from './stepFoldedOrder';

const folded3dStoredScene = vi.hoisted(() => ({ folded3dFigureScene: vi.fn() }));
vi.mock('../../cp-workspace/folded/folded3dStoredScene', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../cp-workspace/folded/folded3dStoredScene')>()),
  ...folded3dStoredScene,
  settledFolded3dFigureScene: folded3dStoredScene.folded3dFigureScene,
}));

const sheets = twoSquaresIndex();
const [left] = sheetRegions(sheets);

function creasesOf(document = cpDocument()) {
  const choice = chooseStepCreases(
    document,
    { kind: 'segment', region: regionReferenceFor(left!) },
    sheets
  );
  if (choice.status !== 'found') throw new Error('the left region should be found');
  return choice.creases;
}

/** A session over a fake kernel, its registry a plain count. */
function sessionWith(
  runtime: CpCaptureRuntime = fakeCaptureRuntime(),
  patch: Partial<CaptureSessionDeps> = {}
) {
  const held = new Map<number, number>();
  let epoch = 0;
  const deps: CaptureSessionDeps = {
    search: (work) => work(runtime),
    runtime: () => runtime,
    retain: (handle) => held.set(handle, (held.get(handle) ?? 0) + 1),
    release: (handle) => held.set(handle, (held.get(handle) ?? 1) - 1),
    epoch: () => epoch,
    ...patch,
  };
  return {
    runtime,
    held,
    session: createCaptureSession(deps),
    resetEngine: () => {
      epoch += 1;
      held.clear();
    },
  };
}

const placed = {
  status: 'placed' as const,
  handle: 11,
  snapshot: { verdict: { verdict: 'folded' } } as never,
  render: { cell_points: [0, 0, 0, 1, 0, 0, 0, 1, 0], span: 1 } as never,
};

async function pose(
  session: ReturnType<typeof sessionWith>['session'],
  render: DiagramCpRender,
  request: LinkedPoseRequest,
  document = cpDocument(),
  remembered?: DiagramCpSource['remembered']
) {
  return poseLinkedStep(
    session,
    {
      document,
      creases: creasesOf(document),
      startingFace: 1,
      render,
      remembered,
      style: DEFAULT_DIAGRAM_STYLE,
    },
    request
  );
}

const CP: DiagramCpRender = { mode: 'crease-pattern', rotationDeg: 345 };
const FLAT: DiagramCpRender = { mode: 'folded-flat', side: 'front', rotationDeg: 30, foldCase: 1 };

describe('posing a crease pattern', () => {
  it('turns it a step at a time, within one turn, and folds nothing', async () => {
    const { session, runtime } = sessionWith();
    const right = await pose(session, CP, { verb: 'rotate-right' });
    expect(right).toMatchObject({
      status: 'posed',
      render: { mode: 'crease-pattern', rotationDeg: 0 },
    });
    expect(await pose(session, CP, { verb: 'rotate-left' })).toMatchObject({
      render: { rotationDeg: 330 },
    });
    expect(await pose(session, CP, { verb: 'reset' })).toMatchObject({
      render: { rotationDeg: 0 },
    });
    expect(runtime.fold).not.toHaveBeenCalled();
  });

  it('turns it to an angle typed in degrees, within one turn', async () => {
    const { session, runtime } = sessionWith();
    expect(await pose(session, CP, { verb: 'rotate-to', degrees: 40 })).toMatchObject({
      render: { rotationDeg: 40 },
    });
    expect(await pose(session, CP, { verb: 'rotate-to', degrees: -90 })).toMatchObject({
      render: { rotationDeg: 270 },
    });
    expect(await pose(session, CP, { verb: 'rotate-to', degrees: 725 })).toMatchObject({
      render: { rotationDeg: 5 },
    });
    expect(runtime.fold).not.toHaveBeenCalled();
  });

  it('folds it flat, turned as it was, from the front at the first layer order', async () => {
    const { session, runtime } = sessionWith();
    const result = await pose(session, CP, { verb: 'show-folded' });
    expect(result).toMatchObject({
      status: 'posed',
      render: { mode: 'folded-flat', side: 'front', rotationDeg: 345, foldCase: 1 },
      solutions: { hasNext: false },
    });
    expect(vi.mocked(runtime.fold).mock.calls[0]![3]).toEqual(LEFT_FOLD_LINE_IDS);
  });
});

// Zach, 2026-10-06: "I wanted to just change the color of the face and not flip the creases."
describe('a crease pattern on the paper’s back colour', () => {
  const BACK: DiagramCpRender = { mode: 'crease-pattern', rotationDeg: 15, side: 'back' };
  const sceneOf = (result: Awaited<ReturnType<typeof pose>>) =>
    result.status === 'posed' &&
    result.picture.kind === 'picture' &&
    result.picture.picture.kind === 'scene'
      ? JSON.parse(result.picture.picture.sceneJson)
      : null;

  it('recolours the paper where it lies: the same turn, the same lines, and back again, folding nothing', async () => {
    const { session, runtime } = sessionWith();
    const front = await pose(session, CP, { verb: 'show-crease-pattern' });
    const back = await pose(session, CP, { verb: 'paper-side', side: 'back' });
    expect(back).toMatchObject({
      status: 'posed',
      render: { mode: 'crease-pattern', rotationDeg: 345, side: 'back' },
    });
    const [seen, recoloured] = [sceneOf(front), sceneOf(back)];
    expect(recoloured.items[0]).toMatchObject({ kind: 'face', side: 'back' });
    expect({ ...recoloured.items[0], side: 'front' }).toEqual(seen.items[0]);
    expect(recoloured.items.slice(1)).toEqual(seen.items.slice(1));
    const again = await pose(
      session,
      { ...CP, side: 'back' },
      { verb: 'paper-side', side: 'front' }
    );
    expect(again).toMatchObject({ render: CP });
    expect(again.status === 'posed' && 'side' in again.render).toBe(false);
    expect(sceneOf(again)).toEqual(seen);
    expect(runtime.fold).not.toHaveBeenCalled();
  });

  it('is never turned over: Turn Over is a fold’s, and leaves a crease pattern as it is', async () => {
    const { session } = sessionWith();
    expect(await pose(session, CP, { verb: 'turn-over' })).toMatchObject({ render: CP });
    expect(await pose(session, BACK, { verb: 'turn-over' })).toMatchObject({ render: BACK });
  });

  it('keeps its side through every turn and Reset Pose: a choice about the picture, with its own field', async () => {
    const { session } = sessionWith();
    for (const request of [
      { verb: 'rotate-right' },
      { verb: 'rotate-left' },
      { verb: 'rotate-to', degrees: 40 },
      { verb: 'reset' },
      { verb: 'upright' },
    ] as const) {
      expect(await pose(session, BACK, request)).toMatchObject({
        render: { mode: 'crease-pattern', side: 'back' },
      });
    }
    expect(await pose(session, BACK, { verb: 'reset' })).toMatchObject({
      render: { rotationDeg: 0, side: 'back' },
    });
  });

  it('folds from the front, lying as the pattern lies, and comes back to the back it was', async () => {
    const { session } = sessionWith();
    // Nothing mirrored: the fold lies at the pattern's own turn.
    expect(await pose(session, BACK, { verb: 'show-folded' })).toMatchObject({
      render: { mode: 'folded-flat', side: 'front', rotationDeg: 15, foldCase: 1 },
    });
    const pattern = await pose(session, FLAT, { verb: 'show-crease-pattern' }, cpDocument(), {
      'crease-pattern': BACK,
    });
    expect(pattern).toMatchObject({ render: BACK });
    expect(sceneOf(pattern).items[0]).toMatchObject({ side: 'back' });
  });

  // Zach, 2026-10-12: "the lines should also mirror... basically it's like flipping the paper over for real."
  describe('turned over (Flip creases)', () => {
    /** {@link BACK} turned over: its turn run the other way, as a flat fold's Turn Over runs it. */
    const OVER: DiagramCpRender = {
      mode: 'crease-pattern',
      rotationDeg: 345,
      side: 'back',
      flipCreases: true,
    };
    type Scene = {
      bounds: { minX: number; minY: number; maxX: number; maxY: number };
      items: SceneItem[];
    };
    type SceneItem = {
      kind: string;
      role?: string;
      a?: [number, number];
      b?: [number, number];
      rings?: [number, number][][];
    };
    const roles = (result: Awaited<ReturnType<typeof pose>>) =>
      (sceneOf(result).items as SceneItem[]).flatMap((item) =>
        item.kind === 'line' ? [item.role] : []
      );
    /** Every point a scene draws, in its order. */
    const pointsOf = (scene: Scene) =>
      scene.items.flatMap((item) =>
        item.kind === 'line' ? [item.a!, item.b!] : item.rings!.flat()
      );
    const expectNear = (point: readonly number[], expected: readonly number[]) => {
      // Within two of a stored scene's steps: each picture rounds its points to one.
      expect(Math.abs(point[0]! - expected[0]!)).toBeLessThanOrEqual(0.02);
      expect(Math.abs(point[1]! - expected[1]!)).toBeLessThanOrEqual(0.02);
    };
    /** Whether `over` is `seen` mirrored side to side as it is shown: about its picture's vertical centre line. */
    const expectMirrored = (seen: Scene, over: Scene) => {
      const [was, now] = [pointsOf(seen), pointsOf(over)];
      expect(now).toHaveLength(was.length);
      now.forEach((point, index) => {
        const [x, y] = was[index]!;
        expectNear(
          [point[0] - over.bounds.minX, point[1] - over.bounds.minY],
          [seen.bounds.maxX - x, y - seen.bounds.minY]
        );
      });
    };

    it('turns the paper over on the back: mirrored side to side as it is shown, its mountains and valleys swapped', async () => {
      const { session, runtime } = sessionWith();
      const back = await pose(session, BACK, { verb: 'show-crease-pattern' });
      const over = await pose(session, BACK, { verb: 'flip-creases', on: true });
      expect(over).toMatchObject({ status: 'posed', render: OVER });
      expect(roles(back)).toEqual(['aux', 'diagram-mountain', 'edge', 'edge', 'edge', 'edge']);
      expect(roles(over)).toEqual(['aux', 'diagram-valley', 'edge', 'edge', 'edge', 'edge']);
      expectMirrored(sceneOf(back), sceneOf(over));
      // The paper on the back's colour still.
      expect(sceneOf(over).items[0]).toMatchObject({ kind: 'face', side: 'back' });
      expect(runtime.fold).not.toHaveBeenCalled();
    });

    it('comes back exactly when turned off: the same render, turn included, and the same picture', async () => {
      const { session } = sessionWith();
      // The crane's step 4 lies at 315°.
      for (const render of [
        BACK,
        { mode: 'crease-pattern', rotationDeg: 315, side: 'back' } as const,
      ]) {
        const seen = await pose(session, render, { verb: 'show-crease-pattern' });
        const on = await pose(session, render, { verb: 'flip-creases', on: true });
        expect(on.status === 'posed' && on.render).toEqual({
          ...render,
          rotationDeg: (360 - render.rotationDeg) % 360,
          flipCreases: true,
        });
        expectMirrored(sceneOf(seen), sceneOf(on));
        const off = await pose(session, (on as { render: DiagramCpRender }).render, {
          verb: 'flip-creases',
          on: false,
        });
        expect(off.status === 'posed' && off.render).toEqual(render);
        expect(sceneOf(off)).toEqual(sceneOf(seen));
      }
    });

    it('turns as it looks: Rotate Right turns the picture shown clockwise, Rotate Left the other way', async () => {
      const { session } = sessionWith();
      const over = sceneOf(await pose(session, OVER, { verb: 'show-crease-pattern' })) as Scene;
      for (const [verb, degrees] of [
        ['rotate-right', 15],
        ['rotate-left', -15],
      ] as const) {
        const turned = await pose(session, OVER, { verb });
        expect(turned).toMatchObject({ render: { side: 'back', flipCreases: true } });
        // About the paper's centre, the scene's origin, clockwise on a y-down page.
        const [cos, sin] = [
          Math.cos((degrees * Math.PI) / 180),
          Math.sin((degrees * Math.PI) / 180),
        ];
        const [was, now] = [pointsOf(over), pointsOf(sceneOf(turned))];
        now.forEach((point, index) => {
          const [x, y] = was[index]!;
          expectNear(point, [x * cos - y * sin, x * sin + y * cos]);
        });
      }
    });

    it('keeps it through every turn, and on the front, where it draws nothing; the side turns the paper with it', async () => {
      const { session } = sessionWith();
      for (const request of [
        { verb: 'rotate-right' },
        { verb: 'rotate-to', degrees: 40 },
        { verb: 'reset' },
      ] as const) {
        expect(await pose(session, OVER, request)).toMatchObject({
          render: { side: 'back', flipCreases: true },
        });
      }
      // The front: the pattern as it is drawn, at the turn it had before it was turned over.
      const front = await pose(session, OVER, { verb: 'paper-side', side: 'front' });
      expect(front.status === 'posed' && front.render).toEqual({
        mode: 'crease-pattern',
        rotationDeg: 15,
        flipCreases: true,
      });
      expect(roles(front)).toEqual(['aux', 'diagram-mountain', 'edge', 'edge', 'edge', 'edge']);
      expect(sceneOf(front)).toEqual(
        sceneOf(await pose(session, CP, { verb: 'rotate-to', degrees: 15 }))
      );
      // The back brings it back, turned over again.
      const again = await pose(
        session,
        { mode: 'crease-pattern', rotationDeg: 15, flipCreases: true },
        { verb: 'paper-side', side: 'back' }
      );
      expect(again.status === 'posed' && again.render).toEqual(OVER);
      expect(roles(again)).toEqual(['aux', 'diagram-valley', 'edge', 'edge', 'edge', 'edge']);
    });

    it('folds from the front, turned as the pattern was before it was turned over', async () => {
      const { session } = sessionWith();
      expect(await pose(session, OVER, { verb: 'show-folded' })).toMatchObject({
        render: { mode: 'folded-flat', side: 'front', rotationDeg: 15, foldCase: 1 },
      });
    });

    it('changes nothing on the front: the field is the back’s', async () => {
      const { session } = sessionWith();
      const front = await pose(session, CP, { verb: 'flip-creases', on: true });
      expect(front).toMatchObject({ render: CP });
      expect(front.status === 'posed' && 'flipCreases' in front.render).toBe(false);
    });
  });
});

describe('showing it another way (D19)', () => {
  it('folds it in the pose the folded form last had, and shows the pattern turned as it last was', async () => {
    const { session } = sessionWith();
    const document = cpDocument();
    const folded = await pose(session, CP, { verb: 'show-folded' }, document, {
      folded: { mode: 'folded-flat', side: 'back', rotationDeg: 60, foldCase: 1 },
    });
    expect(folded).toMatchObject({
      render: { mode: 'folded-flat', side: 'back', rotationDeg: 60, foldCase: 1 },
    });
    const pattern = await pose(session, FLAT, { verb: 'show-crease-pattern' }, document, {
      'crease-pattern': { mode: 'crease-pattern', rotationDeg: 90 },
    });
    expect(pattern).toMatchObject({ render: { mode: 'crease-pattern', rotationDeg: 90 } });
  });
});

describe('showing it simulated (D19)', () => {
  it('shows the simulator’s flat sheet at the camera it last had, and turns back to the other ways from there', async () => {
    const { session, runtime } = sessionWith();
    const document = cpDocument();
    const simulateFlat = vi.fn(async () => sheetWithCrease());
    const asSimulated = (
      render: DiagramCpRender,
      request: LinkedPoseRequest,
      remembered?: DiagramCpSource['remembered']
    ) =>
      poseLinkedStep(
        session,
        {
          document,
          creases: creasesOf(document),
          startingFace: 1,
          render,
          remembered,
          style: DEFAULT_DIAGRAM_STYLE,
          simulateFlat,
        },
        request
      );
    const view = { yaw: 1, pitch: -0.5, zoom: 2 };
    const shown = await asSimulated(
      CP,
      { verb: 'show-simulated' },
      { simulated: { mode: 'simulated', foldPercent: 40, view } }
    );
    // Back at 0% — the one fold % taken outside the live simulator — from the camera it had.
    expect(shown).toMatchObject({
      status: 'posed',
      render: { mode: 'simulated', foldPercent: 0, view },
    });
    expect(runtime.fold).not.toHaveBeenCalled();
    const simulated: DiagramCpRender = { mode: 'simulated', foldPercent: 0, view };
    expect(await asSimulated(simulated, { verb: 'reset' })).toMatchObject({
      render: { view: DEFAULT_SIMULATED_VIEW },
    });
    expect(await asSimulated(simulated, { verb: 'show-crease-pattern' })).toMatchObject({
      render: { mode: 'crease-pattern' },
    });
    expect(await asSimulated(simulated, { verb: 'show-folded' })).toMatchObject({
      render: { mode: 'folded-flat' },
    });
  });

  it('captures Pose’s live simulator where it rests, through the still it is handed, at its fold %', async () => {
    const { session, runtime } = sessionWith();
    const document = cpDocument();
    const simulateFlat = vi.fn(async () => sheetWithCrease());
    const still = vi.fn(async (_view: DiagramSimulatedView, _style: PaperStyle) =>
      sheetWithCrease()
    );
    const view = {
      yaw: 0.4,
      pitch: -0.7,
      zoom: 1.6,
      orient: [1, 0, 0, 0, 0, -1, 0, 1, 0] as const,
    };
    const result = await poseLinkedStep(
      session,
      {
        document,
        creases: creasesOf(document),
        startingFace: 1,
        render: { mode: 'simulated', foldPercent: 0, view: DEFAULT_SIMULATED_VIEW },
        style: DEFAULT_DIAGRAM_STYLE,
        simulateFlat,
      },
      { verb: 'simulate', foldPercent: 40, view: { ...view, orient: [...view.orient] }, still }
    );
    expect(result).toMatchObject({
      status: 'posed',
      render: { mode: 'simulated', foldPercent: 40, view },
    });
    // The live model, never the flat sheet, and in the simulator's light.
    expect(still).toHaveBeenCalledOnce();
    expect(still.mock.calls[0]![0]).toMatchObject(view);
    expect(simulateFlat).not.toHaveBeenCalled();
    expect(runtime.fold).not.toHaveBeenCalled();
    expect(
      result.status === 'posed' &&
        result.picture.kind === 'picture' &&
        result.picture.picture.kind === 'scene'
        ? result.picture.picture.styleKey
        : null
    ).not.toBeNull();
  });

  it('takes another step’s camera with no simulator open, in the positions it keeps, folding nothing', async () => {
    const { session, runtime } = sessionWith();
    const document = cpDocument();
    const shape = {
      sheet: 'sk1:sheet',
      state: encodeSimulatorShapeState(new Float32Array([0.5, 0, -0.25, 1.5]))!,
      settled: true,
    };
    const own = { yaw: 0, pitch: -0.5, zoom: 2 };
    const render: DiagramCpRender = { mode: 'simulated', foldPercent: 75, view: own, shape };
    const view: DiagramCpRender = {
      mode: 'simulated',
      foldPercent: 20,
      view: { yaw: 1, pitch: 0.4, zoom: 1 },
    };
    const simulateShape = vi.fn(async () => sheetWithCrease());
    const given = (from: DiagramCpRender) =>
      poseLinkedStep(
        session,
        {
          document,
          creases: creasesOf(document),
          startingFace: 1,
          render: from,
          style: DEFAULT_DIAGRAM_STYLE,
          simulateShape,
        },
        { verb: 'apply-view', view }
      );
    expect(await given(render)).toMatchObject({
      status: 'posed',
      render: { mode: 'simulated', foldPercent: 75, view: { yaw: 1, pitch: 0.4, zoom: 2 }, shape },
    });
    expect(simulateShape).toHaveBeenCalledOnce();
    expect(runtime.fold).not.toHaveBeenCalled();
    // Saved with no positions, folded part way: only Pose, folding it again, has its model.
    expect(await given({ mode: 'simulated', foldPercent: 75, view: own })).toEqual({
      status: 'view-refused',
      needsPose: true,
    });
    // Shown another way: no camera of a simulation is its.
    expect(await given(CP)).toEqual({ status: 'view-refused' });
  });

  it('says the region cannot be simulated', async () => {
    const { session } = sessionWith();
    const document = cpDocument();
    const result = await poseLinkedStep(
      session,
      {
        document,
        creases: creasesOf(document),
        startingFace: 1,
        render: CP,
        style: DEFAULT_DIAGRAM_STYLE,
        simulateFlat: async () => null,
      },
      { verb: 'show-simulated' }
    );
    expect(result).toEqual({ status: 'unavailable' });
  });

  describe('its Folded layer order (simulated-folded-order.md)', () => {
    const view = { yaw: 1, pitch: -0.5, zoom: 2 };
    const off = { mode: 'simulated' as const, foldPercent: 40, view };
    const on = { ...off, foldedOrder: true as const };
    const still = async () => sheetWithCrease();
    const save = { verb: 'simulate' as const, foldPercent: 60, view, still };

    /** The render a step shown as `shown` is left with. */
    async function renderAfter(
      shown: DiagramCpRender,
      request: LinkedPoseRequest,
      remembered?: DiagramCpSource['remembered']
    ) {
      const document = cpDocument();
      const result = await poseLinkedStep(
        sessionWith().session,
        {
          document,
          creases: creasesOf(document),
          startingFace: 1,
          render: shown,
          remembered,
          style: DEFAULT_DIAGRAM_STYLE,
          simulateFlat: still,
        },
        request
      );
      return result.status === 'posed' ? result.render : result.status;
    }

    it.each([
      ['on', on],
      ['off', off],
    ])(
      'stays %s where nothing says: Reset, back to Simulated, a save that leaves it out',
      async (_label, own) => {
        expect(await renderAfter(own, { verb: 'reset' })).toStrictEqual({
          ...own,
          foldPercent: 0,
          view: DEFAULT_SIMULATED_VIEW,
        });
        expect(await renderAfter(CP, { verb: 'show-simulated' }, { simulated: own })).toStrictEqual(
          { ...own, foldPercent: 0 }
        );
        expect(await renderAfter(own, save)).toStrictEqual({ ...own, foldPercent: 60 });
      }
    );

    describe('given another step’s view with no simulator open', () => {
      const shape = {
        sheet: 'sk1:sheet',
        state: encodeSimulatorShapeState(new Float32Array([0.5, 0, -0.25, 1.5]))!,
        settled: true,
      };
      const applied: LinkedPoseRequest = {
        verb: 'apply-view',
        view: { ...off, view: { yaw: 0.2, pitch: 0.4, zoom: 1 } },
      };
      /** A step shown `render` given the view, with the order its picture was drawn in. */
      async function givenView(
        render: DiagramCpRender,
        { layerOrder = null }: { layerOrder?: HeldLayerOrder | null } = {}
      ) {
        const { session, runtime, held } = sessionWith(
          fakeCaptureRuntime({ paperScene: vi.fn(async () => halfFoldOnSheetKernelScene()) })
        );
        const document = cpDocument();
        const simulateShape = vi.fn<SimulateShape>(still);
        const remembered = { folded: { ...FLAT, foldCase: 2 } as DiagramCpRender };
        const posing = poseLinkedStep(
          session,
          {
            document,
            creases: creasesOf(document),
            startingFace: 1,
            render,
            remembered,
            style: DEFAULT_DIAGRAM_STYLE,
            simulateShape,
            layerOrder,
          },
          applied
        );
        return { posing, runtime, held, simulateShape };
      }

      it('is the one its finished fold has, which it lets go of, and stays with the step', async () => {
        const { posing, runtime, held, simulateShape } = await givenView({ ...on, shape });
        const posed = await posing;
        expect(posed.status === 'posed' && posed.render).toStrictEqual({
          ...on,
          shape,
          view: { yaw: 0.2, pitch: 0.4, zoom: 2 },
        });
        expect(simulateShape.mock.calls.map((call) => call[4])).toEqual([
          foldedOrderOfScene(halfFoldOnSheetKernelScene()),
        ]);
        // As its flat pose was left: the kernel's second.
        expect(runtime.foldToCase).toHaveBeenCalledWith(7, 2);
        expect(held.get(7)).toBe(0);
      });

      it('is depth’s with the setting off, folding nothing', async () => {
        const { posing, runtime, simulateShape } = await givenView({ ...off, shape });
        expect(await posing).toMatchObject({
          status: 'posed',
          render: { ...off, shape, view: {} },
        });
        expect(simulateShape.mock.calls.map((call) => call[4])).toEqual([null]);
        expect(runtime.fold).not.toHaveBeenCalled();
      });

      it('leaves on the step’s record what drawing in it found, not what stopped it before', async () => {
        const own = (attention?: LayerOrderAttention) =>
          stepLayerOrderJson({ ...STEP_LAYER_ORDER, ...(attention ? { attention } : {}) });
        const unresolved = { reason: 'unresolved', count: 1 } as const;
        for (const [kept, found] of [
          [own({ reason: 'timeout', count: 1 }), undefined],
          [own(), unresolved],
        ] as const) {
          const layerOrder: HeldLayerOrder = {
            order: stepLayerOrderOf(kept)!,
            resolve: async (source) =>
              fakeLayerOrderResolutions.applied(STEP_LAYER_ORDER_IN_SOURCE, source, found),
          };
          const { posing } = await givenView({ ...on, shape }, { layerOrder });
          const posed = await posing;
          expect(posed.status === 'posed' && posed.layerOrder?.order.json).toBe(own(found));
        }
      });

      it('is not drawn past a record that cannot be: the step keeps its picture', async () => {
        const kept = fakeLayerOrderResolutions.kept('clash', STEP_LAYER_ORDER_IN_SOURCE);
        const layerOrder = {
          order: stepLayerOrderOf(stepLayerOrderJson())!,
          resolve: async () => kept,
        };
        const { posing, simulateShape } = await givenView({ ...on, shape }, { layerOrder });
        await expect(posing).rejects.toBeInstanceOf(LayerOrderNotShownError);
        expect(simulateShape).not.toHaveBeenCalled();
      });
    });

    it('is as the view that drew a save says, whatever the step had', async () => {
      expect(await renderAfter(off, { ...save, foldedOrder: true })).toStrictEqual({
        ...on,
        foldPercent: 60,
      });
      expect(await renderAfter(on, { ...save, foldedOrder: false })).toStrictEqual({
        ...off,
        foldPercent: 60,
      });
    });
  });
});

describe('posing a flat fold', () => {
  it('folds once, then turns it over and turns it on the same handle', async () => {
    const { session, runtime, held } = sessionWith();
    const document = cpDocument();
    const over = await pose(session, FLAT, { verb: 'turn-over' }, document);
    // Turned over where it lies: the mirror of what showed, so its turn runs the other way.
    expect(over).toMatchObject({ render: { side: 'back', rotationDeg: 330 } });
    expect(vi.mocked(runtime.setModel).mock.calls.at(-1)![1]).toMatchObject({
      state: 'Back1',
      rotation: 0,
      scale: 1,
    });
    await pose(session, { ...FLAT, side: 'back' }, { verb: 'rotate-right' }, document);
    expect(runtime.fold).toHaveBeenCalledOnce();
    expect(held.get(7)).toBe(1);
  });

  it('keeps how it lies when it turns over and back: the turn runs the other way while it shows its back', async () => {
    const { session } = sessionWith();
    const document = cpDocument();
    const over = await pose(session, { ...FLAT, rotationDeg: 75 }, { verb: 'turn-over' }, document);
    expect(over).toMatchObject({ render: { side: 'back', rotationDeg: 285 } });
    const back = await pose(
      session,
      { ...FLAT, side: 'back', rotationDeg: 285 },
      { verb: 'turn-over' },
      document
    );
    expect(back).toMatchObject({ render: { side: 'front', rotationDeg: 75 } });
    const upright = await pose(
      session,
      { ...FLAT, rotationDeg: 0 },
      { verb: 'turn-over' },
      document
    );
    expect(upright).toMatchObject({ render: { rotationDeg: 0 } });
  });

  it('turns it to an angle on the held fold, keeping its side and layer order', async () => {
    const { session, runtime } = sessionWith();
    const document = cpDocument();
    const turned = await pose(
      session,
      { ...FLAT, side: 'back' },
      { verb: 'rotate-to', degrees: 100 },
      document
    );
    expect(turned).toMatchObject({
      render: { mode: 'folded-flat', side: 'back', rotationDeg: 100, foldCase: 1 },
    });
    await pose(
      session,
      { ...FLAT, side: 'back', rotationDeg: 100 },
      { verb: 'rotate-to', degrees: 0 },
      document
    );
    expect(runtime.fold).toHaveBeenCalledOnce();
  });

  it('steps to the next layer order on the held fold', async () => {
    const runtime = fakeCaptureRuntime({
      foldAnother: vi.fn(async () => ({
        discoveredCases: 2,
        displayStyle: 'Paper5' as const,
        currentCase: 2,
        hasNext: false,
      })),
    });
    const { session } = sessionWith(runtime);
    const document = cpDocument();
    expect(await pose(session, FLAT, { verb: 'next-solution' }, document)).toMatchObject({
      render: { foldCase: 2 },
      solutions: { discovered: 2, hasNext: false },
    });
    expect(runtime.foldAnother).toHaveBeenCalledWith(7);
  });

  it('goes back to the layer order before by a jump to it, still counting those found past it (D23)', async () => {
    // As the kernel does it: a jump back restarts the search and replays it
    // forward to the case asked for, which forgets every one found past it.
    let found = 1;
    const runtime = fakeCaptureRuntime({
      foldAnother: vi.fn(async () => {
        found += 1;
        return {
          discoveredCases: found,
          displayStyle: 'Paper5' as const,
          currentCase: found,
          hasNext: found < 3,
        };
      }),
      foldToCase: vi.fn(async (_handle: number, objective: number) => ({
        discoveredCases: objective,
        displayStyle: 'Paper5' as const,
        currentCase: objective,
        hasNext: true,
      })),
    });
    const { session } = sessionWith(runtime);
    const document = cpDocument();
    await pose(session, FLAT, { verb: 'next-solution' }, document);
    const last = await pose(session, { ...FLAT, foldCase: 2 }, { verb: 'next-solution' }, document);
    expect(last).toMatchObject({
      render: { foldCase: 3 },
      solutions: { discovered: 3, hasNext: false },
    });
    const back = await pose(
      session,
      { ...FLAT, foldCase: 3 },
      { verb: 'previous-solution' },
      document
    );
    expect(back).toMatchObject({
      render: { foldCase: 2 },
      solutions: { discovered: 3, hasNext: false },
    });
    expect(runtime.foldToCase).toHaveBeenLastCalledWith(7, 2);
    expect(runtime.foldAnother).toHaveBeenCalledTimes(2);
  });

  it('keeps a search that ran out closed, though the kernel says "maybe more" again at the last order (D23)', async () => {
    // As the kernel does it: the last order says "maybe more" until a search
    // past it fails; the wrap and every replay to it say so again.
    const N = 3;
    let at = 1;
    let failed = false;
    const state = (current: number, hasNext: boolean) => ({
      discoveredCases: current,
      displayStyle: 'Paper5' as const,
      currentCase: current,
      hasNext,
    });
    const runtime = fakeCaptureRuntime({
      foldAnother: vi.fn(async () => {
        if (at < N) return state(++at, true);
        if (!failed) {
          failed = true;
          return state(at, false);
        }
        at = 1;
        failed = false;
        return state(1, true);
      }),
      foldToCase: vi.fn(async (_handle: number, objective: number) => {
        at = objective;
        failed = false;
        return state(objective, true);
      }),
    });
    const { session } = sessionWith(runtime);
    const document = cpDocument();
    let render = FLAT;
    const step = async (verb: 'next-solution' | 'previous-solution') => {
      const result = await pose(session, render, { verb }, document);
      if (result.status !== 'posed') throw new Error('posed');
      render = result.render as typeof FLAT;
      return `${result.render.mode === 'folded-flat' ? result.render.foldCase : '?'}/${result.solutions!.discovered}${result.solutions!.hasNext ? '+' : ''}`;
    };
    const readouts = [];
    for (let n = 0; n < 6; n += 1) readouts.push(await step('next-solution'));
    readouts.push(await step('previous-solution'), await step('next-solution'));
    expect(readouts).toEqual(['2/2+', '3/3+', '3/3', '1/3', '2/3', '3/3', '2/3', '3/3']);
  });

  it('counts the order it leaves when a fold opened fresh goes back from it (D23)', async () => {
    const runtime = fakeCaptureRuntime({
      foldToCase: vi.fn(async (_handle: number, objective: number) => ({
        discoveredCases: objective,
        displayStyle: 'Paper5' as const,
        currentCase: objective,
        hasNext: true,
      })),
    });
    const { session } = sessionWith(runtime);
    // A step saved at its fifth layer order, and no fold held yet.
    const back = await pose(
      session,
      { ...FLAT, foldCase: 5 },
      { verb: 'previous-solution' },
      cpDocument()
    );
    expect(back).toMatchObject({
      render: { foldCase: 4 },
      solutions: { discovered: 5, hasNext: true },
    });
  });

  it('says a fold has no layer order when its layers cannot be ordered', async () => {
    const none = {
      discoveredCases: 0,
      currentCase: 0,
      hasNext: false,
      displayStyle: 'Transparent3' as const,
      outcome: 'NoSolutions' as const,
    };
    const runtime = fakeCaptureRuntime({ fold: vi.fn(async () => ({ handle: 7, ...none })) });
    const { session } = sessionWith(runtime);
    const shown = await pose(
      session,
      { mode: 'crease-pattern', rotationDeg: 0 },
      { verb: 'show-folded' },
      cpDocument()
    );
    expect(shown).toMatchObject({ noLayerOrder: true, solutions: { none: true } });
  });

  it('shows the crease pattern again, letting the fold go', async () => {
    const { session, held } = sessionWith();
    await pose(session, FLAT, { verb: 'turn-over' });
    expect(await pose(session, FLAT, { verb: 'show-crease-pattern' })).toMatchObject({
      render: { mode: 'crease-pattern', rotationDeg: 30 },
    });
    expect(held.get(7)).toBe(0);
  });

  it('folds again when the pattern changed, or the engine was reset, under the held fold', async () => {
    const { session, runtime, held, resetEngine } = sessionWith();
    await pose(session, FLAT, { verb: 'turn-over' });
    // Another document snapshot: the held fold is of the old one.
    await pose(session, FLAT, { verb: 'rotate-right' }, cpDocument());
    expect(runtime.fold).toHaveBeenCalledTimes(2);
    expect(held.get(7)).toBe(1);
    resetEngine();
    const document = cpDocument();
    await pose(session, FLAT, { verb: 'rotate-right' }, document);
    expect(runtime.fold).toHaveBeenCalledTimes(3);
    // What the reset freed is not released again.
    expect(held.get(7)).toBe(1);
  });

  it('folds in 3D when its creases now have a partial fold', async () => {
    folded3dStoredScene.folded3dFigureScene.mockReturnValue(sheetWithCrease());
    const runtime = fakeCaptureRuntime({ fold3d: vi.fn(async () => placed) });
    const { session } = sessionWith(runtime);
    const partial = cpDocument(undefined, (cp, id) =>
      id === 8 ? { ...cp, fold_magnitude: 90 } : cp
    );
    const result = await pose(session, FLAT, { verb: 'turn-over' }, partial);
    expect(result).toMatchObject({ render: { mode: 'folded-3d', side: 'front' } });
    expect(runtime.fold).not.toHaveBeenCalled();
  });
});

describe('standing a flat fold upright (Zach, 2026-10-05)', () => {
  // The fake kernel folds a 100 × 50 rectangle: symmetric about its middle, across and down.
  it('turns it the nearer way to stand on a mirror axis, then the other way up, and reports its axes with every pose', async () => {
    const { session } = sessionWith();
    const upright = await pose(session, FLAT, { verb: 'upright' });
    // At 30°, the axis across stands at 0° — nearer than the one down, at 90°.
    expect(upright).toMatchObject({
      status: 'posed',
      render: { mode: 'folded-flat', rotationDeg: 0 },
      mirrorAxes: [0, 90],
    });
    const again = await pose(session, { ...FLAT, rotationDeg: 0 }, { verb: 'upright' });
    expect(again).toMatchObject({ render: { rotationDeg: 180 } });
    expect(await pose(session, { ...FLAT, rotationDeg: 70 }, { verb: 'upright' })).toMatchObject({
      render: { rotationDeg: 90 },
    });
    // Any flat pose says whether it could stand: the toolbar holds Upright on that.
    expect(await pose(session, FLAT, { verb: 'rotate-right' })).toMatchObject({
      render: { rotationDeg: 45 },
      mirrorAxes: [0, 90],
    });
  });

  it('keeps the spread, the side and the layer order: only the turn changes', async () => {
    const { session } = sessionWith();
    const spread = { ...FLAT, side: 'back' as const, spread: DEFAULT_AFFINE_SPREAD };
    expect(await pose(session, spread, { verb: 'upright' })).toMatchObject({
      render: { side: 'back', foldCase: 1, rotationDeg: 0, spread: DEFAULT_AFFINE_SPREAD },
    });
  });

  it('leaves a fold with no mirror axis as it was, and says it has none', async () => {
    const lopsided = [
      { x: 0, y: 0 },
      { x: 90, y: 10 },
      { x: 30, y: 70 },
    ];
    const edges = lopsided.map((from, index) => ({
      from,
      to: lopsided[(index + 1) % 3]!,
      kind: 'border' as const,
    }));
    const runtime = fakeCaptureRuntime({
      paperScene: vi.fn(async () => ({
        schema_version: 2,
        sheet_points: [],
        flipped: false,
        sheet: 100,
        faces: [{ outline: lopsided, points: [0, 1, 2], front_up: true, edges }],
        subfaces: [{ polygon: lopsided, faces_top_to_bottom: [0] }],
        aux_lines: [],
      })),
    });
    const { session } = sessionWith(runtime);
    expect(await pose(session, FLAT, { verb: 'upright' })).toMatchObject({
      render: { rotationDeg: 30 },
      mirrorAxes: [],
    });
  });

  it('has no upright for a crease pattern: a sheet has no up', async () => {
    const { session, runtime } = sessionWith();
    expect(await pose(session, CP, { verb: 'upright' })).toMatchObject({
      render: { mode: 'crease-pattern', rotationDeg: 345 },
    });
    expect(runtime.fold).not.toHaveBeenCalled();
  });
});

describe('a flat fold’s spread (Phase 13)', () => {
  const SPREAD = { kind: 'depth' as const, amount: 0.08, toward: 'down-right' as const };
  const SPREAD_FLAT: DiagramCpRender = { ...FLAT, spread: SPREAD };
  const AFFINE = {
    kind: 'affine' as const,
    amount: 0.06,
    keep: 'bottom' as const,
    skew: 0.7,
    axisDeg: 120,
  };
  const AFFINE_FLAT: DiagramCpRender = { ...FLAT, spread: AFFINE };

  /** The faces a posed picture draws. */
  function facesOf(result: Awaited<ReturnType<typeof pose>>): number[] {
    if (
      result.status !== 'posed' ||
      result.picture.kind !== 'picture' ||
      result.picture.picture.kind !== 'scene'
    ) {
      throw new Error('expected a scene');
    }
    const scene = JSON.parse(result.picture.picture.sceneJson) as {
      items: Array<{ kind: string; face: number }>;
    };
    return scene.items.filter((item) => item.kind === 'face').map((item) => item.face);
  }

  it('keeps it through every other verb: Turn Over, Rotate, the layer orders, Show Folded and Reset Pose', async () => {
    const runtime = fakeCaptureRuntime({
      foldAnother: vi.fn(async () => ({
        discoveredCases: 2,
        displayStyle: 'Paper5' as const,
        currentCase: 2,
        hasNext: false,
      })),
    });
    const { session } = sessionWith(runtime);
    const document = cpDocument();
    const requests: Array<[DiagramCpRender, LinkedPoseRequest, Partial<DiagramCpRender>]> = [
      [SPREAD_FLAT, { verb: 'turn-over' }, { side: 'back', rotationDeg: 330 }],
      [SPREAD_FLAT, { verb: 'rotate-left' }, { rotationDeg: 15 }],
      [SPREAD_FLAT, { verb: 'rotate-right' }, { rotationDeg: 45 }],
      [SPREAD_FLAT, { verb: 'rotate-to', degrees: 200 }, { rotationDeg: 200 }],
      [SPREAD_FLAT, { verb: 'next-solution' }, { foldCase: 2 }],
      [{ ...SPREAD_FLAT, foldCase: 2 }, { verb: 'previous-solution' }, { foldCase: 1 }],
      [SPREAD_FLAT, { verb: 'show-folded' }, { rotationDeg: 30 }],
      // The spread has its own off switch.
      [
        { ...SPREAD_FLAT, side: 'back' },
        { verb: 'reset' },
        { side: 'front', rotationDeg: 0, foldCase: 1 },
      ],
    ];
    for (const spread of [SPREAD, AFFINE]) {
      for (const [render, request, expected] of requests) {
        const result = await pose(
          session,
          render.mode === 'folded-flat' ? { ...render, spread } : render,
          request,
          document
        );
        expect(result, `${spread.kind} ${request.verb}`).toMatchObject({
          render: { mode: 'folded-flat', ...expected, spread },
        });
        // Every face kept: a layer the drawer covered may show an edge now.
        expect(facesOf(result).sort(), `${spread.kind} ${request.verb}`).toEqual([0, 1]);
      }
    }
  });

  /** Spread starts as `spreadStartsFor` gives them, each unlike its default. */
  const STARTS: DiagramSpreadStarts = {
    connected: DEFAULT_CONNECTED_SPREAD,
    any: { kind: 'depth', amount: 0.12, toward: 'up' },
    depth: { kind: 'depth', amount: 0.12, toward: 'up' },
    affine: { kind: 'affine', amount: 0.05, keep: 'bottom', skew: 0.2, axisDeg: 10 },
  };

  function poseWith(
    session: ReturnType<typeof sessionWith>['session'],
    render: DiagramCpRender,
    request: LinkedPoseRequest,
    spreadStart?: DiagramSpreadStarts,
    remembered?: DiagramCpSource['remembered']
  ) {
    const document = cpDocument();
    return poseLinkedStep(
      session,
      {
        document,
        creases: creasesOf(document),
        startingFace: 1,
        render,
        remembered,
        style: DEFAULT_DIAGRAM_STYLE,
        spreadStart,
      },
      request
    );
  }

  const spreadOf = (result: Awaited<ReturnType<typeof pose>>) =>
    result.status === 'posed' && result.render.mode === 'folded-flat' ? result.render.spread : null;

  it('turns it on from the step before, or the default, and off again, drawing the buried face only while on', async () => {
    const { session } = sessionWith();
    const document = cpDocument();
    expect(spreadOf(await poseWith(session, FLAT, { verb: 'spread-layers' }))).toEqual(
      DEFAULT_LAYER_SPREAD
    );
    // Affine, on (Zach, 2026-10-05).
    expect(DEFAULT_LAYER_SPREAD).toEqual({ ...DEFAULT_CONNECTED_SPREAD, version: 3 });
    expect(spreadOf(await poseWith(session, FLAT, { verb: 'spread-layers' }, STARTS))).toEqual(
      STARTS.any
    );
    const off = await pose(session, SPREAD_FLAT, { verb: 'spread-layers' }, document);
    expect(off.status === 'posed' && off.render).toEqual({
      mode: 'folded-flat',
      side: 'front',
      rotationDeg: 30,
      foldCase: 1,
    });
    expect(facesOf(off)).toEqual([0]);
  });

  it('starts every new flat pose spread: a pattern folded for the first time, a 3D fold whose creases fold flat now (13g)', async () => {
    const { session } = sessionWith();
    const first = await poseWith(session, CP, { verb: 'show-folded' });
    expect(first).toMatchObject({
      render: { mode: 'folded-flat', rotationDeg: 345, spread: DEFAULT_LAYER_SPREAD },
    });
    expect([...new Set(facesOf(first))].sort()).toEqual([0, 1]);
    expect(spreadOf(await poseWith(session, CP, { verb: 'show-folded' }, STARTS))).toEqual(
      STARTS.any
    );
    const threeD: DiagramCpRender = {
      mode: 'folded-3d',
      camera: DEFAULT_FOLDED_3D_CAMERA,
      side: 'front',
    };
    const flatAgain = await poseWith(session, threeD, { verb: 'turn-over' }, STARTS);
    expect(flatAgain).toMatchObject({ render: { mode: 'folded-flat', spread: STARTS.any } });
    // Remembered 3D, its creases folding flat now: a new flat pose too.
    const remembered = await poseWith(session, CP, { verb: 'show-folded' }, STARTS, {
      folded: threeD,
    });
    expect(remembered).toMatchObject({ render: { mode: 'folded-flat', spread: STARTS.any } });
  });

  it('keeps a flat fold that already has a pose as it was: one remembered with no spread comes back with none', async () => {
    const { session } = sessionWith();
    const back = await poseWith(session, CP, { verb: 'show-folded' }, STARTS, { folded: FLAT });
    expect(back).toMatchObject({ render: { mode: 'folded-flat', rotationDeg: 30 } });
    expect(spreadOf(back)).toBeUndefined();
    expect(
      spreadOf(await poseWith(session, FLAT, { verb: 'rotate-right' }, STARTS))
    ).toBeUndefined();
  });

  it('switches the kind to the step before’s of that kind, or its default, and never turns one on', async () => {
    const { session } = sessionWith();
    const cases: Array<[DiagramCpRender, SpreadKind, DiagramSpreadStarts | undefined, unknown]> = [
      [SPREAD_FLAT, 'affine', undefined, DEFAULT_AFFINE_SPREAD],
      [SPREAD_FLAT, 'affine', STARTS, STARTS.affine],
      [AFFINE_FLAT, 'depth', undefined, DEFAULT_DEPTH_SPREAD],
      [AFFINE_FLAT, 'depth', STARTS, STARTS.depth],
      // The kind it has: nothing changes.
      [AFFINE_FLAT, 'affine', STARTS, AFFINE],
      [FLAT, 'affine', STARTS, undefined],
    ];
    for (const [render, kind, starts, spread] of cases) {
      expect(
        spreadOf(await poseWith(session, render, { verb: 'spread-kind', kind }, starts)),
        `${kind}`
      ).toEqual(spread);
    }
    expect(DEFAULT_AFFINE_SPREAD).toEqual({
      kind: 'affine',
      amount: 0.03,
      keep: 'top',
      skew: 1,
      axisDeg: 81,
    });
  });

  it('sets each value within its range, only on a spread of its kind, and never turns one on', async () => {
    const { session } = sessionWith();
    const document = cpDocument();
    const cases: Array<[LinkedPoseRequest, DiagramCpRender, unknown]> = [
      [{ verb: 'spread-amount', amount: 0.123456 }, SPREAD_FLAT, { ...SPREAD, amount: 0.1235 }],
      [{ verb: 'spread-amount', amount: 0.9 }, SPREAD_FLAT, { ...SPREAD, amount: 0.2 }],
      [{ verb: 'spread-amount', amount: 0 }, SPREAD_FLAT, { ...SPREAD, amount: 0.005 }],
      [{ verb: 'spread-direction', toward: 'left' }, SPREAD_FLAT, { ...SPREAD, toward: 'left' }],
      [{ verb: 'spread-amount', amount: 0.9 }, AFFINE_FLAT, { ...AFFINE, amount: 0.25 }],
      [{ verb: 'spread-keep', keep: 'top' }, AFFINE_FLAT, { ...AFFINE, keep: 'top' }],
      [{ verb: 'spread-skew', skew: 0.333 }, AFFINE_FLAT, { ...AFFINE, skew: 0.33 }],
      [{ verb: 'spread-skew', skew: 2 }, AFFINE_FLAT, { ...AFFINE, skew: 1 }],
      [{ verb: 'spread-axis', axisDeg: 181.2 }, AFFINE_FLAT, { ...AFFINE, axisDeg: 1 }],
      // A value for the other kind leaves it as it is.
      [{ verb: 'spread-direction', toward: 'left' }, AFFINE_FLAT, AFFINE],
      [{ verb: 'spread-skew', skew: 0.5 }, SPREAD_FLAT, SPREAD],
      [{ verb: 'spread-axis', axisDeg: 45 }, SPREAD_FLAT, SPREAD],
      [{ verb: 'spread-keep', keep: 'top' }, SPREAD_FLAT, SPREAD],
      // None turns a spread on.
      [{ verb: 'spread-amount', amount: 0.1 }, FLAT, undefined],
      [{ verb: 'spread-direction', toward: 'left' }, FLAT, undefined],
      [{ verb: 'spread-skew', skew: 0.5 }, FLAT, undefined],
    ];
    for (const [request, render, spread] of cases) {
      const result = await pose(session, render, request, document);
      expect(spreadOf(result), JSON.stringify(request)).toEqual(spread ?? undefined);
    }
  });

  it('spreads and turns the held fold again with no call to the kernel; another side reads it again', async () => {
    const { session, runtime } = sessionWith();
    const document = cpDocument();
    await pose(session, SPREAD_FLAT, { verb: 'show-folded' }, document);
    const reads = () => [
      vi.mocked(runtime.paperScene).mock.calls.length,
      vi.mocked(runtime.renderSnapshot).mock.calls.length,
    ];
    const read = reads();
    await pose(session, SPREAD_FLAT, { verb: 'spread-amount', amount: 0.15 }, document);
    await pose(session, SPREAD_FLAT, { verb: 'spread-direction', toward: 'up' }, document);
    await pose(session, SPREAD_FLAT, { verb: 'spread-layers' }, document);
    await pose(session, FLAT, { verb: 'spread-layers' }, document);
    await pose(session, SPREAD_FLAT, { verb: 'rotate-right' }, document);
    expect(reads()).toEqual(read);
    await pose(session, SPREAD_FLAT, { verb: 'turn-over' }, document);
    expect(reads()).toEqual([read[0]! + 1, read[1]! + 1]);
    expect(runtime.fold).toHaveBeenCalledOnce();
  });

  it('draws the held fold now for a preview, and nothing for another side, layer order, pattern or held face', async () => {
    const { session } = sessionWith();
    const document = cpDocument();
    const held = { document, startingFace: 1, side: 'front' as const, foldCase: 1 };
    expect(session.heldFlatPicture(held, 0, SPREAD)).toBeNull();
    await pose(session, SPREAD_FLAT, { verb: 'show-folded' }, document);
    expect(session.heldFlatPicture(held, 30, SPREAD)).toMatchObject({
      kind: 'picture',
      picture: { kind: 'scene' },
    });
    expect(session.heldFlatPicture({ ...held, side: 'back' }, 30, SPREAD)).toBeNull();
    expect(session.heldFlatPicture({ ...held, foldCase: 2 }, 30, SPREAD)).toBeNull();
    expect(session.heldFlatPicture({ ...held, document: cpDocument() }, 30, SPREAD)).toBeNull();
    // Held by another face, it is another fold (`stepHold.ts`).
    expect(session.heldFlatPicture({ ...held, startingFace: 2 }, 30, SPREAD)).toBeNull();
    session.dispose();
    expect(session.heldFlatPicture(held, 30, SPREAD)).toBeNull();
  });

  it('draws a preview without the faces on the paper a committed flat capture keeps', async () => {
    const { session } = sessionWith(
      fakeCaptureRuntime({ paperScene: vi.fn(async () => halfFoldOnSheetKernelScene()) })
    );
    const document = cpDocument();
    const committed = await pose(session, SPREAD_FLAT, { verb: 'show-folded' }, document);
    if (
      committed.status !== 'posed' ||
      committed.picture.kind !== 'picture' ||
      committed.picture.picture.kind !== 'scene'
    ) {
      throw new Error('expected a scene');
    }
    expect(committed.picture.picture.paperFaces).toEqual(expect.any(String));
    const preview = session.heldFlatPicture(
      { document, startingFace: 1, side: 'front', foldCase: 1 },
      30,
      SPREAD
    );
    expect(preview).toMatchObject({ kind: 'picture', picture: { kind: 'scene' } });
    expect(
      preview?.kind === 'picture' && preview.picture.kind === 'scene' && preview.picture.paperFaces
    ).toBeUndefined();
  });

  it('remembers it while the pattern is shown, and folds back to it (D19)', async () => {
    const { session } = sessionWith();
    const document = cpDocument();
    const folded = await pose(session, CP, { verb: 'show-folded' }, document, {
      folded: SPREAD_FLAT,
    });
    expect(folded).toMatchObject({ render: SPREAD_FLAT });
    expect(facesOf(folded).sort()).toEqual([0, 1]);
  });
});

describe('equal opening in Perspective 3D (implementation-plans/spread-equal-opening.md)', () => {
  const camera = { yaw: 0.3, pitch: -0.4, zoom: 1 };
  const PERSPECTIVE = { kind: 'perspective' as const, camera, orderSide: 'front' as const };
  const DIAGRAM_SHOWN: DiagramCpRender = { ...FLAT, spread: DEFAULT_CONNECTED_SPREAD };
  const SAVED: DiagramCpRender = { ...DIAGRAM_SHOWN, presentation: PERSPECTIVE };
  const renderOf = (result: Awaited<ReturnType<typeof pose>>) =>
    result.status === 'posed' ? result.render : null;
  const spreadOf = (result: Awaited<ReturnType<typeof pose>>) =>
    result.status === 'posed' && result.render.mode === 'folded-flat' ? result.render.spread : null;
  /** Drawn spread, not a failed spread drawn flat (which would also drop the presentation). */
  const spreadDrawn = (result: Awaited<ReturnType<typeof pose>>) =>
    result.status === 'posed' && !capturedSpreadFailed(result.picture);

  it('draws a spread shown in Perspective 3D for the first time by version 2, keeping its amount', async () => {
    const { session } = sessionWith();
    const entered = await pose(session, DIAGRAM_SHOWN, {
      verb: 'spread-presentation',
      kind: 'perspective',
    });
    expect(spreadDrawn(entered)).toBe(true);
    expect(renderOf(entered)).toMatchObject({
      presentation: { kind: 'perspective' },
      spread: { ...DEFAULT_CONNECTED_SPREAD, version: 2 },
    });
  });

  it('keeps a picture saved in Perspective 3D by version 1, and there, through every other pose', async () => {
    const { session } = sessionWith();
    const requests: LinkedPoseRequest[] = [
      { verb: 'orbit', camera: { yaw: 1, pitch: -1, zoom: 1 } },
      { verb: 'spread-amount', amount: 0.5 },
      { verb: 'spread-reveal', reveal: [0.1, 0.2] },
      { verb: 'spread-presentation', kind: 'perspective' },
      { verb: 'turn-over' },
      { verb: 'reset' },
      { verb: 'rotate-right' },
      { verb: 'upright' },
      { verb: 'show-folded' },
    ];
    for (const request of requests) {
      const result = await pose(session, SAVED, request);
      expect(spreadDrawn(result), request.verb).toBe(true);
      expect(renderOf(result), request.verb).toMatchObject({
        presentation: { kind: 'perspective' },
        spread: { kind: 'connected', version: 1 },
      });
    }
  });

  it('brings a picture saved there back from Diagram at version 1: switching is reversible', async () => {
    const { session } = sessionWith();
    const inDiagram = renderOf(
      await pose(session, SAVED, { verb: 'spread-presentation', kind: 'diagram' })
    )!;
    expect(inDiagram).toMatchObject({
      presentation: { kind: 'diagram', camera },
      spread: DEFAULT_CONNECTED_SPREAD,
    });
    expect(
      renderOf(await pose(session, inDiagram, { verb: 'spread-presentation', kind: 'perspective' }))
    ).toEqual(SAVED);
    // One drawn by version 2 comes back by version 2.
    const shown: DiagramCpRender = {
      ...SAVED,
      spread: { ...DEFAULT_CONNECTED_SPREAD, version: 2 },
    };
    const away = renderOf(
      await pose(session, shown, { verb: 'spread-presentation', kind: 'diagram' })
    )!;
    expect(
      renderOf(await pose(session, away, { verb: 'spread-presentation', kind: 'perspective' }))
    ).toEqual(shown);
  });

  it('writes no presentation when Diagram is asked of a pose never shown in Perspective 3D', async () => {
    const { session } = sessionWith();
    expect(
      renderOf(await pose(session, DIAGRAM_SHOWN, { verb: 'spread-presentation', kind: 'diagram' }))
    ).toEqual(DIAGRAM_SHOWN);
  });

  it('keeps Perspective 3D and version 1 through a layer order the dialog applied', async () => {
    const { session } = sessionWith();
    await pose(session, SAVED, { verb: 'show-folded' });
    const { source, frame } = await session.heldFlatSource();
    const flatSaved = SAVED as Extract<DiagramCpRender, { mode: 'folded-flat' }>;
    const applied = await pose(session, SAVED, {
      verb: 'layer-order',
      applied: dialogApplied(source),
      frame,
      render: flatSaved,
    });
    expect(renderOf(applied)).toMatchObject({
      presentation: PERSPECTIVE,
      spread: { kind: 'connected', version: 1 },
    });
  });

  it('puts a Default spread back to version 1 when Reset leaves it no presentation', async () => {
    const { session } = sessionWith();
    const away: DiagramCpRender = {
      ...FLAT,
      rotationDeg: 90,
      spread: { ...DEFAULT_CONNECTED_SPREAD, version: 2 },
      presentation: { ...PERSPECTIVE, kind: 'diagram' },
    };
    expect(renderOf(await pose(session, away, { verb: 'reset' }))).toEqual({
      mode: 'folded-flat',
      side: 'front',
      rotationDeg: 0,
      foldCase: 1,
      spread: DEFAULT_CONNECTED_SPREAD,
    });
  });

  it('starts a Default spread at the shared scale in both presentations', async () => {
    const { session } = sessionWith();
    const affineThere: DiagramCpRender = {
      ...FLAT,
      spread: DEFAULT_AFFINE_SPREAD,
      presentation: PERSPECTIVE,
    };
    expect(
      spreadOf(await pose(session, affineThere, { verb: 'spread-kind', kind: 'connected' }))
    ).toEqual({ ...DEFAULT_CONNECTED_SPREAD, version: 3 });
    const offThere: DiagramCpRender = { ...FLAT, presentation: PERSPECTIVE };
    expect(spreadOf(await pose(session, offThere, { verb: 'spread-layers' }))).toEqual({
      ...DEFAULT_CONNECTED_SPREAD,
      version: 3,
    });
    expect(spreadOf(await pose(session, FLAT, { verb: 'spread-layers' }))).toEqual({
      ...DEFAULT_CONNECTED_SPREAD,
      version: 3,
    });
    expect(
      spreadOf(
        await pose(
          session,
          { ...FLAT, spread: DEFAULT_AFFINE_SPREAD },
          { verb: 'spread-kind', kind: 'connected' }
        )
      )
    ).toEqual({ ...DEFAULT_CONNECTED_SPREAD, version: 3 });
  });

  it('restarts a spread under a Diagram kept from Perspective 3D at the shared scale', async () => {
    const { session } = sessionWith();
    const shown: DiagramCpRender = {
      ...SAVED,
      spread: { ...DEFAULT_CONNECTED_SPREAD, version: 2 },
    };
    const away = renderOf(
      await pose(session, shown, { verb: 'spread-presentation', kind: 'diagram' })
    )!;
    // Spread Layers turned off and on; Default chosen again after another kind.
    const off = renderOf(await pose(session, away, { verb: 'spread-layers' }))!;
    const turnedOn = renderOf(await pose(session, off, { verb: 'spread-layers' }))!;
    const affine = renderOf(await pose(session, away, { verb: 'spread-kind', kind: 'affine' }))!;
    const chosen = renderOf(
      await pose(session, affine, { verb: 'spread-kind', kind: 'connected' })
    )!;
    for (const [name, restarted] of [
      ['spread-layers', turnedOn],
      ['spread-kind', chosen],
    ] as const) {
      expect(restarted, name).toMatchObject({
        presentation: { kind: 'diagram', camera },
        spread: { ...DEFAULT_CONNECTED_SPREAD, version: 3 },
      });
      const back = await pose(session, restarted, {
        verb: 'spread-presentation',
        kind: 'perspective',
      });
      expect(spreadDrawn(back), name).toBe(true);
      expect(renderOf(back), name).toEqual({ ...restarted, presentation: PERSPECTIVE });
    }
  });

  it('updates a saved picture to version 3 at the amount it is given, still in Perspective 3D', async () => {
    const { session } = sessionWith();
    const updated = await pose(session, SAVED, { verb: 'spread-equal-opening', amount: 0.0185 });
    expect(spreadDrawn(updated)).toBe(true);
    expect(renderOf(updated)).toEqual({
      ...SAVED,
      spread: { ...DEFAULT_CONNECTED_SPREAD, version: 3, amount: 0.0185 },
    });
  });

  it('keeps the shared recipe through both presentation switches and a pose reset', async () => {
    const { session } = sessionWith();
    const spread = { ...DEFAULT_CONNECTED_SPREAD, version: 3 as const, amount: 0.72 };
    const entered = renderOf(
      await pose(session, { ...FLAT, spread }, { verb: 'spread-presentation', kind: 'perspective' })
    );
    if (!entered) throw new Error('Perspective pose unavailable');
    expect(entered).toMatchObject({ spread, presentation: { kind: 'perspective' } });
    const back = renderOf(
      await pose(session, entered, { verb: 'spread-presentation', kind: 'diagram' })
    );
    if (!back) throw new Error('Diagram pose unavailable');
    expect(back).toMatchObject({ spread, presentation: { kind: 'diagram' } });
    expect(renderOf(await pose(session, back, { verb: 'reset' }))).toMatchObject({ spread });
  });

  it('brings a remembered Perspective 3D pose back as it was saved, by its own version (D19)', async () => {
    const { session } = sessionWith();
    for (const version of [1, 2] as const) {
      const remembered: DiagramCpRender = {
        ...SAVED,
        spread: { ...DEFAULT_CONNECTED_SPREAD, version, amount: 0.3 },
      };
      const back = await pose(session, CP, { verb: 'show-folded' }, cpDocument(), {
        folded: remembered,
      });
      expect(spreadDrawn(back), `version ${version}`).toBe(true);
      expect(renderOf(back), `version ${version}`).toEqual(remembered);
    }
  });
});

describe('posing a 3D fold', () => {
  const THREE_D: DiagramCpRender = {
    mode: 'folded-3d',
    camera: DEFAULT_FOLDED_3D_CAMERA,
    side: 'front',
  };
  const partial = () =>
    cpDocument(undefined, (cp, id) => (id === 8 ? { ...cp, fold_magnitude: 90 } : cp));

  it.each([1, 2] as const)(
    'restores a remembered spatial v%s, and creates v2 only on a fresh start or Update',
    async (version) => {
      folded3dStoredScene.folded3dFigureScene.mockReturnValue(sheetWithCrease());
      const { session } = sessionWith(fakeCaptureRuntime({ fold3d: vi.fn(async () => placed) }));
      const spread = { kind: 'spatial' as const, version, amount: 0.5 };
      const saved: DiagramCpRender = { ...THREE_D, spread };
      const document = partial();
      expect(
        await pose(session, CP, { verb: 'show-folded' }, document, { folded: saved })
      ).toMatchObject({ render: saved });
      expect(await pose(session, saved, { verb: 'reset' }, document)).toMatchObject({
        render: { spread },
      });
      expect(await pose(session, THREE_D, { verb: 'spread-layers' }, document)).toMatchObject({
        render: { spread: { kind: 'spatial', version: 2, amount: 1 } },
      });
      if (version === 1) {
        expect(
          await pose(session, saved, { verb: 'spread-equal-opening', amount: 1.5 }, document)
        ).toMatchObject({
          render: { spread: { kind: 'spatial', version: 2, amount: 1.5 } },
        });
      }
    }
  );

  it('looks from the other side, and from where the view rests, on one fold', async () => {
    folded3dStoredScene.folded3dFigureScene.mockReturnValue(sheetWithCrease());
    const runtime = fakeCaptureRuntime({ fold3d: vi.fn(async () => placed) });
    const { session } = sessionWith(runtime);
    const document = partial();
    const over = await pose(session, THREE_D, { verb: 'turn-over' }, document);
    expect(over).toMatchObject({
      render: { side: 'back', camera: antipodalCamera(DEFAULT_FOLDED_3D_CAMERA) },
    });
    expect(over.status === 'posed' && over.spatial?.handle).toBe(11);
    const camera = { yaw: 1, pitch: -0.5, zoom: 1.5 };
    expect(await pose(session, THREE_D, { verb: 'orbit', camera }, document)).toMatchObject({
      render: { camera },
    });
    expect(runtime.fold3d).toHaveBeenCalledOnce();
  });

  it('hands back the 3D folder’s refusal', async () => {
    const refusal = { code: 'self_intersection' } as never;
    const runtime = fakeCaptureRuntime({
      fold3d: vi.fn(async () => ({ status: 'refused' as const, refusal })),
    });
    const { session } = sessionWith(runtime);
    expect(await pose(session, THREE_D, { verb: 'turn-over' }, partial())).toEqual({
      status: 'refused',
      refusal,
    });
  });

  // Creases a 3D Send to Edit landed (fold-3d-folds plan, Phase 3): Pose's held fold is drawn in the order Fold
  // sent, as a one-shot capture's is, and never searched.
  it('holds creases Fold sent an order with folded in that order, and searches those it sent none with', async () => {
    folded3dStoredScene.folded3dFigureScene.mockReturnValue(sheetWithCrease());
    const order: OristudioCpFold3dGivenOrder = {
      faces: [
        [25, 75],
        [75, 25],
      ],
      orders: [[0, 1, 1]],
    };
    const lookup = vi.fn((lineIds: readonly number[]) => (lineIds.length > 0 ? order : null));
    const givenOrder = vi.fn(() => lookup);
    const runtime = fakeCaptureRuntime({
      fold3d: vi.fn(async () => placed),
      fold3dWithOrder: vi.fn(async () => placed),
    });
    const { session } = sessionWith(runtime, { givenOrder });
    const document = partial();
    expect(await pose(session, THREE_D, { verb: 'turn-over' }, document)).toMatchObject({
      status: 'posed',
    });
    expect(givenOrder).toHaveBeenCalledWith(document);
    expect(lookup).toHaveBeenCalledWith(LEFT_FOLD_LINE_IDS);
    expect(runtime.fold3dWithOrder).toHaveBeenCalledOnce();
    expect(vi.mocked(runtime.fold3dWithOrder!).mock.calls[0]!.slice(0, 2)).toEqual([
      LEFT_FOLD_LINE_IDS,
      order,
    ]);
    expect(runtime.fold3d).not.toHaveBeenCalled();

    // No order for them: Edit's search, as before.
    const searched = fakeCaptureRuntime({
      fold3d: vi.fn(async () => placed),
      fold3dWithOrder: vi.fn(async () => placed),
    });
    const none = sessionWith(searched, { givenOrder: () => () => null });
    expect(await pose(none.session, THREE_D, { verb: 'turn-over' }, partial())).toMatchObject({
      status: 'posed',
    });
    expect(searched.fold3d).toHaveBeenCalledOnce();
    expect(searched.fold3dWithOrder).not.toHaveBeenCalled();
  });

  // Held faces: the order Fold sent is drawn from the face the step holds, as its search would be.
  it('holds them by the face the step holds, and folds them again for another face', async () => {
    const order: OristudioCpFold3dGivenOrder = {
      faces: [
        [25, 75],
        [75, 25],
      ],
      orders: [[0, 1, 1]],
    };
    const runtime = fakeCaptureRuntime({
      fold3d: vi.fn(async () => placed),
      fold3dWithOrder: vi.fn(async () => placed),
    });
    const { session } = sessionWith(runtime, { givenOrder: () => () => order });
    const document = partial();
    expect(await session.spatial(document, LEFT_FOLD_LINE_IDS, 3)).toMatchObject({
      kind: 'spatial',
      face: 3,
    });
    expect(await session.spatial(document, LEFT_FOLD_LINE_IDS, 3)).toMatchObject({
      kind: 'spatial',
      face: 3,
    });
    expect(runtime.fold3dWithOrder).toHaveBeenCalledOnce();
    expect(vi.mocked(runtime.fold3dWithOrder!).mock.calls[0]![3]).toBe(3);
    expect(await session.spatial(document, LEFT_FOLD_LINE_IDS, 2)).toMatchObject({
      kind: 'spatial',
      face: 2,
    });
    expect(vi.mocked(runtime.fold3dWithOrder!).mock.calls[1]![3]).toBe(2);
    expect(runtime.fold3d).not.toHaveBeenCalled();
  });
});

describe('a session let go while it folds', () => {
  // The detail closed while a fold searched: the fold landed into a session
  // nothing referenced, was retained, and was never freed.
  it('frees a fold that lands after it was disposed, and says the verb is over', async () => {
    let land: () => void = () => {};
    const runtime = fakeCaptureRuntime();
    const fold = runtime.fold;
    runtime.fold = vi.fn(async (...args: Parameters<typeof fold>) => {
      await new Promise<void>((resolve) => (land = resolve));
      return fold(...args);
    }) as typeof fold;
    const { session, held } = sessionWith(runtime);
    const posing = pose(session, FLAT, { verb: 'turn-over' });
    await vi.waitFor(() => expect(runtime.fold).toHaveBeenCalled());
    session.dispose();
    land();
    await expect(posing).rejects.toBeInstanceOf(CaptureSessionClosedError);
    expect(held.get(7)).toBe(0);
    // And it can fold again.
    land = () => {};
    const again = pose(session, FLAT, { verb: 'turn-over' });
    await vi.waitFor(() => expect(runtime.fold).toHaveBeenCalledTimes(2));
    land();
    await again;
    expect(held.get(7)).toBe(1);
  });

  it('frees a 3D fold that lands after it was disposed', async () => {
    let land: () => void = () => {};
    const runtime = fakeCaptureRuntime({
      fold3d: vi.fn(async () => {
        await new Promise<void>((resolve) => (land = resolve));
        return placed;
      }),
    });
    const { session, held } = sessionWith(runtime);
    const partial = cpDocument(undefined, (cp, id) =>
      id === 8 ? { ...cp, fold_magnitude: 90 } : cp
    );
    const folding = session.spatial(partial, LEFT_FOLD_LINE_IDS, 1);
    await vi.waitFor(() => expect(runtime.fold3d).toHaveBeenCalled());
    session.dispose();
    land();
    await expect(folding).rejects.toBeInstanceOf(CaptureSessionClosedError);
    expect(held.get(placed.handle)).toBe(0);
  });

  it('frees a fold in a record’s order whose restore answers after it was disposed (H7)', async () => {
    const { session, held, runtime } = sessionWith();
    let answer: (resolution: LayerOrderResolution) => void = () => {};
    const resolve = vi.fn(
      (_source: LayerOrderSource) => new Promise<LayerOrderResolution>((done) => (answer = done))
    );
    const order = stepLayerOrderOf(stepLayerOrderJson())!;
    const folding = session.flat(cpDocument(), creasesOf().foldLineIds, 1, 'front', 1, 0, {
      order,
      resolve,
    });
    await vi.waitFor(() => expect(resolve).toHaveBeenCalled());
    // The detail closes while the host engine restores; then the order comes back and is folded.
    session.dispose();
    answer(
      fakeLayerOrderResolutions.applied(STEP_LAYER_ORDER_IN_SOURCE, resolve.mock.calls[0]![0])
    );
    await expect(folding).rejects.toBeInstanceOf(CaptureSessionClosedError);
    expect(runtime.foldWithOrder).toHaveBeenCalledOnce();
    // The new figure is let go as it lands: held for nothing.
    expect(held.get(ORDERED_HANDLE)).toBe(0);
  });

  it('frees a fold in the dialog’s order that lands after it was disposed, and keeps nothing (H8)', async () => {
    let land: () => void = () => {};
    const runtime = fakeCaptureRuntime();
    const foldWithOrder = runtime.foldWithOrder!;
    runtime.foldWithOrder = vi.fn(async (...args: Parameters<typeof foldWithOrder>) => {
      await new Promise<void>((resolve) => (land = resolve));
      return foldWithOrder(...args);
    });
    const { session, held } = sessionWith(runtime);
    await pose(session, FLAT, { verb: 'show-folded' });
    const { source, frame } = await session.heldFlatSource();
    const posing = pose(session, FLAT, {
      verb: 'layer-order',
      applied: dialogApplied(source),
      frame,
      render: FLAT_POSE,
    });
    await vi.waitFor(() => expect(runtime.foldWithOrder).toHaveBeenCalled());
    session.dispose();
    land();
    await expect(posing).rejects.toBeInstanceOf(CaptureSessionClosedError);
    expect(held.get(7)).toBe(0);
    expect(held.get(ORDERED_HANDLE)).toBe(0);
  });

  it('says a restore that came back kept, after it was disposed, is over: nothing to keep', async () => {
    const { session, runtime } = sessionWith();
    let answer: (resolution: LayerOrderResolution) => void = () => {};
    const resolve = vi.fn(
      (_source: LayerOrderSource) => new Promise<LayerOrderResolution>((done) => (answer = done))
    );
    const order = stepLayerOrderOf(stepLayerOrderJson())!;
    const folding = session.flat(cpDocument(), creasesOf().foldLineIds, 1, 'front', 1, 0, {
      order,
      resolve,
    });
    await vi.waitFor(() => expect(resolve).toHaveBeenCalled());
    session.dispose();
    answer(fakeLayerOrderResolutions.kept('clash', STEP_LAYER_ORDER_IN_SOURCE));
    await expect(folding).rejects.toBeInstanceOf(CaptureSessionClosedError);
    expect(runtime.foldWithOrder).not.toHaveBeenCalled();
  });
});

/** {@link FLAT}, as a flat pose. */
const FLAT_POSE = { mode: 'folded-flat', side: 'front', rotationDeg: 30, foldCase: 1 } as const;

/** What the Layer order dialog hands back for {@link STEP_LAYER_ORDER} on `source`: its record, one relation. */
function dialogApplied(
  source: LayerOrderSource,
  relations = Uint32Array.of(0, 1)
): LayerOrderApplied {
  return { record: STEP_LAYER_ORDER_IN_SOURCE, relations, source };
}

describe('the order the Layer order dialog applied, posed (H8)', () => {
  const restored = (
    resolve = vi.fn(async (source: LayerOrderSource) =>
      fakeLayerOrderResolutions.applied(STEP_LAYER_ORDER_IN_SOURCE, source)
    )
  ) => ({
    order: stepLayerOrderOf(stepLayerOrderJson())!,
    resolve,
  });

  it('reads the held fold’s source and paper for the dialog, with no fold of its own', async () => {
    const { session, runtime } = sessionWith();
    await pose(session, FLAT, { verb: 'show-folded' });
    vi.mocked(runtime.fold).mockClear();
    vi.mocked(runtime.paperScene).mockClear();
    const held = await session.heldFlatSource();
    expect(runtime.source).toHaveBeenCalledWith(7);
    expect(runtime.fold).not.toHaveBeenCalled();
    // Its paper as the pose read it for its picture: the fold as it stands.
    expect(runtime.paperScene).not.toHaveBeenCalled();
    expect(held.scene).toEqual(halfFoldKernelScene());
    expect(held.source).toMatchObject({
      segments: fakeFoldSource().segments,
      startingFaceId: 1,
      digest: 'fixture-digest',
    });
    // The step's paper frame: about the centre of the creases' box, (50, 50).
    expect(held.frame.toSource([0, 0])).toEqual({ x: 50, y: 50 });
  });

  it('replaces the held fold with a new one in that order, in the pose it had, held for the record it saves', async () => {
    const { session, runtime, held } = sessionWith();
    const document = cpDocument();
    const back = { mode: 'folded-flat', side: 'back', rotationDeg: 30, foldCase: 2 } as const;
    await pose(session, back, { verb: 'show-folded' }, document);
    const { source, frame } = await session.heldFlatSource();
    const result = await pose(
      session,
      back,
      { verb: 'layer-order', applied: dialogApplied(source), frame, render: back },
      document
    );
    if (result.status !== 'posed') throw new Error(`posed: ${result.status}`);
    // The pose stays; the order is the dialog's, in the step's paper frame.
    expect(result.render).toMatchObject({ mode: 'folded-flat', side: 'back', rotationDeg: 30 });
    expect(result.layerOrder).toMatchObject({ fresh: true });
    expect(result.layerOrder?.order.json).toBe(stepLayerOrderJson(STEP_LAYER_ORDER));
    // Folded as the dialog analysed it, on its side's model: a new figure, the old one let go.
    expect(runtime.foldWithOrder).toHaveBeenCalledWith(
      expect.objectContaining({ digest: 'fixture-digest' }),
      Uint32Array.of(0, 1),
      expect.objectContaining({ state: 'Back1' })
    );
    expect(held.get(7)).toBe(0);
    expect(held.get(ORDERED_HANDLE)).toBe(1);
    // Its picture is the new figure's.
    expect(vi.mocked(runtime.paperScene).mock.calls.at(-1)).toEqual([ORDERED_HANDLE]);
    // A verb in the record it saved draws from it: no restore, no fold.
    const again = restored();
    again.order = result.layerOrder!.order;
    await poseLinkedStep(
      session,
      {
        document,
        creases: creasesOf(document),
        startingFace: 1,
        render: result.render,
        style: DEFAULT_DIAGRAM_STYLE,
        layerOrder: again,
      },
      { verb: 'rotate-right' }
    );
    expect(again.resolve).not.toHaveBeenCalled();
    expect(runtime.foldWithOrder).toHaveBeenCalledOnce();
    expect(runtime.fold).toHaveBeenCalledOnce();
  });

  it('keeps the fold it holds, and draws nothing, when the kernel cannot draw the order (D3)', async () => {
    const runtime = fakeCaptureRuntime({
      foldWithOrder: vi.fn(async () => ({
        status: 'refused' as const,
        refusal: { code: 'digest_mismatch' } as never,
      })),
    });
    const { session, held } = sessionWith(runtime);
    const document = cpDocument();
    await pose(session, FLAT, { verb: 'show-folded' }, document);
    const { source, frame } = await session.heldFlatSource();
    expect(
      await pose(
        session,
        FLAT,
        { verb: 'layer-order', applied: dialogApplied(source), frame, render: FLAT_POSE },
        document
      )
    ).toEqual({ status: 'order-refused' });
    expect(held.get(7)).toBe(1);
    // The next verb draws from it as before.
    await pose(session, FLAT, { verb: 'rotate-right' }, document);
    expect(runtime.fold).toHaveBeenCalledOnce();
  });

  // Review… on a flagged step shown as its crease pattern (D14): its Apply folds it flat, in the pose it would show.
  it('draws the order in the flat pose the dialog was opened on, from a crease pattern too', async () => {
    const { session, runtime } = sessionWith();
    const document = cpDocument();
    const source = layerOrderSourceOf(fakeFoldSource(), captureModel(document, 'back'));
    const frame = { toSource: () => ({ x: 0, y: 0 }), fromSource: () => [0, 0] as const };
    const result = await pose(
      session,
      CP,
      {
        verb: 'layer-order',
        applied: dialogApplied(source),
        frame,
        render: { ...FLAT_POSE, side: 'back' },
      },
      document
    );
    expect(result).toMatchObject({
      status: 'posed',
      render: { mode: 'folded-flat', side: 'back', rotationDeg: 30 },
    });
    expect(runtime.fold).not.toHaveBeenCalled();
    expect(runtime.foldWithOrder).toHaveBeenCalledOnce();
  });

  it('takes no order onto creases that fold in 3D now', async () => {
    const { session, runtime } = sessionWith();
    const partial = cpDocument(undefined, (cp, id) =>
      id === 8 ? { ...cp, fold_magnitude: 90 } : cp
    );
    const source = layerOrderSourceOf(fakeFoldSource(), captureModel(partial, 'front'));
    const frame = { toSource: () => ({ x: 0, y: 0 }), fromSource: () => [0, 0] as const };
    expect(
      await pose(
        session,
        FLAT,
        { verb: 'layer-order', applied: dialogApplied(source), frame, render: FLAT_POSE },
        partial
      )
    ).toEqual({ status: 'order-refused' });
    expect(runtime.foldWithOrder).not.toHaveBeenCalled();
  });

  // The record goes into the session's key as a digest (`layerOrderDigestOf`): the same record, or the
  // record of what the fold showed, is the fold held; any other is another.
  it('keys its fold by the record’s digest: refolds for another record, not for its own or the one it showed', async () => {
    const { session, runtime, held } = sessionWith();
    const document = cpDocument();
    const lineIds = creasesOf(document).foldLineIds;
    const first = restored();
    const folded = await session.flat(document, lineIds, 1, 'front', 1, 0, first);
    const shown = folded.layerOrder!.order.json;
    expect(shown).not.toBe(stepLayerOrderJson());
    // Its own record, and the record of what it shows: the fold held.
    await session.flat(document, lineIds, 1, 'front', 1, 0, {
      ...first,
      order: stepLayerOrderOf(shown)!,
    });
    await session.flat(document, lineIds, 1, 'front', 1, 0, first);
    expect(first.resolve).toHaveBeenCalledOnce();
    expect(session.releaseUnlessIn(stepLayerOrderJson())).toBe(false);
    expect(session.releaseUnlessIn(shown)).toBe(false);
    expect(held.get(ORDERED_HANDLE)).toBe(1);
    // Another record is another fold.
    const other = restored();
    other.order = stepLayerOrderOf(
      stepLayerOrderJson({ ...STEP_LAYER_ORDER, constraints: [[1, 0, 1]] })
    )!;
    await session.flat(document, lineIds, 1, 'front', 1, 0, other);
    expect(other.resolve).toHaveBeenCalledOnce();
    // No record (an undo back past an Apply) lets a record's fold go; a plain one stays for none.
    expect(session.releaseUnlessIn(null)).toBe(true);
    expect(held.get(ORDERED_HANDLE)).toBe(0);
    await pose(session, FLAT, { verb: 'show-folded' }, document);
    expect(session.releaseUnlessIn(null)).toBe(false);
    expect(held.get(7)).toBe(1);
    expect(session.releaseUnlessIn(stepLayerOrderJson())).toBe(true);
    expect(held.get(7)).toBe(0);
    expect(runtime.fold).toHaveBeenCalled();
  });
});

describe('another step’s view, applied (Copy view from)', () => {
  const THREE_D: DiagramCpRender = {
    mode: 'folded-3d',
    camera: { yaw: 0.5, pitch: -0.5, zoom: 2 },
    side: 'front',
  };
  const partial = () =>
    cpDocument(undefined, (cp, id) => (id === 8 ? { ...cp, fold_magnitude: 90 } : cp));

  it('turns a crease pattern to the view’s turn and side, folding nothing', async () => {
    const { session, runtime } = sessionWith();
    const view: DiagramCpRender = { mode: 'crease-pattern', rotationDeg: 90, side: 'back' };
    expect(await pose(session, CP, { verb: 'apply-view', view })).toMatchObject({
      status: 'posed',
      render: view,
    });
    expect(runtime.fold).not.toHaveBeenCalled();
  });

  it('folds a flat fold once, on the view’s side and at its turn, in its own layer order', async () => {
    const { session, runtime } = sessionWith();
    const view: DiagramCpRender = {
      mode: 'folded-flat',
      side: 'back',
      rotationDeg: 120,
      foldCase: 4,
    };
    expect(await pose(session, FLAT, { verb: 'apply-view', view })).toMatchObject({
      status: 'posed',
      render: { mode: 'folded-flat', side: 'back', rotationDeg: 120, foldCase: 1 },
    });
    // Folded on the view's side, as a fold opened there is.
    expect(runtime.fold).toHaveBeenCalledOnce();
    expect(vi.mocked(runtime.fold).mock.calls[0]).toContainEqual(
      expect.objectContaining({ state: 'Back1' })
    );
  });

  it('turns over the flat fold it holds for a view on the other side, folding it once', async () => {
    const { session, runtime } = sessionWith();
    const document = cpDocument();
    await pose(session, FLAT, { verb: 'show-folded' }, document);
    const view: DiagramCpRender = { ...FLAT, side: 'back', rotationDeg: 300 };
    expect(await pose(session, FLAT, { verb: 'apply-view', view }, document)).toMatchObject({
      render: { side: 'back', rotationDeg: 300 },
    });
    expect(runtime.fold).toHaveBeenCalledOnce();
    expect(vi.mocked(runtime.setModel).mock.calls.at(-1)![1]).toMatchObject({ state: 'Back1' });
  });

  it('looks at a 3D fold from the view’s direction, at its own zoom', async () => {
    folded3dStoredScene.folded3dFigureScene.mockReturnValue(sheetWithCrease());
    const runtime = fakeCaptureRuntime({ fold3d: vi.fn(async () => placed) });
    const { session } = sessionWith(runtime);
    const view: DiagramCpRender = {
      mode: 'folded-3d',
      camera: { yaw: 2, pitch: 0.25, zoom: 5 },
      side: 'back',
    };
    expect(await pose(session, THREE_D, { verb: 'apply-view', view }, partial())).toMatchObject({
      status: 'posed',
      render: { mode: 'folded-3d', camera: { yaw: 2, pitch: 0.25, zoom: 2 }, side: 'front' },
    });
    expect(runtime.fold3d).toHaveBeenCalledOnce();
  });

  it('draws a flat fold with the view’s spread, on or off, in its own layer order', async () => {
    const { session, runtime } = sessionWith();
    const document = cpDocument();
    const depth = { kind: 'depth' as const, amount: 0.08, toward: 'down-right' as const };
    const affine = {
      kind: 'affine' as const,
      amount: 0.06,
      keep: 'bottom' as const,
      skew: 0.7,
      axisDeg: 120,
    };
    const view: DiagramCpRender = { ...FLAT, rotationDeg: 120, foldCase: 4, spread: affine };
    expect(
      await pose(session, { ...FLAT, spread: depth }, { verb: 'apply-view', view }, document)
    ).toMatchObject({
      status: 'posed',
      render: { mode: 'folded-flat', rotationDeg: 120, foldCase: 1, spread: affine },
    });
    const { spread: _spread, ...unspread } = view;
    const off = await pose(
      session,
      { ...FLAT, spread: depth },
      { verb: 'apply-view', view: unspread },
      document
    );
    expect(off).toMatchObject({ status: 'posed', render: { rotationDeg: 120 } });
    expect(off.status === 'posed' && off.render).not.toHaveProperty('spread');
    // The fold held once: a spread is drawn again from it, with no call to the kernel.
    expect(runtime.fold).toHaveBeenCalledOnce();
  });

  it('draws a 3D fold with the view’s spread, or none', async () => {
    folded3dStoredScene.folded3dFigureScene.mockReturnValue(sheetWithCrease());
    const runtime = fakeCaptureRuntime({ fold3d: vi.fn(async () => placed) });
    const { session } = sessionWith(runtime);
    const document = partial();
    const spread = { kind: 'spatial' as const, version: 1 as const, amount: 1.25 };
    const view: DiagramCpRender = {
      mode: 'folded-3d',
      camera: { yaw: 2, pitch: 0.25, zoom: 5 },
      side: 'back',
      spread,
    };
    expect(await pose(session, THREE_D, { verb: 'apply-view', view }, document)).toMatchObject({
      status: 'posed',
      render: { camera: { yaw: 2, pitch: 0.25, zoom: 2 }, side: 'front', spread },
    });
    expect(folded3dStoredScene.folded3dFigureScene.mock.calls.at(-1)![0]).toMatchObject({
      spread,
    });
    const { spread: _spread, ...unspread } = view;
    const off = await pose(
      session,
      { ...THREE_D, spread },
      { verb: 'apply-view', view: unspread },
      document
    );
    expect(off.status === 'posed' && off.render).not.toHaveProperty('spread');
    expect(folded3dStoredScene.folded3dFigureScene.mock.calls.at(-1)![0].spread).toBeUndefined();
    expect(runtime.fold3d).toHaveBeenCalledOnce();
  });

  it('spreads a 3D fold that passes through itself, and never says its layers have no order', async () => {
    folded3dStoredScene.folded3dFigureScene.mockReturnValue(sheetWithCrease());
    const crossing = {
      ...placed,
      snapshot: { verdict: { verdict: 'transversal_crossing', crossings: 1 } } as never,
    };
    const runtime = fakeCaptureRuntime({ fold3d: vi.fn(async () => crossing) });
    const { session } = sessionWith(runtime);
    const spread = { kind: 'spatial' as const, version: 1 as const, amount: 1 };
    const view: DiagramCpRender = {
      mode: 'folded-3d',
      camera: { yaw: 2, pitch: 0.25, zoom: 5 },
      side: 'front',
      spread,
    };
    expect(await pose(session, THREE_D, { verb: 'apply-view', view }, partial())).toMatchObject({
      status: 'posed',
      render: { spread },
      noLayerOrder: false,
    });
  });

  it('takes the view alone onto a 3D fold with no layer order, which has no layers to spread', async () => {
    folded3dStoredScene.folded3dFigureScene.mockReturnValue(sheetWithCrease());
    const unordered = { ...placed, snapshot: { verdict: { verdict: 'no_layer_order' } } as never };
    const runtime = fakeCaptureRuntime({ fold3d: vi.fn(async () => unordered) });
    const { session } = sessionWith(runtime);
    const view: DiagramCpRender = {
      mode: 'folded-3d',
      camera: { yaw: 2, pitch: 0.25, zoom: 5 },
      side: 'front',
      spread: { kind: 'spatial', version: 1, amount: 1 },
    };
    const posed = await pose(session, THREE_D, { verb: 'apply-view', view }, partial());
    expect(posed).toMatchObject({
      status: 'posed',
      render: { camera: { yaw: 2, pitch: 0.25, zoom: 2 } },
      noLayerOrder: true,
    });
    expect(posed.status === 'posed' && posed.render).not.toHaveProperty('spread');
    // Held once: the view alone is drawn from the same fold.
    expect(runtime.fold3d).toHaveBeenCalledOnce();
  });

  it('refuses a view the step cannot take as it is now, and folds nothing', async () => {
    const { session, runtime } = sessionWith();
    const refused = { status: 'view-refused' };
    // Shown another way than the view.
    expect(await pose(session, CP, { verb: 'apply-view', view: FLAT })).toEqual(refused);
    expect(await pose(session, FLAT, { verb: 'apply-view', view: THREE_D })).toEqual(refused);
    // Presented in Perspective, whose view is its camera's.
    const perspective = {
      ...FLAT,
      spread: DEFAULT_LAYER_SPREAD,
      presentation: {
        kind: 'perspective',
        camera: DEFAULT_FOLDED_3D_CAMERA,
        orderSide: 'front',
      },
    } as DiagramCpRender;
    expect(await pose(session, perspective, { verb: 'apply-view', view: FLAT })).toEqual(refused);
    // Its creases fold in 3D now, since it was posed flat.
    expect(await pose(session, FLAT, { verb: 'apply-view', view: FLAT }, partial())).toEqual(
      refused
    );
    expect(runtime.fold).not.toHaveBeenCalled();
    expect(runtime.fold3d).not.toHaveBeenCalled();
  });
});
