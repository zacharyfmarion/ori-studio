//! Pairs whose planes both contain the axis. They can meet only on the axis
//! or when the planes coincide, and a turn keeps each polygon's image in its
//! own plane, so each coincidence strictly inside the turn is one footprint
//! test in the common plane: paper of both on the same side of the axis that
//! overlaps there by the landing's own test passes through face on (the
//! angular rule; on a flat parent every plane is the table, and no
//! coincidence falls inside the turn). Each image drops its plane's offset
//! from the axis (a turn keeps `(s, z)`), so wherever within the band each
//! plane lies, paper on opposite sides of the axis meets only on it.

use std::f64::consts::PI;

use super::overlap::images_overlap;
use super::pair::inside_turn;
use super::planar::ccw;
use super::polygon::Prepared;
use super::vector::{P2, wrap};
use super::{PairTrace, Search, Span, Start, Stats, Tolerances};

/// The coincidences of every moving plane through the axis with every
/// stationary one strictly inside the turn, each tested for overlapping
/// paper.
///
/// The moving plane at direction `α` meets the stationary one at `β` when
/// turned by `β − α` (footprints as drawn) or by `β − α + π` (the moving one
/// mirrored in `s`). Stationary planes are sorted by their direction mod π,
/// so only those a coincidence inside the turn can reach are visited.
pub(super) fn axial_pairs(
    moving: &[Prepared],
    stationary: &[Prepared],
    theta: f64,
    tol: &Tolerances,
    search: &mut Search,
    stats: &mut Stats,
) {
    let margin = tol.parallel;
    let mut sorted: Vec<(f64, &Prepared, &[P2])> = stationary
        .iter()
        .filter_map(|p| {
            p.axial_image
                .as_ref()
                .map(|(dir, image)| (dir.rem_euclid(PI), p, image.as_slice()))
        })
        .collect();
    sorted.sort_by(|x, y| x.0.total_cmp(&y.0).then(x.1.index.cmp(&y.1.index)));
    let keys: Vec<f64> = sorted.iter().map(|e| e.0).collect();
    // The offsets of the stationary direction mod π that put a coincidence
    // inside the turn: (margin, θ − margin) itself, and past a half turn also
    // [0, θ − π − margin). Widened a little: each pair is then tested
    // exactly.
    let slack = 1e-9;
    let mut ranges = vec![[margin - slack, (theta - margin).min(PI) + slack]];
    if theta - PI - margin > 0.0 {
        ranges.push([-slack, theta - PI - margin + slack]);
    }
    for a in moving {
        let Some((alpha, image_a)) = a.axial_image.as_ref() else {
            continue;
        };
        let mirrored: Vec<P2> = ccw(image_a.iter().map(|&[s, z]| [-s, z]).collect());
        let base = alpha.rem_euclid(PI);
        let mut candidates: Vec<usize> = Vec::new();
        for r in &ranges {
            for (lo, hi) in arc_ranges(base + r[0], base + r[1]) {
                let from = keys.partition_point(|&k| k < lo);
                let to = keys.partition_point(|&k| k <= hi);
                candidates.extend(from..to);
            }
        }
        candidates.sort_unstable();
        candidates.dedup();
        for i in candidates {
            let (_, b, image_b) = sorted[i];
            let Some((beta, _)) = b.axial_image.as_ref() else {
                continue;
            };
            let at = wrap(beta - alpha);
            let mut coplanar = Vec::new();
            let mut spans = Vec::new();
            for (phi, image) in [(at, image_a.as_slice()), (wrap(at + PI), &mirrored[..])] {
                if !inside_turn(phi, margin, theta) {
                    continue;
                }
                coplanar.push(phi);
                if phi > search.limit() {
                    continue;
                }
                stats.footprint_tests += 1;
                if images_overlap(image, image_b, tol) {
                    spans.push(Span {
                        start: phi,
                        end: phi,
                        how: Start::FaceOn,
                        deep_at: Some(phi),
                    });
                }
            }
            if coplanar.is_empty() {
                continue;
            }
            spans.sort_by(|x, y| x.start.total_cmp(&y.start));
            coplanar.sort_by(f64::total_cmp);
            if let Some(span) = spans.first() {
                search.offer(a, b, span);
            }
            search.record(
                a,
                b,
                PairTrace {
                    moving: a.id,
                    stationary: b.id,
                    windows: Vec::new(),
                    contacts: Vec::new(),
                    coplanar,
                    in_plane: Vec::new(),
                    sliding: false,
                    spans,
                },
            );
        }
    }
}

/// `[lo, hi]`, an arc of the circle of directions mod π, as one or two ranges
/// in `[0, π)`.
fn arc_ranges(lo: f64, hi: f64) -> Vec<(f64, f64)> {
    if hi - lo >= PI {
        return vec![(0.0, PI)];
    }
    let lo_w = lo.rem_euclid(PI);
    let hi_w = lo_w + (hi - lo);
    if hi_w < PI {
        vec![(lo_w, hi_w)]
    } else {
        vec![(lo_w, PI), (0.0, hi_w - PI)]
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn arcs_of_directions_wrap_at_a_half_turn() {
        assert_eq!(arc_ranges(0.5, 1.0), vec![(0.5, 1.0)]);
        let wrapped = arc_ranges(3.0, 3.5);
        assert_eq!(wrapped.len(), 2);
        assert!((wrapped[0].0 - 3.0).abs() < 1e-15 && wrapped[0].1 == PI);
        assert!(wrapped[1].0 == 0.0 && (wrapped[1].1 - (3.5 - PI)).abs() < 1e-15);
        assert_eq!(arc_ranges(0.0, 4.0), vec![(0.0, PI)]);
    }
}
