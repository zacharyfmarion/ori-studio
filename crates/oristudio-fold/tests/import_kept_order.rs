//! The layers Import CP and a 3D Collapse leave as the model has them
//! (`implementation-plans/fold-keep-still-layers.md`), on strips folded across
//! and a tube. A flat Collapse's are `collapse_kept_order.rs`'s.
//!
//! What holds:
//!
//! - **Flat.** The first order listed keeps the layers of the paper that
//!   moved as one, whichever way the model has them; every order is still
//!   listed. A crease the pattern folds the other way joins nothing. Of the
//!   orders that keep them, or of all when none does, the first is the one
//!   that keeps the most of the rest that moved the same way.
//! - **In 3D**, after a flat step or a 3D one, the one order offered does the
//!   same, and says so (`kept`). Paper joined only by creases that are open
//!   as they were moved as one too, and layers that moved the same way
//!   without being joined are kept where they can be. Layers that meet anew
//!   are left to Edit's search, which says when it had others. An order the
//!   source carries still comes first, and one that cannot be kept is not
//!   asked for.
//! - **From 3D back to flat** it is the flat list's first.
//!
//! Every 3D state is checked by the thick-layer oracle and its scene's
//! payload (`spatial_support::realised`).

#[cfg(feature = "kernel")]
mod payload;
#[cfg(feature = "kernel")]
mod spatial_support;
mod support;
#[cfg(feature = "kernel")]
mod thick;

use Letter::{Mountain, Valley};
use oristudio_fold::{
    CompletionLimits, Completions, CreasePatternInput, ImportKind, ImportSegment, ImportSpace,
    ImportTarget, ImportedPattern, Letter, StartSide, State,
};
use support::{Point, on_front_side};

fn limits() -> CompletionLimits {
    CompletionLimits::default()
}

/// The unit square with `creases`, each its ends and its kind.
fn square(creases: &[(Point, Point, ImportKind)]) -> CreasePatternInput {
    let corners: [Point; 4] = [[0.0, 0.0], [1.0, 0.0], [1.0, 1.0], [0.0, 1.0]];
    let border = (0..4).map(|i| (corners[i], corners[(i + 1) % 4], ImportKind::Border));
    CreasePatternInput {
        space: ImportSpace::Sheet,
        segments: border
            .chain(creases.iter().copied())
            .map(|(from, to, kind)| ImportSegment { from, to, kind })
            .collect(),
    }
}

fn flat(letter: Letter) -> ImportKind {
    match letter {
        Mountain => ImportKind::Mountain,
        Valley => ImportKind::Valley,
    }
}

/// A crease along `x`, bottom to top.
fn strip(x: f64, letter: Letter) -> (Point, Point, ImportKind) {
    ([x, 0.0], [x, 1.0], flat(letter))
}

/// Two flaps folded in over the middle, each over the other's end: either may
/// be on top.
const FLAPS: [(f64, Letter); 2] = [(0.375, Valley), (0.75, Valley)];
const LEFT: Point = [0.1, 0.3];
const RIGHT: Point = [0.9, 0.3];

fn flaps() -> Vec<(Point, Point, ImportKind)> {
    FLAPS.map(|(x, letter)| strip(x, letter)).to_vec()
}

/// The two flaps, and all of it folded across the middle: a valley where the
/// paper shows its front, a mountain on the flaps, which show their backs.
/// `kind` says how far.
fn flaps_across(kind: impl Fn(Letter) -> ImportKind) -> CreasePatternInput {
    across(FLAPS, kind)
}

fn across(flaps: [(f64, Letter); 2], kind: impl Fn(Letter) -> ImportKind) -> CreasePatternInput {
    let [left, right] = flaps.map(|(x, _)| x);
    let mut creases = flaps.map(|(x, letter)| strip(x, letter)).to_vec();
    creases.extend([
        ([0.0, 0.5], [left, 0.5], kind(Mountain)),
        ([left, 0.5], [right, 0.5], kind(Valley)),
        ([right, 0.5], [1.0, 0.5], kind(Mountain)),
    ]);
    square(&creases)
}

/// The flaps with both their creases a little further left: the middle rolls
/// along between them, and the ends of the flaps stay where they were, one
/// over the other, joined only through it.
const ROLLED: [(f64, Letter); 2] = [(0.3125, Valley), (0.6875, Valley)];

/// Every state `pattern` lands on the flat sheet.
fn folded(pattern: &CreasePatternInput) -> Vec<State> {
    let start = StartSide::Front;
    let pattern = ImportedPattern::new(pattern, ImportTarget::Empty { start })
        .unwrap_or_else(|e| panic!("{} {e}", e.code()));
    let completions = every(&pattern);
    let (choices, more) = completions.picks(100);
    assert!(!more);
    choices
        .iter()
        .map(|choice| state(&pattern, &completions, choice))
        .collect()
}

/// The two states of the flaps: the left one on top, or the right one.
fn flaps_folded() -> Vec<State> {
    let states = folded(&square(&flaps()));
    assert_eq!(states.len(), 2);
    assert_ne!(
        on_front(&states[0], LEFT, RIGHT),
        on_front(&states[1], LEFT, RIGHT)
    );
    states
}

fn every(pattern: &ImportedPattern) -> Completions {
    pattern
        .complete(&limits())
        .unwrap_or_else(|e| panic!("{} {e}", e.code()))
}

fn state(pattern: &ImportedPattern, completions: &Completions, choice: &[usize]) -> State {
    let order = completions
        .order(choice)
        .unwrap_or_else(|| panic!("{choice:?} names no order"));
    pattern
        .state(order)
        .unwrap_or_else(|e| panic!("{} {e}", e.code()))
}

fn after<'a>(pattern: &CreasePatternInput, target: impl Into<ImportTarget<'a>>) -> ImportedPattern {
    ImportedPattern::new(pattern, target.into()).unwrap_or_else(|e| panic!("{} {e}", e.code()))
}

/// Whether the paper at `f` lies on the front side of the paper at `g`.
fn on_front(state: &State, f: Point, g: Point) -> bool {
    let face = |p| {
        state
            .face_at(p)
            .unwrap_or_else(|| panic!("no face holds {p:?}"))
    };
    on_front_side(state, face(f), face(g))
}

/// The same paper in each half of a model folded across `y = 0.5`.
fn halves(p: Point) -> [Point; 2] {
    [[p[0], 0.3], [p[0], 0.8]]
}

#[test]
fn an_import_lists_the_order_that_keeps_the_layers_first() {
    for parent in &flaps_folded() {
        let pattern = after(&flaps_across(flat), ImportTarget::After(parent));
        let listed = pattern
            .complete_after(parent.into(), &limits())
            .unwrap_or_else(|e| panic!("{} {e}", e.code()));
        let first = state(&pattern, &listed, &vec![0; listed.components().len()]);
        for [left, right] in [0, 1].map(|half| [halves(LEFT)[half], halves(RIGHT)[half]]) {
            assert_eq!(on_front(&first, left, right), on_front(parent, LEFT, RIGHT));
        }
        // It is one of the four there are, and the rest are still listed.
        let every = every(&pattern);
        assert_eq!(every.count().orders, 4);
        assert_eq!(listed.count(), every.count());
        for choice in every.picks(4).0 {
            let order = every.order(&choice).unwrap_or_else(|| panic!("{choice:?}"));
            assert!(listed.choice_of(&order).is_some(), "{choice:?}");
        }
        let kept = pattern
            .kept(parent.into(), &limits())
            .unwrap_or_else(|| panic!("none kept"));
        assert!(kept.is_unique());
        assert!(pattern.has_others(&kept, &limits()));
        assert!(!pattern.has_others(&listed, &limits()));
    }
}

#[test]
fn a_crease_folded_the_other_way_joins_nothing() {
    // A flap beside a pleat, on it or tucked in, and one more at the far end,
    // which the pattern takes behind.
    let beside = [
        strip(0.1, Valley),
        strip(0.25, Valley),
        strip(0.35, Mountain),
    ];
    let (flap, pleat) = ([0.05, 0.5], [0.3, 0.5]);
    let (far, middle) = ([0.95, 0.5], [0.85, 0.5]);
    let with = |hinge| square(&[&beside[..], &[strip(0.9, hinge)]].concat());
    let parents = folded(&with(Valley));
    assert_eq!(parents.len(), 2);
    for parent in &parents {
        let pattern = after(&with(Mountain), ImportTarget::After(parent));
        let kept = pattern
            .kept(parent.into(), &limits())
            .unwrap_or_else(|| panic!("none kept"));
        assert_eq!(
            (every(&pattern).count().orders, kept.count().orders),
            (2, 1)
        );
        let kept = state(&pattern, &kept, &vec![0; kept.components().len()]);
        assert_eq!(on_front(&kept, flap, pleat), on_front(parent, flap, pleat));
        assert_ne!(on_front(&kept, far, middle), on_front(parent, far, middle));
    }
}

#[test]
fn layers_that_moved_alike_but_are_not_joined_say_which_order_is_first() {
    for flaps in &flaps_folded() {
        let was = on_front(flaps, LEFT, RIGHT);
        // Nothing that moved as one has layers, so every order is listed.
        let rolled = square(&ROLLED.map(|(x, letter)| strip(x, letter)));
        let pattern = after(&rolled, ImportTarget::After(flaps));
        assert!(pattern.kept(flaps.into(), &limits()).is_none());
        let listed = pattern
            .complete_after(flaps.into(), &limits())
            .unwrap_or_else(|e| panic!("{} {e}", e.code()));
        assert_eq!(listed.count(), every(&pattern).count());
        assert_eq!(listed.count().orders, 2);
        let first = state(&pattern, &listed, &vec![0; listed.components().len()]);
        assert_eq!(on_front(&first, LEFT, RIGHT), was);
    }
    // Folded across first, and rolled then: each half of a flap lies on its
    // other half as it did, and how the flaps lie is still free.
    for halved in &folded(&flaps_across(flat)) {
        let pattern = after(&across(ROLLED, flat), ImportTarget::After(halved));
        let kept = pattern
            .kept(halved.into(), &limits())
            .unwrap_or_else(|| panic!("none kept"));
        assert!(kept.count().orders > 1);
        let listed = pattern
            .complete_after(halved.into(), &limits())
            .unwrap_or_else(|e| panic!("{} {e}", e.code()));
        for listed in [&kept, &listed] {
            let first = state(&pattern, listed, &vec![0; listed.components().len()]);
            for (left, right) in halves(LEFT).into_iter().zip(halves(RIGHT)) {
                assert_eq!(on_front(&first, left, right), on_front(halved, left, right));
            }
        }
    }
}

/// A corner of a book crimped: two creases from its middle to the left edge.
fn crimp(first: Letter, second: Letter) -> Vec<(Point, Point, ImportKind)> {
    let tip: Point = [0.5, 0.5];
    vec![
        (tip, [0.0, 0.5], flat(first)),
        (tip, [0.0, 1.0], flat(second)),
        (tip, [0.5, 1.0], flat(Valley)),
        (tip, [1.0, 0.0], flat(Valley)),
    ]
}

#[test]
fn an_import_no_order_keeps_lists_what_it_always_did() {
    // Crimped the other way: the paper either side of it, still joined, has
    // to pass.
    let parent = folded(&square(&crimp(Valley, Mountain))).remove(0);
    let pattern = after(
        &square(&crimp(Mountain, Valley)),
        ImportTarget::After(&parent),
    );
    assert!(pattern.kept((&parent).into(), &limits()).is_none());
    let listed = pattern
        .complete_after((&parent).into(), &limits())
        .unwrap_or_else(|e| panic!("{} {e}", e.code()));
    assert_eq!(listed, every(&pattern));
}

#[cfg(feature = "kernel")]
mod in_3d {
    use oristudio_cp::folding3d::Fold3dGivenOrder;
    use oristudio_fold::{
        CollapseHold, CollapseNamed, CollapseNewCrease, Collapsing, Imported, ImportedSpatial,
        OrderSource, Ordered3d, SpatialState, spatial_order_witnesses,
    };

    use super::spatial_support::realised;
    use super::*;

    /// A fold of `letter` left at `degrees`.
    fn open(letter: Letter, degrees: f64) -> ImportKind {
        ImportKind::Folded {
            letter,
            magnitude: (degrees * 1e7).round() as u32,
        }
    }

    fn after(pattern: &CreasePatternInput, target: ImportTarget<'_>) -> ImportedSpatial {
        match Imported::new(pattern, target) {
            Ok(Imported::Spatial(pattern)) => *pattern,
            Ok(Imported::Flat(_)) => panic!("the pattern lands flat"),
            Err(e) => panic!("{} {e}", e.code()),
        }
    }

    fn checked(ordered: Result<Ordered3d, impl std::fmt::Display>, case: &str) -> Ordered3d {
        let ordered = ordered.unwrap_or_else(|e| panic!("{case}: {e}"));
        realised(&ordered.state, case);
        ordered
    }

    /// Whether the paper at `f` lies on the front side of the paper at `g`.
    fn on_front(state: &SpatialState, f: Point, g: Point) -> bool {
        let face = |p| {
            let id = state
                .face_at(p)
                .unwrap_or_else(|| panic!("no face holds {p:?}"));
            let pose = state.pose(id).unwrap_or_else(|| panic!("{p:?}: no pose"));
            (id, pose.normal())
        };
        let ((f_id, n), (g_id, m)) = (face(f), face(g));
        let same_facing = n[0] * m[0] + n[1] * m[1] + n[2] * m[2] > 0.0;
        (state.parts().order.side(f_id, g_id, same_facing))
            .unwrap_or_else(|| panic!("{f:?} and {g:?} do not lie on one another"))
    }

    /// The flaps lie in both halves of `state` as they do in the flat `parent`.
    fn assert_flaps(state: &SpatialState, parent: &State) {
        for (left, right) in halves(LEFT).into_iter().zip(halves(RIGHT)) {
            assert_eq!(
                on_front(state, left, right),
                super::on_front(parent, LEFT, RIGHT),
                "{left:?} {right:?}"
            );
        }
    }

    /// The model `flaps` folded across to `degrees`.
    fn raised(flaps: &State, degrees: f64) -> SpatialState {
        let pattern = after(
            &flaps_across(|letter| open(letter, degrees)),
            ImportTarget::After(flaps),
        );
        checked(pattern.ordered(&[], Some(flaps.into()), None), "raised").state
    }

    #[test]
    fn a_pattern_that_lands_in_3d_keeps_the_layers() {
        for flaps in &flaps_folded() {
            // After a flat step.
            let pattern = after(
                &flaps_across(|letter| open(letter, 90.0)),
                ImportTarget::After(flaps),
            );
            let kept = checked(pattern.ordered(&[], Some(flaps.into()), None), "90°");
            assert_eq!((kept.source, kept.others), (OrderSource::Kept, false));
            assert_flaps(&kept.state, flaps);
            // With no step before to ask, it is one of several.
            let searched = checked(pattern.ordered(&[], None, None), "searched");
            assert_eq!(
                (searched.source, searched.others),
                (OrderSource::Searched, true)
            );

            // After that 3D step.
            let state = &kept.state;
            let pattern = after(
                &flaps_across(|letter| open(letter, 45.0)),
                ImportTarget::AfterSpatial { state, up: None },
            );
            let kept = checked(pattern.ordered(&[], Some(state.into()), None), "45°");
            assert_eq!((kept.source, kept.others), (OrderSource::Kept, false));
            assert_flaps(&kept.state, flaps);
        }
    }

    #[test]
    fn a_collapse_that_lands_in_3d_keeps_the_layers() {
        let new = |a, b, to| CollapseNewCrease {
            a,
            b,
            to,
            angle: Some(90.0),
        };
        let named = CollapseNamed {
            new_creases: vec![
                new([0.0, 0.5], [0.375, 0.5], Mountain),
                new([0.375, 0.5], [0.75, 0.5], Valley),
                new([0.75, 0.5], [1.0, 0.5], Mountain),
            ],
            ..CollapseNamed::default()
        };
        for flaps in &flaps_folded() {
            let collapsing = Collapsing::holding(flaps, &named, CollapseHold::MostPaper)
                .unwrap_or_else(|e| panic!("collapse refused: {e}"));
            let ordered = collapsing
                .ordered(flaps, &limits(), None)
                .unwrap_or_else(|| panic!("the collapse lands flat"));
            let kept = checked(ordered, "collapsed");
            assert_eq!((kept.source, kept.others), (OrderSource::Kept, false));
            assert_flaps(&kept.state, flaps);
        }
    }

    #[test]
    fn a_flat_pattern_after_a_3d_step_keeps_the_layers() {
        for flaps in &flaps_folded() {
            let state = &raised(flaps, 90.0);
            // Opened out again, and folded all the way.
            for (pattern, orders) in [(square(&super::flaps()), 2), (flaps_across(flat), 4)] {
                let target = ImportTarget::AfterSpatial { state, up: None };
                let pattern = super::after(&pattern, target);
                let listed = pattern
                    .complete_after(state.into(), &limits())
                    .unwrap_or_else(|e| panic!("{} {e}", e.code()));
                assert_eq!(listed.count().orders, orders);
                let first = super::state(&pattern, &listed, &vec![0; listed.components().len()]);
                for (left, right) in halves(LEFT).into_iter().zip(halves(RIGHT)) {
                    assert_eq!(
                        super::on_front(&first, left, right),
                        super::on_front(flaps, LEFT, RIGHT)
                    );
                }
            }
        }
    }

    /// Four creases at 90°: a square tube whose last panel lies inside the
    /// first or outside it, joined to it only round the tube.
    fn tube(more: &[(Point, Point, ImportKind)]) -> CreasePatternInput {
        let creases = [0.2, 0.4, 0.6, 0.8].map(|x| ([x, 0.0], [x, 1.0], open(Valley, 90.0)));
        square(&[&creases[..], more].concat())
    }

    /// The order of `state`, or with every side turned over, as one a source
    /// carries. The input's coordinates here are the sheet's.
    fn carrying(state: &SpatialState, turned: bool) -> Fold3dGivenOrder {
        let stored = spatial_order_witnesses(state).unwrap_or_else(|| panic!("witnesses"));
        let sign = if turned { -1 } else { 1 };
        Fold3dGivenOrder {
            faces: stored.faces,
            orders: (stored.orders.iter())
                .map(|&(f, g, side)| (f, g, sign * side))
                .collect(),
            cells: Vec::new(),
        }
    }

    #[test]
    fn creases_open_as_they_were_join_the_paper() {
        let start = StartSide::Front;
        let pattern = after(&tube(&[]), ImportTarget::Empty { start });
        let first = checked(pattern.ordered(&[], None, None), "a tube").state;
        let other = pattern
            .with_carried(&carrying(&first, true))
            .unwrap_or_else(|e| panic!("{e}"));
        realised(&other, "the other tube");
        let (inner, outer) = ([0.1, 0.4], [0.9, 0.4]);
        assert_ne!(
            on_front(&first, inner, outer),
            on_front(&other, inner, outer)
        );
        // A corner of the first panel folded over: the rest of the tube stays.
        let corner = tube(&[([0.0, 0.9], [0.1, 1.0], ImportKind::Valley)]);
        for state in [&first, &other] {
            let pattern = after(&corner, ImportTarget::AfterSpatial { state, up: None });
            let kept = checked(pattern.ordered(&[], Some(state.into()), None), "a corner");
            assert_eq!(kept.source, OrderSource::Kept);
            assert_eq!(
                on_front(&kept.state, inner, outer),
                on_front(state, inner, outer)
            );
        }
    }

    #[test]
    fn layers_that_meet_anew_are_left_to_the_search() {
        // The left flap was there; the right one comes over it, or under it.
        let parent = &folded(&square(&super::flaps()[..1]))[0];
        let pattern = after(
            &flaps_across(|letter| open(letter, 90.0)),
            ImportTarget::After(parent),
        );
        let kept = checked(pattern.ordered(&[], Some(parent.into()), None), "a flap");
        assert_eq!((kept.source, kept.others), (OrderSource::Kept, true));
    }

    #[test]
    fn layers_that_moved_alike_but_are_not_joined_are_kept_where_they_can_be() {
        for flaps in &flaps_folded() {
            let pattern = after(
                &across(ROLLED, |letter| open(letter, 90.0)),
                ImportTarget::After(flaps),
            );
            let kept = checked(pattern.ordered(&[], Some(flaps.into()), None), "rolled");
            assert_eq!((kept.source, kept.others), (OrderSource::Kept, false));
            assert_flaps(&kept.state, flaps);
        }
    }

    #[test]
    fn an_order_the_source_carries_comes_before_the_layers_kept() {
        let [left_on_top, right_on_top] = &flaps_folded()[..] else {
            panic!("two states");
        };
        let carried = carrying(&raised(right_on_top, 90.0), false);
        let pattern = after(
            &flaps_across(|letter| open(letter, 90.0)),
            ImportTarget::After(left_on_top),
        );
        let ordered = checked(
            pattern.ordered(&[carried], Some(left_on_top.into()), None),
            "carried",
        );
        assert_eq!(ordered.source, OrderSource::Carried);
        assert_flaps(&ordered.state, right_on_top);
    }

    #[test]
    fn an_order_that_cannot_be_kept_is_searched_for() {
        // The crimp turned round, as flat, with a corner standing up.
        let parent = &folded(&square(&crimp(Valley, Mountain)))[0];
        let mut creases = crimp(Mountain, Valley);
        creases.push(([0.8, 1.0], [1.0, 0.8], open(Mountain, 90.0)));
        let pattern = after(&square(&creases), ImportTarget::After(parent));
        assert!(pattern.kept(parent.into(), None).is_none());
        let searched = checked(pattern.ordered(&[], Some(parent.into()), None), "a crimp");
        assert_eq!(searched.source, OrderSource::Searched);
    }
}
