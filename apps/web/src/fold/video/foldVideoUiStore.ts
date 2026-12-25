/**
 * Whether the window that exports a video is open (`fold.export-video`,
 * `file.exportDiagramVideo`), and what of.
 *
 * Its own store, as Import CP's is. The macOS menu stays live over the window,
 * so asking for it again changes nothing: a second opening would end an export
 * under way.
 */
import { create } from 'zustand';
import type { FoldVideoSource } from './foldVideoSettings';

export interface FoldVideoRequest {
  /** Distinguishes one opening from the next, so the window starts fresh each time. */
  id: number;
  /** Where focus goes back to when the window closes. */
  returnFocus: HTMLElement | null;
  source: FoldVideoSource;
  /** The `foldLoadId` of the sequence it exports, or the `diagramLoadId` of the diagram. */
  loadId: number;
}

interface FoldVideoUiState {
  request: FoldVideoRequest | null;
  open: (returnFocus: HTMLElement | null, loadId: number, source?: FoldVideoSource) => void;
  /** Close the window only if it is still the one opened as `id`. */
  closeRequest: (id: number) => void;
}

let nextRequestId = 1;

export const useFoldVideoUiStore = create<FoldVideoUiState>()((set, get) => ({
  request: null,
  open: (returnFocus, loadId, source = 'fold') => {
    if (get().request !== null) return;
    set({ request: { id: nextRequestId++, returnFocus, source, loadId } });
  },
  closeRequest: (id) => {
    if (get().request?.id === id) set({ request: null });
  },
}));
