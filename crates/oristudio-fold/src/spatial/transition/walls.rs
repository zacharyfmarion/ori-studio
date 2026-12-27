//! The paper around a reverse fold, giving way as the point turns through it.
//!
//! No set of creases lets a point turn inside its walls while everything
//! stays rigid: real walls bend a little and spring back. Here every panel of
//! the body stays flat but may lean and stretch by a few percent, whatever
//! strains the paper least while its edge along the point goes where the
//! point takes it and no layer sinks through the one below.

use std::collections::BTreeMap;

use oristudio_geometry::convex;

use super::CutReason;
use super::dense::{self, Bound, Bounds, Cholesky, Matrix, split_space};
use super::paper::{Point, affine_weights, mean};
use super::work::Work;

/// How strongly a corner is drawn back to where it lies at rest, against a
/// panel's stretch: just enough to settle paper nothing else holds.
const REST: f64 = 0.009;
const ROUNDS: usize = 45;
const SETTLED: f64 = 1e-7;
/// A panel this share of the body counts as at least twice its area.
const SMALL: f64 = 0.005;
/// A sum this small says nothing.
const NOTHING: f64 = 1e-7;

/// Two panels of the body that lie on each other at rest: the corners of
/// their overlap, as sheet points of each.
pub(super) struct Over {
    pub upper: usize,
    pub lower: usize,
    pub on_upper: Vec<Point>,
    pub on_lower: Vec<Point>,
}

pub(super) struct Body<'a> {
    /// Every vertex of the sheet as it lies at rest: along the plane, and
    /// off it.
    pub rest: &'a [[f64; 3]],
    /// Every vertex on the sheet itself.
    pub sheet: &'a [Point],
    /// The rings of the panels that may bend.
    pub panels: &'a [&'a [usize]],
    /// The vertices whose places are given, and those places where the point
    /// has opened furthest.
    pub held: &'a [usize],
    pub widest: &'a [[f64; 3]],
    pub overs: &'a [Over],
}

/// A sum over vertices, each with its weight.
pub(super) type Weights = Vec<(usize, f64)>;

/// A spot the point keeps clear of: the height `at` makes of the vertices'
/// may not fall below `least`.
pub(super) struct Clear {
    pub at: Weights,
    pub least: f64,
}

pub(super) struct Walls {
    rest: Vec<[f64; 3]>,
    held: Vec<usize>,
    /// Where the held vertices alone take each vertex.
    reach: Matrix,
    gradients: Vec<Gradient>,
    /// `upper − lower` at each corner of each overlap of two panels next to
    /// each other: those with others between keep their order when these do.
    gaps: Vec<Weights>,
    heights: Solver,
    /// How far each choice left open raises each vertex, in the coordinates
    /// where the balance is a plain distance.
    lift: Matrix,
    along: Along,
}

/// How a panel's image changes along each direction of the sheet, from its
/// corners.
struct Gradient {
    ring: Vec<usize>,
    weights: [Vec<f64>; 2],
    area: f64,
    /// Its say in the balance: the square root of its area, a small panel's
    /// taken as a little larger so it does not give for all the others.
    size: f64,
}

/// The least-squares step for one coordinate over some set of choices.
struct Solver {
    /// `strain · basis`, whose normal equations are factored.
    slopes: Matrix,
    factor: Cholesky,
}

/// Along the plane, layers that lie on each other also move together.
struct Along {
    basis: Matrix,
    solver: Solver,
    /// Brings layers that the held vertices drew apart back together: what
    /// to take off every vertex's shift, from all of them.
    gather: Matrix,
}

/// Every vertex, one coordinate after another.
type Place = [Vec<f64>; 3];

impl Walls {
    /// Refused where the held vertices would not let every panel stay flat.
    pub fn of(body: &Body<'_>, work: &mut Work) -> Result<Walls, CutReason> {
        /// How far they may be from it.
        const MISFIT: f64 = 1e-6;
        let count = body.rest.len();
        let mut given = vec![false; count];
        body.held.iter().for_each(|&v| given[v] = true);
        let loose: Vec<usize> = (0..count).filter(|&v| !given[v]).collect();
        let outlines: Vec<Vec<Point>> = body
            .panels
            .iter()
            .map(|ring| ring.iter().map(|&v| body.sheet[v]).collect())
            .collect();
        let mut flat = Matrix::zeros(0, count);
        for (ring, outline) in body.panels.iter().zip(&outlines) {
            for row in flatness(outline) {
                let mut full = vec![0.0; count];
                for (&v, w) in ring.iter().zip(row) {
                    full[v] = w;
                }
                flat.push_row(&full);
            }
        }
        let reduced = Reduced::of(&flat, &loose, body.held, work)?;
        if reduced.misfit(body.widest) > MISFIT {
            return Err(CutReason::NoPath);
        }
        // `place = reach · held + free · choice`, for the few vertices left
        // to choose.
        let (reach, free) = reduced.spread(count);
        let whole: f64 = outlines.iter().map(|outline| area(outline)).sum();
        let gradients: Vec<Gradient> = body
            .panels
            .iter()
            .zip(&outlines)
            .map(|(ring, outline)| Gradient::of(ring, outline, SMALL * whole))
            .collect();
        let part = |k: usize, at: Point, sign: f64| {
            let weights = affine_weights(&outlines[k], at);
            body.panels[k]
                .iter()
                .zip(weights)
                .map(move |(&v, w)| (v, sign * w))
        };
        let mut gaps: Vec<Weights> = Vec::new();
        let mut ties = Matrix::zeros(count, count);
        for (over, next) in body.overs.iter().zip(next_to_each_other(body)) {
            for (&at_upper, &at_lower) in over.on_upper.iter().zip(&over.on_lower) {
                let gap = gathered(
                    part(over.upper, at_upper, 1.0).chain(part(over.lower, at_lower, -1.0)),
                );
                tie(&mut ties, &gap);
                if next && !gap.is_empty() {
                    gaps.push(gap);
                }
            }
        }
        let heights = Solver::of(&gradients, &free, work)?;
        work.spend(&[count, free.cols, free.cols.div_ceil(2)])?;
        let mut lift = Matrix::zeros(0, free.cols);
        for v in 0..count {
            lift.push_row(&heights.factor.forward(free.row(v)));
        }
        let along = Along::of(&gradients, &free, &ties, work)?;
        Ok(Walls {
            rest: body.rest.to_vec(),
            held: body.held.to_vec(),
            reach,
            gradients,
            gaps,
            heights,
            lift,
            along,
        })
    }

    /// How far off the plane every vertex lies with the held ones at `held`:
    /// what strains the paper least while no layer sinks through another and
    /// every spot of `clear` stays clear. There is no path when that cannot
    /// be.
    pub fn raise(
        &self,
        held: &[[f64; 3]],
        clear: &[Clear],
        work: &mut Work,
    ) -> Result<Vec<f64>, CutReason> {
        let base = self.base(held);
        let mut bounds = self.bounds(&base[2], clear, work)?;
        let Solver { slopes, factor } = &self.heights;
        let [_, _, heights] = self.balance(&base, base.clone(), work, |pull, work| {
            let ideal = factor.forward(&slopes.transposed_times(pull));
            let mut heights = base[2].clone();
            let raised = self.lift.times(&bounds.nearest(&ideal, work)?);
            dense::add_scaled(&mut heights, &raised, 1.0);
            Ok(heights)
        })?;
        Ok(heights)
    }

    /// Where every vertex goes at those heights, with the held ones at `held`.
    pub fn settle(
        &self,
        held: &[[f64; 3]],
        heights: &[f64],
        work: &mut Work,
    ) -> Result<Vec<[f64; 3]>, CutReason> {
        let base = self.base(held);
        let [x, y, _] = base.clone();
        let place = self.balance(&base, [x, y, heights.to_vec()], work, |_, _| {
            Ok(heights.to_vec())
        })?;
        Ok((0..self.rest.len())
            .map(|v| std::array::from_fn(|axis| place[axis][v]))
            .collect())
    }

    /// The paper with nothing chosen: from its resting place, so paper
    /// nothing pulls on stays.
    fn base(&self, held: &[[f64; 3]]) -> Place {
        std::array::from_fn(|axis| {
            let moved: Vec<f64> = self
                .held
                .iter()
                .zip(held)
                .map(|(&v, p)| p[axis] - self.rest[v][axis])
                .collect();
            let mut shift = self.reach.times(&moved);
            if axis < 2 {
                let apart = self.along.gather.times(&shift);
                dense::add_scaled(&mut shift, &apart, -1.0);
            }
            shift
                .iter()
                .zip(&self.rest)
                .map(|(x, p)| x + p[axis])
                .collect()
        })
    }

    /// Unbends every panel and fits the paper to the result, over and over,
    /// until neither moves it. `raised` gives the heights a pull makes.
    fn balance(
        &self,
        base: &Place,
        from: Place,
        work: &mut Work,
        mut raised: impl FnMut(&[f64], &mut Work) -> Result<Vec<f64>, CutReason>,
    ) -> Result<Place, CutReason> {
        let mut place = from;
        let base_strain = base.each_ref().map(|x| strain(&self.gradients, x));
        let slopes = &self.along.solver.slopes;
        for _ in 0..ROUNDS {
            work.spend(&[4, slopes.rows, slopes.cols])?;
            let targets = self.targets(&place);
            let pull = |axis: usize| -> Vec<f64> {
                targets[axis]
                    .iter()
                    .zip(&base_strain[axis])
                    .map(|(t, b)| t - b)
                    .collect()
            };
            let along = |axis: usize| -> Vec<f64> {
                let choice = self.along.solver.solve(&pull(axis));
                let mut out = base[axis].clone();
                dense::add_scaled(&mut out, &self.along.basis.times(&choice), 1.0);
                out
            };
            let next = [along(0), along(1), raised(&pull(2), work)?];
            let moved = next
                .iter()
                .zip(&place)
                .flat_map(|(next, now)| next.iter().zip(now))
                .fold(0.0_f64, |m, (a, b)| m.max((a - b).abs()));
            place = next;
            if moved < SETTLED {
                break;
            }
        }
        Ok(place)
    }

    /// The heights the layers and `clear` leave open, in the coordinates of
    /// `lift`.
    fn bounds<'a>(
        &'a self,
        base: &[f64],
        clear: &'a [Clear],
        work: &mut Work,
    ) -> Result<Bounds<'a>, CutReason> {
        const LOOSE: f64 = 1e-9;
        work.spend(&[self.gaps.len() + clear.len(), 8, self.lift.cols])?;
        let gaps = self.gaps.iter().map(|gap| (gap, 0.0));
        let spots = clear.iter().map(|spot| (&spot.at, spot.least));
        let mut bounds = Vec::with_capacity(self.gaps.len() + clear.len());
        for (k, (at, least)) in gaps.chain(spots).enumerate() {
            let missing = least - at.iter().map(|&(v, w)| base[v] * w).sum::<f64>();
            let size = dense::norm(&self.lift.mixed(at));
            if size > NOTHING {
                bounds.push(Bound {
                    at,
                    scale: 1.0 / size,
                    least: missing / size - LOOSE,
                });
            } else if missing > 1e-7 && k < self.gaps.len() {
                // Nothing left to choose: a layer already sunk through
                // another stays so. Where the point would pass is only asked.
                return Err(CutReason::NoPath);
            }
        }
        Ok(Bounds::new(&self.lift, bounds))
    }

    /// The strain each coordinate should have: every panel's image unbent to
    /// the nearest one that keeps its lengths, every vertex at rest.
    fn targets(&self, place: &Place) -> Place {
        let mut targets: Place =
            std::array::from_fn(|_| Vec::with_capacity(2 * self.gradients.len() + place[0].len()));
        for gradient in &self.gradients {
            let kept = unstretched(gradient.of_image(place));
            for (axis, target) in targets.iter_mut().enumerate() {
                target.extend([kept[0][axis] * gradient.size, kept[1][axis] * gradient.size]);
            }
        }
        for (axis, target) in targets.iter_mut().enumerate() {
            target.extend(self.rest.iter().map(|p| p[axis] * REST));
        }
        targets
    }

    /// How far panels are stretched or squeezed, as shares of their size: on
    /// average over the paper, and at worst among those large enough to see
    /// it on.
    pub fn stretch(&self, place: &[[f64; 3]]) -> Stretch {
        const SEEN: f64 = 0.02;
        let place: Place = std::array::from_fn(|axis| place.iter().map(|p| p[axis]).collect());
        let whole: f64 = self.gradients.iter().map(|gradient| gradient.area).sum();
        let mut squares = 0.0;
        let mut worst: f64 = 0.0;
        for gradient in &self.gradients {
            let [a, b] = gradient.of_image(&place);
            let (aa, bb, ab) = (dot3(a, a), dot3(b, b), dot3(a, b));
            let middle = f64::midpoint(aa, bb);
            let spread = ((aa - bb) / 2.0).hypot(ab);
            let most = (middle + spread).sqrt() - 1.0;
            let least = 1.0 - (middle - spread).max(0.0).sqrt();
            squares += gradient.area * f64::midpoint(most * most, least * least);
            if gradient.area > SEEN * whole {
                worst = worst.max(most).max(least);
            }
        }
        Stretch {
            usual: (squares / whole.max(1e-300)).sqrt(),
            worst,
        }
    }
}

#[derive(Debug, Clone, Copy, Default)]
pub(super) struct Stretch {
    pub usual: f64,
    pub worst: f64,
}

impl Stretch {
    pub fn or_more(self, other: Stretch) -> Stretch {
        Stretch {
            usual: self.usual.max(other.usual),
            worst: self.worst.max(other.worst),
        }
    }
}

/// One entry per vertex, and none for what cancels.
fn gathered(parts: impl Iterator<Item = (usize, f64)>) -> Weights {
    let mut whole: BTreeMap<usize, f64> = BTreeMap::new();
    for (v, w) in parts {
        *whole.entry(v).or_insert(0.0) += w;
    }
    whole
        .into_iter()
        .filter(|(_, w)| w.abs() > NOTHING)
        .collect()
}

impl Solver {
    fn of(gradients: &[Gradient], basis: &Matrix, work: &mut Work) -> Result<Solver, CutReason> {
        let rows = 2 * gradients.len() + basis.rows;
        work.spend(&[rows + basis.cols, basis.cols, basis.cols.div_ceil(2)])?;
        let mut slopes = Matrix::zeros(rows, basis.cols);
        for (k, gradient) in gradients.iter().enumerate() {
            for (axis, weights) in gradient.weights.iter().enumerate() {
                for (&v, w) in gradient.ring.iter().zip(weights) {
                    dense::add_scaled(
                        slopes.row_mut(2 * k + axis),
                        basis.row(v),
                        w * gradient.size,
                    );
                }
            }
        }
        for v in 0..basis.rows {
            dense::add_scaled(slopes.row_mut(2 * gradients.len() + v), basis.row(v), REST);
        }
        let factor = Cholesky::of(&slopes.gram(), 0.0).ok_or(CutReason::NoPath)?;
        Ok(Solver { slopes, factor })
    }

    fn solve(&self, pull: &[f64]) -> Vec<f64> {
        self.factor.solve(&self.slopes.transposed_times(pull))
    }
}

impl Along {
    fn of(
        gradients: &[Gradient],
        free: &Matrix,
        ties: &Matrix,
        work: &mut Work,
    ) -> Result<Along, CutReason> {
        /// Less than this of a direction is rounding, summed over the gaps.
        const SEEN: f64 = 1e-7;
        let (vertices, choices) = (free.rows, free.cols);
        work.spend(&[vertices + choices, vertices + choices, choices])?;
        // The directions the gaps see are those their squares do.
        let seen = transposed(free).product(&ties.product(free));
        let (spanned, rest) = split_space(seen, SEEN);
        let basis = free.product(&transposed(&rest));
        let solver = Solver::of(gradients, &basis, work)?;
        // The least choice that closes the gaps: over those directions, the
        // gaps' own least squares.
        let lift = free.product(&transposed(&spanned));
        let asked = ties.product(&lift);
        let factor =
            Cholesky::of(&transposed(&lift).product(&asked), 0.0).ok_or(CutReason::NoPath)?;
        let mut gather = Matrix::zeros(0, free.rows);
        for v in 0..free.rows {
            gather.push_row(&lift.times(&factor.solve(asked.row(v))));
        }
        Ok(Along {
            basis,
            solver,
            gather: transposed(&gather),
        })
    }
}

/// Adds a gap to `ties`: `xᵀ · ties · x` is the squares of them all, summed.
fn tie(ties: &mut Matrix, gap: &Weights) {
    for &(v, w) in gap {
        let row = ties.row_mut(v);
        for &(other, x) in gap {
            row[other] += w * x;
        }
    }
}

/// Which overlaps have no one panel between the two that covers them.
fn next_to_each_other(body: &Body<'_>) -> Vec<bool> {
    const EDGE: f64 = 1e-7;
    let count = body.panels.len();
    let outlines: Vec<Vec<Point>> = body
        .panels
        .iter()
        .map(|ring| {
            let corners: Vec<Point> = ring.iter().map(|&v| level(body.rest[v])).collect();
            convex::normalize(&corners)
        })
        .collect();
    let mut above = vec![false; count * count];
    let mut uppers: Vec<Vec<usize>> = vec![Vec::new(); count];
    for over in body.overs {
        above[over.upper * count + over.lower] = true;
        uppers[over.lower].push(over.upper);
    }
    body.overs
        .iter()
        .map(|over| {
            let ring = body.panels[over.upper];
            let sheet: Vec<Point> = ring.iter().map(|&v| body.sheet[v]).collect();
            let corners: Vec<Point> = over
                .on_upper
                .iter()
                .map(|&at| {
                    let weights = affine_weights(&sheet, at);
                    ring.iter().zip(weights).fold([0.0; 2], |sum, (&v, w)| {
                        let [x, y] = level(body.rest[v]);
                        [sum[0] + x * w, sum[1] + y * w]
                    })
                })
                .collect();
            !uppers[over.lower].iter().any(|&between| {
                above[over.upper * count + between]
                    && corners
                        .iter()
                        .all(|&p| convex::contains_point(&outlines[between], p, -EDGE))
            })
        })
        .collect()
}

fn level([x, y, _]: [f64; 3]) -> Point {
    [x, y]
}

impl Gradient {
    fn of(ring: &[usize], outline: &[Point], small: f64) -> Gradient {
        let centre = mean(outline);
        let base = affine_weights(outline, centre);
        let slope = |step: Point| -> Vec<f64> {
            affine_weights(outline, [centre[0] + step[0], centre[1] + step[1]])
                .iter()
                .zip(&base)
                .map(|(a, b)| a - b)
                .collect()
        };
        Gradient {
            weights: [slope([1.0, 0.0]), slope([0.0, 1.0])],
            area: area(outline),
            size: (area(outline) + small).sqrt(),
            ring: ring.to_vec(),
        }
    }

    fn of_image(&self, place: &[Vec<f64>; 3]) -> [[f64; 3]; 2] {
        self.weights.each_ref().map(|weights| {
            std::array::from_fn(|axis| {
                self.ring
                    .iter()
                    .zip(weights)
                    .map(|(&v, w)| place[axis][v] * w)
                    .sum()
            })
        })
    }
}

fn area(outline: &[Point]) -> f64 {
    convex::signed_area(outline).abs()
}

fn strain(gradients: &[Gradient], x: &[f64]) -> Vec<f64> {
    let mut out = Vec::with_capacity(2 * gradients.len() + x.len());
    for gradient in gradients {
        for weights in &gradient.weights {
            let slope: f64 = gradient
                .ring
                .iter()
                .zip(weights)
                .map(|(&v, w)| x[v] * w)
                .sum();
            out.push(slope * gradient.size);
        }
    }
    out.extend(x.iter().map(|value| value * REST));
    out
}

/// The two unit vectors at right angles nearest a pair.
fn unstretched([a, b]: [[f64; 3]; 2]) -> [[f64; 3]; 2] {
    // G (GᵀG)^(-1/2), by the closed form for a 2×2 square root.
    let (aa, bb, ab) = (dot3(a, a), dot3(b, b), dot3(a, b));
    let det = (aa * bb - ab * ab).max(0.0).sqrt();
    let sum = (aa + bb + 2.0 * det).sqrt();
    if det < 1e-12 || sum < 1e-12 {
        return [a, b];
    }
    let scale = 1.0 / (det * sum);
    let [p, q, r] = [(bb + det) * scale, -ab * scale, (aa + det) * scale];
    [
        std::array::from_fn(|k| a[k] * p + b[k] * q),
        std::array::from_fn(|k| a[k] * q + b[k] * r),
    ]
}

fn dot3(a: [f64; 3], b: [f64; 3]) -> f64 {
    a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
}

/// The combinations of a panel's corners that vanish while it stays flat:
/// each corner past the widest triangle, less what the triangle makes of it.
fn flatness(outline: &[Point]) -> Vec<Vec<f64>> {
    let n = outline.len();
    let area = |[a, b, c]: [usize; 3]| {
        let [a, b, c] = [outline[a], outline[b], outline[c]];
        (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])
    };
    let mut widest = [0, 1, 2];
    for a in 0..n {
        for b in a + 1..n {
            for c in b + 1..n {
                if area([a, b, c]).abs() > area(widest).abs() {
                    widest = [a, b, c];
                }
            }
        }
    }
    let whole = area(widest);
    let [a, b, c] = widest;
    (0..n)
        .filter(|k| !widest.contains(k))
        .map(|k| {
            let mut row = vec![0.0; n];
            row[k] = 1.0;
            row[a] = -area([k, b, c]) / whole;
            row[b] = -area([a, k, c]) / whole;
            row[c] = -area([a, b, k]) / whole;
            row
        })
        .collect()
}

/// The flatness conditions solved for as many loose vertices as they fix.
struct Reduced {
    /// Per fixed vertex: itself, and its weights on the choices and on the
    /// held vertices.
    fixed: Vec<(usize, Vec<f64>, Vec<f64>)>,
    /// The loose vertices left to choose.
    choices: Vec<usize>,
    held: Vec<usize>,
    /// Conditions the held vertices must meet for the panels to stay flat.
    demands: Matrix,
}

impl Reduced {
    fn of(
        flat: &Matrix,
        loose: &[usize],
        held: &[usize],
        work: &mut Work,
    ) -> Result<Reduced, CutReason> {
        const NOTHING: f64 = 1e-9;
        let count = flat.cols;
        let mut rows: Vec<Vec<f64>> = (0..flat.rows).map(|r| flat.row(r).to_vec()).collect();
        // The loose vertex each row not yet used says most about.
        let most = |row: &[f64]| -> (f64, usize) {
            loose.iter().fold((0.0, 0), |most, &v| {
                if row[v].abs() > most.0 {
                    (row[v].abs(), v)
                } else {
                    most
                }
            })
        };
        let mut open: Vec<Option<(f64, usize)>> = rows.iter().map(|row| Some(most(row))).collect();
        let mut pivots: Vec<(usize, usize)> = Vec::new();
        let mut fixed = vec![false; count];
        // The largest entry left keeps every weight near one.
        while let Some((r, (_, v))) = open
            .iter()
            .enumerate()
            .filter_map(|(r, most)| Some((r, (*most)?)))
            .max_by(|(_, a), (_, b)| a.0.total_cmp(&b.0))
            .filter(|(_, (size, _))| *size > NOTHING)
        {
            open[r] = None;
            fixed[v] = true;
            pivots.push((v, r));
            let pivot = rows[r][v];
            rows[r].iter_mut().for_each(|x| *x /= pivot);
            let row = rows[r].clone();
            work.spend(&[rows.iter().filter(|row| row[v] != 0.0).count(), 2, count])?;
            for (other, target) in rows.iter_mut().enumerate() {
                let part = target[v];
                if other != r && part != 0.0 {
                    dense::add_scaled(target, &row, -part);
                    target[v] = 0.0;
                    open[other] = open[other].map(|_| most(target));
                }
            }
        }
        let choices: Vec<usize> = loose.iter().copied().filter(|&v| !fixed[v]).collect();
        let mut demands = Matrix::zeros(0, held.len());
        for (row, _) in rows.iter().zip(&open).filter(|(_, most)| most.is_some()) {
            let row: Vec<f64> = held.iter().map(|&v| row[v]).collect();
            if dense::norm(&row) > NOTHING {
                demands.push_row(&row);
            }
        }
        Ok(Reduced {
            fixed: pivots
                .iter()
                .map(|&(v, r)| {
                    (
                        v,
                        choices.iter().map(|&c| -rows[r][c]).collect(),
                        held.iter().map(|&h| -rows[r][h]).collect(),
                    )
                })
                .collect(),
            choices,
            held: held.to_vec(),
            demands,
        })
    }

    /// How far the held places are from letting every panel stay flat.
    fn misfit(&self, held: &[[f64; 3]]) -> f64 {
        (0..3)
            .flat_map(|axis| {
                self.demands
                    .times(&held.iter().map(|p| p[axis]).collect::<Vec<_>>())
            })
            .fold(0.0, |worst, x| worst.max(x.abs()))
    }

    fn spread(&self, count: usize) -> (Matrix, Matrix) {
        let mut reach = Matrix::zeros(count, self.held.len());
        let mut free = Matrix::zeros(count, self.choices.len());
        for (k, &v) in self.held.iter().enumerate() {
            reach.row_mut(v)[k] = 1.0;
        }
        for (k, &v) in self.choices.iter().enumerate() {
            free.row_mut(v)[k] = 1.0;
        }
        for (v, by_choice, by_held) in &self.fixed {
            free.row_mut(*v).copy_from_slice(by_choice);
            reach.row_mut(*v).copy_from_slice(by_held);
        }
        (reach, free)
    }
}

fn transposed(m: &Matrix) -> Matrix {
    let mut out = Matrix::zeros(m.cols, m.rows);
    for r in 0..m.rows {
        for (c, &value) in m.row(r).iter().enumerate() {
            out.row_mut(c)[r] = value;
        }
    }
    out
}
