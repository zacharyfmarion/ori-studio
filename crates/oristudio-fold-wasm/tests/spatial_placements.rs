//! The order chooser on a 3D parent through the bridge, natively
//! (`implementation-plans/fold-3d-folds.md`, "Tucks and the order
//! chooser"), with ops spelled as the document stores them and read as the
//! bridge reads one from JavaScript (`keys::op_from_json`).
//!
//! What holds:
//!
//! - a valley folded flat in the table plane beside a raised flap, one
//!   folded flat in a raised plane, and a fold that stands set all the way
//!   beside a raised flap each have two orders, outer first; each order, as
//!   the tool stores it (`orderResolvedStep`: the op at the offered
//!   landing, with the offered completion, none here), lands, lands again
//!   the same, and lands the same when its whole sequence is replayed from
//!   the sheet by a new bridge, as a file is; the two orders differ;
//! - a crease standing at 90° set to 180° lands flat short of a full turn,
//!   and the chooser offers it the orders a flat parent offers the same
//!   crease set from 0°: each lands as stored, again, replayed, and as the
//!   flat parent's state for that order;
//! - short of a full turn otherwise, and for a fold that carries paper off
//!   its plane, the chooser answers one order and nothing to choose; such a
//!   tuck is `tuck_needs_full_turn` and `tuck_needs_flat_landing`;
//! - a tucked landing the chooser would not offer is `placed_parent`: more
//!   than one target, a stored completion, the face the fold folds, a
//!   target it does not list though the tuck itself would land; an empty
//!   list of targets is the caller's mistake; and the chooser refuses an
//!   axiom line on a 3D parent as the fold does (`placed_parent`);
//! - the chooser on a 3D parent refuses a choice the op takes none of
//!   (`unexpected_choice`), as its apply and the flat chooser do.

#![cfg(not(target_arch = "wasm32"))]

use oristudio_fold_wasm::bridge::Bridge;
use oristudio_fold_wasm::keys::op_from_json;
use oristudio_fold_wasm::order_selection::OrderQuery;
use oristudio_fold_wasm::wire::{Choices, Op, Outcome, Paper};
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

fn apply(bridge: &mut Bridge, state: u32, step: &Value, choices: &Choices) -> Value {
    json_of(
        &bridge
            .apply(state, &op(step.clone()), choices)
            .unwrap_or_else(|e| panic!("{step}: {e}")),
    )
}

fn land(bridge: &mut Bridge, state: u32, step: &Value, choices: &Choices) -> u32 {
    let applied = apply(bridge, state, step, choices);
    assert_eq!(applied["status"], json!("ok"), "{step}: {applied}");
    applied["state"]
        .as_u64()
        .and_then(|s| u32::try_from(s).ok())
        .unwrap_or_else(|| panic!("{applied}"))
}

fn refusal_code(bridge: &mut Bridge, state: u32, step: &Value, choices: &Choices) -> Value {
    let applied = apply(bridge, state, step, choices);
    assert_eq!(applied["status"], json!("refused"), "{step}: {applied}");
    applied["refusal"]["code"].clone()
}

fn keys(bridge: &Bridge, state: u32) -> Vec<String> {
    let mut keys = bridge
        .canonical_keys(state)
        .unwrap_or_else(|e| panic!("{e}"));
    keys.sort_unstable();
    keys
}

fn ask(bridge: &mut Bridge, state: u32, step: &Value, index: u64) -> Value {
    json_of(
        &bridge
            .order_selection(
                state,
                &op(step.clone()),
                &Choices::default(),
                &OrderQuery {
                    index,
                    ..Default::default()
                },
            )
            .unwrap_or_else(|e| panic!("{step}: {e}")),
    )
}

/// A fold along the line through `a` and `b`, moving the side `moving` is
/// on, every layer there.
fn along(kind: &str, a: [f64; 2], b: [f64; 2], moving: [f64; 2]) -> Value {
    json!({
        "kind": kind,
        "line": { "via": "free", "through": [a, b] },
        "moving": moving,
        "seed": { "scope": "all" },
        "landing": { "kind": "outer" }
    })
}

fn with(mut step: Value, extra: Value) -> Value {
    if let (Some(step), Some(extra)) = (step.as_object_mut(), extra.as_object()) {
        step.extend(extra.clone());
    }
    step
}

/// The bottom strip, y < 0.35, folded up over the base.
fn strip_up() -> Value {
    along("valley", [0.0, 0.35], [1.0, 0.35], [0.5, 0.1])
}

/// y = 0.8 creased, the top moving.
fn crease_at_08() -> Value {
    json!({
        "kind": "precrease",
        "line": { "via": "free", "through": [[0.0, 0.8], [1.0, 0.8]] },
        "direction": "valley",
        "moving": [0.5, 0.9],
        "seed": { "scope": "all" }
    })
}

/// The stack's bottom, y < 0.45, raised to stand at 90°: a raised flap
/// beside a flat stack of two layers.
fn bottom_raised() -> Value {
    with(
        along("valley", [0.0, 0.45], [1.0, 0.45], [0.5, 0.4]),
        json!({ "angle": 90.0, "on": [0.5, 0.4] }),
    )
}

/// Everything beyond y = 0.5 raised to stand at 90°: a raised plane of two
/// layers.
fn top_raised() -> Value {
    with(
        along("valley", [0.0, 0.5], [1.0, 0.5], [0.5, 0.75]),
        json!({ "angle": 90.0, "on": [0.5, 0.75] }),
    )
}

/// The base's top, y > 0.8, folded flat over the strip, a valley on its
/// front, in its own plane.
fn top_down() -> Value {
    with(
        along("valley", [0.0, 0.8], [1.0, 0.8], [0.5, 0.9]),
        json!({ "on": [0.5, 0.9] }),
    )
}

/// The crease at y = 0.8 set to 180°, turning the top at [0.5, 0.9]: the
/// same fold, as a fold that stands.
fn crease_set_flat() -> Value {
    json!({
        "kind": "valley",
        "line": { "via": "crease", "at": [0.5, 0.8] },
        "moving": [0.5, 0.9],
        "seed": { "scope": "all" },
        "landing": { "kind": "outer" },
        "angle": 180.0,
        "on": [0.5, 0.9]
    })
}

/// The states of `steps` landed one after another from a new sheet, as a
/// replay of a file lands them.
fn replayed(steps: &[(Value, Choices)]) -> (Bridge, u32) {
    let mut bridge = Bridge::new();
    let mut state = square(&mut bridge);
    for (step, choices) in steps {
        state = land(&mut bridge, state, step, choices);
    }
    (bridge, state)
}

/// The chooser's orders for `asked` after `before`: two, outer first; each
/// stored as the tool stores it lands 3D, lands again the same, and lands
/// the same replayed from the sheet; the two differ. The tucked order's
/// op.
fn two_orders_land_as_stored(before: &[Value], asked: &Value, case: &str) -> Value {
    let steps: Vec<(Value, Choices)> = before
        .iter()
        .map(|s| (s.clone(), Choices::default()))
        .collect();
    let (mut bridge, parent) = replayed(&steps);
    assert_eq!(
        json_of(&bridge.summary(parent).unwrap_or_else(|e| panic!("{e}")))["spatial"],
        json!(true),
        "{case}: a 3D parent"
    );
    let mut landed = Vec::new();
    let mut tucked = None;
    for index in 0..2 {
        let chosen = ask(&mut bridge, parent, asked, index);
        assert_eq!(chosen["status"], json!("ok"), "{case}: {chosen}");
        assert_eq!(
            chosen["count"],
            json!({ "orders": 2, "exact": true }),
            "{case}"
        );
        assert_eq!(chosen["index"], json!(index), "{case}");
        assert_eq!(chosen["completion"], Value::Null, "{case}: {chosen}");
        assert!(chosen.get("moving_varies").is_none(), "{case}: {chosen}");
        let landing = chosen["landing"].clone();
        let expected = if index == 0 { "outer" } else { "against" };
        assert_eq!(landing["kind"], json!(expected), "{case}: {chosen}");
        // What the tool stores for the order picked.
        let stored = with(asked.clone(), json!({ "landing": landing }));
        let state = land(&mut bridge, parent, &stored, &Choices::default());
        assert_eq!(
            json_of(&bridge.summary(state).unwrap_or_else(|e| panic!("{e}")))["spatial"],
            json!(true),
            "{case}: lands 3D"
        );
        let again = land(&mut bridge, parent, &stored, &Choices::default());
        assert_eq!(keys(&bridge, state), keys(&bridge, again), "{case}: again");
        let mut sequence = steps.clone();
        sequence.push((stored.clone(), Choices::default()));
        let (fresh, end) = replayed(&sequence);
        assert_eq!(
            keys(&bridge, state),
            keys(&fresh, end),
            "{case}: replayed from the sheet"
        );
        if index == 1 {
            tucked = Some(stored);
        }
        landed.push(keys(&bridge, state));
    }
    assert_ne!(landed[0], landed[1], "{case}: two orders land");
    // Asked again past the end, the last order.
    let past = ask(&mut bridge, parent, asked, 9);
    assert_eq!(past["index"], json!(1), "{case}");
    tucked.unwrap_or_else(|| unreachable!())
}

#[test]
fn a_fold_flat_in_the_table_plane_beside_a_raised_flap_offers_two_orders() {
    let tucked = two_orders_land_as_stored(
        &[strip_up(), bottom_raised()],
        &top_down(),
        "in the table plane",
    );
    // Its target is the strip, which it is tucked under.
    let targets = &tucked["landing"]["targets"];
    assert_eq!(targets.as_array().map(Vec::len), Some(1), "{tucked}");
}

#[test]
fn a_fold_flat_in_a_raised_plane_offers_two_orders() {
    two_orders_land_as_stored(
        &[strip_up(), top_raised()],
        &top_down(),
        "in a raised plane",
    );
}

/// A fold that stands, set all the way from 0°, is a full turn: its orders
/// land as stored, the same as the fold along the line.
#[test]
fn a_fold_that_stands_set_all_the_way_offers_two_orders() {
    let before = [strip_up(), crease_at_08(), bottom_raised()];
    let tucked = two_orders_land_as_stored(&before, &crease_set_flat(), "a fold that stands");
    let steps: Vec<(Value, Choices)> = before
        .iter()
        .map(|s| (s.clone(), Choices::default()))
        .collect();
    let (mut bridge, parent) = replayed(&steps);
    let stood = land(&mut bridge, parent, &tucked, &Choices::default());
    let line = with(top_down(), json!({ "landing": tucked["landing"].clone() }));
    let along_line = land(&mut bridge, parent, &line, &Choices::default());
    assert_eq!(keys(&bridge, stood), keys(&bridge, along_line));
}

/// A crease standing at 90° set to 180° lands flat, short of a full turn
/// (plan, "Tucks and the order chooser"): the chooser offers the orders a
/// flat parent offers the same crease set from 0° (#676), outer and then
/// tucked between the strip and the base, for a valley and a mountain.
/// Each, as the tool stores it, lands flat, lands again the same, lands the
/// same replayed from the sheet as a file is, and lands the flat parent's
/// state for the same order, `fs1` and all; the two differ. Set part way,
/// the chooser has one order and a tuck is no fold.
#[test]
fn a_crease_standing_at_90_set_to_180_offers_the_orders_a_flat_parent_does() {
    for kind in ["valley", "mountain"] {
        let strip = with(strip_up(), json!({ "kind": kind }));
        let raised = with(
            along(kind, [0.0, 0.8], [1.0, 0.8], [0.5, 0.9]),
            json!({ "angle": 90.0, "on": [0.5, 0.9] }),
        );
        let mut creased = crease_at_08();
        creased["direction"] = json!(kind);
        let asked = with(crease_set_flat(), json!({ "kind": kind }));
        let standing: Vec<(Value, Choices)> = [strip.clone(), raised]
            .into_iter()
            .map(|s| (s, Choices::default()))
            .collect();
        let (mut bridge, parent) = replayed(&standing);
        assert_eq!(
            json_of(&bridge.summary(parent).unwrap_or_else(|e| panic!("{e}")))["spatial"],
            json!(true),
            "{kind}: a 3D parent"
        );
        let (mut flat, flat_parent) =
            replayed(&[(strip, Choices::default()), (creased, Choices::default())]);
        let mut landed = Vec::new();
        let mut tucked = None;
        for index in 0..2 {
            let chosen = ask(&mut bridge, parent, &asked, index);
            let on_flat = ask(&mut flat, flat_parent, &asked, index);
            for answer in [&chosen, &on_flat] {
                assert_eq!(answer["status"], json!("ok"), "{kind}: {answer}");
                assert_eq!(
                    answer["count"],
                    json!({ "orders": 2, "exact": true }),
                    "{kind}: {answer}"
                );
                assert_eq!(answer["completion"], Value::Null, "{kind}: {answer}");
                let expected = if index == 0 { "outer" } else { "against" };
                assert_eq!(answer["landing"]["kind"], json!(expected), "{kind}");
                if index == 1 {
                    // Tucked against the strip, sheet y < 0.35, not the
                    // base the top is hinged to (#689's review: the same
                    // state is reached through either).
                    let targets = answer["landing"]["targets"]
                        .as_array()
                        .unwrap_or_else(|| panic!("{kind}: {answer}"));
                    assert_eq!(targets.len(), 1, "{kind}: {answer}");
                    let y = targets[0][1].as_f64().unwrap_or_else(|| panic!("{answer}"));
                    assert!(y < 0.35, "{kind}: tucked against {answer}");
                }
            }
            let stored = with(asked.clone(), json!({ "landing": chosen["landing"] }));
            let state = land(&mut bridge, parent, &stored, &Choices::default());
            assert!(
                json_of(&bridge.summary(state).unwrap_or_else(|e| panic!("{e}")))
                    .get("spatial")
                    .is_none(),
                "{kind}: lands flat"
            );
            let again = land(&mut bridge, parent, &stored, &Choices::default());
            assert_eq!(keys(&bridge, state), keys(&bridge, again), "{kind}: again");
            let mut sequence = standing.clone();
            sequence.push((stored.clone(), Choices::default()));
            let (fresh, end) = replayed(&sequence);
            assert_eq!(
                keys(&bridge, state),
                keys(&fresh, end),
                "{kind}: replayed from the sheet"
            );
            // The flat parent's state for the same order.
            let flat_stored = with(asked.clone(), json!({ "landing": on_flat["landing"] }));
            let flat_state = land(&mut flat, flat_parent, &flat_stored, &Choices::default());
            assert_eq!(
                keys(&bridge, state),
                keys(&flat, flat_state),
                "{kind} {stored}: the flat parent's state"
            );
            if index == 1 {
                tucked = Some(stored);
            }
            landed.push(keys(&bridge, state));
        }
        assert_ne!(landed[0], landed[1], "{kind}: two orders land");

        // Part way, one order, and the tuck is no fold.
        let partial = with(asked.clone(), json!({ "angle": 150.0 }));
        let one = ask(&mut bridge, parent, &partial, 0);
        assert_eq!(one["count"], json!({ "orders": 1, "exact": true }), "{one}");
        assert!(one.get("landing").is_none(), "{kind}: {one}");
        let tucked = tucked.unwrap_or_else(|| unreachable!());
        let short = with(tucked, json!({ "angle": 150.0 }));
        assert_eq!(
            refusal_code(&mut bridge, parent, &short, &Choices::default()),
            json!("tuck_needs_full_turn"),
            "{kind}"
        );
    }
}

/// Short of a full turn the fold does not land; carrying paper off its
/// plane it does not land all its movers there: one order each, nothing to
/// choose, and their tucks are refused with their own codes.
#[test]
fn short_of_flat_or_carrying_paper_off_its_plane_a_fold_has_one_order() {
    let steps = [
        (strip_up(), Choices::default()),
        (bottom_raised(), Choices::default()),
    ];
    let (mut bridge, parent) = replayed(&steps);
    let short = with(top_down(), json!({ "angle": 90.0 }));
    let one = ask(&mut bridge, parent, &short, 0);
    assert_eq!(one["status"], json!("ok"), "{one}");
    assert_eq!(one["count"], json!({ "orders": 1, "exact": true }));
    assert!(
        one.get("landing").is_none() && one.get("searching").is_none(),
        "{one}"
    );
    let tuck = with(
        short,
        json!({ "landing": { "kind": "against", "targets": [[0.5, 0.05]] } }),
    );
    assert_eq!(
        refusal_code(&mut bridge, parent, &tuck, &Choices::default()),
        json!("tuck_needs_full_turn")
    );

    // The square's right half standing at 90°; the table's paper between
    // x = 0.25 and 0.5 folded over carries it.
    let mut bridge = Bridge::new();
    let sheet = square(&mut bridge);
    let book = with(
        along("valley", [0.5, 0.0], [0.5, 1.0], [0.75, 0.5]),
        json!({ "angle": 90.0, "on": [0.75, 0.5] }),
    );
    let raised = land(&mut bridge, sheet, &book, &Choices::default());
    let carrying = with(
        along("valley", [0.25, 0.0], [0.25, 1.0], [0.4, 0.5]),
        json!({ "on": [0.4, 0.5] }),
    );
    let one = ask(&mut bridge, raised, &carrying, 0);
    assert_eq!(one["status"], json!("ok"), "{one}");
    assert_eq!(one["count"], json!({ "orders": 1, "exact": true }));
    assert!(one.get("landing").is_none(), "{one}");
    let tuck = with(
        carrying,
        json!({ "landing": { "kind": "against", "targets": [[0.1, 0.5]] } }),
    );
    assert_eq!(
        refusal_code(&mut bridge, raised, &tuck, &Choices::default()),
        json!("tuck_needs_flat_landing")
    );
}

/// A tucked landing the chooser would not offer needs the plane view's
/// picks: `placed_parent`.
#[test]
fn a_tucked_landing_the_chooser_would_not_offer_is_refused() {
    let steps = [
        (strip_up(), Choices::default()),
        (bottom_raised(), Choices::default()),
    ];
    let (mut bridge, parent) = replayed(&steps);
    let against = |targets: Value| {
        with(
            top_down(),
            json!({ "landing": { "kind": "against", "targets": targets } }),
        )
    };
    let none = Choices::default();
    // Offered: one target, the strip.
    land(&mut bridge, parent, &against(json!([[0.5, 0.05]])), &none);
    // Two targets are the compound tuck's, on flat paper only.
    assert_eq!(
        refusal_code(
            &mut bridge,
            parent,
            &against(json!([[0.5, 0.05], [0.5, 0.6]])),
            &none
        ),
        json!("placed_parent")
    );
    // The chooser offers no completion here.
    let completion: Choices = serde_json::from_value(json!({
        "completion": { "faces": [[0.5, 0.05], [0.5, 0.6]], "orders": [[0, 1, 1]] }
    }))
    .unwrap_or_else(|e| panic!("{e}"));
    assert_eq!(
        refusal_code(
            &mut bridge,
            parent,
            &against(json!([[0.5, 0.05]])),
            &completion
        ),
        json!("placed_parent")
    );
    // Under the base's own part that stays, the face the fold folds: no
    // target the chooser lists, and the tuck lands the mountain's state, no
    // order of the valley. Either rule alone refuses it; the corner below
    // has the listing rule alone.
    assert_eq!(
        refusal_code(&mut bridge, parent, &against(json!([[0.5, 0.6]])), &none),
        json!("placed_parent")
    );
    // No target at all is the caller's mistake.
    let thrown = bridge.apply(parent, &op(against(json!([]))), &none).err();
    assert_eq!(thrown.as_ref().map(|e| e.code()), Some("invalid_input"));
    // An axiom line needs the plane view's landmarks: the chooser refuses
    // it as the fold does.
    let axiom = json!({
        "kind": "valley",
        "line": { "via": "axiom", "axiom": 1, "inputs": [
            { "kind": "point", "at": [0.0, 0.8] }, { "kind": "point", "at": [1.0, 0.8] }
        ] },
        "moving": [0.5, 0.9],
        "seed": { "scope": "all" },
        "landing": { "kind": "outer" },
        "on": [0.5, 0.9]
    });
    let chosen = ask(&mut bridge, parent, &axiom, 0);
    assert_eq!(chosen["status"], json!("refused"), "{chosen}");
    assert_eq!(
        chosen["refusal"]["code"],
        json!("placed_parent"),
        "{chosen}"
    );
}

/// The top-right corner folded over beside the raised flap lands on the
/// base alone: the chooser offers its outer landing alone, and a tuck under
/// the strip, which it does not reach, is no order it offers, though the
/// tuck itself would land: `placed_parent`.
#[test]
fn a_tuck_against_paper_the_fold_does_not_reach_is_refused() {
    let steps = [
        (strip_up(), Choices::default()),
        (bottom_raised(), Choices::default()),
    ];
    let (mut bridge, parent) = replayed(&steps);
    let corner = with(
        along("valley", [0.8, 1.0], [1.0, 0.8], [0.95, 0.95]),
        json!({ "on": [0.95, 0.95] }),
    );
    let chosen = ask(&mut bridge, parent, &corner, 0);
    assert_eq!(chosen["status"], json!("ok"), "{chosen}");
    assert_eq!(
        chosen["count"],
        json!({ "orders": 1, "exact": true }),
        "{chosen}"
    );
    assert_eq!(chosen["landing"], json!({ "kind": "outer" }), "{chosen}");
    land(&mut bridge, parent, &corner, &Choices::default());
    let against = with(
        corner,
        json!({ "landing": { "kind": "against", "targets": [[0.5, 0.05]] } }),
    );
    assert_eq!(
        refusal_code(&mut bridge, parent, &against, &Choices::default()),
        json!("placed_parent")
    );
}

/// A choice the op takes none of is refused before anything resolves, by
/// the chooser on a 3D parent as by its apply and by the flat chooser.
#[test]
fn the_chooser_on_a_3d_parent_refuses_a_choice_the_op_takes_none_of() {
    let pocket: Choices = serde_json::from_value(json!({ "pocket": [[0.5, 0.9], [0.5, 0.6]] }))
        .unwrap_or_else(|e| panic!("{e}"));
    let asked = |bridge: &mut Bridge, state: u32, step: &Value| {
        json_of(
            &bridge
                .order_selection(state, &op(step.clone()), &pocket, &OrderQuery::default())
                .unwrap_or_else(|e| panic!("{step}: {e}")),
        )
    };
    let steps = [
        (strip_up(), Choices::default()),
        (bottom_raised(), Choices::default()),
    ];
    let (mut bridge, parent) = replayed(&steps);
    let chosen = asked(&mut bridge, parent, &top_down());
    assert_eq!(chosen["status"], json!("refused"), "{chosen}");
    assert_eq!(chosen["refusal"]["code"], json!("unexpected_choice"));
    assert_eq!(
        refusal_code(&mut bridge, parent, &top_down(), &pocket),
        json!("unexpected_choice")
    );
    // The flat chooser, the same fold on the strip folded up.
    let (mut flat, strip) = replayed(&steps[..1]);
    let chosen = asked(
        &mut flat,
        strip,
        &along("valley", [0.0, 0.8], [1.0, 0.8], [0.5, 0.9]),
    );
    assert_eq!(chosen["refusal"]["code"], json!("unexpected_choice"));
}
