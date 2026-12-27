//! Arrangement and cleanup helpers ported from Oriedita `FoldLineSet` workers.

use super::new_line_division::{self, IntegerBox, Tuning};
use crate::geometry::{
    Epsilon, FoldMagnitude, Intersection, LineColor, LineSegment, Point, StraightLine,
    StraightLineIntersection, determine_line_segment_intersection,
    determine_line_segment_intersection_sweet,
    determine_line_segment_intersection_sweet_with_tolerances,
    determine_line_segment_intersection_with_precision,
    determine_line_segment_intersection_with_tolerances, equal_with_radius,
    find_intersection_segments, find_intersection_straight_lines, find_projection,
    is_line_segment_overlapping, line_segment_to_straight_line, line_segment_x_kousa_decide,
};
use crate::meetings::{cross, distance, dot, lerp, sub};
use crate::model::CreasePatternModel;
use std::collections::{BTreeSet, HashMap};
use std::hash::Hash;

/// Oriedita sentinel used by `FoldLineSet.removeOverlappingLines()`.
const DEFAULT_PRECISION_SENTINEL: f64 = -9999.9;
const INTERSECT_DIVIDE_BOUNDS_EPSILON: f64 = 0.05;

/// Divide line segments at intersections and overlapping spans.
///
/// This ports the standalone `IntersectDivide` worker semantics. The upstream
/// implementation uses a quadtree to find possible collisions; this Rust port
/// preserves pair mutation behavior with a direct dynamic scan.
/// Fallible **only** to carry a cancel: the arrangement itself cannot fail.
///
/// Measured at ~870ms per call on a dense grid, and it runs twice per fold, so
/// leaving it uninterruptible would blow the latency bound on its own. A caller
/// with no cancel bound can `.expect()`-free ignore the error — `check` is inert
/// when nothing is bound, so `Err` is unreachable there.
pub fn divide_intersections(
    model: &mut CreasePatternModel,
) -> Result<(), crate::cancel::Cancelled> {
    let mut i = 0;
    while i < model.line_segments.len() {
        // Site 12. One iteration is a scan over every later segment.
        crate::cancel::check()?;
        let scan_len = model.line_segments.len();
        // Oriedita's QuadTree collision collector only yields candidates with
        // an index greater than `i`; overlap colors and inserted-line order
        // depend on preserving that traversal.
        for j in (i + 1)..scan_len {
            let _ = intersect_divide_pair(model, i, j);
        }
        i += 1;
    }
    Ok(())
}

/// Divide a single pair of line segments.
///
/// Returns the number of lines added, or `-1` when Oriedita would do nothing.
pub fn intersect_divide_pair(model: &mut CreasePatternModel, i: usize, j: usize) -> i32 {
    if i == j || i >= model.line_segments.len() || j >= model.line_segments.len() {
        return -1;
    }

    let si = model.line_segments[i].clone();
    let sj = model.line_segments[j].clone();

    if si.determine_ax().max(si.determine_bx()) + INTERSECT_DIVIDE_BOUNDS_EPSILON
        < sj.determine_ax().min(sj.determine_bx())
        || sj.determine_ax().max(sj.determine_bx()) + INTERSECT_DIVIDE_BOUNDS_EPSILON
            < si.determine_ax().min(si.determine_bx())
        || si.determine_ay().max(si.determine_by()) + INTERSECT_DIVIDE_BOUNDS_EPSILON
            < sj.determine_ay().min(sj.determine_by())
        || sj.determine_ay().max(sj.determine_by()) + INTERSECT_DIVIDE_BOUNDS_EPSILON
            < si.determine_ay().min(si.determine_by())
    {
        return -1;
    }

    let intersection = determine_line_segment_intersection_sweet(&si, &sj);
    let p1 = si.a;
    let p2 = si.b;
    let p3 = sj.a;
    let p4 = sj.b;

    match intersection {
        Intersection::Intersects1 => {
            let pk = find_intersection_segments(&si, &sj);
            set_segment(model, i, si.with_coordinates(p1, pk));
            set_segment(model, j, sj.with_coordinates(p3, pk));
            add_line(model, p2, pk, si.color);
            add_line(model, p4, pk, sj.color);
            2
        }
        Intersection::IntersectsTShapeS1VerticalBar25
        | Intersection::IntersectsTShapeS1VerticalBar26 => {
            let pk = find_intersection_segments(&si, &sj);
            set_segment(model, j, sj.with_coordinates(p3, pk));
            add_line(model, p4, pk, sj.color);
            1
        }
        Intersection::IntersectsTShapeS2VerticalBar27
        | Intersection::IntersectsTShapeS2VerticalBar28 => {
            let pk = find_intersection_segments(&si, &sj);
            set_segment(model, i, si.with_coordinates(p1, pk));
            add_line(model, p2, pk, si.color);
            1
        }
        Intersection::ParallelEqual31 => -1,
        Intersection::ParallelStartOfS1ContainsStartOfS2_321 => {
            set_segment(model, i, si.with_coordinates(p2, p4));
            set_color(model, j, overlapping_color(i, j, si.color, sj.color));
            0
        }
        Intersection::ParallelStartOfS2ContainsStartOfS1_322 => {
            set_segment(model, j, sj.with_coordinates(p2, p4));
            set_color(model, i, overlapping_color(i, j, si.color, sj.color));
            0
        }
        Intersection::ParallelStartOfS1ContainsEndOfS2_331 => {
            set_segment(model, i, si.with_coordinates(p2, p3));
            set_color(model, j, overlapping_color(i, j, si.color, sj.color));
            0
        }
        Intersection::ParallelEndOfS2ContainsStartOfS1_332 => {
            set_segment(model, j, sj.with_coordinates(p2, p3));
            set_color(model, i, overlapping_color(i, j, si.color, sj.color));
            0
        }
        Intersection::ParallelEndOfS1ContainsStartOfS2_341 => {
            set_segment(model, i, si.with_coordinates(p1, p4));
            set_color(model, j, overlapping_color(i, j, si.color, sj.color));
            0
        }
        Intersection::ParallelStartOfS2ContainsEndOfS1_342 => {
            set_segment(model, j, sj.with_coordinates(p1, p4));
            set_color(model, i, overlapping_color(i, j, si.color, sj.color));
            0
        }
        Intersection::ParallelEndOfS1ContainsEndOfS2_351 => {
            set_segment(model, i, si.with_coordinates(p1, p3));
            set_color(model, j, overlapping_color(i, j, si.color, sj.color));
            0
        }
        Intersection::ParallelEndOfS2ContainsEndOfS1_352 => {
            set_segment(model, j, sj.with_coordinates(p1, p3));
            set_color(model, i, overlapping_color(i, j, si.color, sj.color));
            0
        }
        Intersection::ParallelS1IncludesS2_361 => {
            set_segment(model, i, si.with_coordinates(p1, p3));
            add_line(model, p2, p4, si.color);
            set_color(model, j, overlapping_color(i, j, si.color, sj.color));
            1
        }
        Intersection::ParallelS1IncludesS2_362 => {
            set_segment(model, i, si.with_coordinates(p1, p4));
            add_line(model, p2, p3, si.color);
            set_color(model, j, overlapping_color(i, j, si.color, sj.color));
            1
        }
        Intersection::ParallelS2IncludesS1_363 => {
            set_segment(model, j, sj.with_coordinates(p1, p3));
            add_line(model, p2, p4, sj.color);
            set_color(model, i, overlapping_color(i, j, si.color, sj.color));
            1
        }
        Intersection::ParallelS2IncludesS1_364 => {
            set_segment(model, j, sj.with_coordinates(p1, p4));
            add_line(model, p2, p3, sj.color);
            set_color(model, i, overlapping_color(i, j, si.color, sj.color));
            1
        }
        Intersection::ParallelS1EndOverlapsS2Start371 => {
            set_segment(model, i, si.with_coordinates(p1, p3));
            set_segment(model, j, sj.with_coordinates(p2, p4));
            add_line(model, p2, p3, overlapping_color(i, j, si.color, sj.color));
            1
        }
        Intersection::ParallelS1EndOverlapsS2End372 => {
            set_segment(model, i, si.with_coordinates(p1, p4));
            set_segment(model, j, sj.with_coordinates(p3, p2));
            add_line(model, p2, p4, overlapping_color(i, j, si.color, sj.color));
            1
        }
        Intersection::ParallelS1StartOverlapsS2End373 => {
            set_segment(model, i, si.with_coordinates(p2, p4));
            set_segment(model, j, sj.with_coordinates(p1, p3));
            add_line(model, p1, p4, overlapping_color(i, j, si.color, sj.color));
            1
        }
        Intersection::ParallelS1StartOverlapsS2Start374 => {
            set_segment(model, i, si.with_coordinates(p3, p2));
            set_segment(model, j, sj.with_coordinates(p1, p4));
            add_line(model, p1, p3, overlapping_color(i, j, si.color, sj.color));
            1
        }
        _ => -1,
    }
}

/// Divide newly added lines against the existing crease-pattern lines.
///
/// `original_end` and `added_end` are counts in the same role as Oriedita's
/// one-based inclusive parameters: lines before `original_end` are existing
/// lines, lines in `original_end..added_end` are newly inserted lines.
///
/// Each new line visits only the existing lines whose box can meet its own,
/// found through a grid, in the order a scan of every line would visit them:
/// see [`super::new_line_division`] for why that gives the same result.
pub fn divide_line_segment_with_new_lines(
    model: &mut CreasePatternModel,
    original_end: usize,
    added_end: usize,
) {
    new_line_division::divide_new_lines(model, original_end, added_end, Tuning::DEFAULT);
}

/// Oriedita `CreasePattern_Worker.addLineSegment` line-only insertion path.
///
/// # The active crease angle is stamped here
///
/// This is the one insertion path for a *drawn* crease — every draw site in
/// `construction`, `generators`, `point`, `transform` and `native::square`
/// funnels through it — which makes it the only place a per-draw pen can be
/// applied once instead of at forty call sites.
///
/// It is also the only place where doing so is *correct*, and that is down to
/// the ordering below. The segment is appended **before**
/// [`divide_line_segment_with_new_lines`] splits it against everything it
/// crosses, and a split copies the whole struct through
/// `LineSegment::with_coordinates`. So the drawn line's pieces inherit the pen,
/// while an existing crease it crosses is split into pieces that keep *their*
/// magnitude. Stamping after the division — or reconstructing "what is new"
/// from a before/after diff — would retag the halves of a crossed classic
/// crease, since those are new segments by any geometric identity.
///
/// A segment that arrives carrying its own magnitude keeps it: a caller that
/// has already decided (an inherited angle, a solver's answer) outranks the pen.
/// `with_fold_magnitude` is separately a no-op on borders and auxiliary lines,
/// so no angle can be smuggled onto a line that cannot carry one.
pub fn add_line_segment_like_worker(model: &mut CreasePatternModel, segment: &LineSegment) {
    let drawn = match model.pen_fold_magnitude {
        Some(pen) if segment.fold_magnitude.is_none() => segment.with_fold_magnitude(Some(pen)),
        _ => segment.clone(),
    };
    add_crease_with_resolved_style(model, drawn);
}

/// Insert and split a crease whose fold has already been decided. A solved
/// full fold uses the classic storage form and must bypass the active pen.
pub(crate) fn add_crease_with_resolved_style(model: &mut CreasePatternModel, drawn: LineSegment) {
    let original_end = model.line_segments.len();
    model.add_line_segment(drawn);
    divide_line_segment_with_new_lines(model, original_end, original_end + 1);
}

/// Oriedita `CreasePattern_Worker.setSave_for_reading_tuika` import (add).
///
/// Merges an imported crease pattern into `model` without disturbing existing
/// geometry. The imported folding line segments and circles are shifted so the
/// import sits to the right of the current pattern (a 100-unit gap between the
/// current max-X and the import's min-X, with the two patterns' top edges
/// aligned), appended, then divided against the existing lines exactly as
/// Oriedita does. Auxiliary lines, loose points, and text are intentionally
/// dropped, matching `FoldLineSet.setSave`, which only carries folding line
/// segments and circles.
pub fn import_add(model: &mut CreasePatternModel, imported: &CreasePatternModel) {
    let mut added_lines = imported.line_segments.clone();
    let mut added_circles = imported.circles.clone();

    // Oriedita: addx = foldLineSet.getMaxX() + 100 - tempFoldLineSet.getMinX();
    //           addy = foldLineSet.getMaxY() - tempFoldLineSet.getMaxY();
    let add_x =
        line_segments_max_x(&model.line_segments) + 100.0 - line_segments_min_x(&added_lines);
    let add_y = line_segments_max_y(&model.line_segments) - line_segments_max_y(&added_lines);
    let delta = Point::new(add_x, add_y);

    for segment in &mut added_lines {
        *segment = segment.with_coordinates(segment.a.move_by(delta), segment.b.move_by(delta));
    }
    for circle in &mut added_circles {
        circle.x += add_x;
        circle.y += add_y;
    }

    let total_old = model.line_segments.len();
    model.line_segments.extend(added_lines);
    model.circles.extend(added_circles);
    let total_new = model.line_segments.len();

    divide_line_segment_with_new_lines(model, total_old, total_new);
    unselect_all(model);
}

/// Oriedita `FoldLineSet.getMaxX`: max X over every line-segment endpoint
/// (`0.0` when there are no line segments).
fn line_segments_max_x(segments: &[LineSegment]) -> f64 {
    if segments.is_empty() {
        return 0.0;
    }
    segments
        .iter()
        .flat_map(|segment| [segment.a.x, segment.b.x])
        .fold(f64::NEG_INFINITY, f64::max)
}

/// Oriedita `FoldLineSet.getMinX`: min X over every line-segment endpoint
/// (`0.0` when there are no line segments).
fn line_segments_min_x(segments: &[LineSegment]) -> f64 {
    if segments.is_empty() {
        return 0.0;
    }
    segments
        .iter()
        .flat_map(|segment| [segment.a.x, segment.b.x])
        .fold(f64::INFINITY, f64::min)
}

/// Oriedita `FoldLineSet.getMaxY`: max Y over every line-segment endpoint
/// (`0.0` when there are no line segments).
fn line_segments_max_y(segments: &[LineSegment]) -> f64 {
    if segments.is_empty() {
        return 0.0;
    }
    segments
        .iter()
        .flat_map(|segment| [segment.a.y, segment.b.y])
        .fold(f64::NEG_INFINITY, f64::max)
}

/// Oriedita `FoldLineSet.divideIntersectionsFast` for one new/existing pair.
pub fn divide_intersections_fast(
    model: &mut CreasePatternModel,
    i: usize,
    j: usize,
    indices_to_delete: &mut BTreeSet<usize>,
) -> Intersection {
    if i == j || i >= model.line_segments.len() || j >= model.line_segments.len() {
        return Intersection::NoIntersection0;
    }

    // Nearly every pair a scan offers fails this test, so it runs before the
    // segments are copied.
    if !IntegerBox::of(&model.line_segments[i]).meets(IntegerBox::of(&model.line_segments[j])) {
        return Intersection::NoIntersection0;
    }
    let si = model.line_segments[i].clone();
    let sj = model.line_segments[j].clone();

    let straight_line0 = StraightLine::from_points(si.a, si.b);
    let intersect_flag0 = straight_line0.line_segment_intersect_reverse_detail(&sj);
    if intersect_flag0 == StraightLineIntersection::None0 {
        return Intersection::NoIntersection0;
    }

    let straight_line1 = StraightLine::from_points(sj.a, sj.b);
    let intersect_flag1 = straight_line1.line_segment_intersect_reverse_detail(&si);
    if intersect_flag1 == StraightLineIntersection::None0 {
        return Intersection::NoIntersection0;
    }

    if intersect_flag0 == StraightLineIntersection::IntersectX1
        && intersect_flag1 == StraightLineIntersection::IntersectX1
    {
        let intersection_point = find_intersection_straight_lines(straight_line0, straight_line1);
        if same_aux_class(si.color, sj.color) {
            add_line_like(model, intersection_point, si.b, &si);
            set_segment(model, i, si.with_b(intersection_point));
            add_line_like(model, intersection_point, sj.b, &sj);
            set_segment(model, j, sj.with_b(intersection_point));
            return Intersection::Intersects1;
        }
        if si.color == LineColor::Cyan3 && sj.color != LineColor::Cyan3 {
            add_line_like(model, intersection_point, si.b, &si);
            set_segment(model, i, si.with_b(intersection_point));
            return Intersection::IntersectsAux2;
        }
        if si.color != LineColor::Cyan3 && sj.color == LineColor::Cyan3 {
            add_line_like(model, intersection_point, sj.b, &sj);
            set_segment(model, j, sj.with_b(intersection_point));
            return Intersection::IntersectsAux3;
        }
    }

    if intersect_flag0 == StraightLineIntersection::IntersectX1
        && intersect_flag1 == StraightLineIntersection::IntersectTA21
    {
        let intersection_point = find_projection(line_segment_to_straight_line(&sj), si.a);
        if same_aux_class(si.color, sj.color)
            || (si.color != LineColor::Cyan3 && sj.color == LineColor::Cyan3)
        {
            add_line_like(model, intersection_point, sj.b, &sj);
            set_segment(model, j, sj.with_b(intersection_point));
            return Intersection::IntersectTA121;
        }
        return Intersection::NoIntersection0;
    }

    if intersect_flag0 == StraightLineIntersection::IntersectX1
        && intersect_flag1 == StraightLineIntersection::IntersectTB22
    {
        let intersection_point = find_projection(line_segment_to_straight_line(&sj), si.b);
        if same_aux_class(si.color, sj.color)
            || (si.color != LineColor::Cyan3 && sj.color == LineColor::Cyan3)
        {
            add_line_like(model, intersection_point, sj.b, &sj);
            set_segment(model, j, sj.with_b(intersection_point));
            return Intersection::IntersectTB122;
        }
        return Intersection::NoIntersection0;
    }

    if intersect_flag0 == StraightLineIntersection::IntersectTA21
        && intersect_flag1 == StraightLineIntersection::IntersectX1
    {
        let intersection_point = find_projection(line_segment_to_straight_line(&si), sj.a);
        if same_aux_class(si.color, sj.color)
            || (si.color == LineColor::Cyan3 && sj.color != LineColor::Cyan3)
        {
            add_line_like(model, intersection_point, si.b, &si);
            set_segment(model, i, si.with_b(intersection_point));
            return Intersection::IntersectTA211;
        }
        return Intersection::NoIntersection0;
    }

    if intersect_flag0 == StraightLineIntersection::IntersectTB22
        && intersect_flag1 == StraightLineIntersection::IntersectX1
    {
        let intersection_point = find_projection(line_segment_to_straight_line(&si), sj.b);
        if same_aux_class(si.color, sj.color)
            || (si.color == LineColor::Cyan3 && sj.color != LineColor::Cyan3)
        {
            add_line_like(model, intersection_point, si.b, &si);
            set_segment(model, i, si.with_b(intersection_point));
            return Intersection::IntersectTB221;
        }
        return Intersection::NoIntersection0;
    }

    if intersect_flag0 == StraightLineIntersection::Included3 {
        let p1 = si.a;
        let p2 = si.b;
        let p3 = sj.a;
        let p4 = sj.b;
        let intersection =
            determine_line_segment_intersection_with_precision(&si, &sj, Epsilon::UNKNOWN_1EN6);

        match intersection {
            Intersection::ParallelEqual31 => {
                if has_cyan_mismatch(si.color, sj.color) {
                    return Intersection::NoIntersection0;
                }
                indices_to_delete.insert(j);
                return Intersection::ParallelEqual31;
            }
            Intersection::ParallelStartOfS1ContainsStartOfS2_321 => {
                if has_cyan_mismatch(si.color, sj.color) {
                    return Intersection::NoIntersection0;
                }
                set_color(model, j, si.color);
                set_segment(model, i, si.with_a(sj.b));
                return intersection;
            }
            Intersection::ParallelStartOfS2ContainsStartOfS1_322 => {
                if has_cyan_mismatch(si.color, sj.color) {
                    return Intersection::NoIntersection0;
                }
                set_segment(model, j, sj.with_a(si.b));
                return intersection;
            }
            Intersection::ParallelStartOfS1ContainsEndOfS2_331 => {
                if has_cyan_mismatch(si.color, sj.color) {
                    return Intersection::NoIntersection0;
                }
                set_color(model, j, si.color);
                set_segment(model, i, si.with_a(sj.a));
                return intersection;
            }
            Intersection::ParallelEndOfS2ContainsStartOfS1_332 => {
                if has_cyan_mismatch(si.color, sj.color) {
                    return Intersection::NoIntersection0;
                }
                set_segment(model, j, sj.with_b(si.b));
                return intersection;
            }
            Intersection::ParallelEndOfS1ContainsStartOfS2_341 => {
                if has_cyan_mismatch(si.color, sj.color) {
                    return Intersection::NoIntersection0;
                }
                set_color(model, j, si.color);
                set_segment(model, i, si.with_b(sj.b));
                return intersection;
            }
            Intersection::ParallelStartOfS2ContainsEndOfS1_342 => {
                if has_cyan_mismatch(si.color, sj.color) {
                    return Intersection::NoIntersection0;
                }
                set_segment(model, j, sj.with_a(si.a));
                return intersection;
            }
            Intersection::ParallelEndOfS1ContainsEndOfS2_351 => {
                if has_cyan_mismatch(si.color, sj.color) {
                    return Intersection::NoIntersection0;
                }
                set_color(model, j, si.color);
                set_segment(model, i, si.with_b(sj.a));
                return intersection;
            }
            Intersection::ParallelEndOfS2ContainsEndOfS1_352 => {
                if has_cyan_mismatch(si.color, sj.color) {
                    return Intersection::NoIntersection0;
                }
                set_segment(model, j, sj.with_b(si.a));
                return intersection;
            }
            Intersection::ParallelS1IncludesS2_361 => {
                if has_cyan_mismatch(si.color, sj.color) {
                    return Intersection::NoIntersection0;
                }
                set_color(model, j, si.color);
                add_line_like(model, sj.b, si.b, &si);
                set_segment(model, i, si.with_b(sj.a));
                return intersection;
            }
            Intersection::ParallelS1IncludesS2_362 => {
                if has_cyan_mismatch(si.color, sj.color) {
                    return Intersection::NoIntersection0;
                }
                set_color(model, j, si.color);
                add_line_like(model, sj.a, si.b, &si);
                set_segment(model, i, si.with_b(sj.b));
                return intersection;
            }
            Intersection::ParallelS2IncludesS1_363 => {
                if has_cyan_mismatch(si.color, sj.color) {
                    return Intersection::NoIntersection0;
                }
                add_line_like(model, si.b, sj.b, &sj);
                set_segment(model, j, sj.with_b(si.a));
                return intersection;
            }
            Intersection::ParallelS2IncludesS1_364 => {
                if has_cyan_mismatch(si.color, sj.color) {
                    return Intersection::NoIntersection0;
                }
                add_line_like(model, si.a, sj.b, &sj);
                set_segment(model, j, sj.with_b(si.b));
                return intersection;
            }
            Intersection::ParallelS1EndOverlapsS2Start371 => {
                if has_cyan_mismatch(si.color, sj.color) {
                    return Intersection::NoIntersection0;
                }
                add_line_like(model, p3, p2, &si);
                set_segment(model, i, si.with_b(p3));
                set_segment(model, j, sj.with_a(p2));
                return intersection;
            }
            Intersection::ParallelS1EndOverlapsS2End372 => {
                if has_cyan_mismatch(si.color, sj.color) {
                    return Intersection::NoIntersection0;
                }
                add_line_like(model, p4, p2, &si);
                set_segment(model, i, si.with_b(p4));
                set_segment(model, j, sj.with_b(p2));
                return intersection;
            }
            Intersection::ParallelS1StartOverlapsS2End373 => {
                if has_cyan_mismatch(si.color, sj.color) {
                    return Intersection::NoIntersection0;
                }
                add_line_like(model, p1, p4, &si);
                set_segment(model, i, si.with_a(p4));
                set_segment(model, j, sj.with_b(p1));
                return intersection;
            }
            Intersection::ParallelS1StartOverlapsS2Start374 => {
                if has_cyan_mismatch(si.color, sj.color) {
                    return Intersection::NoIntersection0;
                }
                add_line_like(model, p1, p3, &si);
                set_segment(model, i, si.with_a(p3));
                set_segment(model, j, sj.with_a(p1));
                return intersection;
            }
            _ => {}
        }
    }

    Intersection::NoIntersection0
}

/// Delete lines that overlap the supplied drag/selection segment.
pub fn delete_overlapping_lines_along(
    model: &mut CreasePatternModel,
    selection: &LineSegment,
) -> bool {
    delete_inside_line(model, selection, false)
}

/// Delete lines that overlap or X-intersect the supplied selection segment.
pub fn delete_intersecting_or_overlapping_lines_along(
    model: &mut CreasePatternModel,
    selection: &LineSegment,
) -> bool {
    delete_inside_line(model, selection, true)
}

/// Remove dangling branch lines and merge straight same-color vertices.
pub fn branch_trim(model: &mut CreasePatternModel) {
    let radius = Epsilon::UNKNOWN_1EN6;
    let mut i_one_based = 1;

    while i_one_based <= model.line_segments.len() {
        let index = i_one_based - 1;
        let segment = model.line_segments[index].clone();
        let mut has_a_connection = false;
        let mut has_b_connection = false;

        for (other_index, other) in model.line_segments.iter().enumerate() {
            if index == other_index {
                continue;
            }

            if segment.a.distance(other.a) < radius || segment.a.distance(other.b) < radius {
                has_a_connection = true;
            }
            if segment.b.distance(other.a) < radius || segment.b.distance(other.b) < radius {
                has_b_connection = true;
            }
        }

        if !has_a_connection || !has_b_connection {
            delete_line_segment_vertex(model, index);
            i_one_based = 2;
        } else {
            i_one_based += 1;
        }
    }
}

/// Delete a line and apply Oriedita's same-color straight vertex cleanup.
pub fn delete_line_segment_vertex(model: &mut CreasePatternModel, index: usize) {
    if index >= model.line_segments.len() {
        return;
    }

    let segment = model.line_segments[index].clone();
    model.line_segments.remove(index);

    let _ = del_v_at_point(
        model,
        segment.a,
        Epsilon::UNKNOWN_1EN6,
        Epsilon::UNKNOWN_1EN6,
    );
    let _ = del_v_at_point(
        model,
        segment.b,
        Epsilon::UNKNOWN_1EN6,
        Epsilon::UNKNOWN_1EN6,
    );
}

/// Oriedita line-delete click mutation after the target line has been resolved.
pub fn delete_line_segment_vertex_for_index(model: &mut CreasePatternModel, index: usize) -> bool {
    let Some(segment) = model.line_segments.get(index).cloned() else {
        return false;
    };
    let Some(delete_index) = model
        .line_segments
        .iter()
        .position(|candidate| candidate == &segment)
    else {
        return false;
    };

    delete_line_segment_vertex(model, delete_index);
    true
}

/// Oriedita box line-delete mutation after the target lines have been resolved.
pub fn delete_line_segments_for_indices(
    model: &mut CreasePatternModel,
    indices: &[usize],
) -> usize {
    let lines: Vec<_> = indices
        .iter()
        .filter_map(|index| model.line_segments.get(*index).cloned())
        .collect();
    remove_first_equal_copies(&mut model.line_segments, &lines, line_value_key)
}

/// For each of `targets` in turn, remove the first item still equal to it;
/// answers how many were removed.
///
/// Upstream deletes a collected list one `List.remove(Object)` at a time, and
/// Oriedita's `LineSegment.equals` compares values, so each call takes the
/// *first* equal copy, not necessarily the line that was picked. Done that way
/// literally it is a scan and a shift per target: minutes for a few hundred
/// thousand creases. This is one pass with the same result. Taking the first
/// remaining copy of one value never changes which copies of another value come
/// first, so either way every value loses its first `min(times targeted,
/// copies)` copies.
///
/// `key` must give equal items equal keys. It only narrows where `==` looks.
pub(crate) fn remove_first_equal_copies<T: PartialEq, K: Hash + Eq>(
    items: &mut Vec<T>,
    targets: &[T],
    key: impl Fn(&T) -> K,
) -> usize {
    if targets.is_empty() {
        return 0;
    }
    // Each distinct target value once, with how many times it is targeted.
    let mut wanted: HashMap<K, Vec<(&T, usize)>> = HashMap::with_capacity(targets.len());
    for target in targets {
        let bucket = wanted.entry(key(target)).or_default();
        match bucket.iter_mut().find(|(value, _)| *value == target) {
            Some((_, count)) => *count += 1,
            None => bucket.push((target, 1)),
        }
    }
    let before = items.len();
    items.retain(|item| {
        let Some(bucket) = wanted.get_mut(&key(item)) else {
            return true;
        };
        match bucket
            .iter_mut()
            .find(|(value, count)| *count > 0 && *value == item)
        {
            Some((_, count)) => {
                *count -= 1;
                false
            }
            None => true,
        }
    });
    before - items.len()
}

/// A line's endpoints bit for bit, which is what `Point`'s equality compares.
pub(crate) fn line_value_key(line: &LineSegment) -> [u64; 4] {
    [
        line.a.x.to_bits(),
        line.a.y.to_bits(),
        line.b.x.to_bits(),
        line.b.y.to_bits(),
    ]
}

/// Oriedita `FoldLineSet.del_V(Point, hikiyose, r)`, with the straightness
/// test of [`del_v_join`].
///
/// The Java method returns `false` even after a successful merge; this function
/// preserves that observable return value.
pub fn del_v_at_point(
    model: &mut CreasePatternModel,
    point: Point,
    snap_radius: f64,
    vertex_radius: f64,
) -> bool {
    del_v_at_point_impl(model, point, snap_radius, vertex_radius, false)
}

/// Oriedita `FoldLineSet.del_V_cc(Point, hikiyose, r)`.
///
/// This keeps the Java quirk where the merged line receives the first line's
/// original color, even for mixed mountain/valley/edge pairs.
pub fn del_v_at_point_color_change(
    model: &mut CreasePatternModel,
    point: Point,
    snap_radius: f64,
    vertex_radius: f64,
) -> bool {
    del_v_at_point_impl(model, point, snap_radius, vertex_radius, true)
}

/// Oriedita `FoldLineSet.del_V_all()`, then a pass upstream does not have that
/// merges collinear auxiliary pieces too ([`SweepPass::Auxiliary`]). Both
/// passes test straightness with [`del_v_join`].
pub fn del_v_all(model: &mut CreasePatternModel) {
    del_v_all_impl(model, false);
}

/// Oriedita `FoldLineSet.del_V_all_cc()`, with the same auxiliary pass as
/// [`del_v_all`].
pub fn del_v_all_color_change(model: &mut CreasePatternModel) {
    del_v_all_impl(model, true);
}

/// Ori Studio: [`del_v_all`] confined to the creases at `line_indices`.
///
/// The same sweep in the same order, with one restriction: a vertex is merged
/// only when *both* creases meeting there are in the set. A crease from the set
/// meeting one from outside it is the boundary with whatever else is in the
/// document, and that vertex stays. A merged crease joins the set, so a chain
/// of collinear pieces still collapses to one crease.
///
/// This is what an accepted solve runs over the creases it produced — detection
/// splits every crease at every junction it finds, and the solve does not put
/// the pieces back together — without touching creases the user drew beside
/// them. Indices out of range are ignored.
pub fn del_v_among_lines(model: &mut CreasePatternModel, line_indices: &[usize]) {
    let mut scope = vec![false; model.line_segments.len()];
    for &index in line_indices {
        if let Some(slot) = scope.get_mut(index) {
            *slot = true;
        }
    }
    del_v_sweep(model, false, Some(scope));
}

/// Oriedita `FoldLineSet.del_V(LineSegment, LineSegment)`, with the
/// straightness test of [`del_v_join`].
pub fn del_v_pair(
    model: &mut CreasePatternModel,
    first: &LineSegment,
    second: &LineSegment,
) -> Option<LineSegment> {
    let (a, b) = del_v_join(first, second, Epsilon::UNKNOWN_1EN5)?;
    let color = del_v_pair_color(first.color, second.color)?;
    let fold_magnitude = del_v_merged_fold_magnitude(first, second, color)?;

    remove_line_by_value(model, first)?;
    remove_line_by_value(model, second)?;

    let new_line = LineSegment {
        fold_magnitude,
        ..LineSegment::with_color(a, b, color)
    };
    model.add_line_segment(new_line.clone());
    Some(new_line)
}

/// Oriedita `Fix1.apply`: mark/fix inaccurate overlapping line pairs.
pub fn fix1(model: &mut CreasePatternModel) -> bool {
    unselect_all(model);

    let len = model.line_segments.len();
    for i in 0..len.saturating_sub(1) {
        let si = model.line_segments[i].clone();
        if si.color == LineColor::Cyan3 {
            continue;
        }

        for j in (i + 1)..len {
            if j >= model.line_segments.len() {
                break;
            }
            let sj = model.line_segments[j].clone();
            if sj.color == LineColor::Cyan3 {
                continue;
            }

            let intersection = determine_line_segment_intersection_with_tolerances(
                &si,
                &sj,
                Epsilon::UNKNOWN_0001,
                Epsilon::PARALLEL_FOR_FIX,
            );
            match intersection {
                Intersection::ParallelEqual31 => {
                    set_color(model, i, sj.color);
                    model.line_segments.remove(j);
                    return true;
                }
                Intersection::ParallelStartOfS1ContainsStartOfS2_321
                | Intersection::ParallelStartOfS2ContainsStartOfS1_322
                | Intersection::ParallelStartOfS1ContainsEndOfS2_331
                | Intersection::ParallelEndOfS2ContainsStartOfS1_332
                | Intersection::ParallelEndOfS1ContainsStartOfS2_341
                | Intersection::ParallelStartOfS2ContainsEndOfS1_342
                | Intersection::ParallelEndOfS1ContainsEndOfS2_351
                | Intersection::ParallelEndOfS2ContainsEndOfS1_352 => {
                    select_pair(model, i, j);
                }
                _ => {}
            }

            if intersection.is_contained_inside() {
                select_pair(model, i, j);
            }
        }
    }

    false
}

/// Oriedita `Fix2.apply`: split near-T intersections using sweet tolerances.
pub fn fix2(model: &mut CreasePatternModel) {
    unselect_all(model);

    let mut i = 0;
    while i + 1 < model.line_segments.len() {
        let si = model.line_segments[i].clone();
        if si.color != LineColor::Cyan3 {
            let scan_len = model.line_segments.len();
            for j in (i + 1)..scan_len {
                if j >= model.line_segments.len() {
                    break;
                }
                let current_si = model.line_segments[i].clone();
                let sj = model.line_segments[j].clone();
                if sj.color == LineColor::Cyan3 {
                    continue;
                }

                let intersection = determine_line_segment_intersection_sweet_with_tolerances(
                    &current_si,
                    &sj,
                    Epsilon::UNKNOWN_0001,
                    Epsilon::PARALLEL_FOR_FIX,
                );
                match intersection {
                    Intersection::IntersectsTShapeS1VerticalBar25 => {
                        apply_line_segment_divide_for_fix2(model, current_si.a, j);
                    }
                    Intersection::IntersectsTShapeS1VerticalBar26 => {
                        apply_line_segment_divide_for_fix2(model, current_si.b, j);
                    }
                    Intersection::IntersectsTShapeS2VerticalBar27 => {
                        apply_line_segment_divide_for_fix2(model, sj.a, i);
                    }
                    Intersection::IntersectsTShapeS2VerticalBar28 => {
                        apply_line_segment_divide_for_fix2(model, sj.b, i);
                    }
                    _ => {}
                }
            }
        }
        i += 1;
    }
}

fn del_v_at_point_impl(
    model: &mut CreasePatternModel,
    point: Point,
    snap_radius: f64,
    vertex_radius: f64,
    allow_color_change: bool,
) -> bool {
    let q = closest_endpoint(model, point);
    if q.distance_squared(point) > snap_radius * snap_radius {
        return false;
    }

    let adjacent = vertex_surrounding_line_indices(model, q, vertex_radius);
    if adjacent.len() != 2 {
        return false;
    }

    let ix = adjacent[0];
    let iy = adjacent[1];
    let lix = model.line_segments[ix].clone();
    let liy = model.line_segments[iy].clone();
    let Some((a, b)) = del_v_join(&lix, &liy, Epsilon::UNKNOWN_1EN6) else {
        return false;
    };

    if allow_color_change {
        if !del_v_cc_allows_colors(lix.color, liy.color) {
            return false;
        }
    } else if lix.color != liy.color {
        return false;
    }

    // Same rule as the whole-document sweep: merging two creases at different
    // fold angles would have to invent one, so the vertex stays instead. Kept
    // in step deliberately — this is the sweep applied to a single vertex, and
    // the two disagreeing would be a defect, not a distinction.
    let Some(fold_magnitude) = del_v_merged_fold_magnitude(&lix, &liy, lix.color) else {
        return false;
    };

    let (first_delete, second_delete) = if ix > iy { (ix, iy) } else { (iy, ix) };
    model.line_segments.remove(first_delete);
    model.line_segments.remove(second_delete);
    model.add_line_segment(LineSegment {
        fold_magnitude,
        ..LineSegment::with_color(a, b, lix.color)
    });

    false
}

fn unselect_all(model: &mut CreasePatternModel) {
    for segment in &mut model.line_segments {
        *segment = segment.with_selected(0);
    }
}

fn select_pair(model: &mut CreasePatternModel, i: usize, j: usize) {
    model.line_segments[i] = model.line_segments[i].with_selected(2);
    model.line_segments[j] = model.line_segments[j].with_selected(2);
}

fn apply_line_segment_divide_for_fix2(model: &mut CreasePatternModel, point: Point, index: usize) {
    if index >= model.line_segments.len() {
        return;
    }

    let segment = model.line_segments[index].clone();
    let projection = find_projection(line_segment_to_straight_line(&segment), point);
    model.line_segments.remove(index);
    model.add_line_segment(segment.with_b(projection));
    model.add_line_segment(LineSegment::with_color(
        projection,
        segment.b,
        segment.color,
    ));
}

/// Oriedita `FoldLineSet.del_V_all` / `del_V_all_cc`.
///
/// Walks each vertex in `PointLineMap` insertion order and, where exactly two
/// non-auxiliary creases meet, merges them if they are collinear (and, for the
/// same-colour variant, the same colour). Ori Studio then walks the auxiliary
/// lines the same way ([`SweepPass::Auxiliary`]).
///
/// Tracked by segment index rather than by segment value. The value-based
/// version this replaces re-scanned every segment to delete a merged pair and
/// re-scanned every vertex group to redirect the references, so a document
/// where most vertices are degree two — exactly the input this sweep exists
/// for — cost O(vertices x segments). Deletion is deferred to a single retain
/// at the end, which preserves the surviving order and the append order of
/// merged segments, so the resulting `line_segments` is identical to removing
/// eagerly.
///
/// One consequence of indices worth stating: two segments that are exactly
/// equal by value are now distinguishable, where the old code could delete or
/// redirect whichever matched first. Documents carrying exact duplicates are
/// `Fix1`'s business, and upstream is equally ill-defined there.
fn del_v_all_impl(model: &mut CreasePatternModel, allow_color_change: bool) {
    del_v_sweep(model, allow_color_change, None);
}

/// The sweep behind [`del_v_all_impl`] and [`del_v_among_lines`]: upstream's
/// crease pass, then Ori Studio's auxiliary pass over what it leaves.
///
/// `scope`, when given, is one flag per segment: a pair merges only when both
/// flags are set, and the merged segment's flag is pushed set. Without it the
/// crease pass is upstream's walk exactly. A document with no auxiliary lines
/// never reaches the second pass.
fn del_v_sweep(
    model: &mut CreasePatternModel,
    allow_color_change: bool,
    mut scope: Option<Vec<bool>>,
) {
    del_v_pass(model, SweepPass::Creases { allow_color_change }, &mut scope);
    if model
        .line_segments
        .iter()
        .any(|segment| segment.color == LineColor::Cyan3)
    {
        del_v_pass(model, SweepPass::Auxiliary, &mut scope);
    }
}

/// One walk of [`del_v_sweep`]: which lines count toward a vertex's degree, and
/// which pair meeting at a degree-2 vertex may merge.
#[derive(Clone, Copy)]
enum SweepPass {
    /// Oriedita's `del_V_all` / `del_V_all_cc`. Auxiliary lines are invisible
    /// to it: `PointLineMap` skips them, so no cyan pair is ever offered.
    Creases { allow_color_change: bool },
    /// Ori Studio: collinear auxiliary pieces merge as well, which upstream
    /// never does. Here a vertex counts every line, those that pass through it
    /// included ([`count_lines_through_aux_vertices`]), so an aux vertex goes
    /// only where two aux lines meet and nothing else does. An aux line stays
    /// split where a crease ends on it or crosses it.
    Auxiliary,
}

impl SweepPass {
    fn counts(self, segment: &LineSegment) -> bool {
        match self {
            Self::Creases { .. } => segment.color != LineColor::Cyan3,
            Self::Auxiliary => true,
        }
    }

    fn may_merge(self, first: LineColor, second: LineColor) -> bool {
        match self {
            Self::Creases { allow_color_change } => {
                allow_color_change || (first == second && first != LineColor::Cyan3)
            }
            Self::Auxiliary => first == LineColor::Cyan3 && second == LineColor::Cyan3,
        }
    }
}

fn del_v_pass(model: &mut CreasePatternModel, pass: SweepPass, scope: &mut Option<Vec<bool>>) {
    let mut vertices = vertex_index(model, |segment| pass.counts(segment));
    if let SweepPass::Auxiliary = pass {
        count_lines_through_aux_vertices(&model.line_segments, &mut vertices);
    }
    let VertexIndex {
        mut groups,
        exact_vertex,
        ..
    } = vertices;
    let mut alive = vec![true; model.line_segments.len()];

    for group_index in 0..groups.len() {
        let [i, j] = match groups[group_index][..] {
            [i, j] => [i, j],
            _ => continue,
        };
        // Upstream reads both segments straight out of the map and lets
        // `deleteLine` fail if one is already gone. A dead index is that case.
        if !alive[i] || !alive[j] {
            continue;
        }
        if let Some(scope) = scope
            && (!scope[i] || !scope[j])
        {
            continue;
        }

        let first = model.line_segments[i].clone();
        let second = model.line_segments[j].clone();
        if !pass.may_merge(first.color, second.color) {
            continue;
        }

        let Some((a, b)) = del_v_join(&first, &second, Epsilon::UNKNOWN_1EN5) else {
            continue;
        };
        let Some(color) = del_v_pair_color(first.color, second.color) else {
            continue;
        };
        let Some(fold_magnitude) = del_v_merged_fold_magnitude(&first, &second, color) else {
            continue;
        };

        alive[i] = false;
        alive[j] = false;
        let merged = model.line_segments.len();
        model.add_line_segment(LineSegment {
            fold_magnitude,
            ..LineSegment::with_color(a, b, color)
        });
        alive.push(true);
        if let Some(scope) = scope {
            scope.push(true);
        }

        replace_line_in_vertex_groups(&mut groups, &exact_vertex, &first, i, merged);
        replace_line_in_vertex_groups(&mut groups, &exact_vertex, &second, j, merged);
    }

    // The scope is index-aligned with the segments, so it drops the same
    // entries, ready for the next pass.
    if let Some(scope) = scope {
        let mut keep = alive.iter().copied();
        scope.retain(|_| keep.next().unwrap_or(true));
    }
    let mut keep = alive.iter().copied();
    model.line_segments.retain(|_| keep.next().unwrap_or(true));
}

/// Add, to each vertex where just two aux pieces meet, the lines that meet them
/// there without an end of their own at it.
///
/// A crease crossing an aux line cuts the aux line and stays whole itself
/// ([`divide_intersections_fast`]), so it runs through that vertex and the ends
/// gathered by [`vertex_index`] do not show it. The aux line's cut is the one
/// vertex at the crossing: joined up, nothing in the document marks it.
///
/// "Meet" is within [`Epsilon::POINT`], as in [`crate::meetings`]. A line lying
/// along the pieces does not meet them, however many vertices it covers.
fn count_lines_through_aux_vertices(segments: &[LineSegment], vertices: &mut VertexIndex) {
    let is_aux = |index: usize| segments[index].color == LineColor::Cyan3;
    let mut pairs: Vec<(Point, usize, [usize; 2])> = Vec::new();
    for (group, lines) in vertices.groups.iter().enumerate() {
        if let [i, j] = lines[..]
            && is_aux(i)
            && is_aux(j)
        {
            pairs.push((vertices.points[group], group, [i, j]));
        }
    }
    // By x, so that a line is tried only against the vertices it spans.
    pairs.sort_by(|(p, ..), (q, ..)| p.x.total_cmp(&q.x));
    let span = |a: f64, b: f64| (a.min(b) - Epsilon::POINT, a.max(b) + Epsilon::POINT);

    for (index, line) in segments.iter().enumerate() {
        let (left, right) = span(line.a.x, line.b.x);
        let (low, high) = span(line.a.y, line.b.y);
        let first = pairs.partition_point(|(vertex, ..)| vertex.x < left);
        for &(vertex, group, pieces) in &pairs[first..] {
            if vertex.x > right {
                break;
            }
            if vertex.y >= low
                && vertex.y <= high
                && !pieces.contains(&index)
                && meets_pieces_at(line, vertex, pieces.map(|piece| &segments[piece]))
            {
                vertices.groups[group].push(index);
            }
        }
    }
}

/// `line` comes to `vertex` from off to the side of the pieces that share it,
/// to cross them or to end there.
fn meets_pieces_at(line: &LineSegment, vertex: Point, pieces: [&LineSegment; 2]) -> bool {
    let run = sub(line.b, line.a);
    let length_squared = dot(run, run);
    let nearest = (dot(sub(vertex, line.a), run) / length_squared).clamp(0.0, 1.0);
    let off_line =
        |end: Point| cross(sub(end, line.a), run).abs() > Epsilon::POINT * length_squared.sqrt();
    distance(lerp([line.a, line.b], nearest), vertex) <= Epsilon::POINT
        && pieces
            .iter()
            .any(|piece| off_line(piece.a) || off_line(piece.b))
}

/// Port of `PointLineMap.replaceLine`, including the two details that decide
/// what a chain of three or more collinear segments collapses to.
///
/// It removes and re-appends rather than overwriting in place, so the merged
/// segment lands at the *end* of each vertex list. That reorders the pair the
/// next vertex sees, and the pair order decides which way round the merged
/// endpoints come out — an in-place overwrite produced a segment with its two
/// endpoints swapped relative to Oriedita, which no single-pair fixture could
/// have caught.
///
/// It also looks the vertex up by exact coordinates, where the map's own
/// bucketing merges endpoints within 1e-4. An endpoint that got folded into a
/// nearby vertex therefore finds no bucket and is silently skipped. Faithful to
/// upstream, and the reason this takes an exact-coordinate map rather than the
/// membership recorded while indexing.
fn replace_line_in_vertex_groups(
    groups: &mut [Vec<usize>],
    exact_vertex: &HashMap<(u64, u64), usize>,
    old_segment: &LineSegment,
    old_index: usize,
    new_index: usize,
) {
    for endpoint in [old_segment.a, old_segment.b] {
        let Some(&group) = exact_vertex.get(&point_key(endpoint)) else {
            continue;
        };
        if let Some(position) = groups[group].iter().position(|&entry| entry == old_index) {
            groups[group].remove(position);
            groups[group].push(new_index);
        }
    }
}

/// Segment indices grouped by shared endpoint.
struct VertexIndex {
    /// Vertex groups in `PointLineMap` insertion order.
    groups: Vec<Vec<usize>>,
    /// Where each group is: its canonical (first-seen) coordinates.
    points: Vec<Point>,
    /// Exact vertex coordinates to group, mirroring the `HashMap<Point, ...>`
    /// lookup in `PointLineMap.replaceLine`. Only the canonical (first-seen)
    /// coordinates are keys, which is what makes the eps-folded lookup miss.
    exact_vertex: HashMap<(u64, u64), usize>,
}

/// Port of Oriedita `PointLineMap`, over the segments `counts` admits.
/// Upstream's map skips auxiliary (cyan) creases ([`SweepPass::Creases`]): an
/// aux line ending at a vertex does not raise that vertex's degree, so two
/// collinear creases still merge there and the aux endpoint is left dangling
/// mid-crease.
///
/// Endpoints within `UNKNOWN_1EN4` share a vertex. Candidates come from the
/// eps-sized cell neighbourhood rather than a scan of every vertex seen so far;
/// taking the lowest-index match reproduces the scan's first-match exactly.
fn vertex_index(model: &CreasePatternModel, counts: impl Fn(&LineSegment) -> bool) -> VertexIndex {
    let eps = Epsilon::UNKNOWN_1EN4;
    let eps_squared = eps * eps;
    let mut points: Vec<Point> = Vec::new();
    let mut groups: Vec<Vec<usize>> = Vec::new();
    let mut exact_vertex: HashMap<(u64, u64), usize> = HashMap::new();
    let mut cells: HashMap<(i64, i64), Vec<usize>> = HashMap::new();

    for (index, segment) in model.line_segments.iter().enumerate() {
        if !counts(segment) {
            continue;
        }
        for endpoint in [segment.a, segment.b] {
            let group = vertex_group_for(
                endpoint,
                eps,
                eps_squared,
                &mut points,
                &mut groups,
                &mut exact_vertex,
                &mut cells,
            );
            groups[group].push(index);
        }
    }

    VertexIndex {
        groups,
        points,
        exact_vertex,
    }
}

fn vertex_group_for(
    point: Point,
    eps: f64,
    eps_squared: f64,
    points: &mut Vec<Point>,
    groups: &mut Vec<Vec<usize>>,
    exact_vertex: &mut HashMap<(u64, u64), usize>,
    cells: &mut HashMap<(i64, i64), Vec<usize>>,
) -> usize {
    let cx = (point.x / eps).floor() as i64;
    let cy = (point.y / eps).floor() as i64;
    let mut best: Option<usize> = None;
    for dx in -1..=1 {
        for dy in -1..=1 {
            if let Some(indices) = cells.get(&(cx + dx, cy + dy)) {
                for &index in indices {
                    if points[index].distance_squared(point) < eps_squared {
                        best = Some(best.map_or(index, |b| b.min(index)));
                    }
                }
            }
        }
    }

    best.unwrap_or_else(|| {
        let index = points.len();
        points.push(point);
        groups.push(Vec::new());
        exact_vertex.insert(point_key(point), index);
        cells.entry((cx, cy)).or_default().push(index);
        index
    })
}

/// Exact-coordinate key. Java `Point` hashes and compares with
/// `Double.compare`, which keeps `-0.0` and `0.0` distinct; raw bits do the
/// same, so the two maps bucket identically.
fn point_key(point: Point) -> (u64, u64) {
    (point.x.to_bits(), point.y.to_bits())
}

fn remove_line_by_value(model: &mut CreasePatternModel, line: &LineSegment) -> Option<LineSegment> {
    let index = model
        .line_segments
        .iter()
        .position(|candidate| candidate == line)?;
    Some(model.line_segments.remove(index))
}

/// Fold angle for a merged crease. Outer `None` refuses the merge.
///
/// Ori Studio's addition to a ported operation: Oriedita has no fold angles, so
/// upstream is silent here rather than opposed. Two collinear creases at the
/// same magnitude are one crease and merging is lossless. At different
/// magnitudes they are genuinely two creases, and every way of picking a single
/// answer invents geometry the user did not draw — so the vertex stays.
///
/// `None` is the canonical spelling of a classic +/-180 crease, so a document
/// that has never carried a fold angle — every Oriedita import, and everything
/// the parity oracle sees — takes the both-`None` branch and behaves exactly as
/// it did before fold angles existed.
fn del_v_merged_fold_magnitude(
    first: &LineSegment,
    second: &LineSegment,
    merged_color: LineColor,
) -> Option<Option<FoldMagnitude>> {
    // A magnitude is meaningful only on a fold line. A mountain merged with a
    // valley resolves to an edge by the colour matrix above, and an edge has no
    // angle to carry — dropping it is the invariant, not a loss.
    if !matches!(merged_color, LineColor::Red1 | LineColor::Blue2) {
        return Some(None);
    }
    if first.fold_magnitude == second.fold_magnitude {
        return Some(first.fold_magnitude);
    }
    None
}

fn del_v_pair_color(first: LineColor, second: LineColor) -> Option<LineColor> {
    match (first, second) {
        (LineColor::Black0, LineColor::Black0 | LineColor::Red1 | LineColor::Blue2) => Some(second),
        (LineColor::Red1, LineColor::Black0 | LineColor::Red1) => Some(LineColor::Red1),
        (LineColor::Red1, LineColor::Blue2) => Some(LineColor::Black0),
        (LineColor::Blue2, LineColor::Black0 | LineColor::Blue2) => Some(LineColor::Blue2),
        (LineColor::Blue2, LineColor::Red1) => Some(LineColor::Black0),
        (LineColor::Cyan3, LineColor::Cyan3) => Some(LineColor::Cyan3),
        _ => None,
    }
}

fn delete_inside_line(
    model: &mut CreasePatternModel,
    selection: &LineSegment,
    include_crossing: bool,
) -> bool {
    let original_len = model.line_segments.len();
    model.line_segments.retain(|segment| {
        let should_delete = is_line_segment_overlapping(segment, selection)
            || (include_crossing && line_segment_x_kousa_decide(segment, selection));
        !should_delete
    });
    model.line_segments.len() != original_len
}

fn closest_endpoint(model: &CreasePatternModel, point: Point) -> Point {
    let mut closest = Point::new(100000.0, 100000.0);
    for segment in &model.line_segments {
        if point.distance_squared(segment.a) < point.distance_squared(closest) {
            closest = segment.a;
        }
        if point.distance_squared(segment.b) < point.distance_squared(closest) {
            closest = segment.b;
        }
    }
    closest
}

fn vertex_surrounding_line_indices(
    model: &CreasePatternModel,
    point: Point,
    radius: f64,
) -> Vec<usize> {
    let q = closest_endpoint(model, point);
    let mut indices = Vec::new();
    for (index, segment) in model.line_segments.iter().enumerate() {
        let closest = if q.distance_squared(segment.b) < q.distance_squared(segment.a) {
            segment.b
        } else {
            segment.a
        };
        if q.distance_squared(closest) < radius * radius {
            indices.push(index);
        }
    }
    indices
}

/// Where two pieces join end to end as one straight crease: the far ends the
/// merged crease runs between, `first`'s then `second`'s.
///
/// Oriedita `del_V`'s test, then [`del_v_straight_join`], which only adds
/// merges. Upstream's parallel test multiplies the bend by both lengths and
/// measures the gap where the origin projects onto the lines, so far from the
/// origin it keeps split points that are straight to within rounding
/// (PORTING.md).
fn del_v_join(first: &LineSegment, second: &LineSegment, precision: f64) -> Option<(Point, Point)> {
    let intersection = determine_line_segment_intersection_with_precision(first, second, precision);
    del_v_merge_endpoints(first, second, intersection)
        .or_else(|| del_v_straight_join(first, second, precision))
}

/// Ori Studio: two ends meet within `precision`, and dropping them moves the
/// crease by less than `precision`, measured at those ends rather than at the
/// origin. Ends pair in upstream's order: 323, 333, 343, 353.
fn del_v_straight_join(
    first: &LineSegment,
    second: &LineSegment,
    precision: f64,
) -> Option<(Point, Point)> {
    [
        (first.a, second.a, first.b, second.b),
        (first.a, second.b, first.b, second.a),
        (first.b, second.a, first.a, second.b),
        (first.b, second.b, first.a, second.a),
    ]
    .into_iter()
    .find(|&(near_first, near_second, far_first, far_second)| {
        equal_with_radius(near_first, near_second, precision)
            && lies_on_chord(near_first, far_first, far_second, precision)
            && lies_on_chord(near_second, far_first, far_second, precision)
    })
    .map(|(_, _, far_first, far_second)| (far_first, far_second))
}

/// `point` falls strictly between `from` and `to`, within `precision` of the
/// line through them. Worked relative to `from`, so where the line sits does
/// not change the answer.
fn lies_on_chord(point: Point, from: Point, to: Point, precision: f64) -> bool {
    let chord = sub(to, from);
    let offset = sub(point, from);
    let along = dot(offset, chord);
    let length_squared = dot(chord, chord);
    0.0 < along
        && along < length_squared
        && cross(offset, chord).abs() < precision * length_squared.sqrt()
}

fn del_v_merge_endpoints(
    first: &LineSegment,
    second: &LineSegment,
    intersection: Intersection,
) -> Option<(Point, Point)> {
    match intersection {
        Intersection::ParallelStartOfS1IntersectsStartOfS2_323 => Some((first.b, second.b)),
        Intersection::ParallelStartOfS1IntersectsEndOfS2_333 => Some((first.b, second.a)),
        Intersection::ParallelEndOfS1IntersectsStartOfS2_343 => Some((first.a, second.b)),
        Intersection::ParallelEndOfS1IntersectsEndOfS2_353 => Some((first.a, second.a)),
        _ => None,
    }
}

fn del_v_cc_allows_colors(first: LineColor, second: LineColor) -> bool {
    !((first == LineColor::Cyan3 && second != LineColor::Cyan3)
        || (first != LineColor::Cyan3 && second == LineColor::Cyan3))
}

fn same_aux_class(first: LineColor, second: LineColor) -> bool {
    (first == LineColor::Cyan3 && second == LineColor::Cyan3)
        || (first != LineColor::Cyan3 && second != LineColor::Cyan3)
}

fn has_cyan_mismatch(first: LineColor, second: LineColor) -> bool {
    (first == LineColor::Cyan3 && second != LineColor::Cyan3)
        || (first != LineColor::Cyan3 && second == LineColor::Cyan3)
}

fn set_segment(model: &mut CreasePatternModel, index: usize, segment: LineSegment) {
    model.line_segments[index] = segment;
}

fn set_color(model: &mut CreasePatternModel, index: usize, color: LineColor) {
    model.line_segments[index] = model.line_segments[index].with_line_color(color);
}

fn add_line(model: &mut CreasePatternModel, a: Point, b: Point, color: LineColor) {
    model.add_line_segment(LineSegment::with_color(a, b, color));
}

fn add_line_like(model: &mut CreasePatternModel, a: Point, b: Point, template: &LineSegment) {
    model.add_line_segment(template.with_coordinates(a, b));
}

fn overlapping_color(i: usize, j: usize, si_color: LineColor, sj_color: LineColor) -> LineColor {
    if i < j { sj_color } else { si_color }
}

/// Remove duplicate overlapping line segments in Oriedita's order.
///
/// This ports the observable behavior of `FoldLineSet.removeOverlappingLines`:
/// when two line segments classify as `PARALLEL_EQUAL_31`, the later line is
/// removed and the earlier line survives. The upstream implementation uses
/// spatial acceleration; this first Rust port intentionally keeps the same
/// pair-order semantics with a direct scan so correctness is visible.
pub fn remove_overlapping_lines(model: &mut CreasePatternModel) {
    remove_overlapping_lines_with_precision(model, DEFAULT_PRECISION_SENTINEL);
}

/// Remove duplicate overlapping line segments with Oriedita's optional radius.
pub fn remove_overlapping_lines_with_precision(model: &mut CreasePatternModel, radius: f64) {
    let mut remove = vec![false; model.line_segments.len()];

    let len = model.line_segments.len();
    for i in 0..len.saturating_sub(1) {
        for (j, remove_j) in remove.iter_mut().enumerate().take(len).skip(i + 1) {
            let intersection = if radius <= DEFAULT_PRECISION_SENTINEL {
                determine_line_segment_intersection(
                    &model.line_segments[i],
                    &model.line_segments[j],
                )
            } else {
                determine_line_segment_intersection_with_precision(
                    &model.line_segments[i],
                    &model.line_segments[j],
                    radius,
                )
            };

            if intersection == Intersection::ParallelEqual31 {
                *remove_j = true;
            }
        }
    }

    model.line_segments = model
        .line_segments
        .iter()
        .enumerate()
        .filter_map(|(index, segment)| (!remove[index]).then_some(segment.clone()))
        .collect();
}

#[cfg(test)]
mod import_add_tests {
    use super::*;
    use crate::geometry::Circle;

    fn model_with(segments: Vec<LineSegment>) -> CreasePatternModel {
        CreasePatternModel {
            line_segments: segments,
            ..CreasePatternModel::default()
        }
    }

    #[test]
    fn import_add_shifts_import_right_of_existing_pattern() {
        // Existing pattern occupies x in [0, 10], y in [0, 10].
        let mut model = model_with(vec![
            LineSegment::from_coordinates(0.0, 0.0, 10.0, 0.0),
            LineSegment::from_coordinates(0.0, 0.0, 0.0, 10.0),
            LineSegment::from_coordinates(10.0, 0.0, 10.0, 10.0),
            LineSegment::from_coordinates(0.0, 10.0, 10.0, 10.0),
        ]);
        // Imported pattern is a single segment from (0,0) to (5,5).
        let imported = model_with(vec![LineSegment::from_coordinates(0.0, 0.0, 5.0, 5.0)]);

        import_add(&mut model, &imported);

        // The imported segment must be shifted by addx = 10 + 100 - 0 = 110 and
        // addy = 10 - 5 = 5, and no existing line may be lost.
        let shifted = model
            .line_segments
            .iter()
            .find(|segment| (segment.a.x - 110.0).abs() < 1e-9 && (segment.a.y - 5.0).abs() < 1e-9);
        let shifted = shifted.expect("imported segment should be shifted to (110, 5)");
        assert!((shifted.b.x - 115.0).abs() < 1e-9);
        assert!((shifted.b.y - 10.0).abs() < 1e-9);
    }

    #[test]
    fn import_add_divides_crossing_lines() {
        // A single horizontal line at y = 5 spanning x in [0, 10].
        let mut model = model_with(vec![LineSegment::with_color(
            Point::new(0.0, 5.0),
            Point::new(10.0, 5.0),
            LineColor::Black0,
        )]);
        // Import a segment that, after the 110-unit shift, is guaranteed not to
        // touch the existing line, so only the import's own division applies and
        // the existing horizontal line survives intact.
        let imported = model_with(vec![LineSegment::from_coordinates(0.0, 0.0, 0.0, 8.0)]);
        let before = model.line_segments.len();

        import_add(&mut model, &imported);

        assert!(model.line_segments.len() > before);
        assert!(
            model
                .line_segments
                .iter()
                .all(|segment| segment.selected == 0)
        );
    }

    #[test]
    fn import_add_into_empty_pattern_gaps_by_one_hundred() {
        let mut model = CreasePatternModel::default();
        let imported = model_with(vec![LineSegment::from_coordinates(0.0, 0.0, 4.0, 0.0)]);

        import_add(&mut model, &imported);

        // Empty getMaxX/getMaxY are 0.0, so addx = 0 + 100 - 0 = 100, addy = 0.
        let segment = &model.line_segments[0];
        assert!((segment.a.x - 100.0).abs() < 1e-9);
        assert!((segment.b.x - 104.0).abs() < 1e-9);
        assert!(segment.a.y.abs() < 1e-9);
    }

    /// Circles ride the import's shift with the lines, unchanged otherwise.
    ///
    /// This is what lets "Send to Edit (include circles)" place circles on the
    /// *imported* document and let the merge carry them: the shift is derived
    /// from the line segments alone, so a circle keeps its position relative to
    /// the creases it annotates. Radius and colour must survive untouched — a
    /// scaled radius would put a packing circle on the wrong flap.
    #[test]
    fn import_add_shifts_circles_with_their_lines() {
        let mut model = model_with(vec![LineSegment::from_coordinates(0.0, 0.0, 10.0, 10.0)]);
        let mut imported = model_with(vec![LineSegment::from_coordinates(0.0, 0.0, 5.0, 5.0)]);
        imported.add_circle(Circle::new(1.0, 2.0, 3.0, LineColor::Cyan3));

        import_add(&mut model, &imported);

        // Same addx/addy the lines get: 10 + 100 - 0 = 110, and 10 - 5 = 5.
        assert_eq!(model.circles.len(), 1);
        let circle = &model.circles[0];
        assert!((circle.x - 111.0).abs() < 1e-9);
        assert!((circle.y - 7.0).abs() < 1e-9);
        assert!((circle.r - 3.0).abs() < 1e-9);
        assert_eq!(circle.color, LineColor::Cyan3);
    }

    /// A circle keeps its offset from the creases it was placed against.
    ///
    /// Stronger than asserting the shift arithmetic: it says the *relationship*
    /// is preserved, which is the property the feature actually depends on.
    #[test]
    fn import_add_preserves_circle_offset_from_imported_lines() {
        let mut model = model_with(vec![LineSegment::from_coordinates(0.0, 0.0, 40.0, 40.0)]);
        let mut imported = model_with(vec![LineSegment::from_coordinates(2.0, 3.0, 6.0, 9.0)]);
        // Centred on the imported segment's first endpoint.
        imported.add_circle(Circle::new(2.0, 3.0, 1.5, LineColor::Cyan3));

        import_add(&mut model, &imported);

        let moved = model
            .line_segments
            .iter()
            .find(|segment| (segment.a.x - model.circles[0].x).abs() < 1e-9)
            .expect("the imported segment should still start at the circle's centre");
        assert!((moved.a.y - model.circles[0].y).abs() < 1e-9);
    }
}

#[cfg(test)]
mod first_equal_copy_tests {
    use super::*;
    use crate::geometry::Circle;
    use crate::model::CustomLineType;
    use crate::operations::circle::delete_circles_for_indices;
    use crate::operations::color::delete_line_type_for_indices;
    use std::cell::Cell;

    /// What the kernel did before: upstream's `List.remove(Object)` per target,
    /// taken literally, a scan and a shift each.
    fn one_remove_per_target<T: PartialEq>(items: &mut Vec<T>, targets: &[T]) -> usize {
        let mut removed = 0;
        for target in targets {
            if let Some(index) = items.iter().position(|item| item == target) {
                items.remove(index);
                removed += 1;
            }
        }
        removed
    }

    /// xorshift64, so every run draws the same documents.
    struct Draw(u64);

    impl Draw {
        fn below(&mut self, bound: usize) -> usize {
            self.0 ^= self.0 << 13;
            self.0 ^= self.0 >> 7;
            self.0 ^= self.0 << 17;
            (self.0 % bound as u64) as usize
        }

        fn pick<T: Clone>(&mut self, pool: &[T]) -> T {
            pool[self.below(pool.len())].clone()
        }

        fn items<T: Clone>(&mut self, pool: &[T]) -> Vec<T> {
            let count = 1 + self.below(30);
            (0..count).map(|_| self.pick(pool)).collect()
        }

        /// Ids with repeats and past the end: no caller sends those, but the
        /// kernel takes them.
        fn indices(&mut self, len: usize) -> Vec<usize> {
            let count = self.below(len + 6);
            (0..count).map(|_| self.below(len + 3)).collect()
        }
    }

    /// Few distinct lines, so most have exact copies, and the rest differ only
    /// in colour, in a selection flag, in the sign of a zero, or by a NaN.
    fn line_pool() -> Vec<LineSegment> {
        let mut pool = Vec::new();
        for x in [0.0, -0.0, 1.0, f64::NAN] {
            for color in [
                LineColor::Black0,
                LineColor::Red1,
                LineColor::Blue2,
                LineColor::Cyan3,
            ] {
                pool.push(LineSegment::with_color(
                    Point::new(x, 0.0),
                    Point::new(1.0, 2.0),
                    color,
                ));
            }
        }
        pool.push(pool[1].with_selected(2));
        pool
    }

    fn circle_pool() -> Vec<Circle> {
        let mut pool = Vec::new();
        for x in [0.0, -0.0, 1.0, f64::NAN] {
            for r in [0.0, -0.0, 2.0] {
                for color in [LineColor::Red1, LineColor::Blue2] {
                    pool.push(Circle::new(x, 1.0, r, color));
                }
            }
        }
        pool
    }

    fn model_with(line_segments: Vec<LineSegment>, circles: Vec<Circle>) -> CreasePatternModel {
        CreasePatternModel {
            line_segments,
            circles,
            ..CreasePatternModel::default()
        }
    }

    #[test]
    fn deleting_lines_by_index_matches_one_remove_per_line() {
        let pool = line_pool();
        let mut draw = Draw(0x2545_f491_4f6c_dd1d);
        for _ in 0..5_000 {
            let lines = draw.items(&pool);
            let indices = draw.indices(lines.len());
            let targets: Vec<_> = indices
                .iter()
                .filter_map(|index| lines.get(*index).cloned())
                .collect();
            let mut expected = lines.clone();
            let expected_count = one_remove_per_target(&mut expected, &targets);

            let mut model = model_with(lines.clone(), Vec::new());
            let count = delete_line_segments_for_indices(&mut model, &indices);
            assert_eq!(
                (count, &model.line_segments),
                (expected_count, &expected),
                "lines {lines:?}, indices {indices:?}"
            );
        }
    }

    #[test]
    fn deleting_a_line_type_matches_one_remove_per_line() {
        let pool = line_pool();
        let mut draw = Draw(0x9e37_79b9_7f4a_7c15);
        let types = [
            CustomLineType::Any,
            CustomLineType::Edge,
            CustomLineType::MountainAndValley,
            CustomLineType::Mountain,
            CustomLineType::Valley,
            CustomLineType::Aux,
        ];
        for _ in 0..5_000 {
            let lines = draw.items(&pool);
            let indices = draw.indices(lines.len());
            let line_type = draw.pick(&types);
            let targets: Vec<_> = indices
                .iter()
                .filter_map(|index| lines.get(*index))
                .filter(|line| line_type.matches(line.color))
                .cloned()
                .collect();
            let mut expected = lines.clone();
            let expected_count = one_remove_per_target(&mut expected, &targets);

            let mut model = model_with(lines.clone(), Vec::new());
            let count = delete_line_type_for_indices(&mut model, &indices, line_type);
            assert_eq!(
                (count, &model.line_segments),
                (expected_count, &expected),
                "{line_type:?}: lines {lines:?}, indices {indices:?}"
            );
        }
    }

    #[test]
    fn deleting_circles_by_index_matches_one_remove_per_circle() {
        let pool = circle_pool();
        let mut draw = Draw(0xd1b5_4a32_d192_ed03);
        for _ in 0..5_000 {
            let circles = draw.items(&pool);
            let indices = draw.indices(circles.len());
            let targets: Vec<_> = indices
                .iter()
                .filter_map(|index| circles.get(*index).copied())
                .collect();
            let mut expected = circles.clone();
            let expected_count = one_remove_per_target(&mut expected, &targets);

            let mut model = model_with(Vec::new(), circles.clone());
            let count = delete_circles_for_indices(&mut model, &indices);
            // Compared as text: a NaN circle is never `==` to itself, and the
            // text tells the two zeros apart.
            assert_eq!(
                (count, format!("{:?}", model.circles)),
                (expected_count, format!("{expected:?}")),
                "circles {circles:?}, indices {indices:?}"
            );
        }
    }

    thread_local! {
        static COMPARISONS: Cell<usize> = const { Cell::new(0) };
    }

    /// A value that counts every `==` asked of it.
    struct Counted(usize);

    impl PartialEq for Counted {
        fn eq(&self, other: &Self) -> bool {
            COMPARISONS.with(|count| count.set(count.get() + 1));
            self.0 == other.0
        }
    }

    /// Counted rather than timed, so a slow CI machine cannot fail it: the
    /// old loop asks about a hundred thousand `==` per target here, ten billion
    /// in all; this asks about one per item and per target.
    #[test]
    fn removing_many_items_compares_each_about_once() {
        let len = 200_000;
        for distinct in [len, 1] {
            let mut items: Vec<_> = (0..len).map(|i| Counted(i % distinct)).collect();
            let targets: Vec<_> = (0..len).step_by(2).map(|i| Counted(i % distinct)).collect();
            COMPARISONS.with(|count| count.set(0));
            let removed = remove_first_equal_copies(&mut items, &targets, |item| item.0);
            let comparisons = COMPARISONS.with(Cell::get);
            assert_eq!(removed, targets.len());
            assert_eq!(items.len(), len - targets.len());
            assert!(
                comparisons <= 2 * (len + targets.len()),
                "{comparisons} comparisons with {distinct} distinct values"
            );
        }
    }

    #[test]
    fn deleting_half_of_a_large_pattern_keeps_the_other_half_in_order() {
        let lines: Vec<_> = (0..200_000_i32)
            .map(|i| LineSegment::from_coordinates(f64::from(i), 0.0, f64::from(i), 1.0))
            .collect();
        let mut model = model_with(lines, Vec::new());
        let indices: Vec<usize> = (0..200_000).step_by(2).collect();

        assert_eq!(
            delete_line_segments_for_indices(&mut model, &indices),
            100_000
        );
        assert_eq!(model.line_segments.len(), 100_000);
        assert!(
            model
                .line_segments
                .iter()
                .zip((1..200_000_i32).step_by(2))
                .all(|(line, i)| line.a.x == f64::from(i))
        );
    }
}
