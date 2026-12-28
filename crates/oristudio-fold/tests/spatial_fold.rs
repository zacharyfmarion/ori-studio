//! The 3D fold (`implementation-plans/fold-3d-folds.md`, "The 3D fold",
//! "Closure in 3D", "Landing and ordering"): its rules, each with a fold it
//! refuses and one it admits, and exit criterion 1, the equivalence of the 3D
//! path at a full turn with the flat kernel over the random campaign.
//!
//! The plan's named cases (exit criterion 3) and the chirality pins are in
//! `spatial_fold_cases.rs`; exit criterion 2 over the campaign and the random
//! 3D campaign in `spatial_fold_campaigns.rs`.
//!
//! Every 3D state a fold makes here is also judged by the thick-layer oracle
//! (`thick`), the one judge that is not Edit.

#![cfg(feature = "kernel")]

mod payload;
mod spatial_support;
mod support;
mod thick;

use std::collections::BTreeMap;

use oristudio_fold::random::{Op, Outcome, Sequence};
use oristudio_fold::spatial::detent;
use oristudio_fold::{
    ClosurePolicy, CreaseKind, Direction, Fix, FoldParent, FoldRefusal, Hinge, Normalised,
    Placement, PlainFold, Seed, Sheet, Side, SpatialFold, SpatialRefusal, SpatialRefused,
    SpatialState, StartSide, State, Turn, UpSide,
};
use oristudio_geometry::Line;
use spatial_support::*;
use support::{Point, x_eq};

// ---------------------------------------------------------------------------
// A flat parent at a partial turn, and a fold that stands
// ---------------------------------------------------------------------------

/// Finishing a raise to 180° lands the flat fold, and returning it to 0°
/// lands the precrease, bit for bit at the step after: a fold that stands,
/// set to a target angle along its own crease (`crease_fold`). Exit criterion
/// 2 on one fold; `spatial_fold_campaigns.rs` runs it over the campaign.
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

/// A fold that stands turns the flap clicked, from whichever of its faces:
/// the crease's face in that flap reads the turn's sign. The square,
/// precreased at x = 0.25, with its right half folded flat over its left:
/// the bend at x = 0.5 set to 90° from either face of the left half swings
/// the left half down off the right one, the same fold both times, and from
/// the right half it lifts the right half. Each sets the bend to 90°.
#[test]
fn a_fold_that_stands_turns_the_flap_clicked_from_any_of_its_faces() {
    let creased = square()
        .precrease(&PlainFold::new(
            x_eq(0.25),
            Side::Positive,
            Direction::Valley,
        ))
        .unwrap_or_else(|e| panic!("{e}"))
        .state;
    let bent = creased
        .fold(&PlainFold::new(
            x_eq(0.5),
            Side::Positive,
            Direction::Valley,
        ))
        .unwrap_or_else(|e| panic!("{e}"))
        .state;
    let bend = bent
        .creases()
        .iter()
        .find(|c| c.kind.is_folded())
        .map(|c| c.id)
        .unwrap_or_else(|| unreachable!());
    let parent = FoldParent::Flat(&bent);
    let left = vec![
        support::face(&bent, [0.1, 0.5]),
        support::face(&bent, [0.4, 0.5]),
    ];
    let right = vec![support::face(&bent, [0.75, 0.5])];
    let mut swung = Vec::new();
    for (on, moves, rises) in [
        ([0.1, 0.5], &left, false),
        ([0.4, 0.5], &left, false),
        ([0.75, 0.5], &right, true),
    ] {
        let case = format!("clicked at {on:?}");
        let op = parent
            .crease_fold(on, [0.5, 0.5], units(90.0))
            .unwrap_or_else(|e| panic!("{case}: refused as {}: {e}", e.code()));
        let landed = folded(parent, &op, &case);
        let mut moved = landed.report.fold.analysis.moving.clone();
        moved.sort_unstable();
        assert_eq!(&moved, moves, "{case}");
        assert_eq!(
            landed.report.hinges,
            vec![Hinge {
                edge: bend,
                from: units(180.0),
                to: units(90.0),
            }],
            "{case}"
        );
        let state = spatial(landed, &case);
        assert_eq!(at(&state, on)[2] > 0.0, rises, "{case}");
        swung.push(format!("{:?}", state.parts()));
    }
    assert_eq!(swung[0], swung[1], "the left half's faces fold it alike");
}

/// A fold that stands is refused when what its flap takes along moves the
/// crease's other face too, so the crease would be carried and not turned.
/// A 4 × 1 strip rolled up: the paper beyond x = 0.3 folded over the paper
/// short of it, and its end, beyond that paper's far edge, wrapped under it
/// and out past the bend. Opening the bend from the paper short of it
/// pushes that paper down into the wrapped end, which takes the paper on
/// top along; opening it from the paper on top pulls the wrapped end up
/// into the paper short of the bend. Both are refused, naming the bend.
#[test]
fn a_fold_that_stands_is_refused_when_its_flap_takes_the_creases_other_face_along() {
    let sheet = Sheet::rectangle(4.0, 1.0).unwrap_or_else(|e| panic!("{e}"));
    let strip = State::flat(sheet, StartSide::Front).unwrap_or_else(|e| panic!("{e}"));
    let over = support::fold(
        &strip,
        &PlainFold::new(x_eq(0.3), Side::Positive, Direction::Valley),
    );
    let rolled = support::fold(
        &over.state,
        &PlainFold::new(x_eq(0.0), Side::Negative, Direction::Mountain),
    )
    .state;
    let y = 0.125;
    let bend = [0.3, y];
    let edge = rolled
        .creases()
        .iter()
        .find(|c| {
            c.kind.is_folded()
                && c.vertices
                    .iter()
                    .all(|v| (rolled.vertices()[v.0 as usize][0] - 0.3).abs() < 1e-12)
        })
        .map(|c| c.id)
        .unwrap_or_else(|| unreachable!());
    let parent = FoldParent::Flat(&rolled);
    for on in [[0.15, y], [0.45, y]] {
        let refusal = parent.crease_fold(on, bend, units(90.0)).err();
        assert_eq!(
            refusal.map(|e| e.refusal),
            Some(SpatialRefusal::CreaseNotHinge { edge, point: on }),
            "clicked at {on:?}"
        );
    }
}

/// A fold that stands is refused on a flap its crease is not a hinge of:
/// the strip short of x = 0.25 folded over, its tip beyond x = 0.4 raised
/// 90°. Clicked on the base beside the tip, the flap that would turn is the
/// base's, which the tip's crease does not join to anything that stays, so
/// the crease would keep its angle: refused, naming it. Clicked on the tip,
/// the crease unfolds and the model lies flat again where it was.
#[test]
fn a_fold_that_stands_is_refused_on_a_flap_its_crease_does_not_hinge() {
    let strip = square()
        .fold(&PlainFold::new(
            x_eq(0.25),
            Side::Negative,
            Direction::Valley,
        ))
        .unwrap_or_else(|e| panic!("{e}"))
        .state;
    let tip = [0.05, 0.5];
    // The tip's front faces down, so up is a mountain on it.
    let raise = SpatialFold::new(tip, x_eq(0.4), Side::Positive, Mountain, turn(90.0))
        .with_seed(Seed::Flaps { at: vec![tip] });
    let raised = spatial(
        folded(FoldParent::Flat(&strip), &raise, "the tip raised"),
        "the tip raised",
    );
    assert!(at(&raised, tip)[2] > 0.0, "the tip stands up");
    let hinge = the_open_crease(&raised);
    let parent = FoldParent::Spatial(&raised);
    let beside = [0.45, 0.5];
    let refusal = parent.crease_fold(beside, [0.1, 0.5], 0).err();
    assert_eq!(
        refusal.as_ref().map(|e| &e.refusal),
        Some(&SpatialRefusal::CreaseNotHinge {
            edge: hinge,
            point: beside,
        })
    );
    assert_eq!(refusal.map(|e| e.code()), Some("crease_not_hinge"));

    let op = parent
        .crease_fold(tip, [0.1, 0.5], 0)
        .unwrap_or_else(|e| panic!("refused as {}: {e}", e.code()));
    let landed = folded(parent, &op, "the tip unfolded");
    let [unfolded] = landed.report.hinges[..] else {
        panic!("{:?}", landed.report.hinges);
    };
    assert_eq!(
        (unfolded.edge, unfolded.from.abs(), unfolded.to),
        (hinge, units(90.0), 0)
    );
    let (state, rebase) = flat(landed, "the tip unfolded");
    assert_eq!(rebase, None);
    assert_eq!(
        state.crease(hinge).map(|c| c.kind.is_folded()),
        Some(false),
        "the tip's crease is flat"
    );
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
// Closure in 3D, and the return to flat
// ---------------------------------------------------------------------------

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

/// A seed, a tuck's target or a depth pick on paper off the fold's plane
/// names none of its paper: `not_in_plane`, with no fix. On the flap
/// standing beyond x = 0.75, each names the base.
#[test]
fn a_seed_off_the_folds_plane_is_not_in_it() {
    let standing = raised_strip(0.75, true, Valley, 90.0);
    let parent = FoldParent::Spatial(&standing);
    let on = [0.8, 0.5];
    let line = plane_line(parent, on, [0.875, 0.2], [0.875, 0.8], [0.95, 0.5]);
    let base = [0.25, 0.5];
    let picks = [
        (
            "a seed on the base",
            op_in(on, line, Valley, 90.0).with_seed(Seed::Flaps { at: vec![base] }),
        ),
        (
            "a tuck over the base",
            op_in(on, line, Valley, 180.0).with_placement(Placement::Over { at: base }),
        ),
        (
            "a depth pick on the base",
            op_in(on, line, Valley, 90.0).with_seed(Seed::Depth {
                at: base,
                layers: 1,
            }),
        ),
    ];
    for (case, op) in picks {
        let refusal = refused(parent, &op, case);
        assert_eq!(
            refusal.refusal,
            SpatialRefusal::Flat(FoldRefusal::NotInPlane { point: base }),
            "{case}"
        );
        assert_eq!(refusal.code(), "not_in_plane", "{case}");
        assert!(refusal.fixes.is_empty(), "{case}: {:?}", refusal.fixes);
    }
    assert_eq!(
        parent.plane_image(on, base).err().map(|e| e.code()),
        Some("not_in_plane")
    );
}

/// Held paper reached from raised paper: the strip beyond x = 0.75, creased
/// across at y = 0.5 first, stands at 90°, so its hinge is two creases that
/// meet at (0.75, 0.5). A line on the base through that point, y = x − 0.25,
/// moving the paper above it, carries the strip's upper half, joined to the
/// moving base, and with it the lower half across the crease between them.
/// But the lower half's hinge lies on the piece of the lower base face that
/// stays, which the line splits off: the fold is refused, naming that hinge
/// and the two faces, though the lower base face's other piece moves.
#[test]
fn raised_paper_joined_to_the_piece_of_a_split_face_that_stays_is_held() {
    let creased = square()
        .precrease(&PlainFold::new(
            support::y_eq(0.5),
            Side::Positive,
            Direction::Valley,
        ))
        .unwrap_or_else(|e| panic!("{e}"))
        .state;
    let raise = SpatialFold::from_plain(
        &creased,
        &PlainFold::new(x_eq(0.75), Side::Positive, Direction::Valley),
        turn(90.0),
    )
    .unwrap_or_else(|| unreachable!());
    let standing = spatial(
        folded(FoldParent::Flat(&creased), &raise, "the creased strip"),
        "the creased strip",
    );
    let line = support::through([0.25, 0.0], [0.75, 0.5]);
    let side = support::side(&line, [0.3, 0.8]);
    let lower_hinge = standing
        .parts()
        .creases
        .iter()
        .find(|c| {
            let [a, b] = c.vertices.map(|v| standing.parts().vertices[v.0 as usize]);
            let ends = [a, b].map(|p| [(p[0] * 1e9).round(), (p[1] * 1e9).round()]);
            ends.contains(&[0.75e9, 0.0]) && ends.contains(&[0.75e9, 0.5e9])
        })
        .map(|c| c.id)
        .unwrap_or_else(|| panic!("no hinge from (0.75, 0) to (0.75, 0.5)"));
    for letter in [Valley, Mountain] {
        let op = SpatialFold::new([0.3, 0.8], line, side, letter, turn(60.0));
        let refusal = refused(
            FoldParent::Spatial(&standing),
            &op,
            "across the hinge's vertex",
        );
        assert_eq!(
            refusal.refusal,
            SpatialRefusal::PaperHeld {
                edge: lower_hinge,
                faces: [face(&standing, [0.9, 0.25]), face(&standing, [0.3, 0.25])],
            },
            "{letter:?}"
        );
    }
}

/// Drag-along's admitting half (plan, "Closure in 3D": "Faces of Π reached
/// through raised paper join, and rule (ii) runs again"). A box on a 4 × 1
/// strip: a wall up at x = 0.3, a roof at height 0.15, a wall down at
/// x = 0.45 and a foot on the table from x = 0.45 to 0.7, beside the base.
/// Turning the base's paper beyond x = 0.2 up by 30°, the walls and the roof
/// are carried, and the foot, on the table but reached only through them,
/// joins the table's closure as a flap it added: the whole box turns with
/// the base. A closure that may add no flap is refused, naming the foot's.
#[test]
fn paper_of_the_folds_plane_reached_through_raised_paper_joins_its_closure() {
    let sheet = Sheet::rectangle(4.0, 1.0).unwrap_or_else(|e| panic!("{e}"));
    let strip = State::flat(sheet, StartSide::Front).unwrap_or_else(|e| panic!("{e}"));
    let y = 0.125;
    let up = SpatialFold::new([0.1, y], x_eq(0.3), Side::Positive, Valley, turn(90.0));
    let mut boxed = spatial(
        folded(FoldParent::Flat(&strip), &up, "the wall up"),
        "the wall up",
    );
    // Each in the plane of the paper it turns from, at a sheet x.
    for (case, on, x, toward) in [
        ("the roof", [0.4, y], 0.45, [1.0, 0.0, 0.0]),
        ("the wall down", [0.5, y], 0.6, [0.0, 0.0, -1.0]),
        ("the foot", [0.7, y], 0.75, [1.0, 0.0, 0.0]),
    ] {
        let parent = FoldParent::Spatial(&boxed);
        let line = plane_line(parent, on, [x, 0.05], [x, 0.2], [x + 0.05, y]);
        let op = op_in(on, line, letter_toward(&boxed, on, toward), 90.0);
        boxed = spatial(folded(parent, &op, case), case);
    }
    let foot = [0.8, y];
    assert!(
        near(at(&boxed, foot), [0.5, y, 0.0], 1e-12),
        "the foot is on the table"
    );
    let base = [0.1, y];
    assert_eq!(
        position_plane(&boxed, foot),
        position_plane(&boxed, base),
        "the foot and the base share the table"
    );

    let parent = FoldParent::Spatial(&boxed);
    let line = plane_line(parent, base, [0.2, 0.05], [0.2, 0.2], [0.25, y]);
    let op = op_in(base, line, Valley, 30.0).with_seed(Seed::Flaps {
        at: vec![[0.25, y]],
    });
    let landed = folded(parent, &op, "the box turned");
    let analysis = &landed.report.fold.analysis;
    assert_eq!(
        (analysis.picked.clone(), analysis.added.clone()),
        (vec![0], vec![1])
    );
    assert_eq!(analysis.flaps[1].faces, vec![face(&boxed, foot)]);
    let mut carried = vec![
        face(&boxed, [0.4, y]),
        face(&boxed, [0.5, y]),
        face(&boxed, [0.7, y]),
    ];
    carried.sort_unstable();
    assert_eq!(landed.report.carried, carried);
    let turned = spatial(landed, "the box turned");
    let (s, c) = 30f64.to_radians().sin_cos();
    assert!(near(at(&turned, foot), [0.2 + 0.3 * c, y, 0.3 * s], 1e-12));

    let refusal = refused(
        parent,
        &op.with_closure(ClosurePolicy::Refuse),
        "no flap added",
    );
    assert_eq!(
        refusal.refusal,
        SpatialRefusal::Flat(FoldRefusal::ClosureAddsFlaps { added: vec![1] })
    );
    assert!(
        refusal
            .fixes
            .contains(&Fix::IncludeFlaps { flaps: vec![1] }),
        "{:?}",
        refusal.fixes
    );
}

/// The plane of the face strictly containing the sheet point.
fn position_plane(state: &SpatialState, p: Point) -> usize {
    state.plane_of()[position(state, p)]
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

/// Paper that would arrive from both sides of the paper it lands on (plan,
/// "Arrival side") is stopped by the motion where it first meets it, before
/// the landing could see it. The strip beyond x = 0.75 leans over the base at
/// 135°; a wall stands on x = 0.36 with its top folded in level at
/// h = 0.25·sin 45°, out to x = 0.543. Turning the base beyond x = 0.5 up by
/// 45° would carry the strip until it lies level at h too, from x = 0.427 to
/// 0.677, over the wall's top: its part short of 0.5 coming down onto the
/// wall's top and its part beyond up into it. But on the way the strip sweeps
/// through the wall top's free edge, (0.5 + u, h) with u = 0.22 − h: the edge
/// meets the strip's face at the turn φ with sin(φ + 135° − β) = 0.25·sin
/// 135° / r, for (u, h) at radius r and angle β about ℓ, 17.52°. So the fold
/// is refused there (`fold_sweeps_through_paper`), naming the strip and the
/// wall's top, with that stop's detent as the fix, and the fold to the detent
/// is made. The strip itself lands at 45° in other company, with nothing at
/// h. The arrival rule's own edge-on refusal is what the landing would have
/// said; the motion now says it first, where the paper meets.
#[test]
fn paper_that_would_arrive_from_both_sides_of_paper_is_stopped_where_it_meets_it() {
    let h = 0.25 * 45f64.to_radians().sin();
    let leaning = raised_strip(0.75, true, Valley, 135.0);
    let wall = SpatialFold::new([0.1, 0.5], x_eq(0.36), Side::Negative, Valley, turn(90.0));
    let walled = spatial(
        folded(FoldParent::Spatial(&leaning), &wall, "the wall"),
        "the wall",
    );
    let parent = FoldParent::Spatial(&walled);
    let on = [0.3, 0.5];
    let top = plane_line(parent, on, [0.36 - h, 0.2], [0.36 - h, 0.8], [0.05, 0.5]);
    let top = op_in(on, top, letter_toward(&walled, on, [1.0, 0.0, 0.0]), 90.0);
    let topped = spatial(folded(parent, &top, "the wall's top"), "the wall's top");
    assert!(near(
        at(&topped, [0.1, 0.5]),
        [0.36 + 0.36 - h - 0.1, 0.5, h],
        1e-12
    ));

    let base = SpatialFold::new([0.6, 0.5], x_eq(0.5), Side::Positive, Valley, turn(45.0));
    let parent = FoldParent::Spatial(&topped);
    let (u, r) = (0.22 - h, (0.22 - h).hypot(h));
    let met = h.atan2(u) + (0.25 * 135f64.to_radians().sin() / r).asin() - 135f64.to_radians();
    assert!(
        (met.to_degrees() - 17.52).abs() < 0.01,
        "{}",
        met.to_degrees()
    );
    let reach = parent.reach(&base);
    let way = reach.valley.as_ref().unwrap_or_else(|e| panic!("{e}"));
    let stop = way
        .stop
        .clone()
        .unwrap_or_else(|| panic!("nothing in the way"));
    assert!((stop.angle - met).abs() < 1e-12, "{} vs {met}", stop.angle);
    assert!(!stop.edge_on);
    assert_eq!(stop.detent, detent(stop.angle, false));
    let (strip, top) = (face(&topped, [0.9, 0.5]), face(&topped, [0.1, 0.5]));
    let refusal = refused(parent, &base, "the base turned 45°");
    assert_eq!(
        refusal.refusal,
        SpatialRefusal::SweepsThroughPaper {
            turn: stop.detent,
            faces: [strip, top],
        }
    );
    assert_eq!(
        refusal.fixes,
        vec![Fix::StopAt { turn: stop.detent }, Fix::OppositeDirection]
    );
    let to_detent = SpatialFold {
        turn: Turn::from_units(stop.detent).unwrap_or_else(|| unreachable!()),
        ..base.clone()
    };
    spatial(folded(parent, &to_detent, "to the detent"), "to the detent");
    let landed = folded(FoldParent::Spatial(&leaning), &base, "with no wall");
    assert_eq!(landed.report.carried, vec![face(&leaning, [0.9, 0.5])]);
    let state = spatial(landed, "with no wall");
    assert!(near(
        at(&state, [0.99, 0.5]),
        [0.5 + 0.25 * 45f64.to_radians().cos() - 0.24, 0.5, h],
        1e-12
    ));
}

// ---------------------------------------------------------------------------
// The motion on paper lying in a plane through the line, the fold's plane's
// own paper among it (the angular rule, which the motion's face-on rule is)
// ---------------------------------------------------------------------------

/// The middle of the 4 × 1 strip, the sheet [0, 1] × [0, 0.25].
const MID: f64 = 0.125;

/// A 4 × 1 strip, precreased at x = 0.25 when `precreased`, with paper
/// lying in a plane through the table line x = 0.25: A, the paper beyond
/// x = 0.5, raised 90°, and on A, B, the paper beyond sheet x = 0.75,
/// turned 135° toward A's front. So B lies in the plane z = x − 0.25, on its
/// half above the table, from 0.104 to 0.354 out from the line.
fn leaning_strip(precreased: bool) -> SpatialState {
    let sheet = Sheet::rectangle(4.0, 1.0).unwrap_or_else(|e| panic!("{e}"));
    let mut strip = State::flat(sheet, StartSide::Front).unwrap_or_else(|e| panic!("{e}"));
    if precreased {
        strip = support::precrease(
            &strip,
            &PlainFold::new(x_eq(0.25), Side::Positive, Direction::Valley),
        )
        .state;
    }
    let up = SpatialFold::new([0.9, MID], x_eq(0.5), Side::Positive, Valley, turn(90.0));
    let a = spatial(folded(FoldParent::Flat(&strip), &up, "A up"), "A up");
    let parent = FoldParent::Spatial(&a);
    let on = [0.6, MID];
    let line = plane_line(parent, on, [0.75, 0.05], [0.75, 0.2], [0.9, MID]);
    let op = op_in(on, line, letter_toward(&a, on, [-1.0, 0.0, 0.0]), 135.0);
    spatial(folded(parent, &op, "B over"), "B over")
}

/// The angular rule counts the fold's plane's own staying paper (plan,
/// "Angular rule"; the wave 2 review), and it is the motion's face-on rule.
/// On the leaning strip, turning the table beyond x = 0.25 up carries A and
/// B, and B, at 45° from the table's moving side, reaches its stationary side
/// after a turn of 135°, lying over the paper that stays there (x in
/// [0, 0.146] of it). Past that it would pass through it: 136°, 150°, 170°
/// and 180° are refused at 135°, with the stop as a fix. The stop is face on,
/// so its detent is the coplanar moment to the nearest unit, exactly
/// 1_350_000_000 (plan, "The detent"): one unit past it is refused too. 134°
/// lands, and so does 135°, B on the side of the staying paper it arrived
/// from, above it. The same with or without the precrease: the paper that
/// stays is a face of its own, or the piece of the table's face that the fold
/// splits off.
#[test]
fn carried_paper_in_a_plane_through_the_line_stops_at_the_planes_staying_paper() {
    let stop = 1_350_000_000;
    for precreased in [true, false] {
        let leaning = leaning_strip(precreased);
        let parent = FoldParent::Spatial(&leaning);
        let fold = |degrees: f64| {
            SpatialFold::new(
                [0.4, MID],
                x_eq(0.25),
                Side::Positive,
                Valley,
                turn(degrees),
            )
        };
        let (b, staying) = (face(&leaning, [0.9, MID]), face(&leaning, [0.1, MID]));
        let reach = parent.reach(&fold(90.0));
        let way = reach.valley.as_ref().unwrap_or_else(|e| panic!("{e}"));
        let found = way
            .stop
            .clone()
            .unwrap_or_else(|| panic!("nothing in the way"));
        assert!(!found.edge_on);
        assert_eq!((found.detent, found.faces), (stop, [b, staying]));
        assert!((found.angle - 0.75 * std::f64::consts::PI).abs() < 1e-12);
        let one_past = SpatialFold {
            turn: Turn::from_units(stop + 1).unwrap_or_else(|| unreachable!()),
            ..fold(90.0)
        };
        assert_eq!(
            refused(parent, &one_past, "one unit past").refusal,
            found.refusal()
        );
        for degrees in [136.0, 150.0, 170.0, 180.0] {
            let case = format!("precreased {precreased}, {degrees}°");
            let refusal = refused(parent, &fold(degrees), &case);
            assert_eq!(
                refusal.refusal,
                SpatialRefusal::SweepsThroughPaper {
                    turn: stop,
                    faces: [b, staying],
                },
                "{case}"
            );
            assert_eq!(refusal.code(), "fold_sweeps_through_paper", "{case}");
            assert!(
                refusal.fixes.contains(&Fix::StopAt { turn: stop }),
                "{case}: {:?}",
                refusal.fixes
            );
        }
        let case = format!("precreased {precreased}, 134°");
        let before = spatial(folded(parent, &fold(134.0), &case), &case);
        assert!(at(&before, [0.99, MID])[2] > 0.0, "{case}: B is above");

        let case = format!("precreased {precreased}, 135°");
        let stopped = spatial(folded(parent, &fold(135.0), &case), &case);
        for x in [0.76, 0.99] {
            let p = at(&stopped, [x, MID]);
            assert!(p[2].abs() < 1e-12, "{case}: B lies on the table: {p:?}");
        }
        let (b, staying) = (face(&stopped, [0.9, MID]), face(&stopped, [0.1, MID]));
        assert!(
            lies_toward(&stopped, b, staying, [0.0, 0.0, 1.0]),
            "{case}: B lies above the paper that stayed"
        );
        assert_eq!(above_in_plane(&stopped, b, staying), Some(true), "{case}");
    }
}

/// The fold's plane's own staying paper on its moving side counts too, at
/// 0° (360°). A 4 × 1 strip, its end beyond x = 0.8 folded under, so that
/// on the table short of the bend lie T, the paper from x = 0.55, on top,
/// and under it the end, from x = 0.6. The paper short of x = 0.55 hangs
/// from T's edge, and its part short of x = 0.3, H, is turned 135° toward
/// the bend, so that it lies in the plane through the bend at 45° below the
/// table, from 0.054 to 0.354 out from it. Turning T up about the bend
/// carries H, which comes up onto the table's moving side after 45°, under
/// the end, which stays. Past that it would pass through it: 60° is refused
/// at 45°, with the stop as a fix; 44° lands, and so does 45°, H under the
/// end, the side it arrived from.
#[test]
fn carried_paper_stops_at_the_planes_staying_paper_on_the_moving_side() {
    let sheet = Sheet::rectangle(4.0, 1.0).unwrap_or_else(|e| panic!("{e}"));
    let strip = State::flat(sheet, StartSide::Front).unwrap_or_else(|e| panic!("{e}"));
    let under = support::fold(
        &strip,
        &PlainFold::new(x_eq(0.8), Side::Positive, Direction::Mountain),
    )
    .state;
    let hang = SpatialFold::new([0.4, MID], x_eq(0.55), Side::Negative, Mountain, turn(90.0));
    let hanging = spatial(
        folded(FoldParent::Flat(&under), &hang, "the paper hung"),
        "the paper hung",
    );
    let parent = FoldParent::Spatial(&hanging);
    let on = [0.4, MID];
    let line = plane_line(parent, on, [0.3, 0.05], [0.3, 0.2], [0.2, MID]);
    let op = op_in(
        on,
        line,
        letter_toward(&hanging, on, [1.0, 0.0, 0.0]),
        135.0,
    );
    let turned = spatial(folded(parent, &op, "H turned in"), "H turned in");
    // H lies in the plane through the bend, x − 0.8 = z.
    for x in [0.01, 0.29] {
        let p = at(&turned, [x, MID]);
        assert!((p[0] - 0.8 - p[2]).abs() < 1e-12, "{p:?}");
    }

    let parent = FoldParent::Spatial(&turned);
    let t = [0.7, MID];
    let fold = |degrees: f64| {
        SpatialFold::new(t, x_eq(0.8), Side::Negative, Valley, turn(degrees))
            .with_seed(Seed::Flaps { at: vec![t] })
    };
    let (h, end) = (face(&turned, [0.1, MID]), face(&turned, [0.9, MID]));
    let stop = 450_000_000;
    let refusal = refused(parent, &fold(60.0), "60°");
    assert_eq!(
        refusal.refusal,
        SpatialRefusal::SweepsThroughPaper {
            turn: stop,
            faces: [h, end],
        }
    );
    assert!(
        refusal.fixes.contains(&Fix::StopAt { turn: stop }),
        "{:?}",
        refusal.fixes
    );
    let before = spatial(folded(parent, &fold(44.0), "44°"), "44°");
    assert!(at(&before, [0.1, MID])[2] < 0.0, "H is below the table");

    let stopped = spatial(folded(parent, &fold(45.0), "45°"), "45°");
    for x in [0.01, 0.29] {
        let p = at(&stopped, [x, MID]);
        assert!(p[2].abs() < 1e-12, "H lies on the table: {p:?}");
    }
    let (h, end) = (face(&stopped, [0.1, MID]), face(&stopped, [0.9, MID]));
    assert!(
        lies_toward(&stopped, h, end, [0.0, 0.0, -1.0]),
        "H lies under the end"
    );
}

/// The fold's plane's own movers past a half turn (plan, "Past a half turn";
/// #673's review, the bend probe). The square folded in half on x = 0.5, the
/// right half over the left, then the top layer's part short of x = 0.25
/// folded flat onto it: a bend on x = 0.25 with the left half under it.
///
/// - Turned back by more than 180°, the bend unfolds through flat and the
///   flap comes down onto the left half, the paper of the fold's plane that
///   stays on its stationary side, at 180° exactly: 181°, 200°, 270° and 359°
///   are refused there (`fold_sweeps_through_paper` at 1_800_000_000, face on,
///   the detent its nearest unit), naming the flap and the left half, with
///   the stop as the fix; 180° unfolds it, the precrease's state.
/// - The top layer's part short of x = 0.25 turned up by more than a half
///   turn would fold its new crease past flat, but over the left half, which
///   stays: the motion meets the left half at the hinge's own limit, 180°, so
///   it is refused there, with the stop as the fix (a stop at 180° over a
///   second layer that stays), and 180° lands.
/// - Over single paper, the same past a half turn meets only the face's own
///   split-off piece, the hinge's own limit: `folds_past_flat`
///   (`a_fresh_fold_past_a_half_turn_folds_past_flat`).
#[test]
fn the_planes_own_movers_past_a_half_turn_stop_at_its_paper_that_stays() {
    let halved = support::fold(
        &square(),
        &PlainFold::new(x_eq(0.5), Side::Positive, Direction::Valley),
    )
    .state;
    // The top layer, the right half, faces down: its sheet x = 0.9 lies at
    // x = 0.1.
    let top = [0.9, 0.5];
    let left = support::face(&halved, [0.25, 0.5]);
    let bent = support::fold(
        &halved,
        &PlainFold::new(x_eq(0.25), Side::Negative, Direction::Valley)
            .with_seed(Seed::Flaps { at: vec![top] }),
    )
    .state;
    let bend = bent
        .creases()
        .iter()
        .find(|c| {
            c.kind.is_folded()
                && c.vertices
                    .iter()
                    .all(|v| (bent.vertices()[v.0 as usize][0] - 0.75).abs() < 1e-12)
        })
        .unwrap_or_else(|| panic!("no bend at sheet x = 0.75"));
    let rho = oristudio_fold::spatial::signed_units(bend, &std::collections::BTreeMap::new())
        .unwrap_or_else(|| unreachable!());
    let parent = FoldParent::Flat(&bent);
    let flap = support::face(&bent, top);
    let half = i64::from(Turn::FULL.units());
    for degrees in [181.0, 200.0, 270.0, 359.0] {
        let case = format!("the bend turned back {degrees}°");
        let past = units(degrees) - half;
        let op = parent
            .crease_fold(top, [0.75, 0.5], -rho.signum() * past)
            .unwrap_or_else(|e| panic!("{case}: {e}"));
        assert_eq!(op.turn, turn(degrees), "{case}");
        let refusal = refused(parent, &op, &case);
        assert_eq!(
            refusal.refusal,
            SpatialRefusal::SweepsThroughPaper {
                turn: Turn::FULL.units(),
                faces: [flap, left],
            },
            "{case}"
        );
        assert!(
            refusal.fixes.contains(&Fix::StopAt {
                turn: Turn::FULL.units()
            }),
            "{case}: {:?}",
            refusal.fixes
        );
    }
    let unfolded = parent
        .crease_fold(top, [0.75, 0.5], 0)
        .unwrap_or_else(|e| panic!("unfolded: {e}"));
    let (state, _) = flat(folded(parent, &unfolded, "unfolded"), "unfolded");
    assert_eq!(state.faces().len(), 3, "the precrease's state");

    // A fresh crease past a half turn over a second layer that stays.
    let parent = FoldParent::Flat(&halved);
    let up = |degrees: f64| {
        SpatialFold::new(top, x_eq(0.25), Side::Negative, Mountain, turn(degrees))
            .with_seed(Seed::Flaps { at: vec![top] })
    };
    for degrees in [181.0, 200.0] {
        let case = format!("the top layer up {degrees}°");
        let refusal = refused(parent, &up(degrees), &case);
        assert_eq!(
            refusal.refusal,
            SpatialRefusal::SweepsThroughPaper {
                turn: Turn::FULL.units(),
                faces: [support::face(&halved, top), left],
            },
            "{case}"
        );
        assert!(
            refusal.fixes.contains(&Fix::StopAt {
                turn: Turn::FULL.units()
            }),
            "{case}: {:?}",
            refusal.fixes
        );
    }
    flat(folded(parent, &up(180.0), "up 180°"), "up 180°");
}

/// The reach names the paper met at the hinges' own limit (#679's plan
/// issue 3: the slider's hairline there): `at_limit`, the stop a turn past
/// the extent is refused at, with nothing in the way before it. It is no
/// stop: the way's `stop` stays none and its limit the extent, which lands.
///
/// - The square's left half folded along the crease of the right half
///   standing at 90°: the valley way meets the right half face on at its
///   extent, 90°; the mountain way swings round and meets its other side at
///   270°. One unit past either is refused as that paper, as `at_limit`
///   names it, with the extent as the fix to try.
/// - A fresh crease over a second layer that stays meets it at 180°.
/// - Over single paper a fresh crease meets only its own split-off piece
///   at 180°, the hinge's own limit: nothing at the limit either way.
#[test]
fn the_reach_names_the_paper_met_at_the_hinges_own_limit() {
    let met = |way: &Result<oristudio_fold::WayReach, SpatialRefused>, extent: u32| {
        let way = way.as_ref().unwrap_or_else(|e| panic!("{e}"));
        assert_eq!(
            (way.extent, way.stop.clone(), way.limit()),
            (extent, None, extent)
        );
        way.at_limit
            .clone()
            .unwrap_or_else(|| panic!("nothing met at {extent}"))
    };
    let raised = raised_half(Valley, 90.0);
    let parent = FoldParent::Spatial(&raised);
    let (left, right) = (face(&raised, [0.25, 0.5]), face(&raised, [0.75, 0.5]));
    let fold = |letter, degrees: f64| {
        SpatialFold::new(
            [0.25, 0.5],
            x_eq(0.5),
            Side::Negative,
            letter,
            turn(degrees),
        )
        .with_up(UpSide::Front)
    };
    let reach = parent.reach(&fold(Valley, 90.0));
    for (letter, extent) in [(Valley, 900_000_000), (Mountain, 2_700_000_000)] {
        let case = format!("{letter:?}");
        let stop = met(reach.way(letter), extent);
        assert_eq!(
            (stop.faces, stop.detent, stop.edge_on),
            ([left, right], extent, false),
            "{case}"
        );
        let degrees = f64::from(extent) / 1e7;
        folded(
            parent,
            &fold(letter, degrees),
            &format!("{case} to its extent"),
        );
        let past = refused(
            parent,
            &fold(letter, degrees + 1e-7),
            &format!("{case} one unit past"),
        );
        assert_eq!(past.refusal, stop.refusal(), "{case}");
        assert!(
            past.fixes.contains(&Fix::StopAt { turn: extent }),
            "{case}: {:?}",
            past.fixes
        );
    }

    // A fresh crease over a second layer that stays: the top layer of the
    // book fold, short of x = 0.25, turned up.
    let halved = support::fold(
        &square(),
        &PlainFold::new(x_eq(0.5), Side::Positive, Direction::Valley),
    )
    .state;
    let top = [0.9, 0.5];
    let up = SpatialFold::new(top, x_eq(0.25), Side::Negative, Mountain, Turn::FULL)
        .with_seed(Seed::Flaps { at: vec![top] });
    let reach = FoldParent::Flat(&halved).reach(&up);
    let stop = met(&reach.mountain, Turn::FULL.units());
    assert_eq!(
        (stop.faces, stop.detent),
        (
            [
                support::face(&halved, top),
                support::face(&halved, [0.25, 0.5])
            ],
            Turn::FULL.units()
        )
    );

    // Over single paper, the hinge's own limit: nothing met there.
    let flat = square();
    let fresh = SpatialFold::new([0.75, 0.5], x_eq(0.5), Side::Positive, Valley, Turn::FULL);
    let reach = FoldParent::Flat(&flat).reach(&fresh);
    for way in [&reach.valley, &reach.mountain] {
        let way = way.as_ref().unwrap_or_else(|e| panic!("{e}"));
        assert_eq!(
            (way.extent, way.stop.clone(), way.at_limit.clone()),
            (Turn::FULL.units(), None, None)
        );
    }
}

/// The random 3D campaign's state with a carried face lying in a plane
/// through ℓ across ℓ (#673's review; seed 3, sequence 86, step 3 of the
/// digest campaign, raised and folded twice), rebuilt from its ops, and the
/// fold the campaign drew there: the line, every layer, a valley.
fn across_the_line() -> (SpatialState, SpatialFold) {
    let named = 3u64.wrapping_mul(0x2545_f491_4f6c_dd1d) ^ 86;
    let step = Sequence::new(named, 12, 160)
        .unwrap_or_else(|e| panic!("{e}"))
        .find(|step| step.parent.step() + 1 == 3)
        .unwrap_or_else(|| panic!("no step 3"));
    let line = |n: [f64; 2], d: f64| Line::new(n, d).unwrap_or_else(|| unreachable!());
    let ops = [
        SpatialFold::new(
            [0.6666666666666666, 0.47720511386471753],
            line([0.946597252817325, 0.3224184252779197], 0.946597252817325),
            Side::Negative,
            Mountain,
            Turn::from_units(180_361_251).unwrap_or_else(|| unreachable!()),
        ),
        SpatialFold::new(
            [0.33333333333333337, 0.23860255693235866],
            line(
                [0.32241842527791964, -0.9465972528173249],
                0.16167269625894232,
            ),
            Side::Positive,
            Mountain,
            Turn::from_units(212_372_302).unwrap_or_else(|| unreachable!()),
        )
        .with_up(UpSide::Front),
        SpatialFold::new(
            [0.08126989640467752, 0.2386025569323587],
            line(
                [0.992195178616189, -0.12469453689231469],
                -0.0769298606734164,
            ),
            Side::Positive,
            Valley,
            Turn::from_units(164_453_214).unwrap_or_else(|| unreachable!()),
        )
        .with_up(UpSide::Front),
    ];
    let mut state = spatial(
        folded(FoldParent::Flat(&step.parent), &ops[0], "raised"),
        "raised",
    );
    for (k, op) in ops.iter().enumerate().skip(1) {
        let case = format!("fold {k}");
        state = spatial(folded(FoldParent::Spatial(&state), op, &case), &case);
    }
    let fold = SpatialFold::new(
        [0.9187301035953226, 0.4772051138647173],
        line([0.8469042873517901, 0.5317453601726643], 1.021048223980866),
        Side::Negative,
        Valley,
        Turn::FULL,
    )
    .with_up(UpSide::Front);
    (state, fold)
}

/// A carried face lying in a plane through ℓ and across it (plan, "Arrival
/// side": its two parts would arrive from opposite sides) is reached: the
/// random 3D campaign's `through` draw made one, in 1 of its 1,263 draws.
/// On that state the fold carries face 5, whose plane holds ℓ with corners on
/// both sides of it (its large part 20° below Π's moving side, its small
/// part 20° above Π's stationary side), and lands with face 5 lying on no
/// paper: the order holds no pair of it. Neither way does the motion bring
/// it onto paper that stays (the valley way is clear; the mountain way stops
/// at 165° where faces 3 and 4 meet), so no fold of this line reads its
/// arrival. The landing reads every mover's arrival over its overlap with
/// the paper it lands on (`arrives_on_front`), so a face across ℓ would lie
/// on the side its overlap comes from, or be refused edge on were that
/// overlap across ℓ.
#[test]
fn a_carried_face_across_the_line_is_reached_and_lands_on_no_paper() {
    let (state, fold) = across_the_line();
    let parent = FoldParent::Spatial(&state);
    let across = oristudio_fold::FaceId(5);
    let landed = folded(parent, &fold, "the campaign's fold");
    let report = &landed.report;
    assert!(report.carried.contains(&across), "{:?}", report.carried);
    // Face 5's corners, square to ℓ in its plane, and that plane through ℓ.
    let pose = state.pose(across).unwrap_or_else(|| unreachable!());
    let f = state
        .face_position(across)
        .unwrap_or_else(|| unreachable!());
    let corners: Vec<[f64; 3]> = state.parts().faces[f]
        .ring
        .iter()
        .map(|v| pose.apply2(state.parts().vertices[v.0 as usize]))
        .collect();
    let normal = pose.normal();
    assert!(thick::dot(normal, report.axis).abs() < 1e-9);
    let across_line = thick::cross(normal, report.axis);
    let sides: Vec<f64> = corners
        .iter()
        .map(|&x| {
            assert!(thick::dot(normal, thick::sub(x, report.pivot)).abs() < 1e-9);
            thick::dot(thick::sub(x, report.pivot), across_line)
        })
        .collect();
    assert!(
        sides.iter().any(|&s| s > 0.01) && sides.iter().any(|&s| s < -0.01),
        "{sides:?}"
    );
    // Its large part, across ℓ from its small one, lies 20° below Π's moving
    // side: from ℓ toward Π's moving side (`out`), tipped away from Π's up.
    let large = sides.iter().copied().fold(f64::INFINITY, f64::min);
    let small = sides.iter().copied().fold(f64::NEG_INFINITY, f64::max);
    assert!(large < -0.5 && small < 0.1, "{sides:?}");
    let id = state.face_at(fold.on).unwrap_or_else(|| unreachable!());
    let frame = state
        .plane_view_of(id)
        .unwrap_or_else(|| unreachable!())
        .frame();
    let [nx, ny] = report.fold.analysis.line.n;
    let sign = match report.fold.analysis.side {
        Side::Positive => 1.0,
        Side::Negative => -1.0,
    };
    let out = thick::add(
        thick::scale(frame.u, sign * nx),
        thick::scale(frame.v, sign * ny),
    );
    let toward_large = thick::scale(across_line, -1.0);
    let tipped = thick::dot(toward_large, out)
        .clamp(-1.0, 1.0)
        .acos()
        .to_degrees();
    assert!((tipped - 20.0).abs() < 0.1, "{tipped}");
    assert!(thick::dot(toward_large, frame.up) < 0.0);
    let landed = spatial(landed, "the campaign's fold");
    assert!(
        landed
            .parts()
            .order
            .pairs()
            .all(|(pair, _)| pair.lo() != across && pair.hi() != across),
        "face 5 lies on paper"
    );
    let reach = parent.reach(&fold);
    let valley = reach.valley.as_ref().unwrap_or_else(|e| panic!("{e}"));
    assert_eq!(valley.stop, None);
    let mountain = reach.mountain.as_ref().unwrap_or_else(|e| panic!("{e}"));
    let stop = mountain
        .stop
        .clone()
        .unwrap_or_else(|| panic!("nothing in the way"));
    assert!(!stop.faces.contains(&across), "{stop:?}");
    assert!((stop.angle.to_degrees() - 165.0).abs() < 0.1, "{stop:?}");
}

/// A carried face lying in a plane through ℓ and across it lands on paper
/// that stays, and lies on the side its overlap with that paper arrives
/// from (plan, "Arrival side"; #673's review). The square folded by three
/// valleys along nested chords in turn: the paper beyond L1, from (1, 0.5154)
/// to (0, 0.0681), by 144.8988971°; beyond L2, from (1, 0.9226) to
/// (0, 0.3194), by 64.7553765°; and the corner beyond L3, from (0.8408, 1)
/// to (0, 0.8526), by 125.8269004° (a search over random chains of three
/// folds found it; the random campaign never lands such a face on paper).
/// That corner, F, then lies across the table's plane beside the table's
/// paper: one corner above it beyond the sheet's right edge, two below it
/// beyond its bottom edge. ℓ is where F's plane meets the table, a line
/// across the table's paper with L1 on one side.
///
/// Turning L1's side up about ℓ carries F. Its part on the side of ℓ that
/// stays comes down from above onto the table's paper there, and its larger
/// part, across ℓ, comes up from below. The motion stops the fold face on
/// where F comes to lie on the table, after the angle between their planes
/// (the detent is that moment to the nearest unit), and one unit past is
/// refused. The fold to the detent lands F on the table's paper that stays,
/// above it, the side its overlap arrives from. F's centroid lies across ℓ
/// from that overlap, where F arrives from below, so a reading at the
/// centroid would have put F under the paper: a state Edit's gate and the
/// thick-layer oracle accept as well, so only the arrival rule tells the two
/// apart. No paper lies where the other part lands, so nothing judges its
/// arrival; and an overlap across ℓ cannot happen, since it would hold a
/// point of ℓ inside both faces, where they would already pass through each
/// other before the turn.
#[test]
fn a_carried_face_across_the_line_lies_on_the_side_its_overlap_arrives_from() {
    use oristudio_geometry::convex;
    let chord = |a: Point, b: Point, t: f64| [a[0] + t * (b[0] - a[0]), a[1] + t * (b[1] - a[1])];
    let by = |units: u32| Turn::from_units(units).unwrap_or_else(|| unreachable!());
    // A point inside each region between the chords: the table's, between
    // L1 and L2, between L2 and L3, and F's.
    let (table, f1, f2, beyond_l3) = ([0.5, 0.1], [0.5, 0.45], [0.3, 0.7], [0.1, 0.95]);
    let l1 = support::through([1.0, 0.5154], [0.0, 0.0681]);
    let first = SpatialFold::new(table, l1, support::side(&l1, f1), Valley, by(1_448_988_971));
    let mut state = spatial(folded(FoldParent::Flat(&square()), &first, "L1"), "L1");
    for (k, (on, a, b, beyond, units)) in [
        (f1, [1.0, 0.9226], [0.0, 0.3194], f2, 647_553_765),
        (f2, [0.8408, 1.0], [0.0, 0.8526], beyond_l3, 1_258_269_004),
    ]
    .into_iter()
    .enumerate()
    {
        let case = format!("L{}", k + 2);
        let parent = FoldParent::Spatial(&state);
        let (line, side) = plane_line(parent, on, chord(a, b, 0.1), chord(a, b, 0.9), beyond);
        let op = SpatialFold::new(on, line, side, Valley, by(units));
        state = spatial(folded(parent, &op, &case), &case);
    }

    // F across the table's plane, and ℓ where its plane meets the table.
    let across = face(&state, beyond_l3);
    let corners_of = |state: &SpatialState, id| -> Vec<[f64; 3]> {
        let pose = state.pose(id).unwrap_or_else(|| unreachable!());
        let f = state.face_position(id).unwrap_or_else(|| unreachable!());
        state.parts().faces[f]
            .ring
            .iter()
            .map(|v| pose.apply2(state.parts().vertices[v.0 as usize]))
            .collect()
    };
    let corners = corners_of(&state, across);
    let mut heights: Vec<f64> = corners.iter().map(|x| x[2]).collect();
    heights.sort_by(f64::total_cmp);
    assert!(
        heights.len() == 3 && heights[0] < -0.05 && heights[1] < -0.05 && heights[2] > 0.1,
        "{corners:?}"
    );
    assert!(
        corners.iter().all(|x| x[0] > 1.0 || x[1] < 0.0),
        "{corners:?}"
    );
    let n = normal(&state, beyond_l3);
    let length = n[0].hypot(n[1]);
    let line = Line::new(
        [n[0] / length, n[1] / length],
        thick::dot(n, corners[0]) / length,
    )
    .unwrap_or_else(|| unreachable!());
    let moving = support::side(&line, [1.0, 0.5154]);
    let fold = |turn: Turn| SpatialFold::new(table, line, moving, Valley, turn);
    let parent = FoldParent::Spatial(&state);

    let reach = parent.reach(&fold(Turn::FULL));
    let valley = reach.valley.as_ref().unwrap_or_else(|e| panic!("{e}"));
    let stop = valley
        .stop
        .clone()
        .unwrap_or_else(|| panic!("nothing in the valley way"));
    let laid = n[2].abs().acos();
    assert!(
        (stop.angle - laid).abs() < 1e-12,
        "{} vs {laid}",
        stop.angle
    );
    assert_eq!(stop.detent, detent(stop.angle, true), "face on");
    assert_eq!(
        (stop.faces, stop.edge_on),
        ([across, face(&state, table)], false)
    );
    let mountain = reach.mountain.as_ref().unwrap_or_else(|e| panic!("{e}"));
    assert_eq!(mountain.stop, None);
    let one_past = refused(parent, &fold(by(stop.detent + 1)), "one unit past");
    assert_eq!(one_past.refusal, stop.refusal());
    assert!(
        one_past.fixes.contains(&Fix::StopAt { turn: stop.detent }),
        "{:?}",
        one_past.fixes
    );

    let landed = spatial(
        folded(parent, &fold(by(stop.detent)), "to the detent"),
        "to the detent",
    );
    let corners = corners_of(&landed, across);
    assert!(corners.iter().all(|x| x[2].abs() < 1e-6), "{corners:?}");
    // The table's paper that stays: the corner of it ℓ cuts off.
    let staying = face(&landed, [0.95, 0.05]);
    assert_ne!(support::side(&line, [0.95, 0.05]), moving);
    assert!(
        lies_toward(&landed, across, staying, [0.0, 0.0, 1.0]),
        "F lies above the paper that stays, the side its overlap arrives from"
    );
    // Its overlap with that paper lies on the side of ℓ that stays, and its
    // centroid across ℓ, where F arrives from below.
    let toward_staying = |p: Point| {
        let s = line.n[0] * p[0] + line.n[1] * p[1] - line.d;
        if moving == Side::Positive { -s } else { s }
    };
    let plan = |corners: Vec<[f64; 3]>| {
        let mut ring: Vec<Point> = corners.iter().map(|x| [x[0], x[1]]).collect();
        if convex::signed_area(&ring) < 0.0 {
            ring.reverse();
        }
        ring
    };
    let (f, s) = (plan(corners), plan(corners_of(&landed, staying)));
    let overlap = convex::clip(&f, &s);
    assert!(overlap.len() >= 3, "{overlap:?}");
    assert!(
        overlap.iter().all(|&p| toward_staying(p) > -1e-9)
            && overlap.iter().any(|&p| toward_staying(p) > 0.05),
        "{overlap:?}"
    );
    let centroid = convex::centroid(&f).unwrap_or_else(|| unreachable!());
    assert!(toward_staying(centroid) < -0.02, "{centroid:?}");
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

/// A tuck is swept the way its hinges end (plan, "A full fold's letter
/// comes from the order": the motion check sweeps such a fold the way its
/// hinge ended). The square with the paper beyond x = 0.6 leaning back over
/// the table at 135°, so that its face lies on the plane x + z = 0.6. The
/// paper short of x = 0.25 folded over by a valley turns its free edge, a
/// quarter out from the line, into that face at the turn φ with
/// sin φ − cos φ = 1.4, φ = 45° + asin(1.4/√2) = 126.87°: the valley way
/// stops there. The mountain way, under the table, is clear.
///
/// - A valley tucked under the table's paper it lands on ends under its own
///   stationary piece: the mountain fold's state, its hinge going 0 → −180°.
///   It turned the mountain way, which is clear: made, the mountain fold's
///   state exactly, whatever is in the valley way.
/// - A mountain tucked over that paper ends over it: the valley fold's
///   state, its hinge going 0 → +180°. It turned the valley way, so it is
///   refused at the valley way's stop, though the way its own turn goes is
///   clear, and with no fix: a tuck needs a full turn, and the valley tucked
///   over is the valley fold.
#[test]
fn a_tuck_is_swept_the_way_its_hinges_end() {
    let leaning = raised_strip(0.6, true, Valley, 135.0);
    let parent = FoldParent::Spatial(&leaning);
    let fold =
        |letter| SpatialFold::new([0.1, 0.5], x_eq(0.25), Side::Negative, letter, Turn::FULL);
    let (moving, flap) = (face(&leaning, [0.1, 0.5]), face(&leaning, [0.9, 0.5]));
    let met = 45f64.to_radians() + (1.4 / 2f64.sqrt()).asin();
    assert!(
        (met.to_degrees() - 126.87).abs() < 0.01,
        "{}",
        met.to_degrees()
    );
    let reach = parent.reach(&fold(Valley));
    let valley = reach.valley.as_ref().unwrap_or_else(|e| panic!("{e}"));
    let stop = valley
        .stop
        .clone()
        .unwrap_or_else(|| panic!("nothing in the valley way"));
    assert!((stop.angle - met).abs() < 1e-12, "{} vs {met}", stop.angle);
    assert_eq!((stop.faces, stop.edge_on), ([moving, flap], false));
    assert_eq!(stop.detent, detent(met, false));
    let mountain = reach.mountain.as_ref().unwrap_or_else(|e| panic!("{e}"));
    assert_eq!(mountain.stop, None);
    let swept_valley = SpatialRefusal::SweepsThroughPaper {
        turn: stop.detent,
        faces: [moving, flap],
    };
    assert_eq!(
        refused(parent, &fold(Valley), "the valley").refusal,
        swept_valley
    );

    let under = fold(Valley).with_placement(Placement::Under { at: [0.4, 0.5] });
    let tucked = folded(parent, &under, "the valley tucked under");
    let hinges = tucked.report.hinges.clone();
    let tucked = spatial(tucked, "the valley tucked under");
    let direct = spatial(
        folded(parent, &fold(Mountain), "the mountain"),
        "the mountain",
    );
    assert_eq!(
        format!("{:?}", tucked.parts()),
        format!("{:?}", direct.parts())
    );
    assert_eq!(hinges.len(), 1);
    assert_eq!((hinges[0].from, hinges[0].to), (0, -units(180.0)));

    let over = fold(Mountain).with_placement(Placement::Over { at: [0.4, 0.5] });
    let refusal = refused(parent, &over, "the mountain tucked over");
    assert_eq!(refusal.refusal, swept_valley);
    assert!(refusal.fixes.is_empty(), "{:?}", refusal.fixes);
}

/// A tuck needs the moving paper to land flat in its own plane. A tuck
/// asked for at any turn but a full one is invalid input, with a code of its
/// own; a full one that carries paper off the plane along is refused.
#[test]
fn a_tuck_needs_the_moving_paper_to_land_flat_in_its_plane() {
    let flat = square();
    let tuck = Placement::Over { at: [0.25, 0.5] };
    let op = SpatialFold::new([0.75, 0.5], x_eq(0.5), Side::Positive, Valley, turn(90.0))
        .with_placement(tuck.clone());
    let partial = refused(FoldParent::Flat(&flat), &op, "a partial tuck");
    assert_eq!(
        partial.refusal,
        SpatialRefusal::TuckNeedsFullTurn {
            turn: turn(90.0).units()
        }
    );
    assert_eq!(partial.code(), "tuck_needs_full_turn");
    assert!(partial.fixes.is_empty(), "{:?}", partial.fixes);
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
