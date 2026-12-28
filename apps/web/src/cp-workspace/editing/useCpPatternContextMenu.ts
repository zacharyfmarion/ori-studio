import { useCallback } from 'react';
import { useTranslation } from 'react-i18next';
import type { ContextMenuSurface } from '../../analytics';
import { useCpEditorController } from '../../cp-editor/CpEditorContext';
import type { Point } from '../../lib/geometry';
import {
  contextMenuKeyboardAnchor,
  useContextMenuController,
  type ContextMenuController,
} from '../../menus/context/useContextMenuController';
import type { CpContextMenuRequest } from '../contextMenuTarget';
import {
  cpBlankCanvasMenuItems,
  cpSelectionMenuItems,
  type CpContextMenuDeps,
} from '../contextMenu/cpContextMenuItems';
import { cpHasSelection } from '../contextMenu/cpRightClick';

/** Blank paper, right-clicked. */
export interface CpBlankPress {
  clientX: number;
  clientY: number;
  modelPoint: Point;
}

export interface UseCpPatternContextMenuOptions {
  /** Which screen's menu this is, for analytics. */
  surface: ContextMenuSurface;
  /** Where focus goes when the menu closes. A screen in a dialog needs one, or focus leaves the dialog. */
  returnFocusTo?: () => HTMLElement | null;
  /** Paste with the top-left of what is pasted at `point`. */
  pasteAt: (point: Point) => void;
  /**
   * What the Insert rows do for one press. `deferFocus` is for a row that takes
   * focus itself. Absent on a screen that cannot insert, whose menu then has no
   * such rows.
   */
  insertAt?: (
    press: CpBlankPress,
    deferFocus: () => void
  ) => NonNullable<CpContextMenuDeps['insert']>;
}

export interface CpPatternContextMenu {
  controller: ContextMenuController;
  /** What every builder of rows shares. Read when a menu opens, never in render. */
  menuDeps: () => CpContextMenuDeps;
  /** Opens nothing for a target that is not a pattern's own. */
  onCanvasContextMenu: (request: CpContextMenuRequest) => void;
  /**
   * The `viewport.contextMenu` chord. Returns whether it opened anything, so the
   * shortcut runtime can let the chord fall through when it did not.
   */
  openFromKeyboard: (container: HTMLElement | null) => boolean;
}

/** The menus every canvas with a crease pattern on it has: the selection's, and blank paper's. */
export function useCpPatternContextMenu({
  surface,
  returnFocusTo,
  pasteAt,
  insertAt,
}: UseCpPatternContextMenuOptions): CpPatternContextMenu {
  const { t } = useTranslation();
  const editor = useCpEditorController();
  const controller = useContextMenuController(surface, { returnFocusTo });

  const menuDeps = useCallback(
    (): CpContextMenuDeps => ({ t, action: controller.actionContext() }),
    [controller, t]
  );

  const onCanvasContextMenu = useCallback(
    ({ target, clientX, clientY }: CpContextMenuRequest) => {
      if (target.kind === 'blank') {
        const modelPoint = target.modelPoint;
        controller.request({
          clientX,
          clientY,
          targetKind: 'empty',
          // The canvas raises this target only with nothing selected.
          hasSelection: false,
          build: () =>
            cpBlankCanvasMenuItems({
              ...menuDeps(),
              insert: insertAt?.({ clientX, clientY, modelPoint }, controller.deferFocus),
              // Called directly rather than via `handleMenuAction`, because a
              // destination cannot travel through an id — the cost is that this
              // row is invisible to `command invoked`, which `context menu
              // opened` covers.
              pasteAt: () => pasteAt(modelPoint),
            }),
        });
        return;
      }
      if (target.kind !== 'selection') return;
      controller.request({
        clientX,
        clientY,
        targetKind: 'selection',
        // The canvas only raises this target when something is selected — see
        // `cpRightClickOutcome` — so this is a statement of that, not a guess.
        hasSelection: true,
        build: () => cpSelectionMenuItems(menuDeps()),
      });
    },
    [controller, insertAt, menuDeps, pasteAt]
  );

  const openFromKeyboard = useCallback(
    (container: HTMLElement | null): boolean => {
      const anchor = contextMenuKeyboardAnchor(container);
      if (!anchor) return false;
      // The selection menu, always — a keyboard press has no cursor, so there is
      // no figure or annotation "under" it to prefer. The rows are gated by
      // capability anyway, so with nothing selected this is a menu of greyed
      // verbs that each say what they want, which is a better answer to the
      // chord than nothing happening.
      controller.request({
        ...anchor,
        targetKind: 'selection',
        // The real answer, read at press time. The pointer paths can assert this
        // because the gesture that reached them implies it; a chord cannot, and
        // reporting `true` regardless would quietly make the property useless.
        hasSelection: cpHasSelection(editor.getState().selection),
        source: 'keyboard',
        build: () => cpSelectionMenuItems(menuDeps()),
      });
      return true;
    },
    [controller, editor, menuDeps]
  );

  return { controller, menuDeps, onCanvasContextMenu, openFromKeyboard };
}
