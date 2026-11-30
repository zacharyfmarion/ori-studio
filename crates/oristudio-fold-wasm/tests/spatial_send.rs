//! Send to Edit of a 3D state through the bridge
//! (`implementation-plans/fold-3d-folds.md`, "Downstream", "Send to Edit"),
//! every step folded as the document stores it, on the 3D fixture
//! `tests/fixtures/fold-examples/raise-flap-3d.osf` (whose 3D steps hold no
//! stacked paper, so their orders are empty) and on a book raised to 90°
//! (two stacks to order):
//!
//! - a 3D step sends its FOLD text, every crease it holds short of flat at its
//!   magnitude, with its layer order and the text's line bounds; a flat step
//!   sends the text it always sent, and nothing else;
//! - Edit's session opens the text, merged beside a pattern already on its
//!   canvas as Import (add) does, and folds the added creases in 3D with the
//!   order moved as the merge moved the creases: its gate accepts them, the
//!   figure says its order was given and is the only one, every cell is
//!   stacked, and its faces are where Edit's own 3D fold of the same creases
//!   puts them. Witnesses moved some other way land in no face, and Edit
//!   throws rather than draw.

#![cfg(not(target_arch = "wasm32"))]

use std::collections::BTreeMap;

use oristudio_cp::folding::FoldedFigureModel;
use oristudio_cp::folding3d::{Fold3dGivenOrder, Fold3dVerdict};
use oristudio_cp::io::fold::import_fold_json;
use oristudio_cp::model::CreasePatternModel;
use oristudio_cp::session::{CpSession, Fold3dFoldResult};
use oristudio_fold_wasm::bridge::Bridge;
use oristudio_fold_wasm::io;
use oristudio_fold_wasm::keys::op_from_json;
use oristudio_fold_wasm::wire::{Choices, Outcome, Paper};
use serde_json::{Value, json};

const FIXTURE: &str = concat!(
    env!("CARGO_MANIFEST_DIR"),
    "/../../tests/fixtures/fold-examples/raise-flap-3d.osf"
);

const TITLE: &str = "Raise a flap";

/// A square already on Edit's canvas: four border lines.
const SQUARE_CP: &str =
    "1 -200 -200 200 -200\n1 200 -200 200 200\n1 200 200 -200 200\n1 -200 200 -200 -200\n";

fn sheet(bridge: &mut Bridge, paper: Value) -> u32 {
    let paper: Paper = serde_json::from_value(paper).unwrap_or_else(|e| panic!("{e}"));
    match bridge.sheet(&paper) {
        Outcome::Ok(made) => made.state,
        Outcome::Refused(r) => panic!("{:?}", r.refusal),
    }
}

fn land(bridge: &mut Bridge, parent: u32, op: Value, case: &str) -> u32 {
    let op = op_from_json(op).unwrap_or_else(|e| panic!("{case}: {e}"));
    match bridge.apply(parent, &op, &Choices::default()) {
        Ok(Outcome::Ok(applied)) => applied.state,
        other => panic!("{case}: {:?}", other.map(|o| o.refused().map(|r| r.code()))),
    }
}

/// The fixture's steps landed on its sheet, by step id.
fn fixture_states(bridge: &mut Bridge) -> BTreeMap<String, u32> {
    let text = std::fs::read_to_string(FIXTURE).unwrap_or_else(|e| panic!("{FIXTURE}: {e}"));
    let file: Value = serde_json::from_str(&text).unwrap_or_else(|e| panic!("{e}"));
    let sequence = &file["workspace"]["foldSequences"][0];
    let sheet = sheet(bridge, sequence["paper"].clone());
    let mut states = BTreeMap::new();
    for step in sequence["steps"].as_array().into_iter().flatten() {
        let id = step["id"].as_str().unwrap_or_default().to_string();
        let parent = match step["parent"].as_str() {
            Some(parent) => states[parent],
            None => sheet,
        };
        let state = land(bridge, parent, step["op"].clone(), &id);
        states.insert(id, state);
    }
    states
}

/// `[min_x, min_y, max_x, max_y]` over `lines`' ends.
fn bounds_of(lines: &[oristudio_cp::geometry::LineSegment]) -> [f64; 4] {
    lines.iter().flat_map(|s| [s.a, s.b]).fold(
        [f64::INFINITY, f64::INFINITY, -f64::INFINITY, -f64::INFINITY],
        |[x0, y0, x1, y1], p| [x0.min(p.x), y0.min(p.y), x1.max(p.x), y1.max(p.y)],
    )
}

fn magnitudes(model: &CreasePatternModel) -> Vec<f64> {
    model
        .line_segments
        .iter()
        .filter_map(|s| s.fold_magnitude.map(|m| m.degrees()))
        .collect()
}

/// Send a 3D `state`, open it in Edit beside a square, fold the added
/// creases with the order it sent, moved as the merge moved them, and check
/// the figure (see the module docs). Answers how many pairs the order
/// holds.
fn assert_opens_in_edit(bridge: &Bridge, state: u32, open: &[f64], case: &str) -> usize {
    let sent = io::send_to_edit(bridge, state, Some(TITLE)).unwrap_or_else(|e| panic!("{e}"));
    let folded = sent
        .folded
        .clone()
        .unwrap_or_else(|| panic!("{case}: a 3D step sends its order"));
    let model = import_fold_json(&sent.text).unwrap_or_else(|e| panic!("{case}: {e}"));
    let got = magnitudes(&model);
    assert_eq!(got.len(), open.len(), "{case}: {got:?}");
    for (g, w) in got.iter().zip(open) {
        assert!((g - w).abs() < 1e-9, "{case}: {got:?}");
    }
    let lines = model.line_segments.len();
    assert_eq!(bounds_of(&model.line_segments), folded.bounds, "{case}");

    // Edit: a square already on the canvas, the send merged beside it.
    let mut session = CpSession::new();
    let target = session
        .load_cp(SQUARE_CP, "Canvas")
        .unwrap_or_else(|e| panic!("{}", e.message));
    let imported = session
        .load_fold(&sent.text, TITLE)
        .unwrap_or_else(|e| panic!("{}", e.message));
    session
        .import_add(target, imported)
        .unwrap_or_else(|e| panic!("{}", e.message));
    let merged = session
        .document_snapshot(target)
        .unwrap_or_else(|e| panic!("{}", e.message));
    let placed = bounds_of(&merged.crease_pattern.line_segments[4..]);
    let shift = [placed[0] - folded.bounds[0], placed[1] - folded.bounds[1]];
    assert!(shift[0] > 0.0, "{case}: the merge put it beside the square");
    // Every witness and every cell's outline moved as the merge moved the creases.
    let moved = |p: &[f64; 2]| [p[0] + shift[0], p[1] + shift[1]];
    assert!(
        !folded.order.cells.is_empty(),
        "{case}: the state's cells go with the order"
    );
    let order = Fold3dGivenOrder {
        faces: folded.order.faces.iter().map(moved).collect(),
        orders: folded.order.orders.clone(),
        cells: folded
            .order
            .cells
            .iter()
            .map(|(faces, ring)| (faces.clone(), ring.iter().map(moved).collect()))
            .collect(),
    };
    let added: Vec<usize> = (5..=4 + lines).collect();
    let (snapshot, render) = match session.folded_figure_fold_3d_with_order(
        target,
        &added,
        1,
        order.clone(),
        FoldedFigureModel::default(),
    ) {
        Ok(Fold3dFoldResult::Placed {
            snapshot, render, ..
        }) => (snapshot, render),
        Ok(Fold3dFoldResult::Refused { refusal }) => panic!("{case}: refused {refusal:?}"),
        Err(e) => panic!("{case}: {}", e.message),
    };
    assert_eq!(snapshot.verdict, Fold3dVerdict::Folded, "{case}");
    assert_eq!(snapshot.given_order.as_ref(), Some(&order), "{case}");
    assert_eq!(
        (snapshot.current_fold_case, snapshot.has_next_solution),
        (1, false),
        "{case}"
    );
    assert_eq!(render.undetermined_cells, 0, "{case}");

    // Edit's own 3D fold of the same creases places the same faces.
    let searched =
        match session.folded_figure_fold_3d(target, &added, 1, FoldedFigureModel::default()) {
            Ok(Fold3dFoldResult::Placed {
                snapshot, render, ..
            }) => (snapshot, render),
            other => panic!("{case}: {:?}", other.err().map(|e| e.message)),
        };
    assert_eq!(searched.0.given_order, None, "{case}: a search gives none");
    assert_eq!(
        (
            &render.ring_points,
            &render.face_attr,
            &render.edge_fold_degrees
        ),
        (
            &searched.1.ring_points,
            &searched.1.face_attr,
            &searched.1.edge_fold_degrees
        ),
        "{case}"
    );

    // Witnesses moved some other way than the creases: none lands.
    if !order.faces.is_empty() {
        let mut astray = order.clone();
        for p in &mut astray.faces {
            p[0] += 2_000.0;
        }
        let thrown = session
            .folded_figure_fold_3d_with_order(
                target,
                &added,
                1,
                astray,
                FoldedFigureModel::default(),
            )
            .err()
            .map(|e| e.code);
        assert_eq!(thrown, Some("fold_3d_given_order"), "{case}");
    }
    order.orders.len()
}

#[test]
fn the_fixtures_3d_steps_open_in_edits_3d_figure_and_its_flat_steps_send_as_before() {
    let mut bridge = Bridge::new();
    let states = fixture_states(&mut bridge);
    let mut opened = 0;
    for (id, &state) in &states {
        match id.as_str() {
            // The right half raised to 90°; then the corner beside it too.
            "fstep-raise-flap-3d-1" => {
                assert_opens_in_edit(&bridge, state, &[90.0], id);
                opened += 1;
            }
            "fstep-raise-flap-3d-4" => {
                assert_opens_in_edit(&bridge, state, &[90.0, 90.0], id);
                opened += 1;
            }
            _ => {
                let sent = io::send_to_edit(&bridge, state, Some(TITLE))
                    .unwrap_or_else(|e| panic!("{id}: {e}"));
                let flat = bridge.flat_state(state).unwrap_or_else(|e| panic!("{e}"));
                let text =
                    io::send_to_edit_text(flat, Some(TITLE)).unwrap_or_else(|e| panic!("{e}"));
                assert_eq!(sent.text, text, "{id}");
                assert_eq!(sent.folded, None, "{id}");
                let model = import_fold_json(&sent.text).unwrap_or_else(|e| panic!("{e}"));
                assert!(
                    magnitudes(&model).is_empty(),
                    "{id}: a flat send is classic"
                );
            }
        }
    }
    assert_eq!(opened, 2);
}

/// The square folded in half along x = 0.5, then the book raised to 90°
/// about y = 0.5: a stack of two standing beside a stack of two on the
/// table, an order of two pairs to send.
#[test]
fn a_raised_book_opens_in_edit_with_its_order() {
    let mut bridge = Bridge::new();
    let square = sheet(&mut bridge, json!({ "shape": { "kind": "square" } }));
    let book = land(
        &mut bridge,
        square,
        json!({
            "kind": "valley",
            "line": { "via": "free", "through": [[0.5, 0.0], [0.5, 1.0]] },
            "moving": [0.75, 0.5],
            "seed": { "scope": "all" },
            "landing": { "kind": "outer" }
        }),
        "the book",
    );
    let raised = land(
        &mut bridge,
        book,
        json!({
            "kind": "valley",
            "line": { "via": "free", "through": [[0.0, 0.5], [0.5, 0.5]] },
            "moving": [0.25, 0.75],
            "seed": { "scope": "all" },
            "landing": { "kind": "outer" },
            "angle": 90,
            "on": [0.25, 0.75]
        }),
        "the book raised",
    );
    let pairs = assert_opens_in_edit(&bridge, raised, &[90.0, 90.0], "the book raised");
    assert_eq!(pairs, 2, "a pair in each stack");
}
