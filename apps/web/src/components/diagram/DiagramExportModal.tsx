import { useCallback, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { BookOpen, FileText, Film, Images } from 'lucide-react';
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
import { DiagramVideoPage } from './DiagramVideoPage';

/** The tabs of {@link DiagramExportPage}. */
const FILES = ['pdf', 'svg', 'steps'] as const;

/**
 * The Diagram's export window (D11), mounted once at the app root and opened by
 * `file.exportDiagram`: a PDF of the pages, the pages as one SVG in spreads, a
 * file for each step, or a video of the steps folding, each a tab. Each opening
 * is a fresh window on the diagram as it is then.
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
  const isVideoNew = useIsVideoNew(video !== null);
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
          badge: isVideoNew ? t('dialogs:diagramExport.newBadge', 'New') : undefined,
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
      {video && <DiagramVideoPage active={tab === video} close={close} />}
    </ExportWindow>
  );
}

const VIDEO_SEEN_KEY = storageKey(STORAGE_KEYS.diagramVideoSeen);

/**
 * Whether the Video tab is still to be pointed out: until it has been opened
 * once on this device. The window it is first opened in points it out to the
 * end, so that no tab changes its width as it is pressed.
 */
function useIsVideoNew(opened: boolean): boolean {
  const [isNew] = useState(() => !readBoolean(VIDEO_SEEN_KEY, false));
  useEffect(() => {
    if (opened) writeBoolean(VIDEO_SEEN_KEY, true);
  }, [opened]);
  return isNew;
}
