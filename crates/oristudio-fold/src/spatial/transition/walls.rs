//! The paper around a reverse fold, giving way as the point turns through it.
//!
//! No set of creases lets a point turn inside its walls while everything
//! stays rigid: real walls bend a little and spring back. Here every panel of
//! the body stays flat but may lean and stretch by a few percent, whatever
//! strains the paper least while its edge along the point goes where the
//! point takes it and no layer sinks through the one below.

use super::dense::{self, Cholesky, Matrix, nearest_within, split_space};
use super::paper::{Point, affine_weights, mean};

/// How strongly a corner is drawn back to where it lies at rest, against a
/// panel's stretch: just enough to settle paper nothing else holds.
const REST: f64 = 0.009;
const ROUNDS: usize = 45;
const SETTLED: f64 = 1e-9;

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
    /// `upper − lower` at each corner of each overlap, by vertex.
    gaps: Matrix,
    heights: Solver,
    along: Along,
}

/// How a panel's image changes along each direction of the sheet, from its
/// corners.
struct Gradient {
    ring: Vec<usize>,
    weights: [Vec<f64>; 2],
    /// The square root of its area: its say in the balance.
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
    /// Brings layers that the held vertices drew apart back together.
    gather: Matrix,
}

impl Walls {
    pub fn of(body: &Body<'_>) -> Option<Walls> {
        let count = body.rest.len();
        let held: Vec<usize> = (0..count).filter(|&v| body.held[v]).collect();
        let loose: Vec<usize> = (0..count).filter(|&v| !body.held[v]).collect();
        let mut flat = Matrix::zeros(0, count);
        for ring in body.panels {
            let outline: Vec<Point> = ring.iter().map(|&v| body.sheet[v]).collect();
            for row in flatness(&outline) {
                let mut full = vec![0.0; count];
                for (&v, w) in ring.iter().zip(row) {
                    full[v] = w;
                }
                flat.push_row(&full);
            }
        }
        let reduced = Reduced::of(flat, &loose, &held);
        let (reach, free) = reduced.spread(count);
        let gradients: Vec<Gradient> = body
            .panels
            .iter()
            .map(|ring| Gradient::of(ring, body.sheet))
            .collect();
        let mut gaps = Matrix::zeros(0, count);
        for over in body.overs {
            let [upper, lower] = [over.upper, over.lower].map(|k| body.panels[k]);
            let outline =
                |ring: &[usize]| -> Vec<Point> { ring.iter().map(|&v| body.sheet[v]).collect() };
            let (upper_outline, lower_outline) = (outline(upper), outline(lower));
            for (&at_upper, &at_lower) in over.on_upper.iter().zip(&over.on_lower) {
                let mut row = vec![0.0; count];
                for (&v, w) in upper.iter().zip(affine_weights(&upper_outline, at_upper)) {
                    row[v] += w;
                }
                for (&v, w) in lower.iter().zip(affine_weights(&lower_outline, at_lower)) {
                    row[v] -= w;
                }
                if dense::norm(&row) > 1e-8 {
                    gaps.push_row(&row);
                }
            }
        }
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

    /// The vertices whose places [`Walls::settle`] is given, in its order.
    pub fn held(&self) -> &[usize] {
        &self.held
    }

    /// Where every vertex goes with the held ones at `held`. Heights are
    /// solved for unless `heights` gives them.
    pub fn settle(&self, held: &[[f64; 3]], heights: Option<&[f64]>) -> Option<Vec<[f64; 3]>> {
        let count = self.rest.len();
        // From the resting place, so paper nothing pulls on stays.
        let pulled = |axis: usize| -> Vec<f64> {
            let moved: Vec<f64> = self
                .held
                .iter()
                .zip(held)
                .map(|(&v, p)| p[axis] - self.rest[v][axis])
                .collect();
            let mut out = self.reach.times(&moved);
            for (x, p) in out.iter_mut().zip(&self.rest) {
                *x += p[axis];
            }
            out
        };
        let mut base = [pulled(0), pulled(1), pulled(2)];
        for (axis, line) in base.iter_mut().enumerate().take(2) {
            let shifted: Vec<f64> = line
                .iter()
                .zip(&self.rest)
                .map(|(x, p)| x - p[axis])
                .collect();
            let apart = self.gaps.times(&shifted);
            dense::add_scaled(line, &self.along.gather.times(&apart), -1.0);
        }
        let mut place = base.clone();
        if let Some(heights) = heights {
            place[2].copy_from_slice(heights);
        }
        let base_strain: Vec<Vec<f64>> = base.iter().map(|x| self.strain(x)).collect();
        let bounds = match heights {
            Some(_) => None,
            None => Some(Bounds::of(
                &self.gaps,
                &self.free,
                &self.heights.factor,
                &base[2],
            )?),
        };
        for _ in 0..ROUNDS {
            let targets = self.targets(&place);
            let mut next = place.clone();
            for axis in 0..2 {
                let pull: Vec<f64> = targets[axis]
                    .iter()
                    .zip(&base_strain[axis])
                    .map(|(t, b)| t - b)
                    .collect();
                let choice = self.along.solver.solve(&pull);
                next[axis].copy_from_slice(&base[axis]);
                dense::add_scaled(&mut next[axis], &self.along.basis.times(&choice), 1.0);
            }
            if let Some(bounds) = &bounds {
                let pull: Vec<f64> = targets[2]
                    .iter()
                    .zip(&base_strain[2])
                    .map(|(t, b)| t - b)
                    .collect();
                let choice = bounds.nearest(
                    &self
                        .heights
                        .factor
                        .forward(&self.heights.slopes.transposed_times(&pull)),
                    &self.heights.factor,
                )?;
                next[2].copy_from_slice(&base[2]);
                dense::add_scaled(&mut next[2], &self.free.times(&choice), 1.0);
            }
            let moved = (0..3)
                .flat_map(|axis| next[axis].iter().zip(&place[axis]))
                .fold(0.0_f64, |m, (a, b)| m.max((a - b).abs()));
            place = next;
            if moved < SETTLED {
                break;
            }
        }
        Some(
            (0..count)
                .map(|v| [place[0][v], place[1][v], place[2][v]])
                .collect(),
        )
    }

    /// What the balance weighs for one coordinate: every panel's two slopes,
    /// then every vertex's place.
    fn strain(&self, x: &[f64]) -> Vec<f64> {
        strain(&self.gradients, x)
    }

    /// The strain each coordinate should have: every panel's image unbent to
    /// the nearest one that keeps its lengths, every vertex at rest.
    fn targets(&self, place: &[Vec<f64>; 3]) -> [Vec<f64>; 3] {
        let mut targets: [Vec<f64>; 3] =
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
    /// average over the paper, and at worst.
    pub fn stretch(&self, place: &[[f64; 3]]) -> Stretch {
        let place: [Vec<f64>; 3] =
            std::array::from_fn(|axis| place.iter().map(|p| p[axis]).collect());
        let mut whole = 0.0;
        let mut squares = 0.0;
        let mut worst: f64 = 0.0;
        for gradient in &self.gradients {
            let [a, b] = gradient.of_image(&place);
            let (aa, bb, ab) = (dot3(a, a), dot3(b, b), dot3(a, b));
            let middle = f64::midpoint(aa, bb);
            let spread = ((aa - bb) / 2.0).hypot(ab);
            let most = (middle + spread).sqrt() - 1.0;
            let least = 1.0 - (middle - spread).max(0.0).sqrt();
            let area = gradient.size * gradient.size;
            whole += area;
            squares += area * f64::midpoint(most * most, least * least);
            worst = worst.max(most).max(least);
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

/// `heights` rows kept above zero, in the coordinates where the balance is a
/// plain distance.
struct Bounds {
    rows: Matrix,
    least: Vec<f64>,
}

impl Bounds {
    fn of(gaps: &Matrix, free: &Matrix, factor: &Cholesky, base: &[f64]) -> Option<Bounds> {
        const LOOSE: f64 = 1e-9;
        let by_choice = gaps.product(free);
        let already = gaps.times(base);
        let mut rows = Matrix::zeros(0, free.cols);
        let mut least = Vec::new();
        let mut seen: std::collections::BTreeMap<Vec<i64>, usize> =
            std::collections::BTreeMap::new();
        for (r, &already) in already.iter().enumerate() {
            let row = by_choice.row(r);
            let size = dense::norm(row);
            if size < 1e-8 {
                if already < -1e-7 {
                    return None;
                }
                continue;
            }
            let unit: Vec<f64> = row.iter().map(|x| x / size).collect();
            let bound = -already / size - LOOSE;
            // Rows that say the same thing keep the strictest.
            let key: Vec<i64> = unit.iter().map(|x| (x * 1e9).round() as i64).collect();
            match seen.get(&key) {
                Some(&at) => least[at] = f64::max(least[at], bound),
                None => {
                    seen.insert(key, rows.rows);
                    rows.push_row(&unit);
                    least.push(bound);
                }
            }
        }
        let mut turned = Matrix::zeros(0, free.cols);
        for (r, least) in least.iter_mut().enumerate() {
            let row = factor.forward(rows.row(r));
            let size = dense::norm(&row);
            *least /= size;
            turned.push_row(&row.iter().map(|x| x / size).collect::<Vec<_>>());
        }
        Some(Bounds {
            rows: turned,
            least,
        })
    }

    fn nearest(&self, ideal: &[f64], factor: &Cholesky) -> Option<Vec<f64>> {
        nearest_within(ideal, &self.rows, &self.least).map(|y| factor.backward(&y))
    }
}

impl Solver {
    fn of(gradients: &[Gradient], basis: &Matrix) -> Option<Solver> {
        let columns: Vec<Vec<f64>> = (0..basis.cols)
            .map(|c| {
                let column: Vec<f64> = (0..basis.rows).map(|r| basis.at(r, c)).collect();
                strain(gradients, &column)
            })
            .collect();
        let rows = 2 * gradients.len() + basis.rows;
        let mut slopes = Matrix::zeros(rows, basis.cols);
        for (c, column) in columns.iter().enumerate() {
            for (r, &value) in column.iter().enumerate() {
                slopes.row_mut(r)[c] = value;
            }
        }
        let factor = Cholesky::of(&slopes.gram(), 0.0)?;
        Some(Solver { slopes, factor })
    }

    fn solve(&self, pull: &[f64]) -> Vec<f64> {
        self.factor.solve(&self.slopes.transposed_times(pull))
    }
}

impl Along {
    fn of(gradients: &[Gradient], free: &Matrix, gaps: &Matrix) -> Option<Along> {
        let tied = gaps.product(free);
        let (spanned, rest) = split_space((0..tied.rows).map(|r| tied.row(r)), free.cols, 1e-8);
        let basis = free.product(&transposed(&rest));
        let solver = Solver::of(gradients, &basis)?;
        // The least choice that closes the gaps: over the directions the
        // gaps see, their own least squares.
        let seen = tied.product(&transposed(&spanned));
        let factor = Cholesky::of(&seen.gram(), 0.0)?;
        let mut gather = Matrix::zeros(free.rows, gaps.rows);
        let lift = free.product(&transposed(&spanned));
        for c in 0..gaps.rows {
            let mut one = vec![0.0; gaps.rows];
            one[c] = 1.0;
            let column = lift.times(&factor.solve(&seen.transposed_times(&one)));
            for (r, value) in column.into_iter().enumerate() {
                gather.row_mut(r)[c] = value;
            }
        }
        Some(Along {
            basis,
            solver,
            gather,
        })
    }
}

impl Gradient {
    fn of(ring: &[usize], sheet: &[Point]) -> Gradient {
        let outline: Vec<Point> = ring.iter().map(|&v| sheet[v]).collect();
        let centre = mean(&outline);
        let base = affine_weights(&outline, centre);
        let slope = |step: Point| -> Vec<f64> {
            affine_weights(&outline, [centre[0] + step[0], centre[1] + step[1]])
                .iter()
                .zip(&base)
                .map(|(a, b)| a - b)
                .collect()
        };
        Gradient {
            weights: [slope([1.0, 0.0]), slope([0.0, 1.0])],
            size: oristudio_geometry::convex::signed_area(&outline)
                .abs()
                .sqrt(),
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
