//! Precrease and Divide line on 3D parents, through the plane view
//! (`implementation-plans/fold-3d-folds.md`, "The 3D fold": "Cross-section,
//! depth picker, partial precrease, landmarks: seams, scoped to a plane";
//! D4, D6).
//!
//! What holds:
//!
//! - a precrease names its plane by a reference face and runs there: across
//!   a standing flap and on the table beside one, of the whole line and of
//!   part of it, it creases what the fold there would crease, at 0° or as
//!   marks, and leaves every face where it lay; each result passes Edit's
//!   gate again and the thick-layer oracle realises it;
//! - along a crease that stands (a hinge at 90°) or lies folded flat in a
//!   raised plane, it sets the crease back as it stood, letter and angle;
//! - across two layers of a raised plane, the faces it splits keep the
//!   parent's order; paper its fold carries off the plane is back where it
//!   was; over a crease at 0°, the crease remembers the precrease's letter
//!   where it runs;
//! - a precrease the fold could not make is refused as that fold is, with no
//!   stop part way;
//! - a seed, a depth pick, an extent's point or a line's point on paper off
//!   the plane is refused `not_in_plane`;
//! - a plane's landmarks are its own paper's, in its frame, seen from the
//!   side asked, with the Divide-line marks that lie on it;
//! - a plane's cross-section and depth picks are its own stack's, the depth
//!   counted from the side the fold turns toward;
//! - on flat paper read in 3D, the precrease lands the flat precrease's
//!   state.

#![cfg(feature = "kernel")]

mod payload;
mod spatial_support;
mod support;
mod thick;

use oristudio_fold::landmarks::{PointKind, SegmentKind};
use oristudio_fold::spatial::{PlaneLandmarks, Vec3};
use oristudio_fold::{
    CreaseKind, Direction, Extent, Fix, FoldParent, Letter, Normalised, PlainFold, Seed, Side,
    SpatialFold, SpatialFolded, SpatialParts, SpatialRefused, SpatialState, State, Turn, UpSide,
};
use spatial_support::*;
use support::{Point, x_eq, y_eq};

const WHOLE: Extent = Extent::Whole;

/// A precrease that must land 3D: realised by the thick-layer oracle, its
/// scene checked, and admitted again by Edit's gate from its parts.
fn precreased(
    parent: &SpatialState,
    op: &SpatialFold,
    extent: &Extent,
    case: &str,
) -> SpatialState {
    let folded = parent
        .precrease(op, extent)
        .unwrap_or_else(|e| panic!("{case}: refused as {}: {e} {:?}", e.code(), e.fixes));
    let state = spatial(folded, case);
    assert!(
        SpatialState::make(state.parts().clone()).is_ok(),
        "{case}: Edit's gate refuses its parts"
    );
    assert_eq!(state.parts().step, parent.parts().step + 1, "{case}");
    state
}

fn precrease_refused(parent: &SpatialState, op: &SpatialFold, extent: &Extent) -> SpatialRefused {
    match parent.precrease(op, extent) {
        Ok(_) => panic!("precreased"),
        Err(refused) => refused,
    }
}

/// Every sheet point of a grid that lies strictly inside a face of both
/// states lies at the same place in both: the precrease moved no paper.
fn in_place(parent: &SpatialState, child: &SpatialState, case: &str) {
    let mut seen = 0;
    for i in 0..=40 {
        for j in 0..=40 {
            let p = [0.013 + 0.024 * f64::from(i), 0.017 + 0.024 * f64::from(j)];
            let (Some(a), Some(b)) = (parent.image_of(p), child.image_of(p)) else {
                continue;
            };
            seen += 1;
            assert!(near(a, b, 1e-9), "{case}: {p:?} moved from {a:?} to {b:?}");
        }
    }
    assert!(seen > 1000, "{case}: {seen} points checked");
}

/// The creases of `child` that `parent` does not have, by their sheet ends,
/// but the pieces of the border a new crease cut.
fn new_creases(parent: &SpatialState, child: &SpatialState) -> Vec<([Point; 2], CreaseKind)> {
    let ends = |s: &SpatialState, c: &oristudio_fold::Crease| -> [Point; 2] {
        let mut ends = c.vertices.map(|v| s.parts().vertices[v.0 as usize]);
        ends.sort_by(|a, b| a[0].total_cmp(&b[0]).then(a[1].total_cmp(&b[1])));
        ends
    };
    let old: Vec<[Point; 2]> = parent
        .parts()
        .creases
        .iter()
        .map(|c| ends(parent, c))
        .collect();
    child
        .parts()
        .creases
        .iter()
        .filter(|c| c.kind != CreaseKind::Border)
        .map(|c| (ends(child, c), c.kind))
        .filter(|(e, _)| !old.iter().any(|o| close(o[0], e[0]) && close(o[1], e[1])))
        .collect()
}

fn close(a: Point, b: Point) -> bool {
    (a[0] - b[0]).hypot(a[1] - b[1]) < 1e-9
}

/// The square with the strip right of x = 0.75 standing at 90°, a valley:
/// its front faces the base (−x).
fn standing_quarter() -> SpatialState {
    raised_strip(0.75, true, Valley, 90.0)
}

/// A sheet point inside the standing strip, naming its plane.
const STRIP: Point = [0.8, 0.5];
/// A sheet point inside the base, naming the table.
const BASE: Point = [0.3, 0.5];

/// The precrease across the strip along sheet x = 0.9, the outer part
/// moving, `letter` read on the strip's front.
fn across_the_strip(state: &SpatialState, letter: Letter) -> SpatialFold {
    let line = plane_line(
        FoldParent::Spatial(state),
        STRIP,
        [0.9, 0.2],
        [0.9, 0.8],
        [0.95, 0.5],
    );
    SpatialFold::new(STRIP, line.0, line.1, letter, Turn::FULL)
}

#[test]
fn a_precrease_across_a_standing_flap_creases_it_and_leaves_it_standing() {
    let parent = standing_quarter();
    for letter in [Valley, Mountain] {
        let case = format!("across the strip, {letter:?}");
        let op = across_the_strip(&parent, letter);
        let folded = parent
            .precrease(&op, &WHOLE)
            .unwrap_or_else(|e| panic!("{case}: {e}"));
        let report = folded.report.clone();
        let child = spatial(folded, &case);
        assert!(SpatialState::make(child.parts().clone()).is_ok(), "{case}");
        in_place(&parent, &child, &case);
        // One new crease, across the strip at x = 0.9, at 0° and
        // remembering the letter read on the strip's front.
        assert_eq!(
            new_creases(&parent, &child),
            vec![([[0.9, 0.0], [0.9, 1.0]], CreaseKind::Flat(letter))],
            "{case}"
        );
        // The strip still stands at 90°, a valley.
        assert_eq!(child.parts().open.len(), 1, "{case}");
        let hinge = the_open_crease(&child);
        assert_eq!(child.parts().open, parent.parts().open, "{case}");
        let kind = child
            .parts()
            .creases
            .iter()
            .find(|c| c.id == hinge)
            .map(|c| c.kind);
        assert_eq!(kind, Some(CreaseKind::Folded(Valley)), "{case}");
        // What it did: one crease made, one face split, nothing turned.
        assert_eq!(report.fold.created.len(), 1, "{case}");
        assert_eq!(report.fold.split, 1, "{case}");
        assert!(report.hinges.is_empty(), "{case}");
        assert!(report.carried.is_empty(), "{case}");
        assert_eq!(
            Some(report.plane),
            parent
                .face_position(face(&parent, STRIP))
                .map(|f| parent.plane_of()[f])
        );
        assert_eq!(child.parts().step, parent.parts().step + 1);
    }
}

/// The creases of `state` whose sheet ends both lie on the sheet line
/// x = `x`, bottom first, with their kinds.
fn creases_on(state: &SpatialState, x: f64) -> Vec<([Point; 2], CreaseKind)> {
    let mut found: Vec<([Point; 2], CreaseKind)> = state
        .parts()
        .creases
        .iter()
        .filter(|c| c.kind != CreaseKind::Border)
        .map(|c| {
            let mut ends = c.vertices.map(|v| state.parts().vertices[v.0 as usize]);
            ends.sort_by(|a, b| a[1].total_cmp(&b[1]));
            (ends, c.kind)
        })
        .filter(|(ends, _)| ends.iter().all(|p| (p[0] - x).abs() < 1e-9))
        .collect();
    found.sort_by(|a, b| a.0[0][1].total_cmp(&b.0[0][1]));
    found
}

#[test]
fn a_precrease_across_a_flap_standing_at_any_angle_leaves_it_there() {
    for degrees in [45.0, 135.0] {
        let parent = raised_strip(0.75, true, Valley, degrees);
        for letter in [Valley, Mountain] {
            let case = format!("across a strip at {degrees}°, {letter:?}");
            let child = precreased(&parent, &across_the_strip(&parent, letter), &WHOLE, &case);
            in_place(&parent, &child, &case);
            assert_eq!(child.parts().open, parent.parts().open, "{case}");
            assert_eq!(
                new_creases(&parent, &child),
                vec![([[0.9, 0.0], [0.9, 1.0]], CreaseKind::Flat(letter))],
                "{case}"
            );
        }
    }
}

/// A precrease along the strip's hinge, which stands at 90°: its fold
/// turns the hinge from where it stands, by a full turn, and the precrease
/// sets it back as it stood, letter and angle, every face where it lay. In
/// the strip's plane the strip moves, in the table's the base; a mountain on
/// either face's front turns its paper away from the other's, and lands; a
/// valley turns it through the other's, and is refused as its fold is, with
/// the other way offered.
#[test]
fn a_precrease_along_a_standing_hinge_leaves_it_standing() {
    let parent = standing_quarter();
    let hinge = the_open_crease(&parent);
    for (on, moving) in [(STRIP, [0.8, 0.5]), (BASE, [0.3, 0.5])] {
        let case = format!("along the hinge, in the plane of {on:?}");
        let line = plane_line(
            FoldParent::Spatial(&parent),
            on,
            [0.75, 0.2],
            [0.75, 0.8],
            moving,
        );
        let mountain = SpatialFold::new(on, line.0, line.1, Mountain, Turn::FULL);
        // The fold turns the hinge, from 90° as it stands.
        let fold = folded(FoldParent::Spatial(&parent), &mountain, &case);
        assert_eq!(fold.report.hinges.len(), 1, "{case}");
        assert_eq!(fold.report.hinges[0].edge, hinge, "{case}");
        assert_eq!(fold.report.hinges[0].from, units(90.0), "{case}");

        let folded = parent
            .precrease(&mountain, &WHOLE)
            .unwrap_or_else(|e| panic!("{case}: {e} {:?}", e.fixes));
        let report = folded.report.clone();
        let child = spatial(folded, &case);
        assert!(SpatialState::make(child.parts().clone()).is_ok(), "{case}");
        in_place(&parent, &child, &case);
        // Nothing new: the hinge stands as it did, a valley at 90°.
        assert_eq!(child.parts().open, parent.parts().open, "{case}");
        assert_eq!(child.parts().creases, parent.parts().creases, "{case}");
        assert_eq!(child.parts().faces, parent.parts().faces, "{case}");
        assert_eq!(child.parts().step, parent.parts().step + 1, "{case}");
        assert!(report.hinges.is_empty(), "{case}");
        assert!(report.fold.created.is_empty(), "{case}");
        assert!(report.fold.unfolded.is_empty(), "{case}");
        assert!(report.fold.refolded.is_empty(), "{case}");

        let valley = SpatialFold {
            letter: Valley,
            ..mountain
        };
        let refused = precrease_refused(&parent, &valley, &WHOLE);
        assert_eq!(refused.code(), "fold_sweeps_through_paper", "{case}");
        assert_eq!(refused.fixes, vec![Fix::OppositeDirection], "{case}");
    }
}

/// A precrease along a crease folded flat in a raised plane, the standing
/// book's spine (a mountain at 180° on the inner layer's front), the outer
/// layer picked: its fold opens the spine by a full turn, turning the outer
/// layer away from the inner one's back (a mountain on the inner one's
/// front), and the precrease folds it back, as it lay. The other way would
/// fold the outer layer through the inner one, which it must take along.
#[test]
fn a_precrease_along_a_crease_folded_flat_in_a_raised_plane_leaves_it_folded() {
    let parent = standing_book();
    let inner = [0.6, 0.5];
    let outer = [0.9, 0.5];
    let line = plane_line(
        FoldParent::Spatial(&parent),
        inner,
        [0.75, 0.2],
        [0.75, 0.8],
        inner,
    );
    let spine = creases_on(&parent, 0.75);
    assert_eq!(spine.len(), 1, "{spine:?}");
    assert_eq!(spine[0].1, CreaseKind::Folded(Mountain));
    let opens = SpatialFold::new(inner, line.0, line.1, Mountain, Turn::FULL)
        .with_seed(Seed::Flaps { at: vec![outer] });
    let fold = folded(FoldParent::Spatial(&parent), &opens, "the spine opened");
    assert_eq!(fold.report.hinges.len(), 1);
    assert_eq!(
        fold.report.hinges[0].from.unsigned_abs(),
        units(180.0).unsigned_abs()
    );
    assert_eq!(fold.report.hinges[0].to, 0);

    let child = precreased(&parent, &opens, &WHOLE, "along the spine");
    in_place(&parent, &child, "along the spine");
    assert_eq!(child.parts().open, parent.parts().open);
    assert_eq!(child.parts().creases, parent.parts().creases);
    assert_eq!(child.parts().order, parent.parts().order);

    let through = SpatialFold {
        letter: Valley,
        ..opens
    };
    let refused = precrease_refused(&parent, &through, &WHOLE);
    // The inner layer lies in the way, so the closure takes it too.
    assert_eq!(refused.code(), "nothing_stays", "{refused}");
    assert!(
        !refused
            .fixes
            .iter()
            .any(|f| matches!(f, Fix::StopAt { .. })),
        "{refused}: {:?}",
        refused.fixes
    );
    assert!(refused.fixes.contains(&Fix::OppositeDirection), "{refused}");
}

#[test]
fn part_of_a_standing_flap_is_marked_where_the_fold_would_crease_it() {
    let parent = standing_quarter();
    let op = across_the_strip(&parent, Valley);
    let pinch = Extent::Pinch {
        at: [0.9, 0.5],
        length: 0.1,
    };
    let child = precreased(&parent, &op, &pinch, "a pinch on the strip");
    in_place(&parent, &child, "a pinch on the strip");
    assert_eq!(child.parts().faces, parent.parts().faces);
    assert_eq!(child.parts().creases, parent.parts().creases);
    let marks = &child.parts().marks;
    assert_eq!(marks.len(), 1);
    let mut ends = [marks[0].a, marks[0].b];
    ends.sort_by(|a, b| a[1].total_cmp(&b[1]));
    assert!(
        close(ends[0], [0.9, 0.45]) && close(ends[1], [0.9, 0.55]),
        "{ends:?}"
    );
    // The letter the whole precrease leaves.
    assert_eq!(marks[0].letter, Valley);
    assert_eq!(marks[0].made_at, parent.parts().step + 1);

    // A segment between two points of the line, each on the strip's paper.
    let segment = Extent::Segment {
        from: [0.9, 0.2],
        to: [0.9, 0.4],
    };
    let child = precreased(&parent, &op, &segment, "a segment on the strip");
    let mark = &child.parts().marks[0];
    let mut ends = [mark.a, mark.b];
    ends.sort_by(|a, b| a[1].total_cmp(&b[1]));
    assert!(
        close(ends[0], [0.9, 0.2]) && close(ends[1], [0.9, 0.4]),
        "{ends:?}"
    );

    // A mountain marks the other letter, and a whole precrease over the
    // pinch takes the mark's paper into its crease.
    let mountain = across_the_strip(&parent, Mountain);
    let child = precreased(&parent, &mountain, &pinch, "a mountain pinch");
    assert_eq!(child.parts().marks[0].letter, Mountain);
    let whole = precreased(
        &child,
        &across_the_strip(&child, Mountain),
        &WHOLE,
        "over the pinch",
    );
    in_place(&parent, &whole, "over the pinch");
}

#[test]
fn a_precrease_on_the_table_beside_a_standing_flap_creases_the_table() {
    let parent = standing_quarter();
    let line = plane_line(
        FoldParent::Spatial(&parent),
        BASE,
        [0.25, 0.2],
        [0.25, 0.8],
        [0.1, 0.5],
    );
    let op = SpatialFold::new(BASE, line.0, line.1, Valley, Turn::FULL);
    let child = precreased(&parent, &op, &WHOLE, "the table beside the strip");
    in_place(&parent, &child, "the table beside the strip");
    assert_eq!(
        new_creases(&parent, &child),
        vec![([[0.25, 0.0], [0.25, 1.0]], CreaseKind::Flat(Valley))]
    );
    assert_eq!(child.parts().open, parent.parts().open);

    let segment = Extent::Segment {
        from: [0.25, 0.1],
        to: [0.25, 0.9],
    };
    let marked = precreased(&parent, &op, &segment, "a segment on the table");
    in_place(&parent, &marked, "a segment on the table");
    assert_eq!(marked.parts().marks.len(), 1);
    assert_eq!(marked.parts().marks[0].letter, Valley);
}

/// The table's right part carries the standing strip: folded flat, the
/// strip would turn down through the table, so the fold is refused, and the
/// precrease with it. The fold's stop part way is no precrease's fix.
#[test]
fn a_precrease_the_fold_cannot_make_is_refused_as_the_fold_is_with_no_stop() {
    let parent = standing_quarter();
    let line = plane_line(
        FoldParent::Spatial(&parent),
        BASE,
        [0.5, 0.2],
        [0.5, 0.8],
        [0.6, 0.5],
    );
    let op = SpatialFold::new(BASE, line.0, line.1, Valley, Turn::FULL);
    let fold = refused(FoldParent::Spatial(&parent), &op, "the carried strip");
    // The fold stops where the strip first meets the table, and offers that.
    assert_eq!(fold.code(), "fold_sweeps_through_paper", "{fold}");
    assert!(
        fold.fixes
            .iter()
            .any(|fix| matches!(fix, Fix::StopAt { .. })),
        "{:?}",
        fold.fixes
    );
    let refused = precrease_refused(&parent, &op, &WHOLE);
    assert_eq!(refused.code(), fold.code(), "{refused}");
    assert!(
        !refused
            .fixes
            .iter()
            .any(|fix| matches!(fix, Fix::StopAt { .. })),
        "{:?}",
        refused.fixes
    );
    // Each fix it does offer lands.
    for fix in &refused.fixes {
        if *fix == Fix::OppositeDirection {
            let other = SpatialFold {
                letter: Mountain,
                ..op.clone()
            };
            assert!(parent.precrease(&other, &WHOLE).is_ok());
        }
    }
}

#[test]
fn picks_off_the_plane_are_refused_not_in_plane() {
    let parent = standing_quarter();
    let op = across_the_strip(&parent, Valley);
    let off = BASE;
    let not_in_plane = |refused: SpatialRefused, what: &str| {
        assert_eq!(refused.code(), "not_in_plane", "{what}: {refused}");
        assert!(
            !refused.fixes.contains(&Fix::OppositeDirection),
            "{what}: {:?}",
            refused.fixes
        );
    };
    // A seed, and a depth pick, on the base.
    let seeded = op.clone().with_seed(Seed::Flaps { at: vec![off] });
    not_in_plane(precrease_refused(&parent, &seeded, &WHOLE), "a seed");
    let depth = op.clone().with_seed(Seed::Depth { at: off, layers: 1 });
    not_in_plane(precrease_refused(&parent, &depth, &WHOLE), "a depth seed");
    // An extent's point on the base.
    let pinch = Extent::Pinch {
        at: off,
        length: 0.1,
    };
    not_in_plane(precrease_refused(&parent, &op, &pinch), "a pinch");
    let segment = Extent::Segment {
        from: [0.9, 0.2],
        to: off,
    };
    not_in_plane(precrease_refused(&parent, &op, &segment), "a segment");
    // A line's point on the base: the plane has no image of it. A point on
    // the hinge is on the strip's paper.
    let plane = FoldParent::Spatial(&parent);
    not_in_plane(
        plane
            .plane_image(STRIP, off)
            .err()
            .unwrap_or_else(|| panic!("an image")),
        "a line's point",
    );
    assert!(plane.plane_image(STRIP, [0.75, 0.5]).is_ok());
    // The depth picker's pick.
    not_in_plane(
        parent
            .plane_depth_choices(&op, off)
            .err()
            .unwrap_or_else(|| panic!("choices")),
        "a depth pick",
    );
    // Off the paper is off the paper, not off the plane.
    let outside = Extent::Pinch {
        at: [1.5, 0.5],
        length: 0.1,
    };
    assert_eq!(
        precrease_refused(&parent, &op, &outside).code(),
        "extent_off_paper"
    );
}

/// A face's pose applied to a sheet point.
fn placed(state: &SpatialState, inside: Point, p: Point) -> Vec3 {
    let pose = state
        .pose(face(state, inside))
        .unwrap_or_else(|| unreachable!());
    pose.apply2(p)
}

fn strip_landmarks(state: &SpatialState, seen: UpSide, marks: &[Point]) -> PlaneLandmarks {
    state
        .plane_landmarks(STRIP, seen, marks)
        .unwrap_or_else(|e| panic!("{e}"))
}

#[test]
fn a_standing_flaps_landmarks_are_its_planes_own() {
    let state = standing_quarter();
    let plane = FoldParent::Spatial(&state);
    for seen in [UpSide::Front, UpSide::Back] {
        let found = strip_landmarks(&state, seen, &[]);
        let strip = state
            .face_position(face(&state, STRIP))
            .unwrap_or_else(|| unreachable!());
        assert_eq!(found.plane, state.plane_of()[strip]);
        assert!(!found.frame.is_table());
        // Three raw edges and the hinge, a bend along the plane's edge: all
        // the strip's, all seen.
        let landmarks = &found.landmarks;
        assert_eq!(landmarks.segments.len(), 4, "{seen:?}");
        let bends: Vec<_> = landmarks
            .segments
            .iter()
            .filter(|s| s.kind == SegmentKind::Bend)
            .collect();
        assert_eq!(bends.len(), 1);
        let mut hinge = [bends[0].sheet.a, bends[0].sheet.b];
        hinge.sort_by(|a, b| a[1].total_cmp(&b[1]));
        assert!(close(hinge[0], [0.75, 0.0]) && close(hinge[1], [0.75, 1.0]));
        for segment in &landmarks.segments {
            assert!(segment.sheet.a[0] >= 0.75 - 1e-12 && segment.sheet.b[0] >= 0.75 - 1e-12);
            assert_eq!(segment.visible, vec![[0.0, 1.0]]);
        }
        // Its four corners, each where the plane has it: in the plane's
        // frame, and on the strip where it stands.
        assert_eq!(landmarks.points.len(), 4);
        for point in &landmarks.points {
            let sheet = point.sources[0].sheet;
            assert!(point.visible);
            let image = plane
                .plane_image(STRIP, sheet)
                .unwrap_or_else(|e| panic!("{e}"));
            assert!(close(point.at, image), "{:?} {image:?}", point.at);
            assert!(near(
                found.frame.to_3d(point.at),
                placed(&state, STRIP, sheet),
                1e-12
            ));
        }
    }
    // Asked of a point off the paper, there is no plane.
    assert_eq!(
        state
            .plane_landmarks([1.5, 0.5], UpSide::Front, &[])
            .err()
            .map(|e| e.code()),
        Some("witness_not_in_face")
    );
}

#[test]
fn a_divide_line_on_a_standing_flap_marks_its_plane() {
    let state = standing_quarter();
    // The strip's top edge, picked among the plane's landmarks, divided in
    // two: its mark is the edge's midpoint, a sheet point. A mark made on the
    // base lies off the plane.
    let found = strip_landmarks(&state, UpSide::Front, &[]);
    let top = found
        .landmarks
        .segments
        .iter()
        .find(|s| s.kind == SegmentKind::RawEdge && s.sheet.a[1] > 0.99 && s.sheet.b[1] > 0.99)
        .unwrap_or_else(|| panic!("no top edge"));
    let mark = top.sheet.midpoint();
    assert!(close(mark, [0.875, 1.0]), "{mark:?}");
    let base_mark = [0.25, 1.0];
    let found = strip_landmarks(&state, UpSide::Front, &[mark, base_mark]);
    let marks: Vec<_> = found
        .landmarks
        .points
        .iter()
        .filter(|p| {
            p.sources
                .iter()
                .any(|s| matches!(s.kind, PointKind::Mark { .. }))
        })
        .collect();
    assert_eq!(marks.len(), 1);
    let point = marks[0];
    assert_eq!(point.sources.len(), 1);
    assert_eq!(point.sources[0].kind, PointKind::Mark { mark: 0 });
    assert_eq!(point.sources[0].sheet, mark);
    assert!(point.visible);
    let image = FoldParent::Spatial(&state)
        .plane_image(STRIP, mark)
        .unwrap_or_else(|e| panic!("{e}"));
    assert!(close(point.at, image));
    // On the base's plane, the base's mark is there and the strip's is not.
    let base = state
        .plane_landmarks(BASE, UpSide::Front, &[mark, base_mark])
        .unwrap_or_else(|e| panic!("{e}"));
    assert!(base.frame.is_table());
    let kinds: Vec<_> = base
        .landmarks
        .points
        .iter()
        .flat_map(|p| &p.sources)
        .filter_map(|s| match s.kind {
            PointKind::Mark { mark } => Some(mark),
            _ => None,
        })
        .collect();
    assert_eq!(kinds, vec![1]);
}

/// The square's right half standing at 90°, its outer half folded flat
/// behind it (a mountain on the standing half's front): two layers in one
/// raised plane, the inner one's front facing the base.
fn standing_book() -> SpatialState {
    let raised = raised_half(Valley, 90.0);
    let on = [0.6, 0.5];
    let line = plane_line(
        FoldParent::Spatial(&raised),
        on,
        [0.75, 0.2],
        [0.75, 0.8],
        [0.9, 0.5],
    );
    let op = SpatialFold::new(on, line.0, line.1, Mountain, Turn::FULL);
    spatial(
        folded(FoldParent::Spatial(&raised), &op, "the standing book"),
        "the standing book",
    )
}

#[test]
fn two_layers_of_a_standing_flap_are_seen_from_the_side_asked() {
    let state = standing_book();
    let inner = [0.6, 0.5];
    // The top edges of the two layers lie on one line of the plane: from
    // the inner layer's front (the base's side) the inner one is seen, from
    // its back the outer one.
    let top_edges = |seen: UpSide| -> (Vec<[f64; 2]>, Vec<[f64; 2]>) {
        let found = state
            .plane_landmarks(inner, seen, &[])
            .unwrap_or_else(|e| panic!("{e}"));
        let edge = |lo: f64, hi: f64| {
            found
                .landmarks
                .segments
                .iter()
                .find(|s| {
                    s.kind == SegmentKind::RawEdge
                        && s.sheet.a[1] > 0.99
                        && s.sheet.b[1] > 0.99
                        && s.sheet.a[0].min(s.sheet.b[0]) > lo - 1e-9
                        && s.sheet.a[0].max(s.sheet.b[0]) < hi + 1e-9
                })
                .map(|s| s.visible.clone())
                .unwrap_or_else(|| panic!("no top edge in [{lo}, {hi}]"))
        };
        (edge(0.5, 0.75), edge(0.75, 1.0))
    };
    let (inner_seen, outer_seen) = top_edges(UpSide::Front);
    assert_eq!(inner_seen, vec![[0.0, 1.0]]);
    assert!(outer_seen.is_empty(), "{outer_seen:?}");
    let (inner_seen, outer_seen) = top_edges(UpSide::Back);
    assert!(inner_seen.is_empty(), "{inner_seen:?}");
    assert_eq!(outer_seen, vec![[0.0, 1.0]]);

    // Along a line across both layers, the section's rows are top first as
    // seen: the inner layer first from its front, the outer from its back.
    let line = plane_line(
        FoldParent::Spatial(&state),
        inner,
        [0.55, 0.5],
        [0.7, 0.5],
        [0.6, 0.3],
    );
    let (inner_face, outer_face) = (face(&state, inner), face(&state, [0.9, 0.5]));
    let rows = |seen: UpSide| {
        let section = state
            .plane_cross_section(inner, &line.0, line.1, seen)
            .unwrap_or_else(|e| panic!("{e}"));
        assert_eq!(section.layers, 2);
        section
            .rows
            .iter()
            .map(|r| r.faces.clone())
            .collect::<Vec<_>>()
    };
    assert_eq!(
        rows(UpSide::Front),
        vec![vec![inner_face], vec![outer_face]]
    );
    assert_eq!(rows(UpSide::Back), vec![vec![outer_face], vec![inner_face]]);

    // A depth pick over both layers, on a line along the hinge, its hinge
    // side moving: a mountain on the inner layer's front turns away from it,
    // so the layers are counted from its back. The top one is the outer
    // layer's edge, alone; with the inner one comes the base, which the
    // inner layer's hinge carries.
    let along = plane_line(
        FoldParent::Spatial(&state),
        inner,
        [0.6, 0.2],
        [0.6, 0.8],
        [0.55, 0.5],
    );
    let op = SpatialFold::new(inner, along.0, along.1, Mountain, Turn::FULL);
    let choices = state
        .plane_depth_choices(&op, [0.55, 0.5])
        .unwrap_or_else(|e| panic!("{e}"));
    assert_eq!(choices.len(), 2, "{choices:?}");
    assert_eq!((choices[0].layers, choices[0].through), (1, 1));
    assert_eq!(choices[0].moving, vec![outer_face]);
    assert_eq!((choices[1].layers, choices[1].through), (2, 2));
    let base = face(&state, [0.25, 0.5]);
    let mut all = vec![base, inner_face, outer_face];
    all.sort_unstable();
    assert_eq!(choices[1].moving, all);
    // Each is what the fold seeded at that depth moves.
    for choice in &choices {
        let seeded = op.clone().with_seed(Seed::Depth {
            at: [0.55, 0.5],
            layers: choice.layers,
        });
        let folded = folded(FoldParent::Spatial(&state), &seeded, "a depth");
        assert_eq!(folded.report.fold.analysis.moving, choice.moving);
    }
}

/// Three layers standing in one plane: the square's right half folded over
/// its left (a valley along x = 0.5), that layer's tip folded back over it
/// (a valley along model x = 0.25, sheet x = 0.75), then everything right
/// of model x = 0.3 raised to 90°. In the raised plane, along the left
/// layer's front (toward the base), they lie left (sheet 0.3 to 0.5), right
/// (0.5 to 0.7), tip (0.8 to 1); the left and right layers are joined along
/// the plane's top edge, the old crease at x = 0.5; the tip is joined to
/// nothing in the plane.
fn standing_three() -> SpatialState {
    let book = square()
        .fold(&PlainFold::new(
            x_eq(0.5),
            Side::Positive,
            Direction::Valley,
        ))
        .unwrap_or_else(|e| panic!("{e}"))
        .state;
    let tipped = book
        .fold(
            &PlainFold::new(x_eq(0.25), Side::Negative, Direction::Valley).with_seed(Seed::Flaps {
                at: vec![[0.9, 0.5]],
            }),
        )
        .unwrap_or_else(|e| panic!("{e}"))
        .state;
    let on = [0.4, 0.5];
    let line = plane_line(
        FoldParent::Flat(&tipped),
        on,
        [0.3, 0.2],
        [0.3, 0.8],
        [0.4, 0.5],
    );
    let op = SpatialFold::new(on, line.0, line.1, Valley, turn(90.0));
    spatial(
        folded(FoldParent::Flat(&tipped), &op, "three layers raised"),
        "three layers raised",
    )
}

/// The depth picker of a raised plane counts its layers from the side the
/// fold turns toward, as the fold's own depth seed does. In three layers
/// whose two on one side are joined on the moving side, the two ways give
/// different choices: a valley on the left layer's front takes the tip
/// first, alone, then the rest together; a mountain takes the left layer
/// first, and with it the right one it is joined to, then the tip.
#[test]
fn a_raised_planes_depth_picker_counts_from_the_side_the_fold_turns_toward() {
    let state = standing_three();
    let left = [0.48, 0.5];
    let (left_face, right_face, tip_face) = (
        face(&state, left),
        face(&state, [0.55, 0.5]),
        face(&state, [0.95, 0.5]),
    );
    let plane = state.plane_of()[position(&state, left)];
    for f in [right_face, tip_face] {
        let at = state.face_position(f).unwrap_or_else(|| unreachable!());
        assert_eq!(state.plane_of()[at], plane, "{f} stands in the plane");
    }
    let sorted = |mut faces: Vec<_>| {
        faces.sort_unstable();
        faces
    };
    let all = sorted(vec![left_face, right_face, tip_face]);
    // Across the plane, parallel to its hinge, the top edge's side moving.
    let line = plane_line(
        FoldParent::Spatial(&state),
        left,
        [0.45, 0.2],
        [0.45, 0.8],
        left,
    );
    for (letter, expected) in [
        (
            Valley,
            vec![((1, 1), vec![tip_face]), ((2, 3), all.clone())],
        ),
        (
            Mountain,
            vec![
                ((1, 2), sorted(vec![left_face, right_face])),
                ((3, 3), all.clone()),
            ],
        ),
    ] {
        let op = SpatialFold::new(left, line.0, line.1, letter, Turn::FULL);
        let choices = state
            .plane_depth_choices(&op, left)
            .unwrap_or_else(|e| panic!("{letter:?}: {e}"));
        let got: Vec<_> = choices
            .iter()
            .map(|c| ((c.layers, c.through), c.moving.clone()))
            .collect();
        assert_eq!(got, expected, "{letter:?}");
        // Every depth a choice spans is what the fold seeded there moves.
        for choice in &choices {
            for depth in choice.layers..=choice.through {
                let seeded = SpatialFold::new(left, line.0, line.1, letter, turn(90.0)).with_seed(
                    Seed::Depth {
                        at: left,
                        layers: depth,
                    },
                );
                let fold = folded(FoldParent::Spatial(&state), &seeded, "a depth");
                assert_eq!(
                    fold.report.fold.analysis.moving, choice.moving,
                    "{letter:?} at depth {depth}"
                );
            }
        }
    }
}

/// A precrease in a raised plane of two layers, across the standing book:
/// the fold creases both, and the split faces keep the parent's order,
/// read in the plane. A mountain on the inner layer's front turns the
/// book's top away from the base and lands; a valley turns it down into
/// the table. A pinch marks both layers, with the letters the whole line
/// leaves.
#[test]
fn a_precrease_across_two_layers_of_a_raised_plane_keeps_their_order() {
    let parent = standing_book();
    let inner = [0.6, 0.5];
    let line = plane_line(
        FoldParent::Spatial(&parent),
        inner,
        [0.6, 0.2],
        [0.6, 0.8],
        [0.7, 0.5],
    );
    let mountain = SpatialFold::new(inner, line.0, line.1, Mountain, Turn::FULL);
    let child = precreased(&parent, &mountain, &WHOLE, "across the book");
    in_place(&parent, &child, "across the book");
    assert_eq!(child.parts().open, parent.parts().open);
    // Each layer creased where the line crosses it: the outer one, folded
    // behind, with the other letter.
    let mut made = new_creases(&parent, &child);
    made.sort_by(|a, b| a.0[0][0].total_cmp(&b.0[0][0]));
    assert_eq!(
        made,
        vec![
            ([[0.6, 0.0], [0.6, 1.0]], CreaseKind::Flat(Mountain)),
            ([[0.9, 0.0], [0.9, 1.0]], CreaseKind::Flat(Valley)),
        ]
    );
    // The two layers overlap on both sides of the line now, each pair on
    // the side the parent had: the inner layer toward the base.
    let pairs = |state: &SpatialState| {
        state
            .plane_view_of(face(state, [0.55, 0.5]))
            .unwrap_or_else(|| unreachable!())
            .order()
            .len()
    };
    assert_eq!((pairs(&parent), pairs(&child)), (1, 2));
    let toward_base = [-1.0, 0.0, 0.0];
    for (a, b) in [([0.55, 0.5], [0.95, 0.5]), ([0.7, 0.5], [0.8, 0.5])] {
        assert!(
            lies_toward(&child, face(&child, a), face(&child, b), toward_base),
            "{a:?} over {b:?}"
        );
    }

    let valley = SpatialFold {
        letter: Valley,
        ..mountain.clone()
    };
    let refused = precrease_refused(&parent, &valley, &WHOLE);
    assert_eq!(refused.code(), "fold_sweeps_through_paper", "{refused}");
    assert_eq!(refused.fixes, vec![Fix::OppositeDirection]);

    let pinch = Extent::Pinch {
        at: [0.6, 0.5],
        length: 0.1,
    };
    let pinched = precreased(&parent, &mountain, &pinch, "a pinch across the book");
    in_place(&parent, &pinched, "a pinch across the book");
    let mut marks: Vec<_> = pinched
        .parts()
        .marks
        .iter()
        .map(|m| (m.a[0].min(m.b[0]), m.letter))
        .collect();
    marks.sort_by(|a, b| a.0.total_cmp(&b.0));
    assert_eq!(marks.len(), 2, "{marks:?}");
    assert!((marks[0].0 - 0.6).abs() < 1e-9 && (marks[1].0 - 0.9).abs() < 1e-9);
    assert_eq!((marks[0].1, marks[1].1), (Mountain, Valley));
}

/// A whole precrease whose fold carries paper off its plane: the table's
/// right part, with the strip hanging below it, folds up and over and
/// back, and the strip hangs as it did. The other way would turn the strip
/// through the table.
#[test]
fn a_precrease_that_carries_paper_off_its_plane_leaves_it_where_it_was() {
    let parent = raised_strip(0.75, true, Mountain, 90.0);
    let line = plane_line(
        FoldParent::Spatial(&parent),
        BASE,
        [0.5, 0.2],
        [0.5, 0.8],
        [0.6, 0.5],
    );
    let op = SpatialFold::new(BASE, line.0, line.1, Valley, Turn::FULL);
    let folded = parent
        .precrease(&op, &WHOLE)
        .unwrap_or_else(|e| panic!("{e} {:?}", e.fixes));
    assert_eq!(folded.report.carried, vec![face(&parent, STRIP)]);
    let child = spatial(folded, "the strip carried");
    assert!(SpatialState::make(child.parts().clone()).is_ok());
    in_place(&parent, &child, "the strip carried");
    assert_eq!(child.parts().open, parent.parts().open);
    assert_eq!(
        new_creases(&parent, &child),
        vec![([[0.5, 0.0], [0.5, 1.0]], CreaseKind::Flat(Valley))]
    );
    let other = SpatialFold {
        letter: Mountain,
        ..op
    };
    assert_eq!(
        precrease_refused(&parent, &other, &WHOLE).code(),
        "fold_sweeps_through_paper"
    );
}

/// Over a crease already made at 0°: a pinch of the other letter cuts it,
/// the pinch's piece remembering the new letter; a whole precrease of the
/// other letter makes the whole crease remember it.
#[test]
fn a_precrease_over_a_crease_at_0_remembers_its_own_letter() {
    let parent = precreased(
        &standing_quarter(),
        &across_the_strip(&standing_quarter(), Valley),
        &WHOLE,
        "a valley at 0°",
    );
    assert_eq!(
        creases_on(&parent, 0.9)
            .iter()
            .map(|c| c.1)
            .collect::<Vec<_>>(),
        vec![CreaseKind::Flat(Valley)]
    );
    let mountain = across_the_strip(&parent, Mountain);
    let pinch = Extent::Pinch {
        at: [0.9, 0.5],
        length: 0.1,
    };
    let pinched = precreased(&parent, &mountain, &pinch, "a mountain pinch over it");
    in_place(&parent, &pinched, "a mountain pinch over it");
    let pieces = creases_on(&pinched, 0.9);
    let kinds: Vec<_> = pieces.iter().map(|c| c.1).collect();
    assert_eq!(
        kinds,
        vec![
            CreaseKind::Flat(Valley),
            CreaseKind::Flat(Mountain),
            CreaseKind::Flat(Valley)
        ],
        "{pieces:?}"
    );
    assert!(close(pieces[1].0[0], [0.9, 0.45]) && close(pieces[1].0[1], [0.9, 0.55]));

    let whole = precreased(&parent, &mountain, &WHOLE, "a whole mountain over it");
    in_place(&parent, &whole, "a whole mountain over it");
    assert_eq!(
        creases_on(&whole, 0.9)
            .iter()
            .map(|c| c.1)
            .collect::<Vec<_>>(),
        vec![CreaseKind::Flat(Mountain)]
    );
    assert_eq!(whole.parts().open, parent.parts().open);
}

#[test]
fn a_precrease_of_flat_paper_read_in_3d_is_the_flat_precrease() {
    let book = square()
        .fold(&PlainFold::new(
            x_eq(0.5),
            Side::Positive,
            Direction::Valley,
        ))
        .unwrap_or_else(|e| panic!("{e}"))
        .state;
    let read =
        SpatialState::make(SpatialParts::from_state(&book)).unwrap_or_else(|e| panic!("{e}"));
    let flat_of = |folded: SpatialFolded| -> State {
        match folded.state {
            Normalised::Flat { state, rebase } => {
                assert!(rebase.is_none());
                state
            }
            Normalised::Spatial(_) => panic!("open"),
        }
    };
    for (line, side, direction, at) in [
        (y_eq(0.5), Side::Positive, Direction::Valley, [0.25, 0.5]),
        (y_eq(0.3), Side::Negative, Direction::Mountain, [0.1, 0.3]),
        (x_eq(0.2), Side::Negative, Direction::Valley, [0.2, 0.5]),
    ] {
        let case = format!("{line:?} {direction:?}");
        let plain = PlainFold::new(line, side, direction);
        let op =
            SpatialFold::from_plain(&book, &plain, Turn::FULL).unwrap_or_else(|| unreachable!());
        let flat = book.precrease(&plain).unwrap_or_else(|e| panic!("{e}"));
        let folded = read
            .precrease(&op, &WHOLE)
            .unwrap_or_else(|e| panic!("{e}"));
        assert_eq!(folded.report.fold.created, flat.report.created, "{case}");
        assert_eq!(folded.report.fold.split, flat.report.split, "{case}");
        let spatial = flat_of(folded);
        assert_eq!(
            format!("{:?}", spatial.parts()),
            format!("{:?}", flat.state.parts()),
            "{case}"
        );

        let pinch = Extent::Pinch { at, length: 0.05 };
        let flat = book
            .precrease_extent(&plain, &pinch)
            .unwrap_or_else(|e| panic!("{e}"));
        let spatial = flat_of(
            read.precrease(&op, &pinch)
                .unwrap_or_else(|e| panic!("{e}")),
        );
        assert_eq!(
            format!("{:?}", spatial.parts()),
            format!("{:?}", flat.state.parts()),
            "{case}: pinched"
        );
    }
}
