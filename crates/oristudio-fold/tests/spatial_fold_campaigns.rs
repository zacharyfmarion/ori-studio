//! The 3D fold over the random campaign (`implementation-plans/fold-3d-folds.md`,
//! Phase 0's exit criteria 2 and 4, Phase 1's "random 3D campaign"):
//!
//! - **Round trips** (exit criterion 2): every plain fold the flat kernel
//!   lands, raised to 15°, 90°, 165° and a seeded random angle from its flat
//!   parent, then finished to 180°, lands the flat fold's parts bit for bit,
//!   and raised then returned lands the precrease's parts. Every raised state
//!   is a 3D state through Edit's gate, rebuilt from its parts through the
//!   full gate again, and realised by the thick-layer oracle.
//! - **3D folds on 3D parents**: from a quarter of the campaign's landed
//!   plain folds, raised to a random angle, up to three drawn 3D folds in
//!   turn: on the plane of a random face along a line through two of its
//!   vertex images, or a fold that stands set to a random angle from a flap
//!   clicked in its crease's planes. Every state made is rebuilt from its
//!   parts through the full gate (Edit's included; a flat one through the
//!   flat gate, and Edit's on its parts read in 3D) and realised by the
//!   thick-layer oracle; every fold that stands it makes sets its crease to
//!   the angle asked for; every refusal is one of the engine's typed
//!   refusals, never a defect; and a digest of every op and outcome is
//!   printed to compare between builds.
//!
//! Both run on the digest campaign's sequences (`tests/random.rs`,
//! `campaign_digest`: seeds 2 to 5, 12 steps, at most 160 faces): a sample
//! on every `cargo test`, the whole campaign ignored:
//! `cargo test -p oristudio-fold --features kernel --release --test spatial_fold_campaigns -- --ignored --nocapture`.

#![cfg(feature = "kernel")]

mod spatial_support;
mod support;
mod thick;

use std::collections::BTreeMap;
use std::hash::{DefaultHasher, Hash, Hasher};

use oristudio_fold::random::{Op, Outcome, Rng, Sequence, Step};
use oristudio_fold::{
    EdgeId, FoldAngle, FoldParent, Letter, Normalised, Seed, Side, SpatialFold, SpatialFoldReport,
    SpatialParts, SpatialRefused, SpatialState, State, Turn, UpSide,
};
use oristudio_geometry::{Line, convex};
use spatial_support::*;
use support::Point;
use thick::{add, cross, dot, sub};

/// Every step of the digest campaign's first `sequences` sequences per seed,
/// in order, with its seed and sequence.
fn campaign(sequences: u64, mut each: impl FnMut(u64, u64, &Step)) {
    for seed in 2..6u64 {
        for sequence in 0..sequences {
            let named = seed.wrapping_mul(0x2545_f491_4f6c_dd1d) ^ sequence;
            let drawn = Sequence::new(named, 12, 160).unwrap_or_else(|e| panic!("{e}"));
            for step in drawn {
                each(seed, sequence, &step);
            }
        }
    }
}

/// A turn of `degrees` drawn uniformly in `[least, most]`, to the unit.
fn drawn_turn(rng: &mut Rng, least: f64, most: f64) -> Turn {
    turn(least + (most - least) * rng.next_f64())
}

/// The thick-layer oracle's first problem with a 3D state, for a message;
/// none when it realises the state.
fn oracle_problems(state: &SpatialState) -> Option<String> {
    let realised = thick::realise(state.parts(), state.poses(), state.plane_of());
    (!realised.is_clean()).then(|| format!("{:?}", realised.problems.first()))
}

/// The state rebuilt from its parts through the full gate, Edit's included:
/// none when it is the same state, otherwise what differs.
fn rebuilt_differs(state: &SpatialState) -> Option<String> {
    match SpatialState::make(state.parts().clone()) {
        Ok(again) => (format!("{:?}", again.parts()) != format!("{:?}", state.parts()))
            .then(|| "rebuilt with other parts".to_string()),
        Err(refusal) => Some(format!("the gate refuses it rebuilt: {refusal}")),
    }
}

// ---------------------------------------------------------------------------
// Exit criterion 2: raise, then finish or return
// ---------------------------------------------------------------------------

/// The fold that carries on, or takes back, a raise: in the plane of the
/// raised paper, along ℓ (the raise's pivot and axis, which its turn leaves
/// in place), moving every layer on the raised side, by `turn`. `same_sense`
/// turns on the way the raise turned, otherwise back. Its letter is read on
/// the front of a raised face, as every 3D op's is (D4): a valley turns that
/// face's paper toward its front.
fn after_raise(
    raised: &SpatialState,
    report: &SpatialFoldReport,
    turn: Turn,
    same_sense: bool,
) -> Option<SpatialFold> {
    let parts = raised.parts();
    let mover = *report.fold.moving_faces.first()?;
    let f = raised.face_position(mover)?;
    let ring: Vec<Point> = parts.faces[f]
        .ring
        .iter()
        .map(|v| parts.vertices[v.0 as usize])
        .collect();
    let on = convex::centroid(&ring)?;
    let frame = raised.plane_view_of(mover)?.frame();
    let line = Line::from_points(
        frame.to_2d(report.pivot),
        frame.to_2d(add(report.pivot, report.axis)),
    )?;
    let x = raised.image_of(on)?;
    let side = Side::of_point(&line, frame.to_2d(x))?;
    // How the raise moved `on`: square to the raised plane, off ℓ.
    let velocity = cross(report.axis, sub(x, report.pivot));
    let toward_front = dot(velocity, raised.poses()[f].normal()) > 0.0;
    let letter = if toward_front == same_sense {
        Valley
    } else {
        Mountain
    };
    Some(SpatialFold::new(on, line, side, letter, turn))
}

/// What the round trips found.
#[derive(Debug, Default)]
struct RoundTrips {
    /// Plain folds the flat kernel lands.
    folds: usize,
    /// Of those, the ones the flat kernel also precreases.
    precreased: usize,
    raises: usize,
    /// Raised to a 3D state through Edit's gate.
    raised: usize,
    /// Raised states the full gate rebuilds from their parts unchanged.
    rebuilt: usize,
    /// Raised states the thick-layer oracle realises.
    realised: usize,
    finished_equal: usize,
    returned_equal: usize,
    /// Refusals and results that are not the plan's, with where.
    failures: Vec<String>,
    /// Refusal codes, by what was refused.
    codes: BTreeMap<(&'static str, &'static str), usize>,
}

impl RoundTrips {
    fn fail(&mut self, what: String) {
        self.failures.push(what);
    }

    fn refused(&mut self, stage: &'static str, refused: &SpatialRefused, at: String) {
        *self.codes.entry((stage, refused.code())).or_default() += 1;
        self.fail(format!(
            "{at}: {stage} refused as {}: {refused}",
            refused.code()
        ));
    }
}

/// Exit criterion 2 over the first `sequences` sequences per seed of the
/// digest campaign (see the module docs).
fn round_trips(sequences: u64) -> RoundTrips {
    let mut tally = RoundTrips::default();
    let mut rng = Rng::new(0x3d_f01d);
    campaign(sequences, |seed, sequence, step| {
        let (Op::Fold(op), Outcome::Landed(direct)) = (&step.op, &step.outcome) else {
            return;
        };
        tally.folds += 1;
        let precrease = step.parent.precrease(op).ok();
        if precrease.is_some() {
            tally.precreased += 1;
        }
        let random = drawn_turn(&mut rng, 1.0, 179.0);
        for raise_by in [turn(15.0), turn(90.0), turn(165.0), random] {
            let at = || {
                format!(
                    "seed {seed} sequence {sequence} step {} raised {}°",
                    step.parent.step() + 1,
                    raise_by.degrees()
                )
            };
            tally.raises += 1;
            let Some(raise) = SpatialFold::from_plain(&step.parent, op, raise_by) else {
                tally.fail(format!("{}: no 3D op", at()));
                continue;
            };
            let (raised, report) = match FoldParent::Flat(&step.parent).fold(&raise) {
                Ok(landed) => match landed.state {
                    Normalised::Spatial(raised) => (raised, landed.report),
                    Normalised::Flat { .. } => {
                        tally.fail(format!("{}: the raise landed flat", at()));
                        continue;
                    }
                },
                Err(refused) => {
                    tally.refused("raise", &refused, at());
                    continue;
                }
            };
            tally.raised += 1;
            match rebuilt_differs(&raised) {
                None => tally.rebuilt += 1,
                Some(why) => tally.fail(format!("{}: {why}", at())),
            }
            match oracle_problems(&raised) {
                None => tally.realised += 1,
                Some(problem) => tally.fail(format!("{}: the oracle: {problem}", at())),
            }
            let rest = Turn::from_units(Turn::FULL.units() - raise_by.units())
                .unwrap_or_else(|| unreachable!());
            let parent = FoldParent::Spatial(&raised);
            for (stage, by, same_sense, want) in [
                ("finish", rest, true, Some(direct.state.parts())),
                (
                    "return",
                    raise_by,
                    false,
                    precrease.as_ref().map(|p| p.state.parts()),
                ),
            ] {
                let Some(want) = want else {
                    continue;
                };
                let Some(after) = after_raise(&raised, &report, by, same_sense) else {
                    tally.fail(format!("{}: no {stage} op", at()));
                    continue;
                };
                match parent.fold(&after) {
                    Ok(landed) => match landed.state {
                        Normalised::Flat {
                            state,
                            rebase: None,
                        } => {
                            let want = at_step(want, state.step());
                            if *state.parts() == want
                                && format!("{:?}", state.parts()) == format!("{want:?}")
                            {
                                if stage == "finish" {
                                    tally.finished_equal += 1;
                                } else {
                                    tally.returned_equal += 1;
                                }
                            } else {
                                tally.fail(format!("{}: the {stage} differs", at()));
                            }
                        }
                        _ => {
                            tally.fail(format!("{}: the {stage} did not land flat in place", at()))
                        }
                    },
                    Err(refused) => tally.refused(stage, &refused, at()),
                }
            }
        }
    });
    tally
}

fn assert_round_trips(tally: &RoundTrips) {
    eprintln!(
        "{} plain folds ({} also precreased): {} raises, {} raised to a 3D state \
         ({} rebuilt unchanged, {} realised by the oracle); {} finished to the flat fold, \
         {} returned to the precrease; {} failures",
        tally.folds,
        tally.precreased,
        tally.raises,
        tally.raised,
        tally.rebuilt,
        tally.realised,
        tally.finished_equal,
        tally.returned_equal,
        tally.failures.len()
    );
    for ((stage, code), n) in &tally.codes {
        eprintln!("  {stage} refused as {code}: {n}");
    }
    for failure in tally.failures.iter().take(40) {
        eprintln!("  {failure}");
    }
    assert!(tally.folds > 0);
    assert!(
        tally.failures.is_empty(),
        "{} failures",
        tally.failures.len()
    );
    assert_eq!(tally.raised, tally.raises);
    assert_eq!(tally.rebuilt, tally.raised);
    assert_eq!(tally.realised, tally.raised);
    assert_eq!(tally.finished_equal, tally.raises);
    assert_eq!(tally.returned_equal, 4 * tally.precreased);
}

/// Exit criterion 2 on a sample: the first three sequences of each seed.
#[test]
fn raised_then_finished_or_returned_is_the_flat_fold_or_the_precrease_on_a_sample() {
    assert_round_trips(&round_trips(3));
}

/// Exit criterion 2 over the whole digest campaign.
#[test]
#[ignore = "a campaign; run with --release --ignored"]
fn raised_then_finished_or_returned_is_the_flat_fold_or_the_precrease_on_the_campaign() {
    assert_round_trips(&round_trips(400));
}

// ---------------------------------------------------------------------------
// 3D folds on 3D parents
// ---------------------------------------------------------------------------

/// Codes that name a defect, never the input: none may come back. A
/// degenerate split is a crease between moving and staying paper off the
/// fold line, a tear, which the held-paper rule must have named first (plan,
/// "Held paper"); the flat campaign holds the flat kernel to the same
/// (`tests/random.rs`, `random_campaign`). The rest are checks of the gates
/// that only a landing gone wrong fails: the order's shape (validity 5),
/// the open angles, a full fold's hinge, a crease's faces, and Edit's
/// closure of the landed angles, which held paper and the hinge update must
/// keep.
const DEFECTS: [&str; 15] = [
    "internal",
    "prediction_mismatch",
    "hinge_mismatch",
    "face_map",
    "plane_off_placement",
    "degenerate_split",
    "order_missing_pairs",
    "order_across_planes",
    "order_unknown_face",
    "open_unknown_crease",
    "open_not_folded",
    "hinge_orientation",
    "crease_face_count",
    "vertex_closure",
    "loop_not_closed",
];

/// A drawn fold of a 3D state.
struct Drawn {
    /// `line`, or a fold that stands clicked beside its crease (`stands
    /// beside`) or on any face of the crease's planes (`stands clicked`).
    kind: &'static str,
    /// A fold that stands can be refused before it is a fold.
    op: Result<SpatialFold, SpatialRefused>,
    /// For a fold that stands: its crease, and the angle it sets it to.
    sets: Option<(EdgeId, i64)>,
}

/// A drawn fold of a 3D state: one time in five, a fold that stands (an
/// open crease, set to a random signed angle, ±180° or 0 one time in five,
/// moving the flap clicked: half the time on one of the crease's faces, the
/// other half on any face of a plane one of them lies in); otherwise a fold
/// in the plane of a random face along a line through two of that plane's
/// vertex images (so it is snapped through them, as the flat campaign's
/// lines through landmarks are), a random side and letter, and a turn that
/// is 180° three times in ten, otherwise uniform in [1°, 179°]. Every fold
/// carries `up`, for one that lies flat off the table (D5). None when the
/// draw has nothing to fold along.
fn drawn_fold(state: &SpatialState, rng: &mut Rng) -> Option<Drawn> {
    let parts = state.parts();
    let open: Vec<EdgeId> = parts.open.keys().copied().collect();
    if rng.chance(0.2)
        && let Some(edge) = rng.pick(&open)
    {
        let crease = parts.creases.iter().find(|c| c.id == edge)?;
        let [a, b] = crease.vertices.map(|v| parts.vertices[v.0 as usize]);
        let mid = [(a[0] + b[0]) / 2.0, (a[1] + b[1]) / 2.0];
        let beside = rng.chance(0.5);
        let on = if beside {
            // A point just off the crease's middle, on either side.
            let (dx, dy) = (b[0] - a[0], b[1] - a[1]);
            let length = dx.hypot(dy);
            let sign = if rng.chance(0.5) { 1.0 } else { -1.0 };
            let off = 1e-3 * sign / length;
            [mid[0] - dy * off, mid[1] + dx * off]
        } else {
            // Inside a face of a plane one of the crease's faces lies in.
            let planes: Vec<usize> = parts
                .faces
                .iter()
                .enumerate()
                .filter(|(_, face)| {
                    let n = face.ring.len();
                    (0..n).any(|i| {
                        let side = [face.ring[i], face.ring[(i + 1) % n]];
                        side == crease.vertices || side == [crease.vertices[1], crease.vertices[0]]
                    })
                })
                .map(|(f, _)| state.plane_of()[f])
                .collect();
            let near: Vec<usize> = (0..parts.faces.len())
                .filter(|&f| planes.contains(&state.plane_of()[f]))
                .collect();
            let f = rng.pick(&near)?;
            let ring: Vec<Point> = parts.faces[f]
                .ring
                .iter()
                .map(|v| parts.vertices[v.0 as usize])
                .collect();
            convex::centroid(&ring)?
        };
        let full = i64::from(FoldAngle::FULL_UNITS);
        let target = if rng.chance(0.2) {
            [-full, 0, full][rng.below(3)]
        } else {
            ((rng.next_f64() * 2.0 - 1.0) * full as f64).round() as i64
        };
        return Some(Drawn {
            kind: if beside {
                "stands beside"
            } else {
                "stands clicked"
            },
            op: FoldParent::Spatial(state)
                .crease_fold(on, mid, target)
                .map(|op| op.with_up(UpSide::Front)),
            sets: Some((edge, target)),
        });
    }
    let f = rng.below(parts.faces.len());
    let view = state.plane_view_of(parts.faces[f].id)?;
    let images: Vec<Point> = view.vertex_images().iter().map(|&(_, p)| p).collect();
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
    let side = if rng.chance(0.5) {
        Side::Positive
    } else {
        Side::Negative
    };
    let letter = if rng.chance(0.5) {
        Letter::Valley
    } else {
        Letter::Mountain
    };
    let by = if rng.chance(0.3) {
        Turn::FULL
    } else {
        drawn_turn(rng, 1.0, 179.0)
    };
    Some(Drawn {
        kind: "line",
        op: Ok(SpatialFold::new(on, line, side, letter, by)
            .with_seed(Seed::All)
            .with_up(UpSide::Front)),
        sets: None,
    })
}

/// Whether a landed fold set crease `edge` to `target`: its hinge ends at
/// it, or at the full fold Edit's flat snap takes it to.
fn sets_crease(report: &SpatialFoldReport, edge: EdgeId, target: i64) -> bool {
    let full = i64::from(FoldAngle::FULL_UNITS);
    let snapped = target != 0 && FoldAngle::snaps_to_full(target.unsigned_abs() as u32);
    let wanted = if snapped {
        target.signum() * full
    } else {
        target
    };
    report
        .hinges
        .iter()
        .any(|hinge| hinge.edge == edge && hinge.to == wanted)
}

/// What the random 3D campaign found.
#[derive(Debug, Default)]
struct Campaign3d {
    /// Raised states the chains started from.
    chains: usize,
    folds: usize,
    made_spatial: usize,
    made_flat: usize,
    /// Every outcome by the kind of fold drawn ([`Drawn::kind`]) and its
    /// code: `made` or the refusal's.
    outcomes: BTreeMap<(&'static str, &'static str), usize>,
    /// The most 3D folds one chain made in turn on 3D parents.
    deepest: usize,
    most_faces: usize,
    most_planes: usize,
    most_open: usize,
    /// States made that the full gate does not rebuild, or the oracle does
    /// not realise, and refusals that name a defect.
    failures: Vec<String>,
    digest: u64,
}

/// The random 3D campaign over the first `sequences` sequences per seed
/// (see the module docs).
fn random_3d(sequences: u64) -> Campaign3d {
    let mut tally = Campaign3d::default();
    let mut hasher = DefaultHasher::new();
    let mut rng = Rng::new(0x3d_3d_3d);
    campaign(sequences, |seed, sequence, step| {
        let (Op::Fold(op), Outcome::Landed(_)) = (&step.op, &step.outcome) else {
            return;
        };
        if !rng.chance(0.25) {
            return;
        }
        let Some(raise) =
            SpatialFold::from_plain(&step.parent, op, drawn_turn(&mut rng, 1.0, 179.0))
        else {
            return;
        };
        let Ok(landed) = FoldParent::Flat(&step.parent).fold(&raise) else {
            return;
        };
        let Normalised::Spatial(mut state) = landed.state else {
            return;
        };
        tally.chains += 1;
        // Up to three folds made in turn, in at most eight draws: a refused
        // fold leaves the chain where it was.
        let mut depth = 0;
        for draw in 1..=8 {
            if depth == 3 {
                break;
            }
            let Some(Drawn { kind, op, sets }) = drawn_fold(&state, &mut rng) else {
                continue;
            };
            tally.folds += 1;
            let at = format!(
                "seed {seed} sequence {sequence} step {} draw {draw}",
                step.parent.step() + 1
            );
            let outcome = op.and_then(|op| {
                format!("{op:?}").hash(&mut hasher);
                FoldParent::Spatial(&state).fold(&op)
            });
            match outcome {
                Ok(landed) => {
                    *tally.outcomes.entry((kind, "made")).or_default() += 1;
                    if let Some((edge, target)) = sets
                        && !sets_crease(&landed.report, edge, target)
                    {
                        tally.failures.push(format!(
                            "{at}: crease {edge} is not set to {target}: {:?}",
                            landed.report.hinges
                        ));
                    }
                    depth += 1;
                    tally.deepest = tally.deepest.max(depth);
                    format!("{:?}", landed.report).hash(&mut hasher);
                    match landed.state {
                        Normalised::Spatial(next) => {
                            format!("{:?}", next.parts()).hash(&mut hasher);
                            tally.made_spatial += 1;
                            tally.most_faces = tally.most_faces.max(next.parts().faces.len());
                            tally.most_planes = tally.most_planes.max(next.planes().len());
                            tally.most_open = tally.most_open.max(next.parts().open.len());
                            if let Some(why) = rebuilt_differs(&next) {
                                tally.failures.push(format!("{at}: {why}"));
                            }
                            if let Some(problem) = oracle_problems(&next) {
                                tally.failures.push(format!("{at}: the oracle: {problem}"));
                            }
                            state = next;
                        }
                        Normalised::Flat {
                            state: flat,
                            rebase,
                        } => {
                            format!("{:?} {rebase:?}", flat.parts()).hash(&mut hasher);
                            tally.made_flat += 1;
                            if let Err(refusal) = State::make(flat.parts().clone()) {
                                tally.failures.push(format!(
                                    "{at}: the flat gate refuses it rebuilt: {refusal}"
                                ));
                            }
                            match SpatialState::make(SpatialParts::from_state(&flat)) {
                                Ok(as_3d) => {
                                    if let Some(problem) = oracle_problems(&as_3d) {
                                        tally
                                            .failures
                                            .push(format!("{at}: flat, the oracle: {problem}"));
                                    }
                                }
                                Err(refusal) => tally.failures.push(format!(
                                    "{at}: Edit's gate refuses the flat result: {refusal}"
                                )),
                            }
                            break;
                        }
                    }
                }
                Err(refused) => {
                    format!("{refused:?}").hash(&mut hasher);
                    let code = refused.code();
                    *tally.outcomes.entry((kind, code)).or_default() += 1;
                    if DEFECTS.contains(&code) {
                        tally
                            .failures
                            .push(format!("{at}: refused as {code}, a defect: {refused}"));
                    }
                }
            }
        }
    });
    tally.digest = hasher.finish();
    tally
}

fn assert_random_3d(tally: &Campaign3d) {
    eprintln!(
        "3D folds on 3D parents: {} chains, {} folds ({} made 3D, {} made flat, up to {} deep); \
         states up to {} faces, {} planes and {} open creases; {} failures; digest {:016x}",
        tally.chains,
        tally.folds,
        tally.made_spatial,
        tally.made_flat,
        tally.deepest,
        tally.most_faces,
        tally.most_planes,
        tally.most_open,
        tally.failures.len(),
        tally.digest
    );
    for ((kind, code), n) in &tally.outcomes {
        eprintln!("  {kind} {code}: {n}");
    }
    for failure in tally.failures.iter().take(40) {
        eprintln!("  {failure}");
    }
    assert!(tally.folds > 0);
    assert!(tally.made_spatial > 0, "no 3D fold on a 3D parent landed");
    assert!(
        tally.failures.is_empty(),
        "{} failures",
        tally.failures.len()
    );
}

/// The random 3D campaign on a sample: the first eight sequences of each
/// seed.
#[test]
fn random_3d_folds_on_3d_parents_on_a_sample() {
    assert_random_3d(&random_3d(8));
}

/// The random 3D campaign over the whole digest campaign, with its digest.
#[test]
#[ignore = "a campaign; run with --release --ignored"]
fn random_3d_folds_on_3d_parents_on_the_campaign() {
    assert_random_3d(&random_3d(400));
}
