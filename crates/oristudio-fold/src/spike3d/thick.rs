//! The thick-layer oracle (spike only): exit criterion 4's "one oracle that
//! is not Edit".
//!
//! A state is realised with a thickness, by its order, and the realisation is
//! searched for paper passing through paper:
//!
//! - **Heights.** In every plane, a face's *level* is the longest chain of
//!   faces below it in the plane's order (`above` relative to the plane's
//!   up), and the face is lifted off the plane by `(level + 1) · layer` along
//!   that up. A plane whose order has a cycle has no levels, and is reported
//!   as one: a face here is one planar slab, so this oracle cannot realise a
//!   cyclic order that holds cell by cell (thin paper bends to make one),
//!   which Fold's flat checker, checking transitivity per cell, admits.
//! - **Connectors** keep the paper whole at every crease, so a layer cannot
//!   slip between two faces the paper joins:
//!   - a crease folded flat in a plane (both faces on one side) gets a
//!     *bend*, a strip standing between the two faces' heights just inside
//!     the line, further inside the more levels it spans, so nested bends
//!     nest and interleaved ones cross;
//!   - a crease lying open in a plane (one face on each side) gets a *step*,
//!     a strip slanting across the line from one face's height to the
//!     other's;
//!   - a crease between two planes gets a *hinge*, a strip from one face's
//!     edge to the other's.
//! - **Pulled back.** Faces are pulled back by `inset` off their free edges
//!   and off creases to another plane, and to their bend off a crease folded
//!   flat, so paper that only touches in the zero-thickness state does not
//!   touch here: a raw edge tucked into a fold ends short of the bend, an
//!   edge resting on a face lies above it.
//! - **Letters.** A bend turns the way the levels say (valley when the face
//!   whose front looks up lies below), which must be its crease's letter.
//! - **The test.** Every pair of pieces: two in one plane may not overlap;
//!   two in two planes may not cross (the line they meet in may not run
//!   through the inside of both). Two faces are compared as the
//!   zero-thickness paper, at Fold's [`TOL`], since heights of a few
//!   `layer`s change nothing there; every pair involving a connector is
//!   compared in the thick realisation at `tol`.
//! - **Vertices.** Around a vertex several connectors meet and the
//!   realisation is not resolved, so a crossing that lies wholly within
//!   `vertex_clearance` of a vertex is not counted. That is the ground of
//!   Edit's local link test.
//!
//! Nothing here calls Edit's gate or Fold's layer-order checker. The order is
//! read only as heights, and every verdict is an intersection of polygons,
//! computed by plane sections (each polygon cut by the other's plane), not by
//! the half-plane clip validity 8 uses.

use std::collections::{BTreeMap, BTreeSet, VecDeque};

use oristudio_geometry::convex;

use crate::numerics::TOL;
use crate::pattern::{CreaseKind, EdgeId, FaceId};

use super::geom::{Vec3, add, cross, dot, norm, scale, sub, unit};
use super::parts::SpatialParts;
use super::state::Derived;

type Point = [f64; 2];

/// The realisation's scales, in sheet units (longer side 1).
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct Thickness {
    /// One layer's thickness.
    pub layer: f64,
    /// How far faces are pulled back off their free edges and off creases
    /// to another plane.
    pub inset: f64,
    /// How far inside its line the widest bend stands (the narrowest stands
    /// at twice this); a face is pulled back off a flat-folded crease to its
    /// bend, and off a crease lying open in its plane by a tenth of this.
    pub bend: f64,
    /// The depth a crossing involving a connector must reach.
    pub tol: f64,
    /// Crossings wholly this close to a vertex are not counted.
    pub vertex_clearance: f64,
}

impl Thickness {
    /// `layer` ≪ `bend` ≪ `inset` ≤ `TOL`.
    ///
    /// - The deepest stack in the digest campaign has 170 levels, 3.4e-8
    ///   thick, so paper pulled back by the inset off a line it leaves at
    ///   more than 2° clears any stack there, and no stack lifts a face into
    ///   paper resting on it.
    /// - Bends stand within 4e-8 of their lines, a hundredth of the inset:
    ///   a raw edge tucked into a fold, pulled back by the inset, ends well
    ///   short of the bend; every overlap Fold counts (more than TOL) reaches
    ///   it; and two fold lines in different layers only meet in the
    ///   realisation where they are within 8e-8 of each other, which for
    ///   lines fanning out from one point at more than 0.1° is inside the
    ///   vertex clearance.
    /// - `tol` is far below one layer and far above rounding (the
    ///   placements agree with Edit's to 6e-12).
    pub const DEFAULT: Thickness = Thickness {
        layer: 2e-10,
        inset: 1e-6,
        bend: 2e-8,
        tol: 1e-11,
        vertex_clearance: 5e-5,
    };
}

/// A piece of the realisation.
#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord)]
pub enum Piece {
    Face(FaceId),
    Bend(EdgeId),
    Step(EdgeId),
    Hinge(EdgeId),
}

#[derive(Debug, Clone, PartialEq)]
pub enum Problem {
    /// The plane's order has a cycle among these faces: no heights exist.
    Cycle { plane: usize, faces: Vec<FaceId> },
    /// Two faces of one plane overlap at one height (the order does not
    /// separate them).
    Overlap {
        plane: usize,
        faces: (FaceId, FaceId),
        depth: f64,
    },
    /// Two pieces pass through each other, by `depth`, at `at` (model
    /// frame).
    Cross {
        pieces: (Piece, Piece),
        depth: f64,
        at: Vec3,
    },
    /// A crease folded flat whose bend turns the other way from its letter:
    /// valley means the face whose front looks up lies below.
    Letter { edge: EdgeId },
}

#[derive(Debug, Clone, Default)]
pub struct Realised {
    pub pieces: usize,
    /// Pairs whose boxes met and were tested.
    pub tested: usize,
    pub max_level: usize,
    /// Per face position, its level in its plane.
    pub levels: Vec<usize>,
    pub problems: Vec<Problem>,
}

impl Realised {
    pub fn is_clean(&self) -> bool {
        self.problems.is_empty()
    }

    /// A short name for the first problem, for tallies.
    pub fn kind(&self) -> &'static str {
        match self.problems.first() {
            None => "clean",
            Some(Problem::Cycle { .. }) => "cycle",
            Some(Problem::Overlap { .. }) => "overlap",
            Some(Problem::Letter { .. }) => "letter",
            Some(Problem::Cross { pieces, .. }) => match pieces {
                (Piece::Face(_), Piece::Face(_)) => "cross_face_face",
                (_, Piece::Bend(_)) | (Piece::Bend(_), _) => "cross_bend",
                (_, Piece::Step(_)) | (Piece::Step(_), _) => "cross_step",
                _ => "cross_hinge",
            },
        }
    }
}

/// A convex planar polygon of the realisation.
#[derive(Debug, Clone)]
struct Poly {
    piece: Piece,
    ring: Vec<Vec3>,
    normal: Vec3,
    lo: Vec3,
    hi: Vec3,
    /// The faces (positions) it belongs to or joins.
    owners: [usize; 2],
}

/// A piece with its unit normal, the ring counter-clockwise about it.
///
/// A face's normal is its plane's up (`face_up`). A connector is a quad a
/// crease long and a few layers wide: Newell's sum over corners near 1 in
/// size cancels to its area, about 1e-10, and loses six digits, which turns
/// the strip's plane about the crease's perpendicular by 1e-6 — enough, along
/// a 0.1 crease, to swing it into paper 1e-8 away. So its normal is the long
/// side crossed with the short one: an error in the short side, a few layers
/// long, only rolls the plane about the crease, which moves it by a layer
/// times that error. Newell's sum only orients it.
fn poly(piece: Piece, ring: Vec<Vec3>, owners: [usize; 2], face_up: Option<Vec3>) -> Option<Poly> {
    let n = ring.len();
    if n < 3 {
        return None;
    }
    let mut newell = [0.0; 3];
    for i in 0..n {
        let (a, b) = (ring[i], ring[(i + 1) % n]);
        newell[0] += (a[1] - b[1]) * (a[2] + b[2]);
        newell[1] += (a[2] - b[2]) * (a[0] + b[0]);
        newell[2] += (a[0] - b[0]) * (a[1] + b[1]);
    }
    let direction = match face_up {
        Some(up) => up,
        // One side along the crease, one across it.
        None if n == 4 => cross(sub(ring[1], ring[0]), sub(ring[3], ring[0])),
        None => newell,
    };
    let mut normal = unit(direction)?;
    if dot(normal, newell) < 0.0 {
        normal = scale(normal, -1.0);
    }
    let mut lo = [f64::INFINITY; 3];
    let mut hi = [f64::NEG_INFINITY; 3];
    for x in &ring {
        for k in 0..3 {
            lo[k] = lo[k].min(x[k]);
            hi[k] = hi[k].max(x[k]);
        }
    }
    Some(Poly {
        piece,
        ring,
        normal,
        lo,
        hi,
        owners,
    })
}

/// The levels of one plane's members by its `above` order, or the faces
/// left on a cycle.
fn levels(
    members: &[usize],
    ids: &[FaceId],
    order: &oristudio_layer_order::LayerOrder,
) -> Result<BTreeMap<usize, usize>, Vec<FaceId>> {
    let position: BTreeMap<FaceId, usize> = members.iter().map(|&f| (ids[f], f)).collect();
    let mut up: BTreeMap<usize, Vec<usize>> = BTreeMap::new();
    let mut below: BTreeMap<usize, usize> = members.iter().map(|&f| (f, 0)).collect();
    for (pair, lo_above) in order.pairs() {
        let Some(lo_above) = lo_above else { continue };
        let (Some(&a), Some(&b)) = (position.get(&pair.lo()), position.get(&pair.hi())) else {
            continue;
        };
        let (upper, lower) = if lo_above { (a, b) } else { (b, a) };
        up.entry(lower).or_default().push(upper);
        *below.entry(upper).or_default() += 1;
    }
    let mut level: BTreeMap<usize, usize> = members.iter().map(|&f| (f, 0)).collect();
    let mut queue: VecDeque<usize> = members.iter().copied().filter(|f| below[f] == 0).collect();
    let mut done = 0;
    while let Some(f) = queue.pop_front() {
        done += 1;
        let next = level[&f] + 1;
        for &g in up.get(&f).map_or(&[][..], Vec::as_slice) {
            let l = level.entry(g).or_default();
            *l = (*l).max(next);
            let b = below.entry(g).or_default();
            *b -= 1;
            if *b == 0 {
                queue.push_back(g);
            }
        }
    }
    if done < members.len() {
        let left: Vec<FaceId> = members
            .iter()
            .filter(|f| below[f] > 0)
            .map(|&f| ids[f])
            .collect();
        return Err(left);
    }
    Ok(level)
}

/// How one edge of a face meets the rest of the paper.
#[derive(Debug, Clone, Copy, PartialEq)]
enum Join {
    Border,
    /// To a face of another plane.
    Hinge,
    /// To a face of the plane on the same side: folded flat.
    Bend,
    /// To a face of the plane on the other side: lying open.
    Step,
}

/// One face's ring in its plane, counter-clockwise, with each edge's crease.
struct Ring {
    points: Vec<Point>,
    /// Per edge `i` (from point `i` to `i + 1`): the crease position.
    creases: Vec<usize>,
}

fn plane_ring(parts: &SpatialParts, derived: &Derived, f: usize) -> Ring {
    let view = &derived.views[derived.plane_of[f]];
    let iso = view.isometries[f];
    let ring = &parts.faces[f].ring;
    let n = ring.len();
    let points: Vec<Point> = ring
        .iter()
        .map(|v| iso.apply(parts.vertices[v.index()]))
        .collect();
    let creases = derived.topology.face_creases[f].clone();
    if iso.front_up() {
        return Ring { points, creases };
    }
    // Reversed: edge j of the reversed ring runs from point n-1-j to n-2-j,
    // which is the sheet ring's edge n-2-j.
    let rev_points: Vec<Point> = (0..n).map(|j| points[n - 1 - j]).collect();
    let rev_creases: Vec<usize> = (0..n).map(|j| creases[(2 * n - 2 - j) % n]).collect();
    Ring {
        points: rev_points,
        creases: rev_creases,
    }
}

/// The inward unit normal of the edge from `a` to `b` of a counter-clockwise
/// ring.
fn inward(a: Point, b: Point) -> Option<Point> {
    let (dx, dy) = (b[0] - a[0], b[1] - a[1]);
    let len = dx.hypot(dy);
    (len > 0.0).then(|| [-dy / len, dx / len])
}

/// A counter-clockwise ring with each edge's line moved inward by its own
/// amount; collinear neighbours keep the smaller amount, so no notch opens.
fn shrink(points: &[Point], amounts: &[f64]) -> Option<Vec<Point>> {
    let n = points.len();
    // Corners only: merge runs of collinear edges.
    let mut corners: Vec<usize> = Vec::new();
    for i in 0..n {
        let (p, q, r) = (points[(i + n - 1) % n], points[i], points[(i + 1) % n]);
        let turn = (q[0] - p[0]) * (r[1] - q[1]) - (q[1] - p[1]) * (r[0] - q[0]);
        let scale_ = ((q[0] - p[0]).hypot(q[1] - p[1])) * ((r[0] - q[0]).hypot(r[1] - q[1]));
        if turn.abs() > 1e-12 * scale_ {
            corners.push(i);
        }
    }
    let m = corners.len();
    if m < 3 {
        return None;
    }
    // Edge from corner c to the next corner, with the least amount of the
    // sheet edges it covers.
    let mut lines: Vec<(Point, Point)> = Vec::with_capacity(m);
    for c in 0..m {
        let (start, end) = (corners[c], corners[(c + 1) % m]);
        let mut amount = f64::INFINITY;
        let mut i = start;
        loop {
            amount = amount.min(amounts[i]);
            i = (i + 1) % n;
            if i == end {
                break;
            }
        }
        let (a, b) = (points[start], points[end]);
        let nrm = inward(a, b)?;
        let shift = [nrm[0] * amount, nrm[1] * amount];
        lines.push((
            [a[0] + shift[0], a[1] + shift[1]],
            [b[0] + shift[0], b[1] + shift[1]],
        ));
    }
    let mut out = Vec::with_capacity(m);
    for c in 0..m {
        let (a0, a1) = lines[(c + m - 1) % m];
        let (b0, b1) = lines[c];
        let (d1, d2) = (sub2(a1, a0), sub2(b1, b0));
        let den = d1[0] * d2[1] - d1[1] * d2[0];
        if den.abs() < 1e-18 {
            return None;
        }
        let w = sub2(b0, a0);
        let t = (w[0] * d2[1] - w[1] * d2[0]) / den;
        out.push([a0[0] + t * d1[0], a0[1] + t * d1[1]]);
    }
    (convex::signed_area(&out) > 0.0).then_some(out)
}

fn sub2(a: Point, b: Point) -> Point {
    [a[0] - b[0], a[1] - b[1]]
}

/// Realise `parts` (with what was derived for them) and test it.
pub fn realise(parts: &SpatialParts, derived: &Derived, t: Thickness) -> Realised {
    let nf = parts.faces.len();
    let ids: Vec<FaceId> = parts.faces.iter().map(|f| f.id).collect();
    let topology = &derived.topology;
    let mut out = Realised::default();

    // Levels, plane by plane.
    let mut level = vec![0usize; nf];
    let mut top = vec![0usize; derived.views.len()];
    for (p, view) in derived.views.iter().enumerate() {
        match levels(&view.members, &ids, &view.order) {
            Ok(found) => {
                for (f, l) in found {
                    level[f] = l;
                    top[p] = top[p].max(l);
                }
            }
            Err(faces) => {
                // No levels, so no overlap at one level to look for.
                out.problems.push(Problem::Cycle { plane: p, faces });
                continue;
            }
        }
        // Two faces of the plane at one level that overlap.
        for (i, &f) in view.members.iter().enumerate() {
            for &g in &view.members[i + 1..] {
                if level[f] != level[g]
                    || !convex::boxes_overlap(&view.boxes[f], &view.boxes[g], 0.0)
                {
                    continue;
                }
                let depth = convex::penetration(&view.images[f], &view.images[g]);
                if depth > TOL {
                    out.problems.push(Problem::Overlap {
                        plane: p,
                        faces: (ids[f], ids[g]),
                        depth,
                    });
                }
            }
        }
    }
    if out
        .problems
        .iter()
        .any(|p| matches!(p, Problem::Cycle { .. }))
    {
        return out;
    }
    out.max_level = top.iter().copied().max().unwrap_or(0);
    out.levels = level.clone();
    let height = |f: usize| (level[f] + 1) as f64 * t.layer;
    let lift = |f: usize, q: Point, off: f64| -> Vec3 {
        let view = &derived.views[derived.plane_of[f]];
        add(view.frame.to_3d(q), scale(view.frame.up, off))
    };

    // Each face's ring and how each of its edges meets the paper.
    let rings: Vec<Ring> = (0..nf).map(|f| plane_ring(parts, derived, f)).collect();
    let centroid = |f: usize| -> Point {
        let r = &rings[f].points;
        let n = r.len() as f64;
        let s = r.iter().fold([0.0, 0.0], |s, p| [s[0] + p[0], s[1] + p[1]]);
        [s[0] / n, s[1] / n]
    };
    let join_of = |f: usize, k: usize, a: Point, b: Point| -> (Join, Option<usize>) {
        if parts.creases[k].kind == CreaseKind::Border {
            return (Join::Border, None);
        }
        let Some(g) = topology.across(k, f) else {
            return (Join::Border, None);
        };
        if derived.plane_of[g] != derived.plane_of[f] {
            return (Join::Hinge, Some(g));
        }
        let Some(m) = inward(a, b) else {
            return (Join::Border, None);
        };
        let side = |c: Point| (c[0] - a[0]) * m[0] + (c[1] - a[1]) * m[1];
        if side(centroid(f)) * side(centroid(g)) > 0.0 {
            (Join::Bend, Some(g))
        } else {
            (Join::Step, Some(g))
        }
    };
    // A bend's distance inside its line, by the levels it spans: the more
    // it wraps, the nearer the line.
    let bend_at = |f: usize, g: usize| -> f64 {
        let p = derived.plane_of[f];
        let span = level[f].abs_diff(level[g]) as f64;
        2.0 * t.bend - t.bend * span / (top[p] + 1) as f64
    };
    let step_at = 0.1 * t.bend;

    let mut polys: Vec<Poly> = Vec::new();
    // The zero-thickness faces, for face against face.
    let mut flat_faces: Vec<Option<Poly>> = Vec::with_capacity(nf);
    // Every corner of every face: where it is, and its two neighbours.
    let mut corners: Vec<(Vec3, Vec3, Vec3)> = Vec::new();
    for f in 0..nf {
        let ring = &rings[f];
        let n = ring.points.len();
        let up = derived.views[derived.plane_of[f]].frame.up;
        let flat: Vec<Vec3> = ring.points.iter().map(|&q| lift(f, q, 0.0)).collect();
        for (i, &x) in flat.iter().enumerate() {
            corners.push((x, flat[(i + n - 1) % n], flat[(i + 1) % n]));
        }
        flat_faces.push(poly(Piece::Face(ids[f]), flat, [f, f], Some(up)));
        let amounts: Vec<f64> = (0..n)
            .map(|i| {
                let (a, b) = (ring.points[i], ring.points[(i + 1) % n]);
                match join_of(f, ring.creases[i], a, b) {
                    (Join::Bend, Some(g)) => bend_at(f, g),
                    (Join::Step, _) => step_at,
                    _ => t.inset,
                }
            })
            .collect();
        if let Some(shrunk) = shrink(&ring.points, &amounts) {
            let lifted: Vec<Vec3> = shrunk.iter().map(|&q| lift(f, q, height(f))).collect();
            if let Some(face) = poly(Piece::Face(ids[f]), lifted, [f, f], Some(up)) {
                polys.push(face);
            }
        }
    }

    // Connectors, one per crease.
    for (k, crease) in parts.creases.iter().enumerate() {
        let [f, g] = match topology.crease_faces[k][..] {
            [f, g] => [f, g],
            _ => continue,
        };
        if crease.kind == CreaseKind::Border {
            continue;
        }
        // The crease's ends in a face's plane, and the inward normal there.
        let ends = |h: usize| -> Option<(Point, Point, Point)> {
            let iso = derived.views[derived.plane_of[h]].isometries[h];
            let [a, b] = crease
                .vertices
                .map(|v| iso.apply(parts.vertices[v.index()]));
            // Inward for h: toward its centroid.
            let m = inward(a, b)?;
            let c = centroid(h);
            let sign = if (c[0] - a[0]) * m[0] + (c[1] - a[1]) * m[1] >= 0.0 {
                1.0
            } else {
                -1.0
            };
            Some((a, b, [m[0] * sign, m[1] * sign]))
        };
        let (Some((fa, fb, fm)), Some((ga, gb, gm))) = (ends(f), ends(g)) else {
            continue;
        };
        let at = |q: Point, m: Point, d: f64| [q[0] + m[0] * d, q[1] + m[1] * d];
        let (fa_, fb_) = (fa, fb);
        let (join, _) = join_of(f, k, fa_, fb_);
        let id = crease.id;
        let built = match join {
            // A straight strip between the two pulled-back edges. Real paper
            // runs on at its face's height to the line and turns there; the
            // strip cuts that corner, so it crosses paper of its faces'
            // planes that folds or ends on the same line near it — a
            // limitation, counted apart by `exit4_random_3d_folds_on_3d_parents`.
            // (Running each face on to the line instead stacks a stack's
            // hinges up at the line, where they then cross each other: a
            // hinge turn needs a bend's nesting offsets, not built here.)
            Join::Hinge => poly(
                Piece::Hinge(id),
                vec![
                    lift(f, at(fa, fm, t.inset), height(f)),
                    lift(f, at(fb, fm, t.inset), height(f)),
                    lift(g, at(gb, gm, t.inset), height(g)),
                    lift(g, at(ga, gm, t.inset), height(g)),
                ],
                [f, g],
                None,
            ),
            Join::Bend => {
                // The letter the bend turns by: valley when the face whose
                // front looks up lies below.
                let view = &derived.views[derived.plane_of[f]];
                let (up, other) = if view.isometries[f].front_up() {
                    (f, g)
                } else {
                    (g, f)
                };
                let turned = if level[up] < level[other] {
                    crate::pattern::Letter::Valley
                } else {
                    crate::pattern::Letter::Mountain
                };
                if crease.kind != CreaseKind::Folded(turned) {
                    out.problems.push(Problem::Letter { edge: id });
                }
                let d = bend_at(f, g);
                poly(
                    Piece::Bend(id),
                    vec![
                        lift(f, at(fa, fm, d), height(f)),
                        lift(f, at(fb, fm, d), height(f)),
                        lift(f, at(fb, fm, d), height(g)),
                        lift(f, at(fa, fm, d), height(g)),
                    ],
                    [f, g],
                    None,
                )
            }
            Join::Step => poly(
                Piece::Step(id),
                vec![
                    lift(f, at(fa, fm, step_at), height(f)),
                    lift(f, at(fb, fm, step_at), height(f)),
                    lift(f, at(fb, gm, step_at), height(g)),
                    lift(f, at(fa, gm, step_at), height(g)),
                ],
                [f, g],
                None,
            ),
            Join::Border => None,
        };
        if let Some(c) = built {
            polys.push(c);
        }
    }
    out.pieces = polys.len();
    // Debugging: `SPIKE3D_PIECES=e77,f39` prints those pieces' rings.
    if let Ok(wanted) = std::env::var("SPIKE3D_PIECES") {
        for p in &polys {
            let name = match p.piece {
                Piece::Face(id) => format!("f{}", id.0),
                Piece::Bend(e) | Piece::Step(e) | Piece::Hinge(e) => format!("e{}", e.0),
            };
            if wanted.split(',').any(|w| w == name) {
                eprintln!(
                    "piece {:?} normal {:?} ring {:?}",
                    p.piece, p.normal, p.ring
                );
            }
        }
    }

    let adjacent: BTreeSet<(usize, usize)> = topology
        .crease_faces
        .iter()
        .filter_map(|pair| match pair[..] {
            [f, g] => Some((f.min(g), f.max(g))),
            _ => None,
        })
        .collect();
    let vertices = vertex_clearances(&corners, t);
    let clear = |from: Vec3, to: Vec3| outside_vertices(&vertices, from, to);
    let far = |x: Vec3| vertices.iter().all(|&(c, r)| norm(sub(x, c)) > r);

    // Face against face, as zero-thickness paper, in two planes.
    for f in 0..nf {
        for g in f + 1..nf {
            if derived.plane_of[f] == derived.plane_of[g] || adjacent.contains(&(f, g)) {
                continue;
            }
            let (Some(a), Some(b)) = (&flat_faces[f], &flat_faces[g]) else {
                continue;
            };
            if !boxes_meet(a, b, TOL) {
                continue;
            }
            out.tested += 1;
            if let Some((depth, at)) = section_cross(a, b, TOL, &clear) {
                out.problems.push(Problem::Cross {
                    pieces: (a.piece, b.piece),
                    depth,
                    at,
                });
            }
        }
    }

    // Every pair with a connector, in the thick realisation: sweep on x.
    let mut by_x: Vec<usize> = (0..polys.len()).collect();
    by_x.sort_by(|&i, &j| polys[i].lo[0].total_cmp(&polys[j].lo[0]));
    for (rank, &i) in by_x.iter().enumerate() {
        for &j in &by_x[rank + 1..] {
            let (a, b) = (&polys[i], &polys[j]);
            if b.lo[0] > a.hi[0] + t.tol {
                break;
            }
            let (a_face, b_face) = (
                matches!(a.piece, Piece::Face(_)),
                matches!(b.piece, Piece::Face(_)),
            );
            if a_face && b_face {
                continue;
            }
            // A piece and the faces it joins meet along an edge by
            // construction. Two connectors of one face's edges meet only
            // at the edges' common vertex in real paper, since a face is
            // convex and each bend wraps its own edge; here they stand just
            // inside their lines, which inside a thin face run close beside
            // each other for a long way, so they are not compared.
            let shares = a.owners.iter().any(|o| b.owners.contains(o));
            if shares {
                continue;
            }
            if !boxes_meet(a, b, t.tol) {
                continue;
            }
            out.tested += 1;
            if let Some((depth, at)) = thick_meet(a, b, t, &clear, &far) {
                out.problems.push(Problem::Cross {
                    pieces: (a.piece, b.piece),
                    depth,
                    at,
                });
            }
        }
    }
    out
}

/// Each point where face corners meet (corners within 1e-9 are one point,
/// whatever face or layer they belong to), with how far from it the
/// realisation is not resolved: the clearance, or more where two edges
/// leave it at a small angle α, since strips pulled back by the inset beside
/// them only part at 4·inset/sin(α/2) (capped at 0.02). Edges along one line
/// (α under 1e-6) are not a fan.
fn vertex_clearances(corners: &[(Vec3, Vec3, Vec3)], t: Thickness) -> Vec<(Vec3, f64)> {
    let mut order: Vec<usize> = (0..corners.len()).collect();
    order.sort_by(|&i, &j| corners[i].0[0].total_cmp(&corners[j].0[0]));
    let mut done = vec![false; corners.len()];
    let mut out = Vec::new();
    for (rank, &i) in order.iter().enumerate() {
        if done[i] {
            continue;
        }
        let at = corners[i].0;
        let mut directions: Vec<Vec3> = Vec::new();
        for &j in &order[rank..] {
            let (x, p, q) = corners[j];
            if x[0] > at[0] + 1e-9 {
                break;
            }
            if norm(sub(x, at)) > 1e-9 {
                continue;
            }
            done[j] = true;
            directions.extend([unit(sub(p, x)), unit(sub(q, x))].into_iter().flatten());
        }
        let mut least = std::f64::consts::PI;
        for (k, &d) in directions.iter().enumerate() {
            for &e in &directions[k + 1..] {
                let angle = norm(cross(d, e)).atan2(dot(d, e));
                if angle > 1e-6 {
                    least = least.min(angle);
                }
            }
        }
        let half = (0.5 * least).sin();
        let radius = if half > 0.0 {
            (4.0 * t.inset / half).clamp(t.vertex_clearance, 0.02)
        } else {
            t.vertex_clearance
        };
        out.push((at, radius));
    }
    out
}

fn boxes_meet(a: &Poly, b: &Poly, margin: f64) -> bool {
    (0..3).all(|k| a.lo[k] <= b.hi[k] + margin && b.lo[k] <= a.hi[k] + margin)
}

/// Whether some of the segment from `from` to `to` lies farther than `r`
/// from every vertex: the parts of `[0, 1]` left once each vertex's ball is
/// taken out, and the middle of the longest.
fn outside_vertices(vertices: &[(Vec3, f64)], from: Vec3, to: Vec3) -> Option<(f64, f64)> {
    let d = sub(to, from);
    let len2 = dot(d, d);
    if len2 <= 0.0 {
        return None;
    }
    let mut cut: Vec<(f64, f64)> = Vec::new();
    for &(c, r) in vertices {
        // |from + s d - c|^2 < r^2
        let w = sub(from, c);
        let (bq, cq) = (2.0 * dot(w, d), dot(w, w) - r * r);
        let disc = bq * bq - 4.0 * len2 * cq;
        if disc <= 0.0 {
            continue;
        }
        let root = disc.sqrt();
        let (s0, s1) = ((-bq - root) / (2.0 * len2), (-bq + root) / (2.0 * len2));
        if s1 <= 0.0 || s0 >= 1.0 {
            continue;
        }
        cut.push((s0.max(0.0), s1.min(1.0)));
    }
    cut.sort_by(|a, b| a.0.total_cmp(&b.0));
    let mut best: Option<(f64, f64)> = None;
    let mut at = 0.0_f64;
    let mut consider = |a: f64, b: f64| {
        if b > a && best.is_none_or(|(x, y)| b - a > y - x) {
            best = Some((a, b));
        }
    };
    for (s0, s1) in cut {
        if s0 > at {
            consider(at, s0);
        }
        at = at.max(s1);
    }
    consider(at, 1.0);
    best
}

/// The stretch of `ring`'s boundary where it crosses the plane through `o`
/// with unit normal `n`: the two points where the boundary changes side,
/// or none when the ring lies on one side within `tol`.
fn section(ring: &[Vec3], n: Vec3, o: Vec3, tol: f64) -> Option<(Vec3, Vec3)> {
    let d: Vec<f64> = ring.iter().map(|&x| dot(n, sub(x, o))).collect();
    let (lo, hi) = d
        .iter()
        .fold((f64::INFINITY, f64::NEG_INFINITY), |(a, b), &x| {
            (a.min(x), b.max(x))
        });
    if lo >= -tol || hi <= tol {
        return None;
    }
    let mut points: Vec<Vec3> = Vec::with_capacity(2);
    let m = ring.len();
    for i in 0..m {
        let (a, b) = (ring[i], ring[(i + 1) % m]);
        let (da, db) = (d[i], d[(i + 1) % m]);
        if da == 0.0 {
            points.push(a);
        }
        if (da < 0.0 && db > 0.0) || (da > 0.0 && db < 0.0) {
            let s = da / (da - db);
            points.push(add(a, scale(sub(b, a), s)));
        }
    }
    if points.len() < 2 {
        return None;
    }
    // The two farthest apart.
    let mut best = (points[0], points[1], -1.0);
    for i in 0..points.len() {
        for j in i + 1..points.len() {
            let l = norm(sub(points[i], points[j]));
            if l > best.2 {
                best = (points[i], points[j], l);
            }
        }
    }
    Some((best.0, best.1))
}

/// In-plane distance from `x` (in the ring's plane) to the ring's boundary,
/// negative outside.
fn inside_by(ring: &[Vec3], normal: Vec3, x: Vec3) -> f64 {
    let m = ring.len();
    let mut least = f64::INFINITY;
    for i in 0..m {
        let (a, b) = (ring[i], ring[(i + 1) % m]);
        let e = sub(b, a);
        let len = norm(e);
        if len <= 0.0 {
            continue;
        }
        let into = scale(cross(normal, e), 1.0 / len);
        least = least.min(dot(into, sub(x, a)));
    }
    least
}

/// Two polygons in two planes cross: each straddles the other's plane, the
/// two sections overlap, and the overlap's middle (away from vertices) is
/// inside both by more than `tol`. Parallel polygons are left to the
/// coplanar test.
fn section_cross(
    a: &Poly,
    b: &Poly,
    tol: f64,
    clear: &dyn Fn(Vec3, Vec3) -> Option<(f64, f64)>,
) -> Option<(f64, Vec3)> {
    let along = cross(a.normal, b.normal);
    if norm(along) <= 1e-9 {
        return None;
    }
    let u = scale(along, 1.0 / norm(along));
    let (a0, a1) = section(&a.ring, b.normal, b.ring[0], 1e-15)?;
    let (b0, b1) = section(&b.ring, a.normal, a.ring[0], 1e-15)?;
    let (pa0, pa1) = (dot(a0, u), dot(a1, u));
    let (pb0, pb1) = (dot(b0, u), dot(b1, u));
    let (sa, ea) = (pa0.min(pa1), pa0.max(pa1));
    let (sb, eb) = (pb0.min(pb1), pb0.max(pb1));
    let (s, e) = (sa.max(sb), ea.min(eb));
    if e - s <= tol {
        return None;
    }
    // Points of the overlap on a's section (the two sections lie on one
    // line, to rounding).
    let base = if pa0 <= pa1 { a0 } else { a1 };
    let point = |p: f64| add(base, scale(u, p - sa));
    let (from, to) = (point(s), point(e));
    let (c0, c1) = clear(from, to)?;
    if (c1 - c0) * (e - s) <= tol {
        return None;
    }
    let mid = add(from, scale(sub(to, from), 0.5 * (c0 + c1)));
    let depth = inside_by(&a.ring, a.normal, mid).min(inside_by(&b.ring, b.normal, mid));
    (depth > tol).then_some((depth, mid))
}

/// Two pieces of the thick realisation meet: coplanar ones overlap, others
/// cross.
fn thick_meet(
    a: &Poly,
    b: &Poly,
    t: Thickness,
    clear: &dyn Fn(Vec3, Vec3) -> Option<(f64, f64)>,
    far: &dyn Fn(Vec3) -> bool,
) -> Option<(f64, Vec3)> {
    let along = cross(a.normal, b.normal);
    if norm(along) > 1e-9 {
        return section_cross(a, b, t.tol, clear);
    }
    // Parallel: apart, or in one plane. In one plane only when every corner
    // of each lies within `tol` of the other's plane: a strip's normal can
    // tilt by its rounding over its few-layer width, which measured at a
    // far corner of a face would hide a gap of a layer; a face's is exact.
    let off = |p: &Poly, q: &Poly| {
        q.ring
            .iter()
            .map(|&x| dot(p.normal, sub(x, p.ring[0])).abs())
            .fold(0.0, f64::max)
    };
    if off(a, b) > t.tol || off(b, a) > t.tol {
        return None;
    }
    let seed = if a.normal[0].abs() < 0.9 {
        [1.0, 0.0, 0.0]
    } else {
        [0.0, 1.0, 0.0]
    };
    let e1 = unit(sub(seed, scale(a.normal, dot(seed, a.normal))))?;
    let e2 = cross(a.normal, e1);
    let flat = |ring: &[Vec3]| -> Vec<Point> {
        let mut out: Vec<Point> = ring
            .iter()
            .map(|&x| [dot(sub(x, a.ring[0]), e1), dot(sub(x, a.ring[0]), e2)])
            .collect();
        if convex::signed_area(&out) < 0.0 {
            out.reverse();
        }
        out
    };
    let (pa, pb) = (flat(&a.ring), flat(&b.ring));
    // The pieces are a few layers thin, below the edge length the shared 2D
    // helpers skip, so the overlap is measured here with no such filter.
    let depth = sat_depth(&pa, &pb);
    if depth <= t.tol {
        return None;
    }
    // Not counted when the overlap lies wholly near vertices: its corners,
    // the middles of its sides and its middle (a long strip between two
    // vertices has its corners at both ends and its middle far from both).
    let overlap = clip_ccw(&pa, &pb);
    let back = |q: Point| add(a.ring[0], add(scale(e1, q[0]), scale(e2, q[1])));
    let n = overlap.len();
    let mut probes: Vec<Point> = overlap.clone();
    for i in 0..n {
        let (p, q) = (overlap[i], overlap[(i + 1) % n]);
        probes.push([0.5 * (p[0] + q[0]), 0.5 * (p[1] + q[1])]);
    }
    if n > 0 {
        let s = overlap
            .iter()
            .fold([0.0, 0.0], |s, p| [s[0] + p[0], s[1] + p[1]]);
        probes.push([s[0] / n as f64, s[1] / n as f64]);
    }
    probes
        .iter()
        .map(|&q| back(q))
        .find(|&x| far(x))
        .map(|x| (depth, x))
}

/// The least overlap of two counter-clockwise convex polygons' projections
/// over every edge normal of both: positive when they overlap, by about the
/// depth. No edge is skipped for being short.
fn sat_depth(p: &[Point], q: &[Point]) -> f64 {
    let mut depth = f64::INFINITY;
    for poly in [p, q] {
        let n = poly.len();
        for i in 0..n {
            let (a, b) = (poly[i], poly[(i + 1) % n]);
            let (dx, dy) = (b[0] - a[0], b[1] - a[1]);
            let len = dx.hypot(dy);
            if len <= 0.0 {
                continue;
            }
            let axis = [-dy / len, dx / len];
            let span = |r: &[Point]| {
                r.iter()
                    .map(|x| x[0] * axis[0] + x[1] * axis[1])
                    .fold((f64::INFINITY, f64::NEG_INFINITY), |(lo, hi), v| {
                        (lo.min(v), hi.max(v))
                    })
            };
            let ((p0, p1), (q0, q1)) = (span(p), span(q));
            depth = depth.min(p1.min(q1) - p0.max(q0));
        }
    }
    if depth.is_finite() { depth } else { 0.0 }
}

/// Sutherland–Hodgman: `subject` clipped to the counter-clockwise convex
/// `window`, with no edge skipped for being short.
fn clip_ccw(subject: &[Point], window: &[Point]) -> Vec<Point> {
    let mut out: Vec<Point> = subject.to_vec();
    let m = window.len();
    for i in 0..m {
        if out.is_empty() {
            break;
        }
        let (a, b) = (window[i], window[(i + 1) % m]);
        let side = |x: Point| (b[0] - a[0]) * (x[1] - a[1]) - (b[1] - a[1]) * (x[0] - a[0]);
        let input = std::mem::take(&mut out);
        let k = input.len();
        for j in 0..k {
            let (p, q) = (input[j], input[(j + 1) % k]);
            let (sp, sq) = (side(p), side(q));
            if sp >= 0.0 {
                out.push(p);
            }
            if (sp >= 0.0) != (sq >= 0.0) {
                let s = sp / (sp - sq);
                out.push([p[0] + s * (q[0] - p[0]), p[1] + s * (q[1] - p[1])]);
            }
        }
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_ring_shrinks_by_each_edges_amount() {
        let square = [[0.0, 0.0], [1.0, 0.0], [1.0, 1.0], [0.0, 1.0]];
        let shrunk = shrink(&square, &[0.1, 0.2, 0.1, 0.0]).unwrap_or_default();
        assert_eq!(shrunk.len(), 4);
        let want = [[0.0, 0.1], [0.8, 0.1], [0.8, 0.9], [0.0, 0.9]];
        for (p, q) in shrunk.iter().zip(want) {
            assert!(
                (p[0] - q[0]).abs() < 1e-12 && (p[1] - q[1]).abs() < 1e-12,
                "{shrunk:?}"
            );
        }
        // A vertex on a straight side is not a corner.
        let five = [[0.0, 0.0], [0.5, 0.0], [1.0, 0.0], [1.0, 1.0], [0.0, 1.0]];
        let shrunk = shrink(&five, &[0.1, 0.3, 0.1, 0.1, 0.1]).unwrap_or_default();
        assert_eq!(shrunk.len(), 4);
        assert!((shrunk[0][1] - 0.1).abs() < 1e-12, "{shrunk:?}");
    }

    #[test]
    fn a_cycle_has_no_levels() {
        let ids = [FaceId(0), FaceId(1), FaceId(2)];
        let mut order = oristudio_layer_order::LayerOrder::new();
        let _ = order.set_above(ids[0], ids[1]);
        let _ = order.set_above(ids[1], ids[2]);
        assert_eq!(
            levels(&[0, 1, 2], &ids, &order).map(|l| l.values().copied().collect::<Vec<_>>()),
            Ok(vec![2, 1, 0])
        );
        let _ = order.set_above(ids[2], ids[0]);
        assert!(levels(&[0, 1, 2], &ids, &order).is_err());
    }
}
