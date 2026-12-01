//! The reach each way across the bridge, natively
//! (`implementation-plans/fold-3d-folds.md`, "Setting the angle", "Motion
//! (D1′)", "The detent"), and what a fold that stands stores
//! (`crate::spatial::standing`), with ops spelled as the document stores them
//! and read as the bridge reads one from JavaScript.
//!
//! What holds:
//!
//! - on a flat parent a fold along a line turns the whole half turn each
//!   way, whatever angle and landing the op stores and whichever kind it is;
//! - a standing flap leant over the base stops one unit short of 135°, at a
//!   turn of 45° less one unit, with the faces in the way and the angle the
//!   op stores (134.9999999°); the fold by the limit lands, one unit past it
//!   is refused there, and the other way's limit lands too;
//! - carried paper meeting paper face on stops on its unit, 135° exactly,
//!   and the fold by it lands;
//! - paper hinged on the line met at the hinges' own limit is no stop: the
//!   limit is the extent, which lands, and one unit past it is refused; the
//!   reach names that paper (`at_limit`), as it does a second layer met at
//!   180°, along a line and for a fold that stands, and names nothing over
//!   single paper;
//! - a way that cannot fold carries its refusal, the other way its reach;
//! - a crease folded flat has no room its own way, and swings round the
//!   other way to a whole turn less one unit, which lands folded flat;
//! - a fold along a crease moves the side its `moving` names and the layers
//!   its seed names, as a fold along a line does (plan, "Swap and Layers
//!   along a crease"), on flat paper and on a 3D state: the other side of a
//!   precrease, either layer of two or both, and the layer a precrease's own
//!   layer covers, along that precrease's line; a crease no layer of the
//!   fold turns, or a `moving` off the plane of `on`, is refused;
//! - set to 0° it does Unfold's work on a 3D state, and set to 180° Refold's,
//!   which a 3D parent refuses as `placed_parent`; what it moves is the flap
//!   at `on` and what its closure takes, which Unfold reaches with a seed
//!   naming those flaps.

#![cfg(not(target_arch = "wasm32"))]

use oristudio_fold::FaceId;
use oristudio_fold::reversal::StateRef;
use oristudio_fold_wasm::bridge::Bridge;
use oristudio_fold_wasm::keys::op_from_json;
use oristudio_fold_wasm::wire::{BridgeError, Choices, Op, Outcome, Paper, Point};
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

fn applied(bridge: &mut Bridge, state: u32, step: &Value) -> Result<Value, BridgeError> {
    bridge
        .apply(state, &op(step.clone()), &Choices::default())
        .map(|outcome| json_of(&outcome))
}

fn land(bridge: &mut Bridge, state: u32, step: Value) -> u32 {
    match bridge.apply(state, &op(step.clone()), &Choices::default()) {
        Ok(Outcome::Ok(applied)) => applied.state,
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

fn reach(bridge: &Bridge, state: u32, step: &Value) -> Value {
    json_of(
        &bridge
            .reach(state, &op(step.clone()), &Choices::default())
            .unwrap_or_else(|e| panic!("{step}: {e}")),
    )
}

fn keys(bridge: &Bridge, state: u32) -> Vec<String> {
    let mut keys = bridge
        .canonical_keys(state)
        .unwrap_or_else(|e| panic!("{e}"));
    keys.sort_unstable();
    keys
}

/// The face of a held state strictly containing the sheet point.
fn face(bridge: &Bridge, state: u32, p: Point) -> FaceId {
    let found = match bridge.state(state).unwrap_or_else(|e| panic!("{e}")) {
        StateRef::Flat(flat) => flat.face_at(p),
        StateRef::Spatial(spatial) => spatial.face_at(p),
    };
    found.unwrap_or_else(|| panic!("no face at {p:?}"))
}

/// A valley along the vertical line `x` through these two heights, with
/// these 3D fields.
fn along(x: f64, [low, high]: [f64; 2], moving: [f64; 2], extra: Value) -> Value {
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
}

/// The fold that stands along the crease through `at`, the flap at `on` set
/// to `angle` of `kind`, as the document stores one: its `moving` and its
/// seed both name the flap at `on`.
fn stands(kind: &str, at: [f64; 2], on: [f64; 2], angle: f64) -> Value {
    json!({
        "kind": kind,
        "line": { "via": "crease", "at": at },
        "moving": on,
        "seed": { "scope": "flaps", "at": [on] },
        "angle": angle,
        "on": on
    })
}

/// A valley or mountain along the crease through `at`, read in the plane of
/// the face at `on`, set to `angle`, moving the side at `moving` and the
/// layers `seed` names.
fn along_crease(
    kind: &str,
    at: [f64; 2],
    on: [f64; 2],
    moving: [f64; 2],
    seed: Value,
    angle: f64,
) -> Value {
    json!({
        "kind": kind,
        "line": { "via": "crease", "at": at },
        "moving": moving,
        "seed": seed,
        "angle": angle,
        "on": on
    })
}

/// A way's reach that nothing stops, a turn of `units` either way.
fn whole(units: u64) -> Value {
    json!({ "status": "ok", "extent": units, "limit": units, "stop": null })
}

/// A way's reach that nothing stops before its extent, `units`, where it
/// meets paper other than the hinge's own: the moving face `moving` and the
/// face `met`, at `detent`, which a turn past the extent is refused at.
fn met_at_limit(units: u64, detent: u64, moving: FaceId, met: FaceId) -> Value {
    json!({
        "status": "ok", "extent": units, "limit": units, "stop": null,
        "at_limit": {
            "detent": detent,
            "code": "fold_sweeps_through_paper",
            "faces": [moving, met]
        }
    })
}

const HALF_TURN: u64 = 1_800_000_000;

/// On flat paper every face lies in a plane through the line, so nothing is
/// ever in the way: the whole half turn each way. The reach is the located
/// line's, so the angle the op stores, a tuck's landing and the op's own
/// kind do not change it.
#[test]
fn a_flat_parents_fold_turns_the_whole_half_turn_each_way() {
    let mut bridge = Bridge::new();
    let sheet = square(&mut bridge);
    let book = along(0.5, [0.0, 1.0], [0.75, 0.5], json!({}));
    let expected =
        json!({ "status": "ok", "valley": whole(HALF_TURN), "mountain": whole(HALF_TURN) });
    assert_eq!(reach(&bridge, sheet, &book), expected);
    let mut asked = along(
        0.5,
        [0.0, 1.0],
        [0.75, 0.5],
        json!({ "angle": 45.0, "on": [0.75, 0.5] }),
    );
    assert_eq!(reach(&bridge, sheet, &asked), expected, "{asked}");
    asked["kind"] = json!("mountain");
    assert_eq!(reach(&bridge, sheet, &asked), expected, "{asked}");

    // A tuck's landing is set aside: folded flat, the strip beyond y = 0.8
    // of the bottom strip folded over could tuck, and its reach is the line's.
    let folded = land(
        &mut bridge,
        sheet,
        json!({
            "kind": "valley",
            "line": { "via": "free", "through": [[0.0, 0.35], [1.0, 0.35]] },
            "moving": [0.5, 0.1],
            "seed": { "scope": "all" }
        }),
    );
    let tucked = json!({
        "kind": "valley",
        "line": { "via": "free", "through": [[0.0, 0.8], [1.0, 0.8]] },
        "moving": [0.5, 0.9],
        "seed": { "scope": "all" },
        "landing": { "kind": "against", "targets": [[0.5, 0.175]] }
    });
    let outer = json!({
        "kind": "valley",
        "line": { "via": "free", "through": [[0.0, 0.8], [1.0, 0.8]] },
        "moving": [0.5, 0.9],
        "seed": { "scope": "all" }
    });
    assert_eq!(
        reach(&bridge, folded, &tucked),
        reach(&bridge, folded, &outer)
    );
    // Folded flat the top meets the strip, a second layer that stays, at
    // the hinge's own limit: no stop, but the paper there is named. Single
    // paper meets only the hinge's own piece there: nothing named (above).
    assert_eq!(
        reach(&bridge, folded, &outer)["valley"],
        met_at_limit(
            HALF_TURN,
            HALF_TURN,
            face(&bridge, folded, [0.5, 0.9]),
            face(&bridge, folded, [0.5, 0.1])
        )
    );
}

/// The square with the left quarter folded flat, the right quarter raised
/// to 90° and that flap's outer half folded in by 90° in its own plane: the
/// state `tests/spatial.rs` leans over the base.
fn edged(bridge: &mut Bridge) -> u32 {
    let sheet = square(bridge);
    let quartered = land(
        bridge,
        sheet,
        along(0.25, [0.0, 1.0], [0.1, 0.5], json!({})),
    );
    let standing = land(
        bridge,
        quartered,
        along(
            0.75,
            [0.0, 1.0],
            [0.9, 0.5],
            json!({ "angle": 90.0, "on": [0.9, 0.5] }),
        ),
    );
    land(
        bridge,
        standing,
        along(
            0.875,
            [0.2, 0.8],
            [0.95, 0.5],
            json!({ "angle": 90.0, "on": [0.8, 0.5] }),
        ),
    )
}

/// The flap standing at 90°, leant over the base: its folded-in half meets
/// the base when the flap stands at 135°, a turn of 45°. That stop is not
/// face on, so the fold goes one unit short of it (plan, "The detent"):
/// 449_999_999, which the op stores as 134.9999999°. The other way swings
/// the flap through flat to a mountain folded flat with nothing in the way,
/// 270°. The answer is the same whatever angle the op stores, and it agrees
/// with the fold: the limit lands each way, and one unit past the valley's
/// limit is refused at its stop.
#[test]
fn a_standing_flap_leant_over_the_base_stops_one_unit_short_of_135() {
    let mut bridge = Bridge::new();
    let edged = edged(&mut bridge);
    let tip = face(&bridge, edged, [0.95, 0.5]);
    let crease = [0.75, 0.5];
    let on = [0.8, 0.5];
    let answer = reach(&bridge, edged, &stands("valley", crease, on, 150.0));
    let valley = |angle: f64| json!({ "kind": "valley", "angle": angle });
    let mountain = |angle: f64| json!({ "kind": "mountain", "angle": angle });
    assert_eq!(answer["status"], json!("ok"), "{answer}");
    assert_eq!(answer["standing"], valley(90.0));
    let leant = &answer["valley"];
    assert_eq!(
        leant,
        &json!({
            "status": "ok",
            "extent": 900_000_000,
            "limit": 449_999_999,
            "stop": {
                "detent": 449_999_999,
                "code": "fold_sweeps_through_paper",
                "faces": leant["stop"]["faces"],
                "to": valley(134.9999999)
            },
            "to": { "extent": valley(180.0), "limit": valley(134.9999999) }
        }),
        "{answer}"
    );
    // The moving face is the flap's folded-in tip; the face in its way is
    // the base's, which the refused fold names too.
    assert_eq!(leant["stop"]["faces"][0], json!(tip), "{answer}");
    let in_the_way = leant["stop"]["faces"][1].clone();
    // Folded flat the other way, the flap meets paper at the hinge's own
    // limit, not face on: named one unit short of it, while the limit stays
    // the extent, which lands (below).
    let swung = &answer["mountain"]["at_limit"];
    assert_eq!(
        answer["mountain"],
        json!({
            "status": "ok",
            "extent": 2_700_000_000u64,
            "limit": 2_700_000_000u64,
            "stop": null,
            "at_limit": {
                "detent": 2_699_999_999u64,
                "code": "fold_sweeps_through_paper",
                "faces": swung["faces"],
                "to": mountain(179.9999999)
            },
            "to": { "extent": mountain(180.0), "limit": mountain(180.0) }
        }),
        "{answer}"
    );
    let flap = [face(&bridge, edged, on), tip];
    assert!(
        flap.iter().any(|&f| swung["faces"][0] == json!(f)),
        "{answer}"
    );
    for asked in [
        stands("valley", crease, on, 180.0),
        stands("valley", crease, on, 90.0),
        stands("mountain", crease, on, 30.0),
    ] {
        assert_eq!(reach(&bridge, edged, &asked), answer, "{asked}");
    }

    // The fold agrees: the limit each way lands; one unit past the valley's
    // is refused at the stop, naming the same faces.
    land(
        &mut bridge,
        edged,
        stands("valley", crease, on, 134.9999999),
    );
    land(&mut bridge, edged, stands("mountain", crease, on, 180.0));
    let past = refused(&mut bridge, edged, stands("valley", crease, on, 135.0));
    assert_eq!(
        past["refusal"],
        json!({ "code": "fold_sweeps_through_paper", "turn": 449_999_999 }),
        "{past}"
    );
    let named = past["faces"].as_array().cloned().unwrap_or_default();
    assert!(
        named.contains(&json!(tip)) && named.contains(&in_the_way),
        "{past}"
    );
}

/// The square with its right half raised 90° (A), and on A the paper beyond
/// sheet x = 0.75 (B) turned 135° toward A's front: B lies in the plane
/// z = x − 0.25, through the table line x = 0.25 (the engine's leaning strip,
/// `oristudio-fold/tests/spatial_fold.rs`, on the square).
fn leaning(bridge: &mut Bridge) -> u32 {
    let sheet = square(bridge);
    let a = land(
        bridge,
        sheet,
        along(
            0.5,
            [0.0, 1.0],
            [0.75, 0.5],
            json!({ "angle": 90.0, "on": [0.75, 0.5] }),
        ),
    );
    land(
        bridge,
        a,
        along(
            0.75,
            [0.2, 0.8],
            [0.9, 0.5],
            json!({ "angle": 135.0, "on": [0.6, 0.5] }),
        ),
    )
}

/// Turning the table beyond x = 0.25 up carries A and B. B, at 45° from the
/// table's moving side, comes to lie on the paper that stays after a turn of
/// 135°: a face-on stop, whose detent is the coplanar moment to the nearest
/// unit, so 135° stays 1_350_000_000 (plan, "The detent"). The fold by it
/// lands, one unit past it is refused there; the mountain way is clear.
#[test]
fn a_face_on_stop_at_135_stays_on_its_unit() {
    let mut bridge = Bridge::new();
    let leaning = leaning(&mut bridge);
    let up = |angle: Option<f64>| {
        let mut step = along(0.25, [0.0, 1.0], [0.4, 0.5], json!({ "on": [0.4, 0.5] }));
        if let Some(angle) = angle {
            step["angle"] = json!(angle);
        }
        step
    };
    let (b, staying) = (
        face(&bridge, leaning, [0.9, 0.5]),
        face(&bridge, leaning, [0.1, 0.5]),
    );
    let answer = reach(&bridge, leaning, &up(None));
    assert_eq!(
        answer,
        json!({
            "status": "ok",
            "valley": {
                "status": "ok",
                "extent": HALF_TURN,
                "limit": 1_350_000_000,
                "stop": {
                    "detent": 1_350_000_000,
                    "code": "fold_sweeps_through_paper",
                    "faces": [b, staying]
                }
            },
            "mountain": whole(HALF_TURN)
        }),
        "{answer}"
    );
    let landed = land(&mut bridge, leaning, up(Some(135.0)));
    assert_eq!(
        json_of(&bridge.summary(landed).unwrap_or_else(|e| panic!("{e}")))["spatial"],
        json!(true)
    );
    let past = refused(&mut bridge, leaning, up(Some(135.0000001)));
    assert_eq!(
        past["refusal"],
        json!({ "code": "fold_sweeps_through_paper", "turn": 1_350_000_000 }),
        "{past}"
    );
    assert!(
        past["fixes"].as_array().is_some_and(
            |fixes| fixes.contains(&json!({ "fix": "stop_at", "turn": 1_350_000_000 }))
        ),
        "{past}"
    );
}

/// Paper hinged on the line and standing in the sweep meets the moving paper
/// at the hinges' own limit: the left half folded toward the right half
/// standing at 90°. A meeting at the extent is the landing's, not a stop, so
/// the limit is the extent and `stop` is null; the paper met there is named
/// (`at_limit`, #679's plan issue 3), the right half, face on at 90° the
/// valley way and at 270° the mountain way. The fold by the extent lands
/// (flat, off the table, so with `up`); one unit past it is refused where
/// the paper meets, as `at_limit` says.
#[test]
fn a_way_that_meets_paper_at_its_extent_has_the_extent_as_its_limit() {
    let mut bridge = Bridge::new();
    let sheet = square(&mut bridge);
    let raised = land(
        &mut bridge,
        sheet,
        along(
            0.5,
            [0.0, 1.0],
            [0.75, 0.5],
            json!({ "angle": 90.0, "on": [0.75, 0.5] }),
        ),
    );
    let toward = |extra: Value| {
        let mut step = along(0.5, [0.0, 1.0], [0.25, 0.5], json!({ "on": [0.25, 0.5] }));
        if let (Some(step), Some(extra)) = (step.as_object_mut(), extra.as_object()) {
            step.extend(extra.clone());
        }
        step
    };
    let (left, right) = (
        face(&bridge, raised, [0.25, 0.5]),
        face(&bridge, raised, [0.75, 0.5]),
    );
    assert_eq!(
        reach(&bridge, raised, &toward(json!({}))),
        json!({
            "status": "ok",
            "valley": met_at_limit(900_000_000, 900_000_000, left, right),
            "mountain": met_at_limit(2_700_000_000, 2_700_000_000, left, right)
        })
    );
    land(
        &mut bridge,
        raised,
        toward(json!({ "angle": 90.0, "up": "front" })),
    );
    let past = refused(
        &mut bridge,
        raised,
        toward(json!({ "angle": 90.0000001, "up": "front" })),
    );
    assert_eq!(
        past["refusal"],
        json!({ "code": "fold_sweeps_through_paper", "turn": 900_000_000 }),
        "{past}"
    );
    let mut named = past["faces"].as_array().cloned().unwrap_or_default();
    named.sort_by_key(|f| f.as_u64());
    let mut expected = vec![json!(left), json!(right)];
    expected.sort_by_key(|f| f.as_u64());
    assert_eq!(named, expected, "{past}");

    // The fold that stands on that crease, the right half set from 90°: the
    // valley way meets the left half at 180°, the mountain way swings round
    // to it at −180°.
    let answer = reach(
        &bridge,
        raised,
        &stands("valley", [0.5, 0.5], [0.75, 0.5], 180.0),
    );
    for (way, extent) in [("valley", 900_000_000u64), ("mountain", 2_700_000_000)] {
        let at_limit = &answer[way]["at_limit"];
        assert_eq!(at_limit["faces"], json!([right, left]), "{way}: {answer}");
        assert_eq!(at_limit["detent"], json!(extent), "{way}: {answer}");
        assert_eq!(answer[way]["stop"], Value::Null, "{way}: {answer}");
        assert_eq!(answer[way]["limit"], json!(extent), "{way}: {answer}");
    }
}

/// A way whose paper cannot fold at all carries its refusal, with its fixes,
/// beside the other way's reach: the top layer of the book fold folded down
/// would take the layer under it along, which a closure of `refuse` refuses;
/// folded up it turns the whole half turn. The refusal is the one the fold
/// gives. Paper held by a crease off the line is refused both ways.
#[test]
fn a_way_that_cannot_fold_carries_its_refusal() {
    let mut bridge = Bridge::new();
    let sheet = square(&mut bridge);
    let book = land(
        &mut bridge,
        sheet,
        along(0.5, [0.0, 1.0], [0.75, 0.5], json!({})),
    );
    let top = |kind: &str| {
        json!({
            "kind": kind,
            "line": { "via": "free", "through": [[0.25, 0.0], [0.25, 1.0]] },
            "seed": { "scope": "flaps", "at": [[0.9, 0.5]] },
            "closure": "refuse"
        })
    };
    let answer = reach(&bridge, book, &top("valley"));
    // Folded up flat it meets the layer under it, which stays, at 180°.
    assert_eq!(
        answer["valley"],
        met_at_limit(
            HALF_TURN,
            HALF_TURN,
            face(&bridge, book, [0.9, 0.5]),
            face(&bridge, book, [0.1, 0.5])
        ),
        "{answer}"
    );
    let down = &answer["mountain"];
    assert_eq!(down["status"], json!("refused"), "{answer}");
    assert_eq!(down["refusal"]["code"], json!("closure_adds_flaps"));
    assert_eq!(down["fixes"][0]["fix"], json!("include_flaps"), "{answer}");
    assert_eq!(reach(&bridge, book, &top("mountain")), answer);
    // The fold's own refusal, whose fixes add the other direction: the
    // reach answers that as the other way.
    let folded = refused(&mut bridge, book, top("mountain"));
    assert_eq!(folded["refusal"], down["refusal"], "{folded}");
    assert_eq!(
        folded["fixes"],
        json!([down["fixes"][0], { "fix": "opposite_direction" }]),
        "{folded}"
    );

    // Across the raised half low down, its free edge moving: still joined
    // to the base along its whole edge, so held, either way.
    let raised = land(
        &mut bridge,
        sheet,
        along(
            0.5,
            [0.0, 1.0],
            [0.75, 0.5],
            json!({ "angle": 90.0, "on": [0.75, 0.5] }),
        ),
    );
    let across = json!({
        "kind": "valley",
        "line": { "via": "free", "through": [[0.5, 0.5], [1.0, 0.5]] },
        "moving": [0.75, 0.9],
        "seed": { "scope": "all" },
        "on": [0.75, 0.25]
    });
    let held = reach(&bridge, raised, &across);
    assert_eq!(held["status"], json!("ok"), "{held}");
    for way in ["valley", "mountain"] {
        assert_eq!(held[way]["status"], json!("refused"), "{held}");
        assert_eq!(held[way]["refusal"]["code"], json!("fold_paper_held"));
        assert!(
            held[way]["edges"]
                .as_array()
                .is_some_and(|edges| !edges.is_empty()),
            "{held}"
        );
    }
}

/// A crease folded flat cannot turn further its own way: no room, and the
/// angle it stores there is where it stands. The other way unfolds it and
/// swings it on round under the paper, a whole turn less one unit. The
/// whole answer is refused when the crease is not there, and a fold along
/// a crease with no `on`, or an op that does not turn, is the caller's
/// mistake.
#[test]
fn a_crease_folded_flat_has_no_room_its_own_way() {
    let mut bridge = Bridge::new();
    let sheet = square(&mut bridge);
    let book = land(
        &mut bridge,
        sheet,
        along(0.5, [0.0, 1.0], [0.75, 0.5], json!({})),
    );
    let answer = reach(
        &bridge,
        book,
        &stands("valley", [0.5, 0.5], [0.75, 0.5], 180.0),
    );
    let valley = json!({ "kind": "valley", "angle": 180.0 });
    let under = json!({ "kind": "mountain", "angle": 179.9999999 });
    assert_eq!(
        answer,
        json!({
            "status": "ok",
            "standing": valley,
            "valley": {
                "status": "ok", "extent": 0, "limit": 0, "stop": null,
                "to": { "extent": valley, "limit": valley }
            },
            "mountain": {
                "status": "ok", "extent": 3_599_999_999u64, "limit": 3_599_999_999u64, "stop": null,
                "to": { "extent": under, "limit": under }
            }
        }),
        "{answer}"
    );
    // The other way's limit lands, folded flat under the paper by Edit's
    // flat snap; a mountain at 180° is a whole turn away, which no turn is.
    let swung = applied(
        &mut bridge,
        book,
        &stands("mountain", [0.5, 0.5], [0.75, 0.5], 179.9999999),
    )
    .unwrap_or_else(|e| panic!("{e}"));
    assert_eq!(
        swung["spatial"]["hinges"][0]["to"],
        json!(-1_800_000_000),
        "{swung}"
    );
    let whole_turn = refused(
        &mut bridge,
        book,
        stands("mountain", [0.5, 0.5], [0.75, 0.5], 180.0),
    );
    assert_eq!(
        whole_turn["refusal"],
        json!({ "code": "invalid_turn", "units": -3_600_000_000i64 })
    );

    let nowhere = reach(
        &bridge,
        book,
        &stands("valley", [0.3, 0.5], [0.75, 0.5], 90.0),
    );
    assert_eq!(
        nowhere,
        json!({ "status": "refused", "refusal": { "code": "crease_not_found", "point": [0.3, 0.5] },
                "fixes": [], "faces": [], "vertices": [] }),
        "{nowhere}"
    );
    let mut no_on = stands("valley", [0.5, 0.5], [0.75, 0.5], 90.0);
    no_on.as_object_mut().map(|step| step.remove("on"));
    let thrown = bridge.reach(book, &op(no_on), &Choices::default()).err();
    assert_eq!(
        thrown.as_ref().map(BridgeError::code),
        Some("invalid_input")
    );
    let turn = op(json!({ "kind": "turn", "axis": "vertical" }));
    let thrown = bridge.reach(book, &turn, &Choices::default()).err();
    assert_eq!(
        thrown.as_ref().map(BridgeError::code),
        Some("invalid_input")
    );
}

/// The book (x = 0.5, the right half over the left) with x = 0.25 creased
/// through both layers, on flat paper: two layers left of the crease, which
/// only the spine joins, so either can turn alone. The lower layer is the
/// sheet's left half; the upper is its right half, turned over, so the
/// upper layer's sheet point (x, y) lies over the lower's (1 - x, y).
fn creased_book(bridge: &mut Bridge) -> u32 {
    let sheet = square(bridge);
    let book = land(
        bridge,
        sheet,
        along(0.5, [0.0, 1.0], [0.75, 0.5], json!({})),
    );
    land(
        bridge,
        book,
        json!({
            "kind": "precrease",
            "line": { "via": "free", "through": [[0.25, 0.0], [0.25, 1.0]] },
            "direction": "valley",
            "moving": [0.1, 0.5],
            "seed": { "scope": "all" }
        }),
    )
}

/// The lower layer's sheet points: beside the crease on the far side, on
/// the crease, and on the near side; the upper layer's over them.
const LOW: ([f64; 2], [f64; 2], [f64; 2]) = ([0.1, 0.5], [0.25, 0.5], [0.4, 0.5]);
const HIGH: ([f64; 2], [f64; 2], [f64; 2]) = ([0.9, 0.5], [0.75, 0.5], [0.6, 0.5]);

/// A fold along a crease moves the side its `moving` names, as a fold along
/// a line does (Swap): along the creased book's crease, the spine's side
/// turns with `moving` there, whichever face `on` names, and lands what the
/// fold along the same line lands.
#[test]
fn a_fold_along_a_crease_moves_the_side_its_moving_names() {
    let mut bridge = Bridge::new();
    let creased = creased_book(&mut bridge);
    let (far, crease, near) = LOW;
    for angle in [90.0, 180.0] {
        let by_line = land(
            &mut bridge,
            creased,
            along(
                0.25,
                [0.0, 1.0],
                near,
                json!({ "angle": angle, "on": near }),
            ),
        );
        for on in [far, near] {
            let swapped = land(
                &mut bridge,
                creased,
                along_crease("valley", crease, on, near, json!({ "scope": "all" }), angle),
            );
            assert_eq!(
                keys(&bridge, swapped),
                keys(&bridge, by_line),
                "on {on:?} at {angle}"
            );
        }
    }
}

/// A fold along a crease moves the layers its seed names, as a fold along a
/// line does: along the creased book's crease, at 90°, both layers' far
/// sides, the upper alone, or the lower alone, each landing what the fold
/// along the same line with that seed lands. The crease set to the angle is
/// the one named; a layer turning without it turns by the angle that crease
/// would be set to, the other way round on a layer turned over: the lower
/// layer, under the upper, can only go down, which the upper's crease names
/// a valley.
#[test]
fn a_fold_along_a_crease_moves_the_layers_its_seed_names() {
    let mut bridge = Bridge::new();
    let creased = creased_book(&mut bridge);
    let (low_far, low_crease, _) = LOW;
    let (high_far, high_crease, _) = HIGH;
    let flaps = |at: [f64; 2]| json!({ "scope": "flaps", "at": [at] });
    let line = |kind: &str, on: [f64; 2], seed: Value| {
        json!({
            "kind": kind,
            "line": { "via": "free", "through": [[0.25, 0.0], [0.25, 1.0]] },
            "moving": on,
            "seed": seed,
            "angle": 90.0,
            "on": on
        })
    };
    // Both: the lower crease to a valley, up.
    let both = land(
        &mut bridge,
        creased,
        along_crease(
            "valley",
            low_crease,
            low_far,
            low_far,
            json!({ "scope": "all" }),
            90.0,
        ),
    );
    let both_by_line = land(
        &mut bridge,
        creased,
        line("valley", low_far, json!({ "scope": "all" })),
    );
    assert_eq!(keys(&bridge, both), keys(&bridge, both_by_line));
    // The upper alone, up: its crease to a mountain, read on its front,
    // which faces down.
    let upper = land(
        &mut bridge,
        creased,
        along_crease(
            "mountain",
            high_crease,
            high_far,
            high_far,
            flaps(high_far),
            90.0,
        ),
    );
    let upper_by_line = land(
        &mut bridge,
        creased,
        line("mountain", high_far, flaps(high_far)),
    );
    assert_eq!(keys(&bridge, upper), keys(&bridge, upper_by_line));
    assert_ne!(keys(&bridge, upper), keys(&bridge, both));
    // The lower alone, along the upper's crease: down, under the upper,
    // which that crease names a valley; a mountain would take it up into the
    // upper layer.
    let lower = land(
        &mut bridge,
        creased,
        along_crease(
            "valley",
            high_crease,
            high_far,
            low_far,
            flaps(low_far),
            90.0,
        ),
    );
    let lower_by_line = land(
        &mut bridge,
        creased,
        line("mountain", low_far, flaps(low_far)),
    );
    assert_eq!(keys(&bridge, lower), keys(&bridge, lower_by_line));
    assert_ne!(keys(&bridge, lower), keys(&bridge, upper));
}

/// The same choices on a 3D state, in the plane of `on`: the spine's strip
/// raised (x = 0.4 creased, the strip beyond it turned to 90°), then
/// x = 0.2 creased on the table through both layers. Along that crease the
/// far side turns, or the near side with `moving` there, both layers or
/// either alone, each as the fold along the same line in that plane; a
/// `moving` off that plane is refused.
#[test]
fn a_fold_along_a_crease_chooses_its_side_and_layers_on_a_3d_state() {
    let mut bridge = Bridge::new();
    let creased = creased_book(&mut bridge);
    let precrease = |x: f64, moving: [f64; 2], on: Option<[f64; 2]>| {
        let mut step = json!({
            "kind": "precrease",
            "line": { "via": "free", "through": [[x, 0.0], [x, 1.0]] },
            "direction": "valley",
            "moving": moving,
            "seed": { "scope": "all" }
        });
        if let Some(on) = on {
            step["on"] = json!(on);
        }
        step
    };
    let strip = land(&mut bridge, creased, precrease(0.4, [0.45, 0.5], None));
    let raised = land(
        &mut bridge,
        strip,
        along(
            0.4,
            [0.0, 1.0],
            [0.45, 0.5],
            json!({ "angle": 90.0, "on": [0.45, 0.5] }),
        ),
    );
    let table = land(
        &mut bridge,
        raised,
        precrease(0.2, [0.1, 0.5], Some([0.1, 0.5])),
    );
    let (far, crease, near) = ([0.1, 0.5], [0.2, 0.5], [0.3, 0.5]);
    let (high_far, high_crease) = ([0.9, 0.5], [0.8, 0.5]);
    let flaps = |at: [f64; 2]| json!({ "scope": "flaps", "at": [at] });
    let line = |kind: &str, on: [f64; 2], moving: [f64; 2], seed: Value| {
        json!({
            "kind": kind,
            "line": { "via": "free", "through": [[0.2, 0.0], [0.2, 1.0]] },
            "moving": moving,
            "seed": seed,
            "angle": 90.0,
            "on": on
        })
    };
    let all = json!({ "scope": "all" });
    for (case, by_crease, by_line) in [
        (
            "both layers, the far side",
            along_crease("valley", crease, far, far, all.clone(), 90.0),
            line("valley", far, far, all.clone()),
        ),
        (
            "both layers, the near side",
            along_crease("valley", crease, far, near, all.clone(), 90.0),
            line("valley", far, near, all.clone()),
        ),
        (
            "the upper layer",
            along_crease(
                "mountain",
                high_crease,
                high_far,
                high_far,
                flaps(high_far),
                90.0,
            ),
            line("mountain", high_far, high_far, flaps(high_far)),
        ),
        (
            "the lower layer, along the upper's crease",
            along_crease("valley", high_crease, high_far, far, flaps(far), 90.0),
            line("mountain", far, far, flaps(far)),
        ),
    ] {
        let folded = land(&mut bridge, table, by_crease);
        let lined = land(&mut bridge, table, by_line);
        assert_eq!(keys(&bridge, folded), keys(&bridge, lined), "{case}");
    }
    // A `moving` on the raised strip, off the table's plane.
    let off_plane = refused(
        &mut bridge,
        table,
        along_crease("valley", crease, far, [0.45, 0.5], all, 90.0),
    );
    assert_eq!(
        off_plane["refusal"]["code"],
        json!("not_in_plane"),
        "{off_plane}"
    );
}

/// Unfold and Refold refuse a 3D parent (`placed_parent`), and a fold that
/// stands does their work there: set to 0° it unfolds a folded crease's
/// flap, and set to 180° it refolds a precrease, landing what Unfold or
/// Refold on the flat state, then the same raise, lands, `fs1` and all.
#[test]
fn a_fold_that_stands_unfolds_and_refolds_on_a_3d_state() {
    let mut bridge = Bridge::new();
    let sheet = square(&mut bridge);
    // The left strip raised about x = 0.4, beside the quarter.
    let raise = along(
        0.4,
        [0.0, 1.0],
        [0.1, 0.5],
        json!({ "angle": 90.0, "on": [0.1, 0.5] }),
    );
    let crease = [0.75, 0.5];

    // Unfold: the right quarter folded flat, unfolded.
    let quarter = land(
        &mut bridge,
        sheet,
        along(0.75, [0.0, 1.0], [0.9, 0.5], json!({})),
    );
    let unfold = json!({
        "kind": "unfold", "crease": crease, "direction": "valley",
        "seed": { "scope": "depth", "at": [0.6, 0.5], "layers": 1 }
    });
    let unfolded = land(&mut bridge, quarter, unfold.clone());
    let flat_first = land(&mut bridge, unfolded, raise.clone());
    let placed = land(&mut bridge, quarter, raise.clone());
    let refusal = refused(&mut bridge, placed, unfold);
    assert_eq!(
        refusal["refusal"],
        json!({ "code": "placed_parent", "op": "unfold" })
    );
    let opened = land(
        &mut bridge,
        placed,
        stands("valley", crease, [0.9, 0.5], 0.0),
    );
    assert_eq!(keys(&bridge, opened), keys(&bridge, flat_first));
    assert!(keys(&bridge, opened).iter().any(|k| k.ends_with(":Fv")));

    // Refold: the right quarter precreased, refolded.
    let precreased = land(
        &mut bridge,
        sheet,
        json!({
            "kind": "precrease",
            "line": { "via": "free", "through": [[0.75, 0.0], [0.75, 1.0]] },
            "direction": "valley",
            "moving": [0.9, 0.5],
            "seed": { "scope": "all" }
        }),
    );
    let refold = json!({
        "kind": "refold", "crease": crease, "direction": "valley",
        "moving": [0.9, 0.5], "seed": { "scope": "all" }
    });
    let refolded = land(&mut bridge, precreased, refold.clone());
    let flat_first = land(&mut bridge, refolded, raise.clone());
    let placed = land(&mut bridge, precreased, raise);
    let refusal = refused(&mut bridge, placed, refold);
    assert_eq!(
        refusal["refusal"],
        json!({ "code": "placed_parent", "op": "refold" })
    );
    let closed = land(
        &mut bridge,
        placed,
        stands("valley", crease, [0.9, 0.5], 180.0),
    );
    assert_eq!(keys(&bridge, closed), keys(&bridge, flat_first));
}

/// What a fold that stands moves is the flap at `on` and what its closure
/// takes along (`FoldParent::crease_fold`), not Unfold's seed. With the book
/// fold's two layers folded again at x = 0.25 (flat paper here: at a full
/// turn a fold that stands lands what its 3D fold lands, the engine's
/// equivalence), the outer layer's flap unfolds alone, which is Unfold with
/// a seed naming that flap; the inner layer's takes the outer along, which
/// is Unfold with a seed naming both. A crease that is not the hinge of the
/// flap at `on` is refused.
#[test]
fn a_fold_that_stands_moves_the_flap_at_on_and_its_closure() {
    let mut bridge = Bridge::new();
    let sheet = square(&mut bridge);
    let book = land(
        &mut bridge,
        sheet,
        along(0.5, [0.0, 1.0], [0.75, 0.5], json!({})),
    );
    let both = land(
        &mut bridge,
        book,
        along(0.25, [0.0, 1.0], [0.1, 0.5], json!({})),
    );
    let (outer, inner) = (([0.1, 0.5], [0.25, 0.5]), ([0.9, 0.5], [0.75, 0.5]));
    let unfold = |at: Value| {
        json!({
            "kind": "unfold", "crease": [0.25, 0.5], "direction": "valley",
            "seed": { "scope": "flaps", "at": at }
        })
    };
    for ((on, crease), seed) in [
        (outer, json!([[0.1, 0.5]])),
        (inner, json!([[0.1, 0.5], [0.9, 0.5]])),
    ] {
        let by_unfold = land(&mut bridge, both, unfold(seed.clone()));
        let standing = land(&mut bridge, both, stands("valley", crease, on, 0.0));
        assert_eq!(
            keys(&bridge, standing),
            keys(&bridge, by_unfold),
            "{on:?}, {seed}"
        );
    }
    for (on, crease) in [(outer.0, inner.1), (inner.0, outer.1)] {
        let refusal = refused(&mut bridge, both, stands("valley", crease, on, 0.0));
        assert_eq!(
            refusal["refusal"]["code"],
            json!("crease_not_hinge"),
            "{on:?} {crease:?}: {refusal}"
        );
    }
    // The outer crease, with both flaps chosen and the side named inside
    // the inner flap: neither of the outer crease's faces is in the inner
    // flap, and the fold parts them, the outer flap turning, so it is the
    // fold that unfolds both.
    let both_flaps = along_crease(
        "valley",
        outer.1,
        inner.0,
        inner.0,
        json!({ "scope": "flaps", "at": [inner.0, outer.0] }),
        0.0,
    );
    let parted = land(&mut bridge, both, both_flaps);
    let by_unfold = land(&mut bridge, both, unfold(json!([[0.1, 0.5], [0.9, 0.5]])));
    assert_eq!(keys(&bridge, parted), keys(&bridge, by_unfold));
}
