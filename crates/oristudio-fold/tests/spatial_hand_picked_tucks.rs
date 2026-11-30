//! A tuck picked by hand on a 3D parent (`implementation-plans/
//! fold-3d-folds.md`, "Tucks and the order chooser"; `fold_against`)
//! against flat paper's own tuck (`State::tuck_fold`), on random states.
//!
//! What holds, on the flat states of random sequences read in 3D, the
//! base's top folded by a random plain fold at a full turn against every
//! face:
//!
//! - a target flat paper's tuck refuses is refused with flat paper's code,
//!   in flat paper's order: a near miss anywhere on the plane's paper first,
//!   a target the fold moves before anything else its closure says, a
//!   block that lands nowhere on the target and a target no order fits both
//!   `tuck_infeasible`; with flat paper's fixes, except a `tuck_infeasible`'s
//!   other targets, every one of which lands;
//! - a target both land lands flat paper's state, bit for bit but for the
//!   root's placement, within 1e-12; one flat paper's completion lands and
//!   the plane view's closed form cannot is `tuck_infeasible` (on macOS, 9
//!   of 28; counts differ per platform, so they are not pinned);
//! - the tuck's preview (`plane_tuck_analysis`) is refused where flat
//!   paper's (`State::analyse_tuck_fold`) is, with its code, and moves what
//!   the tuck lands moving, where the plain fold's analysis does not
//!   always (on macOS, 2 of 19).
//!
//! On raised 3D parents, a target whose closed-form order a plane's order
//! refuses (`plane_order`), or whose order crosses paper at a folded line
//! (Edit's chord check, `interleaving`), is `tuck_infeasible` naming the
//! faces of the conflict, as flat paper says of a tuck no order fits,
//! offering the targets that land.

#![cfg(feature = "kernel")]

use std::collections::BTreeMap;

use oristudio_fold::random::{Op, Rng, Sequence, plain_fold};
use oristudio_fold::spatial::fold_against;
use oristudio_fold::{
    CompoundRefused, Direction, FaceId, Fix, FoldParent, FoldRefusal, Isometry, Letter, Normalised,
    PlainFold, Seed, Side, SpatialFold, SpatialParts, SpatialRefusal, SpatialState, State,
    StateParts, TuckChoices, TuckFold, TuckOutcome, TuckSide, Turn, UpSide,
};
use oristudio_geometry::Line;

type Point = [f64; 2];

/// A tuck's answer, compared by kind: landed (with its parts), several
/// orders (flat paper's completion), or refused (with its code and fixes).
#[derive(Debug, Clone, PartialEq)]
enum Answer {
    Landed(Landing),
    Choose,
    Refused { code: String, fixes: Vec<Fix> },
}

/// A landed state, compared exactly except its root's placement.
///
/// The 3D path reaches the root's isometry through other arithmetic than flat
/// paper's tuck, so the two can part in the last bits where the platform's
/// trigonometry rounds differently: Linux's libm put `0.9855153936240937`
/// where macOS put `0.9855153936240939` on seed 2, sequence 37, step 3
/// (#706's CI). Every other part, the layer order included, must match bit for
/// bit; the isometry's entries match within 1e-12.
#[derive(Debug, Clone, PartialEq)]
struct Landing {
    /// The parts, with the root's isometry zeroed.
    parts: String,
    /// The root's isometry.
    root: [f64; 6],
}

impl Landing {
    fn of(parts: &StateParts) -> Self {
        let mut rest = parts.clone();
        rest.root_isometry = Isometry([0.0; 6]);
        Self {
            parts: format!("{rest:?}"),
            root: parts.root_isometry.0,
        }
    }

    fn assert_same(&self, other: &Self, case: &str) {
        assert_eq!(self.parts, other.parts, "{case}: flat paper's state");
        let off = self
            .root
            .iter()
            .zip(&other.root)
            .map(|(a, b)| (a - b).abs())
            .fold(0.0_f64, f64::max);
        assert!(
            off <= 1e-12,
            "{case}: flat paper's root placement, {:?} against {:?}",
            self.root,
            other.root
        );
    }
}

fn flat_tuck(flat: &State, plain: &PlainFold, at: Point) -> Answer {
    match flat.tuck_fold(&tuck_of(plain, at), &TuckChoices::default()) {
        Ok(TuckOutcome::Landed(folded)) => Answer::Landed(Landing::of(folded.state.parts())),
        Ok(TuckOutcome::ChooseOrder(_)) => Answer::Choose,
        Err(CompoundRefused::Refused(refused)) => Answer::Refused {
            code: refused.refusal.code().to_string(),
            fixes: refused.fixes,
        },
        Err(CompoundRefused::Broken(broken)) => panic!("a new tuck broke: {broken}"),
    }
}

fn tuck_of(plain: &PlainFold, at: Point) -> TuckFold {
    TuckFold {
        line: plain.line,
        side: plain.side,
        direction: plain.direction,
        seed: plain.seed.clone(),
        target: at,
        additional_targets: Vec::new(),
    }
}

fn picked(read: &SpatialState, op: &SpatialFold, at: Point) -> Answer {
    match fold_against(read, op, &[at]) {
        Ok(Some(folded)) => match &folded.state {
            Normalised::Flat { state, .. } => Answer::Landed(Landing::of(state.parts())),
            Normalised::Spatial(state) => panic!("flat paper's tuck landed 3D: {state:?}"),
        },
        Ok(None) => panic!("one target answered none"),
        Err(refused) => Answer::Refused {
            code: refused.code().to_string(),
            fixes: refused.fixes,
        },
    }
}

/// The digest campaign's draw (`tests/random.rs`): for seeds 2 and 3, 40
/// sequences of 8 steps, the flat parent of every plain fold of at most 30
/// faces, read in 3D, with a random plain fold of it at a full turn.
fn each_state(mut each: impl FnMut(&str, &State, &SpatialState, &PlainFold, &SpatialFold)) {
    let mut rng = Rng::new(0x7e57);
    for seed in 2..4u64 {
        for sequence in 0..40u64 {
            let named = seed.wrapping_mul(0x2545_f491_4f6c_dd1d) ^ sequence;
            let Ok(drawn) = Sequence::new(named, 8, 40) else {
                continue;
            };
            for step in drawn {
                let flat = &step.parent;
                if !matches!(step.op, Op::Fold(_)) || flat.faces().len() > 30 {
                    continue;
                }
                let Some(plain) = plain_fold(flat, &mut rng) else {
                    continue;
                };
                let case = format!("seed {seed} sequence {sequence} step {}", flat.step());
                let read = SpatialState::make(SpatialParts::from_state(flat))
                    .unwrap_or_else(|e| panic!("{case}: read in 3D: {e}"));
                let op = SpatialFold::from_plain(flat, &plain, Turn::FULL)
                    .unwrap_or_else(|| panic!("{case}: no 3D fold"));
                each(&case, flat, &read, &plain, &op);
            }
        }
    }
}

#[derive(Debug, Default)]
struct Tally {
    /// Per flat paper's refusal code: how many targets it refused.
    refused: BTreeMap<String, usize>,
    /// Both landed flat paper's state.
    landed: usize,
    /// Flat paper's completion landed (or chose among orders) and the
    /// plane view's closed form refused as `tuck_infeasible`.
    closed_form_short: usize,
    /// Both `tuck_infeasible`, offering other targets that differ.
    other_targets_differ: usize,
    /// Fixes checked to land.
    fixes_landed: usize,
    /// Previews both answered, and those whose moving sets differ.
    previews: usize,
    previews_differ: usize,
    /// Landed tucks whose plain fold (the preview before #705's review)
    /// moves another set than the tuck.
    plain_previews_differ: usize,
}

#[test]
fn on_random_flat_states_read_in_3d_a_target_picked_by_hand_answers_as_flat_papers_tuck() {
    let mut tally = Tally::default();
    each_state(|case, flat, read, plain, op| {
        for face in flat.faces() {
            let Some(at) = flat.face_witness(face.id) else {
                continue;
            };
            let case = format!("{case} against {at:?}");
            let ours = picked(read, op, at);
            let theirs = flat_tuck(flat, plain, at);
            match (&ours, &theirs) {
                (Answer::Landed(a), Answer::Landed(b)) => {
                    a.assert_same(b, &case);
                    tally.landed += 1;
                }
                (Answer::Refused { code, .. }, Answer::Landed(_) | Answer::Choose)
                    if code == "tuck_infeasible" =>
                {
                    tally.closed_form_short += 1;
                }
                (
                    Answer::Refused { code, fixes },
                    Answer::Refused {
                        code: theirs,
                        fixes: f,
                    },
                ) => {
                    assert_eq!(
                        code, theirs,
                        "{case}: flat paper's code ({fixes:?} | {f:?})"
                    );
                    *tally.refused.entry(theirs.clone()).or_default() += 1;
                    if code == "tuck_infeasible" {
                        if fixes != f {
                            tally.other_targets_differ += 1;
                        }
                        for fix in fixes {
                            let Fix::TuckTarget { at: other, .. } = fix else {
                                panic!("{case}: a tuck no order fits offers {fix:?}");
                            };
                            assert!(
                                matches!(fold_against(read, op, &[*other]), Ok(Some(_))),
                                "{case}: the fix {fix:?} does not land"
                            );
                            tally.fixes_landed += 1;
                        }
                    } else {
                        assert_eq!(fixes, f, "{case}: flat paper's fixes for {code}");
                    }
                }
                _ => panic!("{case}: {ours:?} | flat paper: {theirs:?}"),
            }

            // The preview: refused as flat paper's, moving what the tuck
            // lands moving.
            let preview = read.plane_tuck_analysis(op, at);
            match (&preview, flat.analyse_tuck_fold(&tuck_of(plain, at))) {
                (Ok(ours), Ok(theirs)) => {
                    tally.previews += 1;
                    if ours.analysis.moving != theirs.moving {
                        tally.previews_differ += 1;
                    }
                }
                (Err(ours), Err(theirs)) => {
                    assert_eq!(ours.code(), theirs.refusal.code(), "{case}: preview");
                }
                (ours, theirs) => panic!("{case}: preview {ours:?} | flat paper: {theirs:?}"),
            }
            if let Ok(Some(made)) = fold_against(read, op, &[at]) {
                if read
                    .plane_analysis(op)
                    .is_ok_and(|plain| plain.analysis.moving != made.report.fold.analysis.moving)
                {
                    tally.plain_previews_differ += 1;
                }
                let preview = preview.unwrap_or_else(|e| panic!("{case}: preview {e}"));
                assert_eq!(
                    preview.analysis.moving, made.report.fold.analysis.moving,
                    "{case}: the preview moves what the tuck lands moving"
                );
            }
        }
    });
    eprintln!("{tally:?}");
    // Every code flat paper's tuck gives a target here, the ones the
    // review found the 3D tuck answering otherwise among them.
    for code in [
        "near_miss",
        "no_moving_side",
        "tuck_target_moves",
        "tuck_infeasible",
    ] {
        assert!(
            tally.refused.get(code).is_some_and(|&n| n > 0),
            "{code}: {tally:?}"
        );
    }
    assert!(tally.fixes_landed > 0, "{tally:?}");
    // What the closed form, with no completion, cannot match: some targets
    // flat paper lands are `tuck_infeasible` here (the plan's checklist item
    // "A plane view's tuck completes"). The counts are not pinned, because
    // the random sequences are drawn through floating-point geometry that
    // rounds differently per platform, so Linux and macOS test different
    // states (#706's CI). On macOS: of 28 targets flat paper lands, 19 land
    // here and 9 are short; 24 refusals offer fewer or other targets; 4 of
    // 132 previews move another set than flat paper's (the preview closes as
    // the plain fold's tuck closes, not by flat paper's bounded closure); the
    // plain fold's own analysis moves another set than the tuck lands in 2 of
    // the 19. On Linux: 25 land, 7 short, 11 refusals differ, 6 of 108
    // previews differ, 1 plain preview differs.
    assert!(tally.landed > 0, "{tally:?}");
    assert!(
        tally.closed_form_short > 0,
        "the plane view's tuck now completes: update the plan and this test: {tally:?}"
    );
    assert!(tally.previews > 0, "{tally:?}");
    assert!(tally.previews_differ <= tally.previews, "{tally:?}");
    assert!(tally.plain_previews_differ <= tally.landed, "{tally:?}");
}

/// The flat state of the digest campaign's seed 2, sequence 8, before its
/// step 3, with the fold `raise` raised to stand at 90°: a 3D parent.
fn raised_parent(raise: &PlainFold) -> (State, SpatialState) {
    let named = 2u64.wrapping_mul(0x2545_f491_4f6c_dd1d) ^ 8;
    let drawn = Sequence::new(named, 8, 40).unwrap_or_else(|e| panic!("{e}"));
    let flat = drawn
        .map(|step| step.parent)
        .find(|parent| parent.step() == 3)
        .unwrap_or_else(|| panic!("no step 3"));
    let raise = SpatialFold::from_plain(
        &flat,
        raise,
        Turn::from_units(900_000_000).unwrap_or(Turn::FULL),
    )
    .unwrap_or_else(|| panic!("no raise"));
    let raised = FoldParent::Flat(&flat)
        .fold(&raise)
        .unwrap_or_else(|e| panic!("the raise: {e}"));
    let Normalised::Spatial(state) = raised.state else {
        panic!("the raise lands flat");
    };
    (flat, state)
}

fn plain(n: [f64; 2], d: f64, side: Side) -> PlainFold {
    PlainFold::new(
        Line::new(n, d).unwrap_or_else(|| panic!("no line")),
        side,
        Direction::Mountain,
    )
    .with_seed(Seed::All)
}

/// On a raised 3D parent, the top-left corner tucked under the face below
/// the raised flap: the plane view's one order for it breaks the table
/// plane's layer order (`plane_order` before #705's review), which flat
/// paper's tuck, searching every order, says of a tuck no order fits:
/// `tuck_infeasible` under that face, naming the faces the conflict traces
/// to, offering the face the corner does land against; that fix lands.
#[test]
fn on_a_3d_parent_a_target_no_order_fits_is_a_tuck_no_order_fits() {
    let raise = plain(
        [0.5669552291082106, -0.8237486073960042],
        -0.7769424867753855,
        Side::Negative,
    );
    let (flat, parent) = raised_parent(&raise);
    let corner = plain(
        [0.3826834323650899, 0.9238795325112867],
        1.2488713699756089,
        Side::Positive,
    );
    let op =
        SpatialFold::from_plain(&flat, &corner, Turn::FULL).unwrap_or_else(|| panic!("no 3D fold"));
    let at = [0.09640735974238805, 0.352273626605808];
    let refused = fold_against(&parent, &op, &[at])
        .err()
        .unwrap_or_else(|| panic!("the tuck landed"));
    let SpatialRefusal::Flat(FoldRefusal::TuckInfeasible {
        target,
        placement,
        faces,
    }) = &refused.refusal
    else {
        panic!("{refused:?}");
    };
    assert_eq!(*target, FaceId(16), "{refused:?}");
    assert_eq!(*placement, TuckSide::Under, "{refused:?}");
    assert_eq!(
        faces,
        &[16, 20, 23, 25, 27, 28, 29].map(FaceId).to_vec(),
        "the faces of the plane order's conflict"
    );
    let [Fix::TuckTarget { face, at: fixed }] = refused.fixes[..] else {
        panic!("{refused:?}");
    };
    assert_eq!(face, FaceId(20));
    let landed = fold_against(&parent, &op, &[fixed])
        .unwrap_or_else(|e| panic!("the fix refused: {e}"))
        .unwrap_or_else(|| panic!("the fix answered none"));
    assert_eq!(landed.report.fold.analysis.moving, {
        parent
            .plane_tuck_analysis(&op, fixed)
            .unwrap_or_else(|e| panic!("{e}"))
            .analysis
            .moving
    });
}

/// On a 3D parent of the random 3D campaign (`spatial_fold_campaigns.rs`:
/// seed 2, sequence 0, its step 7 raised by 43.2°, three layers), a valley
/// in the table plane tucked under one face: the plane view's one order
/// for it crosses paper at a folded line (Edit's chord check,
/// `interleaving` before #705's review), which flat paper says of a tuck
/// no order fits: `tuck_infeasible` naming the faces the conflict traces
/// to, and no other target here takes the tuck.
#[test]
fn on_a_3d_parent_a_target_whose_order_crosses_paper_is_a_tuck_no_order_fits() {
    let named = 2u64.wrapping_mul(0x2545_f491_4f6c_dd1d);
    let flat = Sequence::new(named, 12, 160)
        .unwrap_or_else(|e| panic!("{e}"))
        .map(|step| step.parent)
        .find(|parent| parent.step() == 7)
        .unwrap_or_else(|| panic!("no step 7"));
    let on = [0.099200361470909, 0.9582127531315039];
    let raise = SpatialFold::new(
        on,
        Line {
            n: [0.8905690590887212, -0.4548480526437699],
            d: -0.28762311115620615,
        },
        Side::Negative,
        Letter::Mountain,
        Turn::from_units(432_288_983).unwrap_or_else(|| panic!("a turn")),
    )
    .with_seed(Seed::Depth {
        at: [0.1951971625767125, 0.43524059316037045],
        layers: 3,
    });
    let raised = FoldParent::Flat(&flat)
        .fold(&raise)
        .unwrap_or_else(|e| panic!("the raise: {e}"));
    let Normalised::Spatial(parent) = raised.state else {
        panic!("the raise lands flat");
    };
    let op = SpatialFold::new(
        on,
        Line {
            n: [0.8905690590887189, -0.45484805264377465],
            d: -0.28762311115620226,
        },
        Side::Negative,
        Letter::Valley,
        Turn::FULL,
    )
    .with_up(UpSide::Front);
    let refused = fold_against(&parent, &op, &[[0.32975375024236114, 0.04891579578960786]])
        .err()
        .unwrap_or_else(|| panic!("the tuck landed"));
    assert_eq!(
        refused.refusal,
        SpatialRefusal::Flat(FoldRefusal::TuckInfeasible {
            target: FaceId(14),
            placement: TuckSide::Under,
            faces: [13, 14, 21, 22].map(FaceId).to_vec(),
        }),
        "{refused:?}"
    );
    assert_eq!(refused.fixes, Vec::new());
}
