//! Precrease and Divide line on 3D parents through the bridge, natively
//! (`implementation-plans/fold-3d-folds.md`, "Bridge, wire, fingerprints",
//! Routing: "Precrease and Divide line need the plane view"; D4, D6), with
//! ops spelled as the document stores them and read as the bridge reads one
//! from JavaScript (`keys::op_from_json`).
//!
//! What holds:
//!
//! - a precrease on a 3D parent, named by its reference face, lands a 3D
//!   state in that face's plane: its new crease at 0°, or its marks, every
//!   open crease as it stood; its step has a summary and no flat picture,
//!   and lands the same state again;
//! - along the raised half's hinge, picked as a crease, it sets the hinge
//!   back as it stood;
//! - on the table beside a raised flap it creases the table;
//! - spelled for flat paper (no `on`), it needs flat paper
//!   (`placed_parent`); along an axiom line it lands as along the free line
//!   its root names, and with no root stored it is `root_missing`; a model
//!   line is the caller's mistake; a pick off the plane is `not_in_plane`;
//!   paper held off the line is the fold's refusal;
//! - through chosen layers (`layers: 'chosen'`), which only flat paper has,
//!   it needs flat paper (`placed_parent`) in every call that reads it, and
//!   so do its layer groups;
//! - a plane's landmarks are its own, with the marks on its paper; a flat
//!   state's are `landmarks`'.

#![cfg(not(target_arch = "wasm32"))]

use oristudio_fold_wasm::bridge::Bridge;
use oristudio_fold_wasm::keys::op_from_json;
use oristudio_fold_wasm::wire::{Applied, BridgeError, Choices, Op, Outcome, Paper, PaperSide};
use serde::Serialize;
use serde_json::{Value, json};

fn op(value: Value) -> Op {
    op_from_json(value.clone()).unwrap_or_else(|e| panic!("op {value}: {e}"))
}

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

fn applied(bridge: &mut Bridge, state: u32, step: Value) -> Applied {
    match bridge.apply(state, &op(step.clone()), &Choices::default()) {
        Ok(Outcome::Ok(applied)) => applied,
        Ok(Outcome::Refused(r)) => panic!("{step} refused: {}", json_of(&r)),
        Err(e) => panic!("{step}: {e}"),
    }
}

fn refused(bridge: &mut Bridge, state: u32, step: Value) -> Value {
    match bridge.apply(state, &op(step.clone()), &Choices::default()) {
        Ok(Outcome::Refused(r)) => json_of(&r),
        Ok(Outcome::Ok(applied)) => panic!("{step} landed: {}", json_of(&applied)),
        Err(e) => panic!("{step}: {e}"),
    }
}

fn keys(bridge: &Bridge, state: u32) -> Vec<String> {
    let mut keys = bridge
        .canonical_keys(state)
        .unwrap_or_else(|e| panic!("{e}"));
    keys.sort_unstable();
    keys
}

/// The square with its right half standing at 90°, a valley read on it:
/// its front faces the base.
fn raised(bridge: &mut Bridge) -> (u32, u32) {
    let sheet = square(bridge);
    let raised = applied(
        bridge,
        sheet,
        json!({
            "kind": "valley",
            "line": { "via": "free", "through": [[0.5, 0.0], [0.5, 1.0]] },
            "moving": [0.75, 0.5],
            "seed": { "scope": "all" },
            "landing": { "kind": "outer" },
            "angle": 90.0,
            "on": [0.75, 0.5]
        }),
    )
    .state;
    (sheet, raised)
}

/// A precrease along the sheet line x = `x`, the side at `moving` moving,
/// read on the face at `on`, with these fields.
fn precrease(x: f64, moving: [f64; 2], on: [f64; 2], extra: Value) -> Value {
    let mut step = json!({
        "kind": "precrease",
        "line": { "via": "free", "through": [[x, 0.0], [x, 1.0]] },
        "moving": moving,
        "seed": { "scope": "all" },
        "direction": "valley",
        "on": on
    });
    if let (Some(step), Some(extra)) = (step.as_object_mut(), extra.as_object()) {
        step.extend(extra.clone());
    }
    step
}

const STANDING: [f64; 2] = [0.75, 0.5];

#[test]
fn a_precrease_on_a_raised_plane_lands_3d_with_its_crease_at_0() {
    let mut bridge = Bridge::new();
    let (_, raised) = raised(&mut bridge);
    let before = json_of(&bridge.summary(raised).unwrap_or_else(|e| panic!("{e}")));
    for direction in ["valley", "mountain"] {
        let step = precrease(0.8, [0.9, 0.5], STANDING, json!({ "direction": direction }));
        let landed = applied(&mut bridge, raised, step.clone());
        let summary = json_of(&landed.summary);
        // Still 3D, the half still standing; one more crease, flat.
        assert_eq!(summary["spatial"], json!(true), "{summary}");
        assert_eq!(summary["open"], before["open"], "{summary}");
        assert_eq!(summary["creases"]["flat"], json!(1), "{summary}");
        assert_eq!(summary["step"], json!(2));
        assert_eq!(summary["faces"], json!(3));
        // Held as a 3D fold: its report, nothing turned, no re-base.
        let spatial = json_of(&landed.spatial);
        assert_eq!(spatial["hinges"], json!([]), "{spatial}");
        assert_eq!(spatial["fold"]["created"].as_array().map(Vec::len), Some(1));
        assert!(landed.report.is_none() && landed.rebase.is_none());
        // Its step: the crease added; no flat picture of a 3D parent.
        let summarised = json_of(
            &bridge
                .step_summary(landed.state)
                .unwrap_or_else(|e| panic!("{e}")),
        );
        assert_eq!(
            summarised["summary"]["diff"]["added"]
                .as_array()
                .map(Vec::len),
            Some(1),
            "{summarised}"
        );
        let pictured = json_of(
            &bridge
                .step_action(landed.state)
                .unwrap_or_else(|e| panic!("{e}")),
        );
        assert_eq!(pictured["action"], Value::Null, "{pictured}");
        // The scene is a 3D one, three faces.
        let scene = json_of(&bridge.scene(landed.state).unwrap_or_else(|e| panic!("{e}")));
        assert_eq!(
            scene["spatial"]["face_ids"].as_array().map(Vec::len),
            Some(3)
        );
        // The same step lands the same state again.
        let again = applied(&mut bridge, raised, step);
        assert_eq!(keys(&bridge, again.state), keys(&bridge, landed.state));
        // fs1: the open crease as it was, and one more crease.
        let open: Vec<String> = keys(&bridge, landed.state)
            .into_iter()
            .filter(|k| k.starts_with("c:") && k.contains('@'))
            .collect();
        let was: Vec<String> = keys(&bridge, raised)
            .into_iter()
            .filter(|k| k.starts_with("c:") && k.contains('@'))
            .collect();
        assert_eq!(open.len(), 1);
        assert_eq!(was.len(), 1);
    }

    // Part of the line: a pinch, as marks.
    let pinch = precrease(
        0.8,
        [0.9, 0.5],
        STANDING,
        json!({ "extent": { "kind": "pinch", "at": { "kind": "point", "at": [0.8, 0.5] }, "length": 0.1 } }),
    );
    let pinched = applied(&mut bridge, raised, pinch);
    let summary = json_of(&pinched.summary);
    assert_eq!(summary["spatial"], json!(true));
    assert_eq!(summary["crease_marks"], json!(1));
    assert_eq!(summary["creases"]["flat"], json!(0));
    let summarised = json_of(
        &bridge
            .step_summary(pinched.state)
            .unwrap_or_else(|e| panic!("{e}")),
    );
    assert_eq!(summarised["summary"]["diff"]["marks_added"], json!(1));
}

/// A precrease along the standing half's hinge, picked as a crease: its
/// fold turns the hinge from 90°, and the precrease sets it back as it
/// stood, so the state is the parent's paper, pose and order again. A valley
/// would turn the half down through the base: refused as its fold is, the
/// other way offered.
#[test]
fn a_precrease_along_a_standing_hinge_leaves_it_standing() {
    let mut bridge = Bridge::new();
    let (_, raised) = raised(&mut bridge);
    let along = |direction: &str| {
        json!({
            "kind": "precrease",
            "line": { "via": "crease", "at": [0.5, 0.5] },
            "moving": [0.75, 0.5],
            "seed": { "scope": "all" },
            "direction": direction,
            "on": STANDING
        })
    };
    let landed = applied(&mut bridge, raised, along("mountain"));
    assert_eq!(keys(&bridge, landed.state), keys(&bridge, raised));
    let summary = json_of(&landed.summary);
    assert_eq!(summary["spatial"], json!(true), "{summary}");
    assert_eq!(summary["step"], json!(2), "{summary}");
    assert_eq!(json_of(&landed.spatial)["hinges"], json!([]));

    let refusal = refused(&mut bridge, raised, along("valley"));
    assert_eq!(
        refusal["refusal"]["code"],
        json!("fold_sweeps_through_paper"),
        "{refusal}"
    );
    assert_eq!(
        refusal["fixes"],
        json!([{ "fix": "opposite_direction" }]),
        "{refusal}"
    );
}

#[test]
fn a_precrease_on_the_table_beside_a_raised_flap_creases_the_table() {
    let mut bridge = Bridge::new();
    let (_, raised) = raised(&mut bridge);
    let landed = applied(
        &mut bridge,
        raised,
        precrease(0.2, [0.1, 0.5], [0.25, 0.5], json!({})),
    );
    let summary = json_of(&landed.summary);
    assert_eq!(summary["spatial"], json!(true));
    assert_eq!(summary["creases"]["flat"], json!(1));
    assert_eq!(summary["open"]["valley"], json!(1));
}

#[test]
fn a_precrease_a_3d_parent_cannot_take_is_refused_by_what_it_needs() {
    let mut bridge = Bridge::new();
    let (_, raised) = raised(&mut bridge);
    let code = |refusal: &Value| refusal["refusal"]["code"].clone();
    // Spelled for flat paper: as seen, which 3D paper has not.
    let mut seen = precrease(0.8, [0.9, 0.5], STANDING, json!({}));
    if let Some(step) = seen.as_object_mut() {
        step.remove("on");
    }
    let refusal = refused(&mut bridge, raised, seen);
    assert_eq!(code(&refusal), json!("placed_parent"));
    assert_eq!(refusal["refusal"]["op"], json!("precrease"));
    // An axiom line: its inputs read in the plane, its root the plane's
    // (`plane_axiom_candidates`). An O1 has one root, so any stored line
    // replays onto it, and it lands the precrease along the same line through
    // the same points; with no root stored, it is `root_missing`, as on flat
    // paper.
    let axiom = json!({
        "kind": "precrease",
        "line": {
            "via": "axiom", "axiom": 1,
            "inputs": [{ "kind": "point", "at": [0.8, 0.1] }, { "kind": "point", "at": [0.8, 0.9] }]
        },
        "moving": [0.9, 0.5],
        "seed": { "scope": "all" },
        "direction": "valley",
        "on": STANDING
    });
    let root = Choices {
        root: Some(
            oristudio_geometry::Line::new([1.0, 0.0], 0.8).unwrap_or_else(|| unreachable!()),
        ),
        ..Choices::default()
    };
    let along_axiom = match bridge.apply(raised, &op(axiom.clone()), &root) {
        Ok(Outcome::Ok(applied)) => applied.state,
        Ok(Outcome::Refused(r)) => panic!("{axiom}: refused {}", json_of(&r)),
        Err(e) => panic!("{axiom}: {e}"),
    };
    let free = applied(
        &mut bridge,
        raised,
        json!({
            "kind": "precrease",
            "line": { "via": "free", "through": [[0.8, 0.1], [0.8, 0.9]] },
            "moving": [0.9, 0.5],
            "seed": { "scope": "all" },
            "direction": "valley",
            "on": STANDING
        }),
    );
    assert_eq!(keys(&bridge, along_axiom), keys(&bridge, free.state));
    let refusal = match bridge.apply(raised, &op(axiom.clone()), &Choices::default()) {
        Ok(Outcome::Refused(r)) => json_of(&r),
        other => panic!("{axiom}: {}", other.is_ok()),
    };
    assert_eq!(code(&refusal), json!("root_missing"));
    // A model line has no plane: the caller's mistake.
    let model = json!({
        "kind": "precrease",
        "line": { "via": "model", "line": { "n": [1.0, 0.0], "d": 0.8 } },
        "moving": [0.9, 0.5],
        "seed": { "scope": "all" },
        "direction": "valley",
        "on": STANDING
    });
    let thrown = bridge.apply(raised, &op(model), &Choices::default()).err();
    assert_eq!(
        thrown.as_ref().map(BridgeError::code),
        Some("invalid_input")
    );
    // No direction: the caller's mistake, as on flat paper.
    let mut directionless = precrease(0.8, [0.9, 0.5], STANDING, json!({}));
    if let Some(step) = directionless.as_object_mut() {
        step.remove("direction");
    }
    let thrown = bridge
        .apply(raised, &op(directionless), &Choices::default())
        .err();
    assert_eq!(
        thrown.as_ref().map(BridgeError::code),
        Some("invalid_input")
    );
    // The moving side named on the base, a line's point on the base, and a
    // pinch on the base: off the standing half's plane.
    for step in [
        precrease(0.8, [0.25, 0.5], STANDING, json!({})),
        json!({
            "kind": "precrease",
            "line": { "via": "free", "through": [[0.25, 0.5], [0.8, 0.5]] },
            "moving": [0.9, 0.7],
            "seed": { "scope": "all" },
            "direction": "valley",
            "on": STANDING
        }),
        precrease(
            0.8,
            [0.9, 0.5],
            STANDING,
            json!({ "extent": { "kind": "pinch", "at": { "kind": "point", "at": [0.25, 0.5] }, "length": 0.1 } }),
        ),
    ] {
        let refusal = refused(&mut bridge, raised, step.clone());
        assert_eq!(code(&refusal), json!("not_in_plane"), "{step}: {refusal}");
    }
    // A line across the standing half, which is joined to the base along
    // the whole of its hinge: the fold is held, and so the precrease.
    let across = json!({
        "kind": "precrease",
        "line": { "via": "free", "through": [[0.6, 0.5], [0.9, 0.5]] },
        "moving": [0.7, 0.7],
        "seed": { "scope": "all" },
        "direction": "valley",
        "on": STANDING
    });
    let refusal = refused(&mut bridge, raised, across);
    assert_eq!(code(&refusal), json!("fold_paper_held"), "{refusal}");
}

/// A precrease through chosen layers (`layers: 'chosen'`, flat paper's
/// `State::precrease_chosen`) has no rule on a 3D parent: every call that
/// reads it refuses it as needing flat paper (`placed_parent`), whole or
/// partial — its landing, its analysis, its picture and its depth choices —
/// and so do the layer groups its Layers section would ask for. It is never
/// read as the carried precrease of the same seed, which still lands.
#[test]
fn a_precrease_through_chosen_layers_needs_flat_paper() {
    let mut bridge = Bridge::new();
    let (_, raised) = raised(&mut bridge);
    let code = |refusal: Result<Option<oristudio_fold_wasm::wire::Refusal>, BridgeError>| {
        refusal
            .unwrap_or_else(|e| panic!("thrown: {e}"))
            .map(|r| r.code().to_string())
    };
    let pinch =
        json!({ "kind": "pinch", "at": { "kind": "point", "at": [0.8, 0.5] }, "length": 0.1 });
    let seed = json!({ "scope": "flaps", "at": [[0.9, 0.5]] });
    for extra in [
        json!({ "seed": seed }),
        json!({ "seed": seed, "extent": pinch }),
    ] {
        let carried = precrease(0.8, [0.9, 0.5], STANDING, extra.clone());
        applied(&mut bridge, raised, carried.clone());
        let mut step = carried;
        if let Some(fields) = step.as_object_mut() {
            fields.insert("layers".to_string(), json!("chosen"));
        }
        let refusal = refused(&mut bridge, raised, step.clone());
        assert_eq!(refusal["refusal"]["code"], json!("placed_parent"), "{step}");
        assert_eq!(refusal["refusal"]["op"], json!("precrease"), "{step}");
        let chosen = op(step.clone());
        let none = Choices::default();
        let analysed = code(bridge.analyse(raised, &chosen, &none).map(Outcome::refused));
        let acted = code(bridge.action(raised, &chosen, &none).map(Outcome::refused));
        let depths = code(
            bridge
                .depth_choices(raised, &chosen, &none, [0.9, 0.5])
                .map(Outcome::refused),
        );
        let groups = code(
            bridge
                .chosen_layer_groups(raised, &chosen, &none)
                .map(Outcome::refused),
        );
        for (call, got) in [
            ("analyse", analysed),
            ("action", acted),
            ("depth_choices", depths),
            ("chosen_layer_groups", groups),
        ] {
            assert_eq!(got.as_deref(), Some("placed_parent"), "{call}: {step}");
        }
    }
}

#[test]
fn a_planes_landmarks_are_its_own_with_the_marks_on_its_paper() {
    let mut bridge = Bridge::new();
    let (sheet, raised) = raised(&mut bridge);
    let marks = [[0.75, 1.0], [0.25, 1.0]];
    let found = json_of(
        &bridge
            .plane_landmarks(raised, STANDING, PaperSide::Front, &marks)
            .unwrap_or_else(|e| panic!("{e}")),
    );
    assert!(found["plane"].is_u64(), "{found}");
    assert_ne!(found["frame"]["up"], json!([0.0, 0.0, 1.0]), "{found}");
    for axis in ["origin", "u", "v", "up"] {
        assert_eq!(found["frame"][axis].as_array().map(Vec::len), Some(3));
    }
    // Three raw edges and the hinge, a bend.
    let segments = found["segments"].as_array().cloned().unwrap_or_default();
    assert_eq!(segments.len(), 4, "{found}");
    let bends = segments
        .iter()
        .filter(|s| s["kind"] == json!("bend"))
        .count();
    assert_eq!(bends, 1);
    // The mark on the standing half is there; the one on the base is not.
    let marked: Vec<Value> = found["points"]
        .as_array()
        .cloned()
        .unwrap_or_default()
        .into_iter()
        .flat_map(|p| p["sources"].as_array().cloned().unwrap_or_default())
        .filter(|s| s["kind"] == json!("mark"))
        .collect();
    assert_eq!(marked.len(), 1, "{found}");
    assert_eq!(marked[0]["mark"], json!(0));
    // Seen from its back, the same features.
    let back = json_of(
        &bridge
            .plane_landmarks(raised, STANDING, PaperSide::Back, &marks)
            .unwrap_or_else(|e| panic!("{e}")),
    );
    assert_eq!(back["segments"].as_array().map(Vec::len), Some(4));
    // A flat state's landmarks are `landmarks`'; a point in no face names
    // no plane; both the caller's mistake.
    let code = |state: u32, on: [f64; 2]| {
        bridge
            .plane_landmarks(state, on, PaperSide::Front, &[])
            .err()
            .map(|e| e.code())
    };
    assert_eq!(code(sheet, [0.5, 0.5]), Some("invalid_input"));
    assert_eq!(code(raised, [1.5, 0.5]), Some("invalid_input"));
    assert_eq!(code(raised, [f64::NAN, 0.5]), Some("invalid_input"));
    // Today's call still has no answer for a 3D state.
    assert_eq!(
        bridge.landmarks(raised, &[]).err().map(|e| e.code()),
        Some("placed_parent")
    );
}
