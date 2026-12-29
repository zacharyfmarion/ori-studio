// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { TFunction } from 'i18next';
import type {
  OristudioCpDocumentState,
  OristudioCpFold3dGivenOrder,
  OristudioCpFoldedFigureEntry,
  OristudioCpFoldedFigureSnapshot,
  OristudioCpFoldedPaperScene,
  OristudioCpFoldedRenderSnapshot,
  OristudioCpFoldSource,
  OristudioCpHeldFace,
  OristudioCpLineSegment,
} from '../../engine/oristudioCpTypes';
import type { Point } from '../../lib/geometry';

/**
 * The face Edit's folds hold still (`implementation-plans/hold-still-face.md`,
 * build decisions 4–7), through the store and the verbs, with the CP kernel
 * stood in for: a new fold holds its sheet's picked spot or the middle, a
 * Refold re-resolves it (and a figure saved before keeps its face), and a
 * pick is one undo step that sets the sheet's spot and holds every figure of
 * the sheet again, seeded with the order each shows. A figure whose fold may
 * show another order is held only with a record of the one it shows, which
 * the host engine (stood in for too) makes; when it cannot, the figure keeps
 * its face, and a pick on it is refused.
 */

/** The four faces of the sheet's X, as the kernel numbers them (from 1). */
const RINGS: Record<number, Point[]> = {
  1: [
    { x: 0, y: 0 },
    { x: 4, y: 0 },
    { x: 2, y: 2 },
  ],
  2: [
    { x: 4, y: 0 },
    { x: 4, y: 4 },
    { x: 2, y: 2 },
  ],
  3: [
    { x: 4, y: 4 },
    { x: 0, y: 4 },
    { x: 2, y: 2 },
  ],
  4: [
    { x: 0, y: 4 },
    { x: 0, y: 0 },
    { x: 2, y: 2 },
  ],
};

/** Which face a spot is in; the middle (2, 2) is a vertex, whose tie-break the kernel says is face 3. */
function faceUnder(spot: Point | null | undefined): number {
  if (!spot) return 3;
  if (spot.y < spot.x && spot.x + spot.y < 4) return 1;
  if (spot.y < spot.x) return 2;
  if (spot.x + spot.y >= 4) return 3;
  return 4;
}

const kernel = vi.hoisted(() => ({
  calls: [] as Array<[string, unknown[]]>,
  nextHandle: 20,
  digests: new Map<number, string>(),
  /** The face each fold holds, by handle: a seeded figure's is 1. */
  faces: new Map<number, number>(),
  /** Faces across the paper from face 1, as the X's alternate. */
  otherSide: new Set([2, 4]),
  /** Whether the last source held by a spot was held from across the paper: what the engine stand-in seeds from. */
  lastOtherSide: false,
  index: null as unknown,
  /** Run as a fold with an order begins: what the user does while the kernel folds. */
  meanwhile: null as (() => void) | null,
}));

const named = (name: string) =>
  kernel.calls.filter(([call]) => call === name).map(([, args]) => args);

vi.mock('./oristudioCpRuntime', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./oristudioCpRuntime')>();
  const logged =
    <A extends unknown[], R>(name: string, run: (...args: A) => R) =>
    (...args: A): R => {
      kernel.calls.push([name, args]);
      return run(...args);
    };
  return {
    ...actual,
    fetchOristudioCpSheetIndex: async () => kernel.index,
    runOristudioCpCheckCommand: async () => ({ diagnostic_entries: [] }),
    freeOristudioCpFoldedFigure: logged('free', async () => {}),
    getOristudioCpStartingFaceAt: logged(
      'startingFaceAt',
      async (_lines: number[], spot?: Point | null) => held(spot)
    ),
    holdOristudioCpFoldSourceAt: logged(
      'holdSourceAt',
      async (source: OristudioCpFoldSource, spot?: Point | null) => {
        const face = faceUnder(spot);
        kernel.lastOtherSide =
          kernel.otherSide.has(face) !== kernel.otherSide.has(source.starting_face_id);
        return {
          source: { ...source, starting_face_id: face, digest: `digest-${face}` },
          held: held(spot),
          other_side: kernel.lastOtherSide,
        };
      }
    ),
    getOristudioCpFoldedFigureSource: logged('figureSource', async (handle: number) =>
      source(kernel.faces.get(handle) ?? 1)
    ),
    getOristudioCpSelectionFoldSource: logged(
      'selectionSource',
      async (_lines: number[], face: number) => source(face)
    ),
    getOristudioCpFoldedFigureSnapshot: logged('figureSnapshot', async () => snapshot()),
    getOristudioCpFoldedFigurePaperScene: logged('paperScene', async () => scene()),
    getOristudioCpFoldedFigureDigest: logged(
      'digest',
      async (handle: number) => kernel.digests.get(handle) ?? ''
    ),
    getOristudioCpFoldedFigureRenderSnapshot: logged('picture', async (handle: number) =>
      picture(handle)
    ),
    foldOristudioCpDocument: logged('fold', async (face: number) => {
      const handle = kernel.nextHandle++;
      kernel.digests.set(handle, `digest-${face}`);
      kernel.faces.set(handle, face);
      return { handle, snapshot: snapshot() };
    }),
    foldOristudioCpWithOrder: logged(
      'foldWithOrder',
      async (
        from: OristudioCpFoldSource,
        _relations: Uint32Array,
        model: OristudioCpFoldedFigureSnapshot['model']
      ) => {
        kernel.meanwhile?.();
        const handle = kernel.nextHandle++;
        kernel.digests.set(handle, from.digest);
        kernel.faces.set(handle, from.starting_face_id);
        return { status: 'folded', handle, snapshot: snapshot({ shown_order: 'given', model }) };
      }
    ),
    // The 3D fold in the order Fold sent, stood in by a failure: the fold
    // stops at the door, which is all a test of the face it names needs.
    fold3dWithOrderOristudioCpDocument: logged('fold3dWithOrder', (..._args: unknown[]) =>
      Promise.reject({ code: 'fold_3d_failed', message: 'stood in' })
    ),
    setOristudioCpFoldedFigureModel: logged(
      'setModel',
      async (_handle: number, model: OristudioCpFoldedFigureSnapshot['model']) => ({
        ...snapshot(),
        model,
      })
    ),
    isCurrentOristudioCpDocumentState: () => true,
  };
});

const gateway = vi.hoisted(() => ({ resolve: vi.fn() }));
vi.mock('../../layer-order/host/hostEngineGateway', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../layer-order/host/hostEngineGateway')>()),
  resolveLayerOrder: (...args: unknown[]) => gateway.resolve(...args),
}));

const analytics = vi.hoisted(() => ({ held: vi.fn() }));
vi.mock('../../analytics', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../analytics')>()),
  track: vi.fn(),
  trackHeldFaceChanged: analytics.held,
}));

vi.mock('sonner', () => ({
  toast: Object.assign(vi.fn(), {
    error: vi.fn(),
    success: vi.fn(),
    message: vi.fn(),
    dismiss: vi.fn(),
  }),
}));

import { useWorkspaceStore } from './store';
import { useSettingsStore } from '../settingsStore';
import { CpSheetIndex } from '../../engine/oristudioCpSheetIndex';
import { createStarterOristudioCpDocument } from '../../lib/oristudioCpStarterDocument';
import { layerOrderSceneRelations } from '../../layer-order/engine/layerOrderSceneRelations';
import { foldedFigureLayerOrder } from '../../lib/layerOrder/foldedFigureLayerOrder';
import { twoConstraintRecord } from '../../lib/layerOrder/layerOrderRecord.fixtures';
import { layerOrderSourceOf } from '../../lib/layerOrder/layerOrderSource';
import {
  resetFoldedFigureHandles,
  retainFoldedFigureHandle,
} from '../../cp-workspace/folded/foldedFigureHandles';
import { foldedFigureGesture } from '../../cp-workspace/folded/foldedFigureGesture';
import { cpLinesByIds, foldedSourceBounds } from '../../cp-workspace/folded/foldedFigureStaleness';
import { foldedRenderSnapshot } from '../../cp-workspace/folded/foldedRenderSnapshot.fixtures';
import {
  foldCreases,
  foldCreasesWithGivenOrder,
  holdFoldedFigureFaceAsEntry,
  refoldFoldedFigure,
  releaseFoldedFigureFaceAsEntry,
} from '../../cp-workspace/folded/foldedFigureVerbs';
import { FOLD_MAGNITUDE_UNITS_PER_DEGREE } from '../../lib/foldAngle';
import { markFoldPress } from '../../cp-workspace/folded/foldPress';
import { resetFoldedFiguresAtRestForTests } from '../../cp-workspace/folded/foldedFiguresAtRest';
import { endOpenCanvasSessions } from '../../cp-workspace/canvasObjects/canvasSessions';
import { heldPointOfSheet } from '../../cp-workspace/held/heldSpots';

const t = ((_key: string, fallback: string) => fallback) as unknown as TFunction;

function held(spot: Point | null | undefined): OristudioCpHeldFace {
  const face = faceUnder(spot);
  return {
    starting_face_id: face,
    point: spot ?? { x: 2.01, y: 2.03 },
    found: spot ? 'spot' : 'middle',
    ring: RINGS[face]!,
  };
}

function line(a: Point, b: Point, color: string): OristudioCpLineSegment {
  return {
    a,
    b,
    color,
    active: 'Inactive0',
    selected: 0,
    customized: 0,
    customized_color: { red: 0, green: 0, blue: 0 },
  } as unknown as OristudioCpLineSegment;
}

/** One 4-square sheet with an X: its four borders, a mountain and a valley. */
const LINES = [
  line({ x: 0, y: 0 }, { x: 4, y: 0 }, 'Black0'),
  line({ x: 4, y: 0 }, { x: 4, y: 4 }, 'Black0'),
  line({ x: 4, y: 4 }, { x: 0, y: 4 }, 'Black0'),
  line({ x: 0, y: 4 }, { x: 0, y: 0 }, 'Black0'),
  line({ x: 0, y: 0 }, { x: 4, y: 4 }, 'Red1'),
  line({ x: 4, y: 0 }, { x: 0, y: 4 }, 'Blue2'),
];
const ALL = [1, 2, 3, 4, 5, 6];

function sheetIndex(): CpSheetIndex {
  return new CpSheetIndex({
    bounds: new Float64Array([0, 0, 4, 4]),
    outlineOffsets: new Uint32Array([0, 4]),
    outlineCoords: new Float64Array([0, 0, 4, 0, 4, 4, 0, 4]),
    lineCounts: new Uint32Array([6]),
    lineSheet: new Int32Array([0, 0, 0, 0, 0, 0]),
  });
}

function source(face: number): OristudioCpFoldSource {
  return { segments: LINES, starting_face_id: face, aux_segments: [], digest: `digest-${face}` };
}

function picture(handle: number): OristudioCpFoldedRenderSnapshot {
  return foldedRenderSnapshot(`fold ${handle}`);
}

/** The X folded: faces 0 and 2 (from 0) stacked over 1 and 3, the scene drawn front up. */
function scene(): OristudioCpFoldedPaperScene {
  const points = [
    { x: 0, y: 0 },
    { x: 4, y: 0 },
    { x: 4, y: 4 },
    { x: 0, y: 4 },
    { x: 2, y: 2 },
  ];
  const face = (corners: number[], frontUp: boolean) => ({
    outline: corners.map((at) => points[at]!),
    points: corners,
    front_up: frontUp,
    edges: [],
  });
  return {
    schema_version: 3,
    flipped: false,
    sheet: 4,
    faces: [
      face([0, 1, 4], true),
      face([1, 2, 4], false),
      face([2, 3, 4], true),
      face([3, 0, 4], false),
    ],
    subfaces: [
      { polygon: [], faces_top_to_bottom: [0, 1] },
      { polygon: [], faces_top_to_bottom: [2, 3, 1] },
    ],
    aux_lines: [],
    sheet_points: points,
  };
}

/** The order the X's fold shows, read from the face last held: every pair swapped from across the paper. */
function shownRelations(otherSide: boolean): Uint32Array {
  const relations = layerOrderSceneRelations(scene());
  return otherSide
    ? Uint32Array.from(relations, (_, at) => relations[at % 2 === 0 ? at + 1 : at - 1]!)
    : relations;
}

/** The host engine's answer to a re-hold's record of no constraints, showing `relations`. */
function applied(relations: Uint32Array) {
  const record = twoConstraintRecord({ constraints: [] });
  return {
    outcome: 'applied',
    applied: { record, relations, source: null },
    found: { saved_constraints: [], carried: [], opened_on: { kind: 'held', ignored: 0 } },
    record,
    attention: null,
  };
}

/** The host engine as a re-hold asks it, when it is there: the order seeded, exactly. */
async function engineShowsSeeded() {
  return applied(shownRelations(kernel.lastOtherSide));
}

function snapshot(
  overrides: Partial<OristudioCpFoldedFigureSnapshot> = {}
): OristudioCpFoldedFigureSnapshot {
  return {
    model: {
      front_color: { red: 255, green: 255, blue: 50 },
      back_color: { red: 233, green: 233, blue: 233 },
      line_color: { red: 0, green: 0, blue: 0 },
      scale: 1,
      rotation: 0,
      anti_alias: true,
      display_shadows: false,
      state: 'Front0',
      folded_cases: 1,
      transparent_transparency: 16,
      transparency_color: false,
    },
    estimation_step: 'Step5',
    display_style: 'Paper5',
    discovered_fold_cases: 2,
    current_fold_case: 1,
    find_another_overlap_valid: true,
    outcome: 'Solved',
    text_result: '',
    wireframe: {
      points: [],
      lines: [],
      faces: [],
      starting_face: 0,
      face_positions: [],
      next_faces: [],
      associated_lines: [],
    },
    ...overrides,
  } as OristudioCpFoldedFigureSnapshot;
}

function cpState(): OristudioCpDocumentState {
  const document = createStarterOristudioCpDocument();
  return {
    handle: 4,
    loadSerial: 1,
    document: { ...document, crease_pattern: { ...document.crease_pattern, line_segments: LINES } },
    geometry: null,
    summary: {
      title: 'Untitled CP',
      line_segments: LINES.length,
      circles: 0,
      points: 0,
      aux_line_segments: 0,
      texts: 0,
      can_save_as_cp: true,
      is_empty: false,
    },
    source: { format: 'cp', filename: 'Untitled.cp', path: null },
    operationDescriptors: [],
    lastCommandResult: null,
  };
}

const state = () => useWorkspaceStore.getState();
const figureOf = (id: string) =>
  state().oristudioCpFoldedFigures.find((figure) => figure.id === id)!;
const history = () => state().oristudioCpHistoryPast.map((entry) => entry.label);

/** A flat figure of the whole sheet, on `handle`, held by face 1 as every figure was before. */
function figure(
  id: string,
  handle: number,
  overrides: Partial<OristudioCpFoldedFigureEntry> = {}
): OristudioCpFoldedFigureEntry {
  return {
    id,
    title: id,
    handle,
    sourceKind: 'generated-from-current-cp',
    sourceCpRevision: 0,
    startingFaceId: 1,
    displayStyle: 'Paper5',
    status: 'ready',
    placement: { offset: { x: 10, y: 20 }, scale: 1, rotation: 0.5 },
    snapshot: snapshot(),
    renderSnapshot: picture(handle),
    sourceBounds: foldedSourceBounds(cpLinesByIds(cpState().document, ALL)),
    sourceFingerprint: null,
    sourceLineIds: ALL,
    error: null,
    ...overrides,
  };
}

function seed(...figures: OristudioCpFoldedFigureEntry[]) {
  for (const entry of figures) if (entry.handle !== null) retainFoldedFigureHandle(entry.handle);
  useWorkspaceStore.setState({
    oristudioCpFoldedFigures: figures,
    oristudioCpActiveFoldedFigureId: figures[0]?.id ?? null,
    oristudioCpHistoryPast: [],
    oristudioCpHistoryFuture: [],
    dirty: false,
  });
}

beforeEach(async () => {
  foldedFigureGesture.abortAll();
  await resetFoldedFigureHandles();
  resetFoldedFiguresAtRestForTests();
  kernel.calls.length = 0;
  kernel.nextHandle = 20;
  kernel.digests.clear();
  kernel.faces.clear();
  kernel.index = sheetIndex();
  kernel.meanwhile = null;
  kernel.lastOtherSide = false;
  gateway.resolve.mockReset();
  gateway.resolve.mockImplementation(engineShowsSeeded);
  analytics.held.mockClear();
  useSettingsStore.getState().setFoldWarningEnabled(false);
  useWorkspaceStore.setState({
    activePanelId: 'crease-pattern',
    oristudioCpDocument: cpState(),
    oristudioCpFoldedFigures: [],
    oristudioCpActiveFoldedFigureId: null,
    oristudioCpHeldSpots: [],
    oristudioCpHistoryPast: [],
    oristudioCpHistoryFuture: [],
    oristudioCpError: null,
    error: null,
  });
});

describe('a new fold', () => {
  it('holds the middle of its paper, as the kernel resolves it, and records so', async () => {
    await foldCreases(ALL, t);
    expect(named('startingFaceAt')).toEqual([[ALL, null]]);
    expect(named('fold')[0]![0]).toBe(3);
    const made = state().oristudioCpFoldedFigures[0]!;
    expect(made).toMatchObject({ startingFaceId: 3, heldAt: null });
  });

  it('holds its sheet’s picked spot', async () => {
    seed(figure('generated-1', 3));
    await holdFoldedFigureFaceAsEntry('generated-1', { x: 3.9, y: 2 }, t);
    kernel.calls.length = 0;
    await foldCreases(ALL, t);
    const spot = heldPointOfSheet(
      cpState().document,
      sheetIndex(),
      0,
      state().oristudioCpHeldSpots
    )!;
    expect(named('startingFaceAt')).toEqual([[ALL, spot]]);
    const made = state().oristudioCpFoldedFigures.at(-1)!;
    expect(made).toMatchObject({ startingFaceId: 2, heldAt: spot });
  });

  it('holds the same for a 3D fold in the order Fold sent (a Send to Edit), which names no face', async () => {
    // The X's mountain at 90°: the creases fold in 3D, through the given order's door.
    const lines = LINES.map((segment, index) =>
      index === 4 ? { ...segment, fold_magnitude: 90 * FOLD_MAGNITUDE_UNITS_PER_DEGREE } : segment
    );
    const flat = cpState();
    useWorkspaceStore.setState({
      oristudioCpDocument: {
        ...flat,
        document: {
          ...flat.document,
          crease_pattern: { ...flat.document.crease_pattern, line_segments: lines },
        },
      },
    });
    const order: OristudioCpFold3dGivenOrder = {
      faces: [
        [1, 0.5],
        [3, 0.5],
      ],
      orders: [[0, 1, 1]],
    };
    await foldCreasesWithGivenOrder(ALL, order, t);
    expect(named('startingFaceAt')).toEqual([[ALL, null]]);
    expect(named('fold3dWithOrder')[0]!.slice(0, 3)).toEqual([ALL, 3, order]);
  });
});

describe('a Refold', () => {
  it('keeps the face of a figure saved before held faces, on a sheet never picked', async () => {
    seed(figure('generated-1', 3, { startingFaceId: 4 }));
    await refoldFoldedFigure('generated-1', t);
    expect(named('startingFaceAt')).toEqual([]);
    expect(named('fold')[0]![0]).toBe(4);
    expect(figureOf('generated-1').startingFaceId).toBe(4);
    expect('heldAt' in figureOf('generated-1')).toBe(false);
  });

  it('resolves again the face of a figure that follows its sheet, and writes it', async () => {
    seed(figure('generated-1', 3, { startingFaceId: 1, heldAt: null }));
    await refoldFoldedFigure('generated-1', t);
    expect(named('startingFaceAt')).toEqual([[ALL, null]]);
    expect(figureOf('generated-1')).toMatchObject({ startingFaceId: 3, heldAt: null });
  });
});

describe('holding a face still', () => {
  it('is one undo step: the sheet’s spot, the figure picked on and the sheet’s other figures', async () => {
    seed(figure('generated-1', 3), figure('generated-2', 4, { heldAt: null }));
    const outcome = await holdFoldedFigureFaceAsEntry('generated-1', { x: 3.9, y: 2 }, t);
    expect(outcome).toEqual({ status: 'held', sideChanged: true, left: 0 });
    expect(history()).toEqual(['Hold face still']);

    // The spot is the inside of the face picked, never the click.
    const spot = heldPointOfSheet(
      cpState().document,
      sheetIndex(),
      0,
      state().oristudioCpHeldSpots
    )!;
    expect(spot.x).toBeCloseTo(10 / 3, 9);
    expect(spot.y).toBeCloseTo(2, 9);

    // Seeded with the order shown, every pair swapped: face 2 lies across the paper from face 1.
    const relations = layerOrderSceneRelations(scene());
    const swapped = Array.from(relations).map((_, at) => relations[at % 2 === 0 ? at + 1 : at - 1]);
    const folds = named('foldWithOrder');
    expect(folds).toHaveLength(2);
    expect(Array.from(folds[0]![1] as Uint32Array)).toEqual(swapped);
    expect((folds[0]![0] as OristudioCpFoldSource).starting_face_id).toBe(2);

    // The figure picked on starts its pose over: Front, Rotation 0, its centre kept.
    const picked = figureOf('generated-1');
    expect(picked).toMatchObject({ startingFaceId: 2, heldAt: spot });
    expect(picked.snapshot?.model.state).toBe('Front0');
    expect(picked.placement.rotation).toBe(0);
    expect(picked.placement.offset).toEqual({ x: 10, y: 20 });
    // The other one is held too, from the other side, where its picture is.
    const other = figureOf('generated-2');
    expect(other).toMatchObject({ startingFaceId: 2, heldAt: spot });
    expect(other.snapshot?.model.state).toBe('Back1');
    expect(state().oristudioCpActiveFoldedFigureId).toBe('generated-1');
    expect(analytics.held).toHaveBeenCalledWith({ via: 'edit_pick', side_changed: true });

    endOpenCanvasSessions('history');
    await state().undo();
    expect(state().oristudioCpHeldSpots).toEqual([]);
    expect(figureOf('generated-1')).toMatchObject({ startingFaceId: 1, handle: 3 });
    expect(figureOf('generated-2')).toMatchObject({ startingFaceId: 1, handle: 4 });
    endOpenCanvasSessions('history');
    await state().redo();
    expect(
      heldPointOfSheet(cpState().document, sheetIndex(), 0, state().oristudioCpHeldSpots)
    ).toEqual(spot);
    expect(figureOf('generated-1')).toMatchObject({ startingFaceId: 2, heldAt: spot });
  });

  it('gives a figure with no record, whose fold has another order, one of the order shown', async () => {
    seed(figure('generated-1', 3));
    const record = twoConstraintRecord({ constraints: [] });
    gateway.resolve.mockImplementation(async (resolvedOn: { startingFaceId: number }) => {
      const relations = layerOrderSceneRelations(scene());
      const swapped = Uint32Array.from(
        relations,
        (_, at) => relations[at % 2 === 0 ? at + 1 : at - 1]!
      );
      return {
        outcome: 'applied',
        applied: { record, relations: swapped, source: resolvedOn },
        found: { saved_constraints: [], carried: [], opened_on: { kind: 'held', ignored: 0 } },
        record,
        attention: null,
      };
    });
    await holdFoldedFigureFaceAsEntry('generated-1', { x: 3.9, y: 2 }, t);
    const made = foldedFigureLayerOrder(record);
    if (!made.ok) throw new Error('the record encodes');
    expect(figureOf('generated-1').layerOrder).toEqual(made.layerOrder);
    // Asked of the held source, with the order named by the paper and no constraint.
    const [resolvedOn, seedRecord] = gateway.resolve.mock.calls[0]!;
    expect((resolvedOn as { startingFaceId: number }).startingFaceId).toBe(2);
    expect((seedRecord as { constraints: unknown[] }).constraints).toEqual([]);
  });

  it('refuses a pick when the engine shows another order than the one seeded: the figure keeps its face, the sheet its spot', async () => {
    seed(figure('generated-1', 3));
    const before = figureOf('generated-1');
    gateway.resolve.mockResolvedValue(applied(Uint32Array.of(9, 8)));
    const outcome = await holdFoldedFigureFaceAsEntry('generated-1', { x: 3.9, y: 2 }, t);
    expect(outcome).toEqual({ status: 'refused', reason: 'order-not-kept' });
    expect(figureOf('generated-1')).toEqual(before);
    expect(state().oristudioCpHeldSpots).toEqual([]);
    expect(history()).toEqual([]);
    expect(state().dirty).toBe(false);
    expect(named('foldWithOrder')).toEqual([]);
    expect(analytics.held).not.toHaveBeenCalled();
  });

  it('refuses a pick while the engine is not there, saying whether it failed to load', async () => {
    seed(figure('generated-1', 3));
    const before = figureOf('generated-1');
    gateway.resolve.mockResolvedValueOnce({ outcome: 'lost', cause: 'load' });
    await expect(holdFoldedFigureFaceAsEntry('generated-1', { x: 3.9, y: 2 }, t)).resolves.toEqual({
      status: 'refused',
      reason: 'layer-order-lost',
      offline: true,
    });
    gateway.resolve.mockResolvedValueOnce({ outcome: 'lost', cause: 'crashed' });
    await expect(holdFoldedFigureFaceAsEntry('generated-1', { x: 3.9, y: 2 }, t)).resolves.toEqual({
      status: 'refused',
      reason: 'layer-order-lost',
      offline: false,
    });
    expect(figureOf('generated-1')).toEqual(before);
    expect(state().oristudioCpHeldSpots).toEqual([]);
    expect(history()).toEqual([]);
    expect(named('foldWithOrder')).toEqual([]);
  });

  it('stops a pick stopped while its record is made, and changes nothing', async () => {
    seed(figure('generated-1', 3));
    const before = figureOf('generated-1');
    gateway.resolve.mockResolvedValueOnce({ outcome: 'cancelled' });
    await expect(holdFoldedFigureFaceAsEntry('generated-1', { x: 3.9, y: 2 }, t)).resolves.toEqual({
      status: 'stopped',
    });
    expect(figureOf('generated-1')).toEqual(before);
    expect(state().oristudioCpHeldSpots).toEqual([]);
    expect(history()).toEqual([]);
    expect(analytics.held).not.toHaveBeenCalled();
  });

  it('leaves a sheet’s other figure on its face when no record of its order can be made, and holds the one picked on', async () => {
    seed(figure('generated-1', 3), figure('generated-2', 4, { heldAt: null }));
    gateway.resolve
      .mockImplementationOnce(engineShowsSeeded)
      .mockResolvedValueOnce(applied(Uint32Array.of(9, 8)));
    const outcome = await holdFoldedFigureFaceAsEntry('generated-1', { x: 3.9, y: 2 }, t);
    expect(outcome).toEqual({ status: 'held', sideChanged: true, left: 1 });
    const spot = heldPointOfSheet(
      cpState().document,
      sheetIndex(),
      0,
      state().oristudioCpHeldSpots
    )!;
    expect(figureOf('generated-1')).toMatchObject({ startingFaceId: 2, heldAt: spot });
    expect(figureOf('generated-2')).toMatchObject({
      startingFaceId: 1,
      heldAt: null,
      handle: 4,
      status: 'ready',
    });
    expect(named('foldWithOrder')).toHaveLength(1);
    expect(history()).toEqual(['Hold face still']);
    expect(analytics.held).toHaveBeenCalledTimes(1);
  });

  it('asks the engine nothing for a figure whose search proved its order the only one', async () => {
    seed(
      figure('generated-1', 3, {
        snapshot: snapshot({ discovered_fold_cases: 1, find_another_overlap_valid: false }),
      })
    );
    await expect(
      holdFoldedFigureFaceAsEntry('generated-1', { x: 3.9, y: 2 }, t)
    ).resolves.toMatchObject({ status: 'held' });
    expect(gateway.resolve).not.toHaveBeenCalled();
    expect(figureOf('generated-1').startingFaceId).toBe(2);
    expect(figureOf('generated-1').layerOrder).toBeUndefined();
  });

  it('records nothing for a pick that changes nothing: the face held, from its sheet’s spot, at Rotation 0 and Front', async () => {
    seed(figure('generated-1', 3));
    await holdFoldedFigureFaceAsEntry('generated-1', { x: 3.9, y: 2 }, t);
    const spots = state().oristudioCpHeldSpots;
    const picked = figureOf('generated-1');
    useWorkspaceStore.setState({ dirty: false });
    kernel.calls.length = 0;
    analytics.held.mockClear();

    // Another click inside the same face: the same spot, the same face, the pose a pick starts.
    await expect(
      holdFoldedFigureFaceAsEntry('generated-1', { x: 3.5, y: 1.9 }, t)
    ).resolves.toEqual({ status: 'unchanged' });
    expect(history()).toEqual(['Hold face still']);
    expect(state().dirty).toBe(false);
    expect(analytics.held).not.toHaveBeenCalled();
    expect(state().oristudioCpHeldSpots).toBe(spots);
    expect(figureOf('generated-1')).toBe(picked);
    expect(named('foldWithOrder')).toEqual([]);

    // Turned since, the same pick starts its pose over: that is a change.
    state().setOristudioCpFoldedFigurePlacement('generated-1', { rotation: 1 });
    await expect(
      holdFoldedFigureFaceAsEntry('generated-1', { x: 3.5, y: 1.9 }, t)
    ).resolves.toMatchObject({ status: 'held' });
    expect(figureOf('generated-1').placement.rotation).toBe(0);
  });

  it('stops holding the sheet’s other figures once an undo lands mid-pick, and says nothing of a change that did not land', async () => {
    seed(
      figure('generated-1', 3),
      figure('generated-2', 4, { heldAt: null }),
      figure('generated-3', 5, { heldAt: null })
    );
    // A pick first, for the undo to take back.
    await holdFoldedFigureFaceAsEntry('generated-1', { x: 3.9, y: 2 }, t);
    expect(history()).toEqual(['Hold face still']);
    analytics.held.mockClear();

    // Another, on face 4: the menu's Undo lands while the first of the sheet's other figures folds.
    let undone = false;
    kernel.meanwhile = () => {
      if (undone || figureOf('generated-1').startingFaceId !== 4) return;
      undone = true;
      endOpenCanvasSessions('history');
      void state().undo();
    };
    const outcome = await holdFoldedFigureFaceAsEntry('generated-1', { x: 0.5, y: 2 }, t);
    expect(undone).toBe(true);
    expect(outcome).toEqual({ status: 'stopped' });
    expect(analytics.held).not.toHaveBeenCalled();
    // What the undo put back stays: the spot, the figure folding then, and the one after it, never held again.
    expect(state().oristudioCpHeldSpots).toEqual([]);
    expect(history()).toEqual([]);
    expect(figureOf('generated-2')).toMatchObject({ startingFaceId: 1, heldAt: null, handle: 4 });
    expect(figureOf('generated-3')).toMatchObject({ startingFaceId: 1, heldAt: null, handle: 5 });
  });

  it('holds the middle again, as its own step', async () => {
    seed(figure('generated-1', 3));
    await holdFoldedFigureFaceAsEntry('generated-1', { x: 3.9, y: 2 }, t);
    const outcome = await releaseFoldedFigureFaceAsEntry('generated-1', t);
    expect(outcome).toMatchObject({ status: 'held' });
    expect(history()).toEqual(['Hold face still', 'Hold the middle of the paper']);
    expect(state().oristudioCpHeldSpots).toEqual([]);
    expect(figureOf('generated-1')).toMatchObject({ startingFaceId: 3, heldAt: null });
    expect(analytics.held).toHaveBeenLastCalledWith({ via: 'edit_reset', side_changed: true });
    // Holding the middle already: nothing to do, and no step.
    await expect(releaseFoldedFigureFaceAsEntry('generated-1', t)).resolves.toEqual({
      status: 'unchanged',
    });
    expect(history()).toHaveLength(2);
  });

  it('refuses a fold of lines on no one sheet, and writes nothing', async () => {
    // Other creases (a stray line far off), so the index is not the one cached for the sheet above.
    const document = cpState();
    const stray = line({ x: 40, y: 40 }, { x: 41, y: 40 }, 'Red1');
    document.document = {
      ...document.document,
      crease_pattern: { ...document.document.crease_pattern, line_segments: [...LINES, stray] },
    };
    kernel.index = new CpSheetIndex({
      bounds: new Float64Array([]),
      outlineOffsets: new Uint32Array([0]),
      outlineCoords: new Float64Array([]),
      lineCounts: new Uint32Array([]),
      lineSheet: new Int32Array([-1, -1, -1, -1, -1, -1, -1]),
    });
    useWorkspaceStore.setState({ oristudioCpDocument: document });
    seed(figure('generated-1', 3));
    const outcome = await holdFoldedFigureFaceAsEntry('generated-1', { x: 3.9, y: 2 }, t);
    expect(outcome).toEqual({ status: 'refused', reason: 'no-sheet' });
    expect(state().oristudioCpError).toBe('Fold one sheet to pick the face that holds still');
    expect(history()).toEqual([]);
    expect(named('foldWithOrder')).toEqual([]);
  });
});

describe('the Layer order dialog’s moved pin', () => {
  it('lands an Apply held by the face picked, with the order on screen, and the sheet takes the spot', async () => {
    seed(figure('generated-1', 3));
    const record = twoConstraintRecord();
    const relations = Uint32Array.of(0, 1, 2, 3);
    const applied = { record, relations, source: layerOrderSourceOf(source(1), snapshot().model) };
    const spot = { x: 10 / 3, y: 2 };
    await foldedFigureGesture.run('verb', 'Set layer order', () =>
      state().applyOristudioCpFigureLayerOrder('generated-1', applied, markFoldPress(state()), {
        held: { spot, startingFaceId: 2, sideChanged: true, relations, turnDeg: 90 },
      })
    );
    expect(history()).toEqual(['Set layer order']);
    const [folded] = named('foldWithOrder');
    expect((folded![0] as OristudioCpFoldSource).starting_face_id).toBe(2);
    expect(Array.from(folded![1] as Uint32Array)).toEqual([1, 0, 3, 2]);
    const landed = figureOf('generated-1');
    expect(landed).toMatchObject({ startingFaceId: 2, heldAt: spot });
    expect(landed.snapshot?.model.state).toBe('Front0');
    expect(landed.placement.rotation).toBeCloseTo(Math.PI / 2, 12);
    expect(
      heldPointOfSheet(cpState().document, sheetIndex(), 0, state().oristudioCpHeldSpots)
    ).toEqual(spot);
    expect(analytics.held).toHaveBeenCalledWith({ via: 'dialog_edit_figure', side_changed: true });
  });

  it('refuses an Apply whose spot the kernel holds by another face than the one the dialog held: nothing changes', async () => {
    seed(figure('generated-1', 3));
    const before = figureOf('generated-1');
    const relations = Uint32Array.of(0, 1, 2, 3);
    const applied = {
      record: twoConstraintRecord(),
      relations,
      source: layerOrderSourceOf(source(1), snapshot().model),
    };
    // The kernel holds this spot by face 2; the dialog held face 1 there, as a sliver beside an edge can come out.
    const spot = { x: 10 / 3, y: 2 };
    const landed = await foldedFigureGesture.run('verb', 'Set layer order', () =>
      state().applyOristudioCpFigureLayerOrder('generated-1', applied, markFoldPress(state()), {
        held: { spot, startingFaceId: 1, sideChanged: false, relations, turnDeg: 90 },
      })
    );
    expect(landed).toBe(false);
    expect(named('holdSourceAt')).toHaveLength(1);
    expect(named('foldWithOrder')).toEqual([]);
    expect(figureOf('generated-1')).toEqual(before);
    expect(state().oristudioCpHeldSpots).toEqual([]);
    expect(history()).toEqual([]);
    expect(state().oristudioCpError).toBe(
      'Layer order couldn’t apply this order to generated-1. Its picture is unchanged.'
    );
    expect(analytics.held).not.toHaveBeenCalled();
  });

  it('folds a new figure from the face picked, recording it, and the sheet takes the spot', async () => {
    const record = twoConstraintRecord();
    const relations = Uint32Array.of(0, 1);
    const spot = { x: 10 / 3, y: 2 };
    const press = markFoldPress(state());
    const figureAtPress = { sourceCpRevision: 0, provenance: {}, appearance: undefined };
    await state().foldOristudioCpDocument({
      lineIds: ALL,
      withOrder: {
        source: layerOrderSourceOf(source(3), snapshot().model),
        relations,
        record,
        press,
        figure: figureAtPress,
        heldAt: null,
        held: { spot, startingFaceId: 2, sideChanged: true, relations },
      },
    });
    const [folded] = named('foldWithOrder');
    expect((folded![0] as OristudioCpFoldSource).starting_face_id).toBe(2);
    // Face 3 and face 2 lie across the paper from each other: the pairs swap.
    expect(Array.from(folded![1] as Uint32Array)).toEqual([1, 0]);
    expect(state().oristudioCpFoldedFigures[0]).toMatchObject({ startingFaceId: 2, heldAt: spot });
    expect(
      heldPointOfSheet(cpState().document, sheetIndex(), 0, state().oristudioCpHeldSpots)
    ).toEqual(spot);
    expect(analytics.held).toHaveBeenCalledWith({ via: 'dialog_edit_pattern', side_changed: true });
  });

  it('folds no new figure when the kernel holds the spot by another face than the one the dialog held', async () => {
    const relations = Uint32Array.of(0, 1);
    // The kernel holds this spot by face 2; the dialog held face 1 there, as a sliver beside an edge can come out.
    const spot = { x: 10 / 3, y: 2 };
    await state().foldOristudioCpDocument({
      lineIds: ALL,
      withOrder: {
        source: layerOrderSourceOf(source(3), snapshot().model),
        relations,
        record: twoConstraintRecord(),
        press: markFoldPress(state()),
        figure: { sourceCpRevision: 0, provenance: {}, appearance: undefined },
        heldAt: null,
        held: { spot, startingFaceId: 1, sideChanged: false, relations },
      },
    });
    expect(named('holdSourceAt')).toHaveLength(1);
    expect(named('foldWithOrder')).toEqual([]);
    expect(state().oristudioCpFoldedFigures.filter((entry) => entry.status !== 'loading')).toEqual(
      []
    );
    expect(state().oristudioCpHeldSpots).toEqual([]);
    expect(analytics.held).not.toHaveBeenCalled();
  });

  it('records the face a chosen order’s source holds, never face 1', async () => {
    const record = twoConstraintRecord();
    await state().foldOristudioCpDocument({
      lineIds: ALL,
      withOrder: {
        source: layerOrderSourceOf(source(4), snapshot().model),
        relations: Uint32Array.of(0, 1),
        record,
        press: markFoldPress(state()),
        figure: { sourceCpRevision: 0, provenance: {}, appearance: undefined },
        heldAt: null,
      },
    });
    expect(state().oristudioCpFoldedFigures[0]).toMatchObject({ startingFaceId: 4, heldAt: null });
    expect(named('startingFaceAt')).toEqual([]);
  });
});
