//! What leaves Fold for the kernel's world (plan D10): Send to Edit, and the
//! FOLD export of a path.
//!
//! - **Send to Edit** is one state's crease pattern, `fold_cp_to_edit_model`
//!   (its crease marks divided where they cross) through the kernel's FOLD
//!   writer: the text the web hands to Edit's
//!   import chokepoint as a `format: 'fold'` payload, which reads it with the
//!   kernel's FOLD reader. Precreases are unassigned creases remembering
//!   their letter; "precreases as auxiliary lines" is the payload's
//!   `unassignedAsAuxiliary` flag, applied by Edit after the import. A 3D
//!   state's goes through `spatial_cp_to_edit_model` instead, its open
//!   creases at their magnitudes and its marks divided as a flat state's
//!   are, with its layer order and cells beside the text
//!   (`implementation-plans/fold-3d-folds.md`, "Downstream", "Send to
//!   Edit"), which Edit's 3D figure of the send draws.
//! - **The FOLD export** is a path of states as one FOLD file
//!   (`oristudio_fold::fold_file`): the last state's crease pattern as the
//!   root, Edit's to open as it opens Send to Edit, and every state as a
//!   `foldedForm` frame, flat or, for a 3D state, in 3D
//!   (`implementation-plans/fold-3d-folds.md`, "Downstream", "FOLD export").

use oristudio_cp::io::fold::export_fold_json;
use oristudio_cp::model::CreasePatternModel;
use oristudio_fold::reversal::StateRef;
use oristudio_fold::{
    FoldExportError, SpatialState, State, export_fold_path_json, fold_cp_to_edit_model,
    spatial_cp_to_edit_model, spatial_send_order,
};

use super::wire::{Exported, IoCallError, IoRefusal, SentFolded, SentToEdit};
use crate::bridge::Bridge;
use crate::wire::Outcome;

/// The FOLD text Send to Edit hands over for `state`.
pub fn send_to_edit_text(state: &State, title: Option<&str>) -> Result<String, IoCallError> {
    model_text(&fold_cp_to_edit_model(state), title)
}

/// What Send to Edit hands over for a 3D state (plan D11): its crease
/// pattern with its open creases at their magnitudes and its crease marks
/// divided as a flat send's are, and its layer order for Edit's 3D figure,
/// with where the text's lines lie.
pub fn send_spatial_to_edit(
    state: &SpatialState,
    title: Option<&str>,
) -> Result<SentToEdit, IoCallError> {
    let parts = state.parts();
    let model = spatial_cp_to_edit_model(parts);
    let defect = |message: &str| IoCallError::Defect {
        code: "fold_send_order",
        message: message.to_owned(),
    };
    let order =
        spatial_send_order(state).ok_or_else(|| defect("a pair or a cell names no face"))?;
    let bounds = model_bounds(&model).ok_or_else(|| defect("the pattern has no line"))?;
    Ok(SentToEdit {
        text: model_text(&model, title)?,
        folded: Some(SentFolded { order, bounds }),
    })
}

/// Send to Edit of a held state: a flat state's FOLD text, as it always was,
/// or a 3D state's with its order ([`send_spatial_to_edit`]).
pub fn send_to_edit(
    bridge: &Bridge,
    state: u32,
    title: Option<&str>,
) -> Result<SentToEdit, IoCallError> {
    match bridge.state(state)? {
        StateRef::Flat(state) => Ok(SentToEdit {
            text: send_to_edit_text(state, title)?,
            folded: None,
        }),
        StateRef::Spatial(state) => send_spatial_to_edit(state, title),
    }
}

/// A kernel model through the kernel's FOLD writer.
fn model_text(model: &CreasePatternModel, title: Option<&str>) -> Result<String, IoCallError> {
    export_fold_json(model, title.map(str::to_owned)).map_err(|error| IoCallError::Defect {
        code: "fold_export_text",
        message: error.to_string(),
    })
}

/// `[min_x, min_y, max_x, max_y]` over every line's ends; none for no line.
fn model_bounds(model: &CreasePatternModel) -> Option<[f64; 4]> {
    model
        .line_segments
        .iter()
        .flat_map(|segment| [segment.a, segment.b])
        .fold(None, |bounds: Option<[f64; 4]>, p| {
            Some(match bounds {
                None => [p.x, p.y, p.x, p.y],
                Some([x0, y0, x1, y1]) => [x0.min(p.x), y0.min(p.y), x1.max(p.x), y1.max(p.y)],
            })
        })
}

/// The FOLD file of the path `states` names, first step shown to last, a 3D
/// state as a 3D frame. Refused when the file would exceed the folded-form
/// cap; a handle not held is thrown.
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
        .map(|&state| bridge.state(state))
        .collect::<Result<Vec<StateRef<'_>>, _>>()?;
    exported(export_fold_path_json(&path, title))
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
