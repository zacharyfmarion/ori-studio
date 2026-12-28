//! The axis frame: a rigid change of coordinates that puts the fold line on
//! the z axis through the origin, so a turn about the line is a turn about z.

use super::vector::{P3, cross, dot, sub, unit};

/// The axis on z through the origin, right-handed: the frame's coordinates of
/// a point `p` are `((p − origin)·w1, (p − origin)·w2, (p − origin)·u)` with
/// `w1 × w2 = u`, so a right-handed turn about `u` is a counter-clockwise
/// turn about the frame's z axis.
#[derive(Debug, Clone, Copy)]
pub(super) struct AxisFrame {
    origin: P3,
    w1: P3,
    w2: P3,
    u: P3,
}

impl AxisFrame {
    /// The frame of the line through `point` along `direction` (any length).
    /// None when the direction has no length or is not finite.
    pub(super) fn new(point: P3, direction: P3) -> Option<AxisFrame> {
        let u = unit(direction)?;
        // The coordinate axis least aligned with u, so the cross product is
        // well conditioned.
        let k = (0..3)
            .min_by(|&i, &j| u[i].abs().total_cmp(&u[j].abs()))
            .unwrap_or(0);
        let mut e = [0.0; 3];
        e[k] = 1.0;
        let w1 = unit(cross(u, e))?;
        let w2 = cross(u, w1);
        Some(AxisFrame {
            origin: point,
            w1,
            w2,
            u,
        })
    }

    /// The frame's coordinates of `p`.
    pub(super) fn coordinates(&self, p: P3) -> P3 {
        let d = sub(p, self.origin);
        [dot(d, self.w1), dot(d, self.w2), dot(d, self.u)]
    }

    /// The point whose frame coordinates are `q`.
    #[cfg(test)]
    pub(super) fn point(&self, q: P3) -> P3 {
        use super::vector::{add, scale};
        add(
            self.origin,
            add(
                add(scale(self.w1, q[0]), scale(self.w2, q[1])),
                scale(self.u, q[2]),
            ),
        )
    }
}

#[cfg(test)]
mod tests {
    use super::super::vector::{add, norm, rot, scale};
    use super::*;

    #[test]
    fn the_frame_turns_about_the_axis_right_handed() {
        let direction = [0.3, -0.5, 0.8];
        let point = [1.0, 2.0, 3.0];
        let frame = AxisFrame::new(point, direction).expect("a frame");
        let u = unit(direction).expect("a unit direction");
        // A point off the axis turned a quarter turn in the frame is the point
        // turned a quarter turn about u by Rodrigues.
        let p = [0.4, -1.0, 2.5];
        let turned = frame.point(rot(frame.coordinates(p), 0.0, 1.0));
        let v = sub(p, point);
        let along = scale(u, dot(v, u));
        let perp = sub(v, along);
        let expected = add(point, add(along, cross(u, perp)));
        assert!(norm(sub(turned, expected)) < 1e-12);
    }

    #[test]
    fn a_direction_with_no_length_has_no_frame() {
        assert!(AxisFrame::new([0.0; 3], [0.0; 3]).is_none());
        assert!(AxisFrame::new([0.0; 3], [f64::NAN, 0.0, 1.0]).is_none());
    }
}
