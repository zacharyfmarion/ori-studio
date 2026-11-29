//! The fold line in the model frame and the turn about it (plan, "The 3D
//! fold").
//!
//! ℓ is the snapped line in Π's frame, lifted into the model frame through
//! Π's frame. The moving paper turns rigidly about it, right-handed about
//! [`TurnLine::axis`]: toward Π's up for a fold toward it, so that the moving
//! side's direction in Π (`out`) turns toward the up.

use std::f64::consts::TAU;

use oristudio_cp::folding3d::Fold3dTolerances;

use crate::fold::line::Axis;
use crate::numerics::TOL;

use super::super::angle::{Turn, cos_sin};
use super::super::pose::{PlaneFrame, Pose, Vec3, add, cross, dot, norm, scale, sub, unit};
use super::super::refusal::SpatialRefusal;

/// ℓ in the model frame, and the turn of the moving paper about it.
#[derive(Debug, Clone, Copy, PartialEq)]
pub(super) struct TurnLine {
    /// A point of ℓ: the foot on it of Π's frame origin.
    pub(super) pivot: Vec3,
    /// Unit, along ℓ.
    pub(super) along: Vec3,
    /// Unit, in Π, from ℓ into the moving side.
    pub(super) out: Vec3,
    /// Unit, `±along`: the moving paper turns by +θ about it, right-handed.
    pub(super) axis: Vec3,
    /// θ.
    pub(super) turn: Turn,
}

impl TurnLine {
    /// ℓ, the snapped `axis` in Π's `frame`, turned toward Π's up
    /// (`toward_up`) or away from it by `turn`.
    pub(super) fn new(
        frame: &PlaneFrame,
        axis: &Axis,
        toward_up: bool,
        turn: Turn,
    ) -> Result<TurnLine, SpatialRefusal> {
        let [nx, ny] = axis.normal();
        let c = axis.offset();
        let direction = |d: [f64; 2]| add(scale(frame.u, d[0]), scale(frame.v, d[1]));
        let degenerate = || SpatialRefusal::Internal {
            message: "the fold line has no direction in its plane".to_string(),
        };
        let pivot = frame.to_3d([nx * c, ny * c]);
        let along = unit(direction([-ny, nx])).ok_or_else(degenerate)?;
        let out = unit(direction([nx, ny])).ok_or_else(degenerate)?;
        let toward = if toward_up {
            cross(out, frame.up)
        } else {
            cross(frame.up, out)
        };
        let axis = unit(toward).ok_or_else(degenerate)?;
        Ok(TurnLine {
            pivot,
            along,
            out,
            axis,
            turn,
        })
    }

    /// The moving paper's rigid motion by the whole turn, exact at every
    /// quarter turn.
    pub(super) fn rotation(&self) -> Pose {
        let (c, s) = cos_sin(i64::from(self.turn.units()));
        Pose::about_line(self.pivot, self.axis, c, s)
    }

    /// The velocity of a point as the turn grows, per radian: its direction
    /// of motion, as long as the point is far from ℓ.
    pub(super) fn velocity(&self, x: Vec3) -> Vec3 {
        cross(self.axis, sub(x, self.pivot))
    }

    /// A point's offset from ℓ, square to it.
    fn off_line(&self, x: Vec3) -> Vec3 {
        let d = sub(x, self.pivot);
        sub(d, scale(self.along, dot(d, self.along)))
    }

    /// A point's distance from ℓ.
    pub(super) fn distance(&self, x: Vec3) -> f64 {
        norm(self.off_line(x))
    }

    /// How far along ℓ a point lies, from the pivot.
    pub(super) fn along_of(&self, x: Vec3) -> f64 {
        dot(sub(x, self.pivot), self.along)
    }

    /// The angle of the half-plane bounded by ℓ in `direction` (square to
    /// ℓ), from Π's moving side in the sense of the turn, in `[0, 2π)`: where
    /// the moving paper of Π lies after turning by it.
    pub(super) fn angle_of(&self, direction: Vec3) -> f64 {
        let second = cross(self.axis, self.out);
        let a = dot(direction, second).atan2(dot(direction, self.out));
        if a < 0.0 { a + TAU } else { a }
    }

    /// Whether the plane with unit normal `normal` through `point` holds ℓ:
    /// parallel to it within Edit's angle bar, and through its pivot within
    /// the tolerance.
    pub(super) fn plane_holds(&self, normal: Vec3, point: Vec3) -> bool {
        dot(normal, self.along).abs() <= Fold3dTolerances::DEFAULT.angle_radians.sin()
            && dot(normal, sub(point, self.pivot)).abs() <= TOL
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::refusal::Side;
    use oristudio_geometry::Line;

    fn line(normal: [f64; 2], offset: f64, side: Side) -> Axis {
        let line = Line::new(normal, offset).unwrap_or_else(|| unreachable!());
        Axis::new(&line, side)
    }

    /// On the table, a turn toward the up raises the moving side toward +z:
    /// a quarter turn about x = 0.5 stands the right half's far edge above
    /// the line, and a full turn lays it on the left half, exactly.
    #[test]
    fn a_turn_toward_the_up_raises_the_moving_side() {
        let x = line([1.0, 0.0], 0.5, Side::Positive);
        let quarter = Turn::from_degrees(90.0).unwrap_or_else(|| unreachable!());
        let up =
            TurnLine::new(&PlaneFrame::TABLE, &x, true, quarter).unwrap_or_else(|e| panic!("{e}"));
        assert_eq!(up.axis, [0.0, -1.0, 0.0]);
        let corner = up.rotation().apply([1.0, 0.25, 0.0]);
        assert!(super::super::super::pose::distance(corner, [0.5, 0.25, 0.5]) < 1e-15);
        let down =
            TurnLine::new(&PlaneFrame::TABLE, &x, false, quarter).unwrap_or_else(|e| panic!("{e}"));
        assert!(down.rotation().apply([1.0, 0.25, 0.0])[2] < 0.0);
        let full = TurnLine {
            turn: Turn::FULL,
            ..up
        };
        let laid = full.rotation().apply([0.9, 0.25, 0.0]);
        assert_eq!(laid[2], 0.0, "a full turn on the table stays on it");
        assert!((laid[0] - 0.1).abs() < 1e-15);
        // The velocity at the far edge points up, half a unit long.
        let v = up.velocity([1.0, 0.25, 0.0]);
        assert!(super::super::super::pose::distance(v, [0.0, 0.0, 0.5]) < 1e-15);
    }

    /// Angles are read from Π's moving side in the sense of the turn: the
    /// up at a quarter, the stationary side at a half.
    #[test]
    fn half_planes_are_measured_in_the_sense_of_the_turn() {
        let x = line([1.0, 0.0], 0.5, Side::Negative);
        let turn = TurnLine::new(&PlaneFrame::TABLE, &x, true, Turn::FULL)
            .unwrap_or_else(|e| panic!("{e}"));
        assert_eq!(turn.angle_of([-1.0, 0.0, 0.0]), 0.0);
        assert!((turn.angle_of([0.0, 0.0, 1.0]) - TAU / 4.0).abs() < 1e-15);
        assert!((turn.angle_of([1.0, 0.0, 0.0]) - TAU / 2.0).abs() < 1e-15);
        assert!((turn.angle_of([0.0, 0.0, -1.0]) - 3.0 * TAU / 4.0).abs() < 1e-15);
        assert!(turn.plane_holds([0.0, 0.0, 1.0], [0.2, 0.7, 0.0]));
        assert!(turn.plane_holds([1.0, 0.0, 0.0], [0.5, 0.7, 0.3]));
        assert!(!turn.plane_holds([0.0, 1.0, 0.0], [0.5, 0.7, 0.0]));
        assert!(!turn.plane_holds([0.0, 0.0, 1.0], [0.2, 0.7, 0.1]));
        assert!((turn.distance([0.5, 0.3, 0.25]) - 0.25).abs() < 1e-15);
        // ℓ runs along −y here: its moving side's normal, (−1, 0), turned
        // a quarter counter-clockwise.
        assert_eq!(turn.along, [0.0, -1.0, 0.0]);
        assert!((turn.along_of([0.5, 0.3, 0.25]) + 0.3).abs() < 1e-15);
    }
}
