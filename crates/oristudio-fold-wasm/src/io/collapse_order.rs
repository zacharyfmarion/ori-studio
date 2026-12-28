//! Edit layer order… for a Collapse
//! (`implementation-plans/fold-order-constraints.md`): the Layer order
//! dialog opened on a held Collapse's paper, so a Collapse with more orders
//! than anyone would page through is chosen by constraints, and its Apply
//! taken back as that Collapse's op.
//!
//! - **The opening** is Adjust order's ([`super::reorder`]) of the state
//!   the order on screen lands ([`Imports::collapse_state`]): the dialog
//!   analyses the paper collapsed, that order drawn over its faces. Import
//!   CP's opening ([`Imports::layer_opening`]) cannot serve: a Collapse keeps
//!   its parent's flat creases, which Edit folds into other faces than the
//!   pattern's, where Adjust order's match reads them many to one. Nothing
//!   is held: a Collapse chooses its whole order, so the dialog offers every
//!   order of the paper. The ‹ n of m › may list fewer: only those that
//!   leave the parent's layers as they are, or those its search reached.
//! - **The pick** decides the order from Apply's relations over the same
//!   paper, as Adjust order's does, checking the digest the dialog
//!   analysed, and answers the op that lands it, built as the ‹ n of m ›
//!   builds the order on screen's ([`Imports::collapse_op`]): its stretches,
//!   lines and held point, and the order by witnesses. Nothing lands: the
//!   tool commits it as it commits the order on screen, so the step is
//!   exactly what its replays land.

use super::imports::Imports;
use super::jump;
use super::reorder;
use super::wire::{Collapse, IoCallError, IoRefusal, LayerOpening};
use crate::wire::Outcome;

/// What the Layer order dialog opens on for the order `choice` picks of the
/// held flat Collapse `import`: the fold it analyses, that order drawn over
/// its faces, and how Fold shows the paper. Refused as
/// `import_layer_unavailable` when the dialog cannot work on it, and as
/// that order's landing is when it lands nothing.
pub fn opening(
    imports: &Imports,
    import: u32,
    choice: &[usize],
) -> Result<Outcome<LayerOpening>, IoCallError> {
    Ok(match imports.collapse_state(import, choice)? {
        Ok(state) => reorder::opening(&state),
        Err(refusal) => Outcome::Refused(refusal.into()),
    })
}

/// The op that lands the order the dialog's Apply chose for the held flat
/// Collapse `import`, opened on the order `choice` picks: `relations`, flat
/// `[upper, lower, …]` over the faces of the opening whose source has
/// `digest`, in Oriedita's convention. With the letters they must decide
/// every pair. Nothing lands.
pub fn pick(
    imports: &Imports,
    import: u32,
    choice: &[usize],
    digest: &str,
    relations: &[u32],
) -> Result<Outcome<Collapse>, IoCallError> {
    let pairs = reorder::relation_pairs(relations)?;
    let state = match imports.collapse_state(import, choice)? {
        Ok(state) => state,
        Err(refusal) => return Ok(Outcome::Refused(refusal.into())),
    };
    let m = match reorder::matched(&state) {
        Ok(m) => m,
        Err(reason) => {
            return Ok(Outcome::Refused(
                IoRefusal::LayerUnavailable { reason }.into(),
            ));
        }
    };
    reorder::check_digest(&m, digest)?;
    Ok(
        match reorder::decided(&m, &pairs)?.and_then(|state| jump::order_json(&state)) {
            Ok(order_json) => Outcome::Ok(imports.collapse_op_of(import, order_json)?),
            Err(refusal) => Outcome::Refused(refusal.into()),
        },
    )
}
