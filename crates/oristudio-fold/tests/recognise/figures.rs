//! What the recogniser's tests fold. Shared by `tests/recognise.rs` and by
//! `oristudio-fold-wasm`'s test of the same name (through `#[path]`), which
//! lands each fold found as a step.

#![allow(dead_code)]

use std::ops::Range;

use oristudio_fold::random::{self, Rng};
use oristudio_fold::*;
use oristudio_geometry::Line;

use super::support::*;
use super::{cases, sinks};

pub fn valley(state: &State, line: Line, toward: Point) -> State {
    fold(state, &all(line, toward, Direction::Valley)).state
}

pub fn mountain(state: &State, line: Line, toward: Point) -> State {
    fold(state, &all(line, toward, Direction::Mountain)).state
}

/// The right half folded over the left.
pub fn book() -> State {
    valley(&cases::square(), x_eq(0.5), [0.75, 0.5])
}

/// Two flaps folded in from the sides, one over the other: the right one last,
/// and the left one.
pub fn two_flaps(on: &State, folded: fn(&State, Line, Point) -> State) -> [State; 2] {
    let left = |state: &State| folded(state, x_eq(0.3), [0.1, 0.25]);
    let right = |state: &State| folded(state, x_eq(0.66), [0.9, 0.25]);
    [right(&left(on)), left(&right(on))]
}

/// A reverse fold of the tip of the square folded along its diagonal, on a
/// line that reverses that way.
pub fn reversed(kind: ReverseKind) -> (State, State) {
    let triangle = cases::valley(&cases::square(), [1.0, 0.0], [0.0, 1.0], [0.0, 0.0]);
    let up = match kind {
        ReverseKind::Inside => 0.3,
        ReverseKind::Outside => 0.8,
    };
    let line = through([0.7, 0.3], [1.0, up]);
    let op = ReverseFold {
        line,
        side: side(&line, [0.95, 0.2]),
        anchor: Seed::All,
        kind,
    };
    match triangle.reverse_fold(&op, &ReverseChoices::default()) {
        Ok(ReverseOutcome::Landed(folded)) => (triangle, folded.state),
        other => panic!("{other:?}"),
    }
}

/// A crimp of the same tip: two reverse folds on lines that spread from one
/// point of its folded edge, or that run beside one another.
pub fn crimped(kind: ReverseKind, spread: bool) -> (State, State) {
    let triangle = cases::valley(&cases::square(), [1.0, 0.0], [0.0, 1.0], [0.0, 0.0]);
    let foot = [0.7, 0.3];
    let first = at_angle(foot, 45.0);
    let second = if spread {
        at_angle(foot, 25.0)
    } else {
        at_angle([0.75, 0.25], 45.0)
    };
    let op = CrimpFold {
        first,
        second,
        side: side(&first, [0.95, 0.05]),
        anchor: Seed::All,
        kind,
    };
    match triangle.crimp_fold(&op, &ReverseChoices::default()) {
        Ok(CrimpOutcome::Landed(folded)) => (triangle, folded.state),
        other => panic!("{other:?}"),
    }
}

/// A corner of the book tucked between its two layers.
pub fn tucked() -> (State, State) {
    let book = book();
    let line = through([0.0, 0.3], [0.3, 0.0]);
    let op = TuckFold {
        line,
        side: side(&line, [0.0, 0.0]),
        direction: Direction::Valley,
        seed: Seed::Flaps {
            at: vec![[0.05, 0.05]],
        },
        target: [0.75, 0.5],
        additional_targets: Vec::new(),
    };
    match book.tuck_fold(&op, &TuckChoices::default()) {
        Ok(TuckOutcome::Landed(folded)) => (book, folded.state),
        other => panic!("{other:?}"),
    }
}

/// The square folded in three, to and fro, and a free corner of its front
/// layer or of its back one tucked in against the layer between them, whose
/// sheet has x from 1/3 to 2/3.
pub fn tucked_in_three(front: bool) -> (State, State) {
    let back = mountain(&cases::square(), x_eq(2.0 / 3.0), [0.9, 0.5]);
    let three = valley(&back, x_eq(1.0 / 3.0), [0.1, 0.5]);
    let (corner, line, direction, beyond) = if front {
        let line = through([0.45, 0.0], [2.0 / 3.0, 0.2]);
        ([0.02, 0.02], line, Direction::Mountain, [0.65, 0.02])
    } else {
        let line = through([0.55, 0.0], [1.0 / 3.0, 0.2]);
        ([0.98, 0.02], line, Direction::Valley, [0.35, 0.02])
    };
    let op = TuckFold {
        line,
        side: side(&line, beyond),
        direction,
        seed: Seed::Flaps { at: vec![corner] },
        target: [0.5, 0.5],
        additional_targets: Vec::new(),
    };
    match three.tuck_fold(&op, &TuckChoices::default()) {
        Ok(TuckOutcome::Landed(folded)) => (three, folded.state),
        other => panic!("{other:?}"),
    }
}

/// One fold each: the name it is known by, the state before and the one after.
pub fn one_fold_each() -> Vec<(&'static str, State, State)> {
    let square = cases::square();
    let mut folds = vec![
        ("valley", square.clone(), book()),
        (
            "mountain",
            square.clone(),
            mountain(&square, x_eq(0.4), [0.1, 0.5]),
        ),
        ("unfold", book(), square.clone()),
        // The same fold from the other side.
        ("mountain", square.turn_over(), book().turn_over()),
    ];
    let mut add = |name, (from, to)| folds.push((name, from, to));
    add("inside-reverse", reversed(ReverseKind::Inside));
    add("outside-reverse", reversed(ReverseKind::Outside));
    for kind in [ReverseKind::Inside, ReverseKind::Outside] {
        add("crimp", crimped(kind, true));
        add("crimp", crimped(kind, false));
    }
    add("tuck", tucked());
    add("tuck", tucked_in_three(true));
    add("tuck", tucked_in_three(false));
    for mirror in [false, true] {
        for (from, landed) in cases::preliminary(mirror).steps {
            add("squash", (from, landed.state));
        }
        for route in [
            cases::bird_base(mirror),
            cases::bird_base_points(mirror, false),
        ] {
            for (from, landed) in route.steps {
                add("petal", (from, landed.state));
            }
        }
    }
    // Walls of two plies each, opened between any two of their layers.
    let walls = cases::two_ply_walls();
    for opening in [None, Some(1), Some(3)] {
        let op = cases::two_ply_squash(&walls, opening);
        for landed in cases::every(walls.squash(&op, &VertexChoices::default())) {
            add("squash", (walls.clone(), landed.state));
        }
    }
    let ears = cases::ear_cases()
        .into_iter()
        .chain(cases::mountain_ear_cases());
    for ear in ears {
        // The others ask for a last crease that their paper is in the way of.
        if ["3c", "3e"].iter().any(|made| ear.name.starts_with(made)) {
            let landed = ear.state.rabbit_ear(&ear.op, &VertexChoices::default());
            add("rabbit-ear", (ear.state, cases::landed(landed).state));
        }
    }
    for swivel in cases::fold_swivel_cases() {
        let op = swivel
            .state
            .swivel_by_edge(&swivel.op, &VertexChoices::default());
        for landed in cases::every(op) {
            add("swivel", (swivel.state.clone(), landed.state));
        }
    }
    // With one valley across the layer in front, a pair of swivels is a petal
    // fold: the engine makes the same paper either way.
    let [swivel, petal] = swivel_pairs();
    add("swivel", swivel);
    add("petal", petal);
    let bases = [
        (sinks::preliminary(), sinks::PRELIMINARY_FOOT),
        (sinks::waterbomb(), sinks::WATERBOMB_FOOT),
    ];
    for (base, foot) in bases {
        let op = sinks::sink_op(&base, foot, 0.3, 0.0, SinkKind::Open);
        let open = sinks::landed(base.sink(&op, &SinkChoices::default()), "open");
        add("open-sink", (base.clone(), open.state));
        for closed in sinks::closed_sinks(&base, &op) {
            add("closed-sink", (base.clone(), closed.state.clone()));
            add("unsink", (closed.state, base.clone()));
        }
    }
    folds
}

/// A square's side strips folded to the middle, in front or behind, then its
/// bottom swivelled up at both of their folded edges at once: before and
/// after.
pub fn swivel_pairs() -> [(State, State); 2] {
    let ways = [
        // The crease behind the flaps runs from one swivel to the other.
        (Direction::Valley, [0.5, 0.5]),
        // The valley across the layer in front does.
        (Direction::Mountain, [0.5, 0.25]),
    ];
    ways.map(|(direction, valley_to)| {
        let left = fold(&cases::square(), &all(x_eq(0.25), [0.1, 0.5], direction));
        let both = fold(&left.state, &all(x_eq(0.75), [0.9, 0.5], direction)).state;
        let swivel = |vertex: Point| SwivelValleyMountain {
            valley: through(vertex, valley_to),
            mountain: through(vertex, [0.5, 0.0]),
            kind: SwivelKind::Open,
            valley_on: SwivelValleyOn::Front,
        };
        let pair = SwivelPair {
            swivels: [swivel([0.25, 0.25]), swivel([0.75, 0.25])],
        };
        let landed = cases::landed(both.swivel_pair(&pair, &VertexChoices::default()));
        (both, landed.state)
    })
}

/// A strip folded into a square ring by four 45° valleys, before its free end
/// is tucked under its start and after. Then the start lies over the end, the
/// end over the fourth side and each side over the one before it: no face
/// lies over all the others, and none under them.
pub fn woven_ring() -> (State, State) {
    let (height, start, side_length) = (0.08, 0.15, 0.2125);
    let strip = Sheet::rectangle(1.0, height).unwrap_or_else(|e| panic!("{e}"));
    let mut state = State::flat(strip, StartSide::Front).unwrap_or_else(|e| panic!("{e}"));
    // Each crease turns what lies beyond it a quarter counter-clockwise.
    let corner = |state: &State, number: usize| {
        let along = start + side_length * number as f64;
        let beyond = [along + 0.01, height / 2.0];
        let place = state.isometry(face(state, beyond)).unwrap_or_default();
        let [at, ahead] = [along, along + 1.0].map(|x| place.apply([x, height / 2.0]));
        let d = [ahead[0] - at[0], ahead[1] - at[1]];
        let line = Line::from_point_direction(at, [d[0] - d[1], d[1] + d[0]]);
        let line = line.unwrap_or_else(|| unreachable!());
        let toward = [at[0] + 0.01 * d[0], at[1] + 0.01 * d[1]];
        (line, side(&line, toward), Seed::Flaps { at: vec![beyond] })
    };
    for number in 0..3 {
        let (line, side, seed) = corner(&state, number);
        let op = PlainFold::new(line, side, Direction::Valley).with_seed(seed);
        state = fold(&state, &op).state;
    }
    let (line, side, seed) = corner(&state, 3);
    let tuck = TuckFold {
        line,
        side,
        direction: Direction::Valley,
        seed,
        target: [0.02, height / 2.0],
        additional_targets: Vec::new(),
    };
    // The end's corner with the fourth side goes either way; one way closes
    // the ring.
    let Ok(TuckOutcome::ChooseOrder(choice)) = state.tuck_fold(&tuck, &TuckChoices::default())
    else {
        panic!("the tuck left no choice");
    };
    let woven = (0..2)
        .filter_map(|pick| Some(choice.pick(&[pick]).ok()?.state))
        .find(is_woven);
    (
        state,
        woven.unwrap_or_else(|| panic!("no order closes the ring")),
    )
}

/// Whether no face can be the first to be painted, once every face with
/// nothing left behind it has been.
fn is_woven(state: &State) -> bool {
    let mut left: Vec<FaceId> = state.faces().iter().map(|face| face.id).collect();
    loop {
        let before = left.len();
        let all = left.clone();
        left.retain(|&f| all.iter().any(|&g| state.above(f, g) == Some(true)));
        if left.len() == before {
            return before > 0;
        }
    }
}

/// Steps of one fold each, drawn at random on paper that is folded a few
/// times already: which fold it is, and the states before and after it.
pub fn drawn_steps(seeds: Range<u64>) -> Vec<(&'static str, State, State)> {
    let mut steps = Vec::new();
    for seed in seeds {
        let mut rng = Rng::new(seed);
        let Ok(from) = random::folded_between(&mut rng, 1, 4) else {
            continue;
        };
        let to = one_of_each(&from, &mut rng);
        steps.extend(to.into_iter().map(|(fold, to)| (fold, from.clone(), to)));
    }
    steps
}

/// The steps of a diagram, drawn at random: the first folded a few times
/// already, and each after it one fold on, or the model turned over.
pub fn drawn_diagram(seed: u64) -> Vec<State> {
    let mut rng = Rng::new(seed);
    let Ok(mut state) = random::folded_between(&mut rng, 1, 3) else {
        return Vec::new();
    };
    let mut steps = vec![state.clone()];
    for _ in 0..4 {
        let mut folded = one_of_each(&state, &mut rng);
        state = match folded.len() {
            0 => break,
            _ if rng.chance(0.2) => state.turn_over(),
            folds => folded.swap_remove(rng.below(folds)).1,
        };
        steps.push(state.clone());
    }
    steps
}

/// A fold of each kind, drawn at random: those that land.
fn one_of_each(from: &State, rng: &mut Rng) -> Vec<(&'static str, State)> {
    let mut to: Vec<(&'static str, State)> = Vec::new();
    let plain = random::plain_fold(from, rng);
    if let Some(Ok(folded)) = plain.map(|op| from.fold(&op)) {
        to.push(("plain", folded.state));
    }
    let reverse = random::reverse_fold(from, rng, 0.3);
    if let Some(Ok(ReverseOutcome::Landed(folded))) =
        reverse.map(|op| from.reverse_fold(&op, &ReverseChoices::default()))
    {
        to.push(("reverse", folded.state));
    }
    let tuck = random::tuck_fold(from, rng);
    if let Some(Ok(TuckOutcome::Landed(folded))) =
        tuck.map(|op| from.tuck_fold(&op, &TuckChoices::default()))
    {
        to.push(("tuck", folded.state));
    }
    let squash = random::squash(from, rng);
    if let Some(Ok(VertexOutcome::Landed(folded))) =
        squash.map(|op| from.squash(&op, &VertexChoices::default()))
    {
        to.push(("squash", folded.state));
    }
    to
}
