//! The layers a Collapse leaves alone (`Collapsing::kept_orders`), on strips
//! folded across and a book.
//!
//! What holds:
//!
//! - what moves no layer has one order, the parent's, whichever that is;
//! - layers that turn over together keep the sides they were on;
//! - layers that meet anew, or slide along one another, are left to choose,
//!   and the others stay as they were;
//! - a crease folded the other way lets what it joined pass, and no more;
//! - layers that cannot stay as they were have no order here.

use Letter::{Mountain, Valley};
use oristudio_fold::{
    CollapseCrease, CollapseHold, CollapseNamed, CollapseNewCrease, CollapseNewMark, CollapseTo,
    Collapsing, CompletionLimits, Completions, CreasePatternInput, ImportKind, ImportSegment,
    ImportSpace, ImportTarget, ImportedPattern, Letter, StartSide, State,
};

type Point = [f64; 2];

fn limits() -> CompletionLimits {
    CompletionLimits::default()
}

/// The unit square folded along `folds`, in every order its letters allow.
fn folded(folds: &[(Point, Point, Letter)]) -> Vec<State> {
    let corners: [Point; 4] = [[0.0, 0.0], [1.0, 0.0], [1.0, 1.0], [0.0, 1.0]];
    let border = (0..4).map(|i| (corners[i], corners[(i + 1) % 4], ImportKind::Border));
    let creases = folds.iter().map(|&(from, to, letter)| match letter {
        Mountain => (from, to, ImportKind::Mountain),
        Valley => (from, to, ImportKind::Valley),
    });
    let input = CreasePatternInput {
        space: ImportSpace::Sheet,
        segments: border
            .chain(creases)
            .map(|(from, to, kind)| ImportSegment { from, to, kind })
            .collect(),
    };
    let start = StartSide::Front;
    let pattern = ImportedPattern::new(&input, ImportTarget::Empty { start })
        .unwrap_or_else(|e| panic!("{} {e}", e.code()));
    let completions = pattern
        .complete(&limits())
        .unwrap_or_else(|e| panic!("{} {e}", e.code()));
    states(&pattern, &completions)
}

/// Folded along each `x`, bottom to top.
fn strips(folds: &[(f64, Letter)]) -> Vec<State> {
    let folds: Vec<_> = folds
        .iter()
        .map(|&(x, l)| ([x, 0.0], [x, 1.0], l))
        .collect();
    folded(&folds)
}

fn states(pattern: &ImportedPattern, completions: &Completions) -> Vec<State> {
    let (choices, more) = completions.picks(100);
    assert!(!more);
    choices
        .iter()
        .map(|choice| {
            let order = completions
                .order(choice)
                .unwrap_or_else(|| panic!("{choice:?} names no order"));
            pattern
                .state(order)
                .unwrap_or_else(|e| panic!("{} {e}", e.code()))
        })
        .collect()
}

/// The Collapse after `parent`: how many orders it has, and those that keep
/// the parent's layers.
fn collapsed(parent: &State, named: &CollapseNamed) -> (u64, Vec<State>) {
    let collapsing = Collapsing::holding(parent, named, CollapseHold::MostPaper)
        .unwrap_or_else(|e| panic!("collapse refused: {e}"));
    let pattern = collapsing
        .flat()
        .unwrap_or_else(|| panic!("the collapse lands in 3D"));
    let every = pattern
        .complete(&limits())
        .unwrap_or_else(|e| panic!("{} {e}", e.code()));
    let kept = collapsing.kept_orders(parent, &limits());
    let kept = kept.map(|kept| states(pattern, &kept));
    (every.count().orders, kept.unwrap_or_default())
}

/// Whether the paper at `f` lies on the front side of the paper at `g`: as
/// FOLD's `faceOrders` says it, so whichever way up the model is.
fn on_front(state: &State, f: Point, g: Point) -> bool {
    let face = |p: Point| {
        state
            .face_at(p)
            .unwrap_or_else(|| panic!("no face holds {p:?}"))
    };
    let above = state
        .order()
        .above(face(f), face(g))
        .unwrap_or_else(|| panic!("{f:?} and {g:?} do not lie on one another"));
    Some(above) == state.front_up(face(g))
}

/// Two flaps folded in over the middle, each over the other's end: either
/// may be on top.
const FLAPS: [(f64, Letter); 2] = [(0.375, Valley), (0.75, Valley)];
const LEFT: Point = [0.1, 0.3];
const RIGHT: Point = [0.9, 0.3];

/// A flap beside a pleat: on it, or tucked in.
const FLAP_AND_PLEAT: [(f64, Letter); 3] = [(0.1, Valley), (0.25, Valley), (0.35, Mountain)];
const FLAP: Point = [0.05, 0.5];
const PLEAT: Point = [0.3, 0.5];

fn new_fold(a: Point, b: Point, to: Letter) -> CollapseNewCrease {
    CollapseNewCrease {
        a,
        b,
        to,
        angle: None,
    }
}

/// A new fold along `x`, bottom to top.
fn new_strip(x: f64, to: Letter) -> CollapseNewCrease {
    new_fold([x, 0.0], [x, 1.0], to)
}

/// The fold along `x`, bottom to top, changed.
fn strip(x: f64, to: CollapseTo) -> CollapseCrease {
    CollapseCrease {
        a: [x, 0.0],
        b: [x, 1.0],
        to,
        angle: None,
    }
}

fn folding(new_creases: Vec<CollapseNewCrease>) -> CollapseNamed {
    CollapseNamed {
        new_creases,
        ..CollapseNamed::default()
    }
}

#[test]
fn what_moves_no_layer_has_one_order() {
    let named = CollapseNamed {
        new_marks: vec![CollapseNewMark {
            a: [0.5, 0.0],
            b: [0.5, 1.0],
            letter: Valley,
        }],
        ..CollapseNamed::default()
    };
    let parents = strips(&FLAPS);
    assert_eq!(parents.len(), 2);
    assert_ne!(
        on_front(&parents[0], LEFT, RIGHT),
        on_front(&parents[1], LEFT, RIGHT)
    );
    for parent in &parents {
        let (orders, kept) = collapsed(parent, &named);
        assert_eq!((orders, kept.len()), (2, 1));
        assert_eq!(kept[0].order(), parent.order());
    }
}

#[test]
fn layers_that_turn_over_together_keep_their_sides() {
    // The whole stack folded in half: a valley where the paper shows its
    // front, a mountain on the flaps, which show their backs. One flap goes
    // round the other, or lies beside it.
    let named = folding(vec![
        new_fold([0.0, 0.5], [0.375, 0.5], Mountain),
        new_fold([0.375, 0.5], [0.75, 0.5], Valley),
        new_fold([0.75, 0.5], [1.0, 0.5], Mountain),
    ]);
    for parent in &strips(&FLAPS) {
        let (orders, kept) = collapsed(parent, &named);
        assert_eq!((orders, kept.len()), (4, 1));
        for y in [0.3, 0.8] {
            let [left, right] = [[LEFT[0], y], [RIGHT[0], y]];
            assert_eq!(
                on_front(&kept[0], left, right),
                on_front(parent, left, right)
            );
        }
    }
}

#[test]
fn layers_that_meet_anew_are_left_to_choose() {
    let one = strips(&FLAPS[..1]).remove(0);
    let (orders, kept) = collapsed(&one, &folding(vec![new_strip(0.75, Valley)]));
    assert_eq!((orders, kept.len()), (2, 2));

    // The flap and the pleat again, at the other end.
    let named = folding(vec![
        new_strip(0.65, Mountain),
        new_strip(0.75, Valley),
        new_strip(0.9, Valley),
    ]);
    let parents = strips(&FLAP_AND_PLEAT);
    assert_eq!(parents.len(), 2);
    for parent in &parents {
        let (orders, kept) = collapsed(parent, &named);
        assert_eq!((orders, kept.len()), (4, 2));
        for state in &kept {
            assert_eq!(on_front(state, FLAP, PLEAT), on_front(parent, FLAP, PLEAT));
        }
    }
}

#[test]
fn layers_that_slide_are_left_to_choose() {
    // The right flap folded a little further out: still over the left one's end.
    let named = CollapseNamed {
        creases: vec![strip(0.75, CollapseTo::Open)],
        ..folding(vec![new_strip(0.8, Valley)])
    };
    for parent in &strips(&FLAPS) {
        let (orders, kept) = collapsed(parent, &named);
        assert_eq!((orders, kept.len()), (2, 2));
    }
}

#[test]
fn a_fold_turned_round_lets_what_it_joined_pass() {
    // The flap at the far end goes behind; the others stay as they were.
    let folds = [&FLAP_AND_PLEAT[..], &[(0.9, Valley)]].concat();
    let named = CollapseNamed::existing(&[strip(0.9, CollapseTo::Mountain)]);
    let parents = strips(&folds);
    assert_eq!(parents.len(), 2);
    for parent in &parents {
        let (orders, kept) = collapsed(parent, &named);
        assert_eq!((orders, kept.len()), (2, 1));
        assert_eq!(
            on_front(&kept[0], FLAP, PLEAT),
            on_front(parent, FLAP, PLEAT)
        );
        let [far, middle] = [[0.95, 0.5], [0.85, 0.5]];
        assert_ne!(
            on_front(&kept[0], far, middle),
            on_front(parent, far, middle)
        );
    }
}

#[test]
fn a_corner_folded_inside_a_book_turns_its_spine_round() {
    let tip: Point = [0.5, 0.75];
    let book = folded(&[([0.5, 0.0], [0.5, 1.0], Valley)]).remove(0);
    let named = CollapseNamed {
        creases: vec![CollapseCrease {
            a: tip,
            b: [0.5, 1.0],
            to: CollapseTo::Mountain,
            angle: None,
        }],
        ..folding(vec![
            new_fold(tip, [0.25, 1.0], Valley),
            new_fold(tip, [0.75, 1.0], Valley),
        ])
    };
    let (orders, kept) = collapsed(&book, &named);
    assert_eq!((orders, kept.len()), (1, 1));
}

#[test]
fn layers_that_cannot_stay_as_they_were_have_no_order() {
    // A corner of a book crimped: its two creases swapped, it crimps the
    // other way, and the paper either side of it, still joined, has to pass.
    let tip: Point = [0.5, 0.5];
    let crimp = |first: Letter, second: Letter| {
        [
            (tip, [0.0, 0.5], first),
            (tip, [0.0, 1.0], second),
            (tip, [0.5, 1.0], Valley),
            (tip, [1.0, 0.0], Valley),
        ]
    };
    let parent = folded(&crimp(Valley, Mountain)).remove(0);
    let swapped = |b: Point, to: CollapseTo| CollapseCrease {
        a: tip,
        b,
        to,
        angle: None,
    };
    let named = CollapseNamed::existing(&[
        swapped([0.0, 0.5], CollapseTo::Mountain),
        swapped([0.0, 1.0], CollapseTo::Valley),
    ]);
    let (orders, kept) = collapsed(&parent, &named);
    assert_eq!((orders, kept.len()), (1, 0));
}
