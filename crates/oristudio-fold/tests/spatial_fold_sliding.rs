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
//! | D | on the table under C, a strip along −y at x ≈ 0.17 | (a precrease, and a fold back, in some parents) |
//!
//! So C, carried by Wm, lies stacked on D in the table, a plane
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
    /// D's end folded back over D toward C.
    fold_back: bool,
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
        fold_back: false,
        stacked: true,
        far_side: None,
    };
}

/// The parent of `layout`, built by hand on the precreased strip; Edit's
/// gate refuses it with the refusal's code.
fn parent_or(layout: Layout) -> Result<SpatialState, String> {
    let sheet = Sheet::rectangle(20.0, 1.0).unwrap_or_else(|e| panic!("{e}"));
    let mut state = State::flat(sheet, StartSide::Front).unwrap_or_else(|e| panic!("{e}"));
    let extra: Vec<(Point, Point)> = layout
        .precrease
        .into_iter()
        .chain(layout.fold_back.then_some(FOLD_BACK))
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
    if layout.fold_back {
        let k = crease_on(&parts, across(FOLD_BACK));
        parts.creases[k].kind = CreaseKind::Folded(Mountain);
        // D's front looks down: the end folded back lies on D's back, up.
        parts.order.set(id(D_BACK), id(D2), false, false);
    }
    if layout.stacked {
        parts.order.set(id(C), id(D1), false, true);
        if let Some(side) = layout.far_side {
            parts.order.set(id(C), id(D2), side, true);
        }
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
    SpatialState::make(parts).map_err(|e| format!("{}: {e}", e.code()))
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

/// The fold of Wm about e1, `letter` on Wm's front, by `degrees`.
fn about_e1(state: &SpatialState, letter: Letter, degrees: f64) -> SpatialFold {
    let [_, (a, b), ..] = chords();
    op_in(
        WM,
        plane_line(FoldParent::Spatial(state), WM, a, b, WM),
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
        fold_back: true,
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
        fold_back: false,
        stacked: false,
        far_side: None,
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
