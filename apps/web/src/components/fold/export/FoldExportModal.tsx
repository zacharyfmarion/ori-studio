import { useCallback } from 'react';
import { useTranslation } from 'react-i18next';
import { File, Film, Images } from 'lucide-react';
import { foldedStepCount } from '../../../fold/sequence/foldSequencePath';
import { useFoldPath } from '../../../fold/sequence/useFoldPath';
import {
  FOLD_EXPORTS_ON_OFFER,
  useFoldExportUiStore,
  type FoldExportRequest,
  type FoldExportTab,
} from '../../../store/foldExportUiStore';
import { useWorkspaceStore } from '../../../store/workspaceStore';
import { ExportWindow, type ExportWindowTab } from '../../paperExport/ExportWindow';
import { useExportRequest } from '../../paperExport/useExportRequest';
import { useLastShown } from '../../paperExport/useLastShown';
import { FoldVideoExportPage, type FoldVideoSubject } from '../video/FoldVideoExportPage';
import { FoldFilePage } from './FoldFilePage';
import { FoldStepFilesPage } from './FoldStepFilesPage';

/**
 * Fold's export window, mounted once at the app root and opened by
 * `fold.export` and the menu's `fold.export-*`: the shown sequence as a video,
 * a picture of each step or one FOLD file, each a tab where it is on offer
 * (`FOLD_EXPORTS_ON_OFFER`).
 */
export function FoldExportModal({
  video,
}: {
  /** What its video is of: handed in, with the Diagram's words and marks for the steps. */
  video: FoldVideoSubject;
}) {
  const loadId = useWorkspaceStore((state) => state.foldLoadId);
  const request = useExportRequest(useFoldExportUiStore, loadId);
  return request && <FoldExportDialog key={request.id} request={request} video={video} />;
}

function FoldExportDialog({
  request,
  video,
}: {
  request: FoldExportRequest;
  video: FoldVideoSubject;
}) {
  const { t } = useTranslation();
  const closeRequest = useFoldExportUiStore((state) => state.closeRequest);
  const close = useCallback(() => closeRequest(request.id), [closeRequest, request.id]);
  const steps = foldedStepCount(useFoldPath().entries);
  const { tab, scope } = request;
  const shown = {
    video: useLastShown(tab, ['video']),
    steps: useLastShown(tab, ['steps']),
    fold: useLastShown(tab, ['fold']),
  };
  const tabs: ExportWindowTab<FoldExportTab>[] = [
    {
      value: 'video',
      label: t('dialogs:diagramExport.video', 'Video'),
      icon: <Film size={14} aria-hidden="true" />,
    },
    {
      value: 'steps',
      label: t('dialogs:diagramExport.stepFiles', 'Step files'),
      icon: <Images size={14} aria-hidden="true" />,
    },
    {
      value: 'fold',
      label: t('dialogs:foldExport.fold', 'FOLD'),
      icon: <File size={14} aria-hidden="true" />,
    },
  ];
  return (
    <ExportWindow
      title={t('dialogs:foldExport.title', 'Export sequence')}
      request={request}
      store={useFoldExportUiStore}
      tabs={tabs.filter(
        ({ value }) =>
          FOLD_EXPORTS_ON_OFFER.includes(value) &&
          // A sequence that only turns the paper has no step to draw.
          (value !== 'steps' || steps > 0)
      )}
    >
      {shown.video && (
        <FoldVideoExportPage subject={video} active={tab === 'video'} close={close} />
      )}
      {shown.steps && (
        // Asked for one step from the menu bar with every step on show, or the other way round: afresh.
        <FoldStepFilesPage key={scope} scope={scope} active={tab === 'steps'} close={close} />
      )}
      {shown.fold && <FoldFilePage steps={steps} active={tab === 'fold'} close={close} />}
    </ExportWindow>
  );
}
