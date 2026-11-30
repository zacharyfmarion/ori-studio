//! The order chooser on a 3D parent (`implementation-plans/fold-3d-folds.md`,
//! "Tucks and the order chooser", "Landing and ordering"; D6): the plain
//! fold's placement search (`crate::fold::placements`, "Find more orders")
//! for a 3D fold whose movers all land flat in one plane, on that plane's
//! view: Π at a full turn, or the plane a fold that stands set to flat
//! lands its movers in.
//!
//! - **Nothing to choose** when the fold as asked carries paper off Π, or
//!   short of a full turn unless every mover lands flat in another plane:
//!   such a fold has one order ([`SpatialPlacementSearch::is_single`]).
//! - **A fold that stands set to flat** (a crease standing at ρ set to
//!   ±180°, a turn of 180° ∓ ρ) lands its flap flat in the plane of the paper
//!   its hinge holds still, not in Π: every mover in Π, every hinge ending
//!   folded flat beside paper of one plane (`super::landing_plane`). Its
//!   placements are offered as a flat parent offers the same crease's at a
//!   full turn (#676): the outer landing, then a tuck against each face of
//!   that plane the flap lands on, read with its whole flat layer there, on
//!   the side the flap arrives from (`super::Reading::Landing`: the flap goes
//!   under the target arriving from that plane's up, over it from below).
//!   The motion check judges each the way its hinges ended, as every tuck.
//! - **The selection** is the seed's material-connected flaps in Π, as on
//!   flat paper (`State::placement_scope`): every candidate moves exactly
//!   them. The targets are the faces of the landing plane that stay and
//!   that those flaps land on (reflected across ℓ in Π; turned about ℓ into
//!   the plane a fold that stands lands in), each named by a sheet point
//!   inside it.
//! - **The candidates.** The outer landing first: the fold as asked, its
//!   placement too, under the closure that refuses to add flaps, as on flat
//!   paper, so it is the fold a stored `outer` lands and its refusal and fix
//!   are the ones a search that finds nothing answers. Then, target by
//!   target, the tuck against it through the 3D fold's tuck branch
//!   (`land`): the plain fold's [`Placement::Under`] for a fold toward Π's
//!   up and [`Placement::Over`] away from it, the compound tuck's reading of
//!   the direction (a valley tuck goes under its target). A candidate is
//!   kept when it moves exactly the selection, its hinges end the way its
//!   turn goes (a tuck can land the other letter's state, which is not an
//!   order of this fold: the flat search's `matches_direction`), and its
//!   state is new (a fold asked with a tuck's placement lands that tuck as
//!   its outer order, and the same tuck at its target is no second order).
//! - **One target a tuck, and no completion.** The tuck branch places the
//!   block against one face in closed form, so a candidate's landing names
//!   one target and it has no completion. Sets of targets, and the orders a
//!   completion leaves free, are the compound tuck's, on flat paper only.
//! - **A target is its layer.** The chooser's tuck reads a target as the
//!   compound tuck does on flat paper: the face with its whole flat layer in
//!   Π (the faces joined to it across unfolded creases, never through the
//!   seed's flaps; `crate::fold::section::tuck_target_layers`, one function
//!   for both), every face of it over the block with the faces above them,
//!   for a tuck under. So where a precrease splits the target's layer under
//!   the block, the layer stays whole above it and the tuck is offered, as
//!   on flat paper. A fold asked with a tuck's placement reads its target as
//!   one face, as the plain fold does on flat paper, which keeps the 3D path
//!   at a full turn from a flat parent the flat kernel's.
//!
//! [`fold_against`] lands a stored tucked landing through the same tuck, so
//! a pick lands as the search offered it. A target picked by hand in the
//! plane the movers land in lands through the same tuck too, whatever its
//! closure moves and whichever way its hinges end; one the search would
//! not offer for want of a tuck (paper the fold moves, paper the block does
//! not reach) is refused as flat paper's tuck refuses it, with the targets
//! that do take the tuck as fixes. It answers none only for more than one
//! target, the compound tuck's.
//!
//! The prologue of [`selection_of`] repeats the first two steps of the
//! fold's own `moves` (the reference face's side, the line in Π, Π's moving
//! side and the seed): the search needs the seed's flaps before rule (ii)
//! grows them, which `moves` does not keep.

use oristudio_cp::folding3d::Fold3dRefusal;
use oristudio_geometry::convex;

use crate::complete::{ChoiceCount, CompletionLimits};
use crate::compound::tuck::TuckSide;
use crate::fold::closure::{self, MovingSide};
use crate::fold::layers::Layers;
use crate::fold::line::{self, Axis};
use crate::fold::placements::FoldLanding;
use crate::fold::{ClosurePolicy, Placement, ResolvedSeed};
use crate::numerics::TOL;
use crate::pattern::{FaceId, Letter, VertexId, opposite};
use crate::refusal::{Fix, FoldRefusal};
use crate::view::Direction;

use super::super::layers::PlaneLayers;
use super::super::refusal::{SpatialRefusal, SpatialRefused};
use super::super::{Normalised, SpatialState};
use super::land::{Landed, Swept};
use super::parent::Parent;
use super::{
    Failed, FoldParent, Moves, Reading, SpatialFold, SpatialFolded, arrives_under, fold_reading,
    internal, landing_plane, moves, moves_reading, plane_at,
};

type Point = [f64; 2];

/// One order the search offers: where the moving paper lands, what moves
/// and the fold landed.
#[derive(Debug, Clone)]
pub struct SpatialPlacement {
    /// Outer, or tucked against one target.
    pub landing: FoldLanding,
    /// The parent's faces that move, in id order, as the landed fold reports
    /// them: the selection.
    pub moving: Vec<FaceId>,
    /// The fold landed at this landing: its state and report.
    pub folded: SpatialFolded,
}

/// The placement search on a 3D parent (see the module docs), extended in
/// bounded batches. Candidate indices never change: duplicates are
/// discarded before appending, and found results persist.
#[derive(Debug)]
pub struct SpatialPlacementSearch {
    parent: SpatialState,
    /// The fold as asked: its outer landing.
    op: SpatialFold,
    /// Nothing to choose: one order.
    single: bool,
    scope: Option<Scope>,
    /// The next target to try.
    next: usize,
    candidates: Vec<SpatialPlacement>,
    refusal: Option<SpatialRefused>,
}

/// What the search is over: the selection on Π's layers, the targets on
/// the landing plane's.
#[derive(Debug, Clone)]
struct Scope {
    /// The seed's material-connected flaps, in id order.
    moving: Vec<FaceId>,
    /// Per target: its face position and a sheet point inside it.
    targets: Vec<(usize, Point)>,
    /// Whether the fold turns its paper toward Π's up: which way a tuck in
    /// Π goes about its target.
    toward_up: bool,
    /// The parent's plane the targets lie in, for a fold that stands set to
    /// flat, which lands its movers there; none for a tuck in Π.
    landing: Option<usize>,
}

impl SpatialPlacementSearch {
    /// The search for `op` on the 3D `parent`: the outer landing tried (`op`
    /// as asked, its placement too, as the flat search keeps it), the
    /// targets listed.
    pub fn new(parent: &SpatialState, op: &SpatialFold) -> SpatialPlacementSearch {
        let mut search = SpatialPlacementSearch {
            parent: parent.clone(),
            op: op.clone(),
            single: false,
            scope: None,
            next: 0,
            candidates: Vec::new(),
            refusal: None,
        };
        let full = search.op.turn.is_full();
        let (plane, layers) = match plane_at(parent, search.op.on) {
            Ok(found) => found,
            Err(refused) => {
                if full {
                    search.refusal = Some(refused);
                } else {
                    search.single = true;
                }
                return search;
            }
        };
        let located = Parent::spatial(parent);
        // Short of a full turn the fold has one order (plan, "Setting the
        // angle"), unless it lands every mover flat in another plane: a fold
        // that stands set to flat.
        let landing = if full {
            None
        } else {
            let Some(landing) = landing_plane(&located, plane, &layers, &search.op) else {
                search.single = true;
                return search;
            };
            Some(landing)
        };
        let scope = match landing {
            None => scope_of(&located, &layers, &search.op),
            Some(landing) => landing_scope_of(&located, plane, &layers, &search.op, landing),
        };
        let scope = match scope {
            Ok(scope) => scope,
            Err(refused) => {
                search.refusal = Some(refused);
                return search;
            }
        };
        // The fold as asked carries paper off Π: its movers do not all land
        // in Π, so there is no placement to search.
        if let Ok(asked) = moves(&located, plane, &layers, &search.op)
            && (0..asked.moving.len()).any(|f| asked.moving[f] && !asked.analysis.moving[f])
        {
            search.single = true;
            return search;
        }
        // The outer landing, under the closure that refuses to add flaps: a
        // tuck can still land the selection when it does.
        let outer = SpatialFold {
            closure: ClosurePolicy::Refuse,
            ..search.op.clone()
        };
        match super::fold_on(&located, plane, &layers, &outer) {
            Ok(landed) => insert(&mut search.candidates, &scope, FoldLanding::Outer, landed),
            Err(failed) => {
                search.refusal = Some(FoldParent::Spatial(parent).with_fixes(&outer, failed));
            }
        }
        search.scope = Some(scope);
        search
    }

    /// Whether the fold has nothing to choose: carrying paper off Π, or
    /// short of a full turn without landing every mover flat in another
    /// plane. Its one order is the fold as asked.
    pub fn is_single(&self) -> bool {
        self.single
    }

    /// The orders found so far, distinct, the outer landing first when it
    /// lands. An index never changes as the search goes on.
    pub fn candidates(&self) -> &[SpatialPlacement] {
        &self.candidates
    }

    /// Why the outer landing was refused, or why nothing could be searched.
    pub fn refusal(&self) -> Option<&SpatialRefused> {
        self.refusal.as_ref()
    }

    /// The orders found so far; exact once every target was tried.
    pub fn count(&self) -> ChoiceCount {
        ChoiceCount {
            orders: self.candidates.len() as u64,
            exact: self.finished(),
        }
    }

    fn finished(&self) -> bool {
        self.scope
            .as_ref()
            .is_none_or(|scope| self.next >= scope.targets.len())
    }

    /// Try up to `attempts` more targets, stopping when `limits` runs out
    /// of time. One target is one 3D fold, which a deadline does not
    /// interrupt.
    pub fn advance(&mut self, limits: &CompletionLimits, attempts: usize) {
        let Some(scope) = &self.scope else {
            return;
        };
        let Ok((plane, layers)) = plane_at(&self.parent, self.op.on) else {
            self.next = scope.targets.len();
            return;
        };
        let located = Parent::spatial(&self.parent);
        for _ in 0..attempts.max(1) {
            if limits.out_of_time() {
                break;
            }
            let Some(&(_, at)) = scope.targets.get(self.next) else {
                break;
            };
            self.next += 1;
            if let Ok(landed) = tuck_at(&located, plane, &layers, &self.op, scope, at) {
                let landing = FoldLanding::Against { targets: vec![at] };
                insert(&mut self.candidates, scope, landing, landed);
            }
        }
    }
}

/// Keep `landed` when it is an order of the search's fold: it moves exactly
/// the selection, its hinges end the way its turn goes, and its state is
/// new.
fn insert(
    candidates: &mut Vec<SpatialPlacement>,
    scope: &Scope,
    landing: FoldLanding,
    landed: Landed,
) {
    if !offered(scope, &landed) {
        return;
    }
    let same = |a: &Normalised, b: &Normalised| match (a, b) {
        (Normalised::Flat { state: a, .. }, Normalised::Flat { state: b, .. }) => {
            a.parts() == b.parts()
        }
        (Normalised::Spatial(a), Normalised::Spatial(b)) => a.parts() == b.parts(),
        _ => false,
    };
    if candidates
        .iter()
        .any(|old| same(&old.folded.state, &landed.folded.state))
    {
        return;
    }
    candidates.push(SpatialPlacement {
        landing,
        moving: landed.folded.report.fold.analysis.moving.clone(),
        folded: landed.folded,
    });
}

/// Whether a landed fold is one the search offers: it moves exactly the
/// selection and its hinges end the way its turn goes.
fn offered(scope: &Scope, landed: &Landed) -> bool {
    landed.swept == Swept::Forward && landed.folded.report.fold.analysis.moving == scope.moving
}

/// The fold `op` (landing outer) tucked against the face of Π at the sheet
/// point `at`: under it for a fold toward Π's up, over it away from it.
fn tucked(op: &SpatialFold, at: Point, toward_up: bool) -> SpatialFold {
    let placement = if toward_up {
        Placement::Under { at }
    } else {
        Placement::Over { at }
    };
    SpatialFold {
        placement,
        ..op.clone()
    }
}

/// The tuck of the search's fold `op` against the target at the sheet
/// point `at`, in Π (`op` tucked there, its target read with its layer) or
/// in the plane a fold that stands set to flat lands in.
fn tuck_at<L: Layers>(
    parent: &Parent<'_>,
    plane: usize,
    layers: &L,
    op: &SpatialFold,
    scope: &Scope,
    at: Point,
) -> Result<Landed, super::Failed> {
    match scope.landing {
        None => fold_reading(
            parent,
            plane,
            layers,
            &tucked(op, at, scope.toward_up),
            Reading::Layer,
        ),
        Some(landing) => fold_reading(
            parent,
            plane,
            layers,
            &on_top(op),
            Reading::Landing { plane: landing, at },
        ),
    }
}

/// The fold `op` landing on top, its placement set aside.
fn on_top(op: &SpatialFold) -> SpatialFold {
    SpatialFold {
        placement: Placement::OnTop,
        ..op.clone()
    }
}

/// The seed's material-connected flaps in Π, before rule (ii) grows them.
struct Selection {
    /// Per face position: whether it is in them.
    selected: Vec<bool>,
    /// Π's moving side.
    side: MovingSide,
    /// ℓ in Π.
    axis: Axis,
    /// Whether the fold turns its paper toward Π's up.
    toward_up: bool,
}

impl Selection {
    /// The selection's face ids, in id order.
    fn moving<L: Layers>(&self, layers: &L) -> Vec<FaceId> {
        (0..self.selected.len())
            .filter(|&f| self.selected[f])
            .map(|f| layers.faces()[f].id)
            .collect()
    }

    /// The selection's moving pieces, in Π's frame.
    fn pieces(&self) -> impl Iterator<Item = &Vec<Point>> {
        (0..self.selected.len())
            .filter(|&f| self.selected[f])
            .filter_map(|f| self.side.pieces[f].as_ref())
    }
}

/// The faces of `layers` outside the selection that one of `landed` (images
/// in those layers' frame, counter-clockwise) overlaps, each with a sheet
/// point inside it.
fn targets_of<L: Layers>(
    layers: &L,
    selected: &[bool],
    landed: &[Vec<Point>],
) -> Vec<(usize, Point)> {
    let images = layers.images();
    (0..layers.faces().len())
        .filter(|&f| {
            layers.contains(f)
                && !selected[f]
                && landed
                    .iter()
                    .any(|image| convex::penetration(image, &images[f]) > TOL)
        })
        .filter_map(|f| Some((f, convex::centroid(&layers.sheet_polygon(f))?)))
        .collect()
}

/// The search's selection and targets for `op` on Π's `layers`, for a fold
/// whose movers land in Π (see the module docs).
fn scope_of<L: Layers>(
    parent: &Parent<'_>,
    layers: &L,
    op: &SpatialFold,
) -> Result<Scope, SpatialRefused> {
    let selection = selection_of(parent, layers, op)?;
    // Where they land: their pieces reflected across ℓ.
    let reflection = selection.axis.reflection();
    let landed: Vec<Vec<Point>> = selection
        .pieces()
        .map(|piece| piece.iter().rev().map(|&p| reflection.apply(p)).collect())
        .collect();
    Ok(Scope {
        moving: selection.moving(layers),
        targets: targets_of(layers, &selection.selected, &landed),
        toward_up: selection.toward_up,
        landing: None,
    })
}

/// The search's selection, on Π's `layers` in the parent's plane `plane`,
/// and its targets in the parent's plane `landing`, which a fold that
/// stands set to flat lands every mover in (`super::landing_plane`): the
/// faces there that its pieces, turned about ℓ by the fold's turn, land on.
fn landing_scope_of<L: Layers>(
    parent: &Parent<'_>,
    plane: usize,
    layers: &L,
    op: &SpatialFold,
    landing: usize,
) -> Result<Scope, SpatialRefused> {
    let op = on_top(op);
    let selection = selection_of(parent, layers, &op)?;
    let turn = moves(parent, plane, layers, &op)?.turn;
    let (Some(from), Some(view)) = (parent.frame(plane), parent.planes.get(landing)) else {
        return Err(internal(format!("plane {plane} or {landing} has no frame")));
    };
    let to = view.frame();
    let rotation = turn.rotation();
    let landed: Vec<Vec<Point>> = selection
        .pieces()
        .map(|piece| {
            let image: Vec<Point> = piece
                .iter()
                .map(|&p| to.to_2d(rotation.apply(from.to_3d(p))))
                .collect();
            convex::normalize(&image)
        })
        .collect();
    let landing_layers = PlaneLayers::new(&parent.parts, parent.topology, view);
    Ok(Scope {
        moving: selection.moving(layers),
        targets: targets_of(&landing_layers, &selection.selected, &landed),
        toward_up: selection.toward_up,
        landing: Some(landing),
    })
}

/// The seed's flaps for `op` on Π's `layers` (see the module docs).
fn selection_of<L: Layers>(
    parent: &Parent<'_>,
    layers: &L,
    op: &SpatialFold,
) -> Result<Selection, SpatialRefused> {
    let reference = layers.face_named(op.on)?;
    let front_up = parent
        .front_up(reference)
        .ok_or_else(|| internal("the reference face is not in its plane".to_string()))?;
    let toward_up = (op.letter == Letter::Valley) == front_up;
    let direction = if toward_up {
        Direction::Valley
    } else {
        Direction::Mountain
    };
    let images: Vec<Option<Point>> = (0..parent.parts.vertices.len())
        .map(|v| layers.vertex_image(VertexId(v as u32)))
        .collect();
    let classified = line::classify_in_plane(&images, Axis::new(&op.line, op.side))?;
    let side = closure::moving_side(layers, &classified)?;
    let seed = closure::resolve_seed(
        layers,
        &side.pieces,
        direction,
        &ResolvedSeed::from(&op.seed),
        &classified.axis,
    )?;
    // The seed's flaps: grown across rule (i)'s creases only.
    let nf = layers.faces().len();
    let mut selected = vec![false; nf];
    let mut stack = seed;
    while let Some(f) = stack.pop() {
        if selected[f] {
            continue;
        }
        selected[f] = true;
        stack.extend(side.adjacent[f].iter().copied());
    }
    Ok(Selection {
        selected,
        side,
        axis: classified.axis,
        toward_up,
    })
}

/// A stored tucked landing on the 3D `parent`, the order chooser's pick or
/// a target picked by hand: the fold `op` (its placement set aside) tucked
/// against the one face at `targets`, through the tuck the search offers
/// ([`SpatialPlacementSearch`]), so a pick lands as offered. The target is
/// a face of the plane every mover lands flat in: Π at a full turn, or the
/// plane a fold that stands set to flat lands its movers in. Short of a
/// full turn otherwise it is no fold (`tuck_needs_full_turn`), and one that
/// carries paper off Π is refused (`tuck_needs_flat_landing`), as on flat
/// paper. A target the search would not offer is refused as flat paper's
/// tuck refuses it ([`hand_picked`]); one the fold refuses comes with the
/// fold's fixes. None for more than one target: sets of targets are the
/// compound tuck's, on flat paper only.
pub fn fold_against(
    parent: &SpatialState,
    op: &SpatialFold,
    targets: &[Point],
) -> Result<Option<SpatialFolded>, SpatialRefused> {
    match against_once(parent, op, targets) {
        Err(mut refused) => {
            // The tuck branch's other direction is the other letter tucked
            // the other way about its target, which is what a step that
            // turns the letter stores: offered only when that lands.
            if refused.fixes.contains(&Fix::OppositeDirection) {
                refused.fixes.retain(|fix| *fix != Fix::OppositeDirection);
                let other = SpatialFold {
                    letter: opposite(op.letter),
                    ..op.clone()
                };
                if matches!(against_once(parent, &other, targets), Ok(Some(_))) {
                    refused.fixes.push(Fix::OppositeDirection);
                }
            }
            Err(refused)
        }
        landed => landed,
    }
}

/// [`fold_against`] with the fold's own fixes as they are.
fn against_once(
    parent: &SpatialState,
    op: &SpatialFold,
    targets: &[Point],
) -> Result<Option<SpatialFolded>, SpatialRefused> {
    let op = on_top(op);
    let landing = tuck_landing(parent, &op)?;
    let [at] = targets[..] else {
        return Ok(None);
    };
    hand_picked(parent, &op, landing, at).map(Some)
}

/// Where the movers of a tuck of `op` (on top) land flat: in Π at a full
/// turn (none), or in the plane a fold that stands set to flat lands them
/// in. Short of a full turn otherwise a tuck is no fold
/// (`tuck_needs_full_turn`).
fn tuck_landing(parent: &SpatialState, op: &SpatialFold) -> Result<Option<usize>, SpatialRefused> {
    if op.turn.is_full() {
        return Ok(None);
    }
    let short = || -> SpatialRefused {
        SpatialRefusal::TuckNeedsFullTurn {
            turn: op.turn.units(),
        }
        .into()
    };
    let (plane, layers) = plane_at(parent, op.on).map_err(|_| short())?;
    let landing = landing_plane(&Parent::spatial(parent), plane, &layers, op);
    landing.map(Some).ok_or_else(short)
}

/// What the tuck of `op` against the face at the sheet point `at` moves,
/// picked by hand, before it lands (a tool's preview): flat paper's
/// `State::analyse_tuck_fold`, read on the plane view. Refused as the tuck
/// is before it lands ([`hand_picked`]): short of a full turn, at a target
/// off the plane or one the fold moves, and at one the block lands nowhere
/// on (`tuck_infeasible`, without the targets the tuck offers instead,
/// which cost a landing each, as flat paper's analysis leaves them out).
/// Π, by its index among the parent's planes, and what moves.
pub(super) fn tuck_moves(
    parent: &SpatialState,
    op: &SpatialFold,
    at: Point,
) -> Result<(usize, Moves), SpatialRefused> {
    let op = on_top(op);
    let landing = tuck_landing(parent, &op)?;
    let (plane, layers) = plane_at(parent, op.on)?;
    let located = Parent::spatial(parent);
    let picked =
        Picked::new(&located, plane, &layers, &op, landing, at).map_err(|failed| failed.refused)?;
    let landed = landed_layers(&located, landing)?;
    if !picked.lands_on(landed.as_ref().unwrap_or(&layers), picked.target) {
        return Err(picked.infeasible(&located, Vec::new()));
    }
    Ok((plane, picked.moved))
}

/// The layers of the parent's plane `landing`, for a tuck whose movers land
/// there; none for one in Π.
fn landed_layers<'p>(
    parent: &'p Parent<'_>,
    landing: Option<usize>,
) -> Result<Option<PlaneLayers<'p>>, SpatialRefused> {
    let Some(landing) = landing else {
        return Ok(None);
    };
    let view = parent
        .planes
        .get(landing)
        .ok_or_else(|| internal(format!("plane {landing} has no view")))?;
    Ok(Some(PlaneLayers::new(&parent.parts, parent.topology, view)))
}

/// The most other targets a refused tuck tries, and offers, as its fixes:
/// flat paper's (`crate::compound::tuck`).
const MAX_FIX_TARGETS_TRIED: usize = 8;
const MAX_FIX_TARGETS: usize = 3;

/// A tuck picked by hand (plan, "Tucks and the order chooser"): the fold
/// `op` (on top) tucked against the face at the sheet point `at` of the
/// plane its movers land in (Π, or `landing` for a fold that stands set to
/// flat), through the 3D fold's tuck branch on that plane's view, as the
/// order chooser tucks it ([`tuck_at`]). A target is refused as flat
/// paper's tuck (`State::tuck_fold`) refuses it, in flat paper's order:
///
/// - a near miss anywhere on Π's paper, `near_miss` (the tuck reads ℓ
///   strictly, `moves_reading`);
/// - at a point in no face, `witness_not_in_face`; on paper off that
///   plane, `not_in_plane` (the plane's `face_named`);
/// - a target (or a face of its layer, as the tuck reads it) that the fold
///   moves, whole or split, `tuck_target_moves`, before the closure says
///   anything else (`nothing_stays`);
/// - one the moving block lands nowhere on, `tuck_infeasible`, naming no
///   conflict;
/// - one whose landing no order fits ([`no_order_fits`]), `tuck_infeasible`
///   naming the faces the conflict traces to.
///
/// Both `tuck_infeasible` refusals offer the other targets of the same
/// block whose tuck lands as fixes (`tuck_target`: flat paper's rule, the
/// faces ordered against the target first, eight tried and three offered),
/// and no other fix, as flat paper's do. A tuck the fold refuses for another
/// reason, its motion's, keeps the fold's own refusal, with its fixes and
/// those other targets. Unlike the chooser, which offers only orders of
/// the selection the fold names, a target picked by hand lands whatever
/// the closure moves with it, and a valley tucked under paper that turns
/// its hinges back lands the mountain fold's state (plan, "A full fold's
/// letter comes from the order"), as flat paper's tuck takes its letters
/// from the order.
///
/// The plane view places the block in closed form, with no completion: a
/// target whose closed-form order fails but which flat paper's completion
/// lands is `tuck_infeasible` here (plan, "Tucks and the order chooser").
fn hand_picked(
    parent: &SpatialState,
    op: &SpatialFold,
    landing: Option<usize>,
    at: Point,
) -> Result<SpatialFolded, SpatialRefused> {
    let (plane, layers) = plane_at(parent, op.on)?;
    let located = Parent::spatial(parent);
    // A tuck in Π takes the fold's fixes; one in another plane, the fixes
    // the flat code gave its closure (the fold's other direction there is
    // no tuck against the same face).
    let fixed = |tuck: &SpatialFold, failed: Failed| match landing {
        None => FoldParent::Spatial(parent).with_fixes(tuck, failed),
        Some(_) => failed.refused,
    };
    let picked = Picked::new(&located, plane, &layers, op, landing, at)
        .map_err(|failed| fixed(&tucked_in_plane(&located, &layers, op, at), failed))?;
    let landed_layers = landed_layers(&located, landing)?;
    // The layers of the plane the movers land in.
    let there = landed_layers.as_ref().unwrap_or(&layers);
    let mut refused = match picked.land(&located, plane, &layers, there) {
        Ok(landed) => return Ok(landed.folded),
        Err(PickFailed::Missed) => picked.infeasible(&located, Vec::new()),
        Err(PickFailed::Fold(failed)) if no_order_fits(&failed.refused.refusal) => {
            picked.infeasible(&located, failed.refused.refusal.faces())
        }
        Err(PickFailed::Fold(failed)) => fixed(&picked.tuck, failed),
    };
    refused
        .fixes
        .extend(picked.other_targets(&located, plane, &layers, there));
    Err(refused)
}

/// Whether a tuck's landing was refused for its order: the one order the
/// plane view's tuck placed its block in is none the paper takes, as the
/// landed state's layer order, a plane's, Edit's forward constraints or
/// chord check, or Edit's letters at a vertex (a tuck takes its letters
/// from its order) read it. Flat paper's tuck searches every order and
/// refuses a target no order fits as `tuck_infeasible`, naming the faces
/// the conflict traces to (`State::tuck_fold`); its motion, and paper that
/// no order separates, the 3D fold's own, keep their codes.
fn no_order_fits(refusal: &SpatialRefusal) -> bool {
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

/// The fold `op` (on top) tucked in Π against the face at `at`: under it
/// for a fold toward Π's up, over it away from it. The letter read on the
/// reference face's front, as the fold reads it, when that face is in Π;
/// toward the up otherwise, for a fold the analysis refuses anyway.
fn tucked_in_plane<L: Layers>(
    parent: &Parent<'_>,
    layers: &L,
    op: &SpatialFold,
    at: Point,
) -> SpatialFold {
    let toward_up = layers
        .face_named(op.on)
        .ok()
        .and_then(|f| parent.front_up(f))
        .is_none_or(|front_up| (op.letter == Letter::Valley) == front_up);
    tucked(op, at, toward_up)
}

/// A hand-picked tuck, read before it lands: the fold asked, how it reads
/// its target, what it moves, the target's position in the plane it lands
/// in, and the moving block as it lands there.
struct Picked {
    /// The fold landed: tucked in Π, or on top with the landing plane's
    /// target ([`Reading::Landing`]).
    tuck: SpatialFold,
    reading: Reading,
    /// The plane the movers land in, for a fold that stands set to flat.
    landing: Option<usize>,
    /// The fold asked (on top), for trying other targets.
    op: SpatialFold,
    target: usize,
    /// What the tuck moves (steps 1 to 3): what its landing moves, and what
    /// a preview of it reports ([`tuck_moves`]).
    moved: Moves,
    /// The moving pieces as they land, in the landing plane's frame,
    /// counter-clockwise.
    block: Vec<Vec<Point>>,
    /// Under the target (toward the landing plane's up), or over it.
    under: bool,
}

/// Why a hand-picked tuck did not land.
enum PickFailed {
    /// The block lands nowhere on the target: flat paper's
    /// `tuck_infeasible`, naming no conflict.
    Missed,
    /// The fold refused it.
    Fold(Failed),
}

impl Picked {
    /// Steps 1 to 3 of the tuck of `op` (on top) against the face at `at`,
    /// with its target checked against what moves: in Π, by the fold's
    /// closure read with the target's layer (`moves_reading`); in another
    /// plane, which every mover must land in, by what the fold carries off
    /// Π, as its landing checks it (`tuck_needs_flat_landing`).
    fn new<L: Layers>(
        parent: &Parent<'_>,
        plane: usize,
        layers: &L,
        op: &SpatialFold,
        landing: Option<usize>,
        at: Point,
    ) -> Result<Picked, Failed> {
        let (tuck, reading) = match landing {
            None => (tucked_in_plane(parent, layers, op, at), Reading::Layer),
            Some(landing) => (on_top(op), Reading::Landing { plane: landing, at }),
        };
        let moved = moves_reading(parent, plane, layers, &tuck, reading)?;
        let classified = &moved.analysis.classified;
        let side = closure::moving_side(layers, classified).map_err(SpatialRefused::from)?;
        let pieces = (0..moved.analysis.moving.len())
            .filter(|&f| moved.analysis.moving[f])
            .filter_map(|f| side.pieces[f].as_ref());
        let (target, block, under) = match landing {
            None => {
                let target = layers.face_named(at).map_err(SpatialRefused::from)?;
                let reflection = classified.axis.reflection();
                let block = pieces
                    .map(|piece| piece.iter().rev().map(|&p| reflection.apply(p)).collect())
                    .collect();
                let under = matches!(tuck.placement, Placement::Under { .. });
                (target, block, under)
            }
            Some(landing) => {
                if (0..moved.moving.len()).any(|f| moved.moving[f] && !moved.analysis.moving[f]) {
                    let carried = SpatialRefusal::TuckNeedsFlatLanding;
                    return Err(SpatialRefused::from(carried).into());
                }
                let (Some(from), Some(view)) = (parent.frame(plane), parent.planes.get(landing))
                else {
                    let missing = format!("plane {plane} or {landing} has no frame");
                    return Err(internal(missing).into());
                };
                let landed = PlaneLayers::new(&parent.parts, parent.topology, view);
                let target = landed.face_named(at).map_err(SpatialRefused::from)?;
                let to = view.frame();
                let rotation = moved.turn.rotation();
                let block = pieces
                    .map(|piece| {
                        let image: Vec<Point> = piece
                            .iter()
                            .map(|&p| to.to_2d(rotation.apply(from.to_3d(p))))
                            .collect();
                        convex::normalize(&image)
                    })
                    .collect();
                let under = arrives_under(parent, landing, &moved.analysis, &moved.turn)?;
                (target, block, under)
            }
        };
        Ok(Picked {
            tuck,
            reading,
            landing,
            op: op.clone(),
            target,
            moved,
            block,
            under,
        })
    }

    /// Whether the moving block lands on the face at position `f` of the
    /// landing plane, whose layers are `landed`: it stays, and some landed
    /// piece overlaps its image by more than the tolerance.
    fn lands_on<M: Layers>(&self, landed: &M, f: usize) -> bool {
        landed.contains(f)
            && !self.moved.moving[f]
            && self
                .block
                .iter()
                .any(|piece| convex::penetration(piece, &landed.images()[f]) > TOL)
    }

    /// Step 4 on: the fold landed, refused first as flat paper's tuck when
    /// the block lands nowhere on the target. `landed` are the landing
    /// plane's layers (Π's `layers` for a tuck in Π).
    fn land<L: Layers, M: Layers>(
        &self,
        parent: &Parent<'_>,
        plane: usize,
        layers: &L,
        landed: &M,
    ) -> Result<Landed, PickFailed> {
        if !self.lands_on(landed, self.target) {
            return Err(PickFailed::Missed);
        }
        fold_reading(parent, plane, layers, &self.tuck, self.reading).map_err(PickFailed::Fold)
    }

    /// Flat paper's refusal of a tuck against the target that no order fits
    /// (`tuck_infeasible`), naming `faces`, the faces the conflict traces
    /// to, or none for a block that lands nowhere on the target.
    fn infeasible(&self, parent: &Parent<'_>, faces: Vec<FaceId>) -> SpatialRefused {
        FoldRefusal::TuckInfeasible {
            target: parent.parts.faces[self.target].id,
            placement: if self.under {
                TuckSide::Under
            } else {
                TuckSide::Over
            },
            faces,
        }
        .into()
    }

    /// The other targets of the same block whose tuck lands, as a refusal
    /// offers them: flat paper's rule (`State::tuck_fixes`), the faces of
    /// the landing plane (whose layers are `landed`) that the block lands
    /// on, those the order relates to the target first, then by position;
    /// eight tried, three offered.
    fn other_targets<L: Layers, M: Layers>(
        &self,
        parent: &Parent<'_>,
        plane: usize,
        layers: &L,
        landed: &M,
    ) -> Vec<Fix> {
        let faces = &parent.parts.faces;
        let target = faces[self.target].id;
        let mut near: Vec<usize> = (0..faces.len())
            .filter(|&f| f != self.target && self.lands_on(landed, f))
            .collect();
        near.sort_by_key(|&f| (landed.above(faces[f].id, target).is_none(), f));
        near.into_iter()
            .take(MAX_FIX_TARGETS_TRIED)
            .filter_map(|f| {
                let at = convex::centroid(&landed.sheet_polygon(f))?;
                let other = Picked::new(parent, plane, layers, &self.op, self.landing, at).ok()?;
                other.land(parent, plane, layers, landed).ok()?;
                Some(Fix::TuckTarget {
                    face: faces[f].id,
                    at,
                })
            })
            .take(MAX_FIX_TARGETS)
            .collect()
    }
}
