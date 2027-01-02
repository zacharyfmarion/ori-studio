//! The tuck (plan Phase 11, research §4.4 and §5.2): a plain fold slid
//! immediately under, or over, a named layer T, through the compound
//! pipeline ([`super`]).
//!
//! - **The direction names the placement.** As the viewer sees it, a valley
//!   tuck goes under its target and a mountain tuck over it: the flap turns
//!   toward T's side of the stack and stops against T.
//! - **What moves** is Beloch's bounded closure (ADR 0052): the seed, grown
//!   across every crease with an end on the moving side, and every
//!   moving-side layer the block would otherwise pass through on its way to
//!   T — for a valley tuck a layer above a moving piece that lies under every
//!   face of T it meets (or meets none), for a mountain tuck the mirror. The
//!   spike's hinges-only closure leaves such a layer inside the taco (its
//!   case 4d). T itself never moves: a seed or a crease that would take it
//!   is refused. Where that tuck lands in no order or would take T, a layer
//!   that crosses ℓ and lies beyond T on the stationary side stays with T
//!   instead of coming along (`Reach`): a second block tucked against one
//!   already inside a flap, a corner tucked under its own plies past layers
//!   that cross the fold.
//! - **T is a layer.** The faces joined to T across unfolded creases, the
//!   cross-section's display layer, are T too: they stay, and bound the
//!   closure as T does. A precrease splits one layer into faces, and a piece
//!   of T's layer that meets no face of T is no layer between the block and
//!   T. The layer never reaches through the seed's flaps, whose crease with
//!   T is the fold itself.
//! - **The order** reads "immediately under T" strictly (the spike's H1):
//!   pairs that stay are kept and the block turns over as one; the block lies
//!   under T; a layer G that meets T lies beyond T where it is under every
//!   face of T it meets, and the block then lies over G, and on T's side
//!   otherwise, the block under G (a mountain tuck, the mirror). A layer that
//!   meets no face of T is the completion's. Read loosely — the block against
//!   T alone — the order is not unique in 26% of the spike's feasible tucks;
//!   read strictly, it is in 99.1%.
//! - **The targets.** Only 40% of the layers a plain fold lands on take a
//!   tuck (research §5.2), so the engine lists them rather than let any be
//!   picked: [`State::analyse_tuck`] gives every layer the block lands on,
//!   each with whether it takes the tuck.
//!
//! A tuck may name several stationary targets. Closure is bounded by all of
//! them, adjacency still cannot take any target, and the reflected block must
//! overlap each one. Their strict placement constraints are intersected before
//! completion and the normal admission gate. This represents, for example, a
//! central flap lowered beneath two separate side pockets; it cannot freeze
//! arbitrary connected paper or bypass an infeasible layer order. Old one-target
//! steps use exactly the same closure and constraints as before.
//!
//! The plain fold's own [`crate::Placement::Over`] and
//! [`crate::Placement::Under`] stay what they were: a closed-form placement
//! accepted only if the gate passes it (research §4.4).

use std::collections::VecDeque;

use oristudio_geometry::{Line, convex};
use oristudio_layer_order::{ConstraintProblem, EdgeKind, FacePair, LayerOrder, Violation};
use serde::{Deserialize, Serialize};

use crate::complete::{ChoiceCount, CompletionLimits, CompletionRefusal, Completions};
use crate::compound::motion::{MotionKind, StepMotion};
use crate::compound::{
    Across, CompoundFolded, CompoundRefused, CompoundReport, Macro, Pending, Prepared, no_order,
    prepare,
};
use crate::fold::closure::{MovingSide, moving_side, resolve_seed};
use crate::fold::layers::Layers;
use crate::fold::line::{self, Axis, Classified};
use crate::fold::section::tuck_target_layers;
use crate::fold::{
    ActionKind, FoldActionGeometry, FoldAnalysis, PlainFold, ResolvedSeed, Seed, Snap,
};
use crate::index::BoxIndex;
use crate::numerics::TOL;
use crate::pattern::{Face, FaceId};
use crate::refusal::{Fix, FoldRefusal, Refused, Side};
use crate::state::State;
use crate::view::Direction;
use crate::witness::Broken;
use crate::witness::WitnessOrder;

type Point = [f64; 2];

/// The selected material-connected flaps, before placement-dependent overlap
/// closure, and the stationary layers they can land against.
pub(crate) struct PlacementScope {
    pub moving: Vec<FaceId>,
    pub targets: Vec<Point>,
    /// Every order those flaps can land in, outer or inserted (see
    /// `State::placement_scope`); none when it was not counted exactly.
    pub orders: Option<Completions>,
}

/// What counting a selection's landings may spend. Nodes only, never a
/// clock, so every machine counts the same; a fold that needs no search
/// (every pair forced, as when a flat sheet folds in half) uses none. The
/// count only ends a search that has found every landing, so a fold with
/// more than a chooser could step through is not worth counting.
const LANDINGS_LIMITS: CompletionLimits = CompletionLimits {
    per_component: 64,
    max_nodes: Some(4_096),
    deadline: None,
};

/// The most other targets a refusal tries, and offers, as its fixes.
const MAX_FIX_TARGETS_TRIED: usize = 8;
const MAX_FIX_TARGETS: usize = 3;

/// Which side of its target a tuck's block lands on, in the model frame.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum TuckSide {
    Under,
    Over,
}

/// A tuck, named the way a step stores it (plan D6).
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct TuckFold {
    /// ℓ, in the parent's model frame.
    pub line: Line,
    /// The side of ℓ that moves.
    pub side: Side,
    /// As the viewer sees it: a valley tuck goes under its target, a
    /// mountain tuck over it.
    pub direction: Direction,
    /// What moves with the moving side, as a plain fold's seed.
    pub seed: Seed,
    /// A sheet point inside T, the layer the block lands against.
    pub target: Point,
    /// Other stationary layers the same block must land against. Every target
    /// bounds closure and receives the same strict placement constraints.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub additional_targets: Vec<Point>,
}

/// A layer a tuck's block lands on.
#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct TuckTarget {
    pub face: FaceId,
    /// An interior sheet point of it: what a step stores to name it.
    pub at: Point,
    /// Whether the block can lie immediately under (or over) it; none when
    /// the completion's budget ran out before it was decided.
    pub feasible: Option<bool>,
}

/// What a tuck moves and which layers it can be tucked against, before it
/// lands.
#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct TuckAnalysis {
    /// The line folded along, after snapping, and its moving side.
    pub line: Line,
    pub side: Side,
    pub snap: Snap,
    /// The direction and the placement in the model frame.
    pub direction: Direction,
    pub placement: TuckSide,
    /// The parent's faces that move with a target the block does not reach
    /// into (most targets'), in id order.
    pub moving: Vec<FaceId>,
    /// Every layer the block lands on that stays, in id order.
    pub targets: Vec<TuckTarget>,
}

/// A tuck's choices as a step stores them (plan D6).
#[derive(Debug, Clone, PartialEq, Default, Serialize, Deserialize)]
pub struct TuckChoices {
    /// The pairs the completion left free, as they were chosen.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub order: Option<WitnessOrder>,
}

/// What a tuck did.
#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct TuckReport {
    pub line: Line,
    pub side: Side,
    pub snap: Snap,
    /// The direction and the placement in the model frame.
    pub direction: Direction,
    pub placement: TuckSide,
    /// T, which stays (and keeps its id).
    pub target: FaceId,
    #[serde(flatten)]
    pub fold: CompoundReport,
    /// The animation's legs (plan D15): the block turning about ℓ.
    pub motion: StepMotion,
    /// What the step stores: the order chosen among several.
    pub stored: TuckChoices,
}

/// A landed tuck.
#[derive(Debug, Clone)]
pub struct TuckFolded {
    pub state: State,
    pub report: TuckReport,
}

/// A tuck whose completion left more than one order (plan D4).
#[derive(Debug, Clone)]
pub struct TuckChoice {
    pub(crate) pending: Pending,
    context: Context,
}

impl TuckChoice {
    /// Every order there is to choose from, per independent component.
    pub fn completions(&self) -> &Completions {
        &self.pending.completions
    }

    /// The true ‹ n of m ›.
    pub fn count(&self) -> ChoiceCount {
        self.pending.completions.count()
    }

    /// Land the order `choice` names (one listed order per component); the
    /// report's `stored` holds what the step stores for it.
    pub fn pick(&self, choice: &[usize]) -> Result<TuckFolded, FoldRefusal> {
        let (folded, order) = self.pending.pick(choice)?;
        Ok(self.context.report(folded, Some(order)))
    }
}

/// Where a tuck got to.
#[derive(Debug, Clone)]
pub enum TuckOutcome {
    Landed(Box<TuckFolded>),
    /// More than one order fits: pick one.
    ChooseOrder(Box<TuckChoice>),
}

/// What turns a landed compound fold into a tuck's report.
#[derive(Debug, Clone)]
struct Context {
    line: Line,
    side: Side,
    snap: Snap,
    direction: Direction,
    placement: TuckSide,
    target: FaceId,
}

impl Context {
    fn report(&self, folded: CompoundFolded, order: Option<WitnessOrder>) -> TuckFolded {
        let groups: Vec<(Vec<FaceId>, bool)> = folded
            .report
            .blocks
            .iter()
            .map(|faces| (faces.clone(), self.direction == Direction::Valley))
            .collect();
        let motion = StepMotion::half_turns(self.line, self.side, &groups, MotionKind::Visual);
        TuckFolded {
            state: folded.state,
            report: TuckReport {
                line: self.line,
                side: self.side,
                snap: self.snap,
                direction: self.direction,
                placement: self.placement,
                target: self.target,
                fold: folded.report,
                motion,
                stored: TuckChoices { order },
            },
        }
    }
}

/// Where the closure reads whether a moving-side layer lies short of T, the
/// side of T the block comes from.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum Reach {
    /// Where its piece on the moving side meets T; a layer whose piece meets
    /// no face of T is short of it. Every tuck read it this way first.
    Piece,
    /// Wherever its face meets T, on either side of ℓ. A layer that crosses
    /// ℓ and lies beyond T where the two meet stays: the pocket the block
    /// goes into opens against T, everything beyond T stays with T, and the
    /// block never passes it. Read only when the tuck read by its pieces
    /// lands in no order or would move T (see [`State::tuck_moving`]), so a
    /// tuck that landed before lands as it did.
    Face,
}

/// A tuck's line, moving side and seed on a state, before its target: on
/// flat paper, or on one plane of a 3D state (its [`Layers`], see
/// [`TuckPaper`]).
pub(crate) struct Tuck {
    pub(crate) classified: Classified,
    pub(crate) side: MovingSide,
    /// In the layers' frame (the model frame, on flat paper): a valley turns
    /// toward their up.
    pub(crate) direction: Direction,
    /// Seed face positions.
    pub(crate) seed: Vec<usize>,
    /// Per face position, its moving piece's box (an empty box for none).
    boxes: Vec<[f64; 4]>,
    index: BoxIndex,
    /// Per face position, its display layer (the cross-section's rows),
    /// never joined through the seed's flaps: a target's layer is the paper
    /// that stays with it.
    layer: Vec<usize>,
}

impl Tuck {
    /// The tuck along `classified` on `layers`, moving `direction` from
    /// what `seed` names: its moving side, seed and target layers. Refused
    /// as a fold's moving side and seed are.
    pub(crate) fn new<L: Layers>(
        layers: &L,
        classified: Classified,
        direction: Direction,
        seed: &ResolvedSeed,
    ) -> Result<Tuck, Refused> {
        let side = moving_side(layers, &classified)?;
        let seed = resolve_seed(layers, &side.pieces, direction, seed, &classified.axis)?;
        let boxes: Vec<[f64; 4]> = side
            .pieces
            .iter()
            .map(|p| convex::bounding_box(p.as_deref().unwrap_or(&[])))
            .collect();
        let index = BoxIndex::new(boxes.clone());
        // The seed's flaps fold: their F crease with T, if any, is the fold
        // itself, so T's layer stops at them.
        let layer = tuck_target_layers(layers, &side.flap_of, &seed);
        Ok(Tuck {
            classified,
            side,
            direction,
            seed,
            boxes,
            index,
            layer,
        })
    }

    pub(crate) fn placement(&self) -> TuckSide {
        match self.direction {
            Direction::Valley => TuckSide::Under,
            Direction::Mountain => TuckSide::Over,
        }
    }

    pub(crate) fn under(&self) -> bool {
        self.placement() == TuckSide::Under
    }

    fn line(&self) -> Line {
        self.classified.axis.line_and_side().0
    }

    fn side(&self) -> Side {
        self.classified.axis.line_and_side().1
    }

    /// The faces that move for a tuck against the faces at positions
    /// `targets` (or against no face yet, for the targets' listing), per face
    /// position (see the module docs), a layer's relation to T read where
    /// `reach` says. Refused when everything would move, or a target's layer
    /// would.
    fn closure<L: Layers>(
        &self,
        state: &L,
        targets: &[usize],
        reach: Reach,
    ) -> Result<Vec<bool>, Refused> {
        let faces = state.faces();
        // Each target with its whole flat layer: a layer is between the
        // block and T only where it lies short of every face of that layer
        // it meets, and none of the layer moves.
        let targets: Vec<usize> = (0..faces.len())
            .filter(|&f| targets.iter().any(|&t| self.layer[t] == self.layer[f]))
            .collect();
        let targets = &targets[..];
        let target_moves =
            |f: usize| -> Refused { FoldRefusal::TuckTargetMoves { face: faces[f].id }.into() };
        let under = self.under();
        // Whether a moving-side layer lies on the near side of every face of
        // T it meets: under T for a valley tuck, over it for a mountain one.
        let short_of_target = |c: usize| {
            targets.iter().all(|&t| {
                self.side.pieces[c].as_ref().is_none_or(|piece| {
                    let meets: &[Point] = match reach {
                        Reach::Piece => piece,
                        Reach::Face => &state.images()[c],
                    };
                    convex::penetration(meets, &state.images()[t]) <= TOL
                        || state.above(faces[c].id, faces[t].id) == Some(!under)
                })
            })
        };
        let mut moving = vec![false; faces.len()];
        let mut queue = VecDeque::new();
        for &f in &self.seed {
            if targets.contains(&f) {
                return Err(target_moves(f));
            }
            if !moving[f] {
                moving[f] = true;
                queue.push_back(f);
            }
        }
        while let Some(m) = queue.pop_front() {
            for &p in &self.side.adjacent[m] {
                if targets.contains(&p) {
                    return Err(target_moves(p));
                }
                if !moving[p] {
                    moving[p] = true;
                    queue.push_back(p);
                }
            }
            let Some(piece_m) = &self.side.pieces[m] else {
                continue;
            };
            for c in self.index.query(&self.boxes[m], TOL) {
                if moving[c] || targets.contains(&c) {
                    continue;
                }
                let Some(piece_c) = &self.side.pieces[c] else {
                    continue;
                };
                if convex::penetration(piece_c, piece_m) <= TOL {
                    continue;
                }
                let Some(above) = state.above(faces[c].id, faces[m].id) else {
                    return Err(FoldRefusal::LayerOrder {
                        violations: FacePair::new(faces[c].id, faces[m].id)
                            .map(|pair| Violation::MissingPair { pair })
                            .into_iter()
                            .collect(),
                    }
                    .into());
                };
                // The block turns toward the layers above it for a valley:
                // those it would pass on its way to T come along.
                if above == under && short_of_target(c) {
                    moving[c] = true;
                    queue.push_back(c);
                }
            }
        }
        let stays = |f: usize| {
            state.faces()[f]
                .ring
                .iter()
                .any(|v| self.classified.classes[v.index()] == -1)
        };
        if (0..faces.len()).all(|f| moving[f] && !stays(f)) {
            let fixes = if self.side.flaps.len() > 1 {
                vec![Fix::PickFlap {
                    flaps: self.side.flaps.clone(),
                }]
            } else {
                Vec::new()
            };
            return Err(Refused {
                refusal: FoldRefusal::NothingStays,
                fixes,
            });
        }
        Ok(moving)
    }

    /// The compound fold of `moving`, through the pipeline's steps 2–7: one
    /// block reflected across ℓ, placed by [`placements`] afterwards.
    fn prepare(&self, state: &State, moving: &[bool]) -> Result<Prepared, FoldRefusal> {
        prepare(
            state,
            &Macro {
                line: self.classified.clone(),
                block_of: moving.iter().map(|&m| m.then_some(0)).collect(),
                blocks: vec![self.classified.axis.reflection()],
                against: Vec::new(),
                across: Across::Keep,
            },
        )
    }

    /// Every order the block `moving` can land in with each hinge folded in
    /// the tuck's direction, placed against nothing; none when it is not
    /// counted exactly within [`LANDINGS_LIMITS`] or has no order at all.
    /// A hinge is a crease between the block and paper that stays: valley,
    /// the block's face lies above the other, mountain below — the hinge
    /// test the placement search admits a landing by.
    fn landings(&self, state: &State, moving: &[bool]) -> Option<Completions> {
        let mut prepared = self.prepare(state, moving).ok()?;
        let on_top = self.direction == Direction::Valley;
        let (parts, blocks) = prepared.landed();
        let in_block = |id: FaceId| {
            parts
                .faces
                .binary_search_by_key(&id, |f| f.id)
                .ok()
                .map(|at| blocks[at].is_some())
        };
        let hinges: Vec<[FaceId; 2]> = prepared
            .unordered()
            .view()
            .edges()
            .iter()
            .filter(|edge| matches!(edge.kind, EdgeKind::Folded(_)))
            .filter_map(|edge| {
                let [f, g] = edge.faces;
                match (in_block(f)?, in_block(g)?) {
                    (true, false) => Some(if on_top { [f, g] } else { [g, f] }),
                    (false, true) => Some(if on_top { [g, f] } else { [f, g] }),
                    _ => None,
                }
            })
            .collect();
        prepared.place(hinges);
        let orders = prepared.complete(&[], &LANDINGS_LIMITS).ok()?;
        orders.count().exact.then_some(orders)
    }

    /// Whether the face at position `f` of `state` stays whole and the
    /// block, landed, lies over it somewhere: a layer it could be tucked
    /// against.
    pub(crate) fn lands_on<L: Layers>(&self, state: &L, moving: &[bool], f: usize) -> bool {
        if moving[f] || !state.contains(f) {
            return false;
        }
        let reflection = self.classified.axis.reflection();
        let image = &state.images()[f];
        (0..moving.len()).filter(|&m| moving[m]).any(|m| {
            self.side.pieces[m].as_ref().is_some_and(|piece| {
                let landed: Vec<Point> = piece.iter().rev().map(|&p| reflection.apply(p)).collect();
                convex::penetration(&landed, image) > TOL
            })
        })
    }
}

/// Where a tuck's placements read a layer's side of T.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum Reading {
    /// Against every layer that meets T anywhere, by which side of T it is
    /// on (the module docs): every tuck read it this way first.
    Strict,
    /// Only where the block, the layer and T overlap together. A layer that
    /// meets T away from the block is the completion's: a side flap that
    /// lies over T at the bottom but folds into the block's own fold at its
    /// hinge. Read only when the strict reading lands in no order, so a
    /// tuck that landed before lands as it did.
    Local,
}

// ---------------------------------------------------------------------------
// The seam a tuck lands through (`implementation-plans/fold-3d-folds.md`,
// "Tucks and the order chooser"): the closure, the placements, the
// completion and the diagnosis below run on any paper the tuck reads as
// `Layers`, and land through that paper's own landing. Flat paper lands
// through the compound pipeline ([`Prepared`]); one plane of a 3D state
// (`crate::spatial`'s plane view) through the 3D fold's landing, so a tuck
// on a 3D parent completes as flat paper's does.

/// The paper a tuck is made on, and how a block lands on it (see above).
pub(crate) trait TuckPaper {
    /// The paper as the closure, the targets and the placements read it:
    /// a flat state, or the plane the tuck is made in.
    type Layers: Layers;
    /// A block landed but for its order.
    type Prepared: TuckPrepared;

    fn layers(&self) -> &Self::Layers;

    /// What a moving set needs beside what the closure says: nothing on
    /// flat paper; on a plane view, that it carries no paper off the plane.
    fn check_moving(&self, tuck: &Tuck, moving: &[bool]) -> Result<(), Refusal<Self>>;

    /// The block `moving` landed but for its order: the compound pipeline's
    /// steps 2–7 on flat paper, the 3D fold's split, turn and landing up to
    /// the order on a plane view.
    fn prepare(&self, tuck: &Tuck, moving: &[bool]) -> Result<Self::Prepared, Refusal<Self>>;

    /// The faces a landing's refusal traces its conflict to, when it says
    /// that the order the completion gave is none the paper takes: a tuck
    /// no order fits. None on flat paper, whose completion is the paper's
    /// own order.
    fn no_order_fits(&self, refusal: &Refusal<Self>) -> Option<Vec<FaceId>>;

    /// Whether a landing the paper refuses offers the targets that take the
    /// tuck, beside its own refusal (a 3D fold's motion, say).
    fn offers_targets(&self) -> bool;

    /// Whether the tuck of `moving` against the face at position `f`, which
    /// the completion admits, lands on this paper: a target a refusal
    /// offers must. Always on flat paper, whose completion is its landing.
    fn verify(
        &self,
        tuck: &Tuck,
        unplaced: &Self::Prepared,
        f: usize,
        limits: &CompletionLimits,
    ) -> bool;
}

/// What a paper's landing refuses with.
pub(crate) type Refusal<P> = <<P as TuckPaper>::Prepared as TuckPrepared>::Refusal;

/// A tuck's block landed but for its order: what its placements and its
/// completion read, and what lands an order.
pub(crate) trait TuckPrepared: Clone {
    /// A landed tuck.
    type Folded;
    type Refusal: From<FoldRefusal>;

    /// The landed faces, in id order: what every position below names.
    fn landed_faces(&self) -> &[Face];

    /// Per landed position, its image in the frame the order is read in;
    /// empty for a face off the paper the block lands on.
    fn landed_images(&self) -> &[Vec<Point>];

    /// Per landed position, its block; none for a face that stays.
    fn landed_blocks(&self) -> &[Option<usize>];

    /// The layer-order problem the block lands in.
    fn order_problem(&self) -> &ConstraintProblem;

    /// Fix `pairs`, `[upper, lower]` as the parent's paper reads its up,
    /// beside what is carried: seeds in every completion and replay.
    fn add_placements(&mut self, pairs: Vec<[FaceId; 2]>);

    /// Whether the same block placed by `pairs` in place of every placement
    /// it has has an order; none when the budget ran out first.
    fn lands_placed_by(&self, pairs: Vec<[FaceId; 2]>, limits: &CompletionLimits) -> Option<bool>;

    /// Whether some order fits what is fixed; none when the budget ran out.
    fn first_landing(&self, limits: &CompletionLimits) -> Option<bool>;

    /// Every order what is fixed allows.
    fn all_orders(&self, limits: &CompletionLimits) -> Result<Completions, CompletionRefusal>;

    /// A stored choice replayed: its pairs fixed, exactly one order, landed.
    fn replay_stored(
        &self,
        stored: &WitnessOrder,
        limits: &CompletionLimits,
    ) -> Result<Self::Folded, Replay<Self::Refusal>>;

    /// The block landed in `order`, a whole order of the problem.
    fn land_order(&self, order: LayerOrder) -> Result<Self::Folded, Self::Refusal>;

    /// The refusal every order of the block meets as it lands, whatever the
    /// order; none on flat paper, whose landing is its completion's. A
    /// plane view's turn can take a hinge past flat that flat paper's
    /// toggle unfolds: it prepares the block as flat paper does, so that
    /// its completion says first whether any order fits (`crate::spatial`,
    /// which the `kernel` feature builds).
    fn refused_landing(&self) -> Option<Self::Refusal> {
        None
    }
}

/// Why a stored choice did not land again.
pub(crate) enum Replay<R> {
    /// It no longer resolves.
    Broken(Broken),
    /// It resolves to an order the paper's landing refuses: a plane view's
    /// (`crate::spatial`, which the `kernel` feature builds); flat paper's
    /// gate refusal is its replay's `Broken::Gate`.
    #[cfg_attr(not(feature = "kernel"), allow(dead_code))]
    Refused(R),
}

/// Flat paper: its own layers, landing through the compound pipeline.
impl TuckPaper for State {
    type Layers = State;
    type Prepared = Prepared;

    fn layers(&self) -> &State {
        self
    }

    fn check_moving(&self, _: &Tuck, _: &[bool]) -> Result<(), FoldRefusal> {
        Ok(())
    }

    fn prepare(&self, tuck: &Tuck, moving: &[bool]) -> Result<Prepared, FoldRefusal> {
        tuck.prepare(self, moving)
    }

    fn no_order_fits(&self, _: &FoldRefusal) -> Option<Vec<FaceId>> {
        None
    }

    fn offers_targets(&self) -> bool {
        false
    }

    fn verify(&self, _: &Tuck, _: &Prepared, _: usize, _: &CompletionLimits) -> bool {
        true
    }
}

impl TuckPrepared for Prepared {
    type Folded = CompoundFolded;
    type Refusal = FoldRefusal;

    fn landed_faces(&self) -> &[Face] {
        &self.unordered().parts().faces
    }

    fn landed_images(&self) -> &[Vec<Point>] {
        &self.unordered().geometry().images
    }

    fn landed_blocks(&self) -> &[Option<usize>] {
        self.blocks_of()
    }

    fn order_problem(&self) -> &ConstraintProblem {
        self.unordered().problem()
    }

    fn add_placements(&mut self, pairs: Vec<[FaceId; 2]>) {
        self.place(pairs);
    }

    fn lands_placed_by(&self, pairs: Vec<[FaceId; 2]>, limits: &CompletionLimits) -> Option<bool> {
        self.lands_placed(pairs, limits)
    }

    fn first_landing(&self, limits: &CompletionLimits) -> Option<bool> {
        self.landing(limits)
    }

    fn all_orders(&self, limits: &CompletionLimits) -> Result<Completions, CompletionRefusal> {
        self.complete(&[], limits)
    }

    fn replay_stored(
        &self,
        stored: &WitnessOrder,
        limits: &CompletionLimits,
    ) -> Result<CompoundFolded, Replay<FoldRefusal>> {
        self.replay(stored, limits).map_err(Replay::Broken)
    }

    fn land_order(&self, order: LayerOrder) -> Result<CompoundFolded, FoldRefusal> {
        self.land(order)
    }
}

/// The placements of a tuck against `target` (see the module docs), each as
/// `[upper, lower]` over the landed faces of `prepared`: the block against
/// T, and against every layer that meets T, by which side of T it is on, as
/// `reading` reads where they meet. `state` is the paper the tuck is made
/// on, whose order says which side of T a layer is on.
fn placements<L: Layers, Q: TuckPrepared>(
    state: &L,
    prepared: &Q,
    target: FaceId,
    under: bool,
    reading: Reading,
) -> Vec<[FaceId; 2]> {
    let landed = prepared.landed_faces();
    let images = prepared.landed_images();
    let blocks = prepared.landed_blocks();
    let problem = prepared.order_problem();
    let position = |id: FaceId| landed.binary_search_by_key(&id, |f| f.id).ok();
    let at_target = position(target);
    // Whether the block's face at `a` and the layer at `b` overlap over T.
    let meet_over_target = |a: usize, b: usize| {
        let Some(t) = at_target else {
            return false;
        };
        let both = convex::clip(&images[a], &images[b]);
        both.len() >= 3 && convex::penetration(&both, &images[t]) > TOL
    };
    // A stationary landed face is a parent face or the piece of one the
    // score split; either way it stands where that parent face stood.
    let parent_of = |at: usize| {
        let face = &landed[at];
        if state.face_position(face.id).is_some() {
            face.id
        } else {
            face.parent.unwrap_or(face.id)
        }
    };
    let mut out = Vec::new();
    for pair in problem.variables() {
        let (Some(a), Some(b)) = (position(pair.lo()), position(pair.hi())) else {
            continue;
        };
        let (block, other) = match (blocks[a], blocks[b]) {
            (Some(_), None) => (a, b),
            (None, Some(_)) => (b, a),
            _ => continue,
        };
        let g = landed[other].id;
        let beyond = if g == target {
            false
        } else if problem.is_variable(g, target) {
            if reading == Reading::Local && !meet_over_target(block, other) {
                continue;
            }
            match state.above(parent_of(other), target) {
                Some(above) => above != under,
                None => continue,
            }
        } else {
            continue;
        };
        // Under T: over a layer beyond T, under one on T's side and under T
        // itself; over T, the mirror.
        let block_above = beyond == under;
        let block = landed[block].id;
        out.push(if block_above { [block, g] } else { [g, block] });
    }
    out
}

/// The placements of a tuck against every one of `targets`, as `reading`
/// reads them.
fn placements_all<L: Layers, Q: TuckPrepared>(
    state: &L,
    prepared: &Q,
    targets: &[FaceId],
    under: bool,
    reading: Reading,
) -> Vec<[FaceId; 2]> {
    targets
        .iter()
        .flat_map(|&t| placements(state, prepared, t, under, reading))
        .collect()
}

/// Whether the block of `prepared` lands against every one of `targets` in
/// some order, read strictly or, where that lands in none, locally; none
/// when the budget ran out first.
fn lands_read<L: Layers, Q: TuckPrepared>(
    state: &L,
    prepared: &Q,
    targets: &[FaceId],
    under: bool,
    limits: &CompletionLimits,
) -> Option<bool> {
    let strict = placements_all(state, prepared, targets, under, Reading::Strict);
    match prepared.lands_placed_by(strict, limits) {
        Some(false) => {
            let local = placements_all(state, prepared, targets, under, Reading::Local);
            prepared.lands_placed_by(local, limits)
        }
        decided => decided,
    }
}

/// A tuck placed against its targets: replayed, unique, or a choice among
/// the orders the completion leaves, each landed by
/// [`TuckPrepared::land_order`] on the placed block.
pub(crate) enum Placed<Q: TuckPrepared> {
    Replayed(Q::Folded, WitnessOrder),
    Unique(Q::Folded),
    Choose(Box<Q>, Completions),
}

impl Placed<Prepared> {
    fn outcome(self, context: Context) -> Result<TuckOutcome, CompoundRefused> {
        Ok(match self {
            Placed::Replayed(folded, stored) => {
                TuckOutcome::Landed(Box::new(context.report(folded, Some(stored))))
            }
            Placed::Unique(folded) => TuckOutcome::Landed(Box::new(context.report(folded, None))),
            Placed::Choose(prepared, completions) => {
                TuckOutcome::ChooseOrder(Box::new(TuckChoice {
                    pending: Pending {
                        prepared: *prepared,
                        completions,
                    },
                    context,
                }))
            }
        })
    }
}

/// Why a tuck placed against its targets did not land.
pub(crate) enum Unplaced<R> {
    /// Its stored choice no longer resolves.
    Broken(Broken),
    /// No order fits either reading.
    NoOrder(CompletionRefusal),
    /// The order chosen did not land.
    Fold(R),
}

/// The tuck `unplaced` placed against `targets` and landed: its stored
/// choice replayed, or every order it can land in. The placements are read
/// strictly first; only where that reading has no order at all are they read
/// locally ([`Reading::Local`]), so every tuck that landed before lands as
/// it did, and a stored choice a strict reading breaks stays broken.
pub(crate) fn land_placed<L: Layers, Q: TuckPrepared>(
    state: &L,
    unplaced: &Q,
    targets: &[FaceId],
    under: bool,
    choices: &TuckChoices,
    limits: &CompletionLimits,
) -> Result<Placed<Q>, Unplaced<Q::Refusal>> {
    let place = |reading: Reading| {
        let mut prepared = unplaced.clone();
        prepared.add_placements(placements_all(state, unplaced, targets, under, reading));
        prepared
    };
    let strict = place(Reading::Strict);
    if let Some(stored) = &choices.order {
        return match strict.replay_stored(stored, limits) {
            Ok(folded) => Ok(Placed::Replayed(folded, stored.clone())),
            Err(Replay::Broken(broken)) if strict.first_landing(limits) == Some(false) => {
                place(Reading::Local)
                    .replay_stored(stored, limits)
                    .map(|folded| Placed::Replayed(folded, stored.clone()))
                    .map_err(|_| Unplaced::Broken(broken))
            }
            Err(Replay::Broken(broken)) => Err(Unplaced::Broken(broken)),
            Err(Replay::Refused(refusal)) => Err(Unplaced::Fold(refusal)),
        };
    }
    let (prepared, completions) = match strict.all_orders(limits) {
        Ok(completions) => (strict, completions),
        Err(refusal @ CompletionRefusal::BudgetExceeded { .. }) => {
            return Err(Unplaced::NoOrder(refusal));
        }
        Err(refusal) => {
            let local = place(Reading::Local);
            match local.all_orders(limits) {
                Ok(completions) => (local, completions),
                Err(_) => return Err(Unplaced::NoOrder(refusal)),
            }
        }
    };
    // An order fits, but the paper lands none: refused as it lands, one
    // order or a choice of them.
    if let Some(refusal) = prepared.refused_landing() {
        return Err(Unplaced::Fold(refusal));
    }
    if completions.is_unique() {
        let order = completions
            .order(&vec![0; completions.components().len()])
            .ok_or_else(|| {
                Unplaced::Fold(
                    FoldRefusal::Internal {
                        message: "a unique completion has no order".to_string(),
                    }
                    .into(),
                )
            })?;
        let folded = prepared.land_order(order).map_err(Unplaced::Fold)?;
        return Ok(Placed::Unique(folded));
    }
    Ok(Placed::Choose(Box::new(prepared), completions))
}

/// Why a tuck did not land ([`tuck_placed`]).
pub(crate) enum TuckFailed<R> {
    /// Refused as flat paper's tuck refuses it, with flat paper's fixes:
    /// what its closure says, a block landing nowhere on a target, no order
    /// fitting.
    Refused(Refused),
    /// The paper's own landing refused it (its check of what moves, its
    /// preparation, the order the completion gave), with the targets that
    /// take the tuck where the paper offers them
    /// ([`TuckPaper::offers_targets`]; none on flat paper, so only a plane
    /// view, which the `kernel` feature builds, reads them).
    Landing {
        refusal: R,
        #[cfg_attr(not(feature = "kernel"), allow(dead_code))]
        fixes: Vec<Fix>,
    },
    /// A stored choice no longer resolves.
    Broken(Broken),
}

/// What [`tuck_placed`] answers: what moves, per face position, and the
/// tuck placed; or why it did not land.
pub(crate) type TuckPlaced<P> =
    Result<(Vec<bool>, Placed<<P as TuckPaper>::Prepared>), TuckFailed<Refusal<P>>>;

/// A tuck landed or placed against the faces at positions `targets` of
/// `paper`'s layers (flat paper's `State::tuck_fold`, the steps of the
/// module docs, on any [`TuckPaper`]): what it moves, per face position,
/// and its stored choice replayed, its one order landed, or the orders to
/// choose from. Refused naming T and the faces a conflict traces to when no
/// order fits, naming none when the block lands nowhere on T, each with the
/// targets near T that take the tuck when `diagnose` says so. Search trials
/// do not diagnose.
pub(crate) fn tuck_placed<P: TuckPaper>(
    paper: &P,
    tuck: &Tuck,
    targets: &[usize],
    choices: &TuckChoices,
    limits: &CompletionLimits,
    diagnose: bool,
) -> TuckPlaced<P> {
    let layers = paper.layers();
    let faces = layers.faces();
    let target = targets[0];
    let target_id = faces[target].id;
    let moving = tuck_moving(paper, tuck, targets, limits).map_err(TuckFailed::Refused)?;
    paper
        .check_moving(tuck, &moving)
        .map_err(|refusal| TuckFailed::Landing {
            refusal,
            fixes: Vec::new(),
        })?;
    for &t in targets {
        if !tuck.lands_on(layers, &moving, t) {
            let mut problem = if diagnose {
                tuck_missed(paper, tuck, &moving, t, limits)
            } else {
                FoldRefusal::TuckInfeasible {
                    target: target_id,
                    placement: tuck.placement(),
                    faces: Vec::new(),
                }
                .into()
            };
            // Single-target alternatives do not establish that every retained
            // target can still take the tuck. Never offer an unverified fix.
            if targets.len() > 1 {
                problem.fixes.clear();
            }
            return Err(TuckFailed::Refused(problem));
        }
    }
    let under = tuck.under();
    let unplaced = paper
        .prepare(tuck, &moving)
        .map_err(|refusal| TuckFailed::Landing {
            refusal,
            fixes: Vec::new(),
        })?;
    let ids: Vec<FaceId> = targets.iter().map(|&t| faces[t].id).collect();
    match land_placed(layers, &unplaced, &ids, under, choices, limits) {
        Ok(placed) => Ok((moving, placed)),
        Err(Unplaced::Broken(broken)) => Err(TuckFailed::Broken(broken)),
        Err(Unplaced::Fold(refusal)) => {
            if diagnose && let Some(faces) = paper.no_order_fits(&refusal) {
                let mut problem = Refused {
                    refusal: FoldRefusal::TuckInfeasible {
                        target: target_id,
                        placement: tuck.placement(),
                        faces,
                    },
                    fixes: tuck_fixes(paper, tuck, &moving, &unplaced, target, limits),
                };
                if targets.len() > 1 {
                    problem.fixes.clear();
                }
                return Err(TuckFailed::Refused(problem));
            }
            let fixes = if diagnose && paper.offers_targets() && targets.len() == 1 {
                tuck_fixes(paper, tuck, &moving, &unplaced, target, limits)
            } else {
                Vec::new()
            };
            Err(TuckFailed::Landing { refusal, fixes })
        }
        Err(Unplaced::NoOrder(refusal)) => {
            if !diagnose {
                return Err(TuckFailed::Refused(no_order(refusal).into()));
            }
            let mut problem = diagnose_tuck(
                paper,
                tuck,
                &moving,
                &unplaced,
                target,
                no_order(refusal),
                limits,
            );
            if targets.len() > 1 {
                problem.fixes.clear();
            }
            Err(TuckFailed::Refused(problem))
        }
    }
}

/// The faces a tuck against the faces at positions `targets` moves, per
/// face position: its closure read by the layers' pieces on the moving side
/// ([`Reach::Piece`]), unless that tuck would move T or lands in no order
/// and the closure read by whole faces ([`Reach::Face`]) lands. The two
/// differ only by layers that cross ℓ and lie beyond T; when they agree, or
/// the first lands (or is undecided within `limits`), it is the first, so
/// every tuck that landed before moves what it did.
pub(crate) fn tuck_moving<P: TuckPaper>(
    paper: &P,
    tuck: &Tuck,
    targets: &[usize],
    limits: &CompletionLimits,
) -> Result<Vec<bool>, Refused> {
    let by_piece = tuck.closure(paper.layers(), targets, Reach::Piece);
    tuck_moving_given(paper, tuck, targets, by_piece, limits)
}

/// [`tuck_moving`], the closure read by pieces given.
fn tuck_moving_given<P: TuckPaper>(
    paper: &P,
    tuck: &Tuck,
    targets: &[usize],
    by_piece: Result<Vec<bool>, Refused>,
    limits: &CompletionLimits,
) -> Result<Vec<bool>, Refused> {
    let Ok(by_face) = tuck.closure(paper.layers(), targets, Reach::Face) else {
        return by_piece;
    };
    if let Ok(moving) = &by_piece
        && (*moving == by_face || tuck_lands(paper, tuck, moving, targets, limits) != Some(false))
    {
        return by_piece;
    }
    if tuck_lands(paper, tuck, &by_face, targets, limits) == Some(true) {
        Ok(by_face)
    } else {
        by_piece
    }
}

/// Whether the block `moving` lands on every face at positions `targets`
/// and some order puts it against all of them; none when the budget ran
/// out first.
fn tuck_lands<P: TuckPaper>(
    paper: &P,
    tuck: &Tuck,
    moving: &[bool],
    targets: &[usize],
    limits: &CompletionLimits,
) -> Option<bool> {
    let layers = paper.layers();
    if !targets.iter().all(|&t| tuck.lands_on(layers, moving, t)) {
        return Some(false);
    }
    let Ok(prepared) = paper.prepare(tuck, moving) else {
        return Some(false);
    };
    // A block the paper lands in no order lands against nothing.
    if prepared.refused_landing().is_some() {
        return Some(false);
    }
    // Strict only: which closure a tuck moves is decided as it always
    // was, so every tuck that landed before moves what it did.
    let ids: Vec<FaceId> = targets.iter().map(|&t| layers.faces()[t].id).collect();
    let pairs = placements_all(layers, &prepared, &ids, tuck.under(), Reading::Strict);
    prepared.lands_placed_by(pairs, limits)
}

/// A tuck against the face at `target` that no order fits: refused naming
/// T and the faces the conflict traces to, offering the targets near T that
/// the same moving set takes — the layers that meet T first.
fn diagnose_tuck<P: TuckPaper>(
    paper: &P,
    tuck: &Tuck,
    moving: &[bool],
    unplaced: &P::Prepared,
    target: usize,
    refusal: FoldRefusal,
    limits: &CompletionLimits,
) -> Refused {
    let FoldRefusal::NoOrder { faces } = refusal else {
        return refusal.into();
    };
    Refused {
        refusal: FoldRefusal::TuckInfeasible {
            target: paper.layers().faces()[target].id,
            placement: tuck.placement(),
            faces,
        },
        fixes: tuck_fixes(paper, tuck, moving, unplaced, target, limits),
    }
}

/// A tuck against the face at `target` that its block lands nowhere on:
/// no placement names T, so a completion would land the plain fold and
/// call it a tuck. Refused as a tuck no order fits, naming no conflict,
/// with the targets near T that the same moving set takes.
fn tuck_missed<P: TuckPaper>(
    paper: &P,
    tuck: &Tuck,
    moving: &[bool],
    target: usize,
    limits: &CompletionLimits,
) -> Refused {
    let fixes = match paper.prepare(tuck, moving) {
        Ok(unplaced) => tuck_fixes(paper, tuck, moving, &unplaced, target, limits),
        Err(_) => Vec::new(),
    };
    Refused {
        refusal: FoldRefusal::TuckInfeasible {
            target: paper.layers().faces()[target].id,
            placement: tuck.placement(),
            faces: Vec::new(),
        },
        fixes,
    }
}

/// The targets near the face at `target` that the same moving set takes,
/// as a refusal offers them: the layers that meet T first, eight tried and
/// three offered, each one the paper lands ([`TuckPaper::verify`]).
fn tuck_fixes<P: TuckPaper>(
    paper: &P,
    tuck: &Tuck,
    moving: &[bool],
    unplaced: &P::Prepared,
    target: usize,
    limits: &CompletionLimits,
) -> Vec<Fix> {
    // Every other target moves the same block, which lands in no order.
    if unplaced.refused_landing().is_some() {
        return Vec::new();
    }
    let layers = paper.layers();
    let faces = layers.faces();
    let under = tuck.under();
    let near: Vec<usize> = (0..faces.len())
        .filter(|&f| f != target && tuck.lands_on(layers, moving, f))
        .filter(|&f| {
            tuck.side.pieces[f].is_none()
                || tuck
                    .closure(layers, &[f], Reach::Piece)
                    .is_ok_and(|other| other == moving)
        })
        .collect();
    offered_targets(layers, target, near, |&f| {
        lands_read(layers, unplaced, &[faces[f].id], under, limits) == Some(true)
            && paper.verify(tuck, unplaced, f, limits)
    })
}

/// The targets a refused tuck against the face at position `target` of
/// `layers` offers, of `near`, the other faces its block lands on: those
/// the order relates to T first, then by position; eight tried and three
/// offered, each one `takes` says takes the tuck, named by a sheet point
/// inside it.
pub(crate) fn offered_targets<L: Layers>(
    layers: &L,
    target: usize,
    mut near: Vec<usize>,
    takes: impl FnMut(&usize) -> bool,
) -> Vec<Fix> {
    let faces = layers.faces();
    let target_id = faces[target].id;
    near.sort_by_key(|&f| (layers.above(faces[f].id, target_id).is_none(), f));
    near.into_iter()
        .take(MAX_FIX_TARGETS_TRIED)
        .filter(takes)
        .take(MAX_FIX_TARGETS)
        .filter_map(|f| {
            Some(Fix::TuckTarget {
                face: faces[f].id,
                at: convex::centroid(&layers.sheet_polygon(f))?,
            })
        })
        .collect()
}

/// Whether the tuck of the block `unplaced` against the face at position
/// `f` of `layers` (under it or over it, as `under` says) lands an order:
/// the one its completion leaves, or the first of several (a target's fix,
/// on a paper whose landing can refuse an order its completion admits: a
/// plane view's, which the `kernel` feature builds).
#[cfg_attr(not(feature = "kernel"), allow(dead_code))]
pub(crate) fn lands_against<L: Layers, Q: TuckPrepared>(
    layers: &L,
    under: bool,
    unplaced: &Q,
    f: usize,
    limits: &CompletionLimits,
) -> bool {
    let id = layers.faces()[f].id;
    let choices = TuckChoices::default();
    match land_placed(layers, unplaced, &[id], under, &choices, limits) {
        Ok(Placed::Unique(_) | Placed::Replayed(..)) => true,
        Ok(Placed::Choose(prepared, completions)) => completions
            .order(&vec![0; completions.components().len()])
            .is_some_and(|order| prepared.land_order(order).is_ok()),
        Err(_) => false,
    }
}

impl State {
    /// What a tuck would move and every layer its block lands on, each with
    /// whether the block can lie immediately under (over) it, without
    /// folding. `op.target` is not read.
    ///
    /// Each target costs a completion, and each moving set a preparation, so
    /// `limits.deadline` is read before every one: the targets that move
    /// least are decided first, and those left when it passes are listed
    /// undecided.
    pub fn analyse_tuck(
        &self,
        op: &TuckFold,
        limits: &CompletionLimits,
    ) -> Result<TuckAnalysis, Refused> {
        let tuck = self.tuck(op)?;
        let open = tuck.closure(self, &[], Reach::Piece)?;
        let faces = self.faces();
        // Read by pieces, a target with no paper on the moving side is not
        // met by the closure, so its moving set is the open one; a target
        // that crosses ℓ keeps the layers above it (below it) out, so it is
        // grown its own. A moving set against T is part of the open one
        // without T, so the block lands on no face that one misses.
        let mut sets: Vec<Vec<bool>> = vec![open.clone()];
        let mut listed: Vec<(usize, usize)> = Vec::new();
        let mut reach = open.clone();
        for f in 0..faces.len() {
            reach[f] = false;
            let missed = !tuck.lands_on(self, &reach, f);
            reach[f] = open[f];
            if missed {
                continue;
            }
            let by_piece = if tuck.side.pieces[f].is_some() {
                tuck.closure(self, &[f], Reach::Piece)
            } else {
                Ok(open.clone())
            };
            let Ok(moving) = tuck_moving_given(self, &tuck, &[f], by_piece, limits) else {
                continue;
            };
            if !tuck.lands_on(self, &moving, f) {
                continue;
            }
            let set = match sets.iter().position(|set| *set == moving) {
                Some(set) => set,
                None => {
                    sets.push(moving);
                    sets.len() - 1
                }
            };
            listed.push((f, set));
        }
        let under = tuck.under();
        // The closure brings every layer between the seed and T along, so a
        // target nearer the seed moves less: cheaper to decide, and likelier
        // to take the tuck. Each moving set's targets are decided together.
        let sizes: Vec<usize> = sets
            .iter()
            .map(|set| set.iter().filter(|&&m| m).count())
            .collect();
        listed.sort_by_key(|&(f, set)| (sizes[set], set, f));
        // One geometry per moving set, prepared when its first target is
        // decided and placed against each; none when it does not prepare.
        let mut prepared: Vec<Option<Option<Prepared>>> = (0..sets.len()).map(|_| None).collect();
        let mut targets = Vec::new();
        for (f, set) in listed {
            let id = faces[f].id;
            let feasible = if limits.out_of_time() {
                None
            } else {
                match prepared[set].get_or_insert_with(|| tuck.prepare(self, &sets[set]).ok()) {
                    Some(prepared) => lands_read(self, prepared, &[id], under, limits),
                    None => Some(false),
                }
            };
            if let Some(at) = self.face_witness(id) {
                targets.push(TuckTarget {
                    face: id,
                    at,
                    feasible,
                });
            }
        }
        targets.sort_by_key(|t| t.face);
        Ok(TuckAnalysis {
            line: tuck.line(),
            side: tuck.side(),
            snap: tuck.classified.snap,
            direction: tuck.direction,
            placement: tuck.placement(),
            moving: (0..open.len())
                .filter(|&f| open[f])
                .map(|f| self.faces()[f].id)
                .collect(),
            targets,
        })
    }

    /// A tuck, with its stored choices (empty for a new step), under the
    /// default completion limits.
    pub fn tuck_fold(
        &self,
        op: &TuckFold,
        choices: &TuckChoices,
    ) -> Result<TuckOutcome, CompoundRefused> {
        self.tuck_fold_within(op, choices, &CompletionLimits::default())
    }

    /// [`State::tuck_fold`] under `limits`. A tuck no order fits is refused
    /// naming T and the faces the conflict traces to, and one whose block
    /// lands nowhere on T naming none, each with the targets near it that
    /// take the tuck; a stored choice that no longer resolves is
    /// [`CompoundRefused::Broken`].
    pub fn tuck_fold_within(
        &self,
        op: &TuckFold,
        choices: &TuckChoices,
        limits: &CompletionLimits,
    ) -> Result<TuckOutcome, CompoundRefused> {
        self.tuck_with_diagnostics(op, choices, limits, true)
    }

    /// Search trials do not recursively search diagnostic alternatives.
    pub(crate) fn search_tuck_within(
        &self,
        op: &TuckFold,
        limits: &CompletionLimits,
    ) -> Result<TuckOutcome, CompoundRefused> {
        self.tuck_with_diagnostics(op, &TuckChoices::default(), limits, false)
    }

    /// The faces a tuck could move: what it moves is one of these, and which
    /// one is not known until it lands ([`tuck_moving`]).
    pub(crate) fn tuck_could_move(&self, op: &TuckFold) -> Result<Vec<Vec<FaceId>>, Refused> {
        let tuck = self.tuck(op)?;
        let targets = self.tuck_target_positions(op)?;
        let moved = |reach| {
            let moving = tuck.closure(self, &targets, reach)?;
            let faces = self.faces().iter().zip(moving);
            Ok(faces
                .filter_map(|(face, moves)| moves.then_some(face.id))
                .collect())
        };
        let mut readings: Vec<Vec<FaceId>> = Vec::new();
        let mut refused = None;
        for reach in [Reach::Piece, Reach::Face] {
            match moved(reach) {
                Ok(faces) => readings.push(faces),
                Err(refusal) => refused = Some(refusal),
            }
        }
        readings.dedup();
        refused
            .filter(|_| readings.is_empty())
            .map_or(Ok(readings), Err)
    }

    fn tuck_with_diagnostics(
        &self,
        op: &TuckFold,
        choices: &TuckChoices,
        limits: &CompletionLimits,
        diagnose: bool,
    ) -> Result<TuckOutcome, CompoundRefused> {
        let refused = |r: Refused| CompoundRefused::Refused(r);
        let tuck = self.tuck(op).map_err(refused)?;
        let targets = self
            .tuck_target_positions(op)
            .map_err(|r| refused(r.into()))?;
        let context = Context {
            line: tuck.line(),
            side: tuck.side(),
            snap: tuck.classified.snap,
            direction: tuck.direction,
            placement: tuck.placement(),
            target: self.faces()[targets[0]].id,
        };
        match tuck_placed(self, &tuck, &targets, choices, limits, diagnose) {
            Ok((_, placed)) => placed.outcome(context),
            Err(TuckFailed::Refused(problem)) => Err(refused(problem)),
            Err(TuckFailed::Landing { refusal, .. }) => Err(refused(refusal.into())),
            Err(TuckFailed::Broken(broken)) => Err(CompoundRefused::Broken(broken)),
        }
    }

    fn tuck_target_positions(&self, op: &TuckFold) -> Result<Vec<usize>, FoldRefusal> {
        let mut targets = Vec::new();
        for &point in std::iter::once(&op.target).chain(&op.additional_targets) {
            let at = self
                .face_at(point)
                .and_then(|id| self.face_position(id))
                .ok_or(FoldRefusal::WitnessNotInFace { point })?;
            if !targets.contains(&at) {
                targets.push(at);
            }
        }
        Ok(targets)
    }

    /// Material adjacency resolves the selection independently of placement.
    /// Only these pieces can move in a layer-order search, so a target must
    /// overlap their reflected images, not those of unselected flaps.
    ///
    /// The scope also counts every order the selection can land in: the
    /// same block turned over as every landing turns it (the tuck's own
    /// preparation), with each hinge folded in `op.direction` and placed
    /// against nothing. Every landing the search can find, outer or
    /// inserted, is one of these orders, so once it has found them all
    /// there is nothing left to search; when there is one, the fold is
    /// forced and the search is over before it starts.
    pub(crate) fn placement_scope(&self, op: &TuckFold) -> Result<PlacementScope, Refused> {
        let tuck = self.tuck(op)?;
        let mut mandatory = vec![false; self.faces().len()];
        let mut queue: VecDeque<usize> = tuck.seed.iter().copied().collect();
        while let Some(f) = queue.pop_front() {
            if mandatory[f] {
                continue;
            }
            mandatory[f] = true;
            queue.extend(tuck.side.adjacent[f].iter().copied());
        }
        let reflection = tuck.classified.axis.reflection();
        let images: Vec<Vec<Point>> = tuck
            .side
            .pieces
            .iter()
            .enumerate()
            .filter(|(i, _)| mandatory[*i])
            .filter_map(|(_, piece)| piece.as_ref())
            .map(|piece| piece.iter().rev().map(|&p| reflection.apply(p)).collect())
            .collect();
        let targets = self
            .faces()
            .iter()
            .enumerate()
            .filter(|(i, _)| {
                !mandatory[*i]
                    && images
                        .iter()
                        .any(|image| convex::penetration(image, &self.geometry().images[*i]) > TOL)
            })
            .filter_map(|(_, face)| self.face_witness(face.id))
            .collect();
        let moving = self
            .faces()
            .iter()
            .enumerate()
            .filter(|(i, _)| mandatory[*i])
            .map(|(_, face)| face.id)
            .collect();
        let orders = tuck.landings(self, &mandatory);
        Ok(PlacementScope {
            moving,
            targets,
            orders,
        })
    }

    fn tuck(&self, op: &TuckFold) -> Result<Tuck, Refused> {
        let classified =
            line::classify(&self.geometry().vertex_images, Axis::new(&op.line, op.side))?;
        let direction = self.view().model_direction(op.direction);
        Tuck::new(self, classified, direction, &ResolvedSeed::from(&op.seed))
    }
}

// ---------------------------------------------------------------------------
// What the tools and the panes ask of a tuck beside landing it (plan D12,
// D14): what it moves against its target, the plain fold the depth picker
// previews the stacks of, and its picture. A tuck's geometry is a plain
// fold's of its block (one reflection across ℓ), so each reads as a plain
// fold's:
//
// - **What moves** is the bounded closure against T, the moving side's
//   flaps those of the plain fold along ℓ (which the chips number and a
//   refusal's fixes index), the ones the seed named picked and every other
//   flap the closure reaches added.
// - **The picture** is a plain fold's of the block: ℓ across the silhouette,
//   the spans where the block meets it, and the arrow from the block to where
//   it lands, under (or over) T.

impl TuckFold {
    /// The plain fold its line, side, direction and seed name: what the depth
    /// picker previews the stacks of, and whose flaps the layer picker shows.
    pub fn plain(&self) -> PlainFold {
        PlainFold::new(self.line, self.side, self.direction).with_seed(self.seed.clone())
    }
}

impl State {
    /// What the tuck `op` moves against its target, as a plain fold's
    /// analysis reads (see above). Refused as the tuck is before it lands: a
    /// target off the paper, a target that would move, a target the block
    /// lands nowhere on (without the fixes the tuck offers, which cost a
    /// completion each), nothing staying.
    pub fn analyse_tuck_fold(&self, op: &TuckFold) -> Result<FoldAnalysis, Refused> {
        let tuck = self.tuck(op)?;
        let targets = self.tuck_target_positions(op)?;
        let moving = tuck_moving(self, &tuck, &targets, &CompletionLimits::default())?;
        for target in targets {
            if !tuck.lands_on(self, &moving, target) {
                return Err(FoldRefusal::TuckInfeasible {
                    target: self.faces()[target].id,
                    placement: tuck.placement(),
                    faces: Vec::new(),
                }
                .into());
            }
        }
        let moving: Vec<FaceId> = (0..moving.len())
            .filter(|&f| moving[f])
            .map(|f| self.faces()[f].id)
            .collect();
        let (flaps, picked) = match self.analyse_fold(&op.plain()) {
            Ok(plain) => (plain.flaps, plain.picked),
            // The plain fold refused (its own closure would take T, say):
            // the moving side's flaps, every one of them named.
            Err(_) => {
                let flaps = tuck.side.flaps.clone();
                let picked = (0..flaps.len()).collect();
                (flaps, picked)
            }
        };
        let added = (0..flaps.len())
            .filter(|k| !picked.contains(k))
            .filter(|&k| {
                flaps[k]
                    .faces
                    .iter()
                    .any(|f| moving.binary_search(f).is_ok())
            })
            .collect();
        Ok(FoldAnalysis {
            line: tuck.line(),
            side: tuck.side(),
            snap: tuck.classified.snap,
            direction: tuck.direction,
            flaps,
            picked,
            added,
            moving,
        })
    }

    /// The picture of the tuck `op` on this state, before it lands (see
    /// above): no cover at the arrow's head yet.
    pub fn tuck_action(&self, op: &TuckFold) -> Result<FoldActionGeometry, Refused> {
        let analysis = self.analyse_tuck_fold(op)?;
        self.fold_action(&analysis, ActionKind::Fold, None)
    }
}

impl TuckReport {
    /// The landed tuck's picture on `parent`, the state it folded, with
    /// `landed`'s cover at the arrow's head when it is given.
    pub fn action(
        &self,
        parent: &State,
        landed: Option<&State>,
    ) -> Result<FoldActionGeometry, Refused> {
        let analysis = FoldAnalysis {
            line: self.line,
            side: self.side,
            snap: self.snap,
            direction: self.direction,
            flaps: Vec::new(),
            picked: Vec::new(),
            added: Vec::new(),
            moving: self.fold.moving.clone(),
        };
        parent.fold_action(&analysis, ActionKind::Fold, landed)
    }
}

impl TuckFolded {
    /// Its picture on `parent`, the state it folded, with the landed state's
    /// cover at the arrow's head.
    pub fn action(&self, parent: &State) -> Result<FoldActionGeometry, Refused> {
        self.report.action(parent, Some(&self.state))
    }
}
