//! SPIKE (`implementation-plans/fold-3d-folds.md`, Phase 0, exit criterion
//! 5; reference only, never merged): exact first-contact checking for a
//! fold's motion, compared with 3,600-pose sampling, and timed.
//!
//! # The question
//!
//! Convex polygons turn rigidly about a fixed axis through an angle `0..θ`;
//! others stay put. At what angle does moving paper first pass through
//! stationary paper? Contact on the axis (the hinge), the start (the
//! departure rule's) and the landing (the arrival rule's) are reported, never
//! stops. Everything in between is decided here, including the moments when
//! two planes coincide.
//!
//! # The algorithm
//!
//! 1. **Axis frame.** Everything is moved rigidly so the axis is the z axis
//!    through the origin; a turn by φ is then linear in `(cos φ, sin φ)`.
//! 2. **Planes through the axis.** A moving and a stationary polygon whose
//!    planes both contain the axis can only meet on the axis or when the
//!    planes coincide. Each coincidence strictly inside the turn is a
//!    footprint test in the common plane ([`geom::images_overlap`]): paper
//!    of both on the same side of the axis that overlaps passes through
//!    there, face on, at that instant (D2's angular rule).
//! 3. **Bounds swept about the axis.** A turn keeps every point's height
//!    along the axis and its distance from it, and adds φ to its angle about
//!    it. A pair whose heights or distances do not overlap is skipped; for
//!    the rest the overlap of their angular arcs gives the windows of φ in
//!    which they can meet. The windows are then narrowed to where each
//!    polygon reaches the other's plane (every vertex's distance from the
//!    other plane is one more `a cos φ + b sin φ + c`).
//! 4. **Contacts in closed form** ([`events`]): two convex polygons start to
//!    meet only when a vertex of one meets the other or an edge meets an
//!    edge. Both are `a cos φ + b sin φ + c = 0` (the edge equation's
//!    quadratic terms cancel), so every candidate angle is exact. Each
//!    root is kept when the meeting point lies on both polygons, and
//!    classed as on the axis, at a coplanar moment, or genuine.
//! 5. **Between cuts the answer cannot change.** The static test
//!    ([`geom::crossing`]) has three bands, and each band's edge is a cut of
//!    its own, so that it too is exact: contacts (where the chords start and
//!    stop overlapping), the angles where a point at `tol.axis` from the axis
//!    on a shrunk edge reaches the other plane (where a chord leaves the axis
//!    band), and the angles where a vertex is `tol.depth` from the other
//!    plane (where a crossing gets deeper than the depth band). One static
//!    test per piece. A crossing is a run of crossing pieces at least one of
//!    which is deeper than the band; it starts where the run starts, at the
//!    contact. A run that never gets deeper is a touch (a dip), unless it
//!    takes the moving paper from one side of the stationary paper to the
//!    other ([`geom::side_over`] before and after it): a sweep through
//!    nearly coplanar paper is shallower than every band and still through.
//! 6. **Coplanar moments.** Where the planes coincide by Edit's test (normals
//!    within `tol.parallel`, offsets within `tol.contact`) strictly inside
//!    the turn, paper that overlaps there passes through face on: a stop,
//!    at that instant. A moving plane perpendicular to the axis coincides
//!    with a stationary one throughout and turns within it; where its
//!    footprint first comes to overlap the other's it slides into it edge on
//!    (the plan's `edge_on_contact`), unless the two overlap from the start
//!    (a stacked layer sliding over another: reported, the layer rules').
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

use geom::{AxisFrame, P2, Prepared, Static, area2, ccw, cross, dot, radius, rot, windows, wrap};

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
    /// included), or two edges this close. Also the offset bar of Edit's
    /// coplanarity (`distance_relative` times the span).
    pub contact: f64,
    /// Interiors are the polygons shrunk by this.
    pub shrink: f64,
    /// A crossing must take each polygon farther than this beyond the
    /// other's plane on both sides; one that never does is a touch.
    pub depth: f64,
    /// A contact within this of the axis is on the axis, and a crossing must
    /// reach farther than this from it.
    pub axis: f64,
    /// A plane within this of the axis (normal and offset) contains it.
    pub axial: f64,
    /// Planes whose normals differ by at most this angle (radians) are
    /// parallel: Edit's `angle_radians`.
    pub parallel: f64,
    /// Paper lying in one plane overlaps when the shared area of the two
    /// footprints, each shrunk by `shrink`, exceeds this: Edit's
    /// `overlap_area_relative` times the span squared.
    pub area: f64,
    /// Input check: vertices off their plane, or outside an edge, by more.
    pub planar: f64,
    /// Candidate angles closer than this are one.
    pub angle: f64,
}

impl Tolerances {
    /// For comparing with sampling: as exact as double precision allows.
    /// `parallel` times the largest polygon (1.5) stays under `depth`, so a
    /// crossing between planes Edit's test would call parallel is never
    /// deeper than the depth band, whatever the plane's tilt.
    pub const COMPARE: Tolerances = Tolerances {
        contact: 1e-10,
        shrink: 1e-10,
        depth: 1e-10,
        axis: 1e-7,
        axial: 1e-12,
        parallel: 5e-11,
        area: 1e-20,
        planar: 1e-7,
        angle: 1e-12,
    };

    /// Fold's band (`numerics::TOL`, 1e-6 of the sheet) and Edit's 3D
    /// tolerances (`Fold3dTolerances::DEFAULT`: 1e-7 rad, 1e-6 of the span,
    /// 1e-9 of the span squared), per D12. A near miss within TOL is a
    /// contact; a crossing shallower than TOL is a touch; a plane within TOL
    /// of the fold line contains it.
    pub const FOLD: Tolerances = Tolerances {
        contact: 1e-6,
        shrink: 1e-6,
        depth: 1e-6,
        axis: 1e-6,
        axial: 1e-6,
        parallel: 1e-7,
        area: 1e-9,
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
}

impl Options {
    pub fn first(tol: Tolerances) -> Options {
        Options {
            tol,
            mode: Mode::FirstCrossing,
            edges: EdgeSolver::ClosedForm,
            ablate: Ablate::Nothing,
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
    /// The planes coincide (Edit's test).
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
    /// Where the crossing's chord reaches out of the axis band: it grew from
    /// the hinge (a cut from [`Prepared::band`]).
    AxisBand,
    /// Face on through paper at a moment the planes coincide: an instant.
    PassThrough,
    /// Edge on into paper in the same plane (a moving plane perpendicular to
    /// the axis).
    EdgeOn,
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
    /// An angle inside the span where the crossing is deeper than the depth
    /// band (for a pass-through, the instant; edge on, inside the overlap).
    /// None for a crossing that never gets deeper than the band but takes
    /// the moving paper from one side of the other to the other: a sweep
    /// through nearly coplanar paper.
    pub deep_at: Option<f64>,
}

/// One pair's full answer (diagnostic mode).
#[derive(Debug, Clone, PartialEq)]
pub struct PairReport {
    /// Positions in the motion's lists.
    pub moving: usize,
    pub stationary: usize,
    pub windows: Vec<[f64; 2]>,
    pub events: Vec<Event>,
    /// Angles strictly inside the turn at which the planes coincide.
    pub coplanar: Vec<f64>,
    /// The moving plane is perpendicular to the axis and is the stationary
    /// plane at every angle.
    pub coplanar_throughout: bool,
    /// Coplanar throughout and overlapping from the start: a stacked layer
    /// sliding over another (the layer rules').
    pub sliding: bool,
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
    /// Footprint tests at coplanar moments, and in-plane sweeps.
    pub footprint_tests: u64,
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
    /// Of those, overlapping from the start (stacked layers sliding).
    pub sliding_pairs: u64,
    pub stats: Stats,
    /// Diagnostic mode: every pair that reached the narrow phase, or whose
    /// planes both contain the axis and coincide inside the turn.
    pub pairs: Vec<PairReport>,
}

/// The running answer over the pairs.
struct Search {
    first: bool,
    best: Option<Hit>,
    touch: Option<Hit>,
    pairs: Vec<PairReport>,
}

impl Search {
    /// The best crossing so far, which a pair must reach to matter.
    fn limit(&self, theta: f64) -> f64 {
        match (self.first, self.best) {
            (true, Some(best)) => best.angle,
            _ => theta,
        }
    }

    fn offer(&mut self, a: &Prepared, b: &Prepared, span: &Span) {
        let hit = Hit {
            angle: span.start,
            moving: a.id,
            stationary: b.id,
            how: span.how,
        };
        if earlier(&hit, self.best.as_ref()) {
            self.best = Some(hit);
        }
    }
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
    let mut search = Search {
        first: options.mode == Mode::FirstCrossing,
        best: None,
        touch: None,
        pairs: Vec::new(),
    };
    axial_pairs(&moving, &stationary, theta, tol, &mut search, &mut stats);

    // Stationary polygons by their lowest height, all of them and those not
    // through the axis (the only ones an axial moving polygon is tested
    // against).
    let mut by_z: Vec<&Prepared> = stationary.iter().collect();
    by_z.sort_by(|a, b| a.z[0].total_cmp(&b.z[0]).then(a.index.cmp(&b.index)));
    let off_axis: Vec<&Prepared> = by_z.iter().copied().filter(|p| !p.axial).collect();

    let mut axis_pairs = 0;
    let mut coplanar_pairs = 0;
    let mut coplanar_throughout_pairs = 0;
    let mut sliding_pairs = 0;
    let mut scratch = Scratch::default();
    for a in &moving {
        let list = if a.axial { &off_axis } else { &by_z };
        let pad = tol.contact;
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
            // The moving arc at rest: `windows` turns it by φ itself.
            let ws = windows(a.arc, b.arc, theta, ang_pad);
            if ws.is_empty() {
                stats.bounds_pruned += 1;
                continue;
            }
            let limit = search.limit(theta);
            if search.first && ws.as_slice()[0][0] > limit {
                stats.late_pruned += 1;
                continue;
            }
            if one_side(a, b, tol) {
                stats.plane_pruned += 1;
                continue;
            }
            let near = near_windows(a, b, ws.as_slice(), theta, tol, &mut scratch);
            if near.is_empty() {
                stats.plane_pruned += 1;
                continue;
            }
            if search.first && near[0][0] > limit {
                stats.late_pruned += 1;
                continue;
            }
            stats.narrow += 1;
            let (moments, throughout) = coplanar_angles(a, b, theta, tol);
            let moments: Vec<f64> = moments
                .into_iter()
                .filter(|&m| in_windows(m, &near, tol.angle))
                .collect();
            let events = pair_events(a, b, &near, theta, tol, options, &mut stats);
            if events.iter().any(|e| e.class == Class::Axis) {
                axis_pairs += 1;
            }
            if !moments.is_empty() {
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
                if earlier(&hit, search.touch.as_ref()) {
                    search.touch = Some(hit);
                }
            }
            let cuts = Cuts {
                events: &events,
                moments: &moments,
                band: band_cuts(a, b, theta, tol),
                depth: &scratch.depth_cuts,
                theta,
            };
            let mut spans = walk(a, b, &near, &cuts, limit, search.first, tol, &mut stats);
            for &m in &moments {
                if m > limit {
                    continue;
                }
                stats.footprint_tests += 1;
                if passes_through(a, b, m, tol) {
                    spans.push(Span {
                        start: m,
                        end: m,
                        how: Start::PassThrough,
                        deep_at: Some(m),
                    });
                }
            }
            let mut sliding = false;
            if throughout {
                stats.footprint_tests += 1;
                match in_plane(a, b, theta, tol, &mut stats) {
                    InPlane::Sliding => sliding = true,
                    InPlane::EdgeOn(found) => spans.extend(found),
                }
            }
            sliding_pairs += u64::from(sliding);
            spans.sort_by(|x, y| x.start.total_cmp(&y.start));
            if let Some(span) = spans.first() {
                search.offer(a, b, span);
            }
            if !search.first {
                search.pairs.push(PairReport {
                    moving: a.index,
                    stationary: b.index,
                    windows: near,
                    events,
                    coplanar: moments,
                    coplanar_throughout: throughout,
                    sliding,
                    spans,
                });
            }
        }
    }
    let Search {
        best,
        touch,
        mut pairs,
        ..
    } = search;
    pairs.sort_by_key(|p| (p.moving, p.stationary));
    Ok(Report {
        first_crossing: best,
        first_touch: touch.filter(|t| best.is_none_or(|b| t.angle <= b.angle)),
        axis_pairs,
        coplanar_moments,
        coplanar_pairs,
        coplanar_throughout_pairs,
        sliding_pairs,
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

/// A coincidence of two planes counts when its band (the angles at which
/// the normals stay within `tol.parallel`) lies strictly inside the turn:
/// coplanar at the start is the departure rule's, at the end the arrival
/// rule's.
fn inside_turn(at: f64, half_width: f64, theta: f64) -> bool {
    at - half_width > 0.0 && at + half_width < theta
}

/// Pairs whose planes both contain the axis: a footprint test at each
/// coincidence strictly inside the turn. The moving plane at direction `α`
/// meets the stationary one at `β` when turned by `β − α` (footprints as
/// drawn) or by `β − α + π` (the moving one mirrored in `s`). Stationary
/// planes are sorted by their direction mod π, so only those a coincidence
/// inside the turn can reach are visited (none on a flat parent, where every
/// plane is the table).
fn axial_pairs(
    moving: &[Prepared],
    stationary: &[Prepared],
    theta: f64,
    tol: &Tolerances,
    search: &mut Search,
    stats: &mut Stats,
) {
    let margin = tol.parallel;
    let mut sorted: Vec<(f64, &Prepared, &[P2])> = stationary
        .iter()
        .filter_map(|p| {
            p.axial_image
                .as_ref()
                .map(|(dir, image)| (dir.rem_euclid(PI), p, image.as_slice()))
        })
        .collect();
    sorted.sort_by(|x, y| x.0.total_cmp(&y.0).then(x.1.index.cmp(&y.1.index)));
    let keys: Vec<f64> = sorted.iter().map(|e| e.0).collect();
    // Offsets of the stationary direction mod π that put a coincidence
    // inside the turn: (margin, θ − margin) itself, and past a half turn
    // also [0, θ − π − margin). Widened by a little: each pair is then
    // tested exactly.
    let slack = 1e-9;
    let mut ranges = vec![[margin - slack, (theta - margin).min(PI) + slack]];
    if theta - PI - margin > 0.0 {
        ranges.push([-slack, theta - PI - margin + slack]);
    }
    for a in moving {
        let Some((alpha, image_a)) = a.axial_image.as_ref() else {
            continue;
        };
        let mirrored: Vec<P2> = ccw(image_a.iter().map(|&[s, z]| [-s, z]).collect());
        let base = alpha.rem_euclid(PI);
        let mut candidates: Vec<usize> = Vec::new();
        for r in &ranges {
            for (lo, hi) in arc_ranges(base + r[0], base + r[1]) {
                let from = keys.partition_point(|&k| k < lo);
                let to = keys.partition_point(|&k| k <= hi);
                candidates.extend(from..to);
            }
        }
        candidates.sort_unstable();
        candidates.dedup();
        for i in candidates {
            let (_, b, image_b) = sorted[i];
            let Some((beta, _)) = b.axial_image.as_ref() else {
                continue;
            };
            let at = wrap(beta - alpha);
            let mut coplanar = Vec::new();
            let mut spans = Vec::new();
            for (phi, image) in [(at, image_a.as_slice()), (wrap(at + PI), &mirrored[..])] {
                if !inside_turn(phi, margin, theta) {
                    continue;
                }
                coplanar.push(phi);
                if phi > search.limit(theta) {
                    continue;
                }
                stats.footprint_tests += 1;
                if geom::images_overlap(image, image_b, tol) {
                    spans.push(Span {
                        start: phi,
                        end: phi,
                        how: Start::PassThrough,
                        deep_at: Some(phi),
                    });
                }
            }
            if coplanar.is_empty() {
                continue;
            }
            spans.sort_by(|x, y| x.start.total_cmp(&y.start));
            coplanar.sort_by(f64::total_cmp);
            if let Some(span) = spans.first() {
                search.offer(a, b, span);
            }
            if !search.first {
                search.pairs.push(PairReport {
                    moving: a.index,
                    stationary: b.index,
                    windows: Vec::new(),
                    events: Vec::new(),
                    coplanar,
                    coplanar_throughout: false,
                    sliding: false,
                    spans,
                });
            }
        }
    }
}

/// `[lo, hi]`, an arc of the circle of directions mod π, as one or two
/// ranges in `[0, π)`.
fn arc_ranges(lo: f64, hi: f64) -> Vec<(f64, f64)> {
    if hi - lo >= PI {
        return vec![(0.0, PI)];
    }
    let lo_w = lo.rem_euclid(PI);
    let hi_w = lo_w + (hi - lo);
    if hi_w < PI {
        vec![(lo_w, hi_w)]
    } else {
        vec![(lo_w, PI), (0.0, hi_w - PI)]
    }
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
    /// Where some vertex is exactly `tol.depth` from the other plane, sorted:
    /// the only angles at which the depth band's verdict can change.
    depth_cuts: Vec<f64>,
    pts: Vec<f64>,
}

/// The parts of the windows where each polygon reaches the other's plane
/// (within the contact band): a contact needs both. Every vertex's distance
/// from the other plane is `a cos φ + b sin φ + c`; a polygon reaches the
/// plane where the least of them is at most the band and the greatest at
/// least minus it. That can only change where some distance crosses ±band,
/// so one evaluation per piece between those angles decides the piece, and
/// a cut angle where it holds alone is kept as a window of its own. Leaves
/// the depth band's cuts in `scratch.depth_cuts`.
fn near_windows(
    a: &Prepared,
    b: &Prepared,
    ws: &[[f64; 2]],
    theta: f64,
    tol: &Tolerances,
    scratch: &mut Scratch,
) -> Vec<[f64; 2]> {
    let Scratch {
        av,
        bv,
        cuts,
        depth_cuts,
        pts,
    } = scratch;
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
    let roots_at = |out: &mut Vec<f64>, band: f64| {
        for &(x, y, c) in av.iter().chain(bv.iter()) {
            for shift in [band, -band] {
                if let Roots::Angles(roots) = trig1(x, y, c - shift, 1e-15, 0.0) {
                    out.extend(
                        roots
                            .iter()
                            .filter_map(|(phi, _)| in_turn(phi, theta, tol.angle)),
                    );
                }
            }
        }
    };
    cuts.clear();
    roots_at(cuts, tol.contact);
    depth_cuts.clear();
    if tol.depth == tol.contact {
        depth_cuts.extend_from_slice(cuts);
    } else {
        roots_at(depth_cuts, tol.depth);
    }
    depth_cuts.sort_by(f64::total_cmp);
    depth_cuts.dedup();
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

/// The angles in the turn at which the two planes coincide by Edit's test,
/// each strictly inside the turn with its band, and whether they coincide
/// throughout (the moving normal stays within `tol.parallel` of the
/// stationary one at every angle: a moving plane perpendicular to the axis).
///
/// `R(φ) n_a · n_b = r cos(φ − δ) + C` with `r = |n_a,xy| |n_b,xy|`, so the
/// normals align best at `δ` and oppose best at `δ + π`. Every angle here is
/// measured as Edit measures it, `atan2(|n × n'|, |n · n'|)`, never as a
/// dot-product deficit: `cos(5e-11)` is exactly 1 in double precision. Near
/// a best alignment at angle `α` the normals' angle is
/// `√(α² + r (φ − δ)²)`, which gives the band.
fn coplanar_angles(a: &Prepared, b: &Prepared, theta: f64, tol: &Tolerances) -> (Vec<f64>, bool) {
    let (na, nb) = (a.normal, b.normal);
    // How far each normal leans from the axis line: the turn keeps it.
    let lean = |n: P3| n[0].hypot(n[1]).atan2(n[2].abs());
    if lean(na) + lean(nb) <= tol.parallel {
        return (Vec::new(), geom::coplanar(a, b, 1.0, 0.0, tol));
    }
    let aa = na[0] * nb[0] + na[1] * nb[1];
    let bb = na[0] * nb[1] - na[1] * nb[0];
    let r = aa.hypot(bb);
    if r == 0.0 {
        return (Vec::new(), false);
    }
    let delta = bb.atan2(aa);
    let mut out = Vec::new();
    for at in [wrap(delta), wrap(delta + PI)] {
        let (s, c) = at.sin_cos();
        let n1 = rot(na, c, s);
        let alpha = geom::norm(cross(n1, nb)).atan2(dot(n1, nb).abs());
        if alpha > tol.parallel {
            continue;
        }
        let half = ((tol.parallel * tol.parallel - alpha * alpha).max(0.0) / r).sqrt();
        if inside_turn(at, half, theta) && geom::coplanar(a, b, c, s, tol) {
            out.push(at);
        }
    }
    out.sort_by(f64::total_cmp);
    (out, false)
}

/// At a coincidence of the planes, the moving polygon turned onto the
/// stationary one shares paper with it: it passes through face on.
fn passes_through(a: &Prepared, b: &Prepared, at: f64, tol: &Tolerances) -> bool {
    let (s, c) = at.sin_cos();
    let turned: Vec<P3> = a.pts.iter().map(|&p| rot(p, c, s)).collect();
    geom::footprints_overlap(&turned, &b.pts, b.normal, tol)
}

/// What a moving polygon turning in a stationary one's plane does.
enum InPlane {
    /// They overlap from the start: a stacked layer sliding over another,
    /// which the layer order decides (the layer rules').
    Sliding,
    /// Where its footprint overlaps the other's: it slides in edge on.
    EdgeOn(Vec<Span>),
}

/// A moving plane perpendicular to the axis that is the stationary plane
/// throughout: the polygons are drawn in `(x, y)` of the axis frame, the
/// moving one turning about the origin. Their footprints, each shrunk by
/// `tol.shrink`, can only start or stop overlapping where a corner of one
/// meets an edge line of the other, `a cos φ + b sin φ + c = 0` again.
fn in_plane(
    a: &Prepared,
    b: &Prepared,
    theta: f64,
    tol: &Tolerances,
    stats: &mut Stats,
) -> InPlane {
    let flat = |p: &Prepared| -> Vec<P2> {
        let ring = ccw(p.pts.iter().map(|q| [q[0], q[1]]).collect());
        geom::shared2(&ring, &ring, tol.shrink)
    };
    let (sa, sb) = (flat(a), flat(b));
    if sa.len() < 3 || sb.len() < 3 {
        return InPlane::EdgeOn(Vec::new());
    }
    let overlaps = |phi: f64| {
        let (s, c) = phi.sin_cos();
        let turned: Vec<P2> = sa
            .iter()
            .map(|p| [p[0] * c - p[1] * s, p[0] * s + p[1] * c])
            .collect();
        let shared = geom::shared2(&turned, &sb, 0.0);
        shared.len() >= 3
            && area2(&shared) > tol.area
            && shared.iter().any(|p| p[0].hypot(p[1]) > tol.axis)
    };
    if overlaps(0.0) {
        return InPlane::Sliding;
    }
    let edges = |ring: &[P2]| -> Vec<(P2, f64)> {
        (0..ring.len())
            .filter_map(|i| {
                let (p, q) = (ring[i], ring[(i + 1) % ring.len()]);
                let e = [q[0] - p[0], q[1] - p[1]];
                let len = e[0].hypot(e[1]);
                (len > 0.0).then(|| {
                    let n = [-e[1] / len, e[0] / len];
                    (n, n[0] * p[0] + n[1] * p[1])
                })
            })
            .collect()
    };
    let mut cuts = vec![0.0, theta];
    let mut add = |x: f64, y: f64, c: f64| {
        if let Roots::Angles(roots) = trig1(x, y, c, 1e-15, 0.0) {
            cuts.extend(
                roots
                    .iter()
                    .filter_map(|(phi, _)| in_turn(phi, theta, tol.angle)),
            );
        }
    };
    for (n, d) in edges(&sb) {
        for v in &sa {
            add(n[0] * v[0] + n[1] * v[1], n[1] * v[0] - n[0] * v[1], -d);
        }
    }
    for (n, d) in edges(&sa) {
        for w in &sb {
            add(n[0] * w[0] + n[1] * w[1], n[0] * w[1] - n[1] * w[0], -d);
        }
    }
    cuts.sort_by(f64::total_cmp);
    cuts.dedup_by(|x, y| (*x - *y).abs() <= tol.angle);
    let mut spans: Vec<Span> = Vec::new();
    let mut open: Option<Span> = None;
    for k in 0..cuts.len().saturating_sub(1) {
        let (lo, hi) = (cuts[k], cuts[k + 1]);
        let mid = 0.5 * (lo + hi);
        stats.static_tests += 1;
        match (overlaps(mid), open.as_mut()) {
            (true, Some(span)) => span.end = hi,
            (true, None) => {
                open = Some(Span {
                    start: lo,
                    end: hi,
                    how: Start::EdgeOn,
                    deep_at: Some(mid),
                })
            }
            (false, _) => spans.extend(open.take()),
        }
    }
    spans.extend(open.take());
    InPlane::EdgeOn(spans)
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
) -> Vec<Event> {
    let solver = options.edges;
    let mut out = Vec::new();
    let classify = |c: f64, s: f64, r: f64| {
        if geom::coplanar(a, b, c, s, tol) {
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
    out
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

/// The angles at which a chord can leave or enter the axis band: a point of
/// either polygon's [`Prepared::band`] lying in the other's plane.
fn band_cuts(a: &Prepared, b: &Prepared, theta: f64, tol: &Tolerances) -> Vec<f64> {
    let mut out = Vec::new();
    let mut add = |(x, y, c): (f64, f64, f64)| {
        if let Roots::Angles(roots) = trig1(x, y, c, 1e-15, 0.0) {
            out.extend(
                roots
                    .iter()
                    .filter_map(|(phi, _)| in_turn(phi, theta, tol.angle)),
            );
        }
    };
    for &q in &a.band {
        add(events::moving_vertex(b.normal, b.offset, q));
    }
    for &q in &b.band {
        add(events::stationary_vertex(a.normal, a.offset, q));
    }
    out
}

/// Everything that cuts a pair's windows into pieces.
struct Cuts<'a> {
    events: &'a [Event],
    moments: &'a [f64],
    band: Vec<f64>,
    /// Sorted.
    depth: &'a [f64],
    /// The turn.
    theta: f64,
}

/// The crossing spans of a pair: the windows cut at every contact, coplanar
/// moment and axis-band cut, one static test per piece. A span is a run of
/// crossing pieces in which some piece is deeper than the depth band
/// (decided between the depth cuts inside a shallow piece); it starts where
/// the run does. Runs starting after `limit` are not tested; with `first`,
/// the walk stops at the first span.
#[allow(clippy::too_many_arguments)]
fn walk(
    a: &Prepared,
    b: &Prepared,
    ws: &[[f64; 2]],
    cuts: &Cuts,
    limit: f64,
    first: bool,
    tol: &Tolerances,
    stats: &mut Stats,
) -> Vec<Span> {
    let mut spans: Vec<Span> = Vec::new();
    let mut points: Vec<f64> = Vec::new();
    for w in ws {
        points.clear();
        points.extend([w[0], w[1]]);
        let inside = |x: &f64| *x > w[0] && *x < w[1];
        points.extend(cuts.events.iter().map(|e| e.angle).filter(inside));
        points.extend(cuts.moments.iter().copied().filter(inside));
        points.extend(cuts.band.iter().copied().filter(inside));
        points.sort_by(f64::total_cmp);
        points.dedup_by(|x, y| (*x - *y).abs() <= tol.angle);
        let mut run: Option<Run> = None;
        let mut done = false;
        for k in 0..points.len().saturating_sub(1) {
            let (lo, hi) = (points[k], points[k + 1]);
            // A piece starting after the best crossing so far can still
            // finish a run that started before it. A piece starting exactly
            // at the best is tested: a tie is then broken by ids.
            if run.is_none() && lo > limit {
                break;
            }
            let mid = 0.5 * (lo + hi);
            let (s, c) = mid.sin_cos();
            stats.static_tests += 1;
            let verdict = geom::crossing(a, b, c, s, tol);
            if matches!(verdict, Static::Crossing | Static::Shallow) {
                let deep_here = if verdict == Static::Crossing {
                    Some(mid)
                } else {
                    deeper_inside(a, b, lo, hi, cuts.depth, tol, stats)
                };
                let r = run.get_or_insert(Run {
                    start: lo,
                    end: hi,
                    deep: None,
                    first: k,
                });
                r.end = hi;
                r.deep = r.deep.or(deep_here);
                if first && r.deep.is_some() {
                    done = true;
                    break;
                }
            } else if let Some(r) = run.take()
                && let Some(span) = close(a, b, &r, &points, w, Some(mid), cuts, tol, stats)
            {
                spans.push(span);
                if first {
                    done = true;
                    break;
                }
            }
        }
        if let Some(r) = run {
            let after = (w[1] < cuts.theta - tol.angle).then_some(w[1]);
            spans.extend(close(a, b, &r, &points, w, after, cuts, tol, stats));
        }
        if done || (first && !spans.is_empty()) {
            break;
        }
    }
    spans.sort_by(|x, y| x.start.total_cmp(&y.start));
    spans
}

/// A run of crossing pieces: where it starts, where it has got to, a point
/// deeper than the band if one was found, and the index of its first piece.
#[derive(Debug, Clone, Copy)]
struct Run {
    start: f64,
    end: f64,
    deep: Option<f64>,
    first: usize,
}

/// A finished run as a span, or none when it is a touch. A run deeper than
/// the band somewhere is a crossing. One that never is, a crossing
/// shallower than every band throughout, is a crossing only when it takes
/// the moving paper from one side of the stationary paper to the other
/// ([`geom::side_over`] just before and just after it): a sweep through
/// nearly coplanar paper. Otherwise it dipped in and came back. At the
/// start of the turn (the departure rule's) and its end (the arrival rule's)
/// there is no other side to compare.
#[allow(clippy::too_many_arguments)]
fn close(
    a: &Prepared,
    b: &Prepared,
    r: &Run,
    points: &[f64],
    w: &[f64; 2],
    after: Option<f64>,
    cuts: &Cuts,
    tol: &Tolerances,
    stats: &mut Stats,
) -> Option<Span> {
    if let Some(deep) = r.deep {
        return Some(span_of(r.start, r.end, Some(deep), cuts, tol));
    }
    let before = if r.first > 0 {
        Some(0.5 * (points[r.first - 1] + points[r.first]))
    } else {
        (w[0] > tol.angle).then_some(w[0])
    };
    let (Some(x), Some(y)) = (before, after) else {
        return None;
    };
    let side = |phi: f64| {
        let (s, c) = phi.sin_cos();
        geom::side_over(a, b, c, s)
    };
    stats.footprint_tests += 2;
    match (side(x), side(y)) {
        (Some(p), Some(q)) if p != q => Some(span_of(r.start, r.end, None, cuts, tol)),
        _ => None,
    }
}

/// Inside a piece that crosses only shallowly at its middle, the first
/// stretch between depth cuts where the crossing is deeper than the band.
fn deeper_inside(
    a: &Prepared,
    b: &Prepared,
    lo: f64,
    hi: f64,
    depth: &[f64],
    tol: &Tolerances,
    stats: &mut Stats,
) -> Option<f64> {
    let from = depth.partition_point(|&x| x <= lo);
    let to = depth.partition_point(|&x| x < hi);
    if from >= to {
        return None;
    }
    let mut prev = lo;
    for &cut in depth[from..to].iter().chain(std::iter::once(&hi)) {
        if cut - prev > 0.0 {
            let mid = 0.5 * (prev + cut);
            let (s, c) = mid.sin_cos();
            stats.static_tests += 1;
            if geom::crossing(a, b, c, s, tol) == Static::Crossing {
                return Some(mid);
            }
        }
        prev = cut;
    }
    None
}

fn span_of(start: f64, end: f64, deep_at: Option<f64>, cuts: &Cuts, tol: &Tolerances) -> Span {
    Span {
        start,
        end,
        how: start_of(start, cuts, tol),
        deep_at,
    }
}

/// What starts a crossing at `at`: the best class among the contacts there,
/// the motion's start, the chord leaving the axis band, a coincidence of the
/// planes, or nothing: a window's edge, where no crossing can start unless
/// the bounds or the roots are wrong.
fn start_of(at: f64, cuts: &Cuts, tol: &Tolerances) -> Start {
    let near = |x: f64| (x - at).abs() <= tol.angle;
    let here = cuts
        .events
        .iter()
        .filter(|e| near(e.angle))
        .map(|e| e.class)
        .min();
    if let Some(class) = here {
        return Start::Contact(class);
    }
    if at <= tol.angle {
        return Start::AtStart;
    }
    if cuts.band.iter().any(|&x| near(x)) {
        return Start::AxisBand;
    }
    if cuts.moments.iter().any(|&x| near(x)) {
        return Start::Contact(Class::Coplanar);
    }
    Start::Unexplained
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

#[cfg(test)]
mod tests {
    use super::*;

    fn prepared(points: &[P3], tol: &Tolerances) -> Prepared {
        let frame = AxisFrame::new(&Axis {
            point: [0.0; 3],
            direction: [0.0, 0.0, 1.0],
        })
        .expect("frame");
        let polygon = Polygon {
            id: 0,
            points: points.to_vec(),
        };
        Prepared::new(0, &polygon, &frame, tol).expect("prepared")
    }

    #[test]
    fn a_card_turning_onto_a_roof_coincides_with_it_at_a_quarter_turn() {
        for tol in [Tolerances::COMPARE, Tolerances::FOLD] {
            let card = prepared(
                &[
                    [0.5, 0.1, 0.0],
                    [0.5, 0.4, 0.0],
                    [0.5, 0.4, 0.3],
                    [0.5, 0.1, 0.3],
                ],
                &tol,
            );
            let roof = prepared(
                &[
                    [-0.45, 0.5, -0.05],
                    [-0.05, 0.5, -0.05],
                    [-0.05, 0.5, 0.35],
                    [-0.45, 0.5, 0.35],
                ],
                &tol,
            );
            // The card's Newell normal is 0.9999999999999999 long: a test on
            // `cos(tol.parallel)` (exactly 1 here) would never see this.
            let (at, throughout) = coplanar_angles(&card, &roof, PI, &tol);
            assert!(!throughout);
            assert_eq!(at.len(), 1, "{at:?} ({tol:?})");
            assert!((at[0] - PI / 2.0).abs() < 1e-15);
            assert!(passes_through(&card, &roof, at[0], &tol));
        }
    }
}
