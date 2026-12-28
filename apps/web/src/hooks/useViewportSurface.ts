import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { ReactZoomPanPinchRef } from 'react-zoom-pan-pinch';
import { getViewportFitScale } from '../lib/designViewport';
import { unionPlotRect, type PlotRect } from '../lib/geometry';
import { isPointerDown, trackPointerGestures } from '../lib/pointerGesture';
import { viewportSizeFromElement } from '../lib/treeViewportPrimitives';
import { resolveWheelGesture } from '../lib/wheelGesture';
import {
  registerViewportShortcutExecutor,
  type ViewportSurface as ViewportSurfaceId,
} from '../keyboard/shortcutRuntime';
import type { ViewportShortcutId } from '../keyboard/shortcuts';
import { isViewportInteractiveTarget } from '../components/panels/ViewportToolbar';

/**
 * The two zoom paths in react-zoom-pan-pinch scale differently, so their steps
 * are not comparable numbers:
 *
 * - Buttons and shortcuts run through `handleCalculateButtonZoom`, which with
 *   `smooth` (its default) is **multiplicative**: `scale * exp(delta * step)`.
 *   A step of 1.1 is roughly ×3 per press, at any zoom.
 * - Wheel and trackpad pinch run through `handleCalculateWheelZoom`, which is
 *   **additive**: `scale + delta * step`. A fixed increment, so the same step
 *   feels coarse when zoomed out and sluggish when zoomed in. That asymmetry is
 *   why the number below is so much larger.
 */
const ZOOM_STEP = 0.6;
const ZOOM_ANIMATION_MS = 90;

/**
 * Zoom rates for the continuous gestures, shared so the two BP panes cannot
 * drift apart. `wheelDisabled` keeps a plain wheel panning; the step applies to
 * a trackpad pinch, which the browser reports as ctrl+wheel.
 */
export const VIEWPORT_WHEEL_ZOOM = {
  // Plain wheel keeps panning; Cmd/Ctrl+wheel and pinch are handled below, multiplicatively.
  wheelDisabled: true,
  touchPadDisabled: true,
} as const;
export const VIEWPORT_PINCH_ZOOM = { step: 2.2 } as const;

/**
 * Zoom per unit of trackpad-pinch delta, applied as `scale * exp(delta * k)`.
 * Multiplicative, so a pinch covers the same proportion of zoom whether you are
 * at 50% or 800% — which the library's additive wheel path cannot do. Slower
 * than the Edit canvas' pinch, and this camera's own rate for its curve
 * (`resolveWheelGesture`); the clamp on one event is the canvas'.
 */
const PINCH_ZOOM_SENSITIVITY = 0.011;
const CENTER_ANIMATION_MS = 160;
const FIT_ANIMATION_MS = 180;

/**
 * Where a camera stood (`positionX`, `positionY` and `scale`, as the library
 * keeps them) and the fit key it stood under: what a pane that leaves the
 * screen hands back to stand there again ({@link UseViewportSurfaceOptions.keptCamera}).
 */
export interface KeptCamera {
  key: string;
  positionX: number;
  positionY: number;
  scale: number;
}

export interface UseViewportSurfaceOptions {
  /**
   * Which surface owns the viewport keyboard shortcuts while it is focused;
   * null for a camera inside a surface that already registers its own, which
   * hands the camera's verbs on through {@link ViewportSurface.handleViewportShortcut}.
   */
  surface: ViewportSurfaceId | null;
  /** Disable where Space is a tool shortcut, as in Diagram Annotate. */
  spaceToPan?: boolean;
  /** The world bounds the camera frames. */
  worldRect: PlotRect;
  /**
   * What the *opening* camera should frame, when that is not the whole world.
   *
   * The two used to be one number, and making the world fixed — which is what
   * stops the view drifting as the drawing grows — therefore also made the
   * camera open on the whole sheet, so a starter design appeared bunched up.
   * They are different questions: the world is the drawing area, this is what is
   * worth looking at in it. Defaults to the world.
   */
  fitRect?: PlotRect;
  /**
   * Where a fit puts the camera: the world's middle (the default, which the
   * tree and BP panes frame with), or the middle of {@link fitRect} — for a
   * world that is a run of things, of which a fit shows the first, as the
   * Diagram's pages are. Such a world also keeps the middle of the view where
   * it is on a chosen zoom, rather than jumping to the world's middle.
   */
  fitAnchor?: 'world' | 'fit-rect';
  /**
   * A surface's own answer to a viewport shortcut, asked before the camera's.
   *
   * The camera cases below are generic; verbs about *what is selected* belong to
   * the surface. Returning false declines, which is the protocol the whole scope
   * runs on — the chord then falls through to the next scope that wants it.
   */
  onViewportShortcut?: (id: ViewportShortcutId) => boolean;
  /**
   * Identity of what is on screen. The camera fits once per distinct key, so a
   * newly opened document is framed but ordinary edits never move the camera.
   */
  fitKey: string;
  /**
   * Where the camera stood when the pane last left the screen (`onLeave`):
   * its first fit under the same fit key stands there again instead —
   * for a pane another view takes the place of for a while, as Pose and
   * Annotate take the Diagram's Pages view's. Read as the pane mounts, and
   * used once.
   */
  keptCamera?: KeptCamera | null;
  /** The camera as the pane leaves the screen, once it has been fitted or put back: for `keptCamera` on its next mount. */
  onLeave?: (camera: KeptCamera) => void;
  /**
   * Upper bound on the fit scale. Panes that want a fixed readable scale (the
   * tree wants a unit edge to be a predictable size) pass it here and only zoom
   * out when the content no longer fits. Defaults to 1 — never magnify.
   */
  maxFitScale?: number;
}

export interface ViewportSurface {
  /** Attach to the scrolling/panning container; also the keyboard focus target. */
  containerRef: React.RefObject<HTMLDivElement | null>;
  /** Pass to `<TransformWrapper ref={...}>`. */
  transformRef: React.RefObject<ReactZoomPanPinchRef | null>;
  /** Current zoom for display, as a whole percentage. */
  zoomPercent: number;
  /** True while space is held: the pane should switch to pan-on-left-drag. */
  spacePressed: boolean;
  zoomIn: () => void;
  zoomOut: () => void;
  fitToView: (animationTime?: number) => void;
  /**
   * Brings a rect of the world into view: nothing while it is wholly in view,
   * else the camera frames it with what a fit frames — for a surface that has
   * put something where it cannot be seen.
   */
  bringIntoView: (rect: PlotRect, animationTime?: number) => void;
  setActualSize: () => void;
  setZoomLevel: (scale: number) => void;
  /** The camera's answer to a viewport shortcut: true when it took it. */
  handleViewportShortcut: (id: ViewportShortcutId) => boolean;
  /** Wire to `<TransformWrapper onInit>` and `onTransformed`. */
  onInit: (ref: ReactZoomPanPinchRef) => void;
  onTransformed: (ref: ReactZoomPanPinchRef, state: { scale: number }) => void;
}

/**
 * The camera and its keyboard for a pan/zoom editing pane.
 *
 * The BP tree and BP packing panes are different editors over the same
 * viewport: fit-on-open, refit-while-unfitted-on-resize, zoom/fit/actual-size
 * shortcuts, and space-to-pan. Those behaviours were implemented twice, so a
 * camera fix landed in one pane and not the other. This hook is the single
 * implementation; a pane supplies only what is genuinely its own — the world
 * bounds, what counts as a new document, and how large it likes to open.
 *
 * The pane keeps ownership of its own domain keys (nudge, delete, Escape); this
 * hook only claims space.
 */
export function useViewportSurface({
  surface,
  worldRect,
  fitKey,
  fitRect,
  fitAnchor = 'world',
  spaceToPan = true,
  maxFitScale,
  onViewportShortcut,
  keptCamera = null,
  onLeave,
}: UseViewportSurfaceOptions): ViewportSurface {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const transformRef = useRef<ReactZoomPanPinchRef | null>(null);
  const [zoomPercent, setZoomPercent] = useState(100);
  const [spacePressed, setSpacePressed] = useState(false);
  // The camera to stand at again, as the pane mounted with it; gone once used.
  const keptRef = useRef(keptCamera);
  // The camera as it stands, once fitted or put back under `key`: what `onLeave` hands back.
  const standingRef = useRef<KeptCamera | null>(null);

  // Attach the pointer counter before the pane can be clicked, so the very first
  // gesture is already visible to the fit guard below.
  useEffect(() => {
    trackPointerGestures();
  }, []);

  const computeFitScale = useCallback(() => {
    const viewport = viewportSizeFromElement(containerRef.current);
    if (!viewport) return 1;
    return getViewportFitScale(viewport, fitRect ?? worldRect, undefined, maxFitScale);
  }, [worldRect, fitRect, maxFitScale]);

  /** The fit: at its scale, centred on the world or on the fit rect. */
  const frame = useCallback(
    (animationTime: number) => {
      const api = transformRef.current;
      if (!api) return;
      const scale = computeFitScale();
      const viewport = viewportSizeFromElement(containerRef.current);
      if (fitAnchor === 'world' || !fitRect || !viewport) {
        api.centerView(scale, animationTime);
        return;
      }
      api.setTransform(
        (viewport.width - fitRect.width * scale) / 2 - fitRect.x * scale,
        (viewport.height - fitRect.height * scale) / 2 - fitRect.y * scale,
        scale,
        animationTime
      );
    },
    [computeFitScale, fitAnchor, fitRect]
  );

  // A control hands its click event in as the first argument; only a number is a duration.
  const fitToView = useCallback(
    (animationTime?: unknown) => {
      frame(typeof animationTime === 'number' ? animationTime : FIT_ANIMATION_MS);
    },
    [frame]
  );

  const bringIntoView = useCallback(
    (rect: PlotRect, animationTime: number = FIT_ANIMATION_MS) => {
      const api = transformRef.current;
      const viewport = viewportSizeFromElement(containerRef.current);
      if (!api || !viewport) return;
      const { positionX, positionY, scale } = api.instance.transformState;
      const [left, top] = [-positionX / scale, -positionY / scale];
      const seen =
        rect.x >= left &&
        rect.y >= top &&
        rect.x + rect.width <= left + viewport.width / scale &&
        rect.y + rect.height <= top + viewport.height / scale;
      if (seen) return;
      // Framed as a fit frames its rect, centred.
      const target = unionPlotRect(fitRect ?? worldRect, rect);
      const fit = getViewportFitScale(viewport, target, undefined, maxFitScale);
      api.setTransform(
        (viewport.width - target.width * fit) / 2 - target.x * fit,
        (viewport.height - target.height * fit) / 2 - target.y * fit,
        fit,
        animationTime
      );
    },
    [fitRect, worldRect, maxFitScale]
  );

  /**
   * A chosen zoom. A world framed by its first part keeps the reader where
   * they are — the point in the middle of the view stays there — where a
   * world framed whole is centred.
   */
  const zoomTo = useCallback(
    (scale: number) => {
      const api = transformRef.current;
      if (!api) return;
      const viewport = viewportSizeFromElement(containerRef.current);
      if (fitAnchor === 'world' || !viewport) {
        api.centerView(scale, CENTER_ANIMATION_MS);
        return;
      }
      const { positionX, positionY, scale: from } = api.instance.transformState;
      const middleX = (viewport.width / 2 - positionX) / from;
      const middleY = (viewport.height / 2 - positionY) / from;
      api.setTransform(
        viewport.width / 2 - middleX * scale,
        viewport.height / 2 - middleY * scale,
        scale,
        CENTER_ANIMATION_MS
      );
    },
    [fitAnchor]
  );

  const setActualSize = useCallback(() => zoomTo(1), [zoomTo]);

  const setZoomLevel = useCallback((scale: number) => zoomTo(scale), [zoomTo]);

  const zoomIn = useCallback(() => {
    transformRef.current?.zoomIn(ZOOM_STEP, ZOOM_ANIMATION_MS);
  }, []);

  const zoomOut = useCallback(() => {
    transformRef.current?.zoomOut(ZOOM_STEP, ZOOM_ANIMATION_MS);
  }, []);

  // Camera only. Every other viewport verb is declined so the chord reaches the
  // scope that owns it -- Delete belongs to `edit.delete`, which deletes the
  // selected tree node.
  const handleViewportShortcut = useCallback(
    (id: ViewportShortcutId): boolean => {
      if (onViewportShortcut?.(id)) return true;
      switch (id) {
        case 'viewport.zoomIn':
          zoomIn();
          return true;
        case 'viewport.zoomOut':
          zoomOut();
          return true;
        case 'viewport.fit':
          fitToView();
          return true;
        case 'viewport.actualSize':
          setActualSize();
          return true;
        default:
          return false;
      }
    },
    [zoomIn, zoomOut, fitToView, setActualSize, onViewportShortcut]
  );

  useEffect(
    () =>
      surface === null
        ? undefined
        : registerViewportShortcutExecutor(surface, handleViewportShortcut),
    [surface, handleViewportShortcut]
  );

  // Fit once per document. Held in a ref rather than state so a pending frame
  // callback always sees the latest attempt, and so re-fitting can't be
  // triggered by an ordinary re-render.
  const lastFittedKeyRef = useRef<string | null>(null);
  const fitLoadedDocument = useCallback(
    (animationTime = 0) => {
      if (lastFittedKeyRef.current === fitKey) return true;
      // Never move the camera under a gesture in progress. A pane that mounts at
      // zero size only gets its first fit once something gives it a size — and
      // the thing that does that is often the user's own first click, whose
      // reflow would land the fit in the middle of the drag they just started,
      // leaving the drag running against a camera that moved beneath it. Stay
      // unfitted; the release below retries.
      if (isPointerDown()) return false;
      const container = containerRef.current;
      if (
        !container ||
        !transformRef.current ||
        container.clientWidth <= 0 ||
        container.clientHeight <= 0
      ) {
        return false;
      }
      // Fitted from here on, the transform this lands included (`onTransformed` keeps it under this key).
      lastFittedKeyRef.current = fitKey;
      const kept = keptRef.current;
      if (kept?.key === fitKey) {
        // Back where the pane left it, rather than framed afresh.
        keptRef.current = null;
        transformRef.current.setTransform(kept.positionX, kept.positionY, kept.scale, 0);
      } else {
        frame(animationTime);
      }
      return true;
    },
    [frame, fitKey]
  );
  const fitLoadedDocumentRef = useRef(fitLoadedDocument);
  useEffect(() => {
    fitLoadedDocumentRef.current = fitLoadedDocument;
  }, [fitLoadedDocument]);

  useLayoutEffect(() => {
    const frame = requestAnimationFrame(() => fitLoadedDocumentRef.current(0));
    return () => cancelAnimationFrame(frame);
  }, [fitKey]);

  // Retry a fit that was skipped because the user was mid-gesture.
  useEffect(() => {
    const retry = () => {
      if (lastFittedKeyRef.current === fitKey) return;
      requestAnimationFrame(() => fitLoadedDocumentRef.current(0));
    };
    window.addEventListener('pointerup', retry);
    window.addEventListener('pointercancel', retry);
    return () => {
      window.removeEventListener('pointerup', retry);
      window.removeEventListener('pointercancel', retry);
    };
  }, [fitKey]);

  // A pane can mount at zero size (a hidden Dockview tab). Keep retrying the
  // initial fit until it lands, then stop watching — resizing a fitted pane must
  // not yank the camera back from wherever the user panned it.
  useEffect(() => {
    const container = containerRef.current;
    let frame = requestAnimationFrame(() => fitLoadedDocumentRef.current(0));
    const observer =
      typeof ResizeObserver === 'undefined' || !container
        ? null
        : new ResizeObserver(() => {
            if (lastFittedKeyRef.current !== fitKey) {
              cancelAnimationFrame(frame);
              frame = requestAnimationFrame(() => fitLoadedDocumentRef.current(0));
            }
          });

    if (observer && container) observer.observe(container);
    return () => {
      cancelAnimationFrame(frame);
      observer?.disconnect();
    };
  }, [fitKey]);

  // Space-to-pan. Released on window keyup and blur too, so tabbing away
  // mid-hold can't leave the pane stuck in pan mode.
  useEffect(() => {
    const container = containerRef.current;
    if (!container || !spaceToPan) return undefined;

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === ' ' && !isViewportInteractiveTarget(event.target)) {
        event.preventDefault();
        setSpacePressed(true);
      }
    };
    const onKeyUp = (event: KeyboardEvent) => {
      if (event.key === ' ') setSpacePressed(false);
    };
    const clearSpace = () => setSpacePressed(false);

    container.addEventListener('keydown', onKeyDown);
    container.addEventListener('keyup', onKeyUp);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', clearSpace);
    return () => {
      container.removeEventListener('keydown', onKeyDown);
      container.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', clearSpace);
    };
  }, [spaceToPan]);

  // Trackpad pinch and Cmd/Ctrl+wheel, taken over from the library.
  //
  // Its wheel path is additive — `scale + delta * step` — so one pinch moves you
  // a fixed amount regardless of where you are: coarse when zoomed out, and
  // barely perceptible when zoomed in. Zoom is inherently multiplicative, so
  // handle the gesture here and scale by a factor instead, anchored on the
  // pointer so the paper stays under your fingers. Which wheels zoom, and by
  // what, is the Edit canvas' (`resolveWheelGesture`), on this camera's pinch
  // rate: Cmd or Ctrl zooms, and one event is at most its ×1.16 notch, so a
  // mouse that reports 100 px a notch steps rather than leaps, and a pinch's
  // few px an event are as they were.
  //
  // Heard on the way down, before the library's wheel panning, which takes any
  // wheel without Ctrl and stops it there: Cmd+wheel panned.
  useEffect(() => {
    const container = containerRef.current;
    if (!container) return undefined;

    const onWheel = (event: WheelEvent) => {
      // A plain wheel still belongs to panning, the library's.
      const gesture = resolveWheelGesture(event, 'pan', {
        pinchSensitivity: PINCH_ZOOM_SENSITIVITY,
      });
      if (gesture.kind !== 'zoom') return;
      const api = transformRef.current;
      if (!api) return;
      event.preventDefault();
      event.stopPropagation();

      const { scale, positionX, positionY } = api.instance.transformState;
      const { minScale, maxScale } = api.instance.setup;
      const next = Math.min(maxScale, Math.max(minScale, scale * gesture.factor));
      if (next === scale) return;

      // Keep the point under the pointer fixed.
      const rect = container.getBoundingClientRect();
      const pointerX = event.clientX - rect.left;
      const pointerY = event.clientY - rect.top;
      const worldX = (pointerX - positionX) / scale;
      const worldY = (pointerY - positionY) / scale;
      api.setTransform(pointerX - worldX * next, pointerY - worldY * next, next, 0);
    };

    container.addEventListener('wheel', onWheel, { passive: false, capture: true });
    return () => container.removeEventListener('wheel', onWheel, { capture: true });
  }, []);

  const onInit = useCallback((ref: ReactZoomPanPinchRef) => {
    transformRef.current = ref;
    requestAnimationFrame(() => fitLoadedDocumentRef.current(0));
  }, []);

  // Handed back as the pane leaves the screen, for `keptCamera` on its next mount.
  const onLeaveRef = useRef(onLeave);
  useEffect(() => {
    onLeaveRef.current = onLeave;
  }, [onLeave]);

  const onTransformed = useCallback((ref: ReactZoomPanPinchRef, state: { scale: number }) => {
    setZoomPercent(Math.round(state.scale * 100));
    if (!onLeaveRef.current) return;
    // Kept only once the camera stands under its key: before the first fit it stands nowhere worth going back to.
    const key = lastFittedKeyRef.current;
    const { positionX, positionY, scale } = ref.state;
    standingRef.current = key === null ? null : { key, positionX, positionY, scale };
  }, []);

  useEffect(
    () => () => {
      const standing = standingRef.current;
      if (standing) onLeaveRef.current?.(standing);
    },
    []
  );

  return {
    containerRef,
    transformRef,
    zoomPercent,
    spacePressed,
    zoomIn,
    zoomOut,
    fitToView,
    bringIntoView,
    setActualSize,
    setZoomLevel,
    handleViewportShortcut,
    onInit,
    onTransformed,
  };
}
