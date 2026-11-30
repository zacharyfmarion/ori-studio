//! How far a valley or mountain fold can turn each way, across the wire
//! (`implementation-plans/fold-3d-folds.md`, "Setting the angle" and "Motion
//! (D1′)": one run of the motion check per located line, which gives the
//! slider its whole valid range, its "until it touches" detent and what is
//! in the way).
//!
//! The answer is the engine's `FoldParent::reach` for the op's located fold,
//! on a flat parent or a 3D one, each way its own outcome: the hinges' extent,
//! the limit (the largest turn the fold makes that way) and the stop, if
//! paper meets paper before the extent, with its detent, the refusal a turn
//! past it becomes and the faces in the way; with no stop, the paper met at
//! the extent itself (`at_limit`), when it is not the hinge's own. A way
//! whose paper cannot fold at all is that refusal. Every value is in the
//! file's unit, 1e-7°.
//!
//! - **A fold along a line** (free, an axiom or a model line): its located
//!   line, as the routing resolves it (`crate::spatial`), with its `angle` and
//!   `landing` set aside, since the reach is the same at every turn and a tuck
//!   needs a full turn. `valley` is the op as a valley, `mountain` as a
//!   mountain, read as the op reads its letter (on the face at `on`, or as
//!   seen on flat paper). A value is a turn, which is what the op stores.
//! - **A fold along a crease** is a fold that stands, with an angle or
//!   without, since setting an angle is what makes it one: it needs `on`, and
//!   turns the flap there. `valley` is the way that turns its crease's signed
//!   angle up (toward a valley folded flat, as Edit and FOLD sign it),
//!   `mountain` the way down. Each way is the engine's fold that stands set
//!   one unit that way (`FoldParent::crease_fold`), so a way that fold
//!   refuses (its crease no hinge of the flap that way, say) is refused. A
//!   way with no room, the crease folded flat that way already, reaches
//!   nothing. Every value also comes as the angle the op stores to end there
//!   (`to`, as a fix's `to`: ρ ± turn, at 0 the letter it stood with), and
//!   the answer says where the crease stands now (`standing`). A stored
//!   `moving` is held against the flap, as when the op lands
//!   (`super::standing`).
//!
//! Not read here: an axiom's movers, which a fold along its line must move
//! (`mover_stays`), are checked when the fold lands, not by the reach.

use std::cell::OnceCell;

use oristudio_fold::pattern::opposite;
use oristudio_fold::reversal::StateRef;
use oristudio_fold::{
    FaceId, FoldAngle, FoldLanding, FoldParent, Letter, SpatialFold, SpatialRefused, Turn, WayReach,
};
use serde::Serialize;
use wasm_bindgen::prelude::*;

use super::standing::check_moving;
use super::{crease_target, line_fold, placed_fold, standing_angle};
use crate::bridge::settle;
use crate::resolve::{Rejection, check_choices, finite_point};
use crate::wire::{
    AlongLine, BridgeError, BridgeRefusal, Choices, CreaseTarget, LineInput, Op, Outcome, PlainOp,
    Point, Refusal,
};
use crate::{FoldEngine, bridge_error, parse_choices, parse_op, to_js_value};

/// How far a valley or mountain op's located fold can turn, each way (see
/// the module docs).
#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct Reached {
    /// The valley way: along a line, the op as a valley; along a crease,
    /// the way that turns the crease's signed angle up.
    pub valley: Outcome<WayReached>,
    /// The mountain way.
    pub mountain: Outcome<WayReached>,
    /// For a fold along a crease: the angle its crease stands at now, as an
    /// op stores it. Absent for a fold along a line.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub standing: Option<CreaseTarget>,
}

/// How far one way turns (the engine's `WayReach`), in 1e-7° units.
#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct WayReached {
    /// The hinges' own limit: the largest turn before a hinge on the line
    /// would fold past flat. A half turn for a fresh line; a crease standing
    /// at ρ turns at most 180° − ρ one way and 180° + ρ the other.
    pub extent: u32,
    /// The largest turn this way makes: the stop's detent, or the whole
    /// extent when nothing is in the way. The fold by any turn up to it is
    /// made when its landing accepts it, and by any turn past it refused.
    pub limit: u32,
    /// Where paper would first pass through paper within the extent; null
    /// when the whole extent is clear.
    pub stop: Option<ReachStop>,
    /// With the whole extent clear, the paper met at the hinges' own limit
    /// (the engine's `WayReach::at_limit`): what a turn past `extent` is
    /// refused at (its `code`, naming these faces), so the slider's
    /// hairline can say what is in the way there. It is no stop:
    /// `limit` stays `extent`, which lands. Its detent is where the motion
    /// check puts that meeting, the extent when the paper lies face on there
    /// and one unit short of it otherwise. Absent when the way stops first,
    /// or meets nothing there but the hinge's own paper.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub at_limit: Option<ReachStop>,
    /// For a fold along a crease: `extent` and `limit` as the angle the op
    /// stores to end there.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub to: Option<WayTargets>,
}

/// The angles a fold along a crease stores to end at its way's extent and
/// limit.
#[derive(Debug, Clone, Copy, PartialEq, Serialize)]
pub struct WayTargets {
    pub extent: CreaseTarget,
    pub limit: CreaseTarget,
}

/// Where a way first meets paper (the engine's `Stop`).
#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct ReachStop {
    /// The largest turn this way makes, in 1e-7° units: a face-on stop to
    /// the nearest unit, any other one unit short of it (plan, "The
    /// detent"); 0 when no turn is clear.
    pub detent: u32,
    /// What a turn past the detent is refused as: `edge_on_contact` when the
    /// paper slides onto paper in its own plane, otherwise
    /// `fold_sweeps_through_paper`.
    pub code: &'static str,
    /// The moving face and the face in its way, as the state names them.
    pub faces: [FaceId; 2],
    /// For a fold along a crease: the detent as the angle the op stores.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub to: Option<CreaseTarget>,
}

/// The reach of `op` on `state` (see the module docs). A refusal of the
/// whole answer is the op's, before any way is asked: a choice it cannot
/// use, a line or crease that does not resolve, a reference face or a line
/// a 3D parent cannot fold in. Thrown: an op that is no valley or mountain,
/// and the caller's other mistakes.
pub(crate) fn reach(
    state: StateRef<'_>,
    op: &Op,
    choices: &Choices,
) -> Result<Outcome<Reached>, BridgeError> {
    let (plain, letter) = match op {
        Op::Valley(plain) => (plain, Letter::Valley),
        Op::Mountain(plain) => (plain, Letter::Mountain),
        other => {
            return Err(BridgeError::InvalidInput(format!(
                "the reach is a valley's or a mountain's: a {} step does not turn",
                other.kind()
            )));
        }
    };
    let reached = check_choices(op.takes(), choices).and_then(|()| match plain.along.line {
        LineInput::Crease { at } => standing_reach(state, plain, at),
        _ => line_reach(state, plain, letter, choices),
    });
    Ok(settle(reached)?.into())
}

/// The reach of a fold along a line.
fn line_reach(
    state: StateRef<'_>,
    op: &PlainOp,
    letter: Letter,
    choices: &Choices,
) -> Result<Reached, Rejection> {
    // The located line: the reach is the same at any turn, and sets a
    // tuck's landing aside.
    let located = PlainOp {
        angle: None,
        along: AlongLine {
            landing: FoldLanding::Outer,
            ..op.along.clone()
        },
        ..op.clone()
    };
    let (parent, fold) = match state {
        StateRef::Flat(flat) => (
            FoldParent::Flat(flat),
            line_fold(flat, &located, letter, choices, Turn::FULL)?.1,
        ),
        StateRef::Spatial(spatial) => (
            FoldParent::Spatial(spatial),
            placed_fold(spatial, &located, letter, choices.root.as_ref())?,
        ),
    };
    let reach = parent.reach(&fold);
    // The op's letter is the fold's, read on its reference face: the other
    // letter is the other way.
    let as_op = way_of(reach.way(fold.letter), None);
    let other = way_of(reach.way(opposite(fold.letter)), None);
    Ok(match letter {
        Letter::Valley => Reached {
            valley: as_op,
            mountain: other,
            standing: None,
        },
        Letter::Mountain => Reached {
            valley: other,
            mountain: as_op,
            standing: None,
        },
    })
}

/// The reach of a fold along the crease through the sheet point `at`: a
/// fold that stands, each way resolved by the engine.
fn standing_reach(state: StateRef<'_>, op: &PlainOp, at: Point) -> Result<Reached, Rejection> {
    let on = op.on.ok_or_else(|| {
        BridgeError::InvalidInput(
            "a fold along a crease turns the flap at `on`: give `on` to ask its reach".to_string(),
        )
    })?;
    finite_point("on", on)?;
    finite_point("crease point", at)?;
    let parent = match state {
        StateRef::Flat(flat) => FoldParent::Flat(flat),
        StateRef::Spatial(spatial) => FoldParent::Spatial(spatial),
    };
    let rho = standing_angle(state, at).ok_or(BridgeRefusal::CreaseNotFound { point: at })?;
    let full = i64::from(FoldAngle::FULL_UNITS);
    // The fold that stands set one unit each way: its letter that way, or
    // its refusal; none with no room that way.
    let one_unit = |sign: i64| {
        let target = rho + sign;
        (target.abs() <= full).then(|| parent.crease_fold(on, at, target))
    };
    let (up, down) = (one_unit(1), one_unit(-1));
    if [&up, &down].into_iter().flatten().any(Result::is_ok) {
        check_moving(parent, op, on, at)?;
    }
    // Both ways turn the same flap about the same line, so the first way
    // that resolves asks the one reach, and each way reads it by its letter.
    let reach = OnceCell::new();
    let way = |resolved: &Option<Result<SpatialFold, SpatialRefused>>, sign: i64| match resolved {
        None => Outcome::Ok(way_reached(
            &WayReach {
                extent: 0,
                stop: None,
                at_limit: None,
            },
            Some((rho, sign)),
        )),
        Some(Err(refused)) => Outcome::Refused(refused.clone().into()),
        Some(Ok(fold)) => way_of(
            reach.get_or_init(|| parent.reach(fold)).way(fold.letter),
            Some((rho, sign)),
        ),
    };
    Ok(Reached {
        valley: way(&up, 1),
        mountain: way(&down, -1),
        standing: Some(crease_target(rho, rho)),
    })
}

/// One way of the engine's reach on the wire; for a fold along a crease
/// standing at `rho`, turning it by `sign`, with the angles its op stores.
fn way_of(
    way: &Result<WayReach, SpatialRefused>,
    standing: Option<(i64, i64)>,
) -> Outcome<WayReached> {
    match way {
        Ok(way) => Outcome::Ok(way_reached(way, standing)),
        Err(refused) => Outcome::Refused(Refusal::from(refused.clone())),
    }
}

fn way_reached(way: &WayReach, standing: Option<(i64, i64)>) -> WayReached {
    let stored =
        |units: u32| standing.map(|(rho, sign)| crease_target(rho + sign * i64::from(units), rho));
    let reach_stop = |stop: &oristudio_fold::spatial::Stop| ReachStop {
        detent: stop.detent,
        code: stop.refusal().code(),
        faces: stop.faces,
        to: stored(stop.detent),
    };
    WayReached {
        extent: way.extent,
        limit: way.limit(),
        stop: way.stop.as_ref().map(reach_stop),
        at_limit: way.at_limit.as_ref().map(reach_stop),
        to: stored(way.extent)
            .zip(stored(way.limit()))
            .map(|(extent, limit)| WayTargets { extent, limit }),
    }
}

#[wasm_bindgen]
impl FoldEngine {
    /// How far a valley or mountain op's located fold can turn each way:
    /// `{ status, valley, mountain, standing? }`, each way an outcome of its
    /// own (`crate::spatial::reach`). `choices` may be `undefined`.
    pub fn reach(&self, state: u32, op: JsValue, choices: JsValue) -> Result<JsValue, JsValue> {
        let op = parse_op(op)?;
        let choices = parse_choices(choices)?;
        to_js_value(
            &self
                .inner
                .reach(state, &op, &choices)
                .map_err(bridge_error)?,
        )
    }
}
