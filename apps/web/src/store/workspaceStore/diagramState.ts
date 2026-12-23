import {
  EDIT_PATH,
  isEnlargeTool,
  xrayToolHeld,
  type AnnotateTool,
  type XRayStanding,
} from '../../diagram/annotate/annotateTools';
import { pathNodesOf } from '../../diagram/annotate/annotationPath';
import {
  createStep,
  isKnownAnnotation,
  isStep,
  posedRenderOf,
  stepById,
  stepHasContent,
  stepIndex,
  stepsOf,
  type DiagramAddAnchor,
  type DiagramDocument,
  type DiagramPullAnchor,
  type DiagramStep,
  type KnownDiagramAnnotation,
} from '../../diagram/document/diagramDocument';
import { stepCanBeAnnotated } from '../../diagram/pictures/pictureFrame';
import { RESTING_SIMULATOR_TOOL } from '../../simulator/tools/catalog';
import { showsFrame } from '../../diagram/zoom/zoomActions';
import { insertNewStep } from '../../diagram/zoom/zoomFrames';
import { ZOOM_FRAME_ID } from '../../diagram/zoom/zoomModel';
import { loadIdSequence, pickScopedState } from './projectDocumentHistory';
import { emptySnapshotHistory, type SnapshotHistory } from './snapshotHistory';
import type { DiagramAnchorPick, WorkspaceState } from './types';

/**
 * The keys whose values belong to *the project's diagram*, and must all be
 * replaced together when the project is.
 *
 * The diagram is a project-level document, so this is deliberately a list of
 * its own and **not** part of `CP_DOCUMENT_SCOPED_KEYS`: Edit's
 * self-provisioning, `clearOristudioCpDocument` and every box-pleat open or
 * create discard the crease pattern, and a diagram made of uploaded pictures
 * must survive all of them.
 *
 * A tuple rather than only a type so a test can prove each project-replacing
 * entry point resets every key without keeping its own copy of the list.
 */
export const DIAGRAM_SCOPED_KEYS = [
  'diagram',
  'diagramHistory',
  'diagramLoadId',
  'diagramReadOnly',
  'diagramRaw',
  'diagramOthers',
  'diagramView',
  'diagramExtraStep',
  'diagramSelectedStepId',
  'diagramSelectedStepIds',
  'diagramSelectionAnchorId',
  'diagramPagesPart',
  'diagramDetail',
  'diagramAnnotateTool',
  'diagramPoseTurnModel',
  'diagramPoseSimulatorTool',
  'diagramSelectedAnnotationId',
  'diagramSelectedPathNode',
  'diagramPictureNotices',
  'diagramCaptures',
  'diagramPatternPicker',
  'diagramRefreshAll',
  'diagramReferencesBrowser',
  'diagramFoldBrowser',
  'diagramAnchorPick',
  'diagramPaperFacesFetching',
  'diagramPlacesSettled',
  'diagramPasted',
  'diagramPagesCamera',
] as const;

/**
 * Everything scoped to the project's diagram. Not `Partial`: adding a key to
 * {@link DIAGRAM_SCOPED_KEYS} is a compile error until every producer says
 * what happens to it when the project is replaced.
 */
export type DiagramScopedState = {
  [K in (typeof DIAGRAM_SCOPED_KEYS)[number]]: WorkspaceState[K];
};

/** Each diagram as {@link withExtraStep} made it, once. */
const extraStepAdded = new WeakMap<DiagramDocument, DiagramDocument>();

/**
 * A diagram as it would be with the extra step added, which is how that
 * step's card and pane read it: one that would start enlarged, after an
 * enlarged step, says so before it is filled, as Add step's does.
 */
export function withExtraStep(document: DiagramDocument, extra: DiagramStep): DiagramDocument {
  const known = extraStepAdded.get(document);
  if (known?.steps.at(-1)?.id === extra.id) return known;
  const added = insertNewStep(document, extra, document.steps.length).document;
  extraStepAdded.set(document, added);
  return added;
}

/**
 * The extra step (`diagramExtraStep`) while it is on screen, or null: the one
 * rule for when the Steps view ends in it. A diagram that cannot change has
 * nothing to fill, and one that ends in an untouched step ends in an empty
 * card already. The Pages view shows a diagram as it prints, without it; with
 * nothing to print, either view shows this step alone.
 */
export function shownExtraStep(
  state: Pick<
    WorkspaceState,
    'diagram' | 'diagramReadOnly' | 'diagramView' | 'diagramDetail' | 'diagramExtraStep'
  >
): DiagramStep | null {
  if (state.diagramReadOnly || state.diagramDetail !== null) return null;
  const { diagram, diagramExtraStep: extra } = state;
  const last = diagram?.steps.at(-1);
  if (!diagram || !last) return extra;
  if (state.diagramView === 'pages' || (isStep(last) && !stepHasContent(last))) return null;
  return stepById(withExtraStep(diagram, extra), extra.id) ?? null;
}

/** Whether an id is the extra step's: one no entry of the diagram has. */
export function isExtraStep(
  state: Pick<WorkspaceState, 'diagramExtraStep'>,
  stepId: string | null
): boolean {
  return stepId === state.diagramExtraStep.id;
}

/** The steps there are to go to, in order: the diagram's, then the extra one while it shows. */
export function listedSteps(state: Parameters<typeof shownExtraStep>[0]): DiagramStep[] {
  const steps = state.diagram ? stepsOf(state.diagram) : [];
  const extra = shownExtraStep(state);
  return extra ? [...steps, extra] : steps;
}

/** The step an id names among {@link listedSteps}, or null. */
export function listedStep(
  state: Parameters<typeof shownExtraStep>[0],
  stepId: string
): DiagramStep | null {
  return listedSteps(state).find((step) => step.id === stepId) ?? null;
}

/**
 * Whether the step detail is annotating: open in Annotate on a step that can
 * be annotated. Annotate is kept as the detail's mode across the steps it
 * walks, and a step with no picture to draw on shows Pose — so this, not the
 * stored mode, is what the keys, Delete, the menus and the Step pane ask.
 */
export function isDiagramAnnotating(
  state: Pick<WorkspaceState, 'diagram' | 'diagramDetail' | 'diagramSelectedStepId'>
): boolean {
  const { diagram, diagramDetail, diagramSelectedStepId } = state;
  if (diagramDetail !== 'annotate' || !diagram || diagramSelectedStepId === null) return false;
  const step = stepById(diagram, diagramSelectedStepId);
  return step !== null && stepCanBeAnnotated(step, diagram.assets);
}

/**
 * Whether Turn Model is on for the step open in Pose's 3D view
 * (`implementation-plans/pose-floor-rotation.md`, L7, L10): on, with the
 * detail showing Pose — open, and not annotating ({@link isDiagramAnnotating})
 * — on a diagram that can change, for a crease pattern's or a Fold step's
 * picture shown in 3D. The toggle is kept across steps and modes, so this,
 * not the stored flag, is what Escape asks before it puts it down.
 */
export function isDiagramTurningModel(
  state: Pick<
    WorkspaceState,
    | 'diagram'
    | 'diagramDetail'
    | 'diagramSelectedStepId'
    | 'diagramPoseTurnModel'
    | 'diagramReadOnly'
  >
): boolean {
  const { diagram, diagramDetail, diagramSelectedStepId } = state;
  if (!state.diagramPoseTurnModel || state.diagramReadOnly || diagramDetail === null) return false;
  if (!diagram || diagramSelectedStepId === null || isDiagramAnnotating(state)) return false;
  const source = stepById(diagram, diagramSelectedStepId)?.source;
  return posedRenderOf(source)?.mode === 'folded-3d';
}

/**
 * Whether the next Escape puts the anchor's pick down: one is armed
 * ({@link activeAnchorPick}) in the Diagram while it is the workspace the keys
 * go to — the runtime's cancel reaches it nowhere else
 * (`shortcutScopeStackForContext`). What the touch View sheet, which also
 * closes on Escape, leaves the key for (`registerArmedMode`); a pick left
 * armed in a Diagram tab out of sight holds it for nothing.
 */
export function escapePutsPickDown(
  state: Pick<WorkspaceState, 'activeEditingContext'> & Parameters<typeof activeAnchorPick>[0]
): boolean {
  return state.activeEditingContext === 'diagram' && activeAnchorPick(state) !== null;
}

/**
 * The Annotate tool in hand on the step open there: the one picked, but
 * Select in place of an Enlarge tool on an enlarged step, where no area is
 * drawn (Revision 2), and of the X-Ray tool where `xray`, the step's x-ray
 * standing, holds it (Revision 3, R3-18a A: no layers, or its faces need a
 * Refresh) — so the canvas selects there, as its rail shows, and the tool is
 * in hand again on the next step that can take it. The standing knows the
 * step's link, which the store does not: `useAnnotateToolInHand` supplies the
 * rail's own.
 */
export function annotateToolInHand(
  state: Pick<WorkspaceState, 'diagram' | 'diagramSelectedStepId' | 'diagramAnnotateTool'>,
  xray: XRayStanding
): AnnotateTool {
  const { diagram, diagramSelectedStepId: stepId, diagramAnnotateTool: tool } = state;
  if (tool === 'x-ray') return xrayToolHeld(xray) ? null : tool;
  if (!isEnlargeTool(tool) || !diagram || stepId === null) return tool;
  return stepById(diagram, stepId)?.zoom ? null : tool;
}

/**
 * The anchor being picked on the canvas (Revision 2), while it can be: its
 * step open in Annotate, with the area or the frame it is for selected there
 * — the row whose Pick armed it. Null otherwise. Selecting anything else,
 * another step or leaving Annotate also puts it down in the store, so it does
 * not come back when the area or frame is selected again.
 */
export function activeAnchorPick(
  state: Pick<
    WorkspaceState,
    | 'diagram'
    | 'diagramDetail'
    | 'diagramSelectedStepId'
    | 'diagramSelectedAnnotationId'
    | 'diagramAnchorPick'
  >
): DiagramAnchorPick | null {
  const pick = state.diagramAnchorPick;
  if (
    !pick ||
    pick.stepId !== state.diagramSelectedStepId ||
    pick.target !== state.diagramSelectedAnnotationId
  )
    return null;
  return isDiagramAnnotating(state) ? pick : null;
}

/**
 * Whether the anchor's pick `pick`, now ended, ended where it was made: the
 * Diagram still where the keys go, its step open in Annotate with the area
 * or frame it was for selected — anchored, or put down — rather than left for
 * Pose, the step list, another step or another mark. What the touch View
 * sheet, stepped aside while the pick was made under it, asks before it comes
 * back (review of 18f).
 */
export function anchorPickEndedInPlace(
  state: Pick<WorkspaceState, 'activeEditingContext'> & Parameters<typeof activeAnchorPick>[0],
  pick: DiagramAnchorPick
): boolean {
  return (
    state.activeEditingContext === 'diagram' &&
    activeAnchorPick({ ...state, diagramAnchorPick: pick }) !== null
  );
}

/**
 * What Delete removes in the Diagram: the node Edit Path has selected, else
 * the selected annotation while annotating, else the selected step, or the
 * several selected — the one answer the menu's reason and every surface that
 * names the key read.
 */
export function diagramDeleteTarget(
  state: Parameters<typeof selectedDiagramPathNode>[0] &
    Pick<WorkspaceState, 'diagramSelectedStepIds'>
): 'step' | 'steps' | 'annotation' | 'node' {
  if (!isDiagramAnnotating(state))
    return state.diagramSelectedStepIds.length > 1 ? 'steps' : 'step';
  return selectedDiagramPathNode(state) !== null ? 'node' : 'annotation';
}

/**
 * Where Add step, an upload, an import, or a References or Fold pull lands:
 * after the last of several selected entries, filling none (D7); after the
 * one selected step, or in its place when it is empty (D2); at the end with
 * nothing selected, or the extra step, which stands there.
 */
export function diagramAddAnchor(
  state: Pick<
    WorkspaceState,
    'diagramSelectedStepId' | 'diagramSelectedStepIds' | 'diagramExtraStep'
  >
): DiagramAddAnchor {
  const ids = state.diagramSelectedStepIds;
  const last = ids[ids.length - 1];
  if (ids.length > 1 && last !== undefined) return { stepId: last, fills: false };
  const selected = state.diagramSelectedStepId;
  return { stepId: isExtraStep(state, selected) ? null : selected, fills: true };
}

/**
 * Where what is brought in for the empty step `stepId` goes: into it, or for
 * the extra step, which is not in the diagram, at the end.
 */
export function diagramFillAnchor(
  state: Pick<WorkspaceState, 'diagram'>,
  stepId: string
): Extract<DiagramPullAnchor, { kind: 'fill' | 'end' }> {
  return state.diagram && stepIndex(state.diagram, stepId) >= 0
    ? { kind: 'fill', stepId }
    : { kind: 'end' };
}

/**
 * Whether Copy has an annotation to take in the Diagram: the one selected
 * while annotating — on any diagram, as copying changes nothing.
 */
export function canCopyDiagramAnnotation(
  state: Pick<
    WorkspaceState,
    | 'activeEditingContext'
    | 'diagram'
    | 'diagramDetail'
    | 'diagramSelectedStepId'
    | 'diagramSelectedAnnotationId'
  >
): boolean {
  return state.activeEditingContext === 'diagram' && annotatingSelectionId(state) !== null;
}

/** Whether Paste has a step to put annotations on: the one open in Annotate, on a diagram that can change. */
export function canPasteDiagramAnnotations(
  state: Pick<
    WorkspaceState,
    | 'activeEditingContext'
    | 'diagram'
    | 'diagramDetail'
    | 'diagramSelectedStepId'
    | 'diagramReadOnly'
  >
): boolean {
  return (
    state.activeEditingContext === 'diagram' && !state.diagramReadOnly && isDiagramAnnotating(state)
  );
}

/**
 * The selected annotation on the step open in Annotate, by id, or null: what
 * the Layers pane shows selected, and what brings it forward.
 */
export function annotatingSelectionId(
  state: Pick<
    WorkspaceState,
    'diagram' | 'diagramDetail' | 'diagramSelectedStepId' | 'diagramSelectedAnnotationId'
  >
): string | null {
  return isDiagramAnnotating(state) ? (selectedDiagramAnnotation(state)?.id ?? null) : null;
}

/**
 * What the Layers pane shows selected on the step open in Annotate: an
 * annotation's id, or an enlarged step's frame (`ZOOM_FRAME_ID`, Revision 2),
 * a layer of the step though no mark; null otherwise. What brings Layers
 * forward, unless it was selected to pick its anchor (`useDiagramPaneReveal`).
 * Copy and Delete ask `annotatingSelectionId`, which takes no frame.
 */
export function layersSelectionId(
  state: Pick<
    WorkspaceState,
    'diagram' | 'diagramDetail' | 'diagramSelectedStepId' | 'diagramSelectedAnnotationId'
  >
): string | null {
  const annotation = annotatingSelectionId(state);
  if (annotation !== null) return annotation;
  const { diagram, diagramSelectedStepId: stepId, diagramSelectedAnnotationId: id } = state;
  return id === ZOOM_FRAME_ID &&
    diagram &&
    stepId !== null &&
    isDiagramAnnotating(state) &&
    showsFrame(diagram, stepId)
    ? id
    : null;
}

/**
 * The step the Layers pane shows selected in the Pages view: the selected
 * step, which it lists with the rest of its page and whose placement it
 * offers — a step, never a turn, which is the Step pane's — while no detail
 * is open over the pages; null otherwise. With its part, what brings Layers
 * forward there (`useDiagramPaneReveal`).
 */
export function pagesLayersStepId(
  state: Pick<WorkspaceState, 'diagram' | 'diagramView' | 'diagramDetail' | 'diagramSelectedStepId'>
): string | null {
  const { diagram, diagramSelectedStepId: stepId } = state;
  if (state.diagramView !== 'pages' || state.diagramDetail !== null || !diagram || stepId === null)
    return null;
  return stepById(diagram, stepId) ? stepId : null;
}

/** The selected annotation, when it is one this build reads, on the selected step. */
export function selectedDiagramAnnotation(
  state: Pick<WorkspaceState, 'diagram' | 'diagramSelectedStepId' | 'diagramSelectedAnnotationId'>
): KnownDiagramAnnotation | null {
  const { diagram, diagramSelectedStepId: stepId, diagramSelectedAnnotationId: id } = state;
  if (!diagram || stepId === null || id === null) return null;
  const annotation = stepById(diagram, stepId)?.annotations.find(
    (candidate) => candidate.id === id
  );
  return annotation && isKnownAnnotation(annotation) ? annotation : null;
}

/**
 * The node Edit Path has selected, by its number along the selected arrow's
 * path — or null: not annotating, another tool in hand, no fold arrow
 * selected, or the selection taken against another arrow or another count of
 * nodes than it shows now (an undo, Reset, a node added or deleted under it).
 * The one check, so no edit has to clear the selection itself.
 */
export function selectedDiagramPathNode(
  state: Pick<
    WorkspaceState,
    | 'diagram'
    | 'diagramDetail'
    | 'diagramSelectedStepId'
    | 'diagramSelectedAnnotationId'
    | 'diagramAnnotateTool'
    | 'diagramSelectedPathNode'
  >
): number | null {
  const selection = state.diagramSelectedPathNode;
  if (selection === null || state.diagramAnnotateTool !== EDIT_PATH || !isDiagramAnnotating(state))
    return null;
  const annotation = selectedDiagramAnnotation(state);
  if (!annotation || annotation.id !== selection.annotationId) return null;
  const nodes = pathNodesOf(annotation);
  if (
    !nodes ||
    nodes.length !== selection.nodes ||
    selection.node < 0 ||
    selection.node >= nodes.length
  )
    return null;
  return selection.node;
}

/**
 * The history holds whole diagrams. `null` is a real entry: the first edit
 * creates the diagram, and undoing it returns the project to having none.
 */
export type DiagramHistory = SnapshotHistory<DiagramDocument | null>;

/**
 * A new load id. Every replacement of the diagram takes one, so work started
 * against one diagram — an async capture, a pending text edit — can tell it
 * has been replaced before it writes into its successor.
 */
export const nextDiagramLoadId = loadIdSequence();

/** Each diagram a layout's packed flow pages were adopted into (`adoptDiagramPageArrangements`), and the diagram it was before. */
const adoptedFrom = new WeakMap<DiagramDocument, DiagramDocument>();

/** Note that `adopted` is `from` with a layout's packing taken in: not an edit. */
export function noteAdoptedPacking(adopted: DiagramDocument, from: DiagramDocument): void {
  adoptedFrom.set(adopted, from);
}

/**
 * Whether `now` is `written`, or `written` with nothing since but layouts'
 * packing taken in: a file written from `written` holds every edit of `now`,
 * and the packing it lacks is packed again, the same, when it opens.
 */
export function onlyPackedSince(
  now: DiagramDocument | null,
  written: DiagramDocument | null
): boolean {
  if (now === written) return true;
  for (let at = now ? adoptedFrom.get(now) : undefined; at; at = adoptedFrom.get(at)) {
    if (at === written) return true;
  }
  return false;
}

/**
 * Let go of the project's diagram, for a replacement that brings its own (or
 * none). Spread it into the replacing `set`.
 */
export function discardDiagramState(): DiagramScopedState {
  return {
    diagram: null,
    diagramHistory: emptySnapshotHistory(),
    diagramLoadId: nextDiagramLoadId(),
    diagramReadOnly: false,
    diagramRaw: null,
    diagramOthers: [],
    diagramView: 'steps',
    diagramExtraStep: createStep(),
    diagramSelectedStepId: null,
    diagramSelectedStepIds: [],
    diagramSelectionAnchorId: null,
    diagramPagesPart: null,
    diagramDetail: null,
    diagramAnnotateTool: null,
    diagramPoseTurnModel: false,
    diagramPoseSimulatorTool: RESTING_SIMULATOR_TOOL,
    diagramSelectedAnnotationId: null,
    diagramSelectedPathNode: null,
    diagramPictureNotices: {},
    diagramCaptures: {},
    diagramPatternPicker: null,
    diagramRefreshAll: null,
    diagramReferencesBrowser: null,
    diagramFoldBrowser: null,
    diagramAnchorPick: null,
    diagramPaperFacesFetching: {},
    diagramPlacesSettled: null,
    diagramPasted: null,
    diagramPagesCamera: null,
  };
}

/** The diagram-scoped state as it stands, to put back with one `set`. */
export function pickDiagramState(state: WorkspaceState): DiagramScopedState {
  return pickScopedState(state, DIAGRAM_SCOPED_KEYS);
}

/**
 * The most bytes of picture and asset data the undo history may keep alive,
 * beyond the current diagram itself.
 *
 * Snapshots share structure, so an edit that only moves a step costs a few
 * small arrays. What costs memory is a *replaced* picture or asset: each
 * recapture leaves the old picture reachable from history. The count cap
 * alone (`MAX_SNAPSHOT_HISTORY`) would let a hundred recaptures of a large
 * picture pin hundreds of MB.
 */
export const DIAGRAM_HISTORY_MAX_BYTES = 64 * 1024 * 1024;

const heavyBytes = new WeakMap<object, number>();

/** The JSON size of one heavy object, measured once. */
function bytesOf(value: object): number {
  const cached = heavyBytes.get(value);
  if (cached !== undefined) return cached;
  const size = JSON.stringify(value)?.length ?? 0;
  heavyBytes.set(value, size);
  return size;
}

/**
 * The objects in a diagram that are worth counting: pictures, assets, and the
 * raw form of anything carried verbatim. Everything else is a few fields per
 * step and is covered by the count cap.
 */
function heavyParts(document: DiagramDocument | null): object[] {
  if (!document) return [];
  const parts: object[] = [];
  for (const step of stepsOf(document)) {
    // A newer build's step is written as it came, its picture inside it.
    if (step.unknown) {
      parts.push(step.unknown);
      continue;
    }
    const picture = step.picture as unknown;
    if (picture && typeof picture === 'object') parts.push(picture);
  }
  for (const asset of Object.values(document.assets)) parts.push(asset);
  return parts;
}

/**
 * About how many bytes of picture and asset data a diagram puts in the file,
 * for the save notice. Measured from the same cached sizes the history trim
 * uses, so saving again costs nothing for data that has not changed.
 */
export function diagramDataBytes(document: DiagramDocument | null): number {
  let total = 0;
  for (const part of heavyParts(document)) total += bytesOf(part);
  return total;
}

/**
 * Drop the oldest undo entries until the distinct heavy data they keep alive
 * fits {@link DIAGRAM_HISTORY_MAX_BYTES}. The current diagram is counted
 * first, so what it shares with history costs history nothing.
 */
export function trimDiagramHistory(
  history: DiagramHistory,
  current: DiagramDocument | null,
  maxBytes: number = DIAGRAM_HISTORY_MAX_BYTES
): DiagramHistory {
  const counted = new Set<object>(heavyParts(current));
  let total = 0;
  let keepFrom = 0;
  for (let index = history.past.length - 1; index >= 0; index--) {
    for (const part of heavyParts(history.past[index].snapshot)) {
      if (counted.has(part)) continue;
      counted.add(part);
      total += bytesOf(part);
    }
    if (total > maxBytes) {
      keepFrom = index + 1;
      break;
    }
  }
  return keepFrom === 0 ? history : { ...history, past: history.past.slice(keepFrom) };
}
