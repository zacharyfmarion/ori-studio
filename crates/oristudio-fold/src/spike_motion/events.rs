//! The contact equations and their roots.
//!
//! A turn about the z axis moves a point linearly in `(cos φ, sin φ)`. So:
//!
//! - **Vertex meets face.** A moving vertex `v` lies in the stationary plane
//!   `n · x = d` when `n · R(φ) v − d = 0`, which is
//!   `a cos φ + b sin φ + c = 0` with `a = n_x v_x + n_y v_y`,
//!   `b = n_y v_x − n_x v_y`, `c = n_z v_z − d`. A stationary vertex `w`
//!   lies in the moving plane when `R(−φ) w` lies in its unturned plane:
//!   `a = n_x w_x + n_y w_y`, `b = n_x w_y − n_y w_x`, `c = n_z w_z − d`.
//! - **Edge meets edge.** The moving line `R(φ)(v₀ + t e)` and the fixed
//!   line `w₀ + t f` meet when they are coplanar:
//!   `T(φ) = (R e × f) · (w₀ − R v₀) = 0`. Its quadratic terms cancel
//!   (`R e × R v₀ = R (e × v₀)`; in Plücker terms the reciprocal product of a
//!   turned line and a fixed one is linear in the turn), so this too is
//!   `α cos φ + β sin φ + γ = 0` with
//!   `α = (e_x k_x + e_y k_y) − (f_x m_x + f_y m_y)`,
//!   `β = (e_x k_y − e_y k_x) − (f_y m_x − f_x m_y)`, `γ = e_z k_z − f_z m_z`,
//!   `k = w₁ × w₀`, `m = v₀ × v₁`.
//!
//! Every equation is solved in closed form: `R cos(φ − δ) = −c`. A vertex
//! whose circle only comes within the contact band of the plane gives one
//! root at its closest approach (a tangency, refused at the band, never
//! skipped).
//!
//! [`subdivision_roots`] is the plan's route for the edge equation, kept to
//! check the closed form against: the product `(R e × f) · (w₀ − R v₀)`
//! expanded as written, a degree-2 trigonometric polynomial, its roots
//! isolated by a fixed subdivision and bisection.

use std::f64::consts::{PI, TAU};

use super::geom::{P3, cross, dot, norm, wrap};

/// The roots of `a cos φ + b sin φ + c = 0`.
#[derive(Debug, Clone, PartialEq)]
pub enum Roots {
    /// Identically zero (within `zero`): no isolated root; the equation
    /// holds at every angle or never does.
    Constant { holds: bool },
    /// Up to two angles in `[0, 2π)`, with whether each is a tangency
    /// (a double root, or a closest approach inside the band).
    Angles(Found),
}

/// At most two roots, without a heap allocation (millions are solved per
/// check near the face cap).
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct Found {
    at: [(f64, bool); 2],
    len: usize,
}

impl Found {
    pub const NONE: Found = Found {
        at: [(0.0, false); 2],
        len: 0,
    };

    pub fn one(at: f64, tangent: bool) -> Found {
        Found {
            at: [(at, tangent), (0.0, false)],
            len: 1,
        }
    }

    pub fn iter(&self) -> impl Iterator<Item = (f64, bool)> + '_ {
        self.at[..self.len].iter().copied()
    }

    pub fn is_empty(&self) -> bool {
        self.len == 0
    }
}

/// Solve `a cos φ + b sin φ + c = 0`. `zero` is the size below which the
/// equation is constant; `band` the miss, in the units of `c`, that still
/// counts as a touch at the closest approach.
pub fn trig1(a: f64, b: f64, c: f64, zero: f64, band: f64) -> Roots {
    let r = a.hypot(b);
    if r <= zero {
        return Roots::Constant {
            holds: c.abs() <= band.max(zero),
        };
    }
    let delta = b.atan2(a);
    let x = -c / r;
    if x.abs() < 1.0 {
        let w = x.acos();
        return Roots::Angles(Found {
            at: [(wrap(delta + w), false), (wrap(delta - w), false)],
            len: 2,
        });
    }
    // No crossing: the closest approach is at δ (x ≥ 1) or δ + π (x ≤ −1).
    let miss = c.abs() - r;
    if miss <= band {
        let at = if x >= 1.0 { delta } else { delta + PI };
        return Roots::Angles(Found {
            at: [(wrap(at), true), (0.0, false)],
            len: 1,
        });
    }
    Roots::Angles(Found::NONE)
}

/// The coefficients `(a, b, c)` of a moving vertex against a stationary
/// plane `n · x = d`.
#[inline]
pub fn moving_vertex(n: P3, d: f64, v: P3) -> (f64, f64, f64) {
    (
        n[0] * v[0] + n[1] * v[1],
        n[1] * v[0] - n[0] * v[1],
        n[2] * v[2] - d,
    )
}

/// The coefficients of a stationary vertex against the moving plane
/// `n · x = d` (unturned).
#[inline]
pub fn stationary_vertex(n: P3, d: f64, w: P3) -> (f64, f64, f64) {
    (
        n[0] * w[0] + n[1] * w[1],
        n[0] * w[1] - n[1] * w[0],
        n[2] * w[2] - d,
    )
}

/// The coefficients `(α, β, γ)` of a moving edge `v0 → v1` against a
/// stationary edge `w0 → w1`, and the scale below which they are zero.
#[inline]
pub fn edges(v0: P3, v1: P3, w0: P3, w1: P3) -> (f64, f64, f64, f64) {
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

/// `T(φ)` evaluated directly from its definition, for checks.
pub fn edges_direct(v0: P3, v1: P3, w0: P3, w1: P3, phi: f64) -> f64 {
    let (s, c) = phi.sin_cos();
    let r = |p: P3| [p[0] * c - p[1] * s, p[0] * s + p[1] * c, p[2]];
    let (a0, a1) = (r(v0), r(v1));
    let e = [a1[0] - a0[0], a1[1] - a0[1], a1[2] - a0[2]];
    let f = [w1[0] - w0[0], w1[1] - w0[1], w1[2] - w0[2]];
    let g = [w0[0] - a0[0], w0[1] - a0[1], w0[2] - a0[2]];
    dot(cross(e, f), g)
}

/// The plan's form of the edge equation: `(R e × f) · (w₀ − R v₀)`
/// expanded as written, `k0 + k1 cos φ + k2 sin φ + k3 cos 2φ + k4 sin 2φ`.
pub fn edges_degree2(v0: P3, v1: P3, w0: P3, w1: P3) -> [f64; 5] {
    let e = [v1[0] - v0[0], v1[1] - v0[1], v1[2] - v0[2]];
    let f = [w1[0] - w0[0], w1[1] - w0[1], w1[2] - w0[2]];
    // R e = E0 + E1 cos + E2 sin; w0 − R v0 = G0 + G1 cos + G2 sin.
    let ee = [[0.0, 0.0, e[2]], [e[0], e[1], 0.0], [-e[1], e[0], 0.0]];
    let gg = [
        [w0[0], w0[1], w0[2] - v0[2]],
        [-v0[0], -v0[1], 0.0],
        [v0[1], -v0[0], 0.0],
    ];
    let p = |i: usize, j: usize| dot(cross(ee[i], f), gg[j]);
    // cos² = (1 + cos 2φ)/2, sin² = (1 − cos 2φ)/2, cos·sin = sin 2φ / 2.
    [
        p(0, 0) + (p(1, 1) + p(2, 2)) / 2.0,
        p(0, 1) + p(1, 0),
        p(0, 2) + p(2, 0),
        (p(1, 1) - p(2, 2)) / 2.0,
        (p(1, 2) + p(2, 1)) / 2.0,
    ]
}

fn trig2(k: &[f64; 5], phi: f64) -> f64 {
    let (s, c) = phi.sin_cos();
    let (s2, c2) = (2.0 * phi).sin_cos();
    k[0] + k[1] * c + k[2] * s + k[3] * c2 + k[4] * s2
}

/// The roots of the degree-2 trigonometric polynomial in `[0, 2π)` by the
/// plan's route: a fixed split into `pieces`, each piece kept only when the
/// derivative bound cannot exclude a root, bisected to `depth`, and every
/// sign change refined by bisection. A piece at full depth with no sign
/// change is a tangency only when the derivative changes sign in it and the
/// extremum there reaches zero (to 1e-12 of the bound). Without that test
/// the pieces beside every simple root, which the bound cannot exclude at
/// any finite depth, come back as phantom tangencies (seen: four within
/// 1.1e-8 rad of one root, one of them starting a span 5e-9 rad early).
pub fn subdivision_roots(k: &[f64; 5], pieces: usize, depth: u32) -> Vec<(f64, bool)> {
    let lip = k[1].hypot(k[2]) + 2.0 * k[3].hypot(k[4]);
    let mut out = Vec::new();
    if lip == 0.0 {
        return out;
    }
    let h = TAU / pieces as f64;
    for i in 0..pieces {
        isolate(k, lip, i as f64 * h, (i + 1) as f64 * h, depth, &mut out);
    }
    out.sort_by(|a, b| a.0.total_cmp(&b.0));
    out.dedup_by(|a, b| (a.0 - b.0).abs() < 1e-12);
    out
}

fn isolate(k: &[f64; 5], lip: f64, lo: f64, hi: f64, depth: u32, out: &mut Vec<(f64, bool)>) {
    let mid = 0.5 * (lo + hi);
    let fm = trig2(k, mid);
    if fm.abs() > lip * 0.5 * (hi - lo) {
        return;
    }
    let (fl, fh) = (trig2(k, lo), trig2(k, hi));
    if depth == 0 {
        if fl == 0.0 {
            out.push((lo, false));
        } else if (fl < 0.0) != (fh < 0.0) {
            out.push((bisect(k, lo, hi, fl), false));
        } else {
            let (dl, dh) = (trig2_slope(k, lo), trig2_slope(k, hi));
            if (dl < 0.0) != (dh < 0.0) {
                let at = bisect_slope(k, lo, hi, dl);
                if trig2(k, at).abs() <= 1e-12 * lip {
                    out.push((at, true));
                }
            }
        }
        return;
    }
    isolate(k, lip, lo, mid, depth - 1, out);
    isolate(k, lip, mid, hi, depth - 1, out);
}

fn trig2_slope(k: &[f64; 5], phi: f64) -> f64 {
    let (s, c) = phi.sin_cos();
    let (s2, c2) = (2.0 * phi).sin_cos();
    -k[1] * s + k[2] * c - 2.0 * k[3] * s2 + 2.0 * k[4] * c2
}

fn bisect_slope(k: &[f64; 5], mut lo: f64, mut hi: f64, mut dlo: f64) -> f64 {
    for _ in 0..80 {
        let mid = 0.5 * (lo + hi);
        let dm = trig2_slope(k, mid);
        if dm == 0.0 {
            return mid;
        }
        if (dm < 0.0) == (dlo < 0.0) {
            lo = mid;
            dlo = dm;
        } else {
            hi = mid;
        }
        if hi - lo < 1e-15 {
            break;
        }
    }
    0.5 * (lo + hi)
}

fn bisect(k: &[f64; 5], mut lo: f64, mut hi: f64, mut flo: f64) -> f64 {
    for _ in 0..80 {
        let mid = 0.5 * (lo + hi);
        let fm = trig2(k, mid);
        if fm == 0.0 {
            return mid;
        }
        if (fm < 0.0) == (flo < 0.0) {
            lo = mid;
            flo = fm;
        } else {
            hi = mid;
        }
        if hi - lo < 1e-15 {
            break;
        }
    }
    0.5 * (lo + hi)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::random::Rng;

    fn point(rng: &mut Rng) -> P3 {
        [
            rng.next_f64() * 2.0 - 1.0,
            rng.next_f64() * 2.0 - 1.0,
            rng.next_f64() * 2.0 - 1.0,
        ]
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
            let k = edges_degree2(v0, v1, w0, w1);
            assert!(k[3].abs() <= 1e-14 * scale && k[4].abs() <= 1e-14 * scale);
            for i in 0..16 {
                let phi = i as f64 * TAU / 16.0 + 0.1;
                let (s, co) = phi.sin_cos();
                let direct = edges_direct(v0, v1, w0, w1, phi);
                assert!((a * co + b * s + c - direct).abs() <= 1e-13 * scale);
                assert!((trig2(&k, phi) - direct).abs() <= 1e-13 * scale);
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
            if let Roots::Angles(roots) = trig1(a, b, c, 1e-14 * scale, 0.0) {
                for (phi, _) in roots.iter() {
                    found += 1;
                    assert!(edges_direct(v0, v1, w0, w1, phi).abs() <= 1e-12 * scale);
                }
            }
        }
        assert!(found > 500);
    }
}
