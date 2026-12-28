//! Collapse (`implementation-plans/fold-collapse-existing-creases.md`,
//! `implementation-plans/fold-collapse-new-creases.md`): the held state
//! collapsed along creases it has and new ones drawn on it, as the
//! `collapse` op stores it — `{ kind: 'collapse', creases, newCreases?,
//! newMarks?, heldAt?, orderJson }`, the stretches it changes and the lines
//! it adds by their sheet ends, the sheet point whose paper holds still, and
//! the order chosen, by witnesses ([`oristudio_fold::collapse`]). A list with
//! nothing in it is not written, so a step that adds no line is spelled as
//! it was before new lines; nor is a point no step from before Hold still
//! stored (`implementation-plans/fold-collapse-hold-still.md`), whose parent's
//! root continues, as it always did.
//!
//! - **Opening** ([`crate::io::Imports::open_collapse`]) derives the pattern
//!   from the state and completes its order, held under an import's handle,
//!   so its ‹ n of m › is an import's. An order of it is the op a step
//!   stores ([`crate::io::Imports::collapse_op`]); the tool previews and
//!   commits that op as any step's.
//! - **Landing** ([`land`]) derives the pattern from the parent again,
//!   holds the stored point's paper still, and replays the stored order:
//!   what `Bridge::apply` does with every stored one. A parent whose creases
//!   no longer include a stretch, whose letters no longer fold flat, or that
//!   now has a line along a new one, refuses (`collapse_*`, `import_*`), and
//!   the replay marks the step broken.
//!
//! **A crease folded short of flat** (an entry's `angle`,
//! `implementation-plans/fold-collapse-fold-angles.md`) lands the Collapse
//! in 3D, as Import CP lands a pattern with angles. Opened, it is held with
//! its one order, ‹ 1 of 1 ›: one that keeps the parent's layers, else the
//! first the 3D gate accepts of the orders the same Collapse has folded
//! flat, else the first Edit's search finds
//! ([`crate::io::Imports::open_collapse`]). Its stored order is the 3D one,
//! every pair the state orders as a FOLD triple
//! (`oristudio_fold::spatial_order_witnesses`), read back with no search.
//!
//! The step is held as a view change is, beside its parent
//! (`resolve::Resolved::View`, `resolve::Resolved::SpatialView` in 3D): its
//! summary is the diff from the parent — the creases it folded, unfolded,
//! reversed and added, and the marks it added — and it has no picture.

use oristudio_fold::complete::CompletionLimits;
use oristudio_fold::{CollapseHold, CollapseLanded, Collapsing, State, WitnessOrder};

use super::wire::{Collapse, IoRefusal, StoredField};

/// The state a stored `collapse` lands after `parent`, flat or in 3D.
pub fn land(parent: &State, op: &Collapse) -> Result<CollapseLanded, IoRefusal> {
    let stored: WitnessOrder =
        serde_json::from_str(&op.order_json).map_err(|_| IoRefusal::StoredUnreadable {
            field: StoredField::OrderJson,
        })?;
    let collapsing = Collapsing::holding(parent, &op.named(), CollapseHold::stored(op.held_at))?;
    // Every pair is stored, so this is propagation, not a search.
    collapsing
        .replay(&stored, &CompletionLimits::default())
        .map_err(|broken| IoRefusal::OrderBroken { broken })
}
