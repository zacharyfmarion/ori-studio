//! The detector against the oracle, pair by pair, every disagreement
//! classified.
//!
//! Each pair's crossing spans ([`trace`]) are laid against what the oracle
//! saw: the poses at which the pair crossed (grouped into runs of consecutive
//! poses, a run being deep when some pose in it is deeper than the depth
//! band), the poses at which it was coplanar and its paper overlapped by the
//! landing's own test, and what bisection found between poses.
//!
//! - **Agreement**: every pose of a deep run lies in a span, every pose inside
//!   a span crossed, every face-on instant the detector reports the oracle saw
//!   (a flip between poses, or overlapping at a pose), and the other way
//!   round. In one plane the comparison is two-sided at every pose: a
//!   coplanar pose whose paper overlaps by `convex::penetration` past the
//!   bar, with no area bar, lies in a span of its pair and at or past the
//!   reported stop, unless the pair has overlapped at every pose from the
//!   start (a layer sliding there, which the layer order decides); and a pose
//!   inside an in-plane span is one the oracle sees overlapping. A pose in
//!   Edit's band about one of the pair's coincidences of planes is that
//!   coincidence, as everywhere here, so one just before a face-on instant
//!   lies at the stop the instant is ("at an instant"). A pair the detector
//!   has sliding is one the oracle sees coplanar at the start and
//!   overlapping there.
//! - **Short span**: a span with no pose inside it, confirmed by the oracle at
//!   its middle and at its deep point. Split by whether its start and end are
//!   one feature's two roots (a dip: a near-tangency) or two features (a brief
//!   real crossing the poses step over). In a plane the paper shares, a span
//!   no pose falls in is confirmed at its deep point, the oracle seeing the
//!   paper overlap there.
//! - **Band**: a pose inside a span that the oracle sees clear, but crossing
//!   once its shrink is taken away: the paper crosses by less than the band
//!   there, near a span's end. In a plane the paper shares, a pose inside a
//!   span at which the oracle's penetration is within rounding of the bar
//!   ([`IN_PLANE_ROUNDING`]): the detector's atoms and the oracle's drawing
//!   round differently there.
//! - **Shallow run**: poses the oracle sees crossing, all shallower than the
//!   depth band, with no span: a touch both call a touch.
//! - **Tangency**: a genuine contact with no span through it (touches, does
//!   not cross), confirmed by the brute-force gap being zero there.
//! - **Sampled only**: something the oracle saw outside every span: the
//!   detector missed it.
//! - **Unsampled**: a pose inside a span the oracle sees clear even with no
//!   shrink, or an instant the oracle cannot confirm: the detector invented it.
//!
//! The first five are tangencies or near-tangencies, which the plan's exit
//! criterion allows; the last two are bugs, reported with their numbers.

use std::collections::BTreeMap;
use std::ops::Range;

use oristudio_fold::motion::{
    ContactClass, Motion, MotionError, PairTrace, Span, Start, Tolerances, Trace, trace,
};

use crate::oracle::{self, Between, SampleTolerances, Sampled, Seen};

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
    pub short_spans: u64,
    pub short_spans_one_feature: u64,
    pub short_spans_unconfirmed: u64,
    pub longest_short_span: f64,
    /// Spans whose poses all cross shallowly, deep only between poses
    /// (confirmed at their deep point).
    pub deep_between_poses: u64,
    pub band_poses: u64,
    /// Coplanar poses strictly inside the turn (or at its end, in a stretch
    /// that reaches it) whose paper overlaps by the landing's test, the pair
    /// not sliding there: each must lie at or past the reported stop.
    pub overlap_poses: u64,
    /// Of the poses whose paper overlaps, those after the first in a run
    /// from the start: a layer sliding there, which the layer order decides.
    pub overlap_sliding: u64,
    /// Overlap poses just before the stop, inside Edit's band about the
    /// face-on instant the stop is: the band is the instant.
    pub overlap_at_instants: u64,
    /// Overlap poses before the reported stop, or with none: the detector
    /// let paper slide onto paper.
    pub overlap_before_stop: Vec<Disagreement>,
    pub shallow_runs: u64,
    pub tangencies: u64,
    pub tangencies_at_start: u64,
    pub tangencies_at_end: u64,
    /// Motions whose paper touches mid-turn before it first crosses (or
    /// touches and never crosses): where "stop at the first touch" and "stop
    /// at the first crossing" differ.
    pub touch_before_crossing: u64,
    pub tangencies_unconfirmed: u64,
    /// The detector's face-on instants...
    pub pass_throughs: u64,
    /// ... that the oracle saw as a flip between two poses,
    pub pass_throughs_flipped: u64,
    /// ... stacked at a pose,
    pub pass_throughs_stacked: u64,
    /// ... or stacked at the instant only (too small or brief for the poses).
    pub pass_throughs_instant: u64,
    pub pass_throughs_unconfirmed: u64,
    pub edge_on_spans: u64,
    /// Spans where planes come to coincide, across a stretch, over paper that
    /// already overlaps.
    pub face_on_stretches: u64,
    /// Spans in a plane the paper shares that no pose falls in, confirmed at
    /// their deep point, where the oracle sees the paper overlap.
    pub short_in_plane: u64,
    pub sliding_pairs: u64,
    /// Of those, pairs that come apart and meet again in the stretch they
    /// start the turn in: a span after the first overlap.
    pub sliding_met_again: u64,
    /// Crossings the oracle found between poses by bisection, inside spans.
    pub stepped_crossings: u64,
    /// Spans never deeper than the band that took the paper through,
    /// confirmed by the oracle's sides just outside them.
    pub shallow_through: u64,
    pub sampled_only: Vec<Disagreement>,
    pub unsampled: Vec<Disagreement>,
    pub unexplained_starts: u64,
    /// The first crossing: the oracle's first sight is at the detector's
    /// angle or the first pose after it, or both see none.
    pub first_agree: u64,
    /// The detector's first crossing is a span no pose falls in.
    pub first_short: u64,
    /// The oracle's first sight is later, and every pose between crosses only
    /// inside the band.
    pub first_band: u64,
    pub first_disagree: Vec<String>,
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
        self.overlap_poses += other.overlap_poses;
        self.overlap_sliding += other.overlap_sliding;
        self.overlap_at_instants += other.overlap_at_instants;
        self.overlap_before_stop.extend(other.overlap_before_stop);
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
        self.face_on_stretches += other.face_on_stretches;
        self.short_in_plane += other.short_in_plane;
        self.sliding_pairs += other.sliding_pairs;
        self.sliding_met_again += other.sliding_met_again;
        self.stepped_crossings += other.stepped_crossings;
        self.shallow_through += other.shallow_through;
        self.sampled_only.extend(other.sampled_only);
        self.unsampled.extend(other.unsampled);
        self.unexplained_starts += other.unexplained_starts;
        self.first_agree += other.first_agree;
        self.first_short += other.first_short;
        self.first_band += other.first_band;
        self.first_disagree.extend(other.first_disagree);
    }

    /// Disagreements that are not tangencies or near-tangencies.
    pub fn bugs(&self) -> usize {
        self.sampled_only.len()
            + self.unsampled.len()
            + self.overlap_before_stop.len()
            + self.first_disagree.len()
            + self.unexplained_starts as usize
            + self.short_spans_unconfirmed as usize
            + self.tangencies_unconfirmed as usize
            + self.pass_throughs_unconfirmed as usize
    }

    pub fn summary(&self) -> String {
        format!(
            "motions {}, pairs {} ({} crossing, {} agreeing), spans {}; near-tangencies: {} short \
             spans ({} one feature's dip, longest {:.3e} rad), {} deep only between poses, {} \
             band poses, {} shallow runs; tangencies {} ({} at the start, {} at the end; {} \
             motions touch mid-turn before crossing); coplanar: {} face-on instants ({} flipped, \
             {} overlapping at a pose, {} at the instant only), {} edge-on spans, {} face-on \
             stretches, {} in-plane spans no pose falls in, {} sliding pairs ({} meeting their \
             stack again); overlapping in a plane: {} poses at or past the stop ({} at an \
             instant), {} sliding there, {} before it; {} stepped crossings, {} shallow sweeps \
             through; first crossing: {} agree, {} short, \
             {} band, {} disagree; bugs: {} sampled-only, {} unsampled, {} unexplained starts, \
             {} unconfirmed short spans, {} unconfirmed tangencies, {} unconfirmed instants",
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
            self.face_on_stretches,
            self.short_in_plane,
            self.sliding_pairs,
            self.sliding_met_again,
            self.overlap_poses - self.overlap_before_stop.len() as u64,
            self.overlap_at_instants,
            self.overlap_sliding,
            self.overlap_before_stop.len(),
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
        )
    }
}

const EPS: f64 = 1e-9;

/// How far below the bar the oracle's penetration may fall at a pose inside
/// an in-plane span: the detector reads a stationary corner against a moving
/// edge's plane, the oracle against the edge drawn in the stationary plane,
/// and those differ by about the planes' tilt times their offset (1e-7 times
/// 1e-6 at Edit's bars) besides rounding.
pub const IN_PLANE_ROUNDING: f64 = 1e-12;

/// The poses strictly inside a span.
fn poses_inside(span: &Span, step: f64, poses: u32) -> Range<u32> {
    let lo = ((span.start + EPS) / step).floor() as u32 + 1;
    let mut hi = lo;
    while hi <= poses && f64::from(hi) * step < span.end - EPS {
        hi += 1;
    }
    lo.min(poses + 1)..hi.min(poses + 1)
}

/// The oracle's bands for the detector's. The least covered paper for a side
/// is the contact band squared, times a thousand: 1e-9 in Fold's band, the
/// bar Edit's census puts on paper shared.
pub fn sample_tolerances(tol: &Tolerances) -> SampleTolerances {
    SampleTolerances {
        shrink: tol.shrink,
        axis: tol.axis,
        depth: tol.depth,
        coplanar: tol.contact,
        parallel: tol.parallel,
        area: 1e3 * tol.contact * tol.contact,
    }
}

/// A face-on instant: the coincidence itself, not a crossing that starts at
/// one.
pub fn instant(span: &Span) -> bool {
    span.how == Start::FaceOn && span.start == span.end
}

/// A span of paper the planes share, which the oracle sees as stacked poses:
/// edge on, or lying in a stretch in which the planes coincide.
fn in_plane_span(pair: Option<&PairTrace>, span: &Span) -> bool {
    span.how == Start::EdgeOn
        || (!instant(span)
            && pair.is_some_and(|p| {
                p.in_plane
                    .iter()
                    .any(|s| span.start >= s[0] && span.end <= s[1])
            }))
}

/// A span the oracle sees as poses crossing (not an instant, not in a plane
/// the paper shares).
fn crossing_span(pair: Option<&PairTrace>, span: &Span) -> bool {
    !instant(span) && !in_plane_span(pair, span)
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

/// The detector's trace and the oracle's samples of one motion, at the same
/// bands.
pub fn run(motion: &Motion, poses: u32, tol: &Tolerances) -> Result<(Trace, Sampled), MotionError> {
    let traced = trace(motion, tol)?;
    let sampled =
        oracle::sample(motion, poses, &sample_tolerances(tol)).ok_or(MotionError::Axis)?;
    Ok((traced, sampled))
}

/// Compare one motion.
pub fn compare(motion: &Motion, poses: u32, label: &str, tol: &Tolerances) -> (Tally, Trace) {
    let (traced, sampled) = run(motion, poses, tol).unwrap_or_else(|e| panic!("{label}: {e}"));
    let tally = tally(motion, &traced, &sampled, label, tol);
    (tally, traced)
}

/// Lay a trace (the detector's, or one altered to show the comparison has
/// teeth) against the oracle's samples.
pub fn tally(
    motion: &Motion,
    traced: &Trace,
    sampled: &Sampled,
    label: &str,
    tol: &Tolerances,
) -> Tally {
    let stol = sample_tolerances(tol);
    let theta = motion.extent;
    let poses = sampled.poses;
    let step = theta / f64::from(poses);
    let mut tally = Tally {
        motions: 1,
        pairs: (motion.moving.len() * motion.stationary.len()) as u64,
        ..Tally::default()
    };
    let by_ids: BTreeMap<(u32, u32), &PairTrace> = traced
        .pairs
        .iter()
        .map(|p| ((p.moving, p.stationary), p))
        .collect();
    let seen = |m: usize, s: usize, phi: f64| oracle::seen_at(motion, m, s, phi, &stol);
    let crosses =
        |m: usize, s: usize, phi: f64| matches!(seen(m, s, phi), Some(Seen::Deep | Seen::Shallow));
    let band_at = |m: usize, s: usize, phi: f64| {
        matches!(
            oracle::seen_unshrunk_at(motion, m, s, phi, &stol),
            Some(Seen::Deep | Seen::Shallow)
        )
    };
    // Coplanar there, and overlapping by the landing's test up to rounding.
    let overlap_band_at = |m: usize, s: usize, phi: f64| {
        oracle::overlap_depth_at(motion, m, s, phi, &stol)
            .is_some_and(|depth| depth > stol.shrink - IN_PLANE_ROUNDING)
    };
    let disagreement = |m: usize, s: usize, phi: f64, note: String| Disagreement {
        moving: m,
        stationary: s,
        angle: phi,
        oracle: seen(m, s, phi),
        gap: oracle::gap_at(motion, m, s, phi).unwrap_or(f64::NAN),
        note,
    };
    let empty: Vec<Span> = Vec::new();
    // Coplanar poses whose paper overlaps, the pair not sliding there, and
    // the slack each takes: each is laid against the stop once every pair is
    // done.
    let mut overlapping: Vec<(usize, usize, f64, u32, f64)> = Vec::new();
    let mut mid_touch: Option<f64> = None;
    // The oracle's first sight of anything that stops the fold.
    let mut oracle_first: Option<f64> = None;
    let mut see_first = |at: f64| {
        oracle_first = Some(oracle_first.map_or(at, |o: f64| o.min(at)));
    };
    for m in 0..motion.moving.len() {
        for s in 0..motion.stationary.len() {
            let key = (m, s);
            let pair: Option<&PairTrace> = by_ids
                .get(&(motion.moving[m].id, motion.stationary[s].id))
                .copied();
            let spans: &[Span] = pair.map_or(&empty[..], |p| &p.spans[..]);
            // A stretch over the whole turn: the planes coincide throughout.
            let throughout = pair.is_some_and(|p| {
                p.in_plane
                    .first()
                    .is_some_and(|s| s[0] <= 0.0 && s[1] >= theta)
            });
            // The stretch that starts the turn, if any, and whether the
            // detector has the paper sliding across it.
            let opening = pair.and_then(|p| p.in_plane.first().copied().filter(|s| s[0] <= 0.0));
            let sliding = pair.is_some_and(|p| p.sliding);
            let hits: &[u32] = sampled.crossings.get(&key).map_or(&[], Vec::as_slice);
            let deep: &[u32] = sampled.deep.get(&key).map_or(&[], Vec::as_slice);
            let through: &[u32] = sampled.through.get(&key).map_or(&[], Vec::as_slice);
            let stacked: &[u32] = sampled.stacked.get(&key).map_or(&[], Vec::as_slice);
            let coplanar: &[u32] = sampled.coplanar.get(&key).map_or(&[], Vec::as_slice);
            let between: &[(f64, Between)] = sampled.between.get(&key).map_or(&[], Vec::as_slice);
            // A coincidence of planes is Edit's band wide: an oracle pose or
            // bisection inside it is evidence of the detector's instant.
            let window = if stacked.is_empty() && !spans.iter().any(instant) {
                EPS
            } else {
                coplanar_window(motion, m, s, tol)
            };
            let in_any = |phi: f64| {
                spans.iter().any(|sp| {
                    let slack = if instant(sp) { window } else { EPS };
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
                see_first(at);
                if !in_any(at) {
                    agree = false;
                    tally.sampled_only.push(disagreement(
                        m,
                        s,
                        at,
                        format!("{label}: oracle {what:?} between poses outside every span"),
                    ));
                } else if what == Between::Deep {
                    tally.stepped_crossings += 1;
                }
            }
            // In a stretch that starts the turn, the paper slides exactly when
            // it overlaps there by the landing's test, the test of the pairs
            // Fold's layer order holds.
            if opening.is_some() {
                let start_overlaps = seen(m, s, 0.0) == Some(Seen::Stacked);
                if sliding != start_overlaps {
                    agree = false;
                    tally.sampled_only.push(disagreement(
                        m,
                        s,
                        0.0,
                        format!(
                            "{label}: detector sliding {sliding}, oracle overlapping by the \
                             landing's test at the start {start_overlaps}"
                        ),
                    ));
                }
                tally.sliding_pairs += u64::from(sliding && start_overlaps);
                // A sliding layer that comes apart from its stack and meets it
                // again in the same stretch.
                tally.sliding_met_again += u64::from(
                    sliding
                        && opening.is_some_and(|o| {
                            spans.iter().any(|sp| sp.start > 0.0 && sp.start < o[1])
                        }),
                );
            }
            // Coplanar poses whose paper overlaps. Those of a run from the
            // start are a layer sliding there, the layer order's; every other
            // lies in a span of the pair and, below, at or past the stop. At
            // the end of the turn, only in a stretch that reaches it: planes
            // that come to coincide only there are the arrival rule's. A
            // pose in Edit's band about one of the pair's coincidences is
            // that coincidence (the band is the instant), and lies at it.
            let from_start = stacked
                .iter()
                .zip(0u32..)
                .take_while(|&(&k, i)| k == i)
                .count();
            tally.overlap_sliding += from_start.saturating_sub(1) as u64;
            for &k in &stacked[from_start..] {
                if k == poses && coplanar.binary_search(&(poses - 1)).is_err() {
                    continue;
                }
                let phi = sampled.angle(theta, k);
                see_first(phi);
                let at_instant =
                    pair.is_some_and(|p| p.coplanar.iter().any(|&at| (at - phi).abs() <= window));
                overlapping.push((m, s, phi, k, if at_instant { window } else { EPS }));
                if !in_any(phi) {
                    agree = false;
                    tally.sampled_only.push(disagreement(
                        m,
                        s,
                        phi,
                        format!("{label}: oracle overlapping at pose {k} outside every span"),
                    ));
                }
            }
            for sp in spans {
                tally.spans += 1;
                if sp.how == Start::Unexplained {
                    tally.unexplained_starts += 1;
                }
                if instant(sp) {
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
                            format!("{label}: face-on instant at {at:.12} the oracle cannot see"),
                        ));
                    }
                    continue;
                }
                let crosses_here = crossing_span(pair, sp);
                if sp.how == Start::EdgeOn {
                    tally.edge_on_spans += 1;
                } else if !crosses_here {
                    tally.face_on_stretches += 1;
                }
                let inside = poses_inside(sp, step, poses);
                for k in inside.clone() {
                    let phi = sampled.angle(theta, k);
                    let hit = if crosses_here {
                        hits.binary_search(&k).is_ok()
                    } else {
                        stacked.binary_search(&k).is_ok()
                    };
                    if hit {
                        continue;
                    }
                    let in_band = if crosses_here {
                        band_at(m, s, phi)
                    } else {
                        overlap_band_at(m, s, phi)
                    };
                    if in_band {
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
                if !crosses_here {
                    // In a plane the paper shares, a span no pose falls in:
                    // the oracle must see the paper overlap at its deep point
                    // (where the detector found it overlapping).
                    if inside.is_empty() {
                        let at = sp.deep_at.unwrap_or(0.5 * (sp.start + sp.end));
                        if overlap_band_at(m, s, at) {
                            tally.short_in_plane += 1;
                        } else {
                            agree = false;
                            tally.unsampled.push(disagreement(
                                m,
                                s,
                                at,
                                format!(
                                    "{label}: span [{:.12}, {:.12}] ({:?}) in a shared plane, \
                                     where the oracle sees no overlap",
                                    sp.start, sp.end, sp.how
                                ),
                            ));
                        }
                    }
                    continue;
                }
                // A crossing that never got deeper than the band must have
                // taken the paper through: the oracle's sides just outside it
                // differ.
                let Some(deep_at) = sp.deep_at else {
                    let side = |phi: f64| oracle::side_at(motion, m, s, phi, &stol);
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
                    .contacts
                    .iter()
                    .filter(|e| e.class == ContactClass::Genuine)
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
                    let gap = oracle::gap_at(motion, m, s, angle).unwrap_or(f64::INFINITY);
                    if gap > (2.0 * tol.contact).max(1e-9) {
                        tally.tangencies_unconfirmed += 1;
                    }
                }
            }
            if agree {
                tally.agreeing_pairs += 1;
            }
        }
    }
    let crossing = traced.verdict.crossing.as_ref();
    if let Some(t) = mid_touch
        && crossing.is_none_or(|c| t < c.angle - 1e-12)
    {
        tally.touch_before_crossing += 1;
    }
    // In one plane the other way round: every coplanar pose whose paper
    // overlaps, the pair not sliding there, lies at or past the stop.
    let stop = crossing.map(|c| c.angle);
    for (m, s, phi, k, slack) in overlapping {
        tally.overlap_poses += 1;
        if slack > EPS && stop.is_some_and(|at| at > phi + EPS && at <= phi + slack) {
            tally.overlap_at_instants += 1;
        }
        if stop.is_none_or(|at| at > phi + slack) {
            tally.overlap_before_stop.push(disagreement(
                m,
                s,
                phi,
                format!(
                    "{label}: oracle overlapping at pose {k} ({phi:.12}), the stop at {stop:?}"
                ),
            ));
        }
    }
    // The first crossing over all pairs: a pair it names whose first span
    // starts exactly there.
    let position = |list: &[oristudio_fold::motion::Polygon], id: u32| {
        list.iter().position(|p| p.id == id).unwrap_or(usize::MAX)
    };
    // Its pair, where in the motion's lists, and whether the oracle sees it
    // as poses crossing.
    let first_span = crossing.and_then(|c| {
        c.pairs.iter().find_map(|cp| {
            let p = by_ids.get(&(cp.moving, cp.stationary)).copied();
            let sp = p?.spans.iter().find(|sp| sp.start == c.angle)?;
            Some((
                position(&motion.moving, cp.moving),
                position(&motion.stationary, cp.stationary),
                *sp,
                crossing_span(p, sp),
            ))
        })
    });
    // An instant's evidence can sit anywhere in Edit's band about it.
    let early = match first_span {
        Some((m, s, sp, _)) if instant(&sp) => coplanar_window(motion, m, s, tol),
        _ => EPS,
    };
    // A first span no pose falls in is seen only where the oracle confirmed
    // it (between poses): counted apart from agreement at a pose.
    let first_is_short = first_span
        .is_some_and(|(_, _, sp, crosses)| crosses && poses_inside(&sp, step, poses).is_empty());
    match (crossing.map(|c| c.angle), oracle_first) {
        (None, None) => tally.first_agree += 1,
        (Some(hit), Some(o)) if o >= hit - early && o <= hit + step + EPS => {
            if first_is_short {
                tally.first_short += 1;
            } else {
                tally.first_agree += 1;
            }
        }
        (Some(hit), Some(o)) if o < hit - early => tally.first_disagree.push(format!(
            "{label}: detector {hit:.12} ({:?}), oracle earlier at {o:.12}",
            crossing.map(|c| &c.pairs)
        )),
        (Some(hit), o) => match first_span {
            // The oracle saw nothing by the first pose after the detector's
            // angle: the first span holds no pose, or crosses only inside the
            // band up to the oracle's first sight.
            Some((m, s, sp, crosses)) => {
                let inside = poses_inside(&sp, step, poses);
                let until = o.map_or(poses + 1, |o| ((o - EPS) / step).floor() as u32 + 1);
                if inside.is_empty() || !crosses {
                    tally.first_short += 1;
                } else if inside
                    .clone()
                    .filter(|&k| k < until)
                    .all(|k| band_at(m, s, sampled.angle(theta, k)))
                {
                    tally.first_band += 1;
                } else {
                    tally.first_disagree.push(format!(
                        "{label}: detector {hit:.12} ({:?}), oracle {o:?}",
                        sp.how
                    ));
                }
            }
            None => tally
                .first_disagree
                .push(format!("{label}: detector {hit:.12} has no span")),
        },
        (None, Some(o)) => tally
            .first_disagree
            .push(format!("{label}: detector none, oracle at {o:.12}")),
    }
    tally
}

/// How far from the instant two planes coinciding stay within Edit's band:
/// near a best alignment their normals' angle is `√(α² + r (φ − φ*)²)`, `r`
/// the product of the normals' horizontal lengths, so the band is at most
/// `tol.parallel / √r` either side.
fn coplanar_window(motion: &Motion, m: usize, s: usize, tol: &Tolerances) -> f64 {
    let Some(r) = oracle::normals_turn_rate(motion, m, s) else {
        return EPS;
    };
    (tol.parallel / r.max(1e-12).sqrt()).min(1e-3) + EPS
}

/// The span starts and ends at the two roots of one feature's equation.
fn one_feature(pair: Option<&PairTrace>, span: &Span) -> bool {
    let Some(p) = pair else {
        return false;
    };
    let at = |x: f64| -> Vec<_> {
        p.contacts
            .iter()
            .filter(|e| (e.angle - x).abs() <= 1e-12)
            .map(|e| e.feature)
            .collect()
    };
    let (start, end) = (at(span.start), at(span.end));
    start.iter().any(|f| end.contains(f))
}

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
