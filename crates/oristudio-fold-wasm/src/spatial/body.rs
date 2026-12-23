//! A 3D state's or a 3D fold's refusal on the wire (`SpatialRefusal`, plan
//! "Bridge, wire, fingerprints"): its stable code, and the fields that say
//! what it is beyond the faces and creases every wire refusal names.
//!
//! The engine's refusal is not a serde type, and its codes are not its arms'
//! names (Edit's refusals keep Edit's codes, a plane's check the flat
//! engine's), so each arm is written here, by an exhaustive match: an arm
//! the engine adds does not compile until it has its wire shape. The flat
//! engine's own refusals never reach this body: they cross as the flat
//! refusals they are (`crate::wire::Refusal`'s `From<SpatialRefused>`).
//!
//! Never a sentence: a face map's detail, which is one, is left out, and so
//! is a plane's flat refusal's own body, whose faces and vertices the wire
//! refusal names.

use oristudio_cp::folding3d::Fold3dRefusalWire;
use oristudio_cp::folding3d::wire::SeedKindCode;
use oristudio_fold::{EdgeId, SpatialRefusal};
use oristudio_layer_order::FacePair;
use serde::Serialize;

use crate::wire::Point;

/// A 3D refusal's body (see the module docs), tagged by `code`.
#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(untagged)]
pub enum SpatialBody {
    /// Only the code; the faces and creases it names are the wire
    /// refusal's.
    Bare { code: &'static str },
    /// A crease: an open angle on a crease that is no folded one, an open
    /// crease whose faces lie in one plane, the crease that holds the paper,
    /// a standing face's hinge it would pierce.
    Crease { code: &'static str, edge: EdgeId },
    /// Edit's own refusal, on Edit's wire, with the sheet point and the
    /// crease it names when it names them.
    Edit {
        code: &'static str,
        edit: Fold3dRefusalWire,
        #[serde(skip_serializing_if = "Option::is_none")]
        at: Option<Point>,
        #[serde(skip_serializing_if = "Option::is_none")]
        edge: Option<EdgeId>,
    },
    /// Where the paper passes through itself at its vertices (sheet points).
    Points {
        code: &'static str,
        points: Vec<Point>,
    },
    /// A sheet point: in no face, on no crease.
    Point { code: &'static str, point: Point },
    /// A stored hinge angle that Edit's placement does not measure.
    Hinge {
        code: &'static str,
        edge: EdgeId,
        stored_degrees: f64,
        measured_degrees: f64,
    },
    /// A plane: its images off Edit's placement by `residual`, or its own
    /// flat check (the flat engine's code, or `plane_order`).
    Plane {
        code: &'static str,
        plane: usize,
        #[serde(skip_serializing_if = "Option::is_none")]
        residual: Option<f64>,
    },
    /// Pairs of faces the order misses, or holds across planes.
    Pairs {
        code: &'static str,
        pairs: Vec<[oristudio_fold::FaceId; 2]>,
    },
    /// Edit's chord check: chords that interleave, or that the order leaves
    /// undecided, the first at these creases.
    Interleaving {
        code: &'static str,
        crossings: usize,
        unordered: usize,
        edges: [EdgeId; 2],
    },
    /// Two faces in two planes crossing by `depth`.
    Depth { code: &'static str, depth: f64 },
    /// A seed of Edit's forward constraints the order breaks: `upper` must
    /// lie above `lower` by the rule `kind`, read at crease `edge`.
    Seed {
        code: &'static str,
        kind: SeedKindCode,
        edge: EdgeId,
        upper: oristudio_fold::FaceId,
        lower: oristudio_fold::FaceId,
        held: bool,
    },
    /// Paper through paper that no order repairs, at `count` places.
    Crossing {
        code: &'static str,
        count: usize,
        edges: Vec<EdgeId>,
    },
    /// A hinge the turn would take past flat, from and to its signed angle
    /// (1e-7° units, valley positive).
    PastFlat {
        code: &'static str,
        edge: EdgeId,
        from: i64,
        to: i64,
    },
    /// A turn (1e-7° units): where the sweep meets paper standing in it, or
    /// a tuck's turn that is not a full one.
    Turn { code: &'static str, turn: u32 },
    /// A turn that is no fold, in signed 1e-7° units.
    Units { code: &'static str, units: i64 },
    /// A fold that stands on a crease that is no hinge of the flap clicked.
    NotHinge {
        code: &'static str,
        edge: EdgeId,
        point: Point,
    },
    /// A defect, with its diagnostic.
    Internal { code: &'static str, message: String },
}

impl SpatialBody {
    /// The body of `refusal`, any arm but a flat refusal's own (which crosses
    /// as the flat refusal it is, and is read here only as its code).
    pub fn of(refusal: &SpatialRefusal) -> SpatialBody {
        let code = refusal.code();
        let pairs = |pairs: &[FacePair]| pairs.iter().map(|pair| pair.faces()).collect();
        match refusal {
            SpatialRefusal::Flat(_)
            | SpatialRefusal::FaceMap { .. }
            | SpatialRefusal::OrderUnknownFace { .. }
            | SpatialRefusal::EdgeOnContact { .. }
            | SpatialRefusal::CompoundWorkingPlane
            | SpatialRefusal::CompoundClearance { .. }
            | SpatialRefusal::SquashWorkingPlane
            | SpatialRefusal::SquashClearance { .. }
            | SpatialRefusal::NeedsUp
            | SpatialRefusal::TuckNeedsFlatLanding
            | SpatialRefusal::FlatParent => SpatialBody::Bare { code },
            SpatialRefusal::OpenUnknownCrease { edge }
            | SpatialRefusal::OpenNotFolded { edge }
            | SpatialRefusal::OpenInOnePlane { edge, .. }
            | SpatialRefusal::PaperHeld { edge, .. }
            | SpatialRefusal::StandingPaperPierces { edge, .. } => {
                SpatialBody::Crease { code, edge: *edge }
            }
            SpatialRefusal::Edit { refusal, at, edge } => SpatialBody::Edit {
                code,
                edit: Fold3dRefusalWire::from(*refusal),
                at: *at,
                edge: *edge,
            },
            SpatialRefusal::Tolerance { refusal, .. } => SpatialBody::Edit {
                code,
                edit: Fold3dRefusalWire::from(*refusal),
                at: None,
                edge: None,
            },
            SpatialRefusal::LocalCrossing { points } => SpatialBody::Points {
                code,
                points: points.clone(),
            },
            SpatialRefusal::UpNotInFace { point } | SpatialRefusal::CreaseNotFound { point } => {
                SpatialBody::Point {
                    code,
                    point: *point,
                }
            }
            SpatialRefusal::HingeMismatch {
                edge,
                stored_degrees,
                measured_degrees,
            } => SpatialBody::Hinge {
                code,
                edge: *edge,
                stored_degrees: *stored_degrees,
                measured_degrees: *measured_degrees,
            },
            SpatialRefusal::PlaneOffPlacement {
                plane, residual, ..
            } => SpatialBody::Plane {
                code,
                plane: *plane,
                residual: Some(*residual),
            },
            SpatialRefusal::Plane { plane, .. } => SpatialBody::Plane {
                code,
                plane: *plane,
                residual: None,
            },
            SpatialRefusal::OrderMissingPairs { pairs: missing }
            | SpatialRefusal::OrderAcrossPlanes { pairs: missing } => SpatialBody::Pairs {
                code,
                pairs: pairs(missing),
            },
            SpatialRefusal::Interleaving {
                crossings,
                unordered,
                edges,
                ..
            } => SpatialBody::Interleaving {
                code,
                crossings: *crossings,
                unordered: *unordered,
                edges: *edges,
            },
            SpatialRefusal::FacesCross { depth, .. } => SpatialBody::Depth {
                code,
                depth: *depth,
            },
            SpatialRefusal::Seed {
                kind,
                edge,
                upper,
                lower,
                held,
            } => SpatialBody::Seed {
                code,
                kind: SeedKindCode::from(*kind),
                edge: *edge,
                upper: *upper,
                lower: *lower,
                held: *held,
            },
            SpatialRefusal::Crossing { count, edges, .. } => SpatialBody::Crossing {
                code,
                count: *count,
                edges: edges.clone(),
            },
            SpatialRefusal::FoldsPastFlat { edge, from, to } => SpatialBody::PastFlat {
                code,
                edge: *edge,
                from: *from,
                to: *to,
            },
            SpatialRefusal::SweepsThroughPaper { turn, .. }
            | SpatialRefusal::TuckNeedsFullTurn { turn } => SpatialBody::Turn { code, turn: *turn },
            SpatialRefusal::InvalidTurn { units } => SpatialBody::Units {
                code,
                units: *units,
            },
            SpatialRefusal::CreaseNotHinge { edge, point } => SpatialBody::NotHinge {
                code,
                edge: *edge,
                point: *point,
            },
            SpatialRefusal::Internal { message } => SpatialBody::Internal {
                code,
                message: message.clone(),
            },
        }
    }

    /// The stable code.
    pub fn code(&self) -> &'static str {
        match self {
            SpatialBody::Bare { code }
            | SpatialBody::Crease { code, .. }
            | SpatialBody::Edit { code, .. }
            | SpatialBody::Points { code, .. }
            | SpatialBody::Point { code, .. }
            | SpatialBody::Hinge { code, .. }
            | SpatialBody::Plane { code, .. }
            | SpatialBody::Pairs { code, .. }
            | SpatialBody::Interleaving { code, .. }
            | SpatialBody::Depth { code, .. }
            | SpatialBody::Seed { code, .. }
            | SpatialBody::Crossing { code, .. }
            | SpatialBody::PastFlat { code, .. }
            | SpatialBody::Turn { code, .. }
            | SpatialBody::Units { code, .. }
            | SpatialBody::NotHinge { code, .. }
            | SpatialBody::Internal { code, .. } => code,
        }
    }
}

#[cfg(test)]
mod tests {
    use oristudio_fold::{FaceId, FoldRefusal};
    use serde_json::json;

    use super::*;

    /// Each body is its refusal's code beside its own fields, flat, as every
    /// other wire refusal is.
    #[test]
    fn a_body_is_its_code_beside_its_fields() {
        let held = SpatialBody::of(&SpatialRefusal::PaperHeld {
            edge: EdgeId(7),
            faces: [FaceId(2), FaceId(5)],
        });
        assert_eq!(
            serde_json::to_value(&held).ok(),
            Some(json!({ "code": "fold_paper_held", "edge": 7 }))
        );
        let swept = SpatialBody::of(&SpatialRefusal::SweepsThroughPaper {
            turn: 900_000_000,
            faces: [FaceId(1), FaceId(3)],
        });
        assert_eq!(
            serde_json::to_value(&swept).ok(),
            Some(json!({ "code": "fold_sweeps_through_paper", "turn": 900_000_000 }))
        );
        let past = SpatialBody::of(&SpatialRefusal::FoldsPastFlat {
            edge: EdgeId(4),
            from: 900_000_000,
            to: 2_700_000_000,
        });
        assert_eq!(
            serde_json::to_value(&past).ok(),
            Some(
                json!({ "code": "folds_past_flat", "edge": 4, "from": 900_000_000_i64, "to": 2_700_000_000_i64 })
            )
        );
        let plane = SpatialBody::of(&SpatialRefusal::Plane {
            plane: 2,
            refusal: FoldRefusal::LayerOrder {
                violations: Vec::new(),
            },
        });
        assert_eq!(
            serde_json::to_value(&plane).ok(),
            Some(json!({ "code": "plane_order", "plane": 2 }))
        );
        assert_eq!(
            SpatialBody::of(&SpatialRefusal::NeedsUp).code(),
            "needs_up",
            "the code is the engine's"
        );
    }
}
