//! A two-layer squash worked on one plane of a standing model. The flat
//! solver scores the actual material in the plane and completes its order.
//! Its temporary borders are the standing model's hinges, restored on landing.

use std::collections::{BTreeMap, BTreeSet};

use oristudio_geometry::convex;
use oristudio_layer_order::FacePair;

use super::{PlaneFrame, SideOrder, SpatialRefusal, SpatialState, UpSide};
use crate::compound::vertex::{VertexFoldKind, VertexFolded, VertexReport};
use crate::crease_marks;
use crate::numerics::TOL;
use crate::pattern::{CreaseKind, EdgeId, FaceId, VertexId};
use crate::{Sheet, State, StateParts, View};

type Point = [f64; 2];

/// Material coordinates and face identities of the patch agree with the
/// parent. Only vertex indices are compacted for the flat topology checker.
pub struct SquashPlane<'a> {
    parent: &'a SpatialState,
    flat: State,
    frame: PlaneFrame,
    vertices: Vec<VertexId>,
    // Original crease position and the stationary face across it.
    seams: Vec<(usize, usize)>,
}

impl SpatialState {
    pub fn squash_plane(&self, on: Point, side: UpSide) -> Result<SquashPlane<'_>, SpatialRefusal> {
        let missing = SpatialRefusal::SquashWorkingPlane;
        let root = self.face_at(on).ok_or(missing.clone())?;
        let f = self.face_position(root).ok_or(missing.clone())?;
        let plane = self.plane_view_of(root).ok_or(missing.clone())?;
        let iso = plane.isometry(f).ok_or(missing.clone())?;
        let members: BTreeSet<_> = plane.members().iter().copied().collect();
        let parts = self.parts();
        let topology = &self.derived.topology;
        let mut faces: Vec<_> = members.iter().map(|&f| parts.faces[f].clone()).collect();
        let vertices: Vec<_> = faces
            .iter()
            .flat_map(|f| f.ring.iter().copied())
            .collect::<BTreeSet<_>>()
            .into_iter()
            .collect();
        let local: BTreeMap<_, _> = vertices
            .iter()
            .enumerate()
            .map(|(i, &v)| (v, VertexId(i as u32)))
            .collect();
        let mut seams = Vec::new();
        let mut boundary = BTreeMap::new();
        let mut creases = Vec::new();
        for (k, adjacent) in topology.crease_faces.iter().enumerate() {
            let mut inside = adjacent.iter().copied().filter(|f| members.contains(f));
            let Some(f) = inside.next() else { continue };
            let mut crease = parts.creases[k].clone();
            if inside.next().is_none() {
                if let Some(g) = topology.across(k, f) {
                    seams.push((k, g));
                }
                crease.kind = CreaseKind::Border;
                let i = topology.face_creases[f]
                    .iter()
                    .position(|&e| e == k)
                    .ok_or(missing.clone())?;
                let ring = &parts.faces[f].ring;
                if boundary
                    .insert(ring[i], ring[(i + 1) % ring.len()])
                    .is_some()
                {
                    return Err(missing);
                }
            }
            crease.vertices = crease.vertices.map(|v| local[&v]);
            creases.push(crease);
        }
        let start = *boundary.keys().next().ok_or(missing.clone())?;
        let mut outline = Vec::new();
        let mut v = start;
        loop {
            outline.push(parts.vertices[v.index()]);
            v = boundary.remove(&v).ok_or(missing.clone())?;
            if v == start {
                break;
            }
        }
        if !boundary.is_empty() {
            return Err(missing);
        }
        // A compound may split any edge on this outline. Keep material units,
        // even when the patch is small or starts away from the sheet origin.
        let sheet = Sheet::patch(outline).map_err(|_| missing)?;
        for face in &mut faces {
            for v in &mut face.ring {
                *v = local[v]
            }
        }
        let flat = State::make(StateParts {
            sheet,
            vertices: vertices.iter().map(|v| parts.vertices[v.index()]).collect(),
            faces,
            creases,
            root,
            root_isometry: iso,
            order: plane.order().clone(),
            view: View {
                flipped: iso.front_up() != (side == UpSide::Front),
                rotation: 0.0,
            },
            step: parts.step,
            marks: Vec::new(),
        })?;
        Ok(SquashPlane {
            parent: self,
            flat,
            frame: plane.frame(),
            vertices,
            seams,
        })
    }
}

impl SquashPlane<'_> {
    pub fn flat(&self) -> &State {
        &self.flat
    }

    fn face_id(&self, id: FaceId) -> FaceId {
        let first = self.flat.next_ids().0;
        if id.0 < first {
            id
        } else {
            FaceId(self.parent.parts().next_ids().0 + (id.0 - first))
        }
    }

    fn edge_id(&self, id: EdgeId) -> EdgeId {
        let first = self.flat.next_ids().1;
        if id.0 < first {
            id
        } else {
            EdgeId(self.parent.parts().next_ids().1 + (id.0 - first))
        }
    }

    /// The motion is expressed in the working plane. Its pieces and creases
    /// must name the same material the rest of the standing model sees.
    pub fn sheet_report(&self, mut report: VertexReport) -> VertexReport {
        for face in report.fold.blocks.iter_mut().flatten().chain(
            report
                .motion
                .legs
                .iter_mut()
                .flat_map(|leg| &mut leg.groups)
                .flat_map(|group| &mut group.faces),
        ) {
            *face = self.face_id(*face);
        }
        for edge in report
            .fold
            .created
            .iter_mut()
            .chain(&mut report.fold.unfolded)
            .chain(&mut report.fold.reversed)
        {
            *edge = self.edge_id(*edge);
        }
        for refold in &mut report.fold.refolded {
            refold.edge = self.edge_id(refold.edge);
        }
        report
    }

    /// Preserve every standing hinge, stationary pose and other plane's
    /// order. The full sheet passes the spatial gate after the pieces rejoin.
    pub fn land(&self, result: &VertexFolded) -> Result<SpatialState, SpatialRefusal> {
        let missing = SpatialRefusal::SquashWorkingPlane;
        let landed = &result.state;
        if result.report.kind != VertexFoldKind::Squash
            || !landed.vertices().starts_with(self.flat.vertices())
        {
            return Err(missing);
        }
        let parent = self.parent.parts();
        let mut whole = parent.clone();
        let mut vertices = self.vertices.clone();
        for p in &landed.vertices()[vertices.len()..] {
            vertices.push(VertexId(whole.vertices.len() as u32));
            whole.vertices.push(*p);
        }
        let moving: BTreeSet<_> = result
            .report
            .fold
            .blocks
            .iter()
            .flatten()
            .copied()
            .collect();
        let topology = landed.topology();
        let mut inserts: BTreeMap<(VertexId, VertexId), BTreeSet<VertexId>> = BTreeMap::new();
        whole.creases.retain(|c| self.flat.crease(c.id).is_none());
        for (k, edge) in landed.creases().iter().enumerate() {
            let mut edge = edge.clone();
            edge.id = self.edge_id(edge.id);
            edge.vertices = edge.vertices.map(|v| vertices[v.index()]);
            if edge.kind == CreaseKind::Border {
                let ends = edge.vertices.map(|v| whole.vertices[v.index()]);
                for &(original, g) in &self.seams {
                    let seam = &parent.creases[original];
                    let [a, b] = seam.vertices.map(|v| parent.vertices[v.index()]);
                    if !ends.iter().all(|&p| on_segment(p, a, b)) {
                        continue;
                    }
                    let child = &landed.faces()[topology.crease_faces[k][0]];
                    if moving.contains(&child.id) {
                        let source = if self.flat.face(child.id).is_some() {
                            child.id
                        } else {
                            child.parent.ok_or(missing.clone())?
                        };
                        return Err(SpatialRefusal::PaperHeld {
                            edge: seam.id,
                            faces: [source, parent.faces[g].id],
                        });
                    }
                    edge.kind = seam.kind;
                    edge.made_at = seam.made_at;
                    if let Some(&angle) = parent.open.get(&seam.id) {
                        whole.open.insert(edge.id, angle);
                    }
                    let [v, w] = seam.vertices;
                    for x in edge.vertices {
                        if x != v && x != w {
                            inserts.entry((v.min(w), v.max(w))).or_default().insert(x);
                        }
                    }
                    break;
                }
            }
            whole.creases.push(edge);
        }
        self.clearance(landed, &moving, result)?;
        whole.faces.retain(|f| self.flat.face(f.id).is_none());
        // Insert any new seam vertex into its stationary neighbor's ring in
        // edge order. A seam remains shared even when only one side scored it.
        for face in &mut whole.faces {
            let ring = std::mem::take(&mut face.ring);
            for (i, &v) in ring.iter().enumerate() {
                face.ring.push(v);
                let w = ring[(i + 1) % ring.len()];
                if let Some(inside) = inserts.get(&(v.min(w), v.max(w))) {
                    let a = whole.vertices[v.index()];
                    let mut sorted: Vec<_> = inside.iter().copied().collect();
                    sorted.sort_by(|p, q| {
                        distance(a, whole.vertices[p.index()])
                            .total_cmp(&distance(a, whole.vertices[q.index()]))
                    });
                    face.ring.extend(sorted);
                }
            }
        }
        // An off-plane face never moves and anchors the assembly in world space.
        whole.root = whole.faces.first().ok_or(missing.clone())?.id;
        whole.root_pose = self.parent.pose(whole.root).ok_or(missing.clone())?;
        for f in landed.faces() {
            let mut face = f.clone();
            face.id = self.face_id(f.id);
            // A surviving face retains its original ancestry, including parents outside the patch.
            if self.flat.face(f.id).is_none() {
                face.parent = face.parent.map(|id| self.face_id(id));
            }
            face.ring = f.ring.iter().map(|v| vertices[v.index()]).collect();
            whole.faces.push(face);
        }
        whole.order = SideOrder::new();
        for (pair, side) in parent.order.pairs() {
            if self.flat.face(pair.lo()).is_none() && self.flat.face(pair.hi()).is_none() {
                whole.order.set_pair(pair, side);
            }
        }
        for (pair, side) in
            SideOrder::from_above(&landed.parts().order, |f| landed.front_up(f)).pairs()
        {
            if let Some(mapped) = FacePair::new(self.face_id(pair.lo()), self.face_id(pair.hi())) {
                whole.order.set_pair(mapped, side);
            }
        }
        whole.marks = crease_marks::carry(&parent.marks, &whole.vertices, &whole.creases);
        whole.step = landed.parts().step;
        let final_state = SpatialState::make(whole)?;
        for f in landed.faces() {
            let expected = self
                .frame
                .pose_of(&landed.isometry(f.id).ok_or(missing.clone())?);
            let actual = final_state
                .pose(self.face_id(f.id))
                .ok_or(missing.clone())?;
            if actual.distance_on(
                &expected,
                f.ring.iter().map(|v| landed.vertices()[v.index()]),
            ) > TOL
            {
                return Err(missing);
            }
        }
        for (i, f) in parent
            .faces
            .iter()
            .enumerate()
            .filter(|(_, f)| self.flat.face(f.id).is_none())
        {
            let actual = final_state.pose(f.id).ok_or(missing.clone())?;
            if actual.distance_on(
                &self.parent.poses()[i],
                f.ring.iter().map(|v| parent.vertices[v.index()]),
            ) > TOL
            {
                return Err(missing);
            }
        }
        Ok(final_state)
    }

    /// Every rigid moving wall of a single-vertex squash turns about axes
    /// through its fixed vertex. Its farthest corner bounds the entire sweep,
    /// even when several walls turn together. Test against the finite face.
    fn clearance(
        &self,
        landed: &State,
        moving: &BTreeSet<FaceId>,
        result: &VertexFolded,
    ) -> Result<(), SpatialRefusal> {
        let [center] = result.report.vertices.as_slice() else {
            return Err(SpatialRefusal::SquashWorkingPlane);
        };
        if result
            .report
            .motion
            .legs
            .iter()
            .flat_map(|leg| &leg.groups)
            .any(|group| {
                group.axis.distance_to_point(*center) > TOL
                    || group
                        .carrier
                        .is_some_and(|turn| turn.axis.distance_to_point(*center) > TOL)
                    || distance(group.then.apply(*center), *center) > TOL
            })
        {
            return Err(SpatialRefusal::SquashWorkingPlane);
        }
        let world = self.frame.to_3d(*center);
        let parts = self.parent.parts();
        for id in moving {
            let f = landed.face(*id).ok_or(SpatialRefusal::SquashWorkingPlane)?;
            let source = if self.flat.face(f.id).is_some() {
                f.id
            } else {
                f.parent.ok_or(SpatialRefusal::SquashWorkingPlane)?
            };
            let before = self
                .flat
                .isometry(source)
                .ok_or(SpatialRefusal::SquashWorkingPlane)?;
            let radius = f
                .ring
                .iter()
                .map(|v| distance(*center, before.apply(landed.vertices()[v.index()])))
                .fold(0.0, f64::max);
            for (i, wall) in parts
                .faces
                .iter()
                .enumerate()
                .filter(|(_, f)| self.flat.face(f.id).is_none())
            {
                let [x, y, z] = self.parent.poses()[i].inverse().apply(world);
                if z.abs() > radius + TOL {
                    continue;
                }
                let p = [x, y];
                let ring: Vec<_> = wall
                    .ring
                    .iter()
                    .map(|v| parts.vertices[v.index()])
                    .collect();
                let in_plane = if convex::contains_point(&ring, p, -TOL) {
                    0.0
                } else {
                    ring.iter()
                        .enumerate()
                        .map(|(j, &a)| segment_distance(p, a, ring[(j + 1) % ring.len()]))
                        .fold(f64::INFINITY, f64::min)
                };
                if in_plane.hypot(z) <= radius + TOL {
                    return Err(SpatialRefusal::SquashClearance {
                        faces: [source, wall.id],
                    });
                }
            }
        }
        Ok(())
    }
}

fn distance(a: Point, b: Point) -> f64 {
    (a[0] - b[0]).hypot(a[1] - b[1])
}
fn segment_distance(p: Point, a: Point, b: Point) -> f64 {
    let d = [b[0] - a[0], b[1] - a[1]];
    let t = (((p[0] - a[0]) * d[0] + (p[1] - a[1]) * d[1]) / (d[0] * d[0] + d[1] * d[1]))
        .clamp(0.0, 1.0);
    distance(p, [a[0] + t * d[0], a[1] + t * d[1]])
}
fn on_segment(p: Point, a: Point, b: Point) -> bool {
    segment_distance(p, a, b) <= TOL
}
