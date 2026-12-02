//! Seeded random motions: random convex polygons, random axes and angles.
//! The spike's families (`spike/fold-3d-motion`), drawn the same way from
//! the same seeds, so they are the motions Phase 0 measured.
//!
//! Each family is drawn in the axis frame (the z axis) and then moved by a
//! random rigid motion, so the frame code is exercised too. A motion whose
//! moving and stationary polygons already cross at the start is drawn again.
//!
//! - [`Family::General`]: polygons anywhere near the axis.
//! - [`Family::Hinged`]: moving polygons hinged on the axis (an edge on it, as
//!   paper turning about its fold line); stationary ones in general position,
//!   some in planes through the axis, some with a corner on it.
//! - [`Family::Carried`]: moving polygons off the axis in general planes (a
//!   carried flap); stationary ones hinged on the axis (the table).
//! - [`Family::Tangent`]: a moving corner whose circle about the axis just
//!   touches a stationary face (an exact tangency), or comes within a drawn
//!   gap of it, or dips into it by a drawn depth.
//! - [`Family::InPlane`] (not the spike's): paper in a plane perpendicular to
//!   the axis turning in it past paper in it, edge on or stacked. Each plane
//!   leans off perpendicular by a drawn amount in a drawn direction (none,
//!   within either band's parallel bar, about Fold's, or well past it), and
//!   some sit a little above or below the others, so leaning planes coincide
//!   over stretches of the turn, or cross at a slant.
//!
//! Odd seeds turn the other way about the opposite direction: the same
//! motion, through the other sense.

use std::f64::consts::{PI, TAU};

use oristudio_fold::motion::{Axis, Motion, Polygon, Sense};
use oristudio_fold::random::Rng;

use crate::geometry::{P3, add, cross, dot, norm, scale, sub, unit};
use crate::oracle;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Family {
    General,
    Hinged,
    Carried,
    Tangent,
    InPlane,
}

/// Every family; the spike's four first, so each keeps the seeds it was
/// drawn from.
pub const FAMILIES: [Family; 5] = [
    Family::General,
    Family::Hinged,
    Family::Carried,
    Family::Tangent,
    Family::InPlane,
];

fn uniform(rng: &mut Rng, lo: f64, hi: f64) -> f64 {
    lo + (hi - lo) * rng.next_f64()
}

fn random_unit(rng: &mut Rng) -> P3 {
    loop {
        let p = [
            uniform(rng, -1.0, 1.0),
            uniform(rng, -1.0, 1.0),
            uniform(rng, -1.0, 1.0),
        ];
        let n = norm(p);
        if n > 0.1 && n <= 1.0 {
            return scale(p, 1.0 / n);
        }
    }
}

/// A basis of the plane perpendicular to `n`.
fn basis(n: P3) -> (P3, P3) {
    let k = if n[0].abs() < 0.6 {
        [1.0, 0.0, 0.0]
    } else {
        [0.0, 1.0, 0.0]
    };
    let p1 = unit(cross(n, k)).unwrap_or([0.0, 0.0, 1.0]);
    let p2 = cross(n, p1);
    (p1, p2)
}

/// `count` corners on an ellipse about `center` in the plane spanned by
/// `p1, p2`, in angular order (so convex), at least 0.2 rad apart.
fn ellipse_polygon(
    rng: &mut Rng,
    center: P3,
    (p1, p2): (P3, P3),
    count: usize,
    a: f64,
    b: f64,
) -> Vec<P3> {
    loop {
        let mut angles: Vec<f64> = (0..count).map(|_| uniform(rng, 0.0, TAU)).collect();
        angles.sort_by(f64::total_cmp);
        let gaps_ok = (0..count).all(|i| {
            let next = if i + 1 < count {
                angles[i + 1]
            } else {
                angles[0] + TAU
            };
            next - angles[i] > 0.2
        });
        if !gaps_ok {
            continue;
        }
        let tilt = uniform(rng, 0.0, PI);
        let (st, ct) = tilt.sin_cos();
        return angles
            .iter()
            .map(|&t| {
                let (s, c) = t.sin_cos();
                let (x, y) = (a * c, b * s);
                let (x, y) = (x * ct - y * st, x * st + y * ct);
                add(center, add(scale(p1, x), scale(p2, y)))
            })
            .collect();
    }
}

fn general_polygon(rng: &mut Rng, reach: f64) -> Vec<P3> {
    let center = [
        uniform(rng, -reach, reach),
        uniform(rng, -reach, reach),
        uniform(rng, -reach, reach),
    ];
    let n = random_unit(rng);
    let plane = basis(n);
    let count = 3 + rng.below(5);
    let a = uniform(rng, 0.15, 0.6);
    let b = uniform(rng, 0.15, 0.6);
    ellipse_polygon(rng, center, plane, count, a, b)
}

/// A polygon with an edge on the z axis, in the plane through the axis at
/// angle `psi`, reaching out to `reach`.
fn hinged_polygon(rng: &mut Rng, psi: f64, reach: f64) -> Vec<P3> {
    let z0 = uniform(rng, -0.6, 0.2);
    let z1 = z0 + uniform(rng, 0.15, 0.6);
    let out = [psi.cos(), psi.sin(), 0.0];
    // A convex fan: the hinge, then corners out in the half plane.
    let count = 1 + rng.below(4);
    let mut far: Vec<(f64, f64)> = (0..count)
        .map(|_| (uniform(rng, 0.1, reach), uniform(rng, z0 - 0.3, z1 + 0.3)))
        .collect();
    far.sort_by(|x, y| y.1.total_cmp(&x.1));
    let mut ring: Vec<[f64; 2]> = vec![[0.0, z0], [0.0, z1]];
    for &(r, z) in &far {
        ring.push([r, z]);
    }
    convex_hull(&ring)
        .iter()
        .map(|&[r, z]| add(scale(out, r), [0.0, 0.0, z]))
        .collect()
}

fn hinged_any(rng: &mut Rng, reach: f64) -> Vec<P3> {
    let psi = uniform(rng, 0.0, TAU);
    hinged_polygon(rng, psi, reach)
}

/// The convex hull, counter-clockwise (monotone chain).
fn convex_hull(points: &[[f64; 2]]) -> Vec<[f64; 2]> {
    let mut p = points.to_vec();
    p.sort_by(|a, b| a[0].total_cmp(&b[0]).then(a[1].total_cmp(&b[1])));
    p.dedup();
    if p.len() < 3 {
        return p;
    }
    let turn = |o: [f64; 2], a: [f64; 2], b: [f64; 2]| {
        (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0])
    };
    let mut lower: Vec<[f64; 2]> = Vec::new();
    for &q in &p {
        while lower.len() >= 2 && turn(lower[lower.len() - 2], lower[lower.len() - 1], q) <= 1e-9 {
            lower.pop();
        }
        lower.push(q);
    }
    let mut upper: Vec<[f64; 2]> = Vec::new();
    for &q in p.iter().rev() {
        while upper.len() >= 2 && turn(upper[upper.len() - 2], upper[upper.len() - 1], q) <= 1e-9 {
            upper.pop();
        }
        upper.push(q);
    }
    lower.pop();
    upper.pop();
    lower.extend(upper);
    lower
}

/// A random rigid motion of space.
struct Rigid {
    r: [P3; 3],
    t: P3,
}

impl Rigid {
    fn random(rng: &mut Rng) -> Rigid {
        let a = random_unit(rng);
        let mut b = random_unit(rng);
        b = sub(b, scale(a, dot(a, b)));
        let b = unit(b).unwrap_or_else(|| basis(a).0);
        let c = cross(a, b);
        Rigid {
            r: [a, b, c],
            t: [
                uniform(rng, -2.0, 2.0),
                uniform(rng, -2.0, 2.0),
                uniform(rng, -2.0, 2.0),
            ],
        }
    }

    fn vector(&self, v: P3) -> P3 {
        add(
            add(scale(self.r[0], v[0]), scale(self.r[1], v[1])),
            scale(self.r[2], v[2]),
        )
    }

    fn point(&self, p: P3) -> P3 {
        add(self.vector(p), self.t)
    }
}

/// Draw a motion of the family from `seed`.
pub fn motion(family: Family, seed: u64) -> Motion {
    let mut rng = Rng::new(seed ^ 0x5eed_0f3d_f01d);
    loop {
        if let Some(mut found) = attempt(family, &mut rng) {
            if seed % 2 == 1 {
                found.axis.direction = scale(found.axis.direction, -1.0);
                found.sense = Sense::Negative;
            }
            return found;
        }
    }
}

fn attempt(family: Family, rng: &mut Rng) -> Option<Motion> {
    let theta = if rng.chance(0.6) {
        uniform(rng, 0.05, 1.0) * PI
    } else {
        uniform(rng, 1.0, 1.95) * PI
    };
    let (moving, stationary): (Vec<Vec<P3>>, Vec<Vec<P3>>) = match family {
        Family::General => {
            let m = 1 + rng.below(3);
            let s = 1 + rng.below(4);
            (
                (0..m).map(|_| general_polygon(rng, 0.7)).collect(),
                (0..s).map(|_| general_polygon(rng, 0.7)).collect(),
            )
        }
        Family::Hinged => {
            let m = 1 + rng.below(2);
            let moving = (0..m).map(|_| hinged_any(rng, 0.8)).collect();
            let s = 1 + rng.below(4);
            let stationary = (0..s)
                .map(|_| match rng.below(3) {
                    0 => hinged_any(rng, 0.8),
                    1 => corner_on_axis(rng),
                    _ => general_polygon(rng, 0.7),
                })
                .collect();
            (moving, stationary)
        }
        Family::Carried => {
            let m = 1 + rng.below(2);
            let moving = (0..m).map(|_| general_polygon(rng, 0.6)).collect();
            let s = 1 + rng.below(3);
            let stationary = (0..s).map(|_| hinged_any(rng, 0.9)).collect();
            (moving, stationary)
        }
        Family::Tangent => {
            let (m, s) = tangent_pair(rng, theta);
            (vec![m], vec![s])
        }
        Family::InPlane => in_plane_polygons(rng),
    };
    let rigid = Rigid::random(rng);
    let to_polygons = |list: Vec<Vec<P3>>, base: u32| -> Vec<Polygon> {
        (base..)
            .zip(list)
            .map(|(id, pts)| Polygon {
                id,
                points: pts.into_iter().map(|p| rigid.point(p)).collect(),
            })
            .collect()
    };
    let motion = Motion {
        axis: Axis {
            point: rigid.point([0.0, 0.0, 0.0]),
            direction: rigid.vector([0.0, 0.0, 1.0]),
        },
        sense: Sense::Positive,
        extent: theta,
        moving: to_polygons(moving, 0),
        stationary: to_polygons(stationary, 100),
    };
    // The start must be clean: no moving polygon already through a stationary
    // one (the spike's first static test, so the seeded motions are its).
    // Paper in one plane is the point of the in-plane family: stacked at the
    // start, it slides; crossing at a slant, the motion stops at once.
    if family != Family::InPlane {
        for m in 0..motion.moving.len() {
            for s in 0..motion.stationary.len() {
                if oracle::legacy_crosses_at(&motion, m, s, 0.0)? {
                    return None;
                }
            }
        }
    }
    Some(motion)
}

/// Moving and stationary convex polygons in planes perpendicular to the axis
/// through one height, before the motion's rigid move: each leans off
/// perpendicular by up to twice a drawn scale in its own direction, its
/// normal either way up, and a quarter of them sit up to 5e-7 off the height.
/// The moving ones keep off the axis; the stationary ones may cover it.
fn in_plane_polygons(rng: &mut Rng) -> (Vec<Vec<P3>>, Vec<Vec<P3>>) {
    let height = uniform(rng, -0.4, 0.4);
    let scale = match rng.below(4) {
        0 => 0.0,
        1 => 10f64.powf(uniform(rng, -12.0, -10.0)),
        2 => 10f64.powf(uniform(rng, -8.0, -6.5)),
        _ => 10f64.powf(uniform(rng, -6.0, -4.0)),
    };
    let (moving, stationary) = (1 + rng.below(2), 1 + rng.below(3));
    let mut polygon = |reach: [f64; 2]| -> Vec<P3> {
        let lean = scale * uniform(rng, 0.0, 2.0);
        let towards = uniform(rng, 0.0, TAU);
        let up = if rng.chance(0.5) { 1.0 } else { -1.0 };
        let n = unit([lean * towards.cos(), lean * towards.sin(), up]).unwrap_or([0.0, 0.0, 1.0]);
        let lift = if rng.chance(0.75) {
            0.0
        } else {
            let sign = if rng.chance(0.5) { 1.0 } else { -1.0 };
            sign * 10f64.powf(uniform(rng, -12.0, -6.3))
        };
        // The centre: at a drawn distance and direction from the axis, in the
        // plane through the axis at the height (plus the lift).
        let (rho, alpha) = (uniform(rng, reach[0], reach[1]), uniform(rng, 0.0, TAU));
        let (x, y) = (rho * alpha.cos(), rho * alpha.sin());
        let centre = [x, y, height + lift - (n[0] * x + n[1] * y) / n[2]];
        let count = 3 + rng.below(5);
        let a = uniform(rng, 0.08, 0.3);
        let b = uniform(rng, 0.08, 0.3);
        ellipse_polygon(rng, centre, basis(n), count, a, b)
    };
    let moving = (0..moving).map(|_| polygon([0.15, 0.7])).collect();
    let stationary = (0..stationary).map(|_| polygon([0.0, 0.8])).collect();
    (moving, stationary)
}

/// A polygon with one corner on the axis, in a general plane through it.
fn corner_on_axis(rng: &mut Rng) -> Vec<P3> {
    let z = uniform(rng, -0.5, 0.5);
    let corner = [0.0, 0.0, z];
    let n = random_unit(rng);
    let (p1, p2) = basis(n);
    // A wedge from the corner: two directions less than a half turn apart.
    let a0 = uniform(rng, 0.0, TAU);
    let a1 = a0 + uniform(rng, 0.4, 2.4);
    let r0 = uniform(rng, 0.2, 0.7);
    let r1 = uniform(rng, 0.2, 0.7);
    let mid = 0.5 * (a0 + a1);
    let rm = 0.5 * (r0 + r1) / ((a1 - a0) * 0.5).cos().max(0.2) * uniform(rng, 0.5, 1.0);
    let at = |a: f64, r: f64| add(corner, add(scale(p1, r * a.cos()), scale(p2, r * a.sin())));
    let pts = [corner, at(a0, r0), at(mid, rm), at(a1, r1)];
    // Keep it convex in its own plane.
    let flat: Vec<[f64; 2]> = pts
        .iter()
        .map(|&p| {
            let d = sub(p, corner);
            [dot(d, p1), dot(d, p2)]
        })
        .collect();
    convex_hull(&flat)
        .iter()
        .map(|&[x, y]| add(corner, add(scale(p1, x), scale(p2, y))))
        .collect()
}

/// A moving triangle whose corner `v` circles the axis, and a stationary
/// quadrilateral in a plane tangent to that circle at a drawn angle (shifted
/// by a drawn depth), containing the touching point well inside.
fn tangent_pair(rng: &mut Rng, theta: f64) -> (Vec<P3>, Vec<P3>) {
    let r = uniform(rng, 0.3, 0.9);
    let h = uniform(rng, -0.4, 0.4);
    let start = uniform(rng, 0.0, TAU);
    let at = uniform(rng, 0.1, 0.9) * theta;
    let psi = start + at;
    let tilt = uniform(rng, -1.2, 1.2);
    let depth = match rng.below(4) {
        0 => 0.0,
        1 => -(10f64).powf(uniform(rng, -9.0, -3.0)),
        _ => (10f64).powf(uniform(rng, -9.0, -2.0)),
    };
    // The plane's normal points out of the circle at ψ, tilted up by `tilt`.
    let n = [psi.cos() * tilt.cos(), psi.sin() * tilt.cos(), tilt.sin()];
    let touch = [r * psi.cos(), r * psi.sin(), h];
    // Positive depth moves the plane inwards: the corner dips through it.
    let offset = dot(n, touch) - depth;
    let (p1, p2) = basis(n);
    // The touching point's foot on the plane, jittered a little in it.
    let foot = sub(touch, scale(n, dot(n, touch) - offset));
    let centre = add(
        foot,
        add(
            scale(p1, uniform(rng, -0.02, 0.02)),
            scale(p2, uniform(rng, -0.02, 0.02)),
        ),
    );
    let a = uniform(rng, 0.15, 0.35);
    let b = uniform(rng, 0.15, 0.35);
    // Four corners a quarter turn apart (jittered), so the centre is inside.
    let spin = uniform(rng, 0.0, TAU);
    let quad: Vec<P3> = (0..4)
        .map(|k| {
            let t = spin + f64::from(k) * PI / 2.0 + uniform(rng, -0.3, 0.3);
            add(centre, add(scale(p1, a * t.cos()), scale(p2, b * t.sin())))
        })
        .collect();
    // The moving triangle: the corner, and two more strictly behind the plane
    // at every turn: nearer the axis, and, for the one off the corner's
    // height, on the side the tilt leaves.
    let v = [r * start.cos(), r * start.sin(), h];
    let inward = [-start.cos(), -start.sin(), 0.0];
    let along = [-start.sin(), start.cos(), 0.0];
    let dz = -tilt.signum() * uniform(rng, 0.05, 0.2);
    let w1 = add(
        v,
        add(scale(inward, uniform(rng, 0.1, 0.3)), [0.0, 0.0, dz]),
    );
    let w2 = add(
        v,
        add(
            scale(inward, uniform(rng, 0.1, 0.3)),
            scale(along, uniform(rng, -0.2, 0.2)),
        ),
    );
    (vec![v, w1, w2], quad)
}
