/**
 * Room on the stage: how much of it there is beside what lies over it, and how
 * much smaller a picture is drawn for all of it to stay there. Every size is in
 * the canvas's pixels, and every place from the middle, y down.
 *
 * Pure.
 */
import type { FoldVideoShot, FoldVideoSides, FoldVideoSize } from '../../fold/video/foldVideo';

/** The least room left beside a picture, as a share of the stage's shorter side. */
const BESIDE = 0.03;

/** What something that lies over the right of it leaves of a stage: the left of it, as tall. */
export const freeOf = ({ width, height }: FoldVideoSize, covered: number): FoldVideoSize => ({
  width: Math.max(1, width - covered),
  height,
});

/** What a shot of some places takes up; `places` are `x, y, z` of each. */
export function boxOf(
  { rotation, centre, scale, principal }: FoldVideoShot,
  places: ArrayLike<number>
): FoldVideoSides {
  const [a, b, c, d, e, f] = rotation;
  const box = { left: Infinity, right: -Infinity, top: Infinity, bottom: -Infinity };
  for (let k = 0; k < places.length; k += 3) {
    const [x, y, z] = [
      places[k]! - centre[0],
      places[k + 1]! - centre[1],
      places[k + 2]! - centre[2],
    ];
    const across = (a * x + b * y + c * z) * scale + principal[0];
    const down = principal[1] - (d * x + e * y + f * z) * scale;
    box.left = Math.min(box.left, across);
    box.right = Math.max(box.right, across);
    box.top = Math.min(box.top, down);
    box.bottom = Math.max(box.bottom, down);
  }
  return box;
}

/** How much smaller a picture is for all of it to stay on the stage, as it shrinks toward the middle. */
export function roomFor({ left, right, top, bottom }: FoldVideoSides, size: FoldVideoSize): number {
  const beside = BESIDE * Math.min(size.width, size.height);
  const [across, down] = [size.width / 2 - beside, size.height / 2 - beside];
  return Math.min(1, across / Math.max(-left, right), down / Math.max(-top, bottom));
}
