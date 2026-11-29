//! What a fold that stands stores, held against the flap it turns
//! (`implementation-plans/fold-3d-folds.md`, "Bridge, wire, fingerprints",
//! As built (#676)).
//!
//! A fold that stands (a valley or mountain along a crease, with an angle)
//! turns the flap at `on`, whatever its `moving` and `seed` say: the engine
//! resolves it to a turn of that flap (`FoldParent::crease_fold`). The
//! document still stores `moving` beside it, as every fold along a line
//! does. A `moving` on paper that fold does not turn would be read one way
//! here and another anywhere that trusts `moving`, so the op is the caller's
//! mistake (`invalid_input`): `moving` must lie inside a face of the flap at
//! `on` (`FoldParent::crease_flap`). With no `moving`, nothing is checked.

use oristudio_fold::FoldParent;

use crate::resolve::{Rejection, finite_point};
use crate::wire::{BridgeError, PlainOp, Point};

/// Whether the stored `moving` of the fold that stands `op`, along the
/// crease through `at` and turning the flap at `on` on `parent`, lies in
/// that flap (see the module docs). The fold has been resolved already, so
/// its crease and its reference face locate.
pub(super) fn check_moving(
    parent: FoldParent<'_>,
    op: &PlainOp,
    on: Point,
    at: Point,
) -> Result<(), Rejection> {
    let Some(moving) = op.along.motion.moving else {
        return Ok(());
    };
    finite_point("moving", moving)?;
    let flap = parent
        .crease_flap(on, at)
        .map_err(|refused| Rejection::Refused(refused.into()))?;
    let face = match parent {
        FoldParent::Flat(state) => state.face_at(moving),
        FoldParent::Spatial(state) => state.face_at(moving),
    };
    if face.is_some_and(|face| flap.faces.binary_search(&face).is_ok()) {
        return Ok(());
    }
    Err(BridgeError::InvalidInput(format!(
        "`moving` {moving:?} is not on the flap at `on` {on:?}, which a fold along a crease with \
         an angle turns: give a point inside that flap, or leave `moving` out"
    ))
    .into())
}
