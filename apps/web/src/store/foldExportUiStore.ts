/**
 * Fold's export window (`fold.export` and the menu's `fold.export-*`;
 * `components/fold/export/FoldExportModal.tsx`): it opens on the video.
 */
import { createExportWindowStore, type ExportRequest } from './exportWindowStore';

/** The sequence as a video, a picture of each step, or every step in one FOLD file. */
export type FoldExportTab = 'video' | 'steps' | 'fold';

/**
 * The ones on offer: the window's tabs, and the Fold menu's entries that open
 * them. The step pictures and the FOLD file are out of sight while they are
 * worked on. Everything of theirs is still here; add them to show them again.
 */
export const FOLD_EXPORTS_ON_OFFER: readonly FoldExportTab[] = ['video'];

export type FoldExportRequest = ExportRequest<FoldExportTab>;

export const useFoldExportUiStore = createExportWindowStore<FoldExportTab>(() => 'video');
