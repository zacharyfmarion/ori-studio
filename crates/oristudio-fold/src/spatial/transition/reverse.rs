//! A reverse fold: a point turned through the paper it grows from.
//!
//! The point is two plies meeting at a spine. Each turns as one rigid piece:
//! the spine swings across, straight, in the plane it lies in, while the
//! crease the point turns on opens evenly to either side of that plane and
//! closes again. The two places of the crease and the spine between them
//! settle everything about the point; [`Walls`] finds how the paper around
//! it gives way. Inside and outside reverse folds are one motion: which it is
//! depends only on whether the crease leans back over the body.

use std::collections::BTreeMap;
use std::f64::consts::FRAC_PI_2;

use crate::spatial::FoldAngle;
use crate::spatial::pose::{Pose, Vec3, add, cross, dot, norm, scale, sub, unit};

use super::CutReason;
use super::linkage::plates;
use super::paper::{End, Paper, Seam};
use super::passing::Passing;
use super::walls::{Body, Over, Stretch, Walls};
use super::work::Work;

/// How closely lines, planes and places must agree to be one.
const SAME: f64 = 1e-7;

pub(super) struct Reverse<'a> {
    paper: &'a Paper,
    /// Where the spine meets the crease.
    corner: Vec3,
    /// Along the spine toward the point's tip; into the paper; off the plane.
    axes: [Vec3; 3],
    /// The crease's direction in those axes, into the paper.
    crease: [f64; 2],
    /// Which way each panel's half of the point opens: +1 or −1, 0 for the
    /// body.
    half: Vec<i8>,
    /// Every vertex as it starts, in the axes above.
    rest: Vec<Vec3>,
    /// The half that carries each vertex of the point; 0 elsewhere.
    carried: Vec<i8>,
    /// What the body does as a whole between the two states' frames.
    landing: Pose,
}

/// One moment of the turn.
#[derive(Debug, Clone, Copy)]
struct Turn {
    spine: [f64; 2],
    /// How far each side of the crease has opened, in radians.
    open: f64,
}

impl<'a> Reverse<'a> {
    /// None when the creases that turn are not a reverse fold's.
    pub fn of(paper: &'a Paper) -> Option<Reverse<'a>> {
        let full = i64::from(FoldAngle::FULL_UNITS);
        let changed: Vec<&Seam> = paper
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
            return None;
        };
        if of_turn(2 * full).count() + of_turn(full).count() != changed.len() {
            return None;
        }
        let (on_spine, spine) = paper.hinge(flip)?;
        let (on_crease, crease) = paper.hinge(bend)?;
        for (turn, point, along) in [(2 * full, on_spine, spine), (full, on_crease, crease)] {
            for seam in of_turn(turn) {
                let (p, d) = paper.hinge(seam)?;
                let off = norm(cross(along, sub(p, point)));
                if norm(cross(along, d)) > SAME || off > SAME {
                    return None;
                }
            }
        }
        let normal = unit(cross(spine, crease))?;
        let corner = meeting(on_spine, spine, on_crease, crease);

        // The point: every plate a reversed crease joins.
        let (plate_of, count) = plates(paper);
        let mut half = vec![0_i8; count];
        for seam in of_turn(2 * full) {
            let [a, b] = seam.panels;
            let above = lies_above(paper, a, b, End::Start, normal)?;
            for (panel, side) in [(a, above), (b, !above)] {
                let side = if side { 1 } else { -1 };
                let plate = &mut half[plate_of[panel]];
                if *plate == -side {
                    return None;
                }
                *plate = side;
            }
        }
        let half: Vec<i8> = plate_of.iter().map(|&plate| half[plate]).collect();
        let points: Vec<Vec3> = paper.places(End::Start);
        let tip: Vec<Vec3> = (0..paper.panels.len())
            .filter(|&k| half[k] != 0)
            .flat_map(|k| paper.panels[k].ring.iter().map(|&v| points[v]))
            .collect();
        if tip
            .iter()
            .any(|&p| dot(sub(p, corner), normal).abs() > SAME)
        {
            return None;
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
        let landing = paper
            .largest(|k| half[k] == 0)
            .map_or(Pose::IDENTITY, |k| paper.landing(k));
        let crease = match crease {
            // Turned straight back, the point fits inside the body and around
            // it alike: the order it lands in says which.
            [x, y] if x.abs() < SAME => {
                let up = landing.rotate(normal);
                let inside = of_turn(full).find_map(|seam| {
                    let [a, b] = seam.panels;
                    let (tip, body) = if half[a] != 0 { (a, b) } else { (b, a) };
                    let above = lies_above(paper, body, tip, End::Goal, up)?;
                    Some(above == (half[tip] > 0))
                })?;
                [if inside { SAME } else { -SAME }, y]
            }
            crease => crease,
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
        Some(Reverse {
            paper,
            corner,
            axes,
            crease,
            half,
            rest,
            carried,
            landing,
        })
    }

    /// Takes the frame of the start to the goal's.
    pub fn landing(&self) -> Pose {
        self.landing
    }

    /// Where every vertex is at each of `count + 1` moments, evenly spread
    /// over how far the point and the crease have turned, in the frame the
    /// motion starts in, and how far that stretches the paper.
    ///
    /// `steady` holds the body's spine where it lies. Next to a crease square
    /// to the spine the whole body can swing about the crease without giving
    /// at all, and into the point's way.
    pub fn path(
        &self,
        count: usize,
        steady: bool,
        work: &mut Work,
    ) -> Result<(Vec<Vec<Vec3>>, Stretch), CutReason> {
        /// How often the walls are moved clear of the point and asked again.
        const TRIES: usize = 6;
        let turns: Vec<Turn> = (0..=count)
            .map(|k| self.turn(k as f64 / count as f64))
            .collect();
        let widest = self.turn(0.5);
        let (bending, held) = self.giving(steady);
        let given =
            |turn: &Turn| -> Vec<Vec3> { held.iter().map(|&v| self.place(v, turn)).collect() };
        let walls = self.walls(&bending, &held, &given(&widest), work)?;
        // The walls take the shape they have at the widest in step with how
        // far the crease has opened.
        let raised: Vec<f64> = turns
            .iter()
            .map(|turn| turn.open.sin() / widest.open.sin())
            .collect();
        let through = |shape: &[f64], work: &mut Work| -> Result<Vec<Vec<Vec3>>, CutReason> {
            let mut path = Vec::with_capacity(count + 1);
            path.push(self.flat(&turns[0]));
            for (turn, raised) in turns.iter().zip(&raised).take(count).skip(1) {
                let heights: Vec<f64> = shape
                    .iter()
                    .zip(&self.rest)
                    .map(|(z, rest)| rest[2] + (z - rest[2]) * raised)
                    .collect();
                path.push(walls.settle(&given(turn), &heights, work)?);
            }
            path.push(self.flat(&turns[count]));
            Ok(path)
        };
        let up = self.axes[2];
        let passing = Passing::of(
            self.paper,
            &self.half,
            &bending,
            self.crease[0] > 0.0,
            [up, self.landing.rotate(up)],
        );
        let mut path = through(&walls.raise(&given(&widest), &[], work)?, work)?;
        for _ in 0..TRIES {
            let Some(clear) = passing.close_calls(&path[1..count], &raised[1..count], work)? else {
                break;
            };
            let shape = match walls.raise(&given(&widest), &clear, work) {
                Err(CutReason::NoPath) => break,
                clearer => clearer?,
            };
            path = through(&shape, work)?;
        }
        let stretch = path.iter().fold(Stretch::default(), |most, place| {
            most.or_more(walls.stretch(place))
        });
        let path = path
            .iter()
            .map(|place| place.iter().map(|&p| self.out(p)).collect())
            .collect();
        Ok((path, stretch))
    }

    /// The flat states at both ends: the body at rest, the point where it
    /// has turned to.
    fn flat(&self, turn: &Turn) -> Vec<Vec3> {
        (0..self.rest.len()).map(|v| self.place(v, turn)).collect()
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
            for _ in 0..50 {
                let middle = f64::midpoint(low, high);
                if self.reach_at(middle) < whole * share {
                    low = middle;
                } else {
                    high = middle;
                }
            }
            self.at(if share >= 1.0 { FRAC_PI_2 } else { low })
        };
        if share <= 0.0 {
            return self.at(0.0);
        }
        if share <= 0.5 {
            return half(2.0 * share);
        }
        // The way out mirrors the way in, across the crease.
        let mut turn = if share >= 1.0 {
            self.at(0.0)
        } else {
            half(2.0 - 2.0 * share)
        };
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
        let [x, y] = self.crease;
        let out = y * phase.cos();
        let along = (1.0 - out * out).max(0.0).sqrt().copysign(x);
        Turn {
            spine: [along * x + out * y, along * y - out * x],
            open: (y * phase.sin()).atan2(x.abs()),
        }
    }

    /// Where the point takes a vertex of its own, or one of the body lies.
    fn place(&self, v: usize, turn: &Turn) -> Vec3 {
        let side = f64::from(self.carried[v]);
        if side == 0.0 {
            return self.rest[v];
        }
        let [x, y] = self.crease;
        let [sin, cos] = [turn.open.sin(), turn.open.cos()];
        let [px, py, _] = self.rest[v];
        // In steps along the spine and along the crease.
        let on_crease = py / y;
        let on_spine = px - on_crease * x;
        [
            on_spine * turn.spine[0] + on_crease * cos * x,
            on_spine * turn.spine[1] + on_crease * cos * y,
            on_crease * side * sin,
        ]
    }

    /// Whether two panels move apart: both halves of the point do from each
    /// other and from the body, whose panels each lean their own way.
    pub fn apart(&self, a: usize, b: usize) -> bool {
        a != b && (self.half[a] == 0 || self.half[a] != self.half[b])
    }

    /// The body's panels that may bend, and the vertices that go only where
    /// they are taken: the point's, and `steady`, the spine's.
    fn giving(&self, steady: bool) -> (Vec<usize>, Vec<usize>) {
        let level = |k: usize| {
            self.paper.panels[k]
                .ring
                .iter()
                .all(|&v| self.rest[v][2].abs() < SAME)
        };
        let on_spine = |p: Vec3| p[1].abs() < SAME && p[2].abs() < SAME;
        let mut held: Vec<bool> = self
            .carried
            .iter()
            .zip(&self.rest)
            .map(|(&side, &p)| side != 0 || (steady && on_spine(p)))
            .collect();
        // Paper that stands off the plane of the fold stays where it is, and
        // what it is joined to with it.
        let (bending, standing): (Vec<usize>, Vec<usize>) = (0..self.half.len())
            .filter(|&k| self.half[k] == 0)
            .partition(|&k| level(k));
        for k in standing {
            for &v in &self.paper.panels[k].ring {
                held[v] = true;
            }
        }
        let held = (0..held.len()).filter(|&v| held[v]).collect();
        (bending, held)
    }

    /// How the body gives way, its vertices `held` at `widest` when the point
    /// has opened furthest.
    fn walls(
        &self,
        bending: &[usize],
        held: &[usize],
        widest: &[Vec3],
        work: &mut Work,
    ) -> Result<Walls, CutReason> {
        let slot: BTreeMap<usize, usize> =
            bending.iter().enumerate().map(|(s, &k)| (k, s)).collect();
        let rings: Vec<&[usize]> = bending
            .iter()
            .map(|&k| self.paper.panels[k].ring.as_slice())
            .collect();
        let overs: Vec<Over> = self
            .paper
            .contacts_at(End::Start)
            .iter()
            .filter_map(|contact| {
                let (lo, hi) = (*slot.get(&contact.lo)?, *slot.get(&contact.hi)?);
                let (on_lo, on_hi) = (contact.on_lo.clone(), contact.on_hi.clone());
                Some(if self.paper.lo_above(contact, End::Start, self.axes[2]) {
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
        let body = Body {
            rest: &self.rest,
            sheet: &self.paper.points,
            panels: &rings,
            held,
            widest,
            overs: &overs,
        };
        Walls::of(&body, work)
    }
}

/// Whether panel `a` lies on the `up` side of `b` at one end.
fn lies_above(paper: &Paper, a: usize, b: usize, end: End, up: Vec3) -> Option<bool> {
    let contact = paper
        .contacts_at(end)
        .iter()
        .find(|c| (c.lo, c.hi) == (a, b) || (c.lo, c.hi) == (b, a))?;
    let lo_above = paper.lo_above(contact, end, up);
    Some(if contact.lo == a { lo_above } else { !lo_above })
}

/// Where two lines in one plane cross.
fn meeting(p: Vec3, along: Vec3, q: Vec3, other: Vec3) -> Vec3 {
    let normal = cross(along, other);
    let share = dot(cross(sub(q, p), other), normal) / dot(normal, normal);
    add(p, scale(along, share))
}
