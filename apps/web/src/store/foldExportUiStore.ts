/**
 * Fold's export window (`fold.export` and the menu's `fold.export-*`;
 * `components/fold/export/FoldExportModal.tsx`): it opens on the video.
 */
import { createExportWindowStore, type ExportRequest } from './exportWindowStore';

/** The sequence as a video, a picture of each step, or every step in one FOLD file. */
export type FoldExportTab = 'video' | 'steps' | 'fold';

export type FoldExportRequest = ExportRequest<FoldExportTab>;

export const useFoldExportUiStore = createExportWindowStore<FoldExportTab>(() => 'video');
