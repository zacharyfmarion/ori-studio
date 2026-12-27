//! The layers of one state put as another has the same paper.
//!
//! A state read from a picture has the layers that the picture hides in an
//! order that had to be guessed, and the step after it can show that they lay
//! otherwise. Putting them so changes nothing that was seen.

use std::collections::{BTreeMap, BTreeSet};

use oristudio_layer_order::{LayerOrder, LayerOrderBuilder};

use crate::complete::{CompletionLimits, Completions, FixedKind, FixedPair};
use crate::import::keep::{Layers, kept_order};
use crate::pattern::FaceId;
use crate::reorder::Reordering;
use crate::state::State;
use crate::unordered::Unordered;

pub(super) fn on(upper: FaceId, lower: FaceId) -> FixedPair {
    FixedPair {
        upper,
        lower,
        kind: FixedKind::Seed,
    }
}

/// How `other` has the paper of `unordered` that did not move apart: what an
/// order of it had better hold.
pub(super) fn as_in(other: &State, unordered: &Unordered) -> Vec<FixedPair> {
    let Layers { mut as_one, alike } = kept_order(other.into(), unordered);
    as_one.extend(alike);
    as_one
}

/// How often [`keeping`] looks again for what is in the way.
const LOOSENED: usize = 4;

/// A pair's two faces, whichever way they lie.
pub(super) fn both(pair: &FixedPair) -> [FaceId; 2] {
    [pair.upper.min(pair.lower), pair.upper.max(pair.lower)]
}

/// The orders of `unordered` that hold `must`, with its other layers as they
/// are `known` to lie in some state: but for those of the `loose` faces, and
/// of any others that turn out to be in the way, which are open. None when
/// `must` contradicts itself, or too much is in the way.
pub(super) fn keeping(
    unordered: &Unordered,
    must: &[FixedPair],
    known: &[FixedPair],
    mut loose: BTreeSet<FaceId>,
    limits: &CompletionLimits,
) -> Option<Completions> {
    let mut held: BTreeMap<[FaceId; 2], FixedPair> = BTreeMap::new();
    for pair in must {
        if held.entry(both(pair)).or_insert(*pair).upper != pair.upper {
            return None;
        }
    }
    for pair in known {
        if held
            .get(&both(pair))
            .is_some_and(|must| must.upper != pair.upper)
        {
            loose.extend(both(pair));
        }
    }
    for _ in 0..LOOSENED {
        let mut fixed = held.clone();
        for pair in known {
            if !loose.contains(&pair.upper) && !loose.contains(&pair.lower) {
                // It lay so in a state, so it agrees with the rest that did.
                let kind = FixedKind::Carried;
                fixed.insert(both(pair), FixedPair { kind, ..*pair });
            }
        }
        let fixed: Vec<FixedPair> = fixed.into_values().collect();
        let in_the_way = match unordered.complete(&fixed, limits) {
            Ok(orders) => return Some(orders),
            Err(refusal) => refusal.faces(),
        };
        let had = loose.len();
        loose.extend(in_the_way);
        if loose.len() == had {
            return None;
        }
    }
    None
}

/// The order that has the paper of `unordered` as `other`, which has all of it
/// in the same place; None when `other` leaves any of it out.
pub(super) fn like(other: &State, unordered: &Unordered) -> Option<LayerOrder> {
    let pairs = as_in(other, unordered);
    if pairs.len() != unordered.problem().variables().len() {
        return None;
    }
    let mut order = LayerOrderBuilder::with_capacity(pairs.len());
    for pair in &pairs {
        order.set_above(pair.upper, pair.lower).ok()?;
    }
    Some(order.build())
}

/// `state` with its layers as `other` has the same paper in the same place;
/// None when it has them so.
pub(super) fn relaid(state: &State, other: &State) -> Option<State> {
    let again = Reordering::of(state).ok()?;
    let order = like(other, again.unordered())?;
    if order == *state.order() {
        return None;
    }
    again.unordered().state(order).ok()
}

/// `state` with what shows of it as it was, and the layers it hides as near as
/// can be to what they are in `next`, which the step after it leads to. None
/// when that is how they are.
pub(super) fn restacked(state: &State, next: &State, limits: &CompletionLimits) -> Option<State> {
    let again = Reordering::of(state).ok()?;
    let unordered = again.unordered();
    let wanted = as_in(next, unordered);
    let lies_so = |pair: &FixedPair| state.order().above(pair.upper, pair.lower) == Some(true);
    let otherwise = wanted.iter().filter(|pair| !lies_so(pair));
    let loose: BTreeSet<FaceId> = otherwise.flat_map(|p| [p.upper, p.lower]).collect();
    if loose.is_empty() {
        return None;
    }
    let mut must = unordered.letter_seeds();
    must.extend(showing(state).into_iter().map(|[f, g]| on(f, g)));
    let mut nearest = as_in(state, unordered);
    let orders = keeping(unordered, &must, &nearest, loose, limits)?;
    nearest.extend(wanted);
    let order = orders.nearest_first(&nearest).first()?;
    if order == *state.order() {
        return None;
    }
    unordered.state(order).ok()
}

/// What the viewer sees: wherever faces lie on one another, the one that shows
/// with each it covers, the upper first.
pub(super) fn showing(state: &State) -> Vec<[FaceId; 2]> {
    let flipped = state.view().flipped;
    let order = state.order();
    let before = |f: FaceId, g: FaceId| order.above(f, g).is_some_and(|above| above != flipped);
    let mut pairs = Vec::new();
    for cell in state.problem().overlay().cells() {
        let faces = cell.faces.iter().copied();
        let nearer = |front, face| if before(face, front) { face } else { front };
        let Some(shows) = faces.clone().reduce(nearer) else {
            continue;
        };
        pairs.extend(faces.filter(|&face| face != shows).map(|hidden| {
            if flipped {
                [hidden, shows]
            } else {
                [shows, hidden]
            }
        }));
    }
    pairs.sort_unstable();
    pairs.dedup();
    pairs
}
