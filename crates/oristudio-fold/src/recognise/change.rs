//! What a step does to flat paper, read from its two crease patterns: the
//! sheet in panels, each flat before the step and after it, how each moved,
//! and how the paper is folded between each two neighbours, before and after.
//!
//! No layer order is read. The pattern after a step seldom says one, and
//! what the paper did shows without it.
//!
//! **Panels.** A step mostly adds creases, so the panels are the faces of the
//! pattern that has more of them, each inside one face of the other. A
//! pattern can also drop creases the one before had and add its own: then
//! the sheet is cut along both.
//!
//! **Motions.** A panel's motion takes it from its place before to its place
//! after. Both papers must be in one model frame, as a pattern read after a
//! state is ([`crate::ImportTarget::Holding`]): the paper held still then has
//! no motion, which is the first of [`Change::motions`].

use std::collections::{BTreeSet, HashMap};

use oristudio_geometry::convex;

use crate::import::arrangement::{Kind, Placed, refine};
use crate::import::hold::Motion;
use crate::isometry::Isometry;
use crate::pattern::{Crease, CreaseKind, EdgeId, Letter, VertexId};
use crate::sheet_faces::SheetFaces;
use crate::state::{State, StateParts, Topology};
use crate::unordered::Unordered;

pub(super) type Point = [f64; 2];

/// Rounding: a panel is inside a face when no corner is further out.
const ROUNDING: f64 = 1e-5;

/// Less crease than this is rounding.
pub(super) const NO_LENGTH: f64 = 1e-6;

/// How the paper is folded between two panels that meet.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(super) enum Bend {
    /// Flat: no crease, or one that is not folded.
    Open,
    Folded(Letter),
    /// Folded, and the pattern does not say which way.
    Unsaid,
}

impl Bend {
    fn of(crease: &Crease, unsaid: Option<&BTreeSet<EdgeId>>) -> Bend {
        let is_unsaid = |crease: &Crease| unsaid.is_some_and(|all| all.contains(&crease.id));
        match crease.kind {
            CreaseKind::Folded(_) if is_unsaid(crease) => Bend::Unsaid,
            CreaseKind::Folded(letter) => Bend::Folded(letter),
            CreaseKind::Border | CreaseKind::Flat(_) => Bend::Open,
        }
    }

    pub(super) fn is_folded(self) -> bool {
        self != Bend::Open
    }

    pub(super) fn letter(self) -> Option<Letter> {
        match self {
            Bend::Folded(letter) => Some(letter),
            Bend::Open | Bend::Unsaid => None,
        }
    }

    /// Whether paper folded as `self` is as a pattern that says `other` has
    /// it.
    pub(super) fn is(self, other: Bend) -> bool {
        self == other
            || (self == Bend::Unsaid && other.is_folded())
            || (other == Bend::Unsaid && self.is_folded())
    }
}

/// Flat paper: a state, or a pattern whose layers are still to be decided.
pub(super) struct FlatPaper<'a> {
    parts: &'a StateParts,
    places: &'a [Isometry],
    faces: SheetFaces,
    /// The folded creases that the pattern does not say the way of.
    unsaid: Option<&'a BTreeSet<EdgeId>>,
    /// Between two faces that meet, by position, the lower first.
    bends: HashMap<[usize; 2], Bend>,
}

impl<'a> FlatPaper<'a> {
    pub(super) fn of_state(state: &'a State) -> FlatPaper<'a> {
        FlatPaper::new(
            state.parts(),
            &state.geometry().isometries,
            &state.topology().crease_faces,
            None,
        )
    }

    /// None for a pattern whose creases do not bound its faces, which none
    /// that has been read is.
    pub(super) fn of_pattern(unordered: &'a Unordered) -> Option<FlatPaper<'a>> {
        let parts = unordered.parts();
        let topology = Topology::build(parts.pattern()).ok()?;
        Some(FlatPaper::new(
            parts,
            &unordered.geometry().isometries,
            &topology.crease_faces,
            Some(unordered.unknown_letters()),
        ))
    }

    fn new(
        parts: &'a StateParts,
        places: &'a [Isometry],
        crease_faces: &[Vec<usize>],
        unsaid: Option<&'a BTreeSet<EdgeId>>,
    ) -> FlatPaper<'a> {
        let bends = parts
            .creases
            .iter()
            .zip(crease_faces)
            .filter_map(|(crease, faces)| {
                let &[f, g] = faces.as_slice() else {
                    return None;
                };
                Some(([f.min(g), f.max(g)], Bend::of(crease, unsaid)))
            })
            .collect();
        FlatPaper {
            parts,
            places,
            faces: SheetFaces::of(&parts.faces, &parts.vertices),
            unsaid,
            bends,
        }
    }

    pub(super) fn outline(&self) -> &[Point] {
        self.parts.sheet.outline()
    }

    /// Every crease that is folded: its ends on the sheet, and the way it is.
    pub(super) fn folds(&self) -> impl Iterator<Item = ([Point; 2], Bend)> + '_ {
        let creases = self.parts.creases.iter();
        let bends = creases.map(|crease| (crease, Bend::of(crease, self.unsaid)));
        let folded = bends.filter(|(_, bend)| bend.is_folded());
        let corner = |v: VertexId| self.parts.vertices[v.index()];
        folded.map(move |(crease, bend)| (crease.vertices.map(corner), bend))
    }

    fn face_count(&self) -> usize {
        self.places.len()
    }

    /// Where the faces are in the model, by position.
    pub(super) fn places(&self) -> &[Isometry] {
        self.places
    }

    pub(super) fn place(&self, face: usize) -> &Isometry {
        &self.places[face]
    }

    /// The corners of a face on the sheet, counter-clockwise.
    pub(super) fn ring(&self, face: usize) -> &[Point] {
        self.faces.polygon(face)
    }

    /// The face that holds a sheet point, by position.
    pub(super) fn face_at(&self, p: Point) -> Option<usize> {
        self.faces.at(p)
    }

    /// A face that a sheet point is in or on the edge of, by position.
    pub(super) fn face_about(&self, p: Point) -> Option<usize> {
        self.faces.touching(p).first().copied()
    }

    /// How the paper is folded between two faces; None when they do not meet.
    fn between(&self, f: usize, g: usize) -> Option<Bend> {
        if f == g {
            return Some(Bend::Open);
        }
        self.bends.get(&[f.min(g), f.max(g)]).copied()
    }

    /// How the paper is folded at a sheet point: flat inside a face, and as
    /// the crease is on one. None where several creases meet, or off the
    /// paper.
    pub(super) fn at(&self, p: Point) -> Option<Bend> {
        match self.faces.touching(p).as_slice() {
            [_] => Some(Bend::Open),
            &[f, g] => self.between(f, g),
            _ => None,
        }
    }
}

/// A piece of the sheet that is flat before the step and after it.
#[derive(Debug, Clone)]
pub(super) struct Panel {
    /// Its corners on the sheet, counter-clockwise.
    pub(super) ring: Vec<Point>,
    pub(super) middle: Point,
    pub(super) area: f64,
    /// The face it is in, before and after, by position.
    pub(super) was: usize,
    pub(super) now: usize,
    /// Which of [`Change::motions`] it makes.
    pub(super) motion: usize,
}

/// Where two panels meet.
#[derive(Debug, Clone, Copy)]
pub(super) struct Seam {
    pub(super) panels: [usize; 2],
    pub(super) ends: [Point; 2],
    pub(super) was: Bend,
    pub(super) now: Bend,
}

impl Seam {
    /// Whether the step changes how the paper is folded here.
    pub(super) fn changes(&self) -> bool {
        !self.was.is(self.now)
    }

    /// Whether the step turns the crease here round: a mountain to a valley,
    /// or a valley to a mountain.
    pub(super) fn turns_round(&self) -> bool {
        self.changes() && self.was.is_folded() && self.now.is_folded()
    }

    pub(super) fn length(&self) -> f64 {
        let [a, b] = self.ends;
        (b[0] - a[0]).hypot(b[1] - a[1])
    }

    pub(super) fn middle(&self) -> Point {
        let [a, b] = self.ends;
        [(a[0] + b[0]) / 2.0, (a[1] + b[1]) / 2.0]
    }
}

/// See the module docs.
#[derive(Debug, Clone)]
pub(super) struct Change {
    pub(super) panels: Vec<Panel>,
    pub(super) seams: Vec<Seam>,
    /// Every motion a panel makes. The first is none, whether or not any
    /// paper holds still.
    pub(super) motions: Vec<Isometry>,
}

impl Change {
    /// None when the two are not of one sheet.
    pub(super) fn between(before: &FlatPaper<'_>, after: &FlatPaper<'_>) -> Option<Change> {
        let cut = Cut::nested(before, after).or_else(|| Cut::across(before, after))?;
        let mut motions = vec![Isometry::IDENTITY];
        let mut panels = Vec::with_capacity(cut.panels.len());
        for piece in &cut.panels {
            let ring: Vec<Point> = piece.ring.iter().map(|&v| cut.points[v]).collect();
            let motion = after.place(piece.now).since(before.place(piece.was));
            let number = motions
                .iter()
                .position(|known| known.same(&motion))
                .unwrap_or_else(|| {
                    motions.push(motion);
                    motions.len() - 1
                });
            panels.push(Panel {
                middle: piece.middle,
                area: convex::signed_area(&ring).abs(),
                ring,
                was: piece.was,
                now: piece.now,
                motion: number,
            });
        }
        let seams = cut.seams(before, after)?;
        Some(Change {
            panels,
            seams,
            motions,
        })
    }

    /// The panel that holds a sheet point.
    pub(super) fn at(&self, p: Point) -> Option<&Panel> {
        let holds = |panel: &&Panel| convex::contains_point(&panel.ring, p, 0.0);
        self.panels.iter().find(holds)
    }

    /// The creases the step changes.
    pub(super) fn changed(&self) -> impl Iterator<Item = &Seam> {
        self.seams.iter().filter(|seam| seam.changes())
    }

    /// How much crease the step changes, in length on the sheet.
    pub(super) fn left(&self) -> f64 {
        self.changed().map(Seam::length).sum()
    }

    /// Whether the paper is the same before and after, but for creases that
    /// are not folded.
    pub(super) fn is_none(&self) -> bool {
        self.motions.len() == 1 && self.left() < NO_LENGTH
    }
}

/// The sheet in pieces, each with the faces it is in.
struct Cut {
    points: Vec<Point>,
    panels: Vec<Piece>,
}

struct Piece {
    /// Its corners, counter-clockwise: indices into [`Cut::points`].
    ring: Vec<usize>,
    middle: Point,
    was: usize,
    now: usize,
}

impl Cut {
    /// Along the creases of the paper with more faces; None when one of them
    /// is not whole inside a face of the other.
    fn nested(before: &FlatPaper<'_>, after: &FlatPaper<'_>) -> Option<Cut> {
        let added = before.face_count() <= after.face_count();
        let (fine, coarse) = if added {
            (after, before)
        } else {
            (before, after)
        };
        let mut panels = Vec::with_capacity(fine.face_count());
        for (own, face) in fine.parts.faces.iter().enumerate() {
            let ring = fine.ring(own);
            let middle = convex::centroid(ring)?;
            let other = coarse.face_at(middle)?;
            let around = coarse.ring(other);
            if !ring
                .iter()
                .all(|&p| convex::contains_point(around, p, -ROUNDING))
            {
                return None;
            }
            let (was, now) = if added { (other, own) } else { (own, other) };
            panels.push(Piece {
                ring: face.ring.iter().map(|v| v.index()).collect(),
                middle,
                was,
                now,
            });
        }
        Some(Cut {
            points: fine.parts.vertices.clone(),
            panels,
        })
    }

    /// Along the creases of both.
    fn across(before: &FlatPaper<'_>, after: &FlatPaper<'_>) -> Option<Cut> {
        let lines = |paper: &FlatPaper<'_>, border: bool| -> Vec<Placed> {
            let vertices = &paper.parts.vertices;
            let creases = paper.parts.creases.iter();
            creases
                .filter(|crease| border || crease.kind != CreaseKind::Border)
                .map(|crease| Placed {
                    ends: crease.vertices.map(|v| vertices[v.index()]),
                    // One kind for all but the border: where two run together
                    // they are one.
                    kind: match crease.kind {
                        CreaseKind::Border => Kind::Border,
                        CreaseKind::Flat(_) | CreaseKind::Folded(_) => Kind::Flat(Letter::Valley),
                    },
                    segment: 0,
                })
                .collect()
        };
        let mut placed = lines(before, true);
        placed.extend(lines(after, false));
        let graph = refine(&placed, &before.parts.sheet).ok()?;
        let mut panels = Vec::with_capacity(graph.faces.len());
        for ring in graph.faces {
            let corners: Vec<Point> = ring.iter().map(|&v| graph.vertices[v]).collect();
            let middle = convex::centroid(&corners)?;
            panels.push(Piece {
                ring,
                middle,
                was: before.face_at(middle)?,
                now: after.face_at(middle)?,
            });
        }
        Some(Cut {
            points: graph.vertices,
            panels,
        })
    }

    /// Every two pieces that share a side, and how the paper is folded there.
    /// None when it does not say, which only a defect makes happen.
    fn seams(&self, before: &FlatPaper<'_>, after: &FlatPaper<'_>) -> Option<Vec<Seam>> {
        let mut first: HashMap<[usize; 2], usize> = HashMap::with_capacity(self.panels.len() * 2);
        let mut seams = Vec::with_capacity(self.panels.len() * 2);
        for (k, piece) in self.panels.iter().enumerate() {
            for (i, &a) in piece.ring.iter().enumerate() {
                let b = piece.ring[(i + 1) % piece.ring.len()];
                let Some(other) = first.insert([a.min(b), a.max(b)], k) else {
                    continue;
                };
                let beside = &self.panels[other];
                seams.push(Seam {
                    panels: [other, k],
                    ends: [self.points[a], self.points[b]],
                    was: before.between(beside.was, piece.was)?,
                    now: after.between(beside.now, piece.now)?,
                });
            }
        }
        Some(seams)
    }
}
