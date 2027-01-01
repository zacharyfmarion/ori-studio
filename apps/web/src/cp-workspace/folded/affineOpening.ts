/**
 * DEFOX's distortion (`distortionfolder/distortion.js`, Morisue's *Affine
 * Distortions*), which opens the layers of a flat fold by moving every point
 * part of the way back to where it lies on the sheet: for a picture's faces
 * (`foldedLayerSpread.ts`), and for paper that a diagram's player opens
 * (`diagram/player/`).
 *
 * `VD = (I + A)⁻¹ (Vf + A·C)` with `p = τ / (1 − τ)` and
 * `A = p((1 − q) I + q R(2θ))`, `R(φ) = [[cos φ, sin φ], [sin φ, −cos φ]]` the
 * reflection about the line at θ. `Vf` is where a point is folded, `C` where it
 * lies on the sheet laid under the paper held still, both in that paper's frame
 * — so `A`, given in the sheet's frame, is carried into the fold's by that
 * paper's own map from the sheet: `A_s = M A M⁻¹`, `M` that map's linear part,
 * which turns and mirrors the axis with the paper.
 *
 * Pure.
 */
import type { Point } from '../../lib/geometry';
import type { AffineSpreadOptions } from './foldedLayerSpread';

/**
 * How far a point goes, by where it is folded and where it is on the sheet, y
 * down; `lies` takes the paper held still from the sheet to where it is folded.
 * Null where that has no area to go by.
 */
export function affineOpening(
  lies: Affine,
  { amount, skew, axisDeg }: Pick<AffineSpreadOptions, 'amount' | 'skew' | 'axisDeg'>
): ((folded: Point, onSheet: Point) => Point) | null {
  const unmap = invert(lies.linear);
  if (!unmap) return null;
  const p = amount / (1 - amount);
  const phi = (2 * axisDeg * Math.PI) / 180;
  const [r1, r2] = [p * (1 - skew), p * skew];
  const onTheSheet: Mat2 = [
    r1 + r2 * Math.cos(phi),
    r2 * Math.sin(phi),
    r2 * Math.sin(phi),
    r1 - r2 * Math.cos(phi),
  ];
  const inTheFold = multiply(multiply(lies.linear, onTheSheet), unmap);
  // I + A has eigenvalues 1 + p and 1 + p(1 − 2q), never 0 for τ < ½.
  const settle = invert([1 + inTheFold[0], inTheFold[1], inTheFold[2], 1 + inTheFold[3]]);
  if (!settle) return null;
  return (folded, onSheet) => {
    const pull = transform(inTheFold, place(lies, onSheet));
    const settled = transform(settle, { x: folded.x + pull.x, y: folded.y + pull.y });
    return { x: settled.x - folded.x, y: settled.y - folded.y };
  };
}

/** A 2 × 2 matrix, row by row. */
export type Mat2 = [number, number, number, number];

/** A linear map, and then a shift. */
export interface Affine {
  linear: Mat2;
  offset: Point;
}

export function multiply([a, b, c, d]: Mat2, [e, f, g, h]: Mat2): Mat2 {
  return [a * e + b * g, a * f + b * h, c * e + d * g, c * f + d * h];
}

export function invert([a, b, c, d]: Mat2): Mat2 | null {
  const det = a * d - b * c;
  const size = Math.max(Math.abs(a), Math.abs(b), Math.abs(c), Math.abs(d));
  if (!Number.isFinite(det) || Math.abs(det) <= 1e-12 * size * size) return null;
  return [d / det, -b / det, -c / det, a / det];
}

export function transform([a, b, c, d]: Mat2, { x, y }: Point): Point {
  return { x: a * x + b * y, y: c * x + d * y };
}

function place({ linear, offset }: Affine, point: Point): Point {
  const { x, y } = transform(linear, point);
  return { x: x + offset.x, y: y + offset.y };
}

/**
 * The affine map taking `from` onto `to`, fitted by least squares over every
 * pair; null for fewer than three points or ones with no area.
 */
export function fitAffine(from: readonly Point[], to: readonly Point[]): Affine | null {
  const n = from.length;
  if (n < 3 || to.length !== n) return null;
  const mean = (points: readonly Point[]): Point => ({
    x: points.reduce((sum, { x }) => sum + x, 0) / n,
    y: points.reduce((sum, { y }) => sum + y, 0) / n,
  });
  const [f, t] = [mean(from), mean(to)];
  // M = Σ (tᵢ − t̄)(fᵢ − f̄)ᵀ · (Σ (fᵢ − f̄)(fᵢ − f̄)ᵀ)⁻¹
  const spread: Mat2 = [0, 0, 0, 0];
  const cross: Mat2 = [0, 0, 0, 0];
  for (let i = 0; i < n; i += 1) {
    const [fx, fy] = [from[i]!.x - f.x, from[i]!.y - f.y];
    const [tx, ty] = [to[i]!.x - t.x, to[i]!.y - t.y];
    spread[0] += fx * fx;
    spread[1] += fx * fy;
    spread[3] += fy * fy;
    cross[0] += tx * fx;
    cross[1] += tx * fy;
    cross[2] += ty * fx;
    cross[3] += ty * fy;
  }
  spread[2] = spread[1];
  const unspread = invert(spread);
  if (!unspread) return null;
  const linear = multiply(cross, unspread);
  const moved = transform(linear, f);
  return { linear, offset: { x: t.x - moved.x, y: t.y - moved.y } };
}
