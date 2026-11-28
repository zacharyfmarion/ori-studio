//! A plane view (plan, "State model": "Fold's own, per plane"): one plane's
//! faces with their 2D images in the plane's frame, and the order relative to
//! the plane's up. This is what the flat fold code runs on.
//!
//! The images come from Fold's own walk, not from averaging Edit's
//! placement: within a plane, faces joined across a crease at 0° or 180° are
//! one *patch*, and the walk across a patch is `state/derive.rs`'s
//! (reflection across a folded crease, nothing across a flat one), copied.
//! Each patch starts from an anchor: the root with its exact isometry when the
//! plane is the table, otherwise the patch's first face with its pose read in
//! the frame. So on a state with no open crease the one plane's view is the
//! flat `Geometry`, bit for bit, and on a 3D state every image agrees with
//! Edit's placement (checked, `SpatialState::make`).

use std::collections::{BTreeMap, VecDeque};

use oristudio_geometry::convex;
use oristudio_layer_order::{LayerOrder, LayerOrderBuilder};

use crate::isometry::Isometry;
use crate::numerics::TOL;
use crate::pattern::{FaceId, VertexId};
use crate::refusal::FoldRefusal;
use crate::state::Topology;

use super::geom::{PlaneFrame, Pose};
use super::parts::{SideOrder, SpatialParts};

type Point = [f64; 2];

#[derive(Debug, Clone)]
pub struct PlaneView {
    pub frame: PlaneFrame,
    /// Per face position: whether the face lies in this plane.
    pub member: Vec<bool>,
    /// The members' positions, ascending.
    pub members: Vec<usize>,
    /// Per face position: sheet to plane coordinates (identity off the plane).
    pub isometries: Vec<Isometry>,
    /// Per face position: its image, counter-clockwise (empty off the plane).
    pub images: Vec<Vec<Point>>,
    pub boxes: Vec<[f64; 4]>,
    /// Per vertex: its image, through the face the walk reached it by first;
    /// none for a vertex of no member.
    pub vertex_images: Vec<Option<Point>>,
    /// The members' order, `above` relative to the plane's up.
    pub order: LayerOrder,
    /// The largest disagreement between two images of one vertex.
    pub residual: f64,
}

impl PlaneView {
    pub fn front_up(&self, f: usize) -> bool {
        self.isometries[f].front_up()
    }
}

/// The reflection across the line through `a` and `b` (a copy of
/// `state/derive.rs`'s).
fn reflection_through(a: Point, b: Point) -> Isometry {
    let (dx, dy) = (b[0] - a[0], b[1] - a[1]);
    let len = dx.hypot(dy);
    let n = [-dy / len, dx / len];
    Isometry::reflection(n, n[0] * a[0] + n[1] * a[1])
}

/// The view of the plane whose faces are `members` (positions), read in
/// `frame`. `root` is the root's position and `root_iso` its exact isometry
/// when the plane is the table and the root lies in it.
#[allow(clippy::too_many_arguments)]
pub(crate) fn build(
    parts: &SpatialParts,
    topology: &Topology,
    poses: &[Pose],
    members: &[usize],
    frame: PlaneFrame,
    root: usize,
    root_iso: Option<Isometry>,
) -> Result<PlaneView, FoldRefusal> {
    let nf = parts.faces.len();
    let mut member = vec![false; nf];
    for &f in members {
        member[f] = true;
    }
    let mut isometries: Vec<Option<Isometry>> = vec![None; nf];
    let mut visit = Vec::with_capacity(members.len());
    let mut anchors: Vec<(usize, Isometry)> = Vec::new();
    if let Some(iso) = root_iso
        && member[root]
    {
        anchors.push((root, iso));
    }
    let mut next_anchor = 0;
    loop {
        let (start, iso) = if let Some(&(f, iso)) = anchors.first() {
            anchors.clear();
            (f, iso)
        } else {
            while next_anchor < members.len() && isometries[members[next_anchor]].is_some() {
                next_anchor += 1;
            }
            let Some(&f) = members.get(next_anchor) else {
                break;
            };
            (f, frame.isometry_of(&poses[f]))
        };
        // `Geometry::derive`'s walk, within the plane, across creases that
        // are not open.
        isometries[start] = Some(iso);
        let mut queue = VecDeque::from([start]);
        while let Some(f) = queue.pop_front() {
            visit.push(f);
            let Some(t) = isometries[f] else {
                continue;
            };
            for &k in &topology.face_creases[f] {
                let Some(g) = topology.across(k, f) else {
                    continue;
                };
                if !member[g] || isometries[g].is_some() {
                    continue;
                }
                let crease = &parts.creases[k];
                if parts.open.contains_key(&crease.id) {
                    continue;
                }
                isometries[g] = Some(if crease.kind.is_folded() {
                    let [a, b] = crease.vertices.map(|v| parts.vertices[v.index()]);
                    t.after(&reflection_through(a, b))
                } else {
                    t
                });
                queue.push_back(g);
            }
        }
    }

    let mut vertex_images: Vec<Option<Point>> = vec![None; parts.vertices.len()];
    let mut worst: Option<(f64, VertexId, usize)> = None;
    for &f in &visit {
        let Some(t) = isometries[f] else { continue };
        for &v in &parts.faces[f].ring {
            let p = t.apply(parts.vertices[v.index()]);
            match vertex_images[v.index()] {
                None => vertex_images[v.index()] = Some(p),
                Some(q) => {
                    let d = (p[0] - q[0]).hypot(p[1] - q[1]);
                    if worst.is_none_or(|(w, _, _)| d > w) {
                        worst = Some((d, v, f));
                    }
                }
            }
        }
    }
    let residual = worst.map_or(0.0, |(w, _, _)| w);
    if let Some((w, vertex, f)) = worst
        && (w > TOL || w.is_nan())
    {
        return Err(FoldRefusal::Residual {
            vertex,
            face: parts.faces[f].id,
            residual: w,
        });
    }
    let isometries: Vec<Isometry> = isometries
        .into_iter()
        .map(|t| t.unwrap_or(Isometry::IDENTITY))
        .collect();
    let images: Vec<Vec<Point>> = (0..nf)
        .map(|f| {
            if !member[f] {
                return Vec::new();
            }
            let t = &isometries[f];
            let mut image: Vec<Point> = parts.faces[f]
                .ring
                .iter()
                .map(|v| t.apply(parts.vertices[v.index()]))
                .collect();
            if !t.front_up() {
                image.reverse();
            }
            image
        })
        .collect();
    let boxes = images
        .iter()
        .map(|p| convex::bounding_box(p))
        .collect::<Vec<_>>();
    let order = plane_order(parts, &member, &isometries);
    let mut members: Vec<usize> = members.to_vec();
    members.sort_unstable();
    Ok(PlaneView {
        frame,
        member,
        members,
        isometries,
        images,
        boxes,
        vertex_images,
        order,
        residual,
    })
}

impl PlaneView {
    /// Read the state's order again, once the fold that derived this view
    /// has built it.
    pub(crate) fn refresh_order(&mut self, parts: &SpatialParts) {
        self.order = plane_order(parts, &self.member, &self.isometries);
    }
}

/// The members' side order read as `above` relative to the plane's up:
/// `f` is above `g` iff `f` lies on `g`'s front side and `g`'s front looks
/// up, or on its back and it looks down.
fn plane_order(parts: &SpatialParts, member: &[bool], isometries: &[Isometry]) -> LayerOrder {
    let position: BTreeMap<FaceId, usize> = parts
        .faces
        .iter()
        .enumerate()
        .map(|(i, f)| (f.id, i))
        .collect();
    let mut order = LayerOrderBuilder::with_capacity(parts.order.len());
    for (&(lo, hi), &lo_on_hi_front) in &parts.order {
        let (Some(&f), Some(&g)) = (position.get(&lo), position.get(&hi)) else {
            continue;
        };
        if !member[f] || !member[g] {
            continue;
        }
        let lo_above = lo_on_hi_front == isometries[g].front_up();
        let result = if lo_above {
            order.set_above(lo, hi)
        } else {
            order.set_above(hi, lo)
        };
        // Two distinct ids from a map keyed by pairs: never the same face.
        debug_assert!(result.is_ok());
    }
    order.build()
}

/// Sides from an `above` order on faces with known orientations: `f` lies on
/// `g`'s front side iff `above(f, g) == front_up(g)` (fs1's sign,
/// `oristudio-fold-wasm/src/canonical.rs:18-23`).
pub fn sides_from_above(
    order: &LayerOrder,
    front_up: impl Fn(FaceId) -> Option<bool>,
) -> SideOrder {
    let mut sides = SideOrder::new();
    for (pair, lo_above) in order.pairs() {
        let Some(lo_above) = lo_above else { continue };
        let Some(hi_up) = front_up(pair.hi()) else {
            continue;
        };
        sides.insert((pair.lo(), pair.hi()), lo_above == hi_up);
    }
    sides
}
