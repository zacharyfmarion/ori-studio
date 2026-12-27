//! The creases a step makes when it folds nothing: each a fold made and undone
//! again, a precrease.
//!
//! A crease pattern draws them as lines that are not folded, a piece in every
//! layer they went through. In the folded model the pieces of one precrease
//! are on one line again, so that is where they are looked for, and the
//! precrease that would leave them is made and compared: it stands when it
//! leaves those creases and no others.
//!
//! A line that is not folded does not say which way it was. Each is taken for
//! a valley to someone looking at the model, and for the turning over of the
//! side with less paper: what a diagram mostly shows.

use oristudio_geometry::{Line, convex};

use super::Limits;
use super::aim::Aim;
use super::change::Point;
use super::fold::{Fold, Found};
use crate::crease_marks::{Extent, covered_within, uncovered};
use crate::fold::section::clip_line;
use crate::fold::{PlainFold, Seed};
use crate::import::{
    CreasePatternInput, ImportKind, ImportRefusal, ImportSegment, ImportTarget, ImportedPattern,
};
use crate::index::BoxIndex;
use crate::isometry::Isometry;
use crate::numerics::{MIN_FEATURE, TOL};
use crate::pattern::{Crease, CreaseKind, Letter};
use crate::refusal::Side;
use crate::state::State;
use crate::view::Direction;

/// How far apart the same crease can be in two files that round it, which is
/// still far nearer than two creases ever are.
const SAME_PLACE: f64 = 1e-3;

/// A shorter piece of crease is what rounding leaves over.
const LEAST: f64 = 5e-3;

/// The precreases that take `from` to `to`, which is folded the same and has
/// creases that `from` has not. None when there are none, or when they are not
/// known to be precreases, every one.
pub(super) fn precreases(
    from: &State,
    to: &State,
    aim: &Aim<'_>,
    limits: &Limits,
) -> Option<Vec<Found>> {
    let lines = by_line(new_pieces(from, to));
    if lines.is_empty() || lines.len() > limits.folds {
        return None;
    }
    let goal = Drawn::of_state(to);
    let mut found: Vec<Found> = Vec::with_capacity(lines.len());
    for line in &lines {
        let state = found.last().map_or(from, |last| &last.state);
        let leaves_them = |found: &Found| {
            let made = made_last(&found.state);
            let all = Drawn::new(made.clone());
            made.iter().all(|&ends| goal.has(ends))
                && line.pieces.iter().all(|piece| all.has(piece.ends))
        };
        let precrease = line
            .guesses(state)
            .into_iter()
            .filter_map(|fold| fold.land(state, aim, &limits.orders).ok())
            .find(leaves_them)?;
        found.push(precrease);
    }
    Some(found)
}

/// `pattern` before any of its folds is made: a mountain or a valley is a
/// crease where the paper of `before` has one, and nothing elsewhere.
pub(super) fn before_folding(
    pattern: &CreasePatternInput,
    before: Option<&State>,
) -> Result<CreasePatternInput, ImportRefusal> {
    let is_fold =
        |segment: &ImportSegment| matches!(segment.kind, ImportKind::Mountain | ImportKind::Valley);
    let (folds, rest) = pattern.segments.iter().cloned().partition(is_fold);
    let mut open = CreasePatternInput {
        space: pattern.space,
        segments: rest,
    };
    let folds: Vec<ImportSegment> = folds;
    let Some(before) = before.filter(|_| !folds.is_empty()) else {
        return Ok(open);
    };
    let placed = ImportedPattern::new(&open, ImportTarget::After(before))?;
    let known = Drawn::of_state(before);
    for ImportSegment { from, to, .. } in folds {
        let creased = known.stretches([from, to].map(|p| placed.to_sheet(p)));
        open.segments.extend(creased.into_iter().map(|span| {
            let [from, to] = span.map(|u| between([from, to], u));
            let kind = ImportKind::CreaseMark {
                letter: Letter::Valley,
            };
            ImportSegment { from, to, kind }
        }));
    }
    Ok(open)
}

/// A piece of new crease in one face.
struct Piece {
    /// Its ends on the sheet.
    ends: [Point; 2],
    /// And where they are in the model.
    placed: [Point; 2],
}

/// The creases of `to` that are not folded and not in `from`.
fn new_pieces(from: &State, to: &State) -> Vec<Piece> {
    let known = Drawn::of_state(from);
    let marks = to.crease_marks();
    let marked = to
        .mark_pieces()
        .into_iter()
        .map(|part| (part.span.map(|u| marks[part.mark].at(u)), part.face));
    let creases = to.creases().iter().zip(&to.topology().crease_faces);
    let flat = creases.filter_map(|(crease, faces)| match crease.kind {
        CreaseKind::Flat(_) => Some((ends_of(to, crease), *faces.first()?)),
        CreaseKind::Border | CreaseKind::Folded(_) => None,
    });
    let places = &to.geometry().isometries;
    let mut pieces = Vec::new();
    for (drawn, face) in marked.chain(flat) {
        pieces.extend(known.missing(drawn).into_iter().map(|ends| Piece {
            ends,
            placed: ends.map(|p| places[face].apply(p)),
        }));
    }
    pieces
}

/// New creases that are on one line of the folded model.
struct NewLine {
    line: Line,
    pieces: Vec<Piece>,
}

/// `pieces` by the line they are on in the model, in the order they were drawn.
fn by_line(pieces: Vec<Piece>) -> Vec<NewLine> {
    let mut lines: Vec<NewLine> = Vec::new();
    for piece in pieces {
        let is_on = |line: &Line| {
            piece
                .placed
                .iter()
                .all(|&p| line.distance_to_point(p) < SAME_PLACE / 10.0)
        };
        if let Some(known) = lines.iter_mut().find(|known| is_on(&known.line)) {
            known.pieces.push(piece);
        } else if let Some(line) = Line::from_points(piece.placed[0], piece.placed[1]) {
            lines.push(NewLine {
                line,
                pieces: vec![piece],
            });
        }
    }
    lines
}

impl NewLine {
    /// The precreases that could have left it, the likeliest first: along the
    /// whole line through every layer, or through only the layers that have
    /// it; and if it stops short, for as far as it goes.
    fn guesses(&self, state: &State) -> Vec<Fold> {
        let known = {
            let mut creases = drawn_on(state);
            creases.extend(self.pieces.iter().map(|piece| piece.ends));
            Drawn::new(creases)
        };
        let chords = chords(state, &self.line);
        let in_every_layer = |[least, most]: [f64; 2]| {
            chords.iter().all(|chord| {
                let span = [chord.span[0].max(least), chord.span[1].min(most)];
                span[1] - span[0] < LEAST || known.has(chord.part(&self.line, span))
            })
        };
        let precrease = |extent, chosen| self.precrease(state, extent, chosen);
        let whole = [f64::NEG_INFINITY, f64::INFINITY];
        if in_every_layer(whole) {
            return vec![precrease(Extent::Whole, false)];
        }
        let mut guesses = vec![precrease(Extent::Whole, true)];
        if let Some((span, extent)) = self.extent() {
            guesses.push(precrease(extent, !in_every_layer(span)));
        }
        guesses
    }

    fn precrease(&self, state: &State, extent: Extent, chosen: bool) -> Fold {
        let side = lighter_side(state, &self.line);
        let mut op = PlainFold::new(self.line, side, Direction::Valley);
        if chosen {
            let beside = |piece| self.beside(state, side, piece);
            op.seed = Seed::Flaps {
                at: self.pieces.iter().filter_map(beside).collect(),
            };
        }
        Fold::Precrease { op, extent, chosen }
    }

    /// A sheet point of the paper that `piece` creases, on one side of it.
    fn beside(&self, state: &State, side: Side, piece: &Piece) -> Option<Point> {
        let [a, b] = piece.ends;
        let middle = [(a[0] + b[0]) / 2.0, (a[1] + b[1]) / 2.0];
        let face = state.face_position(state.face_at(middle)?)?;
        let half = beyond(&state.geometry().images[face], &self.line, side);
        let to_sheet = state.geometry().isometries[face].inverse();
        Some(to_sheet.apply(convex::centroid(&half)?))
    }

    /// From its first point along the line to its last.
    fn extent(&self) -> Option<([f64; 2], Extent)> {
        let ends = self.pieces.iter().flat_map(|piece| {
            let along = piece.placed.map(|p| self.line.parameter(p));
            [(along[0], piece.ends[0]), (along[1], piece.ends[1])]
        });
        let first = ends.clone().min_by(|a, b| a.0.total_cmp(&b.0))?;
        let last = ends.max_by(|a, b| a.0.total_cmp(&b.0))?;
        let extent = Extent::Segment {
            from: first.1,
            to: last.1,
        };
        Some(([first.0, last.0], extent))
    }
}

/// Where a line crosses a face.
struct Chord {
    /// The face's place in the model.
    place: Isometry,
    /// From where along the line to where.
    span: [f64; 2],
}

impl Chord {
    /// A part of it, on the sheet.
    fn part(&self, line: &Line, span: [f64; 2]) -> [Point; 2] {
        let to_sheet = self.place.inverse();
        span.map(|t| to_sheet.apply(line.point_at(t)))
    }
}

/// Each face that `line` cuts in two.
fn chords(state: &State, line: &Line) -> Vec<Chord> {
    let geometry = state.geometry();
    let faces = geometry.images.iter().zip(&geometry.isometries);
    faces
        .filter_map(|(image, &place)| {
            let reaches = |side: f64| {
                let past = |&p: &Point| line.signed_distance(p) * side > MIN_FEATURE;
                image.iter().any(past)
            };
            let span = (reaches(1.0) && reaches(-1.0))
                .then(|| clip_line(image, line.point_at(0.0), line.direction(), 0.0))??;
            Some(Chord { place, span })
        })
        .collect()
}

/// The part of a convex polygon on one side of a line; empty when it has none.
fn beyond(polygon: &[Point], line: &Line, side: Side) -> Vec<Point> {
    let plane = convex::HalfPlane::new(line.n, line.d).map(|plane| match side {
        Side::Positive => plane,
        Side::Negative => plane.complement(),
    });
    plane.map_or_else(Vec::new, |plane| convex::split(polygon, &plane, TOL).inside)
}

/// The side of `line` with less paper; of two with as much, the lower one as
/// the model is seen, or the right one.
fn lighter_side(state: &State, line: &Line) -> Side {
    let paper = [Side::Positive, Side::Negative].map(|side| {
        let images = state.geometry().images.iter();
        let half = |image: &Vec<Point>| convex::signed_area(&beyond(image, line, side));
        images.map(half).sum::<f64>()
    });
    let positive_is_lighter = if (paper[0] - paper[1]).abs() > LEAST * (paper[0] + paper[1]) {
        paper[0] < paper[1]
    } else {
        let seen = state.view().transform();
        let [from, to] = [[0.0, 0.0], line.n].map(|p| seen.apply(p));
        let (right, up) = (to[0] - from[0], to[1] - from[1]);
        if up.abs() > TOL {
            up < 0.0
        } else {
            right > 0.0
        }
    };
    if positive_is_lighter {
        Side::Positive
    } else {
        Side::Negative
    }
}

/// Creases by where they are on the sheet.
struct Drawn {
    creases: Vec<[Point; 2]>,
    boxes: BoxIndex,
}

impl Drawn {
    fn new(creases: Vec<[Point; 2]>) -> Drawn {
        let boxes = creases.iter().map(|ends| convex::bounding_box(ends));
        Drawn {
            boxes: BoxIndex::new(boxes.collect()),
            creases,
        }
    }

    fn of_state(state: &State) -> Drawn {
        Drawn::new(drawn_on(state))
    }

    /// Where along a segment none of these is, in fractions of the way.
    fn gaps(&self, segment: [Point; 2]) -> Vec<[f64; 2]> {
        let near = self
            .boxes
            .query(&convex::bounding_box(&segment), SAME_PLACE);
        let covered = near
            .into_iter()
            .filter_map(|k| covered_within(segment, self.creases[k], SAME_PLACE))
            .collect();
        uncovered(covered, length(segment), LEAST)
    }

    /// Where along a segment one of these is.
    fn stretches(&self, segment: [Point; 2]) -> Vec<[f64; 2]> {
        uncovered(self.gaps(segment), length(segment), LEAST)
    }

    /// The parts of a segment where none of these is.
    fn missing(&self, segment: [Point; 2]) -> Vec<[Point; 2]> {
        let gaps = self.gaps(segment).into_iter();
        gaps.map(|span| span.map(|u| between(segment, u))).collect()
    }

    fn has(&self, segment: [Point; 2]) -> bool {
        self.gaps(segment).is_empty()
    }
}

fn length([a, b]: [Point; 2]) -> f64 {
    (b[0] - a[0]).hypot(b[1] - a[1])
}

/// The point a fraction of the way from one point to another.
fn between([a, b]: [Point; 2], u: f64) -> Point {
    [a[0] + (b[0] - a[0]) * u, a[1] + (b[1] - a[1]) * u]
}

/// Every crease of a state on the sheet, folded or not.
fn drawn_on(state: &State) -> Vec<[Point; 2]> {
    let creases = state.creases().iter();
    let inside = creases.filter(|crease| crease.kind != CreaseKind::Border);
    let marks = state.crease_marks().iter().map(|mark| [mark.a, mark.b]);
    inside
        .map(|crease| ends_of(state, crease))
        .chain(marks)
        .collect()
}

/// The creases that a state's last step made.
fn made_last(state: &State) -> Vec<[Point; 2]> {
    let step = state.step();
    let creases = state.creases().iter();
    let made = creases.filter(|crease| crease.made_at == step && crease.kind != CreaseKind::Border);
    let marks = state.crease_marks().iter();
    let marked = marks.filter(|mark| mark.made_at == step);
    made.map(|crease| ends_of(state, crease))
        .chain(marked.map(|mark| [mark.a, mark.b]))
        .collect()
}

fn ends_of(state: &State, crease: &Crease) -> [Point; 2] {
    crease.vertices.map(|v| state.vertices()[v.index()])
}
