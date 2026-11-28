//! Fold angles in Edit's integer unit (spike only): 1e-7°, so 180° is
//! 1.8e9 and every hinge update is integer arithmetic
//! (`oristudio-cp/src/geometry/line_segment.rs:61-68`).
//!
//! The sign is Edit's and FOLD's: valley positive, mountain negative. A
//! crease's signed angle is its letter's sign times its magnitude: 180° for a
//! folded crease with no open angle, the stored magnitude for an open one, 0
//! for a flat one (which keeps its letter, as `CreaseKind::Flat` does).

use std::collections::BTreeMap;

use oristudio_cp::geometry::FoldMagnitude;

use crate::pattern::{Crease, CreaseKind, EdgeId, Letter};

/// Units per degree.
pub const UNITS_PER_DEGREE: i64 = FoldMagnitude::UNITS_PER_DEGREE as i64;
/// A full fold, 180°.
pub const FULL: i64 = 180 * UNITS_PER_DEGREE;
/// A right angle.
pub const QUARTER: i64 = 90 * UNITS_PER_DEGREE;

/// Edit's flat snap, in units: a magnitude this close to 180° is a full fold
/// in Edit's gate (`Fold3dTolerances::DEFAULT.flat_snap_degrees`), so it is
/// one here too (plan D12).
pub fn flat_snap_units() -> i64 {
    let degrees = oristudio_cp::folding3d::Fold3dTolerances::DEFAULT.flat_snap_degrees;
    (degrees * UNITS_PER_DEGREE as f64).floor() as i64
}

pub fn units(degrees: f64) -> i64 {
    (degrees * UNITS_PER_DEGREE as f64).round() as i64
}

pub fn degrees(units: i64) -> f64 {
    units as f64 / UNITS_PER_DEGREE as f64
}

pub fn sign_of(letter: Letter) -> i64 {
    match letter {
        Letter::Valley => 1,
        Letter::Mountain => -1,
    }
}

pub fn letter_of(sign: i64) -> Letter {
    if sign < 0 {
        Letter::Mountain
    } else {
        Letter::Valley
    }
}

/// The crease's signed angle in units; none for a border.
pub fn signed(crease: &Crease, open: &BTreeMap<EdgeId, u32>) -> Option<i64> {
    match crease.kind {
        CreaseKind::Border => None,
        CreaseKind::Flat(_) => Some(0),
        CreaseKind::Folded(letter) => {
            let magnitude = open.get(&crease.id).map_or(FULL, |&m| i64::from(m));
            Some(sign_of(letter) * magnitude)
        }
    }
}

/// Cosine and sine of an angle in units, exact at multiples of 90°.
pub fn cos_sin(units: i64) -> (f64, f64) {
    let turn = 4 * QUARTER;
    let u = units.rem_euclid(turn);
    if u % QUARTER == 0 {
        return match u / QUARTER {
            0 => (1.0, 0.0),
            1 => (0.0, 1.0),
            2 => (-1.0, 0.0),
            _ => (0.0, -1.0),
        };
    }
    let radians = (u as f64 / UNITS_PER_DEGREE as f64).to_radians();
    let (s, c) = radians.sin_cos();
    (c, s)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn quarter_turns_are_exact() {
        assert_eq!(cos_sin(FULL), (-1.0, 0.0));
        assert_eq!(cos_sin(-FULL), (-1.0, 0.0));
        assert_eq!(cos_sin(QUARTER), (0.0, 1.0));
        assert_eq!(cos_sin(-QUARTER), (0.0, -1.0));
        let (c, s) = cos_sin(units(30.0));
        assert!((c - 3f64.sqrt() / 2.0).abs() < 1e-15 && (s - 0.5).abs() < 1e-15);
        assert_eq!(FULL, 1_800_000_000);
        assert!(flat_snap_units() >= 0);
    }
}
