//! The motion check (`oristudio_fold::motion`; `implementation-plans/
//! fold-3d-folds.md`, "Motion") against 3,600-pose sampling, on named
//! geometric cases, and timed.
//!
//! - [`cases`]: named cases, each with the plan's verdict in Fold's band, in
//!   a general frame too, and against sampling.
//! - `synthetic_motions_agree_with_sampling` and
//!   `campaign_motions_agree_with_sampling`: Phase 0's comparison (exit
//!   criterion 5) at a size every `cargo test` affords: every pair's crossing
//!   spans against what sampling sees, disagreeing only at tangencies, in the
//!   near-exact band and in Fold's.
//! - Ignored, in release: the whole campaign Phase 0 ran, with the review's
//!   families at Edit's offset bar, with a corner trailing inside a dip and
//!   with skewed corners dipping (`full_comparison_campaign`), and the timing
//!   table from 50 to 4,096 faces (`motion_timing`):
//!
//! ```sh
//! cargo test -p oristudio-fold --release --test motion -- --ignored --nocapture
//! ```

mod cases;
mod compare;
mod geometry;
mod oracle;
mod real;
mod sheets;
mod synth;

use std::collections::BTreeMap;
use std::time::Instant;

use oristudio_fold::State;
use oristudio_fold::motion::{
    ContactClass, Motion, Polygon, Span, Start, Tolerances, Trace, Verdict, check, trace,
};
use oristudio_fold::random::{Outcome, Rng, Sequence};

use compare::Tally;
use real::{
    FLAT_PARENT, RAISED, RealMotion, RealOptions, Turn, campaign_parents, grid_for, grid_state,
    real_motion, stress_motion,
};
use synth::{FAMILIES, Family};

/// Exit criterion 5's sampling.
pub const POSES: u32 = 3600;

/// For comparing with sampling: as exact as double precision allows.
/// `parallel` times the largest polygon drawn (1.5) stays under `depth`, so a
/// crossing between planes Edit's test would call parallel is never deeper
/// than the depth band, whatever the plane's tilt.
pub const COMPARE: Tolerances = Tolerances {
    contact: 1e-10,
    shrink: 1e-10,
    depth: 1e-10,
    axis: 1e-7,
    axial: 1e-12,
    parallel: 5e-11,
    planar: 1e-7,
    angle: 1e-12,
};

const FOLD: Tolerances = Tolerances::FOLD;

/// The comparison of one motion, and `check` (the pruned search) must give
/// `trace`'s crossing and touch.
pub fn compared(motion: &Motion, label: &str, tol: &Tolerances) -> (Tally, Trace) {
    compared_at(motion, label, tol, POSES)
}

/// [`compared`] at `poses` poses.
pub fn compared_at(motion: &Motion, label: &str, tol: &Tolerances, poses: u32) -> (Tally, Trace) {
    let (tally, traced) = compare::compare(motion, poses, label, tol);
    let checked = check(motion, tol).unwrap_or_else(|e| panic!("{label}: {e}"));
    assert_eq!(
        checked.crossing, traced.verdict.crossing,
        "{label}: check and trace"
    );
    assert_eq!(
        checked.touch, traced.verdict.touch,
        "{label}: check and trace (touch)"
    );
    (tally, traced)
}

fn print_problems(tally: &Tally) {
    for d in tally.sampled_only.iter().take(10) {
        println!("  sampled only: {d:?}");
    }
    for d in tally.unsampled.iter().take(10) {
        println!("  unsampled: {d:?}");
    }
    for d in tally.overlap_before_stop.iter().take(10) {
        println!("  overlapping before the stop: {d:?}");
    }
    for d in tally.first_disagree.iter().take(10) {
        println!("  first: {d}");
    }
}

fn assert_no_bugs(tally: &Tally, label: &str) {
    if tally.bugs() > 0 {
        print_problems(tally);
    }
    assert_eq!(tally.bugs(), 0, "{label}: {}", tally.summary());
}

/// Near-exact, the motion agrees with sampling.
pub fn assert_samples_agree(motion: &Motion, label: &str) -> Tally {
    assert_samples_agree_in(motion, label, &COMPARE)
}

/// In the given band, the motion agrees with sampling.
pub fn assert_samples_agree_in(motion: &Motion, label: &str, tol: &Tolerances) -> Tally {
    assert_samples_agree_at(motion, label, tol, POSES)
}

/// In the given band, the motion agrees with sampling at `poses` poses.
pub fn assert_samples_agree_at(
    motion: &Motion,
    label: &str,
    tol: &Tolerances,
    poses: u32,
) -> Tally {
    let (tally, _) = compared_at(motion, label, tol, poses);
    assert_no_bugs(&tally, label);
    tally
}

/// `count` motions of each family from `seed`, in one band.
fn synthetic(count: u64, seed: u64, tol: &Tolerances, band: &str) -> Tally {
    let mut total = Tally::default();
    for (k, family) in FAMILIES.into_iter().enumerate() {
        let mut tally = Tally::default();
        for i in 0..count {
            let motion = synth::motion(family, (k as u64 + seed) * 1_000_003 + i);
            let (t, _) = compared(&motion, &format!("{band} {family:?} {i}"), tol);
            tally.merge(t);
        }
        println!("{band}, {family:?}: {}", tally.summary());
        total.merge(tally);
    }
    total
}

#[test]
fn synthetic_motions_agree_with_sampling() {
    for (band, tol) in [("near-exact", COMPARE), ("Fold's band", FOLD)] {
        let tally = synthetic(40, 1, &tol, band);
        assert_no_bugs(&tally, band);
        // The families reach every way a crossing starts that they can, the
        // in-plane one paper sliding in edge on and stacked layers sliding.
        assert!(
            tally.spans > 30
                && tally.pass_throughs > 0
                && tally.edge_on_spans > 0
                && tally.sliding_pairs > 0,
            "{}",
            tally.summary()
        );
    }
}

/// A pair held back to be judged per sheet still stops the fold where it
/// crosses elsewhere (the motion's "Sliding is per sheet"): its planes
/// coincide over a stretch of the turn, so its runs in their plane wait for
/// every pair of its sheets, but a crossing outside every stretch, by the
/// walk or face on at an instant, is its own, and stops the fold as any
/// pair's does. These are the in-plane motions of the full campaign whose
/// first crossing is such a pair's, in the band the campaign drew each in,
/// each agreeing with sampling.
#[test]
fn a_pair_held_back_for_its_sheets_still_stops_the_fold_where_it_crosses_elsewhere() {
    let family = FAMILIES
        .iter()
        .position(|&f| f == Family::InPlane)
        .expect("the in-plane family") as u64;
    let cases = [
        (1610, "near-exact", COMPARE),
        (1129, "Fold's band", FOLD),
        (1249, "Fold's band", FOLD),
        (1458, "Fold's band", FOLD),
        (1553, "Fold's band", FOLD),
    ];
    for (i, band, tol) in cases {
        let label = format!("{band} InPlane {i}");
        let motion = synth::motion(Family::InPlane, (family + 1) * 1_000_003 + i);
        let traced = trace(&motion, &tol).unwrap_or_else(|e| panic!("{label}: {e}"));
        let crossing = traced
            .verdict
            .crossing
            .clone()
            .unwrap_or_else(|| panic!("{label}: no crossing"));
        let elsewhere = |stretches: &[[f64; 2]]| {
            stretches
                .iter()
                .all(|s| crossing.angle < s[0] - tol.angle || crossing.angle > s[1] + tol.angle)
        };
        let held = crossing.pairs.iter().any(|pair| {
            traced.pairs.iter().any(|p| {
                (p.moving, p.stationary) == (pair.moving, pair.stationary)
                    && !p.in_plane.is_empty()
                    && elsewhere(&p.in_plane)
            })
        });
        assert!(held, "{label}: {crossing:?}");
        assert_samples_agree_in(&motion, &label, &tol);
    }
}

/// Motions from campaign parents, in one band.
fn campaign(
    label: &str,
    parents: &[State],
    options: &RealOptions,
    tol: &Tolerances,
) -> (Tally, usize) {
    let mut tally = Tally::default();
    let (mut built, mut raised, mut standing, mut carried, mut faces) = (0, 0, 0, 0, 0);
    for (i, parent) in parents.iter().enumerate() {
        let mut rng = Rng::new(0xf01d_3d00 ^ i as u64);
        let Some(real) = real_motion(parent, &mut rng, options) else {
            continue;
        };
        built += 1;
        raised += usize::from(real.standing + real.carried > 0);
        standing += real.standing;
        carried += real.carried;
        faces += real.motion.moving.len() + real.motion.stationary.len();
        let (t, _) = compared(&real.motion, &format!("{label} {i}"), tol);
        tally.merge(t);
    }
    println!(
        "{label}: {built} motions ({raised} with raised flaps: {standing} standing, {carried} \
         carried), {faces} faces in all; {}",
        tally.summary()
    );
    (tally, built)
}

#[test]
fn campaign_motions_agree_with_sampling() {
    // Campaign states of 10 to 32 faces, so a debug build samples them in
    // seconds; the ignored campaign goes to 96. Its draws decide whether a
    // raised flap crosses, which is rare: these four motions hold one that
    // does. A flat parent's fold is the same in either band (every face is
    // in a plane through the fold line), so it runs in Fold's alone.
    let parents = campaign_parents(6, 8, 32, 10);
    let (flat, built) = campaign("Fold's band, flat parent", &parents, &FLAT_PARENT, &FOLD);
    assert_no_bugs(&flat, "flat parent");
    assert!(built >= 4, "{built} flat motions");
    // On a flat parent nothing but the axis and the planes ever meets.
    assert_eq!(flat.spans, 0);
    for (band, tol) in [("near-exact", COMPARE), ("Fold's band", FOLD)] {
        let (raised, built) = campaign(&format!("{band}, raised flaps"), &parents, &RAISED, &tol);
        assert_no_bugs(&raised, band);
        assert!(built >= 4, "{built} raised motions");
        assert!(raised.spans > 0, "{}", raised.summary());
    }
}

fn shuffled(motion: &Motion, rng: &mut Rng) -> Motion {
    let shuffle = |list: &mut Vec<Polygon>, rng: &mut Rng| {
        for k in (1..list.len()).rev() {
            list.swap(k, rng.below(k + 1));
        }
    };
    let mut out = motion.clone();
    shuffle(&mut out.moving, rng);
    shuffle(&mut out.stationary, rng);
    out
}

/// The same paper under other names, met in another order: the ids renamed
/// by a permutation drawn from `rng`, then the lists shuffled.
fn renamed(motion: &Motion, rng: &mut Rng) -> Motion {
    let mut ids: Vec<u32> = motion
        .moving
        .iter()
        .chain(&motion.stationary)
        .map(|p| p.id)
        .collect();
    for k in (1..ids.len()).rev() {
        ids.swap(k, rng.below(k + 1));
    }
    let mut out = motion.clone();
    for (p, id) in out
        .moving
        .iter_mut()
        .chain(out.stationary.iter_mut())
        .zip(ids)
    {
        p.id = id;
    }
    shuffled(&out, rng)
}

/// The touch by [`oristudio_fold::motion::Touch`]'s rule, read off a trace:
/// every pair's first genuine contact up to the crossing, those within
/// `tol.angle` of the first of them, and of those the smallest ids. Also how
/// many tie, and whether the earliest of them by its bits has other ids.
fn touch_by_the_rule(traced: &Trace, tol: &Tolerances) -> (Option<(u32, u32)>, usize, bool) {
    let until = traced
        .verdict
        .crossing
        .as_ref()
        .map_or(f64::INFINITY, |c| c.angle + tol.angle);
    let firsts: Vec<(f64, (u32, u32))> = traced
        .pairs
        .iter()
        .filter_map(|p| {
            p.contacts
                .iter()
                .filter(|c| c.class == ContactClass::Genuine)
                .map(|c| c.angle)
                .min_by(f64::total_cmp)
                .map(|angle| (angle, (p.moving, p.stationary)))
        })
        .filter(|&(angle, _)| angle <= until)
        .collect();
    let Some(first) = firsts.iter().map(|f| f.0).min_by(f64::total_cmp) else {
        return (None, 0, false);
    };
    let tied: Vec<(f64, (u32, u32))> = firsts
        .into_iter()
        .filter(|f| f.0 <= first + tol.angle)
        .collect();
    let by_ids = tied.iter().map(|f| f.1).min();
    let by_bits = tied
        .iter()
        .min_by(|x, y| x.0.total_cmp(&y.0).then(x.1.cmp(&y.1)))
        .map(|f| f.1);
    (by_ids, tied.len(), by_bits != by_ids)
}

#[test]
fn pairs_touching_together_report_the_smallest_ids_whatever_the_last_bits() {
    // A grid state stacks coincident layers, each its own isometry's image of
    // the same paper, so a fold of every layer on a side past a standing
    // stack first touches many pairs at one angle, apart in the last bits
    // only. The touch is the pair with the smallest ids among them: as built,
    // shuffled, rigidly moved (other last bits), and with the polygons
    // renamed and reordered, as a permuted state would give them.
    let mut motions: Vec<Motion> = Vec::new();
    for (n, both) in [(4, false), grid_for(100)] {
        let state = grid_state(n, both).expect("a grid");
        for i in 0..8u64 {
            let mut rng = Rng::new(0x70c4 ^ ((n as u64) << 8) ^ i);
            if let Some(real) = stress_motion(&state, &mut rng, 200) {
                motions.push(real.motion);
            }
        }
    }
    let (mut tied, mut by_bits) = (0, 0);
    for (i, motion) in motions.iter().enumerate() {
        let mut rng = Rng::new(0x5eed ^ i as u64);
        let other_names = renamed(motion, &mut rng);
        let variants = [
            motion.clone(),
            shuffled(motion, &mut rng),
            cases::rigidly_moved(motion, 0x3d00 ^ i as u64),
            other_names.clone(),
            cases::rigidly_moved(&other_names, 0x3e00 ^ i as u64),
        ];
        let mut found = Vec::new();
        for (v, variant) in variants.iter().enumerate() {
            let traced = trace(variant, &FOLD).expect("traced");
            let checked = check(variant, &FOLD).expect("checked");
            assert_eq!(
                checked.touch, traced.verdict.touch,
                "{i}/{v}: check and trace"
            );
            let (rule, count, bits_differ) = touch_by_the_rule(&traced, &FOLD);
            let reported = traced.verdict.touch.map(|t| (t.moving, t.stationary));
            assert_eq!(reported, rule, "{i}/{v}: {count} tied");
            tied += usize::from(count > 1);
            by_bits += usize::from(bits_differ);
            found.push(reported);
        }
        // One set of names gives one pair, in any order and any frame.
        assert_eq!(found[0], found[1], "{i}: shuffled");
        assert_eq!(found[0], found[2], "{i}: moved");
        assert_eq!(found[3], found[4], "{i}: renamed and moved");
    }
    println!(
        "{} motions in five forms each: {tied} with tied touches, {by_bits} whose earliest touch \
         by its bits is another pair",
        motions.len()
    );
    assert!(tied > 0 && by_bits > 0, "{tied} tied, {by_bits} by bits");
}

/// What the module's "Determinism" promises: repeated, the verdict and its
/// stats are the same, bit for bit; with the polygons in three other orders,
/// the verdict is (its crossing and touch, which is what a verdict's equality
/// compares), however its stats change. Returns how many cross, how many with
/// tied pairs, and how many orders changed the stats.
fn order_independent(motions: &[Motion], tol: &Tolerances) -> (usize, usize, usize) {
    let mut crossing = 0;
    let mut tied = 0;
    let mut stats_moved = 0;
    for (i, motion) in motions.iter().enumerate() {
        let a = check(motion, tol).expect("a");
        let again = check(motion, tol).expect("again");
        assert_eq!(a, again, "{i}: not repeatable");
        assert_eq!(a.stats, again.stats, "{i}: stats not repeatable");
        let mut rng = Rng::new(0x5_4ff1e ^ i as u64);
        for _ in 0..3 {
            let b = check(&shuffled(motion, &mut rng), tol).expect("b");
            assert_eq!(a, b, "{i}: order");
            stats_moved += usize::from(a.stats != b.stats);
        }
        crossing += usize::from(a.crossing.is_some());
        tied += usize::from(a.crossing.as_ref().is_some_and(|c| c.pairs.len() > 1));
    }
    (crossing, tied, stats_moved)
}

#[test]
fn the_answer_does_not_depend_on_the_order_of_the_polygons() {
    let mut motions: Vec<Motion> = Vec::new();
    for family in FAMILIES {
        motions.extend((0..20).map(|i| synth::motion(family, 7_000 + i)));
    }
    // Stacks of coincident layers turning past a standing stack: exact ties.
    let state = grid_state(4, false).expect("a grid");
    for i in 0..6u64 {
        let mut rng = Rng::new(0x0d3e ^ i);
        if let Some(real) = stress_motion(&state, &mut rng, 200) {
            motions.push(real.motion);
        }
    }
    for tol in [FOLD, COMPARE] {
        let (crossing, tied, stats_moved) = order_independent(&motions, &tol);
        println!(
            "{} motions ({crossing} crossing, {tied} with tied pairs) repeat exactly and give the \
             same crossing and touch under three shuffles each ({stats_moved} shuffles changed \
             the stats)",
            motions.len()
        );
        // The stats do move with the order, which is why they are no part of
        // the answer.
        assert!(
            crossing > 10 && tied > 0 && stats_moved > 0,
            "{crossing} crossing, {tied} tied, {stats_moved} with other stats"
        );
    }
}

/// The comparison catches a detector that is wrong: the same motions that
/// agree in full report bugs once their traces are altered.
#[test]
fn the_comparison_has_teeth() {
    let motions: Vec<Motion> = FAMILIES
        .into_iter()
        .filter(|&f| f != Family::Tangent)
        .flat_map(|f| (0..12).map(move |i| synth::motion(f, 9_000 + i)))
        .collect();
    let alter = |name: &str, change: &dyn Fn(&mut Trace, f64)| {
        let mut bugs = 0;
        for (i, motion) in motions.iter().enumerate() {
            let label = format!("{name} {i}");
            let (mut traced, sampled) = compare::run(motion, POSES, &COMPARE).expect("ran");
            let honest = compare::tally(motion, &traced, &sampled, &label, &COMPARE);
            assert_no_bugs(&honest, &label);
            change(&mut traced, motion.extent);
            bugs += compare::tally(motion, &traced, &sampled, &label, &COMPARE).bugs();
        }
        println!("{name}: {bugs} bugs");
        assert!(bugs > 0, "{name}: nothing noticed");
    };
    // Every crossing missed.
    alter("spans dropped", &|t, _| {
        for p in &mut t.pairs {
            p.spans.clear();
        }
        t.verdict.crossing = None;
    });
    // Every crossing found late.
    alter("spans late", &|t, extent| {
        let late = 0.05 * extent;
        for p in &mut t.pairs {
            for s in &mut p.spans {
                s.start = (s.start + late).min(s.end);
            }
        }
        if let Some(c) = &mut t.verdict.crossing {
            c.angle += late;
        }
    });
    // A crossing invented where the paper is clear.
    alter("span invented", &|t, extent| {
        for p in &mut t.pairs {
            if p.spans.is_empty() {
                p.spans.push(Span {
                    start: 0.1 * extent,
                    end: 0.2 * extent,
                    how: Start::Contact,
                    deep_at: Some(0.15 * extent),
                });
            }
        }
    });
}

/// Phase 0's whole comparison, in release: 2,000 motions of each family and
/// 60 campaign sequences (flat parents, and raised flaps), in both bands;
/// grid motions at the sizes sampling can still afford; the review's families
/// at Edit's offset bar (all 1,200, at 3,600 poses), with a corner trailing
/// inside a dip and with skewed corners dipping (all of them, at 36,000
/// poses, and the review's skewed corner at 360,000), in Fold's band; order
/// independence; and how far Fold's band moves the stop from the near-exact
/// one.
#[test]
#[ignore = "the full campaign: run in release with --ignored --nocapture"]
fn full_comparison_campaign() {
    let count: u64 = env("MOTION_SYNTHETIC", 2000) as u64;
    let sequences: u64 = env("MOTION_SEQUENCES", 60) as u64;
    let parents = campaign_parents(sequences, 14, 96, 10);
    let mut all = Tally::default();
    for (band, tol) in [("near-exact", COMPARE), ("Fold's band", FOLD)] {
        let tally = synthetic(count, 1, &tol, band);
        println!("{band}, all synthetic: {}", tally.summary());
        print_problems(&tally);
        all.merge(tally);
        let (flat, _) = campaign(
            &format!("{band}, flat parent"),
            &parents,
            &FLAT_PARENT,
            &tol,
        );
        print_problems(&flat);
        assert_eq!(flat.spans, 0, "a flat parent's fold crossed");
        all.merge(flat);
        let (raised, _) = campaign(&format!("{band}, raised flaps"), &parents, &RAISED, &tol);
        print_problems(&raised);
        all.merge(raised);
    }
    // The timing motions on grid states, at sizes sampling affords.
    let options = RealOptions {
        draws: 200,
        ..RAISED
    };
    for size in [50, 100, 250] {
        let (n, both) = grid_for(size);
        let state = grid_state(n, both).expect("grid");
        let (mut typical, mut stress) = (Tally::default(), Tally::default());
        let (mut t_built, mut s_built) = (0, 0);
        for i in 0..36u64 {
            let mut rng = Rng::new(0x7133_0000 ^ ((size as u64) << 12) ^ i);
            if t_built < 6
                && let Some(real) = real_motion(&state, &mut rng, &options)
            {
                let label = format!("grid {size} typical {i}");
                typical.merge(compared(&real.motion, &label, &COMPARE).0);
                t_built += 1;
            }
            if s_built < 6
                && let Some(real) = stress_motion(&state, &mut rng, 200)
            {
                let label = format!("grid {size} stress {i}");
                stress.merge(compared(&real.motion, &label, &COMPARE).0);
                s_built += 1;
            }
        }
        println!(
            "grid {size} ({} faces) typical: {}",
            state.faces().len(),
            typical.summary()
        );
        println!("grid {size} stress: {}", stress.summary());
        print_problems(&typical);
        print_problems(&stress);
        all.merge(typical);
        all.merge(stress);
    }
    // The review's families, in Fold's band.
    let mut offset_bar = Tally::default();
    for (label, motion) in cases::offset_bar_family(1) {
        offset_bar.merge(compared(&motion, &label, &FOLD).0);
    }
    println!(
        "Fold's band, paper at Edit's offset bar: {}",
        offset_bar.summary()
    );
    print_problems(&offset_bar);
    all.merge(offset_bar);
    let mut trailing = Tally::default();
    for (label, motion) in cases::trailing_corner_family() {
        trailing.merge(compared_at(&motion, &label, &FOLD, 36_000).0);
    }
    println!(
        "Fold's band, a corner trailing inside a dip, at 36,000 poses: {}",
        trailing.summary()
    );
    print_problems(&trailing);
    all.merge(trailing);
    let mut skewed = Tally::default();
    for corner in cases::skewed_corner_family() {
        skewed.merge(compared_at(&corner.motion, &corner.label, &FOLD, 36_000).0);
    }
    for card in [false, true] {
        let motion = cases::skewed_corner_review(card);
        skewed.merge(compared_at(&motion, "the review's skewed corner", &FOLD, 360_000).0);
    }
    println!(
        "Fold's band, skewed corners dipping, at 36,000 poses (the review's motions at \
         360,000): {}",
        skewed.summary()
    );
    print_problems(&skewed);
    all.merge(skewed);
    println!("everything: {}", all.summary());
    assert_eq!(all.bugs(), 0, "{}", all.summary());

    // Order independence on the campaign's raised motions and grid stacks.
    let mut motions: Vec<Motion> = Vec::new();
    for (i, parent) in parents.iter().enumerate() {
        let mut rng = Rng::new(0xabc ^ i as u64);
        if let Some(real) = real_motion(
            parent,
            &mut rng,
            &RealOptions {
                draws: 40,
                ..RAISED
            },
        ) {
            motions.push(real.motion);
        }
    }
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
    for tol in [FOLD, COMPARE] {
        let (crossing, tied, stats_moved) = order_independent(&motions, &tol);
        println!(
            "order: {} motions ({crossing} crossing, {tied} tied) give one answer ({stats_moved} \
             shuffles changed the stats)",
            motions.len()
        );
    }

    // Fold's band against the near-exact one: how far the stop moves, and how
    // often the verdict changes.
    let mut by: BTreeMap<String, (usize, usize, usize, usize, f64)> = BTreeMap::new();
    let mut sources: Vec<(String, Motion)> = Vec::new();
    for family in FAMILIES {
        sources
            .extend((0..count).map(|i| (format!("{family:?}"), synth::motion(family, 40_000 + i))));
    }
    for (i, parent) in parents.iter().enumerate() {
        let mut rng = Rng::new(0xba2d ^ i as u64);
        if let Some(real) = real_motion(parent, &mut rng, &RAISED) {
            sources.push(("campaign".to_string(), real.motion));
        }
    }
    for (source, motion) in &sources {
        let near = check(motion, &COMPARE).expect("near-exact").crossing;
        let fold = check(motion, &FOLD).expect("Fold's").crossing;
        let e = by.entry(source.clone()).or_default();
        e.0 += 1;
        match (near, fold) {
            (None, None) => e.1 += 1,
            (Some(a), Some(b)) => {
                e.1 += 1;
                e.4 = e.4.max((a.angle - b.angle).abs());
            }
            (Some(_), None) => e.2 += 1,
            (None, Some(_)) => e.3 += 1,
        }
    }
    for (source, (n, same, near_only, fold_only, worst)) in &by {
        println!(
            "{source}: {n} motions, {same} same verdict (worst stop shift {worst:.3e} rad), \
             {near_only} cross only near-exactly, {fold_only} only in Fold's band"
        );
    }
}

fn env(name: &str, default: usize) -> usize {
    std::env::var(name)
        .ok()
        .and_then(|v| v.parse().ok())
        .unwrap_or(default)
}

/// Per size, the first state of each of `sequences` campaign sequences
/// (`steps` draws each) with at least that many faces.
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
    verdict: Verdict,
}

fn time_motion(real: &RealMotion) -> Timed {
    const REPEAT: usize = 3;
    let mut best = f64::INFINITY;
    let mut verdict = None;
    for _ in 0..REPEAT {
        let t = Instant::now();
        let v = check(&real.motion, &FOLD).expect("checked");
        best = best.min(t.elapsed().as_secs_f64());
        verdict = Some(v);
    }
    Timed {
        faces: real.motion.moving.len() + real.motion.stationary.len(),
        moving: real.motion.moving.len(),
        raised: real.standing_faces + real.carried_faces,
        seconds: best,
        verdict: verdict.expect("ran"),
    }
}

fn row(family: &str, size: usize, built: &[RealMotion]) {
    if built.is_empty() {
        println!("| {family} | {size} | — | 0 | — | — | no motion built |");
        return;
    }
    let mut timed: Vec<Timed> = built.iter().map(time_motion).collect();
    timed.sort_by(|a, b| a.seconds.total_cmp(&b.seconds));
    let median = &timed[timed.len() / 2];
    let worst = &timed[timed.len() - 1];
    let faces: Vec<usize> = timed.iter().map(|t| t.faces).collect();
    let fmin = faces.iter().min().copied().unwrap_or(0);
    let fmax = faces.iter().max().copied().unwrap_or(0);
    let stops = timed
        .iter()
        .filter(|t| t.verdict.crossing.is_some())
        .count();
    let s = &worst.verdict.stats;
    println!(
        "| {family} | {size} | {fmin}–{fmax} | {} ({stops} stop) | {:.2} | {:.2} | {} faces ({} \
         moving, {} raised): {} pairs, {} axial, {} bounds, {} plane, {} late, {} narrow, {} \
         contacts, {} static tests; stop {} |",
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
            .verdict
            .crossing
            .as_ref()
            .map_or("none".to_string(), |c| format!(
                "{:.2}°",
                c.angle.to_degrees()
            )),
    );
}

/// What the check costs, from 50 to 4,096 faces, on this thread: median and
/// worst of `MOTION_TIMING_MOTIONS` (8) motions per row, each the fastest of
/// three runs, in Fold's band.
///
/// - **grid**: a square precreased along a grid and its diagonals, folded in
///   half twice and along a diagonal, all through the engine (the
///   box-pleating shape of real models near the face cap). *Typical*: a fold
///   drawn as the campaign draws it, up to three standing and two carried
///   flaps, a random turn. *Stress*: every layer on a side turning through π
///   past a standing stack of every layer beyond a parallel line, carrying
///   another.
/// - **campaign**: the first state of each flat-campaign sequence with at
///   least the size's faces, typical motions (the campaign stalls near a
///   thousand faces, so it stops at 1,000).
#[test]
#[ignore = "timing: run in release with --ignored --nocapture"]
fn motion_timing() {
    const SIZES: [usize; 7] = [50, 100, 250, 500, 1000, 2000, 4096];
    let motions = env("MOTION_TIMING_MOTIONS", 8);
    let options = RealOptions {
        draws: 200,
        standing: 3,
        carried: 2,
        turn: Turn::Random,
    };
    let campaign_sizes: Vec<usize> = SIZES.iter().copied().filter(|&s| s <= 1000).collect();
    let campaign = campaign_states(&campaign_sizes, 24, 220);
    println!("| family | size | faces | motions | median ms | worst ms | the worst motion |");
    println!("|---|---|---|---|---|---|---|");
    for &size in &SIZES {
        let (n, both) = grid_for(size);
        let Some(state) = grid_state(n, both) else {
            println!("| grid | {size} | — | 0 | — | — | no state |");
            continue;
        };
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
        row("grid typical", size, &typical);
        row("grid stress", size, &stress);
        if let Some(k) = campaign_sizes.iter().position(|&s| s == size) {
            let mut built = Vec::new();
            for (i, s) in campaign[k].iter().enumerate().take(motions) {
                let mut rng = Rng::new(0xca3a_0000 ^ ((size as u64) << 12) ^ i as u64);
                if let Some(real) = real_motion(s, &mut rng, &options) {
                    built.push(real);
                }
            }
            row("campaign typical", size, &built);
        }
    }
}
