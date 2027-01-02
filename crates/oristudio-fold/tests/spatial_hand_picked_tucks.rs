//! A tuck picked by hand on a 3D parent (`implementation-plans/
//! fold-3d-folds.md`, "Tucks and the order chooser"; `fold_against`)
//! against flat paper's own tuck (`State::tuck_fold`), on random states.
//!
//! The plane view's tuck is flat paper's compound tuck run on the plane's
//! layers (`spatial::fold::tuck`), so it completes. What holds, on the flat
//! states of random sequences read in 3D, the base's top folded by a random
//! plain fold at a full turn against every face:
//!
//! - a target flat paper's tuck refuses is refused with flat paper's code
//!   and fixes, in flat paper's order: a near miss anywhere on the plane's
//!   paper first, a target the fold moves before anything else its closure
//!   says, a block that lands nowhere on the target and a target no order
//!   fits both `tuck_infeasible`, offering flat paper's other targets, every
//!   one of which lands;
//! - a target flat paper lands, the plane view lands: its state, bit for bit
//!   but for the root's placement, within 1e-12; where flat paper leaves a
//!   choice of orders, the plane view leaves the same, each pick landing one
//!   of flat paper's states and its stored order landing it again (#705's
//!   closed form had refused 9 of 28 such targets on macOS);
//! - the tuck's preview (`plane_tuck_analysis`) is refused where flat
//!   paper's (`State::analyse_tuck_fold`) is, with its code, and moves what
//!   flat paper's moves, which is what the tuck lands moving.
//!
//! On raised 3D parents, a target no order of the plane fits is
//! `tuck_infeasible` naming the completion's conflict, and one whose only
//! order crosses paper at a folded line (Edit's chord check,
//! `interleaving`) is `tuck_infeasible` naming that conflict, as flat paper
//! says of a tuck no order fits, offering the targets that land. A tuck
//! that leaves flat paper's choice of orders leaves it there too, each pick
//! a 3D state the thick-layer oracle realises (the case kept as its folds,
//! `tests/fixtures/tuck-choice.json`). On that case the order chooser
//! searched in slices finds what it finds searched whole, a budget that
//! cuts it short leaves its count inexact, and a stored order that leaves
//! the choice open is broken as flat paper says it. A tuck whose block
//! hinges on a crease already folded flat, which the plane view's full turn
//! takes on past flat, completes its order first and is refused as flat
//! paper's when none fits (the case kept as its sheet and folds,
//! `tests/fixtures/tuck-past-flat.json`).

#![cfg(feature = "kernel")]

mod payload;
mod spatial_support;
mod support;
mod thick;

use std::collections::BTreeMap;
use std::sync::atomic::{AtomicU64, Ordering};

use oristudio_fold::complete::Deadline;
use oristudio_fold::numerics::MIN_FEATURE;
use oristudio_fold::random::{Op, Rng, Sequence, plain_fold};
use oristudio_fold::spatial::{
    SpatialPlacement, SpatialPlacementSearch, SpatialTuckOutcome, SpatialTuckRefused, fold_against,
    fold_against_stored,
};
use oristudio_fold::witness::{Broken, WitnessOrder};
use oristudio_fold::{
    CompletionLimits, CompoundRefused, Direction, FaceId, Fix, FoldLanding, FoldParent,
    FoldPlacementSearch, FoldRefusal, Isometry, Letter, Normalised, PlainFold, Seed, Sheet, Side,
    SpatialFold, SpatialFolded, SpatialParts, SpatialRefusal, SpatialState, StartSide, State,
    StateParts, TuckChoices, TuckFold, TuckOutcome, TuckSide, Turn, UpSide,
};
use oristudio_geometry::Line;

type Point = [f64; 2];

/// A tuck's answer, compared by kind: landed (with its parts), several
/// orders (the completion's, each landed, in pick order), or refused (with
/// its code and fixes).
#[derive(Debug, Clone, PartialEq)]
enum Answer {
    Landed(Landing),
    Choose(Vec<Landing>),
    Refused { code: String, fixes: Vec<Fix> },
}

/// The most orders of a choice a comparison lands.
const PICKS: usize = 16;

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
        Ok(TuckOutcome::ChooseOrder(choice)) => {
            let (picks, _) = choice.completions().picks(PICKS);
            Answer::Choose(
                picks
                    .iter()
                    .map(|pick| {
                        let folded = choice
                            .pick(pick)
                            .unwrap_or_else(|e| panic!("flat paper's pick {pick:?}: {e}"));
                        Landing::of(folded.state.parts())
                    })
                    .collect(),
            )
        }
        Err(CompoundRefused::Refused(refused)) => Answer::Refused {
            code: refused.refusal.code().to_string(),
            fixes: refused.fixes,
        },
        Err(CompoundRefused::Broken(broken)) => panic!("a new tuck broke: {broken}"),
    }
}

/// The parts of a tuck landed flat, as flat paper's tuck would land them.
fn landed_flat(folded: &SpatialFolded) -> Landing {
    match &folded.state {
        Normalised::Flat { state, .. } => Landing::of(state.parts()),
        Normalised::Spatial(state) => panic!("flat paper's tuck landed 3D: {state:?}"),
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
        Ok(Some(SpatialTuckOutcome::Landed(folded))) => {
            assert_eq!(folded.stored, None, "a unique order stores none");
            Answer::Landed(landed_flat(&folded.folded))
        }
        Ok(Some(SpatialTuckOutcome::ChooseOrder(choice))) => {
            let (picks, _) = choice.completions().picks(PICKS);
            Answer::Choose(
                picks
                    .iter()
                    .map(|pick| {
                        let folded = choice
                            .pick(pick)
                            .unwrap_or_else(|e| panic!("the plane view's pick {pick:?}: {e}"));
                        let stored = folded
                            .stored
                            .as_ref()
                            .unwrap_or_else(|| panic!("a pick stores its order"));
                        // The stored order lands the pick again, as a file's
                        // step replays it.
                        let again = fold_against_stored(read, op, &[at], stored)
                            .unwrap_or_else(|e| panic!("the pick {pick:?} replayed: {e:?}"))
                            .unwrap_or_else(|| panic!("the pick {pick:?} replayed none"));
                        let landing = landed_flat(&folded.folded);
                        landed_flat(&again).assert_same(&landing, "replayed");
                        landing
                    })
                    .collect(),
            )
        }
        Ok(None) => panic!("one target answered none"),
        Err(refused) => Answer::Refused {
            code: refused.code().to_string(),
            fixes: refused.fixes,
        },
    }
}

/// Whether `fold_against` lands the tuck against `at`, one order or a
/// choice of them.
fn lands(read: &SpatialState, op: &SpatialFold, at: Point) -> bool {
    matches!(fold_against(read, op, &[at]), Ok(Some(_)))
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
    /// Both left a choice of the same orders, and the orders landed.
    chosen: usize,
    picks: usize,
    /// Flat paper's tuck landed (or chose among orders) and the plane view
    /// refused as `tuck_infeasible`: what a closed form with no completion
    /// could not match (#705: 9 of 28 on macOS).
    closed_form_short: usize,
    /// Fixes checked to land.
    fixes_landed: usize,
    /// Previews both answered.
    previews: usize,
    /// Landed tucks whose plain fold (the preview before #705's review)
    /// moves another set than the tuck.
    plain_previews_differ: usize,
}

impl Landing {
    /// Whether `other` is this landing, as [`Landing::assert_same`] holds
    /// it.
    fn same(&self, other: &Landing) -> bool {
        self.parts == other.parts
            && self
                .root
                .iter()
                .zip(&other.root)
                .all(|(a, b)| (a - b).abs() <= 1e-12)
    }
}

#[test]
fn on_random_flat_states_read_in_3d_a_target_picked_by_hand_answers_as_flat_papers_tuck() {
    let mut tally = Tally::default();
    each_state(|case, flat, read, plain, op| {
        against_every_face(&mut tally, case, flat, read, plain, op);
    });
    // A near miss on the plane's paper, which the random states rarely
    // reach with a minimum feature of 1e-4.
    let (flat, plain) = near_miss_beside_a_corner();
    let read = SpatialState::make(SpatialParts::from_state(&flat))
        .unwrap_or_else(|e| panic!("read in 3D: {e}"));
    let op =
        SpatialFold::from_plain(&flat, &plain, Turn::FULL).unwrap_or_else(|| panic!("no 3D fold"));
    against_every_face(&mut tally, "a near miss", &flat, &read, &plain, &op);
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
    // The plane view's tuck completes (the plan's checklist item "A plane
    // view's tuck completes"): no target flat paper's tuck lands is refused
    // here. Before it did, the closed form left some short: on macOS 9 of
    // the 28 targets flat paper lands (#705), with 24 refusals offering
    // other targets than flat paper's and 4 of 132 previews moving another
    // set. The counts are not pinned, because the random sequences are
    // drawn through floating-point geometry that rounds differently per
    // platform, so Linux and macOS test different states (#706's CI).
    assert_eq!(tally.closed_form_short, 0, "{tally:?}");
    assert!(tally.landed > 0, "{tally:?}");
    assert!(tally.previews > 0, "{tally:?}");
    assert!(tally.plain_previews_differ <= tally.landed, "{tally:?}");
}

/// Each face's witness as the target of `op`, the plane view's tuck against
/// flat paper's, tallied.
fn against_every_face(
    tally: &mut Tally,
    case: &str,
    flat: &State,
    read: &SpatialState,
    plain: &PlainFold,
    op: &SpatialFold,
) {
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
            (Answer::Choose(a), Answer::Choose(b)) => {
                assert_eq!(a.len(), b.len(), "{case}: flat paper's orders");
                for landing in a {
                    assert!(
                        b.iter().any(|theirs| theirs.same(landing)),
                        "{case}: an order flat paper's choice does not land"
                    );
                }
                tally.chosen += 1;
                tally.picks += a.len();
            }
            (Answer::Refused { code, .. }, Answer::Landed(_) | Answer::Choose(_))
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
                // Flat paper's fixes, a tuck no order fits' other
                // targets among them, in flat paper's order.
                assert_eq!(fixes, f, "{case}: flat paper's fixes for {code}");
                if code == "tuck_infeasible" {
                    for fix in fixes {
                        let Fix::TuckTarget { at: other, .. } = fix else {
                            panic!("{case}: a tuck no order fits offers {fix:?}");
                        };
                        assert!(
                            lands(read, op, *other),
                            "{case}: the fix {fix:?} does not land"
                        );
                        tally.fixes_landed += 1;
                    }
                }
            }
            _ => panic!("{case}: {ours:?} | flat paper: {theirs:?}"),
        }

        // The preview: refused as flat paper's, moving what flat
        // paper's moves, which is what the tuck lands moving.
        let preview = read.plane_tuck_analysis(op, at);
        match (&preview, flat.analyse_tuck_fold(&tuck_of(plain, at))) {
            (Ok(ours), Ok(theirs)) => {
                tally.previews += 1;
                assert_eq!(
                    ours.analysis.moving, theirs.moving,
                    "{case}: flat paper's preview moves"
                );
            }
            (Err(ours), Err(theirs)) => {
                assert_eq!(ours.code(), theirs.refusal.code(), "{case}: preview");
            }
            (ours, theirs) => panic!("{case}: preview {ours:?} | flat paper: {theirs:?}"),
        }
        if let Ok(Some(SpatialTuckOutcome::Landed(made))) = fold_against(read, op, &[at]) {
            let moving = &made.folded.report.fold.analysis.moving;
            if read
                .plane_analysis(op)
                .is_ok_and(|plain| plain.analysis.moving != *moving)
            {
                tally.plain_previews_differ += 1;
            }
            let preview = preview.unwrap_or_else(|e| panic!("{case}: preview {e}"));
            assert_eq!(
                preview.analysis.moving, *moving,
                "{case}: the preview moves what the tuck lands moving"
            );
        }
    }
}

/// The square folded in half, the right half over the left, and a valley
/// across both layers that passes half the minimum feature beside their
/// shared corner (0.5, 1), on the side that moves.
fn near_miss_beside_a_corner() -> (State, PlainFold) {
    let square = State::flat(Sheet::square(), StartSide::Front).unwrap_or_else(|e| panic!("{e}"));
    let half = Line::new([1.0, 0.0], 0.5).unwrap_or_else(|| unreachable!());
    let book = PlainFold::new(half, Side::Positive, Direction::Valley);
    let flat = square.fold(&book).unwrap_or_else(|e| panic!("{e}")).state;
    // Parallel to the line through (0, 0.2) and the corner.
    let length = 0.8_f64.hypot(0.5);
    let n = [0.8 / length, -0.5 / length];
    let c = n[0] * 0.5 + n[1] * 1.0 - 0.5 * MIN_FEATURE;
    let line = Line::new(n, c).unwrap_or_else(|| unreachable!());
    (
        flat,
        PlainFold::new(line, Side::Positive, Direction::Valley),
    )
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

/// A flat state whose tuck leaves a choice of orders, and the tuck
/// (`tests/fixtures/tuck-choice.json`: the digest campaign's draw on macOS,
/// seed 3, sequence 7, its fifth fold, kept as its folds so every platform
/// folds the same state).
struct ChoiceCase {
    flat: State,
    tuck: PlainFold,
    target: Point,
}

fn choice_case() -> ChoiceCase {
    #[derive(serde::Deserialize)]
    struct Case {
        folds: Vec<PlainFold>,
        tuck: PlainFold,
        target: Point,
    }
    let case: Case = fixture("tuck-choice.json");
    ChoiceCase {
        flat: folded(Sheet::square(), &case.folds),
        tuck: case.tuck,
        target: case.target,
    }
}

/// A case kept in `tests/fixtures/`.
fn fixture<T: serde::de::DeserializeOwned>(name: &str) -> T {
    let path = format!("{}/tests/fixtures/{name}", env!("CARGO_MANIFEST_DIR"));
    let text = std::fs::read_to_string(&path).unwrap_or_else(|e| panic!("{path}: {e}"));
    serde_json::from_str(&text).unwrap_or_else(|e| panic!("{path}: {e}"))
}

/// The flat state a case kept as its folds folds: `sheet`, front up, folded
/// by each of `folds` in turn.
fn folded(sheet: Sheet, folds: &[PlainFold]) -> State {
    let mut flat = State::flat(sheet, StartSide::Front).unwrap_or_else(|e| panic!("{e}"));
    for op in folds {
        flat = flat
            .fold(op)
            .unwrap_or_else(|e| panic!("{op:?}: {e}"))
            .state;
    }
    flat
}

/// Where flat paper's tuck leaves a choice of orders, the plane view's
/// offers the same choice (plan, "Tucks and the order chooser"): on the
/// state read in 3D, the same count, each pick landing one of flat paper's
/// states, its stored order landing it again (`fold_against_stored`, as a
/// file's step replays it), and the order chooser offering every one of
/// them, each with the order it stores, landing as offered.
#[test]
fn where_flat_paper_offers_a_choice_of_orders_the_plane_view_offers_the_same() {
    let ChoiceCase { flat, tuck, target } = choice_case();
    let theirs = flat_tuck(&flat, &tuck, target);
    let Answer::Choose(flat_orders) = &theirs else {
        panic!("flat paper: {theirs:?}");
    };
    let Ok(TuckOutcome::ChooseOrder(flat_choice)) =
        flat.tuck_fold(&tuck_of(&tuck, target), &TuckChoices::default())
    else {
        panic!("flat paper does not choose");
    };
    assert!(flat_choice.count().orders >= 2, "{:?}", flat_choice.count());
    let read = SpatialState::make(SpatialParts::from_state(&flat))
        .unwrap_or_else(|e| panic!("read in 3D: {e}"));
    let op =
        SpatialFold::from_plain(&flat, &tuck, Turn::FULL).unwrap_or_else(|| panic!("no 3D fold"));
    let Ok(Some(SpatialTuckOutcome::ChooseOrder(choice))) = fold_against(&read, &op, &[target])
    else {
        panic!("the plane view does not choose");
    };
    assert_eq!(choice.count(), flat_choice.count());
    // Each pick is one of flat paper's orders, and replays (`picked`).
    let Answer::Choose(ours) = picked(&read, &op, target) else {
        panic!("the plane view does not choose");
    };
    assert_eq!(ours.len(), flat_orders.len());
    for landing in &ours {
        assert!(
            flat_orders.iter().any(|theirs| theirs.same(landing)),
            "an order flat paper does not land"
        );
    }
    // The order chooser offers its orders, each landing as offered.
    let offered = offered_at(&read, &op, target);
    for candidate in &offered {
        let stored = candidate
            .completion
            .as_ref()
            .unwrap_or_else(|| panic!("a pick among several orders stores its order"));
        let again = fold_against_stored(&read, &op, &[target], stored)
            .unwrap_or_else(|e| panic!("refused as {e:?}"))
            .unwrap_or_else(|| panic!("landed none"));
        landed_flat(&again).assert_same(&landed_flat(&candidate.folded), "offered");
        assert!(
            ours.iter()
                .any(|ours| ours.same(&landed_flat(&candidate.folded))),
            "the chooser offers an order the tuck does not"
        );
    }
    // Those whose hinges end the way the fold turns (the chooser's rule,
    // `matches_direction` on flat paper), as flat paper's chooser offers
    // them.
    let mut flat_search = FoldPlacementSearch::new(&flat, &tuck);
    for _ in 0..64 {
        if flat_search.count().exact {
            break;
        }
        flat_search.advance(&CompletionLimits::default(), 64, 1024);
    }
    let target_face = flat.face_at(target);
    let flat_offered: Vec<&oristudio_fold::FoldPlacement> = flat_search
        .candidates()
        .iter()
        .filter(|c| {
            matches!(&c.landing, FoldLanding::Against { targets }
                if targets.len() == 1 && flat.face_at(targets[0]) == target_face)
        })
        .collect();
    assert!(!offered.is_empty(), "the chooser offers none of its orders");
    assert_eq!(offered.len(), flat_offered.len(), "flat paper's chooser");
    for candidate in flat_offered {
        let theirs = Landing::of(candidate.state.parts());
        assert!(
            offered
                .iter()
                .any(|ours| landed_flat(&ours.folded).same(&theirs)),
            "an order flat paper's chooser offers"
        );
    }
}

/// On a 3D parent, the same choice: the same flat state with its paper
/// beyond y = 0.8 raised to stand at 90° (a valley and a mountain), the
/// tuck leaving flat paper's count of orders. Each pick lands a 3D state
/// that Edit's gate admitted and the thick-layer oracle realises, and its
/// stored order lands it again; the picks differ; the order chooser offers
/// as many of them at the target as it does on the state read in 3D.
#[test]
fn on_a_3d_parent_a_tuck_that_leaves_a_choice_offers_its_orders() {
    let ChoiceCase { flat, tuck, target } = choice_case();
    let op =
        SpatialFold::from_plain(&flat, &tuck, Turn::FULL).unwrap_or_else(|| panic!("no 3D fold"));
    let Ok(TuckOutcome::ChooseOrder(flat_choice)) =
        flat.tuck_fold(&tuck_of(&tuck, target), &TuckChoices::default())
    else {
        panic!("flat paper does not choose");
    };
    let read = SpatialState::make(SpatialParts::from_state(&flat))
        .unwrap_or_else(|e| panic!("read in 3D: {e}"));
    let offered_on_read = offered_at(&read, &op, target).len();
    assert!(offered_on_read > 0, "the chooser offers none of its orders");
    for letter in [Letter::Valley, Letter::Mountain] {
        let case = format!("beyond y = 0.8 raised, {letter:?}");
        let parent = raised_beyond(&flat, &op, letter);
        let Ok(Some(SpatialTuckOutcome::ChooseOrder(choice))) =
            fold_against(&parent, &op, &[target])
        else {
            panic!("{case}: the tuck does not choose");
        };
        assert_eq!(choice.count(), flat_choice.count(), "{case}");
        let (picks, more) = choice.completions().picks(PICKS);
        assert!(!more, "{case}");
        let mut landed: Vec<String> = Vec::new();
        for pick in &picks {
            let folded = choice
                .pick(pick)
                .unwrap_or_else(|e| panic!("{case}: pick {pick:?}: {e}"));
            let Normalised::Spatial(state) = &folded.folded.state else {
                panic!("{case}: pick {pick:?} landed flat");
            };
            spatial_support::realised(state, &format!("{case}: pick {pick:?}"));
            let stored = folded
                .stored
                .as_ref()
                .unwrap_or_else(|| panic!("{case}: a pick stores its order"));
            let again = fold_against_stored(&parent, &op, &[target], stored)
                .unwrap_or_else(|e| panic!("{case}: replayed: {e:?}"))
                .unwrap_or_else(|| panic!("{case}: replayed none"));
            let Normalised::Spatial(again) = &again.state else {
                panic!("{case}: replayed flat");
            };
            assert_eq!(
                format!("{:?}", again.parts()),
                format!("{:?}", state.parts()),
                "{case}: pick {pick:?} replayed"
            );
            landed.push(format!("{:?}", state.parts()));
        }
        let mut distinct = landed.clone();
        distinct.sort();
        distinct.dedup();
        assert_eq!(distinct.len(), picks.len(), "{case}: the picks differ");
        let offered = offered_at(&parent, &op, target);
        assert_eq!(
            offered.len(),
            offered_on_read,
            "{case}: the chooser's orders at the target"
        );
        // Each one of the choice's picks, stored with its order.
        for candidate in &offered {
            let Normalised::Spatial(state) = &candidate.folded.state else {
                panic!("{case}: the chooser's order landed flat");
            };
            let stored = candidate
                .completion
                .as_ref()
                .unwrap_or_else(|| panic!("{case}: the chooser's order stores none"));
            let again = fold_against_stored(&parent, &op, &[target], stored)
                .unwrap_or_else(|e| panic!("{case}: {e:?}"))
                .unwrap_or_else(|| panic!("{case}: landed none"));
            let Normalised::Spatial(again) = &again.state else {
                panic!("{case}: replayed flat");
            };
            assert_eq!(
                format!("{:?}", again.parts()),
                format!("{:?}", state.parts()),
                "{case}: the chooser's order lands as offered"
            );
            assert!(
                landed.contains(&format!("{:?}", state.parts())),
                "{case}: the chooser's order is a pick"
            );
        }
    }
}

/// `flat` with its paper beyond y = 0.8 raised to stand at 90°, as
/// `letter` on the face `op` folds on: a 3D parent.
fn raised_beyond(flat: &State, op: &SpatialFold, letter: Letter) -> SpatialState {
    let raise = SpatialFold::new(
        op.on,
        Line::new([0.0, 1.0], 0.8).unwrap_or_else(|| panic!("no line")),
        Side::Positive,
        letter,
        Turn::from_units(900_000_000).unwrap_or_else(|| panic!("no turn")),
    );
    let raised = FoldParent::Flat(flat)
        .fold(&raise)
        .unwrap_or_else(|e| panic!("the raise, {letter:?}: {e}"));
    let Normalised::Spatial(parent) = raised.state else {
        panic!("the raise lands flat, {letter:?}");
    };
    parent
}

/// The search advanced with `limits` until its count is exact.
fn run(search: &mut SpatialPlacementSearch, limits: &CompletionLimits, case: &str) {
    for _ in 0..64 {
        if search.count().exact {
            break;
        }
        search.advance(limits, 8);
    }
    assert!(search.count().exact, "{case}: the search did not finish");
}

/// A clock that ticks once a read: a deadline is a number of reads, so a
/// search sliced by it slices alike on every platform.
static TICKS: AtomicU64 = AtomicU64::new(0);

fn tick() -> f64 {
    TICKS.fetch_add(1, Ordering::Relaxed) as f64
}

/// The default limits with a deadline `reads` reads of [`tick`] away.
fn reads_away(reads: u64) -> CompletionLimits {
    CompletionLimits {
        deadline: Some(Deadline {
            now_ms: tick,
            at_ms: (TICKS.load(Ordering::Relaxed) + reads) as f64,
        }),
        ..CompletionLimits::default()
    }
}

/// Every order the search offers, as its landed parts, sorted.
fn offered(search: &SpatialPlacementSearch) -> Vec<String> {
    let mut states: Vec<String> = search
        .candidates()
        .iter()
        .map(|c| match &c.folded.state {
            Normalised::Flat { state, rebase } => format!("{:?} {rebase:?}", state.parts()),
            Normalised::Spatial(state) => format!("{:?}", state.parts()),
        })
        .collect();
    states.sort();
    states
}

/// The order chooser on a 3D parent searched in slices, as the bridge
/// searches it (a deadline a call, at most 150 ms), finds every order it
/// finds searched whole: a target whose slice ran out while its tuck was
/// being completed lands all the same, one target being one 3D fold, run
/// whole (#707's review: such a completion was refused on the clock and
/// its target dropped, the count still exact). A completion that lists one
/// order of a component that has two leaves the count inexact, as flat
/// paper's search leaves it (its retry), even where the order it did not
/// list is no order of this fold, and the same search given the default
/// budget then finishes with every order. On the choice case read in 3D
/// and raised, sliced by a clock that ticks once a read.
///
/// A completion out of nodes is retried the same way, but no case here
/// reaches it: a tuck whose order is unique needs no search node, and this
/// case's two orders are its placements' local reading's, whose budget the
/// shared `land_placed` reports as the strict reading's conflict, on flat
/// paper as on the plane view.
#[test]
fn the_3d_chooser_drops_no_order_to_its_deadline_or_its_budget() {
    let ChoiceCase { flat, tuck, .. } = choice_case();
    let op =
        SpatialFold::from_plain(&flat, &tuck, Turn::FULL).unwrap_or_else(|| panic!("no 3D fold"));
    let read = SpatialState::make(SpatialParts::from_state(&flat))
        .unwrap_or_else(|e| panic!("read in 3D: {e}"));
    let parents = [
        ("read in 3D", read),
        ("raised", raised_beyond(&flat, &op, Letter::Valley)),
    ];
    for (name, parent) in &parents {
        let mut whole = SpatialPlacementSearch::new(parent, &op);
        run(&mut whole, &CompletionLimits::default(), name);
        let all = offered(&whole);
        assert!(
            whole.candidates().iter().any(|c| c.completion.is_some()),
            "{name}: no order of the choice is offered"
        );
        for reads in [2, 3, 5, 8] {
            let case = format!("{name}: {reads} reads a slice");
            let mut sliced = SpatialPlacementSearch::new(parent, &op);
            for _ in 0..2000 {
                if sliced.count().exact {
                    break;
                }
                sliced.advance(&reads_away(reads), 128);
            }
            assert!(sliced.count().exact, "{case}: the search did not finish");
            let found = offered(&sliced);
            assert_eq!(found.len(), all.len(), "{case}: orders found");
            assert!(found == all, "{case}: other orders");
        }
        // A completion that lists one order of a component of two.
        let case = format!("{name}: one order a component");
        let cut = CompletionLimits {
            per_component: 1,
            ..CompletionLimits::default()
        };
        let mut short = SpatialPlacementSearch::new(parent, &op);
        for _ in 0..4 {
            short.advance(&cut, 128);
        }
        let found = offered(&short);
        assert!(
            !short.count().exact,
            "{case}: exact with {} of {} orders",
            found.len(),
            all.len()
        );
        assert!(found.iter().all(|s| all.contains(s)), "{case}");
        run(&mut short, &CompletionLimits::default(), &case);
        assert!(offered(&short) == all, "{case}, then the default budget");
    }
}

/// A stored order that leaves the choice open is broken, as flat paper's
/// replay says: one that stores no pair, on the choice case read in 3D and
/// raised, never lands the first of the orders it leaves (the replay's
/// `Broken::NotUnique`). This case's orders are the placements' local
/// reading's, its strict reading having none, so the step names the strict
/// reading's conflict, on flat paper as on the plane view.
#[test]
fn a_stored_order_that_leaves_the_choice_open_is_broken_as_on_flat_paper() {
    let ChoiceCase { flat, tuck, target } = choice_case();
    let none = WitnessOrder {
        faces: Vec::new(),
        orders: Vec::new(),
    };
    let stored = TuckChoices {
        order: Some(none.clone()),
    };
    let theirs = match flat.tuck_fold(&tuck_of(&tuck, target), &stored) {
        Err(CompoundRefused::Broken(broken)) => broken,
        Ok(_) => panic!("flat paper landed a stored order that leaves a choice"),
        Err(CompoundRefused::Refused(refused)) => panic!("flat paper refused: {refused:?}"),
    };
    assert!(
        matches!(theirs, Broken::Completion { .. }),
        "flat paper: {theirs:?}"
    );
    let op =
        SpatialFold::from_plain(&flat, &tuck, Turn::FULL).unwrap_or_else(|| panic!("no 3D fold"));
    let read = SpatialState::make(SpatialParts::from_state(&flat))
        .unwrap_or_else(|e| panic!("read in 3D: {e}"));
    for (name, parent) in [
        ("read in 3D", read),
        ("raised", raised_beyond(&flat, &op, Letter::Valley)),
    ] {
        match fold_against_stored(&parent, &op, &[target], &none) {
            // The raise splits faces, so its ids are its own.
            Err(SpatialTuckRefused::Broken(ours)) if name == "raised" => assert!(
                matches!(ours, Broken::Completion { .. }),
                "{name}: {ours:?}"
            ),
            Err(SpatialTuckRefused::Broken(ours)) => assert_eq!(ours, theirs, "{name}"),
            Ok(landed) => panic!("{name}: landed {landed:?}"),
            Err(SpatialTuckRefused::Refused(refused)) => panic!("{name}: refused {refused:?}"),
        }
    }
}

/// The order chooser's tucked orders against the face at the sheet point
/// `target`, the search run to the end.
fn offered_at(parent: &SpatialState, op: &SpatialFold, target: Point) -> Vec<SpatialPlacement> {
    let mut search = SpatialPlacementSearch::new(parent, op);
    run(&mut search, &CompletionLimits::default(), "offered");
    let face = parent.face_at(target);
    assert!(face.is_some(), "no face at {target:?}");
    search
        .candidates()
        .iter()
        .filter(|c| {
            matches!(&c.landing, FoldLanding::Against { targets }
                if targets.len() == 1 && parent.face_at(targets[0]) == face)
        })
        .cloned()
        .collect()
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
/// the raised flap: no order of the table plane fits it, as the completion
/// finds (flat paper's tuck, searching every order): `tuck_infeasible`
/// under that face, naming the faces the completion's conflict traces to,
/// offering the face the corner does land against; that fix lands. (Before
/// the plane view's tuck completed, its one closed-form order broke the
/// plane's order, `plane_order`, and it named that conflict's faces.)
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
        &[16, 20, 23].map(FaceId).to_vec(),
        "the faces of the completion's conflict"
    );
    let [Fix::TuckTarget { face, at: fixed }] = refused.fixes[..] else {
        panic!("{refused:?}");
    };
    assert_eq!(face, FaceId(20));
    let landed = fold_against(&parent, &op, &[fixed])
        .unwrap_or_else(|e| panic!("the fix refused: {e}"))
        .and_then(SpatialTuckOutcome::landed)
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

/// A flat state whose tuck's moving block hinges on a crease already folded
/// flat, and the tuck with two of its targets
/// (`tests/fixtures/tuck-past-flat.json`: the digest campaign's draw on
/// macOS, seed 2, sequence 16, its step 3 on a heptagon, kept as its sheet
/// and folds so every platform folds the same state).
struct PastFlatCase {
    flat: State,
    tuck: PlainFold,
    targets: Vec<Point>,
}

fn past_flat_case() -> PastFlatCase {
    #[derive(serde::Deserialize)]
    struct Case {
        sheet: Vec<Point>,
        folds: Vec<PlainFold>,
        tuck: PlainFold,
        targets: Vec<Point>,
    }
    let case: Case = fixture("tuck-past-flat.json");
    let sheet = Sheet::polygon(case.sheet).unwrap_or_else(|e| panic!("{e}"));
    PastFlatCase {
        flat: folded(sheet, &case.folds),
        tuck: case.tuck,
        targets: case.targets,
    }
}

/// Whether `moving` hinges on a crease folded flat that lies on `line`: a
/// crease between a face that moves and one that stays.
fn hinges_on_a_folded_crease(flat: &State, line: Line, moving: &[FaceId]) -> bool {
    let on_line = |v| {
        flat.vertex_image(v)
            .is_some_and(|[x, y]| (line.n[0] * x + line.n[1] * y - line.d).abs() < 1e-9)
    };
    flat.creases().iter().any(|crease| {
        let [a, b] = crease.vertices;
        if !crease.kind.is_folded() || !on_line(a) || !on_line(b) {
            return false;
        }
        let sides: Vec<bool> = flat
            .faces()
            .iter()
            .filter(|face| {
                let n = face.ring.len();
                (0..n).any(|i| {
                    let (p, q) = (face.ring[i], face.ring[(i + 1) % n]);
                    (p, q) == (a, b) || (p, q) == (b, a)
                })
            })
            .map(|face| moving.contains(&face.id))
            .collect();
        sides.len() == 2 && sides[0] != sides[1]
    })
}

/// A tuck whose moving block hinges on a crease already folded flat: flat
/// paper's tuck unfolds that crease (its toggle), completes the block's
/// order and finds that none fits, `tuck_infeasible` naming the conflict's
/// faces, with no other target to offer. The plane view's full turn takes
/// the crease on past flat; it completes the order first, as flat paper
/// does, and answers the same. (It had refused `folds_past_flat` before
/// trying any order.)
#[test]
fn a_tuck_hinged_on_a_crease_folded_flat_answers_as_flat_paper() {
    let PastFlatCase {
        flat,
        tuck,
        targets,
    } = past_flat_case();
    let read = SpatialState::make(SpatialParts::from_state(&flat))
        .unwrap_or_else(|e| panic!("read in 3D: {e}"));
    let op =
        SpatialFold::from_plain(&flat, &tuck, Turn::FULL).unwrap_or_else(|| panic!("no 3D fold"));
    for at in targets {
        let analysis = flat
            .analyse_tuck_fold(&tuck_of(&tuck, at))
            .unwrap_or_else(|e| panic!("{at:?}: flat paper's preview: {e}"));
        assert!(
            hinges_on_a_folded_crease(&flat, analysis.line, &analysis.moving),
            "{at:?}: the block moving {:?}",
            analysis.moving
        );
        let theirs = match flat.tuck_fold(&tuck_of(&tuck, at), &TuckChoices::default()) {
            Err(CompoundRefused::Refused(refused)) => refused,
            other => panic!("{at:?}: flat paper: {other:?}"),
        };
        let FoldRefusal::TuckInfeasible { faces, .. } = &theirs.refusal else {
            panic!("{at:?}: flat paper: {theirs:?}");
        };
        assert!(!faces.is_empty(), "{at:?}: the conflict's faces");
        let ours = fold_against(&read, &op, &[at])
            .err()
            .unwrap_or_else(|| panic!("{at:?}: the tuck landed"));
        assert_eq!(
            ours.refusal,
            SpatialRefusal::Flat(theirs.refusal.clone()),
            "{at:?}"
        );
        assert_eq!(ours.fixes, theirs.fixes, "{at:?}: flat paper's fixes");
    }
}
