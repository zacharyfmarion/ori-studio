//! FOLD export of a fold sequence (plan D10, Phase 2 "FOLD export"), behind
//! the `kernel` feature.
//!
//! One file per path through the step tree, `file_classes: ["diagrams",
//! "singleModel"]`:
//!
//! - **Frame 0, the root,** is the path's final crease pattern as the kernel's
//!   own FOLD writer writes it from Send to Edit's conversion
//!   ([`fold_cp_to_model`], or [`spatial_cp_to_model`] when the path ends on
//!   a 3D state, its open creases at their angles): Oriedita model space,
//!   precreases as `U` plus the `oristudio:edges_fold_direction_hint`
//!   extension, and crease marks (partial creases) as auxiliary lines, `F`
//!   with the aux colour in `oristudio:edges_line_colors`, as the kernel
//!   writes every aux line. Edit opens it exactly as it opens Send to Edit,
//!   and keeps the step frames when it saves the file again: only frames
//!   carrying the 3D writer's marker are regenerated
//!   (`append_folded_form_frames`).
//! - **One `foldedForm` frame per state**, in `file_frames`, in path order
//!   ([`step_frame`]): the state's own crease pattern, folded. Vertices sit at
//!   their images as the viewer sees them (the view applied, so a turned-over
//!   step is mirrored), `edges_assignment` has `F` for an unfolded crease,
//!   `faceOrders` is FOLD's convention through `oristudio-layer-order`, and
//!   each face's sheet → folded matrix is under [`FACES_MATRIX_KEY`] in
//!   Beloch's `beloch:faces_matrix` layout, so a reader that takes each frame
//!   by itself reads Beloch's goldens and these files alike.
//!   [`FOLD_STEP_MARKER`] marks the frame as ours and records the step and
//!   the view, with a 3D state's tilt only when it has one. A step frame
//!   carries no crease marks: they are no edges of its folded form, and the
//!   root holds the last state's.
//! - **A 3D state's frame** ([`spatial_step_frame`]) is written in the 3D
//!   folded-form writer's conventions (`folding3d/interchange.rs`;
//!   `implementation-plans/fold-3d-folds.md`, "Downstream", "FOLD export"):
//!   `3D` and never `nonSelfIntersecting` among its attributes, `[x, y, z]`
//!   vertices, each crease's signed angle in `edges_foldAngle` (valley
//!   positive, short of ±180° where it stands open), `faceOrders` for the
//!   pairs that lie in one plane and overlap, and no others, each face's
//!   sheet → folded rigid motion as a 3×4 matrix under
//!   [`FACES_MATRIX_3D_KEY`], and the marker at schema
//!   [`FOLD_STEP_FRAME_3D_SCHEMA_VERSION`]. Its topology, numbering and view
//!   are a flat frame's (see "A 3D state's frame" below).
//!
//! # Two frames of reference, mirror images
//!
//! A step frame is in the engine's frames, not the root's. Its coordinates
//! are the unit sheet frame, y up, with the view applied, and its matrices map
//! sheet coordinates (the unit sheet frame, y up) into them. The root is in
//! Oriedita's model space, y down, at the kernel's scale
//! ([`KernelFrame`](crate::kernel::KernelFrame)), where the kernel's writer
//! puts every pattern, so its faces wind clockwise there; a front-up face of
//! a step frame winds counter-clockwise.
//!
//! So the root and the step frames are mirror images of each other: a viewer
//! that draws the root's crease pattern beside a flat step of the same paper
//! shows one mirrored against the other.
//! [`KernelFrame::to_model`](crate::kernel::KernelFrame::to_model) takes a
//! flat frame's coordinates onto the root's. A reader that takes each frame
//! by itself — paper polygons from the frame's own coordinates and inverse
//! matrices, as `crates/oracle-tests/tests/beloch_frames.rs` reads Beloch's
//! files — reads every frame right; one that applies the matrices to the
//! root's coordinates, or matches a frame's faces to the root's by position,
//! must map through the kernel frame first. The `faceOrders` triples do not
//! depend on the choice: mirroring a whole frame shows the same state from
//! behind, which inverts every "above" and every orientation together.
//!
//! A step frame does not inherit (`frame_inherit: false`): every state has
//! its own topology, and the root's per-edge arrays are numbered by the
//! kernel's.
//!
//! The conventions are the 3D folded-form writer's (`interchange.rs`), whose
//! code is not shared because it builds from a 3D placement: `frame_parent:
//! 0`, a marker key, and the size cap with its types. Here the cap is held
//! against the whole file, the sum over every frame, since a long sequence of
//! modest frames weighs what one wide frame does.
//!
//! # A 3D state's frame
//!
//! The frame of a 3D state is numbered as a flat state's is: one vertex per
//! crease-pattern vertex, one edge per crease and one face per face, in the
//! state's own order, so a reader matches a 3D frame to the flat frames
//! beside it by index. Coordinates are the model frame of
//! [`crate::spatial`] (the unit sheet frame, y up, z toward the viewer of an
//! unturned view) seen from the state's home camera: the view, a 2D isometry,
//! acts as the rigid motion of the model it describes ([`Pose::embed`]), so a
//! turned-over 3D state is turned over about the display axis rather than
//! mirrored, and paper lying on the table sits where a flat frame of the same
//! view puts it. A state turned in 3D adds its tilt after the view
//! ([`crate::spatial::SpatialParts::home`]), so the frame shows the model as
//! that step shows it; the marker records the tilt, row-major in the model
//! frame, and writes no `tilt` key for a state without one, so every frame
//! an earlier build wrote is written again byte for byte. Each vertex is
//! where the lowest-indexed face carrying it
//! places it, as the 3D writer welds (`interchange.rs`, "One position per
//! vertex"): Edit's placement agrees between faces to within the gate's
//! tolerance, and a chosen image is a real placed point.
//!
//! Rings stay counter-clockwise on the sheet, so a face's right-hand normal
//! in the frame is the image of its front, the third column of its matrix,
//! which is what `faceOrders` is signed against: `[f, g, +1]` exactly when
//! `f` lies on `g`'s front side ([`crate::spatial::SideOrder`]). A side
//! belongs to the paper, so the triples do not depend on the view.

use oristudio_cp::folding3d::interchange::{
    FOLDED_FORM_MAX_ELEMENTS, FoldedFormSize, FoldedFormTooLarge,
};
use oristudio_cp::io::IoError;
use oristudio_cp::io::fold::{export_fold_document, export_fold_file_json, export_folded_frames};
use oristudio_cp::model::CreasePatternModel;
use oristudio_layer_order::{LayerOrder, LayerOrderError};
use serde_json::{Value, json};
use thiserror::Error;
use treemaker_fold::{Assignment, FoldDocument};

use crate::isometry::Isometry;
use crate::kernel::{fold_cp_to_model, spatial_cp_to_model};
use crate::pattern::{CreaseKind, FaceId, Letter};
use crate::reversal::StateRef;
use crate::spatial::{Pose, SpatialState, Vec3, degrees_of, signed_units};
use crate::state::State;
use crate::view::HomeView;

/// Marks a step frame this engine wrote: `{schema, step, view}`.
pub const FOLD_STEP_MARKER: &str = "oristudio:fold-step";

/// The current step-frame layout of a flat state.
pub const FOLD_STEP_FRAME_SCHEMA_VERSION: u32 = 1;

/// The step-frame layout of a 3D state ([`spatial_step_frame`]): `3D`
/// coordinates and [`FACES_MATRIX_3D_KEY`] in place of [`FACES_MATRIX_KEY`].
pub const FOLD_STEP_FRAME_3D_SCHEMA_VERSION: u32 = 2;

/// Per face, in `faces_vertices` order, its sheet → folded isometry as
/// `[m00, m01, m10, m11, tx, ty]` (`x' = m00 x + m01 y + tx`,
/// `y' = m10 x + m11 y + ty`): Beloch's `beloch:faces_matrix` layout.
pub const FACES_MATRIX_KEY: &str = "oristudio:faces_matrix";

/// A 3D state's frame's matrices: per face, in `faces_vertices` order, its
/// sheet → folded rigid motion as the 3×4 matrix `[R | t]`, row by row,
/// `[r00, r01, r02, tx, r10, r11, r12, ty, r20, r21, r22, tz]`
/// (`x' = r00 x + r01 y + r02 z + tx`, and so on), a sheet point at `z = 0`.
/// Its third column is the face's front, the normal its ring winds about.
pub const FACES_MATRIX_3D_KEY: &str = "oristudio:faces_matrix3d";

/// The file's classes: a sequence of steps of one model.
pub const FILE_CLASSES: [&str; 2] = ["diagrams", "singleModel"];

const FILE_CREATOR: &str = "Ori Studio (Fold)";

/// What every step frame is. `nonSelfIntersecting` is claimed because the
/// gate every state passed checks the complete facewise constraint set (the
/// 3D writer cannot claim it: its crossing test is sound but not complete).
const STEP_FRAME_ATTRIBUTES: [&str; 5] = [
    "2D",
    "manifold",
    "orientable",
    "convexFaces",
    "nonSelfIntersecting",
];

/// What a 3D state's frame is: the paper's own facts, as a flat frame claims
/// them, in three dimensions. Never `nonSelfIntersecting`, as the 3D writer
/// never claims it (`interchange.rs`, "What crosses").
const SPATIAL_STEP_FRAME_ATTRIBUTES: [&str; 4] = ["3D", "manifold", "orientable", "convexFaces"];

/// Why a sequence cannot be exported.
#[derive(Debug, Error)]
pub enum FoldExportError {
    #[error("a FOLD export needs at least one state")]
    EmptyPath,
    #[error(transparent)]
    TooLarge(#[from] FoldedFormTooLarge),
    #[error("the layer order cannot be written as faceOrders: {0}")]
    FaceOrders(#[from] LayerOrderError),
    #[error("the FOLD text cannot be written: {0}")]
    Text(#[from] IoError),
}

impl FoldExportError {
    /// The stable snake_case code the bridge and the UI use.
    pub fn code(&self) -> &'static str {
        match self {
            FoldExportError::EmptyPath => "fold_export_empty",
            FoldExportError::TooLarge(_) => "fold_export_too_large",
            FoldExportError::FaceOrders(_) => "fold_export_face_orders",
            FoldExportError::Text(_) => "fold_export_text",
        }
    }
}

/// The FOLD file of a path of flat states: [`export_fold_path`] of each.
pub fn export_fold_sequence(
    path: &[State],
    title: Option<&str>,
) -> Result<FoldDocument, FoldExportError> {
    export_fold_path(&flat_path(path), title)
}

/// [`export_fold_sequence`] with the cap supplied
/// ([`export_fold_path_with_cap`]).
pub fn export_fold_sequence_with_cap(
    path: &[State],
    title: Option<&str>,
    cap: usize,
) -> Result<FoldDocument, FoldExportError> {
    export_fold_path_with_cap(&flat_path(path), title, cap)
}

/// [`export_fold_sequence`] as text, through the kernel's FOLD file writer.
pub fn export_fold_sequence_json(
    path: &[State],
    title: Option<&str>,
) -> Result<String, FoldExportError> {
    export_fold_path_json(&flat_path(path), title)
}

fn flat_path(path: &[State]) -> Vec<StateRef<'_>> {
    path.iter().map(StateRef::Flat).collect()
}

/// The FOLD file of a path: the states from the first step shown to the last,
/// flat or 3D, the last one's crease pattern as the root. Refused when the
/// whole file would exceed [`FOLDED_FORM_MAX_ELEMENTS`].
pub fn export_fold_path(
    path: &[StateRef<'_>],
    title: Option<&str>,
) -> Result<FoldDocument, FoldExportError> {
    export_fold_path_with_cap(path, title, FOLDED_FORM_MAX_ELEMENTS)
}

/// [`export_fold_path`] with the cap supplied: the shipped cap is never
/// reached by a real sequence, so this is how the refusal is tested.
///
/// The size is counted before any step frame is built: the root (which the
/// kernel's writer has to build to be counted) plus [`step_frame_size`] or
/// [`spatial_step_frame_size`] of every state.
pub fn export_fold_path_with_cap(
    path: &[StateRef<'_>],
    title: Option<&str>,
    cap: usize,
) -> Result<FoldDocument, FoldExportError> {
    let &last = path.last().ok_or(FoldExportError::EmptyPath)?;
    let mut root = export_fold_document(&root_model(last), title.map(str::to_owned));
    let size = path
        .iter()
        .map(|&state| frame_size_of(state))
        .fold(frame_size(&root), plus);
    if size.elements() > cap {
        return Err(FoldedFormTooLarge { size, cap }.into());
    }
    let frames = path
        .iter()
        .map(|&state| frame_of(state))
        .collect::<Result<Vec<_>, _>>()?;
    root.file_title = title.map(str::to_owned);
    root.file_creator = Some(FILE_CREATOR.to_string());
    root.frame_classes = vec!["creasePattern".to_string()];
    root.extra
        .insert("file_classes".to_string(), json!(FILE_CLASSES));
    export_folded_frames(&mut root, frames);
    Ok(root)
}

/// [`export_fold_path`] as text, through the kernel's FOLD file writer.
pub fn export_fold_path_json(
    path: &[StateRef<'_>],
    title: Option<&str>,
) -> Result<String, FoldExportError> {
    Ok(export_fold_file_json(&export_fold_path(path, title)?)?)
}

/// The root's crease pattern: what Send to Edit hands over for the state.
fn root_model(state: StateRef<'_>) -> CreasePatternModel {
    match state {
        StateRef::Flat(state) => fold_cp_to_model(state),
        StateRef::Spatial(state) => spatial_cp_to_model(state.parts()),
    }
}

fn frame_of(state: StateRef<'_>) -> Result<FoldDocument, FoldExportError> {
    match state {
        StateRef::Flat(state) => step_frame(state),
        StateRef::Spatial(state) => spatial_step_frame(state),
    }
}

fn frame_size_of(state: StateRef<'_>) -> FoldedFormSize {
    match state {
        StateRef::Flat(state) => step_frame_size(state),
        StateRef::Spatial(state) => spatial_step_frame_size(state),
    }
}

/// One state as a flat `foldedForm` frame (see the module docs).
pub fn step_frame(state: &State) -> Result<FoldDocument, FoldExportError> {
    let view = state.view().transform();
    let geometry = state.geometry();
    let coords = geometry
        .vertex_images
        .iter()
        .map(|&p| view.apply(p).to_vec())
        .collect();
    let edges = state
        .creases()
        .iter()
        .map(|c| c.vertices.map(|v| v.index()))
        .collect();
    let mut frame = FoldDocument::new(coords, edges);
    frame.file_spec = None;
    frame.frame_classes = vec!["foldedForm".to_string()];
    frame.frame_parent = Some(0);
    // Not `true`: see the module docs.
    frame.frame_inherit = Some(false);
    frame.edges_assignment = state.creases().iter().map(|c| assignment(c.kind)).collect();
    frame.edges_fold_angle = state
        .creases()
        .iter()
        .map(|c| Some(fold_angle(c.kind)))
        .collect();
    // Rings are counter-clockwise on the sheet, so under each face's matrix
    // the right-hand normal is +z exactly when the viewer sees its front: the
    // normal `faceOrders` is signed against.
    frame.faces_vertices = state
        .faces()
        .iter()
        .map(|f| f.ring.iter().map(|v| v.index()).collect())
        .collect();
    frame.face_orders = fold_face_orders(state, state.order())?;
    let matrices: Vec<Value> = geometry
        .isometries
        .iter()
        .map(|t| Value::from(beloch_layout(&view.after(t)).to_vec()))
        .collect();
    frame
        .extra
        .insert("frame_attributes".to_string(), json!(STEP_FRAME_ATTRIBUTES));
    frame
        .extra
        .insert(FACES_MATRIX_KEY.to_string(), Value::Array(matrices));
    frame.extra.insert(
        FOLD_STEP_MARKER.to_string(),
        marker(
            FOLD_STEP_FRAME_SCHEMA_VERSION,
            state.step(),
            &state.view().into(),
        ),
    );
    Ok(frame)
}

/// One 3D state as a `foldedForm` frame (see "A 3D state's frame" in the
/// module docs).
pub fn spatial_step_frame(state: &SpatialState) -> Result<FoldDocument, FoldExportError> {
    let parts = state.parts();
    let camera = parts.home();
    let placed: Vec<Pose> = state
        .poses()
        .iter()
        .map(|pose| camera.compose(pose))
        .collect();
    let mut images: Vec<Option<Vec3>> = vec![None; parts.vertices.len()];
    for (face, pose) in parts.faces.iter().zip(&placed) {
        for v in &face.ring {
            if let Some(image @ None) = images.get_mut(v.index()) {
                *image = Some(pose.apply2(parts.vertices[v.index()]));
            }
        }
    }
    // Every vertex is on some face (the gate's sheet checks), so every one
    // has an image, as a flat state's does.
    let coords = images
        .into_iter()
        .map(|p| p.unwrap_or([f64::NAN; 3]).to_vec())
        .collect();
    let edges = parts
        .creases
        .iter()
        .map(|c| c.vertices.map(|v| v.index()))
        .collect();
    let mut frame = FoldDocument::new(coords, edges);
    frame.file_spec = None;
    frame.frame_classes = vec!["foldedForm".to_string()];
    frame.frame_parent = Some(0);
    // Not `true`: see the module docs.
    frame.frame_inherit = Some(false);
    frame.edges_assignment = parts.creases.iter().map(|c| assignment(c.kind)).collect();
    // FOLD's sign, valley positive; a border is 0, as in a flat frame.
    frame.edges_fold_angle = parts
        .creases
        .iter()
        .map(|c| Some(signed_units(c, &parts.open).map_or(0.0, degrees_of)))
        .collect();
    frame.faces_vertices = parts
        .faces
        .iter()
        .map(|f| f.ring.iter().map(|v| v.index()).collect())
        .collect();
    frame.face_orders = spatial_face_orders(state)?;
    let matrices: Vec<Value> = placed
        .iter()
        .map(|pose| Value::from(rigid_layout(pose).to_vec()))
        .collect();
    frame.extra.insert(
        "frame_attributes".to_string(),
        json!(SPATIAL_STEP_FRAME_ATTRIBUTES),
    );
    frame
        .extra
        .insert(FACES_MATRIX_3D_KEY.to_string(), Value::Array(matrices));
    frame.extra.insert(
        FOLD_STEP_MARKER.to_string(),
        marker(
            FOLD_STEP_FRAME_3D_SCHEMA_VERSION,
            parts.step,
            &parts.home_view(),
        ),
    );
    Ok(frame)
}

/// What [`spatial_step_frame`] emits, in the units the cap is stated in.
pub fn spatial_step_frame_size(state: &SpatialState) -> FoldedFormSize {
    let parts = state.parts();
    FoldedFormSize {
        vertices: parts.vertices.len(),
        face_ring_entries: parts.faces.iter().map(|f| f.ring.len()).sum(),
        face_orders: parts.order.len(),
    }
}

/// A 3D state's sides as FOLD `faceOrders`, faces named by their position in
/// `faces_vertices`: `[lo, hi, +1]` when `lo` lies on `hi`'s front side,
/// `-1` on its back. Every pair the state holds lies in one plane (its
/// gate's validity 5), so these are coplanar pairs only.
pub fn spatial_face_orders(state: &SpatialState) -> Result<Vec<[i64; 3]>, LayerOrderError> {
    let parts = state.parts();
    let position = |index: usize, id: FaceId| {
        parts
            .face_position(id)
            .map(|p| p as i64)
            .ok_or(LayerOrderError::InvalidFaceOrder {
                index,
                reason: "a face is not in the state",
            })
    };
    parts
        .order
        .pairs()
        .enumerate()
        .map(|(index, (pair, lo_on_hi_front))| {
            let s = if lo_on_hi_front { 1 } else { -1 };
            Ok([position(index, pair.lo())?, position(index, pair.hi())?, s])
        })
        .collect()
}

/// The marker of a step frame: its layout, its step and its view, the view
/// written as the scene's wire writes it ([`HomeView`]): `tilt` only when the
/// state has one.
fn marker(schema: u32, step: u32, view: &HomeView) -> Value {
    json!({
        "schema": schema,
        "step": step,
        "view": view,
    })
}

/// What [`step_frame`] emits, in the units the cap is stated in.
pub fn step_frame_size(state: &State) -> FoldedFormSize {
    FoldedFormSize {
        vertices: state.vertices().len(),
        face_ring_entries: state.faces().iter().map(|f| f.ring.len()).sum(),
        face_orders: state
            .order()
            .pairs()
            .filter(|(_, lo_above)| lo_above.is_some())
            .count(),
    }
}

/// Whether a frame was written by [`step_frame`].
pub fn is_step_frame(frame: &FoldDocument) -> bool {
    frame.extra.contains_key(FOLD_STEP_MARKER)
}

fn frame_size(frame: &FoldDocument) -> FoldedFormSize {
    FoldedFormSize {
        vertices: frame.vertices_coords.len(),
        face_ring_entries: frame.faces_vertices.iter().map(Vec::len).sum(),
        face_orders: frame.face_orders.len(),
    }
}

fn plus(a: FoldedFormSize, b: FoldedFormSize) -> FoldedFormSize {
    FoldedFormSize {
        vertices: a.vertices + b.vertices,
        face_ring_entries: a.face_ring_entries + b.face_ring_entries,
        face_orders: a.face_orders + b.face_orders,
    }
}

fn assignment(kind: CreaseKind) -> Assignment {
    match kind {
        CreaseKind::Border => Assignment::Boundary,
        CreaseKind::Folded(Letter::Mountain) => Assignment::Mountain,
        CreaseKind::Folded(Letter::Valley) => Assignment::Valley,
        CreaseKind::Flat(_) => Assignment::Flat,
    }
}

/// FOLD's sign: valley positive.
fn fold_angle(kind: CreaseKind) -> f64 {
    match kind {
        CreaseKind::Folded(Letter::Valley) => 180.0,
        CreaseKind::Folded(Letter::Mountain) => -180.0,
        CreaseKind::Border | CreaseKind::Flat(_) => 0.0,
    }
}

/// `[m00, m01, m10, m11, tx, ty]` from the engine's `[a, b, c, d, e, f]`
/// (`x' = a x + b y + c`, `y' = d x + e y + f`).
fn beloch_layout(t: &Isometry) -> [f64; 6] {
    let [a, b, c, d, e, f] = t.0;
    [a, b, d, e, c, f]
}

/// The 3×4 matrix `[R | t]` of a rigid motion, row by row
/// ([`FACES_MATRIX_3D_KEY`]).
fn rigid_layout(pose: &Pose) -> [f64; 12] {
    let ([r0, r1, r2], [tx, ty, tz]) = (pose.r, pose.t);
    [
        r0[0], r0[1], r0[2], tx, r1[0], r1[1], r1[2], ty, r2[0], r2[1], r2[2], tz,
    ]
}

/// `order`, an order on `state`'s faces, as FOLD `faceOrders` with faces
/// named by their position in `faces_vertices`: what [`step_frame`] writes
/// for the state's own order. Another order is for a check that hands one
/// beside a frame (the Flat-Folder oracle's flipped pairs). The triples do not
/// depend on the view: turning over inverts both which face is above and
/// which way each one faces.
pub fn fold_face_orders(
    state: &State,
    order: &LayerOrder,
) -> Result<Vec<[i64; 3]>, LayerOrderError> {
    let triples = order.to_fold_face_orders(state.folded_view())?;
    let position = |index: usize, id: i64| {
        u32::try_from(id)
            .ok()
            .and_then(|id| state.face_position(FaceId(id)))
            .map(|p| p as i64)
            .ok_or(LayerOrderError::InvalidFaceOrder {
                index,
                reason: "a face is not in the state",
            })
    };
    triples
        .into_iter()
        .enumerate()
        .map(|(index, [f, g, s])| Ok([position(index, f)?, position(index, g)?, s]))
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_matrix_layout_is_belochs() {
        let t = Isometry([1.0, 2.0, 3.0, 4.0, 5.0, 6.0]);
        let [m00, m01, m10, m11, tx, ty] = beloch_layout(&t);
        let p = [0.25, -2.0];
        assert_eq!(
            [m00 * p[0] + m01 * p[1] + tx, m10 * p[0] + m11 * p[1] + ty],
            t.apply(p)
        );
    }

    #[test]
    fn the_3d_matrix_layout_is_r_then_t_row_by_row() {
        let pose = Pose::about_line([0.5, 0.0, 0.0], [0.0, 1.0, 0.0], 0.0, 1.0);
        let m = rigid_layout(&pose);
        let p = [0.75, 0.25, 0.0];
        let row =
            |i: usize| m[4 * i] * p[0] + m[4 * i + 1] * p[1] + m[4 * i + 2] * p[2] + m[4 * i + 3];
        assert_eq!([row(0), row(1), row(2)], pose.apply(p));
        assert_eq!([m[2], m[6], m[10]], pose.normal());
    }

    /// An untilted view's marker is the one every earlier build wrote, byte
    /// for byte; a tilt adds `tilt` to the view and nothing else.
    #[test]
    fn the_marker_writes_a_tilt_only_when_there_is_one() {
        let view = crate::view::View {
            flipped: true,
            rotation: 0.25,
        };
        let earlier = json!({
            "schema": FOLD_STEP_FRAME_3D_SCHEMA_VERSION,
            "step": 7,
            "view": { "flipped": view.flipped, "rotation": view.rotation },
        });
        let plain = marker(FOLD_STEP_FRAME_3D_SCHEMA_VERSION, 7, &view.into());
        assert_eq!(plain.to_string(), earlier.to_string());
        let tilt = [[1.0, 0.0, 0.0], [0.0, 0.0, -1.0], [0.0, 1.0, 0.0]];
        let tilted = HomeView {
            tilt: Some(tilt),
            ..view.into()
        };
        let mut written = marker(FOLD_STEP_FRAME_3D_SCHEMA_VERSION, 7, &tilted);
        assert_eq!(written["view"]["tilt"], json!(tilt));
        if let Some(seen) = written["view"].as_object_mut() {
            seen.remove("tilt");
        }
        assert_eq!(written.to_string(), earlier.to_string());
    }

    #[test]
    fn kinds_map_to_fold_assignments_and_angles() {
        let cases = [
            (CreaseKind::Border, Assignment::Boundary, 0.0),
            (
                CreaseKind::Folded(Letter::Valley),
                Assignment::Valley,
                180.0,
            ),
            (
                CreaseKind::Folded(Letter::Mountain),
                Assignment::Mountain,
                -180.0,
            ),
            (CreaseKind::Flat(Letter::Valley), Assignment::Flat, 0.0),
            (CreaseKind::Flat(Letter::Mountain), Assignment::Flat, 0.0),
        ];
        for (kind, a, angle) in cases {
            assert_eq!((assignment(kind), fold_angle(kind)), (a, angle), "{kind:?}");
        }
    }

    #[test]
    fn codes_are_stable() {
        assert_eq!(FoldExportError::EmptyPath.code(), "fold_export_empty");
        let too_large = FoldedFormTooLarge {
            size: FoldedFormSize::default(),
            cap: 0,
        };
        assert_eq!(
            FoldExportError::from(too_large).code(),
            "fold_export_too_large"
        );
    }
}
