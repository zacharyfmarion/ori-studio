import { useTranslation } from 'react-i18next';
import { useFoldPaperRenderer } from '../../../fold/canvas/useFoldPaperRenderer';
import type { FoldLiveRenderer } from '../../../fold/canvas/foldRenderProtocol';
import {
  FOLD_PANE_DISPLAY_DEFAULT,
  type FoldPaneDisplay,
} from '../../../fold/canvas/foldPaneScenes';
import type { FoldRevealGesture } from '../../../fold/canvas/useFoldReveal';
import type { PaperFloorBinding } from '../../../paper3d/paperFloor';
import { PaperFloor } from '../../paper/PaperFloor';
import { FoldPaperBitmap } from './FoldPaperBitmap';
import { FoldPlacedPaper } from './FoldPlacedPaper';
import { FoldTurnRingsOver } from './FoldTurnRingsOver';
import type { FoldPlacedLayer } from '../../../fold/canvas/placed/useFoldPlacedPane';
import { FOLD_TURN_RINGS_TARGET } from '../../../fold/tools/rotate/foldTurnPending';
import type { TurnRingsBinding } from '../../../paper3d/turn/turnRingsSource';
import { useTurnRings } from '../../../paper3d/turn/useTurnRings';
import { foldPlacedCpuFaceInks } from '../../../fold/canvas/placed/foldPlacedCpuScene';
import type { CpSurfaceOrbit } from '../../../cp-workspace/surface/cpSurfaceInput';
import type { Folded3dMeshStatus } from '../../../paper3d/useFolded3dMeshRuntime';
import { PoseLoading } from '../../paper/PoseLoading';
import { ViewportStatusReadout } from '../../ui/ViewportStatusReadout';
import {
  forwardRef,
  useCallback,
  useRef,
  useMemo,
  useState,
  useSyncExternalStore,
  type PointerEvent,
  type ReactNode,
} from 'react';
import type { CpOverlayView } from '../../../cp-workspace/CreasePatternWebglCanvas';
import type { FoldedSceneInk } from '../../../cp-workspace/adapters/cpFoldedToScene';
import type { UserBounds } from '../../../cp-workspace/renderer/camera';
import type {
  FillGeometry,
  MarkerGeometry,
  WedgeGeometry,
} from '../../../cp-workspace/renderer/types';
import {
  PaperPane,
  type ExternalPaperLayer,
  type PaperPanePictureHost,
} from '../../../cp-workspace/surface/PaperPane';
import type { CpSurfaceControls, CpSurfaceInset } from '../../../cp-workspace/surface/useCpSurface';
import type { PaperScene } from '../../../lib/paper/paperScene';
import type { PaperStyle } from '../../../lib/paper/paperStyle';
import { PAPER_STYLE_POLICIES } from '../../../lib/paper/paperStyleResolve';
import {
  foldPaneStrokeWidthPx,
  type FoldCreasePatternStrokes,
} from '../../../fold/canvas/useFoldCreasePatternStrokes';
import type { WheelGesturePreference } from '../../../lib/wheelGesture';
import { FOLD_UNITS_PER_CP_UNIT, foldUnitToUser } from '../../../fold/canvas/foldCanvasGeometry';
import type { FoldPaneOverlay } from '../../../fold/canvas/foldPaneOverlays';
import {
  sameFoldHit,
  type FoldHit,
  type FoldHitRadii,
  type FoldPaneId,
} from '../../../fold/canvas/foldPicking';
import { FOLD_PANE_ATTRIBUTE } from '../../../fold/canvas/useFoldCanvasShortcuts';
import type { Point } from '../../../lib/geometry';

const ORIGIN: Point = { x: 0, y: 0 };

const FOLD_INK: FoldedSceneInk = { policy: PAPER_STYLE_POLICIES.fold };

export interface FoldPaneProps {
  spreadRenderer?: FoldLiveRenderer | null;
  spreadDisplay?: FoldPaneDisplay;
  preparing?: boolean;
  revealGesture?: FoldRevealGesture;
  pane: FoldPaneId;
  /** The paper the pane paints, through the shared painter; null before the state's scene is in, or for none. */
  scene: PaperScene | null;
  /** The user's paper style: every pen and colour the painter reads. */
  style: PaperStyle;
  /** The surface the style is read through, and the per-face overrides (a refusal's faces). The `fold` policy by default. */
  ink?: FoldedSceneInk;
  /**
   * A crease pattern drawn as Edit draws one (`useFoldCreasePatternStrokes`):
   * its lines on the crease channel, its instruction on the preview channel
   * under the tool's feedback, and every stroke measured from its crease
   * width. Absent, the pane draws no creases of its own and measures the
   * feedback from the edge pen.
   */
  creases?: FoldCreasePatternStrokes | null;
  /** A tint over the paper, in the pane's frame: the moving set of a located fold. */
  tint?: FillGeometry | null;
  /**
   * Edit's foldability markers in the pane's frame, and its big-little-big
   * wedges under them: the vertices where Collapse's creases do not fold.
   * Handed to `PaperPane` as they are.
   */
  diagnosticMarkers?: MarkerGeometry | null;
  diagnosticWedges?: WedgeGeometry | null;
  /**
   * Where the pane's frame is shown: the folded pane's display offset
   * (`foldedDisplayOffset`), so the model turns about the sheet's middle.
   * The pane's frame stays what it is for everything it is handed.
   */
  offset?: Point;
  /** What the camera fits, in user space. */
  contentBounds: UserBounds | null;
  /** The camera refits when this changes: a new sequence or a new sheet, never a fold. */
  framingKey: string;
  /**
   * The step on screen, once its own picture is in: when it changes, the
   * camera keeps its view while the content still shows there, and fits it
   * again where it would arrive off screen (`useCpSurface`'s
   * `keepInViewKey`). Null or absent, never.
   */
  keepInViewKey?: string | null;
  /** What must still show of the content across a new step: the folded form itself. `contentBounds` when absent. */
  keepInViewBounds?: UserBounds | null;
  /** The pane's edges the tool window covers, CSS px: the fit keeps the paper out from under it (a phone's). */
  inset?: CpSurfaceInset | null;
  wheelGesture: WheelGesturePreference;
  /** The user's snap radius, in Edit's model units. */
  snapRadius: number;
  /** What a click at a point of the pane's frame would take, within the radii there. */
  hitTest: (at: Point, radii: FoldHitRadii) => FoldHit | null;
  onPick: (hit: FoldHit | null) => void;
  /** The tool's feedback over the paper, from what is under the pointer. */
  overlay: (hovered: FoldHit | null) => FoldPaneOverlay;
  /** Told what is under the pointer whenever that changes (by `sameFoldHit`, so never per move along one thing). */
  onHover?: (hovered: FoldHit | null) => void;
  /** Theme colours are DOM-resolved; they are read again when this changes. */
  inkKey: string;
  onZoomPercentChange?: (percent: number) => void;
  /** Called when a press on the pane begins: the pane the keyboard's zoom now means. */
  onActivate?: () => void;
  /** Layers drawn over the canvas through its camera: the fold's arrow, the root chooser. */
  layers?: (view: CpOverlayView) => ReactNode;
  ariaLabel: string;
  /**
   * The folded pane's 3D side (`useFoldPlacedPane`): the 3D paper as the
   * pane's external layer while a 3D state is drawn, the pane's orbit mode,
   * its canvas to read the pointer over, the flat picture moved (turned in
   * the hand-off back to 2D, faded on the way in), and the chrome over it
   * (the view cube). Fixed at mount whether there is one: only the folded
   * pane has it.
   */
  placed?: {
    layer: FoldPlacedLayer | null;
    /**
     * The floor on the way back to 2D, its 3D layer gone
     * (`useFoldPlacedPane`'s `floor`): mounted under the moved picture,
     * which then carries no ground of its own; null otherwise.
     */
    floor?: PaperFloorBinding | null;
    orbit: () => CpSurfaceOrbit | null;
    onCanvas: (canvas: HTMLCanvasElement | null) => void;
    picture: PaperPanePictureHost;
    /**
     * The Rotate tool's rings on a 3D state (`useFoldPlacedPane`), while they
     * are up: drawn about the model, and taken in hand before the pane's own
     * picks and orbit.
     */
    rings?: TurnRingsBinding | null;
    chrome?: ReactNode;
  };
}

const NO_FRAME = () => null;
const NO_FRAME_TOLD = () => undefined;
const NO_REDRAW = () => () => undefined;
const NO_SUBSCRIBE = () => () => undefined;
const NO_SHOWN = () => null;

/** A click takes what it hits, and bare paper takes nothing — but the paper Collapse's Hold still pin holds. */
const takesPick = (hit: FoldHit) => hit.pick != null || hit.collapseHold !== undefined;

/**
 * One pane of the Fold canvas (plan D13): a `PaperPane` in Fold's frame and
 * Fold's units, with the tool's feedback on its overlay channels.
 *
 * Both panes are this component, and differ in what they are handed: the
 * folded form is a paper scene, painted through the shared painter on the
 * folded channel in the user's paper style (D11), read as a step diagram (the
 * `fold` policy) unless the canvas says otherwise; the crease pattern is drawn
 * as Edit's canvas draws one — its creases on the crease channel in Edit's
 * inks, on the canvas's own ground (`creases`).
 *
 * What is Fold's here: the frame (`foldUnitToUser`, at the folded pane's
 * display offset), hit radii in sheet units (`FOLD_UNITS_PER_CP_UNIT`),
 * `FoldHit` and its identity, and the pane's marker (`data-fold-pane`), where
 * Enter is the canvas's. It publishes into no store and registers no
 * singleton; the canvas that mounts it holds the camera verbs through the
 * handle.
 */
export const FoldPane = forwardRef<CpSurfaceControls, FoldPaneProps>(function FoldPane(props, ref) {
  const {
    pane,
    scene,
    style,
    ink = FOLD_INK,
    creases = null,
    tint = null,
    offset,
    inkKey,
    spreadRenderer,
    spreadDisplay,
    preparing,
    revealGesture,
    placed,
    ...surface
  } = props;
  const { t } = useTranslation();
  const redraw = useRef<() => void>(() => undefined);
  const afterPaint = useCallback(() => redraw.current(), []);
  const registerRedraw = useCallback((render: () => void) => {
    redraw.current = render;
    return () => {
      redraw.current = () => undefined;
    };
  }, []);
  const paper = useFoldPaperRenderer(
    spreadRenderer ?? null,
    spreadDisplay ?? FOLD_PANE_DISPLAY_DEFAULT,
    offset ?? ORIGIN,
    style,
    ink,
    afterPaint
  );
  const blocked = preparing || (!!spreadRenderer && paper.status === 'preparing');
  // A 3D state's paper is the 3D paper core's; else the spread worker's, when the layers are spread.
  const placedLayer = placed?.layer ?? null;
  const [placedStatus, setPlacedStatus] = useState<Folded3dMeshStatus>('idle');
  const { bitmapRef } = paper;
  // The Rotate tool's rings, while they are up: their far halves under the paper, their near halves over it.
  const ringsBinding = placedLayer ? (placed?.rings ?? null) : null;
  const ringsInput = useTurnRings(ringsBinding, FOLD_TURN_RINGS_TARGET);
  const rings = useMemo(
    () => (ringsBinding ? { binding: ringsBinding, focus: ringsInput.focus, inkKey } : null),
    [ringsBinding, ringsInput.focus, inkKey]
  );
  // The floor on the way back to 2D, once the 3D layer that carries it is gone.
  const leavingFloor = placedLayer ? null : (placed?.floor ?? null);
  const externalPaper = useMemo((): ExternalPaperLayer | undefined => {
    if (placedLayer)
      return {
        layer: <FoldPlacedPaper layer={placedLayer} rings={rings} onStatus={setPlacedStatus} />,
        onFrame: placedLayer.onFrame,
        presentedFrame: NO_FRAME,
        registerRedraw: NO_REDRAW,
      };
    if (!spreadRenderer && !leavingFloor) return undefined;
    return {
      // One shape with the floor or without it, so the spread paper's canvas is kept as the floor goes.
      // The floor over the spread paper: the moved picture carries that paper, turned.
      layer: (
        <>
          {spreadRenderer && <FoldPaperBitmap canvasRef={bitmapRef} />}
          {leavingFloor && <PaperFloor floor={leavingFloor} ground="pane" />}
        </>
      ),
      ...(spreadRenderer
        ? {
            onFrame: paper.onFrame,
            presentedFrame: paper.presentedFrame,
            registerRedraw,
            // The spread paper is part of the flat picture: the hand-off from 3D turns it too.
            picture: () => bitmapRef.current,
          }
        : { onFrame: NO_FRAME_TOLD, presentedFrame: NO_FRAME, registerRedraw: NO_REDRAW }),
      // The floor carries the ground on the way back to 2D: the moved picture has none of its own.
      ...(leavingFloor ? { ground: true } : {}),
    };
  }, [
    placedLayer,
    rings,
    spreadRenderer,
    leavingFloor,
    bitmapRef,
    paper.onFrame,
    paper.presentedFrame,
    registerRedraw,
  ]);
  // A ring grabbed takes the press before the reveal, the picks and the orbit; one grabbed is a
  // press on the pane like any other, so the pane takes the focus, and Escape and Enter are the canvas's.
  const { onActivate } = surface;
  const ringsGesture = ringsInput.gesture;
  const gesture = useMemo(() => {
    if (!ringsGesture) return revealGesture;
    return {
      down: (event: PointerEvent) => {
        if (!ringsGesture.down(event)) return revealGesture?.down(event) ?? false;
        onActivate?.();
        const pane = event.currentTarget;
        if (pane instanceof HTMLElement && document.activeElement !== pane)
          pane.focus({ preventScroll: true });
        return true;
      },
      move: (event: PointerEvent) =>
        ringsGesture.move(event) || (revealGesture?.move(event) ?? false),
      end: (event: PointerEvent) => ringsGesture.end(event) || (revealGesture?.end(event) ?? false),
    };
  }, [ringsGesture, revealGesture, onActivate]);
  // Where the worker cannot draw, the 3D state is the core's vector scene, painted here as the pane's own paper.
  const cpu = placedLayer?.drawer === 'cpu' ? placedLayer.cpu : null;
  const cpuShown = useSyncExternalStore(cpu?.subscribe ?? NO_SUBSCRIBE, cpu?.shown ?? NO_SHOWN);
  const paintsCpu = cpu !== null && scene === null;
  const cpuScene = paintsCpu ? (cpuShown?.scene ?? null) : null;
  // The layer's face fills (the other planes dimmed, a refusal's faces inked), laid over that picture as the GPU lays them.
  const cpuFaces = useMemo(
    () =>
      paintsCpu && placedLayer
        ? foldPlacedCpuFaceInks(placedLayer.fills, placedLayer.mesh)
        : undefined,
    [paintsCpu, placedLayer]
  );
  const cannot3d =
    !!placedLayer &&
    (placedStatus === 'error' || (paintsCpu && cpuShown !== null && cpuShown.scene === null));
  const dx = offset?.x ?? 0;
  const dy = offset?.y ?? 0;
  const modelToSvg = useMemo(
    () =>
      dx === 0 && dy === 0
        ? foldUnitToUser
        : (point: Point) => foldUnitToUser({ x: point.x + dx, y: point.y + dy }),
    [dx, dy]
  );

  return (
    <PaperPane<FoldHit>
      {...surface}
      ref={ref}
      gesture={gesture}
      blocked={blocked}
      externalPaper={externalPaper}
      {...(placed
        ? { orbit: placed.orbit, onCanvas: placed.onCanvas, picture: placed.picture }
        : {})}
      hitTest={(point, radii) => (paper.canPick() ? surface.hitTest(point, radii) : null)}
      status={
        <>
          {(blocked || (placedLayer && placedStatus === 'loading')) && <PoseLoading />}
          {!placedLayer && spreadRenderer && paper.status === 'error' && (
            <ViewportStatusReadout>
              {t('panels:fold.spread.unavailable', 'Spread unavailable for this state')}
            </ViewportStatusReadout>
          )}
          {cannot3d && (
            <ViewportStatusReadout>
              {t(
                'panels:fold.canvas.view3dUnavailable',
                'This browser cannot draw the model in 3D'
              )}
            </ViewportStatusReadout>
          )}
          {/* Over the paper and the tools' canvas, under the view cube. */}
          {rings && <FoldTurnRingsOver {...rings} />}
          {placed?.chrome}
        </>
      }
      scene={paintsCpu ? cpuScene : scene}
      // The painter reads the 3D figure's surface when none is named; a 3D state is always that surface, lit (D14).
      look={
        paintsCpu
          ? {
              style,
              policy: PAPER_STYLE_POLICIES['folded-3d'],
              ...(cpuFaces ? { faces: cpuFaces } : {}),
            }
          : {
              style,
              policy: ink.policy ?? PAPER_STYLE_POLICIES['folded-3d'],
              faceAlpha: ink.faceAlpha,
              faces: ink.faces,
            }
      }
      modelToSvg={modelToSvg}
      creases={creases?.creases ?? null}
      fills={tint}
      // The crease pattern's instruction, under the tool's feedback.
      strokes={creases?.instruction ?? null}
      strokeWidthPx={(frame) => foldPaneStrokeWidthPx(creases, frame)}
      radiusScale={FOLD_UNITS_PER_CP_UNIT}
      sameHit={sameFoldHit}
      isTarget={takesPick}
      themeKey={inkKey}
      testId={`fold-${pane}-canvas`}
      // A press focuses the pane, and Enter there is the canvas's: it commits.
      // Which drawer paints a 3D state, for whoever checks the pane: the worker's GPU, or this canvas.
      markers={{
        [FOLD_PANE_ATTRIBUTE]: pane,
        ...(placedLayer?.drawer ? { 'data-fold-3d-drawer': placedLayer.drawer } : {}),
      }}
      errorSurface={`fold:${pane}-webgl`}
    />
  );
});
