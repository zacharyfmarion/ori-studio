//! A compound fold worked on one plane of a standing model. The flat
//! solver scores the actual material in the plane and completes its order.
//! Its temporary borders are the standing model's hinges, restored on landing.

use std::collections::{BTreeMap, BTreeSet};

use oristudio_layer_order::FacePair;

use super::{PlaneFrame, SideOrder, SpatialRefusal, SpatialState, UpSide};
use crate::compound::{
    CompoundReport,
    motion::{LegName, StepMotion},
};
use crate::crease_marks;
use crate::motion::{self, Axis, Motion, Polygon, Sense, Tolerances};
use crate::numerics::TOL;
use crate::pattern::{CreaseKind, EdgeId, FaceId, VertexId};
use crate::{Isometry, Sheet, Side, State, StateParts, View};

type Point = [f64; 2];

/// Material coordinates and face identities of the patch agree with the
/// parent. Only vertex indices are compacted for the flat topology checker.
pub struct CompoundPlane<'a> {
    parent: &'a SpatialState,
    flat: State,
    frame: PlaneFrame,
    vertices: Vec<VertexId>,
    // Original crease position and the stationary face across it.
    seams: Vec<(usize, usize)>,
}

impl SpatialState {
    pub fn compound_plane(
        &self,
        on: Point,
        side: UpSide,
    ) -> Result<CompoundPlane<'_>, SpatialRefusal> {
        let missing = SpatialRefusal::CompoundWorkingPlane;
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
        Ok(CompoundPlane {
            parent: self,
            flat,
            frame: plane.frame(),
            vertices,
            seams,
        })
    }
}

impl CompoundPlane<'_> {
    pub fn flat(&self) -> &State {
        &self.flat
    }

    pub fn face_id(&self, id: FaceId) -> FaceId {
        let first = self.flat.next_ids().0;
        if id.0 < first {
            id
        } else {
            FaceId(self.parent.parts().next_ids().0 + (id.0 - first))
        }
    }

    pub fn edge_id(&self, id: EdgeId) -> EdgeId {
        let first = self.flat.next_ids().1;
        if id.0 < first {
            id
        } else {
            EdgeId(self.parent.parts().next_ids().1 + (id.0 - first))
        }
    }

    /// The motion is expressed in the working plane. Its pieces and creases
    /// must name the same material the rest of the standing model sees.
    pub fn remap_report(&self, fold: &mut CompoundReport, motion: &mut StepMotion) {
        for face in fold.blocks.iter_mut().flatten().chain(
            motion
                .legs
                .iter_mut()
                .flat_map(|leg| &mut leg.groups)
                .flat_map(|group| &mut group.faces),
        ) {
            *face = self.face_id(*face);
        }
        for edge in fold
            .created
            .iter_mut()
            .chain(&mut fold.unfolded)
            .chain(&mut fold.reversed)
        {
            *edge = self.edge_id(*edge);
        }
        for refold in &mut fold.refolded {
            refold.edge = self.edge_id(refold.edge);
        }
    }

    /// Preserve every standing hinge, stationary pose and other plane's
    /// order. The full sheet passes the spatial gate after the pieces rejoin.
    pub fn land(
        &self,
        landed: &State,
        fold: &CompoundReport,
        motion: &StepMotion,
    ) -> Result<SpatialState, SpatialRefusal> {
        let missing = SpatialRefusal::CompoundWorkingPlane;
        if !landed.vertices().starts_with(self.flat.vertices()) {
            return Err(missing);
        }
        let parent = self.parent.parts();
        let mut whole = parent.clone();
        let mut vertices = self.vertices.clone();
        for p in &landed.vertices()[vertices.len()..] {
            vertices.push(VertexId(whole.vertices.len() as u32));
            whole.vertices.push(*p);
        }
        let moving: BTreeSet<_> = fold.blocks.iter().flatten().copied().collect();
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
        self.clearance(landed, motion)?;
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

    /// Check the compound motion against the stationary, off-plane paper.
    /// A block turning about one fixed axis gets an exact sweep. Spread and close are
    /// the two halves of that turn: a crossing exactly at edge-on belongs to it.
    fn clearance(&self, landed: &State, motion: &StepMotion) -> Result<(), SpatialRefusal> {
        let missing = SpatialRefusal::CompoundWorkingPlane;
        let parent = self.parent.parts();
        let local = self.frame.pose_of(&Isometry::IDENTITY).inverse();
        let walls: Vec<_> = parent
            .faces
            .iter()
            .zip(self.parent.poses())
            .filter(|(wall, _)| self.flat.face(wall.id).is_none())
            .map(|(wall, pose)| Polygon {
                id: wall.id.0,
                points: wall
                    .ring
                    .iter()
                    .map(|v| local.apply(pose.apply2(parent.vertices[v.index()])))
                    .collect(),
            })
            .collect();
        let stages = motion.legs.chunks_exact(2);
        if !stages.remainder().is_empty() {
            return Err(missing);
        }
        for stage in stages {
            let (spread, close) = (&stage[0], &stage[1]);
            if spread.name != LegName::Spread
                || close.name != LegName::Close
                || spread.groups.len() != close.groups.len()
            {
                return Err(missing);
            }
            for (start, end) in spread.groups.iter().zip(&close.groups) {
                if start.faces != end.faces
                    || start.axis != end.axis
                    || start.side != end.side
                    || start.then != end.then
                    || start.to != end.from
                {
                    return Err(missing);
                }
                if let (Some(first), Some(last)) = (&start.carrier, &end.carrier) {
                    if first.axis != last.axis || first.side != last.side || first.to != last.from {
                        return Err(missing);
                    }
                    for group in [start, end] {
                        for &id in &group.faces {
                            let iso = landed.isometry(id).ok_or(missing.clone())?;
                            let face = landed.face(id).ok_or(missing.clone())?;
                            let points: Vec<_> = face
                                .ring
                                .iter()
                                .map(|v| iso.apply(landed.vertices()[v.index()]))
                                .collect();
                            for wall in &walls {
                                if !super::carried_clearance::clears(group, &points, &wall.points) {
                                    let source = if self.flat.face(id).is_some() {
                                        id
                                    } else {
                                        face.parent.ok_or(missing.clone())?
                                    };
                                    return Err(SpatialRefusal::CompoundClearance {
                                        faces: [source, FaceId(wall.id)],
                                    });
                                }
                            }
                        }
                    }
                    continue;
                }
                if start.carrier.is_some() || end.carrier.is_some() {
                    return Err(missing);
                }
                let turn = end.to - start.from;
                if turn == 0.0 {
                    continue;
                }
                let mut moving = Vec::with_capacity(start.faces.len());
                for &id in &start.faces {
                    let face = landed.face(id).ok_or(missing.clone())?;
                    let iso = landed.isometry(id).ok_or(missing.clone())?;
                    moving.push(Polygon {
                        id: self.face_id(id).0,
                        points: face
                            .ring
                            .iter()
                            .map(|v| start.pose(iso.apply(landed.vertices()[v.index()]), 0.0))
                            .collect(),
                    });
                }
                // Right-handed about (ny, -nx) lifts the positive side of the
                // line toward +z, the same convention as MotionGroup::pose.
                let [nx, ny] = start.axis.n;
                let [x, y] = start.axis.project_point([0.0, 0.0]);
                let motion = Motion {
                    axis: Axis {
                        point: [x, y, 0.0],
                        direction: [ny, -nx, 0.0],
                    },
                    sense: if (turn > 0.0) == (start.side == Side::Positive) {
                        Sense::Positive
                    } else {
                        Sense::Negative
                    },
                    extent: turn.abs(),
                    moving,
                    stationary: walls.clone(),
                };
                let verdict = motion::check(&motion, &Tolerances::FOLD).map_err(|e| {
                    SpatialRefusal::Internal {
                        message: format!("compound motion: {e}"),
                    }
                })?;
                if let Some(crossing) = verdict.crossing {
                    let pair = crossing.pairs.first().ok_or(missing.clone())?;
                    let &id = start
                        .faces
                        .iter()
                        .find(|&&id| self.face_id(id).0 == pair.moving)
                        .ok_or(missing.clone())?;
                    let source = if self.flat.face(id).is_some() {
                        id
                    } else {
                        landed
                            .face(id)
                            .and_then(|f| f.parent)
                            .ok_or(missing.clone())?
                    };
                    return Err(SpatialRefusal::CompoundClearance {
                        faces: [source, FaceId(pair.stationary)],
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
fn on_segment(p: Point, a: Point, b: Point) -> bool {
    crate::landmarks::distance_to_segment(p, a, b) <= TOL
}
