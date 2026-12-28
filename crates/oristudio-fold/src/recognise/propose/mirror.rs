//! Paper turned over one line.
//!
//! Its layers as they were, it was folded over the line, or in between the
//! layers it meets there. Any of its creases turned round, and it was pushed:
//! its layers open and close again the other way, inside or outside the
//! paper it grows from, or it sinks.

use std::collections::HashMap;

use oristudio_geometry::Line;

use super::super::aim::Aim;
use super::super::change::{Point, Seam};
use super::super::fold::Fold;
use super::super::moving::{Moving, STILL, axis};
use crate::compound::reverse::{ReverseChoices, ReverseFold, ReverseKind};
use crate::compound::sink::{SinkChoices, SinkFold, SinkKind, Unsink};
use crate::compound::tuck::{TuckChoices, TuckFold};
use crate::fold::{ClosurePolicy, Placement, PlainFold, Seed};
use crate::pattern::FaceId;
use crate::refusal::Side;
use crate::view::Direction;

/// Paper that one line turns over, read once for every fold it could be.
pub(in super::super) struct Mirror<'m, 'a> {
    moving: &'m Moving<'a>,
    panels: Vec<usize>,
    line: Line,
    /// The side of the line the paper was on.
    side: Side,
    /// A sheet point in each part of it.
    flaps: Vec<Point>,
    /// Which way it turns by the creases it turns about, the likelier first:
    /// both when they do not agree.
    directions: Vec<Direction>,
    /// Those creases only open.
    opens: bool,
    /// Creases within it turn round.
    turns_round: bool,
}

impl<'m, 'a> Mirror<'m, 'a> {
    /// The paper that makes `motion`; None when it hangs on no still paper.
    pub(in super::super) fn read(moving: &'m Moving<'a>, motion: usize) -> Option<Mirror<'m, 'a>> {
        let panels = moving.making(motion);
        let hinges = moving.between(motion, STILL);
        let line = moving
            .line(hinges.first()?)
            .or_else(|| axis(&moving.motions[motion]))?;
        let largest = moving.largest(&panels)?;
        let side = Side::of_point(&line, moving.middle(largest))?;
        let inside = |seam: &&Seam| moving.sides(seam) == [motion, motion];
        Some(Mirror {
            line,
            side,
            flaps: moving.flaps(&panels),
            directions: directions(moving, &hinges),
            opens: hinges.iter().all(|seam| !seam.now.is_folded()),
            turns_round: moving
                .change
                .seams
                .iter()
                .filter(inside)
                .any(Seam::turns_round),
            moving,
            panels,
        })
    }

    fn seed(&self) -> Seed {
        Seed::Flaps {
            at: self.flaps.clone(),
        }
    }

    /// Folded over the line: a valley, a mountain or an unfold.
    pub(in super::super) fn plain(&self) -> Vec<Fold> {
        if self.turns_round {
            return Vec::new();
        }
        let fold = |&direction: &Direction| Fold::Plain {
            op: PlainFold {
                line: self.line,
                side: self.side,
                direction,
                seed: self.seed(),
                placement: Placement::OnTop,
                closure: ClosurePolicy::Include,
            },
            opens: self.opens,
        };
        self.directions.iter().map(fold).collect()
    }

    /// Pushed in, or turned out over the rest: a reverse fold.
    pub(in super::super) fn reversed(&self) -> Vec<Fold> {
        if !self.turns_round {
            return Vec::new();
        }
        [ReverseKind::Inside, ReverseKind::Outside]
            .map(|kind| Fold::Reverse {
                op: ReverseFold {
                    line: self.line,
                    side: self.side,
                    anchor: self.seed(),
                    kind,
                },
                choices: ReverseChoices::default(),
            })
            .to_vec()
    }

    /// Out of the paper it was sunk into, or sunk into the paper around it.
    pub(in super::super) fn sunk(&self) -> Vec<Fold> {
        if !self.turns_round {
            return Vec::new();
        }
        let sink = |kind| Fold::Sink {
            op: SinkFold {
                line: self.line,
                side: self.side,
                anchor: self.seed(),
                kind,
            },
            choices: SinkChoices::default(),
        };
        let unsink = Fold::Unsink {
            op: Unsink {
                line: self.line,
                side: self.side,
                anchor: self.seed(),
            },
            choices: SinkChoices::default(),
        };
        vec![unsink, sink(SinkKind::Closed), sink(SinkKind::Open)]
    }

    /// Folded in between the layers it lands among: against the nearest one
    /// that comes to lie over it, for paper that rises, or against the
    /// nearest over each part of it.
    pub(in super::super) fn tucked(&self, aim: &Aim<'_>) -> Vec<Fold> {
        if self.turns_round {
            return Vec::new();
        }
        let view = self.moving.state.view();
        let mut folds = Vec::new();
        for direction in [Direction::Valley, Direction::Mountain] {
            let up = view.model_direction(direction) == Direction::Valley;
            let targets = self.against(aim, up);
            let [target, others @ ..] = targets.as_slice() else {
                continue;
            };
            let tuck = |additional: &[Point]| Fold::Tuck {
                op: TuckFold {
                    line: self.line,
                    side: self.side,
                    direction,
                    seed: self.seed(),
                    target: *target,
                    additional_targets: additional.to_vec(),
                },
                choices: TuckChoices::default(),
            };
            folds.push(tuck(&[]));
            if !others.is_empty() {
                folds.push(tuck(others));
            }
        }
        folds
    }

    /// Sheet points of the still faces that come to lie nearest over the moved
    /// paper, or under it: the nearest of them all, then those nearest to each
    /// other part of it.
    fn against(&self, aim: &Aim<'_>, over: bool) -> Vec<Point> {
        let now = |k: usize| self.moving.panel(k).now;
        let is_past = |s: usize, o: usize| aim.beyond(now(o), over).binary_search(&now(s)).is_ok();
        let mut still: HashMap<usize, Vec<usize>> = HashMap::new();
        for s in self.moving.making(STILL) {
            still.entry(now(s)).or_default().push(s);
        }
        let mut nearest: Vec<(usize, usize)> = Vec::new();
        for &k in &self.panels {
            let past = aim.beyond(now(k), over).iter();
            let mut past: Vec<usize> = past
                .filter_map(|f| still.get(f))
                .flatten()
                .copied()
                .collect();
            past.sort_unstable();
            let between = |s: usize| past.iter().filter(move |&&o| is_past(s, o));
            let next = past.iter().find(|&&s| between(s).next().is_none());
            // Woven paper can have others between each of them and it.
            let least = || {
                let counted = past.iter().map(|&s| (between(s).count(), s));
                counted.min_by_key(|&(count, _)| count)
            };
            nearest.extend(next.map(|&s| (0, s)).or_else(least));
        }
        nearest.sort_by_key(|&(count, _)| count);
        let mut faces: Vec<FaceId> = Vec::new();
        nearest.retain(|&(_, s)| {
            let face = self.moving.face(s);
            let is_new = !faces.contains(&face);
            faces.push(face);
            is_new
        });
        let middle = |(_, s): (usize, usize)| self.moving.panel(s).middle;
        nearest.into_iter().map(middle).collect()
    }
}

/// Which way paper turns about its hinges, as the viewer sees it.
fn directions(moving: &Moving<'_>, hinges: &[&Seam]) -> Vec<Direction> {
    let rises = |seam: &&Seam| {
        let still = seam
            .panels
            .into_iter()
            .find(|&k| moving.motion_of(k) == STILL)?;
        moving.seen_as_valley(seam, still)
    };
    let said: Vec<bool> = hinges.iter().filter_map(rises).collect();
    let valleys = said.iter().filter(|&&rises| rises).count();
    let mountains = said.len() - valleys;
    let [first, second] = if valleys >= mountains {
        [Direction::Valley, Direction::Mountain]
    } else {
        [Direction::Mountain, Direction::Valley]
    };
    if valleys.min(mountains) == 0 && valleys != mountains {
        vec![first]
    } else {
        vec![first, second]
    }
}
