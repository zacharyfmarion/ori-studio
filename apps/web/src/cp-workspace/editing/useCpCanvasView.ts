/**
 * How the canvas looks at the pattern, for what is drawn round it: the zoom and
 * the rotation a bar shows, and the view that has come to rest.
 */
import { useCallback, useRef, useState } from 'react';
import { cpOverlayViewStore, type CpOverlayViews } from '../cpOverlayViewStore';
import type { CpOverlayView, CreasePatternWebglCanvasProps } from '../CreasePatternWebglCanvas';

/** Take the fields one by one: the object is a new one at every render. The callbacks never change. */
export interface CpCanvasView {
  readonly zoomPercent: number;
  /** In radians. */
  readonly rotation: number;
  /** The view that has come to rest, or null while there is no canvas. */
  readonly settled: CpOverlayView | null;
  /** For the canvas, to be spread onto it. */
  readonly canvas: Readonly<
    Pick<CreasePatternWebglCanvasProps, 'onZoomPercentChange' | 'onRotationChange' | 'onViewChange'>
  >;
}

export function useCpCanvasView(): CpCanvasView {
  const [zoomPercent, setZoomPercent] = useState(100);
  // Mirrors the canvas camera's rotation so the toolbar can show the angle and
  // offer a reset; the camera itself remains the source of truth.
  const [viewRotation, setViewRotation] = useState(0);
  // The WebGL camera's affines. Every camera frame is published to the external
  // cpOverlayViewStore, which the overlay components subscribe to directly — so
  // pan/zoom re-renders only the small overlays (crisp, real font size) and never
  // the giant panel. `webglOverlayView` is a *debounced* copy of the model-space
  // affine, kept only for the toolbar anchors + on-demand handlers, which don't
  // need to track every frame and only ever place model-space content.
  const [webglOverlayView, setWebglOverlayView] = useState<CpOverlayView | null>(null);
  const overlaySettleTimerRef = useRef<number | undefined>(undefined);
  const publishedRef = useRef<CpOverlayViews | null>(null);
  const handleWebglViewChange = useCallback((views: CpOverlayViews | null) => {
    const last = publishedRef.current;
    publishedRef.current = views;
    window.clearTimeout(overlaySettleTimerRef.current);
    if (!views) {
      // Or what is drawn over the next canvas first lands where this one left it.
      if (last) cpOverlayViewStore.clear(last);
      setWebglOverlayView(null);
      return;
    }
    cpOverlayViewStore.set(views);
    if (!last) {
      // Seed the debounced copy on the first frame so toolbars/mounts don't wait
      // for the settle; afterwards it only updates on settle.
      setWebglOverlayView(views.model);
      return;
    }
    overlaySettleTimerRef.current = window.setTimeout(() => setWebglOverlayView(views.model), 100);
  }, []);

  return {
    zoomPercent,
    rotation: viewRotation,
    settled: webglOverlayView,
    canvas: {
      onZoomPercentChange: setZoomPercent,
      onRotationChange: setViewRotation,
      onViewChange: handleWebglViewChange,
    },
  };
}
