//! Creases by where they are on the sheet, whichever pieces a pattern draws
//! them in.

use oristudio_geometry::convex;

use super::change::Point;
use crate::crease_marks::{covered_within, uncovered};
use crate::index::BoxIndex;
use crate::pattern::{Crease, CreaseKind};
use crate::state::State;

/// How far apart the same crease can be in two files that round it, which is
/// still far nearer than two creases ever are.
pub(super) const SAME_PLACE: f64 = 1e-3;

/// A shorter piece of crease is what rounding leaves over.
pub(super) const LEAST: f64 = 5e-3;

/// See the module docs.
pub(super) struct Drawn {
    creases: Vec<[Point; 2]>,
    boxes: BoxIndex,
}

impl Drawn {
    pub(super) fn new(creases: Vec<[Point; 2]>) -> Drawn {
        let boxes = creases.iter().map(|ends| convex::bounding_box(ends));
        Drawn {
            boxes: BoxIndex::new(boxes.collect()),
            creases,
        }
    }

    /// Every crease of a state, folded or not.
    pub(super) fn of_state(state: &State) -> Drawn {
        Drawn::new(creases_of(state, |kind| kind != CreaseKind::Border))
    }

    pub(super) fn creases(&self) -> &[[Point; 2]] {
        &self.creases
    }

    /// Where along a segment none of these is, in fractions of the way.
    fn gaps(&self, segment: [Point; 2]) -> Vec<[f64; 2]> {
        let near = self
            .boxes
            .query(&convex::bounding_box(&segment), SAME_PLACE);
        let covered = near
            .into_iter()
            .filter_map(|k| covered_within(segment, self.creases[k], SAME_PLACE))
            .collect();
        uncovered(covered, length(segment), LEAST)
    }

    /// Where along a segment one of these is.
    pub(super) fn stretches(&self, segment: [Point; 2]) -> Vec<[f64; 2]> {
        uncovered(self.gaps(segment), length(segment), LEAST)
    }

    /// The parts of a segment where none of these is.
    pub(super) fn missing(&self, segment: [Point; 2]) -> Vec<[Point; 2]> {
        let gaps = self.gaps(segment).into_iter();
        gaps.map(|span| span.map(|u| between(segment, u))).collect()
    }

    pub(super) fn has(&self, segment: [Point; 2]) -> bool {
        self.gaps(segment).is_empty()
    }
}

/// The creases of a state that are of some kind, its marks being creases that
/// are not folded.
pub(super) fn creases_of(state: &State, wanted: impl Fn(CreaseKind) -> bool) -> Vec<[Point; 2]> {
    let creases = state.creases().iter().filter(|crease| wanted(crease.kind));
    let marks = state.crease_marks().iter();
    let marks = marks.filter(|mark| wanted(CreaseKind::Flat(mark.letter)));
    creases
        .map(|crease| ends_of(state, crease))
        .chain(marks.map(|mark| [mark.a, mark.b]))
        .collect()
}

pub(super) fn ends_of(state: &State, crease: &Crease) -> [Point; 2] {
    crease.vertices.map(|v| state.vertices()[v.index()])
}

pub(super) fn length([a, b]: [Point; 2]) -> f64 {
    (b[0] - a[0]).hypot(b[1] - a[1])
}

/// The point a fraction of the way from one point to another.
pub(super) fn between([a, b]: [Point; 2], u: f64) -> Point {
    [a[0] + (b[0] - a[0]) * u, a[1] + (b[1] - a[1]) * u]
}
