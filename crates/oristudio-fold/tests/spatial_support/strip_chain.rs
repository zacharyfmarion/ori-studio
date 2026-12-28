//! The strip chain built by hand (`tests/spatial_fold_sliding.rs`, and the
//! random 3D campaign's strip chains, `tests/spatial_fold_campaigns.rs`): a
//! 20:1 strip folded into a chain of panels, every crease running from one
//! long edge to the other, so no vertex is inside the sheet and Edit's
//! closure asks nothing of the angles. From the strip's left end:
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
//! lies stacked on D in the table, a plane perpendicular to the fold line
//! e1: the fold of Wm about e1 turns C in the table's plane, sliding over D.
//! Mountain on Wm's front turns it toward Ws (whose hinge limits it to 45°),
//! Valley away (to 315°).

use oristudio_fold::spatial::Pose;
use oristudio_fold::{
    CreaseKind, Direction, FoldAngle, FoldParent, Letter, PlainFold, Sheet, Side, SpatialFold,
    SpatialParts, SpatialState, StartSide, State,
};

use super::{Mountain, Valley, op_in, plane_line, realised};
use crate::support::{Point, through};

/// The strip's width (its length is 1) and the panels' layout: Wm's hinge
/// e1 runs up the z axis from z = `P`, and Ws's top crease c3 is level at
/// z = `V3`.
pub const W: f64 = 0.05;
pub const P: f64 = 0.01;
pub const X0: f64 = 0.4;
pub const V3: f64 = 0.085;

/// Sheet points inside each panel.
pub const C: Point = [0.1, 0.025];
pub const WM: Point = [0.4, 0.025];
pub const WS: Point = [0.46, 0.025];
pub const G: Point = [0.57, 0.025];
pub const D1: Point = [0.73, 0.025];
pub const D2: Point = [0.9, 0.025];
pub const D_BACK: Point = [0.97, 0.025];

/// The precrease across D: at y = −0.2 in the table, short of where C lies
/// at the start (down to y = −0.188).
pub const PRECREASE: f64 = 0.805;
/// The fold back of D's end, 180° over D toward C, its raw end at
/// y = −0.295 in the table.
pub const FOLD_BACK: f64 = 0.95;

/// The pocket D's end makes folded back over D at this sheet x: its folded
/// edge at y = −0.255 in the table, past C (down to y = −0.188), its raw
/// end at y = −0.115, under C.
pub const POCKET: f64 = 0.86;

/// C's end folded under C at this sheet x: the layer under C reaches to
/// sheet x 0.16, over the near part of D, whose far edge meets the folded
/// edge about 8° into the turn toward Ws.
pub const C_POCKET: f64 = 0.08;

/// D's end hangs down from the table from this sheet x, its hinge at
/// y = −0.295.
pub const HANGING: f64 = 0.9;

/// The four chords k, e1, c3 and c2, as their ends on the strip's edges.
pub fn chords() -> [(Point, Point); 4] {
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

pub fn across(x: f64) -> (Point, Point) {
    ([x, 0.0], [x, W])
}

/// What a parent holds beyond the chain.
#[derive(Debug, Clone, Copy)]
pub struct Layout {
    /// Ws's turn about e1, in degrees from Wm's plane the way that puts it
    /// at y < 0: 315 stacks D under C, 260 puts D beside it.
    pub ws: f64,
    /// A precrease across D at this sheet x.
    pub precrease: Option<f64>,
    /// D's end folded back 180° over D toward C.
    pub fold_back: Option<FoldBack>,
    /// D's end, from this sheet x on, hanging down from the table: a valley
    /// at 90° on D, whose front looks down, so it stands away from C.
    pub hanging: Option<f64>,
    /// C's end, up to this sheet x, folded back 180° under C, D between the
    /// two: a pocket C carries around D.
    pub c_pocket: Option<f64>,
    /// C lies on D (its sides set), and on which of the precrease's two
    /// faces: whether C lies on the far one's front, when it overlaps it.
    pub stacked: bool,
    pub far_side: Option<bool>,
}

impl Layout {
    /// The review's probe S1: C on precreased paper.
    pub const S1: Layout = Layout {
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
    pub fn pocket(at: f64, inside: bool) -> Layout {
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
pub struct FoldBack {
    pub at: f64,
    /// Where C lies against the folded-back layer at the start: inside the
    /// pocket, between it and D (true), or over both (false); none when C
    /// does not reach it then.
    pub pocket: Option<bool>,
}

impl FoldBack {
    /// The fold back at [`FOLD_BACK`], its raw end past C.
    pub const FAR: FoldBack = FoldBack {
        at: FOLD_BACK,
        pocket: None,
    };

    /// Sheet points just short of the fold, in D, and just past it, in the
    /// folded-back layer.
    pub fn faces(self) -> (Point, Point) {
        ([self.at - 0.02, 0.025], [self.at + 0.02, 0.025])
    }
}

/// The parent of `layout`, built by hand on the precreased strip; Edit's
/// gate refuses it with the refusal's code.
pub fn parent_or(layout: Layout) -> Result<SpatialState, String> {
    parent_parts(layout, &[])
        .and_then(|parts| SpatialState::make(parts).map_err(|e| format!("{}: {e}", e.code())))
}

/// The parts of [`parent_or`]'s parent, the strip also precreased across at
/// each sheet x of `cuts`, before Edit's gate.
pub fn parent_parts(layout: Layout, cuts: &[f64]) -> Result<SpatialParts, String> {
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
pub fn parent(layout: Layout) -> SpatialState {
    let state = parent_or(layout).unwrap_or_else(|e| panic!("{layout:?}: {e}"));
    realised(&state, "the parent");
    state
}

/// The crease on the chord `(a, b)`.
pub fn crease_on(parts: &SpatialParts, (a, b): (Point, Point)) -> usize {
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
pub fn c_under(x: f64) -> Point {
    [x / 2.0, 0.025]
}

/// The fold of Wm about e1, `letter` on Wm's front, by `degrees`.
pub fn about_e1(state: &SpatialState, letter: Letter, degrees: f64) -> SpatialFold {
    about_e1_from(state, WM, letter, degrees)
}

/// The fold about e1 of the panel at `on` (Wm, or Ws with all it carries),
/// `letter` on that panel's front, by `degrees`.
pub fn about_e1_from(state: &SpatialState, on: Point, letter: Letter, degrees: f64) -> SpatialFold {
    let [_, (a, b), ..] = chords();
    op_in(
        on,
        plane_line(FoldParent::Spatial(state), on, a, b, on),
        letter,
        degrees,
    )
}
