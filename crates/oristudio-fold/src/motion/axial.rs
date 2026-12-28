//! Pairs whose planes both contain the axis. They can meet only on the axis
//! or when the planes coincide, and a turn keeps each polygon's image in its
//! own plane, so each coincidence strictly inside the turn is one footprint
//! test in the common plane: paper of both on the same side of the axis that
//! overlaps there by the landing's own test passes through face on (the
//! angular rule; on a flat parent every plane is the table, and no
//! coincidence falls inside the turn). Each image drops its plane's offset
//! from the axis (a turn keeps `(s, z)`), so wherever within the band each
//! plane lies, paper on opposite sides of the axis meets only on it.
//!
//! Past a half turn every plane of a flat parent coincides with every other,
//! so every moving footprint meets every stationary one (the reach asks this
//! at the hinges' own limit, `spatial::fold::sweep::met_at_limit`). Looking
//! for the first crossing, the footprints are found by where they lie
//! ([`Grid`]): a pair whose bounds are apart cannot overlap
//! ([`Image::overlaps`]), so only pairs whose bounds meet are tested, and the
//! verdict is the one every pair would give. A trace visits every pair.

use std::f64::consts::PI;

use super::overlap::{self, Image};
use super::pair::inside_turn;
use super::planar::ccw;
use super::polygon::Prepared;
use super::vector::{P2, wrap};
use super::{PairTrace, Search, Span, Start, Stats, Tolerances};

/// A moving plane through the axis that a coincidence inside the turn can
/// reach a stationary one from: its position `k` in the moving list, its
/// direction, its footprint, and the runs of `sorted` it can reach.
struct Reaching<'a> {
    k: usize,
    alpha: f64,
    image: &'a [P2],
    runs: Vec<(usize, usize)>,
}

/// A stationary plane through the axis: its direction mod π (the sort key),
/// its direction, its polygon and its footprint.
struct Footprint<'a> {
    key: f64,
    direction: f64,
    polygon: &'a Prepared,
    image: &'a [P2],
}

/// The coincidences of every moving plane through the axis with every
/// stationary one strictly inside the turn, each tested for overlapping
/// paper.
///
/// The moving plane at direction `α` meets the stationary one at `β` when
/// turned by `β − α` (footprints as drawn) or by `β − α + π` (the moving one
/// mirrored in `s`). Stationary planes are sorted by their direction mod π,
/// so only those a coincidence inside the turn can reach are visited, and,
/// looking for the first crossing, only those whose footprints' bounds meet
/// the moving footprint's, drawn or mirrored ([`Grid`]).
pub(super) fn axial_pairs(
    moving: &[Prepared],
    stationary: &[Prepared],
    theta: f64,
    tol: &Tolerances,
    search: &mut Search,
    stats: &mut Stats,
) {
    let margin = tol.parallel;
    let mut sorted: Vec<Footprint> = stationary
        .iter()
        .filter_map(|p| {
            p.axial_image.as_ref().map(|(direction, image)| Footprint {
                key: direction.rem_euclid(PI),
                direction: *direction,
                polygon: p,
                image: image.as_slice(),
            })
        })
        .collect();
    sorted.sort_by(|x, y| {
        x.key
            .total_cmp(&y.key)
            .then(x.polygon.index.cmp(&y.polygon.index))
    });
    let keys: Vec<f64> = sorted.iter().map(|e| e.key).collect();
    // The offsets of the stationary direction mod π that put a coincidence
    // inside the turn: (margin, θ − margin) itself, and past a half turn also
    // [0, θ − π − margin). Widened a little: each pair is then tested
    // exactly.
    let slack = 1e-9;
    let mut ranges = vec![[margin - slack, (theta - margin).min(PI) + slack]];
    if theta - PI - margin > 0.0 {
        ranges.push([-slack, theta - PI - margin + slack]);
    }
    // Per moving plane through the axis, the stationary planes a coincidence
    // can reach: runs of `sorted`.
    let work: Vec<Reaching> = moving
        .iter()
        .enumerate()
        .filter_map(|(k, a)| {
            let (alpha, image) = a.axial_image.as_ref()?;
            let base = alpha.rem_euclid(PI);
            let mut runs = Vec::new();
            for r in &ranges {
                for (lo, hi) in arc_ranges(base + r[0], base + r[1]) {
                    let from = keys.partition_point(|&k| k < lo);
                    let to = keys.partition_point(|&k| k <= hi);
                    if from < to {
                        runs.push((from, to));
                    }
                }
            }
            (!runs.is_empty()).then_some(Reaching {
                k,
                alpha: *alpha,
                image: image.as_slice(),
                runs,
            })
        })
        .collect();
    if work.is_empty() {
        return;
    }
    let images: Vec<Image> = sorted
        .iter()
        .map(|e| Image::new(e.image.to_vec()))
        .collect();
    let grid = search.first.then(|| Grid::new(&images, tol));
    let mut seen = vec![usize::MAX; sorted.len()];
    let mut candidates: Vec<usize> = Vec::new();
    for Reaching {
        k,
        alpha,
        image: image_a,
        runs,
    } in work
    {
        let a = &moving[k];
        let drawn = Image::new(image_a.to_vec());
        let mirrored = Image::new(ccw(image_a.iter().map(|&[s, z]| [-s, z]).collect()));
        candidates.clear();
        match grid
            .as_ref()
            .filter(|grid| grid.settles(&drawn, tol) && grid.settles(&mirrored, tol))
        {
            Some(grid) => {
                grid.near(&drawn, &images, tol, k, &mut seen, &mut candidates);
                grid.near(&mirrored, &images, tol, k, &mut seen, &mut candidates);
                candidates.retain(|&i| runs.iter().any(|&(from, to)| (from..to).contains(&i)));
            }
            None => {
                for &(from, to) in &runs {
                    for (i, mark) in seen.iter_mut().enumerate().take(to).skip(from) {
                        if *mark != k {
                            *mark = k;
                            candidates.push(i);
                        }
                    }
                }
            }
        }
        // A fixed pair order: the grid's cells in turn, or `sorted`'s runs.
        // The verdict does not depend on it (`Earliest` keeps what is within
        // the tie of the earliest, whatever came first).
        for &i in &candidates {
            let (beta, b, image_b) = (sorted[i].direction, sorted[i].polygon, &images[i]);
            let at = wrap(beta - alpha);
            // At most two coincidences, the drawn image's and the mirrored
            // one's: kept on the stack, since a flat parent past a half turn
            // has one for every pair.
            let mut coplanar = [f64::NAN; 2];
            let mut met = [false; 2];
            let mut count = 0;
            for (phi, image) in [(at, &drawn), (wrap(at + PI), &mirrored)] {
                if !inside_turn(phi, margin, theta) {
                    continue;
                }
                coplanar[count] = phi;
                if phi <= search.limit() {
                    stats.footprint_tests += 1;
                    met[count] = image.overlaps(image_b, tol);
                }
                count += 1;
            }
            if count == 0 {
                continue;
            }
            let span = |phi: f64| Span {
                start: phi,
                end: phi,
                how: Start::FaceOn,
                deep_at: Some(phi),
            };
            let first = (0..count)
                .filter(|&k| met[k])
                .map(|k| coplanar[k])
                .min_by(f64::total_cmp);
            if let Some(phi) = first {
                search.offer(a, b, &span(phi));
            }
            if search.first {
                continue;
            }
            let mut spans: Vec<Span> = (0..count)
                .filter(|&k| met[k])
                .map(|k| span(coplanar[k]))
                .collect();
            spans.sort_by(|x, y| x.start.total_cmp(&y.start));
            let mut coplanar = coplanar[..count].to_vec();
            coplanar.sort_by(f64::total_cmp);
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

/// The stationary footprints by where they lie, for the first crossing: a
/// uniform grid over the bounds of those that bend little enough over all
/// of them for their bounds to settle a test ([`Image::settled_apart`]),
/// and the rest, met everywhere.
///
/// A moving footprint is tested against the footprints in the cells its
/// bounds reach and the rest. A footprint of the grid left out lies in no
/// cell the moving one reaches, so their bounds are apart (a cell is found
/// by a rounding that never decreases, so two bounds that share a point
/// share that point's cell), and [`Image::overlaps`] would have said no:
/// leaving it out changes nothing but the count of footprint tests. That
/// holds while the two bend little enough over their span, which
/// [`Grid::settles`] asks of the moving footprint against the grid's most
/// bent, over all of them.
struct Grid {
    /// The bounds of every stationary footprint, `[s_lo, z_lo, s_hi,
    /// z_hi]`.
    bounds: [f64; 4],
    /// The most any footprint of the grid bends.
    bend: f64,
    cell: f64,
    dims: [usize; 2],
    /// Per cell, row by row, the positions in `sorted` of the grid's
    /// footprints whose bounds reach it.
    cells: Vec<Vec<usize>>,
    /// The footprints not in the grid.
    loose: Vec<usize>,
}

/// The most cells a grid has per footprint in it.
const CELLS_PER_FOOTPRINT: f64 = 4.0;

/// Bounds that hold nothing: the start of a union.
const EMPTY: [f64; 4] = [
    f64::INFINITY,
    f64::INFINITY,
    f64::NEG_INFINITY,
    f64::NEG_INFINITY,
];

impl Grid {
    /// The grid over the stationary footprints `images`, by their positions
    /// in `sorted`: those that bend by at most half of what the bounds of
    /// them all allow ([`Image::bends_within`]).
    fn new(images: &[Image], tol: &Tolerances) -> Grid {
        let bounds = images.iter().map(Image::bounds).fold(EMPTY, overlap::union);
        let mut loose = Vec::new();
        let mut held = Vec::new();
        for (i, image) in images.iter().enumerate() {
            if Image::bends_within(2.0 * image.bend(), bounds, tol) {
                held.push(i);
            } else {
                loose.push(i);
            }
        }
        let bend = held.iter().map(|&i| images[i].bend()).fold(0.0, f64::max);
        let sizes: f64 = held
            .iter()
            .map(|&i| {
                let b = images[i].bounds();
                (b[2] - b[0]).max(b[3] - b[1])
            })
            .sum();
        let boxed = held.len();
        let (width, height) = (bounds[2] - bounds[0], bounds[3] - bounds[1]);
        // Cells about the size of a footprint, and no more of them than
        // `CELLS_PER_FOOTPRINT` per footprint; one cell when the footprints
        // have no extent.
        let budget = CELLS_PER_FOOTPRINT * boxed.max(1) as f64;
        let usable = |cell: f64| cell.is_finite() && cell > 0.0;
        let mut cell = sizes / boxed.max(1) as f64;
        if !usable(cell) || (width / cell + 1.0) * (height / cell + 1.0) > budget {
            cell = (width * height / budget).sqrt();
        }
        if !usable(cell) {
            cell = width.max(height).max(1.0);
        }
        let along = |extent: f64| ((extent / cell).floor().max(0.0) as usize).saturating_add(1);
        let dims = if boxed == 0 {
            [1, 1]
        } else {
            [along(width), along(height)]
        };
        let mut grid = Grid {
            bounds,
            bend,
            cell,
            dims,
            cells: vec![Vec::new(); dims[0] * dims[1]],
            loose,
        };
        for &i in &held {
            let ([s0, z0], [s1, z1]) = grid.reach(images[i].bounds());
            for z in z0..=z1 {
                for s in s0..=s1 {
                    grid.cells[z * dims[0] + s].push(i);
                }
            }
        }
        grid
    }

    /// The cell a coordinate lies in along an axis, clamped to the grid: a
    /// rounding that never decreases.
    fn at(&self, x: f64, axis: usize) -> usize {
        let k = ((x - self.bounds[axis]) / self.cell).floor();
        if k > 0.0 {
            (k as usize).min(self.dims[axis] - 1)
        } else {
            0
        }
    }

    /// The cells the bounds `b` reach, low and high corners.
    fn reach(&self, b: [f64; 4]) -> ([usize; 2], [usize; 2]) {
        (
            [self.at(b[0], 0), self.at(b[1], 1)],
            [self.at(b[2], 0), self.at(b[3], 1)],
        )
    }

    /// Whether the grid may leave out the footprints the moving footprint
    /// `image` lies apart from: it and the grid's most bent footprint bend
    /// little enough over the bounds of them all.
    fn settles(&self, image: &Image, tol: &Tolerances) -> bool {
        Image::bends_within(
            image.bend() + self.bend,
            overlap::union(self.bounds, image.bounds()),
            tol,
        )
    }

    /// The footprints of `images` the moving footprint `image` must be
    /// tested against, added to `out` once each (`seen` marks those added
    /// for the moving polygon `k`): the loose ones, and those in the cells
    /// its bounds reach that its bounds do not settle
    /// ([`Image::settled_apart`]).
    fn near(
        &self,
        image: &Image,
        images: &[Image],
        tol: &Tolerances,
        k: usize,
        seen: &mut [usize],
        out: &mut Vec<usize>,
    ) {
        for &i in &self.loose {
            if seen[i] != k {
                seen[i] = k;
                out.push(i);
            }
        }
        let ([s0, z0], [s1, z1]) = self.reach(image.bounds());
        for z in z0..=z1 {
            for s in s0..=s1 {
                for &i in &self.cells[z * self.dims[0] + s] {
                    if seen[i] != k && !image.settled_apart(&images[i], tol) {
                        seen[i] = k;
                        out.push(i);
                    }
                }
            }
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
