//! The flat analyser enumerates the construction's alternatives. A tool on
//! standing paper offers an alternative only if it clears the other panels.
use crate::compound::CompoundAsked;
use crate::ops_crimp_tuck::{OPENINGS_BUDGET_MS, TUCK_TARGETS_BUDGET_MS, clock::now_ms};
use crate::ops_squash_family::{SwivelOp, VertexAnalysed, VertexAnalysis, with_valley_on};
use crate::resolve::Rejection;
use crate::wire::{Choices, Op, Refusal, RefusalBody};
use oristudio_fold::{
    Direction, ReverseKind, ReverseLandings, SwivelKind, SwivelValleyOn, TipFlap,
};

type Check<'a> = dyn Fn(&Op, &Choices) -> Result<(), Rejection> + 'a;

struct Alternatives<'a> {
    check: &'a Check<'a>,
    refusal: Option<Refusal>,
    available: bool,
}

impl Alternatives<'_> {
    fn test(&mut self, op: &Op, choices: &Choices) -> Result<bool, Rejection> {
        match (self.check)(op, choices) {
            Ok(()) => {
                self.available = true;
                Ok(true)
            }
            Err(Rejection::Refused(r)) => {
                if matches!(&*r.refusal, RefusalBody::Spatial(_)) {
                    self.refusal.get_or_insert(r);
                }
                Ok(false)
            }
            Err(error) => Err(error),
        }
    }

    fn reverse(
        &mut self,
        op: &Op,
        choices: &Choices,
        kinds: &mut Vec<ReverseKind>,
        flaps: &[TipFlap],
        landings: Option<&mut ReverseLandings>,
    ) -> Result<(), Rejection> {
        let kind_op = |kind| match op {
            Op::InsideReverse(r) | Op::OutsideReverse(r) => match kind {
                ReverseKind::Inside => Op::InsideReverse(r.clone()),
                ReverseKind::Outside => Op::OutsideReverse(r.clone()),
            },
            Op::Crimp(r) => Op::Crimp(crate::ops_crimp_tuck::CrimpOp {
                crimp: kind,
                ..r.clone()
            }),
            _ => unreachable!(),
        };
        let mut valid = Vec::new();
        for &kind in kinds.iter() {
            if self.test(&kind_op(kind), choices)? {
                valid.push(kind);
            }
        }
        *kinds = valid;
        if let Some(landings) = landings {
            let end = now_ms() + OPENINGS_BUDGET_MS;
            for way in &mut landings.ways {
                let openings = flaps
                    .iter()
                    .filter(|f| f.openings.len() > 1)
                    .zip(&way.openings)
                    .map(|(flap, &i)| flap.openings[i].stored.clone())
                    .collect();
                let choices = Choices {
                    opening: Some(openings),
                    ..choices.clone()
                };
                for (kind, flag) in [
                    (ReverseKind::Inside, &mut way.inside),
                    (ReverseKind::Outside, &mut way.outside),
                ] {
                    if *flag == Some(true) {
                        *flag = if now_ms() >= end {
                            None
                        } else {
                            Some(self.test(&kind_op(kind), &choices)?)
                        };
                    }
                    if flag.is_none() {
                        self.available = true;
                    }
                }
            }
            self.available |= landings.more;
        }
        Ok(())
    }

    fn vertex(
        &mut self,
        op: &Op,
        choices: &Choices,
        answer: &mut VertexAnalysed,
    ) -> Result<(), Rejection> {
        // A swivel's valley read as the answer reads it, which may be the
        // other layer than asked; then each reading that lands.
        let op = &match answer.valley_on {
            Some(reading) => with_valley_on(op, reading),
            None => op.clone(),
        };
        for (&reading, valid) in [SwivelValleyOn::Front, SwivelValleyOn::Behind]
            .iter()
            .zip(&mut answer.valleys)
            .filter(|(_, b)| **b)
        {
            *valid = self.test(&with_valley_on(op, reading), choices)?;
        }
        let mut each = op.clone();
        for (i, valid) in answer.emergents.iter_mut().enumerate().filter(|(_, b)| **b) {
            match (&mut each, &answer.analysis) {
                (Op::RabbitEar(r), VertexAnalysis::RabbitEar(fan)) => {
                    r.emergent = fan.candidates[i]
                }
                (Op::Swivel(SwivelOp::Rays(r)), VertexAnalysis::Swivel(fan)) => {
                    r.emergent = fan.candidates[i]
                }
                (Op::Swivel(SwivelOp::Edge(r)), VertexAnalysis::SwivelByEdge(edge)) => {
                    r.ridge = Some(edge.ridges[i])
                }
                _ => continue,
            }
            *valid = self.test(&each, choices)?;
        }
        for (i, valid) in answer.openings.iter_mut().enumerate().filter(|(_, b)| **b) {
            if let Op::Squash(squash) = &mut each {
                squash.opening = Some(i + 1);
            }
            *valid = self.test(&each, choices)?;
        }
        let mut asked_kind = None;
        for (row, (&kind, directions)) in [SwivelKind::Open, SwivelKind::Inside]
            .iter()
            .zip(&mut answer.kinds)
            .enumerate()
        {
            for (&dir, valid) in [Direction::Valley, Direction::Mountain]
                .iter()
                .zip(directions.iter_mut())
                .filter(|(_, b)| **b)
            {
                let mut each = op.clone();
                let swivel = match &mut each {
                    Op::Swivel(SwivelOp::Edge(edge)) => {
                        edge.direction = dir;
                        &mut edge.swivel
                    }
                    Op::Swivel(SwivelOp::ValleyMountain(pair)) => &mut pair.swivel,
                    _ => continue,
                };
                if swivel.unwrap_or_default() == kind {
                    asked_kind = Some(row);
                }
                *swivel = Some(kind);
                *valid = self.test(&each, choices)?;
            }
        }
        if !answer.kinds.is_empty() {
            answer.directions = asked_kind
                .map_or([false; 2], |row| answer.kinds[row])
                .to_vec();
        }
        // Petals and ordinary two-layer squashes have only the asked construction.
        if answer.emergents.is_empty() && answer.openings.is_empty() && answer.kinds.is_empty() {
            self.test(op, choices)?;
        }
        Ok(())
    }
}

pub(super) fn check_alternatives(
    answer: &mut CompoundAsked,
    op: &Op,
    choices: &Choices,
    check: impl Fn(&Op, &Choices) -> Result<(), Rejection>,
) -> Result<(), Rejection> {
    let mut probe = Alternatives {
        check: &check,
        refusal: None,
        available: false,
    };
    match answer {
        CompoundAsked::Reverse(r) => {
            probe.reverse(
                op,
                choices,
                &mut r.kinds,
                &r.analysis.flaps,
                r.landings.as_mut(),
            )?;
            r.orders.retain(|o| r.kinds.contains(&o.kind));
        }
        CompoundAsked::Crimp(c) => {
            probe.reverse(
                op,
                choices,
                c.kinds.as_mut().unwrap_or(&mut Vec::new()),
                &c.analysis.tip.flaps,
                c.landings.as_mut(),
            )?;
        }
        CompoundAsked::Vertex(v) => probe.vertex(op, choices, v)?,
        CompoundAsked::Tuck(t) => {
            let Op::Tuck(tuck) = op else { unreachable!() };
            let end = now_ms() + TUCK_TARGETS_BUDGET_MS;
            for target in &mut t.analysis.targets {
                if target.feasible == Some(true) {
                    let candidate = Op::Tuck(crate::ops_crimp_tuck::TuckOp {
                        target: target.at,
                        ..tuck.clone()
                    });
                    target.feasible = if now_ms() >= end {
                        None
                    } else {
                        Some(probe.test(&candidate, choices)?)
                    };
                }
                probe.available |= target.feasible.is_none();
            }
        }
        CompoundAsked::Sink(s) => {
            let (Op::OpenSink(sink) | Op::ClosedSink(sink)) = op else {
                unreachable!()
            };
            let open = Choices {
                pocket: None,
                ..choices.clone()
            };
            if s.open.is_none() {
                match check(&Op::OpenSink(sink.clone()), &open) {
                    Ok(()) => probe.available = true,
                    Err(Rejection::Refused(r)) => s.open = Some(r),
                    Err(error) => return Err(error),
                }
            }
            let closed = Op::ClosedSink(sink.clone());
            let mut pockets = Vec::new();
            for pocket in s.analysis.pockets.drain(..) {
                let choices = Choices {
                    pocket: Some([pocket.stored.above, pocket.stored.below]),
                    ..choices.clone()
                };
                if probe.test(&closed, &choices)? {
                    pockets.push(pocket);
                }
            }
            s.analysis.pockets = pockets;
            // The point analysis carries the open sink's refusal alongside its pockets.
            return Ok(());
        }
    }
    if !probe.available
        && let Some(refusal) = probe.refusal
    {
        return Err(Rejection::Refused(refusal));
    }
    Ok(())
}
