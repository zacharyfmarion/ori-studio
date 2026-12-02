//! The 3D fold (`implementation-plans/fold-3d-folds.md`, "The 3D fold",
//! "Closure in 3D", "Landing and ordering"; D2, D3, D4, D5, D12): a Valley or
//! Mountain fold made in one plane of a state, flat or 3D, by a turn of the
//! moving paper about the fold line.
//!
//! # Inputs ([`SpatialFold`])
//!
//! - **Π**, the plane of a reference face, named by a sheet point inside it
//!   (`on`, D4). On a flat parent it is the table.
//! - **ℓ**, a line in Π's frame with the side of it that moves: an axiom's
//!   root stored in Π's frame, a line through anchors
//!   ([`FoldParent::plane_image`] reads a sheet point in Π), or the crease
//!   line of a fold that stands, set to a target angle
//!   ([`FoldParent::crease_fold`], which resolves it to a turn).
//! - **The direction**, as a letter read on the reference face's front
//!   (D4): a valley turns the moving paper toward the side that face's front
//!   looks to, so the op means the same on any parent and from any camera.
//! - **The seed**, the tuck's target and a depth pick, sheet points on Π's
//!   paper (`not_in_plane` otherwise).
//! - **θ**, the turn ([`Turn`], D3), and `up` for a result that lies flat
//!   with the paper that stayed off the table (D5).
//!
//! # Steps
//!
//! 1. Snap and classify ℓ in Π: only Π's vertices have images there, and
//!    no other is snapped through (`crate::fold::line`).
//! 2. Π's closure: the flat code's pieces, seed, rules (i) and (ii), flaps
//!    and tuck, on Π's layers (`crate::fold::closure` over
//!    [`crate::fold::layers::Layers`]).
//! 3. What else moves: drag-along across planes, held paper and the
//!    departure rule (`moving`), and the whole state's "nothing stays".
//! 4. The split along ℓ and the hinges' own limit, judged before the motion
//!    over the turn (`land`): a turn that would take a hinge past flat is
//!    refused where the motion meets paper at the limit, when it does (a
//!    flap standing on the hinge, a second layer that stays:
//!    `fold_sweeps_through_paper`, with the stop's detent as the fix), and
//!    otherwise as the hinge folding past flat (`folds_past_flat`).
//! 5. The motion check (D1′, D2; `sweep`): the split's moving paper turned
//!    about ℓ past the paper that stays, over the whole room its hinges allow
//!    that way. The fold stops at the first crossing: a turn past the stop's
//!    detent is refused, edge on (`edge_on_contact`) or not
//!    (`fold_sweeps_through_paper`), with the detent as the fix. It is the
//!    one source of every stop in the sweep, paper standing on ℓ or lying in
//!    a plane through it (Π's own paper that stays among it) included. Paper
//!    in a plane perpendicular to ℓ slides there, judged per sheet
//!    (`sheets`).
//! 6. The landing: integer hinges, prediction, sides carried and new pairs
//!    placed by arrival, standing paper, and the gate or the return to flat
//!    (`land`).
//!
//! The motion sweeps a fold the way its hinges end (plan, "A full fold's
//! letter comes from the order"). That is the way its turn goes, except for
//! a tuck, whose full folds take their letters from where it puts its paper:
//! a valley tucked under its own stationary piece lands the mountain fold's
//! state, its hinge turned back. So a tuck lands first, and the motion then
//! judges it each way its hinges ended (back by its turn, with no shorter
//! turn as a fix, since that would be a partial fold turning the other way).
//! Every other fold is judged by step 5 before it lands, so that where its
//! paper meets paper is what refuses it, and again back should the landing
//! say its hinges ended turned back.
//!
//! [`FoldParent::reach`] answers step 5 for both directions of a located
//! line at once: how far each can turn, and what stops it.
//!
//! A tuck picked by hand or offered by the order chooser (`placements`)
//! is flat paper's compound tuck on the plane view (`tuck`): its closure,
//! placements and completion are flat paper's, through the `Layers` seam,
//! and it lands through steps 3 to 6 here, once per order its completion
//! gives. A fold asked with a tuck's placement (`Placement::Over` and
//! `Placement::Under`) is the plain fold's tuck, one order, as on flat
//! paper.
//!
//! # Routing
//!
//! A flat parent folded by a full turn, or with no angle, keeps today's path
//! byte for byte: the bridge folds [`SpatialFold::as_plain`]'s plain fold
//! with `State::fold`. [`FoldParent::fold`] is the 3D path for everything
//! else: a flat parent at a partial turn is read in 3D and folds there, and
//! a 3D parent folds in 3D. At a full turn from a flat parent the 3D path
//! lands the flat kernel's state bit for bit (`tests/spatial_fold.rs`, the
//! equivalence campaign), which is what lets one trust it everywhere else.

mod land;
mod moving;
mod parent;
mod placements;
mod precrease;
mod queries;
mod sheets;
mod standing;
mod sweep;
mod tuck;
mod turn;

pub use placements::{SpatialPlacement, SpatialPlacementSearch, fold_against, fold_against_stored};
pub use queries::{
    PlaneAction, PlaneAnalysis, PlaneAxiomCandidates, PlaneLandmarks, PlaneLineRefused,
};
pub use standing::CreaseMotion;
pub use sweep::{ON_A_UNIT, Stop, detent};
pub use tuck::{SpatialTuckChoice, SpatialTuckFolded, SpatialTuckOutcome, SpatialTuckRefused};

use oristudio_geometry::{Line, convex};
use serde::Serialize;

use crate::fold::closure::{self, Analysis, Closure};
use crate::fold::layers::Layers;
use crate::fold::line::{self, Axis};
use crate::fold::{
    ClosurePolicy, FoldAnalysis, FoldReport, Placement, PlainFold, ResolvedSeed, Seed,
};
use crate::pattern::{EdgeId, FaceId, Letter, VertexId, opposite};
use crate::refusal::{Fix, FoldRefusal, Refused, Side};
use crate::state::State;
use crate::view::Direction;

use super::angle::{FoldAngle, Turn, signed_units};
use super::edit::ring_direction;
use super::flat::{Normalised, UpSide};
use super::layers::PlaneLayers;
use super::pose::{Vec3, dot, lift};
use super::refusal::{SpatialRefusal, SpatialRefused};
use super::{SpatialParts, SpatialState};

use land::{Landed, Plan, Split, Swept};
use parent::Parent;
use sweep::Way;
use turn::TurnLine;

type Point = [f64; 2];

/// A Valley or Mountain fold in the plane of a reference face, by a turn
/// (see the module docs).
#[derive(Debug, Clone, PartialEq)]
pub struct SpatialFold {
    /// A sheet point inside the reference face: Π is the plane it lies in.
    pub on: Point,
    /// The fold line, in Π's frame.
    pub line: Line,
    /// Which side of `line` moves.
    pub side: Side,
    /// Read on the reference face's front (D4): a valley turns the moving
    /// paper toward the side the reference face's front looks to.
    pub letter: Letter,
    /// What moves with the moving side, in Π.
    pub seed: Seed,
    /// Where the moving block lands: a tuck needs it to land flat in Π.
    pub placement: Placement,
    /// What to do when Π's closure moves flaps the seed did not name.
    pub closure: ClosurePolicy,
    /// How far the moving paper turns (D3).
    pub turn: Turn,
    /// For a result that lies flat with the paper that stayed off the table:
    /// the side of the reference face that faces the viewer once the frame
    /// is re-based (D5).
    pub up: Option<UpSide>,
}

impl SpatialFold {
    /// A fold of every layer on `side` of `line`, in Π's frame, by `turn`.
    pub fn new(on: Point, line: Line, side: Side, letter: Letter, turn: Turn) -> SpatialFold {
        SpatialFold {
            on,
            line,
            side,
            letter,
            seed: Seed::All,
            placement: Placement::OnTop,
            closure: ClosurePolicy::Include,
            turn,
            up: None,
        }
    }

    /// The same fold, moving what `seed` names.
    pub fn with_seed(mut self, seed: Seed) -> SpatialFold {
        self.seed = seed;
        self
    }

    /// The same fold, landing where `placement` says.
    pub fn with_placement(mut self, placement: Placement) -> SpatialFold {
        self.placement = placement;
        self
    }

    /// The same fold, under the closure policy `closure`.
    pub fn with_closure(mut self, closure: ClosurePolicy) -> SpatialFold {
        self.closure = closure;
        self
    }

    /// The same fold, with `up` for a result that lies flat off the table.
    pub fn with_up(mut self, up: UpSide) -> SpatialFold {
        self.up = Some(up);
        self
    }

    /// A plain fold of a flat state as the 3D fold it is, by `turn` (D4):
    /// Π the table, named by a point inside the root face; the line, side,
    /// seed, placement and closure as they are; the direction the viewer
    /// gives read as a letter on the root face's front. None when the root
    /// face has no inside point.
    pub fn from_plain(state: &State, op: &PlainFold, turn: Turn) -> Option<SpatialFold> {
        let root = state.root();
        let ring: Vec<Point> = state
            .face(root)?
            .ring
            .iter()
            .map(|v| state.vertices()[v.index()])
            .collect();
        let on = convex::centroid(&ring)?;
        let toward_up = state.view().model_direction(op.direction) == Direction::Valley;
        let letter = if toward_up == state.front_up(root)? {
            Letter::Valley
        } else {
            Letter::Mountain
        };
        Some(SpatialFold {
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

    /// Today's plain fold, when this fold on the flat `state` keeps today's
    /// path byte for byte (see "Routing" in the module docs): a full turn.
    /// None at any other turn, or when `on` is in no face of `state`.
    pub fn as_plain(&self, state: &State) -> Option<PlainFold> {
        if !self.turn.is_full() {
            return None;
        }
        let reference = state.face_at(self.on)?;
        let toward_up = (self.letter == Letter::Valley) == state.front_up(reference)?;
        let model = if toward_up {
            Direction::Valley
        } else {
            Direction::Mountain
        };
        Some(PlainFold {
            line: self.line,
            side: self.side,
            direction: state.view().model_direction(model),
            seed: self.seed.clone(),
            placement: self.placement.clone(),
            closure: self.closure,
        })
    }
}

/// A landed 3D fold.
#[derive(Debug, Clone)]
pub struct SpatialFolded {
    /// A 3D state while a crease is open, otherwise a flat one, with the
    /// re-base that brought its paper to the table when it lay off it.
    pub state: Normalised,
    /// What the fold did.
    pub report: SpatialFoldReport,
}

/// What a 3D fold did.
#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct SpatialFoldReport {
    /// What the flat kernel reports of a fold, read in Π: the line folded
    /// along after snapping, in Π's frame, and its moving side; the direction
    /// toward Π's up (valley) or away from it; Π's flaps on the moving side,
    /// those the seed picked and those its closure added; every parent face
    /// that moves, carried ones included; the landed faces that moved; the
    /// creases made; the creases on ℓ unfolded and refolded; how many faces
    /// were split. On a flat parent at a full turn it is the flat kernel's
    /// report.
    pub fold: FoldReport,
    /// Π, by its index among the parent's planes; 0 on a flat parent, whose
    /// one plane is the table.
    pub plane: usize,
    /// The parent's faces off Π that move: carried by the paper they are
    /// joined to, or taken by the departure rule.
    pub carried: Vec<FaceId>,
    /// Every hinge the turn moved, in crease order.
    pub hinges: Vec<Hinge>,
    /// A point of ℓ, in the parent's model frame.
    pub pivot: Vec3,
    /// The unit axis along ℓ that the moving paper turns about,
    /// right-handed, by the fold's turn, in the parent's model frame. The
    /// turn leaves ℓ in place, so a fold that carries the turn on, or takes
    /// it back, runs along the same line in the moved paper's plane.
    pub axis: Vec3,
}

/// A hinge a 3D fold turned: its crease in the landed state, and its signed
/// angle before and after, in 1e-7° units, valley positive (Edit's and
/// FOLD's sign). A crease the fold made starts at 0.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
pub struct Hinge {
    /// The crease, in the landed state.
    pub edge: EdgeId,
    /// Its signed angle before the fold.
    pub from: i64,
    /// Its signed angle after it.
    pub to: i64,
}

/// How far the fold of a located line can turn each way (plan, "Motion":
/// one run per located line, which gives the slider its whole valid range and
/// its "until it touches" detent), from [`FoldParent::reach`].
#[derive(Debug, Clone, PartialEq)]
pub struct Reach {
    /// The valley, read on the reference face's front (D4).
    pub valley: Result<WayReach, SpatialRefused>,
    /// The mountain.
    pub mountain: Result<WayReach, SpatialRefused>,
}

impl Reach {
    /// The answer for the fold of `letter`.
    pub fn way(&self, letter: Letter) -> &Result<WayReach, SpatialRefused> {
        match letter {
            Letter::Valley => &self.valley,
            Letter::Mountain => &self.mountain,
        }
    }
}

/// How far one direction of a located fold can turn.
#[derive(Debug, Clone, PartialEq)]
pub struct WayReach {
    /// The hinges' own limit, in 1e-7° units: the largest turn before a hinge
    /// on ℓ would fold past flat. A half turn for a new fold; a crease
    /// standing at ρ turns at most 180° − ρ one way and 180° + ρ the other.
    pub extent: u32,
    /// The motion check's first crossing within the extent, if there is one:
    /// where the paper would first pass through paper, its detent and the
    /// faces in the way.
    pub stop: Option<Stop>,
    /// With no [`WayReach::stop`], the paper met at the hinges' own limit:
    /// what a turn past the extent is refused at ([`Stop::refusal`], naming
    /// these faces) rather than as the hinge folding past flat
    /// (`folds_past_flat`), as a flap standing on the hinge, or a second
    /// layer that stays, is met there (plan, "Past a half turn"). It is no
    /// stop: the limit stays the extent, which lands. Its detent is the
    /// meeting's (the extent when the paper lies face on there, one unit
    /// short of it otherwise, by the plan's rule for a stop that is not face
    /// on), the fix the fold past the limit offers; where the paper meets
    /// is the extent, so a hairline marking the meeting sits there. None
    /// when the way stops before its limit, or meets no paper there but the
    /// hinge's own.
    pub at_limit: Option<Stop>,
}

impl WayReach {
    /// The largest turn this way makes, in units: the stop's detent, or the
    /// whole extent when nothing is in the way. The fold by any turn up to it
    /// is made when its landing accepts it, and by any turn past it refused.
    pub fn limit(&self) -> u32 {
        self.stop.as_ref().map_or(self.extent, |stop| stop.detent)
    }
}

/// The state a 3D fold starts from, of either type.
#[derive(Debug, Clone, Copy)]
pub enum FoldParent<'a> {
    /// A flat state, read in 3D: one plane, the table.
    Flat(&'a State),
    /// A 3D state.
    Spatial(&'a SpatialState),
}

/// A refused attempt at a fold: the refusal, and the detent of the motion's
/// stop when the motion stopped the fold the way its turn goes, which is
/// then the fix to try.
#[derive(Debug)]
struct Failed {
    refused: SpatialRefused,
    detent: Option<u32>,
}

impl Failed {
    fn stopped(stop: &Stop) -> Failed {
        Failed {
            refused: stop.refusal().into(),
            detent: Some(stop.detent),
        }
    }
}

impl From<SpatialRefused> for Failed {
    fn from(refused: SpatialRefused) -> Failed {
        Failed {
            refused,
            detent: None,
        }
    }
}

impl From<FoldRefusal> for Failed {
    fn from(refusal: FoldRefusal) -> Failed {
        SpatialRefused::from(refusal).into()
    }
}

impl FoldParent<'_> {
    /// The 3D fold (see the module docs). A refusal comes with the fixes
    /// that would work: the flat code's (a flap to pick, flaps to include, a
    /// landmark line), the turn that stops where the motion meets paper (the
    /// stop's detent), and the other direction when it lands.
    pub fn fold(self, op: &SpatialFold) -> Result<SpatialFolded, SpatialRefused> {
        self.fold_once(op)
            .map_err(|failed| self.with_fixes(op, failed))
    }

    /// How far the fold of `op`'s located line (its plane, line, moving side,
    /// seed and closure; neither its letter, its turn nor a tuck's placement)
    /// can turn, each way (plan, "Motion": one run per located line): the
    /// motion check once each way, over the whole extent the hinges allow,
    /// answering the whole extent or the first crossing with its detent and
    /// the faces in the way ([`WayReach`]). A way whose moving paper cannot
    /// fold at all is that refusal. The fold of either letter by any turn,
    /// landing on top, agrees with it: made exactly when the turn is at most
    /// [`WayReach::limit`] and the landing accepts it. A tuck is judged the
    /// way its hinges end, which can be the other letter's way (see the
    /// module docs).
    pub fn reach(self, op: &SpatialFold) -> Reach {
        let way = |letter: Letter| -> Result<WayReach, SpatialRefused> {
            let located = SpatialFold {
                letter,
                turn: Turn::FULL,
                placement: Placement::OnTop,
                ..op.clone()
            };
            match self {
                FoldParent::Flat(state) => reach_on(&Parent::flat(state), 0, state, &located),
                FoldParent::Spatial(state) => {
                    let (plane, layers) = plane_at(state, located.on)?;
                    reach_on(&Parent::spatial(state), plane, &layers, &located)
                }
            }
        };
        Reach {
            valley: way(Letter::Valley),
            mountain: way(Letter::Mountain),
        }
    }

    /// The image in Π, the plane of the face at `on`, of a sheet point on
    /// Π's paper (inside a face, on a crease or at a vertex): what a line
    /// through anchors passes through, and what names its moving side.
    pub fn plane_image(self, on: Point, p: Point) -> Result<Point, SpatialRefused> {
        let image = match self {
            FoldParent::Flat(state) => {
                state.face_named(on)?;
                state.resolve(p)
            }
            FoldParent::Spatial(state) => plane_at(state, on)?.1.resolve(p),
        };
        image.ok_or_else(|| FoldRefusal::NotInPlane { point: p }.into())
    }

    /// Changing a fold that stands (plan, "Changing a fold that stands"):
    /// the fold along the crease whose sheet segment holds `at`, moving the
    /// flap the face at `on` belongs to (the flap clicked, with what its
    /// closure takes along), until the crease's signed angle is `target`
    /// (1e-7° units, valley positive, as Edit and FOLD measure it; 0
    /// unfolds it). The turn it takes is the difference, so a fold stored
    /// this way is resolved to a turn on replay.
    ///
    /// The crease must be a hinge of that flap: one of its faces in the
    /// flap, and the other staying when the flap turns. Otherwise turning
    /// the flap would leave the crease as it is, and the fold is refused
    /// ([`SpatialRefusal::CreaseNotHinge`]). The fold this returns, when it
    /// lands, leaves the crease at `target` (at a full fold, if Edit's flat
    /// snap takes `target` there); when it cannot be made,
    /// [`FoldParent::fold`] refuses it with the fold's own fixes, whose
    /// other direction turns the flap the other way, to another angle.
    ///
    /// This is [`FoldParent::crease_fold_moving`] with
    /// [`CreaseMotion::flap_at`]`(on)`, except that the crease must lie in
    /// that flap.
    pub fn crease_fold(
        self,
        on: Point,
        at: Point,
        target: i64,
    ) -> Result<SpatialFold, SpatialRefused> {
        self.crease_fold_by(on, at, target, &CreaseMotion::flap_at(on), Mover::InFlap)
    }

    /// A fold along the crease whose sheet segment holds `at`, in Π, the
    /// plane of the face at `on`, moving the side and the layers `motion`
    /// names, as a fold along a line does (plan, "Swap and Layers along a
    /// crease"), until the crease's signed angle is `target` (as
    /// [`FoldParent::crease_fold`]). Its letter is the direction that brings
    /// the crease there.
    ///
    /// The crease's face that turns (the mover) is the one in the flap at
    /// the side point (`CreaseMotion::moving`, else its seed's point); where
    /// that flap holds neither face, the one the fold turns. A crease folded
    /// flat has both its faces on the side that turns, and the fold must
    /// turn exactly one of them. A crease neither of whose faces turns is no
    /// hinge of the fold, unless it is open flat (a precrease): the layers
    /// picked then turn along its line by the turn that would bring it to
    /// `target`, as a fold along a line turns every layer it takes, the
    /// crease's own layer included or not. Refused as
    /// [`SpatialRefusal::CreaseNotHinge`] otherwise, and when the fold would
    /// carry both of the crease's faces.
    ///
    /// With [`CreaseMotion::flap_at`]`(on)` it is the fold
    /// [`FoldParent::crease_fold`] makes wherever that one makes a fold: a
    /// fold that stands stored before the side and layers could be chosen
    /// replays the same.
    pub fn crease_fold_moving(
        self,
        on: Point,
        at: Point,
        target: i64,
        motion: &CreaseMotion,
    ) -> Result<SpatialFold, SpatialRefused> {
        self.crease_fold_by(on, at, target, motion, Mover::Chosen)
    }

    fn crease_fold_by(
        self,
        on: Point,
        at: Point,
        target: i64,
        motion: &CreaseMotion,
        mover: Mover,
    ) -> Result<SpatialFold, SpatialRefused> {
        let set = CreaseSet {
            on,
            at,
            target,
            motion,
            mover,
        };
        match self {
            FoldParent::Flat(state) => crease_fold_on(&Parent::flat(state), 0, state, &set),
            FoldParent::Spatial(state) => {
                let (plane, layers) = plane_at(state, on)?;
                crease_fold_on(&Parent::spatial(state), plane, &layers, &set)
            }
        }
    }

    /// One attempt at the fold, with no fixes.
    fn fold_once(self, op: &SpatialFold) -> Result<SpatialFolded, Failed> {
        let landed = match self {
            FoldParent::Flat(state) => fold_on(&Parent::flat(state), 0, state, op),
            FoldParent::Spatial(state) => {
                let (plane, layers) = plane_at(state, op.on)?;
                fold_on(&Parent::spatial(state), plane, &layers, op)
            }
        };
        landed.map(|landed| landed.folded)
    }

    /// The fixes for a refused fold: the turn that stops where the motion
    /// meets paper (the stop's detent), when it lands, and the other
    /// direction, when it lands and the refusal depends on the direction.
    fn with_fixes(self, op: &SpatialFold, failed: Failed) -> SpatialRefused {
        let Failed {
            mut refused,
            detent,
        } = failed;
        if let Some(stop) = detent.and_then(Turn::from_units) {
            let stopped = SpatialFold {
                turn: stop,
                ..op.clone()
            };
            if self.fold_once(&stopped).is_ok() {
                refused.fixes.push(Fix::StopAt { turn: stop.units() });
            }
        }
        let depends_on_direction = !matches!(
            refused.refusal,
            SpatialRefusal::Flat(
                FoldRefusal::NearMiss { .. }
                    | FoldRefusal::NoMovingSide
                    | FoldRefusal::WitnessNotInFace { .. }
                    | FoldRefusal::SeedNotOnMovingSide { .. }
                    | FoldRefusal::NotInPlane { .. }
            ) | SpatialRefusal::InvalidTurn { .. }
                | SpatialRefusal::TuckNeedsFlatLanding
                | SpatialRefusal::TuckNeedsFullTurn { .. }
                | SpatialRefusal::CreaseNotFound { .. }
                | SpatialRefusal::CreaseNotHinge { .. }
        );
        if depends_on_direction {
            let other = SpatialFold {
                letter: opposite(op.letter),
                ..op.clone()
            };
            if self.fold_once(&other).is_ok() {
                refused.fixes.push(Fix::OppositeDirection);
            }
        }
        refused
    }
}

/// Π on a 3D parent, for a fold whose reference face is at `on`: its index
/// among the planes and its layers.
fn plane_at(state: &SpatialState, on: Point) -> Result<(usize, PlaneLayers<'_>), SpatialRefused> {
    let reference = state
        .face_at(on)
        .and_then(|id| state.face_position(id))
        .ok_or(FoldRefusal::WitnessNotInFace { point: on })?;
    let plane = state
        .plane_of()
        .get(reference)
        .copied()
        .ok_or_else(|| internal(format!("face {reference} has no plane")))?;
    let view = state
        .planes()
        .get(plane)
        .ok_or_else(|| internal(format!("plane {plane} has no view")))?;
    let layers = PlaneLayers::new(state.parts(), &state.derived.topology, view);
    Ok((plane, layers))
}

/// Which of a crease's faces a fold along it turns (`FoldParent::crease_fold_by`).
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum Mover {
    /// The one in the flap at the side point, and no other: a fold that
    /// stands as it was before the side and the layers could be chosen.
    InFlap,
    /// That one, else the one the fold turns: the side and the layers are
    /// the step's (`FoldParent::crease_fold_moving`).
    Chosen,
}

/// A fold along a crease, as `FoldParent::crease_fold_by` takes it.
struct CreaseSet<'m> {
    on: Point,
    at: Point,
    target: i64,
    motion: &'m CreaseMotion,
    mover: Mover,
}

/// [`FoldParent::crease_fold_moving`] in plane `plane` of `parent`, the
/// plane of the face at `on`, whose layers are `layers`.
fn crease_fold_on<L: Layers>(
    parent: &Parent<'_>,
    plane: usize,
    layers: &L,
    set: &CreaseSet<'_>,
) -> Result<SpatialFold, SpatialRefused> {
    let CreaseSet {
        on,
        at,
        target,
        motion,
        mover: rule,
    } = *set;
    let parts: &SpatialParts = &parent.parts;
    let located = standing::locate(parent, layers, on, at, motion.side_point(on))?;
    let standing::Located {
        crease,
        faces,
        line,
        side,
        reference,
        ..
    } = located;
    let full = i64::from(FoldAngle::FULL_UNITS);
    let from =
        signed_units(crease, &parts.open).ok_or(SpatialRefusal::CreaseNotFound { point: at })?;
    let delta = target - from;
    if target.abs() > full {
        return Err(SpatialRefusal::FoldsPastFlat {
            edge: crease.id,
            from,
            to: target,
        }
        .into());
    }
    let turn = u32::try_from(delta.unsigned_abs())
        .ok()
        .and_then(Turn::from_units)
        .ok_or(SpatialRefusal::InvalidTurn { units: delta })?;

    // The flap at the side point (`standing::turning`). The crease's face in
    // it is the one that turns.
    let turning = standing::turning(parent, layers, &located)?;
    let not_hinge = || SpatialRefusal::CreaseNotHinge {
        edge: crease.id,
        point: on,
    };
    let in_flap: Vec<usize> = faces
        .iter()
        .copied()
        .filter(|&f| turning.flap_of(f) == Some(turning.flap))
        .collect();
    if rule == Mover::InFlap && in_flap.len() != 1 {
        return Err(not_hinge().into());
    }

    // The turn toward Π's up moves the crease's angle by s·θ, s the sign of
    // the up-turn's axis along the crease as the mover's ring runs along it
    // (`land`'s hinge rule): the letter that brings the crease to `target`
    // when `mover` turns.
    let frame = parent
        .frame(plane)
        .ok_or_else(|| internal(format!("plane {plane} has no frame")))?;
    let up_turn = TurnLine::new(&frame, &turning.classified.axis, true, turn)?;
    let front_up = parent
        .front_up(reference)
        .ok_or_else(|| internal("the reference face is not in Π".to_string()))?;
    let letter_of = |mover: usize| -> Result<Letter, SpatialRefused> {
        let d = ring_direction(&parts.faces, &parts.vertices, crease, mover)
            .ok_or_else(|| internal(format!("crease {} is on no ring", crease.id)))?;
        let along = dot(up_turn.axis, parent.poses[mover].rotate(lift(d)));
        let toward_up = (along > 0.0) == (delta > 0);
        Ok(if toward_up == front_up {
            Letter::Valley
        } else {
            Letter::Mountain
        })
    };
    let op_of = |letter: Letter| {
        SpatialFold::new(on, line, side, letter, turn).with_seed(motion.seed.clone())
    };
    // What the fold moves, `mover` the crease's face that turns; none where
    // the fold is refused, which is the fold's to refuse, with its fixes.
    let moved = |mover: usize| -> Result<(SpatialFold, Option<Vec<bool>>), SpatialRefused> {
        let op = op_of(letter_of(mover)?);
        let moving = moves(parent, plane, layers, &op)
            .ok()
            .map(|moves| moves.moving);
        Ok((op, moving))
    };

    // A precrease, open flat: the layers picked fold along its line whether
    // or not its own layer is among them.
    let precrease = from == 0;
    let (mover, op, moving) = match (&in_flap[..], rule) {
        (&[mover], _) => {
            let (op, moving) = moved(mover)?;
            (mover, op, moving)
        }
        (_, Mover::InFlap) => return Err(not_hinge().into()),
        (_, Mover::Chosen) => {
            // The crease's faces on the side that turns: one for a crease
            // open or standing, both for one folded flat, which the fold
            // must part.
            let beside: Vec<usize> = faces
                .iter()
                .copied()
                .filter(|&f| turning.flap_of(f).is_some())
                .collect();
            match beside[..] {
                [mover] => {
                    let (op, moving) = moved(mover)?;
                    (mover, op, moving)
                }
                [a, b] => {
                    let parts_them = |mover: usize, other: usize| {
                        moved(mover).ok().filter(|(_, moving)| {
                            moving
                                .as_ref()
                                .is_some_and(|moving| moving[mover] && !moving[other])
                        })
                    };
                    match (parts_them(a, b), parts_them(b, a)) {
                        (Some((op, moving)), None) => (a, op, moving),
                        (None, Some((op, moving))) => (b, op, moving),
                        _ => return Err(not_hinge().into()),
                    }
                }
                _ => return Err(not_hinge().into()),
            }
        }
    };

    // What else the fold moves must leave the crease's other face where it
    // is: rule (ii), drag-along or the departure rule taking it along would
    // carry the crease rather than turn it. And the fold must turn the
    // crease it sets, unless that crease is a precrease and the layers
    // turning are the step's to choose.
    match moving {
        Some(moving) if faces.iter().any(|&f| f != mover && moving[f]) => Err(not_hinge().into()),
        Some(moving) if rule == Mover::Chosen && !precrease && !moving[mover] => {
            Err(not_hinge().into())
        }
        _ => Ok(op),
    }
}

/// The crease, by position, whose sheet segment passes through `p` away
/// from its ends; a border is none.
fn crease_through(parts: &SpatialParts, p: Point) -> Option<usize> {
    parts.creases.iter().position(|c| {
        if c.kind.letter().is_none() {
            return false;
        }
        let [a, b] = c.vertices.map(|v| parts.vertices[v.index()]);
        let len = (b[0] - a[0]).hypot(b[1] - a[1]);
        let along = ((p[0] - a[0]) * (b[0] - a[0]) + (p[1] - a[1]) * (b[1] - a[1])) / len;
        let off = ((p[0] - a[0]) * (b[1] - a[1]) - (p[1] - a[1]) * (b[0] - a[0])) / len;
        off.abs() <= crate::numerics::TOL
            && along > crate::numerics::TOL
            && along < len - crate::numerics::TOL
    })
}

/// The 3D fold of `op` on `parent`, made in plane `plane`, whose layers are
/// `layers` (steps 1 to 6 of the module docs), and which way about ℓ its
/// hinges ended turned.
fn fold_on<L: Layers>(
    parent: &Parent<'_>,
    plane: usize,
    layers: &L,
    op: &SpatialFold,
) -> Result<Landed, Failed> {
    let Moves {
        analysis,
        moving,
        on_axis,
        turn,
    } = moves(parent, plane, layers, op)?;
    let plan = Plan {
        parent,
        plane,
        tuck_plane: plane,
        analysis: &analysis,
        moving: &moving,
        on_axis: &on_axis,
        turn: &turn,
        op,
    };
    let split = Split::new(&plan)?;

    // 4. The hinges' own limit, before the motion. A turn past it is refused
    // where the motion meets paper at the limit, when it does (a flap
    // standing on the hinge, a second layer that stays), and otherwise as
    // the hinge that would fold past flat.
    let room = split.room(Way::Forward);
    let (child, turned) = match split.turn(op.turn) {
        Ok(turned) => turned,
        Err(refused) => {
            if let (SpatialRefusal::FoldsPastFlat { .. }, Ok(extent)) = (&refused.refusal, &room)
                && let Some(stop) = split.stop_at_limit(&plan, *extent)?
            {
                return Err(Failed::stopped(&stop));
            }
            return Err(refused.into());
        }
    };

    // 5. The motion, the way the hinges end: the way the turn goes, unless
    // a tuck's placement turns a full fold's letters back (plan, "A full
    // fold's letter comes from the order"), which only the landing says. So
    // a fold that is no tuck is stopped before it lands, where its paper
    // meets paper, and a tuck once its landing says which way it went.
    let extent = room?;
    let forward_first = plan.analysis.tuck.is_none();
    if forward_first {
        stopped_forward(&split, &plan, extent, op.turn)?;
    }

    // 6. The landing, then the motion each way its hinges ended that the
    // motion has not judged.
    let landed = split.land(&plan, child, turned)?;
    if landed.swept != Swept::Back && !forward_first {
        stopped_forward(&split, &plan, extent, op.turn)?;
    }
    if landed.swept != Swept::Forward {
        stopped_back(&split, &plan, landed.back)?;
    }
    Ok(landed)
}

/// The motion check the way the turn goes, over the whole room the hinges
/// allow that way (`extent`): a turn past the first crossing's detent is
/// refused there, with the detent as the fix to try.
fn stopped_forward(
    split: &Split,
    plan: &Plan<'_, '_>,
    extent: u32,
    turn: Turn,
) -> Result<(), Failed> {
    match split.sweep(plan, Way::Forward, extent)? {
        Some(stop) if turn.units() > stop.detent => Err(Failed::stopped(&stop)),
        _ => Ok(()),
    }
}

/// The motion check back about ℓ, by the turn its hinges made (`back`, in
/// units; [`land::Landed::back`]), for a full fold whose letters the order
/// turned back: the fold's turn at a full turn, and the way round, 180° +
/// |ρ|, for a crease standing at ρ set to flat in another plane and tucked
/// the other way. A shorter turn of the same op is a partial fold, which
/// turns the other way, so the stop is no fix.
fn stopped_back(split: &Split, plan: &Plan<'_, '_>, back: u32) -> Result<(), Failed> {
    match split.sweep(plan, Way::Back, back)? {
        Some(stop) if back > stop.detent => Err(SpatialRefused::from(stop.refusal()).into()),
        _ => Ok(()),
    }
}

/// [`FoldParent::reach`] one way: the fold `op` (its turn and placement set
/// aside) on `parent` in plane `plane`, whose layers are `layers`.
fn reach_on<L: Layers>(
    parent: &Parent<'_>,
    plane: usize,
    layers: &L,
    op: &SpatialFold,
) -> Result<WayReach, SpatialRefused> {
    let Moves {
        analysis,
        moving,
        on_axis,
        turn,
    } = moves(parent, plane, layers, op)?;
    let plan = Plan {
        parent,
        plane,
        tuck_plane: plane,
        analysis: &analysis,
        moving: &moving,
        on_axis: &on_axis,
        turn: &turn,
        op,
    };
    let split = Split::new(&plan)?;
    let extent = split.room(Way::Forward)?;
    let stop = split.sweep(&plan, Way::Forward, extent)?;
    // Clear to the limit: the paper met there, which a turn past it is
    // refused at (step 4 of the module docs, as `fold_on` asks it), read
    // from the paper that touches there. A check that fails there is the
    // way's answer, as it is the fold's past the limit.
    let at_limit = match stop {
        Some(_) => None,
        None => split.met_at_limit(&plan, extent)?,
    };
    Ok(WayReach {
        extent,
        stop,
        at_limit,
    })
}

/// The parent's plane, not Π, that the fold `op` (landing on top) lands
/// every mover flat in, short of a full turn: a fold that stands set to
/// flat, its movers all in Π and every hinge ending folded flat beside paper
/// of that plane (`land::Split::landing_plane`). None at a full turn, whose
/// movers land in Π, for a fold carrying paper off Π, for one left open, and
/// for one refused before it lands; the order chooser offers such folds one
/// order.
fn landing_plane<L: Layers>(
    parent: &Parent<'_>,
    plane: usize,
    layers: &L,
    op: &SpatialFold,
) -> Option<usize> {
    if op.turn.is_full() {
        return None;
    }
    let op = SpatialFold {
        placement: Placement::OnTop,
        ..op.clone()
    };
    let Moves {
        analysis,
        moving,
        on_axis,
        turn,
    } = moves(parent, plane, layers, &op).ok()?;
    if (0..moving.len()).any(|f| moving[f] && !analysis.moving[f]) {
        return None;
    }
    let plan = Plan {
        parent,
        plane,
        tuck_plane: plane,
        analysis: &analysis,
        moving: &moving,
        on_axis: &on_axis,
        turn: &turn,
        op: &op,
    };
    let split = Split::new(&plan).ok()?;
    split
        .landing_plane(parent, op.turn)
        .filter(|&landing| landing != plane)
}

/// Whether the movers of Π's closure `analysis`, arriving in the parent's
/// plane `landing` by `turn`, go under a target there (a fold that stands
/// set to flat, tucked there: `placements`): they arrive from that plane's
/// up side, against their velocity at the end of the turn, at the mover
/// vertex farthest from ℓ, as the side they arrive from is read for every
/// new pair (`land`).
fn arrives_under(
    parent: &Parent<'_>,
    landing: usize,
    analysis: &Analysis,
    turn: &TurnLine,
) -> Result<bool, SpatialRefused> {
    let view = parent
        .planes
        .get(landing)
        .ok_or_else(|| internal(format!("plane {landing} has no view")))?;
    let rotation = turn.rotation();
    let farthest = (0..analysis.moving.len())
        .filter(|&f| analysis.moving[f])
        .flat_map(|f| {
            let pose = rotation.compose(&parent.poses[f]);
            parent.parts.faces[f]
                .ring
                .iter()
                .map(move |v| pose.apply2(parent.parts.vertices[v.index()]))
        })
        .max_by(|a, b| turn.distance(*a).total_cmp(&turn.distance(*b)))
        .ok_or_else(|| internal("a tuck with nothing moving".to_string()))?;
    Ok(dot(turn.velocity(farthest), view.frame().up) < 0.0)
}

/// What a fold moves (steps 1 to 3 of the module docs): Π's closure, every
/// face of the parent that moves, the vertices on ℓ and the turn.
struct Moves {
    analysis: Analysis,
    /// Per face position of the parent.
    moving: Vec<bool>,
    /// Per vertex.
    on_axis: Vec<bool>,
    turn: TurnLine,
}

impl Moves {
    /// What the fold moves as the flat kernel reports an analysis, read in
    /// Π (`SpatialFoldReport::fold`): the line after snapping, in Π's frame,
    /// and its moving side; the direction toward Π's up (valley) or away
    /// from it; Π's flaps on the moving side, those the seed picked and
    /// those its closure added; and every face of the parent that moves,
    /// carried ones included, in id order. `faces` are the parent's.
    fn public(&self, faces: &[crate::pattern::Face]) -> FoldAnalysis {
        let (line, side) = self.analysis.axis().line_and_side();
        FoldAnalysis {
            line,
            side,
            snap: self.analysis.classified.snap,
            direction: self.analysis.direction,
            flaps: self.analysis.flaps.clone(),
            picked: self.analysis.picked.clone(),
            added: self.analysis.added.clone(),
            moving: self.ids(faces, |f| self.moving[f]),
        }
    }

    /// The parent's faces off Π that move: carried by the paper they are
    /// joined to, or taken by the departure rule, in id order.
    fn carried(&self, faces: &[crate::pattern::Face]) -> Vec<FaceId> {
        self.ids(faces, |f| self.moving[f] && !self.analysis.moving[f])
    }

    fn ids(&self, faces: &[crate::pattern::Face], keep: impl Fn(usize) -> bool) -> Vec<FaceId> {
        (0..faces.len())
            .filter(|&f| keep(f))
            .map(|f| faces[f].id)
            .collect()
    }
}

/// Steps 1 to 3 of the fold of `op` on `parent` in plane `plane`, whose
/// layers are `layers`.
fn moves<L: Layers>(
    parent: &Parent<'_>,
    plane: usize,
    layers: &L,
    op: &SpatialFold,
) -> Result<Moves, SpatialRefused> {
    moves_reading(parent, plane, layers, op, false)
}

/// [`moves`] with ℓ read as flat paper's tuck reads it: a near miss
/// anywhere on Π's paper refuses it, not only on the paper it moves. A fold
/// that stands set to flat, tucked in the plane it lands its movers in
/// (`placements`).
fn moves_strictly<L: Layers>(
    parent: &Parent<'_>,
    plane: usize,
    layers: &L,
    op: &SpatialFold,
) -> Result<Moves, SpatialRefused> {
    moves_reading(parent, plane, layers, op, true)
}

/// [`moves`], ℓ read strictly when `strict` says so.
fn moves_reading<L: Layers>(
    parent: &Parent<'_>,
    plane: usize,
    layers: &L,
    op: &SpatialFold,
    strict: bool,
) -> Result<Moves, SpatialRefused> {
    let tuck = !matches!(op.placement, Placement::OnTop);
    if tuck && !op.turn.is_full() {
        return Err(SpatialRefusal::TuckNeedsFullTurn {
            turn: op.turn.units(),
        }
        .into());
    }
    let reference = layers.face_named(op.on)?;
    let front_up = parent
        .front_up(reference)
        .ok_or_else(|| internal("the reference face is not in its plane".to_string()))?;
    // Valley on the reference face's front is toward Π's up iff that front
    // looks up.
    let toward_up = (op.letter == Letter::Valley) == front_up;
    let direction = if toward_up {
        Direction::Valley
    } else {
        Direction::Mountain
    };

    // 1. Snap and classify in Π.
    let images: Vec<Option<Point>> = (0..parent.parts.vertices.len())
        .map(|v| layers.vertex_image(VertexId(v as u32)))
        .collect();
    let axis = Axis::new(&op.line, op.side);
    let classified = if strict {
        line::classify_in_plane_strictly(&images, axis)?
    } else {
        line::classify_in_plane(&images, axis)?
    };

    // 2. Π's closure, as the flat fold closes it.
    let side = closure::moving_side(layers, &classified)?;
    let seed = ResolvedSeed::from(&op.seed);
    let seed_faces =
        closure::resolve_seed(layers, &side.pieces, direction, &seed, &classified.axis)?;
    let mut closure = Closure::new(layers, classified, direction, side, &op.placement)?;
    closure.grow(&seed_faces)?;
    if let Some(refused) = closure.refusal() {
        return Err(refused.into());
    }

    // 3. What else moves.
    let frame = parent
        .frame(plane)
        .ok_or_else(|| internal(format!("plane {plane} has no frame")))?;
    let turn = TurnLine::new(&frame, &closure.classified().axis, toward_up, op.turn)?;
    let on_axis = moving::on_axis(parent, &closure.classified().classes, &turn);
    let moving = moving::moving_set(parent, plane, &mut closure, &on_axis, &turn)?;
    if let Some(refused) =
        closure::nothing_stays(&moving, closure.has_stationary(), closure.flaps())
    {
        return Err(refused.into());
    }
    let picked = closure.picked(&seed_faces);
    let added = closure.added(&picked);
    if op.closure == ClosurePolicy::Refuse && !added.is_empty() {
        return Err(Refused {
            refusal: FoldRefusal::ClosureAddsFlaps {
                added: added.clone(),
            },
            fixes: vec![Fix::IncludeFlaps { flaps: added }],
        }
        .into());
    }
    if tuck && (0..moving.len()).any(|f| moving[f] && !closure.moving()[f]) {
        return Err(SpatialRefusal::TuckNeedsFlatLanding.into());
    }
    let analysis = closure.into_analysis(picked, added);
    Ok(Moves {
        analysis,
        moving,
        on_axis,
        turn,
    })
}

fn internal(message: String) -> SpatialRefused {
    SpatialRefusal::Internal { message }.into()
}
