//! What an import holds still (`implementation-plans/hold-still-face.md`,
//! build decision 12; `implementation-plans/fold-collapse-hold-still.md`):
//! the paper under a held point, kept where the state the import follows has
//! it; and, for a pattern derived from that state in place (Collapse), the
//! point whose paper holding still leaves the most of the sheet where it was.
//!
//! - **Holding a point** ([`held_root`]). The root is the pattern's face under
//!   the point, by the rule that finds the face under any anchor
//!   ([`super::face_under`]), and it keeps the isometry the previous state
//!   gives its paper there: the previous state's face under the point or,
//!   when the point lies on one of its creases, its face under the middle of
//!   that root, so that the face chosen and the paper kept are one. A point
//!   off the sheet holds nothing. On the flat sheet a sequence starts from,
//!   whose one face holds every point, this is the sheet's own place.
//! - **Pieces** ([`pieces`]). The paper that moves as one: the pattern's faces
//!   grouped by how each moved from where the previous state has its paper —
//!   the face's isometry after the inverse of the previous state's there —
//!   equal entry by entry within a quarter of the minimum feature. Two pieces
//!   a fold moves apart differ by far more: a pleat's narrowest shift is
//!   twice the minimum feature.
//! - **The most paper** ([`most_paper`]). The piece with the most of the sheet
//!   holds still. Pieces within a minimum feature's square of the most tie,
//!   and choose in turn: the one the import's own root is on — what holds
//!   still with no point, the previous root continued — then the one lowest
//!   on the display as the previous state shows it, the one furthest left,
//!   and the first by face. The point is the middle of the piece's largest
//!   face, away from every edge of it, so a precrease put in above the step
//!   later (Fold Insert) rarely passes through it, and a flat one that does
//!   leaves the paper on both sides of it in one piece.
//!
//! The pieces are read from the faces' isometries alone, before any layer
//! order: what an import derives first, and cheaply.
//!
//! **The order it had** ([`kept_order`]). Paper still joined by creases the
//! step left alone moved as one, so its layers are still stacked as they
//! were, the other way up where it turned over. A crease the step folded,
//! opened or turned round joins nothing: what lies on its two sides may have
//! passed one another.
//!
//! **In 3D** (`implementation-plans/fold-collapse-fold-angles.md`, D7) a
//! face's motion is its pose after the previous state's place for its paper,
//! lifted off the table ([`Motion`]), grouped by the same rule: read flat, a
//! crease opened part way would leave both its sides in one piece. Only
//! Edit's gate places the poses, so the most paper of a 3D pattern is read
//! after it is admitted with the previous root continued
//! ([`most_paper_spatial`]), and the pattern is then read again holding that
//! point (`super::Imported::new`). A held point needs no poses: the root it
//! chooses is found as it is flat.

use oristudio_geometry::convex;
use oristudio_layer_order::FacePair;

#[cfg(feature = "kernel")]
use super::ImportedSpatial;
use super::placement::Placement;
use super::{HeldPoint, face_under};
use crate::complete::{FixedKind, FixedPair};
use crate::isometry::Isometry;
use crate::numerics::{MIN_FEATURE, TOL};
use crate::pattern::{Face, FaceId};
#[cfg(feature = "kernel")]
use crate::spatial::Pose;
use crate::state::{Geometry, State, StateParts, sheet_checks};
use crate::union_find::UnionFind;
use crate::unordered::Unordered;

type Point = [f64; 2];

/// Two motions are one within this, entry by entry (see the module docs).
const SAME_MOTION: f64 = MIN_FEATURE / 4.0;

/// How a face moved from where the previous state has its paper (see the
/// module docs): an isometry of the table, or a pose in 3D.
pub(crate) trait Motion: Copy {
    /// The motion that takes the paper from `was`, the previous state's
    /// place for it, to this place.
    fn since(&self, was: &Isometry) -> Self;

    /// Whether two motions are one: entry by entry within [`SAME_MOTION`].
    fn same(&self, other: &Self) -> bool;
}

impl Motion for Isometry {
    fn since(&self, was: &Isometry) -> Isometry {
        self.after(&was.inverse())
    }

    fn same(&self, other: &Isometry) -> bool {
        within(self.0.iter(), other.0.iter())
    }
}

#[cfg(feature = "kernel")]
impl Motion for Pose {
    fn since(&self, was: &Isometry) -> Pose {
        self.compose(&Pose::embed(was).inverse())
    }

    fn same(&self, other: &Pose) -> bool {
        within(
            self.r.iter().flatten().chain(&self.t),
            other.r.iter().flatten().chain(&other.t),
        )
    }
}

fn within<'a>(a: impl Iterator<Item = &'a f64>, b: impl Iterator<Item = &'a f64>) -> bool {
    a.zip(b).all(|(x, y)| (x - y).abs() <= SAME_MOTION)
}

/// Two pieces' shares of the sheet tie within this: a minimum feature's
/// square, far above the rounding of mirror images and far below any real
/// difference.
const SAME_AREA: f64 = MIN_FEATURE * MIN_FEATURE;

/// The previous state's paper, face by face: where each face is on the sheet
/// and where the state has it. Read once, to find the face under a point of
/// every face of the pattern, by [`State::face_at`]'s rule.
struct Before<'a> {
    state: &'a State,
    polygons: Vec<Vec<Point>>,
    boxes: Vec<[f64; 4]>,
}

impl<'a> Before<'a> {
    fn of(state: &'a State) -> Before<'a> {
        let polygons: Vec<Vec<Point>> = state
            .faces()
            .iter()
            .map(|f| f.ring.iter().map(|v| state.vertices()[v.index()]).collect())
            .collect();
        let boxes = polygons
            .iter()
            .map(|ring| convex::bounding_box(ring))
            .collect();
        Before {
            state,
            polygons,
            boxes,
        }
    }

    /// The one face, by position, that holds `p` by more than the tolerance;
    /// None on a crease, or off the paper.
    fn face_at(&self, p: Point) -> Option<usize> {
        let mut hits =
            self.polygons
                .iter()
                .zip(&self.boxes)
                .enumerate()
                .filter(|(_, (ring, b))| {
                    p[0] > b[0]
                        && p[1] > b[1]
                        && p[0] < b[2]
                        && p[1] < b[3]
                        && convex::contains_point(ring, p, TOL)
                });
        let (first, _) = hits.next()?;
        hits.next().is_none().then_some(first)
    }

    /// The isometry of [`Before::face_at`]'s face.
    fn isometry_at(&self, p: Point) -> Option<Isometry> {
        let face = self.face_at(p)?;
        self.state.geometry().isometries.get(face).copied()
    }
}

/// How `previous` stacks the faces of `unordered`, flat parts read after it
/// whose creases it dated, that the creases older than this step still join
/// (see the module docs): as seeds, one for each two that lie on one another.
pub(crate) fn kept_order(previous: &State, unordered: &Unordered) -> Vec<FixedPair> {
    let mut joined = UnionFind::new(unordered.parts().faces.len());
    for (crease, faces) in unordered.joints() {
        if let [Some(f), Some(g)] = faces.map(|face| unordered.position(face))
            && crease.made_at <= previous.step()
        {
            joined.join(f, g);
        }
    }
    let before = Before::of(previous);
    let places = &unordered.geometry().isometries;
    // Per face: what it is joined to, the face it was part of, and whether it has turned over since.
    let was: Vec<Option<(usize, FaceId, bool)>> = (unordered.parts().faces.iter().zip(places))
        .enumerate()
        .map(|(f, (face, place))| {
            let old = before.face_at(unordered.face_witness(face.id)?)?;
            let turned = previous.geometry().isometries[old].front_up() != place.front_up();
            Some((joined.root(f), previous.faces()[old].id, turned))
        })
        .collect();
    let kept = |pair: &FacePair| {
        let (piece, f, turned) = was[unordered.position(pair.lo())?]?;
        let (other, g, _) = was[unordered.position(pair.hi())?]?;
        let above = previous.order().above(f, g).filter(|_| piece == other)?;
        let [upper, lower] = if above == turned {
            [pair.hi(), pair.lo()]
        } else {
            [pair.lo(), pair.hi()]
        };
        let kind = FixedKind::Seed;
        Some(FixedPair { upper, lower, kind })
    };
    let pairs = unordered.problem().variables();
    pairs.iter().filter_map(kept).collect()
}

/// A piece of the paper that moves as one (see the module docs).
#[derive(Debug, Clone)]
pub(crate) struct Piece<M> {
    /// Its faces, by position, in order.
    pub(crate) faces: Vec<usize>,
    /// Its share of the sheet.
    pub(crate) area: f64,
    /// Its largest face, by position: the first of the largest.
    pub(crate) largest: usize,
    largest_area: f64,
    /// How it moved: the previous state's model frame to the pattern's.
    motion: M,
}

/// Each face's polygon, by position, in sheet coordinates.
fn polygons(faces: &[Face], vertices: &[Point]) -> Vec<Vec<Point>> {
    faces
        .iter()
        .map(|f| f.ring.iter().map(|v| vertices[v.index()]).collect())
        .collect()
}

/// Hold the paper `held` names still in parts read after `previous`: their
/// root becomes the face under its point, kept where `previous` has that
/// paper ([`held_root`]). The point held; or None, the previous root
/// continued as the parts were read, for a point off the sheet, and for the
/// most paper on parts that do not derive — the import then refuses them as
/// it would anyway.
pub(super) fn hold(
    previous: &State,
    held: HeldPoint,
    placement: &Placement,
    parts: &mut StateParts,
) -> Option<Point> {
    let before = Before::of(previous);
    let polygons = polygons(&parts.faces, &parts.vertices);
    let p = match held {
        HeldPoint::Input(p) => placement.to_sheet(p),
        HeldPoint::Sheet(p) => p,
        HeldPoint::MostPaper => most_paper_flat(&before, parts, &polygons)?,
    };
    let (root, isometry) = held_root(&before, parts, &polygons, p)?;
    parts.root = parts.faces[root].id;
    parts.root_isometry = isometry;
    Some(p)
}

/// The root a held point gives parts read after the previous state (see
/// the module docs): the position of their face under `p`, and the isometry
/// the previous state gives the paper there. None for a point off the
/// sheet, or one no face of the previous state holds.
fn held_root(
    before: &Before,
    parts: &StateParts,
    polygons: &[Vec<Point>],
    p: Point,
) -> Option<(usize, Isometry)> {
    let on_sheet =
        p.iter().all(|c| c.is_finite()) && convex::contains_point(parts.sheet.outline(), p, -TOL);
    if !on_sheet {
        return None;
    }
    let root = face_under(polygons, p);
    let isometry = before.isometry_at(p).or_else(|| {
        let middle = convex::centroid(polygons.get(root)?)?;
        before.isometry_at(middle)
    })?;
    Some((root, isometry))
}

/// The pieces of parts read after the previous state, whose faces are
/// `polygons` and are placed as `places` says, by position: isometries, or
/// poses in 3D (see the module docs). A face whose middle no face of the
/// previous state holds — none does, for parts derived from it — is in none.
fn pieces<M: Motion>(before: &Before, polygons: &[Vec<Point>], places: &[M]) -> Vec<Piece<M>> {
    let mut pieces: Vec<Piece<M>> = Vec::new();
    for (f, ring) in polygons.iter().enumerate() {
        let Some(place) = places.get(f) else {
            continue;
        };
        let Some(was) = convex::centroid(ring).and_then(|middle| before.isometry_at(middle)) else {
            continue;
        };
        let motion = place.since(&was);
        let area = convex::signed_area(ring).abs();
        match pieces.iter_mut().find(|piece| piece.motion.same(&motion)) {
            Some(piece) => {
                piece.faces.push(f);
                piece.area += area;
                if area > piece.largest_area {
                    piece.largest = f;
                    piece.largest_area = area;
                }
            }
            None => pieces.push(Piece {
                faces: vec![f],
                area,
                largest: f,
                largest_area: area,
                motion,
            }),
        }
    }
    pieces
}

/// [`most_paper`] of flat parts read after the previous state with its root
/// continued, whose faces are `polygons`: by the isometries they derive.
/// None when they do not derive.
fn most_paper_flat(before: &Before, parts: &StateParts, polygons: &[Vec<Point>]) -> Option<Point> {
    let (topology, root) = sheet_checks(parts).ok()?;
    let geometry = Geometry::derive(parts, &topology, root, TOL).ok()?;
    let pieces = pieces(before, polygons, &geometry.isometries);
    most_paper(before, polygons, &pieces, root)
}

/// [`most_paper`] of a pattern Edit's gate admitted in 3D after `previous`
/// with its root continued: by the poses it placed (see the module docs).
/// None when the root is in no face.
#[cfg(feature = "kernel")]
pub(super) fn most_paper_spatial(previous: &State, spatial: &ImportedSpatial) -> Option<Point> {
    let parts = spatial.parts();
    let before = Before::of(previous);
    let polygons = polygons(&parts.faces, &parts.vertices);
    let root = parts.faces.iter().position(|f| f.id == parts.root)?;
    let pieces = pieces(&before, &polygons, spatial.poses());
    most_paper(&before, &polygons, &pieces, root)
}

/// The point whose paper holding still leaves the most of the sheet where
/// the previous state has it (see the module docs), among `pieces` of faces
/// `polygons` read with the previous root continued, that root at position
/// `root`.
fn most_paper<M>(
    before: &Before,
    polygons: &[Vec<Point>],
    pieces: &[Piece<M>],
    root: usize,
) -> Option<Point> {
    let most = pieces.iter().map(|piece| piece.area).fold(0.0, f64::max);
    let mut tied: Vec<&Piece<M>> = pieces
        .iter()
        .filter(|piece| piece.area >= most - SAME_AREA)
        .collect();
    if tied.iter().any(|piece| piece.faces.contains(&root)) {
        tied.retain(|piece| piece.faces.contains(&root));
    }
    // Where the previous state shows a piece: the middle of its largest face.
    let view = before.state.view().transform();
    let shown = |piece: &Piece<M>| {
        let middle = convex::centroid(&polygons[piece.largest])?;
        Some(view.apply(before.isometry_at(middle)?.apply(middle)))
    };
    let mut placed: Vec<(&Piece<M>, Option<Point>)> = tied
        .into_iter()
        .map(|piece| (piece, shown(piece)))
        .collect();
    for axis in [1, 0] {
        let least = placed
            .iter()
            .filter_map(|(_, at)| at.map(|at| at[axis]))
            .fold(f64::INFINITY, f64::min);
        if least.is_finite() {
            placed.retain(|(_, at)| at.is_some_and(|at| at[axis] <= least + MIN_FEATURE));
        }
    }
    let (best, _) = placed.into_iter().min_by_key(|(piece, _)| piece.faces[0])?;
    convex::centroid(&polygons[best.largest])
}

/// A pattern's pieces as a step reports them
/// (`implementation-plans/fold-collapse-hold-still.md`): each piece as one
/// sheet point inside each of its faces, the piece its root is on — the one
/// held still — and the piece under the previous root's witness, which holds
/// still with no point.
#[derive(Debug, Clone, PartialEq)]
pub struct HeldPieces {
    pub pieces: Vec<Vec<Point>>,
    /// The piece held still, by index.
    pub held: usize,
    /// The piece the previous root is on, by index: `held` when the paper
    /// held is what an import with no point holds.
    pub root: usize,
}

/// The pieces of parts read after `previous` — their `faces` and `vertices`,
/// their `root`, and each face placed as `places` says, by position:
/// isometries, or poses in 3D — as a step reports them ([`HeldPieces`]).
/// None when their root, or the previous root's paper, is in no piece.
pub(crate) fn held_pieces<M: Motion>(
    previous: &State,
    faces: &[Face],
    vertices: &[Point],
    root: FaceId,
    places: &[M],
) -> Option<HeldPieces> {
    let before = Before::of(previous);
    let polygons = polygons(faces, vertices);
    let pieces = pieces(&before, &polygons, places);
    let root = faces.iter().position(|f| f.id == root)?;
    let witness = previous.face_witness(previous.root())?;
    let previous_root = face_under(&polygons, witness);
    let piece_of = |face: usize| pieces.iter().position(|piece| piece.faces.contains(&face));
    Some(HeldPieces {
        held: piece_of(root)?,
        root: piece_of(previous_root)?,
        pieces: pieces
            .iter()
            .map(|piece| {
                piece
                    .faces
                    .iter()
                    .filter_map(|&f| convex::centroid(&polygons[f]))
                    .collect()
            })
            .collect(),
    })
}
