//! Whether paper would pass through paper.
//!
//! Two checks, on the places the panels have at sampled moments. Between the
//! ends, no panel may cut through another. Beside an end, where panels still
//! lie almost on each other, each must be on the side of the other that the
//! saved layer order says: a flap that arrives on the wrong layer has passed
//! through paper in the last instant, which no sample between would show.

use std::collections::BTreeMap;

use crate::spatial::pose::{Vec3, cross, dot, scale, sub, unit};

use super::paper::{Contact, End, Paper, affine_weights, height, ring_normal};

/// Where every panel is at one moment: its corners, in ring order.
pub(super) type Places = Vec<Vec<Vec3>>;

/// One panel cutting through another.
#[derive(Debug, Clone, Copy, PartialEq)]
pub(super) struct Cut {
    pub panels: [usize; 2],
    /// How far the shallower of the two reaches through the other.
    pub depth: f64,
}

/// The deepest cut between panels `apart` says may meet; none when no panel
/// reaches more than `allowed` through another.
pub(super) fn deepest_cut(
    places: &Places,
    allowed: f64,
    apart: impl Fn(usize, usize) -> bool,
) -> Option<Cut> {
    let plates: Vec<Plate> = places.iter().map(|ring| Plate::of(ring)).collect();
    let mut order: Vec<usize> = (0..plates.len()).collect();
    order.sort_by(|&a, &b| plates[a].low[0].total_cmp(&plates[b].low[0]));
    let mut deepest: Option<Cut> = None;
    for (k, &a) in order.iter().enumerate() {
        for &b in &order[k + 1..] {
            if plates[b].low[0] > plates[a].high[0] - allowed {
                break;
            }
            if !plates[a].near(&plates[b], allowed) || !apart(a, b) {
                continue;
            }
            let floor = deepest.map_or(allowed, |cut| cut.depth);
            if let Some(depth) = cut_depth(&places[a], &plates[a], &places[b], &plates[b])
                && depth > floor
            {
                deepest = Some(Cut {
                    panels: [a.min(b), a.max(b)],
                    depth,
                });
            }
        }
    }
    deepest
}

struct Plate {
    low: Vec3,
    high: Vec3,
    normal: Option<Vec3>,
}

impl Plate {
    fn of(ring: &[Vec3]) -> Plate {
        let mut low = [f64::INFINITY; 3];
        let mut high = [f64::NEG_INFINITY; 3];
        for p in ring {
            for axis in 0..3 {
                low[axis] = low[axis].min(p[axis]);
                high[axis] = high[axis].max(p[axis]);
            }
        }
        Plate {
            low,
            high,
            normal: ring_normal(ring),
        }
    }

    fn near(&self, other: &Plate, margin: f64) -> bool {
        (0..3).all(|k| {
            self.low[k] <= other.high[k] - margin.min(0.0)
                && other.low[k] <= self.high[k] - margin.min(0.0)
        })
    }
}

/// How deep two convex panels cut into each other: the least of how far each
/// reaches past the other's plane, on its shorter side, and how long the
/// line is on which they meet.
fn cut_depth(a: &[Vec3], plate_a: &Plate, b: &[Vec3], plate_b: &Plate) -> Option<f64> {
    let (normal_a, normal_b) = (plate_a.normal?, plate_b.normal?);
    let past_b: Vec<f64> = a.iter().map(|&p| height(p, b[0], normal_b)).collect();
    let reach_a = shorter_side(&past_b);
    if reach_a <= 0.0 {
        return None;
    }
    let past_a: Vec<f64> = b.iter().map(|&p| height(p, a[0], normal_a)).collect();
    let reach_b = shorter_side(&past_a);
    if reach_b <= 0.0 {
        return None;
    }
    let along = unit(cross(normal_a, normal_b))?;
    let (low_a, high_a) = stretch(a, &past_b, along);
    let (low_b, high_b) = stretch(b, &past_a, along);
    let shared = high_a.min(high_b) - low_a.max(low_b);
    let depth = reach_a.min(reach_b).min(shared);
    (depth > 0.0).then_some(depth)
}

fn shorter_side(heights: &[f64]) -> f64 {
    let (low, high) = heights
        .iter()
        .fold((0.0_f64, 0.0_f64), |(l, h), &x| (l.min(x), h.max(x)));
    high.min(-low)
}

/// Where along the shared line a panel crosses the other's plane.
fn stretch(ring: &[Vec3], heights: &[f64], along: Vec3) -> (f64, f64) {
    let mut low = f64::INFINITY;
    let mut high = f64::NEG_INFINITY;
    let mut meet = |p: Vec3| {
        let at = dot(p, along);
        low = low.min(at);
        high = high.max(at);
    };
    for k in 0..ring.len() {
        let next = (k + 1) % ring.len();
        let (from, to) = (heights[k], heights[next]);
        if from == 0.0 {
            meet(ring[k]);
        }
        if from * to < 0.0 {
            let share = from / (from - to);
            let step = sub(ring[next], ring[k]);
            meet([
                ring[k][0] + step[0] * share,
                ring[k][1] + step[1] * share,
                ring[k][2] + step[2] * share,
            ]);
        }
    }
    (low, high)
}

/// The pairs lying on each other at one end, ready to be read at a moment
/// near it.
pub(super) struct Layers<'a> {
    pairs: Vec<Pair<'a>>,
}

struct Pair<'a> {
    contact: &'a Contact,
    /// For each corner of the overlap, the weights of each panel's own
    /// corners that place it.
    lo_weights: Vec<Vec<f64>>,
    hi_weights: Vec<Vec<f64>>,
}

impl<'a> Layers<'a> {
    pub fn of(paper: &'a Paper, end: End, apart: impl Fn(usize, usize) -> bool) -> Layers<'a> {
        let outlines: Vec<_> = (0..paper.panels.len()).map(|k| paper.outline(k)).collect();
        let pairs = paper
            .contacts_at(end)
            .iter()
            .filter(|contact| apart(contact.lo, contact.hi))
            .map(|contact| Pair {
                contact,
                lo_weights: contact
                    .on_lo
                    .iter()
                    .map(|&p| affine_weights(&outlines[contact.lo], p))
                    .collect(),
                hi_weights: contact
                    .on_hi
                    .iter()
                    .map(|&p| affine_weights(&outlines[contact.hi], p))
                    .collect(),
            })
            .collect();
        Layers { pairs }
    }

    /// The pair furthest on the wrong side of each other, and by how far;
    /// none when every pair keeps its order.
    pub fn worst(&self, places: &Places) -> Option<([usize; 2], f64)> {
        let mut normals: BTreeMap<usize, Option<Vec3>> = BTreeMap::new();
        let mut worst: Option<([usize; 2], f64)> = None;
        for pair in &self.pairs {
            let Contact {
                lo, hi, on_front, ..
            } = *pair.contact;
            let Some(normal) = *normals
                .entry(hi)
                .or_insert_with(|| ring_normal(&places[hi]))
            else {
                continue;
            };
            let front = scale(normal, if on_front { 1.0 } else { -1.0 });
            let past = pair
                .lo_weights
                .iter()
                .zip(&pair.hi_weights)
                .map(|(lo_weights, hi_weights)| {
                    let gap = sub(
                        weighted(&places[lo], lo_weights),
                        weighted(&places[hi], hi_weights),
                    );
                    -dot(gap, front)
                })
                .fold(f64::NEG_INFINITY, f64::max);
            if past > worst.map_or(0.0, |(_, depth)| depth) {
                worst = Some(([lo, hi], past));
            }
        }
        worst
    }
}

pub(super) fn weighted(corners: &[Vec3], weights: &[f64]) -> Vec3 {
    let mut p = [0.0; 3];
    for (corner, weight) in corners.iter().zip(weights) {
        for axis in 0..3 {
            p[axis] += corner[axis] * weight;
        }
    }
    p
}
