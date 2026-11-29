//! The order chooser on a 3D parent (`implementation-plans/fold-3d-folds.md`,
//! "Tucks and the order chooser", "Landing and ordering"; D6): the plain
//! fold's placement search (`crate::fold::placements`, "Find more orders")
//! for a 3D fold whose movers all land flat in one plane at a full turn, on
//! that plane's view.
//!
//! - **Nothing to choose** short of a full turn, or when the fold as asked
//!   carries paper off Π: such a fold has one order
//!   ([`SpatialPlacementSearch::is_single`]).
//! - **The selection** is the seed's material-connected flaps in Π, as on
//!   flat paper (`State::placement_scope`): every candidate moves exactly
//!   them. The targets are the faces of Π that stay and that those flaps,
//!   reflected across ℓ, land on, each named by a sheet point inside it.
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
//! - **A target is one face, not its layer.** The tuck branch puts the
//!   target face and the faces above it over the block. The compound tuck
//!   reads a target as its whole flat layer (the faces joined to it across
//!   unfolded creases), so where a precrease splits that layer under the
//!   block, flat paper offers the tuck and a plane view does not: the face
//!   of the layer that is not the target ends under the block, and the
//!   landing is refused (`plane_order`). That order is missing here until
//!   the plane view has the compound tuck's reading of a layer.
//!
//! [`fold_against`] lands a stored tucked landing through the same tuck, so
//! a pick lands as the search offered it, and answers none for a landing
//! the search would not offer: tuck targets picked by hand need the plane
//! view's picks (Phase 2).
//!
//! The prologue of [`scope_of`] repeats the first two steps of the fold's
//! own `moves` (the reference face's side, the line in Π, Π's moving side
//! and the seed): the search needs the seed's flaps before rule (ii) grows
//! them, which `moves` does not keep.

use oristudio_geometry::convex;

use crate::complete::{ChoiceCount, CompletionLimits};
use crate::fold::closure;
use crate::fold::layers::Layers;
use crate::fold::line::{self, Axis};
use crate::fold::placements::FoldLanding;
use crate::fold::{ClosurePolicy, Placement, ResolvedSeed};
use crate::numerics::TOL;
use crate::pattern::{FaceId, Letter, VertexId, opposite};
use crate::refusal::Fix;
use crate::view::Direction;

use super::super::refusal::{SpatialRefusal, SpatialRefused};
use super::super::{Normalised, SpatialState};
use super::land::{Landed, Swept};
use super::parent::Parent;
use super::{FoldParent, SpatialFold, SpatialFolded, internal, moves, plane_at};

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

/// What the search is over, on Π's layers.
#[derive(Debug, Clone)]
struct Scope {
    /// The seed's material-connected flaps, in id order.
    moving: Vec<FaceId>,
    /// Per target: its face position and a sheet point inside it.
    targets: Vec<(usize, Point)>,
    /// Whether the fold turns its paper toward Π's up.
    toward_up: bool,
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
        // Short of flat the fold does not land: one order (plan, "Setting
        // the angle").
        if !search.op.turn.is_full() {
            search.single = true;
            return search;
        }
        let (plane, layers) = match plane_at(parent, search.op.on) {
            Ok(found) => found,
            Err(refused) => {
                search.refusal = Some(refused);
                return search;
            }
        };
        let located = Parent::spatial(parent);
        let scope = match scope_of(&located, &layers, &search.op) {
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

    /// Whether the fold has nothing to choose: short of a full turn, or
    /// carrying paper off Π. Its one order is the fold as asked.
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
            let tuck = tucked(&self.op, at, scope.toward_up);
            if let Ok(landed) = super::fold_on(&located, plane, &layers, &tuck) {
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

/// The search's selection and targets for `op` on Π's `layers` (see the
/// module docs).
fn scope_of<L: Layers>(
    parent: &Parent<'_>,
    layers: &L,
    op: &SpatialFold,
) -> Result<Scope, SpatialRefused> {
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
    // Where they land: their pieces reflected across ℓ.
    let reflection = classified.axis.reflection();
    let landed: Vec<Vec<Point>> = (0..nf)
        .filter(|&f| selected[f])
        .filter_map(|f| side.pieces[f].as_ref())
        .map(|piece| piece.iter().rev().map(|&p| reflection.apply(p)).collect())
        .collect();
    let images = layers.images();
    let targets = (0..nf)
        .filter(|&f| {
            layers.contains(f)
                && !selected[f]
                && landed
                    .iter()
                    .any(|image| convex::penetration(image, &images[f]) > TOL)
        })
        .filter_map(|f| Some((f, convex::centroid(&layers.sheet_polygon(f))?)))
        .collect();
    let moving = (0..nf)
        .filter(|&f| selected[f])
        .map(|f| layers.faces()[f].id)
        .collect();
    Ok(Scope {
        moving,
        targets,
        toward_up,
    })
}

/// A stored tucked landing on the 3D `parent`: the fold `op` (its
/// placement set aside) tucked against `targets` as the order chooser
/// offers it ([`SpatialPlacementSearch`]), through the same tuck. Short of
/// a full turn it is no fold (`tuck_needs_full_turn`); one that carries
/// paper off Π is refused (`tuck_needs_flat_landing`); one the fold refuses
/// comes with the fold's fixes. None for a landing the search would not
/// offer: more than one target, a target that is not one of its targets,
/// or a tuck that moves more than the selection or lands the other letter's
/// state.
pub fn fold_against(
    parent: &SpatialState,
    op: &SpatialFold,
    targets: &[Point],
) -> Result<Option<SpatialFolded>, SpatialRefused> {
    match against_once(parent, op, targets) {
        Err(mut refused) => {
            // The tuck branch's other direction is the other letter tucked
            // the other way about its target, which is what a step that
            // turns the letter stores: offered only when that lands as
            // offered.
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
    if !op.turn.is_full() {
        return Err(SpatialRefusal::TuckNeedsFullTurn {
            turn: op.turn.units(),
        }
        .into());
    }
    let [at] = targets[..] else {
        return Ok(None);
    };
    let op = SpatialFold {
        placement: Placement::OnTop,
        ..op.clone()
    };
    let (plane, layers) = plane_at(parent, op.on)?;
    let located = Parent::spatial(parent);
    let scope = scope_of(&located, &layers, &op)?;
    let tuck = tucked(&op, at, scope.toward_up);
    let landed = super::fold_on(&located, plane, &layers, &tuck)
        .map_err(|failed| FoldParent::Spatial(parent).with_fixes(&tuck, failed))?;
    let target = layers.face_named(at)?;
    let listed = scope.targets.iter().any(|&(f, _)| f == target);
    Ok((listed && offered(&scope, &landed)).then_some(landed.folded))
}
