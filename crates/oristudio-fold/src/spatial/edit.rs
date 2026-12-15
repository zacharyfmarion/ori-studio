//! Edit's 3D fold as the judge of every 3D state (plan D0, "The idea"): the
//! state's crease pattern with its fold angles goes through
//! `oristudio_cp::folding3d::admit_with` with `Fold3dTolerances::DEFAULT`,
//! and what Edit placed, partitioned and counted is read back onto Fold's
//! faces. Nothing here re-derives what Edit derives.
//!
//! - **The crease pattern** is `kernel::gate_segments`: one segment per
//!   crease, in id order, so Edit's segment `k` is Fold's crease `k`.
//! - **The face map.** Edit re-traces the arrangement from the segments, so
//!   each Fold face is matched to Edit's by its sheet centroid, which must lie
//!   inside exactly one of Edit's faces, one to one, or the state is refused.
//! - **Edit's frame.** [`KernelFrame`] puts the sheet into Edit's model space
//!   scaled and with y down, a reflection. Edit's placement starts from its
//!   first face at the identity. So a face's pose here is `S R S` for Edit's
//!   rotation `R` and `S = diag(1, −1, 1)` (the scale cancels), its
//!   translation read through the frame, and every pose is then anchored so
//!   the root has exactly its stored pose. Conjugating by a reflection
//!   reverses both the axis Edit directs along the child's ring and the
//!   turn, so in Fold's frame Edit's rule reads the same: the child turns by
//!   the signed angle about the shared edge directed along its own
//!   counter-clockwise ring, a valley toward the parent's front.
//! - **Planes.** Edit's ups and frames are read the same way: through `S`
//!   and the anchor. `S` reverses handedness, so Edit's `(u, v)` becomes
//!   `(S u, −S v)` to keep `u × v = up`.

use std::collections::BTreeSet;

use oristudio_cp::folding3d::{
    Admission, Fold3dOutcome, Fold3dPlacementError, Fold3dRefusal, Fold3dTolerances,
    FoldedLineIndex, Interleaving, PlaneIndex, Rigid, admit_trusting, build_constraints,
    census_placement, folded_line_index, interleavings, tolerance_refusal,
};
use oristudio_cp::geometry::Point as KernelPoint;
use oristudio_geometry::convex;
use oristudio_layer_order::FacePair;

use crate::index::BoxIndex;
use crate::kernel::{KernelFrame, gate_segments};
use crate::pattern::{Crease, EdgeId, Face, FaceId};
use crate::state::Topology;

use super::SpatialParts;
use super::angle::{degrees_of, signed_units};
use super::pose::{PlaneFrame, Pose, Vec3, cross, dot, lift, scale, sub, unit};
use super::refusal::SpatialRefusal;
use super::sides::SideOrder;

type Point = [f64; 2];

/// What Edit's gate made of a state, on Fold's faces.
#[derive(Debug, Clone)]
pub(crate) struct Judgement {
    pub(crate) admission: Admission,
    pub(crate) index: PlaneIndex,
    /// Edit face → Fold face position.
    pub(crate) face_of_edit: Vec<usize>,
    /// Per Fold face position: its rigid motion from Edit's placement, read
    /// in Fold's frame and anchored at the root's stored pose.
    pub(crate) poses: Vec<Pose>,
    /// `poses` before the anchor: Edit's placement read in Fold's frame,
    /// from Edit's first face. Nothing in it depends on the root or its
    /// pose, so it is the same however the state is held.
    pub(crate) unanchored_poses: Vec<Pose>,
    /// Per Fold face position: its plane in Edit's partition.
    pub(crate) plane_of: Vec<usize>,
    /// Per plane: its faces' positions, ascending.
    pub(crate) planes: Vec<Vec<usize>>,
    /// Per plane: Edit's frame (its up, origin and axes), read in Fold's
    /// frame and anchored as `poses` are.
    pub(crate) frames: Vec<PlaneFrame>,
    /// `frames` before the anchor, the frames `unanchored_poses` are read
    /// in: the same however the state is held.
    pub(crate) unanchored_frames: Vec<PlaneFrame>,
    /// Edit's coplanar overlapping pairs, as Fold faces.
    pub(crate) census_pairs: BTreeSet<FacePair>,
}

/// Run Edit's gate on a state's crease pattern with angles (validity 2 and
/// 3) and read its answer onto Fold's faces; `root` is the root's position.
/// The gate trusts the vertices at the sheet points `trusted`
/// (`oristudio_cp::folding3d::admit_trusting`): none, but for a Collapse's
/// landing, which trusts the vertices it leaves as its parent had them
/// (`implementation-plans/fold-collapse-fold-angles.md`, D15).
pub(crate) fn judge(
    parts: &SpatialParts,
    root: usize,
    trusted: &[Point],
) -> Result<Judgement, SpatialRefusal> {
    let tolerances = Fold3dTolerances::DEFAULT;
    let frame = KernelFrame::of(&parts.sheet);
    let segments = gate_segments(&parts.sheet, &parts.vertices, &parts.creases, &parts.open)
        .ok_or_else(|| SpatialRefusal::Internal {
            message: "a crease names a vertex the sheet checks did not see".to_string(),
        })?;
    let trusted: Vec<KernelPoint> = trusted
        .iter()
        .map(|&p| {
            let [x, y] = frame.to_model(p);
            KernelPoint::new(x, y)
        })
        .collect();
    let admission = admit_trusting(&segments, 1, tolerances, &trusted).map_err(|e| match e {
        Fold3dPlacementError::Refused(refusal) => SpatialRefusal::Edit {
            refusal,
            at: refusal_point(&refusal).map(|p| frame.to_sheet([p.x, p.y])),
            edge: refusal_line(&refusal)
                .and_then(|k| parts.creases.get(k))
                .map(|crease| crease.id),
        },
        Fold3dPlacementError::Cancelled => SpatialRefusal::Internal {
            message: "Edit's 3D fold was cancelled with no cancel requested".to_string(),
        },
    })?;
    if admission.outcome() == Fold3dOutcome::LocalCrossing {
        return Err(SpatialRefusal::LocalCrossing {
            points: admission
                .diagnostics
                .local_crossings
                .iter()
                .map(|p| frame.to_sheet([p.x, p.y]))
                .collect(),
        });
    }
    let (face_of_edit, edit_of_face) = face_map(parts, &admission, &frame)?;
    let fold_face = |e: usize| {
        face_of_edit
            .get(e)
            .and_then(|&f| parts.faces.get(f))
            .map(|face| face.id)
    };

    let placement = &admission.placement;
    let (index, census) = census_placement(placement, tolerances);
    if let Some(refusal) = tolerance_refusal(&index, placement.span) {
        let faces = match refusal {
            Fold3dRefusal::ToleranceWindowClosed { faces: (a, b), .. } => {
                [a, b].into_iter().filter_map(fold_face).collect()
            }
            _ => Vec::new(),
        };
        return Err(SpatialRefusal::Tolerance { refusal, faces });
    }

    // Edit's model space to the sheet's, before the anchor: x and y through
    // the frame, z scaled as they are (the sheet's height to the paper's).
    let [_, y0, _, y1] = convex::bounding_box(parts.sheet.outline());
    let scale_down = (y1 - y0) / KernelFrame::PAPER.height;
    let to_sheet = |x: Vec3| -> Vec3 {
        let [sx, sy] = frame.to_sheet([x[0], x[1]]);
        [sx, sy, x[2] * scale_down]
    };
    let raw: Vec<Pose> = (0..parts.faces.len())
        .map(|f| {
            let rigid = &placement.face_transforms[edit_of_face[f]];
            let r = conjugated(rotation_of(rigid));
            let p0 = parts.vertices[parts.faces[f].ring[0].index()];
            let k = frame.to_model(p0);
            let placed = to_sheet(rigid.apply([k[0], k[1], 0.0]));
            let linear = Pose { r, t: [0.0; 3] };
            Pose {
                r,
                t: sub(placed, linear.apply2(p0)),
            }
        })
        .collect();
    let anchor = parts.root_pose.compose(&raw[root].inverse());
    let mut poses: Vec<Pose> = raw.iter().map(|q| anchor.compose(q)).collect();
    poses[root] = parts.root_pose;

    let plane_of: Vec<usize> = edit_of_face.iter().map(|&e| index.plane_of[e]).collect();
    let mut planes: Vec<Vec<usize>> = vec![Vec::new(); index.planes.len()];
    for (f, &p) in plane_of.iter().enumerate() {
        planes[p].push(f);
    }
    let unanchored_frames: Vec<PlaneFrame> = index
        .planes
        .iter()
        .map(|plane| PlaneFrame {
            origin: to_sheet(plane.origin),
            u: reflected(plane.u),
            v: scale(reflected(plane.v), -1.0),
            up: reflected(plane.up),
        })
        .collect();
    // Each anchored frame is its unanchored one moved by the anchor.
    let frames: Vec<PlaneFrame> = unanchored_frames
        .iter()
        .map(|frame| PlaneFrame {
            origin: anchor.apply(frame.origin),
            u: anchor.rotate(frame.u),
            v: anchor.rotate(frame.v),
            up: anchor.rotate(frame.up),
        })
        .collect();
    let census_pairs: BTreeSet<FacePair> = census
        .pairs
        .iter()
        .filter_map(|pair| FacePair::new(fold_face(pair.faces.0)?, fold_face(pair.faces.1)?))
        .collect();
    Ok(Judgement {
        admission,
        index,
        face_of_edit,
        poses,
        unanchored_poses: raw,
        plane_of,
        planes,
        frames,
        unanchored_frames,
        census_pairs,
    })
}

/// The sheet point an Edit refusal names, in Edit's model space.
fn refusal_point(refusal: &Fold3dRefusal) -> Option<KernelPoint> {
    match refusal {
        Fold3dRefusal::InteriorCut { point, .. }
        | Fold3dRefusal::FlatFoldability { point, .. }
        | Fold3dRefusal::VertexIndeterminate { point, .. }
        | Fold3dRefusal::VertexClosure { point, .. } => Some(*point),
        Fold3dRefusal::NoFaces
        | Fold3dRefusal::FacesUnresolved
        | Fold3dRefusal::Disconnected { .. }
        | Fold3dRefusal::NonCreaseJoin { .. }
        | Fold3dRefusal::LoopNotClosed { .. }
        | Fold3dRefusal::ToleranceWindowClosed { .. } => None,
    }
}

/// The segment an Edit refusal names, if it names one: a crease position,
/// since `gate_segments` writes one segment per crease, in order.
fn refusal_line(refusal: &Fold3dRefusal) -> Option<usize> {
    match *refusal {
        Fold3dRefusal::NonCreaseJoin { line } | Fold3dRefusal::InteriorCut { line, .. } => {
            Some(line)
        }
        Fold3dRefusal::LoopNotClosed { worst_edge, .. } => worst_edge,
        Fold3dRefusal::NoFaces
        | Fold3dRefusal::FacesUnresolved
        | Fold3dRefusal::Disconnected { .. }
        | Fold3dRefusal::FlatFoldability { .. }
        | Fold3dRefusal::VertexIndeterminate { .. }
        | Fold3dRefusal::VertexClosure { .. }
        | Fold3dRefusal::ToleranceWindowClosed { .. } => None,
    }
}

/// Each Fold face's Edit face, by the one Edit face its sheet centroid lies
/// strictly inside, and back; refused unless the match is one to one.
fn face_map(
    parts: &SpatialParts,
    admission: &Admission,
    frame: &KernelFrame,
) -> Result<(Vec<usize>, Vec<usize>), SpatialRefusal> {
    let placement = &admission.placement;
    let nf = parts.faces.len();
    if placement.rings.len() != nf {
        return Err(SpatialRefusal::FaceMap {
            face: None,
            detail: "Edit traced another number of faces",
        });
    }
    let polygons: Vec<Vec<Point>> = placement
        .rings
        .iter()
        .map(|ring| {
            ring.iter()
                .map(|&i| [placement.points[i].x, placement.points[i].y])
                .collect()
        })
        .collect();
    // Unfolded, Edit's faces tile the sheet, so a point's query meets few.
    let index = BoxIndex::new(polygons.iter().map(|p| convex::bounding_box(p)).collect());
    let mut edit_of_face = vec![usize::MAX; nf];
    let mut face_of_edit = vec![usize::MAX; nf];
    for (f, face) in parts.faces.iter().enumerate() {
        let Some(centroid) = parts
            .sheet_polygon(f)
            .and_then(|polygon| convex::centroid(&polygon))
        else {
            return Err(SpatialRefusal::FaceMap {
                face: Some(face.id),
                detail: "the face has no centroid",
            });
        };
        let at = frame.to_model(centroid);
        let candidates = index.query(&[at[0], at[1], at[0], at[1]], 0.0);
        let mut hits = candidates
            .into_iter()
            .filter(|&e| strictly_inside(&polygons[e], at, 1e-9));
        let (Some(e), None) = (hits.next(), hits.next()) else {
            return Err(SpatialRefusal::FaceMap {
                face: Some(face.id),
                detail: "its centroid is in no one of Edit's faces",
            });
        };
        if face_of_edit[e] != usize::MAX {
            return Err(SpatialRefusal::FaceMap {
                face: Some(face.id),
                detail: "two faces match one of Edit's",
            });
        }
        edit_of_face[f] = e;
        face_of_edit[e] = f;
    }
    Ok((face_of_edit, edit_of_face))
}

/// Strictly inside a convex polygon of either orientation, by `margin`.
fn strictly_inside(polygon: &[Point], p: Point, margin: f64) -> bool {
    let n = polygon.len();
    if n < 3 {
        return false;
    }
    let sign = if convex::signed_area(polygon) >= 0.0 {
        1.0
    } else {
        -1.0
    };
    (0..n).all(|i| {
        let (a, b) = (polygon[i], polygon[(i + 1) % n]);
        let (dx, dy) = (b[0] - a[0], b[1] - a[1]);
        let len = dx.hypot(dy);
        len > 0.0 && sign * (dx * (p[1] - a[1]) - dy * (p[0] - a[0])) / len > margin
    })
}

/// Edit's rotation as a matrix.
fn rotation_of(rigid: &Rigid) -> [[f64; 3]; 3] {
    let columns = [
        rigid.apply_direction([1.0, 0.0, 0.0]),
        rigid.apply_direction([0.0, 1.0, 0.0]),
        rigid.apply_direction([0.0, 0.0, 1.0]),
    ];
    let mut r = [[0.0; 3]; 3];
    for (j, column) in columns.iter().enumerate() {
        for (i, row) in r.iter_mut().enumerate() {
            row[j] = column[i];
        }
    }
    r
}

/// `S R S` for `S = diag(1, −1, 1)`.
fn conjugated(r: [[f64; 3]; 3]) -> [[f64; 3]; 3] {
    let s = [1.0, -1.0, 1.0];
    let mut out = [[0.0; 3]; 3];
    for (i, row) in out.iter_mut().enumerate() {
        for (j, cell) in row.iter_mut().enumerate() {
            *cell = s[i] * r[i][j] * s[j];
        }
    }
    out
}

/// An Edit-frame direction in Fold's frame, before the anchor: `S v`.
fn reflected(v: Vec3) -> Vec3 {
    [v[0], -v[1], v[2]]
}

/// The direction of `crease` as face `f`'s counter-clockwise ring runs
/// along it, in sheet coordinates.
pub(super) fn ring_direction(
    faces: &[Face],
    vertices: &[Point],
    crease: &Crease,
    f: usize,
) -> Option<Point> {
    let ring = &faces[f].ring;
    let n = ring.len();
    let [a, b] = crease.vertices;
    (0..n).find_map(|i| {
        let (x, y) = (ring[i], ring[(i + 1) % n]);
        ((x == a && y == b) || (x == b && y == a)).then(|| {
            let (p, q) = (vertices[x.index()], vertices[y.index()]);
            [q[0] - p[0], q[1] - p[1]]
        })
    })
}

/// The signed dihedral across `crease` between faces `f` and `g`, in
/// degrees, measured from their poses: the turn of `g` about the crease
/// directed along `g`'s own ring, positive toward `f`'s front (Edit's
/// `measured_dihedral`, read in Fold's frame). The same from either face.
fn measured_dihedral(
    parts: &SpatialParts,
    crease: &Crease,
    poses: &[Pose],
    f: usize,
    g: usize,
) -> Option<f64> {
    let d = ring_direction(&parts.faces, &parts.vertices, crease, g)?;
    let axis = unit(poses[g].rotate(lift([d[0], d[1]])))?;
    let (nf, ng) = (poses[f].normal(), poses[g].normal());
    Some(dot(cross(nf, ng), axis).atan2(dot(nf, ng)).to_degrees())
}

/// An angle in degrees, wrapped to `(−180, 180]`.
fn wrapped(degrees: f64) -> f64 {
    let w = degrees.rem_euclid(360.0);
    if w > 180.0 { w - 360.0 } else { w }
}

/// Validity 4: the crease whose stored angle is furthest from the one the
/// poses measure between its faces, if any is further than Edit's angle bar
/// (`Fold3dTolerances::angle_radians`). ±180° are one angle here: `atan2`
/// cannot tell them apart, and the letter of a full fold is the order's to
/// check (validity 6 and 8b).
pub(crate) fn hinge_mismatch(
    parts: &SpatialParts,
    topology: &Topology,
    poses: &[Pose],
) -> Option<SpatialRefusal> {
    let bar = Fold3dTolerances::DEFAULT.angle_radians.to_degrees();
    let mut worst: Option<(f64, EdgeId, f64, f64)> = None;
    for (k, crease) in parts.creases.iter().enumerate() {
        let Some(stored) = signed_units(crease, &parts.open) else {
            continue;
        };
        let [f, g] = match topology.crease_faces[k][..] {
            [f, g] => [f, g],
            _ => continue,
        };
        let stored = degrees_of(stored);
        let measured = measured_dihedral(parts, crease, poses, f, g).unwrap_or(f64::NAN);
        let error = wrapped(measured - stored).abs();
        let error = if error.is_nan() { f64::INFINITY } else { error };
        if error > bar && worst.is_none_or(|(w, ..)| error > w) {
            worst = Some((error, crease.id, stored, measured));
        }
    }
    worst.map(
        |(_, edge, stored, measured)| SpatialRefusal::HingeMismatch {
            edge,
            stored_degrees: stored,
            measured_degrees: measured,
        },
    )
}

impl Judgement {
    /// Fold's order as Edit's `above`: whether Edit face `e1` lies above Edit
    /// face `e2` relative to Edit's up for their plane; none for faces in two
    /// planes or a pair the order does not hold. Read wholly in Edit's frame
    /// (its normals and its up), where a side means what it means in Fold's.
    pub(crate) fn above_edit(
        &self,
        order: &SideOrder,
        faces: &[Face],
        e1: usize,
        e2: usize,
    ) -> Option<bool> {
        let plane = self.index.plane_of[e1];
        if self.index.plane_of[e2] != plane {
            return None;
        }
        let pair = FacePair::new(
            faces[self.face_of_edit[e1]].id,
            faces[self.face_of_edit[e2]].id,
        )?;
        let lo_on_hi_front = order.pair(pair)?;
        let e_hi = if faces[self.face_of_edit[e1]].id == pair.hi() {
            e1
        } else {
            e2
        };
        let normals = &self.admission.placement.face_normals;
        let hi_looks_up = dot(normals[e_hi], self.index.planes[plane].up) > 0.0;
        let lo_above = lo_on_hi_front == hi_looks_up;
        Some(if e_hi == e2 { lo_above } else { !lo_above })
    }

    /// Edit's folded-line index on its placement (`folded_line_index`): which
    /// creases land on one folded line. Validity 7 and 8b both read it, so
    /// the gate builds it once per state and hands it to each.
    pub(crate) fn folded_lines(&self) -> FoldedLineIndex {
        folded_line_index(
            &self.admission.placement,
            &self.index,
            Fold3dTolerances::DEFAULT,
        )
    }

    /// Validity 7: Edit's chord check (`interleavings`) on the folded lines
    /// `lines` ([`Judgement::folded_lines`]), with Fold's order as its
    /// `above`. The first interleaving found, with the counts.
    pub(crate) fn chord_check(
        &self,
        parts: &SpatialParts,
        order: &SideOrder,
        lines: &FoldedLineIndex,
    ) -> Option<SpatialRefusal> {
        let tolerances = Fold3dTolerances::DEFAULT;
        let placement = &self.admission.placement;
        let above = |e1: usize, e2: usize| self.above_edit(order, &parts.faces, e1, e2);
        let found = interleavings(placement, &self.index, lines, &above, tolerances);
        let first = found.first()?;
        let crossings = found.iter().filter(|i| i.is_crossing()).count();
        let (segments, faces) = match *first {
            Interleaving::Crossing { lines, faces } | Interleaving::Unordered { lines, faces } => {
                (lines, faces)
            }
        };
        Some(SpatialRefusal::Interleaving {
            crossings,
            unordered: found.len() - crossings,
            edges: [segments.0, segments.1].map(|line| self.edge(parts, line)),
            faces: faces.map(|e| self.face(parts, e)),
        })
    }

    /// Validity 8b: Edit's forward constraints (`build_constraints`) on the
    /// folded lines `lines` ([`Judgement::folded_lines`]), held against
    /// Fold's order: every crossing they say no order repairs, then every
    /// seed (the full folds, the wall rule, shared slots).
    pub(crate) fn forward_check(
        &self,
        parts: &SpatialParts,
        order: &SideOrder,
        lines: &FoldedLineIndex,
    ) -> Option<SpatialRefusal> {
        let tolerances = Fold3dTolerances::DEFAULT;
        let placement = &self.admission.placement;
        let constraints = build_constraints(placement, &self.index, lines, tolerances);
        if let Some(crossing) = constraints.crossings.first() {
            use oristudio_cp::folding3d::Fold3dCrossing;
            let (edges, faces): (Vec<usize>, Vec<usize>) = match *crossing {
                Fold3dCrossing::Chords { lines, faces } => (vec![lines.0, lines.1], faces.to_vec()),
                Fold3dCrossing::Transversal { line, face } => (vec![line], vec![face]),
                Fold3dCrossing::Sheets { line, faces } => (vec![line], vec![faces.0, faces.1]),
            };
            return Some(SpatialRefusal::Crossing {
                count: constraints.crossing_count,
                edges: edges.into_iter().map(|l| self.edge(parts, l)).collect(),
                faces: faces.into_iter().map(|e| self.face(parts, e)).collect(),
            });
        }
        let mut unordered = None;
        for seed in &constraints.seeds {
            let (upper, lower) = (seed.relation.upper_face, seed.relation.lower_face);
            let named = |held| SpatialRefusal::Seed {
                kind: seed.kind,
                edge: self.edge(parts, seed.line),
                upper: self.face(parts, upper),
                lower: self.face(parts, lower),
                held,
            };
            match self.above_edit(order, &parts.faces, upper, lower) {
                Some(true) => {}
                Some(false) => return Some(named(true)),
                None => {
                    unordered.get_or_insert_with(|| named(false));
                }
            }
        }
        unordered
    }

    /// Fold's crease for an Edit segment: the same index (`gate_segments`).
    fn edge(&self, parts: &SpatialParts, line: usize) -> EdgeId {
        parts
            .creases
            .get(line)
            .map_or(EdgeId(u32::MAX), |crease| crease.id)
    }

    /// Fold's face for an Edit face.
    fn face(&self, parts: &SpatialParts, e: usize) -> FaceId {
        self.face_of_edit
            .get(e)
            .and_then(|&f| parts.faces.get(f))
            .map_or(FaceId(u32::MAX), |face| face.id)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use oristudio_cp::folding3d::admit_with;

    /// `S R(a, θ) S = R(−S a, θ)`: a rotation read through the mirror is
    /// still a rotation, about the mirrored axis reversed. About x (which
    /// the mirror keeps) the turn reverses; about y (which it flips) it is
    /// unchanged.
    #[test]
    fn conjugating_by_the_mirror_keeps_a_rotation_proper() {
        let turn = |axis: Vec3| Pose::about_line([0.0; 3], axis, 0.0, 1.0);
        let read = |pose: Pose| Pose {
            r: conjugated(pose.r),
            t: [0.0; 3],
        };
        let points = [[1.0, 0.0], [0.0, 1.0], [0.3, -0.7]];
        let about_x = read(turn([1.0, 0.0, 0.0]));
        assert!(about_x.rigidity_error() < 1e-15 && about_x.is_proper());
        assert!(about_x.distance_on(&turn([-1.0, 0.0, 0.0]), points) < 1e-15);
        let about_y = read(turn([0.0, 1.0, 0.0]));
        assert!(about_y.distance_on(&turn([0.0, 1.0, 0.0]), points) < 1e-15);
        assert_eq!(reflected([0.25, 0.5, -1.0]), [0.25, -0.5, -1.0]);
    }

    #[test]
    fn angles_wrap_to_a_half_turn_each_way() {
        assert_eq!(wrapped(-180.0), 180.0);
        assert_eq!(wrapped(180.0), 180.0);
        assert_eq!(wrapped(270.0), -90.0);
        assert_eq!(wrapped(-10.0), -10.0);
    }

    /// The face map is one to one or refused: each Fold face is matched to
    /// the one face of Edit's its centroid lies inside. Asked to match Fold's
    /// faces with Edit's tracing of another crease pattern, it refuses one of
    /// another face count, one whose creases run through Fold's centroids,
    /// and one with a face that holds two of them.
    #[test]
    fn a_face_map_that_is_not_one_to_one_is_refused() {
        use crate::fold::PlainFold;
        use crate::refusal::Side;
        use crate::sheet::Sheet;
        use crate::state::State;
        use crate::view::{Direction, StartSide};
        use oristudio_geometry::Line;

        let square =
            State::flat(Sheet::square(), StartSide::Front).unwrap_or_else(|e| panic!("{e}"));
        let creased = |normal: Point, offset: f64| {
            let line = Line::new(normal, offset).unwrap_or_else(|| unreachable!());
            let op = PlainFold::new(line, Side::Positive, Direction::Valley);
            let state = square
                .precrease(&op)
                .unwrap_or_else(|e| panic!("{e}"))
                .state;
            SpatialParts::from_state(&state)
        };
        let traced = |parts: &SpatialParts| {
            let segments =
                gate_segments(&parts.sheet, &parts.vertices, &parts.creases, &parts.open)
                    .unwrap_or_else(|| unreachable!());
            admit_with(&segments, 1, Fold3dTolerances::DEFAULT).unwrap_or_else(|e| panic!("{e}"))
        };
        let frame = KernelFrame::of(&Sheet::square());
        let refused = |parts: &SpatialParts, traced_from: &SpatialParts| match face_map(
            parts,
            &traced(traced_from),
            &frame,
        ) {
            Err(SpatialRefusal::FaceMap { detail, .. }) => detail,
            other => panic!("{other:?}"),
        };

        let halves = creased([1.0, 0.0], 0.5);
        assert!(face_map(&halves, &traced(&halves), &frame).is_ok());
        assert_eq!(
            refused(&halves, &SpatialParts::from_state(&square)),
            "Edit traced another number of faces"
        );
        assert_eq!(
            refused(&creased([0.0, 1.0], 0.5), &halves),
            "its centroid is in no one of Edit's faces"
        );
        assert_eq!(
            refused(&creased([1.0, 0.0], 0.25), &creased([1.0, 0.0], 0.75)),
            "two faces match one of Edit's"
        );
    }

    #[test]
    fn a_point_on_an_edge_is_not_strictly_inside() {
        let square = [[0.0, 0.0], [1.0, 0.0], [1.0, 1.0], [0.0, 1.0]];
        assert!(strictly_inside(&square, [0.5, 0.5], 1e-9));
        assert!(!strictly_inside(&square, [0.5, 0.0], 1e-9));
        let clockwise: Vec<Point> = square.iter().rev().copied().collect();
        assert!(strictly_inside(&clockwise, [0.5, 0.5], 1e-9));
    }
}
