//! SPIKE (reference only, never merged): what exact motion checking costs,
//! from 50 to 4,096 faces (`implementation-plans/fold-3d-folds.md`,
//! Phase 0, exit criterion 5).
//!
//! ```sh
//! cargo run -p oristudio-fold --features spike_motion --release \
//!     --example spike_motion_timing
//! ```
//!
//! Real flat states made into motions by `spike_motion::real`:
//!
//! - **grid**: a square precreased along a grid and its diagonals, folded in
//!   half twice and along a diagonal, all through the engine (the
//!   box-pleating shape real models near the face cap have). Two kinds of
//!   motion on it: *typical* (a fold drawn as the campaign draws it, up to
//!   three standing and two carried flaps beside it, a random turn) and
//!   *stress* (every layer on a side folding through π past a standing
//!   stack of every layer beyond a parallel line, carrying another).
//! - **campaign**: the first state of each flat-campaign sequence
//!   (`random::Sequence`) with at least the size's faces, typical motions;
//!   the campaign stalls near a thousand faces, so it stops at 1,000.
//!
//! Each motion is checked with Fold's tolerances, on this thread, `REPEAT`
//! times, and keeps its fastest time. Per size: the median and the worst
//! motion, and where the worst one's work went. `SPIKE_TIMING_MOTIONS` sets
//! the motions per row (8).

use std::time::Instant;

use oristudio_fold::State;
use oristudio_fold::random::{Outcome, Rng, Sequence};
use oristudio_fold::spike_motion::real::{
    RealMotion, RealOptions, Turn, grid_for, grid_state, real_motion, stress_motion,
};
use oristudio_fold::spike_motion::{EdgeSolver, Mode, Options, Report, Tolerances, check};

const SIZES: [usize; 7] = [50, 100, 250, 500, 1000, 2000, 4096];
const REPEAT: usize = 3;

fn env(name: &str, default: usize) -> usize {
    std::env::var(name)
        .ok()
        .and_then(|v| v.parse().ok())
        .unwrap_or(default)
}

/// Per size, the first state of each of `sequences` campaign sequences
/// (`steps` draws each) with at least that many faces. Sequences that stall
/// short of a size give nothing for it.
fn campaign_states(sizes: &[usize], sequences: u64, steps: usize) -> Vec<Vec<State>> {
    let mut out: Vec<Vec<State>> = vec![Vec::new(); sizes.len()];
    let top = sizes.iter().copied().max().unwrap_or(0);
    for seed in 0..sequences {
        let named = seed.wrapping_mul(0x9e37_79b9_7f4a_7c15) ^ 0x71_3d;
        let Ok(sequence) = Sequence::new(named, steps, top + top / 2) else {
            continue;
        };
        let mut next = 0;
        for step in sequence {
            if let Outcome::Landed(folded) = &step.outcome {
                let faces = folded.state.faces().len();
                while next < sizes.len() && faces >= sizes[next] {
                    out[next].push(folded.state.clone());
                    next += 1;
                }
                if next == sizes.len() {
                    break;
                }
            }
        }
    }
    out
}

struct Timed {
    faces: usize,
    moving: usize,
    raised: usize,
    seconds: f64,
    report: Report,
}

fn time_motion(real: &RealMotion, options: &Options) -> Timed {
    let mut best = f64::INFINITY;
    let mut report = None;
    for _ in 0..REPEAT {
        let t = Instant::now();
        let r = check(&real.motion, options).expect("check");
        best = best.min(t.elapsed().as_secs_f64());
        report = Some(r);
    }
    Timed {
        faces: real.motion.moving.len() + real.motion.stationary.len(),
        moving: real.motion.moving.len(),
        raised: real.standing_faces + real.carried_faces,
        seconds: best,
        report: report.expect("ran"),
    }
}

fn row(family: &str, size: usize, built: &[RealMotion], options: &Options, mode: &str) {
    if built.is_empty() {
        println!("| {family} | {size} | — | 0 | — | — | no motion built | {mode} |");
        return;
    }
    let mut timed: Vec<Timed> = built.iter().map(|r| time_motion(r, options)).collect();
    timed.sort_by(|a, b| a.seconds.total_cmp(&b.seconds));
    let median = &timed[timed.len() / 2];
    let worst = &timed[timed.len() - 1];
    let faces: Vec<usize> = timed.iter().map(|t| t.faces).collect();
    let fmin = faces.iter().min().copied().unwrap_or(0);
    let fmax = faces.iter().max().copied().unwrap_or(0);
    let crossing = timed
        .iter()
        .filter(|t| t.report.first_crossing.is_some())
        .count();
    let s = &worst.report.stats;
    println!(
        "| {family} | {size} | {fmin}–{fmax} | {} ({crossing} stop) | {:.2} | {:.2} | {} faces \
         ({} moving, {} raised): {} pairs, {} axial, {} bounds, {} plane, {} late, {} narrow, \
         {} contacts, {} static tests; stop {} | {mode} |",
        timed.len(),
        median.seconds * 1e3,
        worst.seconds * 1e3,
        worst.faces,
        worst.moving,
        worst.raised,
        s.pairs,
        s.axial_pairs,
        s.bounds_pruned,
        s.plane_pruned,
        s.late_pruned,
        s.narrow,
        s.contacts,
        s.static_tests,
        worst
            .report
            .first_crossing
            .map_or("none".to_string(), |h| format!(
                "{:.2}°",
                h.angle.to_degrees()
            )),
    );
}

fn main() {
    let motions = env("SPIKE_TIMING_MOTIONS", 8);
    let options = RealOptions {
        draws: 200,
        standing: 3,
        carried: 2,
        turn: Turn::Random,
    };
    let first = Options::first(Tolerances::FOLD);
    let diagnostic = Options {
        mode: Mode::Diagnostic,
        ..first
    };
    let subdivision = Options {
        edges: EdgeSolver::Subdivision {
            pieces: 64,
            depth: 24,
        },
        ..first
    };
    let whole_turn_planes = Options {
        straddle: false,
        ..first
    };
    let campaign_sizes: Vec<usize> = SIZES.iter().copied().filter(|&s| s <= 1000).collect();
    let t = Instant::now();
    let campaign = campaign_states(
        &campaign_sizes,
        env("SPIKE_TIMING_SEQUENCES", 24) as u64,
        220,
    );
    eprintln!(
        "campaign states in {:.1} s: {:?}",
        t.elapsed().as_secs_f64(),
        campaign.iter().map(Vec::len).collect::<Vec<_>>()
    );
    println!(
        "| family | size | faces | motions | median ms | worst ms | the worst motion | mode |"
    );
    println!("|---|---|---|---|---|---|---|---|");
    let only: Option<Vec<usize>> = std::env::var("SPIKE_TIMING_SIZES")
        .ok()
        .map(|v| v.split(',').filter_map(|s| s.parse().ok()).collect());
    for &size in &SIZES {
        if only.as_ref().is_some_and(|o| !o.contains(&size)) {
            continue;
        }
        let (n, both) = grid_for(size);
        let t = Instant::now();
        let Some(state) = grid_state(n, both) else {
            println!("| grid | {size} | — | 0 | — | — | no state | — |");
            continue;
        };
        eprintln!(
            "grid {n}{}: {} faces in {:.1} s",
            if both { ", both diagonals" } else { "" },
            state.faces().len(),
            t.elapsed().as_secs_f64()
        );
        let mut typical = Vec::new();
        let mut stress = Vec::new();
        for i in 0..(motions * 6) as u64 {
            let mut rng = Rng::new(0x7133_0000 ^ ((size as u64) << 12) ^ i);
            if typical.len() < motions
                && let Some(real) = real_motion(&state, &mut rng, &options)
            {
                typical.push(real);
            }
            if stress.len() < motions
                && let Some(real) = stress_motion(&state, &mut rng, 200)
            {
                stress.push(real);
            }
            if typical.len() >= motions && stress.len() >= motions {
                break;
            }
        }
        if std::env::var("SPIKE_PROFILE").is_ok() {
            // Check the slowest stress motion over and over, for a profiler
            // to attach to.
            let mut timed: Vec<(f64, usize)> = stress
                .iter()
                .enumerate()
                .map(|(i, r)| (time_motion(r, &first).seconds, i))
                .collect();
            timed.sort_by(|a, b| a.0.total_cmp(&b.0));
            if let Some(&(_, i)) = timed.last() {
                eprintln!("profiling stress motion {i} (pid {})", std::process::id());
                for _ in 0..env("SPIKE_PROFILE_RUNS", 200) {
                    std::hint::black_box(check(&stress[i].motion, &first).expect("check"));
                }
            }
            return;
        }
        row("grid typical", size, &typical, &first, "first crossing");
        row(
            "grid typical",
            size,
            &typical,
            &subdivision,
            "plan's subdivision",
        );
        row("grid stress", size, &stress, &first, "first crossing");
        row(
            "grid stress",
            size,
            &stress,
            &whole_turn_planes,
            "first crossing, no straddle windows",
        );
        row("grid stress", size, &stress, &diagnostic, "diagnostic");
        if let Some(k) = campaign_sizes.iter().position(|&s| s == size) {
            let mut built = Vec::new();
            for (i, s) in campaign[k].iter().enumerate().take(motions) {
                let mut rng = Rng::new(0xca3a_0000 ^ ((size as u64) << 12) ^ i as u64);
                if let Some(real) = real_motion(s, &mut rng, &options) {
                    built.push(real);
                }
            }
            row("campaign typical", size, &built, &first, "first crossing");
        }
    }
}
