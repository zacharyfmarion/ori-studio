//! Phase 0 engine spike (`implementation-plans/fold-3d-folds.md`): exit
//! criteria 1 to 4. Spike only — reference, never merged. Every test is
//! ignored; run them with
//! `cargo test -p oristudio-fold --features spike3d --release --test spike3d -- --ignored --nocapture`.
//!
//! - Part 1: exit criteria 1, 2 and Edit's half of 4.
//! - Part 2: the named cases of criterion 3 (`exit3_*`, each asserting the
//!   plan's verdict), the thick-layer half of criterion 4 (`exit4_*`, the
//!   oracle in `src/spike3d/thick.rs`), and 3D folds on 3D parents.
//!
//! The campaign is `campaign_digest`'s (`tests/random.rs`): seeds 2..6, 400
//! sequences each, 12 steps, at most 160 faces. `SPIKE_SEQUENCES` limits the
//! sequences per seed for a quicker run.

#![cfg(feature = "spike3d")]

use std::collections::BTreeMap;

use oristudio_fold::random::{Op, Outcome, Rng, Sequence};
use oristudio_fold::spike3d::angle::{self, FULL};
use oristudio_fold::spike3d::geom::{Vec3, add, cross, dot, scale, sub, unit};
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
    /// Validity 8b: states where Fold's order breaks a seed of Edit's
    /// forward constraints, leaves one unordered, or Edit finds a crossing.
    forward_seeds: usize,
    states_forward_broken: usize,
    forward_examples: Vec<String>,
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
                self.forward_seeds += judged.forward.seeds;
                if !judged.forward.is_clean() {
                    self.states_forward_broken += 1;
                    if self.forward_examples.len() < 5 {
                        self.forward_examples.push(format!(
                            "step {}: {:?}",
                            state.step(),
                            judged.forward
                        ));
                    }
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
    eprintln!(
        "validity 8b (Edit's forward constraints) on the same: {} seeds held against Fold's order; {} states broken {:?}",
        edit.forward_seeds, edit.states_forward_broken, edit.forward_examples
    );
    assert!(mismatches.is_empty(), "{} mismatches", mismatches.len());
    assert_eq!(edit.states_forward_broken, 0);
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
    // Exit 4's thick-layer half on every state this makes, and on the
    // raises the spike refuses.
    let mut thick_raised = OracleTally::default();
    let mut thick_raised_hinge_strip = 0usize;
    let mut raised_unexplained: Vec<String> = Vec::new();
    let mut thick_refused = OracleTally::default();
    let mut thick_flat = OracleTally::default();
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
                    let realised = raised.thick();
                    let hinge_strip = !realised.is_clean()
                        && realised
                            .problems
                            .iter()
                            .all(|p| hinge_strip_across_paper_at_its_line(&raised, p));
                    if !realised.is_clean() && !hinge_strip {
                        if raised_unexplained.len() < 3
                            && std::env::var_os("SPIKE_DESCRIBE").is_some()
                        {
                            eprintln!(
                                "{}{}",
                                at("raised, flagged"),
                                describe(raised.parts(), raised.derived(), &realised)
                            );
                        }
                        if raised_unexplained.len() < 20 {
                            raised_unexplained.push(format!(
                                "{}: {:?}",
                                at("raised"),
                                realised.problems.first()
                            ));
                        }
                    }
                    if hinge_strip {
                        thick_raised_hinge_strip += 1;
                    }
                    thick_raised.add(&realised, || at("raised"));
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
                    if let Ok(unchecked) = spatial.fold3d_unchecked(&op3) {
                        thick_refused.add(&unchecked.thick(), || at("refused raise"));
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
                    thick_flat.add(&SpatialState::from_flat(&state).thick(), || at("finished"));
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
                    thick_flat.add(&SpatialState::from_flat(&state).thick(), || at("returned"));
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
    eprintln!(
        "validity 8b on the finish/return results: {} seeds; {} states broken {:?}",
        edit.forward_seeds, edit.states_forward_broken, edit.forward_examples
    );
    for e in &tally.examples {
        eprintln!("  {e}");
    }
    for (name, t) in [
        ("raised states", &thick_raised),
        ("finish and return results", &thick_flat),
        (
            "raises the spike refuses, as the fold would make them",
            &thick_refused,
        ),
    ] {
        eprintln!(
            "exit 4 (thick-layer oracle) on {name}: {} states, {} clean, problems {:?}; up to level {}, {} pieces, {} pairs tested",
            t.states, t.clean, t.kinds, t.max_level, t.most_pieces, t.pairs_tested
        );
        for e in &t.examples {
            eprintln!("    {e}");
        }
    }
    eprintln!(
        "  raised states flagged only as a hinge strip across paper of its plane folded or ending at its line (the oracle's limitation, `thick.rs`): {thick_raised_hinge_strip}"
    );
    for u in &raised_unexplained {
        eprintln!("  raised and flagged otherwise: {u}");
    }
    eprintln!(
        "  raised states flagged and not explained: {} of {}",
        thick_raised.states - thick_raised.clean - thick_raised_hinge_strip,
        thick_raised.states
    );
    assert_eq!(
        thick_raised.clean + thick_raised_hinge_strip,
        thick_raised.states
    );
    assert_eq!(thick_flat.clean, thick_flat.states);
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

/// Named case: a flap raised to 90°. Verdict: made. A valley of the right
/// half to 90° stands it up toward the viewer, hinged on x = 0.5, its crease
/// open at 90°; Edit's gate and the oracle accept it, and finishing the turn
/// gives the flat fold.
#[test]
#[ignore = "spike"]
fn exit3_a_flap_raised_to_90_stands_toward_the_viewer() {
    let (state, report) = raised_right_half(90.0);
    accepted(&state, "a flap raised to 90°");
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

/// Named case: a line across a standing flap joined along its whole edge.
/// Verdict: refused as held paper, naming the hinge (the first mockup's
/// mistake).
#[test]
#[ignore = "spike"]
fn exit3_a_line_across_a_standing_flap_is_held_by_its_hinge() {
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
    // And Edit's gate admits it, and so does the oracle.
    judge_flat(flat).unwrap_or_else(|e| panic!("{e}"));
    accepted_made(&landed.made, "D5 re-base");
}

/// Named case: a flap folded over towards a flap standing on the same hinge.
/// Verdict (D2): it stops at the standing flap's angle. Folding the left half
/// toward the right half standing at 90° on the same hinge: 135° is refused
/// at 90°, and 90° lands against it.
#[test]
#[ignore = "spike"]
fn exit3_a_flap_folded_over_toward_a_flap_standing_on_the_same_hinge_stops_at_its_angle() {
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
    for degrees in [90.0, 60.0] {
        let landed = state
            .fold3d(&op(degrees))
            .unwrap_or_else(|e| panic!("{degrees}°: {e}"));
        accepted_made(&landed.made, &format!("folded toward the flap, {degrees}°"));
    }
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

/// The oracle on one landed campaign state, for debugging:
/// `SPIKE_CASE=seed,sequence,step`.
#[test]
#[ignore = "spike: debugging"]
fn debug_thick_one() {
    use oristudio_fold::spike3d::thick::{Piece, Problem};
    let Some(case) = std::env::var("SPIKE_CASE").ok() else {
        return;
    };
    let v: Vec<u64> = case.split(',').filter_map(|s| s.parse().ok()).collect();
    let (seed, sequence, at) = (v[0], v[1], v[2] as u32);
    let named = seed.wrapping_mul(0x2545_f491_4f6c_dd1d) ^ sequence;
    for step in Sequence::new(named, 12, 160).unwrap_or_else(|e| panic!("{e}")) {
        let Outcome::Landed(folded) = &step.outcome else {
            continue;
        };
        if folded.state.step() != at {
            continue;
        }
        let state = &folded.state;
        let spatial = SpatialState::from_flat(state);
        // `SPIKE_FLIP=lo,hi` flips that pair of the order first.
        let flip: Vec<u32> = std::env::var("SPIKE_FLIP")
            .ok()
            .map(|s| s.split(',').filter_map(|x| x.parse().ok()).collect())
            .unwrap_or_default();
        let realised = if let [lo, hi] = flip[..] {
            let mut order = oristudio_layer_order::LayerOrder::new();
            for (pair, lo_above) in state.order().pairs() {
                let Some(mut lo_above) = lo_above else {
                    continue;
                };
                if pair.lo().0 == lo && pair.hi().0 == hi {
                    lo_above = !lo_above;
                    eprintln!("flipped {pair:?}");
                }
                let (u, l) = if lo_above {
                    (pair.lo(), pair.hi())
                } else {
                    (pair.hi(), pair.lo())
                };
                order.set_above(u, l).unwrap_or_else(|e| panic!("{e:?}"));
            }
            realise_with_order(state, &order)
        } else {
            spatial.thick()
        };
        let parts = spatial.parts();
        let view = &spatial.derived().views[0];
        let describe = |piece: Piece| -> String {
            let edge = match piece {
                Piece::Face(id) => {
                    let f = spatial.face_position(id).unwrap_or(0);
                    return format!(
                        "face {id} level {} image {:?}",
                        realised.levels[f], view.images[f]
                    );
                }
                Piece::Bend(e) | Piece::Step(e) | Piece::Hinge(e) => e,
            };
            let k = parts.creases.iter().position(|c| c.id == edge).unwrap_or(0);
            let c = &parts.creases[k];
            let faces: Vec<String> = parts
                .faces
                .iter()
                .enumerate()
                .filter(|(_, f)| {
                    let ring = &f.ring;
                    (0..ring.len()).any(|i| {
                        let (a, b) = (ring[i], ring[(i + 1) % ring.len()]);
                        (a == c.vertices[0] && b == c.vertices[1])
                            || (a == c.vertices[1] && b == c.vertices[0])
                    })
                })
                .map(|(f, face)| {
                    let iso = view.isometries[f];
                    let ends = c.vertices.map(|v| iso.apply(parts.vertices[v.0 as usize]));
                    format!("{} (level {}, image {ends:?})", face.id, realised.levels[f])
                })
                .collect();
            let ends = c.vertices.map(|v| parts.vertices[v.0 as usize]);
            format!("{piece:?} {:?} sheet {ends:?} faces {faces:?}", c.kind)
        };
        for problem in &realised.problems {
            eprintln!("{problem:?}");
            if let Problem::Cross { pieces, .. } = problem {
                eprintln!("  {}", describe(pieces.0));
                eprintln!("  {}", describe(pieces.1));
            }
        }
        eprintln!("order {:?}", state.order());
        if let Ok(ids) = std::env::var("SPIKE_FACES") {
            for id in ids.split(',').filter_map(|s| s.parse::<u32>().ok()) {
                let id = oristudio_fold::FaceId(id);
                let f = spatial.face_position(id).unwrap_or(0);
                eprintln!(
                    "face {id} level {:?} front_up {} image {:?}",
                    realised.levels.get(f),
                    view.front_up(f),
                    view.images[f]
                );
            }
        }
        break;
    }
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

/// Named case: a carried flap at 90° and at 180°. Verdict: 90° is made (the
/// flap, joined to the moving paper off the fold line, is carried and lies
/// flat over the table at 0.25); 180° is refused, because the flap, still at
/// 90° to the paper it is carried by, then points down through the paper
/// that stayed.
///
/// What refuses 180° is the wall rule, which only Edit's forward constraints
/// read (validity 8b, `contact.rs`): the plan's validity 1–8 as listed pass
/// it — Edit's chord check finds nothing (the flap's crease is alone on its
/// folded line) and face against face finds nothing (the flap only touches
/// the left half, along its own crease).
#[test]
#[ignore = "spike"]
fn exit3_a_carried_flap_at_90_lands_and_at_180_pierces() {
    let standing = standing_quarter();
    let flap = standing
        .face_at([0.9, 0.5])
        .unwrap_or_else(|| unreachable!());
    let base = |degrees: f64| Fold3d {
        on: [0.25, 0.5],
        line: x_eq(0.5),
        side: Side::Positive,
        letter: Letter::Valley,
        seed: Seed::All,
        placement: Placement::OnTop,
        closure: ClosurePolicy::Include,
        turn: deg(degrees),
        up: None,
    };
    let landed = standing
        .fold3d(&base(90.0))
        .unwrap_or_else(|e| panic!("{e}"));
    assert_eq!(landed.report.carried, vec![flap]);
    assert!(landed.report.prediction_residual < 1e-9);
    let state = spatial_of(landed, "carried to 90°");
    assert_eq!(state.parts().open.len(), 2);
    assert!(state.parts().open.values().all(|&m| m == 900_000_000));
    // The flap now lies flat over the table at z = 0.25.
    let corner = at(&state, [0.99, 0.01]);
    assert!(near(corner, [0.26, 0.01, 0.25], 1e-12), "{corner:?}");
    accepted(&state, "a carried flap at 90°");

    let refusal = refused_as_crossing(&standing, &base(180.0), "a carried flap at 180°");
    assert_eq!(refusal.code(), "wall", "{refusal}");
    // Only the forward constraints see it.
    let unchecked = standing
        .fold3d_unchecked(&base(180.0))
        .unwrap_or_else(|e| panic!("{e}"));
    let judgement = unchecked
        .derived
        .judgement
        .as_ref()
        .unwrap_or_else(|| unreachable!());
    let (crossings, unordered, _) =
        judgement.chord_check(&unchecked.parts.order, &unchecked.parts.faces);
    assert_eq!((crossings, unordered), (0, 0));
    assert!(
        unchecked
            .derived
            .face_crossings(&unchecked.parts)
            .is_empty()
    );
    let forward = judgement.constraint_check(&unchecked.parts.order, &unchecked.parts.faces);
    assert_eq!(forward.crossing_count, 0);
    assert!(
        forward
            .contradicted
            .iter()
            .any(|s| s.kind == oristudio_cp::folding3d::SeedKind::Wall),
        "{forward:?}"
    );
}

// ---------------------------------------------------------------------------
// Exit criterion 3: helpers for the named cases.
// ---------------------------------------------------------------------------

/// Refusal codes that say paper would pass through paper.
const CROSSING_CODES: [&str; 6] = [
    "wall",
    "edit_crossing",
    "edit_seed",
    "faces_cross",
    "interleaving",
    "plane_order",
];

fn deg(degrees: f64) -> u32 {
    angle::units(degrees) as u32
}

fn near(a: Vec3, b: Vec3, tol: f64) -> bool {
    (0..3).all(|i| (a[i] - b[i]).abs() <= tol)
}

/// The model-frame image of a sheet point strictly inside a face.
fn at(state: &SpatialState, p: Point) -> Vec3 {
    state
        .image_of(p)
        .unwrap_or_else(|| panic!("{p:?} is in no face"))
}

fn spatial_of(landed: Landed3d, case: &str) -> SpatialState {
    match landed.made {
        Made::Spatial(state) => state,
        Made::Flat(_) => panic!("{case}: landed flat"),
    }
}

/// A line through two model-frame points, read in the plane of the face at
/// `on`, and the side the model point `moving` lies on.
fn model_line(state: &SpatialState, on: Point, a: Vec3, b: Vec3, moving: Vec3) -> (Line, Side) {
    let id = state.face_at(on).unwrap_or_else(|| panic!("{on:?}"));
    let frame = state.view_of(id).unwrap_or_else(|| unreachable!()).frame;
    let line = Line::from_points(frame.to_2d(a), frame.to_2d(b)).unwrap_or_else(|| unreachable!());
    let side = Side::of_point(&line, frame.to_2d(moving)).unwrap_or_else(|| unreachable!());
    (line, side)
}

/// The line through two sheet points (inside faces of the plane of the face
/// at `on`), read in that plane, and the side the sheet point `moving` is on.
fn sheet_line(state: &SpatialState, on: Point, a: Point, b: Point, moving: Point) -> (Line, Side) {
    model_line(state, on, at(state, a), at(state, b), at(state, moving))
}

/// The letter, on the front of the face at `on`, of a fold whose moving
/// paper starts toward `toward`: what Valley "as seen" from that side is
/// (D4: every 3D op stores the letter read on its reference face's front).
fn letter_toward(state: &SpatialState, on: Point, toward: Vec3) -> Letter {
    let id = state.face_at(on).unwrap_or_else(|| panic!("{on:?}"));
    let n = state.pose(id).unwrap_or_else(|| unreachable!()).normal();
    if dot(n, toward) > 0.0 {
        Letter::Valley
    } else {
        Letter::Mountain
    }
}

fn op3(on: Point, (line, side): (Line, Side), letter: Letter, degrees: f64) -> Fold3d {
    Fold3d {
        on,
        line,
        side,
        letter,
        seed: Seed::All,
        placement: Placement::OnTop,
        closure: ClosurePolicy::Include,
        turn: deg(degrees),
        up: None,
    }
}

/// A state the spike made: Edit's gate passed it (it exists), validity 8
/// finds no crossing, and the thick-layer oracle realises it.
fn accepted(state: &SpatialState, case: &str) {
    assert!(
        state.face_crossings().is_empty(),
        "{case}: {:?}",
        state.face_crossings()
    );
    let thick = state.thick();
    assert!(
        thick.is_clean(),
        "{case}: the oracle disagrees: {:?}",
        thick.problems
    );
}

/// [`accepted`] for a result that may be flat.
fn accepted_made(made: &Made, case: &str) {
    match made {
        Made::Spatial(state) => accepted(state, case),
        Made::Flat(state) => {
            let thick = SpatialState::from_flat(state).thick();
            assert!(
                thick.is_clean(),
                "{case}: the oracle disagrees: {:?}",
                thick.problems
            );
        }
    }
}

/// A fold the spike refuses as paper through paper; the state it would make
/// must fail the oracle too. Returns the refusal.
fn refused_as_crossing(state: &SpatialState, op: &Fold3d, case: &str) -> Refusal3d {
    let refusal = match state.fold3d(op) {
        Ok(_) => panic!("{case}: made"),
        Err(refusal) => refusal,
    };
    assert!(
        CROSSING_CODES.contains(&refusal.code()),
        "{case}: refused as {refusal}"
    );
    let unchecked = state
        .fold3d_unchecked(op)
        .unwrap_or_else(|e| panic!("{case}: {e}"));
    assert!(unchecked.verdict.is_err(), "{case}");
    let thick = unchecked.thick();
    assert!(
        !thick.is_clean(),
        "{case}: the oracle realises the state the spike refuses"
    );
    eprintln!(
        "{case}: refused as {}; the oracle: {} ({:?})",
        refusal.code(),
        thick.kind(),
        thick.problems.first()
    );
    refusal
}

/// The square with the strip right of x = 0.75 standing at 90°, valley: its
/// front faces the base (−x).
fn standing_quarter() -> SpatialState {
    let flat = square();
    let op = PlainFold::new(x_eq(0.75), Side::Positive, Direction::Valley);
    let op3 = Fold3d::from_plain(&flat, &op, deg(90.0)).unwrap_or_else(|| unreachable!());
    let landed = SpatialState::from_flat(&flat)
        .fold3d(&op3)
        .unwrap_or_else(|e| panic!("{e}"));
    spatial_of(landed, "the standing quarter")
}

/// Whether face `f` lies above face `g` toward +z of the model frame
/// (they share a plane and the order holds the pair).
fn above_z(state: &SpatialState, f: oristudio_fold::FaceId, g: oristudio_fold::FaceId) -> bool {
    let (nf, ng) = (
        state.pose(f).unwrap_or_else(|| unreachable!()).normal(),
        state.pose(g).unwrap_or_else(|| unreachable!()).normal(),
    );
    let f_on_g_front =
        oristudio_fold::spike3d::parts::side_of(&state.parts().order, f, g, dot(nf, ng) > 0.0)
            .unwrap_or_else(|| panic!("the order does not hold {f}-{g}"));
    f_on_g_front == (ng[2] > 0.0)
}

/// Whether face `f` lies on face `g`'s front side.
fn on_front(state: &SpatialState, f: oristudio_fold::FaceId, g: oristudio_fold::FaceId) -> bool {
    let (nf, ng) = (
        state.pose(f).unwrap_or_else(|| unreachable!()).normal(),
        state.pose(g).unwrap_or_else(|| unreachable!()).normal(),
    );
    oristudio_fold::spike3d::parts::side_of(&state.parts().order, f, g, dot(nf, ng) > 0.0)
        .unwrap_or_else(|| panic!("the order does not hold {f}-{g}"))
}

// ---------------------------------------------------------------------------
// Exit criterion 3: the named cases.
// ---------------------------------------------------------------------------

/// Named case: an edge folded along the top of a standing flap, from inside
/// and from outside. Verdict: both made. The same Valley as seen folds
/// inwards when picked from inside and outwards when picked from outside
/// (plan §3): the flap's front faces inside, so the inside Valley is a
/// Valley on the front and the outside one a Mountain on it (D4).
#[test]
#[ignore = "spike"]
fn exit3_an_edge_folded_along_the_top_of_a_standing_flap_from_inside_and_outside() {
    let standing = standing_quarter();
    let on = [0.8, 0.5];
    let line = sheet_line(&standing, on, [0.875, 0.2], [0.875, 0.8], [0.95, 0.5]);
    for (from, toward, letter, corner_x) in [
        ("inside", [-1.0, 0.0, 0.0], Letter::Valley, 0.626),
        ("outside", [1.0, 0.0, 0.0], Letter::Mountain, 0.874),
    ] {
        assert_eq!(letter_toward(&standing, on, toward), letter, "{from}");
        let landed = standing
            .fold3d(&op3(on, line, letter, 90.0))
            .unwrap_or_else(|e| panic!("{from}: {e}"));
        assert!(landed.report.prediction_residual < 1e-9);
        let state = spatial_of(landed, from);
        // The strip's corner, 0.124 past the line, now runs level at the
        // flap's top, 0.125 up, inward or outward.
        let corner = at(&state, [0.999, 0.5]);
        assert!(
            near(corner, [corner_x, 0.5, 0.125], 1e-12),
            "{from}: {corner:?}"
        );
        assert_eq!(state.derived().views.len(), 3, "{from}");
        accepted(
            &state,
            &format!("an edge folded along the top, from {from}"),
        );
    }
}

/// Named case: the corner of a standing flap folded. Verdict: made, at 90°
/// and folded flat; flat, the corner lies against the side of the flap it
/// was folded toward.
#[test]
#[ignore = "spike"]
fn exit3_the_corner_of_a_standing_flap_folded() {
    let standing = standing_quarter();
    let on = [0.8, 0.5];
    // x + y = 1.875 cuts the flap's top corner, (1, 1).
    let line = sheet_line(&standing, on, [0.9, 0.975], [0.95, 0.925], [0.99, 0.99]);
    for (from, toward) in [("inside", [-1.0, 0.0, 0.0]), ("outside", [1.0, 0.0, 0.0])] {
        let letter = letter_toward(&standing, on, toward);
        for degrees in [90.0, 180.0] {
            let case = format!("a corner folded from {from} to {degrees}°");
            let landed = standing
                .fold3d(&op3(on, line, letter, degrees))
                .unwrap_or_else(|e| panic!("{case}: {e}"));
            assert!(landed.report.prediction_residual < 1e-9, "{case}");
            let state = spatial_of(landed, &case);
            accepted(&state, &case);
            if degrees == 180.0 {
                // (0.99, 0.99) reflected in the line is (0.885, 0.885): on
                // the flap, 0.135 up.
                let p = at(&state, [0.99, 0.99]);
                assert!(near(p, [0.75, 0.885, 0.135], 1e-12), "{case}: {p:?}");
                let corner = state
                    .face_at([0.99, 0.99])
                    .unwrap_or_else(|| unreachable!());
                let flap = state.face_at([0.8, 0.5]).unwrap_or_else(|| unreachable!());
                let (pc, pf) = (
                    state.face_position(corner).unwrap_or(0),
                    state.face_position(flap).unwrap_or(0),
                );
                assert_eq!(state.derived().plane_of[pc], state.derived().plane_of[pf]);
                // Inside is the flap's front.
                assert_eq!(on_front(&state, corner, flap), from == "inside", "{case}");
            }
        }
    }
}

/// The right half raised by `degrees` about x = 0.5, as a rigid motion by
/// hand (Rodrigues, no spike code): valley turns the half's free edge up.
fn by_hand_half(degrees: f64) -> impl Fn(Vec3) -> Vec3 {
    let (s, c) = degrees.to_radians().sin_cos();
    move |p: Vec3| {
        let (u, w) = (p[0] - 0.5, p[2]);
        [0.5 + u * c - w * s, p[1], u * s + w * c]
    }
}

/// A rotation by hand about the line through `o` along unit `d`.
fn by_hand_about(o: Vec3, d: Vec3, degrees: f64) -> impl Fn(Vec3) -> Vec3 {
    let (s, c) = degrees.to_radians().sin_cos();
    move |p: Vec3| {
        let v = sub(p, o);
        let along = scale(d, dot(d, v));
        let perp = sub(v, along);
        add(o, add(along, add(scale(perp, c), scale(cross(d, perp), s))))
    }
}

/// Named case: a flap raised on a raised flap. Verdict: made. The right
/// half stands at 45°; on it, its outer strip is raised 90° toward the
/// half's front, and separately its corner is raised 60° (a face in general
/// position). Every point lands where composing the two turns by hand puts
/// it, and Edit's gate and the oracle accept both.
#[test]
#[ignore = "spike"]
fn exit3_a_flap_raised_on_a_raised_flap() {
    let (raised, _) = raised_right_half(45.0);
    let on = [0.6, 0.5];
    let half = by_hand_half(45.0);

    // The strip beyond x = 0.75, raised 90° toward the half's front.
    let line = sheet_line(&raised, on, [0.75, 0.2], [0.75, 0.8], [0.9, 0.5]);
    let landed = raised
        .fold3d(&op3(on, line, Letter::Valley, 90.0))
        .unwrap_or_else(|e| panic!("{e}"));
    assert!(landed.report.prediction_residual < 1e-9);
    let state = spatial_of(landed, "a strip raised on the raised half");
    let local = by_hand_about([0.75, 0.0, 0.0], [0.0, -1.0, 0.0], 90.0);
    for p in [[0.99, 0.3], [0.8, 0.9], [0.95, 0.05]] {
        let want = half(local([p[0], p[1], 0.0]));
        let got = at(&state, p);
        assert!(near(got, want, 1e-9), "{p:?}: {got:?} vs {want:?}");
    }
    accepted(&state, "a strip raised on the raised half");

    // Its corner beyond x + y = 1.8, raised 60°.
    let line = sheet_line(&raised, on, [0.85, 0.95], [0.95, 0.85], [0.98, 0.98]);
    let landed = raised
        .fold3d(&op3(on, line, Letter::Valley, 60.0))
        .unwrap_or_else(|e| panic!("{e}"));
    assert!(landed.report.prediction_residual < 1e-9);
    let state = spatial_of(landed, "a corner raised on the raised half");
    let d = [0.5f64.sqrt(), -(0.5f64.sqrt()), 0.0];
    let local = by_hand_about([0.9, 0.9, 0.0], d, 60.0);
    for p in [[0.98, 0.98], [0.99, 0.85], [0.86, 0.99]] {
        let want = half(local([p[0], p[1], 0.0]));
        let got = at(&state, p);
        assert!(near(got, want, 1e-9), "{p:?}: {got:?} vs {want:?}");
    }
    let id = state
        .face_at([0.98, 0.98])
        .unwrap_or_else(|| unreachable!());
    let n = state.pose(id).unwrap_or_else(|| unreachable!()).normal();
    assert!(
        n.iter().all(|c| c.abs() > 0.01),
        "not in general position: {n:?}"
    );
    accepted(&state, "a corner raised on the raised half");
}

/// Two walls facing each other: the paper left of x = 0.3 and right of
/// x = 0.7 stood up at 90°, valley.
fn facing_walls() -> SpatialState {
    let flat = square();
    let left = Fold3d::from_plain(
        &flat,
        &PlainFold::new(x_eq(0.3), Side::Negative, Direction::Valley),
        deg(90.0),
    )
    .unwrap_or_else(|| unreachable!());
    let one = spatial_of(
        SpatialState::from_flat(&flat)
            .fold3d(&left)
            .unwrap_or_else(|e| panic!("{e}")),
        "the left wall",
    );
    let right = Fold3d {
        on: [0.5, 0.5],
        line: x_eq(0.7),
        side: Side::Positive,
        letter: Letter::Valley,
        seed: Seed::All,
        placement: Placement::OnTop,
        closure: ClosurePolicy::Include,
        turn: deg(90.0),
        up: None,
    };
    spatial_of(
        one.fold3d(&right).unwrap_or_else(|e| panic!("{e}")),
        "the right wall",
    )
}

/// Named case: two edges folded in from facing walls, meeting in one plane.
/// Verdict: made. Each wall's top edge is folded in 90°; the edges come to
/// lie in one plane, 0.05 up (the planes merge: two faces joined by no
/// crease), overlapping over 0.1, and the one folded second arrives from
/// above and lies on top, whichever goes first.
#[test]
#[ignore = "spike"]
fn exit3_two_edges_folded_in_from_facing_walls_meet_in_one_plane() {
    let walls = facing_walls();
    accepted(&walls, "two facing walls");
    let left_edge = |state: &SpatialState| {
        let on = [0.275, 0.5];
        op3(
            on,
            sheet_line(state, on, [0.25, 0.2], [0.25, 0.8], [0.1, 0.5]),
            letter_toward(state, on, [1.0, 0.0, 0.0]),
            90.0,
        )
    };
    let right_edge = |state: &SpatialState| {
        let on = [0.725, 0.5];
        op3(
            on,
            sheet_line(state, on, [0.75, 0.2], [0.75, 0.8], [0.9, 0.5]),
            letter_toward(state, on, [-1.0, 0.0, 0.0]),
            90.0,
        )
    };
    type Edge<'a> = &'a dyn Fn(&SpatialState) -> Fold3d;
    let orders: [(&str, Edge, Edge, Point, Point); 2] = [
        (
            "left first",
            &left_edge,
            &right_edge,
            [0.1, 0.5],
            [0.9, 0.5],
        ),
        (
            "right first",
            &right_edge,
            &left_edge,
            [0.9, 0.5],
            [0.1, 0.5],
        ),
    ];
    for (case, first, second, first_point, second_point) in orders {
        let one = spatial_of(
            walls
                .fold3d(&first(&walls))
                .unwrap_or_else(|e| panic!("{case}: {e}")),
            case,
        );
        accepted(&one, case);
        let landed = one
            .fold3d(&second(&one))
            .unwrap_or_else(|e| panic!("{case}: {e}"));
        assert!(landed.report.prediction_residual < 1e-9, "{case}");
        let two = spatial_of(landed, case);
        accepted(&two, case);
        let (a, b) = (
            two.face_at(first_point).unwrap_or_else(|| unreachable!()),
            two.face_at(second_point).unwrap_or_else(|| unreachable!()),
        );
        let (pa, pb) = (
            two.face_position(a).unwrap_or(0),
            two.face_position(b).unwrap_or(0),
        );
        let plane = two.derived().plane_of[pa];
        assert_eq!(plane, two.derived().plane_of[pb], "{case}: one plane");
        assert_eq!(two.derived().views[plane].members.len(), 2, "{case}");
        for p in [first_point, second_point, [0.5, 0.5]] {
            if two.face_at(p) == Some(a) || two.face_at(p) == Some(b) {
                assert!((at(&two, p)[2] - 0.05).abs() < 1e-12, "{case}: {p:?}");
            }
        }
        // The edge folded second arrived from above.
        assert!(above_z(&two, b, a), "{case}: the second edge is not on top");
    }
}

/// The departure rule (plan, "Closure in 3D"; part 1 coded it, no test
/// reached it). With both walls' edges folded in, the right edge lies on the
/// left one, 0.05 up, outside the plane of any fold of the left wall. Turning
/// the left wall 10° outward moves the left edge up into the right edge lying
/// on it, so the right edge departs with it — and with it the right wall, the
/// base and the whole sheet, so nothing would stay: refused. With only the
/// left edge folded in, the same turn is made; turning inward, the left edge
/// leaves the right edge from below and the turn is made.
#[test]
#[ignore = "spike"]
fn the_departure_rule_takes_paper_the_movers_push_into() {
    let walls = facing_walls();
    let edge = |state: &SpatialState, on: Point, x: f64, moving: Point, toward: Vec3| {
        op3(
            on,
            sheet_line(state, on, [x, 0.2], [x, 0.8], moving),
            letter_toward(state, on, toward),
            90.0,
        )
    };
    let one = spatial_of(
        walls
            .fold3d(&edge(
                &walls,
                [0.275, 0.5],
                0.25,
                [0.1, 0.5],
                [1.0, 0.0, 0.0],
            ))
            .unwrap_or_else(|e| panic!("{e}")),
        "the left edge folded in",
    );
    let two = spatial_of(
        one.fold3d(&edge(
            &one,
            [0.725, 0.5],
            0.75,
            [0.9, 0.5],
            [-1.0, 0.0, 0.0],
        ))
        .unwrap_or_else(|e| panic!("{e}")),
        "both edges folded in",
    );
    // The left wall about its hinge, in its own plane, by 10°.
    let turn_wall = |state: &SpatialState, toward: Vec3| {
        let on = [0.275, 0.5];
        op3(
            on,
            model_line(state, on, [0.3, 0.2, 0.0], [0.3, 0.8, 0.0], at(state, on)),
            letter_toward(state, on, toward),
            10.0,
        )
    };
    let outward = [-1.0, 0.0, 0.0];
    let inward = [1.0, 0.0, 0.0];
    let alone = one
        .fold3d(&turn_wall(&one, outward))
        .unwrap_or_else(|e| panic!("outward, the left edge alone: {e}"));
    accepted_made(&alone.made, "outward, the left edge alone");
    match two.fold3d(&turn_wall(&two, outward)) {
        Err(refusal) => {
            assert_eq!(refusal.code(), "nothing_stays", "{refusal}");
        }
        Ok(_) => panic!("the right edge did not depart with the left one"),
    }
    let landed = two
        .fold3d(&turn_wall(&two, inward))
        .unwrap_or_else(|e| panic!("inward: {e}"));
    assert!(landed.report.prediction_residual < 1e-9);
    let state = spatial_of(landed, "inward");
    accepted(&state, "inward");
    // The two edges are no longer in one plane, and no longer a pair.
    let (a, b) = (
        state.face_at([0.1, 0.5]).unwrap_or_else(|| unreachable!()),
        state.face_at([0.9, 0.5]).unwrap_or_else(|| unreachable!()),
    );
    let key = (a.min(b), a.max(b));
    assert!(!state.parts().order.contains_key(&key));
}

/// The mockup's sheet (plan, Phase 0): the left edge folded flat to
/// x = 0.25, the right flap standing on x = 0.75, and its edge strip, hinged
/// on x = 0.875, folded in 90°.
fn edge_folded_in() -> SpatialState {
    let flat = square()
        .fold(&PlainFold::new(
            x_eq(0.25),
            Side::Negative,
            Direction::Valley,
        ))
        .unwrap_or_else(|e| panic!("{e}"))
        .state;
    let raise = Fold3d::from_plain(
        &flat,
        &PlainFold::new(x_eq(0.75), Side::Positive, Direction::Valley),
        deg(90.0),
    )
    .unwrap_or_else(|| unreachable!());
    let standing = spatial_of(
        SpatialState::from_flat(&flat)
            .fold3d(&raise)
            .unwrap_or_else(|e| panic!("{e}")),
        "the standing flap",
    );
    let on = [0.8, 0.5];
    let strip = op3(
        on,
        sheet_line(&standing, on, [0.875, 0.2], [0.875, 0.8], [0.95, 0.5]),
        letter_toward(&standing, on, [-1.0, 0.0, 0.0]),
        90.0,
    );
    spatial_of(
        standing.fold3d(&strip).unwrap_or_else(|e| panic!("{e}")),
        "the edge folded in",
    )
}

/// Named case: a standing flap with its edge folded in, folded down until
/// that edge touches the base. Verdict: contact at 135° in the mockup's
/// sheet. Down to 135° is made (the edge rests on the base: touching is not
/// crossing); past it is refused — at 150° the strip crosses the base
/// (face against face), and at 180° it points down through it at its crease
/// (the wall rule). The end-state checks place the contact at 135° to within
/// 0.001°: 135.0001° still touches within TOL, 135.001° crosses.
#[test]
#[ignore = "spike"]
fn exit3_a_standing_flap_with_its_edge_folded_in_folds_down_until_the_edge_touches_the_base() {
    let state = edge_folded_in();
    accepted(&state, "the edge folded in");
    let on = [0.8, 0.5];
    // Down about the flap's hinge, in the flap's plane, toward the base.
    let hinge = model_line(
        &state,
        on,
        [0.75, 0.2, 0.0],
        [0.75, 0.8, 0.0],
        at(&state, [0.8, 0.5]),
    );
    let letter = letter_toward(&state, on, [-1.0, 0.0, 0.0]);
    let down = |turn: f64| op3(on, hinge, letter, turn);

    let landed = state.fold3d(&down(45.0)).unwrap_or_else(|e| panic!("{e}"));
    assert!(landed.report.prediction_residual < 1e-9);
    assert!(
        landed.report.carried.len() == 1,
        "{:?}",
        landed.report.carried
    );
    let touching = spatial_of(landed, "down to 135°");
    accepted(&touching, "down to 135°");
    // The strip's free edge lies on the base, at x = 0.75 − 0.125·√2.
    let edge_x = 0.75 - 0.125 * 2f64.sqrt();
    for y in [0.1, 0.5, 0.9] {
        let p = at(&touching, [0.99999, y]);
        assert!(
            p[2].abs() < 1e-5 && (p[0] - edge_x).abs() < 1e-4,
            "{y}: {p:?}"
        );
    }
    let crease_angle = touching
        .parts()
        .open
        .values()
        .map(|&m| angle::degrees(i64::from(m)))
        .fold(0.0, f64::max);
    assert!((crease_angle - 135.0).abs() < 1e-9, "{crease_angle}");

    let refusal = refused_as_crossing(&state, &down(60.0), "down to 150°");
    assert_eq!(refusal.code(), "faces_cross", "{refusal}");
    let refusal = refused_as_crossing(&state, &down(90.0), "down to 180°");
    assert_eq!(refusal.code(), "wall", "{refusal}");
    // Where the end-state checks put the contact.
    assert!(
        state.fold3d(&down(45.0001)).is_ok(),
        "135.0001° should still touch within TOL"
    );
    let refusal = state
        .fold3d(&down(45.001))
        .err()
        .unwrap_or_else(|| panic!("135.001° should cross"));
    assert_eq!(refusal.code(), "faces_cross", "{refusal}");
}

/// Named case: a carried flap that sweeps through a standing wall while the
/// end state looks clean. Verdict: the end state passes every end-state
/// check (Edit's gate, validity 1–8, the forward constraints) and the
/// oracle; only checking the motion sees the collision, which the motion
/// spike (exit criterion 5) covers. Shown here by the same fold stopped part
/// way: at 70° the flap is inside the wall.
///
/// The sheet: the left edge folded flat to x = 0.1; the stack left of
/// x = 0.35 raised 143.13°, so it leans over the base at 36.87° (3-4-5)
/// out to (0.55, 0.15); the strip right of x = 0.75 standing at 90°. Then
/// the paper right of x = 0.7 turns up 90°: the standing strip, carried,
/// swings over and comes to lie level 0.05 up, under the leaning wall —
/// passing through the wall on the way.
#[test]
#[ignore = "spike"]
fn exit3_a_carried_flap_sweeps_through_a_standing_wall_while_the_end_state_looks_clean() {
    let flat = square()
        .fold(&PlainFold::new(
            x_eq(0.1),
            Side::Negative,
            Direction::Valley,
        ))
        .unwrap_or_else(|e| panic!("{e}"))
        .state;
    let lean = 180.0 - 0.6f64.atan2(0.8).to_degrees();
    let wall_op = Fold3d::from_plain(
        &flat,
        &PlainFold::new(x_eq(0.35), Side::Negative, Direction::Valley),
        deg(lean),
    )
    .unwrap_or_else(|| unreachable!());
    let wall = spatial_of(
        SpatialState::from_flat(&flat)
            .fold3d(&wall_op)
            .unwrap_or_else(|e| panic!("{e}")),
        "the leaning wall",
    );
    accepted(&wall, "the leaning wall");
    let tip = at(&wall, [0.10001, 0.5]);
    assert!(near(tip, [0.55, 0.5, 0.15], 1e-4), "{tip:?}");
    let on_table = |line: f64, degrees: f64| Fold3d {
        on: [0.5, 0.5],
        line: x_eq(line),
        side: Side::Positive,
        letter: Letter::Valley,
        seed: Seed::All,
        placement: Placement::OnTop,
        closure: ClosurePolicy::Include,
        turn: deg(degrees),
        up: None,
    };
    let flapped = spatial_of(
        wall.fold3d(&on_table(0.75, 90.0))
            .unwrap_or_else(|e| panic!("{e}")),
        "the standing strip",
    );
    accepted(&flapped, "the standing strip");

    let landed = flapped
        .fold3d(&on_table(0.7, 90.0))
        .unwrap_or_else(|e| panic!("the end state: {e}"));
    assert_eq!(landed.report.carried.len(), 1);
    let end = spatial_of(landed, "the end state");
    // Every end-state check: it exists (Edit's gate, validity 1–8b), and
    // validity 8 and the oracle find nothing.
    accepted(&end, "the carried strip's end state");
    let strip_end = at(&end, [0.99, 0.5]);
    assert!(near(strip_end, [0.46, 0.5, 0.05], 1e-9), "{strip_end:?}");

    // Part way, the strip is inside the wall.
    let refusal = refused_as_crossing(&flapped, &on_table(0.7, 70.0), "the carry at 70°");
    assert_eq!(refusal.code(), "faces_cross", "{refusal}");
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

/// Edit's 1×4 strip (`crates/oristudio-cp/tests/folding3d_order.rs:442`) in
/// Fold: a 4:1 sheet with creases at x = 0.25, 0.5, 0.75 (F0 to F3 left to
/// right), folded by three 3D folds in turn: c1 by `signs[0]`·90° (F1 to F3
/// move), c2 by `signs[1]`·180° on the hanging part (F2, F3 fold back along
/// F1), c3 by `signs[2]`·90° (F3 turns). Each letter is read on the front of
/// the face the crease leaves from, which is FOLD's sign.
fn strip_by_folding(signs: [i64; 3]) -> Result<SpatialState, (usize, Refusal3d)> {
    let sheet = Sheet::rectangle(4.0, 1.0).unwrap_or_else(|e| panic!("{e}"));
    let flat = State::flat(sheet, StartSide::Front).unwrap_or_else(|e| panic!("{e}"));
    let direction = |s: i64| {
        if s > 0 {
            Direction::Valley
        } else {
            Direction::Mountain
        }
    };
    let letter = |s: i64| {
        if s > 0 {
            Letter::Valley
        } else {
            Letter::Mountain
        }
    };
    let first = Fold3d::from_plain(
        &flat,
        &PlainFold::new(x_eq(0.25), Side::Positive, direction(signs[0])),
        deg(90.0),
    )
    .unwrap_or_else(|| unreachable!());
    let one = match SpatialState::from_flat(&flat).fold3d(&first) {
        Ok(landed) => spatial_of(landed, "c1"),
        Err(refusal) => return Err((1, refusal)),
    };
    let on = [0.4, 0.125];
    let second = op3(
        on,
        sheet_line(&one, on, [0.5, 0.05], [0.5, 0.2], [0.75, 0.125]),
        letter(signs[1]),
        180.0,
    );
    let two = match one.fold3d(&second) {
        Ok(landed) => spatial_of(landed, "c2"),
        Err(refusal) => return Err((2, refusal)),
    };
    let on = [0.6, 0.125];
    let third = op3(
        on,
        sheet_line(&two, on, [0.75, 0.05], [0.75, 0.2], [0.9, 0.125]),
        letter(signs[2]),
        90.0,
    );
    match two.fold3d(&third) {
        Ok(landed) => Ok(spatial_of(landed, "c3")),
        Err(refusal) => Err((3, refusal)),
    }
}

/// Named case: Edit's 1×4 strip at (−90, +180, +90) and its M/V variants,
/// "half of which have no valid order". Three verdicts per variant, which
/// must agree:
///
/// - **Fold's gate on the end state**, given every order of its coplanar
///   pairs (the state built from the first variant's faces and creases,
///   with this variant's letters): which orders `SpatialState::make` admits;
/// - **Edit's own solver** (`order_segments`) on the same crease pattern:
///   whether a valid order exists;
/// - **Fold's folds**: whether the three 3D folds above reach it, and where
///   they stop.
#[test]
#[ignore = "spike"]
fn exit3_edits_strip_and_its_variants() {
    use oristudio_cp::folding3d::{Fold3dTolerances, admit_with, order_segments};
    use oristudio_fold::spike3d::edit;

    let base = strip_by_folding([-1, 1, 1]).unwrap_or_else(|(at, e)| panic!("c{at}: {e}"));
    accepted(&base, "the strip at (−90, +180, +90)");
    let parts = base.parts().clone();
    let face = |p: Point| base.face_at(p).unwrap_or_else(|| unreachable!());
    let faces = [
        face([0.125, 0.125]),
        face([0.375, 0.125]),
        face([0.625, 0.125]),
        face([0.875, 0.125]),
    ];
    assert_eq!(parts.faces.len(), 4);
    let crease_at = |x: f64| {
        parts
            .creases
            .iter()
            .position(|c| {
                c.kind != oristudio_fold::CreaseKind::Border
                    && c.vertices
                        .iter()
                        .all(|v| (parts.vertices[v.0 as usize][0] - x).abs() < 1e-12)
            })
            .unwrap_or_else(|| panic!("no crease at {x}"))
    };
    let creases = [crease_at(0.25), crease_at(0.5), crease_at(0.75)];

    let mut table = Vec::new();
    let mut no_valid_order = 0;
    for signs in [
        [-1, 1, 1],
        [-1, 1, -1],
        [-1, -1, 1],
        [-1, -1, -1],
        [1, -1, -1],
        [1, -1, 1],
        [1, 1, -1],
        [1, 1, 1],
    ] {
        let name = format!(
            "({:+}, {:+}, {:+})",
            signs[0] * 90,
            signs[1] * 180,
            signs[2] * 90
        );
        // This variant's crease pattern on the same faces.
        let mut variant = parts.clone();
        variant.open.clear();
        variant.order.clear();
        for (i, &k) in creases.iter().enumerate() {
            let letter = if signs[i] > 0 {
                Letter::Valley
            } else {
                Letter::Mountain
            };
            variant.creases[k].kind = oristudio_fold::CreaseKind::Folded(letter);
            if i != 1 {
                variant.open.insert(variant.creases[k].id, 900_000_000);
            }
        }
        // Edit's solver.
        let segments = edit::segments(
            &variant.sheet,
            &variant.vertices,
            &variant.creases,
            &variant.open,
        );
        let admission = admit_with(&segments, 1, Fold3dTolerances::DEFAULT)
            .unwrap_or_else(|e| panic!("{name}: Edit's gate: {e}"));
        let edit_says = match order_segments(&admission.placement, Fold3dTolerances::DEFAULT) {
            Ok(ordering) if ordering.crossing_count == 0 => "valid order".to_string(),
            Ok(ordering) => format!("{} crossings", ordering.crossing_count),
            Err(e) => format!("{e:?}"),
        };
        // Fold's gate, on every order of the pairs it asks for.
        let pairs = match SpatialState::make(variant.clone()) {
            Err(Refusal3d::OrderShape { missing, extra }) => {
                assert!(extra.is_empty());
                missing
            }
            Ok(_) => Vec::new(),
            Err(other) => panic!("{name}: {other}"),
        };
        let mut admitted = Vec::new();
        let mut refusals = Vec::new();
        for bits in 0..(1u32 << pairs.len()) {
            let mut candidate = variant.clone();
            for (i, &pair) in pairs.iter().enumerate() {
                candidate.order.insert(pair, bits & (1 << i) != 0);
            }
            match SpatialState::make(candidate) {
                Ok(state) => {
                    assert!(
                        state.thick().is_clean(),
                        "{name}: the oracle disagrees with the gate"
                    );
                    admitted.push(bits);
                }
                Err(refusal) => refusals.push(refusal.code()),
            }
        }
        // Fold's folds.
        let folded = match strip_by_folding(signs) {
            Ok(state) => {
                accepted(&state, &name);
                "reached".to_string()
            }
            Err((at, refusal)) => format!("refused at c{at}: {}", refusal.code()),
        };
        let gate_valid = !admitted.is_empty();
        if !gate_valid {
            no_valid_order += 1;
        }
        assert_eq!(
            gate_valid,
            edit_says == "valid order",
            "{name}: Fold's gate and Edit's solver disagree"
        );
        // Fold's folds reach a variant only when it has a valid order.
        assert!(gate_valid || folded != "reached", "{name}");
        table.push(format!(
            "{name}: pairs {}, Fold's gate admits {} of {} orders (refusing {refusals:?}); Edit: {edit_says}; Fold's folds: {folded}",
            pairs.len(),
            admitted.len(),
            1u32 << pairs.len()
        ));
    }
    for row in &table {
        eprintln!("  {row}");
    }
    let reached = table.iter().filter(|r| r.ends_with("reached")).count();
    eprintln!(
        "{no_valid_order} of 8 variants have no valid order; Fold's folds reach {reached} of 8"
    );
    // The plan says half have no valid order. Edit's own solver says two of
    // eight, (−90, −180, −90) and (+90, +180, +90), and Fold's gate agrees
    // on every order of every variant. What is half is what Fold's folds
    // reach: the c2 fold of the other four passes the hanging paper through
    // the line c1 leaves the table at, and the wall rule refuses it (two of
    // those four have a valid end state the folds cannot get to this way).
    assert_eq!(no_valid_order, 2);
    assert_eq!(reached, 4);
    let _ = faces;
}

/// What an oracle problem is about, for debugging: each piece's crease or
/// face, its faces' planes and levels, and their images in their planes.
fn describe(
    parts: &oristudio_fold::spike3d::SpatialParts,
    derived: &oristudio_fold::spike3d::state::Derived,
    realised: &oristudio_fold::spike3d::thick::Realised,
) -> String {
    use oristudio_fold::spike3d::thick::{Piece, Problem};
    let position = |id: oristudio_fold::FaceId| parts.face_position(id).unwrap_or(0);
    let face = |f: usize| -> String {
        let view = &derived.views[derived.plane_of[f]];
        format!(
            "face {} plane {} level {:?} front_up {} image {:?}",
            parts.faces[f].id,
            derived.plane_of[f],
            realised.levels.get(f),
            view.front_up(f),
            view.images[f]
        )
    };
    // A face's edges: each one's crease and the face across it.
    let edges = |f: usize| -> String {
        let ring = &parts.faces[f].ring;
        let n = ring.len();
        let iso = derived.views[derived.plane_of[f]].isometries[f];
        (0..n)
            .map(|i| {
                let (a, b) = (ring[i], ring[(i + 1) % n]);
                let crease = parts
                    .creases
                    .iter()
                    .find(|c| {
                        (c.vertices[0] == a && c.vertices[1] == b)
                            || (c.vertices[0] == b && c.vertices[1] == a)
                    })
                    .map(|c| (c.id, c.kind, parts.open.get(&c.id).copied()));
                let across = (0..parts.faces.len())
                    .find(|&g| {
                        g != f && {
                            let r = &parts.faces[g].ring;
                            (0..r.len()).any(|j| {
                                let (x, y) = (r[j], r[(j + 1) % r.len()]);
                                (x == a && y == b) || (x == b && y == a)
                            })
                        }
                    })
                    .map(|g| {
                        format!(
                            "{} (plane {} level {:?})",
                            parts.faces[g].id,
                            derived.plane_of[g],
                            realised.levels.get(g)
                        )
                    });
                format!(
                    "\n        edge {:?}-{:?}: {crease:?} to {across:?}",
                    iso.apply(parts.vertices[a.0 as usize]),
                    iso.apply(parts.vertices[b.0 as usize])
                )
            })
            .collect()
    };
    let piece = |p: Piece| -> String {
        match p {
            Piece::Face(id) => format!("{}{}", face(position(id)), edges(position(id))),
            Piece::Bend(e) | Piece::Step(e) | Piece::Hinge(e) => {
                let k = parts.crease_position(e).unwrap_or(0);
                let c = &parts.creases[k];
                let faces: Vec<String> = (0..parts.faces.len())
                    .filter(|&f| {
                        let ring = &parts.faces[f].ring;
                        (0..ring.len()).any(|i| {
                            let (a, b) = (ring[i], ring[(i + 1) % ring.len()]);
                            (a == c.vertices[0] && b == c.vertices[1])
                                || (a == c.vertices[1] && b == c.vertices[0])
                        })
                    })
                    .map(|f| {
                        let iso = derived.views[derived.plane_of[f]].isometries[f];
                        let ends = c.vertices.map(|v| iso.apply(parts.vertices[v.0 as usize]));
                        format!("{} (in plane {ends:?})", face(f))
                    })
                    .collect();
                format!(
                    "{p:?} {:?} open {:?}:\n      {}",
                    c.kind,
                    parts.open.get(&c.id),
                    faces.join("\n      ")
                )
            }
        }
    };
    let mut out = String::new();
    for problem in realised.problems.iter().take(2) {
        out.push_str(&format!("\n  {problem:?}"));
        if let Problem::Cross { pieces, at, .. } = problem {
            for (p, view) in derived.views.iter().enumerate() {
                out.push_str(&format!(
                    "\n    at, in plane {p}: {:?}, {:e} off it",
                    view.frame.to_2d(*at),
                    dot(sub(*at, view.frame.origin), view.frame.up)
                ));
            }
            out.push_str(&format!(
                "\n    {}\n    {}",
                piece(pieces.0),
                piece(pieces.1)
            ));
        }
    }
    for (p, view) in derived.views.iter().enumerate() {
        out.push_str(&format!(
            "\n  plane {p}: up {:?} members {}",
            view.frame.up,
            view.members.len()
        ));
    }
    out
}

/// Whether an oracle crossing is the case its straight hinge strips cannot
/// model (`thick.rs`): a hinge's strip against paper of one of its faces'
/// planes with an edge on the hinge's own line — paper folded or ending at
/// that line, which real paper running on to the line and turning there
/// goes around (inside a hinge folded back over its own side, or under or
/// over the hinge's face in its stack). Whether such paper may sit there is
/// what Edit's chord check judges of coincident creases (validity 7), which
/// every state counted here passed. Every piece is read off the state;
/// nothing of the oracle's.
fn hinge_strip_across_paper_at_its_line(
    state: &SpatialState,
    problem: &oristudio_fold::spike3d::thick::Problem,
) -> bool {
    use oristudio_fold::spike3d::thick::{Piece, Problem};
    let Problem::Cross { pieces, .. } = problem else {
        return false;
    };
    let parts = state.parts();
    let sheet = |v: oristudio_fold::VertexId| parts.vertices[v.0 as usize];
    let faces_of = |e: oristudio_fold::EdgeId| -> Vec<usize> {
        let Some(k) = parts.crease_position(e) else {
            return Vec::new();
        };
        let c = &parts.creases[k];
        (0..parts.faces.len())
            .filter(|&f| {
                let r = &parts.faces[f].ring;
                (0..r.len()).any(|i| {
                    let (a, b) = (r[i], r[(i + 1) % r.len()]);
                    (a == c.vertices[0] && b == c.vertices[1])
                        || (a == c.vertices[1] && b == c.vertices[0])
                })
            })
            .collect()
    };
    let pose = |f: usize| state.pose(parts.faces[f].id).unwrap_or(Pose::IDENTITY);
    // A crease's line in the model frame, and its faces.
    let hinge = |e: oristudio_fold::EdgeId| -> Option<(Vec3, Vec3, Vec<usize>)> {
        let k = parts.crease_position(e)?;
        let c = &parts.creases[k];
        let faces = faces_of(e);
        let [f, g] = faces[..] else { return None };
        let (a, b) = (
            pose(f).apply2(sheet(c.vertices[0])),
            pose(f).apply2(sheet(c.vertices[1])),
        );
        let along = unit(sub(b, a))?;
        Some((a, along, vec![f, g]))
    };
    let on_line = |x: Vec3, a: Vec3, along: Vec3| {
        let r = sub(x, a);
        let off = sub(r, scale(along, dot(r, along)));
        dot(off, off).sqrt() < 1e-7
    };
    let plane_of = |f: usize| state.derived().plane_of[f];
    let check = |e: oristudio_fold::EdgeId, other: Piece| -> bool {
        let Some((a, along, hf)) = hinge(e) else {
            return false;
        };
        let other_faces: Vec<usize> = match other {
            Piece::Face(id) => state.face_position(id).into_iter().collect(),
            Piece::Bend(e2) | Piece::Step(e2) | Piece::Hinge(e2) => faces_of(e2),
        };
        other_faces.iter().any(|&x| {
            hf.iter().any(|&h| plane_of(h) == plane_of(x)) && {
                let r = &parts.faces[x].ring;
                (0..r.len()).any(|i| {
                    let (p, q) = (r[i], r[(i + 1) % r.len()]);
                    on_line(pose(x).apply2(sheet(p)), a, along)
                        && on_line(pose(x).apply2(sheet(q)), a, along)
                })
            }
        }) || matches!(other, Piece::Hinge(e2) if hinge(e2).is_some_and(|(b, d, _)| {
            on_line(b, a, along) && dot(d, along).abs() > 1.0 - 1e-9
        }))
    };
    match *pieces {
        (Piece::Hinge(e), other) => check(e, other),
        (other, Piece::Hinge(e)) => check(e, other),
        _ => false,
    }
}

// ---------------------------------------------------------------------------
// 3D folds on 3D parents.
// ---------------------------------------------------------------------------

/// A drawn 3D fold of a 3D state: the plane of a random face, a line through
/// two of that plane's vertex images (so it is snapped through them, as the
/// flat campaign's lines through landmarks are), a random side and letter,
/// and an angle that is 180° three times in ten, otherwise uniform in
/// [1°, 179°].
fn random_fold3d(state: &SpatialState, rng: &mut Rng) -> Option<Fold3d> {
    let parts = state.parts();
    let f = rng.below(parts.faces.len());
    let id = parts.faces[f].id;
    let view = state.view_of(id)?;
    let images: Vec<Point> = view.vertex_images.iter().flatten().copied().collect();
    if images.len() < 2 {
        return None;
    }
    let (a, b) = (rng.pick(&images)?, rng.pick(&images)?);
    if (a[0] - b[0]).hypot(a[1] - b[1]) < 1e-2 {
        return None;
    }
    let line = Line::from_points(a, b)?;
    let ring: Vec<Point> = parts.faces[f]
        .ring
        .iter()
        .map(|v| parts.vertices[v.0 as usize])
        .collect();
    let on = convex::centroid(&ring)?;
    let degrees = if rng.chance(0.3) {
        180.0
    } else {
        1.0 + 178.0 * rng.next_f64()
    };
    Some(Fold3d {
        on,
        line,
        side: if rng.chance(0.5) {
            Side::Positive
        } else {
            Side::Negative
        },
        letter: if rng.chance(0.5) {
            Letter::Valley
        } else {
            Letter::Mountain
        },
        seed: Seed::All,
        placement: Placement::OnTop,
        closure: ClosurePolicy::Include,
        turn: deg(degrees),
        up: Some(oristudio_fold::spike3d::UpSide::Front),
    })
}

/// 3D folds on 3D parents (part 1 ran none): from a quarter of the campaign's
/// landed plain folds, raised to a random angle in [1°, 179°], up to three
/// more drawn 3D folds. Every state made exists, so it passed Edit's gate
/// and validity 1–9; it must also be realised by the thick-layer oracle.
/// Every refusal is tallied by code; one that says paper would pass through
/// paper is realised as the fold would make it, and the oracle must not
/// realise it either.
#[test]
#[ignore = "spike: a campaign"]
fn exit4_random_3d_folds_on_3d_parents() {
    let mut rng = Rng::new(0x3d_3d_3d);
    let mut made = OracleTally::default();
    let mut crossing = OracleTally::default();
    let mut other_refusals = OracleTally::default();
    let mut codes: BTreeMap<String, usize> = BTreeMap::new();
    let (mut folds, mut made_spatial, mut made_flat, mut deepest) =
        (0usize, 0usize, 0usize, 0usize);
    let (mut most_planes, mut most_faces) = (0usize, 0usize);
    let mut worst_prediction: f64 = 0.0;
    let mut disagreements: Vec<String> = Vec::new();
    let mut nested_folded_back = 0usize;
    let started = std::time::Instant::now();
    campaign(|seed, sequence, step| {
        let (Op::Fold(op), Outcome::Landed(_)) = (&step.op, &step.outcome) else {
            return;
        };
        if !rng.chance(0.25) {
            return;
        }
        let degrees = 1.0 + 178.0 * rng.next_f64();
        let Some(raise) = Fold3d::from_plain(&step.parent, op, deg(degrees)) else {
            return;
        };
        let Ok(Landed3d {
            made: Made::Spatial(mut state),
            ..
        }) = SpatialState::from_flat(&step.parent).fold3d(&raise)
        else {
            return;
        };
        for depth in 1..=3 {
            let Some(op3) = random_fold3d(&state, &mut rng) else {
                break;
            };
            folds += 1;
            let at = || {
                format!(
                    "seed {seed} sequence {sequence} step {} + {depth}",
                    step.parent.step() + 1
                )
            };
            match state.fold3d(&op3) {
                Ok(landed) => {
                    *codes.entry("made".into()).or_default() += 1;
                    worst_prediction = worst_prediction.max(landed.report.prediction_residual);
                    deepest = deepest.max(depth);
                    match landed.made {
                        Made::Spatial(next) => {
                            made_spatial += 1;
                            most_planes = most_planes.max(next.derived().views.len());
                            most_faces = most_faces.max(next.parts().faces.len());
                            let realised = next.thick();
                            let nested = !realised.is_clean()
                                && realised
                                    .problems
                                    .iter()
                                    .all(|p| hinge_strip_across_paper_at_its_line(&next, p));
                            if nested {
                                nested_folded_back += 1;
                            } else if !realised.is_clean() && disagreements.len() < 20 {
                                let detail = if disagreements.len() < 3
                                    && std::env::var_os("SPIKE_DESCRIBE").is_some()
                                {
                                    describe(next.parts(), next.derived(), &realised)
                                } else {
                                    String::new()
                                };
                                disagreements.push(format!(
                                    "{}: made, oracle {:?}{detail}",
                                    at(),
                                    realised.problems.first()
                                ));
                            }
                            made.add(&realised, at);
                            state = next;
                        }
                        Made::Flat(flat) => {
                            made_flat += 1;
                            let realised = SpatialState::from_flat(&flat).thick();
                            if !realised.is_clean() && disagreements.len() < 20 {
                                disagreements.push(format!(
                                    "{}: made flat, oracle {:?}",
                                    at(),
                                    realised.problems.first()
                                ));
                            }
                            made.add(&realised, at);
                            break;
                        }
                    }
                }
                Err(refusal) => {
                    let code = refusal.code();
                    *codes.entry(code.to_string()).or_default() += 1;
                    if let Ok(unchecked) = state.fold3d_unchecked(&op3) {
                        let realised = unchecked.thick();
                        if CROSSING_CODES.contains(&code) {
                            if realised.is_clean() && disagreements.len() < 20 {
                                disagreements
                                    .push(format!("{}: refused as {refusal}, oracle clean", at()));
                            }
                            crossing.add(&realised, at);
                        } else if unchecked.verdict.is_err() {
                            other_refusals.add(&realised, at);
                        }
                    }
                    break;
                }
            }
        }
    });
    eprintln!(
        "3D folds on 3D parents: {folds} folds ({made_spatial} made 3D, {made_flat} made flat, up to {deepest} deep); \
         outcomes {codes:?}; states up to {most_faces} faces and {most_planes} planes; worst prediction vs Edit {worst_prediction:e}; {:.1}s",
        started.elapsed().as_secs_f64()
    );
    for (name, t) in [
        ("states made", &made),
        (
            "refused as paper through paper, as the fold would make them",
            &crossing,
        ),
        (
            "refused by the order checks for another reason",
            &other_refusals,
        ),
    ] {
        eprintln!(
            "  oracle on {name}: {} states, {} clean, problems {:?}; up to level {}",
            t.states, t.clean, t.kinds, t.max_level
        );
        for e in &t.examples {
            eprintln!("    {e}");
        }
    }
    eprintln!(
        "  made, and flagged by the oracle only as a hinge strip across paper of its plane folded or ending at its line (the oracle's limitation, `thick.rs`): {nested_folded_back}"
    );
    for d in &disagreements {
        eprintln!("  disagreement: {d}");
    }
    assert!(
        disagreements.is_empty(),
        "{} disagreements",
        disagreements.len()
    );
}

// ---------------------------------------------------------------------------
// Exit criterion 4, the thick-layer half: the oracle in `thick.rs`.
// ---------------------------------------------------------------------------

#[derive(Default, Debug)]
struct OracleTally {
    states: usize,
    clean: usize,
    kinds: BTreeMap<&'static str, usize>,
    max_level: usize,
    most_pieces: usize,
    pairs_tested: usize,
    examples: Vec<String>,
}

impl OracleTally {
    fn add(
        &mut self,
        realised: &oristudio_fold::spike3d::thick::Realised,
        what: impl Fn() -> String,
    ) {
        self.states += 1;
        self.max_level = self.max_level.max(realised.max_level);
        self.most_pieces = self.most_pieces.max(realised.pieces);
        self.pairs_tested += realised.tested;
        if realised.is_clean() {
            self.clean += 1;
        } else {
            *self.kinds.entry(realised.kind()).or_default() += 1;
            if self.examples.len() < 12 {
                self.examples
                    .push(format!("{}: {:?}", what(), realised.problems.first()));
            }
        }
    }
}

/// The oracle on a flat state whose `above` order is replaced by `order`
/// (sides and the table view's order both), without Fold's gate.
fn realise_with_order(
    state: &State,
    order: &oristudio_layer_order::LayerOrder,
) -> oristudio_fold::spike3d::thick::Realised {
    use oristudio_fold::spike3d::plane::sides_from_above;
    use oristudio_fold::spike3d::thick::{Thickness, realise};
    let spatial = SpatialState::from_flat(state);
    let mut parts = spatial.parts().clone();
    parts.order = sides_from_above(order, |id| state.front_up(id));
    let mut derived = spatial.derived().clone();
    derived.views[0].order = order.clone();
    realise(&parts, &derived, Thickness::DEFAULT)
}

/// Exit criterion 4, the thick-layer oracle on the campaign: every landed
/// flat state is realised clean (the spike's verdict on each is "made": the
/// 3D path gives the flat kernel's state, exit criterion 1). Then each
/// state's order with one pair flipped, judged by Fold's flat gate
/// (`State::make`) and by the oracle: they must agree on every one.
#[test]
#[ignore = "spike: a campaign"]
fn exit4_thick_oracle_on_the_campaign_and_flipped_orders() {
    let mut landed = OracleTally::default();
    let mut flipped = OracleTally::default();
    let mut agree = BTreeMap::<(bool, bool), usize>::new();
    let mut disagreements: Vec<String> = Vec::new();
    let mut cyclic_admitted: Vec<String> = Vec::new();
    let started = std::time::Instant::now();
    campaign(|seed, sequence, step| {
        let Outcome::Landed(folded) = &step.outcome else {
            return;
        };
        let state = &folded.state;
        let at = || format!("seed {seed} sequence {sequence} step {}", state.step());
        landed.add(&SpatialState::from_flat(state).thick(), at);
        // One pair flipped.
        let pairs: Vec<_> = state.order().pairs().collect();
        if pairs.is_empty() {
            return;
        }
        let pick = ((seed * 31 + sequence * 7 + u64::from(state.step())) as usize) % pairs.len();
        let mut order = oristudio_layer_order::LayerOrder::new();
        for (i, (pair, lo_above)) in pairs.iter().enumerate() {
            let Some(lo_above) = *lo_above else { continue };
            let lo_above = if i == pick { !lo_above } else { lo_above };
            let (upper, lower) = if lo_above {
                (pair.lo(), pair.hi())
            } else {
                (pair.hi(), pair.lo())
            };
            order
                .set_above(upper, lower)
                .unwrap_or_else(|e| panic!("{e:?}"));
        }
        let mut parts = state.parts().clone();
        parts.order = order.clone();
        let made = State::make(parts);
        let gate = made.is_ok();
        let realised = realise_with_order(state, &order);
        flipped.add(&realised, at);
        *agree.entry((gate, realised.is_clean())).or_default() += 1;
        // The one thing this oracle cannot realise (module docs): a cyclic
        // order that holds cell by cell, which the gate rightly admits.
        let cyclic = realised
            .problems
            .iter()
            .all(|p| matches!(p, oristudio_fold::spike3d::thick::Problem::Cycle { .. }));
        if gate && !realised.is_clean() && cyclic {
            cyclic_admitted.push(at());
            return;
        }
        if gate != realised.is_clean() && disagreements.len() < 20 {
            disagreements.push(format!(
                "{}: pair {:?} flipped; gate {}, oracle {:?}",
                at(),
                pairs[pick].0,
                match &made {
                    Ok(_) => "admits".to_string(),
                    Err(e) => format!("refuses ({e:?})"),
                },
                realised.problems.first()
            ));
        }
    });
    eprintln!(
        "landed: {} states, {} clean, problems {:?}; up to level {}, {} pieces; {} pairs tested; {:.1}s",
        landed.states,
        landed.clean,
        landed.kinds,
        landed.max_level,
        landed.most_pieces,
        landed.pairs_tested,
        started.elapsed().as_secs_f64()
    );
    for e in &landed.examples {
        eprintln!("  landed but not realised: {e}");
    }
    eprintln!(
        "one pair flipped: {} states; (gate admits, oracle clean) -> count: {agree:?}; oracle problems {:?}",
        flipped.states, flipped.kinds
    );
    for d in &disagreements {
        eprintln!("  disagreement: {d}");
    }
    eprintln!(
        "  admitted by the gate with a cyclic order the oracle's planar slabs cannot realise: {cyclic_admitted:?}"
    );
    assert_eq!(landed.clean, landed.states, "{:?}", landed.examples);
    assert!(disagreements.is_empty(), "{disagreements:?}");
}
