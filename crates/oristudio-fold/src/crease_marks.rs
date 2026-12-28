//! Crease marks: partial creases, what a partial precrease leaves (a pinch,
//! or a stretch of its line; the fold op is `fold::partial`).
//!
//! A crease mark is a real flat crease on the paper: it keeps a letter,
//! front-relative like the letter a flat crease remembers (research §3.1).
//! It may end inside the paper, so it need not bound a face. Imported cyan
//! lines use the same representation, including full lines. It therefore
//! lives in the state beside the face
//! graph ([`StateParts::marks`]), never in it — no vertex, no edge, no split
//! face — and it changes no layer order and no flat-foldability.
//!
//! Sheet coordinates never move, so every later operation carries a mark
//! unchanged ([`carry`]), with one exception: a crease made along a mark's
//! line **subsumes** the part of the mark it covers, which is dropped, so
//! nothing is drawn twice. A newer mark subsumes an older one's covered part
//! the same way. Whatever is left shorter than the minimum feature goes.
//!
//! [`State::make`](crate::State::make) checks every mark ([`check`]): finite
//! ends on the sheet, at least the minimum feature long, along no crease and
//! overlapping no other mark.
//!
//! # The default pinch
//!
//! A pinch is [`PINCH_FRACTION`] of the sheet's shorter side long
//! ([`default_pinch_length`]): about a centimetre on a 15 cm square, the
//! length a folder's thumbnail makes, short enough to sit between the
//! landmarks of a 16-grid and long enough to see and snap to. The step
//! stores the length it was made with, so replay never depends on this
//! default.

use oristudio_geometry::convex;
use serde::{Deserialize, Serialize};

use crate::anchor::SheetSegment;
use crate::fold::layers::Layers;
use crate::numerics::{MIN_FEATURE, TOL};
use crate::pattern::{Crease, CreaseKind, Letter};
use crate::refusal::FoldRefusal;
use crate::sheet::Sheet;
use crate::state::{State, StateParts};

type Point = [f64; 2];

/// The default pinch, as a fraction of the sheet's shorter side.
pub const PINCH_FRACTION: f64 = 1.0 / 16.0;

/// A partial crease on the paper (see the module docs).
#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize)]
pub struct CreaseMark {
    /// Its ends, in sheet coordinates.
    pub a: Point,
    pub b: Point,
    /// Front-relative: valley iff the paper's front was folded toward itself.
    pub letter: Letter,
    /// The step that made it.
    pub made_at: u32,
}

impl CreaseMark {
    pub fn segment(&self) -> SheetSegment {
        SheetSegment::new(self.a, self.b)
    }

    pub fn length(&self) -> f64 {
        distance(self.a, self.b)
    }

    fn bounds(&self) -> [f64; 4] {
        convex::bounding_box(&[self.a, self.b])
    }

    /// The point a fraction `u` of the way from `a` to `b`.
    pub fn at(&self, u: f64) -> Point {
        lerp(self.a, self.b, u)
    }

    /// The part from fraction `u0` to `u1`.
    fn part(&self, u0: f64, u1: f64) -> CreaseMark {
        CreaseMark {
            a: self.at(u0),
            b: self.at(u1),
            ..*self
        }
    }
}

/// How much of a precrease's line it creases. Anchors are sheet points, as
/// every input a step stores (plan D6): each is resolved through the parent's
/// isometries and its image projected onto the located line, one rule for a
/// segment's ends and a pinch's centre.
#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize, Default)]
#[serde(rename_all = "snake_case", tag = "kind")]
pub enum Extent {
    /// All of it: the precrease folds and unfolds, its creases flat creases.
    #[default]
    Whole,
    /// Between the two points' projections onto the line, in either order.
    Segment { from: Point, to: Point },
    /// `length` (sheet units) centred on the point's projection onto the
    /// line.
    Pinch { at: Point, length: f64 },
}

impl Extent {
    pub fn is_whole(&self) -> bool {
        matches!(self, Extent::Whole)
    }
}

/// The default pinch length on `sheet`: [`PINCH_FRACTION`] of its bounding
/// box's shorter side.
pub fn default_pinch_length(sheet: &Sheet) -> f64 {
    let [x0, y0, x1, y1] = convex::bounding_box(sheet.outline());
    PINCH_FRACTION * (x1 - x0).min(y1 - y0)
}

/// One crease mark's part on one face: what the scene and the landmarks draw
/// and snap to.
#[derive(Debug, Clone, Copy, PartialEq)]
pub(crate) struct MarkPiece {
    /// The mark's index.
    pub(crate) mark: usize,
    /// The face's position.
    pub(crate) face: usize,
    /// Fractions of the way along the mark, ascending.
    pub(crate) span: [f64; 2],
}

impl State {
    /// The crease marks: partial creases, in the order they were made (a
    /// subsumed mark's remaining parts in its place, in order along it).
    pub fn crease_marks(&self) -> &[CreaseMark] {
        &self.parts().marks
    }

    /// Every mark's parts on the faces it crosses, by mark and then by
    /// face position: a later fold that split a face under a mark leaves it
    /// one part per face, each mapped by its own face's isometry.
    pub(crate) fn mark_pieces(&self) -> Vec<MarkPiece> {
        Layers::mark_pieces(self)
    }
}

/// The part of the segment `a`–`b` inside a counter-clockwise convex
/// polygon, as fractions of the way along it; none when that is no longer
/// than the tolerance.
pub(crate) fn span_inside(a: Point, b: Point, polygon: &[Point]) -> Option<[f64; 2]> {
    let (mut u0, mut u1) = (0.0_f64, 1.0_f64);
    for i in 0..polygon.len() {
        let Some(plane) = convex::HalfPlane::left_of(polygon[i], polygon[(i + 1) % polygon.len()])
        else {
            continue;
        };
        let (da, db) = (plane.signed_distance(a), plane.signed_distance(b));
        if da < 0.0 && db < 0.0 {
            return None;
        }
        if da < 0.0 {
            u0 = u0.max(da / (da - db));
        } else if db < 0.0 {
            u1 = u1.min(da / (da - db));
        }
    }
    ((u1 - u0) * distance(a, b) > TOL).then_some([u0, u1])
}

/// Every mark valid on its parts (see the module docs), each refusal naming
/// the mark by its index.
pub(crate) fn check(parts: &StateParts) -> Result<(), FoldRefusal> {
    let marks = &parts.marks;
    if marks.is_empty() {
        return Ok(());
    }
    let contains = parts.sheet.point_test(-TOL);
    let on = |p: Point| p[0].is_finite() && p[1].is_finite() && contains(p);
    for (mark, m) in marks.iter().enumerate() {
        if !(on(m.a) && on(m.b)) {
            return Err(FoldRefusal::MarkOffSheet { mark });
        }
        let length = m.length();
        if length < MIN_FEATURE {
            return Err(FoldRefusal::MarkTooShort { mark, length });
        }
    }
    let boxes: Vec<[f64; 4]> = marks.iter().map(CreaseMark::bounds).collect();
    for crease in parts.creases.iter() {
        let [a, b] = crease.vertices.map(|v| parts.vertices[v.index()]);
        let bounds = convex::bounding_box(&[a, b]);
        for (mark, m) in marks.iter().enumerate() {
            if convex::boxes_overlap(&boxes[mark], &bounds, TOL) && covered(m, a, b).is_some() {
                return Err(FoldRefusal::MarkOnCrease {
                    mark,
                    edge: crease.id,
                });
            }
        }
    }
    for (i, m) in marks.iter().enumerate() {
        for (j, n) in marks.iter().enumerate().skip(i + 1) {
            if convex::boxes_overlap(&boxes[i], &boxes[j], TOL) && covered(m, n.a, n.b).is_some() {
                return Err(FoldRefusal::MarksOverlap { marks: [i, j] });
            }
        }
    }
    Ok(())
}

/// The marks a state built from `vertices` and `creases` carries from its
/// parent's `marks`: each less the parts its creases cover (a fold along a
/// mark's line subsumes it), keeping what is left at least the minimum
/// feature long, in order.
pub(crate) fn carry(
    marks: &[CreaseMark],
    vertices: &[Point],
    creases: &[Crease],
) -> Vec<CreaseMark> {
    let creases = creases.iter().filter(|c| c.kind != CreaseKind::Border);
    less(
        marks,
        creases.map(|c| c.vertices.map(|v| vertices[v.index()])),
    )
}

/// `marks` less the parts the `covering` segments cover, what is left at least
/// the minimum feature long, in order.
pub(crate) fn less(
    marks: &[CreaseMark],
    covering: impl IntoIterator<Item = [Point; 2]>,
) -> Vec<CreaseMark> {
    if marks.is_empty() {
        return Vec::new();
    }
    let covering: Vec<Covering> = covering.into_iter().map(Covering::of).collect();
    marks.iter().flat_map(|m| subtract(m, &covering)).collect()
}

/// `older` with the marks a step makes added beside them, on a sheet with
/// these creases, as Import CP reads a mark: each clipped to the sheet, less
/// the parts the creases and the border cover, dropped when shorter than the
/// minimum feature; the older marks less the parts the new ones cover
/// ([`add`]). Collapse's new marks, flat or in 3D.
pub(crate) fn add_read(
    sheet: &Sheet,
    vertices: &[Point],
    creases: &[Crease],
    older: &[CreaseMark],
    marks: Vec<CreaseMark>,
) -> Vec<CreaseMark> {
    let outline = sheet.outline();
    let clipped: Vec<CreaseMark> = marks
        .into_iter()
        .filter_map(|m| {
            let [u0, u1] = span_inside(m.a, m.b, outline)?;
            Some(CreaseMark {
                a: m.at(u0),
                b: m.at(u1),
                ..m
            })
        })
        .filter(|m| m.length() >= MIN_FEATURE)
        .collect();
    let mut added = carry(&clipped, vertices, creases);
    added.retain(|m| {
        !creases.iter().any(|c| {
            c.kind == CreaseKind::Border && {
                let [a, b] = c.vertices.map(|v| vertices[v.index()]);
                covered(m, a, b).is_some()
            }
        })
    });
    add(older, added)
}

/// `older` less the parts the `newer` marks cover, then `newer`: what a
/// partial precrease's marks leave beside the ones before them.
pub(crate) fn add(older: &[CreaseMark], newer: Vec<CreaseMark>) -> Vec<CreaseMark> {
    let mut out = less(older, newer.iter().map(|m| [m.a, m.b]));
    out.extend(newer);
    out
}

/// Marks read one after another, each newer than those before it, as adding
/// them one by one ([`add`]) leaves them: a pattern's unfolded lines, of which
/// there can be thousands.
pub(crate) fn add_in_turn(marks: impl IntoIterator<Item = CreaseMark>) -> Vec<CreaseMark> {
    let mut out: Vec<CreaseMark> = Vec::new();
    let mut boxes: Vec<[f64; 4]> = Vec::new();
    for newer in marks {
        let covering = [Covering::of([newer.a, newer.b])];
        let [Covering { bounds, .. }] = covering;
        // From the last, so that the places still to be looked at stay.
        for k in (0..out.len()).rev() {
            if !convex::boxes_overlap(&boxes[k], &bounds, TOL) {
                continue;
            }
            let rest = subtract(&out[k], &covering);
            boxes.splice(k..=k, rest.iter().map(CreaseMark::bounds));
            out.splice(k..=k, rest);
        }
        out.push(newer);
        boxes.push(bounds);
    }
    out
}

/// A segment that may cover part of a mark, with its box.
struct Covering {
    ends: [Point; 2],
    bounds: [f64; 4],
}

impl Covering {
    fn of(ends: [Point; 2]) -> Covering {
        Covering {
            ends,
            bounds: convex::bounding_box(&ends),
        }
    }
}

/// `mark` less the parts the collinear `segments` cover: its remaining
/// parts at least the minimum feature long, in order along it.
fn subtract(mark: &CreaseMark, segments: &[Covering]) -> Vec<CreaseMark> {
    let bounds = mark.bounds();
    let cut: Vec<[f64; 2]> = segments
        .iter()
        .filter(|s| convex::boxes_overlap(&bounds, &s.bounds, TOL))
        .filter_map(|s| covered(mark, s.ends[0], s.ends[1]))
        .collect();
    if cut.is_empty() {
        return vec![*mark];
    }
    uncovered(cut, mark.length(), MIN_FEATURE)
        .into_iter()
        .map(|[u0, u1]| mark.part(u0, u1))
        .collect()
}

/// What the stretches `covered` leave of a segment `length` long, each at
/// least `least` long: all in fractions of the way along it, in order.
pub(crate) fn uncovered(mut covered: Vec<[f64; 2]>, length: f64, least: f64) -> Vec<[f64; 2]> {
    covered.sort_by(|x, y| x[0].total_cmp(&y[0]));
    let mut out = Vec::new();
    let mut from = 0.0_f64;
    for [u0, u1] in covered {
        if (u0 - from) * length >= least {
            out.push([from, u0]);
        }
        from = from.max(u1);
    }
    if (1.0 - from) * length >= least {
        out.push([from, 1.0]);
    }
    out
}

/// The part of `mark` the segment `a`–`b` covers, as fractions of the way
/// along it, ascending: none unless the segment lies along the mark's line
/// (both its ends within the tolerance of it) and overlaps the mark by more
/// than the tolerance. The one predicate [`check`], [`carry`] and [`add`]
/// share, so whatever they cut passes the check.
pub(crate) fn covered(mark: &CreaseMark, a: Point, b: Point) -> Option<[f64; 2]> {
    covered_within([mark.a, mark.b], [a, b], TOL)
}

/// The part of the segment `on` that the segment `by` covers, as [`covered`]
/// has it, two that are within `off` of each other counting as one.
pub(crate) fn covered_within(on: [Point; 2], by: [Point; 2], off: f64) -> Option<[f64; 2]> {
    let [from, to] = on;
    let length = distance(from, to);
    if length == 0.0 {
        return None;
    }
    let d = [(to[0] - from[0]) / length, (to[1] - from[1]) / length];
    let aside = |p: Point| ((p[0] - from[0]) * d[1] - (p[1] - from[1]) * d[0]).abs();
    if by.iter().any(|&p| aside(p) > off) {
        return None;
    }
    let along = |p: Point| ((p[0] - from[0]) * d[0] + (p[1] - from[1]) * d[1]) / length;
    let [ta, tb] = by.map(along);
    let (lo, hi) = (ta.min(tb).max(0.0), ta.max(tb).min(1.0));
    ((hi - lo) * length > off).then_some([lo, hi])
}

/// Pieces of one step, merged where two of one letter lie on one line and
/// touch or overlap: a mark across several faces of one layer is one mark.
///
/// The first two that join are joined in the first's place, and the search
/// begins again. A piece just joined is the only one that changed, so of the
/// pieces before it only what joins to it is looked for again.
pub(crate) fn merge(mut pieces: Vec<CreaseMark>) -> Vec<CreaseMark> {
    let mut boxes: Vec<[f64; 4]> = pieces.iter().map(CreaseMark::bounds).collect();
    // Ends a tolerance apart along the line and across it join (`join`).
    let near = |a: &[f64; 4], b: &[f64; 4]| convex::boxes_overlap(a, b, 2.0 * TOL);
    let mut i = 0;
    while i < pieces.len() {
        let after = (i + 1..pieces.len())
            .filter(|&j| near(&boxes[i], &boxes[j]))
            .find_map(|j| Some((j, join(&pieces[i], &pieces[j])?)));
        let Some((j, joined)) = after else {
            i += 1;
            continue;
        };
        (pieces[i], boxes[i]) = (joined, joined.bounds());
        pieces.remove(j);
        boxes.remove(j);
        while let Some((k, joined)) = (0..i)
            .filter(|&k| near(&boxes[k], &boxes[i]))
            .find_map(|k| Some((k, join(&pieces[k], &pieces[i])?)))
        {
            (pieces[k], boxes[k]) = (joined, joined.bounds());
            pieces.remove(i);
            boxes.remove(i);
            i = k;
        }
    }
    pieces
}

/// The one mark `p` and `q` make together, when they have one letter, lie on
/// one line and touch or overlap.
fn join(p: &CreaseMark, q: &CreaseMark) -> Option<CreaseMark> {
    if p.letter != q.letter || p.made_at != q.made_at {
        return None;
    }
    let length = p.length();
    if length == 0.0 {
        return None;
    }
    let d = [(p.b[0] - p.a[0]) / length, (p.b[1] - p.a[1]) / length];
    let off = |x: Point| ((x[0] - p.a[0]) * d[1] - (x[1] - p.a[1]) * d[0]).abs();
    if off(q.a) > TOL || off(q.b) > TOL {
        return None;
    }
    let along = |x: Point| (x[0] - p.a[0]) * d[0] + (x[1] - p.a[1]) * d[1];
    let (ta, tb) = (along(q.a), along(q.b));
    let (lo, hi) = (ta.min(tb), ta.max(tb));
    if lo > length + TOL || hi < -TOL {
        return None;
    }
    let ends = [(0.0, p.a), (length, p.b), (ta, q.a), (tb, q.b)];
    let first = ends
        .iter()
        .min_by(|x, y| x.0.total_cmp(&y.0))
        .map(|e| e.1)?;
    let last = ends
        .iter()
        .max_by(|x, y| x.0.total_cmp(&y.0))
        .map(|e| e.1)?;
    Some(CreaseMark {
        a: first,
        b: last,
        ..*p
    })
}

fn distance(a: Point, b: Point) -> f64 {
    (b[0] - a[0]).hypot(b[1] - a[1])
}

fn lerp(a: Point, b: Point, u: f64) -> Point {
    [a[0] + u * (b[0] - a[0]), a[1] + u * (b[1] - a[1])]
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::pattern::{EdgeId, VertexId};
    use crate::view::StartSide;

    fn mark(a: Point, b: Point) -> CreaseMark {
        CreaseMark {
            a,
            b,
            letter: Letter::Valley,
            made_at: 1,
        }
    }

    fn close(p: Point, q: Point) -> bool {
        distance(p, q) < 1e-12
    }

    #[test]
    fn the_default_pinch_is_a_sixteenth_of_the_shorter_side() {
        assert_eq!(default_pinch_length(&Sheet::square()), 1.0 / 16.0);
        let tall = Sheet::rectangle(1.0, 2f64.sqrt()).unwrap_or_else(|e| panic!("{e}"));
        assert!((default_pinch_length(&tall) - 0.5f64.sqrt() / 16.0).abs() < 1e-15);
    }

    #[test]
    fn a_covering_segment_cuts_its_part_out() {
        let m = mark([0.0, 0.5], [0.4, 0.5]);
        let near = |got: Option<[f64; 2]>, want: [f64; 2]| {
            got.is_some_and(|[a, b]| (a - want[0]).abs() < 1e-12 && (b - want[1]).abs() < 1e-12)
        };
        // A crease along the line over the middle half.
        assert!(near(covered(&m, [0.1, 0.5], [0.3, 0.5]), [0.25, 0.75]));
        // Reversed, and running past an end.
        assert!(near(covered(&m, [0.6, 0.5], [0.2, 0.5]), [0.5, 1.0]));
        // Off the line, across it, or only touching an end: nothing.
        assert_eq!(covered(&m, [0.1, 0.5 + 1e-5], [0.3, 0.5 + 1e-5]), None);
        assert_eq!(covered(&m, [0.2, 0.0], [0.2, 1.0]), None);
        assert_eq!(covered(&m, [0.4, 0.5], [0.9, 0.5]), None);
        let parts = subtract(&m, &[Covering::of([[0.1, 0.5], [0.3, 0.5]])]);
        assert_eq!(parts.len(), 2);
        assert!(close(parts[0].a, [0.0, 0.5]) && close(parts[0].b, [0.1, 0.5]));
        assert!(close(parts[1].a, [0.3, 0.5]) && close(parts[1].b, [0.4, 0.5]));
        // What is left shorter than the minimum feature goes.
        let parts = subtract(&m, &[Covering::of([[MIN_FEATURE / 2.0, 0.5], [0.5, 0.5]])]);
        assert!(parts.is_empty(), "{parts:?}");
    }

    #[test]
    fn touching_pieces_of_one_letter_on_one_line_merge() {
        let pieces = vec![
            mark([0.0, 0.5], [0.25, 0.5]),
            mark([0.5, 0.5], [0.75, 0.5]),
            mark([0.5, 0.5], [0.25, 0.5]),
            CreaseMark {
                letter: Letter::Mountain,
                ..mark([0.75, 0.5], [1.0, 0.5])
            },
            mark([0.5, 0.0], [0.5, 0.25]),
        ];
        let merged = merge(pieces);
        assert_eq!(merged.len(), 3, "{merged:?}");
        assert!(close(merged[0].a, [0.0, 0.5]) && close(merged[0].b, [0.75, 0.5]));
        assert_eq!(merged[1].letter, Letter::Mountain);
    }

    /// Marks end to end, over one another and crossing, on a few lines of a
    /// grid, some off their line by about the tolerance.
    fn many(seed: u64, count: usize) -> Vec<CreaseMark> {
        let mut next = seed;
        let mut below = move |n: u64| {
            next = next
                .wrapping_mul(6364136223846793005)
                .wrapping_add(1442695040888963407);
            (next >> 33) % n
        };
        (0..count)
            .map(|_| {
                let [line, from, long, way] = [below(4), below(12), 1 + below(3), below(3)];
                let off = (below(5) as f64 - 2.0) * 0.6 * TOL;
                let along = [from, from + long].map(|u| u as f64 / 16.0 + off);
                let across = (line + 1) as f64 / 5.0 + off;
                let at = |u: f64| match way {
                    0 => [u, across],
                    1 => [across, u],
                    _ => [u, (u + across) / 2.0],
                };
                let [a, b] = if below(2) == 0 {
                    along
                } else {
                    [along[1], along[0]]
                }
                .map(at);
                let letter = if below(4) == 0 {
                    Letter::Mountain
                } else {
                    Letter::Valley
                };
                CreaseMark {
                    letter,
                    ..mark(a, b)
                }
            })
            .collect()
    }

    #[test]
    fn merging_joins_the_first_two_that_join_until_none_do() {
        let one_by_one = |mut pieces: Vec<CreaseMark>| {
            let first = |pieces: &[CreaseMark]| {
                (0..pieces.len()).find_map(|i| {
                    (i + 1..pieces.len()).find_map(|j| Some((i, j, join(&pieces[i], &pieces[j])?)))
                })
            };
            while let Some((i, j, joined)) = first(&pieces) {
                pieces[i] = joined;
                pieces.remove(j);
            }
            pieces
        };
        for seed in 0..200 {
            let pieces = many(seed, 40);
            let merged = merge(pieces.clone());
            assert!(merged.len() < pieces.len(), "seed {seed}");
            assert_eq!(merged, one_by_one(pieces), "seed {seed}");
        }
    }

    #[test]
    fn marks_in_turn_are_marks_added_one_by_one() {
        for seed in 0..200 {
            let marks = many(seed, 40);
            let one_by_one = marks
                .iter()
                .fold(Vec::new(), |before, &m| add(&before, vec![m]));
            assert_eq!(add_in_turn(marks), one_by_one, "seed {seed}");
        }
    }

    #[test]
    fn the_check_names_the_mark() {
        let flat = State::flat(Sheet::square(), StartSide::Front).unwrap_or_else(|e| panic!("{e}"));
        let with = |marks: Vec<CreaseMark>| {
            let mut parts = flat.parts().clone();
            parts.marks = marks;
            State::make(parts).map(|_| ()).err()
        };
        assert_eq!(with(vec![mark([0.2, 0.5], [0.8, 0.5])]), None);
        assert_eq!(
            with(vec![mark([0.2, 0.5], [1.2, 0.5])]),
            Some(FoldRefusal::MarkOffSheet { mark: 0 })
        );
        assert_eq!(
            with(vec![mark([0.2, 0.5], [f64::NAN, 0.5])]),
            Some(FoldRefusal::MarkOffSheet { mark: 0 })
        );
        assert!(matches!(
            with(vec![mark([0.2, 0.5], [0.2 + MIN_FEATURE / 2.0, 0.5])]),
            Some(FoldRefusal::MarkTooShort { mark: 0, .. })
        ));
        // Along the border's bottom edge.
        assert_eq!(
            with(vec![mark([0.2, 0.0], [0.6, 0.0])]),
            Some(FoldRefusal::MarkOnCrease {
                mark: 0,
                edge: EdgeId(0)
            })
        );
        assert_eq!(
            with(vec![
                mark([0.5, 0.1], [0.5, 0.3]),
                mark([0.2, 0.5], [0.8, 0.5]),
                mark([0.6, 0.5], [0.9, 0.5]),
            ]),
            Some(FoldRefusal::MarksOverlap { marks: [1, 2] })
        );
        // End to end is no overlap.
        assert_eq!(
            with(vec![
                mark([0.2, 0.5], [0.6, 0.5]),
                mark([0.6, 0.5], [0.9, 0.5])
            ]),
            None
        );
    }

    #[test]
    fn carrying_drops_only_what_a_crease_covers() {
        let vertices = vec![[0.0, 0.5], [1.0, 0.5], [0.3, 0.0], [0.3, 1.0]];
        let crease = |id: u32, a: u32, b: u32| Crease {
            id: EdgeId(id),
            vertices: [VertexId(a), VertexId(b)],
            kind: CreaseKind::Folded(Letter::Valley),
            made_at: 2,
        };
        let marks = [mark([0.2, 0.5], [0.6, 0.5]), mark([0.6, 0.2], [0.6, 0.8])];
        // y = 0.5 covers the first; x = 0.3 crosses both and covers neither.
        let carried = carry(&marks, &vertices, &[crease(0, 0, 1), crease(1, 2, 3)]);
        assert_eq!(carried, vec![marks[1]]);
        let carried = carry(&marks, &vertices, &[crease(1, 2, 3)]);
        assert_eq!(carried, marks.to_vec());
        // A newer mark over part of an older one keeps the older's rest.
        let newer = mark([0.4, 0.5], [0.9, 0.5]);
        let both = add(&marks, vec![newer]);
        assert_eq!(both.len(), 3);
        assert!(close(both[0].a, [0.2, 0.5]) && close(both[0].b, [0.4, 0.5]));
        assert_eq!(both[2], newer);
    }
}
