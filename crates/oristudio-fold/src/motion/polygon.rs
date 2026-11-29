//! Polygons in the axis frame with what the tests need precomputed, the
//! bounds a turn about the axis keeps, and the windows of the turn in which
//! two polygons' angular extents about the axis can meet.

use std::cell::OnceCell;
use std::f64::consts::{PI, TAU};

use super::frame::AxisFrame;
use super::planar::{ccw, plane_basis, shrunk2};
use super::vector::{P2, P3, add, cross, dot, norm, radius, scale, sub, unit};
use super::{Polygon, PolygonProblem, Tolerances};

/// An angular interval about the axis, `lo ≤ hi`, `hi − lo < 2π`; none is the
/// whole turn.
pub(super) type Arc = Option<[f64; 2]>;

/// A convex polygon in the axis frame.
#[derive(Debug, Clone)]
pub(super) struct Prepared {
    /// Its position in the motion's list: the tie-break of every sort.
    pub(super) index: usize,
    pub(super) id: u32,
    pub(super) pts: Vec<P3>,
    /// The unit normal (Newell's), the polygon counter-clockwise about it.
    pub(super) normal: P3,
    pub(super) offset: f64,
    /// Per edge `i`, from `pts[i]` to `pts[i + 1]`: the inward unit normal in
    /// the polygon's plane and its offset, so the polygon is every point of
    /// its plane with `edge_n[i] · x ≥ edge_d[i]`.
    pub(super) edge_n: Vec<P3>,
    pub(super) edge_d: Vec<f64>,
    /// Bounds a turn keeps: along the axis, and from it.
    pub(super) z: [f64; 2],
    pub(super) rad: [f64; 2],
    /// The angles about the axis it covers; none when the axis passes through
    /// it, or the extent is not well defined.
    pub(super) arc: Arc,
    /// Its plane contains the axis, within `tol.axial`, at every height of
    /// the polygon ([`through_axis`]).
    pub(super) axial: bool,
    /// Its diameter.
    pub(super) size: f64,
    /// The mean of its corners: where Edit measures a face's offset from.
    pub(super) centroid: P3,
    /// The corners of its interior, once a pair needs them
    /// ([`Prepared::shrunk`]).
    shrunk: OnceCell<Vec<P3>>,
    /// `tol.shrink`, which the interior is shrunk by.
    shrink: f64,
    /// Where each edge of the polygon shrunk by `tol.shrink` passes exactly
    /// `tol.axis` from the axis. A crossing's chord ends on those edges, so a
    /// chord can leave or enter the axis band only where one of these points
    /// lies in the other polygon's plane.
    pub(super) band: Vec<P3>,
    /// For a polygon whose plane contains the axis: the angle about the axis
    /// of the plane's horizontal direction `d`, and the polygon drawn in
    /// `(s, z)` with `s` along `d` (counter-clockwise). A turn keeps the
    /// `(s, z)` of every point, so two such planes coincide only when their
    /// directions do (or differ by a half turn), and then these images are
    /// their footprints.
    pub(super) axial_image: Option<(f64, Vec<P2>)>,
}

impl Prepared {
    /// The polygon in the axis frame, checked: at least three corners, all
    /// finite, with an area, every corner within `tol.planar` of its plane
    /// and inside every edge.
    pub(super) fn new(
        index: usize,
        polygon: &Polygon,
        frame: &AxisFrame,
        tol: &Tolerances,
    ) -> Result<Prepared, PolygonProblem> {
        if polygon.points.len() < 3 {
            return Err(PolygonProblem::TooFewPoints);
        }
        if polygon.points.iter().flatten().any(|c| !c.is_finite()) {
            return Err(PolygonProblem::NotFinite);
        }
        let pts: Vec<P3> = polygon
            .points
            .iter()
            .map(|&p| frame.coordinates(p))
            .collect();
        let n = pts.len();
        let centroid = scale(pts.iter().fold([0.0; 3], |s, &p| add(s, p)), 1.0 / n as f64);
        let mut newell = [0.0; 3];
        for i in 0..n {
            let a = sub(pts[i], centroid);
            let b = sub(pts[(i + 1) % n], centroid);
            newell = add(newell, cross(a, b));
        }
        let normal = unit(newell).ok_or(PolygonProblem::Degenerate)?;
        let offset = dot(normal, centroid);
        let size = pts
            .iter()
            .flat_map(|&p| pts.iter().map(move |&q| norm(sub(p, q))))
            .fold(0.0, f64::max);
        if size <= 0.0 {
            return Err(PolygonProblem::Degenerate);
        }
        let planar = pts
            .iter()
            .map(|&p| (dot(normal, p) - offset).abs())
            .fold(0.0, f64::max);
        if planar > tol.planar {
            return Err(PolygonProblem::NotPlanar { residual: planar });
        }
        let mut edge_n = Vec::with_capacity(n);
        let mut edge_d = Vec::with_capacity(n);
        for i in 0..n {
            let a = pts[i];
            let b = pts[(i + 1) % n];
            let en = unit(cross(normal, sub(b, a))).ok_or(PolygonProblem::Degenerate)?;
            edge_n.push(en);
            edge_d.push(dot(en, a));
        }
        let outside = (0..n)
            .flat_map(|i| pts.iter().map(move |&p| (i, p)))
            .map(|(i, p)| edge_d[i] - dot(edge_n[i], p))
            .fold(0.0, f64::max);
        if outside > tol.planar {
            return Err(PolygonProblem::NotConvex { residual: outside });
        }
        let r: Vec<f64> = pts.iter().map(|&p| radius(p)).collect();
        let z = pts.iter().fold([f64::INFINITY, f64::NEG_INFINITY], |b, p| {
            [b[0].min(p[2]), b[1].max(p[2])]
        });
        let (r_lo, encloses) = radial_low(&pts, normal);
        let r_hi = r.iter().copied().fold(0.0, f64::max);
        let axial = through_axis(normal, offset, z, tol.axial);
        let arc = if encloses {
            None
        } else {
            arc_of(&pts, &r, tol.axis)
        };
        let band = axis_band_points(&pts, &edge_n, tol.shrink, tol.axis);
        let axial_image = axial.then(|| {
            let h = normal[0].hypot(normal[1]);
            let d = [-normal[1] / h, normal[0] / h, 0.0];
            let image: Vec<P2> = pts.iter().map(|&p| [dot(p, d), p[2]]).collect();
            (d[1].atan2(d[0]), ccw(image))
        });
        Ok(Prepared {
            index,
            id: polygon.id,
            pts,
            normal,
            offset,
            edge_n,
            edge_d,
            z,
            rad: [r_lo, r_hi],
            arc,
            axial,
            size,
            centroid,
            shrunk: OnceCell::new(),
            shrink: tol.shrink,
            band,
            axial_image,
        })
    }

    /// The corners of its interior, the polygon shrunk by `tol.shrink` in its
    /// own plane ([`shrunk_corners`]): the static tests' paper. Found the
    /// first time a pair asks, since most pairs never do.
    pub(super) fn shrunk(&self) -> &[P3] {
        self.shrunk
            .get_or_init(|| shrunk_corners(&self.pts, self.normal, self.offset, self.shrink))
    }

    /// The point, given that it lies in the (unturned) polygon's plane, is in
    /// the polygon, `margin` included.
    pub(super) fn contains(&self, p: P3, margin: f64) -> bool {
        self.edge_n
            .iter()
            .zip(&self.edge_d)
            .all(|(&en, &ed)| dot(en, p) - ed >= -margin)
    }
}

/// The plane `normal · x = offset` contains the axis, within `band`, at every
/// height `z` of the polygon: its trace across the axis at that height (the
/// line where it cuts the plane perpendicular to the axis) passes within
/// `band` of the axis. That distance is `|n_z z − offset| / |n_xy|`, linear in
/// `z` up to the common factor, so the polygon's lowest and highest heights
/// decide it, and a plane meeting the axis at the polygon's middle height may
/// tilt off the axis's direction by about `2 band` over the polygon's height
/// (`|n_z| / |n_xy|` at most that) and still contain it.
///
/// Measured along the polygon, never from the point that names the axis: a
/// plane tilted off the axis's direction is a distance from the axis that
/// depends on where along the axis it is measured, and the same line given
/// by another of its points must give the same answer. A plane
/// perpendicular to the axis has no trace and never contains it.
fn through_axis(normal: P3, offset: f64, z: [f64; 2], band: f64) -> bool {
    let level = normal[0].hypot(normal[1]);
    let off = |height: f64| (normal[2] * height - offset).abs();
    level > 0.0 && off(z[0]).max(off(z[1])) <= band * level
}

/// The least distance from the axis to the polygon, and whether the axis
/// passes strictly through its projection along the axis (then every
/// direction about the axis meets it).
fn radial_low(pts: &[P3], normal: P3) -> (f64, bool) {
    let n = pts.len();
    let q: Vec<P2> = pts.iter().map(|p| [p[0], p[1]]).collect();
    let mut low = f64::INFINITY;
    for i in 0..n {
        low = low.min(segment_distance_2d([0.0, 0.0], q[i], q[(i + 1) % n]));
    }
    // The projection is a proper polygon only when the plane is not parallel
    // to the axis; its orientation is the sign of the normal's z.
    if normal[2].abs() > 1e-12 {
        let sign = normal[2].signum();
        let inside = (0..n).all(|i| {
            let a = q[i];
            let b = q[(i + 1) % n];
            sign * (a[0] * b[1] - a[1] * b[0]) > 0.0
        });
        if inside {
            return (0.0, low > 1e-12);
        }
    }
    (low, false)
}

fn segment_distance_2d(p: P2, a: P2, b: P2) -> f64 {
    let ab = [b[0] - a[0], b[1] - a[1]];
    let ap = [p[0] - a[0], p[1] - a[1]];
    let len2 = ab[0] * ab[0] + ab[1] * ab[1];
    let t = if len2 > 0.0 {
        ((ap[0] * ab[0] + ap[1] * ab[1]) / len2).clamp(0.0, 1.0)
    } else {
        0.0
    };
    let d = [ap[0] - t * ab[0], ap[1] - t * ab[1]];
    d[0].hypot(d[1])
}

/// The angles about the axis a polygon covers when the axis does not pass
/// through it. Its corners off the axis span less than a half turn, so the
/// extent is read relative to their mean direction; none (the whole turn)
/// when that mean has no direction. Corners within `axis_tol` of the axis
/// take no part: contact there is on the axis.
fn arc_of(pts: &[P3], r: &[f64], axis_tol: f64) -> Arc {
    let mut mean = [0.0, 0.0];
    let mut any = false;
    for (p, &rr) in pts.iter().zip(r) {
        if rr > axis_tol {
            mean[0] += p[0] / rr;
            mean[1] += p[1] / rr;
            any = true;
        }
    }
    if !any {
        // Every corner is on the axis: it can only meet paper there.
        return Some([0.0, 0.0]);
    }
    let m = mean[0].hypot(mean[1]);
    if m < 1e-9 {
        return None;
    }
    let base = mean[1].atan2(mean[0]);
    let mut lo = f64::INFINITY;
    let mut hi = f64::NEG_INFINITY;
    for (p, &rr) in pts.iter().zip(r) {
        if rr > axis_tol {
            let mut d = p[1].atan2(p[0]) - base;
            while d > PI {
                d -= TAU;
            }
            while d < -PI {
                d += TAU;
            }
            lo = lo.min(d);
            hi = hi.max(d);
        }
    }
    if hi - lo >= TAU - 1e-12 {
        return None;
    }
    Some([base + lo, base + hi])
}

/// The corners of a polygon (in the plane `normal · x = offset`) shrunk by
/// `shrink` in that plane, each edge moved in by it as the static tests'
/// interiors are ([`shrunk2`]), lifted back into the plane. Two of them can
/// lie within rounding of each other, and there are none when the polygon is
/// too thin to keep an interior.
fn shrunk_corners(pts: &[P3], normal: P3, offset: f64, shrink: f64) -> Vec<P3> {
    let (e1, e2) = plane_basis(normal);
    let ring = ccw(pts.iter().map(|&q| [dot(q, e1), dot(q, e2)]).collect());
    let base = scale(normal, offset);
    shrunk2(&ring, shrink)
        .into_iter()
        .map(|[u, v]| add(base, add(scale(e1, u), scale(e2, v))))
        .collect()
}

/// Where each edge of a polygon shrunk by `shrink` (its corners `pts`, the
/// inward unit normals of its edges `edge_n`) passes exactly `axis` from the
/// z axis: up to two points per edge, none for an edge parallel to the axis
/// (its distance from the axis never changes along it).
///
/// Measured from the line's closest approach to the axis, never as the roots
/// of `|p₀ + t e|² = axis²`: for an edge that starts far from the axis that
/// quadratic cancels to about a thousandth of its answer.
fn axis_band_points(pts: &[P3], edge_n: &[P3], shrink: f64, axis: f64) -> Vec<P3> {
    let n = pts.len();
    let mut out = Vec::new();
    for i in 0..n {
        let p0 = add(pts[i], scale(edge_n[i], shrink));
        let e = sub(pts[(i + 1) % n], pts[i]);
        let flat = e[0].hypot(e[1]);
        if flat <= 1e-12 * norm(e) {
            continue;
        }
        // The line's distance from the axis, across it, and where along the
        // line that is.
        let miss = (p0[0] * e[1] - p0[1] * e[0]).abs() / flat;
        if miss > axis {
            continue;
        }
        let closest = -(p0[0] * e[0] + p0[1] * e[1]) / (flat * flat);
        let half = (axis * axis - miss * miss).sqrt() / flat;
        for t in [closest - half, closest + half] {
            // The shrunk edge lies within the original one's span, give or
            // take its corners' movement.
            if (-0.01..=1.01).contains(&t) {
                out.push(add(p0, scale(e, t)));
            }
        }
    }
    out
}

/// Up to two windows of the turn, ascending, held without allocating (every
/// pair that passes the height and distance tests makes one).
#[derive(Debug, Clone, Copy, PartialEq)]
pub(super) struct Windows {
    w: [[f64; 2]; 2],
    len: usize,
}

impl Windows {
    pub(super) fn as_slice(&self) -> &[[f64; 2]] {
        &self.w[..self.len]
    }

    pub(super) fn is_empty(&self) -> bool {
        self.len == 0
    }

    fn push(&mut self, w: [f64; 2]) {
        self.w[self.len] = w;
        self.len += 1;
    }
}

/// The angles φ in `[0, θ]` (θ under a whole turn) at which the moving arc,
/// turned by φ, can meet the stationary one, padded by `pad`: the interval
/// `[s₀ − m₁, s₁ − m₀]` of the turn taken into one turn, and its copy a turn
/// back where that reaches past zero.
pub(super) fn windows(moving: Arc, stationary: Arc, theta: f64, pad: f64) -> Windows {
    let all = Windows {
        w: [[0.0, theta], [0.0, 0.0]],
        len: 1,
    };
    let (Some(m), Some(s)) = (moving, stationary) else {
        return all;
    };
    let lo = s[0] - m[1] - pad;
    let hi = s[1] - m[0] + pad;
    if hi - lo >= TAU {
        return all;
    }
    let shift = (lo / TAU).floor() * TAU;
    let (lo, hi) = (lo - shift, hi - shift);
    let mut out = Windows {
        w: [[0.0; 2]; 2],
        len: 0,
    };
    if hi - TAU >= 0.0 {
        out.push([0.0, (hi - TAU).min(theta)]);
    }
    if lo <= theta {
        out.push([lo, hi.min(theta)]);
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::random::Rng;

    fn prepared(points: &[P3], tol: &Tolerances) -> Result<Prepared, PolygonProblem> {
        let frame = AxisFrame::new([0.0; 3], [0.0, 0.0, 1.0]).expect("a frame");
        let polygon = Polygon {
            id: 0,
            points: points.to_vec(),
        };
        Prepared::new(0, &polygon, &frame, tol)
    }

    /// Every φ at which the turned moving arc overlaps the stationary one is
    /// inside the windows, for arcs anywhere in [−2π, 4π] and any turn.
    #[test]
    fn windows_hold_every_meeting_angle() {
        let mut rng = Rng::new(3);
        let angle_in = |x: f64, a: [f64; 2]| {
            let d = (x - a[0]).rem_euclid(TAU);
            d <= a[1] - a[0] + 1e-12
        };
        for _ in 0..20_000 {
            let m0 = -2.0 * PI + 6.0 * PI * rng.next_f64();
            let m = [m0, m0 + 1.5 * PI * rng.next_f64()];
            let s0 = -2.0 * PI + 6.0 * PI * rng.next_f64();
            let s = [s0, s0 + 1.5 * PI * rng.next_f64()];
            let theta = TAU * (0.01 + 0.99 * rng.next_f64());
            let ws = windows(Some(m), Some(s), theta, 0.0);
            for k in 0..=200 {
                let phi = theta * f64::from(k) / 200.0;
                let meets = angle_in(m[0] + phi, s) || angle_in(s[0], [m[0] + phi, m[1] + phi]);
                if meets {
                    assert!(
                        ws.as_slice()
                            .iter()
                            .any(|w| phi >= w[0] - 1e-9 && phi <= w[1] + 1e-9),
                        "φ {phi} outside {:?} (m {m:?}, s {s:?}, θ {theta})",
                        ws.as_slice()
                    );
                }
            }
        }
    }

    #[test]
    fn axis_band_points_lie_on_the_band() {
        let tol = Tolerances {
            shrink: 1e-10,
            axis: 1e-7,
            ..Tolerances::FOLD
        };
        // A card hinged on the axis (each edge leaving the axis passes the
        // band once inside the card and once just short of its corner), and
        // one whose edges pass 3e-8 from the axis having started 0.4 away.
        for (points, count) in [
            (
                vec![
                    [0.0, 0.0, 0.1],
                    [0.4, 0.0, 0.1],
                    [0.4, 0.0, 0.9],
                    [0.0, 0.0, 0.9],
                ],
                4,
            ),
            (
                vec![
                    [0.4, 3e-8, 0.0],
                    [-0.3, 3e-8, 0.0],
                    [-0.3, 3e-8, 0.5],
                    [0.4, 3e-8, 0.5],
                ],
                4,
            ),
        ] {
            let p = prepared(&points, &tol).expect("a polygon");
            assert_eq!(p.band.len(), count, "{:?}", p.band);
            for q in &p.band {
                assert!(
                    (radius(*q) - tol.axis).abs() <= 1e-9 * tol.axis,
                    "{q:?} at {}",
                    radius(*q)
                );
            }
        }
    }

    #[test]
    fn bad_polygons_are_refused() {
        let tol = Tolerances::FOLD;
        assert_eq!(
            prepared(&[[0.0; 3], [1.0, 0.0, 0.0]], &tol).err(),
            Some(PolygonProblem::TooFewPoints)
        );
        assert_eq!(
            prepared(&[[0.0; 3], [1.0, 0.0, 0.0], [f64::NAN, 1.0, 0.0]], &tol).err(),
            Some(PolygonProblem::NotFinite)
        );
        assert_eq!(
            prepared(&[[0.0; 3], [1.0, 0.0, 0.0], [2.0, 0.0, 0.0]], &tol).err(),
            Some(PolygonProblem::Degenerate)
        );
        assert_eq!(
            prepared(
                &[[0.0; 3], [1.0, 0.0, 0.0], [1.0, 0.0, 0.0], [0.0, 1.0, 0.0]],
                &tol
            )
            .err(),
            Some(PolygonProblem::Degenerate)
        );
        assert!(matches!(
            prepared(
                &[
                    [0.0, 0.0, 0.0],
                    [1.0, 0.0, 0.0],
                    [1.0, 1.0, 0.01],
                    [0.0, 1.0, 0.0]
                ],
                &tol
            ),
            Err(PolygonProblem::NotPlanar { .. })
        ));
        // A dart: its reflex corner lies outside the edges beside it.
        assert!(matches!(
            prepared(
                &[
                    [0.0, 0.0, 0.0],
                    [1.0, 0.5, 0.0],
                    [0.0, 1.0, 0.0],
                    [0.5, 0.5, 0.0]
                ],
                &tol
            ),
            Err(PolygonProblem::NotConvex { .. })
        ));
    }

    #[test]
    fn a_plane_within_the_axial_band_of_the_axis_contains_it() {
        let tol = Tolerances::FOLD;
        let card = |lean: f64| {
            prepared(
                &[
                    [0.0, 0.0, 0.0],
                    [0.5, 0.0, 0.0],
                    [0.5, lean, 1.0],
                    [0.0, lean, 1.0],
                ],
                &tol,
            )
            .expect("a card")
        };
        assert!(card(0.0).axial);
        assert!(card(5e-7).axial);
        assert!(!card(5e-6).axial);
    }

    #[test]
    fn whether_a_plane_contains_the_axis_does_not_depend_on_the_point_naming_it() {
        let tol = Tolerances::FOLD;
        // A card hinged on the z axis and tilted about its middle (height 0.5)
        // by `tilt`: its hinge strays `tilt · 0.4` from the axis at its ends,
        // whatever point of the axis names it.
        let card = |tilt: f64, along: f64| {
            let frame = AxisFrame::new([0.0, 0.0, along], [0.0, 0.0, 1.0]).expect("a frame");
            let y = |z: f64| tilt * (z - 0.5);
            let polygon = Polygon {
                id: 0,
                points: vec![
                    [0.0, y(0.1), 0.1],
                    [0.4, y(0.1), 0.1],
                    [0.4, y(0.9), 0.9],
                    [0.0, y(0.9), 0.9],
                ],
            };
            Prepared::new(0, &polygon, &frame, &tol).expect("a card")
        };
        for along in [0.0, 0.5, 2.0, -1.5, 20.0, -20.0] {
            for tilt in [0.0, 9e-7, 1.5e-6, 2.4e-6] {
                assert!(card(tilt, along).axial, "tilt {tilt:e}, {along} along");
            }
            assert!(!card(2.6e-6, along).axial, "{along} along");
        }
        // Perpendicular to the axis, through it: no trace, never through it.
        let frame = AxisFrame::new([0.0; 3], [0.0, 0.0, 1.0]).expect("a frame");
        let flat = Polygon {
            id: 0,
            points: vec![
                [-0.2, -0.2, 0.0],
                [0.2, -0.2, 0.0],
                [0.2, 0.2, 0.0],
                [-0.2, 0.2, 0.0],
            ],
        };
        let flat = Prepared::new(0, &flat, &frame, &tol).expect("a card");
        assert!(!flat.axial);
    }
}
