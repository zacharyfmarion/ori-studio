//! One sheet, two places: panels with the pose each has before and after the
//! motion.
//!
//! A panel lies in one face of the state before and in one of the state
//! after, and every pose and every crease's angle at either end is read from
//! those. A step mostly adds creases, so the panels are the faces of the state
//! that has more of them. A step that brings its own crease pattern can drop
//! some and add others: then the sheet is cut along both ([`Cut::across`]).

use std::collections::BTreeMap;
use std::f64::consts::PI;

use oristudio_geometry::convex;

use crate::import::arrangement::{Kind, Placed, refine};
use crate::pattern::{FaceId, Letter};
use crate::sheet::Sheet;
use crate::spatial::FoldAngle;
use crate::spatial::pose::{Pose, Vec3, cross, distance, dot, sub, unit};
use crate::spatial::poses::StatePoses;

use super::marks::Marks;
use super::{CutReason, MOST_PANELS};

pub(super) type Point = [f64; 2];

/// An overlap thinner than this shows no paper on paper: rounding where two
/// faces only share an edge.
const SLIVER: f64 = 1e-7;

/// A piece of the sheet that stays flat.
#[derive(Debug, Clone)]
pub(super) struct Panel {
    /// Its corners, counter-clockwise on the sheet: indices into
    /// [`Paper::points`].
    pub ring: Vec<usize>,
    pub start: Pose,
    pub goal: Pose,
    pub area: f64,
    /// The flat stack it lies in at the start, and at the goal: numbers that
    /// mean nothing beyond their own end.
    pub planes: [usize; 2],
}

/// A crease, or the line where a crease will be, with a panel on each side.
#[derive(Debug, Clone, Copy)]
pub(super) struct Seam {
    /// `ends` runs counter-clockwise around the first.
    pub panels: [usize; 2],
    pub ends: [usize; 2],
    /// Its angle at each end, in 1e-7°, valley positive.
    pub start: i64,
    pub goal: i64,
    /// Whether the paper is creased along it at each end.
    pub creased: [bool; 2],
}

impl Seam {
    /// How far it turns, in radians, valley positive.
    pub fn turn(&self) -> f64 {
        (self.goal - self.start) as f64 / f64::from(FoldAngle::FULL_UNITS) * PI
    }
}

/// Two panels lying on each other at one end of the motion.
#[derive(Debug, Clone)]
pub(super) struct Contact {
    pub lo: usize,
    pub hi: usize,
    /// Whether `lo` lies on `hi`'s front side.
    pub on_front: bool,
    /// The corners of their overlap, as sheet points of each.
    pub on_lo: Vec<Point>,
    pub on_hi: Vec<Point>,
}

/// Which end of the motion.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(super) enum End {
    Start,
    Goal,
}

#[derive(Debug, Clone)]
pub(super) struct Paper {
    pub points: Vec<Point>,
    pub panels: Vec<Panel>,
    pub seams: Vec<Seam>,
    pub marks: Marks,
    /// The panel the model is held by.
    pub root: usize,
    /// Pairs that lie on each other at the start, and at the end.
    pub start_contacts: Vec<Contact>,
    pub goal_contacts: Vec<Contact>,
}

/// The faces of the two states each panel lies in, by position.
type Within = [Vec<usize>; 2];

impl Paper {
    /// The panels of a sheet on its way from one state to another, and how
    /// they meet.
    pub fn read(from: &StatePoses, to: &StatePoses) -> Result<Paper, CutReason> {
        let [before, after] = [from, to].map(Placement::of);
        let (mut paper, mut within) = Paper::lying(&Cut::of(creased(from, to)), &before, &after)?;
        if !(before.hold(&paper, &within[0]) && after.hold(&paper, &within[1])) {
            (paper, within) = Paper::lying(&Cut::across(from, to)?, &before, &after)?;
        }
        let [in_before, in_after] = within;
        let seams = seams(&paper.panels, |[a, b], ends| {
            Some(Seam {
                panels: [a, b],
                ends,
                start: before.angle(in_before[a], in_before[b])?,
                goal: after.angle(in_after[a], in_after[b])?,
                creased: [in_before[a] != in_before[b], in_after[a] != in_after[b]],
            })
        })?;
        Ok(Paper {
            seams,
            marks: Marks::read(from, to),
            start_contacts: paper.contacts(End::Start, &before, &in_before),
            goal_contacts: paper.contacts(End::Goal, &after, &in_after),
            ..paper
        })
    }

    /// The faces of the state that has more of them, each where its middle
    /// lies: near enough to see what stays put, and nothing of how they meet.
    pub fn loose(from: &StatePoses, to: &StatePoses) -> Result<Paper, CutReason> {
        let [before, after] = [from, to].map(Placement::of);
        Ok(Paper::lying(&Cut::of(creased(from, to)), &before, &after)?.0)
    }

    fn lying(
        cut: &Cut,
        before: &Placement<'_>,
        after: &Placement<'_>,
    ) -> Result<(Paper, Within), CutReason> {
        let mut panels = Vec::with_capacity(cut.panels.len());
        let mut within = [(); 2].map(|()| Vec::with_capacity(cut.panels.len()));
        for (face, ring) in &cut.panels {
            let outline: Vec<Point> = ring.iter().map(|&v| cut.points[v]).collect();
            let centre = mean(&outline);
            let start = before.holding(*face, centre)?;
            let goal = after.holding(*face, centre)?;
            within[0].push(start);
            within[1].push(goal);
            let [start, goal] = [&before.state.faces[start], &after.state.faces[goal]];
            panels.push(Panel {
                area: convex::signed_area(&outline).abs(),
                ring: ring.clone(),
                start: start.pose,
                goal: goal.pose,
                planes: [start.plane, goal.plane],
            });
        }
        let paper = Paper {
            points: cut.points.clone(),
            panels,
            seams: Vec::new(),
            marks: Marks::default(),
            root: cut.root,
            start_contacts: Vec::new(),
            goal_contacts: Vec::new(),
        };
        Ok((paper, within))
    }

    pub fn outline(&self, panel: usize) -> Vec<Point> {
        self.panels[panel]
            .ring
            .iter()
            .map(|&v| self.points[v])
            .collect()
    }

    pub fn pose(&self, panel: usize, end: End) -> &Pose {
        match end {
            End::Start => &self.panels[panel].start,
            End::Goal => &self.panels[panel].goal,
        }
    }

    /// Every vertex where the panels put it at one end.
    pub fn places(&self, end: End) -> Vec<Vec3> {
        let mut points = vec![[0.0; 3]; self.points.len()];
        for (k, panel) in self.panels.iter().enumerate() {
            let pose = self.pose(k, end);
            for &v in &panel.ring {
                points[v] = pose.apply2(self.points[v]);
            }
        }
        points
    }

    /// Whether a panel lies at the goal where it does at the start.
    pub fn stays(&self, panel: usize) -> bool {
        const SAME: f64 = 1e-7;
        let Panel {
            ring, start, goal, ..
        } = &self.panels[panel];
        ring.iter()
            .all(|&v| distance(start.apply2(self.points[v]), goal.apply2(self.points[v])) < SAME)
    }

    /// What takes the frame the motion starts in to the goal's, when `panel`
    /// is where it started once the motion is over.
    pub fn landing(&self, panel: usize) -> Pose {
        if self.stays(panel) {
            return Pose::IDENTITY;
        }
        let panel = &self.panels[panel];
        panel.goal.compose(&panel.start.inverse())
    }

    /// The largest of the panels `which` picks.
    pub fn largest(&self, which: impl Fn(usize) -> bool) -> Option<usize> {
        (0..self.panels.len())
            .filter(|&k| which(k))
            .max_by(|&a, &b| self.panels[a].area.total_cmp(&self.panels[b].area))
    }

    /// Whether a contact's `lo` lies on the `up` side of its `hi`.
    pub fn lo_above(&self, contact: &Contact, end: End, up: Vec3) -> bool {
        contact.on_front == (dot(self.pose(contact.hi, end).normal(), up) > 0.0)
    }

    pub fn contacts_at(&self, end: End) -> &[Contact] {
        match end {
            End::Start => &self.start_contacts,
            End::Goal => &self.goal_contacts,
        }
    }

    /// The line a seam folds along where the motion starts: a point on it
    /// and the direction about which turning the second panel raises it to
    /// the first's front.
    pub fn hinge(&self, seam: &Seam) -> Option<(Vec3, Vec3)> {
        let pose = &self.panels[seam.panels[0]].start;
        let [p, q] = seam.ends.map(|v| pose.apply2(self.points[v]));
        Some((p, unit(sub(p, q))?))
    }

    fn contacts(&self, end: End, placed: &Placement<'_>, within: &[usize]) -> Vec<Contact> {
        let mut children: BTreeMap<usize, Vec<usize>> = BTreeMap::new();
        for (panel, &face) in within.iter().enumerate() {
            children.entry(face).or_default().push(panel);
        }
        let outlines: Vec<Vec<Point>> = (0..self.panels.len()).map(|k| self.outline(k)).collect();
        let mut contacts = Vec::new();
        for &[lo_face, hi_face, on_front] in placed.sides.iter() {
            let (Some(los), Some(his)) = (children.get(&lo_face), children.get(&hi_face)) else {
                continue;
            };
            for &hi in his {
                let to_hi = self.pose(hi, end).inverse();
                let window = &outlines[hi];
                let bounds = convex::bounding_box(window);
                for &lo in los {
                    let carry = to_hi.compose(self.pose(lo, end));
                    // Counter-clockwise again where the two face opposite ways.
                    let subject = convex::normalize(&sheet_images(&carry, &outlines[lo]));
                    if !convex::boxes_overlap(&convex::bounding_box(&subject), &bounds, SLIVER) {
                        continue;
                    }
                    let on_hi = convex::clip(&subject, window);
                    if on_hi.len() < 3 || convex::width(&on_hi) < SLIVER {
                        continue;
                    }
                    contacts.push(Contact {
                        lo,
                        hi,
                        on_front: on_front == 1,
                        on_lo: sheet_images(&carry.inverse(), &on_hi),
                        on_hi,
                    });
                }
            }
        }
        contacts
    }
}

/// The state that has more faces.
fn creased<'a>(from: &'a StatePoses, to: &'a StatePoses) -> &'a StatePoses {
    if from.faces.len() > to.faces.len() {
        from
    } else {
        to
    }
}

/// The sheet in pieces.
struct Cut {
    points: Vec<Point>,
    /// Each piece's corners, counter-clockwise, and the face it is, if it is
    /// one.
    panels: Vec<(Option<FaceId>, Vec<usize>)>,
    /// The piece the model is held by.
    root: usize,
}

impl Cut {
    /// Along the creases of one state.
    fn of(state: &StatePoses) -> Cut {
        Cut {
            points: state.sheet_points.iter().map(|p| [p.x, p.y]).collect(),
            panels: state
                .faces
                .iter()
                .map(|face| {
                    let ring = face.ring.iter().map(|v| v.index()).collect();
                    (Some(face.id), ring)
                })
                .collect(),
            root: state
                .faces
                .iter()
                .position(|face| face.id == state.root)
                .unwrap_or(0),
        }
    }

    /// Along the creases of both.
    fn across(from: &StatePoses, to: &StatePoses) -> Result<Cut, CutReason> {
        let creases: Vec<Placed> = [from, to]
            .iter()
            .flat_map(|state| &state.creases)
            .map(|crease| Placed {
                ends: [[crease.from.x, crease.from.y], [crease.to.x, crease.to.y]],
                // One kind for all but the border: where two run together they are one.
                kind: match crease.letter {
                    None => Kind::Border,
                    Some(_) => Kind::Flat(Letter::Valley),
                },
                segment: 0,
            })
            .collect();
        let graph = Sheet::patch(to.outline.clone())
            .ok()
            .and_then(|sheet| refine(&creases, &sheet).ok())
            .ok_or(CutReason::OtherPaper)?;
        if graph.faces.len() > MOST_PANELS {
            return Err(CutReason::TooLarge);
        }
        let mut cut = Cut {
            points: graph.vertices,
            panels: graph.faces.into_iter().map(|ring| (None, ring)).collect(),
            root: 0,
        };
        let held = Placement::of(to);
        let root = held.by_id.get(&to.root).copied();
        cut.root = (0..cut.panels.len())
            .find(|&k| held.holding(None, mean(&cut.outline(k))).ok() == root)
            .unwrap_or(0);
        Ok(cut)
    }

    fn outline(&self, panel: usize) -> Vec<Point> {
        self.panels[panel]
            .1
            .iter()
            .map(|&v| self.points[v])
            .collect()
    }
}

/// A state's faces, looked up by where they lie on the sheet.
struct Placement<'a> {
    state: &'a StatePoses,
    outlines: Vec<Vec<Point>>,
    bounds: Vec<[f64; 4]>,
    by_id: BTreeMap<FaceId, usize>,
    /// The angle between two neighbouring faces.
    angles: BTreeMap<(usize, usize), i64>,
    /// `lo, hi, side`, by position.
    sides: Vec<[usize; 3]>,
}

impl<'a> Placement<'a> {
    fn of(state: &'a StatePoses) -> Placement<'a> {
        let points: Vec<Point> = state.sheet_points.iter().map(|p| [p.x, p.y]).collect();
        let outlines: Vec<Vec<Point>> = state
            .faces
            .iter()
            .map(|face| face.ring.iter().map(|v| points[v.index()]).collect())
            .collect();
        let bounds = outlines
            .iter()
            .map(|ring| convex::bounding_box(ring))
            .collect();
        let by_id: BTreeMap<FaceId, usize> = state
            .faces
            .iter()
            .enumerate()
            .map(|(k, face)| (face.id, k))
            .collect();
        let mut beside: BTreeMap<(usize, usize), Vec<usize>> = BTreeMap::new();
        for (k, face) in state.faces.iter().enumerate() {
            for [a, b] in edges(&face.ring) {
                beside
                    .entry(ordered(a.index(), b.index()))
                    .or_default()
                    .push(k);
            }
        }
        let mut angles = BTreeMap::new();
        for crease in &state.creases {
            let [a, b] = crease.vertices;
            if let (Some(&[f, g]), Some(units)) = (
                beside
                    .get(&ordered(a.index(), b.index()))
                    .map(Vec::as_slice),
                crease.units,
            ) {
                angles.insert(ordered(f, g), units);
            }
        }
        let sides = state
            .sides
            .chunks_exact(3)
            .filter_map(|side| {
                Some([
                    *by_id.get(&FaceId(side[0]))?,
                    *by_id.get(&FaceId(side[1]))?,
                    side[2] as usize,
                ])
            })
            .collect();
        Placement {
            state,
            outlines,
            bounds,
            by_id,
            angles,
            sides,
        }
    }

    /// The face a sheet point lies in: the one of that id where it still
    /// holds the point, else whichever does.
    fn holding(&self, id: Option<FaceId>, at: Point) -> Result<usize, CutReason> {
        /// On a crease, the face on either side of it holds the point.
        const ON_CREASE: f64 = 1e-6;
        let box_of_point = [at[0], at[1], at[0], at[1]];
        let holds = |k: usize| {
            convex::boxes_overlap(&self.bounds[k], &box_of_point, ON_CREASE)
                && convex::contains_point(&self.outlines[k], at, -ON_CREASE)
        };
        id.and_then(|id| self.by_id.get(&id).copied())
            .filter(|&k| holds(k))
            .or_else(|| (0..self.state.faces.len()).find(|&k| holds(k)))
            .ok_or(CutReason::OtherPaper)
    }

    /// Whether each panel lies whole in the face named for it.
    fn hold(&self, paper: &Paper, within: &[usize]) -> bool {
        /// Rounding: no crease is this short.
        const ROUNDING: f64 = 1e-5;
        paper.panels.iter().zip(within).all(|(panel, &face)| {
            panel
                .ring
                .iter()
                .all(|&v| convex::contains_point(&self.outlines[face], paper.points[v], -ROUNDING))
        })
    }

    /// The angle between two faces that share an edge; 0 inside one face.
    fn angle(&self, a: usize, b: usize) -> Option<i64> {
        if a == b {
            return Some(0);
        }
        self.angles.get(&ordered(a, b)).copied()
    }
}

fn seams(
    panels: &[Panel],
    read: impl Fn([usize; 2], [usize; 2]) -> Option<Seam>,
) -> Result<Vec<Seam>, CutReason> {
    let mut first: BTreeMap<(usize, usize), (usize, [usize; 2])> = BTreeMap::new();
    let mut seams = Vec::new();
    for (k, panel) in panels.iter().enumerate() {
        for [a, b] in edges(&panel.ring) {
            let key = ordered(a, b);
            match first.get(&key) {
                None => {
                    first.insert(key, (k, [a, b]));
                }
                Some(&(other, ends)) => {
                    seams.push(read([other, k], ends).ok_or(CutReason::OtherPaper)?);
                }
            }
        }
    }
    Ok(seams)
}

fn edges<T: Copy>(ring: &[T]) -> impl Iterator<Item = [T; 2]> + '_ {
    (0..ring.len()).map(move |k| [ring[k], ring[(k + 1) % ring.len()]])
}

fn ordered(a: usize, b: usize) -> (usize, usize) {
    (a.min(b), a.max(b))
}

pub(super) fn mean(points: &[Point]) -> Point {
    let n = points.len().max(1) as f64;
    let sum = points
        .iter()
        .fold([0.0, 0.0], |s, p| [s[0] + p[0], s[1] + p[1]]);
    [sum[0] / n, sum[1] / n]
}

/// The normal of a flat ring of points; none for a ring with no area.
pub(super) fn ring_normal(ring: &[Vec3]) -> Option<Vec3> {
    let origin = *ring.first()?;
    let mut normal = [0.0; 3];
    for pair in ring.windows(2) {
        let part = cross(sub(pair[0], origin), sub(pair[1], origin));
        normal = [
            normal[0] + part[0],
            normal[1] + part[1],
            normal[2] + part[2],
        ];
    }
    unit(normal)
}

/// How far `p` lies on the `normal` side of the plane through `origin`.
pub(super) fn height(p: Vec3, origin: Vec3, normal: Vec3) -> f64 {
    dot(sub(p, origin), normal)
}

/// A sheet point placed by an affine image of its panel given at the ring's
/// corners: the corners' weights that make it.
pub(super) fn affine_weights(ring: &[Point], at: Point) -> Vec<f64> {
    // Least squares over the ring: w = 1/n + (p - c)ᵀ (Σ d dᵀ)⁻¹ dₖ.
    let centre = mean(ring);
    let [mut xx, mut xy, mut yy] = [0.0; 3];
    for p in ring {
        let d = [p[0] - centre[0], p[1] - centre[1]];
        xx += d[0] * d[0];
        xy += d[0] * d[1];
        yy += d[1] * d[1];
    }
    let det = xx * yy - xy * xy;
    let e = [at[0] - centre[0], at[1] - centre[1]];
    let g = [(yy * e[0] - xy * e[1]) / det, (xx * e[1] - xy * e[0]) / det];
    let share = 1.0 / ring.len() as f64;
    ring.iter()
        .map(|p| share + g[0] * (p[0] - centre[0]) + g[1] * (p[1] - centre[1]))
        .collect()
}

/// Sheet points carried onto the sheet of a panel they lie flat on.
fn sheet_images(carry: &Pose, points: &[Point]) -> Vec<Point> {
    points
        .iter()
        .map(|&p| {
            let q = carry.apply2(p);
            [q[0], q[1]]
        })
        .collect()
}
