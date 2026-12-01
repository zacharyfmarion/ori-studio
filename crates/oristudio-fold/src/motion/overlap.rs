//! Paper lying in one plane overlaps by the landing's own test,
//! `oristudio_geometry::convex::overlaps`: the two footprints' penetration by
//! the separating-axis test passes the bar (`tol.shrink`, TOL in Fold's
//! band). That holds when, for every edge line of either polygon, some corner
//! of the other lies more than the bar inside it
//! (`convex::overlaps_with_planes`), an edge shorter than `convex::MIN_EDGE`
//! left out as Fold leaves it out. Every in-plane question of the check asks
//! this one test: a layer stacked as the turn starts, paper sliding onto
//! paper edge on, and paper meeting paper at a coincidence of planes.
//!
//! Along a turn, each of those distances less the bar is an *atom* of the
//! form `x cos φ + y sin φ + z` ([`super::roots`]): a moving corner against a
//! stationary edge line, or a stationary corner, read in the moving
//! polygon's frame, against one of its edge lines, which turn with it. An
//! edge line is the plane through the edge square to its polygon's plane, so
//! a corner's distance from it is the distance in that plane, which for paper
//! lying in one plane is the distance in the plane both share. So the turns
//! at which the test holds are an intersection over edge lines of unions
//! over corners of arcs bounded by the atoms' closed-form roots: between two
//! consecutive roots no atom changes sign, and one evaluation decides the
//! whole piece ([`Overlap::cuts`], [`Overlap::holds`]). No sampling and no
//! area bar.
//!
//! Where the test starts to hold, the atom that bound it is zero: the
//! penetration is the bar there, up to rounding. At the double-precision
//! stop the landing's own `convex::penetration` comes out within about 1e-16
//! of the bar either side (TOL − 1.1e-14 to TOL + 1.3e-16 measured), so the
//! landing can see paper landed exactly there overlap by an ulp. The 3D fold
//! never lands there: it lands at most at its stop's detent, rounded back
//! from the stop by a unit or two (`spatial::fold::sweep::detent`), where the
//! paper touches and the landing accepts it.

use oristudio_geometry::convex::{self, MIN_EDGE};

use super::Tolerances;
use super::polygon::Prepared;
use super::roots::{self, trig1};
use super::vector::{P2, P3, norm, sub};

/// One moving and one stationary polygon's atoms of the overlap test, grouped
/// by edge line.
#[derive(Debug, Clone)]
pub(super) struct Overlap {
    /// Per stationary edge line, the atom of every moving corner, in runs of
    /// `moving_corners`.
    onto_stationary: Vec<(f64, f64, f64)>,
    moving_corners: usize,
    /// Per moving edge line, the atom of every stationary corner, in runs of
    /// `stationary_corners`.
    onto_moving: Vec<(f64, f64, f64)>,
    stationary_corners: usize,
}

impl Overlap {
    /// The atoms of `a` (moving) against `b` (stationary), the bar
    /// `tol.shrink`.
    pub(super) fn new(a: &Prepared, b: &Prepared, tol: &Tolerances) -> Overlap {
        let bar = tol.shrink;
        let mut onto_stationary = Vec::new();
        for j in usable_edges(&b.pts) {
            let (n, d) = (b.edge_n[j], b.edge_d[j] + bar);
            onto_stationary.extend(a.pts.iter().map(|&v| roots::moving_vertex(n, d, v)));
        }
        let mut onto_moving = Vec::new();
        for k in usable_edges(&a.pts) {
            let (n, d) = (a.edge_n[k], a.edge_d[k] + bar);
            onto_moving.extend(b.pts.iter().map(|&w| roots::stationary_vertex(n, d, w)));
        }
        Overlap {
            onto_stationary,
            moving_corners: a.pts.len().max(1),
            onto_moving,
            stationary_corners: b.pts.len().max(1),
        }
    }

    /// The test, with the moving polygon turned by the angle whose cosine is
    /// `c` and sine `s`: every edge line of either has a corner of the other
    /// more than the bar inside it. No usable edge at all is no overlap, as
    /// in `convex`.
    pub(super) fn holds(&self, c: f64, s: f64) -> bool {
        let reached =
            |line: &[(f64, f64, f64)]| line.iter().any(|&(x, y, z)| x * c + y * s + z > 0.0);
        (!self.onto_stationary.is_empty() || !self.onto_moving.is_empty())
            && self
                .onto_stationary
                .chunks(self.moving_corners)
                .all(reached)
            && self
                .onto_moving
                .chunks(self.stationary_corners)
                .all(reached)
    }

    /// Every root of every atom strictly inside `(lo, hi)`, added to `out`:
    /// the only turns at which [`Overlap::holds`] can change.
    pub(super) fn cuts(&self, lo: f64, hi: f64, out: &mut Vec<f64>) {
        for &(x, y, z) in self.onto_stationary.iter().chain(&self.onto_moving) {
            out.extend(
                trig1(x, y, z, 1e-15, 0.0)
                    .iter()
                    .map(|(phi, _)| phi)
                    .filter(|&phi| phi > lo && phi < hi),
            );
        }
    }
}

/// The edges, from corner `i` to the next, that the test reads: those at
/// least `convex::MIN_EDGE` long.
fn usable_edges(pts: &[P3]) -> impl Iterator<Item = usize> + '_ {
    let n = pts.len();
    (0..n).filter(move |&i| norm(sub(pts[(i + 1) % n], pts[i])) >= MIN_EDGE)
}

/// A counter-clockwise footprint drawn in a plane through the axis, in
/// `(s, z)` (a polygon's `axial_image`, or its mirror image), with what the
/// test reads from it: its edge planes (`convex::edge_planes`) and its
/// bounds. A footprint is met at every coincidence of its plane, and past a
/// half turn a flat parent's every moving footprint meets every stationary
/// one, so these are found once per footprint, not once per pair, and most
/// pairs are settled by their bounds alone ([`Image::overlaps`]).
#[derive(Debug, Clone)]
pub(super) struct Image {
    points: Vec<P2>,
    planes: Vec<convex::HalfPlane>,
    /// `[s_lo, z_lo, s_hi, z_hi]`.
    bounds: [f64; 4],
    /// How far an edge line of the footprint may turn from one of its convex
    /// hull's, in radians: the farthest a corner lies outside one of its own
    /// edge lines, over its shortest edge. Rounding, for paper Fold cuts;
    /// infinite when the test leaves an edge out (shorter than
    /// `convex::MIN_EDGE`), whose line it then never reads.
    bend: f64,
}

impl Image {
    pub(super) fn new(points: Vec<P2>) -> Image {
        let planes = convex::edge_planes(&points);
        let bounds = points.iter().fold(
            [
                f64::INFINITY,
                f64::INFINITY,
                f64::NEG_INFINITY,
                f64::NEG_INFINITY,
            ],
            |b, &[s, z]| [b[0].min(s), b[1].min(z), b[2].max(s), b[3].max(z)],
        );
        let n = points.len();
        let shortest = (0..n)
            .map(|i| {
                let [a, b] = [points[i], points[(i + 1) % n]];
                (b[0] - a[0]).hypot(b[1] - a[1])
            })
            .fold(f64::INFINITY, f64::min);
        let outside = planes
            .iter()
            .flat_map(|plane| points.iter().map(|&x| -plane.signed_distance(x)))
            .fold(0.0, f64::max);
        let bend = if planes.len() == n && shortest > 0.0 {
            outside / shortest
        } else {
            f64::INFINITY
        };
        Image {
            points,
            planes,
            bounds,
            bend,
        }
    }

    /// The test on two footprints drawn in one plane through the axis:
    /// `convex::penetration` itself past `tol.shrink`, which is the same test
    /// drawn in the plane, answered from the planes kept
    /// (`convex::overlaps_with_planes`, the same answer).
    ///
    /// Two footprints whose bounds overlap by at most half the bar along `s`
    /// or `z` do not overlap, and are settled without the planes
    /// ([`Image::settled_apart`]). Over every edge of two convex polygons,
    /// the separating-axis penetration is the least translation that parts
    /// them, and moving one along that axis by the bounds' overlap parts
    /// their bounds, and so them: the penetration is at most that overlap.
    /// The edge lines read are a footprint's hull's turned by at most its
    /// bend, which over the pair's span moves a corner's distance from them
    /// by at most `2 (bend + bend′) span`; that is kept under four tenths of
    /// the bar, so the penetration stays under nine tenths of it. Neighbours
    /// that share an edge, whose bounds touch, are the commonest such pair.
    pub(super) fn overlaps(&self, other: &Image, tol: &Tolerances) -> bool {
        if self.settled_apart(other, tol) {
            return false;
        }
        convex::overlaps_with_planes(
            &self.points,
            &self.planes,
            &other.points,
            &other.planes,
            tol.shrink,
        )
    }

    /// Whether the two footprints' bounds alone say they do not overlap
    /// ([`Image::overlaps`]): their bounds overlap by at most half the bar
    /// along `s` or `z`, and their bends over their span move a distance by
    /// at most four tenths of it ([`Image::bends_within`]).
    pub(super) fn settled_apart(&self, other: &Image, tol: &Tolerances) -> bool {
        let [a, b] = [self.bounds, other.bounds];
        let reach = 0.5 * tol.shrink;
        let apart = a[2] - b[0] <= reach
            || b[2] - a[0] <= reach
            || a[3] - b[1] <= reach
            || b[3] - a[1] <= reach;
        apart && Image::bends_within(self.bend + other.bend, union(a, b), tol)
    }

    /// The bounds, `[s_lo, z_lo, s_hi, z_hi]`.
    pub(super) fn bounds(&self) -> [f64; 4] {
        self.bounds
    }

    /// How far an edge line of the footprint may turn from one of its
    /// hull's, in radians; infinite when the test leaves an edge out.
    pub(super) fn bend(&self) -> f64 {
        self.bend
    }

    /// Whether footprints bending by `bends` together, over bounds
    /// `[s_lo, z_lo, s_hi, z_hi]`, move a corner's distance from an edge line
    /// by at most four tenths of the bar: `2 · bends · span ≤ 0.4 · bar`.
    /// False for an infinite bend.
    pub(super) fn bends_within(bends: f64, bounds: [f64; 4], tol: &Tolerances) -> bool {
        let span = (bounds[2] - bounds[0]).max(bounds[3] - bounds[1]);
        2.0 * bends * span <= 0.4 * tol.shrink
    }
}

/// The bounds `[s_lo, z_lo, s_hi, z_hi]` holding both `a` and `b`.
pub(super) fn union(a: [f64; 4], b: [f64; 4]) -> [f64; 4] {
    [
        a[0].min(b[0]),
        a[1].min(b[1]),
        a[2].max(b[2]),
        a[3].max(b[3]),
    ]
}

#[cfg(test)]
mod tests {
    use super::super::frame::AxisFrame;
    use super::super::planar::ccw;
    use super::super::vector::rot;
    use super::super::{Polygon, Tolerances};
    use super::*;
    use crate::random::Rng;

    fn prepared(id: u32, points: &[P3]) -> Prepared {
        let frame = AxisFrame::new([0.0; 3], [0.0, 0.0, 1.0]).expect("a frame");
        let polygon = Polygon {
            id,
            points: points.to_vec(),
        };
        Prepared::new(0, &polygon, &frame, &Tolerances::FOLD).expect("a polygon")
    }

    /// The landing's own test on the two polygons drawn in their plane
    /// z = const, the moving one turned by φ.
    fn drawn_overlaps(a: &Prepared, b: &Prepared, phi: f64) -> (bool, f64) {
        let (s, c) = phi.sin_cos();
        let flat = |pts: &[P3]| -> Vec<P2> { ccw(pts.iter().map(|p| [p[0], p[1]]).collect()) };
        let turned: Vec<P3> = a.pts.iter().map(|&p| rot(p, c, s)).collect();
        let (fa, fb) = (flat(&turned), flat(&b.pts));
        (convex::overlaps(&fa, &fb), convex::penetration(&fa, &fb))
    }

    /// Two cards in the plane z = 0.2 overlapping along a strip `k` TOL wide,
    /// turned in their plane: the atoms say what `convex::overlaps` says,
    /// either way round, overlapping exactly past TOL.
    #[test]
    fn the_atoms_are_folds_overlap_test_on_strips() {
        let tol = Tolerances::FOLD;
        let (s, c) = 0.7f64.sin_cos();
        let card = |id: u32, y0: f64, y1: f64| {
            let pts: Vec<P3> = [[0.3, y0], [0.6, y0], [0.6, y1], [0.3, y1]]
                .iter()
                .map(|&[x, y]| [x * c - y * s, x * s + y * c, 0.2])
                .collect();
            prepared(id, &pts)
        };
        let a = card(1, -0.1, 0.1);
        for k in [0.5, 0.8, 0.9, 1.1, 1.2, 1.5, 1.9, 2.002, 3.0] {
            let b = card(2, 0.1 - k * tol.shrink, 0.4);
            for (p, q) in [(&a, &b), (&b, &a)] {
                let atoms = Overlap::new(p, q, &tol).holds(1.0, 0.0);
                let (drawn, _) = drawn_overlaps(p, q, 0.0);
                assert_eq!(atoms, k > 1.0, "{k} TOL");
                assert_eq!(atoms, drawn, "{k} TOL");
            }
        }
    }

    /// Images in a plane through the axis: neighbours sharing an edge do not
    /// overlap, nor do two overlapping along a strip no wider than TOL; one a
    /// tenth deep does.
    #[test]
    fn images_sharing_an_edge_or_a_strip_within_tol_do_not_overlap() {
        let tol = Tolerances::FOLD;
        let square = |s0: f64| [[s0, 0.0], [s0 + 1.0, 0.0], [s0 + 1.0, 1.0], [s0, 1.0]];
        let a = square(0.0);
        for (s0, overlaps) in [
            (1.0, false),
            (1.0 - 0.9e-6, false),
            (1.0 - 1.1e-6, true),
            (0.9, true),
        ] {
            let (p, q) = (Image::new(a.to_vec()), Image::new(square(s0).to_vec()));
            assert_eq!(p.overlaps(&q, &tol), overlaps, "{s0}");
            assert_eq!(q.overlaps(&p, &tol), overlaps, "{s0}");
            assert_eq!(convex::penetration(&a, &square(s0)) > tol.shrink, overlaps);
        }
    }

    /// The footprint test settled by the bounds alone (`Image::overlaps`)
    /// is `convex::penetration` past the bar: random convex footprints, some
    /// with a corner on an edge (as Fold inserts them), one placed against
    /// the other along `s` or `z` with their bounds apart, touching, or
    /// overlapping by a little less or more than half the bar, by the bar,
    /// or by much more, and overlapping across; every answer agrees, and
    /// most pairs placed within half the bar are settled by their bounds.
    #[test]
    fn a_footprint_test_its_bounds_settle_agrees_with_the_penetration() {
        let tol = Tolerances::FOLD;
        let mut rng = Rng::new(0x6f76_6572_6c61);
        let footprint = |rng: &mut Rng| -> Vec<P2> {
            let n = 3 + rng.below(4);
            let (rx, rz) = (0.01 + 0.4 * rng.next_f64(), 0.01 + 0.4 * rng.next_f64());
            let turn = std::f64::consts::TAU * rng.next_f64();
            let mut angles: Vec<f64> = (0..n)
                .map(|_| std::f64::consts::TAU * rng.next_f64())
                .collect();
            angles.sort_by(f64::total_cmp);
            let mut ring: Vec<P2> = angles
                .iter()
                .map(|&t| {
                    let [x, z] = [rx * t.cos(), rz * t.sin()];
                    [
                        x * turn.cos() - z * turn.sin(),
                        x * turn.sin() + z * turn.cos(),
                    ]
                })
                .collect();
            if rng.chance(0.3) {
                let i = rng.below(ring.len());
                let [a, b] = [ring[i], ring[(i + 1) % ring.len()]];
                let t = 0.2 + 0.6 * rng.next_f64();
                ring.insert(i + 1, [a[0] + t * (b[0] - a[0]), a[1] + t * (b[1] - a[1])]);
            }
            ccw(ring)
        };
        let bounds = |ring: &[P2]| {
            ring.iter().fold(
                [
                    f64::INFINITY,
                    f64::INFINITY,
                    f64::NEG_INFINITY,
                    f64::NEG_INFINITY,
                ],
                |b, &[s, z]| [b[0].min(s), b[1].min(z), b[2].max(s), b[3].max(z)],
            )
        };
        let overlaps_by = [
            -1e-3, -1e-9, 0.0, 1e-9, 0.4e-6, 0.5e-6, 0.6e-6, 1e-6, 2e-6, 1e-3,
        ];
        let (mut settled, mut within) = (0, 0);
        for k in 0..40_000 {
            let p = footprint(&mut rng);
            let mut q = footprint(&mut rng);
            let (bp, bq) = (bounds(&p), bounds(&q));
            let axis = rng.below(2);
            let across = k % 10 == 9;
            let by = if across {
                // Across: anywhere the two bounds meet along `axis`.
                (bp[axis + 2] - bp[axis] + bq[axis + 2] - bq[axis]) * rng.next_f64()
            } else {
                overlaps_by[rng.below(overlaps_by.len())]
            };
            // q's low side `by` below p's high side along `axis`, and a
            // random offset across it within p's bounds.
            let other = 1 - axis;
            let mut shift = [0.0; 2];
            shift[axis] = bp[axis + 2] - by - bq[axis];
            shift[other] = bp[other] + (bp[other + 2] - bp[other]) * rng.next_f64()
                - (bq[other] + bq[other + 2]) / 2.0;
            for x in &mut q {
                *x = [x[0] + shift[0], x[1] + shift[1]];
            }
            let expected = convex::penetration(&p, &q) > tol.shrink;
            let (a, b) = (Image::new(p), Image::new(q));
            assert_eq!(a.overlaps(&b, &tol), expected, "pair {k}, by {by}");
            assert_eq!(b.overlaps(&a, &tol), expected, "pair {k}, by {by}");
            if !across && by < 0.5e-6 {
                within += 1;
                settled += usize::from(a.settled_apart(&b, &tol));
            }
        }
        assert!(settled * 10 >= within * 9, "{settled} of {within} settled");
    }

    /// Random convex polygons in one plane perpendicular to the axis, the
    /// moving one at random turns: the atoms agree with `convex::overlaps` on
    /// the footprints drawn in the plane wherever the penetration is not
    /// within rounding of the bar, and the test changes only at the cuts.
    #[test]
    fn the_atoms_agree_with_convex_overlaps_and_change_only_at_their_roots() {
        let tol = Tolerances::FOLD;
        let mut rng = Rng::new(0x000e_71a9);
        let polygon = |rng: &mut Rng, id: u32, centre: [f64; 2], size: f64| {
            let count = 3 + rng.below(4);
            let mut angles: Vec<f64> = (0..count)
                .map(|_| std::f64::consts::TAU * rng.next_f64())
                .collect();
            angles.sort_by(f64::total_cmp);
            angles.dedup_by(|x, y| (*x - *y).abs() < 0.3);
            if angles.len() < 3
                || angles[0] + std::f64::consts::TAU - angles[angles.len() - 1] < 0.3
            {
                return None;
            }
            let pts: Vec<P3> = angles
                .iter()
                .map(|&t| [centre[0] + size * t.cos(), centre[1] + size * t.sin(), 0.2])
                .collect();
            Some(prepared(id, &pts))
        };
        let (mut both, mut checked, mut changes) = (0, 0, 0);
        while both < 300 {
            let [ra, alpha, size_a, rb, beta, size_b] = [
                0.2 + 0.4 * rng.next_f64(),
                std::f64::consts::TAU * rng.next_f64(),
                0.1 + 0.2 * rng.next_f64(),
                0.2 + 0.4 * rng.next_f64(),
                std::f64::consts::TAU * rng.next_f64(),
                0.1 + 0.2 * rng.next_f64(),
            ];
            let a = polygon(&mut rng, 1, [ra * alpha.cos(), ra * alpha.sin()], size_a);
            let b = polygon(&mut rng, 2, [rb * beta.cos(), rb * beta.sin()], size_b);
            let (Some(a), Some(b)) = (a, b) else {
                continue;
            };
            both += 1;
            let overlap = Overlap::new(&a, &b, &tol);
            let mut cuts = vec![0.0, std::f64::consts::TAU];
            overlap.cuts(0.0, std::f64::consts::TAU, &mut cuts);
            cuts.sort_by(f64::total_cmp);
            for piece in cuts.windows(2) {
                let (lo, hi) = (piece[0], piece[1]);
                if hi - lo < 1e-9 {
                    continue;
                }
                let mid = 0.5 * (lo + hi);
                let (s, c) = mid.sin_cos();
                let here = overlap.holds(c, s);
                // Anywhere inside the piece, the same answer.
                for t in [0.1, 0.3, 0.7, 0.9] {
                    let phi = lo + t * (hi - lo);
                    let (s, c) = phi.sin_cos();
                    assert_eq!(overlap.holds(c, s), here, "piece [{lo}, {hi}] at {phi}");
                }
                let (drawn, depth) = drawn_overlaps(&a, &b, mid);
                if (depth - tol.shrink).abs() > 1e-12 {
                    assert_eq!(here, drawn, "at {mid}: penetration {depth}");
                    checked += 1;
                }
            }
            changes += cuts.len();
        }
        assert!(
            checked > 1000 && changes > 1000,
            "{checked} checked, {changes} cuts"
        );
    }
}
