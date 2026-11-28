//! The `Layers` seam (`implementation-plans/fold-3d-folds.md`, "The 3D
//! fold"): what the flat fold code reads of a state, so that one code path
//! folds a flat [`State`] and, for a 3D fold, one plane of a 3D state.
//!
//! *Layers* are paper lying in one plane, read in that plane's 2D frame: the
//! state's faces and creases, an image and an isometry for each face that
//! lies in the plane, and the layer order of those faces toward the plane's
//! up. A flat state is one such plane, the table, and holds every face;
//! [`State`] implements the trait by borrowing what its gate derived, so
//! nothing is copied and nothing it computes changes.
//!
//! A face is always named by its position in the *state*, whether or not
//! the layers hold it, so per-face results (pieces, U, flaps) line up with
//! the state's faces, and a 3D fold can add the faces off the plane that it
//! carries along. A face the layers do not hold has no image in them: it has
//! no piece on either side of a line, joins no flap, crosses no section and
//! is no landmark. A crease to such a face is an edge of the layers' paper,
//! as a border is.
//!
//! What runs on layers:
//!
//! - the closure: pieces, rule (i), flaps and witnesses; the seed, rule (ii),
//!   the tuck and the refusals (`super::closure`);
//! - the cross-section and the depth picker (`super::section`);
//! - the partial precrease's extent and marks (`super::partial`);
//! - the landmarks (`crate::landmarks`);
//! - a landing's carry predicate, placement and sliver guard
//!   (`super::apply::Arrival`), on [`FlatLayers`]: a flat state's parts
//!   before its gate.
//!
//! How the viewer sees the layers is not theirs: the functions that need it
//! take a [`crate::View`] of the layers' frame (for a flat state, its own).

use oristudio_geometry::convex;
use oristudio_layer_order::LayerOrder;

use crate::anchor::holds;
use crate::crease_marks::{CreaseMark, MarkPiece, span_inside};
use crate::isometry::Isometry;
use crate::numerics::TOL;
use crate::pattern::{Crease, Face, FaceId, VertexId};
use crate::refusal::FoldRefusal;
use crate::state::{Geometry, State, StateParts, Topology, sort_top_first};

type Point = [f64; 2];

/// Paper lying in one plane, as the flat fold code reads it (see the module
/// docs).
pub(crate) trait Layers {
    /// Every face of the state, in id order: a face's position here is what
    /// every per-face slice below, and every result built on these layers,
    /// is indexed by.
    fn faces(&self) -> &[Face];

    /// The state's crease-pattern vertices, in sheet coordinates; a vertex's
    /// id is its index.
    fn vertices(&self) -> &[Point];

    /// Every crease of the state, in id order.
    fn creases(&self) -> &[Crease];

    /// The state's crease marks (`crate::crease_marks`).
    fn crease_marks(&self) -> &[CreaseMark];

    /// The positions of the faces these layers hold that the crease at
    /// position `k` bounds: two across a crease inside them, one along their
    /// edge (a border, or a crease to paper they do not hold), none for a
    /// crease away from them.
    fn crease_faces(&self, k: usize) -> &[usize];

    /// The positions of the creases around the face at position `f`, aligned
    /// with its ring: entry `i` runs from vertex `i` to vertex `i + 1`.
    fn face_creases(&self, f: usize) -> &[usize];

    /// Whether these layers hold the face at position `f`.
    fn contains(&self, f: usize) -> bool;

    /// Per face position, its image in the layers' frame, counter-clockwise;
    /// empty for a face the layers do not hold.
    fn images(&self) -> &[Vec<Point>];

    /// Per face position, its image's bounding box; an empty box (one that
    /// overlaps nothing) for a face the layers do not hold.
    fn boxes(&self) -> &[[f64; 4]];

    /// Per face position, its isometry from the sheet to the layers' frame.
    /// Read only for a face the layers hold.
    fn isometries(&self) -> &[Isometry];

    /// A vertex's image in the layers' frame; none for a vertex of no face
    /// they hold.
    fn vertex_image(&self, v: VertexId) -> Option<Point>;

    /// The order of the faces these layers hold: `above(f, g)` is f nearer
    /// the layers' up where their images overlap (for a flat state, +z of
    /// the model frame).
    fn order(&self) -> &LayerOrder;

    /// The position of the face a stored sheet point names, as a seed, a
    /// tuck's target or a depth pick names one: the one face whose sheet
    /// polygon contains it by more than the tolerance. Refused when there is
    /// none, off the paper or on a crease
    /// ([`FoldRefusal::WitnessNotInFace`]), and, with the layers' own
    /// refusal, when they do not hold it.
    fn face_named(&self, p: Point) -> Result<usize, FoldRefusal>;

    /// The position of the face with id `id`.
    fn face_position(&self, id: FaceId) -> Option<usize> {
        self.faces().binary_search_by_key(&id, |f| f.id).ok()
    }

    /// Whether `f` lies above `g` toward the layers' up; none when the
    /// layers do not order them (their images do not overlap).
    fn above(&self, f: FaceId, g: FaceId) -> Option<bool> {
        self.order().above(f, g)
    }

    /// The sheet polygon of the face at position `f`.
    fn sheet_polygon(&self, f: usize) -> Vec<Point> {
        let vertices = self.vertices();
        self.faces()[f]
            .ring
            .iter()
            .map(|v| vertices[v.index()])
            .collect()
    }

    /// The position of the one face of the state whose sheet polygon
    /// contains `p` by more than the tolerance, held or not; none off the
    /// paper or on a crease.
    fn face_position_at(&self, p: Point) -> Option<usize> {
        let mut hits = (0..self.faces().len())
            .filter(|&f| convex::contains_point(&self.sheet_polygon(f), p, TOL));
        let first = hits.next()?;
        hits.next().is_none().then_some(first)
    }

    /// The positions of the faces these layers hold whose sheet polygons
    /// hold `p`, boundary included (within the tolerance), in id order: one
    /// inside a face, two on a crease, every face around a vertex; none off
    /// their paper.
    fn holding(&self, p: Point) -> Vec<usize> {
        (0..self.faces().len())
            .filter(|&f| self.contains(f) && holds(&self.sheet_polygon(f), p))
            .collect()
    }

    /// The image of a sheet point anywhere on the layers' paper: inside a
    /// face, on a crease or at a vertex.
    fn resolve(&self, p: Point) -> Option<Point> {
        let f = *self.holding(p).first()?;
        Some(self.isometries()[f].apply(p))
    }

    /// The faces these layers hold whose images contain the point `p` of
    /// their frame by more than the tolerance, top first. None when the
    /// order does not stack them strictly, which a valid state never does.
    fn stack_at(&self, p: Point) -> Option<Vec<FaceId>> {
        let faces: Vec<FaceId> = self
            .faces()
            .iter()
            .zip(self.images())
            .enumerate()
            .filter(|(f, (_, image))| self.contains(*f) && convex::contains_point(image, p, TOL))
            .map(|(_, (face, _))| face.id)
            .collect();
        sort_top_first(&faces, self.order())
    }

    /// Every crease mark's parts on the faces these layers hold, by mark and
    /// then by face position: a fold that split a face under a mark leaves
    /// it one part per face, each mapped by its own face's isometry.
    fn mark_pieces(&self) -> Vec<MarkPiece> {
        let marks = self.crease_marks();
        if marks.is_empty() {
            return Vec::new();
        }
        let polygons: Vec<Vec<Point>> = (0..self.faces().len())
            .map(|f| self.sheet_polygon(f))
            .collect();
        let boxes: Vec<[f64; 4]> = polygons.iter().map(|p| convex::bounding_box(p)).collect();
        let mut out = Vec::new();
        for (mark, m) in marks.iter().enumerate() {
            let bounds = convex::bounding_box(&[m.a, m.b]);
            for (face, polygon) in polygons.iter().enumerate() {
                if !self.contains(face) || !convex::boxes_overlap(&bounds, &boxes[face], TOL) {
                    continue;
                }
                if let Some(span) = span_inside(m.a, m.b, polygon) {
                    out.push(MarkPiece { mark, face, span });
                }
            }
        }
        out
    }

    /// The face these layers hold across the crease at position `k` from the
    /// face at position `f`; none along their edge.
    fn across(&self, k: usize, f: usize) -> Option<usize> {
        self.crease_faces(k).iter().copied().find(|&g| g != f)
    }
}

/// A flat state is one plane, the table, holding every face: its layers are
/// what its gate derived, borrowed.
impl Layers for State {
    fn faces(&self) -> &[Face] {
        &self.parts().faces
    }

    fn vertices(&self) -> &[Point] {
        &self.parts().vertices
    }

    fn creases(&self) -> &[Crease] {
        &self.parts().creases
    }

    fn crease_marks(&self) -> &[CreaseMark] {
        &self.parts().marks
    }

    fn crease_faces(&self, k: usize) -> &[usize] {
        &self.topology().crease_faces[k]
    }

    fn face_creases(&self, f: usize) -> &[usize] {
        &self.topology().face_creases[f]
    }

    fn contains(&self, _: usize) -> bool {
        true
    }

    fn images(&self) -> &[Vec<Point>] {
        &self.geometry().images
    }

    fn boxes(&self) -> &[[f64; 4]] {
        &self.geometry().boxes
    }

    fn isometries(&self) -> &[Isometry] {
        &self.geometry().isometries
    }

    fn vertex_image(&self, v: VertexId) -> Option<Point> {
        self.geometry().vertex_images.get(v.index()).copied()
    }

    fn order(&self) -> &LayerOrder {
        &self.parts().order
    }

    fn face_named(&self, p: Point) -> Result<usize, FoldRefusal> {
        self.face_position_at(p)
            .ok_or(FoldRefusal::WitnessNotInFace { point: p })
    }
}

/// A flat state's layers before its gate: its parts, with the topology and
/// the geometry derived from them, borrowed. A landing's placement runs on
/// them while the landed order is still being built (`super::apply`).
#[derive(Debug, Clone, Copy)]
pub(crate) struct FlatLayers<'a> {
    parts: &'a StateParts,
    topology: &'a Topology,
    geometry: &'a Geometry,
}

impl<'a> FlatLayers<'a> {
    /// `topology` and `geometry` are the ones derived from `parts`.
    pub(crate) fn new(
        parts: &'a StateParts,
        topology: &'a Topology,
        geometry: &'a Geometry,
    ) -> FlatLayers<'a> {
        FlatLayers {
            parts,
            topology,
            geometry,
        }
    }
}

impl Layers for FlatLayers<'_> {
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
        &self.topology.crease_faces[k]
    }

    fn face_creases(&self, f: usize) -> &[usize] {
        &self.topology.face_creases[f]
    }

    fn contains(&self, _: usize) -> bool {
        true
    }

    fn images(&self) -> &[Vec<Point>] {
        &self.geometry.images
    }

    fn boxes(&self) -> &[[f64; 4]] {
        &self.geometry.boxes
    }

    fn isometries(&self) -> &[Isometry] {
        &self.geometry.isometries
    }

    fn vertex_image(&self, v: VertexId) -> Option<Point> {
        self.geometry.vertex_images.get(v.index()).copied()
    }

    fn order(&self) -> &LayerOrder {
        &self.parts.order
    }

    fn face_named(&self, p: Point) -> Result<usize, FoldRefusal> {
        self.face_position_at(p)
            .ok_or(FoldRefusal::WitnessNotInFace { point: p })
    }
}
