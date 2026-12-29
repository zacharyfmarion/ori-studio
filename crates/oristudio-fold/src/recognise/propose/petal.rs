//! A flap's top layer lifted along a line, its sides folding in to meet.

use super::super::fold::Fold;
use super::super::moving::{Moving, distance, pivot};
use crate::compound::petal::{PetalFold, PetalHinge};
use crate::compound::vertex::VertexChoices;
use crate::numerics::MIN_FEATURE;
use crate::view::Direction;

/// Layers tried as the one lifted, from either side.
const LAYERS: usize = 2;

/// What paper turned over three lines and turned about two points could be.
pub(super) fn lifted(moving: &Moving<'_>, turns: [usize; 2], flips: [usize; 3]) -> Vec<Fold> {
    let [Some(from), Some(to)] = turns.map(|turn| pivot(&moving.motions[turn])) else {
        return Vec::new();
    };
    // The line it is lifted along runs through both points.
    let holds = |flip: &usize| {
        let stays = |p| distance(moving.motions[*flip].apply(p), p) < MIN_FEATURE;
        stays(from) && stays(to)
    };
    let mut folds = Vec::new();
    for petal in flips.into_iter().filter(holds) {
        for direction in [Direction::Valley, Direction::Mountain] {
            for k in moving.outermost(petal, direction).into_iter().take(LAYERS) {
                folds.push(Fold::Petal {
                    op: PetalFold {
                        hinge: PetalHinge::Points { from, to },
                        petal: moving.panel(k).middle,
                        direction,
                    },
                    choices: VertexChoices::default(),
                });
            }
        }
    }
    folds
}
