//! The 3D fold (plan, "The 3D fold"): a Valley or Mountain fold in one
//! plane, by a turn of the moving paper about the fold line.
//!
//! 1. **The plane.** Π is the plane of the reference face (`on`); the line,
//!    side and seed are read in Π's frame, the letter on the reference face's
//!    front (D4).
//! 2. **Snap, classify, close in Π**: the copied flat code on Π's view
//!    (`line.rs`, `closure.rs`).
//! 3. **Drag-along.** Everything joined to the movers across a crease off ℓ
//!    moves, across planes; faces of Π reached through raised paper join and
//!    rule (ii) runs again. Paper that would move and is joined to paper that
//!    stays off ℓ is held: refused, naming the crease (`fold_paper_held`).
//! 4. **Departure rule** for coplanar overlapping pairs outside Π: a mover
//!    whose velocity points into a stayer anywhere over their overlap takes
//!    the stayer along. **Angular rule**: paper that stays, lying in a plane
//!    through ℓ inside the sweep, stops the fold at its angle
//!    (`fold_sweeps_through_paper`, D2).
//! 5. **Landing.** Π's moving faces are split along ℓ (`fold/score.rs`,
//!    called); every crease from a mover to a stayer lies on ℓ and its angle
//!    becomes ρ′ = ρ + s·θ in integer units (`|ρ′| > 180` refused, `= 180`
//!    flat, `0` flat remembering its letter); every face's pose is predicted
//!    (stayers unchanged, movers turned) and compared with the placement
//!    re-derived from the new angles.
//! 6. **Order.** Carried pairs keep their sides; each new coplanar
//!    overlapping pair is ordered by the side the mover arrives from.
//! 7. **Normalised**: a result with no open crease is a flat `State`
//!    (through `State::make`), the paper that stayed keeping its place (D5);
//!    otherwise a [`SpatialState`] through its own gate.
//!
//! Not in this spike: the motion check (D1′, exit criterion 5, a spike of
//! its own) — a carried face in general position is not tested against paper
//! mid-turn, so a fold whose end state is clean is made even if it swept
//! through paper on the way
//! (`exit3_a_carried_flap_sweeps_through_a_standing_wall_while_the_end_state_looks_clean`);
//! tucks on 3D results.

use std::collections::{BTreeSet, VecDeque};

use oristudio_geometry::Line;
use oristudio_geometry::convex::{self, HalfPlane};
use oristudio_layer_order::{FacePair, LayerOrder, LayerOrderBuilder, Letter, Violation};

use crate::flat_panels::FlatPanels;
use crate::fold::score::{self, Piece};
use crate::fold::{ClosurePolicy, FoldAnalysis, FoldReport, Placement, Refold, ResolvedSeed, Seed};
use crate::index::BoxIndex;
use crate::isometry::Isometry;
use crate::numerics::{MIN_FEATURE, TOL};
use crate::pattern::{CreaseKind, EdgeId, Face, FaceId};
use crate::refusal::{FoldRefusal, Side};
use crate::state::{Geometry, State, StateParts, Topology, ring_position};
use crate::view::Direction;

use super::angle;
use super::closure::{self, Analysis, Layers, Tuck};
use super::edit;
use super::geom::{Pose, Vec3, cross, dot, lift, norm, scale, sub, unit};
use super::line::{self, Axis, OFF_PLANE};
use super::parts::{SideOrder, SpatialParts};
use super::refusal::Refusal3d;
use super::state::{Derived, SpatialState, pose_residual};

type Point = [f64; 2];

/// Which side of the face at `on` faces up when a flat result is re-based
/// (D5's `up`).
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum UpSide {
    Front,
    Back,
}

/// A 3D Valley or Mountain fold (plan, "The 3D fold"; the op D3 and D4
/// describe).
#[derive(Debug, Clone, PartialEq)]
pub struct Fold3d {
    /// A sheet point inside the reference face; its plane is Π.
    pub on: Point,
    /// In Π's frame.
    pub line: Line,
    pub side: Side,
    /// Front-relative on the reference face: a valley turns the moving paper
    /// toward the reference face's front.
    pub letter: Letter,
    pub seed: Seed,
    pub placement: Placement,
    pub closure: ClosurePolicy,
    /// The turn of the moving paper (D3), in 1e-7° units, `0 < turn ≤ 1.8e9`.
    pub turn: u32,
    /// For a flat result whose paper that stayed lies off the table.
    pub up: Option<UpSide>,
}

impl Fold3d {
    /// A plain fold of a flat state as a 3D one at `turn`: Π is the table,
    /// named by the root face, the line and side are the model frame's, and
    /// the letter is the model direction read on the root's front.
    pub fn from_plain(state: &State, op: &crate::fold::PlainFold, turn: u32) -> Option<Fold3d> {
        let root = state.root();
        let ring: Vec<Point> = state
            .face(root)?
            .ring
            .iter()
            .map(|v| state.vertices()[v.index()])
            .collect();
        let on = convex::centroid(&ring)?;
        let model = state.view().model_direction(op.direction);
        let front_up = state.front_up(root)?;
        let letter = if (model == Direction::Valley) == front_up {
            Letter::Valley
        } else {
            Letter::Mountain
        };
        Some(Fold3d {
            on,
            line: op.line,
            side: op.side,
            letter,
            seed: op.seed.clone(),
            placement: op.placement.clone(),
            closure: op.closure,
            turn,
            up: None,
        })
    }
}

/// What a 3D fold made.
#[derive(Debug, Clone)]
pub enum Made {
    Flat(State),
    Spatial(SpatialState),
}

impl Made {
    pub fn flat(&self) -> Option<&State> {
        match self {
            Made::Flat(state) => Some(state),
            Made::Spatial(_) => None,
        }
    }

    pub fn spatial(&self) -> Option<&SpatialState> {
        match self {
            Made::Flat(_) => None,
            Made::Spatial(state) => Some(state),
        }
    }
}

/// What a 3D fold did.
#[derive(Debug, Clone)]
pub struct Report3d {
    /// Π, by its index in the parent's planes.
    pub plane: usize,
    /// The flat kernel's report, as far as it applies: the line in Π's frame,
    /// the direction toward or away from Π's up, flaps, Π's movers and the
    /// carried ones (`analysis.moving`), and what landing changed.
    pub report: FoldReport,
    /// The parent's faces that moved because paper off Π dragged them, or
    /// that drag-along reached off Π.
    pub carried: Vec<FaceId>,
    /// Per landed face position, its predicted pose, in the parent's frame.
    pub predicted: Vec<Pose>,
    /// The largest distance between the prediction and the landed state's
    /// derived poses (a flat result's own isometries, or Edit's placement).
    pub prediction_residual: f64,
    /// The rotation: the fold line in the model frame, its direction, and
    /// the axis the turn is right-handed about.
    pub pivot: Vec3,
    pub axis: Vec3,
}

#[derive(Debug, Clone)]
pub struct Landed3d {
    pub made: Made,
    pub report: Report3d,
}

/// A 3D fold's result with an open crease, before the order checks
/// (validity 5 to 9): the parts it would make, what Edit's gate derived for
/// them, and what the order checks say. For the thick-layer oracle, which
/// judges the states the spike refuses as well as the ones it makes.
#[derive(Debug, Clone)]
pub struct Unchecked {
    pub parts: SpatialParts,
    pub derived: Derived,
    pub verdict: Result<(), Refusal3d>,
}

impl Unchecked {
    /// The thick-layer oracle on these parts (`thick.rs`).
    pub fn thick(&self) -> super::thick::Realised {
        super::thick::realise(&self.parts, &self.derived, super::thick::Thickness::DEFAULT)
    }
}

/// Where `land` stops. Built once per fold and taken apart at once, so its
/// size does not matter.
#[allow(clippy::large_enum_variant)]
enum Stop {
    Landed(Landed3d),
    Unchecked(Box<Unchecked>),
}

/// The fold line in 3D and the turn about it.
#[derive(Debug, Clone, Copy)]
struct Turn {
    /// A point of ℓ.
    pivot: Vec3,
    /// Unit, along ℓ.
    along: Vec3,
    /// Unit, in Π, from ℓ into the moving side.
    out: Vec3,
    /// Unit, the turn's axis (±`along`): right-handed, the movers rotate by
    /// +θ about it.
    axis: Vec3,
    units: i64,
}

impl Turn {
    fn pose(&self, units: i64) -> Pose {
        let (c, s) = angle::cos_sin(units);
        Pose::about_line(self.pivot, self.axis, c, s)
    }

    /// The direction a point moves in as the turn grows (unnormalised).
    fn velocity(&self, x: Vec3) -> Vec3 {
        cross(self.axis, sub(x, self.pivot))
    }

    fn off_line(&self, x: Vec3) -> Vec3 {
        let d = sub(x, self.pivot);
        sub(d, scale(self.along, dot(d, self.along)))
    }

    fn distance(&self, x: Vec3) -> f64 {
        norm(self.off_line(x))
    }

    /// The half-plane angle of a point off ℓ, from the moving side of Π, in
    /// the sense of the turn, in `[0, 2π)`.
    fn angle_of(&self, x: Vec3) -> f64 {
        let r = self.off_line(x);
        let second = cross(self.axis, self.out);
        let a = dot(r, second).atan2(dot(r, self.out));
        if a < 0.0 {
            a + std::f64::consts::TAU
        } else {
            a
        }
    }
}

impl SpatialState {
    /// A 3D Valley or Mountain fold.
    pub fn fold3d(&self, op: &Fold3d) -> Result<Landed3d, Refusal3d> {
        match self.fold3d_until(op, false)? {
            Stop::Landed(landed) => Ok(landed),
            Stop::Unchecked(_) => Err(Refusal3d::Invalid("stopped before the checks".into())),
        }
    }

    /// [`SpatialState::fold3d`] up to the order checks, for a result with an
    /// open crease; a flat result is checked as usual and returned with its
    /// table view.
    pub fn fold3d_unchecked(&self, op: &Fold3d) -> Result<Unchecked, Refusal3d> {
        match self.fold3d_until(op, true)? {
            Stop::Unchecked(unchecked) => Ok(*unchecked),
            Stop::Landed(landed) => {
                let state = match &landed.made {
                    Made::Spatial(state) => state.clone(),
                    Made::Flat(state) => SpatialState::from_flat(state),
                };
                Ok(Unchecked {
                    parts: state.parts().clone(),
                    derived: state.derived().clone(),
                    verdict: Ok(()),
                })
            }
        }
    }

    fn fold3d_until(&self, op: &Fold3d, unchecked: bool) -> Result<Stop, Refusal3d> {
        if op.turn == 0 || i64::from(op.turn) > angle::FULL {
            return Err(Refusal3d::Invalid(format!("a turn of {} units", op.turn)));
        }
        let parts = self.parts();
        let derived = self.derived();
        let reference = self
            .face_at(op.on)
            .and_then(|id| self.face_position(id))
            .ok_or(Refusal3d::Flat(
                FoldRefusal::WitnessNotInFace { point: op.on }.into(),
            ))?;
        let plane = derived.plane_of[reference];
        let view = &derived.views[plane];
        let toward_up = (op.letter == Letter::Valley) == view.front_up(reference);
        let direction = if toward_up {
            Direction::Valley
        } else {
            Direction::Mountain
        };
        let layers = Layers {
            parts,
            topology: &derived.topology,
            view,
        };
        let requested = Axis::new(&op.line, op.side);
        let classified = line::classify_for_selection(&view.vertex_images, requested)?;
        let (mut analysis, mut closure_state) = closure::analyse(
            &layers,
            classified,
            direction,
            &ResolvedSeed::from(&op.seed),
            &op.placement,
            op.closure,
        )?;

        // The line in 3D and the turn.
        let axis2 = *analysis.axis();
        let frame = view.frame;
        let foot = [axis2.n[0] * axis2.c, axis2.n[1] * axis2.c];
        let pivot = frame.to_3d(foot);
        let along = unit(sub(
            frame.to_3d([foot[0] - axis2.n[1], foot[1] + axis2.n[0]]),
            pivot,
        ))
        .ok_or(Refusal3d::Invalid("a degenerate fold line".into()))?;
        let out = unit(sub(
            frame.to_3d([foot[0] + axis2.n[0], foot[1] + axis2.n[1]]),
            pivot,
        ))
        .ok_or(Refusal3d::Invalid("a degenerate fold line".into()))?;
        let toward = if toward_up {
            cross(out, frame.up)
        } else {
            cross(frame.up, out)
        };
        let axis = unit(toward).ok_or(Refusal3d::Invalid("a degenerate turn axis".into()))?;
        let turn = Turn {
            pivot,
            along,
            out,
            axis,
            units: i64::from(op.turn),
        };

        // Which vertices lie on ℓ: by class in Π, by distance off it.
        let images3 = vertex_images_3d(parts, &derived.poses);
        let on_axis: Vec<bool> = analysis
            .classified
            .classes
            .iter()
            .enumerate()
            .map(|(v, &class)| {
                if class == OFF_PLANE {
                    images3[v].is_some_and(|x| turn.distance(x) <= TOL)
                } else {
                    class == 0
                }
            })
            .collect();

        let moving = self.moving_set(
            &layers,
            &mut analysis,
            &mut closure_state,
            &on_axis,
            &turn,
            plane,
        )?;
        let carried: Vec<FaceId> = (0..parts.faces.len())
            .filter(|&f| moving[f] && !analysis.moving[f])
            .map(|f| parts.faces[f].id)
            .collect();
        if moving.iter().all(|&m| m) && (0..parts.faces.len()).all(|f| !analysis.has_stationary[f])
        {
            let flaps = &analysis.flaps;
            let fixes = if flaps.len() > 1 {
                vec![crate::refusal::Fix::PickFlap {
                    flaps: flaps.clone(),
                }]
            } else {
                Vec::new()
            };
            return Err(Refusal3d::Flat(crate::refusal::Refused {
                refusal: FoldRefusal::NothingStays,
                fixes,
            }));
        }
        self.angular_rule(&analysis, &moving, &turn, plane)?;
        self.land(
            op, &analysis, &moving, &on_axis, &turn, plane, carried, unchecked,
        )
    }

    /// Drag-along, held paper and the departure rule, to a fixed point.
    fn moving_set(
        &self,
        layers: &Layers<'_>,
        analysis: &mut Analysis,
        closure_state: &mut closure::ClosureState,
        on_axis: &[bool],
        turn: &Turn,
        plane: usize,
    ) -> Result<Vec<bool>, Refusal3d> {
        let parts = self.parts();
        let derived = self.derived();
        let topology = &derived.topology;
        let member = &layers.view.member;
        let classes = analysis.classified.classes.clone();
        let nf = parts.faces.len();
        let mut moving: Vec<bool> = analysis.moving.clone();
        loop {
            // Drag-along over the face graph.
            let mut queue: VecDeque<usize> = (0..nf).filter(|&f| moving[f]).collect();
            let mut plane_seeds = Vec::new();
            while let Some(q) = queue.pop_front() {
                for &k in &topology.face_creases[q] {
                    let Some(g) = topology.across(k, q) else {
                        continue;
                    };
                    if moving[g] {
                        continue;
                    }
                    let crease = &parts.creases[k];
                    let [a, b] = crease.vertices;
                    if on_axis[a.index()] && on_axis[b.index()] {
                        // A hinge on ℓ: it turns, it does not drag.
                        continue;
                    }
                    let (ca, cb) = (classes[a.index()], classes[b.index()]);
                    if member[q] {
                        // Only q's moving piece moves: a crease of its
                        // stationary piece drags nothing.
                        if ca.max(cb) < 1 || ca == OFF_PLANE || cb == OFF_PLANE {
                            continue;
                        }
                        if member[g] {
                            // Rule (i) would have taken it.
                            continue;
                        }
                        if ca.min(cb) == -1 {
                            return Err(Refusal3d::PaperHeld { edge: crease.id });
                        }
                        moving[g] = true;
                        queue.push_back(g);
                    } else if member[g] {
                        // Raised paper reaching back into Π.
                        if ca == OFF_PLANE || cb == OFF_PLANE || ca.min(cb) == -1 {
                            return Err(Refusal3d::PaperHeld { edge: crease.id });
                        }
                        if !closure_state.has_piece(g) {
                            return Err(Refusal3d::PaperHeld { edge: crease.id });
                        }
                        if !plane_seeds.contains(&g) {
                            plane_seeds.push(g);
                        }
                    } else {
                        moving[g] = true;
                        queue.push_back(g);
                    }
                }
            }
            if !plane_seeds.is_empty() {
                closure_state.grow(layers, &plane_seeds, analysis)?;
                for (m, &in_plane) in moving.iter_mut().zip(&analysis.moving) {
                    *m |= in_plane;
                }
                continue;
            }
            // Held: a mover off Π joined to a stayer off Π off ℓ.
            for f in 0..nf {
                if !moving[f] || member[f] {
                    continue;
                }
                for &k in &topology.face_creases[f] {
                    let Some(g) = topology.across(k, f) else {
                        continue;
                    };
                    if moving[g] {
                        continue;
                    }
                    let crease = &parts.creases[k];
                    let [a, b] = crease.vertices;
                    if !(on_axis[a.index()] && on_axis[b.index()]) {
                        return Err(Refusal3d::PaperHeld { edge: crease.id });
                    }
                }
            }
            // The departure rule, in every plane but Π.
            let joins = self.departures(&moving, turn, plane)?;
            if joins.is_empty() {
                return Ok(moving);
            }
            for g in joins {
                if member[g] {
                    return Err(Refusal3d::Invalid("a departure inside Π".into()));
                }
                moving[g] = true;
            }
        }
    }

    /// Stayers that a mover's velocity points into, over their overlap, in
    /// planes other than Π.
    fn departures(
        &self,
        moving: &[bool],
        turn: &Turn,
        plane: usize,
    ) -> Result<Vec<usize>, Refusal3d> {
        let parts = self.parts();
        let derived = self.derived();
        let mut joins = Vec::new();
        for (p, view) in derived.views.iter().enumerate() {
            if p == plane {
                continue;
            }
            for (pair, lo_above) in view.order.pairs() {
                let Some(lo_above) = lo_above else { continue };
                let (Some(f), Some(g)) = (
                    parts.face_position(pair.lo()),
                    parts.face_position(pair.hi()),
                ) else {
                    continue;
                };
                if moving[f] == moving[g] {
                    continue;
                }
                let (m, s, m_above) = if moving[f] {
                    (f, g, lo_above)
                } else {
                    (g, f, !lo_above)
                };
                let overlap = convex::clip(&view.images[m], &view.images[s]);
                if overlap.len() < 3 {
                    continue;
                }
                let speeds: Vec<f64> = overlap
                    .iter()
                    .map(|&o| dot(turn.velocity(view.frame.to_3d(o)), view.frame.up))
                    .collect();
                let (lo, hi) = speeds
                    .iter()
                    .fold((f64::INFINITY, f64::NEG_INFINITY), |(a, b), &w| {
                        (a.min(w), b.max(w))
                    });
                if lo.abs() <= TOL && hi.abs() <= TOL {
                    return Err(Refusal3d::InPlaneSlide {
                        faces: (parts.faces[m].id, parts.faces[s].id),
                    });
                }
                let into = if m_above { lo < -TOL } else { hi > TOL };
                if into && !joins.contains(&s) {
                    joins.push(s);
                }
            }
        }
        Ok(joins)
    }

    /// Stayers in planes through ℓ strictly inside a mover's sweep.
    fn angular_rule(
        &self,
        analysis: &Analysis,
        moving: &[bool],
        turn: &Turn,
        plane: usize,
    ) -> Result<(), Refusal3d> {
        let parts = self.parts();
        let derived = self.derived();
        // Paper of Π that stays lies at 0 (behind the turn: rule (ii)'s) or
        // at π (where a full fold lands): never strictly inside a turn of at
        // most π. Only other planes through ℓ can stop it.
        let candidates: Vec<usize> = (0..parts.faces.len())
            .filter(|&s| !moving[s] && derived.plane_of[s] != plane)
            .collect();
        if candidates.is_empty() {
            return Ok(());
        }
        let angle_bar = oristudio_cp::folding3d::Fold3dTolerances::DEFAULT.angle_radians;
        let theta = angle::degrees(turn.units).to_radians();
        // Each face lying in a plane through ℓ, as its half-planes: the
        // angle and the footprint in (along ℓ, off ℓ) coordinates.
        let halves = |f: usize, piece: Option<&[Point]>| -> Vec<(f64, Vec<Point>)> {
            let pose = &derived.poses[f];
            let normal = pose.normal();
            if dot(normal, turn.along).abs() > angle_bar.sin()
                || dot(normal, sub(pose.t, turn.pivot)).abs() > TOL
            {
                return Vec::new();
            }
            let points: Vec<Vec3> = match piece {
                Some(piece) => {
                    let frame = derived.views[derived.plane_of[f]].frame;
                    piece.iter().map(|&q| frame.to_3d(q)).collect()
                }
                None => parts.faces[f]
                    .ring
                    .iter()
                    .map(|v| pose.apply2(parts.vertices[v.index()]))
                    .collect(),
            };
            let mut by_angle: Vec<(f64, Vec<Point>)> = Vec::new();
            for &x in &points {
                if turn.distance(x) <= TOL {
                    continue;
                }
                let a = turn.angle_of(x);
                if !by_angle.iter().any(|(b, _)| angle_gap(*b, a) <= 1e-6) {
                    by_angle.push((a, Vec::new()));
                }
            }
            for (a, footprint) in by_angle.iter_mut() {
                for &x in &points {
                    let on_half =
                        turn.distance(x) <= TOL || angle_gap(*a, turn.angle_of(x)) <= 1e-6;
                    if on_half {
                        footprint.push([dot(sub(x, turn.pivot), turn.along), turn.distance(x)]);
                    }
                }
                *footprint = hull(footprint);
            }
            by_angle
        };
        let view = &derived.views[plane];
        let half = analysis
            .axis()
            .moving_half_plane()
            .ok_or(Refusal3d::from(FoldRefusal::NoMovingSide))?;
        let mut sweeping: Vec<(usize, f64, Vec<Point>)> = Vec::new();
        for (f, _) in moving.iter().enumerate().filter(|(_, m)| **m) {
            let piece = if view.member[f] {
                let piece = convex::split(&view.images[f], &half, TOL).inside;
                if piece.len() < 3 {
                    continue;
                }
                Some(piece)
            } else {
                None
            };
            for (a, footprint) in halves(f, piece.as_deref()) {
                sweeping.push((f, a, footprint));
            }
        }
        let mut first: Option<(f64, Vec<FaceId>)> = None;
        for &s in &candidates {
            for (b, footprint) in halves(s, None) {
                for (m, a, mover) in &sweeping {
                    let into = (b - a).rem_euclid(std::f64::consts::TAU);
                    if into <= angle_bar || into >= theta - angle_bar {
                        continue;
                    }
                    if footprint.len() < 3 || mover.len() < 3 {
                        continue;
                    }
                    if convex::penetration(mover, &footprint) <= TOL {
                        continue;
                    }
                    let faces = vec![parts.faces[*m].id, parts.faces[s].id];
                    if first.as_ref().is_none_or(|(at, _)| into < *at) {
                        first = Some((into, faces));
                    }
                }
            }
        }
        if let Some((at, faces)) = first {
            return Err(Refusal3d::SweepsThroughPaper {
                angle: angle::units(at.to_degrees()) as u32,
                faces,
            });
        }
        Ok(())
    }

    #[allow(clippy::too_many_arguments)]
    fn land(
        &self,
        op: &Fold3d,
        analysis: &Analysis,
        moving_old: &[bool],
        on_axis: &[bool],
        turn: &Turn,
        plane: usize,
        carried: Vec<FaceId>,
        unchecked: bool,
    ) -> Result<Stop, Refusal3d> {
        let parent = self.parts();
        let derived = self.derived();
        let view = &derived.views[plane];
        let classes = &analysis.classified.classes;
        let nf = parent.faces.len();
        let step = parent.step + 1;
        let split: Vec<bool> = (0..nf)
            .map(|f| view.member[f] && moving_old[f] && analysis.has_stationary[f])
            .collect();
        let next_ids = (
            parent.faces.last().map_or(0, |f| f.id.0 + 1),
            parent.creases.last().map_or(0, |c| c.id.0 + 1),
        );
        let proxy = parent.as_flat(Isometry::IDENTITY, LayerOrder::new());
        let scored = score::score(
            &proxy,
            &derived.topology,
            classes,
            &analysis.classified.distances,
            &split,
            step,
            next_ids,
        )?;
        let new_faces: Vec<NewFace> = scored
            .faces
            .iter()
            .map(|s| NewFace {
                face: s.face.clone(),
                moving: match s.piece {
                    Piece::Whole => moving_old[s.old],
                    Piece::Positive => true,
                    Piece::Negative => false,
                },
                old: s.old,
            })
            .collect();
        let pending_from = scored.chords_from();
        let score::Scored {
            vertices,
            child_of,
            creases,
            created,
            split: split_count,
            ..
        } = scored;
        let root = {
            let r = parent
                .face_position(parent.root)
                .ok_or(FoldRefusal::UnknownRoot { face: parent.root })?;
            child_of[r]
                .iter()
                .copied()
                .find(|&a| !new_faces[a].moving)
                .or_else(|| new_faces.iter().position(|n| !n.moving))
                .ok_or(FoldRefusal::NothingStays)?
        };
        let marks = crate::crease_marks::carry(&parent.marks, &vertices, &creases);
        let old_vertex_count = parent.vertices.len();

        // Open angles carried to the halves of a split crease.
        let mut open = parent.open.clone();
        {
            let kept: BTreeSet<EdgeId> = creases.iter().map(|c| c.id).collect();
            let halves: Vec<EdgeId> = creases[..pending_from]
                .iter()
                .map(|c| c.id)
                .filter(|id| id.0 >= next_ids.1)
                .collect();
            let cut: Vec<EdgeId> = parent
                .creases
                .iter()
                .map(|c| c.id)
                .filter(|id| !kept.contains(id))
                .collect();
            for (i, old) in cut.iter().enumerate() {
                if let Some(m) = open.remove(old) {
                    for half in halves.iter().skip(2 * i).take(2) {
                        open.insert(*half, m);
                    }
                }
            }
        }

        let mut child = SpatialParts {
            sheet: parent.sheet.clone(),
            vertices,
            creases,
            faces: new_faces.iter().map(|n| n.face.clone()).collect(),
            marks,
            view: parent.view,
            step,
            open,
            order: SideOrder::new(),
            root: new_faces[root].face.id,
            root_pose: derived.poses[new_faces[root].old],
        };
        let topology = Topology::build(&child.as_flat(Isometry::IDENTITY, LayerOrder::new()))?;

        // Hinges: ρ′ = ρ + s·θ.
        let snap = angle::flat_snap_units();
        let mut unfolded = Vec::new();
        let mut refolds: Vec<(usize, Letter)> = Vec::new();
        for k in 0..child.creases.len() {
            let [f, g] = match topology.crease_faces[k][..] {
                [f, g] => [f, g],
                _ => continue,
            };
            if new_faces[f].moving == new_faces[g].moving {
                continue;
            }
            let chord = k >= pending_from;
            let crease = child.creases[k].clone();
            let on_line = chord
                || crease
                    .vertices
                    .iter()
                    .all(|&v| v.index() >= old_vertex_count || on_axis[v.index()]);
            if !on_line {
                return Err(FoldRefusal::DegenerateSplit {
                    face: new_faces[f].face.id,
                }
                .into());
            }
            let m = if new_faces[f].moving { f } else { g };
            let d = edit::ring_direction(&child.faces, &child.vertices, &crease, m).ok_or(
                Refusal3d::Invalid(format!("crease {} is on no ring", crease.id)),
            )?;
            let direction = derived.poses[new_faces[m].old].rotate(lift(d));
            let s = dot(turn.axis, direction);
            if s.abs() < 0.5 * norm(direction) {
                return Err(Refusal3d::Invalid(format!(
                    "hinge {} is not along the fold line",
                    crease.id
                )));
            }
            let s = if s > 0.0 { 1 } else { -1 };
            let rho = if chord {
                0
            } else {
                angle::signed(&crease, &child.open).unwrap_or(0)
            };
            let mut next = rho + s * turn.units;
            if next.abs() > angle::FULL {
                return Err(Refusal3d::FoldsPastFlat { edge: crease.id });
            }
            // Edit's flat snap (D12): what Edit's gate would call a full
            // fold is one.
            if next.abs() >= angle::FULL - snap {
                next = next.signum() * angle::FULL;
            }
            let id = crease.id;
            let was = crease.kind;
            child.open.remove(&id);
            if next == 0 {
                let letter = was.letter().unwrap_or(Letter::Valley);
                child.creases[k].kind = CreaseKind::Flat(letter);
                if was.is_folded() {
                    unfolded.push(id);
                }
            } else {
                let letter = angle::letter_of(next);
                child.creases[k].kind = CreaseKind::Folded(letter);
                if next.abs() < angle::FULL {
                    child.open.insert(id, next.unsigned_abs() as u32);
                }
                if let CreaseKind::Flat(remembered) = was
                    && !chord
                {
                    refolds.push((k, remembered));
                }
            }
        }

        // Predicted poses, in the parent's frame.
        let rotation = turn.pose(turn.units);
        let predicted: Vec<Pose> = new_faces
            .iter()
            .map(|n| {
                let old = derived.poses[n.old];
                if n.moving {
                    rotation.compose(&old)
                } else {
                    old
                }
            })
            .collect();
        let moving_faces: Vec<FaceId> = new_faces
            .iter()
            .filter(|n| n.moving)
            .map(|n| n.face.id)
            .collect();
        let mut moving_ids: Vec<FaceId> = (0..nf)
            .filter(|&f| moving_old[f])
            .map(|f| parent.faces[f].id)
            .collect();
        moving_ids.sort_unstable();
        let (line, side) = analysis.axis().line_and_side();
        let mut report = Report3d {
            plane,
            report: FoldReport {
                analysis: FoldAnalysis {
                    line,
                    side,
                    snap: analysis.classified.snap,
                    direction: analysis.direction,
                    flaps: analysis.flaps.clone(),
                    picked: analysis.picked.clone(),
                    added: analysis.added.clone(),
                    moving: moving_ids,
                },
                moving_faces,
                created,
                unfolded: Vec::new(),
                refolded: Vec::new(),
                split: split_count,
            },
            carried,
            predicted,
            prediction_residual: 0.0,
            pivot: turn.pivot,
            axis: turn.axis,
        };
        unfolded.sort_unstable();
        report.report.unfolded = unfolded;

        if child.open.is_empty() {
            let state = self.land_flat(
                op,
                analysis,
                &new_faces,
                &child_of,
                child,
                &topology,
                root,
                pending_from,
                &refolds,
                &mut report,
                turn,
            )?;
            return Ok(Stop::Landed(Landed3d {
                made: Made::Flat(state),
                report,
            }));
        }
        if analysis.tuck.is_some() {
            return Err(Refusal3d::Unsupported("a tuck at a partial angle"));
        }
        for &(k, remembered) in &refolds {
            if let CreaseKind::Folded(letter) = child.creases[k].kind {
                report.report.refolded.push(Refold {
                    edge: child.creases[k].id,
                    remembered,
                    letter,
                });
            }
        }
        let (child, landed) = SpatialState::derive_only(child)?;
        let (residual, worst) = pose_residual(&child, &report.predicted, &landed.poses);
        report.prediction_residual = residual;
        if residual > TOL || residual.is_nan() {
            return Err(Refusal3d::PredictionMismatch {
                face: child.faces[worst].id,
                residual,
            });
        }
        let mut child = child;
        child.order = self.order_3d(&new_faces, &child_of, &child, &landed, turn)?;
        if unchecked {
            let mut derived = landed;
            for view in &mut derived.views {
                view.refresh_order(&child);
            }
            let verdict = super::state::check_order(&child, &derived);
            return Ok(Stop::Unchecked(Box::new(Unchecked {
                parts: child,
                derived,
                verdict,
            })));
        }
        let state = SpatialState::finish(child, landed)?;
        Ok(Stop::Landed(Landed3d {
            made: Made::Spatial(state),
            report,
        }))
    }

    /// The order of a 3D result: carried sides, and arrivals.
    fn order_3d(
        &self,
        new_faces: &[NewFace],
        child_of: &[Vec<usize>],
        child: &SpatialParts,
        landed: &Derived,
        turn: &Turn,
    ) -> Result<SideOrder, Refusal3d> {
        let parent = self.parts();
        let derived = self.derived();
        let touched_old: Vec<bool> = (0..parent.faces.len())
            .map(|f| new_faces[child_of[f][0]].moving || child_of[f].len() > 1)
            .collect();
        let same_facing =
            |a: usize, b: usize| dot(landed.poses[a].normal(), landed.poses[b].normal()) > 0.0;
        // The flat kernel's carry predicate, in the landed plane's view.
        let overlap = |a: usize, b: usize| -> bool {
            let p = landed.plane_of[a];
            if landed.plane_of[b] != p {
                return false;
            }
            let view = &landed.views[p];
            convex::boxes_overlap(&view.boxes[a], &view.boxes[b], 0.0)
                && convex::overlaps_with_planes(
                    &view.images[a],
                    &convex::edge_planes(&view.images[a]),
                    &view.images[b],
                    &convex::edge_planes(&view.images[b]),
                    TOL,
                )
        };
        let mut order = SideOrder::new();
        for (&(lo, hi), &lo_on_hi_front) in &parent.order {
            let (Some(f), Some(g)) = (parent.face_position(lo), parent.face_position(hi)) else {
                continue;
            };
            if !touched_old[f] && !touched_old[g] {
                let (a, b) = (child_of[f][0], child_of[g][0]);
                super::parts::set_side(
                    &mut order,
                    child.faces[a].id,
                    child.faces[b].id,
                    lo_on_hi_front,
                    same_facing(a, b),
                );
                continue;
            }
            for &a in &child_of[f] {
                for &b in &child_of[g] {
                    if new_faces[a].moving != new_faces[b].moving || !overlap(a, b) {
                        continue;
                    }
                    super::parts::set_side(
                        &mut order,
                        child.faces[a].id,
                        child.faces[b].id,
                        lo_on_hi_front,
                        same_facing(a, b),
                    );
                }
            }
        }
        // Arrivals: a mover now coplanar with a stayer it overlaps lies on
        // the side it came from.
        let _ = derived;
        let _ = turn;
        for a in (0..new_faces.len()).filter(|&a| new_faces[a].moving) {
            let p = landed.plane_of[a];
            let view = &landed.views[p];
            for &b in &view.members {
                if new_faces[b].moving
                    || !convex::boxes_overlap(&view.boxes[a], &view.boxes[b], 0.0)
                {
                    continue;
                }
                if convex::penetration(&view.images[a], &view.images[b]) <= TOL {
                    continue;
                }
                let overlap = convex::clip(&view.images[a], &view.images[b]);
                let normal = landed.poses[b].normal();
                let speeds: Vec<f64> = overlap
                    .iter()
                    .map(|&o| dot(turn.velocity(view.frame.to_3d(o)), normal))
                    .collect();
                let (lo, hi) = speeds
                    .iter()
                    .fold((f64::INFINITY, f64::NEG_INFINITY), |(a, b), &w| {
                        (a.min(w), b.max(w))
                    });
                // Against the velocity: from the front when it points into
                // the stayer's front everywhere over the overlap (zero only
                // on the fold line).
                let from_front = hi <= TOL && lo < -TOL;
                let from_back = lo >= -TOL && hi > TOL;
                if from_front == from_back {
                    return Err(Refusal3d::EdgeOnContact {
                        faces: (child.faces[a].id, child.faces[b].id),
                    });
                }
                super::parts::set_side(
                    &mut order,
                    child.faces[a].id,
                    child.faces[b].id,
                    from_front,
                    same_facing(a, b),
                );
            }
        }
        Ok(order)
    }

    /// A result with no open crease: the flat kernel's carry and placement
    /// (`fold/apply.rs`'s `carry_and_place`, copied, on sides), its sliver
    /// guard, letters checked against the order, and `State::make`.
    #[allow(clippy::too_many_arguments)]
    fn land_flat(
        &self,
        op: &Fold3d,
        analysis: &Analysis,
        new_faces: &[NewFace],
        child_of: &[Vec<usize>],
        child: SpatialParts,
        topology: &Topology,
        root: usize,
        pending_from: usize,
        refolds: &[(usize, Letter)],
        report: &mut Report3d,
        turn: &Turn,
    ) -> Result<State, Refusal3d> {
        let derived = self.derived();
        // D5: the paper that stayed keeps its place; off the table, its
        // plane becomes the table.
        let (root_isometry, rebase) = match child.root_pose.restrict() {
            Some(iso) => (iso, Pose::IDENTITY),
            None => rebase(&child, &report.predicted, op)?,
        };
        let mut next = child.as_flat(root_isometry, LayerOrder::new());
        let geometry = Geometry::derive(&next, topology, root, TOL)?;
        // The prediction, in the re-based frame.
        let landed: Vec<Pose> = geometry
            .isometries
            .iter()
            .map(|iso| rebase.inverse().compose(&Pose::embed(iso)))
            .collect();
        let (residual, worst) = pose_residual(&child, &report.predicted, &landed);
        report.prediction_residual = residual;
        if residual > TOL || residual.is_nan() {
            return Err(FoldRefusal::PredictionMismatch {
                face: child.faces[worst].id,
                residual,
            }
            .into());
        }

        next.order = self.carry_and_place(
            analysis,
            new_faces,
            child_of,
            &next,
            &geometry,
            turn,
            &report.predicted,
        )?;

        // Letters: the turn's, checked against the order's.
        for k in (pending_from..next.creases.len()).chain(refolds.iter().map(|&(k, _)| k)) {
            let derived_letter = derived_letter(&next, topology, &geometry, k)?;
            if next.creases[k].kind != CreaseKind::Folded(derived_letter) {
                return Err(Refusal3d::Invalid(format!(
                    "crease {} turned to {:?} but the order makes it {derived_letter:?}",
                    next.creases[k].id, next.creases[k].kind
                )));
            }
        }
        for &(k, remembered) in refolds {
            if let CreaseKind::Folded(letter) = next.creases[k].kind {
                report.report.refolded.push(Refold {
                    edge: next.creases[k].id,
                    remembered,
                    letter,
                });
            }
        }
        let _ = derived;
        Ok(State::make(next)?)
    }

    /// `fold/apply.rs`'s `carry_and_place`, copied, with the parent's order
    /// read as sides and each new pair placed by the side its mover arrives
    /// from (or by the tuck, as the original).
    #[allow(clippy::too_many_arguments)]
    fn carry_and_place(
        &self,
        analysis: &Analysis,
        new_faces: &[NewFace],
        child_of: &[Vec<usize>],
        next: &StateParts,
        geometry: &Geometry,
        turn: &Turn,
        predicted: &[Pose],
    ) -> Result<LayerOrder, Refusal3d> {
        let parent = self.parts();
        let faces = &parent.faces;
        let touched_old: Vec<bool> = (0..faces.len())
            .map(|f| new_faces[child_of[f][0]].moving || child_of[f].len() > 1)
            .collect();
        let planes: Vec<Vec<HalfPlane>> = geometry
            .images
            .iter()
            .map(|image| convex::edge_planes(image))
            .collect();
        let depth = |a: usize, b: usize| {
            convex::penetration_with_planes(
                &geometry.images[a],
                &planes[a],
                &geometry.images[b],
                &planes[b],
            )
        };
        let overlap = |a: usize, b: usize| {
            convex::boxes_overlap(&geometry.boxes[a], &geometry.boxes[b], 0.0)
                && convex::overlaps_with_planes(
                    &geometry.images[a],
                    &planes[a],
                    &geometry.images[b],
                    &planes[b],
                    TOL,
                )
        };
        let id = |a: usize| next.faces[a].id;
        let set = |order: &mut LayerOrderBuilder, upper: usize, lower: usize| {
            order
                .set_above(id(upper), id(lower))
                .map_err(|_| FoldRefusal::DuplicateId {
                    what: "face",
                    id: id(upper).0,
                })
        };
        // `above` in the landed frame from a side: `a` lies on `b`'s front.
        let above =
            |a_on_b_front: bool, b: usize| a_on_b_front == geometry.isometries[b].front_up();

        let mut order = LayerOrderBuilder::with_capacity(parent.order.len());
        for (&(lo, hi), &lo_on_hi_front) in &parent.order {
            let (Some(f), Some(g)) = (parent.face_position(lo), parent.face_position(hi)) else {
                continue;
            };
            if !touched_old[f] && !touched_old[g] {
                let (a, b) = (child_of[f][0], child_of[g][0]);
                if above(lo_on_hi_front, b) {
                    set(&mut order, a, b)?;
                } else {
                    set(&mut order, b, a)?;
                }
                continue;
            }
            for &a in &child_of[f] {
                for &b in &child_of[g] {
                    if new_faces[a].moving != new_faces[b].moving || !overlap(a, b) {
                        continue;
                    }
                    if above(lo_on_hi_front, b) {
                        set(&mut order, a, b)?;
                    } else {
                        set(&mut order, b, a)?;
                    }
                }
            }
        }

        let stationary_boxes: Vec<[f64; 4]> = new_faces
            .iter()
            .zip(&geometry.boxes)
            .map(|(n, b)| {
                if n.moving {
                    convex::bounding_box(&[])
                } else {
                    *b
                }
            })
            .collect();
        let index = BoxIndex::new(stationary_boxes);
        let mut panels = None;
        let mut narrow_geometry = None;
        for a in (0..new_faces.len()).filter(|&a| new_faces[a].moving) {
            for b in index.query(&geometry.boxes[a], 0.0) {
                let penetration = depth(a, b);
                if penetration <= TOL {
                    continue;
                }
                if penetration < MIN_FEATURE && penetration < thinner(geometry, a, b) - TOL {
                    if panels.is_none() {
                        panels = Some(FlatPanels::new(next, geometry, |x, y| {
                            new_faces[x].moving == new_faces[y].moving
                        })?);
                    }
                    if let Some(depth) = panels.as_ref().and_then(|p| p.sliver(geometry, a, b)) {
                        if narrow_geometry.is_none() {
                            narrow_geometry = Some(crate::Unordered::new(next.clone(), [])?);
                        }
                        if narrow_geometry
                            .as_ref()
                            .is_some_and(|u| !u.problem().ambiguities().is_empty())
                        {
                            return Err(
                                sliver(parent, new_faces, next, geometry, a, b, depth).into()
                            );
                        }
                    }
                }
                let moving_above = match &analysis.tuck {
                    Some(tuck) => !tuck_ends_above(tuck, new_faces[b].old),
                    None => {
                        // The side the mover arrives from: against its
                        // velocity at its landed place.
                        let at =
                            convex::centroid(&geometry.images[a]).unwrap_or(geometry.images[a][0]);
                        let sheet = geometry.isometries[a].inverse().apply(at);
                        let x = predicted[a].apply2(sheet);
                        let normal = predicted[b].normal();
                        let a_on_b_front = dot(turn.velocity(x), normal) < 0.0;
                        above(a_on_b_front, b)
                    }
                };
                if moving_above {
                    set(&mut order, a, b)?;
                } else {
                    set(&mut order, b, a)?;
                }
            }
        }
        Ok(order.build())
    }
}

fn tuck_ends_above(tuck: &Tuck, old: usize) -> bool {
    tuck.ends_above[old]
}

/// A new face and where it came from.
struct NewFace {
    face: Face,
    moving: bool,
    old: usize,
}

/// Every vertex's model-frame image, through the first face that has it.
fn vertex_images_3d(parts: &SpatialParts, poses: &[Pose]) -> Vec<Option<Vec3>> {
    let mut out = vec![None; parts.vertices.len()];
    for (f, face) in parts.faces.iter().enumerate() {
        for v in &face.ring {
            if out[v.index()].is_none() {
                out[v.index()] = Some(poses[f].apply2(parts.vertices[v.index()]));
            }
        }
    }
    out
}

fn angle_gap(a: f64, b: f64) -> f64 {
    let d = (a - b).rem_euclid(std::f64::consts::TAU);
    d.min(std::f64::consts::TAU - d)
}

/// The convex hull of a few points, counter-clockwise.
fn hull(points: &[Point]) -> Vec<Point> {
    let mut p: Vec<Point> = points.to_vec();
    p.sort_by(|a, b| a[0].total_cmp(&b[0]).then(a[1].total_cmp(&b[1])));
    p.dedup_by(|a, b| (a[0] - b[0]).abs() <= 1e-12 && (a[1] - b[1]).abs() <= 1e-12);
    if p.len() < 3 {
        return p;
    }
    let turn = |o: Point, a: Point, b: Point| {
        (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0])
    };
    let mut lower: Vec<Point> = Vec::new();
    for &q in &p {
        while lower.len() >= 2 && turn(lower[lower.len() - 2], lower[lower.len() - 1], q) <= 0.0 {
            lower.pop();
        }
        lower.push(q);
    }
    let mut upper: Vec<Point> = Vec::new();
    for &q in p.iter().rev() {
        while upper.len() >= 2 && turn(upper[upper.len() - 2], upper[upper.len() - 1], q) <= 0.0 {
            upper.pop();
        }
        upper.push(q);
    }
    lower.pop();
    upper.pop();
    lower.extend(upper);
    lower
}

/// D5's re-base: the plane of the paper that stayed becomes the table, the
/// side of the reference face the op names facing up. Returns the root's
/// isometry in the re-based frame and the re-base (model → re-based model).
fn rebase(
    child: &SpatialParts,
    predicted: &[Pose],
    op: &Fold3d,
) -> Result<(Isometry, Pose), Refusal3d> {
    let up = op.up.ok_or(Refusal3d::NeedsUp)?;
    // The reference face's landed pose: the child's face at `on`.
    let reference = (0..child.faces.len())
        .find(|&f| convex::contains_point(&child.sheet_polygon(f), op.on, TOL))
        .ok_or(Refusal3d::Flat(
            FoldRefusal::WitnessNotInFace { point: op.on }.into(),
        ))?;
    let normal = predicted[reference].normal();
    let target = match up {
        UpSide::Front => normal,
        UpSide::Back => scale(normal, -1.0),
    };
    // The least rotation taking `target` to +z.
    let z = [0.0, 0.0, 1.0];
    let axis = cross(target, z);
    let s = norm(axis);
    let c = dot(target, z);
    let rotation = match unit(axis) {
        Some(axis) => Pose::about_line([0.0; 3], axis, c, s),
        None if c > 0.0 => Pose::IDENTITY,
        None => Pose::about_line([0.0; 3], [1.0, 0.0, 0.0], -1.0, 0.0),
    };
    let root = child
        .face_position(child.root)
        .ok_or(FoldRefusal::UnknownRoot { face: child.root })?;
    let placed = rotation.compose(&predicted[root]);
    let lift = Pose {
        r: Pose::IDENTITY.r,
        t: [0.0, 0.0, -placed.t[2]],
    };
    let rebase = lift.compose(&rotation);
    let mut on_table = rebase.compose(&predicted[root]);
    // Exactly on the table: what is left of z is rounding.
    on_table.r[0][2] = 0.0;
    on_table.r[1][2] = 0.0;
    on_table.r[2][0] = 0.0;
    on_table.r[2][1] = 0.0;
    on_table.r[2][2] = on_table.r[2][2].signum();
    on_table.t[2] = 0.0;
    let iso = on_table
        .restrict()
        .ok_or(Refusal3d::Invalid("a re-base off the table".into()))?;
    if !iso.is_rigid(TOL) {
        return Err(FoldRefusal::RootNotRigid { face: child.root }.into());
    }
    Ok((iso, rebase))
}

/// `fold/apply.rs`'s `thinner`, copied.
fn thinner(geometry: &Geometry, a: usize, b: usize) -> f64 {
    convex::width(&geometry.images[a]).min(convex::width(&geometry.images[b]))
}

/// `fold/apply.rs`'s `sliver`, copied.
fn sliver(
    parent: &SpatialParts,
    new_faces: &[NewFace],
    next: &StateParts,
    geometry: &Geometry,
    a: usize,
    b: usize,
    penetration: f64,
) -> FoldRefusal {
    let (at, _) = deepest(&geometry.images[a], &geometry.images[b]);
    let ring = &next.faces[a].ring;
    let front_up = geometry.isometries[a].front_up();
    FoldRefusal::Sliver {
        vertex: ring[ring_position(at, ring.len(), front_up)],
        face: parent.faces[new_faces[b].old].id,
        penetration,
    }
}

/// `fold/apply.rs`'s `deepest`, copied.
fn deepest(p: &[Point], q: &[Point]) -> (usize, f64) {
    let planes: Vec<HalfPlane> = (0..q.len())
        .filter_map(|i| HalfPlane::left_of(q[i], q[(i + 1) % q.len()]))
        .collect();
    let mut best = (0, f64::NEG_INFINITY);
    for (i, &x) in p.iter().enumerate() {
        let depth = planes
            .iter()
            .map(|h| h.signed_distance(x))
            .fold(f64::INFINITY, f64::min);
        if depth > best.1 {
            best = (i, depth);
        }
    }
    best
}

/// `fold/apply.rs`'s `derived_letter`, copied: valley iff the front-up face
/// lies below.
fn derived_letter(
    next: &StateParts,
    topology: &Topology,
    geometry: &Geometry,
    k: usize,
) -> Result<Letter, FoldRefusal> {
    let crease = &next.creases[k];
    let [f, g] = match topology.crease_faces[k][..] {
        [f, g] => [f, g],
        _ => {
            return Err(FoldRefusal::CreaseFaceCount {
                edge: crease.id,
                faces: topology.crease_faces[k].len(),
            });
        }
    };
    let (f_up, g_up) = (
        geometry.isometries[f].front_up(),
        geometry.isometries[g].front_up(),
    );
    let ids = [next.faces[f].id, next.faces[g].id];
    if f_up == g_up {
        return Err(FoldRefusal::HingeOrientation {
            edge: crease.id,
            faces: ids,
            kind: "folded",
        });
    }
    let (up, other) = if f_up {
        (ids[0], ids[1])
    } else {
        (ids[1], ids[0])
    };
    match next.order.above(other, up) {
        Some(true) => Ok(Letter::Valley),
        Some(false) => Ok(Letter::Mountain),
        None => Err(FoldRefusal::LayerOrder {
            violations: FacePair::new(up, other)
                .map(|pair| Violation::MissingPair { pair })
                .into_iter()
                .collect(),
        }),
    }
}
