//! What leaves Fold for the kernel's world (plan D10): Send to Edit, and the
//! FOLD export of a path.
//!
//! - **Send to Edit** is one state's crease pattern, `fold_cp_to_model`
//!   through the kernel's FOLD writer: the text the web hands to Edit's
//!   import chokepoint as a `format: 'fold'` payload, which reads it with the
//!   kernel's FOLD reader. Precreases are unassigned creases remembering
//!   their letter; "precreases as auxiliary lines" is the payload's
//!   `unassignedAsAuxiliary` flag, applied by Edit after the import. Crease
//!   marks are divided where they cross, so Edit gets a vertex at every
//!   crossing (`divide_for_edit`).
//! - **The FOLD export** is a path of states as one FOLD file
//!   (`oristudio_fold::fold_file`): the last state's crease pattern as the
//!   root, Edit's to open, and every state as a flat `foldedForm` frame.

use oristudio_cp::CreasePatternModel;
use oristudio_cp::cancel::Cancelled;
use oristudio_cp::geometry::{LineColor, LineSegment, Point};
use oristudio_cp::io::fold::export_fold_json;
use oristudio_cp::operations::arrangement::divide_intersections;
use oristudio_fold::{FoldExportError, State, export_fold_sequence_json, fold_cp_to_model};

use super::wire::{Exported, IoCallError, IoRefusal};
use crate::bridge::Bridge;
use crate::wire::Outcome;

/// The FOLD text Send to Edit hands over for `state`.
pub fn send_to_edit_text(state: &State, title: Option<&str>) -> Result<String, IoCallError> {
    let mut model = fold_cp_to_model(state);
    if !state.crease_marks().is_empty() {
        divide_for_edit(&mut model).map_err(|_| IoCallError::Defect {
            code: "fold_export_text",
            message: "dividing the crease marks was cancelled".to_owned(),
        })?;
    }
    export_fold_json(&model, title.map(str::to_owned)).map_err(|error| IoCallError::Defect {
        code: "fold_export_text",
        message: error.to_string(),
    })
}

/// Divide `model`'s lines where a crease mark crosses them, as Edit's
/// Oriedita-derived `IntersectDivide` divides the lines it draws.
///
/// The face graph is already planar: its creases meet only at its vertices.
/// Crease marks sit beside it, so nothing has split a mark where it crosses
/// another mark or a crease, and Edit's import (add) divides only what it
/// adds against what was already there, never the added lines among
/// themselves. Without this, Edit receives auxiliary lines running through
/// crossings with no vertex.
///
/// Edit shows the unassigned precreases as auxiliary lines too (the
/// payload's `unassignedAsAuxiliary`, which Fold always sets), and Oriedita
/// divides both auxiliary lines at a crossing but only the auxiliary one where
/// it crosses a crease. So for the division, and only for it, a precrease is
/// coloured as an auxiliary line. The division does not always carry a
/// line's remembered direction onto the pieces it cuts, so afterwards each
/// auxiliary piece lying along a precrease goes back to being that
/// precrease: unassigned, with its letter. The state's gate keeps every mark
/// off every crease, so no mark's piece lies along one.
fn divide_for_edit(model: &mut CreasePatternModel) -> Result<(), Cancelled> {
    let precreases: Vec<LineSegment> = model
        .line_segments
        .iter()
        .filter(|s| s.color == LineColor::None && s.fold_direction_hint.is_some())
        .cloned()
        .collect();
    if precreases.is_empty() {
        return divide_intersections(model);
    }
    for segment in &mut model.line_segments {
        if segment.color == LineColor::None && segment.fold_direction_hint.is_some() {
            segment.color = LineColor::Cyan3;
        }
    }
    let divided = divide_intersections(model);
    for segment in &mut model.line_segments {
        if segment.color != LineColor::Cyan3 {
            continue;
        }
        let along = precreases
            .iter()
            .find(|p| on_segment(segment.a, p) && on_segment(segment.b, p));
        if let Some(precrease) = along {
            segment.color = LineColor::None;
            segment.fold_direction_hint = precrease.fold_direction_hint;
        }
    }
    divided
}

/// Whether `p` lies on `segment`, within a millionth of the kernel's paper
/// (400 units across), far below the state's minimum feature.
fn on_segment(p: Point, segment: &LineSegment) -> bool {
    const TOLERANCE: f64 = 4e-4;
    let (a, b) = (segment.a, segment.b);
    let [dx, dy] = [b.x - a.x, b.y - a.y];
    let length_squared = dx * dx + dy * dy;
    if length_squared == 0.0 {
        return p.distance(a) <= TOLERANCE;
    }
    let t = (((p.x - a.x) * dx + (p.y - a.y) * dy) / length_squared).clamp(0.0, 1.0);
    p.distance(Point::new(a.x + t * dx, a.y + t * dy)) <= TOLERANCE
}

/// [`send_to_edit_text`] of a held state.
pub fn send_to_edit(
    bridge: &Bridge,
    state: u32,
    title: Option<&str>,
) -> Result<String, IoCallError> {
    send_to_edit_text(bridge.state(state)?, title)
}

/// The FOLD file of the path `states` names, first step shown to last.
/// Refused when the file would exceed the folded-form cap.
pub fn export_fold(
    bridge: &Bridge,
    states: &[u32],
    title: Option<&str>,
) -> Result<Outcome<Exported>, IoCallError> {
    if states.is_empty() {
        return Err(IoCallError::invalid(
            "a FOLD export needs at least one state",
        ));
    }
    let path = states
        .iter()
        .map(|&state| bridge.state(state).cloned())
        .collect::<Result<Vec<State>, _>>()?;
    exported(export_fold_sequence_json(&path, title))
}

/// An export's text, its refusal, or the defect that stopped it.
fn exported(written: Result<String, FoldExportError>) -> Result<Outcome<Exported>, IoCallError> {
    match written {
        Ok(text) => Ok(Outcome::Ok(Exported { text })),
        Err(FoldExportError::TooLarge(too_large)) => Ok(Outcome::Refused(
            IoRefusal::ExportTooLarge {
                elements: too_large.size.elements(),
                cap: too_large.cap,
            }
            .into(),
        )),
        Err(error) => Err(IoCallError::Defect {
            code: error.code(),
            message: error.to_string(),
        }),
    }
}

#[cfg(test)]
mod tests {
    use oristudio_cp::folding3d::interchange::{FoldedFormSize, FoldedFormTooLarge};

    use super::*;

    #[test]
    fn an_export_over_the_cap_is_a_refusal_and_a_defect_is_thrown() {
        let too_large = FoldExportError::TooLarge(FoldedFormTooLarge {
            size: FoldedFormSize {
                vertices: 5,
                face_ring_entries: 4,
                face_orders: 3,
            },
            cap: 10,
        });
        let refused = exported(Err(too_large)).map(|o| o.refused().map(|r| r.code()));
        assert_eq!(refused, Ok(Some("fold_export_too_large")));
        let thrown = exported(Err(FoldExportError::EmptyPath)).err();
        assert_eq!(thrown.map(|e| e.code()), Some("fold_export_empty"));
    }
}
