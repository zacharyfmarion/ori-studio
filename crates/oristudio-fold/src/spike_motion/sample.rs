//! The oracle: the motion sampled at `poses` evenly spaced angles
//! `θ·k/poses`, `k = 1..=poses`, every moving × stationary pair tested at
//! each.
//!
//! Its static test is written separately from the detector's
//! ([`super::geom::crossing`]) so a slip in one is not repeated in the
//! other: each polygon is shrunk once by `shrink` (miter offsets of its
//! edges), the turned one's plane is taken from its turned points, each
//! polygon is cut by the other's plane where its boundary changes side, and
//! the two cut segments must overlap by more than `shrink` along their
//! common line, somewhere farther than `axis` from the axis. Planes within
//! `coplanar` of each other (every vertex) are coplanar: skipped, as the
//! detector leaves them to the layer rules. The axis frame is shared; nothing
//! else is.

use std::collections::BTreeMap;

use super::geom::{AxisFrame, P3, add, cross, dot, norm, radius, scale, sub, unit};
use super::{Motion, Polygon};

#[derive(Debug, Clone, Copy, PartialEq)]
pub struct SampleTolerances {
    pub shrink: f64,
    pub axis: f64,
    pub coplanar: f64,
}

impl SampleTolerances {
    /// Matches [`super::Tolerances::COMPARE`].
    pub const COMPARE: SampleTolerances = SampleTolerances {
        shrink: 1e-10,
        axis: 1e-7,
        coplanar: 1e-10,
    };
}

/// Which pairs crossed at which poses.
#[derive(Debug, Clone, Default)]
pub struct Sampled {
    pub poses: u32,
    /// `(moving, stationary)` positions → the poses `k` they crossed at.
    pub crossings: BTreeMap<(usize, usize), Vec<u32>>,
    /// The first pose with any crossing.
    pub first: Option<u32>,
    /// Pair tests that found the planes coplanar.
    pub coplanar: u64,
    pub tests: u64,
}

impl Sampled {
    pub fn angle(&self, theta: f64, k: u32) -> f64 {
        theta * f64::from(k) / f64::from(self.poses)
    }
}

struct Shape {
    /// In the axis frame, shrunk.
    pts: Vec<P3>,
    lo: P3,
    hi: P3,
}

fn shape(polygon: &Polygon, frame: &AxisFrame, shrink: f64) -> Option<Shape> {
    let raw: Vec<P3> = polygon.points.iter().map(|&p| frame.to_frame(p)).collect();
    let pts = shrunk(&raw, shrink)?;
    let (lo, hi) = bounds(&pts);
    Some(Shape { pts, lo, hi })
}

/// The polygon with every edge moved inwards by `amount` (miter offsets).
fn shrunk(raw: &[P3], amount: f64) -> Option<Vec<P3>> {
    let n = raw.len();
    let mut newell = [0.0; 3];
    for i in 0..n {
        newell = add(newell, cross(raw[i], raw[(i + 1) % n]));
    }
    let normal = unit(newell)?;
    let inward: Vec<P3> = (0..n)
        .map(|i| unit(cross(normal, sub(raw[(i + 1) % n], raw[i]))))
        .collect::<Option<_>>()?;
    Some(
        (0..n)
            .map(|i| {
                let a = inward[(i + n - 1) % n];
                let b = inward[i];
                let k = amount / (1.0 + dot(a, b)).max(1e-12);
                add(raw[i], scale(add(a, b), k))
            })
            .collect(),
    )
}

/// Do two polygons (any frame, no axis) cross? None when coplanar.
pub fn polygons_cross(a: &[P3], b: &[P3]) -> Option<bool> {
    let tol = SampleTolerances {
        shrink: 1e-9,
        axis: -1.0,
        coplanar: 1e-10,
    };
    let (sa, sb) = (shrunk(a, tol.shrink)?, shrunk(b, tol.shrink)?);
    crosses(&sa, &sb, &tol)
}

fn bounds(pts: &[P3]) -> (P3, P3) {
    let mut lo = [f64::INFINITY; 3];
    let mut hi = [f64::NEG_INFINITY; 3];
    for p in pts {
        for k in 0..3 {
            lo[k] = lo[k].min(p[k]);
            hi[k] = hi[k].max(p[k]);
        }
    }
    (lo, hi)
}

fn plane_of(pts: &[P3]) -> Option<(P3, f64)> {
    let n = pts.len();
    let c = scale(pts.iter().fold([0.0; 3], |s, &p| add(s, p)), 1.0 / n as f64);
    let mut newell = [0.0; 3];
    for i in 0..n {
        newell = add(newell, cross(sub(pts[i], c), sub(pts[(i + 1) % n], c)));
    }
    let normal = unit(newell)?;
    Some((normal, dot(normal, c)))
}

/// Where the polygon's boundary crosses the plane: the two points where the
/// side changes, or none.
fn cut(pts: &[P3], normal: P3, offset: f64) -> Option<[P3; 2]> {
    let n = pts.len();
    let d: Vec<f64> = pts.iter().map(|&p| dot(normal, p) - offset).collect();
    let mut found: Vec<P3> = Vec::with_capacity(2);
    for i in 0..n {
        let j = (i + 1) % n;
        if (d[i] >= 0.0) != (d[j] >= 0.0) {
            let t = d[i] / (d[i] - d[j]);
            found.push(add(pts[i], scale(sub(pts[j], pts[i]), t)));
        }
    }
    (found.len() == 2).then(|| [found[0], found[1]])
}

/// Do the two (shrunk) polygons cross off the axis? `Some(false)` when they
/// do not, `None` when coplanar.
fn crosses(a: &[P3], b: &[P3], tol: &SampleTolerances) -> Option<bool> {
    let Some((na, da)) = plane_of(a) else {
        return Some(false);
    };
    let Some((nb, db)) = plane_of(b) else {
        return Some(false);
    };
    let off_a = a
        .iter()
        .map(|&p| (dot(nb, p) - db).abs())
        .fold(0.0, f64::max);
    let off_b = b
        .iter()
        .map(|&p| (dot(na, p) - da).abs())
        .fold(0.0, f64::max);
    if off_a <= tol.coplanar && off_b <= tol.coplanar {
        return None;
    }
    let Some(sa) = cut(a, nb, db) else {
        return Some(false);
    };
    let Some(sb) = cut(b, na, da) else {
        return Some(false);
    };
    let Some(dir) = unit(cross(na, nb)) else {
        return Some(false);
    };
    let o = sa[0];
    let along = |p: P3| dot(sub(p, o), dir);
    let (a0, a1) = minmax(along(sa[0]), along(sa[1]));
    let (b0, b1) = minmax(along(sb[0]), along(sb[1]));
    let lo = a0.max(b0);
    let hi = a1.min(b1);
    if hi - lo <= tol.shrink {
        return Some(false);
    }
    let p = add(o, scale(dir, lo));
    let q = add(o, scale(dir, hi));
    // The cut segments lie on one line only up to rounding; the overlap's
    // ends are on it.
    Some(radius(p).max(radius(q)) > tol.axis)
}

fn minmax(x: f64, y: f64) -> (f64, f64) {
    if x <= y { (x, y) } else { (y, x) }
}

fn overlap(alo: P3, ahi: P3, blo: P3, bhi: P3, pad: f64) -> bool {
    (0..3).all(|k| alo[k] <= bhi[k] + pad && blo[k] <= ahi[k] + pad)
}

/// Sample the motion at `poses` angles. None when a polygon is degenerate.
pub fn sample(motion: &Motion, poses: u32, tol: &SampleTolerances) -> Option<Sampled> {
    let frame = AxisFrame::new(&motion.axis)?;
    let moving: Vec<Shape> = motion
        .moving
        .iter()
        .map(|p| shape(p, &frame, tol.shrink))
        .collect::<Option<_>>()?;
    let stationary: Vec<Shape> = motion
        .stationary
        .iter()
        .map(|p| shape(p, &frame, tol.shrink))
        .collect::<Option<_>>()?;
    let mut out = Sampled {
        poses,
        ..Sampled::default()
    };
    let mut turned: Vec<P3> = Vec::new();
    for k in 1..=poses {
        let phi = motion.turn * f64::from(k) / f64::from(poses);
        let (s, c) = phi.sin_cos();
        for (m, shape_m) in moving.iter().enumerate() {
            turned.clear();
            turned.extend(
                shape_m
                    .pts
                    .iter()
                    .map(|p| [p[0] * c - p[1] * s, p[0] * s + p[1] * c, p[2]]),
            );
            let (lo, hi) = bounds(&turned);
            for (st, shape_s) in stationary.iter().enumerate() {
                if !overlap(lo, hi, shape_s.lo, shape_s.hi, 1e-9) {
                    continue;
                }
                out.tests += 1;
                match crosses(&turned, &shape_s.pts, tol) {
                    None => out.coplanar += 1,
                    Some(true) => {
                        out.crossings.entry((m, st)).or_default().push(k);
                        if out.first.is_none_or(|f| k < f) {
                            out.first = Some(k);
                        }
                    }
                    Some(false) => {}
                }
            }
        }
    }
    Some(out)
}

/// The oracle's static test at one angle, for classifying a disagreement.
pub fn crosses_at(
    motion: &Motion,
    moving: usize,
    stationary: usize,
    phi: f64,
    tol: &SampleTolerances,
) -> Option<bool> {
    let frame = AxisFrame::new(&motion.axis)?;
    let a = shape(motion.moving.get(moving)?, &frame, tol.shrink)?;
    let b = shape(motion.stationary.get(stationary)?, &frame, tol.shrink)?;
    let (s, c) = phi.sin_cos();
    let turned: Vec<P3> = a
        .pts
        .iter()
        .map(|p| [p[0] * c - p[1] * s, p[0] * s + p[1] * c, p[2]])
        .collect();
    crosses(&turned, &b.pts, tol)
}

/// The oracle's test with no shrink at all: do the polygons cross, however
/// shallowly? Separates a crossing inside the shrink band (a near-tangency)
/// from a real disagreement.
pub fn crosses_unshrunk_at(
    motion: &Motion,
    moving: usize,
    stationary: usize,
    phi: f64,
    tol: &SampleTolerances,
) -> Option<bool> {
    let bare = SampleTolerances {
        shrink: 0.0,
        ..*tol
    };
    crosses_at(motion, moving, stationary, phi, &bare)
}

/// The least distance between the two polygons at an angle: zero when they
/// meet. By brute force over vertex-face and edge-edge distances, for
/// confirming a tangency.
pub fn gap_at(motion: &Motion, moving: usize, stationary: usize, phi: f64) -> Option<f64> {
    let frame = AxisFrame::new(&motion.axis)?;
    let raw = |p: &Polygon| -> Vec<P3> { p.points.iter().map(|&q| frame.to_frame(q)).collect() };
    let (s, c) = phi.sin_cos();
    let a: Vec<P3> = raw(motion.moving.get(moving)?)
        .iter()
        .map(|p| [p[0] * c - p[1] * s, p[0] * s + p[1] * c, p[2]])
        .collect();
    let b = raw(motion.stationary.get(stationary)?);
    let mut best = f64::INFINITY;
    for &p in &a {
        best = best.min(point_polygon(p, &b)?);
    }
    for &q in &b {
        best = best.min(point_polygon(q, &a)?);
    }
    for i in 0..a.len() {
        for j in 0..b.len() {
            best = best.min(segment_segment(
                a[i],
                a[(i + 1) % a.len()],
                b[j],
                b[(j + 1) % b.len()],
            ));
        }
    }
    Some(best)
}

fn point_polygon(p: P3, poly: &[P3]) -> Option<f64> {
    let (normal, offset) = plane_of(poly)?;
    let h = dot(normal, p) - offset;
    let foot = sub(p, scale(normal, h));
    let n = poly.len();
    let inside = (0..n).all(|i| {
        let e = sub(poly[(i + 1) % n], poly[i]);
        dot(cross(e, sub(foot, poly[i])), normal) >= 0.0
    });
    if inside {
        return Some(h.abs());
    }
    let mut best = f64::INFINITY;
    for i in 0..n {
        best = best.min(point_segment(p, poly[i], poly[(i + 1) % n]));
    }
    Some(best)
}

fn point_segment(p: P3, a: P3, b: P3) -> f64 {
    let ab = sub(b, a);
    let l = dot(ab, ab);
    let t = if l > 0.0 {
        (dot(sub(p, a), ab) / l).clamp(0.0, 1.0)
    } else {
        0.0
    };
    norm(sub(p, add(a, scale(ab, t))))
}

fn segment_segment(p0: P3, p1: P3, q0: P3, q1: P3) -> f64 {
    let d1 = sub(p1, p0);
    let d2 = sub(q1, q0);
    let r = sub(p0, q0);
    let a = dot(d1, d1);
    let e = dot(d2, d2);
    let f = dot(d2, r);
    let (mut s, mut t);
    if a <= 1e-30 && e <= 1e-30 {
        return norm(r);
    }
    if a <= 1e-30 {
        s = 0.0;
        t = (f / e).clamp(0.0, 1.0);
    } else {
        let c = dot(d1, r);
        if e <= 1e-30 {
            t = 0.0;
            s = (-c / a).clamp(0.0, 1.0);
        } else {
            let b = dot(d1, d2);
            let denom = a * e - b * b;
            s = if denom > 0.0 {
                ((b * f - c * e) / denom).clamp(0.0, 1.0)
            } else {
                0.0
            };
            t = (b * s + f) / e;
            if t < 0.0 {
                t = 0.0;
                s = (-c / a).clamp(0.0, 1.0);
            } else if t > 1.0 {
                t = 1.0;
                s = ((b - c) / a).clamp(0.0, 1.0);
            }
        }
    }
    norm(sub(add(p0, scale(d1, s)), add(q0, scale(d2, t))))
}
