//! Edit's own layer-order search on a 3D state's paper, held to Fold's gate
//! (`implementation-plans/fold-3d-folds.md`, Import CP of a pattern with
//! fold angles, and D11).
//!
//! A crease pattern imported with fold angles and no order of its own needs
//! one. Fold's history has none to give it, so Edit's 3D folder searches for
//! one on the placement Edit's gate already made
//! (`oristudio_cp::folding3d::Fold3dOrderEnumerator`), and each order it
//! finds is read as sides and held to validity 5–8b ([`Admitted::with_order`]).
//! The first that passes is the state. Edit's search can return an order
//! Fold's gate refuses (paper through paper at a 0° crease: 658 of 4,083
//! sampled states in Phase 0), so the next one is tried, up to
//! [`MAX_ORDERS`]; and it can search for a long time (D11: it gave up on 6
//! of 4,089 states after 16–25 s), so it is given a deadline, read through
//! Edit's own cooperative cancel ([`oristudio_cp::cancel`]): past it the
//! search stops where it is and says it gave up.
//!
//! Only the pairs the planes' own problems count are kept from Edit's
//! relations, the pairs validity 6 holds the order to: Edit orders its
//! touching strips too, which Fold does not count.
//!
//! A caller that knows some of the order asks for the orders that hold it
//! ([`Admitted::edit_search_keeping`]): the layers a step leaves as the model
//! before it has them.

use std::sync::Arc;

use oristudio_cp::cancel::{self, CancelHandle, CancelSource, RunId};
use oristudio_cp::folding::HierarchyRelation;
use oristudio_cp::folding3d::{
    Advance, Fold3dOrderEnumerator, Fold3dOrderError, Fold3dOrdering, Fold3dTolerances, PlaneIndex,
    census_placement,
};
use oristudio_layer_order::FacePair;

use crate::complete::Deadline;

use super::pose::dot;
use super::refusal::SpatialRefusal;
use super::sides::SideOrder;
use super::{Admitted, SpatialState};

/// How many of Edit's orders are held to Fold's gate before the search is
/// called refused: each costs one run of validity 5–8b.
pub const MAX_ORDERS: usize = 64;

/// The run Edit's cancel checkpoints read while a deadline holds: any
/// non-zero id no bridge issues (the CP bridge's start at 1 and count up).
const DEADLINE_RUN: u32 = 0x464F_4C44;

/// A state Edit's search ordered and Fold's gate accepted.
#[derive(Debug, Clone)]
pub struct EditSearched {
    pub state: SpatialState,
    /// Whether Edit's search has another order after this one (its own dry
    /// run, `Fold3dOrderEnumerator::can_advance`): several orders may fold
    /// the pattern, and this is the first that Fold's gate accepted.
    pub others: bool,
}

/// Why Edit's search gave no order Fold's gate accepts.
#[derive(Debug, Clone, PartialEq)]
pub enum EditSearchEnd {
    /// It stopped before it answered: the deadline, or its iteration budget.
    GaveUp,
    /// It found that no stacking exists, or could not set the problem up.
    None,
    /// Every order it gave (at most [`MAX_ORDERS`]) Fold's gate refused, the
    /// last as `last`.
    Refused { last: SpatialRefusal },
}

/// Edit's cancel source while a deadline holds: the run is cancelled once
/// the deadline has passed.
struct Expiry(Deadline);

impl CancelSource for Expiry {
    fn cancelled_run(&self) -> u32 {
        if self.0.passed() { DEADLINE_RUN } else { 0 }
    }
}

impl Admitted {
    /// The first order Edit's own search finds that Fold's gate accepts on
    /// these parts (see the module docs), stopped at `deadline` if one is
    /// given. The parts' own order is not read.
    pub fn edit_search(&self, deadline: Option<Deadline>) -> Result<EditSearched, EditSearchEnd> {
        self.edit_search_keeping(&SideOrder::new(), deadline)
    }

    /// [`Admitted::edit_search`] among the orders that hold every side of
    /// `kept`: [`EditSearchEnd::None`] when there is none.
    pub fn edit_search_keeping(
        &self,
        kept: &SideOrder,
        deadline: Option<Deadline>,
    ) -> Result<EditSearched, EditSearchEnd> {
        let handle = deadline
            .zip(RunId::new(DEADLINE_RUN))
            .map(|(deadline, run)| {
                let source: Arc<dyn CancelSource> = Arc::new(Expiry(deadline));
                CancelHandle::new(source, run)
            });
        let _bound = cancel::bind(handle);
        let out_of_time = || deadline.is_some_and(|d| d.passed());

        let tolerances = Fold3dTolerances::DEFAULT;
        let placement = &self.derived.judgement.admission.placement;
        let (index, census) = census_placement(placement, tolerances);
        let kept = self.relations_of(kept, &index);
        let mut enumerator =
            Fold3dOrderEnumerator::keeping(placement, &index, &census, tolerances, &kept)
                .map_err(|error| ended(&error))?;
        let wanted = self.pairs();
        let mut last = None;
        for _ in 0..MAX_ORDERS {
            let sides = self.sides_of(enumerator.current(), &index, &wanted);
            match self.clone().with_order(sides) {
                Ok(state) => {
                    return Ok(EditSearched {
                        state,
                        others: enumerator.can_advance(),
                    });
                }
                Err(refusal) => last = Some(refusal),
            }
            if out_of_time() {
                return Err(EditSearchEnd::GaveUp);
            }
            if !enumerator.can_advance() {
                break;
            }
            match enumerator.advance() {
                Ok(Advance::Next) => {}
                Ok(Advance::WrappedToFirst) => break,
                Err(error) => return Err(ended(&error)),
            }
        }
        Err(match last {
            Some(last) => EditSearchEnd::Refused { last },
            None => EditSearchEnd::None,
        })
    }

    /// Sides on these parts' faces as Edit's relations, the inverse of
    /// [`Admitted::sides_of`]. A pair that lies in no one plane is left out.
    fn relations_of(&self, sides: &SideOrder, index: &PlaneIndex) -> Vec<HierarchyRelation> {
        let judgement = &self.derived.judgement;
        let normals = &judgement.admission.placement.face_normals;
        let mut edit_of_face = vec![None; self.parts.faces.len()];
        for (e, &f) in judgement.face_of_edit.iter().enumerate() {
            if let Some(edit) = edit_of_face.get_mut(f) {
                *edit = Some(e);
            }
        }
        let edit_face = |id| edit_of_face[self.parts.face_position(id)?];
        sides
            .pairs()
            .filter_map(|(pair, lo_on_hi_front)| {
                let (lo, hi) = (edit_face(pair.lo())?, edit_face(pair.hi())?);
                let plane = *index.plane_of.get(hi)?;
                if index.plane_of.get(lo) != Some(&plane) {
                    return None;
                }
                let hi_looks_up = dot(*normals.get(hi)?, index.planes.get(plane)?.up) > 0.0;
                let (upper_face, lower_face) = if lo_on_hi_front == hi_looks_up {
                    (lo, hi)
                } else {
                    (hi, lo)
                };
                Some(HierarchyRelation {
                    upper_face,
                    lower_face,
                })
            })
            .collect()
    }

    /// One of Edit's orderings as sides on these parts' faces, kept to the
    /// pairs in `wanted` (ascending): Edit's "above" is relative to its
    /// plane's up, so a side is `lo_above == hi looks up`, as
    /// `Judgement::above_edit` reads it back.
    fn sides_of(
        &self,
        ordering: &Fold3dOrdering,
        index: &PlaneIndex,
        wanted: &[FacePair],
    ) -> SideOrder {
        let judgement = &self.derived.judgement;
        let normals = &judgement.admission.placement.face_normals;
        let faces = &self.parts.faces;
        let fold_face = |e: usize| {
            judgement
                .face_of_edit
                .get(e)
                .and_then(|&f| faces.get(f))
                .map(|face| face.id)
        };
        let mut sides = SideOrder::new();
        for relation in &ordering.relations {
            let (upper, lower) = (relation.upper_face, relation.lower_face);
            let (Some(&plane), Some(&other)) =
                (index.plane_of.get(upper), index.plane_of.get(lower))
            else {
                continue;
            };
            let (Some(up_id), Some(low_id)) = (fold_face(upper), fold_face(lower)) else {
                continue;
            };
            let Some(pair) = FacePair::new(up_id, low_id) else {
                continue;
            };
            if plane != other || wanted.binary_search(&pair).is_err() {
                continue;
            }
            let (e_hi, lo_above) = if pair.hi() == up_id {
                (upper, false)
            } else {
                (lower, true)
            };
            let (Some(normal), Some(frame)) = (normals.get(e_hi), index.planes.get(plane)) else {
                continue;
            };
            let hi_looks_up = dot(*normal, frame.up) > 0.0;
            sides.set_pair(pair, lo_above == hi_looks_up);
        }
        sides
    }
}

/// What an error of Edit's search says about the order.
fn ended(error: &Fold3dOrderError) -> EditSearchEnd {
    if error.is_cancelled() {
        return EditSearchEnd::GaveUp;
    }
    match error {
        Fold3dOrderError::SearchExhausted { .. } => EditSearchEnd::GaveUp,
        _ => EditSearchEnd::None,
    }
}
