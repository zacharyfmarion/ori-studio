//! A fold along a crease, set to a target angle (plan, "Changing a fold
//! that stands", and "Swap and Layers along a crease"): the crease it turns,
//! located in Π, the side that turns and the flap whose face on the crease
//! turns it.
//!
//! [`FoldParent::crease_fold_moving`] resolves such a fold to a turn of what
//! its [`CreaseMotion`] names; [`FoldParent::crease_fold`] to a turn of the
//! flap at its reference face, as every fold that stands did before the
//! side and the layers could be chosen. [`FoldParent::crease_flap`] answers
//! that flap alone. All of them read the crease and the flap here, so they
//! never disagree.

use oristudio_geometry::Line;

use crate::fold::Seed;
use crate::fold::closure::{self, MovingSide};
use crate::fold::layers::Layers;
use crate::fold::line::{self, Axis, Classified};
use crate::pattern::{Crease, VertexId};
use crate::refusal::{Flap, FoldRefusal, Side};

use super::super::refusal::{SpatialRefusal, SpatialRefused};
use super::parent::Parent;
use super::{FoldParent, Point, crease_through, internal, plane_at};

/// What a fold along a crease moves, as a fold along a line names it: a
/// sheet point on the side that turns and the layers that turn there (plan,
/// "Swap and Layers along a crease"). The crease the fold sets to its
/// target angle is the one the step names; what moves is the side and the
/// seed, which Swap and the Layers section choose.
#[derive(Debug, Clone, PartialEq)]
pub struct CreaseMotion {
    /// A sheet point on Π's paper on the side that turns. None: the seed's
    /// own point names the side, and failing that the reference face.
    pub moving: Option<Point>,
    /// What turns on that side, in Π, as a fold along a line's seed.
    pub seed: Seed,
}

impl CreaseMotion {
    /// The flap at `on` and its side: what a fold that stands turned before
    /// the side and the layers could be chosen, and what one stored then
    /// names (its `moving` and its seed are both `on`).
    pub fn flap_at(on: Point) -> CreaseMotion {
        CreaseMotion {
            moving: Some(on),
            seed: Seed::Flaps { at: vec![on] },
        }
    }

    /// The sheet point whose side of the crease turns: `moving`, else the
    /// seed's own point, else `on`.
    pub(super) fn side_point(&self, on: Point) -> Point {
        self.moving
            .or(match &self.seed {
                Seed::All => None,
                Seed::Depth { at, .. } => Some(*at),
                Seed::Flaps { at } => at.first().copied(),
            })
            .unwrap_or(on)
    }
}

/// The crease of a fold along a crease, located in Π, the plane of the face
/// at `on`.
pub(super) struct Located<'p> {
    /// The crease, by reference into the parent's parts.
    pub(super) crease: &'p Crease,
    /// The positions of the crease's faces.
    pub(super) faces: &'p [usize],
    /// The crease's line in Π's frame, through its faces in Π.
    pub(super) line: Line,
    /// The side of `line` the side point lies on: the side that turns.
    pub(super) side: Side,
    /// The position of the reference face.
    pub(super) reference: usize,
    /// The sheet point naming the side that turns ([`CreaseMotion`]).
    pub(super) side_point: Point,
    /// The position of the face holding `side_point`, in Π.
    pub(super) side_face: usize,
}

/// The crease whose sheet segment holds `at`, located in `layers`, the
/// layers of the plane of the face at `on`, with the side of it that
/// `side_point` lies on.
pub(super) fn locate<'p, L: Layers>(
    parent: &'p Parent<'_>,
    layers: &L,
    on: Point,
    at: Point,
    side_point: Point,
) -> Result<Located<'p>, SpatialRefused> {
    let parts = &*parent.parts;
    let reference = layers.face_named(on)?;
    let k = crease_through(parts, at).ok_or(SpatialRefusal::CreaseNotFound { point: at })?;
    let crease = &parts.creases[k];
    let faces = parent
        .topology
        .crease_faces
        .get(k)
        .ok_or_else(|| internal(format!("crease {} has no faces", crease.id)))?;
    // The crease's line in Π, through its faces in Π.
    let m = faces
        .iter()
        .copied()
        .find(|&f| layers.contains(f))
        .ok_or(FoldRefusal::NotInPlane { point: at })?;
    let iso = layers.isometries()[m];
    let [a, b] = crease
        .vertices
        .map(|v| iso.apply(parts.vertices[v.index()]));
    let line = Line::from_points(a, b)
        .ok_or_else(|| internal(format!("crease {} has no length", crease.id)))?;
    let side_face = if side_point == on {
        reference
    } else {
        layers.face_named(side_point)?
    };
    let side_image = layers.isometries()[side_face].apply(side_point);
    let side = Side::of_point(&line, side_image)
        .ok_or(FoldRefusal::SeedNotOnMovingSide { point: side_point })?;
    Ok(Located {
        crease,
        faces,
        line,
        side,
        reference,
        side_point,
        side_face,
    })
}

/// The flap a fold along a crease turns by its side point: the flap of Π's
/// moving side that holds the side point's face, rule (i)'s component,
/// which no direction or angle changes.
pub(super) struct Turning {
    /// The crease's line as Π's vertices classify against it.
    pub(super) classified: Classified,
    /// Π's moving side: its pieces and flaps.
    pub(super) side: MovingSide,
    /// The side point's flap, an index into `side.flaps`.
    pub(super) flap: usize,
}

impl Turning {
    /// The flap of the face at position `f`, if it has a piece.
    pub(super) fn flap_of(&self, f: usize) -> Option<usize> {
        self.side.flap_of.get(f).copied().flatten()
    }
}

/// The flap the fold along `located` turns by its side point, in `layers`.
pub(super) fn turning<L: Layers>(
    parent: &Parent<'_>,
    layers: &L,
    located: &Located<'_>,
) -> Result<Turning, SpatialRefused> {
    let images: Vec<Option<Point>> = (0..parent.parts.vertices.len())
        .map(|v| layers.vertex_image(VertexId(v as u32)))
        .collect();
    let classified = line::classify_in_plane(&images, Axis::new(&located.line, located.side))?;
    let side = closure::moving_side(layers, &classified)?;
    let flap = side
        .flap_of
        .get(located.side_face)
        .copied()
        .flatten()
        .ok_or(FoldRefusal::SeedNotOnMovingSide {
            point: located.side_point,
        })?;
    Ok(Turning {
        classified,
        side,
        flap,
    })
}

impl FoldParent<'_> {
    /// The flap a fold that stands turns (plan, "Changing a fold that
    /// stands"): along the crease whose sheet segment holds `at`, the flap of
    /// the face at `on`. Its faces are those of Π, the plane of that face, on
    /// that face's side of the crease's line, that rule (i) joins to it; no
    /// direction or angle changes them. [`FoldParent::crease_fold`] turns this
    /// flap, with what its closure takes along. Refused as `crease_fold`
    /// refuses a reference face or a crease that does not locate; whether the
    /// crease is a hinge of the flap is `crease_fold`'s to say.
    pub fn crease_flap(self, on: Point, at: Point) -> Result<Flap, SpatialRefused> {
        match self {
            FoldParent::Flat(state) => flap_on(&Parent::flat(state), state, on, at),
            FoldParent::Spatial(state) => {
                let (_, layers) = plane_at(state, on)?;
                flap_on(&Parent::spatial(state), &layers, on, at)
            }
        }
    }
}

/// [`FoldParent::crease_flap`] in `layers`, the layers of the plane of the
/// face at `on`.
fn flap_on<L: Layers>(
    parent: &Parent<'_>,
    layers: &L,
    on: Point,
    at: Point,
) -> Result<Flap, SpatialRefused> {
    let located = locate(parent, layers, on, at, on)?;
    let turning = turning(parent, layers, &located)?;
    turning
        .side
        .flaps
        .get(turning.flap)
        .cloned()
        .ok_or_else(|| internal(format!("flap {} is not among the flaps", turning.flap)))
}

#[cfg(test)]
mod tests {
    use oristudio_geometry::Line;

    use super::*;
    use crate::fold::PlainFold;
    use crate::pattern::{FaceId, Letter};
    use crate::sheet::Sheet;
    use crate::spatial::{Normalised, SpatialFold, Turn};
    use crate::state::State;
    use crate::view::{Direction, StartSide};

    fn x_eq(c: f64) -> Line {
        Line::new([1.0, 0.0], c).unwrap_or_else(|| unreachable!())
    }

    fn flap(parent: FoldParent<'_>, on: Point, at: Point) -> Vec<FaceId> {
        parent
            .crease_flap(on, at)
            .unwrap_or_else(|e| panic!("{on:?} at {at:?}: {e}"))
            .faces
    }

    /// The flap of the face at `on`, along a crease: on flat paper and on a
    /// 3D state alike, every face of the plane on that side of the crease's
    /// line that rule (i) joins to it, and only those; a point beside a
    /// crease or off the plane is refused as the fold that stands refuses
    /// it.
    #[test]
    fn the_flap_a_fold_that_stands_turns_is_the_one_at_its_reference_face() {
        let square =
            State::flat(Sheet::square(), StartSide::Front).unwrap_or_else(|e| panic!("{e}"));
        // The right quarter folded over at x = 0.75, then x = 0.5 creased:
        // the paper beyond x = 0.5 is one flap, the quarter's two layers
        // joined to it through the quarter's crease.
        let quarter = square
            .fold(&PlainFold::new(
                x_eq(0.75),
                Side::Positive,
                Direction::Valley,
            ))
            .unwrap_or_else(|e| panic!("{e}"))
            .state;
        let creased = quarter
            .precrease(&PlainFold::new(
                x_eq(0.5),
                Side::Positive,
                Direction::Valley,
            ))
            .unwrap_or_else(|e| panic!("{e}"))
            .state;
        let face = |state: &State, p: Point| state.face_at(p).unwrap_or_else(|| unreachable!());
        let beyond = [face(&creased, [0.6, 0.5]), face(&creased, [0.9, 0.5])];
        let mut expected = beyond.to_vec();
        expected.sort_unstable();
        let flat = FoldParent::Flat(&creased);
        assert_eq!(flap(flat, [0.6, 0.5], [0.5, 0.5]), expected);
        assert_eq!(flap(flat, [0.9, 0.5], [0.5, 0.5]), expected);
        // The other side of the same crease is the other flap.
        assert_eq!(
            flap(flat, [0.25, 0.5], [0.5, 0.5]),
            vec![face(&creased, [0.25, 0.5])]
        );
        // Along the quarter's crease, from inside the quarter: the quarter.
        assert_eq!(
            flap(flat, [0.9, 0.5], [0.75, 0.5]),
            vec![face(&creased, [0.9, 0.5])]
        );
        assert!(matches!(
            flat.crease_flap([0.6, 0.5], [0.3, 0.3])
                .map_err(|e| e.refusal),
            Err(SpatialRefusal::CreaseNotFound { .. })
        ));

        // On a 3D state: the paper beyond x = 0.5 raised to 90°, the flap of
        // a face in the raised paper's plane is read in that plane.
        let raise = SpatialFold::new(
            [0.6, 0.5],
            x_eq(0.5),
            Side::Positive,
            Letter::Valley,
            Turn::from_degrees(90.0).unwrap_or_else(|| unreachable!()),
        );
        let Ok(Normalised::Spatial(raised)) = FoldParent::Flat(&creased)
            .fold(&raise)
            .map(|folded| folded.state)
        else {
            panic!("not raised");
        };
        let raised_face = |p: Point| raised.face_at(p).unwrap_or_else(|| unreachable!());
        let mut lifted = vec![raised_face([0.6, 0.5]), raised_face([0.9, 0.5])];
        lifted.sort_unstable();
        let placed = FoldParent::Spatial(&raised);
        assert_eq!(flap(placed, [0.6, 0.5], [0.5, 0.5]), lifted);
        assert_eq!(
            flap(placed, [0.25, 0.5], [0.5, 0.5]),
            vec![raised_face([0.25, 0.5])]
        );
        assert_eq!(
            flap(placed, [0.9, 0.5], [0.75, 0.5]),
            vec![raised_face([0.9, 0.5])]
        );
    }
}
