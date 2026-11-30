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
//! a pick lands as the search offered it, and answers none for a landing
//! the search would not offer: tuck targets picked by hand need the plane
//! view's picks (Phase 2).
//!
//! The prologue of [`selection_of`] repeats the first two steps of the
//! fold's own `moves` (the reference face's side, the line in Π, Π's moving
//! side and the seed): the search needs the seed's flaps before rule (ii)
//! grows them, which `moves` does not keep.

use oristudio_geometry::convex;

use crate::complete::{ChoiceCount, CompletionLimits};
use crate::fold::closure::{self, MovingSide};
use crate::fold::layers::Layers;
use crate::fold::line::{self, Axis};
use crate::fold::placements::FoldLanding;
use crate::fold::{ClosurePolicy, Placement, ResolvedSeed};
use crate::numerics::TOL;
use crate::pattern::{FaceId, Letter, VertexId, opposite};
use crate::refusal::Fix;
use crate::view::Direction;

use super::super::layers::PlaneLayers;
use super::super::refusal::{SpatialRefusal, SpatialRefused};
use super::super::{Normalised, SpatialState};
use super::land::{Landed, Swept};
use super::parent::Parent;
use super::{
    FoldParent, Reading, SpatialFold, SpatialFolded, fold_reading, internal, landing_plane, moves,
    plane_at,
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

/// A stored tucked landing on the 3D `parent`: the fold `op` (its
/// placement set aside) tucked against `targets` as the order chooser
/// offers it ([`SpatialPlacementSearch`]), through the same tuck. Short of
/// a full turn it is no fold (`tuck_needs_full_turn`), unless it lands
/// every mover flat in another plane (a fold that stands set to flat,
/// tucked there); one that carries paper off Π is refused
/// (`tuck_needs_flat_landing`); one the fold refuses comes with the fold's
/// fixes (a tuck in another plane, with the fixes the flat code gave its
/// closure). None for a landing the search would not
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
    let op = on_top(op);
    let short = || -> SpatialRefused {
        SpatialRefusal::TuckNeedsFullTurn {
            turn: op.turn.units(),
        }
        .into()
    };
    // Short of a full turn a tuck is no fold, unless the fold lands every
    // mover flat in another plane (a fold that stands set to flat).
    let landing = if op.turn.is_full() {
        None
    } else {
        let (plane, layers) = plane_at(parent, op.on).map_err(|_| short())?;
        let landing = landing_plane(&Parent::spatial(parent), plane, &layers, &op);
        Some(landing.ok_or_else(short)?)
    };
    let [at] = targets[..] else {
        return Ok(None);
    };
    let (plane, layers) = plane_at(parent, op.on)?;
    let located = Parent::spatial(parent);
    let (scope, landed, target) = match landing {
        None => {
            let scope = scope_of(&located, &layers, &op)?;
            let tuck = tucked(&op, at, scope.toward_up);
            let landed = fold_reading(&located, plane, &layers, &tuck, Reading::Layer)
                .map_err(|failed| FoldParent::Spatial(parent).with_fixes(&tuck, failed))?;
            (scope, landed, layers.face_named(at)?)
        }
        Some(landing) => {
            let scope = landing_scope_of(&located, plane, &layers, &op, landing)?;
            let reading = Reading::Landing { plane: landing, at };
            let landed = fold_reading(&located, plane, &layers, &op, reading)
                .map_err(|failed| failed.refused)?;
            let target = parent
                .face_at(at)
                .and_then(|id| parent.face_position(id))
                .ok_or(crate::refusal::FoldRefusal::WitnessNotInFace { point: at })?;
            (scope, landed, target)
        }
    };
    let listed = scope.targets.iter().any(|&(f, _)| f == target);
    Ok((listed && offered(&scope, &landed)).then_some(landed.folded))
}
