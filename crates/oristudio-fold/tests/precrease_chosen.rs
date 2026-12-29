//! A precrease through chosen layers (`State::precrease_chosen`): only the
//! layers its seed chooses, and those the paper joins to them on the line.
//!
//! Synthetic models only:
//!
//! - **the book**, the square folded right over left along x = 0.5: two
//!   layers joined at the bend x = 0.5;
//! - **the quarter**, the book folded top down along y = 0.5: four layers
//!   in [0, ½]², bottom to top the sheet's lower-left, lower-right,
//!   upper-right and upper-left quarters, joined pairwise at the bends
//!   x = ½ (lower-left to lower-right, upper-left to upper-right) and
//!   y = ½ (lower-left to upper-left, lower-right to upper-right), all four
//!   meeting at the sheet's centre;
//! - **the folded precrease**, the square precreased along x = ¼ and folded
//!   along its diagonal y = x, the lower-right triangle over the upper-left
//!   one: along x = ¼ the line runs along the precrease in the bottom layer
//!   and crosses the top one, the two one flap past x = ¼, joined by the
//!   diagonal.

mod support;

use std::cmp::Ordering::Equal;

use oristudio_fold::{
    ClosurePolicy, CreaseKind, Direction, Extent, Fix, Folded, Letter, PlainFold, Refused, Seed,
    Sheet, StartSide, State,
};
use support::*;

use Direction::{Mountain, Valley};

fn square() -> State {
    State::flat(Sheet::square(), StartSide::Front).unwrap_or_else(|e| panic!("{e}"))
}

/// The square folded right over left along x = ½.
fn book() -> State {
    fold(&square(), &all(x_eq(0.5), [0.9, 0.5], Valley)).state
}

/// The book folded top down along y = ½.
fn quarter() -> State {
    fold(&book(), &all(y_eq(0.5), [0.25, 0.9], Valley)).state
}

/// The square with a strip along its left edge folded behind it.
fn strip_behind() -> State {
    fold(&square(), &all(x_eq(0.1), [0.05, 0.5], Mountain)).state
}

/// The book with the free edge of its top layer folded back over it.
fn edge_folded_back() -> State {
    let edge = depth(x_eq(0.1), [0.05, 0.5], Valley, [0.95, 0.5], 1);
    fold(&book(), &edge).state
}

// Sheet points inside each quarter, away from every crease.
const LOWER_LEFT: Point = [0.2, 0.3];
const LOWER_RIGHT: Point = [0.8, 0.3];
const UPPER_RIGHT: Point = [0.8, 0.7];
const UPPER_LEFT: Point = [0.2, 0.7];

/// The square precreased along x = ¼, then folded along y = x, the
/// lower-right triangle over the upper-left one.
fn folded_precrease() -> State {
    let creased = precrease(&square(), &all(x_eq(0.25), [0.9, 0.5], Valley)).state;
    fold(
        &creased,
        &all(through([0.0, 0.0], [1.0, 1.0]), [0.9, 0.1], Valley),
    )
    .state
}

// On the folded precrease, sheet points that lie at (0.5, 0.8) in the model
// frame, past x = ¼: the bottom layer, whose precrease the line x = ¼ runs
// along, and the top layer, which it crosses.
const CREASED: Point = [0.5, 0.8];
const CROSSED: Point = [0.8, 0.5];
const PAST: Point = [0.6, 0.9];

/// The creases along sheet x = ¼ above the diagonal — the bottom layer's
/// precrease — bottom to top, as their ends' heights and kinds.
fn precrease_along(state: &State) -> Vec<(f64, f64, CreaseKind)> {
    let mut found: Vec<(f64, f64, CreaseKind)> = state
        .creases()
        .iter()
        .filter_map(|c| {
            let [a, b] = c.vertices.map(|v| state.parts().vertices[v.0 as usize]);
            let on = (a[0] - 0.25).abs() < 1e-12 && (b[0] - 0.25).abs() < 1e-12;
            (on && a[1].min(b[1]) > 0.25 - 1e-12).then(|| (a[1].min(b[1]), a[1].max(b[1]), c.kind))
        })
        .collect();
    found.sort_by(|x, y| x.0.total_cmp(&y.0));
    found
}

fn chosen(state: &State, op: &PlainFold, extent: &Extent) -> Folded {
    state
        .precrease_chosen(op, extent)
        .unwrap_or_else(|e| panic!("refused: {e} ({:?}) fixes {:?}", e.refusal, e.fixes))
}

fn chosen_refused(state: &State, op: &PlainFold, extent: &Extent) -> Refused {
    match state.precrease_chosen(op, extent) {
        Ok(folded) => panic!("creased {:?}", folded.report.analysis.moving),
        Err(e) => e,
    }
}

/// The layers at sheet points, as a seed names them.
fn layers(op: PlainFold, at: &[Point]) -> PlainFold {
    op.with_seed(Seed::Flaps { at: at.to_vec() })
}

/// The flat creases a step made, as sheet segments' midpoints and letters.
fn new_flat(state: &State, step: u32) -> Vec<(Point, Letter)> {
    state
        .creases()
        .iter()
        .filter(|c| c.made_at == step)
        .filter_map(|c| match c.kind {
            CreaseKind::Flat(letter) => {
                let [a, b] = c.vertices.map(|v| state.parts().vertices[v.0 as usize]);
                Some(([(a[0] + b[0]) / 2.0, (a[1] + b[1]) / 2.0], letter))
            }
            _ => None,
        })
        .collect()
}

/// Whether a flat crease made at `step` lies along the sheet segment from
/// `a` to `b` (its midpoint on it).
fn creased_along(state: &State, step: u32, a: Point, b: Point) -> bool {
    new_flat(state, step).iter().any(|(m, _)| {
        let (dx, dy) = (b[0] - a[0], b[1] - a[1]);
        let len = dx.hypot(dy);
        let off = ((m[0] - a[0]) * dy - (m[1] - a[1]) * dx).abs() / len;
        let t = ((m[0] - a[0]) * dx + (m[1] - a[1]) * dy) / (len * len);
        off < 1e-9 && (-1e-9..=1.0 + 1e-9).contains(&t)
    })
}

// ---------------------------------------------------------------------------
// The rule

/// "Crease only the top flap": on the book, along x = ¼ with the bend's side
/// moving, the two layers are joined only at the bend, which the line never
/// reaches. The precrease that carries its seed creases both; through the
/// top layer chosen, only the top layer is creased.
#[test]
fn a_chosen_top_flap_creases_only_that_flap() {
    let s = book();
    let op = layers(all(x_eq(0.25), [0.4, 0.5], Valley), &[[0.6, 0.5]]);
    // Today's precrease of the same seed: both layers, joined round the bend.
    let carried = precrease(&s, &op);
    assert_eq!(carried.report.split, 2);

    let only = chosen(&s, &op, &Extent::Whole);
    assert_eq!(only.report.split, 1);
    assert_eq!(only.report.analysis.moving, vec![face(&s, [0.6, 0.5])]);
    assert!(only.report.analysis.added.is_empty());
    // The top layer (the sheet's right half) is creased at sheet x = ¾; the
    // bottom one is not creased at all.
    let flat = new_flat(&only.state, 2);
    assert_eq!(flat.len(), 1, "{flat:?}");
    assert!(creased_along(&only.state, 2, [0.75, 0.0], [0.75, 1.0]));
    assert!(!creased_along(&only.state, 2, [0.25, 0.0], [0.25, 1.0]));
    // Nothing turned: the faces keep their images, and the paper is flat
    // and valid.
    assert_eq!(only.state.step(), 2);
    assert_valid(&only.state);
    for p in [[0.6, 0.5], [0.9, 0.5], [0.1, 0.5], [0.4, 0.5]] {
        let before = s.isometry(face(&s, p)).unwrap_or_default().apply(p);
        let after = only
            .state
            .isometry(face(&only.state, p))
            .unwrap_or_default()
            .apply(p);
        assert!(close(before, after), "{p:?}: {before:?} → {after:?}");
    }
}

/// On the quarter, along x = ¼ with the raw edges moving: the lower-right
/// and upper-right quarters, joined by the bend y = ½ the line crosses,
/// lie under the upper-left quarter. Carried, a valley through them takes
/// the cover above them; chosen, it creases them and leaves the cover flat.
#[test]
fn a_chosen_layer_group_under_a_cover_creases_without_the_cover() {
    let s = quarter();
    let toward = [0.1, 0.25];
    let op = layers(all(x_eq(0.25), toward, Valley), &[LOWER_RIGHT, UPPER_RIGHT]);
    let carried = precrease(&s, &op);
    assert_eq!(carried.report.split, 4, "the cover goes too");

    let group = chosen(&s, &op, &Extent::Whole);
    assert_eq!(group.report.split, 2);
    let mut expected = vec![face(&s, LOWER_RIGHT), face(&s, UPPER_RIGHT)];
    expected.sort();
    assert_eq!(group.report.analysis.moving, expected);
    // The right quarters are creased at sheet x = ¾, the left ones not.
    assert!(creased_along(&group.state, 3, [0.75, 0.0], [0.75, 1.0]));
    assert!(!creased_along(&group.state, 3, [0.25, 0.0], [0.25, 1.0]));
    assert_valid(&group.state);
}

/// The bend y = ½ crosses x = ¼ inside the paper, so choosing the
/// lower-right quarter alone creases the upper-right one with it — joined on
/// the line, reported as added — and nothing else.
#[test]
fn a_join_the_crease_crosses_drags_the_joined_layer_in() {
    let s = quarter();
    let op = layers(all(x_eq(0.25), [0.1, 0.25], Valley), &[LOWER_RIGHT]);
    let dragged = chosen(&s, &op, &Extent::Whole);
    let mut expected = vec![face(&s, LOWER_RIGHT), face(&s, UPPER_RIGHT)];
    expected.sort();
    assert_eq!(dragged.report.analysis.moving, expected);
    assert!(creased_along(&dragged.state, 3, [0.75, 0.0], [0.75, 0.5]));
    assert!(creased_along(&dragged.state, 3, [0.75, 0.5], [0.75, 1.0]));
    assert!(!creased_along(&dragged.state, 3, [0.25, 0.0], [0.25, 1.0]));

    // The book along y = ½ crosses its bend at (½, ½): its two layers are
    // one crease there, whichever is chosen.
    let s = book();
    let op = layers(all(y_eq(0.5), [0.25, 0.9], Valley), &[[0.8, 0.8]]);
    let both = chosen(&s, &op, &Extent::Whole);
    assert_eq!(both.report.split, 2);
    assert_valid(&both.state);
}

/// Round a vertex on the line only the runs on the moving side join. The
/// quarter's diagonal y = x runs through the sheet's centre, where all four
/// quarters meet. With the side below it moving, the bend x = ½ leaves the
/// centre on the moving side and joins the quarters it bounds: lower-left to
/// lower-right, upper-left to upper-right. With the side above it moving,
/// the bend y = ½ does: lower-left to upper-left, lower-right to upper-right.
#[test]
fn at_a_vertex_on_the_line_only_the_moving_side_joins() {
    let s = quarter();
    let diagonal = through([0.0, 0.0], [0.5, 0.5]);
    let below = layers(all(diagonal, [0.4, 0.1], Valley), &[[0.3, 0.1]]);
    let creased = chosen(&s, &below, &Extent::Whole);
    let mut expected = vec![face(&s, [0.3, 0.1]), face(&s, [0.7, 0.1])];
    expected.sort();
    assert_eq!(creased.report.analysis.moving, expected);
    assert_valid(&creased.state);

    let above = layers(all(diagonal, [0.1, 0.4], Valley), &[[0.1, 0.3]]);
    let creased = chosen(&s, &above, &Extent::Whole);
    let mut expected = vec![face(&s, [0.1, 0.3]), face(&s, [0.1, 0.7])];
    expected.sort();
    assert_eq!(creased.report.analysis.moving, expected);
    assert_valid(&creased.state);
}

/// Under the refuse policy a chosen set that needs more layers is refused
/// with `layers_joined`, naming the faces it would take and offering a point
/// on each of their layers; a point on a layer the line does not cross is
/// refused with `layer_not_crossed`.
#[test]
fn a_set_that_cannot_be_creased_alone_is_refused() {
    let s = quarter();
    let op = layers(all(x_eq(0.25), [0.1, 0.25], Valley), &[LOWER_RIGHT])
        .with_closure(ClosurePolicy::Refuse);
    let refused = chosen_refused(&s, &op, &Extent::Whole);
    assert_eq!(refused.refusal.code(), "layers_joined");
    assert_eq!(refused.refusal.faces(), vec![face(&s, UPPER_RIGHT)]);
    let [Fix::IncludeLayers { at }] = refused.fixes.as_slice() else {
        panic!("{:?}", refused.fixes);
    };
    assert_eq!(at.len(), 1);
    assert_eq!(face(&s, at[0]), face(&s, UPPER_RIGHT));
    // The fix lands: both, which then need nothing more.
    let both = layers(all(x_eq(0.25), [0.1, 0.25], Valley), &[LOWER_RIGHT, at[0]])
        .with_closure(ClosurePolicy::Refuse);
    assert_eq!(chosen(&s, &both, &Extent::Whole).report.split, 2);

    // A layer the line only touches: along the book's bend itself, every
    // layer lies along the line, none across it.
    let s = book();
    let along = layers(all(x_eq(0.5), [0.25, 0.5], Valley), &[[0.6, 0.5]]);
    assert_eq!(
        chosen_refused(&s, &along, &Extent::Whole).refusal.code(),
        "layer_not_crossed"
    );
    // A pinch the chosen layer does not reach: the right edge folded in to
    // x = ¾ lies over x ∈ [½, ¾], and a pinch of y = ½ at x = 0.2 crosses
    // the sheet under it only.
    let s = fold(&square(), &all(x_eq(0.75), [0.9, 0.5], Valley)).state;
    let op = layers(all(y_eq(0.5), [0.6, 0.8], Valley), &[[0.9, 0.8]]);
    let pinch = Extent::Pinch {
        at: [0.2, 0.5],
        length: 0.1,
    };
    let refused = chosen_refused(&s, &op, &pinch);
    assert_eq!(refused.refusal.code(), "layer_not_crossed");
    // The sheet under it is crossed there.
    let under = layers(all(y_eq(0.5), [0.6, 0.8], Valley), &[[0.2, 0.8]]);
    assert_eq!(chosen(&s, &under, &pinch).state.crease_marks().len(), 1);
}

/// A segment of the book's y = ½ that stops short of the bend creases the
/// chosen layer alone, as crease marks; one that reaches the bend creases
/// both layers, joined there.
#[test]
fn an_extent_precrease_through_chosen_layers_marks_only_them() {
    let s = book();
    let op = layers(all(y_eq(0.5), [0.25, 0.9], Valley), &[[0.8, 0.8]]);
    let short = Extent::Segment {
        from: [0.05, 0.5],
        to: [0.3, 0.5],
    };
    let only = chosen(&s, &op, &short);
    assert_eq!(only.state.faces(), s.faces(), "nothing splits");
    let marks = only.state.crease_marks();
    assert_eq!(marks.len(), 1, "{marks:?}");
    // The top layer is the sheet's right half: its mark runs from sheet
    // x = 0.95 to x = 0.7 at y = ½.
    let xs = {
        let mut xs = [marks[0].a[0], marks[0].b[0]];
        xs.sort_by(f64::total_cmp);
        xs
    };
    assert!(
        (xs[0] - 0.7).abs() < 1e-9 && (xs[1] - 0.95).abs() < 1e-9,
        "{xs:?}"
    );
    assert_eq!(only.report.analysis.moving, vec![face(&s, [0.8, 0.8])]);
    assert!(only.extent.is_some());

    // Reaching the bend: both layers, their marks meeting at it — a valley
    // on the layer that shows its front, a mountain on the one turned over.
    let reaching = Extent::Segment {
        from: [0.3, 0.5],
        to: [0.5, 0.5],
    };
    let both = chosen(&s, &op, &reaching);
    assert_eq!(both.report.analysis.moving.len(), 2);
    let marks = both.state.crease_marks();
    assert_eq!(marks.len(), 2, "{marks:?}");
    for mark in marks {
        assert!((mark.length() - 0.2).abs() < 1e-9, "{marks:?}");
        assert!(
            close(mark.a, [0.5, 0.5]) || close(mark.b, [0.5, 0.5]),
            "{marks:?}"
        );
    }
    assert_ne!(marks[0].letter, marks[1].letter);

    // The carried precrease of the same short segment marks both layers.
    let carried = s
        .precrease_extent(&op, &short)
        .unwrap_or_else(|e| panic!("{e}"));
    assert_eq!(carried.state.crease_marks().len(), 2);
}

/// Every layer chosen is today's precrease of every layer: the same faces,
/// creases, letters and order, mountain or valley, on either side.
#[test]
fn every_layer_chosen_is_the_carried_precrease() {
    for (state, line, toward) in [
        (square(), x_eq(0.5), [0.9, 0.5]),
        (book(), x_eq(0.25), [0.4, 0.5]),
        (book(), x_eq(0.25), [0.1, 0.5]),
        (quarter(), x_eq(0.25), [0.1, 0.25]),
        (quarter(), through([0.0, 0.0], [0.5, 0.5]), [0.4, 0.1]),
        (quarter(), through([0.0, 0.4], [0.5, 0.1]), [0.1, 0.1]),
        (folded_precrease(), x_eq(0.25), PAST),
        (folded_precrease(), x_eq(0.25), [0.1, 0.9]),
    ] {
        for direction in [Valley, Mountain] {
            let op = all(line, toward, direction);
            let carried = precrease(&state, &op);
            let chosen = chosen(&state, &op, &Extent::Whole);
            assert_eq!(chosen.state.faces(), carried.state.faces(), "{op:?}");
            assert_eq!(chosen.state.creases(), carried.state.creases(), "{op:?}");
            assert_eq!(
                chosen.state.order().pairs().collect::<Vec<_>>(),
                carried.state.order().pairs().collect::<Vec<_>>(),
                "{op:?}"
            );
            assert_eq!(chosen.report.created, carried.report.created);
        }
    }
}

/// The cross-section's rows are the layers a seed chooses: each row's
/// witness names its own layer, whose faces are creased.
#[test]
fn a_rows_witness_chooses_its_layer() {
    let s = quarter();
    let op = all(x_eq(0.25), [0.1, 0.25], Valley);
    let section = s
        .cross_section(&op.line, op.side)
        .unwrap_or_else(|e| panic!("{e}"));
    assert_eq!(section.rows.len(), 4);
    assert!(section.rows.iter().all(|row| row.crossed));
    // Along the book's bend every layer only runs along the line: no row is
    // one the line crosses, so none is offered to choose.
    let along = book()
        .cross_section(&x_eq(0.5), side(&x_eq(0.5), [0.25, 0.5]))
        .unwrap_or_else(|e| panic!("{e}"));
    assert!(!along.rows.is_empty());
    assert!(
        along.rows.iter().all(|row| !row.crossed && !row.creased),
        "{along:?}"
    );
    for row in &section.rows {
        let only = layers(op.clone(), &[row.witness]);
        let creased = chosen(&s, &only, &Extent::Whole).report.analysis.moving;
        assert!(
            row.faces.iter().all(|f| creased.contains(f)),
            "{row:?} {creased:?}"
        );
    }
}

/// The groups a picker offers as one pick: on the quarter along x = ¼ with
/// the raw edges moving, each quarter with the one the bend y = ½ joins it to
/// on the line, through that bend; and every group creases exactly what
/// choosing any of its faces does.
#[test]
fn layer_groups_are_what_one_pick_creases() {
    let s = quarter();
    let op = all(x_eq(0.25), [0.1, 0.25], Valley);
    let groups = s
        .chosen_layer_groups(&op, &Extent::Whole)
        .unwrap_or_else(|e| panic!("{e}"));
    assert_eq!(groups.len(), 2, "{groups:?}");
    let pair = |a: Point, b: Point| {
        let mut faces = vec![face(&s, a), face(&s, b)];
        faces.sort();
        faces
    };
    let mut found: Vec<Vec<_>> = groups.iter().map(|g| g.faces.clone()).collect();
    found.sort();
    let mut expected = vec![pair(LOWER_LEFT, UPPER_LEFT), pair(LOWER_RIGHT, UPPER_RIGHT)];
    expected.sort();
    assert_eq!(found, expected);
    // Each is joined by the half of the bend y = ½ between its two faces.
    for group in &groups {
        assert_eq!(group.joins.len(), 1, "{group:?}");
        let crease = s
            .creases()
            .iter()
            .find(|c| c.id == group.joins[0])
            .unwrap_or_else(|| panic!("{group:?}"));
        let [a, b] = crease.vertices.map(|v| s.parts().vertices[v.0 as usize]);
        assert!(
            (a[1] - 0.5).abs() < 1e-12 && (b[1] - 0.5).abs() < 1e-12,
            "{a:?} {b:?}"
        );
        for &f in &group.faces {
            let point = if f == face(&s, LOWER_LEFT) || f == face(&s, UPPER_LEFT) {
                [LOWER_LEFT, UPPER_LEFT]
            } else {
                [LOWER_RIGHT, UPPER_RIGHT]
            };
            let one = layers(op.clone(), &point[..1]);
            assert_eq!(
                chosen(&s, &one, &Extent::Whole).report.analysis.moving,
                group.faces
            );
        }
    }
    // The book along x = ¼, the bend's side moving: its layers are joined
    // only at the bend, off the line: two groups of one, joined by nothing.
    let book = book();
    let groups = book
        .chosen_layer_groups(&all(x_eq(0.25), [0.4, 0.5], Valley), &Extent::Whole)
        .unwrap_or_else(|e| panic!("{e}"));
    assert_eq!(groups.len(), 2);
    assert!(
        groups
            .iter()
            .all(|g| g.faces.len() == 1 && g.joins.is_empty())
    );
}

/// A corner whose two layers are one piece folded along the edge the line
/// crosses: the square on its diagonal, the triangle in half so the corner
/// (0, 0) lies on top at (1, 1), and a precrease bringing that corner onto
/// the centre. Its two top layers are one group, joined by the diagonal.
#[test]
fn a_folded_corner_is_one_group_joined_by_its_fold() {
    let triangle = fold(
        &square(),
        &all(through([0.0, 0.0], [1.0, 1.0]), [0.2, 0.8], Valley),
    )
    .state;
    let half = fold(
        &triangle,
        &all(through([1.0, 0.0], [0.5, 0.5]), [0.3, 0.1], Valley),
    )
    .state;
    let op = all(through([1.0, 0.5], [0.75, 0.75]), [0.95, 0.9], Valley);
    let groups = half
        .chosen_layer_groups(&op, &Extent::Whole)
        .unwrap_or_else(|e| panic!("{e}"));
    let corner = [face(&half, [0.3, 0.1]), face(&half, [0.1, 0.3])];
    let group = groups
        .iter()
        .find(|g| g.faces.contains(&corner[0]))
        .unwrap_or_else(|| panic!("{groups:?}"));
    let mut expected = corner.to_vec();
    expected.sort();
    assert_eq!(group.faces, expected);
    let [joined] = group.joins.as_slice() else {
        panic!("{group:?}");
    };
    let crease = half
        .creases()
        .iter()
        .find(|c| c.id == *joined)
        .unwrap_or_else(|| unreachable!());
    // On the diagonal y = x.
    for v in crease.vertices {
        let p = half.parts().vertices[v.0 as usize];
        assert!((p[0] - p[1]).abs() < 1e-12, "{p:?}");
    }
}

/// The depth choices of a chosen precrease: the top layer at a point and
/// what the line joins to it, then deeper. On the quarter along x = ¼ with
/// the raw edges moving, the top layer (the upper-left quarter) is joined to
/// the lower-left one at the bend y = ½; the next layer down brings the
/// right pair.
#[test]
fn depth_choices_grow_by_joined_layers() {
    let s = quarter();
    let op = all(x_eq(0.25), [0.1, 0.25], Valley);
    let choices = s
        .chosen_depth_choices(&op, &Extent::Whole, top_sheet_point(&s, [0.1, 0.25]))
        .unwrap_or_else(|e| panic!("{e}"));
    assert_eq!(choices.len(), 2, "{choices:?}");
    assert_eq!((choices[0].layers, choices[0].through), (1, 1));
    let mut first = vec![face(&s, UPPER_LEFT), face(&s, LOWER_LEFT)];
    first.sort();
    assert_eq!(choices[0].moving, first);
    assert_eq!((choices[1].layers, choices[1].through), (2, 4));
    assert_eq!(choices[1].moving.len(), 4);
    // A depth seed of one layer creases the first choice.
    let one = op.with_seed(Seed::Depth {
        at: top_sheet_point(&s, [0.1, 0.25]),
        layers: 1,
    });
    assert_eq!(
        chosen(&s, &one, &Extent::Whole).report.analysis.moving,
        first
    );
}

// ---------------------------------------------------------------------------
// Layers creased along the line already

/// The owner's case (2026-12-11): a flap of two layers past a line that runs
/// along a precrease of one and crosses the other. Both are rows a precrease
/// can choose — one crossed, one creased along the line — and choosing both
/// is the precrease that carries the flap: the crossed layer split, the
/// creased one turned about its crease and back, mountain or valley.
#[test]
fn a_flap_creased_along_the_line_in_one_layer_is_chosen_whole() {
    let s = folded_precrease();
    let line = x_eq(0.25);
    let section = s
        .cross_section(&line, side(&line, PAST))
        .unwrap_or_else(|e| panic!("{e}"));
    let row = |p: Point| {
        section
            .rows
            .iter()
            .find(|row| row.faces.contains(&face(&s, p)))
            .unwrap_or_else(|| panic!("no row holds {p:?}: {section:?}"))
    };
    let (crossed, creased) = (row(CROSSED), row(CREASED));
    assert!(crossed.crossed && !crossed.creased, "{crossed:?}");
    assert!(!creased.crossed && creased.creased, "{creased:?}");
    assert_eq!(crossed.flap, creased.flap);

    let mut both = vec![face(&s, CROSSED), face(&s, CREASED)];
    both.sort();
    for direction in [Valley, Mountain] {
        let op = all(line, PAST, direction);
        let chose = chosen(
            &s,
            &layers(op.clone(), &[crossed.witness, creased.witness]),
            &Extent::Whole,
        );
        let carried = precrease(&s, &op);
        assert_eq!(chose.report.split, 1, "{direction:?}");
        assert_eq!(chose.state.faces(), carried.state.faces(), "{direction:?}");
        assert_eq!(
            chose.state.creases(),
            carried.state.creases(),
            "{direction:?}"
        );
        assert_eq!(
            chose.state.order().pairs().collect::<Vec<_>>(),
            carried.state.order().pairs().collect::<Vec<_>>(),
            "{direction:?}"
        );
        assert_eq!(chose.report.analysis.moving, both, "{direction:?}");
        assert_valid(&chose.state);
    }
}

/// The creased layer alone: its crease takes the letter the precrease
/// leaves and nothing splits. With the letter it has already, nothing would
/// change, which is refused.
#[test]
fn a_layer_creased_along_the_line_alone_takes_the_new_letter() {
    let s = folded_precrease();
    let line = x_eq(0.25);
    let valley = CreaseKind::Flat(Letter::Valley);
    let mountain = CreaseKind::Flat(Letter::Mountain);
    assert_eq!(precrease_along(&s), vec![(0.25, 1.0, valley)]);

    let again = layers(all(line, PAST, Valley), &[CREASED]);
    let refused = chosen_refused(&s, &again, &Extent::Whole);
    assert_eq!(refused.refusal.code(), "already_creased");

    let reversed = chosen(
        &s,
        &layers(all(line, PAST, Mountain), &[CREASED]),
        &Extent::Whole,
    );
    assert_eq!(reversed.report.split, 0);
    assert_eq!(reversed.state.faces(), s.faces());
    assert_eq!(
        precrease_along(&reversed.state),
        vec![(0.25, 1.0, mountain)]
    );
    assert_eq!(reversed.report.analysis.moving, vec![face(&s, CREASED)]);
    assert_eq!(reversed.report.moving_faces, vec![face(&s, CREASED)]);
    assert_valid(&reversed.state);

    // Within a segment, only there; and both layers mark as the precrease
    // that carries the flap does.
    let segment = Extent::Segment {
        from: [0.25, 0.5],
        to: [0.25, 0.7],
    };
    let part = chosen(&s, &layers(all(line, PAST, Mountain), &[CREASED]), &segment);
    assert_eq!(
        precrease_along(&part.state),
        vec![
            (0.25, 0.5, valley),
            (0.5, 0.7, mountain),
            (0.7, 1.0, valley)
        ]
    );
    assert_eq!(
        chosen_refused(&s, &layers(all(line, PAST, Valley), &[CREASED]), &segment)
            .refusal
            .code(),
        "already_creased"
    );
    for direction in [Valley, Mountain] {
        let op = all(line, PAST, direction);
        let carried = s
            .precrease_extent(&op, &segment)
            .unwrap_or_else(|e| panic!("{e}"));
        let chose = chosen(&s, &layers(op, &[CROSSED, CREASED]), &segment);
        assert_eq!(
            chose.state.creases(),
            carried.state.creases(),
            "{direction:?}"
        );
        assert_eq!(
            chose.state.crease_marks(),
            carried.state.crease_marks(),
            "{direction:?}"
        );
    }
}

/// A layer creased along the line is a group of its own, joined by nothing,
/// and a depth of its own once it changes something: valley from the top,
/// the crossed layer first; mountain from the bottom, the creased one,
/// whose letter it reverses.
#[test]
fn groups_and_depths_offer_a_layer_creased_along_the_line() {
    let s = folded_precrease();
    let line = x_eq(0.25);
    let groups = s
        .chosen_layer_groups(&all(line, PAST, Valley), &Extent::Whole)
        .unwrap_or_else(|e| panic!("{e}"));
    let mut expected = vec![vec![face(&s, CROSSED)], vec![face(&s, CREASED)]];
    expected.sort();
    assert_eq!(
        groups.iter().map(|g| g.faces.clone()).collect::<Vec<_>>(),
        expected
    );
    assert!(groups.iter().all(|g| g.joins.is_empty()), "{groups:?}");

    let at = top_sheet_point(&s, [0.5, 0.8]);
    assert_eq!(face(&s, at), face(&s, CROSSED));
    let mut both = vec![face(&s, CROSSED), face(&s, CREASED)];
    both.sort();
    for (direction, first) in [(Valley, CROSSED), (Mountain, CREASED)] {
        let choices = s
            .chosen_depth_choices(&all(line, PAST, direction), &Extent::Whole, at)
            .unwrap_or_else(|e| panic!("{e}"));
        assert_eq!(
            choices.iter().map(|c| c.moving.clone()).collect::<Vec<_>>(),
            vec![vec![face(&s, first)], both.clone()],
            "{direction:?}"
        );
    }
}

/// The sheet segments of the creases a state's last step made, in order.
fn made_last(state: &State) -> Vec<[Point; 2]> {
    let mut made: Vec<[Point; 2]> = state
        .creases()
        .iter()
        .filter(|crease| crease.made_at == state.step())
        .map(|crease| {
            let mut ends = crease
                .vertices
                .map(|v| state.parts().vertices[v.0 as usize]);
            ends.sort_by(|p, q| p[0].total_cmp(&q[0]).then(p[1].total_cmp(&q[1])));
            ends
        })
        .collect();
    made.sort_by(|a, b| a.concat().partial_cmp(&b.concat()).unwrap_or(Equal));
    made
}

/// On the way, in a film, the chosen layers are folded. What is joined to them
/// and not creased goes over whole with them, whichever side of the line has
/// it, and no other layer is creased.
#[test]
fn the_paper_is_folded_on_the_way() {
    // The paper, the line, a point on the side that turns, and one of the
    // chosen layer's there and on the side that stays, on the sheet.
    let cases = [
        // By itself.
        (book(), 0.25, 0.1, [0.9, 0.5], [0.6, 0.5]),
        // With the edge folded back over it.
        (edge_folded_back(), 0.25, 0.15, [0.85, 0.5], [0.6, 0.5]),
        // With the strip behind it, which is as wide as twice the edge.
        (strip_behind(), 0.15, 0.12, [0.12, 0.5], [0.6, 0.5]),
        // With the other layer of the book, joined to it on that side.
        (book(), 0.25, 0.4, [0.6, 0.5], [0.9, 0.5]),
    ];
    for (paper, x, toward, turns, stays) in cases {
        let line = x_eq(x);
        let op = layers(all(line, [toward, 0.5], Valley), &[turns]);
        let creased = chosen(&paper, &op, &Extent::Whole);
        let folded = paper
            .precrease_folded(&creased)
            .unwrap_or_else(|e| panic!("at {x}: {e}"));
        assert_valid(&folded);
        assert_eq!(made_last(&folded), made_last(&creased.state), "at {x}");

        let image = |state: &State, p: Point| state.image_of(p).unwrap_or([f64::NAN; 2]);
        assert!(close(image(&folded, stays), image(&paper, stays)), "at {x}");
        let [from, to] = [&paper, &folded].map(|state| image(state, turns));
        assert!(close([2.0 * x - from[0], from[1]], to), "at {x}");
        // Toward the viewer, so over the rest of its layer.
        assert!(above(&folded, face(&folded, turns), face(&folded, stays)));
    }
}

/// Some chosen layers cannot be folded without another: away from the viewer
/// the edge would go through the strip behind it, and the outer two layers of
/// three are held by the one between them. The bottom one of those turns about
/// a crease it had, so that it is not enough to fold the top one.
#[test]
fn layers_that_others_hold_are_not_folded_on_the_way() {
    let bottom = precrease(&square(), &all(x_eq(0.25), [0.9, 0.5], Valley)).state;
    let two = fold(&bottom, &all(x_eq(0.4), [0.9, 0.5], Valley)).state;
    let top = depth(x_eq(0.1), [0.0, 0.5], Valley, [0.9, 0.5], 1);
    let three = fold(&two, &top).state;
    let outer = &[[0.75, 0.5], [0.2, 0.5]];
    for (paper, op) in [
        (
            strip_behind(),
            layers(all(x_eq(0.15), [0.12, 0.5], Mountain), &[[0.12, 0.5]]),
        ),
        (three, layers(all(x_eq(0.25), [0.15, 0.5], Valley), outer)),
    ] {
        let creased = chosen(&paper, &op, &Extent::Whole);
        assert!(paper.precrease_folded(&creased).is_err());
    }
}
