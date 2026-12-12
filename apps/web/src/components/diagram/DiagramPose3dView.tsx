import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { useTranslation } from 'react-i18next';
import type { CameraUniforms, Mat3, OrbitView } from '@treemaker/origami-simulator';
import type { DiagramTurnModelInput } from '../../analytics';
import {
  folded3dFrameRadius,
  foldedFigureCameraOf,
  type FoldedFigureCamera,
} from '../../paper3d/folded3dCamera';
import { folded3dSceneMesh } from '../../cp-workspace/folded/folded3dStoredScene';
import {
  folded3dFrameFillZoom,
  folded3dWindowRenderSettings,
  folded3dWindowView,
} from '../../paper3d/folded3dWindow';
import {
  useFolded3dMeshRuntime,
  type Folded3dMeshFrameSource,
} from '../../paper3d/useFolded3dMeshRuntime';
import type { DiagramPoseSpatialView } from '../../diagram/capture/useDiagramLinkedPose';
import { usePoseFloor } from '../../diagram/capture/usePoseFloor';
import { usePoseTurn } from '../../diagram/capture/usePoseTurn';
import type { DiagramStyle } from '../../diagram/document/diagramDocument';
import { diagramPaperStyle } from '../../diagram/pictures/diagramPaperStyle';
import { cameraDegrees } from '../../diagram/pictures/cameraDegrees';
import { poseGhostMarkup } from '../../diagram/zoom/paintZoomed';
import { folded3dCaptureFrame } from '../../diagram/pictures/folded3dCaptureFrame';
import { poseCreaseReferenceEdge } from '../../diagram/pictures/poseLineWeight';
import { withRollAbsorbed, type SimulatorOrbitView } from '../../paper3d/orbit/simulatorOrbit';
import { DEFAULT_SIMULATOR_SETTINGS } from '../../lib/simulatorSettings';
import { SimulatorViewport, type SimulatorViewportHandle } from '../../simulator/SimulatorViewport';
import { simulatorDevicePixelRatio } from '../../simulator/simulatorDevicePixelRatio';
import type { SimulatorViewHandle } from '../../simulator/simulatorViewRegistry';
import { sameCamera } from '../../diagram/capture/poseController';
import { spatialDrawAmount } from '../../cp-workspace/folded/spatialSpreadSettings';
import type { SpatialSpread } from '../../cp-workspace/folded/foldedFigureSpread';
import { usePreparedSpatialMesh } from '../../cp-workspace/folded/useSpatialFoldedMesh';
import { PaperFloor } from '../paper/PaperFloor';
import { DiagramPoseStage, type DiagramPoseAnnotations } from './DiagramPoseStage';
import { DiagramPoseTurnRingsOver, DiagramPoseTurnRingsUnder } from './DiagramPoseTurnRings';

/**
 * A step folded in 3D, live, to be turned in Pose (D5): the mesh Edit's 3D
 * window draws, in the simulator's worker, but taking the drag itself, with the
 * view cube for the named views. The camera the step stores is pushed in (an
 * undo or a named view moves it); every move is reported, and the hook captures
 * the picture once the view rests — with no drag held (`onOrbitGesture`), so a drag
 * that pauses is still one capture.
 *
 * Over it, the camera's yaw and pitch in the corner, how to turn it, and the
 * step's annotations ghosted (`ghost`) while the view shows the camera they
 * were drawn at — the capture's frame is found on the view by
 * `folded3dCaptureFrame`. A turn away hides them: they belong to that picture.
 * Under it, Fold's floor where the table is (`usePoseFloor`), a layer on the
 * stage that no frame or capture has
 * (`implementation-plans/pose-floor-rotation.md`, section 4).
 *
 * With Turn Model on (`turnModel`, section 6), Fold's rings on the model
 * (`usePoseTurn`): their far halves on the stage over the floor, their near
 * halves and pill over the canvas, and the press that takes a ring lent to
 * the viewport. A turn moves the camera's orient, so the view reports it as
 * it reports an orbit, saying what turned the model (`onCamera`'s `turned`).
 * Off, the view is as it was: no rings, and every press the orbit's.
 *
 * Where the worker cannot draw — no WebGL2 there — `fallback` (the captured
 * picture) is shown instead, and the toolbar's named views still turn it.
 * While the view is up it is registered (`registerLiveView`) for the
 * toolbar's Set Upright, which only a live view can take its up from.
 */
export function DiagramPose3dView({
  stepId,
  view,
  camera,
  style,
  onCamera,
  onOrbitGesture,
  registerLiveView,
  ghost,
  fallback,
  spread,
  turnModel = false,
  rest,
}: {
  /** The step it shows: what Turn Model set and turned is that step's. */
  stepId: string;
  view: DiagramPoseSpatialView;
  camera: FoldedFigureCamera;
  style: DiagramStyle;
  /** The camera the view shows, and what turned the model into it since it showed `camera`, if Turn Model did. */
  onCamera: (camera: FoldedFigureCamera, turned?: DiagramTurnModelInput) => void;
  /** A drag of the view began (`true`) or let go (`false`): the hook captures nothing while one is held. */
  onOrbitGesture?: (active: boolean) => void;
  registerLiveView?: (view: SimulatorViewHandle) => () => void;
  /** The annotations to ghost, when they are in step with the stored picture; null otherwise. */
  ghost: DiagramPoseAnnotations | null;
  fallback: ReactNode;
  spread?: SpatialSpread;
  /** Turn Model is on, and the step's pose can change: its rings on the model. */
  turnModel?: boolean;
  /** The pose a turn is measured from: none on an Edit-linked step, the state's home orient on a Fold step. */
  rest?: Mat3;
}) {
  const { t } = useTranslation();
  const viewportRef = useRef<SimulatorViewportHandle | null>(null);
  const [, setCanvas] = useState<HTMLCanvasElement | null>(null);
  // Spread layers draw their own mesh, once solved; the skins mesh is built
  // only when it is what the view draws, and is the one the step's captures of
  // the same model build (`folded3dSceneMesh`), so neither builds it again.
  const spreadDrawn = !!spread && spread.amount > 0;
  const legacyMesh = useMemo(() => {
    if (spreadDrawn) return null;
    const result = folded3dSceneMesh(view.model, view.aux);
    return result.kind === 'mesh' ? result.mesh : null;
  }, [view, spreadDrawn]);
  const { mesh: spatialMesh } = usePreparedSpatialMesh(view.model, view.aux, !!spread);
  const mesh = spreadDrawn ? spatialMesh : legacyMesh;
  // The amount drawn (`displacementScale`): a version 2 spread's Amount times the solve's gain,
  // as the window draws it; the floor and the rings are placed from the paper as drawn.
  const amount = spatialDrawAmount(spread, spatialMesh?.spreadGain);
  // The floor under the model, laid on the stage under the canvas: never in a frame or a capture.
  const floor = usePoseFloor(mesh, amount);
  // Turn Model's rings, which turn the model by the view's camera, as an owner of its viewpoint sets it.
  const setView = useCallback((next: SimulatorOrbitView) => viewportRef.current?.setView(next), []);
  const turn = usePoseTurn({ stepId, on: turnModel, rest, mesh, amount, stored: camera, setView });
  const turnSource = turn.source;
  const present = useCallback(
    (bitmap: ImageBitmap, camera: CameraUniforms, drawn: Folded3dMeshFrameSource) => {
      viewportRef.current?.presentBitmap(bitmap);
      // In the task that presents the frame: the floor and the rings move with the paper, never ahead of it.
      floor.painted(camera, drawn);
      turnSource.painted(camera);
    },
    [floor, turnSource]
  );
  const { status, setCamera, setRenderSettings } = useFolded3dMeshRuntime({
    mesh,
    onFrame: present,
  });

  const paperStyle = useMemo(() => diagramPaperStyle(style), [style]);
  const renderSettings = useMemo(
    () => ({
      ...folded3dWindowRenderSettings({
        style: paperStyle,
        displayStyle: 'Paper5',
        devicePixelRatio: typeof window === 'undefined' ? 1 : (window.devicePixelRatio ?? 1),
      }),
      displacementScale: amount,
    }),
    [paperStyle, amount]
  );

  // The stored camera, pushed in whenever it changes from outside the drag.
  const stored = useMemo(() => folded3dWindowView(camera), [camera]);
  useEffect(() => {
    viewportRef.current?.setView(stored);
  }, [stored]);

  // What the view shows, for the readout and the ghost: its camera as the step
  // would store it, and its size in the device px it is drawn at. Each a
  // primitive or a value compared on the way in, so an orbit frame that moves
  // neither renders nothing.
  const storedRef = useRef(camera);
  useLayoutEffect(() => {
    storedRef.current = camera;
  }, [camera]);
  const [yaw, setYaw] = useState(() => cameraDegrees(camera).yaw);
  const [pitch, setPitch] = useState(() => cameraDegrees(camera).pitch);
  const showDegrees = useCallback((shown: FoldedFigureCamera) => {
    const degrees = cameraDegrees(shown);
    setYaw(degrees.yaw);
    setPitch(degrees.pitch);
  }, []);
  const [atStored, setAtStored] = useState(true);
  const [size, setSize] = useState<{ width: number; height: number } | null>(null);

  const pushCamera = useCallback(
    (orbit: OrbitView, width: number, height: number) => {
      // A step's camera has no roll of its own: a Shift-drag or the cube's
      // ring is kept in its orientation, so what is captured is what is shown.
      const kept = withRollAbsorbed(orbit);
      // The floor and the rings first, from that kept camera, so the frame this camera paints finds them asked (L4).
      floor.ask(orbit, kept);
      turnSource.ask(orbit, kept);
      // The frame is the model's bounding sphere, as in Edit's window and in
      // the captured scene (`folded3dSceneCamera`), so the two agree.
      setCamera(
        { ...orbit, zoom: orbit.zoom * folded3dFrameFillZoom(width, height) },
        width,
        height
      );
      const shown = foldedFigureCameraOf(kept);
      showDegrees(shown);
      setAtStored(sameCamera(shown, storedRef.current));
      setSize((was) => (was?.width === width && was.height === height ? was : { width, height }));
      // Said only when Turn Model turned the model since the stored camera: otherwise reported as it always was.
      const turned = turnSource.turned();
      if (turned) onCamera(shown, turned);
      else onCamera(shown);
    },
    [floor, turnSource, setCamera, onCamera, showDegrees]
  );
  // A new stored camera (the view rested and was captured, or an undo) is the
  // view's own: the next push says whether the view still shows it.
  useEffect(() => showDegrees(camera), [camera, showDegrees]);

  const frameRadius = useMemo(() => folded3dFrameRadius(view.model), [view]);
  const ghostMarkup = useMemo(() => {
    if (!ghost || !size || (ghost.annotations.length === 0 && !ghost.zoom)) return null;
    const frame = folded3dCaptureFrame(ghost.bounds, frameRadius, size.width, size.height);
    return frame ? poseGhostMarkup(ghost.annotations, frame, style, ghost.zoom) : null;
  }, [ghost, size, frameRadius, style]);

  const live = mesh !== null && status !== 'error';
  // Down, the stage and its canvas give way to the picture, and the floor and the rings go with them.
  useLayoutEffect(() => {
    if (live) return;
    floor.hide();
    turnSource.hide();
  }, [floor, turnSource, live]);
  useEffect(
    () =>
      live && registerLiveView
        ? registerLiveView({
            setUpright: () => {
              viewportRef.current?.setUpright();
              // Turn Model counts from the upright it sets, as Fold's window does (L13).
              turnSource.restart();
            },
          })
        : undefined,
    [live, registerLiveView, turnSource]
  );

  if (!live) return <>{fallback}</>;
  return (
    <DiagramPoseStage
      status={status}
      under={
        <>
          <PaperFloor floor={floor.layer} ground="stage" />
          {turn.up && <DiagramPoseTurnRingsUnder source={turnSource} focus={turn.focus} />}
        </>
      }
      ghost={ghostMarkup && atStored && size ? { markup: ghostMarkup, ...size } : null}
      yaw={yaw}
      pitch={pitch}
      hint={
        turn.up
          ? t(
              'panels:diagram.pose.turnHint',
              'Drag a ring to turn the model · Drag elsewhere to turn the view'
            )
          : undefined
      }
    >
      {(canvasClassName) => (
        <SimulatorViewport
          ref={viewportRef}
          canvasKey="diagram-pose-3d"
          onCanvasChange={setCanvas}
          interactive
          gpuActive
          bitmapPresent
          transparentBackground
          // Its lines grow with the stage as the step's picture does when Pose shows it there.
          creaseWidthReferenceEdge={poseCreaseReferenceEdge(simulatorDevicePixelRatio())}
          creaseWidthShrinkExponent={1}
          creaseWidthGrows
          viewSettings={DEFAULT_SIMULATOR_SETTINGS}
          paperStyle={paperStyle}
          renderSettings={renderSettings}
          viewCube
          initialView={stored}
          pushCamera={pushCamera}
          onOrbitGesture={onOrbitGesture}
          // Turn Model's: a press near a ring takes it, and the near halves and the pill under the cube.
          gesture={turn.gesture}
          overlay={
            turn.up ? (
              <DiagramPoseTurnRingsOver source={turnSource} focus={turn.focus} />
            ) : undefined
          }
          pushRenderSettings={setRenderSettings}
          className={canvasClassName}
          ariaLabel={t('panels:diagram.pose.view3d', 'Folded model in 3D: drag to turn it')}
          perfSurface="diagram-pose"
        />
      )}
    </DiagramPoseStage>
  );
}
