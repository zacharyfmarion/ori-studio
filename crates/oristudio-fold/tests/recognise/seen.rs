//! A state as a diagram's step has it: a crease pattern, and a picture of it
//! folded; and whether two states are one paper.

// Shared by two test crates; not every one uses every helper.
#![allow(dead_code)]

use oristudio_fold::recognise::{Picture, SeenFace};
use oristudio_fold::*;
use oristudio_geometry::convex;
use oristudio_layer_order::Cell;

use super::support::Point;

/// Its crease pattern. A crease that is not folded says nothing of the way it
/// was, so all of those are drawn alike.
pub fn pattern_of(state: &State) -> CreasePatternInput {
    let mut pattern = CreasePatternInput::of_state(state);
    for segment in &mut pattern.segments {
        if let ImportKind::Unassigned { .. } | ImportKind::CreaseMark { .. } = segment.kind {
            let letter = Letter::Valley;
            segment.kind = ImportKind::CreaseMark { letter };
        }
    }
    pattern
}

/// Its picture: every face whole, back to front, and over them a piece of
/// whichever face shows where that still leaves the wrong one, as it does in
/// woven paper.
pub fn picture_of(state: &State) -> Picture {
    let faces = state.faces();
    let level = levels(state);
    let rings: Vec<Vec<Point>> = faces.iter().map(|face| ring(state, face)).collect();
    let seen = state.view().transform();
    let shown = |k: usize| {
        let place = seen.after(&state.isometry(faces[k].id).unwrap_or_default());
        let [from, to] = [[0.0, 0.0], [1.0, 0.0]].map(|p| place.apply(p));
        SeenFace {
            at: convex::centroid(&rings[k]).unwrap_or_default(),
            turn: (to[1] - from[1]).atan2(to[0] - from[0]),
            level: level[k],
            front: state.seen_front_up(faces[k].id).unwrap_or_default(),
        }
    };
    let mut order: Vec<usize> = (0..faces.len()).collect();
    order.sort_by_key(|&k| std::cmp::Reverse(level[k]));
    let mut painted: Vec<Vec<Point>> = order.iter().map(|&k| rings[k].clone()).collect();
    for (front, cell) in fronts(state) {
        let mut painted_there = order.iter().map(|&k| faces[k].id);
        let last = painted_there.rfind(|id| cell.faces.contains(id));
        if Some(front) != last {
            let to_sheet = state.isometry(front).unwrap_or_default().inverse();
            painted.push(cell.polygon.iter().map(|&p| to_sheet.apply(p)).collect());
        }
    }
    Picture {
        faces: (0..faces.len()).map(shown).collect(),
        painted,
        ..Picture::default()
    }
}

/// Its picture without a word of the layers that are hidden.
pub fn picture_of_what_shows(state: &State) -> Picture {
    let mut picture = picture_of(state);
    for face in &mut picture.faces {
        face.level = 0;
    }
    picture
}

/// The same as a picture has it that keeps only the parts of its faces that
/// show: which faces those lie on.
pub fn cut_up(state: &State) -> Picture {
    let faces = state.faces();
    let row = |id: FaceId| faces.iter().position(|face| face.id == id);
    let covered = |(front, cell): (FaceId, &Cell)| -> Vec<[usize; 2]> {
        let hidden = cell.faces.iter().filter(|&&face| face != front);
        hidden
            .filter_map(|&hidden| Some([row(front)?, row(hidden)?]))
            .collect()
    };
    Picture {
        over: fronts(state).into_iter().flat_map(covered).collect(),
        painted: Vec::new(),
        ..picture_of_what_shows(state)
    }
}

/// The face that shows in each cell of the folded model.
fn fronts(state: &State) -> Vec<(FaceId, &Cell)> {
    let cells = state.problem().overlay().cells().iter();
    let front = |cell: &Cell| {
        let mut faces = cell.faces.iter().copied();
        faces.find(|&face| {
            let mut others = cell.faces.iter().filter(|&&other| other != face);
            others.all(|&other| in_front(state, face, other))
        })
    };
    cells
        .filter_map(|cell| Some((front(cell)?, cell)))
        .collect()
}

/// How many faces lie before each, one before the other. In woven paper that
/// has no end, and the count is cut short.
fn levels(state: &State) -> Vec<u32> {
    let faces = state.faces();
    let mut level = vec![0; faces.len()];
    for _ in faces {
        for (k, face) in faces.iter().enumerate() {
            let before = (0..faces.len()).filter(|&g| in_front(state, faces[g].id, face.id));
            level[k] = before.map(|g| level[g] + 1).max().unwrap_or(0);
        }
    }
    level
}

/// Whether one face lies nearer the viewer than another that it overlaps.
fn in_front(state: &State, f: FaceId, g: FaceId) -> bool {
    state
        .above(f, g)
        .is_some_and(|above| above != state.view().flipped)
}

fn ring(state: &State, face: &Face) -> Vec<Point> {
    let corners = face.ring.iter();
    corners.map(|v| state.vertices()[v.0 as usize]).collect()
}

/// Whether two states are the same paper folded the same way, its hidden
/// layers too, whatever creases either has besides and however it is looked
/// at.
pub fn same_paper(a: &State, b: &State) -> bool {
    folds_agree(a, b) && folds_agree(b, a) && layers_agree(a, b)
}

/// Whether a state looks as another does, where `laid` puts the paper of the
/// other on its sheet: every face at the same turn and the same side up, and
/// the same paper showing.
pub fn looks_like(state: &State, other: &State, laid: [f64; 6]) -> bool {
    let laid = Isometry(laid);
    if other.faces().len() < state.faces().len() {
        return looks_like(other, state, laid.inverse().0);
    }
    let turned_alike = |face: &Face| {
        let there = state.face_at(laid.apply(middle(other, face)));
        there.is_some_and(|there| {
            let turned = turn(other, face.id, &Isometry::IDENTITY);
            let there = turn(state, there, &laid);
            (0..4).all(|k| (turned[k] - there[k]).abs() < 1e-6)
        })
    };
    let shown_alike = |cell: &Cell| {
        let at = convex::centroid(&cell.polygon).unwrap_or_default();
        cell.faces.iter().all(|&face| {
            let place = other.isometry(face).unwrap_or_default();
            let on_sheet = place.inverse().apply(at);
            shows(other, on_sheet) == shows(state, laid.apply(on_sheet))
        })
    };
    other.faces().iter().all(turned_alike)
        && other.problem().overlay().cells().iter().all(shown_alike)
}

/// The one with more creases first.
fn finer<'s>(a: &'s State, b: &'s State) -> (&'s State, &'s State) {
    if a.faces().len() < b.faces().len() {
        (b, a)
    } else {
        (a, b)
    }
}

fn folds_agree(a: &State, b: &State) -> bool {
    let mut folded = a.creases().iter().filter(|crease| crease.kind.is_folded());
    folded.all(|crease| {
        let [p, q] = crease.vertices.map(|v| a.vertices()[v.0 as usize]);
        // Not at a round share of it, where another crease might end.
        [0.383, 0.617].into_iter().all(|t| {
            let at = [p[0] + t * (q[0] - p[0]), p[1] + t * (q[1] - p[1])];
            b.crease_at(at)
                .is_some_and(|other| other.kind == crease.kind)
        })
    })
}

fn layers_agree(a: &State, b: &State) -> bool {
    let (fine, coarse) = finer(a, b);
    let faces = fine.faces();
    let within: Vec<Option<FaceId>> = faces
        .iter()
        .map(|face| coarse.face_at(middle(fine, face)))
        .collect();
    // Whether a face lies before the front of another, or before its back.
    let on_front =
        |state: &State, f: FaceId, g: FaceId| Some(state.above(g, f)? == state.front_up(f)?);
    (0..faces.len()).all(|i| {
        (0..i).all(|j| {
            let (Some(f), Some(g)) = (within[i], within[j]) else {
                return false;
            };
            let lies = on_front(fine, faces[i].id, faces[j].id);
            f == g || lies.is_none() || on_front(coarse, f, g) == lies
        })
    })
}

fn middle(state: &State, face: &Face) -> Point {
    convex::centroid(&ring(state, face)).unwrap_or_default()
}

/// How the viewer has a face turned, on whose sheet `laid` puts another.
fn turn(state: &State, face: FaceId, laid: &Isometry) -> [f64; 4] {
    let place = state.isometry(face).unwrap_or_default();
    let seen = state.view().transform().after(&place);
    let [a, b, _, d, e, _] = seen.after(laid).0;
    [a, b, d, e]
}

/// Whether the viewer sees a sheet point.
fn shows(state: &State, p: Point) -> bool {
    let Some(face) = state.face_at(p) else {
        return false;
    };
    let at = state.isometry(face).unwrap_or_default().apply(p);
    let stack = state.stack_at(at).unwrap_or_default();
    let mut others = stack.into_iter().filter(|&other| other != face);
    others.all(|other| in_front(state, face, other))
}
