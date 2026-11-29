//! 3D folds and 3D states through the bridge, natively
//! (`implementation-plans/fold-3d-folds.md`, "Bridge, wire, fingerprints"),
//! with ops spelled as the document stores them and read as the bridge reads
//! one from JavaScript (`keys::op_from_json`: its keys checked first).
//!
//! What holds:
//!
//! - a flat parent with no angle, or a turn of 180°, or a reference face,
//!   lands today's state; short of 180° it lands a 3D state, whose summary
//!   says so and whose step has a summary and a picture on its flat parent;
//! - folding the standing flap on to flat lands what folding flat at once
//!   does, `fs1` and all; turning it back to 0° lands the precrease;
//! - Turn over and Rotate turn a 3D state's home camera;
//! - what needs flat paper refuses a 3D parent as `placed_parent`, a refusal
//!   or, for a plain-value query, thrown;
//! - a 3D state's scene carries its `spatial` block and no flat picture; a
//!   flat state's scene and summary have no 3D field at all;
//! - a 3D state's `fs1` spells its open crease and its 3×3 view;
//! - Unfold to step lands to and from 3D steps;
//! - Import CP lands after a 3D state, and needs `up` when the paper that
//!   stayed stands off the table;
//! - an op key this build does not read is refused, and a malformed angle is
//!   the caller's mistake while an angle of 0 on a line is a refusal.

#![cfg(not(target_arch = "wasm32"))]

use oristudio_fold_wasm::bridge::Bridge;
use oristudio_fold_wasm::keys::op_from_json;
use oristudio_fold_wasm::wire::{Applied, BridgeError, Choices, Op, Outcome, Paper};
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

fn land(bridge: &mut Bridge, state: u32, step: Value) -> u32 {
    applied(bridge, state, step).state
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

fn summary(bridge: &Bridge, state: u32) -> Value {
    json_of(&bridge.summary(state).unwrap_or_else(|e| panic!("{e}")))
}

/// The book fold of the square, x = 0.5, the right half moving, as the
/// document stores it, with these 3D fields.
fn book(kind: &str, extra: Value) -> Value {
    let mut step = json!({
        "kind": kind,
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

/// The fold that stands on the book fold's crease, the flap at `on` set to
/// `angle` (the angle that crease ends at).
fn stands(kind: &str, on: [f64; 2], angle: f64) -> Value {
    json!({
        "kind": kind,
        "line": { "via": "crease", "at": [0.5, 0.5] },
        "seed": { "scope": "all" },
        "landing": { "kind": "outer" },
        "angle": angle,
        "on": on
    })
}

/// The square with its right half standing at 90°, a valley.
fn raised(bridge: &mut Bridge) -> (u32, u32) {
    let sheet = square(bridge);
    let raised = land(
        bridge,
        sheet,
        book("valley", json!({ "angle": 90.0, "on": [0.75, 0.5] })),
    );
    (sheet, raised)
}

#[test]
fn a_flat_parent_folds_flat_as_today_with_no_angle_with_180_and_with_a_reference_face() {
    let mut bridge = Bridge::new();
    let sheet = square(&mut bridge);
    let today = applied(&mut bridge, sheet, book("valley", json!({})));
    for extra in [
        json!({ "angle": 180.0 }),
        json!({ "on": [0.75, 0.5] }),
        json!({ "angle": 180.0, "on": [0.25, 0.5] }),
    ] {
        let same = applied(&mut bridge, sheet, book("valley", extra.clone()));
        assert_eq!(
            bridge
                .flat_state(same.state)
                .ok()
                .map(|s| s.parts().clone()),
            bridge
                .flat_state(today.state)
                .ok()
                .map(|s| s.parts().clone()),
            "{extra}"
        );
        let (mut a, mut b) = (json_of(&same), json_of(&today));
        a["state"] = json!(0);
        b["state"] = json!(0);
        assert_eq!(a, b, "{extra}: the same step, byte for byte");
    }
    // A flat result's summary and scene carry no 3D field.
    let flat = summary(&bridge, today.state);
    assert!(
        flat.get("spatial").is_none() && flat.get("open").is_none(),
        "{flat}"
    );
    let scene = json_of(&bridge.scene(today.state).unwrap_or_else(|e| panic!("{e}")));
    assert!(scene.get("spatial").is_none());
    assert!(json_of(&today).get("spatial").is_none() && json_of(&today).get("rebase").is_none());
}

/// Read on the reference face's front (D4): a valley named on a face that
/// shows its back is the mountain the viewer sees.
#[test]
fn a_letter_is_read_on_its_reference_faces_front() {
    let mut bridge = Bridge::new();
    let sheet = square(&mut bridge);
    let folded = land(&mut bridge, sheet, book("valley", json!({})));
    // The right half now lies on the left showing its back: x = 0.25 folds
    // through both layers, the left edge moving.
    let quarter = |kind: &str, extra: Value| {
        let mut step = json!({
            "kind": kind,
            "line": { "via": "free", "through": [[0.25, 0.0], [0.25, 1.0]] },
            "moving": [0.1, 0.5],
            "seed": { "scope": "all" },
            "landing": { "kind": "outer" }
        });
        if let (Some(step), Some(extra)) = (step.as_object_mut(), extra.as_object()) {
            step.extend(extra.clone());
        }
        step
    };
    let seen_mountain = land(&mut bridge, folded, quarter("mountain", json!({})));
    // The face at (0.9, 0.5) is the right half, lying back up over the left.
    let on_back = land(
        &mut bridge,
        folded,
        quarter("valley", json!({ "on": [0.9, 0.5] })),
    );
    assert_eq!(keys(&bridge, on_back), keys(&bridge, seen_mountain));
    // On a face showing its front, the letter is the one seen.
    let seen_valley = land(&mut bridge, folded, quarter("valley", json!({})));
    let on_front = land(
        &mut bridge,
        folded,
        quarter("valley", json!({ "on": [0.1, 0.5] })),
    );
    assert_eq!(keys(&bridge, on_front), keys(&bridge, seen_valley));
}

#[test]
fn short_of_180_a_flat_parent_folds_in_3d_and_back_to_flat() {
    let mut bridge = Bridge::new();
    let sheet = square(&mut bridge);
    let step = applied(
        &mut bridge,
        sheet,
        book("valley", json!({ "angle": 90.0, "on": [0.75, 0.5] })),
    );
    let raised = step.state;
    let wire = json_of(&step);
    assert_eq!(wire["report"], Value::Null, "a 3D fold has no flat report");
    assert_eq!(wire["spatial"]["plane"], json!(0));
    assert_eq!(
        wire["spatial"]["hinges"][0]["to"],
        json!(900_000_000),
        "{}",
        wire["spatial"]
    );
    assert!(wire.get("rebase").is_none());
    let at_a_glance = summary(&bridge, raised);
    assert_eq!(at_a_glance["spatial"], json!(true), "{at_a_glance}");
    assert_eq!(
        at_a_glance["open"],
        json!({ "mountain": 0, "valley": 1, "planes": 2 })
    );
    assert_eq!(at_a_glance["creases"]["valley"], json!(1));
    assert_eq!(at_a_glance["step"], json!(1));

    // Its step: a summary with "Layers", and a picture on the flat parent.
    let summarised = bridge
        .step_summary(raised)
        .unwrap_or_else(|e| panic!("{e}"));
    let summarised = json_of(&summarised);
    assert_eq!(summarised["status"], json!("ok"));
    assert_eq!(summarised["summary"]["layers"], json!(1), "{summarised}");
    assert_eq!(summarised["summary"]["counts"]["valley"], json!(1));
    let pictured = json_of(&bridge.step_action(raised).unwrap_or_else(|e| panic!("{e}")));
    assert_eq!(pictured["action"]["kind"], json!("fold"), "{pictured}");

    // Folded on to flat by the fold that stands, it is what folding flat at
    // once is (Phase 0's round trip); turned back to 0°, it is the
    // precrease's.
    let flat_now = land(&mut bridge, sheet, book("valley", json!({})));
    let finished = land(&mut bridge, raised, stands("valley", [0.75, 0.5], 180.0));
    assert_eq!(keys(&bridge, finished), keys(&bridge, flat_now));
    assert!(summary(&bridge, finished).get("spatial").is_none());
    let precreased = land(
        &mut bridge,
        sheet,
        json!({
            "kind": "precrease",
            "line": { "via": "free", "through": [[0.5, 0.0], [0.5, 1.0]] },
            "direction": "valley",
            "moving": [0.75, 0.5],
            "seed": { "scope": "all" }
        }),
    );
    let opened = land(&mut bridge, raised, stands("valley", [0.75, 0.5], 0.0));
    assert_eq!(keys(&bridge, opened), keys(&bridge, precreased));
    // A free line along the crease turns the flap on by its own turn.
    let on = land(
        &mut bridge,
        raised,
        book("valley", json!({ "angle": 90.0, "on": [0.75, 0.5] })),
    );
    assert_eq!(keys(&bridge, on), keys(&bridge, flat_now));
}

#[test]
fn a_3d_states_fs1_spells_its_open_crease_and_its_view_in_3d() {
    let mut bridge = Bridge::new();
    let (sheet, raised) = raised(&mut bridge);
    let keys = keys(&bridge, raised);
    let open: Vec<&String> = keys.iter().filter(|k| k.contains('@')).collect();
    assert_eq!(open.len(), 1, "{keys:?}");
    assert!(open[0].starts_with("c:") && open[0].ends_with(":V@900000000"));
    let view: Vec<&String> = keys.iter().filter(|k| k.starts_with("v:")).collect();
    assert_eq!(view.len(), 1);
    assert_eq!(view[0].split(',').count(), 9, "{}", view[0]);
    // Two raises by different angles are two states.
    let other = land(
        &mut bridge,
        sheet,
        book("valley", json!({ "angle": 45.0, "on": [0.75, 0.5] })),
    );
    assert_ne!(keys, self::keys(&bridge, other));
}

#[test]
fn turn_over_and_rotate_turn_a_3d_states_home_camera() {
    let mut bridge = Bridge::new();
    let (_, raised) = raised(&mut bridge);
    let turned = land(
        &mut bridge,
        raised,
        json!({ "kind": "turn", "axis": "vertical" }),
    );
    let seen = summary(&bridge, turned);
    assert_eq!(seen["spatial"], json!(true));
    assert_eq!(seen["view"]["flipped"], json!(true));
    assert_eq!(seen["step"], json!(2));
    let rotated = land(
        &mut bridge,
        raised,
        json!({ "kind": "rotate", "rotate": { "amount": "quarter", "direction": "ccw" } }),
    );
    assert_eq!(
        summary(&bridge, rotated)["view"]["rotation"],
        json!(std::f64::consts::FRAC_PI_2)
    );
    // The scene shows the state from its camera; the 3D picture is the same.
    let scene = json_of(&bridge.scene(turned).unwrap_or_else(|e| panic!("{e}")));
    assert_eq!(scene["flipped"], json!(true));
    let before = json_of(&bridge.scene(raised).unwrap_or_else(|e| panic!("{e}")));
    assert_eq!(scene["spatial"], before["spatial"]);
    // A view step's summary is an empty diff.
    let summarised = json_of(
        &bridge
            .step_summary(turned)
            .unwrap_or_else(|e| panic!("{e}")),
    );
    assert_eq!(summarised["summary"]["diff"]["added"], json!([]));
    assert_eq!(summarised["summary"]["layers"], Value::Null);
    // A view step's fs1 differs only in its view.
    let differ: Vec<String> = keys(&bridge, turned)
        .into_iter()
        .filter(|k| !keys(&bridge, raised).contains(k))
        .collect();
    assert!(differ.iter().all(|k| k.starts_with("v:")), "{differ:?}");
}

#[test]
fn a_3d_states_scene_carries_its_spatial_block_and_no_flat_picture() {
    let mut bridge = Bridge::new();
    let (_, raised) = raised(&mut bridge);
    let scene = json_of(&bridge.scene(raised).unwrap_or_else(|e| panic!("{e}")));
    for flat in ["faces", "subfaces", "face_transforms", "aux_lines"] {
        assert_eq!(scene[flat], json!([]), "{flat}");
    }
    let spatial = &scene["spatial"];
    assert_eq!(spatial["render"]["face_count"], json!(2), "{spatial}");
    assert_eq!(spatial["face_ids"].as_array().map(Vec::len), Some(2));
    // The crease pattern is a flat state's: six border edges and the crease.
    assert_eq!(scene["creases"].as_array().map(Vec::len), Some(7));
}

#[test]
fn what_needs_flat_paper_refuses_a_3d_parent() {
    let mut bridge = Bridge::new();
    let (_, raised) = raised(&mut bridge);
    let line = json!({ "via": "free", "through": [[0.0, 0.25], [1.0, 0.25]] });
    let axiom = json!({
        "via": "axiom", "axiom": 1,
        "inputs": [{ "kind": "point", "at": [0.0, 0.25] }, { "kind": "point", "at": [0.4, 0.25] }]
    });
    for (step, named) in [
        // Spelled for flat paper: as seen, which 3D paper has not.
        (
            json!({ "kind": "valley", "line": line, "moving": [0.25, 0.1], "seed": { "scope": "all" } }),
            "valley",
        ),
        (
            json!({ "kind": "precrease", "line": line, "direction": "valley", "moving": [0.25, 0.1], "seed": { "scope": "all" }, "on": [0.25, 0.1] }),
            "precrease",
        ),
        (
            json!({ "kind": "inside-reverse", "line": line, "moving": [0.25, 0.1], "seed": { "scope": "all" } }),
            "inside-reverse",
        ),
        (
            json!({ "kind": "mountain", "line": axiom, "moving": [0.25, 0.1], "seed": { "scope": "all" }, "on": [0.25, 0.1] }),
            "mountain",
        ),
        (
            json!({ "kind": "unfold", "crease": [0.5, 0.5], "direction": "valley", "seed": { "scope": "all" } }),
            "unfold",
        ),
    ] {
        let refusal = match bridge.apply(raised, &op(step.clone()), &Choices::default()) {
            Ok(Outcome::Refused(r)) => json_of(&r),
            Ok(Outcome::Ok(_)) => panic!("{step} landed"),
            // An axiom line's root is a stored choice.
            Err(e) => panic!("{step}: {e}"),
        };
        assert_eq!(refusal["refusal"]["code"], json!("placed_parent"), "{step}");
        assert_eq!(refusal["refusal"]["op"], json!(named), "{step}");
    }
    // The tools' queries refuse too; a plain-value one throws.
    let valley = op(book("valley", json!({ "on": [0.25, 0.5] })));
    let analysed = json_of(
        &bridge
            .analyse(raised, &valley, &Choices::default())
            .unwrap_or_else(|e| panic!("{e}")),
    );
    assert_eq!(analysed["refusal"]["code"], json!("placed_parent"));
    let thrown = bridge.landmarks(raised, &[]).err();
    assert_eq!(
        thrown.as_ref().map(BridgeError::code),
        Some("placed_parent")
    );
    let thrown = bridge.top_visible_at(raised, [0.25, 0.5]).err();
    assert_eq!(
        thrown.as_ref().map(BridgeError::code),
        Some("placed_parent")
    );
    assert!(bridge.flat_state(raised).is_err());
    // What answers for both kinds does.
    assert!(bridge.default_pinch_length(raised).is_ok());
}

#[test]
fn a_fold_in_the_plane_of_a_standing_flap_folds_there() {
    let mut bridge = Bridge::new();
    let (_, raised) = raised(&mut bridge);
    // A line across the standing flap, low along it, its free edge moving:
    // joined to the base along its whole edge, it is held.
    let across = json!({
        "kind": "valley",
        "line": { "via": "free", "through": [[0.5, 0.5], [1.0, 0.5]] },
        "moving": [0.75, 0.9],
        "seed": { "scope": "all" },
        "on": [0.75, 0.25],
        "angle": 90.0
    });
    let refusal = refused(&mut bridge, raised, across);
    assert_eq!(
        refusal["refusal"]["code"],
        json!("fold_paper_held"),
        "{refusal}"
    );
    assert!(
        refusal["edges"]
            .as_array()
            .is_some_and(|edges| !edges.is_empty())
    );
    // The flap's top folded over in its own plane lands a 3D state.
    let top = json!({
        "kind": "valley",
        "line": { "via": "free", "through": [[0.875, 0.0], [0.875, 1.0]] },
        "moving": [0.95, 0.5],
        "seed": { "scope": "all" },
        "on": [0.7, 0.5],
        "angle": 90.0
    });
    let folded = land(&mut bridge, raised, top);
    let at_a_glance = summary(&bridge, folded);
    assert_eq!(at_a_glance["open"]["valley"], json!(2), "{at_a_glance}");
    // Its step has no "Layers" or flat picture: its parent is 3D.
    let summarised = json_of(
        &bridge
            .step_summary(folded)
            .unwrap_or_else(|e| panic!("{e}")),
    );
    assert_eq!(summarised["summary"]["layers"], Value::Null);
    let pictured = json_of(&bridge.step_action(folded).unwrap_or_else(|e| panic!("{e}")));
    assert_eq!(pictured["action"], Value::Null);
}

#[test]
fn unfold_to_step_returns_to_and_from_3d_steps() {
    let mut bridge = Bridge::new();
    let (sheet, raised) = raised(&mut bridge);
    // From the 3D step back to the sheet: flat, the crease remembered.
    let back = match bridge.return_to(raised, sheet, &[sheet, raised]) {
        Ok(Outcome::Ok(applied)) => applied.state,
        other => panic!("{other:?}"),
    };
    let flat = summary(&bridge, back);
    assert!(flat.get("spatial").is_none(), "{flat}");
    assert_eq!(flat["creases"]["flat"], json!(1));
    // From a later flat step back to the 3D one: 3D again.
    let finished = land(&mut bridge, raised, stands("valley", [0.75, 0.5], 180.0));
    let again = match bridge.return_to(finished, raised, &[raised, finished]) {
        Ok(Outcome::Ok(applied)) => applied.state,
        other => panic!("{other:?}"),
    };
    assert_eq!(summary(&bridge, again)["spatial"], json!(true));
    assert_eq!(keys(&bridge, again), keys(&bridge, raised));
}

#[test]
fn import_cp_lands_after_a_3d_state_and_needs_up_off_the_table() {
    let mut bridge = Bridge::new();
    let (sheet, raised) = raised(&mut bridge);
    let flat = bridge.flat_state(sheet).unwrap_or_else(|e| panic!("{e}"));
    let cp_json =
        oristudio_fold_wasm::io::send_to_edit_text(flat, None).unwrap_or_else(|e| panic!("{e:?}"));
    let order_json =
        oristudio_fold_wasm::io::jump::order_json(flat).unwrap_or_else(|e| panic!("{}", e.code()));
    let jump = |up: Option<&str>| {
        let mut step = json!({
            "kind": "cp-jump",
            "cpJson": cp_json,
            "orderJson": order_json,
            "origin": "cp"
        });
        if let Some(up) = up {
            step["up"] = json!(up);
        }
        step
    };
    // The root lies on the table: nothing to re-base.
    let after = applied(&mut bridge, raised, jump(None));
    assert!(json_of(&after).get("rebase").is_none());
    assert!(summary(&bridge, after.state).get("spatial").is_none());
    assert_eq!(keys(&bridge, after.state), keys(&bridge, sheet));

    // The base folded up toward the standing flap, part way: the paper that
    // stayed, the flap, stands off the table.
    let lifted = land(
        &mut bridge,
        raised,
        json!({
            "kind": "valley",
            "line": { "via": "free", "through": [[0.5, 0.0], [0.5, 1.0]] },
            "moving": [0.25, 0.5],
            "seed": { "scope": "all" },
            "on": [0.25, 0.5],
            "angle": 45.0
        }),
    );
    assert_eq!(summary(&bridge, lifted)["spatial"], json!(true));
    let needs = refused(&mut bridge, lifted, jump(None));
    assert_eq!(
        needs["refusal"]["code"],
        json!("import_needs_up"),
        "{needs}"
    );
    let up = applied(&mut bridge, lifted, jump(Some("front")));
    let rebase = &json_of(&up)["rebase"];
    assert!(rebase["r"].is_array() && rebase["t"].is_array(), "{rebase}");
}

/// Folded flat against paper standing off the table, the result lies flat
/// there, and its frame is re-based onto it with the side `up` names (D5).
#[test]
fn a_3d_fold_that_lies_flat_off_the_table_needs_up_and_is_re_based() {
    let mut bridge = Bridge::new();
    let (_, raised) = raised(&mut bridge);
    let base_up = |up: Option<&str>| {
        let mut step = stands("valley", [0.25, 0.5], 180.0);
        if let Some(up) = up {
            step["up"] = json!(up);
        }
        step
    };
    let needs = refused(&mut bridge, raised, base_up(None));
    assert_eq!(needs["refusal"]["code"], json!("needs_up"), "{needs}");
    let landed = applied(&mut bridge, raised, base_up(Some("front")));
    let wire = json_of(&landed);
    assert!(wire["rebase"]["r"].is_array(), "{wire}");
    assert!(summary(&bridge, landed.state).get("spatial").is_none());
}

#[test]
fn an_op_key_this_build_does_not_read_is_refused() {
    let thrown = op_from_json(book("valley", json!({ "twist": 3 }))).err();
    assert_eq!(
        thrown.as_ref().map(BridgeError::code),
        Some("invalid_input")
    );
    assert!(
        thrown.is_some_and(|e| e.to_string().contains("`twist`")),
        "the key is named"
    );
    let thrown =
        op_from_json(json!({ "kind": "turn", "axis": "vertical", "on": [0.5, 0.5] })).err();
    assert_eq!(
        thrown.as_ref().map(BridgeError::code),
        Some("invalid_input")
    );
}

#[test]
fn a_malformed_angle_is_the_callers_and_an_angle_of_0_on_a_line_is_no_fold() {
    let mut bridge = Bridge::new();
    let sheet = square(&mut bridge);
    for (extra, what) in [
        (json!({ "angle": 200.0, "on": [0.75, 0.5] }), "past 180"),
        (json!({ "angle": -5.0, "on": [0.75, 0.5] }), "negative"),
        (json!({ "up": "front" }), "an up with no reference face"),
    ] {
        let thrown = bridge
            .apply(sheet, &op(book("valley", extra)), &Choices::default())
            .err();
        assert_eq!(
            thrown.as_ref().map(BridgeError::code),
            Some("invalid_input"),
            "{what}"
        );
    }
    let none = refused(
        &mut bridge,
        sheet,
        book("valley", json!({ "angle": 0.0, "on": [0.75, 0.5] })),
    );
    assert_eq!(none["refusal"]["code"], json!("invalid_turn"), "{none}");
    // A fold that stands, set to the angle it has, turns by nothing.
    let flat_crease = land(
        &mut bridge,
        sheet,
        json!({
            "kind": "precrease",
            "line": { "via": "free", "through": [[0.5, 0.0], [0.5, 1.0]] },
            "direction": "valley",
            "moving": [0.75, 0.5],
            "seed": { "scope": "all" }
        }),
    );
    let still = refused(&mut bridge, flat_crease, stands("valley", [0.75, 0.5], 0.0));
    assert_eq!(still["refusal"]["code"], json!("invalid_turn"), "{still}");
}
