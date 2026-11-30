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
//!   that plane the flap lands on, placed with its whole flat layer there
//!   on the side the flap arrives from (`super::arrives_under`: the flap
//!   goes under the target arriving from that plane's up, over it from
//!   below). The motion check judges each the way its hinges ended, as
//!   every tuck.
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
//!   target, the tuck against it (`super::tuck`): flat paper's compound
//!   tuck on the plane view, completed, every order it leaves landed in
//!   turn, as flat paper's search lands every order of a tuck that leaves a
//!   choice. A candidate is kept when it moves exactly the selection, its
//!   hinges end the way its turn goes (a tuck can land the other letter's
//!   state, which is not an order of this fold: the flat search's
//!   `matches_direction`), and its state is new (a fold asked with a tuck's
//!   placement lands that tuck as its outer order, and the same tuck at its
//!   target is no second order). Each keeps the order its tuck stored, so a
//!   pick lands as offered.
//! - **One target a tuck.** Sets of targets are the compound tuck's, on
//!   flat paper only.
//!
//! [`fold_against`] lands a tucked landing through the same tuck, so a pick
//! lands as the search offered it, and [`fold_against_stored`] with the
//! order the pick stored. A target picked by hand in the plane the movers
//! land in lands through the same tuck too, whatever its closure moves and
//! whichever way its hinges end; one the tuck refuses is refused as flat
//! paper's tuck refuses it, with the targets that do take the tuck as fixes.
//! It answers none only for more than one target, the compound tuck's.
//!
//! The prologue of [`selection_of`] repeats the first two steps of the
//! fold's own `moves` (the reference face's side, the line in Π, Π's moving
//! side and the seed): the search needs the seed's flaps before rule (ii)
//! grows them, which `moves` does not keep.

use std::collections::VecDeque;

use oristudio_geometry::convex;

use crate::complete::{ChoiceCount, CompletionLimits};
use crate::compound::no_order;
use crate::compound::tuck::{Placed, TuckChoices, TuckSide, Unplaced, land_placed, lands_against};
use crate::fold::closure::{self, MovingSide};
use crate::fold::layers::Layers;
use crate::fold::line::{self, Axis};
use crate::fold::placements::FoldLanding;
use crate::fold::{ClosurePolicy, Placement, ResolvedSeed};
use crate::numerics::TOL;
use crate::pattern::{FaceId, Letter, VertexId, opposite};
use crate::refusal::{Fix, FoldRefusal};
use crate::view::Direction;
use crate::witness::WitnessOrder;

use super::super::layers::PlaneLayers;
use super::super::refusal::{SpatialRefusal, SpatialRefused};
use super::super::{Normalised, SpatialState};
use super::land::{Landed, Swept};
use super::parent::Parent;
use super::tuck::{
    PlanePrepared, SpatialTuckChoice, SpatialTuckFolded, SpatialTuckOutcome, SpatialTuckRefused,
    Tucked, Untucked, fold_refused, order_refused, tuck_in_plane, tuck_in_plane_moves,
};
use super::{
    FoldParent, Moves, SpatialFold, SpatialFolded, arrives_under, internal, landing_plane, moves,
    moves_strictly, plane_at,
};

type Point = [f64; 2];

/// One order the search offers: where the moving paper lands, what moves
/// and the fold landed.
#[derive(Debug, Clone)]
pub struct SpatialPlacement {
    /// Outer, or tucked against one target.
    pub landing: FoldLanding,
    /// The order its tuck's completion was chosen in, as its step stores
    /// it; none for the outer landing and for a tuck that leaves one order.
    pub completion: Option<WitnessOrder>,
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
    /// Targets whose tuck a budget cut short: its completion out of nodes,
    /// or listing only part of a component's orders. Tried again once
    /// every target was, at most once a call, as flat paper's search
    /// retries them; while one is left the count is not exact.
    retry: VecDeque<Point>,
    /// Tucks whose completion left a choice, with the next of their orders
    /// to land.
    pending: VecDeque<Pending>,
    candidates: Vec<SpatialPlacement>,
    refusal: Option<SpatialRefused>,
}

/// A tuck whose completion left a choice: its target, and the next order
/// to land, by ordinal (the first component stepping slowest).
#[derive(Debug)]
struct Pending {
    at: Point,
    choice: Box<SpatialTuckChoice>,
    next: u64,
}

/// What the search is over: the selection on Π's layers, the targets on
/// the landing plane's.
#[derive(Debug, Clone)]
struct Scope {
    /// The seed's material-connected flaps, in id order.
    moving: Vec<FaceId>,
    /// Per target: its face position and a sheet point inside it.
    targets: Vec<(usize, Point)>,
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
            retry: VecDeque::new(),
            pending: VecDeque::new(),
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
            Ok(landed) => insert(
                &mut search.candidates,
                &scope,
                FoldLanding::Outer,
                None,
                landed,
            ),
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

    /// The orders found so far; exact once every target was tried, none
    /// cut short by a budget, and every order of each tuck that left a
    /// choice landed.
    pub fn count(&self) -> ChoiceCount {
        ChoiceCount {
            orders: self.candidates.len() as u64,
            exact: self.finished(),
        }
    }

    fn finished(&self) -> bool {
        self.pending.is_empty()
            && self.retry.is_empty()
            && self
                .scope
                .as_ref()
                .is_none_or(|scope| self.next >= scope.targets.len())
    }

    /// Try up to `attempts` more targets, then those a budget cut short
    /// (each at most once a call), and land up to `attempts` more orders of
    /// the tucks that left a choice, stopping when `limits` runs out of
    /// time. One target is one 3D fold, which a deadline does not
    /// interrupt: the deadline is read between targets, and a target's
    /// completion meters only its nodes. A slice shorter than one 3D fold
    /// (the bridge's, against a fold at the face cap) still lands the
    /// target it began, rather than refusing it on the clock.
    pub fn advance(&mut self, limits: &CompletionLimits, attempts: usize) {
        let Some(scope) = self.scope.clone() else {
            return;
        };
        let mut left = attempts.max(1);
        self.drain(&scope, limits, &mut left);
        let Ok((plane, layers)) = plane_at(&self.parent, self.op.on) else {
            self.next = scope.targets.len();
            self.retry.clear();
            return;
        };
        let located = Parent::spatial(&self.parent);
        let whole = CompletionLimits {
            deadline: None,
            ..*limits
        };
        let mut retry = std::mem::take(&mut self.retry);
        for _ in 0..attempts.max(1) {
            if limits.out_of_time() {
                break;
            }
            let at = match scope.targets.get(self.next) {
                Some(&(_, at)) => {
                    self.next += 1;
                    at
                }
                None => match retry.pop_front() {
                    Some(at) => at,
                    None => break,
                },
            };
            let op = on_top(&self.op);
            let choices = TuckChoices::default();
            match tucked(
                &located,
                plane,
                &layers,
                &op,
                scope.landing,
                at,
                &choices,
                &whole,
                false,
            ) {
                Ok(Tucked::Landed(landed, completion)) => {
                    let landing = FoldLanding::Against { targets: vec![at] };
                    insert(&mut self.candidates, &scope, landing, completion, *landed);
                }
                Ok(Tucked::Choose(prepared, completions)) => {
                    let choice =
                        SpatialTuckChoice::new(&self.parent, &op, at, &prepared, completions);
                    self.pending.push_back(Pending {
                        at,
                        choice: Box::new(choice),
                        next: 0,
                    });
                }
                Err(untucked) if out_of_budget(&untucked) => self.retry.push_back(at),
                Err(_) => {}
            }
        }
        self.retry.extend(retry);
        self.drain(&scope, limits, &mut left);
    }

    /// Land up to `left` more orders of the tucks that left a choice, as
    /// flat paper's search drains them: each order by its stored order, so
    /// it lands as offered. A choice whose completion listed only part of a
    /// component's orders is tried again once its listed orders landed.
    fn drain(&mut self, scope: &Scope, limits: &CompletionLimits, left: &mut usize) {
        while *left > 0 && !limits.out_of_time() {
            let Some(mut pending) = self.pending.pop_front() else {
                break;
            };
            let count = pending.choice.count();
            let components = pending.choice.completions().components();
            let mut ordinal = pending.next;
            let mut indices = vec![0; components.len()];
            for (i, component) in components.iter().enumerate().rev() {
                let size = component.orders.len() as u64;
                if size > 0 {
                    indices[i] = (ordinal % size) as usize;
                    ordinal /= size;
                }
            }
            if pending.next < count.orders {
                if let Ok((landed, stored)) = pending.choice.pick_landed(&indices, false) {
                    let landing = FoldLanding::Against {
                        targets: vec![pending.at],
                    };
                    insert(&mut self.candidates, scope, landing, Some(stored), *landed);
                }
                pending.next += 1;
                *left -= 1;
            }
            if pending.next < count.orders {
                self.pending.push_front(pending);
            } else if !count.exact {
                self.retry.push_back(pending.at);
            }
        }
    }
}

/// Whether a target's tuck stopped short of deciding: its completion ran
/// out of nodes. A later call, or a larger budget, may decide it.
fn out_of_budget(untucked: &Untucked) -> bool {
    matches!(
        untucked,
        Untucked::Refused(SpatialRefused {
            refusal: SpatialRefusal::Flat(FoldRefusal::BudgetExceeded { .. }),
            ..
        })
    )
}

/// Keep `landed` when it is an order of the search's fold: it moves exactly
/// the selection, its hinges end the way its turn goes, and its state is
/// new.
fn insert(
    candidates: &mut Vec<SpatialPlacement>,
    scope: &Scope,
    landing: FoldLanding,
    completion: Option<WitnessOrder>,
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
        completion,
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
fn tucked_op(op: &SpatialFold, at: Point, toward_up: bool) -> SpatialFold {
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
    })
}

/// A tucked landing on the 3D `parent`, the order chooser's pick or a
/// target picked by hand: the fold `op` (its placement set aside) tucked
/// against the one face at `targets` (see `super::tuck`), so a pick lands
/// as offered: landed, or the orders its completion leaves to choose from.
/// The target is a face of the plane every mover lands flat in: Π at a
/// full turn, or the plane a fold that stands set to flat lands its movers
/// in. Short of a full turn otherwise it is no fold (`tuck_needs_full_turn`),
/// and one that carries paper off Π is refused (`tuck_needs_flat_landing`),
/// as on flat paper. A target the tuck refuses is refused as flat paper's
/// tuck refuses it, with the targets that take the tuck as fixes; one the 3D
/// fold refuses comes with the fold's fixes too. None for more than one
/// target: sets of targets are the compound tuck's, on flat paper only.
pub fn fold_against(
    parent: &SpatialState,
    op: &SpatialFold,
    targets: &[Point],
) -> Result<Option<SpatialTuckOutcome>, SpatialRefused> {
    let landed = fold_against_with(parent, op, targets, &TuckChoices::default());
    match landed {
        Ok(against) => Ok(against.map(Against::outcome)),
        Err(SpatialTuckRefused::Refused(refused)) => Err(refused),
        Err(SpatialTuckRefused::Broken(broken)) => Err(internal(format!(
            "a tuck with no stored order is broken: {broken}"
        ))),
    }
}

/// [`fold_against`] for a step that stored the order its completion was
/// chosen in (plan D6), which lands that order again or is broken.
pub fn fold_against_stored(
    parent: &SpatialState,
    op: &SpatialFold,
    targets: &[Point],
    stored: &WitnessOrder,
) -> Result<Option<SpatialFolded>, SpatialTuckRefused> {
    let choices = TuckChoices {
        order: Some(stored.clone()),
    };
    match fold_against_with(parent, op, targets, &choices)? {
        Some(Against::Landed(landed, _)) => Ok(Some(landed.folded)),
        Some(Against::Choose(_)) => {
            Err(internal("a stored order left a choice".to_string()).into())
        }
        None => Ok(None),
    }
}

/// [`fold_against`] with `choices`, the fold's other direction offered
/// only when it lands.
fn fold_against_with(
    parent: &SpatialState,
    op: &SpatialFold,
    targets: &[Point],
    choices: &TuckChoices,
) -> Result<Option<Against>, SpatialTuckRefused> {
    let [at] = targets[..] else {
        // Short of a full turn a tuck is no fold, whatever it names.
        tuck_landing(parent, &on_top(op))?;
        return Ok(None);
    };
    match against(parent, &on_top(op), at, choices, true) {
        Err(SpatialTuckRefused::Refused(mut refused)) => {
            // The tuck branch's other direction is the other letter tucked
            // the other way about its target, which is what a step that
            // turns the letter stores: offered only when that lands.
            if refused.fixes.contains(&Fix::OppositeDirection) {
                refused.fixes.retain(|fix| *fix != Fix::OppositeDirection);
                let other = SpatialFold {
                    letter: opposite(op.letter),
                    ..on_top(op)
                };
                // Only whether it lands is read: no fixes.
                if against(parent, &other, at, &TuckChoices::default(), false).is_ok() {
                    refused.fixes.push(Fix::OppositeDirection);
                }
            }
            Err(SpatialTuckRefused::Refused(refused))
        }
        landed => landed.map(Some),
    }
}

/// A tucked landing on a 3D parent, landed or to choose.
pub(super) enum Against {
    /// One order, with the stored order it replayed, if any.
    Landed(Box<Landed>, Option<WitnessOrder>),
    Choose(Box<SpatialTuckChoice>),
}

impl Against {
    fn outcome(self) -> SpatialTuckOutcome {
        match self {
            Against::Landed(landed, stored) => {
                SpatialTuckOutcome::Landed(Box::new(SpatialTuckFolded {
                    folded: landed.folded,
                    stored,
                }))
            }
            Against::Choose(choice) => SpatialTuckOutcome::ChooseOrder(choice),
        }
    }
}

/// The fold `op` (on top) on the 3D `parent` tucked against the face at the
/// sheet point `at` of the plane its movers land in, with its stored
/// `choices` ([`fold_against`]), its refusals with every fix when
/// `diagnose` says so.
pub(super) fn against(
    parent: &SpatialState,
    op: &SpatialFold,
    at: Point,
    choices: &TuckChoices,
    diagnose: bool,
) -> Result<Against, SpatialTuckRefused> {
    let landing = tuck_landing(parent, op)?;
    let (plane, layers) = plane_at(parent, op.on)?;
    let located = Parent::spatial(parent);
    let limits = CompletionLimits::default();
    match tucked(
        &located, plane, &layers, op, landing, at, choices, &limits, diagnose,
    ) {
        Ok(Tucked::Landed(landed, stored)) => Ok(Against::Landed(landed, stored)),
        Ok(Tucked::Choose(prepared, completions)) => Ok(Against::Choose(Box::new(
            SpatialTuckChoice::new(parent, op, at, &prepared, completions),
        ))),
        Err(Untucked::Refused(refused)) => Err(refused.into()),
        Err(Untucked::Fold { failed, targets }) => {
            // A tuck in Π takes the fold's fixes; one in another plane, the
            // fixes the flat code gave its closure (the fold's other
            // direction there is no tuck against the same face).
            let refused = match landing {
                None => {
                    let tucked = tucked_in_plane(&located, &layers, op, at);
                    fold_refused(parent, &tucked, *failed, targets)
                }
                Some(_) => {
                    let mut refused = failed.refused;
                    refused.fixes.extend(targets);
                    refused
                }
            };
            Err(refused.into())
        }
        Err(Untucked::Broken(broken)) => Err(SpatialTuckRefused::Broken(broken)),
    }
}

/// The tuck of `op` (on top) against the face at `at` of the plane its
/// movers land in: in Π (`landing` none, `super::tuck`), or in the parent's
/// plane `landing` for a fold that stands set to flat
/// ([`tucked_in_landing`]).
#[allow(clippy::too_many_arguments)]
fn tucked<'p, 'a, L: Layers>(
    parent: &'p Parent<'a>,
    plane: usize,
    layers: &'p L,
    op: &SpatialFold,
    landing: Option<usize>,
    at: Point,
    choices: &TuckChoices,
    limits: &CompletionLimits,
    diagnose: bool,
) -> Result<Tucked<'p, 'a>, Untucked> {
    match landing {
        None => tuck_in_plane(parent, plane, layers, op, at, choices, limits, diagnose),
        Some(landing) => tucked_in_landing(
            parent, plane, layers, op, landing, at, choices, limits, diagnose,
        ),
    }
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
/// is before it lands: short of a full turn, at a target off the plane or
/// one the fold moves, and at one the block lands nowhere on
/// (`tuck_infeasible`, without the targets the tuck offers instead, which
/// cost a landing each, as flat paper's analysis leaves them out).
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
    let Some(landing) = landing else {
        let moved = tuck_in_plane_moves(&located, plane, &layers, &op, at)?;
        return Ok((plane, moved));
    };
    let (picked, moved) = LandingTuck::new(&located, plane, &layers, &op, landing, at)
        .map_err(|failed| failed.refused)?;
    let there = landed_layers(&located, landing)?;
    if !picked.lands_on(&there, picked.target) {
        return Err(picked.infeasible(&located, Vec::new()));
    }
    Ok((plane, moved))
}

/// The layers of the parent's plane `landing`, which a tuck's movers land
/// in.
fn landed_layers<'p>(
    parent: &'p Parent<'_>,
    landing: usize,
) -> Result<PlaneLayers<'p>, SpatialRefused> {
    let view = parent
        .planes
        .get(landing)
        .ok_or_else(|| internal(format!("plane {landing} has no view")))?;
    Ok(PlaneLayers::new(&parent.parts, parent.topology, view))
}

/// The most other targets a refused tuck tries, and offers, as its fixes:
/// flat paper's (`crate::compound::tuck`).
const MAX_FIX_TARGETS_TRIED: usize = 8;
const MAX_FIX_TARGETS: usize = 3;

/// The fold `op` (on top) tucked in Π against the face at `at`: under it
/// for a fold toward Π's up, over it away from it. The letter read on the
/// reference face's front, as the fold reads it, when that face is in Π;
/// toward the up otherwise, for a fold the analysis refuses anyway. What
/// the fold's own fixes are asked of (`FoldParent::with_fixes`).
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
    tucked_op(op, at, toward_up)
}

/// The tuck of `op` (on top), a fold that stands set to flat, landing its
/// movers flat in the parent's plane `landing`, against the face at `at`
/// there (see `super::tuck`): Π's own closure, as the fold folds on top,
/// its block placed against the target's whole flat layer there on the
/// side it arrives from, and completed. Refused as a tuck in Π is: at a
/// target the fold moves (`tuck_target_moves`, by what it carries off Π:
/// `tuck_needs_flat_landing`), one the block lands nowhere on and one no
/// order fits (`tuck_infeasible`), with the targets that take the tuck.
#[allow(clippy::too_many_arguments)]
fn tucked_in_landing<'p, 'a, L: Layers>(
    parent: &'p Parent<'a>,
    plane: usize,
    layers: &L,
    op: &SpatialFold,
    landing: usize,
    at: Point,
    choices: &TuckChoices,
    limits: &CompletionLimits,
    diagnose: bool,
) -> Result<Tucked<'p, 'a>, Untucked> {
    let (picked, moved) = LandingTuck::new(parent, plane, layers, op, landing, at)
        .map_err(|failed| Untucked::Refused(failed.refused))?;
    let there = landed_layers(parent, landing).map_err(Untucked::Refused)?;
    let prepared = PlanePrepared::new(parent, plane, landing, op, moved);
    let fixes = |prepared: &PlanePrepared<'_, '_>| {
        if diagnose {
            picked.other_targets(&there, prepared, limits)
        } else {
            Vec::new()
        }
    };
    if !picked.lands_on(&there, picked.target) {
        let mut refused = picked.infeasible(parent, Vec::new());
        if let Ok(prepared) = &prepared {
            refused.fixes = fixes(prepared);
        }
        return Err(Untucked::Refused(refused));
    }
    let prepared = prepared.map_err(|failed| Untucked::Fold {
        failed: Box::new(failed),
        targets: Vec::new(),
    })?;
    let target = there.faces()[picked.target].id;
    match land_placed(&there, &prepared, &[target], picked.under, choices, limits) {
        Ok(Placed::Unique(landed)) => Ok(Tucked::Landed(Box::new(landed), None)),
        Ok(Placed::Replayed(landed, stored)) => Ok(Tucked::Landed(Box::new(landed), Some(stored))),
        Ok(Placed::Choose(prepared, completions)) => Ok(Tucked::Choose(prepared, completions)),
        Err(Unplaced::Broken(broken)) => Err(Untucked::Broken(broken)),
        Err(Unplaced::NoOrder(refusal)) => match no_order(refusal) {
            FoldRefusal::NoOrder { faces } => {
                let mut refused = picked.infeasible(parent, faces);
                refused.fixes = fixes(&prepared);
                Err(Untucked::Refused(refused))
            }
            refusal => Err(Untucked::Refused(refusal.into())),
        },
        Err(Unplaced::Fold(failed)) if order_refused(&failed.refused.refusal) => {
            let mut refused = picked.infeasible(parent, failed.refused.refusal.faces());
            refused.fixes = fixes(&prepared);
            Err(Untucked::Refused(refused))
        }
        Err(Unplaced::Fold(failed)) => Err(Untucked::Fold {
            failed: Box::new(failed),
            targets: fixes(&prepared),
        }),
    }
}

/// A tuck of a fold that stands set to flat, read before it lands: the
/// target's position in the plane its movers land in, and the moving block
/// as it lands there.
struct LandingTuck {
    target: usize,
    /// Per face position of the parent: whether it moves.
    moving: Vec<bool>,
    /// The moving pieces as they land, in the landing plane's frame,
    /// counter-clockwise.
    block: Vec<Vec<Point>>,
    /// Under the target (toward the landing plane's up), or over it.
    under: bool,
}

impl LandingTuck {
    /// Steps 1 to 3 of the tuck of `op` (on top) against the face at `at`
    /// of the parent's plane `landing`, which every mover must land in: by
    /// what the fold carries off Π, as its landing checks it
    /// (`tuck_needs_flat_landing`). What moves, as the fold reports it.
    fn new<L: Layers>(
        parent: &Parent<'_>,
        plane: usize,
        layers: &L,
        op: &SpatialFold,
        landing: usize,
        at: Point,
    ) -> Result<(LandingTuck, Moves), super::Failed> {
        let moved = moves_strictly(parent, plane, layers, op)?;
        if (0..moved.moving.len()).any(|f| moved.moving[f] && !moved.analysis.moving[f]) {
            let carried = SpatialRefusal::TuckNeedsFlatLanding;
            return Err(SpatialRefused::from(carried).into());
        }
        let side = closure::moving_side(layers, &moved.analysis.classified)
            .map_err(SpatialRefused::from)?;
        let (Some(from), Some(view)) = (parent.frame(plane), parent.planes.get(landing)) else {
            let missing = format!("plane {plane} or {landing} has no frame");
            return Err(internal(missing).into());
        };
        let there = PlaneLayers::new(&parent.parts, parent.topology, view);
        let target = there.face_named(at).map_err(SpatialRefused::from)?;
        let to = view.frame();
        let rotation = moved.turn.rotation();
        let block = (0..moved.analysis.moving.len())
            .filter(|&f| moved.analysis.moving[f])
            .filter_map(|f| side.pieces[f].as_ref())
            .map(|piece| {
                let image: Vec<Point> = piece
                    .iter()
                    .map(|&p| to.to_2d(rotation.apply(from.to_3d(p))))
                    .collect();
                convex::normalize(&image)
            })
            .collect();
        let under = arrives_under(parent, landing, &moved.analysis, &moved.turn)?;
        let tuck = LandingTuck {
            target,
            moving: moved.moving.clone(),
            block,
            under,
        };
        Ok((tuck, moved))
    }

    /// Whether the moving block lands on the face at position `f` of the
    /// landing plane, whose layers are `landed`: it stays, and some landed
    /// piece overlaps its image by more than the tolerance.
    fn lands_on<M: Layers>(&self, landed: &M, f: usize) -> bool {
        landed.contains(f)
            && !self.moving[f]
            && self
                .block
                .iter()
                .any(|piece| convex::penetration(piece, &landed.images()[f]) > TOL)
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
    /// eight tried, three offered, each one landing an order of `prepared`.
    fn other_targets<M: Layers>(
        &self,
        landed: &M,
        prepared: &PlanePrepared<'_, '_>,
        limits: &CompletionLimits,
    ) -> Vec<Fix> {
        let faces = landed.faces();
        let target = faces[self.target].id;
        let mut near: Vec<usize> = (0..faces.len())
            .filter(|&f| f != self.target && self.lands_on(landed, f))
            .collect();
        near.sort_by_key(|&f| (landed.above(faces[f].id, target).is_none(), f));
        near.into_iter()
            .take(MAX_FIX_TARGETS_TRIED)
            .filter(|&f| lands_against(landed, self.under, prepared, f, limits))
            .take(MAX_FIX_TARGETS)
            .filter_map(|f| {
                Some(Fix::TuckTarget {
                    face: faces[f].id,
                    at: convex::centroid(&landed.sheet_polygon(f))?,
                })
            })
            .collect()
    }
}
