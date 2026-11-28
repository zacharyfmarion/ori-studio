//! Vectors, the axis frame, prepared polygons, the bounds swept about the
//! axis, and the detector's static crossing test.
//!
//! Everything after [`AxisFrame`] works in the axis frame: the axis is the z
//! axis through the origin, so turning by φ is `(x, y, z) → (x c − y s,
//! x s + y c, z)` with `c = cos φ`, `s = sin φ`, and a plane `n · x = d`
//! turns to `R n · x = d`: its offset never changes.

use std::f64::consts::{PI, TAU};

use super::{Axis, Polygon, Tolerances};

pub type P3 = [f64; 3];

#[inline]
pub fn add(a: P3, b: P3) -> P3 {
    [a[0] + b[0], a[1] + b[1], a[2] + b[2]]
}

#[inline]
pub fn sub(a: P3, b: P3) -> P3 {
    [a[0] - b[0], a[1] - b[1], a[2] - b[2]]
}

#[inline]
pub fn scale(a: P3, s: f64) -> P3 {
    [a[0] * s, a[1] * s, a[2] * s]
}

#[inline]
pub fn dot(a: P3, b: P3) -> f64 {
    a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
}

#[inline]
pub fn cross(a: P3, b: P3) -> P3 {
    [
        a[1] * b[2] - a[2] * b[1],
        a[2] * b[0] - a[0] * b[2],
        a[0] * b[1] - a[1] * b[0],
    ]
}

#[inline]
pub fn norm(a: P3) -> f64 {
    dot(a, a).sqrt()
}

pub fn unit(a: P3) -> Option<P3> {
    let n = norm(a);
    (n > 1e-300 && n.is_finite()).then(|| scale(a, 1.0 / n))
}

/// Turn about the frame's z axis by the angle whose cosine and sine are given.
#[inline]
pub fn rot(p: P3, c: f64, s: f64) -> P3 {
    [p[0] * c - p[1] * s, p[0] * s + p[1] * c, p[2]]
}

/// Distance from the frame's z axis.
#[inline]
pub fn radius(p: P3) -> f64 {
    p[0].hypot(p[1])
}

/// `a` wrapped into `[0, 2π)`.
pub fn wrap(a: f64) -> f64 {
    let w = a.rem_euclid(TAU);
    if w >= TAU { 0.0 } else { w }
}

/// The rigid change of frame that puts the axis on z through the origin,
/// right-handed, so a turn about `axis.direction` is a turn about z.
#[derive(Debug, Clone, Copy)]
pub struct AxisFrame {
    pub origin: P3,
    pub w1: P3,
    pub w2: P3,
    pub u: P3,
}

impl AxisFrame {
    pub fn new(axis: &Axis) -> Option<AxisFrame> {
        let u = unit(axis.direction)?;
        // The coordinate axis least aligned with u.
        let k = (0..3)
            .min_by(|&i, &j| u[i].abs().total_cmp(&u[j].abs()))
            .unwrap_or(0);
        let mut e = [0.0; 3];
        e[k] = 1.0;
        let w1 = unit(cross(u, e))?;
        let w2 = cross(u, w1);
        Some(AxisFrame {
            origin: axis.point,
            w1,
            w2,
            u,
        })
    }

    pub fn to_frame(&self, p: P3) -> P3 {
        let d = sub(p, self.origin);
        [dot(d, self.w1), dot(d, self.w2), dot(d, self.u)]
    }

    pub fn from_frame(&self, q: P3) -> P3 {
        add(
            self.origin,
            add(
                add(scale(self.w1, q[0]), scale(self.w2, q[1])),
                scale(self.u, q[2]),
            ),
        )
    }
}

/// An angular interval about the axis, `lo ≤ hi`, `hi − lo < 2π`; none is
/// the whole turn.
pub type Arc = Option<[f64; 2]>;

/// A convex polygon in the axis frame with what the tests need precomputed.
#[derive(Debug, Clone)]
pub struct Prepared {
    /// Its position in the motion's list.
    pub index: usize,
    pub id: u32,
    pub pts: Vec<P3>,
    /// Unit normal (Newell), the polygon counter-clockwise about it.
    pub normal: P3,
    pub offset: f64,
    /// Per edge `i` (from `pts[i]` to `pts[i + 1]`): the inward unit normal
    /// in the polygon's plane and its offset, so the polygon is every point
    /// of its plane with `edge_n[i] · x ≥ edge_d[i]`.
    pub edge_n: Vec<P3>,
    pub edge_d: Vec<f64>,
    /// Distance of each vertex from the axis.
    pub r: Vec<f64>,
    /// Bounds: along the axis, from it, and about it.
    pub z: [f64; 2],
    pub rad: [f64; 2],
    pub arc: Arc,
    /// Its plane contains the axis.
    pub axial: bool,
    /// The polygon's diameter, for scales.
    pub size: f64,
}

/// Why a polygon could not be prepared.
#[derive(Debug, Clone, PartialEq)]
pub enum BadPolygon {
    TooFewPoints { id: u32 },
    Degenerate { id: u32 },
    NotPlanar { id: u32, residual: f64 },
    NotConvex { id: u32, residual: f64 },
}

impl Prepared {
    pub fn new(
        index: usize,
        polygon: &Polygon,
        frame: &AxisFrame,
        tol: &Tolerances,
    ) -> Result<Prepared, BadPolygon> {
        let id = polygon.id;
        if polygon.points.len() < 3 {
            return Err(BadPolygon::TooFewPoints { id });
        }
        let pts: Vec<P3> = polygon.points.iter().map(|&p| frame.to_frame(p)).collect();
        let n = pts.len();
        let centroid = scale(pts.iter().fold([0.0; 3], |s, &p| add(s, p)), 1.0 / n as f64);
        let mut newell = [0.0; 3];
        for i in 0..n {
            let a = sub(pts[i], centroid);
            let b = sub(pts[(i + 1) % n], centroid);
            newell = add(newell, cross(a, b));
        }
        let normal = unit(newell).ok_or(BadPolygon::Degenerate { id })?;
        let offset = dot(normal, centroid);
        let size = pts
            .iter()
            .flat_map(|&p| pts.iter().map(move |&q| norm(sub(p, q))))
            .fold(0.0, f64::max);
        if size <= 0.0 {
            return Err(BadPolygon::Degenerate { id });
        }
        let planar = pts
            .iter()
            .map(|&p| (dot(normal, p) - offset).abs())
            .fold(0.0, f64::max);
        if planar > tol.planar {
            return Err(BadPolygon::NotPlanar {
                id,
                residual: planar,
            });
        }
        let mut edge_n = Vec::with_capacity(n);
        let mut edge_d = Vec::with_capacity(n);
        for i in 0..n {
            let a = pts[i];
            let b = pts[(i + 1) % n];
            let en = unit(cross(normal, sub(b, a))).ok_or(BadPolygon::Degenerate { id })?;
            edge_n.push(en);
            edge_d.push(dot(en, a));
        }
        let convex = (0..n)
            .flat_map(|i| pts.iter().map(move |&p| (i, p)))
            .map(|(i, p)| edge_d[i] - dot(edge_n[i], p))
            .fold(0.0, f64::max);
        if convex > tol.planar {
            return Err(BadPolygon::NotConvex {
                id,
                residual: convex,
            });
        }
        let r: Vec<f64> = pts.iter().map(|&p| radius(p)).collect();
        let z = pts.iter().fold([f64::INFINITY, f64::NEG_INFINITY], |b, p| {
            [b[0].min(p[2]), b[1].max(p[2])]
        });
        let (r_lo, encloses) = radial_low(&pts, normal);
        let r_hi = r.iter().copied().fold(0.0, f64::max);
        let axial = normal[2].abs() <= tol.axial && offset.abs() <= tol.axial;
        let arc = if encloses {
            None
        } else {
            arc_of(&pts, &r, tol.axis)
        };
        Ok(Prepared {
            index,
            id,
            pts,
            normal,
            offset,
            edge_n,
            edge_d,
            r,
            z,
            rad: [r_lo, r_hi],
            arc,
            axial,
            size,
        })
    }

    pub fn len(&self) -> usize {
        self.pts.len()
    }

    /// Never true for a prepared polygon (three corners at least).
    pub fn is_empty(&self) -> bool {
        self.pts.is_empty()
    }

    /// The point is in the polygon, `margin` included, given that it is in
    /// its plane. `c, s` turn the polygon first.
    pub fn contains_turned(&self, p: P3, c: f64, s: f64, margin: f64) -> bool {
        self.edge_n
            .iter()
            .zip(&self.edge_d)
            .all(|(&en, &ed)| dot(rot(en, c, s), p) - ed >= -margin)
    }

    /// The point is in the unturned polygon, `margin` included, given that it
    /// is in its plane.
    pub fn contains(&self, p: P3, margin: f64) -> bool {
        self.edge_n
            .iter()
            .zip(&self.edge_d)
            .all(|(&en, &ed)| dot(en, p) - ed >= -margin)
    }
}

/// The least distance from the axis to the polygon, and whether the axis
/// passes strictly through its projection (then every direction about the
/// axis meets it).
fn radial_low(pts: &[P3], normal: P3) -> (f64, bool) {
    let n = pts.len();
    let q: Vec<[f64; 2]> = pts.iter().map(|p| [p[0], p[1]]).collect();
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

fn segment_distance_2d(p: [f64; 2], a: [f64; 2], b: [f64; 2]) -> f64 {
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
/// through it: the vertices off the axis span less than a half turn, so the
/// arc is read relative to their mean direction. None (the whole turn) when
/// that mean is degenerate.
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
        // Every vertex is on the axis: only contact on the axis is possible.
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

/// Up to two windows of the turn, ascending, held without allocating (every
/// pair that passes the height and distance tests gets one).
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct Windows {
    w: [[f64; 2]; 2],
    len: usize,
}

impl Windows {
    pub fn as_slice(&self) -> &[[f64; 2]] {
        &self.w[..self.len]
    }

    pub fn is_empty(&self) -> bool {
        self.len == 0
    }

    fn push(&mut self, w: [f64; 2]) {
        self.w[self.len] = w;
        self.len += 1;
    }
}

/// The angles φ in `[0, θ]` (θ at most a whole turn) at which the moving
/// arc, turned by φ, can meet the stationary one, padded by `pad`: the
/// interval `[s₀ − m₁, s₁ − m₀]` of the turn, taken into one turn, and its
/// copy one turn back where that reaches past zero.
pub fn windows(moving: Arc, stationary: Arc, theta: f64, pad: f64) -> Windows {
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

/// What the static test found between a turned moving polygon and a
/// stationary one.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Static {
    /// Their interiors share a point off the axis: paper through paper.
    Crossing,
    /// Their planes coincide: the layer rules' business.
    Coplanar,
    /// Neither: apart, touching, or meeting only on the axis.
    Clear,
}

/// The detector's static test: do the moving polygon turned by φ (`c, s`)
/// and the stationary one cross? Interiors are the polygons shrunk by
/// `tol.shrink`; a crossing must reach farther than `tol.axis` from the axis.
pub fn crossing(a: &Prepared, b: &Prepared, c: f64, s: f64, tol: &Tolerances) -> Static {
    let n1 = rot(a.normal, c, s);
    let n2 = b.normal;
    let l = cross(n1, n2);
    let ll = dot(l, l);
    if ll <= tol.parallel * tol.parallel {
        let sigma = if dot(n1, n2) >= 0.0 { 1.0 } else { -1.0 };
        return if (a.offset - sigma * b.offset).abs() <= tol.contact {
            Static::Coplanar
        } else {
            Static::Clear
        };
    }
    // A point on both planes, and the line's unit direction. For nearly
    // parallel planes that point is far away; slide it along the line to
    // the foot of the stationary polygon's first vertex, so the chords are
    // measured from nearby.
    let x0 = scale(
        add(scale(cross(n2, l), a.offset), scale(cross(l, n1), b.offset)),
        1.0 / ll,
    );
    let dir = scale(l, 1.0 / ll.sqrt());
    let x0 = add(x0, scale(dir, dot(sub(b.pts[0], x0), dir)));
    let Some([a0, a1]) = chord(&a.edge_n, &a.edge_d, x0, dir, Some((c, s)), tol.shrink) else {
        return Static::Clear;
    };
    let Some([b0, b1]) = chord(&b.edge_n, &b.edge_d, x0, dir, None, tol.shrink) else {
        return Static::Clear;
    };
    let lo = a0.max(b0);
    let hi = a1.min(b1);
    if hi - lo <= tol.shrink {
        return Static::Clear;
    }
    let p = add(x0, scale(dir, lo));
    let q = add(x0, scale(dir, hi));
    if radius(p).max(radius(q)) <= tol.axis {
        return Static::Clear;
    }
    Static::Crossing
}

/// The interval of `x0 + t·dir` (a line in the polygon's plane) inside the
/// polygon shrunk by `shrink`; none when it misses.
fn chord(
    edge_n: &[P3],
    edge_d: &[f64],
    x0: P3,
    dir: P3,
    turn: Option<(f64, f64)>,
    shrink: f64,
) -> Option<[f64; 2]> {
    let mut lo = f64::NEG_INFINITY;
    let mut hi = f64::INFINITY;
    for (&en, &ed) in edge_n.iter().zip(edge_d) {
        let en = match turn {
            Some((c, s)) => rot(en, c, s),
            None => en,
        };
        // en · (x0 + t dir) − ed − shrink ≥ 0.
        let g0 = dot(en, x0) - ed - shrink;
        let g1 = dot(en, dir);
        if g1.abs() <= 1e-15 {
            if g0 < 0.0 {
                return None;
            }
            continue;
        }
        let t = -g0 / g1;
        if g1 > 0.0 {
            lo = lo.max(t);
        } else {
            hi = hi.min(t);
        }
        if lo > hi {
            return None;
        }
    }
    (lo <= hi && lo.is_finite() && hi.is_finite()).then_some([lo, hi])
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::random::Rng;

    /// Every φ at which the turned moving arc overlaps the stationary one is
    /// inside the windows, for arcs anywhere in [−2π, 4π] and any turn.
    #[test]
    fn windows_hold_every_meeting_angle() {
        let mut rng = Rng::new(3);
        let angle_in = |x: f64, a: [f64; 2]| {
            // x in the arc a, both read about the circle.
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
                // Some point of the turned moving arc in the stationary arc,
                // or some point of the stationary arc in the turned moving
                // one (the two meet).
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
    fn the_frame_turns_about_the_axis_right_handed() {
        let axis = Axis {
            point: [1.0, 2.0, 3.0],
            direction: [0.3, -0.5, 0.8],
        };
        let frame = AxisFrame::new(&axis).expect("frame");
        let u = unit(axis.direction).expect("unit");
        // A point off the axis, turned a quarter turn in the frame, must be
        // the point turned by Rodrigues about u.
        let p = [0.4, -1.0, 2.5];
        let q = frame.to_frame(p);
        let turned = frame.from_frame(rot(q, 0.0, 1.0));
        let v = sub(p, axis.point);
        let along = scale(u, dot(v, u));
        let perp = sub(v, along);
        let expected = add(axis.point, add(along, cross(u, perp)));
        assert!(norm(sub(turned, expected)) < 1e-12);
    }
}
