//! Import CP, Send to Edit and the FOLD export: everything Fold hands to or
//! takes from the CP kernel's world (plan D1, D10, D16).
//!
//! The kernel is linked here (`oristudio-fold`'s `kernel` feature) and used
//! only at the edge, through its own loaders and writers ([`kernel`]):
//!
//! - **Import CP** ([`imports`]): a `.cp`, `.fold`, `.ori` or `.orh` file is
//!   read by the kernel's loader, written once by its FOLD writer as the
//!   step's `cpJson`, and that text — never the file — is what the engine
//!   imports, against an empty sequence or after a state. Its layer order is
//!   completed from its letters as a true ‹ n of m ›, within a budget, and
//!   held under an import handle until an order is picked. Picking lands the
//!   `cp-jump` op it returns *by replaying it* ([`jump::land`], what
//!   `Bridge::apply` does with every stored `cp-jump`), so a step is
//!   committed exactly as every later replay will land it.
//!   With several orders, a held import can instead open onto the Layer
//!   order dialog (`implementation-plans/layer-order-dialog.md`, row H10):
//!   the dialog analyses the stored pattern as Edit folds it, its faces
//!   matched with the import's one for one
//!   (`oristudio_fold::steer::ImportedFaces`), and the order its Apply chose
//!   comes back as the import's seeds and lands as a pick's does.
//! - **Start from Edit's folded figure** ([`figure`]): the kernel's folded
//!   paper scene — what Edit's folded figure exposes on the web — gives the
//!   faces on the sheet and Oriedita's stacking, which decide the order.
//! - **Adjust order** ([`reorder`]): the Layer order dialog opened on a
//!   held state's own crease pattern, its faces matched with the state's
//!   across its flat creases, and the `adjust-order` step Apply lands — the
//!   state's paper as it is, with the order chosen — replayed as it is
//!   stored (`implementation-plans/fold-adjust-order.md`).
//! - **Add constraints…** ([`fold_order`]): the Layer order dialog opened on
//!   the order a fold's chooser previews, the state it lands matched as
//!   Adjust order matches one, with every pair the fold has decided held, so
//!   it offers only the pairs the step's completion leaves to choose; Apply
//!   comes back as that completion, chosen again
//!   (`implementation-plans/fold-order-constraints.md`).
//! - **Collapse** ([`collapse`]): a held state's own crease pattern with some
//!   of its creases' letters changed, imported after it and held as an
//!   import is, so its ‹ n of m › is an import's; the `collapse` step stores
//!   the stretches it changed and the order, and is derived from its parent
//!   again on every replay (`implementation-plans/fold-collapse-existing-creases.md`).
//! - **Send to Edit and the FOLD export** ([`export`]): `fold_cp_to_edit_model`
//!   through the kernel's FOLD writer, as Edit opens it; and a path's states
//!   as one FOLD file (`oristudio_fold::fold_file`).
//!
//! [`bindings`] puts these on `FoldEngine`.
//!
//! # The `cp-jump` op (plan D16)
//!
//! `{ kind: 'cp-jump', cpJson, orderJson, origin }`, a snapshot:
//!
//! - **`cpJson`** is the imported crease pattern as the kernel's FOLD writer
//!   writes its model — creases only, without the arrays its FOLD reader does
//!   not use for them — so the bridge reloads it with the kernel's reader and
//!   no file ([`kernel::cp_json`]). FOLD rather than the kernel model's own
//!   serde shape: FOLD is a published, versioned format that Edit and every
//!   FOLD tool read, where the model's serde is an internal shape about
//!   seven times the size (`tests/io.rs`).
//! - **`orderJson`** is the chosen order, every face named by an interior
//!   sheet-point witness, as FOLD `faceOrders` triples
//!   ([`oristudio_fold::WitnessOrder`]).
//! - **`origin`** is a closed enum, never a file name ([`CpOrigin`]).
//! - **`turnDeg`**, when the Layer order dialog's Rotate turned the import:
//!   how far its view turns from the step it lands after.
//! - **`heldAt`**, when the pattern landed on the flat sheet holding a spot
//!   picked in Edit (`implementation-plans/hold-still-face.md`, build
//!   decision 12): that point in the sheet frame, whose face every replay
//!   holds still in place of the face under the sheet's middle.
//!
//! A stored `cp-jump` lands only when its pattern still imports after its
//! parent and its witnesses still decide one order; otherwise it is refused
//! (`import_*`) and the replay marks the step broken.
//!
//! Refusals are values with stable codes and no sentence ([`IoRefusal`]);
//! only a caller's mistake, or a defect, throws ([`IoCallError`]).

pub mod bindings;
pub mod collapse;
pub mod export;
pub mod figure;
pub mod fold_order;
pub mod imports;
pub mod jump;
pub mod kernel;
pub mod reorder;
pub mod wire;

pub use export::{export_fold, send_spatial_to_edit, send_to_edit, send_to_edit_text};
pub use figure::{EditFigure, import_figure, read_figure};
pub use imports::{Imports, SEARCH_3D_BUDGET_MS, starting_sheet};
pub use jump::land;
pub use wire::{
    AdjustOrder, AdoptedPaper, CarriedOrders, Collapse, ComponentCount, CpFile, CpFormat, CpJump,
    CpOrigin, Exported, FigureGap, FoldOrderOpening, FoldOrderPicked, HeldMove, IoCallError,
    IoRefusal, JumpOp, Landed, LayerHold, LayerOpening, Limits, Opened, OpenedHeld, OpenedSpatial,
    ReorderOp, Reordered, SentFolded, SentToEdit, SheetFound, StoredField, Target,
};
