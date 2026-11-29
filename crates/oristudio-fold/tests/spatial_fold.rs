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

mod spatial_support;
mod support;
mod thick;

use std::collections::BTreeMap;

use oristudio_fold::random::{Op, Outcome, Sequence};
use oristudio_fold::{
    CreaseKind, Direction, FoldParent, FoldRefusal, Normalised, Placement, PlainFold, Seed, Sheet,
    Side, SpatialFold, SpatialRefusal, SpatialRefused, StartSide, State, Turn, UpSide,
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

/// The arrival side (plan, "Arrival side"): a carried face whose arrival
/// side changes over its overlap is refused, edge on. The strip beyond
/// x = 0.75 leans over the base at 135°; a wall stands on x = 0.36 with its
/// top folded in level at h = 0.25·sin 45°, out to x = 0.543. Turning the
/// base beyond x = 0.5 up by 45° carries the strip until it lies level at h
/// too, from x = 0.427 to 0.677, over the wall's top. But it swings in about
/// ℓ, under which it straddles x = 0.5: its part short of 0.5 comes down onto
/// the wall's top and its part beyond comes up into it, so paper would pass
/// through paper: refused, naming the strip and the wall's top. The strip
/// itself lands there in other company: turned 45° with nothing at h, it is
/// made.
#[test]
fn paper_arriving_from_both_sides_of_the_paper_it_lands_on_is_refused_edge_on() {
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
    let refusal = refused(FoldParent::Spatial(&topped), &base, "the base turned 45°");
    assert_eq!(
        refusal.refusal,
        SpatialRefusal::EdgeOnContact {
            faces: [face(&topped, [0.9, 0.5]), face(&topped, [0.1, 0.5])],
        }
    );
    assert_eq!(refusal.code(), "edge_on_contact");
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
