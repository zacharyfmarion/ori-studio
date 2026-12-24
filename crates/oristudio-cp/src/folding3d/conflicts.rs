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
//! - [`super::order::contradiction`]: two layers that each have to lie above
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
    lines: Vec<CrossedLine>,
    /// Two planes meet in one line, so the pair names it: an index into `lines`.
    /// A crease that goes through a face lies in three planes, and its line has
    /// three names.
    names: BTreeMap<(PlaneId, PlaneId), usize>,
}

/// A line planes meet in, and where along it the paper crosses itself.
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

    /// `faces` cross along `ends`, which lies in every one of `planes`.
    ///
    /// Layers of one sheet and faces side by side cross along one line, so a
    /// stretch that meets another becomes one with it. So does a crossing found
    /// twice: once at the crease that goes through a face, and again by the panel
    /// beside it that rounding leaves a hair past the face.
    pub(crate) fn cross(&mut self, faces: &[usize], planes: &[PlaneId], ends: [Vec3; 2]) {
        self.faces.extend(faces);
        self.mark(&names(planes), ends);
    }

    /// Two layers that each have to lie above the other.
    pub(crate) fn contradict(&mut self, pair: (usize, usize)) {
        self.faces.extend([pair.0, pair.1]);
    }

    /// Everything `other` found, added to this.
    pub(crate) fn absorb(&mut self, other: Self) {
        self.faces.extend(other.faces);
        let mut names = vec![Vec::new(); other.lines.len()];
        for (name, line) in other.names {
            names[line].push(name);
        }
        for (line, names) in other.lines.iter().zip(&names) {
            for stretch in &line.stretches {
                self.mark(names, stretch.ends);
            }
        }
    }

    /// Every face in a conflict, ascending.
    pub fn faces(&self) -> impl Iterator<Item = usize> + '_ {
        self.faces.iter().copied()
    }

    /// How many separate lines the paper crosses itself along.
    pub fn line_count(&self) -> usize {
        self.lines.iter().map(|line| line.stretches.len()).sum()
    }

    /// Those lines' ends: the longest [`MAX_CONFLICT_LINES`] when there are more.
    pub fn lines(&self) -> Vec<[Vec3; 2]> {
        let mut all: Vec<Stretch> = self
            .lines
            .iter()
            .flat_map(|line| line.stretches.iter().copied())
            .collect();
        if all.len() > MAX_CONFLICT_LINES {
            all.sort_by(|a, b| (b.to - b.from).total_cmp(&(a.to - a.from)));
            all.truncate(MAX_CONFLICT_LINES);
        }
        all.into_iter().map(|stretch| stretch.ends).collect()
    }

    fn mark(&mut self, names: &[(PlaneId, PlaneId)], ends: [Vec3; 2]) {
        let along = sub(ends[1], ends[0]);
        if norm(along) == 0.0 {
            return;
        }
        let known = names.iter().find_map(|name| self.names.get(name).copied());
        let line = known.unwrap_or_else(|| {
            self.lines.push(CrossedLine {
                origin: ends[0],
                direction: unit(along),
                stretches: Vec::new(),
            });
            self.lines.len() - 1
        });
        for &name in names {
            self.names.entry(name).or_insert(line);
        }
        self.lines[line].add(ends, self.slack);
    }
}

/// Every two different planes of `planes`, lower first.
fn names(planes: &[PlaneId]) -> Vec<(PlaneId, PlaneId)> {
    let planes: BTreeSet<PlaneId> = planes.iter().copied().collect();
    planes
        .iter()
        .flat_map(|&a| planes.range(a + 1..).map(move |&b| (a, b)))
        .collect()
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
        found.cross(&[4, 9], &[2, 0], [x(0.0), x(1.0)]);
        found.cross(&[5, 9], &[0, 2], [x(1.0), x(0.0)]);
        found.cross(&[6, 9], &[0, 2], [x(1.0 + 5e-7), x(2.0)]);
        found.cross(&[7, 9], &[0, 2], [x(3.0), x(4.0)]);
        assert_eq!(found.lines(), vec![[x(0.0), x(2.0)], [x(3.0), x(4.0)]]);

        // One reaching across the gap joins both.
        found.cross(&[8, 9], &[0, 2], [x(3.5), x(1.5)]);
        assert_eq!(found.lines(), vec![[x(0.0), x(4.0)]]);
        assert_eq!(found.faces().collect::<Vec<_>>(), vec![4, 5, 6, 7, 8, 9]);
    }

    /// Two planes meet in one line, and other planes in another.
    #[test]
    fn each_pair_of_planes_has_its_own_line() {
        let y = |at: f64| [0.0, at, 0.0];
        let mut found = Fold3dConflicts::new(1e-6);
        found.cross(&[0, 1], &[0, 1], [x(0.0), x(1.0)]);
        let mut more = Fold3dConflicts::new(1e-6);
        more.cross(&[0, 2], &[0, 2], [y(0.0), y(1.0)]);
        more.cross(&[0, 1], &[0, 1], [x(1.0), x(2.0)]);
        found.absorb(more);
        assert_eq!(found.lines(), vec![[x(0.0), x(2.0)], [y(0.0), y(1.0)]]);
        assert_eq!(found.line_count(), 2);
    }

    /// A crease between planes 1 and 2 goes through a face in plane 0. Each of
    /// its panels meets that face in the crease's own line, whichever of the two
    /// is found crossing it there and whichever check speaks first.
    #[test]
    fn a_crease_through_a_face_is_one_line_from_either_of_its_panels() {
        let crease = || {
            let mut found = Fold3dConflicts::new(1e-6);
            found.cross(&[7, 8, 9], &[0, 2, 1], [x(0.0), x(1.0)]);
            found
        };
        for panel in [1, 2] {
            let mut by_face = Fold3dConflicts::new(1e-6);
            by_face.cross(&[7, 7 + panel], &[panel, 0], [x(0.0), x(1.0)]);
            let mut found = crease();
            found.absorb(by_face.clone());
            by_face.absorb(crease());
            for found in [found, by_face] {
                assert_eq!(found.lines(), vec![[x(0.0), x(1.0)]]);
                assert_eq!(found.faces().collect::<Vec<_>>(), vec![7, 8, 9]);
            }
        }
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
            found.cross(
                &[0, 1],
                &[0, 1],
                [x(start), x(start + 1.0 + (i % 7) as f64)],
            );
        }
        assert_eq!(found.line_count(), MAX_CONFLICT_LINES + 1);
        let lines = found.lines();
        assert_eq!(lines.len(), MAX_CONFLICT_LINES);
        assert_eq!(lines[0][1][0] - lines[0][0][0], 7.0);
    }
}
