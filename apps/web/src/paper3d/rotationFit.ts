/**
 * Rotations fitted rather than composed (`implementation-plans/diagram-copy-step-view.md`):
 * what the pose carries need of a rotation beyond multiplying one — how far
 * two are apart, the rotation nearest a matrix that is almost one, the one
 * that lays one cloud of points on another, and a face's frame in a folded
 * model, fitted from where its corners are on the paper and in the model.
 *
 * Every matrix is row-major, as the camera's are (`Mat3`).
 *
 * Pure.
 */
import { multiplyMat3, transposeMat3, type Mat3 } from '@treemaker/origami-simulator';
import { cross, type Vec3 } from './roomCamera';
import { turnAngle } from './turn/turnGimbal';

/** The determinant of `m`. */
export function det3(m: Mat3): number {
  return (
    m[0] * (m[4] * m[8] - m[5] * m[7]) -
    m[1] * (m[3] * m[8] - m[5] * m[6]) +
    m[2] * (m[3] * m[7] - m[4] * m[6])
  );
}

/** `m`'s size, entry by entry: the square root of the sum of its squares. */
function frobenius(m: Mat3): number {
  return Math.hypot(...m);
}

/** `m⁻ᵀ`: its cofactors over its determinant, `det`. */
function inverseTranspose(m: Mat3, det: number): Mat3 {
  const [a, b, c, d, e, f, g, h, i] = m;
  return [
    (e * i - f * h) / det,
    (f * g - d * i) / det,
    (d * h - e * g) / det,
    (c * h - b * i) / det,
    (a * i - c * g) / det,
    (b * g - a * h) / det,
    (b * f - c * e) / det,
    (c * d - a * f) / det,
    (a * e - b * d) / det,
  ];
}

/** Entry by entry, `(γ·x + y/γ) / 2`: one scaled Newton step. */
function newtonStep(x: Mat3, y: Mat3, gamma: number): Mat3 {
  const at = (k: number) => (gamma * x[k] + y[k] / gamma) / 2;
  return [at(0), at(1), at(2), at(3), at(4), at(5), at(6), at(7), at(8)];
}

/**
 * Below this, a determinant against the cube of the matrix's size is none: the
 * matrix flattens space, and no rotation is nearer it than another.
 */
const SINGULAR = 1e-12;

/** Newton's iteration has converged once no entry moves further than this. */
const CONVERGED = 1e-15;

/** And it stops after this many steps whatever happens: it converges in a handful. */
const MOST_STEPS = 64;

/**
 * The proper rotation nearest `m`, entry for entry: the orthogonal factor of
 * its polar decomposition, by Newton's iteration `X ← (X + X⁻ᵀ)/2` to
 * convergence, each step scaled (`γX` and `X⁻ᵀ/γ`, `γ = √(‖X⁻¹‖/‖X‖)`) so a
 * sum of many rotations that agree converges as fast as one of them does. A
 * rotation comes back as it was, to rounding.
 *
 * Null when `m` turns space inside out (det ≤ 0), when it flattens it, or
 * when it is not finite: its polar factor is then no proper rotation, or
 * none. A sum of rotations within a few degrees of each other is never
 * either.
 */
export function nearestRotation(m: Mat3): Mat3 | null {
  const size = frobenius(m) / Math.sqrt(3);
  const det = det3(m);
  if (!Number.isFinite(size) || !(size > 0) || !(det > SINGULAR * size ** 3)) return null;
  let x = m;
  let xDet = det;
  for (let step = 0; step < MOST_STEPS; step += 1) {
    const inverse = inverseTranspose(x, xDet);
    const next = newtonStep(x, inverse, Math.sqrt(frobenius(inverse) / frobenius(x)));
    let moved = 0;
    for (let k = 0; k < 9; k += 1) moved = Math.max(moved, Math.abs(next[k] - x[k]));
    x = next;
    xDet = det3(x);
    if (!(xDet > 0) || !Number.isFinite(moved)) return null;
    if (moved <= CONVERGED) break;
  }
  return x;
}

/** How many times every pair of a 4×4 matrix's entries is turned out at most: a handful is enough. */
const MOST_SWEEPS = 32;

/**
 * The unit eigenvector of the largest eigenvalue of `m`, a symmetric 4×4
 * matrix, row by row, by Jacobi's rotations: exact to rounding, and steady
 * where two eigenvalues are close, which iterating toward the largest is not.
 */
function topEigenvector4(m: readonly number[]): [number, number, number, number] {
  const a = [...m];
  const v = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
  const size = Math.hypot(...m);
  for (let sweep = 0; sweep < MOST_SWEEPS; sweep += 1) {
    const off = Math.hypot(a[1], a[2], a[3], a[6], a[7], a[11]);
    if (!(off > 1e-16 * size)) break;
    for (let p = 0; p < 3; p += 1) {
      for (let q = p + 1; q < 4; q += 1) {
        const apq = a[p * 4 + q];
        if (apq === 0) continue;
        // The rotation in the p–q plane that makes this entry 0: its tangent is the smaller root.
        const theta = (a[q * 4 + q] - a[p * 4 + p]) / (2 * apq);
        const t = (theta < 0 ? -1 : 1) / (Math.abs(theta) + Math.hypot(theta, 1));
        const c = 1 / Math.hypot(t, 1);
        const s = t * c;
        const turned = (matrix: number[], i: number, j: number) => {
          const [x, y] = [matrix[i], matrix[j]];
          matrix[i] = c * x - s * y;
          matrix[j] = s * x + c * y;
        };
        for (let k = 0; k < 4; k += 1) turned(a, k * 4 + p, k * 4 + q);
        for (let k = 0; k < 4; k += 1) turned(a, p * 4 + k, q * 4 + k);
        for (let k = 0; k < 4; k += 1) turned(v, k * 4 + p, k * 4 + q);
      }
    }
  }
  let top = 0;
  for (let k = 1; k < 4; k += 1) if (a[k * 5] > a[top * 5]) top = k;
  return [v[top], v[4 + top], v[8 + top], v[12 + top]];
}

/**
 * The proper rotation that lays one cloud of points on another best: the `R`
 * with the least `Σ |R·aᵢ − bᵢ|²`, `a` and `b` each about its own centre.
 * `products` is all it is worked out from, `Σ a bᵀ`, row by row: what each
 * point's `a` along one axis times its `b` along another add up to.
 *
 * Horn's closed form: `R`'s unit quaternion is the eigenvector of the largest
 * eigenvalue of a symmetric 4×4 matrix of those sums. Unlike
 * {@link nearestRotation} it takes clouds that are flat, as an unfolded sheet
 * is, or that a mirror would lay closer: it answers with the best rotation
 * there is. Where many are as good — a cloud with no size, or one that says
 * nothing of a turn about some line — it is one of them.
 */
export function rotationOnto(products: Mat3): Mat3 {
  const [xx, xy, xz, yx, yy, yz, zx, zy, zz] = products;
  // prettier-ignore
  const [w, x, y, z] = topEigenvector4([
    xx + yy + zz, yz - zy,      zx - xz,       xy - yx,
    yz - zy,      xx - yy - zz, xy + yx,       zx + xz,
    zx - xz,      xy + yx,      -xx + yy - zz, yz + zy,
    xy - yx,      zx + xz,      yz + zy,       -xx - yy + zz,
  ]);
  return [
    1 - 2 * (y * y + z * z),
    2 * (x * y - w * z),
    2 * (x * z + w * y),
    2 * (x * y + w * z),
    1 - 2 * (x * x + z * z),
    2 * (y * z - w * x),
    2 * (x * z - w * y),
    2 * (y * z + w * x),
    1 - 2 * (x * x + y * y),
  ];
}

/**
 * How far apart two rotations are: the angle, in radians, that turns `b` onto
 * `a` — the angle of `a·bᵀ` about its own axis, which `turnAngle` reads
 * steadily near no turn and near a half turn. Right for two cameras' view
 * rotations as well (`viewRotationFor`): each is a reflection (det −1), and
 * the one undoes the other's.
 */
export function rotationApart(a: Mat3, b: Mat3): number {
  return turnAngle(multiplyMat3(a, transposeMat3(b)));
}

/**
 * Whether two rotations are within `angle` radians of each other (0 to π), as
 * {@link rotationApart} says, with no matrix made: two rotations `θ` apart
 * have `Σ a_ij·b_ij = tr(a·bᵀ) = 1 + 2·cos θ`, so the test is one sum against
 * a bound worked out once. For a vote's thousands of comparisons (`paperVote`).
 */
export function rotationsWithin(angle: number): (a: Mat3, b: Mat3) => boolean {
  const least = 1 + 2 * Math.cos(angle);
  return (a, b) =>
    a[0] * b[0] +
      a[1] * b[1] +
      a[2] * b[2] +
      a[3] * b[3] +
      a[4] * b[4] +
      a[5] * b[5] +
      a[6] * b[6] +
      a[7] * b[7] +
      a[8] * b[8] >=
    least;
}

/**
 * How far a fitted face may stretch or shrink, any way, and still be a rigid
 * piece of paper: a face that stretches further is not one, and says nothing
 * of where the paper went.
 */
const RIGID = 0.1;

/**
 * A face's frame in a folded model: the rotation that carries the paper's
 * axes — x, y and the front's normal, x × y — onto the face's, fitted from
 * its corners on the paper (`sheet`) and in the model (`model`), point for
 * point.
 *
 * The linear map that carries the one onto the other is fitted by least
 * squares about their centres, `L = (Q Pᵀ)(P Pᵀ)⁻¹`, as the flat carry fits
 * a face's map, and made orthonormal — the nearest two orthonormal axes, its
 * polar factor — and its normal is the cross product of the two. So a frame
 * is a proper rotation whichever side of the paper is up: the paper's back is
 * the front's normal turned away, never a mirror.
 *
 * Null for a face too small or too thin to say (fewer than three corners, or
 * all of them on a line), and for one the fit plainly stretches or squeezes
 * ({@link RIGID}): not a rigid piece of paper.
 */
export function faceFrame(
  sheet: readonly (readonly [number, number])[],
  model: readonly Vec3[]
): Mat3 | null {
  const n = sheet.length;
  if (n < 3 || model.length !== n) return null;
  let [px, py, qx, qy, qz] = [0, 0, 0, 0, 0];
  for (let i = 0; i < n; i += 1) {
    px += sheet[i][0];
    py += sheet[i][1];
    qx += model[i][0];
    qy += model[i][1];
    qz += model[i][2];
  }
  [px, py, qx, qy, qz] = [px / n, py / n, qx / n, qy / n, qz / n];
  // P Pᵀ = [[e, f], [f, g]], of the paper's offsets; a and b are Q Pᵀ's columns.
  let [e, f, g] = [0, 0, 0];
  const a = [0, 0, 0];
  const b = [0, 0, 0];
  for (let i = 0; i < n; i += 1) {
    const [x, y] = [sheet[i][0] - px, sheet[i][1] - py];
    const q = [model[i][0] - qx, model[i][1] - qy, model[i][2] - qz];
    e += x * x;
    f += x * y;
    g += y * y;
    for (let k = 0; k < 3; k += 1) {
      a[k] += q[k] * x;
      b[k] += q[k] * y;
    }
  }
  const h = e * g - f * f;
  if (!(h > 1e-12 * (e + g) ** 2)) return null;
  // L's columns: where the paper's x and y go.
  const lx = [0, 1, 2].map((k) => (a[k] * g - b[k] * f) / h);
  const ly = [0, 1, 2].map((k) => (b[k] * e - a[k] * f) / h);
  // S = LᵀL, whose eigenvalues are the squares of how far L stretches each way.
  const sxx = lx[0] * lx[0] + lx[1] * lx[1] + lx[2] * lx[2];
  const sxy = lx[0] * ly[0] + lx[1] * ly[1] + lx[2] * ly[2];
  const syy = ly[0] * ly[0] + ly[1] * ly[1] + ly[2] * ly[2];
  const mean = (sxx + syy) / 2;
  const spread = Math.hypot((sxx - syy) / 2, sxy);
  const least = Math.sqrt(Math.max(0, mean - spread));
  const most = Math.sqrt(mean + spread);
  if (!(least >= 1 - RIGID && most <= 1 + RIGID)) return null;
  // Its polar factor, L·S^(−1/2): S^(−1/2) = t·(S + sI)⁻¹ = [[u, w], [w, v]],
  // with s = √det S and t = √(tr S + 2s).
  const s = Math.sqrt(sxx * syy - sxy * sxy);
  const t = Math.sqrt(sxx + syy + 2 * s);
  const d = (sxx + s) * (syy + s) - sxy * sxy;
  const [u, v, w] = [(t * (syy + s)) / d, (t * (sxx + s)) / d, (-t * sxy) / d];
  const ex: Vec3 = [lx[0] * u + ly[0] * w, lx[1] * u + ly[1] * w, lx[2] * u + ly[2] * w];
  const ey: Vec3 = [lx[0] * w + ly[0] * v, lx[1] * w + ly[1] * v, lx[2] * w + ly[2] * v];
  const normal = cross(ex, ey);
  return [ex[0], ey[0], normal[0], ex[1], ey[1], normal[1], ex[2], ey[2], normal[2]];
}
