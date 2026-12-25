import { useCallback, useEffect, useState } from 'react';
import type { TFunction } from 'i18next';
import { useTranslation } from 'react-i18next';
import type { FoldVideoPlayer } from '../../../fold/video/foldVideoPlayer';
import type { FoldVideoServices } from '../../../fold/video/foldVideoServices';
import { useFoldVideoUiStore, type FoldVideoRequest } from '../../../fold/video/foldVideoUiStore';
import { useFoldVideoExport } from '../../../fold/video/useFoldVideoExport';
import { focusOwnsArrowKeys } from '../../../keyboard/arrowKeyOwners';
import { focusedByPointer } from '../../../keyboard/focusOrigin';
import { isOpenLayerTarget, isShortcutEditingTarget } from '../../../keyboard/shortcutDispatcher';
import type { DocumentPaperStyle } from '../../../lib/paper/documentPaperStyle';
import { useWorkspaceStore } from '../../../store/workspaceStore';
import type { WorkspaceState } from '../../../store/workspaceStore/types';
import { ExportModalFrame } from '../../paperExport/ExportModalFrame';
import { FoldVideoFooter } from './FoldVideoFooter';
import { FoldVideoOptions } from './FoldVideoOptions';
import { FoldVideoPreview } from './FoldVideoPreview';

/**
 * What a workspace makes a video of: its sequence, or the diagram. Handed in
 * from `workspaces/`, since Fold does not import the Diagram.
 */
export interface FoldVideoSubject {
  /** Which one is open, as a request names it; null when there is none. */
  loadId: (state: WorkspaceState) => number | null;
  /** The file is named after it. */
  title: (state: WorkspaceState) => string;
  /** The paper style it is kept in. */
  style: (state: WorkspaceState) => DocumentPaperStyle;
  services: (t: TFunction) => FoldVideoServices;
}

/**
 * "Export video…" (`fold.export-video`, `file.exportDiagramVideo`): the shown
 * sequence or the diagram as an MP4 of its paper folding, with a preview beside
 * the options. Each opening is a fresh window with a studio of its own, and goes
 * when another sequence or diagram takes the place of the one it was opened on.
 */
export function FoldVideoExportModal({
  request,
  subject,
}: {
  request: FoldVideoRequest;
  subject: FoldVideoSubject;
}) {
  const closeRequest = useFoldVideoUiStore((state) => state.closeRequest);
  const close = useCallback(() => closeRequest(request.id), [closeRequest, request.id]);
  const isThere = useWorkspaceStore((state) => subject.loadId(state) === request.loadId);
  useEffect(() => {
    if (!isThere) close();
  }, [isThere, close]);
  if (!isThere) return null;
  return (
    <FoldVideoExportDialog key={request.id} request={request} subject={subject} close={close} />
  );
}

/** The window for one opening. The state and the export are `useFoldVideoExport`'s; this is the layout. */
function FoldVideoExportDialog({
  request,
  subject,
  close,
}: {
  request: FoldVideoRequest;
  subject: FoldVideoSubject;
  close: () => void;
}) {
  const { t } = useTranslation();
  const [services] = useState(() => subject.services(t));
  const title = useWorkspaceStore(subject.title);
  const style = useWorkspaceStore(subject.style);
  const binding = useFoldVideoExport({ source: request.source, title, style, close, services });
  const { player, work, dismiss, exportNow } = binding;
  const onKeyDown = useCallback((event: KeyboardEvent) => runPlayerKey(event, player), [player]);

  return (
    <ExportModalFrame
      title={t('dialogs:foldVideo.title', 'Export video')}
      onClose={dismiss}
      onSubmit={() => void exportNow()}
      busy={work === 'saving'}
      // A press beside the window would throw away the minutes an export can take.
      closeOnBackdrop={work === null}
      returnFocus={request.returnFocus}
      onKeyDown={onKeyDown}
      preview={<FoldVideoPreview binding={binding} />}
      options={<FoldVideoOptions binding={binding} />}
      footer={<FoldVideoFooter binding={binding} />}
    />
  );
}

/**
 * Space plays and pauses, ← and → go a step back and on, wherever focus is
 * but on a control that uses the key itself: a button or a color the keyboard
 * reached keeps its Space, a slider its arrows, an open list every key.
 */
function runPlayerKey(event: KeyboardEvent, player: FoldVideoPlayer): void {
  if (event.metaKey || event.ctrlKey || event.altKey || event.shiftKey) return;
  const focus = event.target instanceof Element ? event.target : null;
  if (isOpenLayerTarget(focus)) return;
  if (event.key === ' ') {
    const control = focus?.closest('button, input[type="color"]') ?? null;
    if (control && !focusedByPointer(control)) return;
    event.preventDefault();
    if (!event.repeat) player.toggle();
  } else if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
    if (isShortcutEditingTarget(focus) || focusOwnsArrowKeys(focus)) return;
    event.preventDefault();
    player.skip(event.key === 'ArrowLeft' ? -1 : 1);
  }
}
