/**
 * The export dialog of every paper surface whose workspace has no export
 * window of its own (`ExportWindow`), mounted once at the app root.
 *
 * A surface opens it with a target it has captured (`usePaperExportUiStore`);
 * each opening mounts a fresh dialog, so a draft never leaks from one export
 * into the next. What is in it is `usePaperExportPage`'s.
 */
import { useCallback } from 'react';
import { usePaperExportUiStore, type PaperExportRequest } from '../../store/paperExportUiStore';
import { ExportModalFrame } from './ExportModalFrame';
import { usePaperExportPage } from './usePaperExportPage';

export function PaperExportModal() {
  const request = usePaperExportUiStore((state) => state.request);
  if (!request) return null;
  return <PaperExportDialog key={request.id} request={request} />;
}

function PaperExportDialog({ request }: { request: PaperExportRequest }) {
  const closeRequest = usePaperExportUiStore((state) => state.closeRequest);
  // This dialog only: a save settling after it was replaced leaves the newer one open.
  const close = useCallback(() => closeRequest(request.id), [closeRequest, request.id]);
  const { title, page } = usePaperExportPage(request, close);
  return <ExportModalFrame title={title} returnFocus={request.returnFocus} {...page} />;
}
