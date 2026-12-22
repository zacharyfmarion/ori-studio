import { compoundImportTravel } from '../diagramBatchImport';
import {
  patchBoxPleatDesign,
  patchTreemakerDesign,
  selectHistoryFuture,
  selectHistoryPast,
  selectOristudioBpDocument,
  selectOristudioBpHistoryFuture,
  selectOristudioBpHistoryPast,
  selectOristudioBpSelection,
  selectOristudioBpSymmetry,
  selectProject,
} from '../designTabs';
import {
  engineError,
  ensureTreeHandle,
  getEngine,
  loadTreeFromText,
  projectStateFromSnapshot,
  statusFromSnapshot,
} from '../engineRuntime';
import { staleFoldArtifactResourceState } from '../foldArtifactResource';
import {
  putBackCpUndoEntry,
  redoneCpStacks,
  undoneCpStacks,
  type CpPattern,
  type CpUndoEntry,
} from '../../../cp-editor/cpUndo';
import { oristudioCpError } from '../oristudioCpRuntime';
import { cpHistoryEntry } from '../cpHistory';
import { editCpDocument, editCpPattern } from '../editCpDocument';
import {
  exportOristudioBpProjectAsSessionBps,
  oristudioBpError,
  restoreOristudioBpProjectSnapshot,
} from '../oristudioBpRuntime';
import {
  redoSnapshot,
  snapshotEntry,
  undoSnapshot,
  type SnapshotEntry,
  type SnapshotHistory,
} from '../snapshotHistory';
import type {
  HistoryEntry,
  HistorySlice,
  OristudioCpHistoryEntry,
  WorkspaceSliceCreator,
  WorkspaceState,
} from '../types';
import { bpDocumentSymmetry } from '../../../lib/bpTreeSymmetry';
import type { BpHistorySnapshot } from '../types';
import { markGeneratedCpLineageStale } from '../../../lib/oristudioCpLineage';
import {
  releaseFoldedFigureHandles,
  retainFoldedFigureHandles,
} from '../../../cp-workspace/folded/foldedFigureHandles';

const MAX_HISTORY = 100;

function historyEntry(text: string, label = 'Edit'): HistoryEntry {
  return {
    text,
    label,
    timestamp: new Date().toISOString(),
  };
}

/**
 * The folded-figure state a history entry restores. Entries written before
 * folded figures joined the undo stack have no `foldedFigures`, and restoring
 * `undefined` over the live list would wipe the user's figures — so an entry
 * that never captured them leaves them alone.
 */
function restoredFoldedFigureState(entry: OristudioCpHistoryEntry) {
  if (!entry.foldedFigures) return {};
  return {
    oristudioCpFoldedFigures: entry.foldedFigures,
    oristudioCpActiveFoldedFigureId: entry.activeFoldedFigureId ?? null,
  };
}

/**
 * The inline-simulation state a history entry restores. Same rule and same
 * reason as {@link restoredFoldedFigureState}: entries written before windows
 * joined the stack have no `inlineSimulations`, and restoring `undefined` over
 * the live list would wipe the user's windows.
 *
 * Focus is deliberately not restored, matching how undo drops the annotation
 * selection: history restores content, not what was selected. A window that
 * comes back unfocused is also one whose solver is not running, which is the
 * right default for a window the user is only just seeing again.
 */
function restoredInlineSimulationState(entry: OristudioCpHistoryEntry) {
  if (!entry.inlineSimulations) return {};
  return { oristudioCpInlineSimulations: entry.inlineSimulations };
}

/**
 * The sheets' held spots a history entry restores, with the figures held
 * from them (a pick is one entry). Same rule as
 * {@link restoredFoldedFigureState}: an entry written before spots joined
 * the stack has none, and leaves the live list alone.
 */
function restoredHeldSpotState(entry: OristudioCpHistoryEntry) {
  if (!entry.heldSpots) return {};
  return { oristudioCpHeldSpots: entry.heldSpots };
}

/**
 * The annotation selection after a history step: kept when the restored list
 * still holds the selected annotation, dropped when the step removed it.
 *
 * History restores content, not what was selected — but a selection whose
 * object survives the step is not something the step touched. Dropping it made
 * every undo of an image's opacity leave the image unselected and its
 * properties gone from view; a folded figure already kept its selection
 * through undo for the same reason. Window focus is still dropped (see
 * {@link restoredInlineSimulationState}): focus is a running solver and the
 * app-wide `simulator` shortcut scope, which history must not resurrect.
 */
function restoredAnnotationSelection(
  entry: OristudioCpHistoryEntry,
  selectedAnnotationId: string | null
): string | null {
  if (selectedAnnotationId === null) return null;
  return entry.annotations.some((annotation) => annotation.id === selectedAnnotationId)
    ? selectedAnnotationId
    : null;
}

/**
 * The entry an undo or redo pushes onto the other stack: `opposite`, with what
 * was on the canvas `before` the step, when `restoring` is the entry it takes off.
 *
 * A figure's handle is held once by the live list and once by each entry that
 * refers to it (`foldedFigureHandles.ts`). A step swaps the two: the restored
 * entry's figures become the live list and the live figures become the pushed
 * entry, so each handle keeps the references it had and nothing is retained or
 * released. Counting it as a release of the restored entry and a retain of the
 * pushed one balanced only when both held the same handle; a step between two
 * folds — a refold, an Apply of a layer order, a delete — freed the fold it was
 * putting back on screen. An entry that never captured figures leaves the live
 * ones live, so the pushed entry takes a reference of its own.
 */
function swappedCpHistoryEntry(
  restoring: OristudioCpHistoryEntry,
  opposite: CpUndoEntry,
  before: WorkspaceState
): OristudioCpHistoryEntry {
  const entry = cpHistoryEntry(opposite, before);
  if (!restoring.foldedFigures) retainFoldedFigureHandles(entry.foldedFigures);
  return entry;
}

/** {@link swappedCpHistoryEntry} for an overlay step, which leaves the crease pattern alone. */
function swappedOverlayEntry(
  restoring: OristudioCpHistoryEntry,
  before: WorkspaceState
): OristudioCpHistoryEntry {
  const opposite = {
    selection: before.oristudioCpSelection,
    label: restoring.label,
    timestamp: new Date().toISOString(),
  };
  return { ...swappedCpHistoryEntry(restoring, opposite, before), overlayOnly: true };
}

/** The crease pattern an undo or redo put back. The last check's result stays until the next lands. */
function restoredCreasePatternState({ document, selection }: CpPattern) {
  return {
    oristudioCpDocument: document,
    oristudioCpOperationDescriptors: document.operationDescriptors,
    oristudioCpSelection: selection,
    oristudioCpActiveDiagnosticId: null,
    oristudioCpError: null,
    error: null,
    dirty: true,
    status: 'crease_pattern_ready' as const,
  };
}

export const createHistorySlice: WorkspaceSliceCreator<HistorySlice> = (set, get) => {
  // BP undo/redo is snapshot-based (like the CP editor): each user action records
  // the previous serialized project, and undo/redo restore a whole snapshot. This
  // sidesteps the ported engine command-history (which mis-restores structural
  // adds) and gives exactly one undo per user action. Returns false when there is
  // nothing to navigate.
  const navigateBpHistory = async (
    pick: (
      history: SnapshotHistory<BpHistorySnapshot>,
      current: SnapshotEntry<BpHistorySnapshot>
    ) => {
      restore: SnapshotEntry<BpHistorySnapshot>;
      history: SnapshotHistory<BpHistorySnapshot>;
    } | null,
    verb: 'Undid' | 'Redid'
  ): Promise<boolean> => {
    // Captured before the first await. Restoring a snapshot is a worker round
    // trip, and a tab switch during it would otherwise write this design's
    // document over whichever design the user landed on.
    const designId = get().activeDesignId;
    const document = selectOristudioBpDocument(get(), designId);
    if (!document || get().oristudioBpHistoryBusy) return false;
    const history: SnapshotHistory<BpHistorySnapshot> = {
      past: selectOristudioBpHistoryPast(get(), designId),
      future: selectOristudioBpHistoryFuture(get(), designId),
    };
    set({ oristudioBpHistoryBusy: true, error: null, oristudioBpError: null });
    try {
      const currentBps = await exportOristudioBpProjectAsSessionBps();
      const current = snapshotEntry(
        {
          bps: currentBps,
          selection: selectOristudioBpSelection(get(), designId),
          symmetry: bpDocumentSymmetry(selectOristudioBpSymmetry(get(), designId)),
        },
        document.history.activeLabel ?? 'edit'
      );
      const step = pick(history, current);
      if (!step) {
        set({ oristudioBpHistoryBusy: false });
        return false;
      }
      // A symmetry-only step carries no `bps`, because it did not touch the
      // design — rebuilding the project from the current text would be a
      // needless worker round-trip that also throws away the live handle.
      const restoredBps = step.restore.snapshot.bps;
      const restored =
        restoredBps === null ? document : await restoreOristudioBpProjectSnapshot(restoredBps);
      set({
        ...patchBoxPleatDesign(
          get(),
          {
            document: restored,
            // The axis stays derived; only the saved half of symmetry is restored.
            symmetry: {
              ...selectOristudioBpSymmetry(get(), designId),
              ...step.restore.snapshot.symmetry,
            },
            historyPast: step.history.past,
            historyFuture: step.history.future,
            // Restored as presentation — showing what the step touched — not
            // because the selection was stored as part of the document.
            selection: step.restore.snapshot.selection,
          },
          designId
        ),
        oristudioBpHistoryBusy: false,
        dirty: true,
        error: null,
        oristudioBpError: null,
        projectMessage: `${verb} ${step.restore.label}`,
        oristudioCpLineage: markGeneratedCpLineageStale(get().oristudioCpLineage),
      });
    } catch (error) {
      const normalized = oristudioBpError(error);
      set({
        oristudioBpHistoryBusy: false,
        status: 'error',
        error: normalized,
        oristudioBpError: normalized.message,
      });
    }
    return true;
  };

  return {
    // The three undo guards. Stacks live per design (see `TreemakerDesignState`);
    // the guards are per *surface*, because tree, crease-pattern and box-pleat
    // undo run independently and must not gate each other.
    historyBusy: false,
    oristudioCpHistoryBusy: false,
    oristudioBpHistoryBusy: false,

    beginHistoryCheckpoint: async () => {
      if (get().activeEditingContext !== 'treemaker-tree') return null;
      // Captured before the await, and carried through to the commit: the edit
      // between them is an engine round trip, and the user can switch tabs during
      // it. See `mapDesignTab`.
      const designId = get().activeDesignId;
      try {
        const { api, treeHandle } = await ensureTreeHandle();
        return { text: await api.saveTmd5(treeHandle), designId };
      } catch {
        return null;
      }
    },

    commitHistoryCheckpoint: (checkpoint, label = 'Edit') => {
      if (!checkpoint || get().historyBusy) return;
      const { text, designId } = checkpoint;
      const past = selectHistoryPast(get(), designId);
      if (past.at(-1)?.text === text) {
        set({
          ...patchTreemakerDesign(get(), { historyFuture: [] }, designId),
        });
        return;
      }
      set({
        ...patchTreemakerDesign(
          get(),
          {
            historyPast: [...past, historyEntry(text, label)].slice(-MAX_HISTORY),
            historyFuture: [],
          },
          designId
        ),
      });
    },

    clearHistory: () => {
      // Entries own their figures' wasm handles; dropping the stacks lets go.
      for (const entry of [...get().oristudioCpHistoryPast, ...get().oristudioCpHistoryFuture]) {
        releaseFoldedFigureHandles(entry.foldedFigures ?? []);
      }
      set({
        ...patchTreemakerDesign(get(), {
          historyPast: [],
          historyFuture: [],
        }),
        oristudioCpHistoryPast: [],
        oristudioCpHistoryFuture: [],
        oristudioCpActiveDiagnosticId: null,
        oristudioCpCamvResult: null,
      });
    },

    undo: async () => {
      if (get().diagramImportBusy) return;
      const undoCreasePattern = async () => {
        if (get().oristudioCpHistoryPast.at(-1)?.compoundId)
          return (await compoundImportTravel('undo')) ?? false;
        const before = get();
        const past = before.oristudioCpHistoryPast;
        const previous = past.at(-1);
        if (!previous || !before.oristudioCpDocument || before.oristudioCpHistoryBusy) return false;
        /** The stacks once `previous` is undone. An edit that lands meanwhile was undone with it. */
        const undone = (opposite: OristudioCpHistoryEntry) => {
          const stacks = undoneCpStacks({ past, future: get().oristudioCpHistoryFuture }, opposite);
          return {
            oristudioCpHistoryPast: stacks.past,
            oristudioCpHistoryFuture: stacks.future,
          };
        };
        set({
          oristudioCpHistoryBusy: true,
          error: null,
          oristudioCpError: null,
        });
        try {
          // Overlay-only edits (annotations, folded figures): swap those layers
          // without reloading the (unchanged) wasm document, so they stay cheap.
          if (previous.overlayOnly) {
            set({
              oristudioCpHistoryBusy: false,
              oristudioCpAnnotations: previous.annotations,
              oristudioCpSelectedAnnotationId: restoredAnnotationSelection(
                previous,
                get().oristudioCpSelectedAnnotationId
              ),
              ...restoredFoldedFigureState(previous),
              ...restoredInlineSimulationState(previous),
              ...restoredHeldSpotState(previous),
              ...undone(swappedOverlayEntry(previous, before)),
              dirty: true,
              projectMessage: `Undid ${previous.label}`,
            });
            // The state swap above is web-side only, so the kernel still holds the
            // model this step just undid. Reconcile after the synchronous `set`,
            // never awaited: making the branch async would make `historyBusy` a
            // real gate and silently drop undos held down on the keyboard.
            get().reconcileFoldedFigureModels(previous.foldedFigures?.map((f) => f.id) ?? []);
            // A restored window's fold is rebuilt, not held by history — see
            // `restoreOristudioCpInlineSimulationSources`. Fire-and-forget after
            // the synchronous `set`, for the same reason as the reconcile above:
            // awaiting here would make `historyBusy` a real gate and silently drop
            // undos held down on the keyboard. No-ops when no fold is missing.
            void get().restoreOristudioCpInlineSimulationSources();
            return true;
          }
          const step = await putBackCpUndoEntry(editCpDocument, editCpPattern(get), previous);
          const changesCreases = step.changed === 'creases';
          // Apply immediately; the always-on CAMV overlay recomputes off the critical
          // path (keeps the previous result until the deferred refresh lands).
          set({
            oristudioCpHistoryBusy: false,
            ...restoredCreasePatternState(step),
            oristudioCpAnnotations: previous.annotations,
            oristudioCpSelectedAnnotationId: restoredAnnotationSelection(
              previous,
              get().oristudioCpSelectedAnnotationId
            ),
            ...restoredFoldedFigureState(previous),
            ...restoredInlineSimulationState(previous),
            ...restoredHeldSpotState(previous),
            ...undone(swappedCpHistoryEntry(previous, step.opposite, before)),
            ...(changesCreases ? staleFoldArtifactResourceState(get().foldArtifactRevision) : {}),
            projectMessage: `Undid ${previous.label}`,
          });
          if (changesCreases) get().scheduleOristudioCamvRefresh();
          // Windows restored by a document-level undo need their folds too; see
          // the overlay branch above for why this is not awaited.
          void get().restoreOristudioCpInlineSimulationSources();
        } catch (error) {
          const normalized = oristudioCpError(error);
          set({
            oristudioCpHistoryBusy: false,
            status: 'error',
            error: normalized,
            oristudioCpError: normalized.message,
          });
        }
        return true;
      };

      const undoTree = async () => {
        if (get().activeEditingContext !== 'treemaker-tree') return false;
        // Addressed write: an undo round-trips the tree through `.tmd5`, and the
        // user can switch tabs while the engine reloads it. See `mapDesignTab`.
        const designId = get().activeDesignId;
        const past = selectHistoryPast(get(), designId);
        const previous = past.at(-1);
        if (!previous || get().historyBusy) return false;
        set({
          historyBusy: true,
          error: null,
        });
        try {
          const { api, treeHandle } = await ensureTreeHandle();
          const current = await api.saveTmd5(treeHandle);
          const engine = await getEngine();
          const snapshot = await loadTreeFromText(engine, previous.text);
          set({
            // The restored history rides *inside* the install rather than beside
            // it: both write `designTabs`, so a sibling spread would simply be
            // overwritten by whichever came second.
            ...projectStateFromSnapshot(
              get(),
              snapshot,
              selectProject(get(), designId).title,
              {
                historyPast: past.slice(0, -1),
                historyFuture: [
                  historyEntry(current, previous.label),
                  ...selectHistoryFuture(get(), designId),
                ].slice(0, MAX_HISTORY),
                selection: { kind: 'tree' },
                symmetryAuthoringPairs: [],
                lastOptimization: null,
              },
              designId
            ),
            historyBusy: false,
            status: statusFromSnapshot(snapshot),
            dirty: true,
            projectMessage: `Undid ${previous.label}`,
            ...staleFoldArtifactResourceState(get().foldArtifactRevision),
            oristudioCpLineage: markGeneratedCpLineageStale(get().oristudioCpLineage),
          });
        } catch (error) {
          set({
            historyBusy: false,
            status: 'error',
            error: engineError(error),
          });
        }
        return true;
      };

      const context = get().activeEditingContext;
      if (context === 'bp-tree' || context === 'bp-packing') {
        await navigateBpHistory(undoSnapshot, 'Undid');
        return;
      }
      if (context === 'explori-tree' || context === 'explori-results') {
        await get().undoExplori();
        return;
      }
      // The Diagram's own stack. Never the tree's or the crease pattern's: the
      // diagram is what is on screen, and running theirs would change a document
      // that is not.
      if (context === 'diagram') {
        get().undoDiagram();
        return;
      }
      // Fold's own stack, for the same reason: the sequence is on screen.
      if (context === 'fold') {
        get().undoFold();
        return;
      }
      // Neither Simulate nor References has a history stack of its own, and
      // falling through would run the undo against a document that is not on
      // screen.
      if (context === 'design-nux' || context === 'simulate' || context === 'references') return;

      if (get().activeEditingContext === 'crease-pattern') {
        if (await undoCreasePattern()) return;
        await undoTree();
      } else {
        if (await undoTree()) return;
        await undoCreasePattern();
      }
    },

    redo: async () => {
      if (get().diagramImportBusy) return;
      const redoCreasePattern = async () => {
        if (get().oristudioCpHistoryFuture[0]?.compoundId)
          return (await compoundImportTravel('redo')) ?? false;
        const before = get();
        const future = before.oristudioCpHistoryFuture;
        const next = future[0];
        if (!next || !before.oristudioCpDocument || before.oristudioCpHistoryBusy) return false;
        /** The stacks once `next` is redone. */
        const redone = (opposite: OristudioCpHistoryEntry) => {
          const stacks = redoneCpStacks({ past: get().oristudioCpHistoryPast, future }, opposite);
          return {
            oristudioCpHistoryPast: stacks.past,
            oristudioCpHistoryFuture: stacks.future,
          };
        };
        set({
          oristudioCpHistoryBusy: true,
          error: null,
          oristudioCpError: null,
        });
        try {
          if (next.overlayOnly) {
            set({
              oristudioCpHistoryBusy: false,
              oristudioCpAnnotations: next.annotations,
              oristudioCpSelectedAnnotationId: restoredAnnotationSelection(
                next,
                get().oristudioCpSelectedAnnotationId
              ),
              ...restoredFoldedFigureState(next),
              ...restoredInlineSimulationState(next),
              ...restoredHeldSpotState(next),
              ...redone(swappedOverlayEntry(next, before)),
              dirty: true,
              projectMessage: `Redid ${next.label}`,
            });
            get().reconcileFoldedFigureModels(next.foldedFigures?.map((f) => f.id) ?? []);
            // A restored window's fold is rebuilt, not held by history — see
            // `restoreOristudioCpInlineSimulationSources`. Fire-and-forget after
            // the synchronous `set`, for the same reason as the reconcile above:
            // awaiting here would make `historyBusy` a real gate and silently drop
            // undos held down on the keyboard. No-ops when no fold is missing.
            void get().restoreOristudioCpInlineSimulationSources();
            return true;
          }
          const step = await putBackCpUndoEntry(editCpDocument, editCpPattern(get), next);
          const changesCreases = step.changed === 'creases';
          set({
            oristudioCpHistoryBusy: false,
            ...restoredCreasePatternState(step),
            oristudioCpAnnotations: next.annotations,
            oristudioCpSelectedAnnotationId: restoredAnnotationSelection(
              next,
              get().oristudioCpSelectedAnnotationId
            ),
            ...restoredFoldedFigureState(next),
            ...restoredInlineSimulationState(next),
            ...restoredHeldSpotState(next),
            ...redone(swappedCpHistoryEntry(next, step.opposite, before)),
            ...(changesCreases ? staleFoldArtifactResourceState(get().foldArtifactRevision) : {}),
            projectMessage: `Redid ${next.label}`,
          });
          if (changesCreases) get().scheduleOristudioCamvRefresh();
          // Windows restored by a document-level undo need their folds too; see
          // the overlay branch above for why this is not awaited.
          void get().restoreOristudioCpInlineSimulationSources();
        } catch (error) {
          const normalized = oristudioCpError(error);
          set({
            oristudioCpHistoryBusy: false,
            status: 'error',
            error: normalized,
            oristudioCpError: normalized.message,
          });
        }
        return true;
      };

      const redoTree = async () => {
        if (get().activeEditingContext !== 'treemaker-tree') return false;
        // Addressed write; see the note in `undoTree`.
        const designId = get().activeDesignId;
        const future = selectHistoryFuture(get(), designId);
        const next = future[0];
        if (!next || get().historyBusy) return false;
        set({
          historyBusy: true,
          error: null,
        });
        try {
          const { api, treeHandle } = await ensureTreeHandle();
          const current = await api.saveTmd5(treeHandle);
          const engine = await getEngine();
          const snapshot = await loadTreeFromText(engine, next.text);
          set({
            // See the note in `undoTree`: the history must be installed with the
            // tree, not spread next to it.
            ...projectStateFromSnapshot(
              get(),
              snapshot,
              selectProject(get(), designId).title,
              {
                historyPast: [
                  ...selectHistoryPast(get(), designId),
                  historyEntry(current, next.label),
                ].slice(-MAX_HISTORY),
                historyFuture: future.slice(1),
                selection: { kind: 'tree' },
                symmetryAuthoringPairs: [],
                lastOptimization: null,
              },
              designId
            ),
            historyBusy: false,
            status: statusFromSnapshot(snapshot),
            dirty: true,
            projectMessage: `Redid ${next.label}`,
            ...staleFoldArtifactResourceState(get().foldArtifactRevision),
            oristudioCpLineage: markGeneratedCpLineageStale(get().oristudioCpLineage),
          });
        } catch (error) {
          set({
            historyBusy: false,
            status: 'error',
            error: engineError(error),
          });
        }
        return true;
      };

      const context = get().activeEditingContext;
      if (context === 'bp-tree' || context === 'bp-packing') {
        await navigateBpHistory(redoSnapshot, 'Redid');
        return;
      }
      if (context === 'explori-tree' || context === 'explori-results') {
        await get().redoExplori();
        return;
      }
      // The Diagram's own stack. Never the tree's or the crease pattern's: the
      // diagram is what is on screen, and running theirs would change a document
      // that is not.
      if (context === 'diagram') {
        get().redoDiagram();
        return;
      }
      // Fold's own stack, for the same reason: the sequence is on screen.
      if (context === 'fold') {
        get().redoFold();
        return;
      }
      // Neither Simulate nor References has a history stack of its own, and
      // falling through would run the undo against a document that is not on
      // screen.
      if (context === 'design-nux' || context === 'simulate' || context === 'references') return;

      if (get().activeEditingContext === 'crease-pattern') {
        if (await redoCreasePattern()) return;
        await redoTree();
      } else {
        if (await redoTree()) return;
        await redoCreasePattern();
      }
    },
  };
};
