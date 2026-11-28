//! Why the spike refused (spike only). Codes follow the plan's names where it
//! gives one (`fold_paper_held`, `folds_past_flat`,
//! `fold_sweeps_through_paper`, `edge_on_contact`); the rest name the
//! validity step that failed.

use oristudio_cp::folding3d::Fold3dRefusal;
use oristudio_layer_order::Violation;

use crate::pattern::{EdgeId, FaceId};
use crate::refusal::{FoldRefusal, Refused};

type Point = [f64; 2];

#[derive(Debug, Clone, PartialEq)]
pub enum Refusal3d {
    /// A refusal of the flat code the spike copies or calls, with its fixes.
    Flat(Refused),
    /// Edit's admission gate refused the crease pattern with angles.
    Edit(Fold3dRefusal),
    /// Edit's admission placed it but found paper through itself at these
    /// vertices: a refusal here, though Edit draws it (plan, "State model").
    LocalCrossing {
        points: Vec<Point>,
    },
    /// Edit's plane partition raised a tolerance alarm.
    Tolerance(Fold3dRefusal),
    /// Edit re-traced the crease pattern into other faces than Fold's.
    FaceMap {
        detail: String,
    },
    /// A stored angle is not the one Edit's placement measures.
    HingeMismatch {
        edge: EdgeId,
        stored_degrees: f64,
        measured_degrees: f64,
    },
    /// The stored order's pairs are not Edit's coplanar overlaps.
    OrderShape {
        missing: Vec<(FaceId, FaceId)>,
        extra: Vec<(FaceId, FaceId)>,
    },
    /// A plane's own view or its layer-order check.
    PlaneOrder {
        plane: usize,
        violations: Vec<Violation>,
    },
    PlaneView {
        plane: usize,
        message: String,
    },
    /// Edit's chord check, with Fold's order as its `above`.
    Interleaving {
        crossings: usize,
        unordered: usize,
    },
    /// Validity 7b: a seed of Edit's forward constraints that Fold's order
    /// breaks (`wall` for the wall rule), or one it does not hold.
    EditSeed {
        seed: super::contact::SeedBreak,
        unordered: bool,
    },
    /// Validity 7b: a crossing Edit's forward constraints say no order
    /// repairs (a crease through a face from both sides, two sheets).
    EditCrossing {
        count: usize,
        first: String,
    },
    /// Validity 8: two faces in two planes whose interiors cross.
    FacesCross {
        faces: (FaceId, FaceId),
        depth: f64,
    },
    /// Paper that would move is joined to paper that stays along this crease,
    /// off the fold line.
    PaperHeld {
        edge: EdgeId,
    },
    /// This hinge would turn past flat.
    FoldsPastFlat {
        edge: EdgeId,
    },
    /// Paper lying in a plane through the fold line is inside the sweep: the
    /// fold stops where it meets it (D2), `angle` units into the turn.
    SweepsThroughPaper {
        angle: u32,
        faces: Vec<FaceId>,
    },
    /// Moving paper arriving against paper that stays from both sides, or
    /// edge on.
    EdgeOnContact {
        faces: (FaceId, FaceId),
    },
    /// Moving paper in a plane the turn spins about its own normal: it would
    /// slide over paper it overlaps.
    InPlaneSlide {
        faces: (FaceId, FaceId),
    },
    /// The point names no face of the fold's plane.
    NotInPlane {
        point: Point,
    },
    /// Edit placed a face away from the rigid motion the fold predicts.
    PredictionMismatch {
        face: FaceId,
        residual: f64,
    },
    /// A flat result whose paper that stayed lies off the table, with no
    /// `up` to re-base it by (D5).
    NeedsUp,
    /// Something the spike does not do.
    Unsupported(&'static str),
    /// A state that breaks one of the spike's own invariants.
    Invalid(String),
}

impl Refusal3d {
    pub fn code(&self) -> &'static str {
        match self {
            Refusal3d::Flat(refused) => refused.refusal.code(),
            Refusal3d::Edit(_) => "edit_refused",
            Refusal3d::LocalCrossing { .. } => "local_crossing",
            Refusal3d::Tolerance(_) => "tolerance_window",
            Refusal3d::FaceMap { .. } => "face_map",
            Refusal3d::HingeMismatch { .. } => "hinge_mismatch",
            Refusal3d::OrderShape { .. } => "order_shape",
            Refusal3d::PlaneOrder { .. } => "plane_order",
            Refusal3d::PlaneView { .. } => "plane_view",
            Refusal3d::Interleaving { .. } => "interleaving",
            Refusal3d::EditSeed { seed, unordered } => match (seed.kind, unordered) {
                (_, true) => "edit_seed_unordered",
                (oristudio_cp::folding3d::SeedKind::Wall, false) => "wall",
                _ => "edit_seed",
            },
            Refusal3d::EditCrossing { .. } => "edit_crossing",
            Refusal3d::FacesCross { .. } => "faces_cross",
            Refusal3d::PaperHeld { .. } => "fold_paper_held",
            Refusal3d::FoldsPastFlat { .. } => "folds_past_flat",
            Refusal3d::SweepsThroughPaper { .. } => "fold_sweeps_through_paper",
            Refusal3d::EdgeOnContact { .. } => "edge_on_contact",
            Refusal3d::InPlaneSlide { .. } => "in_plane_slide",
            Refusal3d::NotInPlane { .. } => "not_in_plane",
            Refusal3d::PredictionMismatch { .. } => "prediction_mismatch_3d",
            Refusal3d::NeedsUp => "needs_up",
            Refusal3d::Unsupported(_) => "unsupported",
            Refusal3d::Invalid(_) => "invalid",
        }
    }
}

impl From<FoldRefusal> for Refusal3d {
    fn from(refusal: FoldRefusal) -> Refusal3d {
        Refusal3d::Flat(refusal.into())
    }
}

impl From<Refused> for Refusal3d {
    fn from(refused: Refused) -> Refusal3d {
        Refusal3d::Flat(refused)
    }
}

impl std::fmt::Display for Refusal3d {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        write!(f, "{}: {self:?}", self.code())
    }
}

impl std::error::Error for Refusal3d {}
