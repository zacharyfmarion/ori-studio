/**
 * Room on the stage: how much smaller a picture is drawn for all of it to stay
 * there, and how far over where something lies over a side of it. Every size is
 * in the canvas's pixels, from its middle, y down.
 *
 * Pure.
 */
import type { FoldVideoShot, FoldVideoSides, FoldVideoSize } from '../../fold/video/foldVideo';

/** The least room left beside a picture, as a share of the stage's shorter side. */
const BESIDE = 0.03;

const clamp = (value: number, low: number, high: number) => Math.min(high, Math.max(low, value));
const besideOf = ({ width, height }: FoldVideoSize) => BESIDE * Math.min(width, height);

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
  const beside = besideOf(size);
  const [across, down] = [size.width / 2 - beside, size.height / 2 - beside];
  return Math.min(1, across / Math.max(-left, right), down / Math.max(-top, bottom));
}

/**
 * Beside what covers the right of the stage: a picture goes over, and is
 * smaller only where it has to be. `boxes` are what it is made up of; none for
 * a close-up, which fills what there is.
 */
export function besideCover(
  boxes: readonly FoldVideoSides[],
  covered: number,
  size: FoldVideoSize
): { zoom: number; x: number } {
  if (covered === 0) return { zoom: 1, x: 0 };
  const beside = besideOf(size);
  const half = Math.min(size.width, size.height) / 2 - beside;
  const left = boxes.length > 0 ? Math.min(...boxes.map((box) => box.left)) : -half;
  const right = boxes.length > 0 ? Math.max(...boxes.map((box) => box.right)) : half;
  const free = Math.max(0.05, size.width - covered - 2 * beside);
  const zoom = Math.min(1, free / Math.max(1, right - left));
  const [low, high] = [
    beside - size.width / 2 - zoom * left,
    size.width / 2 - covered - beside - zoom * right,
  ];
  return { zoom, x: clamp(-covered / 2, Math.min(low, high), Math.max(low, high)) };
}
