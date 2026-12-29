//! The paper while a precrease is folded, before it is unfolded again: the
//! middle of a film of one.
//!
//! It folds along the whole line, also where only part of that is creased, as
//! one does by hand, and creases the layers there that the precrease did and
//! no others. Mostly the side that turns can be turned by itself. Layers
//! chosen by themselves ([`State::precrease_chosen`]) may not: a strip folded
//! behind the edge that is turned over is joined to it, and would be creased
//! too. The strip is then turned whole with the edge. No plain fold does that,
//! but one of the other side parts the paper the same: that is made, and all
//! of the paper put back to where that side lay.

use oristudio_geometry::Line;

use super::chosen::crossed;
use super::line::{Axis, classify_for_selection};
use super::{Folded, PlainFold, ResolvedSeed};
use crate::isometry::Isometry;
use crate::pattern::FaceId;
use crate::refusal::{FoldRefusal, Refused, Side};
use crate::state::State;

impl State {
    /// This paper while `precrease`, which was made on it, is folded. Refused
    /// when no fold creases just the layers that it did.
    pub fn precrease_folded(&self, precrease: &Folded) -> Result<State, Refused> {
        let analysis = &precrease.report.analysis;
        let (line, side) = (analysis.line, analysis.side);
        let creased = Creased::by(self, precrease)?;
        // The report's direction is the model's; the view turns it to the
        // viewer's as it does the other way.
        let seen = self.view().model_direction(analysis.direction);
        let turned = |side: Side| {
            let op = PlainFold::new(line, side, seen);
            let seed = ResolvedSeed::Faces(analysis.moving.clone());
            let folded = self.fold_as(&op, &seed, self.step() + 1)?;
            if creased.are_all_of(&folded.report.analysis.moving) {
                Ok(folded.state)
            } else {
                Err(Refused::from(FoldRefusal::PrecreaseUnfoldMovedMore))
            }
        };
        turned(side).or_else(|refused| {
            // A layer that turns about a crease it had is a face of this side.
            let are_all_split = creased.faces.len() == analysis.moving.len();
            let other = are_all_split.then(|| turned(side.opposite()).ok());
            let back = Isometry::reflection(line.n, line.d);
            let folded = other.flatten().and_then(|other| other.moved(&back));
            folded.ok_or(refused)
        })
    }
}

/// The faces a precrease creases where they were not creased.
struct Creased<'a> {
    state: &'a State,
    /// Per face position: the line crosses it, where the precrease creases.
    crossed: Vec<bool>,
    faces: Vec<FaceId>,
}

impl<'a> Creased<'a> {
    fn by(state: &'a State, precrease: &Folded) -> Result<Creased<'a>, Refused> {
        let analysis = &precrease.report.analysis;
        let line = analysis.line;
        let images = &state.geometry().vertex_images;
        let classified = classify_for_selection(images, Axis::new(&line, analysis.side))?;
        let span = precrease.extent.map_or(WHOLE, |ends| span(&line, ends));
        let mut creased = Creased {
            state,
            crossed: crossed(state, &classified, &line, span),
            faces: Vec::new(),
        };
        creased.faces = creased.of(&analysis.moving);
        Ok(creased)
    }

    /// Whether they are all that turning `faces` creases.
    fn are_all_of(&self, faces: &[FaceId]) -> bool {
        self.of(faces) == self.faces
    }

    fn of(&self, faces: &[FaceId]) -> Vec<FaceId> {
        let is_crossed = |&face: &FaceId| {
            let position = self.state.face_position(face);
            position.is_some_and(|position| self.crossed[position])
        };
        let mut crossed: Vec<FaceId> = faces.iter().copied().filter(is_crossed).collect();
        crossed.sort_unstable();
        crossed
    }
}

const WHOLE: [f64; 2] = [f64::NEG_INFINITY, f64::INFINITY];

fn span(line: &Line, [from, to]: [[f64; 2]; 2]) -> [f64; 2] {
    let [from, to] = [line.parameter(from), line.parameter(to)];
    [from.min(to), from.max(to)]
}
