//! Fixed-size vectors, the turn about the frame's z axis, and angles wrapped
//! into one turn.

use std::f64::consts::TAU;

/// A point or vector in 3D.
pub(super) type P3 = [f64; 3];
/// A point or vector in a plane.
pub(super) type P2 = [f64; 2];

#[inline]
pub(super) fn add(a: P3, b: P3) -> P3 {
    [a[0] + b[0], a[1] + b[1], a[2] + b[2]]
}

#[inline]
pub(super) fn sub(a: P3, b: P3) -> P3 {
    [a[0] - b[0], a[1] - b[1], a[2] - b[2]]
}

#[inline]
pub(super) fn scale(a: P3, s: f64) -> P3 {
    [a[0] * s, a[1] * s, a[2] * s]
}

#[inline]
pub(super) fn dot(a: P3, b: P3) -> f64 {
    a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
}

#[inline]
pub(super) fn cross(a: P3, b: P3) -> P3 {
    [
        a[1] * b[2] - a[2] * b[1],
        a[2] * b[0] - a[0] * b[2],
        a[0] * b[1] - a[1] * b[0],
    ]
}

#[inline]
pub(super) fn norm(a: P3) -> f64 {
    dot(a, a).sqrt()
}

/// `a` scaled to unit length; none when it has no direction.
pub(super) fn unit(a: P3) -> Option<P3> {
    let n = norm(a);
    (n > 1e-300 && n.is_finite()).then(|| scale(a, 1.0 / n))
}

/// `p` turned about the frame's z axis by the angle whose cosine is `c` and
/// sine is `s`.
#[inline]
pub(super) fn rot(p: P3, c: f64, s: f64) -> P3 {
    [p[0] * c - p[1] * s, p[0] * s + p[1] * c, p[2]]
}

/// Distance from the frame's z axis.
#[inline]
pub(super) fn radius(p: P3) -> f64 {
    p[0].hypot(p[1])
}

/// `a` wrapped into `[0, 2π)`.
pub(super) fn wrap(a: f64) -> f64 {
    let w = a.rem_euclid(TAU);
    // `rem_euclid` of a tiny negative number rounds to exactly 2π.
    if w >= TAU { 0.0 } else { w }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn wrap_stays_in_one_turn() {
        assert_eq!(wrap(-1e-20), 0.0);
        assert_eq!(wrap(TAU), 0.0);
        assert!((wrap(-0.5) - (TAU - 0.5)).abs() < 1e-15);
        assert!((wrap(3.0 * TAU + 1.0) - 1.0).abs() < 1e-12);
    }

    #[test]
    fn a_quarter_turn_takes_x_to_y() {
        let p = rot([1.0, 0.0, 0.25], 0.0, 1.0);
        assert_eq!(p, [0.0, 1.0, 0.25]);
        assert_eq!(radius([3.0, 4.0, 9.0]), 5.0);
    }
}
