//! The layer order as sides (plan, "The idea"): for two faces lying in one
//! plane and overlapping, "f lies on g's front side", fs1's sign
//! (`crates/oristudio-fold-wasm/src/canonical.rs`).
//!
//! A side belongs to the paper, not to a frame: turning paper never changes
//! it, so carrying an order through a fold needs no reversal, and planes can
//! merge, split or change their up without anything stored being read
//! again. Each unordered pair is stored once, keyed `(lo, hi)` by id, as
//! whether `lo` lies on `hi`'s front side. The other reading follows from
//! how the two faces' fronts look:
//!
//! - fronts the same way: `g` on `f`'s front iff `f` is *not* on `g`'s;
//! - fronts opposite ways: `g` on `f`'s front iff `f` is on `g`'s.
//!
//! In a plane with an up, `lo` lies above `hi` iff it lies on `hi`'s front
//! side and `hi`'s front looks up, or on its back and it looks down: so on
//! a flat state, side = `above(lo, hi) == front_up(hi)`.

use std::collections::BTreeMap;

use oristudio_layer_order::{FacePair, LayerOrder, LayerOrderBuilder};

use crate::pattern::FaceId;

/// Coplanar overlapping pairs and their sides (see the module docs).
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct SideOrder(BTreeMap<FacePair, bool>);

impl SideOrder {
    pub fn new() -> SideOrder {
        SideOrder(BTreeMap::new())
    }

    /// Record the pair as stored: whether `pair.lo()` lies on `pair.hi()`'s
    /// front side.
    pub fn set_pair(&mut self, pair: FacePair, lo_on_hi_front: bool) {
        self.0.insert(pair, lo_on_hi_front);
    }

    /// Whether `pair.lo()` lies on `pair.hi()`'s front side; none when the
    /// pair is not held.
    pub fn pair(&self, pair: FacePair) -> Option<bool> {
        self.0.get(&pair).copied()
    }

    /// Record that `f` lies on `g`'s front side (`f_on_g_front`) or its back,
    /// for faces whose fronts look the same way (`same_facing`) or opposite
    /// ways. Nothing is recorded for a face against itself.
    pub fn set(&mut self, f: FaceId, g: FaceId, f_on_g_front: bool, same_facing: bool) {
        let Some(pair) = FacePair::new(f, g) else {
            return;
        };
        let lo_on_hi_front = if f == pair.lo() {
            f_on_g_front
        } else {
            reverse(f_on_g_front, same_facing)
        };
        self.0.insert(pair, lo_on_hi_front);
    }

    /// Whether `f` lies on `g`'s front side, for faces whose fronts look the
    /// same way (`same_facing`) or opposite ways; none when the pair is not
    /// held.
    pub fn side(&self, f: FaceId, g: FaceId, same_facing: bool) -> Option<bool> {
        let pair = FacePair::new(f, g)?;
        let lo_on_hi_front = self.pair(pair)?;
        Some(if f == pair.lo() {
            lo_on_hi_front
        } else {
            reverse(lo_on_hi_front, same_facing)
        })
    }

    /// Whether the pair is held.
    pub fn contains(&self, pair: FacePair) -> bool {
        self.0.contains_key(&pair)
    }

    pub fn remove(&mut self, pair: FacePair) -> Option<bool> {
        self.0.remove(&pair)
    }

    /// Every pair held, ascending, with whether its `lo` lies on its `hi`'s
    /// front side.
    pub fn pairs(&self) -> impl Iterator<Item = (FacePair, bool)> + '_ {
        self.0.iter().map(|(&pair, &side)| (pair, side))
    }

    pub fn len(&self) -> usize {
        self.0.len()
    }

    pub fn is_empty(&self) -> bool {
        self.0.is_empty()
    }

    /// The sides of an `above` order on faces whose fronts look up or down
    /// as `front_up` says (a flat state's order, or a plane's relative to
    /// its up). A pair the order leaves undetermined, or whose `hi` face
    /// `front_up` does not know, is left out.
    pub fn from_above(order: &LayerOrder, front_up: impl Fn(FaceId) -> Option<bool>) -> SideOrder {
        let mut sides = SideOrder::new();
        for (pair, lo_above) in order.pairs() {
            let (Some(lo_above), Some(hi_up)) = (lo_above, front_up(pair.hi())) else {
                continue;
            };
            sides.set_pair(pair, lo_above == hi_up);
        }
        sides
    }

    /// The pairs among faces `member` keeps, read as `above` relative to an
    /// up that each face's front looks along or not, as `front_up` says: the
    /// inverse of [`SideOrder::from_above`]. A pair whose `hi` face
    /// `front_up` does not know is left out.
    pub fn to_above(
        &self,
        member: impl Fn(FaceId) -> bool,
        front_up: impl Fn(FaceId) -> Option<bool>,
    ) -> LayerOrder {
        let mut order = LayerOrderBuilder::with_capacity(self.len());
        for (pair, lo_on_hi_front) in self.pairs() {
            if !(member(pair.lo()) && member(pair.hi())) {
                continue;
            }
            let Some(hi_up) = front_up(pair.hi()) else {
                continue;
            };
            let lo_above = lo_on_hi_front == hi_up;
            let (upper, lower) = if lo_above {
                (pair.lo(), pair.hi())
            } else {
                (pair.hi(), pair.lo())
            };
            // Two distinct faces, each pair once: the builder cannot refuse.
            let _ = order.set_above(upper, lower);
        }
        order.build()
    }
}

/// The other face's reading of a side.
fn reverse(f_on_g_front: bool, same_facing: bool) -> bool {
    if same_facing {
        !f_on_g_front
    } else {
        f_on_g_front
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_side_reads_the_same_from_either_face() {
        let (f, g) = (FaceId(7), FaceId(2));
        for same_facing in [true, false] {
            for f_on_g_front in [true, false] {
                let mut sides = SideOrder::new();
                sides.set(f, g, f_on_g_front, same_facing);
                assert_eq!(sides.side(f, g, same_facing), Some(f_on_g_front));
                let g_on_f_front = if same_facing {
                    !f_on_g_front
                } else {
                    f_on_g_front
                };
                assert_eq!(sides.side(g, f, same_facing), Some(g_on_f_front));
                assert_eq!(sides.len(), 1);
            }
        }
        let mut sides = SideOrder::new();
        sides.set(f, f, true, true);
        assert!(sides.is_empty(), "no pair of a face with itself");
        assert_eq!(sides.side(f, f, true), None);
    }

    /// Sides and `above` are one relation read two ways: on a flat stack the
    /// round trip is the identity, and turning the stack over (every front
    /// flips, every `above` inverts) leaves the sides alone.
    #[test]
    fn sides_survive_turning_the_paper_over() {
        let (a, b, c) = (FaceId(0), FaceId(1), FaceId(2));
        let mut order = LayerOrder::new();
        for (upper, lower) in [(a, b), (b, c), (a, c)] {
            assert!(order.set_above(upper, lower).is_ok());
        }
        let up = |f: FaceId| Some(f != b);
        let sides = SideOrder::from_above(&order, up);
        assert_eq!(sides.to_above(|_| true, up), order);
        let turned = order.turned_over();
        let down = |f: FaceId| up(f).map(|u| !u);
        assert_eq!(SideOrder::from_above(&turned, down), sides);
        assert_eq!(sides.to_above(|f| f != c, up).len(), 1);
    }
}
