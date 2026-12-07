//! The motion check in the 3D fold (plan, "Motion (D1′)", D2, D12): the
//! moving paper turned about ℓ past the paper that stays, and the first turn
//! at which paper would pass through paper ([`crate::motion`]).
//!
//! - **The paper.** The fold's split ([`super::land::Split`]): every face of
//!   the landed parts as it lies before the turn, Π's moving faces cut along
//!   ℓ as the fold cuts them, each placed by its parent face's pose. The
//!   moving ones turn; the rest, and the pieces the fold splits off the faces
//!   it moves, stay.
//! - **The turn.** About ℓ (`TurnLine::pivot`, `TurnLine::axis`), the way
//!   the hinges turn ([`Way`]), over the whole room the hinges allow that way
//!   ([`super::land::Split::room`]): one run per located line and direction,
//!   whatever the turn asked for (plan, "One run per located line"). So the
//!   fold at any turn agrees with the reach: it is stopped exactly when its
//!   turn passes the stop's detent.
//! - **The sheets.** Paper in a plane perpendicular to ℓ slides there, judged
//!   per sheet ([`super::sheets`], plan "Sliding is per sheet"): the check is
//!   given the split's sheets and the sides of those stacked at the start.
//! - **The stop** ([`Stop`]). The check's first crossing, named by its first
//!   pair: an edge-on start (sheets meeting in their plane, for the first
//!   time or again) and sheets stacked out of order as the turn starts are
//!   `edge_on_contact`, every other `fold_sweeps_through_paper`. Paper
//!   already passing through as the turn starts means the parent is not a
//!   valid state, a defect, never a fold.
//! - **The detent** ([`detent`]): a face-on stop is the coplanar moment to
//!   the nearest unit; every other stop is rounded toward the start, then one
//!   unit further back, so the landing never sees the overlap (plan, "The
//!   detent").
//!
//! The check's face-on rule is the angular rule for paper in a plane through
//! ℓ (`crate::motion`'s "Face on"), so this is the one source of every stop
//! in the sweep: paper standing on ℓ (D2), paper lying in a plane through it
//! (Π's own staying paper among it), and paper in general position (D1′).
//! What is not a stop stays in the closure: paper hinged on ℓ, or lying in a
//! plane through it inside the sweep, never joins the moving set (a hinge on
//! ℓ drags nothing, `super::moving`).
//!
//! On a flat parent every face lies in Π, which holds ℓ, so every pair is
//! two planes through the axis: the check's narrow phase never runs, and the
//! only coincidences are at the start and at a half turn.

use crate::motion::{
    self, Axis, Crossing, CrossingPair, Motion, Sense, Start, Tolerances, Verdict,
};
use crate::pattern::FaceId;

use super::super::angle::{FoldAngle, Turn, cos_sin, degrees_of};
use super::super::pose::Pose;
use super::super::refusal::{SpatialRefusal, SpatialRefused};
use super::land::{Plan, Split};
use super::parent::Parent;
use super::turn::TurnLine;

/// Which way about ℓ the moving paper turns: the way the fold's turn goes
/// (right-handed about `TurnLine::axis`), or back.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(super) enum Way {
    Forward,
    Back,
}

/// Where a fold's sweep first passes paper through paper (plan, "Motion").
#[derive(Debug, Clone, PartialEq)]
pub struct Stop {
    /// The largest turn the fold makes this way, in 1e-7° units: the detent
    /// ([`detent`]), 0 when no turn is clear of the crossing.
    pub detent: u32,
    /// The crossing, radians into the turn: where the paper first meets.
    pub angle: f64,
    /// The moving face and the face in its way, as the parent names them
    /// (a face the fold splits names its parent face).
    pub faces: [FaceId; 2],
    /// It starts edge on: paper turning in a plane it shares with other
    /// paper slides onto it, or the two sheets stacked there as the turn
    /// starts lie out of order (`edge_on_contact`). Otherwise the paper meets
    /// face on, at a contact, or from the axis (`fold_sweeps_through_paper`).
    pub edge_on: bool,
    /// How the first pair's crossing starts (the motion check's
    /// [`Start`]): it says, beside `edge_on`, a sliding sheet stopped at a
    /// wall (`Start::IntoWall`, `fold_sweeps_through_paper`).
    pub start: Start,
}

impl Stop {
    /// The fold's refusal at this stop: `edge_on_contact` or
    /// `fold_sweeps_through_paper`, naming the stop's faces.
    pub fn refusal(&self) -> SpatialRefusal {
        if self.edge_on {
            SpatialRefusal::EdgeOnContact { faces: self.faces }
        } else {
            SpatialRefusal::SweepsThroughPaper {
                turn: self.detent,
                faces: self.faces,
            }
        }
    }

    /// The detent as a turn; none when it is 0.
    pub fn turn(&self) -> Option<Turn> {
        Turn::from_units(self.detent)
    }
}

/// The detent of a stop `angle` radians into the turn (plan, "The detent"),
/// in 1e-7° units: the nearest unit for a stop at a coplanar moment
/// (`face_on`), where the fold lands face on and stacked; otherwise the unit
/// at or before it, and one unit further back, so the landing never sees the
/// overlap a stop rounded past it would. Never below 0.
///
/// A stop within [`ON_A_UNIT`] of a whole unit is taken to be on it: stops
/// that lie on one exactly (at a hinge's own limit, at a half turn, among
/// paper turned by whole units) come out of the closed form a few ulps to
/// either side, and native and wasm builds differ there in the last bits of
/// `sin` and `cos`, so the unit at or before the stop would otherwise be one
/// build's and not the other's (plan, "Determinism").
pub fn detent(angle: f64, face_on: bool) -> u32 {
    let units = angle.to_degrees() * f64::from(FoldAngle::UNITS_PER_DEGREE);
    let whole = units.round();
    let units = if (units - whole).abs() < ON_A_UNIT {
        whole
    } else {
        units
    };
    let detent = if face_on {
        units.round()
    } else {
        units.floor() - 1.0
    };
    if detent > 0.0 {
        // Below a whole turn: the motion's extent is.
        detent.min(f64::from(Turn::WHOLE_UNITS - 1)) as u32
    } else {
        0
    }
}

/// How near a whole unit (1e-7°) a stop is taken to be on it, in units: a
/// thousandth, 1.7e-12 rad. Native and wasm put one stop's angle up to 1.6e-4
/// units apart on the random 3D campaign's sample (a stop is a closed-form
/// root of trigonometric terms), so this is six times that, and a
/// thousandth of the unit the fold rounds to.
pub const ON_A_UNIT: f64 = 1e-3;

/// The motion of the split `way` about ℓ over `extent` units.
fn motion_of(split: &Split, parent: &Parent<'_>, turn: &TurnLine, way: Way, extent: u32) -> Motion {
    let (moving, stationary) = split.polygons(parent);
    Motion {
        axis: Axis {
            point: turn.pivot,
            direction: turn.axis,
        },
        sense: match way {
            Way::Forward => Sense::Positive,
            Way::Back => Sense::Negative,
        },
        extent: degrees_of(i64::from(extent)).to_radians(),
        moving,
        stationary,
    }
}

/// The motion check's verdict on the split `way` about ℓ over `extent`
/// units; none for no room at all.
pub(super) fn verdict(
    split: &Split,
    plan: &Plan<'_, '_>,
    way: Way,
    extent: u32,
) -> Result<Option<Verdict>, SpatialRefused> {
    if extent == 0 {
        return Ok(None);
    }
    let motion = motion_of(split, plan.parent, plan.turn, way, extent);
    motion::check_with(&motion, split.sheets().motion(), &Tolerances::FOLD)
        .map(Some)
        .map_err(|e| internal(format!("the motion check refused the fold's paper: {e}")))
}

/// Where the split's paper, turned `way` about ℓ over `extent` units, first
/// passes through paper (see the module docs); none when the whole extent is
/// clear. A crossing at the extent itself is the landing's, and not one.
pub(super) fn first_stop(
    split: &Split,
    plan: &Plan<'_, '_>,
    way: Way,
    extent: u32,
) -> Result<Option<Stop>, SpatialRefused> {
    let Some(verdict) = verdict(split, plan, way, extent)? else {
        return Ok(None);
    };
    let Some(crossing) = verdict.crossing else {
        return Ok(None);
    };
    stop_of(split, plan, &crossing, false)
}

/// Past the hinges' own limit `extent` the way the turn goes (a turn of more
/// than `extent` takes a hinge past flat), the paper the motion meets at that
/// limit, as the stop the turn is refused at; none when only the hinges
/// themselves fold flat there, which is `folds_past_flat`.
///
/// The faces on two sides of a crease meet as it folds flat. When that
/// crease is a hinge the fold turns from a face standing on ℓ, the standing
/// face is in the way, and the fold stops at its angle (D2; the plan's case
/// 9, a flap folded toward a flap standing on its hinge). When it is the new
/// crease ℓ cuts across a face that moves, the face meets its own split-off
/// piece: that is only the hinge's own limit, unless other paper of Π stays
/// there too (plan, "Past a half turn": `folds_past_flat` over single paper,
/// a stop at 180° over a second layer that stays). So the check runs a
/// little past the limit, where a coincidence at the limit is strictly
/// inside the turn, and a first crossing at the limit (to the nearest unit)
/// with any pair that is not a hinge's own is the stop.
pub(super) fn stop_at_limit(
    split: &Split,
    plan: &Plan<'_, '_>,
    extent: u32,
) -> Result<Option<Stop>, SpatialRefused> {
    if extent == 0 {
        return Ok(None);
    }
    let past = extent
        .saturating_add(PAST_THE_LIMIT)
        .min(Turn::WHOLE_UNITS - 1);
    let Some(verdict) = verdict(split, plan, Way::Forward, past)? else {
        return Ok(None);
    };
    let Some(crossing) = verdict.crossing else {
        return Ok(None);
    };
    let at = crossing.angle.to_degrees() * f64::from(FoldAngle::UNITS_PER_DEGREE);
    if at > f64::from(extent) + 0.5 {
        return Ok(None);
    }
    stop_of(split, plan, &crossing, true)
}

/// How far past the hinges' limit [`stop_at_limit`] runs the check, in
/// units (1°): past every coincidence band at the limit.
const PAST_THE_LIMIT: u32 = FoldAngle::UNITS_PER_DEGREE;

/// [`stop_at_limit`] for a way the motion check found clear over its whole
/// `extent` (the reach's `at_limit`), on less paper.
///
/// Run past the limit over all the paper, the check sweeps every pair past
/// the limit, which for paper stacked in a plane through ℓ is every pair of
/// the stack. With the way clear to its limit, only pairs that touch there
/// can be the first to cross within half a unit of it: the pairs whose
/// boxes meet once the moving paper is turned by `extent`, grown by
/// [`AT_LIMIT_MARGIN`] (far more than the paper moves past the limit within
/// the tie of two crossing angles). So the check runs, over the same turn as
/// [`stop_at_limit`]'s, on the polygons of those pairs alone, and gives its
/// answer: the reach campaign holds the fold past the limit to it
/// (`tests/spatial_fold_campaigns.rs`). That holds while each pair is judged
/// by itself; sliding sheets are judged together, so a split with sheets
/// runs on all its paper.
///
/// Paper in planes through ℓ (all of a flat parent's) meets at the limit
/// face on, every moving footprint coinciding with every stationary one
/// there; the check tests only the footprints whose bounds meet
/// (`motion::axial`), so a flat parent's reach costs about one more check
/// within the extent. Paper in general position that touches at the limit
/// is still swept over the whole turn, which on a 3D parent at the face cap
/// makes a reach up to about twice as slow (#689's timings).
pub(super) fn met_at_limit(
    split: &Split,
    plan: &Plan<'_, '_>,
    extent: u32,
) -> Result<Option<Stop>, SpatialRefused> {
    if extent == 0 {
        return Ok(None);
    }
    if *split.sheets().motion() != motion::Sheets::default() {
        return stop_at_limit(split, plan, extent);
    }
    let past = extent
        .saturating_add(PAST_THE_LIMIT)
        .min(Turn::WHOLE_UNITS - 1);
    let mut motion = motion_of(split, plan.parent, plan.turn, Way::Forward, past);
    let (c, s) = cos_sin(i64::from(extent));
    let turned = Pose::about_line(plan.turn.pivot, plan.turn.axis, c, s);
    let grown = |points: &mut dyn Iterator<Item = [f64; 3]>| {
        let mut b = [
            f64::INFINITY,
            f64::INFINITY,
            f64::INFINITY,
            f64::NEG_INFINITY,
            f64::NEG_INFINITY,
            f64::NEG_INFINITY,
        ];
        for p in points {
            for i in 0..3 {
                b[i] = b[i].min(p[i] - AT_LIMIT_MARGIN);
                b[i + 3] = b[i + 3].max(p[i] + AT_LIMIT_MARGIN);
            }
        }
        b
    };
    let moving: Vec<[f64; 6]> = motion
        .moving
        .iter()
        .map(|p| grown(&mut p.points.iter().map(|&x| turned.apply(x))))
        .collect();
    let staying: Vec<[f64; 6]> = motion
        .stationary
        .iter()
        .map(|p| grown(&mut p.points.iter().copied()))
        .collect();
    let (keep_moving, keep_staying) = meeting(&moving, &staying);
    if !keep_moving.contains(&true) {
        return Ok(None);
    }
    let mut kept = keep_moving.iter();
    motion
        .moving
        .retain(|_| kept.next().copied().unwrap_or(false));
    let mut kept = keep_staying.iter();
    motion
        .stationary
        .retain(|_| kept.next().copied().unwrap_or(false));
    let verdict = motion::check_with(&motion, split.sheets().motion(), &Tolerances::FOLD)
        .map_err(|e| internal(format!("the motion check refused the fold's paper: {e}")))?;
    let Some(crossing) = verdict.crossing else {
        return Ok(None);
    };
    let at = crossing.angle.to_degrees() * f64::from(FoldAngle::UNITS_PER_DEGREE);
    if at > f64::from(extent) + 0.5 {
        return Ok(None);
    }
    stop_of(split, plan, &crossing, true)
}

/// How far [`met_at_limit`] grows each polygon's box, in the model frame's
/// units (the sheet's): paper a unit from ℓ moves 1.7e-9 past the limit in
/// half a unit, and the tie of two crossing angles is 1e-12 rad.
const AT_LIMIT_MARGIN: f64 = 1e-4;

/// Which of the boxes `moving` meet one of `staying`, and which of those
/// `staying` meet one of `moving` (`[lo; 3, hi; 3]`, closed): every pair
/// whose boxes meet on all three axes, found by sweeping the staying boxes
/// sorted along the axis they spread most along, not pair by pair (a stack
/// at the face cap has two million pairs).
fn meeting(moving: &[[f64; 6]], staying: &[[f64; 6]]) -> (Vec<bool>, Vec<bool>) {
    let mut keep_moving = vec![false; moving.len()];
    let mut keep_staying = vec![false; staying.len()];
    let spread = |i: usize| {
        let (lo, hi) = staying
            .iter()
            .fold((f64::INFINITY, f64::NEG_INFINITY), |(lo, hi), b| {
                (lo.min(b[i]), hi.max(b[i + 3]))
            });
        hi - lo
    };
    let axis = (0..3)
        .max_by(|&i, &j| spread(i).total_cmp(&spread(j)))
        .unwrap_or(0);
    let mut order: Vec<usize> = (0..staying.len()).collect();
    order.sort_by(|&p, &q| {
        staying[p][axis]
            .total_cmp(&staying[q][axis])
            .then(p.cmp(&q))
    });
    let lows: Vec<f64> = order.iter().map(|&s| staying[s][axis]).collect();
    // The widest staying box along the axis, a little wider: a box that
    // reaches a moving one starts no further back than that from its start.
    let widest = staying
        .iter()
        .map(|b| b[axis + 3] - b[axis])
        .fold(0.0, f64::max);
    let back = widest * (1.0 + 1e-9) + 1e-12;
    let meet = |a: &[f64; 6], b: &[f64; 6]| (0..3).all(|i| a[i] <= b[i + 3] && b[i] <= a[i + 3]);
    for (m, a) in moving.iter().enumerate() {
        let from = lows.partition_point(|&lo| lo < a[axis] - back);
        let to = lows.partition_point(|&lo| lo <= a[axis + 3]);
        for &s in &order[from..to.max(from)] {
            if meet(a, &staying[s]) {
                keep_moving[m] = true;
                keep_staying[s] = true;
            }
        }
    }
    (keep_moving, keep_staying)
}

/// The first crossing as the fold's stop; with `hinges` left out, none when
/// every pair of it is a hinge folding flat on itself ([`Split::hinge_own`]).
fn stop_of(
    split: &Split,
    plan: &Plan<'_, '_>,
    crossing: &Crossing,
    hinges: bool,
) -> Result<Option<Stop>, SpatialRefused> {
    let named = |id: u32| {
        split
            .parent_face(plan.parent, id as usize)
            .ok_or_else(|| internal(format!("the motion check named polygon {id}, no face")))
    };
    if let Some(at_start) = crossing.pairs.iter().find(|p| p.start == Start::AtStart) {
        return Err(internal(format!(
            "faces {} and {} pass through each other as the fold starts",
            named(at_start.moving)?,
            named(at_start.stationary)?
        )));
    }
    let pairs: Vec<CrossingPair> = crossing
        .pairs
        .iter()
        .copied()
        .filter(|p| !(hinges && split.hinge_own(plan, p.moving as usize, p.stationary as usize)))
        .collect();
    let Some(first) = pairs.first() else {
        return if hinges {
            Ok(None)
        } else {
            Err(internal(
                "the motion check stops the fold for no pair".to_string(),
            ))
        };
    };
    let face_on = pairs.iter().all(|p| p.start == Start::FaceOn);
    Ok(Some(Stop {
        detent: detent(crossing.angle, face_on),
        angle: crossing.angle,
        faces: [named(first.moving)?, named(first.stationary)?],
        edge_on: matches!(first.start, Start::EdgeOn | Start::OutOfOrder),
        start: first.start,
    }))
}

fn internal(message: String) -> SpatialRefused {
    SpatialRefusal::Internal { message }.into()
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::state::State;

    /// The plan's "The detent": a face-on stop at exactly 135° is
    /// 1_350_000_000; any other is rounded toward the start and one unit
    /// further back, just past a unit boundary and just short of one alike;
    /// a stop on a unit, to within rounding either side, is on it.
    #[test]
    fn the_detent_rounds_a_face_on_stop_to_the_nearest_unit_and_any_other_back() {
        let unit = (1e-7f64).to_radians();
        let at = |units: f64| units * unit;
        let right = 1_350_000_000.0;
        assert_eq!(detent(0.75 * std::f64::consts::PI, true), 1_350_000_000);
        assert_eq!(detent(at(right + 0.4), true), 1_350_000_000);
        assert_eq!(detent(at(right - 0.4), true), 1_350_000_000);
        assert_eq!(detent(at(right + 0.6), true), 1_350_000_001);
        // Just past a unit boundary: the boundary, then one back.
        assert_eq!(detent(at(right + 0.01), false), 1_349_999_999);
        // Just short of one: the unit before it, then one back.
        assert_eq!(detent(at(right - 0.01), false), 1_349_999_998);
        // On one, give or take rounding: that unit, then one back, whichever
        // side of it the last bits put the stop.
        assert_eq!(detent(0.75 * std::f64::consts::PI, false), 1_349_999_999);
        for off in [-0.5, -1e-4, 1e-4, 0.5] {
            assert_eq!(
                detent(at(right + off * ON_A_UNIT), false),
                1_349_999_999,
                "{off}"
            );
        }
        let pi = std::f64::consts::PI;
        for ulps in [-40i64, 40] {
            let near = f64::from_bits((pi.to_bits() as i64 + ulps) as u64);
            assert_eq!(detent(near, false), 1_799_999_999, "{ulps} ulps");
            assert_eq!(detent(near, true), 1_800_000_000, "{ulps} ulps");
        }
        // At the start, or within a unit of it: no turn is clear.
        assert_eq!(detent(0.0, false), 0);
        assert_eq!(detent(at(0.5), false), 0);
        assert_eq!(detent(at(1.5), false), 0);
        assert_eq!(detent(at(2.5), false), 1);
        assert_eq!(detent(0.0, true), 0);
    }

    /// How a first crossing maps to the fold's stop (plan, "Motion" and "The
    /// detent"). An edge-on start, paper turning in a plane perpendicular to
    /// ℓ that slides onto coplanar paper, is `edge_on_contact`, its detent
    /// rounded toward the start and one unit further back; a face-on one is
    /// `fold_sweeps_through_paper` at the nearest unit; a moment at which one
    /// pair meets face on and another edge on is named by its first pair and
    /// takes the stricter detent; paper already passing through as the turn
    /// starts is a defect of the parent. No fold drawn by the campaigns or by
    /// the searches for paper in a plane through ℓ stops edge on (the 3D fold
    /// reached no carried paper lying with paper that stays in a plane
    /// perpendicular to ℓ), so the mapping is held here, on crossings given
    /// to it over the paper of the square folded in half and then raised on
    /// x = 0.25: two layers, each cut into a moving and a staying piece.
    #[test]
    fn an_edge_on_start_is_edge_on_contact_its_detent_back_from_the_stop() {
        use crate::fold::PlainFold;
        use crate::motion::CrossingPair;
        use crate::pattern::Letter;
        use crate::refusal::Side;
        use crate::sheet::Sheet;
        use crate::view::{Direction, StartSide};
        use oristudio_geometry::Line;

        let x = |c: f64| Line::new([1.0, 0.0], c).unwrap_or_else(|| unreachable!());
        let square =
            State::flat(Sheet::square(), StartSide::Front).unwrap_or_else(|e| panic!("{e}"));
        let halved = square
            .fold(&PlainFold::new(x(0.5), Side::Positive, Direction::Valley))
            .unwrap_or_else(|e| panic!("{e}"))
            .state;
        let turn = Turn::from_degrees(90.0).unwrap_or_else(|| unreachable!());
        let op = super::super::SpatialFold::new(
            [0.1, 0.1],
            x(0.25),
            Side::Negative,
            Letter::Valley,
            turn,
        );
        let parent = Parent::flat(&halved);
        let moves = super::super::moves(&parent, 0, &halved, &op).unwrap_or_else(|e| panic!("{e}"));
        let plan = Plan {
            parent: &parent,
            plane: 0,
            tuck_plane: 0,
            analysis: &moves.analysis,
            moving: &moves.moving,
            on_axis: &moves.on_axis,
            turn: &moves.turn,
            op: &op,
        };
        let split = Split::new(&plan).unwrap_or_else(|e| panic!("{e}"));
        let (moving, staying) = split.polygons(&parent);
        assert_eq!((moving.len(), staying.len()), (2, 2));
        let (m, s, other) = (moving[0].id, staying[0].id, staying[1].id);
        let named = |id: u32| {
            split
                .parent_face(&parent, id as usize)
                .unwrap_or_else(|| unreachable!())
        };
        let faces = [named(m), named(s)];
        // 60° and four tenths of a unit into the turn.
        let angle = (600_000_000.4 / f64::from(FoldAngle::UNITS_PER_DEGREE)).to_radians();
        let pair = |start: Start| CrossingPair {
            moving: m,
            stationary: s,
            start,
        };
        let stop = |pairs: Vec<CrossingPair>| {
            stop_of(&split, &plan, &Crossing { angle, pairs }, false)
                .unwrap_or_else(|e| panic!("{e}"))
                .unwrap_or_else(|| panic!("no stop"))
        };

        let edge_on = stop(vec![pair(Start::EdgeOn)]);
        assert_eq!(
            (edge_on.detent, edge_on.edge_on, edge_on.faces),
            (599_999_999, true, faces)
        );
        assert_eq!(edge_on.refusal(), SpatialRefusal::EdgeOnContact { faces });
        assert_eq!(edge_on.refusal().code(), "edge_on_contact");

        let face_on = stop(vec![pair(Start::FaceOn)]);
        assert_eq!((face_on.detent, face_on.edge_on), (600_000_000, false));
        assert_eq!(
            face_on.refusal(),
            SpatialRefusal::SweepsThroughPaper {
                turn: 600_000_000,
                faces
            }
        );

        for start in [Start::Contact, Start::FromAxis] {
            let other = stop(vec![pair(start)]);
            assert_eq!(
                (other.detent, other.edge_on),
                (599_999_999, false),
                "{start:?}"
            );
        }

        let tied = stop(vec![
            pair(Start::FaceOn),
            CrossingPair {
                moving: m,
                stationary: other,
                start: Start::EdgeOn,
            },
        ]);
        assert_eq!(
            (tied.detent, tied.edge_on, tied.faces),
            (599_999_999, false, faces)
        );

        let at_start = Crossing {
            angle: 0.0,
            pairs: vec![pair(Start::AtStart)],
        };
        let defect = stop_of(&split, &plan, &at_start, false)
            .err()
            .unwrap_or_else(|| panic!("paper passing through at the start made a stop"));
        assert_eq!(defect.code(), "internal");
    }

    /// How the per-sheet starts map to the fold's stop (plan, "Sliding is per
    /// sheet", "The detent"): sheets stacked out of order as the turn starts
    /// are `edge_on_contact` at once, detent 0, so no turn is clear and no
    /// `StopAt` can be offered (`Stop::turn` is none); a slide into a hinge
    /// of paper standing toward it is paper in the way
    /// (`fold_sweeps_through_paper`), one unit back from where the hinge is
    /// first covered. No fold reaches sheets out of order (validity 6 holds a
    /// face across a 0° crease to one side, `tests/spatial_fold_sliding.rs`),
    /// so the mapping is held here, on crossings given to it over a real
    /// split, as for the edge-on start above.
    #[test]
    fn sheets_out_of_order_stop_at_once_and_a_slide_into_a_hinge_is_paper_in_the_way() {
        use crate::fold::PlainFold;
        use crate::motion::CrossingPair;
        use crate::pattern::Letter;
        use crate::refusal::Side;
        use crate::sheet::Sheet;
        use crate::view::{Direction, StartSide};
        use oristudio_geometry::Line;

        let x = |c: f64| Line::new([1.0, 0.0], c).unwrap_or_else(|| unreachable!());
        let square =
            State::flat(Sheet::square(), StartSide::Front).unwrap_or_else(|e| panic!("{e}"));
        let halved = square
            .fold(&PlainFold::new(x(0.5), Side::Positive, Direction::Valley))
            .unwrap_or_else(|e| panic!("{e}"))
            .state;
        let turn = Turn::from_degrees(90.0).unwrap_or_else(|| unreachable!());
        let op = super::super::SpatialFold::new(
            [0.1, 0.1],
            x(0.25),
            Side::Negative,
            Letter::Valley,
            turn,
        );
        let parent = Parent::flat(&halved);
        let moves = super::super::moves(&parent, 0, &halved, &op).unwrap_or_else(|e| panic!("{e}"));
        let plan = Plan {
            parent: &parent,
            plane: 0,
            tuck_plane: 0,
            analysis: &moves.analysis,
            moving: &moves.moving,
            on_axis: &moves.on_axis,
            turn: &moves.turn,
            op: &op,
        };
        let split = Split::new(&plan).unwrap_or_else(|e| panic!("{e}"));
        let (moving, staying) = split.polygons(&parent);
        let (m, s, other) = (moving[0].id, staying[0].id, staying[1].id);
        let named = |id: u32| {
            split
                .parent_face(&parent, id as usize)
                .unwrap_or_else(|| unreachable!())
        };
        let stop = |angle: f64, pairs: Vec<CrossingPair>| {
            stop_of(&split, &plan, &Crossing { angle, pairs }, false)
                .unwrap_or_else(|e| panic!("{e}"))
                .unwrap_or_else(|| panic!("no stop"))
        };
        let pair = |stationary: u32, start: Start| CrossingPair {
            moving: m,
            stationary,
            start,
        };

        let out_of_order = stop(
            0.0,
            vec![pair(s, Start::OutOfOrder), pair(other, Start::OutOfOrder)],
        );
        assert_eq!(
            (out_of_order.detent, out_of_order.edge_on),
            (0, true),
            "{out_of_order:?}"
        );
        assert_eq!(out_of_order.turn(), None);
        assert_eq!(
            out_of_order.refusal(),
            SpatialRefusal::EdgeOnContact {
                faces: [named(m), named(s)]
            }
        );

        // 60° and four tenths of a unit into the turn.
        let angle = (600_000_000.4 / f64::from(FoldAngle::UNITS_PER_DEGREE)).to_radians();
        let wall = stop(angle, vec![pair(other, Start::IntoWall)]);
        assert_eq!((wall.detent, wall.edge_on), (599_999_999, false));
        assert_eq!(
            wall.refusal(),
            SpatialRefusal::SweepsThroughPaper {
                turn: 599_999_999,
                faces: [named(m), named(other)]
            }
        );
        assert_eq!(wall.refusal().code(), "fold_sweeps_through_paper");
    }

    /// A flat parent's fold costs the motion check next to nothing (plan,
    /// "Cost"): every face lies in Π, a plane through ℓ, so every pair is
    /// two planes through the axis, which meet only on it or face on, at the
    /// turn's start and at a half turn, never strictly inside it. The check
    /// prepares each polygon and solves no contact, tests no footprint and no
    /// piece, at a raise, at a full fold, and on four layers.
    #[test]
    fn a_flat_parents_fold_never_reaches_the_narrow_phase() {
        use crate::fold::PlainFold;
        use crate::pattern::Letter;
        use crate::refusal::Side;
        use crate::sheet::Sheet;
        use crate::view::{Direction, StartSide};
        use oristudio_geometry::Line;

        let x = |c: f64| Line::new([1.0, 0.0], c).unwrap_or_else(|| unreachable!());
        let y = |c: f64| Line::new([0.0, 1.0], c).unwrap_or_else(|| unreachable!());
        let square =
            State::flat(Sheet::square(), StartSide::Front).unwrap_or_else(|e| panic!("{e}"));
        let fold = |state: &State, line: Line, side: Side| {
            state
                .fold(&PlainFold::new(line, side, Direction::Valley))
                .unwrap_or_else(|e| panic!("{e}"))
                .state
        };
        let halved = fold(&square, x(0.5), Side::Positive);
        let quartered = fold(&halved, y(0.5), Side::Positive);
        for (case, state, line, degrees) in [
            ("the square raised", &square, x(0.3), 90.0),
            ("the square folded", &square, x(0.3), 180.0),
            ("four layers raised", &quartered, x(0.25), 37.5),
            ("four layers folded", &quartered, x(0.25), 180.0),
        ] {
            let turn = Turn::from_degrees(degrees).unwrap_or_else(|| unreachable!());
            let op = super::super::SpatialFold::new(
                [0.1, 0.1],
                line,
                Side::Negative,
                Letter::Valley,
                turn,
            );
            let parent = Parent::flat(state);
            let moves = super::super::moves(&parent, 0, state, &op)
                .unwrap_or_else(|e| panic!("{case}: {e}"));
            let plan = Plan {
                parent: &parent,
                plane: 0,
                tuck_plane: 0,
                analysis: &moves.analysis,
                moving: &moves.moving,
                on_axis: &moves.on_axis,
                turn: &moves.turn,
                op: &op,
            };
            let split = Split::new(&plan).unwrap_or_else(|e| panic!("{case}: {e}"));
            let extent = split
                .room(Way::Forward)
                .unwrap_or_else(|e| panic!("{case}: {e}"));
            let verdict = verdict(&split, &plan, Way::Forward, extent)
                .unwrap_or_else(|e| panic!("{case}: {e}"))
                .unwrap_or_else(|| panic!("{case}: no room"));
            let stats = verdict.stats;
            assert_eq!(verdict.crossing, None, "{case}");
            assert!(
                stats.moving > 0 && stats.stationary > 0,
                "{case}: {stats:?}"
            );
            assert_eq!(stats.axial_pairs, stats.pairs, "{case}: {stats:?}");
            assert_eq!(
                (
                    stats.narrow,
                    stats.roots,
                    stats.static_tests,
                    stats.footprint_tests
                ),
                (0, 0, 0, 0),
                "{case}: {stats:?}"
            );
        }
    }
}
