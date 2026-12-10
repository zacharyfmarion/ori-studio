import { useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { useOpenPoseTurn } from '../../diagram/capture/openPoseTurn';
import { turnControls } from '../../paper3d/turn/turnFields';
import { TurnFields } from '../paper/TurnFields';

const noRing = () => undefined;

/**
 * Turn Model's three angles in the Step pane's Pose section
 * (`implementation-plans/pose-floor-rotation.md`, section 6, L8): Fold's
 * fields, bound to the turn the step's open 3D view publishes
 * (`openPoseTurn.ts`). The pane mounts them while Turn Model is on for a
 * folded-3d step open in Pose, so they are there from the first frame, held
 * and empty until the view has painted the model it turns; they never pop in
 * as it loads. A field's commit turns the view, and its next rest captures
 * the camera as an orbit's does: fields edited within that rest are one undo
 * step (L3). Each swatch wears its ring's ink on the stage (`ground="stage"`),
 * so a field and its ring match in any theme.
 */
export function DiagramPoseTurnFields({ stepId }: { stepId: string }) {
  const { t } = useTranslation();
  const open = useOpenPoseTurn(stepId);
  const turn = open?.turn ?? null;
  const setRing = open?.setRing ?? noRing;
  const controls = useMemo(() => turnControls(t, turn, setRing, turn === null), [t, turn, setRing]);
  return <TurnFields controls={controls} ground="stage" />;
}
