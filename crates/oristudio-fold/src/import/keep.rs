//! The layer order an import or a Collapse leaves alone
//! (`implementation-plans/fold-keep-still-layers.md`).
//!
//! A step folds some of the paper and the rest only comes along. A crease
//! pattern does not say which lies on which, so read alone it often has many
//! orders, most of them moving layers nobody touched. This reads what the
//! model it follows already says.
//!
//! **The rule.** Paper that moved as one keeps its layers: any two of its
//! faces that lie on one another lie as they did, the other way up where it
//! turned over. It moved as one when it is joined, face to face across
//! creases, and each crease ([`Still::of`]):
//!
//! - has both its faces moved the same way ([`super::hold`]'s motions), so
//!   the step neither folded it nor opened it;
//! - and was not turned round. A flap taken from the front of the model to
//!   the back lands where it was, and only the letter of its hinge says that
//!   it moved: a crease folded flat joins its faces when the model already
//!   has them on the sides of one another its letter says.
//!
//! **Layers that moved the same way but are not joined** may have passed one
//! another, so an order is not asked to keep those. More often they did not:
//! of the orders that remain, the first is the one that keeps the most of
//! them.
//!
//! The pattern need not have the model's creases: a face it has where the
//! model has several is their paper, moved one way or, where it unfolds a
//! crease, more ([`Sheet`]).
//!
//! **In 3D** it is the same rule, with poses for the motions and sides for
//! the order ([`crate::spatial::SideOrder`]): a crease open part way joins
//! its faces when it is open as it was. The step before and the step after
//! may each be flat or 3D. One order is looked for there, not all of them,
//! so what moved the same way without being joined is asked for too, all of
//! it at once, and left out when no order keeps it all ([`kept_sides`]).
//!
//! It is what an order is asked to keep, not a condition on the pattern: a
//! step can hold no such order, and then every order it has stands, on flat
//! paper the one that keeps the most first.

use std::collections::BTreeSet;

use oristudio_layer_order::FacePair;

#[cfg(feature = "kernel")]
use super::ImportedSpatial;
use super::hold::Motion;
use crate::complete::{FixedKind, FixedPair};
use crate::pattern::{Crease, CreaseKind, FaceId, Letter, Pattern};
use crate::reversal::StateRef;
use crate::sheet_faces::SheetFaces;
#[cfg(feature = "kernel")]
use crate::spatial::{Pose, SideOrder};
use crate::state::Topology;
use crate::union_find::UnionFind;
use crate::unordered::Unordered;

/// How the state before stacks paper that moved the same way, for two and two
/// of the pattern's faces that lie on one another (see the module docs).
pub(crate) struct Layers<T> {
    /// Paper that moved as one: what an order is asked to keep.
    pub(crate) as_one: Vec<T>,
    /// Paper joined only through some that moved otherwise: what it had
    /// better keep.
    pub(crate) alike: Vec<T>,
}

/// A pattern against the state it was read after: how its paper moved, and
/// which of it moved as one (see the module docs).
struct Still<'a, M> {
    previous: StateRef<'a>,
    /// Per face of the pattern, by position.
    sheets: Vec<Vec<Sheet>>,
    /// Per sheet, by its number.
    motions: Vec<M>,
}

/// The paper of one of the pattern's faces that moved one way: all of it, but
/// for a face with a crease of the state unfolded in it.
struct Sheet {
    /// The faces of the state it was, by position.
    was: Vec<usize>,
    number: usize,
    /// The number of one sheet for all that moved as one with it.
    piece: usize,
}

impl<'a, M: Motion> Still<'a, M> {
    /// `pattern` read after `previous`, its faces placed as `places` says,
    /// by position. `letter` is the letter of a crease folded flat, when the
    /// pattern gives one.
    fn of(
        previous: StateRef<'a>,
        pattern: Pattern<'_>,
        places: &[M],
        letter: impl Fn(&Crease) -> Option<Letter>,
    ) -> Still<'a, M> {
        let mut motions: Vec<M> = Vec::new();
        let mut sheets: Vec<Vec<Sheet>> = Vec::new();
        for (was, place) in shared(previous, pattern).into_iter().zip(places) {
            let mut face: Vec<Sheet> = Vec::new();
            for old in was {
                let Some(motion) = M::of(previous, old).map(|was| place.since(&was)) else {
                    continue;
                };
                match face
                    .iter_mut()
                    .find(|sheet| motions[sheet.number].same(&motion))
                {
                    Some(sheet) => sheet.was.push(old),
                    None => {
                        face.push(Sheet {
                            was: vec![old],
                            number: motions.len(),
                            piece: motions.len(),
                        });
                        motions.push(motion);
                    }
                }
            }
            sheets.push(face);
        }
        let mut joined = UnionFind::new(motions.len());
        // The pattern's own gate built it from these creases and faces, so
        // this cannot fail; if it did, nothing would be joined.
        let creases = Topology::build(pattern).map(|topology| topology.crease_faces);
        for (crease, faces) in pattern.creases.iter().zip(creases.iter().flatten()) {
            let &[f, g] = faces.as_slice() else { continue };
            for a in &sheets[f] {
                for b in &sheets[g] {
                    let turned_round = || {
                        letter(crease).is_some_and(|letter| {
                            on_front(previous, a, b) != Some(letter == Letter::Valley)
                        })
                    };
                    if motions[a.number].same(&motions[b.number]) && !turned_round() {
                        joined.join(a.number, b.number);
                    }
                }
            }
        }
        for sheet in sheets.iter_mut().flatten() {
            sheet.piece = joined.root(sheet.number);
        }
        Still {
            previous,
            sheets,
            motions,
        }
    }

    /// Of `pairs`, faces that lie on one another, those that moved the same
    /// way: whether the pair's `lo` lies on its `hi`'s front side, as it did.
    fn layers(
        &self,
        pairs: impl IntoIterator<Item = FacePair>,
        position: impl Fn(FaceId) -> Option<usize>,
    ) -> Layers<(FacePair, bool)> {
        let as_one = |a: &Sheet, b: &Sheet| a.piece == b.piece;
        let alike = |a: &Sheet, b: &Sheet| {
            as_one(a, b) || self.motions[a.number].same(&self.motions[b.number])
        };
        let mut layers = Layers {
            as_one: Vec::new(),
            alike: Vec::new(),
        };
        for pair in pairs {
            let (Some(lo), Some(hi)) = (position(pair.lo()), position(pair.hi())) else {
                continue;
            };
            if let Some(side) = self.on_front(lo, hi, as_one) {
                layers.as_one.push((pair, side));
            } else if let Some(side) = self.on_front(lo, hi, alike) {
                layers.alike.push((pair, side));
            }
        }
        layers
    }

    /// Whether face `f` lies on `g`'s front side, as it did, for two faces
    /// that lie on one another, by the paper of them that `moved` together.
    /// None when none did; nor is anything said of a face unfolded where its
    /// paper lay both ways.
    fn on_front(&self, f: usize, g: usize, moved: impl Fn(&Sheet, &Sheet) -> bool) -> Option<bool> {
        let mut said = None;
        for a in self.sheets.get(f)? {
            for b in self.sheets.get(g)?.iter().filter(|b| moved(a, b)) {
                let side = on_front(self.previous, a, b);
                if said.is_some() && side.is_some() && said != side {
                    return None;
                }
                said = said.or(side);
            }
        }
        said
    }
}

/// Per face of `pattern`, by position, the faces of `previous` whose paper it
/// is: the one its middle is in, and those whose middles are in it.
fn shared(previous: StateRef<'_>, pattern: Pattern<'_>) -> Vec<BTreeSet<usize>> {
    let before = SheetFaces::of(previous.faces(), previous.vertices());
    let after = SheetFaces::of(pattern.faces, pattern.vertices);
    let mut shared: Vec<BTreeSet<usize>> = after
        .middles()
        .map(|middle| middle.and_then(|p| before.at(p)).into_iter().collect())
        .collect();
    for (old, middle) in before.middles().enumerate() {
        if let Some(face) = middle.and_then(|p| after.at(p)) {
            shared[face].insert(old);
        }
    }
    shared
}

/// Whether `state` has the paper of `a` on the front side of the paper of
/// `b`; None when they do not lie on one another. Each was one flat sheet, so
/// any two of their faces that do say it for all.
fn on_front(state: StateRef<'_>, a: &Sheet, b: &Sheet) -> Option<bool> {
    let pairs = a
        .was
        .iter()
        .flat_map(|&f| b.was.iter().map(move |&g| (f, g)));
    let side = |(f, g): (usize, usize)| {
        let (f_id, g_id) = (state.faces().get(f)?.id, state.faces().get(g)?.id);
        match state {
            StateRef::Flat(state) => {
                Some(state.order().above(f_id, g_id)? == state.front_up(g_id)?)
            }
            #[cfg(feature = "kernel")]
            StateRef::Spatial(state) => {
                let same_facing = state.poses().get(f)?.same_facing(state.poses().get(g)?);
                state.parts().order.side(f_id, g_id, same_facing)
            }
        }
    };
    pairs.into_iter().find_map(side)
}

/// How `previous` stacks the paper that the step to `unordered`, a flat pattern
/// read after it, moved the same way: as seeds.
pub(crate) fn kept_order(previous: StateRef<'_>, unordered: &Unordered) -> Layers<FixedPair> {
    let pattern = unordered.parts().pattern();
    let places = &unordered.geometry().isometries;
    let letter = |crease: &Crease| match crease.kind {
        CreaseKind::Folded(letter) if !unordered.unknown_letters().contains(&crease.id) => {
            Some(letter)
        }
        _ => None,
    };
    let pairs = unordered.problem().variables().iter().copied();
    let position = |face| unordered.position(face);
    let layers = match previous {
        StateRef::Flat(_) => Still::of(previous, pattern, places, letter).layers(pairs, position),
        #[cfg(feature = "kernel")]
        StateRef::Spatial(_) => {
            let places: Vec<Pose> = places.iter().map(Pose::embed).collect();
            Still::of(previous, pattern, &places, letter).layers(pairs, position)
        }
    };
    let seed = |&(pair, lo_on_hi_front): &(FacePair, bool)| {
        let front_up = places.get(position(pair.hi())?)?.front_up();
        let [upper, lower] = if lo_on_hi_front == front_up {
            [pair.lo(), pair.hi()]
        } else {
            [pair.hi(), pair.lo()]
        };
        Some(FixedPair {
            upper,
            lower,
            kind: FixedKind::Seed,
        })
    };
    Layers {
        as_one: layers.as_one.iter().filter_map(seed).collect(),
        alike: layers.alike.iter().filter_map(seed).collect(),
    }
}

/// [`kept_order`] for a pattern that lands in 3D, of the pairs its order must
/// hold ([`ImportedSpatial::pairs`]): the sides to ask an order for, one
/// after another until it has them. All of them, then those of the paper that
/// moved as one alone; none when no such paper stacks.
#[cfg(feature = "kernel")]
pub(super) fn kept_sides(previous: StateRef<'_>, spatial: &ImportedSpatial) -> Vec<SideOrder> {
    let parts = spatial.parts();
    let letter = |crease: &Crease| match crease.kind {
        CreaseKind::Folded(letter) if !parts.open.contains_key(&crease.id) => Some(letter),
        _ => None,
    };
    let Layers { as_one, alike } = Still::of(previous, parts.pattern(), spatial.poses(), letter)
        .layers(spatial.pairs(), |face| parts.face_position(face));
    let mut sides = SideOrder::new();
    let mut asked = Vec::new();
    for layers in [as_one, alike] {
        if layers.is_empty() {
            continue;
        }
        for (pair, lo_on_hi_front) in layers {
            sides.set_pair(pair, lo_on_hi_front);
        }
        asked.insert(0, sides.clone());
    }
    asked
}
