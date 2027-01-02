import { useCallback, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { BookOpen, FileText, Film, Globe, Images } from 'lucide-react';
import type { DiagramDocument } from '../../diagram/document/diagramDocument';
import type { DiagramExportDependencies } from '../../diagram/export/useDiagramExport';
import { readBoolean, storageKey, STORAGE_KEYS, writeBoolean } from '../../lib/storage';
import {
  useDiagramExportUiStore,
  type DiagramExportRequest,
} from '../../store/diagramExportUiStore';
import { useWorkspaceStore } from '../../store/workspaceStore';
import { ExportWindow } from '../paperExport/ExportWindow';
import { useExportRequest } from '../paperExport/useExportRequest';
import { useLastShown } from '../paperExport/useLastShown';
import { DiagramExportPage } from './DiagramExportPage';
import { DiagramFoldPage } from './DiagramFoldPage';

/** The tabs of {@link DiagramExportPage}. */
const FILES = ['pdf', 'svg', 'steps'] as const;

/**
 * The Diagram's export window (D11), mounted once at the app root and opened by
 * `file.exportDiagram`: a PDF of the pages, the pages as one SVG in spreads, a
 * file for each step, a video of the steps folding, or a web page to fold from,
 * each a tab. Each opening is a fresh window on the diagram as it is then.
 */
export function DiagramExportModal() {
  const diagram = useWorkspaceStore((state) => state.diagram);
  const loadId = useWorkspaceStore((state) => (state.diagram ? state.diagramLoadId : null));
  const request = useExportRequest(useDiagramExportUiStore, loadId);
  if (!request || !diagram) return null;
  return <DiagramExportDialog key={request.id} request={request} diagram={diagram} />;
}

/** The window for one opening; exported for tests, which hand it their own fonts and save. */
export function DiagramExportDialog({
  request,
  diagram,
  dependencies,
}: {
  request: DiagramExportRequest;
  diagram: DiagramDocument;
  dependencies?: DiagramExportDependencies;
}) {
  const { t } = useTranslation();
  const closeRequest = useDiagramExportUiStore((state) => state.closeRequest);
  const close = useCallback(() => closeRequest(request.id), [closeRequest, request.id]);
  // The diagram as it was when the window opened: what the preview shows is what is written.
  const [document] = useState(diagram);
  const { tab } = request;
  const kind = useLastShown(tab, FILES);
  const video = useLastShown(tab, ['video']);
  const webPage = useLastShown(tab, ['web-page']);
  const newBadge = t('dialogs:diagramExport.newBadge', 'New');
  const isVideoNew = useIsNew(VIDEO_SEEN_KEY, video !== null);
  const isWebPageNew = useIsNew(WEB_PAGE_SEEN_KEY, webPage !== null);
  return (
    <ExportWindow
      title={t('dialogs:diagramExport.title', 'Export diagram')}
      request={request}
      store={useDiagramExportUiStore}
      tabs={[
        {
          value: 'pdf',
          label: t('dialogs:diagramExport.pdf', 'PDF'),
          icon: <FileText size={14} aria-hidden="true" />,
        },
        {
          value: 'svg',
          label: t('dialogs:diagramExport.svg', 'SVG'),
          icon: <BookOpen size={14} aria-hidden="true" />,
        },
        {
          value: 'steps',
          label: t('dialogs:diagramExport.stepFiles', 'Step files'),
          icon: <Images size={14} aria-hidden="true" />,
        },
        {
          value: 'video',
          label: t('dialogs:diagramExport.video', 'Video'),
          icon: <Film size={14} aria-hidden="true" />,
          badge: isVideoNew ? newBadge : undefined,
        },
        {
          value: 'web-page',
          label: t('dialogs:diagramExport.webPage', 'Web page'),
          icon: <Globe size={14} aria-hidden="true" />,
          badge: isWebPageNew ? newBadge : undefined,
        },
      ]}
    >
      {kind && (
        <DiagramExportPage
          kind={kind}
          active={tab === kind}
          document={document}
          close={close}
          dependencies={dependencies}
        />
      )}
      {video && (
        <DiagramFoldPage
          page="DiagramVideoExportPage"
          active={tab === video}
          close={close}
          confirm={t('dialogs:foldVideo.confirm', 'Export video')}
          loadFailed={t(
            'dialogs:foldVideo.loadFailed',
            'The video export couldn’t be loaded. Check your connection, then reload Ori Studio.'
          )}
        />
      )}
      {webPage && (
        <DiagramFoldPage
          page="DiagramWebPageExportPage"
          active={tab === webPage}
          close={close}
          confirm={t('dialogs:webPage.confirm', 'Export web page')}
          loadFailed={t(
            'dialogs:webPage.loadFailed',
            'The web page export couldn’t be loaded. Check your connection, then reload Ori Studio.'
          )}
        />
      )}
    </ExportWindow>
  );
}

const VIDEO_SEEN_KEY = storageKey(STORAGE_KEYS.diagramVideoSeen);
const WEB_PAGE_SEEN_KEY = storageKey(STORAGE_KEYS.diagramWebPageSeen);

/**
 * Whether a tab is still to be pointed out: until it has been opened once on
 * this device. The window it is first opened in points it out to the end, so
 * that no tab changes its width as it is pressed.
 */
function useIsNew(seenKey: string, opened: boolean): boolean {
  const [isNew] = useState(() => !readBoolean(seenKey, false));
  useEffect(() => {
    if (opened) writeBoolean(seenKey, true);
  }, [seenKey, opened]);
  return isNew;
}
