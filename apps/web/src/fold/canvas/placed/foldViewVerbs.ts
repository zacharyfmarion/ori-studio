import type { TFunction } from 'i18next';

/**
 * The folded pane's 3D view verbs (`implementation-plans/fold-3d-folds.md`,
 * "View controls"): what the viewport toolbar's ⋯ menu and the shortcut
 * registry's keys run, and the menu's rows for them.
 *
 * The keys reach the verbs through the one registration below, as the
 * canvas's tool keys reach `foldCanvasVerbs` (`useFoldCanvasShortcuts`): no
 * listener on the pane, so they work wherever focus is. Each answers whether
 * it did anything, so on a flat state (none registered) the key falls
 * through.
 *
 * Home is the front view: the held face upright and facing you, straight on,
 * as the step shows it (`implementation-plans/fold-3d-hold-still.md`, L15).
 * Its action id (`top-view`) and shortcut id (`fold.topView`) keep the names
 * they had when it looked down on a table, so no binding or test id breaks.
 */
export interface FoldViewVerbs {
  /** Look straight at the held face, as the step shows it: the cube's Front. */
  frontView: () => boolean;
  /** Back to the state's default view, the one the pane first turned to (L9). */
  resetView: () => boolean;
  /** Turn to look straight at the paper under the pointer. */
  facePaper: () => boolean;
}

let registered: FoldViewVerbs | null = null;

/** Register the verbs of the 3D state on screen; the returned function takes them back. */
export function registerFoldViewVerbs(verbs: FoldViewVerbs): () => void {
  registered = verbs;
  return () => {
    if (registered === verbs) registered = null;
  };
}

/** The 3D view verbs, while a 3D state is on screen; null otherwise. */
export function foldViewVerbs(): FoldViewVerbs | null {
  return registered;
}

/** One of the ⋯ menu's 3D view rows: React-free, as `foldedFigureActions` are. */
export interface FoldViewAction {
  id: 'top-view' | 'reset-view' | 'face-paper';
  label: string;
  title: string;
  run: () => void;
}

/** The ⋯ menu's 3D view rows, in their order: Front view, Reset view, Face this paper. */
export function foldViewActions(t: TFunction, verbs: FoldViewVerbs): FoldViewAction[] {
  return [
    {
      id: 'top-view',
      label: t('panels:fold.canvas.view3d.front', 'Front view'),
      title: t(
        'panels:fold.canvas.view3d.frontTitle',
        'Look straight at the held face, as the step shows it'
      ),
      run: () => void verbs.frontView(),
    },
    {
      id: 'reset-view',
      label: t('panels:fold.canvas.view3d.reset', 'Reset view'),
      title: t(
        'panels:fold.canvas.view3d.resetTitle',
        'Turn to the step’s own view: straight on, or angled toward its newest raised flap'
      ),
      run: () => void verbs.resetView(),
    },
    {
      id: 'face-paper',
      label: t('panels:fold.canvas.view3d.facePaper', 'Face this paper'),
      title: t(
        'panels:fold.canvas.view3d.facePaperTitle',
        'Turn to look straight at the paper under the pointer'
      ),
      run: () => void verbs.facePaper(),
    },
  ];
}
