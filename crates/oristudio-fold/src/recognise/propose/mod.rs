//! Which folds could have moved paper as it moved, the likeliest first. Each
//! is only a guess, for the search to fold and compare.
//!
//! Flat paper folded once moves in few ways: over one line; over two lines
//! close together, with the paper beyond carried along; or about a point.
//! How many motions of which kind the paper makes says which.

mod fan;
mod mirror;
mod petal;
mod pleat;

pub(super) use mirror::Mirror;

use super::fold::Fold;
use super::moving::{MotionKind, Moving};

/// The one fold that all the paper that moves could be.
pub(super) fn one_fold(moving: &Moving<'_>) -> Vec<Fold> {
    let mut flips = Vec::new();
    let mut turns = Vec::new();
    for (number, motion) in moving.motions.iter().enumerate().skip(1) {
        match MotionKind::of(motion) {
            MotionKind::Flip => flips.push(number),
            MotionKind::Turn => turns.push(number),
            MotionKind::Still | MotionKind::Glide => return Vec::new(),
        }
    }
    match (flips.as_slice(), turns.as_slice()) {
        (&[flip], []) => Mirror::read(moving, flip).map_or_else(Vec::new, |mirror| {
            [mirror.plain(), mirror.reversed(), mirror.sunk()].concat()
        }),
        (&[strip], &[tip]) => pleat::crimped(moving, strip, tip),
        (&[a, b], &[turn]) => fan::about_a_point(moving, [a, b], turn),
        (&[a, b, c], &[p, q]) => [
            petal::lifted(moving, [p, q], [a, b, c]),
            fan::about_two_points(moving, [p, q]),
        ]
        .concat(),
        _ => Vec::new(),
    }
}
