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
//!
//! A 3D fold is stored by the turn of its moving paper ([`Turn`], D3), in the
//! same unit: every hinge it moves goes from `ρ` to `ρ + s·θ` exactly.

use std::collections::BTreeMap;

use oristudio_cp::folding3d::Fold3dTolerances;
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

    /// Whether Edit's gate reads a magnitude of `units` as a full fold: its
    /// flat snap (`Fold3dTolerances::flat_snap_degrees`, 1e-6°), by the test
    /// Edit's admission makes (`folding3d/admit.rs`, `snap_to_flat`). So a
    /// hinge a 3D fold turns there is folded flat, and Fold and Edit never
    /// disagree about what is flat (D12).
    pub fn snaps_to_full(units: u32) -> bool {
        FoldMagnitude::from_transport(units).is_some_and(|magnitude| {
            magnitude.is_full()
                || (180.0 - magnitude.degrees()).abs()
                    <= Fold3dTolerances::DEFAULT.flat_snap_degrees
        })
    }
}

/// How far a 3D fold turns its moving paper (D3, "Store the turn"), in Edit's
/// 1e-7° unit: strictly between 0° and 360°.
///
/// A fresh fold turns by at most 180°; a crease already standing at `ρ` can
/// turn by up to `180° − ρ` one way and `180° + ρ` the other, which is why a
/// turn can pass 180°. Whether each hinge it moves stays within ±180° is the
/// fold's to check (`folds_past_flat`).
#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Hash)]
pub struct Turn(u32);

impl Turn {
    /// The full fold: 180°.
    pub const FULL: Turn = Turn(FoldAngle::FULL_UNITS);
    /// A whole turn, 360°, in units: the bound no turn reaches.
    pub const WHOLE_UNITS: u32 = 2 * FoldAngle::FULL_UNITS;

    /// The turn of `units` (1e-7°); none unless `0 < units < 360°`.
    pub const fn from_units(units: u32) -> Option<Turn> {
        if units == 0 || units >= Self::WHOLE_UNITS {
            None
        } else {
            Some(Turn(units))
        }
    }

    /// The turn of `degrees`, rounded to the unit; none unless it rounds to
    /// strictly between 0° and 360°.
    pub fn from_degrees(degrees: f64) -> Option<Turn> {
        let units = (degrees * f64::from(FoldAngle::UNITS_PER_DEGREE)).round();
        if !(units > 0.0 && units < f64::from(Self::WHOLE_UNITS)) {
            return None;
        }
        Turn::from_units(units as u32)
    }

    /// The turn in units of 1e-7°.
    pub const fn units(self) -> u32 {
        self.0
    }

    /// The turn in degrees.
    pub fn degrees(self) -> f64 {
        f64::from(self.0) / f64::from(FoldAngle::UNITS_PER_DEGREE)
    }

    /// Whether it is the full fold, 180°.
    pub fn is_full(self) -> bool {
        self == Turn::FULL
    }
}

/// The cosine and sine of an angle in units, exact at every multiple of 90°,
/// so that a full fold of paper on the table lands exactly on the table.
pub(crate) fn cos_sin(units: i64) -> (f64, f64) {
    let quarter = i64::from(FoldAngle::FULL_UNITS / 2);
    let u = units.rem_euclid(4 * quarter);
    if u % quarter == 0 {
        return match u / quarter {
            0 => (1.0, 0.0),
            1 => (0.0, 1.0),
            2 => (-1.0, 0.0),
            _ => (0.0, -1.0),
        };
    }
    let (s, c) = degrees_of(u).to_radians().sin_cos();
    (c, s)
}

/// The letter of a non-zero signed angle: valley positive.
pub(crate) fn letter_of(units: i64) -> Letter {
    if units < 0 {
        Letter::Mountain
    } else {
        Letter::Valley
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
    fn a_turn_is_strictly_between_none_and_a_whole_turn() {
        assert_eq!(Turn::FULL.units(), 1_800_000_000);
        assert!(Turn::FULL.is_full());
        assert_eq!(Turn::from_units(0), None);
        assert_eq!(Turn::from_units(Turn::WHOLE_UNITS), None);
        assert_eq!(
            Turn::from_units(Turn::WHOLE_UNITS - 1).map(Turn::units),
            Some(3_599_999_999),
            "a standing crease swung through flat turns past 180°"
        );
        assert_eq!(Turn::from_degrees(90.0).map(Turn::units), Some(900_000_000));
        assert_eq!(Turn::from_degrees(270.0).map(Turn::degrees), Some(270.0));
        assert_eq!(Turn::from_degrees(180.0), Some(Turn::FULL));
        for bad in [0.0, 360.0, -5.0, 4e-8, f64::NAN, f64::INFINITY] {
            assert_eq!(Turn::from_degrees(bad), None, "{bad}");
        }
    }

    /// Quarter turns are exact, so a full fold on the table stays on it.
    #[test]
    fn quarter_turns_have_exact_cosines_and_sines() {
        let full = i64::from(FoldAngle::FULL_UNITS);
        assert_eq!(cos_sin(full), (-1.0, 0.0));
        assert_eq!(cos_sin(-full), (-1.0, 0.0));
        assert_eq!(cos_sin(full / 2), (0.0, 1.0));
        assert_eq!(cos_sin(-full / 2), (0.0, -1.0));
        assert_eq!(cos_sin(0), (1.0, 0.0));
        assert_eq!(cos_sin(3 * full / 2), (0.0, -1.0));
        let (c, s) = cos_sin(300_000_000);
        assert!((c - 3f64.sqrt() / 2.0).abs() < 1e-15 && (s - 0.5).abs() < 1e-15);
    }

    /// Edit's flat snap, read as Edit reads it: within 1e-6° of 180° is a
    /// full fold, and the snap's own floating-point edge is Edit's.
    #[test]
    fn a_magnitude_within_edits_snap_of_180_is_a_full_fold() {
        let full = FoldAngle::FULL_UNITS;
        assert!(FoldAngle::snaps_to_full(full));
        assert!(FoldAngle::snaps_to_full(full - 9));
        assert!(!FoldAngle::snaps_to_full(full - 11));
        assert!(!FoldAngle::snaps_to_full(900_000_000));
        let edge = FoldMagnitude::from_transport(full - 10).unwrap_or_else(|| unreachable!());
        assert_eq!(
            FoldAngle::snaps_to_full(full - 10),
            (180.0 - edge.degrees()).abs() <= Fold3dTolerances::DEFAULT.flat_snap_degrees
        );
        assert!(!FoldAngle::snaps_to_full(full + 1), "past flat is no angle");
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
