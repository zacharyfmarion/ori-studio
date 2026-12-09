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
 */
export interface FoldViewVerbs {
  /** Look straight down at the step's face-on view: the cube's Top. */
  topView: () => boolean;
  /**
   * Back to the state's default view, the tilt the pane first turned to (D9);
   * while a 3D turn is pending, the turn view (L28).
   */
  resetView: () => boolean;
  /**
   * Whether Reset view goes to the turn view (`FOLD_TURN_VIEW`), not D9's: at
   * a state a 3D turn landed, and while a turn is pending (L28). `resetView`
   * goes by the same answer. The pane makes new verbs whenever it changes, so
   * the ⋯ menu's rows, built from them, say where Reset view goes.
   */
  readonly resetsToTurnView: boolean;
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

/**
 * The ⋯ menu's 3D view rows, in their order: Top view, Reset view, Face this
 * paper. Reset view's title says where it goes (`resetsToTurnView`).
 */
export function foldViewActions(t: TFunction, verbs: FoldViewVerbs): FoldViewAction[] {
  return [
    {
      id: 'top-view',
      label: t('panels:fold.canvas.view3d.top', 'Top view'),
      title: t(
        'panels:fold.canvas.view3d.topTitle',
        'Look straight down at the model, as the step shows it'
      ),
      run: () => void verbs.topView(),
    },
    {
      id: 'reset-view',
      label: t('panels:fold.canvas.view3d.reset', 'Reset view'),
      title: verbs.resetsToTurnView
        ? t(
            'panels:fold.canvas.view3d.resetTurnTitle',
            'Tilt back to the turned model’s own view, from the front and above'
          )
        : t(
            'panels:fold.canvas.view3d.resetTitle',
            'Tilt back to the step’s own view, toward its newest raised flap'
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
