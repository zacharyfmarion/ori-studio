//! Validity 8, face against face (plan, "Validity"): faces in two planes may
//! touch, but their insides may not cross away from any crease.
//!
//! Edit's crossing checks stop at vertices (its local link test) and at
//! crease lines (validity 7 and 8b); two faces crossing in the open are seen
//! by neither. Two planar faces cross exactly when the line their planes meet
//! in runs through the inside of both, which Edit's own check of a finished
//! figure asks as well, so where it runs and how deep is shared with it
//! (`oristudio_cp::folding3d::face_crossing`). Here the stretch inside both
//! has to be longer than [`TOL`] and its middle deeper than [`TOL`] inside
//! both. Faces that share a crease meet only on it and are not compared.

use std::collections::BTreeSet;

use oristudio_cp::folding3d::face_crossing::{bounds, depth_in, meeting_boxes, shared_stretches};

use crate::numerics::TOL;
use crate::pattern::FaceId;
use crate::state::Topology;

use super::SpatialParts;
use super::pose::{Pose, Vec3, norm, sub};

/// Two faces in two planes whose insides cross.
#[derive(Debug, Clone, Copy, PartialEq)]
pub(crate) struct FaceCrossing {
    pub(crate) faces: [FaceId; 2],
    /// How far inside both faces the crossing runs, at the middle of the
    /// stretch of their planes' line that lies in both.
    pub(crate) depth: f64,
}

/// How deep two planar rings' insides cross, if by more than `tol`: the depth
/// at the middle of the stretch of their planes' line that lies in both.
/// Parallel planes never cross here.
pub(crate) fn rings_cross(a: &[Vec3], na: Vec3, b: &[Vec3], nb: Vec3, tol: f64) -> Option<f64> {
    shared_stretches(a, na, b, nb)
        .into_iter()
        .filter(|&[from, to]| norm(sub(to, from)) > tol)
        .map(|[from, to]| {
            let middle = [0, 1, 2].map(|i| 0.5 * (from[i] + to[i]));
            depth_in(a, middle).min(depth_in(b, middle))
        })
        .find(|&depth| depth > tol)
}

/// Validity 8: the first pair of faces in two planes, sharing no crease,
/// whose insides cross by more than [`TOL`].
pub(crate) fn first_crossing(
    parts: &SpatialParts,
    poses: &[Pose],
    plane_of: &[usize],
    topology: &Topology,
) -> Option<FaceCrossing> {
    let rings: Vec<Vec<Vec3>> = parts
        .faces
        .iter()
        .zip(poses)
        .map(|(face, pose)| {
            face.ring
                .iter()
                .map(|v| pose.apply2(parts.vertices[v.index()]))
                .collect()
        })
        .collect();
    let boxes: Vec<[Vec3; 2]> = rings.iter().map(|ring| bounds(ring)).collect();
    let adjacent: BTreeSet<(usize, usize)> = topology
        .crease_faces
        .iter()
        .filter_map(|pair| match pair[..] {
            [f, g] => Some((f.min(g), f.max(g))),
            _ => None,
        })
        .collect();
    meeting_boxes(&boxes, TOL)
        .filter(|pair| plane_of[pair.0] != plane_of[pair.1] && !adjacent.contains(pair))
        .filter_map(|(f, g)| {
            let normals = (poses[f].normal(), poses[g].normal());
            let depth = rings_cross(&rings[f], normals.0, &rings[g], normals.1, TOL)?;
            Some((f, g, depth))
        })
        // The first in face order, whatever order the boxes met in.
        .min_by_key(|&(f, g, _)| (f, g))
        .map(|(f, g, depth)| FaceCrossing {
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
