//! Vectors for the motion tests, written apart from the engine's so a slip in
//! one is not repeated in the other.

pub type P3 = [f64; 3];

pub fn add(a: P3, b: P3) -> P3 {
    [a[0] + b[0], a[1] + b[1], a[2] + b[2]]
}

pub fn sub(a: P3, b: P3) -> P3 {
    [a[0] - b[0], a[1] - b[1], a[2] - b[2]]
}

pub fn scale(a: P3, s: f64) -> P3 {
    [a[0] * s, a[1] * s, a[2] * s]
}

pub fn dot(a: P3, b: P3) -> f64 {
    a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
}

pub fn cross(a: P3, b: P3) -> P3 {
    [
        a[1] * b[2] - a[2] * b[1],
        a[2] * b[0] - a[0] * b[2],
        a[0] * b[1] - a[1] * b[0],
    ]
}

pub fn norm(a: P3) -> f64 {
    dot(a, a).sqrt()
}

pub fn unit(a: P3) -> Option<P3> {
    let n = norm(a);
    (n > 1e-300 && n.is_finite()).then(|| scale(a, 1.0 / n))
}

/// Distance from the z axis.
pub fn radius(p: P3) -> f64 {
    p[0].hypot(p[1])
}

/// `p` turned by `angle` about the line through `point` along `direction`
/// (right-handed), by Rodrigues.
pub fn turn_point(point: P3, direction: P3, angle: f64, p: P3) -> P3 {
    let u = scale(direction, 1.0 / norm(direction));
    let v = sub(p, point);
    let (s, c) = angle.sin_cos();
    let along = scale(u, dot(u, v));
    let perp = sub(v, along);
    add(
        point,
        add(along, add(scale(perp, c), scale(cross(u, perp), s))),
    )
}
