//! What one plane of a 3D state shows before anything folds
//! (`implementation-plans/fold-3d-folds.md`, "The 3D fold", the fold table's
//! row "Cross-section, depth picker, partial precrease, landmarks: seams,
//! scoped to a plane"; UX section 3, "Picking the line" and "Which layers
//! fold"): its landmarks, the layers along a line in it and the moving sets
//! a depth pick can take. Each is the flat code's, run on the plane's layers
//! through the `Layers` seam (`crate::fold::layers`), so only the plane's
//! own faces have features, cover one another, cross a section or stack at
//! a pick. A plane is named by a reference face, a sheet point inside it, as
//! a 3D fold names its plane (D4); a pick on paper off the plane is refused
//! `not_in_plane`.
//!
//! # Seen from a side
//!
//! What covers what, and which way is left along a line, depend on the side
//! of the plane the viewer is on. A flat state's own view says; a plane of a
//! 3D state has no one viewer, since the camera orbits. So each query takes
//! the side of the reference face the viewer sees ([`UpSide`]): the front,
//! or the back.
//!
//! # What the landmarks do not see
//!
//! Coverage is the plane's own paper's. Paper of another plane between the
//! viewer and this one is not read: whether it hides a landmark depends on
//! the camera, which only the pane knows (the plan's "that plane's
//! landmarks that no nearer paper covers", compared in screen pixels on the
//! 3D pane, Phase 2).

use oristudio_geometry::Line;
use serde::Serialize;

use crate::anchor::{holds, segment_positions_in};
use crate::anchored::LineRefusal;
use crate::axioms::{
    Axiom, AxiomCandidate, AxiomReplay, Mover, candidates_in, movers_on_in, root_in,
};
use crate::crease_marks::Extent;
use crate::fold::layers::Layers;
use crate::fold::line::{self, Axis, Classified};
use crate::fold::partial::{extent_along, off_the_layers};
use crate::fold::section::{Along, CrossSection, DepthChoice, cross_section_in, depth_choices_in};
use crate::fold::{ActionKind, FoldActionGeometry, Seen, Within, action_along};
use crate::fold::{ClosurePolicy, FoldAnalysis, Seed};
use crate::landmarks::{Landmarks, landmarks_in};
use crate::pattern::{FaceId, Letter, VertexId};
use crate::refusal::{FoldRefusal, Side};
use crate::view::{Direction, View};

use super::super::SpatialState;
use super::super::angle::Turn;
use super::super::flat::UpSide;
use super::super::layers::PlaneLayers;
use super::super::pose::PlaneFrame;
use super::super::refusal::SpatialRefused;
use super::parent::Parent;
use super::placements::tuck_moves;
use super::{SpatialFold, internal, moves, plane_at};

type Point = [f64; 2];

/// One plane's landmarks (see the module docs): points, lines and segments
/// in the plane's 2D frame, each with the sheet anchors a step stores.
#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct PlaneLandmarks {
    /// The plane, by its index among the state's planes.
    pub plane: usize,
    /// The plane's frame in the model frame: a landmark at `[x, y]` lies at
    /// `origin + x·u + y·v`.
    pub frame: PlaneFrame,
    /// Its features, as a flat state's landmarks are, in the plane's frame
    /// and seen from the side asked.
    #[serde(flatten)]
    pub landmarks: Landmarks,
}

impl SpatialState {
    /// The landmarks of the plane of the face at `on`, seen from its `seen`
    /// side, with `marks` (Divide-line marks, sheet points) among the
    /// points: a mark off the plane's paper is left out, as one off the
    /// paper is from a flat state's. Coverage is the plane's own (see the
    /// module docs).
    pub fn plane_landmarks(
        &self,
        on: Point,
        seen: UpSide,
        marks: &[Point],
    ) -> Result<PlaneLandmarks, SpatialRefused> {
        let (plane, layers) = plane_at(self, on)?;
        let view = seen_from(&layers, on, seen)?;
        let frame = self
            .planes()
            .get(plane)
            .ok_or_else(|| internal(format!("plane {plane} has no view")))?
            .frame();
        Ok(PlaneLandmarks {
            plane,
            frame,
            landmarks: landmarks_in(&layers, view, marks),
        })
    }

    /// The paper along `line` (in the plane's frame) on its `side`, in the
    /// plane of the face at `on`, seen from that face's `seen` side: the
    /// layer picker's section, a flat state's `cross_section` read in the
    /// plane. Its scene points are the plane's frame.
    pub fn plane_cross_section(
        &self,
        on: Point,
        line: &Line,
        side: Side,
        seen: UpSide,
    ) -> Result<CrossSection, SpatialRefused> {
        let (_, layers) = plane_at(self, on)?;
        let view = seen_from(&layers, on, seen)?;
        let classified = classify(&layers, line, side)?;
        Ok(cross_section_in(&layers, view, classified)?)
    }

    /// The distinct moving sets of the top 1, 2, … layers of the plane of
    /// the face at `op.on` at the sheet point `at` (the bottom ones for a
    /// fold away from the plane's up), for the fold of `op`'s line, side,
    /// letter and placement: a flat state's `depth_choices` read in the
    /// plane. Each choice's moving set is the whole fold's, with the paper
    /// it carries off the plane; a depth whose fold is refused (held paper,
    /// say) is left out, and every deeper one with it. `op`'s seed, closure
    /// and turn are not read. A pick off the plane is refused
    /// `not_in_plane`.
    pub fn plane_depth_choices(
        &self,
        op: &SpatialFold,
        at: Point,
    ) -> Result<Vec<DepthChoice>, SpatialRefused> {
        let (plane, layers) = plane_at(self, op.on)?;
        let reference = layers.face_named(op.on)?;
        let front_up = layers.isometries()[reference].front_up();
        // Valley on the reference face's front is toward the plane's up iff
        // that front looks up, as the 3D fold reads it.
        let direction = if (op.letter == Letter::Valley) == front_up {
            Direction::Valley
        } else {
            Direction::Mountain
        };
        let classified = classify(&layers, &op.line, op.side)?;
        let choices = depth_choices_in(&layers, classified, direction, &op.placement, at)?;

        // Each depth with what else its fold moves.
        let parent = Parent::spatial(self);
        let faces = &self.parts().faces;
        let mut out: Vec<DepthChoice> = Vec::with_capacity(choices.len());
        for choice in choices {
            let seeded = SpatialFold {
                seed: Seed::Depth {
                    at,
                    layers: choice.layers,
                },
                closure: ClosurePolicy::Include,
                turn: Turn::FULL,
                ..op.clone()
            };
            let Ok(moved) = moves(&parent, plane, &layers, &seeded) else {
                break;
            };
            let moving: Vec<FaceId> = (0..faces.len())
                .filter(|&f| moved.moving[f])
                .map(|f| faces[f].id)
                .collect();
            match out.last_mut() {
                Some(last) if last.moving == moving => last.through = choice.through,
                _ => out.push(DepthChoice {
                    moving,
                    picked: moved.analysis.picked,
                    added: moved.analysis.added,
                    ..choice
                }),
            }
        }
        Ok(out)
    }

    /// How the plane of the face at `on` is seen from that face's `seen`
    /// side: its own view, turned over when that side looks away from the
    /// plane's up, with no rotation. The plane's cross-section and a fold's
    /// picture there ([`SpatialState::plane_action`]) draw its frame under
    /// this view, so a point `[x, y]` they answer is the plane's point
    /// `[−x, y]` when it is turned over.
    pub fn plane_seen(&self, on: Point, seen: UpSide) -> Result<View, SpatialRefused> {
        let (_, layers) = plane_at(self, on)?;
        seen_from(&layers, on, seen)
    }

    /// What the fold `op` would move in the plane of its reference face,
    /// without folding (a tool's preview, plan D14 tier 2): the 3D fold's
    /// steps 1 to 3 (its plane's closure, drag-along across planes, held
    /// paper and the departure rule), as a flat state's analysis reads, in
    /// the plane's frame. A refusal is the fold's there, with the flat
    /// code's fixes; the motion and the landing are not judged, as a flat
    /// analysis judges neither.
    pub fn plane_analysis(&self, op: &SpatialFold) -> Result<PlaneAnalysis, SpatialRefused> {
        let (plane, layers) = plane_at(self, op.on)?;
        let moved = moves(&Parent::spatial(self), plane, &layers, op)?;
        Ok(PlaneAnalysis {
            plane,
            frame: self.plane_frame(plane)?,
            analysis: moved.public(&self.parts.faces),
            carried: moved.carried(&self.parts.faces),
        })
    }

    /// The picture of a fold of `kind` in the plane of `op`'s reference
    /// face, seen from that face's `seen` side, before anything lands (a
    /// tool's preview, plan D12): a flat state's `fold_action` read in the
    /// plane, its line across the plane's own paper with the spans where
    /// moving paper meets it (hidden where paper of the plane that stays
    /// covers it, as seen), the faces that move (paper carried off the plane
    /// among them) and the arrow's grip, whose image's depth needs a landed
    /// state and is none. Its points are the plane's frame under
    /// [`SpatialState::plane_seen`]'s view. A precrease of part of its line
    /// (`extent`) is drawn along that part only, and refused where the
    /// precrease is ([`SpatialState::precrease`]); a whole one, or a fold,
    /// where [`SpatialState::plane_analysis`] is.
    pub fn plane_action(
        &self,
        op: &SpatialFold,
        kind: ActionKind,
        seen: UpSide,
        extent: &Extent,
    ) -> Result<PlaneAction, SpatialRefused> {
        let (plane, layers) = plane_at(self, op.on)?;
        let view = seen_from(&layers, op.on, seen)?;
        let (analysis, extent) = if extent.is_whole() {
            let moved = moves(&Parent::spatial(self), plane, &layers, op)?;
            (moved.public(&self.parts.faces), None)
        } else {
            let analysis = self.precrease(op, extent)?.report.fold.analysis;
            let [t0, t1] = extent_along(&layers, &analysis.line, extent)?;
            let line = analysis.line;
            (analysis, Some([line.point_at(t0), line.point_at(t1)]))
        };
        self.action_in(plane, &layers, view, &analysis, kind, extent)
    }

    /// What the tuck of `op` against the face at the sheet point `at` would
    /// move, picked by hand (a `landing: against` step), without folding:
    /// flat paper's `State::analyse_tuck_fold` read on the plane view. Its
    /// moving set is the one the tuck lands ([`super::fold_against`]), not
    /// the plain fold's, and it is refused as that tuck is before it lands:
    /// short of a full turn, at a target off the plane or one the fold
    /// moves, and at one the block lands nowhere on (`tuck_infeasible`,
    /// without the targets the tuck offers instead, as on flat paper).
    pub fn plane_tuck_analysis(
        &self,
        op: &SpatialFold,
        at: Point,
    ) -> Result<PlaneAnalysis, SpatialRefused> {
        let (plane, moved) = tuck_moves(self, op, at)?;
        Ok(PlaneAnalysis {
            plane,
            frame: self.plane_frame(plane)?,
            analysis: moved.public(&self.parts.faces),
            carried: moved.carried(&self.parts.faces),
        })
    }

    /// The picture of the tuck of `op` against the face at the sheet point
    /// `at`, picked by hand, in the plane of `op`'s reference face, seen
    /// from that face's `seen` side, before it lands: flat paper's
    /// `State::tuck_action`, a plain fold's picture of the block the tuck
    /// moves ([`SpatialState::plane_tuck_analysis`], which refuses where it
    /// does), as [`SpatialState::plane_action`] draws one.
    pub fn plane_tuck_action(
        &self,
        op: &SpatialFold,
        at: Point,
        seen: UpSide,
    ) -> Result<PlaneAction, SpatialRefused> {
        let (plane, layers) = plane_at(self, op.on)?;
        let view = seen_from(&layers, op.on, seen)?;
        let (_, moved) = tuck_moves(self, op, at)?;
        let analysis = moved.public(&self.parts.faces);
        self.action_in(plane, &layers, view, &analysis, ActionKind::Fold, None)
    }

    /// The picture of a fold of `kind` that moves what `analysis` says, in
    /// plane `plane`, whose layers are `layers`, seen as `view` says;
    /// `extent`, the ends of the part of its line a partial precrease marks.
    fn action_in(
        &self,
        plane: usize,
        layers: &PlaneLayers<'_>,
        view: View,
        analysis: &FoldAnalysis,
        kind: ActionKind,
        extent: Option<[Point; 2]>,
    ) -> Result<PlaneAction, SpatialRefused> {
        let classified = classify(layers, &analysis.line, analysis.side)?;
        let along = Along::of(layers, classified, view)?;
        let seen = Seen { view, landed: None };
        Ok(PlaneAction {
            plane,
            frame: self.plane_frame(plane)?,
            action: action_along(
                layers,
                seen,
                &along,
                analysis,
                kind,
                Within::default(),
                extent,
            ),
        })
    }

    /// The folds an axiom yields in the plane of the face at `on`, each with
    /// its root number, its line in the plane's frame and the side it moves:
    /// a flat state's `axiom_candidates` read in the plane (the fold table's
    /// first row: Π from the reference face), its inputs resolved on the
    /// plane's paper and the construction run on the plane's own
    /// silhouette. An input on paper off the plane is refused `not_in_plane`.
    pub fn plane_axiom_candidates(
        &self,
        on: Point,
        axiom: &Axiom,
    ) -> Result<PlaneAxiomCandidates, PlaneLineRefused> {
        let (plane, layers) = plane_at(self, on)?;
        inputs_in_plane(&layers, axiom)?;
        Ok(PlaneAxiomCandidates {
            plane,
            frame: self.plane_frame(plane)?,
            candidates: candidates_in(&layers, axiom)?,
        })
    }

    /// Replay of an axiom line on the plane of the face at `on`: the root
    /// nearest the line a step stored, in the plane's frame (a flat state's
    /// `axiom_root` read in the plane).
    pub fn plane_axiom_root(
        &self,
        on: Point,
        axiom: &Axiom,
        stored: &Line,
    ) -> Result<AxiomReplay, PlaneLineRefused> {
        let (_, layers) = plane_at(self, on)?;
        inputs_in_plane(&layers, axiom)?;
        Ok(root_in(&layers, axiom, stored)?)
    }

    /// What a flat state's anchored fold checks once it has moved paper
    /// (`State::check_resolved_movers`), for an axiom fold in the plane of
    /// the face at `on` along `line` (its frame) moving `side`: every
    /// feature the axiom carries from that side lies on a face in `moving`
    /// (the parent's faces that move, in id order), a point on any face of
    /// the state holding it, a segment on the plane's faces holding it.
    pub fn check_plane_axiom_movers(
        &self,
        on: Point,
        axiom: &Axiom,
        line: &Line,
        side: Side,
        moving: &[FaceId],
    ) -> Result<(), PlaneLineRefused> {
        let (_, layers) = plane_at(self, on)?;
        let faces = &self.parts.faces;
        for mover in movers_on_in(&layers, axiom, line, side)? {
            let holding: Vec<FaceId> = match mover {
                Mover::Point(p) => (0..faces.len())
                    .filter(|&f| {
                        self.parts
                            .sheet_polygon(f)
                            .is_some_and(|polygon| holds(&polygon, p))
                    })
                    .map(|f| faces[f].id)
                    .collect(),
                Mover::Segment(s) => segment_positions_in(&layers, &s)
                    .into_iter()
                    .map(|f| faces[f].id)
                    .collect(),
            };
            if !holding.iter().any(|f| moving.binary_search(f).is_ok()) {
                return Err(LineRefusal::MoverStays {
                    point: mover.sheet_point(),
                }
                .into());
            }
        }
        Ok(())
    }

    /// The frame of the state's plane `plane`.
    fn plane_frame(&self, plane: usize) -> Result<PlaneFrame, SpatialRefused> {
        Ok(self
            .planes()
            .get(plane)
            .ok_or_else(|| internal(format!("plane {plane} has no view")))?
            .frame())
    }
}

/// Why an axiom line was not answered in a plane of a 3D state: the
/// plane's refusal (a reference face in no face, an input on paper of
/// another plane), or the line's, as a flat state's axioms refuse it (an
/// input off the paper or bent, no root, a feature it carries that does not
/// move).
#[derive(Debug, Clone, PartialEq)]
pub enum PlaneLineRefused {
    Plane(SpatialRefused),
    Line(LineRefusal),
}

impl PlaneLineRefused {
    /// The stable code of whichever refusal it is.
    pub fn code(&self) -> &'static str {
        match self {
            PlaneLineRefused::Plane(refused) => refused.code(),
            PlaneLineRefused::Line(refusal) => refusal.code(),
        }
    }
}

impl From<SpatialRefused> for PlaneLineRefused {
    fn from(refused: SpatialRefused) -> PlaneLineRefused {
        PlaneLineRefused::Plane(refused)
    }
}

impl From<LineRefusal> for PlaneLineRefused {
    fn from(refusal: LineRefusal) -> PlaneLineRefused {
        PlaneLineRefused::Line(refusal)
    }
}

/// What a fold would move in one plane of a 3D state
/// ([`SpatialState::plane_analysis`]).
#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct PlaneAnalysis {
    /// The plane, by its index among the state's planes.
    pub plane: usize,
    /// The plane's frame in the model frame.
    pub frame: PlaneFrame,
    /// As a flat state's analysis, in the plane's frame; `moving` holds every
    /// face of the state that moves, those carried off the plane included.
    pub analysis: FoldAnalysis,
    /// The faces off the plane that move with it, in id order.
    pub carried: Vec<FaceId>,
}

/// A fold's picture in one plane of a 3D state
/// ([`SpatialState::plane_action`]).
#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct PlaneAction {
    pub plane: usize,
    pub frame: PlaneFrame,
    pub action: FoldActionGeometry,
}

/// An axiom's folds in one plane of a 3D state
/// ([`SpatialState::plane_axiom_candidates`]).
#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct PlaneAxiomCandidates {
    pub plane: usize,
    pub frame: PlaneFrame,
    /// As a flat state's, each line in the plane's frame.
    pub candidates: Vec<AxiomCandidate>,
}

/// Every sheet point an axiom's inputs name is on the plane's paper: one on
/// paper of another plane is refused `not_in_plane`, as a free line's anchor
/// is; one off the paper is the construction's to refuse
/// (`point_off_paper`).
fn inputs_in_plane(layers: &PlaneLayers<'_>, axiom: &Axiom) -> Result<(), SpatialRefused> {
    for point in axiom.sheet_points() {
        if layers.resolve(point).is_none() && off_the_layers(layers, point) {
            return Err(FoldRefusal::NotInPlane { point }.into());
        }
    }
    Ok(())
}

/// The view of a plane's layers from the `seen` side of the face at `on`:
/// turned over when that side looks away from the plane's up.
fn seen_from(layers: &PlaneLayers<'_>, on: Point, seen: UpSide) -> Result<View, SpatialRefused> {
    let reference = layers.face_named(on)?;
    let front_up = layers.isometries()[reference].front_up();
    Ok(View {
        flipped: front_up != (seen == UpSide::Front),
        rotation: 0.0,
    })
}

/// `line` on its `side`, snapped and classified in the plane's layers, as a
/// fold along it would be.
fn classify(
    layers: &PlaneLayers<'_>,
    line: &Line,
    side: Side,
) -> Result<Classified, SpatialRefused> {
    let images: Vec<Option<Point>> = (0..layers.vertices().len())
        .map(|v| layers.vertex_image(VertexId(v as u32)))
        .collect();
    Ok(line::classify_in_plane(&images, Axis::new(line, side))?)
}
