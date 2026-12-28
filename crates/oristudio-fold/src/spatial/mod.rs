//! The 3D state (`implementation-plans/fold-3d-folds.md`, "The idea",
//! "State model" and "Validity"): a crease pattern with fold angles, judged
//! by Edit's 3D fold (D0).
//!
//! A 3D state stores what a flat state stores — sheet, vertices, creases,
//! faces, marks, view, step — and, in [`SpatialParts`]:
//!
//! - `open`: the magnitude of every folded crease that is not at 180°, in
//!   Edit's 1e-7° unit ([`FoldAngle`]); `Folded(l)` is a non-zero angle and
//!   `Flat(l)` is 0, so a crease's angle is its kind and this map;
//! - `order`: a side for every pair of faces lying in one plane and
//!   overlapping ([`SideOrder`]);
//! - `root` and `root_pose`: the face whose rigid motion is given
//!   ([`Pose`]).
//!
//! Everything else is derived from Edit, never re-implemented: its admission
//! (closure at every vertex, path independence, no cut, connected), its
//! placement of every face, its plane partition and the census of coplanar
//! overlapping pairs, all re-derived from the integer angles in every state,
//! so error grows with path depth, not with sequence length. Fold adds its
//! own per plane: each plane's faces read in its frame, with their order
//! relative to its up, a folded view and a constraint problem
//! ([`PlaneView`]), which is what the flat fold code runs on.
//!
//! # The gate
//!
//! [`SpatialState::make`] is the only constructor, in two halves
//! ([`Admitted::new`], then [`Admitted::with_order`]) for callers that need
//! the planes before they can build the order: the 3D fold, Return to a 3D
//! target, tests. In order:
//!
//! 1. The flat gate's sheet checks (`state/gate.rs`): structure, convex
//!    faces covering the sheet, vertices, borders and crease marks on it; the
//!    open angles name folded creases; the root's pose is rigid.
//! 2. Edit's admission (`edit.rs`) on the crease pattern with angles, flat
//!    creases spelled as coloured creases at `FoldMagnitude::FLAT`. A
//!    `LocalCrossing` (paper through itself at a vertex) is refused, though
//!    Edit draws it. The face map is one to one, and Edit's placement is read
//!    through `S = diag(1, −1, 1)`, anchored at the root.
//! 3. Edit's plane partition with no tolerance alarm, and no open crease
//!    with its two faces in one plane (D12).
//! 4. Hinges: every stored angle is the one Edit's placement measures
//!    between its two faces. Then the plane views (`plane.rs`), each image
//!    within [`TOL`] of Edit's placement.
//! 5. The order's shape: every stored pair lies in one plane, and every
//!    coplanar overlap that both Edit's census and Fold's per-plane problem
//!    count is stored. A pair only one of them counts is accepted here either
//!    way: Fold's sliver (an overlap area of at most 1e-9 of the span's
//!    square, which Edit's census drops, and a penetration over [`TOL`],
//!    which Fold keeps) and Edit's touching strip (an area over Edit's bar,
//!    and a penetration of at most [`TOL`]). Step 6 holds the order to exactly
//!    the pairs Fold counts ([`Admitted::pairs`]).
//! 6. Per plane, the flat checker: the folded view, the stacking cap and
//!    `check_problem` (pairs, transitivity per cell, the taco families,
//!    letters). The only check that sees paper through paper at a 0° crease
//!    running through another face: Edit's constraints set no rule for an
//!    unfolded crease through a face. (Two 0° creases on one line, Edit's
//!    chord check sees too.)
//! 7. Edit's chord check (`interleavings`) with Fold's order as its `above`.
//! 8. Face against face (`contact.rs`): faces in two planes may touch but
//!    not cross.
//!
//!    8b. Edit's forward constraints (`build_constraints`) on Fold's order:
//!    the wall rule, and a crease through a face's inside, which 7 misses.
//!
//! Tolerances are Edit's (`Fold3dTolerances::DEFAULT`): what is flat and
//! what is coplanar is never Fold's call (D12).
//!
//! # Flat again
//!
//! A state with no open crease is flat: [`SpatialParts::normalise`] makes it
//! a `State` through `State::make`. When the paper that stayed still (the
//! root, which a fold keeps among the paper that stays) lies off the table,
//! the frame is re-based so it keeps its place, its plane becomes the table,
//! and the side the step records faces the viewer (D5, [`Upward`]): +z, or
//! −z when the step's view is turned over. Whether it lies on the table is
//! asked by Edit's bars, as the 3D state asks it to find its table plane
//! (`plane::Table`), so the two never disagree (D12).
//!
//! # The scene
//!
//! [`SpatialState::scene`] is what a painter draws a 3D state from: a
//! `FoldScene` whose flat fields are empty and whose `spatial` block
//! ([`SpatialScene`]) is Edit's render model of the state, in the kernel's
//! frame, with Fold's order as every cell's stack and Fold's ids
//! (`scene.rs`).
//!
//! # The poses
//!
//! [`poses`] is what a comparison of states reads (Repeat): every face's
//! pose in Fold's model frame, its plane and its isometry there, the planes'
//! frames, the order as sides and every crease's signed angle. It answers a
//! flat state and a 3D state alike, from what each already holds
//! (`poses.rs`).
//!
//! # The view
//!
//! A 3D state keeps a [`View`] as a flat state does: its home camera, which
//! Turn over and Rotate turn (`view.rs`). Nothing the gate derives reads it.
//!
//! It may also keep a tilt ([`SpatialParts::tilt`],
//! `implementation-plans/fold-3d-hold-still.md` §4): a rotation of the model
//! frame that a `rotate-3d` step sets, so the home camera is H = E·tilt,
//! with E the view's turn ([`Pose::embed`] of its transform). The tilt is
//! view-only, like the view: no pose moves, so the root stays on the table
//! and every derived fact is the parent's. A flat state has none: a tilted
//! state that lands flat, or has a pattern imported after it, is first laid
//! back to the nearest face-on view ([`SpatialParts::face_on_view`]).

mod angle;
mod carried_clearance;
mod compound;
mod contact;
mod edit;
mod flat;
mod fold;
mod layers;
mod plane;
mod pose;
mod poses;
mod refusal;
mod scene;
mod search;
mod sides;
pub mod transition;
pub use compound::CompoundPlane;
mod view;

use std::collections::BTreeMap;
use std::fmt;
use std::sync::Arc;

use oristudio_geometry::convex;
use oristudio_layer_order::{FacePair, LayerOrder};

use crate::crease_marks::{self, CreaseMark};
use crate::isometry::Isometry;
use crate::numerics::TOL;
use crate::pattern::{self, Crease, CreaseKind, EdgeId, Face, FaceId, Pattern};
use crate::refusal::FoldRefusal;
use crate::sheet::Sheet;
use crate::state::{State, StateParts, Topology, sheet_checks};
use crate::view::View;

pub use angle::{FoldAngle, Turn, degrees_of, sign_of, signed_units};
pub use flat::{Normalised, UpSide, Upward};
pub use fold::{
    CreaseMotion, FoldParent, Hinge, ON_A_UNIT, Reach, SpatialFold, SpatialFoldReport,
    SpatialFolded, SpatialPlacement, SpatialPlacementSearch, SpatialTuckChoice, SpatialTuckFolded,
    SpatialTuckOutcome, SpatialTuckRefused, Stop, WayReach, detent, fold_against,
    fold_against_stored,
};
pub use fold::{
    PlaneAction, PlaneAnalysis, PlaneAxiomCandidates, PlaneLandmarks, PlaneLineRefused,
};
pub use plane::PlaneView;
pub use pose::{PlaneFrame, Pose, Vec3};
pub use poses::{CreasePose, FacePose, MarkPose, StatePoses, poses};
pub use refusal::{SpatialRefusal, SpatialRefused};
pub use search::{EditSearchEnd, EditSearched};
pub use sides::SideOrder;
pub use view::Turn3d;

pub use scene::{SceneError, SheetCell, SpatialScene};

use edit::Judgement;
use plane::Table;

type Point = [f64; 2];

/// Everything a 3D state stores. [`SpatialState::make`] derives and checks
/// the rest.
#[derive(Clone, PartialEq)]
pub struct SpatialParts {
    pub sheet: Sheet,
    /// Crease-pattern vertices in sheet coordinates; a vertex's id is its
    /// index.
    pub vertices: Vec<Point>,
    pub creases: Vec<Crease>,
    pub faces: Vec<Face>,
    /// Partial creases, beside the face graph (`crate::crease_marks`).
    pub marks: Vec<CreaseMark>,
    pub view: View,
    /// The home camera's tilt (see the module docs, "The view"): a rotation
    /// of the model frame with no translation, which the view's turn follows,
    /// so the home camera is [`SpatialParts::home`]. None when the model has
    /// never been turned in 3D, or a turn brought it back within 1e-12 of
    /// the identity.
    pub tilt: Option<Pose>,
    /// How many operations led here.
    pub step: u32,
    /// The magnitude of every folded crease not at 180°. A folded crease not
    /// here is folded flat; a flat crease is at 0.
    pub open: BTreeMap<EdgeId, FoldAngle>,
    /// A side for every pair of faces lying in one plane and overlapping.
    pub order: SideOrder,
    /// The face whose pose is given; every other one is placed from it.
    pub root: FaceId,
    /// The root's rigid motion, sheet to model frame.
    pub root_pose: Pose,
}

/// The fields in a fixed order, no marks and no tilt printing nothing, as
/// `StateParts` prints, so a digest of this output is stable: a state never
/// turned in 3D prints what it printed before the tilt was there.
impl fmt::Debug for SpatialParts {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        let mut s = f.debug_struct("SpatialParts");
        s.field("sheet", &self.sheet)
            .field("vertices", &self.vertices)
            .field("creases", &self.creases)
            .field("faces", &self.faces)
            .field("open", &self.open)
            .field("order", &self.order)
            .field("root", &self.root)
            .field("root_pose", &self.root_pose)
            .field("view", &self.view);
        if let Some(tilt) = &self.tilt {
            s.field("tilt", tilt);
        }
        s.field("step", &self.step);
        if !self.marks.is_empty() {
            s.field("marks", &self.marks);
        }
        s.finish()
    }
}

impl SpatialParts {
    /// A flat state's parts as 3D parts: no open crease, its order as sides
    /// and its root's isometry as the root's pose, exactly. A flat state is
    /// seen face-on, so there is no tilt.
    pub fn from_state(state: &State) -> SpatialParts {
        let parts = state.parts();
        SpatialParts {
            sheet: parts.sheet.clone(),
            vertices: parts.vertices.clone(),
            creases: parts.creases.clone(),
            faces: parts.faces.clone(),
            marks: parts.marks.clone(),
            view: parts.view,
            tilt: None,
            step: parts.step,
            open: BTreeMap::new(),
            order: SideOrder::from_above(&parts.order, |id| state.front_up(id)),
            root: parts.root,
            root_pose: Pose::embed(&parts.root_isometry),
        }
    }

    /// The face's position in the parts' face order. The gate keeps faces in
    /// id order, where this is a binary search; on parts kept otherwise it
    /// falls back to a scan, so a face that is there is never missed.
    pub fn face_position(&self, id: FaceId) -> Option<usize> {
        self.faces
            .binary_search_by_key(&id, |f| f.id)
            .ok()
            .or_else(|| self.faces.iter().position(|f| f.id == id))
    }

    /// The crease's position in the parts' crease order, as
    /// [`SpatialParts::face_position`] finds a face's.
    pub fn crease_position(&self, id: EdgeId) -> Option<usize> {
        self.creases
            .binary_search_by_key(&id, |c| c.id)
            .ok()
            .or_else(|| self.creases.iter().position(|c| c.id == id))
    }

    /// The face whose sheet polygon contains `p` by more than the tolerance;
    /// none off the sheet or on a crease.
    pub fn face_at(&self, p: Point) -> Option<FaceId> {
        let mut hits = (0..self.faces.len()).filter(|&f| {
            self.sheet_polygon(f)
                .is_some_and(|polygon| convex::contains_point(&polygon, p, TOL))
        });
        let first = hits.next()?;
        hits.next().is_none().then_some(self.faces[first].id)
    }

    /// The face's sheet polygon, by position; none for a position past the
    /// faces or a ring that names a vertex that is not there.
    pub(crate) fn sheet_polygon(&self, f: usize) -> Option<Vec<Point>> {
        self.faces
            .get(f)?
            .ring
            .iter()
            .map(|v| self.vertices.get(v.index()).copied())
            .collect()
    }

    /// The crease pattern these parts hold, borrowed: what the topology and
    /// the scoring read.
    pub(crate) fn pattern(&self) -> Pattern<'_> {
        Pattern {
            vertices: &self.vertices,
            creases: &self.creases,
            faces: &self.faces,
        }
    }

    /// The next free face and crease ids, for parts in id order.
    pub(crate) fn next_ids(&self) -> (u32, u32) {
        let face = self.faces.last().map_or(0, |f| f.id.0 + 1);
        let crease = self.creases.last().map_or(0, |c| c.id.0 + 1);
        (face, crease)
    }

    /// The parts as flat `StateParts` with `root_isometry` and no order: for
    /// the flat code that reads only the sheet, vertices, creases, faces and
    /// marks (the sheet checks, the topology), or a flat result's geometry.
    pub(crate) fn as_flat(&self, root_isometry: Isometry) -> StateParts {
        StateParts {
            sheet: self.sheet.clone(),
            vertices: self.vertices.clone(),
            creases: self.creases.clone(),
            faces: self.faces.clone(),
            root: self.root,
            root_isometry,
            order: LayerOrder::new(),
            view: self.view,
            step: self.step,
            marks: self.marks.clone(),
        }
    }

    /// The state these parts make, normalised (plan, "A state with no open
    /// crease is flat"): a [`SpatialState`] while a crease is open, otherwise
    /// a flat `State` — re-based by `up` when its root lies off the table
    /// (D5; see [`Upward`]).
    pub fn normalise(self, up: Option<Upward>) -> Result<Normalised, SpatialRefusal> {
        if self.open.is_empty() {
            flat::to_flat(self, up)
        } else {
            SpatialState::make(self).map(Normalised::Spatial)
        }
    }
}

/// What the gate derives before the order is read.
#[derive(Debug, Clone)]
struct Derived {
    topology: Topology,
    judgement: Judgement,
    /// Per plane of Edit's partition: its view.
    planes: Vec<PlaneView>,
    /// The plane lying on the table, if paper lies there.
    table: Option<usize>,
}

impl Derived {
    fn poses(&self) -> &[Pose] {
        &self.judgement.poses
    }

    fn plane_of(&self) -> &[usize] {
        &self.judgement.plane_of
    }
}

/// A 3D state's parts past validity 1–4: placed by Edit, split into planes,
/// each plane read in its frame. Its order is not read; [`Admitted::check`]
/// or [`Admitted::with_order`] runs validity 5–8b on it. Cloned to try
/// several orders on the one admission (Import CP, `crate::import`).
#[derive(Debug, Clone)]
pub struct Admitted {
    parts: SpatialParts,
    derived: Derived,
}

impl Admitted {
    /// Validity 1–4 and the plane views (see the module docs). Faces and
    /// creases are put in id order first.
    pub fn new(parts: SpatialParts) -> Result<Admitted, SpatialRefusal> {
        Admitted::trusting(parts, &[])
    }

    /// [`Admitted::new`], Edit's gate trusting the vertices at the sheet
    /// points `trusted` (`edit::judge`): it leaves out their flat rules, and
    /// allows the loop their closure residual. Only a Collapse's landing
    /// trusts any: the vertices it leaves as its parent, which landed flat,
    /// had them (`implementation-plans/fold-collapse-fold-angles.md`, D15).
    /// Every later admission of the parts trusts none.
    pub fn trusting(
        mut parts: SpatialParts,
        trusted: &[Point],
    ) -> Result<Admitted, SpatialRefusal> {
        parts.faces.sort_by_key(|f| f.id);
        parts.creases.sort_by_key(|c| c.id);

        // 1. The sheet checks, and the open angles' shape.
        let (topology, root) = sheet_checks(&parts.as_flat(Isometry::IDENTITY))?;
        let mut open = Vec::with_capacity(parts.open.len());
        for &edge in parts.open.keys() {
            let k = parts
                .crease_position(edge)
                .ok_or(SpatialRefusal::OpenUnknownCrease { edge })?;
            if !parts.creases[k].kind.is_folded() {
                return Err(SpatialRefusal::OpenNotFolded { edge });
            }
            open.push((edge, k));
        }
        if parts.root_pose.rigidity_error() > TOL || !parts.root_pose.is_proper() {
            return Err(FoldRefusal::RootNotRigid { face: parts.root }.into());
        }

        // 2 and 3. Edit's admission, placement and planes.
        let judgement = edit::judge(&parts, root, trusted)?;
        for (edge, k) in open {
            if let [f, g] = topology.crease_faces[k][..]
                && judgement.plane_of[f] == judgement.plane_of[g]
            {
                return Err(SpatialRefusal::OpenInOnePlane {
                    edge,
                    faces: [parts.faces[f].id, parts.faces[g].id],
                });
            }
        }

        // 4. Hinges. A trusted vertex needs no more room here: its folds are
        // all full, so what its residual turns the paper by is a turn about
        // its own normal, which tilts no face across a hinge.
        if let Some(refusal) = edit::hinge_mismatch(&parts, &topology, &judgement.poses) {
            return Err(refusal);
        }

        // The plane views: the table in the model frame, from the root's
        // isometry when it lies there (its pose laid on the table, which
        // changes nothing for a root that never left it), as the return to
        // flat reads it; every other plane in Edit's frame for it.
        let bars = Table::of(&parts.vertices);
        let table = (0..judgement.planes.len()).find(|&p| {
            bars.holds_plane(
                &parts,
                &judgement.poses,
                &judgement.planes[p],
                judgement.frames[p].up,
            )
        });
        let root_anchor = table
            .filter(|&p| judgement.plane_of[root] == p)
            .and_then(|_| parts.root_pose.laid_on_table().restrict())
            .map(|iso| (root, iso));
        let mut planes = Vec::with_capacity(judgement.planes.len());
        for (p, members) in judgement.planes.iter().enumerate() {
            let (frame, anchor) = if Some(p) == table {
                (PlaneFrame::TABLE, root_anchor)
            } else {
                (judgement.frames[p], None)
            };
            planes.push(plane::build(
                &parts,
                &topology,
                &judgement.poses,
                p,
                members,
                frame,
                anchor,
            )?);
        }
        Ok(Admitted {
            parts,
            derived: Derived {
                topology,
                judgement,
                planes,
                table,
            },
        })
    }

    pub fn parts(&self) -> &SpatialParts {
        &self.parts
    }

    /// Set the step each crease was made at from its sheet ends, kind and
    /// angle short of flat, if any ([`pattern::retime`]): Collapse's dates.
    /// Nothing the gate derived reads a date.
    pub(crate) fn retime(
        &mut self,
        made_at: impl Fn(Point, Point, CreaseKind, Option<FoldAngle>) -> u32,
    ) {
        let SpatialParts {
            vertices,
            creases,
            open,
            ..
        } = &mut self.parts;
        pattern::retime(vertices, creases, |crease, a, b| {
            made_at(a, b, crease.kind, open.get(&crease.id).copied())
        });
    }

    /// Add crease marks a step makes beside the parts' own, as Import CP
    /// reads a mark ([`crease_marks::add_read`]), then check every mark as
    /// the gate does (`crease_marks::check`): Collapse's new marks. Nothing
    /// else the gate derived reads a mark.
    pub(crate) fn add_marks(&mut self, marks: Vec<CreaseMark>) -> Result<(), SpatialRefusal> {
        let parts = &mut self.parts;
        parts.marks = crease_marks::add_read(
            &parts.sheet,
            &parts.vertices,
            &parts.creases,
            &parts.marks,
            marks,
        );
        crease_marks::check(&parts.as_flat(Isometry::IDENTITY))?;
        Ok(())
    }

    /// Per face position: its pose, from Edit's placement.
    pub fn poses(&self) -> &[Pose] {
        self.derived.poses()
    }

    /// Per face position: its plane.
    pub fn plane_of(&self) -> &[usize] {
        self.derived.plane_of()
    }

    /// The planes' views; their orders are empty until the order is given.
    pub fn planes(&self) -> &[PlaneView] {
        &self.derived.planes
    }

    /// The plane lying on the table, if paper lies there.
    pub fn table(&self) -> Option<usize> {
        self.derived.table
    }

    /// The pairs the order must hold a side for, ascending: exactly the pairs
    /// each plane's own problem sees overlapping, which validity 6 holds it
    /// to. Fold's slivers are among them and Edit's touching strips are not
    /// (validity 5, in the module docs).
    pub fn pairs(&self) -> Vec<FacePair> {
        let mut pairs: Vec<FacePair> = self
            .derived
            .planes
            .iter()
            .flat_map(|view| view.problem().variables().iter().copied())
            .collect();
        // Each plane lists its own ascending; a pair lies in one plane, so
        // sorting them all repeats none.
        pairs.sort_unstable();
        pairs
    }

    /// Validity 5–8b on the parts' own order.
    pub fn check(self) -> Result<SpatialState, SpatialRefusal> {
        let order = self.parts.order.clone();
        self.with_order(order)
    }

    /// Validity 5–8b with `order` in place of the parts' own, which it
    /// replaces in the state made.
    pub fn with_order(mut self, order: SideOrder) -> Result<SpatialState, SpatialRefusal> {
        self.parts.order = order;
        let Admitted { parts, mut derived } = self;

        // 5. The order's shape, on the pairs Edit's census and Fold's planes
        // both count.
        order_shape(&parts, &derived.judgement, &derived.planes)?;

        // 6. Per plane, the flat checker.
        let by_plane = sides_by_plane(&parts, &derived.judgement.plane_of, derived.planes.len());
        for (p, (view, sides)) in derived.planes.iter_mut().zip(&by_plane).enumerate() {
            view.set_order(sides);
            plane::check(view, p, &parts, &derived.topology)?;
        }

        // Edit's folded lines, built once: 7 and 8b both read them.
        let judgement = &derived.judgement;
        let lines = judgement.folded_lines();

        // 7. Edit's chord check.
        if let Some(refusal) = judgement.chord_check(&parts, &parts.order, &lines) {
            return Err(refusal);
        }

        // 8. Face against face.
        if let Some(crossing) = contact::first_crossing(
            &parts,
            &judgement.poses,
            &judgement.plane_of,
            &derived.topology,
        ) {
            return Err(SpatialRefusal::FacesCross {
                faces: crossing.faces,
                depth: crossing.depth,
            });
        }

        // 8b. Edit's forward constraints.
        if let Some(refusal) = judgement.forward_check(&parts, &parts.order, &lines) {
            return Err(refusal);
        }

        Ok(SpatialState {
            parts,
            derived: Arc::new(derived),
        })
    }
}

/// Validity 5: every stored pair names faces of the state lying in one plane,
/// and every pair that Edit's census and Fold's per-plane problem both count
/// is stored.
///
/// A pair only one of them counts is accepted here either way. Two kinds
/// occur, both from narrow overlaps the two measure differently:
///
/// - Fold's slivers: Edit's census drops the pair (an overlap area of at
///   most 1e-9 of the span's square) and Fold keeps it (a penetration over
///   [`TOL`]).
/// - Edit's touching strips: Edit's census counts the pair (an area over its
///   bar) and Fold's rule finds the faces only touching (a penetration of at
///   most [`TOL`]).
///
/// Validity 6 then holds the order to exactly the pairs Fold's per-plane
/// problem counts: a sliver must be stored and a strip must not.
fn order_shape(
    parts: &SpatialParts,
    judgement: &Judgement,
    planes: &[PlaneView],
) -> Result<(), SpatialRefusal> {
    let plane_of = |id: FaceId| {
        parts
            .face_position(id)
            .map(|f| judgement.plane_of[f])
            .ok_or(SpatialRefusal::OrderUnknownFace { face: id })
    };
    let mut across = Vec::new();
    for (pair, _) in parts.order.pairs() {
        if plane_of(pair.lo())? != plane_of(pair.hi())? {
            across.push(pair);
        }
    }
    if !across.is_empty() {
        return Err(SpatialRefusal::OrderAcrossPlanes { pairs: across });
    }
    // A census pair lies in one plane of Edit's partition, which is the
    // planes' own: `planes[p]` is plane `p`.
    let fold_counts = |pair: FacePair| {
        plane_of(pair.lo()).ok().is_some_and(|p| {
            planes
                .get(p)
                .is_some_and(|view| view.problem().variables().binary_search(&pair).is_ok())
        })
    };
    let missing: Vec<FacePair> = judgement
        .census_pairs
        .iter()
        .copied()
        .filter(|&pair| !parts.order.contains(pair) && fold_counts(pair))
        .collect();
    if missing.is_empty() {
        Ok(())
    } else {
        Err(SpatialRefusal::OrderMissingPairs { pairs: missing })
    }
}

/// The stored sides grouped by the plane their pair lies in, each with its
/// `hi` face's position. A pair whose faces are unknown or in two planes is
/// left out: validity 5 refused those already.
fn sides_by_plane(
    parts: &SpatialParts,
    plane_of: &[usize],
    planes: usize,
) -> Vec<Vec<(FacePair, bool, usize)>> {
    let mut by_plane = vec![Vec::new(); planes];
    for (pair, side) in parts.order.pairs() {
        let (Some(lo), Some(hi)) = (
            parts.face_position(pair.lo()),
            parts.face_position(pair.hi()),
        ) else {
            continue;
        };
        if plane_of[lo] == plane_of[hi] {
            by_plane[plane_of[hi]].push((pair, side, hi));
        }
    }
    by_plane
}

/// A validated 3D state. Immutable: every operation returns a new one.
///
/// One with no open crease is a flat state read in 3D: what Edit's gate says
/// of a flat state, or the parent a 3D fold of flat paper starts from.
/// [`SpatialParts::normalise`] makes it a `State`, which is what a sequence
/// holds.
#[derive(Debug, Clone)]
pub struct SpatialState {
    parts: SpatialParts,
    derived: Arc<Derived>,
}

impl SpatialState {
    /// The only constructor: every check of the module docs.
    pub fn make(parts: SpatialParts) -> Result<SpatialState, SpatialRefusal> {
        Admitted::new(parts)?.check()
    }

    pub fn parts(&self) -> &SpatialParts {
        &self.parts
    }

    pub fn into_parts(self) -> SpatialParts {
        self.parts
    }

    /// Whether no crease is open.
    pub fn is_flat(&self) -> bool {
        self.parts.open.is_empty()
    }

    pub fn face_position(&self, id: FaceId) -> Option<usize> {
        self.parts.face_position(id)
    }

    /// Per face position: its pose, from Edit's placement.
    pub fn poses(&self) -> &[Pose] {
        self.derived.poses()
    }

    /// The face's pose, sheet to model frame.
    pub fn pose(&self, id: FaceId) -> Option<Pose> {
        self.face_position(id).map(|f| self.derived.poses()[f])
    }

    /// Per face position: its plane.
    pub fn plane_of(&self) -> &[usize] {
        self.derived.plane_of()
    }

    /// Every plane's view, its order relative to its up.
    pub fn planes(&self) -> &[PlaneView] {
        &self.derived.planes
    }

    /// The view of the plane the face lies in.
    pub fn plane_view_of(&self, id: FaceId) -> Option<&PlaneView> {
        self.face_position(id)
            .map(|f| &self.derived.planes[self.derived.plane_of()[f]])
    }

    /// The plane lying on the table, if paper lies there.
    pub fn table(&self) -> Option<usize> {
        self.derived.table
    }

    /// The face whose sheet polygon contains `p` by more than the tolerance.
    pub fn face_at(&self, p: Point) -> Option<FaceId> {
        self.parts.face_at(p)
    }

    /// The model-frame image of a sheet point inside a face.
    pub fn image_of(&self, p: Point) -> Option<Vec3> {
        let f = self.face_at(p).and_then(|id| self.face_position(id))?;
        Some(self.derived.poses()[f].apply2(p))
    }

    /// Edit's coplanar overlapping pairs: the pairs its census counts.
    pub fn census_pairs(&self) -> impl Iterator<Item = FacePair> + '_ {
        self.derived.judgement.census_pairs.iter().copied()
    }
}

#[cfg(test)]
mod tests {
    use oristudio_cp::folding3d::FoldedLineIndex;
    use oristudio_geometry::Line;

    use super::*;
    use crate::fold::PlainFold;
    use crate::pattern::{CreaseKind, Letter};
    use crate::refusal::Side;
    use crate::view::{Direction, StartSide};

    fn line(normal: Point, offset: f64) -> Line {
        Line::new(normal, offset).unwrap_or_else(|| unreachable!())
    }

    fn landed(state: &State, op: &PlainFold, precrease: bool) -> State {
        let folded = if precrease {
            state.precrease(op)
        } else {
            state.fold(op)
        };
        folded.unwrap_or_else(|e| panic!("{e}")).state
    }

    fn square() -> State {
        State::flat(Sheet::square(), StartSide::Front).unwrap_or_else(|e| panic!("{e}"))
    }

    /// Edit's 1×4 strip at (+90, +180, +90), every crease a valley: creases
    /// at x = 0.25, 0.5 and 0.75, the panel left of the first on the table
    /// as the root, the order empty.
    fn strip_of_valleys() -> SpatialParts {
        let sheet = Sheet::rectangle(4.0, 1.0).unwrap_or_else(|e| panic!("{e}"));
        let mut state = State::flat(sheet, StartSide::Front).unwrap_or_else(|e| panic!("{e}"));
        for c in [0.25, 0.5, 0.75] {
            let x = line([1.0, 0.0], c);
            let side = Side::of_point(&x, [1.0, 0.1]).unwrap_or_else(|| unreachable!());
            state = landed(&state, &PlainFold::new(x, side, Direction::Valley), true);
        }
        let mut parts = SpatialParts::from_state(&state);
        for (c, degrees) in [(0.25, 90.0), (0.5, 180.0), (0.75, 90.0)] {
            let k = parts
                .creases
                .iter()
                .position(|crease| {
                    crease.kind != CreaseKind::Border
                        && crease
                            .vertices
                            .iter()
                            .all(|v| parts.vertices[v.index()][0] == c)
                })
                .unwrap_or_else(|| unreachable!());
            parts.creases[k].kind = CreaseKind::Folded(Letter::Valley);
            if let Some(angle) = FoldAngle::from_degrees(degrees) {
                parts.open.insert(parts.creases[k].id, angle);
            }
        }
        parts.root = parts.face_at([0.1, 0.1]).unwrap_or_else(|| unreachable!());
        parts.root_pose = Pose::IDENTITY;
        parts.order = SideOrder::new();
        parts
    }

    /// Validity 7 and 8b read one folded-line index, built once per state
    /// ([`Judgement::folded_lines`]) and handed to each. On the strip of
    /// valleys, the first and last creases land on one folded line. With the
    /// standing pair in the order the middle crease's letter allows, the
    /// chord check finds those two creases' chords crossing on the index the
    /// gate builds, and the forward constraints a shared slot the order
    /// breaks; on an index of no folded lines neither finds anything, so each
    /// reads the index it is handed. Built twice, the index is the same, so
    /// sharing it changes no verdict.
    #[test]
    fn the_chord_check_and_the_forward_constraints_share_the_folded_lines() {
        let parts = strip_of_valleys();
        let admitted = Admitted::new(parts.clone()).unwrap_or_else(|e| panic!("{e}"));
        let judgement = &admitted.derived.judgement;
        let lines = judgement.folded_lines();
        assert_eq!(lines, judgement.folded_lines());
        assert_eq!(lines.cross_plane_groups, 1);
        let none = FoldedLineIndex {
            groups: Vec::new(),
            coincident_groups: 0,
            cross_plane_groups: 0,
        };
        let pairs = admitted.pairs();
        let [pair] = pairs[..] else {
            panic!("{pairs:?}")
        };
        let mut crossing = Vec::new();
        for side in [false, true] {
            let mut order = SideOrder::new();
            order.set_pair(pair, side);
            // The middle crease's letter is a full-fold seed, which reads no
            // folded line.
            let letter = judgement.forward_check(&parts, &order, &none);
            if letter.is_some() {
                assert!(
                    matches!(
                        letter,
                        Some(SpatialRefusal::Seed {
                            kind: oristudio_cp::folding3d::SeedKind::FullFold,
                            held: true,
                            ..
                        })
                    ),
                    "{letter:?}"
                );
                continue;
            }
            assert!(
                matches!(
                    judgement.chord_check(&parts, &order, &lines),
                    Some(SpatialRefusal::Interleaving { crossings: 1, .. })
                ),
                "{side}"
            );
            assert_eq!(judgement.chord_check(&parts, &order, &none), None);
            assert!(
                matches!(
                    judgement.forward_check(&parts, &order, &lines),
                    Some(SpatialRefusal::Seed {
                        kind: oristudio_cp::folding3d::SeedKind::SharedSlot,
                        held: true,
                        ..
                    })
                ),
                "{side}"
            );
            crossing.push(side);
        }
        assert_eq!(crossing.len(), 1, "one order keeps the letter");
    }

    /// Validity 4: every stored angle is the one the placement measures. On
    /// the square with its right half raised 90° by a valley, Edit's
    /// placement agrees with the stored angle; placed by the opposite turn
    /// (a sign slip in a hinge update), the crease is named.
    #[test]
    fn a_hinge_placed_by_the_other_turn_is_refused() {
        let x = line([1.0, 0.0], 0.5);
        let precreased = landed(
            &square(),
            &PlainFold::new(x, Side::Positive, Direction::Valley),
            true,
        );
        let mut parts = SpatialParts::from_state(&precreased);
        let k = parts
            .creases
            .iter()
            .position(|c| matches!(c.kind, CreaseKind::Flat(_)))
            .unwrap_or_else(|| unreachable!());
        parts.creases[k].kind = CreaseKind::Folded(Letter::Valley);
        let edge = parts.creases[k].id;
        let right = FoldAngle::from_degrees(90.0).unwrap_or_else(|| unreachable!());
        parts.open.insert(edge, right);
        parts.root = parts.face_at([0.25, 0.5]).unwrap_or_else(|| unreachable!());
        parts.root_pose = Pose::IDENTITY;
        let admitted = Admitted::new(parts.clone()).unwrap_or_else(|e| panic!("{e}"));
        let topology = &admitted.derived.topology;
        let mut poses = admitted.poses().to_vec();
        assert_eq!(edit::hinge_mismatch(&parts, topology, &poses), None);

        let moved = parts
            .face_at([0.75, 0.5])
            .and_then(|id| parts.face_position(id))
            .unwrap_or_else(|| unreachable!());
        // Down through the table instead of up toward the viewer.
        poses[moved] = Pose::about_line([0.5, 0.0, 0.0], [0.0, 1.0, 0.0], 0.0, 1.0);
        match edit::hinge_mismatch(&parts, topology, &poses) {
            Some(SpatialRefusal::HingeMismatch {
                edge: named,
                stored_degrees,
                measured_degrees,
            }) => {
                assert_eq!(named, edge);
                assert_eq!(stored_degrees, 90.0);
                assert!((measured_degrees + 90.0).abs() < 1e-9, "{measured_degrees}");
            }
            other => panic!("{other:?}"),
        }
    }

    /// The plan's claim for validity 6: paper through paper at a 0° crease
    /// running through another face is seen by Fold's per-plane checker
    /// alone (Edit's `pierce_constraint` sets no rule for an unfolded crease
    /// through a face). A corner precreased, then the left edge folded over
    /// the base: the corner put under the base and the rest of the edge on
    /// it pass through the base at the corner's crease, and Edit's chord
    /// check, face against face and Edit's forward constraints all pass that
    /// order.
    #[test]
    fn only_the_per_plane_check_sees_paper_through_paper_at_a_0_degree_crease() {
        let diagonal = Line::from_points([0.2, 0.0], [0.0, 0.2]).unwrap_or_else(|| unreachable!());
        let corner = Side::of_point(&diagonal, [0.0, 0.0]).unwrap_or_else(|| unreachable!());
        let s = landed(
            &square(),
            &PlainFold::new(diagonal, corner, Direction::Valley),
            true,
        );
        let s = landed(
            &s,
            &PlainFold::new(line([1.0, 0.0], 0.3), Side::Negative, Direction::Valley),
            false,
        );
        let mut parts = SpatialParts::from_state(&s);
        let pair = FacePair::new(
            parts
                .face_at([0.05, 0.05])
                .unwrap_or_else(|| unreachable!()),
            parts.face_at([0.5, 0.5]).unwrap_or_else(|| unreachable!()),
        )
        .unwrap_or_else(|| unreachable!());
        let side = parts.order.pair(pair).unwrap_or_else(|| unreachable!());
        parts.order.set_pair(pair, !side);

        let mut admitted = Admitted::new(parts.clone()).unwrap_or_else(|e| panic!("{e}"));
        let judgement = &admitted.derived.judgement;
        let lines = judgement.folded_lines();
        assert_eq!(
            order_shape(&parts, judgement, &admitted.derived.planes),
            Ok(())
        );
        assert_eq!(judgement.chord_check(&parts, &parts.order, &lines), None);
        assert_eq!(
            contact::first_crossing(
                &parts,
                &judgement.poses,
                &judgement.plane_of,
                &admitted.derived.topology
            ),
            None
        );
        assert_eq!(judgement.forward_check(&parts, &parts.order, &lines), None);
        let by_plane = sides_by_plane(&parts, &judgement.plane_of, 1);
        admitted.derived.planes[0].set_order(&by_plane[0]);
        assert!(matches!(
            plane::check(
                &admitted.derived.planes[0],
                0,
                &parts,
                &admitted.derived.topology
            ),
            Err(SpatialRefusal::Plane {
                refusal: FoldRefusal::LayerOrder { .. },
                ..
            })
        ));
    }
}
