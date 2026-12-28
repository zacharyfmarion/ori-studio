//! A tool's preview queries and axiom lines on 3D parents through the
//! bridge, natively (`implementation-plans/fold-3d-folds.md`, the Phase 2
//! checklist's "Tucks and axiom lines on 3D parents, on the plane view; the
//! Precrease tool's preview queries (analyse, action, depth choices,
//! cross-section) routed on 3D parents, with their wire shapes"), with ops
//! spelled as the document stores them and read as the bridge reads one
//! from JavaScript (`keys::op_from_json`).
//!
//! What holds, on the square with its right half standing at 90°:
//!
//! - a precrease's and a valley's analysis answers on the plane of the op's
//!   reference face, with that plane, its frame and the paper it carries
//!   off it, and is what the op landed reports; a precrease of part of its
//!   line answers what it marks;
//! - its picture is drawn in that plane, seen from the reference face's
//!   front (`action`) or either side (`plane_action`), the direction as seen
//!   flipping with the side, a pinch drawn along the pinch alone;
//! - its depth picks are the plane's stack at the pick;
//! - a plane's cross-section, and an axiom's candidates in a plane, answer
//!   in that plane's frame; an axiom fold with its root stored lands what
//!   the free fold along the same line lands, and a feature it carries must
//!   move;
//! - a pick off the plane is `not_in_plane`; a compound fold needs flat
//!   paper; a step that moves no paper, a flat state asked a plane's
//!   question, and an `on` inside no face are the caller's mistakes.

#![cfg(not(target_arch = "wasm32"))]

use oristudio_fold::FoldParent;
use oristudio_fold::reversal::StateRef;
use oristudio_fold_wasm::bridge::Bridge;
use oristudio_fold_wasm::keys::op_from_json;
use oristudio_fold_wasm::wire::{BridgeError, Choices, LineInput, Op, Outcome, Paper, PaperSide};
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

fn applied(bridge: &mut Bridge, state: u32, step: &Value, choices: &Choices) -> Value {
    json_of(
        &bridge
            .apply(state, &op(step.clone()), choices)
            .unwrap_or_else(|e| panic!("{step}: {e}")),
    )
}

fn land(bridge: &mut Bridge, state: u32, step: &Value, choices: &Choices) -> u32 {
    let landed = applied(bridge, state, step, choices);
    assert_eq!(landed["status"], json!("ok"), "{step}: {landed}");
    landed["state"]
        .as_u64()
        .and_then(|s| u32::try_from(s).ok())
        .unwrap_or_else(|| panic!("{landed}"))
}

fn keys(bridge: &Bridge, state: u32) -> Vec<String> {
    let mut keys = bridge
        .canonical_keys(state)
        .unwrap_or_else(|e| panic!("{e}"));
    keys.sort_unstable();
    keys
}

/// A point of the standing half, naming its plane.
const STANDING: [f64; 2] = [0.75, 0.5];

/// The square with its right half standing at 90°, a valley.
fn raised(bridge: &mut Bridge) -> (u32, u32) {
    let sheet = square(bridge);
    let raised = land(
        bridge,
        sheet,
        &json!({
            "kind": "valley",
            "line": { "via": "free", "through": [[0.5, 0.0], [0.5, 1.0]] },
            "moving": [0.75, 0.5],
            "seed": { "scope": "all" },
            "landing": { "kind": "outer" },
            "angle": 90.0,
            "on": STANDING
        }),
        &Choices::default(),
    );
    (sheet, raised)
}

/// A fold of `kind` along the sheet line x = `x`, the side at `moving`
/// moving, read on the face at `on`.
fn along_x(kind: &str, x: f64, moving: [f64; 2], on: [f64; 2]) -> Value {
    let mut step = json!({
        "kind": kind,
        "line": { "via": "free", "through": [[x, 0.0], [x, 1.0]] },
        "moving": moving,
        "seed": { "scope": "all" },
        "on": on
    });
    if kind == "precrease" {
        step["direction"] = json!("valley");
    } else {
        step["landing"] = json!({ "kind": "outer" });
    }
    step
}

fn with(mut step: Value, extra: Value) -> Value {
    if let (Some(step), Some(extra)) = (step.as_object_mut(), extra.as_object()) {
        step.extend(extra.clone());
    }
    step
}

fn analyse(bridge: &Bridge, state: u32, step: &Value) -> Value {
    json_of(
        &bridge
            .analyse(state, &op(step.clone()), &Choices::default())
            .unwrap_or_else(|e| panic!("{step}: {e}")),
    )
}

fn act(bridge: &Bridge, state: u32, step: &Value, seen: Option<PaperSide>) -> Value {
    let op = op(step.clone());
    let none = Choices::default();
    json_of(
        &match seen {
            None => bridge.action(state, &op, &none),
            Some(seen) => bridge.plane_action(state, &op, &none, seen),
        }
        .unwrap_or_else(|e| panic!("{step}: {e}")),
    )
}

/// The plane index of the face at `on` on the 3D state `state`.
fn plane_at(bridge: &Bridge, state: u32, on: [f64; 2]) -> usize {
    let StateRef::Spatial(spatial) = bridge.state(state).unwrap_or_else(|e| panic!("{e}")) else {
        panic!("flat");
    };
    let id = spatial.face_at(on).unwrap_or_else(|| panic!("{on:?}"));
    let f = spatial.face_position(id).unwrap_or_else(|| panic!("{id}"));
    spatial.plane_of()[f]
}

/// The image in the plane of the face at `on` of a sheet point.
fn image(bridge: &Bridge, state: u32, on: [f64; 2], p: [f64; 2]) -> [f64; 2] {
    let StateRef::Spatial(spatial) = bridge.state(state).unwrap_or_else(|e| panic!("{e}")) else {
        panic!("flat");
    };
    FoldParent::Spatial(spatial)
        .plane_image(on, p)
        .unwrap_or_else(|e| panic!("{p:?}: {e}"))
}

#[test]
fn a_3d_parents_analysis_and_picture_answer_on_the_plane_of_the_ops_reference_face() {
    let mut bridge = Bridge::new();
    let (_, raised) = raised(&mut bridge);
    let plane = plane_at(&bridge, raised, STANDING);
    assert_ne!(
        plane,
        plane_at(&bridge, raised, [0.25, 0.5]),
        "the half stands"
    );
    for kind in ["precrease", "valley"] {
        let step = along_x(kind, 0.8, [0.9, 0.5], STANDING);
        let analysed = analyse(&bridge, raised, &step);
        assert_eq!(analysed["status"], json!("ok"), "{kind}: {analysed}");
        assert_eq!(analysed["spatial"]["plane"], json!(plane), "{kind}");
        assert_eq!(analysed["spatial"]["carried"], json!([]), "{kind}");
        assert!(analysed["spatial"]["frame"]["up"].is_array(), "{kind}");
        // What the op landed reports.
        let landed = applied(&mut bridge, raised, &step, &Choices::default());
        assert_eq!(landed["status"], json!("ok"), "{kind}: {landed}");
        let report = &landed["spatial"];
        assert_eq!(report["plane"], json!(plane), "{kind}");
        for key in [
            "moving",
            "flaps",
            "picked",
            "added",
            "line",
            "side",
            "direction",
        ] {
            assert_eq!(
                // A report flattens its analysis.
                analysed["analysis"][key],
                report["fold"][key],
                "{kind}: {key}"
            );
        }
        // Its picture, from the front (as `action` asks) and the back.
        let front = act(&bridge, raised, &step, None);
        let asked_front = act(&bridge, raised, &step, Some(PaperSide::Front));
        assert_eq!(front, asked_front, "{kind}: `action` is the front's");
        let back = act(&bridge, raised, &step, Some(PaperSide::Back));
        for side in [&front, &back] {
            assert_eq!(side["status"], json!("ok"), "{kind}: {side}");
            assert_eq!(side["spatial"]["plane"], json!(plane), "{kind}");
            assert_eq!(
                side["action"]["moving"], analysed["analysis"]["moving"],
                "{kind}"
            );
        }
        assert_eq!(front["spatial"]["seen"], json!("front"));
        assert_eq!(back["spatial"]["seen"], json!("back"));
        assert_ne!(
            front["spatial"]["flipped"], back["spatial"]["flipped"],
            "{kind}: one side turns the plane over"
        );
        assert_ne!(
            front["action"]["direction"], back["action"]["direction"],
            "{kind}: the direction as seen"
        );
        let expected = if kind == "precrease" {
            "precrease"
        } else {
            "fold"
        };
        assert_eq!(front["action"]["kind"], json!(expected), "{kind}");
    }

    // A pinch: what it marks, and its picture along the pinch alone.
    let pinch = with(
        along_x("precrease", 0.8, [0.9, 0.5], STANDING),
        json!({ "extent": { "kind": "pinch", "at": { "kind": "point", "at": [0.8, 0.5] }, "length": 0.2 } }),
    );
    let analysed = analyse(&bridge, raised, &pinch);
    assert_eq!(analysed["status"], json!("ok"), "{analysed}");
    assert_eq!(analysed["spatial"]["plane"], json!(plane));
    let drawn = act(&bridge, raised, &pinch, None);
    assert_eq!(drawn["status"], json!("ok"), "{drawn}");
    let line = &drawn["action"]["line"];
    let at = |k: usize, axis: &str| line[k][axis].as_f64().unwrap_or_else(|| panic!("{line}"));
    let length = (at(1, "x") - at(0, "x")).hypot(at(1, "y") - at(0, "y"));
    assert!((length - 0.2).abs() < 1e-6, "the pinch's line: {line}");

    // On the table, x = 0.25 folded over carries the standing half.
    let table = along_x("valley", 0.25, [0.4, 0.5], [0.1, 0.5]);
    let analysed = analyse(&bridge, raised, &table);
    assert_eq!(analysed["status"], json!("ok"), "{analysed}");
    let StateRef::Spatial(spatial) = bridge.state(raised).unwrap_or_else(|e| panic!("{e}")) else {
        panic!("flat");
    };
    let half = spatial
        .face_at(STANDING)
        .unwrap_or_else(|| panic!("a face"));
    assert_eq!(analysed["spatial"]["carried"], json!([half]), "{analysed}");

    // A pick off the plane is `not_in_plane`.
    let off = along_x("valley", 0.8, [0.25, 0.5], STANDING);
    let refused = analyse(&bridge, raised, &off);
    assert_eq!(
        refused["refusal"]["code"],
        json!("not_in_plane"),
        "{refused}"
    );
}

#[test]
fn a_3d_parents_depth_picks_and_section_are_its_planes() {
    let mut bridge = Bridge::new();
    let (sheet, raised) = raised(&mut bridge);
    let plane = plane_at(&bridge, raised, STANDING);
    let step = along_x("precrease", 0.8, [0.9, 0.5], STANDING);
    let picks = json_of(
        &bridge
            .depth_choices(raised, &op(step.clone()), &Choices::default(), [0.9, 0.5])
            .unwrap_or_else(|e| panic!("{e}")),
    );
    assert_eq!(picks["status"], json!("ok"), "{picks}");
    let StateRef::Spatial(spatial) = bridge.state(raised).unwrap_or_else(|e| panic!("{e}")) else {
        panic!("flat");
    };
    let half = spatial
        .face_at(STANDING)
        .unwrap_or_else(|| panic!("a face"));
    assert_eq!(
        picks["choices"].as_array().map(Vec::len),
        Some(1),
        "{picks}"
    );
    assert_eq!(picks["choices"][0]["moving"], json!([half]), "{picks}");

    // The section along x = 0.8 in the plane's frame.
    let (a, b) = (
        image(&bridge, raised, STANDING, [0.8, 0.0]),
        image(&bridge, raised, STANDING, [0.8, 1.0]),
    );
    let line = Line::from_points(a, b).unwrap_or_else(|| panic!("a line"));
    let moving = image(&bridge, raised, STANDING, [0.9, 0.5]);
    let side = oristudio_fold::Side::of_point(&line, moving).unwrap_or_else(|| panic!("a side"));
    let sectioned = json_of(
        &bridge
            .plane_cross_section(raised, STANDING, &line, side, PaperSide::Front)
            .unwrap_or_else(|e| panic!("{e}")),
    );
    assert_eq!(sectioned["status"], json!("ok"), "{sectioned}");
    assert_eq!(sectioned["spatial"]["plane"], json!(plane));
    assert_eq!(sectioned["section"]["layers"], json!(1), "{sectioned}");
    assert_eq!(
        sectioned["section"]["rows"][0]["faces"],
        json!([half]),
        "{sectioned}"
    );
    assert_eq!(sectioned["section"]["joins"], json!([]));
    let engine = spatial
        .plane_cross_section(STANDING, &line, side, oristudio_fold::UpSide::Front)
        .unwrap_or_else(|e| panic!("{e}"));
    assert_eq!(sectioned["section"]["rows"], json_of(&engine)["rows"]);
    // `side` is relative to the normal as given: the same line spelled
    // with its normal reversed, and the side with it, is the same section;
    // the other side is another.
    // As a caller spells it: `Line::new` would turn it back.
    let reversed = Line {
        n: [-line.n[0], -line.n[1]],
        d: -line.d,
    };
    let sectioned_reversed = json_of(
        &bridge
            .plane_cross_section(
                raised,
                STANDING,
                &reversed,
                side.opposite(),
                PaperSide::Front,
            )
            .unwrap_or_else(|e| panic!("{e}")),
    );
    let other_side = json_of(
        &bridge
            .plane_cross_section(raised, STANDING, &line, side.opposite(), PaperSide::Front)
            .unwrap_or_else(|e| panic!("{e}")),
    );
    assert_eq!(sectioned_reversed, sectioned, "the normal reversed");
    assert_ne!(other_side, sectioned, "the other side");

    // A flat state's section is `cross_section`'s; an `on` inside no face
    // names no plane.
    let thrown = bridge
        .plane_cross_section(sheet, STANDING, &line, side, PaperSide::Front)
        .err();
    assert_eq!(
        thrown.as_ref().map(BridgeError::code),
        Some("invalid_input")
    );
    let thrown = bridge
        .plane_cross_section(raised, [1.5, 0.5], &line, side, PaperSide::Front)
        .err();
    assert_eq!(
        thrown.as_ref().map(BridgeError::code),
        Some("invalid_input")
    );
    let thrown = bridge
        .plane_action(sheet, &op(step), &Choices::default(), PaperSide::Front)
        .err();
    assert_eq!(
        thrown.as_ref().map(BridgeError::code),
        Some("invalid_input")
    );
}

#[test]
fn an_axiom_line_on_a_3d_parent_reads_its_plane() {
    let mut bridge = Bridge::new();
    let (sheet, raised) = raised(&mut bridge);
    // O2: the standing half's x = 0.9 carried onto x = 0.7, both in its
    // plane: the fold along x = 0.8.
    let axiom_json = json!({
        "via": "axiom", "axiom": 2,
        "inputs": [{ "kind": "point", "at": [0.9, 0.5] }, { "kind": "point", "at": [0.7, 0.5] }]
    });
    let axiom: LineInput =
        serde_json::from_value(axiom_json.clone()).unwrap_or_else(|e| panic!("{e}"));
    let answered = json_of(
        &bridge
            .plane_axiom_candidates(raised, STANDING, &axiom)
            .unwrap_or_else(|e| panic!("{e}")),
    );
    assert_eq!(answered["status"], json!("ok"), "{answered}");
    assert_eq!(
        answered["plane"],
        json!(plane_at(&bridge, raised, STANDING))
    );
    let candidates = answered["candidates"]
        .as_array()
        .cloned()
        .unwrap_or_default();
    let [candidate] = &candidates[..] else {
        panic!("{answered}");
    };
    let root: Line =
        serde_json::from_value(candidate["line"].clone()).unwrap_or_else(|e| panic!("{e}"));
    let mid = image(&bridge, raised, STANDING, [0.8, 0.5]);
    assert!(root.signed_distance(mid).abs() < 1e-9, "{candidate}");
    let rooted = Choices {
        root: Some(root),
        ..Choices::default()
    };
    // The fold it names lands what the free line through x = 0.8 lands;
    // the axiom's implied side moves, `moving` unstated.
    let by_axiom = json!({
        "kind": "valley",
        "line": axiom_json,
        "seed": { "scope": "all" },
        "landing": { "kind": "outer" },
        "on": STANDING
    });
    let free = along_x("valley", 0.8, [0.9, 0.5], STANDING);
    let (a, b) = (
        land(&mut bridge, raised, &by_axiom, &rooted),
        land(&mut bridge, raised, &free, &Choices::default()),
    );
    assert_eq!(keys(&bridge, a), keys(&bridge, b));
    // Its analysis and picture with the root; with none, `root_missing`.
    let analysed = json_of(
        &bridge
            .analyse(raised, &op(by_axiom.clone()), &rooted)
            .unwrap_or_else(|e| panic!("{e}")),
    );
    assert_eq!(analysed["status"], json!("ok"), "{analysed}");
    let missing = applied(&mut bridge, raised, &by_axiom, &Choices::default());
    assert_eq!(
        missing["refusal"]["code"],
        json!("root_missing"),
        "{missing}"
    );
    // The other side named by `moving` beats the axiom's, as on flat paper:
    // the movers stay, so none is checked, and the fold lands what the free
    // line through x = 0.8 lands moving that side, not the axiom's.
    let swapped = with(by_axiom.clone(), json!({ "moving": [0.6, 0.5] }));
    let other_side = land(&mut bridge, raised, &swapped, &rooted);
    let free_other_side = land(
        &mut bridge,
        raised,
        &along_x("valley", 0.8, [0.6, 0.5], STANDING),
        &Choices::default(),
    );
    assert_eq!(
        keys(&bridge, other_side),
        keys(&bridge, free_other_side),
        "the side `moving` names folds"
    );
    assert_ne!(
        keys(&bridge, other_side),
        keys(&bridge, a),
        "not the axiom's side"
    );
    // An input on the table's paper is on another plane.
    let off: LineInput = serde_json::from_value(json!({
        "via": "axiom", "axiom": 2,
        "inputs": [{ "kind": "point", "at": [0.9, 0.5] }, { "kind": "point", "at": [0.25, 0.5] }]
    }))
    .unwrap_or_else(|e| panic!("{e}"));
    let refused = json_of(
        &bridge
            .plane_axiom_candidates(raised, STANDING, &off)
            .unwrap_or_else(|e| panic!("{e}")),
    );
    assert_eq!(
        refused["refusal"]["code"],
        json!("not_in_plane"),
        "{refused}"
    );
    // A flat state's axioms are `axiom_candidates`'.
    let thrown = bridge.plane_axiom_candidates(sheet, STANDING, &axiom).err();
    assert_eq!(
        thrown.as_ref().map(BridgeError::code),
        Some("invalid_input")
    );
    // A precrease along the axiom line lands as along the free line.
    let precrease = with(
        by_axiom,
        json!({ "kind": "precrease", "direction": "valley" }),
    );
    let precrease = {
        let mut step = precrease;
        if let Some(step) = step.as_object_mut() {
            step.remove("landing");
        }
        step
    };
    let along_free = along_x("precrease", 0.8, [0.9, 0.5], STANDING);
    let (a, b) = (
        land(&mut bridge, raised, &precrease, &rooted),
        land(&mut bridge, raised, &along_free, &Choices::default()),
    );
    assert_eq!(keys(&bridge, a), keys(&bridge, b));
}

/// What an axiom fold carries must move, on a 3D parent as on flat paper
/// (`bridge.rs`'s book): the square folded in half, its top beyond y = 0.8
/// raised to stand at 90°, the stacked corner at (0, 0) folded onto
/// (0.3, 0.3) in the table plane, the top layer only. Named by the top
/// layer's copy it lands; by the bottom layer's, which the fold leaves
/// where it is, it is `mover_stays` to apply, analyse, picture and
/// precrease, naming that point.
#[test]
fn an_axiom_fold_that_leaves_what_it_carries_behind_is_refused() {
    let mut bridge = Bridge::new();
    let sheet = square(&mut bridge);
    let book = land(
        &mut bridge,
        sheet,
        &json!({
            "kind": "valley",
            "line": { "via": "free", "through": [[0.5, 0.0], [0.5, 1.0]] },
            "moving": [0.75, 0.5],
            "seed": { "scope": "all" },
            "landing": { "kind": "outer" }
        }),
        &Choices::default(),
    );
    // On the bottom layer, whose front looks up: a valley turns toward the
    // table plane's up, so the depth pick's one layer is the top one.
    let on = [0.05, 0.05];
    let raised = land(
        &mut bridge,
        book,
        &json!({
            "kind": "valley",
            "line": { "via": "free", "through": [[0.0, 0.8], [0.5, 0.8]] },
            "moving": [0.25, 0.9],
            "seed": { "scope": "all" },
            "landing": { "kind": "outer" },
            "angle": 90.0,
            "on": [0.25, 0.9]
        }),
        &Choices::default(),
    );
    let carry = |kind: &str, p: [f64; 2]| {
        let mut step = json!({
            "kind": kind,
            "line": { "via": "axiom", "axiom": 2, "inputs": [
                { "kind": "point", "at": p }, { "kind": "point", "at": [0.3, 0.3] }
            ] },
            "seed": { "scope": "depth", "at": [0.95, 0.05], "layers": 1 },
            "on": on
        });
        if kind == "precrease" {
            step["direction"] = json!("valley");
        } else {
            step["landing"] = json!({ "kind": "outer" });
        }
        step
    };
    let diagonal = std::f64::consts::FRAC_1_SQRT_2;
    let rooted: Choices = serde_json::from_value(
        json!({ "root": { "n": [diagonal, diagonal], "d": 0.3 * diagonal } }),
    )
    .unwrap_or_else(|e| panic!("{e}"));
    land(&mut bridge, raised, &carry("valley", [1.0, 0.0]), &rooted);
    let stays = json!({ "code": "mover_stays", "point": [0.0, 0.0] });
    for kind in ["valley", "precrease"] {
        let step = carry(kind, [0.0, 0.0]);
        let refused = applied(&mut bridge, raised, &step, &rooted);
        assert_eq!(refused["refusal"], stays, "{kind}: {refused}");
        let analysed = json_of(
            &bridge
                .analyse(raised, &op(step.clone()), &rooted)
                .unwrap_or_else(|e| panic!("{e}")),
        );
        assert_eq!(analysed["refusal"], stays, "{kind}: {analysed}");
        let pictured = json_of(
            &bridge
                .action(raised, &op(step), &rooted)
                .unwrap_or_else(|e| panic!("{e}")),
        );
        assert_eq!(pictured["refusal"], stays, "{kind}: {pictured}");
    }
}

#[test]
fn a_query_a_3d_parent_cannot_answer_is_refused_or_thrown() {
    let mut bridge = Bridge::new();
    let (_, raised) = raised(&mut bridge);
    // A compound fold needs flat paper.
    let reverse = json!({
        "kind": "inside-reverse",
        "line": { "via": "free", "through": [[0.8, 0.0], [0.8, 1.0]] },
        "moving": [0.9, 0.5],
        "seed": { "scope": "all" }
    });
    let refused = analyse(&bridge, raised, &reverse);
    assert_eq!(
        refused["refusal"]["code"],
        json!("placed_parent"),
        "{refused}"
    );
    // A step that moves no paper has nothing to analyse.
    let turn = op(json!({ "kind": "turn", "axis": "vertical" }));
    let thrown = bridge.analyse(raised, &turn, &Choices::default()).err();
    assert_eq!(
        thrown.as_ref().map(BridgeError::code),
        Some("invalid_input")
    );
    // Spelled for flat paper (no `on`): as seen, which 3D paper has not.
    let mut seen = along_x("valley", 0.8, [0.9, 0.5], STANDING);
    if let Some(step) = seen.as_object_mut() {
        step.remove("on");
    }
    let refused = analyse(&bridge, raised, &seen);
    assert_eq!(
        refused["refusal"]["code"],
        json!("placed_parent"),
        "{refused}"
    );
}
