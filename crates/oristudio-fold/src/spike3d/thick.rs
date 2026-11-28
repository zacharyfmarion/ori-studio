//! The thick-layer oracle (spike only): exit criterion 4's "one oracle that
//! is not Edit".
//!
//! It asks whether paper with a thickness can lie as the state says, in the
//! limit where the thickness goes to zero, and builds that realisation in
//! three parts, each of which it tests exactly:
//!
//! - **Planes and stacks.** Faces are grouped into planes from their placed
//!   rings alone, and that partition must be Edit's. In a plane, the order
//!   (the stored sides read as `above` relative to the plane's up, through the
//!   faces' normals) must hold a side for every two faces that overlap by more
//!   than [`TOL`], and the faces over any one patch must stack: no three faces
//!   whose common part is wider than `TOL` may run round in a cycle. Then
//!   each face can be lifted, patch by patch, by its place in that patch's
//!   stack, and two faces of a plane never meet. A cycle over faces that share
//!   no patch is allowed: thin paper is lifted patch by patch, not face by face
//!   (He and Guest's square twist).
//! - **Lines.** Wherever creases, or a crease and a face, meet along a line,
//!   the paper is routed through a small disc about the line. Each strand of
//!   paper runs from where its face meets the disc, at its place in the
//!   face's stack, straight across the disc as a chord. A crease is a strand
//!   from one of its faces to the other: a *bend* when both lie on one side of
//!   the line in one plane (folded flat), a *step* when they lie on its two
//!   sides (lying open), a *hinge* when they lie in two planes. A face whose
//!   inside the line runs through (by more than `TOL`, for longer than `TOL`)
//!   is a strand from one side of the line to the other, the *tortilla*. Two
//!   chords of a disc cross exactly when their ends interleave around it, and
//!   the ends' order around the disc is the arms' angles about the line, then
//!   the stacks along each arm. So this part is exact: nothing is sampled, and
//!   nothing near a vertex on the line is left out, because two strands are
//!   compared over the stretch of the line they share, where the picture
//!   across the line does not change.
//! - **Faces away from lines.** Faces of two planes may touch but not cross:
//!   the line their planes meet in may not run through the inside of both
//!   (`section_cross`), as zero-thickness paper, which the lifted paper lies
//!   within a vanishing distance of. A crossing wholly within the clearance of
//!   a vertex is not counted: there several discs meet and the realisation is
//!   not resolved, which is the ground of Edit's local link test.
//!
//! Each crease is also held to its kind: a bend's stack must turn the way its
//! letter says (valley when the face whose front looks up lies below), a step
//! must lie open, and a crease between planes must be at its stored angle and
//! turn toward the side its letter says (valley: each face on the other's
//! front side).
//!
//! It reads the crease pattern, the stored sides and the placed faces (the
//! poses: the geometry being judged), and nothing else that was derived: not
//! Edit's census, folded lines, chord check or forward constraints, nor Fold's
//! plane views, topology or layer-order checker. Edit's plane partition is
//! read once, to be compared with its own.

use std::collections::{BTreeMap, BTreeSet, VecDeque};

use crate::numerics::TOL;
use crate::pattern::{CreaseKind, EdgeId, FaceId, Letter};

use super::angle;
use super::geom::{Pose, Vec3, add, cross, dot, norm, scale, sub, unit};
use super::parts::SpatialParts;
use super::state::Derived;

type Point = [f64; 2];

/// The oracle's own bars, in sheet units (the longer side is 1) unless named
/// otherwise.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct Bars {
    /// Two faces lie in one plane when their normals are within this angle
    /// (radians, either way round)...
    pub plane_angle: f64,
    /// ...and every corner of one lies this close to the other's plane.
    pub plane_distance: f64,
    /// Two creases lie on one line when each one's ends lie this close to the
    /// other's line; a line lies in a plane when its ends lie this close to
    /// it.
    pub line: f64,
    /// A crease between planes is at its stored angle to within this
    /// (degrees).
    pub hinge_degrees: f64,
    /// The scale of a vertex's clearance for face against face: two edges
    /// leaving a vertex at an angle α part by more than `4 · inset` only
    /// beyond `4 · inset / sin(α/2)` of it (capped at 0.02).
    pub inset: f64,
    /// The least clearance about a vertex for face against face.
    pub vertex_clearance: f64,
}

impl Bars {
    /// - The placements agree with the fold's own prediction to 2e-11
    ///   (exit criteria 1, 2 and 4), so faces that lie in one plane do so to
    ///   far better than the plane bars, which are a hundredth of Edit's
    ///   (1e-7 rad, 1e-6 of the span) and so never merge two planes Edit
    ///   keeps apart.
    /// - Creases on one line and lines in a plane are judged at Fold's
    ///   [`TOL`], the bar its flat checker and Edit's folded lines use for
    ///   the same question.
    /// - A crease's measured angle is good to 1e-9° here; Edit's own bar for
    ///   it is 1e-7 rad, 5.7e-6°.
    pub const DEFAULT: Bars = Bars {
        plane_angle: 1e-9,
        plane_distance: 1e-8,
        line: TOL,
        hinge_degrees: 1e-6,
        inset: 1e-6,
        vertex_clearance: 5e-5,
    };
}

/// A piece of the realisation.
#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord)]
pub enum Piece {
    /// A face: against a face of another plane, or as the tortilla of a line.
    Face(FaceId),
    Bend(EdgeId),
    Step(EdgeId),
    Hinge(EdgeId),
}

#[derive(Debug, Clone, PartialEq)]
pub enum Problem {
    /// The oracle's planes are not Edit's: this face is grouped otherwise.
    Planes { face: FaceId },
    /// Two faces of one plane overlap by `depth` and the order holds no side
    /// for them.
    Unordered {
        plane: usize,
        faces: (FaceId, FaceId),
        depth: f64,
    },
    /// Three faces of one plane share a patch wider than [`TOL`] and the order
    /// runs round them: no stack exists there.
    Cycle { plane: usize, faces: Vec<FaceId> },
    /// Two pieces pass through each other at `at` (model frame): two strands
    /// whose ends interleave about the line they share, over `depth` of it;
    /// or two faces of two planes whose inside the planes' line runs through,
    /// by `depth`.
    Cross {
        pieces: (Piece, Piece),
        depth: f64,
        at: Vec3,
    },
    /// A crease folded flat whose stack turns the other way from its letter.
    Letter { edge: EdgeId },
    /// A crease whose faces are not placed as its kind says.
    Hinge { edge: EdgeId, detail: String },
}

#[derive(Debug, Clone, Default)]
pub struct Realised {
    /// Faces, and strands at lines.
    pub pieces: usize,
    /// Pairs compared: strands sharing a stretch of a line, and faces of two
    /// planes whose boxes meet.
    pub tested: usize,
    /// Lines carrying two strands or more.
    pub lines: usize,
    /// The deepest stack, as a level, over the planes whose order is acyclic.
    pub max_level: usize,
    /// Per face position: its level in its plane (the longest chain of faces
    /// below it), or 0 in a plane whose order has a cycle.
    pub levels: Vec<usize>,
    /// Planes whose order has a cycle but no cycle over a shared patch:
    /// realised patch by patch.
    pub cyclic_planes: usize,
    /// Pairs of strands whose crossing could not be decided: two of their
    /// faces on one arm hold no side. None in an order that holds every
    /// overlap.
    pub undecided: usize,
    /// Crossings found at lines (at most `MOST_CROSSINGS`), apart from the
    /// faces crossing away from them.
    pub line_crossings: usize,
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
            Some(Problem::Planes { .. }) => "planes",
            Some(Problem::Unordered { .. }) => "unordered",
            Some(Problem::Cycle { .. }) => "cycle",
            Some(Problem::Letter { .. }) => "letter",
            Some(Problem::Hinge { .. }) => "hinge",
            Some(Problem::Cross { pieces, .. }) => match pieces {
                (Piece::Face(_), Piece::Face(_)) => "cross_face_face",
                (_, Piece::Bend(_)) | (Piece::Bend(_), _) => "cross_bend",
                (_, Piece::Step(_)) | (Piece::Step(_), _) => "cross_step",
                _ => "cross_hinge",
            },
        }
    }
}

/// The most crossings reported at lines before the oracle stops looking: a
/// wrong order in a deep stack crosses at every line through it, and one is
/// enough.
const MOST_CROSSINGS: usize = 64;

/// One plane of the oracle's own partition.
#[derive(Debug, Clone)]
struct Plane {
    /// The first member's front: the up the plane's stacks are read against.
    up: Vec3,
    origin: Vec3,
    u: Vec3,
    v: Vec3,
    members: Vec<usize>,
}

impl Plane {
    fn new(origin: Vec3, up: Vec3) -> Plane {
        let seed = if up[0].abs() < 0.9 {
            [1.0, 0.0, 0.0]
        } else {
            [0.0, 1.0, 0.0]
        };
        let u = unit(sub(seed, scale(up, dot(seed, up)))).unwrap_or([1.0, 0.0, 0.0]);
        let v = cross(up, u);
        Plane {
            up,
            origin,
            u,
            v,
            members: Vec::new(),
        }
    }

    fn to_2d(&self, x: Vec3) -> Point {
        let d = sub(x, self.origin);
        [dot(d, self.u), dot(d, self.v)]
    }

    /// Signed distance from the plane.
    fn off(&self, x: Vec3) -> f64 {
        dot(sub(x, self.origin), self.up)
    }
}

/// Faces grouped into planes from their placed rings and normals.
fn group_planes(rings: &[Vec<Vec3>], normals: &[Vec3], bars: Bars) -> (Vec<Plane>, Vec<usize>) {
    let mut planes: Vec<Plane> = Vec::new();
    let mut plane_of = vec![0; rings.len()];
    for (f, ring) in rings.iter().enumerate() {
        let n = normals[f];
        let found = planes.iter().position(|p| {
            norm(cross(n, p.up)) <= bars.plane_angle
                && ring.iter().all(|&x| p.off(x).abs() <= bars.plane_distance)
        });
        let p = match found {
            Some(p) => p,
            None => {
                planes.push(Plane::new(ring[0], n));
                planes.len() - 1
            }
        };
        planes[p].members.push(f);
        plane_of[f] = p;
    }
    (planes, plane_of)
}

/// Per crease position, the face positions whose rings run along it.
fn joins(parts: &SpatialParts) -> Vec<Vec<usize>> {
    let mut by_ends: BTreeMap<(u32, u32), usize> = BTreeMap::new();
    for (k, crease) in parts.creases.iter().enumerate() {
        let [a, b] = crease.vertices;
        by_ends.insert((a.0.min(b.0), a.0.max(b.0)), k);
    }
    let mut out = vec![Vec::new(); parts.creases.len()];
    for (f, face) in parts.faces.iter().enumerate() {
        let n = face.ring.len();
        for i in 0..n {
            let (a, b) = (face.ring[i], face.ring[(i + 1) % n]);
            if let Some(&k) = by_ends.get(&(a.0.min(b.0), a.0.max(b.0))) {
                out[k].push(f);
            }
        }
    }
    out
}

/// How far `other` reaches past the line of each edge of `own` longer than
/// `1e-12` (counter-clockwise convex polygons), and the least of those.
fn reach(own: &[Point], other: &[Point]) -> f64 {
    let n = own.len();
    let mut least = f64::INFINITY;
    for i in 0..n {
        let (a, b) = (own[i], own[(i + 1) % n]);
        let (dx, dy) = (b[0] - a[0], b[1] - a[1]);
        let len = dx.hypot(dy);
        if len <= 1e-12 {
            continue;
        }
        let far = other
            .iter()
            .map(|x| (dx * (x[1] - a[1]) - dy * (x[0] - a[0])) / len)
            .fold(f64::NEG_INFINITY, f64::max);
        least = least.min(far);
    }
    least
}

/// How deeply two counter-clockwise convex polygons overlap, by the
/// separating-axis test over both one's edges: positive with an overlap.
fn penetration(p: &[Point], q: &[Point]) -> f64 {
    let depth = reach(p, q).min(reach(q, p));
    if depth.is_finite() { depth } else { 0.0 }
}

/// The least width of a counter-clockwise convex polygon across its edges;
/// 0 for fewer than three corners.
fn width(p: &[Point]) -> f64 {
    if p.len() < 3 {
        return 0.0;
    }
    let w = reach(p, p);
    if w.is_finite() { w } else { 0.0 }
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

/// A set of a plane's members, by their index in the plane.
#[derive(Clone)]
struct Bits(Vec<u64>);

impl Bits {
    fn new(n: usize) -> Bits {
        Bits(vec![0; n.div_ceil(64)])
    }

    fn insert(&mut self, i: usize) {
        self.0[i / 64] |= 1 << (i % 64);
    }

    /// The members of both sets, ascending.
    fn both<'a>(&'a self, other: &'a Bits) -> impl Iterator<Item = usize> + 'a {
        self.0
            .iter()
            .zip(&other.0)
            .enumerate()
            .flat_map(|(w, (&a, &b))| {
                let mut word = a & b;
                std::iter::from_fn(move || {
                    (word != 0).then(|| {
                        let bit = word.trailing_zeros() as usize;
                        word &= word - 1;
                        w * 64 + bit
                    })
                })
            })
    }

    fn iter(&self) -> impl Iterator<Item = usize> + '_ {
        self.both(self)
    }
}

/// One end of a strand: its face, the plane and side of the line it lies on
/// (`along`: on the side `up × d`, for the line's direction `d` and the
/// plane's up), and that arm's angle about the line.
#[derive(Debug, Clone, Copy)]
struct End {
    face: usize,
    plane: usize,
    along: bool,
    theta: f64,
}

#[derive(Debug, Clone, Copy)]
struct Strand {
    piece: Piece,
    ends: [End; 2],
    /// Where it runs along the line, as the line's parameter.
    from: f64,
    to: f64,
}

/// A crease of the state as a segment in the model frame.
#[derive(Debug, Clone, Copy)]
struct Segment {
    k: usize,
    faces: [usize; 2],
    a: Vec3,
    b: Vec3,
    /// Unit direction, its largest component positive.
    d: Vec3,
    /// The line's point nearest the origin.
    foot: Vec3,
}

fn segment(k: usize, faces: [usize; 2], a: Vec3, b: Vec3) -> Option<Segment> {
    let mut d = unit(sub(b, a))?;
    let big = (0..3).max_by(|&i, &j| d[i].abs().total_cmp(&d[j].abs()))?;
    if d[big] < 0.0 {
        d = scale(d, -1.0);
    }
    let foot = sub(a, scale(d, dot(a, d)));
    Some(Segment {
        k,
        faces,
        a,
        b,
        d,
        foot,
    })
}

/// How far `x` lies from the line through `p` along unit `d`.
fn off_line(x: Vec3, p: Vec3, d: Vec3) -> f64 {
    let r = sub(x, p);
    norm(sub(r, scale(d, dot(r, d))))
}

/// Union–find over creases, rooted at the least index.
fn find(parent: &mut [usize], mut i: usize) -> usize {
    while parent[i] != i {
        parent[i] = parent[parent[i]];
        i = parent[i];
    }
    i
}

/// The parameter interval of the line `p + t d` inside a convex ring
/// (counter-clockwise about `normal`) shrunk by `margin`; none when it misses.
fn clip_inside(ring: &[Vec3], normal: Vec3, p: Vec3, d: Vec3, margin: f64) -> Option<(f64, f64)> {
    let n = ring.len();
    let (mut t0, mut t1) = (f64::NEG_INFINITY, f64::INFINITY);
    for i in 0..n {
        let (a, b) = (ring[i], ring[(i + 1) % n]);
        let m = cross(normal, sub(b, a));
        let len = norm(m);
        if len <= 0.0 {
            continue;
        }
        let m = scale(m, 1.0 / len);
        // dot(m, p - a) + t dot(m, d) >= margin inside.
        let c = dot(m, sub(p, a)) - margin;
        let k = dot(m, d);
        if k.abs() < 1e-15 {
            if c < 0.0 {
                return None;
            }
            continue;
        }
        let t = -c / k;
        if k > 0.0 {
            t0 = t0.max(t);
        } else {
            t1 = t1.min(t);
        }
        if t0 > t1 {
            return None;
        }
    }
    (t0.is_finite() && t1.is_finite()).then_some((t0, t1))
}

/// A box in the model frame.
type Box3 = (Vec3, Vec3);

fn box_of(points: &[Vec3]) -> Box3 {
    let mut lo = [f64::INFINITY; 3];
    let mut hi = [f64::NEG_INFINITY; 3];
    for x in points {
        for k in 0..3 {
            lo[k] = lo[k].min(x[k]);
            hi[k] = hi[k].max(x[k]);
        }
    }
    (lo, hi)
}

fn boxes_meet3(a: &Box3, b: &Box3, margin: f64) -> bool {
    (0..3).all(|k| a.0[k] <= b.1[k] + margin && b.0[k] <= a.1[k] + margin)
}

/// What the state's faces are, placed.
struct Placed<'a> {
    parts: &'a SpatialParts,
    poses: &'a [Pose],
    ids: Vec<FaceId>,
    rings: Vec<Vec<Vec3>>,
    normals: Vec<Vec3>,
    centroids: Vec<Vec3>,
    boxes: Vec<Box3>,
    joins: Vec<Vec<usize>>,
    planes: Vec<Plane>,
    plane_of: Vec<usize>,
    /// Per face: whether its front looks along its plane's up.
    facing: Vec<bool>,
}

impl Placed<'_> {
    /// Whether `f` lies above `g` in their plane, relative to its up; none
    /// for faces in two planes or a pair the order holds no side for.
    fn above(&self, f: usize, g: usize) -> Option<bool> {
        if self.plane_of[f] != self.plane_of[g] {
            return None;
        }
        let (lo, hi) = if self.ids[f] < self.ids[g] {
            (f, g)
        } else {
            (g, f)
        };
        let lo_on_hi_front = *self.parts.order.get(&(self.ids[lo], self.ids[hi]))?;
        let lo_above = lo_on_hi_front == self.facing[hi];
        Some(if lo == f { lo_above } else { !lo_above })
    }
}

/// Realise `parts` (on the poses derived for them) and test it.
pub fn realise(parts: &SpatialParts, derived: &Derived, bars: Bars) -> Realised {
    let nf = parts.faces.len();
    let mut out = Realised {
        levels: vec![0; nf],
        ..Realised::default()
    };
    let rings: Vec<Vec<Vec3>> = (0..nf)
        .map(|f| {
            parts.faces[f]
                .ring
                .iter()
                .map(|v| derived.poses[f].apply2(parts.vertices[v.index()]))
                .collect()
        })
        .collect();
    let normals: Vec<Vec3> = derived.poses.iter().map(Pose::normal).collect();
    let (planes, plane_of) = group_planes(&rings, &normals, bars);
    let facing: Vec<bool> = (0..nf)
        .map(|f| dot(normals[f], planes[plane_of[f]].up) > 0.0)
        .collect();
    let placed = Placed {
        parts,
        poses: &derived.poses,
        ids: parts.faces.iter().map(|f| f.id).collect(),
        centroids: rings
            .iter()
            .map(|r| {
                scale(
                    r.iter().fold([0.0; 3], |s, &x| add(s, x)),
                    1.0 / r.len() as f64,
                )
            })
            .collect(),
        boxes: rings.iter().map(|r| box_of(r)).collect(),
        joins: joins(parts),
        rings,
        normals,
        planes,
        plane_of,
        facing,
    };

    // Edit's partition held to the oracle's.
    let mut to_edit: BTreeMap<usize, usize> = BTreeMap::new();
    let mut to_own: BTreeMap<usize, usize> = BTreeMap::new();
    for f in 0..nf {
        let own = placed.plane_of[f];
        let edit = derived.plane_of.get(f).copied().unwrap_or(0);
        let a = *to_edit.entry(own).or_insert(edit);
        let b = *to_own.entry(edit).or_insert(own);
        if a != edit || b != own {
            out.problems.push(Problem::Planes {
                face: placed.ids[f],
            });
        }
    }

    stacks(&placed, &mut out);
    creases(&placed, bars, &mut out);
    lines(&placed, bars, &mut out);
    faces_apart(&placed, bars, &mut out);
    out
}

/// Every plane's stacks: every overlap held by a side, the levels when the
/// order is acyclic, and otherwise a cycle over a shared patch.
fn stacks(placed: &Placed<'_>, out: &mut Realised) {
    let nf = placed.ids.len();
    let mut index = vec![0usize; nf];
    for plane in &placed.planes {
        for (i, &f) in plane.members.iter().enumerate() {
            index[f] = i;
        }
    }
    // The stored sides, as (lower, upper) by index in the plane.
    let mut relations: Vec<Vec<(usize, usize)>> = vec![Vec::new(); placed.planes.len()];
    for &(lo, hi) in placed.parts.order.keys() {
        let (Some(f), Some(g)) = (
            placed.parts.face_position(lo),
            placed.parts.face_position(hi),
        ) else {
            continue;
        };
        let Some(f_above) = placed.above(f, g) else {
            continue;
        };
        let (upper, lower) = if f_above { (f, g) } else { (g, f) };
        relations[placed.plane_of[f]].push((index[lower], index[upper]));
    }
    // Images in each plane, counter-clockwise.
    let images: Vec<Vec<Point>> = (0..nf)
        .map(|f| {
            let plane = &placed.planes[placed.plane_of[f]];
            let mut image: Vec<Point> = placed.rings[f].iter().map(|&x| plane.to_2d(x)).collect();
            if !placed.facing[f] {
                image.reverse();
            }
            image
        })
        .collect();
    let boxes: Vec<[f64; 4]> = images
        .iter()
        .map(|p| {
            p.iter().fold(
                [
                    f64::INFINITY,
                    f64::INFINITY,
                    f64::NEG_INFINITY,
                    f64::NEG_INFINITY,
                ],
                |b, q| {
                    [
                        b[0].min(q[0]),
                        b[1].min(q[1]),
                        b[2].max(q[0]),
                        b[3].max(q[1]),
                    ]
                },
            )
        })
        .collect();
    for (p, plane) in placed.planes.iter().enumerate() {
        let members = &plane.members;
        let n = members.len();
        let mut ups = vec![Bits::new(n); n];
        let mut downs = vec![Bits::new(n); n];
        let mut below = vec![0usize; n];
        for &(lower, upper) in &relations[p] {
            ups[lower].insert(upper);
            downs[upper].insert(lower);
            below[upper] += 1;
        }
        // Every overlap holds a side: a sweep on the boxes' x.
        let mut by_x: Vec<usize> = (0..n).collect();
        by_x.sort_by(|&i, &j| boxes[members[i]][0].total_cmp(&boxes[members[j]][0]));
        for (rank, &i) in by_x.iter().enumerate() {
            let f = members[i];
            for &j in &by_x[rank + 1..] {
                let g = members[j];
                if boxes[g][0] > boxes[f][2] {
                    break;
                }
                if boxes[g][1] > boxes[f][3]
                    || boxes[f][1] > boxes[g][3]
                    || placed.above(f, g).is_some()
                {
                    continue;
                }
                let depth = penetration(&images[f], &images[g]);
                if depth > TOL {
                    out.problems.push(Problem::Unordered {
                        plane: p,
                        faces: (placed.ids[f], placed.ids[g]),
                        depth,
                    });
                }
            }
        }
        // Levels: the longest chain below.
        let mut level = vec![0usize; n];
        let mut left = below;
        let mut queue: VecDeque<usize> = (0..n).filter(|&i| left[i] == 0).collect();
        let mut done = 0;
        while let Some(i) = queue.pop_front() {
            done += 1;
            let next = level[i] + 1;
            for j in ups[i].iter() {
                level[j] = level[j].max(next);
                left[j] -= 1;
                if left[j] == 0 {
                    queue.push_back(j);
                }
            }
        }
        if done == n {
            for (i, &f) in members.iter().enumerate() {
                out.levels[f] = level[i];
                out.max_level = out.max_level.max(level[i]);
            }
            continue;
        }
        // A cycle: is there one over a shared patch? Within one patch every
        // two faces overlap, so their sides form a tournament, and a cyclic
        // tournament has a cyclic triple: three faces sharing the patch.
        let shared_cycle = 'search: {
            for a in (0..n).filter(|&i| left[i] > 0) {
                for b in ups[a].iter().filter(|&b| b > a && left[b] > 0) {
                    // c above b and below a.
                    for c in ups[b].both(&downs[a]).filter(|&c| c > a) {
                        let (fa, fb, fc) = (members[a], members[b], members[c]);
                        let shared = clip_ccw(&clip_ccw(&images[fa], &images[fb]), &images[fc]);
                        if width(&shared) > TOL {
                            break 'search Some(vec![
                                placed.ids[fa],
                                placed.ids[fb],
                                placed.ids[fc],
                            ]);
                        }
                    }
                }
            }
            None
        };
        match shared_cycle {
            Some(faces) => out.problems.push(Problem::Cycle { plane: p, faces }),
            None => out.cyclic_planes += 1,
        }
    }
}

/// Each crease held to its kind.
fn creases(placed: &Placed<'_>, bars: Bars, out: &mut Realised) {
    let parts = placed.parts;
    for (k, crease) in parts.creases.iter().enumerate() {
        if crease.kind == CreaseKind::Border {
            continue;
        }
        let [f, g] = match placed.joins[k][..] {
            [f, g] => [f, g],
            _ => continue,
        };
        let edge = crease.id;
        let open = parts.open.get(&edge).copied();
        let a = placed.poses[f].apply2(parts.vertices[crease.vertices[0].index()]);
        let b = placed.poses[f].apply2(parts.vertices[crease.vertices[1].index()]);
        let Some(d) = unit(sub(b, a)) else { continue };
        let side = |h: usize| {
            let q = cross(placed.planes[placed.plane_of[h]].up, d);
            dot(q, sub(placed.centroids[h], a)) > 0.0
        };
        let problem = |detail: String| Problem::Hinge { edge, detail };
        if placed.plane_of[f] == placed.plane_of[g] {
            match (crease.kind, open) {
                (_, Some(m)) => out.problems.push(problem(format!(
                    "open at {}° but its faces lie in one plane",
                    angle::degrees(i64::from(m))
                ))),
                (CreaseKind::Flat(_), None) => {
                    if side(f) == side(g) || placed.facing[f] != placed.facing[g] {
                        out.problems
                            .push(problem("flat, but its faces lie folded together".into()));
                    }
                }
                (CreaseKind::Folded(letter), None) => {
                    if side(f) != side(g) || placed.facing[f] == placed.facing[g] {
                        out.problems
                            .push(problem("folded flat, but its faces lie open".into()));
                    } else if let Some(f_above) = placed.above(f, g) {
                        // Valley when the face whose front looks up lies below.
                        let up_below = if placed.facing[f] { !f_above } else { f_above };
                        let turned = if up_below {
                            Letter::Valley
                        } else {
                            Letter::Mountain
                        };
                        if letter != turned {
                            out.problems.push(Problem::Letter { edge });
                        }
                    }
                }
                (CreaseKind::Border, None) => {}
            }
            continue;
        }
        let (CreaseKind::Folded(letter), Some(m)) = (crease.kind, open) else {
            out.problems.push(problem(format!(
                "{:?} with no open angle, but its faces lie in two planes",
                crease.kind
            )));
            continue;
        };
        let (nf_, ng) = (placed.normals[f], placed.normals[g]);
        let measured = norm(cross(nf_, ng)).atan2(dot(nf_, ng)).to_degrees();
        let stored = angle::degrees(i64::from(m));
        if (measured - stored).abs() > bars.hinge_degrees {
            out.problems.push(problem(format!(
                "open at {stored}°, but its faces are {measured}° apart"
            )));
        }
        // Valley: g lies on f's front side.
        let toward = dot(nf_, sub(placed.centroids[g], a));
        let turned = if toward > 0.0 {
            Letter::Valley
        } else {
            Letter::Mountain
        };
        if toward.abs() > 1e-9 && letter != turned {
            out.problems
                .push(problem(format!("{letter:?}, but it turns {turned:?}")));
        }
    }
}

/// The strands at every line, and every two that share a stretch of one,
/// compared.
fn lines(placed: &Placed<'_>, bars: Bars, out: &mut Realised) {
    let parts = placed.parts;
    let mut segments: Vec<Segment> = Vec::new();
    for (k, crease) in parts.creases.iter().enumerate() {
        if crease.kind == CreaseKind::Border {
            continue;
        }
        let [f, g] = match placed.joins[k][..] {
            [f, g] => [f, g],
            _ => continue,
        };
        let [a, b] = crease
            .vertices
            .map(|v| placed.poses[f].apply2(parts.vertices[v.index()]));
        if let Some(s) = segment(k, [f, g], a, b) {
            segments.push(s);
        }
    }
    let m = segments.len();
    // One line per group of creases on it: a sweep on the feet, then each
    // pair's ends held to the other's line.
    let key = |s: &Segment| dot(s.foot, [0.6, 0.48, 0.64]);
    let mut by_key: Vec<usize> = (0..m).collect();
    by_key.sort_by(|&i, &j| key(&segments[i]).total_cmp(&key(&segments[j])));
    let mut parent: Vec<usize> = (0..m).collect();
    for (rank, &i) in by_key.iter().enumerate() {
        for &j in &by_key[rank + 1..] {
            if key(&segments[j]) - key(&segments[i]) > 0.01 {
                break;
            }
            let (s, t) = (&segments[i], &segments[j]);
            let on = |x: &Segment, y: &Segment| {
                off_line(y.a, x.a, x.d) <= bars.line && off_line(y.b, x.a, x.d) <= bars.line
            };
            if on(s, t) && on(t, s) {
                let (ri, rj) = (find(&mut parent, i), find(&mut parent, j));
                if ri != rj {
                    parent[ri.max(rj)] = ri.min(rj);
                }
            }
        }
    }
    let mut groups: BTreeMap<usize, Vec<usize>> = BTreeMap::new();
    for i in 0..m {
        let r = find(&mut parent, i);
        groups.entry(r).or_default().push(i);
    }
    let mut crossings = 0usize;
    for members in groups.values() {
        // The longest crease gives the line.
        let Some(&longest) = members.iter().max_by(|&&i, &&j| {
            let len = |s: &Segment| norm(sub(s.b, s.a));
            len(&segments[i]).total_cmp(&len(&segments[j]))
        }) else {
            continue;
        };
        let (p, d) = (segments[longest].a, segments[longest].d);
        let seed = if d[0].abs() < 0.9 {
            [1.0, 0.0, 0.0]
        } else {
            [0.0, 1.0, 0.0]
        };
        let Some(e1) = unit(sub(seed, scale(d, dot(seed, d)))) else {
            continue;
        };
        let e2 = cross(d, e1);
        let param = |x: Vec3| dot(sub(x, p), d);
        // The end of a strand on face `h`'s plane, on the side `along` says.
        let end = |h: usize, along: bool| -> Option<End> {
            let plane = placed.plane_of[h];
            let q = unit(cross(placed.planes[plane].up, d))?;
            let arm = if along { q } else { scale(q, -1.0) };
            Some(End {
                face: h,
                plane,
                along,
                theta: dot(arm, e2).atan2(dot(arm, e1)),
            })
        };
        let along = |h: usize| {
            let q = cross(placed.planes[placed.plane_of[h]].up, d);
            dot(q, sub(placed.centroids[h], p)) > 0.0
        };
        let mut strands: Vec<Strand> = Vec::new();
        let (mut lo, mut hi) = (f64::INFINITY, f64::NEG_INFINITY);
        let mut on_line: BTreeSet<usize> = BTreeSet::new();
        for &i in members {
            let s = &segments[i];
            let [f, g] = s.faces;
            on_line.insert(f);
            on_line.insert(g);
            let (Some(ef), Some(eg)) = (end(f, along(f)), end(g, along(g))) else {
                continue;
            };
            let edge = parts.creases[s.k].id;
            let piece = if ef.plane != eg.plane {
                Piece::Hinge(edge)
            } else if ef.along == eg.along {
                Piece::Bend(edge)
            } else {
                Piece::Step(edge)
            };
            let (t0, t1) = (param(s.a), param(s.b));
            lo = lo.min(t0.min(t1));
            hi = hi.max(t0.max(t1));
            strands.push(Strand {
                piece,
                ends: [ef, eg],
                from: t0.min(t1),
                to: t0.max(t1),
            });
        }
        if strands.is_empty() {
            continue;
        }
        // Tortillas: faces of a plane holding the line whose inside it runs
        // through.
        let (x0, x1) = (add(p, scale(d, lo)), add(p, scale(d, hi)));
        let extent = box_of(&[x0, x1]);
        for plane in &placed.planes {
            if dot(plane.up, d).abs() > 1e-6
                || plane.off(x0).abs() > bars.line
                || plane.off(x1).abs() > bars.line
            {
                continue;
            }
            for &h in &plane.members {
                if on_line.contains(&h) || !boxes_meet3(&placed.boxes[h], &extent, TOL) {
                    continue;
                }
                let Some((t0, t1)) = clip_inside(&placed.rings[h], placed.normals[h], p, d, TOL)
                else {
                    continue;
                };
                if t1 - t0 <= TOL || t1 <= lo || t0 >= hi {
                    continue;
                }
                let (Some(e0), Some(e1_)) = (end(h, true), end(h, false)) else {
                    continue;
                };
                strands.push(Strand {
                    piece: Piece::Face(placed.ids[h]),
                    ends: [e0, e1_],
                    from: t0,
                    to: t1,
                });
            }
        }
        out.pieces += strands.len();
        if strands.len() < 2 {
            continue;
        }
        out.lines += 1;
        // Every two strands sharing a stretch of the line.
        let mut by_from: Vec<usize> = (0..strands.len()).collect();
        by_from.sort_by(|&i, &j| strands[i].from.total_cmp(&strands[j].from));
        for (rank, &i) in by_from.iter().enumerate() {
            for &j in &by_from[rank + 1..] {
                let (a, b) = (&strands[i], &strands[j]);
                if b.from >= a.to - TOL {
                    break;
                }
                let (s, e) = (a.from.max(b.from), a.to.min(b.to));
                if e - s <= TOL {
                    continue;
                }
                out.tested += 1;
                match interleave(a, b, &|f, g| placed.above(f, g)) {
                    None => out.undecided += 1,
                    Some(false) => {}
                    Some(true) => {
                        crossings += 1;
                        out.line_crossings += 1;
                        out.problems.push(Problem::Cross {
                            pieces: (a.piece, b.piece),
                            depth: e - s,
                            at: add(p, scale(d, 0.5 * (s + e))),
                        });
                        if crossings >= MOST_CROSSINGS {
                            return;
                        }
                    }
                }
            }
        }
    }
}

/// Whether two strands' chords cross: their ends, ordered around the line by
/// arm angle and then along each arm by the stack, alternate. `None` when two
/// ends on one arm belong to faces that hold no side.
fn interleave(
    a: &Strand,
    b: &Strand,
    above: &dyn Fn(usize, usize) -> Option<bool>,
) -> Option<bool> {
    use std::cmp::Ordering;
    // Counter-clockwise about the line (from `e1` toward `e2 = d × e1`): by
    // the arms' angles, and on one arm by height, which runs
    // counter-clockwise on the arm `up × d` (its up is a quarter turn on) and
    // clockwise on the other.
    let order = |x: &End, y: &End| -> Option<Ordering> {
        if x.plane == y.plane && x.along == y.along {
            if x.face == y.face {
                return Some(Ordering::Equal);
            }
            let x_above = above(x.face, y.face)?;
            Some(if x_above == x.along {
                Ordering::Greater
            } else {
                Ordering::Less
            })
        } else {
            Some(x.theta.total_cmp(&y.theta))
        }
    };
    let ends = [
        (0u8, a.ends[0]),
        (0, a.ends[1]),
        (1, b.ends[0]),
        (1, b.ends[1]),
    ];
    let mut sorted: Vec<(u8, End)> = Vec::with_capacity(4);
    for item in ends {
        let mut at = sorted.len();
        for (i, other) in sorted.iter().enumerate() {
            match order(&item.1, &other.1)? {
                Ordering::Less => {
                    at = i;
                    break;
                }
                // Two strands with an end in common touch there; they do not
                // cross.
                Ordering::Equal if item.0 != other.0 => return Some(false),
                _ => {}
            }
        }
        sorted.insert(at, item);
    }
    Some(sorted[0].0 == sorted[2].0 && sorted[1].0 == sorted[3].0 && sorted[0].0 != sorted[1].0)
}

/// Faces of two planes that do not share a crease, compared as
/// zero-thickness paper.
fn faces_apart(placed: &Placed<'_>, bars: Bars, out: &mut Realised) {
    let nf = placed.ids.len();
    let mut corners: Vec<(Vec3, Vec3, Vec3)> = Vec::new();
    let mut polys: Vec<Poly> = Vec::with_capacity(nf);
    for f in 0..nf {
        let ring = &placed.rings[f];
        let n = ring.len();
        for (i, &x) in ring.iter().enumerate() {
            corners.push((x, ring[(i + n - 1) % n], ring[(i + 1) % n]));
        }
        polys.push(Poly {
            piece: Piece::Face(placed.ids[f]),
            ring: ring.clone(),
            normal: placed.normals[f],
            lo: placed.boxes[f].0,
            hi: placed.boxes[f].1,
        });
    }
    let adjacent: BTreeSet<(usize, usize)> = placed
        .joins
        .iter()
        .filter_map(|pair| match pair[..] {
            [f, g] => Some((f.min(g), f.max(g))),
            _ => None,
        })
        .collect();
    let vertices = vertex_clearances(&corners, bars);
    let clear = |from: Vec3, to: Vec3| outside_vertices(&vertices, from, to);
    for f in 0..nf {
        for g in f + 1..nf {
            if placed.plane_of[f] == placed.plane_of[g] || adjacent.contains(&(f, g)) {
                continue;
            }
            let (a, b) = (&polys[f], &polys[g]);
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
    out.pieces += nf;
}

/// A convex planar polygon in the model frame, counter-clockwise about its
/// unit normal.
#[derive(Debug, Clone)]
struct Poly {
    piece: Piece,
    ring: Vec<Vec3>,
    normal: Vec3,
    lo: Vec3,
    hi: Vec3,
}

/// Each point where face corners meet (corners within 1e-9 are one point,
/// whatever face or layer they belong to), with how far from it the
/// realisation is not resolved: the clearance, or more where two edges
/// leave it at a small angle α, since paper beside them only parts at
/// 4·inset/sin(α/2) (capped at 0.02). Edges along one line (α under 1e-6)
/// are not a fan.
fn vertex_clearances(corners: &[(Vec3, Vec3, Vec3)], bars: Bars) -> Vec<(Vec3, f64)> {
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
            (4.0 * bars.inset / half).clamp(bars.vertex_clearance, 0.02)
        } else {
            bars.vertex_clearance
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
/// inside both by more than `tol`. Parallel polygons are never compared here.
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

#[cfg(test)]
mod tests {
    use super::*;

    fn end(face: usize, plane: usize, along: bool, theta: f64) -> End {
        End {
            face,
            plane,
            along,
            theta,
        }
    }

    fn strand(ends: [End; 2]) -> Strand {
        Strand {
            piece: Piece::Bend(EdgeId(0)),
            ends,
            from: 0.0,
            to: 1.0,
        }
    }

    #[test]
    fn two_tacos_on_one_side_cross_when_their_layers_interleave() {
        // Four faces of one plane on one arm, stacked 0 < 1 < 2 < 3.
        let above = |f: usize, g: usize| Some(f > g);
        let on = |f| end(f, 0, true, 0.0);
        let nested = (strand([on(0), on(3)]), strand([on(1), on(2)]));
        let stacked = (strand([on(0), on(1)]), strand([on(2), on(3)]));
        let crossed = (strand([on(0), on(2)]), strand([on(1), on(3)]));
        assert_eq!(interleave(&nested.0, &nested.1, &above), Some(false));
        assert_eq!(interleave(&stacked.0, &stacked.1, &above), Some(false));
        assert_eq!(interleave(&crossed.0, &crossed.1, &above), Some(true));
        // A face the line runs through, between a taco's layers, crosses it;
        // one above both does not.
        let pi = std::f64::consts::PI;
        let tortilla = |f| strand([end(f, 0, true, 0.0), end(f, 0, false, pi)]);
        let taco = strand([on(0), on(2)]);
        assert_eq!(interleave(&taco, &tortilla(1), &above), Some(true));
        assert_eq!(interleave(&taco, &tortilla(3), &above), Some(false));
        // Two steps stacked the same way on both sides, and crossed.
        let other = |f| end(f, 0, false, pi);
        let steps = (strand([on(0), other(4)]), strand([on(1), other(5)]));
        assert_eq!(interleave(&steps.0, &steps.1, &above), Some(false));
        let swapped = (strand([on(0), other(5)]), strand([on(1), other(4)]));
        assert_eq!(interleave(&swapped.0, &swapped.1, &above), Some(true));
        // Faces on one arm with no side between them: undecided.
        let none = |_: usize, _: usize| None;
        assert_eq!(interleave(&crossed.0, &crossed.1, &none), None);
    }

    #[test]
    fn a_hinge_wraps_a_taco_inside_its_corner_and_crosses_one_it_splits() {
        // Plane 0's arm at angle 0, its up a quarter turn on (`along`): faces
        // 0 < 1 < 2 < 3 there. A hinge from face 0 to plane 1's arm at 45°
        // (inside the corner, up the stack) wraps a taco of 1 and 2; a hinge
        // from face 1 splits a taco of 0 and 2.
        let above = |f: usize, g: usize| (f < 10 && g < 10).then_some(f > g);
        let on = |f| end(f, 0, true, 0.0);
        let wall = end(10, 1, true, std::f64::consts::FRAC_PI_4);
        let taco = strand([on(1), on(2)]);
        assert_eq!(
            interleave(&strand([on(0), wall]), &taco, &above),
            Some(false)
        );
        let split = strand([on(0), on(2)]);
        assert_eq!(
            interleave(&strand([on(1), wall]), &split, &above),
            Some(true)
        );
    }

    #[test]
    fn the_least_width_and_the_overlap_depth_are_the_polygon_s() {
        let square = [[0.0, 0.0], [1.0, 0.0], [1.0, 1.0], [0.0, 1.0]];
        assert!((width(&square) - 1.0).abs() < 1e-15);
        let shifted = [[0.75, 0.0], [1.75, 0.0], [1.75, 1.0], [0.75, 1.0]];
        assert!((penetration(&square, &shifted) - 0.25).abs() < 1e-15);
        let apart = [[1.5, 0.0], [2.5, 0.0], [2.5, 1.0], [1.5, 1.0]];
        assert!(penetration(&square, &apart) < 0.0);
        let both = clip_ccw(&square, &shifted);
        assert!((width(&both) - 0.25).abs() < 1e-15);
    }
}
