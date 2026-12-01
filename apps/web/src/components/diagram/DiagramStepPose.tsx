import { SpatialSpreadAmountRow } from '../paper/SpatialSpreadAmountRow';
import { SpreadPresentationRow } from './SpreadPresentationRow';
import { useMemo, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import {
  ArrowDownToDot,
  ArrowUpToLine,
  Axis3d,
  RotateCcw,
  RotateCcwSquare,
  RotateCw,
  Undo2,
  type LucideIcon,
} from 'lucide-react';
import type { DiagramPoseAction } from '../../diagram/actions/diagramPoseActions';
import type {
  DiagramLinkedPoseAction,
  DiagramLinkedPoseActionId,
} from '../../diagram/actions/diagramLinkedPoseActions';
import type { DiagramCpRender } from '../../diagram/document/diagramDocument';
import type { DiagramStepLayerOrderRow } from '../../diagram/actions/diagramStepLayerOrderActions';
import { useOpenLinkedPose } from '../../diagram/capture/openLinkedPose';
import { rotationStops } from '../../diagram/capture/rotationStops';
import type { DiagramStepTurn } from '../../diagram/capture/stepTurn';
import { useDiagramFoldStepPose } from '../../diagram/fold/useDiagramFoldStepPose';
import { useOpenFoldPose } from '../../diagram/fold/openFoldPose';
import { isLockedStep, spreadFailedOf, type DiagramStep } from '../../diagram/document/diagramDocument';
import { CollapsibleSection } from '../ui/CollapsibleSection';
import { useReferencesStepWays } from '../../diagram/references/useReferencesStepWays';
import { useWorkspaceStore } from '../../store/workspaceStore';
import { LayerOrderReadoutReserved, LayerOrderRow } from '../paper/LayerOrderRow';
import { LayerSpreadRows } from '../paper/LayerSpreadRows';
import { DiagramWayRow } from './DiagramWayChooser';
import type { ControlVerb } from '../../lib/controlVerb';
import { useKeepFocusWithin } from '../../hooks/useKeepFocusWithin';
import { ActionList, type ActionListItem } from '../ui/ActionList';
import { FieldRow, SegmentedRow } from '../ui/fieldRows';
import { DiagramStepRotationRow } from './DiagramStepRotationRow';
import styles from './DiagramStepPose.module.css';

/** A side to show, and the verb that turns the picture over to the other one. */
interface SideChoice {
  side: 'front' | 'back';
  /** Turn Over: absent where the picture has no other side to show. */
  turnOver: { disabled: boolean; waiting?: boolean; hint?: string; run: () => void } | undefined;
}

/** A pose verb, an upload's or a References step's (`DiagramPoseAction`) or a linked pattern's. */
interface PoseVerb {
  id: string;
  label: string;
  disabled: boolean;
  /** A capture is running: refused, but keeping the focus. */
  waiting?: boolean;
  hint?: string;
  run: () => void;
}

/**
 * Each pose verb's icon: the ones the bar under the picture had, as Edit's
 * folded figures have them (`foldedFigureActionIcons`).
 */
const POSE_VERB_ICONS: Readonly<Record<string, LucideIcon>> = {
  'rotate-left': RotateCcw,
  'rotate-right': RotateCw,
  // The sheet with a turn arrow: turning the paper over is not mirroring its shape.
  flip: RotateCcwSquare,
  'turn-over': RotateCcwSquare,
  // Stood on its mirror axis: the axis up to the top.
  upright: ArrowUpToLine,
  'view-top': ArrowDownToDot,
  'set-upright': Axis3d,
  reset: Undo2,
};

/**
 * The verbs `ids` names that the step has, in that order, as rows of the
 * section's list, each run through `keep`: Reset Pose turns itself off the
 * moment the pose is upright, and the focus it had stays among the verbs.
 */
function poseVerbItems(
  verbs: readonly PoseVerb[],
  ids: readonly string[],
  keep: (run: () => void) => void
): ActionListItem[] {
  return ids.flatMap((id) => {
    const verb = verbs.find((each) => each.id === id);
    const icon = POSE_VERB_ICONS[id];
    if (!verb || !icon) return [];
    const { label, disabled, waiting, hint, run } = verb;
    return [
      { id, label, icon, disabled, ...(waiting ? { waiting } : {}), ...(hint ? { hint } : {}), run: () => keep(run) },
    ];
  });
}

/**
 * A perspective spread's verbs as rows, a linked pattern's or a Fold step's:
 * it has no Rotation or Side field, its other side being a view, not the
 * paper turned over.
 */
const PERSPECTIVE_ROW_VERBS: readonly DiagramLinkedPoseActionId[] = ['turn-over', 'view-top', 'set-upright', 'reset'];

/**
 * A 3D picture's verbs as rows, a linked pattern's or a Fold step's 3D
 * state's: its side is the Side field and its spread the Spread Layers rows.
 */
const SPATIAL_ROW_VERBS: readonly DiagramLinkedPoseActionId[] = ['view-top', 'set-upright', 'reset'];

/**
 * A linked pattern's verbs that no field of its section sets, so each is a
 * row of its own: its turn is the Rotation field, its side the Side field,
 * its layer orders the pager and its spread the Spread Layers switch, and
 * how it is shown is Show as.
 */
function linkedRowVerbs(render: DiagramCpRender, perspective: boolean): readonly DiagramLinkedPoseActionId[] {
  if (perspective) return PERSPECTIVE_ROW_VERBS;
  switch (render.mode) {
    case 'crease-pattern':
      return ['reset'];
    case 'folded-flat':
      return ['upright', 'reset'];
    case 'folded-3d':
      return SPATIAL_ROW_VERBS;
    case 'simulated':
      return ['set-upright', 'reset'];
    case 'defox':
      return [];
  }
}

/**
 * The Step pane's Pose section, while the step is open in Pose (D13): how the
 * step's picture is posed, and every way to pose it. Fields for what a field
 * says best — a turn, a side, a layer order, a spread — and under them the
 * verbs no field sets. A bar under the picture once repeated these, and was
 * taken out (Zach, 2026-11-30): this is the one place they are.
 *
 * - **An upload:** its turn and whether it is flipped; Rotate Left and Right,
 *   Flip Horizontally and Reset Pose.
 * - **A step sent from References:** which side of the paper it shows, Front
 *   or Back; Reset Pose, back to the side its card showed.
 * - **A linked pattern:** for a crease pattern or a flat fold, its turn as a
 *   field (D5's angle field); a fold's side, Front or Back; a flat fold's
 *   layer order and its spread layers (Phase 13): on or off, and while on,
 *   by depth or affine and how; then Upright for a flat fold, View From Above
 *   and Set Upright for a live view, and Reset Pose. Its verbs are the open
 *   step's own pose controller's (`useOpenLinkedPose`): one capture session
 *   per step, whichever surface asks. How it is shown is Show as, at the top
 *   of the pane (D19).
 * - **A Fold step:** the same, but its layer order, which is the sequence's
 *   (`useDiagramFoldStepPose`; plan D17).
 *
 * Enlarged is not Pose's (Zach's review of #436, 2026-10-08): Pose draws an
 * enlarged step's frame, and Annotate's Step pane turns it on and sets it
 * (`DiagramStepEnlarged`).
 *
 * In a section of its own, or nothing for a step with nothing to say here.
 * `main` gives the main rows alone, for a section of the caller's — the Pages
 * view's Layers inspector (Zach, 2026-10-19): a References step's way and
 * side, and a linked pattern's turn and side; not an upload's facts, nor a
 * flat fold's layer order and spread, which are Pose's.
 */
export function DiagramStepPose({
  step,
  actions,
  layerOrder = null,
  main = false,
}: {
  step: DiagramStep;
  /** An upload's or a References step's pose verbs (`useDiagramPoseActions`). */
  actions: readonly DiagramPoseAction[];
  /** A folded linked step's way into the Layer order dialog, and its note (`useDiagramStepLayerOrder`). */
  layerOrder?: DiagramStepLayerOrderRow | null;
  main?: boolean;
}) {
  const { t } = useTranslation();
  const linkedPose = useOpenLinkedPose(step.id);
  const readOnly = useWorkspaceStore((state) => state.diagramReadOnly);
  // A References step's ways to fold its card (D23).
  const ways = useReferencesStepWays(step);
  // A Fold step's angle and spread (plan D17).
  // The step open in detail lends its live Fold pose (`openFoldPose.ts`): its view's Set Upright and its
  // default view's Reset. Otherwise — the Pages view's inspector — the pane's own, which has no live view.
  const openFoldPose = useOpenFoldPose(step.id);
  const ownFoldPose = useDiagramFoldStepPose(isLockedStep(step) || openFoldPose ? null : step);
  const foldPose = openFoldPose ?? ownFoldPose;
  const [verbsRef, keepVerbFocus] = useKeepFocusWithin<HTMLDivElement>();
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
  // The verbs no field sets, under the fields: not in the Pages view's Layers inspector, whose rows are the main ones.
  const verbList = (verbs: readonly PoseVerb[], ids: readonly string[]) =>
    !main && (
      <div ref={verbsRef}>
        <ActionList
          aria-label={t('panels:diagram.pose.verbs', 'Pose actions')}
          groups={[poseVerbItems(verbs, ids, keepVerbFocus)]}
        />
      </div>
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
          {source.mirrored ? t('panels:diagram.pose.yes', 'Yes') : t('panels:diagram.pose.no', 'No')}
        </FieldRow>
        {verbList(actions, ['rotate-left', 'rotate-right', 'flip', 'reset'])}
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
        {verbList(actions, ['reset'])}
      </>
    );
  }

  if (source?.kind === 'fold-step' && step.picture) {
    // A Fold step's pose is a capture from its state (plan D17): its turn, a
    // flat fold's side, and its layers spread (Phase 13). Its layer order is
    // the sequence's, never a choice.
    const { render } = source;
    const perspective=render.mode==='folded-flat'&&render.spread?.kind==='connected'&&render.presentation?.kind==='perspective';
    return section(
      <>
        {!perspective && (render.mode === 'crease-pattern' || render.mode === 'folded-flat') && foldPose?.turn && (
          <StepRotation step={step} turn={render.rotationDeg} control={foldPose.turn} preview={!main} />
        )}
        {render.mode === 'folded-flat' && !perspective &&
          sideRow({ side: render.side, turnOver: actions.find((action) => action.id === 'turn-over') })}
        {render.mode === 'folded-flat' && foldPose && (
          <>
          <LayerSpreadRows revealVisible={!perspective} toggle={foldPose.spreadToggle} spread={foldPose.spread} />
          {render.spread?.kind === 'connected' && <SpreadPresentationRow key={step.id} value={render.presentation?.kind ?? 'diagram'} onChange={foldPose.setPresentation} disabled={foldPose.presentationHeld} />}
          </>
        )}
        {render.mode === 'folded-3d' && (
          // A 3D state, as a linked pattern's 3D picture: the side the eye is on, and its layers spread (D17).
          <>
            {sideRow({ side: render.side, turnOver: actions.find((action) => action.id === 'turn-over') })}
            {!main && foldPose && (
              <>
                <LayerSpreadRows toggle={foldPose.viewActions?.find((action) => action.id === 'spread-layers')} spread={null} />
                {foldPose.spatialAmount && <SpatialSpreadAmountRow value={foldPose.spatialAmount} />}
              </>
            )}
          </>
        )}
        {perspective
          ? verbList(foldPose?.viewActions ?? [], PERSPECTIVE_ROW_VERBS)
          : render.mode === 'folded-3d'
            ? verbList(foldPose?.viewActions ?? [], SPATIAL_ROW_VERBS)
            : verbList(actions, ['reset'])}
      </>
    );
  }

  if (source?.kind !== 'cp' || !linkedPose) return null;
  const { render } = source;
  const perspective=render.mode==='folded-flat'&&render.spread?.kind==='connected'&&render.presentation?.kind==='perspective';
  const linked = linkedPose.actions;
  const turn = render.mode === 'crease-pattern' || render.mode === 'folded-flat' ? render.rotationDeg : null;
  const turnOver = linked.find((action) => action.id === 'turn-over');
  const side = render.mode === 'folded-flat' || render.mode === 'folded-3d' ? render.side : null;
  const rowVerbs = linkedRowVerbs(render, perspective);
  if (turn === null && side === null && (main || rowVerbs.length === 0)) return null;
  return section(
    <>
      {turn !== null && !perspective && linkedPose.turn && (
        // Held on a diagram that cannot change; a turn asked while a capture runs waits for it.
        <StepRotation step={step} turn={turn} control={linkedPose.turn} preview={!main} />
      )}
      {side !== null && !perspective && sideRow({ side, turnOver })}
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
        <LayerSpreadRows revealVisible={!perspective} toggle={linked.find((action) => action.id === 'spread-layers')} spread={linkedPose.spread} />
        {linkedPose.spatialAmount && <SpatialSpreadAmountRow value={linkedPose.spatialAmount} />}
        {render.mode === 'folded-flat' && render.spread?.kind === 'connected' && <SpreadPresentationRow key={step.id} value={render.presentation?.kind ?? 'diagram'} onChange={linkedPose.setPresentation} disabled={readOnly || step.annotations.some((annotation) => !!annotation.unknown) || spreadFailedOf(step.picture)} />}
        </>
      )}
      {verbList(linked, rowVerbs)}
    </>
  );
}

/**
 * A crease pattern's or a flat fold's turn as a slider that stops where the
 * fold stands straight (`DiagramStepRotationRow`; Zach, 2026-11-30), a linked
 * pattern's and a Fold step's alike, any angle still typed beside it to a
 * tenth of a degree (Zach, 2026-10-05) — a 22.5° design stands at 157.5°.
 * The Pages view's inspector (`preview` false) has no picture to preview a
 * drag in, its page packing again under every move: there the picture turns
 * when the thumb is let go.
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
