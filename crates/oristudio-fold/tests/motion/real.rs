//! Motions built from real flat states: the faces of a state, cut where
//! folds cut them, some flaps raised. The spike's builders
//! (`spike/fold-3d-motion`), on the engine's public surface.
//!
//! - **The fold.** A fold drawn for the state and landed by the engine: its
//!   moving paper (the faces it moves, cut along its line as the engine cuts
//!   them) turns about the line; everything else stays. On its own this is a
//!   flat parent's fold: every face lies in the table's plane, which contains
//!   the axis, so the only contacts are on the axis and the only
//!   coincidences are the start and the landing.
//! - **Standing flaps.** Other landed folds of the same state whose moving
//!   paper is disjoint from the fold's, raised to a random angle about their
//!   own lines: stationary paper standing off the table.
//! - **Carried flaps.** Landed folds whose moving paper lies inside the
//!   fold's, raised, then carried rigidly by the fold.
//!
//! Every test is on paper, not faces: each face is cut by every accepted
//! fold's line that the engine cut it by, and two folds clash when some piece
//! is moved by both (an overlap of positive area). A flap's paper meets the
//! rest only along its hinge (the flat closure moves everything joined to it
//! off its line), so the points just across its hinge say what it hangs
//! from: paper that stays for a standing flap, the fold's moving paper for a
//! carried one. The start is checked: raised flaps that pass through each
//! other are drawn again.

use std::collections::{BTreeMap, BTreeSet};
use std::f64::consts::PI;

use oristudio_fold::motion::{Axis, Motion, Polygon, Sense};
use oristudio_fold::numerics::MIN_FEATURE;
use oristudio_fold::random::{Outcome, Rng, Sequence, plain_fold};
use oristudio_fold::{
    Direction, FaceId, Folded, PlainFold, Seed, Sheet, Side, StartSide, State, VertexId,
};
use oristudio_geometry::{Line, convex};

use crate::geometry::{P3, turn_point};
use crate::oracle;

type Point = [f64; 2];

/// How the fold turns.
#[derive(Debug, Clone, Copy, PartialEq)]
pub enum Turn {
    /// To flat: π.
    Flat,
    /// A random angle in `(0.05π, π]`.
    Random,
}

#[derive(Debug, Clone, Copy, PartialEq)]
pub struct RealOptions {
    /// Folds drawn before giving up.
    pub draws: usize,
    pub standing: usize,
    pub carried: usize,
    pub turn: Turn,
}

/// The fold alone, every face on the table, turned to flat.
pub const FLAT_PARENT: RealOptions = RealOptions {
    draws: 12,
    standing: 0,
    carried: 0,
    turn: Turn::Flat,
};

/// Up to three standing and two carried flaps beside a fold turned to a
/// random angle.
pub const RAISED: RealOptions = RealOptions {
    draws: 160,
    standing: 3,
    carried: 2,
    turn: Turn::Random,
};

#[derive(Debug, Clone)]
pub struct RealMotion {
    pub motion: Motion,
    pub standing: usize,
    pub standing_faces: usize,
    pub carried: usize,
    pub carried_faces: usize,
}

/// A landed fold read back as paper.
struct Candidate {
    /// Per parent face it touches: the face's pieces (sheet coordinates,
    /// counter-clockwise) and whether each moves.
    cuts: BTreeMap<FaceId, Vec<(Vec<Point>, bool)>>,
    /// Points just across the hinge from the moving paper, in the paper that
    /// stays, with their parent face.
    hinge: Vec<(FaceId, Point)>,
    line: Line,
    side: Side,
    direction: Direction,
}

/// The parent face a landed face is (whole) or was cut from.
fn origin(parent: &State, child: &State, id: FaceId) -> Option<FaceId> {
    if parent.face(id).is_some() {
        Some(id)
    } else {
        child.face(id)?.parent
    }
}

fn vertex(state: &State, v: VertexId) -> Point {
    state.vertices()[v.0 as usize]
}

fn sheet_ring(state: &State, ring: &[VertexId]) -> Vec<Point> {
    convex::normalize(&ring.iter().map(|&v| vertex(state, v)).collect::<Vec<_>>())
}

/// Per crease, the positions of the faces whose rings run along it.
fn crease_faces(state: &State) -> Vec<Vec<usize>> {
    let mut by_edge: BTreeMap<(u32, u32), Vec<usize>> = BTreeMap::new();
    for (f, face) in state.faces().iter().enumerate() {
        let n = face.ring.len();
        for i in 0..n {
            let (a, b) = (face.ring[i].0, face.ring[(i + 1) % n].0);
            by_edge.entry((a.min(b), a.max(b))).or_default().push(f);
        }
    }
    state
        .creases()
        .iter()
        .map(|c| {
            let (a, b) = (c.vertices[0].0, c.vertices[1].0);
            by_edge
                .get(&(a.min(b), a.max(b)))
                .cloned()
                .unwrap_or_default()
        })
        .collect()
}

fn landed(parent: &State, op: &PlainFold) -> Option<Candidate> {
    let folded: Folded = parent.fold(op).ok()?;
    let child = &folded.state;
    let moving: BTreeSet<FaceId> = folded.report.moving_faces.iter().copied().collect();
    let mut cuts: BTreeMap<FaceId, Vec<(Vec<Point>, bool)>> = BTreeMap::new();
    let lineage: BTreeSet<FaceId> = moving
        .iter()
        .map(|&id| origin(parent, child, id))
        .collect::<Option<_>>()?;
    for face in child.faces() {
        let f = origin(parent, child, face.id)?;
        if lineage.contains(&f) {
            cuts.entry(f)
                .or_default()
                .push((sheet_ring(child, &face.ring), moving.contains(&face.id)));
        }
    }
    let mut hinge = Vec::new();
    for (k, faces) in crease_faces(child).iter().enumerate() {
        let [f, g] = faces[..] else {
            continue;
        };
        let (a, b) = (&child.faces()[f], &child.faces()[g]);
        let stays = match (moving.contains(&a.id), moving.contains(&b.id)) {
            (true, false) => b,
            (false, true) => a,
            _ => continue,
        };
        let [v0, v1] = child.creases()[k].vertices;
        let (p, q) = (vertex(child, v0), vertex(child, v1));
        let mid = [(p[0] + q[0]) / 2.0, (p[1] + q[1]) / 2.0];
        let ring = sheet_ring(child, &stays.ring);
        let c = convex::centroid(&ring)?;
        let d = [c[0] - mid[0], c[1] - mid[1]];
        let len = d[0].hypot(d[1]);
        let step = (MIN_FEATURE / 8.0).min(len / 2.0);
        hinge.push((
            origin(parent, child, stays.id)?,
            [mid[0] + d[0] / len * step, mid[1] + d[1] / len * step],
        ));
    }
    let analysis = &folded.report.analysis;
    Some(Candidate {
        cuts,
        hinge,
        line: analysis.line,
        side: analysis.side,
        direction: analysis.direction,
    })
}

fn campaign_candidate(parent: &State, rng: &mut Rng) -> Option<Candidate> {
    let op = plain_fold(parent, rng)?;
    landed(parent, &op)
}

/// A flap: a drawn fold's line, folding only the top one or two layers at the
/// centre of a random face (the bottom ones for a mountain), towards a random
/// side.
fn flap_candidate(parent: &State, rng: &mut Rng) -> Option<Candidate> {
    let base = plain_fold(parent, rng)?;
    let faces = parent.faces();
    let face = faces.get(rng.below(faces.len()))?;
    let at = convex::centroid(parent.face_image(face.id)?)?;
    let d = base.line.signed_distance(at);
    if d.abs() < 2.0 * MIN_FEATURE {
        return None;
    }
    let side = if d > 0.0 {
        Side::Positive
    } else {
        Side::Negative
    };
    let direction = if rng.chance(0.5) {
        Direction::Valley
    } else {
        Direction::Mountain
    };
    let stack = parent.stack_at(at)?.len().max(1);
    let layers = 1 + rng.below(stack.min(2));
    let sheet = parent.isometry(face.id)?.inverse().apply(at);
    let op =
        PlainFold::new(base.line, side, direction).with_seed(Seed::Depth { at: sheet, layers });
    landed(parent, &op)
}

/// Where a parallel flap's line goes, relative to the fold.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum Beside {
    Anywhere,
    /// On the fold's stationary side: a flap standing beside it.
    Stationary,
    /// On the fold's moving side: a flap it carries.
    Moving,
}

fn parallel_candidate(parent: &State, fold: &Candidate, rng: &mut Rng) -> Option<Candidate> {
    let all = rng.chance(0.5);
    parallel_flap(parent, fold, rng, Beside::Anywhere, all, f64::INFINITY)
}

/// A flap on a line parallel to the fold's, through a vertex image off it
/// and at most `within` from it, folding the paper beyond (away from the fold
/// line): all layers, or the top one or two at a face centre there.
fn parallel_flap(
    parent: &State,
    fold: &Candidate,
    rng: &mut Rng,
    beside: Beside,
    all: bool,
    within: f64,
) -> Option<Candidate> {
    let moving_sign = if fold.side == Side::Positive {
        1.0
    } else {
        -1.0
    };
    let images: Vec<Point> = (0..parent.vertices().len())
        .filter_map(|v| parent.vertex_image(VertexId(v as u32)))
        .filter(|&p| {
            let d = fold.line.signed_distance(p) * moving_sign;
            d.abs() <= within
                && match beside {
                    Beside::Anywhere => true,
                    Beside::Stationary => d < 0.0,
                    Beside::Moving => d > 0.0,
                }
        })
        .collect();
    let p = *images.get(rng.below(images.len()))?;
    if fold.line.signed_distance(p).abs() < 4.0 * MIN_FEATURE {
        return None;
    }
    let line = Line::from_point_direction(p, fold.line.direction())?;
    let toward_fold = line.signed_distance(fold.line.project_point(p));
    let side = if toward_fold < 0.0 {
        Side::Positive
    } else {
        Side::Negative
    };
    let direction = if rng.chance(0.5) {
        Direction::Valley
    } else {
        Direction::Mountain
    };
    let op = PlainFold::new(line, side, direction);
    let op = if all {
        op
    } else {
        let beyond: Vec<(FaceId, Point)> = parent
            .faces()
            .iter()
            .filter_map(|f| {
                let c = convex::centroid(parent.face_image(f.id)?)?;
                let s = line.signed_distance(c);
                let s = if side == Side::Positive { s } else { -s };
                (s > 2.0 * MIN_FEATURE).then_some((f.id, c))
            })
            .collect();
        let (face, at) = *beyond.get(rng.below(beyond.len()))?;
        let stack = parent.stack_at(at)?.len().max(1);
        let layers = 1 + rng.below(stack.min(2));
        let sheet = parent.isometry(face)?.inverse().apply(at);
        op.with_seed(Seed::Depth { at: sheet, layers })
    };
    landed(parent, &op)
}

/// Is the paper at `p` (of parent face `f`) moved by the candidate?
fn moves_at(c: &Candidate, f: FaceId, p: Point) -> bool {
    c.cuts.get(&f).is_some_and(|pieces| {
        pieces
            .iter()
            .any(|(ring, moving)| *moving && convex::contains_point(ring, p, -1e-12))
    })
}

const AREA: f64 = 1e-14;

/// Paper moved by both.
fn shared_area(a: &Candidate, b: &Candidate) -> f64 {
    let mut area = 0.0;
    for (f, pa) in &a.cuts {
        let Some(pb) = b.cuts.get(f) else {
            continue;
        };
        for (ra, ma) in pa {
            for (rb, mb) in pb {
                if *ma && *mb {
                    area += convex::signed_area(&convex::clip(ra, rb)).max(0.0);
                }
            }
        }
    }
    area
}

/// Paper `inner` moves that `outer` does not.
fn uncovered_area(inner: &Candidate, outer: &Candidate) -> f64 {
    let mut area = 0.0;
    for (f, pieces) in &inner.cuts {
        for (ring, moving) in pieces {
            if !*moving {
                continue;
            }
            let own = convex::signed_area(ring).max(0.0);
            let covered: f64 = outer.cuts.get(f).map_or(0.0, |po| {
                po.iter()
                    .filter(|(_, m)| *m)
                    .map(|(ro, _)| convex::signed_area(&convex::clip(ring, ro)).max(0.0))
                    .sum()
            });
            area += (own - covered).max(0.0);
        }
    }
    area
}

/// Two flaps (or a flap and the fold) that can be raised and folded
/// independently: no paper moved by both, and neither hangs from the other's
/// moving paper.
fn independent(a: &Candidate, b: &Candidate) -> bool {
    shared_area(a, b) <= AREA
        && !a.hinge.iter().any(|&(f, p)| moves_at(b, f, p))
        && !b.hinge.iter().any(|&(f, p)| moves_at(a, f, p))
}

/// A flap the fold carries: all of its moving paper is the fold's, and so is
/// what it hangs from.
fn rides_on(flap: &Candidate, fold: &Candidate) -> bool {
    uncovered_area(flap, fold) <= AREA && flap.hinge.iter().all(|&(f, p)| moves_at(fold, f, p))
}

/// The axis of a fold in the table's plane, oriented so that a positive turn
/// lifts the moving side towards +z for a valley (model frame) and away for a
/// mountain.
pub fn fold_axis(line: &Line, side: Side, direction: Direction) -> Axis {
    let foot = line.foot();
    let d = line.direction();
    let n = match side {
        Side::Positive => line.n,
        Side::Negative => [-line.n[0], -line.n[1]],
    };
    let up = d[0] * n[1] - d[1] * n[0];
    let want = match direction {
        Direction::Valley => 1.0,
        Direction::Mountain => -1.0,
    };
    let sign = if up * want >= 0.0 { 1.0 } else { -1.0 };
    Axis {
        point: [foot[0], foot[1], 0.0],
        direction: [d[0] * sign, d[1] * sign, 0.0],
    }
}

fn draw_angle(rng: &mut Rng) -> f64 {
    (0.05 + 0.9 * rng.next_f64()) * PI
}

/// A motion from `parent`: one fold, up to `standing` standing flaps and up
/// to `carried` carried ones. None when no fold lands in the draws.
pub fn real_motion(parent: &State, rng: &mut Rng, options: &RealOptions) -> Option<RealMotion> {
    // The fold: as the campaign draws it half the time (often every layer on
    // a side, which leaves room for carried flaps), otherwise the top layers
    // at a point (which leaves room for standing ones).
    let flaps_wanted = options.standing + options.carried;
    let campaign = flaps_wanted == 0 || rng.chance(0.5);
    let mut fold: Option<Candidate> = None;
    for _ in 0..options.draws {
        fold = if campaign {
            campaign_candidate(parent, rng)
        } else {
            flap_candidate(parent, rng)
        };
        if fold.is_some() {
            break;
        }
    }
    let fold = fold?;
    let mut drawn: Vec<Candidate> = Vec::new();
    if flaps_wanted > 0 {
        for _ in 0..options.draws {
            let c = if rng.chance(0.3) {
                flap_candidate(parent, rng)
            } else {
                parallel_candidate(parent, &fold, rng)
            };
            if let Some(c) = c {
                drawn.push(c);
            }
            if drawn.len() >= 4 * flaps_wanted {
                break;
            }
        }
    }
    let mut standing: Vec<(Candidate, f64)> = Vec::new();
    let mut carried: Vec<(Candidate, f64)> = Vec::new();
    for c in drawn {
        if standing
            .iter()
            .chain(carried.iter())
            .any(|(o, _)| !independent(o, &c))
        {
            continue;
        }
        let stands = independent(&c, &fold);
        let rides = !stands && rides_on(&c, &fold);
        if stands && standing.len() < options.standing {
            let angle = draw_angle(rng);
            standing.push((c, angle));
        } else if rides && carried.len() < options.carried {
            let angle = draw_angle(rng);
            carried.push((c, angle));
        }
    }
    let turn = match options.turn {
        Turn::Flat => PI,
        Turn::Random => (0.05 + 0.95 * rng.next_f64()) * PI,
    };
    // Raised flaps that pass through each other at the start: draw their
    // angles again, then drop the latest until the start is clean.
    for _ in 0..8 {
        let built = assemble(parent, &fold, &standing, &carried, turn)?;
        if start_is_clean(&built) {
            return Some(built);
        }
        for (_, a) in standing.iter_mut().chain(carried.iter_mut()) {
            *a = draw_angle(rng);
        }
    }
    while !standing.is_empty() || !carried.is_empty() {
        if carried.len() >= standing.len() {
            carried.pop();
        } else {
            standing.pop();
        }
        let built = assemble(parent, &fold, &standing, &carried, turn)?;
        if start_is_clean(&built) {
            return Some(built);
        }
    }
    assemble(parent, &fold, &standing, &carried, turn)
}

/// A heavy motion, for timing: the fold takes every layer on its side; a
/// standing flap is every layer beyond a line parallel to it on its
/// stationary side, a carried flap every layer beyond one on its moving side,
/// each raised to a drawn angle; the fold turns through π, so its whole stack
/// and the carried one sweep past the standing stack. None when no such fold
/// or flap lands in the draws.
pub fn stress_motion(parent: &State, rng: &mut Rng, draws: usize) -> Option<RealMotion> {
    let mut fold = None;
    for _ in 0..draws {
        let Some(base) = plain_fold(parent, rng) else {
            continue;
        };
        fold = landed(
            parent,
            &PlainFold::new(base.line, base.side, base.direction),
        );
        if fold.is_some() {
            break;
        }
    }
    let fold = fold?;
    // How far the fold's moving paper reaches from its line: a standing stack
    // nearer than that is in its sweep.
    let moving_sign = if fold.side == Side::Positive {
        1.0
    } else {
        -1.0
    };
    let mut reach: f64 = 0.0;
    for (f, pieces) in &fold.cuts {
        let isometry = parent.isometry(*f)?;
        for (ring, moving) in pieces {
            if *moving {
                for &q in ring {
                    reach = reach.max(fold.line.signed_distance(isometry.apply(q)) * moving_sign);
                }
            }
        }
    }
    let mut standing: Vec<(Candidate, f64)> = Vec::new();
    let mut carried: Vec<(Candidate, f64)> = Vec::new();
    for _ in 0..draws {
        if standing.is_empty()
            && let Some(c) =
                parallel_flap(parent, &fold, rng, Beside::Stationary, true, 0.8 * reach)
            && independent(&c, &fold)
        {
            standing.push((c, (0.3 + 0.4 * rng.next_f64()) * PI));
        }
        if carried.is_empty()
            && let Some(c) = parallel_flap(parent, &fold, rng, Beside::Moving, true, f64::INFINITY)
            && rides_on(&c, &fold)
            && standing.iter().all(|(s, _)| independent(s, &c))
        {
            carried.push((c, (0.2 + 0.6 * rng.next_f64()) * PI));
        }
        if !standing.is_empty() && !carried.is_empty() {
            break;
        }
    }
    if standing.is_empty() {
        return None;
    }
    for _ in 0..8 {
        let built = assemble(parent, &fold, &standing, &carried, PI)?;
        if start_is_clean(&built) {
            return Some(built);
        }
        for (_, a) in standing.iter_mut().chain(carried.iter_mut()) {
            *a = (0.2 + 0.6 * rng.next_f64()) * PI;
        }
    }
    None
}

/// The grid that gives about `faces` faces: `n × n` squares cut by one
/// diagonal family (2n² triangles), or by both (4n²) from 4,000 up.
pub fn grid_for(faces: usize) -> (usize, bool) {
    if faces >= 4000 {
        (((faces as f64 / 4.0).sqrt()).round() as usize, true)
    } else {
        (
            ((faces as f64 / 2.0).sqrt()).round().max(2.0) as usize,
            false,
        )
    }
}

fn precreased(state: State, line: Option<Line>) -> State {
    let Some(line) = line else {
        return state;
    };
    match state.precrease(&PlainFold::new(line, Side::Positive, Direction::Valley)) {
        Ok(folded) => folded.state,
        Err(_) => state,
    }
}

fn folded_along(state: State, line: Option<Line>, direction: Direction) -> State {
    let Some(line) = line else {
        return state;
    };
    match state.fold(&PlainFold::new(line, Side::Positive, direction)) {
        Ok(folded) => folded.state,
        Err(_) => state,
    }
}

/// A square precreased along an `n × n` grid and one diagonal family (both
/// with `both`), then folded in half twice and along a diagonal, all through
/// the engine: the box-pleating shape of real models near the face cap.
/// Precreases or folds the engine refuses are skipped.
pub fn grid_state(n: usize, both: bool) -> Option<State> {
    let mut state = State::flat(Sheet::square(), StartSide::Front).ok()?;
    let step = 1.0 / n as f64;
    for k in 1..n {
        let t = k as f64 * step;
        state = precreased(state, Line::from_point_direction([t, 0.0], [0.0, 1.0]));
        state = precreased(state, Line::from_point_direction([0.0, t], [1.0, 0.0]));
    }
    let span = n as i64 - 1;
    for k in -span..=span {
        let t = k as f64 * step;
        state = precreased(state, Line::from_point_direction([t, 0.0], [1.0, 1.0]));
    }
    if both {
        for k in 1..=(2 * span + 1) {
            let t = k as f64 * step;
            state = precreased(state, Line::from_point_direction([t, 0.0], [1.0, -1.0]));
        }
    }
    state = folded_along(
        state,
        Line::from_point_direction([0.5, 0.0], [0.0, 1.0]),
        Direction::Valley,
    );
    state = folded_along(
        state,
        Line::from_point_direction([0.0, 0.5], [1.0, 0.0]),
        Direction::Mountain,
    );
    Some(folded_along(
        state,
        Line::from_point_direction([0.0, 0.0], [1.0, 1.0]),
        Direction::Valley,
    ))
}

/// Raised polygons must not cross each other at the start.
fn start_is_clean(built: &RealMotion) -> bool {
    let raised = |p: &Polygon| p.points.iter().any(|q| q[2].abs() > 1e-12);
    let all: Vec<&Polygon> = built
        .motion
        .moving
        .iter()
        .chain(built.motion.stationary.iter())
        .filter(|p| raised(p))
        .collect();
    for i in 0..all.len() {
        for j in i + 1..all.len() {
            if oracle::polygons_cross(&all[i].points, &all[j].points) == Some(true) {
                return false;
            }
        }
    }
    true
}

/// A piece of a parent face and what does what to it.
struct Piece {
    ring: Vec<Point>,
    /// Moved by the fold.
    moving: bool,
    /// Raised by this flap (index into standing, then carried).
    raised: Option<usize>,
}

fn assemble(
    parent: &State,
    fold: &Candidate,
    standing: &[(Candidate, f64)],
    carried: &[(Candidate, f64)],
    turn: f64,
) -> Option<RealMotion> {
    let flaps: Vec<&(Candidate, f64)> = standing.iter().chain(carried.iter()).collect();
    let mut moving = Vec::new();
    let mut stationary = Vec::new();
    let mut standing_faces = 0;
    let mut carried_faces = 0;
    let mut next_id = 0u32;
    for face in parent.faces() {
        let f = face.id;
        let mut pieces = vec![Piece {
            ring: sheet_ring(parent, &face.ring),
            moving: false,
            raised: None,
        }];
        // Cut by the fold, then by each flap, keeping what each does.
        let mut cutters: Vec<(Option<usize>, &Candidate)> = vec![(None, fold)];
        cutters.extend(flaps.iter().enumerate().map(|(i, (c, _))| (Some(i), c)));
        for (which, c) in cutters {
            let Some(cut) = c.cuts.get(&f) else {
                continue;
            };
            let mut next = Vec::new();
            for piece in &pieces {
                for (ring, m) in cut {
                    let r = convex::clip(&piece.ring, ring);
                    if convex::signed_area(&r) <= AREA {
                        continue;
                    }
                    let mut p = Piece {
                        ring: r,
                        moving: piece.moving,
                        raised: piece.raised,
                    };
                    if *m {
                        match which {
                            None => p.moving = true,
                            Some(i) => p.raised = Some(i),
                        }
                    }
                    next.push(p);
                }
            }
            pieces = next;
        }
        let isometry = parent.isometry(f)?;
        for piece in pieces {
            let mut points: Vec<P3> = piece
                .ring
                .iter()
                .map(|&q| {
                    let m = isometry.apply(q);
                    [m[0], m[1], 0.0]
                })
                .collect();
            if let Some(i) = piece.raised {
                let (c, a) = flaps[i];
                let axis = fold_axis(&c.line, c.side, c.direction);
                points = points
                    .iter()
                    .map(|&p| turn_point(axis.point, axis.direction, *a, p))
                    .collect();
                if i < standing.len() {
                    standing_faces += 1;
                } else {
                    carried_faces += 1;
                }
            }
            let polygon = Polygon {
                id: next_id,
                points,
            };
            next_id += 1;
            if piece.moving {
                moving.push(polygon);
            } else {
                stationary.push(polygon);
            }
        }
    }
    Some(RealMotion {
        motion: Motion {
            axis: fold_axis(&fold.line, fold.side, fold.direction),
            sense: Sense::Positive,
            extent: turn,
            moving,
            stationary,
        },
        standing: standing.len(),
        standing_faces,
        carried: carried.len(),
        carried_faces,
    })
}

/// Campaign states with a landed fold and at least `least` faces: every such
/// step's parent from `sequences` sequences of the flat campaign.
pub fn campaign_parents(
    sequences: u64,
    steps: usize,
    max_faces: usize,
    least: usize,
) -> Vec<State> {
    let mut out = Vec::new();
    for seed in 0..sequences {
        let named = seed.wrapping_mul(0x2545_f491_4f6c_dd1d) ^ 0x3d_f01d;
        let drawn = Sequence::new(named, steps, max_faces).unwrap_or_else(|e| panic!("{e}"));
        for step in drawn {
            if matches!(step.outcome, Outcome::Landed(_)) && step.parent.faces().len() >= least {
                out.push(step.parent);
            }
        }
    }
    out
}
