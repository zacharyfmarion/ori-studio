import { useCallback, useState } from 'react';
import type { TFunction } from 'i18next';
import { useTranslation } from 'react-i18next';
import type { FoldVideoPlayer } from '../../../fold/video/foldVideoPlayer';
import type { FoldVideoServices } from '../../../fold/video/foldVideoServices';
import type { FoldVideoSource } from '../../../fold/video/foldVideoSettings';
import { useFoldVideoExport } from '../../../fold/video/useFoldVideoExport';
import { focusOwnsArrowKeys } from '../../../keyboard/arrowKeyOwners';
import { focusedByPointer } from '../../../keyboard/focusOrigin';
import { isOpenLayerTarget, isShortcutEditingTarget } from '../../../keyboard/shortcutDispatcher';
import type { DocumentPaperStyle } from '../../../lib/paper/documentPaperStyle';
import { useWorkspaceStore } from '../../../store/workspaceStore';
import type { WorkspaceState } from '../../../store/workspaceStore/types';
import { PreviewDialogPage } from '../../ui/PreviewDialog';
import { FoldVideoFooter } from './FoldVideoFooter';
import { FoldVideoOptions } from './FoldVideoOptions';
import { FoldVideoPreview } from './FoldVideoPreview';

/**
 * What a workspace makes a video of: its sequence, or the diagram. Handed in
 * from `workspaces/`, since Fold does not import the Diagram.
 */
export interface FoldVideoSubject {
  source: FoldVideoSource;
  /** The file is named after it. */
  title: (state: WorkspaceState) => string;
  /** The paper style it is kept in. */
  style: (state: WorkspaceState) => DocumentPaperStyle;
  services: (t: TFunction) => FoldVideoServices;
}

/**
 * The Video tab of Fold's export window and the Diagram's: the shown sequence
 * or the diagram as an MP4 of its paper folding, with a preview beside the
 * options. Each has a studio of its own, for as long as its window is open. The
 * state and the export are `useFoldVideoExport`'s; this is the layout.
 */
export function FoldVideoExportPage({
  subject,
  active,
  close,
}: {
  subject: FoldVideoSubject;
  active: boolean;
  close: () => void;
}) {
  const { t } = useTranslation();
  const [services] = useState(() => subject.services(t));
  const title = useWorkspaceStore(subject.title);
  const style = useWorkspaceStore(subject.style);
  const binding = useFoldVideoExport({ source: subject.source, title, style, close, services });
  const { player, work, dismiss, exportNow } = binding;
  const onKeyDown = useCallback((event: KeyboardEvent) => runPlayerKey(event, player), [player]);

  return (
    <PreviewDialogPage
      active={active}
      onClose={dismiss}
      onSubmit={() => void exportNow()}
      busy={work === 'saving'}
      working={work !== null}
      onKeyDown={onKeyDown}
      preview={<FoldVideoPreview binding={binding} active={active} />}
      options={<FoldVideoOptions binding={binding} />}
      footer={<FoldVideoFooter binding={binding} />}
    />
  );
}

/**
 * Space plays and pauses, ← and → go a step back and on, wherever focus is
 * but on a control that uses the key itself: a button or a color the keyboard
 * reached keeps its Space, a tab it reached and a slider their arrows, an open
 * list every key.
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
    if (isShortcutEditingTarget(focus)) return;
    const tab = focus?.closest('[role="tab"]') ?? null;
    if (focusOwnsArrowKeys(focus) && !(tab && focusedByPointer(tab))) return;
    event.preventDefault();
    player.skip(event.key === 'ArrowLeft' ? -1 : 1);
  }
}
