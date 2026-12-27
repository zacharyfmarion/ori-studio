//! Collapse through the bridge, natively
//! (`implementation-plans/fold-collapse-existing-creases.md`,
//! `implementation-plans/fold-collapse-new-creases.md`): a held state's own
//! crease pattern with some letters changed and some lines added, opened as
//! an import is (`Imports::open_collapse`), an order of it as the op a step
//! stores (`Imports::collapse_op`), and that op landed as every replay lands
//! it (`Bridge::apply`).
//!
//! The paper is a square precreased along both diagonals and both midlines,
//! collapsed into a preliminary base, or folded in half like a book and
//! folded again by new creases drawn across it.
//!
//! What holds:
//!
//! - the op is `{ kind: 'collapse', creases, newCreases?, newMarks?,
//!   heldAt?, orderJson }`, its lists as the engine stores them and a new
//!   list left out when empty, so a step that adds no line is spelled, byte
//!   for byte, as before; it lands, and lands again the same from the same
//!   parent;
//! - it holds still the paper under the point it is given, or with none the
//!   paper that keeps the most of the sheet where it was, and stores the
//!   point (`heldAt`); the answer reports the pieces of paper that move as
//!   one; a step from before Hold still, which stores no point, is spelled
//!   and lands as it always did, its parent's root continued
//!   (`implementation-plans/fold-collapse-hold-still.md`);
//! - a pick of a held Collapse lands the same op and state as `collapse_op`
//!   and `apply` do;
//! - letters that do not fold flat are refused by the engine's own check at
//!   a vertex, or by the import, and the refusal carries every vertex Edit's
//!   foldability check marks among those the Collapse touches, as its entries
//!   in sheet points and with no sentence
//!   (`implementation-plans/fold-collapse-foldability-markers.md`); what Edit
//!   marks never refuses a Collapse itself, so one that touches a vertex Edit
//!   marks though it folds flat (an imported design's coordinates a hair
//!   off) opens and lands, and one elsewhere is not marked there; one that
//!   folds short of flat away from such a vertex lands in 3D, Edit's 3D gate
//!   trusting the vertex as its parent landed it
//!   (`implementation-plans/fold-collapse-fold-angles.md`, D15, whose other
//!   cases are in `collapse_angles.rs`), where Import CP of the same pattern
//!   is refused there, and so is a 3D step after the Collapse, which trusts
//!   nothing; a replay keeps the engine's own check; a new line
//!   along an old one is refused with its list, and Import CP's Layer order
//!   opening does not open on a Collapse, so no face can be held for one;
//! - the Layer order dialog opens on a held Collapse as Adjust order opens
//!   the state its order on screen lands, and an Apply of any order of it
//!   comes back as the op the ‹ n of m › builds for that order, byte for
//!   byte (Edit layer order…, `implementation-plans/fold-order-constraints.md`);
//! - asked to keep the layers that do not move, it lists the orders that do,
//!   and says when there are others
//!   (`implementation-plans/fold-keep-still-layers.md`);
//! - a stored op whose order no longer reads, whose stretch the parent no
//!   longer has, or whose new entry carries a key it does not know, is
//!   refused.

#![cfg(not(target_arch = "wasm32"))]

use std::collections::{BTreeMap, BTreeSet};

use oristudio_fold::collapse::derive;
use oristudio_fold::reversal::StateRef;
use oristudio_fold::steer::{LayerSource, StateFaces};
use oristudio_fold::{
    CollapseCrease, CollapseNamed, CollapseTo, CreasePatternInput, ImportRefusal, ImportTarget,
    Imported, KernelFrame, Reordering, StartSide, State, collapse_flat_findings, flat_findings,
};
use oristudio_fold_wasm::bridge::Bridge;
use oristudio_fold_wasm::canonical::{canonical_keys, spatial_canonical_keys};
use oristudio_fold_wasm::io::{
    Collapse, CpFile, CpFormat, HeldMove, Imports, IoCallError, JumpOp, LayerOpening, Limits,
    Opened, OpenedHeld, Target, collapse_order, reorder,
};
use oristudio_fold_wasm::keys::op_from_json;
use oristudio_fold_wasm::wire::{Choices, Op, Outcome, Paper};
use serde_json::{Value, json};

fn op(value: Value) -> Op {
    serde_json::from_value(value.clone()).unwrap_or_else(|e| panic!("op {value}: {e}"))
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

fn precrease(through: [[f64; 2]; 2], moving: [f64; 2], direction: &str) -> Op {
    op(json!({
        "kind": "precrease",
        "line": { "via": "free", "through": through },
        "direction": direction,
        "moving": moving,
        "seed": { "scope": "all" }
    }))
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

/// The square precreased along its diagonals and midlines.
fn precreased(bridge: &mut Bridge) -> u32 {
    let mut state = square(bridge);
    for step in [
        precrease([[0.0, 0.0], [1.0, 1.0]], [0.9, 0.1], "valley"),
        precrease([[1.0, 0.0], [0.0, 1.0]], [0.1, 0.1], "valley"),
        precrease([[0.5, 0.0], [0.5, 1.0]], [0.9, 0.5], "mountain"),
        precrease([[0.0, 0.5], [1.0, 0.5]], [0.5, 0.1], "mountain"),
    ] {
        state = landed(bridge, state, &step);
    }
    state
}

const C: [f64; 2] = [0.5, 0.5];

fn stretch(b: [f64; 2], to: CollapseTo) -> CollapseCrease {
    CollapseCrease {
        a: C,
        b,
        to,
        angle: None,
    }
}

/// Every diagonal half a mountain, three midline halves valleys, the left
/// half of the horizontal midline a mountain: a preliminary base.
fn preliminary() -> Vec<CollapseCrease> {
    let (m, v) = (CollapseTo::Mountain, CollapseTo::Valley);
    vec![
        stretch([0.0, 0.0], m),
        stretch([1.0, 1.0], m),
        stretch([1.0, 0.0], m),
        stretch([0.0, 1.0], m),
        stretch([0.5, 0.0], v),
        stretch([0.5, 1.0], v),
        stretch([0.0, 0.5], m),
        stretch([1.0, 0.5], v),
    ]
}

fn keys(bridge: &Bridge, state: u32) -> BTreeSet<String> {
    canonical_keys(bridge.flat_state(state).unwrap_or_else(|e| panic!("{e}")))
        .into_iter()
        .collect()
}

/// A Collapse as the bridge's request spells it.
fn named(value: Value) -> CollapseNamed {
    serde_json::from_value(value.clone()).unwrap_or_else(|e| panic!("named {value}: {e}"))
}

fn opened(imports: &mut Imports, bridge: &Bridge, state: u32, named: &CollapseNamed) -> u32 {
    holding(imports, bridge, state, named, None).0
}

/// A Collapse opened holding the paper under `held` still, or with none the
/// most paper: its handle, and what it says it holds.
fn holding(
    imports: &mut Imports,
    bridge: &Bridge,
    state: u32,
    named: &CollapseNamed,
    held: Option<[f64; 2]>,
) -> (u32, OpenedHeld) {
    match imports.open_collapse(bridge, state, named, &Limits::default(), held, false) {
        Ok(Outcome::Ok(opened)) => {
            assert!(opened.count.orders >= 1);
            let held = opened
                .held
                .unwrap_or_else(|| panic!("a Collapse says what it holds"));
            (opened.import, held)
        }
        Ok(Outcome::Refused(r)) => panic!("refused: {:?}", r.refusal),
        Err(e) => panic!("{e}"),
    }
}

/// The op the first order of a held Collapse lands.
fn first_op(imports: &Imports, import: u32) -> Collapse {
    match imports.collapse_op(import, &[]) {
        Ok(Outcome::Ok(collapse)) => collapse,
        Ok(Outcome::Refused(r)) => panic!("refused: {:?}", r.refusal),
        Err(e) => panic!("{e}"),
    }
}

/// The refusal a Collapse opens with, as the wire writes it.
fn refusal(bridge: &Bridge, state: u32, named: &CollapseNamed) -> Value {
    let mut imports = Imports::new();
    let body = match imports.open_collapse(bridge, state, named, &Limits::default(), None, false) {
        Ok(Outcome::Refused(r)) => serde_json::to_value(&r).unwrap_or_default(),
        other => panic!("{other:?}"),
    };
    assert!(imports.is_empty());
    body["refusal"].clone()
}

#[test]
fn an_order_of_a_held_collapse_is_the_op_a_step_stores_and_lands_again() {
    let mut bridge = Bridge::new();
    let parent = precreased(&mut bridge);
    let mut imports = Imports::new();
    let import = opened(
        &mut imports,
        &bridge,
        parent,
        &CollapseNamed::existing(&preliminary()),
    );
    let collapse = first_op(&imports, import);
    // Spelled as the document stores it: the eight halves merged where one
    // continues another with its letter — both diagonals, the vertical
    // midline, and the horizontal midline's two halves.
    let written = serde_json::to_value(JumpOp::Collapse(collapse.clone())).unwrap_or_default();
    assert_eq!(written["kind"], "collapse");
    assert_eq!(written["creases"].as_array().map(Vec::len), Some(5));
    assert_eq!(written["creases"][0]["to"], "mountain");
    assert!(
        written["orderJson"]
            .as_str()
            .is_some_and(|s| s.contains("faces"))
    );
    // It lands, and the same op lands the same state again.
    let step = op(written);
    let first = landed(&mut bridge, parent, &step);
    let second = landed(&mut bridge, parent, &step);
    assert_eq!(keys(&bridge, first), keys(&bridge, second));
    // A pick of the held Collapse lands that op and that state.
    match imports.pick(&mut bridge, import, &[]) {
        Ok(Outcome::Ok(picked)) => {
            assert_eq!(picked.op, JumpOp::Collapse(collapse));
            assert_eq!(keys(&bridge, picked.state), keys(&bridge, first));
        }
        Ok(Outcome::Refused(r)) => panic!("refused: {:?}", r.refusal),
        Err(e) => panic!("{e}"),
    }
    // Import CP's Layer order opening does not open on it: Edit layer order…
    // opens it as Adjust order opens a state (`collapse_order`, below).
    match imports.layer_opening(import, &[]) {
        Ok(Outcome::Refused(r)) => assert_eq!(r.code(), "import_layer_unavailable"),
        other => panic!("{other:?}"),
    }
    // So no Hold still pin either: a face held for it is the caller's mistake.
    let moved = HeldMove {
        spot: [0.25, 0.25],
        turn_deg: 0.0,
        starting_face_id: 1,
        side: None,
    };
    assert!(
        imports
            .pick_layer_order(&mut bridge, import, "", &[], Some(moved))
            .is_err()
    );
    assert!(imports.release(import));
}

/// Every choice of a held Collapse's orders, one listed order per
/// component, the last component stepping fastest.
fn choices(components: &[usize]) -> Vec<Vec<usize>> {
    let mut all = vec![Vec::new()];
    for &orders in components {
        all = all
            .into_iter()
            .flat_map(|choice: Vec<usize>| {
                (0..orders.max(1)).map(move |k| {
                    let mut next = choice.clone();
                    next.push(k);
                    next
                })
            })
            .collect();
    }
    all
}

fn collapse_opening(imports: &Imports, import: u32, choice: &[usize]) -> LayerOpening {
    match collapse_order::opening(imports, import, choice) {
        Ok(Outcome::Ok(opening)) => opening,
        Ok(Outcome::Refused(r)) => panic!("refused: {:?}", r.refusal),
        Err(e) => panic!("{e}"),
    }
}

/// `order`'s relations over the dialog's faces of `state`'s paper, flat,
/// as Apply hands them: what an Apply of that order gives.
fn applied_relations(opening: &LayerOpening, state: &State, order: &State) -> Vec<u32> {
    let layer = LayerSource::from_oriedita(&opening.source).unwrap_or_else(|e| panic!("{e}"));
    let reordering = Reordering::of(state).unwrap_or_else(|e| panic!("{e}"));
    let faces = StateFaces::of(
        &layer,
        reordering.unordered(),
        &KernelFrame::of(state.sheet()),
    )
    .unwrap_or_else(|e| panic!("{e}"));
    faces
        .oriedita_relations(&layer, reordering.unordered(), order.order())
        .unwrap_or_else(|e| panic!("{e}"))
        .iter()
        .flat_map(|r| [r.upper_face as u32, r.lower_face as u32])
        .collect()
}

fn collapse_picked(
    imports: &Imports,
    import: u32,
    choice: &[usize],
    digest: &str,
    relations: &[u32],
) -> Result<Collapse, IoCallError> {
    match collapse_order::pick(imports, import, choice, digest, relations)? {
        Outcome::Ok(collapse) => Ok(collapse),
        Outcome::Refused(r) => panic!("refused: {:?}", r.refusal),
    }
}

/// The book's two ends folded in over its middle through both layers, the
/// top end down and the bottom end up, each a valley seen from above (a
/// valley on the sheet's left half and a mountain on its right, as
/// `quarters` draws one): the two flaps overlap, and neither reaches the
/// other's fold, so either lies on top, or inside the other.
fn two_flaps() -> CollapseNamed {
    named(json!({
        "creases": [],
        "newCreases": [
            { "a": [0.0, 0.6875], "b": [0.5, 0.6875], "to": "valley" },
            { "a": [0.5, 0.6875], "b": [1.0, 0.6875], "to": "mountain" },
            { "a": [0.0, 0.3125], "b": [0.5, 0.3125], "to": "valley" },
            { "a": [0.5, 0.3125], "b": [1.0, 0.3125], "to": "mountain" }
        ],
        "newMarks": []
    }))
}

/// Edit layer order… on the book's two flaps: the dialog opens on the order
/// on screen exactly as Adjust order opens the state it lands, and an Apply
/// of any order of the Collapse, from any order it opened on, comes back as
/// the op the ‹ n of m › builds for that order.
#[test]
fn the_layer_order_dialog_chooses_a_collapses_order_as_its_op() {
    let mut bridge = Bridge::new();
    let parent = book(&mut bridge);
    let mut imports = Imports::new();
    let named = two_flaps();
    let opened =
        match imports.open_collapse(&bridge, parent, &named, &Limits::default(), None, false) {
            Ok(Outcome::Ok(opened)) => opened,
            other => panic!("{other:?}"),
        };
    // Either flap on top, or one inside the other.
    assert_eq!((opened.count.orders, opened.count.exact), (4, true));
    let import = opened.import;
    let components: Vec<usize> = opened.components.iter().map(|c| c.orders).collect();
    let all = choices(&components);
    assert_eq!(all.len() as u64, opened.count.orders);
    let ops: Vec<Collapse> = all
        .iter()
        .map(|choice| match imports.collapse_op(import, choice) {
            Ok(Outcome::Ok(collapse)) => collapse,
            other => panic!("{other:?}"),
        })
        .collect();
    let states: Vec<u32> = ops
        .iter()
        .map(|collapse| landed(&mut bridge, parent, &Op::Collapse(collapse.clone())))
        .collect();
    let state = |k: usize| {
        bridge
            .flat_state(states[k])
            .unwrap_or_else(|e| panic!("{e}"))
    };

    for (k, choice) in all.iter().enumerate() {
        let opening = collapse_opening(&imports, import, choice);
        // Adjust order's opening of the state the order on screen lands.
        let adjusting = match reorder::opening(state(k)) {
            Outcome::Ok(opening) => opening,
            Outcome::Refused(r) => panic!("refused: {:?}", r.refusal),
        };
        assert_eq!(opening.source.digest, adjusting.source.digest);
        assert_eq!(
            serde_json::to_value(opening.look).unwrap_or_default(),
            serde_json::to_value(adjusting.look).unwrap_or_default()
        );
        assert!(opening.held.is_none(), "nothing is held");
        let digest = opening.source.digest.clone();
        for (j, op) in ops.iter().enumerate() {
            let relations = applied_relations(&opening, state(k), state(j));
            let picked = collapse_picked(&imports, import, choice, &digest, &relations)
                .unwrap_or_else(|e| panic!("{e}"));
            assert_eq!(&picked, op, "order {j} applied from order {k}");
        }
    }

    // Relations over another fold, or not in pairs, are the caller's mistake;
    // so is a choice that names no order.
    let first = collapse_opening(&imports, import, &all[0]);
    let relations = applied_relations(&first, state(0), state(1));
    let elsewhere = collapse_picked(&imports, import, &all[0], "elsewhere", &relations);
    assert_eq!(elsewhere.map_err(|e| e.code()), Err("invalid_input"));
    let odd = collapse_picked(
        &imports,
        import,
        &all[0],
        &first.source.digest,
        &relations[1..],
    );
    assert_eq!(odd.map_err(|e| e.code()), Err("invalid_input"));
    let beyond: Vec<usize> = components.iter().map(|&n| n + 1).collect();
    assert!(collapse_order::opening(&imports, import, &beyond).is_err());
    assert!(imports.release(import));
    // A released Collapse is gone.
    assert!(collapse_order::opening(&imports, import, &all[0]).is_err());
}

/// With `keep_order`, under a new crease line the flaps keep the order they
/// have, whichever of the four that is.
#[test]
fn a_collapse_that_keeps_the_order_lists_the_one_the_paper_has() {
    let mut bridge = Bridge::new();
    let mut imports = Imports::new();
    let book = book(&mut bridge);
    let flaps = opened(&mut imports, &bridge, book, &two_flaps());
    let line = named(json!({
        "creases": [], "newCreases": [],
        "newMarks": [{ "a": [0.25, 0.0], "b": [0.25, 1.0], "letter": "valley" }]
    }));
    for choice in choices(&[4]) {
        let step = match imports.collapse_op(flaps, &choice) {
            Ok(Outcome::Ok(collapse)) => Op::Collapse(collapse),
            other => panic!("{other:?}"),
        };
        let parent = landed(&mut bridge, book, &step);
        let every = listed(&mut imports, &bridge, parent, &line, false);
        assert_eq!((every.count.orders, every.others), (4, false));
        assert_eq!(serde_json::to_value(&every).unwrap()["others"], Value::Null);
        let kept = listed(&mut imports, &bridge, parent, &line, true);
        assert_eq!((kept.count.orders, kept.others), (1, true));
        assert_eq!(serde_json::to_value(&kept).unwrap()["others"], true);
        let import = kept.import;
        let step = Op::Collapse(first_op(&imports, import));
        let state = landed(&mut bridge, parent, &step);
        let order = |state: u32| bridge.flat_state(state).map(|s| s.order().clone());
        assert_eq!(order(state), order(parent));
    }
}

/// A crimp turned round: the paper either side of it has to pass, so no order
/// keeps the parent's, and every one there is is listed.
#[test]
fn a_collapse_whose_layers_must_pass_lists_every_order() {
    let mut bridge = Bridge::new();
    let mut imports = Imports::new();
    let sheet = square(&mut bridge);
    let crimp = named(json!({
        "creases": [],
        "newCreases": [
            { "a": C, "b": [0.0, 0.5], "to": "valley" },
            { "a": C, "b": [0.0, 1.0], "to": "mountain" },
            { "a": C, "b": [0.5, 1.0], "to": "valley" },
            { "a": C, "b": [1.0, 0.0], "to": "valley" }
        ],
        "newMarks": []
    }));
    let import = opened(&mut imports, &bridge, sheet, &crimp);
    let step = Op::Collapse(first_op(&imports, import));
    let parent = landed(&mut bridge, sheet, &step);
    let turned = CollapseNamed::existing(&[
        stretch([0.0, 0.5], CollapseTo::Mountain),
        stretch([0.0, 1.0], CollapseTo::Valley),
    ]);
    for keep_order in [false, true] {
        let listed = listed(&mut imports, &bridge, parent, &turned, keep_order);
        assert_eq!((listed.count.orders, listed.others), (1, false));
    }
}

/// A Collapse opened, keeping its parent's order or not.
fn listed(
    imports: &mut Imports,
    bridge: &Bridge,
    state: u32,
    named: &CollapseNamed,
    keep_order: bool,
) -> Opened {
    let limits = Limits::default();
    match imports.open_collapse(bridge, state, named, &limits, None, keep_order) {
        Ok(Outcome::Ok(opened)) => opened,
        other => panic!("{other:?}"),
    }
}

/// The one vertex Edit's foldability check marks beside a refusal: its
/// rule, at the sheet point `at`.
fn finding(body: &Value, rule: &str, at: [f64; 2]) -> Value {
    let findings = body["findings"].as_array().cloned().unwrap_or_default();
    let [finding] = &findings[..] else {
        panic!("one finding: {body}");
    };
    assert_eq!(finding["kind"], "CheckCamv");
    assert_eq!(finding["severity"], "error");
    assert_eq!(finding["rule"], rule, "{finding}");
    let point = [&finding["point"]["x"], &finding["point"]["y"]].map(|c| c.as_f64());
    let near = |c: Option<f64>, v: f64| c.is_some_and(|c| (c - v).abs() < 1e-9);
    assert!(near(point[0], at[0]) && near(point[1], at[1]), "{finding}");
    finding.clone()
}

/// The engine's own refusal at a vertex: its rule, at `at`.
fn engines_own(body: &Value, rule: &str, at: [f64; 2]) {
    assert_eq!(body["code"], "collapse_not_flat_at_vertex", "{body}");
    assert_eq!(body["rule"], rule, "{body}");
    assert_eq!(body["point"], json!(at), "{body}");
}

#[test]
fn letters_that_do_not_fold_flat_are_refused_at_their_vertex_and_marked_as_edit_marks_it() {
    let mut bridge = Bridge::new();
    let parent = precreased(&mut bridge);
    // One diagonal half folded alone ends at the centre, where every other
    // crease is flat: an odd number of folds there.
    let half = CollapseNamed::existing(&[stretch([1.0, 1.0], CollapseTo::Valley)]);
    let body = refusal(&bridge, parent, &half);
    engines_own(&body, "ends", C);
    finding(&body, "NumberOfFolds", C);
    // Both diagonals mountains: four mountains at the centre.
    let m = CollapseTo::Mountain;
    let diagonals = CollapseNamed::existing(&[
        CollapseCrease {
            a: [0.0, 0.0],
            b: [1.0, 1.0],
            to: m,
            angle: None,
        },
        CollapseCrease {
            a: [1.0, 0.0],
            b: [0.0, 1.0],
            to: m,
            angle: None,
        },
    ]);
    let body = refusal(&bridge, parent, &diagonals);
    engines_own(&body, "maekawa", C);
    let found = finding(&body, "Maekawa", C);
    assert_eq!(found["violation_color"], "NotEnoughValley");
}

/// Every key of `value`, at any depth.
fn every_key(value: &Value, keys: &mut BTreeSet<String>) {
    match value {
        Value::Object(fields) => {
            for (key, field) in fields {
                keys.insert(key.clone());
                every_key(field, keys);
            }
        }
        Value::Array(items) => items.iter().for_each(|item| every_key(item, keys)),
        _ => {}
    }
}

/// The keys of the object `value`, sorted.
fn object_keys(value: &Value) -> Vec<&str> {
    let mut keys: Vec<&str> = value
        .as_object()
        .map(|fields| fields.keys().map(String::as_str).collect())
        .unwrap_or_default();
    keys.sort_unstable();
    keys
}

#[test]
fn a_refused_collapse_carries_what_edit_marks_as_the_wire_writes_it() {
    let mut bridge = Bridge::new();
    // A new mountain across the book's valley: two of each at the centre.
    let parent = book(&mut bridge);
    let across = named(json!({
        "creases": [],
        "newCreases": [{ "a": [0.0, 0.5], "b": [1.0, 0.5], "to": "mountain" }],
        "newMarks": []
    }));
    let body = refusal(&bridge, parent, &across);
    assert_eq!(
        body,
        json!({
            "code": "collapse_not_flat_at_vertex",
            "rule": "maekawa",
            "point": [0.5, 0.5],
            "findings": [{
                "id": "CheckCamv-1",
                "kind": "CheckCamv",
                "severity": "error",
                "point": { "x": 0.5, "y": 0.5 },
                "rule": "Maekawa",
                "violation_color": "Equal"
            }]
        })
    );
    // Big-little-big on the paper's edge: folds from the middle of the bottom
    // edge at 60°, 80° and 130°, to the right, top and left edges, two
    // mountains either side of the 20° angle.
    let parent = square(&mut bridge);
    let tan = |degrees: f64| degrees.to_radians().tan();
    let fan = named(json!({
        "creases": [],
        "newCreases": [
            { "a": [0.5, 0.0], "b": [1.0, 0.5 * tan(60.0)], "to": "mountain" },
            { "a": [0.5, 0.0], "b": [0.5 + 1.0 / tan(80.0), 1.0], "to": "mountain" },
            { "a": [0.5, 0.0], "b": [0.0, 0.5 * tan(50.0)], "to": "valley" }
        ],
        "newMarks": []
    }));
    let body = refusal(&bridge, parent, &fan);
    // The engine's own check reads only vertices inside the paper, so the
    // import's completion refuses it, and Edit's mark goes with that refusal.
    assert_eq!(body["code"], "import_no_order", "{body}");
    let found = finding(&body, "BigLittleBig", [0.5, 0.0]);
    assert_eq!(
        object_keys(&found),
        [
            "big_little_big",
            "id",
            "kind",
            "point",
            "rule",
            "segments",
            "severity",
            "violation_color"
        ]
    );
    let wedges = found["big_little_big"]
        .as_array()
        .cloned()
        .unwrap_or_default();
    // The paper's edge either side, and the three folds, each from the vertex.
    assert_eq!(wedges.len(), 5);
    assert_eq!(found["segments"].as_array().map(Vec::len), Some(5));
    assert_eq!(
        wedges.iter().filter(|w| w["violating"] == true).count(),
        1,
        "{found}"
    );
    for wedge in &wedges {
        assert_eq!(object_keys(wedge), ["segment", "violating"]);
        let segment = &wedge["segment"];
        for key in ["a", "b", "color"] {
            assert!(segment.get(key).is_some(), "{segment}");
        }
        assert_eq!(object_keys(&segment["a"]), ["x", "y"]);
    }
    // No sentence crosses the bridge, at any depth.
    let mut keys = BTreeSet::new();
    every_key(&body, &mut keys);
    assert!(!keys.contains("message"), "{keys:?}");
}

/// How far right of the line through its other two points the top end of
/// [`nudged_fold`]'s vertical crease lies, in sheet units, as in
/// `oristudio-fold`'s `tests/collapse_findings.rs`: Kawasaki's sum at the
/// vertex is then 9.9e-6°, ten times what Edit's check allows and under a
/// sixth of what the engine's own does.
const NUDGE: f64 = 6.5e-8;

/// Where [`nudged_fold`]'s creases cross, on the sheet.
const NUDGED_AT: [f64; 2] = [0.25, 0.25];

/// The square creased along y = ¼ on the sheet, both halves mountains, and
/// across it at x = ¼ a valley below and a mountain above whose top end is
/// nudged `nudge` to the right, as a FOLD file (y down, as Edit reads FOLD).
/// By [`NUDGE`], a vertex an imported design could land with, which folds
/// flat to the engine and which Edit's check marks; by none, one it does not.
fn nudged_fold(nudge: f64) -> String {
    json!({
        "file_spec": 1.1,
        "vertices_coords": [
            [0, 0], [1, 0], [1, 1], [0, 1],
            [0.25, 0.75], [0, 0.75], [1, 0.75], [0.25, 1], [0.25 + nudge, 0]
        ],
        "edges_vertices": [
            [5, 4], [4, 6], [7, 4], [4, 8],
            [0, 8], [8, 1], [1, 6], [6, 2], [2, 7], [7, 3], [3, 5], [5, 0]
        ],
        "edges_assignment": ["M", "M", "V", "M", "B", "B", "B", "B", "B", "B", "B", "B"]
    })
    .to_string()
}

/// [`nudged_fold`] by [`NUDGE`] imported into an empty sequence, its one order landed.
fn nudged(bridge: &mut Bridge) -> u32 {
    nudged_by(bridge, NUDGE)
}

/// [`nudged_fold`] by `nudge` imported into an empty sequence, its one order landed.
fn nudged_by(bridge: &mut Bridge, nudge: f64) -> u32 {
    let mut imports = Imports::new();
    let target = Target::Empty {
        start_side: StartSide::Front,
        held: None,
    };
    let file = CpFile::of(CpFormat::Fold);
    let text = nudged_fold(nudge);
    let opened = match imports.open(bridge, file, text.as_bytes(), target, &Limits::default()) {
        Ok(Outcome::Ok(opened)) => opened,
        other => panic!("{other:?}"),
    };
    let choice = vec![0; opened.components.len()];
    match imports.pick(bridge, opened.import, &choice) {
        Ok(Outcome::Ok(landed)) => landed.state,
        other => panic!("{other:?}"),
    }
}

#[test]
fn edit_marks_never_refuse_a_collapse_and_mark_only_the_vertices_it_touches() {
    let mut bridge = Bridge::new();
    let parent = nudged(&mut bridge);
    let (m, v) = (CollapseTo::Mountain, CollapseTo::Valley);
    // Every letter at the vertex turned over.
    let turned = CollapseNamed::existing(&[
        CollapseCrease {
            a: [0.0, 0.25],
            b: [1.0, 0.25],
            to: v,
            angle: None,
        },
        CollapseCrease {
            a: [0.25, 0.0],
            b: NUDGED_AT,
            to: m,
            angle: None,
        },
        CollapseCrease {
            a: NUDGED_AT,
            b: [0.25 + NUDGE, 1.0],
            to: v,
            angle: None,
        },
    ]);
    {
        let state = bridge.flat_state(parent).unwrap_or_else(|e| panic!("{e}"));
        // Edit's check on the landed state marks the vertex: Kawasaki's
        // theorem, its letters correct.
        let lines = CreasePatternInput::of_state(state).segments;
        let marked = flat_findings(state.sheet(), &lines, &[]);
        let [finding] = &marked[..] else {
            panic!("one finding: {marked:?}");
        };
        assert_eq!(finding.rule.as_deref(), Some("Angles"), "{finding:?}");
        assert_eq!(finding.violation_color.as_deref(), Some("Correct"));
        // So it does on the Collapse that turns its letters over.
        let derived = derive(state, &turned).unwrap_or_else(|e| panic!("{e}"));
        assert_eq!(collapse_flat_findings(state, &derived).len(), 1);
    }
    // Which opens all the same, and lands.
    let mut imports = Imports::new();
    let import = opened(&mut imports, &bridge, parent, &turned);
    match imports.pick(&mut bridge, import, &[]) {
        Ok(Outcome::Ok(_)) => {}
        other => panic!("{other:?}"),
    }
    // A new valley across the top right corner opens, as it always did.
    let corner = named(json!({
        "creases": [],
        "newCreases": [{ "a": [0.8, 1.0], "b": [1.0, 0.8], "to": "valley" }],
        "newMarks": []
    }));
    opened(&mut imports, &bridge, parent, &corner);
    // A new mountain from the top edge that ends inside the paper is refused
    // where it ends, and Edit marks that end alone: not the vertex it does
    // not touch.
    let short = named(json!({
        "creases": [],
        "newCreases": [{ "a": [0.6, 1.0], "b": [0.6, 0.6], "to": "mountain" }],
        "newMarks": []
    }));
    let body = refusal(&bridge, parent, &short);
    engines_own(&body, "ends", [0.6, 0.6]);
    finding(&body, "NumberOfFolds", [0.6, 0.6]);
}

/// The keys of the 3D state held at `state`; a flat one is a failure.
fn spatial_keys(bridge: &Bridge, state: u32) -> BTreeSet<String> {
    match bridge.state(state).unwrap_or_else(|e| panic!("{e}")) {
        StateRef::Spatial(spatial) => spatial_canonical_keys(spatial).into_iter().collect(),
        StateRef::Flat(_) => panic!("state {state} is flat"),
    }
}

#[test]
fn a_corner_folded_short_of_flat_away_from_a_vertex_edit_marks_lands_in_3d() {
    let mut bridge = Bridge::new();
    let parent = nudged(&mut bridge);
    // The top right corner folded to 90°, as far from the vertex Edit's
    // flat rules refuse as the corner folded flat above.
    let corner = named(json!({
        "creases": [],
        "newCreases": [{ "a": [0.8, 1.0], "b": [1.0, 0.8], "to": "valley", "angle": 90 }],
        "newMarks": []
    }));
    {
        // Import CP of the same pattern trusts nothing, so Edit's 3D gate
        // refuses it at that vertex.
        let state = bridge.flat_state(parent).unwrap_or_else(|e| panic!("{e}"));
        let derived = derive(state, &corner).unwrap_or_else(|e| panic!("{e}"));
        assert!(!derived.touches(NUDGED_AT));
        let at_vertex =
            |p: &[f64; 2]| (p[0] - NUDGED_AT[0]).abs() < 1e-6 && (p[1] - NUDGED_AT[1]).abs() < 1e-6;
        match Imported::new(&derived.input(), ImportTarget::After(state)) {
            Err(ImportRefusal::NotFoldable3d { points, .. }) => {
                assert!(points.iter().any(at_vertex), "{points:?}");
            }
            other => panic!("{:?}", other.map(|i| i.summary().clone())),
        }
    }
    // The Collapse trusts it as its parent landed it
    // (`implementation-plans/fold-collapse-fold-angles.md`, D15): it opens in
    // 3D, lands, and lands again from its step.
    let mut imports = Imports::new();
    let import = opened(&mut imports, &bridge, parent, &corner);
    let step = Op::Collapse(first_op(&imports, import));
    let first = landed(&mut bridge, parent, &step);
    let again = landed(&mut bridge, parent, &step);
    assert_eq!(spatial_keys(&bridge, first), spatial_keys(&bridge, again));
}

#[test]
fn a_3d_step_after_a_trusted_collapse_trusts_nothing() {
    // Only the Collapse's landing trusts the vertex its parent landed flat
    // (`implementation-plans/fold-collapse-fold-angles.md`, D15): a 3D step
    // after it is admitted as every 3D state is, so a precrease across the
    // corner standing at 90° is refused at the nudged vertex, far from it,
    // though the same precrease after the same Collapse of an exact vertex
    // lands. Carrying the trust on to later steps is the plan's Later.
    let corner = named(json!({
        "creases": [],
        "newCreases": [{ "a": [0.8, 1.0], "b": [1.0, 0.8], "to": "valley", "angle": 90 }],
        "newMarks": []
    }));
    let across = op_from_json(json!({
        "kind": "precrease",
        "line": { "via": "free", "through": [[0.9, 1.0], [1.0, 0.9]] },
        "moving": [0.98, 0.98],
        "seed": { "scope": "all" },
        "direction": "valley",
        "on": [0.9, 0.95]
    }))
    .unwrap_or_else(|e| panic!("{e}"));
    let after = |nudge: f64| {
        let mut bridge = Bridge::new();
        let parent = nudged_by(&mut bridge, nudge);
        let mut imports = Imports::new();
        let import = opened(&mut imports, &bridge, parent, &corner);
        let collapsed = landed(
            &mut bridge,
            parent,
            &Op::Collapse(first_op(&imports, import)),
        );
        // In 3D: `spatial_keys` refuses a flat state.
        assert!(!spatial_keys(&bridge, collapsed).is_empty());
        match bridge.apply(collapsed, &across, &Choices::default()) {
            Ok(Outcome::Ok(applied)) => Ok(spatial_keys(&bridge, applied.state)),
            Ok(Outcome::Refused(r)) => Err(serde_json::to_value(&r).unwrap_or_default()),
            Err(e) => panic!("{e}"),
        }
    };
    let exact = after(0.0);
    assert!(exact.is_ok(), "{exact:?}");
    let Err(refused) = after(NUDGE) else {
        panic!("the precrease after a Collapse that trusted the nudged vertex landed");
    };
    // Edit's flat rules, at the vertex the Collapse trusted.
    assert_eq!(refused["refusal"]["code"], "flat_foldability", "{refused}");
    let at = &refused["refusal"]["at"];
    let at_vertex = (0..2).all(|k| {
        at[k]
            .as_f64()
            .is_some_and(|v| (v - NUDGED_AT[k]).abs() < 1e-9)
    });
    assert!(at_vertex, "{refused}");
}

#[test]
fn a_replay_of_a_stored_collapse_keeps_the_engines_own_check() {
    // A step stores only what opened, so a replay never meets Edit's
    // findings; it refuses as it always did, by the engine's own rule.
    let mut bridge = Bridge::new();
    let parent = precreased(&mut bridge);
    let half = op(json!({
        "kind": "collapse",
        "creases": [{ "a": [0.5, 0.5], "b": [1.0, 1.0], "to": "valley" }],
        "orderJson": "{\"faces\":[],\"orders\":[]}"
    }));
    match apply(&mut bridge, parent, &half) {
        Outcome::Refused(r) => {
            let body = serde_json::to_value(&r).unwrap_or_default();
            assert_eq!(
                body["refusal"]["code"], "collapse_not_flat_at_vertex",
                "{body}"
            );
            assert_eq!(body["refusal"]["rule"], "ends");
        }
        Outcome::Ok(_) => panic!("a fold that ends inside the paper landed"),
    }
}

#[test]
fn a_new_line_refused_names_its_list() {
    let mut bridge = Bridge::new();
    let parent = precreased(&mut bridge);
    // A new fold along the flat diagonal.
    let along = named(json!({
        "creases": [],
        "newCreases": [{ "a": [0.1, 0.1], "b": [0.4, 0.4], "to": "valley" }],
        "newMarks": []
    }));
    let body = refusal(&bridge, parent, &along);
    assert_eq!(body["code"], "collapse_new_line_on_line");
    assert_eq!(body["list"], "newCreases");
    assert_eq!(body["index"], 0);
    // A new mark drawn along a new fold.
    let twice = named(json!({
        "creases": [],
        "newCreases": [{ "a": [0.0, 0.75], "b": [1.0, 0.75], "to": "valley" }],
        "newMarks": [{ "a": [0.2, 0.75], "b": [0.4, 0.75], "letter": "valley" }]
    }));
    let body = refusal(&bridge, parent, &twice);
    assert_eq!(body["code"], "collapse_crease_twice");
    assert_eq!(body["list"], "newMarks");
    // A new fold drawn short of the paper's edge: it ends there, and Edit
    // marks its end.
    let short = named(json!({
        "creases": [],
        "newCreases": [{ "a": [0.0, 0.6], "b": [0.3, 0.6], "to": "mountain" }],
        "newMarks": []
    }));
    let body = refusal(&bridge, parent, &short);
    engines_own(&body, "ends", [0.3, 0.6]);
    finding(&body, "NumberOfFolds", [0.3, 0.6]);
    // Nothing asked.
    let body = refusal(&bridge, parent, &CollapseNamed::default());
    assert_eq!(body["code"], "collapse_empty");
}

#[test]
fn the_request_names_every_list_and_nothing_else() {
    let parse = |value: Value| serde_json::from_value::<CollapseNamed>(value);
    assert!(parse(json!({ "creases": [] })).is_err());
    assert!(
        parse(json!({ "creases": [], "newCreases": [], "newMarks": [], "extra": [] })).is_err()
    );
    // A new fold is folded: it has no open.
    assert!(
        parse(json!({
            "creases": [],
            "newCreases": [{ "a": [0.0, 0.5], "b": [1.0, 0.5], "to": "open" }],
            "newMarks": []
        }))
        .is_err()
    );
    assert!(
        parse(json!({
            "creases": [],
            "newCreases": [],
            "newMarks": [{ "a": [0.0, 0.5], "b": [1.0, 0.5], "letter": "valley", "made_at": 3 }]
        }))
        .is_err()
    );
}

#[test]
fn a_collapse_that_adds_new_folds_stores_them_and_lands_again() {
    let mut bridge = Bridge::new();
    let parent = book(&mut bridge);
    let mut imports = Imports::new();
    // The valley drawn across the book through both layers: on the sheet, a
    // valley on the left half and a mountain on the right, given right first.
    let quarters = named(json!({
        "creases": [],
        "newCreases": [
            { "a": [1.0, 0.5], "b": [0.5, 0.5], "to": "mountain" },
            { "a": [0.0, 0.5], "b": [0.5, 0.5], "to": "valley" }
        ],
        "newMarks": []
    }));
    let import = opened(&mut imports, &bridge, parent, &quarters);
    let collapse = first_op(&imports, import);
    let written = serde_json::to_value(JumpOp::Collapse(collapse.clone())).unwrap_or_default();
    // As the engine stores them: merged and in order; no marks, so no key.
    assert_eq!(written["creases"], json!([]));
    assert_eq!(
        written["newCreases"],
        json!([
            { "a": [0.0, 0.5], "b": [0.5, 0.5], "to": "valley" },
            { "a": [0.5, 0.5], "b": [1.0, 0.5], "to": "mountain" }
        ])
    );
    assert!(written.get("newMarks").is_none());
    // Byte for byte through the stored op's own type.
    let text = serde_json::to_string(&JumpOp::Collapse(collapse)).unwrap_or_default();
    let read: Collapse = serde_json::from_str(&text).unwrap_or_else(|e| panic!("{e}"));
    assert_eq!(
        serde_json::to_string(&JumpOp::Collapse(read)).unwrap_or_default(),
        text
    );
    // It lands the sheet in quarters, and lands again the same.
    let step = op(written);
    let first = landed(&mut bridge, parent, &step);
    let second = landed(&mut bridge, parent, &step);
    assert_eq!(keys(&bridge, first), keys(&bridge, second));
    let state = bridge.flat_state(first).unwrap_or_else(|e| panic!("{e}"));
    assert_eq!(state.faces().len(), 4);
    assert!(imports.release(import));
}

#[test]
fn a_collapse_that_adds_only_marks_lands_them_made_at_its_step() {
    let mut bridge = Bridge::new();
    let parent = precreased(&mut bridge);
    let mut imports = Imports::new();
    let marked = named(json!({
        "creases": [],
        "newCreases": [],
        "newMarks": [{ "a": [0.0, 0.75], "b": [1.0, 0.75], "letter": "valley" }]
    }));
    let import = opened(&mut imports, &bridge, parent, &marked);
    let written =
        serde_json::to_value(JumpOp::Collapse(first_op(&imports, import))).unwrap_or_default();
    assert_eq!(written["creases"], json!([]));
    assert!(written.get("newCreases").is_none());
    assert_eq!(
        written["newMarks"],
        json!([{ "a": [0.0, 0.75], "b": [1.0, 0.75], "letter": "valley" }])
    );
    let child = landed(&mut bridge, parent, &op(written));
    let state = bridge.flat_state(child).unwrap_or_else(|e| panic!("{e}"));
    let marks = state.crease_marks();
    assert_eq!(marks.len(), 1);
    assert_eq!(marks[0].made_at, state.step());
    assert!(imports.release(import));
}

/// The keys `text` stores, sorted. Not read into serde_json's own map, which
/// keeps written order in a workspace build (oristudio-bp turns on
/// `preserve_order`) and sorts in a crate build.
fn stored_keys(text: &str) -> Vec<String> {
    let stored: BTreeMap<String, Value> =
        serde_json::from_str(text).unwrap_or_else(|e| panic!("{e}"));
    stored.into_keys().collect()
}

#[test]
fn a_stored_collapse_that_adds_no_line_is_spelled_as_before() {
    let mut bridge = Bridge::new();
    let parent = precreased(&mut bridge);
    let mut imports = Imports::new();
    let import = opened(
        &mut imports,
        &bridge,
        parent,
        &CollapseNamed::existing(&preliminary()),
    );
    let made = first_op(&imports, import);
    // A step made now stores the point it holds, and nothing else new.
    let text = serde_json::to_string(&JumpOp::Collapse(made.clone())).unwrap_or_default();
    assert_eq!(
        stored_keys(&text),
        ["creases", "heldAt", "kind", "orderJson"]
    );
    // A step from before Hold still stores no point: spelled as it was.
    let before = Collapse {
        held_at: None,
        ..made
    };
    let old = serde_json::to_string(&JumpOp::Collapse(before)).unwrap_or_default();
    assert_eq!(stored_keys(&old), ["creases", "kind", "orderJson"]);
    // Each read and written back by the stored op's own type, byte for byte.
    for text in [text, old] {
        let read: Collapse = serde_json::from_str(&text).unwrap_or_else(|e| panic!("{e}"));
        assert_eq!(
            serde_json::to_string(&JumpOp::Collapse(read)).unwrap_or_default(),
            text
        );
    }
}

/// Where `state` has the paper at the sheet point `p`.
fn image(bridge: &Bridge, state: u32, p: [f64; 2]) -> [f64; 2] {
    bridge
        .flat_state(state)
        .unwrap_or_else(|e| panic!("{e}"))
        .image_of(p)
        .unwrap_or_else(|| panic!("no face holds {p:?}"))
}

fn near(p: [f64; 2], q: [f64; 2]) -> bool {
    (p[0] - q[0]).abs() < 1e-9 && (p[1] - q[1]).abs() < 1e-9
}

#[test]
fn a_collapse_holds_still_the_paper_under_its_point_and_stores_it() {
    let mut bridge = Bridge::new();
    let parent = precreased(&mut bridge);
    let named = CollapseNamed::existing(&preliminary());
    let mut imports = Imports::new();
    // With no point, the most paper: the eight triangles move apart and
    // tie, so the one the parent's root is on, as before Hold still.
    let (import, most) = holding(&mut imports, &bridge, parent, &named, None);
    assert_eq!(most.pieces.len(), 8);
    assert!(most.pieces.iter().all(|piece| piece.len() == 1));
    assert_eq!(most.piece, most.root);
    let made = first_op(&imports, import);
    assert_eq!(made.held_at, Some(most.at));
    let child = landed(
        &mut bridge,
        parent,
        &op(json!(JumpOp::Collapse(made.clone()))),
    );
    assert!(near(
        image(&bridge, child, most.at),
        image(&bridge, parent, most.at)
    ));
    // Stored without its point, as a step from before Hold still: the
    // parent's root continues, which here is the same paper.
    let before = JumpOp::Collapse(Collapse {
        held_at: None,
        ..made
    });
    let old = landed(&mut bridge, parent, &op(json!(before)));
    assert_eq!(keys(&bridge, old), keys(&bridge, child));
    assert!(imports.release(import));

    // A point in another triangle holds that one still, and is stored.
    let spot = most.pieces[(most.root + 1) % most.pieces.len()][0];
    let (import, held) = holding(&mut imports, &bridge, parent, &named, Some(spot));
    assert_eq!(held.at, spot);
    assert_ne!(held.piece, held.root);
    assert_eq!(held.pieces[held.piece], [spot]);
    let made = first_op(&imports, import);
    assert_eq!(made.held_at, Some(spot));
    let step = op(json!(JumpOp::Collapse(made)));
    let child = landed(&mut bridge, parent, &step);
    assert!(near(
        image(&bridge, child, spot),
        image(&bridge, parent, spot)
    ));
    // The root's paper is not where the parent has it: the model turned.
    let root = most.pieces[most.root][0];
    assert!(!near(
        image(&bridge, child, root),
        image(&bridge, parent, root)
    ));
    // It lands again the same, and a pick of the held Collapse lands it.
    let again = landed(&mut bridge, parent, &step);
    assert_eq!(keys(&bridge, again), keys(&bridge, child));
    match imports.pick(&mut bridge, import, &[]) {
        Ok(Outcome::Ok(picked)) => {
            assert!(near(
                image(&bridge, picked.state, spot),
                image(&bridge, parent, spot)
            ));
        }
        Ok(Outcome::Refused(r)) => panic!("refused: {:?}", r.refusal),
        Err(e) => panic!("{e}"),
    }
    assert!(imports.release(import));

    // A point off the sheet holds nothing: the most paper is not asked
    // for, so the parent's root continues — the paper the answer names —
    // and no point is stored.
    let (import, off) = holding(&mut imports, &bridge, parent, &named, Some([4.0, 4.0]));
    assert_eq!(off.piece, off.root);
    assert_eq!(off.pieces[off.piece], most.pieces[most.root]);
    assert_eq!(first_op(&imports, import).held_at, None);
    assert!(imports.release(import));
}

#[test]
fn a_stored_collapse_the_parent_no_longer_fits_is_refused() {
    let mut bridge = Bridge::new();
    let parent = precreased(&mut bridge);
    let mut imports = Imports::new();
    let import = opened(
        &mut imports,
        &bridge,
        parent,
        &CollapseNamed::existing(&preliminary()),
    );
    let collapse = first_op(&imports, import);
    let mut written = serde_json::to_value(JumpOp::Collapse(collapse)).unwrap_or_default();
    // An order that no longer reads.
    let mut unreadable = written.clone();
    unreadable["orderJson"] = json!("not an order");
    match apply(&mut bridge, parent, &op(unreadable)) {
        Outcome::Refused(r) => assert_eq!(r.code(), "import_stored_unreadable"),
        Outcome::Ok(_) => panic!("landed an unreadable order"),
    }
    // A new entry with a key this build does not read is no op at all.
    let mut unknown = written.clone();
    unknown["newMarks"] =
        json!([{ "a": [0.0, 0.8], "b": [1.0, 0.8], "letter": "valley", "layers": 2 }]);
    assert!(serde_json::from_value::<Op>(unknown).is_err());
    // A stretch the parent has no crease along.
    written["creases"][0] = json!({ "a": [0.0, 0.75], "b": [1.0, 0.75], "to": "valley" });
    match apply(&mut bridge, parent, &op(written)) {
        Outcome::Refused(r) => assert_eq!(r.code(), "collapse_crease_missing"),
        Outcome::Ok(_) => panic!("landed a stretch of no crease"),
    }
}
