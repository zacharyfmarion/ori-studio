/**
 * How a step's first picture of a pattern starts, decided once for a step
 * linked to Edit's pattern and one drawn with a pattern of its own: the pose
 * it is captured in, the face its fold holds, and what it is carried on from.
 *
 * Pure: no store, no kernel.
 */
import {
  renderToShowAs,
  spreadStartsFor,
  type DiagramCpRender,
  type DiagramCpSource,
  type DiagramDocument,
  type DiagramShowAs,
} from '../document/diagramDocument';
import { firstLinkPose, type FirstLinkPose } from '../zoom/zoomCapture';
import { poseCarryFor, type PoseCarryLookup } from './poseCarry';
import { asOwn, isOwnHeld, keepStepHold, NEW_LINK_HOLD, type StepHoldRequest } from './stepHold';

const UNTURNED: DiagramCpRender = { mode: 'crease-pattern', rotationDeg: 0 };

export interface FirstPicture {
  readonly render: DiagramCpRender;
  readonly hold: StepHoldRequest;
  /** For a step shown folded, where the step before left the paper, or why that is not known. */
  readonly carry: PoseCarryLookup | null;
}

/**
 * A step's first picture, shown as `way`: at no turn, folded where the step
 * before left the paper. An enlarged step's shown as its run is in its run
 * source's turn (`firstLinkPose`); shown another way, it starts whole
 * (`landSeededFrame`). `onSheet` answers whether a step's sheet is the one
 * pictured, and `picks` whose spots its fold follows: its sheet's, picked in
 * Edit, or, for a pattern of the step's own, only the step's. `stepId` is in
 * `document`, whose steps before it are what is asked.
 */
export function firstPicture(
  document: DiagramDocument,
  stepId: string,
  way: DiagramShowAs,
  onSheet: (source: DiagramCpSource) => boolean,
  picks: 'sheet' | 'step' = 'sheet'
): FirstPicture {
  const spread = spreadStartsFor(document, stepId).any;
  const run = firstLinkPose(document, stepId, way, spread);
  return {
    render: renderToShowAs({ render: run?.render ?? UNTURNED }, way, spread),
    hold: firstHold(run, onSheet, picks),
    carry: run === null && way === 'folded' ? poseCarryFor(document, stepId) : null,
  };
}

/**
 * How a step's first picture holds its fold: its sheet's face, as a link made
 * now does. But an enlarged step whose turn comes from a step on this same
 * sheet holding a face picked for it alone holds that face too: the turn it
 * copies is that face's, and from its sheet's face the picture would come out
 * turned, or mirrored, against the frame it continues. A pattern of the step's
 * own does not hear of a spot picked in Edit for the sheet, and so holds that
 * as its own too.
 */
function firstHold(
  run: FirstLinkPose | null,
  onSheet: (source: DiagramCpSource) => boolean,
  picks: 'sheet' | 'step'
): StepHoldRequest {
  const from = run?.from;
  if (from?.kind !== 'cp') return NEW_LINK_HOLD;
  const held = picks === 'step' ? asOwn(from.held) : from.held;
  return isOwnHeld(held) && onSheet(from) ? keepStepHold({ held }) : NEW_LINK_HOLD;
}
