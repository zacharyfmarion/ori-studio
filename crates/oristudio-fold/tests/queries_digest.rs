//! A digest of the queries the panes and tools read off a state, over the
//! states the random campaign reaches (`tests/random.rs`, `campaign_digest`).
//! For each plain fold or precrease it draws, on the state it was drawn for:
//! the analysis, the fold's picture geometry, the cross-section and the
//! landed fold's summary; at the first flaps' witnesses (the sheet points the
//! flap chips name), the depth choices and the top visible layer; a pinch
//! and a segment of a partial precrease along its line, with what they land
//! and the landmarks of that; and the state's own landmarks, the witnesses
//! among their marks. Every result or refusal is hashed by `Debug`, which
//! prints every coordinate to the bit.
//!
//! These are the queries the `Layers` seam (`src/fold/layers.rs`) runs, which
//! the campaign's own digest never reads, so a change meant to leave the
//! engine's answers alone prints the same digest as the build before it:
//!
//! ```sh
//! cargo test -p oristudio-fold --release --test queries_digest -- --ignored --nocapture
//! ```

use std::hash::{DefaultHasher, Hash, Hasher};

use oristudio_fold::random::{Op, Outcome, Sequence};
use oristudio_fold::{ActionKind, Extent, Folded, PlainFold, State, default_pinch_length};

type Point = [f64; 2];

fn hash(value: &impl std::fmt::Debug, hasher: &mut DefaultHasher) {
    format!("{value:?}").hash(hasher);
}

/// A landed fold by its parts, report and extent: a state's own `Debug`
/// prints what it derived too, which holds hash maps.
fn hash_folded(folded: &Folded, hasher: &mut DefaultHasher) {
    hash(
        &(folded.state.parts(), &folded.report, folded.extent),
        hasher,
    );
}

/// How many queries answered rather than refused, so a digest that holds
/// still is seen to hash answers.
#[derive(Debug, Default)]
struct Answered {
    folds: usize,
    sections: usize,
    depth_picks: usize,
    marks_landed: usize,
    landmark_points: usize,
}

#[test]
#[ignore = "prints a digest to compare between builds; run with --release --ignored"]
fn queries_digest() {
    let mut hasher = DefaultHasher::new();
    let mut answered = Answered::default();
    for seed in 2..6u64 {
        for sequence in 0..400u64 {
            let named = seed.wrapping_mul(0x2545_f491_4f6c_dd1d) ^ sequence;
            let drawn = Sequence::new(named, 12, 160).unwrap_or_else(|e| panic!("{e}"));
            for step in drawn {
                let (op, kind) = match &step.op {
                    Op::Fold(op) => (op, ActionKind::Fold),
                    Op::Precrease(op) => (op, ActionKind::Precrease),
                    Op::TurnOver | Op::Rotate(_) => continue,
                };
                queries(
                    &step.parent,
                    op,
                    kind,
                    &step.outcome,
                    &mut hasher,
                    &mut answered,
                );
                answered.folds += 1;
            }
        }
    }
    eprintln!("{answered:?}, digest {:016x}", hasher.finish());
}

fn queries(
    parent: &State,
    op: &PlainFold,
    kind: ActionKind,
    outcome: &Outcome,
    hasher: &mut DefaultHasher,
    answered: &mut Answered,
) {
    let analysis = parent.analyse_fold(op);
    hash(&analysis, hasher);
    let section = parent.cross_section(&op.line, op.side);
    answered.sections += usize::from(section.is_ok());
    hash(&section, hasher);
    let landed = match outcome {
        Outcome::Landed(folded) => Some(folded),
        Outcome::Viewed(_) | Outcome::Refused(_) => None,
    };
    if let Ok(analysis) = &analysis {
        hash(
            &parent.fold_action(analysis, kind, landed.map(|f| &f.state)),
            hasher,
        );
    }
    if let Some(folded) = landed {
        hash(&folded.summary(parent), hasher);
    }

    let witnesses: Vec<Point> = analysis
        .as_ref()
        .map(|a| a.flaps.iter().take(3).map(|f| f.witness).collect())
        .unwrap_or_default();
    for &at in &witnesses {
        let choices = parent.depth_choices(op, at);
        answered.depth_picks += usize::from(choices.as_ref().is_ok_and(|c| !c.is_empty()));
        hash(&choices, hasher);
        hash(
            &parent.image_of(at).and_then(|p| parent.top_visible_at(p)),
            hasher,
        );
    }

    let length = default_pinch_length(parent.sheet());
    let mut extents: Vec<Extent> = witnesses
        .first()
        .map(|&at| Extent::Pinch { at, length })
        .into_iter()
        .collect();
    if let [from, to, ..] = witnesses[..] {
        extents.push(Extent::Segment { from, to });
    }
    for extent in &extents {
        match parent.precrease_extent(op, extent) {
            Ok(marked) => {
                answered.marks_landed += 1;
                hash_folded(&marked, hasher);
                hash(&marked.summary(parent), hasher);
                hash(&marked.state.landmarks(&[]), hasher);
            }
            Err(refused) => hash(&refused, hasher),
        }
    }

    let landmarks = parent.landmarks(&witnesses);
    answered.landmark_points += landmarks.points.len();
    hash(&landmarks, hasher);
}
