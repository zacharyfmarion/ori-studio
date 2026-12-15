//! What Import CP, Send to Edit and the FOLD export put across the bridge,
//! in the conventions of [`crate::wire`]: inputs spelled as the document and
//! the tools spell them (camelCase), outputs as the engine's serde types
//! (snake_case) in the `status` envelope, refusals as values with a stable
//! `code` and no sentence, and only a caller's mistake thrown.
//!
//! The one document shape here is the `cp-jump` op ([`CpJump`]), which a
//! pick returns ready to store and every replay hands back unchanged.

use oristudio_cp::CommandDiagnostic;
use oristudio_cp::folding::FoldedPaperScene;
use oristudio_cp::session::FoldSource;
use oristudio_fold::complete::{BudgetLimit, CheckLimits, CompletionLimits, ConstraintFamily};
use oristudio_fold::steer::{ImportedLook, ViewSide};
use oristudio_fold::{
    Broken, CheckStage, ChoiceCount, CollapseError, CollapseRefusal, FaceId, ImportRefusal,
    ImportSummary, SheetShape, StartSide, WitnessOrder,
};
use serde::ser::Error as _;
use serde::{Deserialize, Serialize, Serializer};
use serde_json::{Value, json};
use thiserror::Error;

use crate::wire::{BridgeError, BridgeRefusal, Refusal, Summary};

// ---------------------------------------------------------------------------
// Inputs

/// The formats the kernel's loaders read.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum CpFormat {
    Cp,
    Fold,
    Ori,
    Orh,
}

/// Where an imported crease pattern came from (the document's
/// `FoldCpOrigin`): a closed enum, never a file name (plan D16, D18).
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum CpOrigin {
    Cp,
    Fold,
    Ori,
    Orh,
    /// One of the samples that ship with Fold (`tests/fixtures/fold-samples`).
    Sample,
    EditFoldedFigure,
    ProjectCp,
}

impl From<CpFormat> for CpOrigin {
    fn from(format: CpFormat) -> CpOrigin {
        match format {
            CpFormat::Cp => CpOrigin::Cp,
            CpFormat::Fold => CpOrigin::Fold,
            CpFormat::Ori => CpOrigin::Ori,
            CpFormat::Orh => CpOrigin::Orh,
        }
    }
}

/// What a file to import is: its format, and whether it is one of the
/// samples that ship with Fold, which its step records as its origin
/// instead of the format.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Deserialize)]
pub struct CpFile {
    pub format: CpFormat,
    #[serde(default)]
    pub sample: bool,
}

impl CpFile {
    pub fn of(format: CpFormat) -> CpFile {
        CpFile {
            format,
            sample: false,
        }
    }

    /// The origin its step stores.
    pub fn origin(&self) -> CpOrigin {
        if self.sample {
            CpOrigin::Sample
        } else {
            self.format.into()
        }
    }
}

/// Import CP's step (`FoldCpJumpOp` without its `kind`): see [`crate::io`].
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CpJump {
    /// The crease pattern, as the kernel's FOLD writer writes it
    /// ([`crate::io::kernel::cp_json`]).
    pub cp_json: String,
    /// The order, as a [`oristudio_fold::WitnessOrder`].
    pub order_json: String,
    pub origin: CpOrigin,
    /// How far the step's view turns, in degrees clockwise on screen, from
    /// the view of the step it lands after (which an import keeps, plan D16),
    /// after [`CpJump::turned_over`]: the Layer order dialog's Rotate on the
    /// import ([`crate::io::Imports::turn`]), so no rotate step need follow
    /// it. In (−180, 180]; 0, and left out of the op, for none, as every step
    /// from before it was.
    #[serde(default, skip_serializing_if = "is_unturned")]
    pub turn_deg: f64,
    /// The step's view is turned over side to side from the view of the step
    /// it lands after, as a Turn over step turns it, before
    /// [`CpJump::turn_deg`] turns it: the Layer order dialog's Side on the
    /// import showed the other side at Apply
    /// (`implementation-plans/fold-import-dialog-side.md`), so no Turn over
    /// step need follow it. Left out for none, as every step from before it,
    /// so a build that does not know it locks the step rather than show the
    /// side the dialog did not. Never on a 3D landing.
    #[serde(default, skip_serializing_if = "is_false")]
    pub turned_over: bool,
    /// The face the step holds still, by a point of it in the sheet frame
    /// (y up, as the order's witnesses are): when the pattern lands on the
    /// flat sheet a sequence starts from, the face under it stays where the
    /// sheet has it, in place of the face under the sheet's middle
    /// (`implementation-plans/hold-still-face.md`, build decision 12). A
    /// spot picked in Edit, kept by the import that held it
    /// (`ImportedPattern::held`, or `ImportedSpatial::held` for a pattern
    /// that lands in 3D). None, and left out of the op, for the middle, as
    /// every step from before it. The face under it holds still where the
    /// step before has it, wherever the step lands
    /// (`implementation-plans/fold-collapse-hold-still.md`, D5): Edit's spot
    /// is only sent for a step on the flat sheet, and a step put in before
    /// it later (Fold Insert) leaves it after a state of its own.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub held_at: Option<[f64; 2]>,
    /// After a 3D state whose root lies off the table: which side of the
    /// root face faces the viewer once its plane becomes the table
    /// (`implementation-plans/fold-3d-folds.md`, D5 and D6). Left out after
    /// a flat state, as every import before it, and read only after a 3D
    /// one.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub up: Option<crate::wire::PaperSide>,
    /// The step lands a 3D state (`implementation-plans/fold-3d-folds.md`,
    /// Import CP of a pattern with fold angles): `cpJson` keeps the fold
    /// angles of its creases short of flat, and `orderJson` holds the side
    /// of every pair of faces lying in one plane and overlapping. Left out
    /// for a flat landing, as every import before it, so a build that does
    /// not know it locks the step rather than fold it flat.
    #[serde(default, skip_serializing_if = "is_false")]
    pub spatial: bool,
}

fn is_unturned(turn_deg: &f64) -> bool {
    *turn_deg == 0.0
}

fn is_false(flag: &bool) -> bool {
    !*flag
}

/// The layer orders a file to import carries beside its creases, for a
/// pattern that lands as a 3D state
/// (`implementation-plans/fold-3d-folds.md`, Import CP of a pattern with
/// fold angles): FOLD `faceOrders` over faces named by witnesses, in the
/// coordinates of the file's own text, before the kernel's reader places
/// it. Edit's 3D figures given Fold's order by a Send to Edit are what the
/// app hands over with Edit's crease pattern. Read from the same `file`
/// object as [`CpFile`]; absent, none.
#[derive(Debug, Clone, Default, PartialEq, Deserialize)]
pub struct CarriedOrders {
    #[serde(default)]
    pub orders: Vec<oristudio_cp::folding3d::Fold3dGivenOrder>,
}

/// Adjust order's step (`FoldAdjustOrderOp` without its `kind`,
/// `implementation-plans/fold-adjust-order.md`): the parent's paper as it
/// is, with this order ([`crate::io::reorder`]).
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AdjustOrder {
    /// The order, as a [`oristudio_fold::WitnessOrder`]: every pair, by
    /// witnesses, as a `cp-jump`'s `orderJson` stores one.
    pub order_json: String,
}

/// Collapse's step (`FoldCollapseOp` without its `kind`,
/// `implementation-plans/fold-collapse-existing-creases.md`,
/// `implementation-plans/fold-collapse-new-creases.md`): the parent's own
/// crease pattern with these stretches changed and these lines added, landed
/// with this order ([`crate::io::collapse`]).
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Collapse {
    /// What changes: each stretch of the parent's creases by its sheet ends,
    /// and what it becomes. May be empty when the step adds lines.
    pub creases: Vec<oristudio_fold::CollapseCrease>,
    /// The new folds, by their sheet ends and letters. Written only when
    /// there are some, so a step that adds none keeps its bytes.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub new_creases: Vec<oristudio_fold::CollapseNewCrease>,
    /// The new flat lines, by their sheet ends and the letters they
    /// remember; written only when there are some.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub new_marks: Vec<oristudio_fold::CollapseNewMark>,
    /// The paper that holds still, by a sheet point (y up, as the order's
    /// witnesses are): it stays where the parent has it
    /// (`implementation-plans/fold-collapse-hold-still.md`) — the point the
    /// Hold still pin picked, or the one that keeps the most paper still.
    /// Never a face id, so a precrease put in above the step names the same
    /// paper. Left out by every step from before it, which the parent's root
    /// continues, as it always did.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub held_at: Option<[f64; 2]>,
    /// The order, as a [`oristudio_fold::WitnessOrder`]: every pair, by
    /// witnesses, as a `cp-jump`'s `orderJson` stores one.
    pub order_json: String,
}

impl Collapse {
    /// The step that asks `named` of its parent, holding the paper under
    /// `held_at` still, with the order `order_json`.
    pub fn of(
        named: &oristudio_fold::CollapseNamed,
        held_at: Option<[f64; 2]>,
        order_json: String,
    ) -> Collapse {
        Collapse {
            creases: named.creases.clone(),
            new_creases: named.new_creases.clone(),
            new_marks: named.new_marks.clone(),
            held_at,
            order_json,
        }
    }

    /// What the step asks of its parent, as the engine reads it.
    pub fn named(&self) -> oristudio_fold::CollapseNamed {
        oristudio_fold::CollapseNamed {
            creases: self.creases.clone(),
            new_creases: self.new_creases.clone(),
            new_marks: self.new_marks.clone(),
        }
    }
}

/// Where an import lands, and the spot it holds still.
///
/// `held` is a spot picked on the crease pattern in Edit
/// (`implementation-plans/hold-still-face.md`, build decision 12): where it
/// lies on the pattern's paper, as fractions of the bounding box of the
/// pattern's border — x from its least x, y from its least y, in the
/// pattern's own coordinates (`held_in_input`). Fractions, not coordinates:
/// the kernel's FOLD reader moves and scales a pattern into its own frame as
/// it reads it, which the caller never sees, and the box moves and scales
/// with it. When the pattern lands on the flat sheet — an empty sequence, or
/// after its sheet's state — the face under the spot holds still, and the op
/// keeps it (`CpJump::held_at`); after a step it is not used. Left out for
/// the middle of the sheet.
#[derive(Debug, Clone, Copy, PartialEq, Deserialize)]
#[serde(tag = "kind", rename_all = "snake_case")]
pub enum Target {
    /// A sequence with no steps. It adopts the pattern's sheet
    /// ([`Opened::paper`]), seen from `startSide` as its flat sheet would be;
    /// the caller sets the sequence's paper to it before the step is stored.
    Empty {
        #[serde(default, rename = "startSide")]
        start_side: StartSide,
        #[serde(default)]
        held: Option<[f64; 2]>,
    },
    /// After the state this handle names, which must fit the pattern's sheet
    /// and must still be held when an order is picked. The view is kept and
    /// the root continues (plan D16). After a 3D state the root keeps its
    /// place and its plane becomes the table (`fold-3d-folds.md`, D5 and
    /// D6): when it lies off the table, `up` names the side of the root face
    /// that faces the viewer, which the step stores (refused as
    /// `import_needs_up` without one). Not read after a flat state. `held`
    /// is read only after the flat sheet's state (see above).
    After {
        state: u32,
        #[serde(default)]
        up: Option<crate::wire::PaperSide>,
        #[serde(default)]
        held: Option<[f64; 2]>,
    },
}

/// What a completion may spend: at most `perComponent` orders listed per
/// independent component (at least one), and `maxNodes` search nodes in all.
/// Each defaults to the engine's interactive bound
/// ([`CompletionLimits::default`]); a search that needs more is refused as
/// `import_budget_exceeded`, and may be asked again with more.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Limits {
    #[serde(default)]
    pub per_component: Option<usize>,
    #[serde(default)]
    pub max_nodes: Option<u64>,
}

impl Limits {
    pub fn completion(&self) -> CompletionLimits {
        let defaults = CompletionLimits::default();
        CompletionLimits {
            per_component: self
                .per_component
                .map_or(defaults.per_component, |n| n.max(1)),
            max_nodes: self.max_nodes.or(defaults.max_nodes),
            deadline: None,
        }
    }
}

/// The Layer order dialog's Hold still pin, moved, as its Apply hands it
/// back for an import it offered the pin on ([`LayerHold`],
/// `implementation-plans/hold-still-face.md`, P10): `{ spot, turnDeg,
/// startingFaceId, side? }`.
///
/// - `spot`: the point picked, inside the face the dialog held, in the
///   coordinates of the opening's source (the crease pattern's, y down);
/// - `turnDeg`: how far Fold shows the import turned, clockwise on screen,
///   from the picture of its rest side ([`LayerHold::rest_side`]), read in
///   the new face's terms (`ImportedLook`'s, through
///   `ImportedFaces::held_by`);
/// - `startingFaceId`: the face the dialog held, as the opening's source
///   numbers its faces (from 1), which must be the face Fold holds under the
///   spot;
/// - `side`: the side the dialog showed at Apply, in the new face's terms;
///   left out for the rest side
///   (`implementation-plans/fold-import-dialog-side.md`).
#[derive(Debug, Clone, Copy, PartialEq, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct HeldMove {
    pub spot: [f64; 2],
    pub turn_deg: f64,
    pub starting_face_id: u32,
    #[serde(default)]
    pub side: Option<crate::wire::PaperSide>,
}

// ---------------------------------------------------------------------------
// Outputs

/// "Import starting sheet"'s answer: the sheet a crease pattern's border
/// outlines, as a sequence's paper names it — a square, a rectangle, or a
/// polygon counter-clockwise in the unit sheet frame.
#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct SheetFound {
    pub sheet: SheetShape,
}

/// A crease pattern imported and its orders completed, held until an order
/// is picked ([`crate::io::Imports::pick`]).
#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct Opened {
    /// The handle that names the import in `import_pick`.
    pub import: u32,
    pub summary: ImportSummary,
    /// For an empty target, the shape the sequence adopts, as the document
    /// stores it; none after a state, whose sheet the pattern fits.
    pub paper: Option<AdoptedPaper>,
    /// The true ‹ n of m ›: every order the letters allow, when `exact`.
    pub count: ChoiceCount,
    /// Per independent component, how many orders it lists. A choice picks
    /// one index below each; the first order of each is the default.
    pub components: Vec<ComponentCount>,
    /// Search nodes the completion used.
    pub nodes: u64,
    /// A pattern that lands as a 3D state: it has one order, where it came
    /// from and whether Edit's search had others. Left out for a flat one.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub spatial: Option<OpenedSpatial>,
    /// A Collapse's: what holds still and the paper that moves as one.
    /// Left out for any other import, and for a Collapse whose pieces can't
    /// be read.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub held: Option<OpenedHeld>,
}

/// What a Collapse holds still, as [`Opened::held`] says it
/// (`implementation-plans/fold-collapse-hold-still.md`): the sheet point
/// whose paper stays where the parent has it — the one asked for, or the one
/// that keeps the most paper still, which its op stores; or, when neither
/// held (a point off the sheet), the parent root's witness, whose paper an
/// import with no point keeps — and the paper that moves as one, piece by
/// piece, each as a sheet point inside each of its faces: the piece held,
/// and the one the parent's root is on, which holds still with no point.
#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct OpenedHeld {
    pub at: [f64; 2],
    pub pieces: Vec<Vec<[f64; 2]>>,
    pub piece: usize,
    pub root: usize,
}

/// A 3D import's order, as [`Opened::spatial`] says it: the source's, the
/// only one (no paper stacks in one plane), or the first Edit's search found
/// that the 3D state's gate accepts, with whether its search had `others`.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
pub struct OpenedSpatial {
    pub order: oristudio_fold::OrderSource,
    pub others: bool,
}

#[derive(Debug, Serialize)]
pub struct Searched {
    pub opened: Opened,
    pub choice: Vec<usize>,
}

/// What a check on a held import may spend: `maxNodes` search nodes for
/// the exhaustive search a fresh completion would run, `fastNodes` for each
/// of the two quick searches before it. Each defaults to the engine's
/// ([`CheckLimits::default`]). A check that needs more answers `undecided`.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CheckWireLimits {
    #[serde(default)]
    pub max_nodes: Option<u64>,
    #[serde(default)]
    pub fast_nodes: Option<u64>,
}

impl CheckWireLimits {
    pub fn check(&self) -> CheckLimits {
        let defaults = CheckLimits::default();
        CheckLimits {
            max_nodes: self.max_nodes.or(defaults.max_nodes),
            fast_nodes: self.fast_nodes.unwrap_or(defaults.fast_nodes),
            deadline: None,
        }
    }
}

/// A held import's checking session, opened: how many pairs its letters
/// force, and the search nodes its first order took. That order is the one
/// shown, which the next check prefers.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct SessionOpened {
    pub import: u32,
    pub forced: usize,
    pub nodes: u64,
}

/// A check's answer. Every verdict but `undecided` is final.
#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(tag = "verdict", rename_all = "snake_case")]
pub enum Checked {
    /// An order fits; it is now the order shown. `changed` is how many pairs
    /// differ from the order shown before, `forced` how many pairs the
    /// letters and the checked pairs force.
    Fits {
        nodes: u64,
        stage: CheckStage,
        changed: usize,
        forced: usize,
    },
    /// A checked pair, `[upper, lower]`, is forced the other way; `traced`
    /// is what forces it.
    Forced {
        pair: [FaceId; 2],
        traced: Vec<FaceId>,
    },
    /// Two checked pairs order the same faces both ways.
    Contradictory { pair: [FaceId; 2] },
    /// The checked pairs break a constraint as they propagate.
    Conflict {
        family: ConstraintFamily,
        faces: Vec<FaceId>,
        traced: Vec<FaceId>,
    },
    /// A search proved that no order fits.
    NoOrder {
        faces: Vec<FaceId>,
        traced: Vec<FaceId>,
        nodes: u64,
    },
    /// No answer within the limits.
    Undecided { limit: BudgetLimit, nodes: u64 },
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct ComponentCount {
    /// Local face pairs decided by this independent region.
    pub pairs: Vec<[oristudio_fold::FaceId; 2]>,
    pub orders: usize,
    /// More orders exist than are listed.
    pub truncated: bool,
}

/// `FoldPaperShape` for the sheet an import adopts: a square, a rectangle,
/// or any other outline as its corners, counter-clockwise in the unit sheet
/// frame.
#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(tag = "kind", rename_all = "snake_case")]
pub enum AdoptedPaper {
    Square,
    Rectangle { aspect: [f64; 2] },
    Polygon { points: Vec<[f64; 2]> },
}

impl AdoptedPaper {
    /// The document's spelling of a sheet an import recovered. An import
    /// never names a sheet `Regular`: the polygon it adopts is the outline
    /// itself.
    pub fn of(shape: &SheetShape) -> Option<AdoptedPaper> {
        match shape {
            SheetShape::Square => Some(AdoptedPaper::Square),
            SheetShape::Rectangle { width, height } => Some(AdoptedPaper::Rectangle {
                aspect: [*width, *height],
            }),
            SheetShape::Polygon { points } => Some(AdoptedPaper::Polygon {
                points: points.clone(),
            }),
            SheetShape::Regular { .. } => None,
        }
    }

    /// The bridge's input spelling of the same shape.
    pub fn paper_shape(&self) -> crate::wire::PaperShape {
        match self {
            AdoptedPaper::Square => crate::wire::PaperShape::Square,
            AdoptedPaper::Rectangle { aspect } => {
                crate::wire::PaperShape::Rectangle { aspect: *aspect }
            }
            AdoptedPaper::Polygon { points } => crate::wire::PaperShape::Polygon {
                points: points.clone(),
            },
        }
    }
}

/// A `cp-jump` op as the document stores it: `{ kind: 'cp-jump', … }`.
#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(tag = "kind")]
pub enum JumpOp {
    #[serde(rename = "cp-jump")]
    CpJump(CpJump),
    /// A held Collapse's: `{ kind: 'collapse', creases, newCreases?,
    /// newMarks?, orderJson }`.
    #[serde(rename = "collapse")]
    Collapse(Collapse),
}

impl JumpOp {
    /// The op `Bridge::apply` lands for it.
    pub fn applied(&self) -> crate::wire::Op {
        match self {
            JumpOp::CpJump(jump) => crate::wire::Op::CpJump(jump.clone()),
            JumpOp::Collapse(collapse) => crate::wire::Op::Collapse(collapse.clone()),
        }
    }
}

/// An `adjust-order` op as the document stores it:
/// `{ kind: 'adjust-order', orderJson }`.
#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(tag = "kind")]
pub enum ReorderOp {
    #[serde(rename = "adjust-order")]
    AdjustOrder(AdjustOrder),
}

/// An Adjust order landed: the state, held like any step's, and the op that
/// lands it, to store as the step.
#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct Reordered {
    pub state: u32,
    pub summary: Summary,
    pub op: ReorderOp,
}

/// A held Collapse's order as the op its step stores, landed nowhere
/// (`collapse_op`): the tool previews and commits it as any step's.
#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct CollapseStep {
    pub op: JumpOp,
}

/// An import landed: the state, held like any step's, and the op that lands
/// it, to store as the step.
#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct Landed {
    pub state: u32,
    pub summary: Summary,
    pub op: JumpOp,
    /// After a 3D state whose root lay off the table: how its plane was
    /// brought to the table (plan D5), as `Applied` carries it. Absent for
    /// every other import.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub rebase: Option<oristudio_fold::spatial::Pose>,
}

/// A FOLD file.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct Exported {
    pub text: String,
}

/// What Send to Edit hands over for a state (`send_to_edit`).
#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct SentToEdit {
    /// The crease pattern as FOLD text, which Edit's import chokepoint reads.
    /// A flat state's is the text it always was.
    pub text: String,
    /// A 3D state's figure, for Edit to open in 3D with Fold's layer order;
    /// absent for a flat state.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub folded: Option<SentFolded>,
}

/// A 3D state's layer order as it goes with its crease pattern
/// (`oristudio_fold::spatial_send_order`), and where the text's geometry
/// lies, so Edit can follow its witnesses and cells wherever its import
/// places the creases.
#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct SentFolded {
    /// FOLD `faceOrders` over faces named by witnesses, and the state's
    /// cells for Edit's figure to stack, in the text's coordinates.
    pub order: oristudio_cp::folding3d::Fold3dGivenOrder,
    /// `[min_x, min_y, max_x, max_y]` of every line in the text.
    pub bounds: [f64; 4],
}

/// What the Layer order dialog opens on for a held import
/// (`implementation-plans/layer-order-dialog.md`, row H10).
#[derive(Debug, Clone, Serialize)]
pub struct LayerOpening {
    /// The fold the dialog analyses: the import's stored crease pattern as
    /// Edit folds it whole, the CP bridge's `FoldSource` shape. Its digest is
    /// what `import_pick_layer_order` takes back. When [`LayerOpening::held`]
    /// is there, it is folded from the face the import holds still.
    pub source: FoldSource,
    /// The order the choice picks, drawn over the source's faces by the CP
    /// kernel (its front pass): the dialog opens on it, so an Apply that
    /// changed nothing is that choice.
    pub shown: FoldedPaperScene,
    /// The side Fold shows the state from, and how far it turns it.
    pub look: ImportedLook,
    /// The Hold still pin, offered only where a pick can hold another face:
    /// an import from a file landing on the flat sheet (an empty sequence, a
    /// branch from its sheet, an update of a step that folds from it). Left
    /// out after a step, whose model continues from it, and for Adjust order.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub held: Option<LayerHold>,
}

/// What the Layer order dialog opens on for a fold's previewed order
/// (`implementation-plans/fold-order-constraints.md`): Adjust order's
/// opening of the state the step lands, and the relations the dialog holds.
#[derive(Debug, Clone, Serialize)]
pub struct FoldOrderOpening {
    #[serde(flatten)]
    pub opening: LayerOpening,
    /// Flat `[upper, lower, …]` over the source's faces, as `shown` draws
    /// them: every pair the fold has decided, or that Edit cannot draw. The
    /// dialog keeps them as they are; the rest are the fold's to choose.
    pub fixed: Vec<u32>,
}

/// The step's completion as the dialog's Apply chose it: what the tool
/// commits the previewed op with, its witnesses those of the completion it
/// opened on.
#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct FoldOrderPicked {
    pub completion: WitnessOrder,
}

/// The Hold still pin's offer on an import's opening
/// (`implementation-plans/hold-still-face.md`, P8): where the import holds
/// still now, and the look Fold gives the paper when a pick holds it anew.
#[derive(Debug, Clone, Copy, PartialEq, Serialize)]
pub struct LayerHold {
    /// The spot the import holds, in the source's coordinates, inside the
    /// source's starting face; None for the middle of the sheet.
    pub spot: Option<[f64; 2]>,
    /// How far Fold turns the paper held by any face of the flat sheet,
    /// clockwise on screen from the picture of the side it shows, in [0,
    /// 360): the opening's look without the dialog's Rotate. The same for
    /// every face, since each lands where the sheet has it.
    pub rest_turn_deg: f64,
    /// The side Fold shows it from: the side its sequence starts from, before
    /// the dialog's Side turns the import over.
    pub rest_side: ViewSide,
}

// ---------------------------------------------------------------------------
// Refusals

/// Which stored field of a `cp-jump` no longer reads.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum StoredField {
    CpJson,
    OrderJson,
}

/// What Edit's folded figure lacks for an import.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case", tag = "gap")]
pub enum FigureGap {
    /// No faces: nothing was folded.
    Faces,
    /// A scene older than schema 3, which does not say where the faces lie
    /// on the sheet.
    SheetPoints,
    /// A face whose ring the kernel could not name, or names a point it does
    /// not have.
    FaceRing { face: usize },
    /// A stack names a face the scene does not have.
    Stack { subface: usize },
}

/// Everything Import CP and the FOLD export refuse. Serialized flat, tagged
/// by `code`, with every nested `message` (a diagnostic sentence from the
/// engine's layers below) left out: the UI words a refusal from its code.
#[derive(Debug, Clone, PartialEq, Error)]
pub enum IoRefusal {
    /// The engine's own (`import_*`): the sheet, the faces, flat-foldability
    /// and the completion. Points are in the input's coordinates.
    #[error(transparent)]
    Import(ImportRefusal),
    #[error("the kernel cannot read this {format:?} file")]
    Unreadable { format: CpFormat },
    #[error("the FOLD file describes a folded form, not a crease pattern")]
    FoldedForm,
    #[error("the step's stored {field:?} no longer reads")]
    StoredUnreadable { field: StoredField },
    /// The stored order no longer resolves: its witnesses name no faces, or
    /// it conflicts with the pattern, or it no longer decides one order.
    #[error("the step's stored order no longer resolves: {broken}")]
    OrderBroken { broken: Broken },
    #[error("Edit's folded figure lacks {gap:?}")]
    FigureIncomplete { gap: FigureGap },
    #[error("the FOLD file would hold {elements} elements, over the {cap} cap")]
    ExportTooLarge { elements: usize, cap: usize },
    /// The Layer order dialog cannot open on this import (row H10): Edit's
    /// fold of its creases is refused (`reason` is the kernel's or the
    /// dialog source's code), or traces other faces than the import
    /// (`faces_differ`). The import keeps its own chooser.
    #[error("the Layer order dialog cannot open on this import: {reason}")]
    LayerUnavailable { reason: &'static str },
    /// A Collapse's own (`collapse_*`): its stretches name no creases of the
    /// parent, a line is named two ways, a new line runs along one the
    /// parent has, or its folded creases do not fold flat at a vertex.
    /// Points are sheet points.
    #[error(transparent)]
    Collapse(CollapseRefusal),
    /// A Collapse refused after its pattern is derived — by the engine's own
    /// check at a vertex, or by the import — with the vertices Edit's
    /// foldability check marks among those the Collapse touches
    /// (`implementation-plans/fold-collapse-foldability-markers.md`, D1, D2):
    /// Edit's `CheckCamv` entries, each point and segment in sheet
    /// coordinates ([`oristudio_fold::collapse_flat_findings`]), never
    /// empty. It crosses as the refusal it carries, with `findings` beside
    /// that refusal's fields, so its code is that refusal's
    /// ([`IoRefusal::marked`]).
    #[error("{refusal}; Edit's check marks {} vertices", findings.len())]
    Marked {
        refusal: Box<IoRefusal>,
        findings: Vec<CommandDiagnostic>,
    },
}

impl From<CollapseError> for IoRefusal {
    fn from(error: CollapseError) -> IoRefusal {
        match error {
            CollapseError::Refused(refusal) => IoRefusal::Collapse(refusal),
            CollapseError::Import(refusal) => IoRefusal::Import(refusal),
        }
    }
}

impl From<CollapseRefusal> for IoRefusal {
    fn from(refusal: CollapseRefusal) -> IoRefusal {
        IoRefusal::Collapse(refusal)
    }
}

impl IoRefusal {
    /// The stable snake_case code.
    pub fn code(&self) -> &'static str {
        match self {
            IoRefusal::Import(refusal) => refusal.code(),
            IoRefusal::Unreadable { .. } => "import_unreadable",
            IoRefusal::FoldedForm => "import_folded_form",
            IoRefusal::StoredUnreadable { .. } => "import_stored_unreadable",
            IoRefusal::OrderBroken { .. } => "import_order_broken",
            IoRefusal::FigureIncomplete { .. } => "import_figure_incomplete",
            IoRefusal::ExportTooLarge { .. } => "fold_export_too_large",
            IoRefusal::LayerUnavailable { .. } => "import_layer_unavailable",
            IoRefusal::Collapse(refusal) => refusal.code(),
            IoRefusal::Marked { refusal, .. } => refusal.code(),
        }
    }

    /// This refusal with the vertices Edit's foldability check marks beside
    /// it ([`IoRefusal::Marked`]); itself when it marks none.
    pub fn marked(self, findings: Vec<CommandDiagnostic>) -> IoRefusal {
        if findings.is_empty() {
            self
        } else {
            IoRefusal::Marked {
                refusal: Box::new(self),
                findings,
            }
        }
    }

    fn to_value(&self) -> serde_json::Result<Value> {
        let code = self.code();
        Ok(match self {
            IoRefusal::Import(refusal) => serde_json::to_value(refusal)?,
            IoRefusal::Unreadable { format } => json!({ "code": code, "format": format }),
            IoRefusal::FoldedForm => json!({ "code": code }),
            IoRefusal::StoredUnreadable { field } => json!({ "code": code, "field": field }),
            IoRefusal::OrderBroken { broken } => json!({ "code": code, "broken": broken }),
            IoRefusal::FigureIncomplete { gap } => {
                let mut value = serde_json::to_value(gap)?;
                if let Value::Object(fields) = &mut value {
                    fields.insert("code".to_string(), json!(code));
                }
                value
            }
            IoRefusal::ExportTooLarge { elements, cap } => {
                json!({ "code": code, "elements": elements, "cap": cap })
            }
            IoRefusal::LayerUnavailable { reason } => json!({ "code": code, "reason": reason }),
            IoRefusal::Collapse(refusal) => serde_json::to_value(refusal)?,
            IoRefusal::Marked { refusal, findings } => {
                let mut value = refusal.to_value()?;
                if let Value::Object(fields) = &mut value {
                    fields.insert("findings".to_string(), serde_json::to_value(findings)?);
                }
                value
            }
        })
    }
}

impl Serialize for IoRefusal {
    fn serialize<S: Serializer>(&self, serializer: S) -> Result<S::Ok, S::Error> {
        let mut value = self.to_value().map_err(S::Error::custom)?;
        drop_sentences(&mut value);
        value.serialize(serializer)
    }
}

/// Every `message` field, at any depth: the engine's diagnostic sentences
/// (a folded image's, a defect's), which never cross the bridge.
fn drop_sentences(value: &mut Value) {
    match value {
        Value::Object(fields) => {
            fields.remove("message");
            fields.values_mut().for_each(drop_sentences);
        }
        Value::Array(items) => items.iter_mut().for_each(drop_sentences),
        _ => {}
    }
}

impl From<ImportRefusal> for IoRefusal {
    fn from(refusal: ImportRefusal) -> IoRefusal {
        IoRefusal::Import(refusal)
    }
}

impl From<IoRefusal> for Refusal {
    fn from(refusal: IoRefusal) -> Refusal {
        BridgeRefusal::Io(refusal).into()
    }
}

/// What an io call throws, as `{ code, message }` like [`BridgeError`]: a
/// caller's mistake, or a defect that is no one's input.
#[derive(Debug, Clone, PartialEq, Eq, Error)]
pub enum IoCallError {
    #[error(transparent)]
    Bridge(#[from] BridgeError),
    #[error("no import {0}: it was released, or never made by this engine")]
    UnknownImport(u32),
    /// The kernel's writer failed on a state the engine made.
    #[error("{message}")]
    Defect { code: &'static str, message: String },
}

impl IoCallError {
    pub fn code(&self) -> &'static str {
        match self {
            IoCallError::Bridge(error) => error.code(),
            IoCallError::UnknownImport(_) => "unknown_import",
            IoCallError::Defect { code, .. } => code,
        }
    }

    pub(crate) fn invalid(message: impl Into<String>) -> IoCallError {
        IoCallError::Bridge(BridgeError::InvalidInput(message.into()))
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use oristudio_fold::VertexRule;
    use oristudio_fold::complete::BudgetLimit;

    #[test]
    fn refusals_are_flat_codes_without_sentences() {
        let internal = IoRefusal::Import(ImportRefusal::Internal {
            message: "a defect".to_string(),
        });
        assert_eq!(
            serde_json::to_value(&internal).unwrap_or_default(),
            json!({ "code": "import_internal" })
        );
        let budget = IoRefusal::from(ImportRefusal::BudgetExceeded {
            limit: BudgetLimit::Nodes,
            nodes: 7,
        });
        assert_eq!(
            serde_json::to_value(&budget).unwrap_or_default(),
            json!({ "code": "import_budget_exceeded", "limit": "nodes", "nodes": 7 })
        );
        let gap = IoRefusal::FigureIncomplete {
            gap: FigureGap::FaceRing { face: 3 },
        };
        assert_eq!(
            serde_json::to_value(&gap).unwrap_or_default(),
            json!({ "code": "import_figure_incomplete", "gap": "face_ring", "face": 3 })
        );
        // Edit's entries cross beside the refusal they go with, under its
        // code, without their sentences.
        let finding = CommandDiagnostic {
            id: "CheckCamv-1".to_string(),
            kind: "CheckCamv".to_string(),
            severity: "error".to_string(),
            message: "Flat-foldability violation: NumberOfFolds".to_string(),
            point: Some(oristudio_cp::geometry::Point::new(0.25, 0.75)),
            segments: Vec::new(),
            rule: Some("NumberOfFolds".to_string()),
            residual_degrees: None,
            fold_angle_degrees: None,
            violation_color: Some("NotEnoughValley".to_string()),
            big_little_big: Vec::new(),
        };
        let ends = IoRefusal::Collapse(CollapseRefusal::NotFlatAtVertex {
            rule: VertexRule::Ends,
            point: [0.25, 0.75],
        });
        let marked = ends.clone().marked(vec![finding]);
        assert_eq!(marked.code(), "collapse_not_flat_at_vertex");
        assert_eq!(
            serde_json::to_value(&marked).unwrap_or_default(),
            json!({
                "code": "collapse_not_flat_at_vertex",
                "rule": "ends",
                "point": [0.25, 0.75],
                "findings": [{
                    "id": "CheckCamv-1",
                    "kind": "CheckCamv",
                    "severity": "error",
                    "point": { "x": 0.25, "y": 0.75 },
                    "rule": "NumberOfFolds",
                    "violation_color": "NotEnoughValley"
                }]
            })
        );
        // None marked: the refusal as it is.
        assert_eq!(ends.clone().marked(Vec::new()), ends);
        for refusal in [
            IoRefusal::Unreadable {
                format: CpFormat::Orh,
            },
            IoRefusal::FoldedForm,
            IoRefusal::StoredUnreadable {
                field: StoredField::OrderJson,
            },
            IoRefusal::ExportTooLarge {
                elements: 9,
                cap: 8,
            },
        ] {
            let value = serde_json::to_value(&refusal).unwrap_or_default();
            assert_eq!(value["code"], refusal.code(), "{value}");
        }
    }

    #[test]
    fn limits_default_to_the_engines_and_list_at_least_one_order() {
        let defaults = CompletionLimits::default();
        let none = Limits::default().completion();
        assert_eq!(none.per_component, defaults.per_component);
        assert_eq!(none.max_nodes, defaults.max_nodes);
        let zero: Limits =
            serde_json::from_value(json!({ "perComponent": 0, "maxNodes": 5 })).unwrap_or_default();
        assert_eq!(zero.completion().per_component, 1);
        assert_eq!(zero.completion().max_nodes, Some(5));
    }

    #[test]
    fn the_op_is_spelled_as_the_document_stores_it() {
        let op = JumpOp::CpJump(CpJump {
            cp_json: "{}".to_string(),
            order_json: "[]".to_string(),
            origin: CpOrigin::EditFoldedFigure,
            turn_deg: 0.0,
            turned_over: false,
            held_at: None,
            up: None,
            spatial: false,
        });
        assert_eq!(
            serde_json::to_value(&op).unwrap_or_default(),
            json!({
                "kind": "cp-jump", "cpJson": "{}", "orderJson": "[]",
                "origin": "edit_folded_figure"
            })
        );
        // A turned one says how far, and a turned-over one says so; one from
        // before either reads as none.
        let turned = JumpOp::CpJump(CpJump {
            cp_json: "{}".to_string(),
            order_json: "[]".to_string(),
            origin: CpOrigin::EditFoldedFigure,
            turn_deg: -15.0,
            turned_over: true,
            held_at: None,
            up: None,
            spatial: false,
        });
        assert_eq!(
            serde_json::to_value(&turned).unwrap_or_default()["turnDeg"],
            json!(-15.0)
        );
        assert_eq!(
            serde_json::to_value(&turned).unwrap_or_default()["turnedOver"],
            json!(true)
        );
        // A held one says where, in the sheet frame; one from before reads as the middle.
        let held = JumpOp::CpJump(CpJump {
            cp_json: "{}".to_string(),
            order_json: "[]".to_string(),
            origin: CpOrigin::ProjectCp,
            turn_deg: 0.0,
            turned_over: false,
            held_at: Some([0.25, 0.75]),
            up: None,
            spatial: false,
        });
        assert_eq!(
            serde_json::to_value(&held).unwrap_or_default()["heldAt"],
            json!([0.25, 0.75])
        );
        let before: Result<CpJump, _> =
            serde_json::from_value(json!({ "cpJson": "{}", "orderJson": "[]", "origin": "fold" }));
        assert_eq!(
            before
                .as_ref()
                .map(|jump| (jump.turn_deg, jump.turned_over, jump.held_at))
                .ok(),
            Some((0.0, false, None))
        );
        assert_eq!(before.as_ref().map(|jump| jump.up).ok(), Some(None));
        // A step from before 3D imports lands flat.
        assert_eq!(before.map(|jump| jump.spatial).ok(), Some(false));
        // After a 3D state it says which side of the root comes up (D5).
        let after_3d = JumpOp::CpJump(CpJump {
            cp_json: "{}".to_string(),
            order_json: "[]".to_string(),
            origin: CpOrigin::Cp,
            turn_deg: 0.0,
            turned_over: false,
            held_at: None,
            up: Some(crate::wire::PaperSide::Back),
            spatial: false,
        });
        assert_eq!(
            serde_json::to_value(&after_3d).unwrap_or_default()["up"],
            json!("back")
        );
        // One that lands in 3D says so; a flat one never does.
        let landed_3d = JumpOp::CpJump(CpJump {
            cp_json: "{}".to_string(),
            order_json: "[]".to_string(),
            origin: CpOrigin::ProjectCp,
            turn_deg: 0.0,
            turned_over: false,
            held_at: None,
            up: None,
            spatial: true,
        });
        assert_eq!(
            serde_json::to_value(&landed_3d).unwrap_or_default()["spatial"],
            json!(true)
        );
        assert_eq!(
            serde_json::to_value(&op).unwrap_or_default().get("spatial"),
            None
        );
        let target: Target =
            serde_json::from_value(json!({ "kind": "empty" })).unwrap_or(Target::After {
                state: 0,
                up: None,
                held: None,
            });
        assert_eq!(
            target,
            Target::Empty {
                start_side: StartSide::Front,
                held: None
            }
        );
        let held: Target =
            serde_json::from_value(json!({ "kind": "after", "state": 3, "held": [0.5, 0.25] }))
                .unwrap_or(Target::After {
                    state: 0,
                    up: None,
                    held: None,
                });
        assert_eq!(
            held,
            Target::After {
                state: 3,
                up: None,
                held: Some([0.5, 0.25])
            }
        );
        let after: Result<Target, _> =
            serde_json::from_value(json!({ "kind": "after", "state": 3, "up": "front" }));
        assert_eq!(
            after.ok(),
            Some(Target::After {
                state: 3,
                up: Some(crate::wire::PaperSide::Front),
                held: None
            })
        );
    }

    #[test]
    fn the_hold_still_pin_is_spelled_as_the_rest_of_the_wire() {
        // Offered on an opening, as outputs are: snake_case, null for the middle.
        let middle = LayerHold {
            spot: None,
            rest_turn_deg: 90.0,
            rest_side: ViewSide::Back,
        };
        assert_eq!(
            serde_json::to_value(middle).unwrap_or_default(),
            json!({ "spot": null, "rest_turn_deg": 90.0, "rest_side": "back" })
        );
        let picked = LayerHold {
            spot: Some([12.5, -40.0]),
            ..middle
        };
        assert_eq!(
            serde_json::to_value(picked).unwrap_or_default()["spot"],
            json!([12.5, -40.0])
        );
        // Handed back by Apply, as inputs are: camelCase. A pin moved before
        // the dialog's Side counted reads as the rest side.
        let moved: Result<HeldMove, _> = serde_json::from_value(
            json!({ "spot": [12.5, -40.0], "turnDeg": 270.0, "startingFaceId": 4 }),
        );
        assert_eq!(
            moved.ok(),
            Some(HeldMove {
                spot: [12.5, -40.0],
                turn_deg: 270.0,
                starting_face_id: 4,
                side: None,
            })
        );
        let from_the_back: Result<HeldMove, _> = serde_json::from_value(json!({
            "spot": [12.5, -40.0], "turnDeg": 270.0, "startingFaceId": 4, "side": "back"
        }));
        assert_eq!(
            from_the_back.ok().and_then(|moved| moved.side),
            Some(crate::wire::PaperSide::Back)
        );
    }
}
