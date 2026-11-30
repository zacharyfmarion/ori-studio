//! A valley or mountain op on a 3D parent at its landing
//! (`implementation-plans/fold-3d-folds.md`, "Tucks and the order chooser";
//! the engine's `SpatialPlacementSearch`, which `crate::order_selection`
//! runs on the fold [`super::placed_fold`] names).
//!
//! - **Outer** lands as every 3D fold does ([`super::fold`]).
//! - **Tucked** (`landing: against`) lands through the 3D fold's tuck on
//!   the plane its moving paper lands flat in (`fold_against`): the fold's
//!   plane at a full turn; for a fold that stands set to flat, the plane of
//!   the paper its hinge holds still. One target, the order chooser's pick
//!   or one picked by hand in that plane, completed as flat paper's tuck
//!   completes: one order lands; several are a choice, `choice_needed`
//!   (`completion`) until the step stores the order the chooser picked
//!   (`fold_against_stored`), which lands it again or is `choice_broken`.
//!   Short of a full turn, unless it lands flat that way, it is no fold
//!   (`tuck_needs_full_turn`), and one that carries paper off its plane is
//!   refused (`tuck_needs_flat_landing`), as on flat paper. A target the
//!   fold takes along is `tuck_target_moves`, and one its paper does not
//!   reach, or that no order fits, `tuck_infeasible` with the targets that
//!   take the tuck as fixes, flat paper's codes and fixes. Several targets
//!   are the compound tuck's, on flat paper only (`placed_parent`); a
//!   preview of the step reads its target as its apply does
//!   ([`tucked_target`]).
//! - **An axiom line**'s carried features must move with the fold landed,
//!   as on flat paper (`mover_stays`).
//!
//! A file and replay take this path as the tool does, so a pick lands as
//! offered.

use oristudio_fold::reversal::StateRef;
use oristudio_fold::spatial::{
    SpatialTuckOutcome, SpatialTuckRefused, fold_against, fold_against_stored,
};
use oristudio_fold::{FoldLanding, FoldParent, Letter, SpatialFolded, SpatialState};

use crate::compound::{NeededChoice, broken_choice, choice_needed};
use crate::resolve::{Rejection, axiom_of, finite_point};
use crate::wire::{BridgeError, BridgeRefusal, Choices, LineInput, PlainOp, Point};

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
    let spatial = super::placed_fold(parent, op, letter, choices.root.as_ref())?;
    let state = StateRef::Spatial(parent);
    let folded = match &op.along.landing {
        FoldLanding::Outer => super::fold(FoldParent::Spatial(parent), state, op, letter, &spatial)
            .map_err(Rejection::Refused)?,
        FoldLanding::Against { targets } => {
            let at = tucked_target(targets, letter)?;
            let none = || -> Rejection {
                BridgeError::Engine {
                    code: "internal",
                    message: "a tuck at one target answered none".to_string(),
                }
                .into()
            };
            let refused =
                |refused| Rejection::Refused(super::refusal_of(state, op, letter, refused));
            let landed = match choices.completion() {
                Some(stored) => match fold_against_stored(parent, &spatial, &[at], stored) {
                    Ok(landed) => landed,
                    Err(SpatialTuckRefused::Refused(refusal)) => return Err(refused(refusal)),
                    Err(SpatialTuckRefused::Broken(broken)) => {
                        return Err(Rejection::Refused(broken_choice(broken)));
                    }
                },
                None => match fold_against(parent, &spatial, &[at]) {
                    Ok(Some(SpatialTuckOutcome::ChooseOrder(_))) => {
                        return Err(Rejection::Refused(choice_needed(NeededChoice::Completion)));
                    }
                    Ok(outcome) => outcome.and_then(SpatialTuckOutcome::landed),
                    Err(refusal) => return Err(refused(refusal)),
                },
            };
            landed.ok_or_else(none)?
        }
    };
    // What an axiom carries must still move (`oristudio_fold::anchored`).
    if let LineInput::Axiom { axiom, inputs } = &op.along.line {
        let axiom = axiom_of(*axiom, inputs)?;
        parent
            .check_plane_axiom_movers(
                spatial.on,
                &axiom,
                &spatial.line,
                spatial.side,
                &folded.report.fold.analysis.moving,
            )
            .map_err(super::queries::plane_line_rejection)?;
    }
    Ok(folded)
}

/// The one target of a tucked landing (`landing: against`, its `targets`)
/// of a valley (`letter` valley) or mountain on a 3D parent, which its
/// apply and its preview both read (see the module docs): none, or more
/// than flat paper takes, is the caller's mistake (`invalid_input`), as is
/// a target that is not a finite point; more than one target is the
/// compound tuck's, on flat paper only (`placed_parent`). A stored
/// completion is the order the step's tuck was chosen in, which its apply
/// replays.
pub(crate) fn tucked_target(targets: &[Point], letter: Letter) -> Result<Point, Rejection> {
    if targets.is_empty() || targets.len() > MAX_TARGETS {
        return Err(BridgeError::InvalidInput(format!(
            "an inserted landing needs 1–{MAX_TARGETS} targets"
        ))
        .into());
    }
    for &target in targets {
        finite_point("landing.targets", target)?;
    }
    match targets {
        [at] => Ok(*at),
        _ => Err(BridgeRefusal::PlacedParent { op: kind(letter) }.into()),
    }
}

fn kind(letter: Letter) -> &'static str {
    match letter {
        Letter::Valley => "valley",
        Letter::Mountain => "mountain",
    }
}
