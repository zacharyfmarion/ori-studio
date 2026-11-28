//! SPIKE (reference only, never merged): exact motion checking against
//! 3,600-pose sampling (`implementation-plans/fold-3d-folds.md`, Phase 0,
//! exit criterion 5). Every test here is ignored; run them with
//!
//! ```sh
//! cargo test -p oristudio-fold --features spike_motion --release \
//!     --test spike_motion -- --ignored --nocapture
//! ```
#![cfg(feature = "spike_motion")]

use std::f64::consts::PI;
use std::time::Instant;

use oristudio_fold::random::{Outcome, Rng, Sequence};
use oristudio_fold::spike_motion::compare::{Tally, compare};
use oristudio_fold::spike_motion::real::{RealOptions, Turn, real_motion};
use oristudio_fold::spike_motion::synth::{self, Family};
use oristudio_fold::spike_motion::{
    Axis, Class, EdgeSolver, Mode, Motion, Options, Polygon, Start, Tolerances, check,
};

const POSES: u32 = 3600;

fn quad(id: u32, points: [[f64; 3]; 4]) -> Polygon {
    Polygon {
        id,
        points: points.to_vec(),
    }
}

/// A base folding about the y axis (its moving half at x > 0 lifting
/// towards +z), carrying a flap that stands at 90° on the line x = 0.8.
fn carried_flap(turn: f64, stationary: Vec<Polygon>) -> Motion {
    Motion {
        // Turning about −y lifts +x towards +z.
        axis: Axis {
            point: [0.0, 0.0, 0.0],
            direction: [0.0, -1.0, 0.0],
        },
        turn,
        moving: vec![
            quad(
                0,
                [
                    [0.0, 0.0, 0.0],
                    [1.0, 0.0, 0.0],
                    [1.0, 1.0, 0.0],
                    [0.0, 1.0, 0.0],
                ],
            ),
            quad(
                1,
                [
                    [0.8, 0.3, 0.0],
                    [0.8, 0.7, 0.0],
                    [0.8, 0.7, 0.3],
                    [0.8, 0.3, 0.3],
                ],
            ),
        ],
        stationary,
    }
}

fn table() -> Polygon {
    quad(
        10,
        [
            [-1.0, 0.0, 0.0],
            [0.0, 0.0, 0.0],
            [0.0, 1.0, 0.0],
            [-1.0, 1.0, 0.0],
        ],
    )
}

fn first(motion: &Motion) -> Option<oristudio_fold::spike_motion::Hit> {
    check(motion, &Options::first(Tolerances::COMPARE))
        .unwrap_or_else(|e| panic!("{e:?}"))
        .first_crossing
}

fn assert_samples_agree(motion: &Motion, label: &str) -> Tally {
    let (tally, report) = compared(motion, label);
    assert_eq!(
        tally.bugs(),
        0,
        "{label}: {}\n{:#?}\n{:#?}\n{:#?}\n{:#?}",
        tally.summary(),
        tally.sampled_only,
        tally.unsampled,
        tally.first_disagree,
        report.pairs
    );
    tally
}

#[test]
#[ignore]
fn a_carried_flap_at_90_degrees_is_clear() {
    let motion = carried_flap(PI / 2.0, vec![table()]);
    let report = check(&motion, &Options::diagnostic(Tolerances::COMPARE)).expect("check");
    assert_eq!(report.first_crossing, None);
    // The base and the table are both hinged on the axis, on opposite sides:
    // they meet only on it, and their planes meet face on only at π.
    assert_eq!(report.stats.axial_pairs, 1);
    assert!(report.coplanar_moments.is_empty());
    assert_samples_agree(&motion, "carried 90");
}

#[test]
#[ignore]
fn a_carried_flap_folded_flat_pierces_the_table() {
    // The flap's top edge (polar angle atan(0.3/0.8) about the axis) reaches
    // the table's plane, inside it, at π − atan(0.3/0.8). The end state only
    // touches: the flap hangs below the table from a line on it.
    let motion = carried_flap(PI, vec![table()]);
    let expected = PI - (0.3f64).atan2(0.8);
    let hit = first(&motion).expect("a crossing");
    assert!(
        (hit.angle - expected).abs() < 1e-12,
        "{hit:?} vs {expected}"
    );
    assert_eq!((hit.moving, hit.stationary), (1, 10));
    assert_eq!(hit.how, Start::Contact(Class::Genuine));
    assert_samples_agree(&motion, "carried 180");
}

#[test]
#[ignore]
fn a_carried_flap_sweeps_through_a_standing_wall_that_the_end_state_clears() {
    // A wall standing at x = −0.5, 0.7 high. The flap's top edge (radius
    // √(0.8² + 0.3²) about the axis) meets its plane at acos(−0.5 / r) −
    // atan(0.3/0.8), at height r·sin(…) < 0.7: inside the wall. At the end
    // (π) the flap hangs at x = −0.8 below the table's plane, clear of it.
    let wall = quad(
        20,
        [
            [-0.5, 0.2, 0.0],
            [-0.5, 0.8, 0.0],
            [-0.5, 0.8, 0.7],
            [-0.5, 0.2, 0.7],
        ],
    );
    let motion = carried_flap(PI, vec![wall.clone()]);
    let r = 0.8f64.hypot(0.3);
    let expected = (-0.5 / r).acos() - (0.3f64).atan2(0.8);
    let hit = first(&motion).expect("a crossing");
    assert!(
        (hit.angle - expected).abs() < 1e-12,
        "{hit:?} vs {expected}"
    );
    assert_eq!((hit.moving, hit.stationary), (1, 20));
    // The end state on its own: the turned flap and the wall do not cross.
    let end = carried_flap(PI, vec![wall]);
    let at_end = oristudio_fold::spike_motion::compare::detector_crossing_at(
        &end,
        1,
        0,
        PI,
        &Tolerances::COMPARE,
    );
    assert_eq!(
        at_end,
        Some(oristudio_fold::spike_motion::geom::Static::Clear)
    );
    assert_samples_agree(&motion, "carried wall");
}

#[test]
#[ignore]
fn a_flap_folding_onto_a_flap_standing_on_its_hinge_stops_there() {
    // Both hinged on the axis: they can only meet on it or when their planes
    // coincide. At 135° the moving flap lies flat on the standing one, and
    // past it would pass through it face on: the fold stops at the standing
    // flap's angle (D2, the angular rule's footprint test). The table, met
    // at 180°, is the landing.
    let standing = quad(
        30,
        [
            [0.0, 0.0, 0.0],
            [0.0, 1.0, 0.0],
            [-0.5, 1.0, 0.5],
            [-0.5, 0.0, 0.5],
        ],
    );
    let motion = Motion {
        axis: Axis {
            point: [0.0, 0.0, 0.0],
            direction: [0.0, -1.0, 0.0],
        },
        turn: PI,
        moving: vec![quad(
            0,
            [
                [0.0, 0.0, 0.0],
                [1.0, 0.0, 0.0],
                [1.0, 1.0, 0.0],
                [0.0, 1.0, 0.0],
            ],
        )],
        stationary: vec![standing, table()],
    };
    for tol in [Tolerances::COMPARE, Tolerances::FOLD] {
        let report = check(&motion, &Options::diagnostic(tol)).expect("check");
        let hit = report.first_crossing.expect("the standing flap stops it");
        assert!((hit.angle - 0.75 * PI).abs() < 1e-12, "{hit:?}");
        assert_eq!(
            (hit.moving, hit.stationary, hit.how),
            (0, 30, Start::PassThrough)
        );
        let at = report
            .coplanar_moments
            .iter()
            .map(|m| m.angle)
            .collect::<Vec<_>>();
        assert!(at.iter().any(|&a| (a - 0.75 * PI).abs() < 1e-9), "{at:?}");
        assert!(at.iter().any(|&a| (a - PI).abs() < 1e-9), "{at:?}");
        assert_eq!(report.stats.axial_pairs, 2);
    }
    assert_samples_agree(&motion, "standing hinge");
    // Folded only to 120° it never reaches the standing flap.
    let short = Motion {
        turn: 2.0 * PI / 3.0,
        ..motion
    };
    let report = check(&short, &Options::first(Tolerances::FOLD)).expect("check");
    assert_eq!(report.first_crossing, None);
    assert_samples_agree(&short, "standing hinge, 120°");
}

/// [`compare`], and first-crossing mode (the one that is timed) must give
/// diagnostic mode's first crossing and first touch.
fn compared(motion: &Motion, label: &str) -> (Tally, oristudio_fold::spike_motion::Report) {
    let (tally, report, _) = compare(motion, POSES, label).expect("compare");
    let first = check(motion, &Options::first(Tolerances::COMPARE)).expect("first");
    assert_eq!(
        first.first_crossing, report.first_crossing,
        "{label}: modes"
    );
    assert_eq!(
        first.first_touch, report.first_touch,
        "{label}: modes (touch)"
    );
    (tally, report)
}

fn synthetic(family: Family, count: u64, seed: u64) -> Tally {
    let mut tally = Tally::default();
    let mut tangents = 0;
    for i in 0..count {
        let (motion, built) = synth::motion(family, seed * 1_000_003 + i);
        if built.tangent.is_some() {
            tangents += 1;
        }
        let label = format!("{family:?} {i}");
        let (t, _) = compared(&motion, &label);
        tally.merge(t);
    }
    println!("{family:?} ({tangents} built tangent): {}", tally.summary());
    tally
}

fn print_problems(tally: &Tally) {
    for d in tally.sampled_only.iter().take(10) {
        println!("  sampled only: {d:?}");
    }
    for d in tally.unsampled.iter().take(10) {
        println!("  unsampled: {d:?}");
    }
    for d in tally.first_disagree.iter().take(10) {
        println!("  first: {d}");
    }
}

#[test]
#[ignore]
fn synthetic_motions_agree_with_sampling() {
    let count: u64 = std::env::var("SPIKE_MOTIONS")
        .ok()
        .and_then(|v| v.parse().ok())
        .unwrap_or(2000);
    let mut total = Tally::default();
    for (k, family) in [
        Family::General,
        Family::Hinged,
        Family::Carried,
        Family::Tangent,
    ]
    .into_iter()
    .enumerate()
    {
        let tally = synthetic(family, count, k as u64 + 1);
        print_problems(&tally);
        total.merge(tally);
    }
    println!("all synthetic: {}", total.summary());
    assert!(total.sampled_only.is_empty(), "sampled only");
    assert!(total.unsampled.is_empty(), "unsampled");
    assert!(total.first_disagree.is_empty(), "first crossing");
    assert_eq!(total.unexplained_starts, 0);
    assert_eq!(total.short_spans_unconfirmed, 0);
    assert_eq!(total.tangencies_unconfirmed, 0);
}

/// Campaign states with a landed fold and at least `least` faces: every
/// such step's parent from `sequences` sequences of the flat campaign.
fn campaign_parents_from(
    sequences: u64,
    steps: usize,
    max_faces: usize,
    least: usize,
) -> Vec<oristudio_fold::State> {
    let mut out = Vec::new();
    for seed in 0..sequences {
        let named = seed.wrapping_mul(0x2545_f491_4f6c_dd1d) ^ 0x3d_f01d;
        let drawn = Sequence::new(named, steps, max_faces).unwrap_or_else(|e| panic!("{e}"));
        for step in drawn {
            if matches!(step.outcome, Outcome::Landed(_)) && step.parent.faces().len() >= least {
                out.push(step.parent);
            }
        }
    }
    out
}

fn campaign_parents(sequences: u64, steps: usize, max_faces: usize) -> Vec<oristudio_fold::State> {
    campaign_parents_from(sequences, steps, max_faces, 10)
}

fn campaign(label: &str, options: RealOptions, sequences: u64, every: usize) -> Tally {
    let max_faces: usize = std::env::var("SPIKE_MAX_FACES")
        .ok()
        .and_then(|v| v.parse().ok())
        .unwrap_or(96);
    let parents = campaign_parents(sequences, 14, max_faces);
    let mut tally = Tally::default();
    let mut built = 0;
    let (mut standing, mut carried, mut faces, mut crossing, mut touching) = (0, 0, 0, 0, 0);
    let mut raised_motions = 0;
    for (i, parent) in parents.iter().enumerate().step_by(every) {
        let mut rng = Rng::new(0xf01d_3d00 ^ i as u64);
        let Some(real) = real_motion(parent, &mut rng, &options) else {
            continue;
        };
        built += 1;
        standing += real.standing;
        carried += real.carried;
        raised_motions += usize::from(real.standing + real.carried > 0);
        faces += real.motion.moving.len() + real.motion.stationary.len();
        let (t, report) = compared(&real.motion, &format!("{label} {i}"));
        crossing += usize::from(report.first_crossing.is_some());
        touching += usize::from(report.first_touch.is_some());
        tally.merge(t);
    }
    println!(
        "{label}: {built} motions from {} parents ({raised_motions} with raised flaps: \
         {standing} standing, {carried} carried), {faces} faces in all, {crossing} motions \
         crossing, {touching} touching; {}",
        parents.len(),
        tally.summary()
    );
    print_problems(&tally);
    tally
}

#[test]
#[ignore]
fn campaign_folds_agree_with_sampling() {
    let sequences: u64 = std::env::var("SPIKE_SEQUENCES")
        .ok()
        .and_then(|v| v.parse().ok())
        .unwrap_or(60);
    // The fold alone: every face on the table, which contains the axis.
    let flat = campaign(
        "flat parent, fold to π",
        RealOptions {
            draws: 12,
            standing: 0,
            carried: 0,
            turn: Turn::Flat,
        },
        sequences,
        1,
    );
    // Raised flaps standing and carried, the fold to a random angle.
    let raised = campaign(
        "raised flaps",
        RealOptions {
            draws: 160,
            standing: 3,
            carried: 2,
            turn: Turn::Random,
        },
        sequences,
        1,
    );
    for tally in [&flat, &raised] {
        assert!(tally.sampled_only.is_empty(), "sampled only");
        assert!(tally.unsampled.is_empty(), "unsampled");
        assert!(tally.first_disagree.is_empty(), "first crossing");
        assert_eq!(tally.unexplained_starts, 0);
        assert_eq!(tally.short_spans_unconfirmed, 0);
        assert_eq!(tally.tangencies_unconfirmed, 0);
    }
    // On a flat parent nothing but the axis and the planes ever meets.
    assert_eq!(flat.spans, 0);
}

/// The timing example's motions on grid states (typical and stress), at
/// sizes sampling can still afford, against sampling.
#[test]
#[ignore]
fn grid_motions_agree_with_sampling() {
    use oristudio_fold::spike_motion::real::{grid_for, grid_state, stress_motion};
    let options = RealOptions {
        draws: 200,
        standing: 3,
        carried: 2,
        turn: Turn::Random,
    };
    let sizes: Vec<usize> = std::env::var("SPIKE_GRID_SIZES")
        .ok()
        .map(|v| v.split(',').filter_map(|s| s.parse().ok()).collect())
        .unwrap_or_else(|| vec![50, 100, 250]);
    let per = 6;
    let mut total = Tally::default();
    for size in sizes {
        let (n, both) = grid_for(size);
        let state = grid_state(n, both).expect("grid");
        let (mut typical, mut stress) = (Tally::default(), Tally::default());
        let (mut t_built, mut s_built, mut s_crossing) = (0, 0, 0);
        for i in 0..(per * 6) as u64 {
            let mut rng = Rng::new(0x7133_0000 ^ ((size as u64) << 12) ^ i);
            if t_built < per
                && let Some(real) = real_motion(&state, &mut rng, &options)
            {
                let (t, _) = compared(&real.motion, &format!("grid {size} typical {i}"));
                typical.merge(t);
                t_built += 1;
            }
            if s_built < per
                && let Some(real) = stress_motion(&state, &mut rng, 200)
            {
                let (t, report) = compared(&real.motion, &format!("grid {size} stress {i}"));
                s_crossing += usize::from(report.first_crossing.is_some());
                stress.merge(t);
                s_built += 1;
            }
        }
        println!(
            "grid {size} ({} faces) typical: {}",
            state.faces().len(),
            typical.summary()
        );
        println!(
            "grid {size} stress ({s_crossing} of {s_built} crossing): {}",
            stress.summary()
        );
        print_problems(&typical);
        print_problems(&stress);
        total.merge(typical);
        total.merge(stress);
    }
    assert_eq!(total.bugs(), 0, "{}", total.summary());
}

/// Fold's band (`TOL`, 1e-6) against the near-exact one the comparison
/// uses: how far the stop angle moves, and how often the verdict changes.
#[test]
#[ignore]
fn folds_band_moves_the_stop_angle_little() {
    let options = RealOptions {
        draws: 160,
        standing: 3,
        carried: 2,
        turn: Turn::Random,
    };
    let mut motions: Vec<(String, Motion)> = Vec::new();
    for family in [
        Family::General,
        Family::Hinged,
        Family::Carried,
        Family::Tangent,
    ] {
        for i in 0..2000u64 {
            motions.push((format!("{family:?}"), synth::motion(family, 40_000 + i).0));
        }
    }
    for (i, parent) in campaign_parents(60, 14, 96).iter().enumerate() {
        let mut rng = Rng::new(0xba2d ^ i as u64);
        if let Some(real) = real_motion(parent, &mut rng, &options) {
            motions.push(("campaign".to_string(), real.motion));
        }
    }
    // Per source: motions, same verdict, crossing only near-exactly, only in
    // Fold's band, and the worst shift of a stop angle both see.
    let mut by: std::collections::BTreeMap<String, (usize, usize, usize, usize, f64)> =
        std::collections::BTreeMap::new();
    let mut examples = Vec::new();
    for (i, (source, motion)) in motions.iter().enumerate() {
        let exact = check(motion, &Options::first(Tolerances::COMPARE)).expect("compare");
        let fold = check(motion, &Options::first(Tolerances::FOLD)).expect("fold");
        let e = by.entry(source.clone()).or_default();
        e.0 += 1;
        match (exact.first_crossing, fold.first_crossing) {
            (None, None) => e.1 += 1,
            (Some(a), Some(b)) => {
                e.1 += 1;
                let shift = (a.angle - b.angle).abs();
                if shift > e.4 {
                    e.4 = shift;
                    if shift > 1e-4 {
                        examples.push(format!(
                            "{i} {source}: near-exact {a:?}, Fold's band {b:?} (shift {shift:.3e})"
                        ));
                    }
                }
            }
            (Some(a), None) => {
                e.2 += 1;
                examples.push(format!("{i} {source}: near-exact {a:?}, Fold's band none"));
            }
            (None, Some(b)) => {
                e.3 += 1;
                examples.push(format!("{i} {source}: near-exact none, Fold's band {b:?}"));
            }
        }
    }
    for (source, (n, same, exact_only, fold_only, worst)) in &by {
        println!(
            "{source}: {n} motions, {same} same verdict (worst stop-angle shift {worst:.3e} rad), \
             {exact_only} cross only near-exactly, {fold_only} only in Fold's band"
        );
    }
    for c in examples.iter().take(5) {
        println!("  {c}");
    }
}

/// The detector in Fold's band (`Tolerances::FOLD`, Edit's tolerances)
/// against an oracle in the same band, on the synthetic families and the
/// raised-flap campaign.
#[test]
#[ignore]
fn folds_band_agrees_with_sampling_in_folds_band() {
    use oristudio_fold::spike_motion::compare::compare_with;
    let count: u64 = std::env::var("SPIKE_MOTIONS")
        .ok()
        .and_then(|v| v.parse().ok())
        .unwrap_or(2000);
    let options = Options::diagnostic(Tolerances::FOLD);
    let mut total = Tally::default();
    for (k, family) in [
        Family::General,
        Family::Hinged,
        Family::Carried,
        Family::Tangent,
    ]
    .into_iter()
    .enumerate()
    {
        let mut tally = Tally::default();
        for i in 0..count {
            let (motion, _) = synth::motion(family, (k as u64 + 1) * 1_000_003 + i);
            let label = format!("{family:?} {i}");
            let (t, report, _) = compare_with(&motion, POSES, &label, &options).expect("compare");
            let first = check(&motion, &Options::first(Tolerances::FOLD)).expect("first");
            assert_eq!(
                first.first_crossing, report.first_crossing,
                "{label}: modes"
            );
            tally.merge(t);
        }
        println!("{family:?} in Fold's band: {}", tally.summary());
        print_problems(&tally);
        total.merge(tally);
    }
    let sequences: u64 = std::env::var("SPIKE_SEQUENCES")
        .ok()
        .and_then(|v| v.parse().ok())
        .unwrap_or(60);
    let raised = RealOptions {
        draws: 160,
        standing: 3,
        carried: 2,
        turn: Turn::Random,
    };
    let mut campaign = Tally::default();
    for (i, parent) in campaign_parents(sequences, 14, 96).iter().enumerate() {
        let mut rng = Rng::new(0xf01d_3d00 ^ i as u64);
        if let Some(real) = real_motion(parent, &mut rng, &raised) {
            let label = format!("campaign {i}");
            let (t, report, _) =
                compare_with(&real.motion, POSES, &label, &options).expect("compare");
            let first = check(&real.motion, &Options::first(Tolerances::FOLD)).expect("first");
            assert_eq!(
                first.first_crossing, report.first_crossing,
                "{label}: modes"
            );
            campaign.merge(t);
        }
    }
    println!("raised flaps in Fold's band: {}", campaign.summary());
    print_problems(&campaign);
    total.merge(campaign);
    println!("all in Fold's band: {}", total.summary());
    assert_eq!(total.bugs(), 0, "{}", total.summary());
}

/// The subdivision test's worst case (General motion 3): which root is
/// right, and how well-posed the edge equation is there.
#[test]
#[ignore]
fn probe_the_worst_subdivision_difference() {
    use oristudio_fold::spike_motion::geom::AxisFrame;
    use oristudio_fold::spike_motion::{Feature, edges, edges_degree2, subdivision_roots, trig1};
    let (motion, _) = synth::motion(Family::General, 80);
    let report = check(&motion, &Options::diagnostic(Tolerances::COMPARE)).expect("check");
    let hit = report.first_crossing.expect("a crossing");
    let pair = report
        .pairs
        .iter()
        .find(|p| {
            motion.moving[p.moving].id == hit.moving
                && motion.stationary[p.stationary].id == hit.stationary
        })
        .expect("the pair");
    let frame = AxisFrame::new(&motion.axis).expect("frame");
    for e in pair.events.iter().filter(|e| e.angle == hit.angle) {
        let Feature::Edges(i, j) = e.feature else {
            continue;
        };
        let a: Vec<_> = motion.moving[pair.moving]
            .points
            .iter()
            .map(|&p| frame.to_frame(p))
            .collect();
        let b: Vec<_> = motion.stationary[pair.stationary]
            .points
            .iter()
            .map(|&p| frame.to_frame(p))
            .collect();
        let (i, j) = (i as usize, j as usize);
        let (v0, v1) = (a[i], a[(i + 1) % a.len()]);
        let (w0, w1) = (b[j], b[(j + 1) % b.len()]);
        let (al, be, ga, scale) = edges(v0, v1, w0, w1);
        let r = al.hypot(be);
        let closed = trig1(al, be, ga, 1e-14 * scale, 0.0);
        let sub = subdivision_roots(&edges_degree2(v0, v1, w0, w1), 64, 24);
        let residual = |phi: f64| {
            oristudio_fold::spike_motion::edges_direct(v0, v1, w0, w1, phi).abs() / scale
        };
        let slope = |phi: f64| (-al * phi.sin() + be * phi.cos()).abs() / scale;
        println!(
            "edge {i} × {j}: −γ/R = {:.15}, R/scale = {:.3e}; closed {closed:?}; subdivision {sub:?}",
            -ga / r,
            r / scale
        );
        if let oristudio_fold::spike_motion::Roots::Angles(roots) = closed {
            for (phi, _) in roots.iter() {
                println!(
                    "  closed {phi:.15}: |T|/scale {:.3e}, |T'|/scale {:.3e}",
                    residual(phi),
                    slope(phi)
                );
            }
        }
        for (phi, _) in sub {
            println!("  subdivision {phi:.15}: |T|/scale {:.3e}", residual(phi));
        }
    }
}

/// The comparison has teeth: leave one class of contacts out and it reports
/// bugs, on the same motions that agree in full. Not all of them come from
/// sampling: a span the missing contact should have started then starts at
/// the edge of the window where the polygons reach each other's planes,
/// which for a vertex contact is that vertex's own ±band cut, within 1e-10
/// of the contact, so its poses still agree and only the detector's own
/// check (a span starting at no contact, "unexplained") sees it. Sampling
/// catches the edge contacts left out, and some of the stationary vertices.
#[test]
#[ignore]
fn leaving_a_contact_class_out_is_caught() {
    use oristudio_fold::spike_motion::Ablate;
    use oristudio_fold::spike_motion::compare::compare_with;
    for ablate in [
        Ablate::MovingVertices,
        Ablate::StationaryVertices,
        Ablate::Edges,
    ] {
        let options = Options {
            ablate,
            ..Options::diagnostic(Tolerances::COMPARE)
        };
        let mut tally = Tally::default();
        for family in [Family::General, Family::Hinged, Family::Carried] {
            for i in 0..400u64 {
                let (motion, _) = synth::motion(family, 9_000 + i);
                let (t, _, _) = compare_with(&motion, POSES, &format!("{family:?} {i}"), &options)
                    .expect("compare");
                tally.merge(t);
            }
        }
        println!(
            "without {ablate:?}: {} bugs; {}",
            tally.bugs(),
            tally.summary()
        );
        assert!(tally.bugs() > 0, "{ablate:?} left out and nothing noticed");
    }
}

#[test]
#[ignore]
fn the_plans_subdivision_finds_the_closed_form_answer() {
    let mut worst: f64 = 0.0;
    let mut worst_at = String::new();
    let mut checked = 0;
    let (mut t_closed, mut t_sub) = (0.0, 0.0);
    for family in [
        Family::General,
        Family::Hinged,
        Family::Carried,
        Family::Tangent,
    ] {
        for i in 0..500u64 {
            let (motion, _) = synth::motion(family, 77 + i);
            let closed = Options {
                mode: Mode::Diagnostic,
                edges: EdgeSolver::ClosedForm,
                ..Options::first(Tolerances::COMPARE)
            };
            let sub = Options {
                edges: EdgeSolver::Subdivision {
                    pieces: 64,
                    depth: 24,
                },
                ..closed
            };
            let t = Instant::now();
            let a = check(&motion, &closed).expect("closed");
            t_closed += t.elapsed().as_secs_f64();
            let t = Instant::now();
            let b = check(&motion, &sub).expect("subdivision");
            t_sub += t.elapsed().as_secs_f64();
            match (a.first_crossing, b.first_crossing) {
                (None, None) => {}
                (Some(x), Some(y)) => {
                    let d = (x.angle - y.angle).abs();
                    if d > worst {
                        worst = d;
                        // The contacts that start the closed form's span.
                        let starts: Vec<String> = a
                            .pairs
                            .iter()
                            .flat_map(|p| p.events.iter())
                            .filter(|e| e.angle == x.angle)
                            .map(|e| format!("{:?} tangent {}", e.feature, e.tangent))
                            .collect();
                        worst_at = format!("{family:?} {i} at {:.9}: {starts:?}", x.angle);
                    }
                    assert_eq!((x.moving, x.stationary), (y.moving, y.stationary));
                }
                (x, y) => panic!("{family:?} {i}: {x:?} vs {y:?}"),
            }
            checked += 1;
        }
    }
    println!(
        "{checked} motions: first crossings agree, worst difference {worst:.3e} rad ({worst_at}); \
         closed form {:.1} ms, subdivision {:.1} ms in all",
        t_closed * 1e3,
        t_sub * 1e3
    );
    // Both routes find the same roots to the rounding. (Before the
    // subdivision checked the derivative at full depth, it reported phantom
    // tangencies beside simple roots and differed by 5e-9 rad.)
    assert!(worst < 1e-12);
}

#[test]
#[ignore]
fn the_answer_does_not_depend_on_the_order_of_the_polygons() {
    let options = RealOptions {
        draws: 40,
        standing: 3,
        carried: 2,
        turn: Turn::Random,
    };
    use oristudio_fold::spike_motion::real::{grid_for, grid_state, stress_motion};
    let mut motions: Vec<Motion> = Vec::new();
    for (i, parent) in campaign_parents(60, 14, 96).iter().enumerate() {
        let mut rng = Rng::new(0xabc ^ i as u64);
        if let Some(real) = real_motion(parent, &mut rng, &options) {
            motions.push(real.motion);
        }
    }
    // Stacks of coincident layers: many exact ties.
    for size in [50, 100, 250] {
        let (n, both) = grid_for(size);
        let state = grid_state(n, both).expect("grid");
        for i in 0..12u64 {
            let mut rng = Rng::new(0x0d3e ^ ((size as u64) << 8) ^ i);
            if let Some(real) = stress_motion(&state, &mut rng, 200) {
                motions.push(real.motion);
            }
        }
    }
    let shuffle = |list: &mut Vec<Polygon>, rng: &mut Rng| {
        for k in (1..list.len()).rev() {
            list.swap(k, rng.below(k + 1));
        }
    };
    let mut compared = 0;
    let mut crossing = 0;
    for (i, motion) in motions.iter().enumerate() {
        let o = Options::first(Tolerances::COMPARE);
        let a = check(motion, &o).expect("a");
        let again = check(motion, &o).expect("again");
        assert_eq!(a, again, "{i}: not repeatable");
        let mut rng = Rng::new(0x5_4ff1e ^ i as u64);
        for _ in 0..3 {
            let mut shuffled = motion.clone();
            shuffle(&mut shuffled.moving, &mut rng);
            shuffle(&mut shuffled.stationary, &mut rng);
            let b = check(&shuffled, &o).expect("b");
            assert_eq!(a.first_crossing, b.first_crossing, "{i}: order");
            assert_eq!(a.first_touch, b.first_touch, "{i}: order (touch)");
        }
        crossing += usize::from(a.first_crossing.is_some());
        compared += 1;
    }
    println!(
        "{compared} motions ({crossing} crossing) repeat exactly and give the same first \
         crossing and touch under three shuffles each"
    );
}

// ---------------------------------------------------------------------------
// The verifier's cases (bv1): each was missed or misjudged at 1269d3cbf.

fn z_motion(turn: f64, moving: Vec<Polygon>, stationary: Vec<Polygon>) -> Motion {
    Motion {
        axis: Axis {
            point: [0.0, 0.0, 0.0],
            direction: [0.0, 0.0, 1.0],
        },
        turn,
        moving,
        stationary,
    }
}

fn poly(id: u32, points: &[[f64; 3]]) -> Polygon {
    Polygon {
        id,
        points: points.to_vec(),
    }
}

/// A rigid motion of space from a seed, to run each case in a general frame.
fn rigidly_moved(motion: &Motion, seed: u64) -> Motion {
    let mut rng = Rng::new(seed);
    let (u1, u2, u3) = (rng.next_f64(), rng.next_f64(), rng.next_f64());
    let tau = 2.0 * PI;
    let (x, y) = (
        (1.0 - u1).sqrt() * (tau * u2).sin(),
        (1.0 - u1).sqrt() * (tau * u2).cos(),
    );
    let (z, w) = (u1.sqrt() * (tau * u3).sin(), u1.sqrt() * (tau * u3).cos());
    let r = [
        [
            1.0 - 2.0 * (y * y + z * z),
            2.0 * (x * y - z * w),
            2.0 * (x * z + y * w),
        ],
        [
            2.0 * (x * y + z * w),
            1.0 - 2.0 * (x * x + z * z),
            2.0 * (y * z - x * w),
        ],
        [
            2.0 * (x * z - y * w),
            2.0 * (y * z + x * w),
            1.0 - 2.0 * (x * x + y * y),
        ],
    ];
    let t = [
        rng.next_f64() * 4.0 - 2.0,
        rng.next_f64() * 4.0 - 2.0,
        rng.next_f64() * 4.0 - 2.0,
    ];
    let vector = |v: [f64; 3]| {
        [
            r[0][0] * v[0] + r[0][1] * v[1] + r[0][2] * v[2],
            r[1][0] * v[0] + r[1][1] * v[1] + r[1][2] * v[2],
            r[2][0] * v[0] + r[2][1] * v[1] + r[2][2] * v[2],
        ]
    };
    let point = |p: [f64; 3]| {
        let q = vector(p);
        [q[0] + t[0], q[1] + t[1], q[2] + t[2]]
    };
    let move_all = |list: &[Polygon]| -> Vec<Polygon> {
        list.iter()
            .map(|p| Polygon {
                id: p.id,
                points: p.points.iter().map(|&q| point(q)).collect(),
            })
            .collect()
    };
    Motion {
        axis: Axis {
            point: point(motion.axis.point),
            direction: vector(motion.axis.direction),
        },
        turn: motion.turn,
        moving: move_all(&motion.moving),
        stationary: move_all(&motion.stationary),
    }
}

/// A carried card in the plane x = 0.5 and a stationary roof in y = 0.5:
/// at a quarter turn the card lies flat inside the roof, and every point of
/// it passes from one side of the roof to the other at that instant. No
/// crossing span exists on either side of it (bv1's blocker).
fn card_through_a_roof(turn: f64) -> Motion {
    z_motion(
        turn,
        vec![poly(
            0,
            &[
                [0.5, 0.1, 0.0],
                [0.5, 0.4, 0.0],
                [0.5, 0.4, 0.3],
                [0.5, 0.1, 0.3],
            ],
        )],
        vec![poly(
            100,
            &[
                [-0.45, 0.5, -0.05],
                [-0.05, 0.5, -0.05],
                [-0.05, 0.5, 0.35],
                [-0.45, 0.5, 0.35],
            ],
        )],
    )
}

#[test]
#[ignore]
fn a_carried_card_passing_through_a_roof_face_on_stops_there() {
    for (label, motion) in [
        ("plain", card_through_a_roof(PI)),
        ("rigidly moved", rigidly_moved(&card_through_a_roof(PI), 23)),
    ] {
        for tol in [Tolerances::COMPARE, Tolerances::FOLD] {
            let hit = check(&motion, &Options::first(tol))
                .expect("check")
                .first_crossing
                .unwrap_or_else(|| panic!("{label}: the card passes through the roof"));
            assert!(
                (hit.angle - PI / 2.0).abs() < 1e-9,
                "{label}: stops at {} not π/2",
                hit.angle
            );
        }
        assert_samples_agree(&motion, label);
    }
    // Landing on the roof is not passing through it.
    let landing = card_through_a_roof(PI / 2.0);
    let report = check(&landing, &Options::first(Tolerances::FOLD)).expect("check");
    assert_eq!(report.first_crossing, None);
}

/// The roof tilted by `tau` about a horizontal line through its middle, so
/// the card never lies exactly in it: the planes come within `tau` of each
/// other, and the line where they cross sweeps across the card's footprint
/// while no crossing is ever deeper than about `0.15 tau`.
fn card_through_a_tilted_roof(tau: f64) -> Motion {
    let y = |z: f64| 0.5 - tau * (z - 0.15);
    let mut motion = card_through_a_roof(PI);
    motion.stationary = vec![poly(
        100,
        &[
            [-0.45, y(-0.05), -0.05],
            [-0.05, y(-0.05), -0.05],
            [-0.05, y(0.35), 0.35],
            [-0.45, y(0.35), 0.35],
        ],
    )];
    motion
}

#[test]
#[ignore]
fn a_card_sweeping_through_nearly_coplanar_paper_stops_there() {
    // Outside Edit's coplanar band (5e-11 and 1e-7 rad), shallower than the
    // depth band throughout (1e-10 and 1e-6), and still through the roof.
    for (tol, tau) in [(Tolerances::COMPARE, 5e-10), (Tolerances::FOLD, 3e-7)] {
        for (label, motion) in [
            ("plain", card_through_a_tilted_roof(tau)),
            (
                "rigidly moved",
                rigidly_moved(&card_through_a_tilted_roof(tau), 67),
            ),
        ] {
            let hit = check(&motion, &Options::first(tol))
                .expect("check")
                .first_crossing
                .unwrap_or_else(|| panic!("{label}, τ {tau:e}: the card sweeps through"));
            assert!(
                (hit.angle - PI / 2.0).abs() < 1e-5,
                "{label}, τ {tau:e}: stops at {}",
                hit.angle
            );
        }
    }
    for tau in [5e-10, 1e-9, 3e-7] {
        assert_samples_agree(&card_through_a_tilted_roof(tau), &format!("τ {tau:e}"));
    }
}

/// A card turning in its own plane (perpendicular to the axis) into a
/// stationary card in the same plane, edge on (bv1's last coplanar case).
fn card_sliding_into_a_card(turn: f64) -> Motion {
    z_motion(
        turn,
        vec![poly(
            0,
            &[
                [0.3, -0.1, 0.2],
                [0.6, -0.1, 0.2],
                [0.6, 0.1, 0.2],
                [0.3, 0.1, 0.2],
            ],
        )],
        vec![poly(
            100,
            &[
                [-0.15, 0.3, 0.2],
                [0.15, 0.3, 0.2],
                [0.15, 0.6, 0.2],
                [-0.15, 0.6, 0.2],
            ],
        )],
    )
}

#[test]
#[ignore]
fn a_card_turning_in_its_plane_into_coplanar_paper_stops_at_the_edge() {
    // The stationary corner (0.15, 0.3) meets the moving card's leading edge
    // (y = 0.1 in its own frame) at atan2(0.3, 0.15) − asin(0.1 / |(0.15, 0.3)|).
    let expected = 0.3f64.atan2(0.15) - (0.1 / 0.15f64.hypot(0.3)).asin();
    for (label, motion) in [
        ("plain", card_sliding_into_a_card(PI)),
        (
            "rigidly moved",
            rigidly_moved(&card_sliding_into_a_card(PI), 41),
        ),
    ] {
        for tol in [Tolerances::COMPARE, Tolerances::FOLD] {
            let hit = check(&motion, &Options::first(tol))
                .expect("check")
                .first_crossing
                .unwrap_or_else(|| panic!("{label}: the card slides into the other"));
            assert!(
                (hit.angle - expected).abs() < 1e-5,
                "{label}: stops at {} not {expected}",
                hit.angle
            );
        }
        assert_samples_agree(&motion, label);
    }
}

#[test]
#[ignore]
fn a_layer_stacked_on_paper_in_its_own_plane_slides_over_it() {
    // The moving card overlaps the stationary one from the start, in a plane
    // perpendicular to the axis: a stacked layer sliding over another, which
    // the layer order decides. Reported, never a stop.
    let motion = z_motion(
        PI,
        vec![poly(
            0,
            &[
                [0.3, -0.1, 0.2],
                [0.6, -0.1, 0.2],
                [0.6, 0.1, 0.2],
                [0.3, 0.1, 0.2],
            ],
        )],
        vec![poly(
            100,
            &[
                [0.4, -0.3, 0.2],
                [0.7, -0.3, 0.2],
                [0.7, 0.3, 0.2],
                [0.4, 0.3, 0.2],
            ],
        )],
    );
    for tol in [Tolerances::COMPARE, Tolerances::FOLD] {
        let report = check(&motion, &Options::first(tol)).expect("check");
        assert_eq!(report.first_crossing, None);
        assert_eq!(report.sliding_pairs, 1);
    }
    let tally = assert_samples_agree(&motion, "sliding");
    assert_eq!(tally.sliding_pairs, 1);
}

/// bv1's grazing case A1: a moving corner whose circle about the axis
/// touches a stationary face at φ = 1, the face moved in by `dip`.
fn corner_dipping(dip: f64) -> Motion {
    let psi: f64 = 1.0;
    let n = [psi.cos(), psi.sin(), 0.0];
    let t = [-psi.sin(), psi.cos(), 0.0];
    let c = [
        0.5 * psi.cos() - n[0] * dip,
        0.5 * psi.sin() - n[1] * dip,
        0.1,
    ];
    let at = |x: f64, z: f64| [c[0] + t[0] * x, c[1] + t[1] * x, c[2] + z];
    z_motion(
        2.0,
        vec![poly(
            0,
            &[[0.5, 0.0, 0.1], [0.25, 0.05, 0.25], [0.25, -0.05, -0.05]],
        )],
        vec![poly(
            100,
            &[at(-0.2, -0.2), at(0.2, -0.2), at(0.2, 0.2), at(-0.2, 0.2)],
        )],
    )
}

#[test]
#[ignore]
fn a_corner_dipping_less_than_the_band_only_touches() {
    // In and out again on the same side: well under the bands a touch, well
    // over them a crossing. Between (2e-10) the corner shrunk by 1e-10 is
    // pulled back about 3e-10 along its edges, so it is a touch too; there
    // only agreement with sampling is asked.
    for dip in [1e-11, 5e-11, 2e-10, 1e-9, 1e-7] {
        let motion = corner_dipping(dip);
        let report = check(&motion, &Options::first(Tolerances::COMPARE)).expect("check");
        if dip < Tolerances::COMPARE.depth {
            assert_eq!(report.first_crossing, None, "dip {dip:e}");
            let touch = report.first_touch.expect("it touches");
            assert!((touch.angle - 1.0).abs() < 1e-4, "dip {dip:e}: {touch:?}");
        } else if dip >= 1e-9 {
            let hit = report.first_crossing.expect("it crosses");
            assert!((hit.angle - 1.0).abs() < 1e-3, "dip {dip:e}: {hit:?}");
        }
        assert_samples_agree(&motion, &format!("dip {dip:e}"));
    }
}

/// bv1's E2 to E4: a card hinged on the axis turning through a card standing
/// at a quarter turn, one of the two hinges moved off the axis by a little.
fn near_axis(stationary_offset: f64, stationary_tilt: f64, moving_offset: f64) -> Motion {
    let d = moving_offset;
    let (xb, xt) = (-stationary_offset, -stationary_offset - stationary_tilt);
    z_motion(
        PI,
        vec![poly(
            0,
            &[[0.0, d, 0.1], [0.4, d, 0.1], [0.4, d, 0.9], [0.0, d, 0.9]],
        )],
        vec![poly(
            100,
            &[
                [xb, 0.0, 0.0],
                [xb, 0.5, 0.0],
                [xt, 0.5, 1.0],
                [xt, 0.0, 1.0],
            ],
        )],
    )
}

#[test]
#[ignore]
fn hinges_near_the_fold_line_agree_with_sampling() {
    let mut cases: Vec<(String, Motion)> = vec![("on the axis".into(), near_axis(0.0, 0.0, 0.0))];
    for d in [5e-10, 2e-9, 1e-8, 1e-7, 1e-6] {
        cases.push((
            format!("stationary hinge {d:e} off"),
            near_axis(d, 0.0, 0.0),
        ));
    }
    for t in [5e-10, 3e-9, 1e-8, 1e-7] {
        cases.push((
            format!("stationary hinge tilted {t:e}"),
            near_axis(0.0, t, 0.0),
        ));
    }
    for d in [5e-10, 2e-9, 1e-8] {
        cases.push((format!("moving hinge {d:e} off"), near_axis(0.0, 0.0, d)));
    }
    let mut worst: f64 = 0.0;
    for (label, motion) in &cases {
        assert_samples_agree(motion, label);
        assert_samples_agree(&rigidly_moved(motion, 59), &format!("{label}, moved"));
        // In Fold's band the standing card is on the fold line: the fold stops
        // at its angle (D2), give or take the offset.
        let hit = check(motion, &Options::first(Tolerances::FOLD))
            .expect("check")
            .first_crossing
            .unwrap_or_else(|| panic!("{label}: the standing card is in the way"));
        println!(
            "{label}: Fold's band stops at π/2 {:+.3e} ({:?})",
            hit.angle - PI / 2.0,
            hit.how
        );
        worst = worst.max((hit.angle - PI / 2.0).abs());
    }
    // Within TOL of the fold line every one of these is on it: the
    // coincidence's footprint test, at exactly the standing card's angle.
    assert!(worst < 1e-12, "{worst:e}");
}

/// bv1's D2: a carried card landing flat at a quarter turn on a card tilted
/// by τ about a vertical line through their overlap.
fn landing_on_a_tilted_card(tau: f64, turn: f64) -> Motion {
    let yb = |x: f64| 0.5 + tau * (x + 0.25);
    z_motion(
        turn,
        vec![poly(
            0,
            &[
                [0.5, 0.1, 0.0],
                [0.5, 0.4, 0.0],
                [0.5, 0.4, 0.3],
                [0.5, 0.1, 0.3],
            ],
        )],
        vec![poly(
            100,
            &[
                [-0.45, yb(-0.45), -0.05],
                [-0.05, yb(-0.05), -0.05],
                [-0.05, yb(-0.05), 0.35],
                [-0.45, yb(-0.45), 0.35],
            ],
        )],
    )
}

/// bv1's D1: a card spinning in a plane perpendicular to the axis over a card
/// tilted by τ about the line y = 0.45.
fn spinning_over_a_tilted_card(tau: f64) -> Motion {
    let zb = |y: f64| 0.2 + tau * (y - 0.45);
    z_motion(
        PI,
        vec![poly(
            0,
            &[
                [0.3, -0.1, 0.2],
                [0.6, -0.1, 0.2],
                [0.6, 0.1, 0.2],
                [0.3, 0.1, 0.2],
            ],
        )],
        vec![poly(
            100,
            &[
                [-0.15, 0.3, zb(0.3)],
                [0.15, 0.3, zb(0.3)],
                [0.15, 0.6, zb(0.6)],
                [-0.15, 0.6, zb(0.6)],
            ],
        )],
    )
}

#[test]
#[ignore]
fn nearly_parallel_paper_uses_edits_bands() {
    // Fold's band: a landing on paper Edit calls coplanar (normals within
    // 1e-7 rad) is a landing, and a grazing crossing shallower than TOL is a
    // touch, so none of these stop short.
    for tau in [0.0, 1e-10, 5e-10, 2e-9, 1e-8, 5e-8, 1e-7, 1e-6] {
        let motion = landing_on_a_tilted_card(tau, PI / 2.0);
        let report = check(&motion, &Options::first(Tolerances::FOLD)).expect("check");
        assert_eq!(report.first_crossing, None, "τ {tau:e}");
    }
    // The near-exact band agrees with sampling, landing or spinning.
    for tau in [0.0, 1e-10, 5e-10, 2e-9, 1e-8, 5e-8, 1e-6] {
        assert_samples_agree(
            &landing_on_a_tilted_card(tau, PI / 2.0),
            &format!("landing τ {tau:e}"),
        );
    }
    for tau in [5e-10, 8e-10, 3e-9, 1e-7] {
        assert_samples_agree(
            &spinning_over_a_tilted_card(tau),
            &format!("spinning τ {tau:e}"),
        );
    }
}

/// bv1's slot: a thin card passing through a wall where only edges meet,
/// turned to just past the contact. The harness once called a crossing that
/// starts within 1e-9 before a pose "oracle earlier".
fn slot_motion(theta: f64, tilt: f64) -> Motion {
    let a0: f64 = -1.2;
    let (u, up) = ([a0.cos(), a0.sin()], [-a0.sin(), a0.cos()]);
    let corner = |s: f64, l: f64| {
        [
            u[0] * s + up[0] * l,
            u[1] * s + up[1] * l,
            0.2 + l * tilt.tan(),
        ]
    };
    z_motion(
        theta,
        vec![poly(
            0,
            &[
                corner(0.2, -0.05),
                corner(1.0, -0.05),
                corner(1.0, 0.05),
                corner(0.2, 0.05),
            ],
        )],
        vec![poly(
            100,
            &[
                [0.6, -0.3, 0.0],
                [0.6, 0.3, 0.0],
                [0.6, 0.3, 0.4],
                [0.6, -0.3, 0.4],
            ],
        )],
    )
}

#[test]
#[ignore]
fn a_crossing_starting_just_before_a_pose_agrees() {
    let contact = first(&slot_motion(2.0, 0.1))
        .expect("the slot crosses")
        .angle;
    for off in [-1e-9, 0.0, 1e-12, 1e-10, 1e-9, 1e-8, 1e-6, 1e-3] {
        let motion = slot_motion(contact + off, 0.1);
        assert_samples_agree(&motion, &format!("slot, θ = contact {off:+e}"));
        let report = check(&motion, &Options::first(Tolerances::COMPARE)).expect("check");
        // Past the band's depth the slot stops at the contact; short of it
        // the card has only touched.
        match report.first_crossing {
            Some(hit) => assert!(off >= 1e-9 && (hit.angle - contact).abs() < 1e-15),
            None => assert!(off < 1e-8, "θ = contact {off:+e}"),
        }
    }
}

/// The first hinged motions whose pass-throughs the oracle confirms only at
/// the detector's instant: what the oracle sees on either side.
#[test]
#[ignore]
fn probe_hinged_pass_throughs() {
    use oristudio_fold::spike_motion::sample::{SampleTolerances, seen_at};
    let mut shown = 0;
    for i in 0..500u64 {
        let (motion, _) = synth::motion(Family::Hinged, 2 * 1_000_003 + i);
        let (tally, report, sampled) = compare(&motion, POSES, "h").expect("compare");
        if tally.pass_throughs_instant == 0 {
            continue;
        }
        let step = motion.turn / f64::from(POSES);
        for p in &report.pairs {
            for sp in p.spans.iter().filter(|sp| sp.how == Start::PassThrough) {
                let k = (sp.start / step).floor() as u32;
                let near = |j: u32| {
                    seen_at(
                        &motion,
                        p.moving,
                        p.stationary,
                        f64::from(j) * step,
                        &SampleTolerances::COMPARE,
                    )
                };
                println!(
                    "motion {i} pair {}×{} at {:.12}: poses {k}: {:?}, {}: {:?}; between {:?}; \
                     stacked {:?}",
                    p.moving,
                    p.stationary,
                    sp.start,
                    near(k),
                    k + 1,
                    near(k + 1),
                    sampled.between.get(&(p.moving, p.stationary)),
                    sampled.stacked.get(&(p.moving, p.stationary)),
                );
            }
        }
        shown += 1;
        if shown >= 4 {
            break;
        }
    }
}

/// Hinged motion 40,871: the pass-through the near-exact band stops at and
/// Fold's band does not, and the footprints' overlap there.
#[test]
#[ignore]
fn probe_a_band_dependent_pass_through() {
    use oristudio_fold::spike_motion::geom::{AxisFrame, Prepared, area2, shared2};
    let (motion, _) = synth::motion(Family::Hinged, 40_871);
    for tol in [Tolerances::COMPARE, Tolerances::FOLD] {
        let report = check(&motion, &Options::diagnostic(tol)).expect("check");
        println!("{:?}", report.first_crossing);
        let frame = AxisFrame::new(&motion.axis).expect("frame");
        for p in report.pairs.iter().filter(|p| p.windows.is_empty()) {
            let a = Prepared::new(p.moving, &motion.moving[p.moving], &frame, &tol).expect("a");
            let b = Prepared::new(p.stationary, &motion.stationary[p.stationary], &frame, &tol)
                .expect("b");
            let (Some((_, ia)), Some((_, ib))) = (&a.axial_image, &b.axial_image) else {
                continue;
            };
            let mirrored: Vec<[f64; 2]> = ia.iter().rev().map(|&[s, z]| [-s, z]).collect();
            for (label, image) in [("as drawn", ia.clone()), ("mirrored", mirrored)] {
                let shared = shared2(&image, ib, tol.shrink);
                let far = shared.iter().map(|q| q[0].abs()).fold(0.0, f64::max);
                println!(
                    "  pair {}×{} coplanar {:?} spans {:?}: {label}: shared area {:.3e}, reaches \
                     {far:.3e} from the axis",
                    p.moving,
                    p.stationary,
                    p.coplanar,
                    p.spans.iter().map(|s| s.start).collect::<Vec<_>>(),
                    if shared.len() >= 3 {
                        area2(&shared)
                    } else {
                        0.0
                    }
                );
            }
        }
    }
}

/// The timing example's grid motions (its seeds, ten of each kind per size)
/// and their stop angles in Fold's band, bit for bit, in the lines bv1's
/// wasm harness prints: for comparing native with wasm.
#[test]
#[ignore]
fn probe_grid_stop_angles() {
    use oristudio_fold::spike_motion::real::{grid_for, grid_state, stress_motion};
    let options = RealOptions {
        draws: 200,
        standing: 3,
        carried: 2,
        turn: Turn::Random,
    };
    for size in [50usize, 100, 250, 500, 1000, 2000, 4096] {
        let (n, both) = grid_for(size);
        let state = grid_state(n, both).expect("grid");
        let (mut typical, mut stress) = (Vec::new(), Vec::new());
        for i in 0..60u64 {
            let mut rng = Rng::new(0x7133_0000 ^ ((size as u64) << 12) ^ i);
            if typical.len() < 10
                && let Some(real) = real_motion(&state, &mut rng, &options)
            {
                typical.push(real.motion);
            }
            if stress.len() < 10
                && let Some(real) = stress_motion(&state, &mut rng, 200)
            {
                stress.push(real.motion);
            }
            if typical.len() >= 10 && stress.len() >= 10 {
                break;
            }
        }
        for (kind, list) in [("typical", &typical), ("stress", &stress)] {
            for (i, m) in list.iter().enumerate() {
                let r = check(m, &Options::first(Tolerances::FOLD)).expect("check");
                let a = r.first_crossing.map_or(-1.0, |h| h.angle);
                println!(
                    "ANGLE {size} {kind} {i} faces {} angle {:016x}",
                    m.moving.len() + m.stationary.len(),
                    a.to_bits()
                );
            }
        }
    }
}

/// Prints the detector's full answer for one of the verifier's cases.
#[test]
#[ignore]
fn probe_a_case() {
    let which = std::env::var("SPIKE_CASE").unwrap_or_default();
    let motion = match which.as_str() {
        "roof" => card_through_a_roof(PI),
        "slide" => card_sliding_into_a_card(PI),
        "tilt" => rigidly_moved(&near_axis(0.0, 1e-7, 0.0), 59),
        _ => return,
    };
    for tol in [Tolerances::COMPARE, Tolerances::FOLD] {
        let report = check(&motion, &Options::diagnostic(tol)).expect("check");
        println!(
            "first {:?} touch {:?} coplanar pairs {} throughout {} sliding {}\nstats {:?}",
            report.first_crossing,
            report.first_touch,
            report.coplanar_pairs,
            report.coplanar_throughout_pairs,
            report.sliding_pairs,
            report.stats
        );
        for p in &report.pairs {
            println!("  {p:?}");
        }
    }
    let (tally, _, sampled) = compare(&motion, POSES, &which).expect("compare");
    println!("{}", tally.summary());
    for d in tally.sampled_only.iter().chain(&tally.unsampled).take(6) {
        println!("  {d:?}");
    }
    println!(
        "oracle: crossings {:?}\n stacked {:?}\n between {:?}",
        sampled
            .crossings
            .iter()
            .map(|(k, v)| (k, v.len(), v.first(), v.last()))
            .collect::<Vec<_>>(),
        sampled.stacked,
        sampled.between
    );
}

#[test]
#[ignore]
fn probe_flap_acceptance() {
    let options = RealOptions {
        draws: 160,
        standing: 3,
        carried: 2,
        turn: Turn::Random,
    };
    let parents = campaign_parents(6, 12, 96);
    for (i, parent) in parents.iter().enumerate().take(30) {
        let mut rng = Rng::new(0xf01d_3d00 ^ i as u64);
        let Some(real) = real_motion(parent, &mut rng, &options) else {
            println!("{i}: no fold");
            continue;
        };
        println!(
            "{i}: {} faces, fold moves {}, drawn {}, standing {}, carried {}, overlap {}, clash {}, \
             full {}, dropped {}",
            real.parent_faces,
            real.motion.moving.len(),
            real.drawn,
            real.standing,
            real.carried,
            real.rejected_overlap,
            real.rejected_clash,
            real.rejected_full,
            real.dropped_at_start
        );
    }
}

/// How fast the flat campaign grows a state to thousands of faces.
#[test]
#[ignore]
fn probe_campaign_growth() {
    for seed in 0..3u64 {
        let start = Instant::now();
        let mut last = Instant::now();
        let sequence = Sequence::new(seed, 400, 4096).unwrap_or_else(|e| panic!("{e}"));
        for (i, step) in sequence.enumerate() {
            if let Outcome::Landed(folded) = &step.outcome {
                let faces = folded.state.faces().len();
                println!(
                    "seed {seed} step {i}: {faces} faces, {:.1} ms (total {:.1} s)",
                    last.elapsed().as_secs_f64() * 1e3,
                    start.elapsed().as_secs_f64()
                );
                last = Instant::now();
            }
        }
    }
}
