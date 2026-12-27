//! The ways folded paper can be turned that nobody could tell: a sheet turned
//! a quarter, a base that is the same from both sides.
//!
//! Each piece of the paper lies where another did then. So two pictures of
//! such a model leave open how it was turned in between, and their author, who
//! has the crease pattern of each folded anew, may not know that it was. A
//! step is told as if it had been turned whichever way leaves the most of the
//! paper as it was drawn ([`super::held`]).
//!
//! **What nobody could tell.** The sheet turns about its middle onto itself:
//! it is not turned over, which would show its other side. Every fold then
//! lies where one did that was made the same way, and the folded model lies on
//! itself, its layers in their order. That is asked of all of the paper, not
//! only of what shows: someone who folds along can tell the rest. Creases that
//! lie flat are another matter. Paper keeps one of every fold that was opened
//! again, and nobody looks for them inside a model: they count where they show.

use oristudio_geometry::convex;

use super::change::{Bend, FlatPaper, Point};
use super::drawn::{Drawn, creases_of};
use super::layers::InSight;
use super::moving::distance;
use crate::import::hold::Motion;
use crate::isometry::Isometry;
use crate::numerics::TOL;
use crate::pattern::{CreaseKind, FaceId, Letter};
use crate::scene::top_first;
use crate::sheet_faces::SheetFaces;
use crate::state::State;
use crate::unordered::Unordered;
use crate::view::View;

/// One of those ways.
#[derive(Debug, Clone)]
pub(super) struct Symmetry {
    /// How the sheet turns.
    pub(super) sheet: Isometry,
    /// The face, by position, whose place the first one takes.
    first_takes: usize,
}

impl Symmetry {
    /// Every one there may be, by the folds of `paper` alone.
    pub(super) fn all(paper: &FlatPaper<'_>) -> Vec<Symmetry> {
        let mut turns = sheet_turns(paper.outline());
        if turns.is_empty() {
            return Vec::new();
        }
        let folds: Vec<([Point; 2], Bend)> = paper.folds().collect();
        for bend in [
            Bend::Folded(Letter::Mountain),
            Bend::Folded(Letter::Valley),
            Bend::Unsaid,
        ] {
            let alike = folds.iter().filter(|(_, other)| other.is(bend));
            let alike = Drawn::new(alike.map(|&(ends, _)| ends).collect());
            turns.retain(|turn| {
                let mut these = folds.iter().filter(|(_, other)| *other == bend);
                these.all(|(ends, _)| alike.has(ends.map(|p| turn.apply(p))))
            });
        }
        let first = convex::centroid(paper.ring(0));
        let takes = |turn: &Isometry| paper.face_about(turn.apply(first?));
        turns
            .into_iter()
            .filter_map(|sheet| {
                Some(Symmetry {
                    first_takes: takes(&sheet)?,
                    sheet,
                })
            })
            .collect()
    }

    /// Where it takes the folded model whose faces have these places: over as
    /// well, when that is a reflection. All of the paper goes there as the
    /// first face does, being folded alike from there on.
    pub(super) fn motion(&self, places: &[Isometry]) -> Isometry {
        let there = places[self.first_takes].after(&self.sheet);
        there.since(&places[0])
    }

    /// Whether `state`, which is the paper it was found in, looks the same
    /// when it is turned so, from the side `view` has it.
    pub(super) fn looks_the_same(&self, state: &State, view: &View) -> bool {
        self.keeps_layers(state) && !self.moves_a_crease_in_sight(state, view)
    }

    fn keeps_layers(&self, state: &State) -> bool {
        let places = &state.geometry().isometries;
        let front_up = self.motion(places).front_up();
        let faces = SheetFaces::of(state.faces(), state.vertices());
        // Two of them, where that is on a crease between two that lie flat.
        let takes = |face: FaceId, p: Point| -> Vec<FaceId> {
            let place = state.face_position(face).map(|face| places[face].inverse());
            let there = place.map(|place| self.sheet.apply(place.apply(p)));
            let there = there.map_or_else(Vec::new, |there| faces.touching(there));
            there.into_iter().map(|f| state.faces()[f].id).collect()
        };
        let cells = state.problem().overlay().cells().iter();
        cells.filter(|cell| cell.faces.len() > 1).all(|cell| {
            let Some(middle) = convex::centroid(&cell.polygon) else {
                return true;
            };
            let stack: Vec<Vec<FaceId>> = top_first(state, &cell.faces)
                .into_iter()
                .map(|face| takes(face, middle))
                .collect();
            stack.windows(2).all(|two| {
                let lies_so = |&f| {
                    let mut others = two[1].iter();
                    others.any(|&g| state.above(f, g) == Some(front_up))
                };
                two[0].iter().any(lies_so)
            })
        })
    }

    /// Whether a crease that lies flat, and shows, is not where one was.
    fn moves_a_crease_in_sight(&self, state: &State, view: &View) -> bool {
        let is_flat = |kind| matches!(kind, CreaseKind::Flat(_));
        let here = Drawn::new(creases_of(state, is_flat));
        let turned = |ends: &[Point; 2]| ends.map(|p| self.sheet.apply(p));
        let there = Drawn::new(here.creases().iter().map(turned).collect());
        let without = |these: &Drawn, those: &Drawn| -> Vec<[Point; 2]> {
            let these = these.creases().iter();
            these.flat_map(|&ends| those.missing(ends)).collect()
        };
        let moved = [without(&here, &there), without(&there, &here)].concat();
        !moved.is_empty() && {
            let in_sight = InSight::of(state, view.flipped);
            moved.iter().any(|&ends| in_sight.shows(ends))
        }
    }

    /// `state` turned so, which looks as it did from where it is seen. None
    /// when that does not fold, which only a defect makes happen.
    pub(super) fn turned(&self, state: &State) -> Option<State> {
        let motion = self.motion(&state.geometry().isometries);
        let mut parts = state.parts().clone();
        parts.root_isometry = motion.after(&parts.root_isometry);
        let order = if motion.front_up() {
            state.order().clone()
        } else {
            state.order().turned_over()
        };
        Unordered::new(parts, None).ok()?.state(order).ok()
    }

    /// `state` seen from where it looks as it does from its own view.
    pub(super) fn seen(&self, state: &State) -> State {
        let motion = self.motion(&state.geometry().isometries);
        let view = View::of(&state.view().transform().after(&motion));
        state.with_view(view, state.step())
    }
}

/// The turns that bring a sheet onto itself, but for none.
fn sheet_turns(outline: &[Point]) -> Vec<Isometry> {
    let Some([x, y]) = convex::centroid(outline) else {
        return Vec::new();
    };
    let corners = outline.len();
    let direction = |k: usize| (outline[k][1] - y).atan2(outline[k][0] - x);
    let onto = |by: usize| {
        let Isometry([a, b, _, d, e, _]) = Isometry::rotation(direction(by) - direction(0));
        let turn = Isometry([a, b, x - a * x - b * y, d, e, y - d * x - e * y]);
        let lands = |k: usize| distance(turn.apply(outline[k]), outline[(k + by) % corners]);
        (0..corners).all(|k| lands(k) < TOL).then_some(turn)
    };
    (1..corners).filter_map(onto).collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_sheet_turns_onto_itself_as_often_as_its_corners_are_alike() {
        let turns = |outline: &[Point]| sheet_turns(outline).len();
        let square = [[0.0, 0.0], [1.0, 0.0], [1.0, 1.0], [0.0, 1.0]];
        assert_eq!(turns(&square), 3);
        assert_eq!(turns(&square.map(|[x, y]| [x, 0.6 * y])), 1);
        assert_eq!(turns(&square.map(|[x, y]| [x + 0.2 * y, 0.6 * y])), 1);
        assert_eq!(turns(&[[0.0, 0.0], [1.0, 0.0], [1.0, 1.0], [0.0, 0.8]]), 0);
        let corner = |k: u32| (f64::from(k) * std::f64::consts::TAU / 6.0).sin_cos();
        let hexagon: Vec<Point> = (0..6).map(corner).map(|(y, x)| [x, y]).collect();
        assert_eq!(turns(&hexagon), 5);
        assert_eq!(turns(&[hexagon[0], hexagon[2], hexagon[4]]), 2);
    }
}
