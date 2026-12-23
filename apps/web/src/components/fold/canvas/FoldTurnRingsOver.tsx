import { useFoldTurnPending } from '../../../fold/tools/rotate/foldTurnPending';
import { TurnRingsOver, type TurnRingsProps } from '../../paper/TurnRings';

/**
 * The Rotate tool's near rings and their pill over the folded pane, the
 * pill's angle the pending turn's (`foldTurnPending`). The shared rings take
 * that turn as a prop (`TurnRingsOver`); before they moved out of Fold, their
 * pill read it from the store itself (`implementation-plans/pose-floor-rotation.md`,
 * section 3). Only this reads it, so a turn changing renders the rings' near
 * half and their pill, never the pane.
 */
export function FoldTurnRingsOver(props: TurnRingsProps) {
  const turn = useFoldTurnPending((state) => state.turn);
  return <TurnRingsOver {...props} turn={turn} />;
}
