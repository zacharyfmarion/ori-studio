//! Send to Edit of a 3D state (`implementation-plans/fold-3d-folds.md`,
//! "Downstream", "Send to Edit"; D11 as amended):
//!
//! - **The creases.** Every crease folded short of 180° goes as `Red1` or
//!   `Blue2` at its magnitude, a full fold classic, a precrease unassigned
//!   with its letter and a crease mark an auxiliary line, in the flat
//!   conversion's placement and order; the kernel's FOLD writer and reader
//!   return that model to the bit, magnitudes and all.
//! - **Flat sends are what they were.** A flat state's conversion is the 3D
//!   one with nothing open, so nothing a flat send writes changes (the
//!   flat conversion's own pin is `kernel.rs`'s unit test).
//! - **The order goes with it.** Edit's 3D figure of the send, folded with the
//!   order rather than searched (`Fold3dSession::with_given_order`), is
//!   accepted by Edit's gate, stacks every cell, and draws Fold's order: every
//!   pair of Edit's faces one of its cells stacks is read back as the side
//!   Fold's order holds for the faces they are made of, and Edit's own chord
//!   check finds no interleaving under it. That holds wherever an import puts
//!   the creases, so the witnesses are moved with them here.
//! - **The cells land on their paper.** Each cell the state sends lies on
//!   its first face's paper on the unfolded sheet, and each cell of Edit's
//!   figure lies on every face it stacks, so the order is drawn where its
//!   paper is.
//!
//! On raised states of the random campaign (`tests/random.rs`'s digest
//! seeds), where the paper on the table and the raised paper both lie in
//! stacks, and on named states. The send carries the state's own cells,
//! which Edit's figure stacks in place of tracing its own arrangement: where
//! paper only touches (`tests/spatial_scene.rs`), Edit's own does not trace
//! and would draw the figure with no layer order, and the named touching
//! strips pin that it now draws Fold's. A figure whose arrangement does not
//! trace is still counted and said, never asserted away.

#![cfg(feature = "kernel")]

mod payload;
mod spatial_support;
mod support;
mod thick;

use std::collections::BTreeMap;

use oristudio_cp::folding::FoldedFigureModel;
use oristudio_cp::folding3d::{
    FOLDED_3D_CELL_ATTR_STRIDE, FOLDED_3D_FACE_ATTR_STRIDE, FOLDED_3D_PLANE_FRAME_STRIDE,
    Fold3dGivenOrder, Fold3dSession, Fold3dTolerances, Fold3dVerdict, Folded3dRenderModel,
    folded_line_index, given_ordering, interleavings,
};
use oristudio_cp::geometry::{FoldDirection, FoldMagnitude, LineColor, LineSegment};
use oristudio_cp::io::fold::{export_fold_json, import_fold_json};
use oristudio_cp::model::CreasePatternModel;
use oristudio_fold::random::{Op, Outcome, Rng, Sequence};
use oristudio_fold::{
    CreaseKind, Direction, FaceId, FoldParent, Letter, Normalised, Sheet, SpatialFold,
    SpatialParts, SpatialState, StartSide, State, Turn, fold_cp_to_model, spatial_cp_to_model,
    spatial_send_order,
};
use oristudio_geometry::convex;
use support::{Point, all, fold, x_eq, y_eq};

fn turn(degrees: f64) -> Turn {
    Turn::from_degrees(degrees).unwrap_or_else(|| panic!("{degrees}° is no turn"))
}

/// Raised states of the digest campaign's first `sequences` sequences per
/// seed: each plain fold it lands, raised from its flat parent by 90° and by
/// a seeded random turn, where that lands a 3D state.
fn raised_states(sequences: u64) -> Vec<(String, SpatialState)> {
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
                        out.push((case, state));
                    }
                }
            }
        }
    }
    out
}

/// The square folded in half along x = 0.5 (the right half over), then the
/// whole book raised by `degrees` about y = 0.5: a raised stack of two
/// layers beside a stack of two on the table.
fn raised_book(degrees: f64) -> SpatialState {
    let square = State::flat(Sheet::square(), StartSide::Front).unwrap_or_else(|e| panic!("{e}"));
    let book = fold(&square, &all(x_eq(0.5), [0.75, 0.5], Direction::Valley)).state;
    let op = all(y_eq(0.5), [0.25, 0.75], Direction::Valley);
    let raise =
        SpatialFold::from_plain(&book, &op, turn(degrees)).unwrap_or_else(|| panic!("a 3D op"));
    match FoldParent::Flat(&book).fold(&raise) {
        Ok(landed) => match landed.state {
            Normalised::Spatial(state) => state,
            Normalised::Flat { .. } => panic!("the raise landed flat"),
        },
        Err(refused) => panic!("refused as {}: {refused}", refused.code()),
    }
}

// ---------------------------------------------------------------------------
// The creases
// ---------------------------------------------------------------------------

/// The send's segment for each crease, in id order, then the marks: its
/// colour, magnitude and hint, as the plan's spelling has them.
fn assert_spelled(parts: &SpatialParts, model: &CreasePatternModel, case: &str) {
    let creases = parts.creases.len();
    assert_eq!(
        model.line_segments.len(),
        creases + parts.marks.len(),
        "{case}"
    );
    let mut open = 0;
    for (crease, segment) in parts.creases.iter().zip(&model.line_segments) {
        let want = match crease.kind {
            CreaseKind::Border => (LineColor::Black0, None, None),
            CreaseKind::Folded(letter) => {
                let color = match letter {
                    Letter::Mountain => LineColor::Red1,
                    Letter::Valley => LineColor::Blue2,
                };
                let magnitude = parts.open.get(&crease.id).map(|angle| {
                    open += 1;
                    angle.magnitude().unwrap_or_else(|| unreachable!())
                });
                (color, magnitude, None)
            }
            CreaseKind::Flat(letter) => (
                LineColor::None,
                None,
                Some(match letter {
                    Letter::Mountain => FoldDirection::Mountain,
                    Letter::Valley => FoldDirection::Valley,
                }),
            ),
        };
        let got = (
            segment.color,
            segment.fold_magnitude,
            segment.fold_direction_hint,
        );
        assert_eq!(got, want, "{case}: crease {:?}", crease.id);
        if let Some(magnitude) = segment.fold_magnitude {
            assert!(!magnitude.is_full(), "{case}: a full fold stays classic");
        }
    }
    assert_eq!(open, parts.open.len(), "{case}: every open crease is sent");
    assert!(
        model.line_segments[creases..]
            .iter()
            .all(|s| s.color == LineColor::Cyan3),
        "{case}: the marks are auxiliary lines"
    );
    // The flat conversion's placement: the same ends, crease for crease.
    let flat = SpatialParts {
        open: BTreeMap::new(),
        ..parts.clone()
    };
    let classic = spatial_cp_to_model(&flat);
    for (a, b) in classic.line_segments.iter().zip(&model.line_segments) {
        assert_eq!((a.a, a.b), (b.a, b.b), "{case}");
    }
}

/// The send through the kernel's FOLD writer and reader: the model to the
/// bit, magnitudes and all.
fn through_fold_text(model: &CreasePatternModel, case: &str) -> CreasePatternModel {
    let text = export_fold_json(model, Some("Sent".to_string())).unwrap_or_else(|e| panic!("{e}"));
    let read = import_fold_json(&text).unwrap_or_else(|e| panic!("{case}: {e}"));
    assert_eq!(&read, model, "{case}: the FOLD text reads back to the bit");
    read
}

#[test]
fn a_raised_book_sends_its_open_crease_at_its_magnitude() {
    for degrees in [15.0, 90.0, 137.5] {
        let case = format!("the book raised {degrees}°");
        let state = raised_book(degrees);
        let parts = state.parts();
        // y = 0.5 through both layers: a crease in each.
        assert_eq!(parts.open.len(), 2, "{case}");
        let model = spatial_cp_to_model(parts);
        assert_spelled(parts, &model, &case);
        let magnitudes: Vec<f64> = model
            .line_segments
            .iter()
            .filter_map(|s| s.fold_magnitude.map(FoldMagnitude::degrees))
            .collect();
        assert_eq!(magnitudes.len(), 2, "{case}: both creases open");
        assert!(
            magnitudes.iter().all(|m| (m - degrees).abs() < 1e-6),
            "{case}: {magnitudes:?}"
        );
        // The book's own crease, folded flat, stays classic.
        let classic = model
            .line_segments
            .iter()
            .filter(|s| s.color.is_folding_line() && s.color != LineColor::Black0)
            .filter(|s| s.fold_magnitude.is_none())
            .count();
        assert!(classic > 0, "{case}: the book's crease is classic");
        through_fold_text(&model, &case);
    }
}

#[test]
fn a_flat_states_conversion_is_the_3d_one_with_nothing_open() {
    let mut rng = Rng::new(0xf1a7);
    for n in 0..40 {
        let state = oristudio_fold::random::folded(&mut rng).unwrap_or_else(|e| panic!("{e}"));
        let flat = fold_cp_to_model(&state);
        let read_in_3d = spatial_cp_to_model(&SpatialParts::from_state(&state));
        assert_eq!(flat, read_in_3d, "state {n}");
        assert!(
            flat.line_segments
                .iter()
                .all(|s| s.fold_magnitude.is_none()),
            "state {n}: a flat send is classic"
        );
    }
}

// ---------------------------------------------------------------------------
// The order, through Edit's 3D figure
// ---------------------------------------------------------------------------

/// Where an import put the creases: `(dx, dy)` added to every coordinate.
const PLACED: Point = [650.0, -37.5];

fn moved(model: &CreasePatternModel) -> CreasePatternModel {
    let mut moved = model.clone();
    for segment in &mut moved.line_segments {
        segment.a.x += PLACED[0];
        segment.a.y += PLACED[1];
        segment.b.x += PLACED[0];
        segment.b.y += PLACED[1];
    }
    moved
}

fn moved_order(order: &Fold3dGivenOrder) -> Fold3dGivenOrder {
    let moved = |p: &Point| [p[0] + PLACED[0], p[1] + PLACED[1]];
    Fold3dGivenOrder {
        faces: order.faces.iter().map(moved).collect(),
        orders: order.orders.clone(),
        cells: order
            .cells
            .iter()
            .map(|(faces, ring)| (faces.clone(), ring.iter().map(moved).collect()))
            .collect(),
    }
}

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

/// Whether `p` lies inside `ring`, or within `tolerance` of its outline.
fn within(ring: &[Point], p: Point, tolerance: f64) -> bool {
    inside(ring, p)
        || (0..ring.len()).any(|i| {
            let (a, b) = (ring[i], ring[(i + 1) % ring.len()]);
            let (dx, dy) = (b[0] - a[0], b[1] - a[1]);
            let length = dx * dx + dy * dy;
            let t = if length > 0.0 {
                (((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / length).clamp(0.0, 1.0)
            } else {
                0.0
            };
            (p[0] - a[0] - t * dx).hypot(p[1] - a[1] - t * dy) <= tolerance
        })
}

/// The vertex average of `ring`.
fn average(ring: &[Point]) -> Point {
    let n = ring.len() as f64;
    let [x, y] = ring
        .iter()
        .fold([0.0, 0.0], |[x, y], p| [x + p[0], y + p[1]]);
    [x / n, y / n]
}

/// Each cell the state sends lies on the paper of its first face, unfolded
/// ([`SpatialState::sheet_cells`]): its outline is the cell as that face's
/// paper holds it, so its vertex average is inside the face's sheet ring, to
/// `1e-6` of the sheet's span at an edge. An outline pulled back through any
/// other motion than the face's lands where its paper is not.
fn assert_sheet_cells_lie_on_their_first_face(state: &SpatialState, case: &str) {
    let parts = state.parts();
    let cells = state
        .sheet_cells()
        .unwrap_or_else(|e| panic!("{case}: the cells: {e:?}"));
    let extent = |k: usize| {
        let (lo, hi) = parts
            .vertices
            .iter()
            .fold((f64::INFINITY, f64::NEG_INFINITY), |(lo, hi), p| {
                (lo.min(p[k]), hi.max(p[k]))
            });
        hi - lo
    };
    let span = extent(0).max(extent(1));
    for (c, cell) in cells.iter().enumerate() {
        let first = cell.faces[0];
        let face = &parts.faces[parts
            .face_position(first)
            .unwrap_or_else(|| panic!("{case}: cell {c} names {first:?}"))];
        let ring: Vec<Point> = face
            .ring
            .iter()
            .map(|v| parts.vertices[v.0 as usize])
            .collect();
        let at = average(&cell.ring);
        assert!(
            within(&ring, at, 1e-6 * span),
            "{case}: sheet cell {c} at {at:?} is not on its first face {first:?}"
        );
    }
}

/// Each of a figure's cells lies on the paper it stacks: its vertex average,
/// in its plane's frame, is inside every face its stack names, to `1e-6` of
/// the span at an edge. A cell whose outline went through the wrong
/// placement stacks the order on paper drawn somewhere else.
fn assert_cells_lie_on_their_faces(render: &Folded3dRenderModel, case: &str) {
    let tolerance = 1e-6 * render.span;
    let in_plane = |plane: usize, points: &[f64], start: usize, len: usize| -> Vec<Point> {
        let frame = &render.plane_frames[plane * FOLDED_3D_PLANE_FRAME_STRIDE..];
        // up(3), origin(3), u(3), v(3)
        let (origin, u, v) = (&frame[3..6], &frame[6..9], &frame[9..12]);
        (start..start + len)
            .map(|p| {
                let d: Vec<f64> = (0..3).map(|k| points[3 * p + k] - origin[k]).collect();
                [
                    (0..3).map(|k| d[k] * u[k]).sum(),
                    (0..3).map(|k| d[k] * v[k]).sum(),
                ]
            })
            .collect()
    };
    for cell in 0..render.cell_count as usize {
        let attr = &render.cell_attr[cell * FOLDED_3D_CELL_ATTR_STRIDE..];
        let plane = attr[0] as usize;
        let ring = in_plane(
            plane,
            &render.cell_points,
            attr[1] as usize,
            attr[2] as usize,
        );
        let at = average(&ring);
        let (start, len) = (attr[3] as usize, attr[4] as usize);
        for &face in &render.cell_stack[start..start + len] {
            let face_attr = &render.face_attr[face as usize * FOLDED_3D_FACE_ATTR_STRIDE..];
            assert_eq!(
                face_attr[0] as usize, plane,
                "{case}: cell {cell}, face {face}"
            );
            let face_ring = in_plane(
                plane,
                &render.ring_points,
                face_attr[1] as usize,
                face_attr[2] as usize,
            );
            assert!(
                within(&face_ring, at, tolerance),
                "{case}: cell {cell} at {at:?} is not on face {face}, which it stacks"
            );
        }
    }
}

/// What Edit's figure of one send came to.
#[derive(Debug, PartialEq, Eq, PartialOrd, Ord)]
enum Drawn {
    /// Folded, every cell stacked, Fold's order read back.
    Folded,
    /// Edit's arrangement did not trace: drawn with no layer order.
    NoArrangement,
}

/// Send `state`, open it in Edit's 3D figure with its order, moved as an
/// import moves it, and read Fold's order back from the figure (see the
/// module docs).
fn assert_edit_draws_folds_order(state: &SpatialState, case: &str) -> Drawn {
    assert_edit_draws(state, case, true)
}

/// [`assert_edit_draws_folds_order`], the send's cells kept or left out
/// (`with_cells`): left out, Edit's figure traces its own arrangement.
fn assert_edit_draws(state: &SpatialState, case: &str, with_cells: bool) -> Drawn {
    let parts = state.parts();
    let model = spatial_cp_to_model(parts);
    assert_spelled(parts, &model, case);
    let read = moved(&through_fold_text(&model, case));
    let mut order = spatial_send_order(state).unwrap_or_else(|| panic!("{case}: an order"));
    assert_eq!(order.orders.len(), parts.order.len(), "{case}: every pair");
    assert_eq!(
        order.cells.len(),
        state.sheet_cells().map_or(0, |cells| cells.len()),
        "{case}: every cell"
    );
    assert_sheet_cells_lie_on_their_first_face(state, case);
    if !with_cells {
        order.cells.clear();
    }
    let order = moved_order(&order);
    // Edit folds the folding colours alone, as its 3D fold door does.
    let segments: Vec<LineSegment> = read
        .line_segments
        .iter()
        .filter(|s| s.color.is_folding_line())
        .cloned()
        .collect();
    let session =
        Fold3dSession::with_given_order(&segments, 1, FoldedFigureModel::default(), order.clone())
            .unwrap_or_else(|e| panic!("{case}: Edit's figure of the send: {e}"));
    let snapshot = session.snapshot();
    assert_eq!(snapshot.given_order.as_ref(), Some(&order), "{case}");
    assert_eq!(
        (snapshot.current_fold_case, snapshot.has_next_solution),
        (1, false),
        "{case}: the given order is the only one"
    );
    match snapshot.verdict {
        Fold3dVerdict::Folded => {}
        Fold3dVerdict::NoLayerOrder { .. } => return Drawn::NoArrangement,
        other => panic!("{case}: {other:?}"),
    }
    let render = session.render_model();
    assert_eq!(render.undetermined_cells, 0, "{case}: every cell stacked");
    assert_cells_lie_on_their_faces(render, case);

    // Each of Fold's faces as Edit holds it: the Edit face its witness lies
    // in, on the unfolded sheet.
    let placement = &session.admission().placement;
    let rings: Vec<Vec<Point>> = placement
        .rings
        .iter()
        .map(|ring| {
            ring.iter()
                .map(|&v| [placement.points[v].x, placement.points[v].y])
                .collect()
        })
        .collect();
    let frame = oristudio_fold::KernelFrame::of(&parts.sheet);
    let edit_of: BTreeMap<FaceId, usize> = parts
        .faces
        .iter()
        .map(|face| {
            let ring: Vec<Point> = face
                .ring
                .iter()
                .map(|v| parts.vertices[v.0 as usize])
                .collect();
            let [x, y] = frame.to_model(convex::centroid(&ring).unwrap_or_else(|| unreachable!()));
            let at = [x + PLACED[0], y + PLACED[1]];
            let found: Vec<usize> = (0..rings.len())
                .filter(|&e| inside(&rings[e], at))
                .collect();
            assert_eq!(found.len(), 1, "{case}: face {:?} in {found:?}", face.id);
            (face.id, found[0])
        })
        .collect();
    let mut made_of: BTreeMap<usize, Vec<FaceId>> = BTreeMap::new();
    for (&f, &e) in &edit_of {
        made_of.entry(e).or_default().push(f);
    }
    let facing = |e: usize| render.face_attr[e * FOLDED_3D_FACE_ATTR_STRIDE + 3];

    // Every pair a cell stacks, top first, read as a side and held against
    // Fold's order on the faces it is made of.
    let mut read_back = 0;
    for cell in 0..render.cell_count as usize {
        let attr = &render.cell_attr[cell * FOLDED_3D_CELL_ATTR_STRIDE..];
        let (start, len) = (attr[3] as usize, attr[4] as usize);
        let stack = &render.cell_stack[start..start + len];
        for (i, &upper) in stack.iter().enumerate() {
            for &lower in &stack[i + 1..] {
                let (upper, lower) = (upper as usize, lower as usize);
                // `upper` lies above `lower`: on `lower`'s front side
                // exactly when `lower`'s front looks up.
                let on_front = facing(lower) == 1;
                let same_facing = facing(upper) == facing(lower);
                let mut held = 0;
                for &fu in &made_of[&upper] {
                    for &fl in &made_of[&lower] {
                        if let Some(side) = parts.order.side(fu, fl, same_facing) {
                            assert_eq!(
                                side, on_front,
                                "{case}: cell {cell}: Edit draws {upper} over {lower} \
                                 against Fold's side for {fu:?}, {fl:?}"
                            );
                            held += 1;
                        }
                    }
                }
                assert!(
                    held > 0,
                    "{case}: cell {cell} stacks {upper} and {lower}, which Fold does not order"
                );
                read_back += 1;
            }
        }
    }
    let stacked_pairs: usize = (0..render.cell_count as usize)
        .map(|c| {
            let n = render.cell_attr[c * FOLDED_3D_CELL_ATTR_STRIDE + 4] as usize;
            n * n.saturating_sub(1) / 2
        })
        .sum();
    assert_eq!(read_back, stacked_pairs, "{case}");

    // Edit's own chord check under the order finds nothing.
    let index = session.planes();
    let ordering =
        given_ordering(placement, index, &order).unwrap_or_else(|e| panic!("{case}: {e}"));
    let above: BTreeMap<(usize, usize), bool> = ordering
        .relations
        .iter()
        .map(|r| ((r.upper_face, r.lower_face), true))
        .chain(
            ordering
                .relations
                .iter()
                .map(|r| ((r.lower_face, r.upper_face), false)),
        )
        .collect();
    let lines = folded_line_index(placement, index, Fold3dTolerances::DEFAULT);
    let found = interleavings(
        placement,
        index,
        &lines,
        &|a, b| above.get(&(a, b)).copied(),
        Fold3dTolerances::DEFAULT,
    );
    assert!(found.is_empty(), "{case}: {found:?}");
    Drawn::Folded
}

#[test]
fn edits_figure_of_a_raised_book_draws_folds_order() {
    for degrees in [15.0, 90.0, 137.5] {
        let case = format!("the book raised {degrees}°");
        let state = raised_book(degrees);
        assert!(!state.parts().order.is_empty(), "{case}: stacks to order");
        assert_eq!(
            assert_edit_draws_folds_order(&state, &case),
            Drawn::Folded,
            "{case}"
        );
    }
}

/// The strip chains (`spatial_support::strip_chain`): panels standing in
/// two vertical planes and leaning back, with paper stacked in the table
/// under them: on a precrease (S1), which Edit holds as one face with the
/// paper either side of it, in pockets, and hanging off the table.
#[test]
fn edits_figure_of_the_strip_chains_draws_folds_order() {
    use spatial_support::strip_chain::{C_POCKET, FoldBack, HANGING, Layout, POCKET, parent_or};
    let layouts = [
        ("C on precreased paper", Layout::S1),
        (
            "C on D",
            Layout {
                precrease: None,
                ..Layout::S1
            },
        ),
        ("C inside D's pocket", Layout::pocket(POCKET, true)),
        ("C over D's pocket", Layout::pocket(POCKET, false)),
        (
            "D folded back past C",
            Layout {
                fold_back: Some(FoldBack::FAR),
                ..Layout::S1
            },
        ),
        (
            "C's pocket around D",
            Layout {
                precrease: None,
                c_pocket: Some(C_POCKET),
                ..Layout::S1
            },
        ),
        (
            "D hanging off the table",
            Layout {
                hanging: Some(HANGING),
                ..Layout::S1
            },
        ),
    ];
    let mut folded = Vec::new();
    for (name, layout) in layouts {
        let Ok(state) = parent_or(layout) else {
            continue;
        };
        if assert_edit_draws_folds_order(&state, name) == Drawn::Folded {
            folded.push(name);
        }
    }
    eprintln!("strip chains Edit folded with Fold's order: {folded:?}");
    // S1's precrease crosses the stack: the two faces it splits D into are
    // one face in Edit, ordered against C as one.
    assert!(folded.contains(&"C on precreased paper"), "{folded:?}");
    let s1 = parent_or(Layout::S1).unwrap_or_else(|e| panic!("{e}"));
    assert!(
        s1.parts()
            .creases
            .iter()
            .any(|c| matches!(c.kind, CreaseKind::Flat(_))),
        "S1 holds a precrease"
    );
}

/// Paper that only touches (`tests/spatial_scene.rs`,
/// `edits_own_cells_fail_where_paper_only_touches`): two flaps folded in to
/// touch along a strip narrower than Fold's tolerance, which Edit's census
/// counts and Fold's order holds no side for. Edit's own arrangement does
/// not trace there, so with its own cells the figure has no layer order;
/// with the cells Fold sends it stacks Fold's, flat and with the bottom of
/// the model raised so the strip stands in two planes.
#[test]
fn edits_figure_of_paper_that_only_touches_draws_folds_order() {
    let square = State::flat(Sheet::square(), StartSide::Front).unwrap_or_else(|e| panic!("{e}"));
    for w in [5e-7, 1e-7, 2e-8] {
        let s = fold(&square, &all(x_eq(0.25), [0.1, 0.5], Direction::Valley)).state;
        let s = fold(
            &s,
            &all(x_eq(0.75 - w / 2.0), [0.9, 0.5], Direction::Valley),
        )
        .state;
        let case = format!("flaps touching along a strip {w} wide");
        let flat = SpatialState::make(SpatialParts::from_state(&s))
            .unwrap_or_else(|e| panic!("{case}: refused as {}: {e}", e.code()));
        assert!(
            !flat.sheet_cells().unwrap_or_default().is_empty(),
            "{case}: cells"
        );
        assert_eq!(
            assert_edit_draws(&flat, &case, false),
            Drawn::NoArrangement,
            "{case}: Edit's own cells"
        );
        assert_eq!(
            assert_edit_draws_folds_order(&flat, &case),
            Drawn::Folded,
            "{case}: Fold's cells"
        );

        // The bottom of the model raised 90°, every layer: the strip on the table and standing.
        let op = all(y_eq(0.3), [0.5, 0.1], Direction::Valley);
        let raise = SpatialFold::from_plain(&s, &op, turn(90.0))
            .unwrap_or_else(|| panic!("{case}: a 3D op"));
        let standing = match FoldParent::Flat(&s).fold(&raise) {
            Ok(landed) => match landed.state {
                Normalised::Spatial(state) => state,
                Normalised::Flat { .. } => panic!("{case}: the raise landed flat"),
            },
            Err(refused) => panic!("{case}: refused as {}: {refused}", refused.code()),
        };
        let case = format!("{case}, its bottom raised 90°");
        assert_eq!(
            assert_edit_draws(&standing, &case, false),
            Drawn::NoArrangement,
            "{case}: Edit's own cells"
        );
        assert_eq!(
            assert_edit_draws_folds_order(&standing, &case),
            Drawn::Folded,
            "{case}: Fold's cells"
        );
    }
}

#[test]
fn edits_figure_of_raised_campaign_states_draws_folds_order() {
    let states = raised_states(2);
    let mut drawn: BTreeMap<Drawn, usize> = BTreeMap::new();
    let mut ordered = 0;
    for (case, state) in &states {
        ordered += usize::from(!state.parts().order.is_empty());
        *drawn
            .entry(assert_edit_draws_folds_order(state, case))
            .or_default() += 1;
    }
    eprintln!(
        "{} raised states, {ordered} with an order to send: {drawn:?}",
        states.len()
    );
    assert!(ordered > 0, "no raised state has an order to send");
    assert!(
        drawn.get(&Drawn::Folded).copied().unwrap_or(0) > 0,
        "Edit folded none of them"
    );
}

/// The same over the whole digest campaign, the failures counted rather
/// than stopping at the first:
/// `cargo test -p oristudio-fold --features kernel --release --test spatial_send -- --ignored --nocapture`.
#[test]
#[ignore = "the whole campaign; run with --release --ignored --nocapture"]
fn edits_figure_of_every_raised_campaign_state_draws_folds_order() {
    let states = raised_states(400);
    let mut drawn: BTreeMap<Drawn, usize> = BTreeMap::new();
    let mut failures: Vec<String> = Vec::new();
    let mut ordered = 0;
    // What the cells cost the order a figure keeps: the largest with and
    // without them, and the total of each.
    let (mut largest, mut largest_bare, mut total, mut total_bare) = (0, 0, 0, 0);
    for (case, state) in &states {
        ordered += usize::from(!state.parts().order.is_empty());
        if let Some(order) = spatial_send_order(state) {
            let bare = Fold3dGivenOrder {
                cells: Vec::new(),
                ..order.clone()
            };
            largest = largest.max(order.encoded_len());
            largest_bare = largest_bare.max(bare.encoded_len());
            total += order.encoded_len();
            total_bare += bare.encoded_len();
        }
        match std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| {
            assert_edit_draws_folds_order(state, case)
        })) {
            Ok(outcome) => *drawn.entry(outcome).or_default() += 1,
            Err(e) => failures.push(
                e.downcast_ref::<String>()
                    .cloned()
                    .or_else(|| e.downcast_ref::<&str>().map(|s| s.to_string()))
                    .unwrap_or_default(),
            ),
        }
    }
    eprintln!(
        "{} raised states, {ordered} with an order to send: {drawn:?}; {} failures",
        states.len(),
        failures.len()
    );
    eprintln!(
        "the order kept: largest {largest} bytes with the cells, {largest_bare} without; \
         {total} bytes in all with them, {total_bare} without (budget {})",
        oristudio_cp::folding3d::GIVEN_ORDER_MAX_BYTES
    );
    for failure in failures.iter().take(10) {
        eprintln!("  {failure}");
    }
    assert!(failures.is_empty());
}

/// An order that does not describe the creases is refused, never drawn: a
/// witness off the paper, and a pair turned around against a second copy of
/// itself.
#[test]
fn an_order_that_does_not_fit_is_refused() {
    use oristudio_cp::folding3d::{Fold3dSessionError, GivenOrderError};
    let state = raised_book(90.0);
    let parts = state.parts();
    let model = through_fold_text(&spatial_cp_to_model(parts), "the book");
    let segments: Vec<LineSegment> = model
        .line_segments
        .iter()
        .filter(|s| s.color.is_folding_line())
        .cloned()
        .collect();
    let order = spatial_send_order(&state).unwrap_or_else(|| unreachable!());
    let fold = |order: Fold3dGivenOrder| {
        Fold3dSession::with_given_order(&segments, 1, FoldedFigureModel::default(), order).err()
    };
    let mut off = order.clone();
    off.faces[0] = [9_000.0, 9_000.0];
    assert!(matches!(
        fold(off),
        Some(Fold3dSessionError::Given(GivenOrderError::NoFace {
            witness: 0,
            ..
        }))
    ));
    let mut both_ways = order.clone();
    let (f, g, s) = both_ways.orders[0];
    both_ways.orders.push((f, g, -s));
    assert!(matches!(
        fold(both_ways),
        Some(Fold3dSessionError::Given(
            GivenOrderError::Contradiction { .. }
        ))
    ));
    let mut signed = order;
    signed.orders[0].2 = 0;
    assert!(matches!(
        fold(signed),
        Some(Fold3dSessionError::Given(GivenOrderError::InvalidSign {
            order: 0,
            sign: 0
        }))
    ));
}
