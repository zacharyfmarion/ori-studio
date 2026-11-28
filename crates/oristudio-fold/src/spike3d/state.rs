//! The 3D state (plan, "State model" and "Validity").
//!
//! [`SpatialState::make`] is the constructor; it runs, in order:
//!
//! 1. the sheet checks of the flat gate, copied (structure, the topology,
//!    vertices and borders on the sheet, crease marks, convex faces covering
//!    the sheet), and the open angles' shape;
//! 2. Edit's admission on the crease pattern with angles (`edit::judge`):
//!    closure at every vertex, path independence, no cut, connected; a
//!    `LocalCrossing` is refused;
//! 3. Edit's plane partition with no tolerance alarm, and the face map;
//! 4. hinges: every stored angle is the one Edit's placement measures;
//! 5. the plane views, each image within the tolerance of Edit's placement;
//! 6. the order's shape on Edit's census: every stored pair coplanar and
//!    overlapping, every coplanar overlap stored;
//! 7. per plane, the flat layer-order checker (`FoldedView`, `build_within`,
//!    `check_problem`);
//! 8. Edit's chord check (`interleavings`) with Fold's order as its `above`,
//!    then Edit's forward constraints (`build_constraints`): Fold's order
//!    holds every seed (the wall rule among them) and Edit finds no crossing
//!    at a line through a face, which the chord check never reads
//!    (`contact.rs`; part 2, "8b", not in the plan's list);
//! 9. face against face, the plan's validity 8 (`contact.rs`).
//!
//! A flat `State` converts with [`SpatialState::from_flat`]: one plane, the
//! table, whose view is the flat geometry; Edit's gate is not re-run on it
//! (the flat gate already admitted it; `judge_flat` runs Edit's on demand).

use std::collections::BTreeSet;
use std::sync::Arc;

use oristudio_geometry::convex;
use oristudio_layer_order::{
    ConstraintProblem, Edge, EdgeKind, Face as ViewFace, FoldedView, MAX_FACES,
    MAX_STACKED_TRIPLES, Scope, check_problem,
};

use crate::isometry::Isometry;
use crate::numerics::TOL;
use crate::pattern::{CreaseKind, FaceId, VertexId};
use crate::refusal::FoldRefusal;
use crate::state::{Geometry, State, StateParts, Topology};

use super::angle;
use super::contact;
use super::edit::{self, Judged, Judgement};
use super::geom::{PlaneFrame, Pose, Vec3, distance};
use super::parts::{SideOrder, SpatialParts};
use super::plane::{self, PlaneView};
use super::refusal::Refusal3d;

type Point = [f64; 2];

/// What [`SpatialState::make`] derived.
#[derive(Debug, Clone)]
pub struct Derived {
    pub(crate) topology: Topology,
    /// Per face position: its rigid motion, sheet to model frame.
    pub poses: Vec<Pose>,
    /// Per face position: its plane.
    pub plane_of: Vec<usize>,
    pub views: Vec<PlaneView>,
    /// The plane lying on the table, if paper lies there.
    pub table: Option<usize>,
    /// Edit's answer; none for a state converted from a flat one.
    pub judgement: Option<Judgement>,
    /// The worst disagreement between a plane view's image and Edit's
    /// placement of the same face.
    pub view_residual: f64,
}

impl Derived {
    /// Validity 8 on these parts: faces in two planes whose interiors cross.
    pub fn face_crossings(&self, parts: &SpatialParts) -> Vec<contact::FaceCrossing> {
        contact::faces_cross(parts, &self.poses, &self.plane_of, &self.topology)
    }
}

#[derive(Debug, Clone)]
pub struct SpatialState {
    parts: SpatialParts,
    derived: Arc<Derived>,
}

impl SpatialState {
    pub fn parts(&self) -> &SpatialParts {
        &self.parts
    }

    pub fn derived(&self) -> &Derived {
        &self.derived
    }

    pub fn is_flat(&self) -> bool {
        self.parts.open.is_empty()
    }

    /// A flat state as a 3D one: no open crease, one plane (the table),
    /// every pose the embedding of the face's isometry.
    pub fn from_flat(state: &State) -> SpatialState {
        let p = state.parts();
        let order = plane::sides_from_above(&p.order, |id| state.front_up(id));
        let parts = SpatialParts {
            sheet: p.sheet.clone(),
            vertices: p.vertices.clone(),
            creases: p.creases.clone(),
            faces: p.faces.clone(),
            marks: p.marks.clone(),
            view: p.view,
            step: p.step,
            open: Default::default(),
            order,
            root: p.root,
            root_pose: Pose::embed(&p.root_isometry),
        };
        let topology = state.topology().clone();
        let poses: Vec<Pose> = state
            .geometry()
            .isometries
            .iter()
            .map(Pose::embed)
            .collect();
        let members: Vec<usize> = (0..parts.faces.len()).collect();
        let root = state.face_position(p.root).unwrap_or(0);
        // The flat state's own geometry, walked again by the plane view's
        // copy of its walk: the same isometries, to the bit (tested).
        let view = plane::build(
            &parts,
            &topology,
            &poses,
            &members,
            PlaneFrame::TABLE,
            root,
            Some(p.root_isometry),
        )
        .unwrap_or_else(|_| table_view_from(state, &parts));
        SpatialState {
            derived: Arc::new(Derived {
                topology,
                poses,
                plane_of: vec![0; parts.faces.len()],
                views: vec![view],
                table: Some(0),
                judgement: None,
                view_residual: 0.0,
            }),
            parts,
        }
    }

    /// The only constructor of a 3D state: every check of the module docs.
    pub fn make(parts: SpatialParts) -> Result<SpatialState, Refusal3d> {
        let (parts, derived) = derive(parts)?;
        check_order(&parts, &derived)?;
        Ok(SpatialState {
            parts,
            derived: Arc::new(derived),
        })
    }

    /// [`SpatialState::make`] in two halves, for the fold, which needs the
    /// derived planes before it can build the order.
    pub(crate) fn derive_only(parts: SpatialParts) -> Result<(SpatialParts, Derived), Refusal3d> {
        derive(parts)
    }

    pub(crate) fn finish(
        parts: SpatialParts,
        mut derived: Derived,
    ) -> Result<SpatialState, Refusal3d> {
        for view in &mut derived.views {
            view.refresh_order(&parts);
        }
        check_order(&parts, &derived)?;
        Ok(SpatialState {
            parts,
            derived: Arc::new(derived),
        })
    }

    pub fn face_position(&self, id: FaceId) -> Option<usize> {
        self.parts.face_position(id)
    }

    /// The thick-layer oracle on this state (`thick.rs`).
    pub fn thick(&self) -> super::thick::Realised {
        super::thick::realise(&self.parts, &self.derived, super::thick::Bars::DEFAULT)
    }

    /// The thick-layer oracle on this state's crease pattern and placement
    /// with `order` in place of its own, checking nothing else: what the
    /// oracle says of an order the gate may refuse. (The oracle reads the
    /// stored sides and the poses, never a plane view's order.)
    pub fn thick_with_order(&self, order: &SideOrder) -> super::thick::Realised {
        let mut parts = self.parts.clone();
        parts.order = order.clone();
        super::thick::realise(&parts, &self.derived, super::thick::Bars::DEFAULT)
    }

    /// Validity 8 on this state's own placement.
    pub fn face_crossings(&self) -> Vec<contact::FaceCrossing> {
        self.derived.face_crossings(&self.parts)
    }

    pub fn pose(&self, id: FaceId) -> Option<Pose> {
        self.face_position(id).map(|f| self.derived.poses[f])
    }

    /// The face whose sheet polygon contains `p` by more than the
    /// tolerance.
    pub fn face_at(&self, p: Point) -> Option<FaceId> {
        let mut hits = (0..self.parts.faces.len())
            .filter(|&f| convex::contains_point(&self.parts.sheet_polygon(f), p, TOL));
        let first = hits.next()?;
        hits.next().is_none().then_some(self.parts.faces[first].id)
    }

    /// The view of the plane the face lies in.
    pub fn view_of(&self, id: FaceId) -> Option<&PlaneView> {
        self.face_position(id)
            .map(|f| &self.derived.views[self.derived.plane_of[f]])
    }

    /// The model-frame image of a sheet point inside a face.
    pub fn image_of(&self, p: Point) -> Option<Vec3> {
        let f = self.face_at(p).and_then(|id| self.face_position(id))?;
        Some(self.derived.poses[f].apply2(p))
    }

    /// A state with no open crease as a flat `State` (plan, "A state with
    /// no open crease is flat"), when the root lies on the table. A root off
    /// the table needs the fold's `up` (D5), which the fold applies itself.
    pub fn normalise(&self) -> Result<State, Refusal3d> {
        if !self.is_flat() {
            return Err(Refusal3d::Unsupported(
                "normalise a state with an open crease",
            ));
        }
        let root_isometry = self.parts.root_pose.restrict().ok_or(Refusal3d::NeedsUp)?;
        flat_state(&self.parts, &self.derived.topology, root_isometry)
    }
}

/// A flat `State` from parts with no open crease and the root's isometry:
/// sides read as `above` on the flat geometry, then the flat gate.
pub(crate) fn flat_state(
    parts: &SpatialParts,
    topology: &Topology,
    root_isometry: Isometry,
) -> Result<State, Refusal3d> {
    let mut flat = parts.as_flat(root_isometry, Default::default());
    let root = parts
        .face_position(parts.root)
        .ok_or(FoldRefusal::UnknownRoot { face: parts.root })?;
    let geometry = Geometry::derive(&flat, topology, root, TOL)?;
    flat.order = above_from_sides(parts, &geometry, &parts.order)?;
    Ok(State::make(flat)?)
}

/// Sides read as `above` in a flat frame.
pub(crate) fn above_from_sides(
    parts: &SpatialParts,
    geometry: &Geometry,
    sides: &SideOrder,
) -> Result<oristudio_layer_order::LayerOrder, Refusal3d> {
    let mut order = oristudio_layer_order::LayerOrderBuilder::with_capacity(sides.len());
    for (&(lo, hi), &lo_on_hi_front) in sides {
        let g = parts
            .face_position(hi)
            .ok_or(Refusal3d::Invalid(format!("order names face {hi}")))?;
        let lo_above = lo_on_hi_front == geometry.isometries[g].front_up();
        let set = if lo_above {
            order.set_above(lo, hi)
        } else {
            order.set_above(hi, lo)
        };
        set.map_err(|_| FoldRefusal::DuplicateId {
            what: "face",
            id: lo.0,
        })?;
    }
    Ok(order.build())
}

/// The table view straight from a flat state's geometry: the fallback when
/// the copied walk refuses, which it never should (tested).
fn table_view_from(state: &State, parts: &SpatialParts) -> PlaneView {
    let geometry = state.geometry();
    let nf = parts.faces.len();
    PlaneView {
        frame: PlaneFrame::TABLE,
        member: vec![true; nf],
        members: (0..nf).collect(),
        isometries: geometry.isometries.clone(),
        images: geometry.images.clone(),
        boxes: geometry.boxes.clone(),
        vertex_images: geometry.vertex_images.iter().map(|&p| Some(p)).collect(),
        order: state.order().clone(),
        residual: geometry.residual,
    }
}

/// The sheet checks of `state/gate.rs`'s `before_order`, copied: what holds
/// of a 3D state's crease pattern as of a flat one's.
fn sheet_checks(parts: &StateParts) -> Result<Topology, FoldRefusal> {
    if parts.faces.len() > MAX_FACES {
        return Err(FoldRefusal::TooManyFaces {
            face_count: parts.faces.len(),
            limit: MAX_FACES,
        });
    }
    if !parts.view.rotation.is_finite() {
        return Err(FoldRefusal::ViewNotFinite);
    }
    for pair in parts.faces.windows(2) {
        if pair[0].id == pair[1].id {
            return Err(FoldRefusal::DuplicateId {
                what: "face",
                id: pair[0].id.0,
            });
        }
    }
    for pair in parts.creases.windows(2) {
        if pair[0].id == pair[1].id {
            return Err(FoldRefusal::DuplicateId {
                what: "crease",
                id: pair[0].id.0,
            });
        }
    }
    parts
        .faces
        .binary_search_by_key(&parts.root, |f| f.id)
        .map_err(|_| FoldRefusal::UnknownRoot { face: parts.root })?;
    let topology = Topology::build(parts)?;
    on_the_sheet(parts)?;
    crate::crease_marks::check(parts)?;
    let mut area = 0.0;
    for face in &parts.faces {
        let ring: Vec<Point> = face
            .ring
            .iter()
            .map(|v| parts.vertices[v.index()])
            .collect();
        if !convex::is_convex(&ring, TOL) {
            return Err(FoldRefusal::NonConvexFace { face: face.id });
        }
        area += convex::signed_area(&ring);
    }
    let sheet_area = parts.sheet.area();
    if (area - sheet_area).abs() > TOL {
        return Err(FoldRefusal::AreaMismatch {
            faces_area: area,
            sheet_area,
        });
    }
    Ok(topology)
}

/// `state/gate.rs`'s `on_the_sheet`, copied.
fn on_the_sheet(parts: &StateParts) -> Result<(), FoldRefusal> {
    let sheet = &parts.sheet;
    for (v, p) in parts.vertices.iter().enumerate() {
        if !(p[0].is_finite() && p[1].is_finite() && sheet.contains(*p, -TOL)) {
            return Err(FoldRefusal::VertexOffSheet {
                vertex: VertexId(v as u32),
            });
        }
    }
    let outline = sheet.outline();
    let sides: Vec<convex::HalfPlane> = (0..outline.len())
        .filter_map(|i| convex::HalfPlane::left_of(outline[i], outline[(i + 1) % outline.len()]))
        .collect();
    for crease in parts
        .creases
        .iter()
        .filter(|c| c.kind == CreaseKind::Border)
    {
        let ends = crease.vertices.map(|v| parts.vertices[v.index()]);
        let along =
            |side: &convex::HalfPlane| ends.iter().all(|&p| side.signed_distance(p).abs() <= TOL);
        if !sides.iter().any(along) {
            return Err(FoldRefusal::BorderOffOutline { edge: crease.id });
        }
    }
    Ok(())
}

/// Steps 1–5 of the module docs.
fn derive(mut parts: SpatialParts) -> Result<(SpatialParts, Derived), Refusal3d> {
    parts.faces.sort_by_key(|f| f.id);
    parts.creases.sort_by_key(|c| c.id);
    let topology = sheet_checks(&parts.as_flat(Isometry::IDENTITY, Default::default()))?;
    for (&edge, &m) in &parts.open {
        let k = parts
            .crease_position(edge)
            .ok_or(Refusal3d::Invalid(format!("open names crease {edge}")))?;
        if !parts.creases[k].kind.is_folded() || m == 0 || i64::from(m) >= angle::FULL {
            return Err(Refusal3d::Invalid(format!(
                "crease {edge} is open at {m} units but is {:?}",
                parts.creases[k].kind
            )));
        }
    }
    let root = parts
        .face_position(parts.root)
        .ok_or(FoldRefusal::UnknownRoot { face: parts.root })?;
    if parts.root_pose.rigidity_error() > TOL {
        return Err(FoldRefusal::RootNotRigid { face: parts.root }.into());
    }

    let judgement = edit::judge(&Judged {
        sheet: &parts.sheet,
        vertices: &parts.vertices,
        creases: &parts.creases,
        faces: &parts.faces,
        open: &parts.open,
        topology: &topology,
        root,
        root_pose: parts.root_pose,
    })?;
    // Validity 4: Edit's angle bar, in degrees.
    let hinge_bar = oristudio_cp::folding3d::Fold3dTolerances::DEFAULT
        .angle_radians
        .to_degrees();
    if judgement.hinge_error_degrees > hinge_bar
        && let Some(edge) = judgement.worst_hinge
    {
        let k = parts.crease_position(edge).unwrap_or(0);
        let stored = angle::signed(&parts.creases[k], &parts.open).map_or(0.0, angle::degrees);
        return Err(Refusal3d::HingeMismatch {
            edge,
            stored_degrees: stored,
            measured_degrees: stored + judgement.hinge_error_degrees,
        });
    }

    // Planes, the table among them, and their frames.
    let poses = judgement.poses.clone();
    let span = 1.0;
    let distance_bar = oristudio_cp::folding3d::Fold3dTolerances::DEFAULT.distance_relative * span;
    let angle_bar = oristudio_cp::folding3d::Fold3dTolerances::DEFAULT.angle_radians;
    let mut table = None;
    let mut frames = Vec::with_capacity(judgement.planes.len());
    for (p, members) in judgement.planes.iter().enumerate() {
        let up = judgement.ups[p];
        let flat_normal = up[0].hypot(up[1]) <= angle_bar.sin();
        let on_table = flat_normal
            && members.iter().all(|&f| {
                parts.faces[f]
                    .ring
                    .iter()
                    .all(|v| poses[f].apply2(parts.vertices[v.index()])[2].abs() <= distance_bar)
            });
        if on_table && table.is_none() {
            table = Some(p);
            frames.push(PlaneFrame::TABLE);
        } else {
            let f = members[0];
            let ring = &parts.faces[f].ring;
            let mut c = [0.0; 3];
            for v in ring {
                let x = poses[f].apply2(parts.vertices[v.index()]);
                c = [c[0] + x[0], c[1] + x[1], c[2] + x[2]];
            }
            let n = ring.len() as f64;
            frames.push(PlaneFrame::from_normal([c[0] / n, c[1] / n, c[2] / n], up));
        }
    }
    let root_iso = parts.root_pose.restrict();
    let mut views = Vec::with_capacity(frames.len());
    let mut view_residual: f64 = 0.0;
    for (p, members) in judgement.planes.iter().enumerate() {
        let frame = frames[p];
        let anchor = if Some(p) == table { root_iso } else { None };
        let view =
            plane::build(&parts, &topology, &poses, members, frame, root, anchor).map_err(|e| {
                Refusal3d::PlaneView {
                    plane: p,
                    message: e.to_string(),
                }
            })?;
        for &f in members {
            let iso = view.isometries[f];
            for v in &parts.faces[f].ring {
                let s = parts.vertices[v.index()];
                let d = distance(frame.to_3d(iso.apply(s)), poses[f].apply2(s));
                view_residual = view_residual.max(d);
            }
        }
        views.push(view);
    }
    if view_residual > TOL {
        if std::env::var_os("SPIKE3D_DEBUG").is_some() {
            eprintln!(
                "planes {:?} ups {:?} table {table:?}",
                judgement.planes, judgement.ups
            );
            for (f, pose) in poses.iter().enumerate() {
                eprintln!("face {f} plane {} pose {pose:?}", judgement.plane_of[f]);
            }
            for (p, view) in views.iter().enumerate() {
                eprintln!("view {p} frame {:?} isos {:?}", view.frame, view.isometries);
            }
        }
        return Err(Refusal3d::PlaneView {
            plane: usize::MAX,
            message: format!("a plane view is {view_residual} from Edit's placement"),
        });
    }
    let plane_of = judgement.plane_of.clone();
    Ok((
        parts,
        Derived {
            topology,
            poses,
            plane_of,
            views,
            table,
            judgement: Some(judgement),
            view_residual,
        },
    ))
}

/// Steps 6–9 of the module docs.
pub(crate) fn check_order(parts: &SpatialParts, derived: &Derived) -> Result<(), Refusal3d> {
    let Some(judgement) = &derived.judgement else {
        return Ok(());
    };
    // 6. The order's shape on Edit's census.
    let stored: BTreeSet<(FaceId, FaceId)> = parts.order.keys().copied().collect();
    let missing: Vec<(FaceId, FaceId)> = judgement
        .census_pairs
        .difference(&stored)
        .copied()
        .collect();
    let extra: Vec<(FaceId, FaceId)> = stored
        .difference(&judgement.census_pairs)
        .copied()
        .collect();
    if !missing.is_empty() || !extra.is_empty() {
        return Err(Refusal3d::OrderShape { missing, extra });
    }
    // 7. Per plane, the flat checker.
    for (p, view) in derived.views.iter().enumerate() {
        check_plane(parts, &derived.topology, view, p)?;
    }
    // 8. Edit's chord check.
    let (crossings, unordered, _) = judgement.chord_check(&parts.order, &parts.faces);
    if crossings > 0 || unordered > 0 {
        return Err(Refusal3d::Interleaving {
            crossings,
            unordered,
        });
    }
    // 8b. Edit's forward constraints: the wall rule and the crossings at
    // lines through faces, which the chord check never reads (`contact.rs`).
    let forward = judgement.constraint_check(&parts.order, &parts.faces);
    if forward.crossing_count > 0 {
        return Err(Refusal3d::EditCrossing {
            count: forward.crossing_count,
            first: forward.crossings.first().cloned().unwrap_or_default(),
        });
    }
    if let Some(seed) = forward.contradicted.first() {
        return Err(Refusal3d::EditSeed {
            seed: seed.clone(),
            unordered: false,
        });
    }
    if let Some(seed) = forward.unordered.first() {
        return Err(Refusal3d::EditSeed {
            seed: seed.clone(),
            unordered: true,
        });
    }
    // 9. Face against face (the plan's validity 8).
    let crossed = contact::faces_cross(parts, &derived.poses, &derived.plane_of, &derived.topology);
    if let Some(c) = crossed.first() {
        return Err(Refusal3d::FacesCross {
            faces: c.faces,
            depth: c.depth,
        });
    }
    Ok(())
}

/// One plane's folded view and its layer-order check.
pub(crate) fn check_plane(
    parts: &SpatialParts,
    topology: &Topology,
    view: &PlaneView,
    p: usize,
) -> Result<(), Refusal3d> {
    let refused = |message: String| Refusal3d::PlaneView { plane: p, message };
    let faces: Vec<ViewFace> = view
        .members
        .iter()
        .map(|&f| ViewFace {
            id: parts.faces[f].id,
            polygon: view.images[f].clone(),
            front_up: view.front_up(f),
        })
        .collect();
    let mut edges = Vec::new();
    for (k, crease) in parts.creases.iter().enumerate() {
        if crease.kind == CreaseKind::Border {
            continue;
        }
        let [f, g] = match topology.crease_faces[k][..] {
            [f, g] => [f, g],
            _ => continue,
        };
        if !view.member[f] || !view.member[g] {
            continue;
        }
        if parts.open.contains_key(&crease.id) {
            return Err(refused(format!(
                "open crease {} inside one plane",
                crease.id
            )));
        }
        let t = &view.isometries[f];
        edges.push(Edge {
            faces: [parts.faces[f].id, parts.faces[g].id],
            segment: crease.vertices.map(|v| t.apply(parts.vertices[v.index()])),
            kind: match crease.kind {
                CreaseKind::Folded(letter) => EdgeKind::Folded(Some(letter)),
                _ => EdgeKind::Flat,
            },
        });
    }
    let folded = FoldedView::new(faces, edges).map_err(|e| refused(e.to_string()))?;
    let problem = ConstraintProblem::build_within(&folded, MAX_STACKED_TRIPLES)
        .map_err(|e| refused(e.to_string()))?;
    let report = check_problem(&problem, &folded, &view.order, Scope::All)
        .map_err(|e| refused(e.to_string()))?;
    if !report.violations.is_empty() {
        if std::env::var_os("SPIKE3D_DEBUG").is_some() {
            eprintln!("plane {p} frame {:?}", view.frame);
            for &f in &view.members {
                eprintln!(
                    "  face {} front_up {} image {:?} pose normal",
                    parts.faces[f].id,
                    view.front_up(f),
                    view.images[f]
                );
            }
            eprintln!("  order {:?}", parts.order);
            eprintln!("  open {:?}", parts.open);
            for c in &parts.creases {
                eprintln!("  crease {} {:?} {:?}", c.id, c.vertices, c.kind);
            }
        }
        return Err(Refusal3d::PlaneOrder {
            plane: p,
            violations: report.violations,
        });
    }
    Ok(())
}

/// Edit's gate on a flat state (exit criterion 4 for the spike's flat
/// results): admission, the face map, the poses anchored at the root, the
/// hinges, the census and the chord check with the state's own order.
pub fn judge_flat(state: &State) -> Result<FlatJudgement, Refusal3d> {
    let p = state.parts();
    let root = state
        .face_position(p.root)
        .ok_or(FoldRefusal::UnknownRoot { face: p.root })?;
    let open = Default::default();
    let judgement = edit::judge(&Judged {
        sheet: &p.sheet,
        vertices: &p.vertices,
        creases: &p.creases,
        faces: &p.faces,
        open: &open,
        topology: state.topology(),
        root,
        root_pose: Pose::embed(&p.root_isometry),
    })?;
    let sides = plane::sides_from_above(&p.order, |id| state.front_up(id));
    let (crossings, unordered, _) = judgement.chord_check(&sides, &p.faces);
    let stored: BTreeSet<(FaceId, FaceId)> = sides.keys().copied().collect();
    let census_missing_pairs: Vec<(FaceId, FaceId)> = judgement
        .census_pairs
        .difference(&stored)
        .copied()
        .collect();
    let census_extra_pairs: Vec<(FaceId, FaceId)> = stored
        .difference(&judgement.census_pairs)
        .copied()
        .collect();
    let census_missing = census_missing_pairs.len();
    let census_extra = census_extra_pairs.len();
    let forward = judgement.constraint_check(&sides, &p.faces);
    // How far Edit's placement is from the flat state's own isometries.
    let mut placement_residual: f64 = 0.0;
    for (f, face) in p.faces.iter().enumerate() {
        let own = Pose::embed(&state.geometry().isometries[f]);
        let points = face.ring.iter().map(|v| p.vertices[v.index()]);
        placement_residual = placement_residual.max(own.distance_on(&judgement.poses[f], points));
    }
    Ok(FlatJudgement {
        judgement,
        crossings,
        unordered,
        census_missing,
        census_extra,
        census_missing_pairs,
        census_extra_pairs,
        placement_residual,
        forward,
    })
}

/// What [`judge_flat`] found.
#[derive(Debug, Clone)]
pub struct FlatJudgement {
    pub judgement: Judgement,
    pub crossings: usize,
    pub unordered: usize,
    /// Edit's coplanar overlaps missing from the order, and pairs of the
    /// order Edit does not count.
    pub census_missing: usize,
    pub census_extra: usize,
    pub census_missing_pairs: Vec<(FaceId, FaceId)>,
    pub census_extra_pairs: Vec<(FaceId, FaceId)>,
    /// The largest distance between Edit's placement of a face and the flat
    /// state's own isometry of it.
    pub placement_residual: f64,
    /// Validity 8b, Edit's forward constraints, on the flat order.
    pub forward: contact::Forward,
}

/// The largest distance between a face's points under `predicted` and
/// `actual` poses, over every face's ring.
pub fn pose_residual(parts: &SpatialParts, predicted: &[Pose], actual: &[Pose]) -> (f64, usize) {
    let mut worst = (0.0_f64, 0usize);
    for (f, face) in parts.faces.iter().enumerate() {
        let points = face.ring.iter().map(|v| parts.vertices[v.index()]);
        let d = predicted[f].distance_on(&actual[f], points);
        if d > worst.0 || d.is_nan() {
            worst = (d, f);
        }
    }
    worst
}
