import { useState, type DragEvent as ReactDragEvent, type DragEventHandler } from 'react';
import { dragCarriesFiles } from '../../lib/fileDrop';
import { pickedFileFromFile, type PickedFile } from '../../platform/fileService';

export interface DialogFileDrop {
  /** Files are being dragged over the dialog. */
  readonly dragging: boolean;
  /** The dialog's, on its frame (`ModalFrame`). */
  readonly dropHandlers: {
    readonly onDragOver: DragEventHandler<HTMLElement>;
    readonly onDragLeave: DragEventHandler<HTMLElement>;
    readonly onDrop: DragEventHandler<HTMLElement>;
  };
}

/**
 * Files dropped anywhere on a dialog, in the order the platform gave them. The
 * dialog has to take them: it covers the workspace, whose own target would
 * otherwise never see the drag, and the browser would open the file in place
 * of the app.
 */
export function useDialogFileDrop(onFiles: (files: readonly PickedFile[]) => void): DialogFileDrop {
  const [dragging, setDragging] = useState(false);

  const onDragOver = (event: ReactDragEvent<HTMLElement>) => {
    if (
      !dragCarriesFiles({
        types: Array.from(event.dataTransfer.types),
        items: event.dataTransfer.items,
      })
    )
      return;
    event.preventDefault();
    event.stopPropagation();
    event.dataTransfer.dropEffect = 'copy';
    setDragging(true);
  };
  const onDragLeave = (event: ReactDragEvent<HTMLElement>) => {
    const into = event.relatedTarget;
    if (!(into instanceof Node) || !event.currentTarget.contains(into)) setDragging(false);
  };
  const onDrop = (event: ReactDragEvent<HTMLElement>) => {
    setDragging(false);
    const files = Array.from(event.dataTransfer.files);
    if (files.length === 0) return;
    event.preventDefault();
    event.stopPropagation();
    onFiles(files.map(pickedFileFromFile));
  };

  return { dragging, dropHandlers: { onDragOver, onDragLeave, onDrop } };
}
