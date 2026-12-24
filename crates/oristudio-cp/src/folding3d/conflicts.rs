//! Where a placed figure is marked as impossible: the faces, and the lines the
//! paper crosses itself along.
//!
//! **Ori Studio native.** See [`crate::folding3d`].
//!
//! Three checks feed it, and each brings a proof rather than a suspicion:
//!
//! - [`super::constraints`]: a folded crease that passes through a face, and two
//!   creases or two sheets that cross on one folded line;
//! - [`super::face_crossing`]: two faces that cross away from any crease;
//! - [`super::order::contradictions`]: two layers that each have to lie above
//!   the other. They cross nowhere, so they bring their faces and no line.
//!
//! A layer search that found nothing, or stopped looking, brings nothing.

use std::collections::{BTreeMap, BTreeSet};

use crate::checks_spatial::{Vec3, dot, norm};
use crate::folding3d::placement::{sub, unit};
use crate::folding3d::planes::PlaneId;

/// How many lines [`Fold3dConflicts::lines`] hands out. Every one is redrawn as
/// the figure turns, and a figure with more is marked all over already.
pub const MAX_CONFLICT_LINES: usize = 1024;

/// The faces and lines a figure is marked at.
#[derive(Debug, Clone, Default, PartialEq)]
pub struct Fold3dConflicts {
    /// How far apart two stretches of one line may end and still be one.
    slack: f64,
    faces: BTreeSet<usize>,
    /// Two planes meet in one line, so the pair names it.
    lines: BTreeMap<(PlaneId, PlaneId), CrossedLine>,
}

/// The line two planes meet in, and where along it the paper crosses itself.
#[derive(Debug, Clone, PartialEq)]
struct CrossedLine {
    origin: Vec3,
    direction: Vec3,
    /// In order along the line, and never touching one another.
    stretches: Vec<Stretch>,
}

#[derive(Debug, Clone, Copy, PartialEq)]
struct Stretch {
    from: f64,
    to: f64,
    ends: [Vec3; 2],
}

impl Fold3dConflicts {
    pub(crate) fn new(slack: f64) -> Self {
        Self {
            slack,
            ..Default::default()
        }
    }

    /// `faces` cross along `ends`, which lies on the line `planes` meet in.
    ///
    /// Layers of one sheet and faces side by side cross along one line, so a
    /// stretch that meets another becomes one with it.
    pub(crate) fn cross(&mut self, faces: &[usize], planes: (PlaneId, PlaneId), ends: [Vec3; 2]) {
        self.faces.extend(faces);
        self.mark(planes, ends);
    }

    /// Two layers that each have to lie above the other.
    pub(crate) fn contradict(&mut self, pair: (usize, usize)) {
        self.faces.extend([pair.0, pair.1]);
    }

    /// Everything `other` found, added to this.
    pub(crate) fn absorb(&mut self, other: Self) {
        self.faces.extend(other.faces);
        for (planes, line) in other.lines {
            for stretch in line.stretches {
                self.mark(planes, stretch.ends);
            }
        }
    }

    /// Every face in a conflict, ascending.
    pub fn faces(&self) -> impl Iterator<Item = usize> + '_ {
        self.faces.iter().copied()
    }

    /// How many separate lines the paper crosses itself along.
    pub fn line_count(&self) -> usize {
        self.lines.values().map(|line| line.stretches.len()).sum()
    }

    /// Those lines' ends: the longest [`MAX_CONFLICT_LINES`] when there are more.
    pub fn lines(&self) -> Vec<[Vec3; 2]> {
        let mut all: Vec<Stretch> = self
            .lines
            .values()
            .flat_map(|line| line.stretches.iter().copied())
            .collect();
        if all.len() > MAX_CONFLICT_LINES {
            all.sort_by(|a, b| (b.to - b.from).total_cmp(&(a.to - a.from)));
            all.truncate(MAX_CONFLICT_LINES);
        }
        all.into_iter().map(|stretch| stretch.ends).collect()
    }

    fn mark(&mut self, planes: (PlaneId, PlaneId), ends: [Vec3; 2]) {
        let along = sub(ends[1], ends[0]);
        if norm(along) == 0.0 {
            return;
        }
        let key = (planes.0.min(planes.1), planes.0.max(planes.1));
        self.lines
            .entry(key)
            .or_insert_with(|| CrossedLine {
                origin: ends[0],
                direction: unit(along),
                stretches: Vec::new(),
            })
            .add(ends, self.slack);
    }
}

impl CrossedLine {
    fn add(&mut self, ends: [Vec3; 2], slack: f64) {
        let along = |end: Vec3| dot(sub(end, self.origin), self.direction);
        let (from, to) = (along(ends[0]), along(ends[1]));
        let mut added = if from <= to {
            Stretch { from, to, ends }
        } else {
            Stretch {
                from: to,
                to: from,
                ends: [ends[1], ends[0]],
            }
        };
        self.stretches.retain(|old| {
            if old.from > added.to + slack || added.from > old.to + slack {
                return true;
            }
            if old.from < added.from {
                added.from = old.from;
                added.ends[0] = old.ends[0];
            }
            if old.to > added.to {
                added.to = old.to;
                added.ends[1] = old.ends[1];
            }
            false
        });
        let at = self.stretches.partition_point(|old| old.from < added.from);
        self.stretches.insert(at, added);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn x(at: f64) -> Vec3 {
        [at, 0.0, 0.0]
    }

    /// Layers cross where the first one did, faces side by side carry the line
    /// on, and a face standing apart starts a line of its own.
    #[test]
    fn stretches_that_meet_are_one_line() {
        let mut found = Fold3dConflicts::new(1e-6);
        found.cross(&[4, 9], (2, 0), [x(0.0), x(1.0)]);
        found.cross(&[5, 9], (0, 2), [x(1.0), x(0.0)]);
        found.cross(&[6, 9], (0, 2), [x(1.0 + 5e-7), x(2.0)]);
        found.cross(&[7, 9], (0, 2), [x(3.0), x(4.0)]);
        assert_eq!(found.lines(), vec![[x(0.0), x(2.0)], [x(3.0), x(4.0)]]);

        // One reaching across the gap joins both.
        found.cross(&[8, 9], (0, 2), [x(3.5), x(1.5)]);
        assert_eq!(found.lines(), vec![[x(0.0), x(4.0)]]);
        assert_eq!(found.faces().collect::<Vec<_>>(), vec![4, 5, 6, 7, 8, 9]);
    }

    /// The same place in space is another line when other planes meet there.
    #[test]
    fn each_pair_of_planes_has_its_own_line() {
        let mut found = Fold3dConflicts::new(1e-6);
        found.cross(&[0, 1], (0, 1), [x(0.0), x(1.0)]);
        let mut more = Fold3dConflicts::new(1e-6);
        more.cross(&[0, 2], (0, 2), [x(0.0), x(1.0)]);
        more.cross(&[0, 1], (0, 1), [x(1.0), x(2.0)]);
        found.absorb(more);
        assert_eq!(found.lines(), vec![[x(0.0), x(2.0)], [x(0.0), x(1.0)]]);
        assert_eq!(found.line_count(), 2);
    }

    #[test]
    fn layers_that_contradict_each_other_bring_no_line() {
        let mut found = Fold3dConflicts::new(1e-6);
        found.contradict((8, 3));
        assert_eq!(found.faces().collect::<Vec<_>>(), vec![3, 8]);
        assert_eq!(found.line_count(), 0);
    }

    #[test]
    fn past_the_cap_the_longest_lines_are_kept() {
        let mut found = Fold3dConflicts::new(1e-6);
        for i in 0..=MAX_CONFLICT_LINES {
            let start = i as f64 * 10.0;
            found.cross(&[0, 1], (0, 1), [x(start), x(start + 1.0 + (i % 7) as f64)]);
        }
        assert_eq!(found.line_count(), MAX_CONFLICT_LINES + 1);
        let lines = found.lines();
        assert_eq!(lines.len(), MAX_CONFLICT_LINES);
        assert_eq!(lines[0][1][0] - lines[0][0][0], 7.0);
    }
}
