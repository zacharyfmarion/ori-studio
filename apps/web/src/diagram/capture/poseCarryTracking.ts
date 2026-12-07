import {
  trackDiagramPoseCarried,
  type DiagramPoseCarryResult,
  type DiagramPoseCarryVia,
} from '../../analytics';
import type { CarriedFlatPose, PoseCarryAbsence, PoseCarryLookup } from './poseCarry';

const ABSENT: Readonly<Record<Exclude<PoseCarryAbsence, 'first'>, DiagramPoseCarryResult>> = {
  'not-flat': 'not_flat',
  'no-faces': 'no_faces',
  'unknown-turn': 'unknown_turn',
};

/**
 * `diagram pose carried` for a step that started its flat pose afresh: how
 * the carry went, or why there was none. Nothing for a first step, which has
 * no step before it to carry from, or for creases that fold in 3D, which
 * start no flat pose.
 */
export function trackPoseCarry(
  via: DiagramPoseCarryVia,
  lookup: PoseCarryLookup,
  carried: CarriedFlatPose | undefined
): void {
  if (lookup.status === 'none') {
    if (lookup.why !== 'first') trackDiagramPoseCarried(via, ABSENT[lookup.why]);
    return;
  }
  if (!carried) return;
  if (carried.status === 'carried') trackDiagramPoseCarried(via, 'carried', carried.kept);
  else if (carried.why === 'paper-size') trackDiagramPoseCarried(via, 'paper_size');
  else trackDiagramPoseCarried(via, 'too_little_kept', carried.kept);
}
