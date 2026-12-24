//! What a film of a sequence plays, through the bridge
//! (`implementation-plans/fold-video-export.md`): `still` is the paper as a
//! state leaves it, and `motion` takes one still to the next.
//!
//! Every motion is held to what a viewer would notice: it starts and lands
//! where the two states lie, its paper stays joined and its own size but
//! where a point turns through its own layers, and a step with none jumps to
//! where it lands, with the reason.

#![cfg(not(target_arch = "wasm32"))]

use std::collections::BTreeMap;

use oristudio_fold::spatial::Pose;
use oristudio_fold::spatial::transition::{CutReason, MovingPaper};
use oristudio_fold_wasm::bridge::Bridge;
use oristudio_fold_wasm::keys::op_from_json;
use oristudio_fold_wasm::motion::Leg;
use oristudio_fold_wasm::wire::{BridgeError, Choices, Outcome, Paper};
use serde::Serialize;
use serde_json::{Value, json};

type Point = [f64; 2];
type Vec3 = [f64; 3];

fn json_of(value: &impl Serialize) -> Value {
    serde_json::to_value(value).unwrap_or_else(|e| panic!("{e}"))
}

fn sheet(bridge: &mut Bridge, paper: Value) -> u32 {
    let paper: Paper = serde_json::from_value(paper).unwrap_or_else(|e| panic!("{e}"));
    match bridge.sheet(&paper) {
        Outcome::Ok(made) => made.state,
        Outcome::Refused(r) => panic!("{:?}", r.refusal),
    }
}

fn square(bridge: &mut Bridge) -> u32 {
    sheet(bridge, json!({ "shape": { "kind": "square" } }))
}

fn land(bridge: &mut Bridge, state: u32, step: Value) -> u32 {
    chosen(bridge, state, step, json!({}))
}

fn chosen(bridge: &mut Bridge, state: u32, step: Value, choices: Value) -> u32 {
    let op = op_from_json(step.clone()).unwrap_or_else(|e| panic!("{step}: {e}"));
    let choices: Choices = serde_json::from_value(choices).unwrap_or_else(|e| panic!("{e}"));
    match bridge.apply(state, &op, &choices) {
        Ok(Outcome::Ok(applied)) => applied.state,
        Ok(Outcome::Refused(r)) => panic!("{step} refused: {}", json_of(&r)),
        Err(e) => panic!("{step}: {e}"),
    }
}

/// A step along the free line through two sheet points, the paper at `moving`
/// going over.
fn along(kind: &str, through: [Point; 2], moving: Point) -> Value {
    json!({
        "kind": kind,
        "line": { "via": "free", "through": through },
        "moving": moving,
        "seed": { "scope": "all" }
    })
}

fn with(mut step: Value, fields: Value) -> Value {
    if let (Some(step), Some(fields)) = (step.as_object_mut(), fields.as_object()) {
        step.extend(fields.clone());
    }
    step
}

fn precrease(through: [Point; 2], moving: Point, fields: Value) -> Value {
    let step = along("precrease", through, moving);
    with(with(step, json!({ "direction": "valley" })), fields)
}

/// The square folded along its diagonal bd, a = (0, 0) onto c = (1, 1).
fn triangle(bridge: &mut Bridge) -> (u32, u32) {
    let square = square(bridge);
    let fold = along("valley", [[1.0, 0.0], [0.0, 1.0]], [0.1, 0.1]);
    (square, land(bridge, square, fold))
}

/// The square with its right half standing at 90°.
fn raised(bridge: &mut Bridge) -> (u32, u32) {
    let square = square(bridge);
    let fold = with(
        along("valley", [[0.5, 0.0], [0.5, 1.0]], [0.75, 0.5]),
        json!({ "landing": { "kind": "outer" }, "angle": 90.0, "on": [0.75, 0.5] }),
    );
    (square, land(bridge, square, fold))
}

fn motion(bridge: &Bridge, from: Option<u32>, to: u32) -> Vec<Leg> {
    bridge.motion(from, to).unwrap_or_else(|e| panic!("{e}"))
}

fn only(mut legs: Vec<Leg>) -> Leg {
    assert_eq!(legs.len(), 1);
    legs.remove(0)
}

/// The paper of a leg that moves.
fn moving(leg: &Leg) -> &MovingPaper {
    assert_eq!(leg.cut, None);
    let paper = leg
        .paper
        .as_ref()
        .unwrap_or_else(|| panic!("nothing moves"));
    assert_eq!(paper.moments.first().map(|m| m.at), Some(0.0));
    assert_eq!(paper.moments.last().map(|m| m.at), Some(1.0));
    paper
}

fn distance(a: Vec3, b: Vec3) -> f64 {
    a.iter()
        .zip(b)
        .map(|(x, y)| (x - y).powi(2))
        .sum::<f64>()
        .sqrt()
}

fn outline(paper: &MovingPaper, panel: usize) -> Vec<Point> {
    paper.panels[panel]
        .iter()
        .map(|&v| paper.sheet[v])
        .collect()
}

fn centre(ring: &[Point]) -> Point {
    let n = ring.len() as f64;
    let sum = ring
        .iter()
        .fold([0.0, 0.0], |s, p| [s[0] + p[0], s[1] + p[1]]);
    [sum[0] / n, sum[1] / n]
}

/// Where paper at rest has the sheet point `at`, read on the panel that holds
/// `inside`.
fn lies(paper: &MovingPaper, inside: Point, at: Point) -> Vec3 {
    let places = &paper.moments[0].places;
    let holds = |panel: &usize| {
        let ring = outline(paper, *panel);
        (0..ring.len()).all(|k| {
            let [p, q] = [ring[k], ring[(k + 1) % ring.len()]];
            (q[0] - p[0]) * (inside[1] - p[1]) - (q[1] - p[1]) * (inside[0] - p[0]) > -1e-9
        })
    };
    let panel = (0..paper.panels.len())
        .find(holds)
        .unwrap_or_else(|| panic!("no paper at {inside:?}"));
    let ring = &paper.panels[panel];
    // The corner and the two next to it that span the panel best.
    let spread = |k: usize| {
        let [o, a, b] = [0, 1, ring.len() - 1].map(|d| paper.sheet[ring[(k + d) % ring.len()]]);
        (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0])
    };
    let k = (0..ring.len())
        .max_by(|&a, &b| spread(a).total_cmp(&spread(b)))
        .unwrap_or(0);
    let corners = [0, 1, ring.len() - 1].map(|d| ring[(k + d) % ring.len()]);
    let [o, a, b] = corners.map(|v| paper.sheet[v]);
    let det = spread(k);
    let e = [at[0] - o[0], at[1] - o[1]];
    let s = (e[0] * (b[1] - o[1]) - e[1] * (b[0] - o[0])) / det;
    let t = ((a[0] - o[0]) * e[1] - (a[1] - o[1]) * e[0]) / det;
    let [o, a, b] = corners.map(|v| places[v]);
    [0, 1, 2].map(|i| o[i] + s * (a[i] - o[i]) + t * (b[i] - o[i]))
}

/// The motion leaves `start` where it lies, and lands where `goal` does.
fn joins(leg: &Leg, start: &MovingPaper, goal: &MovingPaper) {
    let paper = moving(leg);
    let landing = leg.landing.unwrap_or(Pose::IDENTITY);
    let last = paper.moments.len() - 1;
    for (panel, ring) in paper.panels.iter().enumerate() {
        let inside = centre(&outline(paper, panel));
        for &v in ring {
            let at = paper.sheet[v];
            let left = distance(paper.moments[0].places[v], lies(start, inside, at));
            assert!(left < 1e-6, "vertex {v} starts {left} off");
            let landed = landing.apply(paper.moments[last].places[v]);
            let missed = distance(landed, lies(goal, inside, at));
            assert!(missed < 1e-6, "vertex {v} lands {missed} off");
        }
    }
}

/// How far any two corners of one panel come from their distance on the
/// sheet, at any moment.
fn stretch(paper: &MovingPaper) -> f64 {
    let mut most = 0.0_f64;
    for moment in &paper.moments {
        for ring in &paper.panels {
            for (k, &v) in ring.iter().enumerate() {
                for &w in &ring[..k] {
                    let [p, q] = [paper.sheet[v], paper.sheet[w]];
                    let flat = (p[0] - q[0]).hypot(p[1] - q[1]);
                    most = most.max((distance(moment.places[v], moment.places[w]) - flat).abs());
                }
            }
        }
    }
    most
}

fn still(bridge: &Bridge, state: u32) -> MovingPaper {
    bridge.still(state).unwrap_or_else(|e| panic!("{e}")).paper
}

fn vertex(paper: &MovingPaper, at: Point) -> usize {
    paper
        .sheet
        .iter()
        .position(|p| (p[0] - at[0]).hypot(p[1] - at[1]) < 1e-9)
        .unwrap_or_else(|| panic!("no vertex at {at:?}"))
}

#[test]
fn a_valley_fold_comes_up_toward_the_viewer_and_over() {
    let mut bridge = Bridge::new();
    let (square, triangle) = triangle(&mut bridge);
    let leg = only(motion(&bridge, None, triangle));
    joins(&leg, &still(&bridge, square), &still(&bridge, triangle));
    let paper = moving(&leg);
    assert!(stretch(paper) < 1e-9);
    // Halfway the corner stands straight up, as far off the table as it lies
    // from the crease.
    let corner = vertex(paper, [0.0, 0.0]);
    let halfway = paper.moments[paper.moments.len() / 2].places[corner];
    assert!(distance(halfway, [0.5, 0.5, 0.5_f64.sqrt()]) < 1e-9);
    // One layer to start with, and the corner's half over the other after.
    let start = paper.start.as_ref().unwrap_or_else(|| panic!("no start"));
    assert!(start.orders.is_empty());
    let [[under, over]] = paper.goal.orders[..] else {
        panic!("{:?}", paper.goal.orders)
    };
    assert!(paper.panels[over].contains(&corner));
    assert!(!paper.panels[under].contains(&corner));
}

#[test]
fn turning_the_model_over_moves_no_paper() {
    let mut bridge = Bridge::new();
    let (_, triangle) = triangle(&mut bridge);
    let turn = json!({ "kind": "turn", "axis": "vertical" });
    let turned = land(&mut bridge, triangle, turn);
    let leg = only(motion(&bridge, None, turned));
    assert!(leg.paper.is_none());
    assert_eq!(leg.cut, None);
    assert_ne!(leg.start_view.flipped, leg.goal_view.flipped);
}

#[test]
fn a_precrease_goes_there_and_back() {
    let mut bridge = Bridge::new();
    let (square, raised) = raised(&mut bridge);
    let flat = precrease([[0.3, 0.0], [0.3, 1.0]], [0.1, 0.5], json!({}));
    let standing = precrease(
        [[0.8, 0.0], [0.8, 1.0]],
        [0.9, 0.5],
        json!({ "on": [0.75, 0.5] }),
    );
    for (parent, step) in [(square, flat), (raised, standing)] {
        let landed = land(&mut bridge, parent, step);
        let legs = motion(&bridge, None, landed);
        let [there, back] = &legs[..] else {
            panic!("{} legs", legs.len())
        };
        let (there, back) = (moving(there), moving(back));
        assert!(stretch(there) < 1e-9 && stretch(back) < 1e-9);
        // It ends as it began, creased, with the flap over it in between.
        joins(&legs[0], &still(&bridge, parent), &resting_goal(&legs[0]));
        joins(&legs[1], &resting_goal(&legs[0]), &still(&bridge, landed));
        assert!(!there.goal.orders.is_empty());
        assert_eq!(back.goal.orders.len(), 0);
    }
}

/// The paper where a leg leaves it, in the landed state's frame.
fn resting_goal(leg: &Leg) -> MovingPaper {
    let paper = moving(leg);
    let landing = leg.landing.unwrap_or(Pose::IDENTITY);
    let mut last = paper.moments[paper.moments.len() - 1].clone();
    last.places = last.places.iter().map(|&p| landing.apply(p)).collect();
    MovingPaper {
        moments: vec![last],
        ..paper.clone()
    }
}

#[test]
fn a_pinch_leaves_its_mark_at_once() {
    let mut bridge = Bridge::new();
    let (square, raised) = raised(&mut bridge);
    let pinch = |x: f64, fields: Value| {
        let extent =
            json!({ "kind": "pinch", "at": { "kind": "point", "at": [x, 0.5] }, "length": 0.1 });
        let step = precrease([[x, 0.0], [x, 1.0]], [x + 0.1, 0.5], fields);
        with(step, json!({ "extent": extent }))
    };
    for (parent, step) in [
        (square, pinch(0.3, json!({}))),
        (raised, pinch(0.8, json!({ "on": [0.75, 0.5] }))),
    ] {
        let landed = land(&mut bridge, parent, step);
        let leg = only(motion(&bridge, None, landed));
        assert_eq!(leg.cut, Some(CutReason::NoPath));
        let paper = leg.paper.unwrap_or_else(|| panic!("no paper"));
        assert_eq!(paper.moments.len(), 1);
        assert_eq!(paper.marks.len(), 1);
    }
}

/// A point turned through its own layers: the body lies still, the tip keeps
/// its size, and the paper beside the crease gives a little.
#[test]
fn an_inside_reverse_fold_opens_and_turns_its_point() {
    let mut bridge = Bridge::new();
    let (_, triangle) = triangle(&mut bridge);
    let reverse = along("inside-reverse", [[0.6, 0.5], [0.9, 0.5]], [0.9, 0.2]);
    let landed = land(&mut bridge, triangle, reverse);
    let leg = only(motion(&bridge, None, landed));
    joins(&leg, &still(&bridge, triangle), &still(&bridge, landed));
    let paper = moving(&leg);
    let given = stretch(paper);
    assert!(given < 0.1, "the paper stretches by {given}");
    // The two halves open away from each other and close again.
    let tip = vertex(paper, [1.0, 0.0]);
    let highest = paper
        .moments
        .iter()
        .map(|moment| moment.places[tip][2].abs())
        .fold(0.0, f64::max);
    assert!(highest < 1.0);
}

/// Two folds shown as one, as a pleat's are: asked from the state before both.
#[test]
fn two_folds_move_as_one() {
    let mut bridge = Bridge::new();
    let square = square(&mut bridge);
    let first = land(
        &mut bridge,
        square,
        along("valley", [[0.6, 0.0], [0.6, 1.0]], [0.9, 0.5]),
    );
    let second = land(
        &mut bridge,
        first,
        along("valley", [[0.8, 0.0], [0.8, 1.0]], [0.95, 0.5]),
    );
    let leg = only(motion(&bridge, Some(square), second));
    joins(&leg, &still(&bridge, square), &still(&bridge, second));
    assert!(stretch(moving(&leg)) < 1e-9);
}

#[test]
fn unfolding_to_an_earlier_step_moves_back_to_it() {
    let mut bridge = Bridge::new();
    let (square, triangle) = triangle(&mut bridge);
    let back = match bridge.return_to(triangle, square, &[square, triangle]) {
        Ok(Outcome::Ok(applied)) => applied.state,
        Ok(Outcome::Refused(r)) => panic!("{}", json_of(&r)),
        Err(e) => panic!("{e}"),
    };
    let leg = only(motion(&bridge, None, back));
    joins(&leg, &still(&bridge, triangle), &still(&bridge, back));
}

#[test]
fn a_state_made_from_nothing_jumps_and_a_state_let_go_is_the_callers_mistake() {
    let mut bridge = Bridge::new();
    let (square, triangle) = triangle(&mut bridge);
    let leg = only(motion(&bridge, None, square));
    assert_eq!(leg.cut, Some(CutReason::OtherPaper));
    // Another sheet altogether.
    let strip = sheet(
        &mut bridge,
        json!({ "shape": { "kind": "rectangle", "ratio": 2.0 } }),
    );
    let leg = only(motion(&bridge, Some(strip), triangle));
    assert_eq!(leg.cut, Some(CutReason::OtherPaper));
    assert!(bridge.release(square));
    assert!(matches!(
        bridge.motion(None, triangle),
        Err(BridgeError::ParentReleased { .. })
    ));
    assert!(matches!(
        bridge.motion(None, square),
        Err(BridgeError::UnknownState(_))
    ));
}

/// Every step of the saved examples moves from where the step before leaves
/// it to where it lands itself, but those named here.
#[test]
fn the_saved_examples_move_but_for_a_known_few() {
    let root = std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("../../tests/fixtures");
    let mut cuts: Vec<String> = Vec::new();
    for folder in ["fold-examples", "fold-regressions"] {
        let mut files: Vec<_> = std::fs::read_dir(root.join(folder))
            .unwrap_or_else(|e| panic!("{folder}: {e}"))
            .filter_map(|entry| Some(entry.ok()?.path()))
            .filter(|path| path.extension().is_some_and(|x| x == "osf"))
            .collect();
        files.sort();
        for path in files {
            let name = path.file_stem().map(|s| s.to_string_lossy().into_owned());
            let name = name.unwrap_or_default();
            let text = std::fs::read_to_string(&path).unwrap_or_else(|e| panic!("{name}: {e}"));
            let file: Value = serde_json::from_str(&text).unwrap_or_else(|e| panic!("{name}: {e}"));
            for document in file["workspace"]["foldSequences"]
                .as_array()
                .unwrap_or_else(|| panic!("{name}: no sequences"))
            {
                cuts.extend(cuts_of(&name, document));
            }
        }
    }
    assert_eq!(cuts, Vec::<String>::new());
}

/// The steps of a saved sequence whose paper jumps, as `name step kind
/// reason`. A step the bridge has no single op for (a Repeat, a pleat) is
/// not played: it is its folds', which are.
fn cuts_of(name: &str, document: &Value) -> Vec<String> {
    let mut bridge = Bridge::new();
    let start = sheet(&mut bridge, document["paper"].clone());
    let mut states: BTreeMap<String, u32> = BTreeMap::new();
    let mut cuts = Vec::new();
    for (k, step) in document["steps"]
        .as_array()
        .into_iter()
        .flatten()
        .enumerate()
    {
        let kind = step["op"]["kind"].as_str().unwrap_or("?").to_string();
        let parent = match step["parent"].as_str() {
            Some(id) => match states.get(id) {
                Some(&state) => state,
                None => continue,
            },
            None => start,
        };
        let Ok(op) = op_from_json(step["op"].clone()) else {
            continue;
        };
        let choices: Choices =
            serde_json::from_value(step.get("choices").cloned().unwrap_or(json!({})))
                .unwrap_or_else(|e| panic!("{name} step {k}: {e}"));
        let Ok(Outcome::Ok(applied)) = bridge.apply(parent, &op, &choices) else {
            continue;
        };
        if let Some(id) = step["id"].as_str() {
            states.insert(id.to_string(), applied.state);
        }
        let legs = motion(&bridge, None, applied.state);
        for leg in &legs {
            if let Some(reason) = leg.cut {
                cuts.push(format!("{name} {} {kind} {reason:?}", k + 1));
            }
        }
        if let [leg] = &legs[..]
            && leg.cut.is_none()
            && leg.paper.is_some()
        {
            joins(leg, &still(&bridge, parent), &still(&bridge, applied.state));
        }
    }
    cuts
}
