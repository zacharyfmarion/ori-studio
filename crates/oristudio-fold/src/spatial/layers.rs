//! One plane of a 3D state as [`Layers`] (plan, "The 3D fold": "The plane
//! view implements the Layers seam"), so the flat fold code runs on it: the
//! closure, the seed, the tuck, the cross-section and depth picker, the
//! landmarks, and a landing's placement and sliver guard.
//!
//! The state's faces and creases are all there, named by their positions in
//! the state, but only the plane's members have images and isometries, and a
//! crease to paper off the plane bounds only its member (an edge of the
//! plane's paper, as a border is). A sheet point on paper off the plane names
//! no face of it: [`FoldRefusal::NotInPlane`].
//!
//! [`PlaneView`] keeps its members only, so that a state of many planes costs
//! no more than one of a single plane; these layers spread one plane's out to
//! every face position, for the plane a fold is made in or lands in.

use oristudio_geometry::convex;
use oristudio_layer_order::LayerOrder;

use crate::crease_marks::CreaseMark;
use crate::fold::layers::Layers;
use crate::isometry::Isometry;
use crate::pattern::{Crease, Face, VertexId};
use crate::refusal::FoldRefusal;
use crate::state::Topology;

use super::SpatialParts;
use super::plane::PlaneView;

type Point = [f64; 2];

/// One plane of a 3D state's parts, as the flat fold code reads it (see the
/// module docs).
#[derive(Debug, Clone)]
pub(crate) struct PlaneLayers<'a> {
    parts: &'a SpatialParts,
    topology: &'a Topology,
    view: &'a PlaneView,
    /// Per face position: whether the plane holds it.
    held: Vec<bool>,
    /// Per crease position: the faces of the plane it bounds.
    crease_faces: Vec<Vec<usize>>,
    /// Per face position: its image in the plane, empty off it.
    images: Vec<Vec<Point>>,
    /// Per face position: its image's box, empty off the plane.
    boxes: Vec<[f64; 4]>,
    /// Per face position: sheet to plane; the identity off it, never read.
    isometries: Vec<Isometry>,
}

impl<'a> PlaneLayers<'a> {
    /// The plane `view` of the state whose parts and topology these are.
    pub(crate) fn new(
        parts: &'a SpatialParts,
        topology: &'a Topology,
        view: &'a PlaneView,
    ) -> PlaneLayers<'a> {
        let nf = parts.faces.len();
        let mut held = vec![false; nf];
        let mut images = vec![Vec::new(); nf];
        let mut boxes = vec![convex::bounding_box(&[]); nf];
        let mut isometries = vec![Isometry::IDENTITY; nf];
        for &f in view.members() {
            let (Some(image), Some(iso)) = (view.image(f), view.isometry(f)) else {
                continue;
            };
            if f >= nf {
                continue;
            }
            held[f] = true;
            boxes[f] = convex::bounding_box(image);
            images[f] = image.to_vec();
            isometries[f] = iso;
        }
        let crease_faces = topology
            .crease_faces
            .iter()
            .map(|faces| faces.iter().copied().filter(|&f| held[f]).collect())
            .collect();
        PlaneLayers {
            parts,
            topology,
            view,
            held,
            crease_faces,
            images,
            boxes,
            isometries,
        }
    }
}

impl Layers for PlaneLayers<'_> {
    fn faces(&self) -> &[Face] {
        &self.parts.faces
    }

    fn vertices(&self) -> &[Point] {
        &self.parts.vertices
    }

    fn creases(&self) -> &[Crease] {
        &self.parts.creases
    }

    fn crease_marks(&self) -> &[CreaseMark] {
        &self.parts.marks
    }

    fn crease_faces(&self, k: usize) -> &[usize] {
        &self.crease_faces[k]
    }

    fn face_creases(&self, f: usize) -> &[usize] {
        &self.topology.face_creases[f]
    }

    fn contains(&self, f: usize) -> bool {
        self.held.get(f).copied().unwrap_or(false)
    }

    fn images(&self) -> &[Vec<Point>] {
        &self.images
    }

    fn boxes(&self) -> &[[f64; 4]] {
        &self.boxes
    }

    fn isometries(&self) -> &[Isometry] {
        &self.isometries
    }

    fn vertex_image(&self, v: VertexId) -> Option<Point> {
        self.view.vertex_image(v)
    }

    fn order(&self) -> &LayerOrder {
        self.view.order()
    }

    fn face_named(&self, p: Point) -> Result<usize, FoldRefusal> {
        let f = self
            .face_position_at(p)
            .ok_or(FoldRefusal::WitnessNotInFace { point: p })?;
        if self.contains(f) {
            Ok(f)
        } else {
            Err(FoldRefusal::NotInPlane { point: p })
        }
    }
}
