//! What a film of a sequence plays (`implementation-plans/fold-video-export.md`):
//! the paper as a state leaves it, and how a step's paper gets there
//! (`oristudio_fold::spatial::transition`). A step no motion is found for
//! still answers: its paper jumps, with the reason.

use js_sys::{Array, Float32Array, Uint8Array, Uint32Array};
use oristudio_fold::ActionKind;
use oristudio_fold::reversal::StateRef;
use oristudio_fold::spatial::transition::{
    CutReason, MovingPaper, Stacking, at_rest, landing, transition,
};
use oristudio_fold::spatial::{Pose, StatePoses, poses};
use oristudio_fold::view::HomeView;
use wasm_bindgen::prelude::*;

use crate::bridge::{Bridge, Held, shape};
use crate::fields::Fields;
use crate::wire::BridgeError;
use crate::{FoldEngine, bridge_error};

/// The paper as it lies in one state.
#[derive(Debug, Clone)]
pub struct Still {
    pub view: HomeView,
    pub paper: MovingPaper,
}

/// One way the paper goes: a precrease is two, there and back, and any other
/// step one.
#[derive(Debug, Clone)]
pub struct Leg {
    /// The home cameras of the states it leads from and to.
    pub start_view: HomeView,
    pub goal_view: HomeView,
    /// Takes the frame of the state it leads from to the landed state's; none
    /// where they are one.
    pub landing: Option<Pose>,
    /// Why the paper jumps to the goal, if it does: it is then at rest there,
    /// in the landed state's frame.
    pub cut: Option<CutReason>,
    /// None when only the view turns. It moves in the frame of the state it
    /// leads from.
    pub paper: Option<MovingPaper>,
}

impl Bridge {
    pub fn still(&self, state: u32) -> Result<Still, BridgeError> {
        let state = self.poses(state)?;
        Ok(Still {
            view: state.view,
            paper: resting(&state)?,
        })
    }

    /// How the paper gets to `to`, from `from` or else from the state `to`'s
    /// step was made on, which must still be held. A sheet, made on nothing,
    /// jumps.
    pub fn motion(&self, from: Option<u32>, to: u32) -> Result<Vec<Leg>, BridgeError> {
        let held = self.held(to)?;
        let goal = self.poses(to)?;
        let Some(start) = from.or(held.made_from()) else {
            return Ok(vec![jump(&goal, &goal, CutReason::OtherPaper)?]);
        };
        let parent = self.parent(to, start)?;
        let start = poses(parent);
        if from.is_none() {
            if let Held::View { .. } = held
                && start.faces == goal.faces
            {
                return Ok(vec![if start.sides == goal.sides {
                    turn(&start, &goal)
                } else {
                    jump(&start, &goal, CutReason::Order)?
                }]);
            }
            if let Some(folded) = halfway(held, parent) {
                return Ok(match folded {
                    Some(folded) => vec![leg(&start, &folded)?, leg(&folded, &goal)?],
                    // Its crease is there from the first, and the second
                    // leaves it be.
                    None => vec![jump(&start, &goal, CutReason::NoPath)?, turn(&goal, &goal)],
                });
            }
        }
        Ok(vec![leg(&start, &goal)?])
    }
}

/// A precrease's paper while it is folded, before it is unfolded again: along
/// the whole line, also where only part of it is creased, as one does by hand.
/// Its `None` is a precrease whose paper cannot fold so; the outer one, any
/// other step.
fn halfway(held: &Held, parent: StateRef<'_>) -> Option<Option<StatePoses>> {
    match (held, parent) {
        (
            Held::Fold {
                folded,
                kind: ActionKind::Precrease,
                ..
            },
            StateRef::Flat(parent),
        ) => {
            let folded = parent.precrease_folded(folded).ok();
            Some(folded.map(|folded| poses(StateRef::Flat(&folded))))
        }
        // Any other fold turns a hinge.
        (Held::Spatial { folded, .. }, StateRef::Spatial(parent))
            if folded.report.hinges.is_empty() =>
        {
            let folded = parent.precrease_folded(&folded.report).ok();
            Some(folded.map(|folded| poses(shape(&folded))))
        }
        _ => None,
    }
}

/// The motion between two states, or the jump where there is none.
fn leg(start: &StatePoses, goal: &StatePoses) -> Result<Leg, BridgeError> {
    match transition(start, goal) {
        Ok(motion) => Ok(Leg {
            landing: unless_one(motion.landing),
            paper: Some(motion.paper),
            ..turn(start, goal)
        }),
        Err(reason) => jump(start, goal, reason),
    }
}

/// Only the view turns.
fn turn(start: &StatePoses, goal: &StatePoses) -> Leg {
    Leg {
        start_view: start.view,
        goal_view: goal.view,
        landing: None,
        cut: None,
        paper: None,
    }
}

fn jump(start: &StatePoses, goal: &StatePoses, reason: CutReason) -> Result<Leg, BridgeError> {
    Ok(Leg {
        landing: landing(start, goal).and_then(unless_one),
        cut: Some(reason),
        paper: Some(resting(goal)?),
        ..turn(start, goal)
    })
}

fn unless_one(landing: Pose) -> Option<Pose> {
    (landing != Pose::IDENTITY).then_some(landing)
}

/// A state is always one sheet with itself.
fn resting(state: &StatePoses) -> Result<MovingPaper, BridgeError> {
    at_rest(state).map_err(|reason| BridgeError::Engine {
        code: "still",
        message: format!("a state does not lie as it says: {reason:?}"),
    })
}

#[wasm_bindgen]
impl FoldEngine {
    /// The paper as it lies in `state`: `FoldStill` in TS.
    pub fn still(&self, state: u32) -> Result<JsValue, JsValue> {
        let still = self.inner.still(state).map_err(bridge_error)?;
        Ok(Fields::new()
            .plain("view", &still.view)?
            .set("paper", paper_object(&still.paper)?)?
            .into())
    }

    /// How the paper gets to `to`, from `from` or else from the state `to`'s
    /// step was made on: `FoldMotionLeg[]` in TS.
    pub fn motion(&self, from: Option<u32>, to: u32) -> Result<Vec<JsValue>, JsValue> {
        let legs = self.inner.motion(from, to).map_err(bridge_error)?;
        legs.iter().map(leg_object).collect()
    }
}

fn leg_object(leg: &Leg) -> Result<JsValue, JsValue> {
    let paper = leg.paper.as_ref().map(paper_object).transpose()?;
    Ok(Fields::new()
        .plain("start_view", &leg.start_view)?
        .plain("goal_view", &leg.goal_view)?
        .plain("landing", &leg.landing)?
        .plain("cut", &leg.cut)?
        .set("paper", paper.unwrap_or(JsValue::NULL))?
        .into())
}

fn paper_object(paper: &MovingPaper) -> Result<JsValue, JsValue> {
    let ends = paper.panels.iter().scan(0, |end, ring| {
        *end += ring.len();
        Some(*end)
    });
    let start = paper.start.as_ref().map(stacking_fields).transpose()?;
    let moving = Array::new();
    for (from, stacking) in &paper.moving {
        let from = u32::try_from(*from).unwrap_or(u32::MAX);
        moving.push(&stacking_fields(stacking)?.number("from", from)?.into());
    }
    let moments = &paper.moments;
    Ok(Fields::new()
        .set("sheet", floats(paper.sheet.iter().flatten()))?
        .set("ring_start", indices(std::iter::once(0).chain(ends)))?
        .set("ring", indices(paper.panels.iter().flatten().copied()))?
        .set("marks", floats(paper.marks.iter().flatten().flatten()))?
        .set("moments", floats(moments.iter().map(|m| &m.at)))?
        .set(
            "places",
            floats(moments.iter().flat_map(|m| m.places.iter().flatten())),
        )?
        .set("start_lean", floats(moments.iter().map(|m| &m.start_lean)))?
        .set("goal_lean", floats(moments.iter().map(|m| &m.goal_lean)))?
        .set("start", start.map_or(JsValue::NULL, JsValue::from))?
        .set("moving", moving)?
        .set("goal", stacking_fields(&paper.goal)?)?
        .into())
}

fn stacking_fields(stacking: &Stacking) -> Result<Fields, JsValue> {
    let edges: Vec<u8> = stacking.edges.iter().map(|&edge| edge as u8).collect();
    Fields::new()
        .set("plane", indices(stacking.plane.iter().copied()))?
        .set("layer", indices(stacking.layer.iter().copied()))?
        .set("lead", indices(stacking.lead.iter().copied()))?
        .set("orders", indices(stacking.orders.iter().flatten().copied()))?
        .set("edges", Uint8Array::from(edges.as_slice()))?
        .set(
            "marks",
            indices([stacking.marks.start, stacking.marks.end].into_iter()),
        )
}

fn floats<'a>(values: impl Iterator<Item = &'a f64>) -> Float32Array {
    let values: Vec<f32> = values.map(|&x| x as f32).collect();
    Float32Array::from(values.as_slice())
}

fn indices(values: impl Iterator<Item = usize>) -> Uint32Array {
    let values: Vec<u32> = values
        .map(|x| u32::try_from(x).unwrap_or(u32::MAX))
        .collect();
    Uint32Array::from(values.as_slice())
}
