//! A precrease on a 3D parent (`implementation-plans/fold-3d-folds.md`, "The
//! 3D fold", the fold table's row "Cross-section, depth picker, partial
//! precrease, landmarks: seams, scoped to a plane"; D4, D6): made in the
//! plane Π of a reference face, it creases what the fold there would crease
//! and leaves every face where it was. A flat parent's precrease is today's
//! (`State::precrease`, `State::precrease_extent`), byte for byte.
//!
//! # The whole line
//!
//! As on flat paper, a precrease folds and unfolds. The fold is the 3D fold
//! of the same op by a full turn ([`FoldParent::fold`]), so the precrease is
//! refused exactly when that fold is: held paper, paper in the way of the
//! motion, a landing the gate refuses. A 3D state's poses are its angles'
//! (`super::super`, "Everything else is derived"), so unfolding is setting
//! every hinge the fold turned back to the angle it had: its new creases at
//! 0°, remembering the letter the fold left on them, and every crease on ℓ
//! as it stood. The faces the fold split stay split, each half lying where
//! its face lay, so the parent's order carries onto them (a side belongs to
//! the paper), and the state goes through Edit's gate, its faces held to
//! the parent's placement.
//!
//! A full turn takes an open crease at ρ to ρ ± 180°, which is open again,
//! so it never closes one: the precrease of a 3D parent is 3D, the new
//! creases at 0°. It normalises flat only when the parent is flat paper read
//! in 3D, which no fold makes.
//!
//! # Part of the line
//!
//! With an extent, as on flat paper (`crate::fold::partial`): Π's closure
//! and what else the fold would move (the fold's steps 1 to 3), then nothing
//! lands. Each face of Π's U that ℓ crosses gets a crease mark within the
//! extent, read on Π's layers, with the letter the fold would leave on it;
//! an existing flat crease on ℓ remembers the new letter within the extent
//! (`crate::fold::partial_existing`). Then Edit's gate.
//!
//! # Picks
//!
//! The seed, a depth pick and the extent's points are sheet points on Π's
//! paper: one on paper off Π is refused `not_in_plane` (Π's layers'
//! `face_named`, and `crate::fold::partial`'s extent).

use std::collections::BTreeSet;

use oristudio_geometry::convex;

use crate::crease_marks::Extent;
use crate::fold::line::Axis;
use crate::fold::partial::{closure_marks, extent_along};
use crate::fold::partial_existing::{PatternMut, reuse};
use crate::fold::{FoldReport, Placement, Refold, Seed};
use crate::numerics::TOL;
use crate::pattern::{CreaseKind, FaceId, Letter, opposite};
use crate::refusal::{Fix, FoldRefusal};
use crate::view::Direction;

use super::super::angle::{FoldAngle, Turn, letter_of};
use super::super::flat::Normalised;
use super::super::refusal::{SpatialRefusal, SpatialRefused};
use super::super::sides::SideOrder;
use super::super::{Admitted, SpatialParts, SpatialState};
use super::parent::Parent;
use super::{
    FoldParent, Moves, SpatialFold, SpatialFoldReport, SpatialFolded, internal, moves, plane_at,
};

type Point = [f64; 2];

impl SpatialState {
    /// A precrease in the plane of the face at `op.on` (see the module
    /// docs): of the whole line, or of `extent` of it. `op`'s line, side,
    /// letter (read on the reference face's front, D4), seed and closure are
    /// the precrease's. Its turn and `up` are not read, since a precrease
    /// folds by a full turn and back, nor, for part of the line, its
    /// placement: a pinch is made in place.
    ///
    /// A refusal comes with the fold's own fixes (a flap to pick, flaps to
    /// include), never a stop part way, which a precrease has no angle for;
    /// and with "fold the other way" when the refusal depends on the
    /// direction and the other direction would precrease.
    pub fn precrease(
        &self,
        op: &SpatialFold,
        extent: &Extent,
    ) -> Result<SpatialFolded, SpatialRefused> {
        self.precrease_once(op, extent)
            .map_err(|refused| self.with_precrease_fixes(op, extent, refused))
    }

    /// This paper while a precrease of it is folded along the whole line,
    /// before it is unfolded again; `report` is the precrease's.
    pub fn precrease_folded(
        &self,
        report: &SpatialFoldReport,
    ) -> Result<Normalised, SpatialRefused> {
        let analysis = &report.fold.analysis;
        let plane = self
            .planes()
            .get(report.plane)
            .ok_or_else(|| internal(format!("no plane {}", report.plane)))?;
        let half = Axis::new(&analysis.line, analysis.side)
            .moving_half_plane()
            .ok_or(FoldRefusal::NoMovingSide)?;
        // A sheet point on the moving piece of each of the plane's faces
        // that moved.
        let picks: Vec<(Point, bool)> = analysis
            .moving
            .iter()
            .filter_map(|&id| {
                let face = self.face_position(id)?;
                let isometry = plane.isometry(face)?;
                let piece = convex::split(plane.image(face)?, &half, TOL).inside;
                let at = isometry.inverse().apply(convex::centroid(&piece)?);
                Some((at, isometry.front_up()))
            })
            .collect();
        let &(on, front_up) = picks.first().ok_or(FoldRefusal::NoMovingSide)?;
        let toward_up = analysis.direction == Direction::Valley;
        let letter = if toward_up == front_up {
            Letter::Valley
        } else {
            Letter::Mountain
        };
        let op = SpatialFold::new(on, analysis.line, analysis.side, letter, Turn::FULL).with_seed(
            Seed::Flaps {
                at: picks.into_iter().map(|(at, _)| at).collect(),
            },
        );
        Ok(FoldParent::Spatial(self).fold(&op)?.state)
    }

    /// One attempt, with no fix of its own.
    fn precrease_once(
        &self,
        op: &SpatialFold,
        extent: &Extent,
    ) -> Result<SpatialFolded, SpatialRefused> {
        if extent.is_whole() {
            self.precrease_whole(op)
        } else {
            self.precrease_marks(op, extent)
        }
    }

    fn with_precrease_fixes(
        &self,
        op: &SpatialFold,
        extent: &Extent,
        mut refused: SpatialRefused,
    ) -> SpatialRefused {
        // A stop part way and the fold's other direction are a fold's
        // fixes: the precrease asks its own other direction below.
        refused
            .fixes
            .retain(|fix| !matches!(fix, Fix::StopAt { .. } | Fix::OppositeDirection));
        if depends_on_direction(&refused.refusal) {
            let other = SpatialFold {
                letter: opposite(op.letter),
                ..op.clone()
            };
            if self.precrease_once(&other, extent).is_ok() {
                refused.fixes.push(Fix::OppositeDirection);
            }
        }
        refused
    }

    /// The whole line: the fold by a full turn, unfolded (see the module
    /// docs).
    fn precrease_whole(&self, op: &SpatialFold) -> Result<SpatialFolded, SpatialRefused> {
        let full = SpatialFold {
            turn: Turn::FULL,
            up: None,
            ..op.clone()
        };
        let folded = FoldParent::Spatial(self).fold(&full)?;
        let mut report = folded.report;
        let mut parts = match folded.state {
            Normalised::Spatial(state) => state.into_parts(),
            Normalised::Flat { state, .. } => SpatialParts::from_state(&state),
        };
        // Every hinge back to the angle it had: a new crease to 0°, keeping
        // the letter the fold left on it, and every crease on ℓ as it stood.
        for hinge in &report.hinges {
            let k = parts
                .crease_position(hinge.edge)
                .ok_or_else(|| internal(format!("hinge {} is no crease", hinge.edge)))?;
            let crease = &mut parts.creases[k];
            crease.kind = if hinge.from == 0 {
                let letter = crease.kind.letter().unwrap_or(letter_of(hinge.to));
                CreaseKind::Flat(letter)
            } else {
                CreaseKind::Folded(letter_of(hinge.from))
            };
            match u32::try_from(hinge.from.unsigned_abs())
                .ok()
                .and_then(FoldAngle::from_units)
            {
                Some(angle) => parts.open.insert(hinge.edge, angle),
                None => parts.open.remove(&hinge.edge),
            };
        }
        // The camera is this state's, tilt and all, though the full fold
        // may have landed flat and laid it back.
        parts.view = self.parts.view;
        parts.tilt = self.parts.tilt;
        parts.step = self.parts.step + 1;
        let state = self.in_place(parts)?;

        // What the precrease changed, as the flat one reports it: the
        // creases it made, and those on ℓ whose state differs from the
        // parent's. No hinge stands anywhere new.
        report.hinges.clear();
        report.fold.unfolded.clear();
        report.fold.refolded.clear();
        let now = |id| match &state {
            Normalised::Spatial(state) => {
                let parts = state.parts();
                parts.crease_position(id).map(|k| parts.creases[k].kind)
            }
            Normalised::Flat { state, .. } => state.crease(id).map(|c| c.kind),
        };
        for crease in &self.parts.creases {
            let Some(now) = now(crease.id) else {
                continue;
            };
            match (crease.kind, now) {
                (CreaseKind::Folded(_), CreaseKind::Flat(_)) => {
                    report.fold.unfolded.push(crease.id);
                }
                (CreaseKind::Flat(remembered), CreaseKind::Folded(letter)) => {
                    report.fold.refolded.push(Refold {
                        edge: crease.id,
                        remembered,
                        letter,
                    });
                }
                _ => {}
            }
        }
        Ok(SpatialFolded { state, report })
    }

    /// Part of the line: crease marks where the fold would crease (see the
    /// module docs).
    fn precrease_marks(
        &self,
        op: &SpatialFold,
        extent: &Extent,
    ) -> Result<SpatialFolded, SpatialRefused> {
        let op = SpatialFold {
            placement: Placement::OnTop,
            turn: Turn::FULL,
            up: None,
            ..op.clone()
        };
        let (plane, layers) = plane_at(self, op.on)?;
        let moved = moves(&Parent::spatial(self), plane, &layers, &op)?;
        let public = moved.public(&self.parts.faces);
        let carried = moved.carried(&self.parts.faces);
        let Moves { analysis, turn, .. } = moved;
        let (line, _) = analysis.axis().line_and_side();
        let span = extent_along(&layers, &line, extent)?;
        let step = self.parts.step + 1;
        let marks = closure_marks(&layers, &analysis, &line, span, step)?;

        let mut parts = self.parts.clone();
        let next_edge = parts.next_ids().1;
        let reused = reuse(
            PatternMut {
                vertices: &mut parts.vertices,
                creases: &mut parts.creases,
                faces: &mut parts.faces,
                face_creases: &self.derived.topology.face_creases,
                next_edge,
            },
            &self.parts.marks,
            marks,
        )?;
        parts.marks = reused.marks;
        parts.step = step;
        let state = parts.normalise(None)?;

        let report = SpatialFoldReport {
            fold: FoldReport {
                // Nothing lands, so the faces are the parent's.
                moving_faces: public.moving.clone(),
                analysis: public,
                created: Vec::new(),
                unfolded: Vec::new(),
                refolded: Vec::new(),
                split: 0,
            },
            plane,
            carried,
            hinges: Vec::new(),
            pivot: turn.pivot,
            axis: turn.axis,
        };
        Ok(SpatialFolded { state, report })
    }

    /// The state of `parts`, a refinement of this state's paper whose every
    /// face lies where the face it is part of lies here: placed by Edit and
    /// held to this placement, this order carried onto its faces, then the
    /// rest of the gate; normalised. The order and the root's pose are this
    /// state's; `parts`' own order is not read, and its root is kept when it
    /// is part of this state's root, as the fold keeps a root that stays.
    fn in_place(&self, mut parts: SpatialParts) -> Result<Normalised, SpatialRefused> {
        // The face of this state each face of `parts` is part of: itself when
        // its id is still here, else the face it was split from.
        let kept: BTreeSet<FaceId> = parts.faces.iter().map(|f| f.id).collect();
        let split: Vec<usize> = (0..self.parts.faces.len())
            .filter(|&f| !kept.contains(&self.parts.faces[f].id))
            .collect();
        let owner_of = |parts: &SpatialParts, f: usize| -> Option<FaceId> {
            let id = parts.faces.get(f)?.id;
            if self.parts.face_position(id).is_some() {
                return Some(id);
            }
            let centre = convex::centroid(&parts.sheet_polygon(f)?)?;
            let mut holders = split.iter().filter(|&&g| {
                self.parts
                    .sheet_polygon(g)
                    .is_some_and(|polygon| convex::contains_point(&polygon, centre, 0.0))
            });
            let first = *holders.next()?;
            holders
                .next()
                .is_none()
                .then_some(self.parts.faces[first].id)
        };
        let lost = |f: usize| internal(format!("face {f} of the precrease is in no face"));
        parts.order = SideOrder::new();
        let of_root = |parts: &SpatialParts, f: usize| owner_of(parts, f) == Some(self.parts.root);
        let kept_root = parts
            .face_position(parts.root)
            .is_some_and(|f| of_root(&parts, f));
        if !kept_root {
            parts.root = (0..parts.faces.len())
                .find(|&f| of_root(&parts, f))
                .map(|f| parts.faces[f].id)
                .ok_or_else(|| internal("the precrease lost the root".to_string()))?;
        }
        parts.root_pose = self.parts.root_pose;
        let admitted = Admitted::new(parts)?;

        // Every face where the face it is part of lies: a rigid motion is
        // fixed by three points not on one line.
        let parts = admitted.parts();
        let mut owners = Vec::with_capacity(parts.faces.len());
        for (f, pose) in admitted.poses().iter().enumerate() {
            let owner = owner_of(parts, f).ok_or_else(|| lost(f))?;
            let expected = self.pose(owner).ok_or_else(|| lost(f))?;
            let ring = parts.sheet_polygon(f).ok_or_else(|| lost(f))?;
            if pose.distance_on(&expected, ring) > TOL {
                return Err(internal(format!(
                    "the precrease moved face {}",
                    parts.faces[f].id
                )));
            }
            owners.push(owner);
        }

        // This state's sides, on the pairs each plane's own problem counts.
        let facing = |f: usize| {
            let plane = admitted.planes().get(*admitted.plane_of().get(f)?)?;
            plane.front_up(f)
        };
        let mut order = SideOrder::new();
        for pair in admitted.pairs() {
            let (Some(f), Some(g)) = (
                parts.face_position(pair.lo()),
                parts.face_position(pair.hi()),
            ) else {
                return Err(internal(format!("pair {pair:?} names no face")));
            };
            let (Some(f_up), Some(g_up)) = (facing(f), facing(g)) else {
                return Err(internal(format!("pair {pair:?} lies in no plane")));
            };
            let same_facing = f_up == g_up;
            let side = self
                .parts
                .order
                .side(owners[f], owners[g], same_facing)
                .ok_or_else(|| {
                    internal(format!(
                        "no side for {} and {}, parts of {} and {}",
                        pair.lo(),
                        pair.hi(),
                        owners[f],
                        owners[g]
                    ))
                })?;
            order.set(pair.lo(), pair.hi(), side, same_facing);
        }
        let state = admitted.with_order(order)?;
        Ok(if state.is_flat() {
            state.into_parts().normalise(None)?
        } else {
            Normalised::Spatial(state)
        })
    }
}

/// Whether a precrease's refusal may not hold the other way: every refusal
/// but those of its line, its picks and its extent, which the 3D fold's own
/// fixes do not ask the other direction of either (`FoldParent::fold`), and
/// the flat precrease's do not (`State::precrease_extent`).
fn depends_on_direction(refusal: &SpatialRefusal) -> bool {
    !matches!(
        refusal,
        SpatialRefusal::Flat(
            FoldRefusal::NearMiss { .. }
                | FoldRefusal::NoMovingSide
                | FoldRefusal::WitnessNotInFace { .. }
                | FoldRefusal::SeedNotOnMovingSide { .. }
                | FoldRefusal::NotInPlane { .. }
                | FoldRefusal::ExtentOffPaper { .. }
                | FoldRefusal::ExtentTooShort { .. }
                | FoldRefusal::ExtentMissesPaper
        ) | SpatialRefusal::InvalidTurn { .. }
            | SpatialRefusal::TuckNeedsFlatLanding
            | SpatialRefusal::TuckNeedsFullTurn { .. }
            | SpatialRefusal::CreaseNotFound { .. }
            | SpatialRefusal::CreaseNotHinge { .. }
    )
}
