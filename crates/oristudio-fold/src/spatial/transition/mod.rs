//! How paper gets from one state to another: the motion a film of a sequence
//! plays between two of its steps (`implementation-plans/fold-video-export.md`).

use std::fmt;

use serde::Serialize;

use crate::spatial::pose::Vec3;
use crate::spatial::poses::StatePoses;

mod clearance;
mod dense;
mod linkage;
mod paper;
mod reverse;
mod walls;

use clearance::{Layers, Places, deepest_cut};
use linkage::Linkage;
use paper::{End, Paper};
use reverse::Reverse;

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
}

impl fmt::Display for CutReason {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        write!(f, "{self:?}")
    }
}

/// Measurements of one attempt, for the corpus check.
#[derive(Debug, Clone, Default, Serialize)]
pub struct Trial {
    pub panels: usize,
    pub vertices: usize,
    pub plates: usize,
    pub joints: usize,
    pub rings: bool,
    pub cut_depth: f64,
    pub order_depth: f64,
    pub end_gap: f64,
    pub stretch: f64,
    pub usual_stretch: f64,
    pub angle: f64,
    pub cut_pair: Option<([usize; 2], f64, [i8; 2])>,
    pub family: &'static str,
    #[serde(skip)]
    pub picture: Picture,
}

/// What the harness draws.
#[derive(Debug, Clone, Default)]
pub struct Picture {
    pub rings: Vec<Vec<usize>>,
    pub places: Vec<Vec<Vec3>>,
    /// lower, upper as +z sees them at the start / goal
    pub start_orders: Vec<[usize; 2]>,
    pub goal_orders: Vec<[usize; 2]>,
    /// panel pairs' seams: a, b, folded at start, folded at goal
    pub seams: Vec<([usize; 2], bool, bool)>,
    pub half: Vec<i8>,
}

fn picture(paper: &Paper, places: &[Vec<Vec3>]) -> Picture {
    let orders = |end: End| {
        paper
            .contacts_at(end)
            .iter()
            .map(|c| {
                let up = paper.pose(c.hi, end).normal()[2] > 0.0;
                if c.on_front == up {
                    [c.hi, c.lo]
                } else {
                    [c.lo, c.hi]
                }
            })
            .collect()
    };
    Picture {
        rings: paper.panels.iter().map(|p| p.ring.clone()).collect(),
        places: places.to_vec(),
        start_orders: orders(End::Start),
        goal_orders: orders(End::Goal),
        seams: paper
            .seams
            .iter()
            .map(|s| (s.ends, s.start != 0, s.goal != 0))
            .collect(),
        half: Vec::new(),
    }
}

pub fn rigid_trial(
    material: &StatePoses,
    from: &StatePoses,
    to: &StatePoses,
) -> (Trial, Result<(), CutReason>) {
    let mut trial = Trial::default();
    let result = run(material, from, to, &mut trial);
    (trial, result)
}

fn run(
    material: &StatePoses,
    from: &StatePoses,
    to: &StatePoses,
    trial: &mut Trial,
) -> Result<(), CutReason> {
    let paper = Paper::read(material, from, to)?;
    trial.panels = paper.panels.len();
    trial.vertices = paper.points.len();
    if let Ok(reverse) = Reverse::of(&paper) {
        trial.family = "reverse";
        return run_reverse(&paper, &reverse, trial);
    }
    trial.family = "rigid";
    let linkage = Linkage::of(&paper)?;
    trial.plates = linkage.plates;
    trial.joints = linkage.joints.len();
    trial.rings = linkage.has_rings();
    let mut shares: Vec<f64> = (0..=32).map(|k| f64::from(k) / 32.0).collect();
    shares.insert(1, 1e-3);
    shares.insert(shares.len() - 1, 1.0 - 1e-3);
    let path = linkage.path(&shares)?;
    trial.picture = picture(
        &paper,
        &path
            .iter()
            .map(|turns| {
                let poses = linkage.plate_poses(turns);
                let mut points = vec![[0.0; 3]; paper.points.len()];
                for (k, panel) in paper.panels.iter().enumerate() {
                    let pose = poses[linkage.plate_of[k]].compose(&panel.start);
                    for &v in &panel.ring {
                        points[v] = pose.apply2(paper.points[v]);
                    }
                }
                points
            })
            .collect::<Vec<_>>(),
    );
    let places: Vec<Places> = path
        .iter()
        .map(|turns| {
            let poses = linkage.plate_poses(turns);
            paper
                .panels
                .iter()
                .enumerate()
                .map(|(k, panel)| -> Vec<Vec3> {
                    let pose = poses[linkage.plate_of[k]].compose(&panel.start);
                    panel
                        .ring
                        .iter()
                        .map(|&v| pose.apply2(paper.points[v]))
                        .collect()
                })
                .collect()
        })
        .collect();
    let apart = |a: usize, b: usize| linkage.plate_of[a] != linkage.plate_of[b];
    let last = places.len() - 1;
    for (end, near) in [(End::Start, 1), (End::Goal, last - 1)] {
        let layers = Layers::of(&paper, end, apart);
        if let Some((_, depth)) = layers.worst(&places[near]) {
            trial.order_depth = trial.order_depth.max(depth);
        }
    }
    for now in &places[2..last - 1] {
        if let Some(cut) = deepest_cut(now, 1e-7, apart) {
            trial.cut_depth = trial.cut_depth.max(cut.depth);
        }
    }
    if trial.cut_depth > 1e-6 {
        return Err(CutReason::Crossing);
    }
    if trial.order_depth > 1e-6 {
        return Err(CutReason::Order);
    }
    Ok(())
}

fn run_reverse(paper: &Paper, reverse: &Reverse, trial: &mut Trial) -> Result<(), CutReason> {
    const KNOTS: usize = 32;
    trial.angle = reverse.angle();
    let (path, stretch) = reverse.path(KNOTS)?;
    trial.stretch = stretch.worst;
    trial.usual_stretch = stretch.usual;
    trial.picture = picture(paper, &path);
    trial.picture.half = reverse.half().to_vec();
    let places: Vec<Places> = path
        .iter()
        .map(|points| {
            paper
                .panels
                .iter()
                .map(|panel| panel.ring.iter().map(|&v| points[v]).collect())
                .collect()
        })
        .collect();
    let goal = reverse::place(paper, End::Goal);
    for (at, want) in [
        (&path[0], reverse::place(paper, End::Start)),
        (&path[KNOTS], goal),
    ] {
        for (a, b) in at.iter().zip(&want) {
            trial.end_gap = trial.end_gap.max(crate::spatial::pose::distance(*a, *b));
        }
    }
    let apart = |a: usize, b: usize| reverse.apart(a, b);
    for (end, near) in [(End::Start, 1), (End::Goal, KNOTS - 1)] {
        let layers = Layers::of(paper, end, apart);
        if let Some((_, depth)) = layers.worst(&places[near]) {
            trial.order_depth = trial.order_depth.max(depth);
        }
    }
    for (k, now) in places.iter().enumerate().take(KNOTS).skip(1) {
        if let Some(cut) = deepest_cut(now, 1e-5, apart) {
            if cut.depth > trial.cut_depth {
                trial.cut_pair = Some((
                    cut.panels,
                    k as f64 / KNOTS as f64,
                    cut.panels.map(|p| reverse.half()[p]),
                ));
            }
            trial.cut_depth = trial.cut_depth.max(cut.depth);
        }
    }
    if trial.end_gap > 1e-6 {
        return Err(CutReason::OtherPaper);
    }
    if trial.stretch > 0.25 {
        return Err(CutReason::Strain);
    }
    if trial.cut_depth > 1e-3 {
        return Err(CutReason::Crossing);
    }
    if trial.order_depth > 1e-3 {
        return Err(CutReason::Order);
    }
    Ok(())
}
