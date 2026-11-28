//! SPIKE (`implementation-plans/fold-3d-folds.md`, Phase 0, exit criterion
//! 5; reference only, never merged): exact first-contact checking for a
//! fold's motion, compared with 3,600-pose sampling, and timed.
//!
//! # The question
//!
//! Convex polygons turn rigidly about a fixed axis through an angle `0..θ`;
//! others stay put. At what angle does moving paper first pass through
//! stationary paper? Contact on the axis (the hinge) and moments when two
//! planes coincide are the layer rules' business: they are reported
//! separately and never as collisions.
//!
//! # The algorithm
//!
//! 1. **Axis frame.** Everything is moved rigidly so the axis is the z axis
//!    through the origin; a turn by φ is then linear in `(cos φ, sin φ)`.
//! 2. **Planes.** A moving and a stationary polygon whose planes both
//!    contain the axis can only meet on the axis or when the planes coincide,
//!    so such pairs are never tested face by face; their coincidences are
//!    listed per pair of planes ([`CoplanarMoment`]).
//! 3. **Bounds swept about the axis.** A turn keeps every point's height
//!    along the axis and its distance from it, and adds φ to its angle about
//!    it. A pair whose heights or distances do not overlap is skipped; for
//!    the rest the overlap of their angular arcs gives the windows of φ in
//!    which they can meet. The windows are then narrowed to where each
//!    polygon reaches the other's plane (the planes again, per angle: every
//!    vertex's distance is one more `a cos φ + b sin φ + c`), and a pair
//!    with nothing left is skipped.
//! 4. **Contacts in closed form** ([`events`]): two convex polygons start to
//!    meet only when a vertex of one meets the other or an edge meets an
//!    edge. Both are `a cos φ + b sin φ + c = 0` (the edge equation's
//!    quadratic terms cancel), so every candidate angle is exact. Each
//!    root is kept when the meeting point lies on both polygons, and
//!    classed as on the axis, at a coplanar moment, or genuine.
//! 5. **Between contacts the answer cannot change.** The candidate angles
//!    cut each window into pieces; one static test at the middle of each
//!    piece ([`geom::crossing`]: the two chords along the planes' common
//!    line overlap inside both polygons, off the axis) says whether the paper
//!    crosses there. The first crossing piece's left end is where paper first
//!    passes through paper: the angle the fold stops at.
//!
//! No sampling, no clocks, no randomness: pairs are taken in a fixed order,
//! ties broken by angle then ids, so the answer is a function of the input.

pub mod compare;
mod events;
pub mod geom;
pub mod real;
pub mod sample;
pub mod synth;

pub use events::{Found, Roots, edges, edges_degree2, edges_direct, subdivision_roots, trig1};
pub use geom::{BadPolygon, P3};

use std::collections::BTreeMap;
use std::f64::consts::{PI, TAU};

use geom::{AxisFrame, Prepared, Static, cross, dot, radius, rot, windows, wrap};

/// A convex planar polygon in 3D, counter-clockwise about either normal.
#[derive(Debug, Clone, PartialEq)]
pub struct Polygon {
    pub id: u32,
    pub points: Vec<P3>,
}

/// A line in 3D: the turn is right-handed about `direction`.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct Axis {
    pub point: P3,
    pub direction: P3,
}

/// Moving polygons turning about an axis through `turn` radians (in
/// `(0, 2π)`), past stationary ones.
#[derive(Debug, Clone, PartialEq)]
pub struct Motion {
    pub axis: Axis,
    pub turn: f64,
    pub moving: Vec<Polygon>,
    pub stationary: Vec<Polygon>,
}

/// The bands every verdict is decided at. Lengths are in the sheet's units
/// (longer side 1).
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct Tolerances {
    /// A contact: a vertex this close to a face (and inside it, this
    /// included), or two edges this close.
    pub contact: f64,
    /// Interiors are the polygons shrunk by this.
    pub shrink: f64,
    /// A contact within this of the axis is on the axis.
    pub axis: f64,
    /// A plane within this of the axis (normal and offset) contains it.
    pub axial: f64,
    /// Planes whose normals' cross product is shorter than this are
    /// parallel.
    pub parallel: f64,
    /// Input check: vertices off their plane, or outside an edge, by more.
    pub planar: f64,
    /// Candidate angles closer than this are one.
    pub angle: f64,
}

impl Tolerances {
    /// For comparing with sampling: as exact as double precision allows,
    /// with the axis band wide enough for snapped hinges (vertices within
    /// `numerics::EXACT` = 1e-9 of the fold line).
    pub const COMPARE: Tolerances = Tolerances {
        contact: 1e-10,
        shrink: 1e-10,
        axis: 1e-7,
        axial: 1e-9,
        parallel: 1e-9,
        planar: 1e-7,
        angle: 1e-12,
    };

    /// Fold's own band (`numerics::TOL`): a near miss within 1e-6 is a
    /// contact, refused rather than squeezed past.
    pub const FOLD: Tolerances = Tolerances {
        contact: 1e-6,
        shrink: 1e-6,
        axis: 1e-6,
        axial: 1e-9,
        parallel: 1e-9,
        planar: 1e-6,
        angle: 1e-12,
    };
}

/// Which solver the edge-edge contacts use.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum EdgeSolver {
    /// `α cos φ + β sin φ + γ = 0`, solved exactly.
    ClosedForm,
    /// The plan's route: the degree-2 expansion, fixed subdivision.
    Subdivision { pieces: usize, depth: u32 },
}

/// How much to work out.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Mode {
    /// The first crossing only, pruning pairs that cannot beat it.
    FirstCrossing,
    /// Every pair's contacts and crossing spans over the whole turn.
    Diagnostic,
}

/// A class of contacts left out on purpose, to show the comparison catches
/// the hole (never for a real check).
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Ablate {
    Nothing,
    MovingVertices,
    StationaryVertices,
    Edges,
}

#[derive(Debug, Clone, Copy, PartialEq)]
pub struct Options {
    pub tol: Tolerances,
    pub mode: Mode,
    pub edges: EdgeSolver,
    pub ablate: Ablate,
    /// Narrow each pair's windows to where each polygon reaches the other's
    /// plane before solving the edge contacts (a plane broad phase per angle).
    pub straddle: bool,
}

impl Options {
    pub fn first(tol: Tolerances) -> Options {
        Options {
            tol,
            mode: Mode::FirstCrossing,
            edges: EdgeSolver::ClosedForm,
            ablate: Ablate::Nothing,
            straddle: true,
        }
    }

    pub fn diagnostic(tol: Tolerances) -> Options {
        Options {
            mode: Mode::Diagnostic,
            ..Options::first(tol)
        }
    }
}

/// The features that met.
#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord)]
pub enum Feature {
    /// A moving vertex met the stationary face.
    MovingVertex(u16),
    /// A stationary vertex met the moving face.
    StationaryVertex(u16),
    /// Moving edge `i` (from vertex `i`) met stationary edge `j`.
    Edges(u16, u16),
}

/// What kind of contact a candidate angle is.
#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord)]
pub enum Class {
    /// Off the axis, the planes apart: paper touching paper.
    Genuine,
    /// On the axis: the layer rules'.
    Axis,
    /// The planes coincide: the layer rules'.
    Coplanar,
}

/// A contact at one angle.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct Event {
    pub angle: f64,
    pub feature: Feature,
    pub class: Class,
    /// A double root or a closest approach inside the contact band.
    pub tangent: bool,
    /// The contact point's distance from the axis.
    pub radius: f64,
}

/// How a crossing span starts.
#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord)]
pub enum Start {
    /// At a contact of this class.
    Contact(Class),
    /// Already crossing when the motion starts.
    AtStart,
    /// At a window's edge with no contact there: the bounds or the roots
    /// are wrong.
    Unexplained,
}

/// An interval of the turn over which a pair's paper crosses.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct Span {
    pub start: f64,
    pub end: f64,
    pub how: Start,
}

/// One pair's full answer (diagnostic mode).
#[derive(Debug, Clone, PartialEq)]
pub struct PairReport {
    /// Positions in the motion's lists.
    pub moving: usize,
    pub stationary: usize,
    pub windows: Vec<[f64; 2]>,
    pub events: Vec<Event>,
    pub coplanar: Vec<f64>,
    /// The moving plane is perpendicular to the axis and is the stationary
    /// plane at every angle.
    pub coplanar_throughout: bool,
    pub spans: Vec<Span>,
}

/// The first angle something happens, and between which polygons (ids).
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct Hit {
    pub angle: f64,
    pub moving: u32,
    pub stationary: u32,
    pub how: Start,
}

/// Two planes through the axis coinciding: a moving one turning onto a
/// stationary one, face on (paper on the same side of the axis).
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct CoplanarMoment {
    pub angle: f64,
    pub moving_faces: usize,
    pub stationary_faces: usize,
}

/// Where the work went.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq)]
pub struct Stats {
    pub moving: usize,
    pub stationary: usize,
    pub pairs: u64,
    /// Both planes through the axis.
    pub axial_pairs: u64,
    /// Skipped by heights, distances or arcs about the axis.
    pub bounds_pruned: u64,
    /// Skipped because one stays on one side of the other's plane.
    pub plane_pruned: u64,
    /// Skipped because they cannot meet before the best crossing so far.
    pub late_pruned: u64,
    /// Pairs whose contacts were solved.
    pub narrow: u64,
    pub roots: u64,
    pub contacts: u64,
    pub static_tests: u64,
}

#[derive(Debug, Clone, PartialEq)]
pub struct Report {
    /// Where moving paper first passes through stationary paper: the angle
    /// the fold stops at. None when the whole turn is clear.
    pub first_crossing: Option<Hit>,
    /// The first genuine contact, crossing or not (a tangency touches
    /// without crossing). Exact up to `first_crossing`.
    pub first_touch: Option<Hit>,
    /// Pairs with a contact on the axis.
    pub axis_pairs: u64,
    /// Coincidences of planes through the axis, per pair of planes.
    pub coplanar_moments: Vec<CoplanarMoment>,
    /// Pairs not both through the axis whose planes coincide at some angle.
    pub coplanar_pairs: u64,
    pub coplanar_throughout_pairs: u64,
    pub stats: Stats,
    /// Diagnostic mode: every pair that reached the narrow phase.
    pub pairs: Vec<PairReport>,
}

/// Check a motion.
pub fn check(motion: &Motion, options: &Options) -> Result<Report, BadPolygon> {
    let tol = &options.tol;
    let theta = motion.turn;
    let frame = AxisFrame::new(&motion.axis).ok_or(BadPolygon::Degenerate { id: u32::MAX })?;
    let moving: Vec<Prepared> = motion
        .moving
        .iter()
        .enumerate()
        .map(|(i, p)| Prepared::new(i, p, &frame, tol))
        .collect::<Result<_, _>>()?;
    let stationary: Vec<Prepared> = motion
        .stationary
        .iter()
        .enumerate()
        .map(|(i, p)| Prepared::new(i, p, &frame, tol))
        .collect::<Result<_, _>>()?;

    let mut stats = Stats {
        moving: moving.len(),
        stationary: stationary.len(),
        pairs: (moving.len() * stationary.len()) as u64,
        ..Stats::default()
    };
    let axial_m = moving.iter().filter(|p| p.axial).count() as u64;
    let axial_s = stationary.iter().filter(|p| p.axial).count() as u64;
    stats.axial_pairs = axial_m * axial_s;
    let coplanar_moments = axial_moments(&moving, &stationary, theta, tol);

    // Stationary polygons by their lowest height, all of them and those not
    // through the axis (the only ones an axial moving polygon is tested
    // against).
    let mut by_z: Vec<&Prepared> = stationary.iter().collect();
    by_z.sort_by(|a, b| a.z[0].total_cmp(&b.z[0]).then(a.index.cmp(&b.index)));
    let off_axis: Vec<&Prepared> = by_z.iter().copied().filter(|p| !p.axial).collect();

    let mut best: Option<Hit> = None;
    let mut touch: Option<Hit> = None;
    let mut axis_pairs = 0;
    let mut coplanar_pairs = 0;
    let mut coplanar_throughout_pairs = 0;
    let mut pairs = Vec::new();
    let mut scratch = Scratch::default();
    for a in &moving {
        let list = if a.axial { &off_axis } else { &by_z };
        let pad = tol.contact;
        let sweep = swept(a.arc, theta);
        for (k, b) in list.iter().copied().enumerate() {
            if b.z[0] > a.z[1] + pad {
                // Sorted by lowest height: none of the rest reach this one.
                stats.bounds_pruned += (list.len() - k) as u64;
                break;
            }
            if b.z[1] < a.z[0] - pad || b.rad[0] > a.rad[1] + pad || a.rad[0] > b.rad[1] + pad {
                stats.bounds_pruned += 1;
                continue;
            }
            let r_low = a.rad[0].max(b.rad[0]).max(tol.axis);
            let ang_pad = ((tol.contact + tol.axis) / r_low).min(1.0).asin() + 1e-9;
            let ws = windows(sweep, b.arc, theta, ang_pad);
            if ws.is_empty() {
                stats.bounds_pruned += 1;
                continue;
            }
            if options.mode == Mode::FirstCrossing
                && let Some(best) = best
                && ws.as_slice()[0][0] > best.angle
            {
                stats.late_pruned += 1;
                continue;
            }
            if one_side(a, b, tol) {
                stats.plane_pruned += 1;
                continue;
            }
            let ws = if options.straddle {
                let refined = straddle_windows(a, b, ws.as_slice(), theta, tol, &mut scratch);
                if refined.is_empty() {
                    stats.plane_pruned += 1;
                    continue;
                }
                if options.mode == Mode::FirstCrossing
                    && let Some(best) = best
                    && refined[0][0] > best.angle
                {
                    stats.late_pruned += 1;
                    continue;
                }
                refined
            } else {
                ws.as_slice().to_vec()
            };
            stats.narrow += 1;
            let (events, coplanar, throughout) =
                pair_events(a, b, &ws, theta, tol, options, &mut stats);
            if events.iter().any(|e| e.class == Class::Axis) {
                axis_pairs += 1;
            }
            if !coplanar.is_empty() {
                coplanar_pairs += 1;
            }
            if throughout {
                coplanar_throughout_pairs += 1;
            }
            if let Some(e) = events
                .iter()
                .filter(|e| e.class == Class::Genuine)
                .min_by(|x, y| x.angle.total_cmp(&y.angle))
            {
                let hit = Hit {
                    angle: e.angle,
                    moving: a.id,
                    stationary: b.id,
                    how: Start::Contact(Class::Genuine),
                };
                if earlier(&hit, touch.as_ref()) {
                    touch = Some(hit);
                }
            }
            let limit = match (options.mode, best) {
                (Mode::FirstCrossing, Some(best)) => best.angle,
                _ => theta,
            };
            let spans = walk(
                a,
                b,
                &ws,
                &events,
                &coplanar,
                limit,
                options.mode == Mode::FirstCrossing,
                tol,
                &mut stats,
            );
            if let Some(span) = spans.first() {
                let hit = Hit {
                    angle: span.start,
                    moving: a.id,
                    stationary: b.id,
                    how: span.how,
                };
                if earlier(&hit, best.as_ref()) {
                    best = Some(hit);
                }
            }
            if options.mode == Mode::Diagnostic {
                pairs.push(PairReport {
                    moving: a.index,
                    stationary: b.index,
                    windows: ws,
                    events,
                    coplanar,
                    coplanar_throughout: throughout,
                    spans,
                });
            }
        }
    }
    pairs.sort_by(|x, y| (x.moving, x.stationary).cmp(&(y.moving, y.stationary)));
    Ok(Report {
        first_crossing: best,
        first_touch: touch.filter(|t| best.is_none_or(|b| t.angle <= b.angle)),
        axis_pairs,
        coplanar_moments,
        coplanar_pairs,
        coplanar_throughout_pairs,
        stats,
        pairs,
    })
}

fn earlier(hit: &Hit, than: Option<&Hit>) -> bool {
    match than {
        None => true,
        Some(t) => hit
            .angle
            .total_cmp(&t.angle)
            .then(hit.moving.cmp(&t.moving))
            .then(hit.stationary.cmp(&t.stationary))
            .is_lt(),
    }
}

/// The arc a moving polygon sweeps over the turn.
fn swept(arc: geom::Arc, theta: f64) -> geom::Arc {
    let a = arc?;
    (a[1] - a[0] + theta < TAU).then_some([a[0], a[1] + theta])
}

/// One polygon stays strictly on one side of the other's plane at every
/// turn: each vertex's distance is `a cos φ + b sin φ + c`, within
/// `c ± √(a² + b²)`.
fn one_side(a: &Prepared, b: &Prepared, tol: &Tolerances) -> bool {
    let side = |ranges: &mut dyn Iterator<Item = (f64, f64)>| {
        let (mut lo, mut hi) = (f64::INFINITY, f64::NEG_INFINITY);
        for (l, h) in ranges {
            lo = lo.min(l);
            hi = hi.max(h);
        }
        lo > tol.contact || hi < -tol.contact
    };
    let mut av = a.pts.iter().map(|&v| {
        let (x, y, c) = events::moving_vertex(b.normal, b.offset, v);
        let r = x.hypot(y);
        (c - r, c + r)
    });
    if side(&mut av) {
        return true;
    }
    let mut bv = b.pts.iter().map(|&w| {
        let (x, y, c) = events::stationary_vertex(a.normal, a.offset, w);
        let r = x.hypot(y);
        (c - r, c + r)
    });
    side(&mut bv)
}

/// Buffers the per-pair work reuses, so the broad phase does not allocate.
#[derive(Debug, Default)]
struct Scratch {
    av: Vec<(f64, f64, f64)>,
    bv: Vec<(f64, f64, f64)>,
    cuts: Vec<f64>,
    pts: Vec<f64>,
}

/// The parts of the windows where each polygon reaches the other's plane
/// (within the contact band): a contact needs both. Every vertex's distance
/// from the other plane is `a cos φ + b sin φ + c`; a polygon reaches the
/// plane where the least of them is at most the band and the greatest at
/// least minus it. That can only change where some distance crosses ±band,
/// so one evaluation per piece between those angles decides the piece, and
/// a cut angle where it holds alone is kept as a window of its own.
fn straddle_windows(
    a: &Prepared,
    b: &Prepared,
    ws: &[[f64; 2]],
    theta: f64,
    tol: &Tolerances,
    scratch: &mut Scratch,
) -> Vec<[f64; 2]> {
    let Scratch { av, bv, cuts, pts } = scratch;
    av.clear();
    av.extend(
        a.pts
            .iter()
            .map(|&v| events::moving_vertex(b.normal, b.offset, v)),
    );
    bv.clear();
    bv.extend(
        b.pts
            .iter()
            .map(|&w| events::stationary_vertex(a.normal, a.offset, w)),
    );
    cuts.clear();
    for &(x, y, c) in av.iter().chain(bv.iter()) {
        for shift in [tol.contact, -tol.contact] {
            if let Roots::Angles(roots) = trig1(x, y, c - shift, 1e-15, 0.0) {
                cuts.extend(
                    roots
                        .iter()
                        .filter_map(|(phi, _)| in_turn(phi, theta, tol.angle)),
                );
            }
        }
    }
    let (av, bv, cuts) = (&*av, &*bv, &*cuts);
    let reaches = |coefs: &[(f64, f64, f64)], co: f64, s: f64| {
        let (mut lo, mut hi) = (f64::INFINITY, f64::NEG_INFINITY);
        for &(x, y, c) in coefs {
            let d = x * co + y * s + c;
            lo = lo.min(d);
            hi = hi.max(d);
        }
        lo <= tol.contact && hi >= -tol.contact
    };
    let both = |phi: f64| {
        let (s, co) = phi.sin_cos();
        reaches(av, co, s) && reaches(bv, co, s)
    };
    let mut out: Vec<[f64; 2]> = Vec::new();
    let mut add = |w: [f64; 2]| match out.last_mut() {
        Some(last) if w[0] <= last[1] + tol.angle => last[1] = last[1].max(w[1]),
        _ => out.push(w),
    };
    for w in ws {
        pts.clear();
        pts.extend([w[0], w[1]]);
        pts.extend(cuts.iter().copied().filter(|&p| p > w[0] && p < w[1]));
        pts.sort_by(f64::total_cmp);
        pts.dedup();
        for k in 0..pts.len() {
            if both(pts[k]) {
                add([pts[k], pts[k]]);
            }
            if k + 1 < pts.len() && both(0.5 * (pts[k] + pts[k + 1])) {
                add([pts[k], pts[k + 1]]);
            }
        }
    }
    out
}

/// A root in `[0, 2π)` as an angle of the turn, or none outside it: a root
/// just below 2π is the start.
fn in_turn(phi: f64, theta: f64, eps: f64) -> Option<f64> {
    if phi <= theta + eps {
        Some(phi.min(theta))
    } else if phi >= TAU - eps {
        Some(0.0)
    } else {
        None
    }
}

fn in_windows(phi: f64, ws: &[[f64; 2]], eps: f64) -> bool {
    ws.iter().any(|w| phi >= w[0] - eps && phi <= w[1] + eps)
}

/// The planes coincide at this turn.
fn coplanar_at(a: &Prepared, b: &Prepared, c: f64, s: f64, tol: &Tolerances) -> bool {
    let n1 = rot(a.normal, c, s);
    let x = cross(n1, b.normal);
    if dot(x, x) > tol.parallel * tol.parallel {
        return false;
    }
    let sigma = if dot(n1, b.normal) >= 0.0 { 1.0 } else { -1.0 };
    (a.offset - sigma * b.offset).abs() <= tol.contact
}

/// The angles at which the two planes coincide, and whether they coincide
/// throughout (the moving plane perpendicular to the axis).
fn coplanar_angles(a: &Prepared, b: &Prepared, theta: f64, tol: &Tolerances) -> (Vec<f64>, bool) {
    let mut out = Vec::new();
    let mut throughout = false;
    let na = a.normal;
    let nb = b.normal;
    for sigma in [1.0, -1.0] {
        if (na[2] - sigma * nb[2]).abs() > tol.parallel
            || (a.offset - sigma * b.offset).abs() > tol.contact
        {
            continue;
        }
        let ra = na[0].hypot(na[1]);
        let rb = nb[0].hypot(nb[1]);
        if ra <= tol.parallel && rb <= tol.parallel {
            throughout = true;
            continue;
        }
        if (ra - rb).abs() > tol.parallel {
            continue;
        }
        let phi = wrap((sigma * nb[1]).atan2(sigma * nb[0]) - na[1].atan2(na[0]));
        if let Some(phi) = in_turn(phi, theta, tol.angle) {
            out.push(phi);
        }
    }
    out.sort_by(f64::total_cmp);
    (out, throughout)
}

/// Every contact of the pair inside its windows.
fn pair_events(
    a: &Prepared,
    b: &Prepared,
    ws: &[[f64; 2]],
    theta: f64,
    tol: &Tolerances,
    options: &Options,
    stats: &mut Stats,
) -> (Vec<Event>, Vec<f64>, bool) {
    let solver = options.edges;
    let (coplanar, throughout) = coplanar_angles(a, b, theta, tol);
    let mut out = Vec::new();
    let classify = |c: f64, s: f64, r: f64| {
        if coplanar_at(a, b, c, s, tol) {
            Class::Coplanar
        } else if r <= tol.axis {
            Class::Axis
        } else {
            Class::Genuine
        }
    };
    let push = |out: &mut Vec<Event>, phi: f64, feature: Feature, tangent: bool, point: P3| {
        let (s, c) = phi.sin_cos();
        let r = radius(point);
        out.push(Event {
            angle: phi,
            feature,
            class: classify(c, s, r),
            tangent,
            radius: r,
        });
    };
    let skip = |what: Ablate| options.ablate == what;
    // Moving vertices against the stationary face.
    for (i, &v) in a.pts.iter().enumerate() {
        if skip(Ablate::MovingVertices) {
            break;
        }
        let (x, y, c) = events::moving_vertex(b.normal, b.offset, v);
        if let Roots::Angles(roots) = trig1(x, y, c, 1e-15, tol.contact) {
            for (phi, tangent) in roots.iter() {
                stats.roots += 1;
                let Some(phi) = in_turn(phi, theta, tol.angle) else {
                    continue;
                };
                if !in_windows(phi, ws, tol.angle) {
                    continue;
                }
                let (s, co) = phi.sin_cos();
                let p = rot(v, co, s);
                if b.contains(p, tol.contact) {
                    push(&mut out, phi, Feature::MovingVertex(i as u16), tangent, p);
                }
            }
        }
    }
    // Stationary vertices against the moving face.
    for (j, &w) in b.pts.iter().enumerate() {
        if skip(Ablate::StationaryVertices) {
            break;
        }
        let (x, y, c) = events::stationary_vertex(a.normal, a.offset, w);
        if let Roots::Angles(roots) = trig1(x, y, c, 1e-15, tol.contact) {
            for (phi, tangent) in roots.iter() {
                stats.roots += 1;
                let Some(phi) = in_turn(phi, theta, tol.angle) else {
                    continue;
                };
                if !in_windows(phi, ws, tol.angle) {
                    continue;
                }
                let (s, co) = phi.sin_cos();
                let q = rot(w, co, -s);
                if a.contains(q, tol.contact) {
                    push(
                        &mut out,
                        phi,
                        Feature::StationaryVertex(j as u16),
                        tangent,
                        w,
                    );
                }
            }
        }
    }
    // Edges against edges.
    let (na, nb) = (a.len(), b.len());
    for i in 0..na {
        if skip(Ablate::Edges) {
            break;
        }
        let (v0, v1) = (a.pts[i], a.pts[(i + 1) % na]);
        for j in 0..nb {
            let (w0, w1) = (b.pts[j], b.pts[(j + 1) % nb]);
            let handle = |phi: f64, tangent: bool, out: &mut Vec<Event>, stats: &mut Stats| {
                stats.roots += 1;
                let Some(phi) = in_turn(phi, theta, tol.angle) else {
                    return;
                };
                if !in_windows(phi, ws, tol.angle) {
                    return;
                }
                if let Some(p) = edge_contact(v0, v1, w0, w1, phi, tol) {
                    push(out, phi, Feature::Edges(i as u16, j as u16), tangent, p);
                }
            };
            match solver {
                EdgeSolver::ClosedForm => {
                    let (al, be, ga, scale) = events::edges(v0, v1, w0, w1);
                    let found = match trig1(al, be, ga, 1e-14 * scale, 0.0) {
                        Roots::Angles(r) if !r.is_empty() => r,
                        // A closest approach of the two lines inside the
                        // band, when they never quite meet.
                        _ => near_miss(v0, v1, w0, w1, tol),
                    };
                    for (phi, tangent) in found.iter() {
                        handle(phi, tangent, &mut out, stats);
                    }
                }
                EdgeSolver::Subdivision { pieces, depth } => {
                    let k = edges_degree2(v0, v1, w0, w1);
                    for (phi, tangent) in subdivision_roots(&k, pieces, depth) {
                        handle(phi, tangent, &mut out, stats);
                    }
                }
            }
        }
    }
    stats.contacts += out.len() as u64;
    out.sort_by(|x, y| x.angle.total_cmp(&y.angle).then(x.feature.cmp(&y.feature)));
    (out, coplanar, throughout)
}

/// The two lines' closest approach angle when it is inside the contact band
/// but they never meet.
fn near_miss(v0: P3, v1: P3, w0: P3, w1: P3, tol: &Tolerances) -> Found {
    let (al, be, ga, _) = events::edges(v0, v1, w0, w1);
    let r = al.hypot(be);
    if r == 0.0 {
        return Found::NONE;
    }
    let delta = be.atan2(al);
    let at = if -ga / r >= 1.0 { delta } else { delta + PI };
    let at = wrap(at);
    let (s, c) = at.sin_cos();
    let e = geom::sub(rot(v1, c, s), rot(v0, c, s));
    let f = geom::sub(w1, w0);
    let ef = geom::norm(cross(e, f));
    if ef == 0.0 {
        return Found::NONE;
    }
    let distance = (al * c + be * s + ga).abs() / ef;
    if distance <= tol.contact {
        Found::one(at, true)
    } else {
        Found::NONE
    }
}

/// Where the turned moving edge meets the stationary one, if it does within
/// the contact band and inside both segments.
fn edge_contact(v0: P3, v1: P3, w0: P3, w1: P3, phi: f64, tol: &Tolerances) -> Option<P3> {
    let (s, c) = phi.sin_cos();
    let p0 = rot(v0, c, s);
    let d1 = geom::sub(rot(v1, c, s), p0);
    let d2 = geom::sub(w1, w0);
    let r = geom::sub(p0, w0);
    let aa = dot(d1, d1);
    let bb = dot(d1, d2);
    let cc = dot(d2, d2);
    let dd = dot(d1, r);
    let ee = dot(d2, r);
    let denom = aa * cc - bb * bb;
    if denom <= 1e-24 * aa * cc {
        return None;
    }
    let t1 = (bb * ee - cc * dd) / denom;
    let t2 = (aa * ee - bb * dd) / denom;
    let m1 = tol.contact / aa.sqrt();
    let m2 = tol.contact / cc.sqrt();
    if t1 < -m1 || t1 > 1.0 + m1 || t2 < -m2 || t2 > 1.0 + m2 {
        return None;
    }
    let q1 = geom::add(p0, geom::scale(d1, t1));
    let q2 = geom::add(w0, geom::scale(d2, t2));
    if geom::norm(geom::sub(q1, q2)) > 2.0 * tol.contact {
        return None;
    }
    Some(geom::scale(geom::add(q1, q2), 0.5))
}

/// The crossing spans of a pair: the windows cut at every contact and
/// coplanar moment, one static test per piece. Pieces starting after
/// `limit` are not tested; with `first`, the walk stops at the first span.
#[allow(clippy::too_many_arguments)]
fn walk(
    a: &Prepared,
    b: &Prepared,
    ws: &[[f64; 2]],
    events: &[Event],
    coplanar: &[f64],
    limit: f64,
    first: bool,
    tol: &Tolerances,
    stats: &mut Stats,
) -> Vec<Span> {
    let mut spans: Vec<Span> = Vec::new();
    for w in ws {
        let mut cuts: Vec<f64> = vec![w[0], w[1]];
        cuts.extend(
            events
                .iter()
                .map(|e| e.angle)
                .filter(|&x| x > w[0] && x < w[1]),
        );
        cuts.extend(coplanar.iter().copied().filter(|&x| x > w[0] && x < w[1]));
        cuts.sort_by(f64::total_cmp);
        cuts.dedup_by(|x, y| (*x - *y).abs() <= tol.angle);
        let mut open: Option<Span> = None;
        for k in 0..cuts.len().saturating_sub(1) {
            let (lo, hi) = (cuts[k], cuts[k + 1]);
            // A piece starting exactly at the best crossing so far is still
            // tested: a tie is then broken by ids, not by which pair came
            // first.
            if lo > limit {
                break;
            }
            let mid = 0.5 * (lo + hi);
            let (s, c) = mid.sin_cos();
            stats.static_tests += 1;
            let crossing = geom::crossing(a, b, c, s, tol) == Static::Crossing;
            match (crossing, open.as_mut()) {
                (true, Some(span)) => span.end = hi,
                (true, None) => {
                    let how = start_of(lo, w[0], events, tol);
                    open = Some(Span {
                        start: lo,
                        end: hi,
                        how,
                    });
                    if first {
                        break;
                    }
                }
                (false, Some(_)) => {
                    if let Some(span) = open.take() {
                        spans.push(span);
                    }
                }
                (false, None) => {}
            }
        }
        if let Some(span) = open.take() {
            spans.push(span);
        }
        if first && !spans.is_empty() {
            break;
        }
    }
    spans.sort_by(|x, y| x.start.total_cmp(&y.start));
    spans
}

/// What starts a crossing at `at`: the best class among the contacts there,
/// the motion's start, or nothing (a bug in the bounds or the roots).
fn start_of(at: f64, window_start: f64, events: &[Event], tol: &Tolerances) -> Start {
    let here = events
        .iter()
        .filter(|e| (e.angle - at).abs() <= tol.angle)
        .map(|e| e.class)
        .min();
    match here {
        Some(class) => Start::Contact(class),
        None if at <= tol.angle => Start::AtStart,
        None if (at - window_start).abs() <= tol.angle => Start::Unexplained,
        None => Start::Unexplained,
    }
}

/// Coincidences of the planes through the axis: moving paper on one side of
/// the axis turning onto stationary paper on the same side. Planes are
/// grouped by the direction their paper leaves the axis in.
fn axial_moments(
    moving: &[Prepared],
    stationary: &[Prepared],
    theta: f64,
    tol: &Tolerances,
) -> Vec<CoplanarMoment> {
    let sides = |list: &[Prepared]| {
        let mut out: BTreeMap<i64, usize> = BTreeMap::new();
        for p in list.iter().filter(|p| p.axial) {
            // The plane's direction away from the axis, perpendicular to it.
            let dir = [-p.normal[1], p.normal[0]];
            let len = dir[0].hypot(dir[1]);
            if len == 0.0 {
                continue;
            }
            let mut plus = false;
            let mut minus = false;
            for (q, &r) in p.pts.iter().zip(&p.r) {
                if r > tol.axis {
                    if q[0] * dir[0] + q[1] * dir[1] > 0.0 {
                        plus = true;
                    } else {
                        minus = true;
                    }
                }
            }
            let base = dir[1].atan2(dir[0]);
            for (on, angle) in [(plus, base), (minus, base + PI)] {
                if on {
                    *out.entry((wrap(angle) * 1e9).round() as i64).or_default() += 1;
                }
            }
        }
        out
    };
    let m = sides(moving);
    let s = sides(stationary);
    let mut out = Vec::new();
    for (&pm, &count_m) in &m {
        for (&ps, &count_s) in &s {
            let phi = wrap((ps - pm) as f64 * 1e-9);
            if let Some(phi) = in_turn(phi, theta, 1e-9) {
                out.push(CoplanarMoment {
                    angle: phi,
                    moving_faces: count_m,
                    stationary_faces: count_s,
                });
            }
        }
    }
    out.sort_by(|x, y| x.angle.total_cmp(&y.angle));
    out
}
