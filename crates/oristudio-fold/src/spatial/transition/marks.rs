//! The partial creases of a sheet on its way from one state to another, and
//! which of them it is drawn with when.

use std::ops::Range;

use crate::crease_marks::{CreaseMark, less};
use crate::spatial::poses::StatePoses;

use super::paper::{End, Point};

/// Those of both states, each once, so ordered that the ones the sheet is
/// drawn with at any time are a run of them.
#[derive(Debug, Clone, Default)]
pub(super) struct Marks {
    pub ends: Vec<[Point; 2]>,
    start: Range<usize>,
    pub moving: Range<usize>,
    goal: Range<usize>,
}

impl Marks {
    pub fn read(from: &StatePoses, to: &StatePoses) -> Marks {
        let [start, goal] = [from, to].map(marks_of);
        let creases = to.creases.iter();
        let folds = creases.filter(|crease| crease.units.is_some_and(|units| units != 0));
        let folds = folds.map(|fold| [fold.from.into(), fold.to.into()]);
        // Where the paper folds along one, the fold is drawn as soon as it moves.
        let moving = less(&start, folds);
        let folded = less(&start, ends_of(&moving));
        let left_out = less(&moving, ends_of(&goal));
        let kept = less(&moving, ends_of(&left_out));
        let made = less(&goal, ends_of(&start));

        let moves = folded.len();
        let lands = moves + left_out.len();
        let made_from = lands + kept.len();
        let all = [folded, left_out, kept, made];
        let ends: Vec<[Point; 2]> = all.iter().flat_map(|marks| ends_of(marks)).collect();
        Marks {
            start: 0..made_from,
            moving: moves..made_from,
            goal: lands..ends.len(),
            ends,
        }
    }

    pub fn at(&self, end: End) -> Range<usize> {
        match end {
            End::Start => self.start.clone(),
            End::Goal => self.goal.clone(),
        }
    }
}

fn marks_of(state: &StatePoses) -> Vec<CreaseMark> {
    let marks = state.marks.iter().map(|mark| CreaseMark {
        a: mark.from.into(),
        b: mark.to.into(),
        letter: mark.letter,
        made_at: mark.made_at,
    });
    marks.collect()
}

fn ends_of(marks: &[CreaseMark]) -> impl Iterator<Item = [Point; 2]> {
    marks.iter().map(|mark| [mark.a, mark.b])
}
