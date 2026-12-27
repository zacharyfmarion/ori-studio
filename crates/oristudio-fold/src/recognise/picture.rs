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
//! What shows is read from what was painted ([`Picture::painted`]), not from
//! how deep each face is said to lie ([`SeenFace::level`]). Paper can be woven,
//! one flap under a second, that under a third, and the third under the first;
//! no numbers can tell such a stack, while painting puts right whatever shows
//! of it.

use std::collections::BTreeSet;

use oristudio_geometry::{convex, outline};

use super::change::Point;
use crate::import::ImportedPattern;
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
    /// Empty when it is not known, and then the levels say what shows.
    pub painted: Vec<Vec<Point>>,
    /// It shows the sheet lying open with the pattern drawn on it, so the
    /// pattern's mountains and valleys are folds still to be made.
    pub open: bool,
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
        let shown: Vec<(usize, &SeenFace)> = picture
            .faces
            .iter()
            .filter_map(|shown| Some((faces.at(pattern.to_sheet(shown.at))?, shown)))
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
        let seen = if picture.painted.is_empty() {
            least_deep(unordered, &level)
        } else {
            Painted::of(pattern, &faces, &picture.painted).showing(unordered)
        };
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
        fronts(unordered, |cell, middle| {
            cell.iter()
                .copied()
                .filter_map(|face| {
                    let there = places[face].inverse().apply(middle);
                    let pieces = self.pieces[face].iter().rev();
                    let (when, _) = pieces
                        .into_iter()
                        .find(|(_, piece)| outline::point_in_polygon(there, piece))?;
                    Some((when, face))
                })
                .max()
                .map(|(_, face)| face)
        })
    }
}

/// The same by the levels alone.
fn least_deep(unordered: &Unordered, level: &[Option<u32>]) -> BTreeSet<[usize; 2]> {
    fronts(unordered, |cell, _| {
        let known = |&face: &usize| Some((level[face]?, face));
        let (least, front) = cell.iter().filter_map(known).min()?;
        // Two at one level: paper woven through itself, or a face too buried
        // to place. Neither says which of them shows.
        let alone = |&face: &usize| face == front || level[face] != Some(least);
        cell.iter().all(alone).then_some(front)
    })
}

/// Wherever faces lie on one another, the one that `shows` there, given all
/// of them by position and a point in the model frame, with each it covers.
fn fronts(
    unordered: &Unordered,
    shows: impl Fn(&[usize], Point) -> Option<usize>,
) -> BTreeSet<[usize; 2]> {
    let position = |&face: &FaceId| unordered.position(face);
    let mut pairs = BTreeSet::new();
    for cell in unordered.problem().overlay().cells() {
        if cell.faces.len() < 2 {
            continue;
        }
        let faces: Vec<usize> = cell.faces.iter().filter_map(position).collect();
        let front = convex::centroid(&cell.polygon).and_then(|middle| shows(&faces, middle));
        let Some(front) = front else { continue };
        let behind = faces.into_iter().filter(|&face| face != front);
        pairs.extend(behind.map(|behind| [front, behind]));
    }
    pairs
}
