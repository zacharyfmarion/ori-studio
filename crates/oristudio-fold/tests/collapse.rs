//! Collapse (`implementation-plans/fold-collapse-existing-creases.md`,
//! `implementation-plans/fold-collapse-new-creases.md`): the state folded
//! again along creases it has and new ones drawn on it, on two hand-built
//! squares — one precreased along both diagonals and both midlines, and along
//! y = 0.25 (a precrease no collapse here names), and one folded in half like
//! a book.
//!
//! What holds:
//!
//! - the creases a Collapse names fold (or open) with the letters given; the
//!   rest stay as they were, with the step that made them;
//! - new folds fold with their letters and new marks lie flat beside the
//!   parent's, both made at the Collapse;
//! - every list is stored merged and in one order, however it was given;
//! - a stored order replays to the same state;
//! - a fold that ends inside the paper is refused at its end, and letters
//!   that cannot fold flat at the vertex that breaks Maekawa's or Kawasaki's
//!   theorem; a stretch that is not the state's creases, a line named two
//!   ways, and a new line along an old one are refused before anything is
//!   derived.

mod support;

use oristudio_fold::{
    CollapseCrease, CollapseError, CollapseList, CollapseNamed, CollapseNewCrease, CollapseNewMark,
    CollapseRefusal, CollapseTo, Collapsing, CompletionLimits, CreaseKind, CreasePatternInput,
    Direction, ImportKind, ImportSegment, ImportSpace, ImportTarget, ImportedPattern, Letter,
    Sheet, StartSide, State, VertexRule, WitnessOrder, collapse,
};
use support::{Point, all, fold, x_eq};

const C: Point = [0.5, 0.5];

fn flat(letter: Letter) -> ImportKind {
    ImportKind::Unassigned { hint: Some(letter) }
}

/// The precreased square, flat: the import of its pattern, its one order.
fn precreased() -> State {
    let corners: [Point; 4] = [[0.0, 0.0], [1.0, 0.0], [1.0, 1.0], [0.0, 1.0]];
    let mut segments: Vec<ImportSegment> = (0..4)
        .map(|i| ImportSegment {
            from: corners[i],
            to: corners[(i + 1) % 4],
            kind: ImportKind::Border,
        })
        .collect();
    for (from, to, letter) in [
        ([0.0, 0.0], [1.0, 1.0], Letter::Valley),
        ([1.0, 0.0], [0.0, 1.0], Letter::Valley),
        ([0.5, 0.0], [0.5, 1.0], Letter::Mountain),
        ([0.0, 0.5], [1.0, 0.5], Letter::Mountain),
        ([0.0, 0.25], [1.0, 0.25], Letter::Valley),
    ] {
        segments.push(ImportSegment {
            from,
            to,
            kind: flat(letter),
        });
    }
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

/// The square folded in half, its right half over its left along x = ½:
/// the right half on top, showing its back.
fn book() -> State {
    let square = State::flat(Sheet::square(), StartSide::Front).unwrap_or_else(|e| panic!("{e}"));
    fold(&square, &all(x_eq(0.5), [0.9, 0.5], Direction::Valley)).state
}

fn limits() -> CompletionLimits {
    CompletionLimits::default()
}

fn stretch(a: Point, b: Point, to: CollapseTo) -> CollapseCrease {
    CollapseCrease {
        a,
        b,
        to,
        angle: None,
    }
}

fn new_crease(a: Point, b: Point, to: Letter) -> CollapseNewCrease {
    CollapseNewCrease {
        a,
        b,
        to,
        angle: None,
    }
}

fn new_mark(a: Point, b: Point, letter: Letter) -> CollapseNewMark {
    CollapseNewMark { a, b, letter }
}

/// A Collapse that changes none of the parent's creases and adds these.
fn adding(new_creases: Vec<CollapseNewCrease>, new_marks: Vec<CollapseNewMark>) -> CollapseNamed {
    CollapseNamed {
        creases: Vec::new(),
        new_creases,
        new_marks,
    }
}

/// A preliminary base: every diagonal half a mountain, three midline halves
/// valleys and the left half of the horizontal midline a mountain.
fn preliminary() -> Vec<CollapseCrease> {
    let m = CollapseTo::Mountain;
    let v = CollapseTo::Valley;
    vec![
        stretch(C, [0.0, 0.0], m),
        stretch(C, [1.0, 1.0], m),
        stretch(C, [1.0, 0.0], m),
        stretch(C, [0.0, 1.0], m),
        stretch(C, [0.5, 0.0], v),
        stretch(C, [0.5, 1.0], v),
        stretch(C, [0.0, 0.5], m),
        stretch(C, [1.0, 0.5], v),
    ]
}

/// The kind of the crease through a sheet point.
fn kind_at(state: &State, p: Point) -> CreaseKind {
    state
        .crease_at(p)
        .unwrap_or_else(|| panic!("no crease at {p:?}"))
        .kind
}

/// The one state a collapse lands, at its first order.
fn landed(parent: &State, named: &CollapseNamed) -> (Collapsing, State) {
    let collapsing =
        Collapsing::new(parent, named).unwrap_or_else(|e| panic!("collapse refused: {e}"));
    let pattern = collapsing
        .flat()
        .unwrap_or_else(|| panic!("the collapse lands in 3D"));
    let completions = pattern
        .complete(&limits())
        .unwrap_or_else(|e| panic!("{} {e}", e.code()));
    let order = completions
        .order(&vec![0; completions.components().len()])
        .unwrap_or_default();
    let state = pattern
        .state(order)
        .unwrap_or_else(|e| panic!("{} {e}", e.code()));
    (collapsing, state)
}

/// A stored Collapse replayed after `parent`, landing flat.
fn replayed(parent: &State, collapsing: &Collapsing, stored: &WitnessOrder) -> State {
    collapse(parent, collapsing.named(), None, stored, &limits())
        .unwrap_or_else(|e| panic!("{e}"))
        .unwrap_or_else(|e| panic!("{e}"))
        .into_flat()
        .unwrap_or_else(|| panic!("the collapse lands in 3D"))
}

/// What a collapse refuses before its pattern is imported.
fn refused(parent: &State, named: &CollapseNamed) -> CollapseRefusal {
    match Collapsing::new(parent, named) {
        Err(CollapseError::Refused(refusal)) => refusal,
        Err(CollapseError::Import(refusal)) => panic!("import refused: {}", refusal.code()),
        Ok(_) => panic!("collapsed"),
    }
}

fn near(p: Point, q: Point) -> bool {
    (p[0] - q[0]).abs() < 1e-9 && (p[1] - q[1]).abs() < 1e-9
}

/// How far the state's folded image reaches along x and along y.
fn spans(state: &State) -> [f64; 2] {
    let images: Vec<Point> = state
        .faces()
        .iter()
        .flat_map(|f| state.face_image(f.id).unwrap_or_default().to_vec())
        .collect();
    [0, 1].map(|k| {
        let (lo, hi) = images.iter().fold((f64::MAX, f64::MIN), |(lo, hi), p| {
            (lo.min(p[k]), hi.max(p[k]))
        });
        hi - lo
    })
}

#[test]
fn a_collapse_folds_what_it_names_and_leaves_the_rest() {
    let parent = precreased();
    let (_, state) = landed(&parent, &CollapseNamed::existing(&preliminary()));
    assert_eq!(state.step(), parent.step() + 1);
    assert_eq!(
        kind_at(&state, [0.3, 0.3]),
        CreaseKind::Folded(Letter::Mountain)
    );
    assert_eq!(
        kind_at(&state, [0.5, 0.75]),
        CreaseKind::Folded(Letter::Valley)
    );
    assert_eq!(
        kind_at(&state, [0.25, 0.5]),
        CreaseKind::Folded(Letter::Mountain)
    );
    assert_eq!(
        kind_at(&state, [0.75, 0.5]),
        CreaseKind::Folded(Letter::Valley)
    );
    // The precrease along y = 0.25 is named by nothing: flat, as it was, and made when it was.
    for x in [0.1, 0.4, 0.6, 0.9] {
        assert_eq!(kind_at(&state, [x, 0.25]), CreaseKind::Flat(Letter::Valley));
        let before = parent.crease_at([x, 0.25]).map(|c| c.made_at);
        assert_eq!(state.crease_at([x, 0.25]).map(|c| c.made_at), before);
    }
    // What it folded is the Collapse's own.
    assert_eq!(
        state.crease_at([0.3, 0.3]).map(|c| c.made_at),
        Some(state.step())
    );
    // A quarter of the square, every layer stacked on it.
    let [x, y] = spans(&state);
    assert!(x <= 0.5 + 1e-9 && y <= 0.5 + 1e-9, "{x} x {y}");
}

#[test]
fn the_stretches_are_stored_merged_and_in_one_order() {
    let parent = precreased();
    let v = CollapseTo::Valley;
    // One diagonal by its two halves, each named from its far end, the upper first.
    let named = [stretch([1.0, 1.0], C, v), stretch([0.0, 0.0], C, v)];
    let collapsing = Collapsing::new(&parent, &CollapseNamed::existing(&named))
        .unwrap_or_else(|e| panic!("{e}"));
    let stored = collapsing.creases();
    assert_eq!(stored, [stretch([0.0, 0.0], [1.0, 1.0], v)]);
    assert!(collapsing.new_creases().is_empty() && collapsing.new_marks().is_empty());
    let again = Collapsing::new(&parent, &CollapseNamed::existing(stored))
        .unwrap_or_else(|e| panic!("{e}"));
    assert_eq!(again.creases(), stored);
}

#[test]
fn a_stored_order_replays_to_the_same_state() {
    let parent = precreased();
    let (collapsing, state) = landed(&parent, &CollapseNamed::existing(&preliminary()));
    let stored = WitnessOrder::of_state(&state).expect("witnesses");
    let replayed = replayed(&parent, &collapsing, &stored);
    assert_eq!(replayed.creases(), state.creases());
    assert_eq!(replayed.order(), state.order());
    assert_eq!(replayed.view(), state.view());
}

#[test]
fn open_leaves_a_fold_flat_remembering_its_letter() {
    let parent = precreased();
    let (_, folded) = landed(&parent, &CollapseNamed::existing(&preliminary()));
    let open: Vec<CollapseCrease> = preliminary()
        .into_iter()
        .map(|c| CollapseCrease {
            to: CollapseTo::Open,
            ..c
        })
        .collect();
    let (_, unfolded) = landed(&folded, &CollapseNamed::existing(&open));
    assert_eq!(
        kind_at(&unfolded, [0.3, 0.3]),
        CreaseKind::Flat(Letter::Mountain)
    );
    assert_eq!(
        kind_at(&unfolded, [0.5, 0.75]),
        CreaseKind::Flat(Letter::Valley)
    );
    assert!(unfolded.creases().iter().all(|c| !c.kind.is_folded()));
}

#[test]
fn a_fold_that_ends_inside_the_paper_is_refused_at_its_end() {
    let parent = precreased();
    // One diagonal half folded alone: it ends at the centre, where the
    // other creases are flat.
    let half = CollapseNamed::existing(&[stretch(C, [1.0, 1.0], CollapseTo::Valley)]);
    match refused(&parent, &half) {
        CollapseRefusal::NotFlatAtVertex { rule, point } => {
            assert_eq!(rule, VertexRule::Ends);
            assert!(near(point, C), "{point:?}");
        }
        other => panic!("{other:?}"),
    }
    // A new fold drawn short of the paper's edge, crossing nothing.
    let short = adding(
        vec![new_crease([0.0, 0.6], [0.3, 0.6], Letter::Valley)],
        vec![],
    );
    match refused(&parent, &short) {
        CollapseRefusal::NotFlatAtVertex { rule, point } => {
            assert_eq!(rule, VertexRule::Ends);
            assert!(near(point, [0.3, 0.6]), "{point:?}");
        }
        other => panic!("{other:?}"),
    }
    // One that ends on a flat crease (the diagonal through (0.25, 0.75)):
    // a flat crease is not folded, so the fold ends there alone.
    let on_flat = adding(
        vec![new_crease([0.0, 0.75], [0.25, 0.75], Letter::Mountain)],
        vec![],
    );
    match refused(&parent, &on_flat) {
        CollapseRefusal::NotFlatAtVertex { rule, point } => {
            assert_eq!(rule, VertexRule::Ends);
            assert!(near(point, [0.25, 0.75]), "{point:?}");
        }
        other => panic!("{other:?}"),
    }
}

#[test]
fn letters_that_break_maekawa_are_refused_at_their_vertex() {
    let parent = precreased();
    // Both diagonals mountains: four mountains and no valley at the centre.
    let m = CollapseTo::Mountain;
    let diagonals = CollapseNamed::existing(&[
        stretch([0.0, 0.0], [1.0, 1.0], m),
        stretch([1.0, 0.0], [0.0, 1.0], m),
    ]);
    match refused(&parent, &diagonals) {
        CollapseRefusal::NotFlatAtVertex { rule, point } => {
            assert_eq!(rule, VertexRule::Maekawa);
            assert!(near(point, C), "{point:?}");
        }
        other => panic!("{other:?}"),
    }
}

#[test]
fn letters_that_break_kawasaki_are_refused_at_their_vertex() {
    let parent = precreased();
    let m = CollapseTo::Mountain;
    // Three mountains and a valley, Maekawa's count, round angles of 45° and 135°.
    let creases = [
        stretch(C, [1.0, 1.0], m),
        stretch(C, [0.0, 0.0], m),
        stretch(C, [0.5, 1.0], m),
        stretch(C, [0.5, 0.0], CollapseTo::Valley),
    ];
    match refused(&parent, &CollapseNamed::existing(&creases)) {
        CollapseRefusal::NotFlatAtVertex { rule, .. } => {
            assert_eq!(rule, VertexRule::Kawasaki);
        }
        other => panic!("{other:?}"),
    }
}

#[test]
fn a_stretch_that_is_not_the_states_creases_is_refused() {
    let parent = precreased();
    let named = |creases: &[CollapseCrease]| CollapseNamed::existing(creases);
    // No crease along y = 0.75: `creases` names only lines the paper has.
    assert!(matches!(
        refused(
            &parent,
            &named(&[stretch([0.0, 0.75], [1.0, 0.75], CollapseTo::Valley)])
        ),
        CollapseRefusal::CreaseMissing { .. }
    ));
    // The border is no crease.
    assert!(matches!(
        refused(
            &parent,
            &named(&[stretch([0.0, 0.0], [1.0, 0.0], CollapseTo::Valley)])
        ),
        CollapseRefusal::CreaseMissing { .. }
    ));
    // One crease named two ways.
    assert!(matches!(
        refused(
            &parent,
            &named(&[
                stretch(C, [1.0, 1.0], CollapseTo::Valley),
                stretch([0.25, 0.25], [1.0, 1.0], CollapseTo::Mountain),
            ])
        ),
        CollapseRefusal::CreaseTwice {
            list: CollapseList::Creases,
            ..
        }
    ));
    assert!(matches!(
        refused(&parent, &CollapseNamed::default()),
        CollapseRefusal::Empty
    ));
}

#[test]
fn a_valley_drawn_through_both_layers_of_a_book_folds_it_in_quarters() {
    let parent = book();
    // The valley drawn across the folded book through both layers: a valley
    // on the left half, which faces up, and a mountain on the right half,
    // which shows its back. At the centre that is three valleys and a
    // mountain, all at right angles.
    let named = adding(
        vec![
            new_crease([0.0, 0.5], C, Letter::Valley),
            new_crease(C, [1.0, 0.5], Letter::Mountain),
        ],
        vec![],
    );
    let (collapsing, state) = landed(&parent, &named);
    assert_eq!(collapsing.new_creases(), named.new_creases.as_slice());
    assert_eq!(state.step(), parent.step() + 1);
    // The sheet in quarters, four layers on one quarter.
    assert_eq!(state.faces().len(), 4);
    let [x, y] = spans(&state);
    assert!(x <= 0.5 + 1e-9 && y <= 0.5 + 1e-9, "{x} x {y}");
    // The new folds are the Collapse's own; the book's fold keeps its step,
    // cut where they meet it.
    assert_eq!(
        kind_at(&state, [0.25, 0.5]),
        CreaseKind::Folded(Letter::Valley)
    );
    assert_eq!(
        kind_at(&state, [0.75, 0.5]),
        CreaseKind::Folded(Letter::Mountain)
    );
    for p in [[0.25, 0.5], [0.75, 0.5]] {
        assert_eq!(state.crease_at(p).map(|c| c.made_at), Some(state.step()));
    }
    for p in [[0.5, 0.25], [0.5, 0.75]] {
        assert_eq!(kind_at(&state, p), CreaseKind::Folded(Letter::Valley));
        let before = parent.crease_at(p).map(|c| c.made_at);
        assert_eq!(state.crease_at(p).map(|c| c.made_at), before);
    }
    assert_eq!(parent.crease_diff(&state).added.len(), 2);
    // A stored order replays to the same state.
    let stored = WitnessOrder::of_state(&state).expect("witnesses");
    let replayed = replayed(&parent, &collapsing, &stored);
    assert_eq!(replayed.creases(), state.creases());
    assert_eq!(replayed.order(), state.order());
}

#[test]
fn a_crease_through_the_top_layer_alone_is_refused_where_it_meets_the_fold() {
    let parent = book();
    // Only the right half, on top, creased: it stops at the book's fold, a T
    // of two valleys and a mountain.
    let named = adding(vec![new_crease(C, [1.0, 0.5], Letter::Mountain)], vec![]);
    match refused(&parent, &named) {
        CollapseRefusal::NotFlatAtVertex { rule, point } => {
            assert_eq!(rule, VertexRule::Maekawa);
            assert!(near(point, C), "{point:?}");
        }
        other => panic!("{other:?}"),
    }
}

#[test]
fn a_new_fold_across_a_fold_needs_opposite_letters_on_its_two_sides() {
    let parent = book();
    // One valley straight across the sheet: four valleys at the centre.
    let named = adding(
        vec![new_crease([0.0, 0.5], [1.0, 0.5], Letter::Valley)],
        vec![],
    );
    match refused(&parent, &named) {
        CollapseRefusal::NotFlatAtVertex { rule, point } => {
            assert_eq!(rule, VertexRule::Maekawa);
            assert!(near(point, C), "{point:?}");
        }
        other => panic!("{other:?}"),
    }
}

#[test]
fn a_new_fold_across_flat_creases_cuts_them_and_keeps_their_dates() {
    let parent = precreased();
    // Across both flat diagonals and the flat vertical midline.
    let named = adding(
        vec![new_crease([0.0, 0.75], [1.0, 0.75], Letter::Valley)],
        vec![],
    );
    let (_, state) = landed(&parent, &named);
    assert_eq!(
        kind_at(&state, [0.6, 0.75]),
        CreaseKind::Folded(Letter::Valley)
    );
    for p in [[0.1, 0.9], [0.4, 0.6], [0.5, 0.65], [0.5, 0.85]] {
        assert_eq!(kind_at(&state, p), kind_at(&parent, p));
        let before = parent.crease_at(p).map(|c| c.made_at);
        assert_eq!(state.crease_at(p).map(|c| c.made_at), before);
    }
}

#[test]
fn new_marks_alone_land_made_at_the_collapse() {
    let parent = precreased();
    let named = adding(
        vec![],
        vec![
            // Reaching off the sheet on the left: clipped to it.
            new_mark([-0.5, 0.75], [0.5, 0.75], Letter::Valley),
            new_mark([0.5, 0.875], [1.0, 0.875], Letter::Mountain),
        ],
    );
    let (collapsing, state) = landed(&parent, &named);
    // Stored as given, in order; the paper's creases as they were.
    assert_eq!(collapsing.new_marks(), named.new_marks.as_slice());
    assert_eq!(state.creases().len(), parent.creases().len());
    let diff = parent.crease_diff(&state);
    assert!(diff.added.is_empty() && diff.reversed.is_empty());
    assert_eq!(diff.marks_added, 2);
    let marks = state.crease_marks();
    assert_eq!(marks.len(), 2);
    assert!(marks.iter().all(|m| m.made_at == state.step()));
    assert!(near(marks[0].a, [0.0, 0.75]) && near(marks[0].b, [0.5, 0.75]));
    assert_eq!(marks[0].letter, Letter::Valley);
    assert!(near(marks[1].a, [0.5, 0.875]) && near(marks[1].b, [1.0, 0.875]));
    assert_eq!(marks[1].letter, Letter::Mountain);
    // A stored order replays to the same marks.
    let stored = WitnessOrder::of_state(&state).expect("witnesses");
    let replayed = replayed(&parent, &collapsing, &stored);
    assert_eq!(replayed.crease_marks(), marks);
}

#[test]
fn new_lines_are_stored_merged_and_in_one_order() {
    let parent = book();
    let (v, m) = (Letter::Valley, Letter::Mountain);
    let named = adding(
        vec![
            new_crease([1.0, 0.5], [0.75, 0.5], m),
            new_crease(C, [0.0, 0.5], v),
            new_crease([0.75, 0.5], C, m),
        ],
        vec![
            new_mark([0.25, 0.9], [0.0, 0.9], v),
            new_mark([0.25, 0.9], [0.4, 0.9], v),
        ],
    );
    let collapsing = Collapsing::new(&parent, &named).unwrap_or_else(|e| panic!("{e}"));
    assert_eq!(
        collapsing.new_creases(),
        [new_crease([0.0, 0.5], C, v), new_crease(C, [1.0, 0.5], m)]
    );
    assert_eq!(
        collapsing.new_marks(),
        [new_mark([0.0, 0.9], [0.4, 0.9], v)]
    );
    let again = Collapsing::new(&parent, collapsing.named()).unwrap_or_else(|e| panic!("{e}"));
    assert_eq!(again.named(), collapsing.named());
}

#[test]
fn a_new_line_named_two_ways_is_refused() {
    let parent = precreased();
    let (v, m) = (Letter::Valley, Letter::Mountain);
    // Two new folds that overlap with different letters.
    let folds = adding(
        vec![
            new_crease([0.4, 0.75], [1.0, 0.75], m),
            new_crease([0.0, 0.75], [0.6, 0.75], v),
        ],
        vec![],
    );
    match refused(&parent, &folds) {
        CollapseRefusal::CreaseTwice { list, index, point } => {
            assert_eq!((list, index), (CollapseList::NewCreases, 1));
            assert!(near(point, [0.5, 0.75]), "{point:?}");
        }
        other => panic!("{other:?}"),
    }
    // Two new marks the same.
    let marks = adding(
        vec![],
        vec![
            new_mark([0.0, 0.75], [0.6, 0.75], v),
            new_mark([0.4, 0.75], [1.0, 0.75], m),
        ],
    );
    assert!(matches!(
        refused(&parent, &marks),
        CollapseRefusal::CreaseTwice {
            list: CollapseList::NewMarks,
            index: 1,
            ..
        }
    ));
    // A new mark along a new fold: one line, flat and folded.
    let both = adding(
        vec![new_crease([0.0, 0.75], [1.0, 0.75], v)],
        vec![new_mark([0.2, 0.75], [0.4, 0.75], v)],
    );
    match refused(&parent, &both) {
        CollapseRefusal::CreaseTwice { list, index, point } => {
            assert_eq!((list, index), (CollapseList::NewMarks, 0));
            assert!(near(point, [0.3, 0.75]), "{point:?}");
        }
        other => panic!("{other:?}"),
    }
}

#[test]
fn a_new_line_along_a_line_the_paper_has_is_refused() {
    let parent = precreased();
    let (v, m) = (Letter::Valley, Letter::Mountain);
    // Along a flat crease, the diagonal, across two of its edges.
    match refused(
        &parent,
        &adding(vec![new_crease([0.1, 0.1], [0.4, 0.4], v)], vec![]),
    ) {
        CollapseRefusal::NewLineOnLine { list, index, point } => {
            assert_eq!((list, index), (CollapseList::NewCreases, 0));
            assert!(near(point, [0.25, 0.25]), "{point:?}");
        }
        other => panic!("{other:?}"),
    }
    // Along the paper's edge.
    match refused(
        &parent,
        &adding(vec![], vec![new_mark([0.2, 0.0], [0.6, 0.0], m)]),
    ) {
        CollapseRefusal::NewLineOnLine { list, index, point } => {
            assert_eq!((list, index), (CollapseList::NewMarks, 0));
            assert!(near(point, [0.4, 0.0]), "{point:?}");
        }
        other => panic!("{other:?}"),
    }
    // Along a crease mark, on a parent that has one.
    let (_, marked) = landed(
        &parent,
        &adding(vec![], vec![new_mark([0.0, 0.75], [1.0, 0.75], v)]),
    );
    assert!(matches!(
        refused(
            &marked,
            &adding(vec![new_crease([0.2, 0.75], [0.3, 0.75], m)], vec![])
        ),
        CollapseRefusal::NewLineOnLine {
            list: CollapseList::NewCreases,
            index: 0,
            ..
        }
    ));
}

#[test]
fn a_new_line_with_a_coordinate_that_is_not_finite_is_refused_by_its_list() {
    let parent = precreased();
    let named = adding(
        vec![],
        vec![
            new_mark([0.0, 0.75], [1.0, 0.75], Letter::Valley),
            new_mark([f64::NAN, 0.0], [1.0, 1.0], Letter::Valley),
        ],
    );
    assert_eq!(
        refused(&parent, &named),
        CollapseRefusal::NotFinite {
            list: CollapseList::NewMarks,
            index: 1
        }
    );
}
