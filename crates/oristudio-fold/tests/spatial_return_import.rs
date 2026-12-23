//! Unfold to step and Import CP on 3D states
//! (`implementation-plans/fold-3d-folds.md`, "Unfold to step and Import CP on
//! 3D states", D5 and D6), on small crease patterns with angles built by
//! hand, as `spatial_state.rs` builds them: the 3D fold that would land them
//! is not in the engine yet.
//!
//! - Return ([`restore`]): from a 3D state to a flat step, which lands what
//!   the flat return lands from a flat state with the same creases; to a 3D
//!   step, from a 3D state and from a flat one, the newer creases at 0°; the
//!   refusals; and a flat return through [`restore`] is [`restore_pose`]'s.
//! - Import CP after a 3D state: a root standing off the table is re-based
//!   with each `up` and with the view turned over, a root on the table stays
//!   where it is, and a missing `up` is refused. Each lands exactly what the
//!   same import lands after a flat state whose root has the isometry the
//!   3D state's root lands with.
//! - A state turned in 3D (`implementation-plans/fold-3d-hold-still.md`): a
//!   return to it takes its tilt as it takes its view; a fold or a
//!   precrease from it that stays 3D keeps the tilt; and a fold that lands
//!   flat, or an import, after it is seen face-on, the nearest face-on view
//!   of its camera.
//!
//! Every 3D state is checked against the thick-layer oracle (`thick`), the
//! one judge that is not Edit, and has its scene's payload built and checked
//! (`payload`).

#![cfg(feature = "kernel")]

mod payload;
mod spatial_support;
mod support;
mod thick;

use oristudio_fold::isometry::Isometry;
use oristudio_fold::reversal::{ReturnRefusal, StateRef, restore, restore_pose};
use oristudio_fold::spatial::{Pose, Vec3};
use oristudio_fold::{
    Admitted, CompletionLimits, CreaseKind, CreasePatternInput, Direction, Extent, FaceId,
    FoldAngle, FoldParent, ImportRefusal, ImportTarget, ImportedPattern, Letter, Normalised, Sheet,
    Side, SideOrder, SpatialFolded, SpatialParts, SpatialRefusal, SpatialRefused, SpatialState,
    StartSide, State, Turn3d, UpSide, View,
};
use oristudio_geometry::{Line, convex};
use support::*;
use thick::dot;

use Direction::Valley;
use Letter::Valley as V;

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
/// anything between 0 and 180 opens it.
fn set_angle(parts: &mut SpatialParts, on: Point, letter: Letter, degrees: f64) {
    let k = crease_through(parts, on);
    let id = parts.creases[k].id;
    parts.open.remove(&id);
    parts.creases[k].kind = CreaseKind::Folded(letter);
    if degrees != 180.0 {
        let angle = FoldAngle::from_degrees(degrees).unwrap_or_else(|| panic!("{degrees}°"));
        parts.open.insert(id, angle);
    }
}

fn face_of(parts: &SpatialParts, p: Point) -> FaceId {
    parts
        .face_at(p)
        .unwrap_or_else(|| panic!("no face at {p:?}"))
}

/// The parts of a flat state, the root the face at `root` with the identity
/// pose, the order empty.
fn parts_of(state: &State, root: Point) -> SpatialParts {
    let mut parts = SpatialParts::from_state(state);
    parts.root = face_of(&parts, root);
    parts.root_pose = Pose::IDENTITY;
    parts.order = SideOrder::new();
    parts
}

/// The side that puts the face at sheet point `upper` on the `toward` side
/// of the face at `lower`, read on their placed normals.
fn sides(parts: &SpatialParts, stacks: &[(Point, Point, Vec3)]) -> SideOrder {
    let placed = Admitted::new(parts.clone()).unwrap_or_else(|e| panic!("{e}"));
    let normal = |p: Point| {
        let f = parts
            .face_position(face_of(parts, p))
            .unwrap_or_else(|| unreachable!());
        placed.poses()[f].normal()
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

/// The oracle realises the state, and its scene's payload holds.
fn realised(state: &SpatialState, case: &str) {
    let realised = thick::realise(state.parts(), state.poses(), state.plane_of());
    assert!(
        realised.is_clean(),
        "{case}: the oracle disagrees: {:?}",
        realised.problems
    );
    payload::checked(state, case);
}

/// A state the gate must make, and the oracle realise.
fn admitted(parts: SpatialParts, case: &str) -> SpatialState {
    let state = SpatialState::make(parts)
        .unwrap_or_else(|e| panic!("{case}: refused as {}: {e}", e.code()));
    realised(&state, case);
    state
}

/// The square with its right half raised 90° by a valley about x = 0.5:
/// rooted at the left half, on the table at the identity, or at the right
/// half, standing at the pose that puts the left half on the table.
fn raised_half(root_standing: bool) -> SpatialState {
    let mut parts = parts_of(&creased(&[0.5], &[]), [0.25, 0.5]);
    set_angle(&mut parts, [0.5, 0.5], V, 90.0);
    if root_standing {
        parts.root = face_of(&parts, [0.75, 0.5]);
        parts.root_pose = STANDING;
    }
    admitted(parts, "the raised half")
}

/// The right half standing on x = 0.5, its front toward −x: a quarter turn
/// about the line x = 0.5 directed along −y (exact, so the re-bases below
/// are too).
const STANDING: Pose = Pose {
    r: [[0.0, 0.0, -1.0], [0.0, 1.0, 0.0], [1.0, 0.0, 0.0]],
    t: [0.5, 0.0, -0.5],
};

/// The mockup's sheet (plan, Phase 0): the left edge folded flat to x = 0.25
/// over the base, a flap standing on x = 0.75 at 90°, and its edge strip
/// hinged on x = 0.875 folded in 90° toward the base; the base the root, on
/// the table.
fn mockup() -> SpatialState {
    let mut parts = parts_of(&creased(&[0.25, 0.75, 0.875], &[]), [0.5, 0.5]);
    set_angle(&mut parts, [0.25, 0.5], V, 180.0);
    set_angle(&mut parts, [0.75, 0.5], V, 90.0);
    set_angle(&mut parts, [0.875, 0.5], V, 90.0);
    parts.order = sides(&parts, &[([0.1, 0.5], [0.4, 0.5], [0.0, 0.0, 1.0])]);
    admitted(parts, "the mockup")
}

/// The mockup's creases with y = 0.5 precreased across them (flat), and that
/// state with its top half raised 45° about y = 0.5, every other crease at
/// 0°: one of each, with the same faces, creases and step.
fn newer_crease() -> (State, SpatialState) {
    let flat = creased(&[0.25, 0.75, 0.875], &[0.5]);
    let mut parts = parts_of(&flat, [0.5, 0.25]);
    for x in [0.1, 0.5, 0.8, 0.95] {
        set_angle(&mut parts, [x, 0.5], V, 45.0);
    }
    (flat, admitted(parts, "the top half raised 45°"))
}

fn centroid_of(ring: &[Point]) -> Point {
    convex::centroid(ring).unwrap_or_else(|| unreachable!())
}

/// The sheet polygon of the face at position `f`.
fn sheet_ring(parts: &SpatialParts, f: usize) -> Vec<Point> {
    parts.faces[f]
        .ring
        .iter()
        .map(|v| parts.vertices[v.0 as usize])
        .collect()
}

fn ring_of(state: &State, face: FaceId) -> Vec<Point> {
    state
        .face(face)
        .unwrap_or_else(|| unreachable!())
        .ring
        .iter()
        .map(|v| state.vertices()[v.0 as usize])
        .collect()
}

fn flat_of(normalised: Normalised, case: &str) -> State {
    match normalised {
        Normalised::Flat {
            state,
            rebase: None,
        } => {
            assert_valid(&state);
            state
        }
        other => panic!("{case}: {other:?}"),
    }
}

/// `actual` has `target`'s pose: every face at the isometry of the target
/// face its material belongs to, every pair in their order, and the view.
fn assert_pose(actual: &State, target: &State) {
    assert_valid(actual);
    assert_eq!(actual.view(), target.view());
    let source = |f: FaceId| face(target, centroid_of(&ring_of(actual, f)));
    for f in actual.faces() {
        let ring = ring_of(actual, f.id);
        let (Some(a), Some(t)) = (actual.isometry(f.id), target.isometry(source(f.id))) else {
            unreachable!()
        };
        assert!(a.distance_on(&t, ring) < 1e-9, "face {}", f.id);
    }
    for (pair, above) in actual.order().pairs() {
        assert_eq!(
            above,
            target.order().above(source(pair.lo()), source(pair.hi()))
        );
    }
}

// ---------------------------------------------------------------------------
// Unfold to step
// ---------------------------------------------------------------------------

/// From a 3D state to a flat step: the mockup, raised from the precreased
/// square with its left edge folded over, returns to that flat state and to
/// the square. Return reads only a 3D state's creases, faces and marks, so
/// each lands exactly what the flat return lands from the precreased square,
/// whose creases are the mockup's: the creases it raised stay, at 0°,
/// remembering their letters.
#[test]
fn from_a_3d_state_to_a_flat_step() {
    let sheet = square();
    let precreased = creased(&[0.25, 0.75, 0.875], &[]);
    let edge_over = fold(&precreased, &all(x_eq(0.25), [0.1, 0.5], Valley)).state;
    let raised = mockup();
    assert_eq!(raised.parts().step, precreased.step());

    // The left edge's crease is folded where the target folds it, and flat,
    // remembering its letter, on the square, which has none.
    for (target, history, flat_history, edge, case) in [
        (
            &edge_over,
            vec![StateRef::Flat(&edge_over), StateRef::Spatial(&raised)],
            vec![&edge_over, &precreased],
            CreaseKind::Folded(V),
            "to the edge folded over",
        ),
        (
            &sheet,
            vec![
                StateRef::Flat(&sheet),
                StateRef::Flat(&precreased),
                StateRef::Flat(&edge_over),
                StateRef::Spatial(&raised),
            ],
            vec![&sheet, &precreased, &edge_over, &precreased],
            CreaseKind::Flat(V),
            "to the square",
        ),
    ] {
        let restored = restore(StateRef::Spatial(&raised), StateRef::Flat(target), &history)
            .unwrap_or_else(|e| panic!("{case}: {} {e}", e.code()));
        let returned = flat_of(restored.state, case);
        assert_pose(&returned, target);
        let from_flat = restore_pose(&precreased, target, &flat_history)
            .unwrap_or_else(|e| panic!("{case}: {e}"));
        assert_eq!(returned.parts(), from_flat.state.parts(), "{case}");
        assert_eq!(
            restored.report.material, from_flat.report.material,
            "{case}"
        );
        // The raised creases stay, flat, remembering their letters.
        for x in [0.75, 0.875] {
            assert_eq!(kind_at(&returned, [x, 0.5]), CreaseKind::Flat(V), "{case}");
        }
        assert_eq!(kind_at(&returned, [0.25, 0.5]), edge, "{case}");
        assert_eq!(returned.step(), raised.parts().step + 1, "{case}");
    }
}

/// The signed angle of the crease through `p`, in units of 1e-7°.
fn signed_units(state: &SpatialState, p: Point) -> i64 {
    let parts = state.parts();
    let crease = &parts.creases[crease_through(parts, p)];
    oristudio_fold::spatial::signed_units(crease, &parts.open)
        .unwrap_or_else(|| panic!("the border at {p:?}"))
}

/// To a 3D step, the newer creases at 0°: the mockup, then y = 0.5
/// precreased across the paper and the top half raised 45°, returns to the
/// mockup. The result is the mockup's pose, a 3D state of eight faces: each
/// crease along one of the mockup's folds at its angle, the newer crease's
/// pieces flat remembering their letter, the mockup's order carried onto
/// both halves of each stack, rooted in the mockup's root at its pose. From
/// the flat precrease before the raise it is the same state.
#[test]
fn to_a_3d_step_the_newer_creases_stay_at_0() {
    let target = mockup();
    let (precreased, raised) = newer_crease();
    let goal = target.parts();
    let from_3d = restore(
        StateRef::Spatial(&raised),
        StateRef::Spatial(&target),
        &[
            StateRef::Spatial(&target),
            StateRef::Flat(&precreased),
            StateRef::Spatial(&raised),
        ],
    )
    .unwrap_or_else(|e| panic!("{} {e}", e.code()));
    let Normalised::Spatial(state) = from_3d.state else {
        panic!("not 3D: {:?}", from_3d.state)
    };
    realised(&state, "returned to the mockup");
    let parts = state.parts();
    assert_eq!(parts.faces.len(), 8);
    assert_eq!(parts.view, goal.view);
    assert_eq!(parts.step, raised.parts().step + 1);

    // Each crease along one of the mockup's folds at its angle; the newer
    // crease's pieces at 0°, remembering their letter.
    let full = i64::from(FoldAngle::FULL_UNITS);
    for y in [0.25, 0.75] {
        assert_eq!(signed_units(&state, [0.25, y]), full);
        assert_eq!(signed_units(&state, [0.75, y]), 900_000_000);
        assert_eq!(signed_units(&state, [0.875, y]), 900_000_000);
    }
    assert_eq!(parts.open.len(), 4);
    for x in [0.1, 0.5, 0.8, 0.95] {
        let crease = &parts.creases[crease_through(parts, [x, 0.5])];
        assert_eq!(crease.kind, CreaseKind::Flat(V), "y = 0.5 at x = {x}");
    }

    // The mockup's pose: every face where the mockup has its material, the
    // root inside the mockup's root at its pose to the bit.
    for (id, owner) in &from_3d.report.material {
        let f = parts.face_position(*id).unwrap_or_else(|| unreachable!());
        let ring = sheet_ring(parts, f);
        assert_eq!(target.face_at(centroid_of(&ring)), Some(*owner));
        let (Some(placed), Some(there)) = (state.pose(*id), target.pose(*owner)) else {
            unreachable!()
        };
        assert!(placed.distance_on(&there, ring) < 1e-9, "face {id}");
    }
    let root = parts
        .face_position(parts.root)
        .unwrap_or_else(|| unreachable!());
    let root_ring = sheet_ring(parts, root);
    assert_eq!(target.face_at(centroid_of(&root_ring)), Some(goal.root));
    assert_eq!(parts.root_pose, goal.root_pose);
    assert!(state.table().is_some(), "the base lies on the table");

    // The mockup's one stack, the left edge over the base, on both halves.
    assert_eq!(parts.order.len(), 2);
    for y in [0.25, 0.75] {
        let (edge, base) = (face_of(parts, [0.1, y]), face_of(parts, [0.4, y]));
        let same_facing = dot(
            state.pose(edge).unwrap_or(Pose::IDENTITY).normal(),
            state.pose(base).unwrap_or(Pose::IDENTITY).normal(),
        ) > 0.0;
        let (target_edge, target_base) = (face_of(goal, [0.1, 0.5]), face_of(goal, [0.4, 0.5]));
        assert_eq!(
            parts.order.side(edge, base, same_facing),
            goal.order.side(target_edge, target_base, same_facing),
            "y = {y}"
        );
        assert!(
            parts.order.side(edge, base, same_facing).is_some(),
            "y = {y}"
        );
    }
    assert_eq!(
        from_3d.report.retained_creases,
        parts
            .creases
            .iter()
            .filter(|c| c.kind != CreaseKind::Border)
            .count()
    );

    // From the flat precrease before the raise: the same state.
    let from_flat = restore(
        StateRef::Flat(&precreased),
        StateRef::Spatial(&target),
        &[StateRef::Spatial(&target), StateRef::Flat(&precreased)],
    )
    .unwrap_or_else(|e| panic!("{} {e}", e.code()));
    let Normalised::Spatial(again) = from_flat.state else {
        panic!("not 3D")
    };
    assert_eq!(again.parts(), state.parts(), "from the flat precrease");
}

/// A 3D return refuses as the flat one does, with its codes: a target or a
/// history state on another sheet, and the 3D state's gate's own refusal,
/// here of a target with no open crease whose root lies off the table, which
/// the return lands flat and so needs a side to bring up.
#[test]
fn a_3d_return_refuses_with_typed_refusals() {
    let raised = raised_half(false);
    let rectangle = {
        let sheet = Sheet::rectangle(2.0, 1.0).unwrap_or_else(|e| panic!("{e}"));
        let flat = State::flat(sheet, StartSide::Front).unwrap_or_else(|e| panic!("{e}"));
        let flat = precrease(&flat, &all(x_eq(0.5), [1.0, 0.25], Valley)).state;
        let mut parts = parts_of(&flat, [0.25, 0.25]);
        set_angle(&mut parts, [0.5, 0.25], V, 90.0);
        admitted(parts, "a raised half of a rectangle")
    };
    let refusal = |current: StateRef<'_>, target: StateRef<'_>, history: &[StateRef<'_>]| {
        restore(current, target, history).err().map(|e| e.code())
    };
    let here = StateRef::Spatial(&raised);
    let there = StateRef::Spatial(&rectangle);
    assert_eq!(
        refusal(here, there, &[there, here]),
        Some("return_sheet_mismatch")
    );
    assert_eq!(
        refusal(here, here, &[here, there, here]),
        Some("return_sheet_mismatch")
    );

    // A flat state read in 3D as a target lands flat: where its root lies on
    // the table, as the flat return lands the flat state; lifted off it, it
    // has no side to bring up.
    let precreased = creased(&[0.5], &[]);
    let on_table = admitted(SpatialParts::from_state(&precreased), "flat in 3D");
    let restored = restore(
        StateRef::Flat(&precreased),
        StateRef::Spatial(&on_table),
        &[StateRef::Spatial(&on_table), StateRef::Flat(&precreased)],
    )
    .unwrap_or_else(|e| panic!("{} {e}", e.code()));
    assert_pose(&flat_of(restored.state, "flat in 3D"), &precreased);
    let mut lifted = SpatialParts::from_state(&precreased);
    lifted.root_pose.t[2] = 0.5;
    let lifted = admitted(lifted, "flat in 3D, lifted");
    match restore(
        StateRef::Flat(&precreased),
        StateRef::Spatial(&lifted),
        &[StateRef::Spatial(&lifted), StateRef::Flat(&precreased)],
    ) {
        Err(refusal @ ReturnRefusal::Spatial(SpatialRefusal::NeedsUp)) => {
            assert_eq!(refusal.code(), "return_invalid_state");
        }
        other => panic!("{other:?}"),
    }
}

/// The flat return through [`restore`] is [`restore_pose`]'s, to the bit,
/// with nothing re-based: the book and the quarter fold of
/// `tests/reversal.rs`, each way.
#[test]
fn a_flat_return_through_restore_is_restore_poses() {
    for side in [StartSide::Front, StartSide::Back] {
        let sheet = State::flat(Sheet::square(), side).unwrap_or_else(|e| panic!("{e}"));
        let book = fold(&sheet, &all(x_eq(0.5), [0.75, 0.5], Valley)).state;
        let quarter = fold(&book, &all(y_eq(0.5), [0.25, 0.75], Direction::Mountain)).state;
        for (current, target, history) in [
            (&quarter, &book, vec![&sheet, &book, &quarter]),
            (&quarter, &sheet, vec![&sheet, &book, &quarter]),
            (&book, &quarter, vec![&sheet, &book, &quarter, &book]),
        ] {
            let flat = restore_pose(current, target, &history).unwrap_or_else(|e| panic!("{e}"));
            let refs: Vec<StateRef<'_>> = history.iter().map(|&s| StateRef::Flat(s)).collect();
            let either =
                restore(current.into(), target.into(), &refs).unwrap_or_else(|e| panic!("{e}"));
            let state = flat_of(either.state, "through restore");
            assert_eq!(state.parts(), flat.state.parts());
            assert_eq!(either.report.material, flat.report.material);
            assert_eq!(either.report.retained_creases, flat.report.retained_creases);
            assert_eq!(either.report.retained_marks, flat.report.retained_marks);
        }
    }
}

// ---------------------------------------------------------------------------
// Import CP
// ---------------------------------------------------------------------------

/// The square folded at x = 0.4, as a crease pattern to import.
fn pattern() -> CreasePatternInput {
    CreasePatternInput::of_state(&fold(&square(), &all(x_eq(0.4), [0.1, 0.5], Valley)).state)
}

/// The pattern's only order, as a state.
fn only_state(pattern: &ImportedPattern) -> State {
    let completions = pattern
        .complete(&CompletionLimits::default())
        .unwrap_or_else(|e| panic!("{} {e}", e.code()));
    assert!(
        completions.is_unique(),
        "{} orders",
        completions.count().orders
    );
    let order = completions
        .order(&vec![0; completions.components().len()])
        .unwrap_or_default();
    pattern
        .state(order)
        .unwrap_or_else(|e| panic!("{} {e}", e.code()))
}

/// The pattern imported after the flat precrease at x = 0.5, rooted at the
/// face at `root` with `isometry`, in `parent`'s view and at its step: what
/// an import after `parent` lands when its root lands there.
fn after_flat(parent: &SpatialState, root: Point, isometry: Isometry) -> State {
    after_flat_seen(parent.parts().view, parent.parts().step, root, isometry)
}

/// [`after_flat`] after a parent seen in `view`, at `step`.
fn after_flat_seen(view: View, step: u32, root: Point, isometry: Isometry) -> State {
    let precreased = creased(&[0.5], &[]);
    let root = face(&precreased, root);
    let mut parts = precreased.into_parts();
    parts.root = root;
    parts.root_isometry = isometry;
    parts.view = view;
    parts.step = step;
    let flat = State::make(parts).unwrap_or_else(|e| panic!("{e}"));
    only_state(
        &ImportedPattern::new(&pattern(), ImportTarget::After(&flat))
            .unwrap_or_else(|e| panic!("{} {e}", e.code())),
    )
}

/// The right half moved onto [0, 0.5], its front up.
const SHIFTED: Isometry = Isometry([1.0, 0.0, -0.5, 0.0, 1.0, 0.0]);
/// The right half turned over onto [−0.5, 0], its back up.
const MIRRORED: Isometry = Isometry([-1.0, 0.0, 0.5, 0.0, 1.0, 0.0]);

/// D5 and D6: after a 3D state whose root stands off the table, the root
/// keeps its place and its plane becomes the table, the side `up` names
/// toward the viewer — +z, or −z with the view turned over — by the least
/// turn, then a lift. The right half stands on x = 0.5 as the root, its
/// front toward −x: its front brought to +z moves it onto [0, 0.5] front up,
/// its back brought up turns it onto [−0.5, 0]. The import then lands what
/// it lands after a flat state rooted there, and the re-base takes the
/// standing half to where its new isometry puts it. Without `up` it is
/// refused.
#[test]
fn after_a_3d_state_whose_root_stands_its_plane_becomes_the_table() {
    let standing = raised_half(true);
    let parts = standing.parts();
    let root_position = parts
        .face_position(parts.root)
        .unwrap_or_else(|| unreachable!());
    assert!(
        standing.table().is_some(),
        "the left half lies on the table"
    );
    assert_ne!(standing.table(), Some(standing.plane_of()[root_position]));
    let root_ring = sheet_ring(parts, root_position);
    let turned = {
        let mut parts = parts.clone();
        parts.view = parts.view.turned_over();
        admitted(parts, "seen turned over")
    };
    for (parent, side, expected, front_up) in [
        (&standing, UpSide::Front, SHIFTED, true),
        (&standing, UpSide::Back, MIRRORED, false),
        (&turned, UpSide::Front, MIRRORED, false),
        (&turned, UpSide::Back, SHIFTED, true),
    ] {
        let case = format!("turned over {}, up {side:?}", parent.parts().view.flipped);
        let pattern = ImportedPattern::new(
            &pattern(),
            ImportTarget::AfterSpatial {
                state: parent,
                up: Some(side),
            },
        )
        .unwrap_or_else(|e| panic!("{case}: {} {e}", e.code()));
        let landed = only_state(&pattern);
        assert_valid(&landed);
        assert_eq!(landed.view(), parent.parts().view, "{case}");
        assert_eq!(landed.step(), parent.parts().step + 1, "{case}");

        // The root continues the 3D state's, where the re-base put it.
        let root = landed.root();
        assert_eq!(landed.face_at([0.75, 0.5]), Some(root), "{case}");
        let isometry = landed.isometry(root).unwrap_or_default();
        assert!(
            isometry.distance_on(&expected, ring_of(&landed, root)) < 1e-12,
            "{case}: {isometry:?}"
        );
        assert_eq!(landed.front_up(root), Some(front_up), "{case}");
        assert_eq!(
            landed.seen_front_up(root),
            Some(side == UpSide::Front),
            "{case}: the recorded side faces the viewer"
        );
        let rebase = pattern
            .rebase()
            .unwrap_or_else(|| panic!("{case}: not re-based"));
        let kept = rebase.compose(&STANDING);
        assert!(
            kept.distance_on(&Pose::embed(&isometry), root_ring.iter().copied()) < 1e-12,
            "{case}: the standing half moved"
        );

        // What the import lands after a flat state rooted there.
        assert_eq!(
            landed.parts(),
            after_flat(parent, [0.75, 0.5], isometry).parts(),
            "{case}"
        );
    }

    assert_eq!(
        ImportedPattern::new(
            &pattern(),
            ImportTarget::AfterSpatial {
                state: &standing,
                up: None,
            },
        )
        .err(),
        Some(ImportRefusal::NeedsUp)
    );
    assert_eq!(ImportRefusal::NeedsUp.code(), "import_needs_up");
}

/// After a 3D state whose root lies on the table, the root stays where it
/// is and `up` is not read: the import lands what it lands after the flat
/// precrease rooted at the left half, whatever side is given, with nothing
/// re-based.
#[test]
fn after_a_3d_state_whose_root_lies_on_the_table_it_stays() {
    let raised = raised_half(false);
    let expected = after_flat(&raised, [0.25, 0.5], Isometry::IDENTITY);
    for up in [None, Some(UpSide::Front), Some(UpSide::Back)] {
        let pattern = ImportedPattern::new(
            &pattern(),
            ImportTarget::AfterSpatial { state: &raised, up },
        )
        .unwrap_or_else(|e| panic!("{up:?}: {} {e}", e.code()));
        assert_eq!(pattern.rebase(), None, "{up:?}");
        let landed = only_state(&pattern);
        assert_eq!(landed.parts(), expected.parts(), "{up:?}");
        assert_eq!(landed.isometry(landed.root()), Some(Isometry::IDENTITY));
    }
}

/// An import after a flat state is re-based by nothing.
#[test]
fn after_a_flat_state_nothing_is_rebased() {
    let pattern = ImportedPattern::new(&pattern(), ImportTarget::After(&creased(&[0.5], &[])))
        .unwrap_or_else(|e| panic!("{} {e}", e.code()));
    assert_eq!(pattern.rebase(), None);
}

// ---------------------------------------------------------------------------
// A state turned in 3D
// ---------------------------------------------------------------------------

/// A 3D turn by `front_back`, `left_right` and `spin` degrees, about the
/// table's axes. The turns below are stage 1–4's re-expressed in them
/// (`implementation-plans/fold-3d-hold-still.md` §15), so each is the
/// rotation it was: spin 150 is left/right 150, and a turn with two angles
/// about axes that no longer nest the same way is read back from its matrix
/// ([`TABLE_20_30_40`], [`TABLE_30_M20_40`]).
fn turn_3d(front_back: f64, left_right: f64, spin: f64) -> Turn3d {
    Turn3d::new(front_back, left_right, spin)
        .unwrap_or_else(|| panic!("no turn {front_back} {left_right} {spin}"))
}

/// Stage 1–4's (20, 30, 40) in the table's angles.
const TABLE_20_30_40: [f64; 3] = [-2.760_476, 33.825_845, -37.004_502];

/// Stage 1–4's (30, −20, 40) in the table's angles.
const TABLE_30_M20_40: [f64; 3] = [46.012_895, 37.158_554, 25.413_767];

/// A turn from its three table angles.
fn turn_of([front_back, left_right, spin]: [f64; 3]) -> Turn3d {
    turn_3d(front_back, left_right, spin)
}

fn turned(state: &SpatialState, by: Turn3d) -> SpatialState {
    state
        .turned_3d(by)
        .unwrap_or_else(|e| panic!("{by:?}: {} {e}", e.code()))
}

fn spatial_of(normalised: Normalised, case: &str) -> SpatialState {
    match normalised {
        Normalised::Spatial(state) => state,
        other => panic!("{case}: not 3D: {other:?}"),
    }
}

/// Unfold to takes the goal's tilt by the rule it takes the goal's view: a
/// return to a step turned in 3D is seen as that step was, its paper what a
/// return to the same step unturned lands, since a turn moves no face; a
/// return from a turned state to a step never turned has no tilt.
#[test]
fn a_return_to_a_3d_step_takes_its_tilt() {
    let (precreased, raised) = newer_crease();
    let by = turn_of(TABLE_30_M20_40);
    let unturned = mockup();
    let target = turned(&unturned, by);
    assert!(target.parts().tilt.is_some());

    let to_turned = restore(
        StateRef::Spatial(&raised),
        StateRef::Spatial(&target),
        &[
            StateRef::Spatial(&target),
            StateRef::Flat(&precreased),
            StateRef::Spatial(&raised),
        ],
    )
    .unwrap_or_else(|e| panic!("{} {e}", e.code()));
    let state = spatial_of(to_turned.state, "to the turned step");
    assert_eq!(state.parts().view, target.parts().view);
    assert_eq!(state.parts().tilt, target.parts().tilt);
    assert_eq!(state.parts().home(), target.parts().home());

    let to_unturned = restore(
        StateRef::Spatial(&raised),
        StateRef::Spatial(&unturned),
        &[
            StateRef::Spatial(&unturned),
            StateRef::Flat(&precreased),
            StateRef::Spatial(&raised),
        ],
    )
    .unwrap_or_else(|e| panic!("{} {e}", e.code()));
    let mut seen = spatial_of(to_unturned.state, "to the step unturned")
        .parts()
        .clone();
    assert_eq!(seen.tilt, None);
    seen.tilt = target.parts().tilt;
    assert_eq!(state.parts(), &seen, "a turn moves no face");

    // From a turned state to a step never turned: no tilt.
    let turned_raised = turned(&raised, by);
    let back = restore(
        StateRef::Spatial(&turned_raised),
        StateRef::Spatial(&unturned),
        &[
            StateRef::Spatial(&unturned),
            StateRef::Flat(&precreased),
            StateRef::Spatial(&raised),
            StateRef::Spatial(&turned_raised),
        ],
    )
    .unwrap_or_else(|e| panic!("{} {e}", e.code()));
    let back = spatial_of(back.state, "from the turned state");
    assert_eq!(back.parts().tilt, None);
    assert_eq!(back.parts().view, unturned.parts().view);
}

/// After a state turned in 3D the import is seen face-on: in the nearest
/// face-on view of the turned camera, with no tilt, landing what it lands
/// after the unturned state seen that way. A root on the table stays there,
/// seen from above or, turned past edge-on, from below, with nothing
/// re-based; a standing root's plane becomes the table with `up` read in
/// the face-on view, so a turn that shows the model from behind lands it as
/// Turn over does (`after_a_3d_state_whose_root_stands_its_plane_becomes_the_table`).
#[test]
fn after_a_state_turned_in_3d_the_import_is_seen_face_on() {
    let raised = raised_half(false);
    for (by, from_below) in [
        (turn_3d(20.0, 0.0, -30.0), false),
        (turn_3d(0.0, 150.0, 0.0), true),
    ] {
        let tilted = turned(&raised, by);
        let face_on = tilted.parts().face_on_view();
        assert_eq!(face_on.flipped, from_below, "{by:?}");
        let pattern = ImportedPattern::new(
            &pattern(),
            ImportTarget::AfterSpatial {
                state: &tilted,
                up: None,
            },
        )
        .unwrap_or_else(|e| panic!("{by:?}: {} {e}", e.code()));
        assert_eq!(pattern.rebase(), None, "{by:?}");
        let landed = only_state(&pattern);
        assert_eq!(landed.view(), face_on, "{by:?}");
        assert_eq!(landed.step(), tilted.parts().step + 1, "{by:?}");
        let expected = after_flat_seen(
            face_on,
            tilted.parts().step,
            [0.25, 0.5],
            Isometry::IDENTITY,
        );
        assert_eq!(landed.parts(), expected.parts(), "{by:?}");
    }

    let standing = raised_half(true);
    let tilted = turned(&standing, turn_3d(0.0, 150.0, 0.0));
    let face_on = tilted.parts().face_on_view();
    assert!(face_on.flipped, "seen from behind");
    for (side, expected, front_up) in [
        (UpSide::Front, MIRRORED, false),
        (UpSide::Back, SHIFTED, true),
    ] {
        let pattern = ImportedPattern::new(
            &pattern(),
            ImportTarget::AfterSpatial {
                state: &tilted,
                up: Some(side),
            },
        )
        .unwrap_or_else(|e| panic!("{side:?}: {} {e}", e.code()));
        let landed = only_state(&pattern);
        assert_eq!(landed.view(), face_on, "{side:?}");
        let root = landed.root();
        assert_eq!(landed.face_at([0.75, 0.5]), Some(root), "{side:?}");
        let isometry = landed.isometry(root).unwrap_or_default();
        assert!(
            isometry.distance_on(&expected, ring_of(&landed, root)) < 1e-12,
            "{side:?}: {isometry:?}"
        );
        assert_eq!(landed.front_up(root), Some(front_up), "{side:?}");
        let expected = after_flat_seen(face_on, tilted.parts().step, [0.75, 0.5], isometry);
        assert_eq!(landed.parts(), expected.parts(), "{side:?}");
    }
}

/// The line `x = c` read in the plane of the face at `on`, and the side the
/// sheet point `moving` is on.
fn x_in_plane(state: &SpatialState, on: Point, c: f64, moving: Point) -> (Line, Side) {
    spatial_support::plane_line(FoldParent::Spatial(state), on, [c, 0.0], [c, 1.0], moving)
}

/// The 3D state a fold or a precrease lands, realised by the oracle.
fn stays_3d(landed: Result<SpatialFolded, SpatialRefused>, case: &str) -> SpatialState {
    let folded = landed.unwrap_or_else(|e| panic!("{case}: {} {e}", e.code()));
    spatial_support::spatial(folded, case)
}

/// What `make` lands from `model` turned in 3D by `by` keeps the turned
/// camera, tilt and all, and its paper is what `make` lands from `model`
/// unturned but numbered as the turn's step: a turn moves no face. Returns
/// the state landed from the turned model.
fn keeps_the_tilt(
    model: &SpatialState,
    by: Turn3d,
    make: impl Fn(&SpatialState, &str) -> SpatialState,
) -> SpatialState {
    let tilted = turned(model, by);
    let camera = tilted.parts();
    assert!(camera.tilt.is_some());
    let state = make(&tilted, "turned");
    assert_eq!(state.parts().view, camera.view);
    assert_eq!(state.parts().tilt, camera.tilt);
    assert_eq!(state.parts().home(), camera.home());
    let unturned = make(
        &model.with_view(model.parts().view, camera.step),
        "unturned",
    );
    let mut seen = unturned.parts().clone();
    assert_eq!(seen.tilt, None);
    seen.tilt = camera.tilt;
    assert_eq!(state.parts(), &seen, "a turn moves no face");
    state
}

/// A fold from a state turned in 3D that stays 3D keeps the camera it was
/// made from, tilt and all: the model is seen as it was. On the raised half
/// turned, the strip short of x = 0.25 on the table is raised 45°.
#[test]
fn a_fold_from_a_state_turned_in_3d_that_stays_3d_keeps_the_tilt() {
    let raised = raised_half(false);
    let on = [0.375, 0.5];
    let op = spatial_support::op_in(on, x_in_plane(&raised, on, 0.25, [0.1, 0.5]), V, 45.0);
    let state = keeps_the_tilt(&raised, turn_of(TABLE_20_30_40), |parent, case| {
        stays_3d(FoldParent::Spatial(parent).fold(&op), case)
    });
    assert_eq!(state.parts().open.len(), 2, "the half still stands");
}

/// A precrease of a state turned in 3D keeps its camera, tilt and all, as a
/// fold that stays 3D does, and creases what it creases on the state
/// unturned: on the raised half turned, x = 0.25 across the half on the
/// table, flat.
#[test]
fn a_precrease_of_a_state_turned_in_3d_keeps_the_tilt() {
    let raised = raised_half(false);
    let on = [0.375, 0.5];
    let op = spatial_support::op_in(on, x_in_plane(&raised, on, 0.25, [0.1, 0.5]), V, 180.0);
    let state = keeps_the_tilt(&raised, turn_of(TABLE_20_30_40), |parent, case| {
        stays_3d(parent.precrease(&op, &Extent::Whole), case)
    });
    let parts = state.parts();
    let made = &parts.creases[crease_through(parts, [0.25, 0.5])];
    assert_eq!(made.kind, CreaseKind::Flat(V));
    assert_eq!(parts.open.len(), 1, "only the half stands");
}

/// A fold from a state turned in 3D that lands flat is seen face-on, as an
/// import after it is: in the nearest face-on view of the turned camera,
/// with no tilt (a flat state keeps none), landing what the same fold lands
/// from the unturned state seen in that view. The standing root, turned to
/// be seen from behind, has the half on the table folded up flat against
/// it (D5): each `up` is read in the face-on view, so the side of the
/// reference face it names faces the viewer, who looks from below.
#[test]
fn a_fold_from_a_state_turned_in_3d_that_lands_flat_is_seen_face_on() {
    let standing = raised_half(true);
    let tilted = turned(&standing, turn_3d(0.0, 150.0, 0.0));
    let face_on = tilted.parts().face_on_view();
    assert!(face_on.flipped, "seen from behind");
    assert!(!standing.parts().view.flipped);
    let seen = standing.with_view(face_on, tilted.parts().step);
    let on = [0.25, 0.5];
    let line = x_in_plane(&tilted, on, 0.5, on);
    for side in [UpSide::Front, UpSide::Back] {
        let op = spatial_support::op_in(on, line, V, 90.0).with_up(side);
        let fold = |parent: &SpatialState, case: &str| {
            spatial_support::flat(
                spatial_support::folded(FoldParent::Spatial(parent), &op, case),
                case,
            )
        };
        let (landed, rebase) = fold(&tilted, "turned");
        assert_valid(&landed);
        assert!(rebase.is_some(), "{side:?}: the root stood");
        assert_eq!(landed.view(), face_on, "{side:?}");
        assert_eq!(landed.step(), tilted.parts().step + 1, "{side:?}");
        let reference = face(&landed, on);
        assert_eq!(
            landed.seen_front_up(reference),
            Some(side == UpSide::Front),
            "{side:?}"
        );
        let (expected, expected_rebase) = fold(&seen, "unturned, seen face-on");
        assert_eq!(rebase, expected_rebase, "{side:?}");
        assert_eq!(landed.parts(), expected.parts(), "{side:?}");
    }
}
