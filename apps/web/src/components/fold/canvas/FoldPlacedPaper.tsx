import { useEffect, useLayoutEffect } from 'react';
import { useFold3dViewShownEvent } from '../../../analytics/useFold3dViewShownEvent';
import type { FoldPlacedLayer } from '../../../fold/canvas/placed/useFoldPlacedPane';
import { useFolded3dMeshRuntime, type Folded3dMeshStatus } from '../../../paper3d/useFolded3dMeshRuntime';
import { FoldPaperBitmap } from './FoldPaperBitmap';

/**
 * The folded pane's 3D view (`implementation-plans/fold-3d-folds.md`, "The
 * pane turns 3D"): the 3D paper core's GPU runtime on the state's mesh, its
 * frames painted under the pane's transparent tool canvas as `PaperPane`'s
 * external layer. It mounts as the pane goes 3D and stays mounted across 3D
 * steps, which is when `fold 3d view shown` counts; the simulator's worker
 * starts with it, so flat folding never starts one. Where the camera is,
 * and what is painted, is `useFoldPlacedPane`'s.
 */
export function FoldPlacedPaper({
  layer,
  onStatus,
}: {
  layer: FoldPlacedLayer;
  /** Whether its picture is in: the pane shows the loading mark, or that 3D cannot be drawn here. */
  onStatus: (status: Folded3dMeshStatus) => void;
}) {
  useFold3dViewShownEvent();
  const { status, setCamera, setRenderSettings, setFaceFills } = useFolded3dMeshRuntime({ mesh: layer.mesh, onFrame: layer.paint });
  const { attach, settings, fills } = layer;
  useLayoutEffect(() => {
    attach({ setCamera });
    return () => attach(null);
  }, [attach, setCamera]);
  useEffect(() => setRenderSettings(settings), [settings, setRenderSettings]);
  useEffect(() => setFaceFills(fills), [fills, setFaceFills]);
  useEffect(() => {
    onStatus(status);
    return () => onStatus('idle');
  }, [status, onStatus]);
  return <FoldPaperBitmap canvasRef={layer.canvasRef} />;
}
