//! A step's crease pattern, read after the state it follows, with what the
//! step's own picture shows of the folded paper.
//!
//! **How it is seen.** The picture says from which side and at what turn the
//! model is looked at. The states a goal gives are seen so, so a fold found
//! from one is a valley or a mountain as someone looking at that picture has
//! it.
//!
//! **What holds still.** A step's picture is laid out again for each step, so
//! nothing says where the model stands on the page; but paper that nobody
//! touched is drawn as it was, neither turned nor turned over. The most paper
//! that is, holds still. When none is, the whole model having been turned, or
//! there is no picture, it is the most paper that moved as one
//! ([`HeldPoint::MostPaper`]). A model turned over can also bring what was
//! folded back to look as it did; so when no fold explains a step with less
//! paper held, it is read with the most paper held after all.
//!
//! **How its layers lie.** As the picture shows them; see [`super::picture`].

use std::collections::BTreeSet;

use super::change::{Change, FlatPaper, Point};
use super::layers::{self, both};
use super::moving::STILL;
use super::picture::{Look, Picture};
use super::{Done, Step};
use crate::complete::{CompletionLimits, Completions, FixedKind, FixedPair};
use crate::import::keep::{Layers, kept_order};
use crate::import::{CreasePatternInput, HeldPoint, ImportRefusal, ImportTarget, ImportedPattern};
use crate::isometry::Isometry;
use crate::pattern::FaceId;
use crate::state::State;
use crate::view::StartSide;

/// Two turns are one within this, by the sines and cosines: a picture is
/// drawn to a hundredth of a unit, and models turn by whole degrees.
const DRAWN_ALIKE: f64 = 0.01;

/// See the module docs.
pub(super) struct Goal {
    pub(super) pattern: ImportedPattern,
    /// Two of its faces, by position, that lie on one another in the picture,
    /// the upper first: one that shows, and one it covers.
    pub(super) seen: Vec<[usize; 2]>,
    /// The same for every two the picture's levels tell apart.
    levels: Vec<[usize; 2]>,
    /// The step with the most paper held, when this one holds less.
    pub(super) most_held: Option<Box<Goal>>,
}

impl Goal {
    /// `input` read after the state it follows, or as a first step.
    pub(super) fn read(
        input: &CreasePatternInput,
        after: Option<&State>,
        picture: &Picture,
    ) -> Result<Goal, ImportRefusal> {
        let Some(after) = after else {
            let start = StartSide::Front;
            let pattern = ImportedPattern::new(input, ImportTarget::Empty { start })?;
            return Ok(Goal::seen_in(pattern, picture));
        };
        let read = |held| {
            let pattern = ImportedPattern::new(input, ImportTarget::Holding { after, held })?;
            Ok(Goal::seen_in(pattern, picture))
        };
        let most_held = read(HeldPoint::MostPaper)?;
        // Seldom: a step mostly moves less paper than it leaves.
        let Some(still) = most_held.drawn_as_it_was(after) else {
            return Ok(most_held);
        };
        Ok(Goal {
            most_held: Some(Box::new(most_held)),
            ..read(HeldPoint::Sheet(still))?
        })
    }

    /// The step it is, `done` having led to `state`.
    pub(super) fn step(&self, start: Option<State>, done: Done, state: State) -> Step {
        Step {
            start,
            done,
            state,
            laid: self.pattern.laid(),
        }
    }

    fn seen_in(mut pattern: ImportedPattern, picture: &Picture) -> Goal {
        let look = Look::of(&pattern, picture);
        if let Some(view) = look.view {
            if view.flipped != pattern.unordered().parts().view.flipped {
                pattern.turn_over_view();
            }
            pattern.rotate_view(view.rotation - pattern.unordered().parts().view.rotation);
        }
        Goal {
            pattern,
            seen: look.seen,
            levels: look.levels,
            most_held: None,
        }
    }

    /// A sheet point of the most paper drawn as it was, when that is not the
    /// paper already held (see the module docs).
    fn drawn_as_it_was(&self, after: &State) -> Option<Point> {
        let unordered = self.pattern.unordered();
        let [was, now] = [after.view(), unordered.parts().view].map(|view| view.transform());
        // What a motion does to paper that looks the same in both views.
        let unturned = now.inverse().after(&was);
        let looks_alike = |motion: &Isometry| {
            let linear = [0, 1, 3, 4];
            linear
                .iter()
                .all(|&k| (motion.0[k] - unturned.0[k]).abs() < DRAWN_ALIKE)
        };
        let paper = FlatPaper::of_pattern(unordered)?;
        let change = Change::between(&FlatPaper::of_state(after), &paper)?;
        let mut paper_of = vec![0.0; change.motions.len()];
        for panel in &change.panels {
            paper_of[panel.motion] += panel.area;
        }
        let still = (0..change.motions.len())
            .filter(|&motion| looks_alike(&change.motions[motion]))
            .max_by(|&a, &b| paper_of[a].total_cmp(&paper_of[b]))
            .filter(|&motion| motion != STILL)?;
        let panels = change.panels.iter().filter(|panel| panel.motion == still);
        let largest = panels.max_by(|a, b| a.area.total_cmp(&b.area))?;
        Some(largest.middle)
    }

    /// The pattern folded, its layers as the picture has them. Where the
    /// picture does not say, they lie as they do in `after`, the state it was
    /// read after, in the paper that moved as one; and past that as near as
    /// can be to that state, or for a first step to the picture's levels.
    pub(super) fn state(&self, after: Option<&State>, limits: &CompletionLimits) -> Option<State> {
        let unordered = self.pattern.unordered();
        let letters = unordered.letter_seeds();
        let seen = [letters.clone(), self.pairs(&self.seen)].concat();
        let any = |must: &[FixedPair]| unordered.complete(must, limits).ok();
        let Some(after) = after else {
            let levels = self.pairs(&self.levels);
            let said: BTreeSet<[FaceId; 2]> = seen.iter().map(both).collect();
            let unsaid = levels.iter().filter(|pair| !said.contains(&both(pair)));
            let all: Vec<FixedPair> = seen.iter().chain(unsaid).copied().collect();
            return self.first_of(&[&|| any(&all), &|| any(&seen), &|| any(&letters)], &levels);
        };
        let Layers { as_one, alike } = kept_order(after.into(), unordered);
        let keeping = |must| layers::keeping(unordered, must, &as_one, BTreeSet::new(), limits);
        self.first_of(
            &[
                &|| keeping(&seen),
                &|| any(&seen),
                &|| keeping(&letters),
                &|| any(&letters),
            ],
            &[&*as_one, &*alike].concat(),
        )
    }

    /// Why [`Goal::state`] finds none.
    pub(super) fn refusal(&self, limits: &CompletionLimits) -> ImportRefusal {
        let orders = self.pattern.complete(limits);
        orders.err().unwrap_or_else(|| ImportRefusal::Internal {
            message: "it lands with none of its layer orders".to_string(),
        })
    }

    /// The pattern folded with its layers as `state` has the same paper, in
    /// the same place.
    pub(super) fn like(&self, state: &State, limits: &CompletionLimits) -> Option<State> {
        let unordered = self.pattern.unordered();
        let whole = layers::like(state, unordered);
        whole
            .and_then(|order| self.pattern.state(order).ok())
            .or_else(|| {
                let known = layers::as_in(state, unordered);
                let letters = unordered.letter_seeds();
                let none = BTreeSet::new();
                let keeping = || layers::keeping(unordered, &letters, &known, none.clone(), limits);
                let any = || unordered.complete(&letters, limits).ok();
                self.first_of(&[&keeping, &any], &known)
            })
    }

    /// The first of these that is an order the pattern lands with, the one of
    /// each nearest to `wanted`.
    fn first_of(
        &self,
        orders: &[&dyn Fn() -> Option<Completions>],
        wanted: &[FixedPair],
    ) -> Option<State> {
        orders.iter().find_map(|orders| {
            let order = orders()?.nearest_first(wanted).first()?;
            self.pattern.state(order).ok()
        })
    }

    fn pairs(&self, faces: &[[usize; 2]]) -> Vec<FixedPair> {
        let all = &self.pattern.unordered().parts().faces;
        faces
            .iter()
            .map(|&[upper, lower]| FixedPair {
                upper: all[upper].id,
                lower: all[lower].id,
                kind: FixedKind::Seed,
            })
            .collect()
    }
}
