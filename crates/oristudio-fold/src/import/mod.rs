//! Import CP (plan D16, D10's inverse): a crease pattern from a file, from
//! Edit or from a sample becomes a state, its layer order completed from its
//! letters.
//!
//! 1. Find the sheet from the border: one closed loop around a convex sheet
//!    — a square, a rectangle, a regular or any other convex polygon —
//!    matched against the sequence's sheet or adopted by an empty sequence
//!    (`placement`).
//! 2. Map the kinds (D10's inverse): B, M and V keep; unassigned with a hint
//!    X is a precrease remembering X; unassigned without one is folded, its
//!    letter decided by the completion (Edit does not fold unassigned lines;
//!    Fold does); crease marks stay flat beside the graph, and aux annotations
//!    remain guides. Edit's cyan/F lines arrive as crease marks.
//! 3. Build the planar graph and its convex faces (`arrangement`), refusing a
//!    crease that is no full chord of its face, and a pattern of more faces
//!    than the layer order's cap (`oristudio_layer_order::MAX_FACES`): its
//!    tables grow with the square of the faces, so the cap is checked before
//!    anything is derived from them.
//! 4. Derive the isometries from a root, the folded view and its constraints
//!    ([`Unordered`]), refusing a pattern whose layers stack too deeply for
//!    their order to be worked out (`oristudio_layer_order::MAX_STACKED_TRIPLES`)
//!    as soon as its overlaps are counted, before its constraints and its
//!    completion.
//! 5. Complete the order seeded by the imported letters
//!    ([`ImportedPattern::complete`]): a true ‹ n of m ›, since the
//!    constraints are Fold's own (D8). Every order offered reproduces the
//!    imported letters; the one picked is stored by witnesses
//!    ([`WitnessOrder::of_state`], the step's `orderJson`) and replayed with
//!    [`ImportedPattern::replay`]. After a step, one that leaves the layers
//!    that did not move as they were is listed first
//!    ([`ImportedPattern::complete_after`], [`keep`]).
//!
//! The kernel's loaders (`.cp`, `.fold`, `.ori`, `.orh`) stay behind the
//! bridge; this module takes plain segments, so it needs no kernel.
//!
//! # Orientation and placement
//!
//! - The pattern's front is the sheet's front, whatever the sequence's start
//!   side: the letters keep their meaning.
//! - A rectangle onto a rectangle is placed in the frame the outline code
//!   chooses. A rectangle that fits the sequence's sheet only turned is
//!   turned a quarter, counter-clockwise, and the summary says so.
//! - Any other sheet is placed by its corners: the pattern as drawn, turned,
//!   scaled and moved so that every corner of its border lands on one of the
//!   sheet's, turned as little as the sheet's symmetry allows (a pattern
//!   drawn as the sheet lies is not turned at all).
//! - The state keeps the current view. Its root is the face containing the
//!   previous root's witness, at the previous root's isometry, so the model
//!   does not jump.
//! - A held spot may choose the root instead ([`ImportTarget::Holding`]):
//!   the face under it stays where the previous state has its paper — on the
//!   flat sheet a sequence starts from, where the sheet has it — which is the
//!   face that holds still (`implementation-plans/hold-still-face.md`, build
//!   decision 12; `implementation-plans/fold-collapse-hold-still.md`). Or
//!   the paper that leaves the most of the sheet where it was ([`hold`]).
//! - With the `kernel` feature, after a 3D state
//!   (`implementation-plans/fold-3d-folds.md`, D6) the previous root keeps
//!   its place too, and its plane becomes the table, as the return to flat
//!   lands a root (D5): laid on the table when it lies there, otherwise
//!   re-based so the side of it the step records (`up`) faces the viewer.
//!   The pattern then folds flat as after a flat state, and
//!   `ImportedPattern::rebase` says how the frame moved.
//!
//! # Fold angles
//!
//! A source may say how far each crease folds (Edit's `fold_magnitude`,
//! FOLD's `edges_foldAngle`): [`ImportKind::Folded`]. A crease
//! at 180°, or with no angle, is today's M or V; one at 0° is a precrease
//! remembering its letter. A pattern with any crease strictly between that
//! its arrangement keeps, and the `kernel` feature, lands as a 3D state
//! (`implementation-plans/fold-3d-folds.md`, Import CP of a pattern with fold
//! angles; [`Imported`], `spatial`): the same sheet, faces, root and anchor
//! as a flat import, the creases at their angles, through the 3D state's own
//! gate (Edit's admission and validity 1–8b), with the order the source
//! carries or Edit's own search finds. That is decided once, by the arranged
//! edges (`arranged`). A pattern with no such crease imports exactly as
//! before angles were read.
//!
//! Refusals name points in the input's coordinates, so they can be marked on
//! the pattern as its file draws it.

pub(crate) mod arrangement;
pub(crate) mod hold;
pub(crate) mod keep;
mod placement;
#[cfg(feature = "kernel")]
mod spatial;

use std::collections::BTreeMap;

use oristudio_geometry::RefusalReason;
use oristudio_geometry::convex;
use oristudio_layer_order::{LayerOrder, LayerOrderError, MAX_FACES, OrieditaRelation};
use serde::{Deserialize, Serialize};
use thiserror::Error;

use crate::complete::{
    BudgetLimit, ChoiceCount, CompletionLimits, CompletionRefusal, CompletionSession, Completions,
    FixedPair,
};
use crate::crease_marks::{self, CreaseMark};
use crate::isometry::Isometry;
use crate::numerics::{MIN_FEATURE, TOL};
use crate::pattern::{Crease, CreaseKind, EdgeId, Face, FaceId, Letter, VertexId};
use crate::refusal::FoldRefusal;
use crate::reversal::StateRef;
use crate::sheet::{Sheet, SheetShape};
#[cfg(feature = "kernel")]
use crate::spatial::{Pose, SpatialRefusal, SpatialState, UpSide};
use crate::state::{State, StateParts};
use crate::unordered::Unordered;
use crate::view::{StartSide, View};
use crate::witness::{Broken, WitnessOrder};

use arrangement::{Kind, Placed};
use keep::{Layers, kept_order};
use placement::Placement;
pub(crate) use placement::Recovered;
#[cfg(feature = "kernel")]
pub use spatial::{ImportedSpatial, OrderSource, Ordered3d, spatial_order_witnesses};

type Point = [f64; 2];

/// The coordinates an input's segments are in. Either way, any placement,
/// rotation and scale: the border fixes the sheet.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum ImportSpace {
    /// y-up, as the sheet frame and FOLD files are.
    Sheet,
    /// Oriedita's model space, y-down: the kernel's coordinates.
    Model,
}

/// What an imported segment is: the kernel's colours and direction hint.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "snake_case", tag = "kind")]
pub enum ImportKind {
    Border,
    Mountain,
    Valley,
    /// A mountain or valley whose source says how far it folds (Edit's
    /// `fold_magnitude`, FOLD's `edges_foldAngle`) short of 180°: its letter
    /// and its magnitude in Edit's 1e-7° unit
    /// (`oristudio_cp::geometry::FoldMagnitude`), 180° being 1,800,000,000.
    /// At 0 it is a precrease remembering its letter; at a magnitude Edit's
    /// flat snap reads as a full fold it is `letter` folded flat; strictly
    /// between, the pattern lands as a 3D state ([`Imported`]). A source
    /// that carries no angles never says this.
    Folded {
        letter: Letter,
        magnitude: u32,
    },
    /// Neither: a precrease remembering `hint` when it has one, otherwise a
    /// fold whose letter the completion decides.
    Unassigned {
        #[serde(default)]
        hint: Option<Letter>,
    },
    /// A flat precrease that need not bound a face (it may end inside paper).
    /// Unlike an unassigned hinge, it never participates in layer completion.
    CreaseMark {
        letter: Letter,
    },
    /// An auxiliary line: a guide, never a crease.
    Aux,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct ImportSegment {
    pub from: Point,
    pub to: Point,
    #[serde(flatten)]
    pub kind: ImportKind,
}

/// A crease pattern to import, with no kernel types.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct CreasePatternInput {
    pub space: ImportSpace,
    pub segments: Vec<ImportSegment>,
}

/// How far an imported mountain or valley folds ([`ImportKind::Folded`]).
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum Reading {
    /// Folded flat: 180°, or no angle given.
    Full,
    /// At 0°: a precrease remembering its letter.
    Flat,
    /// Strictly between, in 1e-7° units.
    Open(u32),
}

/// Edit's full fold, 180°, in its 1e-7° unit (`FoldMagnitude::FULL`).
const FULL_UNITS: u32 = 1_800_000_000;

impl Reading {
    /// The reading of a magnitude in 1e-7° units. A magnitude Edit's flat
    /// snap reads as a full fold (`Fold3dTolerances::flat_snap_degrees`) is
    /// one here too, so Fold and Edit never disagree about what is flat
    /// (plan D12).
    pub(crate) fn of(units: u32) -> Reading {
        match units {
            0 => Reading::Flat,
            units if units >= FULL_UNITS || snaps_to_full(units) => Reading::Full,
            units => Reading::Open(units),
        }
    }
}

#[cfg(feature = "kernel")]
fn snaps_to_full(units: u32) -> bool {
    crate::spatial::FoldAngle::snaps_to_full(units)
}

/// Without the kernel there is no 3D state, and no Edit to snap with: every
/// angle short of 180° is read as given, and refused ([`ImportRefusal::FoldsIn3d`]).
#[cfg(not(feature = "kernel"))]
fn snaps_to_full(_units: u32) -> bool {
    false
}

/// The magnitude of a fold `degrees` short of flat, in 1e-7° units, as a
/// Collapse is given one (`crate::collapse`): rounded as Edit rounds it, and
/// only when it reads as folded short of flat ([`Reading::Open`]). None for
/// an angle that is not a number, lies outside 0–180°, or reads as no fold
/// or a full one.
pub(crate) fn open_units(degrees: f64) -> Option<u32> {
    match Reading::of(rounded_units(degrees)?) {
        Reading::Open(units) => Some(units),
        Reading::Full | Reading::Flat => None,
    }
}

/// Degrees from 1e-7° units: the angle [`open_units`] rounds `degrees` to.
pub(crate) fn degrees_of_units(units: u32) -> f64 {
    f64::from(units) / f64::from(UNITS_PER_DEGREE)
}

/// Edit's unit: 1e-7° (`FoldMagnitude::UNITS_PER_DEGREE`).
const UNITS_PER_DEGREE: u32 = FULL_UNITS / 180;

/// Degrees in 1e-7° units, rounded as Edit rounds them
/// (`FoldMagnitude::from_degrees`); none outside 0–180° or not a number.
#[cfg(feature = "kernel")]
fn rounded_units(degrees: f64) -> Option<u32> {
    use oristudio_cp::geometry::FoldMagnitude;
    FoldMagnitude::from_degrees(degrees)
        .map(|magnitude| FoldMagnitude::to_transport(Some(magnitude)))
}

/// Without the kernel there is no Edit to round with: its rounding, as
/// `FoldMagnitude::from_degrees` writes it.
#[cfg(not(feature = "kernel"))]
fn rounded_units(degrees: f64) -> Option<u32> {
    (degrees.is_finite() && (0.0..=180.0).contains(&degrees))
        .then(|| (degrees * f64::from(UNITS_PER_DEGREE)).round() as u32)
}

impl CreasePatternInput {
    /// A state's crease pattern as an import reads it back, in sheet
    /// coordinates: B, M and V as they are, and F remembering X as
    /// unassigned with hint X (D10). Importing it gives back the state's
    /// creases and faces.
    pub fn of_state(state: &State) -> CreasePatternInput {
        let segments = state
            .creases()
            .iter()
            .map(|c| {
                let [from, to] = c.vertices.map(|v| state.vertices()[v.index()]);
                let kind = match c.kind {
                    CreaseKind::Border => ImportKind::Border,
                    CreaseKind::Folded(Letter::Mountain) => ImportKind::Mountain,
                    CreaseKind::Folded(Letter::Valley) => ImportKind::Valley,
                    CreaseKind::Flat(letter) => ImportKind::Unassigned { hint: Some(letter) },
                };
                ImportSegment { from, to, kind }
            })
            .chain(state.crease_marks().iter().map(|m| ImportSegment {
                from: m.a,
                to: m.b,
                kind: ImportKind::CreaseMark { letter: m.letter },
            }))
            .collect();
        CreasePatternInput {
            space: ImportSpace::Sheet,
            segments,
        }
    }

    /// A 3D state's crease pattern as an import reads it back, in sheet
    /// coordinates: [`CreasePatternInput::of_state`]'s spelling, with every
    /// crease open in the state at its magnitude. Importing it after the
    /// same anchor gives back the state's creases, faces and angles.
    #[cfg(feature = "kernel")]
    pub fn of_spatial(state: &SpatialState) -> CreasePatternInput {
        let parts = state.parts();
        let segments = parts
            .creases
            .iter()
            .map(|c| {
                let [from, to] = c.vertices.map(|v| parts.vertices[v.index()]);
                let kind = match (c.kind, parts.open.get(&c.id)) {
                    (CreaseKind::Border, _) => ImportKind::Border,
                    (CreaseKind::Folded(letter), Some(angle)) => ImportKind::Folded {
                        letter,
                        magnitude: angle.units(),
                    },
                    (CreaseKind::Folded(Letter::Mountain), None) => ImportKind::Mountain,
                    (CreaseKind::Folded(Letter::Valley), None) => ImportKind::Valley,
                    (CreaseKind::Flat(letter), _) => ImportKind::Unassigned { hint: Some(letter) },
                };
                ImportSegment { from, to, kind }
            })
            .chain(parts.marks.iter().map(|m| ImportSegment {
                from: m.a,
                to: m.b,
                kind: ImportKind::CreaseMark { letter: m.letter },
            }))
            .collect();
        CreasePatternInput {
            space: ImportSpace::Sheet,
            segments,
        }
    }
}

/// Where an import lands.
#[derive(Debug, Clone, Copy)]
pub enum ImportTarget<'a> {
    /// A sequence with no steps: it adopts the pattern's sheet — a square, a
    /// rectangle, or the polygon Import starting sheet reads
    /// ([`starting_sheet`]) — seen from `start` as its flat sheet would be.
    Empty { start: StartSide },
    /// A sequence whose current state is this one: the pattern must fit its
    /// sheet; the view is kept and the root continues (plan D16).
    After(&'a State),
    /// As [`ImportTarget::After`], holding still the paper `held` names
    /// (`implementation-plans/hold-still-face.md`, build decision 12;
    /// `implementation-plans/fold-collapse-hold-still.md`, D4): the root is
    /// the pattern's face under its point — found by the rule that finds the
    /// face under the previous root's witness otherwise — kept where `after`
    /// has the paper there ([`hold`]). On the flat sheet a sequence starts
    /// from ([`State::flat`], step 0), every point of the paper lies on its
    /// one face, so that is where the sheet has it. A point off the sheet
    /// holds nothing: the model continues from the state's root, as `After`
    /// does.
    Holding { after: &'a State, held: HeldPoint },
    /// A sequence whose current state is this 3D one (plan D6): the pattern
    /// must fit its sheet, and the view is kept. The root keeps its place
    /// and its plane becomes the table (D5): laid on the table when it lies
    /// there, otherwise re-based so that the side of the root face `up`
    /// names faces the viewer — +z, or −z with the view turned over — which
    /// is the side that faced the camera when the step was made. `up` is
    /// read only then, and refused as missing then (`import_needs_up`).
    #[cfg(feature = "kernel")]
    AfterSpatial {
        state: &'a SpatialState,
        up: Option<UpSide>,
    },
}

/// A point of the paper an import holds still ([`ImportTarget::Holding`]).
#[derive(Debug, Clone, Copy, PartialEq)]
pub enum HeldPoint {
    /// In the input's coordinates: a spot picked on the crease pattern, as
    /// the import is opened.
    Input(Point),
    /// In the sheet frame: what a step keeps ([`ImportedPattern::held`]),
    /// which its replays hold.
    Sheet(Point),
    /// No point given: the one whose paper holding still leaves the most of
    /// the sheet where `after` has it ([`hold::most_paper`]), for a pattern
    /// derived from `after` in place (Collapse's default,
    /// `implementation-plans/fold-collapse-hold-still.md`, D2). The point
    /// chosen is the import's [`ImportedPattern::held`], which a step keeps
    /// as [`HeldPoint::Sheet`].
    MostPaper,
}

impl ImportTarget<'_> {
    fn sheet(&self) -> Option<&Sheet> {
        match self {
            ImportTarget::Empty { .. } => None,
            ImportTarget::After(state) | ImportTarget::Holding { after: state, .. } => {
                Some(state.sheet())
            }
            #[cfg(feature = "kernel")]
            ImportTarget::AfterSpatial { state, .. } => Some(&state.parts().sheet),
        }
    }

    /// The view the import keeps: after a 3D state, its face-on view, which
    /// is its view unless a 3D turn tilted it (plan
    /// `fold-3d-hold-still.md` §4, L13).
    fn view(&self) -> View {
        match self {
            ImportTarget::Empty { start } => View::starting(*start),
            ImportTarget::After(state) | ImportTarget::Holding { after: state, .. } => state.view(),
            #[cfg(feature = "kernel")]
            ImportTarget::AfterSpatial { state, .. } => state.parts().face_on_view(),
        }
    }

    fn step(&self) -> u32 {
        match self {
            ImportTarget::Empty { .. } => 1,
            ImportTarget::After(state) | ImportTarget::Holding { after: state, .. } => {
                state.step() + 1
            }
            #[cfg(feature = "kernel")]
            ImportTarget::AfterSpatial { state, .. } => state.parts().step + 1,
        }
    }

    /// A sheet point on the root and the isometry it keeps; after a 3D
    /// state, with the re-base that brought it to the table. A held point
    /// chooses the root once the faces are read ([`hold`]); until then the
    /// previous root continues.
    fn anchor(&self, sheet: &Sheet) -> Result<Anchor, ImportRefusal> {
        let [x0, y0, x1, y1] = convex::bounding_box(sheet.outline());
        let centre = [(x0 + x1) / 2.0, (y0 + y1) / 2.0];
        let continued = |state: &State| {
            Anchor::kept(
                state.face_witness(state.root()).unwrap_or(centre),
                state.isometry(state.root()).unwrap_or_default(),
            )
        };
        Ok(match self {
            ImportTarget::Empty { .. } => Anchor::kept(centre, Isometry::IDENTITY),
            ImportTarget::After(state) | ImportTarget::Holding { after: state, .. } => {
                continued(state)
            }
            #[cfg(feature = "kernel")]
            ImportTarget::AfterSpatial { state, up } => {
                let parts = state.parts();
                // The root's witness, as a flat state's names it.
                let point = state
                    .face_position(parts.root)
                    .and_then(|f| parts.sheet_polygon(f))
                    .and_then(|ring| convex::centroid(&ring))
                    .unwrap_or(centre);
                let (isometry, rebase) = state.root_laid(*up).map_err(landing_refused)?;
                Anchor {
                    rebase,
                    ..Anchor::kept(point, isometry)
                }
            }
        })
    }
}

/// Where an import's root lands: a sheet point on the previous root, the
/// isometry the root there keeps, and after a 3D state the re-base that
/// brought the previous root's plane to the table.
struct Anchor {
    point: Point,
    isometry: Isometry,
    #[cfg(feature = "kernel")]
    rebase: Option<Pose>,
}

impl Anchor {
    /// An anchor in the frame it was given.
    fn kept(point: Point, isometry: Isometry) -> Anchor {
        Anchor {
            point,
            isometry,
            #[cfg(feature = "kernel")]
            rebase: None,
        }
    }
}

/// The landing of a 3D state's root as Import CP refuses it: a missing `up`
/// under its own code; anything else is a defect, since the 3D state's gate
/// admitted the root's pose.
#[cfg(feature = "kernel")]
fn landing_refused(refusal: SpatialRefusal) -> ImportRefusal {
    match refusal {
        SpatialRefusal::NeedsUp => ImportRefusal::NeedsUp,
        other => ImportRefusal::Internal {
            message: other.to_string(),
        },
    }
}

/// Which shape Import CP cannot import.
#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "snake_case", tag = "source")]
pub enum UnsupportedShape {
    /// The pattern's border is a closed loop but no sheet Fold folds: it
    /// bends inward, or a side is shorter than the minimum feature. Its
    /// corners.
    Pattern { corners: Vec<Point> },
}

/// Everything Import CP refuses. Points are in the input's coordinates.
#[derive(Debug, Clone, PartialEq, Serialize, Error)]
#[serde(tag = "code")]
pub enum ImportRefusal {
    #[serde(rename = "import_not_finite")]
    #[error("segment {segment} has a coordinate that is not finite")]
    NotFinite { segment: usize },
    #[serde(rename = "import_no_border")]
    #[error("the crease pattern has no border")]
    NoBorder,
    #[serde(rename = "import_outline_loops")]
    #[error("the border makes {count} loops; a sheet is one")]
    OutlineLoops { count: usize },
    #[serde(rename = "import_outline_invalid")]
    #[error("the border is not one simple closed loop")]
    OutlineInvalid { reason: RefusalReason },
    #[serde(rename = "import_shape_unsupported")]
    #[error("the pattern's border is no convex sheet")]
    ShapeUnsupported { which: UnsupportedShape },
    /// A rectangle that fits the sequence's rectangle at no quarter turn:
    /// widths and heights with the longer side 1.
    #[serde(rename = "import_shape_mismatch")]
    #[error("the pattern's sheet is {found:?}, the sequence's {expected:?}")]
    ShapeMismatch { expected: [f64; 2], found: [f64; 2] },
    /// A polygon sheet (the pattern's, the sequence's or both) that fits the
    /// other at no turn, scale and shift: the sequence's corners in the
    /// sheet frame, the pattern's in the input's coordinates.
    #[serde(rename = "import_shape_mismatch")]
    #[error(
        "the pattern's sheet ({} corners) is not the sequence's ({} corners) turned or scaled",
        found_corners.len(),
        expected_corners.len()
    )]
    OutlineMismatch {
        expected_corners: Vec<Point>,
        found_corners: Vec<Point>,
    },
    #[serde(rename = "import_crease_off_sheet")]
    #[error("segment {segment} leaves the sheet at {point:?}")]
    CreaseOffSheet { segment: usize, point: Point },
    #[serde(rename = "import_conflicting_creases")]
    #[error("segments {segments:?} lie on each other with different kinds")]
    ConflictingCreases { segments: [usize; 2], point: Point },
    #[serde(rename = "import_crease_not_chord")]
    #[error("segment {segment} ends inside the paper at {point:?}")]
    CreaseNotChord {
        segment: usize,
        kind: ImportKind,
        point: Point,
    },
    #[serde(rename = "import_disconnected_creases")]
    #[error("creases near {point:?} touch neither the border nor another crease")]
    DisconnectedCreases { point: Point },
    #[serde(rename = "import_non_convex_face")]
    #[error("a face has a reflex corner at {point:?}")]
    NonConvexFace { point: Point },
    /// More faces than Fold folds (`oristudio_layer_order::MAX_FACES`):
    /// refused as soon as the faces are counted, before anything is derived
    /// from them.
    #[serde(rename = "import_too_many_faces")]
    #[error("the crease pattern has {face_count} faces, over the {limit} cap")]
    TooManyFaces { face_count: usize, limit: usize },
    /// Layers stacked too deeply for Fold to work out their order
    /// (`oristudio_layer_order::MAX_STACKED_TRIPLES`): refused as soon as
    /// the folded faces' overlaps are known, before any constraint or order.
    #[serde(rename = "import_stacked_too_deep")]
    #[error(
        "the crease pattern stacks up to {deepest} layers deep, {triples} overlapping triples over the {limit} cap"
    )]
    StackedTooDeep {
        deepest: usize,
        triples: u64,
        limit: u64,
    },
    /// The pattern does not fold flat with its kinds: a vertex lands in two
    /// places, a hinge has the wrong orientations, or the folded image is
    /// malformed. `points` are the vertices and face witnesses it names.
    #[serde(rename = "import_not_flat_foldable")]
    #[error("the crease pattern does not fold flat: {refusal}")]
    NotFlatFoldable {
        refusal: FoldRefusal,
        points: Vec<Point>,
    },
    #[serde(rename = "import_ambiguous_overlap")]
    #[error("faces overlap by less than the tolerance can decide")]
    AmbiguousOverlap { points: Vec<Point> },
    /// No layer order agrees with the letters (and the other fixed orders).
    #[serde(rename = "import_no_order")]
    #[error("no layer order fits: {refusal}")]
    NoOrder {
        refusal: CompletionRefusal,
        points: Vec<Point>,
    },
    #[serde(rename = "import_budget_exceeded")]
    #[error("the layer-order search hit its {limit:?} budget after {nodes} nodes")]
    BudgetExceeded { limit: BudgetLimit, nodes: u64 },
    /// Edit's relations leave more than one order.
    #[serde(rename = "import_order_open")]
    #[error("the relations leave {} order(s), not one", orders.orders)]
    OrderOpen { orders: ChoiceCount },
    #[serde(rename = "import_witness_not_in_face")]
    #[error("{point:?} lies in no face of the pattern")]
    WitnessNotInFace { point: Point },
    #[serde(rename = "import_relation_one_face")]
    #[error("a relation names one face twice")]
    RelationOneFace { points: [Point; 2] },
    /// After a 3D state whose root lies off the table (plan D5, D6): no side
    /// of the root was given to face the viewer once its plane becomes the
    /// table.
    #[serde(rename = "import_needs_up")]
    #[error(
        "the import lands after a 3D state whose root lies off the table, and no side of it was given to face the viewer"
    )]
    NeedsUp,
    /// The pattern folds short of flat — a crease of it is left open by the
    /// arrangement — and was given to a call that makes flat states only
    /// ([`ImportedPattern::new`]): [`Imported::new`] lands it as a 3D state.
    #[serde(rename = "import_folds_in_3d")]
    #[error("the crease pattern folds short of flat: it lands as a 3D state")]
    FoldsIn3d,
    /// The pattern's fold angles do not fold rigid paper, as Edit's 3D fold
    /// and the 3D state's gate judge it (`implementation-plans/fold-3d-folds.md`,
    /// "Validity" 1–4): its creases do not close around a vertex, the paper
    /// passes through itself at a vertex, two faces lie too near one plane
    /// to tell apart, … `reason` is the gate's code
    /// (`SpatialRefusal::code`); `points` are the vertices and faces it
    /// names, in the input's coordinates.
    #[serde(rename = "import_not_foldable_3d")]
    #[error("the crease pattern's fold angles do not fold rigid paper ({reason})")]
    NotFoldable3d {
        reason: &'static str,
        points: Vec<Point>,
    },
    /// A pattern that folds in 3D, and no layer order for it that the 3D
    /// state's gate accepts: none the source carried, and Edit's own search
    /// found none, gave up, or found only orders the gate refuses (`gate`,
    /// the last one's code). Never a flat guess.
    #[serde(rename = "import_3d_no_order")]
    #[error("no layer order for the 3D state ({why:?})")]
    NoOrder3d {
        why: NoOrder3dWhy,
        #[serde(skip_serializing_if = "Option::is_none")]
        gate: Option<&'static str>,
    },
    /// A defect, never the input's fault.
    #[serde(rename = "import_internal")]
    #[error("internal error: {message}")]
    Internal { message: String },
}

impl ImportRefusal {
    /// The stable snake_case code, the serialized tag.
    pub fn code(&self) -> &'static str {
        match self {
            ImportRefusal::NotFinite { .. } => "import_not_finite",
            ImportRefusal::NoBorder => "import_no_border",
            ImportRefusal::OutlineLoops { .. } => "import_outline_loops",
            ImportRefusal::OutlineInvalid { .. } => "import_outline_invalid",
            ImportRefusal::ShapeUnsupported { .. } => "import_shape_unsupported",
            ImportRefusal::ShapeMismatch { .. } | ImportRefusal::OutlineMismatch { .. } => {
                "import_shape_mismatch"
            }
            ImportRefusal::CreaseOffSheet { .. } => "import_crease_off_sheet",
            ImportRefusal::ConflictingCreases { .. } => "import_conflicting_creases",
            ImportRefusal::CreaseNotChord { .. } => "import_crease_not_chord",
            ImportRefusal::DisconnectedCreases { .. } => "import_disconnected_creases",
            ImportRefusal::NonConvexFace { .. } => "import_non_convex_face",
            ImportRefusal::TooManyFaces { .. } => "import_too_many_faces",
            ImportRefusal::StackedTooDeep { .. } => "import_stacked_too_deep",
            ImportRefusal::NotFlatFoldable { .. } => "import_not_flat_foldable",
            ImportRefusal::AmbiguousOverlap { .. } => "import_ambiguous_overlap",
            ImportRefusal::NoOrder { .. } => "import_no_order",
            ImportRefusal::BudgetExceeded { .. } => "import_budget_exceeded",
            ImportRefusal::OrderOpen { .. } => "import_order_open",
            ImportRefusal::WitnessNotInFace { .. } => "import_witness_not_in_face",
            ImportRefusal::RelationOneFace { .. } => "import_relation_one_face",
            ImportRefusal::NeedsUp => "import_needs_up",
            ImportRefusal::FoldsIn3d => "import_folds_in_3d",
            ImportRefusal::NotFoldable3d { .. } => "import_not_foldable_3d",
            ImportRefusal::NoOrder3d { .. } => "import_3d_no_order",
            ImportRefusal::Internal { .. } => "import_internal",
        }
    }

    /// The same refusal with its sheet points mapped by `f`.
    fn map_points(self, f: impl Fn(Point) -> Point) -> ImportRefusal {
        match self {
            ImportRefusal::CreaseOffSheet { segment, point } => ImportRefusal::CreaseOffSheet {
                segment,
                point: f(point),
            },
            ImportRefusal::ConflictingCreases { segments, point } => {
                ImportRefusal::ConflictingCreases {
                    segments,
                    point: f(point),
                }
            }
            ImportRefusal::CreaseNotChord {
                segment,
                kind,
                point,
            } => ImportRefusal::CreaseNotChord {
                segment,
                kind,
                point: f(point),
            },
            ImportRefusal::DisconnectedCreases { point } => {
                ImportRefusal::DisconnectedCreases { point: f(point) }
            }
            ImportRefusal::NonConvexFace { point } => {
                ImportRefusal::NonConvexFace { point: f(point) }
            }
            other => other,
        }
    }
}

/// Why a pattern that folds in 3D has no layer order ([`ImportRefusal::NoOrder3d`]).
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum NoOrder3dWhy {
    /// Edit's search stopped before it answered: its time limit or its
    /// iteration budget.
    GaveUp,
    /// Edit's search found that no stacking exists.
    None,
    /// Every order Edit's search gave, the 3D state's gate refused.
    Refused,
}

/// What an import found, for the step's summary and the UI.
#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct ImportSummary {
    /// The sheet: the sequence's, or the pattern's for an empty sequence,
    /// which adopts it.
    pub shape: SheetShape,
    /// The pattern was turned a quarter, counter-clockwise, to fit.
    /// (A polygon may be turned by another angle to fit; only a quarter is
    /// said.)
    pub quarter_turn: bool,
    pub faces: usize,
    pub mountains: usize,
    pub valleys: usize,
    pub precreases: usize,
    /// Folded creases whose letter the completion decides.
    pub unknown_letters: usize,
    /// Of the mountains and valleys, those folded short of flat: a pattern
    /// with any lands as a 3D state. Left out when none, as every summary
    /// before it.
    #[serde(skip_serializing_if = "is_zero")]
    pub open: usize,
    /// Aux lines in sheet coordinates, for the caller to keep as marks or
    /// drop.
    pub guides: Vec<[Point; 2]>,
    /// Segments, or pieces of them, that added nothing.
    pub dropped: usize,
}

fn is_zero(count: &usize) -> bool {
    *count == 0
}

/// An imported crease pattern, checked up to its layer order.
#[derive(Debug, Clone)]
pub struct ImportedPattern {
    unordered: Unordered,
    placement: Placement,
    summary: ImportSummary,
    /// The sheet point whose face it holds still, when a held point chose
    /// its root ([`ImportTarget::Holding`]).
    held: Option<Point>,
    /// After a 3D state, the re-base that brought its root to the table.
    #[cfg(feature = "kernel")]
    rebase: Option<Pose>,
}

/// The sheet a crease pattern's border outlines, for a sequence to start
/// from ("Import starting sheet"): a square, a rectangle, or any other outline
/// as a polygon in the unit sheet frame, validated as a sheet the engine
/// folds — convex, no side shorter than the minimum feature
/// ([`Sheet::new`]). Only the border is read; the creases are left alone,
/// so a pattern that does not fold flat still gives its sheet.
pub fn starting_sheet(
    input: &CreasePatternInput,
) -> Result<Result<SheetShape, FoldRefusal>, ImportRefusal> {
    if let Some(segment) = input
        .segments
        .iter()
        .position(|s| s.from.iter().chain(&s.to).any(|c| !c.is_finite()))
    {
        return Err(ImportRefusal::NotFinite { segment });
    }
    let shape = placement::starting_sheet(input)?;
    Ok(Sheet::new(&shape).map(|sheet| match shape {
        // As the sheet stores it: counter-clockwise.
        SheetShape::Polygon { .. } => SheetShape::Polygon {
            points: sheet.outline().to_vec(),
        },
        other => other,
    }))
}

/// What an import makes of a crease pattern (`implementation-plans/fold-3d-folds.md`,
/// Import CP of a pattern with fold angles): a flat pattern whose order is
/// still to be chosen, as every import before angles were read, or — with
/// the `kernel` feature, for a pattern with a crease folded short of flat
/// that its arrangement keeps (one along the border, or shorter than the
/// tolerance, folds nothing) — a 3D one, admitted by Edit's gate, whose
/// order the source carries or Edit's search finds ([`ImportedSpatial`]).
#[derive(Debug, Clone)]
pub enum Imported {
    Flat(Box<ImportedPattern>),
    #[cfg(feature = "kernel")]
    Spatial(Box<ImportedSpatial>),
}

impl Imported {
    /// The pattern imported against `target`: flat exactly as
    /// [`ImportedPattern::new`] makes it when no crease folds short of
    /// flat, otherwise in 3D. In 3D the most paper ([`HeldPoint::MostPaper`])
    /// is read from the poses Edit's gate places with the previous root
    /// continued, and the pattern read again holding the point it chose
    /// (`hold`'s module docs), which a step then keeps: so a 3D Collapse
    /// with no pin is admitted twice as it opens, and once as it replays.
    pub fn new(
        input: &CreasePatternInput,
        target: ImportTarget<'_>,
    ) -> Result<Imported, ImportRefusal> {
        Imported::trusting(input, target, &|_| false)
    }

    /// [`Imported::new`], where in 3D Edit's gate trusts every vertex of the
    /// pattern `trust` takes by its point in the input's coordinates
    /// (`crate::spatial::Admitted::trusting`): Collapse's landing, which
    /// trusts the vertices it leaves as its parent had them
    /// (`implementation-plans/fold-collapse-fold-angles.md`, D15). Import CP
    /// trusts none. A flat pattern is read as [`Imported::new`] reads it:
    /// Fold's own flat checks hold every vertex of it.
    pub fn trusting(
        input: &CreasePatternInput,
        target: ImportTarget<'_>,
        trust: &dyn Fn(Point) -> bool,
    ) -> Result<Imported, ImportRefusal> {
        let read = read(input, target)?;
        #[cfg(feature = "kernel")]
        if !read.open.is_empty() {
            let spatial = ImportedSpatial::of_read(read, trust)?;
            let held = match target {
                ImportTarget::Holding {
                    after,
                    held: HeldPoint::MostPaper,
                } => hold::most_paper_spatial(after, &spatial).map(|p| (after, p)),
                _ => None,
            };
            let spatial = match held {
                Some((after, p)) => {
                    let target = ImportTarget::Holding {
                        after,
                        held: HeldPoint::Sheet(p),
                    };
                    ImportedSpatial::of_read(self::read(input, target)?, trust)?
                }
                None => spatial,
            };
            return Ok(Imported::Spatial(Box::new(spatial)));
        }
        #[cfg(not(feature = "kernel"))]
        let _ = trust;
        ImportedPattern::of_read(read).map(|pattern| Imported::Flat(Box::new(pattern)))
    }

    pub fn summary(&self) -> &ImportSummary {
        match self {
            Imported::Flat(pattern) => pattern.summary(),
            #[cfg(feature = "kernel")]
            Imported::Spatial(pattern) => pattern.summary(),
        }
    }

    /// The sheet point whose paper the import holds still, flat or in 3D
    /// ([`ImportedPattern::held`]).
    pub fn held(&self) -> Option<Point> {
        match self {
            Imported::Flat(pattern) => pattern.held(),
            #[cfg(feature = "kernel")]
            Imported::Spatial(pattern) => pattern.held(),
        }
    }
}

/// An imported pattern read up to its state's parts: the sheet recovered,
/// the faces built, the root anchored, and nothing derived from the folding
/// yet. Shared by the flat import and the 3D one.
struct Read {
    placement: Placement,
    summary: ImportSummary,
    /// With an empty order.
    parts: StateParts,
    /// Folded creases whose letter the order decides (flat only).
    unknown: Vec<EdgeId>,
    /// Every crease folded short of flat, at its magnitude in 1e-7° units:
    /// some exactly when the pattern lands in 3D ([`arranged`]).
    open: BTreeMap<EdgeId, u32>,
    #[cfg(feature = "kernel")]
    rebase: Option<Pose>,
    /// The sheet point whose face the root is, when a held point chose it
    /// ([`ImportTarget::Holding`]).
    held: Option<Point>,
}

impl ImportedPattern {
    /// Recover the sheet, build the faces and derive everything but the
    /// order. A pattern that folds short of flat is refused
    /// ([`ImportRefusal::FoldsIn3d`]): [`Imported::new`] takes it.
    pub fn new(
        input: &CreasePatternInput,
        target: ImportTarget<'_>,
    ) -> Result<ImportedPattern, ImportRefusal> {
        ImportedPattern::of_read(read(input, target)?)
    }

    /// [`ImportedPattern::new`] with the pattern on the target's sheet as
    /// `recovered` has it.
    pub(crate) fn recovered(
        input: &CreasePatternInput,
        target: ImportTarget<'_>,
        recovered: Recovered,
    ) -> Result<ImportedPattern, ImportRefusal> {
        ImportedPattern::of_read(read_on(input, target, recovered)?)
    }

    /// The flat back half: the folding derived from the parts read.
    fn of_read(read: Read) -> Result<ImportedPattern, ImportRefusal> {
        let Read {
            placement,
            summary,
            parts,
            unknown,
            open,
            #[cfg(feature = "kernel")]
            rebase,
            held,
        } = read;
        if !open.is_empty() {
            return Err(ImportRefusal::FoldsIn3d);
        }
        let unordered = Unordered::new(parts.clone(), unknown)
            .map_err(|refusal| not_flat_foldable(refusal, &parts, &placement))?;
        Ok(ImportedPattern {
            unordered,
            placement,
            summary,
            held,
            #[cfg(feature = "kernel")]
            rebase,
        })
    }
}

/// The front half of every import (see [`Read`]). Refuses in the order an
/// import always has: coordinates, the sheet, the creases, the face cap, the
/// root's landing.
fn read(input: &CreasePatternInput, target: ImportTarget<'_>) -> Result<Read, ImportRefusal> {
    read_on(input, target, recover(input, target.sheet())?)
}

/// The sheet a pattern lands on, and how: `sequence`'s, or its own when there
/// is none.
pub(crate) fn recover(
    input: &CreasePatternInput,
    sequence: Option<&Sheet>,
) -> Result<Recovered, ImportRefusal> {
    if let Some(segment) = input
        .segments
        .iter()
        .position(|s| s.from.iter().chain(&s.to).any(|c| !c.is_finite()))
    {
        return Err(ImportRefusal::NotFinite { segment });
    }
    placement::recover(input, sequence)
}

/// [`read`] past the sheet.
fn read_on(
    input: &CreasePatternInput,
    target: ImportTarget<'_>,
    recovered: Recovered,
) -> Result<Read, ImportRefusal> {
    let Recovered {
        placement,
        sheet,
        shape,
    } = recovered;
    let mut drawn = Vec::new();
    let mut guides = Vec::new();
    let mut marks = Vec::new();
    for (segment, s) in input.segments.iter().enumerate() {
        let ends = [placement.to_sheet(s.from), placement.to_sheet(s.to)];
        if let ImportKind::CreaseMark { letter } = s.kind {
            // Flat ink outside the recovered sheet carries no paper. Clip
            // it here; active creases still use the strict chord checks.
            if let Some([u0, u1]) = crease_marks::span_inside(ends[0], ends[1], sheet.outline()) {
                let mark = CreaseMark {
                    a: ends[0],
                    b: ends[1],
                    letter,
                    // Existing flat lines, not M/V instructions made by
                    // this collapse. Their original folding date is unknown.
                    made_at: 0,
                };
                let mark = CreaseMark {
                    a: mark.at(u0),
                    b: mark.at(u1),
                    ..mark
                };
                if mark.length() >= MIN_FEATURE {
                    marks.push(mark);
                }
            }
            continue;
        }
        // Aux lines are guides however the pattern is read.
        match Kind::of(s.kind, false) {
            Some(_) => drawn.push(Drawn {
                ends,
                kind: s.kind,
                segment,
            }),
            None => guides.push(ends),
        }
    }
    let arrangement = arranged(&drawn, &sheet, &placement)?;
    if arrangement.faces.len() > MAX_FACES {
        return Err(ImportRefusal::TooManyFaces {
            face_count: arrangement.faces.len(),
            limit: MAX_FACES,
        });
    }

    let step = target.step();
    let mut summary = ImportSummary {
        shape,
        quarter_turn: placement.quarter_turn(),
        faces: arrangement.faces.len(),
        mountains: 0,
        valleys: 0,
        precreases: 0,
        unknown_letters: 0,
        open: 0,
        guides,
        dropped: arrangement.dropped,
    };
    let mut unknown = Vec::new();
    let mut open = BTreeMap::new();
    let creases: Vec<Crease> = arrangement
        .edges
        .iter()
        .enumerate()
        .map(|(k, e)| {
            let id = EdgeId(k as u32);
            let kind = match e.kind {
                Kind::Border => CreaseKind::Border,
                Kind::Folded(Some(letter)) => {
                    match letter {
                        Letter::Mountain => summary.mountains += 1,
                        Letter::Valley => summary.valleys += 1,
                    }
                    CreaseKind::Folded(letter)
                }
                // Folded short of flat: a folded crease with its angle.
                Kind::Open(letter, units) => {
                    match letter {
                        Letter::Mountain => summary.mountains += 1,
                        Letter::Valley => summary.valleys += 1,
                    }
                    summary.open += 1;
                    open.insert(id, units);
                    CreaseKind::Folded(letter)
                }
                // A placeholder: the order decides.
                Kind::Folded(None) => {
                    summary.unknown_letters += 1;
                    unknown.push(id);
                    CreaseKind::Folded(Letter::Valley)
                }
                Kind::Flat(letter) => {
                    summary.precreases += 1;
                    CreaseKind::Flat(letter)
                }
            };
            Crease {
                id,
                vertices: e.ends.map(|v| VertexId(v as u32)),
                kind,
                made_at: if kind == CreaseKind::Border { 0 } else { step },
            }
        })
        .collect();
    // Active creases and the border own any coincident stretch. Deduplicate
    // first, then merge split export fragments so import is idempotent.
    marks = crease_marks::add_in_turn(marks);
    marks = crease_marks::carry(&marks, &arrangement.vertices, &creases);
    marks.retain(|m| {
        !creases.iter().any(|c| {
            c.kind == CreaseKind::Border && {
                let [a, b] = c.vertices.map(|v| arrangement.vertices[v.index()]);
                crease_marks::covered(m, a, b).is_some()
            }
        })
    });
    marks = crease_marks::merge(marks);
    summary.precreases += marks.len();
    let faces: Vec<Face> = arrangement
        .faces
        .iter()
        .enumerate()
        .map(|(f, ring)| Face {
            id: FaceId(f as u32),
            ring: ring.iter().map(|&v| VertexId(v as u32)).collect(),
            parent: None,
            born: step,
        })
        .collect();
    let anchor = target.anchor(&sheet)?;
    let root = root_face(&arrangement, anchor.point);
    let mut parts = StateParts {
        sheet,
        vertices: arrangement.vertices,
        creases,
        faces,
        root: FaceId(root as u32),
        root_isometry: anchor.isometry,
        order: LayerOrder::new(),
        view: target.view(),
        step,
        marks,
    };
    // A held point chooses the root in place of the previous root's witness.
    // The most paper of a pattern that folds in 3D is read from the poses
    // Edit's gate places: the root continues until then ([`Imported::new`]).
    let held = match target {
        ImportTarget::Holding {
            held: HeldPoint::MostPaper,
            ..
        } if !open.is_empty() => None,
        ImportTarget::Holding { after, held } => hold::hold(after, held, &placement, &mut parts),
        _ => None,
    };
    Ok(Read {
        placement,
        summary,
        parts,
        unknown,
        open,
        #[cfg(feature = "kernel")]
        rebase: anchor.rebase,
        held,
    })
}

/// A border or crease segment as drawn, in sheet coordinates, with its input
/// kind: [`arranged`] reads it.
struct Drawn {
    ends: [Point; 2],
    kind: ImportKind,
    segment: usize,
}

/// The planar graph of an import's border and creases. Whether the pattern
/// lands in 3D is decided here, once, by the arranged edges: in 3D when an
/// edge keeps a fold angle short of flat ([`Kind::Open`]), which
/// [`Read::open`] then holds. Every caller reads that, and nothing else.
///
/// A pattern drawn with such an angle is read first as a 3D pattern, its
/// unassigned creases with no letter as precreases remembering a valley
/// ([`Kind::of`]). When none of its open creases is left — each lay along
/// the border, which wins, or was shorter than the tolerance — it lands
/// flat, and is read again as every flat pattern is, those creases folded
/// with the letter the order decides: exactly as before fold angles were
/// read. A pattern drawn with no such angle is read flat, once.
fn arranged(
    drawn: &[Drawn],
    sheet: &Sheet,
    placement: &Placement,
) -> Result<arrangement::Arrangement, ImportRefusal> {
    let arrange = |in_3d: bool| {
        let placed: Vec<Placed> = drawn
            .iter()
            .filter_map(|d| {
                Some(Placed {
                    ends: d.ends,
                    kind: Kind::of(d.kind, in_3d)?,
                    segment: d.segment,
                })
            })
            .collect();
        arrangement::arrange(&placed, sheet).map_err(|r| r.map_points(|p| placement.to_input(p)))
    };
    let opens = |kind: Option<Kind>| matches!(kind, Some(Kind::Open(..)));
    if drawn.iter().any(|d| opens(Kind::of(d.kind, true))) {
        let in_3d = arrange(true)?;
        if in_3d.edges.iter().any(|e| opens(Some(e.kind))) {
            return Ok(in_3d);
        }
    }
    arrange(false)
}

impl ImportedPattern {
    pub fn summary(&self) -> &ImportSummary {
        &self.summary
    }

    /// The sheet point, in the sheet frame, whose paper the import holds
    /// still in place of the previous root's: what a step keeps (`cp-jump`'s
    /// and `collapse`'s `heldAt`), so that its replays hold that paper too
    /// ([`HeldPoint::Sheet`]). For [`HeldPoint::MostPaper`], the point it
    /// chose. None when no held point chose the root: none was given, it lay
    /// off the sheet, or the most paper was asked of a pattern that does not
    /// derive ([`ImportTarget::Holding`]).
    pub fn held(&self) -> Option<Point> {
        self.held
    }

    /// The re-base that brought the previous root's plane to the table
    /// (plan D5, D6), model frame to model frame: none after a flat state,
    /// and none after a 3D state whose root lay on the table. A camera
    /// follows it, so the picture of the paper that stayed does not move.
    #[cfg(feature = "kernel")]
    pub fn rebase(&self) -> Option<Pose> {
        self.rebase
    }

    pub fn sheet(&self) -> &Sheet {
        &self.unordered.parts().sheet
    }

    /// The parts, view and constraint problem, before the order.
    pub fn unordered(&self) -> &Unordered {
        &self.unordered
    }

    /// Turn the view the import lands in by `angle` radians,
    /// counter-clockwise on the display, from the target's (which the import
    /// keeps, plan D16): the imported step is then seen turned, as if a
    /// rotate step followed it, with no step of its own (the Layer order
    /// dialog's Rotate, `implementation-plans/layer-order-dialog.md`). Only
    /// the view turns; the order, the letters and every stored point stay in
    /// the model frame. A non-finite angle is no turn.
    pub fn rotate_view(&mut self, angle: f64) {
        self.unordered.rotate_view(angle);
    }

    /// Turn the view the import lands in over, side to side (about the
    /// display's vertical axis), as a Turn over step turns it: the imported
    /// step is then seen from the other side of the paper, with no step of
    /// its own (the Layer order dialog's Side,
    /// `implementation-plans/fold-import-dialog-side.md`). Only the view
    /// turns; the order, the letters and every stored point stay in the
    /// model frame. Twice is no turn.
    pub fn turn_over_view(&mut self) {
        self.unordered.turn_over_view();
    }

    /// Set the step each crease of the pattern was made at, by its sheet
    /// ends and kind, in place of the import's own step: Collapse keeps its
    /// parent's dates for the creases it leaves alone ([`crate::collapse`]).
    pub(crate) fn retime(&mut self, made_at: impl Fn(Point, Point, CreaseKind) -> u32) {
        self.unordered.retime(made_at);
    }

    /// Add crease marks beside the pattern's own, each made at the step it
    /// carries: Collapse's new marks ([`crate::collapse`]), which read as
    /// input would be dated 0, as an imported mark is, and so hidden from
    /// the step that made them. They are trimmed as the import's own are
    /// ([`Unordered::add_marks`]).
    pub(crate) fn add_marks(&mut self, marks: Vec<CreaseMark>) {
        let before = self.unordered.parts().marks.len();
        self.unordered.add_marks(marks);
        let after = self.unordered.parts().marks.len();
        self.summary.precreases = (self.summary.precreases + after).saturating_sub(before);
    }

    /// An input point in sheet coordinates.
    pub fn to_sheet(&self, p: Point) -> Point {
        self.placement.to_sheet(p)
    }

    /// Where the input lies on the sheet, [`Self::to_sheet`] as a map:
    /// `x' = a x + b y + c`, `y' = d x + e y + f`, as `[a, b, c, d, e, f]`.
    pub fn laid(&self) -> [f64; 6] {
        self.placement.affine()
    }

    /// A sheet point in the input's coordinates.
    pub fn to_input(&self, p: Point) -> Point {
        self.placement.to_input(p)
    }

    /// Every order the imported letters allow (U creases stay open).
    pub fn complete(&self, limits: &CompletionLimits) -> Result<Completions, ImportRefusal> {
        self.complete_with(&[], limits)
    }

    /// Every order the imported letters and `fixed` allow.
    pub fn complete_with(
        &self,
        fixed: &[FixedPair],
        limits: &CompletionLimits,
    ) -> Result<Completions, ImportRefusal> {
        let mut all = self.unordered.letter_seeds();
        all.extend_from_slice(fixed);
        self.unordered
            .complete(&all, limits)
            .map_err(|r| self.refused_order(r))
    }

    /// The orders that leave the layers of `previous`, the state this was
    /// imported after, as they are in the paper that moved as one ([`keep`]):
    /// one, when what moved can lie only one way among them. The first keeps
    /// the most of the rest that moved the same way. None when no paper that
    /// moved as one has layers, or no order keeps them.
    pub fn kept(&self, previous: StateRef<'_>, limits: &CompletionLimits) -> Option<Completions> {
        let Layers { as_one, alike } = kept_order(previous, &self.unordered);
        if as_one.is_empty() {
            return None;
        }
        let kept = self.complete_with(&as_one, limits).ok()?;
        Some(kept.nearest_first(&alike))
    }

    /// [`ImportedPattern::complete`] with the one nearest the layers of
    /// `previous` listed first: the first that keeps them, when there is one
    /// ([`ImportedPattern::kept`]), or the one listed that keeps the most.
    pub fn complete_after(
        &self,
        previous: StateRef<'_>,
        limits: &CompletionLimits,
    ) -> Result<Completions, ImportRefusal> {
        let every = self.complete(limits)?;
        if every.is_unique() {
            return Ok(every);
        }
        let kept = self.kept(previous, limits);
        Ok(match kept.and_then(|kept| kept.first()) {
            Some(first) => every.led_by(&first),
            None => self.nearest_first(every, previous),
        })
    }

    /// [`ImportedPattern::complete_after`] once no order is known to keep the
    /// layers of `previous` ([`ImportedPattern::kept`]): the one that keeps
    /// the most of them listed first.
    pub fn complete_nearest(
        &self,
        previous: StateRef<'_>,
        limits: &CompletionLimits,
    ) -> Result<Completions, ImportRefusal> {
        Ok(self.nearest_first(self.complete(limits)?, previous))
    }

    fn nearest_first(&self, every: Completions, previous: StateRef<'_>) -> Completions {
        let Layers { as_one, alike } = kept_order(previous, &self.unordered);
        every.nearest_first(&[as_one, alike].concat())
    }

    /// Whether the pattern has orders beside those `listed`, some of its own.
    /// Yes, too, when `limits` end before that is known.
    pub fn has_others(&self, listed: &Completions, limits: &CompletionLimits) -> bool {
        let listed = listed.count().orders;
        // One component with more than are listed in all is enough to tell.
        let enough = usize::try_from(listed.saturating_add(1)).unwrap_or(usize::MAX);
        let limits = CompletionLimits {
            per_component: limits.per_component.min(enough),
            ..*limits
        };
        self.complete(&limits).map_or(true, |every| {
            let every = every.count();
            every.orders > listed || !every.exact
        })
    }

    /// A session over the imported letters, for checking choices one after
    /// another (the Layer order dialog). Each check's pairs are added to the
    /// letters, as [`ImportedPattern::complete_with`] adds them.
    pub fn session(&self, limits: &CompletionLimits) -> Result<CompletionSession, ImportRefusal> {
        self.unordered
            .session(&self.unordered.letter_seeds(), limits)
            .map_err(|r| self.refused_order(r))
    }

    /// The state with a chosen order, its unknown letters derived from it.
    pub fn state(&self, order: LayerOrder) -> Result<State, ImportRefusal> {
        self.unordered
            .state(order)
            .map_err(|refusal| not_flat_foldable(refusal, self.unordered.parts(), &self.placement))
    }

    /// Replay a stored `orderJson` against this pattern (plan D6): its
    /// witnesses and the letters must decide one order.
    pub fn replay(
        &self,
        stored: &WitnessOrder,
        limits: &CompletionLimits,
    ) -> Result<State, Broken> {
        self.unordered
            .replay(stored, &self.unordered.letter_seeds(), limits)
    }

    /// Seeds from Oriedita's relations, for "Start from Edit's folded
    /// figure" (plan D16): `start` is an interior point of Oriedita's
    /// starting face and each relation `[upper, lower]` interior points of
    /// two faces, in the input's coordinates and Oriedita's convention (upper
    /// is nearer a viewer of the starting face's front; layer order's
    /// `from_oriedita`).
    pub fn oriedita_seeds(
        &self,
        start: Point,
        relations: &[[Point; 2]],
    ) -> Result<Vec<FixedPair>, ImportRefusal> {
        let face = |p: Point| {
            self.unordered
                .face_at(self.placement.to_sheet(p))
                .ok_or(ImportRefusal::WitnessNotInFace { point: p })
        };
        let start_face = face(start)?;
        let mut mapped = Vec::with_capacity(relations.len());
        for &[upper, lower] in relations {
            let (upper_face, lower_face) = (face(upper)?, face(lower)?);
            if upper_face == lower_face {
                return Err(ImportRefusal::RelationOneFace {
                    points: [upper, lower],
                });
            }
            mapped.push(OrieditaRelation {
                upper_face,
                lower_face,
            });
        }
        self.oriedita_face_seeds(start_face, &mapped)
    }

    /// [`ImportedPattern::oriedita_seeds`] with the faces already found:
    /// `start` is the face Oriedita started its fold from and each relation
    /// names two faces of this pattern, in Oriedita's convention. What the
    /// Layer order dialog's Apply seeds an import with (row H10), its faces
    /// matched to this pattern's by `steer::ImportedFaces`.
    pub fn oriedita_face_seeds(
        &self,
        start: FaceId,
        relations: &[OrieditaRelation],
    ) -> Result<Vec<FixedPair>, ImportRefusal> {
        self.unordered
            .oriedita_seeds(start, relations)
            .map_err(|e| match e {
                LayerOrderError::ContradictoryOrder { pair } => {
                    self.refused_order(CompletionRefusal::FixedContradictory { pair })
                }
                other => ImportRefusal::Internal {
                    message: other.to_string(),
                },
            })
    }

    /// Edit's folded figure as a state: Oriedita's relations and the letters
    /// must decide every pair. When they leave a choice the refusal says how
    /// many orders there are; [`ImportedPattern::complete_with`] over the
    /// [`ImportedPattern::oriedita_seeds`] offers them.
    pub fn from_oriedita(
        &self,
        start: Point,
        relations: &[[Point; 2]],
        limits: &CompletionLimits,
    ) -> Result<State, ImportRefusal> {
        self.decided_by(&self.oriedita_seeds(start, relations)?, limits)
    }

    /// The state whose order the letters and `seeds` decide: every pair, so
    /// one order and no choice. When they leave one, the refusal says how
    /// many orders there are (`import_order_open`).
    pub fn decided_by(
        &self,
        seeds: &[FixedPair],
        limits: &CompletionLimits,
    ) -> Result<State, ImportRefusal> {
        let completions = self.complete_with(seeds, limits)?;
        if !completions.is_unique() {
            return Err(ImportRefusal::OrderOpen {
                orders: completions.count(),
            });
        }
        let order = completions
            .order(&vec![0; completions.components().len()])
            .ok_or_else(|| ImportRefusal::Internal {
                message: "a unique completion has no order".to_string(),
            })?;
        self.state(order)
    }

    fn refused_order(&self, refusal: CompletionRefusal) -> ImportRefusal {
        let points = refusal
            .faces()
            .iter()
            .filter_map(|&f| self.unordered.face_witness(f))
            .map(|p| self.placement.to_input(p))
            .collect();
        match refusal {
            CompletionRefusal::AmbiguousOverlap { .. } => {
                ImportRefusal::AmbiguousOverlap { points }
            }
            CompletionRefusal::BudgetExceeded { limit, nodes } => {
                ImportRefusal::BudgetExceeded { limit, nodes }
            }
            CompletionRefusal::InvalidProblem { message } => ImportRefusal::Internal { message },
            refusal => ImportRefusal::NoOrder { refusal, points },
        }
    }
}

/// The root: the face containing `p` ([`face_under`]). When `p` lies on a
/// crease (the centre of most square patterns is a vertex), of the faces
/// around it the first counter-clockwise from +x by the direction of its
/// centroid. The choice must not depend on numbering: the stored order is
/// in model-frame terms, and a root of the other orientation would see the
/// model from behind.
fn root_face(arrangement: &arrangement::Arrangement, p: Point) -> usize {
    let polygons: Vec<Vec<Point>> = arrangement
        .faces
        .iter()
        .map(|ring| ring.iter().map(|&v| arrangement.vertices[v]).collect())
        .collect();
    face_under(&polygons, p)
}

/// The face, by position among `polygons`, under the sheet point `p`: the
/// one face holding it by more than the tolerance; otherwise, of the faces
/// it lies on — on a crease, or a vertex — the one whose middle is first
/// counter-clockwise from east as seen from `p`.
pub(crate) fn face_under(polygons: &[Vec<Point>], p: Point) -> usize {
    let mut inside = (0..polygons.len()).filter(|&f| convex::contains_point(&polygons[f], p, TOL));
    if let (Some(f), None) = (inside.next(), inside.next()) {
        return f;
    }
    let bearing = |f: usize| {
        convex::centroid(&polygons[f]).map_or(f64::INFINITY, |c| {
            (c[1] - p[1])
                .atan2(c[0] - p[0])
                .rem_euclid(std::f64::consts::TAU)
        })
    };
    (0..polygons.len())
        .filter(|&f| convex::contains_point(&polygons[f], p, -TOL))
        .min_by(|&f, &g| bearing(f).total_cmp(&bearing(g)))
        .unwrap_or(0)
}

/// The gate's refusal of the imported parts as Import CP says it: the face
/// cap and the stacking cap under their own codes, anything else as not
/// folding flat, with the points it names in the input's coordinates.
fn not_flat_foldable(
    refusal: FoldRefusal,
    parts: &StateParts,
    placement: &Placement,
) -> ImportRefusal {
    match refusal {
        FoldRefusal::TooManyFaces { face_count, limit } => {
            return ImportRefusal::TooManyFaces { face_count, limit };
        }
        FoldRefusal::StackedTooDeep {
            deepest,
            triples,
            limit,
        } => {
            return ImportRefusal::StackedTooDeep {
                deepest,
                triples,
                limit,
            };
        }
        _ => {}
    }
    ImportRefusal::NotFlatFoldable {
        points: points_of(&refusal, parts)
            .into_iter()
            .map(|p| placement.to_input(p))
            .collect(),
        refusal,
    }
}

/// The sheet points a refusal names: its vertices and its faces' centroids.
fn points_of(refusal: &FoldRefusal, parts: &StateParts) -> Vec<Point> {
    let vertices = refusal
        .vertices()
        .into_iter()
        .filter_map(|v| parts.vertices.get(v.index()).copied());
    let faces = refusal.faces().into_iter().filter_map(|id| {
        let face = parts.faces.iter().find(|f| f.id == id)?;
        let ring: Vec<Point> = face
            .ring
            .iter()
            .filter_map(|v| parts.vertices.get(v.index()).copied())
            .collect();
        convex::centroid(&ring)
    });
    vertices.chain(faces).collect()
}
