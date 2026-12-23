import { useCallback, type MouseEvent as ReactMouseEvent, type RefObject } from 'react';
import { useTranslation } from 'react-i18next';
import { useShortcutStore } from '../store/shortcutStore';
import { useWorkspaceStore } from '../store/workspaceStore';
import {
  contextMenuKeyboardAnchor,
  useContextMenuController,
  type ContextMenuController,
} from '../menus/context/useContextMenuController';
import { diagramPageMenuItems, diagramStepMenuItems } from './actions/diagramContextMenu';
import { diagramPageActions } from './pages/repackActions';
import { addDiagramStep, diagramStepActions } from './useDiagramActions';
import { diagramBatchActions } from './useDiagramBatchActions';

/**
 * The Diagram's context menu: a card's or a page's step verbs, or Add Step on
 * the space between them — and on a flow page in the Pages view, past its
 * steps, the page's verbs (`diagramPageActions.ts`). With no steps, the space
 * around the first one's card is the empty state's, which has links in it, and
 * keeps the browser's own menu. A right-click selects
 * the step it lands on first, so the Step pane and the menu are about the
 * same step — except on a card among several selected, where it keeps them
 * and opens their batch menu (`diagram-batch-step-actions.md`, D8), the verbs
 * the Step pane shows them with.
 *
 * The rows are built when the menu opens, from the store as it is then.
 */
export function useDiagramStepMenu(root: RefObject<HTMLElement | null>): {
  controller: ContextMenuController;
  onContextMenu: (event: ReactMouseEvent<HTMLElement>) => void;
  /** Open the menu for a step from the keyboard, at its card. Whether it opened. */
  openStepMenu: (stepId: string) => boolean;
  /**
   * Open the menu for a step at a point, as a right-click on its card does: a
   * finger's long press on a selected card that let go where it held, which
   * the Steps grid's drag took from the browser (`useStepsGridDrag`, D9).
   */
  openStepMenuAt: (stepId: string, at: { clientX: number; clientY: number }) => void;
} {
  const { t } = useTranslation();
  const controller = useContextMenuController('diagram', {
    returnFocusTo: () => gridFocusTarget(root.current),
  });
  const request = controller.request;

  const requestStepMenu = useCallback(
    (stepId: string, at: { clientX: number; clientY: number }, source: 'pointer' | 'keyboard') => {
      // On a card among several selected: their verbs, the set kept (D8).
      const batch = inSelection(stepId);
      request({
        ...at,
        source,
        targetKind: batch ? 'selection' : 'step',
        hasSelection: true,
        build: () =>
          diagramStepMenuItems(
            batch ? (diagramBatchActions(t, 'menu')?.actions ?? []) : diagramStepActions(stepId, t),
            {
              overrides: useShortcutStore.getState().overrides,
              defaultsSource: useShortcutStore.getState().defaultsSource,
            }
          ),
      });
    },
    [request, t]
  );

  const openStepMenuAt = useCallback(
    (stepId: string, at: { clientX: number; clientY: number }) => {
      if (!inSelection(stepId)) useWorkspaceStore.getState().selectDiagramStep(stepId);
      requestStepMenu(stepId, at, 'pointer');
    },
    [requestStepMenu]
  );

  const onContextMenu = useCallback(
    (event: ReactMouseEvent<HTMLElement>) => {
      // Refused on its way here: a finger's long press the Steps grid took for
      // a drag of the selected cards (Android raises it as the hold ends).
      if (event.defaultPrevented) return;
      const card = (event.target as Element).closest<HTMLElement>('[data-step-id]');
      const stepId = card?.dataset.stepId;
      if (!stepId && !useWorkspaceStore.getState().diagram?.steps.length) return;
      event.preventDefault();
      const at = { clientX: event.clientX, clientY: event.clientY };
      if (stepId) {
        openStepMenuAt(stepId, at);
        return;
      }
      // A press on a page in the Pages view, past its steps: the page's own verbs too.
      const pageIndex = Number(
        (event.target as Element).closest<HTMLElement>('[data-page]')?.dataset.page
      );
      request({
        ...at,
        targetKind: 'empty',
        hasSelection: useWorkspaceStore.getState().diagramSelectedStepId !== null,
        build: () => {
          if (useWorkspaceStore.getState().diagramReadOnly) return [];
          const pageItems = Number.isInteger(pageIndex)
            ? diagramPageMenuItems(diagramPageActions(pageIndex, t, 'context_menu'))
            : [];
          return [
            {
              kind: 'action',
              id: 'add-step',
              label: t('panels:diagram.actions.addStep', 'Add Step'),
              onSelect: () => {
                addDiagramStep();
              },
            },
            ...(pageItems.length > 0 ? [{ kind: 'separator' as const }, ...pageItems] : []),
          ];
        },
      });
    },
    [openStepMenuAt, request, t]
  );

  const openStepMenu = useCallback(
    (stepId: string) => {
      const anchor = contextMenuKeyboardAnchor(stepCard(root.current, stepId));
      if (!anchor) return false;
      requestStepMenu(stepId, anchor, 'keyboard');
      return true;
    },
    [requestStepMenu, root]
  );

  return { controller, onContextMenu, openStepMenu, openStepMenuAt };
}

/** Whether `stepId` is one of several entries selected: its menu is theirs. */
function inSelection(stepId: string): boolean {
  const ids = useWorkspaceStore.getState().diagramSelectedStepIds;
  return ids.length > 1 && ids.includes(stepId);
}

/**
 * The card for a step, in the Steps view under `root`. Compared, not put in a
 * selector: an id read from a file can hold any character a selector would
 * need escaped.
 */
function stepCard(root: HTMLElement | null, stepId: string): HTMLElement | null {
  const cards = root?.querySelectorAll<HTMLElement>('[data-step-id]') ?? [];
  return [...cards].find((element) => element.dataset.stepId === stepId) ?? null;
}

/**
 * Where focus goes back to when the menu closes: the selected card — which a
 * row may have changed (Duplicate selects the copy) — or the grid itself when
 * nothing is selected (Delete took the last step). After a confirmation, the
 * same place, once the dialog closes.
 */
function gridFocusTarget(root: HTMLElement | null): HTMLElement | null {
  const selected = useWorkspaceStore.getState().diagramSelectedStepId;
  return (
    (selected !== null ? stepCard(root, selected) : null) ??
    root?.querySelector<HTMLElement>('[role="listbox"]') ??
    null
  );
}
