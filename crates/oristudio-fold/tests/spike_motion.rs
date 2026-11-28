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
    let (tally, _, _) = compare(motion, POSES, label).expect("compare");
    assert!(
        tally.sampled_only.is_empty()
            && tally.unsampled.is_empty()
            && tally.first_disagree.is_empty(),
        "{label}: {}\n{:#?}\n{:#?}\n{:#?}",
        tally.summary(),
        tally.sampled_only,
        tally.unsampled,
        tally.first_disagree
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
    assert_eq!(at_end, Some(false));
    assert_samples_agree(&motion, "carried wall");
}

#[test]
#[ignore]
fn a_flap_folding_onto_a_flap_standing_on_its_hinge_is_a_coplanar_moment() {
    // Both hinged on the axis: they can only meet on it or when their planes
    // coincide, which is the angular rule's (D2), never a collision here.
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
    let report = check(&motion, &Options::diagnostic(Tolerances::COMPARE)).expect("check");
    assert_eq!(report.first_crossing, None);
    let at = report
        .coplanar_moments
        .iter()
        .map(|m| m.angle)
        .collect::<Vec<_>>();
    assert!(at.iter().any(|&a| (a - 0.75 * PI).abs() < 1e-9), "{at:?}");
    assert!(at.iter().any(|&a| (a - PI).abs() < 1e-9), "{at:?}");
    assert_eq!(report.stats.axial_pairs, 2);
    assert_samples_agree(&motion, "standing hinge");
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
        let (t, _, _) = compare(&motion, POSES, &label).expect("compare");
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
        let (t, report, _) =
            compare(&real.motion, POSES, &format!("{label} {i}")).expect("compare");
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
                let (t, _, _) = compare(&real.motion, POSES, &format!("grid {size} typical {i}"))
                    .expect("compare");
                typical.merge(t);
                t_built += 1;
            }
            if s_built < per
                && let Some(real) = stress_motion(&state, &mut rng, 200)
            {
                let (t, report, _) =
                    compare(&real.motion, POSES, &format!("grid {size} stress {i}"))
                        .expect("compare");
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
                e.4 = e.4.max((a.angle - b.angle).abs());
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
/// bugs, on the same motions that agree in full.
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
