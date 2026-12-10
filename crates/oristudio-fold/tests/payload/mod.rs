//! A 3D state's scene payload checked from outside
//! (`implementation-plans/fold-3d-folds.md`, "Scene payload"), for every
//! test that builds 3D states: [`checked`] builds the scene of a state the
//! gate made and holds it to what the payload says it is.
//!
//! - The flat fields are empty, the render model validates, and every cell
//!   is determined.
//! - Fold's ids: every face of the render model is the Fold face its sheet
//!   points lie in, and every edge the crease along it.
//! - **Each face against Edit's own placement** (the second chirality pin):
//!   every ring point is Edit's placement of that face (`place_segments`,
//!   run afresh) moved by one proper rigid motion, fitted on the root's ring;
//!   and it is Fold's pose of that face read through the payload's
//!   `model_to_kernel`, so the root lies where its stored pose puts it. A
//!   mirrored frame fits no proper motion; a frame read without `S`, or not
//!   anchored at the root, puts the faces off Fold's poses. Each ring
//!   point's material vertex lies at that point, and on the sheet where
//!   Edit's placement has it.
//! - Every cell lies in its plane and inside every face of its stack, and
//!   each two faces next to each other in its stack lie the way Fold's order
//!   says, read on the payload's own up and normals: a reversed stack fails.
//! - Every aux piece lies on its mark and its face.

#![allow(dead_code)]

use oristudio_cp::folding3d::{
    FOLDED_3D_CELL_ATTR_STRIDE, FOLDED_3D_EDGE_ATTR_STRIDE, FOLDED_3D_FACE_ATTR_STRIDE,
    FOLDED_3D_PLANE_FRAME_STRIDE, Folded3dRenderModel, place_segments,
};
use oristudio_fold::kernel::{KernelFrame, gate_segments};
use oristudio_fold::spatial::{SpatialScene, Vec3};
use oristudio_fold::{FaceId, FoldScene, SpatialParts, SpatialState};
use oristudio_geometry::convex;

type Point = [f64; 2];

/// How far a payload point may lie from where it is checked against, in
/// sheet units (the kernel frame's are 400 to the sheet's height).
pub const TOL: f64 = 1e-9;

/// How many states [`checked`] has checked, printed with each: `grep -c` on
/// a `--nocapture` run counts them.
pub const MARK: &str = "payload checked:";

pub fn sub(a: Vec3, b: Vec3) -> Vec3 {
    [a[0] - b[0], a[1] - b[1], a[2] - b[2]]
}

pub fn dot(a: Vec3, b: Vec3) -> f64 {
    a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
}

pub fn cross(a: Vec3, b: Vec3) -> Vec3 {
    [
        a[1] * b[2] - a[2] * b[1],
        a[2] * b[0] - a[0] * b[2],
        a[0] * b[1] - a[1] * b[0],
    ]
}

pub fn norm(a: Vec3) -> f64 {
    dot(a, a).sqrt()
}

pub fn unit(a: Vec3) -> Vec3 {
    let n = norm(a);
    [a[0] / n, a[1] / n, a[2] / n]
}

/// The payload's `model_to_kernel` on a point.
pub fn to_kernel(m: &[[f64; 4]; 3], x: Vec3) -> Vec3 {
    m.map(|row| row[0] * x[0] + row[1] * x[1] + row[2] * x[2] + row[3])
}

/// Its inverse, for a similarity: `Lᵀ (y − t) / s²`.
pub fn from_kernel(m: &[[f64; 4]; 3], y: Vec3) -> Vec3 {
    let d = [y[0] - m[0][3], y[1] - m[1][3], y[2] - m[2][3]];
    let s2 = m[0][0] * m[0][0] + m[1][0] * m[1][0] + m[2][0] * m[2][0];
    [0, 1, 2].map(|i| (m[0][i] * d[0] + m[1][i] * d[1] + m[2][i] * d[2]) / s2)
}

/// The scale of `model_to_kernel`: kernel units per sheet unit.
pub fn kernel_scale(m: &[[f64; 4]; 3]) -> f64 {
    (m[0][0] * m[0][0] + m[1][0] * m[1][0] + m[2][0] * m[2][0]).sqrt()
}

fn point3(flat: &[f64], i: usize) -> Vec3 {
    [flat[3 * i], flat[3 * i + 1], flat[3 * i + 2]]
}

/// Face `e`'s ring in the render model.
pub fn face_ring(model: &Folded3dRenderModel, e: usize) -> Vec<Vec3> {
    let attr = &model.face_attr[e * FOLDED_3D_FACE_ATTR_STRIDE..];
    let (start, len) = (attr[1] as usize, attr[2] as usize);
    (start..start + len)
        .map(|i| point3(&model.ring_points, i))
        .collect()
}

/// Face `e`'s plane and facing.
pub fn face_plane(model: &Folded3dRenderModel, e: usize) -> (usize, i32) {
    let attr = &model.face_attr[e * FOLDED_3D_FACE_ATTR_STRIDE..];
    (attr[0] as usize, attr[3])
}

pub fn face_normal(model: &Folded3dRenderModel, e: usize) -> Vec3 {
    point3(&model.face_normals, e)
}

/// Plane `p`'s `(up, origin, u, v)`.
pub fn plane_frame(model: &Folded3dRenderModel, p: usize) -> [Vec3; 4] {
    let frame = &model.plane_frames[p * FOLDED_3D_PLANE_FRAME_STRIDE..];
    [0, 1, 2, 3].map(|k| [frame[3 * k], frame[3 * k + 1], frame[3 * k + 2]])
}

/// Cell `c`: its plane, ring and stack, top first relative to its plane's
/// up.
pub fn cell(model: &Folded3dRenderModel, c: usize) -> (usize, Vec<Vec3>, Vec<usize>, i32) {
    let attr = &model.cell_attr[c * FOLDED_3D_CELL_ATTR_STRIDE..];
    let (start, len) = (attr[1] as usize, attr[2] as usize);
    let (stack_start, stack_len) = (attr[3] as usize, attr[4] as usize);
    let ring = (start..start + len)
        .map(|i| point3(&model.cell_points, i))
        .collect();
    let stack = model.cell_stack[stack_start..stack_start + stack_len]
        .iter()
        .map(|&f| f as usize)
        .collect();
    (attr[0] as usize, ring, stack, attr[5])
}

/// A rigid motion `x ↦ r x + t`.
#[derive(Debug, Clone, Copy)]
pub struct Motion {
    pub r: [[f64; 3]; 3],
    pub t: Vec3,
}

impl Motion {
    pub fn apply(&self, x: Vec3) -> Vec3 {
        let y = self.r.map(|row| dot(row, x));
        [y[0] + self.t[0], y[1] + self.t[1], y[2] + self.t[2]]
    }

    pub fn determinant(&self) -> f64 {
        let r = &self.r;
        dot(r[0], cross(r[1], r[2]))
    }

    /// The motion taking `from[i]` to `to[i]` for three points spanning a
    /// triangle, built from the two triangles' own frames: proper by
    /// construction, so a mirror image fits nothing.
    pub fn fit(from: [Vec3; 3], to: [Vec3; 3]) -> Motion {
        let frame = |p: [Vec3; 3]| {
            let e1 = unit(sub(p[1], p[0]));
            let e3 = unit(cross(sub(p[1], p[0]), sub(p[2], p[0])));
            [e1, cross(e3, e1), e3]
        };
        let (a, b) = (frame(from), frame(to));
        let mut r = [[0.0; 3]; 3];
        for (i, row) in r.iter_mut().enumerate() {
            for (j, cell) in row.iter_mut().enumerate() {
                *cell = (0..3).map(|k| b[k][i] * a[k][j]).sum();
            }
        }
        let moved = Motion { r, t: [0.0; 3] }.apply(from[0]);
        Motion {
            r,
            t: sub(to[0], moved),
        }
    }
}

/// Three ring points spanning the widest triangle from the first.
fn spanning(ring: &[Vec3]) -> [usize; 3] {
    let mut best = (0.0, [0, 1, 2]);
    for j in 1..ring.len() {
        for k in j + 1..ring.len() {
            let area = norm(cross(sub(ring[j], ring[0]), sub(ring[k], ring[0])));
            if area > best.0 {
                best = (area, [0, j, k]);
            }
        }
    }
    best.1
}

fn close(a: Vec3, b: Vec3, tol: f64) -> bool {
    norm(sub(a, b)) <= tol
}

/// The face of `parts` whose sheet polygon holds `p`.
fn face_holding(parts: &SpatialParts, p: Point) -> Option<FaceId> {
    parts.faces.iter().find_map(|face| {
        let ring: Vec<Point> = face
            .ring
            .iter()
            .map(|v| parts.vertices[v.0 as usize])
            .collect();
        convex::contains_point(&ring, p, 1e-9).then_some(face.id)
    })
}

/// The state's scene, built and checked (see the module docs); `case` names
/// the state in a failure, and in the line that counts it.
pub fn checked(state: &SpatialState, case: &str) -> FoldScene {
    let scene = state
        .scene()
        .unwrap_or_else(|e| panic!("{case}: no scene ({}): {e}", e.code()));
    check(state, &scene, case);
    scene
}

/// [`checked`] on a scene already built of the state.
pub fn check(state: &SpatialState, scene: &FoldScene, case: &str) {
    assert!(
        scene.faces.is_empty()
            && scene.subfaces.is_empty()
            && scene.face_transforms.is_empty()
            && scene.aux_lines.is_empty()
            && scene.crease_marks.iter().all(|m| m.pieces.is_empty()),
        "{case}: a flat field is filled"
    );
    let parts = state.parts();
    assert_eq!(scene.creases.len(), parts.creases.len(), "{case}");
    assert_eq!(scene.lineage.len(), parts.faces.len(), "{case}");
    assert_eq!(scene.crease_marks.len(), parts.marks.len(), "{case}");
    assert_eq!(scene.view, parts.home_view(), "{case}");
    let spatial = scene
        .spatial
        .as_ref()
        .unwrap_or_else(|| panic!("{case}: no spatial block"));
    let model = &spatial.render;
    assert_eq!(model.validate(), Ok(()), "{case}");
    assert_eq!(model.undetermined_cells, 0, "{case}");
    assert_eq!(model.face_count as usize, parts.faces.len(), "{case}");
    assert_eq!(spatial.face_ids.len(), parts.faces.len(), "{case}");
    assert_eq!(spatial.edge_ids.len(), model.edge_count as usize, "{case}");
    assert_eq!(
        spatial.aux_marks.len(),
        spatial.aux_lines.len(),
        "{case}: one mark per aux piece"
    );
    assert_eq!(
        spatial.model_to_kernel,
        KernelFrame::of(&parts.sheet).affine(),
        "{case}"
    );
    each_face_is_edits_and_folds(state, spatial, case);
    edges_are_creases(state, spatial, case);
    cells_stack_as_the_order_does(state, spatial, case);
    marks_ride_their_faces(state, spatial, case);
    eprintln!("{MARK} {case} ({} open)", parts.open.len());
}

/// Every aux piece is part of its mark, on its face: its ends, read back
/// through its face's pose, lie on the mark's sheet segment, and its middle
/// inside the face's sheet polygon.
fn marks_ride_their_faces(state: &SpatialState, spatial: &SpatialScene, case: &str) {
    let parts = state.parts();
    let m = &spatial.model_to_kernel;
    let lines = &spatial.aux_lines;
    for (k, (&e, &mark)) in lines.faces.iter().zip(&spatial.aux_marks).enumerate() {
        let id = spatial.face_ids[e as usize];
        let pose = state.pose(id).unwrap_or_else(|| unreachable!());
        let mark = parts.marks[mark];
        let sheet = |at: usize| {
            let p = &lines.points[6 * k + 3 * at..6 * k + 3 * at + 3];
            let x = pose.inverse().apply(from_kernel(m, [p[0], p[1], p[2]]));
            assert!(x[2].abs() <= TOL, "{case}: aux piece {k} off its face");
            [x[0], x[1]]
        };
        let (from, to) = (sheet(0), sheet(1));
        let along = [mark.b[0] - mark.a[0], mark.b[1] - mark.a[1]];
        let length = along[0].hypot(along[1]);
        for p in [from, to] {
            let off = (along[0] * (p[1] - mark.a[1]) - along[1] * (p[0] - mark.a[0])) / length;
            let at = (along[0] * (p[0] - mark.a[0]) + along[1] * (p[1] - mark.a[1])) / length;
            assert!(
                off.abs() <= TOL && at >= -TOL && at <= length + TOL,
                "{case}: aux piece {k} is off its mark"
            );
        }
        let middle = [(from[0] + to[0]) / 2.0, (from[1] + to[1]) / 2.0];
        assert_eq!(
            face_holding(parts, middle),
            Some(id),
            "{case}: aux piece {k} is off face {e}"
        );
    }
}

/// The second chirality pin (see the module docs), with Fold's face ids
/// checked by sheet point and the normals, planes and facings by Fold's
/// poses and planes.
fn each_face_is_edits_and_folds(state: &SpatialState, spatial: &SpatialScene, case: &str) {
    let parts = state.parts();
    let model = &spatial.render;
    let m = &spatial.model_to_kernel;
    let k = kernel_scale(m);
    let tol = TOL * k;
    let segments = gate_segments(&parts.sheet, &parts.vertices, &parts.creases, &parts.open)
        .unwrap_or_else(|| panic!("{case}: a crease with no vertex"));
    let edit = place_segments(&segments, 1).unwrap_or_else(|e| panic!("{case}: {e}"));
    assert_eq!(edit.rings.len(), parts.faces.len(), "{case}");
    let frame = KernelFrame::of(&parts.sheet);
    let sheet_ring = |e: usize| -> Vec<Point> {
        edit.rings[e]
            .iter()
            .map(|&i| frame.to_sheet([edit.points[i].x, edit.points[i].y]))
            .collect()
    };

    // Fold's id for each face: the face its sheet points lie in.
    for (e, &id) in spatial.face_ids.iter().enumerate() {
        let inside = convex::centroid(&convex::normalize(&sheet_ring(e)))
            .unwrap_or_else(|| panic!("{case}: face {e} has no centroid"));
        assert_eq!(face_holding(parts, inside), Some(id), "{case}: face {e}");
    }

    // The root's ring fits the motion; every face's ring is Edit's placed
    // by it, point by point in Edit's ring order.
    let root = spatial
        .face_ids
        .iter()
        .position(|&id| id == parts.root)
        .unwrap_or_else(|| panic!("{case}: the root is no face"));
    let ring = face_ring(model, root);
    let [a, b, c] = spanning(&edit.face_points[root]);
    let motion = Motion::fit(
        [a, b, c].map(|i| edit.face_points[root][i]),
        [a, b, c].map(|i| ring[i]),
    );
    assert!(
        (motion.determinant() - 1.0).abs() < 1e-9,
        "{case}: {motion:?}"
    );
    let material = model
        .material
        .as_ref()
        .unwrap_or_else(|| panic!("{case}: no material"));
    for (e, &id) in spatial.face_ids.iter().enumerate() {
        let ring = face_ring(model, e);
        assert_eq!(ring.len(), edit.face_points[e].len(), "{case}: face {e}");
        assert_eq!(material.faces[e].len(), ring.len(), "{case}: face {e}");
        let pose = state.pose(id).unwrap_or_else(|| unreachable!());
        let sheet = sheet_ring(e);
        for (i, &x) in ring.iter().enumerate() {
            let placed = motion.apply(edit.face_points[e][i]);
            assert!(
                close(x, placed, tol),
                "{case}: face {e} point {i} at {x:?}, Edit's at {placed:?}"
            );
            let folds = to_kernel(m, pose.apply2(sheet[i]));
            assert!(
                close(x, folds, tol),
                "{case}: face {e} point {i} at {x:?}, Fold's at {folds:?}"
            );
            // The material vertex is this point: where it lies on the sheet,
            // and where the face it was welded from puts it.
            let v = material.faces[e][i];
            let [sx, sy] = material.sheet[v];
            let on_sheet = frame.to_sheet([sx, sy]);
            assert!(
                (on_sheet[0] - sheet[i][0]).hypot(on_sheet[1] - sheet[i][1]) <= TOL,
                "{case}: face {e} point {i}'s material is at {on_sheet:?} on the sheet"
            );
            assert!(
                close(material.positions[v], x, tol),
                "{case}: face {e} point {i}'s material lies at {:?}",
                material.positions[v]
            );
        }
        // The front's normal, read through `S` (the scale is a length's).
        let n = pose.normal();
        let through = unit(sub(to_kernel(m, n), to_kernel(m, [0.0; 3])));
        assert!(
            close(face_normal(model, e), through, 1e-9),
            "{case}: face {e}'s normal"
        );
        let f = parts.face_position(id).unwrap_or_else(|| unreachable!());
        let (plane, facing) = face_plane(model, e);
        assert_eq!(plane, state.plane_of()[f], "{case}: face {e}'s plane");
        let [up, ..] = plane_frame(model, plane);
        let looks_up = dot(face_normal(model, e), up) >= 0.0;
        assert_eq!(facing, if looks_up { 1 } else { -1 }, "{case}: face {e}");
    }
}

/// Every edge of the render model runs along its crease, between the faces
/// on its two sides.
fn edges_are_creases(state: &SpatialState, spatial: &SpatialScene, case: &str) {
    let parts = state.parts();
    let model = &spatial.render;
    let m = &spatial.model_to_kernel;
    let tol = TOL * kernel_scale(m);
    for (edge, &id) in spatial.edge_ids.iter().enumerate() {
        let crease = parts
            .creases
            .iter()
            .find(|c| c.id == id)
            .unwrap_or_else(|| panic!("{case}: edge {edge} names crease {id}"));
        let attr = &model.edge_attr[edge * FOLDED_3D_EDGE_ATTR_STRIDE..];
        let e = attr[0] as usize;
        let pose = state
            .pose(spatial.face_ids[e])
            .unwrap_or_else(|| unreachable!());
        let ends = crease
            .vertices
            .map(|v| to_kernel(m, pose.apply2(parts.vertices[v.0 as usize])));
        let at = [0, 1].map(|k| point3(&model.edge_points, 2 * edge + k));
        let along = (close(at[0], ends[0], tol) && close(at[1], ends[1], tol))
            || (close(at[0], ends[1], tol) && close(at[1], ends[0], tol));
        assert!(along, "{case}: edge {edge} is not crease {id}");
    }
}

/// Every cell lies in its plane and inside every face of its stack, and
/// each two faces next to each other in its stack lie as Fold's order says,
/// read on the payload's own up and normals.
fn cells_stack_as_the_order_does(state: &SpatialState, spatial: &SpatialScene, case: &str) {
    let parts = state.parts();
    let model = &spatial.render;
    let m = &spatial.model_to_kernel;
    let tol = TOL * kernel_scale(m);
    let mut covered = vec![false; parts.faces.len()];
    for c in 0..model.cell_count as usize {
        let (plane, ring, stack, undetermined) = cell(model, c);
        assert_eq!(undetermined, 0, "{case}: cell {c}");
        let [up, origin, ..] = plane_frame(model, plane);
        for &x in &ring {
            assert!(
                dot(sub(x, origin), up).abs() <= tol,
                "{case}: cell {c} off its plane"
            );
        }
        let n = ring.len() as f64;
        let centre = ring.iter().fold([0.0; 3], |s, x| {
            [s[0] + x[0] / n, s[1] + x[1] / n, s[2] + x[2] / n]
        });
        for &e in &stack {
            covered[e] = true;
            assert_eq!(face_plane(model, e).0, plane, "{case}: cell {c}");
            let id = spatial.face_ids[e];
            let pose = state.pose(id).unwrap_or_else(|| unreachable!());
            let sheet = pose.inverse().apply(from_kernel(m, centre));
            assert_eq!(
                face_holding(parts, [sheet[0], sheet[1]]),
                Some(id),
                "{case}: cell {c} is not inside face {e}"
            );
        }
        for pair in stack.windows(2) {
            let (upper, lower) = (spatial.face_ids[pair[0]], spatial.face_ids[pair[1]]);
            let (nu, nl) = (face_normal(model, pair[0]), face_normal(model, pair[1]));
            // `upper` lies on the side of `lower` its plane's up points to.
            let on_front = dot(nl, up) > 0.0;
            let side = parts.order.side(upper, lower, dot(nu, nl) > 0.0);
            assert_eq!(
                side,
                Some(on_front),
                "{case}: cell {c} stacks {upper} over {lower}"
            );
        }
    }
    assert!(covered.iter().all(|&c| c), "{case}: a face in no cell");
}
