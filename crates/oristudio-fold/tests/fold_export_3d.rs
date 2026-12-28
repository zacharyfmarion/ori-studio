//! The FOLD export of a path through 3D states
//! (`implementation-plans/fold-3d-folds.md`, "Downstream", "FOLD export";
//! Phase 4, "3D FOLD step frames"):
//!
//! - **The conventions.** A 3D state's frame is the 3D writer's
//!   (`oristudio-cp/src/folding3d/interchange.rs`): `3D` and never
//!   `nonSelfIntersecting`, `[x, y, z]` vertices, signed fold angles,
//!   `faceOrders` for coplanar pairs only, a 3×4 matrix per face and the
//!   marker at schema 2, numbered as a flat frame is. A flat state on the
//!   same path keeps its flat frame, and the whole file is capped.
//! - **Read by itself.** With no state at hand, a 3D frame gives back each
//!   crease's signed angle from its own geometry, each face's sheet polygon
//!   through its inverse matrix, and its `faceOrders` as sides that the
//!   state's planes read the same way along their up.
//! - **Read back through Edit.** Edit has no reader for a folded-form frame:
//!   its FOLD import opens the root and refuses a `foldedForm` frame as a
//!   crease pattern (`io/fold.rs`, `reject_unrepresentable_geometry`), and
//!   `interchange.rs` only writes. So the round trip is Edit's: its FOLD
//!   import opens the root with the open creases at their angles, and its 3D
//!   figure of that root, folded with the order the frame states (each face
//!   named by a witness read off the frame), is accepted, folds every crease
//!   by the frame's angle, puts the paper where the frame does (every
//!   distance between two vertices, to 1e-6 of the sheet), holds each face's
//!   front where the frame's matrix does, and stacks every cell as the
//!   frame's `faceOrders` say, read by FOLD's rule against the frame's ring
//!   normals. Edit takes a given order without judging it, so this proves the
//!   two read a triple alike; that each triple is the state's own stacking is
//!   the plane-view test's. Figures whose arrangement Edit cannot trace
//!   (paper that only touches) are counted, as `tests/spatial_send.rs` counts
//!   them.
//! - **The repo's FOLD checks** (`treemaker_fold`: references, arities,
//!   lengths, faces against edges, at most two faces an edge) pass on the
//!   root and every frame, and Edit keeps every step frame when it saves.
//!
//! On the fixture's path (`tests/fixtures/fold-examples/raise-flap-3d.osf`:
//! the right half raised, then a corner raised beside it), a book raised by
//! three angles, turned over and rotated, and the raised states of the
//! random campaign (`tests/random.rs`'s digest seeds), whose properties are
//! asserted and never their counts.

#![cfg(feature = "kernel")]

mod payload;
mod spatial_support;
mod support;
mod thick;

use std::collections::BTreeMap;

use oristudio_cp::folding::FoldedFigureModel;
use oristudio_cp::folding3d::{
    FOLDED_3D_CELL_ATTR_STRIDE, FOLDED_3D_FACE_ATTR_STRIDE, Fold3dGivenOrder, Fold3dSession,
    Fold3dVerdict,
};
use oristudio_cp::geometry::LineSegment;
use oristudio_cp::io::fold::{
    export_fold_file_document_json, import_fold_file_document_json, import_fold_file_json,
};
use oristudio_fold::fold_file::{
    FACES_MATRIX_3D_KEY, FACES_MATRIX_KEY, FILE_CLASSES, FOLD_STEP_MARKER,
    export_fold_path_with_cap, is_step_frame, spatial_step_frame_size, step_frame, step_frame_size,
};
use oristudio_fold::random::{Op, Outcome, Rng, Sequence};
use oristudio_fold::reversal::StateRef;
use oristudio_fold::spatial::Vec3;
use oristudio_fold::{
    CreaseKind, Direction, FoldExportError, FoldParent, KernelFrame, Letter, Normalised,
    SpatialFold, SpatialState, State, TurnAxis, export_fold_path, export_fold_path_json,
    fold_cp_to_model, spatial_cp_to_model,
};
use oristudio_geometry::convex;
use serde_json::{Value, json};
use spatial_support::{square, turn};
use support::{Point, all, fold, side, through, x_eq, y_eq};
use treemaker_fold::{
    Assignment, FoldDocument, build_edges_faces, build_faces_edges, validate_basic,
};

// ---------------------------------------------------------------------------
// Paths
// ---------------------------------------------------------------------------

/// A state on a path, owned.
enum Held {
    Flat(State),
    Spatial(SpatialState),
}

impl Held {
    fn as_ref(&self) -> StateRef<'_> {
        match self {
            Held::Flat(state) => StateRef::Flat(state),
            Held::Spatial(state) => StateRef::Spatial(state),
        }
    }

    fn spatial(&self) -> Option<&SpatialState> {
        match self {
            Held::Flat(_) => None,
            Held::Spatial(state) => Some(state),
        }
    }
}

fn refs(path: &[Held]) -> Vec<StateRef<'_>> {
    path.iter().map(Held::as_ref).collect()
}

fn landed_3d(parent: FoldParent<'_>, op: &SpatialFold, case: &str) -> SpatialState {
    match parent.fold(op) {
        Ok(landed) => match landed.state {
            Normalised::Spatial(state) => state,
            Normalised::Flat { .. } => panic!("{case}: landed flat"),
        },
        Err(refused) => panic!("{case}: refused as {}: {refused}", refused.code()),
    }
}

/// The fixture's open path: the square, its right half raised to 90° about
/// x = 0.5 (a valley), then the bottom left corner raised to 90° beside it.
fn fixture_path() -> Vec<Held> {
    let sheet = square();
    let half = all(x_eq(0.5), [0.75, 0.5], Direction::Valley);
    let raise =
        SpatialFold::from_plain(&sheet, &half, turn(90.0)).unwrap_or_else(|| panic!("a 3D op"));
    let raised = landed_3d(FoldParent::Flat(&sheet), &raise, "the right half");
    let corner_line = through([0.0, 0.25], [0.25, 0.0]);
    let corner = SpatialFold::new(
        [0.05, 0.05],
        corner_line,
        side(&corner_line, [0.05, 0.05]),
        Letter::Valley,
        turn(90.0),
    );
    let both = landed_3d(FoldParent::Spatial(&raised), &corner, "the corner");
    vec![
        Held::Flat(sheet),
        Held::Spatial(raised),
        Held::Spatial(both),
    ]
}

/// The square folded in half along x = 0.5 (the right half over), then the
/// whole book raised by `degrees` about y = 0.5: a raised stack of two
/// layers beside a stack of two on the table.
fn raised_book_path(degrees: f64) -> Vec<Held> {
    let sheet = square();
    let book = fold(&sheet, &all(x_eq(0.5), [0.75, 0.5], Direction::Valley)).state;
    let op = all(y_eq(0.5), [0.25, 0.75], Direction::Valley);
    let raise =
        SpatialFold::from_plain(&book, &op, turn(degrees)).unwrap_or_else(|| panic!("a 3D op"));
    let raised = landed_3d(FoldParent::Flat(&book), &raise, "the book");
    vec![Held::Flat(sheet), Held::Flat(book), Held::Spatial(raised)]
}

/// The book raised to 90°, then turned over and rotated a quarter turn: its
/// home camera turned, the paper the same.
fn turned_book_path() -> Vec<Held> {
    let mut path = raised_book_path(90.0);
    let Some(raised) = path.last().and_then(Held::spatial).cloned() else {
        unreachable!()
    };
    let turned = raised.turn_over_about(TurnAxis::Vertical);
    let rotated = turned.rotate(std::f64::consts::FRAC_PI_2);
    path.push(Held::Spatial(turned));
    path.push(Held::Spatial(rotated));
    path
}

/// Raised states of the digest campaign's first `sequences` sequences per
/// seed, each with its flat parent: each plain fold it lands, raised from
/// its parent by 90° and by a seeded random turn, where that lands a 3D state
/// (as `tests/spatial_send.rs` draws them).
fn raised_campaign_paths(sequences: u64) -> Vec<(String, Vec<Held>)> {
    let mut rng = Rng::new(0x5e_4d_70_ed);
    let mut out = Vec::new();
    for seed in 2..6u64 {
        for sequence in 0..sequences {
            let named = seed.wrapping_mul(0x2545_f491_4f6c_dd1d) ^ sequence;
            let drawn = Sequence::new(named, 12, 160).unwrap_or_else(|e| panic!("{e}"));
            for step in drawn {
                let (Op::Fold(op), Outcome::Landed(_)) = (&step.op, &step.outcome) else {
                    continue;
                };
                let random = turn(1.0 + 178.0 * rng.next_f64());
                for by in [turn(90.0), random] {
                    let Some(raise) = SpatialFold::from_plain(&step.parent, op, by) else {
                        continue;
                    };
                    if let Ok(landed) = FoldParent::Flat(&step.parent).fold(&raise)
                        && let Normalised::Spatial(state) = landed.state
                    {
                        let case = format!(
                            "seed {seed} sequence {sequence} step {} raised {}°",
                            step.parent.step() + 1,
                            by.degrees()
                        );
                        out.push((
                            case,
                            vec![Held::Flat(step.parent.clone()), Held::Spatial(state)],
                        ));
                    }
                }
            }
        }
    }
    out
}

fn named_paths() -> Vec<(String, Vec<Held>)> {
    let mut paths = vec![("the fixture's path".to_string(), fixture_path())];
    for degrees in [15.0, 90.0, 137.5] {
        paths.push((
            format!("the book raised {degrees}°"),
            raised_book_path(degrees),
        ));
    }
    paths.push((
        "the book turned over and rotated".to_string(),
        turned_book_path(),
    ));
    paths
}

fn every_path() -> Vec<(String, Vec<Held>)> {
    let mut paths = named_paths();
    paths.extend(raised_campaign_paths(2));
    paths
}

fn export(path: &[Held]) -> FoldDocument {
    export_fold_path(&refs(path), Some("Sequence")).unwrap_or_else(|e| panic!("{e}"))
}

// ---------------------------------------------------------------------------
// Reading a frame by itself
// ---------------------------------------------------------------------------

fn sub(a: Vec3, b: Vec3) -> Vec3 {
    [a[0] - b[0], a[1] - b[1], a[2] - b[2]]
}

fn dot(a: Vec3, b: Vec3) -> f64 {
    a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
}

fn cross(a: Vec3, b: Vec3) -> Vec3 {
    [
        a[1] * b[2] - a[2] * b[1],
        a[2] * b[0] - a[0] * b[2],
        a[0] * b[1] - a[1] * b[0],
    ]
}

fn norm(a: Vec3) -> f64 {
    dot(a, a).sqrt()
}

fn unit(a: Vec3) -> Vec3 {
    let n = norm(a);
    [a[0] / n, a[1] / n, a[2] / n]
}

fn vertex(frame: &FoldDocument, v: usize) -> Vec3 {
    let c = &frame.vertices_coords[v];
    assert_eq!(c.len(), 3, "a 3D frame's vertex has three coordinates");
    [c[0], c[1], c[2]]
}

fn ring(frame: &FoldDocument, f: usize) -> Vec<Vec3> {
    frame.faces_vertices[f]
        .iter()
        .map(|&v| vertex(frame, v))
        .collect()
}

/// The right-hand normal of a face's ring as the frame winds it (Newell's).
fn winding_normal(frame: &FoldDocument, f: usize) -> Vec3 {
    let points = ring(frame, f);
    let mut n = [0.0; 3];
    for i in 0..points.len() {
        let (a, b) = (points[i], points[(i + 1) % points.len()]);
        n[0] += (a[1] - b[1]) * (a[2] + b[2]);
        n[1] += (a[2] - b[2]) * (a[0] + b[0]);
        n[2] += (a[0] - b[0]) * (a[1] + b[1]);
    }
    unit(n)
}

fn centroid3(points: &[Vec3]) -> Vec3 {
    let n = points.len() as f64;
    let s = points
        .iter()
        .fold([0.0; 3], |s, p| [s[0] + p[0], s[1] + p[1], s[2] + p[2]]);
    [s[0] / n, s[1] / n, s[2] / n]
}

/// A face's 3×4 matrix `[R | t]`, row by row.
fn matrix(frame: &FoldDocument, f: usize) -> [f64; 12] {
    let row: Vec<f64> = frame.extra[FACES_MATRIX_3D_KEY][f]
        .as_array()
        .unwrap_or_else(|| panic!("face {f} has no matrix"))
        .iter()
        .filter_map(Value::as_f64)
        .collect();
    row.try_into()
        .unwrap_or_else(|r: Vec<f64>| panic!("face {f}: {} entries", r.len()))
}

fn rotation(m: &[f64; 12]) -> [[f64; 3]; 3] {
    [[m[0], m[1], m[2]], [m[4], m[5], m[6]], [m[8], m[9], m[10]]]
}

fn apply(m: &[f64; 12], p: Vec3) -> Vec3 {
    let r = rotation(m);
    [
        dot(r[0], p) + m[3],
        dot(r[1], p) + m[7],
        dot(r[2], p) + m[11],
    ]
}

/// The inverse of a rigid motion's matrix on a frame point: `Rᵀ (x − t)`.
fn pull_back(m: &[f64; 12], x: Vec3) -> Vec3 {
    let r = rotation(m);
    let d = sub(x, [m[3], m[7], m[11]]);
    [
        r[0][0] * d[0] + r[1][0] * d[1] + r[2][0] * d[2],
        r[0][1] * d[0] + r[1][1] * d[1] + r[2][1] * d[2],
        r[0][2] * d[0] + r[1][2] * d[1] + r[2][2] * d[2],
    ]
}

/// The face's front as its matrix carries it: the third column.
fn front(m: &[f64; 12]) -> Vec3 {
    [m[2], m[6], m[10]]
}

/// A face's sheet polygon, read off the frame: its ring pulled back through
/// its matrix.
fn sheet_ring(frame: &FoldDocument, f: usize) -> Vec<Point> {
    let m = matrix(frame, f);
    ring(frame, f)
        .into_iter()
        .map(|x| {
            let p = pull_back(&m, x);
            assert!(
                p[2].abs() < 1e-9,
                "face {f} pulls back off the sheet: {p:?}"
            );
            [p[0], p[1]]
        })
        .collect()
}

/// Whether `f` lies on `g`'s front side, read off the frame's `faceOrders`:
/// `[f, g, s]` says it, and `[g, f, s]` says it through how the two fronts
/// look (`SideOrder`'s rule). None when the frame orders no such pair.
fn frame_side(frame: &FoldDocument, f: usize, g: usize, same_facing: bool) -> Option<bool> {
    let (f, g) = (f as i64, g as i64);
    frame.face_orders.iter().find_map(|&[a, b, s]| {
        if (a, b) == (f, g) {
            Some(s == 1)
        } else if (a, b) == (g, f) {
            let g_on_f_front = s == 1;
            Some(if same_facing {
                !g_on_f_front
            } else {
                g_on_f_front
            })
        } else {
            None
        }
    })
}

// ---------------------------------------------------------------------------
// The conventions
// ---------------------------------------------------------------------------

#[test]
fn a_3d_states_frame_is_in_the_3d_writers_conventions() {
    let mut frames = 0;
    for (name, path) in every_path() {
        let doc = export(&path);
        assert_eq!(doc.extra["file_classes"], json!(FILE_CLASSES), "{name}");
        assert_eq!(
            doc.file_frames.len(),
            path.len(),
            "{name}: one frame per state"
        );
        assert!(doc.file_frames.iter().all(is_step_frame), "{name}");
        for (held, frame) in path.iter().zip(&doc.file_frames) {
            let Held::Spatial(state) = held else {
                // A flat state's frame is the flat writer's, unchanged.
                let Held::Flat(state) = held else {
                    unreachable!()
                };
                let flat = step_frame(state).unwrap_or_else(|e| panic!("{e}"));
                assert_eq!(frame, &flat, "{name}: a flat state's frame");
                continue;
            };
            let parts = state.parts();
            let at = format!("{name} step {}", parts.step);
            frames += 1;
            assert_eq!(frame.frame_classes, vec!["foldedForm".to_string()], "{at}");
            assert_eq!(frame.frame_parent, Some(0));
            assert_eq!(frame.frame_inherit, Some(false));
            assert_eq!(
                frame.extra["frame_attributes"],
                json!(["3D", "manifold", "orientable", "convexFaces"]),
                "{at}: 3D, and never nonSelfIntersecting"
            );
            assert_eq!(
                frame.extra[FOLD_STEP_MARKER],
                json!({
                    "schema": 2,
                    "step": parts.step,
                    "view": { "flipped": parts.view.flipped, "rotation": parts.view.rotation },
                }),
                "{at}"
            );
            assert!(
                !frame.extra.contains_key(FACES_MATRIX_KEY),
                "{at}: no 2D matrices"
            );

            // Numbered as a flat frame: a vertex per vertex, an edge per
            // crease, a face per face, in the state's order.
            assert_eq!(frame.vertices_coords.len(), parts.vertices.len(), "{at}");
            assert!(frame.vertices_coords.iter().all(|c| c.len() == 3), "{at}");
            assert_eq!(frame.edges_vertices.len(), parts.creases.len(), "{at}");
            let mut open = 0;
            for (k, crease) in parts.creases.iter().enumerate() {
                assert_eq!(
                    frame.edges_vertices[k],
                    crease.vertices.map(|v| v.0 as usize),
                    "{at}"
                );
                let degrees = parts.open.get(&crease.id).map(|a| a.degrees());
                open += usize::from(degrees.is_some());
                let (assignment, angle) = match crease.kind {
                    CreaseKind::Border => (Assignment::Boundary, 0.0),
                    CreaseKind::Folded(Letter::Valley) => {
                        (Assignment::Valley, degrees.unwrap_or(180.0))
                    }
                    CreaseKind::Folded(Letter::Mountain) => {
                        (Assignment::Mountain, -degrees.unwrap_or(180.0))
                    }
                    CreaseKind::Flat(_) => (Assignment::Flat, 0.0),
                };
                assert_eq!(frame.edges_assignment[k], assignment, "{at}: {}", crease.id);
                assert_eq!(
                    frame.edges_fold_angle[k],
                    Some(angle),
                    "{at}: {}",
                    crease.id
                );
            }
            assert!(open > 0, "{at}: a 3D state has an open crease");
            let rings: Vec<Vec<usize>> = parts
                .faces
                .iter()
                .map(|f| f.ring.iter().map(|v| v.0 as usize).collect())
                .collect();
            assert_eq!(frame.faces_vertices, rings, "{at}");

            // Every pair the state holds, and no other.
            assert_eq!(frame.face_orders.len(), parts.order.len(), "{at}");
            for (pair, lo_on_hi_front) in parts.order.pairs() {
                let position = |id| state.face_position(id).unwrap_or_else(|| unreachable!());
                let triple = [
                    position(pair.lo()) as i64,
                    position(pair.hi()) as i64,
                    if lo_on_hi_front { 1 } else { -1 },
                ];
                assert!(frame.face_orders.contains(&triple), "{at}: {triple:?}");
            }

            // A rigid, proper motion per face, taking its sheet ring onto the
            // frame's, as the camera shows the state's placement.
            let camera = oristudio_fold::spatial::Pose::embed(&parts.view.transform());
            assert_eq!(
                frame.extra[FACES_MATRIX_3D_KEY].as_array().map(Vec::len),
                Some(parts.faces.len()),
                "{at}"
            );
            for (f, face) in parts.faces.iter().enumerate() {
                let m = matrix(frame, f);
                let r = rotation(&m);
                for i in 0..3 {
                    for j in 0..3 {
                        let rtr = (0..3).map(|k| r[k][i] * r[k][j]).sum::<f64>();
                        let want = if i == j { 1.0 } else { 0.0 };
                        assert!((rtr - want).abs() < 1e-12, "{at}: face {f} is not rigid");
                    }
                }
                assert!(
                    (dot(r[0], cross(r[1], r[2])) - 1.0).abs() < 1e-12,
                    "{at}: face {f} is turned inside out"
                );
                let placed = camera.compose(&state.poses()[f]);
                for v in &face.ring {
                    let p = parts.vertices[v.0 as usize];
                    let q = vertex(frame, v.0 as usize);
                    let mapped = apply(&m, [p[0], p[1], 0.0]);
                    assert!(
                        norm(sub(mapped, q)) < 1e-9,
                        "{at}: {v} maps to {mapped:?}, the frame has {q:?}"
                    );
                    assert!(norm(sub(placed.apply2(p), q)) < 1e-9, "{at}: {v}");
                }
            }
        }
    }
    assert!(frames >= 20, "only {frames} 3D frames");
}

/// The root is what Send to Edit hands over for the path's last state, and
/// Edit's FOLD import opens it to the bit: a 3D state's open creases at
/// their angles, a flat state's classic.
#[test]
fn the_root_is_the_last_states_send_and_edit_opens_it() {
    for (name, path) in named_paths() {
        for end in 1..=path.len() {
            let prefix = &path[..end];
            let text = export_fold_path_json(&refs(prefix), Some("Sequence"))
                .unwrap_or_else(|e| panic!("{e}"));
            let opened =
                import_fold_file_document_json(&text).unwrap_or_else(|e| panic!("{name}: {e}"));
            let want = match &prefix[end - 1] {
                Held::Flat(state) => fold_cp_to_model(state),
                Held::Spatial(state) => spatial_cp_to_model(state.parts()),
            };
            assert_eq!(opened.crease_pattern, want, "{name}: path of {end}");
            assert_eq!(
                opened
                    .crease_pattern
                    .line_segments
                    .iter()
                    .any(|s| s.fold_magnitude.is_some()),
                prefix[end - 1].spatial().is_some(),
                "{name}: path of {end}: open angles exactly when it ends 3D"
            );
        }
    }
}

/// Turning a 3D state over turns its frame half a turn about the display's
/// vertical axis (x and z change sign), rotating turns it about z; the
/// paper, its angles and its triples are the same.
#[test]
fn turning_a_3d_state_over_turns_its_frame_and_keeps_its_triples() {
    let path = turned_book_path();
    let doc = export(&path);
    let [raised, turned, rotated] = [2, 3, 4].map(|i| &doc.file_frames[i]);
    assert!(!raised.face_orders.is_empty());
    for v in 0..raised.vertices_coords.len() {
        let [x, y, z] = vertex(raised, v);
        assert_eq!(vertex(turned, v), [-x, y, -z], "v{v}");
        let [tx, ty, tz] = vertex(turned, v);
        let [rx, ry, rz] = vertex(rotated, v);
        assert!(
            (rx + ty).abs() < 1e-12 && (ry - tx).abs() < 1e-12 && rz == tz,
            "v{v}: a quarter turn"
        );
    }
    for frame in [turned, rotated] {
        assert_eq!(frame.face_orders, raised.face_orders);
        assert_eq!(frame.edges_assignment, raised.edges_assignment);
        assert_eq!(frame.edges_fold_angle, raised.edges_fold_angle);
    }
    assert_eq!(
        turned.extra[FOLD_STEP_MARKER]["view"]["flipped"],
        json!(true)
    );
}

/// The cap is held against the whole file, 3D frames counted as they are
/// written.
#[test]
fn the_whole_file_is_capped_with_its_3d_frames() {
    let path = turned_book_path();
    let doc = export(&path);
    let size = |f: &FoldDocument| {
        f.vertices_coords.len()
            + f.faces_vertices.iter().map(Vec::len).sum::<usize>()
            + f.face_orders.len()
    };
    for (held, frame) in path.iter().zip(&doc.file_frames) {
        let counted = match held {
            Held::Flat(state) => step_frame_size(state),
            Held::Spatial(state) => spatial_step_frame_size(state),
        };
        assert_eq!(counted.elements(), size(frame));
    }
    let total = size(&doc) + doc.file_frames.iter().map(size).sum::<usize>();
    let path = refs(&path);
    assert!(export_fold_path_with_cap(&path, None, total).is_ok());
    match export_fold_path_with_cap(&path, None, total - 1) {
        Err(FoldExportError::TooLarge(e)) => {
            assert_eq!((e.size.elements(), e.cap), (total, total - 1));
        }
        other => panic!("expected the cap to refuse, got {other:?}"),
    }
}

// ---------------------------------------------------------------------------
// Read by itself
// ---------------------------------------------------------------------------

/// With no state at hand, each crease's signed angle comes back from the
/// frame's geometry: the angle between its two faces' ring normals, valley
/// where each face's front looks toward the other face. Each ring winds about
/// its matrix's front, and pulls back onto the sheet polygon it came from.
#[test]
fn read_by_itself_a_3d_frame_gives_back_its_angles_and_its_sheet() {
    let mut open = 0;
    for (name, path) in every_path() {
        let doc = export(&path);
        for (held, frame) in path.iter().zip(&doc.file_frames) {
            let Some(state) = held.spatial() else {
                continue;
            };
            let parts = state.parts();
            let at = format!("{name} step {}", parts.step);
            let faces_edges = build_faces_edges(frame).unwrap_or_else(|e| panic!("{at}: {e}"));
            let edges_faces = build_edges_faces(frame).unwrap_or_else(|e| panic!("{at}: {e}"));
            assert_eq!(faces_edges.len(), frame.faces_vertices.len());
            for f in 0..frame.faces_vertices.len() {
                let n = winding_normal(frame, f);
                assert!(
                    norm(sub(n, front(&matrix(frame, f)))) < 1e-9,
                    "{at}: face {f} winds about its front"
                );
                let sheet = sheet_ring(frame, f);
                for (p, v) in sheet.iter().zip(&parts.faces[f].ring) {
                    let q = parts.vertices[v.0 as usize];
                    assert!(
                        (p[0] - q[0]).abs() < 1e-9 && (p[1] - q[1]).abs() < 1e-9,
                        "{at}: face {f} pulls back to {p:?}, the sheet has {q:?}"
                    );
                }
            }
            for (k, faces) in edges_faces.iter().enumerate() {
                let assignment = frame.edges_assignment[k];
                let angle = frame.edges_fold_angle[k].unwrap_or_else(|| panic!("{at}: e{k}"));
                let [f, g] = faces[..] else {
                    assert_eq!(faces.len(), 1, "{at}: e{k}");
                    assert_eq!(assignment, Assignment::Boundary, "{at}: e{k}");
                    continue;
                };
                let (nf, ng) = (winding_normal(frame, f), winding_normal(frame, g));
                // atan2 rather than acos: acos loses half its digits beside
                // ±1, which is where a flat or folded-flat crease sits.
                let between = norm(cross(nf, ng)).atan2(dot(nf, ng)).to_degrees();
                assert!(
                    (between - angle.abs()).abs() < 1e-6,
                    "{at}: e{k} is at {angle}°, its faces at {between}°"
                );
                let signed = match assignment {
                    Assignment::Valley => angle > 0.0,
                    Assignment::Mountain => angle < 0.0,
                    Assignment::Flat => angle == 0.0,
                    other => panic!("{at}: e{k} between two faces is {other:?}"),
                };
                assert!(signed, "{at}: e{k} is {assignment:?} at {angle}°");
                if angle.abs() > 1e-6 && angle.abs() < 180.0 - 1e-6 {
                    open += 1;
                    let [a, b] = frame.edges_vertices[k];
                    let mid = centroid3(&[vertex(frame, a), vertex(frame, b)]);
                    let toward_g = dot(nf, sub(centroid3(&ring(frame, g)), mid));
                    let toward_f = dot(ng, sub(centroid3(&ring(frame, f)), mid));
                    assert_eq!(
                        toward_g > 0.0,
                        angle > 0.0,
                        "{at}: e{k} at {angle}° turns g to f's {} side",
                        if toward_g > 0.0 { "front" } else { "back" }
                    );
                    assert_eq!(toward_f > 0.0, angle > 0.0, "{at}: e{k}");
                }
            }
        }
    }
    assert!(open > 20, "only {open} open creases read");
}

/// `faceOrders` names coplanar pairs only, and reads as the state's planes
/// read their stacks: `f` above `g` along the plane's up puts `f` on the
/// side `g`'s ring normal points to exactly when that normal looks up.
#[test]
fn face_orders_are_coplanar_pairs_signed_against_the_second_faces_normal() {
    let mut checked = 0;
    for (name, path) in every_path() {
        let doc = export(&path);
        for (held, frame) in path.iter().zip(&doc.file_frames) {
            let Some(state) = held.spatial() else {
                continue;
            };
            let parts = state.parts();
            let at = format!("{name} step {}", parts.step);
            let camera = oristudio_fold::spatial::Pose::embed(&parts.view.transform());
            for &[f, g, s] in &frame.face_orders {
                let (f, g) = (f as usize, g as usize);
                let (nf, ng) = (winding_normal(frame, f), winding_normal(frame, g));
                assert!(
                    norm(cross(nf, ng)) < 1e-9,
                    "{at}: {f} and {g} are not parallel"
                );
                for p in ring(frame, f) {
                    let off = dot(ng, sub(p, vertex(frame, frame.faces_vertices[g][0])));
                    assert!(off.abs() < 1e-9, "{at}: {f} lies {off} off {g}'s plane");
                }
                let (fid, gid) = (parts.faces[f].id, parts.faces[g].id);
                let plane = state.plane_of()[g];
                assert_eq!(state.plane_of()[f], plane, "{at}");
                let up = camera.rotate(state.planes()[plane].frame().up);
                let above = state
                    .plane_view_of(fid)
                    .and_then(|view| view.order().above(fid, gid))
                    .unwrap_or_else(|| panic!("{at}: the plane does not stack {f} and {g}"));
                let normal_up = dot(ng, up) > 0.0;
                assert_eq!(
                    s,
                    if above == normal_up { 1 } else { -1 },
                    "{at}: [{f}, {g}, {s}]"
                );
                checked += 1;
            }
        }
    }
    assert!(checked > 20, "only {checked} triples");
}

// ---------------------------------------------------------------------------
// Read back through Edit
// ---------------------------------------------------------------------------

/// Whether `p` lies inside `ring` (even-odd).
fn inside(ring: &[Point], p: Point) -> bool {
    let mut odd = false;
    for i in 0..ring.len() {
        let (a, b) = (ring[i], ring[(i + 1) % ring.len()]);
        if (a[1] > p[1]) != (b[1] > p[1])
            && p[0] < a[0] + (p[1] - a[1]) / (b[1] - a[1]) * (b[0] - a[0])
        {
            odd = !odd;
        }
    }
    odd
}

fn close(a: Point, b: Point, tol: f64) -> bool {
    (a[0] - b[0]).abs() <= tol && (a[1] - b[1]).abs() <= tol
}

/// Whether the model point `p` lies on the segment from `a` to `b`.
fn on_segment(p: Point, a: Point, b: Point) -> bool {
    let (d, e) = ([b[0] - a[0], b[1] - a[1]], [p[0] - a[0], p[1] - a[1]]);
    let length = d[0].hypot(d[1]);
    let across = (d[0] * e[1] - d[1] * e[0]) / length;
    let along = (d[0] * e[0] + d[1] * e[1]) / length;
    across.abs() < 1e-7 && along > -1e-7 && along < length + 1e-7
}

/// What Edit's figure of one file came to.
#[derive(Debug, PartialEq, Eq, PartialOrd, Ord)]
enum Read {
    /// Folded with the frame's order, every cell stacked as the frame says.
    Folded,
    /// Edit's arrangement did not trace: drawn with no layer order.
    NoArrangement,
}

/// Open the file whose last frame is `frame` in Edit: its FOLD import, then
/// its 3D figure of the root with the order `frame` states (faces named by
/// witnesses read off the frame), held against the frame (module docs).
fn assert_edit_reads_the_frame_back(
    text: &str,
    frame: &FoldDocument,
    kernel: &KernelFrame,
    case: &str,
) -> Read {
    let opened = import_fold_file_document_json(text).unwrap_or_else(|e| panic!("{case}: {e}"));
    let segments: Vec<LineSegment> = opened
        .crease_pattern
        .line_segments
        .iter()
        .filter(|s| s.color.is_folding_line())
        .cloned()
        .collect();
    let faces = frame.faces_vertices.len();
    let witness: Vec<Point> = (0..faces)
        .map(|f| {
            let sheet = sheet_ring(frame, f);
            kernel.to_model(convex::centroid(&sheet).unwrap_or_else(|| unreachable!()))
        })
        .collect();
    let order = Fold3dGivenOrder {
        faces: witness.clone(),
        orders: frame
            .face_orders
            .iter()
            .map(|&[f, g, s]| (f as u32, g as u32, s as i8))
            .collect(),
        // A file names no cells: Edit's figure traces its own.
        cells: Vec::new(),
    };
    let session =
        Fold3dSession::with_given_order(&segments, 1, FoldedFigureModel::default(), order)
            .unwrap_or_else(|e| panic!("{case}: Edit's figure of the file: {e}"));
    let placement = &session.admission().placement;

    // Every crease Edit folds, by the frame's angle for the crease it lies on.
    let mut creases = 0;
    for (line, segment) in segments.iter().enumerate() {
        let Some(radians) = placement.fold_angle_radians(line) else {
            continue;
        };
        let (a, b) = ([segment.a.x, segment.a.y], [segment.b.x, segment.b.y]);
        let k = frame
            .edges_vertices
            .iter()
            .position(|&[u, w]| {
                let (u, w) = (sheet_point(frame, u), sheet_point(frame, w));
                let (u, w) = (kernel.to_model(u), kernel.to_model(w));
                on_segment(a, u, w) && on_segment(b, u, w)
            })
            .unwrap_or_else(|| panic!("{case}: Edit's line {line} lies on no crease"));
        let angle = frame.edges_fold_angle[k].unwrap_or_else(|| unreachable!());
        assert!(
            (radians.to_degrees() - angle).abs() < 1e-9,
            "{case}: Edit folds e{k} by {}°, the frame says {angle}°",
            radians.to_degrees()
        );
        creases += 1;
    }
    assert!(creases > 0, "{case}: Edit folded no crease");

    // The paper where the frame puts it: every distance between two
    // vertices both hold, to 1e-6 of the sheet.
    let scale = {
        let (p, q) = (sheet_point(frame, 0), sheet_point(frame, 1));
        let (mp, mq) = (kernel.to_model(p), kernel.to_model(q));
        (mp[0] - mq[0]).hypot(mp[1] - mq[1]) / (p[0] - q[0]).hypot(p[1] - q[1])
    };
    let mut matched: Vec<(Vec3, Vec3)> = Vec::new();
    for v in 0..frame.vertices_coords.len() {
        let m = kernel.to_model(sheet_point(frame, v));
        let Some(a) = placement
            .points
            .iter()
            .position(|p| close([p.x, p.y], m, 1e-7))
        else {
            continue;
        };
        let image = placement
            .rings
            .iter()
            .enumerate()
            .find_map(|(e, ring)| {
                let slot = ring.iter().position(|&w| w == a)?;
                placement.face_points[e].get(slot).copied()
            })
            .unwrap_or_else(|| panic!("{case}: Edit places no face at v{v}"));
        matched.push((vertex(frame, v), image));
    }
    assert!(
        matched.len() >= 4,
        "{case}: only {} vertices matched",
        matched.len()
    );
    for (i, &(p, ep)) in matched.iter().enumerate() {
        for &(q, eq) in &matched[i + 1..] {
            let ours = norm(sub(p, q)) * scale;
            let edits = norm(sub(ep, eq));
            assert!(
                (ours - edits).abs() < 1e-6 * scale,
                "{case}: {ours} apart in the frame, {edits} in Edit's figure"
            );
        }
    }

    let snapshot = session.snapshot();
    match snapshot.verdict {
        Fold3dVerdict::Folded => {}
        Fold3dVerdict::NoLayerOrder { .. } => return Read::NoArrangement,
        other => panic!("{case}: {other:?}"),
    }
    let render = session.render_model();
    assert_eq!(render.undetermined_cells, 0, "{case}: every cell stacked");

    // Each frame face as Edit holds it: the Edit face its witness lies in.
    let rings: Vec<Vec<Point>> = placement
        .rings
        .iter()
        .map(|ring| {
            ring.iter()
                .map(|&v| [placement.points[v].x, placement.points[v].y])
                .collect()
        })
        .collect();
    let mut made_of: BTreeMap<usize, Vec<usize>> = BTreeMap::new();
    for (f, &at) in witness.iter().enumerate() {
        let found: Vec<usize> = (0..rings.len())
            .filter(|&e| inside(&rings[e], at))
            .collect();
        assert_eq!(found.len(), 1, "{case}: face {f} in {found:?}");
        made_of.entry(found[0]).or_default().push(f);
    }
    let facing = |e: usize| render.face_attr[e * FOLDED_3D_FACE_ATTR_STRIDE + 3];

    // Every pair a cell stacks, top first, read as a side and held against
    // the frame's faceOrders on the faces it is made of.
    for cell in 0..render.cell_count as usize {
        let attr = &render.cell_attr[cell * FOLDED_3D_CELL_ATTR_STRIDE..];
        let (start, len) = (attr[3] as usize, attr[4] as usize);
        let stack = &render.cell_stack[start..start + len];
        for (i, &upper) in stack.iter().enumerate() {
            for &lower in &stack[i + 1..] {
                let (upper, lower) = (upper as usize, lower as usize);
                // `upper` lies above `lower`: on `lower`'s front side exactly
                // when `lower`'s front looks up.
                let on_front = facing(lower) == 1;
                let same_facing = facing(upper) == facing(lower);
                let mut held = 0;
                for &fu in &made_of[&upper] {
                    for &fl in &made_of[&lower] {
                        let ours = dot(front(&matrix(frame, fu)), front(&matrix(frame, fl))) > 0.0;
                        assert_eq!(ours, same_facing, "{case}: the fronts of {fu} and {fl}");
                        if let Some(side) = frame_side(frame, fu, fl, same_facing) {
                            assert_eq!(
                                side, on_front,
                                "{case}: cell {cell}: Edit stacks {upper} over {lower} \
                                 against the frame's side for {fu}, {fl}"
                            );
                            held += 1;
                        }
                    }
                }
                assert!(
                    held > 0,
                    "{case}: cell {cell} stacks {upper} and {lower}, which the frame does not order"
                );
            }
        }
    }
    Read::Folded
}

/// A frame vertex's sheet point: pulled back through the first face that
/// carries it.
fn sheet_point(frame: &FoldDocument, v: usize) -> Point {
    let (f, slot) = frame
        .faces_vertices
        .iter()
        .enumerate()
        .find_map(|(f, ring)| ring.iter().position(|&w| w == v).map(|slot| (f, slot)))
        .unwrap_or_else(|| panic!("v{v} is on no face"));
    sheet_ring(frame, f)[slot]
}

#[test]
fn edit_reads_each_3d_frame_back_through_its_fold_import_and_its_3d_figure() {
    let mut read: BTreeMap<Read, usize> = BTreeMap::new();
    let mut ordered = 0;
    for (name, path) in every_path() {
        for end in 1..=path.len() {
            let Some(state) = path[end - 1].spatial() else {
                continue;
            };
            let case = format!("{name} step {}", state.parts().step);
            let text = export_fold_path_json(&refs(&path[..end]), Some("Sequence"))
                .unwrap_or_else(|e| panic!("{case}: {e}"));
            let doc = import_fold_file_json(&text).unwrap_or_else(|e| panic!("{case}: {e}"));
            let frame = &doc.file_frames[end - 1];
            ordered += usize::from(!frame.face_orders.is_empty());
            let kernel = KernelFrame::of(&state.parts().sheet);
            *read
                .entry(assert_edit_reads_the_frame_back(
                    &text, frame, &kernel, &case,
                ))
                .or_default() += 1;
        }
    }
    eprintln!("{ordered} frames with an order; Edit read them back as {read:?}");
    assert!(ordered > 0, "no frame has an order to read back");
    assert!(
        read.get(&Read::Folded).copied().unwrap_or(0) > 0,
        "Edit folded none of them"
    );
}

// ---------------------------------------------------------------------------
// The repo's FOLD checks
// ---------------------------------------------------------------------------

/// The root and every frame pass `treemaker_fold`'s checks, through the
/// text; Edit opens the file and saving it keeps every step frame, 3D ones
/// included (it regenerates only the 3D writer's own frames).
#[test]
fn the_file_passes_the_repos_fold_checks_and_edit_keeps_its_frames() {
    for (name, path) in named_paths() {
        let text =
            export_fold_path_json(&refs(&path), Some("Sequence")).unwrap_or_else(|e| panic!("{e}"));
        let written = import_fold_file_json(&text).unwrap_or_else(|e| panic!("{name}: {e}"));
        for frame in std::iter::once(&written).chain(&written.file_frames) {
            validate_basic(frame).unwrap_or_else(|e| panic!("{name}: {e}"));
            build_faces_edges(frame).unwrap_or_else(|e| panic!("{name}: {e}"));
            build_edges_faces(frame).unwrap_or_else(|e| panic!("{name}: {e}"));
        }
        let document = import_fold_file_document_json(&text).unwrap_or_else(|e| panic!("{e}"));
        let saved = export_fold_file_document_json(&document).unwrap_or_else(|e| panic!("{e}"));
        let saved = import_fold_file_json(&saved).unwrap_or_else(|e| panic!("{e}"));
        assert_eq!(saved.file_frames.len(), path.len(), "{name}");
        for (a, b) in written.file_frames.iter().zip(&saved.file_frames) {
            assert!(is_step_frame(b), "{name}");
            assert_eq!(
                a.extra[FOLD_STEP_MARKER], b.extra[FOLD_STEP_MARKER],
                "{name}"
            );
            assert_eq!(
                a.extra.get(FACES_MATRIX_3D_KEY),
                b.extra.get(FACES_MATRIX_3D_KEY)
            );
            assert_eq!(a.face_orders, b.face_orders, "{name}");
            assert_eq!(a.vertices_coords, b.vertices_coords, "{name}");
        }
    }
}
