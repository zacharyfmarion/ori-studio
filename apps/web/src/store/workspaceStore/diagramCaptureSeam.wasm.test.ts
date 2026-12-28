import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { heldSpotFor, type HeldSpotEntry } from '../../cp-workspace/held/heldSpots';
import { shownOrderRecord } from '../../cp-workspace/held/heldOrder';
import { regionReferenceFor } from '../../cp-workspace/regions/regionReference';
import { sheetRegions } from '../../cp-workspace/sheets/cpSheetRegions';
import { FIXTURES, wasmAvailable } from '../../cp-workspace/sheets/sheetsWasmTestSupport';
import { decodeCpGeometryToSnapshot } from '../../engine/oristudioCpGeometry';
import type {
  OristudioCpDocumentSnapshot,
  OristudioCpFold3dGivenOrder,
  OristudioCpFoldedFigureEntry,
  OristudioCpFoldedPaperScene,
} from '../../engine/oristudioCpTypes';
import { chooseStepCreases } from '../../diagram/capture/captureCreases';
import { captureModel, captureStep } from '../../diagram/capture/captureFolded';
import { figuresGivenOrder } from '../../diagram/capture/captureGivenOrder';
import { loadCpDocument, type LoadedCpDocument } from '../../diagram/capture/loadedCpDocument';
import { followSheetHold, NEW_LINK_HOLD } from '../../diagram/capture/stepHold';
import {
  DEFAULT_DIAGRAM_STYLE,
  DEFAULT_LAYER_SPREAD,
  type DiagramCpRender,
  type DiagramCpScope,
} from '../../diagram/document/diagramDocument';
import { stepsIn } from '../../diagram/document/diagramSteps.fixtures';
import { degreesToFoldMagnitude } from '../../lib/foldAngle';
import type { Point } from '../../lib/geometry';
import {
  encodeLayerOrderRecord,
  type LayerOrderRecord,
} from '../../lib/layerOrder/layerOrderRecord';
import type { LayerOrderSource } from '../../lib/layerOrder/layerOrderRequest';
import { createStarterOristudioCpDocument } from '../../lib/oristudioCpStarterDocument';
import type { OristudioCpWorkerApi } from '../../workers/oristudioCpWorkerApi';
import { restoreOristudioCpDocument } from './oristudioCpRuntime';
import { useWorkspaceStore } from './store';

/**
 * What the store hands a linked step's capture, with the real kernels: each
 * picture is taken twice, once through the store from the pattern open in Edit
 * and once with `captureStep` on a second handle of the same pattern given
 * everything by name, and the two are one, byte for byte. So a paper, a held
 * spot or a given layer order the store stopped passing shows as another
 * picture. No picture is kept here to compare with.
 *
 * Skipped when either bridge has not been built.
 */
const FOLD_WASM = resolve(
  process.cwd(),
  'src/generated/oristudio-fold-wasm/oristudio_fold_wasm_bg.wasm'
);
const available = wasmAvailable && existsSync(FOLD_WASM);

const engines = vi.hoisted(() => ({ kernel: null as unknown, resolve: null as unknown }));

// The kernel in-process, where the app reaches it through its worker.
vi.mock('../../engines/engineHost', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../engines/engineHost')>()),
  connectEngine: async () => engines.kernel,
  isEngineConnected: () => engines.kernel !== null,
}));
type ResolveOrder = (source: LayerOrderSource, record: LayerOrderRecord) => Promise<never>;
vi.mock('../../layer-order/host/hostEngineGateway', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../layer-order/host/hostEngineGateway')>()),
  resolveLayerOrder: (source: LayerOrderSource, record: LayerOrderRecord) =>
    (engines.resolve as ResolveOrder)(source, record),
}));

type Line = [ax: number, ay: number, bx: number, by: number, color: string, degrees?: number];

/** A sheet of these lines, every one ending where it meets another, as the kernel folds them. */
function sheetOf(lines: Line[]): OristudioCpDocumentSnapshot {
  const document = createStarterOristudioCpDocument();
  const [edge] = document.crease_pattern.line_segments;
  document.crease_pattern.line_segments = lines.map(([ax, ay, bx, by, color, degrees]) => ({
    ...edge!,
    a: { x: ax, y: ay },
    b: { x: bx, y: by },
    color,
    ...(degrees === undefined ? {} : { fold_magnitude: degreesToFoldMagnitude(degrees)! }),
  }));
  return document;
}

/** Two flaps folded over the middle, one lapping the other, then raised to 90°. */
const LAPPED_AND_RAISED: Line[] = [
  ...[-200, 200].flatMap((y): Line[] => [
    [-200, y, -80, y, 'Black0'],
    [-80, y, 100, y, 'Black0'],
    [100, y, 200, y, 'Black0'],
  ]),
  ...[-200, 200].flatMap((x): Line[] => [
    [x, -200, x, 0, 'Black0'],
    [x, 0, x, 200, 'Black0'],
  ]),
  ...[-80, 100].flatMap((x): Line[] => [
    [x, -200, x, 0, 'Blue2'],
    [x, 0, x, 200, 'Blue2'],
  ]),
  [-200, 0, -80, 0, 'Red1', 90],
  [-80, 0, 100, 0, 'Blue2', 90],
  [100, 0, 200, 0, 'Red1', 90],
];
/** An aux line across its middle. */
const AUX: Line = [-60, 40, 90, 160, 'Cyan3'];

/** Its layer order with the right flap on top, where a search puts the left one. */
const RIGHT_ON_TOP: OristudioCpFold3dGivenOrder = {
  faces: [
    [-140, 100],
    [-140, -100],
    [10, 100],
    [10, -100],
    [150, 100],
    [150, -100],
  ],
  orders: [
    [0, 2, 1],
    [1, 3, 1],
    [4, 2, 1],
    [5, 3, 1],
    [4, 0, -1],
    [5, 1, -1],
  ],
};

const PATTERN: DiagramCpRender = { mode: 'crease-pattern', rotationDeg: 0 };
const flat = (side: 'front' | 'back'): DiagramCpRender => ({
  mode: 'folded-flat',
  side,
  rotationDeg: 0,
  foldCase: 1,
});
const SPATIAL: DiagramCpRender = {
  mode: 'folded-3d',
  side: 'front',
  camera: { yaw: 0.4, pitch: -0.9, zoom: 1 },
};

/** What Edit holds beside the pattern, and what the step keeps. */
interface Beside {
  heldSpots?: readonly HeldSpotEntry[];
  figures?: readonly OristudioCpFoldedFigureEntry[];
  layerOrder?: string;
}

function middleOf(ring: Point[]): Point {
  const sum = ring.reduce((at, point) => ({ x: at.x + point.x, y: at.y + point.y }), {
    x: 0,
    y: 0,
  });
  return { x: sum.x / ring.length, y: sum.y / ring.length };
}

describe.skipIf(!available)('a linked step’s capture through the store, and made directly', () => {
  let kernel: OristudioCpWorkerApi;
  const initialState = useWorkspaceStore.getInitialState();
  const state = () => useWorkspaceStore.getState();

  beforeAll(async () => {
    const { cpKernel } = await import('../../diagram/dataset/datasetKernel');
    kernel = cpKernel();
    engines.kernel = kernel;
    const fold = await import('../../generated/oristudio-fold-wasm/oristudio_fold_wasm');
    fold.initSync({ module: readFileSync(FOLD_WASM) });
    const { createLayerOrderResolveBatch } =
      await import('../../layer-order/host/layerOrderHostEngine');
    const { inProcessLayerOrderWorkers } =
      await import('../../layer-order/engine/layerOrderEngine.fixtures');
    const { createLayerOrderBridgeBackend } = await import('../../workers/layerOrderBridgeBackend');
    engines.resolve = async (source: LayerOrderSource, record: LayerOrderRecord) => {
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

  beforeEach(() => {
    useWorkspaceStore.setState(initialState, true);
  });

  /** The pattern a file holds, as the kernel reads it. */
  async function fixture(file: string): Promise<OristudioCpDocumentSnapshot> {
    const text = readFileSync(resolve(FIXTURES, file), 'utf8');
    const handle = await (file.endsWith('.ori')
      ? kernel.loadOri(text, true)
      : kernel.loadFoldFile(text));
    try {
      return decodeCpGeometryToSnapshot(await kernel.documentGeometry(handle));
    } finally {
      await kernel.freeDocument(handle);
    }
  }

  const scopeOf = ({ sheets }: LoadedCpDocument): DiagramCpScope => ({
    kind: 'segment',
    region: regionReferenceFor(sheetRegions(sheets)[0]!),
  });

  /** The step's source and picture, linked through the store with `document` open in Edit. */
  async function throughStore(
    document: OristudioCpDocumentSnapshot,
    scope: DiagramCpScope,
    render: DiagramCpRender,
    beside: Beside
  ): Promise<string> {
    useWorkspaceStore.setState({
      oristudioCpDocument: await restoreOristudioCpDocument(document, null as never),
      oristudioCpHeldSpots: [],
      oristudioCpFoldedFigures: [],
    });
    const stepId = state().addDiagramStep()!;
    const capturing = state().captureDiagramStep(stepId, {
      scope,
      render,
      kind: 'diagram-capture',
      label: 'Link pattern',
      hold: beside.heldSpots ? followSheetHold({ held: 'middle' }) : NEW_LINK_HOLD,
      ...(beside.layerOrder === undefined ? {} : { layerOrder: beside.layerOrder }),
    });
    // Only now: a capture reads both as it folds, not as it was asked for.
    useWorkspaceStore.setState({
      oristudioCpHeldSpots: beside.heldSpots ?? [],
      oristudioCpFoldedFigures: [...(beside.figures ?? [])],
    });
    expect(await capturing).toMatchObject({
      status: 'captured',
      noLayerOrder: false,
      tooDetailed: false,
    });
    const step = stepsIn(state().diagram!).find(({ id }) => id === stepId)!;
    return JSON.stringify({ source: step.source, picture: step.picture });
  }

  /** The same, captured with nothing of the store's: the pattern's own handle, and what is beside it by name. */
  async function direct(
    pattern: LoadedCpDocument,
    scope: DiagramCpScope,
    render: DiagramCpRender,
    beside: Beside
  ): Promise<string> {
    const resolveOrder = engines.resolve as ResolveOrder;
    const result = await captureStep(pattern.runtime, {
      document: pattern.document,
      sheets: pattern.sheets,
      scope,
      known: null,
      render,
      style: DEFAULT_DIAGRAM_STYLE,
      sheetPaper: pattern.sheetPaper,
      spreadStart: DEFAULT_LAYER_SPREAD,
      hold: beside.heldSpots ? followSheetHold({ held: 'middle' }) : NEW_LINK_HOLD,
      heldSpots: beside.heldSpots ?? [],
      reheld: { resolve: resolveOrder },
      ...(beside.layerOrder === undefined
        ? {}
        : { layerOrder: { kind: 'record', json: beside.layerOrder, resolve: resolveOrder } }),
      givenOrder: figuresGivenOrder(pattern.document, beside.figures ?? []),
    });
    if (result.status !== 'captured' || result.captured.kind !== 'picture')
      throw new Error(`not captured: ${JSON.stringify(result)}`);
    return JSON.stringify({ source: result.source, picture: result.captured.picture });
  }

  /** Both captures of the first sheet, held to be the same; the picture, to tell one case from another. */
  async function captured(
    document: OristudioCpDocumentSnapshot,
    render: DiagramCpRender,
    beside: Beside = {}
  ): Promise<string> {
    const pattern = await loadCpDocument(kernel, document);
    try {
      const scope = scopeOf(pattern);
      const made = await direct(pattern, scope, render, beside);
      expect(await throughStore(document, scope, render, beside)).toBe(made);
      return made;
    } finally {
      await kernel.freeDocument(pattern.handle);
    }
  }

  /** What `read` finds in the pattern's own flat fold, moved to its `foldCase`-th layer order. */
  async function inFold<T>(
    document: OristudioCpDocumentSnapshot,
    foldCase: number,
    read: (scene: OristudioCpFoldedPaperScene, pattern: LoadedCpDocument) => T
  ): Promise<T> {
    const pattern = await loadCpDocument(kernel, document);
    try {
      const choice = chooseStepCreases(pattern.document, scopeOf(pattern), pattern.sheets);
      if (choice.status !== 'found') throw new Error(choice.status);
      const { runtime } = pattern;
      const { handle } = await runtime.fold(1, 'Order5', captureModel(pattern.document, 'front'), [
        ...choice.creases.foldLineIds,
      ]);
      await runtime.foldToCase(handle, foldCase);
      const scene = await runtime.paperScene(handle);
      await runtime.free(handle);
      return read(scene!, pattern);
    } finally {
      await kernel.freeDocument(pattern.handle);
    }
  }

  it('is the same crease pattern, a hole in the paper left out', async () => {
    const holed = await captured(await fixture('oriedita/holed_frame_collinear.ori'), PATTERN);
    expect(holed).toContain('"mode":"crease-pattern"');
  });

  it('is the same blank square', async () => {
    await captured(createStarterOristudioCpDocument(), PATTERN);
  });

  it('is the same folded flat, from the front and from the back', async () => {
    const kabuto = await fixture('flat-folder/kabuto.fold');
    expect(await captured(kabuto, flat('front'))).not.toBe(await captured(kabuto, flat('back')));
  });

  it('is the same folded in 3D, with the pattern’s aux lines', async () => {
    expect(await captured(sheetOf([...LAPPED_AND_RAISED, AUX]), SPATIAL)).not.toBe(
      await captured(sheetOf(LAPPED_AND_RAISED), SPATIAL)
    );
  });

  it('is the same held by the face its sheet holds', async () => {
    const kabuto = await fixture('flat-folder/kabuto.fold');
    const heldSpots = await inFold(kabuto, 1, (scene, pattern): HeldSpotEntry[] => {
      const choice = chooseStepCreases(pattern.document, scopeOf(pattern), pattern.sheets);
      if (choice.status !== 'found') throw new Error(choice.status);
      // Across the paper from the face its middle lies in.
      const ring = scene.faces[1]!.points.map((point) => scene.sheet_points[point]!);
      return [{ kind: 'spot', spot: heldSpotFor(choice.creases, middleOf(ring)) }];
    });
    const held = await captured(kabuto, flat('front'), { heldSpots });
    expect(held).toContain('"held":{"at":');
  });

  it('is the same in the layer order the step keeps', async () => {
    const kabuto = await fixture('flat-folder/kabuto.fold');
    const layerOrder = await inFold(kabuto, 9, (scene) => {
      const record = encodeLayerOrderRecord(shownOrderRecord(scene)!);
      if (!record.ok) throw new Error('its order is too large to keep');
      return record.json;
    });
    expect(await captured(kabuto, flat('front'), { layerOrder })).not.toBe(
      await captured(kabuto, flat('front'))
    );
  });

  it('is the same in the layer order Edit’s figure was given', async () => {
    const lapped = sheetOf(LAPPED_AND_RAISED);
    const figure = {
      sourceBounds: { minX: -200, minY: -200, maxX: 200, maxY: 200 },
      folded3d: { given_order: JSON.stringify(RIGHT_ON_TOP) },
    } as unknown as OristudioCpFoldedFigureEntry;
    expect(await captured(lapped, SPATIAL, { figures: [figure] })).not.toBe(
      await captured(lapped, SPATIAL)
    );
  });
});
