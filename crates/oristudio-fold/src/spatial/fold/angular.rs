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
//! (the landing's overlap test, a penetration over the tolerance), is met
//! `b − a` into the turn. The fold is refused at the least such angle, which
//! is also the fix ([`SpatialRefusal::SweepsThroughPaper`]). Exact: in a
//! plane through ℓ the footprint test is 2D, and the angles are measured with
//! Edit's angle bar (D12) off the turn's two ends, where the departure and
//! arrival rules hold.
//!
//! Π lies in a plane through ℓ, so its paper that stays is met like any
//! other: on its stationary side at π, every face's part there (the faces
//! that stay, and the pieces the fold splits off the faces it moves), and on
//! its moving side at 0, the part there of every face that stays. A carried
//! mover lying at `a` meets them as it meets any paper, whatever the turn:
//! Π's stationary side after `π − a` when `a < π`, its moving side after
//! `2π − a`. Π's own movers start at 0, so they never meet its moving side,
//! and meet its stationary side only at a full turn, where landing flat on
//! it is the ordinary fold. Past a half turn they would pass through the
//! faces that stay there, which this rule refuses; the piece split off a
//! face that moves is its hinge's to refuse, since the face's new crease
//! would fold past flat (`folds_past_flat`). Paper in general position is
//! the motion check's (D1′), not this rule's.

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

/// Paper that stays, on one half-plane bounded by ℓ.
#[derive(Debug, Clone)]
struct Stayer {
    half: Half,
    /// Whether Π's own movers are held to it. They never meet Π's moving
    /// side, and a piece split off a face that moves is its hinge's to
    /// refuse (see the module docs); every other stayer holds them.
    for_own: bool,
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
    let in_plane = |f: usize| parent.plane_of[f] == plane;
    let swept = |angle: f64, from: f64| {
        let into = (angle - from).rem_euclid(TAU);
        (into > bar && into < theta - bar).then_some(into)
    };

    // The carried movers: every carried face that lies in a plane through ℓ,
    // at its own angle.
    let carried: Vec<Half> = (0..nf)
        .filter(|&f| moving[f] && !in_plane(f))
        .flat_map(|f| halves(parent, f, turn))
        .collect();

    // The paper that stays: off Π, every face in a plane through ℓ, on each
    // half-plane it covers; in Π, every face's part on the stationary side,
    // at π, and the part on the moving side of every face that stays, at 0.
    // Π's own movers meet only the faces that stay on its stationary side,
    // and only past a half turn, so folding flat paper by at most a half
    // turn reads none of Π's paper, and costs no more.
    let past_half = theta > PI + bar;
    let mut stayers: Vec<Stayer> = Vec::new();
    for (s, &moves) in moving.iter().enumerate() {
        let stays = !moves;
        if !in_plane(s) {
            if stays {
                stayers.extend(halves(parent, s, turn).into_iter().map(|half| Stayer {
                    half,
                    for_own: true,
                }));
            }
            continue;
        }
        if (!carried.is_empty() || (stays && past_half))
            && let Some(footprint) = plane_footprint(layers, analysis, s, false)
        {
            stayers.push(Stayer {
                half: Half {
                    face: s,
                    angle: PI,
                    footprint,
                },
                for_own: stays,
            });
        }
        if stays
            && !carried.is_empty()
            && let Some(footprint) = plane_footprint(layers, analysis, s, true)
        {
            stayers.push(Stayer {
                half: Half {
                    face: s,
                    angle: 0.0,
                    footprint,
                },
                for_own: false,
            });
        }
    }
    if stayers.is_empty() {
        return None;
    }
    // Π's moving pieces, at 0, when some paper that stays is held to them.
    let own: Vec<Half> = if stayers.iter().any(|s| s.for_own) {
        (0..nf)
            .filter(|&f| moving[f] && in_plane(f))
            .filter_map(|f| {
                plane_footprint(layers, analysis, f, true).map(|footprint| Half {
                    face: f,
                    angle: 0.0,
                    footprint,
                })
            })
            .collect()
    } else {
        Vec::new()
    };

    let mut first: Option<(f64, usize, usize)> = None;
    for stayer in &stayers {
        let own: &[Half] = if stayer.for_own { &own } else { &[] };
        for mover in own.iter().chain(&carried) {
            let Some(into) = swept(stayer.half.angle, mover.angle) else {
                continue;
            };
            if first.is_some_and(|(at, ..)| into >= at)
                || !convex::overlaps(&mover.footprint, &stayer.half.footprint)
            {
                continue;
            }
            first = Some((into, mover.face, stayer.half.face));
        }
    }
    let (into, m, s) = first?;
    let units = (into.to_degrees() * f64::from(FoldAngle::UNITS_PER_DEGREE)).round();
    let stop = Turn::from_units(units as u32)?;
    Some((stop, [parts.faces[m].id, parts.faces[s].id]))
}

/// The footprint of the face of Π at position `f` on Π's moving side
/// (`moving_side`) or its stationary side: its image clipped to that side,
/// in `(t, r)`.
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
