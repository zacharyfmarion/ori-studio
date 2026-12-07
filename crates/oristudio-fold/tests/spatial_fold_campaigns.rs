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
//!   plain folds, raised to a random angle (90° one time in four), up to
//!   three drawn 3D folds in turn: on the plane of a random face along a
//!   line through two of its vertex images, along the line another plane
//!   cuts it in, along the up of a plane perpendicular to it (so paper there
//!   turns in its plane, `drawn_perpendicular`), or a fold that stands set
//!   to a random angle from a flap clicked in its crease's planes. The folds
//!   whose motion carried paper in a plane perpendicular to ℓ (stacked on
//!   staying paper there, and so sliding, or beside it), met a wall or
//!   stopped edge on are counted by verdict (`motion_cases`). On the digest
//!   campaign's states none slides, meets a wall or stops edge on: the paper
//!   the perpendicular draw carries turns beside the paper that stays,
//!   stacked on none of it. So the campaign also folds **strip chains**
//!   (`spatial_support::strip_chain`, the hand-built parents of
//!   `tests/spatial_fold_sliding.rs`, one per sequence drawn from their
//!   families, `drawn_strip_layout`), where carried paper lies stacked on
//!   paper that stays in a plane perpendicular to the fold line: a panel
//!   turned about e1 by a random turn, or any of the draws above
//!   (`drawn_strip_fold`). There the folds slide, stop at walls and stop
//!   edge on. Every state made is rebuilt from its parts through the full
//!   gate (Edit's included; a flat one through the flat gate, and Edit's on
//!   its parts read in 3D) and realised by the thick-layer oracle; so is
//!   every refused fold's `stop_at` fix, landed (`stop_lands`); every fold
//!   that stands it makes sets its crease to the angle asked for; every
//!   refusal is one of the engine's typed refusals, never a defect; and a
//!   digest of every op and outcome is printed to compare between builds.
//! - **The reach each way**: on random located lines on the campaign's 3D
//!   states, the fold by any turn is made exactly when the reach allows it
//!   and the landing accepts it.
//! - **Native against wasm** (plan, "Determinism"): the verdict lines of the
//!   campaign's 3D folds, printed by a native test and by the same lines
//!   under `wasm-bindgen-test`, to compare.
//! - **Cost at the face cap** (plan, "Cost"): a timing of the reach and the
//!   whole fold at 4,096 faces, ignored.
//!
//! All but the timing run on the digest campaign's sequences
//! (`tests/random.rs`, `campaign_digest`: seeds 2 to 5, 12 steps, at most
//! 160 faces). The first three run a sample on every `cargo test`, the whole
//! campaign ignored:
//! `cargo test -p oristudio-fold --features kernel --release --test spatial_fold_campaigns -- --ignored --nocapture`.

#![cfg(feature = "kernel")]

mod payload;
mod spatial_support;
mod support;
mod thick;

use std::collections::BTreeMap;
use std::hash::{DefaultHasher, Hash, Hasher};

use oristudio_fold::motion::Start;
use oristudio_fold::random::{Op, Outcome, Rng, Sequence, Step};
use oristudio_fold::spatial::Vec3;
use oristudio_fold::{
    CreaseMotion, EdgeId, FoldAngle, FoldParent, Letter, Normalised, Seed, Side, SpatialFold,
    SpatialFoldReport, SpatialParts, SpatialRefusal, SpatialRefused, SpatialState, State, Turn,
    UpSide, WayReach,
};
use oristudio_geometry::{Line, convex};
use spatial_support::strip_chain::{
    C_POCKET, FoldBack, HANGING, Layout, POCKET, PRECREASE, WM, WS, chords, parent_or,
};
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

/// A 3D state's scene payload checked (`payload::checked`), every state the
/// campaigns make: none when it holds, otherwise why not.
fn payload_problems(state: &SpatialState, case: &str) -> Option<String> {
    std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| {
        payload::checked(state, case);
    }))
    .err()
    .map(|e| {
        e.downcast_ref::<String>()
            .cloned()
            .or_else(|| e.downcast_ref::<&str>().map(|s| s.to_string()))
            .unwrap_or_else(|| "the payload check panicked".to_string())
    })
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
    /// Raised states whose scene payload holds (`payload::checked`).
    payloads: usize,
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
            match payload_problems(&raised, &at()) {
                None => tally.payloads += 1,
                Some(problem) => tally.fail(format!("{}: the payload: {problem}", at())),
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
         ({} rebuilt unchanged, {} realised by the oracle, {} payloads checked); \
         {} finished to the flat fold, {} returned to the precrease; {} failures",
        tally.folds,
        tally.precreased,
        tally.raises,
        tally.raised,
        tally.rebuilt,
        tally.realised,
        tally.payloads,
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
    assert_eq!(tally.payloads, tally.raised);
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
        let op = FoldParent::Spatial(state).crease_fold(on, mid, target);
        // The fold along a crease that moves what a step names, asked with
        // what a fold that stands stored before the side and the layers
        // could be chosen: the same fold wherever the fold that stands is one
        // (plan, "Swap and Layers along a crease"), so such a step replays
        // as it did.
        if let Ok(op) = &op {
            let moving = FoldParent::Spatial(state).crease_fold_moving(
                on,
                mid,
                target,
                &CreaseMotion::flap_at(on),
            );
            assert_eq!(
                moving.as_ref().ok(),
                Some(op),
                "on {on:?} along {mid:?} to {target}"
            );
        }
        return Some(Drawn {
            kind: if beside {
                "stands beside"
            } else {
                "stands clicked"
            },
            op: op.map(|op| op.with_up(UpSide::Front)),
            sets: Some((edge, target)),
        });
    }
    let (kind, op) = if rng.chance(0.25) {
        ("through", drawn_through(state, rng)?)
    } else if rng.chance(1.0 / 3.0)
        && let Some(op) = drawn_perpendicular(state, rng)
    {
        ("perpendicular", op)
    } else {
        ("line", drawn_line(state, rng)?)
    };
    let by = if rng.chance(0.3) {
        Turn::FULL
    } else {
        drawn_turn(rng, 1.0, 179.0)
    };
    Some(Drawn {
        kind,
        op: Ok(SpatialFold { turn: by, ..op }),
        sets: None,
    })
}

/// A located line where the plane of a face off the plane folded in cuts it
/// (#673's review: no other draw builds carried paper lying in a plane
/// through ℓ): a random face names Π, and the plane of a random face in
/// another plane cuts it along the line, read in Π's frame; a random side
/// and letter, every layer, with `up`, its turn a placeholder. When the
/// fold carries that face, the face lies in a plane through ℓ. None when the
/// two planes are parallel, or the draw names one plane.
fn drawn_through(state: &SpatialState, rng: &mut Rng) -> Option<SpatialFold> {
    let parts = state.parts();
    let n = parts.faces.len();
    let (f, g) = (rng.below(n), rng.below(n));
    if state.plane_of()[f] == state.plane_of()[g] {
        return None;
    }
    let frame = state.plane_view_of(parts.faces[g].id)?.frame();
    let pose = state.poses()[f];
    let normal = pose.normal();
    let point = pose.apply2(parts.vertices[parts.faces[f].ring.first()?.0 as usize]);
    let (a, b) = (dot(normal, frame.u), dot(normal, frame.v));
    let length = a.hypot(b);
    if length < 1e-3 {
        return None;
    }
    let line = Line::new(
        [a / length, b / length],
        dot(normal, sub(point, frame.origin)) / length,
    )?;
    let ring: Vec<Point> = parts.faces[g]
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
    Some(
        SpatialFold::new(on, line, side, letter, Turn::FULL)
            .with_seed(Seed::All)
            .with_up(UpSide::Front),
    )
}

/// A located line along the up of a plane perpendicular to the plane folded
/// in (#682's review: no draw built paper in a plane perpendicular to ℓ, so
/// no campaign reached sliding or walls): a random pair of perpendicular
/// planes (to Edit's angle bar, 1e-7), one of them Π, named by a random face
/// of it; ℓ through a random vertex image of Π along the other plane's up,
/// so that plane is perpendicular to ℓ and its paper, carried, turns
/// within it past the paper there that stays; a random side and letter,
/// every layer, with `up`, its turn a placeholder. None when no two planes
/// are perpendicular: the chains raised by 90° (`drawn_raise`) start with
/// such a pair. The paper it carries lies beside the paper that stays,
/// never stacked on it (`motion_cases`), so it reaches no sliding pair.
fn drawn_perpendicular(state: &SpatialState, rng: &mut Rng) -> Option<SpatialFold> {
    let parts = state.parts();
    let planes = state.planes();
    let pairs: Vec<(usize, usize)> = (0..planes.len())
        .flat_map(|i| (0..planes.len()).map(move |j| (i, j)))
        .filter(|&(i, j)| i != j && dot(planes[i].frame().up, planes[j].frame().up).abs() <= 1e-7)
        .collect();
    let (folded, other) = rng.pick(&pairs)?;
    let view = &planes[folded];
    let frame = view.frame();
    let up = planes[other].frame().up;
    let (a, b) = (dot(up, frame.u), dot(up, frame.v));
    let length = a.hypot(b);
    // ℓ meets the other plane at one point. Its paper on both sides of that
    // point is held there, unless the point is where two of its flaps part,
    // each hinged to Π on its own side: then one turns with Π's movers and
    // slides past the other, which stays. So ℓ passes, nine times in ten,
    // between such flaps (flaps of the other plane, its faces joined in it,
    // whose hinges to Π do not overlap along the line the planes meet in), or
    // failing those, through an end of a flap's hinges; otherwise through
    // any vertex of Π.
    let faces_of = |crease: &oristudio_fold::pattern::Crease| -> Vec<usize> {
        (0..parts.faces.len())
            .filter(|&f| {
                let ring = &parts.faces[f].ring;
                let n = ring.len();
                (0..n).any(|i| {
                    let side = [ring[i], ring[(i + 1) % n]];
                    side == crease.vertices || side == [crease.vertices[1], crease.vertices[0]]
                })
            })
            .collect()
    };
    // The other plane's flaps: its faces joined through creases in it.
    let mut flap: Vec<usize> = (0..parts.faces.len()).collect();
    fn root(flap: &mut [usize], mut x: usize) -> usize {
        while flap[x] != x {
            flap[x] = flap[flap[x]];
            x = flap[x];
        }
        x
    }
    let mut hinges: Vec<([oristudio_fold::pattern::VertexId; 2], usize)> = Vec::new();
    for crease in &parts.creases {
        let faces = faces_of(crease);
        let [f, g] = faces[..] else {
            continue;
        };
        let (pf, pg) = (state.plane_of()[f], state.plane_of()[g]);
        if pf == other && pg == other {
            let (a, b) = (root(&mut flap, f), root(&mut flap, g));
            flap[a.max(b)] = a.min(b);
        } else if parts.open.contains_key(&crease.id) && (pf, pg) == (folded, other) {
            hinges.push((crease.vertices, g));
        } else if parts.open.contains_key(&crease.id) && (pf, pg) == (other, folded) {
            hinges.push((crease.vertices, f));
        }
    }
    let flap: Vec<usize> = (0..flap.len()).map(|f| root(&mut flap, f)).collect();
    // ℓ along (a, b): its normal (−b, a), and each flap's hinges' span
    // along that normal, the line the two planes meet in.
    let normal = [-b / length, a / length];
    let mut spans: BTreeMap<usize, (f64, f64)> = BTreeMap::new();
    for &(vertices, q) in &hinges {
        for v in vertices {
            let Some(x) = view.vertex_image(v) else {
                continue;
            };
            let t = normal[0] * x[0] + normal[1] * x[1];
            let span = spans.entry(flap[q]).or_insert((t, t));
            *span = (span.0.min(t), span.1.max(t));
        }
    }
    let mut spans: Vec<(f64, f64)> = spans.into_values().collect();
    spans.sort_by(|p, q| p.0.total_cmp(&q.0));
    // Between flaps whose hinges do not overlap along it: their gap's
    // middle, or the point they share.
    let parting: Vec<f64> = spans
        .windows(2)
        .filter(|pair| pair[0].1 <= pair[1].0 + 1e-9)
        .map(|pair| (pair[0].1 + pair[1].0) / 2.0)
        .collect();
    let hinged: Vec<f64> = spans.iter().flat_map(|&(lo, hi)| [lo, hi]).collect();
    let images: Vec<f64> = view
        .vertex_images()
        .iter()
        .map(|&(_, p)| normal[0] * p[0] + normal[1] * p[1])
        .collect();
    let d = match (parting.is_empty(), hinged.is_empty()) {
        (false, _) if rng.chance(0.9) => rng.pick(&parting)?,
        (true, false) if rng.chance(0.9) => rng.pick(&hinged)?,
        _ => rng.pick(&images)?,
    };
    let line = Line::new(normal, d)?;
    let f = rng.pick(view.members())?;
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
    Some(
        SpatialFold::new(on, line, side, letter, Turn::FULL)
            .with_seed(Seed::All)
            .with_up(UpSide::Front),
    )
}

/// A chain's raise: 90° one time in four, which stands the raised paper in
/// a plane perpendicular to the table for the `perpendicular` draws
/// (`drawn_perpendicular`); otherwise uniform in [1°, 179°].
fn drawn_raise(rng: &mut Rng) -> Turn {
    if rng.chance(0.25) {
        turn(90.0)
    } else {
        drawn_turn(rng, 1.0, 179.0)
    }
}

/// What the motion check met in the fold `op` on `state`, read from what the
/// fold reports: `sliding` when it carried paper in a plane perpendicular to
/// ℓ stacked on paper there that stays, which the check judges per sheet
/// (`carried_across`; plan, "Sliding is per sheet"); `wall` when the stop
/// that refused it is a sliding sheet's wall (`Start::IntoWall`); `edge on`
/// when that stop is edge on. A stop is the reach's first crossing, or the
/// paper met at the hinges' limit, naming the faces the refusal names; a
/// refused fold's movers are those of the same fold to its stop's detent,
/// which is made. Paper carried in such a plane beside staying paper but
/// stacked on none of it is `carried across, stacked on nothing staying`:
/// it turns past that paper without touching it. Empty when the motion met
/// none of them (#689's review: counting paper carried beside staying paper
/// as sliding overstated what the campaign reaches).
fn motion_cases(
    state: &SpatialState,
    op: &SpatialFold,
    outcome: &Result<oristudio_fold::SpatialFolded, SpatialRefused>,
) -> Vec<&'static str> {
    let across = |report: &SpatialFoldReport| match carried_across(state, report) {
        (_, true) => Some("sliding"),
        (true, false) => Some("carried across, stacked on nothing staying"),
        (false, false) => None,
    };
    let mut cases = Vec::new();
    match outcome {
        Ok(landed) => cases.extend(across(&landed.report)),
        Err(refused) => {
            let (SpatialRefusal::SweepsThroughPaper { faces, .. }
            | SpatialRefusal::EdgeOnContact { faces }) = &refused.refusal
            else {
                return cases;
            };
            let Ok(way) = FoldParent::Spatial(state).reach(op).way(op.letter).clone() else {
                return cases;
            };
            let Some(stop) = [way.stop, way.at_limit]
                .into_iter()
                .flatten()
                .find(|stop| stop.faces == *faces)
            else {
                return cases;
            };
            let to_the_stop = stop.turn().and_then(|turn| {
                FoldParent::Spatial(state)
                    .fold(&SpatialFold { turn, ..op.clone() })
                    .ok()
            });
            cases.extend(to_the_stop.and_then(|made| across(&made.report)));
            if stop.start == Start::IntoWall {
                cases.push("wall");
            }
            if stop.edge_on {
                cases.push("edge on");
            }
        }
    }
    cases
}

/// ℓ of `op` on `state` in the model frame, a point and a unit direction,
/// and the plane it is folded in.
fn line_of(state: &SpatialState, op: &SpatialFold) -> Option<(Vec3, Vec3, usize)> {
    let id = state.face_at(op.on)?;
    let plane = state.plane_of()[state.face_position(id)?];
    let frame = state.plane_view_of(id)?.frame();
    let foot = op.line.foot();
    let d = op.line.direction();
    let p = frame.to_3d(foot);
    let q = frame.to_3d([foot[0] + d[0], foot[1] + d[1]]);
    let along = sub(q, p);
    let length = dot(along, along).sqrt();
    (length > 0.0).then(|| (p, thick::scale(along, 1.0 / length), plane))
}

/// Whether the face `id` of `state`, in a plane through the line `(p, d)`,
/// lies on both sides of the line in that plane, by more than the tolerance.
fn straddles(state: &SpatialState, id: oristudio_fold::FaceId, line: (Vec3, Vec3, usize)) -> bool {
    let (p, d, _) = line;
    let Some(f) = state.face_position(id) else {
        return false;
    };
    let pose = state.poses()[f];
    let across = cross(pose.normal(), d);
    let (lo, hi) = state.parts().faces[f].ring.iter().fold(
        (f64::INFINITY, f64::NEG_INFINITY),
        |(lo, hi), v| {
            let s = dot(
                sub(pose.apply2(state.parts().vertices[v.0 as usize]), p),
                across,
            );
            (lo.min(s), hi.max(s))
        },
    );
    lo < -1e-6 && hi > 1e-6
}

/// Whether the face `id` of `state` lies in a plane through the line
/// `(p, d)`, off the plane `folded` the fold is made in: its plane holds the
/// line within Edit's angle bar and the tolerance.
fn through_line(
    state: &SpatialState,
    id: oristudio_fold::FaceId,
    line: (Vec3, Vec3, usize),
) -> bool {
    let (p, d, folded) = line;
    let Some(f) = state.face_position(id) else {
        return false;
    };
    if state.plane_of()[f] == folded {
        return false;
    }
    let pose = state.poses()[f];
    let normal = pose.normal();
    dot(normal, d).abs() <= 1e-7
        && state.parts().faces[f].ring.iter().all(|v| {
            let x = pose.apply2(state.parts().vertices[v.0 as usize]);
            dot(normal, sub(x, p)).abs() <= 1e-6
        })
}

/// A located line on a 3D state: in the plane of a random face, through two
/// of that plane's vertex images, a random side and letter, every layer
/// there, with `up`; its turn a placeholder, the full fold. None when the
/// draw has nothing to fold along.
fn drawn_line(state: &SpatialState, rng: &mut Rng) -> Option<SpatialFold> {
    let parts = state.parts();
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
    Some(
        SpatialFold::new(on, line, side, letter, Turn::FULL)
            .with_seed(Seed::All)
            .with_up(UpSide::Front),
    )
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
    /// The `through` draws (`drawn_through`) by whether paper lying in a
    /// plane through ℓ took part, and how: carried by a fold made, or the
    /// moving face of the motion's stop.
    through: BTreeMap<String, usize>,
    /// The folds whose motion carried paper in a plane perpendicular to ℓ
    /// (sliding when stacked on staying paper there), met a wall or stopped
    /// edge on (`motion_cases`), by the kind of fold drawn, what it met and
    /// its verdict.
    motion: BTreeMap<String, usize>,
    /// 3D states whose scene payload holds (`payload::checked`): every chain
    /// start, every 3D state made and every flat one read in 3D.
    payloads: usize,
    /// Strip chain layouts Edit's gate refused as parents.
    strip_parents_refused: usize,
    /// Refused folds whose `stop_at` fix was landed and checked
    /// (`stop_lands`).
    stops: usize,
    /// Of those, the stops the oracle realises only at a plane bar wide
    /// enough for a face-on detent's unit (`stop_lands`), and how each one's
    /// crossing started.
    stops_split_by_the_oracles_plane_bar: usize,
    split_stops: BTreeMap<String, usize>,
    digest: u64,
}

impl Campaign3d {
    /// The payload check on a state the campaign made.
    fn payload(&mut self, state: &SpatialState, at: &str) {
        match payload_problems(state, at) {
            None => self.payloads += 1,
            Some(problem) => self.failures.push(format!("{at}: the payload: {problem}")),
        }
    }
}

/// What the `through` draw `op` did on `state`: whether a face lying in a
/// plane through ℓ was carried by the fold made, or was the moving face the
/// motion stopped it at, and the outcome's code.
fn through_case(
    state: &SpatialState,
    op: &SpatialFold,
    outcome: &Result<oristudio_fold::SpatialFolded, SpatialRefused>,
) -> String {
    let Some(line) = line_of(state, op) else {
        return "no line".to_string();
    };
    match outcome {
        Ok(landed) => {
            let through: Vec<oristudio_fold::FaceId> = landed
                .report
                .carried
                .iter()
                .copied()
                .filter(|&id| through_line(state, id, line))
                .collect();
            if through.iter().any(|&id| straddles(state, id, line)) {
                "made, carrying paper in a plane through the line, across it".to_string()
            } else if !through.is_empty() {
                "made, carrying paper in a plane through the line".to_string()
            } else {
                "made".to_string()
            }
        }
        Err(refused) => match &refused.refusal {
            SpatialRefusal::SweepsThroughPaper { faces, .. }
            | SpatialRefusal::EdgeOnContact { faces }
                if through_line(state, faces[0], line) =>
            {
                format!(
                    "refused as {}, the moving face in a plane through the line",
                    refused.code()
                )
            }
            _ => format!("refused as {}", refused.code()),
        },
    }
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
        let Some(raise) = SpatialFold::from_plain(&step.parent, op, drawn_raise(&mut rng)) else {
            return;
        };
        let Ok(landed) = FoldParent::Flat(&step.parent).fold(&raise) else {
            return;
        };
        let Normalised::Spatial(state) = landed.state else {
            return;
        };
        let at = format!(
            "seed {seed} sequence {sequence} step {}",
            step.parent.step() + 1
        );
        chain(&mut tally, &mut hasher, &mut rng, state, &at, drawn_fold);
    });
    // Strip chains: carried paper stacked on paper that stays, in a plane
    // perpendicular to the fold line.
    for chain_index in 0..sequences {
        let layout = drawn_strip_layout(&mut rng);
        format!("{layout:?}").hash(&mut hasher);
        let state = match parent_or(layout) {
            Ok(state) => state,
            Err(refusal) => {
                tally.strip_parents_refused += 1;
                refusal.hash(&mut hasher);
                continue;
            }
        };
        let at = format!("strip chain {chain_index} ({layout:?})");
        chain(
            &mut tally,
            &mut hasher,
            &mut rng,
            state,
            &at,
            drawn_strip_fold,
        );
    }
    tally.digest = hasher.finish();
    tally
}

/// One chain of the random 3D campaign from the 3D state `state`, named
/// `at`: up to three folds made in turn, in at most eight draws by `draw`,
/// each checked, counted and hashed (see the module docs). A refused fold
/// leaves the chain where it was.
fn chain(
    tally: &mut Campaign3d,
    hasher: &mut DefaultHasher,
    rng: &mut Rng,
    mut state: SpatialState,
    at: &str,
    draw: fn(&SpatialState, &mut Rng) -> Option<Drawn>,
) {
    tally.chains += 1;
    tally.payload(&state, &format!("{at} raised"));
    {
        // Hashed as the campaign's chains always were, through a borrow.
        let mut hasher = &mut *hasher;
        let mut depth = 0;
        for drawn in 1..=8 {
            if depth == 3 {
                break;
            }
            let Some(Drawn { kind, op, sets }) = draw(&state, rng) else {
                continue;
            };
            tally.folds += 1;
            let at = format!("{at} draw {drawn}");
            let drawn = op.as_ref().ok().cloned();
            let outcome = op.and_then(|op| {
                format!("{op:?}").hash(&mut hasher);
                FoldParent::Spatial(&state).fold(&op)
            });
            if kind == "through"
                && let Some(op) = &drawn
            {
                *tally
                    .through
                    .entry(through_case(&state, op, &outcome))
                    .or_default() += 1;
            }
            if let Some(op) = &drawn {
                let verdict = match &outcome {
                    Ok(_) => "made".to_string(),
                    Err(refused) => format!("refused as {}", refused.code()),
                };
                for case in motion_cases(&state, op, &outcome) {
                    *tally
                        .motion
                        .entry(format!("{kind} {case}: {verdict}"))
                        .or_default() += 1;
                }
            }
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
                            tally.payload(&next, &at);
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
                                    tally.payload(&as_3d, &format!("{at}, flat"));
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
                    if let Some(op) = &drawn {
                        stop_lands(tally, &state, op, &refused, &at);
                    }
                }
            }
        }
    }
}

/// A refused fold's stop, sampled (plan, "The detent"): the turn a refusal
/// offers as `stop_at` lands, and what it makes is rebuilt by Edit's gate
/// from its parts and realised by the thick-layer oracle (a flat result
/// through the flat gate), as every state the campaign makes is. Not hashed:
/// the digest is the drawn folds'.
fn stop_lands(
    tally: &mut Campaign3d,
    state: &SpatialState,
    op: &SpatialFold,
    refused: &SpatialRefused,
    at: &str,
) {
    let Some(turn) = refused.fixes.iter().find_map(|fix| match fix {
        oristudio_fold::Fix::StopAt { turn } => Turn::from_units(*turn),
        _ => None,
    }) else {
        return;
    };
    tally.stops += 1;
    match FoldParent::Spatial(state).fold(&SpatialFold { turn, ..op.clone() }) {
        Ok(made) => match made.state {
            Normalised::Spatial(next) => {
                if let Some(why) = rebuilt_differs(&next) {
                    tally.failures.push(format!("{at}: its stop: {why}"));
                }
                if let Some(problem) = oracle_problems(&next) {
                    // A stop's detent can leave the moving paper within
                    // Edit's coplanar band of other paper (a unit, 1.7e-9
                    // rad, from a face-on moment, or at a contact where two
                    // planes nearly meet), where Edit groups the planes (its
                    // bar is 1e-7 rad) and the oracle's own plane bar, 1e-9
                    // rad, can split them. Its checks are asked again at a
                    // plane bar of a tenth of Edit's, and those stops are
                    // counted by how their crossing started.
                    let unit_wide = thick::Bars {
                        plane_angle: 1e-8,
                        plane_distance: 1e-7,
                        ..thick::Bars::DEFAULT
                    };
                    let again =
                        thick::realise_with(next.parts(), next.poses(), next.plane_of(), unit_wide);
                    if again.is_clean() {
                        tally.stops_split_by_the_oracles_plane_bar += 1;
                        let start = match FoldParent::Spatial(state).reach(op).way(op.letter) {
                            Ok(way) => format!("{:?}", way.stop.as_ref().map(|stop| stop.start)),
                            Err(refused) => format!("the way refused as {}", refused.code()),
                        };
                        *tally.split_stops.entry(start).or_default() += 1;
                    } else {
                        tally.failures.push(format!(
                            "{at}: its stop ({}, turn {}), the oracle: {problem}; \
                             at a plane bar of 1e-8 rad: {:?}",
                            refused.code(),
                            turn.units(),
                            again.problems.first()
                        ));
                    }
                }
            }
            Normalised::Flat { state: flat, .. } => {
                if let Err(refusal) = State::make(flat.parts().clone()) {
                    tally.failures.push(format!(
                        "{at}: its stop, the flat gate refuses it rebuilt: {refusal}"
                    ));
                }
            }
        },
        Err(again) => tally.failures.push(format!(
            "{at}: the stop offered as a fix is refused as {}",
            again.code()
        )),
    }
}

/// A strip chain's layout (`spatial_support::strip_chain`, the hand-built
/// parent of `tests/spatial_fold_sliding.rs`): one of its families, C lying
/// on D (on precreased paper, on plain paper, inside or over a pocket D's
/// end makes, with D's end folded back past C, with C's end folded under C
/// around D, with D's end hanging), or beside it (Ws at 260°), each place a
/// family names drawn about its own.
fn drawn_strip_layout(rng: &mut Rng) -> Layout {
    fn near(rng: &mut Rng, x: f64, by: f64) -> f64 {
        x + by * (2.0 * rng.next_f64() - 1.0)
    }
    match rng.below(7) {
        0 => Layout {
            precrease: Some(near(rng, PRECREASE + 0.02, 0.02)),
            ..Layout::S1
        },
        1 => Layout {
            precrease: None,
            ..Layout::S1
        },
        2 => Layout {
            ws: 260.0,
            precrease: None,
            stacked: false,
            ..Layout::S1
        },
        3 => {
            let at = near(rng, POCKET, 0.01);
            Layout::pocket(at, rng.chance(0.5))
        }
        4 => Layout {
            fold_back: Some(FoldBack::FAR),
            ..Layout::S1
        },
        5 => Layout {
            precrease: None,
            c_pocket: Some(near(rng, C_POCKET, 0.01)),
            ..Layout::S1
        },
        _ => Layout {
            precrease: None,
            hanging: Some(near(rng, HANGING, 0.02)),
            ..Layout::S1
        },
    }
}

/// A drawn fold of a strip chain: one time in two, a panel turned about e1
/// in its own plane (Wm, carrying C in the table over or beside D, or Ws
/// with G and D), a random letter, by a turn uniform in [1°, 315°], which
/// takes it past its hinges' limit or into paper some of the time;
/// otherwise [`drawn_fold`]'s, its kind named for the strip.
fn drawn_strip_fold(state: &SpatialState, rng: &mut Rng) -> Option<Drawn> {
    if rng.chance(0.5) {
        let on = if rng.chance(0.5) { WM } else { WS };
        let letter = if rng.chance(0.5) {
            Letter::Valley
        } else {
            Letter::Mountain
        };
        let degrees = 1.0 + 314.0 * rng.next_f64();
        let [_, (a, b), ..] = chords();
        let parent = FoldParent::Spatial(state);
        let image = |p: Point| parent.plane_image(on, p).ok();
        let line = Line::from_points(image(a)?, image(b)?)?;
        let side = Side::of_point(&line, image(on)?)?;
        return Some(Drawn {
            kind: "strip about e1",
            op: Ok(SpatialFold::new(on, line, side, letter, turn(degrees)).with_up(UpSide::Front)),
            sets: None,
        });
    }
    let drawn = drawn_fold(state, rng)?;
    Some(Drawn {
        kind: match drawn.kind {
            "line" => "strip line",
            "through" => "strip through",
            "perpendicular" => "strip perpendicular",
            "stands beside" => "strip stands beside",
            "stands clicked" => "strip stands clicked",
            other => other,
        },
        ..drawn
    })
}

fn assert_random_3d(tally: &Campaign3d) {
    eprintln!(
        "3D folds on 3D parents: {} chains, {} folds ({} made 3D, {} made flat, up to {} deep); \
         states up to {} faces, {} planes and {} open creases; {} payloads checked; \
         {} strip parents refused; {} stops landed and checked ({} realised at a unit-wide \
         plane bar); {} failures; digest {:016x}",
        tally.chains,
        tally.folds,
        tally.made_spatial,
        tally.made_flat,
        tally.deepest,
        tally.most_faces,
        tally.most_planes,
        tally.most_open,
        tally.payloads,
        tally.strip_parents_refused,
        tally.stops,
        tally.stops_split_by_the_oracles_plane_bar,
        tally.failures.len(),
        tally.digest
    );
    for ((kind, code), n) in &tally.outcomes {
        eprintln!("  {kind} {code}: {n}");
    }
    for (case, n) in &tally.through {
        eprintln!("  through: {case}: {n}");
    }
    for (case, n) in &tally.motion {
        eprintln!("  motion: {case}: {n}");
    }
    for (start, n) in &tally.split_stops {
        eprintln!("  a stop the oracle splits at its own plane bar, starting {start}: {n}");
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
    // What the strip chains are for (#705, task item 4): sliding folds made,
    // folds stopped at walls, and stops edge on.
    for (case, verdict) in [
        ("sliding", "made"),
        ("wall", "refused as fold_sweeps_through_paper"),
        ("edge on", "refused as edge_on_contact"),
    ] {
        assert!(
            motion_reached(tally, case, verdict) > 0,
            "no fold reached the motion check's {case} case and was {verdict}"
        );
    }
}

/// How many of the campaign's folds met the motion check's `case`
/// (`motion_cases`: `sliding`, `wall`, `edge on`) and were `verdict`, by
/// every draw.
fn motion_reached(tally: &Campaign3d, case: &str, verdict: &str) -> usize {
    tally
        .motion
        .iter()
        .filter(|(key, _)| {
            key.split_once(": ").is_some_and(|(drawn, made)| {
                drawn.ends_with(&format!(" {case}")) && made == verdict
            })
        })
        .map(|(_, n)| n)
        .sum()
}

/// The random 3D campaign on a sample: the first thirteen sequences of each
/// seed, enough that the strip chains reach every motion case.
#[test]
fn random_3d_folds_on_3d_parents_on_a_sample() {
    assert_random_3d(&random_3d(13));
}

/// The random 3D campaign over the whole digest campaign, with its digest.
#[test]
#[ignore = "a campaign; run with --release --ignored"]
fn random_3d_folds_on_3d_parents_on_the_campaign() {
    assert_random_3d(&random_3d(400));
}

// ---------------------------------------------------------------------------
// The reach each way
// ---------------------------------------------------------------------------

/// What the reach property found.
#[derive(Debug, Default)]
struct ReachTally {
    /// 3D states lines were drawn on.
    states: usize,
    lines: usize,
    /// Each way's answer: `refused`, `whole`, `stopped` or `edge on`; and
    /// `short extent` for a way whose hinges allow less than a half turn (a
    /// crease standing on the line).
    ways: BTreeMap<&'static str, usize>,
    /// Each fold made by a turn, by where the turn is against the reach and
    /// what came back.
    turns: BTreeMap<&'static str, usize>,
    failures: Vec<String>,
}

impl ReachTally {
    fn count(map: &mut BTreeMap<&'static str, usize>, key: &'static str) {
        *map.entry(key).or_default() += 1;
    }
}

/// The fold of `located`'s line by `letter` and `units`, a plain fold.
fn located_fold(located: &SpatialFold, letter: Letter, units: u32) -> Option<SpatialFold> {
    Some(SpatialFold {
        letter,
        turn: Turn::from_units(units)?,
        ..located.clone()
    })
}

/// The reach one way against folds by turns drawn about its limit (see
/// [`reach_property`]); a fold it makes within the limit, 3D, for the chain.
#[allow(clippy::too_many_arguments)]
fn check_way(
    tally: &mut ReachTally,
    parent: FoldParent<'_>,
    located: &SpatialFold,
    letter: Letter,
    way: &Result<WayReach, SpatialRefused>,
    rng: &mut Rng,
    at: &str,
    next: &mut Option<SpatialState>,
) {
    let full = Turn::FULL.units();
    let way = match way {
        Err(refused) => {
            ReachTally::count(&mut tally.ways, "refused");
            let units = 1 + rng.below(full as usize) as u32;
            let Some(op) = located_fold(located, letter, units) else {
                return;
            };
            match parent.fold(&op) {
                Ok(_) => tally.failures.push(format!(
                    "{at} {letter:?}: the reach refused, the fold by {units} made"
                )),
                Err(e) if e.refusal != refused.refusal => tally.failures.push(format!(
                    "{at} {letter:?}: the reach refused as {}, the fold by {units} as {}",
                    refused.code(),
                    e.code()
                )),
                Err(_) => ReachTally::count(&mut tally.turns, "refused as the reach"),
            }
            return;
        }
        Ok(way) => way,
    };
    ReachTally::count(
        &mut tally.ways,
        match &way.stop {
            None => "whole",
            Some(stop) if stop.edge_on => "edge on",
            Some(_) => "stopped",
        },
    );
    if way.extent < full {
        ReachTally::count(&mut tally.ways, "short extent");
    }
    if way.at_limit.is_some() {
        ReachTally::count(&mut tally.ways, "meets paper at its limit");
    }
    let limit = way.limit();
    let mut turns = Vec::new();
    if limit > 0 {
        turns.push(1 + rng.below(limit as usize) as u32);
        turns.push(limit);
    }
    turns.push(limit + 1);
    if way.extent > limit + 1 {
        turns.push(limit + 1 + rng.below((way.extent - limit) as usize) as u32);
    }
    turns.push(way.extent + 1);
    for units in turns {
        let Some(op) = located_fold(located, letter, units) else {
            continue;
        };
        let result = parent.fold(&op);
        let fail = |why: String| format!("{at} {letter:?} by {units} (limit {limit}): {why}");
        if units <= limit {
            match result {
                Ok(landed) => {
                    ReachTally::count(&mut tally.turns, "within, made");
                    if let Normalised::Spatial(state) = landed.state
                        && next.is_none()
                        && rng.chance(0.5)
                    {
                        *next = Some(state);
                    }
                }
                Err(e)
                    if matches!(e.code(), "fold_sweeps_through_paper" | "folds_past_flat")
                        || way.stop.as_ref().is_some_and(|s| e.refusal == s.refusal()) =>
                {
                    tally
                        .failures
                        .push(fail(format!("refused as {}", e.code())))
                }
                Err(_) => ReachTally::count(&mut tally.turns, "within, the landing refused"),
            }
        } else if units <= way.extent {
            match (result, &way.stop) {
                (Err(e), Some(stop)) if e.refusal == stop.refusal() => {
                    ReachTally::count(&mut tally.turns, "past the stop, refused at it")
                }
                (Ok(_), _) => tally.failures.push(fail("made".to_string())),
                (Err(e), _) => tally.failures.push(fail(format!("refused as {e}"))),
            }
        } else {
            // Clear to the extent, the fold past it is refused at the paper
            // the reach says it meets there, or as the hinge folding past
            // flat when it names none.
            match (result, &way.stop, &way.at_limit) {
                (Err(e), None, Some(met)) if e.refusal == met.refusal() => ReachTally::count(
                    &mut tally.turns,
                    "past the extent, refused at the paper met there",
                ),
                (Err(e), None, None) if e.code() == "folds_past_flat" => {
                    ReachTally::count(&mut tally.turns, "past the extent, folds past flat")
                }
                (Err(e), Some(_), None)
                    if matches!(
                        e.code(),
                        "folds_past_flat" | "fold_sweeps_through_paper" | "edge_on_contact"
                    ) =>
                {
                    ReachTally::count(&mut tally.turns, "past the extent, refused")
                }
                (Ok(_), ..) => tally
                    .failures
                    .push(fail("made past the extent".to_string())),
                (Err(e), _, met) => tally.failures.push(fail(format!(
                    "refused as {} ({e}), the reach meeting {:?} at the limit",
                    e.code(),
                    met.as_ref().map(|m| (m.faces, m.detent))
                ))),
            }
        }
    }
}

/// The reach each way against the fold (`FoldParent::reach`; plan, "One run
/// per located line"), over 3D states the random 3D campaign's way: from a
/// quarter of the digest campaign's landed plain folds, raised to a random
/// angle, up to four located lines in turn (`drawn_line`), each state the
/// last made by a fold within a reach. Each way's fold, by a random turn up
/// to its limit and by the limit itself, is made or refused by the landing
/// (never by the motion or the hinges); by the unit past it, and by a random
/// turn past it within the extent, it is refused at the reach's stop; past
/// the extent, by the hinges, and for a way clear to its limit exactly at
/// the paper the reach says it meets there (`at_limit`), or as folding past
/// flat when it names none. A way the reach refuses is refused alike by the
/// fold.
fn reach_property(sequences: u64) -> ReachTally {
    let mut tally = ReachTally::default();
    let mut rng = Rng::new(0x07ea_c4ed);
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
        for draw in 1..=4 {
            tally.states += 1;
            let Some(located) = drawn_line(&state, &mut rng) else {
                continue;
            };
            tally.lines += 1;
            let at = format!(
                "seed {seed} sequence {sequence} step {} draw {draw}",
                step.parent.step() + 1
            );
            let parent = FoldParent::Spatial(&state);
            let reach = parent.reach(&located);
            let mut next = None;
            for letter in [Letter::Valley, Letter::Mountain] {
                check_way(
                    &mut tally,
                    parent,
                    &located,
                    letter,
                    reach.way(letter),
                    &mut rng,
                    &at,
                    &mut next,
                );
            }
            if let Some(next) = next {
                state = next;
            }
        }
    });
    tally
}

fn assert_reach(tally: &ReachTally) {
    eprintln!(
        "the reach each way: {} states, {} located lines; {} failures",
        tally.states,
        tally.lines,
        tally.failures.len()
    );
    for (kind, n) in &tally.ways {
        eprintln!("  way {kind}: {n}");
    }
    for (kind, n) in &tally.turns {
        eprintln!("  turn {kind}: {n}");
    }
    for failure in tally.failures.iter().take(40) {
        eprintln!("  {failure}");
    }
    assert!(tally.lines > 0);
    assert!(
        tally.failures.is_empty(),
        "{} failures",
        tally.failures.len()
    );
}

/// The reach property on a sample: the first two sequences of each seed.
#[test]
fn the_fold_by_any_turn_agrees_with_the_reach_each_way_on_a_sample() {
    let tally = reach_property(2);
    assert_reach(&tally);
    assert!(tally.ways.get("stopped").copied().unwrap_or(0) > 0);
}

/// The reach property over the whole digest campaign.
#[test]
#[ignore = "a campaign; run with --release --ignored"]
fn the_fold_by_any_turn_agrees_with_the_reach_each_way_on_the_campaign() {
    assert_reach(&reach_property(400));
}

// ---------------------------------------------------------------------------
// Native against wasm (plan, "Determinism")
// ---------------------------------------------------------------------------

/// How many sequences per seed the wasm comparison folds: about 600 folds.
const WASM_SAMPLE: u64 = 24;

/// The random 3D campaign's kind of folds over the first `sequences`
/// sequences per seed (the same draws as `random_3d`, none of its checks),
/// each chain drawn from a generator of its own, so that a chain that goes
/// another way in one build leaves the rest as they were: one line each,
/// where, the draw, its line's bits, the outcome (its code, or a digest of
/// the state made), and the reach the fold's way has, its stop's exact angle
/// in bits, its detent and its faces. Native and wasm print the same lines
/// when every state, verdict and stop angle agrees, to the bit.
fn verdict_lines(sequences: u64) -> Vec<String> {
    let mut lines = Vec::new();
    let mut chain = 0u64;
    campaign(sequences, |seed, sequence, step| {
        let (Op::Fold(op), Outcome::Landed(_)) = (&step.op, &step.outcome) else {
            return;
        };
        chain += 1;
        let mut rng = Rng::new(0x3d_3d_3d ^ chain.wrapping_mul(0x9e37_79b9_7f4a_7c15));
        if !rng.chance(0.25) {
            return;
        }
        let Some(raise) = SpatialFold::from_plain(&step.parent, op, drawn_raise(&mut rng)) else {
            return;
        };
        let Ok(landed) = FoldParent::Flat(&step.parent).fold(&raise) else {
            return;
        };
        let Normalised::Spatial(state) = landed.state else {
            return;
        };
        let at = format!("{seed} {sequence} {}", step.parent.step() + 1);
        verdict_chain(&mut lines, &mut rng, state, &at, drawn_fold);
    });
    // The strip chains, each from a generator of its own.
    for chain_index in 0..sequences {
        let mut rng = Rng::new(0x5_7219 ^ chain_index.wrapping_mul(0x9e37_79b9_7f4a_7c15));
        let layout = drawn_strip_layout(&mut rng);
        let at = format!("strip {chain_index}");
        match parent_or(layout) {
            Ok(state) => verdict_chain(&mut lines, &mut rng, state, &at, drawn_strip_fold),
            Err(refusal) => lines.push(format!("{at}: the parent refused as {refusal}")),
        }
    }
    lines
}

/// One chain's verdict lines (see [`verdict_lines`]), from the 3D state
/// `state`, named `at`, its folds drawn by `draw`.
fn verdict_chain(
    lines: &mut Vec<String>,
    rng: &mut Rng,
    mut state: SpatialState,
    at: &str,
    draw: fn(&SpatialState, &mut Rng) -> Option<Drawn>,
) {
    {
        let mut depth = 0;
        for drawn in 1..=8 {
            if depth == 3 {
                break;
            }
            let Some(Drawn { kind, op, .. }) = draw(&state, rng) else {
                continue;
            };
            let at = format!("{at} {drawn} {kind}");
            let Ok(op) = op else {
                lines.push(format!("{at}: not a fold"));
                continue;
            };
            let at = format!(
                "{at} line {:016x} {:016x} {:016x}",
                op.line.n[0].to_bits(),
                op.line.n[1].to_bits(),
                op.line.d.to_bits()
            );
            let parent = FoldParent::Spatial(&state);
            let reach = match parent.reach(&op).way(op.letter) {
                Ok(way) => match &way.stop {
                    Some(stop) => format!(
                        "extent {} stop {:016x} detent {} faces {:?} edge on {}",
                        way.extent,
                        stop.angle.to_bits(),
                        stop.detent,
                        stop.faces,
                        stop.edge_on
                    ),
                    None => format!("extent {} whole", way.extent),
                },
                Err(refused) => format!("refused {}", refused.code()),
            };
            match parent.fold(&op) {
                Ok(landed) => {
                    depth += 1;
                    let mut hasher = DefaultHasher::new();
                    format!("{:?}", landed.report).hash(&mut hasher);
                    match landed.state {
                        Normalised::Spatial(next) => {
                            format!("{:?}", next.parts()).hash(&mut hasher);
                            lines.push(format!("{at}: made 3D {:016x}; {reach}", hasher.finish()));
                            state = next;
                        }
                        Normalised::Flat {
                            state: flat,
                            rebase,
                        } => {
                            format!("{:?} {rebase:?}", flat.parts()).hash(&mut hasher);
                            lines
                                .push(format!("{at}: made flat {:016x}; {reach}", hasher.finish()));
                            break;
                        }
                    }
                }
                Err(refused) => lines.push(format!("{at}: {refused:?}; {reach}")),
            }
        }
    }
}

/// The native side of the wasm comparison: its lines, to diff against the
/// wasm side's (`wasm-pack test --node --release crates/oristudio-fold
/// --features kernel --test spatial_fold_campaigns`).
#[test]
#[ignore = "the native side of the wasm comparison; run with --release --ignored --nocapture"]
fn the_random_3d_campaigns_verdicts_native() {
    let lines = verdict_lines(WASM_SAMPLE);
    for line in &lines {
        println!("VERDICT {line}");
    }
    println!("VERDICTS {}", lines.len());
}

/// The wasm side of the comparison, the same lines as the native side's.
#[cfg(target_arch = "wasm32")]
mod in_wasm {
    use wasm_bindgen_test::{console_log, wasm_bindgen_test};

    #[wasm_bindgen_test]
    fn the_random_3d_campaigns_verdicts_in_wasm() {
        let lines = super::verdict_lines(super::WASM_SAMPLE);
        for line in &lines {
            console_log!("VERDICT {line}");
        }
        console_log!("VERDICTS {}", lines.len());
    }
}

// ---------------------------------------------------------------------------
// Cost at the face cap (plan, "Cost")
// ---------------------------------------------------------------------------

/// The square precreased on an `n × n` grid and both diagonal families
/// through its points (4n² faces), folded in half twice and along a
/// diagonal: the box-pleating shape of real models near the face cap.
/// Precreases or folds the engine refuses are skipped. A copy of the motion
/// timing's grid state (`tests/motion/real.rs`, `grid_state` with both
/// families), which belongs to the motion test crate and needs its geometry
/// and oracle modules.
fn face_cap_grid(n: usize) -> State {
    use oristudio_fold::{Direction, PlainFold};
    let mut state = square();
    let step = 1.0 / n as f64;
    let precrease = |state: State, line: Option<Line>| match line {
        Some(line) => state
            .precrease(&PlainFold::new(line, Side::Positive, Direction::Valley))
            .map_or(state.clone(), |folded| folded.state),
        None => state,
    };
    for k in 1..n {
        let t = k as f64 * step;
        state = precrease(state, Line::from_point_direction([t, 0.0], [0.0, 1.0]));
        state = precrease(state, Line::from_point_direction([0.0, t], [1.0, 0.0]));
    }
    let span = n as i64 - 1;
    for k in -span..=span {
        let t = k as f64 * step;
        state = precrease(state, Line::from_point_direction([t, 0.0], [1.0, 1.0]));
    }
    for k in 1..=(2 * span + 1) {
        let t = k as f64 * step;
        state = precrease(state, Line::from_point_direction([t, 0.0], [1.0, -1.0]));
    }
    for (point, direction, letter) in [
        ([0.5, 0.0], [0.0, 1.0], Direction::Valley),
        ([0.0, 0.5], [1.0, 0.0], Direction::Mountain),
        ([0.0, 0.0], [1.0, 1.0], Direction::Valley),
    ] {
        let Some(line) = Line::from_point_direction(point, direction) else {
            continue;
        };
        if let Ok(folded) = state.fold(&PlainFold::new(line, Side::Positive, letter)) {
            state = folded.state;
        }
    }
    state
}

/// The fastest of three runs of `f`, in milliseconds, and its last result.
fn fastest<T>(mut f: impl FnMut() -> T) -> (f64, T) {
    let mut best = f64::INFINITY;
    let mut last = None;
    for _ in 0..3 {
        let start = std::time::Instant::now();
        let out = f();
        best = best.min(start.elapsed().as_secs_f64() * 1e3);
        last = Some(out);
    }
    (best, last.unwrap_or_else(|| unreachable!()))
}

/// The 3D fold at the face cap: on the 4,096-face grid state, a flap of
/// every layer raised 90° (a flat parent, whose motion check prepares every
/// polygon and tests no pair); then, on the 3D state it makes, a fold along
/// the line parallel to the hinge halfway across each plane's paper, each
/// side of it (a 3D parent: on the standing flap its tip, or the rest of it
/// with the base it carries; on the table the far base, turning toward the
/// flap, or the near base with the flap standing on it). Each is timed as
/// the reach (the motion check both ways through 180°, with the closure and
/// the split it needs) and as the whole fold by 60° (the landing and Edit's
/// gate besides). The fastest of three runs; single thread.
#[test]
#[ignore = "a timing; run with --release --ignored --nocapture --test-threads=1"]
fn the_3d_fold_with_the_motion_at_the_face_cap() {
    let flat = face_cap_grid(32);
    eprintln!("the grid state: {} faces", flat.faces().len());
    let inside = flat
        .faces()
        .first()
        .and_then(|face| {
            let ring: Vec<Point> = face
                .ring
                .iter()
                .map(|v| flat.vertices()[v.0 as usize])
                .collect();
            convex::centroid(&ring)
        })
        .unwrap_or_else(|| unreachable!());
    let raise = SpatialFold::new(
        inside,
        x_eq_line(0.125),
        Side::Negative,
        Letter::Valley,
        turn(90.0),
    )
    .with_up(UpSide::Front);
    let parent = FoldParent::Flat(&flat);
    let (reach_ms, reach) = fastest(|| parent.reach(&raise));
    let (fold_ms, landed) = fastest(|| parent.fold(&raise));
    eprintln!(
        "a flat parent's raise: reach {reach_ms:.2} ms (valley {}), fold {fold_ms:.2} ms ({})",
        reading(&reach.valley),
        outcome(&landed)
    );
    let Ok(made) = landed else {
        return;
    };
    let Normalised::Spatial(raised) = made.state else {
        eprintln!("the raise landed flat");
        return;
    };
    eprintln!(
        "the raised state: {} faces, {} planes",
        raised.parts().faces.len(),
        raised.planes().len()
    );
    let parent = FoldParent::Spatial(&raised);
    for (label, op) in parallel_folds(&raised, &made.report, turn(60.0)) {
        let (reach_ms, reach) = fastest(|| parent.reach(&op));
        let (fold_ms, folded) = fastest(|| parent.fold(&op));
        let moved = folded
            .as_ref()
            .map_or(0, |folded| folded.report.fold.analysis.moving.len());
        eprintln!(
            "{label}: reach {reach_ms:.2} ms (valley {}; mountain {}), \
             fold {fold_ms:.2} ms ({}, {moved} parent faces moved)",
            reading(&reach.valley),
            reading(&reach.mountain),
            outcome(&folded)
        );
    }
}

/// On each plane of `state` that holds the hinge `report` turned, the line
/// parallel to it halfway across that plane's paper, and the fold by `by` of
/// each side of it: the far side, and the near side, which carries the other
/// plane's paper with it. Labelled for the timing.
fn parallel_folds(
    state: &SpatialState,
    report: &SpatialFoldReport,
    by: Turn,
) -> Vec<(String, SpatialFold)> {
    let mut folds = Vec::new();
    for (k, view) in state.planes().iter().enumerate() {
        let frame = view.frame();
        let p = frame.to_2d(report.pivot);
        let q = frame.to_2d(add(report.pivot, report.axis));
        let d = [q[0] - p[0], q[1] - p[1]];
        // The plane holds ℓ when the hinge's unit axis reads unit in it.
        if (d[0].hypot(d[1]) - 1.0).abs() > 1e-9 {
            continue;
        }
        let n = [-d[1], d[0]];
        let c = n[0] * p[0] + n[1] * p[1];
        let Some(far) = view
            .vertex_images()
            .iter()
            .map(|&(_, x)| n[0] * x[0] + n[1] * x[1] - c)
            .max_by(|a, b| a.abs().total_cmp(&b.abs()))
        else {
            continue;
        };
        let Some(line) = Line::new(n, c + far / 2.0) else {
            continue;
        };
        let Some(on) = view.members().first().and_then(|&f| {
            let ring: Vec<Point> = state.parts().faces[f]
                .ring
                .iter()
                .map(|v| state.parts().vertices[v.0 as usize])
                .collect();
            convex::centroid(&ring)
        }) else {
            continue;
        };
        let (far_side, near_side) = if far > 0.0 {
            (Side::Positive, Side::Negative)
        } else {
            (Side::Negative, Side::Positive)
        };
        let plane = if frame.is_table() {
            "the table"
        } else {
            "the standing flap"
        };
        for (what, side) in [("far", far_side), ("near", near_side)] {
            folds.push((
                format!("plane {k} ({plane}), the {what} side"),
                SpatialFold::new(on, line, side, Letter::Valley, by).with_up(UpSide::Front),
            ));
        }
    }
    folds
}

/// The reach one way, read for the timing: the first crossing and the
/// hinges' extent, or the extent clear through, or the refusal's code.
fn reading(way: &Result<WayReach, SpatialRefused>) -> String {
    let degrees = |units: u32| f64::from(units) / f64::from(FoldAngle::UNITS_PER_DEGREE);
    match way {
        Ok(way) => match &way.stop {
            Some(stop) => format!(
                "crossing at {:.4}° of {}°",
                stop.angle.to_degrees(),
                degrees(way.extent)
            ),
            None => format!("clear through {}°", degrees(way.extent)),
        },
        Err(e) => e.code().to_string(),
    }
}

/// A fold's outcome, read for the timing: made, or the refusal's code.
fn outcome<T>(folded: &Result<T, SpatialRefused>) -> String {
    folded
        .as_ref()
        .map_or_else(|e| e.code().to_string(), |_| "made".to_string())
}

fn x_eq_line(c: f64) -> Line {
    Line::new([1.0, 0.0], c).unwrap_or_else(|| unreachable!())
}
