/**
 * Some of a diagram's steps, for a page of those alone: the first of them
 * starts with the paper that the steps before it leave.
 *
 * Pure.
 */
import {
  composeFrameMotion,
  foldFrameMotionOf,
  FOLD_NO_MOTION,
  type FoldFrameMotion,
} from '../../fold/canvas/placed/foldPlacedViews';
import { applyMat3 } from '../../fold/canvas/placed/foldPlacedCamera';
import type { FoldMovingPaper, FoldStill } from '../../fold/engine/foldEngineMotionWire';
import { restingAt } from '../player/layerWays';
import type { DiagramReading, StepReading } from './readDiagram';
import { layersOfPaper } from './recordLayers';

/** The steps from `first` up to `end`, which are places in the script. */
export function chooseSteps(
  { script, steps }: DiagramReading,
  first: number,
  end: number
): DiagramReading {
  const [starts, ...others] = steps.slice(first, end);
  return {
    script: { ...script, steps: script.steps.slice(first, end) },
    steps: starts ? [startingWith(starts, leftBy(steps.slice(0, first))), ...others] : [],
  };
}

function startingWith(step: StepReading, left: FoldStill | null): StepReading {
  const { read, spread, opens } = step;
  // Nothing comes before it that it could be apart from.
  const alone = { ...step, apart: false };
  if (read.opening !== undefined || !left) return alone;
  const { paper } = left;
  const before = spread.before ?? (opens && layersOfPaper(opens, { paper, atEnd: true }));
  return { ...alone, read: { ...read, opening: left }, spread: { ...spread, before } };
}

/** The paper as these steps leave it, in the frame of the state that they come to. */
function leftBy(steps: readonly StepReading[]): FoldStill | null {
  let left: { paper: FoldMovingPaper; frame: FoldFrameMotion; view: FoldStill['view'] } | null =
    null;
  for (const { opening, legs } of steps.map(({ read }) => read)) {
    if (opening !== undefined) left = opening && { ...opening, frame: FOLD_NO_MOTION };
    for (const { paper, cut, landing, goal_view: view } of legs) {
      const landed = foldFrameMotionOf(landing);
      // One that jumps is given as it lies in the state it comes to.
      if (paper) left = { paper, frame: cut ? FOLD_NO_MOTION : landed, view };
      else if (left) left = { ...left, frame: composeFrameMotion(left.frame, landed), view };
    }
  }
  if (!left) return null;
  const { frame, view } = left;
  const paper = restingAt(left.paper, true);
  const { places } = paper;
  for (let k = 0; k < places.length; k += 3) {
    const turned = applyMat3(frame.r, [places[k]!, places[k + 1]!, places[k + 2]!]);
    turned.forEach((place, axis) => {
      places[k + axis] = place + frame.t[axis]!;
    });
  }
  return { view, paper };
}
