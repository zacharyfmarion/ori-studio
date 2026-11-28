//! The detector against the oracle, pair by pair, every disagreement
//! classified.
//!
//! For each moving × stationary pair the detector's crossing spans are laid
//! against the poses at which the oracle saw the pair cross:
//!
//! - **Agreement**: every crossing pose lies in a span, and every pose
//!   inside a span crossed.
//! - **Short span** (near-tangency): a span with no pose inside it, so
//!   shorter than the step or between two poses. Confirmed by the oracle's
//!   own test at the span's middle.
//! - **Band** (near-tangency): a pose inside a span that the oracle sees
//!   clear, but sees crossing once its 1e-10 shrink is taken away: the paper
//!   crosses by less than the band there, near a span's end.
//! - **Tangency**: a genuine contact with no span through it (touches, does
//!   not cross). Confirmed by the brute-force gap being zero there. Sampling
//!   cannot see it by construction.
//! - **Sampled only**: a pose the oracle saw crossing outside every span:
//!   the detector missed a crossing.
//! - **Unsampled**: a pose inside a span the oracle sees clear even with no
//!   shrink: the detector invented one.
//!
//! The first four are tangencies or near-tangencies, which exit criterion 5
//! allows; the last two are bugs, each reported with its numbers.

use std::ops::Range;

use super::sample::{self, SampleTolerances, Sampled};
use super::{Class, Motion, Options, Report, Span, Start, Tolerances, check};

/// One disagreement, with what was found there.
#[derive(Debug, Clone, PartialEq)]
pub struct Disagreement {
    pub moving: usize,
    pub stationary: usize,
    pub angle: f64,
    /// The detector's own static test at that angle.
    pub detector_says_crossing: bool,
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
    /// Spans no pose fell in, confirmed crossing by the oracle at their middle.
    pub short_spans: u64,
    /// Spans no pose fell in that the oracle saw clear at their middle.
    pub short_spans_unconfirmed: u64,
    pub longest_short_span: f64,
    /// Poses inside a span that cross only inside the shrink band.
    pub band_poses: u64,
    /// Genuine contacts with no crossing through them.
    pub tangencies: u64,
    /// Of those, at the start and at the end of the turn.
    pub tangencies_at_start: u64,
    pub tangencies_at_end: u64,
    /// Motions whose paper touches mid-turn before it first crosses (or
    /// touches and never crosses): where "stop at first touch" and "stop at
    /// first crossing" differ.
    pub touch_before_crossing: u64,
    /// Of those, with a brute-force gap above 1e-9 at the contact.
    pub tangencies_unconfirmed: u64,
    pub sampled_only: Vec<Disagreement>,
    pub unsampled: Vec<Disagreement>,
    pub unexplained_starts: u64,
    /// The first crossing: the oracle's first pose is the first pose after
    /// the detector's angle, or both see none.
    pub first_agree: u64,
    /// The detector's first crossing is a span no pose falls in.
    pub first_short: u64,
    /// The oracle's first pose is later, and every pose between crosses only
    /// inside the band.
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
        self.short_spans_unconfirmed += other.short_spans_unconfirmed;
        self.longest_short_span = self.longest_short_span.max(other.longest_short_span);
        self.band_poses += other.band_poses;
        self.tangencies += other.tangencies;
        self.tangencies_at_start += other.tangencies_at_start;
        self.tangencies_at_end += other.tangencies_at_end;
        self.touch_before_crossing += other.touch_before_crossing;
        self.tangencies_unconfirmed += other.tangencies_unconfirmed;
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
    }

    pub fn summary(&self) -> String {
        format!(
            "motions {}, pairs {} ({} crossing, {} agreeing), spans {}; near-tangencies: \
             {} short spans (longest {:.3e} rad), {} band poses; tangencies {} ({} at the start, \
             {} at the end; {} motions touch mid-turn before crossing); first crossing: \
             {} agree, {} short, {} band, {} disagree; bugs: {} sampled-only, {} unsampled, \
             {} unexplained starts, {} unconfirmed short spans, {} unconfirmed tangencies; \
             axis pairs {}, coplanar pairs {}, axial coplanar moments {}",
            self.motions,
            self.pairs,
            self.pairs_crossing,
            self.agreeing_pairs,
            self.spans,
            self.short_spans,
            self.longest_short_span,
            self.band_poses,
            self.tangencies,
            self.tangencies_at_start,
            self.tangencies_at_end,
            self.touch_before_crossing,
            self.first_agree,
            self.first_short,
            self.first_band,
            self.first_disagree.len(),
            self.sampled_only.len(),
            self.unsampled.len(),
            self.unexplained_starts,
            self.short_spans_unconfirmed,
            self.tangencies_unconfirmed,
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

/// Compare one motion. `poses` is 3,600 for exit criterion 5.
pub fn compare(motion: &Motion, poses: u32, label: &str) -> Option<(Tally, Report, Sampled)> {
    compare_with(
        motion,
        poses,
        label,
        &Options::diagnostic(Tolerances::COMPARE),
    )
}

/// [`compare`] with the detector's options given (diagnostic mode).
pub fn compare_with(
    motion: &Motion,
    poses: u32,
    label: &str,
    options: &Options,
) -> Option<(Tally, Report, Sampled)> {
    let tol = options.tol;
    let stol = SampleTolerances::COMPARE;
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
    let band_at = |m: usize, s: usize, phi: f64| {
        sample::crosses_unshrunk_at(motion, m, s, phi, &stol) == Some(true)
    };
    let mut mid_touch: Option<f64> = None;
    for m in 0..motion.moving.len() {
        for s in 0..motion.stationary.len() {
            let pair = report
                .pairs
                .iter()
                .find(|p| p.moving == m && p.stationary == s);
            let spans = pair.map(|p| p.spans.clone()).unwrap_or_default();
            let poses_hit: &[u32] = sampled
                .crossings
                .get(&(m, s))
                .map(Vec::as_slice)
                .unwrap_or(&[]);
            let mut agree = true;
            if !spans.is_empty() || !poses_hit.is_empty() {
                tally.pairs_crossing += 1;
            }
            for &k in poses_hit {
                let phi = sampled.angle(theta, k);
                if !spans.iter().any(|sp| phi >= sp.start - EPS && phi <= sp.end + EPS) {
                    agree = false;
                    tally.sampled_only.push(disagreement(
                        motion,
                        m,
                        s,
                        phi,
                        &tol,
                        format!("{label}: oracle crossing at pose {k} outside every span"),
                    ));
                }
            }
            for sp in &spans {
                tally.spans += 1;
                if sp.how == Start::Unexplained {
                    tally.unexplained_starts += 1;
                }
                let inside = poses_inside(sp, step, poses);
                for k in inside.clone() {
                    if poses_hit.binary_search(&k).is_ok() {
                        continue;
                    }
                    let phi = sampled.angle(theta, k);
                    if band_at(m, s, phi) {
                        tally.band_poses += 1;
                    } else {
                        agree = false;
                        tally.unsampled.push(disagreement(
                            motion,
                            m,
                            s,
                            phi,
                            &tol,
                            format!(
                                "{label}: pose {k} inside span [{:.12}, {:.12}] ({:?}) seen clear",
                                sp.start, sp.end, sp.how
                            ),
                        ));
                    }
                }
                if inside.is_empty() {
                    let mid = 0.5 * (sp.start + sp.end);
                    if sample::crosses_at(motion, m, s, mid, &stol) == Some(true)
                        || band_at(m, s, mid)
                    {
                        tally.short_spans += 1;
                        tally.longest_short_span =
                            tally.longest_short_span.max(sp.end - sp.start);
                    } else {
                        tally.short_spans_unconfirmed += 1;
                        agree = false;
                        tally.unsampled.push(disagreement(
                            motion,
                            m,
                            s,
                            mid,
                            &tol,
                            format!(
                                "{label}: short span [{:.12}, {:.12}] the oracle sees clear",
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
                    .filter(|&a| {
                        !spans
                            .iter()
                            .any(|sp| a >= sp.start - EPS && a <= sp.end + EPS)
                    })
                    .collect();
                touches.sort_by(f64::total_cmp);
                touches.dedup_by(|x, y| (*x - *y).abs() <= 1e-12);
                if let Some(&a) = touches
                    .iter()
                    .find(|&&a| a > 1e-12 && a < theta - 1e-12)
                {
                    mid_touch = Some(mid_touch.map_or(a, |m: f64| m.min(a)));
                }
                for angle in touches {
                    tally.tangencies += 1;
                    if angle <= 1e-12 {
                        tally.tangencies_at_start += 1;
                    } else if angle >= theta - 1e-12 {
                        tally.tangencies_at_end += 1;
                    }
                    let gap = sample::gap_at(motion, m, s, angle).unwrap_or(f64::INFINITY);
                    if gap > 1e-9 {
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
    match (report.first_crossing, sampled.first) {
        (None, None) => tally.first_agree += 1,
        (Some(hit), k) => {
            let expected = ((hit.angle + EPS) / step).floor() as u32 + 1;
            if k == Some(expected) {
                tally.first_agree += 1;
            } else if k.is_none_or(|k| k > expected) {
                // The oracle saw nothing at the expected pose: the first span
                // holds no pose, or crosses only inside the band up to the
                // oracle's first pose.
                match first_span {
                    Some((m, s, sp)) => {
                        let inside = poses_inside(&sp, step, poses);
                        let until = k.unwrap_or(poses + 1);
                        if inside.is_empty() {
                            tally.first_short += 1;
                        } else if (expected..until)
                            .filter(|k| inside.contains(k))
                            .all(|k| band_at(m, s, sampled.angle(theta, k)))
                        {
                            tally.first_band += 1;
                        } else {
                            tally.first_disagree.push(format!(
                                "{label}: detector {:.12} ({:?}, pose {expected}), oracle {k:?}",
                                hit.angle, hit.how
                            ));
                        }
                    }
                    None => tally.first_disagree.push(format!(
                        "{label}: detector {:.12} has no span",
                        hit.angle
                    )),
                }
            } else {
                tally.first_disagree.push(format!(
                    "{label}: detector {:.12} ({:?}, pose {expected}), oracle earlier {k:?}",
                    hit.angle, hit.how
                ));
            }
        }
        (None, Some(k)) => tally.first_disagree.push(format!(
            "{label}: detector none, oracle pose {k} ({:.12})",
            sampled.angle(theta, k)
        )),
    }
    Some((tally, report, sampled))
}

fn disagreement(
    motion: &Motion,
    m: usize,
    s: usize,
    phi: f64,
    tol: &Tolerances,
    note: String,
) -> Disagreement {
    let detector = detector_crossing_at(motion, m, s, phi, tol).unwrap_or(false);
    Disagreement {
        moving: m,
        stationary: s,
        angle: phi,
        detector_says_crossing: detector,
        gap: sample::gap_at(motion, m, s, phi).unwrap_or(f64::NAN),
        note,
    }
}

/// The detector's static test at one angle.
pub fn detector_crossing_at(
    motion: &Motion,
    m: usize,
    s: usize,
    phi: f64,
    tol: &Tolerances,
) -> Option<bool> {
    let frame = super::geom::AxisFrame::new(&motion.axis)?;
    let a = super::geom::Prepared::new(m, motion.moving.get(m)?, &frame, tol).ok()?;
    let b = super::geom::Prepared::new(s, motion.stationary.get(s)?, &frame, tol).ok()?;
    let (sn, c) = phi.sin_cos();
    Some(super::geom::crossing(&a, &b, c, sn, tol) == super::geom::Static::Crossing)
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
        };
        assert_eq!(poses_inside(&span(0.0, 1.0), 0.25, 8), 1..4);
        assert_eq!(poses_inside(&span(0.1, 0.2), 0.25, 8), 1..1);
        assert_eq!(poses_inside(&span(0.25, 0.5), 0.25, 8), 2..2);
        assert_eq!(poses_inside(&span(1.9, 2.0), 0.25, 8), 8..8);
    }
}
