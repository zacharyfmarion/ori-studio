//! Anchors: how a stored step names paper (plan D6). A sheet point names one
//! point of the paper; a [`SheetSegment`] names a straight piece of it by its
//! two end points — an edge or a crease, or any segment of the paper that no
//! folded crease bends.
//!
//! Anchors survive replay where face and vertex ids do not: folding only adds
//! creases, so every later face is a subset of an earlier one and a sheet point
//! keeps naming the same paper while the faces around it are split and
//! renumbered (research §10). This module resolves them in a state's model
//! frame, boundaries included: a vertex or a point on a crease lies on several
//! faces, whose isometries agree there within the residual the gate allows.
//!
//! A segment resolves while the paper along it is one rigid piece. One face
//! holds it, or the faces it crosses meet across flat creases (a precrease
//! made after the segment was picked splits it, and moves nothing) or along
//! it (a segment on a hinge, which both faces map alike). A folded crease
//! across it bends it, and it names no line.
//!
//! The other way round, [`State::anchor_at`], [`State::anchors_along`] and
//! [`State::anchor_beside`] name a point, a line and a side of the model frame
//! by the paper there: how a fold worked out in the model is stored.

use oristudio_geometry::{Line, convex};
use serde::{Deserialize, Serialize};

use crate::fold::layers::Layers;
use crate::fold::line::Axis;
use crate::fold::section::clip_line;
use crate::numerics::{MIN_FEATURE, TOL};
use crate::pattern::FaceId;
use crate::refusal::Side;
use crate::state::State;

type Point = [f64; 2];

/// A straight piece of paper named by its end points in sheet coordinates.
#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize)]
pub struct SheetSegment {
    pub a: Point,
    pub b: Point,
}

impl SheetSegment {
    pub fn new(a: Point, b: Point) -> SheetSegment {
        SheetSegment { a, b }
    }

    pub fn length(&self) -> f64 {
        (self.b[0] - self.a[0]).hypot(self.b[1] - self.a[1])
    }

    pub fn midpoint(&self) -> Point {
        [(self.a[0] + self.b[0]) / 2.0, (self.a[1] + self.b[1]) / 2.0]
    }

    /// The point a fraction `u` of the way from `a` to `b`.
    pub fn at(&self, u: f64) -> Point {
        [
            self.a[0] + u * (self.b[0] - self.a[0]),
            self.a[1] + u * (self.b[1] - self.a[1]),
        ]
    }
}

impl State {
    /// The faces whose sheet polygons hold `p`, boundary included (within
    /// the tolerance), in id order: one inside a face, two on a crease, every
    /// face around a vertex; none off the paper.
    pub fn faces_holding(&self, p: Point) -> Vec<FaceId> {
        self.holding_positions(p)
            .into_iter()
            .map(|f| self.faces()[f].id)
            .collect()
    }

    /// The model-frame image of a sheet point anywhere on the paper: inside a
    /// face, on a crease or at a vertex.
    pub fn resolve_point(&self, p: Point) -> Option<Point> {
        Layers::resolve(self, p)
    }

    /// The faces holding the segment, in id order (see the module docs): one
    /// for a segment inside a face or along a raw edge, two along a crease,
    /// every face it crosses across flat creases; none when a folded crease
    /// bends it.
    pub fn faces_holding_segment(&self, segment: &SheetSegment) -> Vec<FaceId> {
        self.segment_positions(segment)
            .into_iter()
            .map(|f| self.faces()[f].id)
            .collect()
    }

    /// The model-frame line the segment's image lies on. None when the
    /// segment is shorter than the minimum feature (its direction would be
    /// set by rounding) or a folded crease bends it (see the module docs).
    pub fn resolve_segment(&self, segment: &SheetSegment) -> Option<Line> {
        resolve_segment_in(self, segment)
    }

    /// A sheet point whose image is `at`: on the layer the viewer sees there,
    /// or where creases meet on any layer that has them. None off the paper.
    pub fn anchor_at(&self, at: Point) -> Option<Point> {
        if let Some((_, seen)) = self.top_visible_at(at) {
            return Some(seen);
        }
        let geometry = self.geometry();
        let holding = geometry.images.iter().position(|image| holds(image, at))?;
        Some(geometry.isometries[holding].inverse().apply(at))
    }

    /// The ends of the longest stretch of `line` across one face, on the
    /// sheet: a segment of the paper whose image lies on it. None where no
    /// paper is on the line for the minimum feature.
    pub fn anchors_along(&self, line: &Line) -> Option<SheetSegment> {
        let geometry = self.geometry();
        let (from, along) = (line.point_at(0.0), line.direction());
        let longest = |margin: f64| {
            let stretch = |face: usize| {
                let [lo, hi] = clip_line(&geometry.images[face], from, along, margin)?;
                (hi - lo >= MIN_FEATURE).then_some((hi - lo, face, [lo, hi]))
            };
            (0..geometry.images.len())
                .filter_map(stretch)
                .max_by(|a, b| a.0.total_cmp(&b.0).then(b.1.cmp(&a.1)))
        };
        let (_, face, ends) = longest(0.0).or_else(|| {
            // Rounding can put a line along an edge just past it. A face that
            // is widened for that goes on past its corners too: well within them
            // is its paper.
            let (long, face, [lo, hi]) = longest(TOL / 2.0)?;
            Some((long, face, [lo + long / 10.0, hi - long / 10.0]))
        })?;
        let to_sheet = geometry.isometries[face].inverse();
        let [a, b] = ends.map(|t| to_sheet.apply(line.point_at(t)));
        Some(SheetSegment::new(a, b))
    }

    /// A sheet point whose image is well on one side of `line`: the middle of
    /// the largest piece of a face there. None when no paper is.
    pub fn anchor_beside(&self, line: &Line, side: Side) -> Option<Point> {
        let geometry = self.geometry();
        let (_, face, piece) = geometry
            .images
            .iter()
            .map(|image| beyond(image, line, side))
            .enumerate()
            .filter(|(_, piece)| piece.len() > 2)
            .map(|(face, piece)| (convex::signed_area(&piece), face, piece))
            .max_by(|a, b| a.0.total_cmp(&b.0).then(b.1.cmp(&a.1)))?;
        let to_sheet = geometry.isometries[face].inverse();
        Some(to_sheet.apply(convex::centroid(&piece)?))
    }

    /// Positions of the faces holding `p`.
    pub(crate) fn holding_positions(&self, p: Point) -> Vec<usize> {
        Layers::holding(self, p)
    }

    /// Positions of the faces holding `segment` as one rigid piece of paper
    /// ([`segment_positions_in`]).
    pub(crate) fn segment_positions(&self, segment: &SheetSegment) -> Vec<usize> {
        segment_positions_in(self, segment)
    }
}

/// The part of a convex polygon on one side of a line; empty when it has none.
pub(crate) fn beyond(polygon: &[Point], line: &Line, side: Side) -> Vec<Point> {
    let plane = Axis::new(line, side).moving_half_plane();
    plane.map_or_else(Vec::new, |plane| convex::split(polygon, &plane, TOL).inside)
}

/// [`State::resolve_segment`] on `layers`' paper, in their frame: on one
/// plane of a 3D state, its paper alone (`crate::spatial`).
pub(crate) fn resolve_segment_in<L: Layers>(layers: &L, segment: &SheetSegment) -> Option<Line> {
    if segment.length() < MIN_FEATURE {
        return None;
    }
    let f = *segment_positions_in(layers, segment).first()?;
    let t = layers.isometries()[f];
    Line::from_points(t.apply(segment.a), t.apply(segment.b))
}

/// Positions of the faces of `layers` holding `segment` as one rigid piece
/// of paper: those holding both of its ends, or else every face holding a
/// piece of it longer than the tolerance, when they all map its line alike.
/// Empty when an end is off their paper or the faces disagree (a folded
/// crease bends it).
pub(crate) fn segment_positions_in<L: Layers>(layers: &L, segment: &SheetSegment) -> Vec<usize> {
    let polygons: Vec<Vec<Point>> = (0..layers.faces().len())
        .map(|f| layers.sheet_polygon(f))
        .collect();
    let whole: Vec<usize> = (0..polygons.len())
        .filter(|&f| {
            layers.contains(f) && holds(&polygons[f], segment.a) && holds(&polygons[f], segment.b)
        })
        .collect();
    if !whole.is_empty() {
        return whole;
    }
    // The sheet is convex, so with both ends on it the faces it crosses
    // cover the segment.
    if layers.holding(segment.a).is_empty() || layers.holding(segment.b).is_empty() {
        return Vec::new();
    }
    let inside = |f: usize| convex::segment_length_inside(segment.a, segment.b, &polygons[f], -TOL);
    let pieces: Vec<usize> = (0..polygons.len())
        .filter(|&f| layers.contains(f) && inside(f) > TOL)
        .collect();
    // Layers holding part of the paper (one plane of a 3D state) need not
    // be convex: between its ends the segment may cross paper they do not
    // hold, which no line of theirs names.
    let partial = (0..polygons.len()).any(|f| !layers.contains(f));
    if partial {
        let covered: f64 = pieces.iter().map(|&f| inside(f)).sum();
        if covered < segment.length() - TOL {
            return Vec::new();
        }
    }
    // Two isometries that agree at both ends agree along the whole line.
    let isometries = layers.isometries();
    let rigid = pieces.split_first().is_some_and(|(&first, rest)| {
        rest.iter()
            .all(|&f| isometries[f].distance_on(&isometries[first], [segment.a, segment.b]) <= TOL)
    });
    if rigid { pieces } else { Vec::new() }
}

/// Whether a counter-clockwise convex polygon holds `p`, its boundary
/// included within the tolerance.
pub(crate) fn holds(polygon: &[Point], p: Point) -> bool {
    convex::boxes_overlap(
        &convex::bounding_box(polygon),
        &[p[0], p[1], p[0], p[1]],
        TOL,
    ) && convex::contains_point(polygon, p, -TOL)
}

#[cfg(test)]
mod tests {
    use std::f64::consts::FRAC_PI_8;

    use super::*;
    use crate::fold::PlainFold;
    use crate::refusal::Side;
    use crate::sheet::Sheet;
    use crate::view::{Direction, StartSide};

    fn line(n: Point, d: f64) -> Line {
        Line::new(n, d).unwrap_or_else(|| unreachable!())
    }

    fn square() -> State {
        State::flat(Sheet::square(), StartSide::Front).unwrap_or_else(|e| panic!("{e}"))
    }

    /// The square folded in half, the right half over the left.
    fn book() -> State {
        let op = PlainFold::new(line([1.0, 0.0], 0.5), Side::Positive, Direction::Valley);
        square().fold(&op).unwrap_or_else(|e| panic!("{e}")).state
    }

    #[test]
    fn points_resolve_inside_on_creases_and_at_vertices() {
        let s = book();
        let close = |a: Option<Point>, b: Point| {
            a.is_some_and(|a| (a[0] - b[0]).abs() < 1e-12 && (a[1] - b[1]).abs() < 1e-12)
        };
        // Inside the moved half, on the bend, and at a stacked corner.
        assert!(close(s.resolve_point([0.75, 0.25]), [0.25, 0.25]));
        assert_eq!(s.faces_holding([0.5, 0.3]).len(), 2);
        assert!(close(s.resolve_point([0.5, 0.3]), [0.5, 0.3]));
        assert!(close(s.resolve_point([1.0, 0.0]), [0.0, 0.0]));
        assert_eq!(s.faces_holding([1.0, 0.0]).len(), 1);
        assert_eq!(s.faces_holding([0.5, 0.0]).len(), 2);
        // Off the paper.
        assert!(s.resolve_point([1.1, 0.5]).is_none());
        assert!(s.faces_holding([1.0 + 1e-3, 0.5]).is_empty());
        assert!(!s.faces_holding([1.0 + 1e-7, 0.5]).is_empty());
    }

    #[test]
    fn segments_resolve_on_a_face_or_a_hinge_and_not_where_bent() {
        let s = book();
        // The right raw edge lands on x = 0; the bend stays at x = 0.5.
        let edge = SheetSegment::new([1.0, 0.0], [1.0, 1.0]);
        let resolved = s.resolve_segment(&edge);
        assert!(resolved.is_some_and(|l| l.approx_eq(&line([1.0, 0.0], 0.0))));
        let bend = SheetSegment::new([0.5, 0.2], [0.5, 0.9]);
        assert_eq!(s.faces_holding_segment(&bend).len(), 2);
        assert!(
            s.resolve_segment(&bend)
                .is_some_and(|l| l.approx_eq(&line([1.0, 0.0], 0.5)))
        );
        // The bottom edge is bent by the fold: no one line.
        let bottom = SheetSegment::new([0.0, 0.0], [1.0, 0.0]);
        assert!(s.faces_holding_segment(&bottom).is_empty());
        assert!(s.resolve_segment(&bottom).is_none());
        // Too short to have a direction.
        let short = SheetSegment::new([0.2, 0.2], [0.2, 0.2 + MIN_FEATURE / 2.0]);
        assert!(s.resolve_segment(&short).is_none());
    }

    #[test]
    fn points_lines_and_sides_of_the_model_are_named_by_the_paper_there() {
        let s = book();
        let near = |a: Point, b: Point| (a[0] - b[0]).hypot(a[1] - b[1]) < 1e-12;
        // On the layer that shows, on the bend, and at a corner.
        assert!(
            s.anchor_at([0.25, 0.25])
                .is_some_and(|p| near(p, [0.75, 0.25]))
        );
        for at in [[0.5, 0.3], [0.0, 0.0], [0.5, 1.0]] {
            let named = s.anchor_at(at).and_then(|p| s.resolve_point(p));
            assert!(named.is_some_and(|p| near(p, at)), "{at:?}");
        }
        assert!(s.anchor_at([0.6, 0.5]).is_none());

        for along in [
            line([0.0, 1.0], 0.4),
            line([1.0, 0.0], 0.5),
            line([0.6, 0.8], 0.5),
        ] {
            let named = s.anchors_along(&along).and_then(|p| s.resolve_segment(&p));
            assert!(named.is_some_and(|l| l.approx_eq(&along)), "{along:?}");
        }
        assert!(s.anchors_along(&line([1.0, 0.0], 0.6)).is_none());
        // Along the side of a sharp point, which rounding has it just past.
        let [sin, cos] = [FRAC_PI_8.sin(), FRAC_PI_8.cos()];
        let sides = [([sin, -cos], [1.0, 0.0]), ([-cos, sin], [0.0, 1.0])];
        let kite = sides.iter().fold(square(), |s, &(out, corner)| {
            let side = Side::of_point(&line(out, 0.0), corner);
            let side = side.unwrap_or_else(|| unreachable!());
            let op = PlainFold::new(line(out, 0.0), side, Direction::Valley);
            s.fold(&op).unwrap_or_else(|e| panic!("{e}")).state
        });
        for (out, _) in sides {
            let past = kite.anchors_along(&line(out, 1e-12));
            let named = past.and_then(|p| kite.resolve_segment(&p));
            assert!(named.is_some_and(|l| l.approx_eq(&line(out, 0.0))));
        }

        let across = line([1.0, 0.0], 0.1);
        for (side, at) in [(Side::Positive, 0.3), (Side::Negative, 0.05)] {
            let named = s
                .anchor_beside(&across, side)
                .and_then(|p| s.resolve_point(p));
            assert!(named.is_some_and(|p| near(p, [at, 0.5])), "{named:?}");
        }
        assert!(
            s.anchor_beside(&line([1.0, 0.0], 0.5), Side::Positive)
                .is_none()
        );
    }

    #[test]
    fn segments_resolve_across_flat_creases_and_not_across_folded_ones() {
        let flat = square();
        let precrease = |s: &State, l: Line, side: Side| {
            s.precrease(&PlainFold::new(l, side, Direction::Valley))
                .unwrap_or_else(|e| panic!("{e}"))
                .state
        };
        // A precrease at x = 0.5, then one at y = 0.5: the bottom edge is
        // split in two, a slanted segment in three, and neither moved.
        let s = precrease(&flat, line([1.0, 0.0], 0.5), Side::Positive);
        let s = precrease(&s, line([0.0, 1.0], 0.5), Side::Positive);
        assert_eq!(s.faces().len(), 4);
        let bottom = SheetSegment::new([0.0, 0.0], [1.0, 0.0]);
        assert_eq!(s.faces_holding_segment(&bottom).len(), 2);
        assert!(
            s.resolve_segment(&bottom)
                .is_some_and(|l| l.approx_eq(&line([0.0, 1.0], 0.0)))
        );
        let slanted = SheetSegment::new([0.1, 0.2], [0.9, 0.6]);
        assert_eq!(s.faces_holding_segment(&slanted).len(), 3);
        let through = Line::from_points(slanted.a, slanted.b).unwrap_or_else(|| unreachable!());
        assert!(
            s.resolve_segment(&slanted)
                .is_some_and(|l| l.approx_eq(&through))
        );
        // Ends off the paper still name nothing.
        let long = SheetSegment::new([0.0, 0.0], [1.2, 0.0]);
        assert!(s.resolve_segment(&long).is_none());
        let s2 = 0.5_f64.sqrt();

        // Folded across the diagonal y = x, the midline y = 0.5 is bent
        // where it crosses it.
        let folded = flat
            .fold(&PlainFold::new(
                line([-s2, s2], 0.0),
                Side::Positive,
                Direction::Valley,
            ))
            .unwrap_or_else(|e| panic!("{e}"))
            .state;
        let across = SheetSegment::new([0.2, 0.5], [0.8, 0.5]);
        assert!(folded.faces_holding_segment(&across).is_empty());
        assert!(folded.resolve_segment(&across).is_none());
        // On the diagonal itself, a hinge, both faces map it alike.
        let hinge = SheetSegment::new([0.2, 0.2], [0.7, 0.7]);
        assert_eq!(folded.faces_holding_segment(&hinge).len(), 2);
        assert!(folded.resolve_segment(&hinge).is_some());

        // The book fold's bottom edge, bent back on itself, and the same
        // edge with a precrease across both layers first: still bent.
        let book = book();
        let book_precreased = precrease(&book, line([1.0, 0.0], 0.25), Side::Negative);
        for s in [&book, &book_precreased] {
            let bottom = SheetSegment::new([0.0, 0.0], [1.0, 0.0]);
            assert!(s.faces_holding_segment(&bottom).is_empty());
            assert!(s.resolve_segment(&bottom).is_none());
        }
        // Its left half, split by that precrease, is one piece of paper.
        let left_half = SheetSegment::new([0.0, 0.0], [0.5, 0.0]);
        assert_eq!(book_precreased.faces_holding_segment(&left_half).len(), 2);
        assert!(
            book_precreased
                .resolve_segment(&left_half)
                .is_some_and(|l| l.approx_eq(&line([0.0, 1.0], 0.0)))
        );
    }
}
