//! Paper lying in one plane: convex rings in 2D, the paper two of them share
//! once each is shrunk, and the footprint tests built on it.
//!
//! Not `oristudio_geometry::convex`'s clipping: that merges points within
//! its `MIN_EDGE` (1e-8, a hundredth of `TOL`) and skips edges shorter than
//! it, which is right for faces at `TOL` but would swallow this module's
//! bands, which are parameters (the comparison with sampling runs bands of
//! 1e-10). Here a shrink is applied exactly and nothing is merged. The one
//! test taken from it is its penetration, in [`fold_overlap`], whose point is
//! to be Fold's own.

use oristudio_geometry::convex;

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

/// A polygon lying in a plane, drawn in the plane's basis `(e1, e2)`
/// ([`plane_basis`]), counter-clockwise.
fn drawn(list: &[P3], (e1, e2): (P3, P3)) -> Vec<P2> {
    ccw(list.iter().map(|&p| [dot(p, e1), dot(p, e2)]).collect())
}

/// The area of the paper two convex polygons lying in one plane (unit normal
/// `n`, within the bands) share once each is shrunk by `tol.shrink`, when
/// some of it lies farther than `tol.axis` from the axis; zero otherwise.
/// Both are drawn in the plane as given (`b`'s plane), and the shared paper
/// is cut only by their own edges.
pub(super) fn shared_area(a: &[P3], b: &[P3], n: P3, tol: &Tolerances) -> f64 {
    let (e1, e2) = plane_basis(n);
    let h = b.iter().map(|&p| dot(p, n)).sum::<f64>() / b.len() as f64;
    let shared = shared2(&drawn(a, (e1, e2)), &drawn(b, (e1, e2)), tol.shrink);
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

/// Two convex polygons lying in one plane (unit normal `n`, within the
/// bands) overlap by Fold's own test: drawn in the plane as given, unshrunk,
/// they reach more than `tol.shrink` into each other by the separating-axis
/// test, `oristudio_geometry::convex::penetration`, which, like Fold, leaves
/// out an edge shorter than its `MIN_EDGE`. In Fold's band that is
/// `convex::overlaps`, a penetration over TOL: the test by which a plane's
/// layer order holds a pair (`oristudio_layer_order`'s variables), so the
/// pairs it finds are the pairs Fold's order holds, up to rounding in how
/// the caller draws them.
///
/// Paper whose shrunk footprints share any of it ([`shared_area`]) reaches at
/// least `2 tol.shrink` into the other, so this holds for it, and for thinner
/// overlaps too: a strip between `tol.shrink` and twice it wide overlaps by
/// this test, while the shrunk footprints share none of it.
pub(super) fn fold_overlap(a: &[P3], b: &[P3], n: P3, tol: &Tolerances) -> bool {
    let basis = plane_basis(n);
    convex::penetration(&drawn(a, basis), &drawn(b, basis)) > tol.shrink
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

    /// Two cards in the plane z = 0.2 overlapping along a strip `w` wide:
    /// they overlap by Fold's own test past TOL, exactly when
    /// `convex::overlaps` says so, either way round and turned in their
    /// plane, while their shrunk footprints share paper only past twice it.
    #[test]
    fn folds_overlap_test_takes_strips_too_thin_to_share_shrunk_paper() {
        let tol = Tolerances::FOLD;
        let n = [0.0, 0.0, 1.0];
        let (s, c) = 0.7f64.sin_cos();
        let card = |y0: f64, y1: f64| -> Vec<P3> {
            [[0.3, y0], [0.6, y0], [0.6, y1], [0.3, y1]]
                .iter()
                .map(|&[x, y]| [x * c - y * s, x * s + y * c, 0.2])
                .collect()
        };
        let flat = |p: &[P3]| -> Vec<P2> { ccw(p.iter().map(|q| [q[0], q[1]]).collect()) };
        let a = card(-0.1, 0.1);
        for k in [0.5, 0.8, 1.2, 1.5, 1.9, 2.002, 3.0] {
            let b = card(0.1 - k * tol.shrink, 0.4);
            for (p, q) in [(&a, &b), (&b, &a)] {
                assert_eq!(fold_overlap(p, q, n, &tol), k > 1.0, "{k} TOL");
                assert_eq!(
                    fold_overlap(p, q, n, &tol),
                    convex::overlaps(&flat(p), &flat(q)),
                    "{k} TOL"
                );
                assert_eq!(shared_area(p, q, n, &tol) > 0.0, k > 2.0, "{k} TOL");
            }
        }
    }
}
