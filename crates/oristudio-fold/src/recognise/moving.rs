//! Some of a change's paper, taken to move while the rest holds still: what
//! one fold is looked for in, where a step can be several.

use oristudio_geometry::Line;

use super::change::{Change, Panel, Point, Seam};
use crate::compound::vertex::{cross, unit};
use crate::isometry::Isometry;
use crate::numerics::MIN_FEATURE;
use crate::pattern::{FaceId, Letter};
use crate::state::State;
use crate::union_find::UnionFind;
use crate::view::Direction;

/// The motion of the paper that holds still.
pub(super) const STILL: usize = 0;

/// See the module docs.
#[derive(Clone)]
pub(super) struct Moving<'a> {
    /// The paper before.
    pub(super) state: &'a State,
    pub(super) change: &'a Change,
    /// Every motion made; the first, [`STILL`], is none.
    pub(super) motions: Vec<Isometry>,
    /// Per panel, which it makes.
    motion_of: Vec<usize>,
}

/// What a motion of flat paper is.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(super) enum MotionKind {
    Still,
    /// Over a line.
    Flip,
    /// Along the table, about a point or not.
    Turn,
    /// Over a line and along it: no one fold's.
    Glide,
}

impl MotionKind {
    pub(super) fn of(motion: &Isometry) -> MotionKind {
        use crate::import::hold::Motion;
        let is_none = |m: &Isometry| m.same(&Isometry::IDENTITY);
        if is_none(motion) {
            MotionKind::Still
        } else if motion.front_up() {
            MotionKind::Turn
        } else if is_none(&motion.after(motion)) {
            MotionKind::Flip
        } else {
            MotionKind::Glide
        }
    }
}

impl<'a> Moving<'a> {
    pub(super) fn all(state: &'a State, change: &'a Change) -> Moving<'a> {
        Moving {
            state,
            change,
            motions: change.motions.clone(),
            motion_of: change.panels.iter().map(|panel| panel.motion).collect(),
        }
    }

    /// Only `panels` moving, their motions numbered afresh.
    pub(super) fn only(&self, panels: &[usize]) -> Moving<'a> {
        let mut motions = vec![Isometry::IDENTITY];
        let mut motion_of = vec![STILL; self.motion_of.len()];
        let mut number: Vec<Option<usize>> = vec![None; self.motions.len()];
        number[STILL] = Some(STILL);
        for &k in panels {
            let own = self.motion_of[k];
            motion_of[k] = *number[own].get_or_insert_with(|| {
                motions.push(self.motions[own]);
                motions.len() - 1
            });
        }
        Moving {
            motions,
            motion_of,
            ..*self
        }
    }

    /// Only `panels` moving, all as the first of them does: what one fold
    /// takes along, where more folds move some of it on.
    pub(super) fn together(&self, panels: &[usize]) -> Moving<'a> {
        let mut motion_of = vec![STILL; self.motion_of.len()];
        for &k in panels {
            motion_of[k] = 1;
        }
        let motion = panels
            .iter()
            .map(|&k| self.motion_of[k])
            .find(|&motion| motion != STILL)
            .map_or(Isometry::IDENTITY, |motion| self.motions[motion]);
        Moving {
            motions: vec![Isometry::IDENTITY, motion],
            motion_of,
            ..*self
        }
    }

    pub(super) fn panel(&self, k: usize) -> &'a Panel {
        &self.change.panels[k]
    }

    /// The panels that make a motion.
    pub(super) fn making(&self, motion: usize) -> Vec<usize> {
        (0..self.motion_of.len())
            .filter(|&k| self.motion_of[k] == motion)
            .collect()
    }

    /// The panels that move.
    pub(super) fn moved(&self) -> Vec<usize> {
        (0..self.motion_of.len())
            .filter(|&k| self.motion_of[k] != STILL)
            .collect()
    }

    pub(super) fn motion_of(&self, k: usize) -> usize {
        self.motion_of[k]
    }

    /// The motions either side of a seam.
    pub(super) fn sides(&self, seam: &Seam) -> [usize; 2] {
        seam.panels.map(|k| self.motion_of[k])
    }

    /// The seams between the paper of two motions, the longest first.
    pub(super) fn between(&self, a: usize, b: usize) -> Vec<&'a Seam> {
        let mut seams: Vec<&Seam> = self
            .change
            .seams
            .iter()
            .filter(|seam| {
                let sides = self.sides(seam);
                sides == [a, b] || sides == [b, a]
            })
            .collect();
        seams.sort_by(|a, b| b.length().total_cmp(&a.length()));
        seams
    }

    /// The face a panel is in, before.
    pub(super) fn face(&self, k: usize) -> FaceId {
        self.state.faces()[self.panel(k).was].id
    }

    /// Where a sheet point of a panel is, before.
    pub(super) fn place(&self, k: usize, p: Point) -> Point {
        self.state.geometry().isometries[self.panel(k).was].apply(p)
    }

    /// Where the middle of a panel is, before.
    pub(super) fn middle(&self, k: usize) -> Point {
        self.place(k, self.panel(k).middle)
    }

    pub(super) fn front_up(&self, k: usize) -> bool {
        self.state.geometry().isometries[self.panel(k).was].front_up()
    }

    /// Where a seam's ends are, before.
    pub(super) fn ends(&self, seam: &Seam) -> [Point; 2] {
        seam.ends.map(|p| self.place(seam.panels[0], p))
    }

    /// The line a seam is on, before.
    pub(super) fn line(&self, seam: &Seam) -> Option<Line> {
        let [a, b] = self.ends(seam);
        Line::from_points(a, b)
    }

    /// The direction a seam runs in from the model point `from`, before.
    pub(super) fn ray(&self, seam: &Seam, from: Point) -> Option<Point> {
        let away = |p: Point| [p[0] - from[0], p[1] - from[1]];
        let [a, b] = self.ends(seam).map(away);
        unit(if a[0].hypot(a[1]) > b[0].hypot(b[1]) {
            a
        } else {
            b
        })
    }

    /// Whether the crease a step folds at a seam, or the one it opens, is a
    /// valley to someone looking at panel `k` beside it as it is before: then
    /// paper that turns about it away from `k` rises toward them. None when
    /// its letter is not known.
    pub(super) fn seen_as_valley(&self, seam: &Seam, k: usize) -> Option<bool> {
        let letter = seam.now.letter().or(seam.was.letter())?;
        let shows_front = self.front_up(k) != self.state.view().flipped;
        Some((letter == Letter::Valley) == shows_front)
    }

    /// `panels` in the parts that are joined to one another, across the seams
    /// `joins` takes.
    pub(super) fn parts(&self, panels: &[usize], joins: impl Fn(&Seam) -> bool) -> Vec<Vec<usize>> {
        let mut within = vec![false; self.motion_of.len()];
        for &k in panels {
            within[k] = true;
        }
        let mut joined = UnionFind::new(within.len());
        for seam in &self.change.seams {
            let [a, b] = seam.panels;
            if within[a] && within[b] && joins(seam) {
                joined.join(a, b);
            }
        }
        let mut parts: Vec<(usize, Vec<usize>)> = Vec::new();
        for &k in panels {
            let root = joined.root(k);
            match parts.iter_mut().find(|(r, _)| *r == root) {
                Some((_, part)) => part.push(k),
                None => parts.push((root, vec![k])),
            }
        }
        parts.into_iter().map(|(_, part)| part).collect()
    }

    /// The largest of `panels`.
    pub(super) fn largest(&self, panels: &[usize]) -> Option<usize> {
        let area = |k: usize| self.panel(k).area;
        panels
            .iter()
            .copied()
            .max_by(|&a, &b| area(a).total_cmp(&area(b)))
    }

    /// A sheet point in the largest panel of each part of `panels`.
    pub(super) fn flaps(&self, panels: &[usize]) -> Vec<Point> {
        self.parts(panels, |_| true)
            .iter()
            .filter_map(|part| Some(self.panel(self.largest(part)?).middle))
            .collect()
    }

    /// The panels that make a motion, those with the least of that paper over
    /// them first, counted from the side `direction` folds toward.
    pub(super) fn outermost(&self, motion: usize, direction: Direction) -> Vec<usize> {
        let up = self.state.view().model_direction(direction) == Direction::Valley;
        let panels = self.making(motion);
        let order = self.state.order();
        let mut faces: Vec<FaceId> = panels.iter().map(|&k| self.face(k)).collect();
        faces.sort_unstable();
        faces.dedup();
        let over = |k: usize| {
            let own = self.face(k);
            let covers = |&&face: &&FaceId| order.above(face, own) == Some(up);
            faces.iter().filter(covers).count()
        };
        let mut by_depth: Vec<(usize, usize)> = panels.iter().map(|&k| (over(k), k)).collect();
        by_depth.sort_by(|a, b| {
            let area = |k: usize| self.panel(k).area;
            a.0.cmp(&b.0).then(area(b.1).total_cmp(&area(a.1)))
        });
        by_depth.into_iter().map(|(_, k)| k).collect()
    }

    /// Whether a corner of a panel is at the model point `at`, before.
    pub(super) fn touches(&self, k: usize, at: Point) -> bool {
        self.panel(k)
            .ring
            .iter()
            .any(|&p| distance(self.place(k, p), at) < MIN_FEATURE)
    }

    /// How far any seam that runs from the model point `from` along
    /// `direction` reaches.
    pub(super) fn reach(&self, from: Point, direction: Point) -> f64 {
        let along = |p: Point| {
            let v = [p[0] - from[0], p[1] - from[1]];
            let far = v[0] * direction[0] + v[1] * direction[1];
            (cross(v, direction).abs() < MIN_FEATURE / 10.0 && far > 0.0).then_some(far)
        };
        self.change
            .seams
            .iter()
            .flat_map(|seam| self.ends(seam))
            .filter_map(along)
            .fold(0.0, f64::max)
    }
}

pub(super) fn distance(a: Point, b: Point) -> f64 {
    (a[0] - b[0]).hypot(a[1] - b[1])
}

/// The line a flip turns paper over.
pub(super) fn axis(flip: &Isometry) -> Option<Line> {
    // I − 2nnᵀ with n = (cos φ, sin φ) is −cos 2φ, −sin 2φ in its first row;
    // the shift is 2dn.
    let [a, b, c, _, _, f] = flip.0;
    let phi = (-b).atan2(-a) / 2.0;
    let normal = [phi.cos(), phi.sin()];
    Line::new(normal, (c * normal[0] + f * normal[1]) / 2.0)
}

/// The point a turn leaves where it is; None for a slide.
pub(super) fn pivot(turn: &Isometry) -> Option<Point> {
    let [a, b, c, d, e, f] = turn.0;
    let det = (1.0 - a) * (1.0 - e) - b * d;
    (det.abs() > 1e-9).then(|| [((1.0 - e) * c + b * f) / det, (d * c + (1.0 - a) * f) / det])
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_flip_has_the_line_it_was_made_from() {
        for (angle, offset) in [
            (0.0, 0.3),
            (0.7, -0.2),
            (1.6, 0.05),
            (3.0, 1.2),
            (-0.4, 0.0),
        ] {
            let normal = [f64::cos(angle), f64::sin(angle)];
            let flip = Isometry::reflection(normal, offset);
            let line = axis(&flip).expect("a line");
            assert!(line.approx_eq(&Line::new(normal, offset).expect("a line")));
            assert_eq!(MotionKind::of(&flip), MotionKind::Flip);
        }
    }

    #[test]
    fn a_turn_leaves_its_pivot_where_it_is() {
        let a = Isometry::reflection([1.0, 0.0], 0.3);
        let b = Isometry::reflection([0.6, 0.8], 0.5);
        let turn = a.after(&b);
        let at = pivot(&turn).expect("a point");
        assert!(distance(turn.apply(at), at) < 1e-12);
        assert_eq!(MotionKind::of(&turn), MotionKind::Turn);
        let slide = a.after(&Isometry::reflection([1.0, 0.0], 0.1));
        assert_eq!(pivot(&slide), None);
        assert_eq!(MotionKind::of(&slide), MotionKind::Turn);
    }
}
