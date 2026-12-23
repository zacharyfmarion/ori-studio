//! Import CP of a crease pattern with fold angles, through the bridge
//! (`implementation-plans/fold-3d-folds.md`, Import CP of a pattern with
//! fold angles; owner, 2026-11-30: "Yes, add it"), on the 3D fixture
//! `tests/fixtures/fold-examples/raise-flap-3d.osf` (whose 3D steps stack no
//! paper) and on a book raised to 90° (two stacks to order):
//!
//! - **The round trip.** A 3D step sent to Edit, merged beside a square on
//!   Edit's canvas and folded there with the order Fold sent (Edit's
//!   receiving side), comes back through Import CP of Edit's pattern — the
//!   added lines as Edit's FOLD export writes them, with the order Edit's
//!   figure keeps — as the same 3D state: the same `fs1` keys, imported
//!   after the step it was sent from. The order comes from the figure; with
//!   none, from Edit's search; from a FOLD file's own `faceOrders` as well.
//! - **The step** is a `spatial` jump whose `cpJson` keeps the angles, and a
//!   replay of it through `Bridge::apply` lands the same keys with no search.
//!   A flat import's op and text are what they always were.
//! - **A 3D import has one order**: ‹ 1 of 1 ›, no component to choose in.

#![cfg(not(target_arch = "wasm32"))]

use std::collections::BTreeMap;

use oristudio_cp::folding::FoldedFigureModel;
use oristudio_cp::folding3d::Fold3dGivenOrder;
use oristudio_cp::session::{CpSession, Fold3dFoldResult};
use oristudio_fold::OrderSource;
use oristudio_fold_wasm::bridge::Bridge;
use oristudio_fold_wasm::io::{self, CpFile, CpFormat, Imports, JumpOp, Limits, Opened, Target};
use oristudio_fold_wasm::keys::op_from_json;
use oristudio_fold_wasm::wire::{Choices, Op, Outcome, Paper};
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

/// The square folded in half along x = 0.5, then the book raised to 90°
/// about y = 0.5: two stacks of two, two pairs to order.
fn raised_book(bridge: &mut Bridge) -> u32 {
    let square = sheet(bridge, json!({ "shape": { "kind": "square" } }));
    let book = land(
        bridge,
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
    land(
        bridge,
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
    )
}

fn keys(bridge: &Bridge, state: u32) -> Vec<String> {
    let mut keys = oristudio_fold_wasm::canonical::spatial_canonical_keys(
        match bridge.state(state).unwrap_or_else(|e| panic!("{e}")) {
            oristudio_fold::reversal::StateRef::Spatial(state) => state,
            oristudio_fold::reversal::StateRef::Flat(_) => panic!("state {state} is flat"),
        },
    );
    keys.sort();
    keys
}

/// What Edit holds after a Send to Edit of `state`: the text merged beside
/// a square already on its canvas, folded in 3D with the order sent, moved
/// as the merge moved the creases (`openSentFoldedFigure.ts`). Answers the
/// added lines as Edit's FOLD export of them writes them (a linked pattern
/// in Fold's Import CP), and the order Edit's figure keeps.
fn through_edit(bridge: &Bridge, state: u32, case: &str) -> (String, Fold3dGivenOrder) {
    let sent = io::send_to_edit(bridge, state, Some(TITLE)).unwrap_or_else(|e| panic!("{e}"));
    let folded = sent
        .folded
        .unwrap_or_else(|| panic!("{case}: a 3D step sends its order"));
    let mut session = CpSession::new();
    let target = session
        .load_cp(SQUARE_CP, "Canvas")
        .unwrap_or_else(|e| panic!("{}", e.message));
    let imported = session
        .load_fold(&sent.text, TITLE)
        .unwrap_or_else(|e| panic!("{}", e.message));
    let before = session
        .document_snapshot(target)
        .unwrap_or_else(|e| panic!("{}", e.message))
        .crease_pattern
        .line_segments
        .len();
    session
        .import_add(target, imported)
        .unwrap_or_else(|e| panic!("{}", e.message));
    let merged = session
        .document_snapshot(target)
        .unwrap_or_else(|e| panic!("{}", e.message));
    let added: Vec<usize> = (before + 1..=merged.crease_pattern.line_segments.len()).collect();
    let placed = merged.crease_pattern.line_segments[before..]
        .iter()
        .flat_map(|s| [s.a, s.b])
        .fold([f64::INFINITY; 2], |[x, y], p| [x.min(p.x), y.min(p.y)]);
    let shift = [placed[0] - folded.bounds[0], placed[1] - folded.bounds[1]];
    let moved = |p: &[f64; 2]| [p[0] + shift[0], p[1] + shift[1]];
    let order = Fold3dGivenOrder {
        faces: folded.order.faces.iter().map(moved).collect(),
        orders: folded.order.orders.clone(),
        // The cells move with the creases too, as `placedSentOrder` moves them.
        cells: folded
            .order
            .cells
            .iter()
            .map(|(faces, ring)| (faces.clone(), ring.iter().map(moved).collect()))
            .collect(),
    };
    let kept = match session.folded_figure_fold_3d_with_order(
        target,
        &added,
        1,
        order,
        FoldedFigureModel::default(),
    ) {
        Ok(Fold3dFoldResult::Placed { snapshot, .. }) => snapshot
            .given_order
            .unwrap_or_else(|| panic!("{case}: the figure keeps its order")),
        Ok(Fold3dFoldResult::Refused { refusal }) => panic!("{case}: refused {refusal:?}"),
        Err(e) => panic!("{case}: {}", e.message),
    };
    let text = session
        .export_fold_lines(target, &added)
        .unwrap_or_else(|e| panic!("{}", e.message));
    (text, kept)
}

fn opened(outcome: Result<Outcome<Opened>, io::IoCallError>, case: &str) -> Opened {
    match outcome {
        Ok(Outcome::Ok(opened)) => opened,
        Ok(Outcome::Refused(refused)) => panic!("{case}: refused {:?}", refused.refusal),
        Err(e) => panic!("{case}: {e}"),
    }
}

/// Import `text` (a FOLD file) after `state` carrying `given`, check it
/// opened in 3D with its one order from `source`, pick it, and replay the op
/// it stores: both land `want`'s keys. Answers the op.
fn import_back(
    bridge: &mut Bridge,
    state: u32,
    text: &str,
    given: &[Fold3dGivenOrder],
    source: OrderSource,
    case: &str,
) -> io::CpJump {
    let want = keys(bridge, state);
    let mut imports = Imports::new();
    let file = CpFile::of(CpFormat::Fold);
    let target = Target::After {
        state,
        up: None,
        held: None,
    };
    let opened = opened(
        imports.open_carrying(
            bridge,
            file,
            given,
            text.as_bytes(),
            target,
            &Limits::default(),
        ),
        case,
    );
    let spatial = opened
        .spatial
        .unwrap_or_else(|| panic!("{case}: opened flat"));
    assert_eq!(spatial.order, source, "{case}");
    assert_eq!(
        (
            opened.count.orders,
            opened.count.exact,
            opened.components.len()
        ),
        (1, true, 0),
        "{case}: one order, nothing to choose"
    );
    let landed = match imports.pick(bridge, opened.import, &[]) {
        Ok(Outcome::Ok(landed)) => landed,
        other => panic!("{case}: {:?}", other.map(|o| o.refused().map(|r| r.code()))),
    };
    assert_eq!(keys(bridge, landed.state), want, "{case}: picked");
    let JumpOp::CpJump(jump) = landed.op else {
        panic!("{case}: not a cp-jump");
    };
    assert!(jump.spatial, "{case}");
    let stored: Value = serde_json::from_str(&jump.cp_json).unwrap_or_default();
    assert!(
        stored["edges_foldAngle"]
            .as_array()
            .is_some_and(|a| !a.is_empty()),
        "{case}: the text keeps its angles"
    );
    // A replay: the op as the document stores it, through `apply`.
    let op = op_from_json(serde_json::to_value(JumpOp::CpJump(jump.clone())).unwrap_or_default())
        .unwrap_or_else(|e| panic!("{case}: {e}"));
    let replayed = match bridge.apply(state, &op, &Choices::default()) {
        Ok(Outcome::Ok(applied)) => applied.state,
        other => panic!("{case}: {:?}", other.map(|o| o.refused().map(|r| r.code()))),
    };
    assert_eq!(keys(bridge, replayed), want, "{case}: replayed");
    // Flat paper's own landing refuses a jump that lands in 3D.
    if let oristudio_fold::reversal::StateRef::Flat(flat) =
        bridge.state(state).unwrap_or_else(|e| panic!("{e}"))
    {
        assert!(io::land(flat, &jump).is_err(), "{case}");
    }
    refused_unless_as_made(bridge, state, &jump, case);
    jump
}

/// A 3D jump stored otherwise than it was made is refused, never landed as
/// something else: not marked `spatial` (what a flat import stores), turned
/// or turned over (the Layer order dialog never turns a 3D import). After the
/// 3D state it was made after, and after flat paper of the same square.
fn refused_unless_as_made(bridge: &mut Bridge, state: u32, jump: &io::CpJump, case: &str) {
    let flat = sheet(bridge, json!({ "shape": { "kind": "square" } }));
    let unmarked = io::CpJump {
        spatial: false,
        ..jump.clone()
    };
    let turned = io::CpJump {
        turn_deg: 90.0,
        ..jump.clone()
    };
    let turned_over = io::CpJump {
        turned_over: true,
        ..jump.clone()
    };
    for (what, op) in [
        ("not marked spatial", unmarked),
        ("turned", turned),
        ("turned over", turned_over),
    ] {
        for parent in [state, flat] {
            let refused = bridge.apply(parent, &Op::CpJump(op.clone()), &Choices::default());
            assert_eq!(
                refused
                    .map(|o| o.refused().map(|r| r.code()))
                    .ok()
                    .flatten(),
                Some("import_stored_unreadable"),
                "{case}: {what}, after state {parent}"
            );
        }
    }
    bridge.release(flat);
}

#[test]
fn the_fixtures_3d_steps_come_back_from_edit_as_the_same_state() {
    let mut bridge = Bridge::new();
    let states = fixture_states(&mut bridge);
    for id in ["fstep-raise-flap-3d-1", "fstep-raise-flap-3d-4"] {
        let state = states[id];
        let (text, kept) = through_edit(&bridge, state, id);
        // Edit's figure keeps an order with no pairs: no paper stacks.
        assert!(kept.orders.is_empty(), "{id}");
        import_back(&mut bridge, state, &text, &[kept], OrderSource::Carried, id);
        // Carrying nothing, the only order is the empty one.
        import_back(&mut bridge, state, &text, &[], OrderSource::Unstacked, id);
    }
}

#[test]
fn a_raised_book_comes_back_from_edit_with_its_order() {
    let mut bridge = Bridge::new();
    let raised = raised_book(&mut bridge);
    let (text, kept) = through_edit(&bridge, raised, "the book raised");
    assert_eq!(kept.orders.len(), 2);
    import_back(
        &mut bridge,
        raised,
        &text,
        std::slice::from_ref(&kept),
        OrderSource::Carried,
        "carried",
    );
    // Without the figure's order, Edit's own search finds the same one.
    import_back(
        &mut bridge,
        raised,
        &text,
        &[],
        OrderSource::Searched,
        "searched",
    );
}

/// A FOLD file whose root frame orders its own faces (`faceOrders` over
/// `faces_vertices`) carries that order: here the raised book's, as Fold
/// sent it, written on the faces of the text Send to Edit writes. FOLD signs
/// each triple against g's normal, by the right-hand rule of g's ring; that
/// text winds its rings clockwise, which face the paper's back, so the
/// order's signs, which say which side of g's front f lies on, are turned
/// over to be written there. Written as they are, the order is read the
/// other way round: the gate refuses it, and Edit's search is taken.
#[test]
fn a_fold_files_own_face_orders_are_carried() {
    let mut bridge = Bridge::new();
    let raised = raised_book(&mut bridge);
    let sent = io::send_to_edit(&bridge, raised, Some(TITLE)).unwrap_or_else(|e| panic!("{e}"));
    let order = sent.folded.unwrap_or_else(|| unreachable!()).order;
    let file: Value = serde_json::from_str(&sent.text).unwrap_or_else(|e| panic!("{e}"));
    let coords: Vec<[f64; 2]> = file["vertices_coords"]
        .as_array()
        .into_iter()
        .flatten()
        .map(|c| {
            [
                c[0].as_f64().unwrap_or(f64::NAN),
                c[1].as_f64().unwrap_or(f64::NAN),
            ]
        })
        .collect();
    let rings: Vec<Vec<[f64; 2]>> = file["faces_vertices"]
        .as_array()
        .into_iter()
        .flatten()
        .map(|ring| {
            ring.as_array()
                .into_iter()
                .flatten()
                .map(|v| coords[v.as_u64().unwrap_or(0) as usize])
                .collect()
        })
        .collect();
    assert!(!rings.is_empty(), "the sent text has its faces");
    let face_of = |p: [f64; 2]| {
        rings
            .iter()
            .position(|ring| {
                let polygon: Vec<[f64; 2]> = ring.clone();
                oristudio_geometry::convex::contains_point(&polygon, p, 1e-9) || {
                    let reversed: Vec<[f64; 2]> = polygon.iter().rev().copied().collect();
                    oristudio_geometry::convex::contains_point(&reversed, p, 1e-9)
                }
            })
            .unwrap_or_else(|| panic!("no face of the text at {p:?}"))
    };
    let faces_front = |g: usize| oristudio_geometry::convex::signed_area(&rings[g]) >= 0.0;
    assert!(
        (0..rings.len()).all(|g| !faces_front(g)),
        "Send to Edit's text winds its rings clockwise"
    );
    let written = |per_fold: bool| {
        let face_orders: Vec<Value> = order
            .orders
            .iter()
            .map(|&(f, g, s)| {
                let g = face_of(order.faces[g as usize]);
                let s = if per_fold && !faces_front(g) { -s } else { s };
                json!([face_of(order.faces[f as usize]), g, s])
            })
            .collect();
        let mut file = file.clone();
        file["faceOrders"] = json!(face_orders);
        file.to_string()
    };
    import_back(
        &mut bridge,
        raised,
        &written(true),
        &[],
        OrderSource::Carried,
        "faceOrders",
    );
    import_back(
        &mut bridge,
        raised,
        &written(false),
        &[],
        OrderSource::Searched,
        "faceOrders signed against the front",
    );
}

/// A flat pattern's import is what it always was: no `spatial` key on the
/// op, no angles in its text, its orders to choose among.
#[test]
fn a_flat_import_is_as_it_was() {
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
    let flat = bridge
        .flat_state(book)
        .unwrap_or_else(|e| panic!("{e}"))
        .clone();
    let text = io::send_to_edit_text(&flat, Some(TITLE)).unwrap_or_else(|e| panic!("{e}"));
    let mut imports = Imports::new();
    let opened = opened(
        imports.open(
            &bridge,
            CpFile::of(CpFormat::Fold),
            text.as_bytes(),
            Target::After {
                state: square,
                up: None,
                held: None,
            },
            &Limits::default(),
        ),
        "the book",
    );
    assert!(opened.spatial.is_none());
    let as_json = serde_json::to_value(&opened).unwrap_or_default();
    assert!(as_json.get("spatial").is_none(), "{as_json}");
    assert!(as_json["summary"].get("open").is_none(), "{as_json}");
    let choice = vec![0; opened.components.len()];
    let landed = match imports.pick(&mut bridge, opened.import, &choice) {
        Ok(Outcome::Ok(landed)) => landed,
        other => panic!("{:?}", other.map(|o| o.refused().map(|r| r.code()))),
    };
    let op = serde_json::to_value(&landed.op).unwrap_or_default();
    assert!(op.get("spatial").is_none(), "{op}");
    let cp: Value =
        serde_json::from_str(op["cpJson"].as_str().unwrap_or_default()).unwrap_or_default();
    assert!(cp.get("edges_foldAngle").is_none(), "{cp}");
    // A flat jump marked `spatial`, or a 3D one not, is refused, never
    // landed as the other.
    let JumpOp::CpJump(mut jump) = landed.op else {
        unreachable!()
    };
    jump.spatial = true;
    let refused = bridge.apply(square, &Op::CpJump(jump), &Choices::default());
    assert_eq!(
        refused
            .map(|o| o.refused().map(|r| r.code()))
            .ok()
            .flatten(),
        Some("import_stored_unreadable")
    );
}

/// A FOLD file whose only crease short of flat lies along the border, which
/// wins, folds nothing in 3D: it opens flat, as it did before angles were
/// read, and its pick and every replay of the op it stores land that flat
/// state. Whether a text lands in 3D is decided once, by the arranged edges.
#[test]
fn a_crease_short_of_flat_along_the_border_opens_picks_and_replays_flat() {
    let mut bridge = Bridge::new();
    let square = sheet(&mut bridge, json!({ "shape": { "kind": "square" } }));
    // A valley down the middle at 180°, and one at 90° along the bottom.
    let text = json!({
        "file_spec": 1.1,
        "vertices_coords": [[0, 0], [0.5, 0], [1, 0], [1, 1], [0.5, 1], [0, 1]],
        "edges_vertices": [[0, 1], [1, 2], [2, 3], [3, 4], [4, 5], [5, 0], [1, 4], [0, 2]],
        "edges_assignment": ["B", "B", "B", "B", "B", "B", "V", "V"],
        "edges_foldAngle": [0, 0, 0, 0, 0, 0, 180, 90]
    })
    .to_string();
    let mut imports = Imports::new();
    let opened = opened(
        imports.open(
            &bridge,
            CpFile::of(CpFormat::Fold),
            text.as_bytes(),
            Target::After {
                state: square,
                up: None,
                held: None,
            },
            &Limits::default(),
        ),
        "along the border",
    );
    assert!(opened.spatial.is_none(), "opened in 3D");
    assert_eq!(opened.summary.valleys, 1);
    let choice = vec![0; opened.components.len()];
    let landed = match imports.pick(&mut bridge, opened.import, &choice) {
        Ok(Outcome::Ok(landed)) => landed,
        other => panic!("{:?}", other.map(|o| o.refused().map(|r| r.code()))),
    };
    let flat_keys = |bridge: &Bridge, state: u32| {
        let mut keys = oristudio_fold_wasm::canonical::canonical_keys(
            bridge.flat_state(state).unwrap_or_else(|e| panic!("{e}")),
        );
        keys.sort();
        keys
    };
    let want = flat_keys(&bridge, landed.state);
    let op = serde_json::to_value(&landed.op).unwrap_or_default();
    assert!(op.get("spatial").is_none(), "{op}");
    let replayed = land(&mut bridge, square, op, "the replay");
    assert_eq!(flat_keys(&bridge, replayed), want);
}
