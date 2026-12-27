//! Rigid motions and plane frames in Fold's model frame (plan, "State
//! model").
//!
//! The model frame is the flat one with z added: sheet coordinates y-up, the
//! viewer of an unturned view at +z, the table the plane z = 0. A face's
//! [`Pose`] maps its sheet coordinates (at z = 0) into it.
//!
//! A pose is a 3×3 rotation matrix and a translation rather than a
//! quaternion, so that a face lying on the table has the exact embedding of
//! its 2D isometry ([`Pose::embed`]) and [`Pose::restrict`] gives the
//! isometry back bit for bit: a 3D state whose paper comes back to the table
//! becomes a flat `State` with no rounding step.

use crate::isometry::Isometry;

/// A point or direction in the model frame.
pub type Vec3 = [f64; 3];
type Point = [f64; 2];

pub(crate) fn add(a: Vec3, b: Vec3) -> Vec3 {
    [a[0] + b[0], a[1] + b[1], a[2] + b[2]]
}

pub(crate) fn sub(a: Vec3, b: Vec3) -> Vec3 {
    [a[0] - b[0], a[1] - b[1], a[2] - b[2]]
}

pub(crate) fn scale(a: Vec3, s: f64) -> Vec3 {
    [a[0] * s, a[1] * s, a[2] * s]
}

pub(crate) fn dot(a: Vec3, b: Vec3) -> f64 {
    a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
}

pub(crate) fn cross(a: Vec3, b: Vec3) -> Vec3 {
    [
        a[1] * b[2] - a[2] * b[1],
        a[2] * b[0] - a[0] * b[2],
        a[0] * b[1] - a[1] * b[0],
    ]
}

pub(crate) fn norm(a: Vec3) -> f64 {
    dot(a, a).sqrt()
}

/// The unit vector along `a`; none for a zero or non-finite one.
pub(crate) fn unit(a: Vec3) -> Option<Vec3> {
    let n = norm(a);
    (n > 0.0 && n.is_finite()).then(|| scale(a, 1.0 / n))
}

pub(crate) fn distance(a: Vec3, b: Vec3) -> f64 {
    norm(sub(a, b))
}

/// A sheet point at z = 0.
pub(crate) fn lift(p: Point) -> Vec3 {
    [p[0], p[1], 0.0]
}

/// A rigid motion `x ↦ r x + t` of the model frame. It serializes as
/// `{ r, t }`, its rotation row by row, and the bridge sends it as it is
/// wherever one crosses the wire: a step's re-base and a state's face poses
/// alike (`FoldRigidMotion` in TS).
#[derive(Debug, Clone, Copy, PartialEq, serde::Serialize)]
pub struct Pose {
    /// The rotation, row by row.
    pub r: [[f64; 3]; 3],
    pub t: Vec3,
}

impl Pose {
    pub const IDENTITY: Pose = Pose {
        r: [[1.0, 0.0, 0.0], [0.0, 1.0, 0.0], [0.0, 0.0, 1.0]],
        t: [0.0, 0.0, 0.0],
    };

    pub fn apply(&self, p: Vec3) -> Vec3 {
        add(self.rotate(p), self.t)
    }

    /// A sheet point, at z = 0.
    pub fn apply2(&self, p: Point) -> Vec3 {
        self.apply(lift(p))
    }

    /// The linear part only: for directions.
    pub fn rotate(&self, v: Vec3) -> Vec3 {
        let r = &self.r;
        [
            r[0][0] * v[0] + r[0][1] * v[1] + r[0][2] * v[2],
            r[1][0] * v[0] + r[1][1] * v[1] + r[1][2] * v[2],
            r[2][0] * v[0] + r[2][1] * v[1] + r[2][2] * v[2],
        ]
    }

    /// The image of the sheet's +z: the side the face's front looks to.
    pub fn normal(&self) -> Vec3 {
        [self.r[0][2], self.r[1][2], self.r[2][2]]
    }

    /// Whether the fronts of two faces that lie in one plane look the same
    /// way, or opposite ways.
    pub(crate) fn same_facing(&self, other: &Pose) -> bool {
        dot(self.normal(), other.normal()) > 0.0
    }

    /// `self ∘ other`: `other` first.
    pub fn compose(&self, other: &Pose) -> Pose {
        let mut r = [[0.0; 3]; 3];
        for (i, row) in r.iter_mut().enumerate() {
            for (j, cell) in row.iter_mut().enumerate() {
                *cell = self.r[i][0] * other.r[0][j]
                    + self.r[i][1] * other.r[1][j]
                    + self.r[i][2] * other.r[2][j];
            }
        }
        Pose {
            r,
            t: self.apply(other.t),
        }
    }

    /// The inverse of a rigid motion: its rotation's transpose.
    pub fn inverse(&self) -> Pose {
        let r = &self.r;
        let rt = [
            [r[0][0], r[1][0], r[2][0]],
            [r[0][1], r[1][1], r[2][1]],
            [r[0][2], r[1][2], r[2][2]],
        ];
        let linear = Pose { r: rt, t: [0.0; 3] };
        Pose {
            r: rt,
            t: scale(linear.rotate(self.t), -1.0),
        }
    }

    /// A 2D isometry as the rigid motion of the sheet it describes: a face
    /// that shows its back is turned over about an axis in the table, so its
    /// z row is −1. Exact: every entry is copied, none is computed.
    pub fn embed(iso: &Isometry) -> Pose {
        let [a, b, c, d, e, f] = iso.0;
        let z = if iso.front_up() { 1.0 } else { -1.0 };
        Pose {
            r: [[a, b, 0.0], [d, e, 0.0], [0.0, 0.0, z]],
            t: [c, f, 0.0],
        }
    }

    /// The 2D isometry of a pose lying exactly on the table (its z row and
    /// column `[0, 0, ±1]`, no z offset); none otherwise. The inverse of
    /// [`Pose::embed`], bit for bit.
    pub fn restrict(&self) -> Option<Isometry> {
        let r = &self.r;
        let on_table = r[0][2] == 0.0
            && r[1][2] == 0.0
            && r[2][0] == 0.0
            && r[2][1] == 0.0
            && r[2][2].abs() == 1.0
            && self.t[2] == 0.0;
        on_table.then(|| Isometry([r[0][0], r[0][1], self.t[0], r[1][0], r[1][1], self.t[1]]))
    }

    /// The pose laid exactly on the table: its z row and column cleared, its
    /// z axis `±z` and no z offset. For a pose that lies on the table within
    /// Edit's bars (`plane::Table`), what is cleared is rounding; for one
    /// that lies exactly on it nothing changes, so its [`Pose::restrict`] is
    /// the same bit for bit.
    pub(crate) fn laid_on_table(&self) -> Pose {
        let mut laid = *self;
        laid.r[0][2] = 0.0;
        laid.r[1][2] = 0.0;
        laid.r[2][0] = 0.0;
        laid.r[2][1] = 0.0;
        laid.r[2][2] = laid.r[2][2].signum();
        laid.t[2] = 0.0;
        laid
    }

    /// The rotation about the line through `point` along the unit direction
    /// `axis`, by the angle whose cosine and sine are given (right hand).
    pub fn about_line(point: Vec3, axis: Vec3, cos: f64, sin: f64) -> Pose {
        let [x, y, z] = axis;
        let k = 1.0 - cos;
        let r = [
            [cos + x * x * k, x * y * k - z * sin, x * z * k + y * sin],
            [y * x * k + z * sin, cos + y * y * k, y * z * k - x * sin],
            [z * x * k - y * sin, z * y * k + x * sin, cos + z * z * k],
        ];
        let rotation = Pose { r, t: [0.0; 3] };
        Pose {
            r,
            t: sub(point, rotation.rotate(point)),
        }
    }

    /// How far the rotation is from orthonormal: the largest entry of
    /// `rᵀ r − I`, infinite when an entry is not finite.
    pub fn rigidity_error(&self) -> f64 {
        if self
            .r
            .iter()
            .flatten()
            .chain(&self.t)
            .any(|x| !x.is_finite())
        {
            return f64::INFINITY;
        }
        let mut worst: f64 = 0.0;
        for i in 0..3 {
            for j in 0..3 {
                let d = self.r[0][i] * self.r[0][j]
                    + self.r[1][i] * self.r[1][j]
                    + self.r[2][i] * self.r[2][j];
                let want = if i == j { 1.0 } else { 0.0 };
                worst = worst.max((d - want).abs());
            }
        }
        worst
    }

    /// Whether the rotation keeps handedness (determinant +1), as every
    /// pose of paper does.
    pub(crate) fn is_proper(&self) -> bool {
        let r = &self.r;
        let det = r[0][0] * (r[1][1] * r[2][2] - r[1][2] * r[2][1])
            - r[0][1] * (r[1][0] * r[2][2] - r[1][2] * r[2][0])
            + r[0][2] * (r[1][0] * r[2][1] - r[1][1] * r[2][0]);
        det > 0.0
    }

    /// The largest distance between the images of sheet points under two
    /// poses.
    pub fn distance_on(&self, other: &Pose, points: impl IntoIterator<Item = Point>) -> f64 {
        points
            .into_iter()
            .map(|p| distance(self.apply2(p), other.apply2(p)))
            .fold(0.0, f64::max)
    }
}

/// A plane's frame in the model frame: `origin`, in-plane axes `u` and `v`
/// with `u × v = up`. A point's 2D coordinates in it are
/// `((x − o)·u, (x − o)·v)`, so a face whose front looks along `up` has a
/// counter-clockwise image there.
#[derive(Debug, Clone, Copy, PartialEq, serde::Serialize)]
pub struct PlaneFrame {
    pub origin: Vec3,
    pub u: Vec3,
    pub v: Vec3,
    pub up: Vec3,
}

impl PlaneFrame {
    /// The table: the model frame's own x, y and +z.
    pub const TABLE: PlaneFrame = PlaneFrame {
        origin: [0.0, 0.0, 0.0],
        u: [1.0, 0.0, 0.0],
        v: [0.0, 1.0, 0.0],
        up: [0.0, 0.0, 1.0],
    };

    pub fn is_table(&self) -> bool {
        *self == PlaneFrame::TABLE
    }

    /// A model-frame point in 2D plane coordinates.
    pub fn to_2d(&self, x: Vec3) -> Point {
        let d = sub(x, self.origin);
        [dot(d, self.u), dot(d, self.v)]
    }

    /// A 2D plane point in the model frame.
    pub fn to_3d(&self, p: Point) -> Vec3 {
        add(self.origin, add(scale(self.u, p[0]), scale(self.v, p[1])))
    }

    /// The pose's 2D isometry in this frame: the sheet read in the plane.
    /// Exact for the table and a pose lying exactly on it.
    pub fn isometry_of(&self, pose: &Pose) -> Isometry {
        if self.is_table()
            && let Some(iso) = pose.restrict()
        {
            return iso;
        }
        let x = pose.rotate([1.0, 0.0, 0.0]);
        let y = pose.rotate([0.0, 1.0, 0.0]);
        let o = sub(pose.t, self.origin);
        Isometry([
            dot(x, self.u),
            dot(y, self.u),
            dot(o, self.u),
            dot(x, self.v),
            dot(y, self.v),
            dot(o, self.v),
        ])
    }

    /// The pose of a 2D isometry read in this frame: what a plane's flat
    /// result means in the model frame. Exact for the table.
    pub fn pose_of(&self, iso: &Isometry) -> Pose {
        if self.is_table() {
            return Pose::embed(iso);
        }
        let [a, b, c, d, e, f] = iso.0;
        let z = if iso.front_up() { 1.0 } else { -1.0 };
        let column = |x: f64, y: f64| add(scale(self.u, x), scale(self.v, y));
        let cx = column(a, d);
        let cy = column(b, e);
        let cz = scale(self.up, z);
        Pose {
            r: [
                [cx[0], cy[0], cz[0]],
                [cx[1], cy[1], cz[1]],
                [cx[2], cy[2], cz[2]],
            ],
            t: self.to_3d([c, f]),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn embedding_and_restriction_are_exact_inverses() {
        let iso = Isometry::rotation(0.7).after(&Isometry::reflection([0.6, 0.8], 0.3));
        let pose = Pose::embed(&iso);
        assert_eq!(pose.restrict(), Some(iso));
        assert!(pose.is_proper(), "a turned-over face is still a rotation");
        let p = [0.3, -0.4];
        let (q, r) = (pose.apply2(p), iso.apply(p));
        assert!((q[0] - r[0]).abs() < 1e-15 && (q[1] - r[1]).abs() < 1e-15 && q[2] == 0.0);
        assert_eq!(PlaneFrame::TABLE.isometry_of(&pose), iso);
        assert_eq!(PlaneFrame::TABLE.pose_of(&iso), pose);
        // Off the table by a hair, there is no isometry.
        let lifted = Pose {
            t: [pose.t[0], pose.t[1], 1e-300],
            ..pose
        };
        assert_eq!(lifted.restrict(), None);
        // Laid back on the table it is the same isometry, and a pose exactly
        // on the table is laid as it is.
        assert_eq!(lifted.laid_on_table().restrict(), Some(iso));
        assert_eq!(pose.laid_on_table(), pose);
        // Tilted by rounding, laid it is level and on z = 0.
        let tilt = Pose::about_line([0.3, 0.1, 0.0], [0.6, 0.8, 0.0], 1.0, 1e-12);
        let laid = tilt.compose(&pose).laid_on_table();
        assert_eq!(laid.normal(), [0.0, 0.0, pose.normal()[2]]);
        assert!(
            laid.restrict()
                .is_some_and(|t| t.distance_on(&iso, [p]) < 1e-11)
        );
    }

    #[test]
    fn a_half_turn_about_a_table_line_is_its_reflection() {
        let half = Pose::about_line([0.5, 0.0, 0.0], [0.0, 1.0, 0.0], -1.0, 0.0);
        let x = half.apply([0.8, 0.3, 0.0]);
        assert!((x[0] - 0.2).abs() < 1e-15 && (x[1] - 0.3).abs() < 1e-15 && x[2].abs() < 1e-15);
        assert!(half.rigidity_error() < 1e-15);
        assert!(half.is_proper());
        let back = half.compose(&half.inverse());
        assert!(back.distance_on(&Pose::IDENTITY, [[0.3, 0.9], [2.0, -1.0]]) < 1e-15);
    }

    #[test]
    fn a_quarter_turn_raises_the_far_side_toward_plus_z() {
        // About the line x = 0.5 directed along −y: the right half's free
        // edge rises.
        let up = Pose::about_line([0.5, 0.0, 0.0], [0.0, -1.0, 0.0], 0.0, 1.0);
        let corner = up.apply2([1.0, 0.2]);
        assert!(distance(corner, [0.5, 0.2, 0.5]) < 1e-15, "{corner:?}");
        assert!(distance(up.normal(), [-1.0, 0.0, 0.0]) < 1e-15);
    }

    #[test]
    fn a_frame_reads_back_what_it_writes() {
        let up = unit([0.3, -0.5, 0.8]).unwrap_or([0.0, 0.0, 1.0]);
        let u = unit(cross([0.0, 1.0, 0.0], up)).unwrap_or([1.0, 0.0, 0.0]);
        let frame = PlaneFrame {
            origin: [0.1, 0.2, 0.3],
            u,
            v: cross(up, u),
            up,
        };
        assert!(distance(cross(frame.u, frame.v), up) < 1e-15);
        let p = [0.25, -0.75];
        let q = frame.to_2d(frame.to_3d(p));
        assert!((q[0] - p[0]).abs() < 1e-15 && (q[1] - p[1]).abs() < 1e-15);
        let iso = Isometry::rotation(1.1).after(&Isometry::MIRROR_X);
        let pose = frame.pose_of(&iso);
        assert!(pose.rigidity_error() < 1e-14);
        assert!(pose.is_proper());
        let back = frame.isometry_of(&pose);
        for (a, b) in back.0.iter().zip(iso.0) {
            assert!((a - b).abs() < 1e-14);
        }
        // A face that shows its back in the plane looks away from up.
        assert!(dot(pose.normal(), up) < 0.0);
    }

    #[test]
    fn a_pose_that_is_not_finite_is_not_rigid() {
        let mut pose = Pose::IDENTITY;
        assert_eq!(pose.rigidity_error(), 0.0);
        pose.t[1] = f64::NAN;
        assert_eq!(pose.rigidity_error(), f64::INFINITY);
    }
}
