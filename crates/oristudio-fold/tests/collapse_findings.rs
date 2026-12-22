//! Edit's foldability check on a Collapse
//! (`implementation-plans/fold-collapse-foldability-markers.md`): the pattern
//! a Collapse derives from its parent ([`derive`]), checked as Edit checks a
//! pattern drawn there, at the vertices the Collapse touches
//! ([`collapse_flat_findings`]), every finding in sheet points.
//!
//! What holds:
//!
//! - a vertex of the parent's that Edit marks, though it folds flat (an
//!   imported design's coordinates a hair off), is marked only where the
//!   Collapse touches it, and the engine's own check passes it there (D1,
//!   D2); the Collapse touches the vertices where it adds, takes away or
//!   re-letters a fold;
//! - a new mountain across the book's fold is a square (Maekawa) where they
//!   cross;
//! - folds that keep Maekawa's and Kawasaki's theorems but put one letter
//!   either side of the smallest angle give wedges (big-little-big), at a
//!   vertex inside the paper and at one on its edge, which the engine's own
//!   check never looks at;
//! - a new fold short of the edge is a triangle at its end, and so is one
//!   that ends on a precrease; the precreases themselves give nothing, nor
//!   does a new fold from edge to edge at its ends;
//! - a crease mark the Collapse folds is a fold wherever it crosses one;
//! - a Collapse that folds flat gives nothing;
//! - the findings are what Edit's `CheckCamv` gives on the same pattern drawn
//!   in the kernel directly;
//! - a fold short of flat is drawn at its angle
//!   (`implementation-plans/fold-collapse-fold-angles.md`, D9), so Edit checks
//!   each vertex it meets in 3D: the book's top layer opened alone across its
//!   folded edge is marked there, both layers opened together close, and a
//!   fold short of flat cannot close where it ends inside the paper; again
//!   what Edit gives on the same pattern;
//! - a Collapse sets every fold, so Edit has nothing undecided to report.

#![cfg(feature = "kernel")]

mod support;

use oristudio_cp::geometry::{FoldMagnitude, LineColor, LineSegment, Point as KernelPoint};
use oristudio_cp::operations::arrangement::add_line_segment_like_worker;
use oristudio_cp::{
    CommandDiagnostic, CreasePatternCommand, CreasePatternDocument, OperationId, execute_command,
};
use oristudio_fold::collapse::derive;
use oristudio_fold::{
    CollapseCrease, CollapseError, CollapseHold, CollapseNamed, CollapseNewCrease, CollapseNewMark,
    CollapseRefusal, CollapseTo, Collapsing, CreasePatternInput, Direction, ImportKind,
    ImportSegment, KernelFrame, Letter, Sheet, StartSide, State, VertexRule,
    collapse_flat_findings, flat_findings,
};
use support::{NUDGE, NUDGED_AT, Point, all, fold, imported, nudged, x_eq};

const C: Point = [0.5, 0.5];
const M: Letter = Letter::Mountain;
const V: Letter = Letter::Valley;

fn square() -> State {
    State::flat(Sheet::square(), StartSide::Front).unwrap_or_else(|e| panic!("{e}"))
}

/// The square folded in half, its right half over its left along x = ½.
fn book() -> State {
    fold(&square(), &all(x_eq(0.5), [0.9, 0.5], Direction::Valley)).state
}

/// The square precreased along both diagonals, both midlines and y = ¼.
fn precreased() -> State {
    let flat = |letter| ImportKind::Unassigned { hint: Some(letter) };
    imported(&[
        ([0.0, 0.0], [1.0, 1.0], flat(V)),
        ([1.0, 0.0], [0.0, 1.0], flat(V)),
        ([0.5, 0.0], [0.5, 1.0], flat(M)),
        ([0.0, 0.5], [1.0, 0.5], flat(M)),
        ([0.0, 0.25], [1.0, 0.25], flat(V)),
    ])
}

fn stretch(a: Point, b: Point, to: CollapseTo) -> CollapseCrease {
    CollapseCrease {
        a,
        b,
        to,
        angle: None,
    }
}

fn new_crease(a: Point, b: Point, to: Letter) -> CollapseNewCrease {
    CollapseNewCrease {
        a,
        b,
        to,
        angle: None,
    }
}

/// A Collapse that changes none of the parent's creases and folds these.
fn adding(new_creases: Vec<CollapseNewCrease>) -> CollapseNamed {
    CollapseNamed {
        creases: Vec::new(),
        new_creases,
        new_marks: Vec::new(),
    }
}

/// Where the ray from `from` at `degrees` from the x axis leaves the unit
/// square, on its edge exactly.
fn to_edge(from: Point, degrees: f64) -> Point {
    let (sin, cos) = degrees.to_radians().sin_cos();
    let d = [cos, sin];
    let mut leaves: Option<(f64, Point)> = None;
    for (k, edge) in [(0, 0.0), (0, 1.0), (1, 0.0), (1, 1.0)] {
        if d[k].abs() < 1e-12 {
            continue;
        }
        let t = (edge - from[k]) / d[k];
        let other = from[1 - k] + t * d[1 - k];
        if t <= 1e-12 || !(-1e-12..=1.0 + 1e-12).contains(&other) {
            continue;
        }
        if leaves.is_none_or(|(s, _)| t < s) {
            let mut p = [0.0; 2];
            p[k] = edge;
            p[1 - k] = other;
            leaves = Some((t, p));
        }
    }
    leaves.map_or_else(|| panic!("{from:?} at {degrees}°"), |(_, p)| p)
}

/// What Edit marks on the pattern a Collapse derives from `parent`.
fn findings(parent: &State, named: &CollapseNamed) -> Vec<CommandDiagnostic> {
    let derived = derive(parent, named).unwrap_or_else(|e| panic!("{} {e}", e.code()));
    collapse_flat_findings(parent, &derived)
}

/// The finding's point, which every flat finding has.
fn point(finding: &CommandDiagnostic) -> Point {
    let p = finding
        .point
        .unwrap_or_else(|| panic!("no point: {finding:?}"));
    [p.x, p.y]
}

fn near(p: Point, q: Point) -> bool {
    (p[0] - q[0]).abs() < 1e-9 && (p[1] - q[1]).abs() < 1e-9
}

/// A segment's direction from its first end, in degrees from the x axis,
/// in `[0, 360)`.
fn bearing(segment: &LineSegment) -> f64 {
    let degrees = (segment.b.y - segment.a.y)
        .atan2(segment.b.x - segment.a.x)
        .to_degrees();
    degrees.rem_euclid(360.0)
}

/// The one finding of `found`, of `rule`, at `at`, as Edit spells one.
fn only<'a>(found: &'a [CommandDiagnostic], rule: &str, at: Point) -> &'a CommandDiagnostic {
    let [finding] = found else {
        panic!("one finding, not {found:#?}");
    };
    assert_eq!(finding.kind, "CheckCamv");
    assert_eq!(finding.severity, "error");
    assert_eq!(finding.rule.as_deref(), Some(rule), "{finding:#?}");
    assert!(near(point(finding), at), "{finding:#?}");
    finding
}

/// The directions of the finding's violating wedges, from its point.
fn violating(finding: &CommandDiagnostic) -> Vec<f64> {
    let at = point(finding);
    for wedge in &finding.big_little_big {
        assert!(
            near([wedge.segment.a.x, wedge.segment.a.y], at),
            "{wedge:?}"
        );
    }
    finding
        .big_little_big
        .iter()
        .filter(|w| w.violating)
        .map(|w| bearing(&w.segment))
        .collect()
}

/// Whether the engine's own check at each vertex lets `named` through.
fn passes_the_engines_own_check(parent: &State, named: &CollapseNamed) -> bool {
    !matches!(
        Collapsing::new(parent, named),
        Err(CollapseError::Refused(
            CollapseRefusal::NotFlatAtVertex { .. }
        ))
    )
}

#[test]
fn a_new_mountain_across_the_books_fold_is_a_square_where_they_cross() {
    let named = adding(vec![new_crease([0.0, 0.5], [1.0, 0.5], M)]);
    let found = findings(&book(), &named);
    let finding = only(&found, "Maekawa", C);
    // Two valleys and two mountains.
    assert_eq!(finding.violation_color.as_deref(), Some("Equal"));
    assert!(finding.big_little_big.is_empty());
}

#[test]
fn one_letter_either_side_of_the_smallest_angle_inside_the_paper_gives_wedges() {
    // Four folds at the centre, 100°, 40°, 80° and 140° apart: Kawasaki's
    // sums are 180° each and three mountains to a valley keep Maekawa's, but
    // the 40° angle, smaller than both its neighbours, lies between two
    // mountains, which cannot both fold over it.
    let named = adding(vec![
        new_crease(to_edge(C, 0.0), C, M),
        new_crease(to_edge(C, 100.0), C, M),
        new_crease(to_edge(C, 140.0), C, M),
        new_crease(to_edge(C, 220.0), C, V),
    ]);
    let parent = square();
    let found = findings(&parent, &named);
    let finding = only(&found, "BigLittleBig", C);
    assert_eq!(finding.big_little_big.len(), 4);
    let [wedge] = violating(finding)[..] else {
        panic!("one violating wedge: {finding:#?}");
    };
    assert!(
        (wedge - 100.0).abs() < 1e-6 || (wedge - 140.0).abs() < 1e-6,
        "{wedge}"
    );
    // The engine's own check, Maekawa's and Kawasaki's theorems, passes it.
    assert!(passes_the_engines_own_check(&parent, &named));
}

#[test]
fn a_vertex_on_the_paper_edge_is_checked() {
    // Three folds from the middle of the bottom edge, at 60°, 80° and 130°:
    // the 20° angle between the first two, smaller than its neighbours (60°
    // and 50°), lies between two mountains.
    let e = [0.5, 0.0];
    let named = adding(vec![
        new_crease(e, to_edge(e, 60.0), M),
        new_crease(e, to_edge(e, 80.0), M),
        new_crease(e, to_edge(e, 130.0), V),
    ]);
    let parent = square();
    let found = findings(&parent, &named);
    let finding = only(&found, "BigLittleBig", e);
    // The paper's edge either side, and the three folds.
    assert_eq!(finding.big_little_big.len(), 5);
    let [wedge] = violating(finding)[..] else {
        panic!("one violating wedge: {finding:#?}");
    };
    assert!(
        (wedge - 60.0).abs() < 1e-6 || (wedge - 80.0).abs() < 1e-6,
        "{wedge}"
    );
    // The engine's own check looks only inside the paper.
    assert!(passes_the_engines_own_check(&parent, &named));
}

#[test]
fn a_new_fold_short_of_the_edge_is_a_triangle_at_its_end() {
    let named = adding(vec![new_crease([0.0, 0.6], [0.3, 0.6], V)]);
    let found = findings(&precreased(), &named);
    only(&found, "NumberOfFolds", [0.3, 0.6]);
}

#[test]
fn a_new_fold_from_edge_to_edge_gives_nothing_at_its_ends() {
    // Across both flat diagonals and the flat vertical midline, which do not
    // fold.
    let named = adding(vec![new_crease([0.0, 0.75], [1.0, 0.75], V)]);
    assert_eq!(findings(&precreased(), &named), []);
    assert_eq!(findings(&square(), &named), []);
}

#[test]
fn a_fold_ending_on_a_precrease_ends_alone_and_precreases_give_nothing() {
    let parent = precreased();
    // It ends on the flat diagonal through (0.25, 0.75), which does not fold.
    let named = adding(vec![new_crease([0.0, 0.75], [0.25, 0.75], M)]);
    only(&findings(&parent, &named), "NumberOfFolds", [0.25, 0.75]);
    // The precreases themselves, ends inside the paper and crossings, are
    // nothing to Edit's check.
    let lines = CreasePatternInput::of_state(&parent).segments;
    assert_eq!(flat_findings(parent.sheet(), &lines, &[]), []);
    // Nor are the marks a Collapse adds.
    let marks = CollapseNamed {
        creases: Vec::new(),
        new_creases: Vec::new(),
        new_marks: vec![CollapseNewMark {
            a: [0.2, 0.6],
            b: [0.45, 0.6],
            letter: V,
        }],
    };
    assert_eq!(findings(&parent, &marks), []);
}

#[test]
fn a_crease_mark_the_collapse_folds_is_a_fold_where_it_crosses_one() {
    // The book, with a crease mark across it along y = ¾.
    let parent = imported(&[
        ([0.5, 0.0], [0.5, 1.0], ImportKind::Valley),
        (
            [0.0, 0.75],
            [1.0, 0.75],
            ImportKind::CreaseMark { letter: V },
        ),
    ]);
    assert_eq!(parent.crease_marks().len(), 1);
    // Folding the mark as a valley puts four valleys where it crosses the
    // book's fold.
    let named = CollapseNamed::existing(&[stretch([0.0, 0.75], [1.0, 0.75], CollapseTo::Valley)]);
    let found = findings(&parent, &named);
    let finding = only(&found, "Maekawa", [0.5, 0.75]);
    assert_eq!(
        finding.violation_color.as_deref(),
        Some("NotEnoughMountain")
    );
    // The engine's own check refuses it at the same vertex.
    match Collapsing::new(&parent, &named) {
        Err(CollapseError::Refused(CollapseRefusal::NotFlatAtVertex { rule, point })) => {
            assert_eq!(rule, VertexRule::Maekawa);
            assert!(near(point, [0.5, 0.75]), "{point:?}");
        }
        other => panic!("{other:?}"),
    }
}

#[test]
fn a_collapse_that_folds_flat_gives_nothing() {
    // A preliminary base from the precreased square.
    let (m, v) = (CollapseTo::Mountain, CollapseTo::Valley);
    let preliminary = CollapseNamed::existing(&[
        stretch(C, [0.0, 0.0], m),
        stretch(C, [1.0, 1.0], m),
        stretch(C, [1.0, 0.0], m),
        stretch(C, [0.0, 1.0], m),
        stretch(C, [0.5, 0.0], v),
        stretch(C, [0.5, 1.0], v),
        stretch(C, [0.0, 0.5], m),
        stretch(C, [1.0, 0.5], v),
    ]);
    assert_eq!(findings(&precreased(), &preliminary), []);
    // The book folded in quarters: a valley on its left half, which faces up,
    // and a mountain on its right half, which shows its back.
    let quarters = adding(vec![
        new_crease([0.0, 0.5], C, V),
        new_crease(C, [1.0, 0.5], M),
    ]);
    assert_eq!(findings(&book(), &quarters), []);
}

/// A fold drawn in Edit: its ends on the sheet, and its letter.
type Drawn = (Point, Point, Letter);

/// A line drawn in Edit: its ends on the sheet, its colour, and its fold
/// angle in degrees when it is short of flat.
type DrawnLine = (Point, Point, LineColor, Option<f64>);

/// Edit's colour for a fold of `letter`.
fn colour(letter: Letter) -> LineColor {
    match letter {
        Letter::Mountain => LineColor::Red1,
        Letter::Valley => LineColor::Blue2,
    }
}

/// Edit's `CheckCamv` on the unit square's border and `lines`, every line
/// drawn whole through the kernel's insertion path for a drawn line, as Edit
/// draws one; its points and segments back in sheet coordinates.
fn drawn_in_edit(lines: impl IntoIterator<Item = DrawnLine>) -> Vec<CommandDiagnostic> {
    let frame = KernelFrame::of(&Sheet::square());
    let place = |p: Point| {
        let [x, y] = frame.to_model(p);
        KernelPoint::new(x, y)
    };
    let back = |p: KernelPoint| {
        let [x, y] = frame.to_sheet([p.x, p.y]);
        KernelPoint::new(x, y)
    };
    let corners: [Point; 4] = [[0.0, 0.0], [1.0, 0.0], [1.0, 1.0], [0.0, 1.0]];
    let border = (0..4).map(|i| (corners[i], corners[(i + 1) % 4], LineColor::Black0, None));
    let mut document = CreasePatternDocument::default();
    for (a, b, color, degrees) in border.chain(lines) {
        let magnitude = degrees.map(|d| {
            FoldMagnitude::from_degrees(d).unwrap_or_else(|| panic!("{d}° is not Edit's"))
        });
        add_line_segment_like_worker(
            &mut document.crease_pattern,
            &LineSegment::with_color(place(a), place(b), color).with_fold_magnitude(magnitude),
        );
    }
    let result = execute_command(
        &mut document,
        CreasePatternCommand::new(OperationId::CheckCamv),
    )
    .unwrap_or_else(|e| panic!("{e:?}"));
    result
        .diagnostic_entries
        .into_iter()
        .map(|mut entry| {
            entry.point = entry.point.map(back);
            for wedge in &mut entry.big_little_big {
                wedge.segment = wedge
                    .segment
                    .with_coordinates(back(wedge.segment.a), back(wedge.segment.b));
            }
            entry
        })
        .collect()
}

/// What each finding says, in an order of their own: its kind, severity,
/// rule, colour, message and residual, its point, and each wedge's
/// direction, colour and verdict. A segment's far end is left out: the
/// Collapse draws a parent's crease cut where its precreases met it, Edit
/// draws it whole here.
fn said(found: &[CommandDiagnostic]) -> Vec<String> {
    // To 1e-9, and never a negative zero.
    let round = |v: f64, scale: f64| (v * scale).round() / scale + 0.0;
    let mut said: Vec<String> = found
        .iter()
        .map(|f| {
            let [x, y] = point(f);
            let mut wedges: Vec<String> = f
                .big_little_big
                .iter()
                .map(|w| {
                    let direction = round(bearing(&w.segment), 1e6).rem_euclid(360.0) + 0.0;
                    format!("{direction} {:?} {}", w.segment.color, w.violating)
                })
                .collect();
            wedges.sort();
            format!(
                "{} {} {:?} {:?} {:?} {:?} ({}, {}) [{}]",
                f.kind,
                f.severity,
                f.rule,
                f.violation_color,
                f.message,
                f.residual_degrees.map(|r| round(r, 1e6)),
                round(x, 1e9),
                round(y, 1e9),
                wedges.join(", ")
            )
        })
        .collect();
    said.sort();
    said
}

#[test]
fn the_findings_are_edits_on_the_same_pattern_drawn_in_the_kernel() {
    let e = [0.5, 0.0];
    let cases: Vec<(State, CollapseNamed, Vec<Drawn>)> = vec![
        // A new mountain across the book's valley.
        (
            book(),
            adding(vec![new_crease([0.0, 0.5], [1.0, 0.5], M)]),
            vec![([0.5, 0.0], [0.5, 1.0], V), ([0.0, 0.5], [1.0, 0.5], M)],
        ),
        // Big-little-big inside the paper.
        (
            square(),
            adding(vec![
                new_crease(to_edge(C, 0.0), C, M),
                new_crease(to_edge(C, 100.0), C, M),
                new_crease(to_edge(C, 140.0), C, M),
                new_crease(to_edge(C, 220.0), C, V),
            ]),
            vec![
                (to_edge(C, 0.0), C, M),
                (to_edge(C, 100.0), C, M),
                (to_edge(C, 140.0), C, M),
                (to_edge(C, 220.0), C, V),
            ],
        ),
        // Big-little-big on the paper's edge.
        (
            square(),
            adding(vec![
                new_crease(e, to_edge(e, 60.0), M),
                new_crease(e, to_edge(e, 80.0), M),
                new_crease(e, to_edge(e, 130.0), V),
            ]),
            vec![
                (e, to_edge(e, 60.0), M),
                (e, to_edge(e, 80.0), M),
                (e, to_edge(e, 130.0), V),
            ],
        ),
        // Short of the edge, and ending on a precrease: Edit has neither the
        // precreases nor anything else here but the border.
        (
            precreased(),
            adding(vec![
                new_crease([0.0, 0.6], [0.3, 0.6], V),
                new_crease([0.0, 0.75], [0.25, 0.75], M),
            ]),
            vec![([0.0, 0.6], [0.3, 0.6], V), ([0.0, 0.75], [0.25, 0.75], M)],
        ),
        // The preliminary base, its creases cut where the precrease along
        // y = ¼ met them, against Edit's drawn whole.
        (
            precreased(),
            CollapseNamed::existing(&[
                stretch([0.0, 0.0], [1.0, 1.0], CollapseTo::Mountain),
                stretch([1.0, 0.0], [0.0, 1.0], CollapseTo::Mountain),
                stretch([0.5, 0.0], [0.5, 1.0], CollapseTo::Valley),
                stretch([0.0, 0.5], C, CollapseTo::Mountain),
                stretch(C, [1.0, 0.5], CollapseTo::Valley),
            ]),
            vec![
                ([0.0, 0.0], [1.0, 1.0], M),
                ([1.0, 0.0], [0.0, 1.0], M),
                ([0.5, 0.0], [0.5, 1.0], V),
                ([0.0, 0.5], C, M),
                (C, [1.0, 0.5], V),
            ],
        ),
        // Both diagonals mountains: Maekawa's count broken at the centre,
        // the midlines left flat.
        (
            precreased(),
            CollapseNamed::existing(&[
                stretch([0.0, 0.0], [1.0, 1.0], CollapseTo::Mountain),
                stretch([1.0, 0.0], [0.0, 1.0], CollapseTo::Mountain),
            ]),
            vec![([0.0, 0.0], [1.0, 1.0], M), ([1.0, 0.0], [0.0, 1.0], M)],
        ),
    ];
    let mut marked = 0;
    for (parent, named, folds) in &cases {
        let ours = findings(parent, named);
        let edits = drawn_in_edit(folds.iter().map(|&(a, b, l)| (a, b, colour(l), None)));
        assert_eq!(said(&ours), said(&edits), "{named:?}");
        marked += ours.len();
    }
    // Every case but the preliminary base marks something.
    assert_eq!(marked, 6);
}

/// A new fold left short of flat, at `degrees`.
fn open_crease(a: Point, b: Point, to: Letter, degrees: f64) -> CollapseNewCrease {
    CollapseNewCrease {
        angle: Some(degrees),
        ..new_crease(a, b, to)
    }
}

/// A Collapse with a fold short of flat, the folds Edit is given for it, and
/// what Edit marks: each finding's rule and point.
struct OpenCase {
    parent: State,
    named: CollapseNamed,
    drawn: Vec<DrawnLine>,
    marks: Vec<(&'static str, Point)>,
}

/// Collapses that fold short of flat: each one's parent and folds, the
/// lines Edit would hold for it, and what Edit marks.
fn open_cases() -> Vec<OpenCase> {
    let (red, blue) = (LineColor::Red1, LineColor::Blue2);
    let book_fold = ([0.5, 0.0], [0.5, 1.0], blue, None);
    vec![
        // The book's top layer alone at 90° across its folded edge: three
        // folds at C, two of them full, which cannot close. Edit's sentence
        // for a vertex of three that does not close is its rigid one.
        OpenCase {
            parent: book(),
            named: adding(vec![open_crease(C, [1.0, 0.5], V, 90.0)]),
            drawn: vec![book_fold, (C, [1.0, 0.5], blue, Some(90.0))],
            marks: vec![("Rigid", C)],
        },
        // Through both layers at 90°: a valley on the left half, which faces
        // up, and a mountain on the right, which shows its back. It closes.
        OpenCase {
            parent: book(),
            named: adding(vec![
                open_crease([0.0, 0.5], C, V, 90.0),
                open_crease(C, [1.0, 0.5], M, 90.0),
            ]),
            drawn: vec![
                book_fold,
                ([0.0, 0.5], C, blue, Some(90.0)),
                (C, [1.0, 0.5], red, Some(90.0)),
            ],
            marks: vec![],
        },
        // Through both layers, at 90° on one and 60° on the other: four folds
        // that miss closing.
        OpenCase {
            parent: book(),
            named: adding(vec![
                open_crease([0.0, 0.5], C, V, 90.0),
                open_crease(C, [1.0, 0.5], M, 60.0),
            ]),
            drawn: vec![
                book_fold,
                ([0.0, 0.5], C, blue, Some(90.0)),
                (C, [1.0, 0.5], red, Some(60.0)),
            ],
            marks: vec![("Closure", C)],
        },
        // The book's own fold opened to 90°: its ends are on the paper's edge.
        OpenCase {
            parent: book(),
            named: CollapseNamed::existing(&[CollapseCrease {
                angle: Some(90.0),
                ..stretch([0.5, 0.0], [0.5, 1.0], CollapseTo::Valley)
            }]),
            drawn: vec![([0.5, 0.0], [0.5, 1.0], blue, Some(90.0))],
            marks: vec![],
        },
        // Short of the edge, and ending on a flat diagonal: alone at its end,
        // a fold short of flat cannot close.
        OpenCase {
            parent: precreased(),
            named: adding(vec![
                open_crease([0.0, 0.6], [0.3, 0.6], V, 90.0),
                open_crease([0.0, 0.75], [0.25, 0.75], M, 45.0),
            ]),
            drawn: vec![
                ([0.0, 0.6], [0.3, 0.6], blue, Some(90.0)),
                ([0.0, 0.75], [0.25, 0.75], red, Some(45.0)),
            ],
            marks: vec![("Rigid", [0.3, 0.6]), ("Rigid", [0.25, 0.75])],
        },
        // From edge to edge across the flat diagonals and midline, which do
        // not fold: no vertex.
        OpenCase {
            parent: precreased(),
            named: adding(vec![open_crease([0.0, 0.6], [1.0, 0.6], V, 90.0)]),
            drawn: vec![([0.0, 0.6], [1.0, 0.6], blue, Some(90.0))],
            marks: vec![],
        },
    ]
}

#[test]
fn a_fold_short_of_flat_is_drawn_at_its_angle_and_edit_checks_its_vertices_in_3d() {
    for case in open_cases() {
        let ours = findings(&case.parent, &case.named);
        let edits = drawn_in_edit(case.drawn.iter().copied());
        assert_eq!(said(&ours), said(&edits), "{:?}", case.named);
        // Edit's 3D words for a vertex that does not close, never a flat
        // rule.
        assert_eq!(ours.len(), case.marks.len(), "{ours:#?}");
        for (rule, at) in &case.marks {
            let marked = ours.iter().any(|f| {
                f.kind == "SpatialClosure"
                    && f.severity == "error"
                    && f.rule.as_deref() == Some(*rule)
                    && near(point(f), *at)
            });
            assert!(marked, "{rule} at {at:?}: {ours:#?}");
        }
    }
}

#[test]
fn a_collapse_sets_every_fold_so_edit_has_nothing_undecided() {
    // Edit's information (a crease it could not decide, a vertex it did not
    // check) never comes from a Collapse, which sets every fold.
    for case in open_cases() {
        let ours = findings(&case.parent, &case.named);
        assert!(
            ours.iter().all(|f| f.severity != "info"),
            "{:?}: {ours:#?}",
            case.named
        );
    }
    // Drawn as undecided lines, the precreases the check model leaves out
    // would give Edit something to solve where the fold crosses them.
    let undecided = LineColor::None;
    let edits = drawn_in_edit([
        ([0.0, 0.6], [1.0, 0.6], LineColor::Blue2, Some(90.0)),
        ([0.0, 0.0], [1.0, 1.0], undecided, None),
        ([1.0, 0.0], [0.0, 1.0], undecided, None),
        ([0.5, 0.0], [0.5, 1.0], undecided, None),
    ]);
    assert!(edits.iter().any(|f| f.severity == "info"), "{edits:#?}");
}

/// The vertex where [`nudged`]'s folds cross.
const P: Point = NUDGED_AT;

#[test]
fn edit_marks_a_vertex_of_the_parents_only_where_the_collapse_touches_it() {
    let parent = nudged();
    // Edit's check on the parent alone marks its vertex: Kawasaki's sum, the
    // letters correct.
    let lines = CreasePatternInput::of_state(&parent).segments;
    let found = flat_findings(parent.sheet(), &lines, &[]);
    let finding = only(&found, "Angles", P);
    assert_eq!(finding.violation_color.as_deref(), Some("Correct"));
    // A new valley across the top right corner touches nothing of it: Edit,
    // given the whole pattern, marks the vertex still, and the Collapse
    // keeps none of that.
    let corner = adding(vec![new_crease([0.8, 1.0], [1.0, 0.8], V)]);
    let derived = derive(&parent, &corner).unwrap_or_else(|e| panic!("{e}"));
    let drawn: Vec<ImportSegment> = derived.new_folds().collect();
    only(
        &flat_findings(parent.sheet(), derived.lines(), &drawn),
        "Angles",
        P,
    );
    assert!(!derived.touches(P));
    assert_eq!(collapse_flat_findings(&parent, &derived), []);
    // Every letter there turned over: the vertex is the Collapse's, and Edit
    // marks it as it marked the parent's, while the engine's own check passes
    // it, as the import does the parent.
    let (m, v) = (CollapseTo::Mountain, CollapseTo::Valley);
    let turned = CollapseNamed::existing(&[
        stretch([0.0, 0.25], [1.0, 0.25], v),
        stretch([0.25, 0.0], P, m),
        stretch(P, [0.25 + NUDGE, 1.0], v),
    ]);
    let found = findings(&parent, &turned);
    let finding = only(&found, "Angles", P);
    assert_eq!(finding.violation_color.as_deref(), Some("Correct"));
    assert!(passes_the_engines_own_check(&parent, &turned));
}

#[test]
fn a_collapse_touches_the_vertices_where_it_adds_takes_away_or_reletters_a_fold() {
    let parent = precreased();
    // The left diagonal half folded, and a new valley from the left edge to
    // the flat vertical midline.
    let named = CollapseNamed {
        creases: vec![stretch([0.0, 0.0], C, CollapseTo::Valley)],
        new_creases: vec![new_crease([0.0, 0.75], [0.5, 0.75], V)],
        new_marks: Vec::new(),
    };
    let derived = derive(&parent, &named).unwrap_or_else(|e| panic!("{e}"));
    // The half folded is all that changed, in the two pieces the precrease
    // along y = ¼ cuts it into, both valleys now.
    let mut changed: Vec<(Point, Point)> = derived
        .changed()
        .iter()
        .map(|s| {
            assert_eq!(s.kind, ImportKind::Valley, "{s:?}");
            if s.from[0] <= s.to[0] {
                (s.from, s.to)
            } else {
                (s.to, s.from)
            }
        })
        .collect();
    changed.sort_by(|p, q| p.0[0].total_cmp(&q.0[0]));
    let [(a, b), (c, d)] = changed[..] else {
        panic!("two pieces: {changed:?}");
    };
    let quarter = [0.25, 0.25];
    for (p, q) in [(a, [0.0, 0.0]), (b, quarter), (c, quarter), (d, C)] {
        assert!(near(p, q), "{changed:?}");
    }
    // Its ends and the point between, the new fold's ends and every crease
    // it crosses on the way.
    for p in [
        [0.0, 0.0],
        quarter,
        C,
        [0.0, 0.75],
        [0.25, 0.75],
        [0.5, 0.75],
    ] {
        assert!(derived.touches(p), "{p:?}");
    }
    // Not the other half, the corners, the top of the flat midline the new
    // fold ends on, or the paper past that end.
    for p in [
        [1.0, 1.0],
        [0.75, 0.75],
        [1.0, 0.0],
        [0.5, 1.0],
        [0.6, 0.75],
    ] {
        assert!(!derived.touches(p), "{p:?}");
    }
    // A stretch named with the letter it has changes nothing.
    let book = book();
    let same = CollapseNamed::existing(&[stretch([0.5, 0.0], [0.5, 1.0], CollapseTo::Valley)]);
    let derived = derive(&book, &same).unwrap_or_else(|e| panic!("{e}"));
    assert_eq!(derived.changed(), []);
    assert!(!derived.touches(C));
}

#[test]
fn derive_refuses_what_comes_before_the_vertex_check_and_leaves_that_check_to_the_import() {
    let parent = precreased();
    assert_eq!(
        derive(&parent, &CollapseNamed::default()),
        Err(CollapseRefusal::Empty)
    );
    // Letters that break Maekawa's theorem at the centre derive: the
    // engine's own check comes after, as `Collapsing::holding` runs it.
    let diagonals = CollapseNamed::existing(&[
        stretch([0.0, 0.0], [1.0, 1.0], CollapseTo::Mountain),
        stretch([1.0, 0.0], [0.0, 1.0], CollapseTo::Mountain),
    ]);
    let derived = derive(&parent, &diagonals).unwrap_or_else(|e| panic!("{e}"));
    assert_eq!(derived.named().creases.len(), 2);
    assert!(derived.folded_marks().is_empty());
    assert_eq!(derived.new_folds().count(), 0);
    // Every line the parent has, its diagonals folded.
    assert_eq!(
        derived.lines().len(),
        CreasePatternInput::of_state(&parent).segments.len()
    );
    assert_eq!(derived.input().segments, derived.lines());
    match Collapsing::from_derived(&parent, derived, CollapseHold::Root) {
        Err(CollapseError::Refused(CollapseRefusal::NotFlatAtVertex { rule, point })) => {
            assert_eq!(rule, VertexRule::Maekawa);
            assert!(near(point, C), "{point:?}");
        }
        other => panic!("{other:?}"),
    }
}
