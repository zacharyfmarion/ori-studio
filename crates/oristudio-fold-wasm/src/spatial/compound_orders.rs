//! A standing hinge can constrain two regions that the flat patch may order
//! independently. Expose one list of whole-sheet choices, numbered after
//! validation, and retain material witnesses for replay.
use super::compound::PlacedCompound;
use crate::compound::CompoundAsked;
use crate::ops_reverse::MAX_ORDERS;
use crate::ops_squash_family::{VertexAnalysis, VertexOrders, with_valley_on};
use crate::order_selection::{OrderQuery, OrderSelection};
use crate::resolve::Rejection;
use crate::wire::{Choices, Op, Refusal};
use oristudio_fold::{ChoiceCount, FoldRefusal, ReverseKind, WitnessOrder, complete::BudgetLimit};

#[derive(Debug)]
pub(crate) struct CheckedOrders {
    pub picks: Vec<OrderSelection>,
    pub count: ChoiceCount,
}

impl CheckedOrders {
    pub fn picked(&self, choice: &[usize]) -> Result<&OrderSelection, Refusal> {
        let index = match choice {
            [] if self.picks.len() == 1 => Some(0),
            [index] => Some(*index),
            _ => None,
        };
        index.and_then(|i| self.picks.get(i)).ok_or_else(|| {
            FoldRefusal::NoSuchChoice {
                choice: choice.to_vec(),
            }
            .into()
        })
    }

    fn witnesses(&self) -> Vec<WitnessOrder> {
        self.picks
            .iter()
            .take(MAX_ORDERS)
            .filter_map(|p| p.completion.clone())
            .collect()
    }

    fn more(&self) -> bool {
        !self.count.exact || self.picks.len() > MAX_ORDERS
    }
}

impl PlacedCompound<'_> {
    pub(crate) fn orders(
        &self,
        op: &Op,
        choices: &Choices,
        query: &OrderQuery,
        first_only: bool,
    ) -> Result<CheckedOrders, Rejection> {
        let choices = Choices {
            completion: None,
            ..choices.clone()
        };
        let fold = self.resolve_op(op, &choices)?;
        let flat = self.plane.flat();
        let raw = |index| {
            fold.order_selection(
                flat,
                &OrderQuery {
                    index,
                    prefer: None,
                    ..query.clone()
                },
            )
            .map_err(Rejection::Refused)
        };
        let first = raw(0)?;
        let count = first.count;
        // Find-more increases the same budget as the local completion search.
        // A partial list has an inexact count. Never offer an untested order.
        let limit = (query.limits().per_component as u64 / 1000).max(1) * 32;
        let scanned = count.orders.min(limit);
        let mut picks = Vec::new();
        let mut refusal = None;
        let mut initial = Some(first);
        for index in 0..scanned {
            let mut pick = match initial.take() {
                Some(first) => first,
                None => match raw(index) {
                    Ok(pick) => pick,
                    Err(Rejection::Refused(r)) => {
                        refusal.get_or_insert(r);
                        continue;
                    }
                    Err(error) => return Err(error),
                },
            };
            let chosen = Choices {
                completion: pick.completion.clone(),
                ..choices.clone()
            };
            let result = self
                .resolve_op(op, &chosen)?
                .apply(flat)
                .map_err(Rejection::Refused)
                .and_then(|folded| self.landing(folded.state(), &mut folded.report()));
            match result {
                Ok(_) => {
                    for pair in &mut pick.relations {
                        *pair = pair.map(|id| self.plane.face_id(id));
                    }
                    pick.index = picks.len() as u64;
                    picks.push(pick);
                    if first_only {
                        break;
                    }
                }
                Err(Rejection::Refused(r)) => {
                    refusal.get_or_insert(r);
                }
                Err(error) => return Err(error),
            }
        }
        let exact = count.exact && scanned == count.orders;
        if picks.is_empty() {
            let r = if exact {
                refusal.unwrap_or_else(|| FoldRefusal::NoOrder { faces: vec![] }.into())
            } else {
                FoldRefusal::BudgetExceeded {
                    limit: BudgetLimit::Nodes,
                    nodes: scanned,
                }
                .into()
            };
            return Err(Rejection::Refused(r));
        }
        Ok(CheckedOrders {
            count: ChoiceCount {
                orders: picks.len() as u64,
                exact: exact && !first_only,
            },
            picks,
        })
    }

    pub(super) fn describe_orders(
        &self,
        op: &Op,
        choices: &Choices,
        answer: &mut CompoundAsked,
    ) -> Result<(), Rejection> {
        match answer {
            CompoundAsked::Reverse(r) => {
                let (Op::InsideReverse(body) | Op::OutsideReverse(body)) = op else {
                    unreachable!()
                };
                for row in &mut r.orders {
                    let candidate = match row.kind {
                        ReverseKind::Inside => Op::InsideReverse(body.clone()),
                        ReverseKind::Outside => Op::OutsideReverse(body.clone()),
                    };
                    let valid = self.orders(&candidate, choices, &OrderQuery::default(), false)?;
                    row.count = valid.count;
                    row.more = valid.more();
                    row.orders = valid.witnesses();
                }
            }
            CompoundAsked::Vertex(v) if v.orders.is_some() => {
                let mut candidate = match v.valley_on {
                    Some(reading) => with_valley_on(op, reading),
                    None => op.clone(),
                };
                if v.deeper
                    && let (Op::Squash(s), VertexAnalysis::Squash(flap)) =
                        (&mut candidate, &v.analysis)
                {
                    s.opening = Some(flap.opening);
                }
                v.orders = match self.orders(&candidate, choices, &OrderQuery::default(), false) {
                    Ok(valid) => Some(VertexOrders {
                        count: valid.count,
                        more: valid.more(),
                        orders: valid.witnesses(),
                    }),
                    Err(Rejection::Refused(_)) => None, // Another direction or opening can still land.
                    Err(error) => return Err(error),
                };
            }
            _ => {}
        }
        Ok(())
    }
}
