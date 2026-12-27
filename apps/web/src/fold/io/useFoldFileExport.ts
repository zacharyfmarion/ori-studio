/** The FOLD file of the shown sequence, as its export window makes and saves it. */
import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import { trackFoldSequenceExported } from '../../analytics/trackFoldIo';
import { reportError } from '../../monitoring';
import { getFileService } from '../../platform/fileService';
import { useWorkspaceStore } from '../../store/workspaceStore';
import { foldSession } from '../../store/workspaceStore/foldSession';
import { shownFoldTitle } from '../../store/workspaceStore/foldState';
import { foldFilename, foldSequenceFile } from './foldHandOffs';
import { foldHandOffBlockedWords } from './foldHandOffWords';
import { FoldHandOffBlocked } from './foldLandedPath';

export interface FoldFileExportBinding {
  /** The name the save dialog is offered. */
  filename: string;
  /** Making the file, which closing the window ends, or waiting for the save dialog. */
  work: 'making' | 'saving' | null;
  /** Why the last press of Export saved nothing, in a sentence. */
  error: string | null;
  exportNow: () => Promise<void>;
}

/** `steps` is how many of them fold, for the count of exports. */
export function useFoldFileExport(steps: number, close: () => void): FoldFileExportBinding {
  const { t } = useTranslation();
  const title = useWorkspaceStore(shownFoldTitle);
  const filename = foldFilename(title);
  const [work, setWork] = useState<FoldFileExportBinding['work']>(null);
  const [error, setError] = useState<string | null>(null);

  // Aborted when the window goes: a file still being made is not then offered to a save dialog.
  const aborter = useRef<AbortController | null>(null);
  useEffect(() => {
    const controller = new AbortController();
    aborter.current = controller;
    return () => controller.abort();
  }, []);

  const exportNow = async () => {
    if (work !== null) return;
    const signal = aborter.current?.signal;
    setError(null);
    setWork('making');
    try {
      const contents = await foldSequenceFile(foldSession(), title);
      if (signal?.aborted) return;
      setWork('saving');
      const saved = await getFileService().saveTextFile({
        title: t('dialogs:foldExport.title', 'Export sequence'),
        contents,
        suggestedName: filename,
        extensions: ['fold'],
      });
      // Dismissed: the window is still there for another go.
      if (!saved) return;
      trackFoldSequenceExported(steps);
      toast.success(t('toasts:paperExport.saved', 'Exported {{name}}', { name: saved.name }));
      close();
    } catch (cause) {
      if (cause instanceof FoldHandOffBlocked) {
        setError(foldHandOffBlockedWords(t, cause.why));
        return;
      }
      reportError(cause, { surface: 'fold:export' });
      setError(
        t('dialogs:paperExport.saveFailed', 'Couldn’t export: {{message}}', {
          message: cause instanceof Error ? cause.message : String(cause),
        })
      );
    } finally {
      setWork(null);
    }
  };

  return { filename, work, error, exportNow };
}
