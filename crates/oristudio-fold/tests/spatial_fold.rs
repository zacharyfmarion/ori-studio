//! The 3D fold (`implementation-plans/fold-3d-folds.md`, "The 3D fold",
//! "Closure in 3D", "Landing and ordering"): every rule with a fold it
//! refuses and one it admits, and exit criterion 1, the equivalence of the 3D
//! path at a full turn with the flat kernel over the random campaign.
//!
//! Every 3D state a fold makes here is also judged by the thick-layer oracle
//! (`thick`), the one judge that is not Edit.

#![cfg(feature = "kernel")]

mod support;
mod thick;

use std::collections::BTreeMap;

use oristudio_fold::random::{Op, Outcome, Sequence};
use oristudio_fold::spatial::{Pose, Vec3};
use oristudio_fold::{
    CreaseKind, Direction, FaceId, Fix, FoldAngle, FoldParent, FoldRefusal, Hinge, Letter,
    Normalised, Placement, PlainFold, Seed, Sheet, Side, SpatialFold, SpatialFolded,
    SpatialRefusal, SpatialRefused, SpatialState, StartSide, State, StateParts, Turn, UpSide,
};
use oristudio_geometry::Line;
use support::{Point, x_eq};
use thick::{add, cross, dot, scale, sub};

use Letter::{Mountain, Valley};

// ---------------------------------------------------------------------------
// Building folds
// ---------------------------------------------------------------------------

fn square() -> State {
    State::flat(Sheet::square(), StartSide::Front).unwrap_or_else(|e| panic!("{e}"))
}

fn turn(degrees: f64) -> Turn {
    Turn::from_degrees(degrees).unwrap_or_else(|| panic!("{degrees}° is no turn"))
}

fn units(degrees: f64) -> i64 {
    (degrees * f64::from(FoldAngle::UNITS_PER_DEGREE)).round() as i64
}

fn folded(parent: FoldParent<'_>, op: &SpatialFold, case: &str) -> SpatialFolded {
    parent
        .fold(op)
        .unwrap_or_else(|e| panic!("{case}: refused as {}: {e} {:?}", e.code(), e.fixes))
}

fn refused(parent: FoldParent<'_>, op: &SpatialFold, case: &str) -> SpatialRefused {
    match parent.fold(op) {
        Ok(_) => panic!("{case}: folded"),
        Err(refused) => refused,
    }
}

/// A fold's result that must be 3D; the oracle realises it.
fn spatial(folded: SpatialFolded, case: &str) -> SpatialState {
    let Normalised::Spatial(state) = folded.state else {
        panic!("{case}: landed flat");
    };
    let realised = thick::realise(state.parts(), state.poses(), state.plane_of());
    assert!(
        realised.is_clean(),
        "{case}: the oracle disagrees: {:?}",
        realised.problems
    );
    state
}

/// A fold's result that must be flat, with its re-base.
fn flat(folded: SpatialFolded, case: &str) -> (State, Option<Pose>) {
    match folded.state {
        Normalised::Flat { state, rebase } => (state, rebase),
        Normalised::Spatial(_) => panic!("{case}: landed open"),
    }
}

/// The square with the paper beyond `x = c` (or short of it, `beyond`
/// false) raised by `degrees` about it, as `letter` on the paper's front.
fn raised_strip(c: f64, beyond: bool, letter: Letter, degrees: f64) -> SpatialState {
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
fn raised_half(letter: Letter, degrees: f64) -> SpatialState {
    raised_strip(0.5, true, letter, degrees)
}

fn near(a: Vec3, b: Vec3, tol: f64) -> bool {
    (0..3).all(|i| (a[i] - b[i]).abs() <= tol)
}

/// The model-frame image of a sheet point strictly inside a face.
fn at(state: &SpatialState, p: Point) -> Vec3 {
    state
        .image_of(p)
        .unwrap_or_else(|| panic!("{p:?} is in no face"))
}

fn face(state: &SpatialState, p: Point) -> FaceId {
    state
        .face_at(p)
        .unwrap_or_else(|| panic!("no face at {p:?}"))
}

/// The line through the sheet points `a` and `b` of the plane of the face at
/// `on`, read in that plane, and the side the sheet point `moving` is on.
fn plane_line(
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

/// The letter, on the front of the face at `on`, of a fold whose moving
/// paper starts toward `toward` (D4).
fn letter_toward(state: &SpatialState, on: Point, toward: Vec3) -> Letter {
    let normal = state
        .pose(face(state, on))
        .unwrap_or_else(|| unreachable!())
        .normal();
    if dot(normal, toward) > 0.0 {
        Valley
    } else {
        Mountain
    }
}

fn op_in(on: Point, (line, side): (Line, Side), letter: Letter, degrees: f64) -> SpatialFold {
    SpatialFold::new(on, line, side, letter, turn(degrees))
}

/// Parts with the step count replaced: two 3D steps land one step later
/// than the one flat step they make.
fn at_step(parts: &StateParts, step: u32) -> StateParts {
    let mut parts = parts.clone();
    parts.step = step;
    parts
}

/// A rotation by hand about the line through `o` along unit `d`.
fn by_hand_about(o: Vec3, d: Vec3, degrees: f64) -> impl Fn(Vec3) -> Vec3 {
    let (s, c) = degrees.to_radians().sin_cos();
    move |p: Vec3| {
        let v = sub(p, o);
        let along = scale(d, dot(d, v));
        let perp = sub(v, along);
        add(o, add(along, add(scale(perp, c), scale(cross(d, perp), s))))
    }
}

// ---------------------------------------------------------------------------
// A flat parent at a partial turn: the turn and its hinge
// ---------------------------------------------------------------------------

/// A valley raises the moving paper toward the reference face's front, a
/// mountain away from it, by the turn: the right half's crease opens at the
/// turn, its free corner lands where the rotation puts it, and the hinge the
/// report names went from 0 to the signed turn.
#[test]
fn a_flap_raised_to_90_stands_toward_its_letter() {
    for (letter, z) in [(Valley, 0.4), (Mountain, -0.4)] {
        let state = raised_half(letter, 90.0);
        let parts = state.parts();
        assert_eq!(parts.faces.len(), 2);
        let open: Vec<u32> = parts.open.values().map(|a| a.units()).collect();
        assert_eq!(open, [900_000_000]);
        let corner = at(&state, [0.9, 0.1]);
        assert!(near(corner, [0.5, 0.1, z], 1e-12), "{letter:?}: {corner:?}");
        let flat = square();
        let op = SpatialFold::new([0.75, 0.5], x_eq(0.5), Side::Positive, letter, turn(90.0));
        let report = folded(FoldParent::Flat(&flat), &op, "raised").report;
        assert_eq!(report.plane, 0);
        assert!(report.carried.is_empty());
        let sign = if letter == Valley { 1 } else { -1 };
        assert_eq!(
            report.hinges,
            vec![Hinge {
                edge: report.fold.created[0],
                from: 0,
                to: sign * units(90.0),
            }]
        );
        assert_eq!(report.fold.created.len(), 1);
        assert_eq!(report.fold.split, 1);
    }
}

/// Finishing a raise to 180° lands the flat fold, and returning it to 0°
/// lands the precrease, bit for bit at the step after: a fold that stands,
/// set to a target angle along its own crease (`crease_fold`).
#[test]
fn a_raise_finished_is_the_flat_fold_and_returned_is_the_precrease() {
    let line = x_eq(0.5);
    let direct = square()
        .fold(&PlainFold::new(line, Side::Positive, Direction::Valley))
        .unwrap_or_else(|e| panic!("{e}"));
    let precreased = square()
        .precrease(&PlainFold::new(line, Side::Positive, Direction::Valley))
        .unwrap_or_else(|e| panic!("{e}"));
    for degrees in [15.0, 90.0, 165.0, 37.123_456_7] {
        let raised = raised_half(Valley, degrees);
        let parent = FoldParent::Spatial(&raised);
        for (target, want) in [
            (units(180.0), direct.state.parts()),
            (0, precreased.state.parts()),
        ] {
            let case = format!("raised {degrees}°, set to {target}");
            let op = parent
                .crease_fold([0.75, 0.5], [0.5, 0.5], target)
                .unwrap_or_else(|e| panic!("{case}: {e}"));
            let (state, rebase) = flat(folded(parent, &op, &case), &case);
            assert_eq!(rebase, None, "{case}");
            assert_eq!(*state.parts(), at_step(want, 2), "{case}");
        }
    }
}

/// A fold that stands is set to any angle along its own crease, and through
/// flat to the other letter; set to its own angle, past flat, or along no
/// crease, it is refused.
#[test]
fn a_fold_that_stands_is_set_to_a_target_angle() {
    let raised = raised_half(Valley, 90.0);
    let parent = FoldParent::Spatial(&raised);
    let set = |target: i64| parent.crease_fold([0.75, 0.5], [0.5, 0.5], target);
    let op = set(units(135.0)).unwrap_or_else(|e| panic!("{e}"));
    assert_eq!(op.turn, turn(45.0));
    let state = spatial(folded(parent, &op, "set to 135°"), "set to 135°");
    let open: Vec<u32> = state.parts().open.values().map(|a| a.units()).collect();
    assert_eq!(open, [1_350_000_000]);
    // Through flat to a mountain at 90°: half a turn the other way, the
    // free corner below the table.
    let op = set(-units(90.0)).unwrap_or_else(|e| panic!("{e}"));
    assert_eq!(op.turn, Turn::FULL);
    let state = spatial(folded(parent, &op, "set to −90°"), "set to −90°");
    let hinge = state
        .parts()
        .creases
        .iter()
        .find(|c| state.parts().open.contains_key(&c.id))
        .unwrap_or_else(|| unreachable!());
    assert_eq!(hinge.kind, CreaseKind::Folded(Mountain));
    assert!(near(at(&state, [0.9, 0.1]), [0.5, 0.1, -0.4], 1e-12));

    let codes = [
        (set(units(90.0)), "invalid_turn"),
        (set(units(181.0)), "folds_past_flat"),
        (
            parent.crease_fold([0.75, 0.5], [0.3, 0.3], 0),
            "crease_not_found",
        ),
    ];
    for (result, code) in codes {
        assert_eq!(result.err().map(|e| e.code()), Some(code));
    }
}

/// A fresh fold turns its new crease by the whole turn, so past a half turn
/// it would fold past flat: refused, naming the crease and the angles. The
/// paper it would sweep through is the moving face's own stationary piece,
/// which only the hinge sees.
#[test]
fn a_fresh_fold_past_a_half_turn_folds_past_flat() {
    let flat = square();
    let op = SpatialFold::new([0.75, 0.5], x_eq(0.5), Side::Positive, Valley, turn(200.0));
    let refusal = refused(FoldParent::Flat(&flat), &op, "200°");
    let SpatialRefusal::FoldsPastFlat { edge, from, to } = refusal.refusal else {
        panic!("{refusal:?}");
    };
    assert_eq!((from, to), (0, units(200.0)));
    assert!(
        flat.crease(edge).is_none(),
        "the crease the fold would make"
    );
    assert_eq!(refusal.code(), "folds_past_flat");
    // The other way it folds past flat just as far.
    assert!(refusal.fixes.is_empty(), "{:?}", refusal.fixes);
}

/// D4: the letter is read on the reference face's front. Seen turned over,
/// a valley the viewer makes turns the paper toward the viewer, at −z, and
/// is a mountain on a front that looks up; a full turn of it routes back to
/// the viewer's valley.
#[test]
fn the_letter_is_read_on_the_reference_faces_front() {
    let back = State::flat(Sheet::square(), StartSide::Back).unwrap_or_else(|e| panic!("{e}"));
    let seen = PlainFold::new(x_eq(0.5), Side::Positive, Direction::Valley);
    let op = SpatialFold::from_plain(&back, &seen, turn(90.0)).unwrap_or_else(|| unreachable!());
    assert_eq!(op.letter, Mountain);
    let state = spatial(
        folded(FoldParent::Flat(&back), &op, "seen from behind"),
        "behind",
    );
    assert!(at(&state, [0.9, 0.1])[2] < 0.0);
    let full = SpatialFold {
        turn: Turn::FULL,
        ..op.clone()
    };
    assert_eq!(full.as_plain(&back), Some(seen));
    assert_eq!(op.as_plain(&back), None, "a partial turn takes the 3D path");
}

// ---------------------------------------------------------------------------
// Closure in 3D
// ---------------------------------------------------------------------------

/// Held paper (the first mockup's mistake): a line across a standing flap
/// joined to the base along its whole edge. The flap's top is still joined
/// to the base along the rest of the hinge, so the fold is refused, naming
/// the hinge and the two faces it joins.
#[test]
fn a_line_across_a_standing_flap_is_held_by_its_hinge() {
    let raised = raised_half(Valley, 90.0);
    let parent = FoldParent::Spatial(&raised);
    let on = [0.7, 0.8];
    let line = plane_line(parent, on, [0.6, 0.5], [0.9, 0.5], on);
    let hinge = raised
        .parts()
        .creases
        .iter()
        .find(|c| raised.parts().open.contains_key(&c.id))
        .map(|c| c.id)
        .unwrap_or_else(|| unreachable!());
    for letter in [Valley, Mountain] {
        let refusal = refused(parent, &op_in(on, line, letter, 90.0), "across the flap");
        assert_eq!(
            refusal.refusal,
            SpatialRefusal::PaperHeld {
                edge: hinge,
                faces: [face(&raised, on), face(&raised, [0.25, 0.5])],
            },
            "{letter:?}"
        );
        assert_eq!(refusal.code(), "fold_paper_held");
    }
}

/// Carried paper: folding the base under a standing strip carries the
/// strip, joined to the moving paper off the fold line, rigidly. At 90° it
/// lies flat over the table at the strip's height.
#[test]
fn a_carried_flap_is_turned_with_the_paper_it_is_joined_to() {
    let standing = raised_strip(0.75, true, Valley, 90.0);
    let strip = face(&standing, [0.9, 0.5]);
    let op = SpatialFold::new([0.25, 0.5], x_eq(0.5), Side::Positive, Valley, turn(90.0));
    let landed = folded(FoldParent::Spatial(&standing), &op, "carried to 90°");
    assert_eq!(landed.report.carried, vec![strip]);
    let state = spatial(landed, "carried to 90°");
    assert_eq!(state.parts().open.len(), 2);
    assert!(
        state
            .parts()
            .open
            .values()
            .all(|a| a.units() == 900_000_000)
    );
    let corner = at(&state, [0.99, 0.01]);
    assert!(near(corner, [0.26, 0.01, 0.25], 1e-12), "{corner:?}");
}

/// Paper landing flat across the hinge of paper standing up from its plane
/// toward it: folded on to 180°, the carried strip still stands at 90° to
/// the paper it is joined to, which now lies on the base, and points down
/// through the base. Refused, naming the strip's hinge, the strip and the
/// base; folded the other way, under the table, it lands.
#[test]
fn a_standing_flap_landing_across_paper_would_pierce_it() {
    let standing = raised_strip(0.75, true, Valley, 90.0);
    let parent = FoldParent::Spatial(&standing);
    let op = SpatialFold::new([0.25, 0.5], x_eq(0.5), Side::Positive, Valley, Turn::FULL);
    let refusal = refused(parent, &op, "carried to 180°");
    let hinge = standing
        .parts()
        .creases
        .iter()
        .find(|c| standing.parts().open.contains_key(&c.id))
        .map(|c| c.id)
        .unwrap_or_else(|| unreachable!());
    assert_eq!(
        refusal.refusal,
        SpatialRefusal::StandingPaperPierces {
            edge: hinge,
            faces: [face(&standing, [0.9, 0.5]), face(&standing, [0.25, 0.5])],
        }
    );
    assert_eq!(refusal.code(), "standing_paper_pierces");
    assert_eq!(refusal.fixes, vec![Fix::OppositeDirection]);
}

/// The angular rule (D2): folding the left half toward the right half,
/// standing at 90° on the same hinge, stops at the standing half's angle.
/// 135° is refused at 90°, with 90° as the fix; 60° and 90° land. At 90°
/// the model lies flat again, its paper that stayed off the table, so it
/// needs `up` (D5).
#[test]
fn a_fold_toward_a_flap_standing_on_its_hinge_stops_at_its_angle() {
    let raised = raised_half(Valley, 90.0);
    let parent = FoldParent::Spatial(&raised);
    let toward = |degrees: f64| {
        SpatialFold::new(
            [0.25, 0.5],
            x_eq(0.5),
            Side::Negative,
            Valley,
            turn(degrees),
        )
        .with_up(UpSide::Front)
    };
    let refusal = refused(parent, &toward(135.0), "135°");
    assert_eq!(
        refusal.refusal,
        SpatialRefusal::SweepsThroughPaper {
            turn: 900_000_000,
            faces: [face(&raised, [0.25, 0.5]), face(&raised, [0.75, 0.5])],
        }
    );
    assert_eq!(refusal.code(), "fold_sweeps_through_paper");
    assert!(
        refusal.fixes.contains(&Fix::StopAt { turn: 900_000_000 }),
        "{:?}",
        refusal.fixes
    );
    spatial(folded(parent, &toward(60.0), "60°"), "60°");
    let (_, rebase) = flat(folded(parent, &toward(90.0), "90°"), "90°");
    assert!(rebase.is_some());
    let without_up = SpatialFold {
        up: None,
        ..toward(90.0)
    };
    assert_eq!(refused(parent, &without_up, "no up").code(), "needs_up");
}

/// D5, "Keep what stayed": folding the rest of the sheet flat against a
/// flap standing at 90° leaves the flap where it stood. Its plane becomes
/// the table, it is the new root, and the side of the reference face that
/// `up` names faces the viewer.
#[test]
fn the_paper_that_stayed_keeps_its_place_when_the_model_lies_flat_again() {
    let raised = raised_half(Valley, 90.0);
    let flap = face(&raised, [0.75, 0.5]);
    let left = face(&raised, [0.25, 0.5]);
    for (up, front_up) in [(UpSide::Front, true), (UpSide::Back, false)] {
        let op = SpatialFold::new([0.25, 0.5], x_eq(0.5), Side::Negative, Valley, turn(90.0))
            .with_up(up);
        let (state, rebase) = flat(folded(FoldParent::Spatial(&raised), &op, "D5"), "D5");
        assert!(rebase.is_some(), "{up:?}");
        assert_eq!(state.root(), flap, "{up:?}");
        assert_eq!(state.front_up(left), Some(front_up), "{up:?}");
        let hinge = state
            .creases()
            .iter()
            .find(|c| c.kind.is_folded())
            .unwrap_or_else(|| unreachable!());
        assert_eq!(hinge.kind, CreaseKind::Folded(Valley));
        assert_eq!(state.faces().len(), 2);
    }
}

/// A seed or a tuck's target on paper off the fold's plane names none of
/// its paper: `not_in_plane`.
#[test]
fn a_seed_off_the_folds_plane_is_not_in_it() {
    let standing = raised_strip(0.75, true, Valley, 90.0);
    let parent = FoldParent::Spatial(&standing);
    let on = [0.8, 0.5];
    let line = plane_line(parent, on, [0.875, 0.2], [0.875, 0.8], [0.95, 0.5]);
    let base = [0.25, 0.5];
    let op = op_in(on, line, Valley, 90.0).with_seed(Seed::Flaps { at: vec![base] });
    let refusal = refused(parent, &op, "a seed on the base");
    assert_eq!(
        refusal.refusal,
        SpatialRefusal::Flat(FoldRefusal::NotInPlane { point: base })
    );
    assert_eq!(refusal.code(), "not_in_plane");
    assert_eq!(
        parent.plane_image(on, base).err().map(|e| e.code()),
        Some("not_in_plane")
    );
}

// ---------------------------------------------------------------------------
// Folding on raised paper
// ---------------------------------------------------------------------------

/// An edge folded along the top of a standing flap, from inside and from
/// outside: the same Valley as seen folds inward when picked from inside
/// and outward from outside (plan §3). The strip's front faces inside, so
/// the inside fold is a valley on its front and the outside one a mountain
/// on it (D4); either way the strip's top runs level at the line's height.
#[test]
fn an_edge_folded_along_the_top_of_a_standing_flap_from_inside_and_outside() {
    let standing = raised_strip(0.75, true, Valley, 90.0);
    let parent = FoldParent::Spatial(&standing);
    let on = [0.8, 0.5];
    let line = plane_line(parent, on, [0.875, 0.2], [0.875, 0.8], [0.95, 0.5]);
    let strip = standing
        .face_position(face(&standing, on))
        .unwrap_or_else(|| unreachable!());
    for (from, toward, letter, corner_x) in [
        ("inside", [-1.0, 0.0, 0.0], Valley, 0.626),
        ("outside", [1.0, 0.0, 0.0], Mountain, 0.874),
    ] {
        assert_eq!(letter_toward(&standing, on, toward), letter, "{from}");
        let landed = folded(parent, &op_in(on, line, letter, 90.0), from);
        assert_eq!(landed.report.plane, standing.plane_of()[strip], "{from}");
        let state = spatial(landed, from);
        let corner = at(&state, [0.999, 0.5]);
        assert!(
            near(corner, [corner_x, 0.5, 0.125], 1e-12),
            "{from}: {corner:?}"
        );
        assert_eq!(state.planes().len(), 3, "{from}");
    }
}

/// A flap raised on a raised flap: the right half at 45°, and on it its
/// outer strip raised 90° toward the half's front. Every point lands where
/// composing the two turns by hand puts it.
#[test]
fn a_flap_raised_on_a_raised_flap_lands_where_the_two_turns_put_it() {
    let raised = raised_half(Valley, 45.0);
    let parent = FoldParent::Spatial(&raised);
    let on = [0.6, 0.5];
    let line = plane_line(parent, on, [0.75, 0.2], [0.75, 0.8], [0.9, 0.5]);
    let state = spatial(
        folded(parent, &op_in(on, line, Valley, 90.0), "strip on the half"),
        "strip on the half",
    );
    let half = by_hand_about([0.5, 0.0, 0.0], [0.0, -1.0, 0.0], 45.0);
    let strip = by_hand_about([0.75, 0.0, 0.0], [0.0, -1.0, 0.0], 90.0);
    for p in [[0.99, 0.3], [0.8, 0.9], [0.95, 0.05]] {
        let want = half(strip([p[0], p[1], 0.0]));
        let got = at(&state, p);
        assert!(near(got, want, 1e-9), "{p:?}: {got:?} vs {want:?}");
    }
    assert_eq!(state.parts().open.len(), 2);
}

/// Two edges folded in from facing walls meet in one plane (plan,
/// "Landing on other paper", plane merging): the second lands on the first
/// from above, the side it arrives from, and the two are ordered in their
/// shared plane.
#[test]
fn two_edges_folded_in_from_facing_walls_meet_in_one_plane() {
    let flat = square();
    let left = SpatialFold::new([0.1, 0.5], x_eq(0.375), Side::Negative, Valley, turn(90.0));
    let walls = spatial(
        folded(FoldParent::Flat(&flat), &left, "left wall"),
        "left wall",
    );
    let right = SpatialFold::new([0.9, 0.5], x_eq(0.625), Side::Positive, Valley, turn(90.0));
    let walls = spatial(
        folded(FoldParent::Spatial(&walls), &right, "right wall"),
        "right wall",
    );
    // Each wall's top, 0.2 up its height, folded in toward the middle.
    let mut state = walls;
    for (on, a, b, top, inward) in [
        (
            [0.3, 0.5],
            [0.175, 0.2],
            [0.175, 0.8],
            [0.05, 0.5],
            [1.0, 0.0, 0.0],
        ),
        (
            [0.7, 0.5],
            [0.825, 0.2],
            [0.825, 0.8],
            [0.95, 0.5],
            [-1.0, 0.0, 0.0],
        ),
    ] {
        let parent = FoldParent::Spatial(&state);
        let line = plane_line(parent, on, a, b, top);
        let letter = letter_toward(&state, on, inward);
        state = spatial(
            folded(parent, &op_in(on, line, letter, 90.0), "a top"),
            "a top",
        );
    }
    let (left_top, right_top) = ([0.05, 0.5], [0.95, 0.5]);
    assert!(near(at(&state, left_top), [0.5, 0.5, 0.2], 1e-12));
    assert!(near(at(&state, right_top), [0.5, 0.5, 0.2], 1e-12));
    let (l, r) = (face(&state, left_top), face(&state, right_top));
    let (pl, pr) = (
        state.face_position(l).unwrap_or_else(|| unreachable!()),
        state.face_position(r).unwrap_or_else(|| unreachable!()),
    );
    assert_eq!(state.plane_of()[pl], state.plane_of()[pr], "one plane");
    // The right top, folded last, lies above: on the up side of the left.
    let (nl, nr) = (
        state.pose(l).unwrap_or_else(|| unreachable!()).normal(),
        state.pose(r).unwrap_or_else(|| unreachable!()).normal(),
    );
    let r_on_l_front = state
        .parts()
        .order
        .side(r, l, dot(nl, nr) > 0.0)
        .unwrap_or_else(|| panic!("the tops are not ordered"));
    assert_eq!(r_on_l_front, nl[2] > 0.0, "the right top lies above");
}

/// "Everything would move" is the whole state's to refuse: a line beside a
/// standing flap, off its paper, with the flap on its moving side, drags the
/// base along across the hinge, and nothing stays.
#[test]
fn a_fold_that_moves_everything_is_refused_over_the_whole_state() {
    let raised = raised_half(Valley, 90.0);
    let parent = FoldParent::Spatial(&raised);
    let on = [0.75, 0.5];
    let (hinge, side) = plane_line(parent, on, [0.5, 0.2], [0.5, 0.8], on);
    // Moved off the flap by 0.1, the flap still on its moving side.
    let shift = if side == Side::Positive { -0.1 } else { 0.1 };
    let beside = Line::new(hinge.n, hinge.d + shift).unwrap_or_else(|| unreachable!());
    let refusal = refused(parent, &op_in(on, (beside, side), Valley, 30.0), "beside");
    assert_eq!(refusal.code(), "nothing_stays");
}

/// A full fold on the table of a 3D state lands flat in its plane while the
/// strip still stands: its new crease's letter is the order's, its paper
/// lies on the base, and a tuck over the layer it lands on lands the same
/// state.
#[test]
fn a_full_fold_on_the_table_of_a_3d_state_lands_flat_in_its_plane() {
    let standing = raised_strip(0.75, true, Valley, 90.0);
    let parent = FoldParent::Spatial(&standing);
    let op = SpatialFold::new([0.1, 0.5], x_eq(0.25), Side::Negative, Valley, Turn::FULL);
    let landed = folded(parent, &op, "a full fold on the table");
    let created = landed.report.fold.created.clone();
    let state = spatial(landed, "a full fold on the table");
    assert!(near(at(&state, [0.1, 0.5]), [0.4, 0.5, 0.0], 1e-12));
    let chord = state
        .parts()
        .creases
        .iter()
        .find(|c| created.contains(&c.id))
        .unwrap_or_else(|| unreachable!());
    assert_eq!(chord.kind, CreaseKind::Folded(Valley));
    assert_eq!(state.parts().open.len(), 1, "the strip still stands");
    let tucked = op.with_placement(Placement::Over { at: [0.5, 0.5] });
    let tucked = spatial(folded(parent, &tucked, "tucked"), "tucked");
    assert_eq!(
        format!("{:?}", tucked.parts()),
        format!("{:?}", state.parts())
    );
}

// ---------------------------------------------------------------------------
// Tucks
// ---------------------------------------------------------------------------

/// A tuck's full fold takes its letter from the order, as the flat
/// landing's does (validity 4 reads ±180° as one angle): a valley tucked
/// under the one layer it lands on ends under its own stationary piece. That
/// is the mountain fold's state, its crease a mountain, and the hinge the
/// report names ends at −180°.
#[test]
fn a_tuck_under_the_layer_it_lands_on_lands_the_mountain_folds_state() {
    let standing = raised_strip(0.75, true, Valley, 90.0);
    let parent = FoldParent::Spatial(&standing);
    let valley = SpatialFold::new([0.1, 0.5], x_eq(0.25), Side::Negative, Valley, Turn::FULL);
    let under = valley
        .clone()
        .with_placement(Placement::Under { at: [0.5, 0.5] });
    let tucked = folded(parent, &under, "tucked under");
    let hinges = tucked.report.hinges.clone();
    let tucked = spatial(tucked, "tucked under");
    let mountain = SpatialFold {
        letter: Mountain,
        ..valley
    };
    let direct = spatial(folded(parent, &mountain, "mountain"), "mountain");
    assert_eq!(
        format!("{:?}", tucked.parts()),
        format!("{:?}", direct.parts())
    );
    assert_eq!(hinges.len(), 1);
    assert_eq!((hinges[0].from, hinges[0].to), (0, -units(180.0)));
    let chord = tucked
        .parts()
        .creases
        .iter()
        .find(|c| c.id == hinges[0].edge)
        .unwrap_or_else(|| unreachable!());
    assert_eq!(chord.kind, CreaseKind::Folded(Mountain));
}

/// A tuck needs the moving paper to land flat in its own plane: a partial
/// turn, or paper off the plane carried along, is refused.
#[test]
fn a_tuck_needs_the_moving_paper_to_land_flat_in_its_plane() {
    let flat = square();
    let tuck = Placement::Over { at: [0.25, 0.5] };
    let op = SpatialFold::new([0.75, 0.5], x_eq(0.5), Side::Positive, Valley, turn(90.0))
        .with_placement(tuck.clone());
    assert_eq!(
        refused(FoldParent::Flat(&flat), &op, "a partial tuck").code(),
        "tuck_needs_flat_landing"
    );
    let standing = raised_strip(0.75, true, Valley, 90.0);
    let op = SpatialFold::new([0.25, 0.5], x_eq(0.5), Side::Positive, Valley, Turn::FULL)
        .with_placement(tuck);
    assert_eq!(
        refused(FoldParent::Spatial(&standing), &op, "a carried tuck").code(),
        "tuck_needs_flat_landing"
    );
}

// ---------------------------------------------------------------------------
// Exit criterion 1: the 3D path at a full turn is the flat kernel
// ---------------------------------------------------------------------------

/// What the equivalence campaign found.
#[derive(Debug, Default)]
struct Equivalence {
    steps: usize,
    /// Plain valley and mountain folds compared.
    compared: usize,
    /// Precreases, turn-overs and rotations: not a plain fold.
    skipped: usize,
    /// Landed by both, with the same parts bit for bit and the same report.
    landed: usize,
    /// Refused by both.
    refused: usize,
    /// Refused by both with the same code.
    same_code: usize,
    /// Refused by both with the same fixes as well.
    same_fixes: usize,
    /// Every way the two disagreed.
    mismatches: Vec<String>,
    /// Refused by both under different codes: (flat, 3D) and how often.
    codes: BTreeMap<(String, String), usize>,
}

/// Every plain fold of the digest campaign's first `sequences` sequences per
/// seed (`tests/random.rs`, `campaign_digest`: seeds 2 to 5, 12 steps, at
/// most 160 faces) through the 3D path at a full turn from its flat parent,
/// against the flat kernel's outcome for it.
fn equivalence(sequences: u64) -> Equivalence {
    let mut tally = Equivalence::default();
    for seed in 2..6u64 {
        for sequence in 0..sequences {
            let named = seed.wrapping_mul(0x2545_f491_4f6c_dd1d) ^ sequence;
            let drawn = Sequence::new(named, 12, 160).unwrap_or_else(|e| panic!("{e}"));
            for step in drawn {
                tally.steps += 1;
                let Op::Fold(op) = &step.op else {
                    tally.skipped += 1;
                    continue;
                };
                tally.compared += 1;
                let at = format!(
                    "seed {seed} sequence {sequence} step {}",
                    step.parent.step() + 1
                );
                let Some(spatial) = SpatialFold::from_plain(&step.parent, op, Turn::FULL) else {
                    tally.mismatches.push(format!("{at}: no 3D op"));
                    continue;
                };
                if spatial.as_plain(&step.parent).as_ref() != Some(op) {
                    tally
                        .mismatches
                        .push(format!("{at}: the 3D op routes to another plain fold"));
                }
                let result = FoldParent::Flat(&step.parent).fold(&spatial);
                compare(&mut tally, &at, &step.outcome, result);
            }
        }
    }
    tally
}

fn compare(
    tally: &mut Equivalence,
    at: &str,
    flat: &Outcome,
    spatial: Result<oristudio_fold::SpatialFolded, SpatialRefused>,
) {
    match (flat, spatial) {
        (Outcome::Landed(folded), Ok(landed)) => {
            let Normalised::Flat { state, rebase } = &landed.state else {
                tally
                    .mismatches
                    .push(format!("{at}: the 3D path landed open"));
                return;
            };
            let parts = folded.state.parts() == state.parts()
                && format!("{:?}", folded.state.parts()) == format!("{:?}", state.parts());
            let report = folded.report == landed.report.fold;
            if parts && report && rebase.is_none() {
                tally.landed += 1;
            } else {
                tally.mismatches.push(format!(
                    "{at}: parts {}, report {}, re-based {}",
                    if parts { "equal" } else { "DIFFER" },
                    if report { "equal" } else { "DIFFER" },
                    rebase.is_some()
                ));
            }
        }
        (Outcome::Refused(refused), Err(ours)) => {
            tally.refused += 1;
            let (theirs, mine) = (refused.refusal.code(), ours.code());
            if theirs == mine {
                tally.same_code += 1;
                if refused.fixes == ours.fixes {
                    tally.same_fixes += 1;
                }
            } else {
                *tally
                    .codes
                    .entry((theirs.to_string(), mine.to_string()))
                    .or_default() += 1;
            }
        }
        (Outcome::Landed(_), Err(ours)) => tally.mismatches.push(format!(
            "{at}: the flat kernel landed, the 3D path refused {ours}"
        )),
        (Outcome::Refused(refused), Ok(_)) => tally.mismatches.push(format!(
            "{at}: the flat kernel refused {}, the 3D path landed",
            refused.refusal.code()
        )),
        (Outcome::Viewed(_), _) => tally.skipped += 1,
    }
}

fn assert_equivalent(tally: &Equivalence) {
    eprintln!(
        "{} steps: {} plain folds compared, {} skipped (precreases, turn-overs, rotations); \
         {} landed bit for bit, {} refused by both ({} with the same code, {} with the same fixes too); \
         {} mismatches",
        tally.steps,
        tally.compared,
        tally.skipped,
        tally.landed,
        tally.refused,
        tally.same_code,
        tally.same_fixes,
        tally.mismatches.len()
    );
    for mismatch in tally.mismatches.iter().take(40) {
        eprintln!("  mismatch: {mismatch}");
    }
    for ((flat, ours), n) in &tally.codes {
        eprintln!("  refused as {flat} by the flat kernel, {ours} by the 3D path: {n}");
    }
    assert!(tally.compared > 0);
    assert!(tally.mismatches.is_empty(), "{:?}", tally.mismatches);
    assert_eq!(tally.landed + tally.refused, tally.compared);
    assert_eq!(tally.same_code, tally.refused, "{:?}", tally.codes);
    assert_eq!(tally.same_fixes, tally.same_code);
}

/// Exit criterion 1 on a sample: the first ten sequences of each seed.
#[test]
fn the_3d_path_at_a_full_turn_lands_the_flat_kernels_state_on_a_sample() {
    let tally = equivalence(10);
    assert_equivalent(&tally);
}

/// Exit criterion 1 in full: every plain fold of the digest campaign.
/// `cargo test -p oristudio-fold --features kernel --release --test spatial_fold -- --ignored --nocapture`
#[test]
#[ignore = "a campaign; run with --release --ignored"]
fn the_3d_path_at_a_full_turn_lands_the_flat_kernels_state_on_the_campaign() {
    let tally = equivalence(400);
    assert_equivalent(&tally);
}

/// The campaign draws no tucks, so the tuck branch is held to the flat
/// kernel's here: over and under each of the first two faces each landed
/// plain fold of the sample leaves where it is and its movers overlap, on
/// the same terms as the campaign.
#[test]
fn tucks_at_a_full_turn_land_the_flat_kernels_state() {
    let mut tally = Equivalence::default();
    for seed in 2..6u64 {
        for sequence in 0..10u64 {
            let named = seed.wrapping_mul(0x2545_f491_4f6c_dd1d) ^ sequence;
            let drawn = Sequence::new(named, 12, 160).unwrap_or_else(|e| panic!("{e}"));
            for step in drawn {
                let (Op::Fold(op), Outcome::Landed(folded)) = (&step.op, &step.outcome) else {
                    continue;
                };
                let parent = &step.parent;
                let moving = &folded.report.analysis.moving;
                let targets: Vec<Point> = parent
                    .faces()
                    .iter()
                    .filter(|f| !moving.contains(&f.id))
                    .filter(|f| moving.iter().any(|&m| parent.above(f.id, m).is_some()))
                    .take(2)
                    .filter_map(|f| {
                        let ring: Vec<Point> = f
                            .ring
                            .iter()
                            .map(|v| parent.vertices()[v.0 as usize])
                            .collect();
                        oristudio_geometry::convex::centroid(&ring)
                    })
                    .collect();
                for at in targets {
                    for placement in [Placement::Over { at }, Placement::Under { at }] {
                        let tuck = op.clone().with_placement(placement);
                        tally.steps += 1;
                        tally.compared += 1;
                        let outcome = match parent.fold(&tuck) {
                            Ok(folded) => Outcome::Landed(Box::new(folded)),
                            Err(refused) => Outcome::Refused(refused),
                        };
                        let spatial = SpatialFold::from_plain(parent, &tuck, Turn::FULL)
                            .unwrap_or_else(|| unreachable!());
                        let result = FoldParent::Flat(parent).fold(&spatial);
                        let at = format!(
                            "seed {seed} sequence {sequence} step {} tuck at {at:?}",
                            parent.step() + 1
                        );
                        compare(&mut tally, &at, &outcome, result);
                    }
                }
            }
        }
    }
    assert!(tally.landed > 0, "no tuck landed");
    assert_equivalent(&tally);
}
