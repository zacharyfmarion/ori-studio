//! What a step did to the paper, through the bridge (`Bridge::recognise`).
//! `oristudio-fold`'s test of the same name shows that each fold is found.
//! Here each is a step as well: written the way a document stores it, read
//! back from that and applied, it leaves the paper it was found to leave.

#![cfg(not(target_arch = "wasm32"))]

#[path = "../../oristudio-fold/tests/vertex/cases.rs"]
mod cases;
#[path = "../../oristudio-fold/tests/recognise/figures.rs"]
mod figures;
#[path = "../../oristudio-fold/tests/recognise/seen.rs"]
mod seen;
#[path = "../../oristudio-fold/tests/sinks/mod.rs"]
mod sinks;
#[path = "../../oristudio-fold/tests/support/mod.rs"]
mod support;

use oristudio_fold::random::{self, Rng};
use oristudio_fold::recognise::{Done, Limits, Picture, recognise};
use oristudio_fold::*;
use oristudio_fold_wasm::bridge::Bridge;
use oristudio_fold_wasm::keys::op_from_json;
use oristudio_fold_wasm::recognise::{Recognised, What};
use oristudio_fold_wasm::wire::{Choices, Outcome};
use seen::{looks_like, pattern_of, picture_of, same_paper};
use serde_json::json;
use support::*;

fn told(bridge: &mut Bridge, from: Option<u32>, to: &State) -> Recognised {
    match bridge.recognise(from, &pattern_of(to), &picture_of(to)) {
        Ok(Outcome::Ok(step)) => step,
        Ok(Outcome::Refused(refusal)) => panic!("{refusal:?}"),
        Err(e) => panic!("{e}"),
    }
}

fn flat(bridge: &Bridge, state: u32) -> &State {
    bridge.flat_state(state).unwrap_or_else(|e| panic!("{e}"))
}

/// The kinds of the steps found.
fn named(step: &Recognised) -> String {
    let kinds: Vec<&str> = step.folds.iter().map(|fold| fold.step.op.kind()).collect();
    match step.done {
        What::Nothing => "nothing".into(),
        What::Creased | What::Folded => kinds.join(" + "),
        What::Undone => format!("undo {}", kinds.join(" + ")),
        What::Unknown => "unknown".into(),
    }
}

/// A diagram's two steps, the second after what the first was read as. Every
/// fold found is made again from its JSON, each on the one before, and they
/// lead from the step's start to its own paper, or back again when undone.
fn checked(bridge: &mut Bridge, from: &State, to: &State) -> Recognised {
    let first = told(bridge, None, from);
    assert_eq!(first.done, What::Nothing);
    assert!(looks_like(flat(bridge, first.state), from, first.laid));
    let step = told(bridge, Some(first.state), to);
    assert!(looks_like(flat(bridge, step.state), to, step.laid));

    let start = step.start.unwrap_or(first.state);
    let (mut at, last) = match step.done {
        What::Folded => (start, step.state),
        What::Undone => (step.state, start),
        What::Creased => (start, start),
        What::Nothing | What::Unknown => {
            assert!(step.folds.is_empty());
            return step;
        }
    };
    for fold in &step.folds {
        let written = serde_json::to_value(fold).unwrap_or_else(|e| panic!("{e}"));
        let op = op_from_json(written["op"].clone()).unwrap_or_else(|e| panic!("{written}: {e}"));
        let choices: Choices = serde_json::from_value(written["choices"].clone())
            .unwrap_or_else(|e| panic!("{written}: {e}"));
        at = match bridge.apply(at, &op, &choices) {
            Ok(Outcome::Ok(applied)) => applied.state,
            other => panic!("{written}: {other:?}"),
        };
        assert_eq!(
            flat(bridge, at).parts(),
            flat(bridge, fold.state).parts(),
            "{written}"
        );
    }
    assert!(same_paper(flat(bridge, at), flat(bridge, last)));
    step
}

#[test]
fn every_fold_found_is_a_step() {
    for (number, (name, from, to)) in figures::one_fold_each().into_iter().enumerate() {
        let mut bridge = Bridge::new();
        let step = checked(&mut bridge, &from, &to);
        assert_eq!(named(&step), name, "case {number}");
    }
}

#[test]
fn folds_in_one_step_are_steps_one_on_another() {
    let square = cases::square();
    let left = figures::valley(&square, x_eq(0.25), [0.1, 0.5]);
    let cupboard = figures::valley(&left, x_eq(0.75), [0.9, 0.5]);
    let (triangle, reversed) = figures::reversed(ReverseKind::Inside);
    let middle = all(x_eq(0.5), [0.75, 0.5], Direction::Valley);
    let creased = precrease(&square, &middle).state;
    let across = all(y_eq(0.5), [0.5, 0.75], Direction::Mountain);
    let both = precrease(&creased, &across).state;
    let part = Extent::Segment {
        from: [0.5, 0.3],
        to: [0.5, 0.6],
    };
    let part = square.precrease_extent(&middle, &part);
    let part = part.unwrap_or_else(|e| panic!("{e}")).state;
    let book = figures::book();
    let quarter = all(x_eq(0.25), [0.1, 0.5], Direction::Valley);
    let top = quarter.clone().with_seed(Seed::Flaps {
        at: vec![[0.9, 0.5]],
    });
    let top = book.precrease_chosen(&top, &Extent::Whole);
    let top = top.unwrap_or_else(|e| panic!("{e}")).state;
    let bird = cases::bird_base(false);
    let steps = [
        (&square, &cupboard, "valley + valley"),
        (&cupboard, &square, "unfold + unfold"),
        (&reversed, &triangle, "undo inside-reverse"),
        (&square, &both, "precrease + precrease"),
        (&square, &part, "precrease"),
        (&book, &top, "precrease"),
        (&square, &square.turn_over(), "nothing"),
        (&square, bird.last(), "unknown"),
    ];
    for (from, to, name) in steps {
        assert_eq!(named(&checked(&mut Bridge::new(), from, to)), name);
    }
}

/// The states an answer names are all it holds, and none is held for a step
/// that is refused.
#[test]
fn a_step_holds_the_states_it_names() {
    let mut bridge = Bridge::new();
    let square = cases::square();
    let cupboard = figures::valley(&figures::book(), y_eq(0.5), [0.2, 0.2]);
    let first = told(&mut bridge, None, &square);
    for to in [
        &cupboard,
        &square.turn_over(),
        cases::bird_base(false).last(),
    ] {
        let before = bridge.len();
        let step = told(&mut bridge, Some(first.state), to);
        let named = [Some(step.state), step.start];
        let folds = step.folds.iter().map(|fold| fold.state);
        let named: Vec<u32> = named.into_iter().flatten().chain(folds).collect();
        assert_eq!(bridge.len(), before + named.len());
        assert!(named.into_iter().all(|state| bridge.release(state)));
    }
}

#[test]
fn a_step_that_does_not_fold_so_is_refused() {
    let mut bridge = Bridge::new();
    let first = told(&mut bridge, None, &cases::square()).state;
    let other = Sheet::rectangle(1.0, 0.6).map(|sheet| State::flat(sheet, StartSide::Front));
    let Ok(Ok(other)) = other else {
        panic!("{other:?}");
    };
    let refused = |step: Result<Outcome<Recognised>, _>| match step {
        Ok(Outcome::Refused(refusal)) => refusal.code().to_string(),
        other => panic!("{other:?}"),
    };
    let held = bridge.len();
    let step = bridge.recognise(Some(first), &pattern_of(&other), &Picture::default());
    assert_eq!(refused(step), "import_shape_mismatch");

    // Three creases from one point fold no flat vertex.
    let crease = |to: Point| ImportSegment {
        from: [0.5, 0.5],
        to,
        kind: ImportKind::Valley,
    };
    let mut star = pattern_of(&cases::square());
    for to in [[0.0, 0.0], [1.0, 0.0], [1.0, 1.0]] {
        star.segments.push(crease(to));
    }
    let step = bridge.recognise(Some(first), &star, &Picture::default());
    assert_eq!(refused(step), "import_not_flat_foldable");
    assert_eq!(bridge.len(), held);

    // A step comes after flat paper.
    let half = json!({
        "kind": "valley",
        "line": { "via": "free", "through": [[0.5, 0.0], [0.5, 1.0]] },
        "moving": [0.75, 0.5],
        "seed": { "scope": "all" },
        "angle": 90.0
    });
    let half = op_from_json(half).unwrap_or_else(|e| panic!("{e}"));
    let half = match bridge.apply(first, &half, &Choices::default()) {
        Ok(Outcome::Ok(applied)) => applied.state,
        other => panic!("{other:?}"),
    };
    let step = bridge.recognise(
        Some(half),
        &pattern_of(&figures::book()),
        &Picture::default(),
    );
    assert_eq!(refused(step), "placed_parent");
    assert!(
        bridge
            .recognise(Some(9_999), &star, &Picture::default())
            .is_err()
    );
}

/// Over drawn sequences, what the engine finds the bridge can always store.
#[test]
fn whatever_is_found_is_a_step() {
    for seed in 0..60 {
        let mut rng = Rng::new(seed);
        let Ok(from) = random::folded_between(&mut rng, 1, 4) else {
            continue;
        };
        let mut landed: Vec<State> = Vec::new();
        if let Some(Ok(to)) = random::plain_fold(&from, &mut rng).map(|op| from.fold(&op)) {
            landed.push(to.state);
        }
        let choices = ReverseChoices::default();
        let reverse = random::reverse_fold(&from, &mut rng, 0.3);
        if let Some(Ok(ReverseOutcome::Landed(to))) =
            reverse.map(|op| from.reverse_fold(&op, &choices))
        {
            landed.push(to.state);
        }
        let tuck = random::tuck_fold(&from, &mut rng);
        if let Some(Ok(TuckOutcome::Landed(to))) =
            tuck.map(|op| from.tuck_fold(&op, &TuckChoices::default()))
        {
            landed.push(to.state);
        }
        let squash = random::squash(&from, &mut rng);
        if let Some(Ok(VertexOutcome::Landed(to))) =
            squash.map(|op| from.squash(&op, &VertexChoices::default()))
        {
            landed.push(to.state);
        }
        for to in landed {
            let mut bridge = Bridge::new();
            let step = checked(&mut bridge, &from, &to);
            let first = told(&mut bridge, None, &from).state;
            let engine = recognise(
                Some(flat(&bridge, first)),
                &pattern_of(&to),
                &picture_of(&to),
                &Limits::default(),
            );
            let engine = engine.map(|step| matches!(step.done, Done::Unknown));
            assert_eq!(engine.ok(), Some(step.done == What::Unknown), "seed {seed}");
        }
    }
}
