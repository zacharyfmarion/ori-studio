//! Import CP of a crease pattern with fold angles
//! (`implementation-plans/fold-3d-folds.md`, Import CP of a pattern with
//! fold angles; owner, 2026-11-30: "Yes, add it"):
//!
//! - **Reading.** A mountain or valley at 180° (or with no angle), or at a
//!   magnitude Edit's flat snap reads as 180°, imports as it always did; at
//!   0° it is a precrease; strictly between, the pattern lands as a 3D state
//!   ([`Imported::Spatial`]). Two angles on one stretch are two creases, and
//!   refused as any two kinds are. The flat-only call refuses a 3D pattern.
//! - **The state** is the 3D constructor's: the pattern of a 3D state,
//!   imported after that state, lands the same state.
//! - **The order**, in its order of preference: the one the source carries
//!   (taken even when Edit's search could not run), the empty one when no
//!   paper stacks, Edit's own search, and otherwise a refusal that says why
//!   (`gave_up` past its deadline, `none` or `refused` when no order folds).
//! - **Replay** lands the stored order with no search, and a stored order
//!   that no longer names faces, or that the gate refuses, is broken.
//! - **Refusals**: angles whose creases do not close around a vertex.
//!
//! Every 3D state is checked by the thick-layer oracle and its scene's
//! payload (`spatial_support::realised`).

#![cfg(feature = "kernel")]

mod payload;
mod spatial_support;
mod support;
mod thick;

use oristudio_cp::folding3d::Fold3dGivenOrder;
use oristudio_fold::complete::Deadline;
use oristudio_fold::spatial::Vec3;
use oristudio_fold::{
    Broken, BrokenWitness, CreaseKind, CreasePatternInput, FoldParent, ImportKind, ImportRefusal,
    ImportSegment, ImportSpace, ImportSummary, ImportTarget, Imported, ImportedPattern,
    ImportedSpatial, Letter, NoOrder3dWhy, OrderSource, Sheet, Side, SpatialFold, SpatialState,
    StartSide, State, WitnessOrder, spatial_order_witnesses,
};
use spatial_support::{folded, near, raised_half, realised, spatial, square, turn};
use support::{Point, all, fold, x_eq, y_eq};

use Letter::{Mountain, Valley};

/// Edit's 180° in its 1e-7° unit.
const FULL: u32 = 1_800_000_000;

fn degrees(d: f64) -> u32 {
    (d * 1e7).round() as u32
}

/// The square folded in half along x = 0.5, the right half over the left:
/// two layers.
fn book() -> State {
    fold(
        &square(),
        &all(x_eq(0.5), [0.75, 0.5], oristudio_fold::Direction::Valley),
    )
    .state
}

/// The book with its upper half, both layers, raised to 90° about y = 0.5:
/// two planes, each with two layers stacked, so two pairs to order.
fn raised_book() -> SpatialState {
    let book = book();
    let op = SpatialFold::new([0.25, 0.75], y_eq(0.5), Side::Positive, Valley, turn(90.0));
    let state = spatial(
        folded(FoldParent::Flat(&book), &op, "the book raised"),
        "the book raised",
    );
    assert_eq!(
        state.parts().order.len(),
        2,
        "the book raised stacks two pairs"
    );
    state
}

/// A 3D state's pattern, imported after the state itself: the root lands
/// where it lay.
fn imported_after(state: &SpatialState) -> ImportedSpatial {
    let input = CreasePatternInput::of_spatial(state);
    match Imported::new(&input, ImportTarget::AfterSpatial { state, up: None }) {
        Ok(Imported::Spatial(pattern)) => *pattern,
        Ok(Imported::Flat(_)) => panic!("a pattern with open creases landed flat"),
        Err(refusal) => panic!("{}: {refusal}", refusal.code()),
    }
}

/// A deadline that has already passed.
fn expired() -> Deadline {
    fn zero() -> f64 {
        0.0
    }
    Deadline {
        now_ms: zero,
        at_ms: -1.0,
    }
}

/// The two states hold the same paper: the same creases with the same
/// angles and marks, every face where the other puts it, and the same side
/// for every ordered pair, faces named by their centroids.
fn same_state(a: &SpatialState, b: &SpatialState, case: &str) {
    let spelled = |state: &SpatialState| {
        let mut segments: Vec<String> = CreasePatternInput::of_spatial(state)
            .segments
            .iter()
            .map(|s| {
                let key = |p: Point| ((p[0] * 1e9).round() as i64, (p[1] * 1e9).round() as i64);
                let (from, to) = (key(s.from), key(s.to));
                let (from, to) = if from <= to { (from, to) } else { (to, from) };
                format!("{from:?}{to:?}{:?}", s.kind)
            })
            .collect();
        segments.sort();
        segments
    };
    assert_eq!(spelled(a), spelled(b), "{case}: the creases");
    let sides = |state: &SpatialState| -> Vec<String> {
        let stored = spatial_order_witnesses(state).unwrap_or_else(|| panic!("{case}"));
        let key = |p: Point| ((p[0] * 1e9).round() as i64, (p[1] * 1e9).round() as i64);
        let mut sides: Vec<String> = stored
            .orders
            .iter()
            .map(|&(f, g, s)| {
                let (f, g) = (key(stored.faces[f as usize]), key(stored.faces[g as usize]));
                // One spelling per pair: the smaller witness first, the sign
                // read from it (sides of faces in one plane reverse with
                // their facing, which both states share).
                if f <= g {
                    format!("{f:?}{g:?}{s}")
                } else {
                    let same = facing(state, g) == facing(state, f);
                    let s = if same { -s } else { s };
                    format!("{g:?}{f:?}{s}")
                }
            })
            .collect();
        sides.sort();
        sides
    };
    assert_eq!(sides(a), sides(b), "{case}: the order");
    for x in [0.05, 0.15, 0.35, 0.45, 0.55, 0.65, 0.85, 0.95] {
        for y in [0.05, 0.15, 0.35, 0.45, 0.55, 0.65, 0.85, 0.95] {
            let (pa, pb) = (a.image_of([x, y]), b.image_of([x, y]));
            match (pa, pb) {
                (Some(pa), Some(pb)) => {
                    assert!(near(pa, pb, 1e-9), "{case}: ({x}, {y}) {pa:?} {pb:?}")
                }
                (None, None) => {}
                other => panic!("{case}: ({x}, {y}) lies in a face of one only: {other:?}"),
            }
        }
    }
}

/// The normal of the face at a centroid key, as integers of 1e-9.
fn facing(state: &SpatialState, (x, y): (i64, i64)) -> Vec3 {
    let p = [x as f64 / 1e9, y as f64 / 1e9];
    let f = state
        .face_at(p)
        .and_then(|id| state.face_position(id))
        .unwrap_or_else(|| panic!("no face at {p:?}"));
    let n = state.poses()[f].normal();
    n.map(|c| c.round())
}

fn segment(from: Point, to: Point, kind: ImportKind) -> ImportSegment {
    ImportSegment { from, to, kind }
}

fn border(width: f64, height: f64) -> Vec<ImportSegment> {
    let c = [[0.0, 0.0], [width, 0.0], [width, height], [0.0, height]];
    (0..4)
        .map(|i| segment(c[i], c[(i + 1) % 4], ImportKind::Border))
        .collect()
}

fn input(segments: Vec<ImportSegment>) -> CreasePatternInput {
    CreasePatternInput {
        space: ImportSpace::Sheet,
        segments,
    }
}

/// The unit square with one crease down x = 0.5 of `kind`.
fn halves(kind: ImportKind) -> CreasePatternInput {
    let mut segments = border(1.0, 1.0);
    segments.push(segment([0.5, 0.0], [0.5, 1.0], kind));
    input(segments)
}

fn empty() -> ImportTarget<'static> {
    ImportTarget::Empty {
        start: StartSide::Front,
    }
}

// ---------------------------------------------------------------------------
// Reading
// ---------------------------------------------------------------------------

#[test]
fn a_crease_at_180_or_at_0_imports_flat_as_before() {
    let plain = ImportedPattern::new(&halves(ImportKind::Valley), empty())
        .unwrap_or_else(|e| panic!("{e}"));
    // At 180° exactly, and where Edit's flat snap reads 180°.
    for magnitude in [FULL, FULL - 5] {
        let read = halves(ImportKind::Folded {
            letter: Valley,
            magnitude,
        });
        let Ok(Imported::Flat(pattern)) = Imported::new(&read, empty()) else {
            panic!("{magnitude}: not flat");
        };
        assert_eq!(pattern.summary(), plain.summary(), "{magnitude}");
        assert_eq!(
            format!("{:?}", pattern.unordered().parts()),
            format!("{:?}", plain.unordered().parts()),
            "{magnitude}"
        );
    }
    // At 0° it is a precrease remembering its letter: nothing folds.
    let flat = Imported::new(
        &halves(ImportKind::Folded {
            letter: Mountain,
            magnitude: 0,
        }),
        empty(),
    );
    let Ok(Imported::Flat(pattern)) = flat else {
        panic!("a crease at 0° is no 3D state");
    };
    assert_eq!(
        (pattern.summary().precreases, pattern.summary().mountains),
        (1, 0)
    );
    // A flat summary says nothing of open creases.
    let summary = serde_json::to_value(plain.summary()).unwrap_or_default();
    assert!(summary.get("open").is_none(), "{summary}");
}

#[test]
fn a_crease_short_of_flat_lands_in_3d_and_the_flat_call_refuses_it() {
    let raised = halves(ImportKind::Folded {
        letter: Valley,
        magnitude: degrees(90.0),
    });
    assert_eq!(
        ImportedPattern::new(&raised, empty())
            .err()
            .map(|e| e.code()),
        Some("import_folds_in_3d")
    );
    let Ok(Imported::Spatial(pattern)) = Imported::new(&raised, empty()) else {
        panic!("not in 3D");
    };
    let summary = pattern.summary();
    assert_eq!((summary.valleys, summary.open, summary.faces), (1, 1, 2));
    let ordered = pattern
        .ordered(&[], None, None)
        .unwrap_or_else(|e| panic!("{e}"));
    // No paper stacks: the empty order, with no search.
    assert_eq!(
        (ordered.source, ordered.others),
        (OrderSource::Unstacked, false)
    );
    realised(&ordered.state, "the halves at 90°");
    let open: Vec<u32> = ordered
        .state
        .parts()
        .open
        .values()
        .map(|a| a.units())
        .collect();
    assert_eq!(open, [degrees(90.0)]);
}

#[test]
fn two_angles_on_one_stretch_are_two_creases_and_refused() {
    let mut segments = halves(ImportKind::Folded {
        letter: Valley,
        magnitude: degrees(90.0),
    })
    .segments;
    segments.push(segment(
        [0.5, 0.0],
        [0.5, 1.0],
        ImportKind::Folded {
            letter: Valley,
            magnitude: degrees(45.0),
        },
    ));
    assert_eq!(
        Imported::new(&input(segments), empty())
            .err()
            .map(|e| e.code()),
        Some("import_conflicting_creases")
    );
    // One angle drawn twice is one crease.
    let mut twice = halves(ImportKind::Folded {
        letter: Valley,
        magnitude: degrees(90.0),
    })
    .segments;
    twice.push(segment(
        [0.5, 1.0],
        [0.5, 0.0],
        ImportKind::Folded {
            letter: Valley,
            magnitude: degrees(90.0),
        },
    ));
    let Ok(Imported::Spatial(pattern)) = Imported::new(&input(twice), empty()) else {
        panic!("not in 3D");
    };
    assert_eq!(pattern.summary().open, 1);
}

/// Whether a pattern lands in 3D is decided once, by its arranged edges: a
/// crease short of flat that the arrangement drops — along the border, which
/// wins, or shorter than the tolerance — folds nothing. The pattern imports
/// flat exactly as it does without that crease, its unassigned crease folded
/// with the letter the order decides, not read as a 3D pattern's precrease.
#[test]
fn a_crease_short_of_flat_that_the_arrangement_drops_imports_flat_as_without_it() {
    // A valley down the middle and a crease across it with no letter: two
    // stretches, each folded with the letter the order decides.
    let mut plain = halves(ImportKind::Valley).segments;
    plain.push(segment(
        [0.0, 0.5],
        [1.0, 0.5],
        ImportKind::Unassigned { hint: None },
    ));
    let without =
        ImportedPattern::new(&input(plain.clone()), empty()).unwrap_or_else(|e| panic!("{e}"));
    assert_eq!(
        (
            without.summary().unknown_letters,
            without.summary().precreases
        ),
        (2, 0)
    );
    let open = |from: Point, to: Point| {
        segment(
            from,
            to,
            ImportKind::Folded {
                letter: Valley,
                magnitude: degrees(90.0),
            },
        )
    };
    for (case, extra) in [
        ("along the border", open([0.0, 0.0], [1.0, 0.0])),
        ("along part of the border", open([0.25, 1.0], [0.75, 1.0])),
        (
            "shorter than the tolerance",
            open([0.25, 0.25], [0.25, 0.25]),
        ),
    ] {
        let mut segments = plain.clone();
        segments.push(extra);
        let segments = input(segments);
        let Ok(Imported::Flat(pattern)) = Imported::new(&segments, empty()) else {
            panic!("{case}: not flat");
        };
        assert_eq!(
            format!("{:?}", pattern.unordered().parts()),
            format!("{:?}", without.unordered().parts()),
            "{case}"
        );
        // The same summary, but for the crease's pieces dropped.
        let but_dropped = |summary: &ImportSummary| ImportSummary {
            dropped: 0,
            ..summary.clone()
        };
        assert_eq!(
            but_dropped(pattern.summary()),
            but_dropped(without.summary()),
            "{case}"
        );
        assert!(
            pattern.summary().dropped > without.summary().dropped,
            "{case}"
        );
        // The flat-only call takes it too.
        assert!(ImportedPattern::new(&segments, empty()).is_ok(), "{case}");
    }
}

/// In a pattern that lands in 3D, an unassigned crease with no letter does
/// not fold, as Edit's 3D fold leaves it: a precrease remembering a valley,
/// never a crease folded flat whose letter an order decides.
#[test]
fn in_a_3d_pattern_an_unassigned_crease_is_a_precrease() {
    let mut segments = halves(ImportKind::Folded {
        letter: Valley,
        magnitude: degrees(90.0),
    })
    .segments;
    segments.push(segment(
        [0.25, 0.0],
        [0.25, 1.0],
        ImportKind::Unassigned { hint: None },
    ));
    let Ok(Imported::Spatial(pattern)) = Imported::new(&input(segments), empty()) else {
        panic!("not in 3D");
    };
    let summary = pattern.summary();
    assert_eq!(
        (
            summary.valleys,
            summary.open,
            summary.precreases,
            summary.unknown_letters
        ),
        (1, 1, 1, 0)
    );
    let ordered = pattern
        .ordered(&[], None, None)
        .unwrap_or_else(|e| panic!("{e}"));
    realised(&ordered.state, "a precrease beside a crease at 90°");
    let parts = ordered.state.parts();
    let at_quarter: Vec<CreaseKind> = parts
        .creases
        .iter()
        .filter(|c| {
            c.vertices
                .iter()
                .all(|v| (parts.vertices[v.0 as usize][0] - 0.25).abs() < 1e-9)
        })
        .map(|c| c.kind)
        .collect();
    assert_eq!(at_quarter, [CreaseKind::Flat(Valley)]);
    // It does not fold: the strips either side lie in one plane.
    let plane = |p: Point| {
        let id = ordered.state.face_at(p).unwrap_or_else(|| unreachable!());
        let f = ordered
            .state
            .face_position(id)
            .unwrap_or_else(|| unreachable!());
        ordered.state.plane_of()[f]
    };
    assert_eq!(plane([0.1, 0.5]), plane([0.4, 0.5]));
    assert_ne!(plane([0.1, 0.5]), plane([0.75, 0.5]));
}

#[test]
fn angles_that_do_not_close_around_a_vertex_are_refused() {
    // Both midlines raised to 90°: no rigid sheet folds two straight lines
    // at once through one vertex.
    let mut segments = border(1.0, 1.0);
    for (a, b) in [([0.5, 0.0], [0.5, 1.0]), ([0.0, 0.5], [1.0, 0.5])] {
        segments.push(segment(
            a,
            b,
            ImportKind::Folded {
                letter: Valley,
                magnitude: degrees(90.0),
            },
        ));
    }
    match Imported::new(&input(segments), empty()) {
        Err(ImportRefusal::NotFoldable3d { reason, points }) => {
            assert!(!reason.is_empty());
            assert!(!points.is_empty(), "{reason}: names where");
        }
        Err(other) => panic!("{}: {other}", other.code()),
        Ok(_) => panic!("folded"),
    }
}

// ---------------------------------------------------------------------------
// The state and its order
// ---------------------------------------------------------------------------

#[test]
fn a_3d_states_pattern_imported_after_it_is_the_same_state() {
    for (letter, d) in [(Valley, 90.0), (Mountain, 45.0), (Valley, 135.0)] {
        let case = format!("the right half at {d}° as a {letter:?}");
        let original = raised_half(letter, d);
        let pattern = imported_after(&original);
        assert_eq!(pattern.parts().step, original.parts().step + 1, "{case}");
        let ordered = pattern
            .ordered(&[], None, None)
            .unwrap_or_else(|e| panic!("{case}: {e}"));
        assert_eq!(ordered.source, OrderSource::Unstacked, "{case}");
        realised(&ordered.state, &case);
        same_state(&original, &ordered.state, &case);
    }
}

/// D5 after a 3D state whose root stands off the table, as Import CP lands
/// any pattern there: the root keeps its place and its plane becomes the
/// table, with the side `up` names toward the viewer, and the 3D pattern
/// folds from it. The right half stands as the root; imported with its front
/// up, the right half lies on the table and the left half rises from it.
/// Without `up` it is refused.
#[test]
fn after_a_3d_state_whose_root_stands_a_3d_pattern_lands_rebased() {
    let raised = raised_half(Valley, 90.0);
    let mut parts = raised.parts().clone();
    let right = raised
        .face_at([0.75, 0.5])
        .unwrap_or_else(|| unreachable!());
    parts.root = right;
    parts.root_pose = raised.pose(right).unwrap_or_else(|| unreachable!());
    let standing = SpatialState::make(parts).unwrap_or_else(|e| panic!("{}: {e}", e.code()));
    let input = CreasePatternInput::of_spatial(&raised);
    let refused = Imported::new(
        &input,
        ImportTarget::AfterSpatial {
            state: &standing,
            up: None,
        },
    );
    assert_eq!(refused.err().map(|e| e.code()), Some("import_needs_up"));
    let Ok(Imported::Spatial(pattern)) = Imported::new(
        &input,
        ImportTarget::AfterSpatial {
            state: &standing,
            up: Some(oristudio_fold::UpSide::Front),
        },
    ) else {
        panic!("not in 3D");
    };
    assert!(pattern.rebase().is_some(), "re-based");
    let landed = pattern
        .ordered(&[], None, None)
        .unwrap_or_else(|e| panic!("{e}"))
        .state;
    realised(&landed, "re-based");
    // The right half, the root, now lies on the table; the left half stands.
    let at = |p: Point| {
        let id = landed.face_at(p).unwrap_or_else(|| unreachable!());
        landed.face_position(id).unwrap_or_else(|| unreachable!())
    };
    assert_eq!(
        landed.parts().root,
        landed.parts().faces[at([0.75, 0.5])].id
    );
    assert_eq!(landed.table(), Some(landed.plane_of()[at([0.75, 0.5])]));
    assert_ne!(landed.table(), Some(landed.plane_of()[at([0.25, 0.5])]));
    let open: Vec<u32> = landed.parts().open.values().map(|a| a.units()).collect();
    assert_eq!(open, [degrees(90.0)]);
}

#[test]
fn the_order_the_source_carries_comes_first() {
    let original = raised_book();
    let pattern = imported_after(&original);
    assert_eq!(pattern.pairs().len(), 2);
    let stored = spatial_order_witnesses(&original).unwrap_or_else(|| unreachable!());
    // `of_spatial` is in sheet coordinates, so the input's are the sheet's.
    let carried = Fold3dGivenOrder {
        faces: stored.faces.clone(),
        orders: stored.orders.clone(),
        cells: Vec::new(),
    };
    // Taken though Edit's search could not run at all.
    let ordered = pattern
        .ordered(std::slice::from_ref(&carried), None, Some(expired()))
        .unwrap_or_else(|e| panic!("{e}"));
    assert_eq!(
        (ordered.source, ordered.others),
        (OrderSource::Carried, false)
    );
    realised(&ordered.state, "carried");
    same_state(&original, &ordered.state, "carried");

    // An order that turns every pair over is no order of this paper: the
    // search's is taken instead.
    let turned = Fold3dGivenOrder {
        faces: stored.faces.clone(),
        orders: stored.orders.iter().map(|&(f, g, s)| (f, g, -s)).collect(),
        cells: Vec::new(),
    };
    assert!(pattern.with_carried(&turned).is_err());
    let searched = pattern
        .ordered(&[turned], None, None)
        .unwrap_or_else(|e| panic!("{e}"));
    assert_eq!(searched.source, OrderSource::Searched);
    realised(&searched.state, "searched");
    // The book's letters leave one order: the search finds Fold's.
    same_state(&original, &searched.state, "searched");

    // A witness in no face describes other paper.
    let elsewhere = Fold3dGivenOrder {
        faces: stored.faces.iter().map(|&[x, y]| [x + 5.0, y]).collect(),
        orders: stored.orders.clone(),
        cells: Vec::new(),
    };
    assert!(pattern.with_carried(&elsewhere).is_err());
}

/// A carried order may name pairs the gate holds no order to — FOLD
/// `faceOrders` can (Edit orders its touching strips too) — such as two
/// faces in different planes: only the pairs the gate counts are kept, and
/// the order is still carried.
#[test]
fn a_carried_order_keeps_only_the_pairs_the_gate_counts() {
    let original = raised_book();
    let pattern = imported_after(&original);
    let stored = spatial_order_witnesses(&original).unwrap_or_else(|| unreachable!());
    let mut faces = stored.faces.clone();
    let mut orders = stored.orders.clone();
    let n = u32::try_from(faces.len()).unwrap_or(u32::MAX);
    // The lower left face, on the table, and the upper left one, raised.
    faces.extend([[0.25, 0.25], [0.25, 0.75]]);
    orders.push((n, n + 1, 1));
    let carried = Fold3dGivenOrder {
        faces,
        orders,
        cells: Vec::new(),
    };
    // Carried, though Edit's search could not run at all.
    let ordered = pattern
        .ordered(&[carried], None, Some(expired()))
        .unwrap_or_else(|e| panic!("{}: {e}", e.code()));
    assert_eq!(ordered.source, OrderSource::Carried);
    same_state(
        &original,
        &ordered.state,
        "carried with a pair across planes",
    );
}

#[test]
fn edits_search_past_its_deadline_gives_up_and_says_so() {
    let pattern = imported_after(&raised_book());
    match pattern.ordered(&[], None, Some(expired())) {
        Err(ImportRefusal::NoOrder3d { why, gate }) => {
            assert_eq!((why, gate), (NoOrder3dWhy::GaveUp, None));
        }
        Err(other) => panic!("{}: {other}", other.code()),
        Ok(ordered) => panic!("ordered by {:?}", ordered.source),
    }
    let refusal = ImportRefusal::NoOrder3d {
        why: NoOrder3dWhy::GaveUp,
        gate: None,
    };
    assert_eq!(
        serde_json::to_value(&refusal).unwrap_or_default(),
        serde_json::json!({ "code": "import_3d_no_order", "why": "gave_up" })
    );
}

#[test]
fn a_pattern_no_order_folds_is_refused_and_never_folded_flat() {
    // Edit's 1×4 strip at (+90, +180, +90), every crease a valley: Edit's
    // solver finds no order for it (plan, Phase 0, named case 10).
    let sheet_width = 4.0;
    let mut segments = border(sheet_width, 1.0);
    for (x, d) in [(1.0, 90.0), (2.0, 180.0), (3.0, 90.0)] {
        segments.push(segment(
            [x, 0.0],
            [x, 1.0],
            ImportKind::Folded {
                letter: Valley,
                magnitude: degrees(d),
            },
        ));
    }
    let strip = input(segments);
    assert!(Sheet::rectangle(sheet_width, 1.0).is_ok());
    let Ok(Imported::Spatial(pattern)) = Imported::new(&strip, empty()) else {
        panic!("the strip is no 3D pattern Edit admits");
    };
    assert!(!pattern.pairs().is_empty());
    match pattern.ordered(&[], None, None) {
        Err(ImportRefusal::NoOrder3d { why, .. }) => {
            assert!(
                matches!(why, NoOrder3dWhy::None | NoOrder3dWhy::Refused),
                "{why:?}"
            );
        }
        Err(other) => panic!("{}: {other}", other.code()),
        Ok(ordered) => panic!("ordered by {:?}", ordered.source),
    }
}

// ---------------------------------------------------------------------------
// Replay
// ---------------------------------------------------------------------------

#[test]
fn replay_lands_the_stored_sides_with_no_search() {
    let original = raised_book();
    let pattern = imported_after(&original);
    let stored = spatial_order_witnesses(&original).unwrap_or_else(|| unreachable!());
    let replayed = pattern.replay(&stored).unwrap_or_else(|e| panic!("{e}"));
    same_state(&original, &replayed, "replayed");
    // Through JSON, as the step stores it.
    let text = serde_json::to_string(&stored).unwrap_or_default();
    let back: WitnessOrder = serde_json::from_str(&text).unwrap_or_else(|e| panic!("{e}"));
    assert_eq!(back, stored);

    // A witness off the paper: broken, never searched for.
    let mut lost = stored.clone();
    lost.faces[0] = [7.0, 7.0];
    assert!(matches!(
        pattern.replay(&lost),
        Err(Broken::Witness {
            witness: BrokenWitness::NoFace { witness: 0, .. }
        })
    ));
    // Two witnesses in one face.
    let mut shared = stored.clone();
    shared.faces[1] = shared.faces[0];
    assert!(matches!(
        pattern.replay(&shared),
        Err(Broken::Witness {
            witness: BrokenWitness::SharedFace { .. }
        })
    ));
    // The sides turned over: the gate refuses, and says which check.
    let turned = WitnessOrder {
        faces: stored.faces.clone(),
        orders: stored.orders.iter().map(|&(f, g, s)| (f, g, -s)).collect(),
    };
    match pattern.replay(&turned) {
        Err(Broken::Spatial { code }) => assert!(!code.is_empty()),
        other => panic!("{other:?}"),
    }
    // A pair missing: the gate holds the order to every pair.
    let short = WitnessOrder {
        faces: stored.faces.clone(),
        orders: stored.orders[..1].to_vec(),
    };
    assert!(matches!(
        pattern.replay(&short),
        Err(Broken::Spatial { .. })
    ));
}
