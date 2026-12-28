import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { useTranslation } from 'react-i18next';
import { Pause, Play, RotateCcw, StepForward } from 'lucide-react';
import type { KnownCreases } from '../../diagram/capture/captureCreases';
import type { PoseController, SimulatedSave } from '../../diagram/capture/poseController';
import { useDiagramSimulatedMenu } from '../../diagram/capture/useDiagramSimulatedMenu';
import type { OwnSimulatorPattern } from '../../diagram/capture/useSimulatedModel';
import {
  useDiagramSimulatedPose,
  type DiagramSimulatedPose,
  type DiagramSimulatedPoseRender,
} from '../../diagram/capture/useDiagramSimulatedPose';
import type { DiagramCpScope, DiagramStyle } from '../../diagram/document/diagramDocument';
import { diagramPaperStyle, foldedModelPens } from '../../diagram/pictures/diagramPaperStyle';
import { poseCreaseReferenceEdge } from '../../diagram/pictures/poseLineWeight';
import { simulatedCaptureFrame } from '../../diagram/pictures/simulatedCaptureFrame';
import { poseGhostMarkup } from '../../diagram/zoom/paintZoomed';
import { DEFAULT_SIMULATOR_SETTINGS } from '../../lib/simulatorSettings';
import { STORAGE_KEYS } from '../../lib/storage';
import { useIsPhoneLayout } from '../../platform/phoneLayout';
import { SimulatorToolRail } from '../../simulator/SimulatorToolRail';
import { SimulatorToolWindow } from '../../simulator/SimulatorToolWindow';
import { SimulatorToolsTrigger } from '../../simulator/SimulatorToolsTrigger';
import { SimulatorViewport } from '../../simulator/SimulatorViewport';
import { simulatorDevicePixelRatio } from '../../simulator/simulatorDevicePixelRatio';
import type { SimulatorViewHandle } from '../../simulator/simulatorViewRegistry';
import { simulatorCanvasLabels } from '../../simulator/tools/actions';
import { SIMULATED_FRAME_PX } from '../../store/workspaceStore/diagramPatternSources';
import { useDiagramOutdatedShapeEvent } from '../../analytics';
import { Button } from '../ui/Button';
import { ContextMenu } from '../ui/ContextMenu';
import { IconButton } from '../ui/IconButton';
import { Slider } from '../ui/Slider';
import { DiagramPoseResumeButton } from './DiagramPoseResumeButton';
import { DiagramPoseStage, type DiagramPoseAnnotations } from './DiagramPoseStage';
import styles from './DiagramPoseSimulatedView.module.css';

/** Nothing here needs the canvas element itself: the drag and the wheel are the viewport's. */
const ignoreCanvas = () => {};

/**
 * A step shown as Simulated, live in Pose (D19): the region's model in the
 * simulator, on the positions the step saved — or at its fold % and camera,
 * for one saved without them — to be folded with the transport and turned
 * with a drag or the view cube. Leaving Pose saves what it shows
 * (`useDiagramSimulatedPose`). A step saved before its solver settled opens
 * held there, with a play button in the middle of the view to let it go on.
 *
 * The transport is handed to `toolbar`, the detail's Pose bar, between its
 * Show switch and its Reset. While the simulator cannot run here — no pattern
 * open, the region gone, no WebGL2 in its worker, a region with no model, a
 * solver that failed — the captured picture (`fallback`) shows with a line
 * saying why, and the bar still shows the step another way. So does a step
 * whose positions another build meshed differently (`outdated`), with Fold
 * Again beside the line. While it runs it is registered (`registerLiveView`)
 * for the bar's Set Upright.
 *
 * While it runs, the simulator's tools are on its canvas (`pose.hand`):
 * Orbit, Pin and Pull on a small rail in the stage's top-left corner — on a
 * phone, the Tools pill in the step's toolbar instead (`toolsSlot`), left of
 * its Settings pill, where Simulate and Edit put theirs — the pinned faces
 * tinted, and the canvas saying what a drag does with the tool in hand. The
 * tool's window takes the stage's bottom-right corner while it has something
 * to say, in place of the hint there, with Clear pins and Spring back in it
 * as Simulate's has them; and a right-click on the stage offers Simulate's rows
 * (`useDiagramSimulatedMenu`).
 */
export function DiagramPoseSimulatedView({
  stepId,
  scope,
  known,
  own = null,
  render,
  style,
  annotations,
  onSave,
  wantsSave,
  readFoldedOrder,
  registerLiveView,
  fallback,
  toolbar,
  toolsSlot,
  windowContainer,
}: {
  stepId: string;
  scope: DiagramCpScope;
  /** What the step remembers of its creases: its sheet is folded wherever it is now. */
  known: KnownCreases;
  /** The step's own pattern, for one that has its own; null or absent for Edit's. */
  own?: OwnSimulatorPattern | null;
  render: DiagramSimulatedPoseRender;
  style: DiagramStyle;
  /** The annotations to ghost, when they are in step with the stored picture; null otherwise. */
  annotations: DiagramPoseAnnotations | null;
  onSave: (save: SimulatedSave) => Promise<void>;
  /** Whether a save would commit anything, `untouched` the view still the step's own positions. */
  wantsSave: (untouched: boolean) => boolean;
  /** The layers of its finished fold, which it is drawn in the order of while the step's setting is on. */
  readFoldedOrder?: PoseController['foldedOrder'];
  registerLiveView?: (view: SimulatorViewHandle) => () => void;
  fallback: ReactNode;
  /** The detail's Pose bar, given the transport. */
  toolbar: (transport: ReactNode) => ReactNode;
  /** Where a phone's Tools pill goes: the step's toolbar, left of its Settings pill. */
  toolsSlot: HTMLElement | null;
  /**
   * The frame the stage and the Pose bar share, whose corner the tool window
   * takes: anchored there, it steps over the bar where the two would meet,
   * as a phone's bar does, wrapped over the stage's foot.
   */
  windowContainer: HTMLElement | null;
}) {
  const { t } = useTranslation();
  const pose = useDiagramSimulatedPose({
    stepId,
    scope,
    known,
    own,
    render,
    onSave,
    wantsSave,
    readFoldedOrder,
  });
  // Its folds in the edge pen, as the step's picture paints them.
  const paperStyle = useMemo(() => foldedModelPens(diagramPaperStyle(style)), [style]);
  // The view opens where the step is; later poses come through `setView`.
  const [opening] = useState(render.view);

  const { size, atStored } = pose;
  const ghost = useMemo(() => {
    if (
      !annotations ||
      !size ||
      !atStored ||
      (annotations.annotations.length === 0 && !annotations.zoom)
    )
      return null;
    const frame = simulatedCaptureFrame(
      annotations.bounds,
      SIMULATED_FRAME_PX,
      size.width,
      size.height
    );
    const markup = frame
      ? poseGhostMarkup(annotations.annotations, frame, style, annotations.zoom)
      : null;
    return markup ? { markup, ...size } : null;
  }, [annotations, size, atStored, style]);

  useDiagramOutdatedShapeEvent(pose.status === 'outdated');
  // Mounted while outdated too: the model is loaded, paused, for Fold Again.
  const live = pose.status === 'ready' || pose.status === 'loading' || pose.status === 'outdated';
  // Set Upright takes the up the view shows, and the hands act on its paper: only once it shows one.
  const ready = pose.status === 'ready';
  const { viewportRef, hand } = pose;
  const phone = useIsPhoneLayout();
  // What a drag does with Pin or Pull in hand, as Simulate says it; under Orbit, Pose's own words.
  const toolId = hand.tools.tool.id;
  const toolLabels = toolId === 'orbit' ? null : simulatorCanvasLabels(t, toolId);
  useEffect(
    () =>
      ready && registerLiveView
        ? registerLiveView({ setUpright: () => viewportRef.current?.setUpright() })
        : undefined,
    [ready, registerLiveView, viewportRef]
  );
  const menu = useDiagramSimulatedMenu(pose);
  // While the tool has something to say its window takes the corner, in place of the orbit's hint.
  const toolWindow = ready ? hand.actions.window : null;
  const note = useMemo(() => {
    switch (pose.status) {
      case 'no-gpu':
        return t(
          'panels:diagram.pose.simulatedNeedsGpu',
          'Folding it here needs WebGL2. Its picture stays as it is.'
        );
      case 'no-pattern':
        return t(
          'panels:diagram.pose.simulatedNoPattern',
          'Open its crease pattern in Edit to fold it here.'
        );
      case 'missing':
        return t(
          'panels:diagram.pose.simulatedMissing',
          'Its pattern isn’t in the crease pattern any more: relink it to fold it here.'
        );
      case 'unavailable':
        return t('panels:diagram.pose.simulatedUnavailable', 'This pattern can’t be simulated.');
      case 'error':
        return pose.error ?? t('panels:diagram.pose.simulatedFailed', 'The simulation failed.');
      case 'outdated':
        return t(
          'panels:diagram.pose.simulatedOutdated',
          'An earlier version saved its shape, and this one can’t put it back. Its picture stays as it is.'
        );
      default:
        return null;
    }
  }, [pose.status, pose.error, t]);

  return (
    <>
      {pose.status !== 'ready' && fallback}
      {live && (
        <DiagramPoseStage
          status={pose.status}
          hidden={pose.status !== 'ready'}
          ghost={ghost}
          hint={toolWindow ? null : undefined}
          onContextMenu={menu.onContextMenu}
          rail={
            ready && !phone ? (
              <SimulatorToolRail
                floating
                buttons={hand.actions.rail}
                disabled={!hand.tools.enabled}
              />
            ) : null
          }
        >
          {(canvasClassName, viewCubeCorner) => (
            <>
              <SimulatorViewport
                ref={pose.viewportRef}
                canvasKey="diagram-pose-simulated"
                onCanvasChange={ignoreCanvas}
                interactive={pose.status === 'ready'}
                gpuActive={pose.runtime.gpuActive}
                bitmapPresent
                transparentBackground
                // Its lines grow with the stage as the step's picture does when Pose shows it there.
                creaseWidthReferenceEdge={poseCreaseReferenceEdge(simulatorDevicePixelRatio())}
                creaseWidthShrinkExponent={1}
                creaseWidthGrows
                viewSettings={DEFAULT_SIMULATOR_SETTINGS}
                paperStyle={paperStyle}
                viewCube
                viewCubeCorner={viewCubeCorner}
                initialView={opening}
                pushCamera={pose.pushCamera}
                pushRenderSettings={pose.runtime.setRenderSettings}
                className={canvasClassName}
                ariaLabel={
                  toolLabels?.ariaLabel ??
                  t('panels:diagram.pose.viewSimulated', 'Simulated model: drag to turn it')
                }
                title={toolLabels?.title}
                toolInput={hand.tools.toolInput}
                highlights={hand.tools.highlights}
                perfSurface="diagram-pose-simulated"
              />
              {pose.held && (
                <div className={styles.resume}>
                  <DiagramPoseResumeButton onResume={pose.resume} />
                </div>
              )}
            </>
          )}
        </DiagramPoseStage>
      )}
      {/* Outside the stage: both are portaled, and a right-click in either would bubble to the stage's menu. */}
      <SimulatorToolWindow
        container={windowContainer}
        model={toolWindow}
        // The Diagram's window, as Annotate's is: its collapse, and clear of the Step pane's fields.
        collapseKey={STORAGE_KEYS.diagramToolHintCollapsed}
        inside
        // A phone's stage is the paper the tools work on: the open window would cover it, so it starts
        // as its title bar, as Fold's does.
        startsCollapsed={phone}
      />
      <ContextMenu
        open={menu.controller.open}
        x={menu.controller.x}
        y={menu.controller.y}
        items={menu.controller.items}
        onOpenChange={menu.controller.onOpenChange}
        onCloseAutoFocus={menu.controller.onCloseAutoFocus}
      />
      {note && (
        <div className={styles.note}>
          <p className={styles.noteText} role="status">
            {note}
          </p>
          {pose.status === 'outdated' && (
            <Button size="sm" className={styles.foldAgain} onClick={pose.foldAgain}>
              {t('panels:diagram.pose.foldAgain', 'Fold Again')}
            </Button>
          )}
        </div>
      )}
      {toolbar(<DiagramSimulatedTransport pose={pose} />)}
      {/* A phone has no rail: its tools are a pill in the step's toolbar, as Simulate's and Edit's are, there from
          the start so nothing moves when they wake. */}
      {phone &&
        toolsSlot &&
        createPortal(
          <SimulatorToolsTrigger
            buttons={hand.actions.picker}
            disabled={!hand.tools.enabled}
            surface="diagram-pose"
          />,
          toolsSlot
        )}
    </>
  );
}

/**
 * The simulator's transport in Pose, as Simulate's: back to flat, play or
 * pause, a step on, and the fold % to scrub. Live only while the simulator is.
 */
function DiagramSimulatedTransport({ pose }: { pose: DiagramSimulatedPose }) {
  const { t } = useTranslation();
  const disabled = pose.status !== 'ready';
  const percent = Math.round(pose.foldPercent);
  const play = pose.playing
    ? t('panels:diagram.pose.pause', 'Pause')
    : t('panels:diagram.pose.play', 'Play');
  return (
    <>
      <IconButton
        size="sm"
        title={`${t('panels:diagram.pose.backToFlat', 'Back to Flat')} (Home)`}
        aria-label={t('panels:diagram.pose.backToFlat', 'Back to Flat')}
        disabled={disabled}
        onClick={pose.rewind}
      >
        <RotateCcw size={15} />
      </IconButton>
      <IconButton
        size="sm"
        title={`${play} (Space)`}
        aria-label={play}
        disabled={disabled}
        onClick={pose.togglePlay}
      >
        {pose.playing ? <Pause size={15} /> : <Play size={15} />}
      </IconButton>
      <IconButton
        size="sm"
        title={`${t('panels:diagram.pose.foldStep', 'Fold a Step')} (→)`}
        aria-label={t('panels:diagram.pose.foldStep', 'Fold a Step')}
        disabled={disabled}
        onClick={pose.step}
      >
        <StepForward size={15} />
      </IconButton>
      <Slider
        className={styles.scrub}
        min={0}
        max={100}
        step={1}
        value={percent}
        disabled={disabled}
        aria-label={t('panels:diagram.pose.foldPercent', 'Fold percent')}
        aria-valuetext={t('panels:diagram.pose.percent', '{{value}}%', { value: percent })}
        onChange={pose.scrub}
      />
      <output className={styles.percent}>
        {t('panels:diagram.pose.percent', '{{value}}%', { value: percent })}
      </output>
    </>
  );
}
