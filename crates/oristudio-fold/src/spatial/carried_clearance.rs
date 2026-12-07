//! Continuous clearance for the crimp tip whose hinge turns with its strip.
//! A midpoint separation proves an entire time interval clear if it exceeds
//! the furthest any point could travel. Unresolved intervals are refused.
use super::pose::{Vec3, cross, dot, norm, sub};
use crate::compound::motion::MotionGroup;
use crate::numerics::TOL;

pub(super) fn clears(group: &MotionGroup, landed: &[[f64; 2]], wall: &[Vec3]) -> bool {
    let Some(carrier) = group.carrier else {
        return false;
    };
    let origin = group.axis.project_point([0., 0.]);
    let carrier_offset = carrier.axis.signed_distance(origin).abs();
    let speed = landed
        .iter()
        .map(|&p| {
            let start = group
                .axis
                .reflect_point(carrier.axis.reflect_point(group.then.inverse().apply(p)));
            let own_radius = group.axis.signed_distance(start).abs();
            // The distance to a point on the moving hinge is constant under the
            // inner turn. Adding that point's distance to the outer axis bounds
            // the outer radius, also for a non-parallel pair of hinges.
            let hinge_distance = (start[0] - origin[0]).hypot(start[1] - origin[1]);
            own_radius * (group.to - group.from).abs()
                + (carrier_offset + hinge_distance) * (carrier.to - carrier.from).abs()
        })
        .fold(0., f64::max);
    let edges = wall
        .iter()
        .zip(wall.iter().cycle().skip(1))
        .map(|(&a, &b)| sub(b, a))
        .collect::<Vec<_>>();
    let normal = edges
        .windows(2)
        .map(|e| cross(e[0], e[1]))
        .max_by(|a, b| norm(*a).total_cmp(&norm(*b)))
        .unwrap_or([0.; 3]);
    // A separating axis is a sufficient certificate even for concave rings.
    let axes = [normal, [1., 0., 0.], [0., 1., 0.], [0., 0., 1.]]
        .into_iter()
        .chain(edges.iter().map(|&e| cross(normal, e)))
        .filter_map(|axis| {
            let len = norm(axis);
            (len > TOL).then(|| {
                let axis = axis.map(|x| x / len);
                (axis, bounds(wall, axis))
            })
        })
        .collect::<Vec<_>>();
    let mut pending = vec![(0., 1., 0)];
    while let Some((lo, hi, depth)) = pending.pop() {
        let mid = (lo + hi) * 0.5;
        let points = landed
            .iter()
            .map(|&p| group.pose(p, mid))
            .collect::<Vec<_>>();
        let travel = speed * (hi - lo) * 0.5 + TOL;
        if axes.iter().any(|&(axis, (wlo, whi))| {
            let (a, b) = bounds(&points, axis);
            a - whi > travel || wlo - b > travel
        }) {
            continue;
        }
        if depth == 16 {
            return false;
        }
        pending.push((lo, mid, depth + 1));
        pending.push((mid, hi, depth + 1));
    }
    true
}

fn bounds(points: &[Vec3], axis: Vec3) -> (f64, f64) {
    points
        .iter()
        .map(|&p| dot(p, axis))
        .fold((f64::INFINITY, f64::NEG_INFINITY), |(lo, hi), x| {
            (lo.min(x), hi.max(x))
        })
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::compound::motion::Carrier;
    use crate::{Isometry, Side};
    use oristudio_geometry::Line;
    use std::f64::consts::FRAC_PI_2;

    #[test]
    fn carried_tip_clears_a_remote_wall_and_hits_a_thin_wall_mid_turn() {
        for end in [[0.4, 1.0], [0.58, 1.0]] {
            let group = MotionGroup {
                faces: vec![],
                axis: Line::from_points([0.4, 0.0], end).unwrap(),
                side: Side::Positive,
                from: 0.0,
                to: -FRAC_PI_2,
                carrier: Some(Carrier {
                    axis: Line::from_points([0., 0.], [0., 1.]).unwrap(),
                    side: Side::Positive,
                    from: 0.0,
                    to: FRAC_PI_2,
                }),
                then: Isometry::IDENTITY,
            };
            let tip = [[-0.2, 0.4], [-0.18, 0.4], [-0.19, 0.42]];
            let wall_at = |[x, y, z]: Vec3| {
                [
                    [x, y - 0.03, z - 0.00001],
                    [x, y + 0.03, z - 0.00001],
                    [x, y + 0.03, z + 0.00001],
                    [x, y - 0.03, z + 0.00001],
                ]
            };
            let contact = group.pose([-0.19, 0.405], 0.31741);
            assert!(clears(&group, &tip, &wall_at([3., contact[1], contact[2]])));
            assert!(!clears(&group, &tip, &wall_at(contact)));
            // Looking at either end of the motion alone would miss the wall.
            for t in [0., 1.] {
                assert!(
                    tip.iter()
                        .all(|&p| (group.pose(p, t)[2] - contact[2]).abs() > 0.01)
                );
            }
        }
    }
}
