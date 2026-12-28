import type { SpreadPresentation } from '../../layer-spread/presentation';
import { prepareConnected } from '../../layer-spread/prepareConnected';
import type { PreparedConnectedSpread } from '../../layer-spread/connectedScene';
import { captureSpreadScene } from '../../layer-spread/settledSpreadPicture';
/**
 * A linked step's picture, captured (D2, D4, D5): the crease pattern itself,
 * the flat folded model, or the folded model in 3D — each made from the
 * creases its scope chooses today, and kept in the stored form a step holds.
 *
 * The kernel is injected ({@link CpCaptureRuntime}), so this module never
 * touches the wasm runtime or the store, and never folds anything into Edit:
 * a capture's figure is its own, freed when the picture is read.
 *
 * The primitives below are shared by the one-shot capture here (Link, Refresh)
 * and the Pose session, which holds a figure open and reads it again as it is
 * turned over, rotated or stepped to another solution.
 */
import type { CpSheetIndex } from '../../engine/oristudioCpSheetIndex';
import type {
  OristudioCpDocumentSnapshot,
  OristudioCpFold3dFoldResult,
  OristudioCpFold3dGivenOrder,
  OristudioCpFold3dRefusal,
  OristudioCpFold3dStepResult,
  OristudioCpFolded3dAuxLines,
  OristudioCpFoldedFigureModel,
  OristudioCpFoldedFigureState,
  OristudioCpFoldedPaperScene,
} from '../../engine/oristudioCpTypes';
import {
  defaultFolded3dCamera,
  folded3dFrameRadius,
  type FoldedFigureCamera,
} from '../../paper3d/folded3dCamera';
import { folded3dSceneStyleKey } from '../../paper3d/folded3dScene';
import {
  settledFolded3dFigureScene,
  type Folded3dSceneFold,
} from '../../cp-workspace/folded/folded3dStoredScene';
import type { SpatialSpread } from '../../cp-workspace/folded/foldedFigureSpread';
import { foldedFigureExportDocument } from '../../cp-workspace/folded/foldedFigureExport';
import { folded3dHasLayerOrder } from '../../cp-workspace/folded/foldedFigureState';
import { foldedFlatPaperScene } from '../../cp-workspace/folded/foldedFlatScene';
import type { LayerSpreadOptions } from '../../cp-workspace/folded/foldedLayerSpread';
import { resolveFoldRoute } from '../../cp-workspace/folded/foldRoute';
import type { HeldSpotEntry } from '../../cp-workspace/held/heldSpots';
import { heldStartingFace, type FoldHold } from '../../lib/cpFoldRuntime';
import {
  hasFoldedLayerOrder,
  readFoldedPicture,
  type CpFoldRuntime,
  type FoldedFigureState,
  type FoldedPicture,
} from '../../lib/creaseExportFold';
import type { Point } from '../../lib/geometry';
import type { LayerOrderLossCause } from '../../layer-order/host/hostEngineGateway';
import type { LayerOrderAttention } from '../../lib/layerOrder/layerOrderRecord';
import type { LayerOrderApplied } from '../../lib/layerOrder/layerOrderRequest';
import { foldAppliedOrderHeldAt, type AppliedHold } from '../../lib/layerOrder/layerOrderFold';
import type { PaperFrame } from '../../lib/layerOrder/paperFrame';
import {
  DEFAULT_FOLDED_MODEL,
  foldedFigureModelFromOrieditaMetadata,
} from '../../lib/orieditaNativeMetadata';
import type { PaperScene, ScenePoint } from '../../lib/paper/paperScene';
import {
  creasePatternSide,
  creasesFlipped,
  spreadFailedOf,
  spreadFailedRender,
  type DiagramCpRender,
  type DiagramCpScope,
  type DiagramCpSource,
  type DiagramCreasePatternRender,
  type DiagramFixedPicture,
  type DiagramFlatRender,
  type DiagramLayerSpread,
  type DiagramPaperFaces,
  type DiagramScenePicture,
  type DiagramSimulatedRender,
  type DiagramSimulatedView,
  type DiagramStyle,
} from '../document/diagramDocument';
import { storedCpSource, storedSceneJson } from '../document/diagramFile';
import { storedPaperFaces } from '../document/paperFacesFile';
import { diagramPaperStyle } from '../pictures/diagramPaperStyle';
import type { SheetFoldedOrder } from '../../simulator/foldedOrderMatch';
import { simulatorSceneStyleKey } from '../../simulator/simulatorExportTarget';
import type { SimulatorShape } from '../../simulator/simulatorShape';
import type { PaperStyle } from '../../lib/paper/paperStyle';
import type { CpSheetRegion } from '../../cp-workspace/sheets/cpSheetRegions';
import { digest } from '../pictures/pictureKey';
import { sanitizeSvg, SVG_STORED_MAX_BYTES, type SanitizeEnv } from '../upload/svgSanitize';
import {
  chooseStepCreases,
  creasesFingerprint,
  drawnLinesFingerprint,
  followedScope,
  type KnownCreases,
  type StepCreases,
} from './captureCreases';
import { creasesThumbnail } from './captureThumbnail';
import { CAPTURE_PX_PER_UNIT, storableScene, turnClockwise } from './captureGeometry';
import { foldHeldFlat, type HeldFlatRefusal, type ReheldOrderEngine } from './captureHold';
import type { SimulatedPaperMap } from './simulatedPoseCarry';
import { redrawnInFoldedOrder, redrawnShapeOf } from './simulatedShape';
import {
  finishedFoldCase,
  layerOrderDrawnIn,
  stepFoldedOrderOf,
  withoutFlatFold,
  type StepFoldedOrder,
} from './stepFoldedOrder';
import {
  foldsHeld,
  sheetHoldOf,
  stepFoldPlan,
  type StepFoldPlan,
  type StepHoldRequest,
} from './stepHold';
import {
  foldAppliedOrder,
  foldWithLayerOrder,
  routed3dLayerOrder,
  stepLayerOrderOf,
  type CaptureLayerOrderResolve,
  type LayerOrderShown,
  type StepLayerOrder,
} from './captureLayerOrder';
import { flatPaperFaces } from './capturePaperFaces';
import {
  carriedFlatPose,
  foldOfScene,
  type CarriedFlatPose,
  type PoseCarrySource,
} from './poseCarry';
import { creasePatternScene } from './creasePatternScene';

/**
 * The kernel calls a capture makes: Edit's fold runtime for flat figures, and
 * the 3D fold beside it. Bound to one fold run, so a Stop reaches it.
 */
export interface CpCaptureRuntime extends CpFoldRuntime {
  /** The 3D fold of `lineIds`, holding face `startingFace` (from 1) still, as `openFold` holds a flat one. */
  fold3d: (
    lineIds: number[],
    model: OristudioCpFoldedFigureModel | undefined,
    startingFace: number
  ) => Promise<OristudioCpFold3dFoldResult>;
  /**
   * {@link fold3d} with a layer order given with the creases (a 3D Send to
   * Edit from Fold), drawn rather than searched for, holding face
   * `startingFace` (from 1) still as {@link fold3d} does: the order names
   * the side of the paper each face lies on, not a frame, so it reads the
   * same whichever face holds still (`oristudio-cp`'s `folding3d/given.rs`).
   * Rejects with `fold_3d_given_order` when it does not fit them. Absent
   * where the kernel has no such call: a capture then searches.
   */
  fold3dWithOrder?: (
    lineIds: number[],
    order: OristudioCpFold3dGivenOrder,
    model: OristudioCpFoldedFigureModel | undefined,
    startingFace: number
  ) => Promise<OristudioCpFold3dFoldResult>;
  fold3dAnother: (handle: number) => Promise<OristudioCpFold3dStepResult>;
  /** The document's aux lines carried onto a 3D figure, or null when it has none. */
  aux3d: (handle: number) => Promise<OristudioCpFolded3dAuxLines | null>;
}

/** The most a stored scene may be, as the `sceneJson` string (D2's 2 MB guard). */
export const SCENE_BUDGET_BYTES = 2 * 1024 * 1024;

/**
 * A picture as a step stores it, or a scene too detailed to keep as vector,
 * which the caller turns into a bitmap (it needs a canvas, and this module
 * has none).
 */
export type CapturedPicture =
  | { kind: 'picture'; picture: DiagramScenePicture | DiagramFixedPicture }
  | {
      kind: 'over-budget';
      scene: PaperScene;
      paperScale: number | null;
      /** The fold drawn unspread for a Default spread its layers could not take, as a scene's (`spreadFailed`). */
      spreadFailed?: true;
    };

/**
 * The folded-figure model a capture folds with: the document's own (a reopened
 * Oriedita file keeps its colours, which a fold with no layer order is drawn
 * in), at rotation 0 and scale 1 — a step's pose is applied to the picture,
 * never to the fold — and on the side asked for.
 */
export function captureModel(
  document: OristudioCpDocumentSnapshot,
  side: 'front' | 'back'
): OristudioCpFoldedFigureModel {
  const base = foldedFigureModelFromOrieditaMetadata(document.metadata) ?? DEFAULT_FOLDED_MODEL;
  return { ...base, scale: 1, rotation: 0, state: sideState(side) };
}

export function sideState(side: 'front' | 'back'): OristudioCpFoldedFigureState {
  return side === 'back' ? 'Back1' : 'Front0';
}

/**
 * A scene in stored form, or over the budget. A flat fold's faces on the paper
 * go with it (`flatPaperFaces`), when the file can keep them; a bitmap has no
 * faces. They are not the picture, so they are not in its key: a capture that
 * adds them to a picture drawn the same changes no mark's place.
 */
export function storeScene(
  scene: PaperScene,
  paperScale: number | null,
  styleKey: string | null,
  faces?: DiagramPaperFaces
): CapturedPicture {
  const stored = storableScene(scene);
  const sceneJson = storedSceneJson(stored);
  if (sceneJson === null || stored.items.length === 0) {
    throw new Error('The capture produced nothing to draw');
  }
  if (sceneJson.length > SCENE_BUDGET_BYTES)
    return { kind: 'over-budget', scene: stored, paperScale };
  const paperFaces = faces ? storedPaperFaces(faces) : null;
  return {
    kind: 'picture',
    picture: {
      kind: 'scene',
      sceneJson,
      paperScale,
      styleKey,
      key: `scene-${digest(sceneJson)}`,
      ...(paperFaces !== null ? { paperFaces } : {}),
    },
  };
}

/**
 * The simulator's model of a step's region from a camera, in a style's light:
 * at rest (a {@link SimulateFlat} bound to the region, {@link flatStill}) or
 * where Pose's solver holds it now. Null when there is no model to draw.
 */
export type StillScene = (
  view: DiagramSimulatedView,
  style: PaperStyle
) => Promise<PaperScene | null>;

/** The flat sheet of a step's region, as a {@link StillScene}; absent with no simulator to ask. */
export function flatStill(
  simulateFlat: SimulateFlat | undefined,
  creases: StepCreases
): StillScene | undefined {
  return simulateFlat && ((view, style) => simulateFlat(creases.sheet, view, style));
}

/**
 * A step shown as Simulated: the simulator's model from the step's camera, as
 * a stored scene that records the simulator's light (D19) — one body for the
 * headless 0% and Pose's live solver, so the two cannot drift. Null when there
 * is no simulator to ask or the region has no model.
 */
export async function captureSimulated(
  still: StillScene | undefined,
  view: DiagramSimulatedView,
  style: DiagramStyle
): Promise<CapturedPicture | null> {
  if (!still) return null;
  const drawn = diagramPaperStyle(style);
  const scene = await still(view, drawn);
  return scene ? storeScene(scene, null, simulatorSceneStyleKey(drawn)) : null;
}

/**
 * The simulator as a capture outside Pose asks it for a sheet's picture: nothing is settled for it, nor
 * folded, but for the finished fold whose layer order it may be drawn in (`redrawnInFoldedOrder`).
 */
export interface SimulatedStills {
  /** The sheet flat, for a step shown as Simulated at 0%; absent, it cannot be captured. */
  simulateFlat?: SimulateFlat;
  /** The sheet in the positions a step keeps, for one given another step's view; absent, it cannot be. */
  simulateShape?: SimulateShape;
}

/**
 * A step shown as Simulated drawn again from its render's camera, which is
 * another step's now (Copy view from), its paper left where it was: in the
 * positions it keeps, or, at 0% with none, as its flat sheet. `not-kept` for a
 * model only Pose has (`redrawnOutsidePose`), or whose positions are of
 * another mesh of its sheet; null when the sheet has no model to simulate.
 * `foldedOrder` is what its finished fold stacks, for a render drawn in that
 * order (`redrawnInFoldedOrder`), where it was found; null, by depth.
 */
export async function recaptureSimulated(
  { simulateFlat, simulateShape }: SimulatedStills,
  creases: StepCreases,
  render: DiagramSimulatedRender,
  foldedOrder: StepFoldedOrder | null,
  style: DiagramStyle
): Promise<CapturedPicture | 'not-kept' | null> {
  const { view } = render;
  const shape = redrawnShapeOf(render);
  if (shape === 'not-kept') return shape;
  if (!shape) return captureSimulated(flatStill(simulateFlat, creases), view, style);
  const order = foldedOrder?.kind === 'order' ? foldedOrder.order : null;
  const scene =
    (await simulateShape?.(creases.sheet, shape, view, diagramPaperStyle(style), order)) ?? null;
  return scene === 'mismatch' ? 'not-kept' : captureSimulated(async () => scene, view, style);
}

/**
 * A simulated step that cannot take another step's view, its model not kept
 * (`recaptureSimulated`): folded, only Pose can take its picture again; at 0%
 * a Refresh draws its flat sheet.
 */
export function simulatedViewRefused({ foldPercent }: DiagramSimulatedRender): ViewRefused {
  return foldPercent > 0 ? { status: 'view-refused', needsPose: true } : { status: 'view-refused' };
}

/**
 * A crease-pattern picture, from the document alone: no fold. On the colour of
 * the side its render says, its paper turned over when the render turns it.
 */
export function captureCreasePattern(
  document: OristudioCpDocumentSnapshot,
  creases: StepCreases,
  render: DiagramCreasePatternRender
): CapturedPicture {
  const scene = creasePatternScene(document, creases, render.rotationDeg, {
    side: creasePatternSide(render),
    flipped: creasesFlipped(render),
  });
  return storeScene(scene, CAPTURE_PX_PER_UNIT, null);
}

/**
 * A held flat figure's picture, turned clockwise by `rotationDeg`: the
 * kernel's paper scene in whole faces, or — for a fold the kernel could not
 * order (`NoSolutions`, `Contradiction`), which it leaves at its transparent
 * development — that development as our own SVG, sanitized like an upload.
 * With a `spread` the paper scene's layers step apart on the turned picture,
 * every face kept, since a layer the drawer covers may now show an edge; the
 * development has no layers to spread and is drawn as it is.
 */
export async function readFlatPicture(
  runtime: CpFoldRuntime,
  handle: number,
  state: Pick<FoldedFigureState, 'displayStyle'>,
  rotationDeg: number,
  env?: SanitizeEnv,
  spread?: LayerSpreadOptions
): Promise<CapturedPicture> {
  return captureFlatPicture(
    await readFoldedPicture(runtime, handle, state.displayStyle),
    rotationDeg,
    env,
    spread
  );
}

/**
 * {@link readFlatPicture} of a figure already read: the turn and the spread
 * are the picture's, applied here with no call to the kernel, so a Pose
 * session that keeps what it read turns and spreads it again for nothing.
 * `faces: false` leaves the faces on the paper out: a preview drawn at every
 * move of a slider is never stored, and nothing anchors to it.
 */
export function flatPicture(
  { snapshot, scene }: FoldedPicture,
  rotationDeg: number,
  env?: SanitizeEnv,
  spread?: LayerSpreadOptions,
  { faces = true, connected }: { faces?: boolean; connected?: PreparedConnectedSpread } = {}
): CapturedPicture {
  if (scene && scene.faces.length > 0)
    return flatScenePicture(scene, rotationDeg, spread, { faces, connected });
  const page = foldedFigureExportDocument(snapshot, { showBackgroundColor: false, rotationDeg });
  if (!page) throw new Error('The folded figure produced nothing to draw');
  return { kind: 'picture', picture: fixedPicture(page.svg, env) };
}

/**
 * A flat fold's paper scene as a step stores it, turned clockwise by
 * `rotationDeg` at the capture scale, its layers spread when asked, with its
 * faces on the paper unless `faces: false`. The kernel's own scene, or any in
 * its shape and units — a Fold state's (`diagram/fold/foldStepPicture.ts`) —
 * so every flat picture a step holds is drawn, measured and anchored alike.
 */
export function flatScenePicture(
  scene: OristudioCpFoldedPaperScene,
  rotationDeg: number,
  spread?: LayerSpreadOptions,
  {
    faces = true,
    connected,
    resolved,
    presentation,
  }: {
    faces?: boolean;
    connected?: PreparedConnectedSpread;
    resolved?: PaperScene;
    presentation?: SpreadPresentation;
  } = {}
): CapturedPicture {
  const turn = turnClockwise(rotationDeg);
  const toScenePx = (point: Point): ScenePoint => {
    const turned = turn(point);
    return [turned.x * CAPTURE_PX_PER_UNIT, turned.y * CAPTURE_PX_PER_UNIT];
  };
  const flat =
    resolved ??
    foldedFlatPaperScene(scene, {
      connected,
      presentation,
      markHidden: !spread,
      toScenePx,
      scale: CAPTURE_PX_PER_UNIT,
      ...(spread ? { spread } : {}),
    });
  const paperFaces = faces ? flatPaperFaces(scene, toScenePx, CAPTURE_PX_PER_UNIT) : null;
  if (paperFaces && connected && spread?.kind === 'connected') {
    paperFaces.drawn = connected.source.input.faces.map((_, face) => {
      const item = flat.items.find((item) => item.kind === 'face' && item.face === face);
      return item?.kind === 'face' ? item.rings[0]!.map((p) => [...p] as [number, number]) : [];
    });
    paperFaces.triangles = connected.source.input.faces.map(() => []);
    connected.source.input.triangles.forEach((triangle, index) => {
      const face = connected.source.input.triangleFaces[index]!;
      const ring = connected.source.input.faces[face]!;
      paperFaces.triangles![face]!.push(
        triangle.map((v) => ring.indexOf(v)) as [number, number, number]
      );
    });
  }
  const spatial = spread?.kind === 'connected' && connected && presentation?.kind === 'perspective';
  return storeScene(
    flat,
    spatial ? null : CAPTURE_PX_PER_UNIT,
    null,
    spatial ? undefined : (paperFaces ?? undefined)
  );
}

/**
 * Our own SVG as a step keeps it: sanitized as an upload is (D7), its ids
 * prefixed with its key, so the file's validator reads back the same bytes.
 */
export function fixedPicture(svg: string, env?: SanitizeEnv): DiagramFixedPicture {
  const key = `fixed-${digest(svg)}`;
  const result = sanitizeSvg(svg, { idPrefix: key, mode: 'load', env });
  if (!result.ok) throw new Error(`The folded figure's drawing did not sanitize: ${result.error}`);
  if (result.svg.length > SVG_STORED_MAX_BYTES)
    throw new Error('The folded figure is too detailed to keep');
  return {
    kind: 'fixed',
    svg: result.svg,
    widthPx: result.widthPx,
    heightPx: result.heightPx,
    key,
  };
}

/**
 * A 3D figure's picture at a camera, in the diagram's light: the window's
 * scene (`folded3dFigureScene`), built at the space Edit stores a figure in.
 * Its scale is approximate — the camera has perspective — so it carries no
 * paper scale, and is fitted to its cell (D10). It records the light it was
 * built under, so a change of style can say it needs refreshing (D5).
 *
 * The fold is an Edit figure's, or a Fold state's spatial payload — Edit's
 * render model with Fold's order as its stacks — which passed Edit's gate
 * (`foldStep3dPicture.ts`): one path for both. `signal` stops it, rejecting
 * with an `AbortError`: before a picture at rest is built, which then runs to
 * its end, and while a spread is solved or drawn (`settledFolded3dFigureScene`).
 */
export async function capture3dPicture(
  fold: { snapshot: Folded3dSceneFold; render: OristudioCpFold3dStepResult['render'] },
  camera: FoldedFigureCamera,
  style: DiagramStyle,
  aux: OristudioCpFolded3dAuxLines | null,
  spread?: SpatialSpread,
  signal?: AbortSignal
): Promise<CapturedPicture> {
  if (signal?.aborted) throw new DOMException('Capture cancelled', 'AbortError');
  const drawn = diagramPaperStyle(style);
  const scene = await settledFolded3dFigureScene(
    {
      camera,
      displayStyle: 'Paper5',
      folded3d: fold.snapshot,
      spread,
      frameRadius: folded3dFrameRadius(fold.render),
    },
    fold.render,
    { style: drawn, space: 'document', markHidden: true, aux },
    signal
  );
  if (!scene) throw new Error('The folded figure produced nothing to draw');
  // A raster fallback is a transient scene, never raw SVG stored in a file.
  // The existing keptPicture boundary turns it into a validated PNG asset.
  if (scene.items.some((item) => item.kind === 'markup'))
    return { kind: 'over-budget', scene, paperScale: null };
  return storeScene(scene, null, folded3dSceneStyleKey(drawn));
}

/**
 * The 3D render a flat request turns into when its creases fold in 3D, and
 * back: a flat fold started so has its layers spread by `spread` (13g).
 */
function renderForRoute(
  render: DiagramCpRender,
  route: 'flat' | 'spatial',
  spread: DiagramLayerSpread | undefined
): DiagramCpRender {
  if (render.mode === 'crease-pattern' || render.mode === 'simulated' || render.mode === 'defox')
    return render;
  if (route === 'flat') {
    return render.mode === 'folded-flat'
      ? render
      : {
          mode: 'folded-flat',
          side: render.side,
          rotationDeg: 0,
          foldCase: 1,
          ...(spread ? { spread } : {}),
        };
  }
  if (render.mode === 'folded-3d') return render;
  return { mode: 'folded-3d', side: render.side, camera: defaultCaptureCamera(render.side) };
}

/**
 * The layer order Fold sent with a pattern's creases (a 3D Send to Edit), as
 * the Edit figure of the send keeps it, for the creases a capture folds by
 * their line ids; null when no figure holds one for exactly those creases.
 */
export type CaptureGivenOrder = (lineIds: readonly number[]) => OristudioCpFold3dGivenOrder | null;

/**
 * A capture's 3D fold of `lineIds`, holding face `startingFace` (from 1)
 * still (`heldStartingFace`): in the layer order Fold sent with them, drawn
 * as Edit's figure of the send draws it (`folded_figure_fold_3d_with_order`,
 * `implementation-plans/fold-3d-folds.md`, "Send to Edit"), where one was
 * sent; Edit's own search otherwise, or where the order no longer fits the
 * creases (an edit since: `fold_3d_given_order`). Either way from the same
 * face, so a step's 3D picture holds what its flat one would. Any other
 * failure is the capture's.
 */
export async function capture3dFold(
  runtime: CpCaptureRuntime,
  lineIds: number[],
  model: OristudioCpFoldedFigureModel,
  startingFace: number,
  order: OristudioCpFold3dGivenOrder | null
): Promise<OristudioCpFold3dFoldResult> {
  if (order && runtime.fold3dWithOrder) {
    try {
      return await runtime.fold3dWithOrder(lineIds, order, model, startingFace);
    } catch (error) {
      const code =
        error && typeof error === 'object' && 'code' in error
          ? (error as { code: unknown }).code
          : null;
      if (code !== 'fold_3d_given_order') throw error;
    }
  }
  return runtime.fold3d(lineIds, model, startingFace);
}

/** The camera a new 3D picture is taken from: Edit's, from the side asked for. */
export function defaultCaptureCamera(side: 'front' | 'back'): FoldedFigureCamera {
  return defaultFolded3dCamera(undefined, sideState(side));
}

/**
 * The simulator's flat sheet for a sheet, from a camera, in a style's light
 * (`SimulatorWorkerApi.flatScene`), bound to the sheet's own simulation mesh
 * and the store's worker; null when the sheet has no model to simulate (D19).
 */
export type SimulateFlat = (
  sheet: CpSheetRegion,
  view: DiagramSimulatedView,
  style: PaperStyle
) => Promise<PaperScene | null>;

/**
 * The simulator's model of a sheet in the positions a step saved, from a
 * camera, in a style's light, its layers in the order of its finished fold
 * (`simulated-folded-order.md`) or, for null, by depth
 * (`SimulatorWorkerApi.shapeScene`), bound as {@link SimulateFlat} is.
 * `mismatch` for positions of another mesh than the sheet has now; null when
 * it has no model to simulate.
 */
export type SimulateShape = (
  sheet: CpSheetRegion,
  shape: SimulatorShape,
  view: DiagramSimulatedView,
  style: PaperStyle,
  foldedOrder: SheetFoldedOrder | null
) => Promise<PaperScene | 'mismatch' | null>;

/**
 * Where a sheet's paper is in the simulator's model of it, in the positions a
 * step saved or, for none, flat: what its view is carried by
 * (`simulatedPoseCarry.ts`), bound as {@link SimulateFlat} is and answering as
 * {@link SimulateShape} does.
 */
export type SimulatePaper = (
  sheet: CpSheetRegion,
  shape: SimulatorShape | null
) => Promise<SimulatedPaperMap | 'mismatch' | null>;

/**
 * The paper a sheet's own faces cover: its outline, less any hole they leave —
 * an empty border loop inside it, wherever the kernel certifies the faces.
 * Null when the faces cannot be built, and the outline is the paper.
 */
export type SheetPaper = (sheet: CpSheetRegion) => Promise<Point[][] | null>;

/** `creases` with the paper its sheet's faces cover, where it can be had. */
export async function withSheetPaper(
  creases: StepCreases,
  sheetPaper: SheetPaper | undefined
): Promise<StepCreases> {
  const paper = sheetPaper ? await sheetPaper(creases.sheet) : null;
  return paper && paper.length > 0 ? { ...creases, paper } : creases;
}

/**
 * A layer order a step's capture draws (H7): the record its source keeps,
 * restored through the host engine; or one the dialog just applied, folded as
 * it is. Absent, a flat fold is captured exactly as it always was.
 */
export type CaptureLayerOrder =
  | {
      kind: 'record';
      /** The record, as the step's source keeps it (`DiagramCpSource.layerOrder`). */
      json: string;
      resolve: CaptureLayerOrderResolve;
      /** The capture's fold run's Stop, which ends the resolve too. */
      stop?: AbortSignal;
    }
  | {
      kind: 'applied';
      applied: LayerOrderApplied;
      /** The step's paper frame the dialog's record was made in (`stepFoldSource`). */
      frame: PaperFrame;
      /** Where the dialog's Hold still pin moved the step's hold: the order is folded from that face (P5). */
      held?: AppliedHold;
    };

export interface CaptureStepRequest extends SimulatedStills {
  /** The document snapshot the capture starts from, and is fingerprinted against. */
  document: OristudioCpDocumentSnapshot;
  /** The asset `document` is kept in, for a step's own pattern; absent for the open one. */
  pattern?: string;
  /** The sheet index, for a segment scope; null while it is not ready. */
  sheets: CpSheetIndex | null;
  scope: DiagramCpScope;
  /**
   * What the step remembers of its creases, so its sheet is found after a
   * move; absent for a link made now, to a sheet in its place.
   */
  known?: KnownCreases | null;
  render: DiagramCpRender;
  /**
   * `render` has another step's view and layer spread (`applyView.ts`), which
   * a step takes as Pose's `apply-view` has it take them (`linkedPose.ts`):
   * only while its creases fold the way it is shown, and in 3D without a
   * spread where the fold has no layer order, which leaves no layers to
   * spread; shown as Simulated, in the positions it keeps, which stay with it
   * (`recaptureSimulated`), and in its finished fold's layer order where it is
   * set to be. Absent, the render is the step's own.
   */
  viewApplied?: true;
  /**
   * The poses the step remembers for its other ways of showing (D19): its
   * flat one says which layer order finishes a simulation given a view
   * (`finishedFoldCase`). Absent, the kernel's first does.
   */
  remembered?: DiagramCpSource['remembered'];
  style: DiagramStyle;
  /** A sheet's paper, holes included, for a crease-pattern picture; absent, its outline. */
  sheetPaper?: SheetPaper;
  /**
   * The spread a flat fold started here takes — one asked as 3D whose creases
   * now fold flat (13g: on by default, `spreadStartsFor`); absent, none.
   */
  spreadStart?: DiagramLayerSpread;
  env?: SanitizeEnv;
  /**
   * The step's layer order (H7): carried on the new source whatever it
   * shows, and drawn when it folds flat. Absent for a step with none, and
   * for a link to a pattern, which starts without.
   */
  layerOrder?: CaptureLayerOrder;
  /**
   * For a step starting its flat pose afresh, the step before's page
   * (`poseCarryFor`): folded flat, the step takes the pose that keeps the
   * most paper where that step showed it, not `render`'s side and turn.
   * Absent for every capture of a pose the step has: a Refresh, a Relink,
   * a pose it remembers.
   */
  carry?: PoseCarrySource | null;
  /**
   * The face its fold holds still (`stepHold.ts`): a link made now records
   * its sheet's; Refresh and the captures outside Pose bring the step to it;
   * the Layer order dialog's Apply keeps the step's own.
   */
  hold: StepHoldRequest;
  /** Every sheet's picked spot, as Edit keeps them (`oristudioCpHeldSpots`); none for a document of the caller's own. */
  heldSpots: readonly HeldSpotEntry[];
  /**
   * The host engine, for a fold moved to another face whose step keeps no
   * record: a record of no constraints of the order it shows
   * (`captureHold.ts`). Absent, none can be made, and a move whose fold may
   * show another order is refused (`order-not-kept`).
   */
  reheld?: ReheldOrderEngine;
  /**
   * The layer order Fold sent with the creases, when an Edit figure of a 3D
   * Send to Edit holds one: a 3D fold of them is drawn in it rather than
   * searched for (`capture3dFold`), from the face `hold` names. Absent,
   * every 3D capture searches.
   */
  givenOrder?: CaptureGivenOrder;
}

/**
 * Another step's view, which a step cannot take as it is shown now (Copy view
 * from's Apply): its creases fold another way than when it was posed, or it
 * is shown another way. Nothing is written; a Refresh first, or Pose.
 */
export interface ViewRefused {
  status: 'view-refused';
  /** It is shown as Simulated, and only Pose has the model it was drawn from ({@link simulatedViewRefused}). */
  needsPose?: true;
}

export type CaptureStepResult =
  | {
      status: 'captured';
      /** The step's new source: its fingerprint, thumbnail and render as captured. */
      source: DiagramCpSource;
      captured: CapturedPicture;
      /** How the carry went, when one was asked and the step folded flat (`carriedFlatPose`). */
      carried?: CarriedFlatPose;
      /** The fold found no layer order, and the picture is its transparent development. */
      noLayerOrder: boolean;
      /**
       * What the step's layer order record says after it: its summary when
       * some of its constraints need a look — left out, split or gone, or
       * waiting for creases that fold in 3D — and null when none do or the
       * step has none.
       */
      attention: LayerOrderAttention | null;
    }
  /**
   * The step's record could not be drawn (D10): it clashes now, ran out of
   * time, or the engine was not there. The step keeps its picture, and its
   * source keeps `layerOrder`, flagged with `attention`.
   */
  | { status: 'needs-attention'; layerOrder: string; attention: LayerOrderAttention }
  /**
   * An order the Layer order dialog applied that the kernel cannot draw
   * (D3), or the order a step shows, which the kernel would not fold from
   * the face its sheet holds now: nothing changes, and no record is written.
   * `unheld`: the face the dialog's pin picked, which the kernel could not
   * hold the step's creases by.
   */
  | { status: 'order-refused'; unheld?: true }
  /**
   * A step moved to the face its sheet holds now, whose fold may show
   * another order than its picture's, and no record of that order could be
   * made (`captureHold.ts`): drawn without one, nothing would fold it again.
   * Nothing changes: the step keeps its picture and its face, out of date.
   */
  | { status: 'order-not-kept' }
  /**
   * The host engine was not there to restore the step's record — offline
   * (`unavailable`), or it crashed: nothing was checked, and nothing changes.
   */
  | { status: 'layer-order-lost'; cause: LayerOrderLossCause }
  /** Stopped while the step's layer order was being restored. */
  | { status: 'stopped' }
  /** Asked to take another step's view (`viewApplied`), which it cannot. */
  | ViewRefused
  | { status: 'missing' }
  | { status: 'unknown' }
  | { status: 'refused'; refusal: OristudioCpFold3dRefusal }
  /** Shown as Simulated above 0%: settled by the solver Pose holds, never headless. */
  | { status: 'needs-pose' }
  /** Shown as Simulated, and the region has no model the simulator can fold. */
  | { status: 'unavailable' };

/**
 * A render as a capture of the flat sheet stores it: without Pose's stored
 * positions, which were the picture's this capture replaces (Refresh and
 * Refresh All ask with the step's render as it stands, Relink with it at 0%).
 */
function withoutPoseMesh(render: DiagramCpRender): DiagramCpRender {
  if (render.mode !== 'simulated' || render.shape === undefined) return render;
  const { shape: _mesh, ...fresh } = render;
  return fresh;
}

/**
 * Capture a step's picture once, start to finish: choose its creases, fold
 * them if its render folds, read the picture, free the figure.
 *
 * The render follows the creases: a flat request whose creases now have a
 * partial fold is captured in 3D at the default camera, and a 3D one whose
 * creases are all full folds is captured flat — each folder refuses the
 * other's input. A flat request for a solution past the last one found keeps
 * the last.
 *
 * A step with a layer order (H7) keeps it on every source made here; a flat
 * fold of it is drawn in its order (`captureInLayerOrder`), or not at all
 * (`needs-attention`), and a 3D one flags it as waiting. With none, every
 * kernel call is the one it always was, in its order.
 */
export async function captureStep(
  runtime: CpCaptureRuntime,
  request: CaptureStepRequest
): Promise<CaptureStepResult> {
  const { document, style, env, sheets } = request;
  // Saved Defox layer orders cannot be refreshed from an edited CP. Show As explicitly replaces the saved view.
  if (request.render.mode === 'defox') return { status: 'needs-pose' };
  // A sheet cannot be looked for before the index is ready.
  if (!sheets) return { status: 'unknown' };
  const choice = chooseStepCreases(document, request.scope, sheets, request.known ?? null);
  if (choice.status !== 'found') return choice;
  const { creases } = choice;
  const thumbnail = creasesThumbnail(document, creases);
  // Found where it moved to, the link follows it.
  const scope = followedScope(request.scope, creases);
  // The record the step keeps, carried on every source a capture makes; null for none.
  const kept =
    request.layerOrder?.kind === 'record' ? stepLayerOrderOf(request.layerOrder.json) : null;
  // The face its fold holds still, and what its source records of it (`stepHold.ts`).
  const plan = stepFoldPlan(
    request.hold,
    sheetHoldOf(document, sheets, creases, request.heldSpots)
  );
  const source = (
    render: DiagramCpRender,
    layerOrder: StepLayerOrder | null = kept
  ): DiagramCpSource => {
    const drawnFingerprint = drawnLinesFingerprint(creases, render);
    const held = foldsHeld(render) ? plan.held : plan.kept;
    const stored = storedCpSource({
      kind: 'cp',
      ...(request.pattern !== undefined ? { pattern: request.pattern } : {}),
      scope,
      fingerprint: creasesFingerprint(creases, render),
      ...(drawnFingerprint ? { drawnFingerprint } : {}),
      thumbnail,
      // Given another step's view, it is drawn in the positions it keeps, and goes on keeping them.
      render: request.viewApplied ? render : withoutPoseMesh(render),
      ...(layerOrder ? { layerOrder: layerOrder.json } : {}),
      ...(held ? { held } : {}),
    });
    if (!stored) throw new Error('The capture made a link the file cannot read');
    return stored;
  };
  /**
   * A picture that folds nothing flat: the record goes with it as it is,
   * nothing checked; flagged waiting for creases that fold in 3D; or as a
   * simulated picture drawn in it says (`layerOrderDrawnIn`).
   */
  const unfolded = (
    render: DiagramCpRender,
    picture: CapturedPicture,
    layerOrder?: StepLayerOrder | null
  ): CaptureStepResult => ({
    status: 'captured',
    source: source(render, layerOrder),
    captured: picture,
    noLayerOrder: false,
    attention: layerOrder?.record.attention ?? null,
  });

  if (request.render.mode === 'crease-pattern') {
    const picture = captureCreasePattern(
      document,
      await withSheetPaper(creases, request.sheetPaper),
      request.render
    );
    return unfolded(request.render, picture);
  }

  if (request.render.mode === 'simulated') {
    if (request.viewApplied) {
      const order = redrawnInFoldedOrder(request.render)
        ? await readFoldedOrder(runtime, request, creases.foldLineIds, plan, kept)
        : null;
      if (order && 'status' in order) return order;
      const picture = await recaptureSimulated(request, creases, request.render, order, style);
      if (picture === 'not-kept') return simulatedViewRefused(request.render);
      return picture
        ? unfolded(request.render, picture, layerOrderDrawnIn(kept, order))
        : { status: 'unavailable' };
    }
    // A fold % above 0 is a solver's settling, which only a Pose holds (D19).
    if (request.render.foldPercent > 0) return { status: 'needs-pose' };
    const picture = await captureSimulated(
      flatStill(request.simulateFlat, creases),
      request.render.view,
      style
    );
    return picture ? unfolded(request.render, picture) : { status: 'unavailable' };
  }

  const route = resolveFoldRoute(document, creases.foldLineIds);
  if (route.kind === 'none') return { status: 'missing' };
  const render = renderForRoute(request.render, route.kind, request.spreadStart);
  if (request.viewApplied && render.mode !== request.render.mode) return { status: 'view-refused' };

  if (render.mode === 'folded-3d') {
    // Folded front up: a 3D figure's side is where the camera stands, and the
    // camera is the render's (`antipodalCamera`), as in Edit. From the face the
    // step holds, in the order Fold sent with the creases, where it sent one,
    // as Edit's figure of the send is.
    const face = await heldStartingFace(runtime, route.lineIds, plan.now);
    const order = request.givenOrder?.(route.lineIds) ?? null;
    const result = await capture3dFold(
      runtime,
      route.lineIds,
      captureModel(document, 'front'),
      face,
      order
    );
    if (result.status === 'refused') return { status: 'refused', refusal: result.refusal };
    const { spread: _given, ...unspread } = render;
    const shown: typeof render =
      request.viewApplied && !folded3dHasLayerOrder(result.snapshot) ? unspread : render;
    try {
      const aux = await runtime.aux3d(result.handle);
      // Its record waits for the creases to fold flat again (D13).
      return unfolded(
        shown,
        await capture3dPicture(result, shown.camera, style, aux, shown.spread),
        kept && routed3dLayerOrder(kept)
      );
    } finally {
      await runtime.free(result.handle);
    }
  }

  if (render.mode !== 'folded-flat') throw new Error('unreachable: the render was routed');
  if (request.layerOrder) {
    return captureInLayerOrder(
      runtime,
      request.layerOrder,
      kept,
      route.lineIds,
      captureModel(document, render.side),
      {
        render,
        env,
        source,
        hold: plan.now,
      }
    );
  }
  /**
   * The creases folded flat on a side from the face the step holds, at its
   * case — the kernel's own order, or the order it showed moved to another
   * face (`foldHeldFlat`) — with its picture; or why that move was not drawn.
   */
  const foldFlat = async (side: 'front' | 'back') => {
    const folded = await foldHeldFlat(
      runtime,
      plan,
      route.lineIds,
      captureModel(document, side),
      render.foldCase,
      request.reheld
    );
    if (folded.kind !== 'folded') return folded;
    try {
      return {
        ...folded,
        picture: await readFoldedPicture(runtime, folded.handle, folded.state.displayStyle),
      };
    } catch (error) {
      await runtime.free(folded.handle);
      throw error;
    }
  };
  const first = await foldFlat(render.side);
  if (first.kind !== 'folded') return notMoved(first);
  let held = first;
  try {
    let posed: DiagramFlatRender = render;
    // A fresh flat pose starts where the step before left the paper: turned, and over onto the other side when it must be.
    const fold = request.carry && held.picture.scene ? foldOfScene(held.picture.scene) : null;
    let carried =
      request.carry && fold ? carriedFlatPose(request.carry, fold, render.side) : undefined;
    if (carried?.status === 'carried') {
      const onto = carried.side === render.side ? held : await foldFlat(carried.side);
      if (onto.kind === 'folded') {
        if (onto !== held) {
          await runtime.free(held.handle);
          held = onto;
        }
        posed = { ...render, side: carried.side, rotationDeg: carried.rotationDeg };
      } else {
        // The other side would not fold from the face it holds: the pose asked, as if nothing were carried.
        carried = undefined;
      }
    }
    const { state, foldCase, picture } = held;
    const captured = await captureFlatPicture(
      picture,
      posed.rotationDeg,
      env,
      posed.spread,
      posed.presentation
    );
    const noLayerOrder = !hasFoldedLayerOrder(state) || !picture.scene?.faces.length;
    const drawn = capturedSpreadFailed(captured) ? spreadFailedRender(posed) : posed;
    // A record a move to another face made of the order it kept, carried from here on.
    return {
      status: 'captured',
      source: source({ ...drawn, foldCase }, held.layerOrder),
      captured,
      ...(carried ? { carried } : {}),
      noLayerOrder,
      attention: null,
    };
  } finally {
    await runtime.free(held.handle);
  }
}

/** What a capture says of a fold moved to another face that was not drawn ({@link HeldFlatRefusal}): nothing changes. */
function notMoved(refusal: HeldFlatRefusal): CaptureStepResult {
  switch (refusal.kind) {
    case 'refused':
      return { status: 'order-refused' };
    case 'unrecorded':
      return { status: 'order-not-kept' };
    case 'lost':
      return { status: 'layer-order-lost', cause: refusal.cause };
    case 'stopped':
      return { status: 'stopped' };
  }
}

/**
 * A flat fold's picture, its layers spread when asked; a Default spread its
 * layers could not take is drawn unspread and marked so
 * (`connectedFlatPicture`, `spreadFailedPicture`). Cold capture prepares
 * once; subsequent amount/camera edits use the shared cache.
 */
export async function captureFlatPicture(
  picture: FoldedPicture,
  rotationDeg: number,
  env?: SanitizeEnv,
  spread?: LayerSpreadOptions,
  presentation?: SpreadPresentation
): Promise<CapturedPicture> {
  if (spread?.kind !== 'connected' || !picture.scene)
    return flatPicture(picture, rotationDeg, env, spread);
  const lease = prepareConnected(picture.scene);
  try {
    const spreadPicture = await connectedFlatPicture(
      picture.scene,
      rotationDeg,
      spread,
      lease.promise,
      presentation
    );
    return spreadPicture.kind === 'spread'
      ? spreadPicture.captured
      : spreadFailedPicture(flatPicture(picture, rotationDeg, env));
  } finally {
    lease.release();
  }
}

/**
 * A flat fold's picture drawn unspread for a Default spread its layers could
 * not take, marked so (`DiagramScenePicture.spreadFailed`): its step keeps
 * the spread, says it failed, and offers another kind.
 */
export function spreadFailedPicture(captured: CapturedPicture): CapturedPicture {
  if (captured.kind === 'over-budget') return { ...captured, spreadFailed: true };
  const { picture } = captured;
  return picture.kind === 'scene'
    ? { kind: 'picture', picture: { ...picture, spreadFailed: true } }
    : captured;
}

/** Whether a capture is a flat fold drawn unspread for a Default spread its layers could not take. */
export function capturedSpreadFailed(captured: CapturedPicture): boolean {
  return captured.kind === 'over-budget'
    ? captured.spreadFailed === true
    : spreadFailedOf(captured.picture);
}

/** A flat fold's picture spread by Default, or why its layers could not be spread. */
export type ConnectedFlatPicture =
  | { kind: 'spread'; captured: CapturedPicture; connected: PreparedConnectedSpread }
  | { kind: 'failed'; cause: unknown };

/**
 * A flat fold's picture spread by Default, from its solve (`solve`, a lease's)
 * and its clip (`captureFlatScenePicture`) — or `failed`, with why, when
 * its layers could not be spread: the solve or the clip failed, over a
 * resource limit, out of time, the worker gone. A step is not refused its
 * picture for its spread: the caller draws the fold unspread, marked so
 * (`spreadFailedPicture`), and keeps the spread (`spreadFailedRender`), for
 * the step to say it failed and offer another kind.
 */
export async function connectedFlatPicture(
  scene: OristudioCpFoldedPaperScene,
  rotationDeg: number,
  spread: LayerSpreadOptions,
  solve: Promise<PreparedConnectedSpread>,
  presentation?: SpreadPresentation
): Promise<ConnectedFlatPicture> {
  try {
    const connected = await solve;
    return {
      kind: 'spread',
      captured: await captureFlatScenePicture(scene, rotationDeg, spread, connected, presentation),
      connected,
    };
  } catch (cause) {
    return { kind: 'failed', cause };
  }
}

/** Live poses share this geometry with the capture worker. */
export function flatSceneCanvas(
  scene: OristudioCpFoldedPaperScene,
  rotationDeg: number,
  spread: LayerSpreadOptions,
  connected: PreparedConnectedSpread,
  presentation?: SpreadPresentation
): PaperScene {
  const turn = turnClockwise(rotationDeg);
  return foldedFlatPaperScene(scene, {
    markHidden: false,
    live: true,
    connected,
    spread,
    presentation,
    scale: CAPTURE_PX_PER_UNIT,
    toScenePx: (p) => {
      const at = turn(p);
      return [at.x * CAPTURE_PX_PER_UNIT, at.y * CAPTURE_PX_PER_UNIT];
    },
  });
}

/**
 * A spread step's picture, captured by the shared capture stage
 * (`captureSpreadScene`): clipped, or — too complex to clip in time — over the
 * budget, for the store to keep as a bitmap in the diagram's pens
 * (`keptPicture`), never painted in painter's order.
 */
export async function captureFlatScenePicture(
  scene: OristudioCpFoldedPaperScene,
  rotationDeg: number,
  spread: LayerSpreadOptions,
  connected: PreparedConnectedSpread,
  presentation?: SpreadPresentation
): Promise<CapturedPicture> {
  const captured = await captureSpreadScene(
    flatSceneCanvas(scene, rotationDeg, spread, connected, presentation)
  );
  if (captured.kind === 'over-budget') {
    return {
      kind: 'over-budget',
      scene: captured.scene,
      paperScale: presentation?.kind === 'perspective' ? null : CAPTURE_PX_PER_UNIT,
    };
  }
  return flatScenePicture(scene, rotationDeg, spread, {
    connected,
    presentation,
    resolved: captured.scene,
  });
}

/** A flat fold in the order of the step's record, restored onto its creases, from the face it holds. */
async function foldInRecord(
  runtime: CpCaptureRuntime,
  { resolve, stop }: Extract<CaptureLayerOrder, { kind: 'record' }>,
  kept: StepLayerOrder | null,
  lineIds: number[],
  model: OristudioCpFoldedFigureModel,
  hold: FoldHold
): Promise<LayerOrderShown> {
  if (!kept) throw new Error('The step’s layer order does not read');
  const face = await heldStartingFace(runtime, lineIds, hold);
  return foldWithLayerOrder(runtime, lineIds, model, face, kept, resolve, stop);
}

/** What a capture says of a record that was not drawn: the step keeps its picture, the record flagged if it was checked. */
function recordNotShown(shown: Exclude<LayerOrderShown, { kind: 'shown' }>): CaptureStepResult {
  switch (shown.kind) {
    case 'cancelled':
      return { status: 'stopped' };
    case 'lost':
      return { status: 'layer-order-lost', cause: shown.cause };
    case 'kept':
      return {
        status: 'needs-attention',
        layerOrder: shown.layerOrder.json,
        attention: shown.attention,
      };
  }
}

/**
 * What a simulated step's finished fold stacks, for its picture to be drawn in
 * (`simulated-folded-order.md`): its creases folded flat as Pose folds them for
 * its live view, in the step's record or the kernel's order its flat pose is
 * in, and freed once read. Or why its record was not drawn, as for a flat fold
 * captured in it: a picture by depth would not be what the step is set to show.
 */
async function readFoldedOrder(
  runtime: CpCaptureRuntime,
  request: CaptureStepRequest,
  scopedLineIds: readonly number[],
  plan: StepFoldPlan,
  kept: StepLayerOrder | null
): Promise<StepFoldedOrder | CaptureStepResult> {
  const { document, layerOrder } = request;
  const route = resolveFoldRoute(document, scopedLineIds);
  if (route.kind !== 'flat') return withoutFlatFold(route);
  const model = captureModel(document, 'front');
  let state: FoldedFigureState;
  let attention: LayerOrderAttention | null = null;
  if (layerOrder?.kind === 'record') {
    const shown = await foldInRecord(runtime, layerOrder, kept, route.lineIds, model, plan.now);
    if (shown.kind !== 'shown') return recordNotShown(shown);
    ({ state, attention } = shown);
  } else {
    const foldCase = finishedFoldCase(request);
    const folded = await foldHeldFlat(
      runtime,
      plan,
      route.lineIds,
      model,
      foldCase,
      request.reheld
    );
    if (folded.kind !== 'folded') return notMoved(folded);
    state = { ...folded.state, handle: folded.handle };
  }
  try {
    return stepFoldedOrderOf(
      hasFoldedLayerOrder(state) ? await runtime.paperScene(state.handle) : null,
      attention
    );
  } finally {
    await runtime.free(state.handle);
  }
}

/**
 * A flat fold drawn in a layer order (H7): the step's record, restored onto
 * the creases as they are now, or the order the dialog just applied. Drawn,
 * the new source carries the record of the order shown; not drawn, the step
 * keeps its picture, and its record comes back flagged (D10).
 */
async function captureInLayerOrder(
  runtime: CpCaptureRuntime,
  layerOrder: CaptureLayerOrder,
  kept: StepLayerOrder | null,
  lineIds: number[],
  model: OristudioCpFoldedFigureModel,
  {
    render,
    env,
    source,
    hold,
  }: {
    render: DiagramFlatRender;
    env: SanitizeEnv | undefined;
    source: (render: DiagramCpRender, layerOrder: StepLayerOrder | null) => DiagramCpSource;
    /** What a record's fold holds still; an applied order's source names its own face. */
    hold: FoldHold;
  }
): Promise<CaptureStepResult> {
  let shown: LayerOrderShown;
  if (layerOrder.kind === 'applied') {
    const { applied, frame, held } = layerOrder;
    const folded = held
      ? await foldAppliedOrderHeldAt(runtime, applied, model, frame, held)
      : await foldAppliedOrder(runtime, applied, model, frame);
    // The face the pin picked, which the kernel could not hold these creases by: nothing is written.
    if (folded.kind === 'unheld') return { status: 'order-refused', unheld: true };
    shown = folded;
  } else {
    shown = await foldInRecord(runtime, layerOrder, kept, lineIds, model, hold);
  }
  // The dialog's order, refused by the kernel: nothing to keep, flagged or not (D3).
  if (shown.kind === 'kept' && layerOrder.kind === 'applied') return { status: 'order-refused' };
  if (shown.kind !== 'shown') return recordNotShown(shown);
  const { state } = shown;
  try {
    const picture = await readFoldedPicture(runtime, state.handle, state.displayStyle);
    const captured = await captureFlatPicture(
      picture,
      render.rotationDeg,
      env,
      render.spread,
      render.presentation
    );
    const noLayerOrder = !hasFoldedLayerOrder(state) || !picture.scene?.faces.length;
    // The case the new figure reports, which means nothing beside a record.
    const foldCase = Math.max(1, state.currentCase ?? 1);
    const drawn = capturedSpreadFailed(captured) ? spreadFailedRender(render) : render;
    return {
      status: 'captured',
      source: source({ ...drawn, foldCase }, shown.layerOrder),
      captured,
      noLayerOrder,
      attention: shown.attention,
    };
  } finally {
    await runtime.free(state.handle);
  }
}
