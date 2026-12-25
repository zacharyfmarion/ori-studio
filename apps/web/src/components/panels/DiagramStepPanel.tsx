import { useTranslation } from 'react-i18next';
import { useCreasePatternSide } from '../../diagram/capture/useCreasePatternSide';
import { useDiagramStepHeldFace } from '../../diagram/capture/useDiagramStepHeldFace';
import { useDiagramStepLayerOrder } from '../../diagram/capture/useDiagramStepLayerOrder';
import { isStepViewMode, stepViewModeOf } from '../../diagram/capture/stepViewCarry';
import { useDiagramStepLink } from '../../diagram/capture/useStepLink';
import { stepCanBeAnnotated } from '../../diagram/pictures/pictureFrame';
import {
  moveDiagramStepToNumber,
  useDiagramPoseActions,
  useDiagramStepActions,
  useDiagramTurn,
} from '../../diagram/useDiagramActions';
import {
  isLockedStep,
  stepAsset,
  stepById,
  stepNumber,
  stepsOf,
} from '../../diagram/document/diagramDocument';
import type { SanitizeNotice } from '../../diagram/upload/svgSanitize';
import { useWorkspaceStore } from '../../store/workspaceStore';
import { isDiagramAnnotating } from '../../store/workspaceStore/diagramState';
import { DiagramAllFoldLinesRow } from '../diagram/DiagramAllFoldLinesRow';
import { DiagramBatchStepPane } from '../diagram/DiagramBatchStepPane';
import { DiagramCopyViewSection } from '../diagram/DiagramCopyViewFromRow';
import { DiagramPatternPicker } from '../diagram/DiagramPatternPicker';
import { DiagramStepAnnotations } from '../diagram/DiagramStepAnnotations';
import { DiagramStepEnlarged } from '../diagram/DiagramStepEnlarged';
import { DiagramStepHeader } from '../diagram/DiagramStepHeader';
import { DiagramStepInstruction } from '../diagram/DiagramStepInstruction';
import { DiagramStepPicture } from '../diagram/DiagramStepPicture';
import { DiagramStepPose } from '../diagram/DiagramStepPose';
import { DiagramStepShowAs } from '../diagram/DiagramStepShowAs';
import { DiagramStepZoomStatus } from '../diagram/DiagramStepZoomStatus';
import { DiagramTurnPane } from '../diagram/DiagramTurnPane';
import { CollapsibleSection } from '../ui/CollapsibleSection';
import { Notice } from '../ui/Notice';
import styles from './DiagramStepPanel.module.css';

const NO_NOTICES: readonly SanitizeNotice[] = [];

/**
 * The Step pane: what is selected, and what can be done to it.
 *
 * A composition site (AGENTS.md › Panel components) that only chooses: with
 * several steps and turns selected, the batch pane (`DiagramBatchStepPane`),
 * whose verbs act on them all; else the one step or turn selected; with none,
 * what is set for them all, and a word on what to select.
 */
export function DiagramStepPanel() {
  const several = useWorkspaceStore((state) => state.diagramSelectedStepIds.length > 1);
  return several ? (
    <section className="panel-shell">
      <DiagramBatchStepPane />
    </section>
  ) : (
    <DiagramEntryPane />
  );
}

/**
 * The Step pane for one entry: the selected step's position, verbs and
 * instruction, or the selected turn's pane.
 *
 * The verbs come from the action catalog through `useDiagramStepActions`, and
 * the rows are the shared field rows. A linked step's Show as leads, the
 * choice everything under it is about (D19) — with, for a crease pattern, its
 * paper's colour, front or back. The Pose section follows: in Pose, how the
 * picture is posed (`DiagramStepPose`); out of the step detail, Copy view from
 * alone, as with several steps selected
 * (`implementation-plans/diagram-batch-copy-view.md`). In Annotate, Annotate's
 * own section leads (D13): the Snap switch, and a notice when the picture
 * changed under the marks — the list and the selected one's controls are the
 * Layers pane's (`DiagramLayersPanel`); elsewhere the Annotations section
 * between the picture and the instruction counts them and leads in. Enlarged
 * comes next: in Annotate, where an area is drawn and a frame moved, the
 * section that turns it on and sets it (`DiagramStepEnlarged`); out of the
 * step detail, what it is (`DiagramStepZoomStatus`); in Pose, nothing — Pose
 * only draws the frame — but on a step Annotate cannot open yet, with no
 * picture (one made after an enlarged step starts enlarged), what it is,
 * read-only, as out of the detail.
 * Where a step sits on the page is the Pages view's Layers pane's
 * (`DiagramPageLayers`), with the page it is on.
 */
function DiagramEntryPane() {
  const { t } = useTranslation();
  const stepId = useWorkspaceStore((state) => state.diagramSelectedStepId);
  const selectedStepIds = useWorkspaceStore((state) => state.diagramSelectedStepIds);
  const step = useWorkspaceStore((state) =>
    state.diagram && stepId !== null ? (stepById(state.diagram, stepId) ?? null) : null
  );
  // Its number and how many steps there are: turns between them have none (D22).
  const number = useWorkspaceStore((state) =>
    state.diagram && stepId !== null ? (stepNumber(state.diagram, stepId) ?? 0) : 0
  );
  const count = useWorkspaceStore((state) => (state.diagram ? stepsOf(state.diagram).length : 0));
  const entryCount = useWorkspaceStore((state) => state.diagram?.steps.length ?? 0);
  const turn = useDiagramTurn(stepId);
  const readOnly = useWorkspaceStore((state) => state.diagramReadOnly);
  const selectStep = useWorkspaceStore((state) => state.selectDiagramStep);
  const asset = useWorkspaceStore((state) =>
    state.diagram && step ? stepAsset(state.diagram, step) : null
  );
  const notices = useWorkspaceStore((state) =>
    asset ? (state.diagramPictureNotices[asset.id] ?? NO_NOTICES) : NO_NOTICES
  );
  const actions = useDiagramStepActions(stepId);
  const detailOpen = useWorkspaceStore((state) => state.diagramDetail !== null);
  const annotating = useWorkspaceStore(isDiagramAnnotating);
  // Whether the detail can open Annotate on it: where its Enlarged section is.
  const annotatable = useWorkspaceStore(
    (state) =>
      state.diagram !== null && step !== null && stepCanBeAnnotated(step, state.diagram.assets)
  );
  const poseActions = useDiagramPoseActions(detailOpen ? stepId : null);
  const { link, patternOpen, capture, picker } = useDiagramStepLink(step);
  // Shown as its crease pattern: its paper's colour, front or back, under Show as.
  const side = useCreasePatternSide(step);
  // Its way into the Layer order dialog, and its flag, from its saved record (H7).
  const layerOrder = useDiagramStepLayerOrder(step);
  // The face its fold holds still: Edit's, or one picked for this step alone.
  const heldFace = useDiagramStepHeldFace(step);

  if (turn) {
    return (
      <section className="panel-shell">
        <div className="panel-body">
          <DiagramTurnPane
            turn={turn.turn}
            between={turn.between}
            actions={turn.actions}
            readOnly={turn.readOnly}
            onSet={turn.set}
          />
        </div>
      </section>
    );
  }

  if (!step || number === 0) {
    return (
      <section className="panel-shell">
        <div className={`panel-body ${styles.empty}`}>
          <CollapsibleSection title={t('panels:diagram.stepPane.allSteps', 'All steps')}>
            <DiagramAllFoldLinesRow />
          </CollapsibleSection>
          <p className={styles.emptyNote}>
            {entryCount === 0
              ? t('panels:diagram.stepPane.noSteps', 'Add a step to write its instruction here.')
              : t('panels:diagram.stepPane.noSelection', 'Select a step to edit it.')}
          </p>
        </div>
      </section>
    );
  }

  const locked = isLockedStep(step);
  return (
    <section className="panel-shell">
      <DiagramStepHeader
        number={number}
        count={count}
        readOnly={readOnly}
        actions={actions}
        onMoveTo={(position) => moveDiagramStepToNumber(step.id, position)}
        onStep={(direction) => {
          // The step before or after, turns passed over.
          const diagram = useWorkspaceStore.getState().diagram;
          const next = diagram ? stepsOf(diagram)[number - 1 + direction] : undefined;
          if (next) selectStep(next.id);
        }}
      />
      <div className="panel-body">
        {locked && (
          <div className={styles.notice}>
            <Notice>
              {t(
                'panels:diagram.stepPane.lockedNotice',
                'This step was made with a newer Ori Studio. It can be moved or deleted here, and is saved exactly as it came.'
              )}
            </Notice>
          </div>
        )}
        {annotating && !locked && (
          <CollapsibleSection title={t('panels:diagram.stepPane.annotate', 'Annotate')}>
            <DiagramStepAnnotations step={step} />
          </CollapsibleSection>
        )}
        {!locked && <DiagramStepShowAs actions={actions} side={side} />}
        {detailOpen && !annotating && (
          <DiagramStepPose
            step={step}
            actions={poseActions}
            layerOrder={layerOrder.row}
            heldFace={heldFace}
          />
        )}
        {!detailOpen && isStepViewMode(stepViewModeOf(step)) && (
          <DiagramCopyViewSection stepIds={selectedStepIds} />
        )}
        {!locked && annotating && <DiagramStepEnlarged step={step} actions={actions} />}
        {!locked && !annotating && (!detailOpen || !annotatable) && (
          <DiagramStepZoomStatus step={step} actions={actions} />
        )}
        {!locked && (
          <CollapsibleSection title={t('panels:diagram.stepPane.picture', 'Picture')}>
            <DiagramStepPicture
              step={step}
              asset={asset}
              notices={notices}
              actions={actions}
              link={link}
              patternOpen={patternOpen}
              capture={capture}
              detailOpen={detailOpen}
              annotating={annotating}
              layerOrderFlag={layerOrder.flag}
              picker={
                picker && (
                  <DiagramPatternPicker
                    sheets={picker.sheets}
                    selectedId={picker.selectedId}
                    busy={picker.busy}
                    showAs={picker.showAs}
                    onShowAs={picker.setShowAs}
                    onPick={picker.pick}
                    onCancel={picker.cancel}
                  />
                )
              }
            />
          </CollapsibleSection>
        )}
        {!annotating && !locked && (step.picture !== null || step.annotations.length > 0) && (
          <CollapsibleSection title={t('panels:diagram.stepPane.annotations', 'Annotations')}>
            <DiagramStepAnnotations step={step} />
          </CollapsibleSection>
        )}
        <DiagramStepInstruction step={step} via="step_pane" />
      </div>
    </section>
  );
}
