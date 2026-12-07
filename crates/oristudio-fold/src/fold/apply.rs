//! Landing the fold (plan D3 steps 4–8, research §4.2 steps 5–9): split the
//! moving faces, change the hinges, re-derive the isometries, carry and place
//! the order, derive the letters, and pass the gate.
//!
//! - **Split** the moving faces that cross ℓ, through the one scoring step
//!   every fold shares (`super::score`): one new vertex per crossed crease,
//!   two transitions per split ring.
//! - **Hinges on ℓ** between a moving and a stationary face toggle: flat to
//!   folded is a refold (the remembered letter is reported beside the new
//!   one), folded to flat an unfold (the letter is remembered). Any other
//!   boundary between moving and stationary faces would contradict rule (i),
//!   and is refused.
//! - **Isometries** are derived from a stationary root that keeps its
//!   isometry, then checked against the prediction: R_ℓ ∘ T_old for moving
//!   faces, T_old for the rest.
//! - **Order.** Pairs of untouched faces stay as they are. Children of an old
//!   pair in the same class keep its order if stationary and reverse it if
//!   moving (U is one block, so this is a block carry, never a carry because
//!   two isometries happen to agree). Each newly overlapping moving ×
//!   stationary pair takes the placement: moving on top for a valley,
//!   underneath for a mountain, or around a tuck's target. A moving ×
//!   stationary overlap thinner than the minimum feature must also pass the
//!   complete arrangement check; width alone is not a physical constraint.
//! - **Letters**, for the new creases and the refolds, from the order: valley
//!   iff the front-up face lies below. Every other letter is checked by the
//!   gate, so a drifted letter is refused there.
//! - **Crease marks** are carried, less what a new crease along one covers
//!   (`crate::crease_marks::carry`).
//!
//! What a 3D fold's landing reuses (`fold-3d-folds.md`, "The 3D fold") runs
//! on borrowed views rather than on a flat state: the split and the topology
//! on a borrowed crease pattern ([`crate::pattern::Pattern`]); the carry's
//! overlap test, the placement and the sliver guard on the paper landed in
//! one plane ([`Arrival`], over any [`Layers`]); and the letters' rule on two
//! faces and their order ([`letter_from_order`]).

use std::collections::BTreeSet;

use oristudio_geometry::convex::{self, HalfPlane};
use oristudio_layer_order::{FacePair, LayerOrder, LayerOrderBuilder, Letter, Violation};

use crate::crease_marks;
use crate::flat_panels::FlatPanels;
use crate::fold::closure::Analysis;
use crate::fold::layers::{FlatLayers, Layers};
use crate::fold::score::{self, Piece};
use crate::index::BoxIndex;
use crate::numerics::{MIN_FEATURE, TOL};
use crate::pattern::{CreaseKind, EdgeId, Face, FaceId, VertexId};
use crate::refusal::FoldRefusal;
use crate::state::{Geometry, State, StateParts, Topology, ring_position};
use crate::view::Direction;

type Point = [f64; 2];

/// A refolded precrease: what it remembered and what it is now.
#[derive(Debug, Clone, Copy, PartialEq, Eq, serde::Serialize)]
pub struct Refold {
    pub edge: EdgeId,
    pub remembered: Letter,
    pub letter: Letter,
}

/// What landing changed.
#[derive(Debug, Clone, PartialEq, Default)]
pub(crate) struct Landed {
    /// The new state's faces that moved.
    pub(crate) moving_faces: Vec<FaceId>,
    /// The new creases (chords), in id order.
    pub(crate) created: Vec<EdgeId>,
    pub(crate) unfolded: Vec<EdgeId>,
    pub(crate) refolded: Vec<Refold>,
    /// How many faces were split.
    pub(crate) split: usize,
}

/// A new face and where it came from.
struct NewFace {
    face: Face,
    moving: bool,
    /// The old face's position.
    old: usize,
}

/// Land the analysed fold as step `step`.
pub(crate) fn land(
    state: &State,
    analysis: &Analysis,
    step: u32,
) -> Result<(State, Landed), FoldRefusal> {
    let parts = state.parts();
    let geometry = state.geometry();
    let classes = &analysis.classified.classes;
    let nf = parts.faces.len();
    let split: Vec<bool> = (0..nf)
        .map(|f| analysis.moving[f] && analysis.has_stationary[f])
        .collect();

    // Split the moving faces that cross ℓ; a whole face moves with U, a
    // piece with its side.
    let scored = score::score(
        parts.pattern(),
        state.topology(),
        classes,
        &analysis.classified.distances,
        &split,
        step,
        state.next_ids(),
    )?;
    let new_faces: Vec<NewFace> = scored
        .faces
        .iter()
        .map(|s| NewFace {
            face: s.face.clone(),
            moving: match s.piece {
                Piece::Whole => analysis.moving[s.old],
                Piece::Positive => true,
                Piece::Negative => false,
            },
            old: s.old,
        })
        .collect();
    let pending_from = scored.chords_from();
    let class_of = |v: VertexId| score::class_of(classes, v);
    let score::Scored {
        vertices,
        child_of,
        creases,
        created,
        split: split_count,
        ..
    } = scored;
    let root = {
        let r = state
            .face_position(parts.root)
            .ok_or(FoldRefusal::UnknownRoot { face: parts.root })?;
        child_of[r]
            .iter()
            .copied()
            .find(|&a| !new_faces[a].moving)
            .or_else(|| new_faces.iter().position(|n| !n.moving))
            .ok_or(FoldRefusal::NothingStays)?
    };
    let marks = crease_marks::carry(&parts.marks, &vertices, &creases);
    let mut next = StateParts {
        sheet: parts.sheet.clone(),
        vertices,
        creases,
        faces: new_faces.iter().map(|n| n.face.clone()).collect(),
        root: new_faces[root].face.id,
        root_isometry: geometry.isometries[new_faces[root].old],
        order: LayerOrder::new(),
        view: parts.view,
        step,
        marks,
    };
    let new_topology = Topology::build(next.pattern())?;

    // Hinges: creases between a moving and a stationary face.
    let mut unfolded = Vec::new();
    let mut refolds: Vec<(usize, Letter)> = Vec::new();
    for k in 0..next.creases.len() {
        let [f, g] = match new_topology.crease_faces[k][..] {
            [f, g] => [f, g],
            _ => continue,
        };
        if new_faces[f].moving == new_faces[g].moving || k >= pending_from {
            continue;
        }
        let crease = &mut next.creases[k];
        let on_line = crease.vertices.iter().all(|&v| class_of(v) == 0);
        match (on_line, crease.kind) {
            (true, CreaseKind::Flat(remembered)) => {
                crease.kind = CreaseKind::Folded(remembered);
                refolds.push((k, remembered));
            }
            (true, CreaseKind::Folded(letter)) => {
                crease.kind = CreaseKind::Flat(letter);
                unfolded.push(crease.id);
            }
            _ => {
                return Err(FoldRefusal::DegenerateSplit {
                    face: new_faces[f].face.id,
                });
            }
        }
    }

    // Isometries, derived and checked against the prediction.
    let new_geometry = Geometry::derive(&next, &new_topology, root, TOL)?;
    let reflection = analysis.axis().reflection();
    for (a, nfce) in new_faces.iter().enumerate() {
        let old = geometry.isometries[nfce.old];
        let predicted = if nfce.moving {
            reflection.after(&old)
        } else {
            old
        };
        let points = nfce.face.ring.iter().map(|v| next.vertices[v.index()]);
        let residual = new_geometry.isometries[a].distance_on(&predicted, points);
        if residual > TOL || residual.is_nan() {
            return Err(FoldRefusal::PredictionMismatch {
                face: nfce.face.id,
                residual,
            });
        }
    }

    next.order = carry_and_place(
        state,
        analysis,
        &new_faces,
        &child_of,
        &next,
        &new_topology,
        &new_geometry,
    )?;

    // Letters of the new creases and the refolds.
    let mut refolded = Vec::with_capacity(refolds.len());
    let pending: Vec<usize> = (pending_from..next.creases.len())
        .chain(refolds.iter().map(|&(k, _)| k))
        .collect();
    for k in pending {
        let letter = derived_letter(&next, &new_topology, &new_geometry, k)?;
        next.creases[k].kind = CreaseKind::Folded(letter);
    }
    for (k, remembered) in refolds {
        if let CreaseKind::Folded(letter) = next.creases[k].kind {
            refolded.push(Refold {
                edge: next.creases[k].id,
                remembered,
                letter,
            });
        }
    }

    let moving_faces: Vec<FaceId> = new_faces
        .iter()
        .filter(|n| n.moving)
        .map(|n| n.face.id)
        .collect();
    let touched: BTreeSet<FaceId> = new_faces
        .iter()
        .filter(|n| n.moving || split[n.old])
        .map(|n| n.face.id)
        .collect();
    let landed = State::make_after(next, state, &touched)?;
    unfolded.sort_unstable();
    Ok((
        landed,
        Landed {
            moving_faces,
            created,
            unfolded,
            refolded,
            split: split_count,
        },
    ))
}

/// The new order: untouched pairs kept, children of old pairs carried by
/// class, moving × stationary pairs placed.
fn carry_and_place(
    state: &State,
    analysis: &Analysis,
    new_faces: &[NewFace],
    child_of: &[Vec<usize>],
    next: &StateParts,
    topology: &Topology,
    geometry: &Geometry,
) -> Result<LayerOrder, FoldRefusal> {
    let landed = FlatLayers::new(next, topology, geometry);
    let arrival = Arrival::new(&landed);
    let faces = state.faces();
    let touched_old: Vec<bool> = (0..faces.len())
        .map(|f| analysis.moving[f] || child_of[f].len() > 1)
        .collect();

    let mut order = LayerOrderBuilder::with_capacity(state.order().len());
    for (pair, lo_above) in state.order().pairs() {
        let Some(lo_above) = lo_above else {
            continue;
        };
        let (Some(f), Some(g)) = (
            state.face_position(pair.lo()),
            state.face_position(pair.hi()),
        ) else {
            continue;
        };
        if !touched_old[f] && !touched_old[g] {
            let (a, b) = (child_of[f][0], child_of[g][0]);
            if lo_above {
                arrival.set(&mut order, a, b)?;
            } else {
                arrival.set(&mut order, b, a)?;
            }
            continue;
        }
        for &a in &child_of[f] {
            for &b in &child_of[g] {
                if new_faces[a].moving != new_faces[b].moving || !arrival.overlap(a, b) {
                    continue;
                }
                // A moving block turns over, so its inner order reverses.
                let a_above = lo_above != new_faces[a].moving;
                if a_above {
                    arrival.set(&mut order, a, b)?;
                } else {
                    arrival.set(&mut order, b, a)?;
                }
            }
        }
    }

    let arrived: Vec<Arrived> = new_faces
        .iter()
        .map(|n| Arrived {
            moving: n.moving,
            parent: faces[n.old].id,
        })
        .collect();
    let on_top = analysis.direction == Direction::Valley;
    arrival.place::<FoldRefusal>(
        &arrived,
        |_, b| {
            Ok(match &analysis.tuck {
                Some(tuck) => !tuck.ends_above[new_faces[b].old],
                None => on_top,
            })
        },
        || {
            let narrow = crate::Unordered::new(next.clone(), [])?;
            Ok(!narrow.problem().ambiguities().is_empty())
        },
        &mut order,
    )?;
    Ok(order.build())
}

/// A face of the paper a fold landed, as the placement reads it.
#[derive(Debug, Clone, Copy)]
pub(crate) struct Arrived {
    /// Whether it moved.
    pub(crate) moving: bool,
    /// The parent's face it is, or was split from: what a sliver names, in
    /// the state the user is looking at.
    pub(crate) parent: FaceId,
}

/// The paper a fold landed in one plane, with every image's edges as
/// half-planes, made once for the order's carry and its placement: each new
/// face meets many others.
///
/// For a flat fold the plane is the whole landed state, before its gate
/// ([`FlatLayers`]); a 3D fold's is the plane its movers arrive in, where the
/// placement and the sliver guard run unchanged (`fold-3d-folds.md`, "Order
/// carry and placement").
pub(crate) struct Arrival<'a, L> {
    landed: &'a L,
    /// Per face position, its image's edge planes.
    planes: Vec<Vec<HalfPlane>>,
}

impl<'a, L: Layers> Arrival<'a, L> {
    pub(crate) fn new(landed: &'a L) -> Arrival<'a, L> {
        let planes = landed
            .images()
            .iter()
            .map(|image| convex::edge_planes(image))
            .collect();
        Arrival { landed, planes }
    }

    /// Whether the images of the faces at positions `a` and `b` overlap by
    /// more than the tolerance: which children of an ordered pair the carry
    /// keeps ordered.
    pub(crate) fn overlap(&self, a: usize, b: usize) -> bool {
        let (images, boxes) = (self.landed.images(), self.landed.boxes());
        convex::boxes_overlap(&boxes[a], &boxes[b], 0.0)
            && convex::overlaps_with_planes(
                &images[a],
                &self.planes[a],
                &images[b],
                &self.planes[b],
                TOL,
            )
    }

    /// How deep the images of the faces at `a` and `b` overlap.
    fn depth(&self, a: usize, b: usize) -> f64 {
        let images = self.landed.images();
        convex::penetration_with_planes(&images[a], &self.planes[a], &images[b], &self.planes[b])
    }

    /// Order the face at position `upper` above the one at `lower`.
    pub(crate) fn set(
        &self,
        order: &mut LayerOrderBuilder,
        upper: usize,
        lower: usize,
    ) -> Result<(), FoldRefusal> {
        let faces = self.landed.faces();
        order
            .set_above(faces[upper].id, faces[lower].id)
            .map_err(|_| FoldRefusal::DuplicateId {
                what: "face",
                id: faces[upper].id.0,
            })
    }

    /// The placement: every moving face against every stationary face of the
    /// landed paper that its image now overlaps by more than the tolerance,
    /// in `order`, on top when `moving_above` says so and underneath
    /// otherwise. `arrived` has one entry per face position.
    ///
    /// The sliver guard first: an overlap thinner than the minimum feature
    /// and than both faces is refused, naming the moving vertex deepest in
    /// the stationary face, when the flat panels the faces belong to overlap
    /// as thinly and `ambiguous` (asked once, and only then) says the landed
    /// arrangement cannot represent it at the tolerance. Width alone does not
    /// make an overlap invalid; the landed state still has to pass every
    /// ordering constraint.
    ///
    /// `moving_above` may refuse a pair, with the caller's own error: a 3D
    /// fold's mover that arrives edge on (`crate::spatial`).
    pub(crate) fn place<E: From<FoldRefusal>>(
        &self,
        arrived: &[Arrived],
        moving_above: impl Fn(usize, usize) -> Result<bool, E>,
        mut ambiguous: impl FnMut() -> Result<bool, E>,
        order: &mut LayerOrderBuilder,
    ) -> Result<(), E> {
        let landed = self.landed;
        let (images, boxes) = (landed.images(), landed.boxes());
        let stationary_boxes: Vec<[f64; 4]> = arrived
            .iter()
            .zip(boxes)
            .enumerate()
            .map(|(a, (n, b))| {
                if n.moving || !landed.contains(a) {
                    convex::bounding_box(&[])
                } else {
                    *b
                }
            })
            .collect();
        let index = BoxIndex::new(stationary_boxes);
        let mut panels = None;
        let mut ambiguity = None;
        for a in (0..arrived.len()).filter(|&a| arrived[a].moving && landed.contains(a)) {
            for b in index.query(&boxes[a], 0.0) {
                let penetration = self.depth(a, b);
                if penetration <= TOL {
                    continue;
                }
                if penetration < MIN_FEATURE && penetration < thinner(&images[a], &images[b]) - TOL
                {
                    let panels = panels.get_or_insert_with(|| {
                        FlatPanels::new(landed, |x, y| arrived[x].moving == arrived[y].moving)
                    });
                    if let Some(depth) = panels.sliver(images, a, b) {
                        let ambiguous = match ambiguity {
                            Some(known) => known,
                            None => *ambiguity.insert(ambiguous()?),
                        };
                        if ambiguous {
                            return Err(self.sliver(arrived, a, b, depth).into());
                        }
                    }
                }
                if moving_above(a, b)? {
                    self.set(order, a, b)?;
                } else {
                    self.set(order, b, a)?;
                }
            }
        }
        Ok(())
    }

    /// A sliver between the moving face at position `a` and the stationary
    /// face at `b`, named in the parent state the user is looking at: the
    /// moving vertex that lands deepest inside the stationary face, and that
    /// face (the parent's face, should the fold have split it).
    fn sliver(&self, arrived: &[Arrived], a: usize, b: usize, penetration: f64) -> FoldRefusal {
        let images = self.landed.images();
        let (at, _) = deepest(&images[a], &images[b]);
        let ring = &self.landed.faces()[a].ring;
        let front_up = self.landed.isometries()[a].front_up();
        FoldRefusal::Sliver {
            vertex: ring[ring_position(at, ring.len(), front_up)],
            face: arrived[b].parent,
            penetration,
        }
    }
}

/// The lesser width of two faces' images.
///
/// A face between μ/2 and μ wide is allowed (the thin-piece rule), and lying
/// across another face it overlaps by its own width, less than μ. That
/// overlap is the face, not a sliver between two faces, so the sliver rule
/// only refuses an overlap thinner than both faces. On the random campaign,
/// when μ was 1e-3, this exempted 31 of 685 sliver refusals; the rest were
/// overlaps of 1e-4 to 1e-3 between faces several times wider.
pub(crate) fn thinner(p: &[Point], q: &[Point]) -> f64 {
    convex::width(p).min(convex::width(q))
}

/// The vertex of `p` deepest inside `q` (the least distance to `q`'s edge
/// lines), and that depth.
pub(crate) fn deepest(p: &[Point], q: &[Point]) -> (usize, f64) {
    let planes: Vec<HalfPlane> = (0..q.len())
        .filter_map(|i| HalfPlane::left_of(q[i], q[(i + 1) % q.len()]))
        .collect();
    let mut best = (0, f64::NEG_INFINITY);
    for (i, &x) in p.iter().enumerate() {
        let depth = planes
            .iter()
            .map(|h| h.signed_distance(x))
            .fold(f64::INFINITY, f64::min);
        if depth > best.1 {
            best = (i, depth);
        }
    }
    best
}

/// The letter of the folded crease at position `k` of the landed parts, from
/// their order ([`letter_from_order`]).
fn derived_letter(
    next: &StateParts,
    topology: &Topology,
    geometry: &Geometry,
    k: usize,
) -> Result<Letter, FoldRefusal> {
    let crease = &next.creases[k];
    let [f, g] = match topology.crease_faces[k][..] {
        [f, g] => [f, g],
        _ => {
            return Err(FoldRefusal::CreaseFaceCount {
                edge: crease.id,
                faces: topology.crease_faces[k].len(),
            });
        }
    };
    letter_from_order(
        crease.id,
        [f, g].map(|x| (next.faces[x].id, geometry.isometries[x].front_up())),
        &next.order,
    )
}

/// A folded crease's letter from the order: valley iff the face of its two
/// that shows its front lies below the other (research §3.1). `faces` are
/// the crease's two faces, each with whether it shows its front toward the
/// frame's up, and `order` is theirs toward the same up: the model frame of
/// a flat state, or one plane of a 3D state (`fold-3d-folds.md`, "Letters":
/// reused per plane). Refused when both show the same side, or when the
/// order does not relate them.
pub(crate) fn letter_from_order(
    edge: EdgeId,
    faces: [(FaceId, bool); 2],
    order: &LayerOrder,
) -> Result<Letter, FoldRefusal> {
    let [(f, f_up), (g, g_up)] = faces;
    if f_up == g_up {
        return Err(FoldRefusal::HingeOrientation {
            edge,
            faces: [f, g],
            kind: "folded",
        });
    }
    let (up, other) = if f_up { (f, g) } else { (g, f) };
    match order.above(other, up) {
        Some(true) => Ok(Letter::Valley),
        Some(false) => Ok(Letter::Mountain),
        None => Err(FoldRefusal::LayerOrder {
            violations: FacePair::new(up, other)
                .map(|pair| Violation::MissingPair { pair })
                .into_iter()
                .collect(),
        }),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_deepest_vertex_names_the_sliver() {
        let q = vec![[0.0, 0.0], [1.0, 0.0], [1.0, 1.0], [0.0, 1.0]];
        let p = vec![[0.9999, 0.5], [2.0, 0.0], [2.0, 1.0]];
        let (i, depth) = deepest(&p, &q);
        assert_eq!(i, 0);
        assert!((depth - 1e-4).abs() < 1e-12);
    }
}
