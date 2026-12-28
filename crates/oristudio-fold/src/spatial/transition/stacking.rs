//! Which panels lie together, and in what order, for a painter to draw them:
//! panels of one plane are painted by their order, planes by how near they
//! are.

use std::collections::{BTreeMap, BTreeSet};
use std::ops::Range;

use crate::spatial::pose::{Vec3, cross, distance, dot, norm, sub};

use super::clearance::weighted;
use super::linkage::find;
use super::paper::{Contact, End, Panel, Paper, Seam, affine_weights, mean, ring_normal};

/// What a panel's edge is drawn as.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
#[repr(u8)]
pub enum PanelEdge {
    /// Paper goes on across it, and no crease shows.
    None = 0,
    Border = 1,
    Mountain = 2,
    Valley = 3,
    /// A crease that lies flat.
    Crease = 4,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Stacking {
    /// Each panel's plane.
    pub plane: Vec<usize>,
    /// Each panel's layer, numbered over every plane: panels that are one
    /// flat piece share one.
    pub layer: Vec<usize>,
    /// Per plane, the panel whose front the orders are read from.
    pub lead: Vec<usize>,
    /// Panels `under, over`: one pair for each two layers of a plane that lie
    /// on each other.
    pub orders: Vec<[usize; 2]>,
    /// For every corner of every panel, one panel after another, what the
    /// edge to the panel's next corner is drawn as.
    pub edges: Vec<PanelEdge>,
    /// Which of the paper's partial creases are drawn.
    pub marks: Range<usize>,
}

impl Stacking {
    /// The paper as it lies at one end.
    pub(super) fn at(paper: &Paper, end: End) -> Stacking {
        let index = match end {
            End::Start => 0,
            End::Goal => 1,
        };
        let angle = |seam: &Seam| [seam.start, seam.goal][index];
        let planes: Vec<usize> = paper.panels.iter().map(|p| p.planes[index]).collect();
        let normals: Vec<Vec3> = (0..paper.panels.len())
            .map(|k| paper.pose(k, end).normal())
            .collect();
        stacked(
            paper,
            &planes,
            &normals,
            paper.contacts_at(end).iter(),
            |seam| angle(seam) == 0,
            |seam| pen(angle(seam), seam.creased[index]),
            paper.marks.at(end),
        )
    }

    /// The paper on its way between the ends of `path`: one order after
    /// another, each with the first moment it is for. At those that
    /// `lies_as_at_an_end`, that end's order draws it, and none of these.
    pub(super) fn moving(
        paper: &Paper,
        path: &[Vec<Vec3>],
        lies_as_at_an_end: impl Fn(usize) -> bool,
    ) -> Vec<(usize, Stacking)> {
        let seen = Seen::of(paper, path);
        let stretches = stretches(&seen, 1..path.len() - 1, lies_as_at_an_end);
        let together = |stretches: &[Stretch], contact: &Contact| {
            let mut planes = stretches.iter().map(|stretch| &stretch.planes);
            planes.all(|planes| planes[contact.lo] == planes[contact.hi])
        };
        let order = |k: usize| {
            let Stretch { moments, planes } = &stretches[k];
            // Two that parted can be on each other again, the other way.
            let since_start = paper.start_contacts.iter();
            let since_start = since_start.filter(|c| together(&stretches[..k], c));
            let until_goal = paper.goal_contacts.iter();
            let until_goal = until_goal.filter(|c| together(&stretches[k + 1..], c));
            stacked(
                paper,
                planes,
                &seen.normals((moments.start + moments.end) / 2),
                since_start.chain(until_goal),
                |seam| seam.start == 0 && seam.goal == 0,
                |seam| {
                    let angle = if seam.goal == 0 {
                        seam.start
                    } else {
                        seam.goal
                    };
                    pen(angle, seam.creased[0])
                },
                paper.marks.moving.clone(),
            )
        };
        let orders = (0..stretches.len()).map(|k| (stretches[k].moments.start, order(k)));
        orders.collect()
    }
}

fn pen(angle: i64, creased: bool) -> PanelEdge {
    match angle.signum() {
        1 => PanelEdge::Valley,
        -1 => PanelEdge::Mountain,
        _ if creased => PanelEdge::Crease,
        _ => PanelEdge::None,
    }
}

fn normal_at(ring: &[usize], places: &[Vec3]) -> Vec3 {
    let corners: Vec<Vec3> = ring.iter().map(|&v| places[v]).collect();
    ring_normal(&corners).unwrap_or([0.0, 0.0, 1.0])
}

/// Every panel on its way.
struct Seen<'a> {
    paper: &'a Paper,
    path: &'a [Vec<Vec3>],
    /// For each panel, which way it faces at each moment, and its middle.
    panels: Vec<Vec<(Vec3, Vec3)>>,
    extent: f64,
}

impl<'a> Seen<'a> {
    fn of(paper: &'a Paper, path: &'a [Vec<Vec3>]) -> Seen<'a> {
        let panels = paper.panels.iter().map(|Panel { ring, .. }| {
            path.iter()
                .map(|places| (normal_at(ring, places), centre(ring, places)))
                .collect()
        });
        Seen {
            paper,
            path,
            panels: panels.collect(),
            extent: extent(paper),
        }
    }

    /// Whether two panels are so nearly in one plane that how near they are
    /// would not tell which hides the other.
    fn are_level(&self, a: usize, b: usize, moment: usize) -> bool {
        /// About 6°.
        const LEVEL: f64 = 0.994;
        /// As a share of the sheet.
        const OFF: f64 = 0.015;
        let [a, b] = [a, b].map(|panel| self.panels[panel][moment]);
        dot(a.0, b.0).abs() >= LEVEL && dot(sub(a.1, b.1), b.0).abs() <= OFF * self.extent
    }

    /// For each moment, how far two panels have come from lying on each other as
    /// they do at an end, in degrees or as good as.
    fn apart(&self, contact: &Contact) -> Vec<f64> {
        /// What the paper of the two is off each other at a degree, as a share
        /// of the sheet.
        const OFF: f64 = 0.003;
        let on = [(contact.lo, &contact.on_lo), (contact.hi, &contact.on_hi)];
        let middles = on.map(|(panel, overlap)| {
            let weights = affine_weights(&self.paper.outline(panel), mean(overlap));
            let ring = &self.paper.panels[panel].ring;
            move |moment: usize| {
                let corners: Vec<Vec3> = ring.iter().map(|&v| self.path[moment][v]).collect();
                weighted(&corners, &weights)
            }
        });
        let apart = |moment: usize| {
            let [lo, hi] = on.map(|(panel, _)| self.panels[panel][moment].0);
            let lean = norm(cross(lo, hi)).min(1.0).asin().to_degrees();
            let off = distance(middles[0](moment), middles[1](moment));
            lean.max(off / (OFF * self.extent))
        };
        (0..self.path.len()).map(apart).collect()
    }

    fn normals(&self, moment: usize) -> Vec<Vec3> {
        self.panels.iter().map(|seen| seen[moment].0).collect()
    }
}

/// A part of the way that one order can draw.
struct Stretch {
    moments: Range<usize>,
    /// The plane each panel is in all through it.
    planes: Vec<usize>,
}

/// Two planes with panels that lie on each other for a part of the way.
struct Meeting {
    planes: [usize; 2],
    /// For each moment, whether the panels touch, and whether one plane could
    /// still hold them.
    seen: Vec<[bool; 2]>,
}

impl Meeting {
    fn touch(&self, moments: &Range<usize>) -> bool {
        self.seen[moments.clone()].iter().any(|&[touch, _]| touch)
    }

    /// Whether one order can draw the planes all through `moments`: as two, or
    /// as one.
    fn allows(&self, moments: &Range<usize>) -> bool {
        !self.touch(moments) || self.seen[moments.clone()].iter().all(|&[_, near]| near)
    }
}

/// The way through `moments`, in as few stretches as can be. Mostly it is one:
/// what moves leaves all else at once, and stays away until it lands. But
/// where many folds open together some layers still lie on each other while
/// others are on their way, and then one plane has to become two.
fn stretches(
    seen: &Seen,
    moments: Range<usize>,
    lies_as_at_an_end: impl Fn(usize) -> bool,
) -> Vec<Stretch> {
    /// To here nothing but their order tells which of two panels is on top.
    const TOUCHING: f64 = 1.0;
    /// To here their order still tells it well.
    const NEAR: f64 = 3.0;
    let paper = seen.paper;
    let together = companions(seen, moments.clone());
    let contacts = paper.start_contacts.iter().chain(&paper.goal_contacts);
    let meetings: Vec<Meeting> = contacts
        .filter(|contact| together[contact.lo] != together[contact.hi])
        .map(|contact| {
            let apart = seen.apart(contact).into_iter().enumerate();
            Meeting {
                planes: [contact.lo, contact.hi].map(|panel| together[panel]),
                seen: apart
                    .map(|(m, apart)| {
                        let touch = apart <= TOUCHING && !lies_as_at_an_end(m);
                        [touch, apart <= NEAR]
                    })
                    .collect(),
            }
        })
        .filter(|meeting| meeting.touch(&moments))
        .collect();
    let mut stretches = Vec::new();
    let mut left = moments;
    while !left.is_empty() {
        let from = left.start;
        let holds = |end: usize| meetings.iter().all(|m| m.allows(&(from..end)));
        let mut ends = (from + 1..=left.end).rev();
        let end = ends.find(|&end| holds(end)).unwrap_or(from + 1);
        let mut root: Vec<usize> = (0..paper.panels.len()).collect();
        for meeting in meetings.iter().filter(|m| m.touch(&(from..end))) {
            let [a, b] = meeting.planes.map(|plane| find(&mut root, plane));
            root[a.max(b)] = a.min(b);
        }
        let planes = together.iter().map(|&plane| find(&mut root, plane));
        stretches.push(Stretch {
            planes: planes.collect(),
            moments: from..end,
        });
        left.start = end;
    }
    stretches
}

/// Panels that keep together through `moments`, by a number each group shares.
fn companions(seen: &Seen, moments: Range<usize>) -> Vec<usize> {
    let paper = seen.paper;
    let mut order: Vec<usize> = (0..paper.panels.len()).collect();
    order.sort_by(|&a, &b| paper.panels[b].area.total_cmp(&paper.panels[a].area));
    let mut leads: Vec<usize> = Vec::new();
    let mut plane = vec![0; paper.panels.len()];
    for k in order {
        let with = leads.iter().position(|&lead| {
            let mut moments = moments.clone();
            moments.all(|m| seen.are_level(k, lead, m))
        });
        plane[k] = with.unwrap_or_else(|| {
            leads.push(k);
            leads.len() - 1
        });
    }
    plane
}

fn centre(ring: &[usize], places: &[Vec3]) -> Vec3 {
    let mut sum = [0.0; 3];
    for &v in ring {
        for (s, x) in sum.iter_mut().zip(places[v]) {
            *s += x / ring.len() as f64;
        }
    }
    sum
}

/// How wide the sheet is.
pub(super) fn extent(paper: &Paper) -> f64 {
    let [x0, y0, x1, y1] = oristudio_geometry::convex::bounding_box(&paper.points);
    (x1 - x0).max(y1 - y0)
}

fn stacked<'a>(
    paper: &Paper,
    planes: &[usize],
    normals: &[Vec3],
    contacts: impl Iterator<Item = &'a Contact>,
    flat: impl Fn(&Seam) -> bool,
    pen: impl Fn(&Seam) -> PanelEdge,
    marks: Range<usize>,
) -> Stacking {
    let mut numbers: BTreeMap<usize, usize> = BTreeMap::new();
    let mut lead: Vec<usize> = Vec::new();
    let plane: Vec<usize> = planes
        .iter()
        .enumerate()
        .map(|(k, &plane)| {
            let at = *numbers.entry(plane).or_insert(lead.len());
            if at == lead.len() {
                lead.push(k);
            } else if paper.panels[k].area > paper.panels[lead[at]].area {
                lead[at] = k;
            }
            at
        })
        .collect();
    let pairs: Vec<[usize; 2]> = contacts
        .filter(|contact| plane[contact.lo] == plane[contact.hi])
        .map(|contact| {
            let (lo, hi) = (contact.lo, contact.hi);
            let aligned = dot(normals[hi], normals[lead[plane[hi]]]) > 0.0;
            if contact.on_front == aligned {
                [hi, lo]
            } else {
                [lo, hi]
            }
        })
        .collect();
    let (layer, orders) = layers(paper, &plane, &pairs, flat);
    Stacking {
        edges: edges(paper, pen),
        plane,
        layer,
        lead,
        orders,
        marks,
    }
}

/// Each panel's layer, and one pair for each two layers on each other.
fn layers(
    paper: &Paper,
    plane: &[usize],
    pairs: &[[usize; 2]],
    flat: impl Fn(&Seam) -> bool,
) -> (Vec<usize>, Vec<[usize; 2]>) {
    let mut root: Vec<usize> = (0..plane.len()).collect();
    for seam in paper.seams.iter().filter(|seam| flat(seam)) {
        let [a, b] = seam.panels;
        if plane[a] == plane[b] {
            let (a, b) = (find(&mut root, a), find(&mut root, b));
            root[a.max(b)] = a.min(b);
        }
    }
    let piece: Vec<usize> = (0..plane.len()).map(|k| find(&mut root, k)).collect();
    // Two pieces can pass over each other in one place and under in another:
    // such a piece has no one place in the order, so its panels each take
    // their own.
    let above: BTreeSet<(usize, usize)> = pairs
        .iter()
        .map(|&[under, over]| (piece[under], piece[over]))
        .collect();
    let woven: BTreeSet<usize> = above
        .iter()
        .filter(|&&(a, b)| a == b || above.contains(&(b, a)))
        .map(|&(a, _)| a)
        .collect();
    let mut numbers: BTreeMap<(usize, usize), usize> = BTreeMap::new();
    let layer: Vec<usize> = piece
        .iter()
        .enumerate()
        .map(|(k, &piece)| {
            let own = if woven.contains(&piece) { k } else { 0 };
            let next = numbers.len();
            *numbers.entry((piece, own)).or_insert(next)
        })
        .collect();
    let mut one_each: BTreeMap<(usize, usize), [usize; 2]> = BTreeMap::new();
    for &[under, over] in pairs {
        one_each
            .entry((layer[under], layer[over]))
            .or_insert([under, over]);
    }
    (layer, one_each.into_values().collect())
}

fn edges(paper: &Paper, pen: impl Fn(&Seam) -> PanelEdge) -> Vec<PanelEdge> {
    let mut first = Vec::with_capacity(paper.panels.len());
    let mut corners = 0;
    for panel in &paper.panels {
        first.push(corners);
        corners += panel.ring.len();
    }
    let mut edges = vec![PanelEdge::Border; corners];
    for seam in &paper.seams {
        let [from, to] = seam.ends;
        for (panel, from) in seam.panels.into_iter().zip([from, to]) {
            if let Some(k) = paper.panels[panel].ring.iter().position(|&v| v == from) {
                edges[first[panel] + k] = pen(seam);
            }
        }
    }
    edges
}
