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
//! - Turn over and Rotate turn a 3D state's home camera, and a 3D turn
//!   (`rotate-3d`) tilts it: the summary and scene carry the tilt, `fs1`
//!   changes only its view, folded flat it lands face-on as the Rotate or
//!   Turn over it amounts to, Unfold to step takes it back, and a flat
//!   parent refuses it;
//! - what needs flat paper refuses a 3D parent as `placed_parent`, a refusal
//!   or, for a plain-value query, thrown: the compound tools, Adjust order,
//!   a compound fold's order chooser and its queries, the flat landmarks,
//!   the model-frame section and axiom candidates (a precrease and a plane's
//!   landmarks are `spatial_precrease.rs`'s, a plain fold's order chooser on
//!   a 3D parent `spatial_placements.rs`'s, a plain fold's analysis,
//!   picture, depth picks, a plane's section and axiom candidates
//!   `spatial_queries.rs`'s);
//! - a refused 3D fold carries its own fixes: a stop that lies flat off the
//!   table is offered only with `up`, and a fold that stands turns the other
//!   way as far back, to 2ρ − target; what each fix stores lands;
//! - short of flat the order chooser has nothing to choose; a fold that
//!   stands, set all the way, lands at each landing it offers, tucked or
//!   outer, and a tuck short of a full turn is no fold;
//! - a 3D state's scene carries its `spatial` block and no flat picture; a
//!   flat state's scene and summary have no 3D field at all;
//! - a 3D state's `fs1` spells its open crease and its 3×3 view;
//! - Unfold to step lands to and from 3D steps;
//! - Import CP lands after a 3D state, and needs `up` when the paper that
//!   stayed stands off the table;
//! - an op key this build does not read is refused, and a malformed angle is
//!   the caller's mistake while an angle of 0 on a line is a refusal.

#![cfg(not(target_arch = "wasm32"))]

use oristudio_fold::Side;
use oristudio_fold_wasm::bridge::Bridge;
use oristudio_fold_wasm::io::{self, reorder};
use oristudio_fold_wasm::keys::op_from_json;
use oristudio_fold_wasm::order_selection::OrderQuery;
use oristudio_fold_wasm::wire::{Applied, BridgeError, Choices, LineInput, Op, Outcome, Paper};
use oristudio_geometry::Line;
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

/// A 3D turn, as the document stores one, in the table's angles. The turns
/// below are stage 1–4's re-expressed in them
/// (`implementation-plans/fold-3d-hold-still.md` §15), so each is the
/// rotation it was: spin a is left/right a, and left/right a is spin −a.
fn rotate_3d(front_back: f64, left_right: f64, spin: f64) -> Value {
    json!({
        "kind": "rotate-3d",
        "turn": { "frontBack": front_back, "leftRight": left_right, "spin": spin }
    })
}

/// A 3D turn tilts a 3D state's home camera
/// (`implementation-plans/fold-3d-hold-still.md`): the summary and scene
/// carry the tilt, a state never turned carries none, the 3D picture is the
/// parent's, and `fs1` changes only its view. Unfold to step returns to it
/// tilted.
#[test]
fn a_3d_turn_tilts_a_3d_states_home_camera() {
    let mut bridge = Bridge::new();
    let (sheet, raised) = raised(&mut bridge);
    let tilted = land(&mut bridge, raised, rotate_3d(30.0, 20.0, 0.0));
    let seen = summary(&bridge, tilted);
    assert_eq!(seen["spatial"], json!(true));
    assert_eq!(seen["step"], json!(2));
    assert_eq!(seen["view"]["flipped"], json!(false));
    let tilt = seen["view"]["tilt"].clone();
    let rows = tilt.as_array().map(|rows| {
        rows.iter()
            .map(|row| row.as_array().map_or(0, Vec::len))
            .collect::<Vec<_>>()
    });
    assert_eq!(rows, Some(vec![3, 3, 3]), "{seen}");
    let scene = json_of(&bridge.scene(tilted).unwrap_or_else(|e| panic!("{e}")));
    assert_eq!(scene["view"]["tilt"], tilt);
    assert_eq!(scene["flipped"], json!(false));
    let before = json_of(&bridge.scene(raised).unwrap_or_else(|e| panic!("{e}")));
    assert!(before["view"].get("tilt").is_none(), "{}", before["view"]);
    assert!(summary(&bridge, raised)["view"].get("tilt").is_none());
    assert!(summary(&bridge, sheet)["view"].get("tilt").is_none());
    assert_eq!(scene["spatial"], before["spatial"]);
    assert_eq!(scene["view_transform"], before["view_transform"]);

    // Its fs1 differs only in its view.
    let (after, unturned) = (keys(&bridge, tilted), keys(&bridge, raised));
    let differ: Vec<&String> = after.iter().filter(|k| !unturned.contains(k)).collect();
    assert_eq!(differ.len(), 1, "{differ:?}");
    assert!(differ[0].starts_with("v:"), "{differ:?}");
    // A view step's summary is an empty diff.
    let summarised = json_of(
        &bridge
            .step_summary(tilted)
            .unwrap_or_else(|e| panic!("{e}")),
    );
    assert_eq!(summarised["summary"]["diff"]["added"], json!([]));

    // Turned again, the turns compose: a second state, the paper the same.
    let twice = land(&mut bridge, tilted, rotate_3d(0.0, 0.0, 15.0));
    assert_eq!(summary(&bridge, twice)["step"], json!(3));
    assert_ne!(summary(&bridge, twice)["view"]["tilt"], tilt);

    // Unfold to step returns to it tilted.
    let finished = land(&mut bridge, tilted, stands("valley", [0.75, 0.5], 180.0));
    let again = match bridge.return_to(finished, tilted, &[tilted, finished]) {
        Ok(Outcome::Ok(applied)) => applied.state,
        other => panic!("{other:?}"),
    };
    assert_eq!(summary(&bridge, again)["view"]["tilt"], tilt);
    assert_eq!(keys(&bridge, again), keys(&bridge, tilted));
}

/// Folded flat, a turned state lands seen face-on (L13): a spin, about the
/// table's normal, lands as the Rotate it amounts to, and a turn past
/// edge-on as Turn over, `fs1` and all, with no tilt left.
#[test]
fn a_turned_state_folded_flat_lands_face_on() {
    let mut bridge = Bridge::new();
    let (_, raised) = raised(&mut bridge);
    let flat = |bridge: &mut Bridge, state: u32| {
        let landed = land(bridge, state, stands("valley", [0.75, 0.5], 180.0));
        let seen = summary(bridge, landed);
        assert!(seen.get("spatial").is_none(), "{seen}");
        assert!(seen["view"].get("tilt").is_none(), "{seen}");
        landed
    };
    for (turn, same) in [
        (
            rotate_3d(0.0, 0.0, -30.0),
            json!({ "kind": "rotate", "rotate": { "amount": "degrees", "degrees": 30.0, "direction": "cw" } }),
        ),
        (
            rotate_3d(0.0, 150.0, 0.0),
            json!({ "kind": "turn", "axis": "vertical" }),
        ),
    ] {
        let tilted = land(&mut bridge, raised, turn.clone());
        let plain = land(&mut bridge, raised, same.clone());
        let (tilted_flat, plain_flat) = (flat(&mut bridge, tilted), flat(&mut bridge, plain));
        assert_eq!(
            keys(&bridge, tilted_flat),
            keys(&bridge, plain_flat),
            "{turn} as {same}"
        );
        let (a, b) = (
            summary(&bridge, tilted_flat)["view"].clone(),
            summary(&bridge, plain_flat)["view"].clone(),
        );
        assert_eq!(a["flipped"], b["flipped"], "{turn} as {same}");
        let (ra, rb) = (
            a["rotation"].as_f64().unwrap_or(f64::NAN),
            b["rotation"].as_f64().unwrap_or(f64::NAN),
        );
        assert!((ra - rb).abs() < 1e-12, "{turn} as {same}: {ra} {rb}");
    }
}

/// A flat parent refuses a 3D turn by its code; angles no document writes,
/// a missing angle and a key this build does not read are the caller's
/// mistake.
#[test]
fn a_3d_turn_needs_a_3d_parent_and_angles_in_range() {
    let mut bridge = Bridge::new();
    let (sheet, raised) = raised(&mut bridge);
    let refusal = refused(&mut bridge, sheet, rotate_3d(10.0, 0.0, 0.0));
    assert_eq!(
        refusal["refusal"]["code"],
        json!("flat_parent"),
        "{refusal}"
    );
    // A half turn is 180, never −180; 180 itself lands.
    land(&mut bridge, raised, rotate_3d(180.0, 0.0, 0.0));
    for turn in [
        rotate_3d(-180.0, 0.0, 0.0),
        rotate_3d(0.0, 180.5, 0.0),
        rotate_3d(0.0, 0.0, -720.0),
    ] {
        for parent in [sheet, raised] {
            let thrown = bridge
                .apply(parent, &op(turn.clone()), &Choices::default())
                .err();
            assert_eq!(
                thrown.as_ref().map(BridgeError::code),
                Some("invalid_input"),
                "{turn}"
            );
        }
    }
    for turn in [
        json!({ "kind": "rotate-3d", "turn": { "frontBack": 10, "leftRight": 0 } }),
        json!({ "kind": "rotate-3d", "turn": { "frontBack": 10, "leftRight": 0, "spin": 0, "pivot": 1 } }),
        json!({ "kind": "rotate-3d", "turn": { "frontBack": 10, "leftRight": 0, "spin": 0 }, "axis": "vertical" }),
    ] {
        let thrown = op_from_json(turn.clone()).err();
        assert_eq!(
            thrown.as_ref().map(BridgeError::code),
            Some("invalid_input"),
            "{turn}"
        );
    }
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
    for (step, named) in [
        // Spelled for flat paper: as seen, which 3D paper has not.
        (
            json!({ "kind": "valley", "line": line, "moving": [0.25, 0.1], "seed": { "scope": "all" } }),
            "valley",
        ),
        (
            json!({ "kind": "inside-reverse", "line": line, "moving": [0.25, 0.1], "seed": { "scope": "all" } }),
            "inside-reverse",
        ),
        (
            json!({ "kind": "unfold", "crease": [0.5, 0.5], "direction": "valley", "seed": { "scope": "all" } }),
            "unfold",
        ),
    ] {
        let refusal = match bridge.apply(raised, &op(step.clone()), &Choices::default()) {
            Ok(Outcome::Refused(r)) => json_of(&r),
            Ok(Outcome::Ok(_)) => panic!("{step} landed"),
            Err(e) => panic!("{step}: {e}"),
        };
        assert_eq!(refusal["refusal"]["code"], json!("placed_parent"), "{step}");
        assert_eq!(refusal["refusal"]["op"], json!(named), "{step}");
    }
    // An axiom line reads its plane's (`spatial_queries.rs`): its root is a
    // stored choice, which this step has not.
    let axiom = json!({
        "kind": "mountain",
        "line": {
            "via": "axiom", "axiom": 1,
            "inputs": [{ "kind": "point", "at": [0.0, 0.25] }, { "kind": "point", "at": [0.4, 0.25] }]
        },
        "moving": [0.25, 0.1],
        "seed": { "scope": "all" },
        "on": [0.25, 0.1]
    });
    let refusal = match bridge.apply(raised, &op(axiom.clone()), &Choices::default()) {
        Ok(Outcome::Refused(r)) => json_of(&r),
        other => panic!("{axiom}: landed {}", other.is_ok()),
    };
    assert_eq!(
        refusal["refusal"]["code"],
        json!("root_missing"),
        "{refusal}"
    );
    // A plain-value query of flat paper throws.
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

/// Adjust order, a compound fold's order chooser and its queries need flat
/// paper (D6): each refuses a 3D parent as `placed_parent`, naming what
/// asked, and a call answering a plain value throws it; so do the
/// model-frame section and axiom candidates, which name no plane. A plain
/// fold's order chooser runs on a 3D parent (`spatial_placements.rs`), and
/// its analysis, picture and depth picks answer there
/// (`spatial_queries.rs`).
#[test]
fn adjust_order_and_a_compound_folds_chooser_and_queries_refuse_a_3d_parent() {
    let mut bridge = Bridge::new();
    let (sheet, raised) = raised(&mut bridge);
    let none = Choices::default();
    let placed = |answer: Value, named: &str| {
        assert_eq!(answer["status"], json!("refused"), "{named}: {answer}");
        assert_eq!(
            answer["refusal"]["code"],
            json!("placed_parent"),
            "{named}: {answer}"
        );
        assert_eq!(answer["refusal"]["op"], json!(named), "{answer}");
    };
    // Adjust order: the dialog's opening, its pick, and the step it stores.
    placed(
        json_of(&reorder::held_opening(&bridge, raised).unwrap_or_else(|e| panic!("{e}"))),
        "adjust-order",
    );
    placed(
        json_of(&reorder::pick(&mut bridge, raised, "f1:x", &[]).unwrap_or_else(|e| panic!("{e}"))),
        "adjust-order",
    );
    let adjust = op(json!({ "kind": "adjust-order", "orderJson": "[]" }));
    placed(
        json_of(
            &bridge
                .apply(raised, &adjust, &none)
                .unwrap_or_else(|e| panic!("{e}")),
        ),
        "adjust-order",
    );
    // Its opening on flat paper still opens.
    let opened = json_of(&reorder::held_opening(&bridge, sheet).unwrap_or_else(|e| panic!("{e}")));
    assert_eq!(opened["status"], json!("ok"), "{opened}");

    // The order chooser: a compound fold's orders.
    let line = json!({ "via": "free", "through": [[0.0, 0.25], [1.0, 0.25]] });
    let reverse = op(
        json!({ "kind": "inside-reverse", "line": line, "moving": [0.25, 0.1], "seed": { "scope": "all" } }),
    );
    placed(
        json_of(
            &bridge
                .order_selection(raised, &reverse, &none, &OrderQuery::default())
                .unwrap_or_else(|e| panic!("{e}")),
        ),
        "inside-reverse",
    );

    // The tools' queries.
    let answered = |answer: Result<Value, BridgeError>| answer.unwrap_or_else(|e| panic!("{e}"));
    placed(
        answered(
            bridge
                .compound_analysis(raised, &reverse, &none)
                .map(|a| json_of(&a)),
        ),
        "inside-reverse",
    );
    // A plain fold's analysis, picture and depth picks answer on the plane
    // of its reference face (`spatial_queries.rs`), its line's anchors on
    // that plane's paper (the table's, x < 0.5), parallel to the hinge so
    // nothing holds it.
    let table = json!({ "via": "free", "through": [[0.25, 0.0], [0.25, 1.0]] });
    let valley = op(
        json!({ "kind": "valley", "line": table, "moving": [0.1, 0.5], "seed": { "scope": "all" }, "on": [0.1, 0.5] }),
    );
    for answer in [
        answered(bridge.analyse(raised, &valley, &none).map(|a| json_of(&a))),
        answered(bridge.action(raised, &valley, &none).map(|a| json_of(&a))),
        answered(
            bridge
                .depth_choices(raised, &valley, &none, [0.1, 0.5])
                .map(|a| json_of(&a)),
        ),
    ] {
        assert_eq!(answer["status"], json!("ok"), "{answer}");
    }
    // The model-frame section and axiom candidates read no plane: theirs are
    // `plane_cross_section` and `plane_axiom_candidates`.
    let model = Line::new([0.0, 1.0], 0.25).unwrap_or_else(|| panic!("a line"));
    placed(
        answered(
            bridge
                .cross_section(raised, &model, Side::Positive)
                .map(|a| json_of(&a)),
        ),
        "cross_section",
    );
    let axiom: LineInput = serde_json::from_value(json!({
        "via": "axiom", "axiom": 1,
        "inputs": [{ "kind": "point", "at": [0.0, 0.25] }, { "kind": "point", "at": [0.4, 0.25] }]
    }))
    .unwrap_or_else(|e| panic!("{e}"));
    placed(
        answered(bridge.axiom_candidates(raised, &axiom).map(|a| json_of(&a))),
        "axiom_candidates",
    );

    // Send to Edit sends a 3D state, with its layer order
    // (`spatial_send.rs`), and the FOLD export writes it as a 3D frame
    // (`a_path_through_3d_states_exports_3d_frames`).
    let sent = io::send_to_edit(&bridge, raised, None).unwrap_or_else(|e| panic!("{e}"));
    assert!(sent.folded.is_some());
    assert!(matches!(
        io::export_fold(&bridge, &[sheet, raised], None),
        Ok(Outcome::Ok(_))
    ));
}

/// The FOLD export of a path through 3D states, as the web runs it: the
/// fixture's open path (`tests/fixtures/fold-examples/raise-flap-3d.osf`:
/// the right half raised to 90°, then the corner raised beside it), and its
/// branch that folds the standing half down flat. A 3D state's frame is a 3D
/// frame (schema 2, `[x, y, z]`, its open creases at 90°, a 3×4 matrix per
/// face); a flat state's is flat, on either side of it; the root is the last
/// state's crease pattern as Send to Edit spells it (`fold_export_3d.rs` in
/// the engine has the frames' geometry).
#[test]
fn a_path_through_3d_states_exports_3d_frames() {
    let mut bridge = Bridge::new();
    let (sheet, raised) = raised(&mut bridge);
    let corner = land(
        &mut bridge,
        raised,
        json!({
            "kind": "valley",
            "line": { "via": "free", "through": [[0.0, 0.25], [0.25, 0.0]] },
            "moving": [0.05, 0.05],
            "seed": { "scope": "all" },
            "landing": { "kind": "outer" },
            "angle": 90.0,
            "on": [0.05, 0.05]
        }),
    );
    let book = land(&mut bridge, raised, stands("valley", [0.75, 0.5], 180.0));
    // The raised half turned in 3D: a quarter turn about the table's normal.
    let turned = land(&mut bridge, raised, rotate_3d(0.0, 0.0, -90.0));
    let frames = |states: &[u32]| -> (Value, Vec<Value>) {
        let Ok(Outcome::Ok(exported)) = io::export_fold(&bridge, states, Some("Raise a flap"))
        else {
            panic!("export");
        };
        let fold: Value = serde_json::from_str(&exported.text).unwrap_or_else(|e| panic!("{e}"));
        let frames = fold["file_frames"]
            .as_array()
            .cloned()
            .unwrap_or_else(|| panic!("no frames"));
        (fold, frames)
    };
    let is_3d = |frame: &Value| {
        frame["frame_attributes"]
            .as_array()
            .is_some_and(|a| a.contains(&json!("3D")))
    };

    let (root, open) = frames(&[sheet, raised, corner]);
    assert_eq!(open.len(), 3);
    assert_eq!(
        open.iter().map(is_3d).collect::<Vec<_>>(),
        [false, true, true]
    );
    for frame in &open[1..] {
        assert_eq!(frame["oristudio:fold-step"]["schema"], json!(2));
        assert!(frame.get("oristudio:faces_matrix").is_none());
        let faces = frame["faces_vertices"].as_array().map(Vec::len);
        assert_eq!(
            frame["oristudio:faces_matrix3d"].as_array().map(Vec::len),
            faces
        );
        assert!(
            frame["oristudio:faces_matrix3d"]
                .as_array()
                .into_iter()
                .flatten()
                .all(|m| m.as_array().map(Vec::len) == Some(12))
        );
        assert!(
            frame["vertices_coords"]
                .as_array()
                .into_iter()
                .flatten()
                .all(|c| c.as_array().map(Vec::len) == Some(3))
        );
        assert!(
            !frame["frame_attributes"]
                .as_array()
                .is_some_and(|a| a.contains(&json!("nonSelfIntersecting")))
        );
    }
    // The open creases at 90°, valleys: one on the raised half, two once the
    // corner stands too.
    let open_angles = |frame: &Value| {
        frame["edges_foldAngle"]
            .as_array()
            .into_iter()
            .flatten()
            .filter_map(Value::as_f64)
            .filter(|a| *a != 0.0 && a.abs() != 180.0)
            .collect::<Vec<f64>>()
    };
    assert_eq!(open_angles(&open[1]), [90.0]);
    assert_eq!(open_angles(&open[2]), [90.0, 90.0]);
    assert_eq!(open[0]["oristudio:fold-step"]["schema"], json!(1));
    // The root is the corner state's crease pattern with its angles, which
    // Edit opens as it opens Send to Edit.
    let sent =
        io::send_to_edit(&bridge, corner, Some("Raise a flap")).unwrap_or_else(|e| panic!("{e}"));
    let sent: Value = serde_json::from_str(&sent.text).unwrap_or_else(|e| panic!("{e}"));
    for key in [
        "vertices_coords",
        "edges_vertices",
        "edges_assignment",
        "edges_foldAngle",
    ] {
        assert_eq!(root[key], sent[key], "{key}");
    }

    // Folded down flat after standing: flat, 3D, flat.
    let (_, closed) = frames(&[sheet, raised, book]);
    assert_eq!(
        closed.iter().map(is_3d).collect::<Vec<_>>(),
        [false, true, false]
    );
    assert_eq!(closed[2]["oristudio:fold-step"]["schema"], json!(1));

    // A state turned in 3D is seen from its turned camera: its marker
    // carries the tilt, an unturned state's none, and its points are the
    // unturned frame's turned by G, here a quarter turn about the eye's
    // axis (leftRight 90, Rz(−90): (x, y, z) ↦ (y, −x, z)).
    let (_, seen) = frames(&[sheet, raised, turned]);
    assert!(seen[1]["oristudio:fold-step"]["view"].get("tilt").is_none());
    assert_eq!(
        seen[2]["oristudio:fold-step"]["view"]["tilt"],
        json!([[0.0, 1.0, 0.0], [-1.0, 0.0, 0.0], [0.0, 0.0, 1.0]])
    );
    let points = |frame: &Value| -> Vec<Vec<f64>> {
        frame["vertices_coords"]
            .as_array()
            .into_iter()
            .flatten()
            .map(|c| {
                c.as_array()
                    .into_iter()
                    .flatten()
                    .filter_map(Value::as_f64)
                    .collect()
            })
            .collect()
    };
    let (unturned, turned) = (points(&seen[1]), points(&seen[2]));
    assert_eq!(unturned.len(), turned.len());
    for (a, b) in unturned.iter().zip(&turned) {
        let expected = [a[1], -a[0], a[2]];
        assert!(
            b.len() == 3 && b.iter().zip(expected).all(|(b, e)| (b - e).abs() < 1e-12),
            "{a:?} turned to {b:?}"
        );
    }
}

/// A 3D fold that meets paper standing on its line is refused with the
/// fold's own fixes, asked with the op's `up` (plan, "From the 3D fold"):
/// the stop lies flat off the table, so it lands, and is offered as
/// `stop_at`, only with `up`. What each fix stores lands.
#[test]
fn a_stop_that_lies_flat_off_the_table_is_offered_only_with_up() {
    let mut bridge = Bridge::new();
    let (_, raised) = raised(&mut bridge);
    // The left half folded up toward the half standing at 90°, by 135°: it
    // meets that half at 90°, where both stand in one plane.
    let toward = |kind: &str, angle: f64, up: Option<&str>| {
        let mut step = book(
            kind,
            json!({ "moving": [0.25, 0.5], "angle": angle, "on": [0.25, 0.5] }),
        );
        if let Some(up) = up {
            step["up"] = json!(up);
        }
        step
    };
    let without = refused(&mut bridge, raised, toward("valley", 135.0, None));
    assert_eq!(
        without["refusal"]["code"],
        json!("fold_sweeps_through_paper"),
        "{without}"
    );
    assert_eq!(without["refusal"]["turn"], json!(900_000_000));
    assert_eq!(without["fixes"], json!([{ "fix": "opposite_direction" }]));
    let with = refused(&mut bridge, raised, toward("valley", 135.0, Some("front")));
    assert_eq!(
        with["fixes"],
        json!([{ "fix": "stop_at", "turn": 900_000_000 }, { "fix": "opposite_direction" }]),
        "{with}"
    );
    // The stop, stored as its turn, lies flat in the standing half's plane,
    // which becomes the table (D5).
    let stopped = applied(&mut bridge, raised, toward("valley", 90.0, Some("front")));
    assert!(json_of(&stopped)["rebase"]["r"].is_array());
    assert!(summary(&bridge, stopped.state).get("spatial").is_none());
    // The other way turns the left half down, away from the standing half.
    let other = land(&mut bridge, raised, toward("mountain", 135.0, None));
    assert_eq!(summary(&bridge, other)["spatial"], json!(true));
}

/// A refused fold that stands carries the fold's own fixes, each naming the
/// angle its op stores (`to`): its stop at ρ + turn, and its other direction
/// turning the flap as far the other way from where it stands, to
/// 2ρ − target, read from the parent's crease. What each fix stores lands.
#[test]
fn a_refused_fold_that_stands_turns_the_other_way_as_far_back() {
    let mut bridge = Bridge::new();
    let sheet = square(&mut bridge);
    // A valley along the vertical line x through these two heights.
    let along = |x: f64, [low, high]: [f64; 2], moving: [f64; 2], extra: Value| {
        let mut step = json!({
            "kind": "valley",
            "line": { "via": "free", "through": [[x, low], [x, high]] },
            "moving": moving,
            "seed": { "scope": "all" }
        });
        if let (Some(step), Some(extra)) = (step.as_object_mut(), extra.as_object()) {
            step.extend(extra.clone());
        }
        step
    };
    // The left quarter folded flat, the right quarter raised to 90°, and that
    // flap's outer half folded in by 90° in its own plane.
    let quartered = land(
        &mut bridge,
        sheet,
        along(0.25, [0.0, 1.0], [0.1, 0.5], json!({})),
    );
    let standing = land(
        &mut bridge,
        quartered,
        along(
            0.75,
            [0.0, 1.0],
            [0.9, 0.5],
            json!({ "angle": 90.0, "on": [0.9, 0.5] }),
        ),
    );
    let edged = land(
        &mut bridge,
        standing,
        along(
            0.875,
            [0.2, 0.8],
            [0.95, 0.5],
            json!({ "angle": 90.0, "on": [0.8, 0.5] }),
        ),
    );
    // The flap's crease, x = 0.75, standing at 90°, set to an angle.
    let set = |angle: f64| {
        json!({
            "kind": "valley",
            "line": { "via": "crease", "at": [0.75, 0.5] },
            "seed": { "scope": "all" },
            "angle": angle,
            "on": [0.8, 0.5]
        })
    };
    // Leant over the base, its folded-in half meets the base when the flap
    // stands at 135°: a turn of 45°, stopped one unit short (the detent), so
    // the stop stores 134.9999999°. Set to 150°, the other way, as far back
    // from 90°, is 30°; laid on the base at 180°, the other way lays it open,
    // at 0°, with the letter it stands with.
    for (target, other) in [(150.0, 30.0), (180.0, 0.0)] {
        let refusal = refused(&mut bridge, edged, set(target));
        assert_eq!(
            refusal["refusal"],
            json!({ "code": "fold_sweeps_through_paper", "turn": 449_999_999 }),
            "{refusal}"
        );
        assert_eq!(refusal["faces"], json!([4, 5]), "{refusal}");
        assert_eq!(
            refusal["fixes"],
            json!([
                {
                    "fix": "stop_at",
                    "turn": 449_999_999,
                    "to": { "kind": "valley", "angle": 134.9999999 }
                },
                { "fix": "opposite_direction", "to": { "kind": "valley", "angle": other } }
            ]),
            "{refusal}"
        );
    }
    for angle in [134.9999999, 30.0, 0.0] {
        land(&mut bridge, edged, set(angle));
    }
}

/// Short of flat a fold does not land, so it has no layer-order chooser and
/// no placement search (plan, "Setting the angle"): the chooser answers one
/// order and nothing to choose, never the full turn's placements.
#[test]
fn the_order_chooser_has_nothing_to_choose_short_of_flat() {
    let mut bridge = Bridge::new();
    let sheet = square(&mut bridge);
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
    let ask = |bridge: &mut Bridge, state: u32, step: Value| {
        json_of(
            &bridge
                .order_selection(
                    state,
                    &op(step),
                    &Choices::default(),
                    &OrderQuery::default(),
                )
                .unwrap_or_else(|e| panic!("{e}")),
        )
    };
    for (state, short, flat) in [
        (
            sheet,
            book("valley", json!({ "angle": 90.0, "on": [0.75, 0.5] })),
            book("valley", json!({ "angle": 180.0, "on": [0.75, 0.5] })),
        ),
        // A fold that stands, set part way and all the way.
        (
            precreased,
            stands("valley", [0.75, 0.5], 90.0),
            stands("valley", [0.75, 0.5], 180.0),
        ),
    ] {
        let partial = ask(&mut bridge, state, short.clone());
        assert_eq!(partial["status"], json!("ok"), "{short}: {partial}");
        assert_eq!(
            partial["count"],
            json!({ "orders": 1, "exact": true }),
            "{short}"
        );
        assert_eq!(partial["completion"], Value::Null, "{short}");
        assert!(
            partial.get("landing").is_none() && partial.get("searching").is_none(),
            "{short}: {partial}"
        );
        // Folded flat, the placement search answers with where it lands.
        let full = ask(&mut bridge, state, flat.clone());
        assert_eq!(full["status"], json!("ok"), "{flat}: {full}");
        assert!(full.get("landing").is_some(), "{flat}: {full}");
    }
}

/// A fold that stands, set all the way on a flat parent, lands where its
/// op says. The order chooser searches the plain fold the engine names for
/// it, and each landing and order it offers lands as offered and replays:
/// tucked between the base and a flap, the same state the same tuck along
/// the line lands today. Short of a full turn a tuck is no fold, as on a
/// line (plan, "Tucks and the order chooser").
#[test]
fn a_fold_that_stands_lands_at_the_landing_its_order_chooser_offered() {
    for kind in ["valley", "mountain"] {
        let mut bridge = Bridge::new();
        let sheet = square(&mut bridge);
        // The bottom strip folded over at y = 0.35, and y = 0.8 creased:
        // the top strip lands outside that flap or between it and the base.
        let across = |y: f64, moving: [f64; 2]| {
            json!({
                "kind": kind,
                "line": { "via": "free", "through": [[0.0, y], [1.0, y]] },
                "moving": moving,
                "seed": { "scope": "all" }
            })
        };
        let folded = land(&mut bridge, sheet, across(0.35, [0.5, 0.1]));
        let mut crease = across(0.8, [0.5, 0.9]);
        crease["kind"] = json!("precrease");
        crease["direction"] = json!(kind);
        let creased = land(&mut bridge, folded, crease);
        let set = |angle: f64| {
            json!({
                "kind": kind,
                "line": { "via": "crease", "at": [0.5, 0.8] },
                "seed": { "scope": "all" },
                "landing": { "kind": "outer" },
                "angle": angle,
                "on": [0.5, 0.9]
            })
        };
        let asked = op(set(180.0));
        let mut landings = Vec::new();
        for index in 0..2 {
            let chosen = match bridge.order_selection(
                creased,
                &asked,
                &Choices::default(),
                &OrderQuery {
                    index,
                    ..Default::default()
                },
            ) {
                Ok(Outcome::Ok(chosen)) => chosen,
                other => panic!("{kind} order {index}: {other:?}"),
            };
            assert_eq!(
                (chosen.count.orders, chosen.count.exact),
                (2, true),
                "{kind}"
            );
            // What the tool stores for the order picked.
            let mut stored = set(180.0);
            stored["landing"] = json_of(&chosen.landing);
            let choices = Choices {
                completion: chosen.completion,
                ..Default::default()
            };
            let apply = |bridge: &mut Bridge, step: &Value| match bridge.apply(
                creased,
                &op(step.clone()),
                &choices,
            ) {
                Ok(Outcome::Ok(applied)) => applied.state,
                other => panic!("{kind} {step}: {other:?}"),
            };
            let landed = apply(&mut bridge, &stored);
            let replayed = apply(&mut bridge, &stored);
            assert_eq!(
                keys(&bridge, landed),
                keys(&bridge, replayed),
                "{kind} {stored}: replays"
            );
            // The same landing along the line, today's path.
            let mut along = across(0.8, [0.5, 0.9]);
            along["landing"] = stored["landing"].clone();
            let today = apply(&mut bridge, &along);
            assert_eq!(
                keys(&bridge, landed),
                keys(&bridge, today),
                "{kind} {stored}: as along the line"
            );
            landings.push((stored, keys(&bridge, landed)));
        }
        assert_ne!(landings[0].1, landings[1].1, "{kind}: two orders land");
        let tucked: Vec<&Value> = landings
            .iter()
            .map(|(stored, _)| stored)
            .filter(|stored| stored["landing"]["kind"] == json!("against"))
            .collect();
        let [tucked] = tucked[..] else {
            panic!("{kind}: one tucked order of {landings:?}");
        };
        // Part way, the tuck is no fold.
        let mut partial = tucked.clone();
        partial["angle"] = json!(90.0);
        let refusal = refused(&mut bridge, creased, partial);
        assert_eq!(
            refusal["refusal"]["code"],
            json!("tuck_needs_full_turn"),
            "{kind}: {refusal}"
        );
    }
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

/// A rectangular pocket at the left of a square. The width left between
/// the pocket and the standing boundary controls attachment and clearance.
fn squash_setup(bridge: &mut Bridge, boundary: f64, lift_pocket: bool, angle: u32) -> u32 {
    let root = square(bridge);
    let prep = |kind: &str, a: [f64; 2], b: [f64; 2], moving: [f64; 2]| {
        json!({
            "kind":kind, "line":{"via":"free","through":[a,b]}, "moving":moving, "seed":{"scope":"all"}
        })
    };
    let pocket = land(
        bridge,
        root,
        prep("valley", [0.2, 0.0], [0.2, 1.0], [0.1, 0.8]),
    );
    let pocket = land(
        bridge,
        pocket,
        prep("mountain", [0.21, 0.5], [0.99, 0.5], [0.5, 0.1]),
    );
    let moving = [
        if lift_pocket {
            0.43
        } else {
            (1.0 + boundary) / 2.0
        },
        0.77,
    ];
    let mut wall = prep("valley", [boundary, 0.6], [boundary, 0.9], moving);
    wall["angle"] = json!(angle);
    wall["on"] = json!([0.43, 0.77]);
    land(bridge, pocket, wall)
}

#[test]
fn a_squash_on_a_standing_plane_keeps_the_base_and_replays() {
    for lift in [true, false] {
        let mut b = Bridge::new();
        let p = squash_setup(&mut b, 0.96, lift, 90);
        let s = json!({"kind":"squash","flap":[0.1,0.9],"direction":"valley","plane":{"on":[0.1,0.9],"seen":"back"}});
        let result = applied(&mut b, p, s.clone());
        assert!(result.summary.spatial);
        assert_eq!(result.summary.open, b.summary(p).unwrap().open);
        let parent = b.poses(p).unwrap();
        let child = b.poses(result.state).unwrap();
        let Some(oristudio_fold_wasm::compound::CompoundStepReport::Vertex(report)) =
            &result.compound
        else {
            panic!("expected a squash report");
        };
        for id in report.fold.blocks.iter().flatten().chain(
            report
                .motion
                .legs
                .iter()
                .flat_map(|leg| &leg.groups)
                .flat_map(|group| &group.faces),
        ) {
            assert!(child.faces.iter().any(|face| face.id == *id));
        }
        for edge in &report.fold.created {
            assert!(child.creases.iter().any(|crease| crease.id == *edge));
        }
        for wall in parent.faces.iter().filter(|f| {
            f.ring
                .iter()
                .all(|v| parent.sheet_points[v.0 as usize].x >= 0.96 - 1e-8)
        }) {
            let after = child.faces.iter().find(|f| f.id == wall.id).unwrap();
            assert!(
                wall.pose.distance_on(
                    &after.pose,
                    wall.ring.iter().map(|v| {
                        let p = parent.sheet_points[v.0 as usize];
                        [p.x, p.y]
                    })
                ) < 1e-9
            );
        }
        let tried = oristudio_fold_wasm::ops_squash_family::Pending::new()
            .try_fold(&mut b, p, &op(s.clone()), &Choices::default())
            .unwrap();
        let Outcome::Ok(oristudio_fold_wasm::ops_squash_family::VertexTried::Landed(tried)) = tried
        else {
            panic!("expected the family call to land");
        };
        let replay = applied(&mut b, p, s);
        assert_eq!(result.compound, tried.compound);
        assert_eq!(keys(&b, result.state), keys(&b, tried.state));
        assert_eq!(keys(&b, result.state), keys(&b, replay.state));
    }
}

#[test]
fn a_spatial_squash_identifies_the_wall_that_holds_or_obstructs_it() {
    for (boundary, angle, code) in [
        (0.65, 90, "fold_paper_held"),
        (0.71, 105, "squash_clearance"),
    ] {
        let mut b = Bridge::new();
        let p = squash_setup(&mut b, boundary, true, angle);
        let s = json!({"kind":"squash","flap":[0.1,0.9],"direction":"valley","plane":{"on":[0.1,0.9],"seen":"back"}});
        let reached = refused(&mut b, p, s.clone());
        assert_eq!(reached["refusal"]["code"], code, "{boundary}: {reached}");
        assert_eq!(reached["faces"].as_array().unwrap().len(), 2);
        let ask = serde_json::to_value(
            b.compound_analysis(p, &op(s.clone()), &Choices::default())
                .unwrap(),
        )
        .unwrap();
        let order = serde_json::to_value(
            b.order_selection(p, &op(s), &Choices::default(), &OrderQuery::default())
                .unwrap(),
        )
        .unwrap();
        assert_eq!(ask["refusal"], reached["refusal"]);
        assert_eq!(order["refusal"], reached["refusal"]);
    }
}

/// Check the blocked fixture independently of the motion solver's clearance test.
/// A moving wall crosses the interior of the base in the flat solver's closing
/// motion even though the starting and final panels fit beside the base.
#[test]
fn the_obstructed_squash_crosses_standing_paper_during_its_close() {
    use oristudio_fold::{
        Direction, Squash, VertexChoices, VertexOutcome, reversal::StateRef, spatial::UpSide,
    };
    use oristudio_geometry::convex;

    let mut bridge = Bridge::new();
    let handle = squash_setup(&mut bridge, 0.71, true, 105);
    let StateRef::Spatial(parent) = bridge.state(handle).unwrap() else {
        panic!("expected a standing model")
    };
    let at = [0.1, 0.9];
    let patch = parent.compound_plane(at, UpSide::Back).unwrap();
    let op = Squash {
        flap: at,
        target: None,
        direction: Direction::Valley,
        hinge: None,
        opening: None,
    };
    let VertexOutcome::Landed(folded) =
        patch.flat().squash(&op, &VertexChoices::default()).unwrap()
    else {
        panic!("the unobstructed patch must have one landing")
    };
    let frame = parent
        .plane_view_of(parent.face_at(at).unwrap())
        .unwrap()
        .frame();
    let close = folded.report.motion.legs.last().unwrap();
    let crosses = |share: f64| {
        for (i, wall) in parent
            .parts()
            .faces
            .iter()
            .enumerate()
            .filter(|(_, f)| patch.flat().face(f.id).is_none())
        {
            let boundary: Vec<_> = wall
                .ring
                .iter()
                .map(|v| parent.parts().vertices[v.0 as usize])
                .collect();
            let local = parent.poses()[i].inverse();
            for group in &close.groups {
                for id in &group.faces {
                    let face = folded.state.face(*id).unwrap();
                    let iso = folded.state.isometry(*id).unwrap();
                    let corners: Vec<_> = face
                        .ring
                        .iter()
                        .map(|v| {
                            let xy = iso.apply(folded.state.vertices()[v.0 as usize]);
                            let [u, v, h] = group.pose(xy, share);
                            let base = frame.to_3d([u, v]);
                            local.apply(std::array::from_fn(|k| base[k] + h * frame.up[k]))
                        })
                        .collect();
                    for (j, a) in corners.iter().enumerate() {
                        let b = corners[(j + 1) % corners.len()];
                        if a[2] * b[2] >= -1e-10 {
                            continue;
                        }
                        let t = a[2] / (a[2] - b[2]);
                        let hit = [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
                        if convex::contains_point(&boundary, hit, 1e-6) {
                            return true;
                        }
                    }
                }
            }
        }
        false
    };
    assert!(!crosses(0.0));
    assert!(crosses(0.625));
    assert!(!crosses(1.0));
}
