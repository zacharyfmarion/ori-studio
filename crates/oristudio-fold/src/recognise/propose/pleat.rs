//! A strip turned over and the paper beyond it carried along: a crimp.

use super::super::fold::Fold;
use super::super::moving::{Moving, STILL};
use crate::compound::crimp::CrimpFold;
use crate::compound::reverse::{ReverseChoices, ReverseKind};
use crate::fold::Seed;
use crate::refusal::Side;

/// What a strip that makes `strip` and a tip that makes `tip` could be.
pub(super) fn crimped(moving: &Moving<'_>, strip: usize, tip: usize) -> Vec<Fold> {
    let line = |a: usize, b: usize| moving.line(moving.between(a, b).first()?);
    let (Some(first), Some(second)) = (line(strip, STILL), line(strip, tip)) else {
        return Vec::new();
    };
    let tips = moving.making(tip);
    let side = moving
        .largest(&tips)
        .and_then(|k| Side::of_point(&first, moving.middle(k)));
    let Some(side) = side else {
        return Vec::new();
    };
    // Each flap of it by its tip: the strip alone does not say how far out
    // the flap goes.
    let flaps = moving.parts(&moving.moved(), |_| true);
    let at = flaps
        .iter()
        .filter_map(|flap| {
            let beyond = flap.iter().find(|&&k| moving.motion_of(k) == tip);
            Some(moving.panel(*beyond.or(flap.first())?).middle)
        })
        .collect();
    let anchor = Seed::Flaps { at };
    [ReverseKind::Inside, ReverseKind::Outside]
        .map(|kind| Fold::Crimp {
            op: CrimpFold {
                first,
                second,
                side,
                anchor: anchor.clone(),
                kind,
            },
            choices: ReverseChoices::default(),
        })
        .to_vec()
}
