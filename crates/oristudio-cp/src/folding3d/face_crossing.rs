//! Two faces that pass through each other away from any crease.
//!
//! **Ori Studio native.** See [`crate::folding3d`].
//!
//! The constraints read the paper at its creases, and the vertex check at its
//! vertices. A panel that goes straight through the middle of another touches
//! neither, so here every two faces in different planes are held against each
//! other. The Fold workspace asks the same question of its own states and shares
//! the geometry: [`meeting_boxes`], [`shared_stretches`] and [`depth_in`].
//!
//! # How far through counts
//!
//! Two faces cross where the line their planes meet in runs inside both. That is
//! exact, and on its own it reports seams: edges drawn to meet pass each other by
//! a hair once their fold angles have been rounded. So a crossing counts when
//! each paper comes out at least [`Fold3dTolerances::poke_through_relative`] past
//! the other, on both sides.
//!
//! It is the paper that has to come out, not the face. A panel going through
//! right beside one of its own creases has next to nothing of itself on one side,
//! and the paper goes on over the crease all the same, so it is followed there
//! ([`Sheet::comes_out`]). Paper that ends at the seam, or turns back at it, does
//! not come out.

use std::cell::OnceCell;
use std::collections::BTreeMap;

use crate::cancel::Cancelled;
use crate::checks_spatial::{Vec3, cross, dot, norm};
use crate::folding3d::Fold3dTolerances;
use crate::folding3d::conflicts::Fold3dConflicts;
use crate::folding3d::placement::{Placement3d, between, point3, sub, unit};
use crate::folding3d::planes::PlaneIndex;

/// Planes closer to parallel than this meet in no line worth computing.
const PARALLEL_SINE: f64 = 1e-9;

/// How many creases the paper is followed over from one crossing. It normally
/// takes one or two; this only ends a walk through paper that runs on beside the
/// other face without ever leaving it.
const MAX_CREASES_FOLLOWED: usize = 64;

/// A ring's least and greatest corner.
pub fn bounds(ring: &[Vec3]) -> [Vec3; 2] {
    let mut out = [[f64::INFINITY; 3], [f64::NEG_INFINITY; 3]];
    for point in ring {
        for axis in 0..3 {
            out[0][axis] = out[0][axis].min(point[axis]);
            out[1][axis] = out[1][axis].max(point[axis]);
        }
    }
    out
}

/// Every two boxes that meet or come within `slack` of it, as `(lower, higher)`
/// indices: a sweep along x, so boxes far apart are never compared.
pub fn meeting_boxes(boxes: &[[Vec3; 2]], slack: f64) -> MeetingBoxes<'_> {
    let mut by_x: Vec<usize> = (0..boxes.len()).collect();
    by_x.sort_by(|&i, &j| boxes[i][0][0].total_cmp(&boxes[j][0][0]).then(i.cmp(&j)));
    MeetingBoxes {
        boxes,
        slack,
        by_x,
        first: 0,
        second: 1,
    }
}

/// See [`meeting_boxes`].
#[derive(Debug, Clone)]
pub struct MeetingBoxes<'a> {
    boxes: &'a [[Vec3; 2]],
    slack: f64,
    by_x: Vec<usize>,
    /// The two places in `by_x` to compare next.
    first: usize,
    second: usize,
}

impl Iterator for MeetingBoxes<'_> {
    type Item = (usize, usize);

    fn next(&mut self) -> Option<Self::Item> {
        while let Some(&i) = self.by_x.get(self.first) {
            let [lo, hi] = self.boxes[i];
            while let Some(&j) = self.by_x.get(self.second) {
                let [other_lo, other_hi] = self.boxes[j];
                if other_lo[0] > hi[0] + self.slack {
                    break;
                }
                self.second += 1;
                let apart = |axis: usize| {
                    hi[axis] < other_lo[axis] - self.slack || other_hi[axis] < lo[axis] - self.slack
                };
                if !(0..3).any(apart) {
                    return Some((i.min(j), i.max(j)));
                }
            }
            self.first += 1;
            self.second = self.first + 1;
        }
        None
    }
}

/// The stretches of the line two planar rings' planes meet in that run inside
/// both. Unit normals; a ring may be concave, and parallel planes share none.
///
/// A stretch can also run along an edge the rings share, where it is no crossing:
/// what tells the two apart is how deep it lies ([`depth_in`]).
pub fn shared_stretches(a: &[Vec3], na: Vec3, b: &[Vec3], nb: Vec3) -> Vec<[Vec3; 2]> {
    let along = cross(na, nb);
    let sine = norm(along);
    if sine <= PARALLEL_SINE || a.is_empty() || b.is_empty() {
        return Vec::new();
    }
    let (ca, cb) = (dot(na, a[0]), dot(nb, b[0]));
    if !crosses_plane(a, nb, cb) || !crosses_plane(b, na, ca) {
        return Vec::new();
    }
    let u = unit(along);
    // The point of both planes nearest the origin.
    let k = dot(na, nb);
    let (fa, fb) = ((ca - cb * k) / (sine * sine), (cb - ca * k) / (sine * sine));
    let origin = [0, 1, 2].map(|i| fa * na[i] + fb * nb[i]);
    let on_b = inside_spans(b, nb, origin, u);
    inside_spans(a, na, origin, u)
        .into_iter()
        .flat_map(|x| on_b.iter().map(move |y| (x.0.max(y.0), x.1.min(y.1))))
        .filter(|(from, to)| from < to)
        .map(|(from, to)| [from, to].map(|t| [0, 1, 2].map(|i| origin[i] + u[i] * t)))
        .collect()
}

/// How far inside a ring a point of its plane lies: the distance to its nearest
/// edge.
pub fn depth_in(ring: &[Vec3], x: Vec3) -> f64 {
    let mut depth = f64::INFINITY;
    for (i, &a) in ring.iter().enumerate() {
        let edge = sub(ring[(i + 1) % ring.len()], a);
        let length = dot(edge, edge);
        let t = if length > 0.0 {
            (dot(sub(x, a), edge) / length).clamp(0.0, 1.0)
        } else {
            0.0
        };
        let nearest = [0, 1, 2].map(|k| a[k] + edge[k] * t);
        depth = depth.min(norm(sub(x, nearest)));
    }
    depth
}

/// Whether a ring has corners strictly on both sides of a plane.
fn crosses_plane(ring: &[Vec3], normal: Vec3, offset: f64) -> bool {
    let height = |point: &Vec3| dot(normal, *point) - offset;
    ring.iter().any(|point| height(point) > 0.0) && ring.iter().any(|point| height(point) < 0.0)
}

/// The spans of the line `origin + t u` that run inside a ring of its plane.
fn inside_spans(ring: &[Vec3], normal: Vec3, origin: Vec3, u: Vec3) -> Vec<(f64, f64)> {
    let across = cross(normal, u);
    // The ring in the line's own coordinates: along it, and to the side of it.
    let flat: Vec<(f64, f64)> = ring
        .iter()
        .map(|&point| {
            let from = sub(point, origin);
            (dot(from, u), dot(from, across))
        })
        .collect();
    let edges = || {
        flat.iter()
            .zip(flat.iter().cycle().skip(1))
            .map(|(&a, &b)| (a, b))
    };
    let mut cuts = Vec::new();
    for (a, b) in edges() {
        if a.1 == 0.0 {
            cuts.push(a.0);
        }
        if a.1 * b.1 < 0.0 {
            cuts.push(a.0 + (b.0 - a.0) * a.1 / (a.1 - b.1));
        }
    }
    cuts.sort_by(f64::total_cmp);
    cuts.windows(2)
        .map(|span| (span[0], span[1]))
        .filter(|&(from, to)| {
            // Between two cuts the line is inside throughout or outside
            // throughout. Even-odd, looking sideways from the middle.
            let middle = 0.5 * (from + to);
            let above = edges()
                .filter(|(a, b)| (a.0 > middle) != (b.0 > middle))
                .filter(|(a, b)| a.1 + (b.1 - a.1) * (middle - a.0) / (b.0 - a.0) > 0.0)
                .count();
            from < to && above % 2 == 1
        })
        .collect()
}

/// Every two faces that pass through each other, and along what.
pub fn face_crossings(
    placement: &Placement3d,
    index: &PlaneIndex,
    tolerances: Fold3dTolerances,
) -> Result<Fold3dConflicts, Cancelled> {
    let slack = tolerances.distance_relative * placement.span;
    let sheet = Sheet {
        placement,
        reach: tolerances.poke_through_relative * placement.span,
        on_edge: OnceCell::new(),
    };
    let boxes: Vec<[Vec3; 2]> = placement
        .face_points
        .iter()
        .map(|ring| bounds(ring))
        .collect();
    let mut found = Fold3dConflicts::new(slack);
    let mut polled = 0u32;
    for (f, g) in meeting_boxes(&boxes, slack) {
        crate::check_every!(polled, 10);
        let planes = (index.plane_of[f], index.plane_of[g]);
        if planes.0 == planes.1 {
            continue;
        }
        let stretches = shared_stretches(
            &placement.face_points[f],
            placement.face_normals[f],
            &placement.face_points[g],
            placement.face_normals[g],
        );
        for ends in stretches {
            if norm(sub(ends[1], ends[0])) > slack && sheet.pass_through(f, g, ends) {
                found.cross(&[f, g], &[planes.0, planes.1], ends);
            }
        }
    }
    Ok(found)
}

/// The one or two faces on each edge, by the edge's two points.
type FacesOnEdge = BTreeMap<(usize, usize), (usize, Option<usize>)>;

/// The paper under a placement, to follow from face to face.
struct Sheet<'a> {
    placement: &'a Placement3d,
    /// How far past the other face the paper has to come out.
    reach: f64,
    /// Only a crossing beside a crease needs it.
    on_edge: OnceCell<FacesOnEdge>,
}

impl Sheet<'_> {
    /// Whether two faces that cross along `ends` go through each other far enough.
    ///
    /// One of them has to on its own; the other's paper may take a crease to.
    /// Looked at in the middle and on either side of it, because a crossing can
    /// be shallow there and deep beside it.
    fn pass_through(&self, f: usize, g: usize, ends: [Vec3; 2]) -> bool {
        let sine = norm(cross(
            self.placement.face_normals[f],
            self.placement.face_normals[g],
        ));
        let needed = self.reach / sine;
        [0.5, 0.25, 0.75].into_iter().any(|t| {
            let x = between((ends[0], ends[1]), t);
            let in_f = depth_in(&self.placement.face_points[f], x);
            let in_g = depth_in(&self.placement.face_points[g], x);
            (in_g >= needed && (in_f >= needed || self.comes_out(f, x, g, in_g)))
                || (in_f >= needed && self.comes_out(g, x, f, in_f))
        })
    }

    /// Whether the paper of `face` comes out far enough on both sides of `other`
    /// at `x`, a point of both, before it is `room` away along it.
    fn comes_out(&self, face: usize, x: Vec3, other: usize, room: f64) -> bool {
        let normals = &self.placement.face_normals;
        let line = cross(normals[face], normals[other]);
        let across = unit(cross(normals[face], line));
        [1.0, -1.0].into_iter().all(|way| {
            let toward = across.map(|component| component * way);
            let up = if dot(toward, normals[other]) < 0.0 {
                normals[other].map(|component| -component)
            } else {
                normals[other]
            };
            self.gets_past(face, x, toward, up, room)
        })
    }

    /// Whether the paper leaving `x` on `face` straight `toward` one side gets
    /// [`Self::reach`] up from the plane through `x`, without going `room` along
    /// it first.
    ///
    /// Straight means straight on the flat sheet, so the way goes on over every
    /// crease it meets and stops where the paper does.
    fn gets_past(&self, face: usize, x: Vec3, toward: Vec3, up: Vec3, room: f64) -> bool {
        let flat = self.placement.face_transforms[face].inverse();
        let (start, along) = (flat.apply(x), flat.apply_direction(toward));
        let mut face = face;
        let mut entered = None;
        let (mut last, mut last_height, mut travelled) = (x, 0.0, 0.0);
        for _ in 0..MAX_CREASES_FOLLOWED {
            let Some((edge, distance)) = self.way_out(face, start, along, entered, travelled)
            else {
                return false;
            };
            let on_sheet = [0, 1, 2].map(|i| start[i] + along[i] * distance);
            let out = self.placement.face_transforms[face].apply(on_sheet);
            let height = dot(sub(out, x), up);
            let far_enough = height >= self.reach;
            let at = if far_enough {
                between(
                    (last, out),
                    (self.reach - last_height) / (height - last_height),
                )
            } else {
                out
            };
            let from_x = sub(at, x);
            let risen = dot(from_x, up);
            if height <= 0.0 || norm([0, 1, 2].map(|i| from_x[i] - up[i] * risen)) > room {
                return false;
            }
            if far_enough {
                return true;
            }
            let Some(next) = self.across(edge, face) else {
                return false;
            };
            face = next;
            entered = Some(edge);
            (last, last_height, travelled) = (out, height, distance);
        }
        false
    }

    /// The edge of `face` a straight way on the flat sheet leaves it by, and how
    /// far along the way that is, having `entered` over an edge at `travelled`.
    ///
    /// Which side of the way a point lies on is asked of the point alone, so the
    /// faces around one the way runs exactly through agree about it.
    fn way_out(
        &self,
        face: usize,
        start: Vec3,
        along: Vec3,
        entered: Option<(usize, usize)>,
        travelled: f64,
    ) -> Option<((usize, usize), f64)> {
        let ring = &self.placement.rings[face];
        let place = |vertex: usize| {
            let from = sub(point3(self.placement.points[vertex]), start);
            (dot(from, along), along[0] * from[1] - along[1] * from[0])
        };
        let mut nearest: Option<((usize, usize), f64)> = None;
        for (i, &a) in ring.iter().enumerate() {
            let b = ring[(i + 1) % ring.len()];
            let edge = (a.min(b), a.max(b));
            let (at_a, at_b) = (place(a), place(b));
            if entered == Some(edge) || (at_a.1 > 0.0) == (at_b.1 > 0.0) {
                continue;
            }
            let distance = at_a.0 + (at_b.0 - at_a.0) * at_a.1 / (at_a.1 - at_b.1);
            if distance >= travelled && nearest.is_none_or(|(_, best)| distance < best) {
                nearest = Some((edge, distance));
            }
        }
        nearest
    }

    /// The face over `edge` from `face`, or `None` where the paper ends.
    fn across(&self, edge: (usize, usize), face: usize) -> Option<usize> {
        let on_edge = self.on_edge.get_or_init(|| {
            let mut on_edge = FacesOnEdge::new();
            for (face, ring) in self.placement.rings.iter().enumerate() {
                for (i, &a) in ring.iter().enumerate() {
                    let b = ring[(i + 1) % ring.len()];
                    on_edge
                        .entry((a.min(b), a.max(b)))
                        .and_modify(|faces| faces.1 = Some(face))
                        .or_insert((face, None));
                }
            }
            on_edge
        });
        let &(first, second) = on_edge.get(&edge)?;
        if first == face { second } else { Some(first) }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const UP: Vec3 = [0.0, 0.0, 1.0];
    const EAST: Vec3 = [1.0, 0.0, 0.0];

    fn flat(corners: &[[f64; 2]]) -> Vec<Vec3> {
        corners.iter().map(|&[x, y]| [x, y, 0.0]).collect()
    }

    /// A wall standing on the line x = `x`, from y0 to y1 and z0 to z1.
    fn wall(x: f64, y: [f64; 2], z: [f64; 2]) -> Vec<Vec3> {
        vec![
            [x, y[0], z[0]],
            [x, y[1], z[0]],
            [x, y[1], z[1]],
            [x, y[0], z[1]],
        ]
    }

    /// The y range of each stretch, and how deep its middle lies in both.
    fn crossings(a: &[Vec3], b: &[Vec3]) -> Vec<(f64, f64, f64)> {
        let mut found: Vec<(f64, f64, f64)> = shared_stretches(a, UP, b, EAST)
            .into_iter()
            .map(|[from, to]| {
                let middle = between((from, to), 0.5);
                (
                    from[1].min(to[1]),
                    from[1].max(to[1]),
                    depth_in(a, middle).min(depth_in(b, middle)),
                )
            })
            .collect();
        found.sort_by(|a, b| a.0.total_cmp(&b.0));
        found
    }

    #[test]
    fn a_wall_through_a_floor_crosses_it_where_they_overlap() {
        let floor = flat(&[[0.0, 0.0], [1.0, 0.0], [1.0, 1.0], [0.0, 1.0]]);
        assert_eq!(
            crossings(&floor, &wall(0.5, [0.25, 3.0], [-1.0, 1.0])),
            vec![(0.25, 1.0, 0.375)]
        );
        // Standing on it, beside it, or lying in it, it does not.
        for standing in [
            wall(0.5, [0.0, 1.0], [0.0, 1.0]),
            wall(0.5, [2.0, 3.0], [-1.0, 1.0]),
            wall(1.5, [0.0, 1.0], [-1.0, 1.0]),
        ] {
            assert_eq!(crossings(&floor, &standing), Vec::new());
        }
        assert!(shared_stretches(&floor, UP, &floor, UP).is_empty());
    }

    /// Over a notch there is no paper to cross, and a line that only runs along
    /// an edge lies at no depth.
    #[test]
    fn a_concave_floor_is_crossed_on_either_side_of_its_notch() {
        let floor = flat(&[
            [0.0, 0.0],
            [3.0, 0.0],
            [3.0, 1.0],
            [1.0, 1.0],
            [1.0, 2.0],
            [3.0, 2.0],
            [3.0, 3.0],
            [0.0, 3.0],
        ]);
        let through = |x: f64| crossings(&floor, &wall(x, [-1.0, 4.0], [-1.0, 1.0]));
        assert_eq!(through(2.0), vec![(0.0, 1.0, 0.5), (2.0, 3.0, 0.5)]);
        assert_eq!(through(0.5), vec![(0.0, 3.0, 0.5)]);
        // The notch's bottom edge: paper on one side of it only.
        assert_eq!(
            through(1.0),
            vec![(0.0, 1.0, 0.5), (1.0, 2.0, 0.0), (2.0, 3.0, 0.5)]
        );
    }

    /// A diamond's corner on the line is one end of the crossing, not two.
    #[test]
    fn a_line_through_two_corners_is_one_stretch() {
        let diamond = flat(&[[0.0, -1.0], [1.0, 0.0], [0.0, 1.0], [-1.0, 0.0]]);
        let found = crossings(&diamond, &wall(0.0, [-2.0, 2.0], [-2.0, 2.0]));
        assert_eq!(found.len(), 1);
        assert_eq!((found[0].0, found[0].1), (-1.0, 1.0));
        assert!((found[0].2 - 0.5_f64.sqrt()).abs() < 1e-12);
    }

    #[test]
    fn the_sweep_finds_the_boxes_that_meet() {
        let at = |x: f64, y: f64| [[x, y, 0.0], [x + 1.0, y + 1.0, 0.0]];
        let boxes = [
            at(5.0, 0.0),
            at(0.5, 0.5),
            at(0.0, 0.0),
            at(1.0, 5.0),
            at(1.0, 0.0),
        ];
        let mut found: Vec<(usize, usize)> = meeting_boxes(&boxes, 1e-9).collect();
        found.sort_unstable();
        // Box 4 starts where box 2 ends, which is meeting.
        assert_eq!(found, vec![(1, 2), (1, 4), (2, 4)]);
        assert_eq!(meeting_boxes(&[], 0.0).next(), None);
    }
}
