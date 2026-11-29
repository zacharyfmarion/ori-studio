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
//! - a stored tucked landing the search would not offer lands none: more
//!   than one target; a target it does not list, though its tuck lands; the
//!   face the fold folds, whose tuck lands the other letter's state; a tuck
//!   short of a full turn, or one carrying paper off the plane, is refused
//!   with its own code;
//! - pinned, a gap the plan records: where a precrease splits the target's
//!   layer under the block, flat paper offers the tuck and a plane view does
//!   not (the module docs of `spatial/fold/placements.rs`).

#![cfg(feature = "kernel")]

mod payload;
mod spatial_support;
mod support;
mod thick;

use oristudio_fold::spatial::{SpatialPlacement, SpatialPlacementSearch, fold_against};
use oristudio_fold::{
    CompletionLimits, Direction, FoldLanding, FoldParent, FoldPlacementSearch, Normalised,
    Placement, Side, SpatialFold, SpatialParts, SpatialState, State, Turn,
};
use spatial_support::*;
use support::{Point, all, fold, y_eq};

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
        FoldLanding::Against { targets } => fold_against(parent, op, targets)
            .unwrap_or_else(|e| panic!("refused as {}: {e}", e.code()))
            .unwrap_or_else(|| panic!("{targets:?}: not offered")),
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
    let tucked = fold_against(&parent, &plain, &[strip])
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
    // Its tuck is refused with its own code.
    let refused = fold_against(&standing, &carrying, &[[0.25, 0.5]])
        .err()
        .unwrap_or_else(|| panic!("a carried tuck landed"));
    assert_eq!(refused.code(), "tuck_needs_flat_landing");
}

/// A tucked landing the search would not offer lands none, and a tuck short
/// of a full turn is no fold.
#[test]
fn a_tucked_landing_the_search_would_not_offer_lands_none() {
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
    // of the face it folds: that face is the selection's, so it is no
    // target the search lists, and the tuck lands the mountain fold's state
    // (`spatial_fold.rs`), no order of the valley. Either rule alone turns
    // it away; the corner case below has the listing rule alone.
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
        "the tuck itself lands",
    );
    assert!(matches!(
        fold_against(&standing, &valley, &[[0.5, 0.5]]),
        Ok(None)
    ));
    // Its search offers the outer landing alone.
    let search = searched(&standing, &valley);
    assert_eq!(landings(search.candidates()), vec![FoldLanding::Outer]);
}

/// The top-right corner, folded over beside the raised flap, lands on the
/// base alone: the strip, which it does not reach, is no target. Tucked
/// under the strip it lands, forward, moving the corner alone, but that is
/// no order the search offers, so a stored one lands none.
#[test]
fn a_tuck_against_paper_the_fold_does_not_reach_lands_none() {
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
        "the tuck itself lands",
    );
    assert_eq!(
        tucked.report.fold.analysis.moving,
        vec![face(&parent, on)],
        "the tuck moves the corner alone"
    );
    assert!(matches!(fold_against(&parent, &op, &[strip]), Ok(None)));
}

/// Pinned, a gap the plan records (the module docs of
/// `spatial/fold/placements.rs`): the strip up and every layer precreased
/// at y = 0.65, so the strip under the landed top is two faces of one flat
/// layer. Flat paper offers the tuck against that layer; read on a plane
/// view, the same layers and the same layers beside a raised flap offer the
/// outer landing alone, because the tuck there puts the target face alone
/// over the block and its layer's other face ends under it (`plane_order`).
/// When the plane view reads a target as its whole flat layer, this test
/// changes.
#[test]
fn a_target_layer_a_precrease_splits_under_the_block_has_no_tuck_on_a_plane_view() {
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

    // The same layers read as a 3D state: one order.
    let read = SpatialState::make(SpatialParts::from_state(&flat))
        .unwrap_or_else(|e| panic!("read as 3D: {e:?}"));
    let op = SpatialFold::new([0.5, 0.95], plain.line, plain.side, Valley, Turn::FULL);
    assert_eq!(
        landings(searched(&read, &op).candidates()),
        vec![FoldLanding::Outer]
    );
    // Beside a raised flap: one order, and the tuck itself is refused.
    let parent = bottom_raised(&flat);
    let op = top_folded_down(&parent);
    let search = searched(&parent, &op);
    assert_eq!(landings(search.candidates()), vec![FoldLanding::Outer]);
    lands_as_offered(&parent, &op, &search.candidates()[0]);
    let tuck = refused(
        FoldParent::Spatial(&parent),
        &op.clone().with_placement(Placement::Under { at: target }),
        "the tuck against the split layer",
    );
    assert_eq!(tuck.code(), "plane_order");
}
