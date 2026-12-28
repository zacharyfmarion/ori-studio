//! Replay the authorable standing-paper examples through the bridge. Compare
//! each committed patch with the same technique on flat material and each
//! stationary face with its pose before the fold.
#![cfg(not(target_arch = "wasm32"))]

use oristudio_fold::{FaceId, reversal::StateRef};
use oristudio_fold_wasm::{
    bridge::Bridge,
    keys::op_from_json,
    ops_crimp_tuck::CompoundTried,
    ops_sinks,
    ops_squash_family::{Pending, VertexTried},
    order_selection::OrderQuery,
    resolve::{Resolved, resolve},
    wire::{Applied, Choices, Op, Outcome, Paper},
};
use serde_json::Value;
use std::{collections::HashMap, fmt::Debug, fs};

fn ok<T: Debug>(out: Outcome<T>) -> T {
    match out {
        Outcome::Ok(value) => value,
        Outcome::Refused(r) => panic!("{r:?}"),
    }
}

fn check_family_queries(b: &mut Bridge, parent: u32, op: &Op, choices: &Choices, wanted: u32) {
    let tried = match op {
        Op::Crimp(crimp) => Some(ok(b.crimp(parent, crimp, choices).unwrap())),
        Op::Tuck(tuck) => Some(ok(b.tuck(parent, tuck, choices).unwrap())),
        _ => None,
    };
    if let Some(tried) = tried {
        let candidates = match tried {
            CompoundTried::Landed(c) => vec![*c],
            CompoundTried::ChooseOrder { candidates, .. } => candidates,
            other => panic!("unexpected {other:?}"),
        };
        assert!(
            candidates
                .iter()
                .any(|c| b.canonical_keys(c.step.state) == b.canonical_keys(wanted))
        );
    }
    if matches!(
        op,
        Op::Petal(_) | Op::RabbitEar(_) | Op::Swivel(_) | Op::Squash(_)
    ) {
        let mut pending = Pending::new();
        let chosen = match ok(pending.try_fold(b, parent, op, choices).unwrap()) {
            VertexTried::Landed(step) => *step,
            VertexTried::Choose(c) => ok(pending
                .pick(b, c.pending, &vec![0; c.components.len()])
                .unwrap()),
        };
        assert_eq!(b.canonical_keys(chosen.state), b.canonical_keys(wanted));
    }
    if matches!(op, Op::Unsink(_) | Op::OpenSink(_) | Op::ClosedSink(_)) {
        let orders = ok(ops_sinks::sink_orders(b, parent, op, choices).unwrap());
        assert!(orders.count.orders > 0);
        let pick =
            ok(
                ops_sinks::sink_pick(b, parent, op, choices, &vec![0; orders.components.len()])
                    .unwrap(),
            );
        let replay = ok(b
            .apply(
                parent,
                op,
                &Choices {
                    completion: pick.completion,
                    ..choices.clone()
                },
            )
            .unwrap());
        assert_eq!(b.canonical_keys(replay.state), b.canonical_keys(wanted));
    }
    if matches!(op, Op::Unsink(_)) {
        assert!(
            !ok(ops_sinks::sunk_points(b, parent, op, choices).unwrap())
                .points
                .is_empty()
        );
    } else {
        ok(b.compound_analysis(parent, op, choices).unwrap());
    }
}

fn check_geometry(b: &Bridge, parent: u32, op: &Op, choices: &Choices, step: &Applied) {
    let saved = op.working_plane().unwrap();
    let StateRef::Spatial(before) = b.state(parent).unwrap() else {
        panic!("flat parent")
    };
    let StateRef::Spatial(after) = b.state(step.state).unwrap() else {
        panic!("lost the standing panel")
    };
    let patch = before.compound_plane(saved.on, saved.seen.into()).unwrap();
    let Resolved::Compound(control) = resolve(patch.flat(), op, choices).unwrap() else {
        panic!("flat control")
    };
    let control = control.apply(patch.flat()).unwrap();
    let plane = before
        .plane_view_of(before.face_at(saved.on).unwrap())
        .unwrap();
    for face in control.state().faces() {
        let points = face
            .ring
            .iter()
            .map(|v| control.state().vertices()[v.0 as usize]);
        let expected = plane
            .frame()
            .pose_of(&control.state().isometry(face.id).unwrap());
        assert!(
            after
                .pose(patch.face_id(face.id))
                .unwrap()
                .distance_on(&expected, points)
                < 1e-8
        );
    }
    let other: Vec<_> = before
        .parts()
        .faces
        .iter()
        .filter(|f| patch.flat().face(f.id).is_none())
        .collect();
    assert!(!other.is_empty());
    for face in other {
        let points = face
            .ring
            .iter()
            .map(|v| before.parts().vertices[v.0 as usize]);
        assert!(
            before
                .pose(face.id)
                .unwrap()
                .distance_on(&after.pose(face.id).unwrap(), points)
                < 1e-8
        );
    }
    for (hinge, angle) in &before.parts().open {
        assert_eq!(after.parts().open.get(hinge), Some(angle));
    }
    let preview = ok(b.action(parent, op, choices).unwrap());
    let committed = ok(b.step_action(step.state).unwrap());
    assert_eq!(preview.spatial, committed.spatial);
    let picture = committed.action.unwrap();
    assert_eq!(picture.line, preview.action.line);
    assert_eq!(picture.moving, preview.action.moving);
    let report = serde_json::to_value(step.compound.as_ref().unwrap()).unwrap();
    for block in report["blocks"].as_array().unwrap() {
        for piece in block.as_array().unwrap() {
            assert!(
                after
                    .face_position(FaceId(piece.as_u64().unwrap() as u32))
                    .is_some()
            );
        }
    }
}

#[test]
fn compound_examples_preview_choose_land_and_replay_the_same_spatial_geometry() {
    for (fixture, placed_steps) in [
        ("compound-folds", 18),
        ("sinks", 8),
        ("pockets", 5),
        ("closed-squash", 2),
    ] {
        let text = fs::read_to_string(format!(
            "{}/../../tests/fixtures/fold-examples/{fixture}-on-standing-paper.osf",
            env!("CARGO_MANIFEST_DIR")
        ))
        .unwrap();
        let file: Value = serde_json::from_str(&text).unwrap();
        let doc = &file["workspace"]["foldSequences"][0];
        let mut b = Bridge::new();
        let paper: Paper = serde_json::from_value(doc["paper"].clone()).unwrap();
        let mut handles = HashMap::new();
        let sheet = ok(b.sheet(&paper)).state;
        let mut count = 0;
        for entry in doc["steps"].as_array().unwrap() {
            let op = op_from_json(entry["op"].clone()).unwrap();
            let choices = entry
                .get("choices")
                .map(|c| serde_json::from_value(c.clone()).unwrap())
                .unwrap_or_default();
            let parent = entry["parent"].as_str().map_or(sheet, |id| handles[id]);
            let step = ok(b.apply(parent, &op, &choices).unwrap());
            if op.is_compound() && op.working_plane().is_some() {
                count += 1;
                check_geometry(&b, parent, &op, &choices, &step);
                let query = OrderQuery {
                    index: if fixture == "closed-squash" {
                        count - 1
                    } else {
                        0
                    },
                    ..Default::default()
                };
                let selected = ok(b.order_selection(parent, &op, &choices, &query).unwrap());
                if fixture == "closed-squash" {
                    // Four brim orders land on the flat patch. Two trap the standing corner.
                    assert_eq!((selected.count.orders, selected.count.exact), (2, true));
                    let saved = op.working_plane().unwrap();
                    let StateRef::Spatial(state) = b.state(parent).unwrap() else {
                        panic!("flat hat")
                    };
                    let patch = state.compound_plane(saved.on, saved.seen.into()).unwrap();
                    let Resolved::Compound(flat) =
                        resolve(patch.flat(), &op, &Choices::default()).unwrap()
                    else {
                        panic!("flat control")
                    };
                    let raw = flat
                        .order_selection(patch.flat(), &OrderQuery::default())
                        .unwrap()
                        .count;
                    assert_eq!((raw.orders, raw.exact), (4, true));
                    let flat_orders: Vec<_> = (0..raw.orders)
                        .map(|index| {
                            flat.order_selection(
                                patch.flat(),
                                &OrderQuery {
                                    index,
                                    ..Default::default()
                                },
                            )
                            .unwrap()
                            .completion
                        })
                        .collect();
                    let mut blocked = 0;
                    for completion in flat_orders {
                        let asked = Choices {
                            completion,
                            ..choices.clone()
                        };
                        if let Outcome::Refused(no) = b.apply(parent, &op, &asked).unwrap() {
                            let Outcome::Refused(picture) = b.action(parent, &op, &asked).unwrap()
                            else {
                                panic!("preview showed a trapped order")
                            };
                            assert_eq!(no.code(), picture.code());
                            blocked += 1;
                        }
                    }
                    assert_eq!(blocked, 2);
                    let mut pending = Pending::new();
                    let VertexTried::Choose(list) = ok(pending
                        .try_fold(&mut b, parent, &op, &Choices::default())
                        .unwrap())
                    else {
                        panic!("hat has two orders")
                    };
                    assert_eq!(list.components, vec![2]);
                    let picked = ok(pending
                        .pick(&mut b, list.pending, &[query.index as usize])
                        .unwrap());
                    assert_eq!(b.canonical_keys(picked.state), b.canonical_keys(step.state));
                    assert!(matches!(
                        pending.pick(&mut b, list.pending, &[2]).unwrap(),
                        Outcome::Refused(_)
                    ));
                    assert!(pending.release(list.pending));
                }
                let replay = ok(b
                    .apply(
                        parent,
                        &op,
                        &Choices {
                            completion: selected.completion.clone(),
                            ..choices.clone()
                        },
                    )
                    .unwrap());
                assert_eq!(b.canonical_keys(step.state), b.canonical_keys(replay.state));
                let preferred = OrderQuery {
                    prefer: Some(selected.relations.clone()),
                    ..Default::default()
                };
                assert_eq!(
                    ok(b.order_selection(parent, &op, &choices, &preferred)
                        .unwrap())
                    .relations,
                    selected.relations
                );
                check_family_queries(&mut b, parent, &op, &choices, step.state);
            }
            handles.insert(entry["id"].as_str().unwrap(), step.state);
        }
        assert_eq!(count, placed_steps, "{fixture}");
    }
}

/// On standing paper, a swivel's valley named by the crease behind its flap
/// reads as it does on flat paper: both readings checked against the other
/// panels, the one read behind landing the flap's own swivel.
#[test]
fn a_swivels_valley_reads_both_ways_on_standing_paper() {
    let text = fs::read_to_string(format!(
        "{}/../../tests/fixtures/fold-examples/pockets-on-standing-paper.osf",
        env!("CARGO_MANIFEST_DIR")
    ))
    .unwrap();
    let file: Value = serde_json::from_str(&text).unwrap();
    let doc = &file["workspace"]["foldSequences"][0];
    let mut b = Bridge::new();
    let paper: Paper = serde_json::from_value(doc["paper"].clone()).unwrap();
    let sheet = ok(b.sheet(&paper)).state;
    let mut handles = HashMap::new();
    let mut found = None;
    for entry in doc["steps"].as_array().unwrap() {
        let parent = entry["parent"].as_str().map_or(sheet, |id| handles[id]);
        let op = op_from_json(entry["op"].clone()).unwrap();
        let choices: Choices = entry
            .get("choices")
            .map(|c| serde_json::from_value(c.clone()).unwrap())
            .unwrap_or_default();
        let step = ok(b.apply(parent, &op, &choices).unwrap());
        handles.insert(entry["id"].as_str().unwrap(), step.state);
        if entry["op"]["via"] == "valley-mountain" && entry["op"].get("otherEnd").is_none() {
            found = Some((parent, entry["op"].clone(), choices, step.state));
            break;
        }
    }
    let (parent, own, choices, landed) = found.expect("a swivel by its valley and mountain");
    let mut across = own.clone();
    across["valley"] =
        serde_json::json!({ "line": { "via": "free", "through": [[0.25, 0.25], [0.4, 0.25]] } });
    let asked = |b: &Bridge, op: &Value| {
        serde_json::to_value(ok(b
            .compound_analysis(parent, &op_from_json(op.clone()).unwrap(), &choices)
            .unwrap()))
        .unwrap()
    };
    let a = asked(&b, &across);
    assert_eq!(a["valleys"], serde_json::json!([true, true]), "{a}");
    assert_eq!(a["valley_on"], "front");
    assert_eq!(a["valley_picked"], "behind");
    let mut behind = across;
    behind["valleyOn"] = serde_json::json!("behind");
    assert_eq!(asked(&b, &behind)["valley_on"], "behind");
    let read = ok(b
        .apply(parent, &op_from_json(behind).unwrap(), &choices)
        .unwrap());
    assert_eq!(b.canonical_keys(read.state), b.canonical_keys(landed));
}
