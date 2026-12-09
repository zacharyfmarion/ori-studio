import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useSyncExternalStore,
} from 'react';
import type { CameraUniforms } from '@treemaker/origami-simulator';
import { useFold3dViewShownEvent } from '../../../analytics/useFold3dViewShownEvent';
import type { FoldPlacedLayer } from '../../../fold/canvas/placed/useFoldPlacedPane';
import {
  useFolded3dMeshRuntime,
  type Folded3dMeshFrameSource,
  type Folded3dMeshStatus,
} from '../../../paper3d/useFolded3dMeshRuntime';
import { PaperFloor } from '../../paper/PaperFloor';
import { FoldPaperBitmap } from './FoldPaperBitmap';
import { FoldRotateRingsUnder, type FoldRotateRingsProps } from './FoldRotateRings';

/**
 * The folded pane's 3D view (`implementation-plans/fold-3d-folds.md`, "The
 * pane turns 3D"): the 3D paper core's GPU runtime on the state's mesh, its
 * frames painted under the pane's transparent tool canvas as `PaperPane`'s
 * external layer. It mounts as the pane goes 3D and stays mounted across 3D
 * steps, which is when `fold 3d view shown` counts, with who draws it; the simulator's worker
 * starts with it, so flat folding never starts one. Where the camera is,
 * and what is painted, is `useFoldPlacedPane`'s.
 *
 * Where the worker cannot draw (the layer's `cpu` drawer, "No-GPU paths"),
 * no runtime runs: the pane paints the core's vector scene on its own
 * canvas, and this view only counts as shown. Until the worker's answer is
 * in, nothing is drawn and the pane shows its loading mark.
 *
 * Under the paper, the floor (`PaperFloor`, `implementation-plans/fold-3d-hold-still.md`,
 * L31) carries the pane's ground, and the Rotate tool's far rings, while they
 * are up, are drawn over it: the paper's canvas is clear over them, its frames
 * clear transparent where there is no paper (`FoldPlacedBitmap`).
 */
export function FoldPlacedPaper({
  layer,
  rings = null,
  onStatus,
}: {
  layer: FoldPlacedLayer;
  /** The Rotate tool's rings on a 3D state, while they are up; null otherwise. */
  rings?: FoldRotateRingsProps | null;
  /** Whether its picture is in: the pane shows the loading mark, or that 3D cannot be drawn here. */
  onStatus: (status: Folded3dMeshStatus) => void;
}) {
  const { drawer, canvasRef } = layer;
  useFold3dViewShownEvent(drawer);
  useEffect(() => {
    if (drawer === 'gpu') return;
    // A frame the GPU drew before the worker failed would show through under the pane's own picture.
    const canvas = canvasRef.current;
    canvas?.getContext('2d')?.clearRect(0, 0, canvas.width, canvas.height);
    onStatus(drawer === 'cpu' ? 'ready' : 'loading');
    return () => onStatus('idle');
  }, [drawer, canvasRef, onStatus]);
  return (
    <>
      {drawer === 'gpu' && <FoldPlacedGpuRuntime layer={layer} onStatus={onStatus} />}
      <PaperFloor floor={layer.floor} ground="pane" />
      {rings && <FoldRotateRingsUnder {...rings} />}
      <FoldPlacedBitmap layer={layer} overRings={!!rings} />
    </>
  );
}

/**
 * The paper's canvas: clear where there is no paper while the floor or the
 * far rings are drawn under it, so they show there. While neither is (the
 * top view, where the floor is not drawn, L33), it carries the pane's ground
 * itself, as with no floor at all: the paper's soft edges blended over a
 * ground of the canvas's own and over one under it differ by a level, and
 * the top view stays main's to the pixel.
 */
function FoldPlacedBitmap({ layer, overRings }: { layer: FoldPlacedLayer; overRings: boolean }) {
  const { floor, canvasRef } = layer;
  const floorDrawn = useSyncExternalStore(floor.subscribe, () => floor.shown() !== null);
  return <FoldPaperBitmap canvasRef={canvasRef} ground={!overRings && !floorDrawn} />;
}

/**
 * The core's runtime on the layer's mesh. A mesh swapped for another (the
 * spread mesh landing over the rest mesh, D17) reloads it, while the last
 * frame stays on screen: the loading mark shows only until the first frame.
 * A mesh the worker cannot load hands the layer to the `cpu` drawer. The
 * layer's face fills (other planes than the picks' dimmed) go to the runtime.
 */
function FoldPlacedGpuRuntime({
  layer,
  onStatus,
}: {
  layer: FoldPlacedLayer;
  onStatus: (status: Folded3dMeshStatus) => void;
}) {
  const { attach, settings, paint, failed, fills, canvasRef } = layer;
  const painted = useRef(false);
  const onFrame = useCallback(
    (bitmap: ImageBitmap, camera: CameraUniforms, drawn: Folded3dMeshFrameSource) => {
      painted.current = true;
      paint(bitmap, camera, drawn);
    },
    [paint]
  );
  const { status, setCamera, invalidate, setRenderSettings, setFaceFills } = useFolded3dMeshRuntime(
    { mesh: layer.mesh, onFrame }
  );
  const runtime = useMemo(() => ({ setCamera, invalidate }), [setCamera, invalidate]);
  useLayoutEffect(() => {
    attach(runtime);
    return () => attach(null);
  }, [attach, runtime]);
  // A 2D canvas whose context the browser lost (a GPU process reset) comes back blank when it is
  // restored, with the camera unchanged: the runtime is told the frame is gone, and attached again,
  // which asks it for the pane's camera.
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const restored = () => {
      invalidate();
      attach(runtime);
    };
    canvas.addEventListener('contextrestored', restored);
    return () => canvas.removeEventListener('contextrestored', restored);
  }, [canvasRef, attach, runtime, invalidate]);
  useEffect(() => setRenderSettings(settings), [settings, setRenderSettings]);
  useEffect(() => setFaceFills(fills), [fills, setFaceFills]);
  useEffect(() => {
    if (status === 'error') failed();
  }, [status, failed]);
  useEffect(() => {
    // An error is not the pane's to show: the `cpu` drawer takes over and draws it.
    onStatus(
      status === 'error' ? 'loading' : status === 'loading' && painted.current ? 'ready' : status
    );
    return () => onStatus('idle');
  }, [status, onStatus]);
  return null;
}
