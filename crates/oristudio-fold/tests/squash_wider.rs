//! The squash read wider at one vertex (`compound::squash_wider`), where
//! every reading the squash always made is refused: walls of two plies that
//! do not nest, an upper wall running on across its hinge, and a flap read
//! at the far end of its spine. Synthetic: a pleat of four wedges round an
//! edge's midpoint (`cases::pleated_walls`, `cases::pleated_walls_across`)
//! and a kite's point folded over (`cases::kite_point`).

mod beloch;
mod support;
mod vertex;

use oristudio_fold::{CompoundRefused, FoldRefusal, Squash, State, VertexChoices, VertexFolded};
use vertex::cases::{
    self, PLEAT_VERTEX, kite_point, kite_vertex, landed, pleat_across, pleated_walls,
    pleated_walls_across, squash_op,
};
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

/// The middle of the pleat's triangle, on its spine's side of the bisector,
/// and the point mirrored in that bisector, on its hinge's side.
const SPINE_SIDE: Point = [0.3, 0.45];
const HINGE_SIDE: Point = [0.45, 0.3];

#[test]
fn two_pleated_walls_squash_between_them_on_one_bisector() {
    let parent = pleated_walls(false);
    let op = squash_op(&parent, [1.0 / 3.0, 1.0 / 3.0], None);
    // Its walls: the top two plies and the next two, opened between them,
    // at the corner where the spine meets the hinge.
    let analysis = parent.analyse_squash(&op).unwrap_or_else(|e| panic!("{e}"));
    assert_eq!((analysis.layers, analysis.opening), (4, 2));
    assert_eq!((analysis.upper.len(), analysis.lower.len()), (2, 2));
    assert!(near(analysis.vertex, PLEAT_VERTEX), "{:?}", analysis.vertex);
    assert!(!analysis.closed && analysis.pockets == 1);
    let folded = squashed(&parent, &op);
    // Every ply creases on the bisector: the upper wall's spine side turns
    // across the spine and onto the hinge, its hinge side across the hinge;
    // the lower wall's spine side folds onto its hinge side, which stays.
    // A square on the hinge: the upper wall beyond it, the lower within.
    let (spine, hinge) = (
        layers_at(&parent, SPINE_SIDE),
        layers_at(&parent, HINGE_SIDE),
    );
    for k in 0..4 {
        let to = if k < 2 { [0.55, 0.3] } else { HINGE_SIDE };
        assert!(near(image(&folded.state, spine[k]), to), "ply {k}");
        assert!(near(image(&folded.state, hinge[k]), to), "ply {k}");
    }
    // Asked between its walls, it is the squash it makes unasked; it opens
    // nowhere else.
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
    // Its mirror squashes in mirror image.
    let mirror = pleated_walls(true);
    let mirrored = squashed(&mirror, &squash_op(&mirror, [2.0 / 3.0, 1.0 / 3.0], None));
    let symmetries = symmetries_between(
        &folded_segments(&folded.state),
        &folded_segments(&mirrored.state),
    );
    assert!(symmetries.contains(&"flip x"), "{symmetries:?}");
}

#[test]
fn an_upper_wall_running_on_across_its_hinge_is_cut_along_it() {
    let parent = pleated_walls_across();
    let at = pleat_across;
    let op = squash_op(&parent, at([1.0 / 3.0, 1.0 / 3.0]), None);
    let analysis = parent.analyse_squash(&op).unwrap_or_else(|e| panic!("{e}"));
    assert_eq!((analysis.layers, analysis.opening), (4, 2));
    assert!(near(analysis.vertex, at(PLEAT_VERTEX)));
    let folded = squashed(&parent, &op);
    // The top ply squashes with its wall within the hinge, and stays beyond
    // it, folded on the hinge between.
    let top = |p: Point| layers_at(&parent, at(p))[0];
    for p in [SPINE_SIDE, HINGE_SIDE] {
        assert!(near(image(&folded.state, top(p)), at([0.55, 0.3])), "{p:?}");
    }
    let beyond = top([0.6, 0.4]);
    assert!(near(image(&folded.state, beyond), at([0.6, 0.4])));
    let face = parent
        .face_at(beyond)
        .unwrap_or_else(|| panic!("no top ply"));
    let on_hinge = parent
        .isometry(face)
        .unwrap_or_default()
        .inverse()
        .apply(at([0.5, 0.35]));
    assert!(parent.crease_at(on_hinge).is_none());
    assert!(
        folded
            .state
            .crease_at(on_hinge)
            .is_some_and(|c| c.kind.is_folded())
    );
}

#[test]
fn a_flap_closed_at_its_point_squashes_at_the_other_end_of_its_spine() {
    let mut landed_states = Vec::new();
    for mirror in [false, true] {
        let parent = kite_point(mirror);
        let op = squash_op(&parent, cases::m(mirror, [0.53, 0.05]), None);
        // Its nested walls, read at the end of the spine where every ply
        // folds over the hinge; at the point, the lower wall only folds on
        // itself.
        let analysis = parent.analyse_squash(&op).unwrap_or_else(|e| panic!("{e}"));
        assert_eq!((analysis.layers, analysis.opening), (4, 2));
        assert!(
            near(analysis.vertex, kite_vertex(mirror)),
            "{mirror}: {:?}",
            analysis.vertex
        );
        landed_states.push(squashed(&parent, &op).state);
    }
    let symmetries = symmetries_between(
        &folded_segments(&landed_states[0]),
        &folded_segments(&landed_states[1]),
    );
    assert!(symmetries.contains(&"flip x"), "{symmetries:?}");
}
