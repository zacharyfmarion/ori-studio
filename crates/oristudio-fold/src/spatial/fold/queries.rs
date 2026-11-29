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

use crate::fold::layers::Layers;
use crate::fold::line::{self, Axis, Classified};
use crate::fold::section::{CrossSection, DepthChoice, cross_section_in, depth_choices_in};
use crate::fold::{ClosurePolicy, Seed};
use crate::landmarks::{Landmarks, landmarks_in};
use crate::pattern::{FaceId, Letter, VertexId};
use crate::refusal::Side;
use crate::view::{Direction, View};

use super::super::SpatialState;
use super::super::angle::Turn;
use super::super::flat::UpSide;
use super::super::layers::PlaneLayers;
use super::super::pose::PlaneFrame;
use super::super::refusal::SpatialRefused;
use super::parent::Parent;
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
