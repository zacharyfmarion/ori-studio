//! Shared helpers for the 3D fold's tests (`spatial_fold`,
//! `spatial_fold_cases`, `spatial_fold_campaigns`): folds that must land or
//! be refused, results that must be 3D (each realised by the thick-layer
//! oracle, the one judge that is not Edit, and its scene payload checked,
//! `payload::checked`) or flat, lines read in the plane of a face, letters
//! read on a face's front (D4), and sides read along a model-frame
//! direction.
//!
//! A test crate that uses it declares `mod support;`, `mod thick;` and
//! `mod payload;` too.

#![allow(dead_code)]

use oristudio_fold::spatial::{Pose, Vec3};
use oristudio_fold::{
    EdgeId, FaceId, FoldAngle, FoldParent, Letter, Normalised, Sheet, Side, SpatialFold,
    SpatialFoldReport, SpatialFolded, SpatialRefused, SpatialState, StartSide, State, StateParts,
    Turn,
};
use oristudio_geometry::Line;

use crate::support::{Point, x_eq};
use crate::thick::{self, add, cross, dot, scale, sub};

pub use Letter::{Mountain, Valley};

pub mod strip_chain;

pub fn square() -> State {
    State::flat(Sheet::square(), StartSide::Front).unwrap_or_else(|e| panic!("{e}"))
}

pub fn turn(degrees: f64) -> Turn {
    Turn::from_degrees(degrees).unwrap_or_else(|| panic!("{degrees}° is no turn"))
}

/// Degrees in Edit's unit, 1e-7°.
pub fn units(degrees: f64) -> i64 {
    (degrees * f64::from(FoldAngle::UNITS_PER_DEGREE)).round() as i64
}

pub fn folded(parent: FoldParent<'_>, op: &SpatialFold, case: &str) -> SpatialFolded {
    parent
        .fold(op)
        .unwrap_or_else(|e| panic!("{case}: refused as {}: {e} {:?}", e.code(), e.fixes))
}

pub fn refused(parent: FoldParent<'_>, op: &SpatialFold, case: &str) -> SpatialRefused {
    match parent.fold(op) {
        Ok(_) => panic!("{case}: folded"),
        Err(refused) => refused,
    }
}

/// The thick-layer oracle on a 3D state: it must realise it; and its scene
/// payload, checked (`payload::checked`).
pub fn realised(state: &SpatialState, case: &str) {
    let realised = thick::realise(state.parts(), state.poses(), state.plane_of());
    assert!(
        realised.is_clean(),
        "{case}: the oracle disagrees: {:?}",
        realised.problems
    );
    crate::payload::checked(state, case);
}

/// A fold's result that must be 3D; the oracle realises it.
pub fn spatial(folded: SpatialFolded, case: &str) -> SpatialState {
    let Normalised::Spatial(state) = folded.state else {
        panic!("{case}: landed flat");
    };
    realised(&state, case);
    state
}

/// A fold's result that must be flat, with its re-base.
pub fn flat(folded: SpatialFolded, case: &str) -> (State, Option<Pose>) {
    match folded.state {
        Normalised::Flat { state, rebase } => (state, rebase),
        Normalised::Spatial(_) => panic!("{case}: landed open"),
    }
}

/// The square with the paper beyond `x = c` (or short of it, `beyond`
/// false) raised by `degrees` about it, as `letter` on the paper's front.
pub fn raised_strip(c: f64, beyond: bool, letter: Letter, degrees: f64) -> SpatialState {
    let side = if beyond {
        Side::Positive
    } else {
        Side::Negative
    };
    let on = if beyond { [0.99, 0.5] } else { [0.01, 0.5] };
    let op = SpatialFold::new(on, x_eq(c), side, letter, turn(degrees));
    spatial(
        folded(FoldParent::Flat(&square()), &op, "a strip raised"),
        "a strip raised",
    )
}

/// The square with its right half raised by `degrees` about x = 0.5.
pub fn raised_half(letter: Letter, degrees: f64) -> SpatialState {
    raised_strip(0.5, true, letter, degrees)
}

pub fn near(a: Vec3, b: Vec3, tol: f64) -> bool {
    (0..3).all(|i| (a[i] - b[i]).abs() <= tol)
}

/// The model-frame image of a sheet point strictly inside a face.
pub fn at(state: &SpatialState, p: Point) -> Vec3 {
    state
        .image_of(p)
        .unwrap_or_else(|| panic!("{p:?} is in no face"))
}

/// The face strictly containing the sheet point.
pub fn face(state: &SpatialState, p: Point) -> FaceId {
    state
        .face_at(p)
        .unwrap_or_else(|| panic!("no face at {p:?}"))
}

/// The position of the face strictly containing the sheet point.
pub fn position(state: &SpatialState, p: Point) -> usize {
    state
        .face_position(face(state, p))
        .unwrap_or_else(|| unreachable!())
}

/// The front normal of the face strictly containing the sheet point.
pub fn normal(state: &SpatialState, p: Point) -> Vec3 {
    state.poses()[position(state, p)].normal()
}

/// The one open crease of a state with one.
pub fn the_open_crease(state: &SpatialState) -> EdgeId {
    let open: Vec<EdgeId> = state.parts().open.keys().copied().collect();
    let [edge] = open[..] else {
        panic!("{} open creases", open.len());
    };
    edge
}

/// The line through the sheet points `a` and `b` of the plane of the face at
/// `on`, read in that plane, and the side the sheet point `moving` is on.
pub fn plane_line(
    parent: FoldParent<'_>,
    on: Point,
    a: Point,
    b: Point,
    moving: Point,
) -> (Line, Side) {
    let image = |p: Point| {
        parent
            .plane_image(on, p)
            .unwrap_or_else(|e| panic!("{p:?}: {e}"))
    };
    let line = Line::from_points(image(a), image(b)).unwrap_or_else(|| unreachable!());
    let side = Side::of_point(&line, image(moving)).unwrap_or_else(|| unreachable!());
    (line, side)
}

/// The line through the model-frame points `a` and `b`, read in the plane of
/// the face at `on`, and the side the model-frame point `moving` is on.
pub fn model_line(state: &SpatialState, on: Point, a: Vec3, b: Vec3, moving: Vec3) -> (Line, Side) {
    let frame = state
        .plane_view_of(face(state, on))
        .unwrap_or_else(|| unreachable!())
        .frame();
    let line = Line::from_points(frame.to_2d(a), frame.to_2d(b)).unwrap_or_else(|| unreachable!());
    let side = Side::of_point(&line, frame.to_2d(moving)).unwrap_or_else(|| unreachable!());
    (line, side)
}

/// The letter, on the front of the face at `on`, of a fold whose moving
/// paper starts toward `toward` (D4).
pub fn letter_toward(state: &SpatialState, on: Point, toward: Vec3) -> Letter {
    if dot(normal(state, on), toward) > 0.0 {
        Valley
    } else {
        Mountain
    }
}

pub fn op_in(on: Point, (line, side): (Line, Side), letter: Letter, degrees: f64) -> SpatialFold {
    SpatialFold::new(on, line, side, letter, turn(degrees))
}

/// Parts with the step count replaced: two 3D steps land one step later
/// than the one flat step they make.
pub fn at_step(parts: &StateParts, step: u32) -> StateParts {
    let mut parts = parts.clone();
    parts.step = step;
    parts
}

/// A rotation by hand about the line through `o` along unit `d`, by
/// `degrees` right-handed (Rodrigues).
pub fn by_hand_about(o: Vec3, d: Vec3, degrees: f64) -> impl Fn(Vec3) -> Vec3 {
    let (s, c) = degrees.to_radians().sin_cos();
    move |p: Vec3| {
        let v = sub(p, o);
        let along = scale(d, dot(d, v));
        let perp = sub(v, along);
        add(o, add(along, add(scale(perp, c), scale(cross(d, perp), s))))
    }
}

/// Whether the face `f` lies on the `toward` side of the face `g`, the two
/// in one plane: the order's side of `f` on `g`'s front, read along `g`'s
/// placed normal. Panics when the order holds no side for them.
pub fn lies_toward(state: &SpatialState, f: FaceId, g: FaceId, toward: Vec3) -> bool {
    let pose = |id: FaceId| state.pose(id).unwrap_or_else(|| unreachable!());
    let (nf, ng) = (pose(f).normal(), pose(g).normal());
    let on_front = state
        .parts()
        .order
        .side(f, g, dot(nf, ng) > 0.0)
        .unwrap_or_else(|| panic!("the order holds no side for {f} and {g}"));
    on_front == (dot(ng, toward) > 0.0)
}

/// Whether the face `f` lies above the face `g` in their plane's view,
/// relative to that plane's up: the per-plane order the flat code reads.
pub fn above_in_plane(state: &SpatialState, f: FaceId, g: FaceId) -> Option<bool> {
    state.plane_view_of(f)?.order().above(f, g)
}

/// Of the fold `report` made on `state`: whether it carried paper (a
/// moving face, or one it carries) in a plane of `state` perpendicular to
/// its axis ℓ (to the engine's bar for sheets, TOL), and whether such paper
/// lay stacked on paper there that stays, the two ordered in the plane's
/// view. Stacked, the motion check judges the pair per sheet as the paper
/// slides (plan, "Sliding is per sheet"); beside staying paper and stacked
/// on none of it, the paper turns past it in that plane without touching.
pub fn carried_across(state: &SpatialState, report: &SpatialFoldReport) -> (bool, bool) {
    let length = dot(report.axis, report.axis).sqrt();
    let d = scale(report.axis, 1.0 / length);
    let perpendicular = |id: FaceId| {
        state.face_position(id).is_some_and(|f| {
            let c = cross(d, state.planes()[state.plane_of()[f]].frame().up);
            dot(c, c).sqrt() <= 1e-6
        })
    };
    let movers: Vec<FaceId> = report
        .fold
        .analysis
        .moving
        .iter()
        .chain(&report.carried)
        .copied()
        .collect();
    let across: Vec<FaceId> = movers
        .iter()
        .copied()
        .filter(|&m| perpendicular(m))
        .collect();
    let stacked =
        across.iter().any(|&m| {
            state.parts().faces.iter().any(|face| {
                !movers.contains(&face.id) && above_in_plane(state, m, face.id).is_some()
            })
        });
    (!across.is_empty(), stacked)
}
