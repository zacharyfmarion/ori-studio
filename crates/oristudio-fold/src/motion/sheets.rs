//! Sliding per sheet (`implementation-plans/fold-3d-folds.md`, "Motion
//! (D1′)", "Sliding is per sheet"): in one plane, faces joined through
//! creases lying open (unfolded, 0°) are one flat sheet, and paper turning
//! in that plane slides or stops by sheet, not by face.
//!
//! - **Sliding.** Two sheets slide over each other from the start when a
//!   pair of them is stacked as the turn starts (a layer the order holds,
//!   [`super::PairTrace::sliding`]), and they go on sliding for as long as
//!   some pair of them overlaps without a break: the runs of all their
//!   pairs, two angles within `tol.angle` one. A pair that comes to overlap
//!   while its sheets slide goes on sliding, in the order its sheets had at
//!   the start. Fold splits faces at every crease, so judged per face, a
//!   layer sliding over precreased paper would stop at the first crease of
//!   the paper under it.
//! - **Meeting.** Sheets that meet for the first time, or again after coming
//!   apart, stop the fold where they meet: edge on where paper slides onto
//!   paper, face on where a stretch of coincidence begins over paper that
//!   already overlaps, as a face alone would.
//! - **Out of order.** Sheets whose stacked pairs lie on different sides of
//!   each other as the turn starts ([`Sheets::set_side`]) stop it at once
//!   ([`super::Start::OutOfOrder`]): no one order carries the slide.
//! - **Walls.** A sheet sliding over another may not slide across a hinge on
//!   the other's edge where paper stands out of their plane toward it
//!   ([`Wall`]): the sliding paper would pass through the hinge, between the
//!   paper lying in the plane and the paper standing on it. No pair of faces
//!   crosses there (the standing face only touches the sliding one, along
//!   its hinge), so each such pair alone would never stop it. The slide
//!   stops where the sliding paper first covers some length of the hinge
//!   ([`super::Start::IntoWall`]), a tenth of `tol.shrink` inside it, before
//!   Edit's own reading of a crease running through a face would see it
//!   there (validity 8b's wall rule), so a fold stopped short of there
//!   lands. A hinge on the sliding sheet's edge standing toward the other is
//!   a wall the same way, turning with it. A folded edge is a wall too: a
//!   crease folded flat between paper of one sheet and paper folded back over
//!   it closes a pocket, and a sheet lying inside, between the two, would
//!   pass through the paper folded around it there. No pair stops that
//!   either (the sheet inside slides across both layers, each in a sheet of
//!   its own), and validity 6 refuses it lying across the folded edge. Which
//!   sheet a wall blocks is the caller's to say ([`Wall::blocks`]): the fold
//!   says so for sheets stacked on the side a hinge's paper stands toward,
//!   for sheets stacked inside a pocket, and for sheets in one plane not
//!   stacked at all at a hinge, which stop where they meet anyway, so that a
//!   meeting at a hinge stops where the hinge is first covered.
//!
//! A polygon [`Sheets`] does not name is a sheet of its own, so with no
//! sheets every pair is judged by itself ([`super::check`]).
//!
//! The pairs whose planes coincide over a stretch of the turn are held back
//! until every pair is known ([`Deferred`]), then judged here sheet pair by
//! sheet pair. Such pairs need both planes nearly perpendicular to the axis,
//! and are few.

use std::collections::{BTreeMap, BTreeSet};

use oristudio_geometry::convex;

use super::frame::AxisFrame;
use super::pair::in_turn;
use super::planar::{ccw, shrunk2};
use super::polygon::Prepared;
use super::roots::{moving_vertex, stationary_vertex, trig1};
use super::vector::{P2, P3, cross, dot, rot, sub, unit};
use super::{CrossingPair, Span, Start, Tolerances};

/// Which polygons of a motion lie in one flat sheet, the side each stacked
/// pair lies on as the turn starts, and the walls a sliding sheet may not
/// slide across (see the module docs).
#[derive(Debug, Clone, Default, PartialEq)]
pub struct Sheets {
    /// A polygon's sheet, by its id.
    of: BTreeMap<u32, u32>,
    /// A moving and a stationary polygon's side, by their ids.
    sides: BTreeMap<(u32, u32), bool>,
    walls: Vec<Wall>,
}

/// A hinge on the edge of a polygon of one sheet, where paper stands out of
/// the sheet's plane toward the side another sheet lies stacked on, or the
/// folded edge of a pocket another sheet lies inside: that other sheet may
/// not slide across it (the module's "Walls").
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct Wall {
    /// The polygon the hinge is an edge of.
    pub on: u32,
    /// The polygon on the hinge's other side, standing on it or folded back
    /// over `on`: what the sliding paper would pass through. Moving with
    /// `on`, or stationary with it.
    pub standing: u32,
    /// The hinge's two ends, in the motion's frame, as the turn starts.
    pub segment: [[f64; 3]; 2],
    /// The sheet ([`Sheets::set_sheet`]) that may not slide across it.
    pub blocks: u32,
}

impl Sheets {
    /// No sheets: every polygon a sheet of its own.
    pub fn new() -> Sheets {
        Sheets::default()
    }

    /// Put the polygon `id` in the sheet `sheet`. Polygons put in one sheet
    /// should be one flat sheet of paper, all moving or all stationary: a
    /// moving sheet is judged against each stationary sheet.
    pub fn set_sheet(&mut self, id: u32, sheet: u32) {
        self.of.insert(id, sheet);
    }

    /// Record which side of the stationary polygon `stationary` the moving
    /// polygon `moving` lies on as the turn starts, read the same way for
    /// every pair of one moving and one stationary sheet (Fold reads whether
    /// the moving face lies on the stationary face's front: the faces of a
    /// sheet all face one way). Two stacked pairs of one pair of sheets that
    /// are given different sides disagree, and stop the fold as it starts.
    pub fn set_side(&mut self, moving: u32, stationary: u32, side: bool) {
        self.sides.insert((moving, stationary), side);
    }

    /// Add a wall: a hinge the sheet `wall.blocks` may not slide across
    /// while it slides over the sheet of `wall.on`.
    pub fn add_wall(&mut self, wall: Wall) {
        self.walls.push(wall);
    }

    /// The sheet of the polygon `id`: its own, above every sheet given, when
    /// none is.
    fn sheet(&self, id: u32) -> u64 {
        self.of
            .get(&id)
            .map_or((1 << 32) | u64::from(id), |&sheet| u64::from(sheet))
    }

    fn side(&self, moving: u32, stationary: u32) -> Option<bool> {
        self.sides.get(&(moving, stationary)).copied()
    }
}

/// A pair whose planes coincide over a stretch of the turn, held back until
/// every pair is known.
#[derive(Debug, Clone)]
pub(super) struct Deferred {
    pub(super) moving: u32,
    pub(super) stationary: u32,
    /// Its first crossing anywhere else: the walk's, or a coincidence's.
    pub(super) first: Option<Span>,
    /// The runs of its stretches over which the paper overlaps, by start
    /// (`super::coincide::InPlane::runs`).
    pub(super) runs: Vec<Span>,
    /// Its first run is a stacked layer's first overlap, from the start.
    pub(super) opening: bool,
    /// Where its trace is, when tracing.
    pub(super) trace: Option<usize>,
}

/// Per held-back pair, the runs that stop the fold, by start (see the module
/// docs): the pairs grouped by their moving and stationary sheets, each
/// group's runs walked by start from the sheets' stacked start for as long
/// as they overlap without a break (`tie` apart at most), and every run past
/// that, or of sheets not stacked at the start, a stop. Sheets stacked at
/// the start whose pairs disagree stop at once, at each stacked pair.
pub(super) fn stops(deferred: &[Deferred], sheets: &Sheets, tie: f64) -> Vec<Vec<Span>> {
    let mut groups: BTreeMap<(u64, u64), Vec<usize>> = BTreeMap::new();
    for (i, d) in deferred.iter().enumerate() {
        groups
            .entry((sheets.sheet(d.moving), sheets.sheet(d.stationary)))
            .or_default()
            .push(i);
    }
    let mut out = vec![Vec::new(); deferred.len()];
    for members in groups.values() {
        let stacked: Vec<usize> = members
            .iter()
            .copied()
            .filter(|&i| deferred[i].opening)
            .collect();
        let mut sides = stacked
            .iter()
            .filter_map(|&i| sheets.side(deferred[i].moving, deferred[i].stationary));
        let disagree = sides
            .next()
            .is_some_and(|first| sides.any(|side| side != first));
        let mut runs: Vec<(usize, usize)> = members
            .iter()
            .flat_map(|&i| (0..deferred[i].runs.len()).map(move |r| (i, r)))
            .collect();
        runs.sort_by(|&(i, r), &(j, s)| {
            deferred[i].runs[r]
                .start
                .total_cmp(&deferred[j].runs[s].start)
                .then((i, r).cmp(&(j, s)))
        });
        // How far the sheets have slid over each other without a break.
        let mut reach = (!disagree && !stacked.is_empty()).then_some(0.0);
        for (i, r) in runs {
            let run = deferred[i].runs[r];
            match reach {
                Some(end) if run.start <= end + tie => reach = Some(end.max(run.end)),
                _ => {
                    reach = None;
                    if !(r == 0 && deferred[i].opening) {
                        out[i].push(run);
                    }
                }
            }
        }
        if disagree {
            for &i in &stacked {
                out[i].push(Span {
                    start: 0.0,
                    end: 0.0,
                    how: Start::OutOfOrder,
                    deep_at: Some(0.0),
                });
            }
        }
    }
    for runs in &mut out {
        runs.sort_by(|x, y| x.start.total_cmp(&y.start));
    }
    out
}

/// The walls' stops (the module's "Walls"): each wall against each polygon
/// of the sheet it blocks, where that polygon first covers some of the
/// wall's hinge ([`first_inside`]). Named by the polygon that turns and the
/// one that stays among the blocked polygon and the standing one.
pub(super) fn wall_stops(
    sheets: &Sheets,
    moving: &[Prepared],
    stationary: &[Prepared],
    frame: &AxisFrame,
    theta: f64,
    tol: &Tolerances,
) -> Vec<(f64, CrossingPair)> {
    let mut out = Vec::new();
    if sheets.walls.is_empty() {
        return out;
    }
    let is_moving: BTreeSet<u32> = moving.iter().map(|p| p.id).collect();
    let of_sheet = |list: &'_ [Prepared], sheet: u64| -> Vec<usize> {
        (0..list.len())
            .filter(|&i| sheets.sheet(list[i].id) == sheet)
            .collect()
    };
    for wall in &sheets.walls {
        let blocked = u64::from(wall.blocks);
        let segment = wall.segment.map(|p| frame.coordinates(p));
        if is_moving.contains(&wall.on) {
            for i in of_sheet(stationary, blocked) {
                let b = &stationary[i];
                if let Some(at) = first_inside(segment, true, b, theta, tol) {
                    let pair = CrossingPair {
                        moving: wall.standing,
                        stationary: b.id,
                        start: Start::IntoWall,
                    };
                    out.push((at, pair));
                }
            }
        } else {
            for i in of_sheet(moving, blocked) {
                let a = &moving[i];
                if let Some(at) = first_inside(segment, false, a, theta, tol) {
                    let pair = CrossingPair {
                        moving: a.id,
                        stationary: wall.standing,
                        start: Start::IntoWall,
                    };
                    out.push((at, pair));
                }
            }
        }
    }
    out
}

/// How far inside a polygon, as a part of `tol.shrink`, a hinge must lie
/// to count as covered by it ([`first_inside`]): a tenth. Edit's own reading
/// of a crease's folded line running through a face (the wall rule of
/// validity 8b, `folding3d::constraints`) counts a point inside from 1e-4 of
/// its 400-unit frame, 2.5e-7 of the sheet, so a slide stopped one unit
/// short of covering the hinge by a tenth of TOL is never one Edit's rule
/// sees; and a hinge the sliding paper only touches as the turn starts does
/// not stop it there.
const WALL_MARGIN: f64 = 0.1;

/// The first turn in `[0, θ]` at which the segment `segment` (in the axis
/// frame) lies inside the polygon `polygon`, more than [`WALL_MARGIN`] of
/// `tol.shrink` from each of its edges, along some length
/// (`convex::segment_length_inside`), the two in one plane perpendicular to
/// the axis, drawn in the axis frame's x and y; one of them turns about the
/// axis, the segment when `segment_moves`, and the other stays.
///
/// Exact the way the overlap test is (`super::overlap`): the length can
/// start or stop being positive only where an end of the segment crosses an
/// edge line of the polygon moved in by the margin, or a corner of the
/// polygon shrunk by the margin crosses the segment's line, each
/// `a cos φ + b sin φ + c = 0`; between those roots one test decides each
/// piece.
fn first_inside(
    segment: [P3; 2],
    segment_moves: bool,
    polygon: &Prepared,
    theta: f64,
    tol: &Tolerances,
) -> Option<f64> {
    let bar = WALL_MARGIN * tol.shrink;
    let across = unit(cross(sub(segment[1], segment[0]), [0.0, 0.0, 1.0]))?;
    let offset = dot(across, segment[0]);
    let mut cuts = vec![0.0, theta];
    let mut add = |(x, y, z): (f64, f64, f64)| {
        cuts.extend(
            trig1(x, y, z, 1e-15, 0.0)
                .iter()
                .filter_map(|(phi, _)| in_turn(phi, theta, tol.angle)),
        );
    };
    for (&n, &d) in polygon.edge_n.iter().zip(&polygon.edge_d) {
        for &end in &segment {
            add(if segment_moves {
                moving_vertex(n, d + bar, end)
            } else {
                stationary_vertex(n, d + bar, end)
            });
        }
    }
    let ring: Vec<P2> = ccw(polygon.pts.iter().map(|p| [p[0], p[1]]).collect());
    for [x, y] in shrunk2(&ring, bar) {
        let corner = [x, y, 0.0];
        add(if segment_moves {
            stationary_vertex(across, offset, corner)
        } else {
            moving_vertex(across, offset, corner)
        });
    }
    cuts.sort_by(f64::total_cmp);
    cuts.dedup_by(|x, y| (*x - *y).abs() <= tol.angle);
    // Read in the polygon's own frame: the segment turns against it.
    let sense = if segment_moves { 1.0 } else { -1.0 };
    cuts.windows(2).find_map(|piece| {
        let mid = 0.5 * (piece[0] + piece[1]);
        let (s, c) = mid.sin_cos();
        let [p, q] = segment.map(|end| {
            let turned = rot(end, c, sense * s);
            [turned[0], turned[1]]
        });
        (convex::segment_length_inside(p, q, &ring, bar) > 0.0).then_some(piece[0])
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    fn run(start: f64, end: f64) -> Span {
        Span {
            start,
            end,
            how: Start::EdgeOn,
            deep_at: Some(0.5 * (start + end)),
        }
    }

    fn pair(moving: u32, stationary: u32, runs: Vec<Span>, opening: bool) -> Deferred {
        Deferred {
            moving,
            stationary,
            first: None,
            runs,
            opening,
            trace: None,
        }
    }

    /// With no sheets each pair is judged alone: every run but a stacked
    /// layer's first overlap stops it.
    #[test]
    fn alone_every_run_but_the_first_overlap_of_a_stacked_layer_stops() {
        let pairs = [
            pair(1, 10, vec![run(0.0, 0.4), run(0.9, 1.2)], true),
            pair(1, 11, vec![run(0.3, 0.8)], false),
        ];
        let stops = stops(&pairs, &Sheets::new(), 1e-12);
        assert_eq!(stops[0], vec![run(0.9, 1.2)]);
        assert_eq!(stops[1], vec![run(0.3, 0.8)]);
    }

    /// One stationary sheet of two faces: the moving face comes onto the
    /// second while it still lies on the first, so it slides on, and on to
    /// its second run of the first, which the slide reaches without a break;
    /// a run after a break stops it.
    #[test]
    fn a_sheet_slides_on_without_a_break_and_stops_after_one() {
        let pairs = [
            pair(1, 10, vec![run(0.0, 0.4), run(0.7, 0.9)], true),
            pair(1, 11, vec![run(0.3, 0.75)], false),
            pair(1, 12, vec![run(1.1, 1.3)], false),
        ];
        let mut sheets = Sheets::new();
        for id in [10, 11, 12] {
            sheets.set_sheet(id, 5);
        }
        let stops = stops(&pairs, &sheets, 1e-12);
        assert!(stops[0].is_empty() && stops[1].is_empty(), "{stops:?}");
        assert_eq!(stops[2], vec![run(1.1, 1.3)]);
    }

    /// Runs within the tie of the slide's end continue it.
    #[test]
    fn runs_within_the_tie_of_the_slides_end_continue_it() {
        let pairs = [
            pair(1, 10, vec![run(0.0, 0.4)], true),
            pair(1, 11, vec![run(0.4 + 5e-13, 0.6)], false),
            pair(1, 12, vec![run(0.6 + 2e-12, 0.8)], false),
        ];
        let mut sheets = Sheets::new();
        for id in [10, 11, 12] {
            sheets.set_sheet(id, 5);
        }
        let stops = stops(&pairs, &sheets, 1e-12);
        assert!(stops[1].is_empty(), "{stops:?}");
        assert_eq!(stops[2], vec![run(0.6 + 2e-12, 0.8)]);
    }

    /// Sheets not stacked at the start stop where they first meet.
    #[test]
    fn sheets_meeting_for_the_first_time_stop_where_they_meet() {
        let pairs = [
            pair(1, 10, vec![run(0.5, 0.9)], false),
            pair(1, 11, vec![run(0.6, 1.0)], false),
        ];
        let mut sheets = Sheets::new();
        sheets.set_sheet(10, 5);
        sheets.set_sheet(11, 5);
        let stops = stops(&pairs, &sheets, 1e-12);
        assert_eq!(stops[0], vec![run(0.5, 0.9)]);
        assert_eq!(stops[1], vec![run(0.6, 1.0)]);
    }

    /// Stacked pairs of one pair of sheets on different sides stop the fold
    /// at once, at every stacked pair; the same sides slide.
    #[test]
    fn sheets_whose_stacked_pairs_disagree_stop_at_once() {
        let pairs = [
            pair(1, 10, vec![run(0.0, 0.4)], true),
            pair(1, 11, vec![run(0.0, 0.3)], true),
        ];
        let mut sheets = Sheets::new();
        sheets.set_sheet(10, 5);
        sheets.set_sheet(11, 5);
        sheets.set_side(1, 10, true);
        sheets.set_side(1, 11, true);
        let agreeing = stops(&pairs, &sheets, 1e-12);
        assert!(agreeing.iter().all(Vec::is_empty), "{agreeing:?}");
        sheets.set_side(1, 11, false);
        let disagreeing = stops(&pairs, &sheets, 1e-12);
        for found in &disagreeing {
            assert_eq!(found.len(), 1, "{disagreeing:?}");
            assert_eq!((found[0].start, found[0].how), (0.0, Start::OutOfOrder));
        }
    }
}
