//! What a step did to the paper, told from its crease pattern
//! (`oristudio_fold::recognise`). Each of the engine's folds is folded here,
//! the state it leaves is given back the way a diagram's step has it, as a
//! crease pattern with a picture, and the fold has to be named again: with
//! what a step would store, so that making it again leaves the same paper.

mod sinks;
mod support;

#[path = "vertex/cases.rs"]
mod cases;
#[path = "recognise/figures.rs"]
mod figures;
#[path = "recognise/seen.rs"]
mod seen;

use std::collections::BTreeMap;

use figures::{
    book, crimped, drawn_diagram, drawn_steps, mountain, one_fold_each, reversed, tucked_in_three,
    two_flaps, valley, woven_ring,
};
use oristudio_fold::random::Sequence;
use oristudio_fold::recognise::{Done, Fold, Found, Limits, Picture, Step, recognise};
use oristudio_fold::*;
use oristudio_geometry::Line;
use seen::{cut_up, looks_like, pattern_of, picture_of, picture_of_what_shows, same_paper};
use support::*;

/// The step from one state to the next, told from the second's pattern and
/// picture.
fn step(from: &State, to: &State) -> Step {
    step_seen(from, to, &picture_of(to))
}

fn step_seen(from: &State, to: &State, picture: &Picture) -> Step {
    told(Some(from), &pattern_of(to), picture)
}

fn told(from: Option<&State>, pattern: &CreasePatternInput, picture: &Picture) -> Step {
    let step = recognise(from, pattern, picture, &Limits::default());
    step.unwrap_or_else(|e| panic!("{}: {e}", e.code()))
}

/// The name of a fold, as the engine's operations are called.
fn name_of(fold: &Fold) -> &'static str {
    match fold {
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
        Fold::AdjustOrder { .. } => "adjust-order",
    }
}

/// What was done, in the names of the engine's folds.
fn named(step: &Step) -> String {
    let names = |found: &[Found]| {
        let names: Vec<&str> = found.iter().map(|found| name_of(&found.fold)).collect();
        names.join(" + ")
    };
    match &step.done {
        Done::Nothing => "nothing".into(),
        Done::Creased(found) if found.is_empty() => "creases".into(),
        Done::Creased(found) | Done::Folded(found) => names(found),
        Done::Undone(found) => format!("undo {}", names(found)),
        Done::Unknown => "unknown".into(),
    }
}

/// The step, after checking that what was found is so. Every fold, made again
/// from what it stores, leads to the next, from the state the step starts from
/// to its own, or back again for folds undone; and that looks as it should.
fn checked(from: &State, to: &State) -> Step {
    checked_seen(from, to, &picture_of(to))
}

fn checked_seen(from: &State, to: &State, picture: &Picture) -> Step {
    let step = step_seen(from, to, picture);
    assert!(looks_like(&step.state, to, step.laid), "{}", named(&step));
    let start = step.start.as_ref().unwrap_or(from);
    let (found, first, last) = match &step.done {
        Done::Folded(found) => (found, start, &step.state),
        Done::Undone(found) => (found, &step.state, start),
        Done::Creased(found) => (found, start, start),
        Done::Nothing | Done::Unknown => return step,
    };
    let mut state = first.clone();
    for Found { fold, state: left } in found {
        state = made_again(fold, &state);
        assert_eq!(state.parts(), left.parts(), "{} made again", name_of(fold));
    }
    assert!(same_paper(&state, last), "{}", named(&step));
    step
}

/// A fold made as an ordinary step is, with the choices it stores.
fn made_again(fold: &Fold, state: &State) -> State {
    let name = name_of(fold);
    let turned = |outcome: Result<VertexOutcome, CompoundRefused>| match outcome {
        Ok(VertexOutcome::Landed(folded)) => folded.state,
        other => panic!("{name}: {other:?}"),
    };
    let sunk = |outcome: Result<SinkOutcome, CompoundRefused>| match outcome {
        Ok(SinkOutcome::Landed(folded)) => folded.state,
        other => panic!("{name}: {other:?}"),
    };
    let plain = |folded: Result<Folded, Refused>| match folded {
        Ok(folded) => folded.state,
        Err(refused) => panic!("{name}: {refused}"),
    };
    match fold {
        Fold::Plain { op, .. } => plain(state.fold(op)),
        Fold::Precrease { op, extent, chosen } if *chosen => {
            plain(state.precrease_chosen(op, extent))
        }
        Fold::Precrease { op, extent, .. } => plain(state.precrease_extent(op, extent)),
        Fold::Reverse { op, choices } => match state.reverse_fold(op, choices) {
            Ok(ReverseOutcome::Landed(folded)) => folded.state,
            other => panic!("{name}: {other:?}"),
        },
        Fold::Crimp { op, choices } => match state.crimp_fold(op, choices) {
            Ok(CrimpOutcome::Landed(folded)) => folded.state,
            other => panic!("{name}: {other:?}"),
        },
        Fold::Tuck { op, choices } => match state.tuck_fold(op, choices) {
            Ok(TuckOutcome::Landed(folded)) => folded.state,
            other => panic!("{name}: {other:?}"),
        },
        Fold::Sink { op, choices } => sunk(state.sink(op, choices)),
        Fold::Unsink { op, choices } => sunk(state.unsink(op, choices)),
        Fold::Squash { op, choices } => turned(state.squash(op, choices)),
        Fold::Petal { op, choices } => turned(state.petal_fold(op, choices)),
        Fold::RabbitEar { op, choices } => turned(state.rabbit_ear(op, choices)),
        Fold::SwivelRays { op, choices } => turned(state.swivel(op, choices)),
        Fold::Swivel { op, choices } => turned(state.swivel_valley_mountain(op, choices)),
        Fold::SwivelPair { op, choices } => turned(state.swivel_pair(op, choices)),
        Fold::AdjustOrder { order } => {
            let ordered = reorder(state, order, &CompletionLimits::default());
            ordered.unwrap_or_else(|e| panic!("{name}: {e}"))
        }
    }
}

#[test]
fn every_fold_is_named_again() {
    for (number, (name, from, to)) in one_fold_each().into_iter().enumerate() {
        let step = checked(&from, &to);
        assert_eq!(named(&step), name, "case {number}");
        assert!(same_paper(&step.state, &to), "case {number}, {name}");
        assert!(step.start.is_none(), "case {number}, {name}");
    }
}

#[test]
fn a_tuck_goes_against_the_layer_next_to_it() {
    for front in [true, false] {
        let (from, to) = tucked_in_three(front);
        let Done::Folded(found) = checked(&from, &to).done else {
            panic!("no fold found");
        };
        let [found] = found.as_slice() else {
            panic!("{} folds", found.len());
        };
        let Fold::Tuck { op, .. } = &found.fold else {
            panic!("{}", name_of(&found.fold));
        };
        let between = 1.0 / 3.0..2.0 / 3.0;
        assert!(between.contains(&op.target[0]), "{:?}", op.target);
        assert!(op.additional_targets.is_empty());
    }
}

/// The pattern alone names the fold. What it leaves open is which paper held
/// still and from which side it is seen, and so whether a fold is a valley.
#[test]
fn a_fold_is_named_without_a_picture() {
    let either_way = |name: &str| name.replace("mountain", "valley");
    for (number, (name, from, to)) in one_fold_each().into_iter().enumerate() {
        let step = step_seen(&from, &to, &Picture::default());
        assert_eq!(either_way(&named(&step)), either_way(name), "case {number}");
    }
}

#[test]
fn several_folds_in_one_step_are_told_apart() {
    let square = cases::square();
    let left = valley(&square, x_eq(0.25), [0.1, 0.5]);
    let cupboard = valley(&left, x_eq(0.75), [0.9, 0.5]);
    assert_eq!(named(&checked(&square, &cupboard)), "valley + valley");
    assert_eq!(named(&checked(&cupboard, &square)), "unfold + unfold");

    let one_behind = mountain(&left, x_eq(0.75), [0.9, 0.5]);
    let step = checked(&square, &one_behind);
    assert!(["valley + mountain", "mountain + valley"].contains(&named(&step).as_str()));

    // One over the other. Four creases meet at a point then, as in a swivel,
    // but this is not how that is folded.
    assert_eq!(
        named(&checked(&square, &cases::small_square())),
        "valley + valley"
    );

    // A flap folded, and its tip back again.
    let flap = valley(&square, x_eq(0.35), [0.1, 0.5]);
    let tip = depth(x_eq(0.5), [0.6, 0.5], Direction::Valley, [0.6, 0.5], 1);
    let pleat = fold(&flap, &tip).state;
    assert_eq!(named(&checked(&square, &pleat)), "valley + valley");
}

/// Two flaps folded in one step, one over the other. Found the other way
/// round, the lower one would be tucked under the upper one; or the upper one
/// would be folded with all beneath it, and that folded back.
#[test]
fn flaps_over_one_another_are_folded_in_turn() {
    let square = cases::square();
    for [left, right] in [[0.3, 0.66], [0.4, 0.65], [0.25, 0.6], [0.4, 0.7]] {
        for (folded, name) in [
            (valley as fn(&State, Line, Point) -> State, "valley"),
            (mountain, "mountain"),
        ] {
            let left = |state: &State| folded(state, x_eq(left), [0.1, 0.5]);
            let right = |state: &State| folded(state, x_eq(right), [0.9, 0.5]);
            for both in [right(&left(&square)), left(&right(&square))] {
                let step = checked(&square, &both);
                assert_eq!(named(&step), format!("{name} + {name}"));
            }
        }
    }

    // Two corners beside one another, whose folds cross.
    let corner = |state: &State, is_right: bool| {
        let at = |x: f64, y: f64| [if is_right { 1.0 - x } else { x }, y];
        let line = through(at(0.7, 0.0), at(0.0, 0.7));
        valley(state, line, at(0.0, 0.0))
    };
    for first in [true, false] {
        let both = corner(&corner(&square, first), !first);
        assert_eq!(named(&checked(&square, &both)), "valley + valley");
    }
}

/// In half, in half again, and a corner of that: the fourfold corner is one
/// fold, not one for each layer.
#[test]
fn folds_through_all_layers_are_told_in_turn() {
    let square = cases::square();
    let half = valley(&square, y_eq(0.5), [0.5, 0.75]);
    let quarter = valley(&half, x_eq(0.5), [0.75, 0.25]);
    for [x, y] in [[0.0, 0.0], [0.5, 0.0], [0.0, 0.5], [0.5, 0.5]] {
        let line = through([0.25, y], [x, 0.25]);
        let corner = valley(&quarter, line, [x, y]);
        assert_eq!(
            named(&checked(&square, &corner)),
            "valley + valley + valley"
        );
        assert_eq!(
            named(&checked(&corner, &square)),
            "unfold + unfold + unfold"
        );
    }
}

/// Undoing one fold is said as that, not as the several others that would
/// lead there too.
#[test]
fn one_fold_undone_is_said_so() {
    let undone = |name: &str, (from, to): &(State, State)| {
        assert_eq!(named(&checked(to, from)), format!("undo {name}"));
    };
    let of = |route: cases::Route| {
        let first = route.steps.into_iter().next();
        first.map_or_else(|| unreachable!(), |(from, landed)| (from, landed.state))
    };
    undone("petal", &of(cases::bird_base(false)));
    undone("squash", &of(cases::preliminary(false)));
    undone("inside-reverse", &reversed(ReverseKind::Inside));
    undone("crimp", &crimped(ReverseKind::Inside, true));
}

/// A step's picture is turned as its author liked.
#[test]
fn a_step_is_seen_as_its_picture_shows_it() {
    let square = cases::square();
    let left = valley(&square, x_eq(0.25), [0.1, 0.5]);
    let cupboard = valley(&left, x_eq(0.75), [0.9, 0.5]);
    for turned in [
        cupboard.rotate(0.7),
        cupboard.turn_over(),
        cupboard.turn_over().rotate(-2.0),
    ] {
        // Said as it is from the side the step before was seen from.
        assert_eq!(named(&checked(&left, &turned)), "valley");
    }
    for (folded, name) in [(&cupboard, "valley"), (&cupboard.turn_over(), "mountain")] {
        let tip = if name == "valley" {
            Direction::Valley
        } else {
            Direction::Mountain
        };
        let to = fold(folded, &all(y_eq(0.3), [0.5, 0.1], tip)).state;
        assert_eq!(named(&checked(folded, &to)), name);
    }
}

/// How the model is turned from what a step starts from to its own picture, by
/// how the paper that holds still is seen: over, and by how many degrees.
fn turned(from: &State, step: &Step) -> (bool, f64) {
    turned_between(step.start.as_ref().unwrap_or(from), &step.state)
}

fn turned_between(from: &State, to: &State) -> (bool, f64) {
    let [was, is] = [from, to].map(|state| state.view().transform());
    let turn = is.after(&was.inverse());
    let [a, _, _, d, _, _] = turn.0;
    let degrees = d.atan2(a).to_degrees().round();
    (!turn.front_up(), degrees.rem_euclid(360.0))
}

const NOT_TURNED: (bool, f64) = (false, 0.0);

/// The preliminary base, with one flap petal folded, and with both: each with
/// its middle upright, so that turning it over leaves its outline as it was.
fn bird_base() -> [State; 3] {
    let upright = |state: &State| {
        let lean = std::f64::consts::FRAC_PI_4;
        state.rotate(if state.view().flipped { -lean } else { lean })
    };
    let route = cases::bird_base_points(false, false);
    let [(preliminary, petal), (_, bird)] = &route.steps[..] else {
        panic!("not two petal folds");
    };
    [preliminary, &petal.state, &bird.state].map(upright)
}

/// A base looks the same from both sides. Its pictures, each from the side its
/// author liked, do not turn it over: what one shows on the other side was
/// folded there.
#[test]
fn a_model_that_looks_the_same_is_not_turned_over() {
    let [preliminary, petal, bird] = &bird_base();
    let over = State::turn_over;
    for pictures in [
        [preliminary.clone(), petal.clone(), bird.clone()],
        [preliminary.clone(), over(petal), bird.clone()],
        [preliminary.clone(), over(petal), over(bird)],
        [over(preliminary), petal.clone(), over(bird)],
        [preliminary.clone(), petal.clone(), over(bird)],
    ] {
        let mut from = pictures[0].clone();
        for to in &pictures[1..] {
            let step = checked(&from, to);
            assert_eq!(named(&step), "petal");
            assert_eq!(turned(&from, &step), NOT_TURNED);
            from = step.state;
        }
    }
    let step = checked(bird, &over(bird));
    assert_eq!(
        (named(&step).as_str(), turned(bird, &step)),
        ("nothing", NOT_TURNED)
    );
}

/// A square is the same at every quarter turn, before it is folded and once it
/// is open again.
#[test]
fn a_sheet_that_looks_the_same_is_not_turned_round() {
    let square = cases::square();
    let off_middle = valley(&square, x_eq(0.4), [0.1, 0.5]);
    for quarters in 0..4 {
        let turn = f64::from(quarters) * std::f64::consts::FRAC_PI_2;
        for (from, to, name) in [
            (&square, &off_middle, "valley"),
            (&off_middle, &square, "unfold"),
        ] {
            let step = checked(from, &to.rotate(turn));
            assert_eq!(named(&step), name);
            assert_eq!(turned(from, &step), NOT_TURNED, "{name}, {quarters}");
        }
    }
    // Not at any other.
    let step = checked(&square, &off_middle.rotate(0.5));
    assert!(!turned(&square, &step).0 && turned(&square, &step).1 != 0.0);
}

/// Whoever folds along can tell, by a crease, a layer or the paper's edge.
#[test]
fn a_model_that_can_be_told_is_turned() {
    let square = cases::square();
    let marked = precrease(&square, &all(x_eq(0.3), [0.1, 0.5], Direction::Valley)).state;
    // One door over the other: the pattern is the same turned half round, and
    // which edge shows is not.
    let doors = valley(
        &valley(&square, x_eq(0.3), [0.1, 0.5]),
        x_eq(0.7),
        [0.9, 0.5],
    );
    let (_, reversed) = reversed(ReverseKind::Inside);
    for state in [&marked, &doors, &reversed] {
        let half_round = checked(state, &state.rotate(std::f64::consts::PI));
        assert_eq!(named(&half_round), "nothing");
        assert_eq!(turned(state, &half_round), (false, 180.0));
        assert!(turned(state, &checked(state, &state.turn_over())).0);
    }
}

/// Paper keeps a crease of every fold that was opened again. It gives a model
/// away on the side it shows on, and nowhere inside.
#[test]
fn a_crease_tells_where_it_shows() {
    let creased = |state: &State, line: Line, at: Point, layer: usize| {
        let stack = state.stack_at(at).unwrap_or_default();
        let place = state.isometry(stack[layer]).unwrap_or_default();
        let seed = Seed::Flaps {
            at: vec![place.inverse().apply(at)],
        };
        let op = all(line, at, Direction::Valley).with_seed(seed);
        let done = state.precrease_chosen(&op, &Extent::Whole);
        done.unwrap_or_else(|e| panic!("{e}")).state
    };

    // The outer two of the four layers show, one from each side.
    let [preliminary, _, _] = &bird_base();
    let across = at_angle([0.15, 0.15], 135.0);
    for (layer, shows) in [(0, true), (1, false), (3, true)] {
        let base = creased(preliminary, across, [0.1, 0.05], layer);
        for from in [&base, &base.turn_over()] {
            let step = checked(from, &from.turn_over());
            assert_eq!(named(&step), "nothing");
            assert_eq!(turned(from, &step).0, shows, "layer {layer}");
        }
    }

    // Four corners to the middle, one of them creased across its tip. From
    // the back, one quarter turn is like another.
    let quarter = std::f64::consts::FRAC_PI_2;
    let corners = [[0.0, 0.0], [1.0, 0.0], [1.0, 1.0], [0.0, 1.0]];
    let blintz = corners.iter().fold(cases::square(), |state, &[x, y]| {
        cases::valley(&state, [x, 0.5], [0.5, y], [x, y])
    });
    let front = creased(&blintz, at_angle([0.4, 0.4], 135.0), [0.45, 0.42], 0);
    let step = checked(&front, &front.rotate(quarter));
    assert_eq!(turned(&front, &step), (false, 90.0));
    let back = front.turn_over();
    let halved = valley(&back, x_eq(0.45), [0.3, 0.5]);
    let picture = Picture {
        before: Some(back.view()),
        ..picture_of(&halved.rotate(quarter))
    };
    let step = step_seen(&front, &halved, &picture);
    assert_eq!(turned(&front, &step), turned_between(&front, &back));
    // Said as it is from the front, where the step is told.
    assert_eq!(named(&step), "mountain");

    // Two doors with a gap between them. A crease along the edge of one is
    // no more than that edge.
    let doors = valley(
        &valley(&cases::square(), x_eq(0.2), [0.1, 0.5]),
        x_eq(0.8),
        [0.9, 0.5],
    );
    for (at, half_round) in [(0.4, 0.0), (0.45, 180.0)] {
        let doors = creased(&doors, x_eq(at), [0.5, 0.5], 0);
        let step = checked(&doors, &doors.rotate(std::f64::consts::PI));
        assert_eq!(turned(&doors, &step), (false, half_round), "{at}");
    }
}

/// What the diagram says of turning the model between two pictures is taken
/// from it, not guessed at.
#[test]
fn a_model_is_turned_as_the_diagram_says() {
    let told = |from: &State, to: &State, turned: &State| {
        let picture = Picture {
            before: Some(turned.view()),
            ..picture_of(to)
        };
        step_seen(from, to, &picture)
    };

    // The back of the sheet shows, once the corner is open. It did before as
    // well, on the corner.
    let square = cases::square();
    let corner = cases::valley(&square, [0.3, 0.0], [1.0, 0.7], [1.0, 0.0]);
    let open = square.turn_over();
    let is_held = |step: &Step, p: Point| {
        let place = |state: &State| state.isometry(face(state, p));
        place(&step.state) == place(&corner)
    };
    let guessed = checked(&corner, &open);
    assert!(is_held(&guessed, [0.95, 0.05]) && !is_held(&guessed, [0.5, 0.5]));
    let step = told(&corner, &open, &corner.turn_over());
    assert_eq!(named(&step), "unfold");
    assert!(is_held(&step, [0.5, 0.5]) && !is_held(&step, [0.95, 0.05]));
    assert!(turned(&corner, &step).0);

    // Turned over, a base looks as it did. The next fold is made on the side
    // that shows then, whichever its picture is drawn from.
    let [preliminary, petal, _] = &bird_base();
    let over = preliminary.turn_over();
    for to in [petal.clone(), petal.turn_over()] {
        let step = told(preliminary, &to, &over);
        assert_eq!(named(&step), "petal");
        assert!(turned(preliminary, &step).0);
    }
}

/// What a picture has as it was held still, if it is the smaller part, but not
/// by far; or if no fold explains it otherwise.
#[test]
fn paper_drawn_as_it_was_holds_still() {
    let square = cases::square();
    let hold = |step: &Step, p: Point| {
        let place = step.state.isometry(face(&step.state, p));
        place.is_some_and(|place| place.distance_on(&Isometry::IDENTITY, [p]) < 1e-9)
    };
    let most = valley(&square, x_eq(0.3), [0.9, 0.5]);
    let step = checked(&square, &most);
    assert!(hold(&step, [0.1, 0.5]) && !hold(&step, [0.9, 0.5]));
    let step = step_seen(&square, &most, &Picture::default());
    assert!(hold(&step, [0.9, 0.5]) && !hold(&step, [0.1, 0.5]));
    // Also when nobody can say what was folded.
    let limits = Limits {
        tries: 0,
        ..Limits::default()
    };
    let step = recognise(
        Some(&square),
        &pattern_of(&most),
        &picture_of(&most),
        &limits,
    )
    .unwrap();
    assert_eq!(named(&step), "unknown");
    assert!(hold(&step, [0.1, 0.5]) && !hold(&step, [0.9, 0.5]));

    // Nearly all of it swings away from under a corner that lies across the
    // line. Seen as that corner turned the other way, it is no fold.
    let corner = valley(&square, through([0.5, 0.0], [1.0, 0.5]), [0.9, 0.1]);
    let line = through([0.4, 0.0], [1.0, 0.6]);
    let sheet = depth(line, [0.2, 0.8], Direction::Mountain, [0.2, 0.8], 1);
    let step = checked(&corner, &fold(&corner, &sheet).state);
    assert_eq!(named(&step), "mountain");
    assert!(hold(&step, [0.55, 0.12]) && !hold(&step, [0.2, 0.8]));

    // Folded behind, a flap is drawn as it was once the model is turned over.
    // Nobody swings the whole model round it.
    let flap = mountain(&square, x_eq(0.9), [0.95, 0.5]);
    let step = checked(&square, &flap.turn_over());
    assert_eq!(
        (named(&step).as_str(), turned(&square, &step).0),
        ("mountain", true)
    );
    assert!(hold(&step, [0.1, 0.5]) && !hold(&step, [0.95, 0.5]));
}

/// Woven paper has no first face and no last, so no levels say how it lies.
/// What was painted does.
#[test]
fn what_shows_is_read_from_what_is_painted() {
    let (before, after) = woven_ring();
    let woven = picture_of(&after);
    for level in [0, 1] {
        let mut picture = woven.clone();
        for (number, face) in (0..).zip(&mut picture.faces) {
            face.level = level * number;
        }
        let step = step_seen(&before, &after, &picture);
        assert_eq!(named(&step), "tuck");
        assert!(same_paper(&step.state, &after));
    }
}

/// A picture can keep only the parts of its faces that show. What those lie on
/// says as much.
#[test]
fn what_shows_is_read_from_what_its_parts_lie_on() {
    let (before, after) = woven_ring();
    let cases = one_fold_each().into_iter().chain([("tuck", before, after)]);
    for (number, (name, from, to)) in cases.enumerate() {
        let step = checked_seen(&from, &to, &cut_up(&to));
        assert_eq!(named(&step), name, "case {number}");
        assert!(same_paper(&step.state, &to), "case {number}, {name}");
    }
}

/// Pictures are kept rounded, so where a crease cuts two layers into pieces,
/// one of them can end a little before it and the other a little past it. Which
/// lies over which is read beside the crease.
#[test]
fn what_shows_is_not_read_where_a_piece_ends() {
    let flap = valley(
        &creased(&cases::square(), [y_eq(0.7)]),
        x_eq(0.3),
        [0.1, 0.5],
    );
    // What is seen of the flap has its middle on the crease now, and its two
    // pieces are painted apart: the lower ones lie two layers deeper.
    let folded = valley(&flap, y_eq(0.2), [0.5, 0.1]);
    let mut picture = picture_of(&folded);
    for piece in &mut picture.painted {
        let is_of_flap = piece.iter().all(|p| p[0] < 0.31);
        for corner in piece.iter_mut().filter(|p| (p[1] - 0.7).abs() < 1e-9) {
            corner[1] += if is_of_flap { 2e-5 } else { -2e-5 };
        }
    }
    assert_eq!(named(&checked_seen(&flap, &folded, &picture)), "valley");
}

/// Two flaps on the back of the sheet. The front does not say which is over
/// the other; the next step shows it, and folds the one it found on top.
#[test]
fn layers_a_picture_hid_are_put_as_the_next_step_shows_them() {
    let [right_last, left_last] = two_flaps(&cases::square(), mountain);
    let tip = PlainFold::new(x_eq(0.4), side(&x_eq(0.4), [0.3, 0.5]), Direction::Valley);
    let tip = tip.with_seed(Seed::Flaps {
        at: vec![[0.95, 0.5]],
    });
    let after = fold(&right_last.turn_over(), &tip).state;
    for (from, guessed_wrong) in [(&right_last, false), (&left_last, true)] {
        let step = checked(from, &after);
        assert_eq!(step.start.is_some(), guessed_wrong);
        let start = step.start.as_ref().unwrap_or(from);
        assert!(same_paper(start, &right_last));
        assert_eq!(named(&step), "mountain");
    }
}

/// The folds found say how the layers lie, also where that takes too long to
/// work out from the pattern alone.
#[test]
fn folds_are_told_where_the_layers_take_too_long() {
    let mut limits = Limits::default();
    limits.orders.max_nodes = Some(0);
    let square = cases::square();
    for flaps in two_flaps(&square, valley) {
        let pattern = pattern_of(&flaps);
        let step = recognise(Some(&square), &pattern, &Picture::default(), &limits);
        let step = step.unwrap_or_else(|e| panic!("{e}"));
        assert_eq!(named(&step), "valley + valley");
    }
}

/// So are they by a step that only shows them: the model turned over, or two
/// flaps inside it that are open to view once it is unfolded.
#[test]
fn layers_a_picture_hid_are_put_as_they_come_to_show() {
    let half = |flaps: &State| valley(flaps, y_eq(0.5), [0.5, 0.75]);
    let square = cases::square();
    let [behind, inside] = [mountain, valley].map(|folded| two_flaps(&square, folded));
    for (are, guessed) in [(0, 0), (0, 1), (1, 0), (1, 1)] {
        let over = checked(&behind[guessed], &behind[are].turn_over());
        let open = checked(&half(&inside[guessed]), &inside[are]);
        assert_eq!([named(&over), named(&open)], ["nothing", "unfold"]);
        for (step, start) in [(over, &behind[are]), (open, &half(&inside[are]))] {
            assert_eq!(step.start.is_some(), are != guessed);
            assert!(step.start.is_none_or(|put| same_paper(&put, start)));
        }
    }
}

/// Of more orders than are listed too, those are looked at that have what
/// comes to show as it does.
#[test]
fn layers_are_put_right_among_any_number_of_orders() {
    let mut limits = Limits::default();
    limits.orders.per_component = 1;
    let [one, other] = &two_flaps(&cases::square(), mountain);
    for (from, to) in [(one, other), (other, one)] {
        let to = to.turn_over();
        let step = recognise(Some(from), &pattern_of(&to), &picture_of(&to), &limits);
        let step = step.unwrap_or_else(|e| panic!("{e}"));
        assert_eq!(named(&step), "nothing");
        assert!(looks_like(&step.state, &to, step.laid));
    }
}

/// Two pictures can contradict one another: the next has the other of two flaps
/// on top, and no fold took it there. The step says so, and what it folds or
/// undoes besides is found all the same.
#[test]
fn layers_that_showed_are_put_otherwise_by_a_step_of_their_own() {
    let half = valley(&cases::square(), y_eq(0.5), [0.5, 0.75]);
    let corner = through([0.0, 0.3], [0.2, 0.5]);
    let reversed = ReverseFold {
        line: corner,
        side: side(&corner, [0.01, 0.49]),
        anchor: Seed::All,
        kind: ReverseKind::Inside,
    };
    let reversed = match half.reverse_fold(&reversed, &ReverseChoices::default()) {
        Ok(ReverseOutcome::Landed(folded)) => folded.state,
        other => panic!("{other:?}"),
    };
    let [right_last, left_last] = two_flaps(&half, valley);
    let [reversed_right_last, reversed_left_last] = two_flaps(&reversed, valley);
    let short = mountain(&right_last, y_eq(0.1), [0.5, 0.05]);
    for (from, to, name) in [
        (&left_last, &left_last, "nothing"),
        (&left_last, &right_last, "adjust-order"),
        (&left_last, &short, "adjust-order + mountain"),
        (
            &left_last,
            &reversed_right_last,
            "adjust-order + inside-reverse",
        ),
        (
            &reversed_left_last,
            &right_last,
            "undo adjust-order + inside-reverse",
        ),
    ] {
        let step = checked(from, to);
        assert_eq!(named(&step), name);
        assert!(step.start.is_none(), "{name}");
    }
}

/// The layers of a picture are drawn a little apart, so that some peek out
/// from under what hides them. How those lie is a guess, right or wrong.
#[test]
fn what_peeks_out_is_a_guess() {
    let [flaps, _] = two_flaps(&cases::square(), mountain);
    let mut picture = cut_up(&flaps);
    let shows = |row: usize| picture.over.iter().any(|&[upper, _]| upper == row);
    // From behind, the one flap lies on the other the other way round.
    let mut wrong = cut_up(&flaps.turn_over()).over;
    wrong.retain(|&[_, lower]| !shows(lower));
    assert!(!wrong.is_empty());
    picture.over.extend(wrong);
    let step = checked_seen(&flaps, &flaps, &picture);
    assert_eq!(named(&step), "nothing");
    assert!(step.start.is_none());
}

/// A picture of other paper than its crease pattern folds to: a flap behind,
/// where the pattern has it in front.
#[test]
fn a_picture_that_contradicts_its_pattern_is_refused() {
    let square = cases::square();
    let [front, behind] = [valley, mountain].map(|fold| fold(&square, x_eq(0.3), [0.1, 0.5]));
    let drawn = pattern_of(&front);
    for picture in [picture_of(&behind), cut_up(&behind)] {
        for from in [None, Some(&square)] {
            let refused = recognise(from, &drawn, &picture, &Limits::default()).err();
            assert_eq!(refused.map(|e| e.code()), Some("import_no_order"));
        }
    }
}

#[test]
fn new_creases_are_the_precreases_that_leave_them() {
    let square = cases::square();
    let middle = all(x_eq(0.5), [0.75, 0.5], Direction::Valley);
    let extent_of = |step: &Step| match &step.done {
        Done::Creased(found) => match &found[0].fold {
            Fold::Precrease { extent, chosen, .. } => (*extent, *chosen),
            other => panic!("{other:?}"),
        },
        other => panic!("{other:?}"),
    };

    let one = precrease(&square, &middle).state;
    let step = checked(&square, &one);
    assert_eq!(named(&step), "precrease");
    assert_eq!(extent_of(&step), (Extent::Whole, false));

    let across = all(y_eq(0.5), [0.5, 0.75], Direction::Mountain);
    let both = precrease(&one, &across).state;
    assert_eq!(named(&checked(&square, &both)), "precrease + precrease");

    let segment = Extent::Segment {
        from: [0.5, 0.3],
        to: [0.5, 0.6],
    };
    let part = square.precrease_extent(&middle, &segment);
    let part = part.unwrap_or_else(|e| panic!("{e}")).state;
    let (extent, chosen) = extent_of(&checked(&square, &part));
    let Extent::Segment { from, to } = extent else {
        panic!("{extent:?}");
    };
    assert!(!chosen && close(from, [0.5, 0.3]) && close(to, [0.5, 0.6]));

    let line = all(x_eq(0.25), [0.1, 0.5], Direction::Valley);
    let whole = precrease(&book(), &line).state;
    assert_eq!(extent_of(&checked(&book(), &whole)), (Extent::Whole, false));
}

/// A crease in some of the layers is that of a flap folded by itself and back,
/// toward whichever side it is free. Only one in a layer that is joined to
/// others on either side of it is said to be in layers chosen.
#[test]
fn a_crease_in_a_flap_is_that_flap_folded() {
    let creased = |state: &State, line: Line, layer: Point| {
        let (op, chosen) = told_creased(state, line, layer);
        (op.direction, chosen)
    };
    let quarter = x_eq(0.25);
    let [front, back] = [[0.9, 0.5], [0.1, 0.5]];
    assert_eq!(creased(&book(), quarter, front), (Direction::Valley, false));
    assert_eq!(
        creased(&book(), quarter, back),
        (Direction::Mountain, false)
    );
    // Near where a flap is joined it is its tip that is folded back, though
    // there is more paper on that side.
    let flap = figures::valley(&cases::square(), x_eq(0.4), [0.1, 0.5]);
    assert_eq!(
        creased(&flap, x_eq(0.5), [0.1, 0.5]),
        (Direction::Valley, false)
    );

    // Three layers in a strip, the middle one joined to the others at its two sides.
    let thirds = [(2.0, [0.9, 0.5]), (1.0, [0.1, 0.5])];
    let letter = thirds.iter().fold(cases::square(), |state, &(k, toward)| {
        figures::valley(&state, x_eq(k / 3.0), toward)
    });
    let middle = creased(&letter, x_eq(0.5), [0.45, 0.5]);
    assert_eq!(middle, (Direction::Valley, true));
}

/// What a step that creases only the layer at `layer` along `line` is told as:
/// its precrease, and whether through chosen layers.
fn told_creased(state: &State, line: Line, layer: Point) -> (PlainFold, bool) {
    let toward = state.image_of(layer).unwrap_or(layer);
    let op = all(line, toward, Direction::Valley).with_seed(Seed::Flaps { at: vec![layer] });
    let folded = state.precrease_chosen(&op, &Extent::Whole);
    let folded = folded.unwrap_or_else(|e| panic!("{e}")).state;
    let Done::Creased(found) = checked(state, &folded).done else {
        panic!("not creased");
    };
    match &found[..] {
        [
            Found {
                fold: Fold::Precrease { op, chosen, .. },
                ..
            },
        ] => (op.clone(), *chosen),
        other => panic!("{other:?}"),
    }
}

/// With a strip folded behind the edge that is creased, or in front of it, the
/// one flap that has the crease and no other is all the rest of the model. It
/// is the edge that was turned over, the way that it goes.
#[test]
fn most_of_a_model_is_not_turned_over_a_strip_of_it() {
    let square = cases::square();
    let near = x_eq(0.15);
    for (strip, goes) in [
        (
            figures::mountain(&square, x_eq(0.1), [0.05, 0.5]),
            Direction::Valley,
        ),
        (
            figures::valley(&square, x_eq(0.1), [0.05, 0.5]),
            Direction::Mountain,
        ),
    ] {
        let (op, chosen) = told_creased(&strip, near, [0.6, 0.5]);
        assert_eq!((op.direction, chosen), (goes, true));
        assert_eq!(op.side, side(&op.line, [0.1, 0.5]));
    }
}

/// A picture can show that a crease was folded behind: the same side of the
/// line goes the other way then, seen from wherever the picture is. A flap
/// that is only free to go one way goes that way.
#[test]
fn a_crease_is_folded_behind_where_the_picture_says_so() {
    let ways = |from: &State, to: &State, behind: &dyn Fn(&ImportSegment) -> bool| {
        let pattern = pattern_of(to);
        let picture = Picture {
            behind: lines_of(&pattern, |line| is_crease(line) && behind(line)),
            ..picture_of(to)
        };
        let step = checked_seen(from, to, &picture);
        let Done::Creased(found) = &step.done else {
            panic!("{}", named(&step));
        };
        let ways = found.iter().map(|found| match &found.fold {
            Fold::Precrease { op, chosen, .. } => (op.side, op.direction, *chosen),
            other => panic!("{other:?}"),
        });
        ways.collect::<Vec<_>>()
    };
    let near = all(x_eq(0.25), [0.1, 0.5], Direction::Valley);
    for sheet in [cases::square(), cases::square().turn_over(), book()] {
        let creased = precrease(&sheet, &near).state;
        let [front, back] = [false, true].map(|behind| ways(&sheet, &creased, &|_| behind));
        let [(side, Direction::Valley, false)] = front[..] else {
            panic!("{front:?}");
        };
        assert_eq!(back, [(side, Direction::Mountain, false)]);
    }

    for (layer, way) in [
        ([0.9, 0.5], Direction::Valley),
        ([0.1, 0.5], Direction::Mountain),
    ] {
        let flap = near.clone().with_seed(Seed::Flaps { at: vec![layer] });
        let creased = book().precrease_chosen(&flap, &Extent::Whole);
        let creased = creased.unwrap_or_else(|e| panic!("{e}")).state;
        for behind in [false, true] {
            let told = ways(&book(), &creased, &|_| behind);
            assert!(
                matches!(told[..], [(_, told, _)] if told == way),
                "{told:?}"
            );
        }
    }

    // A sheet creased one way through the middle, and then the other, but
    // drawn a quarter round. Nobody could tell, so the new crease is the one
    // that lies across there.
    let upright = |line: &ImportSegment| close([line.from[0], 0.0], [line.to[0], 0.0]);
    let once = precrease(
        &cases::square(),
        &all(x_eq(0.5), [0.1, 0.5], Direction::Valley),
    );
    let twice = precrease(&once.state, &all(y_eq(0.5), [0.5, 0.1], Direction::Valley));
    let drawn = twice.state.rotate(std::f64::consts::FRAC_PI_2);
    for (behind, way) in [(true, Direction::Mountain), (false, Direction::Valley)] {
        let told = ways(&once.state, &drawn, &|line| upright(line) == behind);
        assert!(
            matches!(told[..], [(_, told, _)] if told == way),
            "{told:?}"
        );
    }
}

/// Creases drawn in all at once, a grid, are not the work of one step. That
/// there are some is all that is said.
#[test]
fn a_grid_drawn_in_is_not_so_many_precreases() {
    let square = cases::square();
    let lines = 1..=Limits::default().folds + 1;
    let ninths = lines.map(|k| x_eq(k as f64 / 9.0));
    let grid = ninths.fold(square.clone(), |state, line| {
        precrease(&state, &all(line, [0.99, 0.5], Direction::Valley)).state
    });
    let step = checked(&square, &grid);
    assert_eq!(named(&step), "creases");
    assert_eq!(step.state.crease_marks().len(), 8);
    assert_eq!(named(&checked(&grid, &grid)), "nothing");
}

/// A base folded all at once is none of the engine's folds. It says so, and
/// the next step is still read after the paper as the pattern has it.
#[test]
fn a_step_that_is_no_fold_is_unknown() {
    let square = cases::square();
    let bird = cases::bird_base(false);
    let step = checked(&square, bird.last());
    assert_eq!(named(&step), "unknown");
    assert_eq!(turned(&square, &step), NOT_TURNED);
}

/// The step to `to`, its crease pattern drawn on a page, with y down.
fn step_drawn(from: &State, to: &State, place: impl Fn(Point) -> Point) -> Step {
    told_drawn(from, pattern_of(to), picture_of(to), place)
}

fn told_drawn(
    from: &State,
    mut pattern: CreasePatternInput,
    mut picture: Picture,
    place: impl Fn(Point) -> Point,
) -> Step {
    pattern.space = ImportSpace::Model;
    for segment in &mut pattern.segments {
        segment.from = place(segment.from);
        segment.to = place(segment.to);
    }
    // The page's x axis runs another way over paper that is drawn turned.
    let [middle, right] = [[0.0, 0.0], [1.0, 0.0]].map(&place);
    let turned = (middle[1] - right[1]).atan2(right[0] - middle[0]);
    for face in &mut picture.faces {
        face.at = place(face.at);
        face.turn += if face.front { -turned } else { turned };
    }
    for p in picture.painted.iter_mut().flatten() {
        *p = place(*p);
    }
    let step = told(Some(from), &pattern, &picture);
    let laid = Isometry(step.laid);
    for p in [[0.0, 0.0], [0.3, 0.1], [0.7, 0.4]] {
        assert!(close(laid.apply(place(p)), p), "{p:?} at {:?}", laid);
    }
    step
}

/// A crease pattern drawn anywhere on the page, at any size.
#[test]
fn a_pattern_is_read_wherever_it_is_drawn() {
    let (from, to) = reversed(ReverseKind::Inside);
    let step = step_drawn(&from, &to, |[x, y]| [x * 400.0 - 150.0, 90.0 - y * 400.0]);
    assert_eq!(named(&step), "inside-reverse");
    assert!(same_paper(&step.state, &to));
}

/// A long sheet drawn standing up is the same sheet.
#[test]
fn a_pattern_drawn_the_other_way_up_is_read_as_the_sheet_lies() {
    let sheet = long_sheet();
    let to = valley(&sheet, x_eq(0.3), [0.1, 0.5]);
    let step = step_drawn(&sheet, &to, |[x, y]| [y * 400.0, x * 400.0]);
    assert_eq!(named(&step), "valley");
}

fn long_sheet() -> State {
    let sheet = Sheet::rectangle(1.0, 0.6).map(|sheet| State::flat(sheet, StartSide::Front));
    let Ok(Ok(sheet)) = sheet else {
        panic!("{sheet:?}");
    };
    sheet
}

/// `state` with a crease through all of it along each line.
fn creased(state: &State, lines: impl IntoIterator<Item = Line>) -> State {
    lines.into_iter().fold(state.clone(), |state, line| {
        precrease(&state, &all(line, [0.99, 0.59], Direction::Valley)).state
    })
}

/// Somebody can go on with a copy of the pattern that is turned round. The
/// creases of the paper are all in it, and not one where it was.
#[test]
fn a_pattern_drawn_turned_round_lies_as_its_creases_do() {
    let lines = [x_eq(0.15), x_eq(0.3), y_eq(0.1), y_eq(0.22)];
    for sheet in [cases::square(), long_sheet()] {
        let from = creased(&sheet, lines);
        let to = valley(&from, x_eq(0.3), [0.1, 0.5]);
        for quarters in 0..4 {
            let place = |p: Point| {
                let turn = |[x, y]: Point, _| [-y, x];
                let [x, y] = (0..quarters).fold(p, turn);
                [x * 400.0, -y * 400.0]
            };
            let step = step_drawn(&from, &to, place);
            assert_eq!(named(&step), "valley", "{quarters}");
            assert!(looks_like(&step.state, &to, Isometry::IDENTITY.0));

            // Open, that fold only drawn on it.
            let pattern = pattern_of(&to);
            let open = open_with(&from, &pattern);
            let step = told_drawn(&from, pattern, open, place);
            assert_eq!(named(&step), "nothing");
            assert!(looks_like(&step.state, &from, Isometry::IDENTITY.0));
            let marks = step.state.crease_marks();
            let is_on = |line: &Line, p| line.distance_to_point(p) < 1e-9;
            let is_there = |line| marks.iter().any(|m| is_on(line, m.a) && is_on(line, m.b));
            assert!(marks.len() == lines.len() && lines.iter().all(is_there));
        }
    }
}

/// It takes some creases, and most of them: folds can have been opened, left
/// out of the pattern, and then made the other way.
#[test]
fn a_few_creases_do_not_say_that_a_pattern_is_drawn_turned() {
    // It has a cross either way round, which cuts every other crease in two.
    let square = creased(&cases::square(), [x_eq(0.5), y_eq(0.5)]);
    let lines = [0.15, 0.3, 0.42, 0.55];
    for (had, has, is_turned) in [(4, 4, true), (3, 3, false), (4, 2, false)] {
        let from = creased(&square, lines[..had].iter().map(|&c| x_eq(c)));
        let to = creased(&square, lines[..has].iter().map(|&c| y_eq(c)));
        let [a, b, _, d, e, _] = step(&from, &to).laid;
        let turn = if is_turned {
            [0.0, 1.0, -1.0, 0.0]
        } else {
            [1.0, 0.0, 0.0, 1.0]
        };
        let same = [a, b, d, e]
            .iter()
            .zip(turn)
            .all(|(k, l)| (k - l).abs() < 1e-9);
        assert!(same, "{has} of {had}: {:?}", [a, b, d, e]);
    }
}

#[test]
fn a_first_step_is_folded_as_its_picture_shows() {
    let [near, far] = [Direction::Valley, Direction::Mountain]
        .map(|direction| fold(&book(), &all(y_eq(0.4), [0.2, 0.1], direction)).state);
    for to in [near, far.turn_over().rotate(1.0)] {
        let step = told(None, &pattern_of(&to), &picture_of(&to));
        assert_eq!(named(&step), "nothing");
        assert!(same_paper(&step.state, &to));
    }
    let other = State::flat(
        Sheet::rectangle(1.0, 0.6).unwrap_or_else(|e| panic!("{e}")),
        StartSide::Front,
    );
    let other = pattern_of(&other.unwrap_or_else(|e| panic!("{e}")));
    let no_picture = Picture::default();
    let refused = recognise(Some(&book()), &other, &no_picture, &Limits::default()).err();
    assert_eq!(refused.map(|e| e.code()), Some("import_shape_mismatch"));
}

fn lines_of(pattern: &CreasePatternInput, which: impl Fn(&ImportSegment) -> bool) -> Vec<usize> {
    let segments = &pattern.segments;
    (0..segments.len())
        .filter(|&k| which(&segments[k]))
        .collect()
}

fn is_crease(line: &ImportSegment) -> bool {
    matches!(line.kind, ImportKind::CreaseMark { .. })
}

/// A picture of `state` with those lines of `pattern` still to be made.
fn yet_to_make(
    state: &State,
    pattern: &CreasePatternInput,
    lines: impl Fn(&ImportSegment) -> bool,
) -> Picture {
    Picture {
        to_make: lines_of(pattern, lines),
        ..picture_of(state)
    }
}

/// A picture of the sheet, the folds of `pattern` only drawn on it.
fn open_with(sheet: &State, pattern: &CreasePatternInput) -> Picture {
    yet_to_make(sheet, pattern, |line| {
        matches!(line.kind, ImportKind::Mountain | ImportKind::Valley)
    })
}

/// A step can be drawn with the creases there already that it is told to
/// make. The paper has them only once they are made.
#[test]
fn creases_a_step_is_yet_to_make_are_not_there() {
    let [square, book] = [cases::square(), book()];
    let along = |c| all(y_eq(c), [0.25, 0.1], Direction::Valley);
    let creased = precrease(&book, &along(0.3)).state;
    let pattern = pattern_of(&creased);
    let picture = yet_to_make(&creased, &pattern, is_crease);
    assert_eq!(picture.to_make.len(), 2);
    for (from, done) in [
        (None, "nothing"),
        (Some(&book), "nothing"),
        (Some(&square), "valley"),
    ] {
        let step = told(from, &pattern, &picture);
        assert_eq!(named(&step), done);
        assert!(same_paper(&step.state, &book));
        // What the step does itself is told to the next: they are folded and
        // unfolded, or the paper is folded there, which makes them too.
        assert_eq!(named(&checked(&step.state, &creased)), "precrease");
        let folded = fold(&creased, &along(0.3)).state;
        assert_eq!(named(&checked(&step.state, &folded)), "valley");
    }

    // One that the paper had stays, whatever is drawn along it.
    let twice = precrease(&creased, &along(0.6)).state;
    let pattern = pattern_of(&twice);
    let all_of_them = yet_to_make(&twice, &pattern, is_crease);
    assert_eq!(all_of_them.to_make.len(), 4);
    let step = told(Some(&creased), &pattern, &all_of_them);
    assert_eq!(named(&step), "nothing");
    assert!(same_paper(&step.state, &creased));
    // And one that is not to be made was made before.
    let upper = |line: &ImportSegment| is_crease(line) && (line.from[1] - 0.6).abs() < 1e-9;
    let upper = yet_to_make(&twice, &pattern, upper);
    assert_eq!(upper.to_make.len(), 2);
    let step = told(Some(&book), &pattern, &upper);
    assert_eq!(named(&step), "precrease");
    assert!(same_paper(&step.state, &creased));
}

/// A step can show the sheet open, with the folds that come next drawn on it.
/// The paper has only the creases it had.
#[test]
fn folds_drawn_on_an_open_sheet_are_still_to_be_made() {
    let square = cases::square();
    let book = book();
    let drawn_on = |sheet: &State, from: Option<&State>, folds: &State| {
        let pattern = pattern_of(folds);
        told(from, &pattern, &open_with(sheet, &pattern))
    };
    let marks = |step: &Step| -> Vec<[Point; 2]> {
        let marks = step.state.crease_marks().iter();
        assert!(step.state.faces().len() == 1);
        marks.map(|mark| [mark.a, mark.b]).collect()
    };
    for from in [None, Some(&square)] {
        let step = drawn_on(&square, from, &book);
        assert_eq!(named(&step), "nothing");
        assert!(marks(&step).is_empty());
        assert_eq!(named(&checked(&step.state, &book)), "valley");
    }

    // Where it is creased already, it stays so: there, and no further.
    let middle = all(x_eq(0.5), [0.75, 0.5], Direction::Valley);
    let whole = precrease(&square, &middle).state;
    let pinch = Extent::Segment {
        from: [0.5, 0.3],
        to: [0.5, 0.6],
    };
    let pinched = square.precrease_extent(&middle, &pinch);
    let pinched = pinched.unwrap_or_else(|e| panic!("{e}")).state;
    for (from, [bottom, top]) in [(&whole, [0.0, 1.0]), (&pinched, [0.3, 0.6])] {
        let step = drawn_on(&square, Some(from), &book);
        assert_eq!(named(&step), "nothing");
        let [[a, b]] = marks(&step)[..] else {
            panic!("{:?}", marks(&step));
        };
        let [low, high] = if a[1] < b[1] { [a, b] } else { [b, a] };
        assert!(close(low, [0.5, bottom]) && close(high, [0.5, top]));
        assert_eq!(named(&checked(&step.state, &book)), "valley");
    }

    // Opened again, turned over, and to be folded another way.
    let cupboard = valley(
        &valley(&whole, x_eq(0.25), [0.1, 0.5]),
        x_eq(0.75),
        [0.9, 0.5],
    );
    let step = drawn_on(&square.turn_over(), Some(&book), &cupboard);
    assert_eq!(named(&step), "unfold");
    assert_eq!(marks(&step).len(), 1);
    assert_eq!(step.state.seen_front_up(step.state.root()), Some(false));
    assert_eq!(
        named(&checked(&step.state, &cupboard.turn_over())),
        "mountain + mountain"
    );
}

/// A fold landed again leaves what it was found to leave, however its faces
/// are numbered.
#[test]
fn the_paper_a_fold_left_is_known_again() {
    let square = cases::square();
    let sides = [(x_eq(0.25), [0.1, 0.5]), (x_eq(0.75), [0.9, 0.5])];
    let [left, right] = sides;
    let cupboard = |[first, second]: [(Line, Point); 2]| {
        valley(&valley(&square, first.0, first.1), second.0, second.1)
    };
    let [one, other] = [cupboard([left, right]), cupboard([right, left])];
    assert_ne!(one.parts(), other.parts());
    let Done::Folded(found) = checked(&square, &one).done else {
        panic!("not folded");
    };
    let last = &found[1];
    assert!(last.leaves(&one) && last.leaves(&other));
    let first = valley(&square, left.0, left.1);
    let otherwise = [
        // Behind, a crease more, and a fold less.
        mountain(&first, right.0, right.1),
        precrease(&one, &all(y_eq(0.5), [0.5, 0.75], Direction::Valley)).state,
        first,
    ];
    assert!(otherwise.iter().all(|state| !last.leaves(state)));
}

/// Over drawn steps: whatever is said to have been done, made again leads to
/// the pattern. A plain fold is always found, and most of the others are.
#[test]
fn what_is_found_leads_to_the_pattern() {
    let mut counts: BTreeMap<&str, [usize; 2]> = BTreeMap::new();
    for (fold, from, to) in drawn_steps(0..60) {
        let step = checked(&from, &to);
        let is_found = matches!(step.done, Done::Folded(_) | Done::Undone(_));
        assert!(is_found || fold != "plain", "it is {}", named(&step));
        let [found, drawn] = counts.entry(fold).or_default();
        *found += usize::from(is_found);
        *drawn += 1;
    }
    assert_eq!(counts.len(), 4, "{counts:?}");
    let most = counts.values().all(|[found, drawn]| 2 * found > *drawn);
    assert!(most, "{counts:?}");
}

/// The steps of a diagram are told one after another, each from the paper as
/// it was told of the one before, which had to guess at what that hid.
#[test]
fn steps_are_told_one_after_another() {
    let mut guessed_wrong = 0;
    for seed in 0..60 {
        let mut before: Option<State> = None;
        for drawn in drawn_diagram(seed) {
            let picture = picture_of_what_shows(&drawn);
            let step = match &before {
                Some(before) => checked_seen(before, &drawn, &picture),
                None => told(None, &pattern_of(&drawn), &picture),
            };
            assert!(looks_like(&step.state, &drawn, step.laid), "seed {seed}");
            let had = before.as_ref().zip(step.start.as_ref());
            guessed_wrong += usize::from(had.is_some_and(|(had, start)| !same_paper(had, start)));
            before = Some(step.state);
        }
    }
    assert!(guessed_wrong > 0);
}

/// Any two states of one sheet, however far apart.
#[test]
fn steps_far_apart_hold_too() {
    let mut told: Vec<bool> = Vec::new();
    for seed in 0..12 {
        let Ok(mut sequence) = Sequence::new(seed, 6, 60) else {
            continue;
        };
        let first = sequence.state().clone();
        while sequence.next().is_some() {}
        let last = sequence.state();
        for step in [checked(&first, last), checked(last, &first)] {
            told.push(!matches!(step.done, Done::Unknown));
        }
    }
    let known = told.iter().filter(|&&is_told| is_told).count();
    assert!(2 * known > told.len(), "{known} of {}", told.len());
}
