import {
  createStep,
  duplicateStep,
  setTitleBlockRoom,
  editStepAnnotations,
  keepStepAnnotations,
  insertPictureSteps,
  placeImportedSteps,
  pullReferencesSteps,
  insertSteps,
  insertionIndex,
  isLockedStep,
  moveStep,
  removeStepPicture,
  removeSteps,
  setDiagramStyle,
  setDiagramTitle,
  setHanStyle,
  setPageSetup,
  setTitleBlockContent,
  setTitleBlockPatternUpload,
  setTitleBlockShown,
  setStepBreakBefore,
  setStepLight,
  setReferencesSide,
  setStepPicture,
  setStepText,
  setLinkedPicture,
  setUploadPose,
  stepHasContent,
  stepHasPicture,
  stepIndex,
  withReferencedAssets,
  type DiagramDocument,
  stepById,
  createTurn,
  canBecomeTurn,
  setTurn,
  stepToTurn,
  isKnownAnnotation,
  isStep,
  stepNumber,
  turnById,
  type DiagramEntry,
  type DiagramPullAnchor,
  type PulledMarks,
  type SentDiagramEntry,
  setReferencesWay,
  makeCardMarksEditable,
} from '../../../diagram/document/diagramDocument';
import i18n from '../../../i18n';
import { newDiagram, titleBlockWords } from '../../../diagram/document/newDiagram';
import { trackDiagramFoldLinesEdited, trackDiagramImportedMarkEdited } from '../../../analytics';
import { EDIT_PATH } from '../../../diagram/annotate/annotateTools';
import { annotationEventKind } from '../../../diagram/annotate/annotationEventKind';
import { cardMarkEdits, foldLineEdits } from '../../../diagram/document/cardMarks';
import {
  copyFoldLineSwitches,
  setAllFoldLines,
  setFoldLines,
  turnOnWaitingSteps,
} from '../../../diagram/foldLines/foldLineSwitches';
import { foldLinesToAskAbout, settleFoldLines } from '../../../diagram/foldLines/settleFoldLines';
import { orderGestureBetween } from '../../../diagram/document/orderGesture';
import {
  copyStepLinks,
  settleStepLinks,
  withMarkLinks,
  withStepLinks,
} from '../../../diagram/stepLinks/stepLinks';
import { requestConfirmation } from '../../commandDialogStore';
import { useSettingsStore } from '../../settingsStore';
import {
  commitStepCapture,
  commitStepLayerOrder,
  runDiagramCapture,
  stopDiagramCapture,
} from '../diagramCapture';
import { runDiagramFoldCapture } from '../diagramFoldCapture';
import { landPatternStep } from '../diagramPatternStep';
import {
  diagramAddAnchor,
  discardDiagramState,
  noteAdoptedPacking,
  selectedDiagramAnnotation,
  trimDiagramHistory,
} from '../diagramState';
import { pathNodesOf } from '../../../diagram/annotate/annotationPath';
import { showsFrame } from '../../../diagram/zoom/zoomActions';
import { seedNewSteps, type SeededStep } from '../../../diagram/zoom/zoomFrames';
import { ZOOM_FRAME_ID } from '../../../diagram/zoom/zoomModel';
import {
  enlargeInStore,
  trackSeededSteps,
  unenlargeInStore,
  updateInStore,
  withPaperFaces,
} from '../diagramZoom';
import { storePaperFacesBackfill } from '../diagramPaperFaces';
import { lacksPaperFaces } from '../../../diagram/capture/stepPaperFaces';
import {
  resetStepPlace,
  resetStepPlaces,
  setStepNumberRule,
  setStepPlace,
} from '../../../diagram/document/stepPlace';
import {
  adoptPacking,
  followPageArrangements,
  repackPages,
} from '../../../diagram/pages/pageArrangements';
import { noteTitleBlockEdit } from '../../../diagram/pages/titleBlockEdits';
import { retainPageCounts, setPageSteps } from '../../../diagram/pages/pageCounts';
import { flushPlacementNudge } from '../../../diagram/pages/placementGestures';
import { cellSlots, settlePlaces } from '../../../diagram/pages/stepPlaces';
import { numbersStandApart } from '../../../diagram/pages/stepNumberDisplay';
import { RESTING_SIMULATOR_TOOL } from '../../../simulator/tools/catalog';
import {
  NO_LIST_SELECTION,
  extendListSelection,
  listSelectionOf,
  pressListEntry,
  pruneListSelection,
  sameIds,
  sameListSelection,
  selectAllEntries,
  selectEntries,
  singleListSelection,
  type ListSelection,
} from '../../../lib/listSelection';
import {
  duplicateSteps,
  moveSteps,
  moveStepsToNumber,
  nudgeSteps,
} from '../../../diagram/document/stepOrder';
import { createProjectDocumentHistory } from '../projectDocumentHistory';
import type { DiagramSlice, WorkspaceSliceCreator, WorkspaceState } from '../types';
import { settleStepSolutionCursor } from '../../../diagram/capture/stepSolutionCursor';

/**
 * The store subscription that keeps a constrained step's solutions cursor in
 * step, from the last store made: a store made again (tests, HMR) lets the old
 * one go rather than settle twice.
 */
let stopSettlingStepSolutionCursor: (() => void) | null = null;

/**
 * What is selected after a delete: the entry that took the first deleted one's
 * place, or the one before it at the end. With the detail open, which shows
 * steps only (D22), the nearest step: one that took the place, else one before.
 */
function deletedNeighbour(
  entries: readonly DiagramEntry[],
  firstIndex: number,
  detailOpen: boolean
): DiagramEntry | undefined {
  if (!detailOpen) return entries[Math.min(firstIndex, entries.length - 1)];
  return (
    entries.slice(firstIndex).find(isStep) ?? entries.slice(0, firstIndex).filter(isStep).at(-1)
  );
}

/** What to select: one entry alone, none for null, or a whole selection of several, made whole around its primary. */
function wholeSelection(chosen: string | null | ListSelection): ListSelection {
  return chosen === null || typeof chosen === 'string'
    ? singleListSelection(chosen)
    : listSelectionOf(chosen.primary, chosen.ids, chosen.anchor);
}

/**
 * What can be selected on a step in Annotate, by id: its annotations, in
 * their order, and an enlarged step's frame (`ZOOM_FRAME_ID`), which is
 * selected beside them (Revision 2).
 */
function selectableIds(document: DiagramDocument | null, stepId: string | null): string[] {
  if (!document || stepId === null) return [];
  const ids = (stepById(document, stepId)?.annotations ?? []).map(({ id }) => id);
  return showsFrame(document, stepId) ? [ZOOM_FRAME_ID, ...ids] : ids;
}

/** The marks several are selected of, by id, in the step's order: the ones this build reads, never the frame. */
function markIds(document: DiagramDocument | null, stepId: string | null): string[] {
  const step = document && stepId !== null ? stepById(document, stepId) : null;
  return step ? step.annotations.filter(isKnownAnnotation).map(({ id }) => id) : [];
}

/**
 * The Diagram workspace's document and view state.
 *
 * Every document edit goes through {@link commit} (the project-document kit's,
 * `projectDocumentHistory`): it creates the diagram on first use, records one
 * undo entry, and marks the project dirty — and does nothing at all for an
 * edit that changes nothing, so a no-op never costs an undo step. View state
 * (which view, which step is selected) is set directly: it is neither history
 * nor a reason to save.
 */
export const createDiagramSlice: WorkspaceSliceCreator<DiagramSlice> = (set, get, api) => {
  // A constrained step's solutions cursor (layer order H9) steps only the
  // record the step holds, and only while the step is in hand: an undo, an
  // Apply, a Show as, a Delete, another step selected or the diagram closing
  // lets it go, with its worker (`stepSolutionCursor.ts`). Nothing to do
  // while no cursor is kept.
  stopSettlingStepSolutionCursor?.();
  stopSettlingStepSolutionCursor = api.subscribe((state, previous) => {
    if (
      state.diagram === previous.diagram &&
      state.diagramLoadId === previous.diagramLoadId &&
      state.diagramSelectedStepId === previous.diagramSelectedStepId &&
      state.oristudioCpDocument === previous.oristudioCpDocument
    ) {
      return;
    }
    settleStepSolutionCursor(state);
  });

  /** The References browser's openings, counted: what a pull names its browser by. */
  let browserOpenings = 0;

  /** The edits and adoptions that sent frames moved by hand home, counted: `diagramPlacesSettled`'s nonce. */
  let placesSettled = 0;

  /**
   * The reflow notice for `added` frames sent home now, with the undo entry
   * they went home in, so what offers to undo it can tell it is still the
   * newest — none on a diagram opened with them (no entry). Frames a page's
   * packing sends home after the edit that re-packed it count with the
   * edit's own (`count`), as one notice for the edit.
   */
  const placesSettledNotice = (added: number, history = get().diagramHistory) => {
    const entry = history.past.at(-1) ?? null;
    const shown = get().diagramPlacesSettled;
    const count = entry !== null && shown?.entry === entry ? shown.count + added : added;
    return { count, added, nonce: (placesSettled += 1), entry };
  };

  /**
   * The anchor's pick mode put down (Revision 2) unless it is still for the
   * area or frame `annotationId` names, selected on its step open in Annotate:
   * once what armed it is not, it stays down, and does not come back when that
   * is selected again. What every change of the selection passes through.
   */
  const pickPutDown = (annotationId: string | null = null, detail = get().diagramDetail) => {
    const pick = get().diagramAnchorPick;
    const held =
      pick !== null &&
      pick.target === annotationId &&
      pick.stepId === get().diagramSelectedStepId &&
      detail === 'annotate';
    return pick === null || held ? {} : { diagramAnchorPick: null };
  };

  /**
   * The marks to select on the selected step, and what goes with them: one
   * alone, its own anchor — or none for null — or several
   * (`lib/listSelection.ts`). Edit Path shapes one arrow and a pick anchors
   * one area, so several put both down. `keepsLayers`: with none selected,
   * Layers stays in front all the same (`diagramKeepsLayers`). The one way
   * the selected marks are written.
   */
  const markSelection = (
    chosen: string | null | ListSelection,
    { keepsLayers = false }: { keepsLayers?: boolean } = {}
  ) => {
    const { ids, primary, anchor } = wholeSelection(chosen);
    const { diagramSelectedAnnotationIds: held, diagramAnnotateTool: tool } = get();
    const several = ids.length > 1;
    return {
      diagramSelectedAnnotationId: primary,
      // The same set keeps its array, so nothing that reads it sees a change.
      diagramSelectedAnnotationIds: sameIds(held, ids) ? held : ids,
      diagramAnnotationAnchorId: anchor,
      diagramKeepsLayers: keepsLayers && primary === null,
      ...(several && tool === EDIT_PATH ? { diagramAnnotateTool: null } : {}),
      ...pickPutDown(several ? null : primary),
    };
  };

  /** The selected marks as the store holds them, whole. */
  const marksNow = (): ListSelection => {
    const state = get();
    return listSelectionOf(
      state.diagramSelectedAnnotationId,
      state.diagramSelectedAnnotationIds,
      state.diagramAnnotationAnchorId
    );
  };

  /** `next` set where it selects other marks than the store does now, or lets Layers go or keeps it otherwise. */
  const changeMarks = (next: ListSelection, { keepsLayers = false } = {}) => {
    const now = marksNow();
    if (
      sameListSelection(next, now) &&
      sameIds(now.ids, get().diagramSelectedAnnotationIds) &&
      get().diagramKeepsLayers === (keepsLayers && next.primary === null)
    )
      return;
    set(markSelection(next, { keepsLayers }));
  };

  /**
   * What to set so the marks selected are those `document` still has on the
   * selected step: a primary that went gives its place to the last still
   * selected. Null where none went.
   */
  const marksStill = (document: DiagramDocument | null) => {
    const now = marksNow();
    const kept = pruneListSelection(now, selectableIds(document, get().diagramSelectedStepId));
    if (kept === now) return null;
    // Kept in front already, with none selected: nothing went from under it now.
    const keepsLayers = now.primary === null && get().diagramKeepsLayers;
    return markSelection(kept, { keepsLayers });
  };

  /**
   * The selection to set, and the detail with it: one step or turn alone, its
   * own anchor — or nothing for null — or a whole selection of several
   * (`lib/listSelection.ts`), made whole around its primary. A detail
   * is open on the selected step alone, so nothing selected, a turn or
   * several close it.
   */
  const selection = (chosen: string | null | ListSelection) => {
    const { ids, primary: stepId, anchor } = wholeSelection(chosen);
    const held = get().diagramSelectedStepIds;
    return {
      diagramSelectedStepId: stepId,
      // The same set keeps its array, so nothing that reads it sees a change.
      diagramSelectedStepIds: sameIds(held, ids) ? held : ids,
      diagramSelectionAnchorId: anchor,
      // An annotation is selected on its step: another step, or none, selects none.
      ...(stepId !== get().diagramSelectedStepId
        ? { ...markSelection(null), diagramPagesPart: null }
        : {}),
      // A detail is open on the selected step, and a picker chooses for one:
      // nothing selected — or a turn, which has no detail (D22), or several —
      // closes the detail, and another step the picker.
      ...(stepId === null || isTurnId(stepId) || ids.length > 1 ? { diagramDetail: null } : {}),
      ...(get().diagramPatternPicker !== stepId ? { diagramPatternPicker: null } : {}),
    };
  };

  /** The selection as the store holds it, whole. */
  const selectedNow = (): ListSelection => {
    const state = get();
    return listSelectionOf(
      state.diagramSelectedStepId,
      state.diagramSelectedStepIds,
      state.diagramSelectionAnchorId
    );
  };

  /** Every step's and turn's id, in the diagram's order: what a selection is made of. */
  const entryIds = (document: DiagramDocument | null): string[] =>
    document ? document.steps.map((entry) => entry.id) : [];

  /** `next` set where it selects otherwise than the store does now. */
  const changeSelection = (next: ListSelection) => {
    const now = selectedNow();
    if (sameListSelection(next, now) && sameIds(now.ids, get().diagramSelectedStepIds)) return;
    set(selection(next));
  };

  /**
   * Several selected collapsed to the primary, for a view that shows one —
   * the detail, Annotate, Pose, the Pages view; nothing where one or none is.
   */
  const collapsed = () => {
    const { ids, primary } = selectedNow();
    return ids.length > 1 ? selection(primary) : {};
  };

  /** Whether an id names a turn in the diagram as it is now. */
  const isTurnId = (id: string): boolean => {
    const diagram = get().diagram;
    return diagram !== null && turnById(diagram, id) !== null;
  };

  /**
   * The selection kept to the steps and turns `document` holds: a primary
   * that went gives its place to the last still selected (`pruneListSelection`).
   */
  const reconciledSelection = (document: DiagramDocument | null): ListSelection =>
    document ? pruneListSelection(selectedNow(), entryIds(document)) : NO_LIST_SELECTION;

  /** Whether steps added to `document` have their fold lines drawn: its own switch says, else the app's setting; null while neither does. */
  const newStepsTakeFoldLines = (document: DiagramDocument | null): boolean | null =>
    document?.foldLines?.on ?? useSettingsStore.getState().diagramAutoFoldLines;

  /** The same for the steps of the import landing now; null while none lands. */
  let importedTakeFoldLines: boolean | null = null;

  /** The diagram's commit, sessions, undo and install: the project-document kit, with the Diagram's own steps. */
  const documentHistory = createProjectDocumentHistory<
    WorkspaceState,
    DiagramDocument | null,
    DiagramDocument
  >({
    get,
    set,
    keys: {
      document: 'diagram',
      history: 'diagramHistory',
      readOnly: 'diagramReadOnly',
      loadId: 'diagramLoadId',
    },
    base: (stored) => stored ?? newDiagram(),
    discard: discardDiagramState,
    // A keyboard nudge on the Pages view still in its pause lands first, in an
    // undo step of its own, so an edit comes after it as the screen showed
    // them, and an undo takes it back as it would one committed.
    flush: flushPlacementNudge,
    beforeCommit: (base, edited, before) => {
      // A page with its own count gains the steps the edit put on it and loses
      // those it took away, so later pages stay where they were
      // (`diagram-flow-pages.md`): one rule, here, whatever the edit was.
      const counted = retainPageCounts(base, edited);
      // Each flow page's arrangement follows its page, in the same undo step
      // (`diagram-flow-packing.md`): one the page no longer holds is kept for
      // where its steps were until the layout packs the page afresh, and one no
      // page keeps goes, so the file never carries it.
      const followed = followPageArrangements(base, counted);
      // A frame moved by hand whose step the edit took out of its cell — in the
      // flow, off its page — goes home, in this edit's undo step (Decision 1A;
      // a flow step's band and place along it are judged as its page's packing
      // is adopted, Zach 2026-10-15): one rule, here, whatever the edit was, so
      // no verb can forget it.
      const { document: settled, settled: count } = settlePlaces(base, followed);
      // The fold lines the app draws follow the steps they are drawn for, in the
      // same undo step (`diagram-fold-lines-between-steps.md`): one rule, here,
      // whatever the edit was. While its author has not said whether they want
      // any, the edit lands without, and the first it would draw is asked about.
      const turnsOn = importedTakeFoldLines ?? newStepsTakeFoldLines(settled);
      const lined = settleFoldLines(base, settled, turnsOn);
      const { diagramFoldLineQuestion: asked } = get();
      const asks = turnsOn === null && !useSettingsStore.getState().diagramAutoFoldLinesPutOff;
      const askAbout = asks ? foldLinesToAskAbout(base, lined, asked) : asked;
      // The step numbers linked in the diagram's words follow their steps, in the same undo step
      // (`diagram-linked-step-numbers.md`): one rule, here, whatever the edit was.
      const numbered = settleStepLinks(base, lined, orderGestureBetween(base, edited));
      // An asset nothing refers to any more goes as the edit lands. Each undo
      // snapshot keeps its own assets table, so undo still has the picture a
      // replace took away; and with the current diagram no longer holding it,
      // the history byte cap (`trimDiagramHistory`) sees what only history keeps.
      const next = withReferencedAssets(numbered);
      // Where the edit changed the title block's words, the next layout measures the room they need (Zach, 2026-10-15).
      noteTitleBlockEdit(before, next);
      return {
        document: next,
        alongside: (history) => ({
          ...(count > 0 ? { diagramPlacesSettled: placesSettledNotice(count, history) } : {}),
          ...(askAbout === asked ? {} : { diagramFoldLineQuestion: askAbout }),
          // A fold line drawn again is another mark: one selected goes with it.
          ...(lined === settled ? null : marksStill(next)),
        }),
      };
    },
    trim: trimDiagramHistory,
    // An undo or a redo keeps the selected steps that are in what it restores, the primary
    // passing to the last of them when it is not.
    reconcile: (restored) => selection(reconciledSelection(restored)),
  });
  const { commit, session: sessionFor } = documentHistory;

  /** A number before its caption or hidden is no part to select (`stepNumberDisplay.ts`): its step stays selected, whole. */
  const letGoOfUnshownNumber = () => {
    const { diagram, diagramPagesPart } = get();
    if (diagramPagesPart === 'number' && diagram && !numbersStandApart(diagram.page))
      set({ diagramPagesPart: 'frame' });
  };

  /**
   * The selected annotations kept to those still on the selected step, after
   * an undo, a redo or an edit that may have taken some away.
   */
  const keepSelectable = () => {
    const kept = marksStill(get().diagram);
    if (kept) set(kept);
  };

  /**
   * The marks selected once an edit of them has landed as `document`: those it
   * asks for (`select`), else the ones selected already, kept to what is left.
   * When every one of those went with it, Layers stays in front of the rest,
   * and through the edits after, while none is selected (`diagramKeepsLayers`).
   */
  const marksAfterEdit = (
    document: DiagramDocument,
    select: string | null | readonly string[] | undefined
  ) => {
    const before = marksNow();
    const selectable = selectableIds(document, get().diagramSelectedStepId);
    const asked =
      select === undefined
        ? before
        : select === null || typeof select === 'string'
          ? singleListSelection(select)
          : selectEntries(selectable, select, select[0]);
    const gone = before.ids.length > 0 && !before.ids.some((id) => selectable.includes(id));
    return markSelection(pruneListSelection(asked, selectable), {
      keepsLayers: gone || get().diagramKeepsLayers,
    });
  };

  const travel = (direction: 'undo' | 'redo'): boolean => {
    if (!documentHistory.travel(direction)) return false;
    // The selected annotations, while they are still on the selected step.
    keepSelectable();
    // The selected Number part, while the numbers still stand apart.
    letGoOfUnshownNumber();
    return true;
  };

  const addAt = (
    index: (document: DiagramDocument) => number,
    entry: DiagramEntry = createStep(),
    label = 'Add step'
  ): string | null => {
    // An empty step added after an enlarged step starts enlarged (Revision 2, Z2), captured as it is made;
    // its first picture keeps the frame only if it shows the run's picture type (`landSeededFrame`).
    let seeded: SeededStep[] = [];
    const next = commit(label, (document) => {
      const inserted = insertSteps(document, [entry], index(document));
      const seeding = seedNewSteps(inserted, [entry.id], inserted.assets);
      seeded = seeding.seeded;
      return seeding.document;
    });
    if (!next) return null;
    // Empty, it places its frame on a first picture that keeps it, which counts it.
    trackSeededSteps(next, seeded);
    set(selection(entry.id));
    return entry.id;
  };

  /**
   * Steps pulled where `anchor` says — References cards or Fold steps, and
   * the turns between them — as one undo step through {@link commit}, so the
   * pages' counts, arrangements and hand-moved places follow them as they do
   * any edit; the last selected and either browser closed. Null when nothing
   * was added. A pull never continues an enlarged run: the steps it makes,
   * and an empty one it fills, start whole (review fix 3).
   */
  const pull = (
    sent: readonly SentDiagramEntry[],
    anchor: DiagramPullAnchor,
    label: string
  ): ({ stepIds: string[]; turnIds: string[] } & PulledMarks) | null => {
    let pulled: { stepIds: string[]; turnIds: string[] } & PulledMarks = {
      stepIds: [],
      turnIds: [],
      baked: [],
      replaced: 0,
    };
    const next = commit(label, (document) => {
      const { document: pulledInto, ...ids } = pullReferencesSteps(document, sent, anchor);
      pulled = ids;
      return pulledInto;
    });
    const last = pulled.stepIds.at(-1) ?? pulled.turnIds.at(-1);
    if (!next || last === undefined) return null;
    set({ ...selection(last), diagramReferencesBrowser: null, diagramFoldBrowser: null });
    return pulled;
  };

  /**
   * Where an add beside an entry lands, or where an add lands at all: after
   * the selection — the last of several (D7) — or at the end.
   */
  const besideOrSelection =
    (at?: { stepId: string; where: 'before' | 'after' }) => (document: DiagramDocument) => {
      if (!at) return insertionIndex(document, diagramAddAnchor(get()).stepId);
      const index = stepIndex(document, at.stepId);
      if (index < 0) return document.steps.length;
      return at.where === 'before' ? index : index + 1;
    };

  /**
   * An order edit of the steps and turns `stepIds` names, as one undo step,
   * and those entries selected after it, in their new order: the primary and
   * the anchor kept where they are among them, so a move keeps in hand what
   * it moved. Whether anything moved.
   */
  const moveSelected = (
    stepIds: readonly string[],
    edit: (document: DiagramDocument) => DiagramDocument
  ): boolean => {
    const next = commit(stepIds.length === 1 ? 'Move step' : 'Move steps', edit);
    if (!next) return false;
    const moved = new Set(stepIds);
    const ids = entryIds(next).filter((id) => moved.has(id));
    const { primary, anchor } = selectedNow();
    changeSelection({
      ids,
      primary: primary !== null && moved.has(primary) ? primary : (ids.at(-1) ?? null),
      anchor: anchor !== null && moved.has(anchor) ? anchor : (ids[0] ?? null),
    });
    return true;
  };

  const paperFacesBackfill = storePaperFacesBackfill({ get, set });

  return {
    ...discardDiagramState(),

    installDiagram: (read, others = []) =>
      documentHistory.install({
        diagram: read?.document ?? null,
        diagramReadOnly: read?.readOnly ?? false,
        diagramRaw: read?.readOnly ? read.raw : null,
        diagramOthers: others,
      }),

    addDiagramStep: () => addAt(besideOrSelection()),

    insertDiagramStep: (stepId, where) => addAt(besideOrSelection({ stepId, where })),

    insertDiagramTurn: (kind, at) => addAt(besideOrSelection(at), createTurn(kind), 'Add turn'),

    setDiagramTurn: (turnId, kind) =>
      commit('Change turn', (document) => setTurn(document, turnId, kind)) !== null,

    makeDiagramStepTurn: (stepId, kind) => {
      let turnId: string | null = null;
      const next = commit('Make turn', (document) => {
        const made = stepToTurn(document, stepId, kind);
        turnId = made?.turnId ?? null;
        return made?.document ?? document;
      });
      if (!next || turnId === null) return null;
      set(selection(turnId));
      return turnId;
    },

    confirmMakeDiagramStepTurn: async (stepId, kind) => {
      const { diagram, diagramReadOnly, diagramLoadId } = get();
      const step = diagram && !diagramReadOnly ? stepById(diagram, stepId) : null;
      if (!diagram || !step || !canBecomeTurn(step)) return null;
      if (stepHasContent(step)) {
        const t = i18n.t;
        const number = stepNumber(diagram, stepId);
        const confirmed = await requestConfirmation({
          title:
            kind.kind === 'turn-over'
              ? t('dialogs:diagram.makeTurnOverTitle', 'Make step {{number}} a turn-over?', {
                  number,
                })
              : t('dialogs:diagram.makeRotateTitle', 'Make step {{number}} a rotation?', {
                  number,
                }),
          message: t(
            'dialogs:diagram.makeTurnMessage',
            'A turn has no instruction or marks, so the step’s go with it. You can undo this.'
          ),
          confirmLabel: t('dialogs:diagram.makeTurnConfirm', 'Make Turn'),
          cancelLabel: t('dialogs:common.cancel', 'Cancel'),
        });
        // The question can stay up while a file is opened over it.
        if (!confirmed || get().diagramLoadId !== diagramLoadId) return null;
      }
      return get().makeDiagramStepTurn(stepId, kind);
    },

    deleteDiagramSteps: (stepIds) => {
      const before = get().diagram;
      if (!before || stepIds.length === 0) return false;
      const removing = new Set(stepIds);
      const firstIndex = before.steps.findIndex((step) => removing.has(step.id));
      const next = commit(stepIds.length === 1 ? 'Delete step' : 'Delete steps', (document) =>
        removeSteps(document, stepIds)
      );
      if (!next) return false;
      const selected = get().diagramSelectedStepId;
      if (selected === null || removing.has(selected)) {
        set(
          selection(
            deletedNeighbour(next.steps, firstIndex, get().diagramDetail !== null)?.id ?? null
          )
        );
      } else {
        // The primary stays: of the others selected, those deleted go.
        changeSelection(reconciledSelection(next));
      }
      return true;
    },

    confirmDeleteDiagramSteps: async (stepIds) => {
      const { diagram, diagramReadOnly, diagramLoadId } = get();
      if (!diagram || diagramReadOnly) return false;
      const removing = new Set(stepIds);
      const entries = diagram.steps.filter((entry) => removing.has(entry.id));
      if (entries.length === 0) return false;
      // A turn holds no work, and goes without asking (D22): the question counts steps.
      const steps = entries.filter(isStep);
      if (steps.some(stepHasContent)) {
        const t = i18n.t;
        const one = steps.length === 1;
        const confirmed = await requestConfirmation({
          title: one
            ? t('dialogs:diagram.deleteStepTitle', 'Delete step {{number}}?', {
                number: stepNumber(diagram, steps[0]!.id),
              })
            : t('dialogs:diagram.deleteStepsTitle', 'Delete {{total}} steps?', {
                total: steps.length,
              }),
          message: one
            ? t(
                'dialogs:diagram.deleteStepMessage',
                'Its picture and instruction go with it. You can undo this.'
              )
            : t(
                'dialogs:diagram.deleteStepsMessage',
                'Their pictures and instructions go with them. You can undo this.'
              ),
          confirmLabel: t('dialogs:diagram.deleteStepConfirm', 'Delete'),
          cancelLabel: t('dialogs:common.cancel', 'Cancel'),
          tone: 'danger',
        });
        // The question can stay up while a file is opened over it.
        if (!confirmed || get().diagramLoadId !== diagramLoadId) return false;
      }
      return get().deleteDiagramSteps(entries.map((entry) => entry.id));
    },

    moveDiagramStep: (stepId, toIndex) =>
      commit('Move step', (document) => moveStep(document, stepId, toIndex)) !== null,

    moveDiagramSteps: (stepIds, beforeId) =>
      moveSelected(stepIds, (document) => moveSteps(document, stepIds, beforeId)),

    nudgeDiagramSteps: (stepIds, direction) =>
      moveSelected(stepIds, (document) => nudgeSteps(document, stepIds, direction)),

    moveDiagramStepsToNumber: (stepIds, number) =>
      moveSelected(stepIds, (document) => moveStepsToNumber(document, stepIds, number)),

    duplicateDiagramSteps: (stepIds) => {
      let copies: { originals: string[]; copyIds: string[] } | null = null;
      const next = commit(
        stepIds.length === 1 ? 'Duplicate step' : 'Duplicate steps',
        (document) => {
          const result = duplicateSteps(document, stepIds);
          if (!result) return document;
          copies = { originals: result.originalIds, copyIds: result.copyIds };
          const pairs = result.copyIds.map(
            (copyId, index) => [copyId, result.originalIds[index]!] as const
          );
          return copyStepLinks(copyFoldLineSwitches(result.document, pairs), pairs);
        }
      );
      const made = copies as { originals: string[]; copyIds: string[] } | null;
      if (!next || !made) return null;
      // The copies are selected: the primary's copy the primary, the anchor's the anchor.
      const { originals, copyIds } = made;
      const copyOf = (id: string | null) =>
        id === null ? undefined : copyIds[originals.indexOf(id)];
      const now = selectedNow();
      set(
        selection({
          ids: copyIds,
          primary: copyOf(now.primary) ?? copyIds.at(-1)!,
          anchor: copyOf(now.anchor) ?? copyIds[0]!,
        })
      );
      return copyIds;
    },

    duplicateDiagramStep: (stepId) => {
      let copyId: string | null = null;
      const next = commit('Duplicate step', (document) => {
        const result = duplicateStep(document, stepId);
        if (!result) return document;
        copyId = result.stepId;
        const pairs = [[copyId, stepId]] as const;
        return copyStepLinks(copyFoldLineSwitches(result.document, pairs), pairs);
      });
      if (!next || copyId === null) return null;
      set(selection(copyId));
      return copyId;
    },

    setDiagramStepText: (stepId, text, { loadId, session, links } = {}) => {
      if (loadId !== undefined && loadId !== get().diagramLoadId) return false;
      const { extend, remember } = sessionFor(`text:${stepId}`, session);
      const next = commit(
        'Edit instruction',
        (document) => {
          const written = setStepText(document, stepId, text);
          // Typing can land once its step is gone.
          return links && stepById(written, stepId)
            ? withStepLinks(written, stepId, { text, links })
            : written;
        },
        extend
      );
      if (!next) return false;
      remember();
      return true;
    },

    editDiagramAnnotations: (
      stepId,
      label,
      edit,
      { select, selectPathNode, session, loadId, links } = {}
    ) => {
      if (loadId !== undefined && loadId !== get().diagramLoadId) return false;
      const { extend, remember } = sessionFor(`annotations:${stepId}`, session);
      const was = get().diagram ? stepById(get().diagram!, stepId) : null;
      const next = commit(
        label,
        (document) => {
          const edited = editStepAnnotations(document, stepId, edit);
          return links ? withMarkLinks(edited, stepId, links) : edited;
        },
        extend,
        (document) => marksAfterEdit(document, select)
      );
      if (!next) return false;
      remember();
      // A mark the step's References card brought, edited for the first time or taken away (17d).
      const now = stepById(next, stepId);
      if (was && now) {
        for (const { annotation, edit: how } of cardMarkEdits(was, now)) {
          trackDiagramImportedMarkEdited(annotationEventKind(annotation), how);
        }
        // A fold line the app drew made the author's, or deleted: whether what is drawn is what they want.
        const lines = foldLineEdits(was, now);
        for (const how of ['changed', 'deleted'] as const) {
          const count = lines.filter(({ edit: made }) => made === how).length;
          if (count > 0) trackDiagramFoldLinesEdited(how, count);
        }
      }
      if (selectPathNode !== undefined) get().selectDiagramPathNode(selectPathNode);
      return true;
    },

    keepDiagramAnnotations: (stepId) =>
      commit('Keep annotations', (document) => keepStepAnnotations(document, stepId)) !== null,

    setDiagramFoldLines: (stepIds, on) =>
      commit(on ? 'Add fold lines' : 'Remove fold lines', (document) =>
        setFoldLines(document, stepIds, on)
      ) !== null,

    setDiagramAllFoldLines: (on) =>
      commit(on ? 'Turn on automatic fold lines' : 'Turn off automatic fold lines', (document) =>
        setAllFoldLines(document, on)
      ) !== null,

    drawWaitingDiagramFoldLines: () => commit('Add fold lines', turnOnWaitingSteps) !== null,

    closeDiagramFoldLineQuestion: () => {
      if (get().diagramFoldLineQuestion !== null) set({ diagramFoldLineQuestion: null });
    },

    setDiagramAnnotateTool: (tool) => {
      if (tool === get().diagramAnnotateTool) return;
      // Edit Path shapes one arrow: taken up, it keeps the last mark pressed of several.
      const { ids, primary } = marksNow();
      const collapsing = tool === EDIT_PATH && ids.length > 1;
      set({ ...(collapsing ? markSelection(primary) : {}), diagramAnnotateTool: tool });
    },

    setDiagramPoseTurnModel: (on) => {
      if (on !== get().diagramPoseTurnModel) set({ diagramPoseTurnModel: on });
    },

    setDiagramPoseSimulatorTool: (id) => {
      if (id !== get().diagramPoseSimulatorTool) set({ diagramPoseSimulatorTool: id });
    },

    selectDiagramPathNode: (node) => {
      const annotation = node === null ? null : selectedDiagramAnnotation(get());
      const nodes = annotation ? pathNodesOf(annotation) : null;
      const next =
        annotation && nodes && node !== null && node >= 0 && node < nodes.length
          ? { annotationId: annotation.id, node, nodes: nodes.length }
          : null;
      const current = get().diagramSelectedPathNode;
      const same =
        current === next ||
        (current !== null &&
          next !== null &&
          current.annotationId === next.annotationId &&
          current.node === next.node &&
          current.nodes === next.nodes);
      if (!same) set({ diagramSelectedPathNode: next });
    },

    selectDiagramAnnotation: (annotationId) => {
      const { diagram, diagramSelectedStepId } = get();
      const selectable =
        annotationId !== null &&
        selectableIds(diagram, diagramSelectedStepId).includes(annotationId);
      changeMarks(singleListSelection(selectable ? annotationId : null));
    },

    toggleDiagramAnnotation: (annotationId) => {
      // The frame is selected alone, whatever is held.
      if (annotationId === ZOOM_FRAME_ID) return get().selectDiagramAnnotation(annotationId);
      const { diagram, diagramSelectedStepId } = get();
      const order = markIds(diagram, diagramSelectedStepId);
      changeMarks(pressListEntry(marksNow(), order, annotationId, { toggle: true, range: false }));
    },

    pressDiagramLayer: (annotationId, press) => {
      const { diagram, diagramSelectedStepId } = get();
      const now = marksNow();
      const alone = now.ids.length === 1 && now.primary === annotationId;
      const plain = annotationId === ZOOM_FRAME_ID || (!press.toggle && !press.range);
      if (plain && alone) return changeMarks(NO_LIST_SELECTION, { keepsLayers: true });
      if (plain) return get().selectDiagramAnnotation(annotationId);
      const order = markIds(diagram, diagramSelectedStepId);
      changeMarks(pressListEntry(now, order, annotationId, press), { keepsLayers: true });
    },

    selectDiagramAnnotations: (annotationIds) => {
      const { diagram, diagramSelectedStepId } = get();
      changeMarks(selectEntries(markIds(diagram, diagramSelectedStepId), annotationIds));
    },

    selectAllDiagramAnnotations: () => {
      const { diagram, diagramSelectedStepId } = get();
      const order = markIds(diagram, diagramSelectedStepId);
      if (order.length === 0) return;
      changeMarks(selectAllEntries(marksNow(), order));
      if (get().diagramAnnotateTool !== EDIT_PATH) get().setDiagramAnnotateTool(null);
    },

    addDiagramPictures: (assets, { loadId, anchor } = {}) => {
      if (assets.length === 0) return null;
      if (loadId !== undefined && loadId !== get().diagramLoadId) return null;
      const { stepId: selected, fills } = anchor ?? diagramAddAnchor(get());
      const current = get().diagram;
      const target =
        current && fills && selected !== null ? stepById(current, selected) : undefined;
      // One picture onto a selected step that has none fills it (D2), and starts it whole (`setStepPicture`).
      if (assets.length === 1 && target && !isLockedStep(target) && !stepHasPicture(target)) {
        const filled = commit('Add picture', (document) =>
          setStepPicture(document, target.id, assets[0])
        );
        return filled ? { stepIds: [target.id], filled: true } : null;
      }
      let stepIds: string[] = [];
      // An upload never continues an enlarged run: new steps start whole (review fix 3, amending Z2).
      const next = commit(assets.length === 1 ? 'Add picture' : 'Add pictures', (document) => {
        const result = insertPictureSteps(document, assets, insertionIndex(document, selected));
        stepIds = result.stepIds;
        return result.document;
      });
      if (!next) return null;
      // The last of them, so the next add goes on after the batch.
      set(selection(stepIds[stepIds.length - 1]));
      return { stepIds, filled: false };
    },

    setDiagramStepPicture: (stepId, asset, { loadId } = {}) => {
      if (loadId !== undefined && loadId !== get().diagramLoadId) return false;
      return (
        commit('Replace picture', (document) => setStepPicture(document, stepId, asset)) !== null
      );
    },

    removeDiagramStepPicture: (stepId) =>
      commit('Remove picture', (document) => removeStepPicture(document, stepId)) !== null,

    noteDiagramPictureChanges: (assetId, notices) => {
      const current = get().diagramPictureNotices;
      if (notices.length === 0 && !(assetId in current)) return;
      const next = { ...current };
      if (notices.length === 0) delete next[assetId];
      else next[assetId] = notices;
      set({ diagramPictureNotices: next });
    },

    setDiagramTitle: (title, { loadId, session } = {}) => {
      if (loadId !== undefined && loadId !== get().diagramLoadId) return false;
      const { extend, remember } = sessionFor('title', session);
      const next = commit('Rename diagram', (document) => setDiagramTitle(document, title), extend);
      if (!next) return false;
      remember();
      return true;
    },

    setDiagramPage: (patch, { session } = {}) => {
      const { extend, remember } = sessionFor('page', session);
      const next = commit('Change page setup', (document) => setPageSetup(document, patch), extend);
      if (!next) return false;
      remember();
      return true;
    },

    setDiagramStepNumbers: (numbers, offsets) => {
      const next = commit('Place step numbers', (document) =>
        setStepNumberRule(document, numbers, offsets)
      );
      if (!next) return false;
      letGoOfUnshownNumber();
      return true;
    },

    setDiagramTitleBlockShown: (enabled) =>
      commit(enabled ? 'Show title block' : 'Hide title block', (document) =>
        setTitleBlockShown(document, enabled, titleBlockWords())
      ) !== null,

    setDiagramTitleBlockContent: (patch, { loadId, session } = {}) => {
      if (loadId !== undefined && loadId !== get().diagramLoadId) return false;
      const { extend, remember } = sessionFor('title-block', session);
      const next = commit(
        'Change title block',
        (document) => setTitleBlockContent(document, patch),
        extend
      );
      if (!next) return false;
      remember();
      return true;
    },

    setDiagramTitleBlockPatternUpload: (asset, { loadId } = {}) => {
      if (loadId !== undefined && loadId !== get().diagramLoadId) return false;
      return (
        commit('Change title block', (document) => setTitleBlockPatternUpload(document, asset)) !==
        null
      );
    },

    setDiagramStepBreakBefore: (stepId, breakBefore) =>
      commit(breakBefore ? 'Start a new page' : 'Continue the page', (document) =>
        setStepBreakBefore(document, stepId, breakBefore)
      ) !== null,

    setDiagramStepLight: (stepId, light) =>
      commit('Change light', (document) => setStepLight(document, stepId, light)) !== null,

    setDiagramPageSteps: (pageIndex, count) =>
      commit(count === null ? 'Fill page by default' : 'Set steps on page', (document) =>
        setPageSteps(document, pageIndex, count)
      ) !== null,

    setDiagramStyle: (style) =>
      commit('Change diagram style', (document) => setDiagramStyle(document, style)) !== null,

    setDiagramHanStyle: (hanStyle) =>
      commit('Change Han characters', (document) => setHanStyle(document, hanStyle)) !== null,

    selectDiagramPagesPart: (part) => {
      const state = get();
      if (
        part !== null &&
        (!state.diagram ||
          state.diagramReadOnly ||
          !state.diagramSelectedStepId ||
          !stepById(state.diagram, state.diagramSelectedStepId))
      )
        return;
      set({
        diagramPagesPart: part,
        // The Pages view shows one step selected: several collapse to the primary.
        ...(part ? { diagramView: 'pages', diagramDetail: null, ...collapsed() } : {}),
      });
    },
    selectDiagramStep: (stepId) => {
      const diagram = get().diagram;
      const next = stepId !== null && diagram && stepIndex(diagram, stepId) >= 0 ? stepId : null;
      changeSelection(singleListSelection(next));
    },

    pressDiagramStep: (stepId, press) =>
      changeSelection(pressListEntry(selectedNow(), entryIds(get().diagram), stepId, press)),

    extendDiagramSelection: (direction, from = null) =>
      changeSelection(extendListSelection(selectedNow(), entryIds(get().diagram), direction, from)),

    selectAllDiagramSteps: () =>
      changeSelection(selectAllEntries(selectedNow(), entryIds(get().diagram))),

    clearDiagramSelection: () => changeSelection(NO_LIST_SELECTION),

    openDiagramPatternPicker: (stepId) => {
      const { diagram, diagramReadOnly } = get();
      const step = diagram ? stepById(diagram, stepId) : null;
      if (!step || diagramReadOnly || isLockedStep(step)) return false;
      set({ ...selection(stepId), diagramPatternPicker: stepId });
      return true;
    },

    closeDiagramPatternPicker: () => {
      if (get().diagramPatternPicker !== null) set({ diagramPatternPicker: null });
    },

    setDiagramReferencesWay: (stepId, way) =>
      commit('Choose way', (document) => setReferencesWay(document, stepId, way)) !== null,

    makeDiagramStepMarksEditable: (stepId, lifted, { loadId } = {}) => {
      if (loadId !== undefined && loadId !== get().diagramLoadId) return false;
      return (
        commit('Make marks editable', (document) =>
          makeCardMarksEditable(document, stepId, lifted)
        ) !== null
      );
    },

    setDiagramReferencesSide: (stepId, mirrored) =>
      commit('Adjust pose', (document) => setReferencesSide(document, stepId, mirrored)) !== null,

    openDiagramReferencesBrowser: (anchor, options = {}) => {
      const { diagram, diagramReadOnly } = get();
      if (diagramReadOnly) return false;
      set({
        // The step it was opened for is the one the Step pane shows meanwhile.
        ...(anchor.kind !== 'end' && diagram && stepIndex(diagram, anchor.stepId) >= 0
          ? selection(anchor.stepId)
          : {}),
        diagramReferencesBrowser: {
          mode: 'sequence',
          pattern: null,
          shown: null,
          ...options,
          anchor,
          opening: (browserOpenings += 1),
        },
        // A modal over the Diagram: a step's detail stays open behind it; the
        // pattern picker, the other way to give a step its picture, closes,
        // and so does the Fold browser: one browser at a time.
        diagramPatternPicker: null,
        diagramFoldBrowser: null,
      });
      return true;
    },

    setDiagramReferencesBrowser: (patch) => {
      const open = get().diagramReferencesBrowser;
      if (open) set({ diagramReferencesBrowser: { ...open, ...patch } });
    },

    closeDiagramReferencesBrowser: () => {
      if (get().diagramReferencesBrowser !== null) set({ diagramReferencesBrowser: null });
    },

    pullReferencesDiagramSteps: (sent, anchor, { loadId, label, opening }) => {
      if (loadId !== get().diagramLoadId || sent.length === 0) return null;
      // Pressed in a browser that has closed since: it adds nothing, and closes nothing.
      if (opening !== undefined && get().diagramReferencesBrowser?.opening !== opening) return null;
      return pull(sent, anchor, label);
    },

    openDiagramFoldBrowser: (anchor) => {
      const { diagram, diagramReadOnly } = get();
      if (diagramReadOnly) return false;
      set({
        ...(anchor.kind !== 'end' && diagram && stepIndex(diagram, anchor.stepId) >= 0
          ? selection(anchor.stepId)
          : {}),
        diagramFoldBrowser: { anchor, opening: (browserOpenings += 1) },
        // One browser at a time, and the pattern picker closes, as for References.
        diagramReferencesBrowser: null,
        diagramPatternPicker: null,
      });
      return true;
    },

    closeDiagramFoldBrowser: () => {
      if (get().diagramFoldBrowser !== null) set({ diagramFoldBrowser: null });
    },

    pullFoldDiagramSteps: (sent, anchor, { loadId, label, opening }) => {
      if (loadId !== get().diagramLoadId || sent.length === 0) return null;
      if (opening !== undefined && get().diagramFoldBrowser?.opening !== opening) return null;
      return pull(sent, anchor, label);
    },

    openDiagramStep: (stepId, mode = 'pose') => {
      const diagram = get().diagram;
      // A turn has no picture to pose or annotate (D22).
      if (!diagram || !stepById(diagram, stepId)) return false;
      // A step opened from the list starts with Select in hand, Turn Model
      // off and the simulator's Orbit; switching between Pose and Annotate
      // keeps all three, as walking the steps does.
      const opening = get().diagramDetail === null;
      set({
        ...pickPutDown(get().diagramSelectedAnnotationId, mode),
        ...selection(stepId),
        diagramKeepsLayers: false,
        diagramDetail: mode,
        diagramReferencesBrowser: null,
        diagramFoldBrowser: null,
        ...(opening
          ? {
              diagramAnnotateTool: null,
              diagramPoseTurnModel: false,
              diagramPoseSimulatorTool: RESTING_SIMULATOR_TOOL,
            }
          : {}),
      });
      return true;
    },

    closeDiagramStep: () => {
      if (get().diagramDetail !== null) set({ diagramDetail: null, ...markSelection(null) });
    },

    setDiagramStepPose: (stepId, pose) =>
      commit('Change pose', (document) => setUploadPose(document, stepId, pose)) !== null,

    setDiagramView: (view) => {
      // The Pages view shows one step selected: several collapse to the primary.
      if (view !== get().diagramView)
        set({ diagramView: view, ...(view === 'pages' ? collapsed() : {}) });
    },

    keepDiagramPagesCamera: (camera) => set({ diagramPagesCamera: camera }),

    captureDiagramStep: (stepId, request) =>
      runDiagramCapture({ get, set, subscribe: api.subscribe }, commit, stepId, request),

    captureDiagramFoldStep: (stepId, request) =>
      runDiagramFoldCapture({ get, set }, commit, stepId, request),

    stopDiagramCapture: (stepId) => stopDiagramCapture({ get, set }, stepId),

    commitDiagramCapture: (start, captured, label) =>
      commitStepCapture({ get, set }, commit, start, captured, label),

    commitDiagramLayerOrder: (start, layerOrder, label) =>
      commitStepLayerOrder({ get, set }, commit, start, layerOrder, label),

    setDiagramStepPictures: (links, label) =>
      commit(label, (document) => {
        let next = document;
        for (const [stepId, link] of links) next = setLinkedPicture(next, stepId, link);
        return next;
      }) !== null,

    landDiagramPattern: (target, landing) => {
      const outcome = landPatternStep({ get, set }, commit, target, landing);
      if (outcome.status === 'landed' && target.place.kind !== 'step')
        set(selection(outcome.stepId));
      return outcome;
    },

    landDiagramImport: (steps, assets, { stepId, fills }, foldLines = null) => {
      let stepIds: string[] = [];
      const added = Object.fromEntries(assets.map((asset) => [asset.id, asset]));
      const place = (document: DiagramDocument) => {
        const holding = { ...document, assets: { ...document.assets, ...added } };
        const placed = placeImportedSteps(holding, steps, stepId, fills);
        stepIds = placed.stepIds;
        return placed.document;
      };
      // Never asked about: an import that does not say goes without where nothing else does.
      importedTakeFoldLines = foldLines ?? newStepsTakeFoldLines(get().diagram) ?? false;
      let next: DiagramDocument | null;
      try {
        next = commit('Import steps', place);
      } finally {
        importedTakeFoldLines = null;
      }
      if (!next || stepIds.length === 0) return null;
      set(selection(stepIds[0]!));
      return stepIds;
    },

    undoDiagram: () => travel('undo'),
    redoDiagram: () => travel('redo'),

    enlargeDiagramStep: async (stepId) => {
      const changed = await enlargeInStore({ get, set }, commit, paperFacesBackfill, stepId);
      // Its own areas went with it: one selected there is no longer.
      if (changed) keepSelectable();
      return changed;
    },

    unenlargeDiagramStep: (stepId) => {
      const changed = unenlargeInStore({ get, set }, commit, stepId);
      if (changed) keepSelectable();
      return changed;
    },

    updateEnlargedDiagramStep: (stepId) =>
      updateInStore({ get, set }, commit, paperFacesBackfill, { stepId }),

    updateEnlargedDiagramSteps: (areaIds) =>
      updateInStore({ get, set }, commit, paperFacesBackfill, { areaIds }),

    editDiagramStepZoom: (stepId, label, edit, { loadId } = {}) => {
      if (loadId !== undefined && loadId !== get().diagramLoadId) return false;
      const next = commit(label, (document) =>
        stepById(document, stepId) ? edit(document) : document
      );
      if (!next) return false;
      keepSelectable();
      return true;
    },

    giveDiagramStepPaperFaces: async (stepId) => {
      const { diagram, diagramReadOnly, diagramLoadId, diagramHistory } = get();
      const step = diagram && !diagramReadOnly ? stepById(diagram, stepId) : null;
      if (!step || !lacksPaperFaces(step)) return false;
      const newest = diagramHistory.past.at(-1);
      // Told while it runs: an x-ray on the step waits for its faces, and says nothing of a Refresh meanwhile (Revision 3).
      set({ diagramPaperFacesFetching: { ...get().diagramPaperFacesFetching, [stepId]: true } });
      try {
        const faced = await paperFacesBackfill([step]);
        const now = get();
        // Only into the edit that made it a source: anything recorded since keeps its own undo step.
        if (
          faced.size === 0 ||
          now.diagramLoadId !== diagramLoadId ||
          newest === undefined ||
          now.diagramHistory.past.at(-1) !== newest
        ) {
          return false;
        }
        return commit('Enlarge area', (document) => withPaperFaces(document, faced), true) !== null;
      } finally {
        // After the faces, if they came: never a moment with neither.
        if (
          get().diagramLoadId === diagramLoadId &&
          Object.hasOwn(get().diagramPaperFacesFetching, stepId)
        ) {
          const { [stepId]: _done, ...rest } = get().diagramPaperFacesFetching;
          set({ diagramPaperFacesFetching: rest });
        }
      }
    },

    setDiagramAnchorPick: (pick) => {
      const current = get().diagramAnchorPick;
      const same =
        current === pick ||
        (current && pick && current.stepId === pick.stepId && current.target === pick.target);
      if (!same) set({ diagramAnchorPick: pick });
    },

    setDiagramStepPlace: (stepId, patch, { session, loadId } = {}) => {
      if (loadId !== undefined && loadId !== get().diagramLoadId) return false;
      // A sitting extends its entry only while it edits the same fields: a nudge of the text after the number is a step of its own.
      const fields = Object.keys(patch).sort().join(',');
      const { extend, remember } = sessionFor(`place:${stepId}:${fields}`, session);
      const next = commit(
        'Place on page',
        (document) => setStepPlace(document, stepId, patch),
        extend
      );
      if (!next) return false;
      remember();
      return true;
    },

    resetDiagramStepPlace: (stepId, part) =>
      commit('Reset placement', (document) => resetStepPlace(document, stepId, part)) !== null,

    resetDiagramPlaces: (pageIndex) =>
      commit('Reset placements', (document) => {
        if (pageIndex === null) return resetStepPlaces(document, null);
        const page = cellSlots(document).pages[pageIndex];
        return page ? resetStepPlaces(document, new Set(page)) : document;
      }) !== null,

    resetDiagramStepPlaces: (stepIds) =>
      stepIds.length > 0 &&
      commit('Reset layout', (document) => resetStepPlaces(document, new Set(stepIds))) !== null,

    adoptDiagramPageArrangements: (arrangements, ofDocument, titleBlockRoom) => {
      const { diagram, diagramReadOnly } = get();
      // Packed from a diagram that has changed since, or one that is shown and never edited: nothing to take in.
      if (diagramReadOnly || diagram === null || diagram !== ofDocument) return false;
      // The room the block's words were measured to first: page 1 was packed for the block it grew (Zach, 2026-10-15).
      const measured =
        titleBlockRoom === undefined ? diagram : setTitleBlockRoom(diagram, titleBlockRoom);
      // A frame moved by hand on a page packed afresh goes home where its step changed place, as the layout drew it.
      const { document: next, settled } = adoptPacking(measured, arrangements);
      if (next === diagram) return false;
      // Not an edit: no undo entry, the history as it was, and the project no dirtier than it was.
      noteAdoptedPacking(next, diagram);
      set({
        diagram: next,
        ...(settled > 0 ? { diagramPlacesSettled: placesSettledNotice(settled) } : {}),
      });
      return true;
    },

    repackDiagramPage: (pageIndex) =>
      commit('Re-pack page', (document) => repackPages(document, pageIndex)) !== null,

    repackDiagramPages: () =>
      commit('Re-pack all pages', (document) => repackPages(document, null)) !== null,
  };
};
