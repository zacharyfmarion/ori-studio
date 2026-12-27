/**
 * Whether a workspace's export window is open, and which of its tabs is on
 * show (`components/paperExport/ExportWindow.tsx`). Fold and the Diagram each
 * have one of these.
 *
 * Its own store rather than a command dialog: that host holds one dialog at a
 * time and answers a second request by cancelling the first.
 *
 * A request belongs to what it was opened on (its load), so one that outlives
 * it — a project opened from the desktop's menu bar while the window is up, an
 * Undo back to no diagram — is closed rather than reopened later on another
 * (`useExportRequest`). That menu bar stays live over the window: an export
 * asked for there turns the open window to its tab, but not while a file is
 * being written on another.
 */
import { create, type StoreApi } from 'zustand';
import type { PaperExportScope } from '../paperExport/paperExportTarget';

export interface ExportRequest<Tab extends string> {
  /** Distinguishes one opening from the next, so the window starts fresh each time. */
  id: number;
  /** Where focus goes back to when the window closes. */
  returnFocus: HTMLElement | null;
  /** The `foldLoadId` of the sequence it exports, or the `diagramLoadId` of the diagram. */
  loadId: number;
  tab: Tab;
  /** The steps a tab that asks starts on: all of them, unless the verb that opened it said otherwise. */
  scope: PaperExportScope;
}

export interface ExportWindowState<Tab extends string> {
  request: ExportRequest<Tab> | null;
  /** A file is being made or saved: the window stays on its tab. */
  held: boolean;
  /** Open the window on `tab`, or where it opens by itself; an open one goes to `tab`. */
  open: (
    opening: Pick<ExportRequest<Tab>, 'returnFocus' | 'loadId'> &
      Partial<Pick<ExportRequest<Tab>, 'tab' | 'scope'>>
  ) => void;
  show: (tab: Tab) => void;
  hold: (held: boolean) => void;
  /**
   * Close the window only if it is still the one opened as `id`: a save that
   * finishes after its window was replaced must not close the newer one.
   */
  closeRequest: (id: number) => void;
}

export type ExportWindowStore<Tab extends string> = StoreApi<ExportWindowState<Tab>>;

let nextRequestId = 1;

/** The store of one workspace's window, which opens on `firstTab()` when no tab is asked for. */
export function createExportWindowStore<Tab extends string>(firstTab: () => Tab) {
  return create<ExportWindowState<Tab>>()((set, get) => {
    const turnTo = (tab: Tab, scope?: PaperExportScope) => {
      const { request, held } = get();
      if (!request || held) return;
      set({ request: { ...request, tab, scope: scope ?? request.scope } });
    };
    return {
      request: null,
      held: false,
      open: ({ returnFocus, loadId, tab, scope }) => {
        if (get().request?.loadId === loadId) {
          if (tab !== undefined) turnTo(tab, scope);
          return;
        }
        const opened = { tab: tab ?? firstTab(), scope: scope ?? 'all' };
        set({ request: { id: nextRequestId++, returnFocus, loadId, ...opened }, held: false });
      },
      show: (tab) => turnTo(tab),
      hold: (held) => set({ held }),
      closeRequest: (id) => {
        if (get().request?.id === id) set({ request: null, held: false });
      },
    };
  });
}
