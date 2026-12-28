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
//! - a tucked landing with more than one target is the compound tuck's
//!   (`placed_parent`); an empty list of targets is the caller's mistake; a
//!   stored completion replays as on flat paper, landing a tuck whose order
//!   it agrees with and `choice_broken` where it contradicts it;
//! - a tuck that leaves a choice of orders is `choice_needed`
//!   (`completion`) until the step stores the order the chooser offered with
//!   it, which then lands, as on flat paper;
//! - a target picked by hand lands as flat paper's tuck lands it, or is
//!   refused with flat paper's code and fixes: the base a crease standing at
//!   90° is hinged to, set to 180°, lands the flat parent's tuck of the same
//!   crease set from 0°; the face the fold folds is `tuck_target_moves`;
//!   paper the block does not reach is `tuck_infeasible`, offering the
//!   targets that take the tuck;
//! - a tool's preview of such a tuck (analyse, action) answers as the tuck
//!   its apply lands, as flat paper's bridge answers a tuck: refused where
//!   the tuck is before it lands, moving what it lands moving;
//! - an axiom line's orders are its free line's, once its root is stored;
//!   with none it is `root_missing`;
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
    // Its tuck against the face it folds is refused as flat paper's tuck
    // refuses it, the target moving, before anything it carries (the
    // engine's `spatial_placements.rs` pins `tuck_needs_flat_landing` for
    // a target that stays).
    let tuck = with(
        carrying,
        json!({ "landing": { "kind": "against", "targets": [[0.1, 0.5]] } }),
    );
    assert_eq!(
        refusal_code(&mut bridge, raised, &tuck, &Choices::default()),
        json!("tuck_target_moves")
    );
}

/// A tucked landing the chooser would not offer: two targets and a stored
/// completion are the compound tuck's (`placed_parent`); a target the fold
/// takes along is refused as flat paper's tuck refuses it; an axiom line's
/// orders are offered on its plane, with its root.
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
    // A stored completion is the order a tuck's choice was made in, which
    // its apply replays as flat paper's does: this tuck has one order, so a
    // stored pair that agrees with it lands it, and one that contradicts it
    // is broken (`choice_broken`), on the 3D parent as on the flat parent
    // the same layers make unraised.
    let (mut flat, strip) = replayed(&[(strip_up(), Choices::default())]);
    let flat_against = with(
        along("valley", [0.0, 0.8], [1.0, 0.8], [0.5, 0.9]),
        json!({ "landing": { "kind": "against", "targets": [[0.5, 0.05]] } }),
    );
    for (orders, answer) in [(json!([[0, 1, 1]]), "ok"), (json!([[0, 1, -1]]), "refused")] {
        let completion: Choices = serde_json::from_value(json!({
            "completion": { "faces": [[0.5, 0.05], [0.5, 0.6]], "orders": orders }
        }))
        .unwrap_or_else(|e| panic!("{e}"));
        let ours = apply(
            &mut bridge,
            parent,
            &against(json!([[0.5, 0.05]])),
            &completion,
        );
        let theirs = apply(&mut flat, strip, &flat_against, &completion);
        assert_eq!(ours["status"], json!(answer), "{orders}: {ours}");
        if answer == "refused" {
            assert_eq!(ours["refusal"]["code"], json!("choice_broken"), "{ours}");
        }
        assert_eq!(ours["status"], theirs["status"], "{orders}: {theirs}");
        assert_eq!(
            ours["refusal"]["code"], theirs["refusal"]["code"],
            "{orders}: {ours} | {theirs}"
        );
    }
    // Under the base's own part that stays, the face the fold folds: the
    // fold takes that face along, so it is no target, as flat paper's tuck
    // of the same fold of the strip folded up says.
    assert_eq!(
        refusal_code(&mut bridge, parent, &against(json!([[0.5, 0.6]])), &none),
        json!("tuck_target_moves")
    );
    let (mut flat, strip) = replayed(&[(strip_up(), Choices::default())]);
    let flat_tuck = with(
        along("valley", [0.0, 0.8], [1.0, 0.8], [0.5, 0.9]),
        json!({ "landing": { "kind": "against", "targets": [[0.5, 0.6]] } }),
    );
    assert_eq!(
        refusal_code(&mut flat, strip, &flat_tuck, &none),
        json!("tuck_target_moves")
    );
    // No target at all is the caller's mistake.
    let thrown = bridge.apply(parent, &op(against(json!([]))), &none).err();
    assert_eq!(thrown.as_ref().map(|e| e.code()), Some("invalid_input"));
    // An axiom line reads its plane: with no root stored it is
    // `root_missing`, as on flat paper; with its root, the chooser offers
    // the orders of the free line through the same points.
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
    assert_eq!(chosen["refusal"]["code"], json!("root_missing"), "{chosen}");
    let root: Choices = serde_json::from_value(json!({ "root": { "n": [0.0, 1.0], "d": 0.8 } }))
        .unwrap_or_else(|e| panic!("{e}"));
    for index in 0..2 {
        let rooted = json_of(
            &bridge
                .order_selection(
                    parent,
                    &op(axiom.clone()),
                    &root,
                    &OrderQuery {
                        index,
                        ..Default::default()
                    },
                )
                .unwrap_or_else(|e| panic!("{e}")),
        );
        let free = ask(&mut bridge, parent, &top_down(), index);
        assert_eq!(rooted["status"], json!("ok"), "{rooted}");
        assert_eq!(rooted["count"], free["count"], "{rooted}");
        assert_eq!(rooted["landing"], free["landing"], "{rooted}");
        // Each, as the tool stores it, lands the free line's state.
        let stored = with(axiom.clone(), json!({ "landing": rooted["landing"] }));
        let by_axiom = land(&mut bridge, parent, &stored, &root);
        let by_line = land(
            &mut bridge,
            parent,
            &with(top_down(), json!({ "landing": free["landing"] })),
            &none,
        );
        assert_eq!(keys(&bridge, by_axiom), keys(&bridge, by_line), "{index}");
    }
}

/// The top-right corner folded over beside the raised flap lands on the
/// base alone: the chooser offers its outer landing alone, and a tuck under
/// the strip, which it does not reach, is refused as flat paper's tuck of
/// the same fold refuses it: `tuck_infeasible`, with no other target the
/// corner lands on to offer.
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
    let refused = apply(&mut bridge, parent, &against, &Choices::default());
    assert_eq!(
        refused["refusal"]["code"],
        json!("tuck_infeasible"),
        "{refused}"
    );
    assert_eq!(refused["refusal"]["placement"], json!("under"), "{refused}");
    assert_eq!(refused["fixes"], json!([]), "{refused}");
    let (mut flat, strip) = replayed(&[(strip_up(), Choices::default())]);
    let on_flat = with(
        along("valley", [0.8, 1.0], [1.0, 0.8], [0.95, 0.95]),
        json!({ "landing": { "kind": "against", "targets": [[0.5, 0.05]] } }),
    );
    let flat_refused = apply(&mut flat, strip, &on_flat, &Choices::default());
    assert_eq!(flat_refused["refusal"]["code"], json!("tuck_infeasible"));
    assert_eq!(flat_refused["fixes"], json!([]));
}

/// A target picked by hand that the chooser does not offer: the crease
/// standing at 90° set to 180°, tucked against the base it is hinged to,
/// turns round the other way and lands; as the tool stores it, it lands
/// again, replayed from the sheet, the flat parent's own tuck of the same
/// crease set from 0° against the base, `fs1` and all; a valley and a
/// mountain alike. A target the block does not reach on a precreased strip
/// is `tuck_infeasible`, offering the target that takes the tuck, as flat
/// paper does, and that fix lands.
#[test]
fn a_target_picked_by_hand_lands_as_on_flat_paper() {
    for kind in ["valley", "mountain"] {
        let strip = with(strip_up(), json!({ "kind": kind }));
        let raised = with(
            along(kind, [0.0, 0.8], [1.0, 0.8], [0.5, 0.9]),
            json!({ "angle": 90.0, "on": [0.5, 0.9] }),
        );
        let mut creased = crease_at_08();
        creased["direction"] = json!(kind);
        let against_base = with(
            crease_set_flat(),
            json!({ "kind": kind, "landing": { "kind": "against", "targets": [[0.5, 0.5]] } }),
        );
        let standing: Vec<(Value, Choices)> = [strip.clone(), raised]
            .into_iter()
            .map(|s| (s, Choices::default()))
            .collect();
        let (mut bridge, parent) = replayed(&standing);
        let chosen = ask(
            &mut bridge,
            parent,
            &with(crease_set_flat(), json!({ "kind": kind })),
            1,
        );
        assert_ne!(
            chosen["landing"]["targets"],
            json!([[0.5, 0.5]]),
            "{kind}: the base is no order"
        );
        let state = land(&mut bridge, parent, &against_base, &Choices::default());
        let again = land(&mut bridge, parent, &against_base, &Choices::default());
        assert_eq!(keys(&bridge, state), keys(&bridge, again), "{kind}: again");
        let mut sequence = standing.clone();
        sequence.push((against_base.clone(), Choices::default()));
        let (fresh, end) = replayed(&sequence);
        assert_eq!(keys(&bridge, state), keys(&fresh, end), "{kind}: replayed");
        let (mut flat, flat_parent) =
            replayed(&[(strip, Choices::default()), (creased, Choices::default())]);
        let flat_state = land(&mut flat, flat_parent, &against_base, &Choices::default());
        assert_eq!(
            keys(&bridge, state),
            keys(&flat, flat_state),
            "{kind}: the flat parent's tuck"
        );
    }

    // The strip up, every layer precreased at y = 0.5, the bottom of the
    // stack raised: the top folded down lands on the strip's end, not its
    // rest (sheet y > 0.2), and a tuck under the rest is refused offering
    // the end, as flat paper offers it.
    let precrease_half = json!({
        "kind": "precrease",
        "line": { "via": "free", "through": [[0.0, 0.5], [1.0, 0.5]] },
        "direction": "valley",
        "moving": [0.5, 0.9],
        "seed": { "scope": "all" }
    });
    let stack_raised = with(
        along("valley", [0.0, 0.4], [1.0, 0.4], [0.5, 0.37]),
        json!({ "angle": 90.0, "on": [0.5, 0.37] }),
    );
    let rest = with(
        top_down(),
        json!({ "landing": { "kind": "against", "targets": [[0.5, 0.28]] } }),
    );
    let (mut bridge, parent) = replayed(&[
        (strip_up(), Choices::default()),
        (precrease_half.clone(), Choices::default()),
        (stack_raised, Choices::default()),
    ]);
    let refused = apply(&mut bridge, parent, &rest, &Choices::default());
    assert_eq!(
        refused["refusal"]["code"],
        json!("tuck_infeasible"),
        "{refused}"
    );
    let fixes = refused["fixes"].as_array().cloned().unwrap_or_default();
    let [fix] = &fixes[..] else {
        panic!("{refused}");
    };
    assert_eq!(fix["fix"], json!("tuck_target"), "{refused}");
    let (mut flat, flat_parent) = replayed(&[
        (strip_up(), Choices::default()),
        (precrease_half, Choices::default()),
    ]);
    let flat_rest = with(
        along("valley", [0.0, 0.8], [1.0, 0.8], [0.5, 0.9]),
        json!({ "landing": { "kind": "against", "targets": [[0.5, 0.28]] } }),
    );
    let flat_refused = apply(&mut flat, flat_parent, &flat_rest, &Choices::default());
    assert_eq!(flat_refused["refusal"]["code"], json!("tuck_infeasible"));
    let flat_fixes = flat_refused["fixes"]
        .as_array()
        .cloned()
        .unwrap_or_default();
    let [flat_fix] = &flat_fixes[..] else {
        panic!("{flat_refused}");
    };
    assert_eq!(flat_fix["face"], fix["face"], "the same face offered");
    let fixed = with(
        top_down(),
        json!({ "landing": { "kind": "against", "targets": [fix["at"].clone()] } }),
    );
    land(&mut bridge, parent, &fixed, &Choices::default());
}

/// A tool's preview of a tuck picked by hand on a 3D parent answers as the
/// tuck its apply lands, as flat paper's bridge answers a tuck
/// (`analyse_tuck_fold`, `tuck_action`), not as the plain fold: the face
/// the fold folds is `tuck_target_moves` to analyse and to picture, as to
/// apply and as on flat paper; the strip, which the tuck lands against, is
/// analysed and pictured with the moving set it lands; two targets are
/// `placed_parent`, as to apply; a stored completion changes no preview, as
/// on flat paper.
#[test]
fn a_tuck_picked_by_hand_is_previewed_as_the_tuck_it_lands() {
    let (mut bridge, parent) = replayed(&[
        (strip_up(), Choices::default()),
        (bottom_raised(), Choices::default()),
    ]);
    let against = |targets: Value| {
        with(
            top_down(),
            json!({ "landing": { "kind": "against", "targets": targets } }),
        )
    };
    let none = Choices::default();
    let previewed = |bridge: &Bridge, step: &Value, choices: &Choices| {
        let op = op(step.clone());
        let analysed = json_of(
            &bridge
                .analyse(parent, &op, choices)
                .unwrap_or_else(|e| panic!("{step}: {e}")),
        );
        let acted = json_of(
            &bridge
                .action(parent, &op, choices)
                .unwrap_or_else(|e| panic!("{step}: {e}")),
        );
        (analysed, acted)
    };

    // The face the fold folds.
    let base = against(json!([[0.5, 0.6]]));
    let (analysed, acted) = previewed(&bridge, &base, &none);
    for answer in [&analysed, &acted] {
        assert_eq!(answer["status"], json!("refused"), "{answer}");
        assert_eq!(
            answer["refusal"]["code"],
            json!("tuck_target_moves"),
            "{answer}"
        );
    }
    assert_eq!(
        refusal_code(&mut bridge, parent, &base, &none),
        json!("tuck_target_moves")
    );
    let (flat, strip) = replayed(&[(strip_up(), Choices::default())]);
    let flat_base = with(
        along("valley", [0.0, 0.8], [1.0, 0.8], [0.5, 0.9]),
        json!({ "landing": { "kind": "against", "targets": [[0.5, 0.6]] } }),
    );
    let flat_analysed = json_of(
        &flat
            .analyse(strip, &op(flat_base), &none)
            .unwrap_or_else(|e| panic!("{e}")),
    );
    assert_eq!(
        flat_analysed["refusal"]["code"],
        json!("tuck_target_moves"),
        "{flat_analysed}"
    );

    // The strip: what the tuck lands moving.
    let strip_tuck = against(json!([[0.5, 0.05]]));
    let (analysed, acted) = previewed(&bridge, &strip_tuck, &none);
    assert_eq!(analysed["status"], json!("ok"), "{analysed}");
    assert_eq!(acted["status"], json!("ok"), "{acted}");
    assert!(
        analysed["analysis"]["moving"]
            .as_array()
            .is_some_and(|moving| !moving.is_empty()),
        "{analysed}"
    );
    let landed = apply(&mut bridge, parent, &strip_tuck, &none);
    assert_eq!(landed["status"], json!("ok"), "{landed}");
    assert_eq!(
        analysed["analysis"]["moving"], landed["spatial"]["fold"]["moving"],
        "{analysed}"
    );
    assert_eq!(acted["action"]["moving"], analysed["analysis"]["moving"]);
    assert_eq!(analysed["spatial"]["plane"], landed["spatial"]["plane"]);

    // What its apply leaves to flat paper: two targets.
    let (analysed, acted) = previewed(&bridge, &against(json!([[0.5, 0.05], [0.5, 0.6]])), &none);
    for answer in [&analysed, &acted] {
        assert_eq!(
            answer["refusal"]["code"],
            json!("placed_parent"),
            "{answer}"
        );
    }
    // A stored completion, the order a choice was made in, changes nothing
    // a preview reads, as on flat paper: the same answers.
    let completion: Choices = serde_json::from_value(json!({
        "completion": { "faces": [[0.5, 0.05], [0.5, 0.6]], "orders": [[0, 1, 1]] }
    }))
    .unwrap_or_else(|e| panic!("{e}"));
    let unstored = previewed(&bridge, &strip_tuck, &none);
    let stored = previewed(&bridge, &strip_tuck, &completion);
    assert_eq!(stored, unstored);
    assert_eq!(stored.0["status"], json!("ok"), "{}", stored.0);
}

/// A fold of the engine's fixture `tuck-choice.json` as an op: its model
/// line and side, its seed, landing as `landing` says, with `extra`.
fn fixture_fold(fold: &Value, landing: Value, extra: Value) -> Value {
    let kind = fold["direction"].as_str().unwrap_or("valley");
    let mut seed = fold["seed"].clone();
    if let Some(seed) = seed.as_object_mut()
        && let Some(scope) = seed.remove("seed")
    {
        seed.insert("scope".to_string(), scope);
    }
    with(
        json!({
            "kind": kind,
            "line": { "via": "model", "line": fold["line"] },
            "side": fold["side"],
            "seed": seed,
            "landing": landing,
        }),
        extra,
    )
}

/// The model-frame `line` of the flat `state` as anchors: two sheet points
/// of one face whose images lie on it, short of y = 0.75 in the model
/// frame, and a sheet point of that face whose image lies on `side` of it.
fn anchored(
    state: &oristudio_fold::State,
    line: &oristudio_geometry::Line,
    side: oristudio_fold::Side,
) -> ([[f64; 2]; 2], [f64; 2]) {
    let along = [-line.n[1], line.n[0]];
    let foot = [line.n[0] * line.d, line.n[1] * line.d];
    let at = |t: f64| [foot[0] + t * along[0], foot[1] + t * along[1]];
    let toward = match side {
        oristudio_fold::Side::Positive => 1.0,
        oristudio_fold::Side::Negative => -1.0,
    };
    let mut best: Option<(f64, [[f64; 2]; 2], [f64; 2])> = None;
    for face in state.faces() {
        let (Some(image), Some(iso)) = (state.face_image(face.id), state.isometry(face.id)) else {
            continue;
        };
        let inside: Vec<f64> = (-400..=400)
            .map(|k| f64::from(k) / 200.0)
            .filter(|&t| {
                let p = at(t);
                p[1] < 0.75 && oristudio_geometry::convex::contains_point(image, p, 1e-3)
            })
            .collect();
        let (Some(&lo), Some(&hi)) = (inside.first(), inside.last()) else {
            continue;
        };
        let mid = at(0.5 * (lo + hi));
        let off = [
            mid[0] + toward * 0.005 * line.n[0],
            mid[1] + toward * 0.005 * line.n[1],
        ];
        if hi - lo < 0.05 || !oristudio_geometry::convex::contains_point(image, off, 1e-3) {
            continue;
        }
        let back = iso.inverse();
        let points = [
            back.apply(at(lo + (hi - lo) / 3.0)),
            back.apply(at(hi - (hi - lo) / 3.0)),
        ];
        if best.as_ref().is_none_or(|(length, ..)| hi - lo > *length) {
            best = Some((hi - lo, points, back.apply(off)));
        }
    }
    let (_, through, moving) = best.unwrap_or_else(|| panic!("no face holds the line"));
    (through, moving)
}

/// The engine's fixture of a tuck that leaves a choice of orders: its five
/// folds of the square, the tuck and its target; the paper beyond y = 0.8
/// then raised to stand at 90° on its reference face's front, a 3D parent
/// on which the tuck leaves the same choice (the engine's
/// `spatial_hand_picked_tucks.rs`). Through the bridge: the tuck is
/// `choice_needed` (`completion`) until the step stores an order; the
/// order chooser offers its tucked order with the order it stores, and that
/// step lands 3D, lands again the same, and lands the same replayed from
/// the sheet by a new bridge, as a file is.
#[test]
fn a_tuck_that_leaves_a_choice_lands_the_order_the_chooser_stored() {
    let path = concat!(
        env!("CARGO_MANIFEST_DIR"),
        "/../oristudio-fold/tests/fixtures/tuck-choice.json"
    );
    let text = std::fs::read_to_string(path).unwrap_or_else(|e| panic!("{path}: {e}"));
    let case: Value = serde_json::from_str(&text).unwrap_or_else(|e| panic!("{e}"));
    let outer = json!({ "kind": "outer" });
    let mut steps: Vec<(Value, Choices)> = case["folds"]
        .as_array()
        .unwrap_or_else(|| panic!("no folds"))
        .iter()
        .map(|fold| {
            (
                fixture_fold(fold, outer.clone(), json!({})),
                Choices::default(),
            )
        })
        .collect();
    // The tuck's reference face, as the engine reads a flat parent's fold
    // in 3D (`SpatialFold::from_plain`): the root face.
    let tuck: oristudio_fold::PlainFold =
        serde_json::from_value(case["tuck"].clone()).unwrap_or_else(|e| panic!("{e}"));
    let mut flat = oristudio_fold::State::flat(
        oristudio_fold::Sheet::square(),
        oristudio_fold::StartSide::Front,
    )
    .unwrap_or_else(|e| panic!("{e}"));
    for fold in case["folds"].as_array().into_iter().flatten() {
        let fold: oristudio_fold::PlainFold =
            serde_json::from_value(fold.clone()).unwrap_or_else(|e| panic!("{e}"));
        flat = flat.fold(&fold).unwrap_or_else(|e| panic!("{e}")).state;
    }
    let spatial = oristudio_fold::SpatialFold::from_plain(&flat, &tuck, oristudio_fold::Turn::FULL)
        .unwrap_or_else(|| panic!("no 3D fold"));
    let on = json!(spatial.on);
    let letter = match spatial.letter {
        oristudio_fold::Letter::Valley => "valley",
        oristudio_fold::Letter::Mountain => "mountain",
    };
    steps.push((
        json!({
            "kind": "valley",
            "line": { "via": "model", "line": { "n": [0.0, 1.0], "d": 0.8 } },
            "side": "positive",
            "seed": { "scope": "all" },
            "landing": { "kind": "outer" },
            "angle": 90.0,
            "on": on,
        }),
        Choices::default(),
    ));
    let (mut bridge, parent) = replayed(&steps);
    assert_eq!(
        json_of(&bridge.summary(parent).unwrap_or_else(|e| panic!("{e}")))["spatial"],
        json!(true),
        "a 3D parent"
    );
    // A 3D parent takes its lines from anchors: the tuck's line through two
    // sheet points of a face that stays on the table, below the raise, and
    // its moving side by a sheet point there.
    let (through, moving) = anchored(&flat, &tuck.line, tuck.side);
    let asked = with(
        fixture_fold(&case["tuck"], outer.clone(), json!({ "on": on })),
        json!({
            "kind": letter,
            "line": { "via": "free", "through": through },
            "moving": moving,
            "side": Value::Null,
        }),
    );
    let tucked = with(
        asked.clone(),
        json!({ "landing": { "kind": "against", "targets": [case["target"]] } }),
    );
    let none = Choices::default();
    let needed = apply(&mut bridge, parent, &tucked, &none);
    assert_eq!(
        needed["refusal"]["code"],
        json!("choice_needed"),
        "{needed}"
    );
    assert_eq!(needed["refusal"]["choice"], json!("completion"), "{needed}");

    // The chooser's orders: the tucked one at the target, with its order.
    // Searched to the end, asked again while it says it is searching (one
    // call is one slice of at most 150 ms, which a slow runner can spend
    // before the target with the choice).
    let mut first = Value::Null;
    for _ in 0..10_000 {
        first = json_of(
            &bridge
                .order_selection(
                    parent,
                    &op(asked.clone()),
                    &Choices::default(),
                    &OrderQuery {
                        search_ms: Some(60_000.0),
                        ..Default::default()
                    },
                )
                .unwrap_or_else(|e| panic!("{asked}: {e}")),
        );
        if first.get("searching") != Some(&json!(true)) {
            break;
        }
    }
    assert_eq!(first["status"], json!("ok"), "{first}");
    assert_eq!(first["count"]["exact"], json!(true), "{first}");
    let count = first["count"]["orders"].as_u64().unwrap_or(0);
    let mut stored = 0;
    for index in 0..count {
        let chosen = ask(&mut bridge, parent, &asked, index);
        let landing = chosen["landing"].clone();
        // The target's face, named by its centroid as the parent reads it.
        let near = |p: &Value, q: &Value| {
            (0..2).all(|i| {
                let (a, b) = (p[i].as_f64(), q[i].as_f64());
                a.zip(b).is_some_and(|(a, b)| (a - b).abs() < 1e-9)
            })
        };
        let at_target = landing["targets"]
            .as_array()
            .is_some_and(|targets| targets.len() == 1 && near(&targets[0], &case["target"]));
        if !at_target {
            continue;
        }
        assert_ne!(chosen["completion"], Value::Null, "{chosen}");
        let choices: Choices = serde_json::from_value(json!({
            "completion": chosen["completion"]
        }))
        .unwrap_or_else(|e| panic!("{e}"));
        let step = with(asked.clone(), json!({ "landing": landing }));
        let state = land(&mut bridge, parent, &step, &choices);
        assert_eq!(
            json_of(&bridge.summary(state).unwrap_or_else(|e| panic!("{e}")))["spatial"],
            json!(true),
            "lands 3D"
        );
        let again = land(&mut bridge, parent, &step, &choices);
        assert_eq!(keys(&bridge, state), keys(&bridge, again), "again");
        let mut sequence = steps.clone();
        sequence.push((step, choices));
        let (fresh, end) = replayed(&sequence);
        assert_eq!(keys(&bridge, state), keys(&fresh, end), "replayed");
        stored += 1;
    }
    assert!(
        stored > 0,
        "the chooser offers no tucked order at the target"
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
