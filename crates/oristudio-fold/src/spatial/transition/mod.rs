//! How paper gets from one state to another: the motion a film of a sequence
//! plays between two of its steps (`implementation-plans/fold-video-export.md`).
//!
//! Two ways of moving cover the steps. Most turn rigid plates on their creases
//! ([`linkage`]). A point turned through its own paper ([`reverse`]) has no
//! rigid motion: the walls around it give a little ([`walls`]).
//!
//! Neither is taken on trust. A motion is kept only when it ends where the two
//! states lie, no paper stretches far or passes through other paper on the
//! way ([`clearance`]), and every layer leaves and arrives on its own side.
//! Any other is refused with the reason, and the film cuts to the goal. So is
//! one that would keep whoever waits for it too long ([`work`]).

use std::f64::consts::PI;

use serde::Serialize;

use crate::spatial::pose::{Pose, Vec3, cross, distance, dot, norm};
use crate::spatial::poses::{MarkPose, StatePoses};

mod clearance;
mod dense;
mod linkage;
mod paper;
mod passing;
mod reverse;
mod stacking;
mod walls;
mod work;

use clearance::{Layers, Places, deepest_cut, past_flat};
use linkage::Linkage;
use paper::{End, Paper, Point};
use reverse::Reverse;
use work::Work;

pub use stacking::{PanelEdge, Stacking};

/// Why a step has no motion to show.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum CutReason {
    /// The two states are not the same sheet.
    OtherPaper,
    /// A crease that turns is held by paper that does not.
    Held,
    /// No way was found that keeps the paper joined.
    NoPath,
    /// Paper would have to stretch too far.
    Strain,
    /// Paper would pass through paper.
    Crossing,
    /// A layer would leave or arrive on the wrong side of another.
    Order,
    /// More paper than can be worked out while someone waits.
    TooLarge,
}

/// One sheet of paper on its way from one state to another, or at rest in
/// one.
#[derive(Debug, Clone)]
pub struct MovingPaper {
    /// Every vertex on the unfolded sheet.
    pub sheet: Vec<Point>,
    /// Every panel's corners, counter-clockwise on the sheet, as vertices.
    pub panels: Vec<Vec<usize>>,
    /// Partial creases, by their ends on the sheet: those the start has come
    /// first.
    pub marks: Vec<[Point; 2]>,
    pub start_marks: usize,
    /// Evenly spread from the start to the goal; just the goal for paper at
    /// rest.
    pub moments: Vec<Moment>,
    /// The order while the paper still lies as it did at the start, and
    /// while it moves; none for paper at rest.
    pub start: Option<Stacking>,
    pub moving: Option<Stacking>,
    pub goal: Stacking,
}

#[derive(Debug, Clone)]
pub struct Moment {
    /// From 0 at the start to 1 at the goal.
    pub at: f64,
    /// Where every vertex is.
    pub places: Vec<Vec3>,
    /// The most any panel leans from how it lay at the start, and from how it
    /// lies at the goal, in radians.
    pub start_lean: f64,
    pub goal_lean: f64,
}

#[derive(Debug, Clone)]
pub struct Motion {
    /// In the frame of the state it starts from, which its largest part that
    /// stays put is still in.
    pub paper: MovingPaper,
    /// Takes that frame to the landed state's.
    pub landing: Pose,
}

/// How many moments a motion is worked out at, after the first.
const KNOTS: usize = 32;

/// The most panels, and pairs of them on each other, that are worked out.
const MOST_PANELS: usize = 4_000;
const MOST_PAIRS: usize = 200_000;

/// How much working out one motion may take: a second or so in a browser.
/// Of some 9,000 real steps none that moves needs a twentieth of it.
const MOST_WORK: u64 = 1_000_000_000;

/// The paper of `state` as it lies there.
pub fn at_rest(state: &StatePoses) -> Result<MovingPaper, CutReason> {
    let paper = Paper::read(state, state, state)?;
    let marks: Vec<[Point; 2]> = state.marks.iter().map(mark_ends).collect();
    Ok(MovingPaper {
        start_marks: marks.len(),
        marks,
        moments: vec![Moment {
            at: 1.0,
            places: paper.places(End::Goal),
            start_lean: 0.0,
            goal_lean: 0.0,
        }],
        start: None,
        moving: None,
        goal: Stacking::at(&paper, End::Goal),
        panels: paper.panels.into_iter().map(|panel| panel.ring).collect(),
        sheet: paper.points,
    })
}

/// The motion from `from` to `to`, two states of one sheet of which one has
/// every crease of the other.
pub fn transition(from: &StatePoses, to: &StatePoses) -> Result<Motion, CutReason> {
    let trial = attempt(from, to, &mut Work::of(MOST_WORK))?;
    match trial.faults.reason() {
        Some(reason) => Err(reason),
        None => Ok(trial.motion),
    }
}

/// Takes the frame of `from` to that of `to` where the paper jumps from one to
/// the other: the largest part of it that can stays put. None when they are
/// not one paper, or too large to tell.
pub fn landing(from: &StatePoses, to: &StatePoses) -> Option<Pose> {
    if too_many_panels(from, to) {
        return None;
    }
    let paper = Paper::loose(creased(from, to), from, to).ok()?;
    let still = paper.largest(|panel| paper.stays(panel));
    Some(paper.landing(still.or_else(|| paper.largest(|_| true))?))
}

fn too_many_panels(from: &StatePoses, to: &StatePoses) -> bool {
    [from, to]
        .iter()
        .any(|state| state.faces.len() > MOST_PANELS)
}

/// The state that has every crease of the other.
fn creased<'a>(from: &'a StatePoses, to: &'a StatePoses) -> &'a StatePoses {
    if from.faces.len() > to.faces.len() {
        from
    } else {
        to
    }
}

/// A motion, and how far it falls short of one paper could make.
#[derive(Debug, Clone)]
struct Trial {
    motion: Motion,
    faults: Faults,
}

#[derive(Debug, Clone)]
struct Faults {
    /// How far the paper stretches, as shares of its size: on average, and
    /// at worst.
    usual_stretch: f64,
    worst_stretch: f64,
    /// How deep panels cut into each other on the way.
    cut: f64,
    /// How far panels stand on the wrong side of each other beside an end,
    /// or where they first part.
    order: f64,
    /// How much of those two is let pass.
    slight: f64,
    /// How far past flat a crease folds on the way, in radians.
    bent: f64,
}

impl Faults {
    /// Rounding, not paper: all that rigid panels are let off.
    const ROUNDING: f64 = 1e-6;
    /// Paper that gives may touch, and brush, the paper it slides past.
    const BRUSH: f64 = 1e-3;

    /// Why the motion is not worth showing; none when it is.
    fn reason(&self) -> Option<CutReason> {
        /// Past this the paper reads as rubber (judged by eye, over some 300
        /// reverse folds).
        const USUAL_STRETCH: f64 = 0.4;
        const WORST_STRETCH: f64 = 1.0;
        /// Layers pressed flat may give this much past it.
        const PRESSED: f64 = PI / 180.0;
        if self.usual_stretch > USUAL_STRETCH || self.worst_stretch > WORST_STRETCH {
            Some(CutReason::Strain)
        } else if self.cut > self.slight || self.bent > PRESSED {
            Some(CutReason::Crossing)
        } else if self.order > self.slight {
            Some(CutReason::Order)
        } else {
            None
        }
    }
}

/// The best motion there is, however far it falls short.
fn attempt(from: &StatePoses, to: &StatePoses, work: &mut Work) -> Result<Trial, CutReason> {
    /// The paper is one sheet at both ends, or something was misread.
    const APART: f64 = 1e-5;
    let too_many_pairs = |state: &StatePoses| state.sides.len() / 3 > MOST_PAIRS;
    if too_many_panels(from, to) || too_many_pairs(from) || too_many_pairs(to) {
        return Err(CutReason::TooLarge);
    }
    let paper = Paper::read(creased(from, to), from, to)?;
    let Way {
        mut path,
        landing,
        faults,
    } = match Reverse::of(&paper) {
        Some(reverse) => turned(&paper, &reverse, work)?,
        None => hinged(&paper, work)?,
    };
    // Rounding aside, the ends are the states themselves.
    let back = landing.inverse();
    let last = paper.places(End::Goal);
    let last = last.iter().map(|&p| back.apply(p)).collect();
    for (at, exact) in [(0, paper.places(End::Start)), (KNOTS, last)] {
        if path[at]
            .iter()
            .zip(&exact)
            .any(|(a, b)| distance(*a, *b) > APART)
        {
            return Err(CutReason::OtherPaper);
        }
        path[at] = exact;
    }
    let (marks, start_marks) = marks(from, to);
    Ok(Trial {
        motion: Motion {
            paper: MovingPaper {
                marks,
                start_marks,
                ..moving_paper(paper, path)
            },
            landing,
        },
        faults,
    })
}

/// Every vertex at every moment, in the frame of the start, and what takes
/// that frame to the goal's.
struct Way {
    path: Vec<Vec<Vec3>>,
    landing: Pose,
    faults: Faults,
}

impl Way {
    fn is_sound(&self) -> bool {
        self.faults.reason().is_none()
    }
}

/// Rigid plates turning on their creases.
fn hinged(paper: &Paper, work: &mut Work) -> Result<Way, CutReason> {
    /// So near an end that every panel still lies almost where it does there.
    const NEAR: f64 = 1e-3;
    let linkage = Linkage::of(paper)?;
    let mut shares: Vec<f64> = (0..=KNOTS).map(|k| k as f64 / KNOTS as f64).collect();
    shares.insert(1, NEAR);
    shares.insert(KNOTS + 1, 1.0 - NEAR);
    let mut path: Vec<Vec<Vec3>> = linkage
        .path(&shares, work)?
        .iter()
        .map(|turns| linkage.places(paper, turns))
        .collect();
    let near_goal = path.remove(KNOTS + 1);
    let near_start = path.remove(1);
    let apart = |a: usize, b: usize| linkage.plate_of[a] != linkage.plate_of[b];
    let between = || path[1..KNOTS].iter().map(|places| corners(paper, places));
    let parting = Layers::of(paper, End::Start, apart)
        .parting(between())
        .max(Layers::of(paper, End::Goal, apart).parting(between().rev()));
    let faults = Faults {
        usual_stretch: 0.0,
        worst_stretch: 0.0,
        cut: deepest(paper, &path, Faults::ROUNDING, apart),
        order: wrong_side(paper, &near_start, &near_goal, apart).max(parting),
        slight: Faults::ROUNDING,
        bent: past_flat(paper, &path, apart),
    };
    Ok(Way {
        path,
        landing: paper.landing(linkage.still),
        faults,
    })
}

/// A point turned through its paper, its body as it will or, where that goes
/// wrong, held steady.
fn turned(paper: &Paper, reverse: &Reverse<'_>, work: &mut Work) -> Result<Way, CutReason> {
    let mut held = |steady: bool| turned_as(paper, reverse, steady, work);
    let first = held(false);
    if first.as_ref().is_ok_and(Way::is_sound) {
        return first;
    }
    match held(true) {
        Ok(way) if way.is_sound() => Ok(way),
        _ => first,
    }
}

fn turned_as(
    paper: &Paper,
    reverse: &Reverse<'_>,
    steady: bool,
    work: &mut Work,
) -> Result<Way, CutReason> {
    let (path, stretch) = reverse.path(KNOTS, steady, work)?;
    let apart = |a: usize, b: usize| reverse.apart(a, b);
    let faults = Faults {
        usual_stretch: stretch.usual,
        worst_stretch: stretch.worst,
        cut: deepest(paper, &path, Faults::BRUSH, apart),
        order: wrong_side(paper, &path[1], &path[KNOTS - 1], apart),
        slight: Faults::BRUSH,
        bent: past_flat(paper, &path, apart),
    };
    Ok(Way {
        path,
        landing: reverse.landing(),
        faults,
    })
}

/// How far panels stand on the wrong side of each other just after the start
/// and just before the goal.
fn wrong_side(
    paper: &Paper,
    after_start: &[Vec3],
    before_goal: &[Vec3],
    apart: impl Fn(usize, usize) -> bool,
) -> f64 {
    [(End::Start, after_start), (End::Goal, before_goal)]
        .into_iter()
        .map(|(end, places)| Layers::of(paper, end, &apart).worst(&corners(paper, places)))
        .fold(0.0, f64::max)
}

/// How deep panels cut into each other between the ends; 0 when no deeper
/// than `slight`.
fn deepest(
    paper: &Paper,
    path: &[Vec<Vec3>],
    slight: f64,
    apart: impl Fn(usize, usize) -> bool,
) -> f64 {
    path[1..KNOTS].iter().fold(0.0, |deepest, places| {
        deepest_cut(&corners(paper, places), f64::max(slight, deepest), &apart).unwrap_or(deepest)
    })
}

/// The partial creases of both ends, the start's first, and how many those
/// are.
fn marks(from: &StatePoses, to: &StatePoses) -> (Vec<[Point; 2]>, usize) {
    let mut marks: Vec<[Point; 2]> = from.marks.iter().map(mark_ends).collect();
    let start = marks.len();
    for mark in to.marks.iter().map(mark_ends) {
        if !marks[..start].contains(&mark) {
            marks.push(mark);
        }
    }
    (marks, start)
}

fn mark_ends(mark: &MarkPose) -> [Point; 2] {
    [[mark.from.x, mark.from.y], [mark.to.x, mark.to.y]]
}

fn corners(paper: &Paper, places: &[Vec3]) -> Places {
    paper
        .panels
        .iter()
        .map(|panel| panel.ring.iter().map(|&v| places[v]).collect())
        .collect()
}

fn moving_paper(paper: Paper, path: Vec<Vec<Vec3>>) -> MovingPaper {
    let last = path.len() - 1;
    let start = Stacking::at(&paper, End::Start);
    let goal = Stacking::at(&paper, End::Goal);
    let moving = Stacking::moving(&paper, &path[1..last]);
    let normals: Vec<Vec<Option<Vec3>>> = path
        .iter()
        .map(|places| {
            corners(&paper, places)
                .iter()
                .map(|ring| paper::ring_normal(ring))
                .collect()
        })
        .collect();
    let lean = |k: usize, end: usize| -> f64 {
        normals[k]
            .iter()
            .zip(&normals[end])
            .filter_map(|(&now, &there)| Some(angle(now?, there?)))
            .fold(0.0, f64::max)
    };
    let leans: Vec<[f64; 2]> = (0..=last).map(|k| [lean(k, 0), lean(k, last)]).collect();
    MovingPaper {
        moments: path
            .into_iter()
            .zip(leans)
            .enumerate()
            .map(|(k, (places, [start_lean, goal_lean]))| Moment {
                at: k as f64 / last as f64,
                places,
                start_lean,
                goal_lean,
            })
            .collect(),
        start: Some(start),
        moving: Some(moving),
        goal,
        marks: Vec::new(),
        start_marks: 0,
        panels: paper.panels.into_iter().map(|panel| panel.ring).collect(),
        sheet: paper.points,
    }
}

/// Between two directions, in radians.
fn angle(a: Vec3, b: Vec3) -> f64 {
    norm(cross(a, b)).atan2(dot(a, b))
}

#[cfg(test)]
mod tests {
    use oristudio_geometry::Line;

    use super::*;
    use crate::fold::PlainFold;
    use crate::refusal::Side;
    use crate::reversal::StateRef;
    use crate::sheet::Sheet;
    use crate::spatial::poses::poses;
    use crate::state::State;
    use crate::view::{Direction, StartSide};

    #[test]
    fn a_motion_that_takes_too_much_working_out_is_refused() {
        let fold = |state: &State, normal: Point, offset: f64| -> State {
            let line = Line::new(normal, offset).unwrap_or_else(|| unreachable!());
            state
                .fold(&PlainFold::new(line, Side::Positive, Direction::Valley))
                .unwrap_or_else(|e| panic!("{e}"))
                .state
        };
        let square =
            State::flat(Sheet::square(), StartSide::Front).unwrap_or_else(|e| panic!("{e}"));
        // Two folds across each other: their angles keep each other's pace
        // around the corner where they meet.
        let folded = fold(&fold(&square, [1.0, 0.0], 0.5), [0.6, 0.8], 0.6);
        let [from, to] = [&folded, &square].map(|state| poses(StateRef::Flat(state)));
        let within =
            |most: u64| attempt(&from, &to, &mut Work::of(most)).map(|trial| trial.faults.reason());
        assert_eq!(within(MOST_WORK), Ok(None));
        assert_eq!(within(100), Err(CutReason::TooLarge));
    }
}
