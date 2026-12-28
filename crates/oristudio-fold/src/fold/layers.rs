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

#[cfg(test)]
mod tests {
    use oristudio_geometry::Line;

    use super::*;
    use crate::fold::closure::{Analysis, analyse, moving_side, nothing_stays};
    use crate::fold::line::{Axis, Classified, classify_for_selection};
    use crate::fold::section::{cross_section_in, depth_choices_in};
    use crate::fold::{ClosurePolicy, Placement, PlainFold, ResolvedSeed};
    use crate::landmarks::{SegmentKind, landmarks_in, top_visible_in};
    use crate::refusal::{Refused, Side};
    use crate::sheet::Sheet;
    use crate::view::{Direction, StartSide};

    /// Part of a flat state as layers, holding only the faces it is given,
    /// as one plane of a 3D state holds only its own: their images and
    /// their order, a crease to any other face for an edge, and a sheet
    /// point on any other face naming none.
    struct Part<'s> {
        state: &'s State,
        held: Vec<bool>,
        vertex_held: Vec<bool>,
        crease_faces: Vec<Vec<usize>>,
        images: Vec<Vec<Point>>,
        boxes: Vec<[f64; 4]>,
        order: LayerOrder,
    }

    impl<'s> Part<'s> {
        fn new(state: &'s State, faces: &[FaceId]) -> Part<'s> {
            let held: Vec<bool> = state
                .faces()
                .iter()
                .map(|f| faces.contains(&f.id))
                .collect();
            let mut vertex_held = vec![false; state.vertices().len()];
            for (f, face) in state.faces().iter().enumerate() {
                for v in face.ring.iter().filter(|_| held[f]) {
                    vertex_held[v.index()] = true;
                }
            }
            let crease_faces = state
                .topology()
                .crease_faces
                .iter()
                .map(|faces| faces.iter().copied().filter(|&f| held[f]).collect())
                .collect();
            let geometry = state.geometry();
            let images = (0..held.len())
                .map(|f| {
                    if held[f] {
                        geometry.images[f].clone()
                    } else {
                        Vec::new()
                    }
                })
                .collect();
            let boxes = (0..held.len())
                .map(|f| {
                    if held[f] {
                        geometry.boxes[f]
                    } else {
                        convex::bounding_box(&[])
                    }
                })
                .collect();
            let mut order = LayerOrder::new();
            for (pair, lo_above) in state.order().pairs() {
                let (Some(lo_above), Some(f), Some(g)) = (
                    lo_above,
                    state.face_position(pair.lo()),
                    state.face_position(pair.hi()),
                ) else {
                    continue;
                };
                if held[f] && held[g] {
                    let (upper, lower) = if lo_above {
                        (pair.lo(), pair.hi())
                    } else {
                        (pair.hi(), pair.lo())
                    };
                    assert!(order.set_above(upper, lower).is_ok());
                }
            }
            Part {
                state,
                held,
                vertex_held,
                crease_faces,
                images,
                boxes,
                order,
            }
        }
    }

    impl Layers for Part<'_> {
        fn faces(&self) -> &[Face] {
            self.state.faces()
        }

        fn vertices(&self) -> &[Point] {
            self.state.vertices()
        }

        fn creases(&self) -> &[Crease] {
            self.state.creases()
        }

        fn crease_marks(&self) -> &[CreaseMark] {
            self.state.crease_marks()
        }

        fn crease_faces(&self, k: usize) -> &[usize] {
            &self.crease_faces[k]
        }

        fn face_creases(&self, f: usize) -> &[usize] {
            &self.state.topology().face_creases[f]
        }

        fn contains(&self, f: usize) -> bool {
            self.held[f]
        }

        fn images(&self) -> &[Vec<Point>] {
            &self.images
        }

        fn boxes(&self) -> &[[f64; 4]] {
            &self.boxes
        }

        fn isometries(&self) -> &[Isometry] {
            &self.state.geometry().isometries
        }

        fn vertex_image(&self, v: VertexId) -> Option<Point> {
            if self.vertex_held.get(v.index()) == Some(&true) {
                self.state.vertex_image(v)
            } else {
                None
            }
        }

        fn order(&self) -> &LayerOrder {
            &self.order
        }

        fn face_named(&self, p: Point) -> Result<usize, FoldRefusal> {
            self.face_position_at(p)
                .filter(|&f| self.held[f])
                .ok_or(FoldRefusal::WitnessNotInFace { point: p })
        }
    }

    fn x_eq(c: f64) -> Line {
        Line::new([1.0, 0.0], c).unwrap_or_else(|| unreachable!())
    }

    /// The square folded in half along x = 0.5, the right half over the
    /// left: two layers over x ∈ [0, 0.5].
    fn book() -> State {
        let flat = State::flat(Sheet::square(), StartSide::Front).unwrap_or_else(|e| panic!("{e}"));
        let op = PlainFold::new(x_eq(0.5), Side::Positive, Direction::Valley);
        flat.fold(&op).unwrap_or_else(|e| panic!("{e}")).state
    }

    /// The face at a sheet point.
    fn face(s: &State, p: Point) -> FaceId {
        s.face_at(p).unwrap_or_else(|| panic!("no face at {p:?}"))
    }

    /// The book's top layer, the right half, alone.
    fn top_layer(s: &State) -> Part<'_> {
        Part::new(s, &[face(s, [0.75, 0.5])])
    }

    /// `line` moving where x is less than it, as a fold along it classifies
    /// it.
    fn left_of(s: &State, line: &Line) -> Classified {
        classify_for_selection(&s.geometry().vertex_images, Axis::new(line, Side::Negative))
            .unwrap_or_else(|e| panic!("{e}"))
    }

    /// A valley fold's closure, placed on top.
    fn valley<L: Layers>(
        layers: &L,
        classified: Classified,
        seed: &ResolvedSeed,
    ) -> Result<Analysis, Refused> {
        analyse(
            layers,
            classified,
            Direction::Valley,
            seed,
            &Placement::OnTop,
            ClosurePolicy::Include,
        )
    }

    #[test]
    fn a_closure_on_part_of_a_state_moves_only_the_paper_the_part_holds() {
        let s = book();
        let (bottom, top) = (face(&s, [0.25, 0.5]), face(&s, [0.75, 0.5]));
        let at = |id: FaceId| s.face_position(id).unwrap_or_else(|| unreachable!());
        let part = top_layer(&s);
        let line = x_eq(0.25);
        let whole = valley(&s, left_of(&s, &line), &ResolvedSeed::All);
        let whole = whole.unwrap_or_else(|e| panic!("{e}"));
        let mut both = vec![bottom, top];
        both.sort_unstable();
        assert_eq!(whole.moved_faces(&s), both);
        assert_eq!(whole.flaps.len(), 2);
        // The bottom layer has no piece in the part: nothing seeds, joins or
        // flaps it, and it has no stationary vertex there.
        let side = moving_side(&part, &left_of(&s, &line)).unwrap_or_else(|e| panic!("{e}"));
        assert!(side.pieces[at(bottom)].is_none() && side.pieces[at(top)].is_some());
        let own = valley(&part, left_of(&s, &line), &ResolvedSeed::All);
        let own = own.unwrap_or_else(|e| panic!("{e}"));
        assert_eq!(own.moved_faces(&part), vec![top]);
        assert_eq!(own.flaps.len(), 1);
        assert_eq!(own.flaps[0].faces, vec![top]);
        assert!(!own.has_stationary[at(bottom)] && own.has_stationary[at(top)]);
    }

    #[test]
    fn everything_moving_is_the_whole_states_to_refuse() {
        let s = book();
        let part = top_layer(&s);
        // x = 0.75 misses the book, which lies on its moving side whole.
        let line = x_eq(0.75);
        let whole = valley(&s, left_of(&s, &line), &ResolvedSeed::All);
        assert_eq!(
            whole.err().map(|r| r.refusal),
            Some(FoldRefusal::NothingStays)
        );
        // The top layer moves whole, but the bottom one, which the part does
        // not hold, may stay: the part's closure does not refuse.
        let own = valley(&part, left_of(&s, &line), &ResolvedSeed::All);
        let own = own.unwrap_or_else(|e| panic!("{e}"));
        assert_eq!(own.moved_faces(&part), vec![face(&s, [0.75, 0.5])]);
        // The closure over the whole state asks: with the bottom layer
        // staying there is nothing to refuse, with it moving too there is.
        assert!(nothing_stays(&own.moving, &own.has_stationary, &own.flaps).is_none());
        let all = vec![true; own.moving.len()];
        assert_eq!(
            nothing_stays(&all, &own.has_stationary, &own.flaps).map(|r| r.refusal),
            Some(FoldRefusal::NothingStays)
        );
    }

    #[test]
    fn a_seed_on_paper_the_part_does_not_hold_names_nothing() {
        let s = book();
        let part = top_layer(&s);
        let line = x_eq(0.25);
        // The bottom layer's point: a flap of the whole state, none of the
        // part's.
        let theirs = ResolvedSeed::Flaps(vec![[0.1, 0.5]]);
        assert!(valley(&s, left_of(&s, &line), &theirs).is_ok());
        assert_eq!(
            valley(&part, left_of(&s, &line), &theirs)
                .err()
                .map(|r| r.refusal),
            Some(FoldRefusal::WitnessNotInFace { point: [0.1, 0.5] })
        );
        // The top layer's own point over it: (0.9, 0.5) lies at (0.1, 0.5).
        let own = ResolvedSeed::Flaps(vec![[0.9, 0.5]]);
        let own = valley(&part, left_of(&s, &line), &own).unwrap_or_else(|e| panic!("{e}"));
        assert_eq!(own.moved_faces(&part), vec![face(&s, [0.75, 0.5])]);
    }

    #[test]
    fn a_section_and_a_depth_pick_on_part_of_a_state_see_its_layers_alone() {
        let s = book();
        let top = face(&s, [0.75, 0.5]);
        let part = top_layer(&s);
        let line = x_eq(0.25);
        let whole = cross_section_in(&s, s.view(), left_of(&s, &line));
        assert_eq!(whole.map(|c| c.layers), Ok(2));
        let own = cross_section_in(&part, s.view(), left_of(&s, &line));
        let own = own.unwrap_or_else(|e| panic!("{e}"));
        assert_eq!(own.layers, 1);
        assert_eq!(own.rows.len(), 1);
        assert_eq!(own.rows[0].faces, vec![top]);
        // At the top layer's point over (0.1, 0.5): the whole state offers
        // its top layer, then both; the part, its one.
        let at = [0.9, 0.5];
        let valley = Direction::Valley;
        let whole = depth_choices_in(&s, left_of(&s, &line), valley, &Placement::OnTop, at);
        assert_eq!(whole.map(|c| c.len()), Ok(2));
        let own = depth_choices_in(&part, left_of(&s, &line), valley, &Placement::OnTop, at);
        let own = own.unwrap_or_else(|e| panic!("{e}"));
        assert_eq!(own.len(), 1);
        assert_eq!(own[0].moving, vec![top]);
    }

    #[test]
    fn what_is_seen_on_part_of_a_state_is_its_own_paper() {
        let s = book();
        let (bottom, top) = (face(&s, [0.25, 0.5]), face(&s, [0.75, 0.5]));
        let part = top_layer(&s);
        // Turned over, the whole state shows its bottom layer; the part has
        // only its own to show.
        let turned = s.view().turned_over();
        let seen = |p: Option<(FaceId, Point)>| p.map(|(id, _)| id);
        assert_eq!(seen(top_visible_in(&s, turned, [0.25, 0.5])), Some(bottom));
        assert_eq!(seen(top_visible_in(&part, turned, [0.25, 0.5])), Some(top));
        // Its landmarks are its own: three raw edges and the bend along its
        // edge, every one in view, and its four corners.
        assert_eq!(landmarks_in(&s, s.view(), &[]).segments.len(), 7);
        let own = landmarks_in(&part, s.view(), &[]);
        assert_eq!(own.segments.len(), 4);
        let right = |p: Point| p[0] >= 0.5 - 1e-12;
        assert!(
            own.segments
                .iter()
                .all(|seg| right(seg.sheet.a) && right(seg.sheet.b))
        );
        let bends = own
            .segments
            .iter()
            .filter(|seg| seg.kind == SegmentKind::Bend);
        assert_eq!(bends.count(), 1);
        assert!(
            own.segments
                .iter()
                .all(|seg| seg.visible == vec![[0.0, 1.0]])
        );
        assert_eq!(own.points.len(), 4);
        assert!(
            own.points
                .iter()
                .flat_map(|p| &p.sources)
                .all(|source| right(source.sheet) && source.visible)
        );
    }
}
