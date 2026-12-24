//! The small dense linear algebra the solvers need: a row-major matrix, a
//! Cholesky factor, a rank-revealing row basis, and the projection of a point
//! onto a set of half-spaces.
//!
//! Everything here is a few dozen unknowns wide, so plain loops are both the
//! fastest and the smallest thing to ship.

#[derive(Debug, Clone, PartialEq)]
pub(super) struct Matrix {
    pub rows: usize,
    pub cols: usize,
    data: Vec<f64>,
}

impl Matrix {
    pub fn zeros(rows: usize, cols: usize) -> Matrix {
        Matrix {
            rows,
            cols,
            data: vec![0.0; rows * cols],
        }
    }

    pub fn row(&self, r: usize) -> &[f64] {
        &self.data[r * self.cols..(r + 1) * self.cols]
    }

    pub fn row_mut(&mut self, r: usize) -> &mut [f64] {
        &mut self.data[r * self.cols..(r + 1) * self.cols]
    }

    pub fn at(&self, r: usize, c: usize) -> f64 {
        self.data[r * self.cols + c]
    }

    pub fn push_row(&mut self, row: &[f64]) {
        debug_assert_eq!(row.len(), self.cols);
        self.data.extend_from_slice(row);
        self.rows += 1;
    }

    /// `self · x`.
    pub fn times(&self, x: &[f64]) -> Vec<f64> {
        (0..self.rows).map(|r| dot(self.row(r), x)).collect()
    }

    /// `selfᵀ · y`.
    pub fn transposed_times(&self, y: &[f64]) -> Vec<f64> {
        let mut out = vec![0.0; self.cols];
        for (r, &w) in y.iter().enumerate() {
            if w != 0.0 {
                add_scaled(&mut out, self.row(r), w);
            }
        }
        out
    }

    /// `self · other`.
    pub fn product(&self, other: &Matrix) -> Matrix {
        let mut out = Matrix::zeros(self.rows, other.cols);
        for r in 0..self.rows {
            let (from, to) = (self.row(r), r * other.cols);
            for (k, &w) in from.iter().enumerate() {
                if w != 0.0 {
                    add_scaled(&mut out.data[to..to + other.cols], other.row(k), w);
                }
            }
        }
        out
    }

    /// `selfᵀ · self`.
    pub fn gram(&self) -> Matrix {
        let n = self.cols;
        let mut out = Matrix::zeros(n, n);
        for r in 0..self.rows {
            let row = self.row(r);
            for (i, &w) in row.iter().enumerate() {
                if w != 0.0 {
                    let to = i * n;
                    add_scaled(&mut out.data[to + i..to + n], &row[i..], w);
                }
            }
        }
        for i in 0..n {
            for j in 0..i {
                out.data[i * n + j] = out.data[j * n + i];
            }
        }
        out
    }
}

pub(super) fn dot(a: &[f64], b: &[f64]) -> f64 {
    a.iter().zip(b).map(|(x, y)| x * y).sum()
}

pub(super) fn norm(a: &[f64]) -> f64 {
    dot(a, a).sqrt()
}

pub(super) fn add_scaled(a: &mut [f64], b: &[f64], s: f64) {
    for (x, y) in a.iter_mut().zip(b) {
        *x += y * s;
    }
}

/// The lower factor of a symmetric positive definite matrix, `L Lᵀ`.
#[derive(Debug, Clone)]
pub(super) struct Cholesky {
    lower: Matrix,
}

impl Cholesky {
    /// Of `a + shift · I`; none when that is not positive definite.
    pub fn of(a: &Matrix, shift: f64) -> Option<Cholesky> {
        let n = a.rows;
        let mut lower = Matrix::zeros(n, n);
        for i in 0..n {
            for j in 0..=i {
                let below = dot(&lower.row(i)[..j], &lower.row(j)[..j]);
                if i == j {
                    let left = a.at(i, i) + shift - below;
                    if left <= 0.0 || !left.is_finite() {
                        return None;
                    }
                    lower.row_mut(i)[i] = left.sqrt();
                } else {
                    let value = (a.at(i, j) - below) / lower.at(j, j);
                    lower.row_mut(i)[j] = value;
                }
            }
        }
        Some(Cholesky { lower })
    }

    /// `L⁻¹ b`.
    pub fn forward(&self, b: &[f64]) -> Vec<f64> {
        let mut x = b.to_vec();
        for i in 0..x.len() {
            let row = self.lower.row(i);
            x[i] = (x[i] - dot(&row[..i], &x[..i])) / row[i];
        }
        x
    }

    /// `L⁻ᵀ y`.
    pub fn backward(&self, y: &[f64]) -> Vec<f64> {
        let mut x = y.to_vec();
        for i in (0..x.len()).rev() {
            let row = self.lower.row(i);
            x[i] /= row[i];
            let value = x[i];
            add_scaled(&mut x[..i], &row[..i], -value);
        }
        x
    }

    pub fn solve(&self, b: &[f64]) -> Vec<f64> {
        self.backward(&self.forward(b))
    }
}

/// The directions a set of rows spans, and those none of them has a part in:
/// two orthonormal bases that together fill the space.
pub(super) fn split_space<'a>(
    rows: impl IntoIterator<Item = &'a [f64]>,
    cols: usize,
    tolerance: f64,
) -> (Matrix, Matrix) {
    let mut spanned = Matrix::zeros(0, cols);
    for row in rows {
        if spanned.rows == cols {
            break;
        }
        let size = norm(row);
        if size > tolerance {
            extend_basis(&mut spanned, &[], row, size * tolerance);
        }
    }
    let mut rest = Matrix::zeros(0, cols);
    for k in 0..cols {
        if spanned.rows + rest.rows == cols {
            break;
        }
        let mut axis = vec![0.0; cols];
        axis[k] = 1.0;
        let others: Vec<&[f64]> = (0..spanned.rows).map(|r| spanned.row(r)).collect();
        // A unit vector keeps at least 1/√n of itself outside a basis that
        // still has room, for some k.
        extend_basis(&mut rest, &others, &axis, 0.5 / (cols as f64).sqrt());
    }
    (spanned, rest)
}

fn extend_basis(basis: &mut Matrix, others: &[&[f64]], row: &[f64], smallest: f64) {
    let mut left = row.to_vec();
    // Twice: the second pass removes what rounding left of the first.
    for _ in 0..2 {
        for other in others {
            let part = dot(&left, other);
            add_scaled(&mut left, other, -part);
        }
        for r in 0..basis.rows {
            let part = dot(&left, basis.row(r));
            add_scaled(&mut left, basis.row(r), -part);
        }
    }
    let size = norm(&left);
    if size > smallest {
        left.iter_mut().for_each(|x| *x /= size);
        basis.push_row(&left);
    }
}

/// The points where `rows · x ≥ least`, by the dual active-set method: the
/// nearest one to a given point starts from that point and adds the worst
/// broken row until none is. It starts from the rows that mattered last time,
/// so asking again for a point nearby costs little.
pub(super) struct Bounds {
    rows: Matrix,
    least: Vec<f64>,
    active: Active,
}

/// The rows held at their bounds, as an orthonormal basis of what they span:
/// `row k = Σ triangle[k][j] · basis[j]`.
#[derive(Default)]
struct Active {
    rows: Vec<usize>,
    basis: Vec<Vec<f64>>,
    triangle: Vec<Vec<f64>>,
}

impl Bounds {
    /// Rows of length one.
    pub fn new(rows: Matrix, least: Vec<f64>) -> Bounds {
        Bounds {
            rows,
            least,
            active: Active::default(),
        }
    }

    /// The nearest point to `start` inside; none when there is no such point,
    /// or none is found in the number of steps allowed.
    pub fn nearest(&mut self, start: &[f64]) -> Option<Vec<f64>> {
        const BROKEN: f64 = 1e-10;
        let (mut x, mut force) = self.resume(start);
        let most_steps = 20 * (self.rows.cols + 10);
        let mut steps = 0;
        loop {
            let worst = (0..self.rows.rows)
                .map(|r| (r, dot(self.rows.row(r), &x) - self.least[r]))
                .min_by(|a, b| a.1.total_cmp(&b.1));
            let Some((entering, _)) = worst.filter(|&(_, slack)| slack < -BROKEN) else {
                return Some(x);
            };
            let normal = self.rows.row(entering);
            let mut entering_force = 0.0;
            loop {
                steps += 1;
                if steps > most_steps {
                    self.active = Active::default();
                    return None;
                }
                let (along, free) = self.active.parts(normal);
                let share = back_substitute(&self.active.triangle, &along);
                let reach = dot(&free, &free);
                let full = if reach > 1e-18 {
                    (self.least[entering] - dot(normal, &x)) / reach
                } else {
                    f64::INFINITY
                };
                let release = share
                    .iter()
                    .zip(&force)
                    .enumerate()
                    .filter(|(_, (s, _))| **s > 1e-14)
                    .map(|(k, (s, f))| (k, f / s))
                    .min_by(|a, b| a.1.total_cmp(&b.1));
                let partial = release.map_or(f64::INFINITY, |(_, t)| t);
                let step = full.min(partial);
                if !step.is_finite() {
                    self.active = Active::default();
                    return None;
                }
                if full.is_finite() {
                    add_scaled(&mut x, &free, step);
                }
                add_scaled(&mut force, &share, -step);
                entering_force += step;
                if full <= partial {
                    self.active.push(entering, normal);
                    force.push(entering_force);
                    break;
                }
                if let Some((k, _)) = release {
                    self.active.remove(k, &self.rows);
                    force.remove(k);
                }
            }
        }
    }

    /// The nearest point to `start` with last time's rows at their bounds,
    /// less those that would have to pull to stay there.
    fn resume(&mut self, start: &[f64]) -> (Vec<f64>, Vec<f64>) {
        loop {
            let Active {
                rows,
                basis,
                triangle,
            } = &self.active;
            // Forward through the triangle for the shift along the basis,
            // then back through it for each row's part in that shift.
            let mut shift: Vec<f64> = Vec::with_capacity(rows.len());
            for (&r, line) in rows.iter().zip(triangle) {
                let (diagonal, before) = line.split_last().unwrap_or((&1.0, &[]));
                let missing = self.least[r] - dot(self.rows.row(r), start) - dot(before, &shift);
                shift.push(missing / diagonal);
            }
            let force = back_substitute(triangle, &shift);
            let weakest = force
                .iter()
                .enumerate()
                .min_by(|a, b| a.1.total_cmp(b.1))
                .filter(|&(_, &f)| f < 0.0)
                .map(|(k, _)| k);
            match weakest {
                Some(k) => self.active.remove(k, &self.rows),
                None => {
                    let mut x = start.to_vec();
                    for (b, &along) in basis.iter().zip(&shift) {
                        add_scaled(&mut x, b, along);
                    }
                    return (x, force);
                }
            }
        }
    }
}

impl Active {
    /// What the basis makes of a row, and what it leaves.
    fn parts(&self, row: &[f64]) -> (Vec<f64>, Vec<f64>) {
        let mut left = row.to_vec();
        let mut along = vec![0.0; self.basis.len()];
        // Twice: the second pass removes what rounding left of the first.
        for _ in 0..2 {
            for (part, b) in along.iter_mut().zip(&self.basis) {
                let more = dot(b, &left);
                *part += more;
                add_scaled(&mut left, b, -more);
            }
        }
        (along, left)
    }

    fn push(&mut self, r: usize, row: &[f64]) {
        let (mut line, mut left) = self.parts(row);
        let size = norm(&left).max(1e-300);
        left.iter_mut().for_each(|x| *x /= size);
        line.push(size);
        self.rows.push(r);
        self.basis.push(left);
        self.triangle.push(line);
    }

    fn remove(&mut self, k: usize, all: &Matrix) {
        let after = self.rows.split_off(k);
        self.basis.truncate(k);
        self.triangle.truncate(k);
        for &r in &after[1..] {
            self.push(r, all.row(r));
        }
    }
}

/// Solves `R s = v` for the upper triangle whose columns are `triangle`.
fn back_substitute(triangle: &[Vec<f64>], v: &[f64]) -> Vec<f64> {
    let mut s = v.to_vec();
    for k in (0..s.len()).rev() {
        s[k] /= triangle[k][k];
        let value = s[k];
        for (row, part) in triangle[k][..k].iter().enumerate() {
            s[row] -= part * value;
        }
    }
    s
}

#[cfg(test)]
mod tests {
    use super::*;

    fn matrix(rows: &[&[f64]]) -> Matrix {
        let mut m = Matrix::zeros(0, rows[0].len());
        for row in rows {
            m.push_row(row);
        }
        m
    }

    #[test]
    fn a_factor_solves_its_matrix() {
        let a = matrix(&[&[4.0, 2.0, 0.6], &[2.0, 5.0, 1.0], &[0.6, 1.0, 3.0]]);
        let x = Cholesky::of(&a, 0.0)
            .expect("positive definite")
            .solve(&[1.0, -2.0, 0.5]);
        for (got, want) in a.times(&x).iter().zip([1.0, -2.0, 0.5]) {
            assert!((got - want).abs() < 1e-12);
        }
        assert!(Cholesky::of(&matrix(&[&[1.0, 2.0], &[2.0, 1.0]]), 0.0).is_none());
    }

    #[test]
    fn the_two_bases_fill_the_space() {
        let a = matrix(&[
            &[1.0, 1.0, 0.0, 0.0],
            &[2.0, 2.0, 0.0, 0.0],
            &[0.0, 1.0, 1.0, 0.0],
        ]);
        let (spanned, rest) = split_space((0..3).map(|r| a.row(r)), 4, 1e-9);
        assert_eq!((spanned.rows, rest.rows), (2, 2));
        for r in 0..a.rows {
            for k in 0..rest.rows {
                assert!(dot(a.row(r), rest.row(k)).abs() < 1e-12);
            }
        }
    }

    #[test]
    fn the_nearest_point_stops_at_the_walls() {
        // x ≥ 1, y ≥ 2, and x + y ≥ 2, which the first two already give.
        let walls = matrix(&[&[1.0, 0.0], &[0.0, 1.0], &[1.0, 1.0]]);
        let mut inside = Bounds::new(walls, vec![1.0, 2.0, 2.0]);
        let x = inside.nearest(&[0.0, 5.0]).expect("a point");
        assert!((x[0] - 1.0).abs() < 1e-12 && (x[1] - 5.0).abs() < 1e-12);
        let x = inside.nearest(&[-3.0, -3.0]).expect("a point");
        assert!((x[0] - 1.0).abs() < 1e-12 && (x[1] - 2.0).abs() < 1e-12);
        // The walls that held it there let go again.
        let x = inside.nearest(&[4.0, 3.0]).expect("a point");
        assert!((x[0] - 4.0).abs() < 1e-12 && (x[1] - 3.0).abs() < 1e-12);
    }

    #[test]
    fn walls_that_leave_no_room_are_refused() {
        let walls = matrix(&[&[1.0, 0.0], &[-1.0, 0.0]]);
        assert!(
            Bounds::new(walls, vec![1.0, 0.0])
                .nearest(&[0.0, 0.0])
                .is_none()
        );
    }
}
