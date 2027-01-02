//! A tuck on a plane view completes (`implementation-plans/fold-3d-folds.md`,
//! "Tucks and the order chooser"): a tuck on a 3D parent, picked by hand or
//! offered by the order chooser, is flat paper's compound tuck
//! (`crate::compound::tuck`) run on the plane's layers, landing through the
//! 3D fold. The two share the tuck's closure, placements, completion and
//! diagnosis through the `TuckPaper` seam; only the landing is the 3D
//! fold's own.
//!
//! - **What moves**, for a tuck in Π (the plane of the reference face, at a
//!   full turn), is flat paper's bounded closure against the target's layer,
//!   read on Π's paper ([`PlaneTuck`]). The 3D fold then walks what it joins
//!   across planes (`super::moving`): paper off Π that holds it refuses it
//!   (`fold_paper_held`), and a tuck that would carry paper off Π is refused
//!   (`tuck_needs_flat_landing`). For a fold that stands set to flat, which
//!   lands its movers in another plane, Π's own closure moves, as the fold
//!   folds on top (`super::placements`).
//! - **Where it lands** is the 3D fold's split, turn and landing up to the
//!   order of the plane the movers land in ([`PlanePrepared`],
//!   `land::Split::open`): that plane's layer-order problem, with every pair
//!   the parent's order carries into it fixed.
//! - **The order** is flat paper's: the block placed against the target and
//!   against every layer that meets it, read strictly and then locally, and
//!   completed. One order lands, several are a choice, as on flat paper, and
//!   a stored choice replays. Each order lands through the 3D landing
//!   (`land::Split::land_ordered`) and the motion check, each way its hinges
//!   ended.
//! - **Refusals** are flat paper's where flat paper's tuck says them, with
//!   its fixes. A landing that the 3D gate or the motion refuses keeps its
//!   refusal; one refused for an order the paper does not take
//!   ([`order_refused`]) is a tuck no order fits (`tuck_infeasible`, naming
//!   the conflict's faces). Both offer the targets whose tuck lands. A
//!   block that hinges on a crease already folded flat, which the turn
//!   takes on past flat, is completed all the same, that crease unfolded
//!   as flat paper's tuck toggles it: a target no order fits is flat
//!   paper's `tuck_infeasible`, and every order the completion gives is
//!   refused as the hinge folding past flat (`folds_past_flat`).
//!
//! On a flat parent read in 3D, Π holds every face and nothing leaves it,
//! so each step is flat paper's, and a tuck lands flat paper's state.

use std::collections::BTreeSet;
use std::sync::Arc;

use oristudio_cp::folding3d::Fold3dRefusal;
use oristudio_geometry::convex;
use oristudio_layer_order::{ConstraintProblem, LayerOrder};

use crate::complete::{
    self, ChoiceCount, CompletionLimits, CompletionRefusal, Completions, FixedKind, FixedPair,
};
use crate::compound::tuck::{
    Placed, Replay, Tuck, TuckChoices, TuckFailed, TuckPaper, TuckPrepared, lands_against,
    tuck_moving, tuck_placed,
};
use crate::compound::{decided, first};
use crate::fold::ResolvedSeed;
use crate::fold::closure::{self, Analysis};
use crate::fold::layers::Layers;
use crate::fold::line::{self, Axis};
use crate::pattern::{Face, FaceId, Letter, VertexId};
use crate::refusal::{Fix, FoldRefusal};
use crate::view::Direction;
use crate::witness::{Broken, WitnessOrder};

use super::super::refusal::{SpatialRefusal, SpatialRefused};
use super::super::{SpatialParts, SpatialState};
use super::land::{Landed, Open, Plan, Split, Swept, Turned};
use super::moving::{self, Grows};
use super::parent::Parent;
use super::sweep::Way;
use super::turn::TurnLine;
use super::{
    Failed, FoldParent, Moves, SpatialFold, SpatialFolded, internal, stopped_back, stopped_forward,
};

type Point = [f64; 2];

/// A tuck in Π on a 3D parent (see the module docs): the paper flat
/// paper's tuck reads, Π's layers, and the fold that tucks, landing on top
/// at a full turn.
pub(super) struct PlaneTuck<'p, 'a, L> {
    parent: &'p Parent<'a>,
    plane: usize,
    layers: &'p L,
    op: SpatialFold,
    /// Whether the fold turns its paper toward Π's up.
    toward_up: bool,
}

impl<'p, 'a, L: Layers> PlaneTuck<'p, 'a, L> {
    /// The tuck of `op` (on top, at a full turn) in plane `plane` of
    /// `parent`, whose layers are `layers`, and its line, moving side and
    /// seed there: refused as flat paper's tuck refuses those
    /// (`State::tuck`), its line read strictly (a near miss anywhere on Π's
    /// paper).
    pub(super) fn new(
        parent: &'p Parent<'a>,
        plane: usize,
        layers: &'p L,
        op: &SpatialFold,
    ) -> Result<(PlaneTuck<'p, 'a, L>, Tuck), SpatialRefused> {
        let reference = layers.face_named(op.on)?;
        let front_up = parent
            .front_up(reference)
            .ok_or_else(|| internal("the reference face is not in its plane".to_string()))?;
        // Valley on the reference face's front is toward Π's up iff that
        // front looks up.
        let toward_up = (op.letter == Letter::Valley) == front_up;
        let direction = if toward_up {
            Direction::Valley
        } else {
            Direction::Mountain
        };
        let images: Vec<Option<Point>> = (0..parent.parts.vertices.len())
            .map(|v| layers.vertex_image(VertexId(v as u32)))
            .collect();
        let classified = line::classify_in_plane_strictly(&images, Axis::new(&op.line, op.side))?;
        let tuck = Tuck::new(layers, classified, direction, &ResolvedSeed::from(&op.seed))?;
        let paper = PlaneTuck {
            parent,
            plane,
            layers,
            op: op.clone(),
            toward_up,
        };
        Ok((paper, tuck))
    }

    /// What the tuck of Π's moving faces `moving` moves, as a fold reports
    /// it ([`Moves`]): what they drag along across planes (`super::moving`),
    /// taken as they are. Refused where paper off Π holds them
    /// (`fold_paper_held`), where everything would move (`nothing_stays`),
    /// and where they carry paper off Π (`tuck_needs_flat_landing`).
    pub(super) fn moves(&self, tuck: &Tuck, moving: &[bool]) -> Result<Moves, SpatialRefused> {
        let frame = self
            .parent
            .frame(self.plane)
            .ok_or_else(|| internal(format!("plane {} has no frame", self.plane)))?;
        let turn = TurnLine::new(&frame, &tuck.classified.axis, self.toward_up, self.op.turn)?;
        let on_axis = moving::on_axis(self.parent, &tuck.classified.classes, &turn);
        let mut held = Held {
            moving: moving.to_vec(),
            tuck,
        };
        let whole = moving::moving_set(self.parent, self.plane, &mut held, &on_axis, &turn)?;
        let analysis = analysis_of(self.layers, tuck, moving);
        if let Some(refused) =
            closure::nothing_stays(&whole, &analysis.has_stationary, &analysis.flaps)
        {
            return Err(refused.into());
        }
        if (0..whole.len()).any(|f| whole[f] && !moving[f]) {
            return Err(SpatialRefusal::TuckNeedsFlatLanding.into());
        }
        Ok(Moves {
            analysis,
            moving: whole,
            on_axis,
            turn,
        })
    }
}

impl<'p, 'a, L: Layers> TuckPaper for PlaneTuck<'p, 'a, L> {
    type Layers = L;
    type Prepared = PlanePrepared<'p, 'a>;

    fn layers(&self) -> &L {
        self.layers
    }

    fn check_moving(&self, tuck: &Tuck, moving: &[bool]) -> Result<(), Failed> {
        self.moves(tuck, moving).map(|_| ()).map_err(Failed::from)
    }

    fn prepare(&self, tuck: &Tuck, moving: &[bool]) -> Result<PlanePrepared<'p, 'a>, Failed> {
        let moves = self.moves(tuck, moving)?;
        PlanePrepared::new(self.parent, self.plane, self.plane, &self.op, moves)
    }

    fn no_order_fits(&self, failed: &Failed) -> Option<Vec<FaceId>> {
        let refusal = &failed.refused.refusal;
        order_refused(refusal).then(|| refusal.faces())
    }

    fn offers_targets(&self) -> bool {
        true
    }

    fn verify(
        &self,
        tuck: &Tuck,
        unplaced: &PlanePrepared<'p, 'a>,
        f: usize,
        limits: &CompletionLimits,
    ) -> bool {
        lands_against(self.layers, tuck.under(), unplaced, f, limits)
    }
}

/// Π's moving faces as a tuck's closure left them, for the drag-along: it
/// takes what raised paper drags into Π as it is, since such a tuck is
/// refused anyway.
struct Held<'t> {
    moving: Vec<bool>,
    tuck: &'t Tuck,
}

impl Grows for Held<'_> {
    fn moving(&self) -> &[bool] {
        &self.moving
    }

    fn classes(&self) -> &[i8] {
        &self.tuck.classified.classes
    }

    fn pieces(&self) -> &[Option<Vec<Point>>] {
        &self.tuck.side.pieces
    }

    fn grow(&mut self, seeds: &[usize]) -> Result<(), SpatialRefused> {
        for &f in seeds {
            self.moving[f] = true;
        }
        Ok(())
    }
}

/// The tuck's closure `moving` as the 3D fold's landing reads an analysis:
/// the faces with a vertex on the stationary side, Π's flaps on the moving
/// side, those the seed picked and those the closure added. It has no
/// closed-form tuck: its order is the completion's.
fn analysis_of<L: Layers>(layers: &L, tuck: &Tuck, moving: &[bool]) -> Analysis {
    let classes = &tuck.classified.classes;
    let has_stationary = layers
        .faces()
        .iter()
        .enumerate()
        .map(|(f, face)| layers.contains(f) && face.ring.iter().any(|v| classes[v.index()] == -1))
        .collect();
    let flap_of = &tuck.side.flap_of;
    let mut picked: Vec<usize> = tuck.seed.iter().filter_map(|&f| flap_of[f]).collect();
    picked.sort_unstable();
    picked.dedup();
    let mut added: Vec<usize> = (0..moving.len())
        .filter(|&f| moving[f])
        .filter_map(|f| flap_of[f])
        .filter(|k| picked.binary_search(k).is_err())
        .collect();
    added.sort_unstable();
    added.dedup();
    Analysis {
        classified: tuck.classified.clone(),
        direction: tuck.direction,
        has_stationary,
        moving: moving.to_vec(),
        flaps: tuck.side.flaps.clone(),
        picked,
        added,
        tuck: None,
    }
}

/// Whether a landing's refusal is of the one order the completion gave:
/// the landed state's layer order, a plane's, Edit's forward constraints or
/// chord check, or Edit's letters at a vertex (a tuck takes its letters from
/// its order). Flat paper's tuck refuses a target no order fits as
/// `tuck_infeasible`, naming the faces the conflict traces to
/// (`State::tuck_fold`); its motion, and paper that no order separates, the
/// 3D fold's own, keep their codes.
pub(super) fn order_refused(refusal: &SpatialRefusal) -> bool {
    matches!(
        refusal,
        SpatialRefusal::Flat(FoldRefusal::LayerOrder { .. } | FoldRefusal::NoOrder { .. })
            | SpatialRefusal::Plane {
                refusal: FoldRefusal::LayerOrder { .. },
                ..
            }
            | SpatialRefusal::OrderMissingPairs { .. }
            | SpatialRefusal::Interleaving { .. }
            | SpatialRefusal::Seed { .. }
            | SpatialRefusal::Edit {
                refusal: Fold3dRefusal::FlatFoldability { .. }
                    | Fold3dRefusal::VertexClosure { .. },
                ..
            }
    )
}

/// A tuck's block landed by the 3D fold up to the order of the plane its
/// movers land in (see the module docs), with what the completion fixes
/// there: the parent's pairs carried, then the placements. Pairs are fixed
/// toward that plane's up as landed.
#[derive(Clone)]
pub(super) struct PlanePrepared<'p, 'a> {
    landing: Arc<Opened<'p, 'a>>,
    fixed: Vec<FixedPair>,
    /// Where `fixed`'s placements start.
    placed: usize,
}

/// What a [`PlanePrepared`] lands each order of: the fold and its split,
/// turned, and its landing up to the order.
struct Opened<'p, 'a> {
    parent: &'p Parent<'a>,
    plane: usize,
    /// The parent's plane the tuck's sides are read toward
    /// (`land::Plan::tuck_plane`).
    tuck_plane: usize,
    op: SpatialFold,
    moves: Moves,
    split: Split,
    /// The hinges' room the way the turn goes.
    extent: u32,
    /// A crease folded flat that the turn takes on past flat, turned
    /// unfolded for the completion (`land::Split::turn_completing`): the
    /// refusal every order meets as it lands. That hinge leaves no room
    /// (`extent` is 0), so the motion meets no paper short of the limit:
    /// the refusal is the hinge's own.
    past_flat: Option<SpatialRefused>,
    child: SpatialParts,
    turned: Turned,
    open: Open,
    /// Per landed position: block 0 for a face that moved.
    blocks: Vec<Option<usize>>,
    /// The landed faces that moved: where an order can change.
    focus: BTreeSet<FaceId>,
}

impl<'p, 'a> PlanePrepared<'p, 'a> {
    /// The fold `op` of what `moves` says, in plane `plane` of `parent`,
    /// its tuck's sides read toward the parent's plane `tuck_plane`: split,
    /// its hinges turned, landed up to the order (`land::Split::open`). A
    /// turn past the hinges' own limit is refused where the motion meets
    /// paper there, as the fold refuses it; but a crease folded flat that
    /// the turn takes on past flat lands unfolded, as flat paper's tuck
    /// toggles it, so that the completion says first whether any order
    /// fits, and every order it gives is refused as it lands.
    pub(super) fn new(
        parent: &'p Parent<'a>,
        plane: usize,
        tuck_plane: usize,
        op: &SpatialFold,
        moves: Moves,
    ) -> Result<PlanePrepared<'p, 'a>, Failed> {
        let plan = Plan {
            parent,
            plane,
            tuck_plane,
            analysis: &moves.analysis,
            moving: &moves.moving,
            on_axis: &moves.on_axis,
            turn: &moves.turn,
            op,
        };
        let split = Split::new(&plan)?;
        if tuck_plane != plane && split.landing_plane(parent, op.turn) != Some(tuck_plane) {
            return Err(SpatialRefused::from(SpatialRefusal::TuckNeedsFlatLanding).into());
        }
        let room = split.room(Way::Forward);
        let (child, turned, past_flat) = match split.turn_completing(op.turn) {
            Ok(turned) => turned,
            Err(refused) => {
                if let (SpatialRefusal::FoldsPastFlat { .. }, Ok(extent)) =
                    (&refused.refusal, &room)
                    && let Some(stop) = split.stop_at_limit(&plan, *extent)?
                {
                    return Err(Failed::stopped(&stop));
                }
                return Err(refused.into());
            }
        };
        let extent = room?;
        let open = split.open(&plan, child.clone(), &turned)?;
        let blocks: Vec<Option<usize>> = open.moving.iter().map(|&m| m.then_some(0)).collect();
        let focus: BTreeSet<FaceId> = open
            .faces
            .iter()
            .zip(&open.moving)
            .filter(|(_, moved)| **moved)
            .map(|(face, _)| face.id)
            .collect();
        let problem = open.problem();
        let fixed: Vec<FixedPair> = open
            .carried
            .iter()
            .filter(|&&[upper, lower]| problem.is_variable(upper, lower))
            .map(|&[upper, lower]| FixedPair {
                upper,
                lower,
                kind: FixedKind::Carried,
            })
            .collect();
        let placed = fixed.len();
        Ok(PlanePrepared {
            landing: Arc::new(Opened {
                parent,
                plane,
                tuck_plane,
                op: op.clone(),
                moves,
                split,
                extent,
                past_flat,
                child,
                turned,
                open,
                blocks,
                focus,
            }),
            fixed,
            placed,
        })
    }

    /// Pairs `[upper, lower]` toward the up of the parent's plane the tuck
    /// reads its sides toward, as seeds toward the landed plane's up, less
    /// those of faces that do not overlap.
    fn seeds(&self, pairs: Vec<[FaceId; 2]>) -> Vec<FixedPair> {
        let open = &self.landing.open;
        let problem = open.problem();
        pairs
            .into_iter()
            .map(|[upper, lower]| {
                if open.same_up {
                    [upper, lower]
                } else {
                    [lower, upper]
                }
            })
            .filter(|&[upper, lower]| problem.is_variable(upper, lower))
            .map(|[upper, lower]| FixedPair {
                upper,
                lower,
                kind: FixedKind::Seed,
            })
            .collect()
    }

    /// Every order `fixed` allows, searched around the faces that moved, as
    /// flat paper's compound fold searches (every other pair is carried).
    fn complete(
        &self,
        fixed: &[FixedPair],
        limits: &CompletionLimits,
    ) -> Result<Completions, CompletionRefusal> {
        let open = &self.landing.open;
        complete::complete_around(
            open.view(),
            open.problem(),
            fixed,
            &self.landing.focus,
            limits,
        )
    }

    /// The landed faces of the plane the movers land in, each with its
    /// witness and whether it shows its front to that plane's up, in id
    /// order: what a stored choice names them by.
    fn witnesses(&self) -> Vec<(FaceId, Point, bool)> {
        let open = &self.landing.open;
        (0..open.faces.len())
            .filter_map(|a| {
                Some((
                    open.faces[a].id,
                    convex::centroid(&open.sheet_polygon(a))?,
                    open.front_up[a]?,
                ))
            })
            .collect()
    }
}

impl Opened<'_, '_> {
    fn plan(&self) -> Plan<'_, '_> {
        Plan {
            parent: self.parent,
            plane: self.plane,
            tuck_plane: self.tuck_plane,
            analysis: &self.moves.analysis,
            moving: &self.moves.moving,
            on_axis: &self.moves.on_axis,
            turn: &self.moves.turn,
            op: &self.op,
        }
    }

    /// The fold landed in `order`, then the motion check each way its
    /// hinges ended (plan, "A full fold's letter comes from the order"): a
    /// tuck lands first. A hinge the turn takes past flat refuses every
    /// order.
    fn land(&self, order: &LayerOrder) -> Result<Landed, Failed> {
        if let Some(refused) = &self.past_flat {
            return Err(refused.clone().into());
        }
        let plan = self.plan();
        let landed =
            self.split
                .land_ordered(&plan, self.child.clone(), self.turned.clone(), order)?;
        if landed.swept != Swept::Back {
            stopped_forward(&self.split, &plan, self.extent, self.op.turn)?;
        }
        if landed.swept != Swept::Forward {
            stopped_back(&self.split, &plan, landed.back)?;
        }
        Ok(landed)
    }
}

impl TuckPrepared for PlanePrepared<'_, '_> {
    type Folded = Landed;
    type Refusal = Failed;

    fn landed_faces(&self) -> &[Face] {
        &self.landing.open.faces
    }

    fn landed_images(&self) -> &[Vec<Point>] {
        &self.landing.open.images
    }

    fn landed_blocks(&self) -> &[Option<usize>] {
        &self.landing.blocks
    }

    fn order_problem(&self) -> &ConstraintProblem {
        self.landing.open.problem()
    }

    fn add_placements(&mut self, pairs: Vec<[FaceId; 2]>) {
        let seeds = self.seeds(pairs);
        self.fixed.extend(seeds);
    }

    fn lands_placed_by(&self, pairs: Vec<[FaceId; 2]>, limits: &CompletionLimits) -> Option<bool> {
        let mut fixed = self.fixed[..self.placed].to_vec();
        fixed.extend(self.seeds(pairs));
        decided(self.complete(&fixed, &first(limits)))
    }

    fn first_landing(&self, limits: &CompletionLimits) -> Option<bool> {
        decided(self.complete(&self.fixed, &first(limits)))
    }

    fn all_orders(&self, limits: &CompletionLimits) -> Result<Completions, CompletionRefusal> {
        self.complete(&self.fixed, limits)
    }

    /// As flat paper replays one (`Unordered::replay`): its witnesses
    /// resolved on the landed faces, its pairs fixed as seeds, exactly one
    /// order, landed.
    fn replay_stored(
        &self,
        stored: &WitnessOrder,
        limits: &CompletionLimits,
    ) -> Result<Landed, Replay<Failed>> {
        let open = &self.landing.open;
        let order = stored
            .replayed_order(
                |p| open.face_at(p),
                |f| open.position(f).and_then(|a| open.front_up[a]),
                &self.fixed,
                |all| self.complete(all, limits),
            )
            .map_err(Replay::Broken)?;
        self.land_order(order).map_err(Replay::Refused)
    }

    fn land_order(&self, order: LayerOrder) -> Result<Landed, Failed> {
        self.landing.land(&order)
    }

    fn refused_landing(&self) -> Option<Failed> {
        self.landing.past_flat.clone().map(Failed::from)
    }
}

/// Where a tuck on a 3D parent got to.
pub(super) enum Tucked<'p, 'a> {
    /// One order landed, with the stored choice it replayed, if any.
    Landed(Box<Landed>, Option<WitnessOrder>),
    /// The orders the completion leaves, to choose from, each landed by the
    /// placed block.
    Choose(Box<PlanePrepared<'p, 'a>>, Completions),
}

/// Why a tuck on a 3D parent did not land.
pub(super) enum Untucked {
    /// Refused, with its fixes.
    Refused(SpatialRefused),
    /// The 3D fold refused its landing: the refusal before the fold's own
    /// fixes, and the targets that take the tuck.
    Fold {
        failed: Box<Failed>,
        targets: Vec<Fix>,
    },
    /// A stored choice no longer resolves.
    Broken(Broken),
}

/// The tuck of `op` (on top, at a full turn) in Π, plane `plane` of
/// `parent`, whose layers are `layers`, against the face at the sheet point
/// `at`, with its stored `choices` (see the module docs): flat paper's
/// tuck on the plane view. A target off Π is `not_in_plane`. `diagnose`
/// offers the targets that take the tuck with a refusal; search trials do
/// not.
#[allow(clippy::too_many_arguments)]
pub(super) fn tuck_in_plane<'p, 'a, L: Layers>(
    parent: &'p Parent<'a>,
    plane: usize,
    layers: &'p L,
    op: &SpatialFold,
    at: Point,
    choices: &TuckChoices,
    limits: &CompletionLimits,
    diagnose: bool,
) -> Result<Tucked<'p, 'a>, Untucked> {
    let (paper, tuck) = PlaneTuck::new(parent, plane, layers, op).map_err(Untucked::Refused)?;
    let target = layers
        .face_named(at)
        .map_err(|refusal| Untucked::Refused(refusal.into()))?;
    match tuck_placed(&paper, &tuck, &[target], choices, limits, diagnose) {
        Ok((_, Placed::Unique(landed))) => Ok(Tucked::Landed(Box::new(landed), None)),
        Ok((_, Placed::Replayed(landed, stored))) => {
            Ok(Tucked::Landed(Box::new(landed), Some(stored)))
        }
        Ok((_, Placed::Choose(prepared, completions))) => Ok(Tucked::Choose(prepared, completions)),
        Err(TuckFailed::Refused(refused)) => Err(Untucked::Refused(refused.into())),
        Err(TuckFailed::Landing { refusal, fixes }) => Err(Untucked::Fold {
            failed: Box::new(refusal),
            targets: fixes,
        }),
        Err(TuckFailed::Broken(broken)) => Err(Untucked::Broken(broken)),
    }
}

/// What the tuck of `op` in Π against the face at `at` moves, before it
/// lands (a tool's preview): flat paper's `State::analyse_tuck_fold` on the
/// plane view, refused as [`tuck_in_plane`] refuses before it lands, and
/// at a target the block lands nowhere on (`tuck_infeasible`, without the
/// targets the tuck offers instead, as flat paper's analysis leaves them
/// out).
pub(super) fn tuck_in_plane_moves<L: Layers>(
    parent: &Parent<'_>,
    plane: usize,
    layers: &L,
    op: &SpatialFold,
    at: Point,
) -> Result<Moves, SpatialRefused> {
    let (paper, tuck) = PlaneTuck::new(parent, plane, layers, op)?;
    let target = layers.face_named(at)?;
    let moving = tuck_moving(&paper, &tuck, &[target], &CompletionLimits::default())?;
    let moves = paper.moves(&tuck, &moving)?;
    if !tuck.lands_on(layers, &moving, target) {
        return Err(FoldRefusal::TuckInfeasible {
            target: layers.faces()[target].id,
            placement: tuck.placement(),
            faces: Vec::new(),
        }
        .into());
    }
    Ok(moves)
}

/// A tuck on a 3D parent whose completion leaves more than one order (plan
/// D4), as flat paper's `TuckChoice` is: picked by its stored order, which
/// lands as the step that stores it replays.
#[derive(Debug, Clone)]
pub struct SpatialTuckChoice {
    parent: SpatialState,
    /// The fold tucked, landing on top.
    op: SpatialFold,
    /// The target, a sheet point.
    at: Point,
    completions: Completions,
    /// The landed faces of the plane the movers land in, each with its
    /// witness and whether it shows its front to that plane's up, in id
    /// order.
    witnesses: Vec<(FaceId, Point, bool)>,
}

/// A tuck on a 3D parent, landed: the fold, and what its step stores, the
/// order chosen among several (none when its completion left one).
#[derive(Debug, Clone)]
pub struct SpatialTuckFolded {
    pub folded: SpatialFolded,
    pub stored: Option<WitnessOrder>,
}

/// Where a tuck on a 3D parent got to.
#[derive(Debug, Clone)]
pub enum SpatialTuckOutcome {
    Landed(Box<SpatialTuckFolded>),
    /// More than one order fits: pick one.
    ChooseOrder(Box<SpatialTuckChoice>),
}

impl SpatialTuckOutcome {
    /// The fold landed; none for a choice still to make.
    pub fn landed(self) -> Option<SpatialFolded> {
        match self {
            SpatialTuckOutcome::Landed(folded) => Some(folded.folded),
            SpatialTuckOutcome::ChooseOrder(_) => None,
        }
    }
}

/// Why a stored tucked landing on a 3D parent did not land again.
#[derive(Debug, Clone, PartialEq)]
pub enum SpatialTuckRefused {
    /// Refused as a new one would be.
    Refused(SpatialRefused),
    /// Its stored order no longer resolves (plan D6): the step, and its
    /// subtree, are broken.
    Broken(Broken),
}

impl From<SpatialRefused> for SpatialTuckRefused {
    fn from(refused: SpatialRefused) -> SpatialTuckRefused {
        SpatialTuckRefused::Refused(refused)
    }
}

impl SpatialTuckChoice {
    /// The choice the placed block `prepared` leaves among `completions`,
    /// of the tuck of `op` (on top) against the face at `at` on `parent`.
    pub(super) fn new(
        parent: &SpatialState,
        op: &SpatialFold,
        at: Point,
        prepared: &PlanePrepared<'_, '_>,
        completions: Completions,
    ) -> SpatialTuckChoice {
        SpatialTuckChoice {
            parent: parent.clone(),
            op: op.clone(),
            at,
            completions,
            witnesses: prepared.witnesses(),
        }
    }

    /// Every order there is to choose from, per independent component.
    pub fn completions(&self) -> &Completions {
        &self.completions
    }

    /// The true ‹ n of m ›.
    pub fn count(&self) -> ChoiceCount {
        self.completions.count()
    }

    /// What the step stores for the order `choice` names (one listed order
    /// per component): the pairs it decides beyond the forced ones, keyed by
    /// witnesses.
    pub fn stored(&self, choice: &[usize]) -> Result<WitnessOrder, SpatialRefused> {
        let pairs =
            self.completions
                .chosen_pairs(choice)
                .ok_or_else(|| FoldRefusal::NoSuchChoice {
                    choice: choice.to_vec(),
                })?;
        let named = |f: FaceId| {
            self.witnesses
                .binary_search_by_key(&f, |&(id, ..)| id)
                .ok()
                .map(|k| self.witnesses[k])
        };
        WitnessOrder::new(
            &pairs,
            |f| named(f).map(|(_, at, _)| at),
            |f| named(f).map(|(.., front_up)| front_up),
        )
        .ok_or_else(|| internal("a chosen pair names a face with no witness".to_string()))
    }

    /// Land the order `choice` names: its stored order replayed
    /// ([`super::fold_against_stored`]), so a pick lands as the step that
    /// stores it.
    pub fn pick(&self, choice: &[usize]) -> Result<SpatialTuckFolded, SpatialRefused> {
        let (landed, stored) = self.pick_landed(choice, true)?;
        Ok(SpatialTuckFolded {
            folded: landed.folded,
            stored: Some(stored),
        })
    }

    /// [`SpatialTuckChoice::pick`], with which way its hinges ended; a
    /// refusal with its fixes when `diagnose` says so (the order chooser's
    /// picks read none).
    pub(super) fn pick_landed(
        &self,
        choice: &[usize],
        diagnose: bool,
    ) -> Result<(Box<Landed>, WitnessOrder), SpatialRefused> {
        let stored = self.stored(choice)?;
        let choices = TuckChoices {
            order: Some(stored.clone()),
        };
        match super::placements::against(&self.parent, &self.op, self.at, &choices, diagnose) {
            Ok(super::placements::Against::Landed(landed, _)) => Ok((landed, stored)),
            Ok(super::placements::Against::Choose(_)) => {
                Err(internal("a picked order left a choice".to_string()))
            }
            Err(SpatialTuckRefused::Refused(refused)) => Err(refused),
            Err(SpatialTuckRefused::Broken(broken)) => {
                Err(internal(format!("a picked order did not replay: {broken}")))
            }
        }
    }
}

/// The refusal of a tuck on the 3D `parent` whose landing the 3D fold
/// refused: its own refusal with the fold's fixes for `tucked`, the fold as
/// the plain fold would tuck it (`FoldParent::with_fixes`), and `targets`,
/// the other targets that take the tuck.
pub(super) fn fold_refused(
    parent: &SpatialState,
    tucked: &SpatialFold,
    failed: Failed,
    targets: Vec<Fix>,
) -> SpatialRefused {
    let mut refused = FoldParent::Spatial(parent).with_fixes(tucked, failed);
    refused.fixes.extend(targets);
    refused
}
