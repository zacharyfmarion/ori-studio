//! A plane view (plan, "State model": "Fold's own, per plane"): one plane's
//! faces with their 2D images in the plane's frame, its order relative to
//! the plane's up, and the flat layer order's folded view and constraint
//! problem over them. This is what the flat fold code runs on.
//!
//! The images come from Fold's own walk, as a flat state's do
//! (`state/derive.rs`): within a plane, faces joined across a crease at 0° or
//! 180° are one *patch*, and the walk crosses a folded crease by reflecting
//! across its sheet line and a flat one by keeping the isometry. A patch
//! starts from an anchor: the root, with its pose laid on the table (its
//! exact isometry, for a root that never left it), when the plane is the
//! table ([`Table`]) and the root lies in it; otherwise the patch's first
//! face, with Edit's placement of it read in the plane's frame. So the
//! table's view of a state with no open crease is the geometry of the flat
//! state it normalises to, bit for bit, and every image is checked against
//! Edit's placement ([`SpatialRefusal::PlaneOffPlacement`]): Edit's
//! placement, read in the plane's frame, never averaged.
//!
//! A view holds its members only (faces by their position in the state,
//! ascending, and the vertices they use), so a state of many planes costs no
//! more than one of a single plane.

use std::collections::{BTreeMap, VecDeque};
use std::sync::Arc;

use oristudio_cp::folding3d::Fold3dTolerances;
use oristudio_geometry::convex;
use oristudio_layer_order::{
    ConstraintProblem, Edge, EdgeKind, Face as ViewFace, FacePair, FoldedView, LayerOrder,
    LayerOrderBuilder, LayerOrderError, MAX_STACKED_TRIPLES, Scope, check_problem,
};

use crate::isometry::Isometry;
use crate::numerics::TOL;
use crate::pattern::{CreaseKind, VertexId};
use crate::refusal::FoldRefusal;
use crate::state::{Topology, folded_image, reflection_through};

use super::SpatialParts;
use super::pose::{PlaneFrame, Pose, Vec3, distance};
use super::refusal::SpatialRefusal;

type Point = [f64; 2];

/// One plane of a 3D state (see the module docs).
#[derive(Debug, Clone)]
pub struct PlaneView {
    frame: PlaneFrame,
    /// The members' face positions, ascending.
    members: Vec<usize>,
    /// Per member: sheet to plane coordinates.
    isometries: Vec<Isometry>,
    /// Per member: its image, counter-clockwise.
    images: Vec<Vec<Point>>,
    /// The members' vertices, ascending, each with its image through the
    /// face the walk reached it by first.
    vertex_images: Vec<(VertexId, Point)>,
    /// The largest disagreement between two images of one vertex.
    residual: f64,
    /// The members' order, `above` relative to the plane's up.
    order: LayerOrder,
    /// The members as the layer order sees them.
    view: FoldedView,
    /// The folded view's edges as crease positions, to name a refusal's
    /// faces as the flat gate does.
    edge_creases: Vec<usize>,
    problem: Arc<ConstraintProblem>,
}

impl PlaneView {
    /// The plane's frame: its up, and the axes its 2D images are read in.
    pub fn frame(&self) -> PlaneFrame {
        self.frame
    }

    /// The face positions in this plane, ascending.
    pub fn members(&self) -> &[usize] {
        &self.members
    }

    fn member(&self, position: usize) -> Option<usize> {
        self.members.binary_search(&position).ok()
    }

    /// Whether the face at this position lies in the plane.
    pub fn contains(&self, position: usize) -> bool {
        self.member(position).is_some()
    }

    /// The face's isometry, sheet to plane coordinates; none off the plane.
    pub fn isometry(&self, position: usize) -> Option<Isometry> {
        self.member(position).map(|m| self.isometries[m])
    }

    /// The face's image in the plane, counter-clockwise; none off it.
    pub fn image(&self, position: usize) -> Option<&[Point]> {
        self.member(position).map(|m| self.images[m].as_slice())
    }

    /// Whether the face shows its front to the plane's up.
    pub fn front_up(&self, position: usize) -> Option<bool> {
        self.isometry(position).map(|t| t.front_up())
    }

    /// The vertex's image in the plane; none for a vertex of no member.
    pub fn vertex_image(&self, vertex: VertexId) -> Option<Point> {
        self.vertex_images
            .binary_search_by_key(&vertex, |&(v, _)| v)
            .ok()
            .map(|k| self.vertex_images[k].1)
    }

    /// The members' vertices, ascending, with their images.
    pub fn vertex_images(&self) -> &[(VertexId, Point)] {
        &self.vertex_images
    }

    /// An image per vertex of a state with `vertex_count` vertices, none for
    /// a vertex off the plane: the table the flat code reads.
    pub fn vertex_table(&self, vertex_count: usize) -> Vec<Option<Point>> {
        let mut table = vec![None; vertex_count];
        for &(v, p) in &self.vertex_images {
            if let Some(slot) = table.get_mut(v.index()) {
                *slot = Some(p);
            }
        }
        table
    }

    /// The largest disagreement between two images of one vertex.
    pub fn residual(&self) -> f64 {
        self.residual
    }

    /// The members' order, `above` relative to the plane's up. Empty until
    /// the state's order is given ([`super::Admitted::with_order`]).
    pub fn order(&self) -> &LayerOrder {
        &self.order
    }

    /// The members as the flat layer order sees them.
    pub fn folded_view(&self) -> &FoldedView {
        &self.view
    }

    /// The flat layer order's constraint problem over the members.
    pub fn problem(&self) -> &ConstraintProblem {
        &self.problem
    }

    /// The plane's order from its pairs' sides, `(pair, lo on hi's front,
    /// hi's position)`: `lo` lies above `hi` iff it lies on `hi`'s front
    /// side and `hi`'s front looks up, or on its back and it looks down.
    pub(crate) fn set_order(&mut self, sides: &[(FacePair, bool, usize)]) {
        let mut order = LayerOrderBuilder::with_capacity(sides.len());
        for &(pair, lo_on_hi_front, hi) in sides {
            let Some(hi_up) = self.front_up(hi) else {
                continue;
            };
            let (upper, lower) = if lo_on_hi_front == hi_up {
                (pair.lo(), pair.hi())
            } else {
                (pair.hi(), pair.lo())
            };
            // Two distinct faces, each pair once: the builder cannot refuse.
            let _ = order.set_above(upper, lower);
        }
        self.order = order.build();
    }
}

/// Build the view of plane `plane`, whose faces are `members` (positions,
/// ascending), read in `frame`; `poses` are Edit's, anchored. `anchor` is the
/// root's position and exact isometry when the plane is the table and the
/// root lies in it.
#[allow(clippy::too_many_arguments)]
pub(crate) fn build(
    parts: &SpatialParts,
    topology: &Topology,
    poses: &[Pose],
    plane: usize,
    members: &[usize],
    frame: PlaneFrame,
    anchor: Option<(usize, Isometry)>,
) -> Result<PlaneView, SpatialRefusal> {
    let (isometries, visit) = walk(parts, topology, poses, plane, members, frame, anchor)?;

    let mut firsts: BTreeMap<VertexId, Point> = BTreeMap::new();
    let mut worst: Option<(f64, VertexId, usize)> = None;
    for &m in &visit {
        let t = isometries[m];
        let f = members[m];
        for &v in &parts.faces[f].ring {
            let p = t.apply(parts.vertices[v.index()]);
            match firsts.get(&v) {
                None => {
                    firsts.insert(v, p);
                }
                Some(q) => {
                    let d = (p[0] - q[0]).hypot(p[1] - q[1]);
                    if worst.is_none_or(|(w, _, _)| d > w) {
                        worst = Some((d, v, f));
                    }
                }
            }
        }
    }
    let residual = worst.map_or(0.0, |(w, _, _)| w);
    if let Some((w, vertex, f)) = worst
        && (w > TOL || w.is_nan())
    {
        return Err(SpatialRefusal::Plane {
            plane,
            refusal: FoldRefusal::Residual {
                vertex,
                face: parts.faces[f].id,
                residual: w,
            },
        });
    }

    let mut images: Vec<Vec<Point>> = Vec::with_capacity(members.len());
    for (m, &f) in members.iter().enumerate() {
        let t = isometries[m];
        // Checked against Edit's placement, point by point.
        for v in &parts.faces[f].ring {
            let s = parts.vertices[v.index()];
            let d = distance(frame.to_3d(t.apply(s)), poses[f].apply2(s));
            if d > TOL || d.is_nan() {
                return Err(SpatialRefusal::PlaneOffPlacement {
                    plane,
                    face: parts.faces[f].id,
                    residual: d,
                });
            }
        }
        images.push(image(parts, f, &t));
    }

    let (view, edge_creases, problem) =
        flat_problem(parts, topology, plane, members, &isometries, &images)?;
    Ok(PlaneView {
        frame,
        members: members.to_vec(),
        isometries,
        images,
        vertex_images: firsts.into_iter().collect(),
        residual,
        order: LayerOrder::new(),
        view,
        edge_creases,
        problem: Arc::new(problem),
    })
}

/// Fold's walk over plane `plane`'s `members` (see the module docs): per
/// member, its isometry, sheet to plane coordinates in `frame`, and the
/// members in the order the walk reached them. The walk starts from
/// `anchor` when there is one, and each patch it has not reached from its
/// first face, placed by `poses`.
fn walk(
    parts: &SpatialParts,
    topology: &Topology,
    poses: &[Pose],
    plane: usize,
    members: &[usize],
    frame: PlaneFrame,
    anchor: Option<(usize, Isometry)>,
) -> Result<(Vec<Isometry>, Vec<usize>), SpatialRefusal> {
    let member = |f: usize| members.binary_search(&f).ok();
    let mut isometries: Vec<Option<Isometry>> = vec![None; members.len()];
    let mut visit = Vec::with_capacity(members.len());
    let mut anchors = anchor
        .and_then(|(f, iso)| member(f).map(|m| (m, iso)))
        .into_iter();
    let mut next = 0;
    loop {
        let (start, iso) = match anchors.next() {
            Some(anchor) => anchor,
            None => {
                while next < members.len() && isometries[next].is_some() {
                    next += 1;
                }
                if next == members.len() {
                    break;
                }
                (next, frame.isometry_of(&poses[members[next]]))
            }
        };
        // `Geometry::derive`'s walk, within the plane, across the creases
        // that are not open.
        isometries[start] = Some(iso);
        let mut queue = VecDeque::from([start]);
        while let Some(m) = queue.pop_front() {
            visit.push(m);
            let Some(t) = isometries[m] else {
                continue;
            };
            let f = members[m];
            for &k in &topology.face_creases[f] {
                let Some(g) = topology.across(k, f).and_then(member) else {
                    continue;
                };
                let crease = &parts.creases[k];
                if isometries[g].is_some() || parts.open.contains_key(&crease.id) {
                    continue;
                }
                isometries[g] = Some(if crease.kind.is_folded() {
                    let [a, b] = crease.vertices.map(|v| parts.vertices[v.index()]);
                    t.after(&reflection_through(a, b))
                } else {
                    t
                });
                queue.push_back(g);
            }
        }
    }
    let isometries: Vec<Isometry> = isometries
        .into_iter()
        .enumerate()
        .map(|(m, t)| {
            t.ok_or_else(|| SpatialRefusal::Internal {
                message: format!(
                    "plane {plane}'s walk missed face {}",
                    parts.faces[members[m]].id
                ),
            })
        })
        .collect::<Result<_, _>>()?;
    Ok((isometries, visit))
}

/// Face `f`'s image through `t`, counter-clockwise: its ring, reversed
/// where `t` shows its back.
fn image(parts: &SpatialParts, f: usize, t: &Isometry) -> Vec<Point> {
    let mut image: Vec<Point> = parts.faces[f]
        .ring
        .iter()
        .map(|v| t.apply(parts.vertices[v.index()]))
        .collect();
    if !t.front_up() {
        image.reverse();
    }
    image
}

/// Plane `plane`'s `members` read before the root's anchor: the walk with no
/// anchor, from `poses` and `frame`, Edit's own placement and frame for the
/// plane (`Judgement::unanchored_poses`, `unanchored_frames`). Per member,
/// its isometry and its face as the layer order sees it.
///
/// Nothing read here depends on the root or its pose, so a state gets the
/// same numbers however it is held. Its view does not: the view reads the
/// table in the model frame, from the root, so holding the paper by a face
/// that turns it over mirrors every image there and runs every ring the
/// other way round.
pub(crate) fn unanchored(
    parts: &SpatialParts,
    topology: &Topology,
    poses: &[Pose],
    plane: usize,
    members: &[usize],
    frame: PlaneFrame,
) -> Result<(Vec<Isometry>, Vec<ViewFace>), SpatialRefusal> {
    let (isometries, _) = walk(parts, topology, poses, plane, members, frame, None)?;
    let faces = members
        .iter()
        .zip(&isometries)
        .map(|(&f, t)| ViewFace {
            id: parts.faces[f].id,
            polygon: image(parts, f, t),
            front_up: t.front_up(),
        })
        .collect();
    Ok((isometries, faces))
}

/// The members' folded view, as the flat gate builds a state's
/// (`state/gate.rs`, step 5), its edges' crease positions, and its
/// constraint problem within the stacking cap (step 6). Every crease between
/// two members is at 0° or 180°: an open one was refused with
/// [`SpatialRefusal::OpenInOnePlane`].
fn flat_problem(
    parts: &SpatialParts,
    topology: &Topology,
    plane: usize,
    members: &[usize],
    isometries: &[Isometry],
    images: &[Vec<Point>],
) -> Result<(FoldedView, Vec<usize>, ConstraintProblem), SpatialRefusal> {
    let member = |f: usize| members.binary_search(&f).ok();
    let mut edges = Vec::new();
    let mut edge_creases = Vec::new();
    for &f in members {
        for &k in &topology.face_creases[f] {
            let crease = &parts.creases[k];
            if crease.kind == CreaseKind::Border {
                continue;
            }
            // Each crease once: from the first of its two faces.
            let [first, second] = match topology.crease_faces[k][..] {
                [first, second] => [first, second],
                _ => continue,
            };
            if first != f {
                continue;
            }
            let (Some(m), Some(_)) = (member(first), member(second)) else {
                continue;
            };
            let t = isometries[m];
            edges.push((
                k,
                Edge {
                    faces: [parts.faces[first].id, parts.faces[second].id],
                    segment: crease.vertices.map(|v| t.apply(parts.vertices[v.index()])),
                    kind: match crease.kind {
                        CreaseKind::Folded(letter) => EdgeKind::Folded(Some(letter)),
                        _ => EdgeKind::Flat,
                    },
                },
            ));
        }
    }
    // In crease order, as the flat gate lists them.
    edges.sort_by_key(|&(k, _)| k);
    let edges: Vec<Edge> = edges
        .into_iter()
        .map(|(k, edge)| {
            edge_creases.push(k);
            edge
        })
        .collect();
    let faces: Vec<ViewFace> = members
        .iter()
        .enumerate()
        .map(|(m, &f)| ViewFace {
            id: parts.faces[f].id,
            polygon: images[m].clone(),
            front_up: isometries[m].front_up(),
        })
        .collect();
    let refused = |e: &LayerOrderError| image_refused(e, plane, parts, topology, &edge_creases);
    let view = FoldedView::new(faces, edges).map_err(|e| refused(&e))?;
    let problem =
        ConstraintProblem::build_within(&view, MAX_STACKED_TRIPLES).map_err(|e| refused(&e))?;
    Ok((view, edge_creases, problem))
}

/// A layer-order error on one plane, its faces named as the flat gate names
/// them (`state::folded_image`).
fn image_refused(
    error: &LayerOrderError,
    plane: usize,
    parts: &SpatialParts,
    topology: &Topology,
    edge_creases: &[usize],
) -> SpatialRefusal {
    SpatialRefusal::Plane {
        plane,
        refusal: folded_image(
            error,
            &parts.as_flat(Isometry::IDENTITY),
            topology,
            edge_creases,
        ),
    }
}

/// What lies on the table, by Edit's bars (D12). Edit's figure has no table,
/// so the question is Fold's, but its bars are Edit's: paper lies on the
/// table when it is level (its up within Edit's angle bar of ±z) and every
/// vertex of it lies within Edit's distance bar of z = 0.
///
/// This is the one answer to the question. The 3D state finds its table
/// plane with it ([`super::Admitted::new`]), and the return to flat asks it of
/// the root (`flat.rs`), so a root on the table is laid on it, not re-based,
/// and `up` is not read for it. The two ask it of the same paper placed two
/// ways (Edit's placement; the flat geometry from the root's pose), which
/// agree to rounding, so they can differ only for paper within rounding of a
/// bar. The table is read in the model frame itself, its up +z (plan, "The
/// table's up is +z of the model frame").
#[derive(Debug, Clone, Copy)]
pub(crate) struct Table {
    /// The sine of Edit's angle bar.
    sin_angle: f64,
    /// Edit's distance bar, in sheet units.
    distance: f64,
}

impl Table {
    /// The bars for paper whose crease pattern has these vertices: Edit's
    /// distance bar is relative to their span, the longer side of their
    /// bounding box, which is how Edit's `paper_span` measures its own
    /// points.
    pub(crate) fn of(vertices: &[Point]) -> Table {
        let [x0, y0, x1, y1] = convex::bounding_box(vertices);
        let span = (x1 - x0).max(y1 - y0).max(f64::MIN_POSITIVE);
        let tolerances = Fold3dTolerances::DEFAULT;
        Table {
            sin_angle: tolerances.angle_radians.sin(),
            distance: tolerances.distance_relative * span,
        }
    }

    /// Whether paper whose faces look along `up` (either way) lies level.
    pub(crate) fn level(&self, up: Vec3) -> bool {
        up[0].hypot(up[1]) <= self.sin_angle
    }

    /// Whether paper whose faces look along `up` (either way), with these
    /// vertices placed in the model frame, lies on the table.
    pub(crate) fn holds(&self, up: Vec3, mut vertices: impl Iterator<Item = Vec3>) -> bool {
        self.level(up) && vertices.all(|x| x[2].abs() <= self.distance)
    }

    /// Whether the plane whose faces are `members` (positions), looking
    /// along `up`, is the table.
    pub(crate) fn holds_plane(
        &self,
        parts: &SpatialParts,
        poses: &[Pose],
        members: &[usize],
        up: Vec3,
    ) -> bool {
        self.holds(
            up,
            members.iter().flat_map(|&f| {
                parts.faces[f]
                    .ring
                    .iter()
                    .map(move |v| poses[f].apply2(parts.vertices[v.index()]))
            }),
        )
    }
}

/// Validity 6 on one plane (`plane`, of `parts` with `topology`): the flat
/// checker on its members and its order, with the problem built once.
pub(crate) fn check(
    view: &PlaneView,
    plane: usize,
    parts: &SpatialParts,
    topology: &Topology,
) -> Result<(), SpatialRefusal> {
    let report = check_problem(&view.problem, &view.view, &view.order, Scope::All)
        .map_err(|e| image_refused(&e, plane, parts, topology, &view.edge_creases))?;
    if report.violations.is_empty() {
        Ok(())
    } else {
        Err(SpatialRefusal::Plane {
            plane,
            refusal: FoldRefusal::LayerOrder {
                violations: report.violations,
            },
        })
    }
}
