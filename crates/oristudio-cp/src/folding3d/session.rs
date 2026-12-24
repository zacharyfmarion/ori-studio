//! The stateful object behind a 3D folded-figure handle.
//!
//! **Ori Studio native.** See [`crate::folding3d`].
//!
//! This is the one place the five earlier stages are composed, and it is
//! deliberately the *only* one: a caller that wanted a placement, a census and
//! an ordering would otherwise have to know the order they run in and which of
//! them may be skipped, and two callers knowing that is two callers to keep in
//! step.
//!
//! # What the boundary promises, and what it does not
//!
//! It promises a **stream contract** and says nothing about how enumeration is
//! implemented: deterministic, forward-only, restartable from the beginning,
//! with a monotone discovered count and a repeatable wrap. Solution *N* is the
//! same solution on every run of the same segments — components are ordered by
//! variable count with ties broken by lowest member face, and nothing in the
//! search reaches a hash iteration.
//!
//! It does **not** promise a layer order. When the ordering solver cannot
//! answer, that is the third arm of the verdict and not a refusal: the figure
//! still places, still draws, and every cell it could not decide is annotated.
//! The stream then has exactly one element.
//!
//! # Refusal versus verdict
//!
//! [`Fold3dRefusal`] means *no figure*. [`crate::folding3d::wire::Fold3dVerdict`]
//! means *a figure, and here is what is true about it*. They are different types
//! because they have different consequences at the UI: a refusal offers the
//! inline simulator, a verdict draws.

use crate::cancel::Cancelled;
use crate::folding::FoldedFigureModel;
use crate::folding3d::admit::{Admission, admit_with};
use crate::folding3d::aux_lines::{Folded3dAuxLines, folded3d_aux_lines};
use crate::folding3d::cells::CellIndex;
use crate::folding3d::census::{
    Fold3dCensus, census_placement, folded_line_index, tolerance_refusal,
};
use crate::folding3d::conflicts::Fold3dConflicts;
use crate::folding3d::constraints::{Fold3dConstraints, build_constraints};
use crate::folding3d::face_crossing::face_crossings;
use crate::folding3d::given::{
    Fold3dGivenOrder, GIVEN_ORDER_MAX_BYTES, GivenOrderError, given_figure,
};
use crate::folding3d::interchange::{FoldedFormTooLarge, folded_form_frame};
use crate::folding3d::model::{Folded3dRenderModel, RenderModelError, render_model};
use crate::folding3d::order::{
    Advance, Fold3dOrderEnumerator, Fold3dOrderError, Fold3dOrdering, explain,
};
use crate::folding3d::placement::Placement3d;
use crate::folding3d::planes::PlaneIndex;
use crate::folding3d::snapshot::{Crossings, Fold3dSnapshot, snapshot};
use crate::folding3d::{Fold3dRefusal, Fold3dTolerances};
use crate::geometry::LineSegment;
use treemaker_fold::FoldDocument;

/// Why a 3D fold could not be produced or stepped.
///
/// [`Self::Render`] is an internal invariant of
/// [`crate::folding3d::model::render_model`] and is not expected to be
/// reachable; it exists because the alternative in this pipeline is never a
/// crash but a plausible picture.
#[derive(Debug, Clone, Copy, PartialEq)]
pub enum Fold3dSessionError {
    Refused(Fold3dRefusal),
    Order(Fold3dOrderError),
    Render(RenderModelError),
    /// The order given with the creases does not describe them
    /// ([`Fold3dSession::with_given_order`]).
    Given(GivenOrderError),
    /// The user stopped the fold.
    ///
    /// Separate from `Refused` because the entry point turns a refusal into an
    /// `Ok(Refused)` *result* — the "can't fold this in 3D, simulate instead?"
    /// dialog — and a cancel must not open that.
    Cancelled,
}

impl From<crate::folding3d::Fold3dPlacementError> for Fold3dSessionError {
    fn from(error: crate::folding3d::Fold3dPlacementError) -> Self {
        match error {
            crate::folding3d::Fold3dPlacementError::Refused(refusal) => Self::Refused(refusal),
            crate::folding3d::Fold3dPlacementError::Cancelled => Self::Cancelled,
        }
    }
}

impl From<crate::cancel::Cancelled> for Fold3dSessionError {
    fn from(_: crate::cancel::Cancelled) -> Self {
        Self::Cancelled
    }
}

impl Fold3dSessionError {
    /// Whether this is the user stopping, at any depth.
    pub fn is_cancelled(&self) -> bool {
        match self {
            Self::Cancelled => true,
            Self::Order(order) => order.is_cancelled(),
            Self::Refused(_) | Self::Render(_) | Self::Given(_) => false,
        }
    }
}

impl std::fmt::Display for Fold3dSessionError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            Self::Refused(refusal) => refusal.fmt(f),
            Self::Order(error) => error.fmt(f),
            Self::Render(error) => error.fmt(f),
            Self::Given(error) => write!(f, "the given layer order does not fit: {error}"),
            Self::Cancelled => write!(f, "the fold was cancelled"),
        }
    }
}

impl std::error::Error for Fold3dSessionError {}

impl From<Fold3dRefusal> for Fold3dSessionError {
    fn from(refusal: Fold3dRefusal) -> Self {
        Self::Refused(refusal)
    }
}

impl From<RenderModelError> for Fold3dSessionError {
    fn from(error: RenderModelError) -> Self {
        Self::Render(error)
    }
}

impl From<Fold3dOrderError> for Fold3dSessionError {
    fn from(error: Fold3dOrderError) -> Self {
        Self::Order(error)
    }
}

/// One 3D folded figure, and its stream of layer orders.
#[derive(Debug, Clone)]
pub struct Fold3dSession {
    admission: Admission,
    index: PlaneIndex,
    census: Fold3dCensus,
    cells: CellIndex,
    model: FoldedFigureModel,
    /// `None` when the ordering solver could not answer; `order_error` says why
    /// and the verdict carries it. Exactly one of the two is `Some`, unless
    /// the order was given.
    enumerator: Option<Fold3dOrderEnumerator>,
    order_error: Option<Fold3dOrderError>,
    /// The order the creases came with ([`Self::with_given_order`]), and that
    /// order read against this placement. No search runs then: `enumerator`
    /// is `None`, and `order_error` is `Some` only when the arrangement did
    /// not trace, so there was nothing to stack.
    given: Option<(Fold3dGivenOrder, Fold3dOrdering)>,
    /// What no layer order repairs: counted for the snapshot, and marked on
    /// every solution's render model.
    crossings: Crossings,
    conflicts: Fold3dConflicts,
    render: Folded3dRenderModel,
}

/// What every 3D figure measures before it is ordered: the admitted
/// placement, its planes and census, and its arrangement, or why the
/// arrangement did not trace.
struct Measured {
    admission: Admission,
    index: PlaneIndex,
    census: Fold3dCensus,
    cells: CellIndex,
    cells_error: Option<Fold3dOrderError>,
}

impl Fold3dSession {
    /// Place, measure and order a segment set.
    ///
    /// Takes the segments and nothing else besides the starting face and the
    /// display model — never a document plus a slice of it, which is the shape
    /// of the bug where the two disagree about what is being folded.
    pub fn new(
        segments: &[LineSegment],
        starting_face_id: i32,
        model: FoldedFigureModel,
    ) -> Result<Self, Fold3dSessionError> {
        Self::with_tolerances(segments, starting_face_id, model, Fold3dTolerances::DEFAULT)
    }

    /// Place and measure a segment set, and draw it with the layer order it
    /// came with rather than searching for one (`crate::folding3d::given`).
    ///
    /// The placement, planes and census are the ones [`Self::new`] makes of
    /// the same segments. The order is read against them
    /// ([`crate::folding3d::given::given_ordering`]) and is the figure's only
    /// solution: there is no next one, and [`Self::advance`] stays where it
    /// is. An order that does not fit the creases is
    /// [`Fold3dSessionError::Given`]. An order that came with its cells is
    /// stacked on those ([`given_figure`]), and no arrangement is traced;
    /// one without traces the arrangement [`Self::new`] does, and an
    /// arrangement that does not trace is the verdict it is for a searched
    /// figure. A cell holding a
    /// pair the order leaves out is reported undetermined, never tie-broken.
    /// Faces that pass through each other are reported whatever the order says;
    /// a crease that passes through paper is not looked for, since that comes
    /// out of the constraints only a search builds.
    /// An order too large for the figure to keep is refused first, before
    /// anything is measured ([`GivenOrderError::TooLarge`],
    /// [`GIVEN_ORDER_MAX_BYTES`]).
    pub fn with_given_order(
        segments: &[LineSegment],
        starting_face_id: i32,
        model: FoldedFigureModel,
        given: Fold3dGivenOrder,
    ) -> Result<Self, Fold3dSessionError> {
        let bytes = given.encoded_len();
        if bytes > GIVEN_ORDER_MAX_BYTES {
            return Err(Fold3dSessionError::Given(GivenOrderError::TooLarge {
                bytes,
                budget: GIVEN_ORDER_MAX_BYTES,
            }));
        }
        let tolerances = Fold3dTolerances::DEFAULT;
        let (admission, index, census) = place(segments, starting_face_id, tolerances)?;
        let (ordering, given_cells) = given_figure(&admission.placement, &index, &given)
            .map_err(Fold3dSessionError::Given)?;
        let (cells, cells_error) = match given_cells {
            Some(cells) => (cells, None),
            None => arrange(&admission, &index, &census, tolerances)?,
        };
        let conflicts = face_crossings(&admission.placement, &index, tolerances)?;
        let crossings = Crossings {
            face_count: conflicts.line_count(),
            ..Crossings::default()
        };
        let render = render_model(
            &admission.placement,
            &index,
            &cells,
            cells_error.is_none().then_some(&ordering),
            &conflicts,
        )?;
        Ok(Self {
            admission,
            index,
            census,
            cells,
            model,
            enumerator: None,
            order_error: cells_error,
            given: Some((given, ordering)),
            crossings,
            conflicts,
            render,
        })
    }

    pub fn with_tolerances(
        segments: &[LineSegment],
        starting_face_id: i32,
        model: FoldedFigureModel,
        tolerances: Fold3dTolerances,
    ) -> Result<Self, Fold3dSessionError> {
        let Measured {
            admission,
            index,
            census,
            cells,
            cells_error: mut order_error,
        } = measure(segments, starting_face_id, tolerances)?;
        let lines = folded_line_index(&admission.placement, &index, tolerances);
        let constraints = build_constraints(&admission.placement, &index, &lines, tolerances);
        let (crossings, mut conflicts) =
            self_crossings(&admission.placement, &index, &constraints, tolerances)?;
        let enumerator = if order_error.is_some() {
            None
        } else {
            match Fold3dOrderEnumerator::with_constraints(&census, &cells, &constraints) {
                Ok(enumerator) => Some(enumerator),
                Err(error) if error.is_cancelled() => return Err(Fold3dSessionError::Cancelled),
                Err(error) => {
                    let error = explain(error, &census, &cells, &constraints)?;
                    if let Some(pair) = error.contradicting_layers() {
                        conflicts.contradict(pair);
                    }
                    order_error = Some(error);
                    None
                }
            }
        };

        let render = render_model(
            &admission.placement,
            &index,
            &cells,
            enumerator.as_ref().map(Fold3dOrderEnumerator::current),
            &conflicts,
        )?;

        Ok(Self {
            admission,
            index,
            census,
            cells,
            model,
            enumerator,
            order_error,
            given: None,
            crossings,
            conflicts,
            render,
        })
    }

    /// The scalars, for this solution.
    pub fn snapshot(&self) -> Fold3dSnapshot {
        snapshot(
            self.model.clone(),
            &self.admission,
            &self.index,
            &self.census,
            &self.cells,
            self.ordering(),
            &self.crossings,
            &self.render,
            self.given.as_ref().map(|(given, _)| given),
        )
    }

    /// `segments`' auxiliary lines carried onto this figure's faces — see
    /// [`crate::folding3d::aux_lines`]. The same for every solution: a layer
    /// order decides which piece is seen, not where it is.
    pub fn aux_lines(&self, segments: &[LineSegment]) -> Folded3dAuxLines {
        folded3d_aux_lines(&self.admission.placement, segments)
    }

    /// The geometry, for this solution.
    ///
    /// A borrow rather than a build: it is emitted once per fold and once per
    /// [`Self::advance`], and there is deliberately no per-frame way to ask for
    /// it.
    pub fn render_model(&self) -> &Folded3dRenderModel {
        &self.render
    }

    /// This solution as a FOLD `foldedForm` frame.
    ///
    /// Interchange, not a second render path — see
    /// [`crate::folding3d::interchange`] for what it carries and what it
    /// deliberately refuses to claim. Built on demand rather than held, because
    /// it is written once per export and nothing reads it in between.
    pub fn folded_form_frame(
        &self,
        title: Option<String>,
    ) -> Result<FoldDocument, FoldedFormTooLarge> {
        folded_form_frame(
            &self.admission.placement,
            &self.index,
            self.ordering().ok(),
            title,
        )
    }

    /// Replace the display model. Geometry and ordering are untouched.
    pub fn set_model(&mut self, model: FoldedFigureModel) {
        self.model = model;
    }

    pub fn model(&self) -> &FoldedFigureModel {
        &self.model
    }

    pub fn admission(&self) -> &Admission {
        &self.admission
    }

    pub fn planes(&self) -> &PlaneIndex {
        &self.index
    }

    pub fn census(&self) -> &Fold3dCensus {
        &self.census
    }

    /// Whether another solution is reachable without wrapping.
    pub fn can_advance(&self) -> bool {
        self.enumerator
            .as_ref()
            .is_some_and(Fold3dOrderEnumerator::can_advance)
    }

    /// Step to the next solution, wrapping to the first when exhausted.
    ///
    /// With no ordering there is exactly one state, so this reports
    /// [`Advance::WrappedToFirst`] without doing anything — the same answer a
    /// one-solution model gives, which is what keeps the cycling UI from
    /// needing to know the difference.
    /// Step to the next stacking, rolling back if the user cancels.
    ///
    /// The rollback is not optional: `enumerator.advance()` moves the search and
    /// `render_model` then redraws from it, so a cancel landing between the two
    /// leaves the figure drawing a stacking the enumerator has already moved
    /// past — and the next `advance()` skips a solution. Both failures are
    /// silent.
    pub fn advance(&mut self) -> Result<Advance, Fold3dSessionError> {
        if self.enumerator.is_none() {
            return Ok(Advance::WrappedToFirst);
        }
        // Same reasoning as `FoldingEstimateSession::transactional`: an unbound
        // caller cannot be cancelled, so it pays nothing.
        if crate::cancel::current().is_none() {
            return self.advance_inner();
        }
        let enumerator = self.enumerator.clone();
        let outcome = self.advance_inner();
        if matches!(&outcome, Err(error) if error.is_cancelled()) {
            self.enumerator = enumerator;
        }
        outcome
    }

    fn advance_inner(&mut self) -> Result<Advance, Fold3dSessionError> {
        let Some(enumerator) = self.enumerator.as_mut() else {
            return Ok(Advance::WrappedToFirst);
        };
        let advance = enumerator.advance()?;
        self.render = render_model(
            &self.admission.placement,
            &self.index,
            &self.cells,
            Some(enumerator.current()),
            &self.conflicts,
        )?;
        Ok(advance)
    }

    fn ordering(&self) -> Result<&Fold3dOrdering, Fold3dOrderError> {
        match (&self.enumerator, self.order_error, &self.given) {
            (Some(enumerator), _, _) => Ok(enumerator.current()),
            (None, Some(error), _) => Err(error),
            (None, None, Some((_, ordering))) => Ok(ordering),
            // Unreachable by construction: `new` sets exactly one of the two.
            // Reported as a search failure rather than unwrapped, because a
            // panic at the engine boundary takes the whole session with it.
            (None, None, None) => Err(Fold3dOrderError::SearchFailed { component: 0 }),
        }
    }
}

/// Admit, place, census and arrange `segments`: what [`Fold3dSession`]
/// measures before it orders, whether it then searches or is given the order.
fn measure(
    segments: &[LineSegment],
    starting_face_id: i32,
    tolerances: Fold3dTolerances,
) -> Result<Measured, Fold3dSessionError> {
    let (admission, index, census) = place(segments, starting_face_id, tolerances)?;
    let (cells, cells_error) = arrange(&admission, &index, &census, tolerances)?;
    Ok(Measured {
        admission,
        index,
        census,
        cells,
        cells_error,
    })
}

/// Admit, place and census `segments`: what every figure measures, whether
/// it then arranges its own cells or is given them.
fn place(
    segments: &[LineSegment],
    starting_face_id: i32,
    tolerances: Fold3dTolerances,
) -> Result<(Admission, PlaneIndex, Fold3dCensus), Fold3dSessionError> {
    let admission = admit_with(segments, starting_face_id, tolerances)?;
    let (index, census) = census_placement(&admission.placement, tolerances);
    if let Some(refusal) = tolerance_refusal(&index, admission.placement.span) {
        return Err(refusal.into());
    }
    Ok((admission, index, census))
}

/// Where a placement passes through itself, as the counts the snapshot reports
/// and the marks the render model carries.
fn self_crossings(
    placement: &Placement3d,
    index: &PlaneIndex,
    constraints: &Fold3dConstraints,
    tolerances: Fold3dTolerances,
) -> Result<(Crossings, Fold3dConflicts), Cancelled> {
    let faces = face_crossings(placement, index, tolerances)?;
    let crossings = Crossings {
        creases: constraints.crossings.clone(),
        crease_count: constraints.crossing_count,
        face_count: faces.line_count(),
    };
    let mut conflicts = constraints.conflicts.clone();
    conflicts.absorb(faces);
    Ok((crossings, conflicts))
}

/// The placement's own arrangement, or why it did not trace.
///
/// The arrangement is the expensive half, and both the ordering search and
/// the render model consume it. A failure here is a verdict, not a refusal —
/// the placement is sound and the figure draws.
fn arrange(
    admission: &Admission,
    index: &PlaneIndex,
    census: &Fold3dCensus,
    tolerances: Fold3dTolerances,
) -> Result<(CellIndex, Option<Fold3dOrderError>), Fold3dSessionError> {
    match crate::folding3d::cells::cell_index(index, census, admission.placement.span, tolerances) {
        Ok(cells) => Ok((cells, None)),
        // Ahead of the degrade, on both arms below: a stop is not an
        // ordering verdict. Carried in `order_error` it would place the
        // figure anyway and label it "no layer order — cancelled", which
        // mints a kernel handle, a canvas entry, an undo step and a dirty
        // project, and tells the user something about their crease pattern
        // that is not true. A cancel unwinds; it never concludes.
        Err(error) if error.is_cancelled() => Err(Fold3dSessionError::Cancelled),
        Err(error) => Ok((empty_cells(), Some(Fold3dOrderError::from(error)))),
    }
}

fn empty_cells() -> CellIndex {
    CellIndex {
        cells: Vec::new(),
        subfaces: Vec::new(),
        subface_plane: Vec::new(),
        groups: 0,
        components: 0,
        cells_below_bar: 0,
    }
}
