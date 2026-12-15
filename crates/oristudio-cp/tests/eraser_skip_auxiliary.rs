//! The eraser's `skip_auxiliary` flag: Ori Studio sends it while its view hides
//! auxiliary lines, so an erase never removes a line nobody can see. Without
//! it the eraser is Oriedita's, which takes an auxiliary line like any other.

use oristudio_cp::geometry::{LineColor, Point};
use oristudio_cp::model::CustomLineType;
use oristudio_cp::{
    CreasePatternCommand, CreasePatternCommandPayload, CreasePatternDocument, OperationId,
    execute_command,
};

/// A mountain crease (id 1) and an auxiliary line (id 2), parallel and apart so
/// neither splits the other, both inside [`a_box_around_both`].
fn crease_and_aux() -> CreasePatternDocument {
    let mut document = CreasePatternDocument::default();
    document
        .crease_pattern
        .add_line(Point::new(0.0, 0.0), Point::new(1.0, 0.0), LineColor::Red1);
    document
        .crease_pattern
        .add_line(Point::new(0.0, 1.0), Point::new(1.0, 1.0), LineColor::Cyan3);
    document
}

fn a_box_around_both() -> Vec<Point> {
    vec![Point::new(-2.0, -2.0), Point::new(2.0, 2.0)]
}

/// The colours of the lines an erase left, in order.
fn erase(payload: CreasePatternCommandPayload) -> Vec<LineColor> {
    let mut document = crease_and_aux();
    let command = CreasePatternCommand::new(OperationId::LineSegmentDelete).with_payload(payload);
    execute_command(&mut document, command).expect("erase executes");
    document
        .crease_pattern
        .line_segments
        .iter()
        .map(|segment| segment.color)
        .collect()
}

#[test]
fn a_box_takes_aux_lines_unless_told_to_skip_them() {
    let oriedita = erase(CreasePatternCommandPayload {
        points: a_box_around_both(),
        ..Default::default()
    });
    assert!(oriedita.is_empty());

    let told_no = erase(CreasePatternCommandPayload {
        points: a_box_around_both(),
        skip_auxiliary: Some(false),
        ..Default::default()
    });
    assert!(told_no.is_empty());

    let skipped = erase(CreasePatternCommandPayload {
        points: a_box_around_both(),
        skip_auxiliary: Some(true),
        ..Default::default()
    });
    assert_eq!(skipped, vec![LineColor::Cyan3]);
}

#[test]
fn a_box_filtered_to_aux_lines_takes_nothing_while_they_are_skipped() {
    let left = erase(CreasePatternCommandPayload {
        points: a_box_around_both(),
        custom_line_type: Some(CustomLineType::Aux),
        skip_auxiliary: Some(true),
        ..Default::default()
    });
    assert_eq!(left, vec![LineColor::Red1, LineColor::Cyan3]);
}

#[test]
fn an_aux_line_named_by_id_stays_while_they_are_skipped() {
    let left = erase(CreasePatternCommandPayload {
        line_ids: vec![1, 2],
        skip_auxiliary: Some(true),
        ..Default::default()
    });
    assert_eq!(left, vec![LineColor::Cyan3]);

    let without = erase(CreasePatternCommandPayload {
        line_ids: vec![2],
        ..Default::default()
    });
    assert_eq!(without, vec![LineColor::Red1]);
}
