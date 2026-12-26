/**
 * Fold's hand-offs and imports as the app runs them: the menu's verbs
 * (`commands/menuActions.ts` dispatches each `fold.*` io id here, loaded on
 * first use) and the toolbar's, bound to the app's session, stores, toasts
 * and file dialogs.
 *
 * Draw pattern opens its window (`fold/pattern/drawFoldPattern`). Import CP,
 * a sample and "Start from Edit's folded figure" open the one dialog
 * (`foldImportUiStore`), which runs the import; Send to Edit runs its hand-off
 * (`foldHandOffs.ts`). The exports share one window (`foldExportUiStore`),
 * which opens at once and reads the steps itself.
 */

import { toast } from 'sonner';
import { trackFoldSequenceSentToEdit } from '../../analytics/trackFoldIo';
import { dialogOpener } from '../../components/ui/useModalDialog';
import { openSentFoldedFigure } from '../../cp-workspace/folded/openSentFoldedFigure';
import i18n from '../../i18n';
import type { PaperExportScope } from '../../paperExport/paperExportTarget';
import { useFoldExportUiStore, type FoldExportTab } from '../../store/foldExportUiStore';
import { useLayoutStore } from '../../store/layoutStore';
import { useWorkspaceStore } from '../../store/workspaceStore';
import { foldSession } from '../../store/workspaceStore/foldSession';
import { shownFoldTitle } from '../../store/workspaceStore/foldState';
import type { FoldSampleId } from '../engine/foldEngineIoSamples';
import { drawFoldPattern } from '../pattern/drawFoldPattern';
import { actionStatus, currentFoldPath } from '../sequence/foldCommands';
import { foldedStepCount } from '../sequence/foldSequencePath';
import { sendFoldSequenceToEdit, type FoldHandOffDeps } from './foldHandOffs';
import { foldHandOffBlockedWords } from './foldHandOffWords';
import { useFoldImportUiStore } from './foldImportUiStore';
import type { FoldHandOffBlock } from './foldLandedPath';

/** A Fold io verb, as the menu's table names it. */
export type FoldIoCommand =
  | { readonly kind: 'draw-pattern' }
  | { readonly kind: 'import-cp' }
  | { readonly kind: 'import-sample'; readonly sample: FoldSampleId }
  | { readonly kind: 'start-from-edit-folded-figure' }
  | { readonly kind: 'send-to-edit' }
  /** Open the export window: where it opens by itself, or on the `tab` the verb names. */
  | { readonly kind: 'export'; readonly tab?: FoldExportTab; readonly scope?: PaperExportScope };

const blocked = (why: FoldHandOffBlock) =>
  toast.error(foldHandOffBlockedWords(i18n.t.bind(i18n), why));

/** The app's bindings for Send to Edit, made as the verb runs. */
export function foldHandOffDeps(): FoldHandOffDeps {
  return {
    session: foldSession(),
    t: i18n.t.bind(i18n),
    title: () => shownFoldTitle(useWorkspaceStore.getState()),
    blocked,
    sendToEdit: async (payload) => {
      const store = useWorkspaceStore.getState();
      // The Edit pattern first, so the merge has a document to land in, as every Send to Edit does.
      await store.ensureEditCreasePattern();
      const sent = await useWorkspaceStore.getState().importAddOristudioCpText(payload);
      if (sent) useLayoutStore.getState().activatePanel('crease-pattern');
      return sent;
    },
    openSentFigure: (sent) => openSentFoldedFigure(sent, i18n.t.bind(i18n)),
    sentToEdit: trackFoldSequenceSentToEdit,
  };
}

/** Run a Fold io verb; whether it did what it says. */
export async function runFoldIoCommand(command: FoldIoCommand): Promise<boolean> {
  const imports = useFoldImportUiStore.getState();
  switch (command.kind) {
    case 'draw-pattern':
      // Not awaited: it lasts as long as the window is open.
      void drawFoldPattern();
      return true;
    case 'import-cp':
      imports.open();
      return true;
    case 'import-sample':
      imports.open({ kind: 'sample', sample: command.sample });
      return true;
    case 'start-from-edit-folded-figure':
      imports.open({ kind: 'edit-folded-figure' });
      return true;
    case 'send-to-edit':
      return sendFoldSequenceToEdit(foldHandOffDeps());
    case 'export':
      return openFoldExport(command);
  }
}

/** Open the export window, or say why there is nothing for it to export. */
function openFoldExport({ tab, scope }: Extract<FoldIoCommand, { kind: 'export' }>): boolean {
  const why = foldExportBlock(tab, scope);
  if (why !== null) {
    blocked(why);
    return false;
  }
  const { foldLoadId: loadId } = useWorkspaceStore.getState();
  useFoldExportUiStore.getState().open({ returnFocus: dialogOpener(), loadId, tab, scope });
  return true;
}

/** What the menu bar's rows do not know: whether the path folds, and whether it has the steps asked for. */
function foldExportBlock(tab?: FoldExportTab, scope?: PaperExportScope): FoldHandOffBlock | null {
  const { entries, cursor } = currentFoldPath();
  const path = actionStatus(entries.at(-1)?.status ?? 'pending');
  if (path === 'broken' || path === 'locked') return 'path-broken';
  if (tab !== 'steps') return null;
  if (foldedStepCount(entries) === 0) return 'no-step';
  const upToShown = entries.slice(0, cursor + 1);
  return scope === 'this' && foldedStepCount(upToShown) === 0 ? 'sheet-on-screen' : null;
}
