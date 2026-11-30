//! A precrease through chosen layers through the bridge, natively, in the
//! document's own shapes: `layers: 'chosen'` creases only the layers the
//! seed names, whole or partial, and `analyse`, `action`, `apply` and
//! `depth_choices` all answer it as one; without the key a precrease is
//! today's.

#![cfg(not(target_arch = "wasm32"))]

use oristudio_fold_wasm::bridge::Bridge;
use oristudio_fold_wasm::wire::{Choices, Op, Outcome, Paper};
use serde::Serialize;
use serde_json::{Value, json};

fn op(value: Value) -> Op {
    serde_json::from_value(value.clone()).unwrap_or_else(|e| panic!("op {value}: {e}"))
}

fn json_of(value: &impl Serialize) -> Value {
    serde_json::to_value(value).unwrap_or_else(|e| panic!("{e}"))
}

/// The square folded right over left along x = ½: two layers joined at the
/// bend, the top one the sheet's right half.
fn book(bridge: &mut Bridge) -> u32 {
    let paper: Paper =
        serde_json::from_value(json!({ "shape": { "kind": "square" }, "startSide": "front" }))
            .unwrap_or_else(|e| panic!("{e}"));
    let flat = match bridge.sheet(&paper) {
        Outcome::Ok(made) => made.state,
        Outcome::Refused(r) => panic!("{:?}", r.refusal),
    };
    let fold = json!({
        "kind": "valley",
        "line": { "via": "free", "through": [[0.5, 0.0], [0.5, 1.0]] },
        "moving": [0.9, 0.5],
        "seed": { "scope": "all" }
    });
    land(bridge, flat, fold).0
}

/// A precrease of the book along x = ¼, the bend's side moving, through the
/// top layer: chosen or carried.
fn top_layer(chosen: bool) -> Value {
    let mut step = json!({
        "kind": "precrease",
        "line": { "via": "free", "through": [[0.25, 0.1], [0.25, 0.9]] },
        "direction": "valley",
        "seed": { "scope": "flaps", "at": [[0.6, 0.5]] }
    });
    if chosen {
        step["layers"] = json!("chosen");
    }
    step
}

fn land(bridge: &mut Bridge, state: u32, step: Value) -> (u32, Value) {
    match bridge.apply(state, &op(step.clone()), &Choices::default()) {
        Ok(Outcome::Ok(applied)) => (applied.state, json_of(&applied)),
        Ok(Outcome::Refused(r)) => panic!("{step} refused: {}", json_of(&r)),
        Err(e) => panic!("{step}: {e}"),
    }
}

#[test]
fn chosen_layers_crease_only_the_top_layer() {
    let mut bridge = Bridge::new();
    let book = book(&mut bridge);

    let (_, carried) = land(&mut bridge, book, top_layer(false));
    assert_eq!(carried["report"]["split"], 2);
    assert_eq!(carried["summary"]["creases"]["flat"], 2);

    let (chosen, applied) = land(&mut bridge, book, top_layer(true));
    assert_eq!(applied["report"]["split"], 1);
    assert_eq!(applied["summary"]["creases"]["flat"], 1);
    let moving = applied["report"]["moving"].clone();
    assert_eq!(moving.as_array().map(Vec::len), Some(1), "{applied}");

    // The preview says the same before anything lands.
    let analysed = match bridge.analyse(book, &op(top_layer(true)), &Choices::default()) {
        Ok(Outcome::Ok(analysed)) => json_of(&analysed),
        other => panic!("{other:?}"),
    };
    assert_eq!(analysed["analysis"]["moving"], moving);
    let acted = match bridge.action(book, &op(top_layer(true)), &Choices::default()) {
        Ok(Outcome::Ok(acted)) => json_of(&acted),
        other => panic!("{other:?}"),
    };
    assert_eq!(acted["action"]["kind"], "precrease");
    assert_eq!(acted["action"]["moving"], moving);
    // And the landed step's picture, as the Diagram reads it.
    let step = json_of(&bridge.step_action(chosen).unwrap_or_else(|e| panic!("{e}")));
    assert_eq!(step["action"]["moving"], moving);
}

#[test]
fn a_partial_chosen_precrease_marks_only_its_layers() {
    let mut bridge = Bridge::new();
    let book = book(&mut bridge);
    let mut step = top_layer(true);
    step["extent"] = json!({
        "kind": "pinch",
        "at": { "kind": "point", "at": [0.25, 0.5] },
        "length": 0.1
    });
    let (_, applied) = land(&mut bridge, book, step);
    assert_eq!(applied["summary"]["crease_marks"], 1);
    assert_eq!(applied["summary"]["creases"]["flat"], 0);
}

#[test]
fn depth_choices_of_a_chosen_precrease_take_layers_one_by_one() {
    let mut bridge = Bridge::new();
    let book = book(&mut bridge);
    let chosen =
        match bridge.depth_choices(book, &op(top_layer(true)), &Choices::default(), [0.6, 0.5]) {
            Ok(Outcome::Ok(chosen)) => json_of(&chosen),
            other => panic!("{other:?}"),
        };
    let choices = chosen["choices"].as_array().cloned().unwrap_or_default();
    assert_eq!(choices.len(), 2, "{chosen}");
    assert_eq!(choices[0]["moving"].as_array().map(Vec::len), Some(1));
    assert_eq!(choices[1]["moving"].as_array().map(Vec::len), Some(2));
    // Carried, the bend takes the bottom layer with the top one at once.
    let carried =
        match bridge.depth_choices(book, &op(top_layer(false)), &Choices::default(), [0.6, 0.5]) {
            Ok(Outcome::Ok(carried)) => json_of(&carried),
            other => panic!("{other:?}"),
        };
    assert_eq!(
        carried["choices"].as_array().map(Vec::len),
        Some(1),
        "{carried}"
    );
}

#[test]
fn layer_groups_name_what_each_pick_creases_and_the_fold_that_joins_it() {
    let mut bridge = Bridge::new();
    // The book along x = ¼: two layers joined only at the bend, off the line.
    let book = book(&mut bridge);
    let grouped = match bridge.chosen_layer_groups(book, &op(top_layer(false)), &Choices::default())
    {
        Ok(Outcome::Ok(grouped)) => json_of(&grouped),
        other => panic!("{other:?}"),
    };
    let groups = grouped["groups"].as_array().cloned().unwrap_or_default();
    assert_eq!(groups.len(), 2, "{grouped}");
    assert!(
        groups
            .iter()
            .all(|g| g["faces"].as_array().map(Vec::len) == Some(1))
    );
    assert!(groups.iter().all(|g| g["joins"] == json!([])));

    // The square on its diagonal, its corner (0, 0) folded over onto (1, 1),
    // precreased bringing that corner onto the centre: the corner's two
    // layers are one group, joined by the diagonal.
    let paper: Paper =
        serde_json::from_value(json!({ "shape": { "kind": "square" }, "startSide": "front" }))
            .unwrap_or_else(|e| panic!("{e}"));
    let flat = match bridge.sheet(&paper) {
        Outcome::Ok(made) => made.state,
        Outcome::Refused(r) => panic!("{:?}", r.refusal),
    };
    let valley = |through: Value, moving: Value| json!({ "kind": "valley", "line": { "via": "free", "through": through }, "moving": moving, "seed": { "scope": "all" } });
    let (triangle, _) = land(
        &mut bridge,
        flat,
        valley(json!([[0, 0], [1, 1]]), json!([0.2, 0.8])),
    );
    let (half, _) = land(
        &mut bridge,
        triangle,
        valley(json!([[1, 0], [0.5, 0.5]]), json!([0.3, 0.1])),
    );
    let corner = json!({
        "kind": "precrease",
        "line": { "via": "free", "through": [[1, 0.5], [0.75, 0.75]] },
        "direction": "valley",
        "moving": [0.95, 0.9],
        "seed": { "scope": "all" }
    });
    let grouped = match bridge.chosen_layer_groups(half, &op(corner), &Choices::default()) {
        Ok(Outcome::Ok(grouped)) => json_of(&grouped),
        other => panic!("{other:?}"),
    };
    let groups = grouped["groups"].as_array().cloned().unwrap_or_default();
    let joined: Vec<&Value> = groups.iter().filter(|g| g["joins"] != json!([])).collect();
    assert!(!joined.is_empty(), "{grouped}");
    for group in joined {
        assert_eq!(group["faces"].as_array().map(Vec::len), Some(2), "{group}");
        for join in group["joins"].as_array().cloned().unwrap_or_default() {
            for end in join["sheet"].as_array().cloned().unwrap_or_default() {
                let (x, y) = (
                    end[0].as_f64().unwrap_or(f64::NAN),
                    end[1].as_f64().unwrap_or(f64::NAN),
                );
                assert!((x - y).abs() < 1e-9, "a diagonal's end: {join}");
            }
            assert!(
                join["from"]["x"].is_number() && join["to"]["y"].is_number(),
                "{join}"
            );
        }
    }
}

#[test]
fn a_layers_kind_the_bridge_does_not_know_is_the_callers_mistake() {
    let mut step = top_layer(true);
    step["layers"] = json!("every");
    assert!(serde_json::from_value::<Op>(step).is_err());
}

#[test]
fn a_section_row_names_its_layer_and_whether_the_line_crosses_it() {
    let mut bridge = Bridge::new();
    let book = book(&mut bridge);
    let line: oristudio_geometry::Line =
        serde_json::from_value(json!({ "n": [1.0, 0.0], "d": 0.25 }))
            .unwrap_or_else(|e| panic!("{e}"));
    let side = serde_json::from_value(json!("positive")).unwrap_or_else(|e| panic!("{e}"));
    let section = match bridge.cross_section(book, &line, side) {
        Ok(Outcome::Ok(section)) => json_of(&section),
        other => panic!("{other:?}"),
    };
    let rows = section["section"]["rows"]
        .as_array()
        .cloned()
        .unwrap_or_default();
    assert_eq!(rows.len(), 2, "{section}");
    for row in &rows {
        assert_eq!(row["crossed"], true);
        assert_eq!(row["witness"].as_array().map(Vec::len), Some(2));
    }
    // Each row's witness, chosen, creases that row.
    for row in &rows {
        let mut step = top_layer(true);
        step["seed"] = json!({ "scope": "flaps", "at": [row["witness"].clone()] });
        let (_, applied) = land(&mut bridge, book, step);
        assert_eq!(applied["report"]["moving"], row["faces"], "{row}");
    }
}
