import type { MouseEvent as ReactMouseEvent } from 'react';
import { useTranslation } from 'react-i18next';
import {
  useContextMenuController,
  type ContextMenuController,
} from '../../menus/context/useContextMenuController';
import { simulatorMenuItems } from '../../simulator/simulatorContextMenu';
import { useShortcutStore } from '../../store/shortcutStore';
import type { DiagramSimulatedPose } from './useDiagramSimulatedPose';

/**
 * The context menu on a Simulated step's live view in Pose
 * (`implementation-plans/diagram-pose-simulator-tools.md`, D4): Simulate's
 * rows (`simulatorMenuItems`) — the transport, Restart, Reset View, and Clear
 * Pins and Spring Back while there is something to let go — with no View
 * submenu, whose render settings a step does not keep. Each row runs what its
 * key runs, through Pose's own handlers (`runVerb`), so the two never differ.
 *
 * Only while the simulator runs: the picture shown in its place has no verbs
 * to offer. The rows are built as the menu opens, from the view as it is then.
 * The view's menu, as Simulate's is: not over the tool rail floating on the
 * stage, which in Simulate sits beside its view.
 */
export function useDiagramSimulatedMenu(pose: DiagramSimulatedPose): {
  controller: ContextMenuController;
  onContextMenu: (event: ReactMouseEvent<HTMLElement>) => void;
} {
  const { t } = useTranslation();
  const controller = useContextMenuController('diagram-pose');
  const onContextMenu = (event: ReactMouseEvent<HTMLElement>) => {
    if (event.target instanceof Element && event.target.closest('[role="toolbar"]')) return;
    event.preventDefault();
    if (pose.status !== 'ready') return;
    const { overrides, defaultsSource } = useShortcutStore.getState();
    controller.request({
      clientX: event.clientX,
      clientY: event.clientY,
      targetKind: 'empty',
      hasSelection: false,
      build: () =>
        simulatorMenuItems({
          t,
          shortcuts: { overrides, defaultsSource },
          run: (id) => pose.runVerb(id, 'context-menu'),
          playing: pose.playing,
          settings: null,
          toolVerbs: pose.hand.actions.menu,
        }),
    });
  };
  return { controller, onContextMenu };
}
