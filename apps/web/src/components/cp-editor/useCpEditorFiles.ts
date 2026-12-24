import { useSyncExternalStore } from 'react';
import { useTranslation } from 'react-i18next';
import type { CpEditorOpening } from '../../cp-editor/cpEditorGateway';
import { creasePatternFilePicker } from '../../lib/fileFormats';
import { getFileService, type PickedFile } from '../../platform/fileService';
import { useDialogFileDrop, type DialogFileDrop } from '../ui/useDialogFileDrop';
import { usePrivateCpEditor } from './usePrivateCpEditor';

export interface CpEditorFiles extends DialogFileDrop {
  /** A pattern can be taken in now. While not, a file dropped on the window goes nowhere. */
  readonly ready: boolean;
  /** Pick a file, inside the press a browser asks for. */
  readonly browse: () => void;
}

/** Files taken in by the editor's window: picked, or dropped anywhere on it. */
export function useCpEditorFiles({
  editor,
  committing,
  importing,
}: CpEditorOpening): CpEditorFiles {
  const { t } = useTranslation();
  const { busy } = useSyncExternalStore(committing.subscribe, committing.getState);
  const open = usePrivateCpEditor(editor, ({ engine, opening }) => !opening && engine !== 'lost');
  const ready = open && !busy;
  const take = (files: readonly PickedFile[]) => {
    if (ready) void importing.openFiles(files);
  };
  const drop = useDialogFileDrop(take);
  return {
    dragging: drop.dragging && ready,
    dropHandlers: drop.dropHandlers,
    ready,
    browse: () => {
      if (!ready) return;
      const picker = creasePatternFilePicker(
        t('dialogs:foldImport.pickTitle', 'Import Crease Pattern')
      );
      void getFileService()
        .openBinaryFiles({ ...picker, multiple: false })
        .then((files) => files && importing.openFiles(files));
    },
  };
}
