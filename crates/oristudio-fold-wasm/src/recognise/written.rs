//! A fold found, written as the step a document would store.
//!
//! The engine has a fold where the paper lies in the model. A step names its
//! lines and points by the paper there instead, so that it can be made again
//! after a change to what comes before it, and so that whatever reads steps
//! can read this one.

use oristudio_fold::compound::petal::PetalHinge;
use oristudio_fold::compound::reverse::{ReverseChoices, ReverseKind};
use oristudio_fold::compound::sink::{SinkChoices, SinkKind};
use oristudio_fold::compound::swivel::SwivelKind;
use oristudio_fold::compound::swivel_valley_mountain::SwivelValleyMountain;
use oristudio_fold::compound::vertex::VertexChoices;
use oristudio_fold::numerics::TOL;
use oristudio_fold::recognise::{Fold, Found};
use oristudio_fold::{Crease, CreaseKind, Extent, PlainFold, Seed, Side, State};
use oristudio_geometry::Line;

use crate::io::AdjustOrder;
use crate::ops_crimp_tuck::{CrimpOp, TuckOp};
use crate::ops_reverse::AlongReverse;
use crate::ops_sinks::SinkOp;
use crate::ops_squash_family::{
    LocatedLine, PetalOp, RabbitEarOp, SquashOp, SwivelOp, SwivelOtherEndOp, SwivelRaysOp,
    SwivelValleyMountainOp,
};
use crate::wire::{
    AlongCrease, AlongLine, Choices, ExtentInput, LineInput, Motion, Op, Point, PrecreaseLayers,
    PrecreaseOp, RefInput, SeedInput, StoredStep,
};

/// How a step names its lines.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(super) enum Naming {
    /// By a crease the fold folds, opens or turns round, where one runs along
    /// the line; any other line by two points of the paper on it.
    ByCrease,
    /// Every one by two points: a file can round a crease away from the line
    /// it was folded on.
    ByPoints,
}

/// The step that makes `found` on `parent`. None when the paper has no name
/// for a line or a point of it.
pub(super) fn step(parent: &State, found: &Found, naming: Naming) -> Option<StoredStep> {
    let (op, choices) = Writer {
        parent,
        left: &found.state,
        naming,
    }
    .written(&found.fold)?;
    Some(StoredStep { op, choices })
}

struct Writer<'a> {
    parent: &'a State,
    /// What the fold leaves.
    left: &'a State,
    naming: Naming,
}

impl Writer<'_> {
    fn written(&self, fold: &Fold) -> Option<(Op, Choices)> {
        Some(match fold {
            Fold::Plain { op, opens } => (self.plain(op, *opens)?, Choices::default()),
            Fold::Precrease { op, extent, chosen } => {
                let along = AlongLine::new(self.line(&op.line)?, self.motion(op)?);
                let precrease = PrecreaseOp {
                    extent: extent_of(extent),
                    layers: chosen.then_some(PrecreaseLayers::Chosen),
                    ..PrecreaseOp::new(along, op.direction)
                };
                (Op::Precrease(precrease), Choices::default())
            }
            Fold::Reverse { op, choices } => {
                let along = AlongReverse {
                    plane: None,
                    line: self.line(&op.line)?,
                    moving: self.beside(&op.line, op.side, &op.anchor)?,
                    side: None,
                    seed: SeedInput::from(&op.anchor),
                };
                let written = match op.kind {
                    ReverseKind::Inside => Op::InsideReverse(along),
                    ReverseKind::Outside => Op::OutsideReverse(along),
                };
                (written, opened(choices))
            }
            Fold::Crimp { op, choices } => {
                let crimp = CrimpOp {
                    plane: None,
                    line: self.line(&op.first)?,
                    second: self.line(&op.second)?,
                    crimp: op.kind,
                    moving: self.beside(&op.first, op.side, &op.anchor)?,
                    side: None,
                    seed: SeedInput::from(&op.anchor),
                };
                (Op::Crimp(crimp), opened(choices))
            }
            Fold::Tuck { op, choices } => {
                let tuck = TuckOp {
                    plane: None,
                    line: self.line(&op.line)?,
                    direction: op.direction,
                    moving: self.beside(&op.line, op.side, &op.seed)?,
                    side: None,
                    seed: SeedInput::from(&op.seed),
                    target: op.target,
                    additional_targets: op.additional_targets.clone(),
                };
                let completion = choices.order.clone();
                let choices = Choices {
                    completion,
                    ..Choices::default()
                };
                (Op::Tuck(tuck), choices)
            }
            Fold::Sink { op, choices } => {
                let sink = self.sink(&op.line, op.side, &op.anchor)?;
                let written = match op.kind {
                    SinkKind::Open => Op::OpenSink(sink),
                    SinkKind::Closed => Op::ClosedSink(sink),
                };
                (written, sunk(choices))
            }
            Fold::Unsink { op, choices } => {
                let sink = self.sink(&op.line, op.side, &op.anchor)?;
                (Op::Unsink(sink), sunk(choices))
            }
            Fold::Squash { op, choices } => {
                let squash = SquashOp {
                    plane: None,
                    flap: op.flap,
                    target: op.target,
                    direction: op.direction,
                    hinge: match &op.hinge {
                        Some(hinge) => Some(self.located(hinge)?),
                        None => None,
                    },
                    opening: op.opening,
                };
                (Op::Squash(squash), ordered(choices))
            }
            Fold::Petal { op, choices } => {
                let (crease, ends) = match &op.hinge {
                    PetalHinge::Crease { line } => (Some(self.crease(line, |_| true)?), None),
                    PetalHinge::Points { from, to } => {
                        (None, Some([self.point(*from)?, self.point(*to)?]))
                    }
                };
                let petal = PetalOp {
                    plane: None,
                    crease,
                    ends,
                    petal: op.petal,
                    direction: op.direction,
                };
                (Op::Petal(petal), ordered(choices))
            }
            Fold::RabbitEar { op, choices } => {
                let ear = RabbitEarOp {
                    plane: None,
                    corners: self.points(op.corners)?,
                    emergent: op.emergent,
                    seed: SeedInput::from(&op.layers),
                    stayer: op.stayer,
                    direction: op.direction,
                };
                (Op::RabbitEar(ear), ordered(choices))
            }
            Fold::SwivelRays { op, choices } => {
                let swivel = SwivelRaysOp {
                    plane: None,
                    vertex: self.point(op.vertex)?,
                    toward: self.points(op.toward)?,
                    emergent: op.emergent,
                    seed: SeedInput::from(&op.layers),
                    stayer: op.stayer,
                    direction: op.direction,
                };
                (Op::Swivel(SwivelOp::Rays(swivel)), ordered(choices))
            }
            Fold::Swivel { op, choices } => {
                let swivel = self.swivel(op, None)?;
                (Op::Swivel(swivel), ordered(choices))
            }
            Fold::SwivelPair { op, choices } => {
                let [first, second] = &op.swivels;
                let swivel = self.swivel(first, Some(second))?;
                (Op::Swivel(swivel), ordered(choices))
            }
            Fold::AdjustOrder { order } => {
                let order_json = serde_json::to_string(order).ok()?;
                let adjust = AdjustOrder { order_json };
                (Op::AdjustOrder(adjust), Choices::default())
            }
        })
    }

    fn plain(&self, op: &PlainFold, opens: bool) -> Option<Op> {
        let motion = self.motion(op)?;
        let opened = opens
            .then(|| self.crease(&op.line, |kind| kind.is_folded()))
            .flatten();
        Some(match opened {
            Some(crease) => Op::Unfold(AlongCrease {
                crease,
                direction: op.direction,
                motion,
            }),
            None => Op::folded_flat(AlongLine::new(self.line(&op.line)?, motion), op.direction),
        })
    }

    fn sink(&self, line: &Line, side: Side, anchor: &Seed) -> Option<SinkOp> {
        Some(SinkOp {
            plane: None,
            line: self.line(line)?,
            moving: self.beside(line, side, anchor)?,
            side: None,
            seed: SeedInput::from(anchor),
        })
    }

    /// A swivel by its valley and its mountain, and the one at the other end
    /// of the crease they share.
    fn swivel(
        &self,
        op: &SwivelValleyMountain,
        other: Option<&SwivelValleyMountain>,
    ) -> Option<SwivelOp> {
        let other_end = match other {
            Some(other) => Some(SwivelOtherEndOp {
                valley: self.located(&other.valley)?,
                mountain: self.located(&other.mountain)?,
                valley_on: other.valley_on,
            }),
            None => None,
        };
        Some(SwivelOp::ValleyMountain(SwivelValleyMountainOp {
            plane: None,
            via: "valley-mountain".to_string(),
            valley: self.located(&op.valley)?,
            mountain: self.located(&op.mountain)?,
            swivel: (op.kind != SwivelKind::default()).then_some(op.kind),
            valley_on: op.valley_on,
            other_end,
            valley_picks: None,
        }))
    }

    fn motion(&self, op: &PlainFold) -> Option<Motion> {
        Some(Motion {
            placement: op.placement.clone(),
            closure: op.closure,
            ..Motion::new(
                self.beside(&op.line, op.side, &op.seed)?,
                SeedInput::from(&op.seed),
            )
        })
    }

    /// The side that moves, by a point there: for a seed that names no paper,
    /// which every other seed's first point says too.
    fn beside(&self, line: &Line, side: Side, seed: &Seed) -> Option<Option<Point>> {
        match seed {
            Seed::All => Some(Some(self.parent.anchor_beside(line, side)?)),
            Seed::Depth { .. } | Seed::Flaps { .. } => Some(None),
        }
    }

    fn line(&self, line: &Line) -> Option<LineInput> {
        let by_crease = match self.naming {
            Naming::ByCrease => self.crease(line, |_| true),
            Naming::ByPoints => None,
        };
        match by_crease {
            Some(at) => Some(LineInput::Crease { at }),
            None => {
                let ends = self.parent.anchors_along(line)?;
                Some(LineInput::Free {
                    through: [ends.a, ends.b],
                })
            }
        }
    }

    fn located(&self, line: &Line) -> Option<LocatedLine> {
        Some(LocatedLine {
            line: self.line(line)?,
            root: None,
        })
    }

    fn point(&self, at: Point) -> Option<Point> {
        self.parent.anchor_at(at)
    }

    fn points(&self, [a, b, c]: [Point; 3]) -> Option<[Point; 3]> {
        Some([self.point(a)?, self.point(b)?, self.point(c)?])
    }

    /// The middle of the longest crease along `line` that the fold folds,
    /// opens or turns round, of those that are as `wanted` says before it.
    fn crease(&self, line: &Line, wanted: impl Fn(&CreaseKind) -> bool) -> Option<Point> {
        let on_line = |crease: &&Crease| {
            let images = crease.vertices.map(|v| self.parent.vertex_image(v));
            let mut ends = images.into_iter().flatten();
            ends.all(|p| line.distance_to_point(p) <= TOL)
        };
        let (_, middle) = self
            .parent
            .creases()
            .iter()
            .filter(|crease| crease.kind != CreaseKind::Border && wanted(&crease.kind))
            .filter(on_line)
            .filter_map(|crease| {
                let [a, b] = crease
                    .vertices
                    .map(|v| self.parent.vertices()[v.0 as usize]);
                let at = |t: f64| [a[0] + t * (b[0] - a[0]), a[1] + t * (b[1] - a[1])];
                // Not at a round share of it, where a new crease may cross.
                let after = self.left.crease_at(at(0.383))?;
                let length = (b[0] - a[0]).hypot(b[1] - a[1]);
                (after.kind != crease.kind).then_some((length, at(0.5)))
            })
            .max_by(|a, b| a.0.total_cmp(&b.0))?;
        Some(middle)
    }
}

fn extent_of(extent: &Extent) -> Option<ExtentInput> {
    let point = |at: Point| RefInput::Point { at };
    match *extent {
        Extent::Whole => None,
        Extent::Segment { from, to } => Some(ExtentInput::Segment {
            from: point(from),
            to: point(to),
        }),
        Extent::Pinch { at, length } => Some(ExtentInput::Pinch {
            at: point(at),
            length,
        }),
    }
}

fn opened(choices: &ReverseChoices) -> Choices {
    let openings = &choices.openings;
    Choices {
        opening: (!openings.is_empty()).then(|| openings.clone()),
        completion: choices.order.clone(),
        ..Choices::default()
    }
}

fn sunk(choices: &SinkChoices) -> Choices {
    let pocket = choices.pocket.as_ref();
    Choices {
        pocket: pocket.map(|pocket| [pocket.above, pocket.below]),
        completion: choices.order.clone(),
        ..Choices::default()
    }
}

fn ordered(choices: &VertexChoices) -> Choices {
    Choices {
        completion: choices.completion.clone(),
        ..Choices::default()
    }
}
