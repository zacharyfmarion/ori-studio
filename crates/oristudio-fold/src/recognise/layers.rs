//! The layers of one state put as another has the same paper.
//!
//! A state read from a picture has the layers that the picture hides in an
//! order that had to be guessed, and the step after it can show that they lay
//! otherwise. Putting them so changes nothing that was seen, where that
//! ([`showing`]) is asked to stay as it was.

use std::collections::{BTreeMap, BTreeSet};

use oristudio_geometry::convex;
use oristudio_layer_order::{Cell, LayerOrder, LayerOrderBuilder};

use super::change::Point;
use super::drawn::{LEAST, length};
use crate::complete::{CompletionLimits, Completions, FixedKind, FixedPair};
use crate::crease_marks::{span_inside, uncovered};
use crate::import::keep::{Layers, kept_order};
use crate::index::BoxIndex;
use crate::numerics::{MIN_FEATURE, TOL};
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

/// For each face of a state, by position, the ones that lie under it and the
/// ones that lie over it, in order of position.
pub(super) type Beyond = Vec<[Vec<usize>; 2]>;

pub(super) fn beyond_each(state: &State) -> Beyond {
    let mut beyond: Beyond = vec![Default::default(); state.faces().len()];
    for (pair, is_lo_above) in state.order().pairs() {
        let faces = pair.faces().map(|face| state.face_position(face));
        if let ([Some(lo), Some(hi)], Some(is_lo_above)) = (faces, is_lo_above) {
            beyond[lo][usize::from(!is_lo_above)].push(hi);
            beyond[hi][usize::from(is_lo_above)].push(lo);
        }
    }
    let all = beyond.iter_mut().flatten();
    all.for_each(|faces| faces.sort_unstable());
    beyond
}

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

/// `state` with its layers as near as can be to what they are in `next`, which
/// the step after it leads to, those of some pairs of its faces for certain:
/// the upper first. None when that is how they are, or when these contradict
/// one another.
pub(super) fn restacked(
    state: &State,
    next: &State,
    certain: &[[FaceId; 2]],
    limits: &CompletionLimits,
) -> Option<State> {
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
    must.extend(certain.iter().map(|&[upper, lower]| on(upper, lower)));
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
    let mut pairs = Vec::new();
    for cell in state.problem().overlay().cells() {
        let Some(shows) = front(state, cell, flipped) else {
            continue;
        };
        let faces = cell.faces.iter().copied();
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

/// The face that shows, of those that lie on one another in a cell; from the
/// other side, when `flipped`.
fn front(state: &State, cell: &Cell, flipped: bool) -> Option<FaceId> {
    let before = |f, g| state.above(f, g).is_some_and(|above| above != flipped);
    let nearer = |front, face| if before(face, front) { face } else { front };
    cell.faces.iter().copied().reduce(nearer)
}

/// How far beside a crease the paper is looked at to see whether it shows.
const BESIDE: f64 = MIN_FEATURE;

/// The paper that shows from one side, where it is on the sheet.
pub(super) struct InSight {
    /// Convex pieces, counter-clockwise.
    pieces: Vec<Vec<Point>>,
    boxes: BoxIndex,
}

impl InSight {
    /// From the back, when `flipped`.
    pub(super) fn of(state: &State, flipped: bool) -> InSight {
        let places = &state.geometry().isometries;
        let on_sheet = |cell: &Cell| {
            let front = front(state, cell, flipped)?;
            let place = places[state.face_position(front)?].inverse();
            let piece: Vec<Point> = cell.polygon.iter().map(|&p| place.apply(p)).collect();
            Some(convex::normalize(&piece))
        };
        let cells = state.problem().overlay().cells();
        let pieces: Vec<Vec<Point>> = cells.iter().filter_map(on_sheet).collect();
        let boxes = pieces.iter().map(|piece| convex::bounding_box(piece));
        InSight {
            boxes: BoxIndex::new(boxes.collect()),
            pieces,
        }
    }

    /// Whether some of a crease shows, the paper on both its sides. With one
    /// side hidden it is no more than the edge of what hides it.
    pub(super) fn shows(&self, crease: [Point; 2]) -> bool {
        let long = length(crease);
        let [a, b] = crease;
        let aside = [a[1] - b[1], b[0] - a[0]].map(|d| d * BESIDE / long);
        let hidden = [1.0, -1.0].map(|side| {
            let [a, b] = crease.map(|p| [p[0] + side * aside[0], p[1] + side * aside[1]]);
            let near = self.boxes.query(&convex::bounding_box(&[a, b]), 0.0);
            let seen = near
                .into_iter()
                .filter_map(|k| span_inside(a, b, &self.pieces[k]));
            uncovered(seen.collect(), long, TOL)
        });
        !uncovered(hidden.concat(), long, LEAST).is_empty()
    }
}
