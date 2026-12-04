//! All compound families use their existing flat construction in the plane
//! fixed at the first material pick. Only a checked whole-sheet landing can
//! reach a held state or an order preview.
use super::compound_choices::check_alternatives;
use crate::compound::{
    CompoundAsked, CompoundLanded, CompoundOp, CompoundStepReport, asks_its_own,
};
use crate::order_selection::{OrderQuery, OrderSelection};
use crate::resolve::{Rejection, Resolved, check_choices, finite_point, resolve};
use crate::wire::{
    Acted, Analysed, BridgeError, Choices, DepthChosen, Op, PlaneAnalysed, PlaneSeen, Refusal,
    StepActed,
};
use oristudio_fold::spatial::{CompoundPlane, SpatialRefusal};
use oristudio_fold::{SpatialState, State};

#[derive(Debug)]
pub(crate) struct LandedCompound {
    pub state: SpatialState,
    pub picture: StepActed,
    pub report: CompoundStepReport,
}

pub(crate) struct PlacedCompound<'a> {
    pub plane: CompoundPlane<'a>,
    seen: PlaneSeen,
    op: &'a Op,
    choices: &'a Choices,
}

impl<'a> PlacedCompound<'a> {
    pub fn new(
        parent: &'a SpatialState,
        op: &'a Op,
        choices: &'a Choices,
    ) -> Result<Self, Rejection> {
        check_choices(op.takes(), choices)?;
        let saved = op
            .working_plane()
            .ok_or_else(|| Rejection::Refused(super::placed_parent(op)))?;
        finite_point("plane.on", saved.on)?;
        let plane = parent
            .compound_plane(saved.on, saved.seen.into())
            .map_err(|e| spatial_error(op, e))?;
        let f = parent
            .face_at(saved.on)
            .and_then(|id| parent.face_position(id))
            .ok_or_else(|| spatial_error(op, SpatialRefusal::CompoundWorkingPlane))?;
        let id = parent.plane_of()[f];
        let seen = PlaneSeen {
            plane: id,
            frame: parent.planes()[id].frame(),
            seen: saved.seen,
            flipped: plane.flat().view().flipped,
        };
        Ok(Self {
            plane,
            seen,
            op,
            choices,
        })
    }

    pub(super) fn resolve_op(
        &self,
        op: &Op,
        choices: &Choices,
    ) -> Result<Box<dyn CompoundOp>, Rejection> {
        match resolve(self.plane.flat(), op, choices)? {
            Resolved::Compound(fold) => Ok(fold),
            _ => Err(BridgeError::InvalidInput(format!(
                "{} is not a compound fold",
                self.op.kind()
            ))
            .into()),
        }
    }

    pub fn land(&self) -> Result<LandedCompound, Rejection> {
        match self.land_with(self.choices) {
            Err(Rejection::Refused(r))
                if r.code() == "choice_needed" && self.choices.completion().is_none() =>
            {
                let orders = self.orders(self.op, self.choices, &OrderQuery::default(), false)?;
                if orders.count.exact && orders.picks.len() == 1 {
                    self.land_with(&Choices {
                        completion: orders.picks[0].completion.clone(),
                        ..self.choices.clone()
                    })
                } else {
                    Err(Rejection::Refused(r))
                }
            }
            other => other,
        }
    }

    pub fn land_with(&self, choices: &Choices) -> Result<LandedCompound, Rejection> {
        let fold = self
            .resolve_op(self.op, choices)?
            .apply(self.plane.flat())
            .map_err(Rejection::Refused)?;
        self.place(&*fold)
    }

    pub fn place(&self, folded: &dyn CompoundLanded) -> Result<LandedCompound, Rejection> {
        let mut report = folded.report();
        let state = self.landing(folded.state(), &mut report)?;
        let action = folded
            .action(Ok(self.plane.flat()))?
            .transpose()
            .map_err(Rejection::Refused)?;
        let (fold, motion) = report.parts_mut();
        self.plane.remap_report(fold, motion);
        if let CompoundStepReport::Sink(r) = &mut report {
            for edge in &mut r.ring {
                *edge = self.plane.edge_id(*edge);
            }
        }
        Ok(LandedCompound {
            state,
            picture: StepActed {
                action,
                spatial: Some(self.seen.clone()),
            },
            report,
        })
    }

    pub(super) fn landing(
        &self,
        state: &State,
        report: &mut CompoundStepReport,
    ) -> Result<SpatialState, Rejection> {
        let (fold, motion) = report.parts_mut();
        self.plane
            .land(state, fold, motion)
            .map_err(|e| spatial_error(self.op, e))
    }

    pub fn selection(&self, query: &OrderQuery) -> Result<OrderSelection, Rejection> {
        let mut valid = self.orders(self.op, self.choices, query, false)?;
        let preferred = query.prefer.as_ref().and_then(|wanted| {
            valid
                .picks
                .iter()
                .position(|pick| pick.relations.iter().all(|pair| wanted.contains(pair)))
        });
        let index = preferred.unwrap_or_else(|| query.index.min(valid.count.orders - 1) as usize);
        let mut pick = valid.picks.swap_remove(index);
        pick.count = valid.count;
        Ok(pick)
    }

    pub fn ask(&self) -> Result<CompoundAsked, Rejection> {
        let mut answer = self
            .resolve_op(self.op, self.choices)?
            .ask(self.plane.flat())?
            .map_err(Rejection::Refused)?;
        check_alternatives(&mut answer, self.op, self.choices, |op, choices| {
            self.orders(op, choices, &OrderQuery::default(), true)
                .map(|_| ())
        })?;
        self.describe_orders(self.op, self.choices, &mut answer)?;
        Ok(answer)
    }

    pub fn action(&self) -> Result<Acted, Rejection> {
        if self.choices.completion().is_some() {
            // A stored order can trap a wall even when another order clears it.
            let folded = self
                .resolve_op(self.op, self.choices)?
                .apply(self.plane.flat())
                .map_err(Rejection::Refused)?;
            self.landing(folded.state(), &mut folded.report())?;
        } else {
            self.orders(self.op, self.choices, &OrderQuery::default(), true)?;
        }
        let action = self
            .resolve_op(self.op, self.choices)?
            .action(self.plane.flat())
            .ok_or_else(|| asks_its_own(self.op))?
            .map_err(Rejection::Refused)?;
        Ok(Acted {
            action,
            spatial: Some(self.seen.clone()),
        })
    }

    pub fn analysis(&self) -> Result<Analysed, Rejection> {
        let analysis = self
            .resolve_op(self.op, self.choices)?
            .analysis(self.plane.flat())
            .ok_or_else(|| asks_its_own(self.op))?
            .map_err(Rejection::Refused)?;
        Ok(Analysed {
            analysis,
            spatial: Some(PlaneAnalysed {
                plane: self.seen.plane,
                frame: self.seen.frame,
                carried: vec![],
            }),
        })
    }

    pub fn depth_choices(&self, at: [f64; 2]) -> Result<DepthChosen, Rejection> {
        finite_point("at", at)?;
        let fold = self
            .resolve_op(self.op, self.choices)?
            .plain()
            .ok_or_else(|| asks_its_own(self.op))?;
        let choices = self
            .plane
            .flat()
            .depth_choices(&fold, at)
            .map_err(|e| Rejection::Refused(Refusal::from(e)))?;
        Ok(DepthChosen { choices })
    }
}

/// The same family-specific chooser can run on the whole flat sheet or a
/// working patch. Prepare every candidate before allocating any handles.
pub(crate) enum CompoundParent<'a> {
    Flat(&'a State),
    Placed(Box<PlacedCompound<'a>>),
}
impl<'a> CompoundParent<'a> {
    pub fn new(
        state: oristudio_fold::reversal::StateRef<'a>,
        op: &'a Op,
        choices: &'a Choices,
    ) -> Result<Self, Rejection> {
        match state {
            oristudio_fold::reversal::StateRef::Flat(flat) => Ok(Self::Flat(flat)),
            oristudio_fold::reversal::StateRef::Spatial(paper) => Ok(Self::Placed(Box::new(
                PlacedCompound::new(paper, op, choices)?,
            ))),
        }
    }
    pub fn flat(&self) -> &State {
        match self {
            Self::Flat(parent) => parent,
            Self::Placed(placed) => placed.plane.flat(),
        }
    }
    pub fn prepare(
        &self,
        parent: u32,
        landed: Box<dyn CompoundLanded>,
    ) -> Result<crate::bridge::Held, Rejection> {
        use crate::bridge::Held;
        Ok(match self {
            Self::Flat(_) => Held::Compound { parent, landed },
            Self::Placed(placed) => Held::PlacedCompound {
                parent,
                folded: Box::new(placed.place(&*landed)?),
            },
        })
    }
}

fn spatial_error(op: &Op, error: SpatialRefusal) -> Rejection {
    // Saved squash diagnostics have stable codes used by existing clients.
    let error = match (op, error) {
        (Op::Squash(_), SpatialRefusal::CompoundClearance { faces }) => {
            SpatialRefusal::SquashClearance { faces }
        }
        (Op::Squash(_), SpatialRefusal::CompoundWorkingPlane) => SpatialRefusal::SquashWorkingPlane,
        (_, e) => e,
    };
    Rejection::Refused(error.into())
}
