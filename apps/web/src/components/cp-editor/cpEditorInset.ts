import type { ViewportInset } from '../../cp-workspace/renderer/camera';
import { freeSpace } from '../../lib/freeSpace';

/**
 * What the window has over its pattern, as an inset that leaves the best free
 * part of `pane`: the foldability panel, the bar and a tool's window.
 */
export function cpEditorInset(pane: HTMLElement): ViewportInset {
  const all = pane.getBoundingClientRect();
  const dialog = pane.closest('[role="dialog"]');
  const covers = [
    ...(dialog?.querySelectorAll(
      '[data-diagnostic-hud], [data-viewport-toolbar], [data-tool-hint-window]'
    ) ?? []),
  ].map((cover) => {
    const { left, top, right, bottom } = cover.getBoundingClientRect();
    // The pills are above the panel.
    return { left, top: cover.matches('[data-diagnostic-hud]') ? all.top : top, right, bottom };
  });
  const free = freeSpace(all, covers);
  return {
    top: free.top - all.top,
    right: all.right - free.right,
    bottom: all.bottom - free.bottom,
    left: free.left - all.left,
  };
}
