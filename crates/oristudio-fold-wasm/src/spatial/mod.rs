//! 3D folds and 3D states through the bridge
//! (`implementation-plans/fold-3d-folds.md`, "Bridge, wire, fingerprints",
//! "Document and compatibility", D3 to D6).
//!
//! A held state is flat (`oristudio_fold::State`) or 3D
//! (`oristudio_fold::SpatialState`): `Bridge::state` answers either as a
//! [`StateRef`], so every call says which it takes. This module is what a
//! valley or mountain op ([`PlainOp`]) does on each, and what the other ops
//! do on a 3D parent.
//!
//! # Routing
//!
//! - **A flat parent with no angle, or a turn of 180°,** takes today's path
//!   byte for byte. An op that names its reference face (`on`) reads its
//!   letter on that face's front; on flat paper that is a direction as the
//!   viewer sees it, which today's path then folds ([`view_direction`]).
//! - **A flat parent short of 180°** converts and folds in 3D: the op
//!   resolves on the flat state as today's fold would, its line, side and
//!   seed become a [`SpatialFold`] by the turn, and `FoldParent::Flat` folds
//!   it. An axiom's movers must still move ([`State::check_resolved_movers`]).
//! - **A fold along a crease with an `angle`** (the angle that crease ends
//!   at) resolves to a turn through the engine's
//!   `FoldParent::crease_fold_moving`, moving the side its `moving` names
//!   and the layers its seed names, as a fold along a line does (plan, "Swap
//!   and Layers along a crease"); a fold that stands stored before those
//!   could be chosen names the flap at `on` by both, and replays as it did.
//!   A full turn from a flat parent takes today's path with the plain fold
//!   the engine names (`SpatialFold::as_plain`), at the op's landing, outer
//!   or tucked, which is what the order chooser searches for that op. A tuck
//!   short of a full turn is no fold (`tuck_needs_full_turn`), as on a
//!   line.
//! - **A 3D parent** folds in 3D. The op must name its reference face; its
//!   line comes from anchors read in that face's plane (a free line through
//!   two sheet points, a crease, or an axiom on inputs there, its root
//!   stored in that plane's frame), never from the model frame. It lands
//!   outer, or tucked against one face of the plane its paper lands flat in,
//!   the order chooser's pick or one picked by hand ([`placements`]). A
//!   precrease creases that plane (`precrease`). The tools' analysis,
//!   picture and depth picks answer on that plane (`queries`). Turn over and
//!   Rotate turn its home camera; Import CP lands after it with its `up`;
//!   everything else needs flat paper (`placed_parent`, D6).
//!
//! Results are always normalised by the engine: a 3D result that lies flat
//! is a flat `State`, re-based by `up` when the paper that stayed still lay
//! off the table, and the re-base crosses with the step ([`RigidMotion`]).
//!
//! # Fixes
//!
//! A refused 3D fold carries the engine's own fixes. The fold is asked with
//! the op's `up`, so a stop that lies flat off the table lands and is
//! offered as `stop_at` only then. For a fold that stands the fixes name the
//! angle the op then stores ([`CreaseTarget`]): its other direction turns the
//! flap as far the other way, to 2ρ − target, and a stop ends part way from
//! ρ toward the target.
//!
//! # Reach
//!
//! How far a located fold can turn each way, before it is made, is
//! [`reach`]'s: the engine's `FoldParent::reach` on the wire, in the same
//! terms.

mod body;
pub(crate) mod placements;
mod precrease;
pub(crate) mod queries;
pub mod reach;

pub use body::SpatialBody;
pub(crate) use precrease::placed_precrease;

use std::collections::BTreeMap;

use oristudio_fold::reversal::StateRef;
use oristudio_fold::spatial::{Pose, sign_of, signed_units};
use oristudio_fold::{
    ActionKind, CreaseMotion, Direction, FoldAngle, FoldLanding, FoldParent, FoldRefusal, Letter,
    LineRefusal, Seed, Side, SpatialFold, SpatialFolded, SpatialRefusal, SpatialState, State, Turn,
};
use oristudio_geometry::Line;
use serde::Serialize;

use crate::resolve::{
    Rejection, Resolved, along_line, axiom_of, finite_point, model_line, placement_of,
    plain_landing, resolved_landing, seed_of,
};
use crate::wire::{
    BridgeError, BridgeRefusal, Choices, CreaseTarget, Fix, LineInput, Op, PlainKind, PlainOp,
    Point, Refusal,
};

/// A rigid motion of the model frame, `x ↦ r x + t`, its rotation row by
/// row: how a step re-based the frame (D5).
#[derive(Debug, Clone, Copy, PartialEq, Serialize)]
pub struct RigidMotion {
    pub r: [[f64; 3]; 3],
    pub t: [f64; 3],
}

impl From<Pose> for RigidMotion {
    fn from(pose: Pose) -> RigidMotion {
        RigidMotion {
            r: pose.r,
            t: pose.t,
        }
    }
}

/// The letter a valley or mountain op names.
pub(crate) fn letter_of(op: &Op) -> Option<Letter> {
    match op {
        Op::Valley(_) => Some(Letter::Valley),
        Op::Mountain(_) => Some(Letter::Mountain),
        _ => None,
    }
}

/// What a valley or mountain op's `angle` asks (D3).
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum Turned {
    /// A turn of the moving paper; with no angle, the full one.
    By(Turn),
    /// Along a crease: the signed angle (1e-7° units, valley positive) the
    /// crease ends at.
    To(i64),
}

/// The op's turn or target. An angle outside 0 to 180 degrees is the
/// caller's mistake: the document reads no other. A line fold's turn of 0
/// is no fold (`invalid_turn`), which a stored step may hold.
fn turned(op: &PlainOp, letter: Letter) -> Result<Turned, Rejection> {
    let Some(angle) = op.angle else {
        return Ok(Turned::By(Turn::FULL));
    };
    if !(angle.is_finite() && (0.0..=180.0).contains(&angle)) {
        return Err(BridgeError::InvalidInput(format!(
            "angle must be 0 to 180 degrees, got {angle}"
        ))
        .into());
    }
    let units = (angle * f64::from(FoldAngle::UNITS_PER_DEGREE)).round() as i64;
    match op.along.line {
        LineInput::Crease { .. } => Ok(Turned::To(sign_of(letter) * units)),
        _ => u32::try_from(units)
            .ok()
            .and_then(Turn::from_units)
            .map(Turned::By)
            .ok_or_else(|| Rejection::Refused(SpatialRefusal::InvalidTurn { units }.into())),
    }
}

/// A letter read on the front of the face at `on` as the direction the
/// viewer sees on the flat `state` (D4); with no `on`, the letter as seen,
/// as every op before reference faces was.
pub(crate) fn view_direction(
    state: &State,
    letter: Letter,
    on: Option<Point>,
) -> Result<Direction, Rejection> {
    let seen = |letter| match letter {
        Letter::Valley => Direction::Valley,
        Letter::Mountain => Direction::Mountain,
    };
    let Some(on) = on else {
        return Ok(seen(letter));
    };
    finite_point("on", on)?;
    let not_in_face = || Rejection::Refused(FoldRefusal::WitnessNotInFace { point: on }.into());
    let face = state.face_at(on).ok_or_else(not_in_face)?;
    let front_up = state.front_up(face).ok_or_else(not_in_face)?;
    // Valley on a face's front turns toward the side that front looks to.
    let toward_up = (letter == Letter::Valley) == front_up;
    Ok(state.view().model_direction(seen(if toward_up {
        Letter::Valley
    } else {
        Letter::Mountain
    })))
}

/// A valley or mountain op on a flat parent: what it means there, and the
/// 3D fold it makes when it stops short of flat.
pub(crate) struct FlatPlan {
    /// The op as a fold of flat paper: today's resolution, its direction
    /// read on its reference face when it names one; for a fold that
    /// stands, the plain fold the engine names, at the op's landing (a tuck
    /// only at a full turn). What a query on the parent
    /// (the moving set, the picture of the line) answers for at any angle:
    /// on flat paper the turn does not change what moves.
    pub resolved: Resolved,
    /// The 3D fold, short of a full turn, and the anchored resolution whose
    /// axiom movers it must move; none at a full turn, which folds as
    /// `resolved` folds.
    pub turned: Option<(SpatialFold, Option<oristudio_fold::Resolved>)>,
}

/// [`FlatPlan`] of a valley (`letter` valley) or mountain op on `parent`.
pub(crate) fn flat_plan(
    parent: &State,
    op: &PlainOp,
    letter: Letter,
    choices: &Choices,
) -> Result<FlatPlan, Rejection> {
    if op.up.is_some() && op.on.is_none() {
        return Err(BridgeError::InvalidInput(
            "`up` names a side of the face at `on`: give `on`".to_string(),
        )
        .into());
    }
    match turned(op, letter)? {
        Turned::By(turn) if turn.is_full() => Ok(FlatPlan {
            resolved: resolved_landing(
                parent,
                &op.along,
                view_direction(parent, letter, op.on)?,
                choices,
            )?,
            turned: None,
        }),
        Turned::By(turn) => {
            // A tuck lands flat: at a partial turn it is no fold.
            if let FoldLanding::Against { .. } = op.along.landing {
                return Err(Rejection::Refused(
                    SpatialRefusal::TuckNeedsFullTurn { turn: turn.units() }.into(),
                ));
            }
            let (resolved, spatial, anchored) = line_fold(parent, op, letter, choices, turn)?;
            Ok(FlatPlan {
                resolved,
                turned: Some((spatial, anchored)),
            })
        }
        Turned::To(target) => {
            let stands = stands(FoldParent::Flat(parent), op, target)?;
            // A tuck lands flat, as on a line: short of a full turn it is no
            // fold.
            if let FoldLanding::Against { .. } = op.along.landing
                && !stands.turn.is_full()
            {
                return Err(Rejection::Refused(
                    SpatialRefusal::TuckNeedsFullTurn {
                        turn: stands.turn.units(),
                    }
                    .into(),
                ));
            }
            // Its meaning on flat paper: the plain fold of the same fold
            // folded flat, which the engine names, at the op's landing. At
            // a full turn it lands there, outer or tucked as the order
            // chooser found it on this same plain fold.
            let full = SpatialFold {
                turn: Turn::FULL,
                ..stands.clone()
            };
            let plain = full.as_plain(parent).ok_or_else(|| {
                Rejection::Refused(FoldRefusal::WitnessNotInFace { point: stands.on }.into())
            })?;
            let resolved = plain_landing(plain, &op.along.landing, choices)?;
            let turned = (!stands.turn.is_full()).then_some((stands, None));
            Ok(FlatPlan { resolved, turned })
        }
    }
}

/// A valley or mountain op along a line on the flat `parent` as the 3D fold
/// it makes by `turn`: today's resolution of its line, side and seed (an
/// axiom's anchored resolution, whose movers the fold must move), and that
/// fold read in the plane of its reference face, or on the root face from
/// the direction as seen. Its landing is not read.
pub(crate) fn line_fold(
    parent: &State,
    op: &PlainOp,
    letter: Letter,
    choices: &Choices,
    turn: Turn,
) -> Result<(Resolved, SpatialFold, Option<oristudio_fold::Resolved>), Rejection> {
    let direction = view_direction(parent, letter, op.on)?;
    let resolved = along_line(
        parent,
        &op.along,
        direction,
        ActionKind::Fold,
        choices.root.as_ref(),
    )?;
    let (plain, anchored) = match &resolved {
        Resolved::Anchored { fold, .. } => {
            let anchored = parent.resolve_anchored(fold)?;
            (anchored.fold.clone(), Some(anchored))
        }
        Resolved::Plain { fold, .. } => (fold.clone(), None),
        _ => {
            return Err(BridgeError::InvalidInput(
                "a valley or mountain folds along a line".to_string(),
            )
            .into());
        }
    };
    let spatial = match op.on {
        // The letter as the op names it, on its own reference face.
        Some(on) => SpatialFold {
            on,
            line: plain.line,
            side: plain.side,
            letter,
            seed: plain.seed.clone(),
            placement: plain.placement.clone(),
            closure: plain.closure,
            turn,
            up: op.up.map(Into::into),
        },
        // Read on the root face, from the direction as seen.
        None => SpatialFold::from_plain(parent, &plain, turn).ok_or_else(|| {
            Rejection::Refused(
                SpatialRefusal::Internal {
                    message: "the root face has no inside point".to_string(),
                }
                .into(),
            )
        })?,
    };
    Ok((resolved, spatial, anchored))
}

/// Whether a valley or mountain op stops short of flat on the flat `parent`
/// ([`FlatPlan::turned`]). Such a fold does not land, so it has no tuck
/// landing, no layer-order chooser and no placement search (plan, "Setting
/// the angle"). Not for an op with no angle, any other op, or one that does
/// not resolve, whose refusal the caller's own resolution gives.
pub(crate) fn stops_short_of_flat(parent: &State, op: &Op, choices: &Choices) -> bool {
    let (plain, letter) = match op {
        Op::Valley(plain) => (plain, Letter::Valley),
        Op::Mountain(plain) => (plain, Letter::Mountain),
        _ => return false,
    };
    plain.angle.is_some()
        && flat_plan(parent, plain, letter, choices).is_ok_and(|plan| plan.turned.is_some())
}

/// A fold along a crease, set to `target` (1e-7° units, signed), on
/// `parent`: the engine's resolution of it to a turn of the side and the
/// layers the op names ([`crease_motion`]), with the op's `up`.
fn stands(parent: FoldParent<'_>, op: &PlainOp, target: i64) -> Result<SpatialFold, Rejection> {
    let LineInput::Crease { at } = op.along.line else {
        return Err(
            BridgeError::InvalidInput("a fold that stands is along a crease".into()).into(),
        );
    };
    let on = op.on.ok_or_else(|| {
        BridgeError::InvalidInput(
            "a fold along a crease with an angle is read in the plane of the face at `on`: give `on`"
                .to_string(),
        )
    })?;
    finite_point("on", on)?;
    finite_point("crease point", at)?;
    let fold = parent
        .crease_fold_moving(on, at, target, &crease_motion(op)?)
        .map_err(|refused| Rejection::Refused(refused.into()))?;
    Ok(match op.up {
        Some(up) => fold.with_up(up.into()),
        None => fold,
    })
}

/// What a fold along a crease with an angle moves: the side its `moving`
/// names and the layers its seed names, as a fold along a line's
/// (`CreaseMotion`). A model line's `side` names no side of a crease.
pub(crate) fn crease_motion(op: &PlainOp) -> Result<CreaseMotion, Rejection> {
    let motion = &op.along.motion;
    if motion.side.is_some() {
        return Err(BridgeError::InvalidInput(
            "`side` names a side of a model line; name the moving side of a crease with `moving`"
                .to_string(),
        )
        .into());
    }
    if let Some(moving) = motion.moving {
        finite_point("moving", moving)?;
    }
    Ok(CreaseMotion {
        moving: motion.moving,
        seed: seed_of(&motion.seed)?,
    })
}

/// The 3D fold of `spatial` on `parent`, with the fixes the engine offers,
/// those of a fold that stands naming the angle the op then stores.
pub(crate) fn fold(
    parent: FoldParent<'_>,
    state: StateRef<'_>,
    op: &PlainOp,
    letter: Letter,
    spatial: &SpatialFold,
) -> Result<SpatialFolded, Refusal> {
    parent
        .fold(spatial)
        .map_err(|refused| refusal_of(state, op, letter, refused))
}

/// A 3D fold's refusal on the wire, the fixes of a fold that stands naming
/// the angle the op then stores.
fn refusal_of(
    state: StateRef<'_>,
    op: &PlainOp,
    letter: Letter,
    refused: oristudio_fold::SpatialRefused,
) -> Refusal {
    let mut refusal = Refusal::from(refused);
    if let (Some(angle), LineInput::Crease { at }) = (op.angle, &op.along.line) {
        let units = (angle * f64::from(FoldAngle::UNITS_PER_DEGREE)).round() as i64;
        if let Some(from) = standing_angle(state, *at) {
            name_targets(&mut refusal, from, sign_of(letter) * units);
        }
    }
    refusal
}

/// The signed angle (1e-7° units) of the crease through the sheet point
/// `at`, where it stands now.
fn standing_angle(state: StateRef<'_>, at: Point) -> Option<i64> {
    let crease = state.crease_at(at)?;
    let none = BTreeMap::new();
    let open = match state {
        StateRef::Flat(_) => &none,
        StateRef::Spatial(spatial) => &spatial.parts().open,
    };
    signed_units(crease, open)
}

/// A fold that stands from `from` to `target`: what each fix's op stores.
fn name_targets(refusal: &mut Refusal, from: i64, target: i64) {
    let delta = target - from;
    for fix in &mut refusal.fixes {
        match fix {
            Fix::OppositeDirection { to } => *to = Some(crease_target(2 * from - target, from)),
            Fix::StopAt { turn, to } => {
                *to = Some(crease_target(
                    from + delta.signum() * i64::from(*turn),
                    from,
                ))
            }
            _ => {}
        }
    }
}

/// The kind and angle an op stores to end a crease at `units` (signed); at
/// 0, the letter it stood with.
fn crease_target(units: i64, from: i64) -> CreaseTarget {
    let sign = if units != 0 { units } else { from };
    CreaseTarget {
        kind: if sign < 0 {
            PlainKind::Mountain
        } else {
            PlainKind::Valley
        },
        angle: units.unsigned_abs() as f64 / f64::from(FoldAngle::UNITS_PER_DEGREE),
    }
}

/// A valley or mountain op on the 3D `parent` (see the module docs): the 3D
/// fold it names, in the plane of its reference face, landing outer; its
/// `landing` is [`placements::land_placed`]'s to read. An axiom line's
/// stored root, in that plane's frame, is `root`, which the choices hold.
/// Its choices were checked before.
pub(crate) fn placed_fold(
    parent: &SpatialState,
    op: &PlainOp,
    letter: Letter,
    root: Option<&Line>,
) -> Result<SpatialFold, Rejection> {
    let kind = if letter == Letter::Valley {
        "valley"
    } else {
        "mountain"
    };
    // Spelled for flat paper: its letter is as seen, which 3D paper has not.
    let on = op
        .on
        .ok_or(BridgeRefusal::PlacedParent { op: kind })
        .map_err(Rejection::from)?;
    finite_point("on", on)?;
    // The landing is the order chooser's (`placements`): the fold here
    // lands outer.
    let turn = match turned(op, letter)? {
        Turned::To(target) => return stands(FoldParent::Spatial(parent), op, target),
        Turned::By(turn) => turn,
    };
    let plane = FoldParent::Spatial(parent);
    let image = |p: Point| -> Result<Point, Rejection> {
        finite_point("sheet point", p)?;
        plane
            .plane_image(on, p)
            .map_err(|refused| Rejection::Refused(refused.into()))
    };
    // The side an axiom's root moves, when it implies one.
    let mut implied = None;
    let line = match &op.along.line {
        LineInput::Free { through: [a, b] } => {
            let (ia, ib) = (image(*a)?, image(*b)?);
            let distance = (ib[0] - ia[0]).hypot(ib[1] - ia[1]);
            Line::from_points(ia, ib)
                .filter(|_| distance >= oristudio_fold::numerics::MIN_FEATURE)
                .ok_or(LineRefusal::FreeLineTooShort {
                    a: *a,
                    b: *b,
                    distance,
                })?
        }
        LineInput::Crease { at } => {
            finite_point("crease point", *at)?;
            let state = StateRef::Spatial(parent);
            let crease = state
                .crease_at(*at)
                .ok_or(BridgeRefusal::CreaseNotFound { point: *at })?;
            let [a, b] = crease
                .vertices
                .map(|v| state.vertices().get(v.0 as usize).copied());
            let (Some(a), Some(b)) = (a, b) else {
                return Err(BridgeRefusal::CreaseNotFound { point: *at }.into());
            };
            Line::from_points(image(a)?, image(b)?)
                .ok_or(BridgeRefusal::CreaseNotFound { point: *at })?
        }
        // An axiom's inputs read in Π, its root stored in Π's frame and
        // replayed onto the nearest candidate among the plane's own (the
        // fold table's first row: Π from the reference face).
        LineInput::Axiom { axiom, inputs } => {
            let axiom = axiom_of(*axiom, inputs)?;
            let (root, _) = model_line(root.ok_or(BridgeRefusal::RootMissing)?)?;
            let replay = parent
                .plane_axiom_root(on, &axiom, &root)
                .map_err(queries::plane_line_rejection)?;
            implied = replay.candidate.side;
            replay.candidate.line
        }
        LineInput::Model { .. } => {
            return Err(BridgeError::InvalidInput(
                "a 3D state's lines come from anchors: a model line has no plane".to_string(),
            )
            .into());
        }
    };
    let motion = &op.along.motion;
    if motion.side.is_some() {
        return Err(BridgeError::InvalidInput(
            "`side` names a side of a model line; name the moving side of this line with `moving`"
                .to_string(),
        )
        .into());
    }
    let seed = seed_of(&motion.seed)?;
    // A side the step names beats the one its axiom implies, which beats
    // the seed's own point, as on flat paper (`oristudio_fold::anchored`).
    let side = match implied {
        Some(side) if motion.moving.is_none() => side,
        _ => {
            let named = motion.moving.or(match &seed {
                Seed::All => None,
                Seed::Depth { at, .. } => Some(*at),
                Seed::Flaps { at } => at.first().copied(),
            });
            let point = named.ok_or(LineRefusal::NoSide)?;
            Side::of_point(&line, image(point)?).ok_or(LineRefusal::SideOnLine { point })?
        }
    };
    let mut fold = SpatialFold::new(on, line, side, letter, turn)
        .with_seed(seed)
        .with_placement(placement_of(motion)?)
        .with_closure(motion.closure);
    if let Some(up) = op.up {
        fold = fold.with_up(up.into());
    }
    Ok(fold)
}

/// The refusal of an op that needs flat paper on a 3D parent (D6).
pub(crate) fn placed_parent(op: &Op) -> Refusal {
    BridgeRefusal::PlacedParent { op: op.kind() }.into()
}

#[cfg(test)]
mod tests {
    use super::*;

    fn fixes(from: i64, target: i64) -> Vec<Fix> {
        let mut refusal = Refusal::from(BridgeRefusal::RootMissing);
        refusal.fixes = vec![
            Fix::OppositeDirection { to: None },
            Fix::StopAt {
                turn: 300_000_000,
                to: None,
            },
            Fix::IncludeFlaps { flaps: vec![1] },
        ];
        name_targets(&mut refusal, from, target);
        refusal.fixes
    }

    fn to(kind: PlainKind, angle: f64) -> Option<CreaseTarget> {
        Some(CreaseTarget { kind, angle })
    }

    /// A fold that stands at ρ, set to a target: its other direction turns
    /// the flap as far the other way, to 2ρ − target, and a stop ends part
    /// way from ρ toward the target. Every other fix is the engine's as it is.
    #[test]
    fn a_fold_that_stands_names_the_angle_each_fix_stores() {
        // Standing at 90°, a valley, folded on to flat.
        assert_eq!(
            fixes(900_000_000, 1_800_000_000),
            vec![
                Fix::OppositeDirection {
                    to: to(PlainKind::Valley, 0.0)
                },
                Fix::StopAt {
                    turn: 300_000_000,
                    to: to(PlainKind::Valley, 120.0)
                },
                Fix::IncludeFlaps { flaps: vec![1] },
            ]
        );
        // Standing at 90°, opened to 45°: the other way is 135°, a stop 30°
        // short of where it stands.
        assert_eq!(
            fixes(900_000_000, 450_000_000)[..2],
            [
                Fix::OppositeDirection {
                    to: to(PlainKind::Valley, 135.0)
                },
                Fix::StopAt {
                    turn: 300_000_000,
                    to: to(PlainKind::Valley, 60.0)
                },
            ]
        );
        // A mountain at 45° swung through flat to a valley at 30°: a stop
        // part way is a mountain at 15°.
        assert_eq!(
            fixes(-450_000_000, 300_000_000)[1],
            Fix::StopAt {
                turn: 300_000_000,
                to: to(PlainKind::Mountain, 15.0)
            }
        );
    }

    /// A line fold's angle is its turn; a crease's is its target, signed by
    /// the kind.
    #[test]
    fn an_angle_is_a_turn_along_a_line_and_a_target_along_a_crease() {
        let plain = |line: serde_json::Value, angle: Option<f64>| -> PlainOp {
            let mut op = serde_json::json!({ "line": line, "seed": { "scope": "all" } });
            if let Some(angle) = angle {
                op["angle"] = serde_json::json!(angle);
            }
            serde_json::from_value(op).unwrap_or_else(|e| panic!("{e}"))
        };
        let free = serde_json::json!({ "via": "free", "through": [[0.5, 0.0], [0.5, 1.0]] });
        let crease = serde_json::json!({ "via": "crease", "at": [0.5, 0.5] });
        let turned = |op: &PlainOp, letter| turned(op, letter).ok();
        assert_eq!(
            turned(&plain(free.clone(), None), Letter::Valley),
            Some(Turned::By(Turn::FULL))
        );
        assert_eq!(
            turned(&plain(free.clone(), Some(90.0)), Letter::Valley),
            Turn::from_degrees(90.0).map(Turned::By)
        );
        assert_eq!(
            turned(&plain(crease.clone(), Some(45.0)), Letter::Mountain),
            Some(Turned::To(-450_000_000))
        );
        assert_eq!(
            turned(&plain(crease, Some(0.0)), Letter::Valley),
            Some(Turned::To(0))
        );
        assert!(matches!(
            turned_rejection(&plain(free.clone(), Some(0.0))),
            Some(Rejection::Refused(_))
        ));
        assert!(matches!(
            turned_rejection(&plain(free, Some(180.5))),
            Some(Rejection::Input(_))
        ));
    }

    fn turned_rejection(op: &PlainOp) -> Option<Rejection> {
        turned(op, Letter::Valley).err()
    }
}
