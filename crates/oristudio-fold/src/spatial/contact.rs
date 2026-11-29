//! Validity 8, face against face (plan, "Validity"): faces in two planes may
//! touch, but their insides may not cross away from any crease.
//!
//! Edit's crossing checks stop at vertices (its local link test) and at
//! crease lines (validity 7 and 8b); two faces crossing in the open are seen
//! by nothing else. Two convex planar faces cross exactly when the line their
//! planes meet in runs through the inside of both: so the test clips that
//! line to each face, and refuses when the stretch inside both is longer
//! than [`TOL`] and its middle lies deeper than [`TOL`] inside both. Faces
//! that share a crease meet only on it and are not compared.

use std::collections::BTreeSet;

use crate::numerics::TOL;
use crate::pattern::FaceId;
use crate::state::Topology;

use super::SpatialParts;
use super::pose::{Pose, Vec3, cross, dot, norm, scale, sub};

/// Two faces in two planes whose insides cross.
#[derive(Debug, Clone, Copy, PartialEq)]
pub(crate) struct FaceCrossing {
    pub(crate) faces: [FaceId; 2],
    /// How far inside both faces the crossing runs, at the middle of the
    /// stretch of their planes' line that lies in both.
    pub(crate) depth: f64,
}

/// A face placed in the model frame: its ring, unit normal and box.
struct Placed {
    ring: Vec<Vec3>,
    normal: Vec3,
    lo: Vec3,
    hi: Vec3,
}

fn placed(parts: &SpatialParts, poses: &[Pose], f: usize) -> Placed {
    let ring: Vec<Vec3> = parts.faces[f]
        .ring
        .iter()
        .map(|v| poses[f].apply2(parts.vertices[v.index()]))
        .collect();
    let mut lo = [f64::INFINITY; 3];
    let mut hi = [f64::NEG_INFINITY; 3];
    for x in &ring {
        for i in 0..3 {
            lo[i] = lo[i].min(x[i]);
            hi[i] = hi[i].max(x[i]);
        }
    }
    Placed {
        ring,
        normal: poses[f].normal(),
        lo,
        hi,
    }
}

/// The parameter interval of the line `p0 + t u` inside a convex ring whose
/// counter-clockwise sense is about `normal`; none when it misses.
fn clip_line(ring: &[Vec3], normal: Vec3, p0: Vec3, u: Vec3) -> Option<(f64, f64)> {
    let n = ring.len();
    let (mut t0, mut t1) = (f64::NEG_INFINITY, f64::INFINITY);
    for i in 0..n {
        let (a, b) = (ring[i], ring[(i + 1) % n]);
        let m = cross(normal, sub(b, a));
        let len = norm(m);
        if len <= 0.0 {
            continue;
        }
        let m = scale(m, 1.0 / len);
        // Inside: dot(m, p0 − a) + t dot(m, u) ≥ 0.
        let c = dot(m, sub(p0, a));
        let k = dot(m, u);
        if k.abs() < 1e-15 {
            if c < 0.0 {
                return None;
            }
            continue;
        }
        let t = -c / k;
        if k > 0.0 {
            t0 = t0.max(t);
        } else {
            t1 = t1.min(t);
        }
        if t0 > t1 {
            return None;
        }
    }
    (t0.is_finite() && t1.is_finite()).then_some((t0, t1))
}

/// How far inside a convex ring (counter-clockwise about `normal`) a point
/// of its plane lies: its least distance to an edge's line.
fn depth_in(ring: &[Vec3], normal: Vec3, x: Vec3) -> f64 {
    let n = ring.len();
    let mut depth = f64::INFINITY;
    for i in 0..n {
        let (a, b) = (ring[i], ring[(i + 1) % n]);
        let m = cross(normal, sub(b, a));
        let len = norm(m);
        if len <= 0.0 {
            continue;
        }
        depth = depth.min(dot(m, sub(x, a)) / len);
    }
    depth
}

/// How deep two convex planar rings' insides cross, if by more than `tol`:
/// the depth at the middle of the stretch of their planes' line that lies in
/// both. Parallel planes never cross here.
pub(crate) fn rings_cross(a: &[Vec3], na: Vec3, b: &[Vec3], nb: Vec3, tol: f64) -> Option<f64> {
    let d = cross(na, nb);
    let dn = norm(d);
    if dn <= 1e-9 || a.is_empty() || b.is_empty() {
        return None;
    }
    let u = scale(d, 1.0 / dn);
    // The point of both planes nearest the origin.
    let (ca, cb) = (dot(na, a[0]), dot(nb, b[0]));
    let k = dot(na, nb);
    let p0 = scale(
        [
            (ca - cb * k) * na[0] + (cb - ca * k) * nb[0],
            (ca - cb * k) * na[1] + (cb - ca * k) * nb[1],
            (ca - cb * k) * na[2] + (cb - ca * k) * nb[2],
        ],
        1.0 / (dn * dn),
    );
    let (a0, a1) = clip_line(a, na, p0, u)?;
    let (b0, b1) = clip_line(b, nb, p0, u)?;
    let (s0, s1) = (a0.max(b0), a1.min(b1));
    if s1 - s0 <= tol {
        return None;
    }
    let mid = 0.5 * (s0 + s1);
    let x = [p0[0] + mid * u[0], p0[1] + mid * u[1], p0[2] + mid * u[2]];
    let depth = depth_in(a, na, x).min(depth_in(b, nb, x));
    (depth > tol).then_some(depth)
}

/// Validity 8: the first pair of faces in two planes, sharing no crease,
/// whose insides cross by more than [`TOL`]. A sweep along x keeps it to the
/// pairs whose boxes meet.
pub(crate) fn first_crossing(
    parts: &SpatialParts,
    poses: &[Pose],
    plane_of: &[usize],
    topology: &Topology,
) -> Option<FaceCrossing> {
    let nf = parts.faces.len();
    let faces: Vec<Placed> = (0..nf).map(|f| placed(parts, poses, f)).collect();
    let adjacent: BTreeSet<(usize, usize)> = topology
        .crease_faces
        .iter()
        .filter_map(|pair| match pair[..] {
            [f, g] => Some((f.min(g), f.max(g))),
            _ => None,
        })
        .collect();
    let mut by_x: Vec<usize> = (0..nf).collect();
    by_x.sort_by(|&i, &j| faces[i].lo[0].total_cmp(&faces[j].lo[0]).then(i.cmp(&j)));
    let mut found: Option<(usize, usize, f64)> = None;
    for (rank, &i) in by_x.iter().enumerate() {
        for &j in &by_x[rank + 1..] {
            let (p, q) = (&faces[i], &faces[j]);
            if q.lo[0] > p.hi[0] + TOL {
                break;
            }
            let (f, g) = (i.min(j), i.max(j));
            if plane_of[f] == plane_of[g]
                || (0..3).any(|k| p.hi[k] < q.lo[k] - TOL || q.hi[k] < p.lo[k] - TOL)
                || adjacent.contains(&(f, g))
            {
                continue;
            }
            let Some(depth) = rings_cross(&p.ring, p.normal, &q.ring, q.normal, TOL) else {
                continue;
            };
            // The first in face order, whatever order the sweep met them in.
            if found.is_none_or(|(a, b, _)| (f, g) < (a, b)) {
                found = Some((f, g, depth));
            }
        }
    }
    found.map(|(f, g, depth)| FaceCrossing {
        faces: [parts.faces[f].id, parts.faces[g].id],
        depth,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn two_squares_crossing_cross_and_touching_ones_do_not() {
        let flat = [
            [0.0, 0.0, 0.0],
            [1.0, 0.0, 0.0],
            [1.0, 1.0, 0.0],
            [0.0, 1.0, 0.0],
        ];
        let up = [0.0, 0.0, 1.0];
        let east = [1.0, 0.0, 0.0];
        // A square standing through the middle of the flat one.
        let through = [
            [0.5, 0.0, -0.5],
            [0.5, 1.0, -0.5],
            [0.5, 1.0, 0.5],
            [0.5, 0.0, 0.5],
        ];
        let hit = rings_cross(&flat, up, &through, east, TOL);
        assert!(hit.is_some_and(|d| (d - 0.5).abs() < 1e-12), "{hit:?}");
        // Standing on it, it only touches.
        let standing: Vec<Vec3> = through.iter().map(|x| [x[0], x[1], x[2] + 0.5]).collect();
        assert_eq!(rings_cross(&flat, up, &standing, east, TOL), None);
        // Sunk by half the tolerance it still touches; by five times it
        // crosses.
        let dipped: Vec<Vec3> = standing.iter().map(|x| [x[0], x[1], x[2] - 5e-7]).collect();
        assert_eq!(rings_cross(&flat, up, &dipped, east, TOL), None);
        let sunk: Vec<Vec3> = standing.iter().map(|x| [x[0], x[1], x[2] - 5e-6]).collect();
        assert!(rings_cross(&flat, up, &sunk, east, TOL).is_some());
        // Parallel planes are never compared here.
        let above: Vec<Vec3> = flat.iter().map(|x| [x[0], x[1], 0.1]).collect();
        assert_eq!(rings_cross(&flat, up, &above, up, TOL), None);
    }
}
