//! What a 3D fold moves (plan, "Closure in 3D"): Π's closure, and what it
//! drags along across planes, to a fixed point. Every rule only adds.
//!
//! - **Drag-along.** Paper joined to the movers across a crease off ℓ moves
//!   with them, across planes; a face of Π reached through raised paper
//!   joins Π's closure, whose rules (i) and (ii) then run again. Only a
//!   face's moving piece moves, so a crease of its stationary piece drags
//!   nothing, and a hinge on ℓ turns rather than drags.
//! - **Held paper.** If the walk reaches paper that stays (Π's paper on the
//!   stationary side of ℓ, a face whose crease to the movers crosses ℓ), the
//!   fold is refused, naming the crease that holds it
//!   ([`SpatialRefusal::PaperHeld`]): today's `DegenerateSplit` in 3D, which
//!   a person can act on. Every crease from moving paper off Π to a face of
//!   Π is read, whether or not that face's moving piece moves already: when
//!   ℓ splits the face, a crease on its stationary piece holds the paper.
//! - **Departure rule.** For each coplanar overlapping pair of a mover and a
//!   face that stays, in a plane other than Π (in Π this is rule (ii)): if
//!   the mover's velocity points into it anywhere over their overlap, it
//!   joins. A mover that only slides across it in their plane is refused
//!   ([`SpatialRefusal::EdgeOnContact`]).
//!
//! Vertices of Π are on ℓ by their class; the rest by their distance from ℓ
//! in the model frame ([`on_axis`]).

use std::collections::{BTreeSet, VecDeque};

use oristudio_geometry::convex;

use crate::fold::closure::Closure;
use crate::fold::layers::Layers;
use crate::fold::line::OFF_PLANE;
use crate::numerics::TOL;

use super::super::pose::dot;
use super::super::refusal::{SpatialRefusal, SpatialRefused};
use super::parent::Parent;
use super::turn::TurnLine;

/// Per vertex: whether it lies on ℓ. A vertex of Π by its class against the
/// snapped line; any other by its distance from ℓ, placed through the first
/// face that uses it.
pub(super) fn on_axis(parent: &Parent<'_>, classes: &[i8], turn: &TurnLine) -> Vec<bool> {
    let parts = &parent.parts;
    let mut on = vec![false; parts.vertices.len()];
    let mut known = vec![false; parts.vertices.len()];
    for (v, &class) in classes.iter().enumerate() {
        if class != OFF_PLANE {
            on[v] = class == 0;
            known[v] = true;
        }
    }
    for (f, face) in parts.faces.iter().enumerate() {
        for &v in &face.ring {
            let i = v.index();
            if !known[i] {
                known[i] = true;
                on[i] = turn.distance(parent.poses[f].apply2(parts.vertices[i])) <= TOL;
            }
        }
    }
    on
}

/// Per face position of the parent: whether it moves. `closure` is Π's,
/// grown from the seed; it grows further here when raised paper drags faces
/// of Π along, and holds Π's moving faces at the end.
pub(super) fn moving_set<L: Layers>(
    parent: &Parent<'_>,
    plane: usize,
    closure: &mut Closure<'_, L>,
    on_axis: &[bool],
    turn: &TurnLine,
) -> Result<Vec<bool>, SpatialRefused> {
    let parts = &parent.parts;
    let topology = parent.topology;
    let in_plane = |f: usize| parent.plane_of[f] == plane;
    let nf = parts.faces.len();
    let mut moving: Vec<bool> = closure.moving().to_vec();
    loop {
        // Drag-along, from every mover.
        let mut queue: VecDeque<usize> = (0..nf).filter(|&f| moving[f]).collect();
        let mut seeds: BTreeSet<usize> = BTreeSet::new();
        while let Some(q) = queue.pop_front() {
            for &k in &topology.face_creases[q] {
                let Some(g) = topology.across(k, q) else {
                    continue;
                };
                let crease = &parts.creases[k];
                let [a, b] = crease.vertices.map(|v| v.index());
                if on_axis[a] && on_axis[b] {
                    // A hinge on ℓ turns; it drags nothing.
                    continue;
                }
                let classes = &closure.classified().classes;
                let held = || SpatialRefusal::PaperHeld {
                    edge: crease.id,
                    faces: [parts.faces[q].id, parts.faces[g].id],
                };
                if !in_plane(q) && in_plane(g) {
                    // Raised paper reaching back into Π: it drags g's
                    // moving piece, which must be where it joins, whether
                    // or not g's moving piece moves already. A face of Π
                    // that ℓ splits keeps its other piece where it is.
                    let low = classes[a].min(classes[b]);
                    if low == -1 || closure.pieces()[g].is_none() {
                        return Err(held().into());
                    }
                    if !moving[g] {
                        seeds.insert(g);
                    }
                    continue;
                }
                if moving[g] {
                    continue;
                }
                if in_plane(q) {
                    let (low, high) = (classes[a].min(classes[b]), classes[a].max(classes[b]));
                    // Off q's moving piece: q's stationary piece keeps it.
                    // Within Π, rule (i) took every face across one on it.
                    if high < 1 || in_plane(g) {
                        continue;
                    }
                    if low == -1 {
                        // Joined to both of q's pieces: it holds the piece
                        // that would move to the one that stays.
                        return Err(held().into());
                    }
                    moving[g] = true;
                    queue.push_back(g);
                } else {
                    moving[g] = true;
                    queue.push_back(g);
                }
            }
        }
        if !seeds.is_empty() {
            let seeds: Vec<usize> = seeds.into_iter().collect();
            closure.grow(&seeds)?;
            if let Some(refused) = closure.refusal() {
                return Err(refused.into());
            }
            for (m, &in_closure) in moving.iter_mut().zip(closure.moving()) {
                *m |= in_closure;
            }
            continue;
        }
        let joins = departures(parent, plane, &moving, turn)?;
        if joins.is_empty() {
            return Ok(moving);
        }
        for g in joins {
            moving[g] = true;
        }
    }
}

/// The departure rule: the faces that stay, in planes other than Π, that a
/// coplanar mover overlapping them would move into (see the module docs).
fn departures(
    parent: &Parent<'_>,
    plane: usize,
    moving: &[bool],
    turn: &TurnLine,
) -> Result<Vec<usize>, SpatialRefused> {
    let parts = &parent.parts;
    let mut joins = BTreeSet::new();
    for (pair, _) in parts.order.pairs() {
        let (Some(f), Some(g)) = (
            parts.face_position(pair.lo()),
            parts.face_position(pair.hi()),
        ) else {
            continue;
        };
        let p = parent.plane_of[f];
        if p == plane || parent.plane_of[g] != p || moving[f] == moving[g] {
            continue;
        }
        let Some(view) = parent.planes.get(p) else {
            continue;
        };
        let (m, s) = if moving[f] { (f, g) } else { (g, f) };
        let (Some(mover), Some(stayer)) = (view.image(m), view.image(s)) else {
            continue;
        };
        let Some(m_above) = view.order().above(parts.faces[m].id, parts.faces[s].id) else {
            continue;
        };
        let overlap = convex::clip(mover, stayer);
        if overlap.len() < 3 {
            continue;
        }
        let frame = view.frame();
        let (lo, hi) = overlap
            .iter()
            .map(|&o| dot(turn.velocity(frame.to_3d(o)), frame.up))
            .fold((f64::INFINITY, f64::NEG_INFINITY), |(lo, hi), w| {
                (lo.min(w), hi.max(w))
            });
        if hi <= TOL && lo >= -TOL {
            // It turns within their plane: it would slide across it.
            return Err(SpatialRefusal::EdgeOnContact {
                faces: [parts.faces[m].id, parts.faces[s].id],
            }
            .into());
        }
        let into = if m_above { lo < -TOL } else { hi > TOL };
        if into {
            joins.insert(s);
        }
    }
    Ok(joins.into_iter().collect())
}
