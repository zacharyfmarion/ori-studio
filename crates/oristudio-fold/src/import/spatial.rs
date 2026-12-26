//! Import CP of a crease pattern that folds in 3D
//! (`implementation-plans/fold-3d-folds.md`, Import CP of a pattern with
//! fold angles; owner, 2026-11-30: "Yes, add it").
//!
//! A pattern with a crease folded short of flat is read as every import is
//! — the sheet recovered, the faces built, the root anchored where a flat
//! import would anchor it, after a 3D state by the D5 re-base — and its
//! creases keep their angles. The 3D state is then made by the one 3D
//! constructor: [`SpatialParts`] with the angles, through Edit's admission
//! with Edit's tolerances (validity 1–4, [`Admitted::new`]), then an order
//! held to validity 5–8b ([`Admitted::with_order`]).
//!
//! # The order, in this order of preference
//!
//! 1. **An order the source carries** ([`ImportedSpatial::with_carried`]):
//!    FOLD `faceOrders` over faces named by witnesses, in the input's
//!    coordinates — what Fold's Send to Edit hands Edit's 3D figure, which
//!    keeps it, and what a FOLD file's `faceOrders` say. Witnesses that land
//!    in one of the imported faces name it; two in one face (Edit merges
//!    faces across a crease that does not fold) leave their pair out, as
//!    Edit's own reading of a given order does; one in no face, or a pair
//!    ordered both ways, means the order does not describe these creases.
//!    Only the pairs the gate holds an order to are kept.
//! 2. **An order that keeps the layers the model has**
//!    ([`ImportedSpatial::kept`]): after a step, the paper that moved as one
//!    lies as it did ([`super::keep`]), and Edit's own search orders the rest
//!    around it.
//! 3. **Paper that stacks nowhere** has one order, the empty one.
//! 4. **Edit's own search** ([`Admitted::edit_search`]), with a deadline: the
//!    first order it finds that Fold's gate accepts. When it has others, the
//!    import says so ([`Ordered3d::others`]).
//! 5. Otherwise the import is refused, with why
//!    ([`ImportRefusal::NoOrder3d`]). Never a flat guess.
//!
//! # Replay
//!
//! The step stores the order it landed as sides ([`spatial_order_witnesses`]):
//! every coplanar overlapping pair as a FOLD triple, faces named by their
//! sheet centroids. [`ImportedSpatial::replay`] reads exactly those back,
//! with no search: every witness in one face, no two in one face.

use std::collections::BTreeMap;

use oristudio_cp::folding3d::Fold3dGivenOrder;
use oristudio_geometry::convex;
use oristudio_layer_order::FacePair;
use serde::Serialize;

use crate::complete::Deadline;
use crate::crease_marks::CreaseMark;
use crate::pattern::{CreaseKind, EdgeId, FaceId};
use crate::refusal::FoldRefusal;
use crate::reversal::StateRef;
use crate::sheet::Sheet;
use crate::spatial::{
    Admitted, EditSearchEnd, FoldAngle, Pose, SideOrder, SpatialParts, SpatialRefusal, SpatialState,
};
use crate::witness::{Broken, BrokenWitness, WitnessOrder};

use super::keep::kept_sides;
use super::placement::Placement;
use super::{ImportRefusal, ImportSummary, NoOrder3dWhy, Read};

type Point = [f64; 2];

/// How much of the time an order search has left a try to keep the layers of
/// the state before may spend ([`ImportedSpatial::kept`]). There are two at
/// most, so the search for any order that may follow has 64% of it at least.
const KEPT_SHARE: f64 = 0.2;

/// A crease pattern that folds in 3D, imported and admitted by Edit's gate,
/// its order still to be given ([`ImportedSpatial::ordered`]).
#[derive(Debug, Clone)]
pub struct ImportedSpatial {
    admitted: Admitted,
    placement: Placement,
    summary: ImportSummary,
    /// After a 3D state, the re-base that brought its root to the table.
    rebase: Option<Pose>,
    /// The sheet point whose face it holds still, when a held point chose
    /// its root ([`super::ImportTarget::Holding`]).
    held: Option<Point>,
}

/// Where a 3D import's order came from.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum OrderSource {
    /// The source carried it (Fold's order, through Edit's figure or FOLD
    /// `faceOrders`).
    Carried,
    /// The layers of the state it was made after, where the paper moved as
    /// one, and Edit's own search for the rest.
    Kept,
    /// No paper stacks in one plane: the empty order is the only one.
    Unstacked,
    /// Edit's own search found it.
    Searched,
}

/// A 3D import ordered: the state, where its order came from, and whether
/// Edit's search had other orders after the one taken, of those that keep
/// what this one keeps.
#[derive(Debug, Clone)]
pub struct Ordered3d {
    pub state: SpatialState,
    pub source: OrderSource,
    pub others: bool,
}

impl ImportedSpatial {
    /// Recover the sheet, build the faces and admit the crease pattern with
    /// its angles. A pattern with no crease short of flat is
    /// [`super::ImportedPattern`]'s, and a defect here: ask
    /// [`super::Imported::new`], which chooses.
    pub fn new(
        input: &super::CreasePatternInput,
        target: super::ImportTarget<'_>,
    ) -> Result<ImportedSpatial, ImportRefusal> {
        ImportedSpatial::of_read(super::read(input, target)?, &|_| false)
    }

    /// The 3D back half: the parts read, with their angles, through Edit's
    /// admission, which trusts every vertex `trust` takes by its point in
    /// the input's coordinates ([`super::Imported::trusting`]).
    pub(super) fn of_read(
        read: Read,
        trust: &dyn Fn(Point) -> bool,
    ) -> Result<ImportedSpatial, ImportRefusal> {
        let Read {
            placement,
            summary,
            parts,
            open,
            rebase,
            held,
            ..
        } = read;
        if open.is_empty() {
            return Err(ImportRefusal::Internal {
                message: "a 3D import has no crease short of flat".to_string(),
            });
        }
        let open = open
            .into_iter()
            .map(|(edge, units)| {
                FoldAngle::from_units(units)
                    .map(|angle| (edge, angle))
                    .ok_or_else(|| ImportRefusal::Internal {
                        message: format!("crease {edge} is open at {units} units"),
                    })
            })
            .collect::<Result<BTreeMap<EdgeId, FoldAngle>, _>>()?;
        let parts = SpatialParts {
            sheet: parts.sheet,
            vertices: parts.vertices,
            creases: parts.creases,
            faces: parts.faces,
            marks: parts.marks,
            // Seen face-on: a turn after an import is a step of its own.
            view: parts.view,
            tilt: None,
            step: parts.step,
            open,
            order: SideOrder::new(),
            root: parts.root,
            root_pose: Pose::embed(&parts.root_isometry),
        };
        let trusted: Vec<Point> = parts
            .vertices
            .iter()
            .copied()
            .filter(|&v| trust(placement.to_input(v)))
            .collect();
        let admitted = Admitted::trusting(parts.clone(), &trusted)
            .map_err(|refusal| not_foldable(refusal, &parts, &placement))?;
        Ok(ImportedSpatial {
            admitted,
            placement,
            summary,
            rebase,
            held,
        })
    }

    pub fn summary(&self) -> &ImportSummary {
        &self.summary
    }

    /// The re-base that brought the previous root's plane to the table
    /// (plan D5, D6), as [`super::ImportedPattern::rebase`].
    pub fn rebase(&self) -> Option<Pose> {
        self.rebase
    }

    /// The sheet point, in the sheet frame, whose face the import holds
    /// still in place of the face under the sheet's witness, as
    /// [`super::ImportedPattern::held`]: what its step keeps (`cp-jump`'s
    /// `heldAt`), so that its replays hold that face too. None when no held
    /// point chose the root.
    pub fn held(&self) -> Option<Point> {
        self.held
    }

    pub fn sheet(&self) -> &Sheet {
        &self.admitted.parts().sheet
    }

    /// The parts admitted, their order empty.
    pub fn parts(&self) -> &SpatialParts {
        self.admitted.parts()
    }

    /// Per face position: its pose, from Edit's placement.
    pub fn poses(&self) -> &[Pose] {
        self.admitted.poses()
    }

    /// Set the step each crease of the pattern was made at, by its sheet
    /// ends, kind and angle short of flat, in place of the import's own
    /// step, as [`super::ImportedPattern::retime`] does for a flat one:
    /// Collapse keeps its parent's dates for the creases it leaves alone
    /// ([`crate::collapse`]).
    pub(crate) fn retime(
        &mut self,
        made_at: impl Fn(Point, Point, CreaseKind, Option<FoldAngle>) -> u32,
    ) {
        self.admitted.retime(made_at);
    }

    /// Add crease marks beside the pattern's own, each made at the step it
    /// carries, as [`super::ImportedPattern::add_marks`] does for a flat
    /// one: Collapse's new marks. A mark the gate does not take refuses the
    /// import, as one read with the pattern would.
    pub(crate) fn add_marks(&mut self, marks: Vec<CreaseMark>) -> Result<(), ImportRefusal> {
        let before = self.admitted.parts().marks.len();
        self.admitted
            .add_marks(marks)
            .map_err(|refusal| not_foldable(refusal, self.admitted.parts(), &self.placement))?;
        let after = self.admitted.parts().marks.len();
        self.summary.precreases = (self.summary.precreases + after).saturating_sub(before);
        Ok(())
    }

    /// An input point in sheet coordinates.
    pub fn to_sheet(&self, p: Point) -> Point {
        self.placement.to_sheet(p)
    }

    /// A sheet point in the input's coordinates.
    pub fn to_input(&self, p: Point) -> Point {
        self.placement.to_input(p)
    }

    /// The pairs an order must hold a side for ([`Admitted::pairs`]).
    pub fn pairs(&self) -> Vec<FacePair> {
        self.admitted.pairs()
    }

    /// The state, by the first order that works (see the module docs):
    /// one of `carried` (witnesses in the input's coordinates), one that
    /// keeps the layers of `previous`, the state this was imported after,
    /// the empty order when no paper stacks, or Edit's search stopped at
    /// `deadline`.
    pub fn ordered(
        &self,
        carried: &[Fold3dGivenOrder],
        previous: Option<StateRef<'_>>,
        deadline: Option<Deadline>,
    ) -> Result<Ordered3d, ImportRefusal> {
        let taken = |state, source| Ordered3d {
            state,
            source,
            others: false,
        };
        if let Some(state) = carried
            .iter()
            .find_map(|given| self.with_carried(given).ok())
        {
            return Ok(taken(state, OrderSource::Carried));
        }
        if let Some(kept) = previous.and_then(|previous| self.kept(previous, deadline)) {
            return Ok(kept);
        }
        if self.admitted.pairs().is_empty() {
            return self
                .with_sides(SideOrder::new())
                .map(|state| taken(state, OrderSource::Unstacked))
                .map_err(|refusal| ImportRefusal::NoOrder3d {
                    why: NoOrder3dWhy::Refused,
                    gate: Some(refusal.code()),
                });
        }
        match self.admitted.edit_search(deadline) {
            Ok(found) => Ok(Ordered3d {
                state: found.state,
                source: OrderSource::Searched,
                others: found.others,
            }),
            Err(EditSearchEnd::GaveUp) => Err(ImportRefusal::NoOrder3d {
                why: NoOrder3dWhy::GaveUp,
                gate: None,
            }),
            Err(EditSearchEnd::None) => Err(ImportRefusal::NoOrder3d {
                why: NoOrder3dWhy::None,
                gate: None,
            }),
            Err(EditSearchEnd::Refused { last }) => Err(ImportRefusal::NoOrder3d {
                why: NoOrder3dWhy::Refused,
                gate: Some(last.code()),
            }),
        }
    }

    /// The state with the layers of `previous`, the state this was made
    /// after, as they are in the paper that moved as one, and in the rest
    /// that moved the same way when they can be ([`super::keep`]): by the
    /// first order of Edit's search that keeps them. Each try may spend
    /// [`KEPT_SHARE`] of what is left until `deadline`, so that a search for
    /// any order has most of it. None when no such paper stacks, or it finds
    /// none.
    pub fn kept(&self, previous: StateRef<'_>, deadline: Option<Deadline>) -> Option<Ordered3d> {
        let found = kept_sides(previous, self).iter().find_map(|kept| {
            let deadline = deadline.map(|deadline| deadline.share(KEPT_SHARE));
            self.admitted.edit_search_keeping(kept, deadline).ok()
        })?;
        Some(Ordered3d {
            state: found.state,
            source: OrderSource::Kept,
            others: found.others,
        })
    }

    /// The state with an order the source carried (see the module docs):
    /// refused when its witnesses do not describe these faces, or the gate
    /// refuses the order.
    pub fn with_carried(&self, given: &Fold3dGivenOrder) -> Result<SpatialState, SpatialRefusal> {
        let faces: Vec<Point> = given.faces.iter().map(|&p| self.to_sheet(p)).collect();
        let sides = self
            .sides(&faces, &given.orders, Reading::Lenient)
            .map_err(|unread| SpatialRefusal::Internal {
                message: format!("the carried order does not describe these faces: {unread:?}"),
            })?;
        let wanted = self.admitted.pairs();
        let mut kept = SideOrder::new();
        for (pair, side) in sides.pairs() {
            if wanted.binary_search(&pair).is_ok() {
                kept.set_pair(pair, side);
            }
        }
        self.with_sides(kept)
    }

    /// Replay a stored order (a `cp-jump`'s `orderJson` for a 3D state,
    /// [`spatial_order_witnesses`]), with no search: every witness must land
    /// in one face, no two in one face, and the gate must accept the sides.
    pub fn replay(&self, stored: &WitnessOrder) -> Result<SpatialState, Broken> {
        let sides = self
            .sides(&stored.faces, &stored.orders, Reading::Strict)
            .map_err(|unread| match unread {
                Unread::Witness(witness) => Broken::Witness { witness },
                Unread::BothWays => Broken::Spatial {
                    code: "order_both_ways",
                },
            })?;
        self.with_sides(sides).map_err(|refusal| Broken::Spatial {
            code: refusal.code(),
        })
    }

    /// Validity 5–8b on `sides`.
    fn with_sides(&self, sides: SideOrder) -> Result<SpatialState, SpatialRefusal> {
        self.admitted.clone().with_order(sides)
    }

    /// FOLD triples over witnesses (sheet points) as sides on these faces.
    fn sides(
        &self,
        witnesses: &[Point],
        orders: &[(u32, u32, i8)],
        reading: Reading,
    ) -> Result<SideOrder, Unread> {
        let parts = self.admitted.parts();
        // Each witness's face, with the face's normal in the model frame.
        let mut faces: Vec<(FaceId, [f64; 3])> = Vec::with_capacity(witnesses.len());
        for (witness, &point) in witnesses.iter().enumerate() {
            let face = point
                .iter()
                .all(|c| c.is_finite())
                .then(|| parts.face_at(point))
                .flatten()
                .and_then(|id| {
                    let f = parts.face_position(id)?;
                    Some((id, self.admitted.poses().get(f)?.normal()))
                })
                .ok_or(BrokenWitness::NoFace { witness, point })?;
            if reading == Reading::Strict
                && let Some(other) = faces.iter().position(|&(f, _)| f == face.0)
            {
                return Err(BrokenWitness::SharedFace {
                    witnesses: [other, witness],
                }
                .into());
            }
            faces.push(face);
        }
        let mut sides = SideOrder::new();
        for (order, &(f, g, sign)) in orders.iter().enumerate() {
            let face = |index: u32| {
                faces
                    .get(index as usize)
                    .copied()
                    .ok_or(BrokenWitness::UnknownWitness {
                        order,
                        index,
                        count: faces.len(),
                    })
            };
            let ((f, nf), (g, ng)) = (face(f)?, face(g)?);
            if sign != 1 && sign != -1 {
                return Err(BrokenWitness::InvalidSign { order, sign }.into());
            }
            if f == g {
                if reading == Reading::Strict {
                    return Err(BrokenWitness::SelfPair { order }.into());
                }
                continue;
            }
            let same_facing = nf[0] * ng[0] + nf[1] * ng[1] + nf[2] * ng[2] > 0.0;
            let f_on_g_front = sign == 1;
            if sides
                .side(f, g, same_facing)
                .is_some_and(|held| held != f_on_g_front)
            {
                return Err(Unread::BothWays);
            }
            sides.set(f, g, f_on_g_front, same_facing);
        }
        Ok(sides)
    }
}

/// How strictly witnesses are read: a stored order names one face per
/// witness; a carried one may name a face twice, where Edit merged two.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum Reading {
    Strict,
    Lenient,
}

/// Why witnesses and triples do not read as sides on these faces.
#[derive(Debug, Clone, PartialEq)]
enum Unread {
    Witness(BrokenWitness),
    /// Two triples order one pair of faces both ways.
    BothWays,
}

impl From<BrokenWitness> for Unread {
    fn from(witness: BrokenWitness) -> Unread {
        Unread::Witness(witness)
    }
}

/// The order a 3D state's import step stores (`orderJson`): every pair the
/// state orders, as a FOLD triple `(lo, hi, s)`, `s = 1` when `lo` lies on
/// `hi`'s front side, faces named by their sheet centroids in the order the
/// pairs first name them. None when a pair names a face the state does not
/// hold.
pub fn spatial_order_witnesses(state: &SpatialState) -> Option<WitnessOrder> {
    let parts = state.parts();
    let mut named: BTreeMap<FaceId, u32> = BTreeMap::new();
    let mut faces = Vec::new();
    let mut index = |id: FaceId| -> Option<u32> {
        if let Some(&i) = named.get(&id) {
            return Some(i);
        }
        let polygon = parts.sheet_polygon(parts.face_position(id)?)?;
        let i = u32::try_from(faces.len()).ok()?;
        faces.push(convex::centroid(&polygon)?);
        named.insert(id, i);
        Some(i)
    };
    let mut orders = Vec::with_capacity(parts.order.len());
    for (pair, lo_on_hi_front) in parts.order.pairs() {
        let sign = if lo_on_hi_front { 1 } else { -1 };
        orders.push((index(pair.lo())?, index(pair.hi())?, sign));
    }
    Some(WitnessOrder { faces, orders })
}

/// The 3D gate's refusal of an imported pattern as Import CP says it: the
/// face cap and the stacking cap under their own codes, a missing `up` as
/// [`ImportRefusal::NeedsUp`], anything else as not folding rigid paper,
/// with the points it names in the input's coordinates.
fn not_foldable(
    refusal: SpatialRefusal,
    parts: &SpatialParts,
    placement: &Placement,
) -> ImportRefusal {
    let flat = match &refusal {
        SpatialRefusal::Flat(flat) | SpatialRefusal::Plane { refusal: flat, .. } => Some(flat),
        _ => None,
    };
    match flat {
        Some(&FoldRefusal::TooManyFaces { face_count, limit }) => {
            return ImportRefusal::TooManyFaces { face_count, limit };
        }
        Some(&FoldRefusal::StackedTooDeep {
            deepest,
            triples,
            limit,
        }) => {
            return ImportRefusal::StackedTooDeep {
                deepest,
                triples,
                limit,
            };
        }
        _ => {}
    }
    if refusal == SpatialRefusal::NeedsUp {
        return ImportRefusal::NeedsUp;
    }
    let mut points: Vec<Point> = match &refusal {
        SpatialRefusal::Edit { at: Some(at), .. } => vec![*at],
        SpatialRefusal::LocalCrossing { points } => points.clone(),
        _ => Vec::new(),
    };
    points.extend(
        refusal
            .faces()
            .into_iter()
            .filter_map(|id| parts.sheet_polygon(parts.face_position(id)?))
            .filter_map(|polygon| convex::centroid(&polygon)),
    );
    ImportRefusal::NotFoldable3d {
        reason: refusal.code(),
        points: points.into_iter().map(|p| placement.to_input(p)).collect(),
    }
}
