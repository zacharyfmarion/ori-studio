//! Dividing newly added lines against the lines already in a pattern.
//!
//! This is Oriedita's `FoldLineSet.divideLineSegmentWithNewLines`, reached
//! through [`super::arrangement::divide_line_segment_with_new_lines`] by every
//! command that adds lines: a drawn crease, Copy, Move, Import Add, a vertex
//! drag. Each new line is scanned against the existing lines, and each pair
//! goes to [`divide_intersections_fast`], which splits, trims, recolours or
//! swallows lines where they cross or overlap.
//!
//! Oriedita asks a quadtree for the existing lines whose box meets the new
//! line's. The port used to scan every line in the pattern for every new line
//! instead, which made one copied sheet of a 144k-line pattern cost seconds.
//! This module asks a grid instead.
//!
//! # Why the grid cannot change the result
//!
//! [`divide_intersections_fast`] begins with a box test ([`IntegerBox::meets`])
//! and returns at once, changing nothing, for a pair whose boxes do not meet.
//! The grid only ever leaves out such pairs. Every other pair is handed over
//! exactly as the full scan hands it over: the same new line, the same existing
//! lines, in the same ascending order, after the same flag test. So the lines,
//! their order and every field come out the same. The full scan is kept in this
//! module's tests as the oracle that holds the grid to that, pair by pair.
//!
//! The scan changes lines as it goes, and three rules keep "leaves out only
//! pairs that would be rejected" true throughout:
//!
//! - A piece a division splits off an existing line is registered as it is
//!   made, as Oriedita's `qt.addIndex` does.
//! - An existing line whose box a division grows is registered again under its
//!   new box.
//! - A new line whose own box grows mid-scan searches again, over the larger
//!   box, before it visits another line.
//!
//! Boxes do grow: a division can move a line's end onto the other line's end,
//! which the overlap tests accept within a tolerance, so the end can land just
//! across an integer.
//!
//! The full scan, which is exact by definition, stands in wherever the grid
//! would not pay: for a box the grid does not cover, for a search that would
//! return so many lines that scanning them all is cheaper, and for a pattern
//! whose lines are so long beside the cells that the grid would hold many
//! copies of each.

use std::collections::BTreeSet;

use super::arrangement::divide_intersections_fast;
use crate::geometry::{Intersection, LineSegment};
use crate::model::CreasePatternModel;

#[cfg(test)]
mod tests;

/// Oriedita's `k_flg`: a line neither scanned nor divided again.
const INERT: u8 = 0;
/// A line the new lines divide: every existing line, and the pieces split off
/// one.
const EXISTING: u8 = 1;
/// A line scanned against the existing lines: every new line, and the pieces
/// split off one.
const NEW: u8 = 2;

/// Fewest cells a grid is given, so a sparse region still has some.
const MIN_CELLS: usize = 64;
/// Most cells a grid aims for, whatever it indexes; rounding the cells to
/// whole units can add up to half again.
const MAX_CELLS: usize = 1 << 20;
/// Most cell entries a grid keeps per line it holds. A line goes in every cell
/// its box touches, so a few lines that cross the whole region would fill every
/// cell; real patterns hold under ten per line.
const MAX_ENTRIES_PER_LINE: usize = 32;
/// Most cell entries a grid keeps at all (32 MiB of line numbers).
const MAX_ENTRIES: usize = 1 << 23;

/// How the grid is sized and when a scan falls back to visiting every line.
///
/// None of these can change the result, only the time it takes; the tests run
/// the extremes to reach every path.
#[derive(Debug, Clone, Copy)]
pub(crate) struct Tuning {
    /// Integer units added on every side of the new lines' boxes. A division
    /// moves a new line's end by a hair at most, which can carry its box one
    /// unit past its parent's; a box the grid does not cover is scanned in full
    /// anyway.
    pub(crate) margin: i64,
    /// Grid cells per indexed line.
    pub(crate) cells_per_line: f64,
    /// A search that finds more lines than this share of the lines it stands in
    /// for scans them all instead: sorting that many costs more than the scan.
    pub(crate) max_candidate_share: f64,
}

impl Tuning {
    pub(crate) const DEFAULT: Self = Self {
        margin: 2,
        cells_per_line: 1.0,
        max_candidate_share: 0.125,
    };
}

/// What one division did, for tests that must show every path was taken.
#[derive(Debug, Default, Clone, Copy, PartialEq, Eq)]
pub(crate) struct DivisionCounts {
    /// New lines scanned.
    pub(crate) scans: usize,
    /// Scans that visited every line from the start.
    pub(crate) full_scans: usize,
    /// Searches repeated over a larger box because a division grew a new line.
    pub(crate) widened_searches: usize,
    /// Scans that finished by visiting every remaining line after a widening.
    pub(crate) full_scans_after_widening: usize,
    /// Grids refused or dropped for holding too many entries.
    pub(crate) grids_given_up: usize,
    /// Pairs handed to the pair function.
    pub(crate) pairs: usize,
}

/// The box [`divide_intersections_fast`] tests first: integer, from the floor
/// of each least coordinate to the ceiling of each greatest
/// ([`LineSegment::determine_min_x`] and its siblings).
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) struct IntegerBox {
    min_x: i64,
    min_y: i64,
    max_x: i64,
    max_y: i64,
}

impl IntegerBox {
    pub(crate) fn of(segment: &LineSegment) -> Self {
        Self {
            min_x: i64::from(segment.determine_min_x()),
            min_y: i64::from(segment.determine_min_y()),
            max_x: i64::from(segment.determine_max_x()),
            max_y: i64::from(segment.determine_max_y()),
        }
    }

    /// Whether the boxes share an integer point. A pair whose boxes do not is
    /// one [`divide_intersections_fast`] returns from at once, unchanged.
    pub(crate) fn meets(self, other: Self) -> bool {
        self.min_x <= other.max_x
            && other.min_x <= self.max_x
            && self.min_y <= other.max_y
            && other.min_y <= self.max_y
    }

    fn contains(self, other: Self) -> bool {
        self.min_x <= other.min_x
            && other.max_x <= self.max_x
            && self.min_y <= other.min_y
            && other.max_y <= self.max_y
    }

    fn union(self, other: Self) -> Self {
        Self {
            min_x: self.min_x.min(other.min_x),
            min_y: self.min_y.min(other.min_y),
            max_x: self.max_x.max(other.max_x),
            max_y: self.max_y.max(other.max_y),
        }
    }

    fn widened(self, margin: i64) -> Self {
        Self {
            min_x: self.min_x - margin,
            min_y: self.min_y - margin,
            max_x: self.max_x + margin,
            max_y: self.max_y + margin,
        }
    }
}

/// Divide the lines in `original_end..added_end` against the lines before
/// `original_end`, then drop the lines the division swallowed.
pub(crate) fn divide_new_lines(
    model: &mut CreasePatternModel,
    original_end: usize,
    added_end: usize,
    tuning: Tuning,
) -> DivisionCounts {
    divide_new_lines_with(
        model,
        original_end,
        added_end,
        tuning,
        divide_intersections_fast,
    )
}

/// [`divide_new_lines`] with the pair function passed in, so the tests can
/// watch the pairs it is handed and stand in a hostile one.
///
/// `divide_pair` must behave as [`divide_intersections_fast`] does in the ways
/// the grid relies on: return [`Intersection::NoIntersection0`] and change
/// nothing for a pair whose boxes do not meet, change no line but the two it
/// is handed, and report in its result the lines it appended.
fn divide_new_lines_with<F>(
    model: &mut CreasePatternModel,
    original_end: usize,
    added_end: usize,
    tuning: Tuning,
    divide_pair: F,
) -> DivisionCounts
where
    F: FnMut(&mut CreasePatternModel, usize, usize, &mut BTreeSet<usize>) -> Intersection,
{
    let original_end = original_end.min(model.line_segments.len());
    let added_end = added_end.min(model.line_segments.len());
    let mut division = Division::new(
        &model.line_segments,
        original_end,
        added_end,
        tuning,
        divide_pair,
    );

    let mut i = original_end;
    while i < model.line_segments.len() {
        if division.flags[i] == NEW {
            division.scan(model, i);
        }
        i += 1;
    }

    remove_lines(&mut model.line_segments, &division.swallowed);
    division.counts
}

/// Remove the lines at `indices`, keeping the rest in order: what removing them
/// one at a time from the highest index down gives, in one pass.
fn remove_lines(lines: &mut Vec<LineSegment>, indices: &BTreeSet<usize>) {
    if indices.is_empty() {
        return;
    }
    let mut doomed = indices.iter().copied().peekable();
    let mut index = 0;
    lines.retain(|_| {
        let keep = doomed.peek() != Some(&index);
        if !keep {
            doomed.next();
        }
        index += 1;
        keep
    });
}

struct Division<F> {
    divide_pair: F,
    flags: Vec<u8>,
    /// Lines a new line duplicates exactly, removed once the scan is done.
    swallowed: BTreeSet<usize>,
    /// `None` when there is nothing to index, or a line number no longer fits
    /// the grid: every scan is then a full scan.
    grid: Option<CellGrid>,
    max_candidate_share: f64,
    /// The scan in progress's lines still to visit, ascending.
    pending: Vec<u32>,
    counts: DivisionCounts,
}

impl<F> Division<F>
where
    F: FnMut(&mut CreasePatternModel, usize, usize, &mut BTreeSet<usize>) -> Intersection,
{
    fn new(
        lines: &[LineSegment],
        original_end: usize,
        added_end: usize,
        tuning: Tuning,
        divide_pair: F,
    ) -> Self {
        let mut flags = vec![INERT; lines.len()];
        flags[..original_end].fill(EXISTING);
        if added_end > original_end {
            flags[original_end..added_end].fill(NEW);
        }
        let mut counts = DivisionCounts::default();
        let grid = match CellGrid::for_division(lines, original_end, added_end, tuning) {
            Ok(grid) => Some(grid),
            Err(NoGrid::NothingToIndex) => None,
            Err(NoGrid::TooManyEntries) => {
                counts.grids_given_up += 1;
                None
            }
        };
        Self {
            divide_pair,
            flags,
            swallowed: BTreeSet::new(),
            grid,
            max_candidate_share: tuning.max_candidate_share,
            pending: Vec::new(),
            counts,
        }
    }

    /// Visit, for new line `i`, every existing line numbered below the current
    /// line count whose box can meet `i`'s, in ascending order.
    fn scan(&mut self, model: &mut CreasePatternModel, i: usize) {
        self.counts.scans += 1;
        let end = model.line_segments.len();
        let mut searched = IntegerBox::of(&model.line_segments[i]);
        let mut pending = std::mem::take(&mut self.pending);

        if self.search(searched, 0, end, &mut pending) {
            let mut next = 0;
            while let Some(&j) = pending.get(next) {
                next += 1;
                let j = j as usize;
                if !self.visit(model, i, j) {
                    continue;
                }
                let now = IntegerBox::of(&model.line_segments[i]);
                if searched.contains(now) {
                    continue;
                }
                // Lines that miss the old box but meet the new one are still
                // ahead of `j` in the full scan's order: find them first.
                searched = searched.union(now);
                self.counts.widened_searches += 1;
                if !self.search(searched, j + 1, end, &mut pending) {
                    self.counts.full_scans_after_widening += 1;
                    self.scan_every_line(model, i, j + 1, end);
                    break;
                }
                next = 0;
            }
        } else {
            self.counts.full_scans += 1;
            self.scan_every_line(model, i, 0, end);
        }

        pending.clear();
        self.pending = pending;
    }

    /// The full scan: every line in `from..to`, in order.
    fn scan_every_line(
        &mut self,
        model: &mut CreasePatternModel,
        i: usize,
        from: usize,
        to: usize,
    ) {
        for j in from..to {
            self.visit(model, i, j);
        }
    }

    /// Put into `found`, ascending, every line numbered in `from..to` that the
    /// grid holds in a cell `area` touches. `false` when the grid cannot answer
    /// for `area`, or when visiting every line in `from..to` is cheaper.
    fn search(&self, area: IntegerBox, from: usize, to: usize, found: &mut Vec<u32>) -> bool {
        let Some(grid) = &self.grid else {
            return false;
        };
        if !grid.region.contains(area) {
            return false;
        }
        if from >= to {
            found.clear();
            return true;
        }
        // A saturating cast: an infinite share never falls back.
        let limit = (to.saturating_sub(from) as f64 * self.max_candidate_share) as usize;
        if !grid.collect(area, limit, found) {
            return false;
        }
        found.retain(|&line| (from..to).contains(&(line as usize)));
        true
    }

    /// Hand `(i, j)` to the pair function if the full scan would, and keep the
    /// grid true to whatever the division changed. Returns whether it did.
    fn visit(&mut self, model: &mut CreasePatternModel, i: usize, j: usize) -> bool {
        if self.flags[j] != EXISTING || i == j {
            return false;
        }
        let j_before = IntegerBox::of(&model.line_segments[j]);
        // The pair function's own first test, without the call.
        if !IntegerBox::of(&model.line_segments[i]).meets(j_before) {
            return false;
        }

        self.counts.pairs += 1;
        let lines_before = model.line_segments.len();
        let result = (self.divide_pair)(model, i, j, &mut self.swallowed);
        let total = model.line_segments.len();
        self.flags.resize(total, INERT);
        match result {
            Intersection::Intersects1 => {
                self.flags[total - 2] = NEW;
                self.flags[total - 1] = EXISTING;
            }
            Intersection::IntersectsAux2
            | Intersection::IntersectTA211
            | Intersection::IntersectTB221 => {
                self.flags[total - 1] = NEW;
            }
            Intersection::IntersectsAux3
            | Intersection::IntersectTA121
            | Intersection::IntersectTB122
            | Intersection::ParallelS2IncludesS1_363
            | Intersection::ParallelS2IncludesS1_364 => {
                self.flags[total - 1] = EXISTING;
            }
            Intersection::ParallelS1IncludesS2_361 | Intersection::ParallelS1IncludesS2_362 => {
                self.flags[j] = INERT;
                self.flags[total - 1] = NEW;
            }
            Intersection::ParallelS1EndOverlapsS2Start371
            | Intersection::ParallelS1StartOverlapsS2End373
            | Intersection::ParallelS1EndOverlapsS2End372
            | Intersection::ParallelS1StartOverlapsS2Start374 => {
                self.flags[total - 1] = INERT;
            }
            _ => {}
        }

        if self.grid.is_some() {
            for created in lines_before..total {
                if self.flags[created] == EXISTING {
                    self.register(created, IntegerBox::of(&model.line_segments[created]));
                }
            }
            if self.flags[j] == EXISTING {
                let j_after = IntegerBox::of(&model.line_segments[j]);
                if !j_before.contains(j_after) {
                    self.register(j, j_after);
                }
            }
        }
        true
    }

    fn register(&mut self, line: usize, area: IntegerBox) {
        let Some(grid) = &mut self.grid else {
            return;
        };
        if !area.meets(grid.region) {
            return;
        }
        let Ok(line) = u32::try_from(line) else {
            // A line the grid cannot number: from here on every scan is full.
            self.grid = None;
            return;
        };
        if grid.has_room_for(area) {
            grid.insert(line, area);
        } else {
            // Long pieces filling the cells: from here on every scan is full.
            self.grid = None;
            self.counts.grids_given_up += 1;
        }
    }
}

/// Why a division has no grid.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum NoGrid {
    /// No new lines, or more lines than a `u32` numbers.
    NothingToIndex,
    /// The existing lines would fill more cells than the grid keeps.
    TooManyEntries,
}

/// Existing lines bucketed by the cells of a uniform grid their boxes touch.
///
/// Cell coordinates are clamped into the grid, so a box reaching past the
/// region still lands in the border cells, and two boxes that share an integer
/// point always share a cell.
struct CellGrid {
    region: IntegerBox,
    cell_width: i64,
    cell_height: i64,
    columns: i64,
    rows: i64,
    cells: Vec<Vec<u32>>,
    /// Line numbers across all cells, and the lines put in to make them.
    entries: usize,
    lines: usize,
}

impl CellGrid {
    /// A grid over the new lines' boxes (widened by the margin), holding every
    /// existing line whose box meets them.
    fn for_division(
        lines: &[LineSegment],
        original_end: usize,
        added_end: usize,
        tuning: Tuning,
    ) -> Result<Self, NoGrid> {
        if added_end <= original_end || u32::try_from(lines.len()).is_err() {
            return Err(NoGrid::NothingToIndex);
        }
        let region = lines[original_end..added_end]
            .iter()
            .map(IntegerBox::of)
            .reduce(IntegerBox::union)
            .ok_or(NoGrid::NothingToIndex)?
            .widened(tuning.margin.max(0));
        let existing: Vec<(u32, IntegerBox)> = lines[..original_end]
            .iter()
            .enumerate()
            .filter_map(|(line, segment)| {
                let area = IntegerBox::of(segment);
                // `lines.len()` fits a `u32`, checked above.
                area.meets(region).then_some((line as u32, area))
            })
            .collect();

        let target_cells = existing.len().max(MIN_CELLS) as f64 * tuning.cells_per_line;
        let mut grid = Self::empty(region, target_cells);
        // Count before allocating, so a refused grid costs one pass.
        let budget = entry_budget(existing.len());
        let mut entries = 0;
        for &(_, area) in &existing {
            entries += grid.cells_touched(area);
            if entries > budget {
                return Err(NoGrid::TooManyEntries);
            }
        }
        grid.cells = vec![Vec::new(); (grid.columns * grid.rows) as usize];
        for (line, area) in existing {
            grid.insert(line, area);
        }
        Ok(grid)
    }

    /// A grid of about `target_cells` cells over `region`, its cells not yet
    /// allocated.
    fn empty(region: IntegerBox, target_cells: f64) -> Self {
        let shape = GridShape::over(region, target_cells);
        Self {
            region,
            cell_width: shape.cell_width,
            cell_height: shape.cell_height,
            columns: shape.columns,
            rows: shape.rows,
            cells: Vec::new(),
            entries: 0,
            lines: 0,
        }
    }

    #[cfg(test)]
    fn new(region: IntegerBox, target_cells: f64) -> Self {
        let mut grid = Self::empty(region, target_cells);
        grid.cells = vec![Vec::new(); (grid.columns * grid.rows) as usize];
        grid
    }

    /// How many cells `area` touches.
    fn cells_touched(&self, area: IntegerBox) -> usize {
        let (first_column, last_column, first_row, last_row) = self.span(area);
        ((last_column - first_column + 1) * (last_row - first_row + 1)) as usize
    }

    /// Whether one more line, under `area`, keeps the grid within its budget.
    fn has_room_for(&self, area: IntegerBox) -> bool {
        self.entries + self.cells_touched(area) <= entry_budget(self.lines + 1)
    }

    /// The columns and rows of the cells `area` touches, clamped into the grid.
    fn span(&self, area: IntegerBox) -> (i64, i64, i64, i64) {
        let column = |x: i64| {
            (x - self.region.min_x)
                .div_euclid(self.cell_width)
                .clamp(0, self.columns - 1)
        };
        let row = |y: i64| {
            (y - self.region.min_y)
                .div_euclid(self.cell_height)
                .clamp(0, self.rows - 1)
        };
        (
            column(area.min_x),
            column(area.max_x),
            row(area.min_y),
            row(area.max_y),
        )
    }

    fn insert(&mut self, line: u32, area: IntegerBox) {
        let (first_column, last_column, first_row, last_row) = self.span(area);
        for row in first_row..=last_row {
            for column in first_column..=last_column {
                self.cells[(row * self.columns + column) as usize].push(line);
            }
        }
        self.entries += self.cells_touched(area);
        self.lines += 1;
    }

    /// Every line in a cell `area` touches, once each, ascending. `false`, with
    /// `found` incomplete, once more than `limit` entries have been read.
    fn collect(&self, area: IntegerBox, limit: usize, found: &mut Vec<u32>) -> bool {
        found.clear();
        let (first_column, last_column, first_row, last_row) = self.span(area);
        for row in first_row..=last_row {
            for column in first_column..=last_column {
                let cell = &self.cells[(row * self.columns + column) as usize];
                if found.len() + cell.len() > limit {
                    return false;
                }
                found.extend_from_slice(cell);
            }
        }
        found.sort_unstable();
        found.dedup();
        true
    }
}

/// How a grid divides its region: cells of whole integer units, so every
/// integer point falls in exactly one.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
struct GridShape {
    cell_width: i64,
    cell_height: i64,
    columns: i64,
    rows: i64,
}

impl GridShape {
    /// About `target_cells` cells over `region` (at most [`MAX_CELLS`] before
    /// rounding), as square as the region allows.
    fn over(region: IntegerBox, target_cells: f64) -> Self {
        let width = region.max_x - region.min_x + 1;
        let height = region.max_y - region.min_y + 1;
        let target = target_cells.clamp(1.0, MAX_CELLS as f64);
        let most = target as i64;
        let columns = ((target * width as f64 / height as f64).sqrt().round() as i64)
            .clamp(1, width.min(most));
        let rows = ((target / columns as f64).round() as i64).clamp(1, height.min(most));
        let cell_width = ceil_div(width, columns);
        let cell_height = ceil_div(height, rows);
        Self {
            cell_width,
            cell_height,
            columns: ceil_div(width, cell_width),
            rows: ceil_div(height, cell_height),
        }
    }
}

/// The most cell entries a grid holding `lines` lines keeps.
fn entry_budget(lines: usize) -> usize {
    lines
        .max(MIN_CELLS)
        .saturating_mul(MAX_ENTRIES_PER_LINE)
        .min(MAX_ENTRIES)
}

/// `a / b` rounded up, for positive `a` and `b`.
fn ceil_div(a: i64, b: i64) -> i64 {
    (a + b - 1) / b
}
