//! Add constraints… (`implementation-plans/fold-order-constraints.md`): the
//! Layer order dialog opened on the order a fold's chooser previews,
//! offering only the pairs the fold leaves to choose, and its Apply taken
//! back as the step's completion.
//!
//! - **The opening** is Adjust order's of the state the previewed step
//!   lands ([`super::reorder`]), which the preview holds as every landing:
//!   the dialog opens on the paper and the order on screen. With it go the
//!   relations the fold has decided, `fixed`, which the dialog holds
//!   (`oristudio_fold::steer::LayerSource::hold`): every pair of Edit's
//!   faces holding a pair of the state's that the step's completion does
//!   not name, and every pair Edit cannot draw
//!   (`oristudio_fold::steer::StateFaces::held_relations`). So the dialog's
//!   orders are the fold's, within the landing the chooser shows, never
//!   every flat stacking of the paper: a fold offers only the orders its
//!   motion reaches.
//! - **The pick** finds the match again (nothing is held between the two
//!   calls), checks the digest the dialog analysed, decides the order from
//!   Apply's relations and the held ones, and answers the step's completion
//!   for that order as the chooser stores one: the same pairs and witnesses,
//!   each pair as that order has it ([`rechosen`]). The tool commits the
//!   previewed op with it, as Use this order commits any choice, so the step
//!   is exactly what its replays land.
//!
//! A step with no completion leaves the dialog nothing to choose; its
//! orders, if it has several, differ in where it lands, which the chooser
//! pages through.

use std::collections::BTreeSet;

use oristudio_fold::{Broken, FaceId, State, WitnessOrder};
use oristudio_layer_order::LayerOrder;

use super::reorder::{self, Matched};
use super::wire::{FoldOrderOpening, FoldOrderPicked, IoCallError, IoRefusal};
use crate::bridge::Bridge;
use crate::wire::Outcome;

type Point = [f64; 2];

/// What the refusal of a 3D state names: the dialog folds flat paper only.
const CALL: &str = "fold-order";

/// The pairs a step's completion leaves to choose, each pair of faces once.
struct Free(BTreeSet<(FaceId, FaceId)>);

impl Free {
    fn of(pairs: &[[FaceId; 2]]) -> Free {
        Free(pairs.iter().map(|&[f, g]| (f.min(g), f.max(g))).collect())
    }

    fn contains(&self, f: FaceId, g: FaceId) -> bool {
        self.0.contains(&(f.min(g), f.max(g)))
    }
}

/// The step's completion read on the state it lands: its pairs `[upper,
/// lower]`, one per stored order, in the stored order. Witnesses that name
/// no face of it break the choice.
fn resolved(state: &State, completion: &WitnessOrder) -> Result<Vec<[FaceId; 2]>, IoRefusal> {
    completion
        .resolve(|p| state.face_at(p), |f| state.front_up(f))
        .map_err(|witness| IoRefusal::OrderBroken {
            broken: Broken::Witness { witness },
        })
}

/// The relations the dialog holds for `state`'s order, matched as `m`, when
/// only `free`'s pairs are left to choose.
fn held(m: &Matched, state: &State, free: &Free) -> Result<Vec<[usize; 2]>, &'static str> {
    let held = m
        .faces
        .held_relations(&m.layer, m.reordering.unordered(), state.order(), |f, g| {
            free.contains(f, g)
        })
        .map_err(|_| "faces_differ")?;
    Ok(held.iter().map(|r| [r.upper_face, r.lower_face]).collect())
}

/// What the Layer order dialog opens on for the held state `state`, which a
/// previewed step whose choice is `completion` lands. A 3D state is refused
/// as `placed_parent`; a handle not held is thrown.
pub fn opening(
    bridge: &Bridge,
    state: u32,
    completion: &WitnessOrder,
) -> Result<Outcome<FoldOrderOpening>, IoCallError> {
    let landed = match bridge.flat_parent(state, CALL)? {
        Ok(landed) => landed,
        Err(refusal) => return Ok(Outcome::Refused(refusal)),
    };
    let free = match resolved(landed, completion) {
        Ok(pairs) => Free::of(&pairs),
        Err(refusal) => return Ok(Outcome::Refused(refusal.into())),
    };
    let opened = reorder::matched(landed).and_then(|m| {
        let fixed = held(&m, landed, &free)?;
        let opening = reorder::opening_of(landed, m)?;
        Ok(FoldOrderOpening {
            opening,
            fixed: fixed.iter().flatten().map(|&face| face as u32).collect(),
        })
    });
    Ok(match opened {
        Ok(opening) => Outcome::Ok(opening),
        Err(reason) => Outcome::Refused(IoRefusal::LayerUnavailable { reason }.into()),
    })
}

/// The completion the dialog's Apply chose for the step `completion` is the
/// choice of, which lands the held state `state`: `relations`, flat
/// `[upper, lower, …]` over the faces of the opening whose source has
/// `digest`, in Oriedita's convention. With the letters and the held
/// relations they must decide every pair.
pub fn pick(
    bridge: &Bridge,
    state: u32,
    completion: &WitnessOrder,
    digest: &str,
    relations: &[u32],
) -> Result<Outcome<FoldOrderPicked>, IoCallError> {
    let mut chosen = reorder::relation_pairs(relations)?;
    let landed = match bridge.flat_parent(state, CALL)? {
        Ok(landed) => landed,
        Err(refusal) => return Ok(Outcome::Refused(refusal)),
    };
    let pairs = match resolved(landed, completion) {
        Ok(pairs) => pairs,
        Err(refusal) => return Ok(Outcome::Refused(refusal.into())),
    };
    let unavailable = |reason| {
        Ok(Outcome::Refused(
            IoRefusal::LayerUnavailable { reason }.into(),
        ))
    };
    let m = match reorder::matched(landed) {
        Ok(m) => m,
        Err(reason) => return unavailable(reason),
    };
    reorder::check_digest(&m, digest)?;
    match held(&m, landed, &Free::of(&pairs)) {
        Ok(held) => chosen.extend(held),
        Err(reason) => return unavailable(reason),
    }
    let decided = match reorder::decided(&m, &chosen)? {
        Ok(decided) => decided,
        Err(refusal) => return Ok(Outcome::Refused(refusal.into())),
    };
    // A decided order orders every pair, so every pair the completion names.
    let completion = rechosen(
        completion,
        &pairs,
        decided.order(),
        |p| landed.face_at(p),
        |f| landed.front_up(f),
    )
    .ok_or_else(|| IoCallError::Defect {
        code: "fold_order_undecided",
        message: "the decided order leaves a pair of the completion open".to_string(),
    })?;
    Ok(Outcome::Ok(FoldOrderPicked { completion }))
}

/// The completion `order` chooses, stored as the chooser stores one
/// (`WitnessOrder::new` over its pairs, `Completions::chosen_pairs`): the
/// pairs `stored` names, read as `pairs` on the landed state, in its
/// sequence, each `[upper, lower]` as `order` has it, and every face named by
/// the witness `stored` names it by (`face_at` finds it). So an Apply that
/// changed nothing answers `stored` itself, and one that chose another of
/// the fold's orders what paging to that order would. `None` when `order`
/// leaves one of the pairs open.
fn rechosen(
    stored: &WitnessOrder,
    pairs: &[[FaceId; 2]],
    order: &LayerOrder,
    face_at: impl Fn(Point) -> Option<FaceId>,
    front_up: impl Fn(FaceId) -> Option<bool>,
) -> Option<WitnessOrder> {
    let oriented = pairs
        .iter()
        .map(|&[upper, lower]| {
            let kept = order.above(upper, lower)?;
            Some(if kept { [upper, lower] } else { [lower, upper] })
        })
        .collect::<Option<Vec<_>>>()?;
    let named: Vec<(FaceId, Point)> = stored
        .faces
        .iter()
        .filter_map(|&p| Some((face_at(p)?, p)))
        .collect();
    let witness = |f: FaceId| named.iter().find(|&&(g, _)| g == f).map(|&(_, p)| p);
    WitnessOrder::new(&oriented, witness, front_up)
}

#[cfg(test)]
mod tests {
    use super::*;

    /// An order of `[upper, lower]` pairs.
    fn order(pairs: &[[u32; 2]]) -> LayerOrder {
        let mut order = LayerOrder::new();
        for &[upper, lower] in pairs {
            order
                .set_above(FaceId(upper), FaceId(lower))
                .unwrap_or_else(|e| panic!("{e}"));
        }
        order
    }

    /// Faces 0, 1 and 2 at (0.1, 0.1), (0.2, 0.2) and (0.3, 0.3); face 1
    /// shows its back.
    fn face_at(p: Point) -> Option<FaceId> {
        [0.1, 0.2, 0.3]
            .iter()
            .position(|&c| p == [c, c])
            .map(|f| FaceId(f as u32))
    }

    fn front_up(f: FaceId) -> Option<bool> {
        (f.0 < 3).then_some(f.0 != 1)
    }

    fn stored(pairs: &[[u32; 2]]) -> Option<WitnessOrder> {
        let pairs: Vec<[FaceId; 2]> = pairs.iter().map(|p| p.map(FaceId)).collect();
        let witness = |f: FaceId| {
            let c = [0.1, 0.2, 0.3].get(f.0 as usize)?;
            Some([*c, *c])
        };
        WitnessOrder::new(&pairs, witness, front_up)
    }

    #[test]
    fn a_rechosen_completion_is_stored_as_the_chooser_stores_it() {
        let first = stored(&[[0, 1], [2, 1]]).unwrap_or_else(|| panic!("named"));
        let pairs = [[FaceId(0), FaceId(1)], [FaceId(2), FaceId(1)]];
        let rechosen_by = |o: &LayerOrder| rechosen(&first, &pairs, o, face_at, front_up);
        // The order it was: itself.
        assert_eq!(rechosen_by(&order(&[[0, 1], [2, 1]])), Some(first.clone()));
        // The second pair turned over: as the chooser stores that order.
        assert_eq!(
            rechosen_by(&order(&[[0, 1], [1, 2]])),
            stored(&[[0, 1], [1, 2]])
        );
        // A pair left open.
        assert_eq!(rechosen_by(&order(&[[0, 1]])), None);
    }
}
