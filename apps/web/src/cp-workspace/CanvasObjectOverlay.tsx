import {
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
  type MouseEvent as ReactMouseEvent,
  type MutableRefObject,
  type PointerEvent as ReactPointerEvent,
} from 'react';
import type { CpOverlayView } from './CreasePatternWebglCanvas';
import { useCpOverlayViews } from './cpOverlayViewStore';
import { useWheelPassthrough } from '../hooks/useWheelPassthrough';
import { isOpenLayerTarget, isShortcutEditingTarget } from '../keyboard/shortcutDispatcher';
import { IMAGE_ROTATION_SNAP_RADIANS } from './images/cpImage';
import {
  TRANSFORM_STROKE_PX,
  transformHandleAt,
  transformHandleSizes,
  transformHandles,
  type TransformHandleSizes,
  type TransformHandles,
} from '../lib/transformBox';
import { useIsCoarsePointerSurface } from '../platform/pointerSurface';
import {
  boxCornersModel,
  overlayCssDeltaToModel,
  overlayCssToModel,
  overlayModelToCss,
  resizeAnnotationBox,
  resizeAspectLock,
  snapAngle,
  type AnnotationBox,
  type AnnotationResizeHandle,
  type Vec2,
} from './annotations/annotationTransform';
import { withShiftLatch } from './touchModifiers/shiftLatch';
import { cpSurfaceGestures } from './gestures/cpSurfaceGestures';
import type { GesturePointer } from '../lib/gestures/touchArbiter';
import type { TransformableCanvasObject } from './canvasObjects/transformableObject';
import {
  cpSurfacePanPress,
  cpSurfacePress,
  type CpSurfacePressHandle,
} from './picking/cpSurfacePressRegistry';
import { usePanModifierHeld } from './cpCanvasCursor';

/**
 * DOM overlay for direct-manipulating canvas objects — reference images, text
 * boxes and folded figures — on the WebGL surface. Those are drawn variously on
 * the GPU and on their own DOM layer; this SVG layer draws the selection outline
 * and handles, and hosts the select / move / resize / rotate pointer gestures
 * every kind shares.
 *
 * The overlay knows nothing about the kinds themselves. It consumes
 * {@link TransformableCanvasObject} — a rotated box plus an aspect-lock policy —
 * and reports gestures back as box updates. Kind-specific affordances arrive as
 * optional capability callbacks: `onToggleCrop` (an image's double-click puts its
 * handles into crop mode) and `onRequestEdit` (a text box's double-click opens
 * the inline editor, during which that box's chrome is suppressed so the Lexical
 * editor receives events).
 *
 * Handle positions are projected from each box's corners through the camera
 * affine for that object's space — {@link CpOverlayView} for model-space
 * annotations, the user-space affine for folded figures — so chrome matches the
 * object exactly under rotation and non-uniform zoom. The transform math runs in
 * object space (annotationTransform), so it is camera-agnostic. Where the
 * handles sit, and their sizes, are `lib/transformBox.ts`'s, which the
 * Diagram's transform box draws from too.
 */

/** A box update produced by a gesture. Partial: a move only reports a centre. */
export interface CanvasObjectBoxUpdate {
  center?: Vec2;
  width?: number;
  height?: number;
  rotation?: number;
}

type Drag =
  | {
      kind: 'move';
      id: string;
      startClient: Vec2;
      startCenter: Vec2;
      /**
       * What held the selection when this press landed, so a gesture that turns
       * out to be a pinch can put it back. Only a body press selects, which is
       * why only this variant carries it.
       */
      selectionBefore: string | null;
      moved: boolean;
      /** Whether the first move opened the undo bracket. */
      bracketOpen: boolean;
    }
  | {
      kind: 'resize';
      id: string;
      handle: AnnotationResizeHandle;
      startObject: TransformableCanvasObject;
      /** When true the handle crops instead of scaling (image only). */
      crop: boolean;
      /**
       * How far from the handle's middle a finger's press landed, in object
       * space: the handle is drawn out by the pointer's travel since the
       * press, so a press anywhere in its touch target does not jump the box
       * on the first move, as the Diagram's box does not. Zero for a mouse,
       * whose press lands on the square as drawn and takes it to the pointer,
       * as it always has.
       */
      grab: Vec2;
      moved: boolean;
      bracketOpen: boolean;
    }
  | {
      kind: 'rotate';
      id: string;
      startRotation: number;
      startPointerAngle: number;
      center: Vec2;
      moved: boolean;
      bracketOpen: boolean;
    };

/**
 * The contacts this overlay has reported down for and not yet reported up for,
 * by pointer id.
 *
 * A map rather than a single slot for two reasons, both narrow and both ending
 * in the same stuck state: a release whose press landed elsewhere can still fire
 * on a polygon, and two fingers can land on this chrome at once (a body and a
 * handle). Either would clear the wrong entry.
 */
type ContactRef = MutableRefObject<Map<number, GesturePointer>>;

/**
 * The crease pattern, when this press is its business rather than the object's —
 * null when the object keeps it.
 *
 * Two separate grounds, and which apply depends on the object:
 *
 * - **A camera press is nobody's.** Meta, the middle button and the hand tool
 *   all pan, and pan is unclaimable by design upstream. It is handed over for
 *   every object, opaque ones included: a folded figure or a simulation window
 *   used to swallow a Cmd+drag and *move itself* instead, which is a pan that
 *   dies over part of the canvas.
 * - **A crease press outranks only what you can see the pattern through** — a
 *   reference image, drawn under the pattern so you can trace on top of it, or a
 *   text box, whose bounds are mostly empty. Either way the body polygon sits
 *   above the canvas and is handed the press first, which is why a crease
 *   crossing one used to be unselectable: this layer took the press and the
 *   canvas' hit test never ran at all.
 *
 * Nothing registered means no crease pattern is mounted, or WebGL was
 * unavailable; behaving exactly as before this existed is then the right answer.
 */
function surfaceClaiming(
  event: ReactPointerEvent<SVGElement> | ReactMouseEvent<SVGElement>,
  object: TransformableCanvasObject
): CpSurfacePressHandle | null {
  const surface = cpSurfacePress();
  if (!surface) return null;
  const claim = surface.pressClaim(event.nativeEvent);
  if (claim === 'pan') return surface;
  return claim === 'crease' && object.yieldsPressToCreases ? surface : null;
}

/**
 * The crease pattern, when this press pans it — the half of
 * {@link surfaceClaiming} that holds for chrome.
 *
 * The resize and rotate handles are small, deliberate and drawn on top, so a
 * crease beneath one does not take its press or an object over a dense pattern
 * could not be sized at all. A pan is different in kind: it is not a claim on
 * what is underneath, it is the camera moving, and nothing on this surface may
 * refuse it.
 */
function cameraClaiming(event: ReactPointerEvent<SVGElement>): CpSurfacePressHandle | null {
  return cpSurfacePanPress(event.nativeEvent);
}

/**
 * Take the press, and ask the surface whether it is ours to act on.
 *
 * The capture is unconditional and the drag is not. Even when a camera gesture
 * wins, this contact is one of the fingers *driving* it: holding the pointer is
 * what keeps its motion arriving here to be reported, and a pinch whose moving
 * finger is the one on the window would otherwise measure nothing at all. What
 * the verdict decides is only whether a drag starts.
 *
 * Outside the component on purpose. It reads a ref and module state and nothing
 * else, and the handlers that call it are memoised — so were it defined in the
 * body, adding a prop to it one day would go stale in a way nothing reports.
 */
function claimSurfacePress(event: ReactPointerEvent<SVGElement>, contactRef: ContactRef): boolean {
  event.stopPropagation();
  event.preventDefault();
  event.currentTarget.setPointerCapture(event.pointerId);
  contactRef.current.set(event.pointerId, {
    pointerId: event.pointerId,
    pointerType: event.pointerType,
    clientX: event.clientX,
    clientY: event.clientY,
  });
  return cpSurfaceGestures.down(event, 'overlay') === 'forward';
}

/** End a contact {@link claimSurfacePress} reported, and drop the capture. */
function releaseSurfaceContact(event: ReactPointerEvent<SVGElement>, contactRef: ContactRef): void {
  contactRef.current.delete(event.pointerId);
  // Reported even for a pointer this overlay never claimed: the arbiter routes
  // an unknown release the same way the canvas does, and a release whose press
  // landed on another layer genuinely can arrive here.
  cpSurfaceGestures.up(event);
  if (event.currentTarget.hasPointerCapture?.(event.pointerId)) {
    event.currentTarget.releasePointerCapture(event.pointerId);
  }
}

function objectCornersCss(
  object: TransformableCanvasObject,
  views: { model: CpOverlayView; user: CpOverlayView }
): Vec2[] {
  const view = views[object.space];
  return boxCornersModel(object.box).map((corner) => overlayModelToCss(view, corner));
}

export function CanvasObjectOverlay({
  objects,
  selectedId,
  suppressedId,
  inertBodyIds,
  interactive,
  panToolActive,
  onSelect,
  onUpdate,
  onCropUpdate,
  onRequestEdit,
  onContextMenu,
  canCrop,
  onGestureStart,
  onGestureCommit,
  onGestureCancel,
}: {
  objects: readonly TransformableCanvasObject[];
  selectedId: string | null;
  /** Id whose chrome is hidden (a text box being inline-edited owns its events). */
  suppressedId: string | null;
  /**
   * Ids whose *body* takes no pointer events, while their handles still do.
   *
   * For an object whose content is itself interactive — a focused inline
   * simulation, which orbits on drag — the body polygon sits above that content
   * and would otherwise swallow every gesture meant for it, moving the object
   * instead. Distinct from {@link suppressedId}, which removes the chrome
   * altogether: here the selection outline and the resize/rotate handles remain,
   * so the object can still be sized and turned.
   */
  inertBodyIds?: ReadonlySet<string>;
  interactive: boolean;
  /**
   * The hand tool is on, so a drag anywhere pans. **Cursor only** — where a
   * press is routed is decided by asking the surface (see `cameraClaiming`), so
   * forgetting this prop can dress a body wrongly but can never move an object
   * that should have panned.
   */
  panToolActive?: boolean;
  onSelect: (id: string | null) => void;
  onUpdate: (id: string, patch: CanvasObjectBoxUpdate) => void;
  /**
   * Crop drag for a croppable object. Given the dragged handle and the pointer
   * in object space, the owner applies its own crop math (which needs the source
   * pixels the overlay knows nothing about).
   */
  onCropUpdate?: (id: string, handle: AnnotationResizeHandle, pointer: Vec2) => void;
  /** Double-click on an editable object (a text box) requests inline editing. */
  onRequestEdit?: (id: string) => void;
  /**
   * Right-click on an object. The overlay sits above the canvas and takes the
   * press first, so without this the canvas's own context-menu handling never
   * runs and the browser's native menu wins.
   */
  onContextMenu?: (id: string, clientX: number, clientY: number) => void;
  /** Whether this object supports crop mode (double-click toggles it). */
  canCrop?: (id: string) => boolean;
  /**
   * Called on the first pointer move that actually moves the object (never on
   * the press — a click must not open an undo bracket), to snapshot for undo.
   * Answering `false` refuses the drag: another surface holds the layer's
   * bracket, so a move could not be recorded and must not happen. A caller
   * that returns nothing is taken as consenting.
   */
  onGestureStart?: (id: string) => boolean | void;
  /** Called once a gesture actually changed the object, for undo/labeling. */
  onGestureCommit?: (id: string, kind: 'move' | 'resize' | 'rotate' | 'crop') => void;
  /**
   * Called when a gesture that opened its bracket ends without a commit — the
   * pointer was cancelled, or a camera gesture took the surface — so the
   * snapshot is dropped rather than left for a later commit to close.
   */
  onGestureCancel?: (id: string) => void;
}) {
  // Live camera, subscribed directly so only this overlay re-renders per frame.
  const views = useCpOverlayViews();
  /**
   * A pan press is armed, so every body and handle here says `grab` and none of
   * them promise what they normally do.
   *
   * Read as *state* rather than off the last pointer event, because that is what
   * it is: pressing Cmd with the pointer already still over an image has to
   * change the cursor, and no pointer event fires for it. The surface's
   * `hoverCursor` cannot answer this half — see the note on that method.
   *
   * Cursor only. Nothing routes a press on it; the surface is asked for that, so
   * the two cannot disagree about where a press goes.
   */
  const panArmed = usePanModifierHeld() || (panToolActive ?? false);
  /**
   * A mouse's handles, or a finger's: further apart, larger, and each with a
   * touch target round it (`lib/transformBox.ts`, 18d follow-up).
   */
  const handleSizes = transformHandleSizes(useIsCoarsePointerSurface());
  const dragRef = useRef<Drag | null>(null);
  /**
   * The contacts this overlay has reported to the surface arbiter and not yet
   * reported the release of.
   *
   * Held so unmounting mid-gesture cannot strand one. A contact the arbiter
   * still believes is down makes every later single touch look like the second
   * finger of a pinch, so the canvas would stop drawing entirely — a leak that
   * outlives the component that caused it, and the one failure here worth the
   * bookkeeping.
   */
  const contactRef = useRef<Map<number, GesturePointer>>(new Map());
  // State rather than a ref: the wheel listener below has to re-attach when this
  // element arrives, which a ref would not tell anyone about.
  const [overlay, setOverlay] = useState<SVGSVGElement | null>(null);
  // The canvas this overlay is mounted over. Resolved as a sibling rather than
  // through `resolveCpViewportCanvas`, which the portaled toolbars need: this
  // overlay is mounted next to its own canvas and can name it exactly.
  const siblingCanvas = useCallback(
    () => overlay?.parentElement?.querySelector('canvas') ?? null,
    [overlay]
  );
  // Crop mode (croppable objects only): handles adjust the crop rect.
  const [cropMode, setCropMode] = useState(false);
  useEffect(() => setCropMode(false), [selectedId]);

  /**
   * The body currently showing the *surface's* cursor instead of its own move
   * cursor, because the pointer is over a crease drawn on top of it.
   *
   * State rather than an imperative `style.cursor` write, even though this
   * updates from a pointer handler: React re-applies the polygon's inline style
   * on every camera frame, so a direct write would be silently reverted the next
   * time the view moved. It only changes when the answer flips — crossing onto
   * or off a crease — so the extra renders are a handful per second at most,
   * against an overlay that already re-renders per camera frame.
   */
  const [yieldedCursor, setYieldedCursor] = useState<{ id: string; cursor: string } | null>(null);
  /**
   * The pending cursor probe, coalesced to at most one per animation frame.
   *
   * Bounding it matters because the probe is a hit test, and a high-rate pointer
   * reports far more often than the screen redraws. One per frame costs tens of
   * microseconds at a working zoom and stays under a millisecond in the worst
   * case measured (50k creases at 0.1× zoom) — see `surfacePressClaim`.
   */
  const cursorProbeRef = useRef<{
    frame: number;
    id: string;
    clientX: number;
    clientY: number;
    metaKey: boolean;
  } | null>(null);
  useEffect(
    () => () => {
      if (cursorProbeRef.current) cancelAnimationFrame(cursorProbeRef.current.frame);
      cursorProbeRef.current = null;
    },
    []
  );

  // Escape steps back one level: exit crop mode if cropping, else deselect.
  // Deselect via empty-canvas click is handled by the canvas background path
  // (CreasePatternPanel onSelect); this covers the keyboard. Ignored while
  // typing or inline-editing a text box, and while the key is aimed into an
  // open layer — the object's own context menu above all, whose Escape used to
  // dismiss the menu *and* deselect the object it was about.
  //
  // Yields on the target and not on `defaultPrevented`: the shortcut runtime's
  // `viewport.cancel` claims every canvas Escape ahead of this listener, so a
  // claimed key is the normal case here, not a sign that someone else acted.
  useEffect(() => {
    if (!interactive || !selectedId || suppressedId) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      if (isShortcutEditingTarget(event.target) || isOpenLayerTarget(event.target)) return;
      if (cropMode) setCropMode(false);
      else onSelect(null);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [interactive, selectedId, suppressedId, cropMode, onSelect]);

  const pointerToObject = useCallback(
    (event: ReactPointerEvent, space: 'model' | 'user'): Vec2 | null => {
      const rect = overlay?.getBoundingClientRect();
      if (!rect || !views) return null;
      return overlayCssToModel(views[space], {
        x: event.clientX - rect.left,
        y: event.clientY - rect.top,
      });
    },
    [overlay, views]
  );

  const claimPress = (event: ReactPointerEvent<SVGElement>) => claimSurfacePress(event, contactRef);
  const releaseContact = (event: ReactPointerEvent<SVGElement>) =>
    releaseSurfaceContact(event, contactRef);

  const handleBodyDown = useCallback(
    (event: ReactPointerEvent<SVGPolygonElement>, object: TransformableCanvasObject) => {
      if (!interactive || object.locked) return;
      // Before anything else, including the arbiter: the creases are drawn over
      // this object, and this press landed on one of them (or is a pan, which
      // nothing may claim). Hand the *native* event over — the canvas calls
      // `preventDefault()` on it and takes capture for the real pointer id,
      // which is what redirects the rest of the gesture there, overriding the
      // implicit capture a touch or pen press gives this polygon.
      //
      // Nothing else may happen on this path. No selection, no capture, and in
      // particular no contact reported to the touch arbiter: the canvas reports
      // its own with origin 'canvas', and two layers reporting one press would
      // leave the arbiter believing a finger is still down — after which every
      // later touch looks like the second finger of a pinch and the canvas
      // stops drawing entirely.
      const surface = surfaceClaiming(event, object);
      if (surface) {
        surface.press(event.nativeEvent);
        return;
      }
      // Only the primary button drags. A secondary press selects and lets the
      // context menu open: starting a move here would capture the pointer, and
      // the release that dismisses the menu lands outside this element — leaving
      // the drag live so the object then follows the cursor unbidden.
      if (event.button !== 0) {
        event.stopPropagation();
        onSelect(object.id);
        return;
      }
      if (!claimPress(event)) return;
      // Selected on press, not on release: the outline has to be up while the
      // object is being dragged. What makes that safe when the press turns out
      // to be the first finger of a pinch is `selectionBefore` — see `abortDrag`.
      onSelect(object.id);
      // The undo bracket opens on the first move that moves the object, not
      // here: a click must not hold the layer's bracket.
      dragRef.current = {
        kind: 'move',
        id: object.id,
        startClient: { x: event.clientX, y: event.clientY },
        startCenter: { x: object.box.center.x, y: object.box.center.y },
        selectionBefore: selectedId,
        moved: false,
        bracketOpen: false,
      };
    },
    [interactive, onSelect, selectedId]
  );

  const handleResizeDown = useCallback(
    (
      event: ReactPointerEvent<SVGElement>,
      object: TransformableCanvasObject,
      handle: AnnotationResizeHandle
    ) => {
      if (!interactive || object.locked) return;
      // Before the button check, and before anything else: a handle is chrome
      // that outranks the creases under it, but it does not outrank the camera.
      // Meta, the middle button and the hand tool pan from here as they do from
      // anywhere else on the surface — and since the button check below only ever
      // let the primary button through, a middle-button pan started on a handle
      // used to do nothing at all.
      const surface = cameraClaiming(event);
      if (surface) {
        surface.press(event.nativeEvent);
        return;
      }
      if (event.button !== 0) return;
      if (!claimPress(event)) return;
      const pointer = pointerToObject(event, object.space);
      const held = transformHandles(boxCornersModel(object.box), {
        cornersOnly: false,
        rotateOffset: 0,
      }).scale.find((each) => each.handle === handle)?.at;
      dragRef.current = {
        kind: 'resize',
        id: object.id,
        handle,
        startObject: object,
        crop: cropMode && (canCrop?.(object.id) ?? false),
        grab:
          handleSizes.target > 0 && pointer && held
            ? { x: pointer.x - held.x, y: pointer.y - held.y }
            : { x: 0, y: 0 },
        moved: false,
        bracketOpen: false,
      };
    },
    [interactive, cropMode, canCrop, pointerToObject, handleSizes]
  );

  const handleRotateDown = useCallback(
    (event: ReactPointerEvent<SVGElement>, object: TransformableCanvasObject) => {
      if (!interactive || object.locked) return;
      // Same as the resize handles: chrome outranks the creases, not the camera.
      const surface = cameraClaiming(event);
      if (surface) {
        surface.press(event.nativeEvent);
        return;
      }
      if (event.button !== 0) return;
      if (!claimPress(event)) return;
      const pointer = pointerToObject(event, object.space);
      const angle = pointer
        ? Math.atan2(pointer.y - object.box.center.y, pointer.x - object.box.center.x)
        : object.box.rotation;
      dragRef.current = {
        kind: 'rotate',
        id: object.id,
        startRotation: object.box.rotation,
        startPointerAngle: angle,
        center: { x: object.box.center.x, y: object.box.center.y },
        moved: false,
        bracketOpen: false,
      };
    },
    [interactive, pointerToObject]
  );

  /**
   * Keep the body's cursor honest while hovering an object the creases are drawn
   * on top of: `move` only where a press would actually move it, and what the
   * canvas would show where the press would go to the canvas instead.
   *
   * The canvas is *asked* rather than mirrored. Reading its rendered
   * `style.cursor` looks equivalent and is not: the canvas only resolves that
   * while it is receiving the hover, and it is not receiving this one — this
   * overlay is on top of it. Mirroring gave a stale `default` over every crease
   * drawn on a reference image, which is the whole case this exists for.
   */
  const probeBodyCursor = useCallback(
    (event: ReactPointerEvent<SVGElement>, object: TransformableCanvasObject) => {
      if (!object.yieldsPressToCreases || dragRef.current) return;
      const sample = {
        id: object.id,
        clientX: event.clientX,
        clientY: event.clientY,
        metaKey: event.metaKey,
      };
      const pending = cursorProbeRef.current;
      // A probe is already queued for this frame; it should answer for wherever
      // the pointer ended up, not where it was when the frame was booked.
      if (pending) {
        Object.assign(pending, sample);
        return;
      }
      const frame = requestAnimationFrame(() => {
        const probe = cursorProbeRef.current;
        cursorProbeRef.current = null;
        if (!probe) return;
        // Null means the press there is this object's, so it keeps `move`.
        const cursor = cpSurfacePress()?.hoverCursor({ button: 0, ...probe }) ?? null;
        setYieldedCursor(cursor ? { id: probe.id, cursor } : null);
      });
      cursorProbeRef.current = { frame, ...sample };
    },
    []
  );

  /** Drop the yielded cursor when the pointer leaves, so re-entry starts clean. */
  const handlePointerLeave = useCallback(() => {
    if (cursorProbeRef.current) cancelAnimationFrame(cursorProbeRef.current.frame);
    cursorProbeRef.current = null;
    setYieldedCursor(null);
  }, []);

  const handlePointerMove = useCallback(
    (event: ReactPointerEvent<SVGElement>, object: TransformableCanvasObject) => {
      // Reported whether or not this overlay is dragging: while a camera gesture
      // owns the surface this is where one of its fingers is, and the sample it
      // produces goes straight to the canvas' camera.
      const action = cpSurfaceGestures.move(event);
      const drag = dragRef.current;
      if (action !== 'forward' || !drag || !views) return;
      // The first sample that moves the object opens the undo bracket, and a
      // refused bracket ends the drag before it writes anything: a move that
      // could not be recorded must not happen.
      const openBracket = (): boolean => {
        if (drag.bracketOpen) return true;
        if (onGestureStart?.(drag.id) === false) {
          dragRef.current = null;
          return false;
        }
        drag.moved = true;
        drag.bracketOpen = true;
        return true;
      };
      if (drag.kind === 'move') {
        const dCss = {
          x: event.clientX - drag.startClient.x,
          y: event.clientY - drag.startClient.y,
        };
        const dObject = overlayCssDeltaToModel(views[object.space], dCss);
        if (!dObject) return;
        // Sub-pixel jitter on a press is not a move — and not a bracket.
        if (!drag.moved && Math.hypot(dCss.x, dCss.y) <= 1) return;
        if (!openBracket()) return;
        onUpdate(drag.id, {
          center: { x: drag.startCenter.x + dObject.x, y: drag.startCenter.y + dObject.y },
        });
        return;
      }
      const pointer = pointerToObject(event, object.space);
      if (!pointer) return;
      if (!openBracket()) return;
      if (drag.kind === 'resize') {
        // The handle where it was pressed, moved as far as the pointer has.
        const pulled = { x: pointer.x - drag.grab.x, y: pointer.y - drag.grab.y };
        if (drag.crop) {
          onCropUpdate?.(drag.id, drag.handle, pulled);
          return;
        }
        const next = resizeAnnotationBox(
          drag.startObject.box,
          drag.handle,
          pulled,
          // Shift, or the rail's latch standing in for it. Without the latch a
          // touch device cannot escape the aspect lock at all: a reference image
          // is `default-on`, so it can never be distorted, and a text box is
          // `default-off`, so it can never be constrained.
          resizeAspectLock(drag.startObject.aspectLock, withShiftLatch(event.shiftKey))
        );
        onUpdate(drag.id, { center: next.center, width: next.width, height: next.height });
        return;
      }
      // rotate
      const angle = Math.atan2(pointer.y - drag.center.y, pointer.x - drag.center.x);
      let rotation = drag.startRotation + (angle - drag.startPointerAngle);
      if (withShiftLatch(event.shiftKey))
        rotation = snapAngle(rotation, IMAGE_ROTATION_SNAP_RADIANS);
      onUpdate(drag.id, { rotation });
    },
    [views, pointerToObject, onUpdate, onCropUpdate, onGestureStart]
  );

  /**
   * A gesture that never gets its pointerup (pointer cancelled, capture lost)
   * must not stay live, or the object silently follows the cursor afterwards.
   * Drop it without recording — the store already holds the in-progress value,
   * and the bracket it opened is dropped with it so the next real edit still
   * has a sane baseline.
   */
  const handlePointerCancel = useCallback(
    (event: ReactPointerEvent<SVGElement>) => {
      const drag = dragRef.current;
      dragRef.current = null;
      releaseContact(event);
      if (drag?.bracketOpen) onGestureCancel?.(drag.id);
    },
    [onGestureCancel]
  );

  const handlePointerUp = useCallback(
    (event: ReactPointerEvent<SVGElement>) => {
      const drag = dragRef.current;
      dragRef.current = null;
      releaseContact(event);
      if (drag?.moved) {
        onGestureCommit?.(drag.id, drag.kind === 'resize' && drag.crop ? 'crop' : drag.kind);
      }
    },
    [onGestureCommit]
  );

  /**
   * Leave no trace of the press, because a camera gesture has claimed the
   * surface — the second finger of a pinch landed, or a Pencil preempted the
   * hand.
   *
   * Symmetrical with the canvas' `abortInFlightGesture`, and for the same
   * reason: a pinch that nudges a folded figure a few pixels every time is a
   * document edit nobody asked for. The gesture is dropped without committing,
   * so the store lands back on the value it started from with no history entry —
   * exactly what a cancelled gesture already did.
   *
   * **Selection is taken back too, and unlike the geometry it is taken back even
   * when nothing moved.** Fingers of a pinch land tens of milliseconds apart, so
   * the first one has already selected whatever it came down on — reported from
   * a tablet as "it no longer moves the window, but it still selects it". A
   * pinch is a camera gesture and should change nothing else, so the selection
   * goes back to whatever held it, which is usually nothing.
   *
   * A crop drag is the one thing that cannot be restored: the crop rect lives
   * with the owner that applies it, and {@link TransformableCanvasObject} — all
   * this overlay ever sees — carries no trace of it. Dropped uncommitted, as
   * `pointercancel` has always dropped it.
   */
  const abortDrag = useCallback(() => {
    const drag = dragRef.current;
    dragRef.current = null;
    if (!drag) return;
    if (drag.bracketOpen) onGestureCancel?.(drag.id);
    if (drag.kind === 'move') {
      if (drag.selectionBefore !== drag.id) onSelect(drag.selectionBefore);
      if (drag.moved) onUpdate(drag.id, { center: drag.startCenter });
      return;
    }
    // Resize and rotate never selected anything: their handles only exist on the
    // object that already held the selection.
    if (!drag.moved) return;
    if (drag.kind === 'rotate') {
      onUpdate(drag.id, { rotation: drag.startRotation });
    } else if (!drag.crop) {
      const { center, width, height } = drag.startObject.box;
      onUpdate(drag.id, { center, width, height });
    }
  }, [onUpdate, onSelect, onGestureCancel]);

  useEffect(() => cpSurfaceGestures.onAbort('overlay', abortDrag), [abortDrag]);

  // A gesture that outlives the overlay would otherwise leave a contact the
  // arbiter believes is still down. See `contactRef`.
  useEffect(() => {
    const contacts = contactRef.current;
    return () => {
      for (const contact of contacts.values()) cpSurfaceGestures.up(contact);
      contacts.clear();
    };
  }, []);

  const selected = objects.find((object) => object.id === selectedId) ?? null;

  // The interactive polygons/handles capture pointer events, which would
  // otherwise swallow the wheel and stop the canvas zooming while the cursor is
  // over an object.
  useWheelPassthrough(overlay, siblingCanvas);

  if (!views) return null;

  return (
    <svg
      ref={setOverlay}
      className="cp-annotation-overlay"
      style={{
        position: 'absolute',
        inset: 0,
        width: '100%',
        height: '100%',
        pointerEvents: 'none',
        overflow: 'visible',
        // Above the WebGL canvas (5), grid (6), and the text DOM layer (7) so
        // selection handles sit on top of every object kind.
        zIndex: 8,
      }}
      aria-hidden="true"
    >
      {objects.map((object) => {
        if (object.hidden) return null;
        // Suppress chrome for the box being inline-edited so the editor owns
        // pointer events.
        if (object.id === suppressedId) return null;
        const corners = objectCornersCss(object, views);
        const points = corners.map((corner) => `${corner.x},${corner.y}`).join(' ');
        const isSelected = object.id === selectedId;
        const cropping = isSelected && cropMode && (canCrop?.(object.id) ?? false);
        const bodyInert = inertBodyIds?.has(object.id) ?? false;
        const yieldsCursor = yieldedCursor?.id === object.id;
        return (
          <polygon
            key={object.id}
            points={points}
            fill="transparent"
            stroke={
              isSelected ? (cropping ? '#e0a020' : 'var(--accent-primary, #4c9aff)') : 'transparent'
            }
            // A focused body is inert to this overlay and its interior is taking
            // drags — orbiting a 3D figure, running a simulation. Doubling the
            // outline is the only thing on screen that says so, and without it
            // "press again to focus" is a rule with no feedback.
            strokeWidth={
              isSelected ? (bodyInert ? 2 * TRANSFORM_STROKE_PX : TRANSFORM_STROKE_PX) : 0
            }
            strokeDasharray={cropping ? '4 3' : undefined}
            style={{
              pointerEvents: interactive && !object.locked && !bodyInert ? 'auto' : 'none',
              // `move` is a promise that a drag here moves this object, so it has
              // to come off wherever the press would go to the creases instead.
              cursor:
                !interactive || bodyInert
                  ? 'default'
                  : panArmed
                    ? 'grab'
                    : yieldsCursor
                      ? yieldedCursor.cursor
                      : 'move',
              vectorEffect: 'non-scaling-stroke',
            }}
            onPointerDown={(event) => handleBodyDown(event, object)}
            onPointerMove={(event) => {
              probeBodyCursor(event, object);
              handlePointerMove(event, object);
            }}
            onPointerLeave={handlePointerLeave}
            onPointerUp={handlePointerUp}
            onPointerCancel={handlePointerCancel}
            onContextMenu={(event) => {
              if (!interactive || object.locked || !onContextMenu) return;
              // A right-click on a crease drawn over this object belongs to the
              // crease — the press that preceded this already went to the canvas
              // and armed its erase. All that is left here is to swallow the
              // browser's native menu, which the canvas' own `contextmenu`
              // listener would have done had the event reached it.
              if (surfaceClaiming(event, object)) {
                event.preventDefault();
                return;
              }
              event.preventDefault();
              event.stopPropagation();
              onContextMenu(object.id, event.clientX, event.clientY);
            }}
            onDoubleClick={(event) => {
              if (!interactive || object.locked) return;
              // Both underlying presses went to the canvas, so this object is
              // not even selected. Toggling its crop mode or opening its editor
              // from a double-click aimed at a crease would be a surprise.
              if (surfaceClaiming(event, object)) return;
              event.stopPropagation();
              onSelect(object.id);
              if (canCrop?.(object.id)) setCropMode((mode) => !mode);
              else onRequestEdit?.(object.id);
            }}
          />
        );
      })}

      {interactive && selected && !selected.hidden && !selected.locked && (
        <SelectionHandles
          object={selected}
          sizes={handleSizes}
          views={views}
          panArmed={panArmed}
          cropMode={cropMode && (canCrop?.(selected.id) ?? false)}
          onResizeDown={handleResizeDown}
          onRotateDown={handleRotateDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onPointerCancel={handlePointerCancel}
        />
      )}
    </svg>
  );
}

/** Resize squares + rotation handles for the selected object. */
function SelectionHandles({
  object,
  views,
  sizes,
  panArmed,
  cropMode,
  onResizeDown,
  onRotateDown,
  onPointerMove,
  onPointerUp,
  onPointerCancel,
}: {
  object: TransformableCanvasObject;
  views: { model: CpOverlayView; user: CpOverlayView };
  /** The pointer's handles: a mouse's, or a finger's with touch targets. */
  sizes: TransformHandleSizes;
  /** A pan press is armed, so these squares would pan rather than size. */
  panArmed: boolean;
  cropMode: boolean;
  onResizeDown: (
    event: ReactPointerEvent<SVGElement>,
    object: TransformableCanvasObject,
    handle: AnnotationResizeHandle
  ) => void;
  onRotateDown: (event: ReactPointerEvent<SVGElement>, object: TransformableCanvasObject) => void;
  onPointerMove: (event: ReactPointerEvent<SVGElement>, object: TransformableCanvasObject) => void;
  onPointerUp: (event: ReactPointerEvent<SVGElement>) => void;
  onPointerCancel: (event: ReactPointerEvent<SVGElement>) => void;
}) {
  // Crop handles use the warning accent; resize/rotate the primary accent.
  const handleStroke = cropMode ? '#e0a020' : 'var(--accent-primary, #4c9aff)';
  // An always-proportional object (a folded figure) gets corners only: eight
  // handles on something that cannot be stretched is misleading chrome. Crop is
  // per-axis by nature, so cropping always offers all eight. Rotation handles
  // sit just outside each corner (Affinity-style).
  const corners = objectCornersCss(object, views);
  const handles = transformHandles(corners, {
    cornersOnly: object.aspectLock === 'always' && !cropMode,
    rotateOffset: sizes.rotateOffset,
  });
  // Rotation handles are only meaningful when scaling, not cropping.
  const shown: TransformHandles = cropMode ? { scale: handles.scale, rotate: [] } : handles;

  const half = sizes.square / 2;
  return (
    <g>
      {sizes.target > 0 && (
        <TouchTargets
          corners={corners}
          handles={shown}
          radius={sizes.target}
          panArmed={panArmed}
          onPointerDown={(event) => {
            // The handle the press takes, as the Diagram's box decides it, pressed as that handle.
            const svg = event.currentTarget.ownerSVGElement?.getBoundingClientRect();
            const hit = transformHandleAt(
              shown,
              { x: event.clientX - (svg?.left ?? 0), y: event.clientY - (svg?.top ?? 0) },
              { sizes, inside: false }
            );
            if (hit?.kind === 'scale') onResizeDown(event, object, hit.handle);
            else if (hit?.kind === 'rotate') onRotateDown(event, object);
          }}
          onPointerMove={(event) => onPointerMove(event, object)}
          onPointerUp={onPointerUp}
          onPointerCancel={onPointerCancel}
        />
      )}
      {shown.rotate.map(({ at }, i) => (
        <circle
          key={`rot-${i}`}
          cx={at.x}
          cy={at.y}
          r={sizes.turnRadius}
          fill="var(--bg-primary, #202430)"
          stroke={handleStroke}
          strokeWidth={TRANSFORM_STROKE_PX}
          style={{ pointerEvents: 'auto', cursor: 'grab', vectorEffect: 'non-scaling-stroke' }}
          onPointerDown={(event) => onRotateDown(event, object)}
          onPointerMove={(event) => onPointerMove(event, object)}
          onPointerUp={onPointerUp}
          onPointerCancel={onPointerCancel}
        />
      ))}
      {shown.scale.map(({ handle, at }) => (
        <rect
          key={handle}
          x={at.x - half}
          y={at.y - half}
          width={sizes.square}
          height={sizes.square}
          fill="var(--bg-primary, #202430)"
          stroke={handleStroke}
          strokeWidth={TRANSFORM_STROKE_PX}
          style={{
            pointerEvents: 'auto',
            cursor: panArmed ? 'grab' : 'pointer',
            vectorEffect: 'non-scaling-stroke',
          }}
          onPointerDown={(event) => onResizeDown(event, object, handle)}
          onPointerMove={(event) => onPointerMove(event, object)}
          onPointerUp={onPointerUp}
          onPointerCancel={onPointerCancel}
        />
      ))}
    </g>
  );
}

/**
 * A finger's touch targets round a selected object's handles (18d follow-up):
 * a transparent disc of `radius` round each, under the handles as drawn, and
 * only outside the box — clipped to everything but its outline — since the
 * object is inside it and a press there moves it, as the Diagram's box
 * decides (`transformHandleAt`). Where two targets overlap, the press is the
 * nearer handle's, whichever disc it landed on.
 */
function TouchTargets({
  corners,
  handles,
  radius,
  panArmed,
  onPointerDown,
  onPointerMove,
  onPointerUp,
  onPointerCancel,
}: {
  corners: readonly Vec2[];
  handles: TransformHandles;
  radius: number;
  panArmed: boolean;
  onPointerDown: (event: ReactPointerEvent<SVGElement>) => void;
  onPointerMove: (event: ReactPointerEvent<SVGElement>) => void;
  onPointerUp: (event: ReactPointerEvent<SVGElement>) => void;
  onPointerCancel: (event: ReactPointerEvent<SVGElement>) => void;
}) {
  const clipId = `cp-touch-targets-${useId().replace(/[^A-Za-z0-9_-]/g, '')}`;
  const far = 1e6;
  const outline = corners.map(({ x, y }, i) => `${i === 0 ? 'M' : 'L'} ${x} ${y}`).join(' ');
  const targets = [
    ...handles.rotate.map(({ corner, at }) => ({ name: `rotate-${corner}`, at, cursor: 'grab' })),
    ...handles.scale.map(({ handle, at }) => ({
      name: `scale-${handle}`,
      at,
      cursor: panArmed ? 'grab' : 'pointer',
    })),
  ];
  return (
    <>
      <defs>
        <clipPath id={clipId}>
          <path
            clipRule="evenodd"
            d={`M ${-far} ${-far} H ${far} V ${far} H ${-far} Z ${outline} Z`}
          />
        </clipPath>
      </defs>
      <g clipPath={`url(#${clipId})`}>
        {targets.map(({ name, at, cursor }) => (
          <circle
            key={name}
            data-touch-target={name}
            cx={at.x}
            cy={at.y}
            r={radius}
            fill="transparent"
            style={{ pointerEvents: 'auto', cursor }}
            onPointerDown={onPointerDown}
            onPointerMove={onPointerMove}
            onPointerUp={onPointerUp}
            onPointerCancel={onPointerCancel}
          />
        ))}
      </g>
    </>
  );
}

/** Re-exported so callers can type their own box types against the overlay's. */
export type { AnnotationBox };
