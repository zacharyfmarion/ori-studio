//! A step's crease pattern, read after the state it follows, with what the
//! step's own picture shows of the folded paper.
//!
//! **How it is seen.** The picture says from which side and at what turn the
//! model is looked at. The states a goal gives are seen so, so a fold found
//! from one is a valley or a mountain as someone looking at that picture has
//! it.
//!
//! **What holds still**, and whether the model was turned in a way nobody could
//! tell: see [`super::held`].
//!
//! **How its layers lie.** As the picture shows them; see [`super::picture`].

use std::cell::LazyCell;
use std::collections::BTreeSet;

use oristudio_layer_order::LayerOrder;

use super::change::FlatPaper;
use super::held::{self, Held, Shown};
use super::layers::{self, both};
use super::picture::{Look, Picture};
use super::symmetry::Symmetry;
use super::{Done, Step};
use crate::complete::{CompletionLimits, Completions, FixedKind, FixedPair};
use crate::import::keep::{Layers, kept_order};
use crate::import::{
    CreasePatternInput, HeldPoint, ImportRefusal, ImportTarget, ImportedPattern, Recovered,
};
use crate::isometry::Isometry;
use crate::pattern::FaceId;
use crate::state::State;
use crate::view::StartSide;

/// See the module docs.
pub(super) struct Goal {
    pub(super) pattern: ImportedPattern,
    /// The state it was read after, when that is the one before the step
    /// turned ([`Held::before`]).
    pub(super) start: Option<State>,
    /// How the pattern's own model is turned ([`Held::after`]).
    turned: Option<Symmetry>,
    /// Two of its faces, by position, that lie on one another in the picture,
    /// the upper first: one that shows, and one it covers.
    pub(super) seen: Vec<[usize; 2]>,
    /// The same for every two the picture's levels tell apart.
    levels: Vec<[usize; 2]>,
}

impl Goal {
    /// `input` as a first step.
    pub(super) fn first(
        input: &CreasePatternInput,
        picture: &Picture,
    ) -> Result<Goal, ImportRefusal> {
        let start = StartSide::Front;
        let pattern = ImportedPattern::new(input, ImportTarget::Empty { start })?;
        Ok(Goal::seen_in(pattern, picture))
    }

    /// `input` read after the state it follows, on whose sheet it is `laid`,
    /// held the likeliest way; and with the most paper held, when that holds
    /// less.
    pub(super) fn after(
        state: &State,
        input: &CreasePatternInput,
        laid: &Recovered,
        picture: &Picture,
        limits: &CompletionLimits,
    ) -> Result<(Goal, Option<Goal>), ImportRefusal> {
        let read = |after: &State, held: HeldPoint| -> Result<Goal, ImportRefusal> {
            let target = ImportTarget::Holding { after, held };
            let pattern = ImportedPattern::recovered(input, target, laid.clone())?;
            Ok(Goal::seen_in(pattern, picture))
        };
        let as_it_is = read(state, HeldPoint::MostPaper)?;
        let (likeliest, most_held) = as_it_is.ways(state, picture, limits);
        let mut as_it_is = Some(as_it_is);
        let mut held = |way: Held| -> Result<Goal, ImportRefusal> {
            let start = way.before.and_then(|symmetry| symmetry.turned(state));
            let is_read = start.is_none() && way.still.is_none();
            let goal = match as_it_is.take_if(|_| is_read) {
                Some(goal) => goal,
                None => read(
                    start.as_ref().unwrap_or(state),
                    way.still.map_or(HeldPoint::MostPaper, HeldPoint::Sheet),
                )?,
            };
            Ok(Goal {
                start,
                turned: way.after,
                ..goal
            })
        };
        Ok((held(likeliest)?, most_held.map(held).transpose()?))
    }

    /// [`held::ways`], this goal being read after `before` with the most paper
    /// held.
    fn ways(
        &self,
        before: &State,
        picture: &Picture,
        limits: &CompletionLimits,
    ) -> (Held, Option<Held>) {
        let unordered = self.pattern.unordered();
        let was = FlatPaper::of_state(before);
        let seen_before = picture.before.unwrap_or(before.view());
        let Some(now) = FlatPaper::of_pattern(unordered) else {
            return Default::default();
        };
        let mut starts = Symmetry::all(&was);
        starts.retain(|symmetry| symmetry.looks_the_same(before, &seen_before));
        let layered = LazyCell::new(|| self.state(Some(before), limits));
        let mut ends = Symmetry::all(&now);
        ends.retain(|symmetry| {
            let layered = layered.as_ref();
            layered.is_some_and(|state| symmetry.looks_the_same(state, &state.view()))
        });
        let before = Shown {
            paper: was,
            view: seen_before,
            symmetries: starts,
        };
        let after = Shown {
            paper: now,
            view: unordered.parts().view,
            symmetries: ends,
        };
        held::ways(&before, &after)
    }

    /// The step it is, `done` having led to `state`.
    pub(super) fn step(&self, start: Option<State>, done: Done, state: State) -> Step {
        let laid = self.pattern.laid();
        Step {
            start: start.or_else(|| self.start.clone()),
            done,
            laid: match self.turned_in(&state) {
                // The paper the picture shows somewhere is what lies there now.
                Some(symmetry) => symmetry.sheet.inverse().after(&Isometry(laid)).0,
                None => laid,
            },
            state,
        }
    }

    fn seen_in(mut pattern: ImportedPattern, picture: &Picture) -> Goal {
        let look = Look::of(&pattern, picture);
        if let Some(view) = look.view.or(picture.before) {
            if view.flipped != pattern.unordered().parts().view.flipped {
                pattern.turn_over_view();
            }
            pattern.rotate_view(view.rotation - pattern.unordered().parts().view.rotation);
        }
        Goal {
            pattern,
            start: None,
            turned: None,
            seen: look.seen,
            levels: look.levels,
        }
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
        whole.and_then(|order| self.folded(order)).or_else(|| {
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
            self.folded(order)
        })
    }

    /// The pattern folded with its layers in this order.
    fn folded(&self, order: LayerOrder) -> Option<State> {
        let state = self.pattern.state(order).ok()?;
        Some(match self.turned_in(&state) {
            Some(symmetry) => symmetry.seen(&state),
            None => state,
        })
    }

    /// How `state`, which is the pattern folded, is turned: not at all, when
    /// its layers would tell.
    fn turned_in(&self, state: &State) -> Option<&Symmetry> {
        let turned = self.turned.as_ref();
        turned.filter(|symmetry| symmetry.looks_the_same(state, &state.view()))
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
