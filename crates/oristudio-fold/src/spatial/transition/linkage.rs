//! Paper as rigid plates joined by hinges.
//!
//! Panels whose shared creases keep their angle move as one plate; every
//! crease that turns is a hinge between two plates. Where hinges form a ring
//! (around the corner a squash or a petal fold turns on) their angles must
//! agree at every moment, or the ring would tear: [`Linkage::path`] finds
//! angles that do, all the way from one end to the other.

use std::collections::BTreeMap;
use std::f64::consts::PI;

use crate::spatial::pose::{Pose, Vec3, cross, distance, dot, norm, scale, sub};

use super::CutReason;
use super::dense::{self, Cholesky, Matrix};
use super::paper::Paper;

/// Two hinges on one line: how closely their directions and places agree.
const SAME_LINE: f64 = 1e-7;
/// How far apart a ring's two readings of one plate may lie.
const CLOSED: f64 = 1e-9;
/// The most one hinge may turn between two samples of a path before the path
/// is taken to have jumped from one way of folding to another.
const JUMP: f64 = PI / 3.0;

#[derive(Debug, Clone, Copy)]
pub(super) struct Joint {
    pub plates: [usize; 2],
    /// Where the motion starts: turning the second plate about this
    /// direction by a positive angle raises it to the first one's front.
    pub axis: Vec3,
    pub pivot: Vec3,
    /// How far it turns in all, in radians, signed as `axis` reads it.
    pub turn: f64,
}

/// A joint walked to place one plate from another.
#[derive(Debug, Clone, Copy)]
struct Branch {
    joint: usize,
    from: usize,
    to: usize,
    sign: f64,
}

#[derive(Debug, Clone)]
pub(super) struct Linkage {
    /// The plate each panel belongs to; the root panel's is 0.
    pub plate_of: Vec<usize>,
    pub plates: usize,
    pub joints: Vec<Joint>,
    /// Reaches every plate from the root's, nearest first.
    tree: Vec<Branch>,
    /// The joints the tree leaves out: each closes one ring.
    rings: Vec<usize>,
}

impl Linkage {
    pub fn of(paper: &Paper) -> Result<Linkage, CutReason> {
        let (plate_of, plates) = plates(paper);
        let mut joints: Vec<Joint> = Vec::new();
        for seam in paper.seams.iter().filter(|seam| seam.start != seam.goal) {
            let [a, b] = seam.panels.map(|panel| plate_of[panel]);
            if a == b {
                return Err(CutReason::Held);
            }
            let (point, axis) = paper.hinge(seam).ok_or(CutReason::OtherPaper)?;
            let (plates, axis) = if a < b {
                ([a, b], axis)
            } else {
                ([b, a], scale(axis, -1.0))
            };
            // The point of the line nearest the origin, so two stretches of
            // one line read alike.
            let pivot = sub(point, scale(axis, dot(axis, point)));
            let joint = Joint {
                plates,
                axis,
                pivot,
                turn: seam.turn(),
            };
            match joints.iter().find(|other| other.same_line(&joint)) {
                None => joints.push(joint),
                Some(other) if (other.turn_about(&joint) - joint.turn).abs() < 1e-9 => {}
                Some(_) => return Err(CutReason::Held),
            }
        }
        let (tree, rings) = spanning_tree(&joints, plates).ok_or(CutReason::OtherPaper)?;
        Ok(Linkage {
            plate_of,
            plates,
            joints,
            tree,
            rings,
        })
    }

    pub fn has_rings(&self) -> bool {
        !self.rings.is_empty()
    }

    /// How each plate has moved once every joint has turned by `turns`.
    pub fn plate_poses(&self, turns: &[f64]) -> Vec<Pose> {
        let mut poses = vec![Pose::IDENTITY; self.plates];
        for branch in &self.tree {
            let joint = &self.joints[branch.joint];
            poses[branch.to] =
                poses[branch.from].compose(&joint.turned(branch.sign * turns[branch.joint]));
        }
        poses
    }

    /// The angles nearest `guess` at which every ring closes; none when no
    /// such angles are found near it.
    fn closed_near(&self, guess: &[f64]) -> Option<Vec<f64>> {
        if self.rings.is_empty() {
            return Some(guess.to_vec());
        }
        const STEPS: usize = 60;
        const LONGEST: f64 = 0.35;
        let mut turns = guess.to_vec();
        let mut poses = self.plate_poses(&turns);
        let mut gap = self.gaps(&turns, &poses);
        for _ in 0..STEPS {
            let size = dense::norm(&gap);
            if size < CLOSED {
                return Some(turns);
            }
            let slopes = self.slopes(&poses);
            let downhill: Vec<f64> = slopes
                .transposed_times(&gap)
                .into_iter()
                .map(|x| -x)
                .collect();
            let gram = slopes.gram();
            // Damping that fades with the gap keeps the full speed of
            // Newton's method where the rings' equations repeat each other,
            // as they do wherever the paper is flat.
            let mut damping = (size * size).clamp(1e-13, 1e-2);
            let mut moved = false;
            for _ in 0..12 {
                let Some(factor) = Cholesky::of(&gram, damping) else {
                    damping *= 10.0;
                    continue;
                };
                let mut step = factor.solve(&downhill);
                let longest = step.iter().fold(0.0_f64, |m, x| m.max(x.abs()));
                if longest > LONGEST {
                    step.iter_mut().for_each(|x| *x *= LONGEST / longest);
                }
                let next: Vec<f64> = turns.iter().zip(&step).map(|(a, b)| a + b).collect();
                let next_poses = self.plate_poses(&next);
                let next_gap = self.gaps(&next, &next_poses);
                if dense::norm(&next_gap) < size {
                    (turns, poses, gap) = (next, next_poses, next_gap);
                    moved = true;
                    break;
                }
                damping *= 10.0;
            }
            if !moved {
                break;
            }
        }
        (dense::norm(&gap) < CLOSED * 100.0).then_some(turns)
    }

    /// Six numbers per ring: the small turn and shift by which the two ways
    /// round to its last plate disagree.
    fn gaps(&self, turns: &[f64], poses: &[Pose]) -> Vec<f64> {
        let mut gaps = Vec::with_capacity(6 * self.rings.len());
        for &ring in &self.rings {
            let joint = &self.joints[ring];
            let [a, b] = joint.plates;
            let around = poses[a]
                .compose(&joint.turned(turns[ring]))
                .compose(&poses[b].inverse());
            let r = &around.r;
            gaps.extend([
                (r[2][1] - r[1][2]) / 2.0,
                (r[0][2] - r[2][0]) / 2.0,
                (r[1][0] - r[0][1]) / 2.0,
                around.t[0],
                around.t[1],
                around.t[2],
            ]);
        }
        gaps
    }

    /// How each joint's angle changes [`Linkage::gaps`].
    fn slopes(&self, poses: &[Pose]) -> Matrix {
        // The turn of each joint as the plates now stand: its axis, and the
        // speed of the frame's origin about it.
        let twist = |joint: &Joint, from: usize, sign: f64| -> [f64; 6] {
            let axis = scale(poses[from].rotate(joint.axis), sign);
            let shift = cross(poses[from].apply(joint.pivot), axis);
            [axis[0], axis[1], axis[2], shift[0], shift[1], shift[2]]
        };
        let mut above: Vec<Option<(usize, [f64; 6])>> = vec![None; self.plates];
        let mut parent = vec![0; self.plates];
        for branch in &self.tree {
            let joint = &self.joints[branch.joint];
            above[branch.to] = Some((branch.joint, twist(joint, branch.from, branch.sign)));
            parent[branch.to] = branch.from;
        }
        let mut slopes = Matrix::zeros(6 * self.rings.len(), self.joints.len());
        for (k, &ring) in self.rings.iter().enumerate() {
            let joint = &self.joints[ring];
            let mut add = |column: usize, twist: &[f64; 6], sign: f64| {
                for (row, value) in twist.iter().enumerate() {
                    slopes.row_mut(6 * k + row)[column] += sign * value;
                }
            };
            add(ring, &twist(joint, joint.plates[0], 1.0), 1.0);
            for (end, sign) in joint.plates.into_iter().zip([1.0, -1.0]) {
                let mut plate = end;
                while let Some((column, twist)) = &above[plate] {
                    add(*column, twist, sign);
                    plate = parent[plate];
                }
            }
        }
        slopes
    }

    /// Every joint's angle at each of `shares`, which run from 0 to 1: from
    /// no turn to each joint's own, the rings closed all the way.
    pub fn path(&self, shares: &[f64]) -> Result<Vec<Vec<f64>>, CutReason> {
        let law = self.law();
        let guess = |share: f64| -> Vec<f64> {
            self.joints
                .iter()
                .zip(&law)
                .map(|(joint, law)| law.turn(joint.turn, share))
                .collect()
        };
        if self.rings.is_empty() {
            return Ok(shares.iter().map(|&share| guess(share)).collect());
        }
        // From the middle out: there the rings are stiffest, and each ends
        // where the paper is flat and every angle closes them.
        let middle = shares.len() / 2;
        let mut path = vec![Vec::new(); shares.len()];
        let bend = |share: f64| (PI * share).sin();
        for outward in [
            (0..=middle).rev().collect::<Vec<_>>(),
            (middle..shares.len()).collect(),
        ] {
            let mut drift: Option<(f64, Vec<f64>)> = None;
            let mut last: Option<Vec<f64>> = None;
            for k in outward {
                let share = shares[k];
                let ideal = guess(share);
                let mut start = ideal.clone();
                if let Some((from, drift)) = &drift {
                    dense::add_scaled(&mut start, drift, bend(share) / bend(*from));
                }
                let turns = if share <= 0.0 || share >= 1.0 {
                    ideal.clone()
                } else {
                    self.closed_near(&start).ok_or(CutReason::NoPath)?
                };
                if let Some(last) = &last
                    && last.iter().zip(&turns).any(|(a, b)| (a - b).abs() > JUMP)
                {
                    return Err(CutReason::NoPath);
                }
                if share > 0.0 && share < 1.0 {
                    drift = Some((
                        share,
                        turns.iter().zip(&ideal).map(|(a, b)| a - b).collect(),
                    ));
                }
                last = Some(turns.clone());
                path[k] = turns;
            }
        }
        Ok(path)
    }

    /// How the joints' angles keep pace.
    ///
    /// Around a corner that folds flat, the tangents of the half angles keep
    /// one ratio from start to end. Half turns leave the ratios open, so they
    /// are read from the ring closed half way; part turns give them.
    fn law(&self) -> Vec<Law> {
        let half = |joint: &Joint| (joint.turn.abs() - PI).abs() < 1e-9;
        if !self.rings.is_empty()
            && self.joints.iter().all(half)
            && let Some(middle) = self.closed_near(
                &self
                    .joints
                    .iter()
                    .map(|joint| joint.turn / 2.0)
                    .collect::<Vec<_>>(),
            )
        {
            return middle
                .iter()
                .zip(&self.joints)
                .map(|(turn, joint)| {
                    let share = turn / joint.turn;
                    if (0.02..=0.98).contains(&share) {
                        Law::HalfTangent((PI * share / 2.0).tan())
                    } else {
                        Law::Even
                    }
                })
                .collect();
        }
        let widest = self
            .joints
            .iter()
            .map(|joint| joint.turn.abs())
            .fold(0.0, f64::max);
        if !self.rings.is_empty() && widest < PI - 1e-6 {
            return vec![Law::Together(widest); self.joints.len()];
        }
        vec![Law::Even; self.joints.len()]
    }
}

#[derive(Debug, Clone, Copy)]
enum Law {
    /// The same share of its turn as time.
    Even,
    /// A half turn whose half-angle tangent keeps this ratio.
    HalfTangent(f64),
    /// A part turn, its half-angle tangent in step with the widest joint's.
    Together(f64),
}

impl Law {
    fn turn(self, whole: f64, share: f64) -> f64 {
        if share <= 0.0 {
            return 0.0;
        }
        if share >= 1.0 {
            return whole;
        }
        match self {
            Law::Even => whole * share,
            Law::HalfTangent(ratio) => {
                let half = PI * share / 2.0;
                whole.signum() * 2.0 * (ratio * half.sin()).atan2(half.cos())
            }
            Law::Together(widest) => {
                let ratio = (whole / 2.0).tan() / (widest / 2.0).tan();
                2.0 * (ratio * (widest * share / 2.0).tan()).atan()
            }
        }
    }
}

impl Joint {
    fn turned(&self, angle: f64) -> Pose {
        let (sin, cos) = angle.sin_cos();
        Pose::about_line(self.pivot, self.axis, cos, sin)
    }

    fn same_line(&self, other: &Joint) -> bool {
        self.plates == other.plates
            && norm(cross(self.axis, other.axis)) < SAME_LINE
            && distance(self.pivot, other.pivot) < SAME_LINE
    }

    /// This joint's turn as `other`, on the same line, reads it.
    fn turn_about(&self, other: &Joint) -> f64 {
        self.turn * dot(self.axis, other.axis).signum()
    }
}

/// Panels joined through creases that keep their angle, numbered from the
/// root's.
pub(super) fn plates(paper: &Paper) -> (Vec<usize>, usize) {
    let mut root: Vec<usize> = (0..paper.panels.len()).collect();
    for seam in paper.seams.iter().filter(|seam| seam.start == seam.goal) {
        let [a, b] = seam.panels.map(|panel| find(&mut root, panel));
        root[a.max(b)] = a.min(b);
    }
    let first = find(&mut root, paper.root);
    let mut numbers = BTreeMap::from([(first, 0)]);
    let plate_of = (0..paper.panels.len())
        .map(|panel| {
            let next = numbers.len();
            *numbers.entry(find(&mut root, panel)).or_insert(next)
        })
        .collect();
    (plate_of, numbers.len())
}

pub(super) fn find(root: &mut [usize], mut at: usize) -> usize {
    while root[at] != at {
        root[at] = root[root[at]];
        at = root[at];
    }
    at
}

fn spanning_tree(joints: &[Joint], plates: usize) -> Option<(Vec<Branch>, Vec<usize>)> {
    let mut beside: Vec<Vec<usize>> = vec![Vec::new(); plates];
    for (k, joint) in joints.iter().enumerate() {
        for plate in joint.plates {
            beside[plate].push(k);
        }
    }
    let mut reached = vec![false; plates];
    let mut used = vec![false; joints.len()];
    let mut tree = Vec::new();
    let mut queue = std::collections::VecDeque::from([0]);
    *reached.first_mut()? = true;
    while let Some(from) = queue.pop_front() {
        for &joint in &beside[from] {
            let [a, b] = joints[joint].plates;
            let (to, sign) = if from == a { (b, 1.0) } else { (a, -1.0) };
            if !reached[to] {
                reached[to] = true;
                used[joint] = true;
                tree.push(Branch {
                    joint,
                    from,
                    to,
                    sign,
                });
                queue.push_back(to);
            }
        }
    }
    let rings = (0..joints.len()).filter(|&k| !used[k]).collect();
    reached.iter().all(|&r| r).then_some((tree, rings))
}
