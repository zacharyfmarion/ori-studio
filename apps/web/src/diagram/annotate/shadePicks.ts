/**
 * The Shade tool's picks: the corners laid so far, and what the next press
 * does with them — lays another corner, or closes the shade on the ones laid.
 * Pure, as the Angle Bisector's picks are (`angleBisector.ts`): `usePickTool`
 * keeps them, shows them and lays the shade.
 */
import {
  MAX_SHADE_CORNERS,
  MIN_SHADE_CORNERS,
  shadeHasArea,
  type PicturePoint,
} from './annotationModel';

/** What the next press is for: the first corner, another, or another or the close. */
export type ShadeStep = 'shade-first' | 'shade-next' | 'shade-close';

/** Why a close laid nothing: the corners close no area — they lie along one line. */
export type ShadeRefusal = 'no-area';

export function shadeStep(corners: readonly PicturePoint[]): ShadeStep {
  if (corners.length === 0) return 'shade-first';
  return corners.length < MIN_SHADE_CORNERS ? 'shade-next' : 'shade-close';
}

/**
 * Whether a press at `at` closes the shade: on its first corner, within
 * `reach`, once there are corners enough to close.
 */
export function closesShade(
  corners: readonly PicturePoint[],
  at: PicturePoint,
  reach: number
): boolean {
  const first = corners[0];
  return (
    corners.length >= MIN_SHADE_CORNERS &&
    first !== undefined &&
    Math.hypot(at[0] - first[0], at[1] - first[1]) <= reach
  );
}

/**
 * What a press does: `corners` to go on from — one more, or the same where
 * the press lands on the last corner again — or the shade laid on them, or a
 * close refused with the corners kept, so another can be added.
 */
export type ShadePress =
  | { kind: 'corner'; corners: readonly PicturePoint[] }
  | { kind: 'done'; corners: readonly PicturePoint[] }
  | { kind: 'refused'; refusal: ShadeRefusal; corners: readonly PicturePoint[] };

/**
 * A press at `at`: the shade closed on the corners laid where it `closes`
 * ({@link closesShade}) or ends a double press, whose first press laid its
 * last corner; otherwise a corner laid there, and the shade closed with it
 * once it has as many as a shade may.
 */
export function shadePress(
  corners: readonly PicturePoint[],
  at: PicturePoint,
  { closes, double }: { closes: boolean; double: boolean }
): ShadePress {
  if ((closes || double) && corners.length >= MIN_SHADE_CORNERS) return close(corners);
  const last = corners[corners.length - 1];
  if (last && last[0] === at[0] && last[1] === at[1]) return { kind: 'corner', corners };
  const next = [...corners, at];
  return next.length >= MAX_SHADE_CORNERS ? close(next) : { kind: 'corner', corners: next };
}

function close(corners: readonly PicturePoint[]): ShadePress {
  return shadeHasArea(corners)
    ? { kind: 'done', corners }
    : { kind: 'refused', refusal: 'no-area', corners };
}

/** Escape: the last corner taken back; null when there is none. */
export function shadeUnpick(corners: readonly PicturePoint[]): readonly PicturePoint[] | null {
  return corners.length === 0 ? null : corners.slice(0, -1);
}

/**
 * The shade a press at `at` would lay or grow to, for the preview: the
 * corners laid and `at` — or the corners alone where the press would close
 * them. Null until it would have three corners.
 */
export function shadePreview(
  corners: readonly PicturePoint[],
  at: PicturePoint | null,
  closes: boolean
): readonly PicturePoint[] | null {
  const shown = closes || at === null ? corners : [...corners, at];
  return shown.length >= MIN_SHADE_CORNERS ? shown : null;
}
