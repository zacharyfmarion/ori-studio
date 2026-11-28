//! SPIKE (reference only, never merged): what exact motion checking costs,
//! from 50 to 4,096 faces (`implementation-plans/fold-3d-folds.md`,
//! Phase 0, exit criterion 5).
//!
//! ```sh
//! cargo run -p oristudio-fold --features spike_motion --release \
//!     --example spike_motion_timing
//! ```
//!
//! Two families of real flat states, each made into motions by
//! `spike_motion::real` (a fold drawn for the state, up to three standing
//! flaps and two carried ones raised beside it, the fold turned through a
//! random angle):
//!
//! - **campaign**: states of the flat random campaign
//!   (`random::Sequence`), the first one of each sequence with at least the
//!   size's faces; the campaign stalls near a thousand faces (most draws
//!   are refused there), so it stops at 1,000.
//! - **grid**: a square precreased along a grid (and its diagonals), then
//!   folded in half twice and along a diagonal, all through the engine: the
//!   box-pleating shape real models near the face cap have.
//!
//! Each motion is checked with Fold's tolerances for its first crossing (the
//! stop angle), on this thread, `REPEAT` times; its time is the fastest. Per
//! size: the median and the worst motion, and where the work went.

use std::time::Instant;

use oristudio_fold::random::{Outcome, Rng, Sequence};
use oristudio_fold::spike_motion::real::{RealMotion, RealOptions, Turn, real_motion};
use oristudio_fold::spike_motion::{EdgeSolver, Mode, Options, Report, Tolerances, check};
use oristudio_fold::{Direction, PlainFold, Sheet, Side, StartSide, State};
use oristudio_geometry::Line;

const SIZES: [usize; 7] = [50, 100, 250, 500, 1000, 2000, 4096];
const REPEAT: usize = 3;

fn env(name: &str, default: usize) -> usize {
    std::env::var(name)
        .ok()
        .and_then(|v| v.parse().ok())
        .unwrap_or(default)
}

/// The grid that gives about `faces` faces: `n × n` squares, cut by one
/// diagonal family (2n² triangles) or both (4n²).
fn grid_for(faces: usize) -> (usize, bool) {
    let one = ((faces as f64 / 2.0).sqrt()).round() as usize;
    if faces >= 4000 {
        (((faces as f64 / 4.0).sqrt()).round() as usize, true)
    } else {
        (one.max(2), false)
    }
}

fn precrease(state: State, line: Option<Line>) -> State {
    let Some(line) = line else {
        return state;
    };
    match state.precrease(&PlainFold::new(line, Side::Positive, Direction::Valley)) {
        Ok(folded) => folded.state,
        Err(_) => state,
    }
}

fn fold_all(state: State, line: Option<Line>, direction: Direction) -> State {
    let Some(line) = line else {
        return state;
    };
    match state.fold(&PlainFold::new(line, Side::Positive, direction)) {
        Ok(folded) => folded.state,
        Err(_) => state,
    }
}

fn grid_state(n: usize, both: bool) -> State {
    let mut state = State::flat(Sheet::square(), StartSide::Front).expect("flat sheet");
    let step = 1.0 / n as f64;
    for k in 1..n {
        let t = k as f64 * step;
        state = precrease(state, Line::from_point_direction([t, 0.0], [0.0, 1.0]));
        state = precrease(state, Line::from_point_direction([0.0, t], [1.0, 0.0]));
    }
    let span = n as i64 - 1;
    for k in -span..=span {
        let t = k as f64 * step;
        state = precrease(state, Line::from_point_direction([t, 0.0], [1.0, 1.0]));
        if both {
            state = precrease(state, Line::from_point_direction([t, 0.0], [1.0, -1.0]));
        }
    }
    if both {
        // x + y = 2t lines past the main diagonal family's range.
        for k in (span + 1)..=(2 * span + 1) {
            let t = k as f64 * step;
            state = precrease(state, Line::from_point_direction([t, 0.0], [1.0, -1.0]));
        }
    }
    // Layers: in half, in half again, and along a diagonal.
    state = fold_all(
        state,
        Line::from_point_direction([0.5, 0.0], [0.0, 1.0]),
        Direction::Valley,
    );
    state = fold_all(
        state,
        Line::from_point_direction([0.0, 0.5], [1.0, 0.0]),
        Direction::Mountain,
    );
    fold_all(
        state,
        Line::from_point_direction([0.0, 0.0], [1.0, 1.0]),
        Direction::Valley,
    )
}

/// The first state of each campaign sequence with at least `faces` faces.
fn campaign_states(faces: usize, want: usize) -> Vec<State> {
    let mut out = Vec::new();
    for seed in 0..200u64 {
        if out.len() >= want {
            break;
        }
        let named = seed.wrapping_mul(0x9e37_79b9_7f4a_7c15) ^ 0x71_3d;
        let Ok(sequence) = Sequence::new(named, 400, faces + faces / 2) else {
            continue;
        };
        for step in sequence {
            if let Outcome::Landed(folded) = &step.outcome
                && folded.state.faces().len() >= faces
            {
                out.push(folded.state.clone());
                break;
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

fn row(family: &str, size: usize, timed: &mut [Timed], label: &str) {
    if timed.is_empty() {
        println!("| {family} | {size} | — | no motion built |");
        return;
    }
    timed.sort_by(|a, b| a.seconds.total_cmp(&b.seconds));
    let median = &timed[timed.len() / 2];
    let worst = &timed[timed.len() - 1];
    let faces: Vec<usize> = timed.iter().map(|t| t.faces).collect();
    let (fmin, fmax) = (faces.iter().min().unwrap_or(&0), faces.iter().max().unwrap_or(&0));
    let s = &worst.report.stats;
    println!(
        "| {family} | {size} | {fmin}–{fmax} | {} | {:.3} | {:.3} | worst: {} moving, {} raised, \
         {} pairs, {} axial, {} bounds-pruned, {} plane-pruned, {} late, {} narrow, {} contacts, \
         {} static; stop {} | {label}",
        timed.len(),
        median.seconds * 1e3,
        worst.seconds * 1e3,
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
            .map_or("none".to_string(), |h| format!("{:.2}°", h.angle.to_degrees())),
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
    println!(
        "| family | size | faces | motions | median ms | worst ms | where the worst one's work went | mode |"
    );
    println!("|---|---|---|---|---|---|---|---|");
    for &size in &SIZES {
        // Grid states.
        let (n, both) = grid_for(size);
        let t = Instant::now();
        let state = grid_state(n, both);
        eprintln!(
            "grid {n}{}: {} faces built in {:.1} s",
            if both { " both diagonals" } else { "" },
            state.faces().len(),
            t.elapsed().as_secs_f64()
        );
        let mut built = Vec::new();
        for i in 0..(motions * 4) {
            if built.len() >= motions {
                break;
            }
            let mut rng = Rng::new(0x7133_0000 ^ (size as u64) << 8 ^ i as u64);
            if let Some(real) = real_motion(&state, &mut rng, &options) {
                built.push(real);
            }
        }
        for (label, opts) in [
            ("first crossing", &first),
            ("diagnostic", &diagnostic),
            ("plan's subdivision", &subdivision),
        ] {
            let mut timed: Vec<Timed> = built.iter().map(|r| time_motion(r, opts)).collect();
            row("grid", size, &mut timed, label);
        }
        // Campaign states.
        if size <= 1000 {
            let states = campaign_states(size, motions);
            let mut built = Vec::new();
            for (i, s) in states.iter().enumerate() {
                let mut rng = Rng::new(0xca3a_0000 ^ (size as u64) << 8 ^ i as u64);
                if let Some(real) = real_motion(s, &mut rng, &options) {
                    built.push(real);
                }
            }
            let mut timed: Vec<Timed> = built.iter().map(|r| time_motion(r, &first)).collect();
            row("campaign", size, &mut timed, "first crossing");
        }
    }
}
