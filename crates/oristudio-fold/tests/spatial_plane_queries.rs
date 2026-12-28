//! A plane's axioms and a tool's preview queries on 3D parents
//! (`implementation-plans/fold-3d-folds.md`, "The 3D fold": the fold
//! table's first row, "Resolve anchors, lines, axioms: Π from the reference
//! face", and its last, "Cross-section, depth picker, partial precrease,
//! landmarks: seams, scoped to a plane"; the Phase 2 checklist's "axiom
//! lines on 3D parents" and "the Precrease tool's preview queries").
//!
//! What holds:
//!
//! - on flat paper read in 3D, the plane's axiom candidates and replayed
//!   roots, its analysis of a fold or a precrease and its picture of one
//!   (seen from the front, and from the back as the flat state turned over
//!   sees it; of part of a line as of the whole) are the flat state's own,
//!   field for field, but the grip's depth at its image, which needs a
//!   landed state;
//! - in a standing plane, an axiom's inputs resolve on that plane's paper
//!   and its candidates' lines are in the plane's frame (through the inputs'
//!   images, an O2's the perpendicular bisector of them, an O3's halfway
//!   between two edges); an input on paper of another plane is refused
//!   `not_in_plane`, and an axiom with no fold there `no_root`; a feature an
//!   axiom carries that stays is `mover_stays`;
//! - a plane's analysis of a fold is what the fold made moves (Π's flaps,
//!   every face that moves, the paper it carries off the plane); its picture
//!   lies along the plane's own paper, the direction as seen flipping with
//!   the side seen.

#![cfg(feature = "kernel")]

mod payload;
mod spatial_support;
mod support;
mod thick;

use oristudio_fold::spatial::PlaneAction;
use oristudio_fold::{
    ActionKind, Axiom, Direction, Extent, FoldAnalysis, FoldParent, Letter, PlainFold, Seed,
    SheetSegment, Side, SpatialFold, SpatialParts, SpatialState, State, Turn, TurnAxis, UpSide,
};
use oristudio_geometry::Line;
use spatial_support::*;
use support::{Point, all, fold, x_eq, y_eq};

/// The square with its bottom strip, y < 0.35, folded up over the base.
fn strip_folded_up() -> State {
    fold(&square(), &all(y_eq(0.35), [0.5, 0.1], Direction::Valley)).state
}

/// Flat states to read in 3D: the strip folded up, and the same with every
/// layer precreased at y = 0.65.
fn flats() -> Vec<(&'static str, State)> {
    let precreased = support::precrease(
        &strip_folded_up(),
        &all(y_eq(0.65), [0.5, 0.9], Direction::Valley),
    )
    .state;
    vec![("strip up", strip_folded_up()), ("precreased", precreased)]
}

fn read_in_3d(flat: &State) -> SpatialState {
    SpatialState::make(SpatialParts::from_state(flat)).unwrap_or_else(|e| panic!("{e:?}"))
}

/// The 3D op of the plain fold `plain` of a flat state, named on the face at
/// `on`, whose front looks up (the letter on its front is the direction).
fn op_of(plain: &PlainFold, on: Point) -> SpatialFold {
    let letter = match plain.direction {
        Direction::Valley => Letter::Valley,
        Direction::Mountain => Letter::Mountain,
    };
    SpatialFold::new(on, plain.line, plain.side, letter, Turn::FULL).with_seed(plain.seed.clone())
}

/// Every axiom of the cases, on sheet points and edges of the strip folded
/// up.
fn axioms() -> Vec<Axiom> {
    let left = SheetSegment::new([0.0, 0.4], [0.0, 0.9]);
    let right = SheetSegment::new([1.0, 0.4], [1.0, 0.9]);
    let top = SheetSegment::new([0.1, 1.0], [0.9, 1.0]);
    vec![
        Axiom::O1 {
            p: [0.2, 0.5],
            q: [0.8, 0.9],
        },
        Axiom::O2 {
            p: [0.5, 0.95],
            q: [0.5, 0.45],
        },
        Axiom::O3 {
            m1: left,
            m2: right,
        },
        Axiom::O4 {
            p: [0.3, 0.6],
            m: top,
        },
        Axiom::O5 {
            pivot: [0.0, 0.5],
            p: [1.0, 1.0],
            m1: left,
        },
        Axiom::O7 {
            p: [1.0, 1.0],
            m1: left,
            m2: top,
        },
    ]
}

/// A flat state's fold picture with the grip's depth at its image, which
/// needs a landed state, set aside.
fn without_image_depth(
    mut action: oristudio_fold::FoldActionGeometry,
) -> oristudio_fold::FoldActionGeometry {
    if let Some(grip) = &mut action.grip {
        grip.hidden_image = None;
    }
    action
}

#[test]
fn on_flat_paper_read_in_3d_a_planes_axioms_are_the_flat_states() {
    for (name, flat) in flats() {
        let read = read_in_3d(&flat);
        let on = [0.5, 0.95];
        for axiom in axioms() {
            let case = format!("{name} O{}", axiom.number());
            let ours = read
                .plane_axiom_candidates(on, &axiom)
                .unwrap_or_else(|e| panic!("{case}: refused as {}", e.code()));
            let theirs = flat
                .axiom_candidates(&axiom)
                .unwrap_or_else(|e| panic!("{case}: flat refused as {}", e.code()));
            assert_eq!(ours.plane, 0, "{case}: the table");
            assert_eq!(ours.candidates, theirs, "{case}");
            for candidate in &theirs {
                let replay = read
                    .plane_axiom_root(on, &axiom, &candidate.line)
                    .unwrap_or_else(|e| panic!("{case}: replay refused as {}", e.code()));
                let flat_replay = flat
                    .axiom_root(&axiom, &candidate.line)
                    .unwrap_or_else(|e| panic!("{case}: flat replay refused as {}", e.code()));
                assert_eq!(replay, flat_replay, "{case}");
            }
        }
    }
}

#[test]
fn on_flat_paper_read_in_3d_a_planes_analysis_and_picture_are_the_flat_states() {
    for (name, flat) in flats() {
        let read = read_in_3d(&flat);
        let turned = flat.turn_over_about(TurnAxis::Vertical);
        for direction in [Direction::Valley, Direction::Mountain] {
            for (line, toward) in [(y_eq(0.8), [0.5, 0.9]), (x_eq(0.3), [0.1, 0.6])] {
                let plain = all(line, toward, direction);
                let case = format!("{name} {direction:?} {line:?}");
                let op = op_of(&plain, [0.5, 0.95]);
                let theirs: FoldAnalysis = flat
                    .analyse_fold(&plain)
                    .unwrap_or_else(|e| panic!("{case}: flat refused as {e}"));
                let ours = read
                    .plane_analysis(&op)
                    .unwrap_or_else(|e| panic!("{case}: refused as {}", e.code()));
                assert_eq!(ours.plane, 0, "{case}");
                assert_eq!(ours.analysis, theirs, "{case}");
                assert!(ours.carried.is_empty(), "{case}");
                for kind in [ActionKind::Fold, ActionKind::Precrease] {
                    let flat_action = flat
                        .fold_action(&theirs, kind, None)
                        .unwrap_or_else(|e| panic!("{case}: {e}"));
                    let front = read
                        .plane_action(&op, kind, UpSide::Front, &Extent::Whole)
                        .unwrap_or_else(|e| panic!("{case}: refused as {}", e.code()));
                    assert_eq!(front.action, flat_action, "{case} {kind:?}: from the front");
                    // From the back: as the flat state turned over sees it.
                    let flat_back = turned
                        .fold_action(&theirs, kind, None)
                        .unwrap_or_else(|e| panic!("{case}: {e}"));
                    let back = read
                        .plane_action(&op, kind, UpSide::Back, &Extent::Whole)
                        .unwrap_or_else(|e| panic!("{case}: refused as {}", e.code()));
                    assert_eq!(back.action, flat_back, "{case} {kind:?}: from the back");
                    assert_eq!(
                        read.plane_seen([0.5, 0.95], UpSide::Back).ok(),
                        Some(turned.view()),
                        "{case}"
                    );
                }
                // Part of the line: the picture along the pinch alone, and
                // the analysis the precrease reports.
                let pinch = Extent::Pinch {
                    at: [0.5, 0.8],
                    length: 0.2,
                };
                let pinched = SpatialFold {
                    line: plain.line,
                    ..op.clone()
                };
                let flat_pinch = flat
                    .precrease_extent(&plain, &pinch)
                    .unwrap_or_else(|e| panic!("{case}: flat pinch refused as {e}"));
                let flat_pinch_action = flat_pinch
                    .action(&flat, ActionKind::Precrease)
                    .unwrap_or_else(|e| panic!("{case}: {e}"));
                match read.plane_action(&pinched, ActionKind::Precrease, UpSide::Front, &pinch) {
                    Ok(PlaneAction { action, .. }) => assert_eq!(
                        action,
                        without_image_depth(flat_pinch_action),
                        "{case}: a pinch"
                    ),
                    Err(e) => panic!("{case}: the pinch refused as {}", e.code()),
                }
            }
        }
    }
}

/// The square's right half standing at 90°, a valley.
fn standing() -> SpatialState {
    raised_half(Valley, 90.0)
}

/// A point of the standing half, naming its plane.
const ON: Point = [0.75, 0.5];

/// The image of a sheet point in the standing plane.
fn image(state: &SpatialState, p: Point) -> Point {
    FoldParent::Spatial(state)
        .plane_image(ON, p)
        .unwrap_or_else(|e| panic!("{p:?}: {e}"))
}

fn on_line(line: &Line, p: Point) -> bool {
    line.signed_distance(p).abs() < 1e-9
}

#[test]
fn in_a_standing_plane_an_axioms_inputs_resolve_on_its_own_paper() {
    let state = standing();
    let plane = state.plane_of()[position(&state, ON)];
    assert_ne!(Some(plane), state.table(), "the half stands");

    // O1 through two points of the standing half: the line through their
    // images, in the plane's frame.
    let (p, q) = ([0.6, 0.2], [0.9, 0.8]);
    let o1 = state
        .plane_axiom_candidates(ON, &Axiom::O1 { p, q })
        .unwrap_or_else(|e| panic!("O1: {}", e.code()));
    assert_eq!(o1.plane, plane);
    let [candidate] = o1.candidates[..] else {
        panic!("O1: {:?}", o1.candidates);
    };
    assert!(on_line(&candidate.line, image(&state, p)));
    assert!(on_line(&candidate.line, image(&state, q)));
    assert_eq!(candidate.side, None, "O1 carries nothing");

    // O2: the perpendicular bisector of the images, moving p's side.
    let (p, q) = ([0.6, 0.5], [0.9, 0.5]);
    let o2 = state
        .plane_axiom_candidates(ON, &Axiom::O2 { p, q })
        .unwrap_or_else(|e| panic!("O2: {}", e.code()));
    let [candidate] = o2.candidates[..] else {
        panic!("O2: {:?}", o2.candidates);
    };
    let (ip, iq) = (image(&state, p), image(&state, q));
    let mid = [(ip[0] + iq[0]) / 2.0, (ip[1] + iq[1]) / 2.0];
    assert!(on_line(&candidate.line, mid));
    assert!((candidate.line.reflect_point(ip)[0] - iq[0]).abs() < 1e-9);
    assert!((candidate.line.reflect_point(ip)[1] - iq[1]).abs() < 1e-9);
    assert_eq!(candidate.side, Side::of_point(&candidate.line, ip));
    // Replayed from the stored line, the same root.
    let replay = state
        .plane_axiom_root(ON, &Axiom::O2 { p, q }, &candidate.line)
        .unwrap_or_else(|e| panic!("O2 replay: {}", e.code()));
    assert_eq!(replay.candidate, candidate);
    assert!(replay.err < 1e-12);

    // O3 between the half's top and bottom edges: halfway between them.
    let top = SheetSegment::new([0.6, 1.0], [0.9, 1.0]);
    let bottom = SheetSegment::new([0.6, 0.0], [0.9, 0.0]);
    let o3 = state
        .plane_axiom_candidates(
            ON,
            &Axiom::O3 {
                m1: top,
                m2: bottom,
            },
        )
        .unwrap_or_else(|e| panic!("O3: {}", e.code()));
    assert!(!o3.candidates.is_empty(), "O3: no root");
    let halfway = o3.candidates.iter().any(|c| {
        on_line(&c.line, image(&state, [0.7, 0.5])) && on_line(&c.line, image(&state, [0.8, 0.5]))
    });
    assert!(halfway, "O3: {:?}", o3.candidates);

    // An input on the table's paper is on another plane: `not_in_plane`.
    let off = state
        .plane_axiom_candidates(
            ON,
            &Axiom::O1 {
                p: [0.25, 0.5],
                q: [0.75, 0.9],
            },
        )
        .err()
        .map(|e| e.code());
    assert_eq!(off, Some("not_in_plane"));
    let off_edge = state
        .plane_axiom_candidates(
            ON,
            &Axiom::O4 {
                p: [0.75, 0.5],
                m: SheetSegment::new([0.1, 0.0], [0.4, 0.0]),
            },
        )
        .err()
        .map(|e| e.code());
    assert_eq!(off_edge, Some("not_in_plane"));
    // One off the paper is the construction's to refuse.
    let outside = state
        .plane_axiom_candidates(
            ON,
            &Axiom::O1 {
                p: [1.5, 0.5],
                q: [0.75, 0.9],
            },
        )
        .err()
        .map(|e| e.code());
    assert_eq!(outside, Some("point_off_paper"));
    // A point carried onto a line no fold of the plane's paper reaches.
    let none = state
        .plane_axiom_root(
            ON,
            &Axiom::O5 {
                pivot: [0.95, 0.05],
                p: [0.95, 0.1],
                m1: SheetSegment::new([0.6, 1.0], [0.9, 1.0]),
            },
            &y_eq(0.5),
        )
        .err()
        .map(|e| e.code());
    assert_eq!(none, Some("no_root"));
}

/// An O2 in the standing plane folds p onto q; the feature it carries must
/// move with the fold: the fold of every layer moves it, so the check
/// passes; checked against a moving set that leaves it, `mover_stays`.
#[test]
fn an_axiom_folds_carried_feature_must_move() {
    let state = standing();
    let (p, q) = ([0.9, 0.5], [0.6, 0.5]);
    let axiom = Axiom::O2 { p, q };
    let candidates = state
        .plane_axiom_candidates(ON, &axiom)
        .unwrap_or_else(|e| panic!("{}", e.code()));
    let [candidate] = candidates.candidates[..] else {
        panic!("{:?}", candidates.candidates);
    };
    let side = candidate.side.unwrap_or_else(|| panic!("O2 carries p"));
    let op = SpatialFold::new(ON, candidate.line, side, Valley, Turn::FULL);
    let made = folded(FoldParent::Spatial(&state), &op, "p onto q");
    let moving = &made.report.fold.analysis.moving;
    assert!(
        state
            .check_plane_axiom_movers(ON, &axiom, &candidate.line, side, moving)
            .is_ok()
    );
    let stays = state
        .check_plane_axiom_movers(ON, &axiom, &candidate.line, side, &[])
        .err()
        .map(|e| e.code());
    assert_eq!(stays, Some("mover_stays"));
    // The other side moves nothing the axiom carries.
    assert!(
        state
            .check_plane_axiom_movers(ON, &axiom, &candidate.line, side.opposite(), &[])
            .is_ok()
    );
}

/// A plane's analysis of a fold is what the fold made moves; the paper a
/// table fold carries off the table (a strip standing beyond x = 0.75) is
/// `carried`. Its picture lies along the plane's own paper, its direction as
/// seen flipping with the side seen.
#[test]
fn a_planes_analysis_and_picture_are_the_folds_own() {
    // In the standing plane: its outer half, beyond x = 0.75, folded over
    // onto it (a line across it, joined along its whole hinge, would hold).
    let state = standing();
    let (line, side) = plane_line(
        FoldParent::Spatial(&state),
        ON,
        [0.75, 0.0],
        [0.75, 1.0],
        [0.9, 0.5],
    );
    let op = SpatialFold::new(ON, line, side, Valley, Turn::FULL);
    let held = SpatialFold::new(
        ON,
        plane_line(
            FoldParent::Spatial(&state),
            ON,
            [0.5, 0.8],
            [1.0, 0.8],
            [0.75, 0.9],
        )
        .0,
        Side::Positive,
        Valley,
        Turn::FULL,
    );
    assert_eq!(
        state.plane_analysis(&held).err().map(|e| e.code()),
        Some("fold_paper_held"),
        "a line across the standing half holds, as the fold refuses it"
    );
    let analysis = state
        .plane_analysis(&op)
        .unwrap_or_else(|e| panic!("refused as {}", e.code()));
    let made = folded(
        FoldParent::Spatial(&state),
        &op,
        "the outer half folded over",
    );
    assert_eq!(analysis.plane, made.report.plane);
    assert_eq!(analysis.analysis.moving, made.report.fold.analysis.moving);
    assert_eq!(analysis.analysis.flaps, made.report.fold.analysis.flaps);
    assert_eq!(analysis.carried, made.report.carried);
    let front = state
        .plane_action(&op, ActionKind::Fold, UpSide::Front, &Extent::Whole)
        .unwrap_or_else(|e| panic!("refused as {}", e.code()));
    let back = state
        .plane_action(&op, ActionKind::Fold, UpSide::Back, &Extent::Whole)
        .unwrap_or_else(|e| panic!("refused as {}", e.code()));
    assert_eq!(front.plane, analysis.plane);
    assert_eq!(front.action.moving, analysis.analysis.moving);
    assert_ne!(
        front.action.direction, back.action.direction,
        "seen from either side"
    );
    let ends = front.action.line.unwrap_or_else(|| panic!("no line"));
    // Up the half's height, 1 long, in the plane's frame.
    let [a, b] = ends.map(|p| -> Point { p.into() });
    assert!(
        // The silhouette is clipped padded by the tolerance at each end.
        ((b[0] - a[0]).hypot(b[1] - a[1]) - 1.0).abs() < 1e-5,
        "{ends:?}"
    );
    assert!(front.action.grip.is_some());

    // On the table: x = 0.5 folded over, carrying the strip standing beyond
    // x = 0.75.
    let strip = raised_strip(0.75, true, Valley, 90.0);
    let table = SpatialFold::new([0.25, 0.5], x_eq(0.5), Side::Positive, Valley, Turn::FULL)
        .with_seed(Seed::All);
    let analysis = strip
        .plane_analysis(&table)
        .unwrap_or_else(|e| panic!("refused as {}", e.code()));
    assert_eq!(analysis.carried, vec![face(&strip, [0.9, 0.5])]);
    assert!(analysis.analysis.moving.contains(&face(&strip, [0.9, 0.5])));
    // A pick off the plane: `not_in_plane`.
    let off = SpatialFold {
        seed: Seed::Flaps {
            at: vec![[0.9, 0.5]],
        },
        ..table
    };
    assert_eq!(
        strip.plane_analysis(&off).err().map(|e| e.code()),
        Some("not_in_plane")
    );
}
