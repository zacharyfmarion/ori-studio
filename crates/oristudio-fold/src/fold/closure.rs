//! What moves (plan D3 step 3, research §4.2 steps 2–4): the moving-side
//! pieces, the seed, the flaps, and the closure U.
//!
//! The closure grows the seed by two rules until nothing joins:
//!
//! - **(i) adjacency** across a crease with at least one end on the moving
//!   side. A crease with both ends on ℓ is a hinge, not adjacency; a crease
//!   entirely on the stationary side, or touching ℓ at one end only, connects
//!   nothing that moves. Without that qualifier a layer folded earlier on the
//!   stationary side would drag the layer it is hinged to along (the unit
//!   test folds a strip at y = 0.2, then its top layer at y = 0.3).
//! - **(ii) overlap**: a moving-side piece overlapping a member of U by more
//!   than [`TOL`] and lying above it (valley) or below it (mountain) joins U,
//!   because the member cannot rotate through it.
//!
//! **Flaps** are the components of rule (i) alone. U is always a union of
//! flaps, so "which flaps did the closure add" has an exact answer.
//!
//! "Everything would move" is a refusal from U, never from where ℓ sits; its
//! remedy is to pick a flap.
//!
//! # Layers
//!
//! All of it runs on [`Layers`]: a flat state, or one plane of a 3D state
//! (`fold-3d-folds.md`, "The 3D fold"). Faces the layers do not hold have no
//! piece, so they are never seeded, never joined by either rule and never in
//! a flap; a crease to one is an edge of the layers' paper. `Valley` means
//! toward the layers' up. "Everything would move" is the whole state's to
//! decide ([`nothing_stays`]): on layers that hold only part of a state, U
//! never takes the rest, so the closure's own check never refuses there.

use std::collections::{BTreeMap, VecDeque};

use oristudio_geometry::convex;
use oristudio_layer_order::{FacePair, Violation};

use crate::fold::layers::Layers;
use crate::fold::line::{Axis, Classified};
use crate::fold::section::{layer_of, tuck_target_layers};
use crate::fold::{ClosurePolicy, Placement, ResolvedSeed};
use crate::index::BoxIndex;
use crate::numerics::TOL;
use crate::pattern::FaceId;
use crate::refusal::{Fix, Flap, FoldRefusal, Refused};
use crate::state::sort_top_first;
use crate::view::Direction;

type Point = [f64; 2];

/// How a tuck reads the face its placement names.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum TuckReading<'a> {
    /// The named face alone: the plain fold's tuck, on flat paper and in a
    /// 3D fold asked with a tuck's placement.
    Face,
    /// The named face with its whole flat layer, never through the flaps of
    /// the seed's faces `seed` (positions): the compound tuck's reading of T
    /// as a layer ([`crate::fold::section::tuck_target_layers`]), for the
    /// order chooser's tucks on a plane view (`crate::spatial`), so that a
    /// precrease splitting the target's layer under the block leaves that
    /// layer whole above it, as on flat paper. Read only by the 3D fold,
    /// which the `kernel` feature builds.
    #[cfg_attr(not(feature = "kernel"), allow(dead_code))]
    Layer { seed: &'a [usize] },
}

/// A tuck's placement: the stationary faces that end above the moving block.
#[derive(Debug, Clone)]
pub(crate) struct Tuck {
    /// The positions of the faces read as the target: the named face, and
    /// for [`TuckReading::Layer`] the rest of its layer.
    targets: Vec<usize>,
    /// Per face position.
    pub(crate) ends_above: Vec<bool>,
    /// Faces rule (ii) leaves in place: they end on the side the block would
    /// otherwise sweep them from.
    keep: Vec<bool>,
}

/// Everything decided before the paper is cut.
#[derive(Debug, Clone)]
pub(crate) struct Analysis {
    pub(crate) classified: Classified,
    /// The direction in the layers' frame: for a flat state, the model
    /// frame.
    pub(crate) direction: Direction,
    /// Per face position: whether it has a vertex on the stationary side.
    pub(crate) has_stationary: Vec<bool>,
    /// Per face position: whether it is in U.
    pub(crate) moving: Vec<bool>,
    pub(crate) flaps: Vec<Flap>,
    pub(crate) picked: Vec<usize>,
    pub(crate) added: Vec<usize>,
    pub(crate) tuck: Option<Tuck>,
}

impl Analysis {
    pub(crate) fn axis(&self) -> &Axis {
        &self.classified.axis
    }

    pub(crate) fn moved_faces<L: Layers>(&self, layers: &L) -> Vec<FaceId> {
        moved(layers, &self.moving)
    }
}

fn moved<L: Layers>(layers: &L, moving: &[bool]) -> Vec<FaceId> {
    layers
        .faces()
        .iter()
        .zip(moving)
        .filter(|(_, m)| **m)
        .map(|(f, _)| f.id)
        .collect()
}

/// Pieces, seed, flaps and closure for one fold of `layers` along the
/// classified line.
pub(crate) fn analyse<L: Layers>(
    layers: &L,
    classified: Classified,
    direction: Direction,
    seed: &ResolvedSeed,
    placement: &Placement,
    policy: ClosurePolicy,
) -> Result<Analysis, Refused> {
    let side = moving_side(layers, &classified)?;
    let seed_faces = resolve_seed(layers, &side.pieces, direction, seed, &classified.axis)?;
    let mut closure = Closure::new(
        layers,
        classified,
        direction,
        side,
        placement,
        TuckReading::Face,
    )?;
    closure.grow(&seed_faces)?;
    if let Some(refused) = closure.refusal() {
        return Err(refused);
    }
    let picked = closure.picked(&seed_faces);
    let added = closure.added(&picked);
    if policy == ClosurePolicy::Refuse && !added.is_empty() {
        return Err(Refused {
            refusal: FoldRefusal::ClosureAddsFlaps {
                added: added.clone(),
            },
            fixes: vec![Fix::IncludeFlaps { flaps: added }],
        });
    }
    Ok(closure.into_analysis(picked, added))
}

/// U while it grows: the moving side, the tuck, and the faces in U so far.
///
/// [`analyse`] closes it once from a seed. The closure is monotone and
/// idempotent: both rules only ever add faces, and what a tuck keeps in place
/// does not depend on U. So the closure of a larger seed contains that of a
/// smaller one, and growing U by more faces from where it stopped gives the
/// closure of the larger seed from scratch. The depth preview
/// (`State::depth_choices`) grows it one layer at a time on that account, and
/// a 3D fold can grow it by the faces of the plane that paper off the plane
/// drags along.
pub(crate) struct Closure<'s, L> {
    layers: &'s L,
    classified: Classified,
    direction: Direction,
    side: MovingSide,
    /// Per face position: whether it has a vertex on the stationary side.
    has_stationary: Vec<bool>,
    tuck: Option<Tuck>,
    /// Per face position, its piece's box (an empty box for no piece).
    boxes: Vec<[f64; 4]>,
    index: BoxIndex,
    /// Per face position: whether it is in U.
    moving: Vec<bool>,
}

impl<'s, L: Layers> Closure<'s, L> {
    /// An empty U on `side`, the moving side of `classified`, a tuck's
    /// target read as `reading` says. Refused when a tuck's target is in no
    /// face of the layers.
    pub(crate) fn new(
        layers: &'s L,
        classified: Classified,
        direction: Direction,
        side: MovingSide,
        placement: &Placement,
        reading: TuckReading<'_>,
    ) -> Result<Closure<'s, L>, Refused> {
        let has_stationary: Vec<bool> = layers
            .faces()
            .iter()
            .enumerate()
            .map(|(f, face)| {
                layers.contains(f)
                    && face
                        .ring
                        .iter()
                        .any(|v| classified.classes[v.index()] == -1)
            })
            .collect();
        let tuck = match placement {
            Placement::OnTop => None,
            Placement::Over { at } | Placement::Under { at } => {
                let target = layers.face_named(*at).map_err(Refused::from)?;
                let targets = match reading {
                    TuckReading::Face => vec![target],
                    TuckReading::Layer { seed } => {
                        layer_of(&tuck_target_layers(layers, &side.flap_of, seed), target)
                    }
                };
                Some(tuck(
                    layers,
                    &targets,
                    matches!(placement, Placement::Under { .. }),
                    direction,
                ))
            }
        };
        let boxes: Vec<[f64; 4]> = side
            .pieces
            .iter()
            .map(|p| match p {
                Some(p) => convex::bounding_box(p),
                None => convex::bounding_box(&[]),
            })
            .collect();
        let index = BoxIndex::new(boxes.clone());
        Ok(Closure {
            layers,
            moving: vec![false; has_stationary.len()],
            classified,
            direction,
            side,
            has_stationary,
            tuck,
            boxes,
            index,
        })
    }

    /// Put `faces` (positions with a moving piece) in U and close it under
    /// both rules; whether U grew. Refused when a piece overlaps a member of
    /// U with their pair missing from the order, which a state that passed
    /// the gate never has (pieces overlap no more than their faces do).
    pub(crate) fn grow(&mut self, faces: &[usize]) -> Result<bool, Refused> {
        let layers = self.layers;
        let ids = layers.faces();
        let wants_above = self.direction == Direction::Valley;
        let mut queue = VecDeque::new();
        for &f in faces {
            if !self.moving[f] {
                self.moving[f] = true;
                queue.push_back(f);
            }
        }
        let grew = !queue.is_empty();
        while let Some(q) = queue.pop_front() {
            for &p in &self.side.adjacent[q] {
                if !self.moving[p] {
                    self.moving[p] = true;
                    queue.push_back(p);
                }
            }
            let Some(piece_q) = &self.side.pieces[q] else {
                continue;
            };
            for p in self.index.query(&self.boxes[q], TOL) {
                if self.moving[p] || self.tuck.as_ref().is_some_and(|t| t.keep[p]) {
                    continue;
                }
                let Some(piece_p) = &self.side.pieces[p] else {
                    continue;
                };
                if convex::penetration(piece_p, piece_q) <= TOL {
                    continue;
                }
                let Some(above) = layers.above(ids[p].id, ids[q].id) else {
                    return Err(missing_pair(ids[p].id, ids[q].id));
                };
                if above == wants_above {
                    self.moving[p] = true;
                    queue.push_back(p);
                }
            }
        }
        Ok(grew)
    }

    /// Why U cannot be folded: participating paper has a near miss,
    /// everything moves ([`nothing_stays`], which on layers holding only
    /// part of a state never refuses), or a tuck's target does. All stay
    /// true as U grows.
    pub(crate) fn refusal(&self) -> Option<Refused> {
        let faces = self.layers.faces();
        let moving = &self.moving;
        if let Some(refused) = self.classified.refusal_for(
            faces
                .iter()
                .zip(moving)
                .filter(|(_, m)| **m)
                .flat_map(|(face, _)| face.ring.iter().copied()),
        ) {
            return Some(refused);
        }
        if let Some(refused) = nothing_stays(moving, &self.has_stationary, &self.side.flaps) {
            return Some(refused);
        }
        // A target the fold splits keeps its stationary part, which is what
        // the block lands against; one that moves entirely is no target, nor
        // is a layer any face of which does.
        if let Some(t) = &self.tuck
            && let Some(&f) = t
                .targets
                .iter()
                .find(|&&f| moving[f] && !self.has_stationary[f])
        {
            return Some(FoldRefusal::TuckTargetMoves { face: faces[f].id }.into());
        }
        None
    }

    /// The first face of a tuck's target, in position order, that U takes,
    /// whole or split: no target at all for flat paper's compound tuck,
    /// whose closure stops at its target and refuses one it reaches
    /// (`compound::tuck`, `Tuck::closure`). Read only by the 3D fold's tucks
    /// (`crate::spatial`), which the `kernel` feature builds.
    #[cfg(feature = "kernel")]
    pub(crate) fn tuck_target_taken(&self) -> Option<FaceId> {
        let tuck = self.tuck.as_ref()?;
        let f = tuck.targets.iter().copied().find(|&f| self.moving[f])?;
        Some(self.layers.faces()[f].id)
    }

    /// The flaps of the seed's faces, ascending.
    pub(crate) fn picked(&self, seed_faces: &[usize]) -> Vec<usize> {
        let mut picked: Vec<usize> = seed_faces
            .iter()
            .filter_map(|&f| self.side.flap_of[f])
            .collect();
        picked.sort_unstable();
        picked.dedup();
        picked
    }

    /// The flaps in U beyond `picked`, ascending.
    pub(crate) fn added(&self, picked: &[usize]) -> Vec<usize> {
        let mut moving_flaps: Vec<usize> = (0..self.moving.len())
            .filter(|&f| self.moving[f])
            .filter_map(|f| self.side.flap_of[f])
            .collect();
        moving_flaps.sort_unstable();
        moving_flaps.dedup();
        moving_flaps
            .into_iter()
            .filter(|f| picked.binary_search(f).is_err())
            .collect()
    }

    /// U's faces, in id order.
    pub(crate) fn moved_faces(&self) -> Vec<FaceId> {
        moved(self.layers, &self.moving)
    }

    /// Per face position: whether it is in U so far.
    #[cfg(feature = "kernel")]
    pub(crate) fn moving(&self) -> &[bool] {
        &self.moving
    }

    /// Per face position: its image clipped to the moving side; none for a
    /// face with no piece there.
    #[cfg(feature = "kernel")]
    pub(crate) fn pieces(&self) -> &[Option<Vec<Point>>] {
        &self.side.pieces
    }

    /// Per face position: whether it has a vertex on the stationary side.
    #[cfg(feature = "kernel")]
    pub(crate) fn has_stationary(&self) -> &[bool] {
        &self.has_stationary
    }

    /// The flaps on the moving side.
    #[cfg(feature = "kernel")]
    pub(crate) fn flaps(&self) -> &[Flap] {
        &self.side.flaps
    }

    /// The snapped line and every vertex's class against it.
    #[cfg(feature = "kernel")]
    pub(crate) fn classified(&self) -> &Classified {
        &self.classified
    }

    /// U as it stands, with the flaps the seed `picked` and those the
    /// closure `added` beyond them.
    pub(crate) fn into_analysis(self, picked: Vec<usize>, added: Vec<usize>) -> Analysis {
        Analysis {
            classified: self.classified,
            direction: self.direction,
            has_stationary: self.has_stationary,
            moving: self.moving,
            flaps: self.side.flaps,
            picked,
            added,
            tuck: self.tuck,
        }
    }
}

/// Everything would move: every face of the state in U, and none with a
/// vertex on the stationary side; refused offering the flaps to pick, when
/// there is more than one.
///
/// It is the whole state's to decide (`fold-3d-folds.md`: "`NothingStays`
/// moves to the whole-state closure"). U on layers that hold only part of a
/// state never takes the faces they do not hold, so [`Closure::refusal`]'s
/// call never refuses there; the closure over the whole state, with what a
/// 3D fold carries along, asks it with its own `moving`.
pub(crate) fn nothing_stays(
    moving: &[bool],
    has_stationary: &[bool],
    flaps: &[Flap],
) -> Option<Refused> {
    if !(0..moving.len()).all(|f| moving[f] && !has_stationary[f]) {
        return None;
    }
    let fixes = if flaps.len() > 1 {
        vec![Fix::PickFlap {
            flaps: flaps.to_vec(),
        }]
    } else {
        Vec::new()
    };
    Some(Refused {
        refusal: FoldRefusal::NothingStays,
        fixes,
    })
}

/// The moving side of a classified line before any seed: its pieces, rule
/// (i) and the flaps. [`analyse`] closes it from a seed; the cross-section
/// (plan D14) reads it as it is, so the two report the same flaps.
#[derive(Debug, Clone)]
pub(crate) struct MovingSide {
    /// Per face position, its image clipped to the moving side; none for a
    /// face with no vertex there, or one the layers do not hold.
    pub(crate) pieces: Vec<Option<Vec<Point>>>,
    /// Per face position, the faces rule (i) joins it to: across a crease
    /// of the layers with an end on the moving side.
    pub(crate) adjacent: Vec<Vec<usize>>,
    pub(crate) flaps: Vec<Flap>,
    /// Per face position, its flap; none for a face without a piece.
    pub(crate) flap_of: Vec<Option<usize>>,
}

/// The pieces, adjacency and flaps of `classified`'s moving side in
/// `layers`. Refused when no face has a piece there.
pub(crate) fn moving_side<L: Layers>(
    layers: &L,
    classified: &Classified,
) -> Result<MovingSide, Refused> {
    let faces = layers.faces();
    let images = layers.images();
    let classes = &classified.classes;
    let axis = classified.axis;
    let half = axis
        .moving_half_plane()
        .ok_or(FoldRefusal::NoMovingSide)
        .map_err(Refused::from)?;
    // Pieces: each face of the layers with a vertex on the moving side,
    // clipped to it.
    let pieces: Vec<Option<Vec<Point>>> = faces
        .iter()
        .enumerate()
        .map(|(f, face)| {
            (layers.contains(f) && face.ring.iter().any(|v| classes[v.index()] == 1))
                .then(|| convex::split(&images[f], &half, TOL).inside)
                .filter(|piece| piece.len() >= 3)
        })
        .collect();
    if pieces.iter().all(Option::is_none) {
        return Err(FoldRefusal::NoMovingSide.into());
    }
    // Rule (i): creases with an end on the moving side.
    let mut adjacent: Vec<Vec<usize>> = vec![Vec::new(); faces.len()];
    for (k, crease) in layers.creases().iter().enumerate() {
        let [a, b] = crease.vertices;
        if classes[a.index()].max(classes[b.index()]) < 1 {
            continue;
        }
        if let [f, g] = layers.crease_faces(k)[..] {
            adjacent[f].push(g);
            adjacent[g].push(f);
        }
    }
    let (flaps, flap_of) = flaps_of(layers, &pieces, &adjacent, &axis);
    Ok(MovingSide {
        pieces,
        adjacent,
        flaps,
        flap_of,
    })
}

/// The components of rule (i) among the faces with a moving piece, ordered
/// by their least face id, each with a witness; and each face's flap.
fn flaps_of<L: Layers>(
    layers: &L,
    pieces: &[Option<Vec<Point>>],
    adjacent: &[Vec<usize>],
    axis: &Axis,
) -> (Vec<Flap>, Vec<Option<usize>>) {
    let nf = pieces.len();
    let mut flap_of: Vec<Option<usize>> = vec![None; nf];
    let mut flaps = Vec::new();
    for start in 0..nf {
        if pieces[start].is_none() || flap_of[start].is_some() {
            continue;
        }
        let id = flaps.len();
        let mut members = vec![start];
        flap_of[start] = Some(id);
        let mut k = 0;
        while k < members.len() {
            let f = members[k];
            k += 1;
            for &g in &adjacent[f] {
                if pieces[g].is_some() && flap_of[g].is_none() {
                    flap_of[g] = Some(id);
                    members.push(g);
                }
            }
        }
        members.sort_unstable();
        flaps.push(Flap {
            faces: members.iter().map(|&f| layers.faces()[f].id).collect(),
            witness: witness(layers, members[0], pieces, axis),
        });
    }
    // Faces are in id order and each flap starts at its least position, so
    // the flaps are already ordered by their least face id.
    (flaps, flap_of)
}

/// An interior sheet point of face `f` (one with a piece) whose image is on
/// the moving side: its moving piece's centroid, taken back to the sheet.
fn witness<L: Layers>(layers: &L, f: usize, pieces: &[Option<Vec<Point>>], axis: &Axis) -> Point {
    let centroid = pieces[f]
        .as_deref()
        .and_then(convex::centroid)
        .filter(|c| axis.distance(*c) > TOL)
        .unwrap_or_else(|| {
            let image = &layers.images()[f];
            let n = image.len() as f64;
            let sum = image
                .iter()
                .fold([0.0, 0.0], |s, p| [s[0] + p[0], s[1] + p[1]]);
            [sum[0] / n, sum[1] / n]
        });
    layers.isometries()[f].inverse().apply(centroid)
}

/// The seed's face positions, each with a moving piece. A sheet point the
/// seed names is refused when it is in no face of the layers.
pub(crate) fn resolve_seed<L: Layers>(
    layers: &L,
    pieces: &[Option<Vec<Point>>],
    direction: Direction,
    seed: &ResolvedSeed,
    axis: &Axis,
) -> Result<Vec<usize>, Refused> {
    let in_face =
        |p: Point| -> Result<usize, Refused> { layers.face_named(p).map_err(Refused::from) };
    let faces: Vec<usize> = match seed {
        ResolvedSeed::All => (0..pieces.len()).filter(|&f| pieces[f].is_some()).collect(),
        ResolvedSeed::Faces(ids) => ids
            .iter()
            .filter_map(|&id| layers.face_position(id))
            .filter(|&f| pieces[f].is_some())
            .collect(),
        ResolvedSeed::Flaps(points) => {
            let mut out = Vec::with_capacity(points.len());
            for &p in points {
                let f = in_face(p)?;
                let image = layers.isometries()[f].apply(p);
                if pieces[f].is_none() || axis.distance(image) <= TOL {
                    return Err(FoldRefusal::SeedNotOnMovingSide { point: p }.into());
                }
                out.push(f);
            }
            out
        }
        ResolvedSeed::Depth { at, layers: depth } => {
            let f = in_face(*at)?;
            let image = layers.isometries()[f].apply(*at);
            if axis.distance(image) <= TOL {
                return Err(FoldRefusal::SeedNotOnMovingSide { point: *at }.into());
            }
            let ids: Vec<FaceId> = (0..pieces.len())
                .filter(|&g| {
                    pieces[g].is_some() && convex::contains_point(&layers.images()[g], image, TOL)
                })
                .map(|g| layers.faces()[g].id)
                .collect();
            let stack = sort_top_first(&ids, layers.order()).ok_or_else(|| {
                Refused::from(FoldRefusal::LayerOrder {
                    violations: unstacked(layers, &ids),
                })
            })?;
            let k = (*depth).min(stack.len());
            let chosen: Vec<FaceId> = match direction {
                Direction::Valley => stack[..k].to_vec(),
                Direction::Mountain => stack[stack.len() - k..].to_vec(),
            };
            chosen
                .into_iter()
                .filter_map(|id| layers.face_position(id))
                .collect()
        }
    };
    if faces.is_empty() {
        return Err(FoldRefusal::EmptySeed.into());
    }
    Ok(faces)
}

/// Why a set of faces at one point has no stack: its absent pairs.
fn unstacked<L: Layers>(layers: &L, faces: &[FaceId]) -> Vec<Violation> {
    let mut out = Vec::new();
    for (i, &f) in faces.iter().enumerate() {
        for &g in &faces[i + 1..] {
            if layers.above(f, g).is_none()
                && let Some(pair) = FacePair::new(f, g)
            {
                out.push(Violation::MissingPair { pair });
            }
        }
    }
    out
}

fn missing_pair(f: FaceId, g: FaceId) -> Refused {
    FoldRefusal::LayerOrder {
        violations: FacePair::new(f, g)
            .map(|pair| Violation::MissingPair { pair })
            .into_iter()
            .collect(),
    }
    .into()
}

/// A tuck over or under the faces at positions `targets` (one face, or one
/// layer of them): the faces that end above the block are the targets'
/// upward chain (with the targets themselves for "under"); rule (ii) leaves
/// alone the faces on the side the block would otherwise sweep (upward for a
/// valley, downward for a mountain).
pub(crate) fn tuck<L: Layers>(
    layers: &L,
    targets: &[usize],
    under: bool,
    direction: Direction,
) -> Tuck {
    let nf = layers.faces().len();
    let mut over_of: BTreeMap<FaceId, Vec<FaceId>> = BTreeMap::new();
    let mut under_of: BTreeMap<FaceId, Vec<FaceId>> = BTreeMap::new();
    for (pair, lo_above) in layers.order().pairs() {
        let Some(lo_above) = lo_above else {
            continue;
        };
        let (upper, lower) = if lo_above {
            (pair.lo(), pair.hi())
        } else {
            (pair.hi(), pair.lo())
        };
        over_of.entry(lower).or_default().push(upper);
        under_of.entry(upper).or_default().push(lower);
    }
    let chain = |next: &BTreeMap<FaceId, Vec<FaceId>>| {
        let mut seen = vec![false; nf];
        let mut stack: Vec<FaceId> = targets.iter().map(|&t| layers.faces()[t].id).collect();
        while let Some(x) = stack.pop() {
            for &y in next.get(&x).map_or(&[][..], Vec::as_slice) {
                if let Some(p) = layers.face_position(y)
                    && !targets.contains(&p)
                    && !seen[p]
                {
                    seen[p] = true;
                    stack.push(y);
                }
            }
        }
        seen
    };
    let mut up = chain(&over_of);
    let mut down = chain(&under_of);
    for &target in targets {
        if under {
            up[target] = true;
        } else {
            down[target] = true;
        }
    }
    let keep = match direction {
        Direction::Valley => up.clone(),
        Direction::Mountain => down,
    };
    Tuck {
        targets: targets.to_vec(),
        ends_above: up,
        keep,
    }
}
