//! Phase 0 engine spike, part 1 (`implementation-plans/fold-3d-folds.md`):
//! exit criteria 1, 2 and Edit's half of 4. Spike only — reference, never
//! merged. Every test is ignored; run them with
//! `cargo test -p oristudio-fold --features spike3d --release --test spike3d -- --ignored --nocapture`.
//!
//! The campaign is `campaign_digest`'s (`tests/random.rs`): seeds 2..6, 400
//! sequences each, 12 steps, at most 160 faces. `SPIKE_SEQUENCES` limits the
//! sequences per seed for a quicker run.

#![cfg(feature = "spike3d")]

use std::collections::BTreeMap;

use oristudio_fold::random::{Op, Outcome, Rng, Sequence};
use oristudio_fold::spike3d::angle::{self, FULL};
use oristudio_fold::spike3d::geom::{add, cross, dot, sub, unit};
use oristudio_fold::spike3d::{
    Fold3d, Landed3d, Made, Pose, Refusal3d, Report3d, SpatialState, judge_flat,
};
use oristudio_fold::{
    ClosurePolicy, Direction, Letter, Placement, PlainFold, Seed, Sheet, Side, StartSide, State,
    StateParts,
};
use oristudio_geometry::{Line, convex};

type Point = [f64; 2];

fn sequences_per_seed() -> u64 {
    std::env::var("SPIKE_SEQUENCES")
        .ok()
        .and_then(|s| s.parse().ok())
        .unwrap_or(400)
}

/// Every step of the digest campaign, in order.
fn campaign(mut each: impl FnMut(u64, u64, &oristudio_fold::random::Step)) {
    for seed in 2..6u64 {
        for sequence in 0..sequences_per_seed() {
            let named = seed.wrapping_mul(0x2545_f491_4f6c_dd1d) ^ sequence;
            let drawn = Sequence::new(named, 12, 160).unwrap_or_else(|e| panic!("{e}"));
            for step in drawn {
                each(seed, sequence, &step);
            }
        }
    }
}

/// Parts with the step count replaced: a 3D path that takes two steps
/// where the flat one takes one lands one step later.
fn at_step(parts: &StateParts, step: u32) -> StateParts {
    let mut parts = parts.clone();
    parts.step = step;
    parts
}

#[derive(Default, Debug)]
struct EditTally {
    judged: usize,
    refused: BTreeMap<&'static str, usize>,
    worst_prediction: f64,
    worst_placement: f64,
    worst_hinge_degrees: f64,
    crossings: usize,
    unordered: usize,
    census_missing: usize,
    census_extra: usize,
    states_with_census_mismatch: usize,
    states_with_interleavings: usize,
}

impl EditTally {
    /// Edit's half of exit criterion 4 on one flat result.
    fn judge(&mut self, state: &State, predicted: &[Pose]) {
        match judge_flat(state) {
            Ok(judged) => {
                self.judged += 1;
                let parts = state.parts();
                for (f, face) in parts.faces.iter().enumerate() {
                    let points = face.ring.iter().map(|v| parts.vertices[v.0 as usize]);
                    self.worst_prediction = self
                        .worst_prediction
                        .max(predicted[f].distance_on(&judged.judgement.poses[f], points));
                }
                self.worst_placement = self.worst_placement.max(judged.placement_residual);
                self.worst_hinge_degrees = self
                    .worst_hinge_degrees
                    .max(judged.judgement.hinge_error_degrees);
                self.crossings += judged.crossings;
                self.unordered += judged.unordered;
                self.census_missing += judged.census_missing;
                self.census_extra += judged.census_extra;
                if judged.census_missing + judged.census_extra > 0 {
                    self.states_with_census_mismatch += 1;
                }
                if judged.crossings + judged.unordered > 0 {
                    self.states_with_interleavings += 1;
                }
            }
            Err(refusal) => *self.refused.entry(refusal.code()).or_default() += 1,
        }
    }
}

/// Exit criterion 1: every plain Valley or Mountain fold of the campaign,
/// through the 3D path at θ = 180°, gives the flat kernel's parts bit for
/// bit (and its report), or refuses where it refuses. Edit's half of
/// criterion 4 runs on every flat result.
#[test]
#[ignore = "spike: a campaign; run with --features spike3d --release --ignored"]
fn exit1_every_campaign_fold_at_180_is_the_flat_kernels() {
    let mut steps = 0usize;
    let mut skipped = 0usize;
    let mut compared = 0usize;
    let mut landed_equal = 0usize;
    let mut both_refused = 0usize;
    let mut refused_same_code = 0usize;
    let mut mismatches: Vec<String> = Vec::new();
    let mut refusal_codes: BTreeMap<(String, String), usize> = BTreeMap::new();
    let mut edit = EditTally::default();
    let started = std::time::Instant::now();
    campaign(|seed, sequence, step| {
        steps += 1;
        let Op::Fold(op) = &step.op else {
            skipped += 1;
            return;
        };
        compared += 1;
        let spatial = SpatialState::from_flat(&step.parent);
        let Some(op3) = Fold3d::from_plain(&step.parent, op, FULL as u32) else {
            mismatches.push(format!("seed {seed} sequence {sequence}: no 3D op"));
            return;
        };
        let result = spatial.fold3d(&op3);
        match (&step.outcome, result) {
            (
                Outcome::Landed(folded),
                Ok(Landed3d {
                    made: Made::Flat(state),
                    report,
                }),
            ) => {
                let same_parts = folded.state.parts() == state.parts()
                    && format!("{:?}", folded.state.parts()) == format!("{:?}", state.parts());
                let same_report = folded.report == report.report;
                if same_parts && same_report {
                    landed_equal += 1;
                } else {
                    mismatches.push(format!(
                        "seed {seed} sequence {sequence} step {}: parts {} report {}",
                        step.parent.step() + 1,
                        if same_parts { "equal" } else { "DIFFER" },
                        if same_report { "equal" } else { "DIFFER" },
                    ));
                }
                edit.judge(&state, &report.predicted);
            }
            (Outcome::Refused(refused), Err(refusal)) => {
                both_refused += 1;
                let (flat, ours) = (
                    refused.refusal.code().to_string(),
                    refusal.code().to_string(),
                );
                if flat == ours {
                    refused_same_code += 1;
                } else {
                    *refusal_codes.entry((flat, ours)).or_default() += 1;
                }
            }
            (Outcome::Landed(_), Err(refusal)) => mismatches.push(format!(
                "seed {seed} sequence {sequence} step {}: flat landed, 3D refused {refusal}",
                step.parent.step() + 1
            )),
            (Outcome::Refused(refused), Ok(_)) => mismatches.push(format!(
                "seed {seed} sequence {sequence} step {}: flat refused {}, 3D landed",
                step.parent.step() + 1,
                refused.refusal.code()
            )),
            (
                Outcome::Landed(_),
                Ok(Landed3d {
                    made: Made::Spatial(_),
                    ..
                }),
            ) => mismatches.push(format!(
                "seed {seed} sequence {sequence} step {}: 3D landed open",
                step.parent.step() + 1
            )),
            (Outcome::Viewed(_), _) => skipped += 1,
        }
    });
    eprintln!(
        "exit 1: {steps} steps, {compared} plain folds compared, {skipped} skipped (precrease, turn over, rotate); \
         {landed_equal} landed bit for bit, {both_refused} refused by both ({refused_same_code} with the same code); \
         {} mismatches; {:.1}s",
        mismatches.len(),
        started.elapsed().as_secs_f64()
    );
    for m in mismatches.iter().take(40) {
        eprintln!("  mismatch: {m}");
    }
    for ((flat, ours), n) in &refusal_codes {
        eprintln!("  refused as {flat} by the flat kernel, {ours} by the 3D path: {n}");
    }
    eprintln!(
        "exit 4 (Edit's half) on the {} flat results: refused {:?}; worst prediction vs Edit {:e}; \
         worst Edit vs the flat isometries {:e}; worst hinge {:e}°; \
         interleavings {} crossings + {} unordered on {} states; census {} missing + {} extra on {} states",
        edit.judged,
        edit.refused,
        edit.worst_prediction,
        edit.worst_placement,
        edit.worst_hinge_degrees,
        edit.crossings,
        edit.unordered,
        edit.states_with_interleavings,
        edit.census_missing,
        edit.census_extra,
        edit.states_with_census_mismatch,
    );
    assert!(mismatches.is_empty(), "{} mismatches", mismatches.len());
}

/// The fold along a raised state's hinge: Π is the moved paper's plane,
/// the line the turn's axis, the side the moved paper's; `same_sense`
/// continues the turn, otherwise it reverses it.
fn hinge_op(
    raised: &SpatialState,
    report: &Report3d,
    turn: u32,
    same_sense: bool,
) -> Option<Fold3d> {
    let parts = raised.parts();
    let mover = *report.report.moving_faces.first()?;
    let f = raised.face_position(mover)?;
    let ring: Vec<Point> = parts.faces[f]
        .ring
        .iter()
        .map(|v| parts.vertices[v.0 as usize])
        .collect();
    let on = convex::centroid(&ring)?;
    let view = raised.view_of(mover)?;
    let frame = view.frame;
    let a = frame.to_2d(report.pivot);
    let b = frame.to_2d(add(report.pivot, report.axis));
    let line = Line::from_points(a, b)?;
    let at = frame.to_2d(raised.image_of(on)?);
    let side = Side::of_point(&line, at)?;
    let n = match side {
        Side::Positive => line.n,
        Side::Negative => [-line.n[0], -line.n[1]],
    };
    let foot = [line.n[0] * line.d, line.n[1] * line.d];
    let out = unit(sub(
        frame.to_3d([foot[0] + n[0], foot[1] + n[1]]),
        frame.to_3d(foot),
    ))?;
    let toward_continues = dot(cross(out, frame.up), report.axis) > 0.0;
    let toward_up = toward_continues == same_sense;
    let letter = if toward_up == view.front_up(f) {
        Letter::Valley
    } else {
        Letter::Mountain
    };
    Some(Fold3d {
        on,
        line,
        side,
        letter,
        seed: Seed::All,
        placement: Placement::OnTop,
        closure: ClosurePolicy::Include,
        turn,
        up: None,
    })
}

#[derive(Default, Debug)]
struct RoundTrips {
    folds: usize,
    raised: usize,
    raise_refused: BTreeMap<String, usize>,
    raise_flat: usize,
    finished_equal: usize,
    finish_differ: usize,
    finish_refused: BTreeMap<String, usize>,
    returned_equal: usize,
    return_differ: usize,
    return_refused: BTreeMap<String, usize>,
    no_precrease: usize,
    worst_raise_prediction: f64,
    /// Over the raised states: the worst stored angle against Edit's
    /// placement, the most faces and the most planes.
    worst_raise_hinge: f64,
    most_faces: usize,
    most_planes: usize,
    examples: Vec<String>,
}

/// Exit criterion 2: raise to 15°, 90°, 165° and a random angle, then
/// finish to 180° (the flat fold's parts, bit for bit, at the step after),
/// or return (the precrease's parts). Every raised state is a `SpatialState`
/// that passed Edit's gate, its census and the chord check (criterion 4).
#[test]
#[ignore = "spike: a campaign; run with --features spike3d --release --ignored"]
fn exit2_raise_then_finish_or_return() {
    let mut tally = RoundTrips::default();
    let mut rng = Rng::new(0x3d_f01d);
    let mut edit = EditTally::default();
    let started = std::time::Instant::now();
    campaign(|seed, sequence, step| {
        let (Op::Fold(op), Outcome::Landed(folded)) = (&step.op, &step.outcome) else {
            return;
        };
        tally.folds += 1;
        let precrease = step.parent.precrease(op).ok();
        if precrease.is_none() {
            tally.no_precrease += 1;
        }
        let random = angle::units(1.0 + 178.0 * rng.next_f64());
        let spatial = SpatialState::from_flat(&step.parent);
        for degrees in [
            angle::units(15.0),
            angle::units(90.0),
            angle::units(165.0),
            random,
        ] {
            let at = |what: &str| {
                format!(
                    "seed {seed} sequence {sequence} step {} at {}°: {what}",
                    step.parent.step() + 1,
                    angle::degrees(degrees)
                )
            };
            let Some(op3) = Fold3d::from_plain(&step.parent, op, degrees as u32) else {
                continue;
            };
            let raised = match spatial.fold3d(&op3) {
                Ok(Landed3d {
                    made: Made::Spatial(raised),
                    report,
                }) => {
                    tally.raised += 1;
                    tally.worst_raise_prediction =
                        tally.worst_raise_prediction.max(report.prediction_residual);
                    let derived = raised.derived();
                    if let Some(judgement) = &derived.judgement {
                        tally.worst_raise_hinge =
                            tally.worst_raise_hinge.max(judgement.hinge_error_degrees);
                    }
                    tally.most_faces = tally.most_faces.max(raised.parts().faces.len());
                    tally.most_planes = tally.most_planes.max(derived.views.len());
                    (raised, report)
                }
                Ok(_) => {
                    tally.raise_flat += 1;
                    continue;
                }
                Err(refusal) => {
                    if let Refusal3d::OrderShape { missing, .. } = &refusal {
                        // Only ever pairs Edit's census does not count.
                        assert!(missing.is_empty(), "{}", at(&format!("{refusal}")));
                    }
                    *tally
                        .raise_refused
                        .entry(refusal.code().to_string())
                        .or_default() += 1;
                    if tally.examples.len() < 30 {
                        tally.examples.push(at(&format!("raise refused {refusal}")));
                    }
                    continue;
                }
            };
            let (raised, report) = raised;
            let rest = (FULL - degrees) as u32;
            // Finish to 180°.
            match hinge_op(&raised, &report, rest, true).map(|op| raised.fold3d(&op)) {
                Some(Ok(Landed3d {
                    made: Made::Flat(state),
                    report: finish,
                })) => {
                    let want = at_step(folded.state.parts(), state.step());
                    if *state.parts() == want
                        && format!("{:?}", state.parts()) == format!("{want:?}")
                    {
                        tally.finished_equal += 1;
                    } else {
                        tally.finish_differ += 1;
                        if tally.examples.len() < 30 {
                            tally.examples.push(at("finish differs from the flat fold"));
                        }
                    }
                    edit.judge(&state, &finish.predicted);
                }
                Some(Ok(_)) => {
                    *tally
                        .finish_refused
                        .entry("landed_open".into())
                        .or_default() += 1;
                }
                Some(Err(refusal)) => {
                    *tally
                        .finish_refused
                        .entry(refusal.code().to_string())
                        .or_default() += 1;
                    if tally.examples.len() < 30 {
                        tally
                            .examples
                            .push(at(&format!("finish refused {refusal}")));
                    }
                }
                None => *tally.finish_refused.entry("no_op".into()).or_default() += 1,
            }
            // Return to 0°.
            let Some(precrease) = &precrease else {
                continue;
            };
            match hinge_op(&raised, &report, degrees as u32, false).map(|op| raised.fold3d(&op)) {
                Some(Ok(Landed3d {
                    made: Made::Flat(state),
                    report: back,
                })) => {
                    let want = at_step(precrease.state.parts(), state.step());
                    if *state.parts() == want
                        && format!("{:?}", state.parts()) == format!("{want:?}")
                    {
                        tally.returned_equal += 1;
                    } else {
                        tally.return_differ += 1;
                        if tally.examples.len() < 30 {
                            tally.examples.push(at("return differs from the precrease"));
                        }
                    }
                    edit.judge(&state, &back.predicted);
                }
                Some(Ok(_)) => {
                    *tally
                        .return_refused
                        .entry("landed_open".into())
                        .or_default() += 1;
                }
                Some(Err(refusal)) => {
                    *tally
                        .return_refused
                        .entry(refusal.code().to_string())
                        .or_default() += 1;
                    if tally.examples.len() < 30 {
                        tally
                            .examples
                            .push(at(&format!("return refused {refusal}")));
                    }
                }
                None => *tally.return_refused.entry("no_op".into()).or_default() += 1,
            }
        }
    });
    eprintln!(
        "exit 2: {} landed plain folds x 4 angles; raised {} (refused {:?}, flat {}); \
         finish equal {} differ {} refused {:?}; return equal {} differ {} refused {:?}; \
         {} folds with no precrease; {:.1}s",
        tally.folds,
        tally.raised,
        tally.raise_refused,
        tally.raise_flat,
        tally.finished_equal,
        tally.finish_differ,
        tally.finish_refused,
        tally.returned_equal,
        tally.return_differ,
        tally.return_refused,
        tally.no_precrease,
        started.elapsed().as_secs_f64(),
    );
    eprintln!(
        "raised states: worst hinge vs Edit's placement {:e}°, up to {} faces, up to {} planes",
        tally.worst_raise_hinge, tally.most_faces, tally.most_planes,
    );
    eprintln!(
        "exit 4 (Edit's half): worst raise prediction vs Edit {:e}; worst finish/return prediction vs Edit {:e}; \
         flat results judged {} refused {:?}, interleavings {} + {} on {} states, census {} + {} on {} states, worst hinge {:e}°",
        tally.worst_raise_prediction,
        edit.worst_prediction,
        edit.judged,
        edit.refused,
        edit.crossings,
        edit.unordered,
        edit.states_with_interleavings,
        edit.census_missing,
        edit.census_extra,
        edit.states_with_census_mismatch,
        edit.worst_hinge_degrees,
    );
    for e in &tally.examples {
        eprintln!("  {e}");
    }
    // The criterion: every raise that is admitted finishes and returns to
    // the flat kernel's parts.
    assert_eq!(tally.finish_differ + tally.return_differ, 0);
    assert!(tally.finish_refused.is_empty() && tally.return_refused.is_empty());
    // The one refusal of a raise the spike makes on this campaign is the
    // plan's validity 5 on a sliver pair: Fold's flat order holds pairs
    // (penetration above Fold's 1e-6) that Edit's census counts as touching
    // (area under its 1e-9 of the span squared), so no order can pass both
    // validity 5 and validity 6. Reported to the owner; see
    // `census_disagreements_on_flat_states`.
    assert!(
        tally.raise_refused.keys().all(|code| code == "order_shape"),
        "{:?}",
        tally.raise_refused
    );
}

fn square() -> State {
    State::flat(Sheet::square(), StartSide::Front).unwrap_or_else(|e| panic!("{e}"))
}

fn x_eq(c: f64) -> Line {
    Line::new([1.0, 0.0], c).unwrap_or_else(|| unreachable!())
}

/// The square with its right half raised by `degrees`, valley.
fn raised_right_half(degrees: f64) -> (SpatialState, Report3d) {
    let flat = square();
    let op = PlainFold::new(x_eq(0.5), Side::Positive, Direction::Valley);
    let op3 = Fold3d::from_plain(&flat, &op, angle::units(degrees) as u32)
        .unwrap_or_else(|| unreachable!());
    match SpatialState::from_flat(&flat).fold3d(&op3) {
        Ok(Landed3d {
            made: Made::Spatial(state),
            report,
        }) => (state, report),
        Ok(_) => panic!("landed flat"),
        Err(e) => panic!("{e}"),
    }
}

/// The smallest case by hand: a valley of the right half to 90° stands it
/// up toward the viewer, hinged on x = 0.5, its crease open at 90°.
#[test]
#[ignore = "spike"]
fn a_half_raised_to_90_stands_up_toward_the_viewer() {
    let (state, report) = raised_right_half(90.0);
    let parts = state.parts();
    assert_eq!(parts.faces.len(), 2);
    assert_eq!(
        parts.open.values().copied().collect::<Vec<_>>(),
        [900_000_000]
    );
    let corner = state.image_of([0.9, 0.1]).unwrap_or_else(|| unreachable!());
    assert!(
        (corner[0] - 0.5).abs() < 1e-12 && (corner[2] - 0.4).abs() < 1e-12,
        "{corner:?}"
    );
    assert!(report.prediction_residual < 1e-12);
    assert_eq!(state.derived().views.len(), 2);
    // Turned on to 180°: the flat valley fold.
    let finish = hinge_op(&state, &report, angle::units(90.0) as u32, true)
        .unwrap_or_else(|| unreachable!());
    let Ok(Landed3d {
        made: Made::Flat(flat),
        ..
    }) = state.fold3d(&finish)
    else {
        panic!("did not land flat");
    };
    let direct = square()
        .fold(&PlainFold::new(
            x_eq(0.5),
            Side::Positive,
            Direction::Valley,
        ))
        .unwrap_or_else(|e| panic!("{e}"));
    assert_eq!(*flat.parts(), at_step(direct.state.parts(), 2));
}

/// The first mockup's mistake: a line across a standing flap joined to the
/// base along its whole hinge is refused, naming the hinge.
#[test]
#[ignore = "spike"]
fn a_line_across_a_standing_flap_is_held_by_its_hinge() {
    let (state, report) = raised_right_half(90.0);
    let parts = state.parts();
    let hinge = parts
        .creases
        .iter()
        .find(|c| parts.open.contains_key(&c.id))
        .map(|c| c.id)
        .unwrap_or_else(|| unreachable!());
    let mover = report.report.moving_faces[0];
    let view = state.view_of(mover).unwrap_or_else(|| unreachable!());
    // y = 0.5 on the flap, read in its plane.
    let a = view
        .frame
        .to_2d(state.image_of([0.6, 0.5]).unwrap_or_else(|| unreachable!()));
    let b = view
        .frame
        .to_2d(state.image_of([0.9, 0.5]).unwrap_or_else(|| unreachable!()));
    let line = Line::from_points(a, b).unwrap_or_else(|| unreachable!());
    let top = view
        .frame
        .to_2d(state.image_of([0.7, 0.8]).unwrap_or_else(|| unreachable!()));
    let op = Fold3d {
        on: [0.7, 0.8],
        line,
        side: Side::of_point(&line, top).unwrap_or_else(|| unreachable!()),
        letter: Letter::Valley,
        seed: Seed::All,
        placement: Placement::OnTop,
        closure: ClosurePolicy::Include,
        turn: angle::units(90.0) as u32,
        up: None,
    };
    match state.fold3d(&op) {
        Err(Refusal3d::PaperHeld { edge }) => assert_eq!(edge, hinge),
        other => panic!("{other:?}"),
    }
}

/// Where Edit's census and Fold's flat order disagree on a flat state: the
/// pairs, with Fold's penetration and their overlap's area (in sheet units,
/// where Edit's bar is 1e-9 of the span squared, the span being 1).
#[test]
#[ignore = "spike: a campaign"]
fn census_disagreements_on_flat_states() {
    let mut states = 0usize;
    let mut disagreeing = 0usize;
    let mut worst_extra_area: f64 = 0.0;
    let mut least_extra_penetration = f64::INFINITY;
    let mut printed = 0usize;
    campaign(|seed, sequence, step| {
        let Outcome::Landed(folded) = &step.outcome else {
            return;
        };
        let state = &folded.state;
        let Ok(judged) = judge_flat(state) else {
            return;
        };
        states += 1;
        if judged.census_extra_pairs.is_empty() && judged.census_missing_pairs.is_empty() {
            return;
        }
        disagreeing += 1;
        for (kind, pairs) in [
            (
                "in Fold's order, not Edit's census",
                &judged.census_extra_pairs,
            ),
            (
                "in Edit's census, not Fold's order",
                &judged.census_missing_pairs,
            ),
        ] {
            for &(f, g) in pairs {
                let (Some(p), Some(q)) = (state.face_image(f), state.face_image(g)) else {
                    continue;
                };
                let penetration = convex::penetration(p, q);
                let area = convex::signed_area(&convex::clip(p, q)).abs();
                if kind.starts_with("in Fold") {
                    worst_extra_area = worst_extra_area.max(area);
                    least_extra_penetration = least_extra_penetration.min(penetration);
                }
                if printed < 12 {
                    printed += 1;
                    eprintln!(
                        "  seed {seed} sequence {sequence} step {}: {f}-{g} {kind}: penetration {penetration:e}, area {area:e}, widths {:e} {:e}",
                        state.step(),
                        convex::width(p),
                        convex::width(q)
                    );
                }
            }
        }
    });
    eprintln!(
        "{states} landed flat states judged; {disagreeing} with a census disagreement; \
         pairs only in Fold's order: largest overlap area {worst_extra_area:e}, least penetration {least_extra_penetration:e}"
    );
}

/// D5: folding the rest of the sheet up flat against a flap standing at
/// 90° leaves the flap where it stood; its plane becomes the table.
#[test]
#[ignore = "spike"]
fn the_paper_that_stayed_keeps_its_place_when_the_model_lies_flat_again() {
    let (state, report) = raised_right_half(90.0);
    let stays = report.report.moving_faces[0];
    let flap_before = state.pose(stays).unwrap_or_else(|| unreachable!());
    // The left half, up about x = 0.5 to meet the flap: Π is the table.
    let op = Fold3d {
        on: [0.25, 0.5],
        line: x_eq(0.5),
        side: Side::Negative,
        letter: Letter::Valley,
        seed: Seed::All,
        placement: Placement::OnTop,
        closure: ClosurePolicy::Include,
        turn: angle::units(90.0) as u32,
        up: Some(oristudio_fold::spike3d::UpSide::Front),
    };
    let landed = state.fold3d(&op).unwrap_or_else(|e| panic!("{e}"));
    let Made::Flat(flat) = &landed.made else {
        panic!("landed open");
    };
    // Two faces, folded together along the hinge, valley.
    assert_eq!(flat.faces().len(), 2);
    let hinge = flat
        .creases()
        .iter()
        .find(|c| c.kind.is_folded())
        .unwrap_or_else(|| unreachable!());
    assert_eq!(
        hinge.kind,
        oristudio_fold::CreaseKind::Folded(Letter::Valley)
    );
    // The flap kept its place: the prediction is its old pose, and the
    // landed state's root is the flap.
    assert_eq!(flat.root(), stays);
    let f = flat
        .parts()
        .faces
        .iter()
        .position(|x| x.id == stays)
        .unwrap_or(0);
    assert!(landed.report.predicted[f].distance_on(&flap_before, [[0.6, 0.2], [0.9, 0.9]]) < 1e-12);
    assert!(
        landed.report.prediction_residual < 1e-9,
        "{}",
        landed.report.prediction_residual
    );
    // The reference face's front faces up in the re-based frame.
    let left = flat.face_at([0.25, 0.5]).unwrap_or_else(|| unreachable!());
    assert_eq!(flat.front_up(left), Some(true));
    // And Edit's gate admits it.
    judge_flat(flat).unwrap_or_else(|e| panic!("{e}"));
}

/// D2: folding the left half over toward the right half standing at 90°
/// on the same hinge stops where it meets it: 135° is refused at 90°, and
/// 90° lands against it.
#[test]
#[ignore = "spike"]
fn a_fold_toward_a_flap_standing_on_its_line_stops_at_the_flap() {
    let (state, _) = raised_right_half(90.0);
    let op = |degrees: f64| Fold3d {
        on: [0.25, 0.5],
        line: x_eq(0.5),
        side: Side::Negative,
        letter: Letter::Valley,
        seed: Seed::All,
        placement: Placement::OnTop,
        closure: ClosurePolicy::Include,
        turn: angle::units(degrees) as u32,
        up: Some(oristudio_fold::spike3d::UpSide::Front),
    };
    match state.fold3d(&op(135.0)) {
        Err(Refusal3d::SweepsThroughPaper { angle: at, faces }) => {
            assert_eq!(i64::from(at), angle::units(90.0));
            assert_eq!(faces.len(), 2);
        }
        other => panic!("{other:?}"),
    }
    assert!(state.fold3d(&op(90.0)).is_ok());
    assert!(state.fold3d(&op(60.0)).is_ok());
}

/// Why the gate's crease pattern spells a flat crease as a coloured crease
/// at 0° rather than `fold_cp_to_model`'s unassigned line: Edit's 3D fold
/// folds folding colours only (`session.rs`, `selected_folding_segments`),
/// so with the unassigned spelling Edit traces fewer faces than Fold has on
/// every state with a precrease, and the face map cannot be one to one.
#[test]
#[ignore = "spike: a campaign"]
fn an_unassigned_flat_crease_merges_faces_in_edits_fold() {
    let (mut with_flat, mut merged, mut admitted) = (0usize, 0usize, 0usize);
    campaign(|_, _, step| {
        let Outcome::Landed(folded) = &step.outcome else {
            return;
        };
        let state = &folded.state;
        if !state
            .creases()
            .iter()
            .any(|c| matches!(c.kind, oristudio_fold::CreaseKind::Flat(_)))
        {
            return;
        }
        with_flat += 1;
        let segments: Vec<_> = oristudio_fold::kernel::fold_cp_to_model(state)
            .line_segments
            .into_iter()
            .filter(|s| s.color.is_folding_line())
            .collect();
        let Ok(admission) = oristudio_cp::folding3d::admit(&segments, 1) else {
            return;
        };
        admitted += 1;
        if admission.placement.rings.len() < state.faces().len() {
            merged += 1;
        }
    });
    eprintln!(
        "{with_flat} landed states with a flat crease; {admitted} admitted with flat creases as \
         unassigned lines; {merged} of them with fewer faces in Edit than in Fold"
    );
}

/// One campaign fold raised, for debugging: `SPIKE_CASE=seed,sequence,step,degrees`.
#[test]
#[ignore = "spike: debugging"]
fn debug_one_raise() {
    let Some(case) = std::env::var("SPIKE_CASE").ok() else {
        return;
    };
    let v: Vec<f64> = case.split(',').filter_map(|s| s.parse().ok()).collect();
    let (seed, sequence, at, degrees) = (v[0] as u64, v[1] as u64, v[2] as u32, v[3]);
    let named = seed.wrapping_mul(0x2545_f491_4f6c_dd1d) ^ sequence;
    for step in Sequence::new(named, 12, 160).unwrap_or_else(|e| panic!("{e}")) {
        if step.parent.step() + 1 != at {
            continue;
        }
        let Op::Fold(op) = &step.op else { continue };
        eprintln!("op {op:?}");
        eprintln!("parent order {:?}", step.parent.order());
        for f in step.parent.faces() {
            eprintln!(
                "parent face {} ring {:?} image {:?}",
                f.id,
                f.ring,
                step.parent.face_image(f.id)
            );
        }
        let op3 = Fold3d::from_plain(&step.parent, op, angle::units(degrees) as u32)
            .unwrap_or_else(|| unreachable!());
        match SpatialState::from_flat(&step.parent).fold3d(&op3) {
            Ok(landed) => eprintln!("landed {:?}", landed.report.report),
            Err(e) => eprintln!("refused {e}"),
        }
        break;
    }
}

/// Drag-along: folding the base of a standing flap carries the flap, which
/// is joined to the moving paper off the fold line.
#[test]
#[ignore = "spike"]
fn folding_a_flaps_base_carries_the_flap() {
    let flat = square();
    let quarter = PlainFold::new(x_eq(0.75), Side::Positive, Direction::Valley);
    let op = Fold3d::from_plain(&flat, &quarter, angle::units(90.0) as u32)
        .unwrap_or_else(|| unreachable!());
    let Ok(Landed3d {
        made: Made::Spatial(standing),
        ..
    }) = SpatialState::from_flat(&flat).fold3d(&op)
    else {
        panic!("the quarter did not stand");
    };
    let flap = standing
        .face_at([0.9, 0.5])
        .unwrap_or_else(|| unreachable!());
    let base = Fold3d {
        on: [0.25, 0.5],
        line: x_eq(0.5),
        side: Side::Positive,
        letter: Letter::Valley,
        seed: Seed::All,
        placement: Placement::OnTop,
        closure: ClosurePolicy::Include,
        turn: angle::units(90.0) as u32,
        up: None,
    };
    let landed = standing.fold3d(&base).unwrap_or_else(|e| panic!("{e}"));
    assert_eq!(landed.report.carried, vec![flap]);
    let Made::Spatial(state) = &landed.made else {
        panic!("landed flat");
    };
    assert_eq!(state.parts().open.len(), 2);
    assert!(state.parts().open.values().all(|&m| m == 900_000_000));
    // The flap now lies flat over the table at z = 0.25.
    let corner = state
        .image_of([0.99, 0.01])
        .unwrap_or_else(|| unreachable!());
    assert!(
        (corner[0] - 0.26).abs() < 1e-12 && (corner[2] - 0.25).abs() < 1e-12,
        "{corner:?}"
    );
    assert!(landed.report.prediction_residual < 1e-9);
}

/// A flat state's table view is its flat geometry, to the bit.
#[test]
#[ignore = "spike: a campaign"]
fn a_flat_states_table_view_is_its_geometry() {
    let mut states = 0;
    campaign(|_, _, step| {
        let state = &step.parent;
        let spatial = SpatialState::from_flat(state);
        let view = &spatial.derived().views[0];
        for f in 0..state.faces().len() {
            let id = state.faces()[f].id;
            assert_eq!(Some(view.isometries[f]), state.isometry(id));
            assert_eq!(Some(view.images[f].as_slice()), state.face_image(id));
        }
        for (v, image) in view.vertex_images.iter().enumerate() {
            assert_eq!(
                *image,
                state.vertex_image(oristudio_fold::VertexId(v as u32))
            );
        }
        assert_eq!(view.order, *state.order());
        states += 1;
    });
    eprintln!("{states} states");
}
