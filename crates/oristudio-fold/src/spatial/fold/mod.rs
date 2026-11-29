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
//! 4. The angular rule: paper standing on ℓ inside the sweep stops the fold
//!    at its angle (`angular`, D2).
//! 5. The landing: split, integer hinges, prediction, sides carried and new
//!    pairs placed by arrival, standing paper, and the gate or the return to
//!    flat (`land`).
//!
//! The motion check (D1′) is not here: a carried face in general position
//! is not yet tested against paper mid-turn.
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

mod angular;
mod land;
mod moving;
mod parent;
mod turn;

use oristudio_geometry::{Line, convex};
use serde::Serialize;

use crate::fold::closure::{self, Closure};
use crate::fold::layers::Layers;
use crate::fold::line::{self, Axis};
use crate::fold::{ClosurePolicy, FoldReport, Placement, PlainFold, ResolvedSeed, Seed};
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

use land::Plan;
use parent::Parent;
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

/// The state a 3D fold starts from, of either type.
#[derive(Debug, Clone, Copy)]
pub enum FoldParent<'a> {
    /// A flat state, read in 3D: one plane, the table.
    Flat(&'a State),
    /// A 3D state.
    Spatial(&'a SpatialState),
}

impl FoldParent<'_> {
    /// The 3D fold (see the module docs). A refusal comes with the fixes
    /// that would work: the flat code's (a flap to pick, flaps to include, a
    /// landmark line), the turn that stops at paper standing in the sweep,
    /// and the other direction when it lands.
    pub fn fold(self, op: &SpatialFold) -> Result<SpatialFolded, SpatialRefused> {
        self.fold_once(op)
            .map_err(|refused| self.with_fixes(op, refused))
    }

    /// The image in Π, the plane of the face at `on`, of a sheet point on
    /// Π's paper (inside a face, on a crease or at a vertex): what a line
    /// through anchors passes through, and what names its moving side.
    pub fn plane_image(self, on: Point, p: Point) -> Result<Point, SpatialRefused> {
        self.with_plane(on, |_, _, layers| {
            layers
                .resolve(p)
                .ok_or_else(|| FoldRefusal::NotInPlane { point: p }.into())
        })
    }

    /// Changing a fold that stands (plan, "Changing a fold that stands"):
    /// the fold along the crease whose sheet segment holds `at`, moving the
    /// flap the face at `on` belongs to (the flap clicked, with what its
    /// closure takes along), until the crease's signed angle is `target`
    /// (1e-7° units, valley positive, as Edit and FOLD measure it; 0
    /// unfolds it). The turn it takes is the difference, so a fold stored
    /// this way is resolved to a turn on replay.
    pub fn crease_fold(
        self,
        on: Point,
        at: Point,
        target: i64,
    ) -> Result<SpatialFold, SpatialRefused> {
        self.with_plane(on, |parent, reference, layers| {
            let parts: &SpatialParts = &parent.parts;
            let k =
                crease_through(parts, at).ok_or(SpatialRefusal::CreaseNotFound { point: at })?;
            let crease = &parts.creases[k];
            // The crease's line in Π, through its faces in Π.
            let m = parent.topology.crease_faces[k]
                .iter()
                .copied()
                .find(|&f| layers.contains(f))
                .ok_or(FoldRefusal::NotInPlane { point: at })?;
            let iso = layers.isometries()[m];
            let [a, b] = crease
                .vertices
                .map(|v| iso.apply(parts.vertices[v.index()]));
            let line = Line::from_points(a, b)
                .ok_or_else(|| internal(format!("crease {} has no length", crease.id)))?;
            let on_image = layers.isometries()[reference].apply(on);
            let side = Side::of_point(&line, on_image)
                .ok_or(FoldRefusal::SeedNotOnMovingSide { point: on })?;
            let full = i64::from(FoldAngle::FULL_UNITS);
            let from = signed_units(crease, &parts.open)
                .ok_or(SpatialRefusal::CreaseNotFound { point: at })?;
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
            // The turn toward Π's up moves the crease's angle by s·θ, s the
            // sign of the up-turn's axis along the crease as its face on the
            // moving side runs along it (`land`'s hinge rule).
            let frame = parent
                .frame(parent.plane_of[reference])
                .ok_or_else(|| internal("Π has no frame".to_string()))?;
            let axis = Axis::new(&line, side);
            let up_turn = TurnLine::new(&frame, &axis, true, turn)?;
            // The crease's face that moves: the reference face when it is
            // one of the two (the flap clicked), else the one of Π on the
            // moving side.
            let faces = &parent.topology.crease_faces[k];
            let mover = if faces.contains(&reference) {
                reference
            } else {
                faces
                    .iter()
                    .copied()
                    .find(|&f| {
                        layers.contains(f)
                            && convex::centroid(&layers.images()[f])
                                .is_some_and(|c| axis.distance(c) > 0.0)
                    })
                    .unwrap_or(m)
            };
            let d = ring_direction(&parts.faces, &parts.vertices, crease, mover)
                .ok_or_else(|| internal(format!("crease {} is on no ring", crease.id)))?;
            let along = dot(up_turn.axis, parent.poses[mover].rotate(lift(d)));
            let toward_up = (along > 0.0) == (delta > 0);
            let front_up = parent
                .front_up(reference)
                .ok_or_else(|| internal("the reference face is not in Π".to_string()))?;
            let letter = if toward_up == front_up {
                Letter::Valley
            } else {
                Letter::Mountain
            };
            Ok(SpatialFold::new(on, line, side, letter, turn)
                .with_seed(Seed::Flaps { at: vec![on] }))
        })
    }

    /// Run `then` on the parent, the reference face's position and Π's
    /// layers.
    fn with_plane<T>(
        self,
        on: Point,
        then: impl FnOnce(&Parent<'_>, usize, &dyn PlaneRead) -> Result<T, SpatialRefused>,
    ) -> Result<T, SpatialRefused> {
        match self {
            FoldParent::Flat(state) => {
                let parent = Parent::flat(state);
                let reference = state.face_named(on)?;
                then(&parent, reference, state)
            }
            FoldParent::Spatial(state) => {
                let parent = Parent::spatial(state);
                let reference = state
                    .face_at(on)
                    .and_then(|id| state.face_position(id))
                    .ok_or(FoldRefusal::WitnessNotInFace { point: on })?;
                let view = &state.planes()[state.plane_of()[reference]];
                let layers = PlaneLayers::new(state.parts(), &state.derived.topology, view);
                then(&parent, reference, &layers)
            }
        }
    }

    /// One attempt at the fold, with no fixes.
    fn fold_once(self, op: &SpatialFold) -> Result<SpatialFolded, SpatialRefused> {
        match self {
            FoldParent::Flat(state) => fold_on(&Parent::flat(state), 0, state, op),
            FoldParent::Spatial(state) => {
                let reference = state
                    .face_at(op.on)
                    .and_then(|id| state.face_position(id))
                    .ok_or(FoldRefusal::WitnessNotInFace { point: op.on })?;
                let plane = state.plane_of()[reference];
                let layers = PlaneLayers::new(
                    state.parts(),
                    &state.derived.topology,
                    &state.planes()[plane],
                );
                fold_on(&Parent::spatial(state), plane, &layers, op)
            }
        }
    }

    /// The fixes for a refused fold: the turn that stops where the sweep
    /// meets standing paper, when it lands, and the other direction, when it
    /// lands and the refusal depends on the direction.
    fn with_fixes(self, op: &SpatialFold, mut refused: SpatialRefused) -> SpatialRefused {
        if let SpatialRefusal::SweepsThroughPaper { turn, .. } = refused.refusal
            && let Some(stop) = Turn::from_units(turn)
        {
            let stopped = SpatialFold {
                turn: stop,
                ..op.clone()
            };
            if self.fold_once(&stopped).is_ok() {
                refused.fixes.push(Fix::StopAt { turn });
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
                | SpatialRefusal::CreaseNotFound { .. }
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

/// What the crease-line resolver reads of Π's layers.
trait PlaneRead {
    fn contains(&self, f: usize) -> bool;
    fn images(&self) -> &[Vec<Point>];
    fn isometries(&self) -> &[crate::isometry::Isometry];
    fn resolve(&self, p: Point) -> Option<Point>;
}

impl<L: Layers> PlaneRead for L {
    fn contains(&self, f: usize) -> bool {
        Layers::contains(self, f)
    }

    fn images(&self) -> &[Vec<Point>] {
        Layers::images(self)
    }

    fn isometries(&self) -> &[crate::isometry::Isometry] {
        Layers::isometries(self)
    }

    fn resolve(&self, p: Point) -> Option<Point> {
        Layers::resolve(self, p)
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
/// `layers` (steps 1 to 5 of the module docs).
fn fold_on<L: Layers>(
    parent: &Parent<'_>,
    plane: usize,
    layers: &L,
    op: &SpatialFold,
) -> Result<SpatialFolded, SpatialRefused> {
    let tuck = !matches!(op.placement, Placement::OnTop);
    if tuck && !op.turn.is_full() {
        return Err(SpatialRefusal::TuckNeedsFlatLanding.into());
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
    let classified = line::classify_in_plane(&images, Axis::new(&op.line, op.side))?;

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
    let analysis = closure.into_analysis(picked, added);
    if tuck && (0..moving.len()).any(|f| moving[f] && !analysis.moving[f]) {
        return Err(SpatialRefusal::TuckNeedsFlatLanding.into());
    }

    // 4. The angular rule.
    if let Some((stop, faces)) =
        angular::first_stop(parent, plane, layers, &analysis, &moving, &turn)
    {
        return Err(SpatialRefusal::SweepsThroughPaper {
            turn: stop.units(),
            faces,
        }
        .into());
    }

    // 5. The landing.
    land::land(&Plan {
        parent,
        plane,
        analysis: &analysis,
        moving: &moving,
        on_axis: &on_axis,
        turn: &turn,
        op,
    })
}

fn internal(message: String) -> SpatialRefused {
    SpatialRefusal::Internal { message }.into()
}
