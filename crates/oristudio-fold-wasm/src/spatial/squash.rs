//! Preview, choices, and replay all work against the same material patch and
//! pass the same whole-model attachment and clearance checks.

use crate::compound::{CompoundAsked, CompoundOp, compound_refusal, landed};
use crate::ops_squash_family::{self as vertex, EngineOp, VertexFold};
use crate::order_selection::{OrderQuery, OrderSelection};
use crate::resolve::{Rejection, check_choices, finite_point};
use crate::wire::{Acted, Choices, Op, PlaneSeen};
use oristudio_fold::spatial::{SpatialRefusal, SquashPlane};
use oristudio_fold::{CompoundRefused, SpatialState, VertexFolded, VertexOutcome, VertexReport};

#[derive(Debug)]
pub(crate) struct LandedSquash {
    pub state: SpatialState,
    pub picture: Acted,
    pub report: VertexReport,
}

pub(crate) struct PlacedSquash<'a> {
    plane: SquashPlane<'a>,
    seen: PlaneSeen,
    fold: VertexFold,
}

fn refused(reason: impl Into<crate::wire::Refusal>) -> Rejection {
    Rejection::Refused(reason.into())
}

impl<'a> PlacedSquash<'a> {
    pub(crate) fn new(
        parent: &'a SpatialState,
        op: &Op,
        choices: &Choices,
    ) -> Result<Self, Rejection> {
        check_choices(op.takes(), choices)?;
        let Op::Squash(squash) = op else {
            return Err(refused(SpatialRefusal::SquashWorkingPlane));
        };
        let saved = squash
            .plane
            .ok_or_else(|| Rejection::Refused(crate::spatial::placed_parent(op)))?;
        finite_point("plane.on", saved.on)?;
        let plane = parent
            .squash_plane(saved.on, saved.seen.into())
            .map_err(refused)?;
        let fold = vertex::resolve(plane.flat(), op, choices)?;
        let EngineOp::Squash(s) = &fold.op else {
            return Err(refused(SpatialRefusal::SquashWorkingPlane));
        };
        if s.hinge.is_some() {
            return Err(refused(SpatialRefusal::SquashWorkingPlane));
        }
        let a = plane.flat().analyse_squash(s).map_err(refused)?;
        if a.layers != 2 || a.closed || a.pockets != 1 {
            return Err(refused(SpatialRefusal::SquashWorkingPlane));
        }
        let f = parent
            .face_at(saved.on)
            .and_then(|id| parent.face_position(id))
            .ok_or_else(|| refused(SpatialRefusal::SquashWorkingPlane))?;
        let id = parent.plane_of()[f];
        let seen = PlaneSeen {
            plane: id,
            frame: parent.planes()[id].frame(),
            seen: saved.seen,
            flipped: plane.flat().parts().view.flipped,
        };
        Ok(Self { plane, seen, fold })
    }

    pub(crate) fn fold(&self) -> Result<VertexOutcome, CompoundRefused> {
        vertex::fold(self.plane.flat(), &self.fold)
    }

    pub(crate) fn land(&self) -> Result<LandedSquash, Rejection> {
        self.place(*landed(self.fold()).map_err(Rejection::Refused)?)
    }

    pub(crate) fn place(&self, result: VertexFolded) -> Result<LandedSquash, Rejection> {
        let state = self.plane.land(&result).map_err(refused)?;
        let action = vertex::picture(self.plane.flat(), &self.fold.op, Some(&result.state))
            .map_err(refused)?;
        Ok(LandedSquash {
            state,
            picture: Acted {
                action,
                spatial: Some(self.seen.clone()),
            },
            report: self.plane.sheet_report(result.report),
        })
    }

    pub(crate) fn selection(&self, query: &OrderQuery) -> Result<OrderSelection, Rejection> {
        let EngineOp::Squash(s) = &self.fold.op else {
            return Err(refused(SpatialRefusal::SquashWorkingPlane));
        };
        let mut choices = self.fold.choices.clone();
        choices.completion = None;
        let outcome = self
            .plane
            .flat()
            .squash_within(s, &choices, &query.limits())
            .map_err(|r| Rejection::Refused(compound_refusal(r)))?;
        match outcome {
            VertexOutcome::Landed(result) => {
                self.plane.land(&result).map_err(refused)?;
                Ok(OrderSelection::unique(result.report.stored.completion))
            }
            VertexOutcome::ChooseOrder(choice) => {
                let selection = OrderSelection::pick(choice.completions(), query, |pick| {
                    choice.pick(pick).map(|r| r.report.stored.completion)
                })
                .map_err(Rejection::Refused)?;
                choices.completion = selection.completion.clone();
                let result =
                    landed(self.plane.flat().squash(s, &choices)).map_err(Rejection::Refused)?;
                self.plane.land(&result).map_err(refused)?;
                Ok(selection)
            }
        }
    }

    pub(crate) fn ask(&self) -> Result<CompoundAsked, Rejection> {
        self.selection(&OrderQuery::default())?;
        self.fold
            .ask(self.plane.flat())?
            .map_err(Rejection::Refused)
    }

    pub(crate) fn action(&self) -> Result<Acted, Rejection> {
        self.selection(&OrderQuery::default())?;
        let action = vertex::picture(self.plane.flat(), &self.fold.op, None).map_err(refused)?;
        Ok(Acted {
            action,
            spatial: Some(self.seen.clone()),
        })
    }
}
