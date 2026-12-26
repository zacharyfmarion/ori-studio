import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { foldStepsTarget } from '../../../fold/io/foldHandOffs';
import { exportPaperStyle } from '../../../lib/paperStyleSettings';
import { reportError } from '../../../monitoring';
import type { PaperExportScope } from '../../../paperExport/paperExportTarget';
import { useSettingsStore } from '../../../store/settingsStore';
import { useWorkspaceStore } from '../../../store/workspaceStore';
import { foldSession } from '../../../store/workspaceStore/foldSession';
import { shownFoldTitle } from '../../../store/workspaceStore/foldState';
import { usePaperExportPage } from '../../paperExport/usePaperExportPage';
import { PreviewDialogPage } from '../../ui/PreviewDialog';

/** The Step files tab of Fold's export window: the crease pattern of each step, or of the one on screen. */
export function FoldStepFilesPage({
  scope,
  active,
  close,
}: {
  scope: PaperExportScope;
  active: boolean;
  close: () => void;
}) {
  const { t } = useTranslation();
  // The steps as they were when the tab was first shown. They hold nothing to let go of.
  const [request] = useState(() => ({
    target: foldStepsTarget({
      session: foldSession(),
      t,
      title: shownFoldTitle(useWorkspaceStore.getState()),
      exportStyle: exportPaperStyle(useSettingsStore.getState().paperStyle),
      failed: (cause) => reportError(cause, { surface: 'fold:export-steps' }),
    }),
    format: null,
    scope,
  }));
  const { page } = usePaperExportPage(request, close, {
    active,
    lead: t('dialogs:diagramExport.stepsHint', 'A picture of each step, for a layout of your own.'),
  });
  return <PreviewDialogPage active={active} {...page} />;
}
