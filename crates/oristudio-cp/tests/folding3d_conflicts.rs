//! Where a figure is marked as impossible.
//!
//! Every shape is a strip of paper creased straight across. A strip has no
//! vertex inside it, so the admission checks have nothing to say, and its cross
//! section is a path a reader can draw: each panel is a step, and each crease
//! turns it left by its angle.

use oristudio_cp::folding::FoldedFigureModel;
use oristudio_cp::folding3d::wire::{Fold3dOrderWire, Fold3dVerdict};
use oristudio_cp::folding3d::{Fold3dSession, Fold3dSnapshot};
use oristudio_cp::geometry::{FoldMagnitude, LineColor, LineSegment, Point};

const WIDTH: f64 = 1.0;

fn border(a: Point, b: Point) -> LineSegment {
    LineSegment::with_color(a, b, LineColor::Black0)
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
        let Some(&angle) = degrees.get(panel) else {
            segments.push(border(a, b));
            continue;
        };
        let color = if angle < 0.0 {
            LineColor::Red1
        } else {
            LineColor::Blue2
        };
        let mut crease = LineSegment::with_color(a, b, color);
        crease.fold_magnitude = if angle.abs() == 180.0 {
            None
        } else {
            FoldMagnitude::from_degrees(angle.abs())
        };
        segments.push(crease);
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
#[test]
fn layers_that_contradict_each_other_are_marked_without_a_line() {
    // Folded in half and bent the wrong way: the fold puts one panel on top,
    // and the panels beside them need the other there.
    let bent = Folded::new(&[1.0; 4], &[90.0, 180.0, 90.0]);
    // A short panel between two long ones, folded the same way twice: each long
    // panel is in the way of the other's crease. The last panel only makes it a
    // 3D figure.
    let wrapped = Folded::new(&[3.0, 1.0, 3.0, 1.0], &[180.0, 180.0, 90.0]);
    for (folded, panels) in [(&bent, vec![1, 2]), (&wrapped, vec![0, 2])] {
        let snapshot = folded.snapshot();
        assert!(
            matches!(snapshot.verdict, Fold3dVerdict::NoLayerOrder { .. }),
            "{:?}",
            snapshot.verdict
        );
        assert_eq!(snapshot.crossing_count, 0);
        assert_eq!(folded.marked_panels(), panels);
        assert_eq!(folded.marked_lines(0), Vec::new());
    }
    // And the reason counts the faces and pairs it is about.
    let Fold3dVerdict::NoLayerOrder {
        reason: Fold3dOrderWire::NoLayerOrder {
            faces, variables, ..
        },
    } = wrapped.snapshot().verdict
    else {
        panic!("{:?}", wrapped.snapshot().verdict);
    };
    assert_eq!((faces, variables), (3, 3));
}
