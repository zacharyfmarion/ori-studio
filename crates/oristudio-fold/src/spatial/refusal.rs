//! Why a 3D state was refused (plan, "Validity"): one arm per check, each
//! naming the faces, creases or points it failed on. A refusal is never a
//! crash and never an approximation.
//!
//! [`SpatialRefusal::code`] is the stable snake_case identifier, in the
//! namespace of `FoldRefusal::code`: a refusal of the flat engine's checks
//! keeps its own code, and Edit's refusals keep the codes of Edit's wire
//! (`oristudio_cp::folding3d::wire`).
//!
//! The 3D fold (`super::fold`) refuses with the same enum: its own rules
//! have arms of their own (held paper, past flat, the motion's stops, contact
//! edge on, standing paper, the turn, the tuck, and a fold that stands on a
//! crease that is not its flap's hinge), the flat code it runs on a
//! plane keeps its codes, and the state it lands is refused by the gate's.
//! [`SpatialRefused`] carries such a refusal with the fixes that would work.
//! So does the 3D turn of a flat state, a view step with nothing to turn.

use oristudio_cp::folding3d::{Fold3dRefusal, SeedKind};
use oristudio_layer_order::FacePair;
use thiserror::Error;

use crate::pattern::{EdgeId, FaceId};
use crate::refusal::{Fix, FoldRefusal, Refused};

type Point = [f64; 2];

/// Everything the 3D state's constructor and its normalisation refuse.
#[derive(Debug, Clone, PartialEq, Error)]
pub enum SpatialRefusal {
    /// Validity 1, or a flat result: one of the flat engine's own checks
    /// (the sheet checks, the root's rigidity, `State::make`).
    #[error("{0}")]
    Flat(FoldRefusal),
    /// The selected material must form a single flat working patch.
    #[error("pick paper on one flat or raised panel")]
    CompoundWorkingPlane,
    /// The swept paper reaches a stationary panel, or clearance cannot be certified.
    #[error("the moving paper has too little clearance beside face {}", .faces[1])]
    CompoundClearance { faces: [FaceId; 2] },
    /// The selected material must form one sheet patch with a two-layer flap.
    #[error("pick a two-layer flap with a folded hinge on a single flat or raised panel")]
    SquashWorkingPlane,
    /// A moving wall of the squash crosses stationary off-plane paper.
    #[error("there is too little verified clearance to open the flap beside face {}", .faces[1])]
    SquashClearance { faces: [FaceId; 2] },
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
    /// The 3D fold (plan, "Held paper"): paper that would move is still
    /// joined to paper that stays along crease `edge`, off the fold line, so
    /// rigid paper cannot make the fold. `faces` are the face that would move
    /// and the face that holds it there.
    #[error("crease {edge} still joins face {} to paper that stays", .faces[0])]
    PaperHeld { edge: EdgeId, faces: [FaceId; 2] },
    /// The 3D fold's landing (plan, "Hinges"): the turn would take crease
    /// `edge` past flat, from `from` to `to` (signed 1e-7° units, valley
    /// positive), beyond ±180°.
    #[error("crease {edge} would fold past flat")]
    FoldsPastFlat { edge: EdgeId, from: i64, to: i64 },
    /// The motion check (D1′, D2): the moving face `faces[0]` would pass
    /// through face `faces[1]` on the way, face on, at a contact or from the
    /// fold line: paper standing on the fold line or lying in a plane through
    /// it, or paper in general position, in the sweep. The fold stops where
    /// they first meet; `turn` is the stop's detent, the largest turn the fold
    /// makes (1e-7° units), which is the fix when the paper swept the way the
    /// fold's turn goes.
    #[error("face {} stands in the way of the fold, {turn} units into its turn", .faces[1])]
    SweepsThroughPaper { turn: u32, faces: [FaceId; 2] },
    /// Moving face `faces[0]` meets face `faces[1]`, which stays, in their
    /// own plane edge on: it slides onto it as the turn goes on, its sheet
    /// meeting the other's for the first time or again after coming apart
    /// (the motion check, whose stop's detent is then the fix); their sheets
    /// lie stacked out of order as the fold starts, so no turn slides them
    /// (plan, "Sliding is per sheet"); or it arrives against it from no one
    /// side over their overlap (plan, "Arrival side").
    #[error("face {} meets face {} edge on", .faces[0], .faces[1])]
    EdgeOnContact { faces: [FaceId; 2] },
    /// The 3D fold's landing (plan, "Arrival side"): paper lies flat across
    /// crease `edge`, the hinge of paper standing up from their plane toward
    /// it, so the standing face `faces[0]` would pierce face `faces[1]`.
    #[error("face {} stands up through face {} at crease {edge}", .faces[0], .faces[1])]
    StandingPaperPierces { edge: EdgeId, faces: [FaceId; 2] },
    /// A fold that stands set to its own angle, or swung by a whole turn: a
    /// turn of `units` (1e-7°), not strictly between 0° and 360°.
    #[error("a turn of {units} units is no fold")]
    InvalidTurn { units: i64 },
    /// A tuck whose moving paper does not land flat in its own plane: it
    /// carries paper off that plane along (plan, "Tucks and the order
    /// chooser").
    #[error("a tuck needs the moving paper to land flat in its own plane")]
    TuckNeedsFlatLanding,
    /// A tuck asked for with a turn other than a full one, 180°: invalid
    /// input, since a tuck lands flat (plan, "A partial angle with a tuck is
    /// invalid input"). `turn` is the turn asked for, in 1e-7° units.
    #[error("a tuck turns its paper by 180°, not by {turn} units")]
    TuckNeedsFullTurn { turn: u32 },
    /// The sheet point naming a crease (a fold that stands) is on none.
    #[error("no crease passes through the sheet point {point:?}")]
    CreaseNotFound { point: Point },
    /// A fold that stands: crease `edge` is not a hinge of the flap clicked
    /// at the sheet point `point`. Neither of its faces is in that flap, or
    /// both move with it, so turning the flap about the crease's line would
    /// leave the crease's angle as it is.
    #[error("crease {edge} is not a hinge of the flap at {point:?}")]
    CreaseNotHinge { edge: EdgeId, point: Point },
    /// A 3D turn (`rotate-3d`, `SpatialState::turned_3d`) of a state with no
    /// open crease: flat paper is seen face-on and keeps no tilt
    /// (`implementation-plans/fold-3d-hold-still.md` §4), so its turn is a
    /// Turn over or a Rotate. No tool offers one there.
    #[error("a flat state is turned over or rotated, not turned in 3D")]
    FlatParent,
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
            SpatialRefusal::CompoundWorkingPlane => "compound_working_plane",
            SpatialRefusal::CompoundClearance { .. } => "compound_clearance",
            SpatialRefusal::SquashWorkingPlane => "squash_working_plane",
            SpatialRefusal::SquashClearance { .. } => "squash_clearance",
            SpatialRefusal::UpNotInFace { .. } => "up_not_in_face",
            SpatialRefusal::PaperHeld { .. } => "fold_paper_held",
            SpatialRefusal::FoldsPastFlat { .. } => "folds_past_flat",
            SpatialRefusal::SweepsThroughPaper { .. } => "fold_sweeps_through_paper",
            SpatialRefusal::EdgeOnContact { .. } => "edge_on_contact",
            SpatialRefusal::StandingPaperPierces { .. } => "standing_paper_pierces",
            SpatialRefusal::InvalidTurn { .. } => "invalid_turn",
            SpatialRefusal::TuckNeedsFlatLanding => "tuck_needs_flat_landing",
            SpatialRefusal::TuckNeedsFullTurn { .. } => "tuck_needs_full_turn",
            SpatialRefusal::CreaseNotFound { .. } => "crease_not_found",
            SpatialRefusal::CreaseNotHinge { .. } => "crease_not_hinge",
            SpatialRefusal::FlatParent => "flat_parent",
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
            SpatialRefusal::FacesCross { faces, .. }
            | SpatialRefusal::CompoundClearance { faces }
            | SpatialRefusal::SquashClearance { faces }
            | SpatialRefusal::PaperHeld { faces, .. }
            | SpatialRefusal::SweepsThroughPaper { faces, .. }
            | SpatialRefusal::EdgeOnContact { faces }
            | SpatialRefusal::StandingPaperPierces { faces, .. } => faces.to_vec(),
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
            | SpatialRefusal::Seed { edge, .. }
            | SpatialRefusal::PaperHeld { edge, .. }
            | SpatialRefusal::FoldsPastFlat { edge, .. }
            | SpatialRefusal::StandingPaperPierces { edge, .. }
            | SpatialRefusal::CreaseNotHinge { edge, .. } => vec![*edge],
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

/// A refused 3D fold and what could be done instead: the flat code's fixes
/// for what it refused on the plane (pick a flap, include flaps, a landmark
/// line), the other direction, or the turn that stops at standing paper
/// ([`Fix::StopAt`]).
#[derive(Debug, Clone, PartialEq, Error)]
#[error("{refusal}")]
pub struct SpatialRefused {
    pub refusal: SpatialRefusal,
    pub fixes: Vec<Fix>,
}

impl SpatialRefused {
    /// The refusal's stable code ([`SpatialRefusal::code`]).
    pub fn code(&self) -> &'static str {
        self.refusal.code()
    }
}

impl From<SpatialRefusal> for SpatialRefused {
    fn from(refusal: SpatialRefusal) -> SpatialRefused {
        SpatialRefused {
            refusal,
            fixes: Vec::new(),
        }
    }
}

impl From<FoldRefusal> for SpatialRefused {
    fn from(refusal: FoldRefusal) -> SpatialRefused {
        SpatialRefusal::Flat(refusal).into()
    }
}

/// The flat code's refusal, with its fixes, as a 3D fold's.
impl From<Refused> for SpatialRefused {
    fn from(refused: Refused) -> SpatialRefused {
        SpatialRefused {
            refusal: SpatialRefusal::Flat(refused.refusal),
            fixes: refused.fixes,
        }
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

    /// The 3D fold's own refusals have the plan's codes and name what they
    /// fail on; the flat code's, with their fixes, keep theirs.
    #[test]
    fn the_folds_refusals_have_the_plans_codes() {
        let (e, f, g) = (EdgeId(9), FaceId(4), FaceId(2));
        let cases = [
            (
                SpatialRefusal::PaperHeld {
                    edge: e,
                    faces: [f, g],
                },
                "fold_paper_held",
            ),
            (
                SpatialRefusal::FoldsPastFlat {
                    edge: e,
                    from: 900_000_000,
                    to: 2_000_000_000,
                },
                "folds_past_flat",
            ),
            (
                SpatialRefusal::SweepsThroughPaper {
                    turn: 900_000_000,
                    faces: [f, g],
                },
                "fold_sweeps_through_paper",
            ),
            (
                SpatialRefusal::EdgeOnContact { faces: [f, g] },
                "edge_on_contact",
            ),
            (
                SpatialRefusal::StandingPaperPierces {
                    edge: e,
                    faces: [f, g],
                },
                "standing_paper_pierces",
            ),
            (SpatialRefusal::InvalidTurn { units: 0 }, "invalid_turn"),
            (
                SpatialRefusal::TuckNeedsFlatLanding,
                "tuck_needs_flat_landing",
            ),
            (
                SpatialRefusal::TuckNeedsFullTurn { turn: 900_000_000 },
                "tuck_needs_full_turn",
            ),
            (
                SpatialRefusal::CreaseNotFound { point: [0.5, 0.5] },
                "crease_not_found",
            ),
            (
                SpatialRefusal::CreaseNotHinge {
                    edge: e,
                    point: [0.5, 0.5],
                },
                "crease_not_hinge",
            ),
        ];
        for (refusal, code) in cases {
            assert_eq!(refusal.code(), code);
            let named_faces = !matches!(
                refusal,
                SpatialRefusal::FoldsPastFlat { .. }
                    | SpatialRefusal::InvalidTurn { .. }
                    | SpatialRefusal::TuckNeedsFlatLanding
                    | SpatialRefusal::TuckNeedsFullTurn { .. }
                    | SpatialRefusal::CreaseNotFound { .. }
                    | SpatialRefusal::CreaseNotHinge { .. }
            );
            let faces = if named_faces { vec![g, f] } else { Vec::new() };
            assert_eq!(refusal.faces(), faces, "{code}");
            let named_edge = matches!(
                refusal,
                SpatialRefusal::PaperHeld { .. }
                    | SpatialRefusal::FoldsPastFlat { .. }
                    | SpatialRefusal::StandingPaperPierces { .. }
                    | SpatialRefusal::CreaseNotHinge { .. }
            );
            let edges = if named_edge { vec![e] } else { Vec::new() };
            assert_eq!(refusal.edges(), edges, "{code}");
        }
        let flat = Refused {
            refusal: FoldRefusal::NothingStays,
            fixes: vec![Fix::OppositeDirection],
        };
        let refused = SpatialRefused::from(flat);
        assert_eq!(refused.code(), "nothing_stays");
        assert_eq!(refused.fixes, vec![Fix::OppositeDirection]);
        let not_in_plane = SpatialRefused::from(FoldRefusal::NotInPlane { point: [0.1, 0.2] });
        assert_eq!(not_in_plane.code(), "not_in_plane");
        assert!(not_in_plane.fixes.is_empty());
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
