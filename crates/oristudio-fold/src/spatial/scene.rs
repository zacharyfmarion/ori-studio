//! A 3D state's scene (plan, "Scene payload"): the fields every scene has,
//! filled as a flat state's are, and `spatial`, its picture in 3D. The flat
//! fields stay empty (`crate::scene`'s module docs).
//!
//! The picture is Edit's `Folded3dRenderModel`, built by Edit's own
//! `render_model` (`oristudio_cp::folding3d::model`) from what the state's
//! gate derived — Edit's placement and plane partition — and the state's own
//! cells, with Fold's order as each cell's stack. Fold adds what only it has:
//! its face and crease ids, for picking, and its crease marks as Edit's aux
//! lines on the faces (`folded3d_aux_lines`). The result is `validate()`d; a
//! payload that does not describe itself is a [`SceneError`], never a scene.
//!
//! # The frame
//!
//! Every coordinate is in the kernel's frame ([`KernelFrame`]): Edit's model
//! units, y down, the frame Edit's renderer, the Diagram's 3D capture and
//! Pose draw Edit's figures in. Fold's model frame reads into it through
//! [`KernelFrame::affine`], `x ↦ k S x + b` with `S = diag(1, −1, 1)`
//! ([`SpatialScene::model_to_kernel`]). Edit's placement starts from its own
//! first face, and the 3D state anchors it at the root (the gate's reading of
//! it, `edit.rs`), so the render model is moved by the one rigid motion that
//! anchors it in the kernel's frame: the root lies where its stored pose puts
//! it, and every face where Fold's pose of it does.
//!
//! # The cells
//!
//! Each plane's cells are the layer order's overlay of its faces read in
//! Edit's frame for the plane, before the root's anchor
//! ([`plane::unanchored`]), sealed into one arrangement as the flat scene
//! seals its subfaces. Their stacks are Fold's order as relations over
//! Edit's faces, relative to Edit's up for the plane, as validity 7 and 8b
//! read it (`Judgement::above_edit`).
//!
//! Nothing in that reading depends on the root or its pose, so a state has
//! the same cells however it is held. The plane views cannot give them: a
//! view reads the table in the model frame, from the root, and the overlay
//! cuts each face along its partners' edges in their rings' order, which
//! runs the other way round where the held face shows the paper's back.
//! Read there, the same regions come out as other cells, so the cell count,
//! the layer spread's pieces and the cells sent to Edit would change with
//! the face held.
//!
//! The two readings differ by a rigid motion and rounding, so their faces
//! overlap in the same pairs, the pairs the order holds a side for (validity
//! 6), and every cell is determined; one that is not is a [`SceneError`].
//! Where rounding at a bar makes them overlap in other pairs, or the layer
//! order refuses the faces, a plane's cells are its view's own overlay
//! cells, the cells its order was checked on.
//!
//! They are not Edit's own cells (`cell_index`, over Edit's census). The
//! census counts touching strips that Fold's order holds no side for
//! (validity 5), and on those Edit's arrangement of the plane does not trace,
//! or loses the census's pairs (`tests/spatial_scene.rs`). Where it did
//! trace, a cell holding the strip would have no stack, and the 3D paper core
//! draws no model with an undetermined cell. So a flat state read in 3D has
//! its flat scene's regions, stacked as the flat scene stacks them, and,
//! where Edit's up for the table is +z, exactly its flat scene's cells.
//! For the same reason Send to Edit hands these cells to Edit's figure, each
//! on the unfolded sheet ([`SpatialState::sheet_cells`]).

use oristudio_cp::folding::HierarchyRelation;
use oristudio_cp::folding3d::aux_lines::{Folded3dAuxLines, folded3d_aux_lines};
use oristudio_cp::folding3d::model::{Folded3dMaterial, render_model};
use oristudio_cp::folding3d::overlap::signed_area;
use oristudio_cp::folding3d::{
    Cell, CellIndex, FOLDED_3D_EDGE_ATTR_STRIDE, FOLDED_3D_PLANE_FRAME_STRIDE, Fold3dConflicts,
    Fold3dOrdering, Folded3dRenderModel, RenderModelError, Rigid,
};
use oristudio_cp::geometry::{LineSegment, Point as KernelPoint};
use oristudio_layer_order::{FacePair, FoldedView, Overlay};
use serde::{Deserialize, Serialize};
use thiserror::Error;

use crate::conforming::conforming;
use crate::isometry::Isometry;
use crate::kernel::{AUXILIARY, KernelFrame};
use crate::pattern::{EdgeId, FaceId};
use crate::scene::FoldScene;

use super::edit::Judgement;
use super::plane::{self, PlaneView};
use super::pose::{PlaneFrame, Pose, Vec3, dot, sub};
use super::{Derived, SpatialParts, SpatialState};

type Point = [f64; 2];

/// A 3D state's picture in 3D (see the module docs).
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct SpatialScene {
    /// Edit's render model of the state, in the kernel's frame: faces,
    /// planes, cells top first, edges with signed degrees, and its
    /// `material`, every vertex where it lies and where it lies on the sheet
    /// (in the kernel's frame too). Every cell is determined.
    pub render: Folded3dRenderModel,
    /// Per face of `render`, in its order: Fold's face.
    pub face_ids: Vec<FaceId>,
    /// Per edge of `render`, in its order: Fold's crease.
    pub edge_ids: Vec<EdgeId>,
    /// The crease marks on `render`'s faces: one piece per face each mark
    /// crosses, as Edit carries its aux lines onto a figure.
    pub aux_lines: Folded3dAuxLines,
    /// Per piece of `aux_lines`: its mark, an index into the scene's
    /// `crease_marks`.
    pub aux_marks: Vec<usize>,
    /// Fold's model frame (sheet units, y up) to the kernel's, which every
    /// coordinate here is in: three rows of `[linear | translation]`,
    /// [`KernelFrame::affine`].
    pub model_to_kernel: [[f64; 4]; 3],
}

/// Why a 3D state's scene could not be built. Each is a defect, never the
/// state's fault: a valid state's picture is always drawn.
#[derive(Debug, Clone, PartialEq, Error)]
pub enum SceneError {
    /// The render model does not describe itself
    /// (`Folded3dRenderModel::validate`).
    #[error("the render model does not describe itself: {0}")]
    Render(RenderModelError),
    /// Cells the order does not stack.
    #[error("{cells} cells are not stacked by the order")]
    Undetermined { cells: u32 },
    /// The order holds a side for a pair whose faces Edit's figure puts in
    /// two planes.
    #[error("the order's pair {pair:?} is not one plane's in Edit's figure")]
    PairAcrossPlanes { pair: FacePair },
    /// A face the order or a cell names that is not one of the state's.
    #[error("face {face} is not one of the state's")]
    UnknownFace { face: FaceId },
    /// Edit's faces and the state's are not matched one to one, or its
    /// planes and the state's plane views are not the same planes.
    #[error("Edit's figure is not the state's ({detail})")]
    Mismatch { detail: &'static str },
    /// An edge of the render model that is none of the state's creases.
    #[error("edge {edge} of the render model is no crease")]
    EdgeWithoutCrease { edge: usize },
}

impl SceneError {
    /// The stable snake_case code, in the namespace of
    /// `SpatialRefusal::code`.
    pub fn code(&self) -> &'static str {
        match self {
            SceneError::Render(_) => "scene_render",
            SceneError::Undetermined { .. } => "scene_undetermined",
            SceneError::PairAcrossPlanes { .. } => "scene_pair_across_planes",
            SceneError::UnknownFace { .. } => "scene_unknown_face",
            SceneError::Mismatch { .. } => "scene_mismatch",
            SceneError::EdgeWithoutCrease { .. } => "scene_edge_without_crease",
        }
    }
}

impl SpatialState {
    /// The state's scene (see the module docs): the sheet, the view, the
    /// crease pattern, the lineage and the crease marks as a flat state's
    /// scene has them, every flat field empty, and `spatial`. A flat state
    /// read in 3D gets the same: its picture in 3D. The view carries the
    /// state's tilt when it has one (`SpatialParts::home_view`).
    pub fn scene(&self) -> Result<FoldScene, SceneError> {
        let parts = &self.parts;
        let mut scene = FoldScene::of_pattern(
            &parts.sheet,
            parts.view,
            &parts.vertices,
            &parts.creases,
            &parts.faces,
            &parts.marks,
        );
        scene.view = parts.home_view();
        scene.spatial = Some(spatial_scene(parts, &self.derived)?);
        Ok(scene)
    }
}

/// The picture (see the module docs).
fn spatial_scene(parts: &SpatialParts, derived: &Derived) -> Result<SpatialScene, SceneError> {
    let judgement = &derived.judgement;
    let placement = &judgement.admission.placement;
    let index = &judgement.index;
    let frame = KernelFrame::of(&parts.sheet);
    let kernel = Similarity::of(frame.affine());
    let (edit_of, face_ids) = face_map(parts, judgement)?;
    let edit_face = |id: FaceId| {
        parts
            .face_position(id)
            .and_then(|f| edit_of.get(f).copied())
            .ok_or(SceneError::UnknownFace { face: id })
    };
    let root = placement
        .face_transforms
        .get(edit_face(parts.root)?)
        .ok_or(SceneError::Mismatch {
            detail: "the root's face is not placed",
        })?;
    let motion = anchor(parts.root_pose, root, &kernel);

    let cells = cells(parts, derived, &kernel, &motion, &edit_face)?;
    let mut relations = Vec::with_capacity(parts.order.len());
    for (pair, _) in parts.order.pairs() {
        let (lo, hi) = (edit_face(pair.lo())?, edit_face(pair.hi())?);
        let lo_above = judgement
            .above_edit(&parts.order, &parts.faces, lo, hi)
            .ok_or(SceneError::PairAcrossPlanes { pair })?;
        let (upper_face, lower_face) = if lo_above { (lo, hi) } else { (hi, lo) };
        relations.push(HierarchyRelation {
            upper_face,
            lower_face,
        });
    }
    let ordering = Fold3dOrdering::given(relations);
    // An admitted state passes through itself nowhere.
    let conflicts = Fold3dConflicts::default();
    let raw = render_model(placement, index, &cells, Some(&ordering), &conflicts)
        .map_err(SceneError::Render)?;
    let render = moved(raw, &motion);
    render.validate().map_err(SceneError::Render)?;
    if render.undetermined_cells > 0 {
        return Err(SceneError::Undetermined {
            cells: render.undetermined_cells,
        });
    }

    if face_ids.len() != render.face_count as usize {
        return Err(SceneError::Mismatch {
            detail: "the render model has another number of faces",
        });
    }
    let edge_ids = (0..render.edge_count as usize)
        .map(|edge| {
            render
                .edge_attr
                .get(edge * FOLDED_3D_EDGE_ATTR_STRIDE + 2)
                .and_then(|&line| usize::try_from(line).ok())
                .and_then(|line| parts.creases.get(line))
                .map(|crease| crease.id)
                .ok_or(SceneError::EdgeWithoutCrease { edge })
        })
        .collect::<Result<Vec<EdgeId>, SceneError>>()?;

    // Each mark alone, so each piece knows its mark; placed as Send to Edit
    // places it, an aux line in the kernel's frame.
    let place = |p: Point| {
        let [x, y] = frame.to_model(p);
        KernelPoint::new(x, y)
    };
    let mut aux_lines = Folded3dAuxLines::default();
    let mut aux_marks = Vec::new();
    for (m, mark) in parts.marks.iter().enumerate() {
        let line = LineSegment::with_color(place(mark.a), place(mark.b), AUXILIARY);
        let pieces = folded3d_aux_lines(placement, &[line]);
        aux_marks.extend(std::iter::repeat_n(m, pieces.len()));
        aux_lines.faces.extend(pieces.faces);
        aux_lines.points.extend(points(&pieces.points, &motion));
    }

    Ok(SpatialScene {
        render,
        face_ids,
        edge_ids,
        aux_lines,
        aux_marks,
        model_to_kernel: frame.affine(),
    })
}

/// The gate's face map both ways: per Fold face position its Edit face, and
/// per Edit face Fold's id. The map is one to one (validity 2), so anything
/// else is a [`SceneError::Mismatch`].
fn face_map(
    parts: &SpatialParts,
    judgement: &Judgement,
) -> Result<(Vec<usize>, Vec<FaceId>), SceneError> {
    let unmatched = SceneError::Mismatch {
        detail: "Edit's faces and the state's are not one to one",
    };
    let mut edit_of = vec![usize::MAX; parts.faces.len()];
    let mut ids = Vec::with_capacity(judgement.face_of_edit.len());
    for (e, &f) in judgement.face_of_edit.iter().enumerate() {
        match (edit_of.get_mut(f), parts.faces.get(f)) {
            (Some(slot), Some(face)) if *slot == usize::MAX => {
                *slot = e;
                ids.push(face.id);
            }
            _ => return Err(unmatched),
        }
    }
    if edit_of.contains(&usize::MAX) {
        return Err(unmatched);
    }
    Ok((edit_of, ids))
}

/// The kernel frame's map, `x ↦ r x + t` with `r` a scaled orthogonal
/// matrix ([`KernelFrame::affine`]), and its inverse.
#[derive(Debug, Clone, Copy)]
struct Similarity {
    r: [[f64; 3]; 3],
    t: Vec3,
}

impl Similarity {
    fn of(rows: [[f64; 4]; 3]) -> Similarity {
        Similarity {
            r: rows.map(|row| [row[0], row[1], row[2]]),
            t: rows.map(|row| row[3]),
        }
    }

    /// The linear part on a direction.
    fn linear(&self, d: Vec3) -> Vec3 {
        self.r.map(|row| dot(row, d))
    }

    fn apply(&self, x: Vec3) -> Vec3 {
        let y = self.linear(x);
        [y[0] + self.t[0], y[1] + self.t[1], y[2] + self.t[2]]
    }

    /// The inverse's linear part on a direction: `rᵀ / s²`, `s` the scale.
    fn linear_inverse(&self, d: Vec3) -> Vec3 {
        let column = [self.r[0][0], self.r[1][0], self.r[2][0]];
        let scale = dot(column, column);
        let mut x = [0.0; 3];
        for (i, xi) in x.iter_mut().enumerate() {
            *xi = (0..3).map(|j| self.r[j][i] * d[j]).sum::<f64>() / scale;
        }
        x
    }

    fn inverse_apply(&self, y: Vec3) -> Vec3 {
        self.linear_inverse(sub(y, self.t))
    }
}

/// The rigid motion of the kernel's frame that takes Edit's placement, which
/// starts from Edit's first face, to the 3D state's, anchored at the root:
/// `K ∘ root_pose ∘ K⁻¹ ∘ E⁻¹`, for `K` the kernel frame's map and `E` Edit's
/// motion of the root's face. Proper, since `K` conjugates a rotation into
/// one; rigid to the root pose's own rounding.
fn anchor(pose: Pose, edit_root: &Rigid, kernel: &Similarity) -> Pose {
    let back = edit_root.inverse();
    let linear =
        |d: Vec3| kernel.linear(pose.rotate(kernel.linear_inverse(back.apply_direction(d))));
    let columns = [
        linear([1.0, 0.0, 0.0]),
        linear([0.0, 1.0, 0.0]),
        linear([0.0, 0.0, 1.0]),
    ];
    let mut r = [[0.0; 3]; 3];
    for (j, column) in columns.iter().enumerate() {
        for (i, row) in r.iter_mut().enumerate() {
            row[j] = column[i];
        }
    }
    let t = kernel.apply(pose.apply(kernel.inverse_apply(back.apply([0.0; 3]))));
    Pose { r, t }
}

/// Every plane's cells (see the module docs), in Edit's frame for its plane,
/// before the anchoring motion: what `render_model` lifts and the motion then
/// carries with the rest.
fn cells(
    parts: &SpatialParts,
    derived: &Derived,
    kernel: &Similarity,
    motion: &Pose,
    edit_face: &impl Fn(FaceId) -> Result<usize, SceneError>,
) -> Result<CellIndex, SceneError> {
    let index = &derived.judgement.index;
    if index.planes.len() != derived.planes.len() {
        return Err(SceneError::Mismatch {
            detail: "Edit's planes are not the state's plane views",
        });
    }
    let back = motion.inverse();
    let mut out = Vec::new();
    for read in sealed_cells(parts, derived) {
        let plane = &index.planes[read.plane];
        // Edit's placement in the kernel's frame: what the unanchored frame
        // reads already, and the view's frame through the anchor's inverse.
        let placed = |q: Point| {
            let x = kernel.apply(read.frame.to_3d(q));
            if read.anchored { back.apply(x) } else { x }
        };
        for (faces, ring) in &read.cells {
            let ring: Vec<KernelPoint> = ring
                .iter()
                .map(|&q| {
                    let d = sub(placed(q), plane.origin);
                    KernelPoint::new(dot(d, plane.u), dot(d, plane.v))
                })
                .collect();
            let mut faces = faces
                .iter()
                .map(|&id| edit_face(id))
                .collect::<Result<Vec<usize>, SceneError>>()?;
            faces.sort_unstable();
            out.push(Cell {
                plane: read.plane,
                area: signed_area(&ring).abs(),
                ring,
                faces,
            });
        }
    }
    // `render_model` reads the cells alone; the subfaces are the ordering
    // search's, and no search runs here.
    Ok(CellIndex {
        cells: out,
        subfaces: Vec::new(),
        subface_plane: Vec::new(),
        groups: 0,
        components: 0,
        cells_below_bar: 0,
    })
}

/// One plane's cells (see the module docs), read in `frame`.
struct PlaneCells<'a> {
    plane: usize,
    /// The plane's face positions, ascending.
    members: &'a [usize],
    frame: PlaneFrame,
    /// Whether `frame` is the plane view's, anchored at the root, rather
    /// than Edit's before the anchor.
    anchored: bool,
    /// Per member: sheet to `frame` coordinates.
    isometries: Vec<Isometry>,
    /// Per cell: the faces covering it (ascending, its owner first) and its
    /// ring, sealed into one arrangement with the plane's other cells.
    cells: Vec<(Vec<FaceId>, Vec<Point>)>,
}

/// Every plane's cells (see the module docs): read before the root's
/// anchor, or, on a plane where that reading does not serve the plane
/// view's order, as the view's overlay has them.
fn sealed_cells<'a>(parts: &SpatialParts, derived: &'a Derived) -> Vec<PlaneCells<'a>> {
    derived
        .planes
        .iter()
        .enumerate()
        .map(|(p, view)| {
            unanchored_cells(parts, derived, p, view).unwrap_or_else(|| view_cells(p, view))
        })
        .collect()
}

/// Plane `p`'s cells over its faces read before the root's anchor
/// ([`plane::unanchored`]), the same however the state is held. None where
/// that reading does not serve the view's order: the layer order refuses
/// its faces, or they overlap in other pairs than the view's, the pairs the
/// order holds sides for. The two readings differ by a rigid motion and
/// rounding, so only rounding at a bar can bring that about.
fn unanchored_cells<'a>(
    parts: &SpatialParts,
    derived: &Derived,
    p: usize,
    view: &'a PlaneView,
) -> Option<PlaneCells<'a>> {
    let judgement = &derived.judgement;
    let frame = *judgement.unanchored_frames.get(p)?;
    let (isometries, faces) = plane::unanchored(
        parts,
        &derived.topology,
        &judgement.unanchored_poses,
        p,
        view.members(),
        frame,
    )
    .ok()?;
    let folded = FoldedView::new(faces, Vec::new()).ok()?;
    let overlay = Overlay::build(&folded);
    if overlay.pairs() != view.problem().overlay().pairs() {
        return None;
    }
    Some(PlaneCells {
        plane: p,
        members: view.members(),
        frame,
        anchored: false,
        isometries,
        cells: sealed(&folded, &overlay),
    })
}

/// Plane `p`'s cells as its view's overlay has them, in the view's frame:
/// the cells its order was checked on (validity 6).
fn view_cells(p: usize, view: &PlaneView) -> PlaneCells<'_> {
    PlaneCells {
        plane: p,
        members: view.members(),
        frame: view.frame(),
        anchored: true,
        isometries: view
            .members()
            .iter()
            .filter_map(|&f| view.isometry(f))
            .collect(),
        cells: sealed(view.folded_view(), view.problem().overlay()),
    }
}

/// An overlay's cells sealed into one arrangement, as the flat scene seals
/// its subfaces: per cell, the faces covering it and its sealed ring.
fn sealed(view: &FoldedView, overlay: &Overlay) -> Vec<(Vec<FaceId>, Vec<Point>)> {
    let corners = view
        .faces()
        .iter()
        .flat_map(|face| face.polygon.iter().copied());
    let rings = conforming(
        corners,
        overlay.cells().iter().map(|cell| cell.polygon.as_slice()),
    );
    overlay
        .cells()
        .iter()
        .zip(rings)
        .map(|(cell, ring)| (cell.faces.clone(), ring))
        .collect()
}

/// One of a 3D state's cells on the unfolded sheet ([`SpatialState::sheet_cells`]).
#[derive(Debug, Clone, PartialEq)]
pub struct SheetCell {
    /// The faces covering it, ascending.
    pub faces: Vec<FaceId>,
    /// Its outline on the sheet, pulled back through the first face's
    /// isometry in its plane, in sheet coordinates.
    pub ring: Vec<Point>,
}

impl SpatialState {
    /// The cells the state's scene stacks (see the module docs, "The cells"),
    /// each on the unfolded sheet: Send to Edit hands them to Edit's figure,
    /// which stacks them in place of tracing its own arrangement, where paper
    /// that only touches leaves a cell unordered
    /// (`crate::spatial_send_order`; `oristudio_cp::folding3d::given`). An
    /// outline is the cell as its first face's paper holds it, so it reads
    /// the same however Edit places the send.
    pub fn sheet_cells(&self) -> Result<Vec<SheetCell>, SceneError> {
        let mut out = Vec::new();
        for read in sealed_cells(&self.parts, &self.derived) {
            for (faces, ring) in read.cells {
                let &first = faces.first().ok_or(SceneError::Mismatch {
                    detail: "a cell is covered by no face",
                })?;
                let position = self
                    .parts
                    .face_position(first)
                    .ok_or(SceneError::UnknownFace { face: first })?;
                let to_sheet = read
                    .members
                    .binary_search(&position)
                    .ok()
                    .and_then(|m| read.isometries.get(m))
                    .ok_or(SceneError::Mismatch {
                        detail: "a cell's face is not its plane's",
                    })?
                    .inverse();
                out.push(SheetCell {
                    faces,
                    ring: ring.iter().map(|&q| to_sheet.apply(q)).collect(),
                });
            }
        }
        Ok(out)
    }
}

/// Flat `[x, y, z, …]` points moved by `motion`.
fn points(flat: &[f64], motion: &Pose) -> Vec<f64> {
    flat.chunks_exact(3)
        .flat_map(|c| motion.apply([c[0], c[1], c[2]]))
        .collect()
}

/// Flat `[x, y, z, …]` directions turned by `motion`.
fn directions(flat: &[f64], motion: &Pose) -> Vec<f64> {
    flat.chunks_exact(3)
        .flat_map(|c| motion.rotate([c[0], c[1], c[2]]))
        .collect()
}

/// The render model moved rigidly by `motion`: every point and direction it
/// holds, and nothing else — its sheet coordinates, faces, cells, stacks and
/// edges are as they were. Destructured whole, so a field Edit adds does not
/// compile here until it is placed.
fn moved(model: Folded3dRenderModel, motion: &Pose) -> Folded3dRenderModel {
    let Folded3dRenderModel {
        schema_version,
        material,
        span,
        face_count,
        plane_count,
        cell_count,
        edge_count,
        ring_points,
        face_attr,
        face_normals,
        plane_frames,
        cell_points,
        cell_attr,
        cell_stack,
        edge_points,
        edge_attr,
        edge_fold_degrees,
        undetermined_cells,
        conflict_faces,
        conflict_lines,
    } = model;
    let material = material.map(|material| {
        let Folded3dMaterial {
            version,
            sheet,
            positions,
            faces,
            edges,
            fold_degrees,
        } = material;
        Folded3dMaterial {
            version,
            sheet,
            positions: positions.into_iter().map(|p| motion.apply(p)).collect(),
            faces,
            edges,
            fold_degrees,
        }
    });
    // `up`, `origin`, `u`, `v` per plane: the origin is a point.
    let plane_frames = plane_frames
        .chunks_exact(FOLDED_3D_PLANE_FRAME_STRIDE)
        .flat_map(|frame| {
            let mut moved = directions(frame, motion);
            moved[3..6].copy_from_slice(&points(&frame[3..6], motion));
            moved
        })
        .collect();
    Folded3dRenderModel {
        schema_version,
        material,
        span,
        face_count,
        plane_count,
        cell_count,
        edge_count,
        ring_points: points(&ring_points, motion),
        face_attr,
        face_normals: directions(&face_normals, motion),
        plane_frames,
        cell_points: points(&cell_points, motion),
        cell_attr,
        cell_stack,
        edge_points: points(&edge_points, motion),
        edge_attr,
        edge_fold_degrees,
        undetermined_cells,
        conflict_faces,
        conflict_lines: points(&conflict_lines, motion),
    }
}

#[cfg(test)]
mod tests {
    use oristudio_cp::folding3d::model::FOLDED_3D_RENDER_SCHEMA_VERSION;

    use super::*;
    use crate::sheet::Sheet;
    use crate::spatial::pose::distance;

    /// The kernel frame's map and its inverse read one map both ways, on a
    /// square and on sheets of other shapes, and its linear part mirrors y:
    /// it is `k S`.
    #[test]
    fn the_kernel_frames_map_reads_back_what_it_writes() {
        let sheets = [
            Ok(Sheet::square()),
            Sheet::rectangle(4.0, 3.0),
            Sheet::regular(5),
        ];
        for sheet in sheets {
            let sheet = sheet.unwrap_or_else(|e| panic!("{e}"));
            let kernel = Similarity::of(KernelFrame::of(&sheet).affine());
            for x in [[0.3, -0.2, 0.7], [1.0, 1.0, 0.0], [-2.0, 0.5, -1.5]] {
                let back = kernel.inverse_apply(kernel.apply(x));
                assert!(distance(back, x) < 1e-12, "{sheet:?}: {back:?}");
            }
            let k = kernel.r[0][0];
            assert!(k > 0.0);
            assert_eq!(kernel.linear([1.0, 1.0, 1.0]), [k, -k, k], "{sheet:?}");
        }
    }

    /// A one-triangle model with its material, a plane, a cell and an edge.
    fn triangle() -> Folded3dRenderModel {
        let ring = [[0.0, 0.0, 0.0], [2.0, 0.0, 0.0], [0.0, 1.0, 0.0]];
        let flat: Vec<f64> = ring.iter().flatten().copied().collect();
        Folded3dRenderModel {
            schema_version: FOLDED_3D_RENDER_SCHEMA_VERSION,
            material: Some(Folded3dMaterial {
                version: 1,
                sheet: vec![[0.0, 0.0], [2.0, 0.0], [0.0, 1.0]],
                positions: ring.to_vec(),
                faces: vec![vec![0, 1, 2]],
                edges: vec![[0, 1]],
                fold_degrees: vec![None],
            }),
            span: 2.0,
            face_count: 1,
            plane_count: 1,
            cell_count: 1,
            edge_count: 1,
            ring_points: flat.clone(),
            face_attr: vec![0, 0, 3, 1],
            face_normals: vec![0.0, 0.0, 1.0],
            plane_frames: vec![0.0, 0.0, 1.0, 0.5, 0.25, 0.0, 1.0, 0.0, 0.0, 0.0, 1.0, 0.0],
            cell_points: flat,
            cell_attr: vec![0, 0, 3, 0, 1, 0, 0],
            cell_stack: vec![0],
            edge_points: vec![0.0, 0.0, 0.0, 2.0, 0.0, 0.0],
            edge_attr: vec![0, -1, 0, 0],
            edge_fold_degrees: vec![0.0],
            undetermined_cells: 0,
            conflict_faces: vec![0],
            conflict_lines: vec![0.0, 0.0, 0.0, 2.0, 0.0, 0.0],
        }
    }

    /// Moving a render model moves every point it holds by the motion and
    /// turns every direction, the planes' origins as points and their up and
    /// axes as directions, and leaves everything else as it was.
    #[test]
    fn moving_a_render_model_moves_its_points_and_directions_only() {
        let model = triangle();
        let (sin, cos) = 0.7f64.sin_cos();
        let motion = Pose::about_line([1.0, 2.0, 3.0], [0.0, 0.6, 0.8], cos, sin);
        let moved = moved(model.clone(), &motion);
        assert_eq!(moved.validate(), Ok(()));
        let close = |a: &[f64], b: &[f64]| {
            a.len() == b.len() && a.iter().zip(b).all(|(x, y)| (x - y).abs() < 1e-12)
        };
        let mut want_points = Vec::new();
        for c in model.ring_points.chunks_exact(3) {
            want_points.extend(motion.apply([c[0], c[1], c[2]]));
        }
        assert!(close(&moved.ring_points, &want_points));
        assert!(close(&moved.cell_points, &want_points));
        let edge: Vec<f64> = [[0.0, 0.0, 0.0], [2.0, 0.0, 0.0]]
            .into_iter()
            .flat_map(|p| motion.apply(p))
            .collect();
        assert!(close(&moved.edge_points, &edge));
        assert!(close(&moved.conflict_lines, &edge));
        assert!(close(&moved.face_normals, &motion.rotate([0.0, 0.0, 1.0])));
        let frame: Vec<f64> = [
            motion.rotate([0.0, 0.0, 1.0]),
            motion.apply([0.5, 0.25, 0.0]),
            motion.rotate([1.0, 0.0, 0.0]),
            motion.rotate([0.0, 1.0, 0.0]),
        ]
        .into_iter()
        .flatten()
        .collect();
        assert!(close(&moved.plane_frames, &frame));
        let (Some(before), Some(after)) = (&model.material, &moved.material) else {
            panic!("the material is gone");
        };
        assert_eq!(after.sheet, before.sheet, "sheet coordinates never move");
        let positions: Vec<f64> = after.positions.iter().flatten().copied().collect();
        assert!(close(&positions, &want_points));
        assert_eq!(
            (&after.faces, &after.edges, &after.fold_degrees),
            (&before.faces, &before.edges, &before.fold_degrees)
        );
        let unmoved = Folded3dRenderModel {
            material: model.material.clone(),
            ring_points: model.ring_points.clone(),
            face_normals: model.face_normals.clone(),
            plane_frames: model.plane_frames.clone(),
            cell_points: model.cell_points.clone(),
            edge_points: model.edge_points.clone(),
            conflict_lines: model.conflict_lines.clone(),
            ..moved
        };
        assert_eq!(unmoved, model, "nothing else moved");
    }
}
