//! Edit and Fold hold the same face of a sheet
//! (`implementation-plans/hold-still-face.md`, build decision 2).
//!
//! Fold's first Import CP into an empty sequence keeps one face where it is
//! drawn: its root, the face under the flat sheet's witness (`root_face`).
//! The CP kernel's held face (`held_face_from_segments`, what Edit folds from
//! when no face was picked) is meant to be that face, by the same point and
//! the same tie-break, so a sheet folded in Edit and imported into Fold comes
//! out turned the same way. Checked on the synthetic pleated strip, whose
//! middle lies inside a face, and on the kabuto, whose middle is a vertex of
//! several faces, where only the tie-break decides; from either start side,
//! which turns the view and never the root.
//!
//! The import is made as the Fold bridge makes it for an empty sequence
//! (`oristudio-fold-wasm`'s `io::imports::import`): the pattern's sheet
//! adopted, then the pattern imported after the flat sheet of it, from the
//! kernel's model of the file read as that bridge reads it
//! (`io::kernel::input_of_model`).

use std::path::{Path, PathBuf};

use oristudio_cp::folding::{HeldFaceFound, held_face_from_segments};
use oristudio_cp::geometry::{FoldDirection, LineColor, LineSegment, Point};
use oristudio_cp::io::cp::import_cp_str;
use oristudio_cp::io::fold::import_fold_file_document_json;
use oristudio_cp::model::CreasePatternModel;
use oristudio_fold::{
    CreasePatternInput, ImportKind, ImportSegment, ImportSpace, ImportTarget, ImportedPattern,
    Letter, Sheet, StartSide, State,
};

const STRIP: &str = "oristudio-cp/pleated-strip.cp";
const KABUTO: &str = "flat-folder/kabuto.fold";

fn fixture_root() -> PathBuf {
    Path::new(env!("CARGO_MANIFEST_DIR")).join("../../tests/fixtures")
}

/// The file as the kernel reads it, by the loader the Fold bridge uses for
/// its format.
fn model(relative: &str) -> CreasePatternModel {
    let path = fixture_root().join(relative);
    let text = std::fs::read_to_string(&path)
        .unwrap_or_else(|error| panic!("read {}: {error}", path.display()));
    let loaded = match path.extension().and_then(|extension| extension.to_str()) {
        Some("cp") => import_cp_str(&text),
        Some("fold") => import_fold_file_document_json(&text).map(|d| d.crease_pattern),
        other => panic!("{}: no loader for {other:?}", path.display()),
    };
    loaded.unwrap_or_else(|error| panic!("load {}: {error:?}", path.display()))
}

/// The kernel's model as Import CP's input, in its y-down model space: the
/// Fold bridge's reading (D10's inverse).
fn input_of(model: &CreasePatternModel) -> CreasePatternInput {
    let kind = |segment: &LineSegment| match segment.color {
        LineColor::Black0 => ImportKind::Border,
        LineColor::Red1 => ImportKind::Mountain,
        LineColor::Blue2 => ImportKind::Valley,
        LineColor::Cyan3 => ImportKind::CreaseMark {
            letter: Letter::Valley,
        },
        LineColor::None => ImportKind::Unassigned {
            hint: segment
                .fold_direction_hint
                .map(|direction| match direction {
                    FoldDirection::Mountain => Letter::Mountain,
                    FoldDirection::Valley => Letter::Valley,
                }),
        },
        _ => ImportKind::Aux,
    };
    CreasePatternInput {
        space: ImportSpace::Model,
        segments: model
            .line_segments
            .iter()
            .map(|segment| ImportSegment {
                from: [segment.a.x, segment.a.y],
                to: [segment.b.x, segment.b.y],
                kind: kind(segment),
            })
            .collect(),
    }
}

/// A point inside the root of the first import into an empty sequence, in
/// the input's coordinates: the root's witness, mapped back from the sheet.
fn first_import_root(input: &CreasePatternInput, start: StartSide) -> Point {
    let found = ImportedPattern::new(input, ImportTarget::Empty { start })
        .unwrap_or_else(|refusal| panic!("import: {refusal:?}"));
    let flat = Sheet::new(&found.summary().shape)
        .and_then(|sheet| State::flat(sheet, start))
        .unwrap_or_else(|refusal| panic!("flat sheet: {refusal:?}"));
    let pattern = ImportedPattern::new(input, ImportTarget::After(&flat))
        .unwrap_or_else(|refusal| panic!("import after the flat sheet: {refusal:?}"));
    let unordered = pattern.unordered();
    let witness = unordered
        .face_witness(unordered.parts().root)
        .unwrap_or_else(|| panic!("the root has a witness"));
    let [x, y] = pattern.to_input(witness);
    Point::new(x, y)
}

#[test]
fn edit_holds_the_face_fold_s_first_import_roots_at() {
    for (fixture, expected_face) in [(STRIP, 9), (KABUTO, 1)] {
        let model = model(fixture);
        let held = held_face_from_segments(&model.line_segments, None)
            .unwrap_or_else(|| panic!("{fixture}: the kernel traces faces"));
        assert_eq!(held.found, HeldFaceFound::Middle, "{fixture}");
        assert_eq!(held.starting_face_id, expected_face, "{fixture}");

        let input = input_of(&model);
        for start in [StartSide::Front, StartSide::Back] {
            let root = first_import_root(&input, start);
            let under_root = held_face_from_segments(&model.line_segments, Some(root))
                .unwrap_or_else(|| panic!("{fixture}: the kernel traces faces"));
            assert_eq!(
                under_root.found,
                HeldFaceFound::Spot,
                "{fixture} {start:?}: Fold's root witness {root:?} is on the paper"
            );
            assert_eq!(
                under_root.starting_face_id, held.starting_face_id,
                "{fixture} {start:?}: Fold's root (its witness at {root:?}) is the face Edit holds"
            );
        }
    }
}
