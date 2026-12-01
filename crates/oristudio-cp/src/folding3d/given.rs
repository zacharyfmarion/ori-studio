//! A layer order given to a 3D figure rather than searched for.
//!
//! **Ori Studio native.** See [`crate::folding3d`]. Nothing here is ported, and
//! nothing ported calls it: it is reached only through
//! [`crate::folding3d::Fold3dSession::with_given_order`], its own entry point,
//! and Edit's own 3D fold and its search are untouched by it.
//!
//! The Fold workspace keeps its own layer order for every state it makes, and
//! when it sends a 3D state to Edit it sends that order with the creases
//! (`implementation-plans/fold-3d-folds.md`, "Downstream", "Send to Edit", D11
//! as amended): Edit's own search gave up on some states and returned paper
//! through paper on others that Fold's gate had accepted with its own order.
//! So Edit's figure of a send draws Fold's order, through the same seam
//! Fold's own 3D scene uses ([`Fold3dOrdering::given`] into
//! [`crate::folding3d::model::render_model`]).
//!
//! # How the order names faces
//!
//! Face ids are numbering: Edit traces its own faces from the creases it
//! holds, and the send can be moved on the way in (an import places a pattern
//! beside what is already there). So each face is named by a **witness**, an
//! interior point of the unfolded paper in the segments' coordinates, and each
//! pair as FOLD's `faceOrders` triple: `(f, g, s)`, `s = 1` when face `f`
//! lies on the side face `g`'s front faces, `-1` when it lies on `g`'s back
//! side. A side belongs to the paper, not to a frame, so the triple reads the
//! same whichever face Edit's placement starts from and whichever way a
//! plane's `up` points; it is turned into "above" here, against Edit's own
//! normals and up.
//!
//! Two witnesses may land in one of Edit's faces: Edit merges faces joined by
//! a crease that does not fold (a precrease, which a send hands over as an
//! auxiliary line), and paper one face of Edit holds is never ordered against
//! itself. Such a pair is left out. A witness in no face, a pair across two
//! planes, or two pairs that order one pair of Edit's faces both ways is a
//! [`GivenOrderError`]: the order does not describe these creases.
//!
//! # The sender's cells
//!
//! An order may come with the cells it was checked on
//! ([`Fold3dGivenOrder::cells`]), and the figure then stacks those rather
//! than tracing its own arrangement ([`given_figure`]). Fold's order holds a
//! side for every pair of faces whose paper overlaps, but not for paper that
//! only touches: a strip narrower than Fold's tolerance, which Edit's census
//! still counts. There Edit's own arrangement (`cell_index`) does not trace,
//! or traces a cell holding a pair the order leaves out
//! (`implementation-plans/fold-3d-folds.md`, "Send to Edit", As built), and
//! the figure would draw with no layer order though the sender had one. The
//! sender's cells stack every pair they hold.
//!
//! A cell is its faces, by witness, and its outline on the unfolded paper of
//! its first face, in the segments' coordinates: an outline a placement
//! cannot move, as a witness is one. Edit lifts it through its own placement
//! of that face into the face's plane. Witnesses of one cell that land in one
//! of Edit's faces are that face once, as for a pair. A cell naming a witness
//! that is not there, with no face or fewer than three points, or across two
//! planes is a [`GivenOrderError`]. An order without cells is drawn on Edit's
//! own, as every figure kept before them was.
//!
//! # What a figure keeps
//!
//! The figure keeps the order it was given, so a project file reopened folds
//! it with that order again. An order grows with the model, a witness per
//! face and a triple per ordered pair, so it is kept the way the flat
//! chosen-order record is (`apps/web/src/lib/layerOrder/layerOrderRecord.ts`):
//! one compact JSON string on the snapshot's wire ([`text`]), which a project
//! file that pretty-prints the figure writes on one line, within a budget,
//! [`GIVEN_ORDER_MAX_BYTES`]. An order past it is refused before anything is
//! measured ([`GivenOrderError::TooLarge`]): a figure that could not be saved
//! as it is shown is not made.

use std::collections::BTreeMap;

use serde::{Deserialize, Serialize};

use crate::checks_spatial::dot;
use crate::folding::HierarchyRelation;
use crate::folding3d::cells::{Cell, CellIndex};
use crate::folding3d::order::Fold3dOrdering;
use crate::folding3d::overlap::signed_area;
use crate::folding3d::placement::Placement3d;
use crate::folding3d::planes::PlaneIndex;
use crate::geometry::Point as PlanePoint;

type Point = [f64; 2];

/// One of the sender's cells (see the module docs): the witnesses of the
/// faces stacked in it, at least one, and its outline on the unfolded paper
/// of the first, in the segments' coordinates, at least three points.
pub type Fold3dGivenCell = (Vec<u32>, Vec<Point>);

/// The most a given order may be, as the compact JSON a figure keeps it in
/// ([`Fold3dGivenOrder::encoded_len`]): the flat chosen-order record's budget,
/// `LAYER_ORDER_RECORD_MAX_BYTES`, for the same reason. See the module docs.
pub const GIVEN_ORDER_MAX_BYTES: usize = 1024 * 1024;

/// A layer order given with the creases (see the module docs): FOLD
/// `faceOrders` over faces named by witnesses.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct Fold3dGivenOrder {
    /// One interior point of the unfolded paper per face named, in the
    /// coordinates of the segments folded.
    pub faces: Vec<Point>,
    /// `(f, g, s)` over `faces`: `s = 1` when `f` lies on the side `g`'s
    /// front faces, `-1` when it lies on `g`'s back side.
    pub orders: Vec<(u32, u32, i8)>,
    /// The cells the order was checked on, which the figure stacks in place
    /// of tracing its own (see the module docs); empty, it traces its own.
    /// Not written when empty, so an order without cells is the text it
    /// always was.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub cells: Vec<Fold3dGivenCell>,
}

impl Fold3dGivenOrder {
    /// The length in bytes of the order as a figure keeps it: its compact
    /// JSON, the string [`text`] writes. Counted, not written. serde_json
    /// writes these types without fail; were it ever to fail, the order could
    /// not be kept, and it counts as past every budget.
    pub fn encoded_len(&self) -> usize {
        struct Count(usize);
        impl std::io::Write for Count {
            fn write(&mut self, bytes: &[u8]) -> std::io::Result<usize> {
                self.0 += bytes.len();
                Ok(bytes.len())
            }
            fn flush(&mut self) -> std::io::Result<()> {
                Ok(())
            }
        }
        let mut count = Count(0);
        match serde_json::to_writer(&mut count, self) {
            Ok(()) => count.0,
            Err(_) => usize::MAX,
        }
    }
}

/// A snapshot's given order on the wire: one compact JSON string of
/// [`Fold3dGivenOrder`], never the nested arrays, so a project file that
/// pretty-prints the figure writes it on one line (see the module docs).
pub(crate) mod text {
    use serde::de::Error as _;
    use serde::ser::Error as _;
    use serde::{Deserialize, Deserializer, Serializer};

    use super::Fold3dGivenOrder;

    pub fn serialize<S: Serializer>(
        order: &Option<Fold3dGivenOrder>,
        serializer: S,
    ) -> Result<S::Ok, S::Error> {
        match order {
            Some(order) => {
                serializer.serialize_some(&serde_json::to_string(order).map_err(S::Error::custom)?)
            }
            None => serializer.serialize_none(),
        }
    }

    pub fn deserialize<'de, D: Deserializer<'de>>(
        deserializer: D,
    ) -> Result<Option<Fold3dGivenOrder>, D::Error> {
        Option::<String>::deserialize(deserializer)?
            .map(|text| serde_json::from_str(&text).map_err(D::Error::custom))
            .transpose()
    }
}

/// Why a given order does not describe the creases folded. Each is the
/// order's fault, or its sender's, never the paper's: the figure is not made.
#[derive(Debug, Clone, Copy, PartialEq)]
pub enum GivenOrderError {
    /// A witness lies in none of the figure's faces, or is not a number.
    NoFace { witness: usize, point: Point },
    /// A witness lies in two faces: the faces overlap on the sheet, which a
    /// placement never makes, so the witness is on an edge.
    TwoFaces { witness: usize },
    /// An order names a witness that is not there.
    UnknownWitness { order: usize, index: u32 },
    /// An order's sign is neither 1 nor -1.
    InvalidSign { order: usize, sign: i8 },
    /// An order pairs faces that lie in two planes, which no layer order
    /// relates.
    AcrossPlanes { order: usize },
    /// Two orders put one pair of the figure's faces both ways.
    Contradiction { faces: [usize; 2] },
    /// A cell names a witness that is not there.
    CellWitness { cell: usize, index: u32 },
    /// A cell has no face, or an outline of fewer than three points or a
    /// point that is not a number.
    CellShape { cell: usize },
    /// A cell holds faces that lie in two planes.
    CellAcrossPlanes { cell: usize },
    /// The order is too large for the figure to keep: its compact JSON is
    /// `bytes` long, past `budget` ([`GIVEN_ORDER_MAX_BYTES`]).
    TooLarge { bytes: usize, budget: usize },
}

impl std::fmt::Display for GivenOrderError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            Self::NoFace { witness, point } => {
                write!(f, "witness {witness} at {point:?} lies in no face")
            }
            Self::TwoFaces { witness } => write!(f, "witness {witness} lies in two faces"),
            Self::UnknownWitness { order, index } => {
                write!(f, "order {order} names witness {index}, which is not given")
            }
            Self::InvalidSign { order, sign } => {
                write!(f, "order {order} has the sign {sign}, not 1 or -1")
            }
            Self::AcrossPlanes { order } => {
                write!(f, "order {order} pairs faces in two planes")
            }
            Self::Contradiction { faces } => {
                write!(
                    f,
                    "faces {} and {} are ordered both ways",
                    faces[0], faces[1]
                )
            }
            Self::CellWitness { cell, index } => {
                write!(f, "cell {cell} names witness {index}, which is not given")
            }
            Self::CellShape { cell } => {
                write!(f, "cell {cell} has no face or no outline")
            }
            Self::CellAcrossPlanes { cell } => {
                write!(f, "cell {cell} holds faces in two planes")
            }
            Self::TooLarge { bytes, budget } => {
                write!(
                    f,
                    "the order is {bytes} bytes, past the {budget} a figure keeps"
                )
            }
        }
    }
}

impl std::error::Error for GivenOrderError {}

/// The given order as an ordering of `placement`'s faces (see the module
/// docs): every pair of distinct faces it names, "above" relative to each
/// plane's `up`, in ascending face pairs.
pub fn given_ordering(
    placement: &Placement3d,
    index: &PlaneIndex,
    given: &Fold3dGivenOrder,
) -> Result<Fold3dOrdering, GivenOrderError> {
    let located = locate(placement, &given.faces)?;
    ordering_of(placement, index, given, &located)
}

/// The given order as an ordering of `placement`'s faces
/// ([`given_ordering`]), and its cells as `placement`'s, when it has any
/// (see the module docs): the cells the figure stacks in place of its own
/// arrangement. None when the order came without cells.
pub fn given_figure(
    placement: &Placement3d,
    index: &PlaneIndex,
    given: &Fold3dGivenOrder,
) -> Result<(Fold3dOrdering, Option<CellIndex>), GivenOrderError> {
    let located = locate(placement, &given.faces)?;
    let ordering = ordering_of(placement, index, given, &located)?;
    if given.cells.is_empty() {
        return Ok((ordering, None));
    }
    let cells = given
        .cells
        .iter()
        .enumerate()
        .map(|(cell, (faces, ring))| given_cell(placement, index, &located, cell, faces, ring))
        .collect::<Result<Vec<Cell>, GivenOrderError>>()?;
    // `render_model` reads the cells alone; the subfaces are the ordering
    // search's, and no search runs on a given order.
    let cells = CellIndex {
        cells,
        subfaces: Vec::new(),
        subface_plane: Vec::new(),
        groups: 0,
        components: 0,
        cells_below_bar: 0,
    };
    Ok((ordering, Some(cells)))
}

/// One of the sender's cells as one of `placement`'s: its faces as the
/// figure's, once each and ascending, and its outline lifted through the
/// figure's placement of its first face into that face's plane.
fn given_cell(
    placement: &Placement3d,
    index: &PlaneIndex,
    located: &[usize],
    cell: usize,
    witnesses: &[u32],
    outline: &[Point],
) -> Result<Cell, GivenOrderError> {
    let mut faces = witnesses
        .iter()
        .map(|&w| {
            located
                .get(w as usize)
                .copied()
                .ok_or(GivenOrderError::CellWitness { cell, index: w })
        })
        .collect::<Result<Vec<usize>, GivenOrderError>>()?;
    let first = faces.first().copied();
    let finite = outline.iter().flatten().all(|c| c.is_finite());
    let (Some(first), true, true) = (first, outline.len() >= 3, finite) else {
        return Err(GivenOrderError::CellShape { cell });
    };
    let plane = index.plane_of[first];
    if faces.iter().any(|&face| index.plane_of[face] != plane) {
        return Err(GivenOrderError::CellAcrossPlanes { cell });
    }
    faces.sort_unstable();
    faces.dedup();
    let frame = &index.planes[plane];
    let placed = &placement.face_transforms[first];
    let ring: Vec<PlanePoint> = outline
        .iter()
        .map(|&[x, y]| {
            let p = placed.apply([x, y, 0.0]);
            let d = [
                p[0] - frame.origin[0],
                p[1] - frame.origin[1],
                p[2] - frame.origin[2],
            ];
            PlanePoint::new(dot(d, frame.u), dot(d, frame.v))
        })
        .collect();
    Ok(Cell {
        plane,
        area: signed_area(&ring).abs(),
        ring,
        faces,
    })
}

/// [`given_ordering`] over witnesses already located.
fn ordering_of(
    placement: &Placement3d,
    index: &PlaneIndex,
    given: &Fold3dGivenOrder,
    located: &[usize],
) -> Result<Fold3dOrdering, GivenOrderError> {
    let mut above: BTreeMap<(usize, usize), bool> = BTreeMap::new();
    for (order, &(f, g, sign)) in given.orders.iter().enumerate() {
        let face = |index: u32| {
            located
                .get(index as usize)
                .copied()
                .ok_or(GivenOrderError::UnknownWitness { order, index })
        };
        let (ef, eg) = (face(f)?, face(g)?);
        let f_on_g_front = match sign {
            1 => true,
            -1 => false,
            _ => return Err(GivenOrderError::InvalidSign { order, sign }),
        };
        if ef == eg {
            continue;
        }
        let plane = index.plane_of[eg];
        if index.plane_of[ef] != plane {
            return Err(GivenOrderError::AcrossPlanes { order });
        }
        // `g`'s front side is the side above it exactly when its front looks
        // along the plane's up (FOLD's rule; `Fold3dPlaneSummary::up`).
        let g_looks_up = dot(placement.face_normals[eg], index.planes[plane].up) > 0.0;
        let f_above = f_on_g_front == g_looks_up;
        let key = (ef.min(eg), ef.max(eg));
        let lo_above = if ef < eg { f_above } else { !f_above };
        if let Some(&held) = above.get(&key)
            && held != lo_above
        {
            return Err(GivenOrderError::Contradiction {
                faces: [key.0, key.1],
            });
        }
        above.insert(key, lo_above);
    }
    let relations = above
        .into_iter()
        .map(|((lo, hi), lo_above)| {
            let (upper_face, lower_face) = if lo_above { (lo, hi) } else { (hi, lo) };
            HierarchyRelation {
                upper_face,
                lower_face,
            }
        })
        .collect();
    Ok(Fold3dOrdering::given(relations))
}

/// The face each witness lies in, by the even-odd rule on the unfolded
/// rings, with a bounding-box test first.
fn locate(placement: &Placement3d, witnesses: &[Point]) -> Result<Vec<usize>, GivenOrderError> {
    let rings: Vec<Vec<Point>> = placement
        .rings
        .iter()
        .map(|ring| {
            ring.iter()
                .map(|&v| [placement.points[v].x, placement.points[v].y])
                .collect()
        })
        .collect();
    locate_in(&rings, witnesses)
}

/// [`locate`] over the unfolded rings themselves.
fn locate_in(rings: &[Vec<Point>], witnesses: &[Point]) -> Result<Vec<usize>, GivenOrderError> {
    let boxes: Vec<[f64; 4]> = rings.iter().map(|ring| bounding_box(ring)).collect();
    witnesses
        .iter()
        .enumerate()
        .map(|(witness, &point)| {
            if !point.iter().all(|c| c.is_finite()) {
                return Err(GivenOrderError::NoFace { witness, point });
            }
            let mut found = None;
            for (face, ring) in rings.iter().enumerate() {
                let [x0, y0, x1, y1] = boxes[face];
                if point[0] < x0 || point[0] > x1 || point[1] < y0 || point[1] > y1 {
                    continue;
                }
                if inside(ring, point) {
                    if found.is_some() {
                        return Err(GivenOrderError::TwoFaces { witness });
                    }
                    found = Some(face);
                }
            }
            found.ok_or(GivenOrderError::NoFace { witness, point })
        })
        .collect()
}

fn bounding_box(ring: &[Point]) -> [f64; 4] {
    ring.iter().fold(
        [f64::INFINITY, f64::INFINITY, -f64::INFINITY, -f64::INFINITY],
        |[x0, y0, x1, y1], p| [x0.min(p[0]), y0.min(p[1]), x1.max(p[0]), y1.max(p[1])],
    )
}

/// Whether `p` lies inside `ring`, by the even-odd rule: a ray along +x
/// crosses the ring's edges an odd number of times.
fn inside(ring: &[Point], p: Point) -> bool {
    let mut odd = false;
    let n = ring.len();
    for i in 0..n {
        let (a, b) = (ring[i], ring[(i + 1) % n]);
        if (a[1] > p[1]) != (b[1] > p[1]) {
            let x = a[0] + (p[1] - a[1]) / (b[1] - a[1]) * (b[0] - a[0]);
            if p[0] < x {
                odd = !odd;
            }
        }
    }
    odd
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_even_odd_rule_finds_points_inside_a_non_convex_ring() {
        // An L: the unit square with its upper-right quarter cut away.
        let ring = [
            [0.0, 0.0],
            [1.0, 0.0],
            [1.0, 0.5],
            [0.5, 0.5],
            [0.5, 1.0],
            [0.0, 1.0],
        ];
        assert!(inside(&ring, [0.25, 0.25]));
        assert!(inside(&ring, [0.75, 0.25]));
        assert!(inside(&ring, [0.25, 0.75]));
        assert!(!inside(&ring, [0.75, 0.75]));
        assert!(!inside(&ring, [1.5, 0.25]));
        assert_eq!(bounding_box(&ring), [0.0, 0.0, 1.0, 1.0]);
    }

    /// Each witness is found in the one face it lies in; a witness in two
    /// faces (rings that overlap, which a placement never makes) or in none
    /// is refused, naming it.
    #[test]
    fn a_witness_lies_in_exactly_one_face() {
        let square = |x0: f64, y0: f64| {
            vec![
                [x0, y0],
                [x0 + 1.0, y0],
                [x0 + 1.0, y0 + 1.0],
                [x0, y0 + 1.0],
            ]
        };
        let side_by_side = [square(0.0, 0.0), square(1.0, 0.0)];
        assert_eq!(
            locate_in(&side_by_side, &[[0.5, 0.5], [1.5, 0.5], [0.25, 0.75]]),
            Ok(vec![0, 1, 0])
        );
        assert_eq!(
            locate_in(&side_by_side, &[[0.5, 0.5], [3.0, 0.5]]),
            Err(GivenOrderError::NoFace {
                witness: 1,
                point: [3.0, 0.5]
            })
        );
        let overlapping = [square(0.0, 0.0), square(0.5, 0.0)];
        assert_eq!(
            locate_in(&overlapping, &[[0.25, 0.5], [0.75, 0.5]]),
            Err(GivenOrderError::TwoFaces { witness: 1 })
        );
    }

    /// The budget counts the order's compact JSON, the string a snapshot
    /// carries, byte for byte.
    #[test]
    fn the_encoded_length_is_the_kept_strings() {
        let mut order = Fold3dGivenOrder {
            faces: vec![[-133.333_333_333_333_34, 0.1], [2.0, 1e-7]],
            orders: vec![(0, 1, 1), (1, 0, -1)],
            cells: Vec::new(),
        };
        let text = serde_json::to_string(&order).unwrap_or_else(|e| panic!("{e}"));
        assert_eq!(order.encoded_len(), text.len());
        assert!(!text.contains(char::is_whitespace), "{text}");
        // An order without cells is the text it always was; one with them
        // carries them, and both read back.
        assert_eq!(
            text,
            r#"{"faces":[[-133.33333333333334,0.1],[2.0,1e-7]],"orders":[[0,1,1],[1,0,-1]]}"#
        );
        order.cells = vec![(vec![0, 1], vec![[0.0, 0.0], [1.0, 0.0], [0.5, 0.5]])];
        let with_cells = serde_json::to_string(&order).unwrap_or_else(|e| panic!("{e}"));
        assert_eq!(order.encoded_len(), with_cells.len());
        assert!(
            with_cells.ends_with(r#""cells":[[[0,1],[[0.0,0.0],[1.0,0.0],[0.5,0.5]]]]}"#),
            "{with_cells}"
        );
        for written in [text, with_cells] {
            let read: Fold3dGivenOrder =
                serde_json::from_str(&written).unwrap_or_else(|e| panic!("{e}"));
            assert_eq!(serde_json::to_string(&read).ok(), Some(written));
        }
    }

    /// Fake placements are not constructable outside the placement module,
    /// so the cell checks are run on [`given_cell`]'s inputs through a real
    /// one in `tests/folding3d_given_order.rs`; here, the shape errors name
    /// their cell before any geometry is read.
    #[test]
    fn a_cell_without_faces_or_outline_is_refused_by_its_number() {
        let errors = [
            GivenOrderError::CellShape { cell: 2 },
            GivenOrderError::CellWitness { cell: 0, index: 7 },
            GivenOrderError::CellAcrossPlanes { cell: 1 },
        ];
        let said: Vec<String> = errors.iter().map(ToString::to_string).collect();
        assert_eq!(
            said,
            [
                "cell 2 has no face or no outline",
                "cell 0 names witness 7, which is not given",
                "cell 1 holds faces in two planes",
            ]
        );
    }
}
