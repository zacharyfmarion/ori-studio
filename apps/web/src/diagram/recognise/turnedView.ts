/**
 * How the diagram has the model lying once the reader has done what its cards
 * say. A picture shows paper turned so before it shows what was folded since.
 *
 * Pure.
 */
import { multiplyMat3, type Mat3 } from '@treemaker/origami-simulator';
import type { FoldView } from '../../fold/engine/foldEngineWire';
import type { TurnKind } from '../../lib/steps/turn';
import { cardsOnTable } from '../capture/spatialPoseCarry';

/**
 * The view of a flat state that is seen with `rotation` (`foldHomeRotation`)
 * and then turned by `cards`: the nearest there is, for one that a camera
 * looks at from an angle.
 */
export function turnedView(rotation: Mat3, cards: readonly TurnKind[]): FoldView {
  const [xx, xy, , yx, yy, , , , toward] = multiplyMat3(cardsOnTable(cards), rotation);
  return toward < 0
    ? { flipped: true, rotation: Math.atan2(-xy - yx, yy - xx) }
    : { flipped: false, rotation: Math.atan2(yx - xy, xx + yy) };
}
