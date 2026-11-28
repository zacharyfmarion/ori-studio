//! What moves within the fold's plane: a copy of `fold/closure.rs` run on a
//! [`PlaneView`] instead of a `State` (plan table, "Pieces, rule (i), flaps,
//! witness" and "Seed, rule (ii), refusals"; spike only, copied rather than
//! refactored).
//!
//! The differences from the original, and nothing else:
//!
//! - every face that is not in the plane has no piece, no rule (i)
//!   adjacency and no stationary vertex: paper off the plane is the 3D fold's
//!   drag-along's (`fold.rs`);
//! - a seed or tuck target outside the plane is refused (`NotInPlane`);
//! - `NothingStays` is not decided here: paper off the plane may stay, so the
//!   3D fold decides it over the whole state (plan, "`NothingStays` moves to
//!   the whole-state closure").
//!
//! `Direction::Valley` means toward the plane's up here, as it means toward
//! +z of the model frame in the original.

use std::collections::{BTreeMap, VecDeque};

use oristudio_geometry::convex;
use oristudio_layer_order::{FacePair, Violation};

use crate::fold::{ClosurePolicy, Placement, ResolvedSeed};
use crate::index::BoxIndex;
use crate::numerics::TOL;
use crate::pattern::{Face, FaceId};
use crate::refusal::{Fix, Flap, FoldRefusal, Refused};
use crate::state::{Topology, sort_top_first};
use crate::view::Direction;

use super::line::{Axis, Classified};
use super::parts::SpatialParts;
use super::plane::PlaneView;
use super::refusal::Refusal3d;

type Point = [f64; 2];

/// The plane's layers: the state's faces and creases with one plane's view.
pub(crate) struct Layers<'a> {
    pub(crate) parts: &'a SpatialParts,
    pub(crate) topology: &'a Topology,
    pub(crate) view: &'a PlaneView,
}

impl Layers<'_> {
    fn faces(&self) -> &[Face] {
        &self.parts.faces
    }

    fn above(&self, f: FaceId, g: FaceId) -> Option<bool> {
        self.view.order.above(f, g)
    }

    fn face_position(&self, id: FaceId) -> Option<usize> {
        self.parts.face_position(id)
    }

    /// `State::face_at`: the face whose sheet polygon contains `p` by more
    /// than the tolerance, over every face of the state.
    pub fn face_at(&self, p: Point) -> Option<FaceId> {
        let mut hits = (0..self.parts.faces.len())
            .filter(|&f| convex::contains_point(&self.parts.sheet_polygon(f), p, TOL));
        let first = hits.next()?;
        hits.next().is_none().then_some(self.parts.faces[first].id)
    }

    /// [`Layers::face_at`], refused unless the face is in the plane.
    fn plane_face_at(&self, p: Point) -> Result<usize, Refusal3d> {
        let f = self
            .face_at(p)
            .and_then(|id| self.face_position(id))
            .ok_or(Refusal3d::Flat(
                FoldRefusal::WitnessNotInFace { point: p }.into(),
            ))?;
        if self.view.member[f] {
            Ok(f)
        } else {
            Err(Refusal3d::NotInPlane { point: p })
        }
    }
}

#[derive(Debug, Clone)]
pub struct Tuck {
    target: usize,
    pub ends_above: Vec<bool>,
    keep: Vec<bool>,
}

#[derive(Debug, Clone)]
pub struct Analysis {
    pub classified: Classified,
    /// Valley: toward the plane's up.
    pub direction: Direction,
    pub has_stationary: Vec<bool>,
    /// Per face position: whether it is in the plane's U.
    pub moving: Vec<bool>,
    pub flaps: Vec<Flap>,
    pub picked: Vec<usize>,
    pub added: Vec<usize>,
    pub tuck: Option<Tuck>,
}

impl Analysis {
    pub fn axis(&self) -> &Axis {
        &self.classified.axis
    }
}

pub(crate) fn analyse(
    layers: &Layers<'_>,
    classified: Classified,
    direction: Direction,
    seed: &ResolvedSeed,
    placement: &Placement,
    policy: ClosurePolicy,
) -> Result<(Analysis, ClosureState), Refusal3d> {
    let side = moving_side(layers, &classified)?;
    let seed_faces = resolve_seed(layers, &side.pieces, direction, seed, &classified.axis)?;
    let mut closure = Closure::new(layers, classified, direction, side, placement)?;
    closure.grow(layers, &seed_faces)?;
    if let Some(refused) = closure.refusal(layers) {
        return Err(refused.into());
    }
    let picked = closure.picked(&seed_faces);
    let added = closure.added(&picked);
    if policy == ClosurePolicy::Refuse && !added.is_empty() {
        return Err(Refused {
            refusal: FoldRefusal::ClosureAddsFlaps {
                added: added.clone(),
            },
            fixes: vec![Fix::IncludeFlaps { flaps: added }],
        }
        .into());
    }
    let analysis = Analysis {
        classified: closure.classified.clone(),
        direction: closure.direction,
        has_stationary: closure.has_stationary.clone(),
        moving: closure.moving.clone(),
        flaps: closure.side.flaps.clone(),
        picked,
        added,
        tuck: closure.tuck.clone(),
    };
    Ok((analysis, ClosureState { closure }))
}

/// The closure kept growable: the 3D fold adds faces of the plane that
/// paper off the plane drags along, and rule (ii) runs again.
pub(crate) struct ClosureState {
    closure: Closure,
}

impl ClosureState {
    /// Add `faces` and close; whether U grew. The analysis is updated.
    pub(crate) fn grow(
        &mut self,
        layers: &Layers<'_>,
        faces: &[usize],
        analysis: &mut Analysis,
    ) -> Result<bool, Refusal3d> {
        let grew = self.closure.grow(layers, faces)?;
        if let Some(refused) = self.closure.refusal(layers) {
            return Err(refused.into());
        }
        analysis.moving = self.closure.moving.clone();
        let picked = analysis.picked.clone();
        analysis.added = self.closure.added(&picked);
        Ok(grew)
    }

    /// Whether the face (a position) has a piece on the moving side.
    pub(crate) fn has_piece(&self, f: usize) -> bool {
        self.closure.side.pieces[f].is_some()
    }
}

struct Closure {
    classified: Classified,
    direction: Direction,
    side: MovingSide,
    has_stationary: Vec<bool>,
    tuck: Option<Tuck>,
    boxes: Vec<[f64; 4]>,
    index: BoxIndex,
    moving: Vec<bool>,
}

impl Closure {
    fn new(
        layers: &Layers<'_>,
        classified: Classified,
        direction: Direction,
        side: MovingSide,
        placement: &Placement,
    ) -> Result<Closure, Refusal3d> {
        let has_stationary: Vec<bool> = layers
            .faces()
            .iter()
            .enumerate()
            .map(|(f, face)| {
                layers.view.member[f]
                    && face
                        .ring
                        .iter()
                        .any(|v| classified.classes[v.index()] == -1)
            })
            .collect();
        let tuck = match placement {
            Placement::OnTop => None,
            Placement::Over { at } | Placement::Under { at } => {
                let target = layers.plane_face_at(*at)?;
                Some(tuck(
                    layers,
                    target,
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

    fn grow(&mut self, layers: &Layers<'_>, faces: &[usize]) -> Result<bool, Refusal3d> {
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
                    return Err(missing_pair(ids[p].id, ids[q].id).into());
                };
                if above == wants_above {
                    self.moving[p] = true;
                    queue.push_back(p);
                }
            }
        }
        Ok(grew)
    }

    /// Near misses and a moving tuck target; `NothingStays` is the 3D
    /// fold's (see the module docs).
    fn refusal(&self, layers: &Layers<'_>) -> Option<Refused> {
        let faces = layers.faces();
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
        if let Some(t) = &self.tuck
            && moving[t.target]
            && !self.has_stationary[t.target]
        {
            return Some(
                FoldRefusal::TuckTargetMoves {
                    face: faces[t.target].id,
                }
                .into(),
            );
        }
        None
    }

    fn picked(&self, seed_faces: &[usize]) -> Vec<usize> {
        let mut picked: Vec<usize> = seed_faces
            .iter()
            .filter_map(|&f| self.side.flap_of[f])
            .collect();
        picked.sort_unstable();
        picked.dedup();
        picked
    }

    fn added(&self, picked: &[usize]) -> Vec<usize> {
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
}

#[derive(Debug, Clone)]
struct MovingSide {
    pieces: Vec<Option<Vec<Point>>>,
    adjacent: Vec<Vec<usize>>,
    flaps: Vec<Flap>,
    flap_of: Vec<Option<usize>>,
}

fn moving_side(layers: &Layers<'_>, classified: &Classified) -> Result<MovingSide, Refusal3d> {
    let faces = layers.faces();
    let view = layers.view;
    let classes = &classified.classes;
    let axis = classified.axis;
    let half = axis
        .moving_half_plane()
        .ok_or(Refusal3d::from(FoldRefusal::NoMovingSide))?;
    let pieces: Vec<Option<Vec<Point>>> = faces
        .iter()
        .enumerate()
        .map(|(f, face)| {
            (view.member[f] && face.ring.iter().any(|v| classes[v.index()] == 1))
                .then(|| convex::split(&view.images[f], &half, TOL).inside)
                .filter(|piece| piece.len() >= 3)
        })
        .collect();
    if pieces.iter().all(Option::is_none) {
        return Err(FoldRefusal::NoMovingSide.into());
    }
    let mut adjacent: Vec<Vec<usize>> = vec![Vec::new(); faces.len()];
    for (k, crease) in layers.parts.creases.iter().enumerate() {
        let [a, b] = crease.vertices;
        if let [f, g] = layers.topology.crease_faces[k][..] {
            if !view.member[f] || !view.member[g] {
                continue;
            }
            if classes[a.index()].max(classes[b.index()]) < 1 {
                continue;
            }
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

fn flaps_of(
    layers: &Layers<'_>,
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
    (flaps, flap_of)
}

fn witness(layers: &Layers<'_>, f: usize, pieces: &[Option<Vec<Point>>], axis: &Axis) -> Point {
    let view = layers.view;
    let centroid = pieces[f]
        .as_deref()
        .and_then(convex::centroid)
        .filter(|c| axis.distance(*c) > TOL)
        .unwrap_or_else(|| {
            let image = &view.images[f];
            let n = image.len() as f64;
            let sum = image
                .iter()
                .fold([0.0, 0.0], |s, p| [s[0] + p[0], s[1] + p[1]]);
            [sum[0] / n, sum[1] / n]
        });
    view.isometries[f].inverse().apply(centroid)
}

fn resolve_seed(
    layers: &Layers<'_>,
    pieces: &[Option<Vec<Point>>],
    direction: Direction,
    seed: &ResolvedSeed,
    axis: &Axis,
) -> Result<Vec<usize>, Refusal3d> {
    let view = layers.view;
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
                let f = layers.plane_face_at(p)?;
                let image = view.isometries[f].apply(p);
                if pieces[f].is_none() || axis.distance(image) <= TOL {
                    return Err(FoldRefusal::SeedNotOnMovingSide { point: p }.into());
                }
                out.push(f);
            }
            out
        }
        ResolvedSeed::Depth { at, layers: depth } => {
            let f = layers.plane_face_at(*at)?;
            let image = view.isometries[f].apply(*at);
            if axis.distance(image) <= TOL {
                return Err(FoldRefusal::SeedNotOnMovingSide { point: *at }.into());
            }
            let ids: Vec<FaceId> = (0..pieces.len())
                .filter(|&g| {
                    pieces[g].is_some() && convex::contains_point(&view.images[g], image, TOL)
                })
                .map(|g| layers.faces()[g].id)
                .collect();
            let stack = sort_top_first(&ids, &view.order).ok_or_else(|| {
                Refusal3d::from(FoldRefusal::LayerOrder {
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

fn unstacked(layers: &Layers<'_>, faces: &[FaceId]) -> Vec<Violation> {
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

fn tuck(layers: &Layers<'_>, target: usize, under: bool, direction: Direction) -> Tuck {
    let nf = layers.faces().len();
    let mut over_of: BTreeMap<FaceId, Vec<FaceId>> = BTreeMap::new();
    let mut under_of: BTreeMap<FaceId, Vec<FaceId>> = BTreeMap::new();
    for (pair, lo_above) in layers.view.order.pairs() {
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
        let mut stack = vec![layers.faces()[target].id];
        while let Some(x) = stack.pop() {
            for &y in next.get(&x).map_or(&[][..], Vec::as_slice) {
                if let Some(p) = layers.face_position(y)
                    && p != target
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
    if under {
        up[target] = true;
    } else {
        down[target] = true;
    }
    let keep = match direction {
        Direction::Valley => up.clone(),
        Direction::Mountain => down,
    };
    Tuck {
        target,
        ends_above: up,
        keep,
    }
}
