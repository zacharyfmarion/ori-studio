//! Layer ordering: which face is above which, per connected component.
//!
//! **Ori Studio native.** See [`crate::folding3d`].
//!
//! # The solving unit is the constraint component, never the plane
//!
//! Ordering *variables* are coplanar overlapping pairs, so they do group by
//! plane. The *constraints* over them do not: two creases can fold onto the same
//! 3D line while their faces occupy different planes, and then the two planes'
//! variables are coupled and neither can be solved alone. The measured
//! counterexample is a 1x4 strip at (-90, +180, +90), where per-plane solving
//! returns a definite answer and is wrong half the time. So the unit here is the
//! connected component of the constraint graph, and it may span every plane in
//! the model.
//!
//! Two things follow that are easy to get backwards:
//!
//! - **The decomposition comes from propagation, not from structure.** Measured
//!   on the corpus, the raw constraint graph is a single dominant component on
//!   most admitted models — 100% on Kabuto, 100% on the 1x4 strip. Per-component
//!   solving is still worth having, but the reason is the residual left after the
//!   determinations below, not any property of the graph itself.
//! - **A cyclic panel order is legal.** He and Guest name the classical square
//!   twist at `a > b > c > d > a`. [`Fold3dOrdering::relations`] is a bag of
//!   pairwise relations and may contain a cycle; it must never be topologically
//!   sorted and no acyclicity may be asserted. What *is* required is
//!   antisymmetry and per-cell determinacy, and an undecided pair is reported in
//!   [`Fold3dOrdering::undetermined`] rather than tie-broken.
//!
//! # Local face ids are a correctness requirement, not an optimisation
//!
//! A face id at or past `faces_total` makes
//! [`possible_overlap_search_for_subfaces`] report `found = true` with that face
//! **absent from every stack and no error**: `cell_index` returns `None` and
//! `set_above` treats that as a no-op. So every component is renumbered into
//! `0..global_faces.len()` and every id is bounds-checked before the search is
//! called. `the_face_id_range_check_fires` is the test that the guard is not
//! dead code.
//!
//! Renumbering is also required for cost: `set_guide_map` builds an
//! `O(faces_total^2)` table per subface, which on a 2,637-face model is 7 MB per
//! subface at global ids.
//!
//! # Enumeration is an odometer, and the first press must move the biggest wheel
//!
//! Each component's [`WorkerOverlapEnumerator`] is its own forward-only stream
//! with no count method, so the total is a product nobody can know in advance and
//! `discovered_cases` stays a high-water mark. Components are ordered by variable
//! count **descending** and [`Fold3dOrderEnumerator::advance`] moves digit 0
//! first — stated that way because the natural reading, "advance the last digit",
//! advances the *smallest* component, leaves the silhouette identical, and reads
//! as a broken button.

use std::collections::btree_map::Entry;
use std::collections::{BTreeMap, BTreeSet};

use crate::cancel::Cancelled;
use crate::folding::AdditionalEstimationError;
use crate::folding::{
    EquivalenceCondition, EquivalenceConditionSet, FOLD_3D_ITERATION_BUDGET, HierarchyRelation,
    InitialHierarchy, SubFace, WorkerOverlapEnumerator, WorkerOverlapSearchError,
    close_hierarchy_with_removal, validate_initial_hierarchy,
};
use crate::folding3d::Fold3dTolerances;
use crate::folding3d::cells::{CellError, CellIndex, cell_index};
use crate::folding3d::census::{Fold3dCensus, census_placement, folded_line_index};
use crate::folding3d::constraints::{
    Coupling, CouplingCondition, Fold3dConstraints, Fold3dCrossing, Fold3dSeed, SeedKind,
    build_constraints,
};
use crate::folding3d::placement::Placement3d;
use crate::folding3d::planes::{PlaneId, PlaneIndex};

/// Outer iterations [`Fold3dOrderEnumerator::lookahead`]'s dry run may spend.
///
/// Four orders of magnitude below [`FOLD_3D_ITERATION_BUDGET`], because the two
/// answer different questions. That budget bounds a *verdict* about the user's
/// crease pattern and must not cut a genuine solve short. This one bounds a
/// *button's enabled state*, where the fallback answer — "no further solution" —
/// is both conservative and the one an exhausted probe already produces.
///
/// The margin is measured, not chosen by taste: the largest probe that ever
/// terminated across the sweeps was 157 outer iterations.
const FOLD_3D_LOOKAHEAD_BUDGET: u64 = 10_000;

/// One ordering variable: two coplanar faces whose footprints overlap.
#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord)]
pub struct OrderVariable {
    /// Global face indices, `(min, max)`.
    pub faces: (usize, usize),
    pub plane: PlaneId,
}

/// Why a placement has no computable layer order.
///
/// Stable **codes**, never sentences. `NoLayerOrder` is not a refusal of the
/// placement: the figure still draws, only the stacking is unknown, so it is the
/// third arm of the three-way verdict rather than an error.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Fold3dOrderError {
    /// The arrangement and the census disagree about which faces share paper.
    Cells(CellError),
    /// Two geometric rules demanded opposite orders for one pair.
    ///
    /// Caught before any table is built, because the shipped builder discards
    /// the contradiction and keeps whichever relation appeared first. Both rules
    /// and both creases are named: a bare face pair is not actionable.
    ContradictorySeeds {
        upper: usize,
        lower: usize,
        first: (SeedKind, usize),
        second: (SeedKind, usize),
    },
    /// Two layers that each have to lie above the other, once what the paper
    /// forces is followed through the layers between them ([`contradiction`]).
    ///
    /// As much of a proof as [`Self::ContradictorySeeds`], but no two creases
    /// say it by themselves, so there are none to name.
    ContradictoryLayers { upper: usize, lower: usize },
    /// A component admits no stacking at all.
    NoLayerOrder {
        component: usize,
        faces: usize,
        variables: usize,
    },
    /// An internal invariant: a local id escaped its component's range.
    ///
    /// Impossible in shipped code, and present because the measured alternative
    /// is `found = true` with the face missing from every stack.
    FaceIdOutOfRange {
        component: usize,
        face: usize,
        faces_total: usize,
    },
    /// The search failed for a reason that is neither of the above.
    SearchFailed { component: usize },
    /// The search spent its whole iteration budget without settling.
    ///
    /// **Deliberately not `NoLayerOrder`.** That arm says no stacking exists,
    /// which is a claim about the user's crease pattern; this one says only that
    /// we stopped looking. Reporting the second as the first is the same
    /// category error as reporting a cancel as a verdict.
    SearchExhausted { component: usize, iterations: u64 },
    /// The user stopped the fold. Never a statement about the model — see
    /// [`crate::cancel`].
    Cancelled,
}

impl From<crate::cancel::Cancelled> for Fold3dOrderError {
    fn from(_: crate::cancel::Cancelled) -> Self {
        Self::Cancelled
    }
}

impl Fold3dOrderError {
    /// Whether this is the user stopping, **at any depth**.
    ///
    /// `Cells(CellError::Cancelled)` is a real route here — `wire.rs` maps it —
    /// and a shallow `matches!` missed it, so a cancel arriving through the
    /// arrangement was classified as a 3D failure and reached the user as an
    /// error toast about their crease pattern instead of a stop.
    pub fn is_cancelled(&self) -> bool {
        match self {
            Self::Cancelled => true,
            Self::Cells(cells) => cells.is_cancelled(),
            Self::ContradictorySeeds { .. }
            | Self::ContradictoryLayers { .. }
            | Self::NoLayerOrder { .. }
            | Self::FaceIdOutOfRange { .. }
            | Self::SearchFailed { .. }
            | Self::SearchExhausted { .. } => false,
        }
    }

    /// The two layers proven to lie above each other, when that is the reason.
    pub fn contradicting_layers(&self) -> Option<(usize, usize)> {
        match *self {
            Self::ContradictoryLayers { upper, lower } => Some((upper, lower)),
            // A cut is a tie-break of ours, so two that disagree prove nothing.
            Self::ContradictorySeeds {
                upper,
                lower,
                first: (first, _),
                second: (second, _),
            } if first != SeedKind::Cut && second != SeedKind::Cut => Some((upper, lower)),
            _ => None,
        }
    }
}

impl std::fmt::Display for Fold3dOrderError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            Self::Cancelled => write!(f, "the fold was cancelled"),
            Self::Cells(error) => error.fmt(f),
            Self::ContradictorySeeds {
                upper,
                lower,
                first,
                second,
            } => write!(
                f,
                "face {upper} is forced above face {lower} by {:?} at crease {}, \
                 and below it by {:?} at crease {}",
                first.0, first.1, second.0, second.1
            ),
            Self::ContradictoryLayers { upper, lower } => write!(
                f,
                "face {upper} and face {lower} each have to lie above the other"
            ),
            Self::NoLayerOrder {
                component,
                faces,
                variables,
            } => write!(
                f,
                "component {component} ({faces} faces, {variables} ordering variables) \
                 admits no layer order"
            ),
            Self::FaceIdOutOfRange {
                component,
                face,
                faces_total,
            } => write!(
                f,
                "component {component} names face {face} with only {faces_total} faces"
            ),
            Self::SearchFailed { component } => {
                write!(f, "the search over component {component} failed")
            }
            Self::SearchExhausted {
                component,
                iterations,
            } => write!(
                f,
                "the search over component {component} did not settle within \
                 {iterations} iterations"
            ),
        }
    }
}

impl std::error::Error for Fold3dOrderError {}

impl From<CellError> for Fold3dOrderError {
    fn from(error: CellError) -> Self {
        Self::Cells(error)
    }
}

/// One solution's layer order.
#[derive(Debug, Clone, PartialEq)]
pub struct Fold3dOrdering {
    /// Pairwise relations in **global** face ids. Never a total order, and it
    /// may be cyclic.
    pub relations: Vec<HierarchyRelation>,
    /// Ordering variables the search left undecided, ascending.
    pub undetermined: Vec<(usize, usize)>,
    /// Variable count per component, descending — the odometer's digit order.
    pub component_sizes: Vec<usize>,
    /// Self-intersections no layer order repairs, capped; `crossing_count` is
    /// exact.
    pub crossings: Vec<Fold3dCrossing>,
    pub crossing_count: usize,
    pub variables: Vec<OrderVariable>,
    /// Which component each variable belongs to, aligned with `variables` and
    /// indexing `component_sizes` — so "the largest component" is answerable
    /// without re-deriving the constraint graph, which is what the odometer's
    /// first-press invariant has to be stated against.
    pub component_of: Vec<usize>,
    /// Couplings the constraints carried: across planes, or across unfolded
    /// creases.
    pub couplings: usize,
    /// 1-based, and equal to `discovered_cases` on a forward step.
    pub current_case: usize,
    /// Forward-only high-water mark. Never an eager product: per-component
    /// totals are not knowable in advance.
    pub discovered_cases: usize,
    pub has_next: bool,
}

impl Fold3dOrdering {
    /// A layer order held rather than searched for: `relations`, in global
    /// face ids, and none of a search's bookkeeping — no variables,
    /// components, couplings or crossings, and one case with no next.
    ///
    /// For a caller that keeps its own order and wants this module's figure
    /// of it. [`crate::folding3d::model::render_model`] reads the relations
    /// alone, and still reports a cell whose pairs they leave out as
    /// undetermined rather than tie-breaking it. The Fold workspace draws its
    /// 3D states this way, with the order its history gives them.
    pub fn given(relations: Vec<HierarchyRelation>) -> Self {
        Self {
            relations,
            undetermined: Vec::new(),
            component_sizes: Vec::new(),
            crossings: Vec::new(),
            crossing_count: 0,
            variables: Vec::new(),
            component_of: Vec::new(),
            couplings: 0,
            current_case: 1,
            discovered_cases: 1,
            has_next: false,
        }
    }
}

/// What one press of "another solution" did.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Advance {
    Next,
    /// Every component exhausted and restarted, so this is solution 1 again.
    WrappedToFirst,
}

/// Solve the layer order for a placement, returning the first solution.
pub fn order_placement(
    placement: &Placement3d,
    index: &PlaneIndex,
    census: &Fold3dCensus,
    tolerances: Fold3dTolerances,
) -> Result<Fold3dOrdering, Fold3dOrderError> {
    Fold3dOrderEnumerator::new(placement, index, census, tolerances)
        .map(|enumerator| enumerator.current().clone())
}

/// The forward-only, restartable stream of layer orders.
#[derive(Debug, Clone)]
pub struct Fold3dOrderEnumerator {
    components: Vec<ComponentSolver>,
    variables: Vec<OrderVariable>,
    component_of: Vec<usize>,
    crossings: Vec<Fold3dCrossing>,
    crossing_count: usize,
    couplings: usize,
    /// Forward-only high-water mark of solutions reached.
    discovered: usize,
    /// Which solution the stream is showing, 1-based. Reset to 1 by a wrap,
    /// where `discovered` is not.
    position: usize,
    /// Whether [`Self::advance`] will step rather than wrap, answered by a dry
    /// run and cached so the answer costs one probe per press rather than one
    /// per read. See [`Self::lookahead`].
    has_next: bool,
    current: Fold3dOrdering,
}

impl Fold3dOrderEnumerator {
    pub fn new(
        placement: &Placement3d,
        index: &PlaneIndex,
        census: &Fold3dCensus,
        tolerances: Fold3dTolerances,
    ) -> Result<Self, Fold3dOrderError> {
        Self::keeping(placement, index, census, tolerances, &[])
    }

    /// Same, over the orders that hold every relation of `kept` alone: pairs a
    /// caller knows the answer to, such as the layers of the model this one was
    /// folded from (Fold's Import CP and Collapse).
    ///
    /// They narrow the search and never the paper: a relation over a pair that
    /// is no ordering variable is dropped, and relations no order holds together
    /// are an error, [`Fold3dOrderError::ContradictorySeeds`] or
    /// [`Fold3dOrderError::NoLayerOrder`], where [`Self::new`] may find an order.
    /// [`Fold3dOrderError::ContradictoryLayers`] is about the paper itself, and
    /// [`Self::new`] ends in it too.
    pub fn keeping(
        placement: &Placement3d,
        index: &PlaneIndex,
        census: &Fold3dCensus,
        tolerances: Fold3dTolerances,
        kept: &[HierarchyRelation],
    ) -> Result<Self, Fold3dOrderError> {
        let cells = cell_index(index, census, placement.span, tolerances)?;
        let lines = folded_line_index(placement, index, tolerances);
        let constraints = build_constraints(placement, index, &lines, tolerances);
        Self::build(census, &cells, &constraints, kept)
    }

    /// Same, over the cells and constraints the caller already has.
    ///
    /// The arrangement tracing is the expensive half of this phase and the
    /// render model needs the same cells, so the engine boundary builds them
    /// once and hands them to both. Two `cell_index` calls would also be two
    /// chances to disagree about which faces share a cell. The constraints name
    /// the crossings, which the figure reports whether or not its layers can be
    /// ordered.
    pub fn with_constraints(
        census: &Fold3dCensus,
        cells: &CellIndex,
        constraints: &Fold3dConstraints,
    ) -> Result<Self, Fold3dOrderError> {
        Self::build(census, cells, constraints, &[])
    }

    fn build(
        census: &Fold3dCensus,
        cells: &CellIndex,
        constraints: &Fold3dConstraints,
        kept: &[HierarchyRelation],
    ) -> Result<Self, Fold3dOrderError> {
        let plan = match plan(census, cells, constraints, kept) {
            Ok(plan) => plan,
            Err(error) => return Err(explain(error, census, cells, constraints)?),
        };
        // Before the search, not after it: over layers that contradict each
        // other the search has nothing to find, and can take longer than anyone
        // will wait to run out of places to look. Of the paper alone, without
        // `kept`: it is the paper this says has no order.
        if let Some((upper, lower)) = contradiction(census, cells, constraints)? {
            return Err(Fold3dOrderError::ContradictoryLayers { upper, lower });
        }
        let mut components = Vec::with_capacity(plan.components.len());
        for (position, component) in plan.components.into_iter().enumerate() {
            components.push(ComponentSolver::new(position, component)?);
        }
        let mut out = Self {
            components,
            variables: plan.variables,
            component_of: plan.component_of,
            crossings: plan.crossings,
            crossing_count: plan.crossing_count,
            couplings: plan.couplings,
            discovered: 1,
            position: 1,
            has_next: false,
            current: Fold3dOrdering {
                relations: Vec::new(),
                undetermined: Vec::new(),
                component_sizes: Vec::new(),
                crossings: Vec::new(),
                crossing_count: 0,
                variables: Vec::new(),
                component_of: Vec::new(),
                couplings: 0,
                current_case: 1,
                discovered_cases: 1,
                has_next: false,
            },
        };
        out.has_next = Self::lookahead(&out.components)?;
        out.current = out.assemble();
        Ok(out)
    }

    pub fn current(&self) -> &Fold3dOrdering {
        &self.current
    }

    pub fn can_advance(&self) -> bool {
        self.has_next
    }

    /// Whether [`Self::advance`] will land on another solution rather than wrap.
    ///
    /// **Answered by dry run, not by asking the digits.** `ComponentSolver`'s own
    /// `has_next` is the shipped enumerator's signal and it is *optimistic*: it
    /// says the permutation state moved, not that another solution is there. A
    /// digit can therefore say yes and then find nothing, at which point
    /// [`Self::advance`] treats it as exhausted and carries. OR-ing the
    /// optimistic flag across digits consequently claims a next solution at the
    /// very end of the stream — measured on `penguin_freeform`, which reported
    /// `find_another_overlap_valid` on solution 8 of 8.
    ///
    /// That is visible, not cosmetic. The flat path reports `false` on its last
    /// solution (`folding.rs`'s `overlap.found && next_subface > 0`), and the
    /// cycling UI labels a press "Back to first solution" off exactly this flag —
    /// so a 3D figure said "Another solution" and then silently wrapped.
    ///
    /// The odometer wraps iff **no** digit can really step, and the digits are
    /// independent solvers, so probing each in turn answers it. Only a digit
    /// whose optimistic flag is already set is cloned: an unset flag cannot step,
    /// and the usual case is that digit 0 can, so the usual cost is one component
    /// clone and one search per press.
    ///
    /// A probe that errors reads as "no next". The real [`Self::advance`] would
    /// surface the same error, and reporting a solution we cannot reach is the
    /// worse of the two wrong answers. A stop is not such an error: it stops the
    /// fold the probe belongs to.
    fn lookahead(components: &[ComponentSolver]) -> Result<bool, Cancelled> {
        for component in components.iter().filter(|component| component.has_next()) {
            match component.probe_next() {
                Ok(true) => return Ok(true),
                Err(error) if error.is_cancelled() => return Err(Cancelled),
                Ok(false) | Err(_) => {}
            }
        }
        Ok(false)
    }

    /// Move to the next solution, wrapping to the first when exhausted.
    ///
    /// Digit 0 is the component with the most variables, and it moves first: the
    /// alternative leaves the largest stack untouched and looks like nothing
    /// happened.
    ///
    /// A digit's `has_next` is the shipped enumerator's own signal and it is
    /// *optimistic* — it says the permutation state moved, not that another
    /// solution is there — so a digit that says yes and then finds nothing is
    /// exhausted rather than broken, and carries like any other. Which is
    /// exactly why the stream's own `has_next` cannot be the OR of them; see
    /// [`Self::lookahead`]. A digit that gives up looking carries too, since the
    /// others may still have solutions.
    ///
    /// Where you **are** and how many have been **seen** are two counters, and
    /// only the second is monotone. Deriving the first from the second gets the
    /// first lap right and every later one wrong: after a wrap the stream is
    /// showing solution 1 again, so the next press is solution 2, not solution
    /// 9. `the_solution_stream_wraps_and_keeps_wrapping` is the test, and it
    /// takes two laps to see it.
    pub fn advance(&mut self) -> Result<Advance, Fold3dOrderError> {
        let mut wrapped = true;
        for digit in 0..self.components.len() {
            if self.components[digit].step_on()? {
                wrapped = false;
                break;
            }
            self.components[digit].restart()?;
        }
        if wrapped {
            self.position = 1;
        } else {
            self.position += 1;
            self.discovered = self.discovered.max(self.position);
        }
        self.has_next = Self::lookahead(&self.components)?;
        self.current = self.assemble();
        Ok(if wrapped {
            Advance::WrappedToFirst
        } else {
            Advance::Next
        })
    }

    /// Each variable's answer, taken from the component that owns it.
    ///
    /// Two filters, and they are different questions. A relation over a pair that
    /// is **not** an ordering variable is cross-plane scaffolding — a cut carries
    /// no layer meaning and drawing it would be an invented stacking. A relation
    /// over a variable some **other** component happens to name is a relation
    /// derived without that variable's own constraints, and the owning component
    /// always decides it: the variable's pair sits in a subface (the census-cell
    /// postcondition), every pair of that subface is joined, so the subface lands
    /// in the owner and the search totally orders it.
    fn assemble(&self) -> Fold3dOrdering {
        let owner_of: BTreeMap<(usize, usize), usize> = self
            .variables
            .iter()
            .zip(&self.component_of)
            .map(|(variable, &component)| (variable.faces, component))
            .collect();
        let mut relations: BTreeMap<(usize, usize), bool> = BTreeMap::new();
        for component in &self.components {
            for relation in &component.current.relations {
                let (Some(&upper), Some(&lower)) = (
                    component.global_faces.get(relation.upper_face),
                    component.global_faces.get(relation.lower_face),
                ) else {
                    continue;
                };
                let key = (upper.min(lower), upper.max(lower));
                if owner_of.get(&key) != Some(&component.position) {
                    continue;
                }
                relations.insert(key, upper == key.0);
            }
        }
        let known: BTreeSet<(usize, usize)> = owner_of.keys().copied().collect();
        let mut out = Vec::new();
        for (&key, &upper_first) in &relations {
            out.push(if upper_first {
                HierarchyRelation {
                    upper_face: key.0,
                    lower_face: key.1,
                }
            } else {
                HierarchyRelation {
                    upper_face: key.1,
                    lower_face: key.0,
                }
            });
        }
        let undetermined: Vec<(usize, usize)> = known
            .iter()
            .filter(|pair| !relations.contains_key(pair))
            .copied()
            .collect();
        Fold3dOrdering {
            relations: out,
            undetermined,
            component_sizes: self
                .components
                .iter()
                .map(|component| component.variables)
                .collect(),
            crossings: self.crossings.clone(),
            crossing_count: self.crossing_count,
            variables: self.variables.clone(),
            component_of: self.component_of.clone(),
            couplings: self.couplings,
            current_case: self.position,
            discovered_cases: self.discovered,
            has_next: self.can_advance(),
        }
    }
}

/// One component's search state.
#[derive(Debug, Clone)]
struct ComponentSolver {
    position: usize,
    global_faces: Vec<usize>,
    variables: usize,
    input: ComponentInput,
    enumerator: WorkerOverlapEnumerator,
    current: InitialHierarchy,
    has_next: bool,
    first: bool,
}

impl ComponentSolver {
    fn new(position: usize, input: ComponentInput) -> Result<Self, Fold3dOrderError> {
        let enumerator = build_enumerator(position, &input)?;
        let mut out = Self {
            position,
            global_faces: input.global_faces.clone(),
            variables: input.variables,
            input,
            enumerator,
            current: InitialHierarchy {
                faces_total: 0,
                relations: Vec::new(),
            },
            has_next: false,
            first: true,
        };
        if !out.step()? {
            return Err(Fold3dOrderError::NoLayerOrder {
                component: out.position,
                faces: out.global_faces.len(),
                variables: out.variables,
            });
        }
        Ok(out)
    }

    /// [`Fold3dOrderEnumerator::lookahead`]'s dry run: is another solution
    /// actually reachable? Bounded, because nothing waits on the answer except a
    /// button label.
    fn probe_next(&self) -> Result<bool, Fold3dOrderError> {
        let mut probe = self.clone();
        probe
            .enumerator
            .set_iteration_budget(FOLD_3D_LOOKAHEAD_BUDGET);
        probe.step()
    }

    fn has_next(&self) -> bool {
        self.has_next
    }

    /// Advance to the next solution, reporting whether there was one.
    fn step(&mut self) -> Result<bool, Fold3dOrderError> {
        let first = self.first;
        self.first = false;
        let overlap = self
            .enumerator
            .possible_overlapping_search(first)
            .map_err(|error| search_error(self.position, &self.input, error))?;
        if !overlap.found {
            self.has_next = false;
            return Ok(false);
        }
        // Same reasoning as `search_error`: the odometer polls for a stop, so
        // discarding its error discards the cancel with it.
        self.has_next = self
            .enumerator
            .step_past_order()
            .map_err(|error| search_error(self.position, &self.input, error.into()))?;
        self.current = overlap.hierarchy;
        Ok(true)
    }

    /// [`Self::step`] to a further solution, for a caller with somewhere else to
    /// go when there is none, or none it can find.
    fn step_on(&mut self) -> Result<bool, Fold3dOrderError> {
        if !self.has_next() {
            return Ok(false);
        }
        match self.step() {
            Err(Fold3dOrderError::SearchExhausted { .. }) => Ok(false),
            stepped => stepped,
        }
    }

    fn restart(&mut self) -> Result<(), Fold3dOrderError> {
        self.enumerator = build_enumerator(self.position, &self.input)?;
        self.first = true;
        if self.step()? {
            return Ok(());
        }
        // The first pass found this solution, so replaying the same
        // deterministic stream has to find it again.
        Err(Fold3dOrderError::SearchFailed {
            component: self.position,
        })
    }
}

fn build_enumerator(
    position: usize,
    input: &ComponentInput,
) -> Result<WorkerOverlapEnumerator, Fold3dOrderError> {
    let reduced: Vec<usize> = (0..input.subfaces.len()).collect();
    WorkerOverlapEnumerator::from_subfaces(
        &input.subfaces,
        &reduced,
        &input.hierarchy,
        Some(&input.conditions),
    )
    // The 3D path's own conditions are what make this necessary: a coupling
    // contributes a condition over faces that only its synthetic subface
    // holds, and `prioritize_subfaces` leaves that subface outside the
    // valid prefix. Without promotion the condition is binding, unseen by every
    // guide map, and rejects every candidate forever. Flat callers do not set
    // this — see the field's documentation.
    .map(WorkerOverlapEnumerator::promoting_on_condition_contradiction)
    // The backstop. Nothing here is expected to approach it — see
    // `FOLD_3D_ITERATION_BUDGET` — but a 3D component that cannot settle must
    // end in a verdict rather than in the Stop button.
    .map(|enumerator| enumerator.within_iteration_budget(FOLD_3D_ITERATION_BUDGET))
    .map_err(|error| search_error(position, input, error))
}

/// Classify a search failure, **asking about the stop first**.
///
/// The wildcard below is the whole hazard: every cancel arm of
/// [`WorkerOverlapSearchError`] — its own, the one nested in `SubFace`, the one
/// nested in `AdditionalEstimation`, the one nested in `Setup` — falls into it
/// and comes out as `SearchFailed`, which [`Fold3dOrderError::is_cancelled`]
/// reports as *not* a cancel. `Fold3dSession::new` then takes its degrade path
/// instead of unwinding and mints a figure saying the layers cannot be ordered,
/// plus a handle, a canvas entry, an undo step and a dirty project. A cancel
/// unwinds; it never concludes.
///
/// `is_cancelled` already walks every nested arm correctly. The bug was only
/// that nothing called it.
///
/// The pair a contradiction names stays here. The search had guessed at other
/// pairs by then, so it is where one guess failed and not two layers that can
/// never be ordered; [`contradiction`] finds those.
fn search_error(
    component: usize,
    input: &ComponentInput,
    error: WorkerOverlapSearchError,
) -> Fold3dOrderError {
    if error.is_cancelled() {
        return Fold3dOrderError::Cancelled;
    }
    match error {
        WorkerOverlapSearchError::Exhausted { iterations } => Fold3dOrderError::SearchExhausted {
            component,
            iterations,
        },
        WorkerOverlapSearchError::AdditionalEstimation(
            AdditionalEstimationError::Contradiction { .. },
        ) => Fold3dOrderError::NoLayerOrder {
            component,
            faces: input.global_faces.len(),
            variables: input.variables,
        },
        _ => Fold3dOrderError::SearchFailed { component },
    }
}

/// One component, already renumbered into local face ids.
#[derive(Debug, Clone)]
struct ComponentInput {
    global_faces: Vec<usize>,
    variables: usize,
    subfaces: Vec<SubFace>,
    hierarchy: InitialHierarchy,
    conditions: EquivalenceConditionSet,
}

struct Plan {
    components: Vec<ComponentInput>,
    variables: Vec<OrderVariable>,
    component_of: Vec<usize>,
    crossings: Vec<Fold3dCrossing>,
    crossing_count: usize,
    couplings: usize,
}

/// Build every component's search input from the placed geometry, and the
/// relations `kept` ([`Fold3dOrderEnumerator::keeping`]).
fn plan(
    census: &Fold3dCensus,
    cells: &CellIndex,
    constraints: &Fold3dConstraints,
    kept: &[HierarchyRelation],
) -> Result<Plan, Fold3dOrderError> {
    let Groups {
        builders,
        variables,
        label,
        couplings,
    } = group(census, cells, constraints, Scope::Search { kept });

    let mut order: Vec<usize> = (0..builders.len()).collect();
    order.sort_by_key(|&group| {
        (
            std::cmp::Reverse(builders[group].variables),
            builders[group].global_faces.first().copied().unwrap_or(0),
        )
    });

    let mut position_of = vec![0usize; builders.len()];
    let mut components = Vec::with_capacity(order.len());
    for (position, group) in order.iter().copied().enumerate() {
        position_of[group] = position;
        components.push(builders[group].localise(position)?.closed()?);
    }
    let component_of: Vec<usize> = label.iter().map(|&group| position_of[group]).collect();
    Ok(Plan {
        components,
        variables,
        component_of,
        crossings: constraints.crossings.clone(),
        crossing_count: constraints.crossing_count,
        couplings,
    })
}

/// `error`, told as exactly as it can be: a problem that could not be put
/// together becomes the two layers that prove it has no answer, when there are
/// two such.
fn explain(
    error: Fold3dOrderError,
    census: &Fold3dCensus,
    cells: &CellIndex,
    constraints: &Fold3dConstraints,
) -> Result<Fold3dOrderError, Cancelled> {
    if error.contradicting_layers().is_some() {
        return Ok(error);
    }
    Ok(match contradiction(census, cells, constraints)? {
        Some((upper, lower)) => Fold3dOrderError::ContradictoryLayers { upper, lower },
        None => error,
    })
}

/// Two layers that each have to lie above the other, in global face ids. One
/// pair however many there are, as a flat fold reports it.
///
/// Every relation read here is forced by the paper, so both halves of the pair
/// are too. A pair that two creases settle outright comes before one that takes
/// the layers between them to see.
///
/// A coupling is followed as what it is, one pair's order giving another's, and
/// not through the cut the search reads it against. It can carry an order from
/// one component to another, so the components are closed again until nothing
/// new comes out. Only what is forced is followed: `None` is not a promise that
/// an order exists.
pub fn contradiction(
    census: &Fold3dCensus,
    cells: &CellIndex,
    constraints: &Fold3dConstraints,
) -> Result<Option<(usize, usize)>, Cancelled> {
    let groups = group(census, cells, constraints, Scope::Proof);
    let mut components = Vec::with_capacity(groups.builders.len());
    for (position, builder) in groups.builders.iter().enumerate() {
        match builder.localise(position) {
            Ok(component) => components.push(Some(component)),
            Err(error) if error.is_cancelled() => return Err(Cancelled),
            Err(error) => {
                if let Some(pair) = error.contradicting_layers() {
                    return Ok(Some(pair));
                }
                components.push(None);
            }
        }
    }

    let owner: BTreeMap<(usize, usize), usize> = groups
        .variables
        .iter()
        .zip(&groups.label)
        .map(|(variable, &group)| (variable.faces, group))
        .collect();
    let couplings: Vec<&Coupling> = constraints
        .couplings
        .iter()
        .filter(|coupling| {
            owner.contains_key(&ordered(coupling.first))
                && owner.contains_key(&ordered(coupling.second))
        })
        .collect();

    // Whether the lower-numbered face of a pair is the upper layer.
    let mut decided: BTreeMap<(usize, usize), bool> = BTreeMap::new();
    let mut open: BTreeSet<usize> = (0..components.len()).collect();
    while !open.is_empty() {
        for position in std::mem::take(&mut open) {
            let Some(component) = components[position].as_mut() else {
                continue;
            };
            if let Some(pair) = component.close_or_contradict()? {
                return Ok(Some(pair));
            }
            for relation in &component.hierarchy.relations {
                let upper = component.global_faces[relation.upper_face];
                let lower = component.global_faces[relation.lower_face];
                // Two faces that share no paper have no order for two components
                // to disagree about, whatever each made of its own conditions.
                if !owner.contains_key(&ordered((upper, lower))) {
                    continue;
                }
                if decide(&mut decided, upper, lower) == Some(false) {
                    return Ok(Some((upper, lower)));
                }
            }
        }
        for coupling in &couplings {
            for (from, to) in [
                (coupling.first, coupling.second),
                (coupling.second, coupling.first),
            ] {
                let Some(&low_is_upper) = decided.get(&ordered(from)) else {
                    continue;
                };
                let from_holds = low_is_upper == (from.0 < from.1);
                let (upper, lower) = if from_holds == coupling.same {
                    to
                } else {
                    (to.1, to.0)
                };
                match decide(&mut decided, upper, lower) {
                    Some(true) => {}
                    Some(false) => return Ok(Some((upper, lower))),
                    None => {
                        let position = owner[&ordered(to)];
                        if let Some(component) = components[position].as_mut()
                            && component.relate(upper, lower)
                        {
                            open.insert(position);
                        }
                    }
                }
            }
        }
    }
    Ok(None)
}

/// Record `upper` above `lower`: `None` when that is new, and otherwise whether
/// it agrees with what was already recorded.
fn decide(
    decided: &mut BTreeMap<(usize, usize), bool>,
    upper: usize,
    lower: usize,
) -> Option<bool> {
    let low_is_upper = upper < lower;
    match decided.entry(ordered((upper, lower))) {
        Entry::Occupied(entry) => Some(*entry.get() == low_is_upper),
        Entry::Vacant(entry) => {
            entry.insert(low_is_upper);
            None
        }
    }
}

/// Which constraints a problem is put together from.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum Scope<'a> {
    /// All of them, and the relations the caller keeps: what the search has to
    /// satisfy.
    Search { kept: &'a [HierarchyRelation] },
    /// Only what the paper forces. The search reads a coupling against a cut,
    /// which is a tie-break of ours, and a relation kept is the caller's own, so
    /// what follows from either proves nothing; [`contradiction`] follows the
    /// couplings themselves.
    Proof,
}

/// The ordering problem in the parts that can be solved on their own.
struct Groups {
    builders: Vec<Builder>,
    variables: Vec<OrderVariable>,
    /// Which builder each variable belongs to, aligned with `variables`.
    label: Vec<usize>,
    couplings: usize,
}

fn group(
    census: &Fold3dCensus,
    cells: &CellIndex,
    constraints: &Fold3dConstraints,
    scope: Scope<'_>,
) -> Groups {
    let (couples, kept) = match scope {
        Scope::Search { kept } => (true, kept),
        Scope::Proof => (false, &[][..]),
    };
    let variables: Vec<OrderVariable> = census
        .pairs
        .iter()
        .map(|pair| OrderVariable {
            faces: pair.faces,
            plane: pair.plane,
        })
        .collect();
    let slot: BTreeMap<(usize, usize), usize> = variables
        .iter()
        .enumerate()
        .map(|(index, variable)| (variable.faces, index))
        .collect();

    // A coupling is only real when both of its sides are ordering variables.
    // Two faces meeting a folded line on the same side normally overlap beside
    // it, but "normally" is not "always", and a condition over a pair the census
    // does not carry would order faces that share no paper.
    let couplings: Vec<&Coupling> = constraints
        .couplings
        .iter()
        .filter(|coupling| {
            couples
                && slot.contains_key(&ordered(coupling.first))
                && slot.contains_key(&ordered(coupling.second))
        })
        .collect();

    let mut union = UnionFind::new(variables.len());
    let join = |union: &mut UnionFind, faces: &[usize]| {
        let mut anchor: Option<usize> = None;
        for i in 0..faces.len() {
            for j in (i + 1)..faces.len() {
                let key = ordered((faces[i], faces[j]));
                let Some(&variable) = slot.get(&key) else {
                    continue;
                };
                match anchor {
                    None => anchor = Some(variable),
                    Some(first) => union.union(first, variable),
                }
            }
        }
    };
    for subface in &cells.subfaces {
        join(&mut union, &subface.face_ids);
    }
    for condition in &constraints.conditions.triple_conditions {
        join(&mut union, &[condition.a, condition.b, condition.d]);
    }
    for condition in &constraints.conditions.quadruple_conditions {
        join(
            &mut union,
            &[condition.a, condition.b, condition.c, condition.d],
        );
    }
    for coupling in &couplings {
        let (first, second) = (ordered(coupling.first), ordered(coupling.second));
        union.union(slot[&first], slot[&second]);
    }

    let (label, count) = union.labels();
    let mut members: Vec<Vec<usize>> = vec![Vec::new(); count];
    for (variable, &group) in label.iter().enumerate() {
        members[group].push(variable);
    }

    // Which faces each component carries. A face can be in **more than one** —
    // one panel with two flaps folded onto different parts of it is the everyday
    // case, and its two stacks share that face and touch nowhere else — so this
    // is a per-component membership set and never a face-to-component map.
    let mut component_faces: Vec<BTreeSet<usize>> = vec![BTreeSet::new(); count];
    for (variable, &group) in label.iter().enumerate() {
        component_faces[group].insert(variables[variable].faces.0);
        component_faces[group].insert(variables[variable].faces.1);
    }

    let mut builders: Vec<Builder> = component_faces
        .iter()
        .enumerate()
        .map(|(group, faces)| Builder {
            global_faces: faces.iter().copied().collect(),
            variables: members[group].len(),
            subfaces: Vec::new(),
            relations: Vec::new(),
            unruled: Vec::new(),
            conditions: EquivalenceConditionSet {
                triple_conditions: Vec::new(),
                quadruple_conditions: Vec::new(),
            },
        })
        .collect();

    // An item belongs to the component of the **ordering variables it
    // constrains**, which `join` above has already put in one component. Finding
    // it by looking each face up instead is the defect
    // `two_stacks_sharing_one_face_are_both_decided` exists for: a face shared by
    // two components resolves to whichever is found first, every item of the
    // other one then fails to match, and that component is handed no subfaces at
    // all — its search succeeds vacuously and its variable comes back
    // undetermined under a `Folded` verdict.
    //
    // The faces are still checked, but against the chosen component's membership
    // rather than used to choose it: an item naming a face that carries no
    // variable here constrains nothing this component can decide, and localising
    // it would trip the range check.
    let owner = |faces: &[usize]| -> Option<usize> {
        let mut found: Option<usize> = None;
        for i in 0..faces.len() {
            for j in (i + 1)..faces.len() {
                let Some(&variable) = slot.get(&ordered((faces[i], faces[j]))) else {
                    continue;
                };
                match found {
                    None => found = Some(label[variable]),
                    Some(first) if first == label[variable] => {}
                    // Unreachable while every item kind below is also passed to
                    // `join`. It refuses the item rather than picking a side,
                    // because picking one is how the defect above stayed silent.
                    Some(_) => return None,
                }
            }
        }
        let group = found?;
        faces
            .iter()
            .all(|face| component_faces[group].contains(face))
            .then_some(group)
    };

    for subface in &cells.subfaces {
        if let Some(group) = owner(&subface.face_ids) {
            builders[group].subfaces.push(subface.clone());
        }
    }
    for seed in &constraints.seeds {
        let pair = [seed.relation.upper_face, seed.relation.lower_face];
        if !slot.contains_key(&ordered((pair[0], pair[1]))) {
            continue;
        }
        if let Some(group) = owner(&pair) {
            builders[group].relations.push(*seed);
        }
    }
    for relation in kept {
        let pair = [relation.upper_face, relation.lower_face];
        if slot.contains_key(&ordered((pair[0], pair[1])))
            && let Some(group) = owner(&pair)
        {
            builders[group].unruled.push(*relation);
        }
    }
    for condition in &constraints.conditions.triple_conditions {
        if let Some(group) = owner(&[condition.a, condition.b, condition.d]) {
            builders[group]
                .conditions
                .triple_conditions
                .push(*condition);
        }
    }
    for condition in &constraints.conditions.quadruple_conditions {
        if let Some(group) = owner(&[condition.a, condition.b, condition.c, condition.d]) {
            builders[group]
                .conditions
                .quadruple_conditions
                .push(*condition);
        }
    }
    for coupling in &couplings {
        let faces = coupling.faces();
        let Some(group) = owner(&faces) else {
            continue;
        };
        builders[group].subfaces.push(SubFace { face_ids: faces });
        builders[group].unruled.extend(coupling.cut());
        let conditions = &mut builders[group].conditions;
        match coupling.condition {
            CouplingCondition::Quadruple(condition) => {
                conditions.quadruple_conditions.push(condition);
            }
            CouplingCondition::Triple(condition) => conditions.triple_conditions.push(condition),
        }
    }

    Groups {
        builders,
        variables,
        label,
        couplings: couplings.len(),
    }
}

struct Builder {
    global_faces: Vec<usize>,
    variables: usize,
    subfaces: Vec<SubFace>,
    relations: Vec<Fold3dSeed>,
    /// Relations no geometric rule gives: a coupling's cut, and those the
    /// caller keeps.
    unruled: Vec<HierarchyRelation>,
    conditions: EquivalenceConditionSet,
}

impl Builder {
    fn localise(&self, position: usize) -> Result<ComponentInput, Fold3dOrderError> {
        let faces_total = self.global_faces.len();
        let local: BTreeMap<usize, usize> = self
            .global_faces
            .iter()
            .enumerate()
            .map(|(index, &face)| (face, index))
            .collect();
        let map = |face: usize| -> Result<usize, Fold3dOrderError> {
            local
                .get(&face)
                .copied()
                .ok_or(Fold3dOrderError::FaceIdOutOfRange {
                    component: position,
                    face,
                    faces_total,
                })
        };

        let mut subfaces = Vec::with_capacity(self.subfaces.len());
        for subface in &self.subfaces {
            let mut face_ids = Vec::with_capacity(subface.face_ids.len());
            for &face in &subface.face_ids {
                face_ids.push(map(face)?);
            }
            face_ids.sort_unstable();
            subfaces.push(SubFace { face_ids });
        }

        // Determinations first, and each pair checked against the rules that
        // already decided it. The shipped table builder discards `infer_above`'s
        // error, so two rules that disagree would otherwise leave whichever came
        // first in the vector standing — a definite, silent, order-dependent
        // answer — and `normalized_pair`-style role assignment would inherit it.
        let mut relations = Vec::with_capacity(self.relations.len() + self.unruled.len());
        let mut decided: BTreeMap<(usize, usize), (bool, SeedKind, usize)> = BTreeMap::new();
        for seed in &self.relations {
            let (upper, lower) = (
                map(seed.relation.upper_face)?,
                map(seed.relation.lower_face)?,
            );
            let key = (upper.min(lower), upper.max(lower));
            let upper_first = upper == key.0;
            match decided.get(&key) {
                Some(&(existing, kind, line)) if existing != upper_first => {
                    return Err(Fold3dOrderError::ContradictorySeeds {
                        upper: seed.relation.upper_face,
                        lower: seed.relation.lower_face,
                        first: (seed.kind, seed.line),
                        second: (kind, line),
                    });
                }
                Some(_) => {}
                None => {
                    decided.insert(key, (upper_first, seed.kind, seed.line));
                }
            }
            relations.push(HierarchyRelation {
                upper_face: upper,
                lower_face: lower,
            });
        }
        for relation in &self.unruled {
            relations.push(HierarchyRelation {
                upper_face: map(relation.upper_face)?,
                lower_face: map(relation.lower_face)?,
            });
        }
        let hierarchy = InitialHierarchy {
            faces_total,
            relations,
        };
        // The cross-slot scaffolding, or a relation kept, can only disagree with
        // another or with a determination, and neither names a geometric rule, so
        // this arm reports the pair alone.
        validate_initial_hierarchy(&hierarchy).map_err(|error| match error {
            // Kept off the `ContradictorySeeds` path: that arm reports two faces
            // as geometrically irreconcilable, which a cancel is not.
            AdditionalEstimationError::Cancelled => Fold3dOrderError::Cancelled,
            AdditionalEstimationError::Contradiction {
                upper_face,
                lower_face,
            } => Fold3dOrderError::ContradictorySeeds {
                upper: self
                    .global_faces
                    .get(upper_face)
                    .copied()
                    .unwrap_or(upper_face),
                lower: self
                    .global_faces
                    .get(lower_face)
                    .copied()
                    .unwrap_or(lower_face),
                first: (SeedKind::Cut, usize::MAX),
                second: (SeedKind::Cut, usize::MAX),
            },
            // `FoldSetupError` carries its own cancel arms, so this cannot be a
            // bare wildcard either — see `search_error`.
            AdditionalEstimationError::Setup(setup) if setup.is_cancelled() => {
                Fold3dOrderError::Cancelled
            }
            AdditionalEstimationError::Setup(_) => Fold3dOrderError::SearchFailed {
                component: position,
            },
        })?;

        let mut conditions = EquivalenceConditionSet {
            triple_conditions: Vec::with_capacity(self.conditions.triple_conditions.len()),
            quadruple_conditions: Vec::with_capacity(self.conditions.quadruple_conditions.len()),
        };
        for condition in &self.conditions.triple_conditions {
            conditions.triple_conditions.push(EquivalenceCondition {
                a: map(condition.a)?,
                b: map(condition.b)?,
                c: map(condition.c)?,
                d: map(condition.d)?,
            });
        }
        for condition in &self.conditions.quadruple_conditions {
            conditions.quadruple_conditions.push(EquivalenceCondition {
                a: map(condition.a)?,
                b: map(condition.b)?,
                c: map(condition.c)?,
                d: map(condition.d)?,
            });
        }

        Ok(ComponentInput {
            global_faces: self.global_faces.clone(),
            variables: self.variables,
            subfaces,
            hierarchy,
            conditions,
        })
    }
}

impl ComponentInput {
    /// Oriedita's setup-time `removeMode` additional-estimation round over the
    /// component, exactly as `overlap_enumerator_from_segments` runs it for the
    /// flat path: every relation the given ones force, and the conditions that
    /// are still open after it.
    ///
    /// The pass prunes conditions in place, so it works on a copy. A condition
    /// it dropped is implied by its own closure and has to come back when that
    /// closure is thrown away.
    fn closure(
        &self,
    ) -> Result<(InitialHierarchy, EquivalenceConditionSet), AdditionalEstimationError> {
        let face_ids: Vec<Vec<usize>> = self
            .subfaces
            .iter()
            .map(|subface| subface.face_ids.clone())
            .collect();
        let mut conditions = self.conditions.clone();
        let hierarchy = close_hierarchy_with_removal(&self.hierarchy, face_ids, &mut conditions)?;
        Ok((hierarchy, conditions))
    }

    /// Hand the search the closed hierarchy instead of the raw seeds.
    ///
    /// **This is a speed change that must not become an answer change.** The pass
    /// is the flat path's, but the input is not: this component's conditions
    /// include one synthetic condition per coupling, over three or four faces
    /// that only the coupling's synthetic subface holds, and its initial
    /// hierarchy carries the cross-slot cut relations that scaffold that subface.
    /// Those cuts are a tie-break, not geometry, so an
    /// `AdditionalEstimationError::Contradiction` raised while closing over them
    /// says the scaffolding disagrees with itself — **not** that the user's paper
    /// admits no stacking. Promoting it to a verdict would trade the false
    /// negative this pass exists to remove for a new one, so the pass is
    /// discarded on contradiction and the search runs on the raw seeds exactly as
    /// it does today. Only a cancel escapes.
    fn closed(mut self) -> Result<Self, Fold3dOrderError> {
        match self.closure() {
            Ok((hierarchy, conditions)) => {
                self.hierarchy = hierarchy;
                self.conditions = conditions;
                Ok(self)
            }
            Err(error) if error.is_cancelled() => Err(Fold3dOrderError::Cancelled),
            Err(_) => Ok(self),
        }
    }

    /// Add `upper` above `lower`, given as global face ids. `false` when this
    /// component does not hold both.
    fn relate(&mut self, upper: usize, lower: usize) -> bool {
        let local = |face: usize| self.global_faces.binary_search(&face).ok();
        let (Some(upper_face), Some(lower_face)) = (local(upper), local(lower)) else {
            return false;
        };
        self.hierarchy.relations.push(HierarchyRelation {
            upper_face,
            lower_face,
        });
        true
    }

    /// Close the given relations in place, or name two layers they put above
    /// each other both ways, in global face ids. Only a proof when every
    /// relation is ([`Scope::Proof`]).
    fn close_or_contradict(&mut self) -> Result<Option<(usize, usize)>, Cancelled> {
        match self.closure() {
            Ok((hierarchy, conditions)) => {
                self.hierarchy = hierarchy;
                self.conditions = conditions;
                Ok(None)
            }
            Err(AdditionalEstimationError::Contradiction {
                upper_face,
                lower_face,
            }) => Ok(self
                .global_faces
                .get(upper_face)
                .copied()
                .zip(self.global_faces.get(lower_face).copied())),
            Err(error) if error.is_cancelled() => Err(Cancelled),
            Err(_) => Ok(None),
        }
    }
}

fn ordered(pair: (usize, usize)) -> (usize, usize) {
    (pair.0.min(pair.1), pair.0.max(pair.1))
}

/// Union-find whose labels are assigned in ascending order of each component's
/// lowest member, so nothing downstream depends on a hash iteration order.
struct UnionFind {
    parent: Vec<usize>,
}

impl UnionFind {
    fn new(size: usize) -> Self {
        Self {
            parent: (0..size).collect(),
        }
    }

    fn find(&mut self, mut node: usize) -> usize {
        while self.parent[node] != node {
            self.parent[node] = self.parent[self.parent[node]];
            node = self.parent[node];
        }
        node
    }

    fn union(&mut self, a: usize, b: usize) {
        let (a, b) = (self.find(a), self.find(b));
        if a != b {
            self.parent[a.max(b)] = a.min(b);
        }
    }

    fn labels(&mut self) -> (Vec<usize>, usize) {
        let mut label_of: BTreeMap<usize, usize> = BTreeMap::new();
        let mut out = Vec::with_capacity(self.parent.len());
        for node in 0..self.parent.len() {
            let root = self.find(node);
            let next = label_of.len();
            out.push(*label_of.entry(root).or_insert(next));
        }
        (out, label_of.len())
    }
}

/// Solve a segment set's layer order end to end, applying no admission gate.
///
/// The measurement path, mirroring [`census_placement`]: it takes a placement
/// rather than an admission so the ordering is reachable on fixtures the gate
/// refuses, which is where several of these errors actually fire.
pub fn order_segments(
    placement: &Placement3d,
    tolerances: Fold3dTolerances,
) -> Result<Fold3dOrdering, Fold3dOrderError> {
    let (index, census) = census_placement(placement, tolerances);
    order_placement(placement, &index, &census, tolerances)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::folding3d::census::CoplanarPair;
    use crate::folding3d::conflicts::Fold3dConflicts;

    fn builder(global_faces: Vec<usize>, subface: Vec<usize>) -> Builder {
        Builder {
            global_faces,
            variables: 1,
            subfaces: vec![SubFace { face_ids: subface }],
            relations: Vec::new(),
            unruled: Vec::new(),
            conditions: EquivalenceConditionSet {
                triple_conditions: Vec::new(),
                quadruple_conditions: Vec::new(),
            },
        }
    }

    /// The range check fires rather than being dead code.
    ///
    /// It exists because the measured alternative is silent: the shipped search
    /// reports `found = true` with the out-of-range face missing from every
    /// stack and no error at all (see
    /// `an_out_of_range_face_id_makes_the_shipped_search_lie` in
    /// `tests/folding3d_order.rs`). A guard against a hazard nobody has
    /// demonstrated is worth nothing, and one nothing exercises is worth less.
    #[test]
    fn the_face_id_range_check_fires() {
        let good = builder(vec![4, 9], vec![4, 9]);
        assert!(good.localise(0).is_ok());

        let bad = builder(vec![4, 9], vec![4, 11]);
        assert_eq!(
            bad.localise(0).err(),
            Some(Fold3dOrderError::FaceIdOutOfRange {
                component: 0,
                face: 11,
                faces_total: 2,
            })
        );
    }

    /// Local ids are dense from zero, which is what `faces_total` has to mean.
    #[test]
    fn localising_renumbers_into_a_dense_range() {
        let component = builder(vec![7, 20, 41], vec![7, 41])
            .localise(0)
            .expect("localised");
        assert_eq!(component.hierarchy.faces_total, 3);
        assert_eq!(component.subfaces[0].face_ids, vec![0, 2]);
        assert_eq!(component.global_faces, vec![7, 20, 41]);
    }

    /// Two rules that disagree are caught before any table is built, and the
    /// error names both of them.
    #[test]
    fn opposed_determinations_are_refused_with_both_rules_named() {
        let mut component = builder(vec![0, 1], vec![0, 1]);
        component.relations = vec![
            Fold3dSeed {
                relation: HierarchyRelation {
                    upper_face: 0,
                    lower_face: 1,
                },
                kind: SeedKind::FullFold,
                line: 3,
            },
            Fold3dSeed {
                relation: HierarchyRelation {
                    upper_face: 1,
                    lower_face: 0,
                },
                kind: SeedKind::Wall,
                line: 8,
            },
        ];
        assert_eq!(
            component.localise(0).err(),
            Some(Fold3dOrderError::ContradictorySeeds {
                upper: 1,
                lower: 0,
                first: (SeedKind::Wall, 8),
                second: (SeedKind::FullFold, 3),
            })
        );
    }

    fn relation(upper_face: usize, lower_face: usize) -> HierarchyRelation {
        HierarchyRelation {
            upper_face,
            lower_face,
        }
    }

    /// Pairs of layers that touch nothing but each other, so each pair is a
    /// component of its own until a condition joins it to another.
    fn stacked(pairs: &[(usize, usize)]) -> (Fold3dCensus, CellIndex, Fold3dConstraints) {
        let faces: BTreeSet<usize> = pairs.iter().flat_map(|&(a, b)| [a, b]).collect();
        let census = Fold3dCensus {
            pairs: pairs
                .iter()
                .map(|&faces| CoplanarPair {
                    plane: 0,
                    faces,
                    area: 1.0,
                    edge_adjacent: false,
                })
                .collect(),
            plane_count: 1,
            patch_count: 1,
            face_count: faces.len(),
            overlapping_pair_count: pairs.len(),
            non_adjacent_pair_count: pairs.len(),
            faces_in_overlap: faces.len(),
            full_fold_creases: 0,
            full_fold_pairs: 0,
            min_accepted_area_relative: Some(1.0),
            max_rejected_area_relative: 0.0,
        };
        let cells = CellIndex {
            cells: Vec::new(),
            subfaces: pairs
                .iter()
                .map(|&(a, b)| SubFace {
                    face_ids: vec![a, b],
                })
                .collect(),
            subface_plane: vec![0; pairs.len()],
            groups: pairs.len(),
            components: pairs.len(),
            cells_below_bar: 0,
        };
        let constraints = Fold3dConstraints {
            seeds: Vec::new(),
            conditions: EquivalenceConditionSet {
                triple_conditions: Vec::new(),
                quadruple_conditions: Vec::new(),
            },
            couplings: Vec::new(),
            crossings: Vec::new(),
            crossing_count: 0,
            conflicts: Fold3dConflicts::default(),
            full_fold_seeds: 0,
            wall_seeds: 0,
        };
        (census, cells, constraints)
    }

    /// Two layers with one more order to come, and no steps to look past it.
    fn out_of_steps() -> ComponentSolver {
        let input = builder(vec![0, 1], vec![0, 1]).localise(0).expect("input");
        let mut component = ComponentSolver::new(0, input).expect("two layers");
        component.enumerator = WorkerOverlapEnumerator::out_of_steps_after_this_order();
        component
    }

    /// A component that gives up looking for its next order is done, as one that
    /// has looked everywhere is: another one moves, or the stream wraps.
    #[test]
    fn a_component_that_gives_up_lets_another_one_move() {
        let (census, cells, constraints) = stacked(&[(0, 1), (2, 3)]);
        let mut stream =
            Fold3dOrderEnumerator::with_constraints(&census, &cells, &constraints).expect("stacks");
        let first = stream.current().relations.clone();
        assert!(stream.can_advance());

        stream.components[0].enumerator.set_iteration_budget(0);
        assert_eq!(stream.advance(), Ok(Advance::Next));
        let second = stream.current().relations.clone();
        assert_eq!(second[0], first[0], "the pair that gave up is where it was");
        assert_ne!(second[1], first[1], "the other pair moved");

        stream.components[0].enumerator.set_iteration_budget(0);
        assert_eq!(stream.advance(), Ok(Advance::WrappedToFirst));
        assert_eq!(stream.current().relations, first);
    }

    /// Giving up on the order after this one is no reason to lose this one.
    #[test]
    fn a_component_out_of_steps_keeps_the_order_it_found() {
        let mut component = out_of_steps();
        assert_eq!(component.step(), Ok(true));
        assert!(!component.has_next());
    }

    /// Whether there is another order is a search too, and a stop during it is a
    /// stop. Read as "there is none", it would finish the fold the user stopped
    /// and tell them so.
    #[test]
    fn a_stop_while_looking_ahead_is_a_stop() {
        struct Stopped;
        impl crate::cancel::CancelSource for Stopped {
            fn cancelled_run(&self) -> u32 {
                1
            }
        }
        let components = [out_of_steps()];
        assert_eq!(Fold3dOrderEnumerator::lookahead(&components), Ok(true));
        let _bound = crate::cancel::bind(Some(crate::cancel::CancelHandle::new(
            std::sync::Arc::new(Stopped),
            crate::cancel::RunId::new(1).expect("non-zero"),
        )));
        assert_eq!(
            Fold3dOrderEnumerator::lookahead(&components),
            Err(Cancelled)
        );
    }

    /// Two parts of a figure may each say something about two faces that share
    /// no paper, and disagree: there is no order between those two to get wrong.
    /// The search ignores it ([`Fold3dOrderEnumerator::assemble`]), and so must
    /// the proof that there is nothing to search for.
    #[test]
    fn faces_that_share_no_paper_contradict_nothing() {
        // The first condition puts 0 over 1 by way of 2 and 3, the second puts 1
        // over 0 by way of 4 and 5, and 0 and 1 never lie on each other.
        let (census, cells, mut constraints) = stacked(&[(0, 3), (0, 4), (1, 2), (1, 5)]);
        let across = |a, b, c, d| EquivalenceCondition { a, b, c, d };
        constraints.conditions.quadruple_conditions = vec![across(0, 2, 3, 1), across(1, 4, 5, 0)];
        constraints.seeds = [(0, 3), (2, 1), (1, 5), (4, 0)]
            .into_iter()
            .enumerate()
            .map(|(line, (upper, lower))| Fold3dSeed {
                relation: relation(upper, lower),
                kind: SeedKind::FullFold,
                line,
            })
            .collect();
        assert_eq!(contradiction(&census, &cells, &constraints), Ok(None));
        let ordering = Fold3dOrderEnumerator::with_constraints(&census, &cells, &constraints)
            .expect("an order exists")
            .current()
            .clone();
        assert_eq!(
            ordering.relations,
            [
                relation(0, 3),
                relation(4, 0),
                relation(2, 1),
                relation(1, 5)
            ]
        );
    }

    /// A cancel must be recognisable through the `Cells` nesting, which is a real
    /// route (`wire.rs` maps it) and which the shallow predicate missed. Missing
    /// it sends a stop to the user as `fold_3d_failed` — an error toast about
    /// their crease pattern — because `is_cancelled` is the sole guard on the two
    /// hand-built `EngineError` sites in `session.rs`.
    #[test]
    fn a_cancel_is_recognised_through_the_cells_nesting() {
        assert!(Fold3dOrderError::Cancelled.is_cancelled());
        assert!(Fold3dOrderError::Cells(CellError::Cancelled).is_cancelled());
        assert!(
            !Fold3dOrderError::Cells(CellError::ArrangementRefused {
                plane: 0,
                first_face: 0,
                faces: 2,
            })
            .is_cancelled()
        );
        assert!(
            !Fold3dOrderError::NoLayerOrder {
                component: 0,
                faces: 2,
                variables: 1,
            }
            .is_cancelled()
        );
    }
}
