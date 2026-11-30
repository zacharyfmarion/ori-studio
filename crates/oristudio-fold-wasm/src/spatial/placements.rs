//! A valley or mountain op on a 3D parent at its landing
//! (`implementation-plans/fold-3d-folds.md`, "Tucks and the order chooser";
//! the engine's `SpatialPlacementSearch`, which `crate::order_selection`
//! runs on the fold [`super::placed_fold`] names).
//!
//! - **Outer** lands as every 3D fold does ([`super::fold`]).
//! - **Tucked** (`landing: against`) lands only as the order chooser offers
//!   it, through the same tuck (`fold_against`): one target, against a face
//!   of the plane its moving paper lands flat in (the fold's plane at a full
//!   turn; for a fold that stands set to flat, the plane of the paper its
//!   hinge holds still), every mover landing in that plane, with no
//!   completion (the tuck there places its paper in closed form). Short of
//!   a full turn, unless it lands flat that way, it is no fold
//!   (`tuck_needs_full_turn`), and one that carries paper off its plane is
//!   refused (`tuck_needs_flat_landing`), as on flat paper. Any other tuck
//!   target, picked by hand, needs the plane view's picks (Phase 2) and is
//!   refused as `placed_parent`.
//!
//! A file and replay take this path as the tool does, so a pick lands as
//! offered.

use oristudio_fold::reversal::StateRef;
use oristudio_fold::spatial::fold_against;
use oristudio_fold::{FoldLanding, FoldParent, Letter, SpatialFolded, SpatialState};

use crate::resolve::{Rejection, finite_point};
use crate::wire::{BridgeError, BridgeRefusal, Choices, PlainOp};

/// The most targets an inserted landing names, as on flat paper.
const MAX_TARGETS: usize = 65;

/// The valley (`letter` valley) or mountain op `op` on the 3D `parent`,
/// landed at its landing (see the module docs). Its choices were checked
/// before.
pub(crate) fn land_placed(
    parent: &SpatialState,
    op: &PlainOp,
    letter: Letter,
    choices: &Choices,
) -> Result<SpatialFolded, Rejection> {
    let spatial = super::placed_fold(parent, op, letter)?;
    let state = StateRef::Spatial(parent);
    let FoldLanding::Against { targets } = &op.along.landing else {
        return super::fold(FoldParent::Spatial(parent), state, op, letter, &spatial)
            .map_err(Rejection::Refused);
    };
    if targets.is_empty() || targets.len() > MAX_TARGETS {
        return Err(BridgeError::InvalidInput(format!(
            "an inserted landing needs 1–{MAX_TARGETS} targets"
        ))
        .into());
    }
    for &target in targets {
        finite_point("landing.targets", target)?;
    }
    let not_offered = || Rejection::from(BridgeRefusal::PlacedParent { op: kind(letter) });
    // The chooser offers no completion on a 3D parent.
    if choices.completion().is_some() {
        return Err(not_offered());
    }
    match fold_against(parent, &spatial, targets) {
        Ok(Some(folded)) => Ok(folded),
        Ok(None) => Err(not_offered()),
        Err(refused) => Err(Rejection::Refused(super::refusal_of(
            state, op, letter, refused,
        ))),
    }
}

fn kind(letter: Letter) -> &'static str {
    match letter {
        Letter::Valley => "valley",
        Letter::Mountain => "mountain",
    }
}
