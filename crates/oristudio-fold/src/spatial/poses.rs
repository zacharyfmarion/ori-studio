//! A state's poses (`implementation-plans/fold-3d-repeat.md`, §1 "The data",
//! R2): what a comparison of two states reads, for flat and 3D states alike,
//! in one shape. Repeat reads it to test a mirror and to check the steps it
//! mirrored.
//!
//! - **Per face:** its id, its ring, its pose (its sheet, at z = 0, into the
//!   model frame), its plane, and its isometry into that plane's 2D frame.
//! - **Per plane:** its frame in the model frame. The table's is exactly
//!   [`PlaneFrame::TABLE`]; any other plane's is Edit's frame for it, chosen
//!   per state (see "What holds for one state only").
//! - **The order as sides:** every pair of faces lying in one plane and
//!   overlapping, with whether its `lo` lies on its `hi`'s front side
//!   ([`SideOrder`]). A side belongs to the paper, so it needs no up.
//! - **Every crease:** its ends, its kind, its front-relative letter, the step
//!   that made it, and its signed angle in Edit's 1e-7° unit
//!   ([`signed_units`]).
//! - **The rest:** the crease marks, the root, the view and its transform,
//!   and the sheet's points and outline.
//!
//! Faces are named by id, as the engine's own reports name them; `faces` is
//! in id order, so a face's position there follows its id.
//!
//! # Why not the scene
//!
//! A 3D state's scene is the 3D view's picture: Edit's render model in the
//! kernel's frame, y down. A pose would have to be fitted from the drawing,
//! the order read through each plane's up, which is Edit's choice, and the
//! scene can fail (`SceneError`). A flat state's scene shows its faces only
//! through the view. Here every number is one the state already holds, read
//! in Fold's model frame: nothing is fitted, averaged or read back from the
//! kernel's frame, the order is sides, which need no up, and no cell is
//! built, so the query cannot fail.
//!
//! # What holds for one state only
//!
//! Every plane but the table keeps the scene's choices; what this query
//! removes is reading the order through them. Such a plane is read in Edit's
//! frame for it, chosen per state (`oristudio-cp/src/folding3d/planes.rs`):
//! its up is the placed normal of its lowest-indexed member face in Edit's
//! numbering, its origin is that face's centroid, and its axes are Edit's
//! tangent frame for that up in Edit's placement of the state. So between
//! two states a face that did not move can find its plane in another frame,
//! and its `in_plane` changes with it: the axes can turn about the same up
//! even when no paper in that plane moved, and the origin move and the up
//! flip when some of it did. Plane indices follow Edit's partition, numbered
//! in the order of Edit's faces, so an index names a plane in one state only,
//! the table's included: find the table by its frame, exactly
//! [`PlaneFrame::TABLE`] ([`PlaneFrame::is_table`]), never by its index.
//!
//! So two states are compared through `pose` and `sides` (and the creases),
//! never through `plane`, `planes` or `in_plane`: those read one state's own
//! planes, such as an analysis's line or an axiom root in the plane it was
//! made in.
//!
//! # How each kind of state fills it
//!
//! | | Flat [`State`] | 3D [`SpatialState`] |
//! |---|---|---|
//! | pose | [`Pose::embed`] of its isometry, every entry copied | Edit's placement, anchored at the root ([`SpatialState::poses`]) |
//! | plane, in-plane | the table, plane 0; the isometry itself | its plane; Fold's walk there ([`PlaneView::isometry`]) |
//! | planes | `[PlaneFrame::TABLE]` | each plane view's frame ([`PlaneView::frame`]): the table's `TABLE`, any other Edit's for this state |
//! | sides | [`SideOrder::from_above`] of its order, as a 3D fold of it reads it ([`SpatialParts::from_state`](super::SpatialParts::from_state)) | the stored order |
//! | units | 0, or ±180° for a folded crease | [`signed_units`] with the state's open angles |
//!
//! # Exactness
//!
//! - Ids, sides and units are integers, exact.
//! - A flat state's poses and in-plane isometries are its own walk's
//!   numbers, copied: [`Pose::restrict`] gives each isometry back bit for
//!   bit.
//! - A 3D state's root pose is the stored one, exact. On the table, the
//!   paper joined to the root through creases at 0° or 180° has Fold's walk
//!   from the root's isometry as its in-plane isometries, never Edit's
//!   placement: for a state with no open crease that is all of it, and they
//!   are the flat state's own, bit for bit (`plane.rs`). A patch the walk
//!   does not reach from the root, on the table or in another plane, starts
//!   from Edit's placement of its first face read in the plane. Every pose
//!   but the root's is Edit's placement, whose rounding grows with a face's
//!   path from the root; the gate holds every in-plane image within
//!   [`TOL`](crate::numerics::TOL) of it.

use std::collections::BTreeMap;

use serde::Serialize;

use crate::crease_marks::CreaseMark;
use crate::isometry::Isometry;
use crate::pattern::{Crease, EdgeId, FaceId, Letter, VertexId};
use crate::reversal::StateRef;
use crate::scene::{SceneEdgeKind, ScenePoint};
use crate::state::State;
use crate::view::HomeView;

use super::SpatialState;
use super::angle::{FoldAngle, signed_units};
use super::plane::PlaneView;
use super::pose::{PlaneFrame, Pose};
use super::sides::SideOrder;

type Point = [f64; 2];

/// What a comparison of states reads (see the module docs).
#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct StatePoses {
    /// How many operations led here.
    pub step: u32,
    /// The sheet's outline, counter-clockwise, in sheet coordinates.
    pub outline: Vec<Point>,
    /// Sheet coordinates of every crease-pattern vertex, by vertex id.
    pub sheet_points: Vec<ScenePoint>,
    /// Every face, in id order.
    pub faces: Vec<FacePose>,
    /// Each plane's frame, by an index that holds for this state only: the
    /// table's exactly [`PlaneFrame::TABLE`] (find it by that, never by its
    /// index), any other plane's Edit's frame for it in this state (module
    /// docs). A flat state's one plane is the table.
    pub planes: Vec<PlaneFrame>,
    /// Every pair of faces lying in one plane and overlapping, packed as
    /// `lo, hi, side`: the two faces' ids, `lo` the smaller, and 1 when `lo`
    /// lies on `hi`'s front side, else 0. Ascending by pair.
    pub sides: Vec<u32>,
    /// Every crease, in id order.
    pub creases: Vec<CreasePose>,
    /// The crease marks, in the state's order.
    pub marks: Vec<MarkPose>,
    /// The face every fold keeps still, whose pose the others are placed
    /// from.
    pub root: FaceId,
    /// The home camera: the view, and a 3D state's tilt when it has one, as
    /// the scene's `view`.
    pub view: HomeView,
    /// Model frame to display, as the scene's `view_transform`: the view's
    /// alone.
    pub view_transform: Isometry,
}

/// One face's place.
#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct FacePose {
    pub id: FaceId,
    /// Its vertices, counter-clockwise on the sheet: indices into
    /// `sheet_points`.
    pub ring: Vec<VertexId>,
    /// Its sheet, at z = 0, into the model frame. Its front looks along the
    /// rotation's third column.
    pub pose: Pose,
    /// The plane it lies in: an index into this state's `planes`, never
    /// compared with another state's.
    pub plane: usize,
    /// Its sheet into that plane's 2D frame: a plane point `[x, y]` lies at
    /// `origin + x·u + y·v`. Front up (determinant +1) where its front looks
    /// along the plane's up. Off the table it is read in this state's frame
    /// for the plane, so it can change between two states in which the face
    /// did not move: compare `pose` instead.
    pub in_plane: Isometry,
}

/// One crease-pattern edge: the scene's crease, with its angle.
#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct CreasePose {
    pub id: EdgeId,
    /// Its ends: indices into `sheet_points`.
    pub vertices: [VertexId; 2],
    /// Its ends, in sheet coordinates.
    pub from: ScenePoint,
    pub to: ScenePoint,
    pub kind: SceneEdgeKind,
    /// Front-relative: the letter a folded crease has, or the one an
    /// unfolded crease remembers; none for the border.
    pub letter: Option<Letter>,
    /// Its signed angle in 1e-7°, valley positive: ±1,800,000,000 folded
    /// flat, the open angle when it stands open, 0 unfolded; none for the
    /// border.
    pub units: Option<i64>,
    /// The step that made it; 0 for the sheet's border.
    pub made_at: u32,
}

/// A crease mark: a partial crease, beside the faces.
#[derive(Debug, Clone, Copy, PartialEq, Serialize)]
pub struct MarkPose {
    /// Its ends, in sheet coordinates.
    pub from: ScenePoint,
    pub to: ScenePoint,
    /// Front-relative, as stored.
    pub letter: Letter,
    /// The step that made it.
    pub made_at: u32,
}

/// The state's poses (see the module docs).
pub fn poses(state: StateRef<'_>) -> StatePoses {
    let placed = match state {
        StateRef::Flat(state) => flat(state),
        StateRef::Spatial(state) => spatial(state),
    };
    let flat_paper = BTreeMap::new();
    let open = placed.open.unwrap_or(&flat_paper);
    let vertices = state.vertices();
    StatePoses {
        step: state.step(),
        outline: state.sheet().outline().to_vec(),
        sheet_points: vertices.iter().map(|&p| p.into()).collect(),
        faces: placed.faces,
        planes: placed.planes,
        sides: placed.sides,
        creases: state
            .creases()
            .iter()
            .map(|crease| crease_pose(vertices, crease, open))
            .collect(),
        marks: state.crease_marks().iter().map(mark_pose).collect(),
        root: placed.root,
        view: placed.view,
        view_transform: placed.view.view().transform(),
    }
}

/// What each kind of state reads its own way (the module docs' table).
struct Placed<'a> {
    faces: Vec<FacePose>,
    planes: Vec<PlaneFrame>,
    sides: Vec<u32>,
    /// The open creases' magnitudes; none for flat paper, which has none.
    open: Option<&'a BTreeMap<EdgeId, FoldAngle>>,
    view: HomeView,
    root: FaceId,
}

/// A flat state: one plane, the table, and each face's isometry as its pose.
fn flat(state: &State) -> Placed<'_> {
    let faces = state
        .faces()
        .iter()
        .zip(&state.geometry().isometries)
        .map(|(face, isometry)| FacePose {
            id: face.id,
            ring: face.ring.clone(),
            pose: Pose::embed(isometry),
            plane: 0,
            in_plane: *isometry,
        })
        .collect();
    let sides = SideOrder::from_above(state.order(), |id| state.front_up(id));
    Placed {
        faces,
        planes: vec![PlaneFrame::TABLE],
        sides: packed(&sides),
        open: None,
        view: state.view().into(),
        root: state.root(),
    }
}

/// A 3D state: its poses, its planes and its order, as the gate holds them.
fn spatial(state: &SpatialState) -> Placed<'_> {
    let parts = state.parts();
    let planes = state.planes();
    let faces = parts
        .faces
        .iter()
        .zip(state.poses())
        .zip(state.plane_of())
        .enumerate()
        .filter_map(|(position, ((face, &pose), &plane))| {
            // Edit's partition makes every face a member of its plane's view
            // (`Admitted::new`), so its isometry there is always held.
            let in_plane = planes.get(plane)?.isometry(position)?;
            Some(FacePose {
                id: face.id,
                ring: face.ring.clone(),
                pose,
                plane,
                in_plane,
            })
        })
        .collect();
    Placed {
        faces,
        planes: planes.iter().map(PlaneView::frame).collect(),
        sides: packed(&parts.order),
        open: Some(&parts.open),
        view: parts.home_view(),
        root: parts.root,
    }
}

/// The order's pairs as `lo, hi, side` triples, ascending.
fn packed(sides: &SideOrder) -> Vec<u32> {
    sides
        .pairs()
        .flat_map(|(pair, lo_on_hi_front)| [pair.lo().0, pair.hi().0, u32::from(lo_on_hi_front)])
        .collect()
}

fn crease_pose(
    vertices: &[Point],
    crease: &Crease,
    open: &BTreeMap<EdgeId, FoldAngle>,
) -> CreasePose {
    let [from, to] = crease
        .vertices
        .map(|v| ScenePoint::from(vertices[v.index()]));
    CreasePose {
        id: crease.id,
        vertices: crease.vertices,
        from,
        to,
        kind: crease.kind.into(),
        letter: crease.kind.letter(),
        units: signed_units(crease, open),
        made_at: crease.made_at,
    }
}

fn mark_pose(mark: &CreaseMark) -> MarkPose {
    MarkPose {
        from: mark.a.into(),
        to: mark.b.into(),
        letter: mark.letter,
        made_at: mark.made_at,
    }
}

#[cfg(test)]
mod tests {
    use oristudio_geometry::Line;

    use super::*;
    use crate::crease_marks::Extent;
    use crate::fold::PlainFold;
    use crate::pattern::CreaseKind;
    use crate::refusal::Side;
    use crate::sheet::Sheet;
    use crate::spatial::pose::distance;
    use crate::spatial::{FoldParent, Normalised, SpatialFold, SpatialParts, Turn};
    use crate::view::{Direction, StartSide};

    /// 180° and 90°, in units.
    const FULL: i64 = 1_800_000_000;
    const RIGHT: i64 = 900_000_000;

    fn line(normal: Point, offset: f64) -> Line {
        Line::new(normal, offset).unwrap_or_else(|| unreachable!())
    }

    fn x_eq(c: f64) -> Line {
        line([1.0, 0.0], c)
    }

    fn y_eq(c: f64) -> Line {
        line([0.0, 1.0], c)
    }

    fn square() -> State {
        State::flat(Sheet::square(), StartSide::Front).unwrap_or_else(|e| panic!("{e}"))
    }

    fn folded(state: &State, line: Line, side: Side, direction: Direction) -> State {
        state
            .fold(&PlainFold::new(line, side, direction))
            .unwrap_or_else(|e| panic!("{e}"))
            .state
    }

    fn precreased(state: &State, line: Line, side: Side) -> State {
        state
            .precrease(&PlainFold::new(line, side, Direction::Valley))
            .unwrap_or_else(|e| panic!("{e}"))
            .state
    }

    /// Every layer of the flat `parent` on `side` of the model-frame `line`
    /// turned 90°, a valley on the front of the face at `on`: a 3D state.
    fn raised(parent: &State, on: Point, line: Line, side: Side) -> SpatialState {
        let right = Turn::from_degrees(90.0).unwrap_or_else(|| unreachable!());
        let op = SpatialFold::new(on, line, side, Letter::Valley, right);
        match FoldParent::Flat(parent)
            .fold(&op)
            .unwrap_or_else(|e| panic!("{e}"))
            .state
        {
            Normalised::Spatial(state) => state,
            Normalised::Flat { .. } => panic!("the raise landed flat"),
        }
    }

    /// The book, creased across, its top half standing at 90° along that
    /// crease: four faces, two on the table and two standing, no face split.
    fn raised_book() -> (State, SpatialState) {
        let book = folded(&square(), x_eq(0.5), Side::Positive, Direction::Valley);
        let parent = precreased(&book, y_eq(0.5), Side::Positive);
        let state = raised(&parent, [0.25, 0.75], y_eq(0.5), Side::Positive);
        (parent, state)
    }

    /// The book folded in half again, four layers, creased along x = 0.25,
    /// the left quarter of every layer standing at 90° along that crease:
    /// eight faces, no face split. The four on the table are joined to the
    /// root through the book's crease and the mountain's, folded flat there.
    fn raised_stack() -> (State, SpatialState) {
        let book = folded(&square(), x_eq(0.5), Side::Positive, Direction::Valley);
        let across = folded(&book, y_eq(0.5), Side::Positive, Direction::Mountain);
        let parent = precreased(&across, x_eq(0.25), Side::Negative);
        let state = raised(&parent, [0.4, 0.25], x_eq(0.25), Side::Negative);
        (parent, state)
    }

    /// Every entry's bits, so that −0.0 and 0.0 differ: equal bits are a
    /// copied number.
    fn pose_bits(pose: &Pose) -> Vec<u64> {
        pose.r
            .iter()
            .flatten()
            .chain(&pose.t)
            .map(|x| x.to_bits())
            .collect()
    }

    fn isometry_bits(isometry: &Isometry) -> [u64; 6] {
        isometry.0.map(f64::to_bits)
    }

    fn frame_bits(frame: &PlaneFrame) -> Vec<u64> {
        [frame.origin, frame.u, frame.v, frame.up]
            .iter()
            .flatten()
            .map(|x| x.to_bits())
            .collect()
    }

    /// The packed sides as `(lo, hi, lo on hi's front)`.
    fn unpacked(sides: &[u32]) -> Vec<(FaceId, FaceId, bool)> {
        assert_eq!(sides.len() % 3, 0, "{sides:?}");
        sides
            .chunks_exact(3)
            .map(|triple| {
                assert!(triple[2] <= 1, "{triple:?}");
                (FaceId(triple[0]), FaceId(triple[1]), triple[2] == 1)
            })
            .collect()
    }

    /// The crease whose sheet segment's middle is `middle`.
    fn crease_at(read: &StatePoses, middle: Point) -> &CreasePose {
        read.creases
            .iter()
            .find(|crease| {
                let (a, b): (Point, Point) = (crease.from.into(), crease.to.into());
                ((a[0] + b[0]) / 2.0 - middle[0]).hypot((a[1] + b[1]) / 2.0 - middle[1]) < 1e-9
            })
            .unwrap_or_else(|| panic!("no crease through {middle:?}"))
    }

    /// Flat states with something in every field: the sheet; a pinch (a
    /// crease mark); the book fold; a mountain across it and a quarter
    /// valley, stacks of four with faces both ways up and creases of both
    /// letters; a precrease along the diagonal (unfolded creases); and that
    /// turned over and rotated (a view).
    fn flat_states() -> Vec<(&'static str, State)> {
        let sheet = square();
        let pinch = Extent::Pinch {
            at: [0.0, 0.75],
            length: 1.0 / 16.0,
        };
        let pinched = sheet
            .precrease_extent(
                &PlainFold::new(y_eq(0.75), Side::Negative, Direction::Valley),
                &pinch,
            )
            .unwrap_or_else(|e| panic!("{e}"))
            .state;
        let book = folded(&pinched, x_eq(0.5), Side::Positive, Direction::Valley);
        let across = folded(&book, y_eq(0.5), Side::Positive, Direction::Mountain);
        let quarter = folded(&across, x_eq(0.25), Side::Negative, Direction::Valley);
        let diagonal = Line::from_points([0.0, 0.0], [1.0, 1.0]).unwrap_or_else(|| unreachable!());
        let creased = precreased(&quarter, diagonal, Side::Negative);
        let seen = creased.turn_over().rotate(0.3);
        vec![
            ("the sheet", sheet),
            ("a pinch", pinched),
            ("the book", book),
            ("a mountain across the book", across),
            ("a quarter valley", quarter),
            ("the diagonal precreased", creased),
            ("turned over and rotated", seen),
        ]
    }

    /// A flat state's poses are its own isometries embedded, every entry
    /// copied, in one plane, the table, whose frame is the model frame's; the
    /// rest is the state's as it stores it.
    #[test]
    fn a_flat_states_poses_are_its_isometries_embedded_bit_for_bit() {
        let (mut marked, mut turned) = (false, false);
        for (case, state) in flat_states() {
            let read = poses(StateRef::Flat(&state));
            assert_eq!(read.planes.len(), 1, "{case}");
            assert_eq!(
                frame_bits(&read.planes[0]),
                frame_bits(&PlaneFrame::TABLE),
                "{case}"
            );
            assert_eq!(read.faces.len(), state.faces().len(), "{case}");
            for (placed, face) in read.faces.iter().zip(state.faces()) {
                let isometry = state.isometry(face.id).unwrap_or_else(|| unreachable!());
                assert_eq!(
                    (placed.id, &placed.ring, placed.plane),
                    (face.id, &face.ring, 0),
                    "{case}"
                );
                assert_eq!(
                    isometry_bits(&placed.in_plane),
                    isometry_bits(&isometry),
                    "{case}: face {}",
                    face.id
                );
                assert_eq!(
                    pose_bits(&placed.pose),
                    pose_bits(&Pose::embed(&isometry)),
                    "{case}: face {}",
                    face.id
                );
                // Read back on the table, it is the isometry it was.
                assert_eq!(
                    placed.pose.restrict().map(|t| isometry_bits(&t)),
                    Some(isometry_bits(&isometry)),
                    "{case}: face {}",
                    face.id
                );
            }
            assert_eq!(read.root, state.root(), "{case}");
            assert_eq!(
                (read.step, read.view),
                (state.step(), HomeView::from(state.view())),
                "{case}"
            );
            assert_eq!(
                isometry_bits(&read.view_transform),
                isometry_bits(&state.view().transform()),
                "{case}"
            );
            assert_eq!(read.outline, state.sheet().outline(), "{case}");
            let sheet_points: Vec<Point> = read.sheet_points.iter().map(|&p| p.into()).collect();
            assert_eq!(sheet_points, state.vertices(), "{case}");
            let marks: Vec<(Point, Point, Letter, u32)> = read
                .marks
                .iter()
                .map(|m| (m.from.into(), m.to.into(), m.letter, m.made_at))
                .collect();
            let stored: Vec<(Point, Point, Letter, u32)> = state
                .crease_marks()
                .iter()
                .map(|m| (m.a, m.b, m.letter, m.made_at))
                .collect();
            assert_eq!(marks, stored, "{case}");
            marked |= !marks.is_empty();
            turned |= read.view.flipped && read.view.rotation != 0.0;
        }
        assert!(marked && turned, "a mark and a turned view are read");
    }

    /// A flat state's sides are its order read as sides, which is what a 3D
    /// fold of it starts from: `lo` lies on `hi`'s front side when it lies
    /// above `hi` and `hi` shows its front at +z, or below it and `hi` shows
    /// its back. One triple per overlapping pair, ascending.
    #[test]
    fn a_flat_states_sides_are_its_order_read_as_sides() {
        let mut seen = [false; 2];
        for (case, state) in flat_states() {
            let read = poses(StateRef::Flat(&state));
            let sides = SideOrder::from_above(state.order(), |id| state.front_up(id));
            assert_eq!(sides, SpatialParts::from_state(&state).order, "{case}");
            let triples = unpacked(&read.sides);
            let pairs: Vec<(FaceId, FaceId, bool)> = sides
                .pairs()
                .map(|(pair, side)| (pair.lo(), pair.hi(), side))
                .collect();
            assert_eq!(triples, pairs, "{case}");
            assert_eq!(triples.len(), state.order().len(), "{case}");
            for &(lo, hi, on_front) in &triples {
                assert!(lo < hi, "{case}");
                let above = state
                    .above(lo, hi)
                    .unwrap_or_else(|| panic!("{case}: {lo} and {hi} do not overlap"));
                let hi_up = state.front_up(hi).unwrap_or_else(|| unreachable!());
                assert_eq!(on_front, above == hi_up, "{case}: {lo} and {hi}");
                seen[usize::from(on_front)] = true;
            }
        }
        assert_eq!(seen, [true, true], "both sides are read");
    }

    /// Every crease of a flat state, with its angle: ±180° folded (valley
    /// positive, front-relative), 0 unfolded, none for the border.
    #[test]
    fn a_flat_states_creases_are_folded_flat_or_unfolded() {
        // Border, unfolded, valley and mountain.
        let mut kinds = [false; 4];
        for (case, state) in flat_states() {
            let read = poses(StateRef::Flat(&state));
            assert_eq!(read.creases.len(), state.creases().len(), "{case}");
            for (pose, crease) in read.creases.iter().zip(state.creases()) {
                let ends = crease.vertices.map(|v| state.vertices()[v.index()]);
                let (from, to): (Point, Point) = (pose.from.into(), pose.to.into());
                assert_eq!(
                    (pose.id, pose.vertices, [from, to], pose.made_at),
                    (crease.id, crease.vertices, ends, crease.made_at),
                    "{case}"
                );
                assert_eq!(
                    (pose.kind, pose.letter),
                    (SceneEdgeKind::from(crease.kind), crease.kind.letter()),
                    "{case}"
                );
                let (kind, units) = match crease.kind {
                    CreaseKind::Border => (0, None),
                    CreaseKind::Flat(_) => (1, Some(0)),
                    CreaseKind::Folded(Letter::Valley) => (2, Some(FULL)),
                    CreaseKind::Folded(Letter::Mountain) => (3, Some(-FULL)),
                };
                assert_eq!(pose.units, units, "{case}: crease {}", crease.id);
                kinds[kind] = true;
            }
        }
        assert_eq!(kinds, [true; 4], "every kind of crease is read");
    }

    /// A flat state read in 3D (no crease open) answers what the flat state
    /// answers: one plane, the table, and each face's isometry there bit for
    /// bit, since Fold's walk from the root's isometry is the flat state's
    /// own; the same sides, creases and marks. Its root's pose is the flat
    /// one exactly; every other pose is Edit's placement of the face, to
    /// rounding.
    #[test]
    fn a_flat_state_read_in_3d_answers_as_the_flat_state() {
        for (case, state) in flat_states() {
            let flat = poses(StateRef::Flat(&state));
            let in_3d = SpatialState::make(SpatialParts::from_state(&state))
                .unwrap_or_else(|e| panic!("{case}: {e}"));
            let read = poses(StateRef::Spatial(&in_3d));
            assert_eq!(read.planes.len(), 1, "{case}");
            assert_eq!(
                frame_bits(&read.planes[0]),
                frame_bits(&PlaneFrame::TABLE),
                "{case}"
            );
            assert_eq!(read.faces.len(), flat.faces.len(), "{case}");
            for (a, b) in read.faces.iter().zip(&flat.faces) {
                assert_eq!((a.id, &a.ring, a.plane), (b.id, &b.ring, b.plane), "{case}");
                assert_eq!(
                    isometry_bits(&a.in_plane),
                    isometry_bits(&b.in_plane),
                    "{case}: face {}",
                    a.id
                );
                let corners = a.ring.iter().map(|v| state.vertices()[v.index()]);
                let off = a.pose.distance_on(&b.pose, corners);
                assert!(off < 1e-12, "{case}: face {} lies {off} off", a.id);
                if a.id == read.root {
                    assert_eq!(pose_bits(&a.pose), pose_bits(&b.pose), "{case}: the root");
                }
            }
            assert_eq!(read.sides, flat.sides, "{case}");
            assert_eq!(read.creases, flat.creases, "{case}");
            assert_eq!(read.marks, flat.marks, "{case}");
            assert_eq!(
                (read.root, read.step, read.view),
                (flat.root, flat.step, flat.view),
                "{case}"
            );
        }
    }

    /// The paper that stayed keeps its parent's numbers. The root's pose is
    /// the stored one, its parent's isometry embedded, bit for bit; the table
    /// is exactly `PlaneFrame::TABLE`, and each face on it, joined to the
    /// root through creases folded flat, keeps its parent's isometry there,
    /// bit for bit: Fold's walk, not Edit's placement (which differs in the
    /// last bit for the stack's). A standing face's isometry reads its pose
    /// in its plane's frame.
    #[test]
    fn a_raised_states_root_and_table_are_exact() {
        for (case, (parent, state), faces) in [
            ("the book raised", raised_book(), 4),
            ("the stack raised", raised_stack(), 8),
        ] {
            let read = poses(StateRef::Spatial(&state));
            let parts = state.parts();
            assert_eq!((read.faces.len(), read.planes.len()), (faces, 2), "{case}");
            let table = state
                .table()
                .unwrap_or_else(|| panic!("{case}: no paper on the table"));
            assert_eq!(
                frame_bits(&read.planes[table]),
                frame_bits(&PlaneFrame::TABLE),
                "{case}"
            );
            assert!(!read.planes[1 - table].is_table(), "{case}");

            assert_eq!(read.root, parts.root, "{case}");
            let root = read
                .faces
                .iter()
                .find(|face| face.id == read.root)
                .unwrap_or_else(|| panic!("{case}: the root is no face"));
            assert_eq!(root.plane, table, "{case}");
            assert_eq!(pose_bits(&root.pose), pose_bits(&parts.root_pose), "{case}");
            let held = parent.isometry(read.root).unwrap_or_else(|| unreachable!());
            assert_eq!(
                pose_bits(&root.pose),
                pose_bits(&Pose::embed(&held)),
                "{case}"
            );

            let mut on_table = 0;
            for face in &read.faces {
                let frame = read.planes[face.plane];
                for v in &face.ring {
                    let p = parts.vertices[v.index()];
                    let off = distance(frame.to_3d(face.in_plane.apply(p)), face.pose.apply2(p));
                    assert!(off < 1e-12, "{case}: face {} lies {off} off", face.id);
                }
                if face.plane == table {
                    on_table += 1;
                    let isometry = parent
                        .isometry(face.id)
                        .unwrap_or_else(|| panic!("{case}: face {} is new", face.id));
                    assert_eq!(
                        isometry_bits(&face.in_plane),
                        isometry_bits(&isometry),
                        "{case}: face {}",
                        face.id
                    );
                }
            }
            assert_eq!(on_table, faces / 2, "{case}");
        }
    }

    /// Raising paper turns it and changes no side: the raised state's sides
    /// are the ones it stores, its parent's pair for pair, each pair in one
    /// plane.
    #[test]
    fn raising_paper_changes_no_side() {
        for (case, (parent, state), pairs) in [
            ("the book raised", raised_book(), 2),
            ("the stack raised", raised_stack(), 12),
        ] {
            let read = poses(StateRef::Spatial(&state));
            let triples = unpacked(&read.sides);
            let stored: Vec<(FaceId, FaceId, bool)> = state
                .parts()
                .order
                .pairs()
                .map(|(pair, side)| (pair.lo(), pair.hi(), side))
                .collect();
            assert_eq!(triples, stored, "{case}");
            assert_eq!(triples.len(), pairs, "{case}");
            assert_eq!(read.sides, poses(StateRef::Flat(&parent)).sides, "{case}");
            let plane = |id: FaceId| {
                read.faces
                    .iter()
                    .find(|face| face.id == id)
                    .map(|face| face.plane)
            };
            for (lo, hi, _) in triples {
                assert_eq!(plane(lo), plane(hi), "{case}: {lo} and {hi}");
            }
        }
    }

    /// A 3D state's creases carry their angles, valley positive on each
    /// crease's own front: the book's crease still folded flat (±180°), the
    /// crease the paper stands on open (±90°, a valley on the bottom layer
    /// and a mountain on the turned-over top one), a precrease the raise left
    /// unfolded (0), and the border none.
    #[test]
    fn a_3d_states_creases_carry_their_angles() {
        let (_, book) = raised_book();
        let read = poses(StateRef::Spatial(&book));
        for (middle, units) in [
            ([0.5, 0.25], FULL),
            ([0.5, 0.75], FULL),
            ([0.25, 0.5], RIGHT),
            ([0.75, 0.5], -RIGHT),
        ] {
            assert_eq!(crease_at(&read, middle).units, Some(units), "{middle:?}");
        }

        let creased = precreased(&square(), y_eq(0.5), Side::Positive);
        let half = raised(&creased, [0.75, 0.25], x_eq(0.5), Side::Positive);
        let read = poses(StateRef::Spatial(&half));
        for (middle, units) in [
            ([0.25, 0.5], 0),
            ([0.75, 0.5], 0),
            ([0.5, 0.25], RIGHT),
            ([0.5, 0.75], RIGHT),
        ] {
            assert_eq!(crease_at(&read, middle).units, Some(units), "{middle:?}");
        }
        assert_eq!(crease_at(&read, [0.0, 0.25]).units, None, "the border");

        // Every crease of both is its signed angle, the open ones included.
        for state in [&book, &half] {
            let parts = state.parts();
            let read = poses(StateRef::Spatial(state));
            assert_eq!(read.creases.len(), parts.creases.len());
            for (pose, crease) in read.creases.iter().zip(&parts.creases) {
                assert_eq!(pose.units, signed_units(crease, &parts.open));
                assert_eq!(
                    (pose.id, pose.kind, pose.letter),
                    (
                        crease.id,
                        SceneEdgeKind::from(crease.kind),
                        crease.kind.letter()
                    )
                );
            }
        }
    }
}
