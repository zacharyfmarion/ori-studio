use oristudio_cp::geometry::{
    Epsilon, FoldMagnitude, Intersection, LineColor, LineSegment, Point,
    determine_line_segment_intersection_with_precision,
};
use oristudio_cp::model::CreasePatternModel;
use oristudio_cp::operations::arrangement::{
    branch_trim, del_v_all, del_v_all_color_change, del_v_among_lines, del_v_at_point,
    del_v_at_point_color_change, del_v_pair, delete_intersecting_or_overlapping_lines_along,
    delete_line_segment_vertex_for_index, delete_line_segments_for_indices,
    delete_overlapping_lines_along, divide_intersections, divide_intersections_fast,
    divide_line_segment_with_new_lines, fix1, fix2, intersect_divide_pair,
    remove_overlapping_lines, remove_overlapping_lines_with_precision,
};
use std::collections::BTreeSet;

#[test]
fn intersect_divide_pair_splits_crossing_segments() {
    let mut model = CreasePatternModel::default();
    model.add_line(Point::new(0.0, 0.0), Point::new(10.0, 0.0), LineColor::Red1);
    model.add_line(
        Point::new(5.0, -5.0),
        Point::new(5.0, 5.0),
        LineColor::Blue2,
    );

    let added = intersect_divide_pair(&mut model, 0, 1);

    assert_eq!(added, 2);
    assert_eq!(model.line_segments.len(), 4);
    assert_segment(
        &model.line_segments[0],
        Point::new(0.0, 0.0),
        Point::new(5.0, 0.0),
        LineColor::Red1,
    );
    assert_segment(
        &model.line_segments[1],
        Point::new(5.0, -5.0),
        Point::new(5.0, 0.0),
        LineColor::Blue2,
    );
    assert_segment(
        &model.line_segments[2],
        Point::new(10.0, 0.0),
        Point::new(5.0, 0.0),
        LineColor::Red1,
    );
    assert_segment(
        &model.line_segments[3],
        Point::new(5.0, 5.0),
        Point::new(5.0, 0.0),
        LineColor::Blue2,
    );
}

#[test]
fn intersect_divide_pair_splits_t_shape_owner_segment() {
    let mut model = CreasePatternModel::default();
    model.add_line(Point::new(0.0, 0.0), Point::new(10.0, 0.0), LineColor::Red1);
    model.add_line(Point::new(5.0, 0.0), Point::new(5.0, 5.0), LineColor::Blue2);

    let added = intersect_divide_pair(&mut model, 0, 1);

    assert_eq!(added, 1);
    assert_eq!(model.line_segments.len(), 3);
    assert_segment(
        &model.line_segments[0],
        Point::new(0.0, 0.0),
        Point::new(5.0, 0.0),
        LineColor::Red1,
    );
    assert_segment(
        &model.line_segments[1],
        Point::new(5.0, 0.0),
        Point::new(5.0, 5.0),
        LineColor::Blue2,
    );
    assert_segment(
        &model.line_segments[2],
        Point::new(10.0, 0.0),
        Point::new(5.0, 0.0),
        LineColor::Red1,
    );
}

#[test]
fn intersect_divide_pair_uses_later_color_for_overlap_piece() {
    let mut model = CreasePatternModel::default();
    model.add_line(Point::new(0.0, 0.0), Point::new(10.0, 0.0), LineColor::Red1);
    model.add_line(
        Point::new(5.0, 0.0),
        Point::new(15.0, 0.0),
        LineColor::Blue2,
    );

    let added = intersect_divide_pair(&mut model, 0, 1);

    assert_eq!(added, 1);
    assert_eq!(model.line_segments.len(), 3);
    assert_segment(
        &model.line_segments[0],
        Point::new(0.0, 0.0),
        Point::new(5.0, 0.0),
        LineColor::Red1,
    );
    assert_segment(
        &model.line_segments[1],
        Point::new(10.0, 0.0),
        Point::new(15.0, 0.0),
        LineColor::Blue2,
    );
    assert_segment(
        &model.line_segments[2],
        Point::new(10.0, 0.0),
        Point::new(5.0, 0.0),
        LineColor::Blue2,
    );
}

#[test]
fn divide_intersections_arranges_crossing_segments() {
    let mut model = CreasePatternModel::default();
    model.add_line(Point::new(0.0, 0.0), Point::new(10.0, 0.0), LineColor::Red1);
    model.add_line(
        Point::new(5.0, -5.0),
        Point::new(5.0, 5.0),
        LineColor::Blue2,
    );

    divide_intersections(&mut model).expect("not cancellable in a test");

    assert_eq!(model.line_segments.len(), 4);
    assert!(contains_segment(
        &model,
        Point::new(0.0, 0.0),
        Point::new(5.0, 0.0),
        LineColor::Red1,
    ));
    assert!(contains_segment(
        &model,
        Point::new(10.0, 0.0),
        Point::new(5.0, 0.0),
        LineColor::Red1,
    ));
    assert!(contains_segment(
        &model,
        Point::new(5.0, -5.0),
        Point::new(5.0, 0.0),
        LineColor::Blue2,
    ));
    assert!(contains_segment(
        &model,
        Point::new(5.0, 5.0),
        Point::new(5.0, 0.0),
        LineColor::Blue2,
    ));
}

#[test]
fn divide_intersections_fast_splits_new_and_existing_crossing_lines() {
    let mut model = CreasePatternModel::default();
    model.add_line(Point::new(0.0, 0.0), Point::new(10.0, 0.0), LineColor::Red1);
    model.add_line(
        Point::new(5.0, -5.0),
        Point::new(5.0, 5.0),
        LineColor::Blue2,
    );
    let mut to_delete = BTreeSet::new();

    let intersection = divide_intersections_fast(&mut model, 1, 0, &mut to_delete);

    assert_eq!(
        intersection,
        oristudio_cp::geometry::Intersection::Intersects1
    );
    assert!(to_delete.is_empty());
    assert_eq!(model.line_segments.len(), 4);
    assert_segment(
        &model.line_segments[0],
        Point::new(0.0, 0.0),
        Point::new(5.0, 0.0),
        LineColor::Red1,
    );
    assert_segment(
        &model.line_segments[1],
        Point::new(5.0, -5.0),
        Point::new(5.0, 0.0),
        LineColor::Blue2,
    );
    assert_segment(
        &model.line_segments[2],
        Point::new(5.0, 0.0),
        Point::new(5.0, 5.0),
        LineColor::Blue2,
    );
    assert_segment(
        &model.line_segments[3],
        Point::new(5.0, 0.0),
        Point::new(10.0, 0.0),
        LineColor::Red1,
    );
}

#[test]
fn divide_intersections_fast_preserves_cyan_auxiliary_split_rules() {
    let mut model = CreasePatternModel::default();
    model.add_line(Point::new(0.0, 0.0), Point::new(10.0, 0.0), LineColor::Red1);
    model.add_line(Point::new(5.0, 0.0), Point::new(5.0, 5.0), LineColor::Cyan3);
    let mut to_delete = BTreeSet::new();

    let intersection = divide_intersections_fast(&mut model, 1, 0, &mut to_delete);

    assert_eq!(
        intersection,
        oristudio_cp::geometry::Intersection::NoIntersection0
    );
    assert!(to_delete.is_empty());
    assert_eq!(model.line_segments.len(), 2);
    assert_segment(
        &model.line_segments[0],
        Point::new(0.0, 0.0),
        Point::new(10.0, 0.0),
        LineColor::Red1,
    );
    assert_segment(
        &model.line_segments[1],
        Point::new(5.0, 0.0),
        Point::new(5.0, 5.0),
        LineColor::Cyan3,
    );
}

#[test]
fn divide_intersections_fast_splits_parallel_overlap_with_new_line_color() {
    let mut model = CreasePatternModel::default();
    model.add_line(
        Point::new(0.0, 0.0),
        Point::new(10.0, 0.0),
        LineColor::Blue2,
    );
    model.add_line(Point::new(5.0, 0.0), Point::new(15.0, 0.0), LineColor::Red1);
    let mut to_delete = BTreeSet::new();

    let intersection = divide_intersections_fast(&mut model, 1, 0, &mut to_delete);

    assert_eq!(
        intersection,
        oristudio_cp::geometry::Intersection::ParallelS1StartOverlapsS2End373
    );
    assert!(to_delete.is_empty());
    assert_eq!(model.line_segments.len(), 3);
    assert_segment(
        &model.line_segments[0],
        Point::new(0.0, 0.0),
        Point::new(5.0, 0.0),
        LineColor::Blue2,
    );
    assert_segment(
        &model.line_segments[1],
        Point::new(10.0, 0.0),
        Point::new(15.0, 0.0),
        LineColor::Red1,
    );
    assert_segment(
        &model.line_segments[2],
        Point::new(5.0, 0.0),
        Point::new(10.0, 0.0),
        LineColor::Red1,
    );
}

#[test]
fn divide_line_segment_with_new_lines_splits_inserted_line_against_existing_lines() {
    let mut model = CreasePatternModel::default();
    model.add_line(Point::new(0.0, 0.0), Point::new(10.0, 0.0), LineColor::Red1);
    model.add_line(
        Point::new(5.0, -5.0),
        Point::new(5.0, 5.0),
        LineColor::Blue2,
    );

    divide_line_segment_with_new_lines(&mut model, 1, 2);

    assert_eq!(model.line_segments.len(), 4);
    assert!(contains_segment(
        &model,
        Point::new(0.0, 0.0),
        Point::new(5.0, 0.0),
        LineColor::Red1,
    ));
    assert!(contains_segment(
        &model,
        Point::new(5.0, 0.0),
        Point::new(10.0, 0.0),
        LineColor::Red1,
    ));
    assert!(contains_segment(
        &model,
        Point::new(5.0, -5.0),
        Point::new(5.0, 0.0),
        LineColor::Blue2,
    ));
    assert!(contains_segment(
        &model,
        Point::new(5.0, 0.0),
        Point::new(5.0, 5.0),
        LineColor::Blue2,
    ));
}

#[test]
fn divide_line_segment_with_new_lines_deletes_existing_exact_duplicate() {
    let mut model = CreasePatternModel::default();
    model.add_line(Point::new(0.0, 0.0), Point::new(10.0, 0.0), LineColor::Red1);
    model.add_line(
        Point::new(10.0, 0.0),
        Point::new(0.0, 0.0),
        LineColor::Blue2,
    );

    divide_line_segment_with_new_lines(&mut model, 1, 2);

    assert_eq!(model.line_segments.len(), 1);
    assert_segment(
        &model.line_segments[0],
        Point::new(10.0, 0.0),
        Point::new(0.0, 0.0),
        LineColor::Blue2,
    );
}

#[test]
fn delete_line_segment_vertex_for_index_removes_line_and_cleans_straight_vertex() {
    let mut model = CreasePatternModel::default();
    model.add_line(Point::new(0.0, 0.0), Point::new(10.0, 0.0), LineColor::Red1);
    model.add_line(
        Point::new(10.0, 0.0),
        Point::new(20.0, 0.0),
        LineColor::Red1,
    );
    model.add_line(
        Point::new(10.0, 0.0),
        Point::new(10.0, 5.0),
        LineColor::Blue2,
    );

    assert!(delete_line_segment_vertex_for_index(&mut model, 2));

    assert_eq!(model.line_segments.len(), 1);
    assert_segment(
        &model.line_segments[0],
        Point::new(0.0, 0.0),
        Point::new(20.0, 0.0),
        LineColor::Red1,
    );
}

#[test]
fn delete_line_segments_for_indices_removes_resolved_lines_without_vertex_cleanup() {
    let mut model = CreasePatternModel::default();
    model.add_line(Point::new(0.0, 0.0), Point::new(1.0, 0.0), LineColor::Red1);
    model.add_line(Point::new(0.0, 1.0), Point::new(1.0, 1.0), LineColor::Blue2);
    model.add_line(
        Point::new(0.0, 2.0),
        Point::new(1.0, 2.0),
        LineColor::Black0,
    );

    let deleted = delete_line_segments_for_indices(&mut model, &[0, 2]);

    assert_eq!(deleted, 2);
    assert_eq!(model.line_segments.len(), 1);
    assert_segment(
        &model.line_segments[0],
        Point::new(0.0, 1.0),
        Point::new(1.0, 1.0),
        LineColor::Blue2,
    );
}

#[test]
fn delete_overlapping_lines_along_removes_only_overlapping_segments() {
    let mut model = CreasePatternModel::default();
    model.add_line(Point::new(0.0, 0.0), Point::new(10.0, 0.0), LineColor::Red1);
    model.add_line(
        Point::new(5.0, -5.0),
        Point::new(5.0, 5.0),
        LineColor::Blue2,
    );
    model.add_line(
        Point::new(0.0, 1.0),
        Point::new(10.0, 1.0),
        LineColor::Cyan3,
    );
    let selection = LineSegment::with_color(
        Point::new(2.0, 0.0),
        Point::new(8.0, 0.0),
        LineColor::Black0,
    );

    assert!(delete_overlapping_lines_along(&mut model, &selection));

    assert_eq!(model.line_segments.len(), 2);
    assert!(contains_segment(
        &model,
        Point::new(5.0, -5.0),
        Point::new(5.0, 5.0),
        LineColor::Blue2,
    ));
    assert!(contains_segment(
        &model,
        Point::new(0.0, 1.0),
        Point::new(10.0, 1.0),
        LineColor::Cyan3,
    ));
}

#[test]
fn delete_intersecting_or_overlapping_lines_along_removes_crossing_segments_too() {
    let mut model = CreasePatternModel::default();
    model.add_line(Point::new(0.0, 0.0), Point::new(10.0, 0.0), LineColor::Red1);
    model.add_line(
        Point::new(5.0, -5.0),
        Point::new(5.0, 5.0),
        LineColor::Blue2,
    );
    model.add_line(
        Point::new(0.0, 1.0),
        Point::new(10.0, 1.0),
        LineColor::Cyan3,
    );
    let selection = LineSegment::with_color(
        Point::new(2.0, 0.0),
        Point::new(8.0, 0.0),
        LineColor::Black0,
    );

    assert!(delete_intersecting_or_overlapping_lines_along(
        &mut model, &selection
    ));

    assert_eq!(model.line_segments.len(), 1);
    assert_segment(
        &model.line_segments[0],
        Point::new(0.0, 1.0),
        Point::new(10.0, 1.0),
        LineColor::Cyan3,
    );
}

#[test]
fn del_v_at_point_merges_straight_same_color_pair_and_preserves_false_return() {
    let mut model = CreasePatternModel::default();
    model.add_line(Point::new(0.0, 0.0), Point::new(10.0, 0.0), LineColor::Red1);
    model.add_line(
        Point::new(10.0, 0.0),
        Point::new(20.0, 0.0),
        LineColor::Red1,
    );

    let result = del_v_at_point(&mut model, Point::new(10.0, 0.0), 0.000001, 0.000001);

    assert!(!result);
    assert_eq!(model.line_segments.len(), 1);
    assert_segment(
        &model.line_segments[0],
        Point::new(0.0, 0.0),
        Point::new(20.0, 0.0),
        LineColor::Red1,
    );
}

#[test]
fn del_v_at_point_color_change_uses_first_original_color_like_oriedita() {
    let mut model = CreasePatternModel::default();
    model.add_line(
        Point::new(0.0, 0.0),
        Point::new(10.0, 0.0),
        LineColor::Black0,
    );
    model.add_line(
        Point::new(10.0, 0.0),
        Point::new(20.0, 0.0),
        LineColor::Red1,
    );

    let result = del_v_at_point_color_change(&mut model, Point::new(10.0, 0.0), 0.000001, 0.000001);

    assert!(!result);
    assert_eq!(model.line_segments.len(), 1);
    assert_segment(
        &model.line_segments[0],
        Point::new(0.0, 0.0),
        Point::new(20.0, 0.0),
        LineColor::Black0,
    );
}

#[test]
fn del_v_pair_uses_oriedita_color_matrix() {
    let mut model = CreasePatternModel::default();
    let first =
        LineSegment::with_color(Point::new(0.0, 0.0), Point::new(10.0, 0.0), LineColor::Red1);
    let second = LineSegment::with_color(
        Point::new(10.0, 0.0),
        Point::new(20.0, 0.0),
        LineColor::Blue2,
    );
    model.add_line_segment(first.clone());
    model.add_line_segment(second.clone());

    let new_line = del_v_pair(&mut model, &first, &second).expect("merge should happen");

    assert_segment(
        &new_line,
        Point::new(0.0, 0.0),
        Point::new(20.0, 0.0),
        LineColor::Black0,
    );
    assert_eq!(model.line_segments, vec![new_line]);
}

#[test]
fn del_v_all_merges_same_color_crease_pairs() {
    let mut model = CreasePatternModel::default();
    model.add_line(Point::new(0.0, 0.0), Point::new(10.0, 0.0), LineColor::Red1);
    model.add_line(
        Point::new(10.0, 0.0),
        Point::new(20.0, 0.0),
        LineColor::Red1,
    );

    del_v_all(&mut model);

    assert_eq!(model.line_segments.len(), 1);
    assert_segment(
        &model.line_segments[0],
        Point::new(0.0, 0.0),
        Point::new(20.0, 0.0),
        LineColor::Red1,
    );
}

/// The shape of the report: a square sheet with an aux diagonal left in five
/// pieces, nothing else meeting it between the corners. Upstream's sweep never
/// sees aux lines, so this used to be a no-op.
#[test]
fn del_v_all_merges_a_collinear_chain_of_aux_lines() {
    let third = 800.0 / 7.0;
    let mut model = CreasePatternModel::default();
    for (a, b) in [
        ((-200.0, 200.0), (200.0, 200.0)),
        ((200.0, 200.0), (200.0, -200.0)),
        ((200.0, -200.0), (-200.0, -200.0)),
        ((-200.0, -200.0), (-200.0, 200.0)),
    ] {
        model.add_line(
            Point::new(a.0, a.1),
            Point::new(b.0, b.1),
            LineColor::Black0,
        );
    }
    for (a, b) in [
        ((-200.0, -200.0), (0.0, 0.0)),
        ((0.0, 0.0), (80.0, 80.0)),
        ((150.0, 150.0), (200.0, 200.0)),
        ((third, third), (150.0, 150.0)),
        ((80.0, 80.0), (third, third)),
    ] {
        model.add_line(Point::new(a.0, a.1), Point::new(b.0, b.1), LineColor::Cyan3);
    }

    del_v_all(&mut model);

    assert_eq!(model.line_segments.len(), 5);
    assert!(contains_span(
        &model,
        Point::new(-200.0, -200.0),
        Point::new(200.0, 200.0),
        LineColor::Cyan3,
    ));
}

#[test]
fn del_v_all_color_change_merges_aux_runs_too() {
    let mut model = CreasePatternModel::default();
    model.add_line(
        Point::new(0.0, 0.0),
        Point::new(10.0, 0.0),
        LineColor::Cyan3,
    );
    model.add_line(
        Point::new(10.0, 0.0),
        Point::new(20.0, 0.0),
        LineColor::Cyan3,
    );

    del_v_all_color_change(&mut model);

    assert_eq!(model.line_segments.len(), 1);
    assert!(contains_span(
        &model,
        Point::new(0.0, 0.0),
        Point::new(20.0, 0.0),
        LineColor::Cyan3,
    ));
}

/// The aux pass counts every line at a vertex, as Delete Vertex does at one
/// point: a crease ending on the aux line keeps it split there.
#[test]
fn del_v_all_keeps_an_aux_vertex_a_crease_ends_on() {
    let mut model = CreasePatternModel::default();
    model.add_line(
        Point::new(0.0, 0.0),
        Point::new(10.0, 0.0),
        LineColor::Cyan3,
    );
    model.add_line(
        Point::new(10.0, 0.0),
        Point::new(20.0, 0.0),
        LineColor::Cyan3,
    );
    model.add_line(
        Point::new(10.0, 0.0),
        Point::new(10.0, 10.0),
        LineColor::Red1,
    );
    let before = model.line_segments.clone();

    del_v_all(&mut model);
    assert_eq!(model.line_segments, before);

    del_v_all_color_change(&mut model);
    assert_eq!(model.line_segments, before);
}

#[test]
fn del_v_all_keeps_an_aux_corner_and_an_aux_line_meeting_a_crease() {
    let mut corner = CreasePatternModel::default();
    corner.add_line(
        Point::new(0.0, 0.0),
        Point::new(10.0, 0.0),
        LineColor::Cyan3,
    );
    corner.add_line(
        Point::new(10.0, 0.0),
        Point::new(10.0, 10.0),
        LineColor::Cyan3,
    );
    let corner_before = corner.line_segments.clone();
    del_v_all(&mut corner);
    assert_eq!(corner.line_segments, corner_before);

    // Collinear, but an aux line and a crease are never one line, in either
    // variant.
    let mut mixed = CreasePatternModel::default();
    mixed.add_line(
        Point::new(0.0, 0.0),
        Point::new(10.0, 0.0),
        LineColor::Cyan3,
    );
    mixed.add_line(
        Point::new(10.0, 0.0),
        Point::new(20.0, 0.0),
        LineColor::Red1,
    );
    let mixed_before = mixed.line_segments.clone();
    del_v_all(&mut mixed);
    assert_eq!(mixed.line_segments, mixed_before);
    del_v_all_color_change(&mut mixed);
    assert_eq!(mixed.line_segments, mixed_before);
}

/// An aux line drawn up the middle in `pieces`, and a crease across it.
fn aux_line_with_a_crease_across(
    pieces: &[f64],
    crease: [(f64, f64); 2],
) -> (CreasePatternModel, Vec<LineSegment>) {
    let mut model = CreasePatternModel::default();
    for ends in pieces.windows(2) {
        model.add_line(
            Point::new(10.0, ends[0]),
            Point::new(10.0, ends[1]),
            LineColor::Cyan3,
        );
    }
    let [a, b] = crease.map(|(x, y)| Point::new(x, y));
    model.add_line(a, b, LineColor::Red1);
    let drawn = model.line_segments.clone();
    (model, drawn)
}

type Sweep = fn(&mut CreasePatternModel);
const SWEEPS: [Sweep; 3] = [del_v_all, del_v_all_color_change, |model| {
    let every_line: Vec<usize> = (0..model.line_segments.len()).collect();
    del_v_among_lines(model, &every_line);
}];

/// A crease that crosses an aux line cuts the aux line and stays whole, so the
/// aux line's cut is the only point at the crossing. Taking it out left nothing
/// there to snap to.
#[test]
fn del_v_all_keeps_an_aux_line_cut_where_a_crease_crosses_it() {
    for crease in [[(0.0, 0.0), (20.0, 0.0)], [(0.0, 7.0), (30.0, -14.0)]] {
        let (model, drawn) = aux_line_with_a_crease_across(&[-10.0, 0.0, 10.0], crease);
        for sweep in SWEEPS {
            let mut swept = model.clone();
            sweep(&mut swept);
            assert_eq!(swept.line_segments, drawn, "{crease:?}");
        }
    }
}

/// Only the crossing stays: the aux line's other vertices still go, and so does
/// the crease's own, where the aux line is all that meets it.
#[test]
fn del_v_all_takes_every_other_vertex_off_a_crossed_aux_line() {
    let (mut model, _) =
        aux_line_with_a_crease_across(&[-10.0, -5.0, 0.0, 3.0, 10.0], [(0.0, 0.0), (10.0, 0.0)]);
    model.add_line(
        Point::new(10.0, 0.0),
        Point::new(20.0, 0.0),
        LineColor::Red1,
    );

    for sweep in SWEEPS {
        let mut swept = model.clone();
        sweep(&mut swept);
        assert_eq!(swept.line_segments.len(), 3);
        for (a, b, color) in [
            ((10.0, -10.0), (10.0, 0.0), LineColor::Cyan3),
            ((10.0, 0.0), (10.0, 10.0), LineColor::Cyan3),
            ((0.0, 0.0), (20.0, 0.0), LineColor::Red1),
        ] {
            assert!(contains_span(
                &swept,
                Point::new(a.0, a.1),
                Point::new(b.0, b.1),
                color,
            ));
        }
    }
}

/// A crease traced along an aux line covers its vertices without crossing it,
/// so they are as extra as they were before.
#[test]
fn del_v_all_merges_an_aux_line_under_a_crease_along_it() {
    for crease in [[(10.0, -10.0), (10.0, 10.0)], [(10.0, -4.0), (10.0, 30.0)]] {
        let (model, _) = aux_line_with_a_crease_across(&[-10.0, 0.0, 10.0], crease);
        for sweep in SWEEPS {
            let mut swept = model.clone();
            sweep(&mut swept);
            assert_eq!(swept.line_segments.len(), 2, "{crease:?}");
            assert!(contains_span(
                &swept,
                Point::new(10.0, -10.0),
                Point::new(10.0, 10.0),
                LineColor::Cyan3,
            ));
        }
    }
}

/// A file that rounds its coordinates leaves the crease a hair off the aux
/// line's cut. As near as the kernel welds two points, it still crosses there;
/// a crease that crosses elsewhere does not keep this vertex.
#[test]
fn del_v_all_keeps_a_crossing_within_the_weld_distance_only() {
    let pieces_left = |offset: f64| {
        let (mut model, _) =
            aux_line_with_a_crease_across(&[-10.0, 0.0, 10.0], [(0.0, offset), (20.0, offset)]);
        del_v_all(&mut model);
        let is_aux = |line: &&LineSegment| line.color == LineColor::Cyan3;
        model.line_segments.iter().filter(is_aux).count()
    };
    assert_eq!(pieces_left(Epsilon::POINT / 2.0), 2);
    assert_eq!(pieces_left(-Epsilon::POINT / 2.0), 2);
    assert_eq!(pieces_left(Epsilon::POINT * 4.0), 1);
}

/// The automatic clean-ups pass only the lines they made. A crease the user
/// drew crosses those just the same.
#[test]
fn del_v_among_lines_sees_a_crossing_crease_outside_the_set() {
    let (mut model, drawn) =
        aux_line_with_a_crease_across(&[-10.0, 0.0, 10.0], [(0.0, 0.0), (20.0, 0.0)]);
    del_v_among_lines(&mut model, &[0, 1]);
    assert_eq!(model.line_segments, drawn);
}

#[test]
fn del_v_among_lines_merges_a_pair_inside_the_set() {
    let mut model = CreasePatternModel::default();
    model.add_line(Point::new(0.0, 0.0), Point::new(10.0, 0.0), LineColor::Red1);
    model.add_line(
        Point::new(10.0, 0.0),
        Point::new(20.0, 0.0),
        LineColor::Red1,
    );

    del_v_among_lines(&mut model, &[0, 1]);

    assert_eq!(model.line_segments.len(), 1);
    assert_segment(
        &model.line_segments[0],
        Point::new(0.0, 0.0),
        Point::new(20.0, 0.0),
        LineColor::Red1,
    );
}

/// The crease pass removes the red pair and appends its merge, which shifts the
/// aux pieces down to indices 0 and 1, where the red pair's flags used to be.
/// The scope has to shift with them, or the aux pair would inherit "in set".
#[test]
fn del_v_among_lines_scope_follows_the_segments_into_the_aux_pass() {
    let mut model = CreasePatternModel::default();
    model.add_line(Point::new(0.0, 0.0), Point::new(10.0, 0.0), LineColor::Red1);
    model.add_line(
        Point::new(10.0, 0.0),
        Point::new(20.0, 0.0),
        LineColor::Red1,
    );
    model.add_line(
        Point::new(0.0, 5.0),
        Point::new(10.0, 5.0),
        LineColor::Cyan3,
    );
    model.add_line(
        Point::new(10.0, 5.0),
        Point::new(20.0, 5.0),
        LineColor::Cyan3,
    );

    let mut creases_only = model.clone();
    del_v_among_lines(&mut creases_only, &[0, 1]);
    assert_eq!(creases_only.line_segments.len(), 3);
    assert!(contains_span(
        &creases_only,
        Point::new(0.0, 0.0),
        Point::new(20.0, 0.0),
        LineColor::Red1,
    ));

    let mut everything = model;
    del_v_among_lines(&mut everything, &[0, 1, 2, 3]);
    assert_eq!(everything.line_segments.len(), 2);
    assert!(contains_span(
        &everything,
        Point::new(0.0, 5.0),
        Point::new(20.0, 5.0),
        LineColor::Cyan3,
    ));
}

#[test]
fn del_v_among_lines_leaves_a_pair_outside_the_set() {
    let mut model = CreasePatternModel::default();
    model.add_line(Point::new(0.0, 0.0), Point::new(10.0, 0.0), LineColor::Red1);
    model.add_line(
        Point::new(10.0, 0.0),
        Point::new(20.0, 0.0),
        LineColor::Red1,
    );
    model.add_line(Point::new(0.0, 5.0), Point::new(10.0, 5.0), LineColor::Red1);
    model.add_line(
        Point::new(10.0, 5.0),
        Point::new(20.0, 5.0),
        LineColor::Red1,
    );
    let before = model.line_segments.clone();

    del_v_among_lines(&mut model, &[2, 3]);

    // The y=0 pair is untouched, in place; only the y=5 pair merged.
    assert_eq!(model.line_segments.len(), 3);
    assert_eq!(model.line_segments[0], before[0]);
    assert_eq!(model.line_segments[1], before[1]);
    assert_segment(
        &model.line_segments[2],
        Point::new(0.0, 5.0),
        Point::new(20.0, 5.0),
        LineColor::Red1,
    );
}

#[test]
fn del_v_among_lines_keeps_the_vertex_where_the_set_meets_the_rest() {
    let mut model = CreasePatternModel::default();
    model.add_line(Point::new(0.0, 0.0), Point::new(10.0, 0.0), LineColor::Red1);
    model.add_line(
        Point::new(10.0, 0.0),
        Point::new(20.0, 0.0),
        LineColor::Red1,
    );
    let before = model.line_segments.clone();

    // One crease of the pair is in the set, the other is the user's own.
    del_v_among_lines(&mut model, &[1]);

    assert_eq!(model.line_segments, before);
}

#[test]
fn del_v_among_lines_collapses_a_collinear_chain_inside_the_set() {
    let mut model = CreasePatternModel::default();
    model.add_line(
        Point::new(0.0, 0.0),
        Point::new(10.0, 0.0),
        LineColor::Blue2,
    );
    model.add_line(
        Point::new(10.0, 0.0),
        Point::new(20.0, 0.0),
        LineColor::Blue2,
    );
    model.add_line(
        Point::new(20.0, 0.0),
        Point::new(30.0, 0.0),
        LineColor::Blue2,
    );
    // Out of range, so ignored rather than a panic.
    del_v_among_lines(&mut model, &[0, 1, 2, 99]);

    assert_eq!(model.line_segments.len(), 1);
    // Which way round the merged crease runs is upstream's pair-order quirk
    // (`replace_line_in_vertex_groups`), not this sweep's business.
    let merged = &model.line_segments[0];
    let mut ends = [merged.a, merged.b];
    ends.sort_by(|p, q| p.x.total_cmp(&q.x));
    assert_eq!(ends, [Point::new(0.0, 0.0), Point::new(30.0, 0.0)]);
    assert_eq!(merged.color, LineColor::Blue2);
}

#[test]
fn del_v_all_color_change_uses_pair_color_matrix() {
    let mut model = CreasePatternModel::default();
    model.add_line(Point::new(0.0, 0.0), Point::new(10.0, 0.0), LineColor::Red1);
    model.add_line(
        Point::new(10.0, 0.0),
        Point::new(20.0, 0.0),
        LineColor::Blue2,
    );

    del_v_all_color_change(&mut model);

    assert_eq!(model.line_segments.len(), 1);
    assert_segment(
        &model.line_segments[0],
        Point::new(0.0, 0.0),
        Point::new(20.0, 0.0),
        LineColor::Black0,
    );
}

#[test]
fn branch_trim_matches_oriedita_restart_quirk_for_dangling_chain() {
    let mut model = CreasePatternModel::default();
    model.add_line(Point::new(0.0, 0.0), Point::new(10.0, 0.0), LineColor::Red1);
    model.add_line(
        Point::new(10.0, 0.0),
        Point::new(20.0, 0.0),
        LineColor::Red1,
    );
    model.add_line(
        Point::new(20.0, 0.0),
        Point::new(30.0, 0.0),
        LineColor::Red1,
    );

    branch_trim(&mut model);

    assert_eq!(model.line_segments.len(), 1);
    assert_segment(
        &model.line_segments[0],
        Point::new(10.0, 0.0),
        Point::new(20.0, 0.0),
        LineColor::Red1,
    );
}

#[test]
fn fix1_deletes_exact_duplicate_and_uses_later_color() {
    let mut model = CreasePatternModel::default();
    model.add_line(Point::new(0.0, 0.0), Point::new(10.0, 0.0), LineColor::Red1);
    model.add_line(
        Point::new(10.0, 0.0),
        Point::new(0.0, 0.0),
        LineColor::Blue2,
    );

    assert!(fix1(&mut model));

    assert_eq!(model.line_segments.len(), 1);
    assert_segment(
        &model.line_segments[0],
        Point::new(0.0, 0.0),
        Point::new(10.0, 0.0),
        LineColor::Blue2,
    );
}

#[test]
fn fix1_selects_partially_overlapping_non_cyan_lines() {
    let mut model = CreasePatternModel::default();
    model.add_line(Point::new(0.0, 0.0), Point::new(10.0, 0.0), LineColor::Red1);
    model.add_line(
        Point::new(5.0, 0.0),
        Point::new(15.0, 0.0),
        LineColor::Blue2,
    );

    assert!(!fix1(&mut model));

    assert_eq!(model.line_segments[0].selected, 2);
    assert_eq!(model.line_segments[1].selected, 2);
}

#[test]
fn fix2_splits_near_t_intersections_and_appends_segments_like_oriedita() {
    let mut model = CreasePatternModel::default();
    model.add_line(Point::new(0.0, 0.0), Point::new(10.0, 0.0), LineColor::Red1);
    model.add_line(Point::new(5.0, 0.0), Point::new(5.0, 5.0), LineColor::Blue2);

    fix2(&mut model);

    assert_eq!(model.line_segments.len(), 3);
    assert_segment(
        &model.line_segments[0],
        Point::new(5.0, 0.0),
        Point::new(5.0, 5.0),
        LineColor::Blue2,
    );
    assert_segment(
        &model.line_segments[1],
        Point::new(0.0, 0.0),
        Point::new(5.0, 0.0),
        LineColor::Red1,
    );
    assert_segment(
        &model.line_segments[2],
        Point::new(5.0, 0.0),
        Point::new(10.0, 0.0),
        LineColor::Red1,
    );
}

#[test]
fn overlapping_line_removal_keeps_first_matching_segment() {
    let mut model = CreasePatternModel::default();
    model.add_line(Point::new(0.0, 0.0), Point::new(10.0, 0.0), LineColor::Red1);
    model.add_line(
        Point::new(10.0, 0.0),
        Point::new(0.0, 0.0),
        LineColor::Blue2,
    );
    model.add_line(
        Point::new(0.0, 0.0),
        Point::new(0.0, 10.0),
        LineColor::Cyan3,
    );

    remove_overlapping_lines(&mut model);

    assert_eq!(model.line_segments.len(), 2);
    assert_eq!(model.line_segments[0].color, LineColor::Red1);
    assert_eq!(model.line_segments[0].a, Point::new(0.0, 0.0));
    assert_eq!(model.line_segments[0].b, Point::new(10.0, 0.0));
    assert_eq!(model.line_segments[1].color, LineColor::Cyan3);
}

#[test]
fn overlapping_line_removal_uses_requested_precision() {
    let mut model = CreasePatternModel::default();
    model.add_line_segment(LineSegment::from_coordinates(0.0, 0.0, 10.0, 0.0));
    model.add_line_segment(LineSegment::from_coordinates(0.0001, 0.0, 10.0001, 0.0));

    remove_overlapping_lines_with_precision(&mut model, 0.001);

    assert_eq!(model.line_segments.len(), 1);
}

/// Fold angles are an Ori Studio addition to a ported operation, so this
/// behaviour has no upstream to check against — Oriedita creases are always
/// +/-180. The rule: merge losslessly when both sides agree, leave the vertex
/// alone when they do not, because two creases at different fold angles are
/// genuinely two creases.
#[test]
fn del_v_all_preserves_a_shared_fold_angle_and_refuses_a_mixed_one() {
    let sixty = FoldMagnitude::from_degrees(60.0).expect("60 is a valid magnitude");
    let ninety = FoldMagnitude::from_degrees(90.0).expect("90 is a valid magnitude");

    let mountain = |a: Point, b: Point, magnitude: Option<FoldMagnitude>| LineSegment {
        fold_magnitude: magnitude,
        ..LineSegment::with_color(a, b, LineColor::Red1)
    };

    // Same angle: one crease, drawn as two. Merges, and keeps the angle.
    let mut same = CreasePatternModel::default();
    same.add_line_segment(mountain(
        Point::new(0.0, 0.0),
        Point::new(10.0, 0.0),
        Some(sixty),
    ));
    same.add_line_segment(mountain(
        Point::new(10.0, 0.0),
        Point::new(20.0, 0.0),
        Some(sixty),
    ));
    del_v_all(&mut same);
    assert_eq!(same.line_segments.len(), 1);
    assert_eq!(same.line_segments[0].fold_magnitude, Some(sixty));

    // Different angles: genuinely a vertex. Left alone rather than flattened
    // to one angle or to a classic 180.
    let mut mixed = CreasePatternModel::default();
    mixed.add_line_segment(mountain(
        Point::new(0.0, 0.0),
        Point::new(10.0, 0.0),
        Some(sixty),
    ));
    mixed.add_line_segment(mountain(
        Point::new(10.0, 0.0),
        Point::new(20.0, 0.0),
        Some(ninety),
    ));
    del_v_all(&mut mixed);
    assert_eq!(mixed.line_segments.len(), 2);

    // A fold angle against a classic crease is the same disagreement: 60 is not
    // 180, so the vertex stays.
    let mut against_classic = CreasePatternModel::default();
    against_classic.add_line_segment(mountain(
        Point::new(0.0, 0.0),
        Point::new(10.0, 0.0),
        Some(sixty),
    ));
    against_classic.add_line_segment(mountain(Point::new(10.0, 0.0), Point::new(20.0, 0.0), None));
    del_v_all(&mut against_classic);
    assert_eq!(against_classic.line_segments.len(), 2);
}

/// `DeletePoint` is this same merge applied to one vertex, so it follows the
/// same rule. The two disagreeing would be a defect rather than a distinction.
#[test]
fn del_v_at_point_follows_the_same_fold_angle_rule() {
    let sixty = FoldMagnitude::from_degrees(60.0).expect("60 is a valid magnitude");
    let ninety = FoldMagnitude::from_degrees(90.0).expect("90 is a valid magnitude");
    let mountain = |a: Point, b: Point, magnitude: Option<FoldMagnitude>| LineSegment {
        fold_magnitude: magnitude,
        ..LineSegment::with_color(a, b, LineColor::Red1)
    };
    let vertex = Point::new(10.0, 0.0);

    let mut same = CreasePatternModel::default();
    same.add_line_segment(mountain(Point::new(0.0, 0.0), vertex, Some(sixty)));
    same.add_line_segment(mountain(vertex, Point::new(20.0, 0.0), Some(sixty)));
    del_v_at_point(&mut same, vertex, 1.0, 1e-6);
    assert_eq!(same.line_segments.len(), 1);
    assert_eq!(same.line_segments[0].fold_magnitude, Some(sixty));

    let mut mixed = CreasePatternModel::default();
    mixed.add_line_segment(mountain(Point::new(0.0, 0.0), vertex, Some(sixty)));
    mixed.add_line_segment(mountain(vertex, Point::new(20.0, 0.0), Some(ninety)));
    del_v_at_point(&mut mixed, vertex, 1.0, 1e-6);
    assert_eq!(mixed.line_segments.len(), 2);
}

/// Every Oriedita document is all-classic, so the whole fold-angle rule has to
/// be invisible to it — this is the case the parity oracle exercises.
#[test]
fn del_v_all_is_unchanged_for_documents_without_fold_angles() {
    let mut model = CreasePatternModel::default();
    model.add_line_segment(LineSegment::with_color(
        Point::new(0.0, 0.0),
        Point::new(10.0, 0.0),
        LineColor::Red1,
    ));
    model.add_line_segment(LineSegment::with_color(
        Point::new(10.0, 0.0),
        Point::new(20.0, 0.0),
        LineColor::Red1,
    ));

    del_v_all(&mut model);

    assert_eq!(model.line_segments.len(), 1);
    assert_eq!(model.line_segments[0].fold_magnitude, None);
}

/// A mountain merged with a valley resolves to an edge by Oriedita's colour
/// matrix, and an edge carries no fold angle — so a shared magnitude is dropped
/// rather than carried onto a line where it would mean nothing.
#[test]
fn del_v_all_color_change_drops_the_angle_when_the_pair_resolves_to_an_edge() {
    let sixty = FoldMagnitude::from_degrees(60.0).expect("60 is a valid magnitude");
    let with_angle = |a: Point, b: Point, color: LineColor| LineSegment {
        fold_magnitude: Some(sixty),
        ..LineSegment::with_color(a, b, color)
    };

    let mut model = CreasePatternModel::default();
    model.add_line_segment(with_angle(
        Point::new(0.0, 0.0),
        Point::new(10.0, 0.0),
        LineColor::Red1,
    ));
    model.add_line_segment(with_angle(
        Point::new(10.0, 0.0),
        Point::new(20.0, 0.0),
        LineColor::Blue2,
    ));

    del_v_all_color_change(&mut model);

    assert_eq!(model.line_segments.len(), 1);
    assert_eq!(model.line_segments[0].color, LineColor::Black0);
    assert_eq!(model.line_segments[0].fold_magnitude, None);
}

/// The sweep's worst case: every interior vertex is degree two, so every one of
/// them merges. This is also its *typical* case, since collapsing split creases
/// is what the tool is for.
///
/// The value-based version cost O(vertices x segments) — a full scan of the
/// segment list per deletion and of every vertex group per redirect. Measured
/// on this exact input in a debug build: 1.35s before, 0.01s after.
///
/// The bound is set from those two numbers rather than picked round. It has to
/// sit far enough above 0.01s to survive a loaded CI box and far enough below
/// 1.35s to actually fire, which is the whole point — an earlier draft of this
/// test used 10s and would have passed against the quadratic version it exists
/// to catch.
#[test]
fn del_v_all_collapses_a_dense_grid_without_going_quadratic() {
    const LINES: usize = 100;
    const SPLITS: usize = 100;

    let mut model = CreasePatternModel::default();
    for row in 0..LINES {
        let y = row as f64;
        for split in 0..SPLITS {
            let x = split as f64;
            model.add_line_segment(LineSegment::with_color(
                Point::new(x, y),
                Point::new(x + 1.0, y),
                LineColor::Red1,
            ));
        }
    }
    assert_eq!(model.line_segments.len(), LINES * SPLITS);

    let started = std::time::Instant::now();
    del_v_all(&mut model);
    let elapsed = started.elapsed();

    // Each row collapses to a single segment spanning it.
    assert_eq!(model.line_segments.len(), LINES);
    for segment in &model.line_segments {
        assert_eq!(segment.a.x.min(segment.b.x), 0.0);
        assert_eq!(segment.a.x.max(segment.b.x), SPLITS as f64);
    }
    assert!(
        elapsed < std::time::Duration::from_millis(500),
        "dense-grid sweep took {elapsed:?}; suspect a reintroduced quadratic"
    );
}

/// One crease through `vertex`, drawn as two pieces that end on it: `long`
/// units to the right and `short` to the left, the left piece's far end `drop`
/// below the line.
fn split_crease(vertex: Point, long: f64, short: f64, drop: f64) -> [LineSegment; 2] {
    [
        LineSegment::with_color(
            Point::new(vertex.x + long, vertex.y),
            vertex,
            LineColor::Red1,
        ),
        LineSegment::with_color(
            Point::new(vertex.x - short, vertex.y - drop),
            vertex,
            LineColor::Red1,
        ),
    ]
}

/// The report's crease: about 83,000 units from the origin, split into pieces
/// 1,750 and 350 long, the short one's far end 8e-10 below the line. Rounding.
fn reported_split_crease() -> ([LineSegment; 2], Point) {
    let vertex = Point::new(83_550.0, 19_050.0);
    (split_crease(vertex, 1_750.0, 350.0, 8e-10), vertex)
}

/// What each way of taking a vertex out leaves of `pieces`: Delete Extra
/// Vertices under both colour rules, the clean-up after a solve, Delete Vertex
/// clicked at `vertex` with the app's radius, and the pair merge.
fn after_each_vertex_removal(
    pieces: &[LineSegment],
    vertex: Point,
) -> Vec<(&'static str, Vec<LineSegment>)> {
    type Removal<'a> = (&'static str, Box<dyn Fn(&mut CreasePatternModel) + 'a>);
    let removals: [Removal<'_>; 5] = [
        ("del_v_all", Box::new(del_v_all)),
        ("del_v_all_color_change", Box::new(del_v_all_color_change)),
        (
            "del_v_among_lines",
            Box::new(|model| del_v_among_lines(model, &[0, 1])),
        ),
        (
            "del_v_at_point",
            Box::new(move |model| {
                del_v_at_point(model, vertex, 1.0, Epsilon::UNKNOWN_1EN6);
            }),
        ),
        (
            "del_v_pair",
            Box::new(|model| {
                let _ = del_v_pair(model, &pieces[0], &pieces[1]);
            }),
        ),
    ];
    removals
        .into_iter()
        .map(|(name, remove)| {
            let mut model = CreasePatternModel::default();
            for piece in pieces {
                model.add_line_segment(piece.clone());
            }
            remove(&mut model);
            (name, model.line_segments)
        })
        .collect()
}

/// Every removal joins `pieces` into the crease from `pieces[0]`'s far end
/// to `pieces[1]`'s, which is the way round upstream joins them.
fn assert_joined(pieces: &[LineSegment; 2], vertex: Point, from: Point, to: Point, context: &str) {
    for (removal, lines) in after_each_vertex_removal(pieces, vertex) {
        assert_eq!(lines.len(), 1, "{removal} {context}: {lines:?}");
        assert_segment(&lines[0], from, to, LineColor::Red1);
    }
}

fn assert_kept(pieces: &[LineSegment], vertex: Point, context: &str) {
    for (removal, lines) in after_each_vertex_removal(pieces, vertex) {
        assert_eq!(lines, pieces, "{removal} {context}");
    }
}

/// Whether Oriedita's own test joins the pair, at the tolerance `del_V` uses.
fn upstream_joins(first: &LineSegment, second: &LineSegment) -> bool {
    matches!(
        determine_line_segment_intersection_with_precision(first, second, Epsilon::UNKNOWN_1EN5),
        Intersection::ParallelStartOfS1IntersectsStartOfS2_323
            | Intersection::ParallelStartOfS1IntersectsEndOfS2_333
            | Intersection::ParallelEndOfS1IntersectsStartOfS2_343
            | Intersection::ParallelEndOfS1IntersectsEndOfS2_353
    )
}

/// Where the split creases below are placed: on the default sheet, where the
/// report's pattern sat, and further out still.
const POSITIONS: [(f64, f64); 3] = [(0.0, 0.0), (83_550.0, 19_050.0), (-120_000.0, 45_000.0)];

/// Upstream reads the pair's bend times both lengths, 1,750 × 350 × sin(bend)
/// = 1.4e-6, against 1e-7 and keeps the vertex. Taking it out moves the crease
/// by 6.7e-10.
#[test]
fn delete_extra_vertices_joins_the_reported_straight_crease() {
    let (pieces, vertex) = reported_split_crease();
    assert!(!upstream_joins(&pieces[0], &pieces[1]));

    assert_joined(&pieces, vertex, pieces[0].a, pieces[1].a, "reported");
}

/// A split that only rounding bent: the left piece's far end 1e-9 off the line.
#[test]
fn a_straight_split_crease_joins_at_any_length_and_position() {
    for (x, y) in POSITIONS {
        for (long, short) in [(1_750.0, 350.0), (1.0, 1.0), (40_000.0, 25_000.0)] {
            let vertex = Point::new(x, y);
            let pieces = split_crease(vertex, long, short, 1e-9);
            let context = format!("at ({x}, {y}), {long} + {short}");
            assert_joined(&pieces, vertex, pieces[0].a, pieces[1].a, &context);
        }
    }
}

/// Bent so that taking the vertex out would move the crease by 1e-6, ten times
/// what Delete Extra Vertices allows. Upstream keeps all of these too.
#[test]
fn a_bent_split_crease_keeps_its_vertex_at_any_length_and_position() {
    for (x, y) in POSITIONS {
        for (long, short) in [(1_750.0, 350.0), (1.0, 1.0), (40_000.0, 25_000.0)] {
            let vertex = Point::new(x, y);
            let drop = 1e-6 * (long + short) / long;
            let pieces = split_crease(vertex, long, short, drop);
            assert!(!upstream_joins(&pieces[0], &pieces[1]));
            assert_kept(&pieces, vertex, &format!("at ({x}, {y}), {long} + {short}"));
        }
    }
}

/// Each way two pieces can share a point (Oriedita's cases 323, 333, 343 and
/// 353) joins the same way round whether upstream's test or the straightness
/// check takes it: exact on the default sheet, rounded far from it.
#[test]
fn a_split_crease_joins_the_same_way_round_wherever_it_is() {
    for ((x, y), drop) in [((0.0, 0.0), 0.0), ((83_550.0, 19_050.0), 1e-9)] {
        let vertex = Point::new(x, y);
        let right = Point::new(x + 1_750.0, y);
        let left = Point::new(x - 350.0, y - drop);
        for (case, first, second) in [
            ("323", (vertex, right), (vertex, left)),
            ("333", (vertex, right), (left, vertex)),
            ("343", (right, vertex), (vertex, left)),
            ("353", (right, vertex), (left, vertex)),
        ] {
            let pieces = [
                LineSegment::with_color(first.0, first.1, LineColor::Red1),
                LineSegment::with_color(second.0, second.1, LineColor::Red1),
            ];
            assert_eq!(upstream_joins(&pieces[0], &pieces[1]), drop == 0.0);
            assert_joined(
                &pieces,
                vertex,
                right,
                left,
                &format!("{case} at ({x}, {y})"),
            );
        }
    }
}

/// Far from the origin, where upstream joins none of these, the straightness
/// check still keeps a vertex where the pieces double back over each other
/// (either one the longer), where their ends are 5e-7 apart, and at a corner.
#[test]
fn pieces_that_double_back_or_do_not_meet_keep_their_vertex() {
    let vertex = Point::new(83_550.0, 19_050.0);
    let at = |dx: f64, dy: f64| Point::new(vertex.x + dx, vertex.y + dy);
    let red = |a, b| LineSegment::with_color(a, b, LineColor::Red1);
    for (case, pieces) in [
        (
            "doubles back, long first",
            [red(vertex, at(1_750.0, 0.0)), red(vertex, at(350.0, 1e-9))],
        ),
        (
            "doubles back, short first",
            [red(vertex, at(350.0, 1e-9)), red(vertex, at(1_750.0, 0.0))],
        ),
        (
            "ends 5e-7 apart",
            [
                red(at(1_750.0, 0.0), vertex),
                red(at(-350.0, 0.0), at(-5e-7, 0.0)),
            ],
        ),
        (
            "corner",
            [red(at(1_750.0, 0.0), vertex), red(at(0.0, 350.0), vertex)],
        ),
    ] {
        assert_kept(&pieces, vertex, case);
    }

    let dot = red(vertex, vertex);
    let piece = red(vertex, at(350.0, 0.0));
    let mut model = CreasePatternModel::default();
    model.add_line_segment(dot.clone());
    model.add_line_segment(piece.clone());
    assert_eq!(del_v_pair(&mut model, &dot, &piece), None);
    assert_eq!(del_v_pair(&mut model, &piece, &dot), None);
}

/// The sweep folds each joined piece into the next. The longer the joined
/// crease gets, the more upstream's test refuses, so the straightness check
/// carries the chain the rest of the way.
#[test]
fn a_straight_chain_far_from_the_origin_joins_into_one_crease() {
    let y = 19_050.0;
    let stops = [
        Point::new(83_200.0, y),
        Point::new(83_550.0, y + 1e-9),
        Point::new(84_000.0, y - 2e-9),
        Point::new(84_700.0, y + 1e-9),
        Point::new(85_300.0, y),
    ];
    let mut model = CreasePatternModel::default();
    for pair in stops.windows(2) {
        model.add_line_segment(LineSegment::with_color(pair[0], pair[1], LineColor::Red1));
    }

    del_v_all(&mut model);

    assert_eq!(model.line_segments.len(), 1, "{:?}", model.line_segments);
    assert!(contains_span(&model, stops[0], stops[4], LineColor::Red1));
}

fn assert_segment(segment: &LineSegment, a: Point, b: Point, color: LineColor) {
    assert_eq!(segment.a, a);
    assert_eq!(segment.b, b);
    assert_eq!(segment.color, color);
}

/// [`contains_segment`] in either direction, for merges whose endpoint order is
/// not what the test is about.
fn contains_span(model: &CreasePatternModel, a: Point, b: Point, color: LineColor) -> bool {
    contains_segment(model, a, b, color) || contains_segment(model, b, a, color)
}

fn contains_segment(model: &CreasePatternModel, a: Point, b: Point, color: LineColor) -> bool {
    model
        .line_segments
        .iter()
        .any(|segment| segment.a == a && segment.b == b && segment.color == color)
}
