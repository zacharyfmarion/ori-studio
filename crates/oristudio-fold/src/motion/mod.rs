//! The motion check for a 3D fold (`implementation-plans/fold-3d-folds.md`,
//! "Motion", D1′): paper turning rigidly about a fold line, past paper that
//! stays, and the angle at which it would first pass through paper.
//!
//! Bare geometry, so the 3D fold can call it with whatever it moves: convex
//! polygons in one 3D frame, each with an id, some turning about an
//! [`Axis`], the rest staying put. [`check`] answers with the
//! [`Crossing`] the fold stops at (or none) and the first [`Touch`];
//! [`trace`] answers every pair's contacts and crossing spans over the whole
//! turn, for diagnostics and for the comparison with sampling.
//!
//! # The rules (the plan's, decided in Phase 0)
//!
//! - **The fold stops at the first crossing.** Paper may touch paper; the
//!   fold stops where paper would start to pass through paper. Stopping at the
//!   first touch would freeze common folds at 0°: a carried hinge often
//!   starts out resting on paper.
//! - **A dip is a touch.** A crossing that never gets deeper than the depth
//!   band and returns to the side it came from touched; one that ends on the
//!   other side crossed, however shallow (a sweep through nearly coplanar
//!   paper).
//! - **Between planes, crossing is the interiors'.** Paper in two planes
//!   crosses where their interiors, each polygon shrunk by `tol.shrink`,
//!   share a chord, of any length: the check's own convention for depth,
//!   kept on purpose. So a corner of angle α dipping into a face crosses only
//!   once its shrunk tip, `tol.shrink / sin(α/2)` inside the corner along its
//!   bisector, is through the face, and a sharp corner may dip deeper than
//!   the band and still touch. `tol.shrink / sin(α/2)` is the most a corner
//!   of angle α can dip into a face, away from the face's edges, and still
//!   touch: 57 TOL at a 2° corner. It touches that deep only in a face
//!   square to its bisector: a triangle whose tip circles the axis, its
//!   bisector on the line from the axis, dipping into a face tangent to the
//!   circle. Any other way its interior trails its tip by less, measured
//!   square to the face, and it touches only less deep (39.9 TOL for a 2°
//!   corner whose bisector is 0.8 rad off that line). In Fold's band
//!   (TOL = 1e-6):
//!
//!   | Corner | 90° | 65° | 30° | 22.5° | 10° | 5° | 2° |
//!   |---|---|---|---|---|---|---|---|
//!   | Deepest touch | 1.4 TOL | 1.9 TOL | 3.9 TOL | 5.1 TOL | 11.5 TOL | 22.9 TOL | 57.3 TOL |
//!
//!   That is the convention, not a defect: a dip that deep is a touch the
//!   fold goes on past. The named test
//!   `a_dip_shallower_than_tol_is_a_touch_and_a_deeper_one_a_crossing`
//!   (`tests/motion/cases.rs`) pins every column within 1%, and
//!   `a_skewed_corner_crosses_once_its_interior_is_through` the skewed
//!   corners. A dip that does cross stops the fold where its corner first
//!   meets the face.
//! - **In one plane, overlap is the landing's.** Paper lying in one plane
//!   overlaps paper by the landing's own test,
//!   `oristudio_geometry::convex::overlaps`: a penetration past `tol.shrink`
//!   (TOL in Fold's band), which holds when every edge line of either piece
//!   has a corner of the other more than that inside it. The two conventions
//!   answer different questions. Between planes the question is how deep
//!   paper may dip into paper and still only touch, which the landing never
//!   asks; in one plane it is whether the landing would see the paper
//!   overlap. So an in-plane stop is where the landing would first see an
//!   overlap, its penetration TOL there up to rounding: a few ulps either
//!   side, so the landing can see paper landed exactly at the stop overlap
//!   by an ulp. The 3D fold lands no further than its stop's detent, a unit
//!   or two short of the stop, where the paper touches and the landing
//!   accepts it (`spatial::fold::sweep`). Interiors shrunk by TOL would share
//!   paper only past twice TOL, so a stop read on them came after the landing
//!   would see an overlap. Every in-plane question asks
//!   this one test (`overlap`): the next two rules, and a layer stacked as
//!   the turn starts. Like the landing's, it asks nothing of the axis. It is
//!   found exactly across the turn, with no area bar (see "Exactness").
//! - **Face on.** A moment strictly inside the turn when the two planes
//!   coincide (Edit's same-plane test, both its halves) and their paper
//!   overlaps is paper passing through paper face on, and stops the fold
//!   there: the angular rule's footprint test for paper in a plane through
//!   the fold line. The moment of planes that coincide for an instant is a
//!   turn at which Edit's whole test holds: the normals' best alignment when
//!   it holds there, otherwise the middle of the part of the instant's arc
//!   nearest it where the offset bar holds too. Where the planes coincide for
//!   more than an instant (both nearly perpendicular to the axis, see the
//!   next rule), the fold stops where they come to coincide over paper that
//!   already overlaps.
//! - **Edge on.** Paper in a plane perpendicular to the axis turns within
//!   its own plane, and stops where it first slides onto coplanar paper edge
//!   on (`edge_on_contact`): the first turn at which the overlap test starts
//!   to hold for a pair it did not hold for. Paper that overlaps as the turn
//!   starts is a stacked layer sliding over another, which the layer order
//!   decides: the test finds exactly the pairs Fold's order holds (validity
//!   5), however thin the overlap (the named test
//!   `a_layer_folds_order_holds_slides_however_thin_the_overlap`). Once that
//!   first overlap has ended, a sliding layer that meets its stack again
//!   stops the fold where it meets it (the named test
//!   `a_sliding_layer_that_comes_apart_and_meets_its_stack_again_stops_there`).
//!   Planes that lean off perpendicular, or sit about the contact band apart,
//!   coincide (Edit's test) only over stretches of the turn, found exactly,
//!   and the rule holds across each stretch: the turns at which Edit's angle
//!   bar and its offset bar both hold, not a worst case over the whole
//!   circle.
//! - **Sliding is per sheet** ([`Sheets`], `sheets`). In one plane, faces
//!   joined through creases lying open are one flat sheet, and the rule
//!   above is judged per pair of sheets: a pair that comes to overlap while
//!   its two sheets slide over each other goes on sliding, in the order its
//!   sheets had at the start; sheets that meet for the first time, or again
//!   after coming apart, stop the fold where they meet; sheets whose stacked
//!   pairs disagree stop it as it starts ([`Start::OutOfOrder`]). With no
//!   sheets given ([`check`]), every polygon is a sheet of its own.
//! - **Through the axis.** A plane contains the axis when it is within
//!   `tol.axial` of it at every height of the polygon, measured along the
//!   polygon rather than from the point that names the axis. So a plane that
//!   meets the axis at the polygon's middle height may tilt off the axis's
//!   direction by about `2 tol.axial` over the polygon's height (2.5e-6 rad
//!   for a polygon 0.8 high in Fold's band) and still contain it, and one
//!   that meets it elsewhere by less. Two such planes meet only on the axis
//!   or face on, wherever within the band each lies:
//!   two hinges 9e-7 off the axis on opposite sides are both on the fold
//!   line, although their paper crosses beside it, up to 1.8e-6 deep and
//!   1e-5 from it, and Edit's offset test sees them 1.8e-6 apart where they
//!   coincide (the named test
//!   `hinges_within_tol_on_opposite_sides_of_the_fold_line_are_both_on_it`).
//!   Contact on the axis is judged by the contact point (within `tol.axis` of
//!   the axis), never by a pair touching the axis somewhere.
//! - **The ends are reported, not judged.** Contacts and coincidences of
//!   planes at the start (the departure rule's) and at the end of the turn
//!   (the arrival rule's) never stop the fold: a contact there shows in the
//!   trace, and as the touch when it is the first genuine one, and the layer
//!   rules judge the coincidences. Paper already passing through as the turn
//!   starts stops it at 0.
//!
//! # The algorithm
//!
//! 1. **Axis frame.** Everything is moved rigidly so the axis is the z axis
//!    through the origin; a turn by φ is then linear in `(cos φ, sin φ)`.
//! 2. **Planes through the axis** (`axial`). A moving and a stationary
//!    polygon whose planes both contain the axis meet only on it or when the
//!    planes coincide; each coincidence strictly inside the turn is a
//!    footprint test in the common plane. For other pairs the turns at which
//!    the planes coincide are found exactly, both halves of Edit's test
//!    (`coincide`): instants, each one footprint test, or stretches, across
//!    which the footprints are swept.
//! 3. **Bounds swept about the axis.** A turn keeps every point's height
//!    along the axis and its distance from it, and adds φ to its angle about
//!    it. Pairs whose heights or distances do not overlap are skipped; for the
//!    rest the overlap of their angular extents gives the windows of φ in
//!    which they can meet, narrowed to where each polygon reaches the other's
//!    plane.
//! 4. **Contacts in closed form** (`roots`). Two convex polygons start to
//!    meet only where a vertex of one meets the other or an edge meets an
//!    edge; both equations are `a cos φ + b sin φ + c = 0`, so every
//!    candidate angle is exact. Each root is kept where the meeting point lies
//!    on both polygons, and classed as on the axis, at a coincidence of the
//!    planes, or genuine.
//! 5. **Between cuts the answer cannot change.** Whether the polygons meet
//!    at all changes only at their contacts, so the contacts, the planes'
//!    coincidences and the angles where an interior's chord leaves the axis
//!    band cut each window into pieces, one static test per piece. Where the
//!    polygons meet, the interiors' own contacts (the same equations on the
//!    shrunk corners) and the angles where a corner is the depth band from the
//!    other plane cut the piece into sub-pieces, one static test each. A piece
//!    crosses when its interiors cross anywhere in it. A crossing is a run of
//!    crossing pieces whose interiors cross deeper than the band somewhere,
//!    and it starts where the run starts: where the paper first meets.
//!
//! # Exactness
//!
//! Every cut is a root of `a cos φ + b sin φ + c = 0` (or the closed-form edge
//! of one of Edit's bars), and every band edge of a crossing is a cut: the
//! paper's contacts, the interiors' contacts, the axis band, the depth band,
//! and the angle and offset halves of Edit's same-plane test. So between two
//! cuts the static test's verdict cannot change, and one test per piece (per
//! sub-piece where the paper meets) decides it, up to rounding at the cuts
//! themselves. That is why a crossing takes a shared chord of any length: a
//! bar on the chord's length has no such root (the length of the chord two
//! turning polygons share is a ratio of those terms with a square root in
//! it), and read only at the tests' turns, a bar of `tol.shrink` missed a
//! crossing whose chord passed it between them (the named test
//! `a_skewed_corner_crosses_once_its_interior_is_through`).
//!
//! In one plane the overlap test is exact the same way. Each of its atoms, a
//! corner's signed distance to an edge line of the other piece less the bar,
//! is `a cos φ + b sin φ + c` (the moving piece's edge lines turn with it,
//! and a stationary corner is read in its frame), so the turns at which the
//! test holds are an intersection over edge lines of unions over corners of
//! arcs bounded by closed-form roots, and one test per piece between the
//! roots decides it (`overlap`, `coincide::in_plane`). A bar on the area the
//! paper shares would have no such root, and read only at the footprint
//! tests, Edit's bar of 1e-9 once missed a graze whose shared paper passed it
//! between two of them; Edit's area bar is not asked anywhere.
//!
//! # Determinism
//!
//! The answer is a function of the input alone: no clocks, no randomness, no
//! hash-map order. Pairs are visited in a fixed order, every sort is total
//! and breaks ties by position, and ties between pairs are broken by ids, so
//! permuting the polygons changes neither the crossing nor the touch. Two
//! angles within `tol.angle` of each other are one: the crossing lists every
//! pair that starts to cross within it of the first, and the touch is, of the
//! pairs that first touch within it of the first touch, the one with the
//! smallest ids. So where paper touches transversally, the pairs reported
//! never hang on the last bits of their angles, which pairs touching together
//! (layers stacked in one place) share only up to rounding. A tangential
//! graze is not that well conditioned: its double root, solved through
//! `acos` beside ±1, moves by about 1.5e-8 rad for an ulp of rounding, far
//! more than `tol.angle`, so of two coincident stacked layers grazed
//! tangentially, either can be reported.
//!
//! The stats say where the work went, which depends on the order pairs are
//! met in (a pair met after the first crossing is skipped), and a trace lists
//! pairs by their positions; so a [`Verdict`]'s equality compares the
//! crossing and the touch alone, and a digest of a verdict takes those two
//! and never its stats. Native and wasm builds can differ in the last bits of
//! `sin`, `cos` and `atan2`, which is why engine digests that include motion
//! are taken in one of them (the plan's "Determinism").

mod axial;
mod coincide;
mod frame;
mod overlap;
mod pair;
mod planar;
mod polygon;
mod roots;
mod sheets;
mod statics;
mod vector;

use std::collections::BTreeSet;
use std::f64::consts::{PI, TAU};

use thiserror::Error;

use crate::numerics::TOL;
use frame::AxisFrame;
use pair::Scratch;
use polygon::Prepared;
use sheets::Deferred;

pub use sheets::{Sheets, Wall};

/// A convex planar polygon in 3D, its corners in order (either way round).
#[derive(Debug, Clone, PartialEq)]
pub struct Polygon {
    /// The caller's name for it, reported back in every answer. Unique among
    /// a motion's polygons, moving and stationary.
    pub id: u32,
    /// Its corners, at least three, in the motion's frame.
    pub points: Vec<[f64; 3]>,
}

/// The fold line: a point on it and its direction (any length; normalised).
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct Axis {
    /// Any point of the line: another point of the same line gives the same
    /// answer, up to rounding.
    pub point: [f64; 3],
    /// Its direction, any length but none. With [`Sense::Positive`] the
    /// moving paper turns right-handed about it.
    pub direction: [f64; 3],
}

/// Which way the moving paper turns about the axis.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Sense {
    /// Right-handed about the axis direction: counter-clockwise seen from its
    /// tip.
    Positive,
    /// The other way.
    Negative,
}

/// Moving polygons turning rigidly about an axis through `extent` radians,
/// past stationary ones.
#[derive(Debug, Clone, PartialEq)]
pub struct Motion {
    /// The line the moving paper turns about.
    pub axis: Axis,
    /// Which way it turns.
    pub sense: Sense,
    /// How far the turn goes, in radians: strictly between 0 and a whole
    /// turn. A new fold can turn a half turn either way
    /// ([`Motion::half_turn`], the plan's one check per located line and
    /// direction); a crease already standing at ρ can turn by π − ρ one way
    /// and π + ρ the other before it lies flat.
    pub extent: f64,
    /// The paper that turns, as it is at the start of the turn.
    pub moving: Vec<Polygon>,
    /// The paper that stays.
    pub stationary: Vec<Polygon>,
}

impl Motion {
    /// A half turn (180°): the whole range of a new fold in one direction.
    pub fn half_turn(
        axis: Axis,
        sense: Sense,
        moving: Vec<Polygon>,
        stationary: Vec<Polygon>,
    ) -> Motion {
        Motion {
            axis,
            sense,
            extent: PI,
            moving,
            stationary,
        }
    }
}

/// The bands every verdict is decided at. Lengths are in the motion's units:
/// for Fold, the sheet's, whose longer side is 1.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct Tolerances {
    /// A contact: a vertex this close to a face (and inside it, this
    /// included), or two edges this close. Also the offset bar of Edit's
    /// same-plane test.
    pub contact: f64,
    /// Between planes, interiors are the polygons shrunk by this, and cross
    /// where they share a chord, of any length. In one plane, the bar of the
    /// landing's own overlap test: paper overlaps paper when its penetration
    /// passes this (the module's "In one plane").
    pub shrink: f64,
    /// A crossing must take each polygon farther than this beyond the other's
    /// plane on both sides; one that never does is shallow, and a touch unless
    /// it ends on the other side. The crossing is of the interiors (shrunk by
    /// `shrink`), so a corner of angle α dipping into a face can touch as deep
    /// as `shrink / sin(α/2)` (57 times `shrink` at 2°): see the module's
    /// "Crossing is the interiors'".
    pub depth: f64,
    /// A contact within this of the axis is on the axis, and a crossing must
    /// reach farther than this from it.
    pub axis: f64,
    /// A polygon's plane within this of the axis at every height of the
    /// polygon contains it. A plane meeting the axis at the polygon's middle
    /// height may then tilt off the axis's direction by about twice this over
    /// the polygon's height.
    pub axial: f64,
    /// Planes whose normals differ by at most this angle (radians) are
    /// parallel: Edit's `angle_radians`.
    pub parallel: f64,
    /// The input check: a corner farther than this off its polygon's plane,
    /// or outside one of its edges, is refused.
    pub planar: f64,
    /// Candidate angles closer than this (radians) are one, and crossings this
    /// close to the first are reported with it.
    pub angle: f64,
}

impl Tolerances {
    /// Fold's band ([`TOL`], 1e-6 of the sheet) and Edit's same-plane test
    /// (`Fold3dTolerances::DEFAULT`: 1e-7 rad, 1e-6 of the span), as D12
    /// decides. A near miss within TOL is a contact, a crossing shallower
    /// than TOL is a touch, a plane within TOL of the fold line contains it,
    /// and paper in one plane overlaps past a penetration of TOL, as the
    /// landing's `convex::overlaps` does. Edit's area bar is not asked.
    pub const FOLD: Tolerances = Tolerances {
        contact: TOL,
        shrink: TOL,
        depth: TOL,
        axis: TOL,
        axial: TOL,
        parallel: 1e-7,
        planar: TOL,
        angle: 1e-12,
    };

    fn valid(&self) -> bool {
        [
            self.contact,
            self.shrink,
            self.depth,
            self.axis,
            self.axial,
            self.parallel,
            self.planar,
            self.angle,
        ]
        .iter()
        .all(|t| t.is_finite() && *t > 0.0)
    }
}

impl Default for Tolerances {
    fn default() -> Self {
        Tolerances::FOLD
    }
}

/// Why a motion could not be checked.
#[derive(Debug, Clone, PartialEq, Error)]
pub enum MotionError {
    #[error("the axis has no direction or is not finite")]
    Axis,
    #[error("the turn's extent {extent} is not strictly between 0 and a whole turn")]
    Extent { extent: f64 },
    #[error("a tolerance is not positive and finite")]
    Tolerances,
    #[error("polygon id {id} is used twice")]
    DuplicateId { id: u32 },
    #[error("polygon {id}: {problem}")]
    Polygon { id: u32, problem: PolygonProblem },
    /// Two planes Edit calls parallel can still cross by the parallel bar
    /// times a polygon's size, which must stay within the depth band, or a
    /// crossing deeper than it could hide inside the coplanar band (D12).
    #[error("polygon {id} is {size} across, more than the {limit} the bands allow")]
    TooLarge { id: u32, size: f64, limit: f64 },
}

/// What is wrong with a polygon.
#[derive(Debug, Clone, Copy, PartialEq, Error)]
pub enum PolygonProblem {
    #[error("it has fewer than three corners")]
    TooFewPoints,
    #[error("a coordinate is not finite")]
    NotFinite,
    #[error("it has no area, or two consecutive corners in one place")]
    Degenerate,
    #[error("a corner lies {residual} off its plane")]
    NotPlanar { residual: f64 },
    #[error("a corner lies {residual} outside one of its edges")]
    NotConvex { residual: f64 },
}

/// How a crossing starts.
#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord)]
pub enum Start {
    /// Paper meets paper away from the axis, a vertex on a face or an edge on
    /// an edge, and goes on through.
    Contact,
    /// The crossing grows out of the fold line: it starts at a contact on the
    /// axis, or where its chord reaches out of the axis band.
    FromAxis,
    /// Already passing through as the turn starts.
    AtStart,
    /// The planes coincide strictly inside the turn and the paper overlaps
    /// there: it passes through face on. A span that is one instant
    /// (`start == end`) is the coincidence itself; one inside a stretch in
    /// which the planes coincide ([`PairTrace::in_plane`]) starts where they
    /// come to coincide over paper that already overlaps. Also a crossing
    /// that grows out of a coincidence: at an instant, at a stretch's end, or
    /// at the start of the turn for coplanar paper that the turn takes
    /// through as it departs.
    FaceOn,
    /// Paper turning in the plane it shares with other paper (a plane
    /// perpendicular to the axis, within Edit's bands) slides onto it edge
    /// on: the overlap test starts to hold there, the penetration
    /// `tol.shrink` up to rounding (a few ulps either side; the module's "In
    /// one plane").
    EdgeOn,
    /// Sheets stacked as the turn starts, sliding over each other in their
    /// plane, whose stacked pairs lie on different sides of each other
    /// ([`Sheets::set_side`]): no one order carries the slide, so the fold
    /// stops as it starts (the module's "Sliding is per sheet").
    OutOfOrder,
    /// A sheet sliding over another comes onto a hinge where paper stands
    /// out of their plane toward it ([`Wall`]): it would pass through the
    /// hinge, between the paper in the plane and the paper standing on it.
    IntoWall,
    /// At the edge of a window with nothing there to start it. Never seen in
    /// the comparison with sampling; reported as a stop so paper never passes
    /// through paper unremarked.
    Unexplained,
}

/// One pair whose paper starts to pass through at the stop angle.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct CrossingPair {
    /// The moving polygon's id.
    pub moving: u32,
    /// The stationary polygon's id.
    pub stationary: u32,
    /// How their crossing starts.
    pub start: Start,
}

/// Where the fold stops: the first angle at which moving paper would start to
/// pass through stationary paper.
#[derive(Debug, Clone, PartialEq)]
pub struct Crossing {
    /// Radians into the turn, in `[0, extent]`. The fold reaches it (paper
    /// touches there) and goes no further.
    pub angle: f64,
    /// Every pair that starts to cross there (within `tol.angle`), sorted by
    /// moving then stationary id.
    pub pairs: Vec<CrossingPair>,
}

/// The first genuine contact of moving paper with stationary paper (away from
/// the axis, their planes apart), whether or not it goes on to cross: a
/// tangency touches without crossing. Of the pairs whose first contacts lie
/// within `tol.angle` of the first of all (two angles that close are one), it
/// is the one with the smallest ids, moving then stationary, never the one
/// whose angle the last bits put first, for touches that are transversal. A
/// tangential graze's angle is good only to about 1.5e-8 rad per ulp of
/// rounding, so of coincident stacked layers grazed tangentially either can
/// be named (the module's "Determinism").
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct Touch {
    /// Radians into the turn, this pair's own; at most the crossing's angle
    /// (give or take `tol.angle`, within which two angles are one).
    pub angle: f64,
    /// The moving polygon's id.
    pub moving: u32,
    /// The stationary polygon's id.
    pub stationary: u32,
}

/// Where the work went. It depends on the order the polygons are given in (a
/// pair met after the first crossing is skipped), so it is no part of a
/// [`Verdict`]'s equality.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq)]
pub struct Stats {
    /// Moving polygons.
    pub moving: usize,
    /// Stationary polygons.
    pub stationary: usize,
    /// Moving × stationary pairs.
    pub pairs: u64,
    /// Both planes through the axis.
    pub axial_pairs: u64,
    /// Skipped by heights, distances or angles about the axis.
    pub bounds_pruned: u64,
    /// Skipped because one stays on one side of the other's plane.
    pub plane_pruned: u64,
    /// Skipped because they cannot meet before the first crossing so far.
    pub late_pruned: u64,
    /// Pairs whose contacts were solved.
    pub narrow: u64,
    /// Roots of contact equations found.
    pub roots: u64,
    /// Of those, the contacts: inside the windows and on both polygons.
    pub contacts: u64,
    /// Static tests of the pieces between cuts and of their sub-pieces.
    pub static_tests: u64,
    /// Footprint tests: one per coincidence of planes, and one per stretch
    /// and per piece of it in which the planes coincide.
    pub footprint_tests: u64,
}

/// The answer to [`check`].
///
/// Two verdicts are equal when their crossing and touch are: that is the
/// answer, the same whatever order the polygons come in. The stats are not
/// compared (they depend on that order), and a digest of verdicts takes the
/// crossing and the touch alone.
#[derive(Debug, Clone)]
pub struct Verdict {
    /// Where the fold stops; none when the whole turn is clear.
    pub crossing: Option<Crossing>,
    /// The first genuine contact, for diagnostics: exact up to the crossing.
    pub touch: Option<Touch>,
    /// Where the work went.
    pub stats: Stats,
}

impl PartialEq for Verdict {
    fn eq(&self, other: &Verdict) -> bool {
        self.crossing == other.crossing && self.touch == other.touch
    }
}

/// The features that met.
#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord)]
pub enum Feature {
    /// A moving corner met the stationary face.
    MovingVertex(u32),
    /// A stationary corner met the moving face.
    StationaryVertex(u32),
    /// Moving edge `i` (from corner `i`) met stationary edge `j`.
    Edges(u32, u32),
}

/// What kind of contact a candidate angle is.
#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord)]
pub enum ContactClass {
    /// Off the axis, the planes apart: paper touching paper.
    Genuine,
    /// On the axis: the layer rules'.
    Axis,
    /// The planes coincide there (Edit's test).
    Coplanar,
}

/// A contact at one angle.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct Contact {
    /// Radians into the turn.
    pub angle: f64,
    /// What met.
    pub feature: Feature,
    /// Where: away from the axis, on it, or at a coincidence of the planes.
    pub class: ContactClass,
    /// A double root, or a closest approach inside the contact band.
    pub tangent: bool,
    /// The contact point's distance from the axis.
    pub radius: f64,
}

/// An interval of the turn over which a pair's paper crosses.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct Span {
    /// Where the crossing starts, radians into the turn: where the paper
    /// first meets, not where the crossing first passes a band.
    pub start: f64,
    /// Where it ends (at most the turn's extent).
    pub end: f64,
    /// How it starts.
    pub how: Start,
    /// An angle inside the span where the crossing is deeper than the depth
    /// band (for a coincidence, the instant; in a plane the paper shares, a
    /// turn at which the paper overlaps by the landing's test). None for a
    /// crossing never deeper than the band that takes the moving paper from
    /// one side of the other to the other: a sweep through nearly coplanar
    /// paper.
    pub deep_at: Option<f64>,
}

/// One pair's whole turn.
#[derive(Debug, Clone, PartialEq)]
pub struct PairTrace {
    /// The moving polygon's id.
    pub moving: u32,
    /// The stationary polygon's id.
    pub stationary: u32,
    /// The windows of the turn in which they can meet (empty for two planes
    /// through the axis, which meet only on it or face on).
    pub windows: Vec<[f64; 2]>,
    /// Every contact in the windows, by angle.
    pub contacts: Vec<Contact>,
    /// The instants strictly inside the turn at which the planes coincide:
    /// they pass through each other there. Each is a turn at which Edit's
    /// whole same-plane test holds, angle and offset (see the module's "Face
    /// on").
    pub coplanar: Vec<f64>,
    /// The stretches of the turn, ascending, over which the planes coincide
    /// for longer than an instant (Edit's test holds while the moving paper
    /// moves farther than the contact band). Both planes are then nearly
    /// perpendicular to the axis, and the moving paper turns in their common
    /// plane: the whole turn when the moving plane is perpendicular to the
    /// axis and is the stationary one's.
    pub in_plane: Vec<[f64; 2]>,
    /// In a stretch that starts the turn, the paper overlaps by the landing's
    /// own test from the start (the module's "Edge on"): a stacked layer
    /// sliding over another, which the layer order decides for as long as
    /// their sheets slide over each other without a break ([`Sheets`]; that
    /// first overlap, for a pair of sheets of their own). A later meeting is
    /// a span.
    pub sliding: bool,
    /// Where the paper crosses, by start; in a plane the pair shares, where
    /// their sheets stop each other ([`Sheets`]). A wall's stop
    /// ([`Start::IntoWall`]) is in the verdict, not in a pair's trace.
    pub spans: Vec<Span>,
}

/// The answer to [`trace`].
#[derive(Debug, Clone, PartialEq)]
pub struct Trace {
    /// The same crossing and touch as [`check`]'s.
    pub verdict: Verdict,
    /// Every pair that reached the narrow phase, and every pair of planes
    /// through the axis that coincide inside the turn, by moving then
    /// stationary position in the motion's lists.
    pub pairs: Vec<PairTrace>,
}

/// Where the fold stops, if anywhere, and its first touch, every polygon a
/// sheet of its own.
pub fn check(motion: &Motion, tol: &Tolerances) -> Result<Verdict, MotionError> {
    check_with(motion, &Sheets::new(), tol)
}

/// Where the fold stops, if anywhere, and its first touch, paper turning in
/// its own plane judged by the `sheets` it lies in (the module's "Sliding is
/// per sheet").
pub fn check_with(
    motion: &Motion,
    sheets: &Sheets,
    tol: &Tolerances,
) -> Result<Verdict, MotionError> {
    sweep(motion, sheets, tol, Mode::First).map(|(verdict, _)| verdict)
}

/// Every pair's contacts and crossing spans over the whole turn, with no
/// pruning by the first crossing; the verdict is [`check`]'s.
pub fn trace(motion: &Motion, tol: &Tolerances) -> Result<Trace, MotionError> {
    trace_with(motion, &Sheets::new(), tol)
}

/// [`trace`] with paper turning in its own plane judged by the `sheets` it
/// lies in; the verdict is [`check_with`]'s. A pair's spans in a plane it
/// shares with the other polygon are those its sheets stop at.
pub fn trace_with(
    motion: &Motion,
    sheets: &Sheets,
    tol: &Tolerances,
) -> Result<Trace, MotionError> {
    sweep(motion, sheets, tol, Mode::Trace).map(|(verdict, pairs)| Trace { verdict, pairs })
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum Mode {
    /// The first crossing only: pairs that cannot beat it are skipped.
    First,
    /// Every pair over the whole turn.
    Trace,
}

/// The earliest angle offered so far, and everything offered within `tie` of
/// it: two angles that close are one, so which of them the last bits put
/// first never decides what is kept.
#[derive(Debug)]
struct Earliest<T> {
    angle: Option<f64>,
    items: Vec<(f64, T)>,
}

impl<T> Earliest<T> {
    fn new() -> Earliest<T> {
        Earliest {
            angle: None,
            items: Vec::new(),
        }
    }

    fn offer(&mut self, angle: f64, item: T, tie: f64) {
        match self.angle {
            Some(best) if angle > best + tie => return,
            Some(best) if angle >= best => {}
            _ => {
                self.angle = Some(angle);
                self.items.retain(|&(kept, _)| kept <= angle + tie);
            }
        }
        self.items.push((angle, item));
    }
}

/// The running answer over the pairs.
struct Search {
    first: bool,
    theta: f64,
    tie: f64,
    /// The earliest crossing so far, and every pair crossing within `tie` of
    /// it.
    hits: Earliest<CrossingPair>,
    /// The earliest of the pairs' first genuine contacts, and every pair
    /// whose first contact is within `tie` of it, by ids.
    touches: Earliest<(u32, u32)>,
    pairs: Vec<(usize, usize, PairTrace)>,
    /// The pairs whose planes coincide over a stretch of the turn, judged per
    /// sheet once every pair is known (`sheets`).
    deferred: Vec<Deferred>,
}

impl Search {
    /// The latest start that can still matter: crossings starting later can
    /// neither be the first nor tie with it.
    fn limit(&self) -> f64 {
        match (self.first, self.hits.angle) {
            (true, Some(best)) => best + self.tie,
            _ => self.theta,
        }
    }

    fn offer(&mut self, a: &Prepared, b: &Prepared, span: &Span) {
        let pair = CrossingPair {
            moving: a.id,
            stationary: b.id,
            start: span.how,
        };
        self.hits.offer(span.start, pair, self.tie);
    }

    /// The pair's first genuine contact.
    fn touched(&mut self, angle: f64, a: &Prepared, b: &Prepared) {
        self.touches.offer(angle, (a.id, b.id), self.tie);
    }

    /// Keep the pair's trace, when tracing; where it is kept.
    fn record(&mut self, a: &Prepared, b: &Prepared, pair: PairTrace) -> Option<usize> {
        if self.first {
            return None;
        }
        self.pairs.push((a.index, b.index, pair));
        Some(self.pairs.len() - 1)
    }

    /// Hold back a pair whose planes coincide over a stretch of the turn
    /// until every pair is known.
    fn defer(&mut self, pair: Deferred) {
        self.deferred.push(pair);
    }

    /// The held-back pairs judged per sheet: each offers the earlier of its
    /// first crossing elsewhere and the first run its sheets stop at (that
    /// crossing first at a tie, as a pair's spans are sorted), and its trace
    /// takes the runs its sheets stop at. Then the walls of sheets sliding
    /// over each other offer their stops, which no pair's trace holds.
    fn judge_sheets(
        &mut self,
        sheets: &Sheets,
        moving: &[Prepared],
        stationary: &[Prepared],
        frame: &AxisFrame,
        tol: &Tolerances,
    ) {
        let deferred = std::mem::take(&mut self.deferred);
        let judged = sheets::stops(&deferred, sheets, self.tie);
        let walls = sheets::wall_stops(sheets, moving, stationary, frame, self.theta, tol);
        for (angle, pair) in walls {
            self.hits.offer(angle, pair, self.tie);
        }
        for (d, stops) in deferred.iter().zip(judged) {
            let first = d
                .first
                .iter()
                .chain(&stops)
                .min_by(|x, y| x.start.total_cmp(&y.start));
            if let Some(span) = first {
                let pair = CrossingPair {
                    moving: d.moving,
                    stationary: d.stationary,
                    start: span.how,
                };
                self.hits.offer(span.start, pair, self.tie);
            }
            if let Some((_, _, trace)) = d.trace.and_then(|t| self.pairs.get_mut(t)) {
                trace.spans.extend(stops);
                trace.spans.sort_by(|x, y| x.start.total_cmp(&y.start));
            }
        }
    }

    fn finish(self, stats: Stats) -> (Verdict, Vec<PairTrace>) {
        let Search {
            tie,
            hits,
            touches,
            mut pairs,
            ..
        } = self;
        let crossing = hits.angle.map(|angle| {
            let mut tied: Vec<CrossingPair> = hits.items.into_iter().map(|(_, p)| p).collect();
            tied.sort_by_key(|p| (p.moving, p.stationary));
            Crossing { angle, pairs: tied }
        });
        pairs.sort_by_key(|&(m, s, _)| (m, s));
        // A touch counts up to the crossing, within the angle two candidates
        // are one at: a stop at 0 on a contact solved at 2e-16 keeps it. Of
        // the pairs touching first, the smallest ids.
        let until = crossing.as_ref().map_or(f64::INFINITY, |c| c.angle + tie);
        let touch = touches
            .items
            .into_iter()
            .filter(|&(angle, _)| angle <= until)
            .min_by_key(|&(_, ids)| ids)
            .map(|(angle, (moving, stationary))| Touch {
                angle,
                moving,
                stationary,
            });
        let verdict = Verdict {
            touch,
            crossing,
            stats,
        };
        (verdict, pairs.into_iter().map(|(_, _, p)| p).collect())
    }
}

fn prepare_all(
    list: &[Polygon],
    frame: &AxisFrame,
    tol: &Tolerances,
) -> Result<Vec<Prepared>, MotionError> {
    let limit = tol.depth / tol.parallel;
    list.iter()
        .enumerate()
        .map(|(i, p)| {
            let prepared = Prepared::new(i, p, frame, tol)
                .map_err(|problem| MotionError::Polygon { id: p.id, problem })?;
            if prepared.size > limit {
                return Err(MotionError::TooLarge {
                    id: p.id,
                    size: prepared.size,
                    limit,
                });
            }
            Ok(prepared)
        })
        .collect()
}

fn sweep(
    motion: &Motion,
    sheets: &Sheets,
    tol: &Tolerances,
    mode: Mode,
) -> Result<(Verdict, Vec<PairTrace>), MotionError> {
    if !tol.valid() {
        return Err(MotionError::Tolerances);
    }
    let theta = motion.extent;
    if !(theta > 0.0 && theta < TAU) {
        return Err(MotionError::Extent { extent: theta });
    }
    if motion.axis.point.iter().any(|c| !c.is_finite()) {
        return Err(MotionError::Axis);
    }
    let direction = match motion.sense {
        Sense::Positive => motion.axis.direction,
        Sense::Negative => vector::scale(motion.axis.direction, -1.0),
    };
    let frame = AxisFrame::new(motion.axis.point, direction).ok_or(MotionError::Axis)?;
    let mut ids = BTreeSet::new();
    for p in motion.moving.iter().chain(&motion.stationary) {
        if !ids.insert(p.id) {
            return Err(MotionError::DuplicateId { id: p.id });
        }
    }
    let moving = prepare_all(&motion.moving, &frame, tol)?;
    let stationary = prepare_all(&motion.stationary, &frame, tol)?;

    let mut stats = Stats {
        moving: moving.len(),
        stationary: stationary.len(),
        pairs: moving.len() as u64 * stationary.len() as u64,
        ..Stats::default()
    };
    let axial_m = moving.iter().filter(|p| p.axial).count() as u64;
    let axial_s = stationary.iter().filter(|p| p.axial).count() as u64;
    stats.axial_pairs = axial_m * axial_s;
    let mut search = Search {
        first: mode == Mode::First,
        theta,
        tie: tol.angle,
        hits: Earliest::new(),
        touches: Earliest::new(),
        pairs: Vec::new(),
        deferred: Vec::new(),
    };
    axial::axial_pairs(&moving, &stationary, theta, tol, &mut search, &mut stats);

    // Stationary polygons by their lowest height, all of them and those not
    // through the axis (the only ones a moving polygon through the axis is
    // tested against here: two planes through it are `axial`'s).
    let mut by_z: Vec<&Prepared> = stationary.iter().collect();
    by_z.sort_by(|a, b| a.z[0].total_cmp(&b.z[0]).then(a.index.cmp(&b.index)));
    let off_axis: Vec<&Prepared> = by_z.iter().copied().filter(|p| !p.axial).collect();

    // Paper that shares a plane by Edit's test can lie a little farther apart
    // than the contact band (`pair::coplanar_slack`), so the bounds allow for
    // it too, against the largest stationary polygon.
    let largest = stationary.iter().map(|p| p.size).fold(0.0, f64::max);
    let mut scratch = Scratch::default();
    for a in &moving {
        let list = if a.axial { &off_axis } else { &by_z };
        let pad = tol.contact + pair::coplanar_slack(a.size, largest, tol);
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
            pair::narrow(a, b, theta, tol, &mut search, &mut stats, &mut scratch);
        }
    }
    search.judge_sheets(sheets, &moving, &stationary, &frame, tol);
    Ok(search.finish(stats))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn card(id: u32, x: f64) -> Polygon {
        Polygon {
            id,
            points: vec![[x, 0.0, 0.0], [x, 1.0, 0.0], [x, 1.0, 0.3], [x, 0.0, 0.3]],
        }
    }

    fn about_y(moving: Vec<Polygon>, stationary: Vec<Polygon>) -> Motion {
        Motion::half_turn(
            Axis {
                point: [0.0; 3],
                direction: [0.0, 1.0, 0.0],
            },
            Sense::Positive,
            moving,
            stationary,
        )
    }

    #[test]
    fn bad_input_is_refused_with_a_reason() {
        let tol = Tolerances::FOLD;
        let ok = about_y(vec![card(1, 0.5)], vec![card(2, -0.5)]);
        assert!(check(&ok, &tol).is_ok());
        let mut m = ok.clone();
        m.axis.direction = [0.0; 3];
        assert_eq!(check(&m, &tol), Err(MotionError::Axis));
        let mut m = ok.clone();
        m.axis.point = [f64::NAN, 0.0, 0.0];
        assert_eq!(check(&m, &tol), Err(MotionError::Axis));
        for extent in [0.0, -1.0, TAU, f64::NAN] {
            let m = Motion {
                extent,
                ..ok.clone()
            };
            assert!(matches!(check(&m, &tol), Err(MotionError::Extent { .. })));
        }
        let m = about_y(vec![card(1, 0.5)], vec![card(1, -0.5)]);
        assert_eq!(check(&m, &tol), Err(MotionError::DuplicateId { id: 1 }));
        let bad = Tolerances {
            depth: 0.0,
            ..Tolerances::FOLD
        };
        assert_eq!(check(&ok, &bad), Err(MotionError::Tolerances));
        let mut m = ok.clone();
        m.stationary[0].points.truncate(2);
        assert_eq!(
            check(&m, &tol),
            Err(MotionError::Polygon {
                id: 2,
                problem: PolygonProblem::TooFewPoints
            })
        );
        // Larger than the bands hold for: 1e-6 / 1e-7 = 10 across.
        let m = about_y(
            vec![Polygon {
                id: 1,
                points: vec![[0.5, 0.0, 0.0], [0.5, 20.0, 0.0], [0.5, 0.0, 1.0]],
            }],
            vec![],
        );
        assert!(matches!(
            check(&m, &tol),
            Err(MotionError::TooLarge { id: 1, .. })
        ));
    }

    #[test]
    fn the_two_senses_mirror_each_other() {
        // A card standing at x = 0.5, carried about the y axis. A right-handed
        // turn about +y takes +x towards −z, down into a floor card at
        // z = −0.2, which its bottom edge reaches when sin φ = 0.4; the other
        // way it swings up and over, clear.
        let floor = Polygon {
            id: 3,
            points: vec![
                [0.1, 0.2, -0.2],
                [0.9, 0.2, -0.2],
                [0.9, 0.8, -0.2],
                [0.1, 0.8, -0.2],
            ],
        };
        let tol = Tolerances::FOLD;
        let down = about_y(vec![card(1, 0.5)], vec![floor]);
        let up = Motion {
            sense: Sense::Negative,
            ..down.clone()
        };
        let flipped = |m: &Motion| Motion {
            axis: Axis {
                point: [0.0; 3],
                direction: [0.0, -1.0, 0.0],
            },
            sense: match m.sense {
                Sense::Positive => Sense::Negative,
                Sense::Negative => Sense::Positive,
            },
            ..m.clone()
        };
        let stop = check(&down, &tol)
            .expect("checked")
            .crossing
            .expect("the floor is in the way");
        assert!((stop.angle - 0.4f64.asin()).abs() < 1e-12, "{stop:?}");
        assert_eq!(
            stop.pairs,
            vec![CrossingPair {
                moving: 1,
                stationary: 3,
                start: Start::Contact
            }]
        );
        assert_eq!(check(&up, &tol).expect("checked").crossing, None);
        for m in [&down, &up] {
            assert_eq!(
                check(m, &tol).expect("checked").crossing,
                check(&flipped(m), &tol).expect("checked").crossing
            );
        }
    }

    /// Whatever order the angles come in, what is kept is the earliest and
    /// everything within the tie of it, never what ties with a later one.
    #[test]
    fn the_earliest_keeps_what_ties_with_it_in_any_order() {
        let tie = 1e-12;
        let offers = [
            (1.0 + 3e-13, 'b'),
            (2.0, 'x'),
            (1.0, 'a'),
            (1.0 + 1.5e-12, 'y'),
            (1.0 + 9e-13, 'c'),
            (1.0 + 2.2e-12, 'z'),
        ];
        let mut orders = vec![offers.to_vec(), offers.iter().rev().copied().collect()];
        for k in 1..offers.len() {
            let mut turned = offers.to_vec();
            turned.rotate_left(k);
            orders.push(turned);
        }
        for order in orders {
            let mut earliest = Earliest::new();
            for &(angle, item) in &order {
                earliest.offer(angle, item, tie);
            }
            assert_eq!(earliest.angle, Some(1.0), "{order:?}");
            let mut kept: Vec<char> = earliest.items.iter().map(|&(_, c)| c).collect();
            kept.sort_unstable();
            assert_eq!(kept, vec!['a', 'b', 'c'], "{order:?}");
        }
    }

    #[test]
    fn verdicts_are_equal_when_their_crossing_and_touch_are() {
        let tol = Tolerances::FOLD;
        let verdict =
            check(&about_y(vec![card(1, 0.5)], vec![card(2, -0.5)]), &tol).expect("checked");
        let busier = Verdict {
            stats: Stats {
                static_tests: verdict.stats.static_tests + 7,
                ..verdict.stats
            },
            ..verdict.clone()
        };
        assert_eq!(verdict, busier);
        let touched = Verdict {
            touch: Some(Touch {
                angle: 1.0,
                moving: 1,
                stationary: 2,
            }),
            ..verdict.clone()
        };
        assert_ne!(verdict, touched);
        let stopped = Verdict {
            crossing: Some(Crossing {
                angle: 1.0,
                pairs: Vec::new(),
            }),
            ..verdict.clone()
        };
        assert_ne!(verdict, stopped);
    }
}
