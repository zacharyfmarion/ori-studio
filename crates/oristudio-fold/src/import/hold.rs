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
//! order: what an import derives first, and cheaply. How the layers of the
//! paper that moved as one lie is [`super::keep`]'s.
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

#[cfg(feature = "kernel")]
use super::ImportedSpatial;
use super::placement::Placement;
use super::{HeldPoint, face_under};
use crate::isometry::Isometry;
use crate::numerics::{MIN_FEATURE, TOL};
use crate::pattern::{Face, FaceId};
use crate::reversal::StateRef;
#[cfg(feature = "kernel")]
use crate::spatial::Pose;
use crate::state::{Geometry, State, StateParts, sheet_checks};

type Point = [f64; 2];

/// Two motions are one within this, entry by entry (see the module docs).
const SAME_MOTION: f64 = MIN_FEATURE / 4.0;

/// A face's place, and how it moved to it from where the previous state has
/// its paper (see the module docs): an isometry of the table, or a pose in 3D.
pub(crate) trait Motion: Copy {
    /// Where `state` has its face at position `face`. A 3D state has no
    /// isometry for one.
    fn of(state: StateRef<'_>, face: usize) -> Option<Self>;

    /// The motion that takes the paper from `was`, the previous state's
    /// place for it, to this place.
    fn since(&self, was: &Self) -> Self;

    /// Whether two motions are one: entry by entry within [`SAME_MOTION`].
    fn same(&self, other: &Self) -> bool;
}

impl Motion for Isometry {
    fn of(state: StateRef<'_>, face: usize) -> Option<Isometry> {
        match state {
            StateRef::Flat(state) => state.geometry().isometries.get(face).copied(),
            #[cfg(feature = "kernel")]
            StateRef::Spatial(_) => None,
        }
    }

    fn since(&self, was: &Isometry) -> Isometry {
        self.after(&was.inverse())
    }

    fn same(&self, other: &Isometry) -> bool {
        within(self.0.iter(), other.0.iter())
    }
}

#[cfg(feature = "kernel")]
impl Motion for Pose {
    fn of(state: StateRef<'_>, face: usize) -> Option<Pose> {
        match state {
            StateRef::Flat(_) => Isometry::of(state, face).map(|place| Pose::embed(&place)),
            StateRef::Spatial(state) => state.poses().get(face).copied(),
        }
    }

    fn since(&self, was: &Pose) -> Pose {
        self.compose(&was.inverse())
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

/// Faces on the sheet, read once to find the one under each of many points,
/// by [`State::face_at`]'s rule: a state's, for every face of a pattern read
/// after it.
pub(super) struct SheetFaces {
    polygons: Vec<Vec<Point>>,
    boxes: Vec<[f64; 4]>,
}

impl SheetFaces {
    pub(super) fn of(faces: &[Face], vertices: &[Point]) -> SheetFaces {
        let polygons = polygons(faces, vertices);
        let boxes = polygons
            .iter()
            .map(|ring| convex::bounding_box(ring))
            .collect();
        SheetFaces { polygons, boxes }
    }

    /// The middle of each face, by position.
    pub(super) fn middles(&self) -> impl Iterator<Item = Option<Point>> + '_ {
        self.polygons.iter().map(|ring| convex::centroid(ring))
    }

    /// The one face, by position, that holds `p` by more than the tolerance;
    /// None on a crease, or off the paper.
    pub(super) fn at(&self, p: Point) -> Option<usize> {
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
}

/// The previous state's paper, face by face: where each face is on the sheet
/// and where the state has it.
struct Before<'a> {
    state: &'a State,
    faces: SheetFaces,
}

impl<'a> Before<'a> {
    fn of(state: &'a State) -> Before<'a> {
        Before {
            state,
            faces: SheetFaces::of(state.faces(), state.vertices()),
        }
    }

    /// Where the state has the paper at `p`: the place of the one face
    /// [`SheetFaces::at`] finds there.
    fn place_at<M: Motion>(&self, p: Point) -> Option<M> {
        M::of(self.state.into(), self.faces.at(p)?)
    }

    fn isometry_at(&self, p: Point) -> Option<Isometry> {
        self.place_at(p)
    }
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
        let Some(was) = convex::centroid(ring).and_then(|middle| before.place_at(middle)) else {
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
