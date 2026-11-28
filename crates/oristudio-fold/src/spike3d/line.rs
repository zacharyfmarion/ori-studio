//! The fold line in one plane: a copy of `fold/line.rs` whose vertex images
//! are optional (plan table, "Snap and classify": "takes an image per vertex;
//! off-plane vertices become `None`, never snapped through"). Spike only: the
//! code is copied, not refactored, so the flat engine stays byte for byte.
//!
//! Every line that is not about the `None` images is the original's, in its
//! order, so on a plane holding every vertex the classes, distances and snap
//! are the flat kernel's to the bit.

use oristudio_geometry::convex::HalfPlane;
use oristudio_geometry::{Line, PointGrid};

use crate::fold::Snap;
use crate::isometry::Isometry;
use crate::numerics::{Band, EXACT, TOL};
use crate::pattern::VertexId;
use crate::refusal::{Fix, FoldRefusal, NearMissCause, Refused, Side};

type Point = [f64; 2];

/// A vertex with no image in the plane: no class. Never 0, ±1.
pub const OFF_PLANE: i8 = 2;

/// An oriented fold line: the moving side is where `n · p − c > 0`.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct Axis {
    pub n: Point,
    pub c: f64,
}

impl Axis {
    pub fn new(line: &Line, side: Side) -> Axis {
        match side {
            Side::Positive => Axis {
                n: line.n,
                c: line.d,
            },
            Side::Negative => Axis {
                n: [-line.n[0], -line.n[1]],
                c: -line.d,
            },
        }
    }

    fn through(p: Point, q: Point, like: &Axis) -> Option<Axis> {
        let line = Line::from_points(p, q)?;
        let side = if line.n[0] * like.n[0] + line.n[1] * like.n[1] >= 0.0 {
            Side::Positive
        } else {
            Side::Negative
        };
        Some(Axis::new(&line, side))
    }

    pub fn distance(&self, p: Point) -> f64 {
        self.n[0] * p[0] + self.n[1] * p[1] - self.c
    }

    pub fn line_and_side(&self) -> (Line, Side) {
        match Line::new(self.n, self.c) {
            Some(line) => {
                let same = line.n[0] * self.n[0] + line.n[1] * self.n[1] >= 0.0;
                (line, if same { Side::Positive } else { Side::Negative })
            }
            None => (
                Line {
                    n: self.n,
                    d: self.c,
                },
                Side::Positive,
            ),
        }
    }

    pub fn reflection(&self) -> Isometry {
        Isometry::reflection(self.n, self.c)
    }

    pub fn moving_half_plane(&self) -> Option<HalfPlane> {
        HalfPlane::new(self.n, self.c)
    }
}

/// The snapped line and every vertex's class against it.
#[derive(Debug, Clone)]
pub struct Classified {
    pub axis: Axis,
    pub snap: Snap,
    /// Per vertex: +1 moving side, −1 stationary side, 0 on the line,
    /// [`OFF_PLANE`] with no image in the plane.
    pub classes: Vec<i8>,
    /// Per vertex, the signed distance from the snapped line; NaN off the
    /// plane.
    pub distances: Vec<f64>,
    near_misses: Vec<(VertexId, Refused)>,
}

impl Classified {
    pub fn refusal_for(&self, vertices: impl Iterator<Item = VertexId>) -> Option<Refused> {
        if self.near_misses.is_empty() {
            return None;
        }
        let mut relevant = vec![false; self.classes.len()];
        for v in vertices {
            relevant[v.index()] = true;
        }
        self.near_misses
            .iter()
            .find(|(v, _)| relevant[v.index()])
            .map(|(_, refusal)| refusal.clone())
    }
}

/// `line::classify_for_selection` over optional images.
pub fn classify_for_selection(
    images: &[Option<Point>],
    requested: Axis,
) -> Result<Classified, Refused> {
    let mut places = PointGrid::new(TOL);
    for p in images.iter().flatten() {
        if requested.distance(*p).abs() <= TOL {
            places.find_or_insert(*p, TOL);
        }
    }
    let reps = places.points();
    let axis = match reps {
        [] => requested,
        [p] => Axis {
            n: requested.n,
            c: requested.n[0] * p[0] + requested.n[1] * p[1],
        },
        _ => {
            let (p, q) = farthest_pair(reps);
            Axis::through(p, q, &requested).unwrap_or(requested)
        }
    };
    let cos = (axis.n[0] * requested.n[0] + axis.n[1] * requested.n[1]).abs();
    let mut snap = Snap {
        clusters: reps.len(),
        angle: cos.min(1.0).acos(),
        max_shift: 0.0,
    };

    let mut near_misses = Vec::new();
    let mut classes = Vec::with_capacity(images.len());
    let mut distances = Vec::with_capacity(images.len());
    for (v, image) in images.iter().enumerate() {
        let Some(p) = *image else {
            classes.push(OFF_PLANE);
            distances.push(f64::NAN);
            continue;
        };
        let (d0, d1) = (requested.distance(p), axis.distance(p));
        snap.max_shift = snap.max_shift.max((d0 - d1).abs());
        let (b0, b1) = (Band::of(d0), Band::of(d1));
        let cause = if b0 == Band::Near || b1 == Band::Near {
            Some(NearMissCause::Band)
        } else if b0 != b1 {
            Some(NearMissCause::SnapChangesSide)
        } else if b1 == Band::On && d1.abs() > EXACT {
            Some(NearMissCause::SnapAmbiguous)
        } else {
            None
        };
        if let Some(cause) = cause {
            let distance = if b0 == Band::Near { d0 } else { d1 }.abs();
            let vertex = VertexId(v as u32);
            let fixes = match cause {
                NearMissCause::Band => landmark_line(images, reps, requested, p)
                    .map(|(line, side)| vec![Fix::UseLine { line, side }])
                    .unwrap_or_default(),
                _ => Vec::new(),
            };
            let refused = Refused {
                refusal: FoldRefusal::NearMiss {
                    vertex,
                    distance,
                    cause,
                },
                fixes,
            };
            if b0 == Band::Near
                && b1 == Band::Near
                && d0.is_sign_positive() == d1.is_sign_positive()
            {
                near_misses.push((vertex, refused));
            } else {
                return Err(refused);
            }
        }
        classes.push(b1.class().unwrap_or(if d1 > 0.0 { 1 } else { -1 }));
        distances.push(d1);
    }
    Ok(Classified {
        axis,
        snap,
        classes,
        distances,
        near_misses,
    })
}

fn farthest_pair(points: &[Point]) -> (Point, Point) {
    let mut best = (points[0], points[1], -1.0);
    for (i, &p) in points.iter().enumerate() {
        for &q in &points[i + 1..] {
            let d = (p[0] - q[0]).hypot(p[1] - q[1]);
            if d > best.2 {
                best = (p, q, d);
            }
        }
    }
    (best.0, best.1)
}

fn landmark_line(
    images: &[Option<Point>],
    on: &[Point],
    requested: Axis,
    p: Point,
) -> Option<(Line, Side)> {
    let anchor = on.iter().copied().max_by(|a, b| {
        let da = (a[0] - p[0]).hypot(a[1] - p[1]);
        let db = (b[0] - p[0]).hypot(b[1] - p[1]);
        da.total_cmp(&db)
    });
    let axis = match anchor {
        Some(q) => Axis::through(p, q, &requested)?,
        None => Axis {
            n: requested.n,
            c: requested.n[0] * p[0] + requested.n[1] * p[1],
        },
    };
    images
        .iter()
        .flatten()
        .all(|&x| Band::of(axis.distance(x)) != Band::Near)
        .then(|| axis.line_and_side())
}
