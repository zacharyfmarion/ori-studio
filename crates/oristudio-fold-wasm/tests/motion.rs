//! What a film of a sequence plays, through the bridge
//! (`implementation-plans/fold-video-export.md`): `still` is the paper as a
//! state leaves it, and `motion` takes one still to the next.
//!
//! Every motion is held to what a viewer would notice: it starts and lands
//! where the two states lie, its paper stays joined and its own size but
//! where a point turns through its own layers, layers flat on each other are
//! always in an order, and a step with none jumps to where it lands, with the
//! reason.

#![cfg(not(target_arch = "wasm32"))]

use std::collections::BTreeMap;
use std::f64::consts::PI;

use oristudio_fold::spatial::Pose;
use oristudio_fold::spatial::transition::{CutReason, Moment, MovingPaper, PanelEdge};
use oristudio_fold_wasm::bridge::Bridge;
use oristudio_fold_wasm::io::kernel::{cp_json, load};
use oristudio_fold_wasm::io::{CpFormat, jump, send_to_edit_text};
use oristudio_fold_wasm::keys::op_from_json;
use oristudio_fold_wasm::motion::Leg;
use oristudio_fold_wasm::wire::{BridgeError, Choices, Outcome, Paper};
use oristudio_geometry::convex;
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

/// The step an import of `state`'s own crease pattern and order makes.
fn import_of(bridge: &Bridge, state: u32) -> Value {
    let state = bridge.flat_state(state).unwrap_or_else(|e| panic!("{e}"));
    let text = send_to_edit_text(state, None).unwrap_or_else(|e| panic!("{e}"));
    let model = load(CpFormat::Fold, text.as_bytes()).unwrap_or_else(|e| panic!("{e}"));
    json!({
        "kind": "cp-jump",
        "cpJson": cp_json(&model).unwrap_or_else(|e| panic!("{e}")),
        "orderJson": jump::order_json(state).unwrap_or_else(|e| panic!("{e}")),
        "origin": "fold",
    })
}

fn motion(bridge: &Bridge, from: Option<u32>, to: u32) -> Vec<Leg> {
    bridge.motion(from, to).unwrap_or_else(|e| panic!("{e}"))
}

fn only(mut legs: Vec<Leg>) -> Leg {
    assert_eq!(legs.len(), 1);
    legs.remove(0)
}

/// The paper of a leg that moves, none of it through itself.
fn moving(leg: &Leg) -> &MovingPaper {
    assert_eq!(leg.cut, None);
    let paper = leg
        .paper
        .as_ref()
        .unwrap_or_else(|| panic!("nothing moves"));
    assert_eq!(paper.moments.first().map(|m| m.at), Some(0.0));
    assert_eq!(paper.moments.last().map(|m| m.at), Some(1.0));
    let past = past_flat(paper).to_degrees();
    assert!(past < 1.0, "a crease folds {past}° past flat");
    let area = unordered(paper);
    assert!(area < 1e-6, "{area} of paper flat on paper in no order");
    paper
}

/// How much paper at most lies flat on other paper while it moves, with no
/// order between the two to say which is on top.
fn unordered(paper: &MovingPaper) -> f64 {
    const FLAT: f64 = 1e-5;
    let mut most = 0.0_f64;
    for (k, moment) in paper.moments.iter().enumerate() {
        // Closer to an end than this, that end's order draws it.
        if moment.start_lean.min(moment.goal_lean) < 1.0_f64.to_radians() {
            continue;
        }
        let order = paper.moving.iter().rev().find(|(from, _)| *from <= k);
        let plane = order.map_or(&[][..], |(_, order)| &order.plane);
        let faces: Vec<Vec3> = paper
            .panels
            .iter()
            .map(|ring| normal(ring, &moment.places))
            .collect();
        for (a, up) in faces.iter().enumerate() {
            let [origin, next] = [0, 1].map(|k| moment.places[paper.panels[a][k]]);
            let from = |p: Vec3| [0, 1, 2].map(|i| p[i] - origin[i]);
            let along = from(next).map(|x| x / distance(next, origin));
            let axes = [along, cross(*up, along)];
            let laid = |panel: usize| -> Vec<Point> {
                let corners = paper.panels[panel].iter().map(|&v| from(moment.places[v]));
                convex::normalize(
                    &corners
                        .map(|p| axes.map(|axis| dot(p, axis)))
                        .collect::<Vec<_>>(),
                )
            };
            for b in 0..a {
                let on_it = |&v: &usize| dot(from(moment.places[v]), *up).abs() < FLAT;
                if plane[a] != plane[b]
                    && dot(*up, faces[b]).abs() > 0.999
                    && paper.panels[b].iter().all(on_it)
                {
                    let both = convex::clip(&laid(a), &laid(b));
                    most = most.max(convex::signed_area(&both).abs());
                }
            }
        }
    }
    most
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

/// Some of the paper that jumps stays put.
fn holds(name: &str, leg: &Leg, start: &MovingPaper, goal: &MovingPaper) {
    let landing = leg.landing.unwrap_or(Pose::IDENTITY);
    let stays = |panel: usize| {
        let inside = centre(&outline(goal, panel));
        goal.panels[panel].iter().all(|&v| {
            let left = landing.apply(lies(start, inside, goal.sheet[v]));
            distance(left, goal.moments[0].places[v]) < 1e-6
        })
    };
    assert!((0..goal.panels.len()).any(stays), "{name}");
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

/// How far a crease folds past flat on the way at most, in radians: there the
/// paper on one side of it passes through the paper on the other.
fn past_flat(paper: &MovingPaper) -> f64 {
    let pens = paper.start.as_ref().map(|start| start.edges.as_slice());
    let mut sides: BTreeMap<[usize; 2], (usize, [usize; 2], usize)> = BTreeMap::new();
    let mut most = f64::NEG_INFINITY;
    let mut corner = 0;
    for (panel, ring) in paper.panels.iter().enumerate() {
        for k in 0..ring.len() {
            let ends = [ring[k], ring[(k + 1) % ring.len()]];
            let key = [ends[0].min(ends[1]), ends[0].max(ends[1])];
            if let Some(&(other, ends, pen)) = sides.get(&key) {
                let pen = pens.and_then(|pens| pens.get(pen).copied());
                most = most.max(crease_angles(paper, [other, panel], ends, pen) - PI);
            } else {
                sides.insert(key, (panel, ends, corner));
            }
            corner += 1;
        }
    }
    most
}

/// The widest angle a crease between two panels takes, followed from the
/// start, where its pen says which way it is folded.
fn crease_angles(
    paper: &MovingPaper,
    panels: [usize; 2],
    ends: [usize; 2],
    pen: Option<PanelEdge>,
) -> f64 {
    let mut last = match pen {
        Some(PanelEdge::Valley) => PI,
        Some(PanelEdge::Mountain) => -PI,
        _ => 0.0,
    };
    let mut widest = 0.0_f64;
    for moment in &paper.moments {
        let [a, b] = panels.map(|panel| normal(&paper.panels[panel], &moment.places));
        let [p, q] = ends.map(|v| moment.places[v]);
        let axis = [0, 1, 2].map(|i| (p[i] - q[i]) / distance(p, q));
        let raw = dot(cross(a, b), axis).atan2(dot(a, b));
        last = raw + (2.0 * PI) * ((last - raw) / (2.0 * PI)).round();
        widest = widest.max(last.abs());
    }
    widest
}

fn dot(a: Vec3, b: Vec3) -> f64 {
    a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
}

fn cross(a: Vec3, b: Vec3) -> Vec3 {
    [
        a[1] * b[2] - a[2] * b[1],
        a[2] * b[0] - a[0] * b[2],
        a[0] * b[1] - a[1] * b[0],
    ]
}

fn normal(ring: &[usize], places: &[Vec3]) -> Vec3 {
    let origin = places[ring[0]];
    let from = |v: usize| [0, 1, 2].map(|i| places[v][i] - origin[i]);
    let whole = ring.windows(2).fold([0.0; 3], |sum: Vec3, pair| {
        let part = cross(from(pair[0]), from(pair[1]));
        [sum[0] + part[0], sum[1] + part[1], sum[2] + part[2]]
    });
    let size = dot(whole, whole).sqrt();
    whole.map(|x| x / size)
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
    let square = square(&mut bridge);
    let fold = along("valley", [[0.6, 0.0], [0.0, 0.6]], [0.1, 0.1]);
    let folded = land(&mut bridge, square, fold);
    let leg = only(motion(&bridge, None, folded));
    joins(&leg, &still(&bridge, square), &still(&bridge, folded));
    let paper = moving(&leg);
    assert!(stretch(paper) < 1e-9);
    // Halfway the corner stands straight up, as far off the table as it lies
    // from the crease.
    let corner = vertex(paper, [0.0, 0.0]);
    let halfway = paper.moments[paper.moments.len() / 2].places[corner];
    assert!(distance(halfway, [0.3, 0.3, 0.18_f64.sqrt()]) < 1e-9);
    // One layer to start with, and the corner over the rest after.
    let start = paper.start.as_ref().unwrap_or_else(|| panic!("no start"));
    assert!(start.orders.is_empty());
    let [[under, over]] = paper.goal.orders[..] else {
        panic!("{:?}", paper.goal.orders)
    };
    assert!(paper.panels[over].contains(&corner));
    assert!(!paper.panels[under].contains(&corner));
}

#[test]
fn a_panel_leans_as_far_as_it_has_turned() {
    let mut bridge = Bridge::new();
    let square = square(&mut bridge);
    let across = precrease([[0.0, 0.5], [1.0, 0.5]], [0.5, 0.25], json!({}));
    let creased = land(&mut bridge, square, across);
    // Its panels are squares, so that no side of one is its longest.
    let fold = along("valley", [[0.5, 0.0], [0.5, 1.0]], [0.25, 0.5]);
    let folded = land(&mut bridge, creased, fold);
    let leg = only(motion(&bridge, None, folded));
    for moment in &moving(&leg).moments {
        let turned = PI * moment.at;
        let [start, goal] = [moment.start_lean, moment.goal_lean];
        assert!((start - turned).abs() < 1e-9, "{start} for {turned}");
        assert!((goal - (PI - turned)).abs() < 1e-9, "{goal} at {turned}");
    }
}

#[test]
fn layers_that_part_a_little_at_a_time_keep_to_one_order() {
    let mut bridge = Bridge::new();
    let square = square(&mut bridge);
    let fold = along("valley", [[0.5, 0.0], [0.5, 1.0]], [0.75, 0.5]);
    let folded = land(&mut bridge, square, fold.clone());
    let fields = json!({ "landing": { "kind": "outer" }, "angle": 160.0, "on": [0.75, 0.5] });
    let ajar = land(&mut bridge, square, with(fold, fields));
    for [from, to] in [[folded, ajar], [ajar, folded]] {
        let leg = only(motion(&bridge, Some(from), to));
        assert_eq!(moving(&leg).moving.len(), 1);
    }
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

/// The whole line is folded and unfolded, also where only a pinch of it is
/// creased.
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
    let pinch = |x: f64| {
        json!({ "extent": {
            "kind": "pinch", "at": { "kind": "point", "at": [x, 0.5] }, "length": 0.1
        } })
    };
    // The edge that a strip is folded behind, creased in its top layer only.
    let behind = along("mountain", [[0.1, 0.0], [0.1, 1.0]], [0.05, 0.5]);
    let behind = land(&mut bridge, square, behind);
    let edge = precrease(
        [[0.15, 0.0], [0.15, 1.0]],
        [0.12, 0.5],
        json!({ "seed": { "scope": "flaps", "at": [[0.12, 0.5]] }, "layers": "chosen" }),
    );
    let [left, right] = [[0.0, 0.0], [1.0, 0.0]];
    for (parent, step, marks, stays) in [
        (square, flat.clone(), 0, right),
        (square, with(flat, pinch(0.3)), 1, right),
        (raised, standing.clone(), 0, left),
        (raised, with(standing, pinch(0.8)), 1, left),
        (behind, edge, 0, right),
    ] {
        let landed = land(&mut bridge, parent, step);
        let legs = motion(&bridge, None, landed);
        assert_eq!(legs.len(), 2);
        let (there, back) = (moving(&legs[0]), moving(&legs[1]));
        assert!(stretch(there) < 1e-9 && stretch(back) < 1e-9);
        // It ends as it began, creased, with the flap over it in between.
        joins(&legs[0], &still(&bridge, parent), &resting_goal(&legs[0]));
        let landed = still(&bridge, landed);
        joins(&legs[1], &resting_goal(&legs[0]), &landed);
        assert!(there.goal.orders.len() > landed.goal.orders.len());
        assert_eq!(back.goal.orders.len(), landed.goal.orders.len());
        assert_eq!(there.marks.len(), 0);
        assert_eq!(back.marks.len(), marks);
        assert_eq!(back.goal.marks, 0..marks);
        // The paper on the other side of the crease never moves.
        for paper in [there, back] {
            let stays = vertex(paper, stays);
            let lies = paper.moments[0].places[stays];
            let moves = |moment: &Moment| distance(moment.places[stays], lies) > 1e-9;
            assert!(!paper.moments.iter().any(moves));
        }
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

/// Where the crease is square to the spine, the paper beside it could swing
/// about it without giving at all, and through the point turning inside.
#[test]
fn a_reverse_fold_square_to_the_spine_stays_out_of_its_own_paper() {
    for height in [0.1, 0.3, 0.5, 0.7, 0.9] {
        for tilt in [0.0, 0.01] {
            let mut bridge = Bridge::new();
            let square = square(&mut bridge);
            let over = with(
                along("valley", [[0.5, 0.0], [0.5, 1.0]], [0.9, 0.5]),
                json!({ "landing": { "kind": "outer" } }),
            );
            let half = land(&mut bridge, square, over);
            let line = [[0.0, height + tilt], [0.5, height]];
            let reverse = along("inside-reverse", line, [0.25, 0.95]);
            let landed = land(&mut bridge, half, reverse);
            let leg = only(motion(&bridge, None, landed));
            joins(&leg, &still(&bridge, half), &still(&bridge, landed));
            let given = stretch(moving(&leg));
            assert!(given < 0.1, "at {height} the paper stretches by {given}");
        }
    }
}

/// Folded in half, and its corner over: the corner of one layer lies inside
/// the other's. Turned inside, the outer one goes around the inner one, and
/// has no way there but through it.
#[test]
fn a_point_turned_around_another_jumps() {
    let mut bridge = Bridge::new();
    let square = square(&mut bridge);
    let half = along("valley", [[0.5, 0.0], [0.5, 1.0]], [0.9, 0.5]);
    let half = land(&mut bridge, square, half);
    let corner = along("valley", [[0.0, 0.0], [0.5, 0.5]], [0.45, 0.1]);
    let folded = land(&mut bridge, half, corner);
    let reverse = with(
        along("inside-reverse", [[0.09, 0.09], [0.0, 0.18]], [0.03, 0.06]),
        json!({ "seed": { "scope": "flaps", "at": [[0.03, 0.06], [0.06, 0.03]] } }),
    );
    let landed = land(&mut bridge, folded, reverse);
    let leg = only(motion(&bridge, None, landed));
    assert_eq!(leg.cut, Some(CutReason::Crossing));
    let [start, goal] = [folded, landed].map(|state| still(&bridge, state));
    holds("the reverse fold", &leg, &start, &goal);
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
    // Back again, the flap alone.
    let second = land(
        &mut bridge,
        first,
        with(
            along("valley", [[0.8, 0.0], [0.8, 1.0]], [0.95, 0.5]),
            json!({ "seed": { "scope": "depth", "at": [0.95, 0.5], "layers": 1 } }),
        ),
    );
    let leg = only(motion(&bridge, Some(square), second));
    joins(&leg, &still(&bridge, square), &still(&bridge, second));
    assert!(stretch(moving(&leg)) < 1e-9);
}

/// The last of `states` unfolded to the first.
fn unfolded(bridge: &mut Bridge, states: &[u32]) -> u32 {
    let (&first, &last) = states.first().zip(states.last()).expect("a state");
    match bridge.return_to(last, first, states) {
        Ok(Outcome::Ok(applied)) => applied.state,
        Ok(Outcome::Refused(r)) => panic!("{}", json_of(&r)),
        Err(e) => panic!("{e}"),
    }
}

#[test]
fn unfolding_to_an_earlier_step_moves_back_to_it() {
    let mut bridge = Bridge::new();
    let (square, triangle) = triangle(&mut bridge);
    let back = unfolded(&mut bridge, &[square, triangle]);
    let leg = only(motion(&bridge, None, back));
    joins(&leg, &still(&bridge, triangle), &still(&bridge, back));
}

/// Three folds undone at once would take one of them through the paper it is
/// folded from: all their corners close, and no two panels are seen to cut.
#[test]
fn an_unfold_that_would_take_a_crease_past_flat_jumps() {
    let mut bridge = Bridge::new();
    let mut states = vec![square(&mut bridge)];
    for (through, moving) in [
        ([[0.53, 0.23], [0.04, 0.93]], [0.45, 0.62]),
        ([[0.45, 0.73], [0.55, 0.64]], [0.76, 0.23]),
        ([[0.11, 0.39], [0.07, 0.41]], [0.11, 0.18]),
    ] {
        let fold = with(
            along("valley", through, moving),
            json!({ "landing": { "kind": "outer" } }),
        );
        let last = states[states.len() - 1];
        states.push(land(&mut bridge, last, fold));
    }
    let back = unfolded(&mut bridge, &states);
    let leg = only(motion(&bridge, None, back));
    assert_eq!(leg.cut, Some(CutReason::Crossing));
    let folded = states[states.len() - 1];
    holds(
        "the unfold",
        &leg,
        &still(&bridge, folded),
        &still(&bridge, back),
    );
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
        json!({ "shape": { "kind": "rectangle", "aspect": [2.0, 1.0] } }),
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

#[test]
fn an_import_moves_the_paper_the_step_before_left_standing() {
    let mut bridge = Bridge::new();
    // Neither half lies on the table, so the import says which side is up.
    let (_, raised) = raised(&mut bridge);
    let leans = with(
        along("valley", [[0.5, 0.0], [0.5, 1.0]], [0.25, 0.5]),
        json!({ "angle": 45.0, "on": [0.25, 0.5] }),
    );
    let standing = land(&mut bridge, raised, leans);
    let sheet = square(&mut bridge);
    let half = along("valley", [[0.5, 0.0], [0.5, 1.0]], [0.75, 0.5]);
    let folded = land(&mut bridge, sheet, half);
    for up in ["front", "back"] {
        let step = with(import_of(&bridge, folded), json!({ "up": up }));
        let flat = land(&mut bridge, standing, step);
        let leg = only(motion(&bridge, None, flat));
        assert!(leg.landing.is_some());
        joins(&leg, &still(&bridge, standing), &still(&bridge, flat));
        assert!(stretch(moving(&leg)) < 1e-9);
    }
}

#[test]
fn an_import_moves_paper_neither_pattern_has_all_the_creases_of() {
    let mut bridge = Bridge::new();
    let corner = |ends: [Point; 2], moving: Point| along("valley", ends, moving);
    let near = corner([[0.5, 0.0], [0.0, 0.5]], [0.1, 0.1]);
    let far = corner([[1.0, 0.5], [0.5, 1.0]], [0.9, 0.9]);
    let [sheet, other] = [(); 2].map(|()| square(&mut bridge));
    let start = land(&mut bridge, sheet, near);
    let goal = land(&mut bridge, other, far);
    let step = import_of(&bridge, goal);
    let landed = land(&mut bridge, start, step);
    let leg = only(motion(&bridge, None, landed));
    assert_eq!(moving(&leg).panels.len(), 3);
    joins(&leg, &still(&bridge, start), &still(&bridge, landed));
}

#[test]
fn an_import_moves_paper_whose_old_crease_runs_down_the_middle_of_a_new_panel() {
    let mut bridge = Bridge::new();
    let across = |kind: &str, x: f64, moving: f64| along(kind, [[x, 0.0], [x, 1.0]], [moving, 0.5]);
    let [sheet, other] = [(); 2].map(|()| square(&mut bridge));
    let start = land(&mut bridge, sheet, across("valley", 0.5, 0.9));
    let left = land(&mut bridge, other, across("mountain", 0.25, 0.1));
    let goal = land(&mut bridge, left, across("mountain", 0.75, 0.9));
    let step = import_of(&bridge, goal);
    let landed = land(&mut bridge, start, step);
    let leg = only(motion(&bridge, None, landed));
    assert_eq!(moving(&leg).panels.len(), 4);
    joins(&leg, &still(&bridge, start), &still(&bridge, landed));
}

/// Every step of the saved examples moves from where the step before leaves
/// it to where it lands itself, but for the kinds no motion is worked out for
/// and the steps named here: paper put into a pocket, and folds whose paper
/// stands or is held on the way.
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
    let known = [
        "chain-tuck-turn-fold 3 valley",
        "closed-squash-on-standing-paper 8 squash",
        "closed-squash-on-standing-paper 9 squash",
        "compound-folds-on-standing-paper 4 inside-reverse",
        "compound-folds-on-standing-paper 6 inside-reverse",
        "compound-folds-on-standing-paper 12 outside-reverse",
        "compound-folds-on-standing-paper 14 outside-reverse",
        "compound-folds-on-standing-paper 70 swivel",
        "compound-folds-on-standing-paper 72 swivel",
        "crimp-lines-meet-on-fold 3 cp-jump",
        "pockets-on-standing-paper 9 squash",
        "stacked-reverse-on-standing-paper 4 inside-reverse",
        "stacked-reverse-on-standing-paper 5 inside-reverse",
        "stacked-reverse-on-standing-paper 6 inside-reverse",
        "swivel-inside 7 swivel",
        "tuck-under-two-flaps 3 valley",
        "reverse-seed-segment 3 inside-reverse",
        "tuck-target-layer 3 mountain",
    ];
    assert_eq!(cuts, known);
}

/// The steps of a saved sequence whose paper jumps though their kind usually
/// moves, as `name step kind`. A step the bridge has no single op for (a
/// Repeat, a pleat) is not played: it is its folds', which are.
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
        let jumps = legs.iter().any(|leg| leg.cut.is_some());
        if ["crimp", "open-sink", "closed-sink", "unsink"].contains(&kind.as_str()) {
            assert!(jumps, "{name} step {} has a motion now", k + 1);
        } else if jumps {
            cuts.push(format!("{name} {} {kind}", k + 1));
        }
        if let [leg] = &legs[..]
            && leg.paper.is_some()
        {
            let [start, goal] = [parent, applied.state].map(|state| still(&bridge, state));
            match leg.cut {
                None => joins(leg, &start, &goal),
                Some(reason) => {
                    assert_ne!(reason, CutReason::OtherPaper, "{name} step {}", k + 1);
                    holds(&format!("{name} step {}", k + 1), leg, &start, &goal);
                }
            }
        }
    }
    cuts
}
