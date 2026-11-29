//! Paper lying in one plane: convex rings in 2D, the paper two of them share
//! once each is shrunk, and the footprint tests built on it.
//!
//! Not `oristudio_geometry::convex`'s clipping: that merges points within
//! its `MIN_EDGE` (1e-8, a hundredth of `TOL`) and skips edges shorter than
//! it, which is right for faces at `TOL` but would swallow this module's
//! bands, which are parameters (the comparison with sampling runs bands of
//! 1e-10). Here a shrink is applied exactly and nothing is merged.

use super::Tolerances;
use super::vector::{P2, P3, add, cross, dot, radius, scale, unit};

/// The signed area of a ring in the plane, positive counter-clockwise.
pub(super) fn area2(ring: &[P2]) -> f64 {
    let n = ring.len();
    let mut sum = 0.0;
    for i in 0..n {
        let (p, q) = (ring[i], ring[(i + 1) % n]);
        sum += p[0] * q[1] - p[1] * q[0];
    }
    0.5 * sum
}

/// The ring, counter-clockwise.
pub(super) fn ccw(mut ring: Vec<P2>) -> Vec<P2> {
    if area2(&ring) < 0.0 {
        ring.reverse();
    }
    ring
}

/// The part of a convex ring where `n · x ≥ d` (one Sutherland–Hodgman
/// step).
fn keep_side(ring: &[P2], n: P2, d: f64) -> Vec<P2> {
    let m = ring.len();
    let mut out = Vec::with_capacity(m + 1);
    for i in 0..m {
        let (p, q) = (ring[i], ring[(i + 1) % m]);
        let (fp, fq) = (n[0] * p[0] + n[1] * p[1] - d, n[0] * q[0] + n[1] * q[1] - d);
        if fp >= 0.0 {
            out.push(p);
        }
        if (fp >= 0.0) != (fq >= 0.0) {
            let t = fp / (fp - fq);
            out.push([p[0] + t * (q[0] - p[0]), p[1] + t * (q[1] - p[1])]);
        }
    }
    out
}

/// `subject` cut by every edge of the convex counter-clockwise `ring`, each
/// moved inwards by `shrink`. The cutting lines are always the edges of a
/// ring as given, never of one already cut: a cut can leave two corners
/// within rounding of each other, and the "edge" between them has a
/// direction that is all rounding.
fn cut_by_edges(mut subject: Vec<P2>, ring: &[P2], shrink: f64) -> Vec<P2> {
    let m = ring.len();
    for i in 0..m {
        let (p, q) = (ring[i], ring[(i + 1) % m]);
        let e = [q[0] - p[0], q[1] - p[1]];
        let len = e[0].hypot(e[1]);
        if len == 0.0 {
            continue;
        }
        let n = [-e[1] / len, e[0] / len];
        subject = keep_side(&subject, n, n[0] * p[0] + n[1] * p[1] + shrink);
        if subject.is_empty() {
            break;
        }
    }
    subject
}

/// The paper two convex counter-clockwise rings share once each is shrunk by
/// `shrink`: `a` cut by every edge of both, each edge moved inwards by it
/// (for convex rings that is exactly the shrink of each). Empty when they
/// share none.
pub(super) fn shared2(a: &[P2], b: &[P2], shrink: f64) -> Vec<P2> {
    let own = cut_by_edges(a.to_vec(), a, shrink);
    cut_by_edges(own, b, shrink)
}

/// A convex counter-clockwise ring shrunk by `shrink`: cut by each of its
/// own edges moved inwards by it. Its corners can come within rounding of
/// each other, so it is a polygon to cut, never one to cut with.
pub(super) fn shrunk2(ring: &[P2], shrink: f64) -> Vec<P2> {
    cut_by_edges(ring.to_vec(), ring, shrink)
}

/// A right-handed basis `(e1, e2)` of the plane with unit normal `n`
/// (`e1 × e2 = n`).
pub(super) fn plane_basis(n: P3) -> (P3, P3) {
    let k = (0..3)
        .min_by(|&i, &j| n[i].abs().total_cmp(&n[j].abs()))
        .unwrap_or(0);
    let mut seed = [0.0; 3];
    seed[k] = 1.0;
    let e1 = unit(cross(n, seed)).unwrap_or([1.0, 0.0, 0.0]);
    (e1, cross(n, e1))
}

/// The area of the paper two convex polygons lying in one plane (unit normal
/// `n`, within the bands) share once each is shrunk by `tol.shrink`, when
/// some of it lies farther than `tol.axis` from the axis; zero otherwise.
/// Both are drawn in the plane as given (`b`'s plane), and the shared paper
/// is cut only by their own edges.
pub(super) fn shared_area(a: &[P3], b: &[P3], n: P3, tol: &Tolerances) -> f64 {
    let (e1, e2) = plane_basis(n);
    let h = b.iter().map(|&p| dot(p, n)).sum::<f64>() / b.len() as f64;
    let flat = |list: &[P3]| ccw(list.iter().map(|&p| [dot(p, e1), dot(p, e2)]).collect());
    let shared = shared2(&flat(a), &flat(b), tol.shrink);
    let off_axis = shared
        .iter()
        .any(|&[u, v]| radius(add(add(scale(e1, u), scale(e2, v)), scale(n, h))) > tol.axis);
    if shared.len() >= 3 && off_axis {
        area2(&shared)
    } else {
        0.0
    }
}

/// Two convex polygons lying in one plane (unit normal `n`, within the
/// bands) share paper: shrunk by `tol.shrink`, they overlap by more than
/// `tol.area` (Edit's touching-against-stacked bar), somewhere farther than
/// `tol.axis` from the axis.
pub(super) fn footprints_overlap(a: &[P3], b: &[P3], n: P3, tol: &Tolerances) -> bool {
    shared_area(a, b, n, tol) > tol.area
}

/// [`footprints_overlap`] for two footprints drawn in one plane through the
/// axis, in `(s, z)`: the axis is `s = 0`.
pub(super) fn images_overlap(a: &[P2], b: &[P2], tol: &Tolerances) -> bool {
    let shared = shared2(a, b, tol.shrink);
    shared.len() >= 3 && area2(&shared) > tol.area && shared.iter().any(|p| p[0].abs() > tol.axis)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn shared_paper_of_two_squares() {
        let a = [[0.0, 0.0], [2.0, 0.0], [2.0, 2.0], [0.0, 2.0]];
        let b = [[1.0, 1.0], [3.0, 1.0], [3.0, 3.0], [1.0, 3.0]];
        assert!((area2(&shared2(&a, &b, 0.0)) - 1.0).abs() < 1e-12);
        assert!((area2(&shared2(&a, &b, 0.25)) - 0.25).abs() < 1e-12);
        // Shrunk by half a unit each they only touch at a corner.
        assert!(area2(&shared2(&a, &b, 0.5)).abs() < 1e-12);
    }

    #[test]
    fn the_basis_is_right_handed() {
        for n in [[0.0, 0.0, 1.0], [0.6, 0.0, -0.8], [0.0, -1.0, 0.0]] {
            let (e1, e2) = plane_basis(n);
            let c = cross(e1, e2);
            assert!((c[0] - n[0]).abs() + (c[1] - n[1]).abs() + (c[2] - n[2]).abs() < 1e-15);
        }
    }

    #[test]
    fn neighbours_sharing_an_edge_share_no_paper() {
        let tol = Tolerances::FOLD;
        let a = [[0.0, 0.0], [1.0, 0.0], [1.0, 1.0], [0.0, 1.0]];
        let b = [[1.0, 0.0], [2.0, 0.0], [2.0, 1.0], [1.0, 1.0]];
        assert!(!images_overlap(&a, &b, &tol));
        // Overlapping by a sliver thinner than twice the shrink: still none.
        let c = [
            [0.999_999_5, 0.0],
            [2.0, 0.0],
            [2.0, 1.0],
            [0.999_999_5, 1.0],
        ];
        assert!(!images_overlap(&a, &c, &tol));
        let d = [[0.9, 0.0], [2.0, 0.0], [2.0, 1.0], [0.9, 1.0]];
        assert!(images_overlap(&a, &d, &tol));
    }
}
