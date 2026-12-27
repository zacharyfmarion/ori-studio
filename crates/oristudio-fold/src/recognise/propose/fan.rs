//! Paper that turns about a point: a flap squashed flat, a swivel, a rabbit
//! ear.
//!
//! Two parts of it are turned over, each about a line through the point, and
//! the paper between them turns by the angle those lines make. Where one of
//! the creases beside that paper opens, a folded flap was squashed or
//! swivelled; where none does, four new creases were folded in flat paper.

use std::f64::consts::{FRAC_PI_2, PI, TAU};

use oristudio_geometry::Line;

use super::super::change::{Point, Seam};
use super::super::fold::Fold;
use super::super::moving::{Moving, STILL, distance, pivot};
use crate::compound::rabbit::RabbitEar;
use crate::compound::squash::Squash;
use crate::compound::swivel::{Swivel, SwivelKind};
use crate::compound::swivel_pair::SwivelPair;
use crate::compound::swivel_valley_mountain::{SwivelValleyMountain, SwivelValleyOn};
use crate::compound::vertex::VertexChoices;
use crate::compound::vertex::{angle_between, unit};
use crate::fold::Seed;
use crate::view::Direction;

const BOTH_WAYS: [Direction; 2] = [Direction::Valley, Direction::Mountain];

/// Layers of a flap tried as the one a fold takes, from either side.
const LAYERS: usize = 2;

/// What paper turned over two lines and turned between them could be.
pub(super) fn about_a_point(moving: &Moving<'_>, flips: [usize; 2], turn: usize) -> Vec<Fold> {
    let Some(point) = pivot(&moving.motions[turn]) else {
        return Vec::new();
    };
    let opens = |flip: usize| opened(moving, flip, turn).is_some();
    let [a, b] = flips;
    match (opens(a), opens(b)) {
        (false, false) => in_flat_paper(moving, flips, turn, point),
        (first, second) => {
            let mut folds = Vec::new();
            if first {
                folds.extend(of_a_flap(moving, a, b, turn, point));
            }
            if second {
                folds.extend(of_a_flap(moving, b, a, turn, point));
            }
            folds
        }
    }
}

/// A flap squashed or swivelled: `far` lies across the spine that opens,
/// `near` between the paper that stays and the paper that turns.
fn of_a_flap(moving: &Moving<'_>, far: usize, near: usize, turn: usize, point: Point) -> Vec<Fold> {
    let Some(spine) = opened(moving, far, turn).and_then(|seam| moving.ray(seam, point)) else {
        return Vec::new();
    };
    if folded(moving, near, turn).is_none() {
        return Vec::new();
    }
    // Where the spine lands. Along the hinge is what a squash does unless it
    // is told otherwise.
    let [a, b, _, d, e, _] = moving.motions[turn].0;
    let lands = [a * spine[0] + b * spine[1], d * spine[0] + e * spine[1]];
    let hinges = moving.between(near, STILL);
    let hinge = hinges.first().and_then(|s| moving.ray(s, point));
    let target = hinge
        .is_none_or(|hinge| distance(hinge, lands) > 1e-6)
        .then_some(lands);
    let layers: Vec<(Point, Direction)> = BOTH_WAYS
        .into_iter()
        .flat_map(|direction| {
            let outermost = moving.outermost(turn, direction);
            let taken = outermost.into_iter().take(LAYERS);
            taken.map(move |k| (moving.panel(k).middle, direction))
        })
        .collect();
    let squash = |hinge: Option<Line>| {
        layers.iter().map(move |&(flap, direction)| Fold::Squash {
            op: Squash {
                flap,
                target,
                direction,
                hinge,
                opening: None,
            },
            choices: VertexChoices::default(),
        })
    };
    let mut folds: Vec<Fold> = squash(None).collect();
    if let Some([hinge, fold]) = creases(moving, far, near, turn) {
        folds.extend(KINDS.map(|kind| Fold::Swivel {
            op: swivel(hinge, fold, kind),
            choices: VertexChoices::default(),
        }));
        folds.extend(squash(Some(hinge)));
    }
    folds
}

/// What paper turned about two points could be, where each is a swivel and the
/// two share a crease.
pub(super) fn about_two_points(moving: &Moving<'_>, turns: [usize; 2]) -> Vec<Fold> {
    let flips = |turn: usize| {
        let others = 1..moving.motions.len();
        let opens = |&flip: &usize| opened(moving, flip, turn).is_some();
        let folds = |&flip: &usize| folded(moving, flip, turn).is_some();
        Some([others.clone().find(opens)?, others.clone().find(folds)?])
    };
    let lines = turns.map(|turn| {
        let [far, near] = flips(turn)?;
        creases(moving, far, near, turn)
    });
    let [Some(one), Some(other)] = lines else {
        return Vec::new();
    };
    KINDS
        .map(|kind| Fold::SwivelPair {
            op: SwivelPair {
                swivels: [one, other].map(|[hinge, fold]| swivel(hinge, fold, kind)),
            },
            choices: VertexChoices::default(),
        })
        .to_vec()
}

const KINDS: [SwivelKind; 2] = [SwivelKind::Open, SwivelKind::Inside];

/// The two new creases that name a swivel: the one it hinges on, and the one
/// between its strip and the paper that turns.
fn creases(moving: &Moving<'_>, far: usize, near: usize, turn: usize) -> Option<[Line; 2]> {
    // The strip hinges on the paper that stays; a flap that turns about the
    // end of its own hinges leaves that paper, and what hinges is its far
    // side.
    let mut hinges = moving.between(near, STILL);
    hinges.extend(moving.between(far, STILL));
    let hinge = hinges.into_iter().find(|seam| seam.now.is_folded())?;
    Some([
        moving.line(hinge)?,
        moving.line(folded(moving, near, turn)?)?,
    ])
}

fn swivel(hinge: Line, fold: Line, kind: SwivelKind) -> SwivelValleyMountain {
    let (valley, mountain) = match kind {
        SwivelKind::Open => (hinge, fold),
        SwivelKind::Inside => (fold, hinge),
    };
    SwivelValleyMountain {
        valley,
        mountain,
        kind,
        valley_on: SwivelValleyOn::Front,
    }
}

/// The longest crease the step folds between the paper of two motions.
fn folded<'a>(moving: &Moving<'a>, a: usize, b: usize) -> Option<&'a Seam> {
    let mut seams = moving.between(a, b).into_iter();
    seams.find(|seam| !seam.was.is_folded() && seam.now.is_folded())
}

/// The longest crease it opens there.
fn opened<'a>(moving: &Moving<'a>, a: usize, b: usize) -> Option<&'a Seam> {
    let mut seams = moving.between(a, b).into_iter();
    seams.find(|seam| seam.was.is_folded() && !seam.now.is_folded())
}

/// One of the four creases folded about a point in flat paper.
struct Ray {
    direction: Point,
    valley: bool,
    /// It runs beside the paper that turns.
    beside_turn: bool,
}

/// Four creases folded about a point in flat paper: a rabbit ear where they
/// halve a triangle's corners, a swivel otherwise. The crease that is not as
/// the other three stands up between them as the paper is folded; where two of
/// those three are one straight line, the paper was folded over that line and
/// then over another, two plain folds.
fn in_flat_paper(moving: &Moving<'_>, flips: [usize; 2], turn: usize, point: Point) -> Vec<Fold> {
    let [a, b] = flips;
    let rays: Vec<Ray> = [(a, STILL), (b, STILL), (a, turn), (b, turn)]
        .iter()
        .filter_map(|&(flip, other)| {
            let seams = moving.between(flip, other);
            let seam = seams.first()?;
            Some(Ray {
                direction: moving.ray(seam, point)?,
                valley: moving.seen_as_valley(seam, seam.panels[0])?,
                beside_turn: other == turn,
            })
        })
        .collect();
    if rays.len() != 4 {
        return Vec::new();
    }
    let around = |motion: usize| -> Vec<usize> {
        let panels = moving.making(motion);
        panels
            .into_iter()
            .filter(|&k| moving.touches(k, point))
            .collect()
    };
    let Some(&still) = around(STILL).first() else {
        return Vec::new();
    };
    let stayer = moving.panel(still).middle;
    let layers = Seed::Flaps {
        at: around(turn)
            .iter()
            .map(|&k| moving.panel(k).middle)
            .collect(),
    };
    let mut folds = Vec::new();
    for (k, ridge) in rays.iter().enumerate() {
        let others: Vec<&Ray> = (0..4).filter(|&i| i != k).map(|i| &rays[i]).collect();
        if !ridge.beside_turn || others.iter().any(|ray| ray.valley == ridge.valley) {
            continue;
        }
        let toward = [others[0], others[1], others[2]].map(|ray| ray.direction);
        let straight = |k: usize| {
            let between = angle_between(toward[k], toward[(k + 1) % 3]);
            PI - between.abs() < 1e-6
        };
        if (0..3).any(straight) {
            continue;
        }
        let direction = if ridge.valley {
            Direction::Mountain
        } else {
            Direction::Valley
        };
        if let Some(corners) = halved_corners(moving, point, toward) {
            folds.push(Fold::RabbitEar {
                op: RabbitEar {
                    corners,
                    emergent: ridge.direction,
                    layers: layers.clone(),
                    stayer,
                    direction,
                },
                choices: VertexChoices::default(),
            });
        }
        folds.push(Fold::SwivelRays {
            op: Swivel {
                vertex: point,
                toward: toward.map(|ray| [point[0] + ray[0], point[1] + ray[1]]),
                emergent: ridge.direction,
                layers: layers.clone(),
                stayer,
                direction,
            },
            choices: VertexChoices::default(),
        });
    }
    folds
}

/// The corners of the triangle whose corners the three rays from `point`
/// halve, as large as the creases along them reach; None when there is none.
fn halved_corners(moving: &Moving<'_>, point: Point, rays: [Point; 3]) -> Option<[Point; 3]> {
    // From the middle of a triangle the lines to two corners make a right
    // angle and half of the third corner's.
    let half = |k: usize| {
        let [a, b] = [rays[(k + 1) % 3], rays[(k + 2) % 3]];
        angle_between(a, b).abs() - FRAC_PI_2
    };
    let halves = [half(0), half(1), half(2)];
    let whole: f64 = halves.iter().map(|half| half + FRAC_PI_2).sum();
    if halves.iter().any(|&half| half < 1e-6) || (whole - TAU).abs() > 1e-6 {
        return None;
    }
    // Every corner is as far out as puts its sides at one distance.
    let within = (0..3)
        .map(|k| moving.reach(point, rays[k]) * halves[k].sin())
        .fold(f64::MAX, f64::min);
    let corner = |k: usize| {
        let ray = unit(rays[k]).unwrap_or(rays[k]);
        let out = within / halves[k].sin();
        [point[0] + out * ray[0], point[1] + out * ray[1]]
    };
    Some([corner(0), corner(1), corner(2)])
}
