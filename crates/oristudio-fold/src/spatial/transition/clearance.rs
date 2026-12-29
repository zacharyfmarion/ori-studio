//! Whether paper would pass through paper.
//!
//! Three checks, on the places the panels have at sampled moments. Between
//! the ends no panel may cut through another ([`deepest_cut`]), and no crease
//! may fold past flat, where its two sides would have swapped through each
//! other without ever being seen to cross ([`past_flat`]). Beside an end,
//! where panels still lie almost on each other, each must be on the side of
//! the other that the saved layer order says ([`Layers`]): a flap that
//! arrives on the wrong layer has passed through paper in the last instant,
//! which no sample between would show.

use std::f64::consts::PI;

use crate::spatial::FoldAngle;
use crate::spatial::pose::{Vec3, cross, dot, scale, sub, unit};

use super::paper::{Contact, End, Paper, Seam, affine_weights, height, ring_normal};

/// Where every panel is at one moment: its corners, in ring order.
pub(super) type Places = Vec<Vec<Vec3>>;

/// How far one panel cuts through another where they do so deepest, of those
/// `apart` says may meet; none when it is no more than `allowed`.
pub(super) fn deepest_cut(
    places: &Places,
    allowed: f64,
    apart: impl Fn(usize, usize) -> bool,
) -> Option<f64> {
    let plates: Vec<Plate> = places.iter().map(|ring| Plate::of(ring)).collect();
    let mut order: Vec<usize> = (0..plates.len()).collect();
    order.sort_by(|&a, &b| plates[a].low[0].total_cmp(&plates[b].low[0]));
    let mut deepest: Option<f64> = None;
    for (k, &a) in order.iter().enumerate() {
        for &b in &order[k + 1..] {
            if plates[b].low[0] > plates[a].high[0] - allowed {
                break;
            }
            if !plates[a].near(&plates[b], allowed) || !apart(a, b) {
                continue;
            }
            if let Some(depth) = cut_depth(&places[a], &plates[a], &places[b], &plates[b])
                && depth > deepest.unwrap_or(allowed)
            {
                deepest = Some(depth);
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

/// How far past flat a crease folds at most along `path`, in radians; 0 where
/// none does. Beyond flat the paper on its two sides has gone through itself,
/// though it only ever met along the crease.
pub(super) fn past_flat(
    paper: &Paper,
    path: &[Vec<Vec3>],
    apart: impl Fn(usize, usize) -> bool,
) -> f64 {
    paper
        .seams
        .iter()
        .filter(|seam| apart(seam.panels[0], seam.panels[1]))
        .map(|seam| {
            let mut last = seam.start as f64 / f64::from(FoldAngle::FULL_UNITS) * PI;
            let mut most = 0.0_f64;
            for places in path {
                let Some(angle) = fold_angle(paper, seam, places) else {
                    continue;
                };
                last = angle + 2.0 * PI * ((last - angle) / (2.0 * PI)).round();
                most = most.max(last.abs() - PI);
            }
            most
        })
        .fold(0.0, f64::max)
}

/// The angle between the panels of a crease, valley positive; none where one of
/// them has no area.
fn fold_angle(paper: &Paper, seam: &Seam, places: &[Vec3]) -> Option<f64> {
    let normal = |panel: usize| {
        let ring: Vec<Vec3> = paper.panels[panel]
            .ring
            .iter()
            .map(|&v| places[v])
            .collect();
        ring_normal(&ring)
    };
    let (a, b) = (normal(seam.panels[0])?, normal(seam.panels[1])?);
    let [p, q] = seam.ends.map(|v| places[v]);
    let axis = unit(sub(p, q))?;
    Some(dot(cross(a, b), axis).atan2(dot(a, b)))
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

    /// How far the pair furthest on the wrong side of each other is there; 0
    /// when every pair keeps its order.
    pub fn worst(&self, places: &Places) -> f64 {
        let normals = normals(places);
        self.pairs
            .iter()
            .filter_map(|pair| pair.gaps(places, &normals))
            .fold(0.0, |worst, [least, _]| worst.max(-least))
    }

    /// How far on the wrong side of each other a pair stands at the first of
    /// `moments` that sees it apart; 0 when every pair parts to its own side.
    /// Two panels that set off nearly together are still too close to tell
    /// just beside the end.
    pub fn parting(mut self, moments: impl IntoIterator<Item = Places>) -> f64 {
        /// Nearer than this everywhere, two panels still lie together.
        const APART: f64 = 1e-3;
        let mut worst = 0.0_f64;
        for places in moments {
            if self.pairs.is_empty() {
                break;
            }
            let normals = normals(&places);
            self.pairs.retain(|pair| {
                let Some([least, most]) = pair.gaps(&places, &normals) else {
                    return true;
                };
                if -least > APART {
                    worst = worst.max(-least);
                }
                most.max(-least) <= APART
            });
        }
        worst
    }
}

impl Pair<'_> {
    /// How far `lo` lies to the side of `hi` it belongs on, where that is
    /// least and where it is most; none where `hi` has no area.
    fn gaps(&self, places: &Places, normals: &[Option<Vec3>]) -> Option<[f64; 2]> {
        let Contact {
            lo, hi, on_front, ..
        } = *self.contact;
        let front = scale(normals[hi]?, if on_front { 1.0 } else { -1.0 });
        let gaps = self
            .lo_weights
            .iter()
            .zip(&self.hi_weights)
            .map(|(lo_weights, hi_weights)| {
                let gap = sub(
                    weighted(&places[lo], lo_weights),
                    weighted(&places[hi], hi_weights),
                );
                dot(gap, front)
            });
        Some(
            gaps.fold([f64::INFINITY, f64::NEG_INFINITY], |[least, most], gap| {
                [least.min(gap), most.max(gap)]
            }),
        )
    }
}

fn normals(places: &Places) -> Vec<Option<Vec3>> {
    places.iter().map(|ring| ring_normal(ring)).collect()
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

#[cfg(test)]
mod tests {
    use super::*;
    use crate::spatial::pose::Pose;
    use crate::spatial::transition::marks::Marks;
    use crate::spatial::transition::paper::Panel;

    const SQUARE: [[f64; 2]; 4] = [[0.0, 0.0], [1.0, 0.0], [1.0, 1.0], [0.0, 1.0]];

    /// Two squares, the second on the first one's front at the start.
    fn stacked() -> Paper {
        let panel = |first: usize| Panel {
            ring: (first..first + 4).collect(),
            start: Pose::IDENTITY,
            goal: Pose::IDENTITY,
            area: 1.0,
            planes: [0, 0],
        };
        Paper {
            points: SQUARE.repeat(2),
            panels: vec![panel(0), panel(4)],
            seams: Vec::new(),
            marks: Marks::default(),
            root: 0,
            start_contacts: vec![Contact {
                lo: 1,
                hi: 0,
                on_front: true,
                on_lo: SQUARE.to_vec(),
                on_hi: SQUARE.to_vec(),
            }],
            goal_contacts: Vec::new(),
        }
    }

    #[test]
    fn layers_are_judged_where_they_come_apart() {
        let paper = stacked();
        let at = |height: f64| -> Places {
            [0.0, height]
                .map(|z| SQUARE.map(|[x, y]| [x, y, z]).to_vec())
                .to_vec()
        };
        let parting = |heights: [f64; 3]| {
            Layers::of(&paper, End::Start, |_, _| true).parting(heights.map(at))
        };
        let near = |found: f64, want: f64| assert!((found - want).abs() < 1e-12, "{found}");
        near(parting([0.0, 2e-4, 0.1]), 0.0);
        near(parting([0.0, -2e-4, -0.1]), 0.1);
        // Where they go once they are apart is for the other checks to say.
        near(parting([0.0, 0.1, -0.1]), 0.0);
    }
}
