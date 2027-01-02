import { withSpreadCamera } from '../../layer-spread/presentation';
import { entersPerspective, spreadInPerspective } from '../../layer-spread/equalOpening';
import type { SpreadPresentation } from '../../layer-spread/presentation';
import type { SpatialSpread } from '../../cp-workspace/folded/foldedFigureSpread';
import { DEFAULT_SPATIAL_SPREAD } from '../../cp-workspace/folded/spatialSpreadSettings';
import { clampSpatialSpreadAmount } from '../../paper3d/spatialSpreadAmount';
import { DEFAULT_FOLDED_3D_CAMERA } from '../../paper3d/folded3dCamera';
/**
 * What a Pose verb does to a linked step's picture (D5): the new render, and
 * the picture taken in it, from the creases its scope chooses today. The fold
 * is the session's, held between verbs; a crease-pattern pose folds nothing.
 *
 * Store-free and React-free: the session and the creases are passed in.
 */
import type {
  OristudioCpDocumentSnapshot,
  OristudioCpFold3dRefusal,
} from '../../engine/oristudioCpTypes';
import { antipodalCamera, type FoldedFigureCamera } from '../../paper3d/folded3dCamera';
import { folded3dHasLayerOrder } from '../../cp-workspace/folded/foldedFigureState';
import type { SpreadKind } from '../../cp-workspace/folded/foldedLayerSpread';
import {
  LAYER_SPREAD_EDIT_VERBS,
  startedSpread,
  spreadOutOfPerspective,
  withSpreadField,
  type LayerSpreadEdit,
} from '../../cp-workspace/folded/layerSpreadSettings';
import { resolveFoldRoute } from '../../cp-workspace/folded/foldRoute';
import type { SheetFoldedOrder } from '../../simulator/foldedOrderMatch';
import {
  POSE_ROTATION_STEP_DEG,
  type DiagramLinkedPoseVerb,
} from '../actions/diagramLinkedPoseActions';
import {
  DEFAULT_SIMULATED_VIEW,
  DEFAULT_SPREAD_STARTS,
  creasePatternSide,
  creasesFlipped,
  renderToShowAs,
  spreadFailedRender,
  withCreasePatternSide,
  withCreasesFlipped,
  type DiagramCpRender,
  type DiagramCreasePatternRender,
  type DiagramCpSource,
  type DiagramFlatRender,
  type DiagramLayerSpread,
  type DiagramSavedShape,
  type DiagramSimulatedRender,
  type DiagramSimulatedView,
  type DiagramSpreadStarts,
  type DiagramStyle,
} from '../document/diagramDocument';
import { withAppliedView } from './applyView';
import type { StepCreases } from './captureCreases';
import {
  captureCreasePattern,
  captureSimulated,
  capturedSpreadFailed,
  defaultCaptureCamera,
  flatStill,
  recaptureSimulated,
  simulatedViewRefused,
  type CapturedPicture,
  type SimulatedStills,
  type StillScene,
  type ViewRefused,
} from './captureFolded';
import type {
  AppliedLayerOrder,
  CaptureSession,
  FlatFoldState,
  HeldLayerOrder,
  SpatialHold,
} from './captureSession';
import { uprightTurn } from './mirrorAxes';
import { redrawnInFoldedOrder } from './simulatedShape';
import {
  finishedFoldCase,
  layerOrderDrawnIn,
  readFinishedFold,
  stepFoldedOrderOf,
  type StepFoldedOrder,
} from './stepFoldedOrder';
import { storedTurnOf } from './stepTurn';
import {
  carriedFlatPose,
  foldOfScene,
  startsFoldedAfresh,
  type CarriedFlatPose,
  type PoseCarryLookup,
} from './poseCarry';

/**
 * A verb, an orbit of the 3D view ending at a camera, a turn typed in degrees
 * (D5's angle field) for a crease pattern or a flat fold, a flat fold's spread
 * set to a kind, an amount or a direction, or an affine one's layer held
 * still, skew or axis (Phase 13), Pose's simulator saved (D19): its model
 * where the solver held it, at a fold %, from a camera, with the positions its
 * picture was drawn from when the simulator could read them — or a crease
 * pattern's paper on the colour of one side (the Step pane's Front | Back),
 * or turned over on its back (the Step pane's Flip creases) — or a flat fold
 * drawn in the order the Layer order dialog applied (H8), in the flat pose
 * the dialog was opened on: the step's, or for one shown another way, the
 * one it would show (Review…) — or another step's view, carried onto this
 * one by the paper they share, with that step's layer spread (Copy view
 * from's Apply): `view` is the step's render with that view and spread
 * (`carriedStepView`), of which only those are taken (`withAppliedView`).
 */
export type LinkedPoseRequest =
  | { verb: DiagramLinkedPoseVerb }
  | { verb: 'orbit'; camera: FoldedFigureCamera }
  | { verb: 'spread-presentation'; kind: SpreadPresentation['kind'] }
  | { verb: 'rotate-to'; degrees: number }
  | { verb: 'spread-kind'; kind: SpreadKind }
  // One value of the spread, as every flat picture's spread is set (`layerSpreadSettings.ts`).
  | LayerSpreadEdit
  | {
      verb: 'simulate';
      foldPercent: number;
      view: DiagramSimulatedView;
      still: StillScene;
      /**
       * Whether the view that drew `still` has Folded layer order on, which
       * the step then keeps; unsaid, the step's setting stays as it is.
       */
      foldedOrder?: boolean;
      /** The layer order `still` is drawn in, where it is in one. */
      drawnIn?: SheetFoldedOrder;
      /** The positions `still` was drawn from; none when the simulator could not read them. */
      shape?: DiagramSavedShape;
    }
  | { verb: 'paper-side'; side: 'front' | 'back' }
  | { verb: 'flip-creases'; on: boolean }
  | ({
      verb: 'layer-order';
      /** The flat pose the dialog opened on; null, on a simulation, which stays one. */
      render: Extract<DiagramCpRender, { mode: 'folded-flat' }> | null;
    } & AppliedLayerOrder)
  | { verb: 'apply-view'; view: DiagramCpRender }
  /**
   * The step as it is shown, captured again in the light its capture is
   * drawn in (`implementation-plans/diagram-step-light.md`, D7): a 3D fold.
   * A simulation is captured again by its own simulator, and nothing else is
   * lit.
   */
  | { verb: 'relight' };

/** The verbs that set one field of a spread: each a no-op on a fold with none, or of the other kind. */
function isSpreadFieldRequest(request: LinkedPoseRequest): request is LayerSpreadEdit {
  return LAYER_SPREAD_EDIT_VERBS.has(request.verb);
}

export type LinkedPoseResult =
  | {
      status: 'posed';
      render: DiagramCpRender;
      picture: CapturedPicture;
      noLayerOrder: boolean;
      /** For a flat fold: how many layer orders are found, and whether another can be searched for. */
      solutions?: FlatSolutions;
      /** For a flat fold: its mirror axes, unturned (`foldedMirrorAxes`); none for a fold with no symmetry. */
      mirrorAxes?: readonly number[];
      /** For a 3D fold: what the live view draws. */
      spatial?: SpatialHold;
      /**
       * For a flat fold drawn in the step's layer order (H7), or a simulation
       * of one: the record of the order it shows, its summary, and whether
       * this pose restored it.
       */
      layerOrder?: FlatFoldState['layerOrder'];
      /** For a simulation given an order the dialog applied: what its finished fold stacks in it. */
      foldedOrder?: StepFoldedOrder;
      /**
       * For a flat pose the step started afresh: what it was offered to carry
       * from, and how the carry went (`poseCarry.ts`).
       */
      carry?: { lookup: PoseCarryLookup; carried?: CarriedFlatPose };
    }
  | { status: 'refused'; refusal: OristudioCpFold3dRefusal }
  /** Shown as Simulated, and the region has no model the simulator can fold. */
  | { status: 'unavailable' }
  /**
   * The order the Layer order dialog applied, which the kernel cannot draw
   * (D3): nothing was folded, and the fold held stays as it was. Also a
   * `layer-order` request on a step no longer folded flat, which the
   * dialog's order cannot be drawn on.
   */
  | { status: 'order-refused' }
  /**
   * Another step's view (`apply-view`) that the step cannot take as it is
   * now: shown another way, in Perspective, its creases folding the other
   * way since it was posed, or Simulated with no positions kept to draw it
   * in. Nothing was folded, and it keeps its picture.
   */
  | ViewRefused;

/** A flat fold's layer orders as the search knows them: how many found, and whether there may be more. */
export interface FlatSolutions {
  discovered: number;
  hasNext: boolean;
  /** It has none: its layers could not be put in order, and it shows see-through. */
  none: boolean;
}

export interface LinkedPoseInput extends SimulatedStills {
  document: OristudioCpDocumentSnapshot;
  creases: StepCreases;
  /**
   * The face its folds hold still, from 1: the step's own, as its picture
   * shows it (`stepOwnHold`), so Pose never moves it to another (Refresh does).
   */
  startingFace: number;
  render: DiagramCpRender;
  /** The poses the step remembers for its other ways of showing (D19). */
  remembered?: DiagramCpSource['remembered'];
  style: DiagramStyle;
  /**
   * The spreads a flat fold starts with — a new flat pose, Spread Layers
   * turned on, a kind chosen — the nearest earlier step's, so a diagram's
   * steps spread alike (`spreadStartsFor`); the defaults when absent.
   */
  spreadStart?: DiagramSpreadStarts;
  /**
   * The step's layer order (H7): every flat pose is drawn in it. Absent or
   * null, the kernel's own enumeration, as always.
   */
  layerOrder?: HeldLayerOrder | null;
  /** The finished fold's layers as last read for the live view, which draws what a `simulate` saves. */
  foldedOrder?: StepFoldedOrder | null;
  /**
   * The step before's page (`poseCarryFor`), asked only when the step starts
   * its flat pose afresh — shown Folded with no folded pose of its own or
   * remembered: it takes the pose that keeps the paper where that step
   * showed it.
   */
  carry?: () => PoseCarryLookup;
  /**
   * Stops a 3D picture between its stages, rejecting with an `AbortError`
   * (`capture3dPicture`): an orbit a press of the view let go of (`pressOrbit`).
   */
  signal?: AbortSignal;
}

/** A flat fold's pose: which side, turned how far, which layer order, its layers spread or not. */
interface FlatPose {
  presentation?: SpreadPresentation;
  side: 'front' | 'back';
  rotationDeg: number;
  foldCase: number;
  spread?: DiagramLayerSpread;
}

export async function poseLinkedStep(
  session: CaptureSession,
  {
    document,
    creases,
    startingFace,
    render,
    remembered,
    style,
    simulateFlat,
    simulateShape,
    spreadStart = DEFAULT_SPREAD_STARTS,
    layerOrder = null,
    foldedOrder: lastRead = null,
    carry,
    signal,
  }: LinkedPoseInput,
  request: LinkedPoseRequest
): Promise<LinkedPoseResult> {
  const spatialRoute = resolveFoldRoute(document, creases.foldLineIds).kind === 'spatial';

  /** The crease pattern in a pose: turned, on the colour of a side (the front unless said). */
  const creasePattern = (posed: DiagramCreasePatternRender): LinkedPoseResult => ({
    status: 'posed',
    render: posed,
    picture: captureCreasePattern(document, creases, posed),
    noLayerOrder: false,
  });

  /**
   * A flat fold in a pose. Every verb keeps the spread unless it is a spread
   * verb: like Turn Over it is a choice about the picture, which the held
   * fold draws again with no call to the kernel. `upright` turns it to stand
   * on a mirror axis (`uprightTurn`) measured on the fold just held, and every
   * pose reports the axes, so the toolbar can say whether Upright can act.
   * `applied`, the order the Layer order dialog applied, folded into a new
   * held fold (H8): the pose stays, its layer order is the dialog's.
   * `carry`, a fresh pose's step before: the pose is the one that keeps the
   * paper where that step showed it, folded on the other side when it must be.
   */
  const flat = async (
    { side, rotationDeg, foldCase, spread, presentation }: FlatPose,
    move?: 'turn-over' | 'next-solution',
    knownCases?: number,
    {
      upright = false,
      applied,
      carry: offered,
    }: { upright?: boolean; applied?: AppliedLayerOrder; carry?: PoseCarryLookup } = {}
  ): Promise<LinkedPoseResult> => {
    // Another layer order is a search of the held fold; one already found, a jump to it.
    const posed = applied
      ? await session.flatWithOrder(document, creases.foldLineIds, side, applied)
      : await session.flat(
          document,
          creases.foldLineIds,
          startingFace,
          side,
          foldCase,
          knownCases,
          layerOrder
        );
    // The dialog's order, which the kernel cannot draw: nothing changes (D3).
    if (!posed) return { status: 'order-refused' };
    let state = posed;
    let turnDeg = rotationDeg;
    let carried: CarriedFlatPose | undefined;
    if (offered?.status === 'source') {
      const scene = await session.flatPaperScene();
      const fold = scene ? foldOfScene(scene) : null;
      carried = fold ? carriedFlatPose(offered.source, fold, state.side) : undefined;
      if (carried?.status === 'carried') {
        const other =
          carried.side === state.side
            ? state
            : await session.flat(
                document,
                creases.foldLineIds,
                startingFace,
                carried.side,
                foldCase,
                knownCases,
                layerOrder
              );
        if (other) {
          state = other;
          turnDeg = carried.rotationDeg;
        } else carried = undefined;
      }
    }
    // Restored by this pose or not, whatever the turn-over reports after it.
    const shownOrder = state.layerOrder;
    if (move === 'turn-over') state = await session.turnOver();
    if (move === 'next-solution') state = await session.nextSolution();
    const mirrorAxes = await session.flatMirrorAxes();
    const turn = upright ? (uprightTurn(mirrorAxes, turnDeg) ?? turnDeg) : turnDeg;
    const picture = await session.flatPicture(turn, spread, presentation);
    if (request.verb === 'spread-equal-opening' && capturedSpreadFailed(picture))
      return { status: 'unavailable' };
    const drawn: DiagramFlatRender = {
      mode: 'folded-flat',
      side: state.side,
      rotationDeg: turn,
      foldCase: state.foldCase,
      ...(spread ? { spread } : {}),
      ...(presentation ? { presentation } : {}),
    };
    return {
      status: 'posed',
      // Layers its Default spread could not take keep the spread, to say so (`spreadFailedPicture`).
      render: capturedSpreadFailed(picture) ? spreadFailedRender(drawn) : drawn,
      picture,
      noLayerOrder: state.noLayerOrder,
      solutions: { discovered: state.discovered, hasNext: state.hasNext, none: state.noLayerOrder },
      mirrorAxes,
      ...(shownOrder ? { layerOrder: shownOrder } : {}),
      ...(offered ? { carry: { lookup: offered, ...(carried ? { carried } : {}) } } : {}),
    };
  };

  const spatial = async (
    camera: FoldedFigureCamera,
    side: 'front' | 'back',
    spread: SpatialSpread | null | undefined = render.mode === 'folded-3d'
      ? render.spread
      : undefined
  ): Promise<LinkedPoseResult> => {
    const held = await session.spatial(document, creases.foldLineIds, startingFace);
    if (held.kind === 'refused') return { status: 'refused', refusal: held.refusal };
    const ordered = folded3dHasLayerOrder(held.fold.snapshot);
    if (spread && !ordered) return { status: 'unavailable' };
    return {
      status: 'posed',
      render: { mode: 'folded-3d', camera, side, ...(spread ? { spread } : {}) },
      picture: await session.spatialPicture(camera, style, spread ?? undefined, signal),
      noLayerOrder: !ordered,
      spatial: held,
    };
  };

  /**
   * The folded form the creases fold into, turned as the crease pattern was:
   * a flat one with its layers spread, as every new flat pose starts (13g).
   */
  const folded = (rotationDeg: number) =>
    spatialRoute
      ? spatial(defaultCaptureCamera('front'), 'front')
      : flat({ side: 'front', rotationDeg, foldCase: 1, spread: spreadStart.any });

  /**
   * The folded form in the pose it last had (D19), by the route its creases
   * take now: a remembered 3D view for creases that fold flat now starts flat,
   * and a remembered flat fold for creases that fold in 3D starts in 3D. A
   * flat fold never remembered starts spread; one remembered keeps its own.
   */
  const foldedAsRemembered = (): Promise<LinkedPoseResult> => {
    const target = renderToShowAs({ render, remembered }, 'folded', spreadStart.any);
    if (target.mode === 'folded-flat' && !spatialRoute) {
      // With no folded pose of its own, it starts where the step before left the paper.
      const offered =
        carry && startsFoldedAfresh({ render, remembered }, 'folded') ? carry() : undefined;
      return flat(target, undefined, undefined, offered ? { carry: offered } : {});
    }
    if (target.mode === 'folded-3d' && spatialRoute)
      return spatial(target.camera, target.side, target.spread);
    return folded(target.mode === 'folded-flat' ? target.rotationDeg : 0);
  };

  /** The step shown Simulated: as it is, or as Show as brings it back. */
  const asSimulated = renderToShowAs({ render, remembered }, 'simulated');

  /** The step's layer order, if it keeps one, with a simulated picture drawn in it. */
  const drawnIn = (read: StepFoldedOrder | null): { layerOrder?: FlatFoldState['layerOrder'] } => {
    const order = layerOrderDrawnIn(layerOrder?.order ?? null, read);
    if (!order || read?.kind !== 'order') return {};
    return { layerOrder: { order, attention: read.attention ?? null, fresh: true } };
  };

  /**
   * The simulator's model from a camera: flat, the one fold % a picture is
   * taken at outside Pose, unless Pose's live solver is handed in (D19), with
   * the positions it drew from. Folded layer order is as the live view says,
   * else as the step has it.
   */
  const simulated = async (
    view: DiagramSimulatedView,
    {
      foldPercent = 0,
      still = flatStill(simulateFlat, creases),
      foldedOrder = asSimulated.mode === 'simulated' && asSimulated.foldedOrder === true,
      shape,
    }: Partial<Extract<LinkedPoseRequest, { verb: 'simulate' }>> = {}
  ): Promise<LinkedPoseResult> => {
    const picture = await captureSimulated(still, view, style);
    if (!picture) return { status: 'unavailable' };
    const render: DiagramCpRender = {
      mode: 'simulated',
      foldPercent,
      view,
      ...(foldedOrder ? { foldedOrder: true as const } : {}),
      ...(shape ? { shape } : {}),
    };
    return {
      status: 'posed',
      render,
      picture,
      noLayerOrder: false,
      ...(foldedOrder ? drawnIn(lastRead) : {}),
    };
  };

  /**
   * The simulator's model from another step's camera with no live solver up,
   * in the positions the step keeps and the layer order it is set to
   * (`recaptureSimulated`), which stay with it: with one up, Pose turns that
   * and saves it (`openSimulatorOf`).
   */
  const simulatedKept = async (posed: DiagramSimulatedRender): Promise<LinkedPoseResult> => {
    const stills = { simulateFlat, simulateShape };
    const order = redrawnInFoldedOrder(posed)
      ? (lastRead ??
        (await readFinishedFold(session, {
          document,
          lineIds: creases.foldLineIds,
          startingFace,
          foldCase: finishedFoldCase({ render, remembered }),
          layerOrder,
        })))
      : null;
    const picture = await recaptureSimulated(stills, creases, posed, order, style);
    if (picture === 'not-kept') return simulatedViewRefused(posed);
    return picture
      ? { status: 'posed', render: posed, picture, noLayerOrder: false, ...drawnIn(order) }
      : { status: 'unavailable' };
  };

  /**
   * The step shown Simulated, given the order the dialog applied: only its
   * layers change, in the positions it keeps. By depth, where Folded layer
   * order went off while the dialog opened, it has the order for when it is on.
   */
  const simulatedReordered = async (
    posed: DiagramSimulatedRender,
    applied: AppliedLayerOrder
  ): Promise<LinkedPoseResult> => {
    try {
      const folded = await session.flatWithOrder(document, creases.foldLineIds, 'front', applied);
      if (!folded) return { status: 'order-refused' };
      const { layerOrder: shown } = folded;
      const foldedOrder = stepFoldedOrderOf(await session.flatPaperScene(), shown?.attention);
      if (foldedOrder.kind !== 'order') return { status: 'order-refused' };
      const stills = { simulateFlat, simulateShape };
      const drawnInIt = redrawnInFoldedOrder(posed) ? foldedOrder : null;
      const picture = await recaptureSimulated(stills, creases, posed, drawnInIt, style);
      if (!picture || picture === 'not-kept') return { status: 'order-refused' };
      return {
        status: 'posed',
        render: posed,
        picture,
        noLayerOrder: false,
        foldedOrder,
        ...(shown ? { layerOrder: shown } : {}),
      };
    } finally {
      // Nothing folded to keep: the simulator has its own model.
      session.dispose();
    }
  };

  if (request.verb === 'simulate') {
    // Nothing folded to keep: the simulator has its own model.
    session.dispose();
    const { foldPercent, view, shape, drawnIn: inOrder } = request;
    // Drawn in an order the step has had replaced since, by an Apply or its undo: drawn again in its own.
    if (inOrder && shape && !(lastRead?.kind === 'order' && lastRead.order === inOrder))
      return simulatedKept({ mode: 'simulated', foldPercent, view, foldedOrder: true, shape });
    return simulated(view, request);
  }
  if (request.verb === 'layer-order') {
    // A flat fold's, in the pose it was opened on: creases that fold in 3D now cannot take it.
    if (spatialRoute) return { status: 'order-refused' };
    if (!request.render) {
      if (render.mode !== 'simulated') return { status: 'order-refused' };
      return simulatedReordered(render, { applied: request.applied, frame: request.frame });
    }
    // Shown as it was: a picture in Perspective 3D stays there, at its version.
    const { side, rotationDeg, foldCase, spread, presentation } = request.render;
    return flat(
      {
        side,
        rotationDeg,
        foldCase,
        ...(spread ? { spread } : {}),
        ...(presentation ? { presentation } : {}),
      },
      undefined,
      undefined,
      {
        applied: { applied: request.applied, frame: request.frame },
      }
    );
  }
  if (request.verb === 'apply-view') {
    // Another step's view and layer spread, on the step only as it is shown
    // now: a 3D camera through its 3D fold, a flat side and turn through its
    // held fold (a change of side as Turn Over makes one), a crease pattern's
    // turn and side, a simulation's camera.
    const applied = withAppliedView(render, request.view);
    if (applied?.mode === 'crease-pattern') return creasePattern(applied);
    if (applied?.mode === 'simulated') return simulatedKept(applied);
    if (!applied || (applied.mode === 'folded-3d') !== spatialRoute)
      return { status: 'view-refused' };
    if (applied.mode === 'folded-flat') return flat(applied);
    if (applied.mode === 'folded-3d') {
      const posed = await spatial(applied.camera, applied.side, applied.spread ?? null);
      // A fold with no layer order has no layers to spread, as its Spread
      // layers says: it takes the view alone.
      return posed.status === 'unavailable' && applied.spread
        ? spatial(applied.camera, applied.side, null)
        : posed;
    }
    return { status: 'view-refused' };
  }
  if (request.verb === 'relight') {
    return render.mode === 'folded-3d' && spatialRoute
      ? spatial(render.camera, render.side)
      : { status: 'view-refused' };
  }
  const { verb } = request;
  if (verb === 'show-simulated') {
    // Nothing folded to keep: the simulator has its own model.
    session.dispose();
    return simulated(asSimulated.mode === 'simulated' ? asSimulated.view : DEFAULT_SIMULATED_VIEW);
  }
  if (verb === 'show-crease-pattern') {
    // Nothing folded to keep: let the kernel have its memory back.
    session.dispose();
    const target = renderToShowAs({ render, remembered }, 'crease-pattern');
    return creasePattern(
      target.mode === 'crease-pattern' ? target : { mode: 'crease-pattern', rotationDeg: 0 }
    );
  }
  if (render.mode === 'defox')
    return verb === 'show-folded' ? foldedAsRemembered() : { status: 'unavailable' };
  if (render.mode === 'simulated') {
    switch (verb) {
      case 'show-folded':
        return foldedAsRemembered();
      case 'reset':
        return simulated(DEFAULT_SIMULATED_VIEW);
      default:
        return simulated(render.view);
    }
  }
  if (render.mode === 'crease-pattern') {
    // Every turn keeps the colour of the side its paper is on, and its paper
    // turned over or not: choices about the picture, as a flat fold's spread
    // is, each with its own field (Front | Back, Flip creases).
    const at = (rotationDeg: number) => creasePattern({ ...render, rotationDeg });
    switch (verb) {
      case 'show-folded':
        return foldedAsRemembered();
      case 'rotate-left':
        return at(turned(render.rotationDeg, -POSE_ROTATION_STEP_DEG));
      case 'rotate-right':
        return at(turned(render.rotationDeg, POSE_ROTATION_STEP_DEG));
      case 'rotate-to':
        return at(turned(request.verb === 'rotate-to' ? request.degrees : render.rotationDeg, 0));
      case 'paper-side': {
        // The paper's colour alone (Zach, 2026-10-06): no mirror, no other
        // turn, the same mountains and valleys — but for Flip creases, kept
        // on the front, where it draws nothing, and drawn again on the back.
        const side = request.verb === 'paper-side' ? request.side : creasePatternSide(render);
        return creasePattern(turnedOverFrom(render, withCreasePatternSide(render, side)));
      }
      case 'flip-creases': {
        // The back's alone: on the front it would draw nothing, and the pane offers it only there.
        if (creasePatternSide(render) !== 'back') return creasePattern(render);
        const on = request.verb === 'flip-creases' ? request.on : render.flipCreases === true;
        return creasePattern(turnedOverFrom(render, withCreasesFlipped(render, on)));
      }
      case 'reset':
        return at(0);
      default:
        // A folded verb on a crease pattern: there is nothing folded to move.
        return creasePattern(render);
    }
  }
  // The creases now fold the other way — a partial fold added or taken away
  // since the step was posed — and each folder refuses the other's creases.
  if ((render.mode === 'folded-3d') !== spatialRoute) {
    return folded(render.mode === 'folded-flat' ? render.rotationDeg : 0);
  }
  if (render.mode === 'folded-flat') {
    const { rotationDeg, foldCase, spread } = render;
    const pose: FlatPose = { ...render };
    if (request.verb === 'spread-presentation' && spread?.kind === 'connected') {
      // A presentation says the pose has been in Perspective 3D: Diagram asked of one never there writes none.
      if (request.kind === 'diagram' && !render.presentation) return flat(pose);
      // Shown in Perspective 3D for the first time, a spread is drawn by version 2; one shown there before keeps its version.
      const shown = entersPerspective(render.presentation, request.kind)
        ? spreadInPerspective(spread)
        : spread;
      return flat({
        ...pose,
        spread: shown,
        presentation: {
          ...render.presentation,
          kind: request.kind,
          camera: render.presentation?.camera ?? DEFAULT_FOLDED_3D_CAMERA,
          orderSide: render.presentation?.orderSide ?? 'front',
        },
      });
    }
    if (
      request.verb === 'orbit' &&
      spread?.kind === 'connected' &&
      render.presentation?.kind === 'perspective'
    ) {
      return flat({ ...pose, presentation: withSpreadCamera(render.presentation, request.camera) });
    }
    if (spread?.kind === 'connected' && render.presentation?.kind === 'perspective') {
      const camera =
        verb === 'turn-over'
          ? antipodalCamera(render.presentation.camera)
          : verb === 'reset'
            ? DEFAULT_FOLDED_3D_CAMERA
            : null;
      if (camera)
        return flat({ ...pose, presentation: withSpreadCamera(render.presentation, camera) });
    }
    switch (verb) {
      case 'show-folded':
        return flat(pose);
      case 'rotate-left':
        return flat({ ...pose, rotationDeg: turned(rotationDeg, -POSE_ROTATION_STEP_DEG) });
      case 'rotate-right':
        return flat({ ...pose, rotationDeg: turned(rotationDeg, POSE_ROTATION_STEP_DEG) });
      case 'rotate-to':
        return flat({
          ...pose,
          rotationDeg: turned(request.verb === 'rotate-to' ? request.degrees : rotationDeg, 0),
        });
      case 'upright':
        // A mirror axis vertical (Zach, 2026-10-05): the nearer way, or from upright the other way up.
        return flat(pose, undefined, undefined, { upright: true });
      case 'turn-over':
        // Turned over where it lies, as paper is: what shows now is the
        // mirror of what showed, so its turn runs the other way. The spread
        // stays on the screen: deeper layers step the same way after it.
        return flat({ ...pose, rotationDeg: turned(-rotationDeg, 0) }, 'turn-over');
      case 'next-solution':
        return flat(pose, 'next-solution');
      case 'previous-solution':
        // The order it leaves exists, though a fold opened fresh to go back has not found it.
        return flat({ ...pose, foldCase: Math.max(1, foldCase - 1) }, undefined, foldCase);
      case 'reset':
        // Upright, from the front, the first order: the spread has its own off switch. With
        // no presentation left, a Default spread goes back to version 1, which draws alike here.
        return flat({
          side: 'front',
          rotationDeg: 0,
          foldCase: 1,
          ...(spread ? { spread: spreadOutOfPerspective(spread) } : {}),
        });
      case 'spread-layers': {
        const { spread: _was, ...unspread } = pose;
        return flat(spread ? unspread : { ...unspread, spread: startedSpread(spreadStart.any) });
      }
      case 'spread-kind':
        // The other kind, from where the steps before left it: each kind keeps its own settings.
        if (!spread || request.verb !== 'spread-kind' || spread.kind === request.kind)
          return flat(pose);
        return flat({ ...pose, spread: startedSpread(spreadStart[request.kind]) });
      case 'spread-amount':
      case 'spread-equal-opening':
      case 'spread-direction':
      case 'spread-keep':
      case 'spread-skew':
      case 'spread-reveal':
      case 'spread-reveal-axis':
      case 'spread-axis':
        // Only a spread there is takes a value: one undone under the drag stays off.
        if (!spread || !isSpreadFieldRequest(request)) return flat(pose);
        return flat({ ...pose, spread: withSpreadField(spread, request) });
      default:
        return flat(pose);
    }
  }
  const { camera, side } = render;
  switch (verb) {
    case 'spread-layers':
      return spatial(camera, side, render.spread ? null : DEFAULT_SPATIAL_SPREAD);
    case 'spread-amount':
      return spatial(
        camera,
        side,
        render.spread && request.verb === 'spread-amount'
          ? { ...render.spread, amount: clampSpatialSpreadAmount(request.amount) }
          : undefined
      );
    case 'spread-equal-opening':
      if (request.verb !== 'spread-equal-opening' || render.spread?.version !== 1)
        return { status: 'unavailable' };
      return spatial(camera, side, {
        ...render.spread,
        version: 2,
        amount: clampSpatialSpreadAmount(request.amount),
      });
    case 'orbit':
      return spatial(request.verb === 'orbit' ? request.camera : camera, side);
    case 'turn-over':
      return spatial(antipodalCamera(camera), side === 'back' ? 'front' : 'back');
    case 'reset':
      return spatial(defaultCaptureCamera('front'), 'front');
    default:
      return spatial(camera, side);
  }
}

/**
 * `posed`, a crease pattern drawn from `render`, its turn run the other way
 * when one is turned over and the other is not (Flip creases): the paper
 * turned over where it lies, as a flat fold's Turn Over turns it, so what
 * shows is the mirror of what showed, side to side, and Rotate Left and Right
 * still turn it the way they look. Turned back, the turn it had. A Fold
 * step's crease pattern turns over by the same rule (`foldStepActions`).
 */
export function turnedOverFrom(
  render: DiagramCreasePatternRender,
  posed: DiagramCreasePatternRender
): DiagramCreasePatternRender {
  if (creasesFlipped(render) === creasesFlipped(posed)) return posed;
  return { ...posed, rotationDeg: turned(-posed.rotationDeg, 0) };
}

/** A rotation turned by `delta` degrees, within one turn, as a step stores it (`storedTurnOf`). */
function turned(rotationDeg: number, delta: number): number {
  return storedTurnOf(rotationDeg + delta);
}
