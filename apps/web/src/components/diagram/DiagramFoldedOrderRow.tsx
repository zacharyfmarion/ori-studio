/**
 * The Folded layer order row of the Step pane's Pose section
 * (`implementation-plans/simulated-folded-order.md`): for a step shown Simulated,
 * whether its layers are drawn in the order the finished fold stacks them in, and
 * while they are, Edit…, which opens the Layer order dialog on that order.
 *
 * The switch is the live view's (`useSimulatedFoldedOrder`), which draws the order
 * and saves the step in it; this draws it, held at what the step says while that
 * view is not up.
 */
import type { TFunction } from 'i18next';
import { useTranslation } from 'react-i18next';
import type { DiagramStepLayerOrderRow } from '../../diagram/actions/diagramStepLayerOrderActions';
import { useSimulatedOrderSwitch } from '../../diagram/capture/openLinkedPose';
import type { NoFoldedOrder } from '../../diagram/capture/stepFoldedOrder';
import { useWorkspaceStore } from '../../store/workspaceStore';
import { LayerOrderEntry } from '../paper/LayerOrderRow';
import { ToggleRow } from '../ui/fieldRows';

export function DiagramFoldedOrderRow({
  stepId,
  stored,
  layerOrder = null,
}: {
  stepId: string;
  /** The setting as the step keeps it. */
  stored: boolean;
  /** The way into the Layer order dialog on that order, and what the step's own holds; none while it is off. */
  layerOrder?: DiagramStepLayerOrderRow | null;
}) {
  const { t } = useTranslation();
  const readOnly = useWorkspaceStore((state) => state.diagramReadOnly);
  const live = useSimulatedOrderSwitch(stepId);
  const on = live?.on ?? stored;
  const why = live?.why ?? null;
  // Never held on: a step whose creases changed since may have no order to be drawn in any more.
  const refused = !on && (why === 'spatial' || why === 'none');
  // Of the order it is drawn in, so not where the fold has none.
  const chosen = on && !why ? layerOrder : null;
  return (
    <ToggleRow
      label={t('panels:diagram.pose.foldedLayerOrder', 'Folded layer order')}
      help={t(
        'panels:diagram.pose.foldedLayerOrderHelp',
        'Stacks the layers the way the finished fold does, even where the simulated paper passes through itself.'
      )}
      // Its line kept while there is nothing to say: the reason can come with the view, or a press.
      note={why ? noOrderNote(t, why) : (chosen?.note?.text ?? '')}
      noteKind={why ? 'reason' : 'status'}
      checked={on}
      disabled={readOnly || !live}
      refused={refused}
      action={chosen && <LayerOrderEntry entry={chosen.edit} />}
      onChange={(next) => live?.set(next)}
    />
  );
}

function noOrderNote(t: TFunction, why: NoFoldedOrder): string {
  switch (why) {
    case 'spatial':
      return t('panels:diagram.layerOrder.needsFlat', 'Layer order works on flat folds');
    case 'none':
      return t('panels:diagram.pose.noSolution', 'This fold has no layer order');
    case 'unread':
      return t(
        'panels:diagram.layerOrder.noOrder',
        'Layer order couldn’t be determined for this step'
      );
  }
}
