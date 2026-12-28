import {
  canCopyDiagramAnnotation as selectCanCopyDiagramAnnotation,
  canPasteDiagramAnnotations as selectCanPasteDiagramAnnotations,
  diagramDeleteTarget as diagramDeleteTargetOf,
} from './diagramState';
import { bpSheetCanSubdivide, bpSheetCanUnsubdivide } from './bpSheetCapabilities';
import { selectOristudioBpDocument, selectProject, selectSelection } from './designTabs';
import { useMemo, useSyncExternalStore } from 'react';
import { useTranslation } from 'react-i18next';
import { getWorkspaceCapabilities } from '../../lib/workspaceCapabilities';
import {
  subscribeToolHistory,
  toolHistoryAnswer,
  toolHistoryVersion,
} from '../../workspaces/toolHistory';
import { designKind, designKindForContext } from '../../designKinds';
import { activeDesignTab } from './designTabs';
import {
  canSelectAllDiagramMarks as selectCanSelectAllDiagramMarks,
  canSelectAllDiagramSteps as selectCanSelectAllDiagramSteps,
  cpSolvablePatternCount,
  foldPageAtCursor as selectFoldPageAtCursor,
  foldStepAtCursor as selectFoldStepAtCursor,
  hasDeletableDiagramSelection as selectHasDeletableDiagramSelection,
  historyCountForContext,
  withModalMenuRows,
} from './capabilities';
import { modalMenuRowsVersion, subscribeModalMenuRows } from '../../keyboard/dialogShortcuts';
import { isShownFoldSequenceReadOnly } from './foldState';
import { hasProjectDocument as selectHasProjectDocument } from './projectDocuments';
import { foldStartingFigure } from '../../fold/io/foldEditFigure';
import { shownFoldSequence } from './foldState';
import { useWorkspaceStore } from './store';

export function useWorkspaceCapabilities() {
  const { t } = useTranslation();
  const activeEditingContext = useWorkspaceStore((state) => state.activeEditingContext);
  const engineReady = useWorkspaceStore((state) => state.engineReady);
  const status = useWorkspaceStore((state) => state.status);
  const edgeCount = useWorkspaceStore((state) => selectProject(state).edges.length);
  const creaseCount = useWorkspaceStore((state) => selectProject(state).creases.length);
  const facetCount = useWorkspaceStore((state) => selectProject(state).facets.length);
  const hasEditableCreasePattern = useWorkspaceStore((state) => state.oristudioCpDocument !== null);
  const hasImportedCreasePattern = useWorkspaceStore(
    (state) => state.importedCreasePattern !== null
  );
  const hasBoxPleatDocument = useWorkspaceStore(
    (state) => selectOristudioBpDocument(state) !== null
  );
  const boxPleatTreeEdgeCount = useWorkspaceStore(
    (state) => selectOristudioBpDocument(state)?.snapshot?.tree?.edges?.length ?? 0
  );
  const boxPleatBusy = useWorkspaceStore((state) => state.oristudioBpBusy);
  const boxPleatCanSubdivide = useWorkspaceStore((state) =>
    bpSheetCanSubdivide(selectOristudioBpDocument(state))
  );
  const boxPleatCanUnsubdivide = useWorkspaceStore((state) =>
    bpSheetCanUnsubdivide(selectOristudioBpDocument(state))
  );
  const hasSimulationModel = useWorkspaceStore(
    (state) => state.foldArtifacts?.simulation_model != null
  );
  const oristudioCpSelectedLineCount = useWorkspaceStore(
    (state) => state.oristudioCpSelection.lines.length
  );
  const oristudioCpSelectedPointCount = useWorkspaceStore(
    (state) => state.oristudioCpSelection.points.length
  );
  const oristudioCpSelectedCircleCount = useWorkspaceStore(
    (state) => state.oristudioCpSelection.circles.length
  );
  // A number, so the selector is identity-stable and this does not re-render on
  // every annotation edit — only when a solve attachment appears or leaves.
  const oristudioCpSolvablePatternCount = useWorkspaceStore(cpSolvablePatternCount);
  const cpHistoryPastCount = useWorkspaceStore((state) => state.oristudioCpHistoryPast.length);
  const cpHistoryFutureCount = useWorkspaceStore((state) => state.oristudioCpHistoryFuture.length);
  // Asked of the active design kind rather than of box-pleat: one flag, every
  // kind, answered by the descriptor that knows.
  const hasDeletableDesignSelection = useWorkspaceStore((state) => {
    const kind = designKindForContext(state.activeEditingContext);
    return kind?.deletableTarget?.(activeDesignTab(state)) != null;
  });
  // Every tab, not the focused one — a save writes the whole workspace.
  const canSaveDesign = useWorkspaceStore((state) =>
    state.designTabs.some(
      (tab) => (tab.kind ? designKind(tab.kind)?.isSavable(tab) : false) ?? false
    )
  );
  const hasProjectDocument = useWorkspaceStore(selectHasProjectDocument);
  const diagramStepCount = useWorkspaceStore((state) => state.diagram?.steps.length ?? 0);
  const hasDeletableDiagramSelection = useWorkspaceStore(selectHasDeletableDiagramSelection);
  const diagramDeleteTarget = useWorkspaceStore(diagramDeleteTargetOf);
  const canSelectAllDiagramSteps = useWorkspaceStore(selectCanSelectAllDiagramSteps);
  const canSelectAllDiagramMarks = useWorkspaceStore(selectCanSelectAllDiagramMarks);
  const canCopyDiagramAnnotation = useWorkspaceStore(selectCanCopyDiagramAnnotation);
  const canPasteDiagramAnnotations = useWorkspaceStore(selectCanPasteDiagramAnnotations);
  const diagramHistoryPastCount = useWorkspaceStore((state) => state.diagramHistory.past.length);
  const diagramHistoryFutureCount = useWorkspaceStore(
    (state) => state.diagramHistory.future.length
  );
  const foldStepAtCursor = useWorkspaceStore(selectFoldStepAtCursor);
  const foldReadOnly = useWorkspaceStore(isShownFoldSequenceReadOnly);
  const foldHistoryPastCount = useWorkspaceStore((state) => state.foldHistory.past.length);
  const foldHistoryFutureCount = useWorkspaceStore((state) => state.foldHistory.future.length);
  // Subscribed to the tab itself, which is what carries every design kind's
  // undo stack. An edit replaces the tab object, so this re-renders — the
  // per-kind history subscriptions this replaced were only ever reading the
  // same arrays through named selectors.
  const activeDesign = useWorkspaceStore(activeDesignTab);
  const clipboard = useWorkspaceStore((state) => state.clipboard);
  const selection = useWorkspaceStore((state) => selectSelection(state));
  // Fold's imports and hand-offs: primitives, so an edit that changes none re-renders nothing.
  const foldStepCount = useWorkspaceStore(
    (state) => shownFoldSequence(state)?.document.steps.length ?? 0
  );
  const foldPageAtCursor = useWorkspaceStore(selectFoldPageAtCursor);
  const hasFoldStartingFigure = useWorkspaceStore((state) => foldStartingFigure(state) !== null);
  const historyPastCount = historyCountForContext(
    activeEditingContext,
    activeDesign,
    {
      cp: hasEditableCreasePattern ? cpHistoryPastCount : 0,
      diagram: diagramHistoryPastCount,
      fold: foldHistoryPastCount,
    },
    'past'
  );
  const historyFutureCount = historyCountForContext(
    activeEditingContext,
    activeDesign,
    {
      cp: hasEditableCreasePattern ? cpHistoryFutureCount : 0,
      diagram: diagramHistoryFutureCount,
      fold: foldHistoryFutureCount,
    },
    'future'
  );
  // The tool in hand's own Undo and Redo: subscribed so they are asked again
  // whenever it says an answer may have changed.
  useSyncExternalStore(subscribeToolHistory, toolHistoryVersion);
  const toolUndo = toolHistoryAnswer(activeEditingContext, 'undo');
  const toolRedo = toolHistoryAnswer(activeEditingContext, 'redo');

  return useMemo(
    () =>
      getWorkspaceCapabilities(
        {
          activeEditingContext,
          engineReady,
          status,
          edgeCount,
          creaseCount,
          facetCount,
          hasEditableCreasePattern,
          hasImportedCreasePattern,
          hasBoxPleatDocument,
          boxPleatTreeEdgeCount,
          boxPleatBusy,
          boxPleatCanSubdivide,
          boxPleatCanUnsubdivide,
          hasSimulationModel,
          oristudioCpSelectedLineCount,
          oristudioCpSelectedPointCount,
          oristudioCpSelectedCircleCount,
          oristudioCpSolvablePatternCount,
          hasDeletableDesignSelection,
          canSaveDesign,
          hasProjectDocument,
          diagramStepCount,
          hasDeletableDiagramSelection,
          diagramDeleteTarget,
          canSelectAllDiagramSteps,
          canSelectAllDiagramMarks,
          canCopyDiagramAnnotation,
          canPasteDiagramAnnotations,
          foldStepAtCursor,
          historyPastCount,
          historyFutureCount,
          toolHistory: { undo: toolUndo, redo: toolRedo },
          clipboard,
          selection,
          foldSequence: {
            stepCount: foldStepCount,
            readOnly: foldReadOnly,
            pageAtCursor: foldPageAtCursor,
          },
          hasFoldStartingFigure,
        },
        t
      ),
    [
      foldStepCount,
      foldPageAtCursor,
      hasFoldStartingFigure,
      clipboard,
      creaseCount,
      activeEditingContext,
      edgeCount,
      engineReady,
      facetCount,
      hasEditableCreasePattern,
      hasImportedCreasePattern,
      hasBoxPleatDocument,
      boxPleatTreeEdgeCount,
      boxPleatBusy,
      boxPleatCanSubdivide,
      boxPleatCanUnsubdivide,
      hasSimulationModel,
      oristudioCpSelectedCircleCount,
      oristudioCpSelectedLineCount,
      oristudioCpSelectedPointCount,
      oristudioCpSolvablePatternCount,
      hasDeletableDesignSelection,
      canSaveDesign,
      hasProjectDocument,
      diagramStepCount,
      hasDeletableDiagramSelection,
      diagramDeleteTarget,
      canSelectAllDiagramSteps,
      canSelectAllDiagramMarks,
      canCopyDiagramAnnotation,
      canPasteDiagramAnnotations,
      foldStepAtCursor,
      foldReadOnly,
      historyFutureCount,
      historyPastCount,
      toolUndo,
      toolRedo,
      selection,
      status,
      t,
    ]
  );
}

/**
 * What the Mac's menu bar shows: {@link withModalMenuRows} over the workspace.
 * The web's menu bar, which a dialog covers, stays on
 * {@link useWorkspaceCapabilities}.
 */
export function useMenuCapabilities() {
  const workspace = useWorkspaceCapabilities();
  useSyncExternalStore(subscribeModalMenuRows, modalMenuRowsVersion);
  return withModalMenuRows(workspace);
}
