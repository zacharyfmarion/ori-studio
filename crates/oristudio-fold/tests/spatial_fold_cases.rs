//! The 3D fold's named cases (`implementation-plans/fold-3d-folds.md`,
//! Phase 0, exit criterion 3), each with the plan's verdict, and the two
//! chirality pins (plan, "Risks": sign and winding slips).
//!
//! | # | Case | Verdict | Test |
//! |---|---|---|---|
//! | 1 | A flap raised to 90° | Made | `case_01_…` |
//! | 2 | An edge folded along the top of a standing flap, from inside and outside | Both made | `case_02_…` |
//! | 3 | The corner of a standing flap folded | Made, at 90° and flat | `case_03_…` |
//! | 4 | A line across a standing flap joined along its whole edge | Held, naming the hinge | `case_04_…` |
//! | 5 | A carried flap at 90° and at 180° | 90° made; 180° refused where the flap first meets the paper that stays (135°, the motion check), the fold to the stop made | `case_05_…` |
//! | 6 | A flap raised on a raised flap | Made | `case_06_…` |
//! | 7 | Two edges folded in from facing walls, meeting in one plane | Made; the planes merge, ordered by arrival | `case_07_…` |
//! | 8 | A standing flap with its edge folded in, folded down until that edge touches the base | Contact at 135°: the motion stops it there, the fold to the stop made | `case_08_…` |
//! | 9 | A flap folded over toward a flap standing on the same hinge | Stops at the standing flap's angle (D2) | `case_09_…` |
//! | 10 | Edit's 1×4 strip at (−90, +180, +90) and its M/V variants | Edit's solver orders 6 of 8; Fold's folds reach 4 of 8 | `case_10_…` |
//! | 11 | A carried flap sweeping through a standing wall while the end state looks clean | Refused with the stop at the contact; the fold to the stop made; the end state passes every end-state check (only the motion sees it) | `case_11_…` |
//!
//! Cases 5, 8 and 10 used to be refused by the end state past the contact
//! (the flap piercing the base, or crossing it); the motion check (D1′) now
//! stops each where the paper first meets, with that stop's detent as the
//! fix, so case 8's turn to exactly the touching angle, made before, is
//! refused there too. Case 11 is the motion check's alone. Case 7's walls
//! also carry the departure rule's test.
//!
//! Every 3D state a fold makes here is realised by the thick-layer oracle
//! (`thick`), the one judge that is not Edit.

#![cfg(feature = "kernel")]

mod payload;
mod spatial_support;
mod support;
mod thick;

use oristudio_cp::folding3d::{Fold3dTolerances, admit_with, order_segments};
use oristudio_fold::kernel::gate_segments;
use oristudio_fold::spatial::{Stop, Vec3, signed_units};
use oristudio_fold::{
    CreaseKind, Direction, Fix, FoldAngle, FoldParent, Hinge, Letter, PlainFold, Sheet, Side,
    SpatialFold, SpatialParts, SpatialRefusal, SpatialRefused, SpatialState, StartSide, State,
    Turn, UpSide,
};
use oristudio_geometry::Line;
use spatial_support::*;
use support::{Point, x_eq, y_eq};
use thick::dot;

/// The square with the strip right of x = 0.75 standing at 90°, a valley:
/// its front faces the base (−x).
fn standing_quarter() -> SpatialState {
    raised_strip(0.75, true, Valley, 90.0)
}

// ---------------------------------------------------------------------------
// Case 1: a flap raised to 90°
// ---------------------------------------------------------------------------

/// Verdict: made. A valley raises the moving paper toward the reference
/// face's front, a mountain away from it, by the turn: the right half's
/// crease opens at 90°, its free corner lands where the rotation puts it,
/// and the hinge the report names went from 0 to the signed turn.
#[test]
fn case_01_a_flap_raised_to_90_stands_toward_its_letter() {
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

// ---------------------------------------------------------------------------
// Case 2: an edge folded along the top of a standing flap
// ---------------------------------------------------------------------------

/// Verdict: both made. The same Valley as seen folds inward when picked from
/// inside and outward from outside (plan §3). The strip's front faces
/// inside, so the inside fold is a valley on its front and the outside one a
/// mountain on it (D4); either way the strip's top runs level at the line's
/// height.
#[test]
fn case_02_an_edge_folded_along_the_top_of_a_standing_flap_from_inside_and_outside() {
    let standing = standing_quarter();
    let parent = FoldParent::Spatial(&standing);
    let on = [0.8, 0.5];
    let line = plane_line(parent, on, [0.875, 0.2], [0.875, 0.8], [0.95, 0.5]);
    let strip = position(&standing, on);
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

// ---------------------------------------------------------------------------
// Case 3: the corner of a standing flap folded
// ---------------------------------------------------------------------------

/// Verdict: made, at 90° and folded flat. The line x + y = 1.875 cuts the
/// standing strip's top corner, (1, 1). At 90° the corner stands square to
/// the strip, over the base from inside and away from it from outside; folded
/// flat it lies on the strip, at the reflection of each point in the line,
/// against the side of the strip it was folded toward.
#[test]
fn case_03_the_corner_of_a_standing_flap_folded() {
    let standing = standing_quarter();
    let parent = FoldParent::Spatial(&standing);
    let on = [0.8, 0.5];
    let line = plane_line(parent, on, [0.9, 0.975], [0.95, 0.925], [0.99, 0.99]);
    // In the strip's plane, x = 0.75, the line is y + z = 1.125: the point
    // (0.99, 0.99) of the sheet stands at (0.75, 0.99, 0.24), 0.105/√2 from
    // the line, whose foot is (0.75, 0.9375, 0.1875).
    let off = 0.105 / 2f64.sqrt();
    for (from, toward) in [("inside", [-1.0, 0.0, 0.0]), ("outside", [1.0, 0.0, 0.0])] {
        let letter = letter_toward(&standing, on, toward);
        for degrees in [90.0, 180.0] {
            let case = format!("the corner folded from {from} to {degrees}°");
            let state = spatial(
                folded(parent, &op_in(on, line, letter, degrees), &case),
                &case,
            );
            let corner = face(&state, [0.99, 0.99]);
            let strip = face(&state, on);
            let p = at(&state, [0.99, 0.99]);
            if degrees == 90.0 {
                let x = 0.75 + toward[0] * off;
                assert!(near(p, [x, 0.9375, 0.1875], 1e-12), "{case}: {p:?}");
                assert_eq!(state.parts().open.len(), 2, "{case}");
            } else {
                // (0.99, 0.99) reflected in x + y = 1.875 is (0.885, 0.885):
                // on the strip, 0.135 up.
                assert!(near(p, [0.75, 0.885, 0.135], 1e-12), "{case}: {p:?}");
                assert_eq!(
                    state.plane_of()[position(&state, [0.99, 0.99])],
                    state.plane_of()[position(&state, on)],
                    "{case}: one plane"
                );
                assert!(lies_toward(&state, corner, strip, toward), "{case}");
                // Inside is the strip's front.
                let on_front = lies_toward(&state, corner, strip, normal(&state, on));
                assert_eq!(on_front, from == "inside", "{case}");
            }
        }
    }
}

// ---------------------------------------------------------------------------
// Case 4: a line across a standing flap joined along its whole edge
// ---------------------------------------------------------------------------

/// Verdict: held paper, naming the hinge (the first mockup's mistake). The
/// flap's top is still joined to the base along the rest of the hinge, so
/// the fold is refused, naming the hinge and the two faces it joins, for
/// either letter.
#[test]
fn case_04_a_line_across_a_standing_flap_is_held_by_its_hinge() {
    let raised = raised_half(Valley, 90.0);
    let parent = FoldParent::Spatial(&raised);
    let on = [0.7, 0.8];
    let line = plane_line(parent, on, [0.6, 0.5], [0.9, 0.5], on);
    let hinge = the_open_crease(&raised);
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

// ---------------------------------------------------------------------------
// Case 5: a carried flap at 90° and at 180°
// ---------------------------------------------------------------------------

/// Verdict: 90° made, 180° refused. Folding the base under a standing strip
/// carries the strip, joined to the moving paper off the fold line, rigidly:
/// at 90° it lies flat over the table at the strip's height. Folded on to
/// 180°, the strip would still stand at 90° to the paper it is joined to,
/// which would lie on the base, and point down through the base. The motion
/// sees it first: the strip's free edge, √2/4 from ℓ and 45° up at rest,
/// comes down onto the base at a turn of 135°, so the fold is refused there
/// (`fold_sweeps_through_paper`, D1′), naming the strip and the base, with
/// that stop's detent as the fix; the fold to the detent is made. Folded the
/// other way, under the table, it lands.
#[test]
fn case_05_a_carried_flap_lands_at_90_and_would_pierce_the_base_at_180() {
    let standing = standing_quarter();
    let parent = FoldParent::Spatial(&standing);
    let strip = face(&standing, [0.9, 0.5]);
    let op = SpatialFold::new([0.25, 0.5], x_eq(0.5), Side::Positive, Valley, turn(90.0));
    let landed = folded(parent, &op, "carried to 90°");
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

    let op = SpatialFold::new([0.25, 0.5], x_eq(0.5), Side::Positive, Valley, Turn::FULL);
    let stop = the_stop(parent, &op, 135f64.to_radians(), "carried to 180°");
    assert!(!stop.edge_on);
    let refusal = refused(parent, &op, "carried to 180°");
    assert_eq!(
        refusal.refusal,
        SpatialRefusal::SweepsThroughPaper {
            turn: stop.detent,
            faces: [strip, face(&standing, [0.25, 0.5])],
        }
    );
    assert_eq!(refusal.code(), "fold_sweeps_through_paper");
    assert_eq!(
        refusal.fixes,
        vec![Fix::StopAt { turn: stop.detent }, Fix::OppositeDirection]
    );
    let stopped = spatial(
        folded(parent, &at_detent(&op, &stop), "to the detent"),
        "to the detent",
    );
    // The strip's free edge has come down to just above the base.
    let edge = stopped
        .pose(face(&stopped, [0.9, 0.5]))
        .unwrap_or_else(|| unreachable!())
        .apply2([1.0, 0.5]);
    assert!(edge[2] > 0.0 && edge[2] < 1e-8, "{edge:?}");
}

/// The motion's stop for `op` on `parent`, from the reach, its crossing at
/// `angle` radians to within 1e-12; panics when nothing is in the way.
fn the_stop(parent: FoldParent<'_>, op: &SpatialFold, angle: f64, case: &str) -> Stop {
    let reach = parent.reach(op);
    let way = reach
        .way(op.letter)
        .as_ref()
        .unwrap_or_else(|e| panic!("{case}: {e}"));
    let stop = way
        .stop
        .clone()
        .unwrap_or_else(|| panic!("{case}: nothing in the way"));
    assert!(
        (stop.angle - angle).abs() < 1e-12,
        "{case}: stops at {} not {angle}",
        stop.angle
    );
    stop
}

/// `op` turned to `stop`'s detent.
fn at_detent(op: &SpatialFold, stop: &Stop) -> SpatialFold {
    SpatialFold {
        turn: Turn::from_units(stop.detent).unwrap_or_else(|| panic!("no detent: {stop:?}")),
        ..op.clone()
    }
}

// ---------------------------------------------------------------------------
// Case 6: a flap raised on a raised flap
// ---------------------------------------------------------------------------

/// Verdict: made. The right half stands at 45°; on it, its outer strip is
/// raised 90° toward the half's front, and separately its corner is raised
/// 60°, a face in general position. Every point lands where composing the
/// two turns by hand puts it.
#[test]
fn case_06_a_flap_raised_on_a_raised_flap_lands_where_the_two_turns_put_it() {
    let raised = raised_half(Valley, 45.0);
    let parent = FoldParent::Spatial(&raised);
    let on = [0.6, 0.5];
    let half = by_hand_about([0.5, 0.0, 0.0], [0.0, -1.0, 0.0], 45.0);

    let line = plane_line(parent, on, [0.75, 0.2], [0.75, 0.8], [0.9, 0.5]);
    let state = spatial(
        folded(
            parent,
            &op_in(on, line, Valley, 90.0),
            "a strip on the half",
        ),
        "a strip on the half",
    );
    let strip = by_hand_about([0.75, 0.0, 0.0], [0.0, -1.0, 0.0], 90.0);
    for p in [[0.99, 0.3], [0.8, 0.9], [0.95, 0.05]] {
        let want = half(strip([p[0], p[1], 0.0]));
        let got = at(&state, p);
        assert!(near(got, want, 1e-9), "{p:?}: {got:?} vs {want:?}");
    }
    assert_eq!(state.parts().open.len(), 2);

    // The corner beyond x + y = 1.8, raised 60° toward the half's front.
    let line = plane_line(parent, on, [0.85, 0.95], [0.95, 0.85], [0.98, 0.98]);
    let state = spatial(
        folded(
            parent,
            &op_in(on, line, Valley, 60.0),
            "a corner on the half",
        ),
        "a corner on the half",
    );
    let d = [0.5f64.sqrt(), -(0.5f64.sqrt()), 0.0];
    let corner = by_hand_about([0.9, 0.9, 0.0], d, 60.0);
    for p in [[0.98, 0.98], [0.99, 0.85], [0.86, 0.99]] {
        let want = half(corner([p[0], p[1], 0.0]));
        let got = at(&state, p);
        assert!(near(got, want, 1e-9), "{p:?}: {got:?} vs {want:?}");
    }
    let n = normal(&state, [0.98, 0.98]);
    assert!(
        n.iter().all(|c| c.abs() > 0.01),
        "not in general position: {n:?}"
    );
}

// ---------------------------------------------------------------------------
// Case 7: two edges folded in from facing walls
// ---------------------------------------------------------------------------

/// Two walls facing each other: the paper left of x = 0.375 and right of
/// x = 0.625 stood up at 90°, valleys.
fn facing_walls() -> SpatialState {
    let flat = square();
    let left = SpatialFold::new([0.1, 0.5], x_eq(0.375), Side::Negative, Valley, turn(90.0));
    let walls = spatial(
        folded(FoldParent::Flat(&flat), &left, "the left wall"),
        "the left wall",
    );
    let right = SpatialFold::new([0.9, 0.5], x_eq(0.625), Side::Positive, Valley, turn(90.0));
    spatial(
        folded(FoldParent::Spatial(&walls), &right, "the right wall"),
        "the right wall",
    )
}

/// The fold of a wall's top, 0.2 up its height, in toward the middle: the
/// wall's face `on`, the top's line through sheet points `a` and `b`, its
/// sheet point `top` and the direction toward the middle.
type WallTop = (Point, Point, Point, Point, Vec3);

const LEFT_TOP: WallTop = (
    [0.3, 0.5],
    [0.175, 0.2],
    [0.175, 0.8],
    [0.05, 0.5],
    [1.0, 0.0, 0.0],
);

const RIGHT_TOP: WallTop = (
    [0.7, 0.5],
    [0.825, 0.2],
    [0.825, 0.8],
    [0.95, 0.5],
    [-1.0, 0.0, 0.0],
);

fn fold_top(state: &SpatialState, (on, a, b, top, inward): WallTop, case: &str) -> SpatialState {
    let parent = FoldParent::Spatial(state);
    let line = plane_line(parent, on, a, b, top);
    let letter = letter_toward(state, on, inward);
    spatial(folded(parent, &op_in(on, line, letter, 90.0), case), case)
}

/// Verdict: made. The tops meet in one plane, 0.2 up (the planes merge: two
/// faces joined by no crease), and the one folded second arrives from above
/// and lies on top, whichever goes first.
#[test]
fn case_07_two_edges_folded_in_from_facing_walls_meet_in_one_plane() {
    let walls = facing_walls();
    for (case, first, second) in [
        ("left first", LEFT_TOP, RIGHT_TOP),
        ("right first", RIGHT_TOP, LEFT_TOP),
    ] {
        let one = fold_top(&walls, first, case);
        let state = fold_top(&one, second, case);
        let (first_top, second_top) = (first.3, second.3);
        for p in [first_top, second_top] {
            assert!(near(at(&state, p), [0.5, 0.5, 0.2], 1e-12), "{case}: {p:?}");
        }
        let (a, b) = (face(&state, first_top), face(&state, second_top));
        let (pa, pb) = (position(&state, first_top), position(&state, second_top));
        let plane = state.plane_of()[pa];
        assert_eq!(plane, state.plane_of()[pb], "{case}: one plane");
        assert_eq!(state.planes()[plane].members().len(), 2, "{case}");
        // The top folded second arrived from above.
        assert!(
            lies_toward(&state, b, a, [0.0, 0.0, 1.0]),
            "{case}: the second top is not on top"
        );
    }
}

/// The departure rule (plan, "Closure in 3D"), on the facing walls with both
/// tops folded in, the right one second, so it lies on the left one: turning
/// the left wall 10° outward moves the left top up into the right top lying
/// on it, so the right top departs with it, and with it the right wall and
/// the base, so nothing would stay: refused. With the left top alone the
/// same turn is made; turning inward, the left top leaves the right one from
/// below and the turn is made, the two tops no longer a pair.
#[test]
fn the_departure_rule_takes_paper_the_movers_push_into() {
    let walls = facing_walls();
    let one = fold_top(&walls, LEFT_TOP, "the left top");
    let two = fold_top(&one, RIGHT_TOP, "both tops");
    let on = [0.3, 0.5];
    let turn_wall = |state: &SpatialState, toward: Vec3| {
        let hinge = model_line(
            state,
            on,
            [0.375, 0.2, 0.0],
            [0.375, 0.8, 0.0],
            at(state, on),
        );
        op_in(on, hinge, letter_toward(state, on, toward), 10.0)
    };
    let (outward, inward) = ([-1.0, 0.0, 0.0], [1.0, 0.0, 0.0]);
    let alone = folded(
        FoldParent::Spatial(&one),
        &turn_wall(&one, outward),
        "outward, the left top alone",
    );
    assert_eq!(alone.report.carried, vec![face(&one, LEFT_TOP.3)]);
    spatial(alone, "outward, the left top alone");

    let refusal = refused(
        FoldParent::Spatial(&two),
        &turn_wall(&two, outward),
        "outward, both tops",
    );
    assert_eq!(refusal.code(), "nothing_stays", "{refusal}");

    let landed = folded(
        FoldParent::Spatial(&two),
        &turn_wall(&two, inward),
        "inward, both tops",
    );
    assert_eq!(landed.report.carried, vec![face(&two, LEFT_TOP.3)]);
    let state = spatial(landed, "inward, both tops");
    let (a, b) = (face(&state, LEFT_TOP.3), face(&state, RIGHT_TOP.3));
    assert_ne!(
        state.plane_of()[position(&state, LEFT_TOP.3)],
        state.plane_of()[position(&state, RIGHT_TOP.3)]
    );
    let pair = oristudio_layer_order::FacePair::new(a, b).unwrap_or_else(|| unreachable!());
    assert!(!state.parts().order.contains(pair));
}

// ---------------------------------------------------------------------------
// Case 8: a standing flap with its edge folded in, folded down
// ---------------------------------------------------------------------------

/// The mockup's sheet (plan, Phase 0): the left edge folded flat to
/// x = 0.25, the right flap standing on x = 0.75, and its edge strip, hinged
/// on x = 0.875, folded in 90° toward the base.
fn edge_folded_in() -> SpatialState {
    let flat = square()
        .fold(&PlainFold::new(
            x_eq(0.25),
            Side::Negative,
            Direction::Valley,
        ))
        .unwrap_or_else(|e| panic!("{e}"))
        .state;
    let raise = SpatialFold::from_plain(
        &flat,
        &PlainFold::new(x_eq(0.75), Side::Positive, Direction::Valley),
        turn(90.0),
    )
    .unwrap_or_else(|| unreachable!());
    let standing = spatial(
        folded(FoldParent::Flat(&flat), &raise, "the standing flap"),
        "the standing flap",
    );
    let parent = FoldParent::Spatial(&standing);
    let on = [0.8, 0.5];
    let strip = op_in(
        on,
        plane_line(parent, on, [0.875, 0.2], [0.875, 0.8], [0.95, 0.5]),
        letter_toward(&standing, on, [-1.0, 0.0, 0.0]),
        90.0,
    );
    spatial(
        folded(parent, &strip, "the edge folded in"),
        "the edge folded in",
    )
}

/// Verdict: contact at 135° in the mockup's sheet. Folding the flap down
/// about its hinge, toward the base, carries the strip, whose free edge comes
/// down onto the base when the flap stands at 135°, a turn of exactly 45°:
/// the motion stops the fold there (D1′; its edge on the base, a contact).
/// Down to the stop's detent, a unit or two short of it, is made, and there
/// the strip's free edge rests on the base (touching is not crossing). Any
/// turn past the detent is refused there, with the detent as the fix: at the
/// contact itself, a ten-thousandth of a degree past it, at 150° (where the
/// strip would cross the base, face against face) and at 180° (where it would
/// stand down through the base from the flap lying on it, standing paper).
#[test]
fn case_08_a_standing_flap_with_its_edge_folded_in_folds_down_until_the_edge_touches_the_base() {
    let state = edge_folded_in();
    let parent = FoldParent::Spatial(&state);
    let on = [0.8, 0.5];
    let hinge = model_line(
        &state,
        on,
        [0.75, 0.2, 0.0],
        [0.75, 0.8, 0.0],
        at(&state, on),
    );
    let letter = letter_toward(&state, on, [-1.0, 0.0, 0.0]);
    let down = |degrees: f64| op_in(on, hinge, letter, degrees);
    let strip = face(&state, [0.95, 0.5]);
    let stop = the_stop(parent, &down(90.0), 45f64.to_radians(), "down");
    assert!(!stop.edge_on);
    assert_eq!(stop.faces, [strip, face(&state, [0.5, 0.5])]);
    // On a whole unit, so one unit back from it, whatever its last bits.
    assert_eq!(i64::from(stop.detent), units(45.0) - 1, "{stop:?}");

    let landed = folded(parent, &at_detent(&down(90.0), &stop), "down to the detent");
    assert_eq!(landed.report.carried, vec![strip]);
    let touching = spatial(landed, "down to the detent");
    // The strip's free edge lies on the base, at x = 0.75 − 0.125·√2.
    let edge_x = 0.75 - 0.125 * 2f64.sqrt();
    for y in [0.1, 0.5, 0.9] {
        let p = at(&touching, [0.99999, y]);
        assert!(
            p[2].abs() < 1e-5 && (p[0] - edge_x).abs() < 1e-4,
            "{y}: {p:?}"
        );
    }
    let flap_hinge = touching
        .parts()
        .creases
        .iter()
        .find(|c| {
            let [a, b] = c.vertices.map(|v| touching.parts().vertices[v.0 as usize]);
            c.kind.is_folded() && (a[0] - 0.75).abs() < 1e-12 && (b[0] - 0.75).abs() < 1e-12
        })
        .unwrap_or_else(|| unreachable!());
    assert_eq!(
        signed_units(flap_hinge, &touching.parts().open),
        Some(units(90.0) + i64::from(stop.detent))
    );

    for degrees in [45.0, 45.0001, 60.0, 90.0] {
        let case = format!("down to {}°", 90.0 + degrees);
        let past = refused(parent, &down(degrees), &case);
        assert_eq!(past.refusal, stop.refusal(), "{case}");
        assert_eq!(past.code(), "fold_sweeps_through_paper", "{case}");
        assert!(
            past.fixes.contains(&Fix::StopAt { turn: stop.detent }),
            "{case}: {:?}",
            past.fixes
        );
    }
}

// ---------------------------------------------------------------------------
// Case 9: a flap folded over toward a flap standing on the same hinge
// ---------------------------------------------------------------------------

/// Verdict (D2): it stops at the standing flap's angle. Folding the left half
/// toward the right half, standing at 90° on the same hinge: 135° is refused
/// at 90°, with 90° as the fix; 60° and 90° land. At 90° the model lies flat
/// again, its paper that stayed off the table, so it needs `up` (D5).
#[test]
fn case_09_a_fold_toward_a_flap_standing_on_its_hinge_stops_at_its_angle() {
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

// ---------------------------------------------------------------------------
// Case 10: Edit's 1×4 strip and its M/V variants
// ---------------------------------------------------------------------------

/// A 4:1 strip: the sheet [0, 1] × [0, 0.25].
fn strip_sheet() -> State {
    let sheet = Sheet::rectangle(4.0, 1.0).unwrap_or_else(|e| panic!("{e}"));
    State::flat(sheet, StartSide::Front).unwrap_or_else(|e| panic!("{e}"))
}

fn letter_of(sign: i64) -> Letter {
    if sign > 0 { Valley } else { Mountain }
}

/// Edit's 1×4 strip (`crates/oristudio-cp/tests/folding3d_order.rs`) in
/// Fold: creases at x = 0.25, 0.5 and 0.75 (F0 to F3, left to right), made
/// by three 3D folds in turn: c1 by `signs[0]`·90° (F1 to F3 move), c2 by
/// `signs[1]`·180° on the hanging paper (F2 and F3 fold back along F1), c3 by
/// `signs[2]`·90° (F3 turns). Each letter is read on the front of the face
/// the crease leaves from, which is FOLD's sign. A refusal names the fold
/// (1 to 3) that refused.
fn strip_by_folding(signs: [i64; 3]) -> Result<SpatialState, (usize, SpatialRefused)> {
    let flat = strip_sheet();
    let direction = if signs[0] > 0 {
        Direction::Valley
    } else {
        Direction::Mountain
    };
    let first = SpatialFold::from_plain(
        &flat,
        &PlainFold::new(x_eq(0.25), Side::Positive, direction),
        turn(90.0),
    )
    .unwrap_or_else(|| unreachable!());
    let one = FoldParent::Flat(&flat)
        .fold(&first)
        .map_err(|e| (1, e))
        .map(|landed| spatial(landed, "c1"))?;
    let on = [0.4, 0.125];
    let line = plane_line(
        FoldParent::Spatial(&one),
        on,
        [0.5, 0.05],
        [0.5, 0.2],
        [0.75, 0.125],
    );
    let two = FoldParent::Spatial(&one)
        .fold(&op_in(on, line, letter_of(signs[1]), 180.0))
        .map_err(|e| (2, e))
        .map(|landed| spatial(landed, "c2"))?;
    let on = [0.6, 0.125];
    let line = plane_line(
        FoldParent::Spatial(&two),
        on,
        [0.75, 0.05],
        [0.75, 0.2],
        [0.9, 0.125],
    );
    FoldParent::Spatial(&two)
        .fold(&op_in(on, line, letter_of(signs[2]), 90.0))
        .map_err(|e| (3, e))
        .map(|landed| spatial(landed, "c3"))
}

/// The strip's crease pattern at (signs·90, signs·180, signs·90), built by
/// hand on the precreased strip: what Edit's solver is asked about.
fn strip_by_hand(signs: [i64; 3]) -> SpatialParts {
    let mut state = strip_sheet();
    for c in [0.25, 0.5, 0.75] {
        state = state
            .precrease(&PlainFold::new(x_eq(c), Side::Positive, Direction::Valley))
            .unwrap_or_else(|e| panic!("{e}"))
            .state;
    }
    let mut parts = SpatialParts::from_state(&state);
    for (i, c) in [0.25, 0.5, 0.75].into_iter().enumerate() {
        let k = parts
            .creases
            .iter()
            .position(|crease| {
                crease.kind != CreaseKind::Border
                    && crease
                        .vertices
                        .iter()
                        .all(|v| parts.vertices[v.0 as usize][0] == c)
            })
            .unwrap_or_else(|| panic!("no crease at x = {c}"));
        parts.creases[k].kind = CreaseKind::Folded(letter_of(signs[i]));
        if i != 1 {
            let quarter = FoldAngle::from_degrees(90.0).unwrap_or_else(|| unreachable!());
            parts.open.insert(parts.creases[k].id, quarter);
        }
    }
    parts
}

/// Whether Edit's own solver (`order_segments`) finds an order with no
/// crossing for the crease pattern of `parts`.
fn edit_orders(parts: &SpatialParts) -> bool {
    let segments = gate_segments(&parts.sheet, &parts.vertices, &parts.creases, &parts.open)
        .unwrap_or_else(|| unreachable!());
    let admission = admit_with(&segments, 1, Fold3dTolerances::DEFAULT)
        .unwrap_or_else(|e| panic!("Edit's gate: {e}"));
    order_segments(&admission.placement, Fold3dTolerances::DEFAULT)
        .is_ok_and(|ordering| ordering.crossing_count == 0)
}

/// Verdict: Edit's solver finds an order for 6 of the 8 variants
/// ((−90, −180, −90) and (+90, +180, +90) have none), and Fold's fold
/// sequence reaches 4 of 8. The c2 fold of the other four swings the hanging
/// paper down toward F0 (landed, it would lie on the side of F1 that F0 rises
/// toward, across the line c1 leaves the table at, so F0 would pierce it):
/// the motion stops it at 135°, where F3's plane reaches F0's far end at
/// x = 0, a contact (D1′), so c2 is refused there with that stop's detent.
/// Two of those four have a valid end state that this sequence cannot reach.
/// Every variant the folds reach is one Edit's solver orders, with the
/// creases at the variant's angles.
#[test]
fn case_10_edits_strip_and_its_variants() {
    const SIGNS: [[i64; 3]; 8] = [
        [-1, 1, 1],
        [-1, 1, -1],
        [-1, -1, 1],
        [-1, -1, -1],
        [1, -1, -1],
        [1, -1, 1],
        [1, 1, -1],
        [1, 1, 1],
    ];
    let mut unordered = Vec::new();
    let mut reached = Vec::new();
    let mut table = Vec::new();
    for signs in SIGNS {
        let name = format!(
            "({:+}, {:+}, {:+})",
            signs[0] * 90,
            signs[1] * 180,
            signs[2] * 90
        );
        let orders = edit_orders(&strip_by_hand(signs));
        if !orders {
            unordered.push(signs);
        }
        let folds = match strip_by_folding(signs) {
            Ok(state) => {
                assert!(orders, "{name}: reached, but Edit's solver orders none");
                assert!(edit_orders(state.parts()), "{name}: the state reached");
                let mut angles: Vec<i64> = state
                    .parts()
                    .creases
                    .iter()
                    .filter_map(|c| {
                        signed_units(c, &state.parts().open).filter(|_| c.kind.is_folded())
                    })
                    .collect();
                angles.sort_unstable();
                let mut want = vec![
                    signs[0] * units(90.0),
                    signs[1] * units(180.0),
                    signs[2] * units(90.0),
                ];
                want.sort_unstable();
                assert_eq!(angles, want, "{name}");
                reached.push(signs);
                "reached".to_string()
            }
            Err((at, refused)) => {
                assert_eq!(at, 2, "{name}: refused at c{at}: {refused}");
                assert_eq!(refused.code(), "fold_sweeps_through_paper", "{name}");
                let SpatialRefusal::SweepsThroughPaper { turn, .. } = refused.refusal else {
                    unreachable!()
                };
                // A contact on a whole unit: one unit back from it.
                assert_eq!(i64::from(turn), units(135.0) - 1, "{name}");
                assert!(
                    refused.fixes.contains(&Fix::StopAt { turn }),
                    "{name}: {:?}",
                    refused.fixes
                );
                format!("refused at c{at} as {} at {turn}", refused.code())
            }
        };
        table.push(format!(
            "{name}: Edit's solver orders it: {orders}; Fold's folds: {folds}"
        ));
    }
    for row in &table {
        eprintln!("  {row}");
    }
    assert_eq!(
        unordered,
        [[-1, -1, -1], [1, 1, 1]],
        "the variants Edit's solver orders none of"
    );
    assert_eq!(
        reached,
        [[-1, 1, 1], [-1, 1, -1], [1, -1, -1], [1, -1, 1]],
        "the variants Fold's folds reach"
    );
}

// ---------------------------------------------------------------------------
// Case 11: a carried flap sweeping through a standing wall
// ---------------------------------------------------------------------------

/// The spike's sheet for case 11, precreased at x = 0.7 first: the left edge
/// folded flat to x = 0.1; the stack left of x = 0.35 raised 143.13°, so it
/// leans over the base at 36.87° (3-4-5) out to (0.55, 0.15); the strip right
/// of x = 0.75 standing at 90°.
fn under_a_leaning_wall() -> SpatialState {
    let precreased = square()
        .precrease(&PlainFold::new(
            x_eq(0.7),
            Side::Positive,
            Direction::Valley,
        ))
        .unwrap_or_else(|e| panic!("{e}"))
        .state;
    leaning_wall_on(precreased)
}

/// Case 11's leaning wall and standing strip on the flat state `flat`.
fn leaning_wall_on(flat: State) -> SpatialState {
    let edge = flat
        .fold(&PlainFold::new(
            x_eq(0.1),
            Side::Negative,
            Direction::Valley,
        ))
        .unwrap_or_else(|e| panic!("{e}"))
        .state;
    let lean = 180.0 - 0.6f64.atan2(0.8).to_degrees();
    let wall_op = SpatialFold::from_plain(
        &edge,
        &PlainFold::new(x_eq(0.35), Side::Negative, Direction::Valley),
        turn(lean),
    )
    .unwrap_or_else(|| unreachable!());
    let wall = spatial(
        folded(FoldParent::Flat(&edge), &wall_op, "the leaning wall"),
        "the leaning wall",
    );
    let tip = at(&wall, [0.10001, 0.5]);
    assert!(near(tip, [0.55, 0.5, 0.15], 1e-4), "{tip:?}");
    let strip = SpatialFold::new([0.5, 0.5], x_eq(0.75), Side::Positive, Valley, turn(90.0));
    spatial(
        folded(FoldParent::Spatial(&wall), &strip, "the standing strip"),
        "the standing strip",
    )
}

/// Verdict (D1′): refused with the stop at the contact, and the fold to the
/// stop made; the end state passes every end-state check, so only the motion
/// sees it. The paper right of x = 0.7 turns up 90°, carrying the standing
/// strip, which would swing over and come to lie level 0.05 up, under the
/// leaning wall, from x = 0.45 to 0.7: a clean end state, which the gate and
/// the thick-layer oracle accept, built here by hand. But on the way the
/// strip passes through the wall: the wall's top edge, (0.55, 0.15), lies on
/// the strip's face, (0.7, 0) + 0.05·(cos φ, sin φ) + s·(−sin φ, cos φ), when
/// sin φ − cos φ = 1/3, at φ = 45° + asin(√2/6) = 58.63°, s = 0.206 of the
/// strip's 0.25. So the fold is refused there, naming the strip and the wall,
/// with that stop's detent as the fix; the fold to the detent is made and
/// realised by the oracle, and one unit past the stop is refused.
#[test]
fn case_11_a_carried_flap_sweeping_through_a_standing_wall_is_stopped_where_it_meets_it() {
    let state = under_a_leaning_wall();
    let parent = FoldParent::Spatial(&state);
    let op = SpatialFold::new([0.5, 0.5], x_eq(0.7), Side::Positive, Valley, turn(90.0));
    let ideal = std::f64::consts::FRAC_PI_4 + (2f64.sqrt() / 6.0).asin();
    assert!((ideal.to_degrees() - 58.63).abs() < 0.01);
    // The wall's turn is the 3-4-5 lean to Edit's unit, so its top edge lies
    // at (0.35 + 0.25 cos λ, 0.25 sin λ) for λ = 180° less that turn; it is
    // on the strip's face where a cos φ + b sin φ = 0.05, (a, b) the edge
    // less (0.7, 0).
    let lean = std::f64::consts::PI
        - turn(180.0 - 0.6f64.atan2(0.8).to_degrees())
            .degrees()
            .to_radians();
    let (a, b) = (0.25 * lean.cos() - 0.35, 0.25 * lean.sin());
    let met = b.atan2(a) - (0.05 / a.hypot(b)).acos();
    assert!((met - ideal).abs() < 1e-8, "{met} vs {ideal}");
    let stop = the_stop(parent, &op, met, "the carried strip");
    assert!(!stop.edge_on);
    assert_eq!(
        stop.detent,
        oristudio_fold::spatial::detent(stop.angle, false)
    );
    let strip = face(&state, [0.9, 0.5]);
    let walls = [face(&state, [0.2, 0.5]), face(&state, [0.05, 0.5])];
    assert_eq!(stop.faces[0], strip, "{stop:?}");
    assert!(walls.contains(&stop.faces[1]), "{stop:?}");

    let refusal = refused(parent, &op, "the carried strip at 90°");
    assert_eq!(refusal.refusal, stop.refusal());
    assert_eq!(refusal.code(), "fold_sweeps_through_paper");
    assert!(
        refusal.fixes.contains(&Fix::StopAt { turn: stop.detent }),
        "{:?}",
        refusal.fixes
    );
    let landed = folded(parent, &at_detent(&op, &stop), "to the detent");
    assert_eq!(landed.report.carried, vec![strip]);
    spatial(landed, "to the detent");
    let past = SpatialFold {
        turn: Turn::from_units(
            (stop.angle.to_degrees() * f64::from(FoldAngle::UNITS_PER_DEGREE)).floor() as u32 + 1,
        )
        .unwrap_or_else(|| unreachable!()),
        ..op.clone()
    };
    assert_eq!(
        refused(parent, &past, "one unit past the stop").refusal,
        stop.refusal()
    );

    // The end state at 90°, built by hand: the crease at x = 0.7 a valley
    // at 90°, the paper that stays where it is. Every end-state check (Edit's
    // gate, validity 1–8b) accepts it, and the oracle realises it.
    let mut parts = state.parts().clone();
    let k = parts
        .creases
        .iter()
        .position(|c| {
            c.kind == CreaseKind::Flat(Valley)
                && c.vertices
                    .iter()
                    .all(|v| (parts.vertices[v.0 as usize][0] - 0.7).abs() < 1e-12)
        })
        .unwrap_or_else(|| panic!("no crease at x = 0.7"));
    parts.creases[k].kind = CreaseKind::Folded(Valley);
    let quarter = FoldAngle::from_degrees(90.0).unwrap_or_else(|| unreachable!());
    parts.open.insert(parts.creases[k].id, quarter);
    let base = face(&state, [0.5, 0.5]);
    parts.root = base;
    parts.root_pose = state.pose(base).unwrap_or_else(|| unreachable!());
    let end = SpatialState::make(parts).unwrap_or_else(|e| panic!("the end state: {e}"));
    realised(&end, "the end state");
    let strip_end = at(&end, [0.99, 0.5]);
    assert!(near(strip_end, [0.46, 0.5, 0.05], 1e-9), "{strip_end:?}");
}

/// The detent of a contact (plan, "The detent"): rounded toward the start,
/// then one unit further back, so a stop just past a unit boundary has its
/// detent one unit short of the boundary, a stop just short of one two units
/// short, and a stop on one, give or take rounding (`ON_A_UNIT`), one unit
/// short. Case 11's sheet with the base folded on x = c, c moved by parts in
/// 10¹¹ so that the strip meets the wall a hundredth of a unit past, short of
/// and on the unit nearest case 11's stop (the contact in closed form:
/// a cos φ + b sin φ = 0.75 − c, for (a, b) the wall's top edge less (c, 0)).
/// Each way the fold to the detent is made and realised by the oracle, and
/// every turn past it is refused at it: the unit after the detent, and the
/// first unit past the stop.
#[test]
fn a_contact_stop_just_past_or_just_short_of_a_unit_has_its_detent_back_from_it() {
    let lean = std::f64::consts::PI
        - turn(180.0 - 0.6f64.atan2(0.8).to_degrees())
            .degrees()
            .to_radians();
    let edge = [0.35 + 0.25 * lean.cos(), 0.25 * lean.sin()];
    let units_of = |phi: f64| phi.to_degrees() * f64::from(FoldAngle::UNITS_PER_DEGREE);
    let contact = |c: f64| {
        let (a, b) = (edge[0] - c, edge[1]);
        b.atan2(a) - ((0.75 - c) / a.hypot(b)).acos()
    };
    // The contact moves monotonically with c near 0.7; bisect for a target
    // unit.
    let line_for = |target: f64| {
        let (mut lo, mut hi) = (0.69, 0.71);
        let rising = contact(hi) > contact(lo);
        let below = |c: f64| (units_of(contact(c)) < target) == rising;
        assert!(below(lo) && !below(hi), "{target} out of reach");
        for _ in 0..200 {
            let mid = 0.5 * (lo + hi);
            if below(mid) {
                lo = mid;
            } else {
                hi = mid;
            }
        }
        0.5 * (lo + hi)
    };
    let state = leaning_wall_on(square());
    let parent = FoldParent::Spatial(&state);
    let nearest = units_of(contact(0.7)).round();
    for (case, offset, back) in [
        ("just past", 0.01, 1.0),
        ("just short", -0.01, 2.0),
        ("on it", 0.0, 1.0),
    ] {
        let target = nearest + offset;
        let c = line_for(target);
        let op = SpatialFold::new([0.5, 0.5], x_eq(c), Side::Positive, Valley, turn(90.0));
        let stop = the_stop(parent, &op, contact(c), case);
        let at = units_of(stop.angle);
        assert!((at - target).abs() < 1e-4, "{case}: {at} vs {target}");
        assert!(!stop.edge_on, "{case}");
        assert_eq!(f64::from(stop.detent), nearest - back, "{case}: {stop:?}");
        let to = |units: u32| SpatialFold {
            turn: Turn::from_units(units).unwrap_or_else(|| unreachable!()),
            ..op.clone()
        };
        spatial(
            folded(parent, &to(stop.detent), case),
            &format!("{case}, to the detent"),
        );
        for past in [stop.detent + 1, at.ceil() as u32] {
            let refusal = refused(parent, &to(past), case);
            assert_eq!(refusal.refusal, stop.refusal(), "{case}, {past}");
            assert!(
                refusal.fixes.contains(&Fix::StopAt { turn: stop.detent }),
                "{case}, {past}: {:?}",
                refusal.fixes
            );
        }
    }
}

// ---------------------------------------------------------------------------
// The chirality pins
// ---------------------------------------------------------------------------

/// How a pin is drawn: as written, or mirrored through x = y. Reading Edit's
/// placement through S = diag(1, −1, 1) changes nothing of a turn about a
/// line along y and reverses one about a line along x, so the mirror is
/// where a handedness slip shows. A mirror image of paper is paper, and its
/// expected sides are the mirror image too, each worked out by hand.
#[derive(Debug, Clone, Copy, PartialEq)]
enum Drawn {
    AsWritten,
    Mirrored,
}

impl Drawn {
    const BOTH: [Drawn; 2] = [Drawn::AsWritten, Drawn::Mirrored];

    fn at(self, p: Point) -> Point {
        match self {
            Drawn::AsWritten => p,
            Drawn::Mirrored => [p[1], p[0]],
        }
    }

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

    /// The line y = `c`, as drawn.
    fn cross_line(self, c: f64) -> Line {
        match self {
            Drawn::AsWritten => y_eq(c),
            Drawn::Mirrored => x_eq(c),
        }
    }
}

/// Chirality pin 1, a mirrored stack. The top half folded flat onto the
/// bottom half (a valley along y = 0.5) makes a stack of two layers, the
/// folded half on top. Its right end, beyond x = 0.75, is then raised 90°:
/// by a valley it turns up and over toward −x, which carries the side that
/// faced +z to face −x, so the layer that lay on top ends on the −x side of
/// the other, toward the base; by a mountain it turns down, and the top layer
/// ends on the +x side. Worked out by hand from the turn alone, and held
/// three ways: the stored side read along the placed normals, the placed
/// normals themselves, and the plane's own order read against its up. A
/// stack reported mirrored, or a mirrored placement, fails one of them; so
/// does the same pin drawn mirrored through x = y.
#[test]
fn chirality_pin_a_raised_stack_keeps_its_layers_in_order() {
    for drawn in Drawn::BOTH {
        let fold = PlainFold::new(
            drawn.cross_line(0.5),
            Side::of_point(&drawn.cross_line(0.5), drawn.at([0.5, 0.9]))
                .unwrap_or_else(|| unreachable!()),
            Direction::Valley,
        );
        let stacked = square().fold(&fold).unwrap_or_else(|e| panic!("{e}")).state;
        for (letter, outward) in [(Valley, -1.0), (Mountain, 1.0)] {
            let case = format!("{drawn:?}, raised by a {letter:?}");
            let line = drawn.line(0.75);
            let side =
                Side::of_point(&line, drawn.at([0.9, 0.25])).unwrap_or_else(|| unreachable!());
            let raise = PlainFold::new(
                line,
                side,
                if letter == Valley {
                    Direction::Valley
                } else {
                    Direction::Mountain
                },
            );
            let op = SpatialFold::from_plain(&stacked, &raise, turn(90.0))
                .unwrap_or_else(|| unreachable!());
            let state = spatial(folded(FoldParent::Flat(&stacked), &op, &case), &case);
            // The layer that lay below: the bottom half's end, front up; the
            // one on top: the folded half's end, front down.
            let (below, on_top) = (drawn.at([0.9, 0.25]), drawn.at([0.9, 0.75]));
            let (lower, upper) = (face(&state, below), face(&state, on_top));
            let toward = drawn.image([outward, 0.0, 0.0]);
            assert!(near(normal(&state, below), toward, 1e-12), "{case}");
            assert!(
                near(normal(&state, on_top), thick::scale(toward, -1.0), 1e-12),
                "{case}"
            );
            assert!(lies_toward(&state, upper, lower, toward), "{case}");
            assert!(!lies_toward(&state, lower, upper, toward), "{case}");
            let up = state
                .plane_view_of(upper)
                .unwrap_or_else(|| unreachable!())
                .frame()
                .up;
            assert_eq!(
                above_in_plane(&state, upper, lower),
                Some(dot(up, toward) > 0.0),
                "{case}: the plane's order"
            );
            // The stack stands where the turn puts it.
            let at_line = drawn.image([0.75, 0.25, 0.15]);
            let want = if letter == Valley {
                at_line
            } else {
                drawn.image([0.75, 0.25, -0.15])
            };
            assert!(near(at(&state, below), want, 1e-12), "{case}");
        }
    }
}

/// Chirality pin 2, an arrival side that a sign slip would flip. On the
/// strip standing beyond x = 0.75 (its front facing the base, −x), the part
/// above sheet x = 0.9 is folded flat onto the rest of the strip. From
/// inside, toward the base, it is a valley on the strip's front and arrives
/// from the −x side, so it lies there; from outside it is a mountain and lies
/// on the +x side. Either way it lands at the reflection of each point in the
/// line, 0.15 up, its front turned to face the other way. A slip in the
/// letter's reading on a raised face, in the turn's sense or in the arrival's
/// velocity puts it on the other side; so does one in Edit's frame, which the
/// same pin drawn mirrored through x = y would show.
#[test]
fn chirality_pin_a_fold_flat_on_a_standing_flap_lies_on_the_side_it_arrives_from() {
    for drawn in Drawn::BOTH {
        let line = drawn.line(0.75);
        let side = Side::of_point(&line, drawn.at([0.9, 0.5])).unwrap_or_else(|| unreachable!());
        let raise = SpatialFold::new(drawn.at([0.99, 0.5]), line, side, Valley, turn(90.0));
        let standing = spatial(
            folded(FoldParent::Flat(&square()), &raise, "the standing strip"),
            "the standing strip",
        );
        let parent = FoldParent::Spatial(&standing);
        let on = drawn.at([0.8, 0.5]);
        let inside = drawn.image([-1.0, 0.0, 0.0]);
        assert!(near(normal(&standing, on), inside, 1e-12), "{drawn:?}");
        let top_line = plane_line(
            parent,
            on,
            drawn.at([0.9, 0.2]),
            drawn.at([0.9, 0.8]),
            drawn.at([0.95, 0.5]),
        );
        for (from, toward, letter) in [
            ("inside", inside, Valley),
            ("outside", thick::scale(inside, -1.0), Mountain),
        ] {
            let case = format!("{drawn:?}, from {from}");
            assert_eq!(letter_toward(&standing, on, toward), letter, "{case}");
            let state = spatial(
                folded(parent, &op_in(on, top_line, letter, 180.0), &case),
                &case,
            );
            let (top, strip) = (face(&state, drawn.at([0.95, 0.5])), face(&state, on));
            assert!(
                near(
                    at(&state, drawn.at([0.95, 0.5])),
                    drawn.image([0.75, 0.5, 0.1]),
                    1e-12
                ),
                "{case}"
            );
            assert!(
                near(
                    normal(&state, drawn.at([0.95, 0.5])),
                    thick::scale(inside, -1.0),
                    1e-12
                ),
                "{case}"
            );
            assert!(lies_toward(&state, top, strip, toward), "{case}");
            let up = state
                .plane_view_of(strip)
                .unwrap_or_else(|| unreachable!())
                .frame()
                .up;
            assert_eq!(
                above_in_plane(&state, top, strip),
                Some(dot(up, toward) > 0.0),
                "{case}: the plane's order"
            );
            let crease = state
                .parts()
                .creases
                .iter()
                .find(|c| {
                    let [a, b] = c
                        .vertices
                        .map(|v| drawn.at(state.parts().vertices[v.0 as usize]));
                    c.kind.is_folded() && (a[0] - 0.9).abs() < 1e-12 && (b[0] - 0.9).abs() < 1e-12
                })
                .unwrap_or_else(|| panic!("{case}: no crease at 0.9"));
            assert_eq!(crease.kind, CreaseKind::Folded(letter), "{case}");
        }
    }
}
