//! A drawn hinge across walls of several plies
//! (`State::squash_drawn_plies_reading`): a flap whose top two plies share a
//! crease, read as those two alone and held off its hinge, squashes with
//! the nested walls under them when a folder draws the hinge. Synthetic: a
//! corner folded up and the square folded in half behind through it
//! (`cases::doubled_corner`), a stand-in for a model's corner flap doubled
//! by the fold that halves the model.

mod beloch;
mod support;
mod vertex;

use std::f64::consts::PI;

use oristudio_fold::{CompoundRefused, FoldRefusal, Squash, State, VertexChoices, VertexFolded};
use oristudio_geometry::Line;
use vertex::cases::{CORNER_HINGE, CORNER_VERTEX, doubled_corner, landed, m, squash_op};
use vertex::{check, folded_segments, symmetries_between};

type Point = [f64; 2];

fn near(a: Point, b: Point) -> bool {
    (a[0] - b[0]).hypot(a[1] - b[1]) < 1e-9
}

/// The sheet points of the layers at a model point, top first.
fn layers_at(state: &State, at: Point) -> Vec<Point> {
    state
        .stack_at(at)
        .unwrap_or_default()
        .into_iter()
        .map(|f| state.isometry(f).unwrap_or_default().inverse().apply(at))
        .collect()
}

fn image(state: &State, sheet: Point) -> Point {
    state
        .image_of(sheet)
        .unwrap_or_else(|| panic!("no paper at {sheet:?}"))
}

/// `p` turned about `o` by `angle`, counter-clockwise.
fn turned(p: Point, o: Point, angle: f64) -> Point {
    let (s, c) = angle.sin_cos();
    let (x, y) = (p[0] - o[0], p[1] - o[1]);
    [o[0] + c * x - s * y, o[1] + s * x + c * y]
}

/// `p` reflected in the line through `o` at `angle`.
fn reflected(p: Point, o: Point, angle: f64) -> Point {
    let (s, c) = angle.sin_cos();
    let (x, y) = (p[0] - o[0], p[1] - o[1]);
    let along = x * c + y * s;
    [o[0] + 2.0 * along * c - x, o[1] + 2.0 * along * s - y]
}

/// The squash lands one way, passes every check and replays from what it
/// stores.
fn squashed(parent: &State, op: &Squash) -> VertexFolded {
    let folded = landed(parent.squash(op, &VertexChoices::default()));
    check(parent, &folded);
    let again = landed(parent.squash(op, &folded.report.stored));
    assert_eq!(again.state.parts(), folded.state.parts());
    folded
}

fn refused(state: &State, op: &Squash) -> FoldRefusal {
    match state.squash(op, &VertexChoices::default()) {
        Err(CompoundRefused::Refused(refused)) => refused.refusal,
        Err(CompoundRefused::Broken(broken)) => panic!("broken {broken}"),
        Ok(_) => panic!("{op:?} landed"),
    }
}

/// Points of the corner flap's front half, on the spine's side of the
/// squash's crease and on the hinge's.
const SPINE_SIDE: Point = [0.65, 0.25];
const HINGE_SIDE: Point = [0.55, 0.2];

/// The valley squash of [`doubled_corner`]'s flap, named at `at`, about the
/// hinge drawn along the flap's raw edge.
fn drawn(state: &State, mirror: bool, at: Point) -> Squash {
    let [p, q] = CORNER_HINGE.map(|p| m(mirror, p));
    Squash {
        hinge: Some(Line::from_points(p, q).unwrap_or_else(|| panic!("{p:?} = {q:?}"))),
        ..squash_op(state, m(mirror, at), None)
    }
}

#[test]
fn a_drawn_hinge_squashes_a_corner_flap_doubled_behind_through_its_four_plies() {
    let mut landed_states = Vec::new();
    for mirror in [false, true] {
        let parent = doubled_corner(mirror);
        let at = |p: Point| m(mirror, p);
        let op = drawn(&parent, mirror, SPINE_SIDE);
        // Its walls: the flap and the paper under it, opened from their
        // halves behind on the anti-diagonal; the vertex is the flap's apex,
        // 45° from the hinge.
        let analysis = parent.analyse_squash(&op).unwrap_or_else(|e| panic!("{e}"));
        assert_eq!((analysis.layers, analysis.opening), (4, 2), "{mirror}");
        assert_eq!((analysis.upper.len(), analysis.lower.len()), (2, 2));
        assert!(near(analysis.vertex, at(CORNER_VERTEX)), "{mirror}");
        let wedge = if mirror { -PI / 4.0 } else { PI / 4.0 };
        assert!((analysis.wedge - wedge).abs() < 1e-9, "{}", analysis.wedge);
        let folded = squashed(&parent, &op);
        // Every ply creases on the wedge's bisector. The upper wall opens
        // across the hinge: its spine side turns about the vertex, its hinge
        // side reflects in the hinge. The lower wall's spine side folds onto
        // its hinge side, which stays. A kite about the hinge line.
        let o = CORNER_VERTEX;
        for (p, to_upper, to_lower) in [
            (
                SPINE_SIDE,
                turned(SPINE_SIDE, o, -PI / 4.0),
                reflected(SPINE_SIDE, o, -3.0 * PI / 8.0),
            ),
            (HINGE_SIDE, reflected(HINGE_SIDE, o, -PI / 2.0), HINGE_SIDE),
        ] {
            let plies = layers_at(&parent, at(p));
            assert_eq!(plies.len(), 4);
            for (k, &sheet) in plies.iter().enumerate() {
                let to = at(if k < 2 { to_upper } else { to_lower });
                let actual = image(&folded.state, sheet);
                assert!(
                    near(actual, to),
                    "{mirror} {p:?} ply {k}: {actual:?} != {to:?}"
                );
            }
        }
        // The paper under the flap runs on across the hinge: in the upper
        // wall it folds there; in the lower one it does not.
        let on_hinge = |k: usize| {
            let face = parent.stack_at(at(HINGE_SIDE)).unwrap_or_default()[k];
            parent
                .isometry(face)
                .unwrap_or_default()
                .inverse()
                .apply(at([0.5, 0.3]))
        };
        let folded_at = |state: &State, sheet: Point| {
            state
                .crease_at(sheet)
                .is_some_and(|crease| crease.kind.is_folded())
        };
        assert!(parent.crease_at(on_hinge(1)).is_none());
        assert!(folded_at(&folded.state, on_hinge(1)), "{mirror} upper");
        assert!(!folded_at(&folded.state, on_hinge(2)), "{mirror} lower");
        // Named on the hinge's side of the crease, it is the same squash;
        // asked between its walls, too; it opens nowhere else.
        let hinge_side = squashed(&parent, &drawn(&parent, mirror, HINGE_SIDE));
        assert_eq!(hinge_side.state.parts(), folded.state.parts());
        let asked = squashed(
            &parent,
            &Squash {
                opening: Some(2),
                ..op.clone()
            },
        );
        assert_eq!(asked.state.parts(), folded.state.parts());
        for opening in [1, 3] {
            refused(
                &parent,
                &Squash {
                    opening: Some(opening),
                    ..op.clone()
                },
            );
        }
        landed_states.push(folded.state);
    }
    // The mirrored flap squashes in mirror image.
    let symmetries = symmetries_between(
        &folded_segments(&landed_states[0]),
        &folded_segments(&landed_states[1]),
    );
    assert!(symmetries.contains(&"flip x"), "{symmetries:?}");
}

#[test]
fn the_inferred_hinge_still_reads_the_top_two_plies() {
    // Unchanged: with no hinge drawn, the top two plies are the flap,
    // squashed about the fold behind them at the flap's right-angle corner.
    let parent = doubled_corner(false);
    let analysis = parent
        .analyse_squash(&squash_op(&parent, SPINE_SIDE, None))
        .unwrap_or_else(|e| panic!("{e}"));
    assert_eq!((analysis.layers, analysis.opening), (2, 1));
    assert!(near(analysis.vertex, [0.75, 0.25]), "{:?}", analysis.vertex);
}
