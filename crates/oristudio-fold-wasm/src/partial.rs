//! Precreases that are not a fold and a fold back of a carried seed: a
//! partial precrease, with an `extent` (a segment, or a pinch), which
//! creases only that stretch of its line and lands crease marks
//! (`oristudio_fold::crease_marks`); and a precrease through chosen layers
//! (`layers: 'chosen'`, `oristudio_fold::State::precrease_chosen`), whole or
//! partial, which creases only the layers its seed names and those the line
//! joins to them. `apply`, `analyse` and `action` each ask [`special`] of
//! such an op before anything else, so all three see one answer: `analyse`
//! its report's analysis (the extent's refusals among them, which a whole
//! precrease's analysis has no word for), `action` its picture along the
//! extent and through the layers it creases, `apply` the state it lands,
//! held as any fold's.
//!
//! The line, its side and the seed resolve as the whole precrease's do
//! (`resolve`); the extent's sheet points by one rule
//! (`resolve::precrease_extent`), projected onto the located line by the
//! engine.

use oristudio_fold::{AnchoredRefused, DepthChoice, Extent, Folded, LayerGroup, State};

use crate::bridge::settle;
use crate::resolve::{Resolved, precrease_extent, resolve};
use crate::wire::{BridgeError, Choices, Op, Point, Refusal};

/// How a precrease that is no carried fold and fold back creases.
#[derive(Debug, Clone, PartialEq)]
pub struct Special {
    /// The stretch of its line; [`Extent::Whole`] for all of it.
    pub extent: Extent,
    /// Through the layers its seed chooses only.
    pub chosen: bool,
}

/// What `op` creases when it is a partial precrease or one through chosen
/// layers; none for any other op, or a whole precrease of its carried seed.
/// A malformed extent is the caller's mistake.
pub fn special(op: &Op) -> Result<Option<Special>, BridgeError> {
    let Op::Precrease(precrease) = op else {
        return Ok(None);
    };
    let extent = precrease_extent(op)?;
    let chosen = precrease.chosen();
    Ok((chosen || !extent.is_whole()).then_some(Special { extent, chosen }))
}

/// The precrease `op` names on `parent`, landed but not held: its marks or
/// its creases, its report and its extent; or a refusal, which a stored
/// step's replay reads as broken.
pub fn mark(
    parent: &State,
    op: &Op,
    choices: &Choices,
    special: &Special,
) -> Result<Result<Folded, Refusal>, BridgeError> {
    let Special { extent, chosen } = special;
    Ok(match settle(resolve(parent, op, choices))? {
        Ok(Resolved::Anchored { fold, .. }) => {
            let landed = if *chosen {
                parent.precrease_anchored_chosen(&fold, extent)
            } else {
                parent.precrease_anchored_extent(&fold, extent)
            };
            landed.map_err(|refused| match refused {
                AnchoredRefused::Line(line) => Refusal::from(line),
                // Neither turns paper it could land a sliver of, so neither
                // has a remedy to offer.
                AnchoredRefused::Fold { refused, .. } => Refusal::from(refused),
            })
        }
        Ok(Resolved::Plain { fold, .. }) => if *chosen {
            parent.precrease_chosen(&fold, extent)
        } else {
            parent.precrease_extent(&fold, extent)
        }
        .map_err(Refusal::from),
        Ok(_) => return Err(no_line(op)),
        Err(refusal) => Err(refusal),
    })
}

/// The distinct sets a chosen precrease's depth seed at `at` creases
/// (`oristudio_fold::State::chosen_depth_choices`); none for an op that is
/// no precrease through chosen layers, which the caller asks of the fold.
pub fn chosen_depth_choices(
    parent: &State,
    op: &Op,
    choices: &Choices,
    at: Point,
) -> Result<Option<Result<Vec<DepthChoice>, Refusal>>, BridgeError> {
    let Some(Special {
        extent,
        chosen: true,
    }) = special(op)?
    else {
        return Ok(None);
    };
    let resolved = match settle(resolve(parent, op, choices))? {
        Ok(resolved) => resolved,
        Err(refusal) => return Ok(Some(Err(refusal))),
    };
    let plain = resolved.plain(parent).ok_or_else(|| no_line(op))?;
    Ok(Some(plain.map_err(Refusal::from).and_then(|fold| {
        parent
            .chosen_depth_choices(&fold, &extent, at)
            .map_err(Refusal::from)
    })))
}

/// The groups of layers a precrease through chosen layers along `op`'s line
/// (and within its extent) can only crease together
/// (`oristudio_fold::State::chosen_layer_groups`): what each pick of its
/// Layers section creases. Asked of any precrease, carried or chosen; its
/// seed is not read.
pub fn chosen_layer_groups(
    parent: &State,
    op: &Op,
    choices: &Choices,
) -> Result<Result<Vec<LayerGroup>, Refusal>, BridgeError> {
    if !matches!(op, Op::Precrease(_)) {
        return Err(BridgeError::InvalidInput(format!(
            "layer groups are a precrease's, not a {} step's",
            op.kind()
        )));
    }
    let extent = precrease_extent(op)?;
    let resolved = match settle(resolve(parent, op, choices))? {
        Ok(resolved) => resolved,
        Err(refusal) => return Ok(Err(refusal)),
    };
    let plain = resolved.plain(parent).ok_or_else(|| no_line(op))?;
    Ok(plain.map_err(Refusal::from).and_then(|fold| {
        parent
            .chosen_layer_groups(&fold, &extent)
            .map_err(Refusal::from)
    }))
}

fn no_line(op: &Op) -> BridgeError {
    BridgeError::InvalidInput(format!("a {} step has no line to crease along", op.kind()))
}
