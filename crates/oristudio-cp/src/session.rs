//! Handle-based CP engine session — the shared, UI-agnostic home for the
//! crease-pattern operations that the browser (`oristudio-cp-wasm`) and desktop
//! (Tauri native commands) bridges both expose.
//!
//! Both bridges own a [`CpSession`] (the browser one in a `thread_local`, the
//! desktop one in Tauri managed `Mutex` state) and are thin marshaling wrappers
//! over these methods. Keeping the operation bodies here means web and desktop
//! cannot diverge in behavior; see
//! `implementation-plans/desktop-native-cp-engine-migration.md`.
//!
//! Documents and folded figures are held in slot arenas keyed by opaque `u32`
//! handles (matching the historical wasm bridge). Methods take and return owned,
//! `serde`-friendly types so each bridge only has to (de)serialize at its edge.

use std::collections::HashSet;

use serde::{Deserialize, Serialize};

use crate::fold_graph::FoldGraphError;
use crate::folding::{
    AdditionalEstimationError, DisplayStyle, EstimationOrder, EstimationStep, FoldOutcome,
    FoldSetupError, FoldedFigureModel, FoldedFigureRenderOptions, FoldedFigureRenderSnapshot,
    FoldedFigureSnapshot, FoldedPaperScene, FoldedRenderInputs, FoldingEstimateError,
    FoldingEstimateSession, HeldFace, HierarchyRelation, HierarchySeedError, InitialHierarchyError,
    ReholdError, WorkerOverlapSearchError, face_ring_digest_from_segments, fold_another,
    folded_figure_paper_scene_from_session, folded_figure_render_snapshot_from_session,
    folded_figure_snapshot_with_inputs, folding_estimate_to_case, held_face_from_segments,
    rehold_from_segments,
};
use crate::folding3d::aux_lines::Folded3dAuxLines;
use crate::folding3d::given::{Fold3dGivenOrder, GivenOrderError};
use crate::folding3d::model::Folded3dRenderModel;
use crate::folding3d::order::Advance;
use crate::folding3d::session::{Fold3dSession, Fold3dSessionError};
use crate::folding3d::snapshot::Fold3dSnapshot;
use crate::folding3d::wire::Fold3dRefusalWire;
use crate::geometry::{Circle, LineColor, LineSegment, Point};
use crate::geometry_transport::{self, CompactGeometry};
use crate::line_selection::{SelectedLines, is_selection_operation};
use crate::model::TextElement;
use crate::share;
use crate::sheets::{CompactSheetIndex, sheet_index};
use crate::{
    CommandError, CreasePatternCommand, CreasePatternCommandPayload, CreasePatternDocument,
    CreasePatternModel, OperationCategory, OperationDescriptor, OperationId, OperationOrigin,
    OperationStatus, execute_command, io, operation_descriptors, operations, preview_command,
};

/// Canonical CP engine command surface — the single source of truth for parity
/// across the wasm bridge, the native Tauri commands, and the frontend clients.
/// Each name maps to a [`CpSession`] operation. A bridge that adds or drops a
/// command without updating this list fails its parity test.
pub const CP_ENGINE_COMMANDS: &[&str] = &[
    "operation_descriptors",
    "load_cp",
    "load_fold",
    "load_fold_file",
    "load_ori",
    "load_orh",
    "load_document",
    "restore_document",
    "document_snapshot",
    "document_geometry",
    "restore_from_compact",
    "document_summary",
    "sheet_index",
    "free_document",
    "execute_command",
    "preview_command",
    "execute_selection_command",
    "set_selected_lines",
    "insert_line_segments",
    "deselect_all",
    "import_add",
    "append_disjoint",
    "replace_line_segments",
    "export_cp",
    "export_fold",
    "export_fold_lines",
    "export_fold_file",
    "export_ori",
    "export_orh",
    "export_share",
    "load_share",
    "set_texts",
    "place_circles",
    "folded_figure_fold",
    "folded_figure_fold_selected",
    "folded_figure_snapshot",
    "folded_figure_render_snapshot",
    "folded_figure_paper_scene",
    "folded_figure_set_model",
    "folded_figure_duplicate",
    "folded_figure_fold_another",
    "folded_figure_fold_to_case",
    "folded_figure_source",
    "fold_source_of_selection",
    "starting_face_at",
    "fold_source_held_at",
    "folded_figure_fold_with_order",
    "folded_figure_digest",
    "folded_figure_fold_3d",
    "folded_figure_fold_3d_with_order",
    "folded_figure_3d_fold_another",
    "folded_figure_3d_duplicate",
    "folded_figure_3d_aux_lines",
    "free_folded_figure",
];

/// Error envelope shared by both bridges. Serializes to `{ code, message }`,
/// the shape the frontend's `WasmErrorEnvelope` already expects.
#[derive(Debug, Clone, Serialize)]
pub struct EngineError {
    pub code: &'static str,
    pub message: String,
}

impl EngineError {
    pub fn new(code: &'static str, message: impl Into<String>) -> Self {
        Self {
            code,
            message: message.into(),
        }
    }

    fn invalid_handle(message: &'static str) -> Self {
        Self::new("invalid_handle", message)
    }

    pub(crate) fn invalid_input(message: impl Into<String>) -> Self {
        Self::new("invalid_input", message)
    }
}

impl std::fmt::Display for EngineError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        write!(f, "{}: {}", self.code, self.message)
    }
}

impl std::error::Error for EngineError {}

impl From<CommandError> for EngineError {
    fn from(error: CommandError) -> Self {
        match error {
            // `InvalidInput` is the one arm whose message is written for the
            // person holding the mouse — it names the selection the tool wanted.
            // Its `Display` form prefixes that with the operation, which is right
            // for a log and noise on screen, and the frontend has no humanising
            // case for this code, so whatever goes in the envelope is what the
            // user reads. Send the bare message.
            CommandError::InvalidInput { message, .. } => Self::new("invalid_input", message),
            CommandError::UnsupportedOperation { operation } => Self::new(
                "unsupported_operation",
                CommandError::UnsupportedOperation { operation }.to_string(),
            ),
            CommandError::NotImplemented { operation } => Self::new(
                "not_implemented",
                CommandError::NotImplemented { operation }.to_string(),
            ),
            // The code *is* the message here, which is the point: the frontend
            // translates it, so what travels is a token rather than a sentence.
            // The `Display` form goes along as the fallback for a surface that
            // has no case for this code yet.
            CommandError::Refused { operation, code } => {
                Self::new(code, CommandError::Refused { operation, code }.to_string())
            }
        }
    }
}

/// A share link that fails to decode is ordinary user input (a truncated paste,
/// a link from a newer build), not an engine fault — so it carries a code the
/// frontend can branch on rather than a generic failure.
impl From<crate::share::ShareError> for EngineError {
    fn from(error: crate::share::ShareError) -> Self {
        let code = match error {
            crate::share::ShareError::UnknownVersion(_)
            | crate::share::ShareError::UnknownCriticalExtension(_) => "share_link_too_new",
            _ => "share_link_invalid",
        };
        Self::new(code, error.to_string())
    }
}

impl From<io::IoError> for EngineError {
    fn from(error: io::IoError) -> Self {
        // A file we decline to represent is not malformed input, and the two
        // want different copy: one is "this file is broken", the other is "this
        // file is fine and we cannot open it".
        //
        // Its own code, not the shared `unsupported_operation`. That code is
        // minted by three engines for three unrelated reasons and its message is
        // whatever `Debug` printed, so the frontend cannot write copy for it
        // without writing the wrong copy for the other two. See
        // `Fold3dRefusal`'s doc for the rule: a stable code, never a sentence.
        match error {
            io::IoError::FoldedForm { .. } => Self::new("fold_folded_form", error.to_string()),
            _ => Self::invalid_input(error.to_string()),
        }
    }
}

/// Colour Oriedita itself writes for the circles it keeps — see the packing
/// circles in its bundled `default-molecules/*.fold`, which are all `"3"`.
const CIRCLE_COLOR: LineColor = LineColor::Cyan3;

/// The transform a loader applied to a file's coordinates, recovered by
/// comparing where the geometry started against where it ended up.
///
/// Recovered rather than reproduced: the importers' normalizations live in
/// `io::fold` and friends, and a second copy of that arithmetic here would be
/// free to drift from the one that actually ran. Measuring the result cannot.
///
/// Uniform and keyed on height, because that is what `import_fold_document`
/// does — it maps the source bbox's min corner onto `(-200, -200)` and scales
/// by `400 / source_height`, leaving a non-square paper wider than 400. The
/// `.cp` and `.orh` readers move nothing, which falls out as the identity.
struct SourceToDocument {
    scale: f64,
    source_min: Point,
    document_min: Point,
}

impl SourceToDocument {
    fn resolve(model: &CreasePatternModel, source_bounds: &[f64]) -> Result<Self, EngineError> {
        let source_min = Point::new(source_bounds[0], source_bounds[1]);
        let source_height = source_bounds[3] - source_bounds[1];
        if source_height <= 0.0 || !source_height.is_finite() {
            return Err(EngineError::new(
                "invalid_circles",
                "source_bounds must have a positive, finite height",
            ));
        }

        let Some(bounds) = line_segment_bounds(model) else {
            // No lines means no evidence of what the loader did. Refusing beats
            // guessing the identity: a caller in this position has handed us a
            // document that is not the one its circles belong to.
            return Err(EngineError::new(
                "invalid_circles",
                "cannot place circles on a document with no line segments",
            ));
        };

        let document_height = bounds.1.y - bounds.0.y;
        if document_height <= 0.0 {
            // Every line on one horizontal: the scale would be zero and every
            // circle would collapse onto a point. Same reasoning as above — say
            // so rather than emit degenerate geometry.
            return Err(EngineError::new(
                "invalid_circles",
                "cannot place circles on a document whose lines have no height",
            ));
        }

        Ok(Self {
            scale: document_height / source_height,
            source_min,
            document_min: bounds.0,
        })
    }

    fn point(&self, x: f64, y: f64) -> Point {
        Point::new(
            self.document_min.x + (x - self.source_min.x) * self.scale,
            self.document_min.y + (y - self.source_min.y) * self.scale,
        )
    }

    fn length(&self, value: f64) -> f64 {
        value * self.scale
    }
}

/// `(min, max)` over every line-segment endpoint, or `None` when there are none.
fn line_segment_bounds(model: &CreasePatternModel) -> Option<(Point, Point)> {
    let mut points = model
        .line_segments
        .iter()
        .flat_map(|segment| [segment.a, segment.b]);
    let first = points.next()?;
    Some(points.fold((first, first), |(min, max), point| {
        (
            Point::new(min.x.min(point.x), min.y.min(point.y)),
            Point::new(max.x.max(point.x), max.y.max(point.y)),
        )
    }))
}

/// The engine code a cancelled fold reaches the frontend with.
///
/// `EngineError { code, message }` is serialised verbatim across both bridges,
/// so this string is the whole contract: the store's `isFoldCancellation`
/// matches on it to keep a cancel out of the error toast.
pub const FOLD_CANCELLED_CODE: &str = "fold_cancelled";

impl From<FoldingEstimateError> for EngineError {
    fn from(error: FoldingEstimateError) -> Self {
        // **Before** any classification by cause. A checkpoint deep in the search
        // unwinds through whichever domain enum its enclosing function returns,
        // so a cancel arrives *inside* one of the arms below — and the
        // `AdditionalEstimation(_)` arm is a wildcard mapping to
        // "fold_contradiction". Classifying first would tell a user who pressed
        // Stop that their crease pattern cannot be folded.
        if error.is_cancelled() {
            return Self::new(FOLD_CANCELLED_CODE, format!("{error:?}"));
        }
        // Stable per-cause code for the UI; Debug string carries the detail.
        fn setup_code(setup: &FoldSetupError) -> &'static str {
            match setup {
                FoldSetupError::FoldGraph(FoldGraphError::DisconnectedFaces { .. }) => {
                    "fold_disconnected"
                }
                FoldSetupError::InitialHierarchy(
                    InitialHierarchyError::SameParityAdjacentFaces { .. },
                ) => "fold_same_parity",
                // All three unreachable: `is_cancelled` returned above. Named
                // rather than wildcarded so a future arm cannot silently land
                // here — a wildcard is exactly how the bug above was possible.
                FoldSetupError::Cancelled
                | FoldSetupError::FoldGraph(FoldGraphError::Cancelled)
                | FoldSetupError::InitialHierarchy(InitialHierarchyError::Cancelled) => {
                    FOLD_CANCELLED_CODE
                }
            }
        }
        let code = match &error {
            FoldingEstimateError::Setup(setup) => setup_code(setup),
            FoldingEstimateError::WorkerOverlap(worker) => match worker {
                WorkerOverlapSearchError::Setup(setup) => setup_code(setup),
                WorkerOverlapSearchError::AdditionalEstimation(
                    AdditionalEstimationError::Setup(setup),
                ) => setup_code(setup),
                WorkerOverlapSearchError::AdditionalEstimation(
                    AdditionalEstimationError::Contradiction { .. },
                ) => "fold_contradiction",
                WorkerOverlapSearchError::SubFace(_)
                | WorkerOverlapSearchError::FinalAdditionalEstimationRequired { .. } => {
                    "fold_layer_search"
                }
                // A flat search has a budget only when it is seeded
                // (`SEEDED_FOLD_ITERATION_BUDGET`); the 3D enumerator reports
                // its own exhaustion as a verdict rather than through this
                // envelope. Named rather than folded into `fold_layer_search`,
                // so that giving up does not read as a failed search.
                WorkerOverlapSearchError::Exhausted { .. } => "fold_search_exhausted",
                // Seeds refused before any search: a statement about the order
                // the fold was handed, never about the creases, so never
                // `fold_contradiction`. Only a seeded fold produces it.
                WorkerOverlapSearchError::Seed(_) => "fold_seed_refused",
                // Both unreachable, as in `setup_code`: `is_cancelled`
                // returned above. Named for the same reason.
                WorkerOverlapSearchError::AdditionalEstimation(
                    AdditionalEstimationError::Cancelled,
                )
                | WorkerOverlapSearchError::Cancelled => FOLD_CANCELLED_CODE,
            },
            FoldingEstimateError::Cancelled => FOLD_CANCELLED_CODE,
        };
        Self::new(code, format!("{error:?}"))
    }
}

/// A flat folded-figure estimation session plus its display model.
#[derive(Clone)]
pub struct FlatFoldedFigure {
    pub session: FoldingEstimateSession,
    pub model: FoldedFigureModel,
    /// Derived from the session's segments once, after the fold; every
    /// snapshot and render of the figure borrows them. `None` when the fold
    /// traced no faces, and those calls answer as they always have for one.
    render_inputs: Option<FoldedRenderInputs>,
    /// The document's auxiliary (`Cyan3`) lines as they stood when the figure
    /// was folded. The fold takes only folding-colour creases, so the session
    /// never sees them; the paper scene folds them through the faces
    /// (`FoldedPaperScene::aux_lines`). What the scene folds when its caller
    /// names no document: one that does gets the document's aux lines as they
    /// stand now, since an aux line is drawn on the paper and not folded, and
    /// adding one should not need a refold to show.
    aux_segments: Vec<LineSegment>,
}

impl FlatFoldedFigure {
    /// The figure's current model and layer order over the cached wireframe.
    fn snapshot(&self) -> FoldedFigureSnapshot {
        folded_figure_snapshot_with_inputs(
            &self.session,
            self.model.clone(),
            self.render_inputs.as_ref(),
        )
    }
}

/// The expensive, stateful object behind a folded-figure handle.
///
/// One arena for both kinds, so [`CpSession::free_folded_figure`] and the
/// frontend's handle retention need no change and handle ids stay unique across
/// kinds — which is what makes a mix-up always *detectable* rather than
/// silently wrong. Every flat command applied to a spatial figure, and every
/// spatial command applied to a flat one, is a typed
/// `folded_figure_kind_mismatch` error and never a wrong answer.
#[derive(Clone)]
pub enum FoldedFigure {
    Flat(Box<FlatFoldedFigure>),
    Spatial(Box<Fold3dSession>),
}

impl FoldedFigure {
    fn kind(&self) -> &'static str {
        match self {
            Self::Flat(_) => "flat",
            Self::Spatial(_) => "spatial",
        }
    }
}

/// Static description of a CP operation (mirror of the wasm bridge's
/// `JsOperationDescriptor`).
#[derive(Debug, Clone, Serialize)]
pub struct OperationInfo {
    pub id: OperationId,
    pub upstream: &'static str,
    pub target: &'static str,
    pub category: OperationCategory,
    pub stage: u8,
    pub status: OperationStatus,
    pub origin: OperationOrigin,
}

impl From<&'static OperationDescriptor> for OperationInfo {
    fn from(descriptor: &'static OperationDescriptor) -> Self {
        Self {
            id: descriptor.id,
            upstream: descriptor.upstream,
            target: descriptor.target,
            category: descriptor.category,
            stage: descriptor.stage,
            status: descriptor.status,
            origin: descriptor.origin,
        }
    }
}

/// Counts + flags describing a document (mirror of the wasm `DocumentSummary`).
#[derive(Debug, Clone, Serialize)]
pub struct DocumentSummary {
    pub title: Option<String>,
    pub line_segments: usize,
    pub circles: usize,
    pub points: usize,
    pub aux_line_segments: usize,
    pub texts: usize,
    pub can_save_as_cp: bool,
    pub is_empty: bool,
}

/// What a selection command did: its result, and the selected lines before and
/// after it — everything a selection changes, so the caller needs no new copy
/// of the document to show it or to undo it.
#[derive(Debug, Clone, Serialize)]
pub struct SelectionCommandResult {
    pub result: crate::CommandResult,
    pub before: SelectedLines,
    pub after: SelectedLines,
}

/// A newly-allocated folded figure handle plus its initial snapshot.
#[derive(Debug, Clone, Serialize)]
pub struct FoldedFigureResult {
    pub handle: u32,
    pub snapshot: FoldedFigureSnapshot,
}

/// Result of a batch fold-to-case run.
#[derive(Debug, Clone, Serialize)]
pub struct FoldedFigureBatchResult {
    pub snapshot: FoldedFigureSnapshot,
    pub discovered_case_numbers: Vec<usize>,
}

/// What a flat fold is made from, as the Layer order dialog analyses it and as
/// [`CpSession::folded_figure_fold_with_order`] folds it again: the creases,
/// exactly as the fold took them, its starting face, the aux lines its paper
/// scene carries, and the [`FaceRingDigest`](crate::folding::FaceRingDigest)
/// of the faces they trace.
///
/// **Ori Studio native** (`implementation-plans/layer-order-dialog.md`, E2).
/// A host hands it on whole and never rebuilds it from the document: lines
/// reselected there can come back in another order, which renumbers the
/// faces an order names. The digest is what catches a source that drifted.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct FoldSource {
    pub segments: Vec<LineSegment>,
    pub starting_face_id: i32,
    pub aux_segments: Vec<LineSegment>,
    /// Sixteen hex digits ([`FaceRingDigest`](crate::folding::FaceRingDigest)'s
    /// `Display`).
    pub digest: String,
}

/// A [`FoldSource`] held still by another face
/// ([`CpSession::fold_source_held_at`], `implementation-plans/hold-still-face.md`,
/// build decision 1).
///
/// **Ori Studio native.** The digest hashes the starting face, so a host
/// cannot re-hold a source by changing its `starting_face_id`: the fold would
/// refuse it as drifted. It asks for this instead, and folds `source`.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct HeldSource {
    /// The same creases and aux lines, from the held face, with its digest.
    pub source: FoldSource,
    pub held: HeldFace,
    /// The held face lies on the other side of the paper from the face the
    /// source held before. Relations are written from the starting face's
    /// front, so folding the new source seeded with the order on screen swaps
    /// every pair when this is true (D6, build decision 7).
    pub other_side: bool,
}

/// What a fold with a given layer order produced: a new figure, or why there
/// is none.
///
/// A refusal is an `Ok` result, never an [`EngineError`], for the reasons
/// [`Fold3dFoldResult`] gives: it carries structured data, and it is an answer
/// the dialog shows rather than a failure to toast. The two arms make it
/// unrepresentable for a refusal to leave a handle behind.
#[derive(Debug, Clone, Serialize)]
#[serde(tag = "status", rename_all = "snake_case")]
pub enum FoldWithOrderResult {
    Folded {
        handle: u32,
        /// Boxed for size only; the wire shape is the same object.
        snapshot: Box<FoldedFigureSnapshot>,
    },
    Refused {
        refusal: FoldOrderRefusal,
    },
}

/// Why Oriedita cannot draw a given layer order on a source's creases.
///
/// Each is a statement about the order, never about the creases: hosts offer
/// an order only for a figure Oriedita solved unseeded (the plan's D3), so a
/// fold that fails with the order given fails because of it. Face indices are
/// the source's, 0-based, as [`HierarchyRelation`] names them.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(tag = "code", rename_all = "snake_case")]
pub enum FoldOrderRefusal {
    /// The source's creases trace other faces than the ones the order was
    /// made for, or number them differently: the order would name the wrong
    /// faces. Checked before any search.
    DigestMismatch { expected: String, actual: String },
    /// The order names a face the creases do not have.
    UnknownFace { face: usize, faces_total: usize },
    /// The order puts a face above itself.
    SameFace { face: usize },
    /// The order puts `upper_face` above `lower_face`, where the creases'
    /// letters (as the unseeded fold's table settles them) or an earlier
    /// relation of the order say the reverse. The pair named is the order's.
    AgainstLetters {
        upper_face: usize,
        lower_face: usize,
    },
    /// Oriedita's deductions from the creases and the order together reach a
    /// pair that has to lie both ways; these are the faces it names.
    InClosure {
        upper_face: usize,
        lower_face: usize,
    },
    /// With the order seeded, Oriedita's search finds no layer order.
    NotFound,
    /// The seeded search did not settle within
    /// [`SEEDED_FOLD_ITERATION_BUDGET`](crate::folding::SEEDED_FOLD_ITERATION_BUDGET).
    Budget { iterations: u64 },
}

impl From<HierarchySeedError> for FoldOrderRefusal {
    fn from(error: HierarchySeedError) -> Self {
        match error {
            HierarchySeedError::UnknownFace { face, faces_total } => {
                Self::UnknownFace { face, faces_total }
            }
            HierarchySeedError::SameFace { face } => Self::SameFace { face },
            HierarchySeedError::Contradiction {
                upper_face,
                lower_face,
            } => Self::AgainstLetters {
                upper_face,
                lower_face,
            },
        }
    }
}

/// Relations sent as one flat array of face pairs, `[upper, lower, upper,
/// lower, …]`, as both bridges carry them: a typed array in the browser, a
/// number array over Tauri. An odd length is malformed.
pub fn relations_from_flat_pairs(flat: &[u32]) -> Result<Vec<HierarchyRelation>, EngineError> {
    let (pairs, rest) = flat.as_chunks::<2>();
    if !rest.is_empty() {
        return Err(EngineError::invalid_input(
            "relations are pairs of faces, so their length is even",
        ));
    }
    Ok(pairs
        .iter()
        .map(|&[upper, lower]| HierarchyRelation {
            upper_face: upper as usize,
            lower_face: lower as usize,
        })
        .collect())
}

/// What a 3D fold produced — a figure, or the reason there is none.
///
/// A refusal is an `Ok` **result**, never an [`EngineError`]. It does not reach
/// the store's catch path, does not raise an error toast and does not destroy
/// the draft figure, mirroring how the flat path already treats a global
/// flat-foldability contradiction. It also carries structured data
/// (`point`, `residual_degrees`, `line`) that `EngineError`'s flat `code` +
/// `message` pair cannot.
///
/// The two arms make the impossible state unrepresentable rather than guarded:
/// a refusal never carries a handle, and a placement always does.
#[derive(Debug, Clone, Serialize)]
#[serde(tag = "status", rename_all = "snake_case")]
pub enum Fold3dFoldResult {
    Placed {
        handle: u32,
        /// Boxed for size only — `Box` is transparent to `serde`, so the wire
        /// shape is the same object either way.
        snapshot: Box<Fold3dSnapshot>,
        render: Box<Folded3dRenderModel>,
    },
    Refused {
        refusal: Fold3dRefusalWire,
    },
}

/// What one press of "another solution" did to a 3D figure.
#[derive(Debug, Clone, Serialize)]
pub struct Fold3dStepResult {
    pub snapshot: Box<Fold3dSnapshot>,
    pub render: Box<Folded3dRenderModel>,
    /// `false` when the odometer wrapped back to the first solution.
    ///
    /// Carried explicitly rather than inferred. The flat path derives its wrap
    /// from `find_another_overlap_valid` flipping while the discovered count is
    /// above one; a stream over several components should not have to
    /// re-derive that from the outside.
    pub advanced: bool,
}

/// Slot-arena session holding editable documents and folded figures.
#[derive(Default)]
pub struct CpSession {
    documents: Vec<Option<CreasePatternDocument>>,
    folded_figures: Vec<Option<FoldedFigure>>,
}

impl CpSession {
    pub fn new() -> Self {
        Self::default()
    }

    // --- handle arena internals -------------------------------------------------

    fn store_document(&mut self, document: CreasePatternDocument) -> u32 {
        Self::store(&mut self.documents, document)
    }

    fn store_folded(&mut self, folded: FoldedFigure) -> u32 {
        Self::store(&mut self.folded_figures, folded)
    }

    fn store<T>(slots: &mut Vec<Option<T>>, value: T) -> u32 {
        if let Some((index, slot)) = slots.iter_mut().enumerate().find(|(_, s)| s.is_none()) {
            *slot = Some(value);
            index as u32
        } else {
            slots.push(Some(value));
            (slots.len() - 1) as u32
        }
    }

    fn document(&self, handle: u32) -> Result<&CreasePatternDocument, EngineError> {
        self.documents
            .get(handle as usize)
            .and_then(Option::as_ref)
            .ok_or_else(|| EngineError::invalid_handle("invalid CreasePatternDocument handle"))
    }

    fn document_mut(&mut self, handle: u32) -> Result<&mut CreasePatternDocument, EngineError> {
        self.documents
            .get_mut(handle as usize)
            .and_then(Option::as_mut)
            .ok_or_else(|| EngineError::invalid_handle("invalid CreasePatternDocument handle"))
    }

    fn folded(&self, handle: u32) -> Result<&FoldedFigure, EngineError> {
        self.folded_figures
            .get(handle as usize)
            .and_then(Option::as_ref)
            .ok_or_else(|| EngineError::invalid_handle("invalid folded figure handle"))
    }

    fn folded_mut(&mut self, handle: u32) -> Result<&mut FoldedFigure, EngineError> {
        self.folded_figures
            .get_mut(handle as usize)
            .and_then(Option::as_mut)
            .ok_or_else(|| EngineError::invalid_handle("invalid folded figure handle"))
    }

    fn flat(&self, handle: u32) -> Result<&FlatFoldedFigure, EngineError> {
        match self.folded(handle)? {
            FoldedFigure::Flat(figure) => Ok(figure),
            other => Err(kind_mismatch(other, "flat")),
        }
    }

    fn flat_mut(&mut self, handle: u32) -> Result<&mut FlatFoldedFigure, EngineError> {
        match self.folded_mut(handle)? {
            FoldedFigure::Flat(figure) => Ok(figure),
            other => Err(kind_mismatch(other, "flat")),
        }
    }

    fn spatial(&self, handle: u32) -> Result<&Fold3dSession, EngineError> {
        match self.folded(handle)? {
            FoldedFigure::Spatial(figure) => Ok(figure),
            other => Err(kind_mismatch(other, "spatial")),
        }
    }

    fn spatial_mut(&mut self, handle: u32) -> Result<&mut Fold3dSession, EngineError> {
        match self.folded_mut(handle)? {
            FoldedFigure::Spatial(figure) => Ok(figure),
            other => Err(kind_mismatch(other, "spatial")),
        }
    }

    // --- operation catalog ------------------------------------------------------

    pub fn operation_descriptors(&self) -> Vec<OperationInfo> {
        operation_descriptors()
            .iter()
            .map(OperationInfo::from)
            .collect()
    }

    // --- document loading / construction (allocate handles) ---------------------

    pub fn load_cp(&mut self, text: &str, title: &str) -> Result<u32, EngineError> {
        let model = io::cp::import_cp_str(text)?;
        Ok(self.store_document(document_with(model, title)))
    }

    pub fn load_fold(&mut self, text: &str, title: &str) -> Result<u32, EngineError> {
        let model = io::fold::import_fold_json(text)?;
        Ok(self.store_document(document_with(model, title)))
    }

    pub fn load_fold_file(&mut self, text: &str) -> Result<u32, EngineError> {
        let document = io::fold::import_fold_file_document_json(text)?;
        Ok(self.store_document(document))
    }

    /// Encode a document as an unpadded base64url share payload for a URL
    /// fragment. See [`crate::share`] for what does and does not travel.
    pub fn export_share(&self, handle: u32) -> Result<String, EngineError> {
        let document = self.document(handle)?;
        let payload = share::encode_share(document, share::ShareOptions::default())?;
        Ok(share::b64::encode(&payload))
    }

    /// Decode a share payload into a **new** document handle. Opening a link
    /// never mutates an existing document.
    pub fn load_share(&mut self, text: &str) -> Result<u32, EngineError> {
        let bytes = share::b64::decode(text.trim())
            .ok_or_else(|| EngineError::invalid_input("share link is not valid base64url"))?;
        let decoded = share::decode_share(&bytes)?;
        Ok(self.store_document(decoded.document))
    }

    pub fn load_ori(
        &mut self,
        text: &str,
        accept_unknown_version: bool,
    ) -> Result<u32, EngineError> {
        let document = io::ori::import_ori_json_with_unknown_version(text, accept_unknown_version)?;
        Ok(self.store_document(document))
    }

    pub fn load_orh(&mut self, text: &str) -> Result<u32, EngineError> {
        let document = io::orh::import_orh_str(text)?;
        Ok(self.store_document(document))
    }

    pub fn load_document(&mut self, document: CreasePatternDocument) -> u32 {
        self.store_document(document)
    }

    // --- document lifecycle / read ----------------------------------------------

    pub fn restore_document(
        &mut self,
        handle: u32,
        document: CreasePatternDocument,
    ) -> Result<(), EngineError> {
        *self.document_mut(handle)? = document;
        Ok(())
    }

    /// A clone of the document behind `handle` (bridges serialize it). Not the
    /// hot path — the frontend uses [`Self::document_geometry`] for that.
    pub fn document_snapshot(&self, handle: u32) -> Result<CreasePatternDocument, EngineError> {
        Ok(self.document(handle)?.clone())
    }

    pub fn document_geometry(&self, handle: u32) -> Result<CompactGeometry, EngineError> {
        Ok(geometry_transport::encode(self.document(handle)?))
    }

    pub fn restore_from_compact(
        &mut self,
        handle: u32,
        compact: &CompactGeometry,
    ) -> Result<(), EngineError> {
        let document = geometry_transport::decode(compact).map_err(EngineError::invalid_input)?;
        *self.document_mut(handle)? = document;
        Ok(())
    }

    /// The document's sheets — the separate crease patterns its canvas holds —
    /// and which one each line is in. See [`crate::sheets`].
    pub fn sheet_index(&self, handle: u32) -> Result<CompactSheetIndex, EngineError> {
        let document = self.document(handle)?;
        Ok(CompactSheetIndex::from(&sheet_index(
            &document.crease_pattern,
        )))
    }

    pub fn document_summary(&self, handle: u32) -> Result<DocumentSummary, EngineError> {
        let document = self.document(handle)?;
        let model = &document.crease_pattern;
        Ok(DocumentSummary {
            title: document.title.clone(),
            line_segments: model.line_segments.len(),
            circles: model.circles.len(),
            points: model.points.len(),
            aux_line_segments: model.aux_line_segments.len(),
            texts: model.texts.len(),
            can_save_as_cp: model.can_save_as_cp(),
            is_empty: model.is_empty(),
        })
    }

    pub fn free_document(&mut self, handle: u32) -> Result<(), EngineError> {
        let slot = self
            .documents
            .get_mut(handle as usize)
            .ok_or_else(|| EngineError::invalid_handle("invalid CreasePatternDocument handle"))?;
        *slot = None;
        Ok(())
    }

    // --- editing commands -------------------------------------------------------

    pub fn execute_command(
        &mut self,
        handle: u32,
        operation: OperationId,
        payload: CreasePatternCommandPayload,
    ) -> Result<crate::CommandResult, EngineError> {
        let document = self.document_mut(handle)?;
        Ok(execute_command(
            document,
            CreasePatternCommand::new(operation).with_payload(payload),
        )?)
    }

    pub fn preview_command(
        &self,
        handle: u32,
        operation: OperationId,
        payload: CreasePatternCommandPayload,
    ) -> Result<crate::CommandPreview, EngineError> {
        let document = self.document(handle)?;
        Ok(preview_command(
            document,
            CreasePatternCommand::new(operation).with_payload(payload),
        )?)
    }

    /// Run one of the commands that only change which lines are selected
    /// ([`crate::line_selection::SELECTION_OPERATIONS`]) and answer with the
    /// selected lines before and after it. Any other operation is refused,
    /// unrun: its answer would leave out what it changed.
    pub fn execute_selection_command(
        &mut self,
        handle: u32,
        operation: OperationId,
        payload: CreasePatternCommandPayload,
    ) -> Result<SelectionCommandResult, EngineError> {
        if !is_selection_operation(operation) {
            return Err(EngineError::new(
                "not_a_selection_command",
                format!("{operation:?} changes more than the selection"),
            ));
        }
        let document = self.document_mut(handle)?;
        let before = SelectedLines::of(&document.crease_pattern);
        let result = execute_command(
            document,
            CreasePatternCommand::new(operation).with_payload(payload),
        )?;
        let after = SelectedLines::of(&document.crease_pattern);
        Ok(SelectionCommandResult {
            result,
            before,
            after,
        })
    }

    /// Make `lines` the document's selected lines exactly, and answer with the
    /// ones they replaced. Undo and redo of a selection, and a deselect.
    pub fn set_selected_lines(
        &mut self,
        handle: u32,
        lines: &SelectedLines,
    ) -> Result<SelectedLines, EngineError> {
        let document = self.document_mut(handle)?;
        lines
            .apply(&mut document.crease_pattern)
            .map_err(|error| EngineError::invalid_input(error.to_string()))
    }

    pub fn insert_line_segments(
        &mut self,
        handle: u32,
        segments: &[LineSegment],
    ) -> Result<u32, EngineError> {
        let document = self.document_mut(handle)?;
        let changed = operations::transform::insert_line_segments(
            &mut document.crease_pattern,
            segments,
            true,
        );
        Ok(changed as u32)
    }

    pub fn deselect_all(&mut self, handle: u32) -> Result<u32, EngineError> {
        let document = self.document_mut(handle)?;
        let changed = operations::selection::unselect_all(&mut document.crease_pattern);
        Ok(changed as u32)
    }

    pub fn import_add(&mut self, handle: u32, imported_handle: u32) -> Result<u32, EngineError> {
        let imported_pattern = self.document(imported_handle)?.crease_pattern.clone();
        let document = self.document_mut(handle)?;
        operations::arrangement::import_add(&mut document.crease_pattern, &imported_pattern);
        Ok(document.crease_pattern.line_segments.len() as u32)
    }

    /// Append pre-positioned independent sheets in one atomic mutation.
    pub fn append_disjoint(
        &mut self,
        handle: u32,
        parts: &[CompactGeometry],
        replace_starter: bool,
    ) -> Result<Vec<[usize; 2]>, EngineError> {
        crate::batch_append::append(self.document_mut(handle)?, parts, replace_starter)
    }

    pub fn replace_line_segments(
        &mut self,
        handle: u32,
        line_ids: &[usize],
        segments: &[LineSegment],
    ) -> Result<u32, EngineError> {
        let document = self.document_mut(handle)?;
        let indices = resolved_line_indices(&document.crease_pattern, line_ids)?;
        let changed = operations::transform::replace_line_segments(
            &mut document.crease_pattern,
            &indices,
            segments,
        );
        Ok(changed as u32)
    }

    // --- export -----------------------------------------------------------------

    pub fn export_cp(&self, handle: u32) -> Result<String, EngineError> {
        Ok(io::cp::export_cp_string(
            &self.document(handle)?.crease_pattern,
        ))
    }

    pub fn export_fold(&self, handle: u32) -> Result<String, EngineError> {
        let document = self.document(handle)?;
        Ok(io::fold::export_fold_json(
            &document.crease_pattern,
            document.title.clone(),
        )?)
    }

    /// Some of a document's lines — one sheet's — as compact FOLD JSON, with
    /// faces only when those lines meet nowhere but at their ends. See
    /// [`io::fold::export_lines_fold_document`].
    pub fn export_fold_lines(
        &self,
        handle: u32,
        line_ids: &[usize],
    ) -> Result<String, EngineError> {
        let document = self.document(handle)?;
        let indices = resolved_line_indices(&document.crease_pattern, line_ids)?;
        Ok(io::fold::export_lines_fold_json(
            &document.crease_pattern,
            &indices,
            document.title.clone(),
        )?)
    }

    /// Export a document as a full FOLD file, with one `foldedForm` frame per
    /// 3D folded figure named in `folded_handles`.
    ///
    /// The frames are appended **after** the document merge rather than written
    /// inside it: `merge_fold_file_document` assigns `file_frames` from the
    /// imported original, so anything written earlier would be dropped on every
    /// file that came from a `.fold`.
    ///
    /// A flat handle here is a `folded_figure_kind_mismatch` rather than a
    /// silent skip — a flat figure has a folded form too, but it is the shipped
    /// wireframe rather than this one, and quietly omitting it would look like
    /// an export that lost data.
    pub fn export_fold_file(
        &self,
        handle: u32,
        folded_handles: &[u32],
    ) -> Result<String, EngineError> {
        let mut fold = io::fold::export_fold_file_document(self.document(handle)?)?;
        let mut frames = Vec::with_capacity(folded_handles.len());
        for (index, &folded) in folded_handles.iter().enumerate() {
            let session = self.spatial(folded)?;
            let title = if folded_handles.len() == 1 {
                "Folded form".to_string()
            } else {
                format!("Folded form {}", index + 1)
            };
            frames.push(
                session.folded_form_frame(Some(title)).map_err(|error| {
                    EngineError::new("folded_form_too_large", error.to_string())
                })?,
            );
        }
        io::fold::append_folded_form_frames(&mut fold, frames);
        Ok(io::fold::export_fold_file_json(&fold)?)
    }

    pub fn export_ori(&self, handle: u32) -> Result<String, EngineError> {
        Ok(io::ori::export_ori_json(self.document(handle)?)?)
    }

    pub fn export_orh(&self, handle: u32) -> Result<String, EngineError> {
        Ok(io::orh::export_orh_string(self.document(handle)?))
    }

    /// Replace the document's text elements wholesale.
    ///
    /// Rich text lives in a web-side annotation layer; the kernel `texts` vec is
    /// only the Oriedita interchange representation. The frontend flattens each
    /// rich text box to a plain `{x, y, text}` and pushes them here right before
    /// an `.ori` / `.fold` export (clearing them afterwards), and clears them (an
    /// empty call) after inflating a loaded file's texts into web-side
    /// annotations. `coords` is a flat `[x0, y0, x1, y1, ...]` paired with
    /// `texts` by index.
    pub fn set_texts(
        &mut self,
        handle: u32,
        coords: &[f64],
        texts: Vec<String>,
    ) -> Result<(), EngineError> {
        if coords.len() != texts.len() * 2 {
            return Err(EngineError::new(
                "invalid_texts",
                "coords length must be twice the number of texts",
            ));
        }
        let document = self.document_mut(handle)?;
        document.crease_pattern.texts = texts
            .into_iter()
            .enumerate()
            .map(|(i, text)| TextElement::new(coords[i * 2], coords[i * 2 + 1], text))
            .collect();
        Ok(())
    }

    /// Add circles to a document, given in the coordinate space of the file it
    /// was loaded from.
    ///
    /// This exists because a loader may move the geometry: `import_fold_document`
    /// normalizes a FOLD's line segments onto the ±200 box, while the `.cp` and
    /// `.orh` readers use their file's coordinates verbatim. A caller holding
    /// circles that belong *with* those lines — "Send to Edit (include circles)"
    /// handing over a design's packing — cannot know which happened, and should
    /// not have to. It states the bounds its own coordinates were in, and the
    /// same transform the lines underwent is recovered here by comparing those
    /// bounds against where the lines actually landed.
    ///
    /// Circles cannot ride in the file instead. Oriedita's FOLD importer reads
    /// circles and *then* moves only the line segments (`FoldImporter.toSave`
    /// calls `FoldLineSet.move`, which touches `lineSegments` alone), so a FOLD's
    /// circles are left wherever the file put them; our importer ports that quirk
    /// faithfully. `.cp` has no circle channel at all.
    ///
    /// Appends rather than replaces, so a document that already carries circles
    /// keeps them — unlike [`Self::set_texts`], whose whole job is to be the
    /// document's text layer.
    pub fn place_circles(
        &mut self,
        handle: u32,
        source_bounds: &[f64],
        coords: &[f64],
        radii: &[f64],
    ) -> Result<(), EngineError> {
        if source_bounds.len() != 4 {
            return Err(EngineError::new(
                "invalid_circles",
                "source_bounds must be [min_x, min_y, max_x, max_y]",
            ));
        }
        if coords.len() != radii.len() * 2 {
            return Err(EngineError::new(
                "invalid_circles",
                "coords length must be twice the number of radii",
            ));
        }
        if radii.is_empty() {
            return Ok(());
        }

        let document = self.document_mut(handle)?;
        let transform = SourceToDocument::resolve(&document.crease_pattern, source_bounds)?;
        for (index, radius) in radii.iter().enumerate() {
            let center = transform.point(coords[index * 2], coords[index * 2 + 1]);
            document.crease_pattern.add_circle(Circle::from_center(
                center,
                transform.length(*radius),
                CIRCLE_COLOR,
            ));
        }
        Ok(())
    }

    // --- folding ----------------------------------------------------------------

    pub fn folded_figure_fold(
        &mut self,
        document_handle: u32,
        starting_face_id: i32,
        order: EstimationOrder,
        model: FoldedFigureModel,
    ) -> Result<FoldedFigureResult, EngineError> {
        let segments = self
            .document(document_handle)?
            .crease_pattern
            .line_segments
            .clone();
        let aux_segments = aux_segments(&segments);
        self.fold_segments(&segments, aux_segments, starting_face_id, order, model)
    }

    pub fn folded_figure_fold_selected(
        &mut self,
        document_handle: u32,
        selected_line_ids: &[usize],
        starting_face_id: i32,
        order: EstimationOrder,
        model: FoldedFigureModel,
    ) -> Result<FoldedFigureResult, EngineError> {
        let all_segments = &self.document(document_handle)?.crease_pattern.line_segments;
        let segments = flat_fold_slice(all_segments, selected_line_ids);
        // Every aux line of the document, not only the selection's: the paper
        // scene clips them to the faces the fold traced, so one outside the
        // folded region contributes nothing, and a selection is by foldable
        // crease and never names an aux line anyway.
        let aux_segments = aux_segments(all_segments);
        self.fold_segments(&segments, aux_segments, starting_face_id, order, model)
    }

    fn fold_segments(
        &mut self,
        segments: &[LineSegment],
        aux_segments: Vec<LineSegment>,
        starting_face_id: i32,
        order: EstimationOrder,
        model: FoldedFigureModel,
    ) -> Result<FoldedFigureResult, EngineError> {
        // The routing mirror, on the **post-fallback** slice.
        //
        // Both flat entry points funnel through here, and
        // `folded_figure_fold_selected` silently widens an empty resolved
        // selection to the whole document above. Guarding the pre-fallback set
        // would let a non-empty id list that resolves to nothing — a snapshot
        // that has drifted from the kernel document — fold an entire mixed
        // document flat and draw a plausible picture with no error, which is
        // exactly the case this guard exists for.
        refuse_non_classic(segments)?;
        let mut session = FoldingEstimateSession::new(segments, starting_face_id);
        if let Err(error) = session.folding_estimated(order) {
            return Err(flat_fold_error(error, segments));
        }
        // A fold that produced nothing is a failure, and only this boundary can
        // say so. The step ladder inside `folding_estimated` is Oriedita's, and
        // each rung is conditional on the one below producing something — so
        // when `calculate_faces`'s Euler gate clears the arrangement, estimation
        // stops at `Step1` and returns `Ok`. That is right for the ported
        // routine, which is incremental by design, and wrong for a caller whose
        // whole request was "give me a folded figure": it got a figure with
        // nothing in it and no error to show for it.
        //
        // The 3D gate already refuses the same geometry, as
        // `Fold3dRefusal::FacesUnresolved`, and this code shares its sentence.
        if order.is_at_least(EstimationOrder::Order2)
            && session.estimate().estimation_step == EstimationStep::Step1
        {
            return Err(faces_unresolved());
        }
        // Derived here, once, rather than on the first render: the fold has
        // just paid seconds for the same graph, and a figure whose first
        // colour change stalls is the case the cache exists for.
        let render_inputs = FoldedRenderInputs::for_session(&session)?;
        let figure = FlatFoldedFigure {
            session,
            model,
            render_inputs,
            aux_segments,
        };
        let snapshot = figure.snapshot();
        let handle = self.store_folded(FoldedFigure::Flat(Box::new(figure)));
        Ok(FoldedFigureResult { handle, snapshot })
    }

    pub fn folded_figure_snapshot(&self, handle: u32) -> Result<FoldedFigureSnapshot, EngineError> {
        Ok(self.flat(handle)?.snapshot())
    }

    pub fn folded_figure_render_snapshot(
        &self,
        handle: u32,
        display_style: Option<DisplayStyle>,
        options: FoldedFigureRenderOptions,
    ) -> Result<Option<FoldedFigureRenderSnapshot>, EngineError> {
        let folded = self.flat(handle)?;
        let Some(inputs) = folded.render_inputs.as_ref() else {
            return Ok(None);
        };
        let display_style = display_style.unwrap_or(folded.session.estimate().display_style);
        Ok(folded_figure_render_snapshot_from_session(
            &folded.session,
            inputs,
            display_style,
            folded.model.clone(),
            options,
        )?)
    }

    /// The figure's [`FoldedPaperScene`] for its current model: the same
    /// inputs and ordering `folded_figure_render_snapshot` draws `Paper5`
    /// from, so the two agree face for face. `None` when the fold traced no
    /// faces, has no subfaces, or has no solved layer ordering — the cases in
    /// which the `Paper5` drawer would emit nothing — whatever the figure's
    /// display style. Unlike the render snapshot, which draws `Wire2` and
    /// `Transparent3` without an ordering and searches one for a `Paper5`
    /// request, this never searches: a fold that concluded with no solutions
    /// or a contradiction answers `None` at once.
    ///
    /// The scene's `aux_lines` are `document_handle`'s `Cyan3` lines as they
    /// stand now, folded face by face through the faces the fold traced — an
    /// aux line drawn after the fold shows without one — or, with no document,
    /// the ones the document held when the figure was folded. The creases are
    /// the fold's either way.
    pub fn folded_figure_paper_scene(
        &self,
        handle: u32,
        document_handle: Option<u32>,
    ) -> Result<Option<FoldedPaperScene>, EngineError> {
        let folded = self.flat(handle)?;
        let Some(inputs) = folded.render_inputs.as_ref() else {
            return Ok(None);
        };
        let live;
        let aux = match document_handle {
            Some(document) => {
                live = aux_segments(&self.document(document)?.crease_pattern.line_segments);
                &live
            }
            None => &folded.aux_segments,
        };
        Ok(folded_figure_paper_scene_from_session(
            &folded.session,
            inputs,
            aux,
            &folded.model,
        )?)
    }

    pub fn folded_figure_set_model(
        &mut self,
        handle: u32,
        model: FoldedFigureModel,
    ) -> Result<FoldedFigureSnapshot, EngineError> {
        let folded = self.flat_mut(handle)?;
        folded.model = model;
        Ok(folded.snapshot())
    }

    pub fn folded_figure_duplicate(
        &mut self,
        handle: u32,
    ) -> Result<FoldedFigureResult, EngineError> {
        let duplicate = self.flat(handle)?.clone();
        let snapshot = duplicate.snapshot();
        let handle = self.store_folded(FoldedFigure::Flat(Box::new(duplicate)));
        Ok(FoldedFigureResult { handle, snapshot })
    }

    pub fn folded_figure_fold_another(
        &mut self,
        handle: u32,
    ) -> Result<FoldedFigureSnapshot, EngineError> {
        let folded = self.flat_mut(handle)?;
        fold_another(&mut folded.session)?;
        Ok(folded.snapshot())
    }

    pub fn folded_figure_fold_to_case(
        &mut self,
        handle: u32,
        objective: usize,
        initial_order: EstimationOrder,
    ) -> Result<FoldedFigureBatchResult, EngineError> {
        let folded = self.flat_mut(handle)?;
        let batch = folding_estimate_to_case(&mut folded.session, objective, initial_order)?;
        let snapshot = folded.snapshot();
        Ok(FoldedFigureBatchResult {
            snapshot,
            discovered_case_numbers: batch.discovered_case_numbers,
        })
    }

    // --- layer order ------------------------------------------------------------
    //
    // **Ori Studio native**: the entry points the Layer order dialog's hosts
    // use (`implementation-plans/layer-order-dialog.md`, E2). A host reads a
    // figure's source, the dialog analyses it in another kernel, and the host
    // folds the chosen order back into a new handle. None of them changes an
    // existing figure.

    /// What the flat figure `handle` was folded from. The aux lines are
    /// `document_handle`'s as they stand now, or, with no document, the ones it
    /// held when the figure was folded: the same rule as
    /// [`Self::folded_figure_paper_scene`], so a source folded again draws the
    /// aux lines the figure's own scene draws.
    pub fn folded_figure_source(
        &self,
        handle: u32,
        document_handle: Option<u32>,
    ) -> Result<FoldSource, EngineError> {
        let folded = self.flat(handle)?;
        let inputs = folded.render_inputs.as_ref().ok_or_else(faces_unresolved)?;
        let aux_segments = match document_handle {
            Some(document) => aux_segments(&self.document(document)?.crease_pattern.line_segments),
            None => folded.aux_segments.clone(),
        };
        Ok(FoldSource {
            segments: folded.session.segments().to_vec(),
            starting_face_id: folded.session.starting_face_id(),
            aux_segments,
            digest: inputs.face_ring_digest().to_string(),
        })
    }

    /// What [`Self::folded_figure_fold_selected`] would fold, before any figure
    /// exists: the selection's folding creases (the whole document when it
    /// resolves to none, as the fold widens it), the document's aux lines and
    /// the digest of the faces they trace. Builds the fold graph and no more;
    /// it does not fold.
    pub fn fold_source_of_selection(
        &self,
        document_handle: u32,
        selected_line_ids: &[usize],
        starting_face_id: i32,
    ) -> Result<FoldSource, EngineError> {
        let all_segments = &self.document(document_handle)?.crease_pattern.line_segments;
        let segments = flat_fold_slice(all_segments, selected_line_ids);
        refuse_non_classic(&segments)?;
        let digest = face_ring_digest_from_segments(&segments, starting_face_id)
            .ok_or_else(faces_unresolved)?;
        Ok(FoldSource {
            aux_segments: aux_segments(all_segments),
            segments,
            starting_face_id,
            digest: digest.to_string(),
        })
    }

    /// Which face folding these lines holds still
    /// (`implementation-plans/hold-still-face.md`, build decisions 1 and 2):
    /// the face under `spot`, in crease-pattern coordinates, or under the
    /// middle of the paper being folded when there is no spot or it is not on
    /// that paper. The lines are read as [`Self::folded_figure_fold_selected`]
    /// reads them, so its `starting_face_id` names the face this found; a 3D
    /// fold of the same non-empty selection reads the same creases. Builds
    /// the fold graph and no more. `Ok(None)` when the lines trace no faces
    /// (the fold that follows says why).
    pub fn starting_face_at(
        &self,
        document_handle: u32,
        selected_line_ids: &[usize],
        spot: Option<Point>,
    ) -> Result<Option<HeldFace>, EngineError> {
        let all_segments = &self.document(document_handle)?.crease_pattern.line_segments;
        let segments = flat_fold_slice(all_segments, selected_line_ids);
        Ok(held_face_from_segments(&segments, spot))
    }

    /// `source` held still by the face under `spot` instead of its own
    /// starting face, as [`Self::starting_face_at`] finds it on the source's
    /// creases: the same creases and aux lines from that face, with their
    /// digest, and whether the face lies on the other side of the paper from
    /// the old one. A source whose creases do not trace the faces its digest
    /// names is refused, as `fold_source_digest_mismatch`, rather than
    /// re-based onto a numbering it was not made for. `Ok(None)` when the
    /// creases trace no faces.
    pub fn fold_source_held_at(
        &self,
        source: &FoldSource,
        spot: Option<Point>,
    ) -> Result<Option<HeldSource>, EngineError> {
        let rehold = rehold_from_segments(
            &source.segments,
            source.starting_face_id,
            &source.digest,
            spot,
        )
        .map_err(|error| match error {
            ReholdError::DigestMismatch { expected, actual } => EngineError::new(
                "fold_source_digest_mismatch",
                format!(
                    "the source's digest is {expected}, but its creases from its starting \
                     face trace {actual}"
                ),
            ),
            ReholdError::FoldGraph(error) => EngineError::from(FoldingEstimateError::from(error)),
        })?;
        Ok(rehold.map(|rehold| HeldSource {
            source: FoldSource {
                segments: source.segments.clone(),
                starting_face_id: rehold.held.starting_face_id,
                aux_segments: source.aux_segments.clone(),
                digest: rehold.digest.to_string(),
            },
            held: rehold.held,
            other_side: rehold.other_side,
        }))
    }

    /// Fold `source` with `relations` given, into a **new** figure handle.
    ///
    /// Each relation puts its `upper_face` above its `lower_face`, in
    /// Oriedita's frame (nearer a viewer of the starting face's front), and
    /// joins the creases' letters before Oriedita's own deductions and search
    /// run ([`FoldingEstimateSession::with_seeds`]). Given the full relations
    /// of an order, the figure shows that order: its snapshot says
    /// `shown_order: "given"`, and its restart, "Another solution" and
    /// render fallback stay on the order.
    ///
    /// It folds exactly `source.segments`, after checking that they trace the
    /// faces `source.digest` names. When the order cannot be drawn on them the
    /// answer is a [`FoldOrderRefusal`], and the call leaves no handle and
    /// changes nothing. A fold this kernel would refuse with no order at all,
    /// or a Stop, is an [`EngineError`], as for [`Self::folded_figure_fold`].
    ///
    /// Every host's display of a chosen order goes through here (Apply,
    /// refold, reopen, the Diagram's capture, Pose), never an in-place change
    /// of a figure: a new handle is what keeps undo honest.
    pub fn folded_figure_fold_with_order(
        &mut self,
        source: &FoldSource,
        relations: &[HierarchyRelation],
        model: FoldedFigureModel,
    ) -> Result<FoldWithOrderResult, EngineError> {
        let segments = &source.segments;
        refuse_non_classic(segments)?;
        // The fold builds these again from the same segments; built first,
        // they check the digest before any search, and the figure keeps them.
        let inputs = FoldedRenderInputs::from_segments(segments, source.starting_face_id)
            .map_err(|error| flat_fold_error(error, segments))?
            .ok_or_else(faces_unresolved)?;
        let actual = inputs.face_ring_digest().to_string();
        if actual != source.digest {
            return Ok(FoldWithOrderResult::Refused {
                refusal: FoldOrderRefusal::DigestMismatch {
                    expected: source.digest.clone(),
                    actual,
                },
            });
        }
        let mut session = FoldingEstimateSession::with_seeds(
            segments,
            source.starting_face_id,
            relations.to_vec(),
        );
        let refusal = match session.folding_estimated(EstimationOrder::Order5) {
            Ok(estimate) => match estimate.outcome {
                FoldOutcome::Solved => None,
                FoldOutcome::Contradiction => Some(match estimate.contradiction {
                    Some(contradiction) => FoldOrderRefusal::InClosure {
                        upper_face: contradiction.upper_face,
                        lower_face: contradiction.lower_face,
                    },
                    None => FoldOrderRefusal::NotFound,
                }),
                FoldOutcome::NoSolutions | FoldOutcome::NotAttempted => {
                    Some(FoldOrderRefusal::NotFound)
                }
            },
            Err(FoldingEstimateError::WorkerOverlap(WorkerOverlapSearchError::Seed(seed))) => {
                Some(seed.into())
            }
            Err(FoldingEstimateError::WorkerOverlap(WorkerOverlapSearchError::Exhausted {
                iterations,
            })) => Some(FoldOrderRefusal::Budget { iterations }),
            Err(error) => return Err(flat_fold_error(error, segments)),
        };
        if let Some(refusal) = refusal {
            return Ok(FoldWithOrderResult::Refused { refusal });
        }
        let figure = FlatFoldedFigure {
            session,
            model,
            render_inputs: Some(inputs),
            aux_segments: source.aux_segments.clone(),
        };
        let snapshot = Box::new(figure.snapshot());
        let handle = self.store_folded(FoldedFigure::Flat(Box::new(figure)));
        Ok(FoldWithOrderResult::Folded { handle, snapshot })
    }

    /// The [`FaceRingDigest`](crate::folding::FaceRingDigest) of the flat
    /// figure `handle`'s faces: what its source carries, read without the
    /// creases, so a host can ask whether a figure is still the one a saved
    /// order was made for.
    pub fn folded_figure_digest(&self, handle: u32) -> Result<String, EngineError> {
        let folded = self.flat(handle)?;
        let inputs = folded.render_inputs.as_ref().ok_or_else(faces_unresolved)?;
        Ok(inputs.face_ring_digest().to_string())
    }

    // --- folding in 3D ----------------------------------------------------------

    /// Place, measure and order the selected creases in 3D.
    ///
    /// Deliberately unlike [`Self::folded_figure_fold_selected`] in one way: an
    /// empty resolved selection is an error rather than a silent widening to the
    /// whole document. The 3D path's blast radius is a whole-document fold that
    /// may refuse for reasons the user cannot connect to what they selected, and
    /// "the caller asked for nothing, so fold everything" turns a caller bug
    /// into a silent scope change.
    pub fn folded_figure_fold_3d(
        &mut self,
        document_handle: u32,
        selected_line_ids: &[usize],
        starting_face_id: i32,
        model: FoldedFigureModel,
    ) -> Result<Fold3dFoldResult, EngineError> {
        let all_segments = &self.document(document_handle)?.crease_pattern.line_segments;
        let segments = selected_folding_segments(all_segments, selected_line_ids);
        if segments.is_empty() {
            return Err(EngineError::invalid_input(
                "at least one foldable line id is required",
            ));
        }
        // The mirror of `fold_segments`' guard. Between the two, a routing
        // mistake at any of the frontend's fold doors is a loud error rather
        // than a picture computed by the wrong folder.
        if !crate::model::has_non_classic_segments(&segments) {
            return Err(EngineError::new(
                "fold_is_flat",
                "every crease being folded is a full fold; use folded_figure_fold_selected",
            ));
        }
        match Fold3dSession::new(&segments, starting_face_id, model) {
            Ok(session) => Ok(self.place_3d(session)),
            Err(Fold3dSessionError::Refused(refusal)) => Ok(Fold3dFoldResult::Refused {
                refusal: refusal.into(),
            }),
            // Before the generic arm: this site builds its `EngineError` by hand
            // and so never reaches `From<FoldingEstimateError>`, where the
            // cancellation short-circuit lives. Without this the frontend's
            // `isFoldCancellation` would miss a cancelled 3D fold and show it as
            // a failure.
            Err(error) if error.is_cancelled() => {
                Err(EngineError::new(FOLD_CANCELLED_CODE, error.to_string()))
            }
            Err(error) => Err(EngineError::new("fold_3d_failed", error.to_string())),
        }
    }

    /// [`Self::folded_figure_fold_3d`] with the layer order the creases came
    /// with, drawn rather than searched for
    /// ([`Fold3dSession::with_given_order`]): the Fold workspace's Send to
    /// Edit of a 3D state, and such a figure folded again when it is reopened.
    /// Its own entry point, so Edit's own 3D fold and its search never see a
    /// given order. An order that does not fit the creases is thrown as
    /// `fold_3d_given_order`, and one too large for the figure to keep
    /// ([`crate::folding3d::GIVEN_ORDER_MAX_BYTES`]) as
    /// `fold_3d_given_order_too_large`; a refusal is a result, as for the
    /// search.
    pub fn folded_figure_fold_3d_with_order(
        &mut self,
        document_handle: u32,
        selected_line_ids: &[usize],
        starting_face_id: i32,
        order: Fold3dGivenOrder,
        model: FoldedFigureModel,
    ) -> Result<Fold3dFoldResult, EngineError> {
        let all_segments = &self.document(document_handle)?.crease_pattern.line_segments;
        let segments = selected_folding_segments(all_segments, selected_line_ids);
        if segments.is_empty() {
            return Err(EngineError::invalid_input(
                "at least one foldable line id is required",
            ));
        }
        if !crate::model::has_non_classic_segments(&segments) {
            return Err(EngineError::new(
                "fold_is_flat",
                "every crease being folded is a full fold; use folded_figure_fold_selected",
            ));
        }
        match Fold3dSession::with_given_order(&segments, starting_face_id, model, order) {
            Ok(session) => Ok(self.place_3d(session)),
            Err(Fold3dSessionError::Refused(refusal)) => Ok(Fold3dFoldResult::Refused {
                refusal: refusal.into(),
            }),
            Err(error) if error.is_cancelled() => {
                Err(EngineError::new(FOLD_CANCELLED_CODE, error.to_string()))
            }
            Err(error @ Fold3dSessionError::Given(GivenOrderError::TooLarge { .. })) => Err(
                EngineError::new("fold_3d_given_order_too_large", error.to_string()),
            ),
            Err(error @ Fold3dSessionError::Given(_)) => {
                Err(EngineError::new("fold_3d_given_order", error.to_string()))
            }
            Err(error) => Err(EngineError::new("fold_3d_failed", error.to_string())),
        }
    }

    /// `document_handle`'s auxiliary (`Cyan3`) lines as they stand now, carried
    /// onto the 3D figure `handle`: one piece per face each crosses, placed by
    /// that face's transform (`crate::folding3d::aux_lines`). The fold never
    /// sees an aux line, so this is asked again whenever they change, and an
    /// aux line drawn after the fold shows without a refold — as the flat
    /// figure's paper scene does.
    pub fn folded_figure_3d_aux_lines(
        &self,
        handle: u32,
        document_handle: u32,
    ) -> Result<Folded3dAuxLines, EngineError> {
        let segments = &self.document(document_handle)?.crease_pattern.line_segments;
        Ok(self.spatial(handle)?.aux_lines(&aux_segments(segments)))
    }

    /// Step a 3D figure to its next layer order, wrapping when exhausted.
    pub fn folded_figure_3d_fold_another(
        &mut self,
        handle: u32,
    ) -> Result<Fold3dStepResult, EngineError> {
        let session = self.spatial_mut(handle)?;
        let advance = session.advance().map_err(|error| {
            // Same reason as `folded_figure_fold_3d`: hand-built, so the
            // cancellation short-circuit has to be repeated here.
            let code = if error.is_cancelled() {
                FOLD_CANCELLED_CODE
            } else {
                "fold_3d_failed"
            };
            EngineError::new(code, error.to_string())
        })?;
        Ok(Fold3dStepResult {
            snapshot: Box::new(session.snapshot()),
            render: Box::new(session.render_model().clone()),
            advanced: advance == Advance::Next,
        })
    }

    /// Copy a 3D figure, including where it sits in its solution stream.
    ///
    /// The duplicate shows the **same** solution the original was showing and
    /// cycles independently from there — the property a shared handle would
    /// break.
    pub fn folded_figure_3d_duplicate(
        &mut self,
        handle: u32,
    ) -> Result<Fold3dFoldResult, EngineError> {
        let duplicate = self.spatial(handle)?.clone();
        Ok(self.place_3d(duplicate))
    }

    fn place_3d(&mut self, session: Fold3dSession) -> Fold3dFoldResult {
        let snapshot = Box::new(session.snapshot());
        let render = Box::new(session.render_model().clone());
        let handle = self.store_folded(FoldedFigure::Spatial(Box::new(session)));
        Fold3dFoldResult::Placed {
            handle,
            snapshot,
            render,
        }
    }

    pub fn free_folded_figure(&mut self, handle: u32) -> Result<(), EngineError> {
        let slot = self
            .folded_figures
            .get_mut(handle as usize)
            .ok_or_else(|| EngineError::invalid_handle("invalid folded figure handle"))?;
        *slot = None;
        Ok(())
    }
}

/// A flat command on a spatial figure, or the reverse.
///
/// A stable code, so the frontend can distinguish "you asked the wrong engine"
/// from "the engine could not answer" without parsing a sentence.
fn kind_mismatch(figure: &FoldedFigure, wanted: &'static str) -> EngineError {
    EngineError::new(
        "folded_figure_kind_mismatch",
        format!(
            "folded figure is {}, but this command needs a {wanted} one",
            figure.kind()
        ),
    )
}

fn document_with(model: CreasePatternModel, title: &str) -> CreasePatternDocument {
    CreasePatternDocument {
        title: title_from(title),
        crease_pattern: model,
        operation_frame: Default::default(),
        metadata: Default::default(),
    }
}

fn title_from(title: &str) -> Option<String> {
    let title = title.trim();
    if title.is_empty() {
        None
    } else {
        Some(title.to_owned())
    }
}

/// The flat fold's error, with the one cause the raw verdict cannot name.
///
/// `SameParityAdjacentFaces` is Maekawa's even-degree corollary: it fires on any
/// odd cycle in the dual graph and is completely colour-blind, so it reports a
/// crease rather than the thing that made the cycle. When a border segment has
/// paper on both sides — a cut drawn through the sheet — that border is read as
/// a crease, and *it* is the odd cycle. The parity verdict then blames whichever
/// crease the walk happened to reach first, which is usually nowhere near it.
///
/// So consult the detector the 3D gate already uses, and only on this one
/// verdict. A pattern that folds still folds; only the sentence changes, and it
/// changes to the same complaint `Fold3dRefusal::InteriorCut` makes about the
/// same geometry.
///
/// A hole in the sheet does **not** land here: `FoldGraph::from_sheet_segments`
/// drops it, so its boundary has paper on one side and is nobody's cut.
fn flat_fold_error(error: FoldingEstimateError, segments: &[LineSegment]) -> EngineError {
    let parity = matches!(
        &error,
        FoldingEstimateError::Setup(FoldSetupError::InitialHierarchy(
            InitialHierarchyError::SameParityAdjacentFaces { .. }
        )) | FoldingEstimateError::WorkerOverlap(WorkerOverlapSearchError::Setup(
            FoldSetupError::InitialHierarchy(InitialHierarchyError::SameParityAdjacentFaces { .. })
        )) | FoldingEstimateError::WorkerOverlap(WorkerOverlapSearchError::AdditionalEstimation(
            AdditionalEstimationError::Setup(FoldSetupError::InitialHierarchy(
                InitialHierarchyError::SameParityAdjacentFaces { .. }
            ))
        ))
    );
    if !parity {
        return EngineError::from(error);
    }
    let model = CreasePatternModel {
        line_segments: segments.to_vec(),
        ..CreasePatternModel::default()
    };
    let borders = crate::checks_spatial::interior_border_segments(&model);
    let Some(first) = borders.first() else {
        return EngineError::from(error);
    };
    EngineError::new(
        "fold_interior_cut",
        format!(
            "segment {} at ({}, {}) is a border with paper on both sides",
            first.segment, first.point.x, first.point.y
        ),
    )
}

/// The flat folder's refusal of a fold angle other than ±180: those creases
/// fold through `folded_figure_fold_3d`.
fn refuse_non_classic(segments: &[LineSegment]) -> Result<(), EngineError> {
    if crate::model::has_non_classic_segments(segments) {
        return Err(EngineError::new(
            "fold_needs_3d",
            "the creases being folded include a non-180 fold angle; use folded_figure_fold_3d",
        ));
    }
    Ok(())
}

/// Creases that trace no faces: nothing to fold, and nothing to name.
fn faces_unresolved() -> EngineError {
    EngineError::new(
        "fold_faces_unresolved",
        "the arrangement could not be traced, so there are no faces to fold",
    )
}

/// The document's auxiliary lines — what `FoldedPaperScene::aux_lines` folds.
fn aux_segments(segments: &[LineSegment]) -> Vec<LineSegment> {
    segments
        .iter()
        .filter(|segment| segment.color == LineColor::Cyan3)
        .cloned()
        .collect()
}

/// What a flat fold of `selected_line_ids` folds: their folding creases, or
/// the whole document when they resolve to none (the flat fold widens an
/// empty selection; the 3D fold refuses one). Every flat entry that reads a
/// selection reads it through here, so the faces it numbers are the fold's.
fn flat_fold_slice(all_segments: &[LineSegment], selected_line_ids: &[usize]) -> Vec<LineSegment> {
    let selected = selected_folding_segments(all_segments, selected_line_ids);
    if selected.is_empty() {
        all_segments.to_vec()
    } else {
        selected
    }
}

fn selected_folding_segments(
    segments: &[LineSegment],
    selected_line_ids: &[usize],
) -> Vec<LineSegment> {
    if selected_line_ids.is_empty() {
        return Vec::new();
    }
    // A set, not `contains` on the list: that was a scan of the selection per
    // document line, about 1.5 billion comparisons for one sheet of a 489k-line
    // canvas.
    let selected: HashSet<usize> = selected_line_ids.iter().copied().collect();
    segments
        .iter()
        .enumerate()
        .filter(|(index, segment)| {
            segment.color.is_folding_line() && selected.contains(&(index + 1))
        })
        .map(|(_, segment)| segment.clone())
        .collect()
}

fn resolved_line_indices(
    model: &CreasePatternModel,
    line_ids: &[usize],
) -> Result<Vec<usize>, EngineError> {
    if line_ids.is_empty() {
        return Err(EngineError::invalid_input(
            "at least one line id is required",
        ));
    }
    let mut indices = Vec::with_capacity(line_ids.len());
    for id in line_ids {
        let Some(index) = id.checked_sub(1) else {
            return Err(EngineError::invalid_input("line ids are one-based"));
        };
        if index >= model.line_segments.len() {
            return Err(EngineError::invalid_input("line id is out of range"));
        }
        indices.push(index);
    }
    indices.sort_unstable();
    indices.dedup();
    Ok(indices)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::folding::InitialHierarchyError;

    const SQUARE_CP: &str =
        "2 0.0 0.0 1.0 0.0\n2 1.0 0.0 1.0 1.0\n2 1.0 1.0 0.0 1.0\n2 0.0 1.0 0.0 0.0\n";

    #[test]
    fn load_and_summary_round_trip() {
        let mut session = CpSession::new();
        let handle = session.load_cp(SQUARE_CP, "square").expect("load cp");
        let summary = session.document_summary(handle).expect("summary");
        assert_eq!(summary.title.as_deref(), Some("square"));
        assert_eq!(summary.line_segments, 4);
        assert!(!summary.is_empty);
    }

    /// Four separate creases, one unit apart: a box picks out exactly the ones it covers.
    const PARALLEL_CP: &str = "2 0 0 1 0\n2 0 1 1 1\n2 0 2 1 2\n2 0 3 1 3\n";

    /// A box over the creases at heights `from..=to`.
    fn box_over(from: f64, to: f64) -> CreasePatternCommandPayload {
        CreasePatternCommandPayload {
            points: vec![Point::new(-0.5, from - 0.5), Point::new(1.5, to + 0.5)],
            ..Default::default()
        }
    }

    #[test]
    fn a_selection_command_answers_with_the_lines_before_and_after() {
        let mut session = CpSession::new();
        let handle = session.load_cp(PARALLEL_CP, "").expect("load cp");
        let first = session
            .execute_selection_command(handle, OperationId::CreaseSelect, box_over(0.0, 0.0))
            .expect("box select");
        assert_eq!(first.result.operation, OperationId::CreaseSelect);
        assert_eq!(first.before, SelectedLines::default());
        assert_eq!(first.after.ids, vec![1]);
        assert_eq!(first.after.values, vec![2]);

        // A second box, additive (the kernel's select adds unless told to replace).
        let second = session
            .execute_selection_command(handle, OperationId::CreaseSelect, box_over(1.0, 1.0))
            .expect("box select");
        assert_eq!(second.before, first.after);
        assert_eq!(second.after.ids, vec![1, 2]);
        assert_eq!(
            SelectedLines::of(&session.document(handle).unwrap().crease_pattern),
            second.after
        );
    }

    #[test]
    fn a_selection_command_refuses_an_edit_without_running_it() {
        let mut session = CpSession::new();
        let handle = session.load_cp(SQUARE_CP, "").expect("load cp");
        let before = session.document_snapshot(handle).unwrap();
        let error = session
            .execute_selection_command(
                handle,
                OperationId::CreaseMakeValley,
                CreasePatternCommandPayload {
                    line_ids: vec![1],
                    ..Default::default()
                },
            )
            .expect_err("an edit is not a selection");
        assert_eq!(error.code, "not_a_selection_command");
        assert_eq!(session.document_snapshot(handle).unwrap(), before);
    }

    #[test]
    fn setting_the_selected_lines_returns_the_ones_replaced() {
        let mut session = CpSession::new();
        let handle = session.load_cp(PARALLEL_CP, "").expect("load cp");
        let selected = session
            .execute_selection_command(handle, OperationId::CreaseSelect, box_over(0.0, 3.0))
            .expect("box select")
            .after;
        assert_eq!(selected.ids, vec![1, 2, 3, 4]);

        let replaced = session
            .set_selected_lines(handle, &SelectedLines::default())
            .expect("deselect");
        assert_eq!(replaced, selected);
        let restored = session
            .set_selected_lines(handle, &replaced)
            .expect("reselect");
        assert_eq!(restored, SelectedLines::default());
        assert_eq!(
            SelectedLines::of(&session.document(handle).unwrap().crease_pattern),
            selected
        );

        let error = session
            .set_selected_lines(
                handle,
                &SelectedLines {
                    ids: vec![5],
                    values: vec![2],
                },
            )
            .expect_err("there is no line 5");
        assert_eq!(error.code, "invalid_input");
    }

    #[test]
    fn geometry_round_trips_through_compact() {
        let mut session = CpSession::new();
        let handle = session.load_cp(SQUARE_CP, "").expect("load cp");
        let geometry = session.document_geometry(handle).expect("geometry");
        // Restoring the same compact geometry keeps the document intact.
        session
            .restore_from_compact(handle, &geometry)
            .expect("restore");
        assert_eq!(session.document_summary(handle).unwrap().line_segments, 4);
    }

    #[test]
    fn export_cp_round_trips() {
        let mut session = CpSession::new();
        let handle = session.load_cp(SQUARE_CP, "").expect("load cp");
        let exported = session.export_cp(handle).expect("export");
        let reloaded = session.load_cp(&exported, "").expect("reload exported cp");
        assert_eq!(session.document_summary(reloaded).unwrap().line_segments, 4);
    }

    #[test]
    fn invalid_handle_is_reported() {
        let session = CpSession::new();
        let error = session.document_summary(99).expect_err("invalid handle");
        assert_eq!(error.code, "invalid_handle");
    }

    #[test]
    fn free_document_invalidates_the_handle() {
        let mut session = CpSession::new();
        let handle = session.load_cp(SQUARE_CP, "").expect("load cp");
        session.free_document(handle).expect("free");
        assert!(session.document_summary(handle).is_err());
    }

    #[test]
    fn operation_catalog_is_non_empty() {
        let session = CpSession::new();
        assert!(!session.operation_descriptors().is_empty());
    }

    /// The frontend branches on `code`, so a disconnected fold graph has to be
    /// distinguishable from a parity abort and from a layer-ordering
    /// contradiction — all three used to be reachable only as `fold_same_parity`
    /// or nothing at all.
    #[test]
    fn a_disconnected_fold_graph_carries_its_own_engine_code() {
        let disconnected = EngineError::from(FoldingEstimateError::Setup(
            FoldSetupError::FoldGraph(FoldGraphError::DisconnectedFaces {
                reached: 225,
                unreached: 1,
            }),
        ));
        assert_eq!(disconnected.code, "fold_disconnected");

        let parity = EngineError::from(FoldingEstimateError::Setup(
            FoldSetupError::InitialHierarchy(InitialHierarchyError::SameParityAdjacentFaces {
                line: 0,
                first_face: 0,
                second_face: 1,
            }),
        ));
        assert_eq!(parity.code, "fold_same_parity");

        let contradiction = EngineError::from(FoldingEstimateError::WorkerOverlap(
            WorkerOverlapSearchError::AdditionalEstimation(
                AdditionalEstimationError::Contradiction {
                    upper_face: 0,
                    lower_face: 1,
                },
            ),
        ));
        assert_eq!(contradiction.code, "fold_contradiction");
    }

    /// A cut through the sheet is named as one, rather than reported as a parity
    /// failure on an unrelated crease.
    ///
    /// `SameParityAdjacentFaces` is colour-blind and fires on any odd cycle in
    /// the dual graph, so its own report blames whichever crease the walk
    /// reached first. Here that is line 9, three segments away from the cut.
    #[test]
    fn a_cut_through_the_sheet_is_named_rather_than_blamed_on_a_crease() {
        use crate::geometry::{LineColor, LineSegment, Point};

        let border = |ax: f64, ay: f64, bx: f64, by: f64| {
            LineSegment::with_color(Point::new(ax, ay), Point::new(bx, by), LineColor::Black0)
        };
        let mut segments = vec![
            border(0.0, 0.0, 100.0, 0.0),
            border(100.0, 0.0, 200.0, 0.0),
            border(200.0, 0.0, 200.0, 200.0),
            border(200.0, 200.0, 100.0, 200.0),
            border(100.0, 200.0, 0.0, 200.0),
            border(0.0, 200.0, 0.0, 100.0),
            border(0.0, 100.0, 0.0, 0.0),
            border(100.0, 0.0, 100.0, 100.0),
            border(100.0, 100.0, 100.0, 200.0),
        ];
        segments.push(LineSegment::with_color(
            Point::new(0.0, 100.0),
            Point::new(100.0, 100.0),
            LineColor::Red1,
        ));

        let mut session = CpSession::new();
        let handle = session.load_document(crate::CreasePatternDocument {
            crease_pattern: CreasePatternModel {
                line_segments: segments,
                ..CreasePatternModel::default()
            },
            ..crate::CreasePatternDocument::default()
        });
        let error = session
            .folded_figure_fold(
                handle,
                1,
                crate::folding::EstimationOrder::Order5,
                FoldedFigureModel::default(),
            )
            .expect_err("a sheet cut in two does not fold");
        assert_eq!(error.code, "fold_interior_cut");
        assert!(
            error.message.contains("(100, 50)"),
            "the message must locate the cut: {}",
            error.message
        );
    }

    /// A parity failure with no cut behind it keeps the parity code. The hint
    /// above must not swallow the verdict it is enriching.
    ///
    /// Through `flat_fold_error`, not through `EngineError::from`. The first
    /// version of this test called the conversion directly, which cannot reach
    /// the hint at all — it asserted that a function it never ran did nothing.
    #[test]
    fn a_parity_failure_without_a_cut_keeps_its_own_code() {
        use crate::geometry::{LineColor, LineSegment, Point};

        // A plain square with one diagonal: no border has paper on both sides,
        // so the hint finds nothing to say and must stand aside.
        let mut segments: Vec<LineSegment> = [
            ((0.0, 0.0), (200.0, 0.0)),
            ((200.0, 0.0), (200.0, 200.0)),
            ((200.0, 200.0), (0.0, 200.0)),
            ((0.0, 200.0), (0.0, 0.0)),
        ]
        .iter()
        .map(|((ax, ay), (bx, by))| {
            LineSegment::with_color(
                Point::new(*ax, *ay),
                Point::new(*bx, *by),
                LineColor::Black0,
            )
        })
        .collect();
        segments.push(LineSegment::with_color(
            Point::new(0.0, 0.0),
            Point::new(200.0, 200.0),
            LineColor::Red1,
        ));
        assert!(
            crate::checks_spatial::interior_border_segments(&CreasePatternModel {
                line_segments: segments.clone(),
                ..CreasePatternModel::default()
            })
            .is_empty(),
            "the fixture must carry no interior border, or this proves nothing"
        );

        let error = flat_fold_error(
            FoldingEstimateError::Setup(FoldSetupError::InitialHierarchy(
                InitialHierarchyError::SameParityAdjacentFaces {
                    line: 0,
                    first_face: 0,
                    second_face: 1,
                },
            )),
            &segments,
        );
        assert_eq!(error.code, "fold_same_parity");
    }

    /// A folded form is refused with a code of its own, not the shared
    /// `unsupported_operation`.
    ///
    /// Three engines mint `unsupported_operation` for three unrelated reasons
    /// and its message is whatever `Debug` printed, so a frontend case for it
    /// would be wrong for two of the three. Both signals in
    /// `reject_unrepresentable_geometry` are one fact about the file and share
    /// one code, which is what `humanizeError`'s single case is keyed on.
    #[test]
    fn a_folded_form_import_carries_its_own_engine_code() {
        for what in [
            "FOLD folded-form frames",
            "FOLD geometry outside the paper plane",
        ] {
            let error = EngineError::from(io::IoError::FoldedForm {
                what,
                detail: String::new(),
            });
            assert_eq!(error.code, "fold_folded_form");
        }

        // Everything else the importer can say is still ordinary bad input.
        let malformed = EngineError::from(io::IoError::InvalidField {
            field: "vertices_coords",
            message: "not an array".to_string(),
        });
        assert_ne!(malformed.code, "fold_folded_form");
    }

    /// A FOLD on a 1x1 paper: the importer scales it by 400 and recentres it on
    /// the origin, and a circle stated in the *paper's* coordinates has to make
    /// the same trip. This is the TreeMaker send in miniature.
    #[test]
    fn place_circles_follows_the_fold_importers_normalization() {
        let mut session = CpSession::new();
        let handle = session
            .load_fold(
                r#"{"vertices_coords":[[0,0],[1,0],[1,1],[0,1]],
                    "edges_vertices":[[0,1],[1,2],[2,3],[3,0]],
                    "edges_assignment":["B","B","B","B"]}"#,
                "",
            )
            .expect("load fold");

        // Centre of the paper, a quarter of its width across.
        session
            .place_circles(handle, &[0.0, 0.0, 1.0, 1.0], &[0.5, 0.5], &[0.25])
            .expect("place circles");

        let circles = &session.document(handle).unwrap().crease_pattern.circles;
        assert_eq!(circles.len(), 1);
        assert!((circles[0].x - 0.0).abs() < 1e-9);
        assert!((circles[0].y - 0.0).abs() < 1e-9);
        assert!((circles[0].r - 100.0).abs() < 1e-9);
        assert_eq!(circles[0].color, LineColor::Cyan3);
    }

    /// The `.cp` reader moves nothing, so a circle stated in the file's own
    /// coordinates must land exactly where it was stated. This is the BP send.
    #[test]
    fn place_circles_is_the_identity_when_the_loader_moved_nothing() {
        let mut session = CpSession::new();
        let handle = session.load_cp(SQUARE_CP, "").expect("load cp");

        session
            .place_circles(handle, &[0.0, 0.0, 1.0, 1.0], &[0.25, 0.75], &[0.1])
            .expect("place circles");

        let circles = &session.document(handle).unwrap().crease_pattern.circles;
        assert!((circles[0].x - 0.25).abs() < 1e-9);
        assert!((circles[0].y - 0.75).abs() < 1e-9);
        assert!((circles[0].r - 0.1).abs() < 1e-9);
    }

    /// Existing circles survive. A document loaded from a file that carried its
    /// own circles must not lose them to a design's packing.
    #[test]
    fn place_circles_appends_rather_than_replacing() {
        let mut session = CpSession::new();
        let handle = session.load_cp(SQUARE_CP, "").expect("load cp");
        session
            .document_mut(handle)
            .unwrap()
            .crease_pattern
            .add_circle(Circle::new(9.0, 9.0, 1.0, LineColor::Magenta5));

        session
            .place_circles(handle, &[0.0, 0.0, 1.0, 1.0], &[0.5, 0.5], &[0.2])
            .expect("place circles");

        let circles = &session.document(handle).unwrap().crease_pattern.circles;
        assert_eq!(circles.len(), 2);
        assert_eq!(circles[0].color, LineColor::Magenta5);
    }

    #[test]
    fn place_circles_accepts_an_empty_list() {
        let mut session = CpSession::new();
        let handle = session.load_cp(SQUARE_CP, "").expect("load cp");
        session
            .place_circles(handle, &[0.0, 0.0, 1.0, 1.0], &[], &[])
            .expect("empty is a no-op");
        assert!(
            session
                .document(handle)
                .unwrap()
                .crease_pattern
                .circles
                .is_empty()
        );
    }

    #[test]
    fn place_circles_rejects_malformed_input() {
        let mut session = CpSession::new();
        let handle = session.load_cp(SQUARE_CP, "").expect("load cp");

        // One radius needs two coordinates.
        let error = session
            .place_circles(handle, &[0.0, 0.0, 1.0, 1.0], &[0.5], &[0.2])
            .expect_err("mismatched lengths");
        assert_eq!(error.code, "invalid_circles");

        let error = session
            .place_circles(handle, &[0.0, 0.0, 1.0], &[0.5, 0.5], &[0.2])
            .expect_err("bounds must be four numbers");
        assert_eq!(error.code, "invalid_circles");

        // A zero-height source gives no scale to recover.
        let error = session
            .place_circles(handle, &[0.0, 0.0, 1.0, 0.0], &[0.5, 0.5], &[0.2])
            .expect_err("degenerate bounds");
        assert_eq!(error.code, "invalid_circles");
    }

    /// With no lines there is no evidence of what the loader did, so refusing
    /// beats silently assuming the identity and putting circles somewhere wrong.
    #[test]
    fn place_circles_refuses_a_document_with_no_lines() {
        let mut session = CpSession::new();
        let handle = session.load_document(CreasePatternDocument::default());

        let error = session
            .place_circles(handle, &[0.0, 0.0, 1.0, 1.0], &[0.5, 0.5], &[0.2])
            .expect_err("no lines to measure against");
        assert_eq!(error.code, "invalid_circles");
    }

    #[test]
    fn place_circles_rejects_an_invalid_handle() {
        let mut session = CpSession::new();
        let error = session
            .place_circles(99, &[0.0, 0.0, 1.0, 1.0], &[0.5, 0.5], &[0.2])
            .expect_err("invalid handle");
        assert_eq!(error.code, "invalid_handle");
    }
}
