import { resetPlacement } from './pages/placementActions';
import { useCallback, useMemo, useState } from 'react';
import type { TFunction } from 'i18next';
import { useTranslation } from 'react-i18next';
import {
  trackDiagramPictureExported,
  trackDiagramPicturePosed,
  trackDiagramPictureRemoved,
  trackDiagramStepAdded,
  trackDiagramStepOpened,
  trackDiagramStepsReordered,
  trackDiagramTurnAdded,
  type DiagramPictureKind,
  type DiagramTurnAddedVia,
  type DiagramPoseAction as TrackedPoseAction,
  type DiagramStepOpenedVia,
} from '../analytics';
import { useWorkspaceStore } from '../store/workspaceStore';
import type { DiagramDetailMode } from '../store/workspaceStore/types';
import { DEFAULT_ROTATION } from './annotate/annotationModel';
import { buildDiagramTurnActions } from './actions/diagramTurnActions';
import {
  buildDiagramStepActions,
  placementState,
  type DiagramStepAction,
  type DiagramStepActionState,
} from './actions/diagramActions';
import {
  buildDiagramFoldStepPoseActions,
  buildDiagramPoseActions,
  buildDiagramReferencesPoseActions,
  type DiagramPoseAction,
  type DiagramPoseActionId,
} from './actions/diagramPoseActions';
import {
  indexForStepNumber,
  isLockedStep,
  ownsPattern,
  poseBlocker,
  posedRenderOf,
  showAsOf,
  stepAsset,
  stepHasPicture,
  stepIndex,
  type DiagramDocument,
  type DiagramShowAs,
  type DiagramStep,
  type UploadPose,
  stepById,
  stepNumber,
  stepsAround,
  turnById,
  type DiagramTurn,
  type DiagramTurnKind,
} from './document/diagramDocument';
import {
  captureKind,
  duplicateLinkedStepAs,
  openDiagramPatternPicker,
  refreshDiagramStep,
  showLinkedStepAs,
} from './capture/stepCaptureActions';
import { linkDescriptorOf } from './capture/diagramLinks';
import { linkedSourceOf } from './capture/linkStatus';
import {
  editPatternDocument,
  editPatternOpen,
  useEditPatternDocument,
  useEditPatternOpen,
} from './capture/useEditPattern';
import { fillStepFromFold, hasFoldSteps } from './fold/foldBrowserActions';
import { importStepsInto } from './import/stepImportActions';
import {
  duplicateFoldStepAs,
  poseDiagramFoldStep,
  refreshDiagramFoldStep,
  showFoldStepAs,
} from './fold/foldStepActions';
import {
  fillStepFromReferences,
  replaceStepFromReferences,
} from './references/referencesBrowserActions';
import { makeStepMarksEditable } from './references/makeMarksEditable';
import { editableCardMarks } from './references/referencesCardMarks';
import { linkStatusNow, useDiagramLinkStatuses } from './capture/useLinkStatus';
import { stepPictureSource } from './pictures/paintDiagramStep';
import { exportStepPicture } from './pictures/exportStepPicture';
import { drawPattern } from './pattern/patternEditorActions';
import { pickStepPictures } from './upload/addStepPictures';
import { drawnLinesUntracked, needsPose } from './capture/linkStatus';
import { simulatedSaveNow } from './capture/openLinkedPose';
import { lightingChanged } from './pictures/lighting';
import { lacksPaperFaces, lacksXRayCreases } from './capture/stepPaperFaces';
import { outOfDate } from './zoom/areaStatus';
import { runEnlargedUpdate } from './zoom/updateEnlargedToast';
import { areaStepOf, stepAreas } from './zoom/zoomActions';

/**
 * Add an empty step after the selected one — the last of several — or at the
 * end, and select it alone: the Diagram's own Add step, wherever it is
 * offered. Reports the new step's id, or null when the diagram is read-only.
 */
export function addDiagramStep(): string | null {
  const stepId = useWorkspaceStore.getState().addDiagramStep();
  if (stepId) trackDiagramStepAdded('empty', 'grid');
  return stepId;
}

/**
 * Add an empty step at the end and select it: the Steps grid's trailing tile,
 * which sits after the last card. Null when the diagram is read-only.
 */
export function appendDiagramStep(): string | null {
  const store = useWorkspaceStore.getState();
  const last = store.diagram?.steps.at(-1);
  const stepId = last ? store.insertDiagramStep(last.id, 'after') : store.addDiagramStep();
  if (stepId) trackDiagramStepAdded('empty', 'grid');
  return stepId;
}

/**
 * Add an empty step just before or after one and select it: Insert Before /
 * After in the card's menu, and the Steps grid's gap between two cards. Null
 * when the diagram is read-only or the step is gone.
 */
export function insertDiagramStepBeside(stepId: string, where: 'before' | 'after'): string | null {
  const newId = useWorkspaceStore.getState().insertDiagramStep(stepId, where);
  if (newId) trackDiagramStepAdded('empty', 'grid');
  return newId;
}

/**
 * Move one step or turn a place earlier or later — the card's menu's Move,
 * and the moves a turn's Step pane lists from that menu — counted as moved
 * from a menu once it moved.
 */
function moveDiagramEntryBy(entryId: string, direction: 'earlier' | 'later'): void {
  const store = useWorkspaceStore.getState();
  const from = store.diagram ? stepIndex(store.diagram, entryId) : -1;
  if (from < 0) return;
  if (store.moveDiagramStep(entryId, direction === 'earlier' ? from - 1 : from + 1))
    trackDiagramStepsReordered('menu', 1, false);
}

/**
 * Move one step so it takes a 1-based step number, turns passed over — the
 * Step pane's number field — counted as moved by Position once it moved.
 */
export function moveDiagramStepToNumber(stepId: string, number: number): void {
  const store = useWorkspaceStore.getState();
  if (!store.diagram) return;
  if (store.moveDiagramStep(stepId, indexForStepNumber(store.diagram, stepId, number)))
    trackDiagramStepsReordered('position', 1, false);
}

/**
 * Add a turn (D22) — after a given entry, or where an add lands (after the
 * selection, or at the end) — and select it, counting where it was made.
 * Null on a read-only diagram.
 */
export function insertDiagramTurn(
  kind: 'turn-over' | 'rotate',
  via: DiagramTurnAddedVia,
  after?: string
): string | null {
  const turn: DiagramTurnKind =
    kind === 'turn-over' ? { kind, axis: 'vertical' } : { kind, rotate: DEFAULT_ROTATION };
  const turnId = useWorkspaceStore
    .getState()
    .insertDiagramTurn(turn, after === undefined ? undefined : { stepId: after, where: 'after' });
  if (turnId) trackDiagramTurnAdded(kind, via);
  return turnId;
}

/**
 * Make an empty step a turn in its place (D24) — asking first when it has
 * words — counting it. The turn's id, or null when declined or not made.
 */
export async function makeDiagramStepTurn(
  stepId: string,
  kind: 'turn-over' | 'rotate'
): Promise<string | null> {
  const turn: DiagramTurnKind =
    kind === 'turn-over' ? { kind, axis: 'vertical' } : { kind, rotate: DEFAULT_ROTATION };
  const turnId = await useWorkspaceStore.getState().confirmMakeDiagramStepTurn(stepId, turn);
  if (turnId) trackDiagramTurnAdded(kind, 'empty_step');
  return turnId;
}

/** {@link addDiagramStep}, as a stable callback. */
export function useAddDiagramStep(): () => string | null {
  return useCallback(() => addDiagramStep(), []);
}

/** Open a step in detail, in Pose or Annotate, counting how it was opened. Whether it opened. */
export function openDiagramStep(
  stepId: string,
  via: DiagramStepOpenedVia,
  mode: DiagramDetailMode = 'pose'
): boolean {
  const opened = useWorkspaceStore.getState().openDiagramStep(stepId, mode);
  if (opened) trackDiagramStepOpened(via, mode);
  return opened;
}

const TRACKED_POSE_ACTIONS: Record<DiagramPoseActionId, TrackedPoseAction> = {
  'rotate-left': 'rotate_left',
  'rotate-right': 'rotate_right',
  flip: 'flip',
  'turn-over': 'turn_over',
  reset: 'reset',
};

/**
 * The step verbs for one step as it is in the store right now, bound to it — or
 * none when the step is not in the diagram. For a surface that builds its list
 * at the moment it needs it (a context menu opening).
 *
 * Every callback reads the store when it runs rather than closing over this
 * call's diagram, so a verb on a list built a moment ago still acts on the step
 * where it is now.
 */
export function diagramStepActions(stepId: string, t: TFunction): DiagramStepAction[] {
  const state = useWorkspaceStore.getState();
  const { diagram, diagramReadOnly, diagramCaptures } = state;
  if (!diagram) return [];
  const turn = turnById(diagram, stepId);
  if (turn)
    return bindTurnActions(
      turn,
      stepIndex(diagram, stepId),
      diagram.steps.length,
      diagramReadOnly,
      t
    );
  const step = stepById(diagram, stepId);
  if (!step) return [];
  return bindStepActions(
    stepId,
    {
      index: stepIndex(diagram, stepId),
      count: diagram.steps.length,
      number: stepNumber(diagram, stepId) ?? 0,
      locked: isLockedStep(step),
      ...placementState(step),
      readOnly: diagramReadOnly,
      hasPicture: hasDrawablePicture(step, diagram.assets),
      hasSource: stepHasPicture(step),
      link: linkStatusNow(step),
      linkKind: linkKindOf(step),
      foldSteps: hasFoldSteps(state),
      breakBefore: step.breakBefore,
      lightingChanged: lightingChanged(step, diagram.style),
      facesMissing: lacksPaperFaces(step),
      creasesMissing: lacksXRayCreases(step),
      drawnLinesUntracked: drawnLinesUntracked(step, editPatternDocument(state)),
      capturing: Object.hasOwn(diagramCaptures, stepId),
      patternOpen: editPatternOpen(state),
      showAs: showAsOfStep(step),
      poseAgain: needsPose(step),
      cardMarks: cardMarksGate(step, diagram.style),
      enlargedArea: enlargedAreaGate(
        areaStepOf(diagram, stepId)?.number ?? null,
        outOfDate(diagram, stepId),
        false
      ),
      heldAreas: heldAreasGate(heldOutOfDate(diagram, stepId)),
    },
    t,
    'card'
  );
}

/**
 * Update's gate (review fix 4): the number of the step an enlarged step's
 * area is on, while the area is there; whether the step is out of date; and
 * whether its Update is running.
 */
function enlargedAreaGate(
  number: number | null,
  stale: boolean,
  updating: boolean
): DiagramStepActionState['enlargedArea'] {
  return number === null ? null : { number, outOfDate: stale, updating };
}

/** How many steps enlarged from a step's areas are out of date; null for a step from whose areas none is enlarged. */
function heldOutOfDate(diagram: DiagramDocument, stepId: string): number | null {
  const held = stepAreas(diagram, stepId);
  return held && held.steps.length > 0 ? held.outOfDate.length : null;
}

/** Update All's gate on the area's step (review fix 4). */
function heldAreasGate(stale: number | null): DiagramStepActionState['heldAreas'] {
  return stale === null ? null : { outOfDate: stale };
}

/** Make Marks Editable's gate (17e): what lifting the step's card's marks would leave it holding; null where it has none to lift. */
function cardMarksGate(
  step: DiagramStep,
  style: DiagramDocument['style']
): DiagramStepActionState['cardMarks'] {
  const marks = editableCardMarks(step, style);
  return marks && { lifted: marks.lifted, total: marks.total, fits: marks.fits };
}

/**
 * How a posed step — a pattern, linked or its own, a Fold step — shows it, for
 * Show as; null for any other step; `'none'` for a saved Defox view.
 */
function showAsOfStep(step: DiagramStep | undefined): DiagramShowAs | 'none' | null {
  const render = step && !isLockedStep(step) ? posedRenderOf(step.source) : null;
  if (!render) return null;
  return render.mode === 'defox' ? 'none' : showAsOf(render);
}

/** What a step is linked to, for the verbs that follow a link. */
function linkKindOf(step: DiagramStep | undefined): DiagramStepActionState['linkKind'] {
  if (!step || isLockedStep(step)) return null;
  switch (step.source?.kind) {
    case 'cp':
      return ownsPattern(step.source) ? 'own' : 'cp';
    case 'references-step':
      return 'references';
    case 'fold-step':
      return 'fold';
    default:
      return null;
  }
}

/** Go back to what a linked step was made from, by its link's descriptor (`diagramLinks.ts`). */
function openLinkedSource(stepId: string): void {
  const { diagram } = useWorkspaceStore.getState();
  const step = diagram ? stepById(diagram, stepId) : null;
  const source = step ? linkedSourceOf(step) : null;
  if (source) linkDescriptorOf(source).openSource(stepId);
}

/** Whether a step is linked to a Fold step: its verbs capture from Fold, not from Edit. */
function linksFold(stepId: string): boolean {
  const { diagram } = useWorkspaceStore.getState();
  return (diagram ? stepById(diagram, stepId) : null)?.source?.kind === 'fold-step';
}

function hasDrawablePicture(
  step: DiagramStep,
  assets: Parameters<typeof stepPictureSource>[1]
): boolean {
  return stepPictureSource(step, assets) !== null;
}

/** What a step's picture is, for analytics: an upload by its asset, a link by how it shows its pattern. */
function pictureKind(diagram: DiagramDocument, step: DiagramStep): DiagramPictureKind | null {
  const render = posedRenderOf(step.source);
  if (render) return captureKind(render);
  if (step.source?.kind === 'references-step') return 'references';
  return stepAsset(diagram, step)?.kind ?? null;
}

function bindStepActions(
  stepId: string,
  gate: DiagramStepActionState,
  t: TFunction,
  /** The surface the verbs are offered on: the card's menu, or the Step pane. */
  via: 'card' | 'pane',
  /** Told of an Update while it runs, for a surface that shows it waiting. */
  onUpdate?: (running: Promise<unknown>) => void
): DiagramStepAction[] {
  const store = useWorkspaceStore.getState;
  return buildDiagramStepActions(gate, {
    t,
    insert: (where) => {
      insertDiagramStepBeside(stepId, where);
    },
    insertTurn: (kind) => {
      insertDiagramTurn(kind, 'card_menu', stepId);
    },
    makeTurn: (kind) => {
      void makeDiagramStepTurn(stepId, kind);
    },
    duplicate: () => {
      store().duplicateDiagramStep(stepId);
    },
    move: (direction) => moveDiagramEntryBy(stepId, direction),
    resetPlacement: (part) => resetPlacement(stepId, part, 'menu'),
    toggleBreak: () => {
      const current = store().diagram;
      const step = current ? stepById(current, stepId) : null;
      if (step) store().setDiagramStepBreakBefore(stepId, !step.breakBefore);
    },
    // Straight from the click: a browser opens a picker only inside one.
    uploadPicture: () => {
      void pickStepPictures({ replaceStepId: stepId });
    },
    drawPattern: () => void drawPattern(stepId),
    linkPattern: () => openDiagramPatternPicker(stepId),
    refreshPicture: () => {
      const current = store().diagram;
      const step = current ? stepById(current, stepId) : null;
      // Folded part way in the simulator: only Pose captures it again (D19) —
      // saved now when Pose is open on it, else Pose opened on it, and Done
      // saves it in the diagram's light.
      if (step && needsPose(step)) {
        if (!simulatedSaveNow(stepId)) openDiagramStep(stepId, 'pose_again');
      } else if (step?.source?.kind === 'fold-step') {
        void refreshDiagramFoldStep(stepId);
      } else {
        void refreshDiagramStep(stepId);
      }
    },
    // Each says what it placed (`runEnlargedUpdate`), as Update All on the area's row does.
    updateEnlarged: () => {
      const running = runEnlargedUpdate({ stepId }, t);
      if (onUpdate) onUpdate(running);
      else void running;
    },
    updateAllEnlarged: () => {
      const diagram = store().diagram;
      const held = diagram ? stepAreas(diagram, stepId) : null;
      if (held) void runEnlargedUpdate({ areaIds: held.areaIds }, t);
    },
    // Each by the step's link's own descriptor.
    openInEdit: () => openLinkedSource(stepId),
    openInReferences: () => openLinkedSource(stepId),
    openInFold: () => openLinkedSource(stepId),
    fromReferences: () => fillStepFromReferences(stepId),
    fromFold: () => fillStepFromFold(stepId),
    importSteps: () => void importStepsInto(stepId),
    replaceFromReferences: () => replaceStepFromReferences(stepId),
    makeMarksEditable: () => {
      makeStepMarksEditable(stepId, via === 'card' ? 'card_menu' : 'step_pane');
    },
    showAs: (way) => {
      if (linksFold(stepId)) void showFoldStepAs(stepId, way);
      else void showLinkedStepAs(stepId, way, via);
    },
    duplicateAs: (way) => {
      if (linksFold(stepId)) void duplicateFoldStepAs(stepId, way);
      else void duplicateLinkedStepAs(stepId, way);
    },
    adjustPose: () => {
      openDiagramStep(stepId, 'command');
    },
    annotate: () => {
      openDiagramStep(stepId, 'command', 'annotate');
    },
    exportPicture: () => {
      const diagram = store().diagram;
      if (!diagram) return;
      void exportStepPicture(diagram, stepId).then((format) => {
        if (format) trackDiagramPictureExported(format);
      });
    },
    removePicture: () => {
      const diagram = store().diagram;
      const step = diagram ? stepById(diagram, stepId) : null;
      const kind = diagram && step ? pictureKind(diagram, step) : null;
      if (store().removeDiagramStepPicture(stepId) && kind) trackDiagramPictureRemoved(kind);
    },
    remove: () => {
      void store().confirmDeleteDiagramSteps([stepId]);
    },
  });
}

/**
 * {@link diagramStepActions} for a surface that shows them all the time (the
 * Step pane), rebuilt whenever what they are gated on changes.
 */
export function useDiagramStepActions(stepId: string | null): DiagramStepAction[] {
  const { t } = useTranslation();
  const index = useWorkspaceStore((state) =>
    state.diagram && stepId !== null ? stepIndex(state.diagram, stepId) : -1
  );
  const count = useWorkspaceStore((state) => state.diagram?.steps.length ?? 0);
  const number = useWorkspaceStore((state) =>
    state.diagram && stepId !== null ? (stepNumber(state.diagram, stepId) ?? 0) : 0
  );
  const step = useWorkspaceStore((state) =>
    state.diagram && stepId !== null ? (stepById(state.diagram, stepId) ?? undefined) : undefined
  );
  const locked = step ? isLockedStep(step) : false;
  const readOnly = useWorkspaceStore((state) => state.diagramReadOnly);
  const hasPicture = useWorkspaceStore((state) =>
    step && state.diagram ? hasDrawablePicture(step, state.diagram.assets) : false
  );
  const hasSource = step ? stepHasPicture(step) : false;
  const statuses = useDiagramLinkStatuses(step ? [step] : NO_STEPS);
  const link = (step && statuses.get(step.id)) ?? null;
  const linkKind = linkKindOf(step);
  const capturing = useWorkspaceStore((state) =>
    stepId === null ? false : Object.hasOwn(state.diagramCaptures, stepId)
  );
  const patternOpen = useEditPatternOpen();
  const foldSteps = useWorkspaceStore(hasFoldSteps);
  const breakBefore = step?.breakBefore ?? false;
  const relight = useWorkspaceStore((state) =>
    step && state.diagram ? lightingChanged(step, state.diagram.style) : false
  );
  const facesMissing = step ? lacksPaperFaces(step) : false;
  const creasesMissing = step ? lacksXRayCreases(step) : false;
  const pattern = useEditPatternDocument();
  const untracked = step ? drawnLinesUntracked(step, pattern) : false;
  const style = useWorkspaceStore((state) => state.diagram?.style);
  const cardMarks = useMemo(
    () => (step && style ? cardMarksGate(step, style) : null),
    [step, style]
  );
  const areaNumber = useWorkspaceStore((state) =>
    state.diagram && stepId !== null ? (areaStepOf(state.diagram, stepId)?.number ?? null) : null
  );
  const stale = useWorkspaceStore((state) =>
    state.diagram && stepId !== null ? outOfDate(state.diagram, stepId) : false
  );
  const heldStale = useWorkspaceStore((state) =>
    state.diagram && stepId !== null ? heldOutOfDate(state.diagram, stepId) : null
  );
  // The step whose Update is running: it folds the faces older steps lack first, and waits, visibly, until then.
  const [updatingId, setUpdatingId] = useState<string | null>(null);
  const updating = stepId !== null && updatingId === stepId;
  const onUpdate = useCallback(
    (running: Promise<unknown>) => {
      if (stepId === null) return;
      setUpdatingId(stepId);
      void running.finally(() => setUpdatingId((current) => (current === stepId ? null : current)));
    },
    [stepId]
  );

  return useMemo(
    () =>
      stepId === null || !step
        ? []
        : bindStepActions(
            stepId,
            {
              index,
              count,
              number,
              locked,
              readOnly,
              hasPicture,
              hasSource,
              link,
              linkKind,
              foldSteps,
              breakBefore,
              lightingChanged: relight,
              facesMissing,
              creasesMissing,
              drawnLinesUntracked: untracked,
              capturing,
              patternOpen,
              showAs: showAsOfStep(step),
              poseAgain: step ? needsPose(step) : false,
              cardMarks,
              enlargedArea: enlargedAreaGate(areaNumber, stale, updating),
              heldAreas: heldAreasGate(heldStale),
              ...placementState(step),
            },
            t,
            'pane',
            onUpdate
          ),
    [
      step,
      stepId,
      index,
      count,
      number,
      locked,
      readOnly,
      hasPicture,
      hasSource,
      link,
      linkKind,
      foldSteps,
      breakBefore,
      relight,
      facesMissing,
      creasesMissing,
      untracked,
      capturing,
      patternOpen,
      cardMarks,
      areaNumber,
      stale,
      heldStale,
      updating,
      onUpdate,
      t,
    ]
  );
}

const NO_STEPS: readonly DiagramStep[] = [];

/** A turn's verbs (D22), bound to the store; every callback reads the store as it runs. */
function bindTurnActions(
  turn: DiagramTurn,
  index: number,
  count: number,
  readOnly: boolean,
  t: TFunction
): DiagramStepAction[] {
  const store = useWorkspaceStore.getState;
  return buildDiagramTurnActions(
    { turn, index, count, readOnly },
    {
      t,
      set: (kind) => {
        store().setDiagramTurn(turn.id, kind);
      },
      move: (direction) => moveDiagramEntryBy(turn.id, direction),
      remove: () => {
        void store().confirmDeleteDiagramSteps([turn.id]);
      },
    }
  );
}

/**
 * A turn as the Step pane shows it (D22): what it is, the numbers of the steps
 * either side, its verbs, and the way to change what it is. Null for no turn.
 */
export function useDiagramTurn(turnId: string | null): {
  turn: DiagramTurn;
  between: { before: number | null; after: number | null };
  actions: DiagramStepAction[];
  set: (kind: DiagramTurnKind) => void;
  readOnly: boolean;
} | null {
  const { t } = useTranslation();
  const diagram = useWorkspaceStore((state) => state.diagram);
  const readOnly = useWorkspaceStore((state) => state.diagramReadOnly);
  return useMemo(() => {
    const turn = diagram && turnId !== null ? turnById(diagram, turnId) : null;
    if (!diagram || !turn) return null;
    return {
      turn,
      between: stepsAround(diagram, turn.id),
      actions: bindTurnActions(
        turn,
        stepIndex(diagram, turn.id),
        diagram.steps.length,
        readOnly,
        t
      ),
      set: (kind: DiagramTurnKind) => {
        useWorkspaceStore.getState().setDiagramTurn(turn.id, kind);
      },
      readOnly,
    };
  }, [diagram, turnId, readOnly, t]);
}

/**
 * The pose verbs for a step's uploaded picture, bound to the store, for the
 * step detail's toolbar and the Step pane.
 */
export function useDiagramPoseActions(stepId: string | null): DiagramPoseAction[] {
  const { t } = useTranslation();
  const step = useWorkspaceStore((state) =>
    state.diagram && stepId !== null ? (stepById(state.diagram, stepId) ?? null) : null
  );
  const readOnly = useWorkspaceStore((state) => state.diagramReadOnly);
  const capturing = useWorkspaceStore(
    (state) => stepId !== null && Object.hasOwn(state.diagramCaptures, stepId)
  );
  return useMemo(() => {
    if (!step) return [];
    if (!isLockedStep(step) && step.source?.kind === 'fold-step') {
      // Each a capture from the step's Fold state, in the pose asked for.
      return buildDiagramFoldStepPoseActions(
        {
          render: step.source.render,
          carriesUnknownAnnotations: step.annotations.some(
            (annotation) => annotation.unknown !== undefined
          ),
          capturing,
          readOnly,
        },
        { t, pose: (verb) => void poseDiagramFoldStep(step.id, verb) }
      );
    }
    if (
      !isLockedStep(step) &&
      step.source?.kind === 'references-step' &&
      step.picture?.kind === 'step-diagram'
    ) {
      return buildDiagramReferencesPoseActions(
        {
          mirrored: step.picture.mirrored,
          sentMirrored: step.source.side === 'back',
          carriesUnknownAnnotations: step.annotations.some(
            (annotation) => annotation.unknown !== undefined
          ),
          readOnly,
        },
        {
          t,
          setSide: (mirrored, verb) => {
            if (useWorkspaceStore.getState().setDiagramReferencesSide(step.id, mirrored)) {
              // A turn-over says the side it left showing.
              const side = verb === 'turn-over' ? (mirrored ? 'back' : 'front') : undefined;
              trackDiagramPicturePosed(TRACKED_POSE_ACTIONS[verb], 'references', { side });
            }
          },
        }
      );
    }
    const source = step.source?.kind === 'upload' ? step.source : null;
    const pose: UploadPose | null = source
      ? { rotationQuarterTurns: source.rotationQuarterTurns, mirrored: source.mirrored }
      : null;
    return buildDiagramPoseActions(
      {
        pose: poseBlocker(step) === 'not-upload' ? null : pose,
        carriesUnknownAnnotations: poseBlocker(step) === 'unknown-annotations',
        readOnly,
      },
      {
        t,
        setPose: (next, verb) => {
          const store = useWorkspaceStore.getState();
          const kind = store.diagram ? stepAsset(store.diagram, step)?.kind : undefined;
          if (store.setDiagramStepPose(step.id, next) && kind) {
            trackDiagramPicturePosed(TRACKED_POSE_ACTIONS[verb], kind);
          }
        },
      }
    );
  }, [step, readOnly, capturing, t]);
}
