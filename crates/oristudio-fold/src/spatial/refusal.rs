//! Why a 3D state was refused (plan, "Validity"): one arm per check, each
//! naming the faces, creases or points it failed on. A refusal is never a
//! crash and never an approximation.
//!
//! [`SpatialRefusal::code`] is the stable snake_case identifier, in the
//! namespace of `FoldRefusal::code`: a refusal of the flat engine's checks
//! keeps its own code, and Edit's refusals keep the codes of Edit's wire
//! (`oristudio_cp::folding3d::wire`).

use oristudio_cp::folding3d::{Fold3dRefusal, SeedKind};
use oristudio_layer_order::FacePair;
use thiserror::Error;

use crate::pattern::{EdgeId, FaceId};
use crate::refusal::FoldRefusal;

type Point = [f64; 2];

/// Everything the 3D state's constructor and its normalisation refuse.
#[derive(Debug, Clone, PartialEq, Error)]
pub enum SpatialRefusal {
    /// Validity 1, or a flat result: one of the flat engine's own checks
    /// (the sheet checks, the root's rigidity, `State::make`).
    #[error("{0}")]
    Flat(FoldRefusal),
    /// `open` names a crease the state does not have.
    #[error("an open angle names crease {edge}, which does not exist")]
    OpenUnknownCrease { edge: EdgeId },
    /// `open` names a border or a flat crease: only a folded crease opens.
    #[error("crease {edge} has an open angle but is not folded")]
    OpenNotFolded { edge: EdgeId },
    /// Validity 2: Edit's admission refused the crease pattern with angles
    /// (a vertex whose creases do not close, a placement that is not path
    /// independent, …). `at` is the sheet point it names, if any, and `edge`
    /// the crease, when it names a segment.
    #[error("Edit's 3D fold refuses the crease pattern: {refusal}")]
    Edit {
        refusal: Fold3dRefusal,
        at: Option<Point>,
        edge: Option<EdgeId>,
    },
    /// Validity 2: Edit placed the paper, but it passes through itself at
    /// these vertices (sheet points). Edit draws such a state; Fold refuses
    /// it.
    #[error("the paper passes through itself at {} vertices", points.len())]
    LocalCrossing { points: Vec<Point> },
    /// Validity 3: Edit's plane partition raised a tolerance alarm: faces
    /// near enough one plane that the partition depends on how it was
    /// computed (D12's near-coplanar refusal). `faces` are the two faces the
    /// alarm names; `refusal` is Edit's, with Edit's own face numbers.
    #[error("faces {faces:?} lie too near one plane to tell apart")]
    Tolerance {
        refusal: Fold3dRefusal,
        faces: Vec<FaceId>,
    },
    /// Validity 3: an open crease whose two faces Edit's partition puts in
    /// one plane: an angle too near 0° or 180° to be told from it.
    #[error("crease {edge} is open, but its faces {faces:?} lie in one plane")]
    OpenInOnePlane { edge: EdgeId, faces: [FaceId; 2] },
    /// Edit traced the crease pattern into other faces than Fold's (the face
    /// map, plan "State model"). `face` is the Fold face that did not match,
    /// when one did not.
    #[error("Edit's faces are not Fold's ({detail}, face {face:?})")]
    FaceMap {
        face: Option<FaceId>,
        detail: &'static str,
    },
    /// Validity 4: a crease's stored angle is not the one Edit's placement
    /// measures between its two faces.
    #[error("crease {edge} is stored at {stored_degrees}° but placed at {measured_degrees}°")]
    HingeMismatch {
        edge: EdgeId,
        stored_degrees: f64,
        measured_degrees: f64,
    },
    /// A plane's images, from Fold's walk across its creases, are this far
    /// from Edit's placement of the same face.
    #[error("face {face} lies {residual} from Edit's placement in plane {plane}")]
    PlaneOffPlacement {
        plane: usize,
        face: FaceId,
        residual: f64,
    },
    /// Validity 5: the order names a face the state does not have.
    #[error("the order names face {face}, which does not exist")]
    OrderUnknownFace { face: FaceId },
    /// Validity 5: Edit's census and Fold's per-plane problem both count
    /// these coplanar overlapping pairs, and the order does not hold them.
    #[error("the order holds no side for {} overlapping pairs", pairs.len())]
    OrderMissingPairs { pairs: Vec<FacePair> },
    /// Validity 5: the order holds pairs of faces that lie in two planes.
    #[error("the order holds {} pairs of faces in two planes", pairs.len())]
    OrderAcrossPlanes { pairs: Vec<FacePair> },
    /// One plane's own check, the flat engine's on that plane's faces: its
    /// walk's vertex residual, its folded view and the stacking cap (with the
    /// plane views, before the order), or its layer order (validity 6:
    /// transitivity per cell, the taco families, letters, pairs). A broken
    /// layer order is coded `plane_order`; every other refusal keeps the flat
    /// engine's own code.
    #[error("plane {plane}: {refusal}")]
    Plane { plane: usize, refusal: FoldRefusal },
    /// Validity 7: Edit's chord check, with Fold's order as its `above`,
    /// finds chords that interleave (`crossings`) or that the order does not
    /// decide (`unordered`); `faces` and `edges` name the first.
    #[error(
        "the order crosses paper at a folded line ({crossings} crossings, {unordered} undecided)"
    )]
    Interleaving {
        crossings: usize,
        unordered: usize,
        edges: [EdgeId; 2],
        faces: [FaceId; 4],
    },
    /// Validity 8: two faces in two planes whose insides cross, away from
    /// any crease, by `depth`.
    #[error("faces {faces:?} pass through each other by {depth}")]
    FacesCross { faces: [FaceId; 2], depth: f64 },
    /// Validity 8b: a seed of Edit's forward constraints that the order
    /// breaks: `upper` must lie above `lower`, by the rule of `kind` read at
    /// crease `edge` (the wall rule among them). `held` is false when the
    /// order holds no side for the pair at all.
    #[error("crease {edge} needs face {upper} above face {lower} ({kind:?})")]
    Seed {
        kind: SeedKind,
        edge: EdgeId,
        upper: FaceId,
        lower: FaceId,
        held: bool,
    },
    /// Validity 8b: paper passing through paper that no order repairs (a
    /// crease through a face from one side to the other, two sheets crossing
    /// on one line); `faces` and `edges` name the first of `count`.
    #[error("paper passes through paper at a folded line ({count} places)")]
    Crossing {
        count: usize,
        edges: Vec<EdgeId>,
        faces: Vec<FaceId>,
    },
    /// Normalisation (D5): a flat result whose paper that stayed lies off
    /// the table needs to know which side faces the viewer.
    #[error("the flat result lies off the table, and no side was given to face the viewer")]
    NeedsUp,
    /// Normalisation: the sheet point naming the face whose side faces the
    /// viewer is in no face.
    #[error("the sheet point {point:?} is in no face")]
    UpNotInFace { point: Point },
    /// A defect, never the input's fault.
    #[error("internal error: {message}")]
    Internal { message: String },
}

impl SpatialRefusal {
    /// The stable snake_case code (see the module docs).
    pub fn code(&self) -> &'static str {
        match self {
            SpatialRefusal::Flat(refusal) => refusal.code(),
            SpatialRefusal::OpenUnknownCrease { .. } => "open_unknown_crease",
            SpatialRefusal::OpenNotFolded { .. } => "open_not_folded",
            SpatialRefusal::Edit { refusal, .. } => edit_code(refusal),
            SpatialRefusal::LocalCrossing { .. } => "local_crossing",
            SpatialRefusal::Tolerance { .. } => "tolerance_window_closed",
            SpatialRefusal::OpenInOnePlane { .. } => "open_in_one_plane",
            SpatialRefusal::FaceMap { .. } => "face_map",
            SpatialRefusal::HingeMismatch { .. } => "hinge_mismatch",
            SpatialRefusal::PlaneOffPlacement { .. } => "plane_off_placement",
            SpatialRefusal::OrderUnknownFace { .. } => "order_unknown_face",
            SpatialRefusal::OrderMissingPairs { .. } => "order_missing_pairs",
            SpatialRefusal::OrderAcrossPlanes { .. } => "order_across_planes",
            SpatialRefusal::Plane {
                refusal: FoldRefusal::LayerOrder { .. },
                ..
            } => "plane_order",
            SpatialRefusal::Plane { refusal, .. } => refusal.code(),
            SpatialRefusal::Interleaving { .. } => "interleaving",
            SpatialRefusal::FacesCross { .. } => "faces_cross",
            SpatialRefusal::Seed {
                kind: SeedKind::Wall,
                held: true,
                ..
            } => "wall",
            SpatialRefusal::Seed { held: false, .. } => "edit_seed_unordered",
            SpatialRefusal::Seed { .. } => "edit_seed",
            SpatialRefusal::Crossing { .. } => "edit_crossing",
            SpatialRefusal::NeedsUp => "needs_up",
            SpatialRefusal::UpNotInFace { .. } => "up_not_in_face",
            SpatialRefusal::Internal { .. } => "internal",
        }
    }

    /// The faces the refusal names, ascending.
    pub fn faces(&self) -> Vec<FaceId> {
        let mut faces = match self {
            SpatialRefusal::Flat(refusal) | SpatialRefusal::Plane { refusal, .. } => {
                refusal.faces()
            }
            SpatialRefusal::OpenInOnePlane { faces, .. } => faces.to_vec(),
            SpatialRefusal::Tolerance { faces, .. } => faces.clone(),
            SpatialRefusal::FaceMap { face, .. } => face.iter().copied().collect(),
            SpatialRefusal::PlaneOffPlacement { face, .. }
            | SpatialRefusal::OrderUnknownFace { face } => vec![*face],
            SpatialRefusal::OrderMissingPairs { pairs }
            | SpatialRefusal::OrderAcrossPlanes { pairs } => {
                pairs.iter().flat_map(|pair| pair.faces()).collect()
            }
            SpatialRefusal::Interleaving { faces, .. } => faces.to_vec(),
            SpatialRefusal::FacesCross { faces, .. } => faces.to_vec(),
            SpatialRefusal::Seed { upper, lower, .. } => vec![*upper, *lower],
            SpatialRefusal::Crossing { faces, .. } => faces.clone(),
            _ => Vec::new(),
        };
        faces.sort_unstable();
        faces.dedup();
        faces
    }

    /// The creases the refusal names, ascending.
    pub fn edges(&self) -> Vec<EdgeId> {
        let mut edges = match self {
            SpatialRefusal::OpenUnknownCrease { edge }
            | SpatialRefusal::OpenNotFolded { edge }
            | SpatialRefusal::OpenInOnePlane { edge, .. }
            | SpatialRefusal::HingeMismatch { edge, .. }
            | SpatialRefusal::Seed { edge, .. } => vec![*edge],
            SpatialRefusal::Edit { edge, .. } => edge.iter().copied().collect(),
            SpatialRefusal::Interleaving { edges, .. } => edges.to_vec(),
            SpatialRefusal::Crossing { edges, .. } => edges.clone(),
            _ => Vec::new(),
        };
        edges.sort_unstable();
        edges.dedup();
        edges
    }
}

impl From<FoldRefusal> for SpatialRefusal {
    fn from(refusal: FoldRefusal) -> SpatialRefusal {
        SpatialRefusal::Flat(refusal)
    }
}

/// Edit's own code for one of its refusals: its wire's, arm for arm, with
/// no `_` arm, so a refusal Edit adds fails to compile until it has one.
fn edit_code(refusal: &Fold3dRefusal) -> &'static str {
    match refusal {
        Fold3dRefusal::NoFaces => "no_faces",
        Fold3dRefusal::FacesUnresolved => "faces_unresolved",
        Fold3dRefusal::Disconnected { .. } => "disconnected",
        Fold3dRefusal::NonCreaseJoin { .. } => "non_crease_join",
        Fold3dRefusal::InteriorCut { .. } => "interior_cut",
        Fold3dRefusal::FlatFoldability { .. } => "flat_foldability",
        Fold3dRefusal::VertexIndeterminate { .. } => "vertex_indeterminate",
        Fold3dRefusal::VertexClosure { .. } => "vertex_closure",
        Fold3dRefusal::LoopNotClosed { .. } => "loop_not_closed",
        Fold3dRefusal::ToleranceWindowClosed { .. } => "tolerance_window_closed",
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use oristudio_cp::geometry::Point as KernelPoint;

    #[test]
    fn codes_are_edits_and_the_flat_engines_where_they_are_theirs() {
        let closure = SpatialRefusal::Edit {
            refusal: Fold3dRefusal::VertexClosure {
                point: KernelPoint::new(0.0, 0.0),
                residual_degrees: 3.0,
            },
            at: Some([0.5, 0.5]),
            edge: None,
        };
        assert_eq!(closure.code(), "vertex_closure");
        let cut = SpatialRefusal::Edit {
            refusal: Fold3dRefusal::InteriorCut {
                line: 3,
                point: KernelPoint::new(0.0, 0.0),
            },
            at: None,
            edge: Some(EdgeId(7)),
        };
        assert_eq!(cut.code(), "interior_cut");
        assert_eq!(
            cut.edges(),
            vec![EdgeId(7)],
            "Fold's crease, not Edit's segment"
        );
        let flat = SpatialRefusal::from(FoldRefusal::UnknownRoot { face: FaceId(4) });
        assert_eq!(flat.code(), "unknown_root");
        assert_eq!(flat.faces(), vec![FaceId(4)]);
        let seed = |kind, held| SpatialRefusal::Seed {
            kind,
            edge: EdgeId(2),
            upper: FaceId(5),
            lower: FaceId(1),
            held,
        };
        assert_eq!(seed(SeedKind::Wall, true).code(), "wall");
        assert_eq!(seed(SeedKind::FullFold, true).code(), "edit_seed");
        assert_eq!(seed(SeedKind::Wall, false).code(), "edit_seed_unordered");
        assert_eq!(
            seed(SeedKind::Wall, true).faces(),
            vec![FaceId(1), FaceId(5)]
        );
        assert_eq!(seed(SeedKind::Wall, true).edges(), vec![EdgeId(2)]);
    }

    /// A plane's refusal is `plane_order` only when its layer order breaks a
    /// rule; the flat engine's other checks on a plane keep their own codes,
    /// and name the faces they name.
    #[test]
    fn a_plane_keeps_the_flat_engines_code_unless_its_order_breaks() {
        let on_plane = |refusal| SpatialRefusal::Plane { plane: 2, refusal };
        let broken = on_plane(FoldRefusal::LayerOrder {
            violations: Vec::new(),
        });
        assert_eq!(broken.code(), "plane_order");
        let residual = on_plane(FoldRefusal::Residual {
            vertex: crate::pattern::VertexId(3),
            face: FaceId(6),
            residual: 1e-3,
        });
        assert_eq!(residual.code(), "residual");
        assert_eq!(residual.faces(), vec![FaceId(6)]);
        let deep = on_plane(FoldRefusal::StackedTooDeep {
            deepest: 90,
            triples: 1 << 40,
            limit: 1 << 30,
        });
        assert_eq!(deep.code(), "stacked_too_deep");
        let many = on_plane(FoldRefusal::TooManyFaces {
            face_count: 5000,
            limit: 4096,
        });
        assert_eq!(many.code(), "too_many_faces");
        let image = on_plane(FoldRefusal::FoldedImage {
            message: "face 4 is not convex".to_string(),
            faces: vec![FaceId(4)],
        });
        assert_eq!(image.code(), "folded_image");
        assert_eq!(image.faces(), vec![FaceId(4)]);
    }
}
