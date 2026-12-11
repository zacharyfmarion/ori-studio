//! Landing a `cp-jump` op against its parent (plan D16, D6): what
//! `Bridge::apply` does with every stored one, and what a pick does with the
//! op it is about to return, so a committed import is exactly what its
//! replays land.
//!
//! The stored `cpJson` is read back through the kernel's FOLD reader and
//! imported after the parent — its sheet must fit the parent's, the view is
//! kept and the root continues — and the stored `orderJson`'s witnesses,
//! with the imported letters, must decide one order. Anything else refuses,
//! and the replay marks the step broken. A stored `heldAt` holds the face
//! under it still in place of the root that would continue, when the parent
//! is the flat sheet a sequence starts from (`ImportTarget::Holding`), for a
//! jump that lands flat or in 3D alike. A flat jump's `turnedOver` and
//! `turnDeg` then turn the kept view over and turn it, as the Layer order
//! dialog's Side and Rotate left the import.
//!
//! A `spatial` jump (`implementation-plans/fold-3d-folds.md`, Import CP of a
//! pattern with fold angles) lands a 3D state: its `cpJson` keeps the fold
//! angles of its creases short of flat, and its `orderJson` holds the sides
//! of every pair of faces lying in one plane and overlapping, each read back
//! exactly, with no search ([`oristudio_fold::ImportedSpatial::replay`]).
//! Whether a text lands in 3D is the import's one decision, from its
//! arranged edges ([`Imported::new`]): a jump that is not `spatial` must land
//! flat, and one that is must land in 3D; either way the other is refused,
//! so a stored step never changes what it is. A flat jump's text may keep an
//! angle short of flat on a crease its arrangement drops (one along the
//! border): it lands flat, as it did when it was made.

use oristudio_fold::complete::CompletionLimits;
use oristudio_fold::reversal::StateRef;
use oristudio_fold::spatial::Pose;
use oristudio_fold::{
    HeldPoint, ImportRefusal, ImportTarget, Imported, Normalised, SpatialState, State,
    WitnessOrder, spatial_order_witnesses,
};

use super::kernel::input_of_cp_json;
use super::wire::{CpJump, IoRefusal, StoredField};
use crate::resolve::Rejection;
use crate::wire::BridgeRefusal;

/// The state a stored flat `cp-jump` lands after the flat `parent`; a
/// `spatial` one is refused here, as it lands a 3D state
/// ([`land_after`]).
pub fn land(parent: &State, jump: &CpJump) -> Result<State, IoRefusal> {
    match land_after(StateRef::Flat(parent), jump)? {
        (Normalised::Flat { state, .. }, _) => Ok(state),
        (Normalised::Spatial(_), _) => Err(internal("a 3D import lands no flat state")),
    }
}

/// The state a stored `cp-jump` lands after `parent`, flat or 3D, and the
/// re-base that brought a 3D parent's root to the table (plan D6, D5): after
/// a 3D state the root keeps its place and its plane becomes the table, the
/// side of it the op's `up` names facing the viewer when it lay off the
/// table (refused as `import_needs_up` without one). After a flat state,
/// `up` is not read and nothing is re-based. A flat landing is
/// [`Normalised::Flat`] with no re-base of its own: the jump's is the
/// second value.
pub fn land_after(
    parent: StateRef<'_>,
    jump: &CpJump,
) -> Result<(Normalised, Option<Pose>), IoRefusal> {
    let input = input_of_cp_json(&jump.cp_json)?;
    let stored: WitnessOrder =
        serde_json::from_str(&jump.order_json).map_err(|_| IoRefusal::StoredUnreadable {
            field: StoredField::OrderJson,
        })?;
    let target = match parent {
        // A held spot holds its paper where the parent has it
        // (`ImportTarget::Holding`). Only a step on the flat sheet a sequence
        // starts from stores one; a step put in before it later (Fold Insert)
        // leaves it after a state of its own, where it holds the same paper.
        StateRef::Flat(state) => match jump.held_at {
            Some(at) => ImportTarget::Holding {
                after: state,
                held: HeldPoint::Sheet(at),
            },
            None => ImportTarget::After(state),
        },
        StateRef::Spatial(state) => ImportTarget::AfterSpatial {
            state,
            up: jump.up.map(Into::into),
        },
    };
    // What the text lands is decided by the import alone, from its arranged
    // edges, as when the step was made; the op says which it stored, and a
    // text that lands the other is refused, never landed as it.
    let unreadable = || IoRefusal::StoredUnreadable {
        field: StoredField::CpJson,
    };
    match Imported::new(&input, target)? {
        Imported::Flat(_) if jump.spatial => Err(unreadable()),
        Imported::Spatial(_) if !jump.spatial => Err(unreadable()),
        Imported::Flat(mut pattern) => {
            // Seen from the side and turned as the Layer order dialog left
            // it, from the parent's view: turned over first, as a Turn over
            // step turns it, then turned; clockwise on screen is the view's
            // turn the other way.
            if jump.turned_over {
                pattern.turn_over_view();
            }
            if jump.turn_deg != 0.0 {
                pattern.rotate_view(-jump.turn_deg.to_radians());
            }
            let rebase = pattern.rebase();
            // Every pair is stored, so this is propagation, not a search.
            pattern
                .replay(&stored, &CompletionLimits::default())
                .map(|state| {
                    (
                        Normalised::Flat {
                            state,
                            rebase: None,
                        },
                        rebase,
                    )
                })
                .map_err(|broken| IoRefusal::OrderBroken { broken })
        }
        Imported::Spatial(pattern) => {
            // The Layer order dialog never turns a 3D import, nor turns it over.
            if jump.turn_deg != 0.0 || jump.turned_over {
                return Err(IoRefusal::StoredUnreadable {
                    field: StoredField::OrderJson,
                });
            }
            let rebase = pattern.rebase();
            pattern
                .replay(&stored)
                .map(|state| (Normalised::Spatial(state), rebase))
                .map_err(|broken| IoRefusal::OrderBroken { broken })
        }
    }
}

/// The order a state stores for its `cp-jump`: every pair, by witnesses.
pub fn order_json(state: &State) -> Result<String, IoRefusal> {
    let stored = oristudio_fold::WitnessOrder::of_state(state)
        .ok_or_else(|| internal("a face of the state has no witness"))?;
    serde_json::to_string(&stored).map_err(|error| internal(&error.to_string()))
}

/// The order a 3D state stores for its `cp-jump`: the side of every pair
/// lying in one plane and overlapping, by witnesses
/// ([`spatial_order_witnesses`]).
pub fn spatial_order_json(state: &SpatialState) -> Result<String, IoRefusal> {
    let stored = spatial_order_witnesses(state)
        .ok_or_else(|| internal("a face of the state has no witness"))?;
    serde_json::to_string(&stored).map_err(|error| internal(&error.to_string()))
}

fn internal(message: &str) -> IoRefusal {
    IoRefusal::Import(ImportRefusal::Internal {
        message: message.to_string(),
    })
}

impl From<IoRefusal> for Rejection {
    fn from(refusal: IoRefusal) -> Rejection {
        BridgeRefusal::Io(refusal).into()
    }
}
