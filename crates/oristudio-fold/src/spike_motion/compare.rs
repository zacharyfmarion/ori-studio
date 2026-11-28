//! The detector against the oracle, pair by pair, every disagreement
//! classified.
//!
//! For each moving × stationary pair the detector's spans are laid against
//! what the oracle saw: the poses at which the pair crossed (grouped into
//! runs of consecutive poses, a run being deep when some pose in it is
//! deeper than the depth band), the poses at which it was coplanar and
//! shared paper, and what bisection found between poses.
//!
//! - **Agreement**: every pose of a deep run lies in a span, every pose
//!   inside a span crossed, every pass-through the detector reports the
//!   oracle saw (a flip between poses, or stacked at a pose), and the other
//!   way round.
//! - **Short span**: a span with no pose inside it, shorter than the step or
//!   between two poses, confirmed by the oracle at its middle and at its
//!   deep point. Split by whether its start and end are one feature's two
//!   roots (a dip: a near-tangency) or two features (a brief real crossing
//!   that the poses step over).
//! - **Band**: a pose inside a span that the oracle sees clear, but sees
//!   crossing once its shrink is taken away: the paper crosses by less than
//!   the band there, near a span's end.
//! - **Shallow run**: poses the oracle sees crossing, all shallower than the
//!   depth band, with no span: a touch both call a touch.
//! - **Tangency**: a genuine contact with no span through it (touches, does
//!   not cross). Confirmed by the brute-force gap being zero there.
//! - **Sampled only**: something the oracle saw outside every span: the
//!   detector missed it.
//! - **Unsampled**: a pose inside a span the oracle sees clear even with no
//!   shrink, or a pass-through the oracle cannot confirm: the detector
//!   invented it.
//!
//! The first five are tangencies or near-tangencies, which exit criterion 5
//! allows; the last two are bugs, each reported with its numbers.

use std::ops::Range;

use super::sample::{self, Between, SampleTolerances, Sampled, Seen};
use super::{Class, Feature, Motion, Options, PairReport, Report, Span, Start, Tolerances, check};

/// One disagreement, with what was found there.
#[derive(Debug, Clone, PartialEq)]
pub struct Disagreement {
    pub moving: usize,
    pub stationary: usize,
    pub angle: f64,
    /// The oracle's verdict at that angle.
    pub oracle: Option<Seen>,
    /// The brute-force feature distance there.
    pub gap: f64,
    pub note: String,
}

#[derive(Debug, Clone, Default, PartialEq)]
pub struct Tally {
    pub motions: u64,
    pub pairs: u64,
    pub pairs_crossing: u64,
    pub spans: u64,
    pub agreeing_pairs: u64,
    /// Spans no pose fell in, confirmed crossing by the oracle at their
    /// middle and deep at their deep point.
    pub short_spans: u64,
    /// Of those, starting and ending at one feature's two roots (a dip).
    pub short_spans_one_feature: u64,
    pub short_spans_unconfirmed: u64,
    pub longest_short_span: f64,
    /// Spans whose poses all cross shallowly, deep only between poses
    /// (confirmed at their deep point).
    pub deep_between_poses: u64,
    /// Poses inside a span that cross only inside the shrink band.
    pub band_poses: u64,
    /// Runs of crossing poses shallower than the depth band throughout, with
    /// no span: touches.
    pub shallow_runs: u64,
    /// Genuine contacts with no crossing through them.
    pub tangencies: u64,
    /// Of those, at the start and at the end of the turn.
    pub tangencies_at_start: u64,
    pub tangencies_at_end: u64,
    /// Motions whose paper touches mid-turn before it first crosses (or
    /// touches and never crosses): where "stop at first touch" and "stop at
    /// first crossing" differ.
    pub touch_before_crossing: u64,
    /// Of those, with a brute-force gap at the contact above twice the
    /// contact band (1e-9 at least).
    pub tangencies_unconfirmed: u64,
    /// The detector's face-on pass-throughs.
    pub pass_throughs: u64,
    /// ... that the oracle saw as a flip between two poses.
    pub pass_throughs_flipped: u64,
    /// ... that the oracle saw stacked at a pose.
    pub pass_throughs_stacked: u64,
    /// ... that the oracle sees stacked at the instant, with no flip between
    /// poses (the overlap is too small or too brief for the poses).
    pub pass_throughs_instant: u64,
    pub pass_throughs_unconfirmed: u64,
    /// The detector's edge-on spans (a plane turning in itself).
    pub edge_on_spans: u64,
    /// Pairs both call stacked from the start, sliding.
    pub sliding_pairs: u64,
    /// Crossings the oracle found between poses by bisection, inside spans.
    pub stepped_crossings: u64,
    /// Spans never deeper than the band that took the paper through (a
    /// sweep through nearly coplanar paper), confirmed by the oracle's
    /// sides just outside them.
    pub shallow_through: u64,
    pub sampled_only: Vec<Disagreement>,
    pub unsampled: Vec<Disagreement>,
    pub unexplained_starts: u64,
    /// The first crossing: the oracle's first sight of a crossing is at the
    /// detector's angle or the first pose after it, or both see none.
    pub first_agree: u64,
    /// The detector's first crossing is a span no pose falls in.
    pub first_short: u64,
    /// The oracle's first sight is later, and every pose between crosses
    /// only inside the band.
    pub first_band: u64,
    pub first_disagree: Vec<String>,
    pub axis_pairs: u64,
    pub coplanar_pairs: u64,
    pub coplanar_moments: u64,
}

impl Tally {
    pub fn merge(&mut self, other: Tally) {
        self.motions += other.motions;
        self.pairs += other.pairs;
        self.pairs_crossing += other.pairs_crossing;
        self.spans += other.spans;
        self.agreeing_pairs += other.agreeing_pairs;
        self.short_spans += other.short_spans;
        self.short_spans_one_feature += other.short_spans_one_feature;
        self.short_spans_unconfirmed += other.short_spans_unconfirmed;
        self.longest_short_span = self.longest_short_span.max(other.longest_short_span);
        self.deep_between_poses += other.deep_between_poses;
        self.band_poses += other.band_poses;
        self.shallow_runs += other.shallow_runs;
        self.tangencies += other.tangencies;
        self.tangencies_at_start += other.tangencies_at_start;
        self.tangencies_at_end += other.tangencies_at_end;
        self.touch_before_crossing += other.touch_before_crossing;
        self.tangencies_unconfirmed += other.tangencies_unconfirmed;
        self.pass_throughs += other.pass_throughs;
        self.pass_throughs_flipped += other.pass_throughs_flipped;
        self.pass_throughs_stacked += other.pass_throughs_stacked;
        self.pass_throughs_instant += other.pass_throughs_instant;
        self.pass_throughs_unconfirmed += other.pass_throughs_unconfirmed;
        self.edge_on_spans += other.edge_on_spans;
        self.sliding_pairs += other.sliding_pairs;
        self.stepped_crossings += other.stepped_crossings;
        self.shallow_through += other.shallow_through;
        self.sampled_only.extend(other.sampled_only);
        self.unsampled.extend(other.unsampled);
        self.unexplained_starts += other.unexplained_starts;
        self.first_agree += other.first_agree;
        self.first_short += other.first_short;
        self.first_band += other.first_band;
        self.first_disagree.extend(other.first_disagree);
        self.axis_pairs += other.axis_pairs;
        self.coplanar_pairs += other.coplanar_pairs;
        self.coplanar_moments += other.coplanar_moments;
    }

    /// Disagreements that are not tangencies or near-tangencies.
    pub fn bugs(&self) -> usize {
        self.sampled_only.len()
            + self.unsampled.len()
            + self.first_disagree.len()
            + self.unexplained_starts as usize
            + self.short_spans_unconfirmed as usize
            + self.tangencies_unconfirmed as usize
            + self.pass_throughs_unconfirmed as usize
    }

    pub fn summary(&self) -> String {
        format!(
            "motions {}, pairs {} ({} crossing, {} agreeing), spans {}; near-tangencies: \
             {} short spans ({} one feature's dip, longest {:.3e} rad), {} deep only between \
             poses, {} band poses, {} shallow runs; tangencies {} ({} at the start, {} at the end; \
             {} motions touch mid-turn before crossing); coplanar: {} pass-throughs ({} flipped, \
             {} stacked at a pose, {} at the instant only), {} edge-on spans, {} sliding pairs; \
             {} stepped crossings, {} shallow sweeps through; first crossing: {} agree, {} short, \
             {} band, {} disagree; \
             bugs: {} sampled-only, {} unsampled, {} unexplained starts, {} unconfirmed short \
             spans, {} unconfirmed tangencies, {} unconfirmed pass-throughs; axis pairs {}, \
             coplanar pairs {}, axial coplanar moments {}",
            self.motions,
            self.pairs,
            self.pairs_crossing,
            self.agreeing_pairs,
            self.spans,
            self.short_spans,
            self.short_spans_one_feature,
            self.longest_short_span,
            self.deep_between_poses,
            self.band_poses,
            self.shallow_runs,
            self.tangencies,
            self.tangencies_at_start,
            self.tangencies_at_end,
            self.touch_before_crossing,
            self.pass_throughs,
            self.pass_throughs_flipped,
            self.pass_throughs_stacked,
            self.pass_throughs_instant,
            self.edge_on_spans,
            self.sliding_pairs,
            self.stepped_crossings,
            self.shallow_through,
            self.first_agree,
            self.first_short,
            self.first_band,
            self.first_disagree.len(),
            self.sampled_only.len(),
            self.unsampled.len(),
            self.unexplained_starts,
            self.short_spans_unconfirmed,
            self.tangencies_unconfirmed,
            self.pass_throughs_unconfirmed,
            self.axis_pairs,
            self.coplanar_pairs,
            self.coplanar_moments,
        )
    }
}

const EPS: f64 = 1e-9;

/// The poses strictly inside a span.
fn poses_inside(span: &Span, step: f64, poses: u32) -> Range<u32> {
    let lo = ((span.start + EPS) / step).floor() as u32 + 1;
    let mut hi = lo;
    while hi <= poses && f64::from(hi) * step < span.end - EPS {
        hi += 1;
    }
    lo.min(poses + 1)..hi.min(poses + 1)
}

/// The oracle's bands for the detector's.
pub fn sample_tolerances(tol: &Tolerances) -> SampleTolerances {
    SampleTolerances {
        shrink: tol.shrink,
        axis: tol.axis,
        depth: tol.depth,
        coplanar: tol.contact,
        parallel: tol.parallel,
        area: tol.area,
    }
}

/// Compare one motion. `poses` is 3,600 for exit criterion 5.
pub fn compare(motion: &Motion, poses: u32, label: &str) -> Option<(Tally, Report, Sampled)> {
    compare_with(
        motion,
        poses,
        label,
        &Options::diagnostic(Tolerances::COMPARE),
    )
}

fn crossing_span(span: &Span) -> bool {
    !matches!(span.how, Start::PassThrough | Start::EdgeOn)
}

/// Runs of consecutive poses.
fn runs(poses: &[u32]) -> Vec<Vec<u32>> {
    let mut out: Vec<Vec<u32>> = Vec::new();
    for &k in poses {
        match out.last_mut() {
            Some(run) if run.last().is_some_and(|&l| l + 1 == k) => run.push(k),
            _ => out.push(vec![k]),
        }
    }
    out
}

/// [`compare`] with the detector's options given (diagnostic mode); the
/// oracle uses the matching bands.
pub fn compare_with(
    motion: &Motion,
    poses: u32,
    label: &str,
    options: &Options,
) -> Option<(Tally, Report, Sampled)> {
    let stol = sample_tolerances(&options.tol);
    let report = check(motion, options).ok()?;
    let sampled = sample::sample(motion, poses, &stol)?;
    let theta = motion.turn;
    let step = theta / f64::from(poses);
    let mut tally = Tally {
        motions: 1,
        pairs: (motion.moving.len() * motion.stationary.len()) as u64,
        axis_pairs: report.axis_pairs,
        coplanar_pairs: report.coplanar_pairs,
        coplanar_moments: report.coplanar_moments.len() as u64,
        ..Tally::default()
    };
    let seen = |m: usize, s: usize, phi: f64| sample::seen_at(motion, m, s, phi, &stol);
    let crosses =
        |m: usize, s: usize, phi: f64| matches!(seen(m, s, phi), Some(Seen::Deep | Seen::Shallow));
    let band_at = |m: usize, s: usize, phi: f64| {
        matches!(
            sample::seen_unshrunk_at(motion, m, s, phi, &stol),
            Some(Seen::Deep | Seen::Shallow)
        )
    };
    let disagreement = |m: usize, s: usize, phi: f64, note: String| Disagreement {
        moving: m,
        stationary: s,
        angle: phi,
        oracle: seen(m, s, phi),
        gap: sample::gap_at(motion, m, s, phi).unwrap_or(f64::NAN),
        note,
    };
    let empty: Vec<Span> = Vec::new();
    let mut mid_touch: Option<f64> = None;
    // The oracle's first sight of anything that stops the fold.
    let mut oracle_first: Option<f64> = None;
    let mut see_first = |at: f64| {
        oracle_first = Some(oracle_first.map_or(at, |o: f64| o.min(at)));
    };
    for m in 0..motion.moving.len() {
        for s in 0..motion.stationary.len() {
            let key = (m, s);
            let pair: Option<&PairReport> = report
                .pairs
                .iter()
                .find(|p| p.moving == m && p.stationary == s);
            let spans: &[Span] = pair.map_or(&empty[..], |p| &p.spans[..]);
            let throughout = pair.is_some_and(|p| p.coplanar_throughout);
            let sliding = pair.is_some_and(|p| p.sliding);
            let hits: &[u32] = sampled.crossings.get(&key).map_or(&[], Vec::as_slice);
            let deep: &[u32] = sampled.deep.get(&key).map_or(&[], Vec::as_slice);
            let through: &[u32] = sampled.through.get(&key).map_or(&[], Vec::as_slice);
            let stacked: &[u32] = sampled.stacked.get(&key).map_or(&[], Vec::as_slice);
            let between: &[(f64, Between)] = sampled.between.get(&key).map_or(&[], Vec::as_slice);
            // A coincidence of planes is Edit's band wide: an oracle pose or
            // bisection inside it is evidence of the detector's instant.
            let window =
                if stacked.is_empty() && !spans.iter().any(|sp| sp.how == Start::PassThrough) {
                    EPS
                } else {
                    coplanar_window(motion, m, s, &options.tol)
                };
            let in_any = |phi: f64| {
                spans.iter().any(|sp| {
                    let slack = if sp.how == Start::PassThrough {
                        window
                    } else {
                        EPS
                    };
                    phi >= sp.start - slack && phi <= sp.end + slack
                })
            };
            let mut agree = true;
            if !spans.is_empty() || !hits.is_empty() || !between.is_empty() {
                tally.pairs_crossing += 1;
            }
            // Crossing poses, by run.
            for run in runs(hits) {
                let is_deep = run.iter().any(|k| deep.binary_search(k).is_ok());
                let is_through = run.iter().all(|k| through.binary_search(k).is_ok());
                if !is_deep && !is_through {
                    if !run.iter().any(|&k| in_any(sampled.angle(theta, k))) {
                        tally.shallow_runs += 1;
                    }
                    continue;
                }
                if let Some(&k) = run.first()
                    && !throughout
                {
                    see_first(sampled.angle(theta, k));
                }
                for &k in &run {
                    let phi = sampled.angle(theta, k);
                    if !in_any(phi) {
                        agree = false;
                        tally.sampled_only.push(disagreement(
                            m,
                            s,
                            phi,
                            format!("{label}: oracle crossing at pose {k} outside every span"),
                        ));
                    }
                }
            }
            // What bisection found between poses.
            for &(at, what) in between {
                match what {
                    Between::Shallow => {}
                    Between::Deep | Between::PassThrough => {
                        see_first(at);
                        if !in_any(at) {
                            agree = false;
                            tally.sampled_only.push(disagreement(
                                m,
                                s,
                                at,
                                format!(
                                    "{label}: oracle {what:?} between poses outside every span"
                                ),
                            ));
                        } else if what == Between::Deep {
                            tally.stepped_crossings += 1;
                        }
                    }
                }
            }
            // Coplanar poses sharing paper, strictly inside the turn.
            let start_stacked = stacked.first() == Some(&0);
            if throughout {
                if sliding != start_stacked {
                    agree = false;
                    tally.sampled_only.push(disagreement(
                        m,
                        s,
                        0.0,
                        format!(
                            "{label}: detector sliding {sliding}, oracle stacked at the start \
                             {start_stacked}"
                        ),
                    ));
                }
                tally.sliding_pairs += u64::from(sliding && start_stacked);
            }
            for &k in stacked.iter().filter(|&&k| k > 0 && k < poses) {
                let phi = sampled.angle(theta, k);
                if sliding {
                    continue;
                }
                see_first(phi);
                if !in_any(phi) {
                    agree = false;
                    tally.sampled_only.push(disagreement(
                        m,
                        s,
                        phi,
                        format!("{label}: oracle stacked at pose {k} outside every span"),
                    ));
                }
            }
            for sp in spans {
                tally.spans += 1;
                match sp.how {
                    Start::Unexplained => tally.unexplained_starts += 1,
                    Start::PassThrough => {
                        tally.pass_throughs += 1;
                        let at = sp.start;
                        if between
                            .iter()
                            .any(|&(x, w)| w == Between::PassThrough && (x - at).abs() <= window)
                        {
                            tally.pass_throughs_flipped += 1;
                        } else if stacked
                            .iter()
                            .any(|&k| (sampled.angle(theta, k) - at).abs() <= window)
                        {
                            tally.pass_throughs_stacked += 1;
                        } else if seen(m, s, at) == Some(Seen::Stacked) {
                            tally.pass_throughs_instant += 1;
                        } else {
                            tally.pass_throughs_unconfirmed += 1;
                            agree = false;
                            tally.unsampled.push(disagreement(
                                m,
                                s,
                                at,
                                format!("{label}: pass-through at {at:.12} the oracle cannot see"),
                            ));
                        }
                        continue;
                    }
                    Start::EdgeOn => tally.edge_on_spans += 1,
                    _ => {}
                }
                let inside = poses_inside(sp, step, poses);
                for k in inside.clone() {
                    let phi = sampled.angle(theta, k);
                    let hit = if crossing_span(sp) {
                        hits.binary_search(&k).is_ok()
                    } else {
                        stacked.binary_search(&k).is_ok()
                    };
                    if hit {
                        continue;
                    }
                    if crossing_span(sp) && band_at(m, s, phi) {
                        tally.band_poses += 1;
                    } else {
                        agree = false;
                        tally.unsampled.push(disagreement(
                            m,
                            s,
                            phi,
                            format!(
                                "{label}: pose {k} inside span [{:.12}, {:.12}] ({:?}) seen clear",
                                sp.start, sp.end, sp.how
                            ),
                        ));
                    }
                }
                if !crossing_span(sp) {
                    continue;
                }
                // A crossing that never got deeper than the band must have
                // taken the paper through: the oracle's sides just outside
                // it differ.
                let Some(deep_at) = sp.deep_at else {
                    let side = |phi: f64| sample::side_at(motion, m, s, phi, &stol);
                    let (before, after) = (side(sp.start - EPS), side(sp.end + EPS));
                    if matches!((before, after), (Some(x), Some(y)) if x != y) {
                        tally.shallow_through += 1;
                        if inside.is_empty() {
                            see_first(0.5 * (sp.start + sp.end));
                        }
                    } else {
                        tally.short_spans_unconfirmed += 1;
                        agree = false;
                        tally.unsampled.push(disagreement(
                            m,
                            s,
                            sp.start,
                            format!(
                                "{label}: shallow span [{:.12}, {:.12}] the oracle does not see \
                                 take the paper through ({before:?}, {after:?})",
                                sp.start, sp.end
                            ),
                        ));
                    }
                    continue;
                };
                let deep_inside = inside.clone().any(|k| deep.binary_search(&k).is_ok());
                if inside.is_empty() {
                    let mid = 0.5 * (sp.start + sp.end);
                    let confirmed = (crosses(m, s, mid) || band_at(m, s, mid))
                        && seen(m, s, deep_at) == Some(Seen::Deep);
                    if confirmed {
                        tally.short_spans += 1;
                        tally.longest_short_span = tally.longest_short_span.max(sp.end - sp.start);
                        if one_feature(pair, sp) {
                            tally.short_spans_one_feature += 1;
                        }
                        // Where the oracle confirmed it.
                        see_first(mid);
                    } else {
                        tally.short_spans_unconfirmed += 1;
                        agree = false;
                        tally.unsampled.push(disagreement(
                            m,
                            s,
                            mid,
                            format!(
                                "{label}: short span [{:.12}, {:.12}] the oracle cannot confirm",
                                sp.start, sp.end
                            ),
                        ));
                    }
                } else if !deep_inside {
                    if seen(m, s, deep_at) == Some(Seen::Deep) {
                        tally.deep_between_poses += 1;
                    } else {
                        tally.short_spans_unconfirmed += 1;
                        agree = false;
                        tally.unsampled.push(disagreement(
                            m,
                            s,
                            deep_at,
                            format!(
                                "{label}: span [{:.12}, {:.12}] deep at {deep_at:.12}, which the \
                                 oracle sees shallow",
                                sp.start, sp.end
                            ),
                        ));
                    }
                }
            }
            if let Some(p) = pair {
                // One touch per pair and angle, however many features met
                // there.
                let mut touches: Vec<f64> = p
                    .events
                    .iter()
                    .filter(|e| e.class == Class::Genuine)
                    .map(|e| e.angle)
                    .filter(|&a| !in_any(a))
                    .collect();
                touches.sort_by(f64::total_cmp);
                touches.dedup_by(|x, y| (*x - *y).abs() <= 1e-12);
                if let Some(&a) = touches.iter().find(|&&a| a > 1e-12 && a < theta - 1e-12) {
                    mid_touch = Some(mid_touch.map_or(a, |m: f64| m.min(a)));
                }
                for angle in touches {
                    tally.tangencies += 1;
                    if angle <= 1e-12 {
                        tally.tangencies_at_start += 1;
                    } else if angle >= theta - 1e-12 {
                        tally.tangencies_at_end += 1;
                    }
                    // A touch is a contact inside the contact band: the
                    // features come within it of each other there.
                    let gap = sample::gap_at(motion, m, s, angle).unwrap_or(f64::INFINITY);
                    if gap > (2.0 * options.tol.contact).max(1e-9) {
                        tally.tangencies_unconfirmed += 1;
                    }
                }
            }
            if agree {
                tally.agreeing_pairs += 1;
            }
        }
    }
    if let Some(t) = mid_touch
        && report.first_crossing.is_none_or(|c| t < c.angle - 1e-12)
    {
        tally.touch_before_crossing += 1;
    }
    // The first crossing over all pairs.
    let first_span = report.first_crossing.and_then(|hit| {
        report
            .pairs
            .iter()
            .filter(|p| {
                motion.moving[p.moving].id == hit.moving
                    && motion.stationary[p.stationary].id == hit.stationary
            })
            .flat_map(|p| p.spans.iter().map(move |sp| (p.moving, p.stationary, *sp)))
            .find(|(_, _, sp)| sp.start == hit.angle)
    });
    // An instant's evidence can sit anywhere in Edit's band about it.
    let early = match first_span {
        Some((m, s, sp)) if sp.how == Start::PassThrough => {
            coplanar_window(motion, m, s, &options.tol)
        }
        _ => EPS,
    };
    // A first span no pose falls in is seen only where the oracle confirmed
    // it (between poses): counted apart from agreement at a pose.
    let first_is_short = first_span
        .is_some_and(|(_, _, sp)| crossing_span(&sp) && poses_inside(&sp, step, poses).is_empty());
    match (report.first_crossing, oracle_first) {
        (None, None) => tally.first_agree += 1,
        (Some(hit), Some(o)) if o >= hit.angle - early && o <= hit.angle + step + EPS => {
            if first_is_short {
                tally.first_short += 1;
            } else {
                tally.first_agree += 1;
            }
        }
        (Some(hit), Some(o)) if o < hit.angle - early => tally.first_disagree.push(format!(
            "{label}: detector {:.12} ({:?}), oracle earlier at {o:.12}",
            hit.angle, hit.how
        )),
        (Some(hit), o) => match first_span {
            // The oracle saw nothing by the first pose after the detector's
            // angle: the first span holds no pose, or crosses only inside
            // the band up to the oracle's first sight.
            Some((m, s, sp)) => {
                let inside = poses_inside(&sp, step, poses);
                let until = o.map_or(poses + 1, |o| ((o - EPS) / step).floor() as u32 + 1);
                if inside.is_empty() || !crossing_span(&sp) {
                    tally.first_short += 1;
                } else if inside
                    .clone()
                    .filter(|&k| k < until)
                    .all(|k| band_at(m, s, sampled.angle(theta, k)))
                {
                    tally.first_band += 1;
                } else {
                    tally.first_disagree.push(format!(
                        "{label}: detector {:.12} ({:?}), oracle {o:?}",
                        hit.angle, hit.how
                    ));
                }
            }
            None => tally
                .first_disagree
                .push(format!("{label}: detector {:.12} has no span", hit.angle)),
        },
        (None, Some(o)) => tally
            .first_disagree
            .push(format!("{label}: detector none, oracle at {o:.12}")),
    }
    Some((tally, report, sampled))
}

/// How far from the instant two planes coinciding stay within Edit's band:
/// near a best alignment at angle `α` their normals' angle is
/// `√(α² + r (φ − φ*)²)`, `r` the product of the normals' horizontal
/// lengths, so the band is at most `tol.parallel / √r` either side.
fn coplanar_window(motion: &Motion, m: usize, s: usize, tol: &Tolerances) -> f64 {
    let Some(frame) = super::geom::AxisFrame::new(&motion.axis) else {
        return EPS;
    };
    let prepared = |p: Option<&super::Polygon>, i: usize| {
        p.and_then(|p| super::geom::Prepared::new(i, p, &frame, tol).ok())
    };
    let (Some(a), Some(b)) = (
        prepared(motion.moving.get(m), m),
        prepared(motion.stationary.get(s), s),
    ) else {
        return EPS;
    };
    let r = a.normal[0].hypot(a.normal[1]) * b.normal[0].hypot(b.normal[1]);
    (tol.parallel / r.max(1e-12).sqrt()).min(1e-3) + EPS
}

/// The span starts and ends at the two roots of one feature's equation.
fn one_feature(pair: Option<&PairReport>, span: &Span) -> bool {
    let Some(p) = pair else {
        return false;
    };
    let at = |x: f64| -> Vec<Feature> {
        p.events
            .iter()
            .filter(|e| (e.angle - x).abs() <= 1e-12)
            .map(|e| e.feature)
            .collect()
    };
    let (start, end) = (at(span.start), at(span.end));
    start.iter().any(|f| end.contains(f))
}

/// The detector's static test at one angle.
pub fn detector_crossing_at(
    motion: &Motion,
    m: usize,
    s: usize,
    phi: f64,
    tol: &Tolerances,
) -> Option<super::geom::Static> {
    let frame = super::geom::AxisFrame::new(&motion.axis)?;
    let a = super::geom::Prepared::new(m, motion.moving.get(m)?, &frame, tol).ok()?;
    let b = super::geom::Prepared::new(s, motion.stationary.get(s)?, &frame, tol).ok()?;
    let (sn, c) = phi.sin_cos();
    Some(super::geom::crossing(&a, &b, c, sn, tol))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn poses_inside_a_span_are_strictly_inside() {
        let span = |start: f64, end: f64| Span {
            start,
            end,
            how: Start::AtStart,
            deep_at: Some(start),
        };
        assert_eq!(poses_inside(&span(0.0, 1.0), 0.25, 8), 1..4);
        assert_eq!(poses_inside(&span(0.1, 0.2), 0.25, 8), 1..1);
        assert_eq!(poses_inside(&span(0.25, 0.5), 0.25, 8), 2..2);
        assert_eq!(poses_inside(&span(1.9, 2.0), 0.25, 8), 8..8);
    }

    #[test]
    fn runs_group_consecutive_poses() {
        assert_eq!(
            runs(&[1, 2, 3, 7, 9, 10]),
            vec![vec![1, 2, 3], vec![7], vec![9, 10]]
        );
        assert!(runs(&[]).is_empty());
    }
}
