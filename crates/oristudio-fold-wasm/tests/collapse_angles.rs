//! A Collapse with fold angles through the bridge, natively
//! (`implementation-plans/fold-collapse-fold-angles.md`): a crease of a held
//! state's own pattern, or a new one, set short of flat, opened as an import
//! is (`Imports::open_collapse`), its one order as the op a step stores
//! (`Imports::collapse_op`), and that op landed as every replay lands it
//! (`Bridge::apply`).
//!
//! The paper is a square folded in half like a book, its right half over
//! its left along x = ½.
//!
//! What holds:
//!
//! - the book's fold opened to 90° opens in 3D, ‹ 1 of 1 › with no
//!   component to choose in, holding still the half its root is on; its op
//!   stores the angle on its entry and the 3D order; it lands a 3D state,
//!   and lands it again the same; a pick lands that op and that state; the
//!   Layer order dialog does not open on it, and no choice picks in it;
//! - a crease through both layers at 90° lands in 3D, stacked as the same
//!   Collapse is folded flat (`spatial.order: "carried"`), in two pieces;
//! - the top layer alone at 90° is refused by Edit's 3D gate, with Edit's 3D
//!   finding at its vertex and no sentence;
//! - a stored 3D Collapse replays with no search: an order that does not
//!   decide its stacks is refused, never searched for; and it needs flat
//!   paper, as every Collapse does;
//! - a Collapse with no angle keeps its bytes: an op stored before angles
//!   reads and writes back byte for byte, and a fresh one writes no angle;
//! - an angle a Collapse does not take does not read.

#![cfg(not(target_arch = "wasm32"))]

use oristudio_fold::CollapseNamed;
use oristudio_fold::reversal::StateRef;
use oristudio_fold_wasm::bridge::Bridge;
use oristudio_fold_wasm::canonical::{canonical_keys, spatial_canonical_keys};
use oristudio_fold_wasm::io::{Collapse, Imports, JumpOp, Limits, Opened};
use oristudio_fold_wasm::keys::op_from_json;
use oristudio_fold_wasm::wire::{Choices, Op, Outcome, Paper};
use serde_json::{Value, json};

const C: [f64; 2] = [0.5, 0.5];

/// A stored op, read as the document's reader reads one.
fn op(value: Value) -> Op {
    op_from_json(value.clone()).unwrap_or_else(|e| panic!("op {value}: {e}"))
}

fn apply(bridge: &mut Bridge, state: u32, step: &Op) -> Outcome<u32> {
    match bridge.apply(state, step, &Choices::default()) {
        Ok(Outcome::Ok(applied)) => Outcome::Ok(applied.state),
        Ok(Outcome::Refused(r)) => Outcome::Refused(r),
        Err(e) => panic!("{e}"),
    }
}

fn landed(bridge: &mut Bridge, state: u32, step: &Op) -> u32 {
    match apply(bridge, state, step) {
        Outcome::Ok(state) => state,
        Outcome::Refused(r) => panic!("refused: {:?}", r.refusal),
    }
}

/// The code `step` is refused with after `state`.
fn refused(bridge: &mut Bridge, state: u32, step: &Op) -> &'static str {
    match apply(bridge, state, step) {
        Outcome::Refused(r) => r.code(),
        Outcome::Ok(landed) => panic!("landed {landed}"),
    }
}

fn square(bridge: &mut Bridge) -> u32 {
    let paper: Paper =
        serde_json::from_value(json!({ "shape": { "kind": "square" }, "startSide": "front" }))
            .unwrap_or_else(|e| panic!("{e}"));
    match bridge.sheet(&paper) {
        Outcome::Ok(made) => made.state,
        Outcome::Refused(r) => panic!("{:?}", r.refusal),
    }
}

/// The square folded in half, its right half over its left along x = ½.
fn book(bridge: &mut Bridge) -> u32 {
    let sheet = square(bridge);
    let fold = op(json!({
        "kind": "valley",
        "line": { "via": "free", "through": [[0.5, 0.0], [0.5, 1.0]] },
        "moving": [0.9, 0.5],
        "seed": { "scope": "all" }
    }));
    landed(bridge, sheet, &fold)
}

/// A Collapse as the bridge's request spells it.
fn named(value: Value) -> CollapseNamed {
    serde_json::from_value(value.clone()).unwrap_or_else(|e| panic!("named {value}: {e}"))
}

/// The book's fold opened to 90°, its letter kept.
fn opened_book() -> CollapseNamed {
    named(json!({
        "creases": [{ "a": [0.5, 0.0], "b": [0.5, 1.0], "to": "valley", "angle": 90 }],
        "newCreases": [],
        "newMarks": []
    }))
}

/// A crease across the book at y = ½, at 90°: through both layers, a valley
/// on the left half, which faces up, and a mountain on the right, which
/// shows its back; or through the top layer alone.
fn across(both: bool) -> CollapseNamed {
    let right = json!({ "a": C, "b": [1.0, 0.5], "to": "mountain", "angle": 90 });
    let left = json!({ "a": [0.0, 0.5], "b": C, "to": "valley", "angle": 90 });
    let new_creases = if both { vec![left, right] } else { vec![right] };
    named(json!({ "creases": [], "newCreases": new_creases, "newMarks": [] }))
}

fn open(imports: &mut Imports, bridge: &Bridge, state: u32, named: &CollapseNamed) -> Opened {
    match imports.open_collapse(bridge, state, named, &Limits::default(), None, false) {
        Ok(Outcome::Ok(opened)) => opened,
        Ok(Outcome::Refused(r)) => panic!("refused: {:?}", r.refusal),
        Err(e) => panic!("{e}"),
    }
}

/// The op the one order of a held Collapse lands.
fn the_op(imports: &Imports, import: u32) -> Collapse {
    match imports.collapse_op(import, &[]) {
        Ok(Outcome::Ok(collapse)) => collapse,
        Ok(Outcome::Refused(r)) => panic!("refused: {:?}", r.refusal),
        Err(e) => panic!("{e}"),
    }
}

/// The op as the document stores it.
fn written(collapse: &Collapse) -> Value {
    serde_json::to_value(JumpOp::Collapse(collapse.clone())).unwrap_or_default()
}

/// The keys of the 3D state held at `state`; a flat one is a failure.
fn spatial_keys(bridge: &Bridge, state: u32) -> Vec<String> {
    match bridge.state(state).unwrap_or_else(|e| panic!("{e}")) {
        StateRef::Spatial(spatial) => {
            let mut keys = spatial_canonical_keys(spatial);
            keys.sort();
            keys
        }
        StateRef::Flat(_) => panic!("state {state} is flat"),
    }
}

#[test]
fn the_books_fold_opened_to_ninety_degrees_opens_lands_and_replays_in_3d() {
    let mut bridge = Bridge::new();
    let parent = book(&mut bridge);
    let mut imports = Imports::new();
    let opened = open(&mut imports, &bridge, parent, &opened_book());
    let answer = serde_json::to_value(&opened).unwrap_or_default();
    // One order, nothing to choose in, and where it came from: the same
    // Collapse folded flat offers its order first, and the gate takes it.
    // Nothing of it stacks once the halves stand apart, so the step stores
    // no pair (below).
    assert_eq!(answer["count"], json!({ "orders": 1, "exact": true }));
    assert_eq!(answer["components"], json!([]));
    assert_eq!(answer["nodes"], 0);
    assert_eq!(
        answer["spatial"],
        json!({ "order": "carried", "others": false })
    );
    // With no pin, the most paper: the halves weigh the same, and the root's
    // half holds still.
    let held = opened
        .held
        .unwrap_or_else(|| panic!("a Collapse says what it holds"));
    assert_eq!(held.at, [0.25, 0.5]);
    assert_eq!(held.pieces.len(), 2);
    assert_eq!(held.piece, held.root);

    let collapse = the_op(&imports, opened.import);
    let stored = written(&collapse);
    assert_eq!(
        stored["creases"],
        json!([{ "a": [0.5, 0.0], "b": [0.5, 1.0], "to": "valley", "angle": 90.0 }])
    );
    assert_eq!(stored["heldAt"], json!([0.25, 0.5]));
    assert_eq!(stored["orderJson"], r#"{"faces":[],"orders":[]}"#);
    // It lands a 3D state, and the same again.
    let first = landed(&mut bridge, parent, &op(stored.clone()));
    let second = landed(&mut bridge, parent, &op(stored));
    assert_eq!(spatial_keys(&bridge, first), spatial_keys(&bridge, second));
    // A pick of the held Collapse lands that op and that state.
    match imports.pick(&mut bridge, opened.import, &[]) {
        Ok(Outcome::Ok(picked)) => {
            assert_eq!(picked.op, JumpOp::Collapse(collapse));
            assert_eq!(
                spatial_keys(&bridge, picked.state),
                spatial_keys(&bridge, first)
            );
        }
        Ok(Outcome::Refused(r)) => panic!("refused: {:?}", r.refusal),
        Err(e) => panic!("{e}"),
    }
    // It has one order: a choice is the caller's mistake, and so is the
    // Layer order dialog.
    assert!(imports.collapse_op(opened.import, &[0]).is_err());
    assert!(imports.pick(&mut bridge, opened.import, &[0]).is_err());
    assert!(imports.layer_opening(opened.import, &[]).is_err());
    assert!(imports.release(opened.import));
}

#[test]
fn a_crease_through_both_layers_at_ninety_degrees_lands_in_3d_stacked_as_it_folds_flat() {
    let mut bridge = Bridge::new();
    let parent = book(&mut bridge);
    let mut imports = Imports::new();
    let opened = open(&mut imports, &bridge, parent, &across(true));
    // The two layers stay stacked either side of the new crease: the order
    // is the one the same Collapse has folded flat.
    let answer = serde_json::to_value(&opened).unwrap_or_default();
    assert_eq!(
        answer["spatial"],
        json!({ "order": "carried", "others": false })
    );
    let held = opened
        .held
        .unwrap_or_else(|| panic!("a Collapse says what it holds"));
    assert_eq!(held.pieces.len(), 2, "{held:?}");
    let collapse = the_op(&imports, opened.import);
    let stored = written(&collapse);
    assert_eq!(stored["newCreases"][0]["angle"], 90.0);
    assert_eq!(stored["newCreases"][1]["angle"], 90.0);
    // The order of each stack: two pairs of faces, by witnesses.
    let order: Value =
        serde_json::from_str(stored["orderJson"].as_str().unwrap_or_default()).unwrap_or_default();
    assert_eq!(order["orders"].as_array().map(Vec::len), Some(2), "{order}");
    let first = landed(&mut bridge, parent, &op(stored.clone()));
    let second = landed(&mut bridge, parent, &op(stored));
    assert_eq!(spatial_keys(&bridge, first), spatial_keys(&bridge, second));
}

#[test]
fn the_top_layer_alone_at_ninety_degrees_is_refused_with_edits_3d_finding_at_its_vertex() {
    let mut bridge = Bridge::new();
    let parent = book(&mut bridge);
    let mut imports = Imports::new();
    let body = match imports.open_collapse(
        &bridge,
        parent,
        &across(false),
        &Limits::default(),
        None,
        false,
    ) {
        Ok(Outcome::Refused(r)) => serde_json::to_value(&r).unwrap_or_default()["refusal"].clone(),
        other => panic!("{other:?}"),
    };
    assert!(imports.is_empty());
    assert_eq!(body["code"], "import_not_foldable_3d", "{body}");
    assert_eq!(body["reason"], "vertex_closure", "{body}");
    let at_c = |p: &Value| p == &json!(C);
    assert!(
        body["points"]
            .as_array()
            .is_some_and(|points| points.iter().any(at_c)),
        "{body}"
    );
    // Edit's own 3D finding there, as the wire writes it: no sentence.
    assert_eq!(
        body["findings"],
        json!([{
            "id": "SpatialClosure-2",
            "kind": "SpatialClosure",
            "severity": "error",
            "point": { "x": 0.5, "y": 0.5 },
            "rule": "Rigid"
        }]),
        "{body}"
    );
}

#[test]
fn a_stored_3d_collapse_replays_with_no_search_and_needs_flat_paper() {
    let mut bridge = Bridge::new();
    let parent = book(&mut bridge);
    let mut imports = Imports::new();
    let opened = open(&mut imports, &bridge, parent, &across(true));
    let mut stored = written(&the_op(&imports, opened.import));
    let landed_3d = landed(&mut bridge, parent, &op(stored.clone()));
    // An order that decides neither stack is refused, never searched for.
    stored["orderJson"] = json!(r#"{"faces":[],"orders":[]}"#);
    assert_eq!(
        refused(&mut bridge, parent, &op(stored.clone())),
        "import_order_broken"
    );
    // A Collapse changes flat paper's own creases: after a 3D state it is
    // refused, and does not open.
    assert_eq!(
        refused(&mut bridge, landed_3d, &op(stored)),
        "placed_parent"
    );
    match imports.open_collapse(
        &bridge,
        landed_3d,
        &opened_book(),
        &Limits::default(),
        None,
        false,
    ) {
        Ok(Outcome::Refused(r)) => assert_eq!(r.code(), "placed_parent"),
        other => panic!("{other:?}"),
    }
}

#[test]
fn a_collapse_with_no_angle_keeps_its_bytes() {
    let mut bridge = Bridge::new();
    let parent = book(&mut bridge);
    // The book opened flat, as a step stored it before angles.
    let text = r#"{"kind":"collapse","creases":[{"a":[0.5,0.0],"b":[0.5,1.0],"to":"open"}],"heldAt":[0.25,0.5],"orderJson":"{\"faces\":[],\"orders\":[]}"}"#;
    let stored = match op(serde_json::from_str(text).unwrap_or_default()) {
        Op::Collapse(collapse) => collapse,
        other => panic!("{other:?}"),
    };
    let rewritten = serde_json::to_string(&JumpOp::Collapse(stored.clone())).unwrap_or_default();
    assert_eq!(rewritten, text);
    // It lands flat, and so does the same Collapse opened now, whose op is
    // spelled the same, byte for byte.
    let replayed = landed(&mut bridge, parent, &Op::Collapse(stored.clone()));
    let mut imports = Imports::new();
    let opened = open(&mut imports, &bridge, parent, &stored.named());
    assert_eq!(opened.spatial, None);
    let fresh = the_op(&imports, opened.import);
    assert_eq!(
        serde_json::to_string(&JumpOp::Collapse(fresh.clone())).unwrap_or_default(),
        text
    );
    let landed_fresh = landed(&mut bridge, parent, &Op::Collapse(fresh));
    let flat_keys = |state: u32| {
        let mut keys = canonical_keys(bridge.flat_state(state).unwrap_or_else(|e| panic!("{e}")));
        keys.sort();
        keys
    };
    assert_eq!(flat_keys(replayed), flat_keys(landed_fresh));
}

#[test]
fn an_angle_a_collapse_does_not_take_does_not_read() {
    let stored = |entry: Value| {
        json!({
            "kind": "collapse",
            "creases": [entry],
            "orderJson": r#"{"faces":[],"orders":[]}"#
        })
    };
    let entry = |to: &str, angle: Value| json!({ "a": [0.5, 0.0], "b": [0.5, 1.0], "to": to, "angle": angle });
    // Short of flat on a fold: it reads.
    assert!(op_from_json(stored(entry("valley", json!(90)))).is_ok());
    for bad in [
        entry("open", json!(90)),
        entry("valley", json!(0)),
        entry("valley", json!(-10)),
        entry("mountain", json!(180)),
        entry("mountain", json!(200)),
        entry("valley", json!("90")),
    ] {
        assert!(op_from_json(stored(bad.clone())).is_err(), "{bad}");
    }
    let new_crease = json!({
        "kind": "collapse",
        "creases": [],
        "newCreases": [{ "a": [0.0, 0.5], "b": [1.0, 0.5], "to": "valley", "angle": 180 }],
        "orderJson": r#"{"faces":[],"orders":[]}"#
    });
    assert!(op_from_json(new_crease).is_err());
}
