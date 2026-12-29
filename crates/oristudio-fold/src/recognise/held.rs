//! How the paper was held from the picture before a step to the step's own.
//!
//! **What holds still.** A step's picture is laid out again for each step, so
//! nothing says where the model stands on the page; but paper that nobody
//! touched is drawn as it was, turned only as the diagram says the model is
//! ([`super::Picture::before`]). The most paper that is, holds still. When
//! none is, or there is no picture, it is the most paper that moved as one
//! ([`crate::import::HeldPoint::MostPaper`]).
//!
//! A model turned over with no word of it can bring what was folded back to
//! look as it did. Little paper that does is no sign ([`LEAST_SHARE`]). When
//! no fold explains a step read the one way, it is read the other.
//!
//! **What looks the same.** The model before the step, or the one after it,
//! can be such that it is turned and nobody could tell ([`super::symmetry`]).
//! It is taken to have been if more of the paper is drawn as it was then: two
//! pictures of a base from its two sides are no reason to turn it over.

use super::change::{Change, FlatPaper, Panel, Point};
use super::moving::STILL;
use super::symmetry::Symmetry;
use crate::isometry::Isometry;
use crate::numerics::MIN_FEATURE;
use crate::view::View;

/// Two turns are one within this, by the sines and cosines: a picture is
/// drawn to a hundredth of a unit, and models turn by whole degrees.
const DRAWN_ALIKE: f64 = 0.01;

/// How much paper has to be drawn as it was, against the most that moved as
/// one. In real diagrams it is a third and more where that was held, and a
/// sixth at most where a flap was folded and the model turned over.
const LEAST_SHARE: f64 = 0.25;

/// A way the paper can have been held.
#[derive(Default)]
pub(super) struct Held {
    /// The model before the step was turned so.
    pub(super) before: Option<Symmetry>,
    /// The model after it is.
    pub(super) after: Option<Symmetry>,
    /// A sheet point of the paper that holds still. None for the most paper
    /// that moved as one.
    pub(super) still: Option<Point>,
}

/// A folded model, how it is seen, and the ways to turn it that nobody could
/// tell.
pub(super) struct Shown<'a> {
    pub(super) paper: FlatPaper<'a>,
    pub(super) view: View,
    pub(super) symmetries: Vec<Symmetry>,
}

impl Shown<'_> {
    /// It not turned, then each way it can be, with how it is seen when it is.
    fn turned(&self) -> Vec<(Option<&Symmetry>, Isometry)> {
        let seen = self.view.transform();
        let turned = self.symmetries.iter().map(|symmetry| {
            let motion = symmetry.motion(self.paper.places());
            (Some(symmetry), seen.after(&motion))
        });
        std::iter::once((None, seen)).chain(turned).collect()
    }
}

/// The likeliest way, `after` being read with the most paper held; and the
/// next, where the paper drawn as it was is not the most that moved as one.
pub(super) fn ways(before: &Shown<'_>, after: &Shown<'_>) -> (Held, Option<Held>) {
    let Some(change) = Change::between(&before.paper, &after.paper) else {
        return (Held::default(), None);
    };
    // Not turned comes first, so it is taken unless another way is better.
    let mut drawn_alike: Option<(f64, Held)> = None;
    let mut least_turned: Option<(f64, Held)> = None;
    for (start, seen_before) in before.turned() {
        for (end, seen_after) in after.turned() {
            let way = |still| Held {
                before: start.cloned(),
                after: end.cloned(),
                still,
            };
            let unturned = seen_after.inverse().after(&seen_before);
            let most = drawn_alike.as_ref().map_or(0.0, |(most, _)| *most);
            if let Some((paper, still)) = most_paper_turned(&change, &unturned)
                && paper > most + MIN_FEATURE
            {
                drawn_alike = Some((paper, way(still)));
            }
            let turn = angle_between(&seen_before, &seen_after);
            let least = least_turned.as_ref().map(|(least, _)| *least);
            if least.is_none_or(|least| turn < least - DRAWN_ALIKE) {
                least_turned = Some((turn, way(None)));
            }
        }
    }
    let most_held = least_turned.map(|(_, way)| way).unwrap_or_default();
    let least = LEAST_SHARE * paper_of(&change, STILL);
    match drawn_alike {
        None => (most_held, None),
        // As a rule: a step mostly leaves more paper than it moves.
        Some((_, way)) if way.still.is_none() => (way, None),
        Some((paper, way)) if paper > least => (way, Some(most_held)),
        Some((_, way)) => (most_held, Some(way)),
    }
}

/// The most paper of one motion that is turned as `turn` turns, wherever it
/// went: how much, and a point of it, which is None for the paper that is held
/// already.
fn most_paper_turned(change: &Change, turn: &Isometry) -> Option<(f64, Option<Point>)> {
    let motions = change.motions.iter().enumerate();
    let (paper, motion) = motions
        .filter(|(_, motion)| turns_alike(motion, turn))
        .map(|(motion, _)| (paper_of(change, motion), motion))
        .reduce(|most, next| {
            if next.0 > most.0 + MIN_FEATURE {
                next
            } else {
                most
            }
        })?;
    let largest = panels_of(change, motion).max_by(|a, b| a.area.total_cmp(&b.area))?;
    Some((paper, (motion != STILL).then_some(largest.middle)))
}

fn paper_of(change: &Change, motion: usize) -> f64 {
    panels_of(change, motion).map(|panel| panel.area).sum()
}

fn panels_of(change: &Change, motion: usize) -> impl Iterator<Item = &Panel> {
    let panels = change.panels.iter();
    panels.filter(move |panel| panel.motion == motion)
}

/// Whether two motions turn paper alike, wherever they put it.
fn turns_alike(a: &Isometry, b: &Isometry) -> bool {
    let linear = [0, 1, 3, 4];
    linear
        .iter()
        .all(|&k| (a.0[k] - b.0[k]).abs() < DRAWN_ALIKE)
}

/// How far a model that holds still is turned from one way it is seen to
/// another, in radians: half round, when it is turned over.
fn angle_between(from: &Isometry, to: &Isometry) -> f64 {
    let turn = to.after(&from.inverse());
    let [a, _, _, d, _, _] = turn.0;
    if turn.front_up() {
        d.atan2(a).abs()
    } else {
        std::f64::consts::PI
    }
}
