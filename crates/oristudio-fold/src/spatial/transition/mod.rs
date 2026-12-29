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
use crate::spatial::poses::StatePoses;

mod clearance;
mod dense;
mod linkage;
mod marks;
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
    /// Partial creases, by their ends on the sheet. Each order says which of
    /// them it is drawn with.
    pub marks: Vec<[Point; 2]>,
    /// Evenly spread from the start to the goal; just the goal for paper at
    /// rest.
    pub moments: Vec<Moment>,
    /// The order while the paper still lies as it did at the start; none for
    /// paper at rest.
    pub start: Option<Stacking>,
    /// The orders while it moves, one after another, each with the first
    /// moment it is for: up to the next one's, and the first from the start.
    pub moving: Vec<(usize, Stacking)>,
    pub goal: Stacking,
}

#[derive(Debug, Clone)]
pub struct Moment {
    /// From 0 at the start to 1 at the goal.
    pub at: f64,
    /// Where every vertex is.
    pub places: Vec<Vec3>,
    /// The most any panel has leaned by now from how it lay at the start, and
    /// will from now on from how it lies at the goal, in radians. Paper that
    /// goes full circle comes to face as it did, and has left all the same.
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
/// Hardly a step that moves needs a tenth of it, but a reverse fold in a model
/// of some 800 panels can need nearly all.
const MOST_WORK: u64 = 1_000_000_000;

/// The paper of `state` as it lies there.
pub fn at_rest(state: &StatePoses) -> Result<MovingPaper, CutReason> {
    let paper = Paper::read(state, state)?;
    Ok(MovingPaper {
        moments: vec![Moment {
            at: 1.0,
            places: paper.places(End::Goal),
            start_lean: 0.0,
            goal_lean: 0.0,
        }],
        start: None,
        moving: Vec::new(),
        goal: Stacking::at(&paper, End::Goal),
        marks: paper.marks.ends,
        panels: paper.panels.into_iter().map(|panel| panel.ring).collect(),
        sheet: paper.points,
    })
}

/// The motion from `from` to `to`, two states of one sheet.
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
    let paper = Paper::loose(from, to).ok()?;
    let still = paper.largest(|panel| paper.stays(panel));
    Some(paper.landing(still.or_else(|| paper.largest(|_| true))?))
}

fn too_many_panels(from: &StatePoses, to: &StatePoses) -> bool {
    [from, to]
        .iter()
        .any(|state| state.faces.len() > MOST_PANELS)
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
    let paper = Paper::read(from, to)?;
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
    Ok(Trial {
        motion: Motion {
            paper: moving_paper(paper, path),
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
    let faults = Faults {
        usual_stretch: 0.0,
        worst_stretch: 0.0,
        cut: deepest(paper, &path, Faults::ROUNDING, apart),
        order: wrong_side(paper, &path, &near_start, &near_goal, apart),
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
        order: wrong_side(paper, &path, &path[1], &path[KNOTS - 1], apart),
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
/// and just before the goal, and where they first part from how they lie at
/// either.
fn wrong_side(
    paper: &Paper,
    path: &[Vec<Vec3>],
    after_start: &[Vec3],
    before_goal: &[Vec3],
    apart: impl Fn(usize, usize) -> bool,
) -> f64 {
    let on_the_way = || path[1..KNOTS].iter().map(|places| corners(paper, places));
    let [start, goal] = [End::Start, End::Goal].map(|end| Layers::of(paper, end, &apart));
    [
        start.worst(&corners(paper, after_start)),
        goal.worst(&corners(paper, before_goal)),
        start.parting(on_the_way()),
        goal.parting(on_the_way().rev()),
    ]
    .into_iter()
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

fn corners(paper: &Paper, places: &[Vec3]) -> Places {
    paper
        .panels
        .iter()
        .map(|panel| panel.ring.iter().map(|&v| places[v]).collect())
        .collect()
}

fn moving_paper(paper: Paper, path: Vec<Vec<Vec3>>) -> MovingPaper {
    /// However low the eye is, paper that leans less from how it lies at an
    /// end is drawn in that end's order.
    const LIES_AS_THERE: f64 = PI / 180.0;
    let last = path.len() - 1;
    let start = Stacking::at(&paper, End::Start);
    let goal = Stacking::at(&paper, End::Goal);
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
    let mut leans: Vec<[f64; 2]> = (0..=last).map(|k| [lean(k, 0), lean(k, last)]).collect();
    for k in 1..=last {
        leans[k][0] = leans[k][0].max(leans[k - 1][0]);
        leans[last - k][1] = leans[last - k][1].max(leans[last - k + 1][1]);
    }
    let lies_as_at_an_end = |k: usize| leans[k].iter().any(|&lean| lean < LIES_AS_THERE);
    let moving = Stacking::moving(&paper, &path, lies_as_at_an_end);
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
        moving,
        goal,
        marks: paper.marks.ends,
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
    use std::collections::BTreeMap;

    use oristudio_geometry::Line;

    use super::*;
    use crate::crease_marks::Extent;
    use crate::fold::PlainFold;
    use crate::refusal::Side;
    use crate::reversal::StateRef;
    use crate::sheet::Sheet;
    use crate::spatial::pose::sub;
    use crate::spatial::poses::poses;
    use crate::state::State;
    use crate::view::{Direction, StartSide};

    fn square() -> State {
        State::flat(Sheet::square(), StartSide::Front).unwrap_or_else(|e| panic!("{e}"))
    }

    fn fold(state: &State, normal: Point, offset: f64, direction: Direction) -> State {
        let line = Line::new(normal, offset).unwrap_or_else(|| unreachable!());
        state
            .fold(&PlainFold::new(line, Side::Positive, direction))
            .unwrap_or_else(|e| panic!("{e}"))
            .state
    }

    /// The square folded in half, and in half again across that.
    fn quarters(direction: Direction) -> State {
        let half = fold(&square(), [1.0, 0.0], 0.5, direction);
        fold(&half, [0.0, 1.0], 0.5, direction)
    }

    fn moved(from: &State, to: &State) -> MovingPaper {
        let [from, to] = [from, to].map(|state| poses(StateRef::Flat(state)));
        transition(&from, &to)
            .unwrap_or_else(|reason| panic!("{reason:?}"))
            .paper
    }

    /// The panels an order has on each other, and whether the second is on the
    /// front of the first: the same for as long as they lie there.
    fn told(paper: &MovingPaper, order: &Stacking, moment: usize) -> BTreeMap<[usize; 2], bool> {
        let normal = |panel: usize| normal_of(paper, panel, moment);
        let pairs = order.orders.iter().map(|&[under, over]| {
            let pair = [under.min(over), under.max(over)];
            let lead = normal(order.lead[order.plane[under]]);
            let faces_as_lead = dot(normal(pair[0]), lead) > 0.0;
            (pair, (pair[0] == under) == faces_as_lead)
        });
        let told: BTreeMap<_, _> = pairs.collect();
        assert_eq!(told.len(), order.orders.len(), "a pair is told twice");
        told
    }

    fn normal_of(paper: &MovingPaper, panel: usize, moment: usize) -> Vec3 {
        let places = &paper.moments[moment].places;
        let ring: Vec<Vec3> = paper.panels[panel].iter().map(|&v| places[v]).collect();
        paper::ring_normal(&ring).unwrap_or_else(|| unreachable!())
    }

    /// How far two quarters of the square are from lying on each other, in
    /// degrees; none for two that lie beside each other.
    fn between(paper: &MovingPaper, [a, b]: [usize; 2], moment: usize) -> Option<f64> {
        let places = &paper.moments[moment].places;
        let middle = |panel: usize| {
            let ring = &paper.panels[panel];
            let sum = ring.iter().fold([0.0; 3], |sum: Vec3, &v| {
                [0, 1, 2].map(|axis| sum[axis] + places[v][axis])
            });
            sum.map(|x| x / ring.len() as f64)
        };
        let apart = angle(normal_of(paper, a, moment), normal_of(paper, b, moment));
        let apart = apart.min(PI - apart).to_degrees();
        (norm(sub(middle(a), middle(b))) < 0.05).then_some(apart)
    }

    #[test]
    fn layers_are_in_order_for_as_long_as_they_lie_on_each_other() {
        // Folded into quarters, and those turned inside out: the second fold
        // opens, the first goes over to its other side, and the second closes
        // again the other way. Its layers part and meet while the rest moves.
        let [from, to] = [Direction::Valley, Direction::Mountain].map(quarters);
        let paper = moved(&from, &to);
        assert_eq!(paper.moving.len(), 3);
        let last = paper.moments.len() - 1;
        let start = paper.start.as_ref().unwrap_or(&paper.goal);
        let ends = [told(&paper, start, 0), told(&paper, &paper.goal, last)];
        for (k, moment) in paper.moments.iter().enumerate() {
            if moment.start_lean.min(moment.goal_lean) < PI / 180.0 {
                continue;
            }
            let now = paper.moving.iter().rev().find(|(from, _)| *from <= k);
            let now = now.map_or(&paper.moving[0].1, |(_, order)| order);
            let told = told(&paper, now, k);
            for (pair, front) in &ends[usize::from(2 * k > last)] {
                let apart = between(&paper, *pair, k);
                match told.get(pair) {
                    Some(told) => {
                        assert_eq!(told, front, "{pair:?} at {k}");
                        assert!(apart.is_some_and(|apart| apart < 7.0), "{pair:?} at {k}");
                    }
                    None => assert!(apart.is_none_or(|apart| apart > 1.0), "{pair:?} at {k}"),
                }
            }
        }
    }

    #[test]
    fn a_flap_that_goes_full_circle_does_not_come_back_to_where_it_lay() {
        // From in front of the rest of the sheet to behind it.
        let [from, to] = [Direction::Valley, Direction::Mountain]
            .map(|direction| fold(&square(), [1.0, 0.0], 0.5, direction));
        for moment in moved(&from, &to).moments {
            let turned = 2.0 * PI * moment.at;
            let leans = [moment.start_lean, moment.goal_lean];
            for (lean, far) in leans.into_iter().zip([turned, 2.0 * PI - turned]) {
                assert!((lean - far.min(PI)).abs() < 1e-6, "{lean} at {}", moment.at);
            }
        }
    }

    #[test]
    fn a_partial_crease_is_drawn_until_the_paper_folds_along_it() {
        type Upright = (f64, [f64; 2]);
        let upright = |x: f64| {
            let line = Line::new([1.0, 0.0], x).unwrap_or_else(|| unreachable!());
            PlainFold::new(line, Side::Positive, Direction::Valley)
        };
        let creased = |state: &State, (x, span): Upright| {
            let [from, to] = span.map(|y| [x, y]);
            let part = state.precrease_extent(&upright(x), &Extent::Segment { from, to });
            part.unwrap_or_else(|e| panic!("{e}")).state
        };
        let drawn = |paper: &MovingPaper, order: &Stacking| {
            let marks = paper.marks[order.marks.clone()].iter().map(|[a, b]| {
                let near = |x: f64| (1e6 * x).round() / 1e6;
                let span = [a[1].min(b[1]), a[1].max(b[1])];
                (near(a[0]), span.map(near))
            });
            marks.collect::<Vec<Upright>>()
        };
        let (middle, beside) = ((0.5, [0.2, 0.6]), (0.2, [0.3, 0.7]));
        let start = creased(&creased(&square(), middle), beside);
        let folded = fold(&start, [1.0, 0.0], 0.5, Direction::Valley);
        let whole = start.precrease(&upright(0.5));
        for (to, moving, goal) in [
            (folded.clone(), vec![beside], vec![beside]),
            // Creased again, through both layers.
            (
                creased(&folded, (0.3, [0.1, 0.4])),
                vec![beside],
                vec![beside, (0.7, [0.1, 0.4]), (0.3, [0.1, 0.4])],
            ),
            // Creased all along, it is an edge of two faces from then on.
            (
                whole.unwrap_or_else(|e| panic!("{e}")).state,
                vec![middle, beside],
                vec![beside],
            ),
            // Creased further on.
            (
                creased(&start, (0.5, [0.4, 0.9])),
                vec![middle, beside],
                vec![middle, beside, (0.5, [0.6, 0.9])],
            ),
            (square(), vec![middle, beside], vec![]),
        ] {
            let paper = moved(&start, &to);
            let begun = paper.start.as_ref().unwrap_or(&paper.goal);
            let mut at_start = drawn(&paper, begun);
            at_start.sort_by(|a, b| b.0.total_cmp(&a.0));
            assert_eq!(at_start, [middle, beside]);
            for (_, order) in &paper.moving {
                assert_eq!(drawn(&paper, order), moving);
            }
            assert_eq!(drawn(&paper, &paper.goal), goal);
        }
    }

    #[test]
    fn a_motion_that_takes_too_much_working_out_is_refused() {
        // Two folds across each other: their angles keep each other's pace
        // around the corner where they meet.
        let half = fold(&square(), [1.0, 0.0], 0.5, Direction::Valley);
        let folded = fold(&half, [0.6, 0.8], 0.6, Direction::Valley);
        let square = square();
        let [from, to] = [&folded, &square].map(|state| poses(StateRef::Flat(state)));
        let within =
            |most: u64| attempt(&from, &to, &mut Work::of(most)).map(|trial| trial.faults.reason());
        assert_eq!(within(MOST_WORK), Ok(None));
        assert_eq!(within(100), Err(CutReason::TooLarge));
    }
}
