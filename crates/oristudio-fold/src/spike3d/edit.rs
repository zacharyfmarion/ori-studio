//! Edit's 3D fold as the judge of every state (plan D0, "The idea"): the
//! state's crease pattern with a fold angle on each crease goes through
//! `oristudio_cp::folding3d::admit_with` with Edit's tolerances, and what
//! Edit placed, partitioned and counted is read back onto Fold's faces.
//!
//! - **The crease pattern** is `kernel::fold_cp_to_model`'s, crease for
//!   crease in id order, in [`KernelFrame`] placement, with two changes for
//!   the gate's copy: an open crease carries its magnitude
//!   (`LineSegment::with_fold_magnitude`), and a flat crease is a coloured
//!   crease at 0° (`FoldMagnitude::FLAT`), Edit's own spelling of a crease
//!   that does not fold, rather than `fold_cp_to_model`'s unassigned line.
//!   Edit's 3D fold folds folding colours only, so an unassigned line would
//!   merge the two faces beside it and the face map could not be one to one.
//!   Crease marks are auxiliary lines, which Edit's fold ignores, so they are
//!   left out.
//! - **The face map**: each Fold face's sheet centroid lies in exactly one of
//!   the faces Edit traced, or the state is refused.
//! - **Poses**: Edit's `M_child = M_parent ∘ Rot(line, rho)` read in Fold's
//!   frame. [`KernelFrame`] puts the sheet in Edit's model space with y down,
//!   a reflection, so a face's pose here is `S R S` for Edit's rotation `R`
//!   and `S = diag(1, −1, 1)`. Conjugating by a reflection reverses both the
//!   axis Edit directs along the child's ring (Edit's rings are reversed
//!   too) and the turn, so in Fold's frame the rule reads the same: the child
//!   turns by the signed angle about the shared edge directed along the
//!   child's own counter-clockwise ring, valley toward the parent's front.
//!   Edit places from its first face; the poses are re-anchored so the root
//!   has its stored pose.

use std::collections::{BTreeMap, BTreeSet};

use oristudio_cp::folding3d::{
    Admission, Fold3dCensus, Fold3dOutcome, Fold3dPlacementError, Fold3dTolerances, Interleaving,
    PlaneIndex, admit_with, build_constraints, cell_index, census_placement, folded_line_index,
    interleavings, tolerance_refusal,
};
use oristudio_cp::geometry::{FoldMagnitude, LineColor, LineSegment, Point as KernelPoint};
use oristudio_geometry::convex;

use crate::kernel::KernelFrame;
use crate::pattern::{Crease, CreaseKind, EdgeId, Face, FaceId, Letter};
use crate::sheet::Sheet;
use crate::state::Topology;

use super::angle;
use super::geom::{Pose, Vec3, cross, dot, lift, sub, unit};
use super::parts::SideOrder;
use super::refusal::Refusal3d;

type Point = [f64; 2];

/// What the judge reads: a state's crease pattern, faces and root, flat or
/// not.
pub(crate) struct Judged<'a> {
    pub(crate) sheet: &'a Sheet,
    pub(crate) vertices: &'a [Point],
    pub(crate) creases: &'a [Crease],
    pub(crate) faces: &'a [Face],
    pub(crate) open: &'a BTreeMap<EdgeId, u32>,
    pub(crate) topology: &'a Topology,
    /// The root's position and pose.
    pub(crate) root: usize,
    pub(crate) root_pose: Pose,
}

/// [`Judgement::edit_rules`]: Fold's order against the constraints Edit's
/// own layer-order search holds a solution to.
#[derive(Debug, Clone, Default)]
pub struct EditRules {
    pub seeds: usize,
    pub seeds_broken: usize,
    pub seeds_unordered: usize,
    /// Triple and quadruple conditions.
    pub conditions: usize,
    pub conditions_broken: usize,
    pub conditions_unordered: usize,
    pub couplings: usize,
    pub couplings_broken: usize,
    pub couplings_unordered: usize,
    /// Edit's subfaces, when its arrangement traced.
    pub subfaces: Option<usize>,
    pub subfaces_cyclic: usize,
    pub subfaces_unordered: usize,
    /// Why Edit's arrangement did not trace.
    pub cells_refused: Option<String>,
    /// Crossings Edit says no order repairs.
    pub crossings: usize,
}

impl EditRules {
    /// Whether Fold's order is a solution by every rule that could be read.
    pub fn holds(&self) -> bool {
        self.seeds_broken
            + self.seeds_unordered
            + self.conditions_broken
            + self.conditions_unordered
            + self.couplings_broken
            + self.couplings_unordered
            + self.subfaces_cyclic
            + self.subfaces_unordered
            + self.crossings
            == 0
    }
}

/// What Edit's gate made of a state, on Fold's faces.
#[derive(Debug, Clone)]
pub struct Judgement {
    pub admission: Admission,
    pub index: PlaneIndex,
    pub census: Fold3dCensus,
    /// Edit face → Fold face position, and back.
    pub face_of_edit: Vec<usize>,
    pub edit_of_face: Vec<usize>,
    /// Per Fold face position: its rigid motion, from Edit's placement,
    /// anchored at the root's stored pose.
    pub poses: Vec<Pose>,
    /// The largest disagreement between a stored angle and the one Edit's
    /// placement measures across its crease, in degrees, and where.
    pub hinge_error_degrees: f64,
    pub worst_hinge: Option<EdgeId>,
    /// Per Fold face position: its plane in Edit's partition.
    pub plane_of: Vec<usize>,
    /// Per plane: its faces' positions, ascending.
    pub planes: Vec<Vec<usize>>,
    /// Per plane: Edit's up, read in Fold's frame.
    pub ups: Vec<Vec3>,
    /// Edit's coplanar overlapping pairs, as Fold face ids `(lo, hi)`.
    pub census_pairs: BTreeSet<(FaceId, FaceId)>,
}

fn color(letter: Letter) -> LineColor {
    match letter {
        Letter::Mountain => LineColor::Red1,
        Letter::Valley => LineColor::Blue2,
    }
}

/// The crease pattern with angles, one segment per crease in id order.
pub fn segments(
    sheet: &Sheet,
    vertices: &[Point],
    creases: &[Crease],
    open: &BTreeMap<EdgeId, u32>,
) -> Vec<LineSegment> {
    let frame = KernelFrame::of(sheet);
    let place = |p: Point| {
        let [x, y] = frame.to_model(p);
        KernelPoint::new(x, y)
    };
    creases
        .iter()
        .map(|crease| {
            let [a, b] = crease.vertices.map(|v| place(vertices[v.index()]));
            match crease.kind {
                CreaseKind::Border => LineSegment::with_color(a, b, LineColor::Black0),
                CreaseKind::Folded(letter) => {
                    let segment = LineSegment::with_color(a, b, color(letter));
                    match open.get(&crease.id) {
                        Some(&m) => segment.with_fold_magnitude(FoldMagnitude::from_transport(m)),
                        None => segment,
                    }
                }
                CreaseKind::Flat(letter) => LineSegment::with_color(a, b, color(letter))
                    .with_fold_magnitude(Some(FoldMagnitude::FLAT)),
            }
        })
        .collect()
}

fn kernel_point(p: &KernelPoint) -> Point {
    [p.x, p.y]
}

/// Strictly inside a convex polygon of either orientation, by `margin`.
fn inside(poly: &[Point], p: Point, margin: f64) -> bool {
    let n = poly.len();
    if n < 3 {
        return false;
    }
    let sign = if convex::signed_area(poly) >= 0.0 {
        1.0
    } else {
        -1.0
    };
    (0..n).all(|i| {
        let (a, b) = (poly[i], poly[(i + 1) % n]);
        let (dx, dy) = (b[0] - a[0], b[1] - a[1]);
        let len = dx.hypot(dy);
        len > 0.0 && sign * (dx * (p[1] - a[1]) - dy * (p[0] - a[0])) / len > margin
    })
}

fn edit_rotation(rigid: &oristudio_cp::folding3d::Rigid) -> [[f64; 3]; 3] {
    let cols = [
        rigid.apply_direction([1.0, 0.0, 0.0]),
        rigid.apply_direction([0.0, 1.0, 0.0]),
        rigid.apply_direction([0.0, 0.0, 1.0]),
    ];
    let mut r = [[0.0; 3]; 3];
    for (j, col) in cols.iter().enumerate() {
        for (i, row) in r.iter_mut().enumerate() {
            row[j] = col[i];
        }
    }
    r
}

/// `S R S` for `S = diag(1, −1, 1)`.
fn conjugated(r: [[f64; 3]; 3]) -> [[f64; 3]; 3] {
    let s = [1.0, -1.0, 1.0];
    let mut out = [[0.0; 3]; 3];
    for i in 0..3 {
        for j in 0..3 {
            out[i][j] = s[i] * r[i][j] * s[j];
        }
    }
    out
}

/// An Edit-frame vector in Fold's frame.
pub fn to_fold_direction(v: Vec3) -> Vec3 {
    [v[0], -v[1], v[2]]
}

/// The direction of crease `k` as face `f`'s counter-clockwise ring runs
/// along it, in sheet coordinates.
pub fn ring_direction(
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

/// The signed dihedral across crease `k` between parent `f` and child `g`,
/// degrees, measured from their poses: Edit's `measured_dihedral` in Fold's
/// frame.
pub fn measured_dihedral(
    faces: &[Face],
    vertices: &[Point],
    crease: &Crease,
    poses: &[Pose],
    f: usize,
    g: usize,
) -> Option<f64> {
    let d = ring_direction(faces, vertices, crease, g)?;
    let axis = unit(poses[g].rotate(lift(d)))?;
    let (nf, ng) = (poses[f].normal(), poses[g].normal());
    Some(dot(cross(nf, ng), axis).atan2(dot(nf, ng)).to_degrees())
}

fn wrap_degrees(d: f64) -> f64 {
    let w = d.rem_euclid(360.0);
    if w > 180.0 { w - 360.0 } else { w }
}

/// Run Edit's gate on a state and read its answer onto Fold's faces.
pub(crate) fn judge(input: &Judged<'_>) -> Result<Judgement, Refusal3d> {
    let tolerances = Fold3dTolerances::DEFAULT;
    let segments = segments(input.sheet, input.vertices, input.creases, input.open);
    let admission = admit_with(&segments, 1, tolerances).map_err(|e| match e {
        Fold3dPlacementError::Refused(r) => Refusal3d::Edit(r),
        Fold3dPlacementError::Cancelled => Refusal3d::Invalid("cancelled".into()),
    })?;
    if admission.outcome() == Fold3dOutcome::LocalCrossing {
        let frame = KernelFrame::of(input.sheet);
        return Err(Refusal3d::LocalCrossing {
            points: admission
                .diagnostics
                .local_crossings
                .iter()
                .map(|p| frame.to_sheet([p.x, p.y]))
                .collect(),
        });
    }
    let placement = &admission.placement;
    let (index, census) = census_placement(placement, tolerances);
    if let Some(refusal) = tolerance_refusal(&index, placement.span) {
        return Err(Refusal3d::Tolerance(refusal));
    }

    // The face map, by one interior point per Fold face.
    let frame = KernelFrame::of(input.sheet);
    let nf = input.faces.len();
    if placement.rings.len() != nf {
        return Err(Refusal3d::FaceMap {
            detail: format!("Edit traced {} faces, Fold has {nf}", placement.rings.len()),
        });
    }
    let edit_polys: Vec<Vec<Point>> = placement
        .rings
        .iter()
        .map(|ring| {
            ring.iter()
                .map(|&i| kernel_point(&placement.points[i]))
                .collect()
        })
        .collect();
    let edit_boxes: Vec<[f64; 4]> = edit_polys.iter().map(|p| convex::bounding_box(p)).collect();
    let mut edit_of_face = vec![usize::MAX; nf];
    let mut face_of_edit = vec![usize::MAX; nf];
    for (f, face) in input.faces.iter().enumerate() {
        let polygon: Vec<Point> = face
            .ring
            .iter()
            .map(|v| input.vertices[v.index()])
            .collect();
        let centroid = convex::centroid(&polygon).unwrap_or(polygon[0]);
        let at = frame.to_model(centroid);
        let hits: Vec<usize> = (0..nf)
            .filter(|&e| {
                let b = edit_boxes[e];
                at[0] >= b[0] && at[0] <= b[2] && at[1] >= b[1] && at[1] <= b[3]
            })
            .filter(|&e| inside(&edit_polys[e], at, 1e-9))
            .collect();
        let [e] = hits[..] else {
            return Err(Refusal3d::FaceMap {
                detail: format!(
                    "face {} has its centroid in {} of Edit's faces",
                    face.id,
                    hits.len()
                ),
            });
        };
        if face_of_edit[e] != usize::MAX {
            return Err(Refusal3d::FaceMap {
                detail: format!("two faces map to Edit's face {e}"),
            });
        }
        edit_of_face[f] = e;
        face_of_edit[e] = f;
    }

    // Poses in Fold's frame: Q_f = E ∘ M_f ∘ K, anchored at the root.
    let [_, y0, _, y1] = convex::bounding_box(input.sheet.outline());
    let height = y1 - y0;
    let back = |x: Vec3| -> Vec3 {
        let [sx, sy] = frame.to_sheet([x[0], x[1]]);
        [sx, sy, x[2] * height / 400.0]
    };
    let raw: Vec<Pose> = (0..nf)
        .map(|f| {
            let rigid = &placement.face_transforms[edit_of_face[f]];
            let r = conjugated(edit_rotation(rigid));
            let p0 = input.vertices[input.faces[f].ring[0].index()];
            let k = frame.to_model(p0);
            let placed = back(rigid.apply([k[0], k[1], 0.0]));
            let linear = Pose { r, t: [0.0; 3] };
            Pose {
                r,
                t: sub(placed, linear.apply2(p0)),
            }
        })
        .collect();
    let anchor = input.root_pose.compose(&raw[input.root].inverse());
    let mut poses: Vec<Pose> = raw.iter().map(|q| anchor.compose(q)).collect();
    poses[input.root] = input.root_pose;

    // Hinges: every stored angle against Edit's placement (validity 4).
    let mut hinge_error_degrees: f64 = 0.0;
    let mut worst_hinge = None;
    for (k, crease) in input.creases.iter().enumerate() {
        let Some(stored) = angle::signed(crease, input.open) else {
            continue;
        };
        let [f, g] = match input.topology.crease_faces[k][..] {
            [f, g] => [f, g],
            _ => continue,
        };
        let Some(measured) = measured_dihedral(input.faces, input.vertices, crease, &poses, f, g)
        else {
            return Err(Refusal3d::Invalid(format!(
                "crease {} is on no ring",
                crease.id
            )));
        };
        let error = wrap_degrees(measured - angle::degrees(stored)).abs();
        if error > hinge_error_degrees || error.is_nan() || worst_hinge.is_none() {
            hinge_error_degrees = if error.is_nan() {
                f64::INFINITY
            } else {
                hinge_error_degrees.max(error)
            };
            worst_hinge = Some(crease.id);
        }
    }

    let plane_of: Vec<usize> = (0..nf).map(|f| index.plane_of[edit_of_face[f]]).collect();
    let mut planes: Vec<Vec<usize>> = vec![Vec::new(); index.planes.len()];
    for (f, &p) in plane_of.iter().enumerate() {
        planes[p].push(f);
    }
    // Edit's ups are in Edit's frame, its first face at the identity: read
    // them through the reflection and the same anchoring as the poses.
    let ups: Vec<Vec3> = index
        .planes
        .iter()
        .map(|p| anchor.rotate(to_fold_direction(p.up)))
        .collect();
    let census_pairs: BTreeSet<(FaceId, FaceId)> = census
        .pairs
        .iter()
        .map(|pair| {
            let (a, b) = (
                input.faces[face_of_edit[pair.faces.0]].id,
                input.faces[face_of_edit[pair.faces.1]].id,
            );
            (a.min(b), a.max(b))
        })
        .collect();
    Ok(Judgement {
        admission,
        index,
        census,
        face_of_edit,
        edit_of_face,
        poses,
        hinge_error_degrees,
        worst_hinge,
        plane_of,
        planes,
        ups,
        census_pairs,
    })
}

impl Judgement {
    /// Fold's order as Edit's `above`: whether Edit face `e1` lies above Edit
    /// face `e2` in their plane, relative to Edit's up for it; none for faces
    /// in two planes or a pair the order does not hold.
    pub fn above_edit(
        &self,
        order: &SideOrder,
        faces: &[Face],
        e1: usize,
        e2: usize,
    ) -> Option<bool> {
        let placement = &self.admission.placement;
        let (f1, f2) = (self.face_of_edit[e1], self.face_of_edit[e2]);
        let plane = self.index.plane_of[e1];
        if self.index.plane_of[e2] != plane {
            return None;
        }
        let (id1, id2) = (faces[f1].id, faces[f2].id);
        let (lo, hi, e_hi) = if id1 < id2 {
            (id1, id2, e2)
        } else {
            (id2, id1, e1)
        };
        let lo_on_hi_front = *order.get(&(lo, hi))?;
        let up = self.index.planes[plane].up;
        let hi_looks_up = dot(placement.face_normals[e_hi], up) > 0.0;
        let lo_above = lo_on_hi_front == hi_looks_up;
        Some(if id1 == lo { lo_above } else { !lo_above })
    }

    /// Edit's own solved order (`order_placement`) as Fold's sides: the
    /// inverse of [`Judgement::above_edit`], for every coplanar relation the
    /// search decided. Pairs it left undetermined are left out.
    pub fn sides_from_edit(
        &self,
        ordering: &oristudio_cp::folding3d::Fold3dOrdering,
        faces: &[Face],
    ) -> SideOrder {
        let placement = &self.admission.placement;
        let mut sides = SideOrder::new();
        for relation in &ordering.relations {
            let (eu, el) = (relation.upper_face, relation.lower_face);
            let plane = self.index.plane_of[eu];
            if self.index.plane_of[el] != plane {
                continue;
            }
            let (iu, il) = (
                faces[self.face_of_edit[eu]].id,
                faces[self.face_of_edit[el]].id,
            );
            let (lo, hi, e_hi) = if iu < il { (iu, il, el) } else { (il, iu, eu) };
            let lo_above = lo == iu;
            let hi_looks_up = dot(placement.face_normals[e_hi], self.index.planes[plane].up) > 0.0;
            sides.insert((lo, hi), lo_above == hi_looks_up);
        }
        sides
    }

    /// Edit's chord check with Fold's order as its `above` (validity 7):
    /// how many crossings and unordered chord pairs it reports.
    pub fn chord_check(
        &self,
        order: &SideOrder,
        faces: &[Face],
    ) -> (usize, usize, Vec<Interleaving>) {
        let tolerances = Fold3dTolerances::DEFAULT;
        let placement = &self.admission.placement;
        let lines = folded_line_index(placement, &self.index, tolerances);
        let above = |e1: usize, e2: usize| self.above_edit(order, faces, e1, e2);
        let found = interleavings(placement, &self.index, &lines, &above, tolerances);
        let crossings = found.iter().filter(|i| i.is_crossing()).count();
        (crossings, found.len() - crossings, found)
    }

    /// Fold's order held to everything Edit's own layer-order search
    /// (`order::plan`, `folding/permutation.rs`) holds a solution to, so that a
    /// state Edit's search gives up on can still be judged by Edit's rules:
    ///
    /// - every seed of `build_constraints` (the full folds, the wall rule,
    ///   shared slots) holds;
    /// - no triple condition's face lies between its taco's two faces
    ///   (`penetration_condition_digit`), and no quadruple condition's two
    ///   tacos interleave (`u_penetration_condition_digit`);
    /// - every cross-plane coupling's two pairs agree or differ as it says;
    /// - every subface of Edit's arrangement (`cell_index`) is stacked: each
    ///   two of its faces hold a side and the sides have no cycle.
    ///
    /// Read off Edit's own constraint set, evaluated rather than searched.
    pub fn edit_rules(&self, order: &SideOrder, faces: &[Face]) -> EditRules {
        let tolerances = Fold3dTolerances::DEFAULT;
        let placement = &self.admission.placement;
        let lines = folded_line_index(placement, &self.index, tolerances);
        let constraints = build_constraints(placement, &self.index, &lines, tolerances);
        let above = |e1: usize, e2: usize| self.above_edit(order, faces, e1, e2);
        let mut out = EditRules {
            crossings: constraints.crossing_count,
            ..EditRules::default()
        };
        let tally = |held: Option<bool>, broken: &mut usize, unordered: &mut usize| match held {
            Some(true) => {}
            Some(false) => *broken += 1,
            None => *unordered += 1,
        };
        for seed in &constraints.seeds {
            out.seeds += 1;
            let held = above(seed.relation.upper_face, seed.relation.lower_face);
            tally(held, &mut out.seeds_broken, &mut out.seeds_unordered);
        }
        // `x` strictly between `a` and `b`: above one, below the other.
        let between = |x: usize, a: usize, b: usize| Some(above(x, a)? != above(x, b)?);
        for c in &constraints.conditions.triple_conditions {
            out.conditions += 1;
            let held = between(c.a, c.b, c.d).map(|inside| !inside);
            tally(
                held,
                &mut out.conditions_broken,
                &mut out.conditions_unordered,
            );
        }
        for c in &constraints.conditions.quadruple_conditions {
            out.conditions += 1;
            // Interleaved: exactly one of the second taco's faces between the
            // first's.
            let held = between(c.c, c.a, c.b)
                .zip(between(c.d, c.a, c.b))
                .map(|(x, y)| x == y);
            tally(
                held,
                &mut out.conditions_broken,
                &mut out.conditions_unordered,
            );
        }
        for k in &constraints.couplings {
            out.couplings += 1;
            let held = above(k.first.0, k.first.1)
                .zip(above(k.second.0, k.second.1))
                .map(|(x, y)| (x == y) == k.same);
            tally(
                held,
                &mut out.couplings_broken,
                &mut out.couplings_unordered,
            );
        }
        match cell_index(&self.index, &self.census, placement.span, tolerances) {
            Ok(cells) => {
                out.subfaces = Some(cells.subfaces.len());
                for subface in &cells.subfaces {
                    let members = &subface.face_ids;
                    let n = members.len();
                    let mut below = vec![0usize; n];
                    let mut ups: Vec<Vec<usize>> = vec![Vec::new(); n];
                    let mut unordered = false;
                    for i in 0..n {
                        for j in i + 1..n {
                            match above(members[i], members[j]) {
                                Some(true) => {
                                    ups[j].push(i);
                                    below[i] += 1;
                                }
                                Some(false) => {
                                    ups[i].push(j);
                                    below[j] += 1;
                                }
                                None => unordered = true,
                            }
                        }
                    }
                    if unordered {
                        out.subfaces_unordered += 1;
                        continue;
                    }
                    let mut queue: Vec<usize> = (0..n).filter(|&i| below[i] == 0).collect();
                    let mut done = 0;
                    while let Some(i) = queue.pop() {
                        done += 1;
                        for &j in &ups[i] {
                            below[j] -= 1;
                            if below[j] == 0 {
                                queue.push(j);
                            }
                        }
                    }
                    if done < n {
                        out.subfaces_cyclic += 1;
                    }
                }
            }
            Err(e) => out.cells_refused = Some(format!("{e:?}")),
        }
        out
    }

    /// Edit's forward constraints held against Fold's order (validity 7b,
    /// `contact.rs`): every seed `build_constraints` derives from the placed
    /// geometry, and every crossing it finds no order repairs.
    pub fn constraint_check(&self, order: &SideOrder, faces: &[Face]) -> super::contact::Forward {
        let tolerances = Fold3dTolerances::DEFAULT;
        let placement = &self.admission.placement;
        let lines = folded_line_index(placement, &self.index, tolerances);
        let constraints = build_constraints(placement, &self.index, &lines, tolerances);
        let mut forward = super::contact::Forward {
            seeds: constraints.seeds.len(),
            crossings: constraints
                .crossings
                .iter()
                .map(|c| format!("{c:?}"))
                .collect(),
            crossing_count: constraints.crossing_count,
            ..Default::default()
        };
        for seed in &constraints.seeds {
            let (upper, lower) = (seed.relation.upper_face, seed.relation.lower_face);
            let named = super::contact::SeedBreak {
                kind: seed.kind,
                line: seed.line,
                upper: faces[self.face_of_edit[upper]].id,
                lower: faces[self.face_of_edit[lower]].id,
            };
            match self.above_edit(order, faces, upper, lower) {
                Some(true) => {}
                Some(false) => forward.contradicted.push(named),
                None => forward.unordered.push(named),
            }
        }
        forward
    }
}
