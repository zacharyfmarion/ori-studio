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

use oristudio_geometry::convex;

use super::placement::Placement;
use super::{HeldPoint, face_under};
use crate::isometry::Isometry;
use crate::numerics::{MIN_FEATURE, TOL};
use crate::state::{Geometry, State, StateParts, sheet_checks};

type Point = [f64; 2];

/// Two motions are one within this, entry by entry (see the module docs).
const SAME_MOTION: f64 = MIN_FEATURE / 4.0;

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

    /// The isometry of the one face that holds `p` by more than the
    /// tolerance; None on a crease, or off the paper.
    fn isometry_at(&self, p: Point) -> Option<Isometry> {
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
        if hits.next().is_some() {
            return None;
        }
        self.state.geometry().isometries.get(first).copied()
    }
}

/// A piece of the paper that moves as one (see the module docs).
#[derive(Debug, Clone)]
pub(crate) struct Piece {
    /// Its faces, by position, in order.
    pub(crate) faces: Vec<usize>,
    /// Its share of the sheet.
    pub(crate) area: f64,
    /// Its largest face, by position: the first of the largest.
    pub(crate) largest: usize,
    largest_area: f64,
    /// How it moved: the previous state's model frame to the pattern's.
    motion: Isometry,
}

/// Each face's polygon, by position, in sheet coordinates.
fn polygons(parts: &StateParts) -> Vec<Vec<Point>> {
    parts
        .faces
        .iter()
        .map(|f| f.ring.iter().map(|v| parts.vertices[v.index()]).collect())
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
    let polygons = polygons(parts);
    let p = match held {
        HeldPoint::Input(p) => placement.to_sheet(p),
        HeldPoint::Sheet(p) => p,
        HeldPoint::MostPaper => most_paper(&before, parts, &polygons)?,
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
/// `polygons` and have `isometries` by position (see the module docs). A
/// face whose middle no face of the previous state holds — none does, for
/// parts derived from it — is in none.
fn pieces(before: &Before, polygons: &[Vec<Point>], isometries: &[Isometry]) -> Vec<Piece> {
    let mut pieces: Vec<Piece> = Vec::new();
    for (f, ring) in polygons.iter().enumerate() {
        let Some(t) = isometries.get(f) else {
            continue;
        };
        let Some(was) = convex::centroid(ring).and_then(|middle| before.isometry_at(middle)) else {
            continue;
        };
        let motion = t.after(&was.inverse());
        let area = convex::signed_area(ring).abs();
        match pieces
            .iter_mut()
            .find(|piece| same_motion(&piece.motion, &motion))
        {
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

fn same_motion(a: &Isometry, b: &Isometry) -> bool {
    a.0.iter()
        .zip(b.0)
        .all(|(x, y)| (x - y).abs() <= SAME_MOTION)
}

/// The point whose paper holding still leaves the most of the sheet where
/// the previous state has it (see the module docs), in parts read after it
/// with the previous root continued, whose faces are `polygons`. None when
/// the parts do not derive.
fn most_paper(before: &Before, parts: &StateParts, polygons: &[Vec<Point>]) -> Option<Point> {
    let (topology, root) = sheet_checks(parts).ok()?;
    let geometry = Geometry::derive(parts, &topology, root, TOL).ok()?;
    let pieces = pieces(before, polygons, &geometry.isometries);
    let most = pieces.iter().map(|piece| piece.area).fold(0.0, f64::max);
    let mut tied: Vec<&Piece> = pieces
        .iter()
        .filter(|piece| piece.area >= most - SAME_AREA)
        .collect();
    if tied.iter().any(|piece| piece.faces.contains(&root)) {
        tied.retain(|piece| piece.faces.contains(&root));
    }
    // Where the previous state shows a piece: the middle of its largest face.
    let view = before.state.view().transform();
    let shown = |piece: &Piece| {
        let middle = convex::centroid(&polygons[piece.largest])?;
        Some(view.apply(before.isometry_at(middle)?.apply(middle)))
    };
    let mut placed: Vec<(&Piece, Option<Point>)> = tied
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

/// The pieces of parts read after `previous`, with their faces' isometries
/// by position, as a step reports them ([`HeldPieces`]). None when their
/// root, or the previous root's paper, is in no piece.
pub(crate) fn held_pieces(
    previous: &State,
    parts: &StateParts,
    isometries: &[Isometry],
) -> Option<HeldPieces> {
    let before = Before::of(previous);
    let polygons = polygons(parts);
    let pieces = pieces(&before, &polygons, isometries);
    let root = parts.faces.iter().position(|f| f.id == parts.root)?;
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
