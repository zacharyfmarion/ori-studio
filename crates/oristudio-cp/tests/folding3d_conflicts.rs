//! Where a figure is marked as impossible.
//!
//! Nearly every shape is a strip of paper creased straight across. A strip has
//! no vertex inside it, so the admission checks have nothing to say, and its
//! cross section is a path a reader can draw: each panel is a step, and each
//! crease turns it left by its angle.

use oristudio_cp::folding::FoldedFigureModel;
use oristudio_cp::folding3d::wire::{Fold3dOrderWire, Fold3dVerdict};
use oristudio_cp::folding3d::{
    Fold3dGivenOrder, Fold3dSession, Fold3dSnapshot, Fold3dTolerances, census_placement,
    face_crossings,
};
use oristudio_cp::geometry::{FoldMagnitude, LineColor, LineSegment, Point};
use oristudio_cp::io::fold::import_fold_document;
use treemaker_fold::FoldDocument;

mod common;

const WIDTH: f64 = 1.0;

fn border(a: Point, b: Point) -> LineSegment {
    LineSegment::with_color(a, b, LineColor::Black0)
}

fn crease(a: Point, b: Point, degrees: f64) -> LineSegment {
    let color = if degrees < 0.0 {
        LineColor::Red1
    } else {
        LineColor::Blue2
    };
    let mut segment = LineSegment::with_color(a, b, color);
    segment.fold_magnitude = if degrees.abs() == 180.0 {
        None
    } else {
        FoldMagnitude::from_degrees(degrees.abs())
    };
    segment
}

/// Panels of the given lengths, with a crease of each angle between them.
fn strip(lengths: &[f64], degrees: &[f64]) -> Vec<LineSegment> {
    assert_eq!(lengths.len(), degrees.len() + 1);
    let mut segments = vec![border(Point::new(0.0, 0.0), Point::new(WIDTH, 0.0))];
    let mut at = 0.0;
    for (panel, length) in lengths.iter().enumerate() {
        let (from, to) = (at, at + length);
        at = to;
        for x in [0.0, WIDTH] {
            segments.push(border(Point::new(x, from), Point::new(x, to)));
        }
        let (a, b) = (Point::new(0.0, to), Point::new(WIDTH, to));
        segments.push(match degrees.get(panel) {
            Some(&angle) => crease(a, b, angle),
            None => border(a, b),
        });
    }
    segments
}

/// A folded strip, and what the figure says of it in panels rather than faces.
struct Folded {
    session: Fold3dSession,
    /// The panel each face is.
    panel: Vec<usize>,
}

impl Folded {
    fn new(lengths: &[f64], degrees: &[f64]) -> Self {
        let segments = strip(lengths, degrees);
        let session = Fold3dSession::new(&segments, 1, FoldedFigureModel::default())
            .unwrap_or_else(|error| panic!("{lengths:?} at {degrees:?}: {error}"));
        Self::of(session, lengths)
    }

    fn of(session: Fold3dSession, lengths: &[f64]) -> Self {
        let placement = &session.admission().placement;
        let panel = placement
            .rings
            .iter()
            .map(|ring| {
                let middle =
                    ring.iter().map(|&v| placement.points[v].y).sum::<f64>() / ring.len() as f64;
                let mut end = 0.0;
                lengths
                    .iter()
                    .position(|length| {
                        end += length;
                        middle < end
                    })
                    .unwrap_or_else(|| panic!("a face lies past the strip"))
            })
            .collect();
        Self { session, panel }
    }

    fn snapshot(&self) -> Fold3dSnapshot {
        self.session.snapshot()
    }

    fn marked_panels(&self) -> Vec<usize> {
        let mut panels: Vec<usize> = self
            .session
            .render_model()
            .conflict_faces
            .iter()
            .map(|&face| self.panel[face as usize])
            .collect();
        panels.sort_unstable();
        panels
    }

    /// The marked lines, each as the height along the strip it was cut from
    /// would have if `panel` were laid flat again, and its length.
    fn marked_lines(&self, panel: usize) -> Vec<(f64, f64)> {
        let face = self
            .panel
            .iter()
            .position(|&p| p == panel)
            .unwrap_or_else(|| panic!("no panel {panel}"));
        let flat = self.session.admission().placement.face_transforms[face].inverse();
        self.session
            .render_model()
            .conflict_lines
            .chunks_exact(6)
            .map(|line| {
                let a = flat.apply([line[0], line[1], line[2]]);
                let b = flat.apply([line[3], line[4], line[5]]);
                for [x, y, z] in [a, b] {
                    assert!(z.abs() < 1e-9, "the line is off panel {panel}: {x} {y} {z}");
                }
                assert!((a[1] - b[1]).abs() < 1e-9, "the line runs across the strip");
                (a[1], (a[0] - b[0]).abs())
            })
            .collect()
    }
}

fn close(found: &[(f64, f64)], want: &[(f64, f64)]) -> bool {
    found.len() == want.len()
        && found
            .iter()
            .zip(want)
            .all(|(a, b)| (a.0 - b.0).abs() < 1e-9 && (a.1 - b.1).abs() < 1e-9)
}

/// Up, over and down through the first panel, with a crease just where it goes
/// through: the crossed panel and both panels at that crease are marked, along
/// the crease.
#[test]
fn a_crease_passing_through_a_panel_marks_all_three() {
    let folded = Folded::new(&[3.0, 1.0, 1.0, 1.0, 2.0], &[90.0, 90.0, 90.0, 30.0]);
    let snapshot = folded.snapshot();
    assert_eq!(
        snapshot.verdict,
        Fold3dVerdict::TransversalCrossing { crossings: 1 }
    );
    assert_eq!(folded.marked_panels(), vec![0, 3, 4]);
    // One panel's length back from the first crease, and the full width across.
    assert!(
        close(&folded.marked_lines(0), &[(2.0, WIDTH)]),
        "{:?}",
        folded.marked_lines(0)
    );
}

/// A crossing is a fact about where the paper lies, so it is told and marked
/// when the layers cannot be ordered too.
#[test]
fn a_crossing_is_kept_when_the_layers_cannot_be_ordered() {
    let folded = Folded::new(
        &[1.0, 1.0, 1.0, 1.0, 0.5, 1.0, 0.5],
        &[90.0, 180.0, 90.0, 90.0, 90.0, 30.0],
    );
    let snapshot = folded.snapshot();
    assert!(
        matches!(
            snapshot.verdict,
            Fold3dVerdict::NoLayerOrder {
                reason: Fold3dOrderWire::ContradictorySeeds { .. }
            }
        ),
        "{:?}",
        snapshot.verdict
    );
    // The crease goes through both layers of the pinched stack at once, so it
    // is two crossings on one line.
    assert_eq!((snapshot.crossing_count, snapshot.crossings.len()), (2, 2));
    assert_eq!(folded.marked_panels(), vec![1, 2, 5, 6]);
    assert!(
        close(&folded.marked_lines(1), &[(1.5, WIDTH)]),
        "{:?}",
        folded.marked_lines(1)
    );
}

/// Two layers that each have to lie above the other are marked and bring no
/// line, whether two rules name them outright or it takes a third layer to see.
/// They are the two the reason names.
#[test]
fn layers_that_contradict_each_other_are_marked_without_a_line() {
    // Folded in half and bent the wrong way: the fold puts one panel on top,
    // and the panels beside them need the other there.
    let bent = Folded::new(&[1.0; 4], &[90.0, 180.0, 90.0]);
    // A short panel between two long ones, folded the same way twice: each long
    // panel is in the way of the other's crease. The last panel only makes it a
    // 3D figure.
    let wrapped = Folded::new(&[3.0, 1.0, 3.0, 1.0], &[180.0, 180.0, 90.0]);
    for (folded, outright, panels) in [(&bent, true, [1, 2]), (&wrapped, false, [0, 2])] {
        let snapshot = folded.snapshot();
        let Fold3dVerdict::NoLayerOrder { reason } = snapshot.verdict else {
            panic!("{:?}", snapshot.verdict);
        };
        let (named_outright, upper, lower) = match reason {
            Fold3dOrderWire::ContradictorySeeds { upper, lower, .. } => (true, upper, lower),
            Fold3dOrderWire::ContradictoryLayers { upper, lower } => (false, upper, lower),
            _ => panic!("{reason:?}"),
        };
        assert_eq!(named_outright, outright);
        let mut named = [folded.panel[upper], folded.panel[lower]];
        named.sort_unstable();
        assert_eq!(named, panels);
        assert_eq!(folded.marked_panels(), panels);
        assert_eq!(snapshot.crossing_count, 0);
        assert_eq!(folded.marked_lines(0), Vec::new());
    }
}

/// One pair at a time, as a flat fold tells it: the next is marked once the
/// first is put right.
#[test]
fn one_pair_of_layers_is_marked_however_many_contradict() {
    for (first_fold, panels) in [(180.0, [1, 2]), (-180.0, [4, 5])] {
        let folded = Folded::new(&[1.0; 7], &[90.0, first_fold, 90.0, 90.0, 180.0, 90.0]);
        assert_eq!(folded.marked_panels(), panels);
    }
}

/// A search that comes back with nothing is no proof, so nothing is marked.
/// Its reason counts the faces and pairs it went through.
#[test]
fn layers_nothing_proves_wrong_are_left_unmarked() {
    let folded = Folded::new(
        &[4.0, 1.0, 1.0, 1.0, 1.0, 3.0, 4.0],
        &[180.0, -180.0, -180.0, -180.0, 180.0, -90.0],
    );
    let Fold3dVerdict::NoLayerOrder {
        reason: Fold3dOrderWire::NoLayerOrder {
            faces, variables, ..
        },
    } = folded.snapshot().verdict
    else {
        panic!("{:?}", folded.snapshot().verdict);
    };
    assert_eq!((faces, variables), (6, 15));
    assert_eq!(folded.marked_panels(), Vec::<usize>::new());
    assert_eq!(folded.marked_lines(0), Vec::new());
}

/// Pleats with a square panel at the end, which has to go up through the two
/// that stick out past it. What the pleats and that panel force runs in a circle
/// right through one stack, so there is not one way to arrange it.
#[test]
fn a_stack_that_can_be_arranged_no_way_at_all_is_marked() {
    let folded = Folded::new(
        &[1.0, 1.0, 1.0, 1.0, 1.5, 1.5, 1.0, 1.0, 1.0, 1.0],
        &[
            -180.0, 180.0, -180.0, 180.0, -180.0, 180.0, -180.0, 180.0, 90.0,
        ],
    );
    assert!(
        matches!(
            folded.snapshot().verdict,
            Fold3dVerdict::NoLayerOrder { .. }
        ),
        "{:?}",
        folded.snapshot().verdict
    );
    assert_eq!(folded.marked_panels(), vec![4, 6]);
}

/// Up, over and down through the first panel, which no crease or vertex of the
/// strip is anywhere near.
#[test]
fn a_panel_passing_through_another_marks_both() {
    let through = Folded::new(&[3.0, 1.0, 1.0, 3.0], &[90.0; 3]);
    let snapshot = through.snapshot();
    assert_eq!(
        snapshot.verdict,
        Fold3dVerdict::FaceCrossing { crossings: 1 }
    );
    assert_eq!(snapshot.crossing_count, 0, "no crease passes through paper");
    assert_eq!(through.marked_panels(), vec![0, 3]);
    // The same line is two along the first panel and one along the last.
    for (panel, along) in [(0, 2.0), (3, 6.0)] {
        let found = through.marked_lines(panel);
        assert!(close(&found, &[(along, WIDTH)]), "{panel}: {found:?}");
    }

    // Short of it, and just reaching it, the last panel goes through nothing.
    for last in [0.8, 1.0] {
        let clear = Folded::new(&[3.0, 1.0, 1.0, last], &[90.0; 3]);
        assert_eq!(clear.snapshot().verdict, Fold3dVerdict::Folded, "{last}");
        assert_eq!(clear.marked_panels(), Vec::<usize>::new(), "{last}");
        assert_eq!(clear.marked_lines(0), Vec::new(), "{last}");
    }
}

/// How far through counts, and that it is the paper that is measured: beside a
/// crease the paper goes on over it, unless it turns back or runs along the
/// panel it came through.
#[test]
fn paper_counts_as_through_once_it_comes_out_far_enough() {
    let crosses = |lengths: &[f64], degrees: &[f64]| {
        let folded = Folded::new(lengths, degrees);
        let marked = !folded.marked_panels().is_empty();
        assert_eq!(
            marked,
            folded.snapshot().verdict == Fold3dVerdict::FaceCrossing { crossings: 1 },
            "{lengths:?} at {degrees:?}"
        );
        marked
    };
    let limit = Fold3dTolerances::DEFAULT.poke_through_relative;

    // A panel that ends just past the other one. The strip is six long and a bit.
    let end = |past: f64| crosses(&[3.0, 1.0, 1.0, 1.0 + past], &[90.0; 3]);
    assert!(!end(6.0 * limit * 0.98));
    assert!(end(6.0 * limit * 1.02));

    // The same hair past it, with more paper beyond the next crease.
    let past = 1e-4;
    let and_on = |turn: f64| crosses(&[3.0, 1.0, 1.0, 1.0 + past, 1.0], &[90.0, 90.0, 90.0, turn]);
    assert!(and_on(30.0), "the paper carries on");
    assert!(and_on(-60.0), "and does so whichever way it bends");
    assert!(!and_on(180.0), "folded back on itself it does not");
    assert!(
        !and_on(90.0),
        "nor does it get away running along the panel"
    );
    // Creased again before it is out, it has come out all the same.
    assert!(crosses(
        &[3.0, 1.0, 1.0, 1.0 + past, 0.005, 1.0],
        &[90.0, 90.0, 90.0, 30.0, -30.0]
    ));
}

/// The way the paper is followed can run exactly through a point where creases
/// meet, and rounding must not lose it there: here every way does, on the same
/// sheet turned to all sorts of angles.
#[test]
fn paper_is_followed_through_a_point_where_creases_meet() {
    let last = 6.0 + 1e-4;
    let mut segments = strip(
        &[3.0, 1.0, 1.0, last - 5.0, 0.25, 0.75],
        &[90.0, 90.0, 90.0, 30.0, 0.0],
    );
    // Three points on the last folded crease, straight on from where the
    // crossing is looked at, each with unfolded creases fanning out beyond it.
    let at = segments
        .iter()
        .position(|s| s.a.y == s.b.y && (s.a.y - last).abs() < 1e-9)
        .expect("the last folded crease");
    let y = segments.remove(at).a.y;
    let far = y + 0.25;
    let at = segments
        .iter()
        .position(|s| s.a.y == s.b.y && (s.a.y - far).abs() < 1e-9)
        .expect("the unfolded crease beyond it");
    let far = segments.remove(at).a.y;
    for quarter in 0..4 {
        let (x0, x1) = (0.25 * f64::from(quarter), 0.25 * f64::from(quarter + 1));
        segments.push(crease(Point::new(x0, y), Point::new(x1, y), 30.0));
        segments.push(crease(Point::new(x0, far), Point::new(x1, far), 0.0));
        segments.push(crease(Point::new(x1, y), Point::new(x0, far), 0.0));
        if quarter < 3 {
            segments.push(crease(Point::new(x1, y), Point::new(x1, far), 0.0));
        }
    }
    for turn in 0..360 {
        let (sin, cos) = f64::from(turn).to_radians().sin_cos();
        let turned: Vec<LineSegment> = segments
            .iter()
            .map(|segment| {
                let point = |p: Point| Point::new(cos * p.x - sin * p.y, sin * p.x + cos * p.y);
                let mut segment = segment.clone();
                (segment.a, segment.b) = (point(segment.a), point(segment.b));
                segment
            })
            .collect();
        let session = Fold3dSession::new(&turned, 1, FoldedFigureModel::default())
            .unwrap_or_else(|error| panic!("turned {turn}: {error}"));
        assert_eq!(
            session.snapshot().verdict,
            Fold3dVerdict::FaceCrossing { crossings: 1 },
            "turned {turn}"
        );
    }
}

/// What the faces do is told whatever becomes of the layers: here two of them
/// cannot be ordered, and a later panel goes through both.
#[test]
fn a_face_crossing_is_kept_when_the_layers_cannot_be_ordered() {
    let folded = Folded::new(
        &[1.0, 1.0, 1.0, 1.0, 0.5, 1.5],
        &[90.0, 180.0, 90.0, 90.0, 90.0],
    );
    assert!(
        matches!(
            folded.snapshot().verdict,
            Fold3dVerdict::NoLayerOrder { .. }
        ),
        "{:?}",
        folded.snapshot().verdict
    );
    assert_eq!(folded.marked_panels(), vec![1, 2, 5]);
    // Both layers lie in one plane, so it is one line through the two.
    let found = folded.marked_lines(1);
    assert!(close(&found, &[(1.5, WIDTH)]), "{found:?}");
}

/// `segments` folded with an order that names every face and orders none.
fn given_its_order(segments: &[LineSegment]) -> Fold3dSession {
    let model = FoldedFigureModel::default;
    let placement = Fold3dSession::new(segments, 1, model())
        .unwrap_or_else(|error| panic!("{error}"))
        .admission()
        .placement
        .clone();
    let given = Fold3dGivenOrder {
        faces: placement
            .rings
            .iter()
            .map(|ring| {
                let sum = ring.iter().fold([0.0; 2], |sum, &v| {
                    [
                        sum[0] + placement.points[v].x,
                        sum[1] + placement.points[v].y,
                    ]
                });
                sum.map(|total| total / ring.len() as f64)
            })
            .collect(),
        orders: Vec::new(),
        cells: Vec::new(),
    };
    Fold3dSession::with_given_order(segments, 1, model(), given)
        .unwrap_or_else(|error| panic!("{error}"))
}

/// An order the creases came with changes nothing about where the paper is.
#[test]
fn a_figure_given_its_order_is_checked_too() {
    let lengths = [3.0, 1.0, 1.0, 3.0];
    let searched = Folded::new(&lengths, &[90.0; 3]);
    let folded = Folded::of(given_its_order(&strip(&lengths, &[90.0; 3])), &lengths);
    assert_eq!(folded.snapshot().verdict, searched.snapshot().verdict);
    assert_eq!(folded.marked_panels(), vec![0, 3]);
    assert!(close(&folded.marked_lines(0), &[(2.0, WIDTH)]));
}

/// A crease that goes through a panel lies right in it, and it is rounding that
/// leaves one of its own panels a hair past the other side, or neither. The
/// figure says the same at any size and any turn, searched or given its order.
#[test]
fn a_crease_through_a_panel_is_one_line_however_the_numbers_round() {
    // The last crease goes through the first panel. In the second strip it goes
    // through the fourth as well, just where that one crosses the first.
    let one_panel = strip(&[3.0, 1.0, 1.0, 1.0, 2.0], &[90.0, 90.0, 90.0, 30.0]);
    let two_panels = strip(
        &[2.0, 1.0, 1.0, 2.0, 1.0, 2.0_f64.sqrt(), 0.5],
        &[90.0, 90.0, 90.0, -90.0, -135.0, -20.0],
    );
    for (segments, crossings, faces) in [(one_panel, 1, 3), (two_panels, 3, 4)] {
        for size in [1.0, 0.3, 333.3] {
            for turn in 0..12 {
                let (sin, cos) = (f64::from(turn) * 29.0).to_radians().sin_cos();
                let place = |p: Point| {
                    Point::new(
                        size * (cos * p.x - sin * p.y),
                        size * (sin * p.x + cos * p.y),
                    )
                };
                let turned: Vec<LineSegment> = segments
                    .iter()
                    .map(|segment| LineSegment {
                        a: place(segment.a),
                        b: place(segment.b),
                        ..segment.clone()
                    })
                    .collect();
                let searched = Fold3dSession::new(&turned, 1, FoldedFigureModel::default())
                    .unwrap_or_else(|error| panic!("{error}"));
                for (session, order) in
                    [(searched, "searched"), (given_its_order(&turned), "given")]
                {
                    let render = session.render_model();
                    assert_eq!(
                        (
                            session.snapshot().verdict,
                            render.conflict_faces.len(),
                            render.conflict_lines.len() / 6,
                        ),
                        (Fold3dVerdict::TransversalCrossing { crossings }, faces, 1),
                        "size {size}, turn {turn}, order {order}"
                    );
                }
            }
        }
    }
}

fn session_of(relative: &str) -> Fold3dSession {
    let path = common::repo_root().join("tests/fixtures").join(relative);
    let raw = std::fs::read_to_string(&path)
        .unwrap_or_else(|error| panic!("read {}: {error}", path.display()));
    let document: FoldDocument = serde_json::from_str(&raw)
        .unwrap_or_else(|error| panic!("parse {}: {error}", path.display()));
    let model = import_fold_document(&document)
        .unwrap_or_else(|error| panic!("import {}: {error:?}", path.display()));
    Fold3dSession::new(&model.line_segments, 1, FoldedFigureModel::default())
        .unwrap_or_else(|error| panic!("{relative}: {error}"))
}

/// Folded past what it can do, a vertex sends its paper through itself: the
/// figure names the vertex and marks the paper, along lines that leave it.
#[test]
fn a_vertex_that_passes_through_itself_is_marked_from_the_vertex_out() {
    let session = session_of("fold-angle/self-intersecting-vertex.fold");
    let snapshot = session.snapshot();
    assert_eq!(
        snapshot.verdict,
        Fold3dVerdict::LocalCrossing { vertices: 1 }
    );
    let vertex = snapshot.diagnostics.local_crossings[0];
    let placement = &session.admission().placement;
    let (face, corner) = placement
        .rings
        .iter()
        .enumerate()
        .find_map(|(face, ring)| {
            let at = ring.iter().position(|&v| {
                let point = placement.points[v];
                (point.x - vertex.x).hypot(point.y - vertex.y) < 1e-9
            })?;
            Some((face, at))
        })
        .expect("the vertex is a corner of some face");
    let tip = placement.face_points[face][corner];

    let render = session.render_model();
    assert_eq!(render.conflict_faces.len(), 3);
    assert_eq!(render.conflict_lines.len(), 2 * 6);
    for line in render.conflict_lines.chunks_exact(6) {
        let far_from_tip = |end: &[f64]| {
            end.iter()
                .zip(tip)
                .map(|(a, b)| (a - b).powi(2))
                .sum::<f64>()
                .sqrt()
        };
        let nearest = far_from_tip(&line[..3]).min(far_from_tip(&line[3..]));
        assert!(nearest < 1e-6 * placement.span, "{line:?} misses {tip:?}");
    }
}

/// A figure that folds has nothing marked, and is nowhere near having it: not
/// even at a hundredth of the limit.
#[test]
fn a_figure_that_folds_has_nothing_marked() {
    for name in [
        "fold-angle/valid-waterbomb-vertex.fold",
        "fold-angle-3d/hinge_90.fold",
        "fold-angle-3d/hole_vertex_90.fold",
        "fold-angle-3d/box_90.fold",
        "fold-angle-3d/spikes_small.fold",
        "fold-angle-3d/spikes_large.fold",
    ] {
        let session = session_of(name);
        assert_eq!(session.snapshot().verdict, Fold3dVerdict::Folded, "{name}");
        let render = session.render_model();
        assert!(render.conflict_faces.is_empty(), "{name}");
        assert!(render.conflict_lines.is_empty(), "{name}");
        let placement = &session.admission().placement;
        let strict = Fold3dTolerances {
            poke_through_relative: Fold3dTolerances::DEFAULT.poke_through_relative * 1e-2,
            ..Fold3dTolerances::DEFAULT
        };
        let (index, _) = census_placement(placement, strict);
        let found = face_crossings(placement, &index, strict).expect("not cancelled");
        assert_eq!(found.line_count(), 0, "{name}");
    }
}
