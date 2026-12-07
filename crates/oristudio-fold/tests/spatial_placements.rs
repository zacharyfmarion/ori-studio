//! The order chooser on a 3D parent (`implementation-plans/fold-3d-folds.md`,
//! "Tucks and the order chooser"): the placement search on the plane view
//! of a fold whose movers all land flat in one plane at a full turn
//! (`SpatialPlacementSearch`), and a stored tucked landing through the same
//! tuck (`fold_against`).
//!
//! What holds:
//!
//! - a fold flat in the table plane beside a raised flap, and one flat in a
//!   raised plane, each have two orders: outer first, then tucked between
//!   the flap they land on and the paper under it; each moves the selection
//!   alone (as its landed fold reports it), lands again as offered (outer
//!   through the fold, tucked through `fold_against`), is realised by the
//!   thick-layer oracle, and the two are distinct;
//! - a fold asked with a tuck's placement offers that landing as its outer
//!   order, the fold a stored `outer` lands, and the same tuck found again
//!   at its target is no second order;
//! - short of a full turn, and for a fold that carries paper off its plane,
//!   there is one order and nothing to search;
//! - a stored tucked landing with more than one target lands none (the
//!   compound tuck's, on flat paper only); a tuck short of a full turn, or
//!   one carrying paper off the plane, is refused with its own code (after
//!   flat paper's own, a target the fold folds being `tuck_target_moves`);
//! - a target picked by hand (plan, "Tucks and the order chooser") lands
//!   through the same tuck, flat paper's compound tuck on the plane view, or
//!   is refused as flat paper's tuck refuses it: the face the fold folds is
//!   `tuck_target_moves`, paper the block does not reach `tuck_infeasible`,
//!   with the targets that take the tuck as fixes; on flat paper read in 3D
//!   every target answers as flat paper's own tuck, a target whose order the
//!   completion finds among them; beside a raised flap the same tuck, which
//!   the plain fold's closed form refuses, lands, the block against every
//!   layer it meets as flat paper lays it;
//! - a crease standing at 90° set to 180° lands flat in the plane its hinge
//!   holds still, short of a full turn, and has the orders a flat parent
//!   offers the same crease set from 0°, outer and tucked between the strip
//!   and the base, each landing the flat parent's state bit for bit, a
//!   valley and a mountain alike; tucked by hand against the base it is
//!   hinged to, which is no order, it turns round the other way and lands
//!   flat paper's tuck there; set part way it has one order;
//! - such a tuck turned back is swept back by all 180° + 90° it turns:
//!   with paper hanging below the base in the way, it is refused where it
//!   meets it, past the op's own 90°;
//! - the base turned flat against the standing top and tucked against it
//!   ends on the side of the top flat paper's tuck puts it, whichever side
//!   of the result is up (the landing plane's up facing either way);
//! - where a precrease splits the target's layer under the block, a plane
//!   view offers the tuck as flat paper does, the layer whole over the
//!   block: on the same layers read as a 3D state each order lands flat
//!   paper's own state, and beside a raised flap each lands as offered and
//!   is realised; a fold asked with that tuck's placement reads the face
//!   alone and is refused, as flat paper's plain tuck is.

#![cfg(feature = "kernel")]

mod payload;
mod spatial_support;
mod support;
mod thick;

use oristudio_fold::spatial::{
    SpatialPlacement, SpatialPlacementSearch, SpatialTuckOutcome, SpatialTuckRefused, fold_against,
    fold_against_stored,
};
use oristudio_fold::{
    CompletionLimits, CompoundRefused, Direction, FoldLanding, FoldParent, FoldPlacementSearch,
    Isometry, Normalised, Placement, Side, SpatialFold, SpatialFolded, SpatialParts,
    SpatialRefusal, SpatialRefused, SpatialState, State, StateParts, TuckChoices, TuckFold,
    TuckOutcome, Turn, UpSide, WitnessOrder,
};
use spatial_support::*;
use support::{Point, all, fold, y_eq};

/// A tucked landing landed as a step lands it: by the order its pick
/// stored, or through `fold_against`, whose completion must then leave
/// one order.
fn against(
    parent: &SpatialState,
    op: &SpatialFold,
    targets: &[Point],
    completion: Option<&WitnessOrder>,
) -> Result<Option<SpatialFolded>, SpatialRefused> {
    match completion {
        Some(stored) => {
            fold_against_stored(parent, op, targets, stored).map_err(|refused| match refused {
                SpatialTuckRefused::Refused(refused) => refused,
                SpatialTuckRefused::Broken(broken) => panic!("the stored order broke: {broken}"),
            })
        }
        None => fold_against(parent, op, targets).map(|outcome| {
            outcome.map(|outcome| match outcome {
                SpatialTuckOutcome::Landed(folded) => folded.folded,
                SpatialTuckOutcome::ChooseOrder(choice) => {
                    panic!("{targets:?}: {:?} orders to choose from", choice.count())
                }
            })
        }),
    }
}

/// The square with its bottom strip, y < 0.35, folded up over the base: a
/// flap of one layer over y = 0.35 to 0.7.
fn strip_folded_up() -> State {
    fold(&square(), &all(y_eq(0.35), [0.5, 0.1], Direction::Valley)).state
}

/// `flat`, then the bottom of the stack, y < 0.45, raised to stand at 90°
/// about y = 0.45.
fn bottom_raised(flat: &State) -> SpatialState {
    let op = SpatialFold::new([0.5, 0.4], y_eq(0.45), Side::Negative, Valley, turn(90.0));
    spatial(
        folded(FoldParent::Flat(flat), &op, "the stack's bottom raised"),
        "the stack's bottom raised",
    )
}

/// The strip folded up, then the bottom of the stack raised: a raised flap
/// beside a flat stack of two layers (the base, the strip's rest over
/// y = 0.45 to 0.7).
fn raised_beside_a_stack() -> SpatialState {
    bottom_raised(&strip_folded_up())
}

/// The strip folded up, then everything beyond y = 0.5 raised to stand at
/// 90°: a raised plane holding two layers (the base's top half, the strip's
/// end over y = 0.5 to 0.7).
fn raised_stack() -> SpatialState {
    let flat = strip_folded_up();
    let op = SpatialFold::new([0.5, 0.75], y_eq(0.5), Side::Positive, Valley, turn(90.0));
    spatial(
        folded(FoldParent::Flat(&flat), &op, "the stack raised"),
        "the stack raised",
    )
}

/// The base's top, y > 0.8, folded flat over the strip as a valley on its
/// front, in the plane of the face at [0.5, 0.9].
fn top_folded_down(parent: &SpatialState) -> SpatialFold {
    let on = [0.5, 0.9];
    let line = plane_line(
        FoldParent::Spatial(parent),
        on,
        [0.0, 0.8],
        [1.0, 0.8],
        [0.5, 0.9],
    );
    op_in(on, line, Valley, 180.0)
}

/// The search run to the end.
fn searched(parent: &SpatialState, op: &SpatialFold) -> SpatialPlacementSearch {
    let mut search = SpatialPlacementSearch::new(parent, op);
    for _ in 0..64 {
        if search.count().exact {
            break;
        }
        search.advance(&CompletionLimits::default(), 8);
    }
    assert!(search.count().exact, "the search did not finish");
    search
}

fn landed_state(placement: &SpatialPlacement, case: &str) -> SpatialState {
    let Normalised::Spatial(state) = &placement.folded.state else {
        panic!("{case}: landed flat");
    };
    realised(state, case);
    state.clone()
}

fn parts_of(state: &Normalised) -> String {
    match state {
        Normalised::Spatial(state) => format!("{:?}", state.parts()),
        Normalised::Flat { state, .. } => format!("{:?}", state.parts()),
    }
}

/// Every placement lands again as offered: outer through the fold, tucked
/// through `fold_against`, the same parts.
fn lands_as_offered(parent: &SpatialState, op: &SpatialFold, placement: &SpatialPlacement) {
    let again = match &placement.landing {
        FoldLanding::Outer => folded(FoldParent::Spatial(parent), op, "outer again"),
        FoldLanding::Against { targets } => {
            against(parent, op, targets, placement.completion.as_ref())
                .unwrap_or_else(|e| panic!("refused as {}: {e}", e.code()))
                .unwrap_or_else(|| panic!("{targets:?}: not offered"))
        }
    };
    let (Normalised::Spatial(a), Normalised::Spatial(b)) = (&again.state, &placement.folded.state)
    else {
        panic!("landed flat");
    };
    assert_eq!(
        format!("{:?}", a.parts()),
        format!("{:?}", b.parts()),
        "{:?}",
        placement.landing
    );
}

/// The two orders of the top folded down onto the strip: outer, on the
/// strip, then tucked under it, between it and the base.
fn two_orders(parent: &SpatialState, case: &str) {
    let op = top_folded_down(parent);
    let search = searched(parent, &op);
    assert!(!search.is_single(), "{case}");
    let candidates = search.candidates();
    assert_eq!(candidates.len(), 2, "{case}: {:?}", landings(candidates));
    assert_eq!(candidates[0].landing, FoldLanding::Outer, "{case}");
    let strip = face(parent, [0.5, 0.05]);
    let FoldLanding::Against { targets } = &candidates[1].landing else {
        panic!("{case}: {:?}", candidates[1].landing);
    };
    assert_eq!(targets.len(), 1, "{case}");
    assert_eq!(parent.face_at(targets[0]), Some(strip), "{case}");
    // Every candidate moves the selection, the base's top only, as its
    // landed fold reports what moved.
    let base = face(parent, [0.5, 0.9]);
    for candidate in candidates {
        assert_eq!(
            candidate.folded.report.fold.analysis.moving,
            vec![base],
            "{case}: {:?}",
            candidate.landing
        );
        assert_eq!(candidate.moving, vec![base], "{case}");
    }

    let states: Vec<SpatialState> = candidates
        .iter()
        .map(|c| landed_state(c, &format!("{case}: {:?}", c.landing)))
        .collect();
    for candidate in candidates {
        lands_as_offered(parent, &op, candidate);
    }
    assert_ne!(
        format!("{:?}", states[0].parts()),
        format!("{:?}", states[1].parts()),
        "{case}: two orders land"
    );
    // Outer: the top lies on the strip. Tucked: under the strip, on the
    // base.
    let (top, strip_end) = ([0.5, 0.95], [0.5, 0.05]);
    for (state, on_strip) in states.iter().zip([true, false]) {
        let moved = face(state, top);
        let flap = face(state, strip_end);
        let toward = normal(state, [0.5, 0.6]);
        assert_eq!(
            lies_toward(state, moved, flap, toward),
            on_strip,
            "{case}: on the strip is {on_strip}"
        );
    }
}

fn landings(candidates: &[SpatialPlacement]) -> Vec<FoldLanding> {
    candidates.iter().map(|c| c.landing.clone()).collect()
}

#[test]
fn a_fold_flat_in_the_table_plane_beside_a_raised_flap_has_two_orders() {
    two_orders(&raised_beside_a_stack(), "in the table plane");
}

#[test]
fn a_fold_flat_in_a_raised_plane_has_two_orders() {
    let parent = raised_stack();
    // The fold is made in the raised plane, not the table.
    let on = position(&parent, [0.5, 0.9]);
    assert_ne!(Some(parent.plane_of()[on]), parent.table());
    two_orders(&parent, "in a raised plane");
}

/// A fold asked with a tuck's placement (a tool's request; documents never
/// store one): its outer order is that fold as asked, as on flat paper, so
/// a stored `outer` lands the order the chooser showed; the same tuck found
/// again at its target lands the same state and is no second order.
#[test]
fn a_fold_asked_with_a_tuck_placement_offers_that_landing_as_its_outer_order() {
    let parent = raised_beside_a_stack();
    let strip: Point = [0.5, 0.05];
    let op = top_folded_down(&parent).with_placement(Placement::Under { at: strip });
    let search = searched(&parent, &op);
    assert_eq!(landings(search.candidates()), vec![FoldLanding::Outer]);
    let outer = &search.candidates()[0];
    landed_state(outer, "asked tucked");
    let asked = folded(FoldParent::Spatial(&parent), &op, "asked tucked");
    assert_eq!(parts_of(&outer.folded.state), parts_of(&asked.state));
    // It is the tuck the search offers at the strip for the fold asked
    // without a placement, which is not the outer landing there.
    let plain = top_folded_down(&parent);
    let tucked = against(&parent, &plain, &[strip], None)
        .unwrap_or_else(|e| panic!("refused as {}: {e}", e.code()))
        .unwrap_or_else(|| panic!("the strip's tuck is not offered"));
    assert_eq!(parts_of(&tucked.state), parts_of(&asked.state));
    let on_top = folded(FoldParent::Spatial(&parent), &plain, "outer");
    assert_ne!(parts_of(&on_top.state), parts_of(&asked.state));
}

/// Short of a full turn the fold does not land; a fold that carries paper
/// off its plane does not land all its movers there: one order each, and
/// nothing searched.
#[test]
fn short_of_flat_or_carrying_paper_off_the_plane_there_is_one_order() {
    let parent = raised_beside_a_stack();
    let short = SpatialFold {
        turn: turn(90.0),
        ..top_folded_down(&parent)
    };
    let search = SpatialPlacementSearch::new(&parent, &short);
    assert!(search.is_single());
    assert!(search.candidates().is_empty());

    // The table's paper between x = 0.5 and 0.75 folded over, carrying the
    // strip standing beyond x = 0.75.
    let standing = raised_strip(0.75, true, Valley, 90.0);
    let carrying = SpatialFold::new(
        [0.25, 0.5],
        support::x_eq(0.5),
        Side::Positive,
        Valley,
        Turn::FULL,
    );
    let search = SpatialPlacementSearch::new(&standing, &carrying);
    assert!(search.is_single());
    assert!(search.candidates().is_empty());
    // Its tuck against the face it folds is refused as flat paper's tuck
    // refuses it, the target moving, before anything it carries.
    let refused = fold_against(&standing, &carrying, &[[0.25, 0.5]])
        .err()
        .unwrap_or_else(|| panic!("a tuck against the face it folds landed"));
    assert_eq!(refused.code(), "tuck_target_moves");
    // The same with the table precreased at x = 0.1, tucked against the
    // face short of it, which stays and which the block, landing over
    // x = 0.25 to 0.5, does not reach: what it carries off the plane is
    // said before the target it misses (`TuckPaper::check_moving`).
    let precreased = support::precrease(
        &square(),
        &all(support::x_eq(0.1), [0.05, 0.5], Direction::Valley),
    )
    .state;
    let strip = SpatialFold::new(
        [0.99, 0.5],
        support::x_eq(0.75),
        Side::Positive,
        Valley,
        turn(90.0),
    );
    let standing = spatial(
        folded(FoldParent::Flat(&precreased), &strip, "a strip raised"),
        "a strip raised",
    );
    let refused = fold_against(&standing, &carrying, &[[0.05, 0.5]])
        .err()
        .unwrap_or_else(|| panic!("a carried tuck that misses its target landed"));
    assert_eq!(refused.code(), "tuck_needs_flat_landing");

    // The strip folded up, its tip (over y = 0.6 to 0.7) raised to stand at
    // 90°; the strip's top layer beyond y = 0.5 folded down onto the base,
    // carrying the tip, tucked against the base, which stays: refused with
    // its own code.
    let flat = strip_folded_up();
    let tip = SpatialFold::new([0.5, 0.9], y_eq(0.6), Side::Positive, Valley, turn(90.0))
        .with_seed(oristudio_fold::Seed::Flaps {
            at: vec![[0.5, 0.05]],
        });
    let tip_raised = spatial(
        folded(FoldParent::Flat(&flat), &tip, "the strip's tip raised"),
        "the strip's tip raised",
    );
    let strip = SpatialFold::new([0.5, 0.9], y_eq(0.5), Side::Positive, Valley, Turn::FULL)
        .with_seed(oristudio_fold::Seed::Flaps {
            at: vec![[0.5, 0.15]],
        });
    assert!(SpatialPlacementSearch::new(&tip_raised, &strip).is_single());
    let refused = fold_against(&tip_raised, &strip, &[[0.5, 0.45]])
        .err()
        .unwrap_or_else(|| panic!("a carried tuck landed"));
    assert_eq!(refused.code(), "tuck_needs_flat_landing");
}

/// A tuck's answer as a comparison with flat paper reads it: a landed
/// state's parts (`text`), with its root's placement apart, `choose` when
/// several orders fit, or its refusal's code and fixes.
///
/// The 3D path reaches the root's isometry through other arithmetic than
/// flat paper's tuck, so the two can part in the last bits where another
/// platform's libm rounds differently (`spatial_hand_picked_tucks.rs`'s
/// `Landing`): every other part must match bit for bit, the isometry's
/// entries within 1e-12.
#[derive(Debug)]
struct Answer {
    text: String,
    root: Option<[f64; 6]>,
}

impl Answer {
    fn landed(parts: &StateParts) -> Answer {
        let mut rest = parts.clone();
        rest.root_isometry = Isometry([0.0; 6]);
        Answer {
            text: format!("{rest:?}"),
            root: Some(parts.root_isometry.0),
        }
    }

    fn of(state: &Normalised) -> Answer {
        match state {
            Normalised::Flat { state, .. } => Answer::landed(state.parts()),
            Normalised::Spatial(_) => Answer::other(parts_of(state)),
        }
    }

    fn other(text: String) -> Answer {
        Answer { text, root: None }
    }

    fn is_landed(&self) -> bool {
        self.root.is_some() || self.text.starts_with("SpatialParts")
    }
}

impl PartialEq for Answer {
    fn eq(&self, other: &Answer) -> bool {
        self.text == other.text
            && match (self.root, other.root) {
                (Some(a), Some(b)) => a.iter().zip(&b).all(|(a, b)| (a - b).abs() <= 1e-12),
                (a, b) => a.is_none() && b.is_none(),
            }
    }
}

/// Flat paper's tuck (`State::tuck_fold`) of the plain fold `plain` against
/// the face at `target`.
fn flat_tuck(flat: &State, plain: &oristudio_fold::PlainFold, target: Point) -> Answer {
    let tuck = TuckFold {
        line: plain.line,
        side: plain.side,
        direction: plain.direction,
        seed: plain.seed.clone(),
        target,
        additional_targets: Vec::new(),
    };
    match flat.tuck_fold(&tuck, &TuckChoices::default()) {
        Ok(TuckOutcome::Landed(folded)) => Answer::landed(folded.state.parts()),
        Ok(TuckOutcome::ChooseOrder(_)) => Answer::other("choose".to_string()),
        Err(CompoundRefused::Refused(refused)) => {
            Answer::other(format!("{} {:?}", refused.refusal.code(), refused.fixes))
        }
        Err(CompoundRefused::Broken(broken)) => Answer::other(format!("broken {broken}")),
    }
}

/// The 3D tuck of `op` against `target` picked by hand.
fn picked_tuck(parent: &SpatialState, op: &SpatialFold, target: Point) -> Answer {
    match fold_against(parent, op, &[target]) {
        Ok(Some(SpatialTuckOutcome::Landed(folded))) => Answer::of(&folded.folded.state),
        Ok(Some(SpatialTuckOutcome::ChooseOrder(_))) => Answer::other("choose".to_string()),
        Ok(None) => panic!("{target:?}: one target lands none"),
        Err(refused) => Answer::other(format!("{} {:?}", refused.code(), refused.fixes)),
    }
}

/// A tucked landing with two targets lands none, a tuck short of a full
/// turn is no fold, and a target the fold takes along is refused as flat
/// paper's tuck refuses it.
#[test]
fn a_target_the_fold_moves_is_refused_as_flat_papers_tuck_refuses_it() {
    let parent = raised_beside_a_stack();
    let op = top_folded_down(&parent);
    let strip: Point = [0.5, 0.05];
    // Offered: one target, the strip.
    assert!(matches!(fold_against(&parent, &op, &[strip]), Ok(Some(_))));
    // Two targets are the compound tuck's, on flat paper only.
    assert!(matches!(
        fold_against(&parent, &op, &[strip, [0.5, 0.6]]),
        Ok(None)
    ));
    // Short of a full turn a tuck is no fold.
    let short = SpatialFold {
        turn: turn(90.0),
        ..op.clone()
    };
    let refused = fold_against(&parent, &short, &[strip])
        .err()
        .unwrap_or_else(|| panic!("a partial tuck landed"));
    assert_eq!(refused.code(), "tuck_needs_full_turn");

    // A valley tucked under the one layer it lands on, the stationary piece
    // of the face it folds: the plain fold's tuck lands it, the mountain
    // fold's state (`spatial_fold.rs`), but picked by hand it is refused as
    // flat paper's tuck refuses the same fold on the flat square, the face
    // being the fold's own.
    let standing = raised_strip(0.75, true, Valley, 90.0);
    let valley = SpatialFold::new(
        [0.1, 0.5],
        support::x_eq(0.25),
        Side::Negative,
        Valley,
        Turn::FULL,
    );
    let tucked = valley
        .clone()
        .with_placement(Placement::Under { at: [0.5, 0.5] });
    folded(
        FoldParent::Spatial(&standing),
        &tucked,
        "the plain fold's tuck lands",
    );
    let refused = fold_against(&standing, &valley, &[[0.5, 0.5]])
        .err()
        .unwrap_or_else(|| panic!("a tuck against the fold's own face landed"));
    assert_eq!(refused.code(), "tuck_target_moves");
    assert!(refused.fixes.is_empty(), "{:?}", refused.fixes);
    let flat = all(support::x_eq(0.25), [0.1, 0.5], Direction::Valley);
    assert_eq!(
        flat_tuck(&square(), &flat, [0.5, 0.5]).text,
        "tuck_target_moves []"
    );
    // Its search offers the outer landing alone.
    let search = searched(&standing, &valley);
    assert_eq!(landings(search.candidates()), vec![FoldLanding::Outer]);
    // A target on paper of another plane, the standing strip, is not in
    // the plane the fold lands in; one off the paper is in no face.
    let off = fold_against(&standing, &valley, &[[0.9, 0.5]]).err();
    assert_eq!(off.map(|e| e.code()), Some("not_in_plane"));
    let outside = fold_against(&standing, &valley, &[[1.5, 0.5]]).err();
    assert_eq!(outside.map(|e| e.code()), Some("witness_not_in_face"));
}

/// The top-right corner, folded over beside the raised flap, lands on the
/// base alone: the strip, which it does not reach, is no target. The plain
/// fold tucked under the strip lands, forward, moving the corner alone, but
/// picked by hand that target is refused as flat paper's tuck refuses the
/// same fold of the strip folded up: `tuck_infeasible`, naming no conflict,
/// and with no other target the corner lands on (the base is the fold's
/// own), no fix.
#[test]
fn a_tuck_against_paper_the_fold_does_not_reach_is_refused_as_on_flat_paper() {
    let parent = raised_beside_a_stack();
    let on = [0.95, 0.95];
    let line = plane_line(FoldParent::Spatial(&parent), on, [0.8, 1.0], [1.0, 0.8], on);
    let op = op_in(on, line, Valley, 180.0);
    let search = searched(&parent, &op);
    assert_eq!(landings(search.candidates()), vec![FoldLanding::Outer]);
    let strip: Point = [0.5, 0.05];
    let tucked = folded(
        FoldParent::Spatial(&parent),
        &op.clone().with_placement(Placement::Under { at: strip }),
        "the plain fold's tuck lands",
    );
    assert_eq!(
        tucked.report.fold.analysis.moving,
        vec![face(&parent, on)],
        "the tuck moves the corner alone"
    );
    let refused = fold_against(&parent, &op, &[strip])
        .err()
        .unwrap_or_else(|| panic!("the tuck under paper it does not reach landed"));
    let oristudio_fold::SpatialRefusal::Flat(oristudio_fold::FoldRefusal::TuckInfeasible {
        target,
        placement,
        faces,
    }) = &refused.refusal
    else {
        panic!("refused as {}", refused.code());
    };
    assert_eq!(*target, face(&parent, strip));
    assert_eq!(*placement, oristudio_fold::TuckSide::Under);
    assert!(faces.is_empty());
    assert!(refused.fixes.is_empty(), "{:?}", refused.fixes);
    let corner = all(
        support::through([0.8, 1.0], [1.0, 0.8]),
        on,
        Direction::Valley,
    );
    assert_eq!(
        flat_tuck(&strip_folded_up(), &corner, strip).text,
        "tuck_infeasible []"
    );
}

/// The strip up and every layer precreased at y = 0.5, so the strip is two
/// faces of one flat layer: its end, over y = 0.5 to 0.7, and its rest,
/// over y = 0.35 to 0.5. The base's top, folded down, lands on the strip's
/// end and not its rest, so a tuck under the rest, picked by hand, is
/// refused as flat paper refuses it, `tuck_infeasible`, offering the
/// strip's end, the target that takes the tuck, as flat paper does; tucked
/// there it lands. On flat paper read in 3D, and beside a raised flap (the
/// stack below y = 0.4, the strip's bend with it, raised to 90°).
#[test]
fn a_missed_target_offers_the_targets_that_take_the_tuck_as_flat_paper_does() {
    let flat = support::precrease(
        &strip_folded_up(),
        &all(y_eq(0.5), [0.5, 0.9], Direction::Valley),
    )
    .state;
    let plain = all(y_eq(0.8), [0.5, 0.9], Direction::Valley);
    // Sheet points: the strip, sheet y < 0.35, lies at 0.7 − y.
    let (rest, end): (Point, Point) = ([0.5, 0.28], [0.5, 0.05]);
    let flat_answer = flat_tuck(&flat, &plain, rest).text;
    assert!(
        flat_answer.starts_with("tuck_infeasible"),
        "flat paper: {flat_answer}"
    );
    let read = SpatialState::make(SpatialParts::from_state(&flat))
        .unwrap_or_else(|e| panic!("read as 3D: {e:?}"));
    let raise = SpatialFold::new([0.5, 0.37], y_eq(0.4), Side::Negative, Valley, turn(90.0));
    let raised = spatial(
        folded(
            FoldParent::Spatial(&read),
            &raise,
            "the stack's bottom raised",
        ),
        "the stack's bottom raised",
    );
    for (case, parent) in [("read in 3D", &read), ("beside a raised flap", &raised)] {
        let op = SpatialFold::new([0.5, 0.95], plain.line, plain.side, Valley, Turn::FULL);
        let refused = fold_against(parent, &op, &[rest])
            .err()
            .unwrap_or_else(|| panic!("{case}: the tuck under the strip's rest landed"));
        assert_eq!(refused.code(), "tuck_infeasible", "{case}");
        let fixed: Vec<(oristudio_fold::FaceId, Point)> = refused
            .fixes
            .iter()
            .map(|fix| match fix {
                oristudio_fold::Fix::TuckTarget { face, at } => (*face, *at),
                other => panic!("{case}: {other:?}"),
            })
            .collect();
        let [(fix_face, fix_at)] = fixed[..] else {
            panic!("{case}: {fixed:?}");
        };
        assert_eq!(fix_face, face(parent, end), "{case}: the strip's end");
        // Flat paper offers the same face.
        assert!(
            flat_answer.contains(&format!("face: {fix_face:?}")),
            "{case}: {flat_answer}"
        );
        let landed = against(parent, &op, &[fix_at], None)
            .unwrap_or_else(|e| panic!("{case}: the fix refused as {}", e.code()))
            .unwrap_or_else(|| panic!("{case}: the fix lands none"));
        if let Normalised::Spatial(state) = &landed.state {
            realised(state, case);
        }
    }
    // On the 3D read, the fix lands flat paper's own tuck there.
    let op = SpatialFold::new([0.5, 0.95], plain.line, plain.side, Valley, Turn::FULL);
    assert_eq!(picked_tuck(&read, &op, end), flat_tuck(&flat, &plain, end));
}

/// On flat paper read in 3D, a target picked by hand lands flat paper's own
/// tuck (`State::tuck_fold`), bit for bit, or is refused with flat paper's
/// code and fixes: three flat states (the strip folded up, folded under, and
/// folded up with a precrease splitting it), the base's top folded down at
/// y = 0.8 and the paper beyond y = 0.5, a valley and a mountain, against
/// every face. Among them, where a precrease splits the base, the tuck under
/// the base's rest below it, which the block meets only beside the face it is
/// hinged to: flat paper's completion lands it (the mountain fold's state),
/// and so does the plane view's now that it completes, where its closed form
/// had refused it (#705).
#[test]
fn a_target_picked_by_hand_on_flat_paper_read_in_3d_lands_as_flat_papers_tuck() {
    let precreased = support::precrease(
        &strip_folded_up(),
        &all(y_eq(0.65), [0.5, 0.9], Direction::Valley),
    )
    .state;
    let flats: Vec<(&str, State)> = vec![
        ("strip up", strip_folded_up()),
        ("strip under", strip_folded(Direction::Mountain)),
        ("precreased", precreased),
    ];
    let (mut landed, mut refused, mut completed) = (0, 0, 0);
    for (name, flat) in &flats {
        let read = SpatialState::make(SpatialParts::from_state(flat))
            .unwrap_or_else(|e| panic!("{name}: read as 3D: {e:?}"));
        for (letter, direction) in [(Valley, Direction::Valley), (Mountain, Direction::Mountain)] {
            for line in [y_eq(0.8), y_eq(0.5)] {
                let plain = all(line, [0.5, 0.9], direction);
                let op = SpatialFold::new([0.5, 0.95], plain.line, plain.side, letter, Turn::FULL);
                for f in 0..flat.faces().len() {
                    let ring: Vec<Point> = flat.faces()[f]
                        .ring
                        .iter()
                        .map(|v| flat.vertices()[v.0 as usize])
                        .collect();
                    let at = oristudio_geometry::convex::centroid(&ring)
                        .unwrap_or_else(|| panic!("{name}: face {f}"));
                    let case = format!("{name} {letter:?} at {line:?} against {at:?}");
                    let ours = picked_tuck(&read, &op, at);
                    let theirs = flat_tuck(flat, &plain, at);
                    // Its closed form refused it; the completion lands it.
                    if *name == "precreased"
                        && line == y_eq(0.8)
                        && support::face(flat, at) == support::face(flat, [0.5, 0.5])
                    {
                        completed += 1;
                        assert!(ours.is_landed(), "{case}: {ours:?}");
                    }
                    assert_eq!(ours, theirs, "{case}: flat paper's answer");
                    if ours.is_landed() {
                        landed += 1;
                    } else {
                        refused += 1;
                    }
                }
            }
        }
    }
    assert!(landed >= 7, "{landed} landed");
    assert!(refused >= 6, "{refused} refused");
    assert_eq!(
        completed, 2,
        "a valley and a mountain under the base's rest"
    );
}

/// The strip up and every layer precreased at y = 0.65, so the strip under
/// the landed top is two faces of one flat layer (the fixture
/// `tuck-target-layer.osf` in miniature). Flat paper offers the tuck
/// against that layer (the compound tuck reads T as its layer, 35f40a740);
/// the plane view's chooser reads a target the same way
/// (`fold::section::tuck_target_layers` over the plane's layers), so the
/// same layers read as a 3D state, and the same layers beside a raised
/// flap, offer it too: two orders each, every one landing as offered, the
/// tuck putting the whole layer over the top and the base under it. On
/// the 3D read each order lands flat paper's own state, and every 3D one is
/// realised by the thick-layer oracle.
///
/// A fold asked with a tuck's placement still reads its target as one face,
/// as the plain fold does on flat paper: against this split layer both are
/// refused, the layer's other face ending under the block (flat paper's
/// gate says `layer_order`, the plane's `plane_order`), which keeps the 3D
/// path at a full turn from a flat parent the flat kernel's
/// (`spatial_fold.rs`).
#[test]
fn a_target_layer_a_precrease_splits_under_the_block_is_tucked_under_whole_on_a_plane_view() {
    let flat = support::precrease(
        &strip_folded_up(),
        &all(y_eq(0.65), [0.5, 0.9], Direction::Valley),
    )
    .state;
    let plain = all(y_eq(0.8), [0.5, 0.9], Direction::Valley);
    let mut search = FoldPlacementSearch::new(&flat, &plain);
    for _ in 0..64 {
        if search.count().exact {
            break;
        }
        search.advance(&CompletionLimits::default(), 64, 1024);
    }
    assert!(search.count().exact, "the flat search did not finish");
    let flat_landings: Vec<FoldLanding> = search
        .candidates()
        .iter()
        .map(|c| c.landing.clone())
        .collect();
    let [FoldLanding::Outer, FoldLanding::Against { targets }] = &flat_landings[..] else {
        panic!("flat paper: {flat_landings:?}");
    };
    let [target] = targets[..] else {
        panic!("flat paper: {targets:?}");
    };
    assert_eq!(
        support::face(&flat, target),
        support::face(&flat, [0.5, 0.025]),
        "flat paper tucks against the strip's end"
    );
    let flat_states: Vec<String> = search
        .candidates()
        .iter()
        .map(|c| format!("{:?}", c.state.parts()))
        .collect();
    // Flat paper's plain tuck reads the target as one face.
    let face_tuck = flat
        .fold(
            &plain
                .clone()
                .with_placement(Placement::Under { at: target }),
        )
        .err()
        .unwrap_or_else(|| panic!("flat paper's plain tuck against the split layer landed"));
    assert_eq!(face_tuck.refusal.code(), "layer_order");

    // The same layers read as a 3D state: two orders, flat paper's.
    let read = SpatialState::make(SpatialParts::from_state(&flat))
        .unwrap_or_else(|e| panic!("read as 3D: {e:?}"));
    let op = SpatialFold::new([0.5, 0.95], plain.line, plain.side, Valley, Turn::FULL);
    let search = searched(&read, &op);
    let candidates = search.candidates();
    let [_, tucked] = candidates else {
        panic!("the 3D read: {:?}", landings(candidates));
    };
    assert_eq!(candidates[0].landing, FoldLanding::Outer);
    let FoldLanding::Against { targets } = &tucked.landing else {
        panic!("the 3D read: {:?}", tucked.landing);
    };
    let [at] = targets[..] else {
        panic!("the 3D read: {targets:?}");
    };
    assert_eq!(
        support::face(&flat, at),
        support::face(&flat, target),
        "the 3D read tucks against the strip's end"
    );
    for (candidate, flat_state) in candidates.iter().zip(&flat_states) {
        let Normalised::Flat { state, rebase } = &candidate.folded.state else {
            panic!("the 3D read landed open: {:?}", candidate.landing);
        };
        assert!(rebase.is_none(), "{:?}", candidate.landing);
        assert_eq!(
            &format!("{:?}", state.parts()),
            flat_state,
            "the 3D read lands flat paper's state at {:?}",
            candidate.landing
        );
        let as_3d = SpatialState::make(SpatialParts::from_state(state))
            .unwrap_or_else(|e| panic!("Edit's gate refuses {:?}: {e:?}", candidate.landing));
        realised(&as_3d, &format!("the 3D read at {:?}", candidate.landing));
        let again = match &candidate.landing {
            FoldLanding::Outer => folded(FoldParent::Spatial(&read), &op, "outer again"),
            FoldLanding::Against { targets } => {
                against(&read, &op, targets, candidate.completion.as_ref())
                    .unwrap_or_else(|e| panic!("refused as {}: {e}", e.code()))
                    .unwrap_or_else(|| panic!("{targets:?}: not offered"))
            }
        };
        assert_eq!(parts_of(&again.state), parts_of(&candidate.folded.state));
    }

    // Beside a raised flap: two orders, the tucked one with the whole layer
    // over the top and the base under it.
    let parent = bottom_raised(&flat);
    let op = top_folded_down(&parent);
    let search = searched(&parent, &op);
    let candidates = search.candidates();
    assert_eq!(candidates.len(), 2, "{:?}", landings(candidates));
    assert_eq!(candidates[0].landing, FoldLanding::Outer);
    let FoldLanding::Against { targets } = &candidates[1].landing else {
        panic!("{:?}", candidates[1].landing);
    };
    assert_eq!(targets.len(), 1);
    assert_eq!(parent.face_at(targets[0]), Some(face(&parent, target)));
    for candidate in candidates {
        assert_eq!(candidate.moving, vec![face(&parent, [0.5, 0.9])]);
        lands_as_offered(&parent, &op, candidate);
    }
    let states: Vec<SpatialState> = candidates
        .iter()
        .map(|c| landed_state(c, &format!("{:?}", c.landing)))
        .collect();
    assert_ne!(
        format!("{:?}", states[0].parts()),
        format!("{:?}", states[1].parts())
    );
    let tucked = &states[1];
    let moved = face(tucked, [0.5, 0.95]);
    let toward = normal(tucked, [0.5, 0.6]);
    for (strip, base) in [([0.5, 0.025], [0.5, 0.7]), ([0.5, 0.15], [0.5, 0.6])] {
        // Both faces of the strip's layer lie over the top, the base under
        // it, where they overlap.
        let (strip, base) = (face(tucked, strip), face(tucked, base));
        assert!(lies_toward(tucked, strip, moved, toward), "{strip}");
        assert!(lies_toward(tucked, moved, base, toward), "{base}");
    }
    // The plain tuck asked against the split layer reads the face alone, as
    // flat paper's plain tuck does: refused alike.
    let tuck = refused(
        FoldParent::Spatial(&parent),
        &op.clone().with_placement(Placement::Under { at: target }),
        "the tuck against the split layer",
    );
    assert_eq!(tuck.code(), "plane_order");
}

/// The strip up and every layer precreased at y = 0.65, then the stack's
/// bottom raised to stand at 90° (a 3D parent), the base's top folded down
/// at y = 0.8 and tucked under the base's rest, which the block meets only
/// beside the face it is hinged to: the plain fold's closed-form tuck, its
/// one order placed against that face, is refused there (`plane_order`)
/// either way round, but the plane view's tuck completes and lands it, a
/// valley and a mountain (#705 had refused it as `tuck_infeasible`). The
/// landed 3D state passed Edit's gate, the thick-layer oracle realises it,
/// and in the table plane the block lies against every layer it meets as
/// flat paper's tuck of the same layers lays it (the state read in 3D,
/// flat paper's own tuck: `a_target_picked_by_hand_on_flat_paper_...`).
#[test]
fn beside_a_raised_flap_a_tuck_the_closed_form_refused_completes_as_on_flat_paper() {
    let flat = support::precrease(
        &strip_folded_up(),
        &all(y_eq(0.65), [0.5, 0.9], Direction::Valley),
    )
    .state;
    let parent = bottom_raised(&flat);
    let rest: Point = [0.5, 0.55];
    // Sheet points of the layers the block lands on: the base's rest, the
    // face the block is hinged to, the strip's end and its rest (the strip,
    // sheet y < 0.35, lies at 0.7 − y).
    let layers: [Point; 4] = [rest, [0.5, 0.7], [0.5, 0.02], [0.5, 0.15]];
    let block: Point = [0.5, 0.9];
    for (letter, direction) in [(Valley, Direction::Valley), (Mountain, Direction::Mountain)] {
        let case = format!("{letter:?}");
        let line = plane_line(
            FoldParent::Spatial(&parent),
            block,
            [0.0, 0.8],
            [1.0, 0.8],
            block,
        );
        let op = op_in(block, line, letter, 180.0);
        for placement in [Placement::Under { at: rest }, Placement::Over { at: rest }] {
            let closed = refused(
                FoldParent::Spatial(&parent),
                &op.clone().with_placement(placement),
                "the closed-form tuck",
            );
            assert_eq!(closed.code(), "plane_order", "{case}");
        }
        let landed = against(&parent, &op, &[rest], None)
            .unwrap_or_else(|e| panic!("{case}: refused as {}: {e}", e.code()))
            .unwrap_or_else(|| panic!("{case}: lands none"));
        let Normalised::Spatial(state) = &landed.state else {
            panic!("{case}: landed flat");
        };
        realised(state, &case);
        // Flat paper's tuck of the same layers, unraised.
        let plain = all(y_eq(0.8), block, direction);
        let tuck = TuckFold {
            line: plain.line,
            side: plain.side,
            direction: plain.direction,
            seed: plain.seed.clone(),
            target: rest,
            additional_targets: Vec::new(),
        };
        let Ok(TuckOutcome::Landed(theirs)) = flat.tuck_fold(&tuck, &TuckChoices::default()) else {
            panic!("{case}: flat paper's tuck does not land one order");
        };
        let theirs = &theirs.state;
        let moved = face(state, [0.5, 0.95]);
        let their_moved = support::face(theirs, [0.5, 0.95]);
        let mut compared = 0;
        for at in layers {
            let (ours, flat_above) = (
                above_in_plane(state, moved, face(state, at)),
                theirs.above(their_moved, support::face(theirs, at)),
            );
            assert_eq!(ours, flat_above, "{case}: the block against {at:?}");
            compared += usize::from(ours.is_some());
        }
        assert_eq!(
            compared,
            layers.len(),
            "{case}: the block meets every layer"
        );
    }
}

/// The bottom strip, y < 0.35, folded over the base as `direction` (up for
/// a valley, under for a mountain).
fn strip_folded(direction: Direction) -> State {
    fold(&square(), &all(y_eq(0.35), [0.5, 0.1], direction)).state
}

/// The strip folded as `letter`, then the base's top beyond y = 0.8 raised
/// to stand at 90° the same way: a fold that stands there, set to flat,
/// lands the top on the strip, or tucked between it and the base.
fn top_standing(letter: oristudio_fold::Letter, direction: Direction) -> SpatialState {
    let flat = strip_folded(direction);
    let op = SpatialFold::new([0.5, 0.9], y_eq(0.8), Side::Positive, letter, turn(90.0));
    spatial(
        folded(FoldParent::Flat(&flat), &op, "the top raised"),
        "the top raised",
    )
}

/// A crease standing at 90° set to flat and tucked against the base it is
/// hinged to turns back the other way, by 180° + 90° (plan, "A full fold's
/// letter comes from the order"), and the motion check sweeps it all that
/// way: with the paper below y = 0.5 hanging under the base at 150°, the
/// top, swinging back through flat and down, meets that paper hanging in
/// its way and is refused there, where a sweep by the op's own 90° (from
/// standing to flat on the far side) would meet nothing and land it. Laid
/// on the base the way the turn goes it meets nothing either way, and
/// lands.
#[test]
fn a_tuck_that_turns_a_standing_crease_back_is_swept_all_the_way_back() {
    let hanging = SpatialFold::new(
        [0.5, 0.25],
        y_eq(0.5),
        Side::Negative,
        Mountain,
        turn(150.0),
    );
    let hanging = spatial(
        folded(FoldParent::Flat(&square()), &hanging, "the bottom hanging"),
        "the bottom hanging",
    );
    let standing = SpatialFold::new([0.5, 0.9], y_eq(0.8), Side::Positive, Valley, turn(90.0));
    let parent = spatial(
        folded(FoldParent::Spatial(&hanging), &standing, "the top standing"),
        "the top standing",
    );
    let op = FoldParent::Spatial(&parent)
        .crease_fold([0.5, 0.9], [0.5, 0.8], units(180.0))
        .unwrap_or_else(|e| panic!("{e}"));
    assert_eq!(op.turn.units(), 900_000_000, "a turn of 90°");
    let top = face(&parent, [0.5, 0.9]);
    let strip = face(&parent, [0.5, 0.25]);
    // The way the turn goes: from 90° on to 180°, onto the base.
    let outer = folded(FoldParent::Spatial(&parent), &op, "laid on the base");
    assert!(
        outer
            .report
            .hinges
            .iter()
            .any(|h| h.from == units(90.0) && h.to == units(180.0)),
        "{:?}",
        outer.report.hinges
    );
    // Tucked against the base: back through 0° to −180°, meeting the strip.
    let refused = fold_against(&parent, &op, &[[0.5, 0.65]])
        .err()
        .unwrap_or_else(|| panic!("the tuck swept through the hanging strip"));
    let SpatialRefusal::SweepsThroughPaper { turn, faces } = refused.refusal else {
        panic!("{refused:?}");
    };
    assert_eq!(faces, [top, strip], "the top meets the strip");
    assert!(
        turn > op.turn.units() && i64::from(turn) < units(270.0),
        "met {turn} units back: past the op's own turn, short of 270°"
    );
    assert_eq!(refused.fixes, Vec::new(), "a stop going back is no fix");
}

/// The same flat parent with y = 0.8 precreased instead, and its crease
/// set from 0° to flat: the fold a flat parent's order chooser searches
/// (`resolve::plain_landing`'s plain fold).
fn top_creased(direction: Direction) -> (State, oristudio_fold::PlainFold) {
    let flat = support::precrease(
        &strip_folded(direction),
        &all(y_eq(0.8), [0.5, 0.9], direction),
    )
    .state;
    (flat, all(y_eq(0.8), [0.5, 0.9], direction))
}

/// A crease standing at 90° set to 180° lands flat (plan, "Tucks and the
/// order chooser"): the order chooser offers its placements as a flat parent
/// offers the same crease's set from 0° (#676), outer on the strip, then
/// tucked between the strip and the base, the target the strip. Each moves
/// the top alone, lands again as offered through `fold_against`, sets the
/// crease to 180°, and lands the flat parent's own state for that order, bit
/// for bit; a valley and a mountain alike. The tuck against the base, the
/// face the top is hinged to, would turn the crease back the other way and
/// is no order. Set short of flat, the fold has one order and a tuck is no
/// fold.
#[test]
fn a_crease_standing_at_90_set_to_180_has_the_orders_a_flat_parent_offers() {
    for (letter, direction) in [(Valley, Direction::Valley), (Mountain, Direction::Mountain)] {
        let case = format!("{letter:?}");
        let parent = top_standing(letter, direction);
        let sign = if letter == Valley { 1 } else { -1 };
        let crease = FoldParent::Spatial(&parent);
        let op = crease
            .crease_fold([0.5, 0.9], [0.5, 0.8], sign * units(180.0))
            .unwrap_or_else(|e| panic!("{case}: {e}"));
        assert_eq!(op.turn.units(), 900_000_000, "{case}: a turn of 90°");
        let search = searched(&parent, &op);
        assert!(!search.is_single(), "{case}");
        let candidates = search.candidates();
        assert_eq!(candidates.len(), 2, "{case}: {:?}", landings(candidates));
        assert_eq!(candidates[0].landing, FoldLanding::Outer, "{case}");
        let FoldLanding::Against { targets } = &candidates[1].landing else {
            panic!("{case}: {:?}", candidates[1].landing);
        };
        let [at] = targets[..] else {
            panic!("{case}: {targets:?}");
        };
        assert_eq!(
            parent.face_at(at),
            Some(face(&parent, [0.5, 0.1])),
            "{case}: tucked against the strip"
        );

        // The flat parent's orders for the same crease set from 0°.
        let (flat, plain) = top_creased(direction);
        let mut flat_search = FoldPlacementSearch::new(&flat, &plain);
        for _ in 0..64 {
            if flat_search.count().exact {
                break;
            }
            flat_search.advance(&CompletionLimits::default(), 64, 1024);
        }
        let flat_states: Vec<String> = flat_search
            .candidates()
            .iter()
            .map(|c| format!("{:?}", c.state.parts()))
            .collect();
        assert_eq!(flat_states.len(), 2, "{case}: flat paper's orders");

        let top = face(&parent, [0.5, 0.9]);
        for (candidate, flat_state) in candidates.iter().zip(&flat_states) {
            let at_landing = format!("{case} {:?}", candidate.landing);
            assert_eq!(candidate.moving, vec![top], "{at_landing}");
            assert!(
                candidate
                    .folded
                    .report
                    .hinges
                    .iter()
                    .any(|h| h.from == sign * units(90.0) && h.to == sign * units(180.0)),
                "{at_landing}: {:?}",
                candidate.folded.report.hinges
            );
            let again = match &candidate.landing {
                FoldLanding::Outer => folded(FoldParent::Spatial(&parent), &op, "outer again"),
                FoldLanding::Against { targets } => {
                    against(&parent, &op, targets, candidate.completion.as_ref())
                        .unwrap_or_else(|e| panic!("{at_landing}: refused as {}: {e}", e.code()))
                        .unwrap_or_else(|| panic!("{at_landing}: not offered"))
                }
            };
            assert_eq!(parts_of(&again.state), parts_of(&candidate.folded.state));
            let Normalised::Flat { state, rebase } = &candidate.folded.state else {
                panic!("{at_landing}: landed open");
            };
            assert!(rebase.is_none(), "{at_landing}");
            assert_eq!(
                &format!("{:?}", state.parts()),
                flat_state,
                "{at_landing}: flat paper's state"
            );
            let as_3d = SpatialState::make(SpatialParts::from_state(state))
                .unwrap_or_else(|e| panic!("{at_landing}: Edit's gate: {e:?}"));
            realised(&as_3d, &at_landing);
        }

        // Against the base, the face the top is hinged to, no order: the
        // tuck turns the crease back the other way. Picked by hand it lands,
        // the crease going round the other way, from ±90° to ∓180°, the
        // motion swept back by 270°, and lands flat paper's tuck of the
        // same crease set from 0° against the base, bit for bit.
        let base = against(&parent, &op, &[[0.5, 0.5]], None)
            .unwrap_or_else(|e| panic!("{case}: the base refused as {}: {e}", e.code()))
            .unwrap_or_else(|| panic!("{case}: the base lands none"));
        assert!(
            base.report
                .hinges
                .iter()
                .any(|h| h.from == sign * units(90.0) && h.to == -sign * units(180.0)),
            "{case}: {:?}",
            base.report.hinges
        );
        assert_eq!(
            Answer::of(&base.state),
            flat_tuck(&flat, &plain, [0.5, 0.5]),
            "{case}: flat paper's tuck against the base"
        );
        let Normalised::Flat { state, .. } = &base.state else {
            panic!("{case}: the base tuck landed open");
        };
        let as_3d = SpatialState::make(SpatialParts::from_state(state))
            .unwrap_or_else(|e| panic!("{case}: Edit's gate: {e:?}"));
        realised(&as_3d, &format!("{case} against the base"));
        assert!(
            !landings(candidates)
                .iter()
                .any(|l| matches!(l, FoldLanding::Against { targets } if parent.face_at(targets[0]) == Some(face(&parent, [0.5, 0.5])))),
            "{case}: the base is no order"
        );
        // Set a unit short of flat, within Edit's flat snap, the crease
        // lands flat all the same (step 2 snaps it), and has the same two
        // orders, each landing as offered.
        let snapped = crease
            .crease_fold([0.5, 0.9], [0.5, 0.8], sign * (units(180.0) - 1))
            .unwrap_or_else(|e| panic!("{case}: {e}"));
        assert_eq!(snapped.turn.units(), 899_999_999, "{case}");
        let search = searched(&parent, &snapped);
        let snapped_orders = search.candidates();
        assert_eq!(
            landings(snapped_orders),
            landings(candidates),
            "{case}: a unit short of flat"
        );
        for (candidate, flat_state) in snapped_orders.iter().zip(&flat_states) {
            let Normalised::Flat { state, .. } = &candidate.folded.state else {
                panic!("{case}: a unit short of flat landed open");
            };
            assert_eq!(&format!("{:?}", state.parts()), flat_state, "{case}");
        }
        // Set short of flat: one order, and a tuck there is no fold.
        let short = crease
            .crease_fold([0.5, 0.9], [0.5, 0.8], sign * units(150.0))
            .unwrap_or_else(|e| panic!("{case}: {e}"));
        let search = SpatialPlacementSearch::new(&parent, &short);
        assert!(search.is_single(), "{case}");
        let refused = fold_against(&parent, &short, &[at])
            .err()
            .unwrap_or_else(|| panic!("{case}: a tuck short of flat landed"));
        assert_eq!(refused.code(), "tuck_needs_full_turn", "{case}");
    }
}

/// Whether the base (the sheet point [0.5, 0.5]) lies on the front of the
/// top ([0.5, 0.9]) in a flat state: the side of the top's paper it is
/// on, whichever way the state lies.
fn base_on_the_tops_front(state: &State, case: &str) -> bool {
    let (base, top) = (
        support::face(state, [0.5, 0.5]),
        support::face(state, [0.5, 0.9]),
    );
    let above = state
        .above(base, top)
        .unwrap_or_else(|| panic!("{case}: the base and the top do not overlap"));
    let front_up = state
        .front_up(top)
        .unwrap_or_else(|| panic!("{case}: no top"));
    above == front_up
}

/// A fold that stands set to flat lands its movers in a plane whose up can
/// face the other way from the up of the plane its tuck reads its sides in
/// (`PlanePrepared::seeds` turns the placements over then). The base, on
/// the table, turned about the crease the top stands at to lie flat
/// against the top, tucked by hand against the top (the face it is hinged
/// to, so it goes round the other way): with the result's up either side,
/// the base ends on the top's back for a valley and on its front for a
/// mountain, as flat paper's tuck of the same crease set from 0° lands it.
#[test]
fn a_tuck_landing_in_a_plane_facing_the_other_way_lands_on_flat_papers_side() {
    for (letter, direction) in [(Valley, Direction::Valley), (Mountain, Direction::Mountain)] {
        let parent = top_standing(letter, direction);
        let sign = if letter == Valley { 1 } else { -1 };
        let (flat, _) = top_creased(direction);
        let base_moves = all(y_eq(0.8), [0.5, 0.5], direction);
        let theirs = match flat.tuck_fold(
            &TuckFold {
                line: base_moves.line,
                side: base_moves.side,
                direction: base_moves.direction,
                seed: base_moves.seed.clone(),
                target: [0.5, 0.9],
                additional_targets: Vec::new(),
            },
            &TuckChoices::default(),
        ) {
            Ok(TuckOutcome::Landed(folded)) => {
                base_on_the_tops_front(&folded.state, &format!("{letter:?} flat paper"))
            }
            other => panic!("{letter:?}: flat paper's tuck: {other:?}"),
        };
        assert_eq!(
            theirs,
            letter == Mountain,
            "{letter:?}: flat paper's base on the top's front"
        );
        for up in [UpSide::Front, UpSide::Back] {
            let case = format!("{letter:?} up {up:?}");
            let op = FoldParent::Spatial(&parent)
                .crease_fold([0.5, 0.5], [0.5, 0.8], sign * units(180.0))
                .unwrap_or_else(|e| panic!("{case}: {e}"))
                .with_up(up);
            let landed = against(&parent, &op, &[[0.5, 0.9]], None)
                .unwrap_or_else(|e| panic!("{case}: refused as {}: {e}", e.code()))
                .unwrap_or_else(|| panic!("{case}: landed none"));
            let Normalised::Flat { state, .. } = &landed.state else {
                panic!("{case}: landed open");
            };
            assert_eq!(
                base_on_the_tops_front(state, &case),
                theirs,
                "{case}: the base on the top's front"
            );
        }
    }
}

/// A fold that stands set to flat landing in a raised plane, a 3D result
/// (#689's review): the stack raised (the base's top half and the strip's
/// end standing at 90°), then the base's top beyond y = 0.8 raised a
/// further 90° in that plane, and its crease set to 180°, a 90° turn
/// landing the top flat in the raised plane. Its tuck is read on that
/// plane's layers and arrives from the side the top turns in from
/// (`landing_tuck`). Two orders, both moving the top alone: outer, the top
/// on the strip's end, and tucked under the strip's end, on the base; each
/// lands again as offered and is realised. Set to −180°, round the other
/// way, a 270° turn: one order.
#[test]
fn a_crease_standing_in_a_raised_plane_set_to_180_has_its_two_orders_there() {
    let stack = raised_stack();
    let on = [0.5, 0.9];
    let line = plane_line(FoldParent::Spatial(&stack), on, [0.0, 0.8], [1.0, 0.8], on);
    let parent = spatial(
        folded(
            FoldParent::Spatial(&stack),
            &op_in(on, line, Valley, 90.0),
            "the top raised",
        ),
        "the top raised",
    );
    let raised = parent.plane_of()[position(&parent, [0.5, 0.6])];
    assert_ne!(Some(raised), parent.table(), "the stack stands");
    assert_ne!(parent.plane_of()[position(&parent, on)], raised);
    let crease = FoldParent::Spatial(&parent);
    let op = crease
        .crease_fold(on, [0.5, 0.8], units(180.0))
        .unwrap_or_else(|e| panic!("{e}"));
    assert_eq!(op.turn.units(), 900_000_000, "a turn of 90°");
    let search = searched(&parent, &op);
    let candidates = search.candidates();
    assert_eq!(candidates.len(), 2, "{:?}", landings(candidates));
    assert_eq!(candidates[0].landing, FoldLanding::Outer);
    let FoldLanding::Against { targets } = &candidates[1].landing else {
        panic!("{:?}", candidates[1].landing);
    };
    let [at] = targets[..] else {
        panic!("{targets:?}");
    };
    assert_eq!(
        parent.face_at(at),
        Some(face(&parent, [0.5, 0.05])),
        "tucked against the strip's end"
    );
    let top = face(&parent, on);
    let states: Vec<SpatialState> = candidates
        .iter()
        .map(|c| {
            assert_eq!(c.moving, vec![top], "{:?}", c.landing);
            lands_as_offered(&parent, &op, c);
            landed_state(c, &format!("{:?}", c.landing))
        })
        .collect();
    for (state, on_strip) in states.iter().zip([true, false]) {
        let (moved, strip, base) = (
            face(state, [0.5, 0.95]),
            face(state, [0.5, 0.05]),
            face(state, [0.5, 0.6]),
        );
        assert_eq!(state.plane_of()[position(state, [0.5, 0.95])], raised);
        let toward = normal(state, [0.5, 0.6]);
        assert_eq!(
            lies_toward(state, moved, strip, toward),
            on_strip,
            "on the strip's end is {on_strip}"
        );
        assert!(lies_toward(state, moved, base, toward), "on the base");
    }
    let round = crease
        .crease_fold(on, [0.5, 0.8], -units(180.0))
        .unwrap_or_else(|e| panic!("{e}"));
    assert_eq!(round.turn.units(), 2_700_000_000, "a turn of 270°");
    let search = searched(&parent, &round);
    assert_eq!(
        landings(search.candidates()),
        vec![FoldLanding::Outer],
        "round the other way"
    );
}
