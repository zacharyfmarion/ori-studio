//! The paper around a reverse fold, giving way as the point turns through it.
//!
//! No set of creases lets a point turn inside its walls while everything
//! stays rigid: real walls bend a little and spring back. Here every panel of
//! the body stays flat but may lean and stretch by a few percent, whatever
//! strains the paper least while its edge along the point goes where the
//! point takes it and no layer sinks through the one below.

use std::collections::BTreeMap;

use super::dense::{self, Bounds, Cholesky, Matrix, split_space};
use super::paper::{Point, affine_weights, mean};

/// How strongly a corner is drawn back to where it lies at rest, against a
/// panel's stretch: just enough to settle paper nothing else holds.
const REST: f64 = 0.009;
const ROUNDS: usize = 45;
const SETTLED: f64 = 1e-7;
/// A panel this share of the body counts as at least twice its area.
const SMALL: f64 = 0.005;
/// A row this short says nothing.
const NOTHING: f64 = 1e-8;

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
    /// The vertices whose places are given.
    pub held: &'a [bool],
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
    /// Where each vertex goes, from the held ones and from the few that are
    /// free to choose: `place = reach · held + free · choice`.
    reach: Matrix,
    free: Matrix,
    held: Vec<usize>,
    /// Conditions the held vertices must meet for the panels to stay flat.
    demands: Matrix,
    gradients: Vec<Gradient>,
    /// `upper − lower` at each corner of each overlap.
    gaps: Vec<Weights>,
    heights: Solver,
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
    pub fn of(body: &Body<'_>) -> Option<Walls> {
        let count = body.rest.len();
        let held: Vec<usize> = (0..count).filter(|&v| body.held[v]).collect();
        let loose: Vec<usize> = (0..count).filter(|&v| !body.held[v]).collect();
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
        let reduced = Reduced::of(flat, &loose, &held);
        let (reach, free) = reduced.spread(count);
        let whole: f64 = outlines.iter().map(|outline| area(outline)).sum();
        let gradients: Vec<Gradient> = body
            .panels
            .iter()
            .zip(&outlines)
            .map(|(ring, outline)| Gradient::of(ring, outline, SMALL * whole))
            .collect();
        let gaps: Vec<Weights> = body
            .overs
            .iter()
            .flat_map(|over| {
                over.on_upper
                    .iter()
                    .zip(&over.on_lower)
                    .map(|(&at_upper, &at_lower)| {
                        let part = |k: usize, at: Point, sign: f64| {
                            let weights = affine_weights(&outlines[k], at);
                            body.panels[k]
                                .iter()
                                .zip(weights)
                                .map(move |(&v, w)| (v, sign * w))
                        };
                        gathered(
                            part(over.upper, at_upper, 1.0).chain(part(over.lower, at_lower, -1.0)),
                        )
                    })
            })
            .filter(|row| !row.is_empty())
            .collect();
        let heights = Solver::of(&gradients, &free)?;
        let along = Along::of(&gradients, &free, &gaps)?;
        Some(Walls {
            rest: body.rest.to_vec(),
            reach,
            free,
            held,
            demands: reduced.demands,
            gradients,
            gaps,
            heights,
            along,
        })
    }

    /// How far the held places are from letting every panel stay flat.
    pub fn misfit(&self, held: &[[f64; 3]]) -> f64 {
        (0..3)
            .flat_map(|axis| {
                self.demands
                    .times(&held.iter().map(|p| p[axis]).collect::<Vec<_>>())
            })
            .fold(0.0, |worst, x| worst.max(x.abs()))
    }

    /// The vertices whose places are given, in the order they are given.
    pub fn held(&self) -> &[usize] {
        &self.held
    }

    /// How far off the plane every vertex lies with the held ones at `held`:
    /// what strains the paper least while no layer sinks through another and
    /// every spot of `clear` stays clear. None when that cannot be.
    pub fn raise(&self, held: &[[f64; 3]], clear: &[Clear]) -> Option<Vec<f64>> {
        let base = self.base(held);
        let mut bounds = self.bounds(&base[2], clear)?;
        let factor = &self.heights.factor;
        let place = self.balance(&base, base.clone(), |pull| {
            let ideal = factor.forward(&self.heights.slopes.transposed_times(pull));
            let choice = factor.backward(&bounds.nearest(&ideal)?);
            let mut heights = base[2].clone();
            dense::add_scaled(&mut heights, &self.free.times(&choice), 1.0);
            Some(heights)
        })?;
        let [_, _, heights] = place;
        Some(heights)
    }

    /// Where every vertex goes at those heights, with the held ones at `held`.
    pub fn settle(&self, held: &[[f64; 3]], heights: &[f64]) -> Vec<[f64; 3]> {
        let base = self.base(held);
        let [x, y, _] = base.clone();
        let place = self
            .balance(&base, [x, y, heights.to_vec()], |_| Some(heights.to_vec()))
            .unwrap_or(base);
        (0..self.rest.len())
            .map(|v| std::array::from_fn(|axis| place[axis][v]))
            .collect()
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
        mut raised: impl FnMut(&[f64]) -> Option<Vec<f64>>,
    ) -> Option<Place> {
        let mut place = from;
        let base_strain = base.each_ref().map(|x| strain(&self.gradients, x));
        for _ in 0..ROUNDS {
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
            let next = [along(0), along(1), raised(&pull(2))?];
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
        Some(place)
    }

    /// The heights the layers and `clear` leave open, over the choices, in
    /// the coordinates where the balance is a plain distance.
    fn bounds(&self, base: &[f64], clear: &[Clear]) -> Option<Bounds> {
        const LOOSE: f64 = 1e-9;
        let mut rows = Matrix::zeros(0, self.free.cols);
        let mut least: Vec<f64> = Vec::new();
        let mut seen: BTreeMap<Vec<i64>, usize> = BTreeMap::new();
        let clear = clear.iter().map(|spot| (&spot.at, spot.least));
        for (k, (at, bound)) in self
            .gaps
            .iter()
            .map(|gap| (gap, 0.0))
            .chain(clear)
            .enumerate()
        {
            let row = over_choices(at, &self.free);
            let missing = bound - at.iter().map(|&(v, w)| base[v] * w).sum::<f64>();
            let size = dense::norm(&row);
            if size < NOTHING {
                // Nothing left to choose: a layer already sunk through
                // another stays so. Where the point would pass is only asked.
                if missing > 1e-7 && k < self.gaps.len() {
                    return None;
                }
                continue;
            }
            let unit: Vec<f64> = row.iter().map(|x| x / size).collect();
            let bound = missing / size - LOOSE;
            // Rows that say the same thing keep the strictest.
            match seen.get(&rounded(&unit)) {
                Some(&at) => least[at] = f64::max(least[at], bound),
                None => {
                    seen.insert(rounded(&unit), rows.rows);
                    rows.push_row(&unit);
                    least.push(bound);
                }
            }
        }
        let mut turned = Matrix::zeros(0, self.free.cols);
        for (r, least) in least.iter_mut().enumerate() {
            let row = self.heights.factor.forward(rows.row(r));
            let size = dense::norm(&row);
            *least /= size;
            turned.push_row(&row.iter().map(|x| x / size).collect::<Vec<_>>());
        }
        Some(Bounds::new(turned, least))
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

/// What each choice adds to a sum over vertices.
fn over_choices(at: &Weights, free: &Matrix) -> Vec<f64> {
    let mut row = vec![0.0; free.cols];
    for &(v, w) in at {
        dense::add_scaled(&mut row, free.row(v), w);
    }
    row
}

fn rounded(row: &[f64]) -> Vec<i64> {
    row.iter().map(|x| (x * 1e9).round() as i64).collect()
}

impl Solver {
    fn of(gradients: &[Gradient], basis: &Matrix) -> Option<Solver> {
        let rows = 2 * gradients.len() + basis.rows;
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
        let factor = Cholesky::of(&slopes.gram(), 0.0)?;
        Some(Solver { slopes, factor })
    }

    fn solve(&self, pull: &[f64]) -> Vec<f64> {
        self.factor.solve(&self.slopes.transposed_times(pull))
    }
}

impl Along {
    fn of(gradients: &[Gradient], free: &Matrix, gaps: &[Weights]) -> Option<Along> {
        let tied: Vec<Vec<f64>> = gaps.iter().map(|gap| over_choices(gap, free)).collect();
        let distinct: BTreeMap<Vec<i64>, &[f64]> = tied
            .iter()
            .filter(|row| dense::norm(row) > NOTHING)
            .map(|row| (rounded(row), row.as_slice()))
            .collect();
        let (spanned, rest) = split_space(distinct.into_values(), free.cols, NOTHING);
        let basis = free.product(&transposed(&rest));
        let solver = Solver::of(gradients, &basis)?;
        // The least choice that closes the gaps: over the directions the
        // gaps see, their own least squares.
        let mut seen = Matrix::zeros(0, spanned.rows);
        let mut asked = Matrix::zeros(free.rows, spanned.rows);
        for (row, gap) in tied.iter().zip(gaps) {
            let row = spanned.times(row);
            for &(v, w) in gap {
                dense::add_scaled(asked.row_mut(v), &row, w);
            }
            seen.push_row(&row);
        }
        let factor = Cholesky::of(&seen.gram(), 0.0)?;
        let lift = free.product(&transposed(&spanned));
        let mut gather = Matrix::zeros(0, free.rows);
        for v in 0..free.rows {
            gather.push_row(&lift.times(&factor.solve(asked.row(v))));
        }
        Some(Along {
            basis,
            solver,
            gather: transposed(&gather),
        })
    }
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
    oristudio_geometry::convex::signed_area(outline).abs()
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
    demands: Matrix,
}

impl Reduced {
    fn of(rows: Matrix, loose: &[usize], held: &[usize]) -> Reduced {
        const NOTHING: f64 = 1e-9;
        let mut rows: Vec<Vec<f64>> = (0..rows.rows).map(|r| rows.row(r).to_vec()).collect();
        let mut pivots: Vec<(usize, usize)> = Vec::new();
        let mut open: Vec<usize> = (0..rows.len()).collect();
        let mut fixed = vec![false; rows.first().map_or(0, Vec::len)];
        loop {
            // The largest entry left keeps every weight near one.
            let mut best = (NOTHING, 0, 0);
            for (slot, &r) in open.iter().enumerate() {
                for &v in loose {
                    if !fixed[v] && rows[r][v].abs() > best.0 {
                        best = (rows[r][v].abs(), slot, v);
                    }
                }
            }
            let (size, slot, v) = best;
            if size <= NOTHING {
                break;
            }
            let r = open.swap_remove(slot);
            let pivot = rows[r][v];
            rows[r].iter_mut().for_each(|x| *x /= pivot);
            let row = rows[r].clone();
            for (other, target) in rows.iter_mut().enumerate() {
                let part = target[v];
                if other != r && part != 0.0 {
                    dense::add_scaled(target, &row, -part);
                    target[v] = 0.0;
                }
            }
            fixed[v] = true;
            pivots.push((v, r));
        }
        let choices: Vec<usize> = loose
            .iter()
            .copied()
            .filter(|&v| !fixed.get(v).copied().unwrap_or(false))
            .collect();
        let mut demands = Matrix::zeros(0, held.len());
        for &r in &open {
            let row: Vec<f64> = held.iter().map(|&v| rows[r][v]).collect();
            if dense::norm(&row) > NOTHING {
                demands.push_row(&row);
            }
        }
        Reduced {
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
        }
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
