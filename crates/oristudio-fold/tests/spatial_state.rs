//! The 3D state (`implementation-plans/fold-3d-folds.md`, "State model",
//! "Validity" and D5), built from small crease patterns with angles: every
//! validity rule with a state it refuses and one it admits, the gate's
//! spelling of flat creases, Edit's frame and the root's anchoring, and the
//! return to flat with the re-base.
//!
//! Every state the gate makes is checked against the thick-layer oracle
//! (`thick`), the one judge that is not Edit, and so is every state the gate
//! places and then refuses for how its paper lies. The other refusals leave
//! the oracle nothing to judge: those made before the gate hands out a
//! placement (validity 1 to 4, inside `Admitted::new`), and those of the
//! record itself (an order naming a face that is not there, a pair across
//! planes, a pair of faces that do not overlap), which say nothing about
//! where the paper is. Every state the gate makes has its scene's payload
//! built and checked too (`payload`).

#![cfg(feature = "kernel")]

mod payload;
mod support;
mod thick;

use std::collections::{BTreeMap, BTreeSet};

use oristudio_cp::folding3d::{
    Fold3dTolerances, admit, admit_with, census_placement, folded_line_index, order_segments,
};
use oristudio_fold::isometry::Isometry;
use oristudio_fold::kernel::gate_segments;
use oristudio_fold::spatial::{PlaneFrame, Pose, Vec3};
use oristudio_fold::{
    Admitted, CreaseKind, Direction, FaceId, FoldAngle, FoldRefusal, Letter, Normalised, Sheet,
    SideOrder, SpatialParts, SpatialRefusal, SpatialState, StartSide, State, UpSide, Upward,
    fold_cp_to_model,
};
use oristudio_geometry::Line;
use oristudio_layer_order::{FacePair, Violation};
use support::*;
use thick::{cross, dot};

use Direction::Valley;
use Letter::{Mountain, Valley as V};

// ---------------------------------------------------------------------------
// Building states
// ---------------------------------------------------------------------------

fn square() -> State {
    State::flat(Sheet::square(), StartSide::Front).unwrap_or_else(|e| panic!("{e}"))
}

/// The square precreased along `x = c` for each `xs`, then `y = c` for each
/// `ys`: flat, every crease remembering a valley.
fn creased(xs: &[f64], ys: &[f64]) -> State {
    let mut state = square();
    for &c in xs {
        state = precrease(&state, &all(x_eq(c), [1.0, 0.5], Valley)).state;
    }
    for &c in ys {
        state = precrease(&state, &all(y_eq(c), [0.5, 1.0], Valley)).state;
    }
    state
}

/// How a test's crease pattern is drawn: as written, or mirrored through
/// x = y, which turns every crease along y into one along x. Edit's frame
/// S = diag(1, −1, 1) changes nothing of a turn about y and reverses one
/// about x, so the mirror is where reading Edit through S can go wrong. A
/// mirror image of paper is paper: a state and its mirror image get the same
/// verdict.
#[derive(Debug, Clone, Copy, PartialEq)]
enum Drawn {
    AsWritten,
    Mirrored,
}

impl Drawn {
    const BOTH: [Drawn; 2] = [Drawn::AsWritten, Drawn::Mirrored];

    /// A sheet point, as drawn.
    fn at(self, p: Point) -> Point {
        match self {
            Drawn::AsWritten => p,
            Drawn::Mirrored => [p[1], p[0]],
        }
    }

    /// A model-frame point, as drawn: the mirror keeps z.
    fn image(self, x: Vec3) -> Vec3 {
        match self {
            Drawn::AsWritten => x,
            Drawn::Mirrored => [x[1], x[0], x[2]],
        }
    }

    /// The line x = `c`, as drawn.
    fn line(self, c: f64) -> Line {
        match self {
            Drawn::AsWritten => x_eq(c),
            Drawn::Mirrored => y_eq(c),
        }
    }

    /// The square precreased on x = `c` for each offset, as drawn.
    fn creased(self, offsets: &[f64]) -> State {
        match self {
            Drawn::AsWritten => creased(offsets, &[]),
            Drawn::Mirrored => creased(&[], offsets),
        }
    }
}

/// The crease whose sheet segment runs through `p`, by position.
fn crease_through(parts: &SpatialParts, p: Point) -> usize {
    parts
        .creases
        .iter()
        .position(|c| {
            let [a, b] = c.vertices.map(|v| parts.vertices[v.0 as usize]);
            let len = (b[0] - a[0]).hypot(b[1] - a[1]);
            let along = ((p[0] - a[0]) * (b[0] - a[0]) + (p[1] - a[1]) * (b[1] - a[1])) / len;
            let off = ((p[0] - a[0]) * (b[1] - a[1]) - (p[1] - a[1]) * (b[0] - a[0])) / len;
            off.abs() < 1e-9 && along > 1e-9 && along < len - 1e-9
        })
        .unwrap_or_else(|| panic!("no crease through {p:?}"))
}

/// Set the crease through `on` to `letter` at `degrees`: 180 folds it flat,
/// 0 leaves it flat (remembering the letter), anything between opens it.
fn set_angle(parts: &mut SpatialParts, on: Point, letter: Letter, degrees: f64) {
    let k = crease_through(parts, on);
    let id = parts.creases[k].id;
    parts.open.remove(&id);
    if degrees == 0.0 {
        parts.creases[k].kind = CreaseKind::Flat(letter);
        return;
    }
    parts.creases[k].kind = CreaseKind::Folded(letter);
    if degrees != 180.0 {
        let angle = FoldAngle::from_degrees(degrees).unwrap_or_else(|| panic!("{degrees}°"));
        parts.open.insert(id, angle);
    }
}

/// [`set_angle`] by units of 1e-7°.
fn set_units(parts: &mut SpatialParts, on: Point, letter: Letter, units: u32) {
    let k = crease_through(parts, on);
    parts.creases[k].kind = CreaseKind::Folded(letter);
    let angle = FoldAngle::from_units(units).unwrap_or_else(|| panic!("{units} units"));
    parts.open.insert(parts.creases[k].id, angle);
}

fn face_of(parts: &SpatialParts, p: Point) -> FaceId {
    parts
        .face_at(p)
        .unwrap_or_else(|| panic!("no face at {p:?}"))
}

/// The parts of a flat state, the root the face at `root` with the identity
/// pose.
fn parts_of(state: &State, root: Point) -> SpatialParts {
    let mut parts = SpatialParts::from_state(state);
    parts.root = face_of(&parts, root);
    parts.root_pose = Pose::IDENTITY;
    parts.order = SideOrder::new();
    parts
}

/// The sides that put, for each `(upper, lower, toward)`, the face at sheet
/// point `upper` on the `toward` side of the face at `lower` (both in one
/// plane), read on the faces' placed normals.
fn sides(parts: &SpatialParts, stacks: &[(Point, Point, Vec3)]) -> SideOrder {
    let admitted = Admitted::new(parts.clone()).unwrap_or_else(|e| panic!("{e}"));
    let normal = |p: Point| {
        let f = parts
            .face_position(face_of(parts, p))
            .unwrap_or_else(|| unreachable!());
        admitted.poses()[f].normal()
    };
    let mut order = SideOrder::new();
    for &(upper, lower, toward) in stacks {
        let (nu, nl) = (normal(upper), normal(lower));
        order.set(
            face_of(parts, upper),
            face_of(parts, lower),
            dot(nl, toward) > 0.0,
            dot(nu, nl) > 0.0,
        );
    }
    order
}

const UP: Vec3 = [0.0, 0.0, 1.0];

/// The oracle on parts and the placement the gate derived for them.
fn oracle(parts: &SpatialParts, poses: &[Pose], planes: &[usize]) -> thick::Realised {
    thick::realise(parts, poses, planes)
}

/// A state the gate must make; the oracle realises it too, and its scene's
/// payload holds.
fn admitted(parts: SpatialParts, case: &str) -> SpatialState {
    let state = SpatialState::make(parts)
        .unwrap_or_else(|e| panic!("{case}: refused as {}: {e}", e.code()));
    let realised = oracle(state.parts(), state.poses(), state.plane_of());
    assert!(
        realised.is_clean(),
        "{case}: the oracle disagrees: {:?}",
        realised.problems
    );
    payload::checked(&state, case);
    state
}

/// A state the gate refuses.
fn refused(parts: SpatialParts, case: &str) -> SpatialRefusal {
    match SpatialState::make(parts) {
        Ok(_) => panic!("{case}: made"),
        Err(refusal) => refusal,
    }
}

/// A state the gate places and then refuses for how its paper lies; the
/// oracle must find a problem with it too.
fn refused_placed(parts: SpatialParts, case: &str) -> SpatialRefusal {
    let placed = Admitted::new(parts.clone())
        .unwrap_or_else(|e| panic!("{case}: refused before its order: {e}"));
    let realised = oracle(placed.parts(), placed.poses(), placed.plane_of());
    assert!(
        !realised.is_clean(),
        "{case}: the oracle realises a state the gate refuses"
    );
    refused(parts, case)
}

/// The gate's verdict on a state it places: made, or the code it is refused
/// with. The oracle agrees either way, and a state made has its scene's
/// payload checked.
fn verdict(parts: SpatialParts, case: &str) -> Result<(), &'static str> {
    let placed = Admitted::new(parts.clone())
        .unwrap_or_else(|e| panic!("{case}: refused before its order: {e}"));
    let realised = oracle(placed.parts(), placed.poses(), placed.plane_of());
    let made = SpatialState::make(parts)
        .map(|state| {
            payload::checked(&state, case);
        })
        .map_err(|e| e.code());
    assert_eq!(
        made.is_ok(),
        realised.is_clean(),
        "{case}: the gate says {made:?}, the oracle {:?}",
        realised.problems
    );
    made
}

/// `parts` with every order of `pairs`: the bits of each number below 2ⁿ
/// are the pairs' sides.
fn every_order<'a>(
    parts: &'a SpatialParts,
    pairs: &'a [FacePair],
) -> impl Iterator<Item = SpatialParts> + 'a {
    (0..1u32 << pairs.len()).map(move |bits| {
        let mut candidate = parts.clone();
        for (i, &pair) in pairs.iter().enumerate() {
            candidate.order.set_pair(pair, bits & (1 << i) != 0);
        }
        candidate
    })
}

fn near(a: Vec3, b: Vec3, tol: f64) -> bool {
    (0..3).all(|i| (a[i] - b[i]).abs() <= tol)
}

fn at(state: &SpatialState, p: Point) -> Vec3 {
    state
        .image_of(p)
        .unwrap_or_else(|| panic!("{p:?} is in no face"))
}

// ---------------------------------------------------------------------------
// Edit's frame and the root
// ---------------------------------------------------------------------------

/// The square with its right half raised by `degrees` about x = 0.5, the
/// left half on the table as the root.
fn raised_half(letter: Letter, degrees: f64) -> SpatialParts {
    let mut parts = parts_of(&creased(&[0.5], &[]), [0.25, 0.5]);
    set_angle(&mut parts, [0.5, 0.5], letter, degrees);
    parts
}

/// A valley raises the moving paper toward the root's front (+z), a
/// mountain away from it: Edit's placement read through S = diag(1, −1, 1)
/// keeps the chirality. The table is the root's plane, read in the model
/// frame; the raised plane's up is Edit's, the raised face's own normal.
#[test]
fn a_flap_raised_to_90_stands_toward_the_viewer() {
    let state = admitted(raised_half(V, 90.0), "a valley raised to 90°");
    let parts = state.parts();
    assert_eq!(parts.faces.len(), 2);
    assert_eq!(
        parts.open.values().map(|a| a.units()).collect::<Vec<_>>(),
        [900_000_000]
    );
    let corner = at(&state, [0.9, 0.1]);
    assert!(near(corner, [0.5, 0.1, 0.4], 1e-12), "{corner:?}");
    let left = face_of(parts, [0.25, 0.5]);
    let right = face_of(parts, [0.75, 0.5]);
    assert_eq!(state.pose(left), Some(Pose::IDENTITY));
    let pose = state.pose(right).unwrap_or_else(|| unreachable!());
    assert!(near(pose.normal(), [-1.0, 0.0, 0.0], 1e-15), "{pose:?}");

    assert_eq!(state.planes().len(), 2);
    let table = state
        .table()
        .unwrap_or_else(|| panic!("nothing on the table"));
    let (l, r) = (
        parts.face_position(left).unwrap_or_else(|| unreachable!()),
        parts.face_position(right).unwrap_or_else(|| unreachable!()),
    );
    assert_eq!(state.plane_of()[l], table);
    assert_ne!(state.plane_of()[r], table);
    let table_view = state.plane_view_of(left).unwrap_or_else(|| unreachable!());
    assert_eq!(table_view.frame(), PlaneFrame::TABLE);
    let raised_view = state.plane_view_of(right).unwrap_or_else(|| unreachable!());
    let frame = raised_view.frame();
    assert!(near(frame.up, [-1.0, 0.0, 0.0], 1e-15), "{frame:?}");
    assert!(near(cross(frame.u, frame.v), frame.up, 1e-15), "{frame:?}");
    // The raised face shows its front to its plane's up, and its image in
    // the plane's frame is Edit's placement of it.
    assert_eq!(raised_view.front_up(r), Some(true));
    for &p in &[[0.6, 0.2], [0.95, 0.9]] {
        let image = raised_view
            .isometry(r)
            .map(|t| t.apply(p))
            .unwrap_or_else(|| unreachable!());
        assert!(near(frame.to_3d(image), pose.apply2(p), 1e-12));
    }

    let state = admitted(raised_half(Mountain, 90.0), "a mountain raised to 90°");
    let corner = at(&state, [0.9, 0.1]);
    assert!(near(corner, [0.5, 0.1, -0.4], 1e-12), "{corner:?}");
}

/// The root keeps its stored pose exactly, whichever face it is and
/// wherever it lies, and every other face is placed from it: Edit's
/// placement, which starts from its own first face, is re-anchored.
#[test]
fn the_root_keeps_its_stored_pose_and_the_rest_is_placed_from_it() {
    let base = admitted(raised_half(V, 60.0), "the left half as the root");
    let parts = base.parts();
    let (left, right) = (face_of(parts, [0.25, 0.5]), face_of(parts, [0.75, 0.5]));
    let ring_points = |f: FaceId| -> Vec<Point> {
        let face = &parts.faces[parts.face_position(f).unwrap_or(0)];
        face.ring
            .iter()
            .map(|v| parts.vertices[v.0 as usize])
            .collect()
    };

    // The raised half as the root, at the pose it had.
    let raised_pose = base.pose(right).unwrap_or_else(|| unreachable!());
    let mut other = parts.clone();
    other.root = right;
    other.root_pose = raised_pose;
    let other = admitted(other, "the raised half as the root");
    assert_eq!(other.pose(right), Some(raised_pose), "to the bit");
    for f in [left, right] {
        let (a, b) = (base.pose(f), other.pose(f));
        let (Some(a), Some(b)) = (a, b) else {
            unreachable!()
        };
        assert!(a.distance_on(&b, ring_points(f)) < 1e-12, "{f}");
    }

    // The whole state moved rigidly, off the table: every face moves with
    // the root, and no plane is the table.
    let tilt = Pose::about_line(
        [0.3, 0.2, 0.1],
        thick::unit([1.0, 2.0, 3.0]).unwrap_or([0.0, 0.0, 1.0]),
        40f64.to_radians().cos(),
        40f64.to_radians().sin(),
    );
    let mut moved = parts.clone();
    moved.root_pose = tilt;
    let moved = admitted(moved, "the state moved rigidly");
    assert_eq!(moved.pose(left), Some(tilt));
    assert_eq!(moved.table(), None);
    for f in [left, right] {
        let expected = tilt.compose(&base.pose(f).unwrap_or(Pose::IDENTITY));
        let placed = moved.pose(f).unwrap_or(Pose::IDENTITY);
        assert!(placed.distance_on(&expected, ring_points(f)) < 1e-12, "{f}");
    }
    // Every plane's up is Edit's: the raised plane's moved with it.
    let up_of = |state: &SpatialState| {
        state
            .plane_view_of(right)
            .map(|view| view.frame().up)
            .unwrap_or_default()
    };
    let (before, after) = (up_of(&base), up_of(&moved));
    let raised = base.pose(right).unwrap_or(Pose::IDENTITY).normal();
    assert!(near(before, raised, 1e-15), "{before:?}");
    assert!(near(after, tilt.rotate(before), 1e-12), "{after:?}");
}

/// [`raised_half`] mirrored through x = y: the top half raised about
/// y = 0.5, the bottom half on the table as the root.
fn raised_top(letter: Letter, degrees: f64) -> SpatialParts {
    let drawn = Drawn::Mirrored;
    let mut parts = parts_of(&drawn.creased(&[0.5]), drawn.at([0.25, 0.5]));
    set_angle(&mut parts, drawn.at([0.5, 0.5]), letter, degrees);
    parts
}

/// The face at `inside`, alone in its plane: `corner` is placed at `to`, and
/// the face's front looks along `normal`, and so does its plane's up, which
/// Edit takes from the plane's lowest face (here the face itself) and Fold
/// reads through S. The plane's axes make its up (u × v = up), and the
/// face's image in them is Edit's placement of it.
fn assert_raised(state: &SpatialState, inside: Point, corner: Point, to: Vec3, normal: Vec3) {
    let parts = state.parts();
    let id = face_of(parts, inside);
    let f = parts.face_position(id).unwrap_or_else(|| unreachable!());
    let placed = at(state, corner);
    assert!(
        near(placed, to, 1e-12),
        "{corner:?} is placed at {placed:?}, not {to:?}"
    );
    let pose = state.pose(id).unwrap_or_else(|| unreachable!());
    assert!(near(pose.normal(), normal, 1e-12), "{:?}", pose.normal());
    let view = state.plane_view_of(id).unwrap_or_else(|| unreachable!());
    assert_eq!(view.members(), &[f], "the face alone in its plane");
    let frame = view.frame();
    assert!(near(frame.up, normal, 1e-12), "{frame:?}");
    assert!(near(cross(frame.u, frame.v), frame.up, 1e-12), "{frame:?}");
    assert_eq!(view.front_up(f), Some(true));
    let iso = view.isometry(f).unwrap_or_else(|| unreachable!());
    for p in [inside, corner] {
        assert!(
            near(frame.to_3d(iso.apply(p)), pose.apply2(p), 1e-12),
            "{p:?}"
        );
    }
}

/// Edit's frame S where it changes what is read: a crease along x. S
/// reverses a turn about x (S R(x, θ) S = R(x, −θ)) and the y of every up,
/// so a reading without it would hang a valley's paper through the table and
/// give the raised plane the opposite up; about y, where the other tests'
/// creases run, it changes nothing. A valley raises the top half toward the
/// viewer and a mountain hangs it, at 90° and at 45°, whichever half is the
/// root.
#[test]
fn a_flap_raised_about_a_crease_along_x_turns_toward_its_letter() {
    let h = 0.5f64.sqrt();
    for (letter, sign) in [(V, 1.0), (Mountain, -1.0)] {
        let state = admitted(raised_top(letter, 90.0), "the top half raised to 90°");
        let standing = |state: &SpatialState| {
            assert_raised(
                state,
                [0.5, 0.75],
                [0.3, 0.9],
                [0.3, 0.5, sign * 0.4],
                [0.0, -sign, 0.0],
            );
        };
        standing(&state);
        let bottom = face_of(state.parts(), [0.5, 0.25]);
        assert_eq!(state.pose(bottom), Some(Pose::IDENTITY));
        assert_eq!(
            state.table(),
            state
                .plane_of()
                .get(state.face_position(bottom).unwrap_or(0))
                .copied()
        );

        // The raised half as the root, at the pose it had.
        let top = face_of(state.parts(), [0.5, 0.75]);
        let mut other = state.parts().clone();
        other.root = top;
        other.root_pose = state.pose(top).unwrap_or_else(|| unreachable!());
        standing(&admitted(other, "the raised half as the root"));

        let state = admitted(raised_top(letter, 45.0), "the top half raised to 45°");
        assert_raised(
            &state,
            [0.5, 0.75],
            [0.3, 0.99],
            [0.3, 0.5 + 0.49 * h, sign * 0.49 * h],
            [0.0, -sign * h, h],
        );
    }
}

/// And about the diagonal x + y = 1, a line S does not keep: the top-right
/// corner stands over the diagonal's middle.
#[test]
fn a_corner_raised_about_a_diagonal_turns_toward_its_letter() {
    let creased = precrease(
        &square(),
        &all(through([1.0, 0.0], [0.0, 1.0]), [0.9, 0.9], Valley),
    )
    .state;
    let h = 0.5f64.sqrt();
    for (letter, sign) in [(V, 1.0), (Mountain, -1.0)] {
        let mut parts = parts_of(&creased, [0.2, 0.2]);
        set_angle(&mut parts, [0.5, 0.5], letter, 90.0);
        let state = admitted(parts, "the corner raised to 90°");
        assert_raised(
            &state,
            [0.8, 0.8],
            [0.99, 0.99],
            [0.5, 0.5, sign * 0.98 * h],
            [-sign * h, -sign * h, 0.0],
        );
    }
}

/// Each face of `parts` and the face of its mirror image `image` at its
/// centroid's mirror.
fn mirror_faces(parts: &SpatialParts, image: &SpatialParts) -> BTreeMap<FaceId, FaceId> {
    parts
        .faces
        .iter()
        .map(|face| {
            let ring: Vec<Point> = face
                .ring
                .iter()
                .map(|v| parts.vertices[v.0 as usize])
                .collect();
            let inside = oristudio_geometry::convex::centroid(&ring)
                .unwrap_or_else(|| panic!("face {} has no centroid", face.id));
            (face.id, face_of(image, Drawn::Mirrored.at(inside)))
        })
        .collect()
}

/// An order of `parts` read on its mirror image, faces matched by
/// [`mirror_faces`]. A side is the paper's (a face lies on another's front
/// side or its back), and the mirror keeps it, as it keeps which faces look
/// the same way (`same_facing`).
fn mirrored_order(
    order: &SideOrder,
    faces: &BTreeMap<FaceId, FaceId>,
    same_facing: impl Fn(FaceId, FaceId) -> bool,
) -> SideOrder {
    let mut image = SideOrder::new();
    for (pair, lo_on_hi_front) in order.pairs() {
        image.set(
            faces[&pair.lo()],
            faces[&pair.hi()],
            lo_on_hi_front,
            same_facing(pair.lo(), pair.hi()),
        );
    }
    image
}

/// Edit's frame S through the whole gate: the mockup and Edit's strip,
/// mirrored through x = y, get every verdict they get as written, down to
/// the refusal's code. The mockup at each angle from 90° to 180° (its
/// strip's edge where the mirror puts it), and every order of the strip's
/// eight variants, the sides read on the mirror image. The oracle agrees
/// with the gate on each, both ways.
#[test]
fn a_state_mirrored_through_x_eq_y_gets_the_same_verdicts() {
    let mirrored = admitted(mockup(90.0, Drawn::Mirrored), "the mirrored mockup");
    let edge = at(&mirrored, Drawn::Mirrored.at([0.99, 0.5]));
    let expected = Drawn::Mirrored.image([0.635, 0.5, 0.125]);
    assert!(near(edge, expected, 1e-9), "{edge:?}");
    for degrees in [90.0, 120.0, 135.0, 150.0, 170.0, 180.0] {
        let [written, mirrored] = Drawn::BOTH.map(|drawn| {
            verdict(
                mockup(degrees, drawn),
                &format!("the mockup at {degrees}°, {drawn:?}"),
            )
        });
        assert_eq!(written, mirrored, "the mockup at {degrees}°");
    }

    for signs in STRIP_SIGNS {
        let name = format!("{signs:?}");
        let [written, mirrored] = Drawn::BOTH.map(|drawn| strip(signs, drawn));
        let faces = mirror_faces(&written, &mirrored);
        let placed = Admitted::new(written.clone()).unwrap_or_else(|e| panic!("{name}: {e}"));
        let image = Admitted::new(mirrored.clone()).unwrap_or_else(|e| panic!("{name}: {e}"));
        let pairs = placed.pairs();
        let mapped: BTreeSet<FacePair> = pairs
            .iter()
            .filter_map(|pair| FacePair::new(faces[&pair.lo()], faces[&pair.hi()]))
            .collect();
        assert_eq!(
            mapped,
            image.pairs().into_iter().collect(),
            "{name}: the mirror image's pairs"
        );
        let normal = |f: FaceId| {
            let k = written.face_position(f).unwrap_or_else(|| unreachable!());
            placed.poses()[k].normal()
        };
        for candidate in every_order(&written, &pairs) {
            let mut reflected = mirrored.clone();
            reflected.order = mirrored_order(&candidate.order, &faces, |f, g| {
                dot(normal(f), normal(g)) > 0.0
            });
            let as_written = verdict(candidate, &name);
            let as_mirrored = verdict(reflected, &format!("{name}, mirrored"));
            assert_eq!(
                as_written, as_mirrored,
                "{name}: {as_written:?} as written, {as_mirrored:?} mirrored"
            );
        }
    }
}

/// The kite base: precreased, folded flat. Read as a 3D state with no open
/// crease, its one plane is the table, and the table's view is the flat
/// state's geometry to the bit: Fold's walk from the root's exact isometry.
fn kite() -> State {
    let s = precrease(
        &square(),
        &all(through([0.0, 0.0], [1.0, 1.0]), [0.9, 0.1], Valley),
    )
    .state;
    let bottom: Line = through([0.0, 0.0], [1.0, 2f64.sqrt() - 1.0]);
    let left: Line = through([0.0, 0.0], [2f64.sqrt() - 1.0, 1.0]);
    let s = fold(&s, &all(bottom, [0.9, 0.05], Valley)).state;
    fold(&s, &all(left, [0.05, 0.9], Valley)).state
}

#[test]
fn a_flat_states_table_view_is_its_geometry_to_the_bit() {
    for flat in [kite(), creased(&[0.5], &[0.5]), square()] {
        let spatial = admitted(SpatialParts::from_state(&flat), "a flat state in 3D");
        assert!(spatial.is_flat());
        assert_eq!(spatial.planes().len(), 1);
        assert_eq!(spatial.table(), Some(0));
        let view = &spatial.planes()[0];
        for (f, face) in flat.faces().iter().enumerate() {
            assert_eq!(view.isometry(f), flat.isometry(face.id), "face {}", face.id);
            assert_eq!(view.image(f), flat.face_image(face.id), "face {}", face.id);
            // Edit's placement agrees with it, though not to the bit.
            let pose = spatial.pose(face.id).unwrap_or(Pose::IDENTITY);
            let iso = flat.isometry(face.id).unwrap_or_default();
            let ring = face.ring.iter().map(|v| flat.vertices()[v.0 as usize]);
            assert!(pose.distance_on(&Pose::embed(&iso), ring) < 1e-12);
        }
        for v in 0..flat.vertices().len() {
            let id = oristudio_fold::VertexId(v as u32);
            assert_eq!(view.vertex_image(id), flat.vertex_image(id));
        }
        assert_eq!(view.order(), flat.order());
    }
}

// ---------------------------------------------------------------------------
// Validity, rule by rule
// ---------------------------------------------------------------------------

/// Validity 1: the flat gate's sheet checks hold of a 3D state's crease
/// pattern, and the open angles name folded creases.
#[test]
fn validity_1_the_sheet_checks_and_the_open_angles_shape() {
    let parts = raised_half(V, 90.0);
    admitted(parts.clone(), "the raised half");

    let mut unknown = parts.clone();
    let any = *parts.open.values().next().unwrap_or_else(|| unreachable!());
    unknown.open.insert(oristudio_fold::EdgeId(999), any);
    assert_eq!(
        refused(unknown, "an angle on no crease").code(),
        "open_unknown_crease"
    );

    let mut border = parts.clone();
    let edge = parts
        .creases
        .iter()
        .find(|c| c.kind == CreaseKind::Border)
        .map(|c| c.id)
        .unwrap_or_else(|| unreachable!());
    border.open.insert(edge, any);
    assert_eq!(
        refused(border, "an angle on a border").code(),
        "open_not_folded"
    );

    let mut flat = parts.clone();
    set_angle(&mut flat, [0.5, 0.5], V, 0.0);
    let k = crease_through(&flat, [0.5, 0.5]);
    flat.open.insert(flat.creases[k].id, any);
    assert_eq!(
        refused(flat, "an angle on a flat crease").code(),
        "open_not_folded"
    );

    let mut stretched = parts.clone();
    stretched.root_pose.r[0][0] = 2.0;
    assert_eq!(
        refused(stretched, "a root pose that stretches").code(),
        "root_not_rigid"
    );
    let mut mirrored = parts.clone();
    mirrored.root_pose.r[2][2] = -1.0;
    assert_eq!(
        refused(mirrored, "a root pose that mirrors").code(),
        "root_not_rigid"
    );

    let mut torn = parts.clone();
    let right = face_of(&parts, [0.75, 0.5]);
    torn.faces.retain(|f| f.id != right);
    assert_eq!(refused(torn, "a face missing").code(), "crease_face_count");
}

/// Validity 2: Edit's admission. A line across a standing flap, folded
/// while the flap stays joined along its whole hinge (the first mockup's
/// mistake): three creases meet where it meets the hinge, and their turns do
/// not close. With the line left flat, the same pattern stands.
#[test]
fn validity_2_creases_that_do_not_close_are_refused() {
    let mut parts = parts_of(&creased(&[0.5], &[0.5]), [0.25, 0.25]);
    set_angle(&mut parts, [0.5, 0.25], V, 90.0);
    set_angle(&mut parts, [0.5, 0.75], V, 90.0);
    let state = admitted(parts.clone(), "a flap standing, creased across");
    assert_eq!(state.planes().len(), 2);

    set_angle(&mut parts, [0.75, 0.5], V, 90.0);
    match refused(parts, "a line across a standing flap") {
        SpatialRefusal::Edit {
            refusal: oristudio_cp::folding3d::Fold3dRefusal::VertexClosure { .. },
            at: Some(at),
            edge: None,
        } => assert!(
            (at[0] - 0.5).abs() < 1e-9 && (at[1] - 0.5).abs() < 1e-9,
            "{at:?}"
        ),
        other => panic!("{other:?}"),
    }
}

/// A one-vertex crease pattern: rays from `center` at the cumulative
/// `sectors` (degrees, counter-clockwise from `start`), each folded by its
/// `rho` (degrees, valley positive; 180 folded flat). Faces are the sectors,
/// the first the root.
fn fan(center: Point, start: f64, sectors: &[f64], rho: &[f64]) -> SpatialParts {
    use oristudio_fold::{Crease, EdgeId, Face, VertexId};
    let corners = [[0.0, 0.0], [1.0, 0.0], [1.0, 1.0], [0.0, 1.0]];
    // Where a ray from the center leaves the square, and how far round the
    // boundary (counter-clockwise from (0, 0), in units of sides) that is.
    let exit = |degrees: f64| -> (Point, f64) {
        let (s, c) = degrees.to_radians().sin_cos();
        let mut best = (f64::INFINITY, [0.0, 0.0], 0.0);
        for (side, (a, b)) in [(0usize, (0, 1)), (1, (1, 2)), (2, (2, 3)), (3, (3, 0))] {
            let (p, q): (Point, Point) = (corners[a], corners[b]);
            let (dx, dy) = (q[0] - p[0], q[1] - p[1]);
            let den = c * dy - s * dx;
            if den.abs() < 1e-12 {
                continue;
            }
            let t = ((p[0] - center[0]) * dy - (p[1] - center[1]) * dx) / den;
            let u = ((p[0] - center[0]) * s - (p[1] - center[1]) * c) / den;
            if t > 0.0 && (0.0..1.0).contains(&u) && t < best.0 {
                best = (t, [center[0] + t * c, center[1] + t * s], side as f64 + u);
            }
        }
        (best.1, best.2)
    };
    let mut angle = start;
    let exits: Vec<(Point, f64)> = sectors
        .iter()
        .map(|sector| {
            let e = exit(angle);
            angle += sector;
            e
        })
        .collect();
    // The boundary, counter-clockwise: corners and ray ends by position.
    let mut boundary: Vec<(f64, Point, Option<usize>)> = corners
        .iter()
        .enumerate()
        .map(|(i, &p)| (i as f64, p, None))
        .collect();
    for (i, &(p, at)) in exits.iter().enumerate() {
        boundary.push((at, p, Some(i)));
    }
    boundary.sort_by(|a, b| a.0.total_cmp(&b.0));
    let mut vertices = vec![center];
    vertices.extend(boundary.iter().map(|b| b.1));
    let ray_vertex = |i: usize| {
        boundary
            .iter()
            .position(|b| b.2 == Some(i))
            .map(|k| k as u32 + 1)
            .unwrap_or_else(|| unreachable!())
    };
    let n = boundary.len();
    let mut creases = Vec::new();
    for k in 0..n {
        creases.push(Crease {
            id: EdgeId(k as u32),
            vertices: [VertexId(k as u32 + 1), VertexId(((k + 1) % n) as u32 + 1)],
            kind: CreaseKind::Border,
            made_at: 0,
        });
    }
    let mut open = std::collections::BTreeMap::new();
    for (i, &r) in rho.iter().enumerate() {
        let id = EdgeId((n + i) as u32);
        let letter = if r > 0.0 { V } else { Mountain };
        creases.push(Crease {
            id,
            vertices: [VertexId(0), VertexId(ray_vertex(i))],
            kind: if r == 0.0 {
                CreaseKind::Flat(V)
            } else {
                CreaseKind::Folded(letter)
            },
            made_at: 1,
        });
        if r != 0.0 && r.abs() != 180.0 {
            let angle = FoldAngle::from_degrees(r.abs()).unwrap_or_else(|| unreachable!());
            open.insert(id, angle);
        }
    }
    let m = sectors.len();
    let faces: Vec<Face> = (0..m)
        .map(|i| {
            let (from, to) = (ray_vertex(i) as usize, ray_vertex((i + 1) % m) as usize);
            let mut ring = vec![VertexId(0)];
            let mut k = from;
            loop {
                ring.push(VertexId(k as u32));
                if k == to {
                    break;
                }
                k = k % n + 1;
            }
            Face {
                id: FaceId(i as u32),
                ring,
                parent: None,
                born: 1,
            }
        })
        .collect();
    SpatialParts {
        sheet: Sheet::square(),
        vertices,
        creases,
        faces,
        marks: Vec::new(),
        view: oristudio_fold::View::starting(StartSide::Front),
        tilt: None,
        step: 1,
        open,
        order: SideOrder::new(),
        root: FaceId(0),
        root_pose: Pose::IDENTITY,
    }
}

/// Validity 2: Edit places a vertex whose creases close but whose paper
/// passes through itself (its local crossing), and Fold refuses it. The fan
/// is Edit's own fixture (`oristudio-cp/tests/spherical_simplicity.rs`),
/// mirrored by Fold's frame, which a crossing survives. Flat, it stands.
#[test]
fn validity_2_paper_through_itself_at_a_vertex_is_refused() {
    let sectors = [77.7, 75.3, 76.3, 80.9, 49.8];
    let rho = [
        143.2,
        -144.987466057566,
        139.510617226054,
        107.692082841218,
        70.045325473205,
    ];
    let center = [0.45, 0.55];
    admitted(fan(center, 10.0, &sectors, &[0.0; 5]), "the fan, flat");
    match refused(fan(center, 10.0, &sectors, &rho), "the crossing fan") {
        SpatialRefusal::LocalCrossing { points } => {
            assert_eq!(points.len(), 1);
            assert!(
                (points[0][0] - center[0]).abs() < 1e-9 && (points[0][1] - center[1]).abs() < 1e-9,
                "{points:?}"
            );
        }
        other => panic!("{other:?}"),
    }
}

/// Validity 3: Edit's plane partition, with Edit's tolerances (D12). Three
/// strips each turned 34 units (5.9e-8 rad) from the last are pairwise in one
/// plane but the outer two are not: a ladder, refused, naming the outer two
/// as Fold's faces. One crease open by as little, or within Edit's flat snap
/// of 180°, puts its faces in one plane: refused. Open by a degree, it
/// stands.
#[test]
fn validity_3_faces_too_near_one_plane_are_refused() {
    let mut ladder = parts_of(&creased(&[1.0 / 3.0, 2.0 / 3.0], &[]), [0.1, 0.5]);
    set_units(&mut ladder, [1.0 / 3.0, 0.5], V, 34);
    set_units(&mut ladder, [2.0 / 3.0, 0.5], V, 34);
    let mut outer = [face_of(&ladder, [0.1, 0.5]), face_of(&ladder, [0.9, 0.5])];
    outer.sort();
    let refusal = refused(ladder, "a plane ladder");
    assert_eq!(refusal.code(), "tolerance_window_closed");
    assert_eq!(refusal.faces(), outer, "{refusal:?}");

    let mut nearly_flat = parts_of(&creased(&[0.5], &[]), [0.25, 0.5]);
    set_units(&mut nearly_flat, [0.5, 0.5], V, 34);
    let mut nearly_folded = nearly_flat.clone();
    set_units(&mut nearly_folded, [0.5, 0.5], V, FoldAngle::FULL_UNITS - 5);
    for (parts, case) in [
        (nearly_flat, "a crease open by 34 units"),
        (nearly_folded, "a crease 5 units short of 180°"),
    ] {
        match refused(parts, case) {
            SpatialRefusal::OpenInOnePlane { faces, .. } => assert_eq!(faces.len(), 2),
            other => panic!("{case}: {other:?}"),
        }
    }

    admitted(raised_half(V, 1.0), "a crease open by 1°");
    admitted(raised_half(V, 179.0), "a crease open by 179°");
}

/// Validity 5: the order's shape, on the pairs both Edit's census and Fold's
/// planes count. Folded flat, the two halves overlap and must be ordered
/// (the oracle finds them unordered too); raised, they lie in two planes and
/// must not be; a pair of a face the state lacks is refused.
#[test]
fn validity_5_the_order_holds_every_coplanar_overlap_and_nothing_else() {
    let mut folded = raised_half(V, 180.0);
    match refused_placed(folded.clone(), "no order") {
        SpatialRefusal::OrderMissingPairs { pairs } => assert_eq!(pairs.len(), 1),
        other => panic!("{other:?}"),
    }
    // A valley lands on top.
    folded.order = sides(&folded, &[([0.75, 0.5], [0.25, 0.5], UP)]);
    let state = admitted(folded.clone(), "folded flat, ordered");
    assert_eq!(state.planes().len(), 1);

    let mut unknown = folded.clone();
    unknown.order.set_pair(
        FacePair::new(FaceId(0), FaceId(999)).unwrap_or_else(|| unreachable!()),
        true,
    );
    assert_eq!(
        refused(unknown, "a pair of no face").code(),
        "order_unknown_face"
    );

    let mut raised = raised_half(V, 90.0);
    raised.order = folded.order.clone();
    match refused(raised, "a pair in two planes") {
        SpatialRefusal::OrderAcrossPlanes { pairs } => assert_eq!(pairs.len(), 1),
        other => panic!("{other:?}"),
    }
}

/// Validity 5 accepts Fold's slivers: pairs whose overlap Edit's census
/// drops (an area of at most 1e-9 of the span's square) and Fold's order
/// keeps (a penetration over TOL). Two corners folded in so their tips
/// overlap in a square 1e-5 on a side: area 1e-10, penetration 1e-5. Fold
/// counts the pair, so the order must hold it: unordered, validity 6
/// refuses it.
#[test]
fn validity_5_accepts_folds_sliver_pairs() {
    let d = 1e-5;
    let t = 0.5 + d / 2.0;
    let s = fold(
        &square(),
        &all(through([t, 0.0], [0.0, t]), [0.01, 0.01], Valley),
    )
    .state;
    let c = 1.5 - d / 2.0;
    let s = fold(
        &s,
        &all(
            through([1.0, c - 1.0], [c - 1.0, 1.0]),
            [0.99, 0.99],
            Valley,
        ),
    )
    .state;
    let parts = SpatialParts::from_state(&s);
    let (low, high) = (face_of(&parts, [0.05, 0.05]), face_of(&parts, [0.95, 0.95]));
    let tips = FacePair::new(low, high).unwrap_or_else(|| unreachable!());
    let placed = Admitted::new(parts.clone()).unwrap_or_else(|e| panic!("{e}"));
    assert!(
        placed.pairs().contains(&tips),
        "Fold does not count the tips"
    );
    let state = admitted(parts.clone(), "two corners whose tips overlap");
    assert!(state.parts().order.contains(tips), "Fold orders the tips");
    assert!(
        state.census_pairs().all(|pair| pair != tips),
        "Edit's census counts the tips"
    );
    let mut unordered = parts;
    unordered.order.remove(tips);
    match refused_placed(unordered, "the tips unordered") {
        SpatialRefusal::Plane {
            refusal: FoldRefusal::LayerOrder { violations },
            ..
        } => assert_eq!(violations, [Violation::MissingPair { pair: tips }]),
        other => panic!("{other:?}"),
    }
}

/// Validity 5 accepts Edit's touching strips too, the other way a pair can
/// be counted by one system alone: two flaps folded in from either side to
/// touch along a strip of width `w`, under TOL. Edit's census counts the
/// strip (its area, `w`, is over 1e-9 of the span's square) and Fold's
/// overlap rule does not (its penetration, `w`, is under TOL), so the flat
/// engine's order holds no side for it, and the state is made. The order
/// holds exactly the pairs Fold counts: a side stored for the strip is
/// refused by validity 6.
#[test]
fn validity_5_accepts_edits_touching_strips() {
    for w in [5e-7, 1e-7, 2e-8] {
        let case = format!("flaps touching along a strip {w} wide");
        let s = fold(&square(), &all(x_eq(0.25), [0.1, 0.5], Valley)).state;
        let s = fold(&s, &all(x_eq(0.75 - w / 2.0), [0.9, 0.5], Valley)).state;
        assert_eq!(s.faces().len(), 3, "{case}");
        let parts = SpatialParts::from_state(&s);
        let strip = FacePair::new(face_of(&parts, [0.1, 0.5]), face_of(&parts, [0.9, 0.5]))
            .unwrap_or_else(|| unreachable!());
        let placed = Admitted::new(parts.clone()).unwrap_or_else(|e| panic!("{case}: {e}"));
        assert!(!placed.pairs().contains(&strip), "{case}: Fold counts it");
        assert_eq!(placed.pairs().len(), 2, "{case}: each flap on the base");
        let state = admitted(parts.clone(), &case);
        assert!(
            state.census_pairs().any(|pair| pair == strip),
            "{case}: Edit's census does not count it"
        );
        assert!(
            !state.parts().order.contains(strip),
            "{case}: the flat engine orders it"
        );

        // A record defect, which says nothing of where the paper lies: the
        // oracle has nothing to judge.
        let mut stored = parts;
        stored.order.set_pair(strip, true);
        match refused(stored, &format!("{case}, a side stored for it")) {
            SpatialRefusal::Plane {
                refusal: FoldRefusal::LayerOrder { violations },
                ..
            } => assert_eq!(violations, [Violation::ExtraPair { pair: strip }], "{case}"),
            other => panic!("{case}: {other:?}"),
        }
    }
}

/// Validity 5 and 6 between them: validity 5 leaves a stored pair that
/// Edit's census does not count to Fold's own overlap rule, and validity 6
/// refuses it when its faces do not overlap at all. The creased square's two
/// halves lie side by side; a side stored for them is extra.
#[test]
fn validity_6_refuses_a_side_for_faces_that_do_not_overlap() {
    let mut parts = parts_of(&creased(&[0.5], &[]), [0.25, 0.5]);
    let state = admitted(parts.clone(), "side by side, unordered");
    assert_eq!(state.census_pairs().count(), 0);
    let pair = FacePair::new(face_of(&parts, [0.25, 0.5]), face_of(&parts, [0.75, 0.5]))
        .unwrap_or_else(|| unreachable!());
    parts.order.set_pair(pair, true);
    match refused(parts, "a side for faces side by side") {
        SpatialRefusal::Plane {
            refusal: FoldRefusal::LayerOrder { violations },
            ..
        } => assert_eq!(violations, [Violation::ExtraPair { pair }]),
        other => panic!("{other:?}"),
    }
}

/// The square creased flat along x = 0.9 and across its bottom-left corner
/// (x + y = 0.2), then its left edge (x < 0.3) folded over the base, and the
/// strip right of x = 0.9 stood up at 90°. The corner's crease, which does
/// not fold, lands across the base's inside, where the base has none.
fn corner_across_the_base() -> SpatialParts {
    let s = precrease(&square(), &all(x_eq(0.9), [1.0, 0.5], Valley)).state;
    let s = precrease(
        &s,
        &all(through([0.2, 0.0], [0.0, 0.2]), [0.0, 0.0], Valley),
    )
    .state;
    let s = fold(&s, &all(x_eq(0.3), [0.1, 0.5], Valley)).state;
    let mut parts = SpatialParts::from_state(&s);
    set_angle(&mut parts, [0.9, 0.5], V, 90.0);
    parts
}

/// Validity 6: the flat checker per plane, the only check that sees paper
/// through paper at a 0° crease that runs through another face (Edit's
/// `pierce_constraint` sets no rule for an unfolded crease through a face).
/// The corner and the rest of the left edge lie on the base together; the
/// corner alone under it passes through the base at the corner's crease,
/// though every letter holds, since the corner touches no crease of the
/// base's.
#[test]
fn validity_6_catches_paper_through_paper_at_a_0_degree_crease() {
    let parts = corner_across_the_base();
    let state = admitted(parts.clone(), "the left edge on the base, corner and all");
    assert_eq!(state.planes().len(), 2);
    let pair = FacePair::new(face_of(&parts, [0.05, 0.05]), face_of(&parts, [0.5, 0.5]))
        .unwrap_or_else(|| unreachable!());
    let mut through = parts.clone();
    let side = through.order.pair(pair).unwrap_or_else(|| unreachable!());
    through.order.set_pair(pair, !side);
    match refused_placed(through, "the corner under the base") {
        SpatialRefusal::Plane {
            refusal: oristudio_fold::FoldRefusal::LayerOrder { violations },
            ..
        } => assert!(
            violations
                .iter()
                .any(|v| matches!(v, Violation::TortillaTortilla { .. })),
            "{violations:?}"
        ),
        other => panic!("{other:?}"),
    }
}

/// Validity 6 on a 3D state: the mockup's left edge folded flat by a valley
/// lies on top of the base; ordered underneath, its letter fails.
#[test]
fn validity_6_holds_a_3d_states_letters_to_its_order() {
    let mut parts = mockup(90.0, Drawn::AsWritten);
    parts.order = sides(&parts, &[([0.4, 0.5], [0.1, 0.5], UP)]);
    match refused_placed(parts, "the left edge under the base") {
        SpatialRefusal::Plane {
            refusal: oristudio_fold::FoldRefusal::LayerOrder { violations },
            ..
        } => assert!(
            violations
                .iter()
                .any(|v| matches!(v, Violation::LetterMismatch { .. })),
            "{violations:?}"
        ),
        other => panic!("{other:?}"),
    }
}

/// Edit's 1×4 strip (`oristudio-cp/tests/folding3d_order.rs`) at (±90,
/// ±180, ±90): creases at x = 0.25, 0.5, 0.75 of a 4:1 strip, the first and
/// last at 90°, the middle folded flat, the letters by sign; as drawn.
fn strip(signs: [f64; 3], drawn: Drawn) -> SpatialParts {
    // 4:1 as written, 1:4 mirrored.
    let [width, height] = drawn.at([4.0, 1.0]);
    let sheet = Sheet::rectangle(width, height).unwrap_or_else(|e| panic!("{e}"));
    let mut state = State::flat(sheet, StartSide::Front).unwrap_or_else(|e| panic!("{e}"));
    for c in [0.25, 0.5, 0.75] {
        state = precrease(&state, &all(drawn.line(c), drawn.at([1.0, 0.1]), Valley)).state;
    }
    let mut parts = parts_of(&state, drawn.at([0.1, 0.1]));
    for (c, (sign, degrees)) in [0.25, 0.5, 0.75]
        .into_iter()
        .zip(signs.into_iter().zip([90.0, 180.0, 90.0]))
    {
        let letter = if sign > 0.0 { V } else { Mountain };
        set_angle(&mut parts, drawn.at([c, 0.1]), letter, degrees);
    }
    parts
}

/// The strip's eight M/V variants, by the sign of each crease's angle.
const STRIP_SIGNS: [[f64; 3]; 8] = [
    [-1.0, 1.0, 1.0],
    [-1.0, 1.0, -1.0],
    [-1.0, -1.0, 1.0],
    [-1.0, -1.0, -1.0],
    [1.0, -1.0, -1.0],
    [1.0, -1.0, 1.0],
    [1.0, 1.0, -1.0],
    [1.0, 1.0, 1.0],
];

/// Validity 7, Edit's chord check, on Edit's strip and its M/V variants:
/// for every order of every variant, Fold's gate admits it exactly when the
/// oracle realises it, the gate finds a valid order exactly when Edit's own
/// solver does, and the chord check is what refuses an order of the coupled
/// strip. Two of the eight have no valid order, as Edit's solver says:
/// (−90, −180, −90) and (+90, +180, +90). With every crease turning the same
/// way, the last panel comes down on the table beside the first, its crease
/// on the first crease's folded line: one order of the standing pair breaks
/// the middle crease's letter, and the other crosses the two creases' chords
/// at that line.
#[test]
fn validity_7_and_edits_strip_with_its_variants() {
    let mut codes = BTreeSet::new();
    let mut without = Vec::new();
    for signs in STRIP_SIGNS {
        let name = format!("{signs:?}");
        let parts = strip(signs, Drawn::AsWritten);
        let placed = Admitted::new(parts.clone()).unwrap_or_else(|e| panic!("{name}: {e}"));
        let pairs = placed.pairs();
        let verdicts: Vec<Result<(), &str>> = every_order(&parts, &pairs)
            .map(|candidate| verdict(candidate, &name))
            .collect();
        let admits = verdicts.iter().filter(|v| v.is_ok()).count();
        let refusals: Vec<&str> = verdicts.iter().filter_map(|v| v.err()).collect();
        codes.extend(refusals.iter().copied());
        let segments = gate_segments(&parts.sheet, &parts.vertices, &parts.creases, &parts.open)
            .unwrap_or_else(|| panic!("{name}: a crease with no vertex"));
        let admission = admit_with(&segments, 1, Fold3dTolerances::DEFAULT)
            .unwrap_or_else(|e| panic!("{name}: {e}"));
        let edit_valid = order_segments(&admission.placement, Fold3dTolerances::DEFAULT)
            .is_ok_and(|ordering| ordering.crossing_count == 0);
        eprintln!(
            "{name}: {} pairs, the gate admits {admits} of {} orders, refusing {refusals:?}; \
             Edit's solver finds a valid order: {edit_valid}",
            pairs.len(),
            1u32 << pairs.len()
        );
        assert_eq!(
            admits > 0,
            edit_valid,
            "{name}: Fold's gate and Edit's solver"
        );
        if admits == 0 {
            let pose = |p: Point| {
                let f = parts
                    .face_position(face_of(&parts, p))
                    .unwrap_or_else(|| unreachable!());
                placed.poses()[f]
            };
            let last = pose([0.875, 0.1]);
            let landed = last.apply2([0.875, 0.1]);
            assert!(near(landed, [0.375, 0.1, 0.0], 1e-9), "{name}: {landed:?}");
            let first_line = pose([0.1, 0.1]).apply2([0.25, 0.1]);
            assert!(
                near(last.apply2([0.75, 0.1]), first_line, 1e-9),
                "{name}: the last crease off the first's line"
            );
            let mut lines =
                [0.25, 0.75].map(|c| parts.creases[crease_through(&parts, [c, 0.1])].id);
            lines.sort();
            let (mut letter, mut crossed) = (false, false);
            for candidate in every_order(&parts, &pairs) {
                match SpatialState::make(candidate) {
                    Err(SpatialRefusal::Plane {
                        refusal: FoldRefusal::LayerOrder { violations },
                        ..
                    }) => {
                        letter |= violations
                            .iter()
                            .any(|v| matches!(v, Violation::LetterMismatch { .. }));
                    }
                    Err(SpatialRefusal::Interleaving {
                        crossings, edges, ..
                    }) => {
                        let mut edges = edges;
                        edges.sort();
                        crossed |= crossings > 0 && edges == lines;
                    }
                    other => panic!("{name}: {other:?}"),
                }
            }
            assert!(letter && crossed, "{name}: {refusals:?}");
            without.push(signs);
        }
    }
    assert_eq!(
        without,
        [[-1.0, -1.0, -1.0], [1.0, 1.0, 1.0]],
        "the variants with no valid order"
    );
    assert!(codes.contains("interleaving"), "{codes:?}");
}

/// The mockup's sheet (plan, Phase 0): the left edge folded flat to x =
/// 0.25 over the base, a flap standing on x = 0.75 at `degrees`, and its
/// edge strip hinged on x = 0.875 folded in 90° toward the base; as drawn.
fn mockup(degrees: f64, drawn: Drawn) -> SpatialParts {
    let at = |p: Point| drawn.at(p);
    let mut parts = parts_of(&drawn.creased(&[0.25, 0.75, 0.875]), at([0.5, 0.5]));
    set_angle(&mut parts, at([0.25, 0.5]), V, 180.0);
    set_angle(&mut parts, at([0.75, 0.5]), V, degrees);
    set_angle(&mut parts, at([0.875, 0.5]), V, 90.0);
    let mut stacks = vec![(at([0.1, 0.5]), at([0.4, 0.5]), UP)];
    if degrees == 180.0 {
        stacks.push((at([0.8, 0.5]), at([0.7, 0.5]), UP));
    }
    parts.order = sides(&parts, &stacks);
    parts
}

/// Validity 8, face against face. Folding the standing flap down until its
/// strip's edge rests on the base, at 135°, is made: touching is not
/// crossing. At 150° the strip crosses the base away from any crease.
#[test]
fn validity_8_faces_may_touch_but_not_cross() {
    let mockup = |degrees| mockup(degrees, Drawn::AsWritten);
    let state = admitted(mockup(90.0), "the strip folded in");
    let edge = at(&state, [0.99, 0.5]);
    assert!(near(edge, [0.635, 0.5, 0.125], 1e-9), "{edge:?}");

    let touching = admitted(mockup(135.0), "down to 135°");
    let x = 0.75 - 0.125 * 2f64.sqrt();
    for y in [0.1, 0.5, 0.9] {
        let p = at(&touching, [0.99999, y]);
        assert!(p[2].abs() < 1e-5 && (p[0] - x).abs() < 1e-4, "{y}: {p:?}");
    }

    let crossing = refused_placed(mockup(150.0), "down to 150°");
    let parts = mockup(150.0);
    let (base, strip) = (face_of(&parts, [0.5, 0.5]), face_of(&parts, [0.95, 0.5]));
    match crossing {
        SpatialRefusal::FacesCross { faces, depth } => {
            let mut expected = [base, strip];
            expected.sort();
            assert_eq!(faces, expected);
            assert!(depth > 1e-3, "{depth}");
        }
        other => panic!("{other:?}"),
    }
}

/// Validity 8b, Edit's forward constraints: the wall rule. A flap standing
/// at 90° on the right half, carried as the half turns 90° over the base,
/// lies flat over it; carried on to 180°, the half lies on the base and the
/// flap, still at 90° to it, points down through the base at its crease.
/// Nothing but the wall rule sees that: the flap only touches the base,
/// along its own crease. The standing flap folded flat over the mockup's
/// base is refused alike.
#[test]
fn validity_8b_the_wall_rule() {
    let mut carried = parts_of(&creased(&[0.5, 0.75], &[]), [0.25, 0.5]);
    set_angle(&mut carried, [0.75, 0.5], V, 90.0);
    set_angle(&mut carried, [0.5, 0.5], V, 90.0);
    let state = admitted(carried.clone(), "carried to 90°");
    assert_eq!(state.parts().open.len(), 2);
    let corner = at(&state, [0.99, 0.01]);
    assert!(near(corner, [0.26, 0.01, 0.25], 1e-12), "{corner:?}");

    set_angle(&mut carried, [0.5, 0.5], V, 180.0);
    carried.order = sides(&carried, &[([0.6, 0.5], [0.4, 0.5], UP)]);
    assert_eq!(refused_placed(carried, "carried to 180°").code(), "wall");
    assert_eq!(
        refused_placed(
            mockup(180.0, Drawn::AsWritten),
            "the mockup's flap folded flat"
        )
        .code(),
        "wall"
    );
}

/// A 4:1 strip whose paper passes through its own root at a crease: the
/// root on the table left of x = 0.4, a wall standing on x = 0.4 (90°), a
/// panel coming back down from the wall's top (135°) to land its far crease
/// across the root's inside at x = 0.3, and the last panel hanging from that
/// crease straight down (45°); as drawn. Every crease is a valley.
fn through_the_root(drawn: Drawn) -> SpatialParts {
    let [width, height] = drawn.at([4.0, 1.0]);
    let sheet = Sheet::rectangle(width, height).unwrap_or_else(|e| panic!("{e}"));
    let mut state = State::flat(sheet, StartSide::Front).unwrap_or_else(|e| panic!("{e}"));
    // The panel off the wall's top is the wall's width (0.1) times √2 long,
    // so at 45° below level it comes down 0.1 to the table.
    let last = 0.5 + 0.1 * 2f64.sqrt();
    for c in [0.4, 0.5, last] {
        state = precrease(&state, &all(drawn.line(c), drawn.at([1.0, 0.1]), Valley)).state;
    }
    let mut parts = parts_of(&state, drawn.at([0.1, 0.1]));
    for (c, degrees) in [(0.4, 90.0), (0.5, 135.0), (last, 45.0)] {
        set_angle(&mut parts, drawn.at([c, 0.1]), V, degrees);
    }
    parts
}

/// Validity 8b's other arm: paper through paper that no order repairs
/// (Edit's `Fold3dCrossing`, here its `Transversal`: a crease through a
/// face). The last crease of [`through_the_root`] lies across the root's
/// inside, and neither of its two panels lies in the root's plane: one comes
/// down onto it from above, the other hangs on through it. No two faces lie
/// in one plane, so the empty order is the state's only one. Validity 1 to 8
/// pass it: no two creases share a folded line, so the chord check has no
/// chords to compare, and each panel meets the root only along its own
/// edge, so face against face sees a touch. Edit's forward constraints
/// refuse it, naming the crease and the root, and the oracle sees that
/// crease pass through the root.
#[test]
fn validity_8b_paper_through_paper_that_no_order_repairs() {
    for drawn in Drawn::BOTH {
        let case = format!("through the root, {drawn:?}");
        let parts = through_the_root(drawn);
        let placed = Admitted::new(parts.clone()).unwrap_or_else(|e| panic!("{case}: {e}"));
        assert_eq!(placed.planes().len(), 4, "{case}");
        assert!(placed.pairs().is_empty(), "{case}");
        let segments = gate_segments(&parts.sheet, &parts.vertices, &parts.creases, &parts.open)
            .unwrap_or_else(|| panic!("{case}: a crease with no vertex"));
        let admission = admit_with(&segments, 1, Fold3dTolerances::DEFAULT)
            .unwrap_or_else(|e| panic!("{case}: {e}"));
        let (index, _) = census_placement(&admission.placement, Fold3dTolerances::DEFAULT);
        let lines = folded_line_index(&admission.placement, &index, Fold3dTolerances::DEFAULT);
        assert_eq!(lines.coincident_groups, 0, "{case}: {lines:?}");
        let pose = |p: Point| {
            let f = parts
                .face_position(face_of(&parts, drawn.at(p)))
                .unwrap_or_else(|| unreachable!());
            placed.poses()[f]
        };
        // The last crease lands across the root at x = 0.3, and the last
        // panel hangs straight down from it, its front toward +x.
        let last = drawn.at([0.5 + 0.1 * 2f64.sqrt(), 0.1]);
        let hanging = pose([0.9, 0.1]);
        let on_root = hanging.apply2(last);
        assert!(
            near(on_root, drawn.image([0.3, 0.1, 0.0]), 1e-9),
            "{case}: {on_root:?}"
        );
        let normal = hanging.normal();
        assert!(
            near(normal, drawn.image([1.0, 0.0, 0.0]), 1e-9),
            "{case}: {normal:?}"
        );

        // The oracle sees the crease pass through the root, and nothing else.
        let crease = parts.creases[crease_through(&parts, last)].id;
        let root = face_of(&parts, drawn.at([0.1, 0.1]));
        let realised = oracle(placed.parts(), placed.poses(), placed.plane_of());
        assert!(
            matches!(
                realised.problems[..],
                [thick::Problem::Cross {
                    pieces: (thick::Piece::Hinge(e), thick::Piece::Face(f)),
                    ..
                }] if e == crease && f == root
            ),
            "{case}: {:?}",
            realised.problems
        );
        match refused_placed(parts, &case) {
            SpatialRefusal::Crossing {
                count,
                edges,
                faces,
            } => {
                assert_eq!(count, 1, "{case}");
                assert_eq!(edges, [crease], "{case}");
                assert_eq!(faces, [root], "{case}");
            }
            other => panic!("{case}: {other:?}"),
        }
    }
}

// ---------------------------------------------------------------------------
// The gate's spelling
// ---------------------------------------------------------------------------

/// Edit's 3D fold folds folding colours only. Spelled as `fold_cp_to_model`
/// spells a flat crease (an unassigned line), the four faces of a square
/// creased in four merge into one; spelled as the gate spells it (a coloured
/// crease at 0°), they stay four and match Fold's one to one.
#[test]
fn the_gates_spelling_keeps_the_face_map_one_to_one() {
    let flat = creased(&[0.5], &[0.5]);
    assert_eq!(flat.faces().len(), 4);
    let unassigned: Vec<_> = fold_cp_to_model(&flat)
        .line_segments
        .into_iter()
        .filter(|s| s.color.is_folding_line())
        .collect();
    let merged = admit(&unassigned, 1).unwrap_or_else(|e| panic!("{e}"));
    assert_eq!(merged.placement.rings.len(), 1);

    let parts = SpatialParts::from_state(&flat);
    let segments = gate_segments(&parts.sheet, &parts.vertices, &parts.creases, &parts.open)
        .unwrap_or_else(|| panic!("a crease with no vertex"));
    let traced = admit(&segments, 1).unwrap_or_else(|e| panic!("{e}"));
    assert_eq!(traced.placement.rings.len(), 4);
    let state = admitted(parts, "the creased square");
    assert_eq!(state.parts().faces.len(), 4);

    // And with a crease open among them.
    let mut raised = parts_of(&flat, [0.25, 0.25]);
    set_angle(&mut raised, [0.5, 0.25], V, 45.0);
    set_angle(&mut raised, [0.5, 0.75], V, 45.0);
    let state = admitted(raised, "the creased square, half raised");
    assert_eq!(state.parts().faces.len(), 4);
    assert_eq!(state.planes().len(), 2);
}

// ---------------------------------------------------------------------------
// Flat again
// ---------------------------------------------------------------------------

/// A flat result: the oracle realises it, on its own isometries.
fn flat_of(normalised: Normalised, case: &str) -> (State, Option<Pose>) {
    match normalised {
        Normalised::Flat { state, rebase } => {
            let poses: Vec<Pose> = state
                .faces()
                .iter()
                .map(|f| Pose::embed(&state.isometry(f.id).unwrap_or_default()))
                .collect();
            let planes = vec![0; poses.len()];
            let realised = oracle(&SpatialParts::from_state(&state), &poses, &planes);
            assert!(
                realised.is_clean(),
                "{case}: the oracle disagrees: {:?}",
                realised.problems
            );
            (state, rebase)
        }
        Normalised::Spatial(_) => panic!("{case}: still 3D"),
    }
}

/// A raised flap set back flat is the flat state: turned on to 180°, the
/// fold made directly; turned back to 0, the precrease. While open, it
/// stays 3D.
#[test]
fn a_raised_flap_set_back_flat_is_the_flat_state() {
    for (letter, direction) in [(V, Valley), (Mountain, Direction::Mountain)] {
        let raised = raised_half(letter, 90.0);
        match raised.clone().normalise(None) {
            Ok(Normalised::Spatial(state)) => {
                let realised = oracle(state.parts(), state.poses(), state.plane_of());
                assert!(realised.is_clean(), "{:?}", realised.problems);
                payload::checked(&state, "raised, normalised");
            }
            other => panic!("{letter:?}: {other:?}"),
        }

        let mut finished = raised.clone();
        set_angle(&mut finished, [0.5, 0.5], letter, 180.0);
        let toward = if letter == V { UP } else { [0.0, 0.0, -1.0] };
        finished.order = sides(&finished, &[([0.75, 0.5], [0.25, 0.5], toward)]);
        let (flat, rebase) = flat_of(
            finished.normalise(None).unwrap_or_else(|e| panic!("{e}")),
            "finished",
        );
        assert_eq!(rebase, None);
        let direct = fold(&square(), &all(x_eq(0.5), [1.0, 0.5], direction)).state;
        assert_eq!(
            flat.parts(),
            direct.parts(),
            "{letter:?}: the fold made directly"
        );

        let mut returned = raised;
        set_angle(&mut returned, [0.5, 0.5], letter, 0.0);
        let (flat, _) = flat_of(
            returned.normalise(None).unwrap_or_else(|e| panic!("{e}")),
            "returned",
        );
        let mut precreased = precrease(&square(), &all(x_eq(0.5), [1.0, 0.5], direction))
            .state
            .into_parts();
        precreased.root = flat.root();
        assert_eq!(*flat.parts(), precreased, "{letter:?}: the precrease");
    }
}

/// A flat state read as 3D parts and normalised is itself, to the bit.
#[test]
fn a_flat_state_normalises_to_itself() {
    for state in [kite(), creased(&[0.5], &[0.25, 0.75]), square().turn_over()] {
        let (flat, rebase) = flat_of(
            SpatialParts::from_state(&state)
                .normalise(None)
                .unwrap_or_else(|e| panic!("{e}")),
            "a flat state",
        );
        assert_eq!(rebase, None);
        assert_eq!(flat.parts(), state.parts());
    }
}

/// Every face's isometry in `a` is `shift` after its isometry in `b`, within
/// `tolerance` on its ring, matched by sheet point, and the two orders agree
/// on every pair.
fn same_up_to(a: &State, b: &State, shift: Isometry, tolerance: f64) {
    assert_eq!(a.faces().len(), b.faces().len());
    for face in a.faces() {
        let ring: Vec<Point> = face
            .ring
            .iter()
            .map(|v| a.vertices()[v.0 as usize])
            .collect();
        let inside = oristudio_geometry::convex::centroid(&ring).unwrap_or(ring[0]);
        let other = b.face_at(inside).unwrap_or_else(|| unreachable!());
        let (Some(ta), Some(tb)) = (a.isometry(face.id), b.isometry(other)) else {
            unreachable!()
        };
        let off = ta.distance_on(&shift.after(&tb), ring.iter().copied());
        assert!(off < tolerance, "face {}: {off}", face.id);
        for g in a.faces() {
            let g_inside = a.face_witness(g.id).unwrap_or_else(|| unreachable!());
            let g_other = b.face_at(g_inside).unwrap_or_else(|| unreachable!());
            assert_eq!(a.above(face.id, g.id), b.above(other, g_other));
        }
    }
    for crease in a.creases() {
        let [p, q] = crease.vertices.map(|v| a.vertices()[v.0 as usize]);
        let mid = [(p[0] + q[0]) / 2.0, (p[1] + q[1]) / 2.0];
        assert_eq!(b.crease_at(mid).map(|c| c.kind), Some(crease.kind));
    }
}

/// D5's flat result off the table: the right half stands at 90° as the root
/// (its front toward −x), and the left half is folded up flat against it,
/// front to front. Returns the parts and the root's pose.
fn folded_up_against_the_standing_half() -> (SpatialParts, Pose) {
    let standing = Pose::about_line([0.5, 0.0, 0.0], [0.0, -1.0, 0.0], 0.0, 1.0);
    let mut parts = parts_of(&creased(&[0.5], &[]), [0.75, 0.5]);
    parts.root_pose = standing;
    set_angle(&mut parts, [0.5, 0.5], V, 180.0);
    parts.order = sides(&parts, &[([0.25, 0.5], [0.75, 0.5], [-1.0, 0.0, 0.0])]);
    (parts, standing)
}

/// D5: when the paper that stayed still lies off the table, it keeps its
/// place, its plane becomes the table, and the side the step names faces
/// the viewer, at +z in an unturned view. The right half stands at 90° as
/// the root; the left half is folded up flat against it. With the left
/// half's front up, the result is the fold of the right half over the left,
/// moved half a side; with its back up, the fold of the left over the right.
/// Either way the re-base takes the standing half exactly to where its new
/// pose puts it.
#[test]
fn when_the_paper_that_stayed_lies_off_the_table_its_plane_becomes_the_table() {
    let (parts, standing) = folded_up_against_the_standing_half();
    let in_3d = admitted(parts.clone(), "folded up against the standing half");
    assert_eq!(in_3d.table(), None);
    let (left, right) = (face_of(&parts, [0.25, 0.5]), face_of(&parts, [0.75, 0.5]));

    assert_eq!(
        parts.clone().normalise(None).err().map(|e| e.code()),
        Some("needs_up")
    );
    let on_crease = Upward {
        on: [0.5, 0.5],
        side: UpSide::Front,
    };
    assert_eq!(
        parts
            .clone()
            .normalise(Some(on_crease))
            .err()
            .map(|e| e.code()),
        Some("up_not_in_face")
    );

    let shift = Isometry([1.0, 0.0, -0.5, 0.0, 1.0, 0.0]);
    for (side, moving) in [(UpSide::Front, [1.0, 0.5]), (UpSide::Back, [0.0, 0.5])] {
        let up = Upward {
            on: [0.25, 0.5],
            side,
        };
        let (flat, rebase) = flat_of(
            parts
                .clone()
                .normalise(Some(up))
                .unwrap_or_else(|e| panic!("{e}")),
            "re-based",
        );
        let rebase = rebase.unwrap_or_else(|| panic!("{side:?}: not re-based"));
        assert_eq!(
            flat.root(),
            right,
            "the paper that stayed is still the root"
        );
        assert_eq!(flat.front_up(left), Some(side == UpSide::Front));
        assert_eq!(flat.seen_front_up(left), Some(side == UpSide::Front));
        // The standing half keeps its place: the re-base takes its old pose
        // to its new one.
        let new = Pose::embed(&flat.isometry(right).unwrap_or_default());
        let points = [[0.6, 0.1], [0.9, 0.8], [0.5, 1.0]];
        assert!(rebase.compose(&standing).distance_on(&new, points) < 1e-15);
        let direct = fold(&square(), &all(x_eq(0.5), moving, Valley)).state;
        same_up_to(&flat, &direct, shift, 1e-12);
    }
}

/// D5 with the step's view turned over: `up` names the side that faces the
/// viewer, who now looks from −z, so that side comes to −z (plan, "Document
/// and compatibility": `up`). The state of the test above, seen turned over:
/// with the left half's front recorded, the result is the fold of the left
/// half over the right, moved half a side (what the unturned view gives for
/// its back); with its back, the fold of the right over the left. The view
/// is kept, and the standing half keeps its place.
#[test]
fn with_the_view_turned_over_the_recorded_side_comes_to_minus_z() {
    let (mut parts, standing) = folded_up_against_the_standing_half();
    parts.view = parts.view.turned_over();
    let (left, right) = (face_of(&parts, [0.25, 0.5]), face_of(&parts, [0.75, 0.5]));
    let shift = Isometry([1.0, 0.0, -0.5, 0.0, 1.0, 0.0]);
    for (side, moving) in [(UpSide::Front, [0.0, 0.5]), (UpSide::Back, [1.0, 0.5])] {
        let up = Upward {
            on: [0.25, 0.5],
            side,
        };
        let case = format!("turned over, up {side:?}");
        let (flat, rebase) = flat_of(
            parts
                .clone()
                .normalise(Some(up))
                .unwrap_or_else(|e| panic!("{case}: {e}")),
            &case,
        );
        let rebase = rebase.unwrap_or_else(|| panic!("{case}: not re-based"));
        assert_eq!(flat.view(), parts.view, "{case}: the view is kept");
        assert_eq!(flat.root(), right, "{case}");
        // The recorded side faces −z, which is toward the viewer.
        assert_eq!(flat.front_up(left), Some(side == UpSide::Back), "{case}");
        assert_eq!(
            flat.seen_front_up(left),
            Some(side == UpSide::Front),
            "{case}"
        );
        let new = Pose::embed(&flat.isometry(right).unwrap_or_default());
        let points = [[0.6, 0.1], [0.9, 0.8], [0.5, 1.0]];
        assert!(
            rebase.compose(&standing).distance_on(&new, points) < 1e-15,
            "{case}"
        );
        let direct = fold(&square(), &all(x_eq(0.5), moving, Valley)).state;
        same_up_to(&flat, &direct, shift, 1e-12);
    }
}

/// D12: whether paper lies on the table is one question, asked by Edit's
/// bars, of the 3D state's planes and of the root on its way back to flat.
/// The kite read in 3D and re-rooted at each face with the pose the 3D state
/// gives it, which is Edit's placement and not exact even on flat paper: the
/// 3D state finds the root on the table, and so does the return to flat,
/// which needs no `up`, reads none it is given, and makes the kite rooted at
/// that face, whose geometry is the 3D state's table view to the bit.
#[test]
fn a_root_edit_places_on_the_table_lies_on_it_flat_again() {
    let flat = kite();
    let spatial = admitted(SpatialParts::from_state(&flat), "the kite in 3D");
    let mut inexact = 0;
    for face in flat.faces() {
        let pose = spatial.pose(face.id).unwrap_or_else(|| unreachable!());
        inexact += usize::from(pose.restrict().is_none());
        let mut parts = SpatialParts::from_state(&flat);
        parts.root = face.id;
        parts.root_pose = pose;
        let again = admitted(parts.clone(), "re-rooted");
        assert_eq!(again.table(), Some(0));
        let table = &again.planes()[0];
        let on = flat.face_witness(face.id).unwrap_or_else(|| unreachable!());
        for side in [None, Some(UpSide::Front), Some(UpSide::Back)] {
            let up = side.map(|side| Upward { on, side });
            let case = format!("rooted at face {}, up {side:?}", face.id);
            let normalised = parts
                .clone()
                .normalise(up)
                .unwrap_or_else(|e| panic!("{case}: refused as {}: {e}", e.code()));
            let (state, rebase) = flat_of(normalised, &case);
            assert_eq!(rebase, None, "{case}");
            assert_eq!(state.root(), face.id, "{case}");
            same_up_to(&state, &flat, Isometry::IDENTITY, 1e-12);
            for g in state.faces() {
                let k = again.face_position(g.id).unwrap_or_else(|| unreachable!());
                assert_eq!(table.isometry(k), state.isometry(g.id), "{case}: {}", g.id);
            }
        }
    }
    assert!(inexact > 0, "Edit's placement of the kite is exact");
}

/// D5's re-base of paper lying level off the table: within Edit's angle bar,
/// level is level, so the turn that brings the recorded side up is the
/// half-turn about x however rounding tilts the paper, never a turn about an
/// axis the rounding picks. The square folded in half, lifted 0.5 and turned
/// face down, its root's front recorded up: tilted by 1e-9 rad about y or
/// not, it lands where it was folded, its front up.
#[test]
fn paper_lying_level_off_the_table_is_turned_over_about_x() {
    let folded = fold(&square(), &all(x_eq(0.5), [1.0, 0.5], Valley)).state;
    let face_down = Pose {
        t: [0.0, 0.0, 0.5],
        ..Pose::about_line([0.0; 3], [1.0, 0.0, 0.0], -1.0, 0.0)
    };
    let (sin, cos) = 1e-9f64.sin_cos();
    let tilt = Pose::about_line([0.0, 0.0, 0.5], [0.0, 1.0, 0.0], cos, sin);
    let up = Upward {
        on: folded
            .face_witness(folded.root())
            .unwrap_or_else(|| unreachable!()),
        side: UpSide::Front,
    };
    for (root_pose, case) in [
        (face_down, "face down"),
        (tilt.compose(&face_down), "face down, tilted by 1e-9 rad"),
    ] {
        let mut parts = SpatialParts::from_state(&folded);
        parts.root_pose = root_pose;
        let normalised = parts
            .normalise(Some(up))
            .unwrap_or_else(|e| panic!("{case}: {e}"));
        let (state, rebase) = flat_of(normalised, case);
        let rebase = rebase.unwrap_or_else(|| panic!("{case}: not re-based"));
        let points = [[0.1, 0.1], [0.4, 0.9]];
        let back = rebase.compose(&root_pose);
        assert!(
            back.distance_on(&Pose::IDENTITY, points) < 1e-8,
            "{case}: {rebase:?}"
        );
        same_up_to(&state, &folded, Isometry::IDENTITY, 1e-8);
    }
}

/// The level arm with the step's view turned over: the recorded side comes
/// to −z, toward the viewer, so paper is turned over about x only when that
/// side faces +z. The square folded in half and lifted 0.5, its root's front
/// recorded: lying face down, tilted by 1e-9 rad about y or not, it is only
/// lifted; lying face up, it is turned over about x. All three land one flat
/// state, the root's front toward the viewer.
#[test]
fn seen_turned_over_level_paper_is_turned_only_when_its_recorded_side_faces_plus_z() {
    let folded = fold(&square(), &all(x_eq(0.5), [1.0, 0.5], Valley)).state;
    let half_turn = Pose::about_line([0.0; 3], [1.0, 0.0, 0.0], -1.0, 0.0);
    let face_up = Pose {
        t: [0.0, 0.0, 0.5],
        ..Pose::IDENTITY
    };
    let face_down = Pose {
        t: [0.0, 0.0, 0.5],
        ..half_turn
    };
    let (sin, cos) = 1e-9f64.sin_cos();
    let tilt = Pose::about_line([0.0, 0.0, 0.5], [0.0, 1.0, 0.0], cos, sin);
    let up = Upward {
        on: folded
            .face_witness(folded.root())
            .unwrap_or_else(|| unreachable!()),
        side: UpSide::Front,
    };
    let mut landed = Vec::new();
    for (root_pose, turn, case) in [
        (face_down, Pose::IDENTITY, "face down"),
        (
            tilt.compose(&face_down),
            Pose::IDENTITY,
            "face down, tilted by 1e-9 rad",
        ),
        (face_up, half_turn, "face up"),
    ] {
        let mut parts = SpatialParts::from_state(&folded);
        parts.view = parts.view.turned_over();
        parts.root_pose = root_pose;
        let normalised = parts
            .normalise(Some(up))
            .unwrap_or_else(|e| panic!("{case}: {e}"));
        let (state, rebase) = flat_of(normalised, case);
        let rebase = rebase.unwrap_or_else(|| panic!("{case}: not re-based"));
        assert_eq!(rebase.r, turn.r, "{case}: the turn");
        assert!(state.view().flipped, "{case}: the view is kept");
        assert_eq!(state.front_up(state.root()), Some(false), "{case}");
        assert_eq!(state.seen_front_up(state.root()), Some(true), "{case}");
        landed.push(state);
    }
    assert_eq!(
        landed[2].parts(),
        landed[0].parts(),
        "turned or only lifted"
    );
    same_up_to(&landed[1], &landed[0], Isometry::IDENTITY, 1e-8);
}
