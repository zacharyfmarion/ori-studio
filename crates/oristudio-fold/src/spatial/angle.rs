//! Fold angles in Edit's integer unit (plan, "State model": `open`).
//!
//! A crease's angle is held in Edit's unit, 1e-7° (`FoldMagnitude`,
//! `oristudio-cp/src/geometry/line_segment.rs`): 180° is 1.8e9, which fits a
//! `u32`, so every hinge update is integer arithmetic. Only the magnitude is
//! stored; the sign is the crease's letter, as in Edit and FOLD: valley
//! positive, mountain negative.
//!
//! | Crease | Signed angle |
//! |---|---|
//! | `Folded(l)`, not in `open` | ±180° |
//! | `Folded(l)`, open at `m` | ±`m` |
//! | `Flat(l)` | 0 (it keeps its letter) |
//! | `Border` | none |

use std::collections::BTreeMap;

use oristudio_cp::geometry::FoldMagnitude;

use crate::pattern::{Crease, CreaseKind, EdgeId, Letter};

/// The magnitude of a folded crease that is not folded flat: strictly
/// between 0 and 180°, in Edit's 1e-7° unit. A crease at 0 is `Flat` and one
/// at 180° is `Folded` with no open angle, so neither has a `FoldAngle`.
#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Hash)]
pub struct FoldAngle(u32);

impl FoldAngle {
    /// Units per degree: Edit's, a format commitment there.
    pub const UNITS_PER_DEGREE: u32 = FoldMagnitude::UNITS_PER_DEGREE;
    /// A full fold, 180°, in units: the bound no open angle reaches.
    pub const FULL_UNITS: u32 = 180 * Self::UNITS_PER_DEGREE;

    /// The angle of `units` (1e-7°); none unless `0 < units < 180°`.
    pub const fn from_units(units: u32) -> Option<FoldAngle> {
        if units == 0 || units >= Self::FULL_UNITS {
            None
        } else {
            Some(FoldAngle(units))
        }
    }

    /// The angle of `degrees`, rounded to the unit as Edit rounds it; none
    /// unless it rounds to strictly between 0 and 180°.
    pub fn from_degrees(degrees: f64) -> Option<FoldAngle> {
        let magnitude = FoldMagnitude::from_degrees(degrees)?;
        FoldAngle::from_units(FoldMagnitude::to_transport(Some(magnitude)))
    }

    pub const fn units(self) -> u32 {
        self.0
    }

    pub fn degrees(self) -> f64 {
        f64::from(self.0) / f64::from(Self::UNITS_PER_DEGREE)
    }

    /// Edit's magnitude of the same angle. Always some: every `FoldAngle` is
    /// within Edit's range.
    pub fn magnitude(self) -> Option<FoldMagnitude> {
        FoldMagnitude::from_transport(self.0)
    }
}

/// +1 for a valley, −1 for a mountain: the sign of a crease's angle.
pub fn sign_of(letter: Letter) -> i64 {
    match letter {
        Letter::Valley => 1,
        Letter::Mountain => -1,
    }
}

/// The crease's signed angle in units (see the module docs); none for a
/// border.
pub fn signed_units(crease: &Crease, open: &BTreeMap<EdgeId, FoldAngle>) -> Option<i64> {
    match crease.kind {
        CreaseKind::Border => None,
        CreaseKind::Flat(_) => Some(0),
        CreaseKind::Folded(letter) => {
            let magnitude = open
                .get(&crease.id)
                .map_or(FoldAngle::FULL_UNITS, |angle| angle.units());
            Some(sign_of(letter) * i64::from(magnitude))
        }
    }
}

/// Signed units as degrees.
pub fn degrees_of(units: i64) -> f64 {
    units as f64 / f64::from(FoldAngle::UNITS_PER_DEGREE)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::pattern::VertexId;

    #[test]
    fn an_open_angle_is_strictly_between_flat_and_folded() {
        assert_eq!(FoldAngle::FULL_UNITS, 1_800_000_000);
        assert_eq!(FoldAngle::from_units(0), None);
        assert_eq!(FoldAngle::from_units(FoldAngle::FULL_UNITS), None);
        assert_eq!(FoldAngle::from_units(u32::MAX), None);
        assert_eq!(
            FoldAngle::from_units(1).map(FoldAngle::units),
            Some(1),
            "the smallest open angle"
        );
        let right = FoldAngle::from_degrees(90.0);
        assert_eq!(right.map(FoldAngle::units), Some(900_000_000));
        assert_eq!(right.map(FoldAngle::degrees), Some(90.0));
        assert_eq!(FoldAngle::from_degrees(0.0), None);
        assert_eq!(FoldAngle::from_degrees(180.0), None);
        assert_eq!(FoldAngle::from_degrees(-1.0), None);
        assert_eq!(FoldAngle::from_degrees(f64::NAN), None);
        // Rounded as Edit rounds: 1e-8° is no angle at all.
        assert_eq!(FoldAngle::from_degrees(1e-8), None);
    }

    #[test]
    fn edits_magnitude_is_the_same_number() {
        for units in [1, 450_000_000, 1_799_999_999] {
            let angle = FoldAngle::from_units(units).unwrap_or_else(|| unreachable!());
            let magnitude = angle.magnitude().unwrap_or_else(|| unreachable!());
            assert_eq!(FoldMagnitude::to_transport(Some(magnitude)), units);
            assert!(!magnitude.is_full());
        }
    }

    #[test]
    fn signed_angles_follow_the_letter() {
        let crease = |kind| Crease {
            id: EdgeId(3),
            vertices: [VertexId(0), VertexId(1)],
            kind,
            made_at: 1,
        };
        let mut open = BTreeMap::new();
        let valley = crease(CreaseKind::Folded(Letter::Valley));
        let mountain = crease(CreaseKind::Folded(Letter::Mountain));
        assert_eq!(signed_units(&valley, &open), Some(1_800_000_000));
        assert_eq!(signed_units(&mountain, &open), Some(-1_800_000_000));
        open.insert(
            EdgeId(3),
            FoldAngle::from_degrees(45.0).unwrap_or_else(|| unreachable!()),
        );
        assert_eq!(signed_units(&valley, &open), Some(450_000_000));
        assert_eq!(signed_units(&mountain, &open), Some(-450_000_000));
        assert_eq!(
            signed_units(&crease(CreaseKind::Flat(Letter::Mountain)), &open),
            Some(0)
        );
        assert_eq!(signed_units(&crease(CreaseKind::Border), &open), None);
        assert_eq!(degrees_of(-450_000_000), -45.0);
    }
}
