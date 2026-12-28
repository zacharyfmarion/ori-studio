//! The held face (`implementation-plans/hold-still-face.md`, build decisions
//! 1 and 2), through [`CpSession`] as a host reaches it: which face a fold of
//! a selection holds still (`starting_face_at`), and a fold source held still
//! by another face (`fold_source_held_at`).
//!
//! Two fixtures. `pleated-strip.cp` is synthetic, made for this: five 40-wide
//! accordion panels with the top folded over at 45 degrees, 10 faces and one
//! layer order, whose middle lies inside face 9. The kabuto
//! (`flat-folder/kabuto.fold`) has 18 faces and 9 orders, and its middle is a
//! vertex, where the tie-break decides. The sides were measured on the folds
//! themselves (each face's map against face 1's); the same agreement with
//! Fold's Import CP is checked in `oristudio-fold`'s `tests/held_face.rs`.

use std::path::{Path, PathBuf};

use oristudio_cp::folding::{
    EstimationOrder, FoldedFigureModel, FoldedRenderInputs, HeldFace, HeldFaceFound,
    face_ring_digest_from_segments,
};
use oristudio_cp::geometry::{LineSegment, Point};
use oristudio_cp::session::{CP_ENGINE_COMMANDS, CpSession, FoldSource, FoldWithOrderResult};

fn fixture_root() -> PathBuf {
    Path::new(env!("CARGO_MANIFEST_DIR")).join("../../tests/fixtures")
}

const STRIP: &str = "oristudio-cp/pleated-strip.cp";
const KABUTO: &str = "flat-folder/kabuto.fold";

/// Open a fixture as a host opens a file: a new document in `session`.
fn open(session: &mut CpSession, relative: &str) -> u32 {
    let path = fixture_root().join(relative);
    let text = std::fs::read_to_string(&path)
        .unwrap_or_else(|error| panic!("read {}: {error}", path.display()));
    let loaded = match path.extension().and_then(|extension| extension.to_str()) {
        Some("cp") => session.load_cp(&text, ""),
        Some("fold") => session.load_fold(&text, ""),
        other => panic!("{}: no loader for {other:?}", path.display()),
    };
    loaded.unwrap_or_else(|error| panic!("open {}: {error:?}", path.display()))
}

/// Every line of the document, as Edit's whole-sheet fold names them.
fn every_line(session: &CpSession, document: u32) -> Vec<usize> {
    let lines = session
        .document_summary(document)
        .expect("summary")
        .line_segments;
    (1..=lines).collect()
}

fn held_at(session: &CpSession, document: u32, spot: Option<Point>) -> HeldFace {
    session
        .starting_face_at(document, &every_line(session, document), spot)
        .expect("starting_face_at")
        .expect("the lines trace faces")
}

fn close(a: Point, b: Point, within: f64) -> bool {
    (a.x - b.x).abs() < within && (a.y - b.y).abs() < within
}

fn ring_centroid(ring: &[Point]) -> Point {
    let (mut twice_area, mut x, mut y) = (0.0, 0.0, 0.0);
    for (index, a) in ring.iter().enumerate() {
        let b = ring[(index + 1) % ring.len()];
        let cross = a.x * b.y - b.x * a.y;
        twice_area += cross;
        x += (a.x + b.x) * cross;
        y += (a.y + b.y) * cross;
    }
    Point::new(x / (3.0 * twice_area), y / (3.0 * twice_area))
}

/// Face `face_id`'s (1-based) ring on the sheet, as a fold of `segments`
/// numbers its faces.
fn face_ring(segments: &[LineSegment], face_id: i32) -> Vec<Point> {
    let inputs = FoldedRenderInputs::from_segments(segments, 1)
        .expect("fold graph")
        .expect("faces");
    let points = inputs.flat_points();
    inputs.wireframe().faces[usize::try_from(face_id - 1).expect("1-based")]
        .iter()
        .map(|&point| points[point])
        .collect()
}

/// A spot inside face `face_id`: its centroid (every face here is convex).
fn spot_in(segments: &[LineSegment], face_id: i32) -> Point {
    ring_centroid(&face_ring(segments, face_id))
}

fn source_of(session: &CpSession, document: u32, starting_face_id: i32) -> FoldSource {
    session
        .fold_source_of_selection(document, &every_line(session, document), starting_face_id)
        .expect("source")
}

#[test]
fn both_commands_are_in_the_shared_manifest() {
    for name in ["starting_face_at", "fold_source_held_at"] {
        assert!(
            CP_ENGINE_COMMANDS.contains(&name),
            "`{name}` is missing from CP_ENGINE_COMMANDS"
        );
    }
}

/// The strip's middle, (0, 0), lies inside face 9, the middle body panel:
/// the face Oriedita's own default (`inside(0, 0)`) finds too, since this
/// sheet sits at the origin.
#[test]
fn the_strip_holds_the_face_under_its_middle() {
    let mut session = CpSession::new();
    let document = open(&mut session, STRIP);
    let held = held_at(&session, document, None);
    assert_eq!(held.starting_face_id, 9);
    assert_eq!(held.found, HeldFaceFound::Middle);
    assert!(
        close(held.point, Point::new(0.0, 0.0), 1e-9),
        "the middle lies inside the face, so it is the point: {:?}",
        held.point
    );
    let source = source_of(&session, document, 1);
    assert_eq!(held.ring, face_ring(&source.segments, 9));

    let oriedita = session
        .folded_figure_fold_selected(
            document,
            &every_line(&session, document),
            -1,
            EstimationOrder::Order2,
            FoldedFigureModel::default(),
        )
        .expect("fold");
    let wireframe = oriedita.snapshot.wireframe.expect("wireframe");
    assert_eq!(wireframe.starting_face + 1, 9, "Oriedita's inside(0, 0)");
}

#[test]
fn a_spot_holds_the_face_under_it() {
    let mut session = CpSession::new();
    let document = open(&mut session, STRIP);
    for (spot, face) in [
        (Point::new(-80.0, -120.0), 1),
        (Point::new(40.0, 40.0), 10),
        (Point::new(-80.0, 40.0), 2),
    ] {
        let held = held_at(&session, document, Some(spot));
        assert_eq!(held.starting_face_id, face, "{spot:?}");
        assert_eq!(held.found, HeldFaceFound::Spot);
        assert_eq!(held.point, spot, "a spot inside the face is the point");
    }
}

/// A spot the paper being folded does not cover is no reason to refuse:
/// the fold holds its middle.
#[test]
fn a_spot_off_the_paper_holds_the_middle() {
    let mut session = CpSession::new();
    let document = open(&mut session, STRIP);
    let held = held_at(&session, document, Some(Point::new(500.0, 500.0)));
    assert_eq!(held.starting_face_id, 9);
    assert_eq!(held.found, HeldFaceFound::Middle);
}

/// A spot on a crease touches the faces either side; the one whose centroid
/// is first counter-clockwise from +x, seen with y up, holds. The strip's
/// pleat at x = -20 runs between faces 8 (left) and 9 (right): 9's centroid
/// lies at bearing about 0, 8's at about 180 degrees.
#[test]
fn a_spot_on_a_crease_holds_the_face_first_counter_clockwise_from_x() {
    let mut session = CpSession::new();
    let document = open(&mut session, STRIP);
    let held = held_at(&session, document, Some(Point::new(-20.0, 40.0)));
    assert_eq!(held.starting_face_id, 9);
    assert_eq!(held.found, HeldFaceFound::Spot);
    assert_ne!(
        held.point,
        Point::new(-20.0, 40.0),
        "the point is inside the face"
    );
    assert_eq!(
        held_at(&session, document, Some(held.point)).starting_face_id,
        9,
        "and names the same face again"
    );
}

/// The kabuto's middle is a vertex of several faces, so the tie-break
/// decides. Of the faces around (0, 0), face 1 (the triangle up and to the
/// right on screen) has its centroid first counter-clockwise from +x. That is
/// also Oriedita's fallback face here, by coincidence: it falls back to face
/// 1 whatever lies around the origin.
#[test]
fn the_kabuto_middle_is_a_vertex_and_the_tie_break_decides() {
    let mut session = CpSession::new();
    let document = open(&mut session, KABUTO);
    let held = held_at(&session, document, None);
    assert_eq!(held.starting_face_id, 1);
    assert_eq!(held.found, HeldFaceFound::Middle);
    let middle = Point::new(0.0, 0.0);
    assert!(
        held.ring.iter().any(|&corner| close(corner, middle, 1e-9)),
        "the face found has the middle as a corner: {:?}",
        held.ring
    );
    assert!(
        close(held.point, ring_centroid(&held.ring), 1e-9),
        "a middle on a vertex is no point inside the face, so the point is its centroid"
    );

    // The rule, written out: of the faces around the vertex, the smallest
    // bearing of the centroid, counter-clockwise from +x with y up.
    let source = source_of(&session, document, 1);
    let around: Vec<(i32, f64)> = (1..=18)
        .map(|face| (face, face_ring(&source.segments, face)))
        .filter(|(_, ring)| ring.iter().any(|&corner| close(corner, middle, 1e-9)))
        .map(|(face, ring)| {
            let centroid = ring_centroid(&ring);
            let bearing = (middle.y - centroid.y)
                .atan2(centroid.x - middle.x)
                .rem_euclid(std::f64::consts::TAU);
            (face, bearing)
        })
        .collect();
    assert!(around.len() > 2, "a vertex of several faces: {around:?}");
    let first = around
        .iter()
        .min_by(|a, b| a.1.total_cmp(&b.1))
        .map(|&(face, _)| face);
    assert_eq!(first, Some(held.starting_face_id));
}

/// The face found is the face the fold holds: the fold numbers the same
/// faces (it reads the same creases), and it never moves its starting face.
#[test]
fn the_fold_holds_the_face_found() {
    let mut session = CpSession::new();
    for (fixture, spot) in [
        (STRIP, None),
        (STRIP, Some(Point::new(40.0, 40.0))),
        (KABUTO, None),
        (KABUTO, Some(Point::new(-120.0, 60.0))),
    ] {
        let document = open(&mut session, fixture);
        let held = held_at(&session, document, spot);
        let folded = session
            .folded_figure_fold_selected(
                document,
                &every_line(&session, document),
                held.starting_face_id,
                EstimationOrder::Order2,
                FoldedFigureModel::default(),
            )
            .expect("fold");
        let wireframe = folded.snapshot.wireframe.expect("wireframe");
        assert_eq!(
            wireframe.starting_face + 1,
            usize::try_from(held.starting_face_id).expect("1-based"),
            "{fixture} {spot:?}"
        );
        let folded_ring: Vec<Point> = wireframe.faces[wireframe.starting_face]
            .iter()
            .map(|&point| wireframe.points[point])
            .collect();
        assert_eq!(folded_ring.len(), held.ring.len(), "{fixture} {spot:?}");
        for (folded, drawn) in folded_ring.iter().zip(&held.ring) {
            assert!(
                close(*folded, *drawn, 1e-6),
                "{fixture} {spot:?}: the held face stays where it is drawn: {folded:?} vs {drawn:?}"
            );
        }
    }
}

/// Re-holding the kabuto's source (folded from face 1) by another face: the
/// same creases from the new face, a digest the fold-with-order path
/// accepts, and the side of the paper the new face lies on, against face 1.
/// Faces 2, 3, 5, 8 and 18 show the paper from behind when face 1 is held;
/// 13 does not.
#[test]
fn a_source_held_by_another_face_is_folded_by_the_order_path() {
    let mut session = CpSession::new();
    let document = open(&mut session, KABUTO);
    let source = source_of(&session, document, 1);
    for (face, other_side) in [
        (2, true),
        (3, true),
        (5, true),
        (8, true),
        (18, true),
        (13, false),
        (1, false),
    ] {
        let spot = spot_in(&source.segments, face);
        let rehold = session
            .fold_source_held_at(&source, Some(spot))
            .expect("fold_source_held_at")
            .expect("faces");
        assert_eq!(rehold.held.starting_face_id, face);
        assert_eq!(rehold.held.found, HeldFaceFound::Spot);
        assert_eq!(rehold.other_side, other_side, "face {face}");
        assert_eq!(rehold.source.starting_face_id, face);
        assert_eq!(rehold.source.segments, source.segments);
        assert_eq!(rehold.source.aux_segments, source.aux_segments);
        assert_eq!(
            Some(rehold.source.digest.clone()),
            face_ring_digest_from_segments(&source.segments, face).map(|d| d.to_string()),
            "face {face}: the digest from the new face"
        );
        match session
            .folded_figure_fold_with_order(&rehold.source, &[], FoldedFigureModel::default())
            .expect("fold with order")
        {
            FoldWithOrderResult::Folded { handle, snapshot } => {
                let wireframe = snapshot.wireframe.expect("wireframe");
                assert_eq!(wireframe.starting_face + 1, face as usize);
                session.free_folded_figure(handle).expect("free");
            }
            FoldWithOrderResult::Refused { refusal } => {
                panic!("face {face}: the re-held source was refused: {refusal:?}")
            }
        }
    }

    // No spot holds the middle, as `starting_face_at` does.
    let middle = session
        .fold_source_held_at(&source, None)
        .expect("fold_source_held_at")
        .expect("faces");
    assert_eq!(middle.held, held_at(&session, document, None));
    assert!(!middle.other_side, "face 1 is face 1's side");
}

/// The strip from its middle panel, face 9: panels 2 and 4 face the same way
/// as 9, and 8 and 10 the other (they are the scenes seen mirrored).
#[test]
fn the_strip_panels_alternate_sides() {
    let mut session = CpSession::new();
    let document = open(&mut session, STRIP);
    let source = source_of(&session, document, 9);
    for (face, other_side) in [(2, false), (4, false), (9, false), (8, true), (10, true)] {
        let rehold = session
            .fold_source_held_at(&source, Some(spot_in(&source.segments, face)))
            .expect("fold_source_held_at")
            .expect("faces");
        assert_eq!(rehold.held.starting_face_id, face);
        assert_eq!(rehold.other_side, other_side, "face {face}");
    }
}

/// A source whose digest is not its creases' is refused, not re-based onto a
/// numbering it was not made for.
#[test]
fn a_source_with_another_digest_is_refused() {
    let mut session = CpSession::new();
    let document = open(&mut session, KABUTO);
    let source = source_of(&session, document, 1);
    let tampered = FoldSource {
        digest: "0000000000000000".to_string(),
        ..source.clone()
    };
    let error = session
        .fold_source_held_at(&tampered, None)
        .expect_err("refused");
    assert_eq!(error.code, "fold_source_digest_mismatch");

    // Editing the starting face in place is what the digest catches.
    let edited = FoldSource {
        starting_face_id: 2,
        ..source
    };
    let error = session
        .fold_source_held_at(&edited, None)
        .expect_err("refused");
    assert_eq!(error.code, "fold_source_digest_mismatch");
}

/// A selection resolves as the flat fold resolves it: one that names no
/// folding line widens to the whole document, as the fold does.
#[test]
fn a_selection_of_no_folding_line_reads_the_whole_document() {
    let mut session = CpSession::new();
    let document = open(&mut session, STRIP);
    let whole = held_at(&session, document, None);
    let none = session
        .starting_face_at(document, &[], None)
        .expect("starting_face_at")
        .expect("faces");
    assert_eq!(none, whole);
}

/// Lines that trace no faces have no face to hold: `None`, not an error, and
/// the fold that follows says why.
#[test]
fn lines_that_trace_no_faces_hold_nothing() {
    let mut session = CpSession::new();
    let document = session.load_cp("2 0 0 1 0\n2 0 1 1 1\n", "").expect("load");
    assert_eq!(
        session
            .starting_face_at(document, &[1, 2], Some(Point::new(0.5, 0.5)))
            .expect("starting_face_at"),
        None
    );
}
