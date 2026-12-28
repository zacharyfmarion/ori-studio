/**
 * Which way a folded paper scene lies a face, read off the scene itself: the
 * map that takes the face from the crease pattern (the scene's
 * `sheet_points`) to where the scene draws it (its `outline`), fitted as a
 * similarity. A fold moves each face rigidly, and the scene's camera scales,
 * turns and, from the back, mirrors the whole paper, so the map is exact:
 * whether it mirrors says which side of the face the scene shows, and its
 * angle how far the scene has turned the face from where the crease pattern
 * draws it.
 *
 * The Hold still pin (`implementation-plans/hold-still-face.md`) poses a
 * figure by it: holding another face still turns the picture by the
 * difference of two faces' angles, and turns it over when one of them
 * mirrors and the other does not.
 *
 * Pure: points in, numbers out.
 */
import type { OristudioCpFoldedPaperScene } from '../../engine/oristudioCpTypes';
import type { Point } from '../geometry';

/** A face's map from the crease pattern to a scene, as a similarity. */
export interface FaceSheetTurn {
  /**
   * The map mirrors: the scene shows the face's back. A mirrored map is the
   * reflection across the crease pattern's x axis, then the turn.
   */
  readonly mirrored: boolean;
  /**
   * The map's turn, in degrees in [0, 360): clockwise on a y-down page, as
   * `turnClockwise` turns.
   */
  readonly turnDeg: number;
}

/** A fitted angle is kept to a billionth of a degree: finer is the fit's float noise, never a fold's. */
const TURN_STEPS_PER_DEGREE = 1e9;

/** An angle in degrees, in [0, 360), with the fit's float noise rounded off, never -0. */
function wrapDegrees(degrees: number): number {
  const rounded = Math.round(degrees * TURN_STEPS_PER_DEGREE) / TURN_STEPS_PER_DEGREE;
  const wrapped = ((rounded % 360) + 360) % 360;
  return wrapped === 360 ? 0 : wrapped + 0;
}

/**
 * The similarity that best takes `sheet` to `outline`, point for point: the
 * least-squares fit of each handedness (Procrustes), the closer of the two
 * deciding whether it mirrors. Null for fewer than three pairs, for lists of
 * different lengths, and for points with no spread to fit (all one point).
 */
export function fitSheetTurn(
  sheet: readonly Point[],
  outline: readonly Point[]
): FaceSheetTurn | null {
  const n = sheet.length;
  if (n < 3 || outline.length !== n) return null;
  let px0 = 0;
  let py0 = 0;
  let qx0 = 0;
  let qy0 = 0;
  for (let i = 0; i < n; i += 1) {
    px0 += sheet[i]!.x;
    py0 += sheet[i]!.y;
    qx0 += outline[i]!.x;
    qy0 += outline[i]!.y;
  }
  px0 /= n;
  py0 /= n;
  qx0 /= n;
  qy0 /= n;
  // The proper fit `q ≈ R(θ)p` is best at θ = atan2(b, a); the mirrored one,
  // `q ≈ R(θ)(px, −py)`, at atan2(mb, ma). Each fit's quality is its hypot.
  let a = 0;
  let b = 0;
  let ma = 0;
  let mb = 0;
  let pp = 0;
  let qq = 0;
  for (let i = 0; i < n; i += 1) {
    const px = sheet[i]!.x - px0;
    const py = sheet[i]!.y - py0;
    const qx = outline[i]!.x - qx0;
    const qy = outline[i]!.y - qy0;
    a += px * qx + py * qy;
    b += px * qy - py * qx;
    ma += px * qx - py * qy;
    mb += px * qy + py * qx;
    pp += px * px + py * py;
    qq += qx * qx + qy * qy;
  }
  const proper = Math.hypot(a, b);
  const mirror = Math.hypot(ma, mb);
  const spread = Math.sqrt(pp * qq);
  if (!(spread > 0) || Math.max(proper, mirror) <= spread * 1e-9) return null;
  const mirrored = mirror > proper;
  const radians = mirrored ? Math.atan2(mb, ma) : Math.atan2(b, a);
  return { mirrored, turnDeg: wrapDegrees((radians * 180) / Math.PI) };
}

/**
 * Face `face`'s map from the crease pattern to `scene` (its kernel index).
 * Null when the scene names no ring for it point for point on the sheet
 * (an incomplete outline, an older schema's scene with no sheet points), or
 * the ring has no spread to fit.
 */
export function faceSheetTurn(
  scene: OristudioCpFoldedPaperScene,
  face: number
): FaceSheetTurn | null {
  const entry = scene.faces[face];
  if (!entry) return null;
  const { points, outline } = entry;
  const sheet = scene.sheet_points;
  if (points.length < 3 || points.length !== outline.length) return null;
  if (!points.every((vertex) => Number.isInteger(vertex) && vertex >= 0 && vertex < sheet.length))
    return null;
  return fitSheetTurn(
    points.map((vertex) => sheet[vertex]!),
    outline
  );
}
