//! The folds a step can be recognised as: the engine's own, each with the
//! choices it was landed with, so that landing one again as an ordinary step
//! gives the same state.

use serde::Serialize;

use super::aim::{Aim, TurnedOver};
use super::change::FlatPaper;
use super::moving::{Moving, STILL};
use crate::complete::CompletionLimits;
use crate::compound::CompoundRefused;
use crate::compound::Pending;
use crate::compound::crimp::{CrimpFold, CrimpOutcome};
use crate::compound::petal::PetalFold;
use crate::compound::rabbit::RabbitEar;
use crate::compound::reverse::{
    Opening, ReverseAnalysis, ReverseChoices, ReverseFold, ReverseKind, ReverseOutcome,
    StoredOpening,
};
use crate::compound::sink::{
    SinkChoices, SinkFold, SinkKind, SinkOutcome, SinkPoint, StoredPocket, Unsink,
};
use crate::compound::squash::Squash;
use crate::compound::swivel::Swivel;
use crate::compound::swivel_pair::SwivelPair;
use crate::compound::swivel_valley_mountain::SwivelValleyMountain;
use crate::compound::tuck::{TuckChoices, TuckFold, TuckOutcome};
use crate::compound::vertex::{VertexChoices, VertexOutcome, stack_toward};
use crate::crease_marks::Extent;
use crate::fold::PlainFold;
use crate::pattern::{EdgeId, FaceId};
use crate::refusal::{FoldRefusal, Side};
use crate::sheet_faces::SheetFaces;
use crate::state::State;
use crate::view::Direction;
use crate::witness::Broken;

/// See the module docs. Every line and direction is as the state the fold is
/// made on has them.
#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(tag = "fold", rename_all = "snake_case")]
pub enum Fold {
    /// A valley or mountain fold; `opens` when it only undoes creases that
    /// were folded: an unfold.
    Plain {
        op: PlainFold,
        opens: bool,
    },
    /// Folded and unfolded again, which leaves creases: in every layer the
    /// line crosses within the extent, or only in the ones chosen, which are
    /// what the seed names then.
    Precrease {
        op: PlainFold,
        extent: Extent,
        chosen: bool,
    },
    /// An inside or outside reverse fold.
    Reverse {
        op: ReverseFold,
        choices: ReverseChoices,
    },
    /// An inside or outside crimp.
    Crimp {
        op: CrimpFold,
        choices: ReverseChoices,
    },
    /// A flap folded in between layers.
    Tuck {
        op: TuckFold,
        choices: TuckChoices,
    },
    /// An open or closed sink.
    Sink {
        op: SinkFold,
        choices: SinkChoices,
    },
    Unsink {
        op: Unsink,
        choices: SinkChoices,
    },
    Squash {
        op: Squash,
        choices: VertexChoices,
    },
    Petal {
        op: PetalFold,
        choices: VertexChoices,
    },
    RabbitEar {
        op: RabbitEar,
        choices: VertexChoices,
    },
    /// A swivel named by its creases about a point.
    SwivelRays {
        op: Swivel,
        choices: VertexChoices,
    },
    /// A swivel named by the valley and the mountain it makes.
    Swivel {
        op: SwivelValleyMountain,
        choices: VertexChoices,
    },
    /// Two such swivels made together, which share a crease.
    SwivelPair {
        op: SwivelPair,
        choices: VertexChoices,
    },
}

/// A fold found, and what it leaves.
#[derive(Debug, Clone)]
pub struct Found {
    pub fold: Fold,
    pub state: State,
}

impl Found {
    /// Whether this fold, landed again as `state`, left the same paper.
    /// Rounding can number new faces another way, and put a crease a little
    /// off the line it was found on.
    pub fn leaves(&self, state: &State) -> bool {
        const NEAR: f64 = 1e-3;
        let (found, again) = (&self.state, state);
        let count = |state: &State| {
            let (faces, creases) = (state.faces().len(), state.creases().len());
            (faces, creases, state.crease_marks().len())
        };
        if count(found) != count(again) {
            return false;
        }
        let there = SheetFaces::of(again.faces(), again.vertices());
        let same: Option<Vec<usize>> = SheetFaces::of(found.faces(), found.vertices())
            .middles()
            .map(|middle| there.at(middle?))
            .collect();
        let Some(same) = same else {
            return false;
        };
        let place = |state: &State, face: usize| state.geometry().isometries[face].0;
        let placed_alike = same.iter().enumerate().all(|(face, &other)| {
            let places = place(found, face).into_iter().zip(place(again, other));
            places.into_iter().all(|(a, b)| (a - b).abs() < NEAR)
        });
        let other = |face: FaceId| Some(again.faces()[same[found.face_position(face)?]].id);
        placed_alike
            && found.order().pairs().all(|(pair, above)| {
                let faces = other(pair.lo()).zip(other(pair.hi()));
                faces.is_some_and(|(f, g)| again.above(f, g) == above)
            })
    }
}

impl Fold {
    /// Its name, as the engine's operations are called.
    pub fn name(&self) -> &'static str {
        match self {
            Fold::Plain { opens: true, .. } => "unfold",
            Fold::Plain { op, .. } => match op.direction {
                Direction::Valley => "valley",
                Direction::Mountain => "mountain",
            },
            Fold::Precrease { .. } => "precrease",
            Fold::Reverse { op, .. } => match op.kind {
                ReverseKind::Inside => "inside-reverse",
                ReverseKind::Outside => "outside-reverse",
            },
            Fold::Crimp { .. } => "crimp",
            Fold::Tuck { .. } => "tuck",
            Fold::Sink { op, .. } => match op.kind {
                SinkKind::Open => "open-sink",
                SinkKind::Closed => "closed-sink",
            },
            Fold::Unsink { .. } => "unsink",
            Fold::Squash { .. } => "squash",
            Fold::Petal { .. } => "petal",
            Fold::RabbitEar { .. } => "rabbit-ear",
            Fold::SwivelRays { .. } | Fold::Swivel { .. } | Fold::SwivelPair { .. } => "swivel",
        }
    }

    /// Whether it can be told without folding that it would be refused, or
    /// take along paper that `moving` has in its place already: a plain fold
    /// takes every layer in its way, and a tuck those short of what it goes
    /// against.
    pub(super) fn is_ruled_out(&self, moving: &Moving<'_>) -> bool {
        let state = moving.state;
        let (line, side, could_move) = match self {
            Fold::Plain { op, .. } => {
                let fold = state.analyse_fold(op).map(|fold| vec![fold.moving]);
                (op.line, op.side, fold)
            }
            Fold::Tuck { op, .. } => (op.line, op.side, state.tuck_could_move(op)),
            _ => return false,
        };
        let still: Vec<FaceId> = moving
            .making(STILL)
            .into_iter()
            .filter(|&k| Side::of_point(&line, moving.middle(k)) == Some(side))
            .map(|k| moving.face(k))
            .collect();
        let takes = |faces: &Vec<FaceId>| still.iter().any(|face| faces.contains(face));
        could_move.map_or(true, |readings| readings.iter().all(takes))
    }

    /// The fold made on `state`. What it leaves to choose is chosen as `aim`
    /// has the paper: which way a flap opens by the creases that turn round,
    /// and how the layers lie by its letters and by what is seen on what. One
    /// that is refused is not told what would have fitted instead, which can
    /// take longer to work out than the fold.
    pub(super) fn land(
        mut self,
        state: &State,
        aim: &Aim<'_>,
        limits: &CompletionLimits,
    ) -> Result<Found, FoldRefusal> {
        let landed = match &mut self {
            Fold::Plain { op, .. } => {
                let folded = state.fold_plain(op).map_err(|refused| refused.refusal)?;
                folded.state
            }
            Fold::Precrease { op, extent, chosen } => {
                let creased = if *chosen {
                    state.precrease_chosen(op, extent)
                } else {
                    state.precrease_extent(op, extent)
                };
                creased.map_err(|refused| refused.refusal)?.state
            }
            Fold::Reverse { op, choices } => {
                let mut outcome = state.search_reverse_within(op, choices, limits);
                if let Ok(ReverseOutcome::ChooseOpening(asked)) = &outcome {
                    choices.openings = openings(state, aim, op.kind, asked);
                    outcome = state.search_reverse_within(op, choices, limits);
                }
                let landed = match outcome.map_err(refusal)? {
                    ReverseOutcome::Landed(landed) => *landed,
                    ReverseOutcome::ChooseOrder(asked) => {
                        asked.pick(&nearest(aim, &asked.pending))?
                    }
                    ReverseOutcome::ChooseOpening(_) => return Err(undecided()),
                };
                *choices = landed.report.stored;
                landed.state
            }
            Fold::Crimp { op, choices } => {
                let mut outcome = state.search_crimp_within(op, choices, limits);
                if let Ok(CrimpOutcome::ChooseOpening(asked)) = &outcome {
                    choices.openings = openings(state, aim, op.kind, &asked.tip);
                    outcome = state.search_crimp_within(op, choices, limits);
                }
                let landed = match outcome.map_err(refusal)? {
                    CrimpOutcome::Landed(landed) => *landed,
                    CrimpOutcome::ChooseOrder(asked) => {
                        asked.pick(&nearest(aim, &asked.pending))?
                    }
                    CrimpOutcome::ChooseOpening(_) => return Err(undecided()),
                };
                *choices = landed.report.stored;
                landed.state
            }
            Fold::Tuck { op, choices } => {
                let landed = match state.search_tuck_within(op, limits).map_err(refusal)? {
                    TuckOutcome::Landed(landed) => *landed,
                    TuckOutcome::ChooseOrder(asked) => asked.pick(&nearest(aim, &asked.pending))?,
                };
                *choices = landed.report.stored;
                landed.state
            }
            Fold::Sink { op, choices } => {
                let mut outcome = state.sink_within(op, choices, limits);
                if let Ok(SinkOutcome::ChoosePocket(asked)) = &outcome {
                    choices.pocket = pocket(state, aim, asked);
                    outcome = state.sink_within(op, choices, limits);
                }
                sunk(outcome, aim, choices)?
            }
            Fold::Unsink { op, choices } => {
                sunk(state.unsink_within(op, choices, limits), aim, choices)?
            }
            Fold::Squash { op, choices } => {
                op.opening = opened(state, aim, op);
                turned(state.squash_within(op, choices, limits), aim, choices)?
            }
            Fold::Petal { op, choices } => {
                turned(state.petal_fold_within(op, choices, limits), aim, choices)?
            }
            Fold::RabbitEar { op, choices } => {
                turned(state.rabbit_ear_within(op, choices, limits), aim, choices)?
            }
            Fold::SwivelRays { op, choices } => {
                turned(state.swivel_within(op, choices, limits), aim, choices)?
            }
            Fold::Swivel { op, choices } => turned(
                state.swivel_valley_mountain_within(op, choices, limits),
                aim,
                choices,
            )?,
            Fold::SwivelPair { op, choices } => {
                turned(state.swivel_pair_within(op, choices, limits), aim, choices)?
            }
        };
        Ok(Found {
            fold: self,
            state: landed,
        })
    }
}

/// Where a sink or an unsink landed; `choices` becomes what it stores.
fn sunk(
    outcome: Result<SinkOutcome, CompoundRefused>,
    aim: &Aim<'_>,
    choices: &mut SinkChoices,
) -> Result<State, FoldRefusal> {
    let landed = match outcome.map_err(refusal)? {
        SinkOutcome::Landed(landed) => *landed,
        SinkOutcome::ChooseOrder(asked) => asked.pick(&nearest(aim, &asked.pending))?,
        SinkOutcome::ChoosePocket(_) => return Err(undecided()),
    };
    *choices = landed.report.stored;
    Ok(landed.state)
}

/// Where a fold about a point landed; `choices` becomes what it stores.
fn turned(
    outcome: Result<VertexOutcome, CompoundRefused>,
    aim: &Aim<'_>,
    choices: &mut VertexChoices,
) -> Result<State, FoldRefusal> {
    let landed = match outcome.map_err(refusal)? {
        VertexOutcome::Landed(landed) => *landed,
        VertexOutcome::ChooseOrder(asked) => asked.pick(&nearest(aim, &asked.pending))?,
    };
    *choices = landed.report.stored;
    Ok(landed.state)
}

/// Of the orders a fold left to choose from, the one that has the paper most
/// as `aim` does.
fn nearest(aim: &Aim<'_>, pending: &Pending) -> Vec<usize> {
    let wanted = aim.wanted(pending.prepared.unordered());
    pending.completions.nearest(&wanted)
}

/// Which way each flap opens that could open more than one: the way that has
/// its creases turn round, and its layers fold to the side they do, on the way
/// to `aim`.
fn openings(
    state: &State,
    aim: &Aim<'_>,
    kind: ReverseKind,
    asked: &ReverseAnalysis,
) -> Vec<StoredOpening> {
    let turned = aim.turned_over(state);
    // Folded inside, the lower layers land over what they hang on and the
    // upper ones under it; folded outside, the other way about.
    let lower_over = kind == ReverseKind::Inside;
    let agreeing = |opening: &Opening| {
        let lands = |block: &[FaceId], over: bool| -> i64 {
            let lands = block.iter().filter_map(|face| turned.lands_over.get(face));
            lands.map(|&found| for_or_against(found == over)).sum()
        };
        round(&opening.across, &turned)
            + lands(&opening.lower, lower_over)
            + lands(&opening.upper, !lower_over)
    };
    let several = asked.flaps.iter().filter(|flap| flap.openings.len() > 1);
    several
        .filter_map(|flap| {
            flap.openings
                .iter()
                .max_by_key(|&opening| agreeing(opening))
        })
        .map(|opening| opening.stored.clone())
        .collect()
}

/// How many layers of a thick flap lie above where a squash opens it, which
/// move one way on the way to `aim` and those below another. None for half of
/// them, where a squash opens a flap unless it is told otherwise.
fn opened(state: &State, aim: &Aim<'_>, op: &Squash) -> Option<usize> {
    let change = aim.change_from(&FlatPaper::of_state(state))?;
    let at = state.isometry(state.face_at(op.flap)?)?.apply(op.flap);
    let direction = state.view().model_direction(op.direction);
    let stack = stack_toward(state, at, direction)?;
    let motion = |&face: &usize| {
        let on_sheet = state.geometry().isometries[face].inverse().apply(at);
        change.at(on_sheet).map(|panel| panel.motion)
    };
    let first = motion(stack.first()?)?;
    let alike = |face: &&usize| motion(face) == Some(first);
    let above = stack.iter().take_while(alike).count();
    let flap = state.analyse_squash(op);
    let is_half = flap.is_ok_and(|flap| flap.layers == 2 * above);
    (!is_half).then_some(above)
}

/// The pocket a point sinks into: the one whose creases turn round on the way
/// to `aim`.
fn pocket(state: &State, aim: &Aim<'_>, asked: &SinkPoint) -> Option<StoredPocket> {
    let turned = aim.turned_over(state);
    let pockets = asked.pockets.iter();
    let best = pockets.max_by_key(|pocket| round(&pocket.seams, &turned))?;
    Some(best.stored.clone())
}

/// Of `creases`, how many more turn round than do not.
fn round(creases: &[EdgeId], turned: &TurnedOver) -> i64 {
    let shown = creases.iter().filter_map(|crease| turned.round.get(crease));
    shown.map(|&round| for_or_against(round)).sum()
}

fn for_or_against(agrees: bool) -> i64 {
    if agrees { 1 } else { -1 }
}

fn refusal(refused: CompoundRefused) -> FoldRefusal {
    match refused {
        CompoundRefused::Refused(refused) => refused.refusal,
        // Only stored choices break, and the ones given were just read.
        CompoundRefused::Broken(Broken::Gate { refusal }) => refusal,
        CompoundRefused::Broken(_) => undecided(),
    }
}

/// A fold that asks again what it was just told.
fn undecided() -> FoldRefusal {
    FoldRefusal::NoSuchChoice { choice: Vec::new() }
}
