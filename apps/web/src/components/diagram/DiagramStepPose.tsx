import { SpatialSpreadAmountRow } from '../paper/SpatialSpreadAmountRow';
import { SpreadPresentationRow } from './SpreadPresentationRow';
import { SpreadEqualOpeningNotice } from './SpreadEqualOpeningNotice';
import { useMemo, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import type { TFunction } from 'i18next';
import type { DiagramPoseAction } from '../../diagram/actions/diagramPoseActions';
import type { DiagramLinkedPoseAction } from '../../diagram/actions/diagramLinkedPoseActions';
import type { DiagramStepHeldFaceRow } from '../../diagram/actions/diagramStepHeldFaceActions';
import type { DiagramStepLayerOrderRow } from '../../diagram/actions/diagramStepLayerOrderActions';
import { useOpenLinkedPose } from '../../diagram/capture/openLinkedPose';
import { rotationStops } from '../../diagram/capture/rotationStops';
import { shapeHandOf, type SimulatedShapeHand } from '../../diagram/capture/simulatedShape';
import type { DiagramStepTurn } from '../../diagram/capture/stepTurn';
import { useDiagramFoldStepPose } from '../../diagram/fold/useDiagramFoldStepPose';
import {
  drawnInPerspective,
  isLockedStep,
  ownsPattern,
  spreadFailedOf,
  type DiagramCpRender,
  type DiagramStep,
} from '../../diagram/document/diagramDocument';
import { CollapsibleSection } from '../ui/CollapsibleSection';
import { useReferencesStepWays } from '../../diagram/references/useReferencesStepWays';
import { useWorkspaceStore } from '../../store/workspaceStore';
import { LayerOrderReadoutReserved, LayerOrderRow } from '../paper/LayerOrderRow';
import { LayerSpreadRows } from '../paper/LayerSpreadRows';
import { DiagramAnchorRow } from './DiagramAnchorRow';
import { DiagramCopyViewFromRow } from './DiagramCopyViewFromRow';
import { DiagramPoseTurnFields } from './DiagramPoseTurnFields';
import { DiagramWayRow } from './DiagramWayChooser';
import type { ControlVerb } from '../../lib/controlVerb';
import { FieldRow, SegmentedRow } from '../ui/fieldRows';
import { DiagramFoldedOrderRow } from './DiagramFoldedOrderRow';
import { DiagramStepLight } from './DiagramStepLight';
import { DiagramStepRotationRow } from './DiagramStepRotationRow';
import styles from './DiagramStepPose.module.css';

/** A side to show, and the verb that turns the picture over to the other one. */
interface SideChoice {
  side: 'front' | 'back';
  /** Turn Over: absent where the picture has no other side to show. */
  turnOver: { disabled: boolean; waiting?: boolean; hint?: string; run: () => void } | undefined;
}

/**
 * The Step pane's Pose section, while the step is open in Pose (D13): how the
 * step's picture is posed. The verbs that pose it are the detail's toolbar's;
 * here are the facts, and the two a field says better than a button:
 *
 * - **An upload:** its turn and whether it is flipped.
 * - **A step sent from References:** which side of the paper it shows, Front
 *   or Back.
 * - **A linked pattern:** for a crease pattern or a flat fold, its turn as a
 *   field (D5's angle field); a fold's side, Front or Back; a flat fold's
 *   held face (`implementation-plans/hold-still-face.md`, P6), its layer
 *   order and its spread layers (Phase 13): on or off, and while on,
 *   by depth or affine and how. Its verbs are the open step's own pose controller's
 *   (`useOpenLinkedPose`): one capture session per step, whichever surface
 *   asks. How it is shown is Show as, at the top of the pane (D19).
 * - **A Fold step:** the same, but its layer order, which is the sequence's
 *   (`useDiagramFoldStepPose`; plan D17).
 * - **Either's 3D picture, and a linked pattern's Simulated one, while Turn
 *   Model is on:** the model's turn as three angles, after every other row
 *   (`DiagramPoseTurnFields`; `implementation-plans/pose-floor-rotation.md`,
 *   L8).
 * - **A step shown Folded in 3D or Simulated:** its light — the diagram's,
 *   its own, or none — after the spread rows and before Turn Model's angles
 *   (`DiagramStepLight`; `implementation-plans/diagram-step-light.md`, D6).
 * - **A linked pattern's Simulated picture:** Copy view from, as its other
 *   pictures have
 *   (`implementation-plans/diagram-simulated-copy-view-and-turn-model.md`);
 *   whether its layers are drawn in the finished fold's order, and Edit… for
 *   that order in the Layer order dialog
 *   (`DiagramFoldedOrderRow`; `implementation-plans/simulated-folded-order.md`);
 *   and what the simulator's hands left on it, as a line to read — "Pinned: 3
 *   faces · Pulled by hand" — which says why Reset or Show as would change
 *   more than the camera (`implementation-plans/diagram-pose-simulator-tools.md`,
 *   D4). Read from the step's record, so it stays true as each pin or pull is
 *   committed; its verbs are the bar's and the canvas's.
 *
 * Enlarged is not Pose's (Zach's review of #436, 2026-10-08): Pose draws an
 * enlarged step's frame, and Annotate's Step pane turns it on and sets it
 * (`DiagramStepEnlarged`).
 *
 * In a section of its own, or nothing for a step with nothing to say here.
 * `main` gives the main rows alone, for a section of the caller's — the Pages
 * view's Layers inspector (Zach, 2026-10-19): a References step's way and
 * side, and a linked pattern's turn and side; not an upload's facts, nor a
 * flat fold's held face, layer order and spread, which are Pose's.
 */
export function DiagramStepPose({
  step,
  actions,
  layerOrder = null,
  heldFace = null,
  main = false,
}: {
  step: DiagramStep;
  /** An upload's or a References step's pose verbs (`useDiagramPoseActions`). */
  actions: readonly DiagramPoseAction[];
  /** A linked step's way into the Layer order dialog, and its note (`useDiagramStepLayerOrder`). */
  layerOrder?: DiagramStepLayerOrderRow | null;
  /** A flat linked step's held face: Auto or Picked, Pick and Reset (`useDiagramStepHeldFace`). */
  heldFace?: DiagramStepHeldFaceRow | null;
  main?: boolean;
}) {
  const { t } = useTranslation();
  const linkedPose = useOpenLinkedPose(step.id);
  const readOnly = useWorkspaceStore((state) => state.diagramReadOnly);
  // A References step's ways to fold its card (D23).
  const ways = useReferencesStepWays(step);
  // A Fold step's angle and spread (plan D17).
  const foldPose = useDiagramFoldStepPose(isLockedStep(step) ? null : step);
  if (isLockedStep(step)) return null;
  const section = (body: ReactNode) =>
    main ? (
      <div className={styles.pose}>{body}</div>
    ) : (
      <CollapsibleSection title={t('panels:diagram.stepPane.pose', 'Pose')}>
        <div className={styles.pose}>{body}</div>
      </CollapsibleSection>
    );
  const sideRow = ({ side, turnOver }: SideChoice) => (
    <SegmentedRow
      label={t('panels:diagram.pose.side', 'Side')}
      value={side}
      options={[
        { id: 'front', label: t('panels:diagram.pose.front', 'Front') },
        { id: 'back', label: t('panels:diagram.pose.back', 'Back') },
      ]}
      disabled={!turnOver || turnOver.disabled}
      title={turnOver?.hint}
      onChange={(next) => {
        // Waiting for a capture, the choice refuses, as the verb would.
        if (next !== side && turnOver && !turnOver.waiting) turnOver.run();
      }}
    />
  );
  // Another step's view, after the rows that turn the picture and before those about its layers;
  // held in Perspective, so turning it on below moves nothing. Pose's alone: never in `main`.
  const copyViewRow = (render: DiagramCpRender, perspective: boolean) =>
    !main &&
    render.mode !== 'defox' && (
      <DiagramCopyViewFromRow
        key={step.id}
        step={step}
        target={perspective ? 'perspective' : render.mode}
      />
    );

  const { source } = step;
  if (source?.kind === 'upload') {
    if (main) return null;
    return section(
      <>
        <FieldRow label={t('panels:diagram.pose.rotation', 'Rotation')} kind="text">
          {t('panels:diagram.pose.degrees', '{{degrees}}° clockwise', {
            degrees: source.rotationQuarterTurns * 90,
          })}
        </FieldRow>
        <FieldRow label={t('panels:diagram.pose.flipped', 'Flipped')} kind="text">
          {source.mirrored
            ? t('panels:diagram.pose.yes', 'Yes')
            : t('panels:diagram.pose.no', 'No')}
        </FieldRow>
      </>
    );
  }

  if (source?.kind === 'references-step' && step.picture?.kind === 'step-diagram') {
    return section(
      <>
        <DiagramWayRow choice={ways} readOnly={readOnly} />
        {sideRow({
          side: step.picture.mirrored ? 'back' : 'front',
          turnOver: actions.find((action) => action.id === 'turn-over'),
        })}
      </>
    );
  }

  if (source?.kind === 'fold-step' && step.picture) {
    // A Fold step's pose is a capture from its state (plan D17): its turn, a
    // flat fold's side, and its layers spread (Phase 13). Its layer order is
    // the sequence's, never a choice.
    const { render } = source;
    const perspective = drawnInPerspective(render);
    return section(
      <>
        {!perspective &&
          (render.mode === 'crease-pattern' || render.mode === 'folded-flat') &&
          foldPose?.turn && (
            <StepRotation
              step={step}
              turn={render.rotationDeg}
              control={foldPose.turn}
              preview={!main}
            />
          )}
        {render.mode === 'folded-flat' &&
          !perspective &&
          sideRow({
            side: render.side,
            turnOver: actions.find((action) => action.id === 'turn-over'),
          })}
        {render.mode !== 'folded-3d' && copyViewRow(render, perspective)}
        {render.mode === 'folded-flat' && foldPose && (
          <>
            <LayerSpreadRows
              revealVisible={!perspective}
              toggle={foldPose.spreadToggle}
              spread={foldPose.spread}
            />
            {render.spread?.kind === 'connected' && (
              <SpreadPresentationRow
                key={step.id}
                value={render.presentation?.kind ?? 'diagram'}
                onChange={foldPose.setPresentation}
                disabled={foldPose.presentationHeld}
              />
            )}
            {/* Pose's alone, as a linked step's is: the Pages inspector has no open Pose to measure from. */}
            {!main && foldPose.equalOpening && (
              <div className={styles.notice}>
                <SpreadEqualOpeningNotice update={foldPose.equalOpening} />
              </div>
            )}
          </>
        )}
        {render.mode === 'folded-3d' && (
          // A 3D state, as a linked pattern's 3D picture: the side the eye is on, and its layers spread (D17).
          <>
            {sideRow({
              side: render.side,
              turnOver: actions.find((action) => action.id === 'turn-over'),
            })}
            {copyViewRow(render, false)}
            {!main && foldPose && (
              <>
                <LayerSpreadRows
                  toggle={foldPose.viewActions?.find((action) => action.id === 'spread-layers')}
                  spread={null}
                />
                {foldPose.spatialAmount && (
                  <SpatialSpreadAmountRow value={foldPose.spatialAmount} />
                )}
                <DiagramStepLight step={step} />
                {foldPose.turnModel && <DiagramPoseTurnFields stepId={step.id} />}
              </>
            )}
          </>
        )}
      </>
    );
  }

  if (source?.kind !== 'cp' || !linkedPose) return null;
  const { render } = source;
  if (render.mode === 'simulated') {
    // Pose's alone, as a flat fold's held face is: not one of the Layers inspector's main rows.
    if (main) return null;
    const hand = simulatedHandLine(t, shapeHandOf(render.shape));
    return section(
      <>
        {copyViewRow(render, false)}
        <DiagramFoldedOrderRow
          stepId={step.id}
          stored={render.foldedOrder === true}
          layerOrder={layerOrder}
        />
        <DiagramStepLight step={step} />
        {hand && (
          <p className={styles.hand} data-simulated-hand="">
            {hand}
          </p>
        )}
        {linkedPose.turnModel && <DiagramPoseTurnFields stepId={step.id} />}
      </>
    );
  }
  const perspective = drawnInPerspective(render);
  const linked = linkedPose.actions;
  const turn =
    render.mode === 'crease-pattern' || render.mode === 'folded-flat' ? render.rotationDeg : null;
  const turnOver = linked.find((action) => action.id === 'turn-over');
  const side = render.mode === 'folded-flat' || render.mode === 'folded-3d' ? render.side : null;
  if (turn === null && side === null) return null;
  return section(
    <>
      {turn !== null && !perspective && linkedPose.turn && (
        // Held on a diagram that cannot change; a turn asked while a capture runs waits for it.
        <StepRotation step={step} turn={turn} control={linkedPose.turn} preview={!main} />
      )}
      {side !== null && !perspective && sideRow({ side, turnOver })}
      {copyViewRow(render, perspective)}
      {render.mode === 'folded-flat' && heldFace && !main && !perspective && (
        // The face its fold holds still: the same as Edit's, or one picked for this step alone (P6).
        // Hidden in Perspective, as Rotation and Side are: there the pose is the camera, which a pick would not start over.
        <DiagramAnchorRow
          label={t('panels:diagram.pose.heldFace', 'Held face')}
          picked={heldFace.picked}
          actions={heldFace.actions}
          editable={heldFace.editable}
          autoHint={
            ownsPattern(source)
              ? t(
                  'panels:diagram.pose.heldFaceAutoOwnHint',
                  'Holds the face at the middle of the paper'
                )
              : t('panels:diagram.pose.heldFaceAutoHint', 'Holds the same face as Edit')
          }
          pickedHint={t(
            'panels:diagram.pose.heldFacePickedHint',
            'Holds a face picked for this step'
          )}
        />
      )}
      {(render.mode === 'folded-flat' || (render.mode === 'folded-3d' && layerOrder)) && !main && (
        // Any layer order found, back or on (D23), as Pose's own pager has them; then the
        // Layer order dialog, always there so the pager never moves (H7, D13): the row the
        // Export and Share dialogs draw too.
        <LayerOrderRow
          disabled={layerOrder?.edit.disabled}
          note={layerOrder?.note?.text}
          noteKind={layerOrder?.note?.kind}
          edit={layerOrder?.edit ?? null}
          pager={
            render.mode === 'folded-flat'
              ? {
                  previous: layerVerb(linked.find((action) => action.id === 'previous-solution')),
                  next: layerVerb(linked.find((action) => action.id === 'next-solution')),
                  readout:
                    source.layerOrder === undefined ? (
                      (linkedPose.layerOrder?.count ?? render.foldCase)
                    ) : linkedPose.layerOrder ? (
                      // Where it stands among the solutions that fit its record, once a press asked (H9).
                      linkedPose.layerOrder.count
                    ) : (
                      // At rest the host never counts (D11).
                      <LayerOrderReadoutReserved />
                    ),
                }
              : null
          }
        />
      )}
      {(render.mode === 'folded-flat' || render.mode === 'folded-3d') && !main && (
        // Its layers spread apart (Phase 13): on or off, by depth or affine (13g), and how.
        <>
          <LayerSpreadRows
            revealVisible={!perspective}
            toggle={linked.find((action) => action.id === 'spread-layers')}
            spread={linkedPose.spread}
          />
          {linkedPose.spatialAmount && <SpatialSpreadAmountRow value={linkedPose.spatialAmount} />}
          {render.mode === 'folded-flat' && render.spread?.kind === 'connected' && (
            <SpreadPresentationRow
              key={step.id}
              value={render.presentation?.kind ?? 'diagram'}
              onChange={linkedPose.setPresentation}
              disabled={
                readOnly ||
                step.annotations.some((annotation) => !!annotation.unknown) ||
                spreadFailedOf(step.picture)
              }
            />
          )}
          {linkedPose.equalOpening && (
            <div className={styles.notice}>
              <SpreadEqualOpeningNotice update={linkedPose.equalOpening} />
            </div>
          )}
        </>
      )}
      {render.mode === 'folded-3d' && !main && <DiagramStepLight step={step} />}
      {render.mode === 'folded-3d' && linkedPose.turnModel && !main && (
        <DiagramPoseTurnFields stepId={step.id} />
      )}
    </>
  );
}

/**
 * What the simulator's hands left on a Simulated picture, in words: its pins
 * (counted) and whether a pull posed it, either alone when the other is not
 * there; null for a picture they never touched.
 */
function simulatedHandLine(t: TFunction, { pins, posed }: SimulatedShapeHand): string | null {
  if (pins > 0 && posed) {
    return t('panels:diagram.pose.handPinnedPulled', {
      count: pins,
      defaultValue_one: 'Pinned: 1 face · Pulled by hand',
      defaultValue_other: 'Pinned: {{count}} faces · Pulled by hand',
    });
  }
  if (pins > 0) {
    return t('panels:diagram.pose.handPinned', {
      count: pins,
      defaultValue_one: 'Pinned: 1 face',
      defaultValue_other: 'Pinned: {{count}} faces',
    });
  }
  return posed ? t('panels:diagram.pose.handPulled', 'Pulled by hand') : null;
}

/**
 * A crease pattern's or a flat fold's turn as a slider that stops where the
 * fold stands straight (`DiagramStepRotationRow`; Zach, 2026-11-30), a linked
 * pattern's and a Fold step's alike, any angle still typed into its readout
 * to a tenth of a degree (Zach, 2026-10-05) — a 22.5° design stands at
 * 157.5°. The Pages view's inspector (`preview` false) has no picture to
 * preview a drag in, its page packing again under every move: there the
 * picture turns when the thumb is let go.
 */
function StepRotation({
  step,
  turn,
  control,
  preview,
}: {
  step: DiagramStep;
  turn: number;
  control: DiagramStepTurn;
  preview: boolean;
}) {
  const stops = useMemo(() => rotationStops(step, control.measured), [step, control.measured]);
  return (
    <DiagramStepRotationRow
      turn={turn}
      stops={stops}
      disabled={control.held}
      onPreview={preview ? control.preview : undefined}
      onCommit={control.commit}
      onCancel={control.cancel}
      onPrepare={control.prepare}
    />
  );
}

/**
 * One of a flat fold's layer order verbs, for the pager: refused rather than
 * disabled while a capture runs or at either end, so it keeps the focus a
 * press gave it.
 */
function layerVerb(action: DiagramLinkedPoseAction | undefined): ControlVerb | undefined {
  if (!action) return undefined;
  return {
    label: action.label,
    disabled: action.disabled || action.waiting,
    hint: action.hint,
    run: action.run,
  };
}
