/**
 * Whether the window that exports a video is open (`fold.export-video`), and
 * on which sequence.
 *
 * Its own store, as Import CP's is. The macOS menu stays live over the window,
 * so asking for it again changes nothing: a second opening would end an export
 * under way.
 */
import { create } from 'zustand';

export interface FoldVideoRequest {
  /** Distinguishes one opening from the next, so the window starts fresh each time. */
  id: number;
  /** Where focus goes back to when the window closes. */
  returnFocus: HTMLElement | null;
  /** The `foldLoadId` of the sequence it exports. */
  loadId: number;
}

interface FoldVideoUiState {
  request: FoldVideoRequest | null;
  open: (returnFocus: HTMLElement | null, loadId: number) => void;
  /** Close the window only if it is still the one opened as `id`. */
  closeRequest: (id: number) => void;
}

let nextRequestId = 1;

export const useFoldVideoUiStore = create<FoldVideoUiState>()((set, get) => ({
  request: null,
  open: (returnFocus, loadId) => {
    if (get().request === null) set({ request: { id: nextRequestId++, returnFocus, loadId } });
  },
  closeRequest: (id) => {
    if (get().request?.id === id) set({ request: null });
  },
}));
