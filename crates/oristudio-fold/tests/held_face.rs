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
//!
//! A spot picked in Edit travels on that first import (build decision 12,
//! `ImportTarget::Holding`): the face under it holds still in place of the
//! face under the middle, the point the import kept holds it again on
//! replay, and a spot off the paper holds nothing. After a fold a spot holds
//! its paper where the fold left it
//! (`implementation-plans/fold-collapse-hold-still.md`, D4).
//!
//! With the `kernel` feature, the Layer order dialog's match of an import's
//! faces (`steer::ImportedFaces`) held by another face is the match over the
//! dialog's source re-held there (P10), which is what lets Fold's Import CP
//! land a face the dialog's pin picked.

use std::path::{Path, PathBuf};

use oristudio_cp::folding::{HeldFaceFound, held_face_from_segments};
use oristudio_cp::geometry::{FoldDirection, LineColor, LineSegment, Point};
use oristudio_cp::io::cp::import_cp_str;
use oristudio_cp::io::fold::import_fold_file_document_json;
use oristudio_cp::model::CreasePatternModel;
use oristudio_fold::complete::CompletionLimits;
use oristudio_fold::{
    CreasePatternInput, FaceId, HeldPoint, ImportKind, ImportSegment, ImportSpace, ImportTarget,
    ImportedPattern, Isometry, Letter, Sheet, StartSide, State,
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

/// The flat sheet the first import of `input` into an empty sequence lands
/// on, seen from the front, as the Fold bridge makes it.
fn flat_sheet(input: &CreasePatternInput) -> State {
    let start = StartSide::Front;
    let found = ImportedPattern::new(input, ImportTarget::Empty { start })
        .unwrap_or_else(|refusal| panic!("import: {refusal:?}"));
    Sheet::new(&found.summary().shape)
        .and_then(|sheet| State::flat(sheet, start))
        .unwrap_or_else(|refusal| panic!("flat sheet: {refusal:?}"))
}

fn imported(input: &CreasePatternInput, target: ImportTarget<'_>) -> ImportedPattern {
    ImportedPattern::new(input, target).unwrap_or_else(|refusal| panic!("import: {refusal:?}"))
}

fn root(pattern: &ImportedPattern) -> FaceId {
    pattern.unordered().parts().root
}

fn near(a: [f64; 2], b: [f64; 2]) -> bool {
    (a[0] - b[0]).hypot(a[1] - b[1]) < 1e-9
}

#[test]
fn a_held_spot_holds_its_face_where_the_sheet_has_it_and_its_replay_holds_it_again() {
    for fixture in [STRIP, KABUTO] {
        let input = input_of(&model(fixture));
        let flat = flat_sheet(&input);
        let middle = imported(&input, ImportTarget::After(&flat));
        assert_eq!(middle.held(), None, "{fixture}: no spot, none held");
        let faces: Vec<FaceId> = middle
            .unordered()
            .parts()
            .faces
            .iter()
            .map(|face| face.id)
            .collect();
        let mut across = 0;
        for face in faces {
            // A spot picked on the pattern as it is drawn: inside the face.
            let witness = middle
                .unordered()
                .face_witness(face)
                .unwrap_or_else(|| panic!("{fixture}: face {face:?} has a witness"));
            let spot = middle.to_input(witness);
            let held = imported(
                &input,
                ImportTarget::Holding {
                    after: &flat,
                    held: HeldPoint::Input(spot),
                },
            );
            assert_eq!(root(&held), face, "{fixture}: the face under {spot:?}");
            assert_eq!(
                held.unordered().isometry(face),
                Some(Isometry::IDENTITY),
                "{fixture} {face:?}: the held face stays where the sheet has it"
            );
            let at = held
                .held()
                .unwrap_or_else(|| panic!("{fixture} {face:?}: the spot held"));
            assert!(
                near(at, witness),
                "{fixture} {face:?}: {at:?} in the sheet frame"
            );

            // The step keeps the point in the sheet frame: its replay holds
            // the same face, and keeps the same point.
            let replayed = imported(
                &input,
                ImportTarget::Holding {
                    after: &flat,
                    held: HeldPoint::Sheet(at),
                },
            );
            assert_eq!(root(&replayed), face, "{fixture} {face:?}: replayed");
            assert_eq!(replayed.held(), Some(at));
            across += usize::from(
                !middle
                    .unordered()
                    .isometry(face)
                    .is_some_and(|t| t.front_up()),
            );
        }
        // Some faces lie across the paper from the middle's: holding one
        // turns the folded paper over, which is the point of choosing.
        assert!(across > 0, "{fixture}: every face on the middle's side");
    }
}

#[test]
fn a_spot_off_the_paper_holds_nothing_and_one_after_a_fold_holds_its_paper_in_place() {
    let input = input_of(&model(STRIP));
    let flat = flat_sheet(&input);
    let middle = imported(&input, ImportTarget::After(&flat));

    // Off the paper: the face under the middle, as with no spot.
    for off in [
        HeldPoint::Input([1000.0, 0.0]),
        HeldPoint::Sheet([5.0, 5.0]),
        HeldPoint::Sheet([f64::NAN, 0.5]),
    ] {
        let held = imported(
            &input,
            ImportTarget::Holding {
                after: &flat,
                held: off,
            },
        );
        assert_eq!(held.held(), None, "{off:?}");
        assert_eq!(root(&held), root(&middle), "{off:?}");
    }

    // After a fold the face under the spot holds still where the fold left
    // it: a later import lands where the step before left the paper, as with
    // no spot, its root the face under the spot.
    let completions = middle
        .complete(&CompletionLimits::default())
        .unwrap_or_else(|refusal| panic!("complete: {refusal:?}"));
    let order = completions
        .order(&vec![0; completions.components().len()])
        .unwrap_or_else(|| panic!("the first order"));
    let folded = middle
        .state(order)
        .unwrap_or_else(|refusal| panic!("state: {refusal:?}"));
    let later = imported(&input, ImportTarget::After(&folded));
    let other = later
        .unordered()
        .parts()
        .faces
        .iter()
        .map(|face| face.id)
        .find(|&face| face != root(&later))
        .unwrap_or_else(|| panic!("a second face"));
    let witness = later
        .unordered()
        .face_witness(other)
        .unwrap_or_else(|| panic!("a witness"));
    for spot in [
        HeldPoint::Input(later.to_input(witness)),
        HeldPoint::Sheet(witness),
    ] {
        let held = imported(
            &input,
            ImportTarget::Holding {
                after: &folded,
                held: spot,
            },
        );
        let at = held
            .held()
            .unwrap_or_else(|| panic!("{spot:?}: held nothing"));
        assert!(near(at, witness), "{spot:?}: held {at:?}");
        assert_eq!(root(&held), other, "{spot:?}");
        let placed = held.unordered().isometry(other);
        let as_later = later.unordered().isometry(other);
        assert!(
            placed.zip(as_later).is_some_and(|(a, b)| a
                .0
                .iter()
                .zip(b.0)
                .all(|(x, y)| (x - y).abs() < 1e-9)),
            "{spot:?}: placed {placed:?}, the later import {as_later:?}"
        );
    }
}

/// `ImportedFaces::held_by` against the match it stands for (P10): the
/// dialog's source of the whole sheet, re-held by the CP kernel at each face
/// in turn, matched with the import afresh.
#[cfg(feature = "kernel")]
mod held_by {
    use oristudio_cp::CreasePatternDocument;
    use oristudio_cp::folding::rehold_from_segments;
    use oristudio_cp::session::{CpSession, FoldSource};
    use oristudio_fold::steer::{ImportedFaces, LayerSource};

    use super::*;

    /// The Layer order dialog's source for all of `model`, from face 1, as
    /// Fold's Import CP builds it (`oristudio-fold-wasm`'s `edit_fold_source`).
    fn dialog_source(model: &CreasePatternModel) -> FoldSource {
        let lines: Vec<usize> = (1..=model.line_segments.len()).collect();
        let mut kernel = CpSession::new();
        let document = kernel.load_document(CreasePatternDocument {
            crease_pattern: model.clone(),
            ..CreasePatternDocument::default()
        });
        kernel
            .fold_source_of_selection(document, &lines, 1)
            .unwrap_or_else(|error| panic!("the dialog's source: {error:?}"))
    }

    fn layer_of(source: &FoldSource) -> LayerSource {
        LayerSource::from_oriedita(source).unwrap_or_else(|refusal| panic!("{refusal:?}"))
    }

    #[test]
    fn faces_held_by_another_face_are_the_match_over_the_source_re_held_there() {
        for fixture in [STRIP, KABUTO] {
            let model = model(fixture);
            let input = input_of(&model);
            let pattern = imported(&input, ImportTarget::After(&flat_sheet(&input)));
            let source = dialog_source(&model);
            let layer = layer_of(&source);
            let faces = ImportedFaces::of(&layer, &pattern)
                .unwrap_or_else(|differ| panic!("{fixture}: {differ:?}"));
            let ids: Vec<FaceId> = pattern
                .unordered()
                .parts()
                .faces
                .iter()
                .map(|face| face.id)
                .collect();
            let mut moved = 0;
            for face in ids {
                let oriedita = faces
                    .oriedita_face(face)
                    .unwrap_or_else(|| panic!("{fixture}: {face:?} is matched"));
                let [x, y] = layer
                    .interior_point(oriedita)
                    .unwrap_or_else(|| panic!("{fixture}: {oriedita:?} has an interior point"));
                let rehold = rehold_from_segments(
                    &source.segments,
                    source.starting_face_id,
                    &source.digest,
                    Some(Point::new(x, y)),
                )
                .unwrap_or_else(|error| panic!("{fixture}: {error:?}"))
                .unwrap_or_else(|| panic!("{fixture}: the creases trace faces"));
                assert_eq!(
                    rehold.held.starting_face_id,
                    oriedita.0 as i32 + 1,
                    "{fixture} {face:?}: the kernel holds the face matched to it"
                );
                let reheld = FoldSource {
                    starting_face_id: rehold.held.starting_face_id,
                    digest: rehold.digest.to_string(),
                    ..source.clone()
                };
                let afresh = ImportedFaces::of(&layer_of(&reheld), &pattern)
                    .unwrap_or_else(|differ| panic!("{fixture} {face:?}: {differ:?}"));
                assert_eq!(afresh.start(), face, "{fixture}");
                assert_eq!(faces.held_by(face), Some(afresh), "{fixture} {face:?}");
                moved += usize::from(face != faces.start());
            }
            assert!(
                moved > 0,
                "{fixture}: every face is the one the source starts from"
            );
        }
    }
}
