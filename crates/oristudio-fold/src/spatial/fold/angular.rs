//! The angular rule (plan, "Closure in 3D"; D2, "Stop at contact"): paper
//! hinged on ℓ, or lying in a plane through ℓ, inside the sweep of the
//! moving paper cannot join it (it would turn by less than θ), so the fold
//! stops at its angle.
//!
//! Every face in a plane through ℓ lies in one or two half-planes bounded by
//! ℓ, at an angle measured from Π's moving side in the sense of the turn
//! ([`TurnLine::angle_of`]). On each half-plane a face has a *footprint*: its
//! part there in `(t, r)`, where `t` runs along ℓ and `r` is the distance
//! from it, which is the same coordinates on every half-plane. A moving face
//! at angle `a` sweeps the half-planes strictly between `a` and `a + θ`, so a
//! face that stays at `b` in that range, whose footprint overlaps the mover's
//! by more than the tolerance, is met `b − a` into the turn. The fold is
//! refused at the least such angle, which is also the fix
//! ([`SpatialRefusal::SweepsThroughPaper`]). Exact: in a plane through ℓ the
//! footprint test is 2D, and the angles are measured with Edit's angle bar
//! (D12) off the turn's two ends, where the departure and arrival rules hold.
//!
//! Π's own paper lies at 0, its moving side, which rule (ii) has decided,
//! and at π, its stationary side, which only a turn past π reaches. Paper
//! in general position is the motion check's (D1′), not this rule's.

use std::f64::consts::{PI, TAU};

use oristudio_cp::folding3d::Fold3dTolerances;
use oristudio_geometry::convex::{self, HalfPlane};

use crate::fold::closure::Analysis;
use crate::fold::layers::Layers;
use crate::numerics::TOL;
use crate::pattern::FaceId;

use super::super::angle::{FoldAngle, Turn};
use super::super::pose::{Vec3, cross, dot, scale, sub, unit};
use super::parent::Parent;
use super::turn::TurnLine;

type Point = [f64; 2];

/// A face's part on one half-plane bounded by ℓ.
#[derive(Debug, Clone)]
struct Half {
    /// The face's position.
    face: usize,
    /// The half-plane's angle, in `[0, 2π)`.
    angle: f64,
    /// Its part there, in `(t, r)`, counter-clockwise.
    footprint: Vec<Point>,
}

/// Where the turn first meets paper that stays in a plane through ℓ: the
/// turn there, in units, and the moving and the met face; none when nothing
/// stands in the sweep. `moving` is every moving face of the parent,
/// `analysis` Π's closure on `layers`.
pub(super) fn first_stop<L: Layers>(
    parent: &Parent<'_>,
    plane: usize,
    layers: &L,
    analysis: &Analysis,
    moving: &[bool],
    turn: &TurnLine,
) -> Option<(Turn, [FaceId; 2])> {
    let bar = Fold3dTolerances::DEFAULT.angle_radians;
    let theta = turn.turn.degrees().to_radians();
    let parts = &parent.parts;
    let nf = parts.faces.len();
    let swept = |angle: f64, from: f64| {
        let into = (angle - from).rem_euclid(TAU);
        (into > bar && into < theta - bar).then_some(into)
    };

    // The half-planes of the paper that stays: off Π, any face in a plane
    // through ℓ; in Π, its stationary side at π, which only a turn past a
    // half turn reaches. Folding flat paper by at most a half turn finds
    // none, and costs no more.
    let mut stayers: Vec<Half> = Vec::new();
    for s in (0..nf).filter(|&s| !moving[s]) {
        if parent.plane_of[s] == plane {
            if theta > PI + bar
                && let Some(footprint) = plane_footprint(layers, analysis, s, false)
            {
                stayers.push(Half {
                    face: s,
                    angle: PI,
                    footprint,
                });
            }
        } else {
            stayers.extend(halves(parent, s, turn));
        }
    }
    if stayers.is_empty() {
        return None;
    }
    // The movers': Π's moving pieces at 0, and any carried face that lies
    // in a plane through ℓ at its own angle.
    let mut movers: Vec<Half> = Vec::new();
    for f in (0..nf).filter(|&f| moving[f]) {
        if parent.plane_of[f] == plane {
            if let Some(footprint) = plane_footprint(layers, analysis, f, true) {
                movers.push(Half {
                    face: f,
                    angle: 0.0,
                    footprint,
                });
            }
        } else {
            movers.extend(halves(parent, f, turn));
        }
    }

    let mut first: Option<(f64, usize, usize)> = None;
    for stayer in &stayers {
        for mover in &movers {
            let Some(into) = swept(stayer.angle, mover.angle) else {
                continue;
            };
            if first.is_some_and(|(at, ..)| into >= at)
                || convex::penetration(&mover.footprint, &stayer.footprint) <= TOL
            {
                continue;
            }
            first = Some((into, mover.face, stayer.face));
        }
    }
    let (into, m, s) = first?;
    let units = (into.to_degrees() * f64::from(FoldAngle::UNITS_PER_DEGREE)).round();
    let stop = Turn::from_units(units as u32)?;
    Some((stop, [parts.faces[m].id, parts.faces[s].id]))
}

/// The footprint of the face of Π at position `f` on Π's moving side
/// (`moving_side`) or its stationary side: its image there, from the
/// closure's pieces or clipped to that side, in `(t, r)`.
fn plane_footprint<L: Layers>(
    layers: &L,
    analysis: &Analysis,
    f: usize,
    moving_side: bool,
) -> Option<Vec<Point>> {
    let axis = analysis.axis();
    let n = axis.normal();
    // Along ℓ in Π's frame: its normal turned a quarter counter-clockwise,
    // as `TurnLine::along` is.
    let along = [-n[1], n[0]];
    let foot = [n[0] * axis.offset(), n[1] * axis.offset()];
    let half = axis.moving_half_plane()?;
    let part = if moving_side {
        convex::split(&layers.images()[f], &half, TOL).inside
    } else {
        convex::split(&layers.images()[f], &half, TOL).outside
    };
    if part.len() < 3 {
        return None;
    }
    let footprint: Vec<Point> = part
        .iter()
        .map(|&p| {
            let d = [p[0] - foot[0], p[1] - foot[1]];
            [d[0] * along[0] + d[1] * along[1], axis.distance(p).abs()]
        })
        .collect();
    Some(convex::normalize(&footprint))
}

/// The half-planes of the face at position `f` when it lies in a plane
/// through ℓ, with its footprint on each; none otherwise.
fn halves(parent: &Parent<'_>, f: usize, turn: &TurnLine) -> Vec<Half> {
    let parts = &parent.parts;
    let pose = parent.poses[f];
    let ring: Vec<Vec3> = parts.faces[f]
        .ring
        .iter()
        .map(|v| pose.apply2(parts.vertices[v.index()]))
        .collect();
    let normal = pose.normal();
    let Some(&first) = ring.first() else {
        return Vec::new();
    };
    if !turn.plane_holds(normal, first) {
        return Vec::new();
    }
    // In the face's plane, square to ℓ: (along, w) is counter-clockwise
    // about the normal, as the ring is.
    let Some(w) = unit(cross(normal, turn.along)) else {
        return Vec::new();
    };
    let polygon: Vec<Point> = ring
        .iter()
        .map(|&x| [turn.along_of(x), dot(sub(x, turn.pivot), w)])
        .collect();
    let polygon = convex::normalize(&polygon);
    let mut out = Vec::new();
    for (sign, direction) in [(1.0, w), (-1.0, scale(w, -1.0))] {
        let Some(side) = HalfPlane::new([0.0, sign], 0.0) else {
            continue;
        };
        let part = convex::split(&polygon, &side, TOL).inside;
        if part.len() < 3 {
            continue;
        }
        let footprint: Vec<Point> = part.iter().map(|p| [p[0], sign * p[1]]).collect();
        out.push(Half {
            face: f,
            angle: turn.angle_of(direction),
            footprint: convex::normalize(&footprint),
        });
    }
    out
}
