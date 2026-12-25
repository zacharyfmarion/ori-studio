import { useCallback, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { FoldVideoPlayer } from '../../../fold/video/foldVideoPlayer';
import {
  foldVideoServices,
  type FoldVideoSentence,
  type FoldVideoServices,
} from '../../../fold/video/foldVideoServices';
import { useFoldVideoUiStore, type FoldVideoRequest } from '../../../fold/video/foldVideoUiStore';
import { useFoldVideoExport } from '../../../fold/video/useFoldVideoExport';
import { focusOwnsArrowKeys } from '../../../keyboard/arrowKeyOwners';
import { focusedByPointer } from '../../../keyboard/focusOrigin';
import { isOpenLayerTarget, isShortcutEditingTarget } from '../../../keyboard/shortcutDispatcher';
import { useWorkspaceStore } from '../../../store/workspaceStore';
import { shownFoldTitle } from '../../../store/workspaceStore/foldState';
import { ClosedWhenLeft } from '../../ClosedWhenLeft';
import { ExportModalFrame } from '../../paperExport/ExportModalFrame';
import { FoldVideoFooter } from './FoldVideoFooter';
import { FoldVideoOptions } from './FoldVideoOptions';
import { FoldVideoPreview } from './FoldVideoPreview';

/**
 * "Export video…" (`fold.export-video`): the shown sequence as an MP4 of its
 * paper folding, with a preview to choose the angle in beside the options.
 * Mounted once at the app root; each opening is a fresh window with a studio
 * of its own, and goes with the sequence and the place it was opened on. The
 * state and the export are `useFoldVideoExport`'s; this is the layout.
 */
export function FoldVideoExportModal({ sentence }: { sentence: FoldVideoSentence }) {
  const { t } = useTranslation();
  const request = useFoldVideoUiStore((state) => state.request);
  const closeRequest = useFoldVideoUiStore((state) => state.closeRequest);
  const loadId = useWorkspaceStore((state) => state.foldLoadId);
  const current = request !== null && request.loadId === loadId;
  useEffect(() => {
    if (request && !current) closeRequest(request.id);
  }, [request, current, closeRequest]);
  return (
    <>
      <ClosedWhenLeft id={request?.id ?? null} onLeft={closeRequest} />
      {current && (
        <FoldVideoExportDialog
          key={request.id}
          request={request}
          makeServices={() => foldVideoServices({ t, sentence })}
        />
      )}
    </>
  );
}

/** The window for one opening; exported for tests, which hand it a studio, a reader and a save of their own. */
export function FoldVideoExportDialog({
  request,
  makeServices,
}: {
  request: FoldVideoRequest;
  makeServices: () => FoldVideoServices;
}) {
  const { t } = useTranslation();
  const closeRequest = useFoldVideoUiStore((state) => state.closeRequest);
  const close = useCallback(() => closeRequest(request.id), [closeRequest, request.id]);
  const [services] = useState(makeServices);
  const [title] = useState(() => shownFoldTitle(useWorkspaceStore.getState()));
  const binding = useFoldVideoExport({ title, close, services });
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
