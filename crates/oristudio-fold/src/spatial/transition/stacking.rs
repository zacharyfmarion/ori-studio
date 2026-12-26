//! Which panels lie together, and in what order, for a painter to draw them:
//! panels of one plane are painted by their order, planes by how near they
//! are.

use std::collections::{BTreeMap, BTreeSet};

use crate::spatial::pose::{Vec3, dot, sub};

use super::linkage::find;
use super::paper::{Contact, End, Paper, Seam, ring_normal};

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
        )
    }

    /// The paper on its way through `moments`, which leave out both ends.
    pub(super) fn moving(paper: &Paper, moments: &[Vec<Vec3>]) -> Stacking {
        let planes = companions(paper, moments);
        let normals: Vec<Vec3> = moments
            .get(moments.len() / 2)
            .map(|places| {
                paper
                    .panels
                    .iter()
                    .map(|panel| normal_at(&panel.ring, places))
                    .collect()
            })
            .unwrap_or_default();
        stacked(
            paper,
            &planes,
            &normals,
            paper.start_contacts.iter().chain(&paper.goal_contacts),
            |seam| seam.start == 0 && seam.goal == 0,
            |seam| {
                let angle = if seam.goal == 0 {
                    seam.start
                } else {
                    seam.goal
                };
                pen(angle, seam.creased[0])
            },
        )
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

/// Panels that keep together all the way, by a number each group shares: so
/// nearly in one plane that how near they are would not tell them apart.
fn companions(paper: &Paper, moments: &[Vec<Vec3>]) -> Vec<usize> {
    /// About 6°.
    const LEVEL: f64 = 0.994;
    /// As a share of the sheet.
    const OFF: f64 = 0.015;
    let off = OFF * extent(paper);
    let seen: Vec<Vec<(Vec3, Vec3)>> = paper
        .panels
        .iter()
        .map(|panel| {
            moments
                .iter()
                .map(|places| (normal_at(&panel.ring, places), centre(&panel.ring, places)))
                .collect()
        })
        .collect();
    let mut order: Vec<usize> = (0..paper.panels.len()).collect();
    order.sort_by(|&a, &b| paper.panels[b].area.total_cmp(&paper.panels[a].area));
    let mut leads: Vec<usize> = Vec::new();
    let mut plane = vec![0; paper.panels.len()];
    for k in order {
        let with = leads.iter().position(|&lead| {
            seen[k]
                .iter()
                .zip(&seen[lead])
                .all(|(a, b)| dot(a.0, b.0).abs() >= LEVEL && dot(sub(a.1, b.1), b.0).abs() <= off)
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
