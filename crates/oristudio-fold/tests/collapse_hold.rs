//! What a Collapse holds still (`implementation-plans/fold-collapse-hold-still.md`):
//! on squares precreased flat along a few lines, and on one folded in half.
//!
//! What holds:
//!
//! - with no point the parent's root continues, as every step saved before;
//! - a point holds the paper under it where the parent has it, after a
//!   folded step too, and on a crease of the parent;
//! - by default the piece with the most paper holds still; equal pieces
//!   choose the root's, then the one lowest on the display, then the one
//!   furthest left;
//! - the point a step stores replays to the same state;
//! - a precrease put in through the point (Fold Insert) holds the same paper.

mod support;

use oristudio_fold::{
    CollapseCrease, CollapseHold, CollapseNamed, CollapseTo, Collapsing, CompletionLimits,
    CreasePatternInput, Direction, ImportKind, ImportSegment, ImportSpace, ImportTarget,
    ImportedPattern, Letter, Sheet, StartSide, State, WitnessOrder, collapse,
};
use support::{Point, all, fold, x_eq};

fn limits() -> CompletionLimits {
    CompletionLimits::default()
}

/// The square, flat, precreased along `lines` (each remembering its letter):
/// the import of its pattern, its first order. Its root is the face under
/// the sheet's middle.
fn precreased(lines: &[(Point, Point)]) -> State {
    let corners: [Point; 4] = [[0.0, 0.0], [1.0, 0.0], [1.0, 1.0], [0.0, 1.0]];
    let mut segments: Vec<ImportSegment> = (0..4)
        .map(|i| ImportSegment {
            from: corners[i],
            to: corners[(i + 1) % 4],
            kind: ImportKind::Border,
        })
        .collect();
    segments.extend(lines.iter().map(|&(from, to)| ImportSegment {
        from,
        to,
        kind: ImportKind::Unassigned {
            hint: Some(Letter::Valley),
        },
    }));
    let input = CreasePatternInput {
        space: ImportSpace::Sheet,
        segments,
    };
    let pattern = ImportedPattern::new(
        &input,
        ImportTarget::Empty {
            start: StartSide::Front,
        },
    )
    .unwrap_or_else(|e| panic!("{} {e}", e.code()));
    first_state(&pattern)
}

fn first_state(pattern: &ImportedPattern) -> State {
    let completions = pattern
        .complete(&limits())
        .unwrap_or_else(|e| panic!("{} {e}", e.code()));
    let order = completions
        .order(&vec![0; completions.components().len()])
        .unwrap_or_default();
    pattern
        .state(order)
        .unwrap_or_else(|e| panic!("{} {e}", e.code()))
}

/// Precreases along x = 0.4 and x = 0.6: three strips, the middle one the root.
const PLEAT_LINES: [(Point, Point); 2] = [([0.4, 0.0], [0.4, 1.0]), ([0.6, 0.0], [0.6, 1.0])];

/// A pleat of the strips: a valley along x = 0.4 and a mountain along x = 0.6.
fn pleat() -> CollapseNamed {
    CollapseNamed::existing(&[
        CollapseCrease {
            a: [0.4, 0.0],
            b: [0.4, 1.0],
            to: CollapseTo::Valley,
            angle: None,
        },
        CollapseCrease {
            a: [0.6, 0.0],
            b: [0.6, 1.0],
            to: CollapseTo::Mountain,
            angle: None,
        },
    ])
}

/// The collapse holding `hold`, at its first order.
fn landed(parent: &State, named: &CollapseNamed, hold: CollapseHold) -> (Collapsing, State) {
    let collapsing = Collapsing::holding(parent, named, hold)
        .unwrap_or_else(|e| panic!("collapse refused: {e}"));
    let state = first_state(flat(&collapsing));
    (collapsing, state)
}

/// The flat import a Collapse is.
fn flat(collapsing: &Collapsing) -> &ImportedPattern {
    collapsing
        .flat()
        .unwrap_or_else(|| panic!("the collapse lands in 3D"))
}

fn image(state: &State, p: Point) -> Point {
    state
        .image_of(p)
        .unwrap_or_else(|| panic!("no face holds {p:?}"))
}

fn near(p: Point, q: Point) -> bool {
    (p[0] - q[0]).abs() < 1e-9 && (p[1] - q[1]).abs() < 1e-9
}

/// Whether each point's paper is where `parent` has it.
fn stays(parent: &State, state: &State, points: &[Point]) -> bool {
    points
        .iter()
        .all(|&p| near(image(state, p), image(parent, p)))
}

const LEFT: [Point; 2] = [[0.1, 0.2], [0.3, 0.8]];
const MIDDLE: [Point; 2] = [[0.45, 0.2], [0.55, 0.8]];
const RIGHT: [Point; 2] = [[0.7, 0.3], [0.9, 0.9]];

#[test]
fn with_no_point_the_parents_root_continues() {
    let parent = precreased(&PLEAT_LINES);
    let (collapsing, state) = landed(&parent, &pleat(), CollapseHold::Root);
    assert_eq!(collapsing.held(), None);
    // The root is the middle strip, under the sheet's middle.
    assert!(stays(&parent, &state, &MIDDLE));
    assert!(!stays(&parent, &state, &LEFT));
    assert!(!stays(&parent, &state, &RIGHT));
    // As every step saved before: the same state as `Collapsing::new`.
    let old = first_state(flat(
        &Collapsing::new(&parent, &pleat()).unwrap_or_else(|e| panic!("{e}")),
    ));
    assert_eq!(old.order(), state.order());
    assert!(stays(&old, &state, &[LEFT[0], MIDDLE[0], RIGHT[0]]));
}

#[test]
fn a_point_holds_the_paper_under_it() {
    let parent = precreased(&PLEAT_LINES);
    let (collapsing, state) = landed(&parent, &pleat(), CollapseHold::At([0.8, 0.3]));
    assert_eq!(collapsing.held(), Some([0.8, 0.3]));
    assert!(stays(&parent, &state, &RIGHT));
    assert!(!stays(&parent, &state, &MIDDLE));
}

#[test]
fn by_default_the_most_paper_holds_still() {
    let parent = precreased(&PLEAT_LINES);
    let (collapsing, state) = landed(&parent, &pleat(), CollapseHold::MostPaper);
    // The outer strips tie, each twice the root's: the one furthest left holds.
    let held = collapsing.held().expect("a point");
    assert!(near(held, [0.2, 0.5]), "{held:?}");
    assert!(stays(&parent, &state, &LEFT));
    assert!(!stays(&parent, &state, &MIDDLE));
    // The pieces the pin lights: three strips, the left held, the middle the root's.
    let pieces = collapsing.pieces(&parent).expect("pieces");
    assert_eq!(pieces.pieces.len(), 3);
    assert!(pieces.pieces[pieces.held].iter().all(|p| p[0] < 0.4));
    assert!(
        pieces.pieces[pieces.root]
            .iter()
            .all(|p| p[0] > 0.4 && p[0] < 0.6)
    );
}

#[test]
fn equal_pieces_hold_the_lowest_on_the_display() {
    let lines = [([0.0, 0.4], [1.0, 0.4]), ([0.0, 0.6], [1.0, 0.6])];
    let parent = precreased(&lines);
    let named = CollapseNamed::existing(&[
        CollapseCrease {
            a: [0.0, 0.4],
            b: [1.0, 0.4],
            to: CollapseTo::Valley,
            angle: None,
        },
        CollapseCrease {
            a: [0.0, 0.6],
            b: [1.0, 0.6],
            to: CollapseTo::Mountain,
            angle: None,
        },
    ]);
    let (collapsing, state) = landed(&parent, &named, CollapseHold::MostPaper);
    let held = collapsing.held().expect("a point");
    assert!(near(held, [0.5, 0.2]), "{held:?}");
    assert!(stays(&parent, &state, &[[0.2, 0.1], [0.8, 0.3]]));
}

#[test]
fn equal_pieces_hold_the_roots() {
    // Folded in half along x = ½: the halves tie, and the root is one of them.
    let parent = precreased(&[([0.5, 0.0], [0.5, 1.0])]);
    let named = CollapseNamed::existing(&[CollapseCrease {
        a: [0.5, 0.0],
        b: [0.5, 1.0],
        to: CollapseTo::Valley,
        angle: None,
    }]);
    let (_, by_root) = landed(&parent, &named, CollapseHold::Root);
    let (collapsing, state) = landed(&parent, &named, CollapseHold::MostPaper);
    assert!(collapsing.held().is_some());
    let pieces = collapsing.pieces(&parent).expect("pieces");
    assert_eq!(pieces.held, pieces.root);
    assert!(stays(&by_root, &state, &[[0.2, 0.5], [0.8, 0.5]]));
}

#[test]
fn a_point_holds_its_paper_where_a_folded_parent_has_it() {
    // Folded in half like a book, the right half over the left; then opened.
    let square = State::flat(Sheet::square(), StartSide::Front).unwrap_or_else(|e| panic!("{e}"));
    let parent = fold(&square, &all(x_eq(0.5), [0.9, 0.5], Direction::Valley)).state;
    let named = CollapseNamed::existing(&[CollapseCrease {
        a: [0.5, 0.0],
        b: [0.5, 1.0],
        to: CollapseTo::Open,
        angle: None,
    }]);
    let right = [[0.75, 0.5], [0.9, 0.2]];
    let left = [[0.25, 0.5], [0.1, 0.9]];
    let (_, state) = landed(&parent, &named, CollapseHold::At([0.75, 0.5]));
    // The right half stays on top of where the left half lies…
    assert!(stays(&parent, &state, &right));
    assert!(near(image(&state, [0.75, 0.5]), [0.25, 0.5]));
    // …and the left half opens out past it.
    assert!(near(image(&state, [0.25, 0.5]), [0.75, 0.5]));
    let (_, state) = landed(&parent, &named, CollapseHold::At([0.25, 0.5]));
    assert!(stays(&parent, &state, &left));
}

#[test]
fn a_point_on_a_crease_of_the_parent_holds_the_paper_beside_it() {
    // A flat precrease through the point, across the left strip.
    let mut lines = PLEAT_LINES.to_vec();
    lines.push(([0.0, 0.5], [0.4, 0.5]));
    let parent = precreased(&lines);
    let (collapsing, state) = landed(&parent, &pleat(), CollapseHold::At([0.2, 0.5]));
    assert_eq!(collapsing.held(), Some([0.2, 0.5]));
    assert!(stays(&parent, &state, &LEFT));
    assert!(stays(&parent, &state, &[[0.2, 0.45], [0.2, 0.55]]));
}

#[test]
fn the_point_a_step_stores_replays_to_the_same_state() {
    let parent = precreased(&PLEAT_LINES);
    let (collapsing, state) = landed(&parent, &pleat(), CollapseHold::MostPaper);
    let stored = WitnessOrder::of_state(&state).expect("witnesses");
    let replayed = collapse(
        &parent,
        collapsing.named(),
        collapsing.held(),
        &stored,
        &limits(),
    )
    .unwrap_or_else(|e| panic!("{e}"))
    .unwrap_or_else(|e| panic!("{e}"))
    .into_flat()
    .unwrap_or_else(|| panic!("the collapse lands in 3D"));
    assert_eq!(replayed.order(), state.order());
    assert!(stays(&state, &replayed, &[LEFT[0], MIDDLE[0], RIGHT[0]]));
}

#[test]
fn a_precrease_put_in_through_the_point_holds_the_same_paper() {
    // Fold Insert: the step made on the pleat's parent, then replayed on a
    // parent with a precrease through the point it stored. The root of that
    // parent is still the middle strip, so the old rule would hold it; the
    // point holds the left strip, as before.
    let parent = precreased(&PLEAT_LINES);
    let (collapsing, state) = landed(&parent, &pleat(), CollapseHold::MostPaper);
    let held = collapsing.held().expect("a point");
    let mut lines = PLEAT_LINES.to_vec();
    lines.push(([0.0, held[1]], [1.0, held[1]]));
    let inserted = precreased(&lines);
    let (_, again) = landed(&inserted, &pleat(), CollapseHold::At(held));
    for p in [LEFT, MIDDLE, RIGHT].concat() {
        assert!(near(image(&again, p), image(&state, p)), "{p:?}");
    }
}
