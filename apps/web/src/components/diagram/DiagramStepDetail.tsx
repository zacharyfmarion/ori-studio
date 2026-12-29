import { PoseLoading } from '../paper/PoseLoading';
import { posePictureBounds, spreadPosePicture } from '../../diagram/pictures/spreadPosePicture';
import { sameSpread } from '../../cp-workspace/folded/layerSpreadSettings';
import { DiagramSpreadView } from './DiagramSpreadView';
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode, type Ref } from 'react';
import { useTranslation } from 'react-i18next';
import {
  ArrowLeft,
  ChevronLeft,
  ChevronRight,
  Compass,
  ImagePlus,
  Link2,
  Lock,
  PenTool,
  RotateCcw,
  RotateCw,
  RotateCcwSquare,
  Undo2,
  Upload,
  type LucideIcon,
} from 'lucide-react';
import type {
  DiagramPoseAction,
  DiagramPoseActionId,
} from '../../diagram/actions/diagramPoseActions';
import {
  annotationsOutOfStep,
  isLockedStep,
  type DiagramAsset,
  type DiagramStep,
  type DiagramStyle,
} from '../../diagram/document/diagramDocument';
import { stepPictureSource } from '../../diagram/pictures/paintDiagramStep';
import { annotatedStepUrl, posedZoomUrl } from '../../diagram/pictures/useStepPictureUrl';
import { zoomedSource } from '../../diagram/zoom/paintZoomed';
import { viewOfStep } from '../../diagram/zoom/stepView';
import type { AnnotateTool } from '../../diagram/annotate/annotateTools';
import type { DiagramDetailMode } from '../../store/workspaceStore/types';
import { useIsPhoneLayout } from '../../platform/phoneLayout';
import { knownCreasesOf } from '../../diagram/capture/captureCreases';
import { finishedFoldKey } from '../../diagram/capture/poseController';
import { storedTurnOf } from '../../diagram/capture/stepTurn';
import type { DiagramLinkedPose } from '../../diagram/capture/useDiagramLinkedPose';
import { useDiagramFoldStepPose } from '../../diagram/fold/useDiagramFoldStepPose';
import { useStepDrawnStyle } from '../../diagram/capture/stepLightPreview';
import { Button } from '../ui/Button';
import { DrawPatternIcon } from '../ui/DrawPatternIcon';
import { IconButton } from '../ui/IconButton';
import { SegmentedControl } from '../ui/SegmentedControl';
import { Toolbar } from '../ui/Toolbar';
import { ToolRailLayout } from '../ui/ToolRailLayout';
import { TouchHistoryButtons } from '../ui/TouchHistoryButtons';
import { useKeepFocusWithin } from '../../hooks/useKeepFocusWithin';
import { DiagramLinkedPoseControls } from './DiagramLinkedPoseControls';
import { DiagramWayChooser } from './DiagramWayChooser';
import type { ReferencesStepWayChoice } from '../../diagram/references/useReferencesStepWays';
import { DiagramPose3dView } from './DiagramPose3dView';
import { DiagramPoseSimulatedView } from './DiagramPoseSimulatedView';
import type { DiagramPoseAnnotations } from './DiagramPoseStage';
import { DiagramAnnotateCanvas } from './DiagramAnnotateCanvas';
import { DiagramAnnotateRail } from './DiagramAnnotateRail';
import { useXRayStanding } from '../../diagram/xray/useXRayStanding';
import { xraySurfaceOf } from '../../diagram/xray/xrayPaint';
import { useAnnotateToolInHand } from '../../diagram/annotate/useAnnotateToolInHand';
import styles from './DiagramStepDetail.module.css';

const POSE_ICONS: Record<DiagramPoseActionId, LucideIcon> = {
  'rotate-left': RotateCcw,
  'rotate-right': RotateCw,
  // The sheet with a turn arrow Edit's folded figures flip with (`foldedFigureActionIcons`):
  // turning the paper over is not mirroring its shape.
  flip: RotateCcwSquare,
  'turn-over': RotateCcwSquare,
  reset: Undo2,
};

/** How much of an annotation shows in Pose: a ghost of where it is (D8). */
const POSE_ANNOTATION_OPACITY = 0.3;

/**
 * One step, large: the step detail, in Pose or Annotate.
 *
 * The top bar leads back to the list, walks the steps and switches between
 * Pose and Annotate. In Pose the picture fills what is left, its annotations
 * ghosted, posed by the toolbar under it; in Annotate it is the canvas,
 * Annotate's tools down its left. A phone's bar has no switch: Annotate
 * there is only a note to use a larger screen, with the way back to Pose. A
 * step with no picture says so and offers the ways to give it one; a newer
 * build's step says it cannot be shown here.
 *
 * Takes focus when it opens, so the keys that follow — Escape back to the
 * list, the arrows and `[` / `]` to the next step — have somewhere to start,
 * and a screen reader announces where it is.
 */
export function DiagramStepDetail({
  step,
  assets,
  style,
  number,
  count,
  readOnly,
  mode,
  onMode,
  onAnnotateTool,
  poseActions,
  linkedPose,
  ways = null,
  onBack,
  onStep,
  onUpload,
  onDraw,
  patternOpen,
  onLink,
  onFromReferences,
  onGoToEdit,
  dropping,
  drawerSlot,
}: {
  step: DiagramStep;
  assets: Readonly<Record<string, DiagramAsset>>;
  /** The pens a captured picture is painted in. */
  style: DiagramStyle;
  /** 1-based. */
  number: number;
  count: number;
  readOnly: boolean;
  /** Pose or Annotate. */
  mode: DiagramDetailMode;
  onMode: (mode: DiagramDetailMode) => void;
  onAnnotateTool: (tool: AnnotateTool) => void;
  poseActions: readonly DiagramPoseAction[];
  /** A linked step's Pose: its verbs, and its live 3D view once folded. Null for any other step. */
  linkedPose: DiagramLinkedPose | null;
  /** A References step's ways to fold its card (D23), chosen in Pose's toolbar; null for none. */
  ways?: ReferencesStepWayChoice | null;
  onBack: () => void;
  /** Open the step before (-1) or after (1) this one. */
  onStep: (direction: -1 | 1) => void;
  /** Pick a picture for this step. Called from the click itself. */
  onUpload: () => void;
  /** Draw this step's pattern, in the crease pattern editor. */
  onDraw: () => void;
  /** A crease pattern is open, to link this step to or plan in References. */
  patternOpen: boolean;
  /** Choose this step's pattern: the picker, in the Step pane. */
  onLink: () => void;
  /** Ask References for this step's picture. */
  onFromReferences: () => void;
  /** Go to Edit, for a pattern to link to when none is open. */
  onGoToEdit: () => void;
  /** A picture is being dragged over the Diagram. */
  dropping: boolean;
  /**
   * Where the touch layer seats the Step pane's pill (`viewDrawerSlot`): the
   * detail replaces the header that seats it in the list.
   */
  drawerSlot: Ref<HTMLDivElement>;
}) {
  const { t } = useTranslation();
  const root = useRef<HTMLDivElement | null>(null);
  // Viewing scale belongs to this step, not the spread renderer's lifetime.
  const [poseZoom, setPoseZoom] = useState({ step: step.id, value: 1 });
  const zoom = poseZoom.step === step.id ? poseZoom.value : 1;
  const changeZoom = useCallback(
    (value: number) => setPoseZoom({ step: step.id, value }),
    [step.id]
  );
  const [poseRef, keepPoseFocus] = useKeepFocusWithin<HTMLDivElement>();
  // The frame a live view's stage and the Pose bar share: its tool window's corner.
  const [frame, setFrame] = useState<HTMLDivElement | null>(null);
  // Where a Simulated step's view seats a phone's Tools pill: left of the Settings pill, as Simulate's toolbar does.
  const [toolsSlot, setToolsSlot] = useState<HTMLDivElement | null>(null);
  useEffect(() => {
    root.current?.focus({ preventScroll: true });
  }, []);

  const phone = useIsPhoneLayout();
  const locked = isLockedStep(step);
  // A Fold step's spread and its drag (plan D17), as a linked pattern's are.
  const foldPose = useDiagramFoldStepPose(locked ? null : step, mode === 'pose');
  const connectedPose = linkedPose?.connected ? linkedPose : foldPose?.connected ? foldPose : null;
  const connectedRender =
    step.source && 'render' in step.source && step.source.render.mode === 'folded-flat'
      ? step.source.render
      : null;
  // A turn being dragged on the Rotation slider, for a Default spread's live view, which turns itself.
  const previewedTurn =
    mode === 'pose' ? (linkedPose?.turn?.previewed ?? foldPose?.turn?.previewed ?? null) : null;
  const turnPreviewed = previewedTurn === null ? null : storedTurnOf(previewedTurn);
  // Pose's live views draw in the step's light, or in the one its Light row is giving it (diagram-step-light D6).
  const drawnStyle = useStepDrawnStyle(step, style);
  // In Pose, a spread or a turn being dragged shows in the step's place before it is committed (Phase 13).
  const posed = (mode === 'pose' && (linkedPose?.preview ?? foldPose?.preview)) || step;
  const source = useMemo(() => stepPictureSource(posed, assets), [posed, assets]);
  const { annotations } = posed;
  // A preview is drawn for the moment it is shown, not kept among the cards' pictures.
  const kept = posed === step;
  // An enlarged step shows its whole picture in Pose, its frame outlined and the rest dimmed (Revision 2).
  const zoomed = useMemo(() => zoomedSource(posed, assets), [posed, assets]);
  // An x-ray in Pose is its rim alone, on a picture with layers (Revision 3, R3-19 A): its inside is the stored
  // picture's. A spread's preview is captured without faces, and a rim needs none: whether the step has layers is the
  // stored step's to say, so the rims stay while a spread is dragged (review of 18f).
  const xRayRims = useMemo(
    () => xraySurfaceOf(posed, 'rim') ?? (posed === step ? null : xraySurfaceOf(step, 'rim')),
    [posed, step]
  );
  const url = useMemo(() => {
    if (!source) return null;
    return zoomed
      ? posedZoomUrl(zoomed, annotations, style, POSE_ANNOTATION_OPACITY, kept, xRayRims)
      : annotatedStepUrl(source, annotations, style, POSE_ANNOTATION_OPACITY, kept, null, xRayRims);
  }, [source, zoomed, annotations, style, kept, xRayRims]);
  // Annotate needs a picture to draw on.
  const annotating = mode === 'annotate' && source !== null && !locked;
  // Whether its picture has layers to x-ray, or needs a Refresh first: the rail holds the X-Ray tool, saying why (Revision 3).
  const xray = useXRayStanding(step);
  // The tool in hand, as the canvas presses with it: Select where the step holds the one picked.
  const annotateTool = useAnnotateToolInHand(step);
  // Over a live view (3D or simulated), the annotations drawn on its capture, while they are.
  // An enlarged step's frame is outlined over it, whatever its marks (Revision 2).
  const ghost = useMemo((): DiagramPoseAnnotations | null => {
    const bounds = posePictureBounds(step.picture);
    if (!bounds) return null;
    const marks = annotationsOutOfStep(step) ? [] : annotations;
    const zoom = viewOfStep(step).zoom;
    if (marks.length === 0 && !zoom) return null;
    return { annotations: marks, bounds, zoom };
  }, [step, annotations]);
  const linked = !locked && step.source?.kind === 'cp' ? step.source : null;
  // A Fold step showing a 3D state: turned in its live view, as a linked pattern's 3D picture is.
  const fold3d =
    !locked && step.source?.kind === 'fold-step' && step.source.render.mode === 'folded-3d'
      ? step.source.render
      : null;
  // Enlarged is not Pose's: Annotate's Step pane turns it on (Zach's review of #436, 2026-10-08).
  const finalSpreadPicture = useMemo(
    () =>
      spreadPosePicture(connectedRender?.spread?.kind === 'connected' ? source : null, style, url),
    [connectedRender?.spread?.kind, source, style, url]
  );
  const picture = url && (
    <img
      className={styles.picture}
      src={url}
      alt=""
      draggable={false}
      style={connectedRender ? { transform: `scale(${zoom})` } : undefined}
    />
  );
  const title = t('panels:diagram.detail.title', 'Step {{number}} of {{total}}', {
    number,
    total: count,
  });
  // The bar under the picture: a linked step's verbs, with `transport` (the
  // simulator's) between how it is shown and the rest, or an upload's.
  const poseToolbar = (transport: ReactNode) => (
    <Toolbar
      ref={poseRef}
      className={styles.pose}
      aria-label={t('panels:diagram.detail.pose', 'Pose')}
      // What a tool window in the stage's corner steps over where the two would meet (`useToolHintAnchor`).
      data-viewport-toolbar=""
    >
      {linkedPose ? (
        <DiagramLinkedPoseControls
          // A phone's Step drawer has Spread Layers with its amount, and Edit… on the Layer order row;
          // the toolbar would wrap a row for them.
          actions={
            phone
              ? linkedPose.toolbar.filter((action) => action.id !== 'spread-layers')
              : linkedPose.toolbar
          }
          layerOrder={phone ? null : linkedPose.layerOrderEdit}
          keep={keepPoseFocus}
        >
          {transport}
        </DiagramLinkedPoseControls>
      ) : foldPose?.viewActions ? (
        <>
          <DiagramWayChooser choice={ways} readOnly={readOnly} />
          <DiagramLinkedPoseControls
            // A phone's Step drawer has a 3D state's Spread Layers with its amount, as a linked pattern's does;
            // a flat fold seen in perspective keeps the toolbar it had.
            actions={
              phone && fold3d
                ? foldPose.viewActions.filter((action) => action.id !== 'spread-layers')
                : foldPose.viewActions
            }
            keep={keepPoseFocus}
          />
        </>
      ) : (
        <>
          <DiagramWayChooser choice={ways} readOnly={readOnly} />
          {poseActions.map((action) => {
            const Icon = POSE_ICONS[action.id];
            return (
              <IconButton
                key={action.id}
                size="sm"
                title={action.disabled && action.hint ? action.hint : action.label}
                aria-label={action.label}
                disabled={action.disabled}
                onClick={() => keepPoseFocus(action.run)}
              >
                <Icon size={15} />
              </IconButton>
            );
          })}
          {!phone && foldPose?.spreadToggle && (
            // A Fold step's Spread Layers, as a linked pattern's toolbar has it; a phone's drawer has it with its amount.
            <DiagramLinkedPoseControls actions={[foldPose.spreadToggle]} keep={keepPoseFocus} />
          )}
        </>
      )}
    </Toolbar>
  );

  return (
    <div
      ref={root}
      className={styles.detail}
      role="region"
      aria-label={title}
      tabIndex={-1}
      data-step-detail=""
    >
      <div className={`panel-toolbar ${styles.bar}`}>
        <div className="panel-toolbar__group">
          <Button size="sm" variant="ghost" onClick={onBack}>
            <ArrowLeft size={14} aria-hidden="true" />
            {t('panels:diagram.detail.back', 'Steps')}
          </Button>
          <IconButton
            size="sm"
            title={t('panels:diagram.detail.previous', 'Previous Step')}
            disabled={number <= 1}
            onClick={() => onStep(-1)}
          >
            <ChevronLeft size={15} />
          </IconButton>
          <span className={styles.position}>{title}</span>
          <IconButton
            size="sm"
            title={t('panels:diagram.detail.next', 'Next Step')}
            disabled={number >= count}
            onClick={() => onStep(1)}
          >
            <ChevronRight size={15} />
          </IconButton>
        </div>
        {/* Not on a phone, where Annotate is only a note and the switch would take a row of its own (rf7). */}
        {!phone && (
          <SegmentedControl<DiagramDetailMode>
            size="sm"
            aria-label={t('panels:diagram.detail.mode', 'Mode')}
            value={annotating ? 'annotate' : 'pose'}
            options={[
              { value: 'pose', label: t('panels:diagram.detail.pose', 'Pose') },
              {
                value: 'annotate',
                label: t('panels:diagram.detail.annotate', 'Annotate'),
                disabled: source === null || locked,
                // Why, as the step's own verb says it: a newer build's step is not changed here.
                tooltip: locked
                  ? t(
                      'panels:diagram.actions.lockedEditHint',
                      'Made with a newer Ori Studio: it can be moved or deleted, not changed'
                    )
                  : source === null
                    ? t(
                        'panels:diagram.detail.annotateNeedsPicture',
                        'Give the step a picture to annotate'
                      )
                    : undefined,
              },
            ]}
            onChange={onMode}
          />
        )}
        <div className="panel-toolbar__group">
          <TouchHistoryButtons />
          <Button size="sm" variant="primary" onClick={onBack}>
            {t('panels:diagram.detail.done', 'Done')}
          </Button>
          <div className={styles.toolsSlot} ref={setToolsSlot} />
          <div className="panel-toolbar__pills" ref={drawerSlot} />
        </div>
      </div>
      {annotating ? (
        phone ? (
          <div className={styles.stage}>
            <div className={styles.message}>
              <p>
                {t(
                  'panels:diagram.annotate.largerScreen',
                  'Annotate on a larger screen: a tablet or a computer.'
                )}
              </p>
              {/* The phone's bar has no Pose | Annotate (rf7): the way back is here. */}
              <Button size="sm" variant="secondary" onClick={() => onMode('pose')}>
                {t('panels:diagram.detail.pose', 'Pose')}
              </Button>
            </div>
          </div>
        ) : (
          <ToolRailLayout
            rail={
              <DiagramAnnotateRail
                tool={annotateTool}
                readOnly={readOnly}
                enlarged={step.zoom !== undefined}
                xray={xray}
                onTool={onAnnotateTool}
              />
            }
          >
            <DiagramAnnotateCanvas step={step} assets={assets} style={style} readOnly={readOnly} />
          </ToolRailLayout>
        )
      ) : (
        <div
          ref={setFrame}
          className={styles.stage}
          // What Pose's view cube clears the bar in (`DiagramPoseStage`).
          data-step-stage=""
          aria-busy={linkedPose?.connectedPreparing || foldPose?.connectedPreparing || undefined}
          data-picture={url !== null || undefined}
          data-drop-target={dropping || undefined}
        >
          {(linkedPose?.connectedPreparing || foldPose?.connectedPreparing) && <PoseLoading />}
          {locked && picture ? (
            // A newer build's step, drawn as far as this build reads it (decision 2): nothing to pose or annotate.
            picture
          ) : locked ? (
            <div className={styles.message}>
              <Lock size={22} aria-hidden="true" />
              <p>
                {t(
                  'panels:diagram.detail.locked',
                  'This step was made with a newer Ori Studio and cannot be shown here.'
                )}
              </p>
            </div>
          ) : linked?.render.mode === 'simulated' && linkedPose ? (
            <DiagramPoseSimulatedView
              // One simulator per step: another step loads its own.
              key={step.id}
              stepId={step.id}
              scope={linked.scope}
              known={knownCreasesOf(linked)}
              own={linkedPose.simulatorPattern}
              render={linked.render}
              style={drawnStyle}
              annotations={ghost}
              onSave={linkedPose.simulate}
              wantsSave={linkedPose.wantsSave}
              readFoldedOrder={linkedPose.foldedOrder}
              foldKey={finishedFoldKey(step.id, linked)}
              registerLiveView={linkedPose.registerLiveView}
              turnModel={linkedPose.turnModel}
              fallback={picture}
              toolbar={poseToolbar}
              toolsSlot={toolsSlot}
              windowContainer={frame}
            />
          ) : url || linkedPose ? (
            <>
              {connectedPose?.connected &&
              connectedPose.connectedSpread &&
              connectedRender?.spread?.kind === 'connected' ? (
                <DiagramSpreadView
                  key={step.id}
                  picture={finalSpreadPicture}
                  capturedSpread={connectedRender.spread}
                  view={connectedPose.connected}
                  spread={connectedPose.connectedSpread}
                  zoom={zoom}
                  onZoom={changeZoom}
                  presentation={connectedRender.presentation}
                  style={style}
                  // A turn being dragged turns the live view; the stored picture is the step's only at its own turn, and
                  // its marks, drawn for that turn, wait for it to land, as they do under a spread's drag.
                  rotationDeg={turnPreviewed ?? connectedRender.rotationDeg}
                  capturedRotationDeg={connectedRender.rotationDeg}
                  onCamera={connectedPose.onCamera}
                  onReveal={connectedPose.onReveal}
                  ghost={
                    sameSpread(connectedRender.spread ?? null, connectedPose.connectedSpread) &&
                    turnPreviewed === null
                      ? ghost
                      : null
                  }
                  registerLiveView={connectedPose.registerLiveView}
                  readOnly={readOnly}
                  fallback={url && picture}
                />
              ) : linked?.render.mode === 'folded-3d' && linkedPose?.spatial ? (
                <DiagramPose3dView
                  stepId={step.id}
                  view={linkedPose.spatial}
                  camera={linked.render.camera}
                  spread={
                    linked.render.spread && linkedPose?.spatialAmount
                      ? { ...linked.render.spread, amount: linkedPose.spatialAmount.amount }
                      : linked.render.spread
                  }
                  style={drawnStyle}
                  onCamera={linkedPose.onCamera}
                  onOrbitGesture={linkedPose.onOrbitGesture}
                  registerLiveView={linkedPose.registerLiveView}
                  turnModel={linkedPose.turnModel}
                  ghost={ghost}
                  fallback={url && picture}
                />
              ) : fold3d && foldPose?.spatial ? (
                <DiagramPose3dView
                  key={step.id}
                  stepId={step.id}
                  view={foldPose.spatial}
                  camera={fold3d.camera}
                  spread={
                    fold3d.spread && foldPose.spatialAmount
                      ? { ...fold3d.spread, amount: foldPose.spatialAmount.amount }
                      : fold3d.spread
                  }
                  style={drawnStyle}
                  onCamera={foldPose.onCamera}
                  onOrbitGesture={foldPose.onOrbitGesture}
                  registerLiveView={foldPose.registerLiveView}
                  turnModel={foldPose.turnModel}
                  rest={foldPose.rest}
                  ghost={ghost}
                  fallback={url && picture}
                />
              ) : url ? (
                picture
              ) : (
                <div className={styles.message}>
                  <p>
                    {t(
                      'panels:diagram.detail.notCaptured',
                      'Not captured yet: choose how to show its pattern below.'
                    )}
                  </p>
                </div>
              )}
              {poseToolbar(null)}
            </>
          ) : (
            <div className={styles.message}>
              <ImagePlus size={22} aria-hidden="true" />
              <p>{t('panels:diagram.detail.noPicture', 'This step has no picture yet.')}</p>
              <div className={styles.sources}>
                <Button size="sm" variant="secondary" disabled={readOnly} onClick={onUpload}>
                  <Upload size={14} aria-hidden="true" />
                  {t('panels:diagram.actions.uploadPicture', 'Upload Picture…')}
                </Button>
                <Button size="sm" variant="secondary" disabled={readOnly} onClick={onDraw}>
                  <DrawPatternIcon size={14} />
                  {t('panels:diagram.actions.drawPattern', 'Draw Pattern…')}
                </Button>
                {patternOpen ? (
                  <>
                    <Button size="sm" variant="secondary" disabled={readOnly} onClick={onLink}>
                      <Link2 size={14} aria-hidden="true" />
                      {t('panels:diagram.actions.linkPattern', 'Link Pattern…')}
                    </Button>
                    <Button
                      size="sm"
                      variant="secondary"
                      disabled={readOnly}
                      onClick={onFromReferences}
                    >
                      <Compass size={14} aria-hidden="true" />
                      {t('panels:diagram.actions.fromReferences', 'From References…')}
                    </Button>
                  </>
                ) : (
                  <Button size="sm" variant="ghost" onClick={onGoToEdit}>
                    <PenTool size={14} aria-hidden="true" />
                    {t('panels:diagram.empty.goToEdit', 'Go to Edit')}
                  </Button>
                )}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
