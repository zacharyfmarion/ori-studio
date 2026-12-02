//! A state's poses through the bridge, natively
//! (`implementation-plans/fold-3d-repeat.md`, §1 "The data"): what Repeat
//! reads to compare states, asked of a held handle as the wasm call asks it,
//! and spelled as the wire spells it (the TypeScript side is
//! `FoldStatePoses` in `apps/web/src/fold/engine/foldEngineSpatialWire.ts`).
//!
//! What holds:
//!
//! - a flat state crosses with every field: one plane, the table; each
//!   face's pose its isometry embedded, `{ r, t }`; its sides packed as
//!   `lo, hi, side` triples of face ids; every crease with its angle in
//!   1e-7° units, `null` on the border;
//! - a 3D state crosses with its planes, the table exactly the model frame's,
//!   its root's pose as stored, and its open crease at its angle;
//! - only a handle the engine does not hold fails, as `unknown_state`.
//!
//! The values themselves are the engine's to prove
//! (`oristudio-fold/src/spatial/poses.rs`).

#![cfg(not(target_arch = "wasm32"))]

use oristudio_fold_wasm::bridge::Bridge;
use oristudio_fold_wasm::keys::op_from_json;
use oristudio_fold_wasm::wire::{Choices, Outcome, Paper};
use serde::Serialize;
use serde_json::{Value, json};

fn json_of(value: &impl Serialize) -> Value {
    serde_json::to_value(value).unwrap_or_else(|e| panic!("{e}"))
}

fn square(bridge: &mut Bridge) -> u32 {
    let paper: Paper = serde_json::from_value(json!({ "shape": { "kind": "square" } }))
        .unwrap_or_else(|e| panic!("{e}"));
    match bridge.sheet(&paper) {
        Outcome::Ok(made) => made.state,
        Outcome::Refused(r) => panic!("{:?}", r.refusal),
    }
}

fn land(bridge: &mut Bridge, state: u32, step: Value) -> u32 {
    let op = op_from_json(step.clone()).unwrap_or_else(|e| panic!("op {step}: {e}"));
    match bridge.apply(state, &op, &Choices::default()) {
        Ok(Outcome::Ok(applied)) => applied.state,
        Ok(Outcome::Refused(r)) => panic!("{step} refused: {}", json_of(&r)),
        Err(e) => panic!("{step}: {e}"),
    }
}

/// The book fold of the square, x = 0.5, the right half moving, as the
/// document stores it, with these 3D fields.
fn book(extra: Value) -> Value {
    let mut step = json!({
        "kind": "valley",
        "line": { "via": "free", "through": [[0.5, 0.0], [0.5, 1.0]] },
        "moving": [0.75, 0.5],
        "seed": { "scope": "all" },
        "landing": { "kind": "outer" }
    });
    if let (Some(step), Some(extra)) = (step.as_object_mut(), extra.as_object()) {
        step.extend(extra.clone());
    }
    step
}

fn poses(bridge: &Bridge, state: u32) -> Value {
    json_of(&bridge.poses(state).unwrap_or_else(|e| panic!("{e}")))
}

fn keys(value: &Value) -> Vec<&str> {
    let mut keys: Vec<&str> = value
        .as_object()
        .unwrap_or_else(|| panic!("{value} is no object"))
        .keys()
        .map(String::as_str)
        .collect();
    keys.sort_unstable();
    keys
}

fn array(value: &Value) -> &Vec<Value> {
    value
        .as_array()
        .unwrap_or_else(|| panic!("{value} is no array"))
}

/// The crease whose sheet segment runs from `a` to `b`, either way.
fn crease(read: &Value, a: [f64; 2], b: [f64; 2]) -> &Value {
    let at = |p: [f64; 2]| json!({ "x": p[0], "y": p[1] });
    array(&read["creases"])
        .iter()
        .find(|c| {
            (c["from"] == at(a) && c["to"] == at(b)) || (c["from"] == at(b) && c["to"] == at(a))
        })
        .unwrap_or_else(|| panic!("no crease from {a:?} to {b:?}"))
}

/// The table's frame: the model frame's own x, y and +z.
fn table() -> Value {
    json!({
        "origin": [0.0, 0.0, 0.0],
        "u": [1.0, 0.0, 0.0],
        "v": [0.0, 1.0, 0.0],
        "up": [0.0, 0.0, 1.0]
    })
}

fn number(value: &Value) -> f64 {
    value
        .as_f64()
        .unwrap_or_else(|| panic!("{value} is no number"))
}

#[test]
fn a_flat_states_poses_cross_with_every_field() {
    let mut bridge = Bridge::new();
    let sheet = square(&mut bridge);
    let state = land(&mut bridge, sheet, book(json!({})));
    let read = poses(&bridge, state);
    assert_eq!(
        keys(&read),
        [
            "creases",
            "faces",
            "marks",
            "outline",
            "planes",
            "root",
            "sheet_points",
            "sides",
            "step",
            "view",
            "view_transform"
        ]
    );
    assert_eq!(read["step"], json!(1));
    assert_eq!(read["planes"], json!([table()]));
    assert_eq!(read["view"], json!({ "flipped": false, "rotation": 0.0 }));
    assert_eq!(
        read["view_transform"],
        json!([1.0, 0.0, 0.0, 0.0, 1.0, 0.0])
    );
    assert_eq!(read["marks"], json!([]));
    assert_eq!(array(&read["outline"]).len(), 4);

    let faces = array(&read["faces"]);
    assert_eq!(faces.len(), 2);
    for face in faces {
        assert_eq!(keys(face), ["id", "in_plane", "plane", "pose", "ring"]);
        assert_eq!(keys(&face["pose"]), ["r", "t"]);
        assert_eq!(face["plane"], json!(0));
        // The pose is the isometry embedded: its z row and column the face's
        // facing (+1 front up), its z offset 0.
        let [a, b, c, d, e, f] = [0, 1, 2, 3, 4, 5].map(|k| number(&face["in_plane"][k]));
        let z = if a * e - b * d > 0.0 { 1.0 } else { -1.0 };
        assert_eq!(
            face["pose"],
            json!({ "r": [[a, b, 0.0], [d, e, 0.0], [0.0, 0.0, z]], "t": [c, f, 0.0] })
        );
    }
    let root = &read["root"];
    assert!(faces.iter().any(|face| &face["id"] == root), "{root}");

    // The two halves overlap: one pair, `lo` the smaller id.
    let sides = array(&read["sides"]);
    assert_eq!(sides.len(), 3);
    assert!(sides[0].as_u64() < sides[1].as_u64());
    assert!(sides[2] == json!(0) || sides[2] == json!(1));

    let fold = crease(&read, [0.5, 0.0], [0.5, 1.0]);
    assert_eq!(
        keys(fold),
        [
            "from", "id", "kind", "letter", "made_at", "to", "units", "vertices"
        ]
    );
    assert_eq!(
        (
            &fold["kind"],
            &fold["letter"],
            &fold["units"],
            &fold["made_at"]
        ),
        (
            &json!("fold"),
            &json!("valley"),
            &json!(1_800_000_000),
            &json!(1)
        )
    );
    let border = crease(&read, [0.0, 0.0], [0.5, 0.0]);
    assert_eq!(
        (&border["kind"], &border["letter"], &border["units"]),
        (&json!("border"), &Value::Null, &Value::Null)
    );
    // A crease's ends name sheet points.
    let ends = array(&fold["vertices"]);
    for (end, at) in ends.iter().zip([&fold["from"], &fold["to"]]) {
        let k = end.as_u64().unwrap_or_else(|| unreachable!()) as usize;
        assert_eq!(&read["sheet_points"][k], at);
    }
}

#[test]
fn a_3d_states_poses_cross_with_its_planes_and_open_angle() {
    let mut bridge = Bridge::new();
    let sheet = square(&mut bridge);
    let raised = land(
        &mut bridge,
        sheet,
        book(json!({ "angle": 90.0, "on": [0.75, 0.5] })),
    );
    let read = poses(&bridge, raised);
    let planes = array(&read["planes"]);
    assert_eq!(planes.len(), 2);
    assert!(planes.contains(&table()), "{planes:?}");
    // The left half stayed on the table, at its stored pose: the identity.
    let root = array(&read["faces"])
        .iter()
        .find(|face| face["id"] == read["root"])
        .unwrap_or_else(|| panic!("the root is no face"));
    let plane = root["plane"]
        .as_u64()
        .unwrap_or_else(|| panic!("{root} has no plane"));
    assert_eq!(planes[plane as usize], table());
    assert_eq!(
        root["pose"],
        json!({
            "r": [[1.0, 0.0, 0.0], [0.0, 1.0, 0.0], [0.0, 0.0, 1.0]],
            "t": [0.0, 0.0, 0.0]
        })
    );
    // The halves lie in two planes: no pair to order.
    assert_eq!(read["sides"], json!([]));
    assert_eq!(
        crease(&read, [0.5, 0.0], [0.5, 1.0])["units"],
        json!(900_000_000)
    );
}

#[test]
fn only_a_handle_not_held_fails() {
    let mut bridge = Bridge::new();
    let sheet = square(&mut bridge);
    assert!(bridge.poses(sheet).is_ok());
    assert!(bridge.release(sheet));
    let error = bridge
        .poses(sheet)
        .err()
        .unwrap_or_else(|| panic!("a released state answered"));
    assert_eq!(error.code(), "unknown_state");
}
