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
//! - a crease standing at 90° set to 180° lands flat in the plane its hinge
//!   holds still, short of a full turn, and has the orders a flat parent
//!   offers the same crease set from 0°, outer and tucked between the strip
//!   and the base, each landing the flat parent's state bit for bit, a
//!   valley and a mountain alike; set part way it has one order;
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
            FoldLanding::Against { targets } => fold_against(&read, &op, targets)
                .unwrap_or_else(|e| panic!("refused as {}: {e}", e.code()))
                .unwrap_or_else(|| panic!("{targets:?}: not offered")),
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
                FoldLanding::Against { targets } => fold_against(&parent, &op, targets)
                    .unwrap_or_else(|e| panic!("{at_landing}: refused as {}: {e}", e.code()))
                    .unwrap_or_else(|| panic!("{at_landing}: not offered")),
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
        // tuck turns the crease back the other way.
        let base = fold_against(&parent, &op, &[[0.5, 0.5]]);
        assert!(
            !matches!(base, Ok(Some(_))),
            "{case}: the base offered: {:?}",
            base.map(|landed| landed.map(|l| l.report.hinges))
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
