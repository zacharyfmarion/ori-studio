//! The static tests at one angle: Edit's coplanarity, the crossing test with
//! its bands, and which side of a stationary polygon the moving one lies on.
//!
//! Everything is in the axis frame, the moving polygon turned by φ (given as
//! `c = cos φ`, `s = sin φ`). A turned plane keeps its offset: `n · x = d`
//! turns to `R n · x = d`.

use super::Tolerances;
use super::planar::{area2, ccw, plane_basis, shared2};
use super::polygon::Prepared;
use super::vector::{P2, P3, add, cross, dot, norm, radius, rot, scale, sub, unit};

/// What the static test finds between the turned moving polygon and a
/// stationary one.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(super) enum Static {
    /// Their interiors share a point off the axis, and each reaches farther
    /// than `tol.depth` beyond the other's plane on both sides: paper through
    /// paper.
    Crossing,
    /// Their interiors share a point off the axis, but one of them reaches no
    /// farther than `tol.depth` beyond the other's plane on some side: a
    /// crossing shallower than the band. On its own a touch; next to a deeper
    /// crossing, where that crossing starts.
    Shallow,
    /// The polygons themselves meet, but their interiors do not cross: they
    /// share no chord, or share one only within `tol.axis` of the axis. Paper
    /// within the bands of a crossing, which can still cross elsewhere in the
    /// piece of the turn it was tested in.
    Touching,
    /// Their planes coincide by Edit's test ([`coplanar`]): the footprint
    /// test's business.
    Coplanar,
    /// The polygons do not meet at all.
    Clear,
}

/// Edit's coplanarity (`same_plane`, `oristudio-cp/src/folding3d/planes.rs`)
/// with the moving polygon turned: the normals within `tol.parallel` as an
/// angle, the sign resolved against each other, and the centroids' offset
/// along the normals' bisector within `tol.contact`. Symmetric, as Edit's is.
pub(super) fn coplanar(a: &Prepared, b: &Prepared, c: f64, s: f64, tol: &Tolerances) -> bool {
    let n1 = rot(a.normal, c, s);
    let n2 = if dot(n1, b.normal) < 0.0 {
        scale(b.normal, -1.0)
    } else {
        b.normal
    };
    let angle = norm(cross(n1, n2)).atan2(dot(n1, n2));
    if angle > tol.parallel {
        return false;
    }
    let Some(bisector) = unit(add(n1, n2)) else {
        return false;
    };
    dot(bisector, sub(rot(a.centroid, c, s), b.centroid)).abs() <= tol.contact
}

/// How far each polygon reaches on either side of the other's plane:
/// `[lowest, highest]` of the turned moving corners above the stationary
/// plane, then of the stationary corners above the turned moving plane. Each
/// distance is `a cos φ + b sin φ + c`, so where one passes `±tol.depth` is
/// exact.
fn reach(a: &Prepared, b: &Prepared, c: f64, s: f64) -> ([f64; 2], [f64; 2]) {
    let n1 = rot(a.normal, c, s);
    let mut ra = [f64::INFINITY, f64::NEG_INFINITY];
    for &v in &a.pts {
        let d = dot(b.normal, rot(v, c, s)) - b.offset;
        ra = [ra[0].min(d), ra[1].max(d)];
    }
    let mut rb = [f64::INFINITY, f64::NEG_INFINITY];
    for &w in &b.pts {
        let d = dot(n1, w) - a.offset;
        rb = [rb[0].min(d), rb[1].max(d)];
    }
    (ra, rb)
}

/// Each polygon reaches farther than `depth` beyond the other's plane on
/// both sides.
fn deep(a: &Prepared, b: &Prepared, c: f64, s: f64, depth: f64) -> bool {
    let (ra, rb) = reach(a, b, c, s);
    ra[0] < -depth && ra[1] > depth && rb[0] < -depth && rb[1] > depth
}

/// The static test: do the moving polygon turned by φ and the stationary one
/// cross? Interiors are the polygons shrunk by `tol.shrink`, and cross where
/// they share a chord, of any length; a crossing must reach farther than
/// `tol.axis` from the axis, and is [`Static::Shallow`] unless each polygon
/// reaches farther than `tol.depth` beyond the other's plane on both sides.
/// Polygons that meet without crossing are [`Static::Touching`].
///
/// Every band here changes its answer only at a root of
/// `a cos φ + b sin φ + c`: the interiors start or stop sharing a chord at
/// their own contacts, a chord leaves the axis band where a point of an
/// interior's edge at `tol.axis` from the axis lies in the other plane, and a
/// corner passes the depth band where its distance is `±tol.depth`. So
/// between those angles one test decides (the module's "Exactness"). A bar on
/// the chord's length would have no such root.
pub(super) fn crossing(a: &Prepared, b: &Prepared, c: f64, s: f64, tol: &Tolerances) -> Static {
    if coplanar(a, b, c, s, tol) {
        return Static::Coplanar;
    }
    let n1 = rot(a.normal, c, s);
    let n2 = b.normal;
    let l = cross(n1, n2);
    let ll = dot(l, l);
    if ll <= 1e-30 {
        // Parallel and, not being coplanar, apart.
        return Static::Clear;
    }
    // A point on both planes, and the common line's direction. For nearly
    // parallel planes that point is far away; slide it along the line to the
    // foot of the stationary polygon's first corner, so the chords are
    // measured from nearby.
    let x0 = scale(
        add(scale(cross(n2, l), a.offset), scale(cross(l, n1), b.offset)),
        1.0 / ll,
    );
    let dir = scale(l, 1.0 / ll.sqrt());
    let x0 = add(x0, scale(dir, dot(sub(b.pts[0], x0), dir)));
    let turned = Some((c, s));
    let (Some(whole_a), inner_a) = chords(&a.edge_n, &a.edge_d, x0, dir, turned, tol.shrink) else {
        return Static::Clear;
    };
    let (Some(whole_b), inner_b) = chords(&b.edge_n, &b.edge_d, x0, dir, None, tol.shrink) else {
        return Static::Clear;
    };
    if whole_a[1].min(whole_b[1]) < whole_a[0].max(whole_b[0]) {
        return Static::Clear;
    }
    // The paper meets; do the interiors cross?
    let (Some([a0, a1]), Some([b0, b1])) = (inner_a, inner_b) else {
        return Static::Touching;
    };
    let lo = a0.max(b0);
    let hi = a1.min(b1);
    if hi <= lo {
        return Static::Touching;
    }
    let p = add(x0, scale(dir, lo));
    let q = add(x0, scale(dir, hi));
    if radius(p).max(radius(q)) <= tol.axis {
        return Static::Touching;
    }
    if deep(a, b, c, s, tol.depth) {
        Static::Crossing
    } else {
        Static::Shallow
    }
}

/// The intervals of `x0 + t·dir` (a line in the polygon's plane) inside the
/// polygon, and inside it shrunk by `shrink`; none for one the line misses.
/// `turn` turns the polygon first. The interior's is the polygon's with each
/// edge moved in, so it lies inside the polygon's.
fn chords(
    edge_n: &[P3],
    edge_d: &[f64],
    x0: P3,
    dir: P3,
    turn: Option<(f64, f64)>,
    shrink: f64,
) -> (Option<[f64; 2]>, Option<[f64; 2]>) {
    let (mut lo, mut hi) = (f64::NEG_INFINITY, f64::INFINITY);
    let (mut inner_lo, mut inner_hi) = (f64::NEG_INFINITY, f64::INFINITY);
    let mut inner_misses = false;
    for (&en, &ed) in edge_n.iter().zip(edge_d) {
        let en = match turn {
            Some((c, s)) => rot(en, c, s),
            None => en,
        };
        // en · (x0 + t dir) − ed ≥ 0, and ≥ shrink inside.
        let g0 = dot(en, x0) - ed;
        let g1 = dot(en, dir);
        if g1.abs() <= 1e-15 {
            if g0 < 0.0 {
                return (None, None);
            }
            inner_misses |= g0 - shrink < 0.0;
            continue;
        }
        let (t, inner_t) = (-g0 / g1, -(g0 - shrink) / g1);
        if g1 > 0.0 {
            lo = lo.max(t);
            inner_lo = inner_lo.max(inner_t);
        } else {
            hi = hi.min(t);
            inner_hi = inner_hi.min(inner_t);
        }
        if lo > hi {
            return (None, None);
        }
    }
    let interval =
        |lo: f64, hi: f64| (lo <= hi && lo.is_finite() && hi.is_finite()).then_some([lo, hi]);
    let inner = if inner_misses {
        None
    } else {
        interval(inner_lo, inner_hi)
    };
    (interval(lo, hi), inner)
}

/// Which side of the stationary plane the turned moving polygon lies on over
/// the stationary paper its projection covers: the sign of the moving
/// plane's height above the stationary plane (along its normal) at the
/// corner of that covered paper where the height is largest. None when it
/// covers none of it, or stands edge on to it. No band: a sweep through
/// nearly coplanar paper is shallower than every band, and only the sign
/// says which side it is on.
pub(super) fn side_over(a: &Prepared, b: &Prepared, c: f64, s: f64) -> Option<f64> {
    let n1 = rot(a.normal, c, s);
    let tilt = dot(n1, b.normal);
    if tilt.abs() < 1e-12 {
        return None;
    }
    let (e1, e2) = plane_basis(b.normal);
    let flat = |p: P3| -> P2 { [dot(p, e1), dot(p, e2)] };
    let fa = ccw(a.pts.iter().map(|&p| flat(rot(p, c, s))).collect());
    let fb = ccw(b.pts.iter().map(|&p| flat(p)).collect());
    let covered = shared2(&fb, &fa, 0.0);
    if covered.len() < 3 || area2(&covered) <= 0.0 {
        return None;
    }
    let lift = |[u, v]: P2| add(add(scale(e1, u), scale(e2, v)), scale(b.normal, b.offset));
    let mut extreme: f64 = 0.0;
    for q in covered {
        let h = (a.offset - dot(n1, lift(q))) / tilt;
        if h.abs() > extreme.abs() {
            extreme = h;
        }
    }
    (extreme != 0.0).then_some(extreme.signum())
}

#[cfg(test)]
mod tests {
    use super::super::Polygon;
    use super::super::frame::AxisFrame;
    use super::*;
    use crate::random::Rng;

    fn prepared(id: u32, points: Vec<P3>) -> Prepared {
        let frame = AxisFrame::new([0.0; 3], [0.0, 0.0, 1.0]).expect("a frame");
        Prepared::new(0, &Polygon { id, points }, &frame, &Tolerances::FOLD).expect("a polygon")
    }

    /// The coplanarity here is Edit's, case for case: random pairs of planes
    /// near and far from each other's bands, through Edit's own `same_plane`
    /// at span 1 (the sheet's longer side is Fold's unit).
    #[test]
    fn coplanarity_is_edits_same_plane() {
        use oristudio_cp::folding3d::Fold3dTolerances;
        use oristudio_cp::folding3d::planes::same_plane;
        let tol = Tolerances::FOLD;
        let edit = Fold3dTolerances::DEFAULT;
        assert_eq!(tol.parallel, edit.angle_radians);
        assert_eq!(tol.contact, edit.distance_relative);
        assert_eq!(tol.area, edit.overlap_area_relative);
        let mut rng = Rng::new(0xc0_91a4);
        let (mut within, mut without) = (0, 0);
        for _ in 0..4000 {
            // A card, and a second one turned off it by an angle and moved off
            // it by an offset, each drawn across the bands.
            let angle = 10f64.powf(-9.0 + 3.0 * rng.next_f64());
            let offset = 10f64.powf(-8.0 + 3.0 * rng.next_f64());
            let flip = rng.chance(0.5);
            let base = vec![
                [0.1, 0.2, 0.3],
                [0.6, 0.2, 0.3],
                [0.6, 0.7, 0.3],
                [0.1, 0.7, 0.3],
            ];
            let (sa, ca) = angle.sin_cos();
            // Turned about the line y = 0.45, z = 0.3, then lifted.
            let mut other: Vec<P3> = base
                .iter()
                .map(|p| {
                    let (y, z) = (p[1] - 0.45, p[2] - 0.3);
                    [p[0], 0.45 + y * ca - z * sa, 0.3 + y * sa + z * ca + offset]
                })
                .collect();
            if flip {
                other.reverse();
            }
            let a = prepared(1, base);
            let b = prepared(2, other);
            let ours = coplanar(&a, &b, 1.0, 0.0, &tol);
            let theirs = same_plane(a.normal, a.centroid, b.normal, b.centroid, edit, 1.0);
            assert_eq!(ours, theirs, "angle {angle:e}, offset {offset:e}");
            if ours {
                within += 1;
            } else {
                without += 1;
            }
        }
        assert!(
            within > 400 && without > 400,
            "{within} within, {without} not"
        );
    }

    #[test]
    fn a_card_through_a_wall_crosses_and_one_beside_it_does_not() {
        let tol = Tolerances::FOLD;
        let wall = prepared(
            1,
            vec![
                [0.5, -0.5, -0.5],
                [0.5, 0.5, -0.5],
                [0.5, 0.5, 0.5],
                [0.5, -0.5, 0.5],
            ],
        );
        let card = |x0: f64| {
            prepared(
                2,
                vec![
                    [x0, -0.1, 0.0],
                    [x0 + 0.4, -0.1, 0.0],
                    [x0 + 0.4, 0.1, 0.0],
                    [x0, 0.1, 0.0],
                ],
            )
        };
        assert_eq!(
            crossing(&card(0.3), &wall, 1.0, 0.0, &tol),
            Static::Crossing
        );
        assert_eq!(crossing(&card(0.6), &wall, 1.0, 0.0, &tol), Static::Clear);
        // Edge on to the wall: no side.
        assert_eq!(side_over(&card(0.6), &wall, 1.0, 0.0), None);
    }

    #[test]
    fn a_crossing_of_nearly_parallel_cards_is_shallow_until_it_is_deep() {
        let tol = Tolerances::FOLD;
        let table = prepared(
            1,
            vec![
                [0.0, 0.0, 0.0],
                [1.0, 0.0, 0.0],
                [1.0, 1.0, 0.0],
                [0.0, 1.0, 0.0],
            ],
        );
        // Tilted by ε about the line y = 0.5 of the table.
        let tilted = |eps: f64| {
            prepared(
                2,
                vec![
                    [0.0, 0.0, -0.5 * eps],
                    [1.0, 0.0, -0.5 * eps],
                    [1.0, 1.0, 0.5 * eps],
                    [0.0, 1.0, 0.5 * eps],
                ],
            )
        };
        // Within Edit's parallel bar: coplanar, the footprint test's.
        assert_eq!(
            crossing(&tilted(5e-8), &table, 1.0, 0.0, &tol),
            Static::Coplanar
        );
        // Past it, but no corner more than the depth band from the other
        // plane: shallow.
        assert_eq!(
            crossing(&tilted(3e-7), &table, 1.0, 0.0, &tol),
            Static::Shallow
        );
        assert_eq!(
            crossing(&tilted(1e-3), &table, 1.0, 0.0, &tol),
            Static::Crossing
        );
        // A card standing on the table, its foot through it by `dip`: inside
        // the shrink band the paper meets but the interiors do not cross;
        // lifted off, it does not meet at all.
        let standing = |dip: f64| {
            prepared(
                4,
                vec![
                    [0.2, 0.3, -dip],
                    [0.8, 0.3, -dip],
                    [0.8, 0.3, 0.5],
                    [0.2, 0.3, 0.5],
                ],
            )
        };
        assert_eq!(
            crossing(&standing(5e-7), &table, 1.0, 0.0, &tol),
            Static::Touching
        );
        assert_eq!(
            crossing(&standing(-1e-3), &table, 1.0, 0.0, &tol),
            Static::Clear
        );
        assert_eq!(
            crossing(&standing(1e-2), &table, 1.0, 0.0, &tol),
            Static::Crossing
        );
        // Lifted clear of the table, it lies over it on its front side.
        let lifted = prepared(
            3,
            vec![
                [0.0, 0.0, 0.1],
                [1.0, 0.0, 0.1],
                [1.0, 1.0, 0.1 + 1e-3],
                [0.0, 1.0, 0.1 + 1e-3],
            ],
        );
        assert_eq!(side_over(&lifted, &table, 1.0, 0.0), Some(1.0));
    }
}
