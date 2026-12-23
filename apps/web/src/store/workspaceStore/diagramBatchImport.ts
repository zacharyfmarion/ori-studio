import { toast } from 'sonner';
import i18n from '../../i18n';
import { putBackCpUndoEntry } from '../../cp-editor/cpUndo';
import { MAX_CP_HISTORY, cpHistoryEntry, withCpHistoryEntry } from './cpHistory';
import { editCpDocument, editCpPattern } from './editCpDocument';
import { useWorkspaceStore } from '../workspaceStore';
import type { WorkspaceState } from './types';
import { staleFoldArtifactResourceState } from './foldArtifactResource';
import { snapshotEntry, undoSnapshot, redoSnapshot } from './snapshotHistory';
import { diagramAddAnchor } from './diagramState';
import {
  isPictureAsset,
  type DiagramAddAnchor,
  type DiagramStep,
  type KnownDiagramAsset,
} from '../../diagram/document/diagramDocument';

export interface ImportTarget {
  loadId: number;
  diagram: WorkspaceState['diagram'];
  /** Where the steps land (`diagramAddAnchor`): read when the import was asked for. */
  anchor: DiagramAddAnchor;
}
export interface ImportGroup {
  steps: DiagramStep[];
  assets?: KnownDiagramAsset[];
}
/** Said when what the import was prepared against is no longer there to publish into. */
const destinationChanged = () =>
  i18n.t(
    'panels:diagram.import.destinationChanged',
    'The diagram changed while importing. Start the import again.'
  );
export function importTarget(): ImportTarget {
  const s = useWorkspaceStore.getState();
  return { loadId: s.diagramLoadId, diagram: s.diagram, anchor: diagramAddAnchor(s) };
}

/** The import's only publication point: one undo step of the Diagram's, and nothing of Edit's. How many steps it added. */
export function commitDiagramImport(groups: readonly ImportGroup[], target: ImportTarget): number {
  const store = useWorkspaceStore.getState();
  const { loadId, diagram, anchor } = target;
  if (store.diagramLoadId !== loadId || store.diagram !== diagram)
    throw new Error(destinationChanged());
  if (!groups.length) return 0;
  const steps = groups.flatMap((group) => group.steps);
  const assets = groups.flatMap((group) => group.assets ?? []);
  // Pictures alone land as uploads do, the last of them selected.
  const uploads = groups.every(
    ({ steps: [step, ...more], assets: pictures }) =>
      step?.source?.kind === 'upload' && more.length === 0 && pictures?.length === 1
  );
  const landed = uploads
    ? store.addDiagramPictures(assets.filter(isPictureAsset), { loadId, anchor })?.stepIds
    : store.landDiagramImport(steps, assets, anchor);
  if (!landed) throw new Error(destinationChanged());
  return landed.length;
}

/** Returns null for ordinary history. A compound entry travels only when both histories agree. */
export function compoundImportTravel(direction: 'undo' | 'redo'): Promise<boolean> | null {
  const get = useWorkspaceStore.getState,
    set = useWorkspaceStore.setState,
    s = get();
  const cp = direction === 'undo' ? s.oristudioCpHistoryPast.at(-1) : s.oristudioCpHistoryFuture[0];
  const diagram = direction === 'undo' ? s.diagramHistory.past.at(-1) : s.diagramHistory.future[0];
  if (!cp?.compoundId && !diagram?.compoundId) return null;
  // The caller only invokes this for its own compound head; an ordinary edit on the other surface must still travel normally.
  if (!cp?.compoundId || cp.compoundId !== diagram?.compoundId) {
    toast.message(
      i18n.t(
        'toasts:diagram.import.otherWorkspaceFirst',
        'Undo or redo the later edits in the other workspace first: the import changed both Edit and Diagram.'
      )
    );
    return Promise.resolve(false);
  }
  if (s.diagramImportBusy || s.oristudioCpHistoryBusy || !s.oristudioCpDocument)
    return Promise.resolve(false);
  const id = cp.compoundId,
    currentDiagram = { ...snapshotEntry(s.diagram, cp.label), compoundId: id };
  const result =
    direction === 'undo'
      ? undoSnapshot(s.diagramHistory, currentDiagram)
      : redoSnapshot(s.diagramHistory, currentDiagram);
  if (!result) return Promise.resolve(false);
  set({ diagramImportBusy: true, oristudioCpHistoryBusy: true });
  return (async () => {
    try {
      const step = await putBackCpUndoEntry(editCpDocument, editCpPattern(get), cp);
      const restored = step.document;
      // A swap: the entry's figures go live and the live ones into the pushed
      // entry, each handle keeping the one reference it had (`historySlice.ts`,
      // `swappedCpHistoryEntry`).
      const current = { ...cpHistoryEntry(step.opposite, s), compoundId: id };
      // As ordinary Edit undo restores it (historySlice), the overlay result included.
      set({
        oristudioCpDocument: restored,
        oristudioCpOperationDescriptors: restored.operationDescriptors,
        oristudioCpRevision: s.oristudioCpRevision + 1,
        oristudioCpSelection: cp.selection,
        oristudioCpActiveDiagnosticId: null,
        oristudioCpError: null,
        error: null,
        status: 'crease_pattern_ready',
        oristudioCpAnnotations: cp.annotations,
        oristudioCpSelectedAnnotationId: cp.annotations.some(
          (annotation) => annotation.id === s.oristudioCpSelectedAnnotationId
        )
          ? s.oristudioCpSelectedAnnotationId
          : null,
        oristudioCpFoldedFigures: cp.foldedFigures,
        oristudioCpActiveFoldedFigureId: cp.activeFoldedFigureId,
        oristudioCpInlineSimulations: cp.inlineSimulations ?? [],
        // An entry from before held spots leaves them alone, as `historySlice` does.
        ...(cp.heldSpots ? { oristudioCpHeldSpots: cp.heldSpots } : {}),
        oristudioCpHistoryPast:
          direction === 'undo'
            ? s.oristudioCpHistoryPast.slice(0, -1)
            : withCpHistoryEntry(s.oristudioCpHistoryPast, current),
        oristudioCpHistoryFuture:
          direction === 'undo'
            ? [current, ...s.oristudioCpHistoryFuture].slice(0, MAX_CP_HISTORY)
            : s.oristudioCpHistoryFuture.slice(1),
        diagram: result.restore.snapshot,
        diagramHistory: result.history,
        dirty: true,
        ...staleFoldArtifactResourceState(s.foldArtifactRevision),
      });
      // The selection keeps the steps that survive; a primary that went passes to
      // the last of them, and the slice's rule closes a detail or picker left open
      // on an imported step.
      get().reconcileDiagramSelection();
      get().scheduleOristudioCamvRefresh();
      void get().restoreOristudioCpInlineSimulationSources();
      return true;
    } catch (error) {
      toast.error(
        i18n.t('toasts:diagram.import.restoreFailed', 'Couldn’t restore the imported steps.'),
        error instanceof Error ? { description: error.message } : undefined
      );
      return false;
    } finally {
      set({ diagramImportBusy: false, oristudioCpHistoryBusy: false });
    }
  })();
}
