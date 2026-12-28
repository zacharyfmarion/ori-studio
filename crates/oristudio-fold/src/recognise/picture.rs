//! A picture of folded paper, and what it says of the crease pattern it is a
//! picture of.
//!
//! A crease pattern alone often has many layer orders. Its picture settles the
//! part that matters: which face shows, wherever there are several. That is
//! what the picture is, so it is taken as known. What lies hidden is only the
//! order the picture was drawn from, and a step's picture is drawn from its
//! pattern alone, so two steps in a row can hide their layers differently: it
//! is a guess, for where there is nothing better to go by.
//!
//! What shows is read from what was painted ([`Picture::painted`]), or from
//! what the parts that show lie on ([`Picture::over`]), not from how deep each
//! face is said to lie ([`SeenFace::level`]). Paper can be woven, one flap
//! under a second, that under a third, and the third under the first; no
//! numbers can tell such a stack, while a picture puts right whatever shows of
//! it.

use std::collections::{BTreeSet, HashSet};

use oristudio_geometry::{convex, outline};

use super::change::Point;
use crate::import::ImportedPattern;
use crate::landmarks::distance_to_segment;
use crate::numerics::MIN_FEATURE;
use crate::pattern::FaceId;
use crate::sheet_faces::SheetFaces;
use crate::unordered::Unordered;
use crate::view::View;

/// A picture of a crease pattern folded flat. Empty when there is none to go
/// by.
#[derive(Debug, Clone, Default, PartialEq)]
pub struct Picture {
    pub faces: Vec<SeenFace>,
    /// What it paints, back to front, so that of two pieces on one another the
    /// later one shows: each a piece of the paper by its outline, in the
    /// crease pattern's coordinates. Paper that shows nowhere may be left out.
    /// Empty when it keeps no such order.
    pub painted: Vec<Vec<Point>>,
    /// Two of its faces, the upper first, for any two of which it shows a part
    /// of the one lying on the other: what a picture says that keeps of each
    /// face only the parts that show. Its layers may be drawn a little apart,
    /// so that some that are hidden peek out; those say no more than a level.
    pub over: Vec<[usize; 2]>,
    /// The pattern's lines, by their place in it, that it shows as still to be
    /// made: every fold where it is the sheet lying open with the pattern
    /// drawn on it, or a crease that the step itself is told to make. The
    /// paper has one only where it was creased there before.
    pub to_make: Vec<usize>,
    /// The same of the creases that it shows to have been folded behind and
    /// unfolded again. Of any other it does not say which way it was.
    pub behind: Vec<usize>,
    /// How it would show the state before, had nothing been folded since: from
    /// another side or at another turn when the diagram says to turn the model
    /// in between. None for that state's own view.
    pub before: Option<View>,
}

/// One face of a picture of folded paper.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct SeenFace {
    /// A point inside it, in the crease pattern's coordinates.
    pub at: Point,
    /// The direction the crease pattern's x axis runs in there, as the
    /// picture shows it: radians, counter-clockwise from the right.
    pub turn: f64,
    /// How deep it lies: of two faces that lie on one another, the one
    /// nearer the eye has the smaller.
    pub level: u32,
    /// It shows the front of the paper.
    pub front: bool,
}

/// What a picture says of its pattern.
#[derive(Default)]
pub(super) struct Look {
    /// How it looks at the pattern's model frame; None when it does not say,
    /// or is not this pattern's picture.
    pub(super) view: Option<View>,
    /// Two of the pattern's faces, by position, that lie on one another, the
    /// upper first: one that shows, and one it covers.
    pub(super) seen: Vec<[usize; 2]>,
    /// The same for every two the levels tell apart.
    pub(super) levels: Vec<[usize; 2]>,
}

impl Look {
    pub(super) fn of(pattern: &ImportedPattern, picture: &Picture) -> Look {
        let faces = {
            let parts = pattern.unordered().parts();
            SheetFaces::of(&parts.faces, &parts.vertices)
        };
        let is_of: Vec<Option<usize>> = picture
            .faces
            .iter()
            .map(|shown| faces.at(pattern.to_sheet(shown.at)))
            .collect();
        let shown: Vec<(usize, &SeenFace)> = is_of
            .iter()
            .zip(&picture.faces)
            .filter_map(|(&face, shown)| Some((face?, shown)))
            .collect();
        let Some(view) = view(pattern, &faces, &shown) else {
            return Look::default();
        };
        let mut level: Vec<Option<u32>> = vec![None; faces.len()];
        for &(face, shown) in &shown {
            let nearest = level[face].map_or(shown.level, |known| known.min(shown.level));
            level[face] = Some(nearest);
        }
        // In the model frame, whose front is the picture's or its back.
        let stacked = |[front, behind]: [usize; 2]| {
            if view.flipped {
                [behind, front]
            } else {
                [front, behind]
            }
        };
        let unordered = pattern.unordered();
        let mut seen = Painted::of(pattern, &faces, &picture.painted).showing(unordered);
        seen.extend(Lying::of(&is_of, &picture.over).showing(unordered));
        let levels = unordered.problem().variables().iter().filter_map(|pair| {
            let [f, g] = [
                unordered.position(pair.lo())?,
                unordered.position(pair.hi())?,
            ];
            let [a, b] = [level[f]?, level[g]?];
            (a != b).then(|| stacked(if a < b { [f, g] } else { [g, f] }))
        });
        Look {
            view: Some(view),
            seen: seen.into_iter().map(stacked).collect(),
            levels: levels.collect(),
        }
    }
}

/// How the picture looks at the pattern's model frame.
fn view(
    pattern: &ImportedPattern,
    faces: &SheetFaces,
    shown: &[(usize, &SeenFace)],
) -> Option<View> {
    let places = &pattern.unordered().geometry().isometries;
    let above = shown
        .iter()
        .filter(|&&(face, shown)| places[face].front_up() == shown.front)
        .count();
    // Half its faces each way up: it is not this pattern's picture.
    if 2 * above == shown.len() {
        return None;
    }
    let unturned = View {
        flipped: 2 * above < shown.len(),
        rotation: 0.0,
    };
    // Every face says how far the whole is turned, a large one better.
    let mut turned = [0.0, 0.0];
    for &(face, shown) in shown {
        let [from, to] = [shown.at, [shown.at[0] + 1.0, shown.at[1]]]
            .map(|p| pattern.to_sheet(p))
            .map(|p| unturned.transform().apply(places[face].apply(p)));
        let angle = shown.turn - (to[1] - from[1]).atan2(to[0] - from[0]);
        let weight = convex::signed_area(faces.polygon(face)).abs();
        turned[0] += weight * angle.cos();
        turned[1] += weight * angle.sin();
    }
    Some(unturned.rotated(turned[1].atan2(turned[0])))
}

/// What a picture paints, by the pattern's faces.
struct Painted {
    /// Per face, by position: each piece of it on the sheet, and when it was
    /// painted.
    pieces: Vec<Vec<(usize, Vec<Point>)>>,
}

impl Painted {
    fn of(pattern: &ImportedPattern, faces: &SheetFaces, painted: &[Vec<Point>]) -> Painted {
        let mut pieces = vec![Vec::new(); faces.len()];
        for (when, outline) in painted.iter().enumerate() {
            let outline: Vec<Point> = outline.iter().map(|&p| pattern.to_sheet(p)).collect();
            // A piece cut from a face as it lies in the picture is outlined
            // clockwise on the sheet when that shows the back of the face.
            let outline = convex::normalize(&outline);
            // A face is convex, so the middle of any piece of it is in it.
            let face = convex::centroid(&outline).and_then(|middle| faces.at(middle));
            if let Some(face) = face {
                pieces[face].push((when, outline));
            }
        }
        Painted { pieces }
    }

    /// Each face that shows somewhere, with each it covers there.
    fn showing(&self, unordered: &Unordered) -> BTreeSet<[usize; 2]> {
        let places = &unordered.geometry().isometries;
        let mut pairs = BTreeSet::new();
        for (stack, cell) in stacks(unordered) {
            let on_paper = |at: Point| {
                let faces = stack.iter();
                faces.map(move |&face| (face, places[face].inverse().apply(at)))
            };
            if let Some(front) = places_in(cell).find_map(|at| self.last_at(on_paper(at))) {
                let behind = stack.into_iter().filter(|&face| face != front);
                pairs.extend(behind.map(|behind| [front, behind]));
            }
        }
        pairs
    }

    /// The face painted last of those that lie at one place, each given with
    /// the point of it that does. None when none is painted there, or where a
    /// piece ends: pictures are kept rounded, so it can be on either side.
    fn last_at(&self, faces: impl Iterator<Item = (usize, Point)>) -> Option<usize> {
        let mut last = None;
        for (face, at) in faces {
            for (when, piece) in &self.pieces[face] {
                if is_at_edge(at, piece) {
                    return None;
                }
                if outline::point_in_polygon(at, piece) {
                    last = last.max(Some((*when, face)));
                }
            }
        }
        last.map(|(_, face)| face)
    }
}

/// The middle of a convex polygon, then halfway from there to each corner.
fn places_in(polygon: &[Point]) -> impl Iterator<Item = Point> + '_ {
    let middle = convex::centroid(polygon);
    let halfway = middle.into_iter().flat_map(|middle| {
        let corners = polygon.iter();
        corners.map(move |corner| [0, 1].map(|k| (middle[k] + corner[k]) / 2.0))
    });
    middle.into_iter().chain(halfway)
}

fn is_at_edge(at: Point, outline: &[Point]) -> bool {
    let next = outline.iter().cycle().skip(1);
    let mut edges = outline.iter().zip(next);
    edges.any(|(&a, &b)| distance_to_segment(at, a, b) < MIN_FEATURE)
}

/// Which faces a picture shows lying on which, by the pattern's faces.
struct Lying {
    over: HashSet<[usize; 2]>,
    /// Those that lie on any other.
    upper: HashSet<usize>,
}

impl Lying {
    /// `is_of` says which of the pattern's faces each of the picture's is.
    fn of(is_of: &[Option<usize>], over: &[[usize; 2]]) -> Lying {
        let face = |row: usize| is_of.get(row).copied().flatten();
        let shown = over.iter();
        let shown = shown.filter_map(|&[upper, lower]| Some([face(upper)?, face(lower)?]));
        let shown: HashSet<[usize; 2]> = shown.collect();
        // Two that each lie on the other are woven, which no order can be.
        let one_way = |&[upper, lower]: &[usize; 2]| !shown.contains(&[lower, upper]);
        let over: HashSet<[usize; 2]> = shown.iter().copied().filter(one_way).collect();
        Lying {
            upper: over.iter().map(|&[upper, _]| upper).collect(),
            over,
        }
    }

    /// Each face that shows somewhere in the folded model, with those it is
    /// shown to cover there. What peeks out from under it is not one of them.
    fn showing(&self, unordered: &Unordered) -> BTreeSet<[usize; 2]> {
        let mut pairs = BTreeSet::new();
        for (stack, _) in stacks(unordered) {
            let upper = || stack.iter().filter(|&face| self.upper.contains(face));
            let is_covered =
                |&face: &usize| upper().any(|&other| self.over.contains(&[other, face]));
            let mut uncovered = upper().filter(|&face| !is_covered(face));
            if let (Some(&front), None) = (uncovered.next(), uncovered.next()) {
                let behind = stack.iter().map(|&face| [front, face]);
                pairs.extend(behind.filter(|pair| self.over.contains(pair)));
            }
        }
        pairs
    }
}

/// Wherever faces lie on one another: all that do, by position, and where in
/// the model frame.
fn stacks(unordered: &Unordered) -> impl Iterator<Item = (Vec<usize>, &[Point])> {
    let position = |&face: &FaceId| unordered.position(face);
    let cells = unordered.problem().overlay().cells().iter();
    let cells = cells.filter(|cell| cell.faces.len() > 1);
    cells.map(move |cell| {
        let stack = cell.faces.iter().filter_map(position).collect();
        (stack, cell.polygon.as_slice())
    })
}
