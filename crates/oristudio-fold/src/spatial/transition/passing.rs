//! Where a point turning through its paper passes the walls around it, and
//! which side of it each wall has to keep to.

use std::collections::BTreeMap;

use oristudio_geometry::convex;

use crate::spatial::pose::Vec3;

use super::CutReason;
use super::dense;
use super::paper::{End, Paper, Point, affine_weights};
use super::walls::{Clear, Weights};
use super::work::Work;

/// An overlap thinner than this is no overlap.
const SLIVER: f64 = 1e-7;

pub(super) struct Passing<'a> {
    paper: &'a Paper,
    /// Which half of the point each panel is of, +1 or −1; 0 for the body.
    half: &'a [i8],
    /// The body's panels that may bend.
    bending: &'a [usize],
    /// Whether the point turns inside the body, or wraps around it.
    inside: bool,
    /// Which side of the point the body's panels are on, at the start and at
    /// the goal.
    sides: [Sides; 2],
}

/// Where the body's panels lie around the point at one end, as far as the
/// layers there tell.
#[derive(Debug, Default)]
struct Sides {
    /// Whether the body's panel lies above the point's, for two that lie on
    /// each other: by the point's, then the body's.
    touching: BTreeMap<(usize, usize), bool>,
    /// Whether it lies above a whole half of the point, with paper between:
    /// by the half, then the body's.
    beyond: BTreeMap<(i8, usize), bool>,
}

/// A panel of the point over or under one of the body, at one moment.
struct Meeting {
    tip: usize,
    body: usize,
    /// The corners of their overlap.
    corners: Vec<Corner>,
    /// How high the body's lies there, by how much of it does.
    lean: f64,
}

struct Corner {
    /// Where the body's panel puts it, as a sum over vertices.
    at: Weights,
    /// How high each of the two is there.
    body: f64,
    tip: f64,
}

impl<'a> Passing<'a> {
    /// `up` is the way the plane of the fold faces at the start and at the
    /// goal.
    pub fn of(
        paper: &'a Paper,
        half: &'a [i8],
        bending: &'a [usize],
        inside: bool,
        up: [Vec3; 2],
    ) -> Passing<'a> {
        Passing {
            paper,
            half,
            bending,
            inside,
            sides: [
                Sides::of(paper, half, End::Start, up[0]),
                Sides::of(paper, half, End::Goal, up[1]),
            ],
        }
    }

    /// Where the point comes close to a wall, as what the walls' widest shape
    /// must clear; none when it goes through none of them. `path` leaves out
    /// both ends, and `raised` says how much of that shape the walls have at
    /// each of its moments.
    pub fn close_calls(
        &self,
        path: &[Vec<Vec3>],
        raised: &[f64],
        work: &mut Work,
    ) -> Result<Option<Vec<Clear>>, CutReason> {
        const CLOSE: f64 = 5e-3;
        const THROUGH: f64 = 3e-4;
        let mut meetings: Vec<(usize, Meeting)> = Vec::new();
        for (k, place) in path.iter().enumerate() {
            meetings.extend(self.meetings(place, work)?.into_iter().map(|m| (k, m)));
        }
        let mut leans: BTreeMap<(i8, usize), f64> = BTreeMap::new();
        for (_, meeting) in &meetings {
            *leans
                .entry((self.half[meeting.tip], meeting.body))
                .or_default() += meeting.lean;
        }
        let mut clear = Vec::new();
        let mut broken = false;
        for (k, meeting) in &meetings {
            let above = self
                .known_above(meeting.tip, meeting.body, 2 * k + 1 >= path.len())
                .unwrap_or_else(|| {
                    // Where no layer tells: outside a point that turns inside
                    // the body, and inside one that wraps around it.
                    let half = self.half[meeting.tip];
                    if self.inside {
                        leans[&(half, meeting.body)] > 0.0
                    } else {
                        half < 0
                    }
                });
            let side = if above { 1.0 } else { -1.0 };
            for corner in &meeting.corners {
                let slack = side * (corner.body - corner.tip);
                if slack < CLOSE * raised[*k] {
                    clear.push(Clear {
                        at: corner.at.iter().map(|&(v, w)| (v, w * side)).collect(),
                        least: side * corner.tip / raised[*k],
                    });
                }
                broken |= slack < -THROUGH;
            }
        }
        Ok(broken.then_some(clear))
    }

    fn meetings(&self, place: &[Vec3], work: &mut Work) -> Result<Vec<Meeting>, CutReason> {
        /// What it costs to clip one panel to another and read it there.
        const CLIP: usize = 1_000;
        let flat = |panel: usize| Flat::of(&self.paper.panels[panel].ring, place);
        let bodies: Vec<Flat> = self.bending.iter().map(|&panel| flat(panel)).collect();
        let mut meetings = Vec::new();
        for tip in (0..self.half.len()).filter(|&k| self.half[k] != 0) {
            let point = flat(tip);
            for (&body, wall) in self.bending.iter().zip(&bodies) {
                if !convex::boxes_overlap(&point.bounds, &wall.bounds, SLIVER) {
                    continue;
                }
                work.spend(&[CLIP])?;
                let shared = convex::clip(&point.outline, &wall.outline);
                if shared.len() < 3 || convex::width(&shared) < SLIVER {
                    continue;
                }
                let corners: Vec<Corner> = shared
                    .iter()
                    .map(|&at| Corner {
                        at: wall.weights(at),
                        body: wall.height(at),
                        tip: point.height(at),
                    })
                    .collect();
                let middle = corners.iter().map(|c| c.body).sum::<f64>() / corners.len() as f64;
                meetings.push(Meeting {
                    tip,
                    body,
                    corners,
                    lean: middle * convex::signed_area(&shared).abs(),
                });
            }
        }
        Ok(meetings)
    }

    /// Which side of the point a panel of the body has to keep to, in the
    /// first half of the turn or the second, as far as the layers tell: those
    /// at that end, else those at the other.
    fn known_above(&self, tip: usize, body: usize, late: bool) -> Option<bool> {
        let [start, goal] = &self.sides;
        let [first, then] = if late { [goal, start] } else { [start, goal] };
        let touching = |sides: &Sides| sides.touching.get(&(tip, body)).copied();
        let beyond = |sides: &Sides| sides.beyond.get(&(self.half[tip], body)).copied();
        touching(first)
            .or_else(|| touching(then))
            .or_else(|| beyond(first))
            .or_else(|| beyond(then))
    }
}

impl Sides {
    fn of(paper: &Paper, half: &[i8], end: End, up: Vec3) -> Sides {
        let mut sides = Sides::default();
        let mut over: Vec<Vec<usize>> = vec![Vec::new(); half.len()];
        let mut under: Vec<Vec<usize>> = vec![Vec::new(); half.len()];
        for contact in paper.contacts_at(end) {
            let (lower, upper) = if paper.lo_above(contact, end, up) {
                (contact.hi, contact.lo)
            } else {
                (contact.lo, contact.hi)
            };
            over[lower].push(upper);
            under[upper].push(lower);
            match (half[lower] != 0, half[upper] != 0) {
                (true, false) => {
                    sides.touching.insert((lower, upper), true);
                }
                (false, true) => {
                    sides.touching.insert((upper, lower), false);
                }
                _ => {}
            }
        }
        for side in [1, -1] {
            let above = reached(half, side, &over);
            let below = reached(half, side, &under);
            for panel in 0..half.len() {
                if above[panel] != below[panel] {
                    sides.beyond.insert((side, panel), above[panel]);
                }
            }
        }
        sides
    }
}

/// The body's panels found by going from one half of the point to the `next`
/// layer, and on through the body's own.
fn reached(half: &[i8], side: i8, next: &[Vec<usize>]) -> Vec<bool> {
    let mut seen = vec![false; half.len()];
    let mut queue: Vec<usize> = (0..half.len()).filter(|&k| half[k] == side).collect();
    while let Some(at) = queue.pop() {
        for &panel in &next[at] {
            if half[panel] == 0 && !seen[panel] {
                seen[panel] = true;
                queue.push(panel);
            }
        }
    }
    seen
}

/// A panel at one moment, looked at square to the plane the point turns in.
struct Flat<'a> {
    ring: &'a [usize],
    /// Its corners there, in ring order.
    corners: Vec<Point>,
    heights: Vec<f64>,
    /// The same corners, counter-clockwise.
    outline: Vec<Point>,
    bounds: [f64; 4],
}

impl<'a> Flat<'a> {
    fn of(ring: &'a [usize], place: &[Vec3]) -> Flat<'a> {
        let corners: Vec<Point> = ring.iter().map(|&v| [place[v][0], place[v][1]]).collect();
        let outline = convex::normalize(&corners);
        Flat {
            ring,
            heights: ring.iter().map(|&v| place[v][2]).collect(),
            bounds: convex::bounding_box(&outline),
            corners,
            outline,
        }
    }

    fn weights(&self, at: Point) -> Weights {
        self.ring
            .iter()
            .copied()
            .zip(affine_weights(&self.corners, at))
            .collect()
    }

    fn height(&self, at: Point) -> f64 {
        dense::dot(&affine_weights(&self.corners, at), &self.heights)
    }
}
