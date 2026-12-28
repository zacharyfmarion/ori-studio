//! A tool's preview queries on a 3D parent (`implementation-plans/
//! fold-3d-folds.md`, the Phase 2 checklist's "the Precrease tool's preview
//! queries (analyse, action, depth choices, cross-section) routed on 3D
//! parents, with their wire shapes", and "axiom lines on 3D parents"):
//! each answers on the plane its op's reference face (`on`) names, as the
//! engine's plane view reads it (`SpatialState::plane_analysis`,
//! `plane_action`, `plane_depth_choices`, `plane_cross_section`,
//! `plane_axiom_candidates`).
//!
//! - **The op** is a valley, a mountain or a precrease spelled for a 3D
//!   parent: its line from anchors read in its plane, an axiom's with its
//!   root stored in that plane's frame ([`super::placed_fold`]). Any other
//!   op that folds needs flat paper (`placed_parent`), and so does a
//!   precrease through chosen layers (`layers: 'chosen'`); one that moves
//!   no paper has nothing to analyse (`invalid_input`), as on a flat parent.
//! - **Analyse** answers what the 3D fold would move: the plane's flaps,
//!   every face that moves, the paper it carries off the plane; a precrease
//!   of part of its line, what it would mark. What an axiom carries must
//!   move (`mover_stays`), as on flat paper.
//! - **Action** is the fold's picture in its plane, seen from a side of the
//!   reference face: [`Bridge::action`] asks it from the front, the side a
//!   3D op's letter is read on (D4); [`Bridge::plane_action`] from either.
//! - **A tuck picked by hand** (a valley or mountain landing `against` one
//!   target) is analysed and pictured as the tuck its apply lands
//!   (`SpatialState::plane_tuck_analysis`, `plane_tuck_action`): the moving
//!   set the tuck lands, refused where the tuck is before it lands (a
//!   target the fold moves, one its paper does not reach), as flat paper's
//!   bridge answers a tuck (`State::analyse_tuck_fold`, `tuck_action`).
//!   Its target is read as its apply reads it (`placements::tucked_target`);
//!   depth choices read the plain fold's stacks, as on flat paper.
//! - **Depth choices** are the plane's stack at the pick, counted from the
//!   side the fold turns toward, each with what the whole fold moves.
//! - **The cross-section and the axiom candidates** take no op, so a 3D
//!   state's are their own calls, which name the plane: today's
//!   `cross_section` and `axiom_candidates` read a flat state's model frame
//!   and still refuse a 3D one (`placed_parent`).
//!
//! Every answer's geometry is in the plane's frame, with that frame on the
//! wire (`PlaneAnalysed`, `PlaneSeen`); a picture or a section is drawn
//! under the view it is seen with, mirrored when that side looks away from
//! the plane's up.

use oristudio_fold::reversal::StateRef;
use oristudio_fold::spatial::PlaneLineRefused;
use oristudio_fold::{
    ActionKind, CrossSection, Direction, Extent, FoldLanding, Letter, Side, SpatialFold,
    SpatialState,
};
use oristudio_geometry::Line;
use wasm_bindgen::prelude::*;

use super::placed_fold;
use super::placements::tucked_target;
use crate::bridge::{Bridge, settle};
use crate::joins::section_joins_in;
use crate::resolve::{
    Rejection, axiom_of, check_choices, finite_point, model_line, precrease_extent,
};
use crate::wire::{
    Acted, AlongLine, Analysed, BridgeError, BridgeRefusal, Choices, DepthChosen, LineInput, Op,
    Outcome, PaperSide, PlainOp, PlaneAnalysed, PlaneCandidates, PlaneSectioned, PlaneSeen, Point,
    Section,
};
use crate::{FoldEngine, bridge_error, parse, to_js_value};

/// A plane query's refusal on the wire: the plane's, or the line's.
pub(crate) fn plane_line_rejection(refused: PlaneLineRefused) -> Rejection {
    match refused {
        PlaneLineRefused::Plane(refused) => Rejection::Refused(refused.into()),
        PlaneLineRefused::Line(refusal) => Rejection::Refused(refusal.into()),
    }
}

/// The 3D fold a preview query asks of the 3D `parent` (see the module
/// docs): a valley's or mountain's, or a precrease's with its extent, and
/// the picture's kind. Its choices are checked here.
pub(crate) struct Asked {
    pub fold: SpatialFold,
    pub kind: ActionKind,
    pub extent: Extent,
    /// An axiom line's axiom, whose movers the fold must move.
    pub axiom: Option<oristudio_fold::Axiom>,
    /// The op's landing: a valley's or mountain's own, outer for a
    /// precrease. The fold above lands outer.
    pub landing: FoldLanding,
}

impl Asked {
    pub(crate) fn of(
        parent: &SpatialState,
        op: &Op,
        choices: &Choices,
    ) -> Result<Asked, Rejection> {
        check_choices(op.takes(), choices)?;
        let root = choices.root.as_ref();
        let (plain, letter, kind) = match op {
            Op::Valley(plain) => (plain.clone(), Letter::Valley, ActionKind::Fold),
            Op::Mountain(plain) => (plain.clone(), Letter::Mountain, ActionKind::Fold),
            Op::Precrease(precrease) => {
                // Only flat paper chooses layers (`State::precrease_chosen`):
                // through chosen layers on a 3D parent is refused, never read
                // as the carried precrease of the same seed.
                if precrease.chosen() {
                    return Err(BridgeRefusal::PlacedParent { op: op.kind() }.into());
                }
                let letter = match precrease.along.direction {
                    Some(Direction::Valley) => Letter::Valley,
                    Some(Direction::Mountain) => Letter::Mountain,
                    None => {
                        return Err(BridgeError::InvalidInput(
                            "a precrease needs its direction".to_string(),
                        )
                        .into());
                    }
                };
                // Its line, side and seed as a valley's in the same plane:
                // no angle, no `up`, no tuck landing.
                let plain = PlainOp {
                    along: AlongLine {
                        landing: FoldLanding::Outer,
                        ..precrease.along.clone()
                    },
                    angle: None,
                    on: precrease.on,
                    up: None,
                };
                (plain, letter, ActionKind::Precrease)
            }
            _ if op.is_compound() || matches!(op, Op::Unfold(_) | Op::Refold(_)) => {
                return Err(BridgeRefusal::PlacedParent { op: op.kind() }.into());
            }
            _ => {
                return Err(BridgeError::InvalidInput(format!(
                    "a {} step moves no paper: there is nothing to analyse",
                    op.kind()
                ))
                .into());
            }
        };
        let landing = plain.along.landing.clone();
        // The fold lands outer: a tuck's target is read apart ([`Asked::tucked`]).
        let located = PlainOp {
            along: AlongLine {
                landing: FoldLanding::Outer,
                ..plain.along.clone()
            },
            ..plain
        };
        let fold = placed_fold(parent, &located, letter, root)?;
        let axiom = match &located.along.line {
            LineInput::Axiom { axiom, inputs } => Some(axiom_of(*axiom, inputs)?),
            _ => None,
        };
        Ok(Asked {
            fold,
            kind,
            extent: precrease_extent(op)?,
            axiom,
            landing,
        })
    }

    /// The target a valley or mountain tucked by hand lands against
    /// (`landing: against`), read as its apply reads it
    /// (`placements::tucked_target`); none for one landing outer, or a
    /// precrease. Analyse and action answer such a step as the tuck: the
    /// moving set it lands and its refusals before it lands, as flat
    /// paper's bridge answers it (`State::analyse_tuck_fold`,
    /// `tuck_action`), not the plain fold's.
    pub(crate) fn tucked(&self) -> Result<Option<Point>, Rejection> {
        match &self.landing {
            FoldLanding::Outer => Ok(None),
            FoldLanding::Against { targets } => tucked_target(targets, self.fold.letter).map(Some),
        }
    }

    /// What an axiom fold carries must be among `moving` (the parent's
    /// faces that move, in id order), as on flat paper.
    pub(crate) fn check_movers(
        &self,
        parent: &SpatialState,
        moving: &[oristudio_fold::FaceId],
    ) -> Result<(), Rejection> {
        match &self.axiom {
            Some(axiom) => parent
                .check_plane_axiom_movers(
                    self.fold.on,
                    axiom,
                    &self.fold.line,
                    self.fold.side,
                    moving,
                )
                .map_err(plane_line_rejection),
            None => Ok(()),
        }
    }
}

/// [`Bridge::analyse`] on the 3D `parent`.
pub(crate) fn placed_analysis(
    parent: &SpatialState,
    op: &Op,
    choices: &Choices,
) -> Result<Analysed, Rejection> {
    if op.is_compound() {
        return super::compound::PlacedCompound::new(parent, op, choices)?.analysis();
    }
    let asked = Asked::of(parent, op, choices)?;
    let refused = |refused: oristudio_fold::SpatialRefused| Rejection::Refused(refused.into());
    let tucked = asked.tucked()?;
    let (analysis, plane, carried) = if asked.extent.is_whole() {
        let answer = match tucked {
            Some(at) => parent.plane_tuck_analysis(&asked.fold, at),
            None => parent.plane_analysis(&asked.fold),
        }
        .map_err(refused)?;
        (answer.analysis, answer.plane, answer.carried)
    } else {
        // What a precrease of part of its line would mark.
        let marked = parent
            .precrease(&asked.fold, &asked.extent)
            .map_err(refused)?;
        (
            marked.report.fold.analysis,
            marked.report.plane,
            marked.report.carried,
        )
    };
    asked.check_movers(parent, &analysis.moving)?;
    let frame = frame_of(parent, plane)?;
    Ok(Analysed {
        analysis,
        spatial: Some(PlaneAnalysed {
            plane,
            frame,
            carried,
        }),
    })
}

/// [`Bridge::action`] on the 3D `parent`, seen from the `seen` side of the
/// op's reference face.
pub(crate) fn placed_action(
    parent: &SpatialState,
    op: &Op,
    choices: &Choices,
    seen: PaperSide,
) -> Result<Acted, Rejection> {
    if op.is_compound() {
        return super::compound::PlacedCompound::new(parent, op, choices)?.action();
    }
    let asked = Asked::of(parent, op, choices)?;
    let refused = |refused: oristudio_fold::SpatialRefused| Rejection::Refused(refused.into());
    let drawn = match asked.tucked()? {
        Some(at) => parent.plane_tuck_action(&asked.fold, at, seen.into()),
        None => parent.plane_action(&asked.fold, asked.kind, seen.into(), &asked.extent),
    }
    .map_err(refused)?;
    asked.check_movers(parent, &drawn.action.moving)?;
    let view = parent
        .plane_seen(asked.fold.on, seen.into())
        .map_err(refused)?;
    Ok(Acted {
        action: drawn.action,
        spatial: Some(PlaneSeen {
            plane: drawn.plane,
            frame: drawn.frame,
            seen,
            flipped: view.flipped,
        }),
    })
}

/// [`Bridge::depth_choices`] on the 3D `parent`: the plane's stack at the
/// sheet point `at`.
pub(crate) fn placed_depth_choices(
    parent: &SpatialState,
    op: &Op,
    choices: &Choices,
    at: Point,
) -> Result<DepthChosen, Rejection> {
    if op.is_compound() {
        return super::compound::PlacedCompound::new(parent, op, choices)?.depth_choices(at);
    }
    finite_point("at", at)?;
    let asked = Asked::of(parent, op, choices)?;
    parent
        .plane_depth_choices(&asked.fold, at)
        .map(|choices| DepthChosen { choices })
        .map_err(|refused| Rejection::Refused(refused.into()))
}

/// The frame of the state's plane `plane`.
fn frame_of(
    parent: &SpatialState,
    plane: usize,
) -> Result<oristudio_fold::spatial::PlaneFrame, Rejection> {
    parent
        .planes()
        .get(plane)
        .map(|view| view.frame())
        .ok_or_else(|| {
            Rejection::Refused(
                oristudio_fold::SpatialRefused::from(oristudio_fold::SpatialRefusal::Internal {
                    message: format!("plane {plane} has no view"),
                })
                .into(),
            )
        })
}

impl Bridge {
    /// The picture of a fold the op would make on a 3D state, in the plane
    /// of its reference face, seen from that face's `seen` side (see the
    /// module docs); on a flat state, its picture as [`Bridge::action`] has
    /// it, `seen` being the caller's mistake there (a flat state is seen as
    /// its view says).
    pub fn plane_action(
        &self,
        state: u32,
        op: &Op,
        choices: &Choices,
        seen: PaperSide,
    ) -> Result<Outcome<Acted>, BridgeError> {
        match self.state(state)? {
            StateRef::Spatial(parent) => {
                Ok(settle(placed_action(parent, op, choices, seen))?.into())
            }
            StateRef::Flat(_) => Err(BridgeError::InvalidInput(
                "a flat state is seen as its view says: ask `action`".to_string(),
            )),
        }
    }

    /// The paper along `line` (in the plane's frame) on its `side`, in the
    /// plane of the face at the sheet point `on` of the 3D state `state`,
    /// seen from that face's `seen` side: the layer picker's section with
    /// where bends join its rows, a flat state's `cross_section` read in the
    /// plane. `side` is relative to the normal as given. A refusal is the
    /// section's (`not_in_plane` for paper off the plane, the line's own);
    /// a flat state, or an `on` inside no face, is the caller's mistake.
    pub fn plane_cross_section(
        &self,
        state: u32,
        on: Point,
        line: &Line,
        side: Side,
        seen: PaperSide,
    ) -> Result<Outcome<PlaneSectioned>, BridgeError> {
        finite_point("on", on)?;
        let StateRef::Spatial(parent) = self.state(state)? else {
            return Err(BridgeError::InvalidInput(
                "a flat state's section is `cross_section`'s: it has one plane".to_string(),
            ));
        };
        let (line, flipped) = model_line(line)?;
        let side = if flipped { side.opposite() } else { side };
        let plane = plane_of(parent, on)?;
        let view = match parent.plane_seen(on, seen.into()) {
            Ok(view) => view,
            Err(refused) => return Ok(Outcome::Refused(refused.into())),
        };
        let section: CrossSection = match parent.plane_cross_section(on, &line, side, seen.into()) {
            Ok(section) => section,
            Err(refused) => return Ok(Outcome::Refused(refused.into())),
        };
        let planes = parent.planes();
        let joins = section_joins_in(
            &parent.parts().faces,
            &parent.parts().creases,
            |v| planes[plane].vertex_image(v),
            view.transform(),
            &section,
        );
        Ok(Outcome::Ok(PlaneSectioned {
            section: Section { section, joins },
            spatial: PlaneSeen {
                plane,
                frame: planes[plane].frame(),
                seen,
                flipped: view.flipped,
            },
        }))
    }

    /// The folds an axiom yields in the plane of the face at the sheet point
    /// `on` of the 3D state `state`, each with its root number, its line in
    /// the plane's frame and the side it moves: the candidate chooser's on a
    /// raised plane. `line` is the document's axiom line. A refusal is the
    /// axiom's (`not_in_plane` for an input on another plane's paper, the
    /// line's own); a flat state, or an `on` inside no face, is the caller's
    /// mistake.
    pub fn plane_axiom_candidates(
        &self,
        state: u32,
        on: Point,
        line: &LineInput,
    ) -> Result<Outcome<PlaneCandidates>, BridgeError> {
        finite_point("on", on)?;
        let StateRef::Spatial(parent) = self.state(state)? else {
            return Err(BridgeError::InvalidInput(
                "a flat state's axioms are `axiom_candidates`': it has one plane".to_string(),
            ));
        };
        let LineInput::Axiom { axiom, inputs } = line else {
            return Err(BridgeError::InvalidInput(
                "candidates are an axiom line's: give `{ via: 'axiom', axiom, inputs }`"
                    .to_string(),
            ));
        };
        plane_of(parent, on)?;
        let axiom = axiom_of(*axiom, inputs)?;
        Ok(settle(
            parent
                .plane_axiom_candidates(on, &axiom)
                .map(|answer| PlaneCandidates {
                    candidates: answer.candidates,
                    plane: answer.plane,
                    frame: answer.frame,
                })
                .map_err(plane_line_rejection),
        )?
        .into())
    }
}

/// The plane of the face at the sheet point `on`: an `on` inside no face is
/// the caller's mistake.
fn plane_of(parent: &SpatialState, on: Point) -> Result<usize, BridgeError> {
    parent
        .face_at(on)
        .and_then(|id| parent.face_position(id))
        .and_then(|f| parent.plane_of().get(f).copied())
        .ok_or_else(|| BridgeError::InvalidInput(format!("on {on:?} names no plane")))
}

#[wasm_bindgen]
impl FoldEngine {
    /// A fold's picture on a 3D state, in the plane of its reference face,
    /// seen from that face's `seen` side (`'front' | 'back'`).
    pub fn plane_action(
        &self,
        state: u32,
        op: JsValue,
        choices: JsValue,
        seen: JsValue,
    ) -> Result<JsValue, JsValue> {
        let op = crate::parse_op(op)?;
        let choices = crate::parse_choices(choices)?;
        let seen: PaperSide = parse("seen", seen)?;
        to_js_value(
            &self
                .inner
                .plane_action(state, &op, &choices, seen)
                .map_err(bridge_error)?,
        )
    }

    /// One plane's cross-section of a 3D state: the plane of the face at
    /// the sheet point `on`, along `line` (`{ n, d }` in the plane's frame)
    /// on its `side`, seen from that face's `seen` side.
    pub fn plane_cross_section(
        &self,
        state: u32,
        on: JsValue,
        line: JsValue,
        side: JsValue,
        seen: JsValue,
    ) -> Result<JsValue, JsValue> {
        let on: Point = parse("on", on)?;
        let line: Line = parse("line", line)?;
        let side: Side = parse("side", side)?;
        let seen: PaperSide = parse("seen", seen)?;
        to_js_value(
            &self
                .inner
                .plane_cross_section(state, on, &line, side, seen)
                .map_err(bridge_error)?,
        )
    }

    /// An axiom's folds in one plane of a 3D state: the plane of the face at
    /// the sheet point `on`, for the document's axiom `line`.
    pub fn plane_axiom_candidates(
        &self,
        state: u32,
        on: JsValue,
        line: JsValue,
    ) -> Result<JsValue, JsValue> {
        let on: Point = parse("on", on)?;
        let line: LineInput = parse("line", line)?;
        to_js_value(
            &self
                .inner
                .plane_axiom_candidates(state, on, &line)
                .map_err(bridge_error)?,
        )
    }
}
