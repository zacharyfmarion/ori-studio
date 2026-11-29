//! The oracle: the motion sampled at `poses` evenly spaced angles
//! `θ·k/poses`, `k = 0..=poses`, every moving × stationary pair near enough
//! to meet tested at each.
//!
//! Written apart from the detector so a slip in one is not repeated in the
//! other; nothing of the engine is used but its input types:
//!
//! - each polygon's plane is taken from its own turned points (Newell), never
//!   turned from a stored normal;
//! - **coplanar** is Edit's test on those planes: normals within `parallel`
//!   as an angle, the centroids' offset along the normals' bisector within
//!   `coplanar`. Coplanar paper **shares paper** when the footprints, each
//!   shrunk by `shrink` (miter offsets, in the stationary plane), overlap by
//!   more than `area`, farther than `axis` from the axis; the stationary one
//!   is clipped by the moving one (the detector clips the other way). The
//!   poses at which they overlap at all, with no `area` bar, are kept apart;
//! - coplanar paper **overlaps by Fold's test** when the footprints, unshrunk
//!   and in the stationary plane, reach more than `shrink` into each other
//!   by the separating-axis test (each edge of either, how far the other
//!   reaches past its line, the least of those): the pairs Fold's layer
//!   order holds, which slide;
//! - a **crossing**: each shrunk polygon is cut by the other's plane where its
//!   boundary changes side, and the two cut segments overlap along their
//!   common line, by any length, farther than `axis` from the axis. It is
//!   **deep** when each polygon's corners reach farther than `depth` beyond
//!   the other's plane on both sides, **shallow** otherwise;
//! - **between poses**: when the moving polygon lies over the stationary
//!   one's paper (its projection overlapping it) on one side at a pose and on
//!   the other side at the next, with no crossing at either, the step is
//!   bisected. A crossing found there is one the poses stepped over; a
//!   coplanar instant sharing paper (or a flip that never resolves) is paper
//!   passing through paper face on.
//!
//! [`legacy_crosses_at`] is the spike's first static test, kept as it was:
//! the seeded motions are drawn with it, so they are the spike's motions.

use std::collections::BTreeMap;

use oristudio_fold::motion::{Motion, Polygon, Sense};

use crate::geometry::{P3, add, cross, dot, norm, radius, scale, sub, unit};

#[derive(Debug, Clone, Copy, PartialEq)]
pub struct SampleTolerances {
    pub shrink: f64,
    pub axis: f64,
    pub depth: f64,
    pub coplanar: f64,
    pub parallel: f64,
    pub area: f64,
}

/// The axis on z through the origin, right-handed in the motion's sense.
#[derive(Debug, Clone, Copy)]
pub struct Frame {
    origin: P3,
    w1: P3,
    w2: P3,
    u: P3,
}

impl Frame {
    pub fn of(motion: &Motion) -> Option<Frame> {
        let d = motion.axis.direction;
        let d = match motion.sense {
            Sense::Positive => d,
            Sense::Negative => scale(d, -1.0),
        };
        let u = unit(d)?;
        let k = (0..3)
            .min_by(|&i, &j| u[i].abs().total_cmp(&u[j].abs()))
            .unwrap_or(0);
        let mut e = [0.0; 3];
        e[k] = 1.0;
        let w1 = unit(cross(u, e))?;
        let w2 = cross(u, w1);
        Some(Frame {
            origin: motion.axis.point,
            w1,
            w2,
            u,
        })
    }

    pub fn coordinates(&self, p: P3) -> P3 {
        let d = sub(p, self.origin);
        [dot(d, self.w1), dot(d, self.w2), dot(d, self.u)]
    }
}

/// What the oracle saw between two poses, by bisection.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Between {
    /// A crossing deeper than the depth band that both poses missed.
    Deep,
    /// Paper through paper face on, at a coplanar instant.
    PassThrough,
}

/// Which pairs crossed at which poses.
#[derive(Debug, Clone, Default)]
pub struct Sampled {
    pub poses: u32,
    /// `(moving, stationary)` positions → the poses `k ≥ 1` they crossed at,
    /// deep or shallow.
    pub crossings: BTreeMap<(usize, usize), Vec<u32>>,
    /// Of those, the poses at which the crossing was deep.
    pub deep: BTreeMap<(usize, usize), Vec<u32>>,
    /// Of those, the poses of runs that were never deep but ended with the
    /// moving paper on the other side of the stationary paper.
    pub through: BTreeMap<(usize, usize), Vec<u32>>,
    /// The poses `k ≥ 0` at which the pair was coplanar and shared paper.
    pub stacked: BTreeMap<(usize, usize), Vec<u32>>,
    /// The poses `k ≥ 0` at which the pair was coplanar and its shrunk
    /// footprints shared paper of any area, past `area` or not: `stacked`
    /// and the poses under the bar.
    pub shared: BTreeMap<(usize, usize), Vec<u32>>,
    /// What bisection found between poses, and where.
    pub between: BTreeMap<(usize, usize), Vec<(f64, Between)>>,
    /// Pair tests made.
    pub tests: u64,
}

impl Sampled {
    pub fn angle(&self, theta: f64, k: u32) -> f64 {
        theta * f64::from(k) / f64::from(self.poses)
    }
}

/// What the oracle sees at one pose.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Seen {
    /// A crossing deeper than the depth band.
    Deep,
    /// A crossing, shallower than the depth band on some side.
    Shallow,
    /// Coplanar, sharing paper.
    Stacked,
    /// Coplanar, not sharing paper.
    Flush,
    /// Neither crossing nor coplanar. `side` is +1 when every moving corner is
    /// farther than the depth band in front of the stationary plane, −1 behind
    /// it, 0 otherwise.
    Open { side: i8 },
}

/// A polygon's plane from its own points.
#[derive(Debug, Clone, Copy)]
struct Planar {
    normal: P3,
    offset: f64,
    centroid: P3,
}

fn planar(pts: &[P3]) -> Option<Planar> {
    let n = pts.len();
    let c = scale(pts.iter().fold([0.0; 3], |s, &p| add(s, p)), 1.0 / n as f64);
    let mut newell = [0.0; 3];
    for i in 0..n {
        newell = add(newell, cross(sub(pts[i], c), sub(pts[(i + 1) % n], c)));
    }
    let normal = unit(newell)?;
    Some(Planar {
        normal,
        offset: dot(normal, c),
        centroid: c,
    })
}

struct Shape {
    /// In the axis frame.
    raw: Vec<P3>,
    /// Shrunk by `shrink`.
    shrunk: Vec<P3>,
    lo: P3,
    hi: P3,
    /// For a stationary shape: its plane, a frame of it, and its footprint in
    /// that frame, shrunk.
    plane: Planar,
    frame: (P3, P3),
    flat: Vec<[f64; 2]>,
}

fn shape(polygon: &Polygon, frame: &Frame, shrink: f64) -> Option<Shape> {
    let raw: Vec<P3> = polygon
        .points
        .iter()
        .map(|&p| frame.coordinates(p))
        .collect();
    let shrunk = shrunk(&raw, shrink)?;
    let (lo, hi) = bounds(&raw);
    let plane = planar(&raw)?;
    let basis = in_plane_frame(&raw, plane.normal)?;
    let flat = shrink2(&ccw2(project(&raw, basis)), shrink);
    Some(Shape {
        raw,
        shrunk,
        lo,
        hi,
        plane,
        frame: basis,
        flat,
    })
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

/// A frame of the plane: along the polygon's first edge, then the normal
/// crossed with it.
fn in_plane_frame(pts: &[P3], normal: P3) -> Option<(P3, P3)> {
    let e = sub(pts[1], pts[0]);
    let e1 = unit(sub(e, scale(normal, dot(e, normal))))?;
    Some((e1, cross(normal, e1)))
}

fn project(pts: &[P3], (e1, e2): (P3, P3)) -> Vec<[f64; 2]> {
    pts.iter().map(|&p| [dot(p, e1), dot(p, e2)]).collect()
}

fn signed_area2(ring: &[[f64; 2]]) -> f64 {
    let n = ring.len();
    (0..n)
        .map(|i| {
            let (p, q) = (ring[i], ring[(i + 1) % n]);
            p[0] * q[1] - p[1] * q[0]
        })
        .sum::<f64>()
        * 0.5
}

fn ccw2(mut ring: Vec<[f64; 2]>) -> Vec<[f64; 2]> {
    if signed_area2(&ring) < 0.0 {
        ring.reverse();
    }
    ring
}

/// A counter-clockwise ring with every edge moved inwards by `amount` (miter
/// offsets); empty when some edge turns round (shrunk past it).
fn shrink2(ring: &[[f64; 2]], amount: f64) -> Vec<[f64; 2]> {
    let n = ring.len();
    let inward: Vec<[f64; 2]> = (0..n)
        .map(|i| {
            let (p, q) = (ring[i], ring[(i + 1) % n]);
            let (ex, ey) = (q[0] - p[0], q[1] - p[1]);
            let len = ex.hypot(ey).max(1e-300);
            [-ey / len, ex / len]
        })
        .collect();
    let out: Vec<[f64; 2]> = (0..n)
        .map(|i| {
            let a = inward[(i + n - 1) % n];
            let b = inward[i];
            let k = amount / (1.0 + a[0] * b[0] + a[1] * b[1]).max(1e-12);
            [
                ring[i][0] + k * (a[0] + b[0]),
                ring[i][1] + k * (a[1] + b[1]),
            ]
        })
        .collect();
    let kept = (0..n).all(|i| {
        let j = (i + 1) % n;
        let before = [ring[j][0] - ring[i][0], ring[j][1] - ring[i][1]];
        let after = [out[j][0] - out[i][0], out[j][1] - out[i][1]];
        before[0] * after[0] + before[1] * after[1] > 0.0
    });
    if kept && signed_area2(&out) > 0.0 {
        out
    } else {
        Vec::new()
    }
}

/// The part of the convex counter-clockwise ring `subject` inside the convex
/// counter-clockwise ring `clip`.
fn clip2(subject: &[[f64; 2]], clip: &[[f64; 2]]) -> Vec<[f64; 2]> {
    let mut out = subject.to_vec();
    let m = clip.len();
    for i in 0..m {
        if out.is_empty() {
            break;
        }
        let (a, b) = (clip[i], clip[(i + 1) % m]);
        let side = |p: [f64; 2]| (b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0]);
        let input = std::mem::take(&mut out);
        let k = input.len();
        for j in 0..k {
            let (p, q) = (input[j], input[(j + 1) % k]);
            let (sp, sq) = (side(p), side(q));
            if sp >= 0.0 {
                out.push(p);
            }
            if (sp >= 0.0) != (sq >= 0.0) {
                let t = sp / (sp - sq);
                out.push([p[0] + t * (q[0] - p[0]), p[1] + t * (q[1] - p[1])]);
            }
        }
    }
    out
}

/// Do two polygons (any frame, no axis) cross? None when coplanar. The
/// spike's first static test, kept for drawing the seeded motions.
pub fn polygons_cross(a: &[P3], b: &[P3]) -> Option<bool> {
    let (sa, sb) = (shrunk(a, 1e-9)?, shrunk(b, 1e-9)?);
    legacy_crosses(&sa, &sb, 1e-9, -1.0, 1e-10)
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

/// The spike's first static test: `Some(false)` when they do not cross,
/// `None` when every corner of each is within `coplanar` of the other's
/// plane.
fn legacy_crosses(a: &[P3], b: &[P3], shrink: f64, axis: f64, coplanar: f64) -> Option<bool> {
    let Some(pa) = planar(a) else {
        return Some(false);
    };
    let Some(pb) = planar(b) else {
        return Some(false);
    };
    let off_a = a
        .iter()
        .map(|&p| (dot(pb.normal, p) - pb.offset).abs())
        .fold(0.0, f64::max);
    let off_b = b
        .iter()
        .map(|&p| (dot(pa.normal, p) - pa.offset).abs())
        .fold(0.0, f64::max);
    if off_a <= coplanar && off_b <= coplanar {
        return None;
    }
    // The spike's bar: an overlap longer than the shrink.
    Some(chords_overlap(a, &pa, b, &pb, shrink, axis))
}

/// The two (shrunk) polygons' cuts by each other's planes overlap by more
/// than `bar` along their common line, farther than `axis` from the axis.
/// The oracle's crossing takes any overlap (`bar` 0); the spike's first test
/// took one longer than its shrink.
fn chords_overlap(a: &[P3], pa: &Planar, b: &[P3], pb: &Planar, bar: f64, axis: f64) -> bool {
    let Some(sa) = cut(a, pb.normal, pb.offset) else {
        return false;
    };
    let Some(sb) = cut(b, pa.normal, pa.offset) else {
        return false;
    };
    let Some(dir) = unit(cross(pa.normal, pb.normal)) else {
        return false;
    };
    let o = sa[0];
    let along = |p: P3| dot(sub(p, o), dir);
    let (a0, a1) = minmax(along(sa[0]), along(sa[1]));
    let (b0, b1) = minmax(along(sb[0]), along(sb[1]));
    let lo = a0.max(b0);
    let hi = a1.min(b1);
    if hi - lo <= bar {
        return false;
    }
    let p = add(o, scale(dir, lo));
    let q = add(o, scale(dir, hi));
    // The cut segments lie on one line only up to rounding; the overlap's
    // ends are on it.
    radius(p).max(radius(q)) > axis
}

fn minmax(x: f64, y: f64) -> (f64, f64) {
    if x <= y { (x, y) } else { (y, x) }
}

fn overlap(alo: P3, ahi: P3, blo: P3, bhi: P3, pad: f64) -> bool {
    (0..3).all(|k| alo[k] <= bhi[k] + pad && blo[k] <= ahi[k] + pad)
}

fn spread(values: impl Iterator<Item = f64>) -> [f64; 2] {
    values.fold([f64::INFINITY, f64::NEG_INFINITY], |r, d| {
        [r[0].min(d), r[1].max(d)]
    })
}

/// The oracle's verdict at one pose: the moving polygon turned (`a`, `a_s`
/// shrunk), the stationary shape `b`.
fn classify(a: &[P3], a_s: &[P3], b: &Shape, tol: &SampleTolerances) -> Option<Seen> {
    let pa = planar(a)?;
    let pb = b.plane;
    let nb = if dot(pa.normal, pb.normal) < 0.0 {
        scale(pb.normal, -1.0)
    } else {
        pb.normal
    };
    let angle = norm(cross(pa.normal, nb)).atan2(dot(pa.normal, nb));
    if angle <= tol.parallel
        && let Some(bisector) = unit(add(pa.normal, nb))
        && dot(bisector, sub(pa.centroid, pb.centroid)).abs() <= tol.coplanar
    {
        return Some(if shares_paper(a, b, tol) {
            Seen::Stacked
        } else {
            Seen::Flush
        });
    }
    let da = spread(a.iter().map(|&p| dot(pb.normal, p) - pb.offset));
    let db = spread(b.raw.iter().map(|&p| dot(pa.normal, p) - pa.offset));
    if chords_overlap(a_s, &pa, &b.shrunk, &pb, 0.0, tol.axis) {
        let deep =
            da[0] < -tol.depth && da[1] > tol.depth && db[0] < -tol.depth && db[1] > tol.depth;
        return Some(if deep { Seen::Deep } else { Seen::Shallow });
    }
    // Corners within the band of the plane (a hinge on it) take no side.
    let side = if da[0] >= -tol.depth && da[1] > tol.depth {
        1
    } else if da[1] <= tol.depth && da[0] < -tol.depth {
        -1
    } else {
        0
    };
    Some(Seen::Open { side })
}

/// The coplanar moving polygon `a` shares paper with `b`: in `b`'s frame,
/// `b`'s shrunk footprint clipped by `a`'s overlaps by more than `area`,
/// farther than `axis` from the axis.
fn shares_paper(a: &[P3], b: &Shape, tol: &SampleTolerances) -> bool {
    let (frame, pb) = (b.frame, b.plane);
    let fa = shrink2(&ccw2(project(a, frame)), tol.shrink);
    if fa.len() < 3 || b.flat.len() < 3 {
        return false;
    }
    let shared = clip2(&b.flat, &fa);
    if shared.len() < 3 || signed_area2(&shared) <= tol.area {
        return false;
    }
    let lift = |[u, v]: [f64; 2]| {
        add(
            add(scale(frame.0, u), scale(frame.1, v)),
            scale(pb.normal, pb.offset),
        )
    };
    shared.iter().any(|&q| radius(lift(q)) > tol.axis)
}

/// How the moving polygon lies over the stationary one's paper.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum Over {
    /// Every height beyond the depth band is in front of the plane.
    Front,
    Back,
    /// Heights beyond the band on both sides.
    Mixed,
    /// No height beyond the band: lying flush with it over the overlap.
    Flat,
}

impl Over {
    fn opposite(self, other: Over) -> bool {
        matches!(
            (self, other),
            (Over::Front, Over::Back) | (Over::Back, Over::Front)
        )
    }
}

/// Which side of `b`'s plane the moving polygon lies on over `b`'s paper:
/// `b`'s footprint clipped by the moving polygon's projection onto `b`'s
/// plane, and the moving plane's height above each corner of that. None when
/// the projection does not overlap `b`'s paper. Heights within the band (near
/// a hinge both share) take no side.
fn side_over(a: &[P3], b: &Shape, tol: &SampleTolerances) -> Option<Over> {
    heights_over(a, b, tol).map(|(over, _)| over)
}

/// [`side_over`], and the height of largest size, signed.
fn heights_over(a: &[P3], b: &Shape, tol: &SampleTolerances) -> Option<(Over, f64)> {
    let (frame, pb) = (b.frame, b.plane);
    let pa = planar(a)?;
    let tilt = dot(pa.normal, pb.normal);
    if tilt.abs() < 1e-12 {
        return None;
    }
    let fa = ccw2(project(a, frame));
    let shared = clip2(&b.flat, &fa);
    if shared.len() < 3 || signed_area2(&shared) <= tol.area {
        return None;
    }
    let lift = |[u, v]: [f64; 2]| {
        add(
            add(scale(frame.0, u), scale(frame.1, v)),
            scale(pb.normal, pb.offset),
        )
    };
    let heights = spread(
        shared
            .iter()
            .map(|&q| (pa.offset - dot(pa.normal, lift(q))) / tilt),
    );
    let (front, back) = (heights[1] > tol.depth, heights[0] < -tol.depth);
    let over = match (front, back) {
        (true, false) => Over::Front,
        (false, true) => Over::Back,
        (true, true) => Over::Mixed,
        (false, false) => Over::Flat,
    };
    let lean = if heights[1] >= -heights[0] {
        heights[1]
    } else {
        heights[0]
    };
    Some((over, lean))
}

fn turned(shape: &[P3], c: f64, s: f64) -> Vec<P3> {
    shape
        .iter()
        .map(|p| [p[0] * c - p[1] * s, p[0] * s + p[1] * c, p[2]])
        .collect()
}

/// One pair's state at the previous pose.
#[derive(Debug, Clone, Copy)]
struct Prev {
    k: u32,
    open: Option<i8>,
    /// [`side_over`] there, once worked out.
    over: Option<Option<Over>>,
}

/// A run of crossing poses: its first pose, the side the moving paper lay on
/// (over the stationary paper, no band) at the pose before it, and whether
/// any pose of it was deep.
#[derive(Debug, Clone, Copy)]
struct Crossings {
    first: u32,
    before: Option<f64>,
    deep: bool,
}

/// The sign of the moving plane's largest height over the stationary paper,
/// no band.
fn lean(a: &[P3], b: &Shape, tol: &SampleTolerances) -> Option<f64> {
    heights_over(a, b, tol).and_then(|(_, h)| (h != 0.0).then_some(h.signum()))
}

/// Sample the motion at `poses` angles. None when a polygon is degenerate.
pub fn sample(motion: &Motion, poses: u32, tol: &SampleTolerances) -> Option<Sampled> {
    let frame = Frame::of(motion)?;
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
    let theta = motion.extent;
    let step = theta / f64::from(poses);
    let unbarred = SampleTolerances { area: 0.0, ..*tol };
    let ns = stationary.len();
    let mut prev: Vec<Option<Prev>> = vec![None; moving.len() * ns];
    let mut runs: Vec<Option<Crossings>> = vec![None; moving.len() * ns];
    for k in 0..=poses {
        let phi = theta * f64::from(k) / f64::from(poses);
        let (s, c) = phi.sin_cos();
        for (m, shape_m) in moving.iter().enumerate() {
            let a = turned(&shape_m.raw, c, s);
            let a_s = turned(&shape_m.shrunk, c, s);
            let (lo, hi) = bounds(&a);
            // How far any moving point travels in one step.
            let reach = a.iter().map(|p| radius(*p)).fold(0.0, f64::max) * step + 1e-9;
            for (st, shape_s) in stationary.iter().enumerate() {
                let slot = m * ns + st;
                if !overlap(lo, hi, shape_s.lo, shape_s.hi, reach) {
                    prev[slot] = None;
                    runs[slot] = None;
                    continue;
                }
                out.tests += 1;
                let Some(seen) = classify(&a, &a_s, shape_s, tol) else {
                    prev[slot] = None;
                    runs[slot] = None;
                    continue;
                };
                let key = (m, st);
                match seen {
                    Seen::Deep | Seen::Shallow if k > 0 => {
                        out.crossings.entry(key).or_default().push(k);
                        if seen == Seen::Deep {
                            out.deep.entry(key).or_default().push(k);
                        }
                        let run = runs[slot].get_or_insert_with(|| Crossings {
                            first: k,
                            before: prev[slot]
                                .filter(|p| p.k + 1 == k && p.open.is_some())
                                .and_then(|_| {
                                    let (sb, cb) = (phi - step).sin_cos();
                                    lean(&turned(&shape_m.raw, cb, sb), shape_s, tol)
                                }),
                            deep: false,
                        });
                        run.deep |= seen == Seen::Deep;
                    }
                    _ => {
                        // A run that was never deep, ending with the moving
                        // paper on the other side: through it.
                        if let Some(run) = runs[slot].take()
                            && !run.deep
                            && matches!(seen, Seen::Open { .. })
                            && let (Some(x), Some(y)) = (run.before, lean(&a, shape_s, tol))
                            && x != y
                        {
                            out.through.entry(key).or_default().extend(run.first..k);
                            out.between.entry(key).or_default().push((
                                theta * f64::from(run.first) / f64::from(poses),
                                Between::PassThrough,
                            ));
                        }
                    }
                }
                if seen == Seen::Stacked {
                    out.stacked.entry(key).or_default().push(k);
                }
                if seen == Seen::Stacked
                    || (seen == Seen::Flush && shares_paper(&a, shape_s, &unbarred))
                {
                    out.shared.entry(key).or_default().push(k);
                }
                let open = match seen {
                    Seen::Open { side } => Some(side),
                    _ => None,
                };
                let mut over_now: Option<Option<Over>> = None;
                if let (Some(now), Some(before)) = (open, prev[slot])
                    && before.k + 1 == k
                    && let Some(then) = before.open
                    && !(then != 0 && then == now)
                {
                    let back = before.over.unwrap_or_else(|| {
                        let (sb, cb) = (phi - step).sin_cos();
                        side_over(&turned(&shape_m.raw, cb, sb), shape_s, tol)
                    });
                    let here = side_over(&a, shape_s, tol);
                    over_now = Some(here);
                    if let (Some(x), Some(y)) = (back, here)
                        && x.opposite(y)
                        && let Some(found) = bisect(shape_m, shape_s, phi - step, phi, x, tol)
                    {
                        out.between.entry(key).or_default().push(found);
                    }
                }
                prev[slot] = Some(Prev {
                    k,
                    open,
                    over: over_now,
                });
            }
        }
    }
    Some(out)
}

/// Between two angles at which the moving polygon lies over the stationary
/// one's paper on opposite sides (`side` at `lo`), what happened. Decided by
/// the heights over the shared paper, which stay well conditioned as the
/// planes come together (the common line of two nearly parallel planes does
/// not: a shallow crossing seen there is checked against the heights).
fn bisect(
    a: &Shape,
    b: &Shape,
    mut lo: f64,
    mut hi: f64,
    side: Over,
    tol: &SampleTolerances,
) -> Option<(f64, Between)> {
    for _ in 0..200 {
        let mid = 0.5 * (lo + hi);
        if hi - lo <= 1e-13 {
            return Some((mid, Between::PassThrough));
        }
        let (s, c) = mid.sin_cos();
        let (pts, pts_s) = (turned(&a.raw, c, s), turned(&a.shrunk, c, s));
        let seen = classify(&pts, &pts_s, b, tol)?;
        // Flush with it over the shared paper (or coplanar, by Edit's band),
        // between its two sides: which side it still leans to says which half
        // the instant is in, down to the instant itself.
        let toward = |lean: f64| if lean >= 0.0 { Over::Front } else { Over::Back };
        match seen {
            Seen::Deep => return Some((mid, Between::Deep)),
            Seen::Stacked => match heights_over(&pts, b, tol) {
                Some((_, lean)) if toward(lean) == side => lo = mid,
                Some(_) => hi = mid,
                None => return Some((mid, Between::PassThrough)),
            },
            Seen::Flush => return None,
            Seen::Shallow | Seen::Open { .. } => match heights_over(&pts, b, tol) {
                Some((x, _)) if x == side => lo = mid,
                Some((x, _)) if x.opposite(side) => hi = mid,
                Some((Over::Flat, lean)) if toward(lean) == side => lo = mid,
                Some((Over::Flat, _)) => hi = mid,
                // Crossing shallowly between its two sides: through it.
                Some(_) if seen == Seen::Shallow => return Some((mid, Between::PassThrough)),
                // Around its edge.
                _ => return None,
            },
        }
    }
    None
}

/// The oracle's verdict at one angle, for classifying a disagreement.
pub fn seen_at(
    motion: &Motion,
    moving: usize,
    stationary: usize,
    phi: f64,
    tol: &SampleTolerances,
) -> Option<Seen> {
    let frame = Frame::of(motion)?;
    let a = shape(motion.moving.get(moving)?, &frame, tol.shrink)?;
    let b = shape(motion.stationary.get(stationary)?, &frame, tol.shrink)?;
    let (s, c) = phi.sin_cos();
    classify(&turned(&a.raw, c, s), &turned(&a.shrunk, c, s), &b, tol)
}

/// Which side of the stationary plane the moving polygon lies on over the
/// stationary paper at one angle (the sign of its largest height there, no
/// band); None when its projection covers none of it.
pub fn side_at(
    motion: &Motion,
    moving: usize,
    stationary: usize,
    phi: f64,
    tol: &SampleTolerances,
) -> Option<f64> {
    let frame = Frame::of(motion)?;
    let a = shape(motion.moving.get(moving)?, &frame, tol.shrink)?;
    let b = shape(motion.stationary.get(stationary)?, &frame, tol.shrink)?;
    let (s, c) = phi.sin_cos();
    lean(&turned(&a.raw, c, s), &b, tol)
}

/// [`seen_at`] with no shrink: does it cross, however shallowly? Separates a
/// crossing inside the shrink band (a near-tangency) from a real
/// disagreement.
pub fn seen_unshrunk_at(
    motion: &Motion,
    moving: usize,
    stationary: usize,
    phi: f64,
    tol: &SampleTolerances,
) -> Option<Seen> {
    let bare = SampleTolerances {
        shrink: 0.0,
        ..*tol
    };
    seen_at(motion, moving, stationary, phi, &bare)
}

/// [`seen_at`] with no area bar: coplanar paper shares paper when the shrunk
/// footprints overlap at all. Separates paper just coming to share a plane
/// (inside the bar) from a real disagreement.
pub fn seen_unbarred_at(
    motion: &Motion,
    moving: usize,
    stationary: usize,
    phi: f64,
    tol: &SampleTolerances,
) -> Option<Seen> {
    let bare = SampleTolerances { area: 0.0, ..*tol };
    seen_at(motion, moving, stationary, phi, &bare)
}

/// How far two counter-clockwise convex rings reach into each other by the
/// separating-axis test: for each edge of either, the farthest the other
/// reaches past its line inwards, and the least of those (negative: apart).
fn reach2(p: &[[f64; 2]], q: &[[f64; 2]]) -> f64 {
    let mut least = f64::INFINITY;
    for (own, other) in [(p, q), (q, p)] {
        let n = own.len();
        for i in 0..n {
            let (a, b) = (own[i], own[(i + 1) % n]);
            let (ex, ey) = (b[0] - a[0], b[1] - a[1]);
            let len = ex.hypot(ey);
            if len == 0.0 {
                continue;
            }
            let farthest = other
                .iter()
                .map(|x| (ex * (x[1] - a[1]) - ey * (x[0] - a[0])) / len)
                .fold(f64::NEG_INFINITY, f64::max);
            least = least.min(farthest);
        }
    }
    least
}

/// At one angle, whether the pair is coplanar (Edit's test, as
/// [`seen_at`] reads it) and overlaps by Fold's test: their footprints,
/// unshrunk, in the stationary plane, reach more than `shrink` into each
/// other ([`reach2`]). None when a polygon is degenerate.
pub fn overlapping_at(
    motion: &Motion,
    moving: usize,
    stationary: usize,
    phi: f64,
    tol: &SampleTolerances,
) -> Option<bool> {
    let frame = Frame::of(motion)?;
    let a = shape(motion.moving.get(moving)?, &frame, tol.shrink)?;
    let b = shape(motion.stationary.get(stationary)?, &frame, tol.shrink)?;
    let (s, c) = phi.sin_cos();
    let pts = turned(&a.raw, c, s);
    let seen = classify(&pts, &turned(&a.shrunk, c, s), &b, tol)?;
    if !matches!(seen, Seen::Stacked | Seen::Flush) {
        return Some(false);
    }
    let (fa, fb) = (ccw2(project(&pts, b.frame)), ccw2(project(&b.raw, b.frame)));
    Some(reach2(&fa, &fb) > tol.shrink)
}

/// The spike's first static test at one angle (the seeded motions are drawn
/// with it): `Some(true)` crossing, `None` coplanar.
pub fn legacy_crosses_at(
    motion: &Motion,
    moving: usize,
    stationary: usize,
    phi: f64,
) -> Option<bool> {
    let frame = Frame::of(motion)?;
    let raw = |p: &Polygon| -> Vec<P3> { p.points.iter().map(|&q| frame.coordinates(q)).collect() };
    let a = shrunk(&raw(motion.moving.get(moving)?), 1e-10)?;
    let b = shrunk(&raw(motion.stationary.get(stationary)?), 1e-10)?;
    let (s, c) = phi.sin_cos();
    legacy_crosses(&turned(&a, c, s), &b, 1e-10, 1e-7, 1e-10)
}

/// The least distance between the two polygons at an angle: zero when they
/// meet. By brute force over corner-face and edge-edge distances, for
/// confirming a tangency.
pub fn gap_at(motion: &Motion, moving: usize, stationary: usize, phi: f64) -> Option<f64> {
    let frame = Frame::of(motion)?;
    let raw = |p: &Polygon| -> Vec<P3> { p.points.iter().map(|&q| frame.coordinates(q)).collect() };
    let (s, c) = phi.sin_cos();
    let a = turned(&raw(motion.moving.get(moving)?), c, s);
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

/// The horizontal lengths of the two polygons' normals in the axis frame
/// multiplied: how fast their normals turn apart near a coincidence.
pub fn normals_turn_rate(motion: &Motion, moving: usize, stationary: usize) -> Option<f64> {
    let frame = Frame::of(motion)?;
    let normal = |p: &Polygon| -> Option<P3> {
        let pts: Vec<P3> = p.points.iter().map(|&q| frame.coordinates(q)).collect();
        planar(&pts).map(|pl| pl.normal)
    };
    let a = normal(motion.moving.get(moving)?)?;
    let b = normal(motion.stationary.get(stationary)?)?;
    Some(a[0].hypot(a[1]) * b[0].hypot(b[1]))
}

fn point_polygon(p: P3, poly: &[P3]) -> Option<f64> {
    let plane = planar(poly)?;
    let h = dot(plane.normal, p) - plane.offset;
    let foot = sub(p, scale(plane.normal, h));
    let n = poly.len();
    let inside = (0..n).all(|i| {
        let e = sub(poly[(i + 1) % n], poly[i]);
        dot(cross(e, sub(foot, poly[i])), plane.normal) >= 0.0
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
    if a <= 1e-30 && e <= 1e-30 {
        return norm(r);
    }
    let (s, t);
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
            let s0 = if denom > 0.0 {
                ((b * f - c * e) / denom).clamp(0.0, 1.0)
            } else {
                0.0
            };
            let t0 = (b * s0 + f) / e;
            if t0 < 0.0 {
                t = 0.0;
                s = (-c / a).clamp(0.0, 1.0);
            } else if t0 > 1.0 {
                t = 1.0;
                s = ((b - c) / a).clamp(0.0, 1.0);
            } else {
                t = t0;
                s = s0;
            }
        }
    }
    norm(sub(add(p0, scale(d1, s)), add(q0, scale(d2, t))))
}

#[test]
fn a_clip_keeps_the_shared_square() {
    let a = vec![[0.0, 0.0], [2.0, 0.0], [2.0, 2.0], [0.0, 2.0]];
    let b = vec![[1.0, 1.0], [3.0, 1.0], [3.0, 3.0], [1.0, 3.0]];
    let shared = clip2(&b, &a);
    assert!((signed_area2(&shared) - 1.0).abs() < 1e-12);
    let small = shrink2(&a, 0.5);
    assert!((signed_area2(&small) - 1.0).abs() < 1e-12);
    assert!(shrink2(&a, 1.5).is_empty());
}

#[test]
fn the_separating_axis_reach_is_the_overlap_or_minus_the_gap() {
    let square = |x: f64, y: f64| vec![[x, y], [x + 2.0, y], [x + 2.0, y + 2.0], [x, y + 2.0]];
    let a = square(0.0, 0.0);
    assert!((reach2(&a, &square(1.0, 1.0)) - 1.0).abs() < 1e-12);
    assert!((reach2(&square(1.0, 1.0), &a) - 1.0).abs() < 1e-12);
    assert!((reach2(&a, &square(0.0, 1.75)) - 0.25).abs() < 1e-12);
    assert!((reach2(&a, &square(2.5, 0.0)) + 0.5).abs() < 1e-12);
}
