//! Collapse with fold angles (`implementation-plans/fold-collapse-fold-angles.md`):
//! a crease of a Collapse, one the parent has or a new one, folded short of
//! flat.
//!
//! What holds:
//!
//! - **Entries** (D5). `angle` is degrees, stored in Edit's 1e-7° unit, only
//!   for a mountain or valley short of flat: an entry with none is spelled
//!   byte for byte as before. An angle that is not a number, rounds to 0° or
//!   180°, lies outside them, reads as flat by Edit's flat snap, or is given
//!   to a crease left open does not read, and a key an entry does not know
//!   does not either; an entry made in code with such an angle is refused
//!   (`collapse_angle_invalid`).
//! - **Merging.** Entries merge where one continues another at the same
//!   letter and angle, never across angles; two new folds along one line at
//!   different angles name it twice, and so do two stretches of one crease.
//! - **Derive.** A letter with an angle is a fold short of flat in the
//!   pattern derived (`ImportKind::Folded`): a crease of the parent's, a
//!   crease mark it folds, a new fold. The same letter with no angle is a
//!   full fold, and changes nothing where the parent has it.
//! - **Collapse's own check** leaves a vertex a fold short of flat meets to
//!   Edit's 3D gate, and still checks every other one flat.

mod support;

use oristudio_fold::collapse::derive;
use oristudio_fold::{
    CollapseCrease, CollapseError, CollapseList, CollapseNamed, CollapseNewCrease, CollapseRefusal,
    CollapseTo, Collapsing, CreaseKind, Direction, ImportKind, Letter, Sheet, StartSide, State,
    VertexRule,
};
use serde_json::json;
use support::{Point, all, fold, imported, x_eq, y_eq};

/// 90° in Edit's 1e-7° unit.
const QUARTER: u32 = 900_000_000;

const M: Letter = Letter::Mountain;
const V: Letter = Letter::Valley;

fn square() -> State {
    State::flat(Sheet::square(), StartSide::Front).unwrap_or_else(|e| panic!("{e}"))
}

/// The square folded in half, its right half over its left along x = ½.
fn book() -> State {
    fold(&square(), &all(x_eq(0.5), [0.9, 0.5], Direction::Valley)).state
}

/// The book folded in half again, its top half down over its bottom along
/// y = ½ through both layers: four folds meet at the sheet's centre.
fn quartered() -> State {
    fold(&book(), &all(y_eq(0.5), [0.25, 0.9], Direction::Valley)).state
}

/// The letter of the parent's fold through the sheet point `p`.
fn letter_at(parent: &State, p: Point) -> Letter {
    match parent.crease_at(p).map(|c| c.kind) {
        Some(CreaseKind::Folded(letter)) => letter,
        other => panic!("{p:?}: {other:?}"),
    }
}

fn stretch(a: Point, b: Point, to: CollapseTo, angle: Option<f64>) -> CollapseCrease {
    CollapseCrease { a, b, to, angle }
}

fn new_crease(a: Point, b: Point, to: Letter, angle: Option<f64>) -> CollapseNewCrease {
    CollapseNewCrease { a, b, to, angle }
}

fn adding(new_creases: Vec<CollapseNewCrease>) -> CollapseNamed {
    CollapseNamed {
        new_creases,
        ..CollapseNamed::default()
    }
}

/// How the bridge's request reads an entry: through serde.
fn read_crease(value: serde_json::Value) -> Result<CollapseCrease, String> {
    serde_json::from_value(value).map_err(|e| e.to_string())
}

fn read_new_crease(value: serde_json::Value) -> Result<CollapseNewCrease, String> {
    serde_json::from_value(value).map_err(|e| e.to_string())
}

#[test]
fn an_entry_with_no_angle_is_spelled_as_before() {
    let crease = stretch([0.0, 0.0], [1.0, 1.0], CollapseTo::Mountain, None);
    assert_eq!(
        serde_json::to_string(&crease).unwrap_or_default(),
        r#"{"a":[0.0,0.0],"b":[1.0,1.0],"to":"mountain"}"#
    );
    let new = new_crease([0.0, 0.5], [1.0, 0.5], V, None);
    assert_eq!(
        serde_json::to_string(&new).unwrap_or_default(),
        r#"{"a":[0.0,0.5],"b":[1.0,0.5],"to":"valley"}"#
    );
    // And reads back as it was written.
    assert_eq!(
        read_crease(json!({ "a": [0.0, 0.0], "b": [1.0, 1.0], "to": "mountain" })),
        Ok(crease)
    );
}

#[test]
fn an_angle_short_of_flat_reads_and_is_written() {
    let crease =
        read_crease(json!({ "a": [0.0, 0.0], "b": [1.0, 1.0], "to": "valley", "angle": 90 }))
            .unwrap_or_else(|e| panic!("{e}"));
    assert_eq!(crease.angle, Some(90.0));
    assert_eq!(
        serde_json::to_string(&crease).unwrap_or_default(),
        r#"{"a":[0.0,0.0],"b":[1.0,1.0],"to":"valley","angle":90.0}"#
    );
    let new = read_new_crease(
        json!({ "a": [0.0, 0.5], "b": [1.0, 0.5], "to": "mountain", "angle": 0.5 }),
    )
    .unwrap_or_else(|e| panic!("{e}"));
    assert_eq!(new.angle, Some(0.5));
}

#[test]
fn an_angle_a_collapse_does_not_take_does_not_read() {
    let entry = |to: &str, angle: serde_json::Value| json!({ "a": [0.0, 0.0], "b": [1.0, 1.0], "to": to, "angle": angle });
    // No fold, a full fold, past either, a hair from either once rounded to
    // Edit's unit, and, with the kernel, what Edit's flat snap reads as a
    // full fold (1e-6°): without it there is no Edit to snap with.
    let mut refused = vec![
        json!(0),
        json!(180),
        json!(-1),
        json!(180.5),
        json!(0.00000004),
        json!(179.99999996),
        json!("90"),
    ];
    if cfg!(feature = "kernel") {
        refused.push(json!(179.9999995));
    }
    for angle in refused {
        assert!(
            read_crease(entry("valley", angle.clone())).is_err(),
            "{angle}"
        );
        let new = json!({ "a": [0.0, 0.5], "b": [1.0, 0.5], "to": "valley", "angle": angle });
        assert!(read_new_crease(new).is_err(), "{angle}");
    }
    // A crease left open folds nothing, so it takes no angle.
    assert!(read_crease(entry("open", json!(90))).is_err());
    // Just past Edit's flat snap is short of flat.
    assert!(read_crease(entry("valley", json!(179.999998))).is_ok());
    // A key an entry does not know.
    let unknown = json!({ "a": [0.0, 0.0], "b": [1.0, 1.0], "to": "valley", "angel": 90 });
    assert!(read_crease(unknown).is_err());
    let unknown = json!({ "a": [0.0, 0.5], "b": [1.0, 0.5], "to": "valley", "spatial": true });
    assert!(read_new_crease(unknown).is_err());
}

#[test]
fn an_entry_made_in_code_with_an_angle_it_does_not_take_is_refused() {
    let parent = book();
    let fold_line = |to: CollapseTo, angle: f64| {
        CollapseNamed::existing(&[stretch([0.5, 0.0], [0.5, 1.0], to, Some(angle))])
    };
    for angle in [0.0, 180.0, -10.0, 200.0, f64::NAN, f64::INFINITY] {
        assert_eq!(
            derive(&parent, &fold_line(CollapseTo::Valley, angle)),
            Err(CollapseRefusal::AngleInvalid {
                list: CollapseList::Creases,
                index: 0,
            }),
            "{angle}"
        );
    }
    assert_eq!(
        derive(&parent, &fold_line(CollapseTo::Open, 90.0)),
        Err(CollapseRefusal::AngleInvalid {
            list: CollapseList::Creases,
            index: 0,
        })
    );
    let named = adding(vec![
        new_crease([0.0, 0.25], [1.0, 0.25], V, Some(45.0)),
        new_crease([0.0, 0.75], [1.0, 0.75], V, Some(180.0)),
    ]);
    assert_eq!(
        derive(&parent, &named),
        Err(CollapseRefusal::AngleInvalid {
            list: CollapseList::NewCreases,
            index: 1,
        })
    );
    assert_eq!(
        CollapseRefusal::AngleInvalid {
            list: CollapseList::NewCreases,
            index: 1,
        }
        .code(),
        "collapse_angle_invalid"
    );
}

#[test]
fn entries_merge_at_one_angle_and_never_across_angles() {
    let parent = book();
    let derived = |new_creases| derive(&parent, &adding(new_creases));
    // Two halves of one line at one angle merge into one entry, its angle as
    // Edit's unit gives it back.
    let merged = derived(vec![
        new_crease([0.0, 0.25], [0.5, 0.25], M, Some(90.000_000_04)),
        new_crease([0.5, 0.25], [1.0, 0.25], M, Some(90.0)),
    ])
    .unwrap_or_else(|e| panic!("{e}"));
    assert_eq!(
        merged.named().new_creases,
        vec![new_crease([0.0, 0.25], [1.0, 0.25], M, Some(90.0))]
    );
    // At two angles, they stay two.
    let apart = derived(vec![
        new_crease([0.5, 0.25], [1.0, 0.25], M, Some(90.0)),
        new_crease([0.0, 0.25], [0.5, 0.25], M, Some(45.0)),
    ])
    .unwrap_or_else(|e| panic!("{e}"));
    assert_eq!(
        apart.named().new_creases,
        vec![
            new_crease([0.0, 0.25], [0.5, 0.25], M, Some(45.0)),
            new_crease([0.5, 0.25], [1.0, 0.25], M, Some(90.0)),
        ]
    );
    // Flat and short of flat are two angles too.
    let apart = derived(vec![
        new_crease([0.0, 0.25], [0.5, 0.25], M, None),
        new_crease([0.5, 0.25], [1.0, 0.25], M, Some(90.0)),
    ])
    .unwrap_or_else(|e| panic!("{e}"));
    assert_eq!(apart.named().new_creases.len(), 2);
    // Overlapping at two angles names one line twice.
    assert_eq!(
        derived(vec![
            new_crease([0.0, 0.25], [0.6, 0.25], M, Some(90.0)),
            new_crease([0.4, 0.25], [1.0, 0.25], M, Some(45.0)),
        ])
        .map(|d| d.named().clone()),
        Err(CollapseRefusal::CreaseTwice {
            list: CollapseList::NewCreases,
            index: 1,
            point: [0.5, 0.25],
        })
    );
}

#[test]
fn two_stretches_of_one_crease_at_two_angles_name_it_twice() {
    let parent = book();
    let named = CollapseNamed::existing(&[
        stretch([0.5, 0.0], [0.5, 0.6], CollapseTo::Valley, Some(90.0)),
        stretch([0.5, 0.4], [0.5, 1.0], CollapseTo::Valley, Some(45.0)),
    ]);
    // Named at the middle of the second stretch's part of the crease, as
    // two letters on one crease are.
    assert_eq!(
        derive(&parent, &named).map(|d| d.named().clone()),
        Err(CollapseRefusal::CreaseTwice {
            list: CollapseList::Creases,
            index: 1,
            point: [0.5, 0.7],
        })
    );
    // At one angle they are one stretch.
    let named = CollapseNamed::existing(&[
        stretch([0.5, 0.0], [0.5, 0.6], CollapseTo::Valley, Some(90.0)),
        stretch([0.5, 0.4], [0.5, 1.0], CollapseTo::Valley, Some(90.0)),
    ]);
    let derived = derive(&parent, &named).unwrap_or_else(|e| panic!("{e}"));
    assert_eq!(
        derived.named().creases,
        vec![stretch(
            [0.5, 0.0],
            [0.5, 1.0],
            CollapseTo::Valley,
            Some(90.0)
        )]
    );
}

#[test]
fn a_letter_with_an_angle_derives_a_fold_short_of_flat() {
    let parent = book();
    let quarter = |letter| ImportKind::Folded {
        letter,
        magnitude: QUARTER,
    };
    // The book's own valley, opened to 90°: the one piece changed, which the
    // Collapse touches.
    let opened = CollapseNamed::existing(&[stretch(
        [0.5, 0.0],
        [0.5, 1.0],
        CollapseTo::Valley,
        Some(90.0),
    )]);
    let derived = derive(&parent, &opened).unwrap_or_else(|e| panic!("{e}"));
    let changed: Vec<ImportKind> = derived.changed().iter().map(|s| s.kind).collect();
    assert_eq!(changed, vec![quarter(V)]);
    assert!(
        derived
            .input()
            .segments
            .iter()
            .any(|s| s.kind == quarter(V))
    );
    assert!(derived.touches([0.5, 0.5]));
    // The same letter with no angle changes nothing.
    let same =
        CollapseNamed::existing(&[stretch([0.5, 0.0], [0.5, 1.0], CollapseTo::Valley, None)]);
    let derived = derive(&parent, &same).unwrap_or_else(|e| panic!("{e}"));
    assert!(derived.changed().is_empty());
    // A new fold carries its angle; one with none is a full fold.
    let named = adding(vec![
        new_crease([0.0, 0.25], [1.0, 0.25], M, Some(90.0)),
        new_crease([0.0, 0.75], [1.0, 0.75], V, None),
    ]);
    let derived = derive(&parent, &named).unwrap_or_else(|e| panic!("{e}"));
    let kinds: Vec<ImportKind> = derived.new_folds().map(|s| s.kind).collect();
    assert_eq!(kinds, vec![quarter(M), ImportKind::Valley]);
    // A crease mark folded at an angle is a fold short of flat of its own.
    let marked = imported(&[
        ([0.5, 0.0], [0.5, 1.0], ImportKind::Valley),
        (
            [0.0, 0.75],
            [1.0, 0.75],
            ImportKind::CreaseMark { letter: V },
        ),
    ]);
    let named = CollapseNamed::existing(&[stretch(
        [0.0, 0.75],
        [1.0, 0.75],
        CollapseTo::Mountain,
        Some(90.0),
    )]);
    let derived = derive(&marked, &named).unwrap_or_else(|e| panic!("{e}"));
    let kinds: Vec<ImportKind> = derived.folded_marks().iter().map(|s| s.kind).collect();
    assert_eq!(kinds, vec![quarter(M)]);
}

#[test]
fn collapses_own_check_leaves_a_vertex_an_open_fold_meets_to_the_gate() {
    let parent = quartered();
    let (left, right) = ([0.25, 0.5], [0.75, 0.5]);
    // Both layers folded down together: their halves of y = ½ fold with
    // opposite letters from the sheet's front.
    assert_ne!(letter_at(&parent, left), letter_at(&parent, right));
    let to = |letter| match letter {
        Letter::Mountain => CollapseTo::Mountain,
        Letter::Valley => CollapseTo::Valley,
    };
    let same = to(letter_at(&parent, left));
    // The right half given the left's letter: four folds of one letter meet
    // at the centre, which no flat fold has.
    let both = |angle| {
        CollapseNamed::existing(&[
            stretch([0.0, 0.5], [0.5, 0.5], same, angle),
            stretch([0.5, 0.5], [1.0, 0.5], same, None),
        ])
    };
    match Collapsing::new(&parent, &both(None)) {
        Err(CollapseError::Refused(CollapseRefusal::NotFlatAtVertex { rule, point })) => {
            assert_eq!(rule, VertexRule::Maekawa);
            assert_eq!(point, [0.5, 0.5]);
        }
        other => panic!("{:?}", other.map(|c| c.named().clone())),
    }
    // With the left half open part way, flat rules do not hold there:
    // whatever refuses it, Collapse's own check does not.
    let refused = Collapsing::new(&parent, &both(Some(90.0))).map(|c| c.named().clone());
    assert!(
        !matches!(
            refused,
            Err(CollapseError::Refused(
                CollapseRefusal::NotFlatAtVertex { .. }
            ))
        ),
        "{refused:?}"
    );
}

/// Landing in 3D: through Edit's gate, as Import CP lands a pattern with
/// angles.
#[cfg(feature = "kernel")]
mod in_3d {
    use oristudio_cp::folding3d::Fold3dGivenOrder;
    use oristudio_fold::collapse::derive;
    use oristudio_fold::complete::CompletionLimits;
    use oristudio_fold::spatial::Pose;
    use oristudio_fold::{
        CollapseHold, CollapseLanded, CollapseNamed, CollapseNewMark, CollapseTo, Collapsing,
        Direction, ImportRefusal, ImportTarget, Imported, Letter, OrderSource, Ordered3d,
        SpatialState, State, collapse, spatial_order_witnesses,
    };

    use super::support::{NUDGED_AT, all, fold, nudged, precrease, x_eq};
    use super::{adding, book, letter_at, new_crease, quartered, square, stretch};

    /// The book's fold opened to `degrees`, its letter kept.
    fn opened(degrees: f64) -> CollapseNamed {
        CollapseNamed::existing(&[stretch(
            [0.5, 0.0],
            [0.5, 1.0],
            CollapseTo::Valley,
            Some(degrees),
        )])
    }

    /// The quartered sheet's second fold, y = ½ through both layers, opened
    /// to `degrees` on both halves, each keeping its letter: the doubled
    /// paper's bottom half stays on the table, its top half stands up, each
    /// still two layers.
    fn half_opened(parent: &State, degrees: f64) -> CollapseNamed {
        let to = |p| match letter_at(parent, p) {
            Letter::Mountain => CollapseTo::Mountain,
            Letter::Valley => CollapseTo::Valley,
        };
        CollapseNamed::existing(&[
            stretch([0.0, 0.5], [0.5, 0.5], to([0.25, 0.5]), Some(degrees)),
            stretch([0.5, 0.5], [1.0, 0.5], to([0.75, 0.5]), Some(degrees)),
        ])
    }

    fn collapsing(parent: &State, named: &CollapseNamed, hold: CollapseHold) -> Collapsing {
        Collapsing::holding(parent, named, hold).unwrap_or_else(|e| panic!("collapse refused: {e}"))
    }

    /// A 3D Collapse ordered as its preview orders it.
    fn ordered(parent: &State, collapsing: &Collapsing) -> Ordered3d {
        collapsing
            .ordered(parent, &CompletionLimits::default(), None)
            .unwrap_or_else(|| panic!("the collapse lands flat"))
            .unwrap_or_else(|e| panic!("{} {e}", e.code()))
    }

    /// The state a Collapse lands at the order its preview takes.
    fn landed(parent: &State, named: &CollapseNamed, hold: CollapseHold) -> SpatialState {
        ordered(parent, &collapsing(parent, named, hold)).state
    }

    /// The square precreased along x = ¾, then folded along x = 0.45, its
    /// right side over its left: a left face of 0.45 of the sheet, and two
    /// right ones of 0.3 and 0.25.
    fn uneven_book() -> State {
        let creased = precrease(&square(), &all(x_eq(0.75), [0.9, 0.5], Direction::Valley)).state;
        fold(&creased, &all(x_eq(0.45), [0.9, 0.5], Direction::Valley)).state
    }

    /// The uneven book's fold opened to `degrees`, its letter kept.
    fn uneven_opened(parent: &State, degrees: f64) -> CollapseNamed {
        let to = match letter_at(parent, [0.45, 0.5]) {
            Letter::Mountain => CollapseTo::Mountain,
            Letter::Valley => CollapseTo::Valley,
        };
        CollapseNamed::existing(&[stretch([0.45, 0.0], [0.45, 1.0], to, Some(degrees))])
    }

    /// Whether the paper at sheet point `p` is where `parent` has it.
    fn keeps_its_place(parent: &State, state: &SpatialState, p: [f64; 2]) -> bool {
        let was = parent
            .face_at(p)
            .and_then(|f| parent.isometry(f))
            .unwrap_or_else(|| panic!("no face at {p:?} before"));
        let is = state
            .face_at(p)
            .and_then(|f| state.pose(f))
            .unwrap_or_else(|| panic!("no face at {p:?}"));
        let was = Pose::embed(&was);
        let entries =
            |pose: &Pose| -> Vec<f64> { pose.r.iter().flatten().chain(&pose.t).copied().collect() };
        entries(&was)
            .iter()
            .zip(entries(&is))
            .all(|(a, b)| (a - b).abs() < 1e-9)
    }

    /// Whether `f` lies on `g`'s front side in the flat `state`, faces named
    /// by sheet points.
    fn on_front_flat(state: &State, f: [f64; 2], g: [f64; 2]) -> bool {
        let face = |p| {
            state
                .face_at(p)
                .unwrap_or_else(|| panic!("no face at {p:?}"))
        };
        let (f, g) = (face(f), face(g));
        let above = state.order().above(f, g) == Some(true);
        above == state.front_up(g).unwrap_or_else(|| panic!("no side"))
    }

    /// A stored Collapse replayed, landing in 3D.
    fn replayed(
        parent: &State,
        named: &CollapseNamed,
        held_at: Option<[f64; 2]>,
        state: &SpatialState,
    ) -> SpatialState {
        let stored = spatial_order_witnesses(state).unwrap_or_else(|| panic!("witnesses"));
        match collapse(
            parent,
            named,
            held_at,
            &stored,
            &CompletionLimits::default(),
        ) {
            Ok(Ok(CollapseLanded::Spatial(replayed))) => replayed,
            Ok(Ok(CollapseLanded::Flat(_))) => panic!("the replay lands flat"),
            Ok(Err(broken)) => panic!("broken: {broken}"),
            Err(refused) => panic!("refused: {refused}"),
        }
    }

    #[test]
    fn a_book_opened_to_ninety_degrees_lands_in_3d_and_replays_identically() {
        let parent = book();
        let state = landed(&parent, &opened(90.0), CollapseHold::Root);
        let parts = state.parts();
        assert_eq!(parts.open.len(), 1);
        let (edge, angle) = parts
            .open
            .iter()
            .next()
            .map(|(e, a)| (*e, *a))
            .unwrap_or_else(|| panic!("no crease open"));
        assert!((angle.degrees() - 90.0).abs() < 1e-9, "{}", angle.degrees());
        // The crease it opened is the Collapse's; the border keeps 0.
        let step = parent.step() + 1;
        assert_eq!(parts.step, step);
        for crease in &parts.creases {
            let want = if crease.id == edge { step } else { 0 };
            assert_eq!(crease.made_at, want, "{crease:?}");
        }
        // Replayed from what its step stores, with no search.
        let replayed = replayed(&parent, &opened(90.0), None, &state);
        assert_eq!(replayed.parts(), state.parts());
    }

    #[test]
    fn new_marks_land_in_3d_made_at_the_collapse() {
        let parent = book();
        let named = CollapseNamed {
            new_marks: vec![CollapseNewMark {
                a: [0.0, 0.25],
                b: [1.0, 0.25],
                letter: Letter::Mountain,
            }],
            ..opened(45.0)
        };
        let state = landed(&parent, &named, CollapseHold::Root);
        let marks = &state.parts().marks;
        assert!(!marks.is_empty());
        for mark in marks {
            assert_eq!(mark.made_at, parent.step() + 1);
            assert_eq!(mark.letter, Letter::Mountain);
            assert!((mark.a[1] - 0.25).abs() < 1e-12 && (mark.b[1] - 0.25).abs() < 1e-12);
        }
        let replayed = replayed(&parent, &named, None, &state);
        assert_eq!(replayed.parts(), state.parts());
    }

    /// Two layers on the table and two standing, a pair in each plane, are on
    /// the sides they are on in the flat `state`.
    fn assert_stacked_as(ordered: &Ordered3d, state: &State) {
        let stored = spatial_order_witnesses(&ordered.state).unwrap_or_else(|| panic!("witnesses"));
        assert_eq!(stored.orders.len(), 2, "{stored:?}");
        for &(f, g, s) in &stored.orders {
            let (f, g) = (stored.faces[f as usize], stored.faces[g as usize]);
            assert_eq!(s == 1, on_front_flat(state, f, g), "{f:?} {g:?}");
        }
    }

    #[test]
    fn opened_paper_keeps_the_layers_it_has() {
        let parent = quartered();
        let named = half_opened(&parent, 90.0);
        let ordered = ordered(&parent, &collapsing(&parent, &named, CollapseHold::Root));
        assert_eq!((ordered.source, ordered.others), (OrderSource::Kept, false));
        assert_stacked_as(&ordered, &parent);
        // It replays from what its step stores.
        let replayed = replayed(&parent, &named, None, &ordered.state);
        assert_eq!(replayed.parts(), ordered.state.parts());
    }

    #[test]
    fn paper_with_no_layers_yet_is_stacked_as_the_same_collapse_folds_flat() {
        // The sheet folded in half and across, the second fold to `degrees`.
        let parent = square();
        let named = |degrees| {
            adding(vec![
                new_crease([0.5, 0.0], [0.5, 1.0], Letter::Valley, None),
                new_crease([0.0, 0.5], [0.5, 0.5], Letter::Valley, degrees),
                new_crease([0.5, 0.5], [1.0, 0.5], Letter::Mountain, degrees),
            ])
        };
        let raised = collapsing(&parent, &named(Some(90.0)), CollapseHold::Root);
        let ordered = ordered(&parent, &raised);
        // The flat twin's order, taken by the gate: no search.
        assert_eq!(
            (ordered.source, ordered.others),
            (OrderSource::Carried, false)
        );
        let flat = collapsing(&parent, &named(None), CollapseHold::Root);
        let flat = flat.flat().unwrap_or_else(|| panic!("lands in 3D"));
        let order = flat
            .complete(&CompletionLimits::default())
            .unwrap_or_else(|e| panic!("{} {e}", e.code()))
            .first()
            .unwrap_or_else(|| panic!("no order"));
        let twin = flat
            .state(order)
            .unwrap_or_else(|e| panic!("{} {e}", e.code()));
        assert_stacked_as(&ordered, &twin);
    }

    #[test]
    fn a_carried_order_the_gate_refuses_falls_through_to_the_search() {
        let parent = quartered();
        let collapsing = collapsing(&parent, &half_opened(&parent, 90.0), CollapseHold::Root);
        let carried = ordered(&parent, &collapsing).state;
        let Imported::Spatial(spatial) = collapsing.imported() else {
            panic!("the collapse lands flat");
        };
        // Every pair on the side its letter does not fold it to.
        let stored = spatial_order_witnesses(&carried).unwrap_or_else(|| panic!("witnesses"));
        let flipped = Fold3dGivenOrder {
            faces: stored.faces.iter().map(|&p| spatial.to_input(p)).collect(),
            orders: stored.orders.iter().map(|&(f, g, s)| (f, g, -s)).collect(),
            cells: Vec::new(),
        };
        assert!(spatial.with_carried(&flipped).is_err());
        let searched = spatial
            .ordered(&[flipped], None, None)
            .unwrap_or_else(|e| panic!("{} {e}", e.code()));
        assert_eq!(searched.source, OrderSource::Searched);
        // The letters leave one order, so the search finds the twin's.
        assert_eq!(searched.state.parts(), carried.parts());
    }

    #[test]
    fn a_crease_opened_part_way_parts_the_pieces_and_the_pinned_one_keeps_its_place() {
        let parent = uneven_book();
        let named = uneven_opened(&parent, 90.0);
        let (left, right, far) = ([0.225, 0.5], [0.6, 0.5], [0.875, 0.5]);
        for (pin, moved) in [(left, right), (right, left)] {
            let collapsing = collapsing(&parent, &named, CollapseHold::At(pin));
            assert_eq!(collapsing.held(), Some(pin));
            // Read flat, the fold opened part way would leave every face in
            // one piece: none of them moves folded flat.
            let pieces = collapsing
                .pieces(&parent)
                .unwrap_or_else(|| panic!("pieces"));
            assert_eq!(pieces.pieces.len(), 2, "{pieces:?}");
            let piece_of = |p: [f64; 2]| {
                pieces
                    .pieces
                    .iter()
                    .position(|piece| piece.iter().any(|q| (q[0] - p[0]).abs() < 0.1))
            };
            assert_eq!(piece_of(pin), Some(pieces.held));
            assert_eq!(piece_of(right), piece_of(far));
            assert_ne!(piece_of(left), piece_of(right));
            let state = ordered(&parent, &collapsing).state;
            assert!(keeps_its_place(&parent, &state, pin));
            assert!(!keeps_its_place(&parent, &state, moved));
            // It replays holding the same paper.
            let replayed = replayed(&parent, &named, collapsing.held(), &state);
            assert_eq!(replayed.parts(), state.parts());
        }
    }

    #[test]
    fn with_no_pin_the_most_paper_is_read_from_the_poses() {
        let parent = uneven_book();
        let named = uneven_opened(&parent, 90.0);
        let collapsing = collapsing(&parent, &named, CollapseHold::MostPaper);
        // The right side, 0.55 of the sheet in two faces, outweighs the left
        // face of 0.45: its larger face holds still. Read flat, the sheet
        // would be one piece, held at its largest face, on the left.
        let held = collapsing.held().unwrap_or_else(|| panic!("a point"));
        assert!(
            (held[0] - 0.6).abs() < 1e-9 && (held[1] - 0.5).abs() < 1e-9,
            "{held:?}"
        );
        let pieces = collapsing
            .pieces(&parent)
            .unwrap_or_else(|| panic!("pieces"));
        assert_eq!(pieces.pieces.len(), 2);
        assert_eq!(pieces.pieces[pieces.held].len(), 2);
        let state = ordered(&parent, &collapsing).state;
        assert!(keeps_its_place(&parent, &state, [0.6, 0.5]));
        assert!(keeps_its_place(&parent, &state, [0.875, 0.5]));
        assert!(!keeps_its_place(&parent, &state, [0.225, 0.5]));
        // Its step keeps the point, which replays holding the same paper.
        let replayed = replayed(&parent, &named, Some(held), &state);
        assert_eq!(replayed.parts(), state.parts());
    }

    #[test]
    fn a_vertex_off_exact_the_collapse_does_not_touch_is_trusted_and_import_cp_still_refuses_it() {
        // The parent landed flat with a vertex Edit's flat rules refuse;
        // the Collapse folds a corner it never touches to 90°.
        let parent = nudged();
        let named = adding(vec![new_crease(
            [0.8, 1.0],
            [1.0, 0.8],
            Letter::Valley,
            Some(90.0),
        )]);
        let derived = derive(&parent, &named).unwrap_or_else(|e| panic!("{e}"));
        assert!(!derived.touches(NUDGED_AT));
        // Import CP of the same pattern trusts nothing: Edit's gate refuses
        // the vertex.
        match Imported::new(&derived.input(), ImportTarget::After(&parent)) {
            Err(ImportRefusal::NotFoldable3d { points, .. }) => {
                assert!(
                    points.iter().any(|p| (p[0] - NUDGED_AT[0]).abs() < 1e-6
                        && (p[1] - NUDGED_AT[1]).abs() < 1e-6),
                    "{points:?}"
                );
            }
            other => panic!("{:?}", other.map(|i| i.summary().clone())),
        }
        // The Collapse trusts it, as its parent landed it, and lands; its
        // step replays.
        let state = landed(&parent, &named, CollapseHold::Root);
        assert_eq!(state.parts().open.len(), 1);
        let replayed = replayed(&parent, &named, None, &state);
        assert_eq!(replayed.parts(), state.parts());
    }
}
