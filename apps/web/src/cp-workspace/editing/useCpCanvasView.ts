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
  /** The view that has come to rest, or null while there is none. */
  readonly settled: CpOverlayView | null;
  /** For the canvas, to be spread onto it. */
  readonly canvas: Readonly<
    Pick<
      CreasePatternWebglCanvasProps,
      'onZoomPercentChange' | 'onRotationChange' | 'onViewChange'
    >
  >;
}

export function useCpCanvasView(): CpCanvasView {
  const zoomPercentRef = useRef(100);
  const [zoomPercent, setZoomPercent] = useState(100);
  // Mirrors the canvas camera's rotation so the toolbar can show the angle and
  // offer a reset; the camera itself remains the source of truth.
  const [viewRotation, setViewRotation] = useState(0);
  const handleWebglZoomPercent = useCallback((percent: number) => {
    zoomPercentRef.current = percent;
    setZoomPercent(percent);
  }, []);
  // The WebGL camera's affines. Every camera frame is published to the external
  // cpOverlayViewStore, which the overlay components subscribe to directly — so
  // pan/zoom re-renders only the small overlays (crisp, real font size) and never
  // the giant panel. `webglOverlayView` is a *debounced* copy of the model-space
  // affine, kept only for the toolbar anchors + on-demand handlers, which don't
  // need to track every frame and only ever place model-space content.
  const [webglOverlayView, setWebglOverlayView] = useState<CpOverlayView | null>(null);
  const overlaySettleTimerRef = useRef<number | undefined>(undefined);
  const viewSeededRef = useRef(false);
  const handleWebglViewChange = useCallback((views: CpOverlayViews) => {
    cpOverlayViewStore.set(views);
    if (!viewSeededRef.current) {
      // Seed the debounced copy on the first frame so toolbars/mounts don't wait
      // for the settle; afterwards it only updates on settle.
      viewSeededRef.current = true;
      setWebglOverlayView(views.model);
      return;
    }
    window.clearTimeout(overlaySettleTimerRef.current);
    overlaySettleTimerRef.current = window.setTimeout(() => setWebglOverlayView(views.model), 100);
  }, []);

  return {
    zoomPercent,
    rotation: viewRotation,
    settled: webglOverlayView,
    canvas: {
      onZoomPercentChange: handleWebglZoomPercent,
      onRotationChange: setViewRotation,
      onViewChange: handleWebglViewChange,
    },
  };
}
