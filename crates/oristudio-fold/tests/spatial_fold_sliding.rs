//! Sliding per sheet through the 3D fold (`implementation-plans/
//! fold-3d-folds.md`, "Motion (D1′)": "Sliding is per sheet", "The detent";
//! "The 3D fold": the departure rule; validity 6's rule for a 0° crease).
//!
//! The parent: a 20:1 strip folded into a chain of panels by hand, every
//! crease running from one long edge to the other, so no vertex is inside
//! the sheet and Edit's closure asks nothing of the angles. From the strip's
//! left end:
//!
//! | Panel | Lies | Crease after it |
//! |---|---|---|
//! | C | on the table at y < 0, a strip running out along (1, −1) | k, 90°: Wm stands on the x axis |
//! | Wm | upright in the plane y = 0, x > 0 | e1, on the z axis: Ws turned to 315° about it |
//! | Ws | upright in the vertical plane at 315°, rising away from the axis | c3, horizontal, 135° |
//! | G | leaning down from c3 to the table | c2, 135°: D folded back under G |
//! | D | on the table under C, a strip along −y at x ≈ 0.17 | (a precrease, a fold back or a hanging end, in some parents) |
//!
//! Some parents also fold C's end under C, around D. So C, carried by Wm,
//! lies stacked on D in the table, a plane
//! perpendicular to the fold line e1: the fold of Wm about e1 turns C in the
//! table's plane, sliding over D. Mountain on Wm's front turns it toward Ws
//! (whose hinge limits it to 45°), Valley away (to 315°). On the base this
//! branch was refused at departure as `edge_on_contact` for any turn; no
//! campaign or search had reached it (#677). Every state here is checked by
//! Edit's gate (`SpatialState::make`, or the fold's landing) and realised by
//! the thick-layer oracle with its payload checked (`realised`).

#![cfg(feature = "kernel")]

mod payload;
mod spatial_support;
mod support;
mod thick;

use oristudio_fold::motion::{self, Axis, CrossingPair, Motion, Polygon, Sense, Start, Tolerances};
use oristudio_fold::spatial::{Pose, Stop, detent, signed_units};
use oristudio_fold::{
    CreaseKind, Direction, FaceId, Fix, FoldAngle, FoldParent, Letter, PlainFold, Sheet, Side,
    SpatialFold, SpatialParts, SpatialRefusal, SpatialState, StartSide, State, Turn,
};
use oristudio_layer_order::{FacePair, Violation};
use spatial_support::*;
use support::{Point, through};

/// The strip's width (its length is 1) and the panels' layout: Wm's hinge
/// e1 runs up the z axis from z = `P`, and Ws's top crease c3 is level at
/// z = `V3`.
const W: f64 = 0.05;
const P: f64 = 0.01;
const X0: f64 = 0.4;
const V3: f64 = 0.085;

/// Sheet points inside each panel.
const C: Point = [0.1, 0.025];
const WM: Point = [0.4, 0.025];
const WS: Point = [0.46, 0.025];
const G: Point = [0.57, 0.025];
const D1: Point = [0.73, 0.025];
const D2: Point = [0.9, 0.025];
const D_BACK: Point = [0.97, 0.025];

/// The precrease across D: at y = −0.2 in the table, short of where C lies
/// at the start (down to y = −0.188).
const PRECREASE: f64 = 0.805;
/// The fold back of D's end, 180° over D toward C, its raw end at
/// y = −0.295 in the table.
const FOLD_BACK: f64 = 0.95;

/// The four chords k, e1, c3 and c2, as their ends on the strip's edges.
fn chords() -> [(Point, Point); 4] {
    let r2 = std::f64::consts::SQRT_2;
    let k = X0 - P / r2;
    let e1 = X0 + P / r2;
    let c3 = X0 + (2.0 * V3 - P) / r2;
    // G turned 135° about the level c3 meets the table V3·√2 farther on.
    let c2 = X0 + (2.0 * (V3 + V3 * r2) - P) / r2;
    [
        ([k, 0.0], [k - W, W]),
        ([e1, 0.0], [e1 + W, W]),
        ([c3, 0.0], [c3 - W, W]),
        ([c2, 0.0], [c2 - W, W]),
    ]
}

fn across(x: f64) -> (Point, Point) {
    ([x, 0.0], [x, W])
}

/// What a parent holds beyond the chain.
#[derive(Debug, Clone, Copy)]
struct Layout {
    /// Ws's turn about e1, in degrees from Wm's plane the way that puts it
    /// at y < 0: 315 stacks D under C, 260 puts D beside it.
    ws: f64,
    /// A precrease across D at this sheet x.
    precrease: Option<f64>,
    /// D's end folded back 180° over D toward C.
    fold_back: Option<FoldBack>,
    /// D's end, from this sheet x on, hanging down from the table: a valley
    /// at 90° on D, whose front looks down, so it stands away from C.
    hanging: Option<f64>,
    /// C's end, up to this sheet x, folded back 180° under C, D between the
    /// two: a pocket C carries around D.
    c_pocket: Option<f64>,
    /// C lies on D (its sides set), and on which of the precrease's two
    /// faces: whether C lies on the far one's front, when it overlaps it.
    stacked: bool,
    far_side: Option<bool>,
}

impl Layout {
    /// The review's probe S1: C on precreased paper.
    const S1: Layout = Layout {
        ws: 315.0,
        precrease: Some(PRECREASE),
        fold_back: None,
        hanging: None,
        c_pocket: None,
        stacked: true,
        far_side: None,
    };

    /// C on D, D's end folded back at the sheet x `at` (no precrease), C
    /// inside the pocket that makes or over it.
    fn pocket(at: f64, inside: bool) -> Layout {
        Layout {
            precrease: None,
            fold_back: Some(FoldBack {
                at,
                pocket: Some(inside),
            }),
            ..Layout::S1
        }
    }
}

/// D's end folded back 180° over D toward C, at a sheet x.
#[derive(Debug, Clone, Copy)]
struct FoldBack {
    at: f64,
    /// Where C lies against the folded-back layer at the start: inside the
    /// pocket, between it and D (true), or over both (false); none when C
    /// does not reach it then.
    pocket: Option<bool>,
}

impl FoldBack {
    /// The fold back at [`FOLD_BACK`], its raw end past C.
    const FAR: FoldBack = FoldBack {
        at: FOLD_BACK,
        pocket: None,
    };

    /// Sheet points just short of the fold, in D, and just past it, in the
    /// folded-back layer.
    fn faces(self) -> (Point, Point) {
        ([self.at - 0.02, 0.025], [self.at + 0.02, 0.025])
    }
}

/// The parent of `layout`, built by hand on the precreased strip; Edit's
/// gate refuses it with the refusal's code.
fn parent_or(layout: Layout) -> Result<SpatialState, String> {
    parent_parts(layout, &[])
        .and_then(|parts| SpatialState::make(parts).map_err(|e| format!("{}: {e}", e.code())))
}

/// The parts of [`parent_or`]'s parent, the strip also precreased across at
/// each sheet x of `cuts`, before Edit's gate.
fn parent_parts(layout: Layout, cuts: &[f64]) -> Result<SpatialParts, String> {
    let sheet = Sheet::rectangle(20.0, 1.0).unwrap_or_else(|e| panic!("{e}"));
    let mut state = State::flat(sheet, StartSide::Front).unwrap_or_else(|e| panic!("{e}"));
    let extra: Vec<(Point, Point)> = layout
        .precrease
        .into_iter()
        .chain(layout.fold_back.map(|back| back.at))
        .chain(layout.hanging)
        .chain(layout.c_pocket)
        .chain(cuts.iter().copied())
        .map(across)
        .collect();
    for &(a, b) in chords().iter().chain(&extra) {
        state = state
            .precrease(&PlainFold::new(
                through(a, b),
                Side::Positive,
                Direction::Valley,
            ))
            .unwrap_or_else(|e| panic!("{e}"))
            .state;
    }
    let mut parts = SpatialParts::from_state(&state);
    let degrees = [90.0, layout.ws - 180.0, 135.0, 135.0];
    for (chord, degrees) in chords().into_iter().zip(degrees) {
        let k = crease_on(&parts, chord);
        parts.creases[k].kind = CreaseKind::Folded(Mountain);
        let angle = FoldAngle::from_degrees(degrees).unwrap_or_else(|| unreachable!());
        parts.open.insert(parts.creases[k].id, angle);
    }
    let id = |p: Point| {
        state
            .face_at(p)
            .unwrap_or_else(|| panic!("no face at {p:?}"))
    };
    if let Some(back) = layout.fold_back {
        let k = crease_on(&parts, across(back.at));
        parts.creases[k].kind = CreaseKind::Folded(Mountain);
        // D's front looks down: the end folded back lies on D's back, up.
        let (d, folded) = back.faces();
        parts.order.set(id(folded), id(d), false, false);
        if let Some(inside) = back.pocket {
            // Its front looks up: C under it, inside, lies on its back.
            parts.order.set(id(C), id(folded), !inside, false);
        }
    }
    if let Some(x) = layout.hanging {
        let k = crease_on(&parts, across(x));
        parts.creases[k].kind = CreaseKind::Folded(Valley);
        let angle = FoldAngle::from_degrees(90.0).unwrap_or_else(|| unreachable!());
        parts.open.insert(parts.creases[k].id, angle);
    }
    if layout.stacked {
        parts.order.set(id(C), id(D1), false, true);
        if let Some(side) = layout.far_side {
            parts.order.set(id(C), id(D2), side, true);
        }
    }
    if let Some(x) = layout.c_pocket {
        let k = crease_on(&parts, across(x));
        // C's front looks down: a valley folds its end under it.
        parts.creases[k].kind = CreaseKind::Folded(Valley);
        let under = id(c_under(x));
        parts.order.set(under, id(C), true, false);
        // D between the two, on the front of the layer under it, which looks
        // up.
        parts.order.set(id(D1), under, true, false);
    }
    // Wm's pose: its sheet (X, Y) at (u, 0, v), u = (s − d)/2, v = (s + d)/2
    // for s = Y√2 + P and d = (X − X0)√2.
    let s = std::f64::consts::FRAC_1_SQRT_2;
    let r2 = std::f64::consts::SQRT_2;
    parts.root = id(WM);
    parts.root_pose = Pose {
        r: [[-s, s, 0.0], [0.0, 0.0, 1.0], [s, s, 0.0]],
        t: [(P + X0 * r2) / 2.0, 0.0, (P - X0 * r2) / 2.0],
    };
    Ok(parts)
}

/// The parent of `layout`: it passes Edit's gate, and the oracle realises
/// it.
fn parent(layout: Layout) -> SpatialState {
    let state = parent_or(layout).unwrap_or_else(|e| panic!("{layout:?}: {e}"));
    realised(&state, "the parent");
    state
}

/// The crease on the chord `(a, b)`.
fn crease_on(parts: &SpatialParts, (a, b): (Point, Point)) -> usize {
    let line = through(a, b);
    parts
        .creases
        .iter()
        .position(|c| {
            c.kind != CreaseKind::Border
                && c.vertices.iter().all(|v| {
                    let q = parts.vertices[v.0 as usize];
                    (line.n[0] * q[0] + line.n[1] * q[1] - line.d).abs() < 1e-9
                })
        })
        .unwrap_or_else(|| panic!("no crease on {a:?} {b:?}"))
}

/// A sheet point in C's end folded under it at the sheet x `x`.
fn c_under(x: f64) -> Point {
    [x / 2.0, 0.025]
}

/// The fold of Wm about e1, `letter` on Wm's front, by `degrees`.
fn about_e1(state: &SpatialState, letter: Letter, degrees: f64) -> SpatialFold {
    about_e1_from(state, WM, letter, degrees)
}

/// The fold about e1 of the panel at `on` (Wm, or Ws with all it carries),
/// `letter` on that panel's front, by `degrees`.
fn about_e1_from(state: &SpatialState, on: Point, letter: Letter, degrees: f64) -> SpatialFold {
    let [_, (a, b), ..] = chords();
    op_in(
        on,
        plane_line(FoldParent::Spatial(state), on, a, b, on),
        letter,
        degrees,
    )
}

fn with_turn(op: &SpatialFold, units: u32) -> SpatialFold {
    SpatialFold {
        turn: Turn::from_units(units).unwrap_or_else(|| unreachable!()),
        ..op.clone()
    }
}

/// The way's stop, its detent the plan's rule for it.
fn the_stop(state: &SpatialState, op: &SpatialFold) -> Stop {
    let reach = FoldParent::Spatial(state).reach(op);
    let way = reach
        .way(op.letter)
        .as_ref()
        .unwrap_or_else(|e| panic!("refused: {e}"));
    let stop = way.stop.clone().unwrap_or_else(|| panic!("no stop"));
    assert_eq!(stop.detent, detent(stop.angle, false), "{stop:?}");
    stop
}

/// The first unit past the stop.
fn past(stop: &Stop) -> u32 {
    (stop.angle.to_degrees() * f64::from(FoldAngle::UNITS_PER_DEGREE)).floor() as u32 + 1
}

/// The fold's paper as the motion check reads it, each face of `state`
/// placed by its pose, those in `moving` turning about the report's axis by
/// `degrees`; ids are face positions.
fn motion_of(
    state: &SpatialState,
    moving: &[FaceId],
    pivot: [f64; 3],
    axis: [f64; 3],
    degrees: f64,
) -> Motion {
    let parts = state.parts();
    let (mut turning, mut staying) = (Vec::new(), Vec::new());
    for (f, face) in parts.faces.iter().enumerate() {
        let polygon = Polygon {
            id: f as u32,
            points: face
                .ring
                .iter()
                .map(|v| state.poses()[f].apply2(parts.vertices[v.0 as usize]))
                .collect(),
        };
        if moving.contains(&face.id) {
            turning.push(polygon);
        } else {
            staying.push(polygon);
        }
    }
    Motion {
        axis: Axis {
            point: pivot,
            direction: axis,
        },
        sense: Sense::Positive,
        extent: degrees.to_radians(),
        moving: turning,
        stationary: staying,
    }
}

/// The review's probe S1 (plan, "Sliding is per sheet"): C slides over D,
/// precreased at y = −0.2, toward Ws. Judged per face, D's far face is paper
/// met for the first time, and the slide would stop edge on where C first
/// comes onto it, at the first crease of the paper under it (shown on the
/// fold's own paper with `motion::check`). Judged per sheet, D's two faces
/// are one flat sheet: C slides on through the whole 45° Wm's hinge allows,
/// with no stop, and every turn lands. A turn that leaves C on both of D's
/// faces lays C on each in the order C had of D at the start, above it,
/// as validity 6 asks of a face lying across a 0° crease; Edit's gate admits
/// each landing and the oracle realises it.
#[test]
fn a_layer_sliding_over_precreased_paper_slides_through_its_creases_and_lands_in_its_starting_order()
 {
    let state = parent(Layout::S1);
    let up = [0.0, 0.0, 1.0];
    let (c, d1, d2) = (face(&state, C), face(&state, D1), face(&state, D2));
    assert!(lies_toward(&state, c, d1, up));
    let parent = FoldParent::Spatial(&state);
    let way = parent.reach(&about_e1(&state, Mountain, 45.0));
    let way = way
        .way(Mountain)
        .as_ref()
        .unwrap_or_else(|e| panic!("refused: {e}"));
    assert_eq!((way.extent, way.stop.clone()), (450_000_000, None));

    let mut slid_onto_d2 = 0;
    for degrees in [10.0, 20.0, 45.0] {
        let case = format!("turned {degrees}°");
        let landed = folded(parent, &about_e1(&state, Mountain, degrees), &case);
        assert_eq!(landed.report.carried, vec![c], "{case}");
        let report = landed.report.clone();
        let next = spatial(landed, &case);
        let order = &next.parts().order;
        for d in [d1, d2] {
            let pose = |id: FaceId| next.pose(id).unwrap_or_else(|| unreachable!());
            let same = thick::dot(pose(c).normal(), pose(d).normal()) > 0.0;
            if order.side(c, d, same).is_some() {
                assert!(lies_toward(&next, c, d, up), "{case}: C under {d}");
                slid_onto_d2 += usize::from(d == d2);
            }
        }
        if degrees == 10.0 {
            // The probe: per face, the paper under C stops it at its crease.
            let moving = &report.fold.analysis.moving;
            let probe = motion_of(&state, moving, report.pivot, report.axis, 45.0);
            let position =
                |id: FaceId| state.face_position(id).unwrap_or_else(|| unreachable!()) as u32;
            let per_face = motion::check(&probe, &Tolerances::FOLD)
                .unwrap_or_else(|e| panic!("{e}"))
                .crossing
                .unwrap_or_else(|| panic!("per face: no stop"));
            assert_eq!(
                per_face.pairs,
                vec![CrossingPair {
                    moving: position(c),
                    stationary: position(d2),
                    start: Start::EdgeOn,
                }]
            );
            assert!(per_face.angle < 10f64.to_radians(), "{per_face:?}");
            eprintln!(
                "per face, C stops at D's crease {:.6}° into the turn",
                per_face.angle.to_degrees()
            );
        }
    }
    assert_eq!(slid_onto_d2, 2, "C lies on D's far face at 10° and 20°");
}

/// A sheet met for the first time (plan, "Sliding is per sheet"): D's end
/// folded back over D toward C. Sliding along D, C comes onto the folded-back
/// layer at its raw end, a sheet it never lay on, edge on: the fold stops
/// there (`edge_on_contact`), its detent rounded back and one unit further
/// (plan, "The detent"). The fold to the detent is made and realised; a
/// turn past it is refused with the detent as the fix; the other direction
/// is no fix, since there C slides into G's hinge.
#[test]
fn a_sheet_met_for_the_first_time_stops_the_fold_edge_on_where_they_meet() {
    let state = parent(Layout {
        fold_back: Some(FoldBack::FAR),
        ..Layout::S1
    });
    let parent = FoldParent::Spatial(&state);
    let op = about_e1(&state, Mountain, 30.0);
    let stop = the_stop(&state, &op);
    let (c, back) = (face(&state, C), face(&state, D_BACK));
    assert!(stop.edge_on, "{stop:?}");
    assert_eq!(stop.faces, [c, back]);
    // After it has slid across the precrease (by 10°, above), before 30°.
    assert!(
        stop.angle > 10f64.to_radians() && stop.angle < 30f64.to_radians(),
        "{stop:?}"
    );
    let refused = refused(parent, &op, "turned 30°");
    assert_eq!(
        refused.refusal,
        SpatialRefusal::EdgeOnContact { faces: [c, back] }
    );
    assert_eq!(refused.code(), "edge_on_contact");
    assert_eq!(refused.fixes, vec![Fix::StopAt { turn: stop.detent }]);
    let landed = spatial(
        folded(parent, &with_turn(&op, stop.detent), "to the detent"),
        "to the detent",
    );
    let pose = |id: FaceId| landed.pose(id).unwrap_or_else(|| unreachable!());
    let same = thick::dot(pose(c).normal(), pose(back).normal()) > 0.0;
    assert_eq!(
        landed.parts().order.side(c, back, same),
        None,
        "only touching"
    );
    assert_eq!(
        refused_at(parent, &with_turn(&op, past(&stop))),
        SpatialRefusal::EdgeOnContact { faces: [c, back] }
    );
}

fn refused_at(parent: FoldParent<'_>, op: &SpatialFold) -> SpatialRefusal {
    refused(parent, op, "past the stop").refusal
}

/// A wall (the motion's "Walls"): turned the other way, away from Ws, C
/// slides over D toward c2, where G stands up from D on C's side. No pair of
/// faces crosses there (G only touches C, along its hinge), but C would pass
/// through the hinge between D and G: the fold stops where C first covers
/// the hinge (`fold_sweeps_through_paper`, naming G), its detent one unit
/// back, where the landing (its standing-paper test, and Edit's wall rule)
/// accepts it. At 40° the end state is clean, C beyond c2 and off D, which
/// Edit's gate and the oracle accept, built here by hand: only the motion
/// sees the paper pass through the hinge. Before walls, this branch made the
/// 40° fold.
#[test]
fn a_slide_into_the_hinge_of_paper_standing_toward_it_stops_where_it_meets_it() {
    let state = parent(Layout::S1);
    let parent = FoldParent::Spatial(&state);
    let op = about_e1(&state, Valley, 20.0);
    let stop = the_stop(&state, &op);
    let (c, g) = (face(&state, C), face(&state, G));
    assert!(!stop.edge_on, "{stop:?}");
    assert_eq!(stop.faces, [c, g]);
    let paper_in_the_way = SpatialRefusal::SweepsThroughPaper {
        turn: stop.detent,
        faces: [c, g],
    };
    for degrees in [20.0, 40.0] {
        let refused = refused(parent, &about_e1(&state, Valley, degrees), "turned");
        assert_eq!(refused.refusal, paper_in_the_way, "{degrees}°");
        assert_eq!(
            refused.fixes,
            vec![Fix::StopAt { turn: stop.detent }, Fix::OppositeDirection],
            "{degrees}°"
        );
    }
    spatial(
        folded(parent, &with_turn(&op, stop.detent), "to the detent"),
        "to the detent",
    );
    assert_eq!(
        refused_at(parent, &with_turn(&op, past(&stop))),
        paper_in_the_way
    );

    // The end state at 40°, by hand: e1 turned 40° the way a short turn
    // turns it, C off D, so the order holds no pair.
    let short = folded(parent, &about_e1(&state, Valley, 4.0), "turned 4°").report;
    let [hinge] = short.hinges[..] else {
        panic!("{:?}", short.hinges)
    };
    let mut parts = state.parts().clone();
    let e1 = parts
        .creases
        .iter()
        .position(|k| k.id == hinge.edge)
        .unwrap_or_else(|| unreachable!());
    let to = hinge.from + (hinge.to - hinge.from) * 10;
    assert_eq!(
        signed_units(&parts.creases[e1], &parts.open),
        Some(hinge.from)
    );
    let angle = FoldAngle::from_units(to.unsigned_abs() as u32).unwrap_or_else(|| unreachable!());
    parts.open.insert(hinge.edge, angle);
    parts.order = Default::default();
    // The paper that stays keeps its place.
    parts.root = g;
    parts.root_pose = state.pose(g).unwrap_or_else(|| unreachable!());
    let end = SpatialState::make(parts).unwrap_or_else(|e| panic!("the end state: {e}"));
    realised(&end, "the end state at 40°");
    // C turned 40° about the z axis, the way a valley turns Wm.
    let turned = by_hand_about(short.pivot, short.axis, 40.0)(at(&state, C));
    assert!(
        near(at(&end, C), turned, 1e-9),
        "{:?} {turned:?}",
        at(&end, C)
    );
}

/// Sheets that are not stacked at the start but lie in one plane (Ws turned
/// to 260°, so D lies beside C, its nearest end at c2, where G stands up from
/// it): turned toward D, C would meet D first at that hinge. Sheets meeting
/// stop the fold anyway (edge on), but a stop at the meeting would leave C
/// over the hinge by up to TOL, which Edit's wall rule reads as C lying
/// across the hinge, a pair the order does not hold, and the detent would
/// not land. So the hinge stops it first, where C first covers it, naming G,
/// and the fold to the detent lands.
#[test]
fn a_sheet_meeting_paper_at_a_hinge_stops_where_it_first_covers_the_hinge() {
    let state = parent(Layout {
        ws: 260.0,
        precrease: None,
        stacked: false,
        ..Layout::S1
    });
    let parent = FoldParent::Spatial(&state);
    let op = about_e1(&state, Mountain, 40.0);
    let stop = the_stop(&state, &op);
    assert!(!stop.edge_on, "{stop:?}");
    assert_eq!(stop.faces, [face(&state, C), face(&state, G)]);
    let refused = refused(parent, &op, "turned 40°");
    assert_eq!(
        refused.fixes,
        vec![Fix::StopAt { turn: stop.detent }, Fix::OppositeDirection]
    );
    spatial(
        folded(parent, &with_turn(&op, stop.detent), "to the detent"),
        "to the detent",
    );
}

/// What the random 3D campaign counts as sliding (`carried_across`, its
/// `motion_cases`; #689's review): a fold that carries paper in a plane
/// perpendicular to ℓ stacked on paper there that stays. Turned in the
/// table, C lying on D slides (S1); C beside D (Ws at 260°) turns past it,
/// stacked on nothing, though D lies in that plane and stays, which the
/// campaign used to count as sliding.
#[test]
fn only_paper_carried_stacked_on_paper_that_stays_counts_as_sliding() {
    let stacked = parent(Layout::S1);
    let beside = parent(Layout {
        ws: 260.0,
        precrease: None,
        stacked: false,
        ..Layout::S1
    });
    for (state, expected) in [(&stacked, (true, true)), (&beside, (true, false))] {
        let (c, d) = (face(state, C), face(state, D1));
        let landed = folded(
            FoldParent::Spatial(state),
            &about_e1(state, Mountain, 10.0),
            "turned 10°",
        );
        assert_eq!(landed.report.carried, vec![c]);
        assert!(!landed.report.fold.analysis.moving.contains(&d));
        let lies = |id: FaceId| state.face_position(id).map(|f| state.plane_of()[f]);
        assert_eq!(lies(c), lies(d), "C and D share the table");
        assert_eq!(carried_across(state, &landed.report), expected);
    }
}

/// Why sheets stacked out of order (`Start::OutOfOrder`, the motion's
/// `sheets_whose_stacked_pairs_disagree_stop_the_fold_as_it_starts`) are not
/// reached by a fold here: with D precreased where C lies across it, C must
/// lie on D's two faces in one order, which validity 6 holds (Edit's gate
/// refuses the other as a broken per-plane order), and then C slides. Every
/// sheet this chain makes is one convex panel, so two stacked sheets overlap
/// in one convex region, and a 0° crease through it is held by validity 6.
#[test]
fn sheets_stacked_out_of_order_are_no_state_the_gate_admits() {
    let layout = |far_side: bool| Layout {
        precrease: Some(0.76),
        far_side: Some(far_side),
        ..Layout::S1
    };
    let refused = parent_or(layout(true)).err();
    assert_eq!(
        refused.as_deref().map(|e| e.split(':').next().unwrap_or(e)),
        Some("plane_order")
    );
    let state = parent(layout(false));
    let parent = FoldParent::Spatial(&state);
    spatial(
        folded(parent, &about_e1(&state, Mountain, 10.0), "turned 10°"),
        "turned 10°",
    );
}

/// Whether the order holds a side for the faces `f` and `g`: they overlap in
/// one plane.
fn overlap(state: &SpatialState, f: FaceId, g: FaceId) -> bool {
    let pose = |id: FaceId| state.pose(id).unwrap_or_else(|| unreachable!());
    let same = thick::dot(pose(f).normal(), pose(g).normal()) > 0.0;
    state.parts().order.side(f, g, same).is_some()
}

/// The pocket D's end makes folded back over D at this sheet x: its folded
/// edge at y = −0.255 in the table, past C (down to y = −0.188), its raw
/// end at y = −0.115, under C.
const POCKET: f64 = 0.86;

/// A layer inside a pocket (the motion's "Walls": folded edges; validity 6
/// for a 180° crease): D's end folded back over D at [`POCKET`], C lying
/// inside the pocket, between D and the folded-back layer. Turned toward
/// Ws, C slides along both toward the pocket's folded edge. Neither pair
/// stops it (C slides across each, and the 180° crease makes them two
/// sheets), but sliding on, C would pass through the paper folded around it
/// there: on the base of this round validity 6 refused the turns that left
/// C lying across the folded edge, between its two layers (`plane_order`),
/// and the turns past that landed with C through it and off D. So the folded
/// edge blocks C: the fold stops where C first covers it
/// (`fold_sweeps_through_paper`, naming D), its detent one unit back, where
/// C still lies between the two layers. The other way C slides into G's
/// hinge (above), so the detent is the only fix. Over the pocket instead,
/// the folded edge is no wall: C slides across it and off D.
#[test]
fn a_layer_inside_a_pocket_stops_where_it_first_covers_the_pockets_folded_edge() {
    let (inside, over) = (
        parent(Layout::pocket(POCKET, true)),
        parent(Layout::pocket(POCKET, false)),
    );
    let (d_at, back_at) = FoldBack {
        at: POCKET,
        pocket: None,
    }
    .faces();
    let (c, d, back) = (
        face(&inside, C),
        face(&inside, d_at),
        face(&inside, back_at),
    );
    let up = [0.0, 0.0, 1.0];
    assert!(lies_toward(&inside, c, d, up) && lies_toward(&inside, back, c, up));
    let parent = FoldParent::Spatial(&inside);
    let op = about_e1(&inside, Mountain, 45.0);
    let stop = the_stop(&inside, &op);
    assert!(!stop.edge_on, "{stop:?}");
    assert_eq!(stop.faces, [c, d]);
    // Before C would come off D's far end (y = −0.295, past 10°).
    assert!(stop.angle < 10f64.to_radians(), "{stop:?}");
    let in_the_way = SpatialRefusal::SweepsThroughPaper {
        turn: stop.detent,
        faces: [c, d],
    };
    for degrees in [10.0, 20.0, 30.0, 45.0] {
        let refused = refused(parent, &about_e1(&inside, Mountain, degrees), "turned");
        assert_eq!(refused.refusal, in_the_way, "{degrees}°");
        assert_eq!(
            refused.fixes,
            vec![Fix::StopAt { turn: stop.detent }],
            "{degrees}°"
        );
    }
    let landed = spatial(
        folded(parent, &with_turn(&op, stop.detent), "to the detent"),
        "to the detent",
    );
    assert!(
        lies_toward(&landed, c, d, up) && lies_toward(&landed, back, c, up),
        "C left the pocket"
    );
    assert_eq!(refused_at(parent, &with_turn(&op, past(&stop))), in_the_way);

    // Over the pocket: the whole turn is clear, C lies over both layers
    // while it overlaps them, and C ends off D.
    let parent = FoldParent::Spatial(&over);
    let way = parent.reach(&about_e1(&over, Mountain, 45.0));
    let way = way
        .way(Mountain)
        .as_ref()
        .unwrap_or_else(|e| panic!("refused: {e}"));
    assert_eq!((way.extent, way.stop.clone()), (450_000_000, None));
    for degrees in [10.0, 20.0, 30.0] {
        let case = format!("over, turned {degrees}°");
        let next = spatial(
            folded(parent, &about_e1(&over, Mountain, degrees), &case),
            &case,
        );
        for g in [d, back] {
            if overlap(&next, c, g) {
                assert!(lies_toward(&next, c, g, up), "{case}: C under {g}");
            }
        }
        if degrees == 30.0 {
            assert!(!overlap(&next, c, d) && !overlap(&next, c, back), "{case}");
        }
    }
}

/// C's end folded under C at this sheet x: the layer under C reaches to
/// sheet x 0.16, over the near part of D, whose far edge meets the folded
/// edge about 8° into the turn toward Ws.
const C_POCKET: f64 = 0.08;

/// A pocket carried around paper that stays (the motion's "Walls", the
/// folded edge on the moving sheet): C's end folded under C at
/// [`C_POCKET`], D lying inside, between C and the folded-under layer.
/// Turned toward Ws, the pocket slides along D, its folded edge coming
/// onto D's far edge; past it D would pass through the paper folded around
/// it there (on the base of this round, validity 6 refused that and the
/// turns past it landed with D through it). So the fold stops where the
/// folded edge first covers D, naming the folded-under layer, which turns,
/// against D; its detent lands with D still inside.
#[test]
fn a_pocket_turning_around_paper_stops_where_its_folded_edge_first_covers_it() {
    let state = parent(Layout {
        precrease: None,
        c_pocket: Some(C_POCKET),
        ..Layout::S1
    });
    let (c, d, under) = (
        face(&state, C),
        face(&state, D1),
        face(&state, c_under(C_POCKET)),
    );
    let up = [0.0, 0.0, 1.0];
    assert!(lies_toward(&state, c, d, up) && lies_toward(&state, d, under, up));
    let parent = FoldParent::Spatial(&state);
    let op = about_e1(&state, Mountain, 45.0);
    let stop = the_stop(&state, &op);
    assert!(!stop.edge_on, "{stop:?}");
    assert_eq!(stop.faces, [under, d]);
    let in_the_way = SpatialRefusal::SweepsThroughPaper {
        turn: stop.detent,
        faces: [under, d],
    };
    for degrees in [10.0, 20.0, 30.0, 45.0] {
        let refused = refused(parent, &about_e1(&state, Mountain, degrees), "turned");
        assert_eq!(refused.refusal, in_the_way, "{degrees}°");
        assert_eq!(
            refused.fixes,
            vec![Fix::StopAt { turn: stop.detent }],
            "{degrees}°"
        );
    }
    let landed = folded(parent, &with_turn(&op, stop.detent), "to the detent");
    assert!(
        !landed.report.carried.contains(&d),
        "D stays: {:?}",
        landed.report.carried
    );
    let landed = spatial(landed, "to the detent");
    assert!(
        lies_toward(&landed, c, d, up) && lies_toward(&landed, d, under, up),
        "D left the pocket"
    );
    assert_eq!(refused_at(parent, &with_turn(&op, past(&stop))), in_the_way);
}

/// The starting order whichever face of a sliding pair the order names
/// first (validity 6 for a 0° crease): the order stores each pair by id, and
/// the side the sheets had at the start is read from it the right way round
/// when the face that stays is the pair's first. Ws turned toward Wm, so D
/// and the layer folded back over it slide under C, which stays and has the
/// least id of the three; D's front looks the way C's does, the folded-back
/// layer's the other way. Each landing lays both in the order their sheets
/// had of C's at the start, under C. (In the pocket carried around D, above,
/// the moving faces are the pairs' second, and D lands between them.)
#[test]
fn paper_sliding_under_paper_that_stays_lands_in_its_sheets_starting_order() {
    let state = parent(Layout::pocket(POCKET, false));
    let (d_at, back_at) = FoldBack {
        at: POCKET,
        pocket: None,
    }
    .faces();
    let (c, d, back) = (face(&state, C), face(&state, d_at), face(&state, back_at));
    assert!(c < d && c < back, "C is each pair's first");
    let pose = |id: FaceId| state.pose(id).unwrap_or_else(|| unreachable!());
    assert!(thick::dot(pose(c).normal(), pose(d).normal()) > 0.0);
    assert!(thick::dot(pose(c).normal(), pose(back).normal()) < 0.0);
    let up = [0.0, 0.0, 1.0];
    let parent = FoldParent::Spatial(&state);
    for degrees in [10.0, 20.0] {
        let case = format!("Ws turned {degrees}°");
        let landed = folded(parent, &about_e1_from(&state, WS, Mountain, degrees), &case);
        assert!(
            [d, back].iter().all(|g| landed.report.carried.contains(g)),
            "{case}: {:?}",
            landed.report.carried
        );
        let next = spatial(landed, &case);
        for g in [d, back] {
            assert!(overlap(&next, c, g), "{case}: C off {g}");
            assert!(lies_toward(&next, c, g, up), "{case}: C under {g}");
        }
    }
}

/// D's end hangs down from the table from this sheet x, its hinge at
/// y = −0.295.
const HANGING: f64 = 0.9;

/// A hinge whose paper stands away from the slider is no wall (the motion's
/// "Walls"): D's end hangs down from the table at [`HANGING`], on the side
/// of D away from C. Turned toward Ws, C slides along D, across that hinge
/// and off D's end, over the hanging paper, which only touches it along the
/// hinge: the whole 45° is clear, and a turn that leaves C lying across the
/// hinge lands (Edit's wall rule puts C on the side away from the hanging
/// paper, where it lies).
#[test]
fn a_slide_across_a_hinge_whose_paper_stands_away_from_it_goes_on() {
    let state = parent(Layout {
        precrease: None,
        hanging: Some(HANGING),
        ..Layout::S1
    });
    let (c, d) = (face(&state, C), face(&state, D1));
    let parent = FoldParent::Spatial(&state);
    let way = parent.reach(&about_e1(&state, Mountain, 45.0));
    let way = way
        .way(Mountain)
        .as_ref()
        .unwrap_or_else(|e| panic!("refused: {e}"));
    assert_eq!((way.extent, way.stop.clone()), (450_000_000, None));
    // The hinge, where D's pose puts it.
    let parts = state.parts();
    let k = crease_on(parts, across(HANGING));
    let d_pose = state.pose(d).unwrap_or_else(|| unreachable!());
    let hinge = parts.creases[k]
        .vertices
        .map(|v| d_pose.apply2(parts.vertices[v.0 as usize]));
    let mut across_it = 0;
    for degrees in [10.0, 15.0, 20.0, 25.0, 45.0] {
        let case = format!("turned {degrees}°");
        let next = spatial(
            folded(parent, &about_e1(&state, Mountain, degrees), &case),
            &case,
        );
        if overlap(&next, c, d) {
            assert!(lies_toward(&next, c, d, [0.0, 0.0, 1.0]), "{case}");
        }
        across_it += usize::from(covers(&next, c, hinge));
    }
    assert!(across_it > 0, "C never lay across the hinge");
}

/// Whether the face `id` of `state`, lying in the table, covers some point
/// of the segment `segment` there, strictly inside it.
fn covers(state: &SpatialState, id: FaceId, segment: [[f64; 3]; 2]) -> bool {
    let parts = state.parts();
    let f = state.face_position(id).unwrap_or_else(|| unreachable!());
    let ring: Vec<[f64; 3]> = parts.faces[f]
        .ring
        .iter()
        .map(|v| state.poses()[f].apply2(parts.vertices[v.0 as usize]))
        .collect();
    let inside = |p: [f64; 2]| {
        let sides: Vec<f64> = (0..ring.len())
            .map(|i| {
                let (a, b) = (ring[i], ring[(i + 1) % ring.len()]);
                (b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0])
            })
            .collect();
        sides.iter().all(|&s| s > 1e-9) || sides.iter().all(|&s| s < -1e-9)
    };
    (1..100).any(|i| {
        let t = f64::from(i) / 100.0;
        let [a, b] = segment;
        inside([a[0] + t * (b[0] - a[0]), a[1] + t * (b[1] - a[1])])
    })
}

/// Why "comes apart and meets again" is pinned by the motion's own tests
/// (`tests/motion/sheets.rs`) and not by a fold here: in this chain C turns
/// in the table about the one point e1 meets it, so its path over D is one
/// arc, and once it has come off D it does not come back within the turn
/// Wm's hinge allows. Sampled at every degree of S1's turn toward Ws, C lies
/// on D from the start for a stretch, and never again after it.
#[test]
fn in_this_chain_the_slider_comes_off_the_paper_under_it_once_and_never_meets_it_again() {
    let state = parent(Layout::S1);
    let parent = FoldParent::Spatial(&state);
    let (c, d1, d2) = (face(&state, C), face(&state, D1), face(&state, D2));
    let on_d: Vec<bool> = (1..=45)
        .map(|degrees| {
            let case = format!("turned {degrees}°");
            let op = about_e1(&state, Mountain, f64::from(degrees));
            let next = spatial(folded(parent, &op, &case), &case);
            overlap(&next, c, d1) || overlap(&next, c, d2)
        })
        .collect();
    let off = on_d
        .iter()
        .position(|&on| !on)
        .unwrap_or_else(|| panic!("C never comes off D: {on_d:?}"));
    assert!(off > 0 && on_d[off..].iter().all(|&on| !on), "{on_d:?}");
    eprintln!(
        "C lies on D from 1° to {off}°, and off it from {}° to 45°",
        off + 1
    );
}

/// S1 with C and D each precreased across every `spacing` of sheet x (C
/// short of the chord k, D past c2, none within twice the spacing of a
/// crease the layout has): C and D each one sheet of many faces, every
/// overlapping pair of them stacked as S1 stacks C on D. Its gate admits
/// it, and its paper is the oracle's to realise.
fn s1_cut(spacing: f64) -> SpatialState {
    let [(k, _), _, _, (c2, _)] = chords();
    let (c_end, c2) = (k[0] - W, c2[0]);
    // Clear of the layout's crease and of the panels' sample points.
    let kept = [PRECREASE, C[0], D1[0], D2[0]];
    let cuts: Vec<f64> = (0..)
        .map(|i| (f64::from(i) + 0.5) * spacing)
        .take_while(|&x| x < 1.0)
        .filter(|&x| x < c_end - 2.0 * spacing || x > c2 + 2.0 * spacing)
        .filter(|&x| x > 2.0 * spacing && x < 1.0 - 2.0 * spacing)
        .filter(|&x| kept.iter().all(|&y| (x - y).abs() > 2.0 * spacing))
        .collect();
    let mut parts = parent_parts(Layout::S1, &cuts).unwrap_or_else(|e| panic!("{e}"));
    // Every pair of C's and D's faces that the gate counts, stacked as C on
    // D1; the layout's own pair of C and D1 dropped when the cuts leave the
    // faces at those points apart.
    let stack = |parts: &mut SpatialParts, pair: FacePair| {
        let x = |id: FaceId| {
            let f = parts.face_position(id).unwrap_or_else(|| unreachable!());
            let ring = &parts.faces[f].ring;
            ring.iter()
                .map(|v| parts.vertices[v.0 as usize][0])
                .sum::<f64>()
                / ring.len() as f64
        };
        let (lo, hi) = (x(pair.lo()), x(pair.hi()));
        let (c, d, xc, xd) = if lo < hi {
            (pair.lo(), pair.hi(), lo, hi)
        } else {
            (pair.hi(), pair.lo(), hi, lo)
        };
        // C lies short of the chord k, D past c2 (each a chord across the
        // strip, W wide along it).
        assert!(
            xc < c_end + W && xd > c2 - W,
            "{pair:?} at sheet x {xc} and {xd}"
        );
        parts.order.set(c, d, false, true);
    };
    for _ in 0..8 {
        match SpatialState::make(parts.clone()) {
            Ok(state) => return state,
            Err(SpatialRefusal::OrderMissingPairs { pairs }) => {
                for pair in pairs {
                    stack(&mut parts, pair);
                }
            }
            Err(SpatialRefusal::Plane {
                refusal: oristudio_fold::FoldRefusal::LayerOrder { violations },
                ..
            }) if violations.iter().all(|v| {
                matches!(
                    v,
                    Violation::ExtraPair { .. } | Violation::MissingPair { .. }
                )
            }) =>
            {
                for violation in violations {
                    match violation {
                        Violation::ExtraPair { pair } => {
                            parts.order.remove(pair);
                        }
                        Violation::MissingPair { pair } => stack(&mut parts, pair),
                        _ => unreachable!(),
                    }
                }
            }
            Err(e) => panic!("{}: {e} {e:?}", e.code()),
        }
    }
    panic!("the cut strip's order did not close");
}

/// The fastest of three runs of `f`, in milliseconds, and its last result.
fn fastest<T>(mut f: impl FnMut() -> T) -> (f64, T) {
    let mut best = f64::INFINITY;
    let mut last = None;
    for _ in 0..3 {
        let start = std::time::Instant::now();
        let out = f();
        best = best.min(start.elapsed().as_secs_f64() * 1e3);
        last = Some(out);
    }
    (best, last.unwrap_or_else(|| unreachable!()))
}

/// The cost of many sliding faces (the plan's "Cost", for sliding per
/// sheet): S1 with C and D precreased across as finely as the thin-piece
/// rule allows, so C slides over D as two sheets of hundreds of faces, its
/// faces sweeping across D's the whole 45° Wm's hinge allows toward Ws, and
/// meeting G's wall the other way. Timed, the fastest of three runs, single
/// thread, as the reach (the motion check both ways, with the closure and
/// the split it needs) and as the whole fold by 45° toward Ws (the landing
/// and Edit's gate besides); its result is realised by the oracle. To set
/// beside the face cap's figures (`spatial_fold_campaigns.rs`,
/// `the_3d_fold_with_the_motion_at_the_face_cap`).
#[test]
#[ignore = "a timing; run with --release --ignored --nocapture --test-threads=1"]
fn the_cost_of_many_sliding_faces() {
    for spacing in [0.01, 0.004, 0.002, 0.0012] {
        let state = s1_cut(spacing);
        let parent = FoldParent::Spatial(&state);
        let faces = state.parts().faces.len();
        let in_table = state
            .table()
            .map_or(0, |t| state.plane_of().iter().filter(|&&p| p == t).count());
        let stacked = state.parts().order.len();
        let op = about_e1(&state, Mountain, 45.0);
        let (reach_ms, reach) = fastest(|| parent.reach(&op));
        let (fold_ms, folded) = fastest(|| parent.fold(&op));
        let read =
            |way: &Result<oristudio_fold::WayReach, oristudio_fold::SpatialRefused>| match way {
                Ok(way) => match &way.stop {
                    Some(stop) => {
                        format!("stop at {:.4}° ({:?})", stop.angle.to_degrees(), stop.start)
                    }
                    None => format!("clear through {}°", f64::from(way.extent) / 1e7),
                },
                Err(e) => e.code().to_string(),
            };
        let made = match folded {
            Ok(landed) => {
                let next = spatial(landed, "the cut strip turned 45°");
                format!("made, {} pairs stacked", next.parts().order.len())
            }
            Err(e) => format!("refused as {}", e.code()),
        };
        eprintln!(
            "spacing {spacing}: {faces} faces ({in_table} in the table), {stacked} pairs stacked; \
             reach {reach_ms:.2} ms (toward Ws {}; away {}), fold {fold_ms:.2} ms ({made})",
            read(&reach.mountain),
            read(&reach.valley),
        );
    }
}
