//! `wasm-bindgen` wrapper around `oristudio-cp`.
//!
//! This is a thin marshaling layer: it (de)serializes `JsValue`s at the edge and
//! delegates all engine work to a `thread_local` [`CpSession`], the shared,
//! UI-agnostic session store. The desktop (Tauri) bridge owns the same
//! `CpSession` behind managed state, so the two stay in lockstep by construction.
//! See `implementation-plans/desktop-native-cp-engine-migration.md`.

use js_sys::{Float64Array, Int32Array, Object, Reflect, Uint8Array, Uint32Array};
use oristudio_cp::folding::{
    DisplayStyle, EstimationOrder, FoldedFigureModel, FoldedFigureRenderOptions,
};
use oristudio_cp::folding3d::Fold3dGivenOrder;
use oristudio_cp::geometry::{LineSegment, Point};
use oristudio_cp::geometry_transport::CompactGeometry;
use oristudio_cp::line_selection::SelectedLines;
use oristudio_cp::session::{CpSession, EngineError, FoldSource, relations_from_flat_pairs};
use oristudio_cp::{CreasePatternCommandPayload, CreasePatternDocument, OperationId};
use serde::Serialize;
use serde::de::DeserializeOwned;
use std::cell::RefCell;
use wasm_bindgen::JsCast;
use wasm_bindgen::prelude::*;

mod cancel;

pub use cancel::cp_set_cancel_buffer;
use cancel::with_fold;

thread_local! {
    static SESSION: RefCell<CpSession> = RefCell::new(CpSession::new());
}

fn with_session<T>(f: impl FnOnce(&CpSession) -> Result<T, EngineError>) -> Result<T, JsValue> {
    SESSION.with(|session| f(&session.borrow()).map_err(engine_error_to_js))
}

fn with_session_mut<T>(
    f: impl FnOnce(&mut CpSession) -> Result<T, EngineError>,
) -> Result<T, JsValue> {
    SESSION.with(|session| f(&mut session.borrow_mut()).map_err(engine_error_to_js))
}

// --- operation catalog ------------------------------------------------------

#[wasm_bindgen]
pub fn cp_operation_descriptors() -> Result<JsValue, JsValue> {
    let descriptors = with_session(|session| Ok(session.operation_descriptors()))?;
    to_js_value(&descriptors)
}

// --- document loading / construction ----------------------------------------

#[wasm_bindgen]
pub fn load_cp(text: &str, title: &str) -> Result<u32, JsValue> {
    with_session_mut(|session| session.load_cp(text, title))
}

#[wasm_bindgen]
pub fn load_fold(text: &str, title: &str) -> Result<u32, JsValue> {
    with_session_mut(|session| session.load_fold(text, title))
}

#[wasm_bindgen]
pub fn load_fold_file(text: &str) -> Result<u32, JsValue> {
    with_session_mut(|session| session.load_fold_file(text))
}

#[wasm_bindgen]
pub fn load_ori(text: &str, accept_unknown_version: bool) -> Result<u32, JsValue> {
    with_session_mut(|session| session.load_ori(text, accept_unknown_version))
}

#[wasm_bindgen]
pub fn load_orh(text: &str) -> Result<u32, JsValue> {
    with_session_mut(|session| session.load_orh(text))
}

/// Encode the document behind `handle` as an unpadded base64url share payload,
/// suitable for a URL fragment (`/edit#c=<payload>`).
///
/// The payload is self-contained: no server round trip, and the fragment is
/// never transmitted. The encoder decodes and verifies its own output before
/// returning, so a value from here always reloads.
#[wasm_bindgen]
pub fn export_share_link(handle: u32) -> Result<String, JsValue> {
    with_session(|session| session.export_share(handle))
}

/// Decode a share payload into a **new** document handle.
///
/// Opening a link never mutates an existing document. Errors carry the codes
/// `share_link_too_new` (the link is from a newer Ori Studio) and
/// `share_link_invalid` (corrupt or truncated), so the UI can tell the user
/// which happened instead of showing one generic failure.
#[wasm_bindgen]
pub fn load_share_link(payload: &str) -> Result<u32, JsValue> {
    with_session_mut(|session| session.load_share(payload))
}

#[wasm_bindgen]
pub fn load_document(document: JsValue) -> Result<u32, JsValue> {
    let document: CreasePatternDocument = from_js(document)?;
    with_session_mut(|session| Ok(session.load_document(document)))
}

// --- document lifecycle / read ----------------------------------------------

/// Replace the document behind an existing handle in place (undo/redo,
/// whole-document edits); keeps the handle stable, unlike [`load_document`].
#[wasm_bindgen]
pub fn restore_document(handle: u32, document: JsValue) -> Result<(), JsValue> {
    let document: CreasePatternDocument = from_js(document)?;
    with_session_mut(|session| session.restore_document(handle, document))
}

#[wasm_bindgen]
pub fn document_snapshot(handle: u32) -> Result<JsValue, JsValue> {
    let document = with_session(|session| session.document_snapshot(handle))?;
    to_js_value(&document)
}

/// Compact, transfer-friendly geometry for the hot render/interaction path. The
/// bulk-geometry fields become typed arrays (each backed by its own transferable
/// `ArrayBuffer`) so the worker can `transfer` rather than structured-clone.
#[wasm_bindgen]
pub fn document_geometry(handle: u32) -> Result<JsValue, JsValue> {
    let compact = with_session(|session| session.document_geometry(handle))?;
    compact_to_js(&compact)
}

/// The document's sheets and which one each line is in (see
/// `oristudio_cp::sheets`), as typed arrays the worker can transfer.
#[wasm_bindgen]
pub fn sheet_index(handle: u32) -> Result<JsValue, JsValue> {
    let index = with_session(|session| session.sheet_index(handle))?;
    let object = Object::new();
    set_f64_array(&object, "bounds", &index.bounds)?;
    set_u32_array(&object, "outlineOffsets", &index.outline_offsets)?;
    set_f64_array(&object, "outlineCoords", &index.outline_coords)?;
    set_u32_array(&object, "lineCounts", &index.line_counts)?;
    set_i32_array(&object, "lineSheet", &index.line_sheet)?;
    Ok(object.into())
}

/// Restore a document in place from the compact geometry produced by
/// [`document_geometry`] (undo/redo). Keeps the handle stable.
#[wasm_bindgen]
pub fn restore_from_compact(handle: u32, value: JsValue) -> Result<(), JsValue> {
    let compact = compact_from_js(&value)?;
    with_session_mut(|session| session.restore_from_compact(handle, &compact))
}

#[wasm_bindgen]
pub fn document_summary(handle: u32) -> Result<JsValue, JsValue> {
    let summary = with_session(|session| session.document_summary(handle))?;
    to_js_value(&summary)
}

#[wasm_bindgen]
pub fn free_document(handle: u32) -> Result<(), JsValue> {
    with_session_mut(|session| session.free_document(handle))
}

// --- editing commands -------------------------------------------------------

#[wasm_bindgen]
pub fn execute_cp_command(
    handle: u32,
    operation: JsValue,
    payload: JsValue,
) -> Result<JsValue, JsValue> {
    let operation: OperationId = from_js(operation)?;
    let payload: CreasePatternCommandPayload = from_js(payload)?;
    let result = with_session_mut(|session| session.execute_command(handle, operation, payload))?;
    to_js_value(&result)
}

#[wasm_bindgen]
pub fn preview_cp_command(
    handle: u32,
    operation: JsValue,
    payload: JsValue,
) -> Result<JsValue, JsValue> {
    let operation: OperationId = from_js(operation)?;
    let payload: CreasePatternCommandPayload = from_js(payload)?;
    let result = with_session(|session| session.preview_command(handle, operation, payload))?;
    to_js_value(&result)
}

/// Run a selection command (`CpSession::execute_selection_command`) and answer
/// `{ result, before, after }`: its command result, and the selected lines
/// before and after it as `{ ids: Uint32Array, values: Int32Array }`.
#[wasm_bindgen]
pub fn execute_cp_selection_command(
    handle: u32,
    operation: JsValue,
    payload: JsValue,
) -> Result<JsValue, JsValue> {
    let operation: OperationId = from_js(operation)?;
    let payload: CreasePatternCommandPayload = from_js(payload)?;
    let outcome =
        with_session_mut(|session| session.execute_selection_command(handle, operation, payload))?;
    let object = Object::new();
    Reflect::set(
        &object,
        &JsValue::from_str("result"),
        &to_js_value(&outcome.result)?,
    )?;
    Reflect::set(
        &object,
        &JsValue::from_str("before"),
        &selected_lines_to_js(&outcome.before)?,
    )?;
    Reflect::set(
        &object,
        &JsValue::from_str("after"),
        &selected_lines_to_js(&outcome.after)?,
    )?;
    Ok(object.into())
}

/// Make `ids` (1-based) the selected lines, each with its value from `values`,
/// and every other line unselected. Answers with the selected lines replaced.
#[wasm_bindgen]
pub fn set_selected_lines(handle: u32, ids: &[u32], values: &[i32]) -> Result<JsValue, JsValue> {
    let lines = SelectedLines {
        ids: ids.to_vec(),
        values: values.to_vec(),
    };
    let replaced = with_session_mut(|session| session.set_selected_lines(handle, &lines))?;
    selected_lines_to_js(&replaced)
}

#[wasm_bindgen]
pub fn insert_line_segments(handle: u32, segments: JsValue) -> Result<u32, JsValue> {
    let segments: Vec<LineSegment> = from_js(segments)?;
    with_session_mut(|session| session.insert_line_segments(handle, &segments))
}

/// Clear the document's selection flags (a non-command mutation with no undo
/// entry) so a UI deselect keeps the kernel selection in sync.
#[wasm_bindgen]
pub fn deselect_all(handle: u32) -> Result<u32, JsValue> {
    with_session_mut(|session| session.deselect_all(handle))
}

/// Ori Studio's batch import: append pre-placed sheets, which must not overlap
/// one another or the document, in one atomic mutation (optionally replacing an
/// untouched starter sheet). Returns each sheet's 1-based line range.
#[wasm_bindgen]
pub fn append_disjoint(
    handle: u32,
    values: js_sys::Array,
    replace_starter: bool,
) -> Result<JsValue, JsValue> {
    let parts = values
        .iter()
        .map(|value| compact_from_js(&value))
        .collect::<Result<Vec<_>, _>>()?;
    let ranges =
        with_session_mut(|session| session.append_disjoint(handle, &parts, replace_starter))?;
    to_js_value(&ranges)
}

/// Oriedita import (add): merge the document behind `imported_handle` into the
/// document behind `handle`. Returns the resulting line-segment count.
#[wasm_bindgen]
pub fn import_add(handle: u32, imported_handle: u32) -> Result<u32, JsValue> {
    with_session_mut(|session| session.import_add(handle, imported_handle))
}

#[wasm_bindgen]
pub fn replace_line_segments(
    handle: u32,
    line_ids: JsValue,
    segments: JsValue,
) -> Result<u32, JsValue> {
    let line_ids: Vec<usize> = from_js(line_ids)?;
    let segments: Vec<LineSegment> = from_js(segments)?;
    with_session_mut(|session| session.replace_line_segments(handle, &line_ids, &segments))
}

// --- export -----------------------------------------------------------------

#[wasm_bindgen]
pub fn export_cp(handle: u32) -> Result<String, JsValue> {
    with_session(|session| session.export_cp(handle))
}

#[wasm_bindgen]
pub fn export_fold(handle: u32) -> Result<String, JsValue> {
    with_session(|session| session.export_fold(handle))
}

/// One sheet's lines (1-based ids) as compact FOLD JSON; see
/// `CpSession::export_fold_lines`.
#[wasm_bindgen]
pub fn export_fold_lines(handle: u32, line_ids: JsValue) -> Result<String, JsValue> {
    let line_ids: Vec<usize> = from_js(line_ids)?;
    with_session(|session| session.export_fold_lines(handle, &line_ids))
}

/// `folded_handles` names the 3D folded figures to write as `foldedForm`
/// frames. Empty is the ordinary case and means "the pattern only".
#[wasm_bindgen]
pub fn export_fold_file(handle: u32, folded_handles: Vec<u32>) -> Result<String, JsValue> {
    with_session(|session| session.export_fold_file(handle, &folded_handles))
}

/// Snap a FOLD crease pattern to exactly flat-foldable geometry (topology and
/// mountain/valley assignments fixed; only coordinates move), returning the
/// exactized FOLD JSON. On any failure — unparseable FOLD, non-square paper, or a
/// solve that can't clear CAMV's flat-foldability bar — the input JSON is
/// returned verbatim, so callers can treat this as a transparent pass-through.
/// `timeout_seconds` bounds the wall-clock solve budget (negative disables it;
/// the solver is also iteration-capped).
#[wasm_bindgen]
pub fn exactize_fold(fold_json: &str, timeout_seconds: f64) -> String {
    let options = oristudio_cp_compiler::ExactSolveOptions {
        timeout_seconds,
        ..Default::default()
    };
    oristudio_cp_compiler::exactize_fold_json(fold_json, options)
}

#[wasm_bindgen]
pub fn export_ori(handle: u32) -> Result<String, JsValue> {
    with_session(|session| session.export_ori(handle))
}

#[wasm_bindgen]
pub fn export_orh(handle: u32) -> Result<String, JsValue> {
    with_session(|session| session.export_orh(handle))
}

/// Replace the kernel document's text elements wholesale. See
/// [`CpSession::set_texts`] for the rich-text/interchange split this serves.
#[wasm_bindgen]
pub fn set_texts(handle: u32, coords: Vec<f64>, texts: Vec<String>) -> Result<(), JsValue> {
    with_session_mut(|session| session.set_texts(handle, &coords, texts))
}

/// Add circles given in the coordinate space of the file the document was loaded
/// from. See [`CpSession::place_circles`] for why the caller states its own
/// bounds instead of pre-transforming.
#[wasm_bindgen]
pub fn place_circles(
    handle: u32,
    source_bounds: Vec<f64>,
    coords: Vec<f64>,
    radii: Vec<f64>,
) -> Result<(), JsValue> {
    with_session_mut(|session| session.place_circles(handle, &source_bounds, &coords, &radii))
}

// --- folding ----------------------------------------------------------------
//
// Every entry point that runs a *search* takes a `run_id` and goes through
// [`with_fold`]; the duplicate entry points below do not, because they copy an
// existing figure rather than fold one. A `run_id` of 0 means "not cancellable",
// which is what every caller passed before this parameter existed.

#[wasm_bindgen]
pub fn folded_figure_fold(
    document_handle: u32,
    starting_face_id: i32,
    order: JsValue,
    model: JsValue,
    run_id: u32,
) -> Result<JsValue, JsValue> {
    let order: EstimationOrder = from_js(order)?;
    let model = folded_figure_model_from_js(model)?;
    let result = with_fold(run_id, |session| {
        session.folded_figure_fold(document_handle, starting_face_id, order, model)
    })?;
    to_js_value(&result)
}

#[wasm_bindgen]
pub fn folded_figure_fold_selected(
    document_handle: u32,
    selected_line_ids: JsValue,
    starting_face_id: i32,
    order: JsValue,
    model: JsValue,
    run_id: u32,
) -> Result<JsValue, JsValue> {
    let selected_line_ids: Vec<usize> = from_js(selected_line_ids)?;
    let order: EstimationOrder = from_js(order)?;
    let model = folded_figure_model_from_js(model)?;
    let result = with_fold(run_id, |session| {
        session.folded_figure_fold_selected(
            document_handle,
            &selected_line_ids,
            starting_face_id,
            order,
            model,
        )
    })?;
    to_js_value(&result)
}

#[wasm_bindgen]
pub fn folded_figure_snapshot(handle: u32) -> Result<JsValue, JsValue> {
    let snapshot = with_session(|session| session.folded_figure_snapshot(handle))?;
    to_js_value(&snapshot)
}

#[wasm_bindgen]
pub fn folded_figure_render_snapshot(
    handle: u32,
    display_style: JsValue,
    options: JsValue,
) -> Result<JsValue, JsValue> {
    let display_style: Option<DisplayStyle> =
        if display_style.is_undefined() || display_style.is_null() {
            None
        } else {
            Some(from_js(display_style)?)
        };
    let options = folded_figure_render_options_from_js(options)?;
    let snapshot = with_session(|session| {
        session.folded_figure_render_snapshot(handle, display_style, options)
    })?;
    to_js_value(&snapshot)
}

/// The flat figure as faces, subface stacks and edge roles, in the render
/// snapshot's coordinates — the export painter's input. `null` when the fold
/// has nothing to draw as paper: no faces, or no solved layer ordering (a
/// fold with no solutions or a contradiction), whatever its display style.
/// Its aux lines are `document_handle`'s as they stand now, or the ones
/// captured at fold time when it is absent.
#[wasm_bindgen]
pub fn folded_figure_paper_scene(
    handle: u32,
    document_handle: Option<u32>,
) -> Result<JsValue, JsValue> {
    let scene = with_session(|session| session.folded_figure_paper_scene(handle, document_handle))?;
    to_js_value(&scene)
}

#[wasm_bindgen]
pub fn folded_figure_set_model(handle: u32, model: JsValue) -> Result<JsValue, JsValue> {
    let model = folded_figure_model_from_js(model)?;
    let snapshot = with_session_mut(|session| session.folded_figure_set_model(handle, model))?;
    to_js_value(&snapshot)
}

#[wasm_bindgen]
pub fn folded_figure_duplicate(handle: u32) -> Result<JsValue, JsValue> {
    let result = with_session_mut(|session| session.folded_figure_duplicate(handle))?;
    to_js_value(&result)
}

#[wasm_bindgen]
pub fn folded_figure_fold_another(handle: u32, run_id: u32) -> Result<JsValue, JsValue> {
    let snapshot = with_fold(run_id, |session| session.folded_figure_fold_another(handle))?;
    to_js_value(&snapshot)
}

#[wasm_bindgen]
pub fn folded_figure_fold_to_case(
    handle: u32,
    objective: u32,
    initial_order: JsValue,
    run_id: u32,
) -> Result<JsValue, JsValue> {
    let initial_order: EstimationOrder = from_js(initial_order)?;
    let result = with_fold(run_id, |session| {
        session.folded_figure_fold_to_case(handle, objective as usize, initial_order)
    })?;
    to_js_value(&result)
}

// --- layer order ------------------------------------------------------------
//
// The Layer order dialog's host entries (`CpSession`'s, Ori Studio native). A
// source is `{ segments, starting_face_id, aux_segments, digest }`; relations
// cross as one flat `Uint32Array` of `[upper, lower]` face pairs.

/// What the flat figure `handle` was folded from: its creases, starting face,
/// aux lines (`document_handle`'s as they stand now, or the ones captured at
/// the fold) and the digest of its faces.
#[wasm_bindgen]
pub fn folded_figure_source(handle: u32, document_handle: Option<u32>) -> Result<JsValue, JsValue> {
    let source = with_session(|session| session.folded_figure_source(handle, document_handle))?;
    to_js_value(&source)
}

/// What `folded_figure_fold_selected` would fold, as a source, before any
/// figure exists.
#[wasm_bindgen]
pub fn fold_source_of_selection(
    document_handle: u32,
    selected_line_ids: JsValue,
    starting_face_id: i32,
) -> Result<JsValue, JsValue> {
    let selected_line_ids: Vec<usize> = from_js(selected_line_ids)?;
    let source = with_session(|session| {
        session.fold_source_of_selection(document_handle, &selected_line_ids, starting_face_id)
    })?;
    to_js_value(&source)
}

/// Which face folding the selection holds still: the face under `spot`
/// (`{ x, y }` in crease-pattern coordinates), or under the middle of the
/// paper being folded when `spot` is `null`, absent or not on that paper:
/// `{ starting_face_id, point, found, ring }`, or `null` when the lines trace
/// no faces. Builds the fold graph, never folds: no `run_id`.
#[wasm_bindgen]
pub fn starting_face_at(
    document_handle: u32,
    selected_line_ids: JsValue,
    spot: JsValue,
) -> Result<JsValue, JsValue> {
    let selected_line_ids: Vec<usize> = from_js(selected_line_ids)?;
    let spot = spot_from_js(spot)?;
    let held = with_session(|session| {
        session.starting_face_at(document_handle, &selected_line_ids, spot)
    })?;
    to_js_value(&held)
}

/// `source` held still by the face under `spot` (as for `starting_face_at`):
/// `{ source, held, other_side }`, `source` re-based on the new face with its
/// digest, or `null` when its creases trace no faces. A source whose digest is
/// not its creases' throws `fold_source_digest_mismatch`.
#[wasm_bindgen]
pub fn fold_source_held_at(source: JsValue, spot: JsValue) -> Result<JsValue, JsValue> {
    let source: FoldSource = from_js(source)?;
    let spot = spot_from_js(spot)?;
    let held = with_session(|session| session.fold_source_held_at(&source, spot))?;
    to_js_value(&held)
}

/// Fold `source` with `relations` given, into a new handle:
/// `{ status: "folded", handle, snapshot }`, or
/// `{ status: "refused", refusal: { code, ... } }`, which leaves no handle.
#[wasm_bindgen]
pub fn folded_figure_fold_with_order(
    source: JsValue,
    relations: &[u32],
    model: JsValue,
    run_id: u32,
) -> Result<JsValue, JsValue> {
    let source: FoldSource = from_js(source)?;
    let relations = relations_from_flat_pairs(relations).map_err(engine_error_to_js)?;
    let model = folded_figure_model_from_js(model)?;
    let result = with_fold(run_id, |session| {
        session.folded_figure_fold_with_order(&source, &relations, model)
    })?;
    to_js_value(&result)
}

/// The digest of the flat figure `handle`'s faces, as its source carries it.
#[wasm_bindgen]
pub fn folded_figure_digest(handle: u32) -> Result<String, JsValue> {
    with_session(|session| session.folded_figure_digest(handle))
}

// --- folding in 3D ----------------------------------------------------------

/// Place, measure and order the selected creases in 3D.
///
/// Returns `{ status: "placed", handle, snapshot, render }` or
/// `{ status: "refused", refusal: { code, ... } }`. A refusal is a **result**,
/// not a thrown error: it must not reach the store's catch path, and it carries
/// structured data the `{ code, message }` error envelope cannot.
#[wasm_bindgen]
pub fn folded_figure_fold_3d(
    document_handle: u32,
    selected_line_ids: JsValue,
    starting_face_id: i32,
    model: JsValue,
    run_id: u32,
) -> Result<JsValue, JsValue> {
    let selected_line_ids: Vec<usize> = from_js(selected_line_ids)?;
    let model = folded_figure_model_from_js(model)?;
    let result = with_fold(run_id, |session| {
        session.folded_figure_fold_3d(document_handle, &selected_line_ids, starting_face_id, model)
    })?;
    to_js_value(&result)
}

/// [`folded_figure_fold_3d`] with the layer order the creases came with,
/// `{ faces: [[x, y], …], orders: [[f, g, s], …] }`, drawn rather than
/// searched for. Same result shape; an order that does not fit the creases
/// throws `fold_3d_given_order`, and one too large for the figure to keep
/// `fold_3d_given_order_too_large`. The snapshot carries the order as one
/// compact JSON string.
#[wasm_bindgen]
pub fn folded_figure_fold_3d_with_order(
    document_handle: u32,
    selected_line_ids: JsValue,
    starting_face_id: i32,
    order: JsValue,
    model: JsValue,
    run_id: u32,
) -> Result<JsValue, JsValue> {
    let selected_line_ids: Vec<usize> = from_js(selected_line_ids)?;
    let order: Fold3dGivenOrder = from_js(order)?;
    let model = folded_figure_model_from_js(model)?;
    let result = with_fold(run_id, |session| {
        session.folded_figure_fold_3d_with_order(
            document_handle,
            &selected_line_ids,
            starting_face_id,
            order,
            model,
        )
    })?;
    to_js_value(&result)
}

#[wasm_bindgen]
pub fn folded_figure_3d_fold_another(handle: u32, run_id: u32) -> Result<JsValue, JsValue> {
    let result = with_fold(run_id, |session| {
        session.folded_figure_3d_fold_another(handle)
    })?;
    to_js_value(&result)
}

/// `document_handle`'s aux lines as they stand now, carried onto the 3D
/// figure `handle`: `{ faces, points }`, one face and six coordinates per
/// piece, in the render model's coordinates.
#[wasm_bindgen]
pub fn folded_figure_3d_aux_lines(handle: u32, document_handle: u32) -> Result<JsValue, JsValue> {
    let lines =
        with_session(|session| session.folded_figure_3d_aux_lines(handle, document_handle))?;
    to_js_value(&lines)
}

#[wasm_bindgen]
pub fn folded_figure_3d_duplicate(handle: u32) -> Result<JsValue, JsValue> {
    let result = with_session_mut(|session| session.folded_figure_3d_duplicate(handle))?;
    to_js_value(&result)
}

#[wasm_bindgen]
pub fn free_folded_figure(handle: u32) -> Result<(), JsValue> {
    with_session_mut(|session| session.free_folded_figure(handle))
}

// --- marshaling helpers -----------------------------------------------------

fn from_js<T: DeserializeOwned>(value: JsValue) -> Result<T, JsValue> {
    serde_wasm_bindgen::from_value(value).map_err(to_js_value_error)
}

/// A spot on the paper, or none for `null` and `undefined`.
fn spot_from_js(spot: JsValue) -> Result<Option<Point>, JsValue> {
    if spot.is_undefined() || spot.is_null() {
        Ok(None)
    } else {
        from_js(spot).map(Some)
    }
}

fn folded_figure_model_from_js(model: JsValue) -> Result<FoldedFigureModel, JsValue> {
    if model.is_undefined() || model.is_null() {
        Ok(FoldedFigureModel::default())
    } else {
        from_js(model)
    }
}

fn folded_figure_render_options_from_js(
    options: JsValue,
) -> Result<FoldedFigureRenderOptions, JsValue> {
    if options.is_undefined() || options.is_null() {
        Ok(FoldedFigureRenderOptions::default())
    } else {
        from_js(options)
    }
}

fn engine_error_to_js(error: EngineError) -> JsValue {
    serde_wasm_bindgen::to_value(&error).unwrap_or_else(|_| JsValue::from_str(&error.message))
}

fn js_error(code: &'static str, message: impl Into<String>) -> JsValue {
    engine_error_to_js(EngineError::new(code, message))
}

fn to_js_value_error(error: impl std::fmt::Display) -> JsValue {
    js_error("js_value", error.to_string())
}

fn to_js_value(value: &impl Serialize) -> Result<JsValue, JsValue> {
    let serializer = serde_wasm_bindgen::Serializer::json_compatible();
    value.serialize(&serializer).map_err(to_js_value_error)
}

fn set_f64_array(target: &Object, key: &str, data: &[f64]) -> Result<(), JsValue> {
    let array = Float64Array::from(data);
    Reflect::set(target, &JsValue::from_str(key), array.as_ref()).map(|_| ())
}

fn set_i32_array(target: &Object, key: &str, data: &[i32]) -> Result<(), JsValue> {
    let array = Int32Array::from(data);
    Reflect::set(target, &JsValue::from_str(key), array.as_ref()).map(|_| ())
}

fn set_u8_array(target: &Object, key: &str, data: &[u8]) -> Result<(), JsValue> {
    let array = Uint8Array::from(data);
    Reflect::set(target, &JsValue::from_str(key), array.as_ref()).map(|_| ())
}

fn set_u32_array(target: &Object, key: &str, data: &[u32]) -> Result<(), JsValue> {
    let array = Uint32Array::from(data);
    Reflect::set(target, &JsValue::from_str(key), array.as_ref()).map(|_| ())
}

fn selected_lines_to_js(lines: &SelectedLines) -> Result<JsValue, JsValue> {
    let object = Object::new();
    set_u32_array(&object, "ids", &lines.ids)?;
    set_i32_array(&object, "values", &lines.values)?;
    Ok(object.into())
}

fn compact_to_js(compact: &CompactGeometry) -> Result<JsValue, JsValue> {
    let object = Object::new();
    set_f64_array(&object, "segEndpoints", &compact.seg_endpoints)?;
    set_i32_array(&object, "segAttr", &compact.seg_attr)?;
    set_u8_array(&object, "segCustomColor", &compact.seg_custom_color)?;
    set_u32_array(&object, "segFoldMagnitude", &compact.seg_fold_magnitude)?;
    set_f64_array(&object, "auxEndpoints", &compact.aux_endpoints)?;
    set_i32_array(&object, "auxAttr", &compact.aux_attr)?;
    set_u8_array(&object, "auxCustomColor", &compact.aux_custom_color)?;
    set_f64_array(&object, "pointCoords", &compact.point_coords)?;
    set_f64_array(&object, "circleData", &compact.circle_data)?;
    set_i32_array(&object, "circleAttr", &compact.circle_attr)?;
    set_u8_array(&object, "circleCustomColor", &compact.circle_custom_color)?;
    Reflect::set(
        &object,
        &JsValue::from_str("tail"),
        &to_js_value(&compact.tail)?,
    )?;
    Ok(object.into())
}

fn get_f64_array(value: &JsValue, key: &str) -> Result<Vec<f64>, JsValue> {
    Reflect::get(value, &JsValue::from_str(key))?
        .dyn_into::<Float64Array>()
        .map(|array| array.to_vec())
        .map_err(|_| js_error("invalid_input", format!("`{key}` must be a Float64Array")))
}

fn get_i32_array(value: &JsValue, key: &str) -> Result<Vec<i32>, JsValue> {
    Reflect::get(value, &JsValue::from_str(key))?
        .dyn_into::<Int32Array>()
        .map(|array| array.to_vec())
        .map_err(|_| js_error("invalid_input", format!("`{key}` must be an Int32Array")))
}

fn get_u8_array(value: &JsValue, key: &str) -> Result<Vec<u8>, JsValue> {
    Reflect::get(value, &JsValue::from_str(key))?
        .dyn_into::<Uint8Array>()
        .map(|array| array.to_vec())
        .map_err(|_| js_error("invalid_input", format!("`{key}` must be a Uint8Array")))
}

/// Absent decodes to empty, which means "every segment is classic". Keeping this
/// tolerant lets an older frontend bundle talk to a newer kernel without
/// erroring; it simply sees no fold angles.
fn get_u32_array(value: &JsValue, key: &str) -> Result<Vec<u32>, JsValue> {
    let raw = Reflect::get(value, &JsValue::from_str(key))?;
    if raw.is_undefined() || raw.is_null() {
        return Ok(Vec::new());
    }
    raw.dyn_into::<Uint32Array>()
        .map(|array| array.to_vec())
        .map_err(|_| js_error("invalid_input", format!("`{key}` must be a Uint32Array")))
}

fn compact_from_js(value: &JsValue) -> Result<CompactGeometry, JsValue> {
    let tail = serde_wasm_bindgen::from_value(Reflect::get(value, &JsValue::from_str("tail"))?)
        .map_err(to_js_value_error)?;
    Ok(CompactGeometry {
        seg_endpoints: get_f64_array(value, "segEndpoints")?,
        seg_attr: get_i32_array(value, "segAttr")?,
        seg_custom_color: get_u8_array(value, "segCustomColor")?,
        seg_fold_magnitude: get_u32_array(value, "segFoldMagnitude")?,
        aux_endpoints: get_f64_array(value, "auxEndpoints")?,
        aux_attr: get_i32_array(value, "auxAttr")?,
        aux_custom_color: get_u8_array(value, "auxCustomColor")?,
        point_coords: get_f64_array(value, "pointCoords")?,
        circle_data: get_f64_array(value, "circleData")?,
        circle_attr: get_i32_array(value, "circleAttr")?,
        circle_custom_color: get_u8_array(value, "circleCustomColor")?,
        tail,
    })
}
