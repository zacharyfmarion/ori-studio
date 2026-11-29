//! A 3D state's scene (`implementation-plans/fold-3d-folds.md`, "Scene
//! payload"): Edit's render model of it in the kernel's frame, with Fold's
//! order as every cell's stack, Fold's ids and its crease marks, and the flat
//! fields empty.
//!
//! - The payload of a raised flap, of the mockup, and of crease marks riding
//!   their faces, every number where the 3D state puts it.
//! - The first chirality pin: a flat state read in 3D, seen from above, is
//!   its flat scene — the same faces, front up where it shows its front, and
//!   the same cells with the same stacks, top first — through the payload's
//!   kernel frame and the view. On named states and on the random campaign's
//!   (`tests/random.rs`); the ignored test runs it on every state
//!   `scene_digest` hashes. The second pin, each face against Edit's own
//!   placement, is `payload::checked`, which every state here goes through,
//!   as every state `spatial_state.rs` and `spatial_return_import.rs` make
//!   does.
//! - Why the cells are the state's: Edit's own cells put a touching strip in
//!   one cell, a pair Fold's order holds no side for.
//! - A flat scene serializes as before, with no `spatial`.

#![cfg(feature = "kernel")]

mod payload;
mod support;

use std::collections::BTreeMap;

use oristudio_cp::folding3d::{Fold3dTolerances, admit_with, cell_index, census_placement};
use oristudio_fold::kernel::{KernelFrame, gate_segments};
use oristudio_fold::random::{Outcome, Sequence};
use oristudio_fold::spatial::{Pose, SpatialScene, Vec3};
use oristudio_fold::{
    Admitted, CreaseKind, Direction, Extent, FaceId, FoldAngle, FoldScene, Letter, Sheet,
    SideOrder, SpatialParts, SpatialState, StartSide, State,
};
use oristudio_geometry::Line;
use payload::{cell, face_normal, face_ring, from_kernel, plane_frame};
use serde_json::Value;
use support::*;

use Direction::Valley;
use Letter::{Mountain, Valley as V};

// ---------------------------------------------------------------------------
// Building states
// ---------------------------------------------------------------------------

fn square() -> State {
    State::flat(Sheet::square(), StartSide::Front).unwrap_or_else(|e| panic!("{e}"))
}

/// The square precreased along `x = c` for each `xs`: flat, every crease
/// remembering a valley.
fn creased(xs: &[f64]) -> State {
    let mut state = square();
    for &c in xs {
        state = precrease(&state, &all(x_eq(c), [1.0, 0.5], Valley)).state;
    }
    state
}

/// The crease whose sheet segment runs through `p`, by position.
fn crease_through(parts: &SpatialParts, p: Point) -> usize {
    parts
        .creases
        .iter()
        .position(|c| {
            let [a, b] = c.vertices.map(|v| parts.vertices[v.0 as usize]);
            let len = (b[0] - a[0]).hypot(b[1] - a[1]);
            let along = ((p[0] - a[0]) * (b[0] - a[0]) + (p[1] - a[1]) * (b[1] - a[1])) / len;
            let off = ((p[0] - a[0]) * (b[1] - a[1]) - (p[1] - a[1]) * (b[0] - a[0])) / len;
            off.abs() < 1e-9 && along > 1e-9 && along < len - 1e-9
        })
        .unwrap_or_else(|| panic!("no crease through {p:?}"))
}

/// Set the crease through `on` to `letter` at `degrees`: 180 folds it flat,
/// anything between 0 and 180 opens it.
fn set_angle(parts: &mut SpatialParts, on: Point, letter: Letter, degrees: f64) {
    let k = crease_through(parts, on);
    let id = parts.creases[k].id;
    parts.open.remove(&id);
    parts.creases[k].kind = CreaseKind::Folded(letter);
    if degrees != 180.0 {
        let angle = FoldAngle::from_degrees(degrees).unwrap_or_else(|| panic!("{degrees}°"));
        parts.open.insert(id, angle);
    }
}

fn face_of(parts: &SpatialParts, p: Point) -> FaceId {
    parts
        .face_at(p)
        .unwrap_or_else(|| panic!("no face at {p:?}"))
}

/// The parts of a flat state, the root the face at `root` with the identity
/// pose, the order empty.
fn parts_of(state: &State, root: Point) -> SpatialParts {
    let mut parts = SpatialParts::from_state(state);
    parts.root = face_of(&parts, root);
    parts.root_pose = Pose::IDENTITY;
    parts.order = SideOrder::new();
    parts
}

/// The side that puts the face at sheet point `upper` on the `toward` side
/// of the face at `lower`, read on their placed normals.
fn sides(parts: &SpatialParts, stacks: &[(Point, Point, Vec3)]) -> SideOrder {
    let placed = Admitted::new(parts.clone()).unwrap_or_else(|e| panic!("{e}"));
    let normal = |p: Point| {
        let f = parts
            .face_position(face_of(parts, p))
            .unwrap_or_else(|| unreachable!());
        placed.poses()[f].normal()
    };
    let mut order = SideOrder::new();
    for &(upper, lower, toward) in stacks {
        let (nu, nl) = (normal(upper), normal(lower));
        order.set(
            face_of(parts, upper),
            face_of(parts, lower),
            payload::dot(nl, toward) > 0.0,
            payload::dot(nu, nl) > 0.0,
        );
    }
    order
}

/// A state the gate makes, and its checked scene.
fn made(parts: SpatialParts, case: &str) -> (SpatialState, FoldScene) {
    let state = SpatialState::make(parts)
        .unwrap_or_else(|e| panic!("{case}: refused as {}: {e}", e.code()));
    let scene = payload::checked(&state, case);
    (state, scene)
}

fn spatial(scene: &FoldScene) -> &SpatialScene {
    scene
        .spatial
        .as_ref()
        .unwrap_or_else(|| panic!("no spatial block"))
}

/// The render model's face for Fold's face.
fn edit_face(block: &SpatialScene, id: FaceId) -> usize {
    block
        .face_ids
        .iter()
        .position(|&f| f == id)
        .unwrap_or_else(|| panic!("face {id} is not in the render model"))
}

/// A model-frame point in the kernel's frame.
fn kernel(block: &SpatialScene, x: Vec3) -> Vec3 {
    payload::to_kernel(&block.model_to_kernel, x)
}

fn near(a: Vec3, b: Vec3, tol: f64) -> bool {
    (0..3).all(|i| (a[i] - b[i]).abs() <= tol)
}

const UP: Vec3 = [0.0, 0.0, 1.0];

// ---------------------------------------------------------------------------
// Payloads
// ---------------------------------------------------------------------------

/// The square with its right half raised 90° about x = 0.5, the left half on
/// the table as the root: two faces in two planes, each alone in a cell.
/// The left half lies in the kernel's frame where `to_model` puts the sheet,
/// at z = 0; a valley's free corner (0.9, 0.1) stands at (0.5, 0.1, 0.4) of
/// the model frame, (0, 160, 160) of the kernel's (y down, 400 units to the
/// side), and a mountain's hangs at z = −160. The hinge is the one crease
/// edge, at the valley's +90° or the mountain's −90°.
#[test]
fn a_raised_flaps_payload() {
    for (letter, sign) in [(V, 1.0), (Mountain, -1.0)] {
        let case = format!("the right half raised 90° by a {letter:?}");
        let mut parts = parts_of(&creased(&[0.5]), [0.25, 0.5]);
        set_angle(&mut parts, [0.5, 0.5], letter, 90.0);
        let (state, scene) = made(parts, &case);
        let block = spatial(&scene);
        let model = &block.render;
        assert_eq!(
            (model.face_count, model.plane_count, model.cell_count),
            (2, 2, 2)
        );
        let parts = state.parts();
        let (left, right) = (face_of(parts, [0.25, 0.5]), face_of(parts, [0.75, 0.5]));
        let (l, r) = (edit_face(block, left), edit_face(block, right));
        let frame = KernelFrame::of(&parts.sheet);
        let ring = face_ring(model, l);
        assert_eq!(ring.len(), 4, "{case}");
        for corner in [[0.0, 0.0], [0.5, 0.0], [0.5, 1.0], [0.0, 1.0]] {
            let [x, y] = frame.to_model(corner);
            assert!(
                ring.iter().any(|&p| near(p, [x, y, 0.0], 1e-9)),
                "{case}: {corner:?} is not at ({x}, {y}, 0): {ring:?}"
            );
        }
        let corner = state
            .pose(right)
            .unwrap_or_else(|| unreachable!())
            .apply2([0.9, 0.1]);
        let corner = kernel(block, corner);
        assert!(
            near(corner, [0.0, 160.0, sign * 160.0], 1e-9),
            "{case}: {corner:?}"
        );
        assert!(
            near(face_normal(model, l), UP, 1e-12),
            "{case}: the root looks up"
        );
        assert!(
            near(face_normal(model, r), [-sign, 0.0, 0.0], 1e-12),
            "{case}: {:?}",
            face_normal(model, r)
        );
        for c in 0..2 {
            let (_, _, stack, undetermined) = cell(model, c);
            assert_eq!((stack.len(), undetermined), (1, 0), "{case}");
        }
        let hinge = parts.creases[crease_through(parts, [0.5, 0.5])].id;
        assert_eq!(
            block.edge_ids.len(),
            7,
            "{case}: six border edges and the hinge"
        );
        for (&id, &degrees) in block.edge_ids.iter().zip(&model.edge_fold_degrees) {
            let want = if id == hinge { sign * 90.0 } else { 0.0 };
            assert!((degrees - want).abs() < 1e-9, "{case}: {id} at {degrees}");
        }
        assert!(block.aux_lines.is_empty() && block.aux_marks.is_empty());
    }
}

/// The mockup (plan, Phase 0): the left edge folded flat over the base, a
/// flap standing on x = 0.75 at 90°, and its strip hinged on x = 0.875
/// folded in 90° toward the base; the base on the table as the root. Three
/// planes: the table, holding the left edge over the base in one cell and
/// the base alone in the other; the standing flap; and the strip, level at
/// z = 0.125, its edge (0.99, 0.5) at (0.635, 0.5, 0.125) of the model
/// frame, (54, 0, 50) of the kernel's. Seen from above, the left edge is on
/// top.
#[test]
fn the_mockups_payload() {
    let mut parts = parts_of(&creased(&[0.25, 0.75, 0.875]), [0.5, 0.5]);
    set_angle(&mut parts, [0.25, 0.5], V, 180.0);
    set_angle(&mut parts, [0.75, 0.5], V, 90.0);
    set_angle(&mut parts, [0.875, 0.5], V, 90.0);
    parts.order = sides(&parts, &[([0.1, 0.5], [0.4, 0.5], UP)]);
    let (state, scene) = made(parts, "the mockup");
    let block = spatial(&scene);
    let model = &block.render;
    assert_eq!(
        (model.face_count, model.plane_count, model.cell_count),
        (4, 3, 4)
    );
    let parts = state.parts();
    let edge = state
        .pose(face_of(parts, [0.95, 0.5]))
        .unwrap_or_else(|| unreachable!())
        .apply2([0.99, 0.5]);
    assert!(
        near(kernel(block, edge), [54.0, 0.0, 50.0], 1e-9),
        "{:?}",
        kernel(block, edge)
    );
    let (left, base) = (face_of(parts, [0.1, 0.5]), face_of(parts, [0.4, 0.5]));
    let mut stacked = 0;
    for c in 0..model.cell_count as usize {
        let (plane, _, stack, _) = cell(model, c);
        if stack.len() < 2 {
            continue;
        }
        let [up, ..] = plane_frame(model, plane);
        let mut seen: Vec<FaceId> = stack.iter().map(|&e| block.face_ids[e]).collect();
        if up[2] < 0.0 {
            seen.reverse();
        }
        assert_eq!(seen, [left, base], "from above, the left edge on top");
        stacked += 1;
    }
    assert_eq!(stacked, 1);
}

/// Crease marks ride their faces: a mark across the square at y = 0.5, from
/// x = 0.1 to 0.9, made before the right half is raised 90°, is two aux
/// pieces, one on each half, each a part of mark 0: the left one on the
/// table, the right one standing from the hinge to (0.5, 0.5, 0.4).
#[test]
fn crease_marks_ride_their_faces() {
    let extent = Extent::Segment {
        from: [0.1, 0.5],
        to: [0.9, 0.5],
    };
    let marked = creased(&[0.5])
        .precrease_extent(&all(y_eq(0.5), [0.5, 1.0], Valley), &extent)
        .unwrap_or_else(|e| panic!("{e}"))
        .state;
    assert_eq!(marked.crease_marks().len(), 1);
    let mut parts = parts_of(&marked, [0.25, 0.5]);
    set_angle(&mut parts, [0.5, 0.25], V, 90.0);
    let (state, scene) = made(parts, "a mark across a raised half");
    assert_eq!(scene.crease_marks.len(), 1);
    assert!(scene.crease_marks[0].pieces.is_empty(), "no flat pieces");
    let block = spatial(&scene);
    assert_eq!(block.aux_marks, [0, 0]);
    let parts = state.parts();
    let (left, right) = (face_of(parts, [0.25, 0.5]), face_of(parts, [0.75, 0.5]));
    let mut ends: BTreeMap<FaceId, [Vec3; 2]> = BTreeMap::new();
    for (k, &e) in block.aux_lines.faces.iter().enumerate() {
        let p = &block.aux_lines.points[6 * k..6 * k + 6];
        let from = from_kernel(&block.model_to_kernel, [p[0], p[1], p[2]]);
        let to = from_kernel(&block.model_to_kernel, [p[3], p[4], p[5]]);
        ends.insert(block.face_ids[e as usize], [from, to]);
    }
    let on = |id: FaceId, a: Vec3, b: Vec3| {
        let [p, q] = ends[&id];
        (near(p, a, 1e-9) && near(q, b, 1e-9)) || (near(p, b, 1e-9) && near(q, a, 1e-9))
    };
    assert!(on(left, [0.1, 0.5, 0.0], [0.5, 0.5, 0.0]), "{ends:?}");
    assert!(on(right, [0.5, 0.5, 0.0], [0.5, 0.5, 0.4]), "{ends:?}");
}

/// Serialized, a flat scene has no `spatial` key, so it is the bytes it was;
/// a 3D scene has one, and its flat fields are there and empty.
#[test]
fn a_flat_scene_serializes_without_the_block() {
    let flat = serde_json::to_value(creased(&[0.5]).scene()).unwrap_or_default();
    assert!(flat.get("spatial").is_none(), "{flat}");
    let mut parts = parts_of(&creased(&[0.5]), [0.25, 0.5]);
    set_angle(&mut parts, [0.5, 0.5], V, 90.0);
    let (_, scene) = made(parts, "the raised half");
    let json = serde_json::to_value(&scene).unwrap_or_default();
    assert!(json["spatial"]["render"].is_object(), "{json}");
    for key in ["faces", "subfaces", "aux_lines", "face_transforms"] {
        assert_eq!(json[key], Value::Array(Vec::new()), "{key}");
    }
    let back: FoldScene = serde_json::from_value(json).unwrap_or_else(|e| panic!("{e}"));
    assert_eq!(back, scene, "the scene reads back");
}

/// Why the payload's cells are the state's own: Edit's own cells
/// (`cell_index` over Edit's census) cannot be built where paper only
/// touches. Two flaps folded in to touch along a strip under TOL wide, as
/// validity 5's test builds them: Edit's census counts the strip and Fold's
/// order holds no side for it. Edit's arrangement of the table does not
/// trace at 5e-7 wide, and loses the census's pairs at 1e-7 and 2e-8. The
/// payload's cells are built, the strip in none of them, and every one is
/// stacked (`payload::checked`).
#[test]
fn edits_own_cells_fail_where_paper_only_touches() {
    use oristudio_cp::folding3d::CellError;
    for w in [5e-7, 1e-7, 2e-8] {
        let case = format!("flaps touching along a strip {w} wide");
        let s = fold(&square(), &all(x_eq(0.25), [0.1, 0.5], Valley)).state;
        let s = fold(&s, &all(x_eq(0.75 - w / 2.0), [0.9, 0.5], Valley)).state;
        let parts = SpatialParts::from_state(&s);
        let (l, r) = (face_of(&parts, [0.1, 0.5]), face_of(&parts, [0.9, 0.5]));
        let strip = oristudio_layer_order::FacePair::new(l, r).unwrap_or_else(|| unreachable!());
        let (state, scene) = made(parts.clone(), &case);
        assert!(!state.parts().order.contains(strip), "{case}");
        assert!(state.census_pairs().any(|pair| pair == strip), "{case}");
        let block = spatial(&scene);
        let (el, er) = (edit_face(block, l), edit_face(block, r));
        for c in 0..block.render.cell_count as usize {
            let (_, _, stack, _) = cell(&block.render, c);
            assert!(!(stack.contains(&el) && stack.contains(&er)), "{case}: {c}");
        }

        let segments = gate_segments(&parts.sheet, &parts.vertices, &parts.creases, &parts.open)
            .unwrap_or_else(|| unreachable!());
        let admission = admit_with(&segments, 1, Fold3dTolerances::DEFAULT)
            .unwrap_or_else(|e| panic!("{case}: {e}"));
        let placement = &admission.placement;
        let (index, census) = census_placement(placement, Fold3dTolerances::DEFAULT);
        let edits = cell_index(&index, &census, placement.span, Fold3dTolerances::DEFAULT);
        assert!(
            matches!(
                edits,
                Err(CellError::ArrangementRefused { .. } | CellError::OverlapWithoutCell { .. })
            ),
            "{case}: {edits:?}"
        );
    }
}

// ---------------------------------------------------------------------------
// The first chirality pin: the top view
// ---------------------------------------------------------------------------

const PIN_TOL: f64 = 1e-9;

fn distance(a: Point, b: Point) -> f64 {
    (a[0] - b[0]).hypot(a[1] - b[1])
}

/// Whether `a` is `b` up to where it starts.
fn same_cycle(a: &[Point], b: &[Point]) -> bool {
    let n = a.len();
    n == b.len() && (0..n.max(1)).any(|s| (0..n).all(|i| distance(a[(s + i) % n], b[i]) <= PIN_TOL))
}

fn centroid(ring: &[Point]) -> Point {
    let n = ring.len() as f64;
    ring.iter()
        .fold([0.0, 0.0], |s, p| [s[0] + p[0] / n, s[1] + p[1] / n])
}

/// Pin 1 on one flat state: read in 3D, its payload seen from above is its
/// flat scene, through the kernel frame (`model_to_kernel`, which holds `S`)
/// and the view (`view_transform`, seen from +z, or from −z turned over).
///
/// - Each face's ring is the flat outline: reversed where the face shows its
///   front, since Edit's ring runs the other way round the sheet (its y is
///   down), and as it is where it shows its back; its normal points to the
///   viewer exactly where the flat scene has it front up.
/// - Each cell is one of the flat scene's subfaces, one to one, and its
///   stack, read toward the viewer (reversed where its plane's up looks
///   away), is that subface's, top first.
///
/// Then the payload is checked as every 3D state's is (`payload::check`,
/// the second pin among it). None when the 3D state's gate refuses the
/// state.
fn top_view_is_the_flat_scenes(flat: &State, case: &str) -> Option<(usize, usize)> {
    let state = SpatialState::make(SpatialParts::from_state(flat)).ok()?;
    let scene = state
        .scene()
        .unwrap_or_else(|e| panic!("{case}: no scene ({}): {e}", e.code()));
    let block = spatial(&scene);
    let model = &block.render;
    let theirs = flat.scene();
    let toward = if theirs.flipped { -1.0 } else { 1.0 };
    let seen = |x: Vec3| -> Point {
        let m = from_kernel(&block.model_to_kernel, x);
        assert!(m[2].abs() <= PIN_TOL, "{case}: off the table by {}", m[2]);
        theirs.view_transform.apply([m[0], m[1]])
    };
    let position = |e: usize| {
        flat.faces()
            .iter()
            .position(|face| face.id == block.face_ids[e])
            .unwrap_or_else(|| panic!("{case}: face {e}"))
    };

    for e in 0..model.face_count as usize {
        let face = &theirs.faces[position(e)];
        let ring: Vec<Point> = face_ring(model, e).into_iter().map(seen).collect();
        let mut outline: Vec<Point> = face.outline.iter().map(|&p| p.into()).collect();
        if face.front_up {
            outline.reverse();
        }
        assert!(
            same_cycle(&ring, &outline),
            "{case}: face {e}: {ring:?} for {outline:?}"
        );
        let toward_viewer = face_normal(model, e)[2] * toward > 0.0;
        assert_eq!(toward_viewer, face.front_up, "{case}: face {e}");
    }

    let subfaces: Vec<(Point, Vec<Point>)> = theirs
        .subfaces
        .iter()
        .map(|sub| {
            let polygon: Vec<Point> = sub.polygon.iter().map(|&p| p.into()).collect();
            (centroid(&polygon), polygon)
        })
        .collect();
    let mut by_x: Vec<usize> = (0..subfaces.len()).collect();
    by_x.sort_by(|&a, &b| subfaces[a].0[0].total_cmp(&subfaces[b].0[0]));
    assert_eq!(model.cell_count as usize, subfaces.len(), "{case}: cells");
    let mut matched = vec![false; subfaces.len()];
    let mut stacked = 0;
    for c in 0..model.cell_count as usize {
        let (plane, ring, stack, _) = cell(model, c);
        let ring: Vec<Point> = ring.into_iter().map(seen).collect();
        let reversed: Vec<Point> = ring.iter().rev().copied().collect();
        let at = centroid(&ring);
        let from = by_x.partition_point(|&s| subfaces[s].0[0] < at[0] - 1e-7);
        let found = by_x[from..]
            .iter()
            .take_while(|&&s| subfaces[s].0[0] <= at[0] + 1e-7)
            .copied()
            .find(|&s| {
                let polygon = &subfaces[s].1;
                !matched[s]
                    && distance(subfaces[s].0, at) <= PIN_TOL
                    && (same_cycle(&ring, polygon) || same_cycle(&reversed, polygon))
            })
            .unwrap_or_else(|| panic!("{case}: cell {c} at {at:?} is no subface"));
        matched[found] = true;
        let [up, ..] = plane_frame(model, plane);
        let mut toward_viewer: Vec<usize> = stack.iter().map(|&e| position(e)).collect();
        if up[2] * toward < 0.0 {
            toward_viewer.reverse();
        }
        assert_eq!(
            toward_viewer, theirs.subfaces[found].faces_top_to_bottom,
            "{case}: cell {c}'s stack"
        );
        stacked += usize::from(stack.len() > 1);
    }
    payload::check(&state, &scene, case);
    Some((model.cell_count as usize, stacked))
}

/// The kite base: precrease the diagonal, fold the two edges to it.
fn kite() -> State {
    let s = precrease(
        &square(),
        &all(through([0.0, 0.0], [1.0, 1.0]), [0.9, 0.1], Valley),
    )
    .state;
    let bottom: Line = through([0.0, 0.0], [1.0, 2f64.sqrt() - 1.0]);
    let left: Line = through([0.0, 0.0], [2f64.sqrt() - 1.0, 1.0]);
    let s = fold(&s, &all(bottom, [0.9, 0.05], Valley)).state;
    fold(&s, &all(left, [0.05, 0.9], Valley)).state
}

/// A strip folded in thirds as a Z: the right third valley over the middle,
/// the left third mountain under it.
fn zigzag() -> State {
    let strip = State::flat(
        Sheet::rectangle(1.0, 0.25).unwrap_or_else(|e| panic!("{e}")),
        StartSide::Front,
    )
    .unwrap_or_else(|e| panic!("{e}"));
    let s = fold(&strip, &all(x_eq(2.0 / 3.0), [0.9, 0.1], Valley)).state;
    fold(&s, &all(x_eq(1.0 / 3.0), [0.1, 0.1], Direction::Mountain)).state
}

/// The square's top-right corner folded over on the diagonal x + y = 1,
/// then unfolded again by turning the other half, the flap clicked (a fold
/// that stands set to 0): the paper lies flat on the table, the corner that
/// was turned over is now its root, so the root's stored pose is a
/// reflection in the diagonal, which the kernel frame's mirror,
/// S = diag(1, −1, 1), does not commute with. (The other named states'
/// "turned over" and "rotated" are view steps, which leave the root's pose
/// the identity: #675's review.)
fn unfolded_by_its_other_half() -> State {
    let diagonal = through([1.0, 0.0], [0.0, 1.0]);
    let corner = fold(&square(), &all(diagonal, [0.9, 0.9], Valley)).state;
    let parent = oristudio_fold::FoldParent::Flat(&corner);
    let op = parent
        .crease_fold([0.2, 0.2], [0.5, 0.5], 0)
        .unwrap_or_else(|e| panic!("{e}"));
    match parent.fold(&op).unwrap_or_else(|e| panic!("{e}")).state {
        oristudio_fold::Normalised::Flat {
            state,
            rebase: None,
        } => state,
        other => panic!("not flat in place: {other:?}"),
    }
}

/// Pin 1 on named states, turned over and rotated, and one whose root's
/// stored pose is no identity (a reflection in a diagonal): every face and
/// every stacked cell of each matches its flat scene.
#[test]
fn pin_1_named_flat_states_seen_from_above_are_their_flat_scenes() {
    let book = fold(&square(), &all(x_eq(0.5), [0.9, 0.5], Valley)).state;
    let quarter = std::f64::consts::FRAC_PI_2;
    let unfolded = unfolded_by_its_other_half();
    // (x, y) to (1 − y, 1 − x): the reflection in x + y = 1.
    let root = unfolded.parts().root_isometry;
    for (p, q) in [([1.0, 0.0], [1.0, 0.0]), ([0.0, 0.0], [1.0, 1.0])] {
        let image = root.apply(p);
        assert!(
            (image[0] - q[0]).abs() < 1e-12 && (image[1] - q[1]).abs() < 1e-12,
            "the root is not reflected in the diagonal: {root:?}"
        );
    }
    let cases = [
        ("the square", square()),
        ("the book", book.clone()),
        ("the book turned over", book.turn_over()),
        ("the kite", kite()),
        ("the kite turned over", kite().turn_over()),
        ("the kite rotated", kite().rotate(0.4)),
        ("the zigzag", zigzag()),
        (
            "the zigzag turned and rotated",
            zigzag().turn_over().rotate(quarter),
        ),
        ("the corner unfolded by its other half", unfolded),
    ];
    let mut stacked = 0;
    for (case, state) in cases {
        let (_, multi) = top_view_is_the_flat_scenes(&state, case)
            .unwrap_or_else(|| panic!("{case}: the 3D gate refuses it"));
        stacked += multi;
    }
    // 10 when written.
    assert!(stacked >= 10, "only {stacked} stacked cells");
}

/// Pin 1 over random campaign states: the states `campaign` lands and
/// views over `sequences` sequences of each of seeds 2–5 (`tests/random.rs`,
/// `campaign_digest`'s sequences, at most `steps` steps). Returns how many
/// states were pinned, how many the 3D gate refused, the cells and the
/// stacked cells.
fn pin_1_campaign(sequences: u64, steps: usize) -> (usize, usize, usize, usize) {
    let (mut pinned, mut refused, mut cells, mut stacked) = (0, 0, 0, 0);
    for seed in 2..6u64 {
        for sequence in 0..sequences {
            let named = seed.wrapping_mul(0x2545_f491_4f6c_dd1d) ^ sequence;
            let drawn = Sequence::new(named, steps, 160).unwrap_or_else(|e| panic!("{e}"));
            for (step, drawn) in drawn.enumerate() {
                let state = match &drawn.outcome {
                    Outcome::Landed(folded) => &folded.state,
                    Outcome::Viewed(state) => state,
                    Outcome::Refused(_) => continue,
                };
                let case = format!("seed {seed}, sequence {sequence}, step {step}");
                match top_view_is_the_flat_scenes(state, &case) {
                    Some((c, s)) => {
                        pinned += 1;
                        cells += c;
                        stacked += s;
                    }
                    None => refused += 1,
                }
            }
        }
    }
    (pinned, refused, cells, stacked)
}

/// Pin 1 on a sample of the campaign: 30 sequences of 12 steps per seed.
#[test]
fn pin_1_campaign_states_seen_from_above_are_their_flat_scenes() {
    let (pinned, refused, cells, stacked) = pin_1_campaign(30, 12);
    eprintln!("pin 1: {pinned} states, {cells} cells ({stacked} stacked), {refused} refused");
    assert_eq!(refused, 0, "the 3D gate refuses flat states");
    // 852 states and 22,373 stacked cells when written.
    assert!(pinned >= 800, "only {pinned} states");
    assert!(stacked >= 20_000, "only {stacked} stacked cells");
}

/// Pin 1 on every state `scene_digest` hashes.
#[test]
#[ignore = "the whole digest sample; run with --release --ignored"]
fn pin_1_over_the_digest_sample() {
    let (pinned, refused, cells, stacked) = pin_1_campaign(400, 12);
    eprintln!("pin 1: {pinned} states, {cells} cells ({stacked} stacked), {refused} refused");
    assert_eq!(refused, 0, "the 3D gate refuses flat states");
}
