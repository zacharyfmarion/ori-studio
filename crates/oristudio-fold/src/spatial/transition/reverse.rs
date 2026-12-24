//! A reverse fold: a point turned through the paper it grows from.
//!
//! The point is two plies meeting at a spine. Each turns as one rigid piece:
//! the spine swings across, straight, in the plane it lies in, while the
//! crease the point turns on opens evenly to either side of that plane and
//! closes again. The two places of the crease and the spine between them
//! settle everything about the point; [`Walls`] finds how the paper around
//! it gives way. Inside and outside reverse folds are one motion: which it is
//! depends only on whether the crease leans back over the body.

use std::f64::consts::FRAC_PI_2;

use crate::spatial::FoldAngle;
use crate::spatial::pose::{Vec3, add, cross, dot, norm, scale, sub, unit};

use super::CutReason;
use super::linkage::plates;
use super::paper::{End, Paper};
use super::walls::{Body, Over, Stretch, Walls};

/// How closely lines, planes and places must agree to be one.
const SAME: f64 = 1e-7;

pub(super) struct Reverse {
    /// Where the spine meets the crease.
    corner: Vec3,
    /// Along the spine toward the point's tip; into the paper; off the plane.
    axes: [Vec3; 3],
    /// The crease's direction in those axes, into the paper.
    crease: [f64; 2],
    /// Which way each panel's half of the point opens: +1 or −1, 0 for the
    /// body.
    half: Vec<i8>,
    walls: Walls,
    /// Every vertex as it starts, in the axes above.
    rest: Vec<Vec3>,
    /// The half that carries each vertex of the point; 0 elsewhere.
    carried: Vec<i8>,
}

/// One moment of the turn.
#[derive(Debug, Clone, Copy)]
struct Turn {
    spine: [f64; 2],
    /// How far each side of the crease has opened, in radians.
    open: f64,
}

impl Reverse {
    pub fn of(paper: &Paper) -> Result<Reverse, CutReason> {
        let full = i64::from(FoldAngle::FULL_UNITS);
        let changed: Vec<_> = paper
            .seams
            .iter()
            .filter(|seam| seam.start != seam.goal)
            .collect();
        let of_turn = |turn: i64| {
            changed
                .iter()
                .copied()
                .filter(move |seam| (seam.goal - seam.start).abs() == turn)
        };
        let (Some(flip), Some(bend)) = (of_turn(2 * full).next(), of_turn(full).next()) else {
            return Err(CutReason::NoPath);
        };
        if of_turn(2 * full).count() + of_turn(full).count() != changed.len() {
            return Err(CutReason::NoPath);
        }
        let line = |seam| paper.hinge(seam).ok_or(CutReason::OtherPaper);
        let (on_spine, spine) = line(flip)?;
        let (on_crease, crease) = line(bend)?;
        for (turn, point, along) in [(2 * full, on_spine, spine), (full, on_crease, crease)] {
            for seam in of_turn(turn) {
                let (p, d) = line(seam)?;
                let off = norm(cross(along, sub(p, point)));
                if norm(cross(along, d)) > SAME || off > SAME {
                    return Err(CutReason::NoPath);
                }
            }
        }
        let normal = unit(cross(spine, crease)).ok_or(CutReason::NoPath)?;
        let corner = meeting(on_spine, spine, on_crease, crease);

        // The point: every plate a reversed crease joins.
        let (plate_of, count) = plates(paper);
        let mut half = vec![0_i8; count];
        for seam in of_turn(2 * full) {
            let [a, b] = seam.panels;
            let above = lies_above(paper, a, b, normal).ok_or(CutReason::NoPath)?;
            for (panel, side) in [(a, above), (b, !above)] {
                let side = if side { 1 } else { -1 };
                let plate = &mut half[plate_of[panel]];
                if *plate == -side {
                    return Err(CutReason::NoPath);
                }
                *plate = side;
            }
        }
        let half: Vec<i8> = plate_of.iter().map(|&plate| half[plate]).collect();
        let points: Vec<Vec3> = place(paper, End::Start);
        let tip: Vec<Vec3> = (0..paper.panels.len())
            .filter(|&k| half[k] != 0)
            .flat_map(|k| paper.panels[k].ring.iter().map(|&v| points[v]))
            .collect();
        if tip
            .iter()
            .any(|&p| dot(sub(p, corner), normal).abs() > SAME)
        {
            return Err(CutReason::NoPath);
        }
        let middle = scale(
            tip.iter().fold([0.0; 3], |s, &p| add(s, p)),
            1.0 / tip.len().max(1) as f64,
        );
        let beyond = cross(normal, crease);
        let toward = dot(sub(middle, corner), beyond).signum();
        let along = scale(spine, (dot(spine, beyond) * toward).signum());
        let into = {
            let across = cross(normal, along);
            scale(across, dot(sub(middle, corner), across).signum())
        };
        let axes = [along, into, normal];
        let crease = {
            let q = [dot(crease, along), dot(crease, into)];
            if q[1] < 0.0 { [-q[0], -q[1]] } else { q }
        };
        let rest: Vec<Vec3> = points
            .iter()
            .map(|&p| axes.map(|axis| dot(sub(p, corner), axis)))
            .collect();
        let mut carried = vec![0_i8; points.len()];
        for (panel, &side) in paper.panels.iter().zip(&half) {
            if side != 0 {
                for &v in &panel.ring {
                    carried[v] = side;
                }
            }
        }
        let walls = walls(paper, &half, &rest, &carried, normal)?;
        Ok(Reverse {
            corner,
            axes,
            crease,
            half,
            walls,
            rest,
            carried,
        })
    }

    /// Between the spine and the crease, in degrees.
    pub fn angle(&self) -> f64 {
        self.crease[1].atan2(self.crease[0]).to_degrees()
    }

    pub fn half(&self) -> &[i8] {
        &self.half
    }

    /// Where every vertex is at each of `count + 1` moments, evenly spread
    /// over how far the point and the crease have turned.
    pub fn path(&self, count: usize) -> Result<(Vec<Vec<Vec3>>, Stretch), CutReason> {
        let widest = self.turn(0.5);
        let shape = {
            let held = self.held(&widest);
            if self.walls.misfit(&held) > 1e-6 {
                return Err(CutReason::NoPath);
            }
            self.walls.settle(&held, None).ok_or(CutReason::NoPath)?
        };
        let mut stretch = self.walls.stretch(&shape);
        let mut path = Vec::with_capacity(count + 1);
        for k in 0..=count {
            let share = k as f64 / count as f64;
            let turn = self.turn(share);
            let held = self.held(&turn);
            let raised = turn.open.sin() / widest.open.sin();
            let heights: Vec<f64> = shape.iter().map(|p| p[2] * raised).collect();
            let place = if k == 0 || k == count {
                self.ends(&held)
            } else {
                self.walls
                    .settle(&held, Some(&heights))
                    .ok_or(CutReason::NoPath)?
            };
            stretch = stretch.or_more(self.walls.stretch(&place));
            path.push(place.iter().map(|&p| self.out(p)).collect());
        }
        Ok((path, stretch))
    }

    /// The flat states at both ends: the body at rest, the point where it
    /// has turned to.
    fn ends(&self, held: &[Vec3]) -> Vec<Vec3> {
        let mut place = self.rest.clone();
        for (&v, &p) in self.walls.held().iter().zip(held) {
            place[v] = p;
        }
        place
    }

    /// Back to the frame the motion starts in.
    fn out(&self, p: Vec3) -> Vec3 {
        let mut at = self.corner;
        for (axis, along) in self.axes.iter().zip(p) {
            at = add(at, scale(*axis, along));
        }
        at
    }

    /// The point `share` of the way, counted by how far the spine and the
    /// crease have turned together.
    fn turn(&self, share: f64) -> Turn {
        let half = |share: f64| -> Turn {
            let whole = self.reach_at(FRAC_PI_2);
            let (mut low, mut high) = (0.0, FRAC_PI_2);
            for _ in 0..80 {
                let middle = f64::midpoint(low, high);
                if self.reach_at(middle) < whole * share {
                    low = middle;
                } else {
                    high = middle;
                }
            }
            self.at(if share >= 1.0 { FRAC_PI_2 } else { low })
        };
        if share <= 0.5 {
            return half(2.0 * share);
        }
        // The way out mirrors the way in, across the crease.
        let mut turn = half(2.0 - 2.0 * share);
        let [x, y] = self.crease;
        let on = turn.spine[0] * x + turn.spine[1] * y;
        turn.spine = [2.0 * on * x - turn.spine[0], 2.0 * on * y - turn.spine[1]];
        turn
    }

    /// How far the spine and one side of the crease have turned together.
    fn reach_at(&self, phase: f64) -> f64 {
        let turn = self.at(phase);
        turn.open + turn.spine[1].atan2(turn.spine[0]).abs()
    }

    /// The moment `phase` of a half turn: the spine and the crease keep the
    /// angle they have on the paper.
    fn at(&self, phase: f64) -> Turn {
        // A crease square to the spine opens all the way before the spine
        // moves; a hair off square keeps the two in step.
        const SQUARE: f64 = 1e-9;
        let [x, y] = self.crease;
        let [out_x, out_y] = if y > 0.0 { [y, -x] } else { [-y, x] };
        let out = y.abs() * phase.cos();
        let along = (1.0 - out * out).max(0.0).sqrt().copysign(x);
        Turn {
            spine: [along * x + out * out_x, along * y + out * out_y],
            open: (y.abs() * phase.sin()).atan2(x.abs().max(SQUARE)),
        }
    }

    fn held(&self, turn: &Turn) -> Vec<Vec3> {
        let [x, y] = self.crease;
        let [sin, cos] = [turn.open.sin(), turn.open.cos()];
        self.walls
            .held()
            .iter()
            .map(|&v| {
                let side = f64::from(self.carried[v]);
                if side == 0.0 {
                    return self.rest[v];
                }
                let [px, py, _] = self.rest[v];
                // In steps along the spine and along the crease.
                let on_crease = py / y;
                let on_spine = px - on_crease * x;
                [
                    on_spine * turn.spine[0] + on_crease * cos * x,
                    on_spine * turn.spine[1] + on_crease * cos * y,
                    on_crease * side * sin,
                ]
            })
            .collect()
    }

    /// Whether two panels move apart: both halves of the point do from each
    /// other and from the body, whose panels each lean their own way.
    pub fn apart(&self, a: usize, b: usize) -> bool {
        a != b && (self.half[a] == 0 || self.half[a] != self.half[b])
    }
}

fn walls(
    paper: &Paper,
    half: &[i8],
    rest: &[Vec3],
    carried: &[i8],
    normal: Vec3,
) -> Result<Walls, CutReason> {
    // Paper that stands off the plane of the fold stays where it is, and
    // what it is joined to with it.
    let level = |k: usize| {
        paper.panels[k]
            .ring
            .iter()
            .all(|&v| rest[v][2].abs() < SAME)
    };
    let mut held: Vec<bool> = carried.iter().map(|&side| side != 0).collect();
    let mut bending = Vec::new();
    for (k, &side) in half.iter().enumerate() {
        if side != 0 {
            continue;
        }
        if level(k) {
            bending.push(k);
        } else {
            for &v in &paper.panels[k].ring {
                held[v] = true;
            }
        }
    }
    let slot: std::collections::BTreeMap<usize, usize> =
        bending.iter().enumerate().map(|(s, &k)| (k, s)).collect();
    let rings: Vec<&[usize]> = bending
        .iter()
        .map(|&k| paper.panels[k].ring.as_slice())
        .collect();
    let overs: Vec<Over> = paper
        .contacts_at(End::Start)
        .iter()
        .filter_map(|contact| {
            let (lo, hi) = (*slot.get(&contact.lo)?, *slot.get(&contact.hi)?);
            let faces_up = dot(paper.panels[contact.hi].start.normal(), normal) > 0.0;
            let (on_lo, on_hi) = (contact.on_lo.clone(), contact.on_hi.clone());
            Some(if contact.on_front == faces_up {
                Over {
                    upper: lo,
                    lower: hi,
                    on_upper: on_lo,
                    on_lower: on_hi,
                }
            } else {
                Over {
                    upper: hi,
                    lower: lo,
                    on_upper: on_hi,
                    on_lower: on_lo,
                }
            })
        })
        .collect();
    Walls::of(&Body {
        rest,
        sheet: &paper.points,
        panels: &rings,
        held: &held,
        overs: &overs,
    })
    .ok_or(CutReason::NoPath)
}

/// Whether panel `a` lies on the `normal` side of `b` where the motion
/// starts.
fn lies_above(paper: &Paper, a: usize, b: usize, normal: Vec3) -> Option<bool> {
    let contact = paper
        .contacts_at(End::Start)
        .iter()
        .find(|c| (c.lo, c.hi) == (a, b) || (c.lo, c.hi) == (b, a))?;
    let faces_up = dot(paper.panels[contact.hi].start.normal(), normal) > 0.0;
    let lo_above = contact.on_front == faces_up;
    Some(if contact.lo == a { lo_above } else { !lo_above })
}

/// Where two lines in one plane cross.
fn meeting(p: Vec3, along: Vec3, q: Vec3, other: Vec3) -> Vec3 {
    let normal = cross(along, other);
    let share = dot(cross(sub(q, p), other), normal) / dot(normal, normal);
    add(p, scale(along, share))
}

/// Every vertex where the panels put it at one end.
pub(super) fn place(paper: &Paper, end: End) -> Vec<Vec3> {
    let mut points = vec![[0.0; 3]; paper.points.len()];
    for k in 0..paper.panels.len() {
        let pose = paper.pose(k, end);
        for &v in &paper.panels[k].ring {
            points[v] = pose.apply2(paper.points[v]);
        }
    }
    points
}
