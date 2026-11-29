//! Precrease and Divide line on a 3D parent
//! (`implementation-plans/fold-3d-folds.md`, "Bridge, wire, fingerprints",
//! Routing: "Precrease and Divide line need the plane view"; D4, D6).
//!
//! - **Precrease.** On a 3D parent the op names its plane by its reference
//!   face (`on`) and its direction is read on that face's front (D4). Its
//!   line comes from anchors read in that plane, as a valley's does
//!   ([`placed_fold`]): a free line through two sheet points, or a crease.
//!   An axiom line is not yet (`placed_parent`: its root would be stored in
//!   the plane's frame, with the plane's axiom candidates), and a model line
//!   has no plane (`invalid_input`). `moving` and the seed name the moving
//!   side and what moves, sheet points on the plane's paper. With an
//!   `extent` it creases part of the line. The engine lands it
//!   (`SpatialState::precrease`): a 3D state with the new creases at 0°, or
//!   with the marks, held as a 3D fold is. Without `on` it is spelled for
//!   flat paper, as seen, which 3D paper has not (`placed_parent`).
//! - **Divide line** picks an edge among the landmarks of the plane it is
//!   on and stores sheet points, so on a 3D state it needs only that
//!   plane's landmarks ([`Bridge::plane_landmarks`]), with its marks among
//!   them. Today's `landmarks` call is a flat state's and still throws
//!   `placed_parent` for a 3D state, so the flat canvas answers none there
//!   until the 3D pane picks on a plane (Phase 2).

use oristudio_fold::reversal::StateRef;
use oristudio_fold::spatial::PlaneLandmarks;
use oristudio_fold::{
    Direction, FoldLanding, FoldRefusal, Letter, SpatialFolded, SpatialRefusal, SpatialRefused,
    SpatialState,
};
use wasm_bindgen::prelude::*;

use super::placed_fold;
use crate::bridge::Bridge;
use crate::resolve::{Rejection, finite_point, precrease_extent};
use crate::wire::{AlongLine, BridgeError, BridgeRefusal, Op, PaperSide, PlainOp, Point};
use crate::{FoldEngine, bridge_error, parse, to_js_value};

/// A precrease op on the 3D `parent` (see the module docs), landed but not
/// held. Its choices were checked before.
pub(crate) fn placed_precrease(parent: &SpatialState, op: &Op) -> Result<SpatialFolded, Rejection> {
    let Op::Precrease(precrease) = op else {
        return Err(
            BridgeError::InvalidInput(format!("a {} step is no precrease", op.kind())).into(),
        );
    };
    let placed = || Rejection::from(BridgeRefusal::PlacedParent { op: "precrease" });
    if precrease.on.is_none() || precrease.along.line.is_axiom() {
        return Err(placed());
    }
    let letter = match precrease.along.direction {
        Some(Direction::Valley) => Letter::Valley,
        Some(Direction::Mountain) => Letter::Mountain,
        None => {
            return Err(
                BridgeError::InvalidInput("a precrease needs its direction".to_string()).into(),
            );
        }
    };
    let extent = precrease_extent(op)?;
    // Its line, side and seed as a valley's in the same plane: no angle and
    // no `up`, and no tuck landing, which a precrease does not read on flat
    // paper either.
    let plain = PlainOp {
        along: AlongLine {
            landing: FoldLanding::Outer,
            ..precrease.along.clone()
        },
        angle: None,
        on: precrease.on,
        up: None,
    };
    let fold = placed_fold(parent, &plain, letter)?;
    parent
        .precrease(&fold, &extent)
        .map_err(|refused| Rejection::Refused(refused.into()))
}

impl Bridge {
    /// The landmarks of the plane of the face at the sheet point `on`, on
    /// the 3D state `state`, seen from that face's `seen` side, with
    /// Divide-line `marks` (sheet points) on that plane's paper among its
    /// points: what Divide line picks an edge among on a raised plane
    /// (`SpatialState::plane_landmarks`). What is seen is the plane's own
    /// paper's: paper of another plane in front of it is the 3D pane's to
    /// judge, by its camera (Phase 2). A flat state's landmarks are
    /// [`Bridge::landmarks`]'; asked here of one, or with an `on` inside no
    /// face, it is the caller's mistake (`invalid_input`). An engine fault is
    /// thrown under its own code.
    pub fn plane_landmarks(
        &self,
        state: u32,
        on: Point,
        seen: PaperSide,
        marks: &[Point],
    ) -> Result<PlaneLandmarks, BridgeError> {
        finite_point("on", on)?;
        for &mark in marks {
            finite_point("mark", mark)?;
        }
        let StateRef::Spatial(spatial) = self.state(state)? else {
            return Err(BridgeError::InvalidInput(
                "a flat state's landmarks are `landmarks`': it has one plane".to_string(),
            ));
        };
        spatial
            .plane_landmarks(on, seen.into(), marks)
            .map_err(|refused| landmarks_error(on, refused))
    }
}

/// Why a plane's landmarks were not answered, thrown: an `on` inside no face
/// is the caller's mistake, and anything else the engine's fault, under its
/// own code.
fn landmarks_error(on: Point, refused: SpatialRefused) -> BridgeError {
    match refused.refusal {
        SpatialRefusal::Flat(FoldRefusal::WitnessNotInFace { .. }) => {
            BridgeError::InvalidInput(format!("on {on:?} names no plane: {refused}"))
        }
        _ => BridgeError::Engine {
            code: refused.code(),
            message: refused.to_string(),
        },
    }
}

#[wasm_bindgen]
impl FoldEngine {
    /// A 3D state's landmarks on one plane: the plane of the face at the
    /// sheet point `on`, seen from its `seen` side (`'front' | 'back'`),
    /// with Divide-line `marks` (sheet points) on its paper.
    pub fn plane_landmarks(
        &self,
        state: u32,
        on: JsValue,
        seen: JsValue,
        marks: JsValue,
    ) -> Result<JsValue, JsValue> {
        let on: Point = parse("on", on)?;
        let seen: PaperSide = parse("seen", seen)?;
        let marks: Vec<Point> = parse("marks", marks)?;
        to_js_value(
            &self
                .inner
                .plane_landmarks(state, on, seen, &marks)
                .map_err(bridge_error)?,
        )
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// An `on` inside no face is thrown as bad input; an engine fault the
    /// query meets keeps the engine's code and message.
    #[test]
    fn only_an_on_inside_no_face_is_the_callers_mistake() {
        let outside = landmarks_error(
            [1.5, 0.5],
            FoldRefusal::WitnessNotInFace { point: [1.5, 0.5] }.into(),
        );
        assert_eq!(outside.code(), "invalid_input");
        let fault = landmarks_error(
            [0.75, 0.5],
            SpatialRefusal::Internal {
                message: "plane 3 has no view".to_string(),
            }
            .into(),
        );
        assert_eq!(fault.code(), "internal");
        assert!(fault.to_string().contains("plane 3 has no view"), "{fault}");
    }
}
