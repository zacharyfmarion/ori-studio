//! The contact equations and their closed-form roots.
//!
//! A turn by φ about the frame's z axis moves a point linearly in
//! `(cos φ, sin φ)`, so every contact is `a cos φ + b sin φ + c = 0`:
//!
//! - **A vertex meets a face's plane.** A moving vertex `v` lies in the
//!   stationary plane `n · x = d` when `n · R(φ) v − d = 0`:
//!   `a = n_x v_x + n_y v_y`, `b = n_y v_x − n_x v_y`, `c = n_z v_z − d`.
//!   A stationary vertex `w` lies in the moving plane when `R(−φ) w` lies in
//!   the unturned plane: `a = n_x w_x + n_y w_y`, `b = n_x w_y − n_y w_x`,
//!   `c = n_z w_z − d`.
//! - **An edge meets an edge.** The turned line `R(φ)(v₀ + t e)` and the
//!   fixed line `w₀ + t f` meet when they are coplanar:
//!   `(R e × f) · (w₀ − R v₀) = 0`. Its quadratic terms cancel, because
//!   `R e × R v₀ = R (e × v₀)` (in Plücker terms, the reciprocal product of a
//!   turned line and a fixed one is linear in the turn), which leaves
//!   `α cos φ + β sin φ + γ` with `k = w₁ × w₀`, `m = v₀ × v₁` and
//!   `α = (e_x k_x + e_y k_y) − (f_x m_x + f_y m_y)`,
//!   `β = (e_x k_y − e_y k_x) − (f_y m_x − f_x m_y)`, `γ = e_z k_z − f_z m_z`.
//!
//! Each is solved as `R cos(φ − δ) = −c`: no subdivision and no sampling.

use std::f64::consts::PI;

use super::vector::{P3, cross, norm, wrap};

/// At most two roots of one equation, each with whether it is a tangency (a
/// closest approach inside the band rather than a crossing of zero). Held
/// without a heap allocation: millions are solved per check near the face
/// cap.
#[derive(Debug, Clone, Copy, PartialEq)]
pub(super) struct Found {
    at: [(f64, bool); 2],
    len: usize,
}

impl Found {
    pub(super) const NONE: Found = Found {
        at: [(0.0, false); 2],
        len: 0,
    };

    pub(super) fn one(at: f64, tangent: bool) -> Found {
        Found {
            at: [(at, tangent), (0.0, false)],
            len: 1,
        }
    }

    /// The roots, in `[0, 2π)`, each with whether it is a tangency.
    pub(super) fn iter(&self) -> impl Iterator<Item = (f64, bool)> + '_ {
        self.at[..self.len].iter().copied()
    }

    pub(super) fn is_empty(&self) -> bool {
        self.len == 0
    }
}

/// The roots of `a cos φ + b sin φ + c = 0` in `[0, 2π)`.
///
/// `zero` is the amplitude `√(a² + b²)` at or below which the equation does
/// not depend on φ: it then has no isolated root (it holds everywhere or
/// nowhere), and none is returned. `band` is how far, in the units of `c`,
/// the closest approach may miss zero and still count: then its angle is the
/// one root, marked as a tangency. A root is never skipped for being double.
pub(super) fn trig1(a: f64, b: f64, c: f64, zero: f64, band: f64) -> Found {
    let r = a.hypot(b);
    if r <= zero {
        return Found::NONE;
    }
    let delta = b.atan2(a);
    let x = -c / r;
    if x.abs() < 1.0 {
        let w = x.acos();
        return Found {
            at: [(wrap(delta + w), false), (wrap(delta - w), false)],
            len: 2,
        };
    }
    // No crossing of zero: the closest approach is at δ (x ≥ 1) or δ + π
    // (x ≤ −1).
    if c.abs() - r <= band {
        let at = if x >= 1.0 { delta } else { delta + PI };
        return Found::one(wrap(at), true);
    }
    Found::NONE
}

/// The coefficients `(a, b, c)` of a moving vertex `v` against the stationary
/// plane `n · x = d`.
#[inline]
pub(super) fn moving_vertex(n: P3, d: f64, v: P3) -> (f64, f64, f64) {
    (
        n[0] * v[0] + n[1] * v[1],
        n[1] * v[0] - n[0] * v[1],
        n[2] * v[2] - d,
    )
}

/// The coefficients `(a, b, c)` of a stationary vertex `w` against the moving
/// plane `n · x = d`, unturned.
#[inline]
pub(super) fn stationary_vertex(n: P3, d: f64, w: P3) -> (f64, f64, f64) {
    (
        n[0] * w[0] + n[1] * w[1],
        n[0] * w[1] - n[1] * w[0],
        n[2] * w[2] - d,
    )
}

/// The coefficients `(α, β, γ)` of the moving edge `v0 → v1` against the
/// stationary edge `w0 → w1`, and the scale of the equation, below a small
/// fraction of which a coefficient is rounding.
#[inline]
pub(super) fn edges(v0: P3, v1: P3, w0: P3, w1: P3) -> (f64, f64, f64, f64) {
    let e = [v1[0] - v0[0], v1[1] - v0[1], v1[2] - v0[2]];
    let f = [w1[0] - w0[0], w1[1] - w0[1], w1[2] - w0[2]];
    let k = cross(w1, w0);
    let m = cross(v0, v1);
    let alpha = (e[0] * k[0] + e[1] * k[1]) - (f[0] * m[0] + f[1] * m[1]);
    let beta = (e[0] * k[1] - e[1] * k[0]) - (f[1] * m[0] - f[0] * m[1]);
    let gamma = e[2] * k[2] - f[2] * m[2];
    let scale = norm(e) * norm(f) * (norm(v0) + norm(w0) + norm(e) + norm(f));
    (alpha, beta, gamma, scale)
}

#[cfg(test)]
mod tests {
    use std::f64::consts::TAU;

    use super::super::vector::{dot, rot, sub};
    use super::*;
    use crate::random::Rng;

    fn point(rng: &mut Rng) -> P3 {
        [
            rng.next_f64() * 2.0 - 1.0,
            rng.next_f64() * 2.0 - 1.0,
            rng.next_f64() * 2.0 - 1.0,
        ]
    }

    /// `(R e × f) · (w₀ − R v₀)` from its definition.
    fn edges_direct(v0: P3, v1: P3, w0: P3, w1: P3, phi: f64) -> f64 {
        let (s, c) = phi.sin_cos();
        let (a0, a1) = (rot(v0, c, s), rot(v1, c, s));
        dot(cross(sub(a1, a0), sub(w1, w0)), sub(w0, a0))
    }

    #[test]
    fn the_edge_equation_is_linear_in_the_turn() {
        let mut rng = Rng::new(7);
        for _ in 0..1000 {
            let (v0, v1, w0, w1) = (
                point(&mut rng),
                point(&mut rng),
                point(&mut rng),
                point(&mut rng),
            );
            let (a, b, c, scale) = edges(v0, v1, w0, w1);
            for i in 0..16 {
                let phi = f64::from(i) * TAU / 16.0 + 0.1;
                let (s, co) = phi.sin_cos();
                let direct = edges_direct(v0, v1, w0, w1, phi);
                assert!((a * co + b * s + c - direct).abs() <= 1e-13 * scale);
            }
        }
    }

    #[test]
    fn closed_form_roots_vanish() {
        let mut rng = Rng::new(11);
        let mut found = 0;
        for _ in 0..1000 {
            let (v0, v1, w0, w1) = (
                point(&mut rng),
                point(&mut rng),
                point(&mut rng),
                point(&mut rng),
            );
            let (a, b, c, scale) = edges(v0, v1, w0, w1);
            for (phi, _) in trig1(a, b, c, 1e-14 * scale, 0.0).iter() {
                found += 1;
                assert!(edges_direct(v0, v1, w0, w1, phi).abs() <= 1e-12 * scale);
            }
        }
        assert!(found > 500, "{found} roots");
    }

    #[test]
    fn a_vertex_plane_equation_is_the_turned_distance() {
        let mut rng = Rng::new(13);
        for _ in 0..200 {
            let n = {
                let p = point(&mut rng);
                let l = norm(p);
                [p[0] / l, p[1] / l, p[2] / l]
            };
            let d = rng.next_f64() - 0.5;
            let (v, w) = (point(&mut rng), point(&mut rng));
            let phi = TAU * rng.next_f64();
            let (s, c) = phi.sin_cos();
            let (x, y, z) = moving_vertex(n, d, v);
            assert!((x * c + y * s + z - (dot(n, rot(v, c, s)) - d)).abs() < 1e-14);
            let (x, y, z) = stationary_vertex(n, d, w);
            assert!((x * c + y * s + z - (dot(n, rot(w, c, -s)) - d)).abs() < 1e-14);
        }
    }

    #[test]
    fn a_closest_approach_inside_the_band_is_one_tangent_root() {
        // cos φ + 1 = 0 touches zero at π only.
        let roots: Vec<_> = trig1(1.0, 0.0, 1.0 + 1e-9, 0.0, 1e-6).iter().collect();
        assert_eq!(roots.len(), 1);
        assert!((roots[0].0 - PI).abs() < 1e-15 && roots[0].1);
        // Past the band, nothing.
        assert!(trig1(1.0, 0.0, 1.0 + 1e-3, 0.0, 1e-6).is_empty());
        // No dependence on φ: no isolated root.
        assert!(trig1(0.0, 0.0, 0.0, 1e-15, 1e-6).is_empty());
    }
}
