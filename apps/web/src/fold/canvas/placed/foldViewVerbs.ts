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
   * while a 3D turn is pending, the turn view (L28). Where, `resetsTo` says.
   */
  resetView: () => boolean;
  /**
   * Where Reset view goes ({@link FoldResetViewTo}). `resetView` goes by the
   * same answer. The pane makes new verbs whenever it changes, so the ⋯
   * menu's rows, built from them, say where Reset view goes.
   */
  readonly resetsTo: FoldResetViewTo;
  /** Turn to look straight at a paper: the one under the pointer, or in the middle of the view. */
  facePaper: (at: FoldFacePaperAt) => boolean;
}

/**
 * Where Reset view goes: the turn view (`FOLD_TURN_VIEW`) at a state a 3D
 * turn landed and while a turn is pending (L28); otherwise the state's
 * default view (D9), which looks at its newest raised flap, or, with no
 * raised flap to look at, is the top view.
 */
export type FoldResetViewTo = 'turn' | 'flap' | 'top';

/**
 * Which paper Face this paper turns to: the one under the pointer for the
 * key, pressed with the pointer on the picture; the one in the middle of the
 * view for a menu's row, picked with the pointer on the menu, or on touch
 * with no pointer on the picture at all.
 */
export type FoldFacePaperAt = 'pointer' | 'middle';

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
 * paper. Reset view's title says where it goes (`resetsTo`). A row is picked
 * with the pointer on the menu, so Face this paper's faces the paper in the
 * middle of the view.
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
      title: resetViewTitle(t, verbs.resetsTo),
      run: () => void verbs.resetView(),
    },
    {
      id: 'face-paper',
      label: t('panels:fold.canvas.view3d.facePaper', 'Face this paper'),
      title: t(
        'panels:fold.canvas.view3d.facePaperTitle',
        'Turn to look straight at the paper in the middle of the view'
      ),
      run: () => void verbs.facePaper('middle'),
    },
  ];
}

/** Reset view's title: where it goes. */
function resetViewTitle(t: TFunction, to: FoldResetViewTo): string {
  switch (to) {
    case 'turn':
      return t(
        'panels:fold.canvas.view3d.resetTurnTitle',
        'Tilt back to the turned model’s own view, from the front and above'
      );
    case 'flap':
      return t(
        'panels:fold.canvas.view3d.resetTitle',
        'Tilt back to the step’s own view, toward its newest raised flap'
      );
    case 'top':
      return t(
        'panels:fold.canvas.view3d.resetTopTitle',
        'Tilt back to the step’s own view, straight down at the model'
      );
  }
}
