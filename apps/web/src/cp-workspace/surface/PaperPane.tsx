import {
  useCallback,
  useLayoutEffect,
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
  type ReactNode,
  type Ref,
} from 'react';
import { syncHeldModifiersFromEvent } from '../../keyboard/heldModifiers';
import type { Point } from '../../lib/geometry';
import type { PointerGesture } from '../../lib/pointerGesture';
import type { PaperScene } from '../../lib/paper/paperScene';
import { ptToDevicePx, type PaperStyle } from '../../lib/paper/paperStyle';
import type { SurfaceStylePolicy } from '../../lib/paper/paperStyleResolve';
import type { WheelGesturePreference } from '../../lib/wheelGesture';
import { CpRendererUnavailable } from '../CpRendererUnavailable';
import { paperSceneToFoldedGeometry, type FoldedFaceInk } from '../adapters/cpFoldedToScene';
import { cpCanvasCursor } from '../cpCanvasCursor';
import type { StackHit, StackHitIndex } from '../picking/stackHitIndex';
import { concatStrokes } from '../references/referencesViewGeometry';
import type { UserBounds, UserCamera } from '../renderer/camera';
import { joinFills } from '../renderer/fillTint';
import type {
  FillGeometry,
  FoldedGeometry,
  MarkerGeometry,
  PointGeometry,
  StrokeGeometry,
  WedgeGeometry,
} from '../renderer/types';
import {
  useCpSurface,
  type CpSurfaceControls,
  type CpSurfacePaperFrame,
  type CpSurfaceFrameScales,
  type CpSurfaceHitRadii,
  type CpSurfaceInset,
  type CpSurfaceView,
} from './useCpSurface';
import type { CpSurfaceOrbit } from './cpSurfaceInput';
import styles from './PaperPane.module.css';

const EMPTY_STROKES: StrokeGeometry = {
  a: new Float32Array(0),
  b: new Float32Array(0),
  color: new Float32Array(0),
  widthMul: new Float32Array(0),
  count: 0,
};

const EMPTY_FOLDED: FoldedGeometry = {
  fills: { position: new Float32Array(0), color: new Float32Array(0), count: 0 },
  strokes: EMPTY_STROKES,
};

const NO_OVERLAY: PaperPaneOverlay = {};

/**
 * How a pane draws its paper: the host's look, resolved. A pane has no look
 * of its own, so the policy has no default either.
 */
export interface PaperLook {
  /** Every pen and colour the painter reads. */
  style: PaperStyle;
  /**
   * The surface the style is read through: Fold reads its paper as a step
   * diagram (`fold`), Edit its flat figure as `folded-flat`.
   */
  policy: SurfaceStylePolicy;
  /**
   * X-ray: every face's fill alpha, under 1 to see through the paper, which
   * then draws its buried pieces too (`foldedSceneLocalGeometry`), so the
   * scene must keep them (`markHidden: false`). Absent, opaque.
   */
  faceAlpha?: number;
  /**
   * Per-face fill overrides (a refusal's faces). They tint only what is
   * painted: a face lit with the parts under other layers is `fills`' job.
   */
  faces?: ReadonlyMap<number, FoldedFaceInk>;
}

/** What follows the pointer, over the pane's own channels. */
export interface PaperPaneOverlay {
  /** Over `underFills`, under the creases: a tint that must never veil one. */
  underFills?: FillGeometry | null;
  /** Over `fills`. */
  fills?: FillGeometry | null;
  /** Over `strokes`. */
  strokes?: StrokeGeometry | null;
  points?: PointGeometry | null;
}

/** An externally drawn paper layer sharing this pane's camera and overlays. */
export interface ExternalPaperLayer {
  layer: ReactNode;
  onFrame: (frame: CpSurfacePaperFrame) => void;
  presentedFrame: () => CpSurfacePaperFrame | null;
  registerRedraw: (redraw: () => void) => () => void;
  /**
   * What the layer has drawn, when it is part of the pane's picture (Fold's
   * spread paper under its tools): a picture shown moved (`picture`) carries
   * it under the canvas's own, on the copy's ground, so the paper turns with
   * the overlays. Absent, the layer is not the picture's (a 3D layer the
   * copy fades over) and shows through.
   */
  picture?: () => CanvasImageSource | null;
  /**
   * The layer carries the pane's ground under a picture shown moved (Fold's
   * floor on the way back to 2D): the copy has none of its own, even over a
   * layer that is part of the picture, so the layer shows wherever the copy
   * has no paper. It then covers what of itself the copy carries.
   */
  ground?: boolean;
}

export interface PaperPaneProps<Hit> {
  externalPaper?: ExternalPaperLayer;
  /** A host gesture may consume pointer input before normal picking/panning. */
  gesture?: PointerGesture;
  blocked?: boolean;
  status?: ReactNode;
  ref?: Ref<CpSurfaceControls>;
  /**
   * The paper, through the shared painter (`paperSceneToFoldedGeometry`) on
   * the folded channel; null for none. Its points are user space, placed
   * through {@link modelToSvg}: built with that map as its `toScenePx`.
   */
  scene: PaperScene | null;
  look: PaperLook;
  /**
   * The pane's frame → user space: the one map the camera, every channel
   * but the paper's, the hit test and the `layers` are drawn and asked
   * through. The paper is placed through it too, so paint, tints and hits
   * agree. A turn or a shift of the paper is part of it (Fold's display
   * offset), never applied to one of them alone.
   */
  modelToSvg: (point: Point) => Point;
  /** Strokes on the crease channel, under the paper: a crease pattern as Edit draws one (`cpPatternStrokes`). */
  creases?: StrokeGeometry | null;
  /** Fills under everything the pane draws, its creases and paper too: a tint that must not veil a crease. */
  underFills?: FillGeometry | null;
  /** Fills over the paper and the creases (the overlay fill channel), in the pane's frame. */
  fills?: FillGeometry | null;
  /** Strokes over everything (the preview channel), in the pane's frame. */
  strokes?: StrokeGeometry | null;
  /**
   * Edit's foldability markers, in the pane's frame (`buildCpDiagnosticMarkers`):
   * over the paper and the creases, a fixed size on screen, as Edit's canvas
   * draws them. Absent, none.
   */
  diagnosticMarkers?: MarkerGeometry | null;
  /** Edit's big-little-big wedges under them, in the pane's frame (`buildCpDiagnosticWedges`). Absent, none. */
  diagnosticWedges?: WedgeGeometry | null;
  /** What follows the pointer, from what is under it (by `sameHit`, so never per move along one thing). */
  overlay?: (hovered: Hit | null) => PaperPaneOverlay;
  /** The width the crease, preview and overlay strokes draw at in one frame, device px. */
  strokeWidthPx: (frame: CpSurfaceFrameScales) => number;
  /**
   * The paper's cells, in the pane's frame (`StackHitIndex`): with it, the
   * hit test is handed the cell under the point and its faces. Absent, null.
   */
  stacks?: StackHitIndex | null;
  /**
   * What a click at a point of the pane's frame would take, within the radii
   * there (in the pane's units: `radiusScale`), and the stack under it.
   */
  hitTest: (at: Point, radii: CpSurfaceHitRadii, stack: StackHit | null) => Hit | null;
  /** The same target as a frame ago, by identity rather than position. */
  sameHit: (a: Hit, b: Hit) => boolean;
  /** Whether a click would take what is under the pointer, which the cursor then says. Every hit by default. */
  isTarget?: (hit: Hit) => boolean;
  onPick: (hit: Hit | null) => void;
  /** Told what is under the pointer whenever that changes. */
  onHover?: (hovered: Hit | null) => void;
  /**
   * The pane's units per Edit model unit, which the surface measures hit
   * radii in: the same share of the paper on both. 1 by default.
   */
  radiusScale?: number;
  /** What the camera fits, in user space. */
  contentBounds: UserBounds | null;
  /** How much of the pane `contentBounds` fills at a fit (`useCpSurface`); its default unless given. */
  fitShare?: number;
  /** The camera refits when this changes (`useCpSurface`). */
  framingKey: string;
  /** The view a new `framingKey` opens at, in place of the fit (`useCpSurface`). */
  initialCamera?: UserCamera | null;
  /** Told the camera whenever it has moved (`useCpSurface`). */
  onCameraChange?: (camera: UserCamera) => void;
  /** What the content is: when it changes, the camera keeps its view while the content still shows (`useCpSurface`). */
  keepInViewKey?: string | null;
  /** What must still show across a new `keepInViewKey`; `contentBounds` when absent. */
  keepInViewBounds?: UserBounds | null;
  /** The pane's edges something over it covers, CSS px: the fit keeps the paper out from under it. */
  inset?: CpSurfaceInset | null;
  wheelGesture: WheelGesturePreference;
  /** The user's snap radius, in Edit's model units. */
  snapRadius: number;
  /** Theme colours are DOM-resolved; the overlay is uploaded again when this changes. */
  themeKey?: string;
  onZoomPercentChange?: (percent: number) => void;
  /** Called when a press on the pane begins: the pane the keyboard's zoom now means. */
  onActivate?: () => void;
  /** Layers drawn over the canvas through its camera. */
  layers?: (view: CpSurfaceView) => ReactNode;
  /** The canvas's accessible name. */
  ariaLabel: string;
  /** The canvas's test id. */
  testId?: string;
  /** Data attributes on the pane's box, by which its host finds it. */
  markers?: Readonly<Record<`data-${string}`, string>>;
  /** The `surface` a renderer that fails to start is reported under. */
  errorSurface: string;
  /**
   * The surface's opt-in orbit mode (`useCpSurface`'s `orbit`): Fold's folded
   * pane, whose 3D states turn under a drag. Fixed at mount whether there is
   * one.
   */
  orbit?: () => CpSurfaceOrbit | null;
  /**
   * Handed the pane's canvas once it mounts, and null as it goes, to read
   * from: where it is on screen, and where the pointer was over it. Never to
   * style: a host that moves the picture uses {@link PaperPaneProps.picture}.
   */
  onCanvas?: (canvas: HTMLCanvasElement | null) => void;
  /**
   * A host that shows the drawn picture moved, frame by frame outside React:
   * turned out of the page by a CSS transform, or faded (Fold's folded pane:
   * the hand-off from 3D turns the flat picture with the camera, and the
   * entry into 3D fades it out). The pane then shows a copy of its canvas on
   * a layer of its own, and the canvas itself — where presses land, and what
   * the camera and the pointer are measured against — stays where it is,
   * unseen. Fixed at mount whether there is one.
   */
  picture?: PaperPanePictureHost;
}

/** How the drawn picture is shown moved: a CSS transform about the canvas's top-left corner, and an opacity. */
export interface PaperPanePictureShown {
  transform: string;
  opacity: number;
}

/** A host that moves the drawn picture (see {@link PaperPaneProps.picture}). */
export interface PaperPanePictureHost {
  /** Told the camera of each frame the pane draws, before it draws it: what the host moves the picture by. */
  onFrame: (frame: CpSurfacePaperFrame) => void;
  /**
   * Handed, once the pane mounts (null as it goes), what shows the picture
   * moved, or as drawn (null). Cheap to call every frame.
   */
  bind: (show: ((shown: PaperPanePictureShown | null) => void) | null) => void;
}

const everyHit = () => true;

/**
 * A pane that paints paper: a WebGL canvas on `useCpSurface` (the renderer's
 * lifecycle, the camera, pan, pinch and wheel, a click told from a drag, the
 * hover probe) with a paper scene on its folded channel, painted in the look
 * it is handed through the pipeline Edit's figures, the Diagram and Pose share
 * (`paperSceneToFoldedGeometry`), and its other channels the caller's:
 * creases, fills under and over, Edit's foldability markers, strokes and
 * points over all, and what follows the pointer.
 *
 * Every prop is a channel or the surface's; none says what the paper means.
 * Fold's two panes are this, through `FoldPane`; so are the Layer order
 * dialog's (`implementation-plans/layer-order-dialog.md`, U7). Not the Fold
 * workspace's Paper tab (`FoldPaperPane`).
 *
 * A press focuses the pane, so keys the host gives it land there rather than
 * on the control the press left, and the held modifiers are read off every
 * pointer event before the canvas hit-tests it, as Edit's canvas does: a key
 * whose key-up landed in another window would otherwise stay held. It
 * publishes into no store and registers no singleton; the host holds the
 * camera verbs through `ref`.
 */
export function PaperPane<Hit>(props: PaperPaneProps<Hit>) {
  const {
    ref,
    externalPaper,
    gesture,
    blocked,
    status,
    scene,
    look,
    modelToSvg,
    creases = null,
    underFills = null,
    fills = null,
    strokes = null,
    diagnosticMarkers = null,
    diagnosticWedges = null,
    overlay,
    strokeWidthPx,
    stacks = null,
    hitTest,
    sameHit,
    isTarget = everyHit,
    onPick,
    onHover,
    radiusScale = 1,
    contentBounds,
    fitShare,
    framingKey,
    initialCamera,
    onCameraChange,
    keepInViewKey = null,
    keepInViewBounds = null,
    inset = null,
    wheelGesture,
    snapRadius,
    themeKey,
    onZoomPercentChange,
    onActivate,
    layers,
    ariaLabel,
    testId,
    markers,
    errorSurface,
    orbit,
    onCanvas,
    picture,
  } = props;
  const [view, setView] = useState<CpSurfaceView | null>(null);

  // The drawn picture shown moved (`picture`): a copy of the canvas on a layer of its own, redrawn after each frame.
  const pictureRef = useRef<HTMLCanvasElement | null>(null);
  const surfaceRef = useRef<HTMLCanvasElement | null>(null);
  const shownRef = useRef<PaperPanePictureShown | null>(null);
  const externalPicture = externalPaper?.picture;
  const externalPictureRef = useRef(externalPicture);
  useLayoutEffect(() => {
    externalPictureRef.current = externalPicture;
  });
  const copyPicture = useCallback(() => {
    const copy = pictureRef.current;
    const surface = surfaceRef.current;
    if (!copy || !surface || !shownRef.current) return;
    if (copy.width !== surface.width) copy.width = surface.width;
    if (copy.height !== surface.height) copy.height = surface.height;
    const context = copy.getContext('2d');
    if (!context) return;
    context.clearRect(0, 0, copy.width, copy.height);
    // The external paper that is part of the picture, under the canvas's own drawing, stretched over the same box.
    const under = externalPictureRef.current?.();
    if (under) context.drawImage(under, 0, 0, copy.width, copy.height);
    context.drawImage(surface, 0, 0);
  }, []);
  const externalFrameOf = externalPaper?.onFrame;
  const pictureFrameOf = picture?.onFrame;
  const onPaperFrame = useMemo(
    () =>
      externalFrameOf && pictureFrameOf && externalFrameOf !== pictureFrameOf
        ? (frame: CpSurfacePaperFrame) => {
            externalFrameOf(frame);
            pictureFrameOf(frame);
          }
        : (externalFrameOf ?? pictureFrameOf),
    [externalFrameOf, pictureFrameOf]
  );

  const {
    canvasRef,
    rendererRef,
    rendererGeneration,
    rendererStatus,
    hovered,
    dragging,
    render,
    controls,
  } = useCpSurface<Hit>({
    modelToSvg,
    alpha: true,
    transparent: !!externalPaper,
    onPaperFrame,
    ...(picture ? { onRendered: copyPicture } : {}),
    presentedPaperFrame: externalPaper?.presentedFrame,
    contentBounds,
    fitShare,
    framingKey,
    initialCamera,
    onCameraChange,
    keepInViewKey,
    keepInViewBounds,
    inset,
    wheelGesture,
    snapRadius,
    // The surface measures radii in Edit's units; the same share of this paper.
    hitTest: (point, radii) =>
      hitTest(
        point,
        { point: radii.point * radiusScale, line: radii.line * radiusScale },
        stacks?.stackAt(point) ?? null
      ),
    sameHit,
    onPick,
    strokeWidths: (frame) => ({
      strokeWidthPx: strokeWidthPx(frame),
      // A stroke multiplier on the folded channel is pt: device px per pt
      // is the unit, as Edit's canvas draws its figures.
      foldedStrokeWidthPx: ptToDevicePx(1, frame.ratio),
    }),
    onViewChange: setView,
    onZoomPercentChange,
    errorSurface,
    ...(orbit ? { orbit } : {}),
  });

  useImperativeHandle(ref, () => controls, [controls]);
  useLayoutEffect(() => {
    surfaceRef.current = canvasRef.current;
  });
  useLayoutEffect(() => {
    if (!onCanvas) return;
    onCanvas(canvasRef.current);
    return () => onCanvas(null);
  }, [onCanvas, canvasRef]);
  // The picture shown moved, or as drawn: the copy turned and faded over the canvas, which goes unseen beneath.
  const bindPicture = picture?.bind;
  useLayoutEffect(() => {
    if (!bindPicture) return;
    const show = (shown: PaperPanePictureShown | null) => {
      const copy = pictureRef.current;
      const surface = canvasRef.current;
      const layer = copy?.parentElement;
      if (!copy || !surface || !layer) return;
      const was = shownRef.current;
      shownRef.current = shown;
      if (!shown) {
        if (!was) return;
        delete layer.dataset.shown;
        delete surface.dataset.pictureMoved;
        copy.style.transform = '';
        copy.style.opacity = '';
        return;
      }
      copy.style.transform = shown.transform;
      copy.style.opacity = String(shown.opacity);
      if (was) return;
      layer.dataset.shown = '';
      surface.dataset.pictureMoved = '';
      copyPicture();
    };
    bindPicture(show);
    return () => {
      show(null);
      bindPicture(null);
    };
  }, [bindPicture, canvasRef, copyPicture]);
  const registerRedraw = externalPaper?.registerRedraw;
  useLayoutEffect(() => registerRedraw?.(render), [registerRedraw, render]);
  // The canvas is clear over an external layer and on the pane's ground without one: drawn again in the
  // commit that adds or takes the layer, so no frame shows it clear over what is no longer there (Fold's
  // floor, gone as the way back to 2D ends).
  const transparent = !!externalPaper;
  useLayoutEffect(() => {
    render();
  }, [transparent, render]);

  // The paper: the scene through the painter, in the look it is handed.
  const { style, policy, faceAlpha, faces } = look;
  const geometry = useMemo(
    () =>
      scene ? paperSceneToFoldedGeometry(scene, style, { policy, faceAlpha, faces }) : EMPTY_FOLDED,
    [scene, style, policy, faceAlpha, faces]
  );
  // Each channel is handed over in an effect of its own, so a change uploads
  // only what changed; the frame is drawn once, after them all (below).
  useEffect(() => {
    rendererRef.current?.setFolded(geometry);
  }, [geometry, rendererGeneration, rendererRef]);

  useEffect(() => {
    rendererRef.current?.setStrokes(creases ?? EMPTY_STROKES);
  }, [creases, rendererGeneration, rendererRef]);

  useEffect(() => {
    rendererRef.current?.setSheetFill(underFills);
  }, [underFills, rendererGeneration, rendererRef]);

  // As Edit's canvas hands them over: nothing to draw is none.
  useEffect(() => {
    rendererRef.current?.setDiagnosticMarkers(
      diagnosticMarkers && diagnosticMarkers.count > 0 ? diagnosticMarkers : null
    );
  }, [diagnosticMarkers, rendererGeneration, rendererRef]);

  useEffect(() => {
    rendererRef.current?.setDiagnosticWedges(
      diagnosticWedges && diagnosticWedges.count > 0 ? diagnosticWedges : null
    );
  }, [diagnosticWedges, rendererGeneration, rendererRef]);

  // What follows the pointer, over the pane's own fills and strokes.
  const feedback = useMemo(() => overlay?.(hovered) ?? NO_OVERLAY, [overlay, hovered]);
  useEffect(() => {
    rendererRef.current?.setSheetMarks(feedback.underFills ?? null);
  }, [feedback, rendererGeneration, rendererRef]);
  useEffect(() => {
    rendererRef.current?.setDiagnosticFills(joinFills(fills, feedback.fills ?? null));
  }, [fills, feedback, rendererGeneration, rendererRef]);
  useEffect(() => {
    const renderer = rendererRef.current;
    if (!renderer) return;
    renderer.setOverlayPoints(feedback.points ?? null);
    renderer.setPreview(concatStrokes(strokes, feedback.strokes ?? null));
  }, [feedback, strokes, themeKey, rendererGeneration, rendererRef]);

  // One frame for whatever changed in this commit: a hover that moves the
  // overlay's fills and its points draws once, not once a channel.
  const externalFrame = externalPaper?.onFrame;
  useEffect(() => {
    render();
  }, [
    geometry,
    creases,
    underFills,
    fills,
    feedback,
    strokes,
    diagnosticMarkers,
    diagnosticWedges,
    themeKey,
    rendererGeneration,
    externalFrame,
    render,
  ]);

  useEffect(() => {
    onHover?.(hovered);
  }, [onHover, hovered]);

  const cursor = cpCanvasCursor({
    panToolActive: false,
    panModifierHeld: false,
    panDragging: dragging,
    creaseHovered: hovered !== null && isTarget(hovered),
  });

  return (
    <div
      {...markers}
      className={styles.pane}
      tabIndex={-1}
      onPointerMoveCapture={(event) => {
        if (!gesture?.move(event)) syncHeldModifiersFromEvent(event);
      }}
      onPointerUpCapture={(event) => {
        if (!gesture?.end(event)) syncHeldModifiersFromEvent(event);
      }}
      onPointerCancelCapture={(event) => {
        gesture?.end(event);
      }}
      onPointerDownCapture={(event) => {
        if (blocked) {
          event.stopPropagation();
          event.preventDefault();
          return;
        }
        if (gesture?.down(event)) return;
        syncHeldModifiersFromEvent(event);
        onActivate?.();
        if (document.activeElement !== event.currentTarget)
          event.currentTarget.focus({ preventScroll: true });
      }}
    >
      {externalPaper?.layer}
      {picture && (
        // Over an opaque canvas, or an external paper that is part of the picture (the copy carries it), the copy
        // carries its ground, and the ground shows where it no longer covers; over any other external layer, or
        // one that carries the ground, that layer.
        <div
          className={styles.picture}
          data-paper-picture=""
          data-ground={externalPaper && (externalPaper.ground || !externalPicture) ? undefined : ''}
          aria-hidden="true"
        >
          <canvas ref={pictureRef} className={styles.pictureCanvas} />
        </div>
      )}
      <canvas
        ref={canvasRef}
        className={styles.surface}
        role="img"
        aria-label={ariaLabel}
        data-testid={testId}
        style={cursor ? { cursor } : undefined}
      />
      {view && layers?.(view)}
      {status}
      {rendererStatus && <CpRendererUnavailable status={rendererStatus} />}
    </div>
  );
}
