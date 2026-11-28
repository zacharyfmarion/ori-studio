//! Paper against paper away from the layer order's lines (spike only):
//! validity 7b and 8.
//!
//! - **7b, Edit's forward constraints.** Edit's `interleavings` (validity 7)
//!   looks at pairs of *creases* on one folded line and nothing else
//!   (`folding3d/constraints.rs:1031-1043`). A crease whose folded line runs
//!   through the interior of a face with no crease there — the "tortilla"
//!   rows of that module's table, the wall rule among them — is read only by
//!   the forward generator `build_constraints` (`tortillas`,
//!   `pierce_constraint`, `constraints.rs:750-894`): as seeds
//!   (`SeedKind::Wall`, besides the full-fold and shared-slot ones) and as
//!   crossings no order repairs (`Fold3dCrossing`). 7b holds Fold's order to
//!   every seed and refuses any crossing, so the wall rule is judged by Edit's
//!   own code too. Without it, a flap carried flat over paper it then pierces
//!   is accepted (`exit3_a_carried_flap_at_90_lands_and_at_180_pierces`).
//! - **8, face against face.** Faces in two planes may touch, but their
//!   interiors may not cross: the line the two planes meet in may not run
//!   through the inside of both by more than [`TOL`]. Edit's crossing checks
//!   stop at vertices (its local link test) and at crease lines (7 and 7b);
//!   two faces crossing in the open are seen by nothing else.

use oristudio_cp::folding3d::SeedKind;

use crate::numerics::TOL;
use crate::pattern::FaceId;
use crate::state::Topology;

use super::geom::{Pose, Vec3, cross, dot, norm, scale, sub};
use super::parts::SpatialParts;

/// A seed of Edit's forward constraints that Fold's order breaks or does
/// not hold.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct SeedBreak {
    pub kind: SeedKind,
    /// The input segment Edit read it from (Fold's crease, in id order).
    pub line: usize,
    /// The seed: `upper` above `lower` in their plane.
    pub upper: FaceId,
    pub lower: FaceId,
}

/// Validity 7b's findings.
#[derive(Debug, Clone, Default)]
pub struct Forward {
    pub seeds: usize,
    pub contradicted: Vec<SeedBreak>,
    pub unordered: Vec<SeedBreak>,
    pub crossings: Vec<String>,
    pub crossing_count: usize,
}

impl Forward {
    pub fn is_clean(&self) -> bool {
        self.contradicted.is_empty() && self.unordered.is_empty() && self.crossing_count == 0
    }
}

/// Two faces in two planes whose interiors cross (validity 8).
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct FaceCrossing {
    pub faces: (FaceId, FaceId),
    /// How far inside both faces the crossing runs, at the middle of the
    /// stretch of their planes' line that lies in both.
    pub depth: f64,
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
pub(crate) fn clip_line(ring: &[Vec3], normal: Vec3, p0: Vec3, u: Vec3) -> Option<(f64, f64)> {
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
        // dot(m, p0 - a) + t dot(m, u) >= 0 inside.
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
/// of its plane lies: the least distance to an edge's line.
pub(crate) fn depth_in(ring: &[Vec3], normal: Vec3, x: Vec3) -> f64 {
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

/// Where two convex planar rings' interiors cross, if they do by more than
/// `tol`: the depth at the middle of the stretch of their planes' line that
/// lies in both. Parallel planes never cross here.
pub(crate) fn rings_cross(
    a: &[Vec3],
    na: Vec3,
    b: &[Vec3],
    nb: Vec3,
    tol: f64,
) -> Option<(f64, Vec3, Vec3)> {
    let d = cross(na, nb);
    let dn = norm(d);
    if dn <= 1e-9 {
        return None;
    }
    let u = scale(d, 1.0 / dn);
    let (ca, cb) = (dot(na, a[0]), dot(nb, b[0]));
    let k = dot(na, nb);
    let det = dn * dn;
    let p0 = scale(
        [
            (ca - cb * k) * na[0] + (cb - ca * k) * nb[0],
            (ca - cb * k) * na[1] + (cb - ca * k) * nb[1],
            (ca - cb * k) * na[2] + (cb - ca * k) * nb[2],
        ],
        1.0 / det,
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
    let from = [p0[0] + s0 * u[0], p0[1] + s0 * u[1], p0[2] + s0 * u[2]];
    let to = [p0[0] + s1 * u[0], p0[1] + s1 * u[1], p0[2] + s1 * u[2]];
    (depth > tol).then_some((depth, from, to))
}

/// Validity 8: every pair of faces in two planes whose interiors cross by
/// more than [`TOL`]. Faces that share a crease meet only on it and are not
/// compared.
pub(crate) fn faces_cross(
    parts: &SpatialParts,
    poses: &[Pose],
    plane_of: &[usize],
    topology: &Topology,
) -> Vec<FaceCrossing> {
    let nf = parts.faces.len();
    let faces: Vec<Placed> = (0..nf).map(|f| placed(parts, poses, f)).collect();
    let mut adjacent = std::collections::BTreeSet::new();
    for pair in &topology.crease_faces {
        if let [f, g] = pair[..] {
            adjacent.insert((f.min(g), f.max(g)));
        }
    }
    let mut out = Vec::new();
    for f in 0..nf {
        for g in f + 1..nf {
            if plane_of[f] == plane_of[g] || adjacent.contains(&(f, g)) {
                continue;
            }
            let (p, q) = (&faces[f], &faces[g]);
            if (0..3).any(|i| p.hi[i] < q.lo[i] - TOL || q.hi[i] < p.lo[i] - TOL) {
                continue;
            }
            if let Some((depth, _, _)) = rings_cross(&p.ring, p.normal, &q.ring, q.normal, TOL) {
                out.push(FaceCrossing {
                    faces: (parts.faces[f].id, parts.faces[g].id),
                    depth,
                });
            }
        }
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn two_squares_crossing_in_an_x_cross_and_touching_ones_do_not() {
        let flat = [
            [0.0, 0.0, 0.0],
            [1.0, 0.0, 0.0],
            [1.0, 1.0, 0.0],
            [0.0, 1.0, 0.0],
        ];
        let up = [0.0, 0.0, 1.0];
        // A vertical square through the middle of the flat one.
        let through = [
            [0.5, 0.0, -0.5],
            [0.5, 1.0, -0.5],
            [0.5, 1.0, 0.5],
            [0.5, 0.0, 0.5],
        ];
        let east = [1.0, 0.0, 0.0];
        let hit = rings_cross(&flat, up, &through, east, 1e-6);
        assert!(
            hit.is_some_and(|(d, _, _)| (d - 0.5).abs() < 1e-12),
            "{hit:?}"
        );
        // The same square standing on the flat one: it touches, it does not
        // cross.
        let standing = [
            [0.5, 0.0, 0.0],
            [0.5, 1.0, 0.0],
            [0.5, 1.0, 0.5],
            [0.5, 0.0, 0.5],
        ];
        assert!(rings_cross(&flat, up, &standing, east, 1e-6).is_none());
        // Standing on its edge, by a hair below the tolerance.
        let dipped: Vec<Vec3> = standing.iter().map(|x| [x[0], x[1], x[2] - 5e-7]).collect();
        assert!(rings_cross(&flat, up, &dipped, east, 1e-6).is_none());
        let sunk: Vec<Vec3> = standing.iter().map(|x| [x[0], x[1], x[2] - 5e-6]).collect();
        assert!(rings_cross(&flat, up, &sunk, east, 1e-6).is_some());
    }
}
