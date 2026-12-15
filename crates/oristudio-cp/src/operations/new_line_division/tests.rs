//! The grid-backed division against the full scan it replaced.
//!
//! [`divide_by_scanning_every_line`] is the division as it stood before the
//! grid, kept verbatim as the oracle but for the pair function, which it takes
//! as an argument. Every test here runs both on the same input and requires
//! the same pairs, handed over in the same order (counting only pairs whose
//! boxes meet, the ones that can change anything), and the same model,
//! compared field by field with coordinates compared bit for bit (`Point`
//! equality is `total_cmp`).

use std::collections::BTreeSet;
use std::f64::consts::FRAC_PI_2;

use super::{
    CellGrid, DivisionCounts, EntryLimits, GridShape, IntegerBox, MAX_CELLS, Tuning,
    divide_intersections_fast, divide_new_lines, divide_new_lines_with, remove_lines,
};

const UNLIMITED: EntryLimits = EntryLimits {
    per_line: usize::MAX,
    total: usize::MAX,
};
use crate::geometry::{Intersection, LineColor, LineSegment, Point};
use crate::model::CreasePatternModel;

/// The division before the grid: every new line against every line.
fn divide_by_scanning_every_line(
    model: &mut CreasePatternModel,
    original_end: usize,
    added_end: usize,
    mut divide_pair: impl FnMut(
        &mut CreasePatternModel,
        usize,
        usize,
        &mut BTreeSet<usize>,
    ) -> Intersection,
) {
    let original_end = original_end.min(model.line_segments.len());
    let added_end = added_end.min(model.line_segments.len());
    let mut flags = vec![0u8; model.line_segments.len() + 101];

    for flag in flags.iter_mut().take(original_end) {
        *flag = 1;
    }
    for flag in flags.iter_mut().take(added_end).skip(original_end) {
        *flag = 2;
    }

    let mut to_delete = BTreeSet::new();
    let mut i = original_end;
    while i < model.line_segments.len() {
        if flag_at(&flags, i) == 2 {
            let scan_len = model.line_segments.len();
            for j in 0..scan_len {
                if flag_at(&flags, j) != 1 || i == j {
                    continue;
                }

                let result = divide_pair(model, i, j, &mut to_delete);
                ensure_flags_len(&mut flags, model.line_segments.len());
                let total = model.line_segments.len();

                match result {
                    Intersection::Intersects1 => {
                        flags[total - 2] = 2;
                        flags[total - 1] = 1;
                    }
                    Intersection::IntersectsAux2
                    | Intersection::IntersectTA211
                    | Intersection::IntersectTB221 => {
                        flags[total - 1] = 2;
                    }
                    Intersection::IntersectsAux3
                    | Intersection::IntersectTA121
                    | Intersection::IntersectTB122
                    | Intersection::ParallelS2IncludesS1_363
                    | Intersection::ParallelS2IncludesS1_364 => {
                        flags[total - 1] = 1;
                    }
                    Intersection::ParallelS1IncludesS2_361
                    | Intersection::ParallelS1IncludesS2_362 => {
                        flags[j] = 0;
                        flags[total - 1] = 2;
                    }
                    Intersection::ParallelS1EndOverlapsS2Start371
                    | Intersection::ParallelS1StartOverlapsS2End373
                    | Intersection::ParallelS1EndOverlapsS2End372
                    | Intersection::ParallelS1StartOverlapsS2Start374 => {
                        flags[total - 1] = 0;
                    }
                    _ => {}
                }
            }
        }

        i += 1;
    }

    for index in to_delete.into_iter().rev() {
        if index < model.line_segments.len() {
            model.line_segments.remove(index);
        }
    }
}

fn flag_at(flags: &[u8], index: usize) -> u8 {
    flags.get(index).copied().unwrap_or_default()
}

fn ensure_flags_len(flags: &mut Vec<u8>, len: usize) {
    if flags.len() < len + 101 {
        flags.resize(len + 101, 0);
    }
}

/// Every tuning the tests run: the default, and the extremes that force each
/// path (no margin, one cell, many cells, always or never falling back, a grid
/// built at once, part-way through or never).
const TUNINGS: [(&str, Tuning); 9] = [
    ("default", Tuning::DEFAULT),
    (
        "default, built at once",
        Tuning {
            build_cost: 0.0,
            ..Tuning::DEFAULT
        },
    ),
    (
        "no margin, never falls back",
        Tuning {
            margin: 0,
            cells_per_line: 1.0,
            max_candidate_share: f64::INFINITY,
            build_cost: 0.0,
        },
    ),
    (
        "one cell",
        Tuning {
            margin: 2,
            cells_per_line: 0.0,
            max_candidate_share: f64::INFINITY,
            build_cost: 0.0,
        },
    ),
    (
        "sixteen cells a line",
        Tuning {
            margin: 1,
            cells_per_line: 16.0,
            max_candidate_share: f64::INFINITY,
            build_cost: 0.0,
        },
    ),
    (
        "always falls back",
        Tuning {
            margin: 2,
            cells_per_line: 1.0,
            max_candidate_share: 0.0,
            build_cost: 0.0,
        },
    ),
    (
        "falls back often",
        Tuning {
            margin: 0,
            cells_per_line: 4.0,
            max_candidate_share: 0.02,
            build_cost: 0.0,
        },
    ),
    (
        "built part-way through",
        Tuning {
            margin: 1,
            cells_per_line: 2.0,
            max_candidate_share: f64::INFINITY,
            build_cost: 12.0,
        },
    ),
    (
        "never built",
        Tuning {
            build_cost: f64::INFINITY,
            ..Tuning::DEFAULT
        },
    ),
];

/// [`TUNINGS`]' default with its grid built at once, for tests that check what
/// the grid does with a pattern.
const BUILT_AT_ONCE: usize = 1;

/// `divide_pair`, noting each pair it is handed whose boxes meet.
fn noting_pairs<'a, P>(
    pairs: &'a mut Vec<(usize, usize)>,
    mut divide_pair: P,
) -> impl FnMut(&mut CreasePatternModel, usize, usize, &mut BTreeSet<usize>) -> Intersection + 'a
where
    P: FnMut(&mut CreasePatternModel, usize, usize, &mut BTreeSet<usize>) -> Intersection + 'a,
{
    move |model, i, j, swallowed| {
        let lines = &model.line_segments;
        if IntegerBox::of(&lines[i]).meets(IntegerBox::of(&lines[j])) {
            pairs.push((i, j));
        }
        divide_pair(model, i, j, swallowed)
    }
}

/// Divide `model`'s lines from `original_end` on with the full scan and with
/// every tuning; panic on the first difference in the pairs handed over or in
/// the model. Returns each tuning's counts.
fn check_case<P>(
    case: &str,
    model: &CreasePatternModel,
    original_end: usize,
    divide_pair: P,
) -> [DivisionCounts; TUNINGS.len()]
where
    P: FnMut(&mut CreasePatternModel, usize, usize, &mut BTreeSet<usize>) -> Intersection + Copy,
{
    let added_end = model.line_segments.len();
    let mut expected = model.clone();
    let mut expected_pairs = Vec::new();
    divide_by_scanning_every_line(
        &mut expected,
        original_end,
        added_end,
        noting_pairs(&mut expected_pairs, divide_pair),
    );

    let mut counts = [DivisionCounts::default(); TUNINGS.len()];
    for (slot, (name, tuning)) in counts.iter_mut().zip(TUNINGS) {
        let mut actual = model.clone();
        let mut actual_pairs = Vec::new();
        *slot = divide_new_lines_with(
            &mut actual,
            original_end,
            added_end,
            tuning,
            noting_pairs(&mut actual_pairs, divide_pair),
        );
        if actual_pairs != expected_pairs {
            let first = actual_pairs
                .iter()
                .zip(&expected_pairs)
                .position(|(a, b)| a != b)
                .unwrap_or(actual_pairs.len().min(expected_pairs.len()));
            panic!(
                "{case} ({name}): {} pairs from the grid, {} from the full scan; \
                 pair {first} is {:?} from the grid, {:?} from the full scan",
                actual_pairs.len(),
                expected_pairs.len(),
                actual_pairs.get(first),
                expected_pairs.get(first),
            );
        }
        assert_eq!(slot.pairs, actual_pairs.len(), "{case} ({name})");
        if actual != expected {
            let first = actual
                .line_segments
                .iter()
                .zip(&expected.line_segments)
                .position(|(a, b)| a != b);
            panic!(
                "{case} ({name}): {} lines from the grid, {} from the full scan; \
                 first difference at {first:?}: {:?} vs {:?}",
                actual.line_segments.len(),
                expected.line_segments.len(),
                first.map(|k| &actual.line_segments[k]),
                first.map(|k| &expected.line_segments[k]),
            );
        }
    }
    counts
}

fn add_counts(total: &mut DivisionCounts, more: DivisionCounts) {
    total.scans += more.scans;
    total.full_scans += more.full_scans;
    total.widened_searches += more.widened_searches;
    total.full_scans_after_widening += more.full_scans_after_widening;
    total.grids_given_up += more.grids_given_up;
    total.grids_built_late += more.grids_built_late;
    total.pairs += more.pairs;
}

/// SplitMix64: a fixed sequence on every platform, so a failing case can be
/// replayed from its seed.
struct Rng(u64);

impl Rng {
    fn next(&mut self) -> u64 {
        self.0 = self.0.wrapping_add(0x9E37_79B9_7F4A_7C15);
        let mut z = self.0;
        z = (z ^ (z >> 30)).wrapping_mul(0xBF58_476D_1CE4_E5B9);
        z = (z ^ (z >> 27)).wrapping_mul(0x94D0_49BB_1331_11EB);
        z ^ (z >> 31)
    }

    fn below(&mut self, n: usize) -> usize {
        (self.next() % n as u64) as usize
    }

    fn pick<T: Copy>(&mut self, items: &[T]) -> T {
        items[self.below(items.len())]
    }
}

const COLORS: [LineColor; 9] = [
    LineColor::Black0,
    LineColor::Red1,
    LineColor::Red1,
    LineColor::Blue2,
    LineColor::Blue2,
    LineColor::Cyan3,
    LineColor::Cyan3,
    LineColor::Cyan3,
    LineColor::Green6,
];

/// A coordinate on or a hair off a lattice: crossings land on integers, and
/// rounding moves box edges across them, which is what the grid must survive.
fn coordinate(rng: &mut Rng, cells: usize, pitch: f64) -> f64 {
    let base = rng.below(cells + 1) as f64 * pitch;
    let nudge = rng.pick(&[
        0.0, 0.0, 0.0, 0.0, 1e-12, -1e-12, 1e-9, -1e-9, 1e-6, -1e-6, 0.5, 0.25,
    ]);
    base + nudge
}

/// A segment whose direction is one a crease pattern uses: along an axis, at
/// 45 degrees, at a 2:1 slope, or anywhere.
fn segment(rng: &mut Rng, cells: usize, pitch: f64) -> LineSegment {
    let a = Point::new(coordinate(rng, cells, pitch), coordinate(rng, cells, pitch));
    let reach = (1 + rng.below(cells)) as f64 * pitch;
    let sign = |rng: &mut Rng| if rng.below(2) == 0 { 1.0 } else { -1.0 };
    let b = match rng.below(5) {
        0 => Point::new(a.x + sign(rng) * reach, a.y),
        1 => Point::new(a.x, a.y + sign(rng) * reach),
        2 => Point::new(a.x + sign(rng) * reach, a.y + sign(rng) * reach),
        3 => Point::new(a.x + sign(rng) * reach, a.y + sign(rng) * reach / 2.0),
        _ => Point::new(coordinate(rng, cells, pitch), coordinate(rng, cells, pitch)),
    };
    LineSegment::with_color(a, b, rng.pick(&COLORS))
}

/// A pattern divided the way a drawn one is: each line added on its own and
/// divided against the lines before it, so it meets them only at ends.
fn drawn_pattern(rng: &mut Rng, lines: usize, cells: usize, pitch: f64) -> CreasePatternModel {
    let mut model = CreasePatternModel::default();
    for _ in 0..lines {
        let start = model.line_segments.len();
        model.line_segments.push(segment(rng, cells, pitch));
        divide_by_scanning_every_line(&mut model, start, start + 1, divide_intersections_fast);
    }
    model
}

fn translated(segment: &LineSegment, dx: f64, dy: f64) -> LineSegment {
    segment.with_coordinates(
        Point::new(segment.a.x + dx, segment.a.y + dy),
        Point::new(segment.b.x + dx, segment.b.y + dy),
    )
}

/// A quarter turn about `centre` through `sin` and `cos`, as the transform
/// tools turn lines, rounding included.
fn turned(segment: &LineSegment, centre: Point) -> LineSegment {
    let (sin, cos) = FRAC_PI_2.sin_cos();
    let turn = |p: Point| {
        let (x, y) = (p.x - centre.x, p.y - centre.y);
        Point::new(centre.x + x * cos - y * sin, centre.y + x * sin + y * cos)
    };
    segment.with_coordinates(turn(segment.a), turn(segment.b))
}

/// Some of `existing`'s lines (a run of them, like a sheet, or a scatter).
fn chosen(rng: &mut Rng, existing: &[LineSegment]) -> Vec<LineSegment> {
    if existing.is_empty() {
        return Vec::new();
    }
    let count = 1 + rng.below(existing.len().min(48));
    if rng.below(2) == 0 {
        let start = rng.below(existing.len() - count + 1);
        existing[start..start + count].to_vec()
    } else {
        (0..count)
            .map(|_| existing[rng.below(existing.len())].clone())
            .collect()
    }
}

/// New lines the way the editor adds them: copies moved by an offset, turned
/// copies, freshly drawn lines, or lines across the whole pattern.
fn new_lines(
    rng: &mut Rng,
    existing: &[LineSegment],
    cells: usize,
    pitch: f64,
) -> Vec<LineSegment> {
    let span = cells as f64 * pitch;
    match rng.below(6) {
        0 | 1 => {
            let (dx, dy) = rng.pick(&[
                (0.0, 0.0),
                (pitch, 0.0),
                (0.0, -pitch),
                (pitch / 2.0, pitch / 4.0),
                (13.0, 7.0),
                (1e-9, 0.0),
                (span / 2.0, 0.0),
                (span * 2.0, span),
            ]);
            chosen(rng, existing)
                .iter()
                .map(|s| translated(s, dx, dy))
                .collect()
        }
        2 => {
            let centre = Point::new(coordinate(rng, cells, pitch), coordinate(rng, cells, pitch));
            chosen(rng, existing)
                .iter()
                .map(|s| turned(s, centre))
                .collect()
        }
        3 => (0..1 + rng.below(4))
            .map(|_| {
                let y = coordinate(rng, cells, pitch);
                let color = rng.pick(&COLORS);
                match rng.below(3) {
                    0 => LineSegment::with_color(
                        Point::new(-pitch, y),
                        Point::new(span + pitch, y),
                        color,
                    ),
                    1 => LineSegment::with_color(
                        Point::new(-pitch, -pitch),
                        Point::new(span + pitch, span + pitch),
                        color,
                    ),
                    _ => LineSegment::with_color(
                        Point::new(y, -pitch),
                        Point::new(y, span + pitch),
                        color,
                    ),
                }
            })
            .collect(),
        _ => (0..1 + rng.below(12))
            .map(|_| segment(rng, cells, pitch))
            .collect(),
    }
}

#[test]
fn generated_patterns_divide_as_the_full_scan_does() {
    let mut totals = [DivisionCounts::default(); TUNINGS.len()];
    for seed in 0..160u64 {
        let mut rng = Rng(seed);
        let cells = rng.pick(&[3, 6, 12, 24]);
        let pitch = rng.pick(&[1.0, 2.5, 10.0, 0.75]);
        let lines = 8 + rng.below(56);
        let mut model = drawn_pattern(&mut rng, lines, cells, pitch);
        for batch in 0..3 {
            let original_end = model.line_segments.len();
            let added = new_lines(&mut rng, &model.line_segments, cells, pitch);
            model.line_segments.extend(added);
            let counts = check_case(
                &format!("seed {seed}, batch {batch}"),
                &model,
                original_end,
                divide_intersections_fast,
            );
            for (total, more) in totals.iter_mut().zip(counts) {
                add_counts(total, more);
            }
            let added_end = model.line_segments.len();
            divide_by_scanning_every_line(
                &mut model,
                original_end,
                added_end,
                divide_intersections_fast,
            );
        }
    }

    // The cases must reach every path, or they prove less than they claim.
    let sum = |pick: fn(&DivisionCounts) -> usize| totals.iter().map(pick).sum::<usize>();
    assert!(totals[0].pairs > 1_000, "{totals:?}");
    assert!(sum(|c| c.full_scans) > 0, "{totals:?}");
    assert!(sum(|c| c.widened_searches) > 0, "{totals:?}");
    assert!(sum(|c| c.full_scans_after_widening) > 0, "{totals:?}");
    assert!(sum(|c| c.grids_built_late) > 20, "{totals:?}");
    for (counts, (name, _)) in totals.iter().zip(TUNINGS) {
        assert!(
            counts.scans > counts.full_scans
                || ["always falls back", "never built"].contains(&name),
            "{name}: {counts:?}"
        );
    }
}

/// A stand-in for the pair function that does, at random, everything the grid
/// must keep up with, far more often than real patterns do: grows either line's
/// box, possibly past the grid, appends lines near the pair or far from it with
/// every flag, swallows a line, retires one. Its choices depend only on the
/// seed, the pair and the line count, so two runs handed the same pairs in the
/// same order make the same changes.
fn hostile_pair(
    seed: u64,
    model: &mut CreasePatternModel,
    i: usize,
    j: usize,
    swallowed: &mut BTreeSet<usize>,
) -> Intersection {
    let lines = &model.line_segments;
    if i == j || !IntegerBox::of(&lines[i]).meets(IntegerBox::of(&lines[j])) {
        return Intersection::NoIntersection0;
    }
    let mut rng = Rng(seed ^ ((i as u64) << 42) ^ ((j as u64) << 21) ^ lines.len() as u64);
    rng.next();
    let (si, sj) = (lines[i].clone(), lines[j].clone());
    let stretched = |rng: &mut Rng, s: &LineSegment| {
        let reach = rng.pick(&[0.5, 1.0, 2.5, 7.0, 40.0]);
        let (dx, dy) = rng.pick(&[
            (1.0, 0.0),
            (-1.0, 0.0),
            (0.0, 1.0),
            (0.0, -1.0),
            (0.7, -0.7),
        ]);
        s.with_b(Point::new(s.b.x + dx * reach, s.b.y + dy * reach))
    };
    let elsewhere = |rng: &mut Rng, s: &LineSegment| {
        let (dx, dy) = rng.pick(&[
            (0.0, 0.0),
            (0.5, 0.0),
            (1.0, -1.0),
            (3.0, 2.0),
            (60.0, 0.0),
            (-500.0, 9.0),
        ]);
        translated(s, dx, dy)
    };
    // A cap on growth: appended new lines are scanned in turn.
    let room = model.line_segments.len() < 600;
    match rng.below(12) {
        0..=3 => Intersection::NoIntersection0,
        4 => {
            let grown = stretched(&mut rng, &sj);
            model.line_segments[j] = grown;
            Intersection::NoIntersection0
        }
        5 => {
            let grown = stretched(&mut rng, &si);
            model.line_segments[i] = grown;
            Intersection::NoIntersection0
        }
        6 if room => {
            let (a, b) = (elsewhere(&mut rng, &si), elsewhere(&mut rng, &sj));
            model.line_segments.push(a);
            model.line_segments.push(b);
            Intersection::Intersects1
        }
        7 if room => {
            let piece = elsewhere(&mut rng, &si);
            model.line_segments.push(piece);
            rng.pick(&[
                Intersection::IntersectsAux2,
                Intersection::IntersectTA211,
                Intersection::IntersectTB221,
            ])
        }
        8 if room => {
            let moved = elsewhere(&mut rng, &sj);
            let piece = stretched(&mut rng, &moved);
            model.line_segments.push(piece);
            rng.pick(&[
                Intersection::IntersectsAux3,
                Intersection::IntersectTA121,
                Intersection::IntersectTB122,
                Intersection::ParallelS2IncludesS1_363,
                Intersection::ParallelS2IncludesS1_364,
            ])
        }
        9 if room => {
            let piece = elsewhere(&mut rng, &si);
            model.line_segments.push(piece);
            rng.pick(&[
                Intersection::ParallelS1IncludesS2_361,
                Intersection::ParallelS1IncludesS2_362,
            ])
        }
        10 if room => {
            let piece = elsewhere(&mut rng, &sj);
            model.line_segments.push(piece);
            Intersection::ParallelS1EndOverlapsS2Start371
        }
        _ => {
            swallowed.insert(j);
            Intersection::ParallelEqual31
        }
    }
}

#[test]
fn a_hostile_pair_function_is_handed_the_pairs_the_full_scan_hands_it() {
    let mut totals = [DivisionCounts::default(); TUNINGS.len()];
    for seed in 0..120u64 {
        let mut rng = Rng(seed.wrapping_mul(31) + 5);
        let cells = rng.pick(&[4, 10, 30]);
        let mut model = CreasePatternModel::default();
        for _ in 0..20 + rng.below(60) {
            model.line_segments.push(segment(&mut rng, cells, 1.0));
        }
        let original_end = model.line_segments.len();
        let added = new_lines(&mut rng, &model.line_segments, cells, 1.0);
        model.line_segments.extend(added);
        let counts = check_case(
            &format!("hostile seed {seed}"),
            &model,
            original_end,
            move |model: &mut CreasePatternModel, i, j, swallowed: &mut BTreeSet<usize>| {
                hostile_pair(seed, model, i, j, swallowed)
            },
        );
        for (total, more) in totals.iter_mut().zip(counts) {
            add_counts(total, more);
        }
    }

    let sum = |pick: fn(&DivisionCounts) -> usize| totals.iter().map(pick).sum::<usize>();
    assert!(sum(|c| c.widened_searches) > 100, "{totals:?}");
    assert!(sum(|c| c.full_scans_after_widening) > 10, "{totals:?}");
    assert!(sum(|c| c.full_scans) > 100, "{totals:?}");
    assert!(sum(|c| c.grids_built_late) > 10, "{totals:?}");
}

/// Copies the way the editor makes them, on a pattern big enough for the grid
/// to matter: the grid must answer nearly every scan, not just get them right.
#[test]
fn copies_onto_a_dense_pattern_take_the_grid() {
    let mut rng = Rng(41);
    let model = drawn_pattern(&mut rng, 500, 40, 1.0);
    let lines = &model.line_segments;
    let cluster: Vec<LineSegment> = lines
        .iter()
        .filter(|s| s.a.x < 12.0 && s.a.y < 12.0)
        .cloned()
        .collect();
    assert!(cluster.len() > 30, "{} lines", cluster.len());

    for (label, dx, dy) in [
        ("into empty space", 100.0, 0.0),
        ("onto the pattern", 13.0, 7.0),
    ] {
        let mut copy = model.clone();
        copy.line_segments
            .extend(cluster.iter().map(|s| translated(s, dx, dy)));
        let counts = check_case(label, &copy, lines.len(), divide_intersections_fast);
        let default = counts[0];
        assert!(default.scans >= cluster.len(), "{label}: {default:?}");
        assert!(
            default.full_scans * 20 <= default.scans,
            "{label}: {default:?}"
        );
        assert_eq!(default.grids_given_up, 0, "{label}: {default:?}");
    }
}

/// Long lines that never split each other (parallel diagonals) fill every
/// cell they cross; a grid of them is refused, and every scan is full. Two new
/// lines at opposite corners are not worth a grid over the whole pattern
/// anyway: by default none is built.
#[test]
fn a_grid_of_long_lines_is_refused() {
    let mut model = CreasePatternModel::default();
    let at = |ax, ay, bx, by, color| {
        LineSegment::with_color(Point::new(ax, ay), Point::new(bx, by), color)
    };
    for k in 0..400 {
        let k = f64::from(k);
        model
            .line_segments
            .push(at(k * 0.25, 0.0, k * 0.25 + 1.0, 0.5, LineColor::Red1));
    }
    for k in 0..300 {
        let k = f64::from(k) * 0.5;
        model
            .line_segments
            .push(at(-150.0 + k, 0.0, k, 150.0, LineColor::Blue2));
    }
    let original_end = model.line_segments.len();
    model
        .line_segments
        .push(at(-150.0, 0.2, -149.0, 0.2, LineColor::Red1));
    model
        .line_segments
        .push(at(149.0, 150.0, 150.0, 149.0, LineColor::Red1));
    let counts = check_case(
        "long diagonals",
        &model,
        original_end,
        divide_intersections_fast,
    );
    let at_once = counts[BUILT_AT_ONCE];
    assert_eq!(at_once.grids_given_up, 1, "{at_once:?}");
    assert_eq!(at_once.full_scans, at_once.scans, "{at_once:?}");
    let default = counts[0];
    assert_eq!(
        default.grids_given_up + default.grids_built_late,
        0,
        "{default:?}"
    );
    assert_eq!(default.full_scans, default.scans, "{default:?}");
}

/// A pair function whose every division leaves a long existing piece across
/// the whole region: the grid fills up mid-division, is dropped, and the scans
/// after it are full.
fn long_pieces_pair(
    model: &mut CreasePatternModel,
    i: usize,
    j: usize,
    _swallowed: &mut BTreeSet<usize>,
) -> Intersection {
    let lines = &model.line_segments;
    if i == j || !IntegerBox::of(&lines[i]).meets(IntegerBox::of(&lines[j])) {
        return Intersection::NoIntersection0;
    }
    let piece = lines[j].with_coordinates(Point::new(-1.0, -1.0), Point::new(60.0, 60.0));
    model.line_segments.push(piece);
    Intersection::IntersectsAux3
}

#[test]
fn a_grid_filled_by_long_pieces_is_dropped() {
    let mut rng = Rng(23);
    let mut model = drawn_pattern(&mut rng, 120, 30, 2.0);
    let original_end = model.line_segments.len();
    let added = new_lines(&mut rng, &model.line_segments, 30, 2.0);
    model.line_segments.extend(added);
    model.line_segments.extend((0..6).map(|k| {
        let k = f64::from(k) * 9.0;
        LineSegment::with_color(
            Point::new(k, 0.0),
            Point::new(k + 2.0, 2.0),
            LineColor::Red1,
        )
    }));
    let counts = check_case("long pieces", &model, original_end, long_pieces_pair);
    let at_once = counts[BUILT_AT_ONCE];
    assert_eq!(at_once.grids_given_up, 1, "{at_once:?}");
    assert!(at_once.full_scans > 0, "{at_once:?}");
}

fn fixture(name: &str) -> CreasePatternModel {
    let path = format!("{}/../../tests/fixtures/{name}", env!("CARGO_MANIFEST_DIR"));
    let text = std::fs::read_to_string(&path).unwrap_or_else(|error| panic!("{path}: {error}"));
    crate::io::cp::import_cp_str(&text).unwrap_or_else(|error| panic!("{path}: {error}"))
}

#[test]
fn fixtures_copied_moved_and_drawn_on_divide_as_the_full_scan_does() {
    let mut empty_space_copies = 0;
    for name in [
        "oriedita/solution_sample_1.cp",
        "oriedita/solution_sample_1_black_valley.cp",
        "oristudio-cp/pleated-strip.cp",
    ] {
        let base = fixture(name);
        let lines = &base.line_segments;
        let (mut min, mut max) = (
            Point::new(f64::MAX, f64::MAX),
            Point::new(f64::MIN, f64::MIN),
        );
        for s in lines {
            for p in [s.a, s.b] {
                min = Point::new(min.x.min(p.x), min.y.min(p.y));
                max = Point::new(max.x.max(p.x), max.y.max(p.y));
            }
        }
        let width = max.x - min.x;
        let centre = Point::new((min.x + max.x) / 2.0, (min.y + max.y) / 2.0);

        let mut batches: Vec<(String, Vec<LineSegment>)> = Vec::new();
        for (dx, dy) in [
            (0.0, 0.0),
            (width / 8.0, 0.0),
            (width / 2.0, width / 4.0),
            (13.0, 7.0),
            (1e-9, 0.0),
            (width * 2.0, 0.0),
        ] {
            batches.push((
                format!("copied by ({dx}, {dy})"),
                lines.iter().map(|s| translated(s, dx, dy)).collect(),
            ));
        }
        batches.push((
            "turned a quarter about its centre".into(),
            lines.iter().map(|s| turned(s, centre)).collect(),
        ));
        batches.push((
            "crossed by lines".into(),
            vec![
                LineSegment::with_color(min, max, LineColor::Red1),
                LineSegment::with_color(
                    Point::new(min.x - 1.0, centre.y + 0.37),
                    Point::new(max.x + 1.0, centre.y + 0.37),
                    LineColor::Cyan3,
                ),
                LineSegment::with_color(
                    Point::new(centre.x, min.y),
                    Point::new(centre.x, max.y),
                    LineColor::Blue2,
                ),
            ],
        ));

        for (label, added) in batches {
            // A copy keeps the originals; a move takes them away first.
            let mut copy = base.clone();
            copy.line_segments.extend(added.iter().cloned());
            let counts = check_case(
                &format!("{name} {label}"),
                &copy,
                lines.len(),
                divide_intersections_fast,
            );
            if label.starts_with(&format!("copied by ({}", width * 2.0)) {
                // Into empty space the grid answers every scan: a regression
                // that quietly scanned everything would still be exact.
                assert_eq!(counts[0].full_scans, 0, "{name} {label}: {:?}", counts[0]);
                assert!(counts[0].scans > 0);
                empty_space_copies += 1;
            }

            let mut moved = CreasePatternModel {
                line_segments: added,
                ..base.clone()
            };
            let half = lines.len() / 2;
            moved
                .line_segments
                .splice(0..0, lines[..half].iter().cloned());
            check_case(
                &format!("{name} {label}, half moved"),
                &moved,
                half,
                divide_intersections_fast,
            );
        }
    }
    assert_eq!(empty_space_copies, 3);
}

#[test]
fn degenerate_ranges_and_coordinates_divide_as_the_full_scan_does() {
    let mut rng = Rng(7);
    let mut model = drawn_pattern(&mut rng, 40, 8, 1.0);
    let len = model.line_segments.len();

    // No new lines, a range past the end, a backwards range, new lines only.
    for (original_end, added_end) in [(len, len), (len + 5, len + 9), (len, len - 3), (0, len)] {
        let mut expected = model.clone();
        divide_by_scanning_every_line(
            &mut expected,
            original_end,
            added_end,
            divide_intersections_fast,
        );
        let mut actual = model.clone();
        divide_new_lines(&mut actual, original_end, added_end, Tuning::DEFAULT);
        assert_eq!(actual, expected, "range {original_end}..{added_end}");
    }

    // Coordinates the box test reads as zero (NaN) or as the edge of `i32`.
    for weird in [f64::NAN, f64::INFINITY, f64::NEG_INFINITY, 3.0e12, -3.0e12] {
        let original_end = model.line_segments.len();
        model.line_segments.push(LineSegment::with_color(
            Point::new(weird, 2.0),
            Point::new(4.0, 2.0),
            LineColor::Red1,
        ));
        model.line_segments.push(LineSegment::with_color(
            Point::new(1.5, -1.0),
            Point::new(1.5, weird),
            LineColor::Cyan3,
        ));
        check_case(
            &format!("a line reaching {weird}"),
            &model,
            original_end,
            divide_intersections_fast,
        );
        let added_end = model.line_segments.len();
        divide_by_scanning_every_line(
            &mut model,
            original_end,
            added_end,
            divide_intersections_fast,
        );
    }
}

/// Boxes that meet only at a corner, or only along an edge, sit on cell
/// borders for some grid sizes: they must still be found.
#[test]
fn boxes_that_touch_at_a_corner_or_an_edge_are_visited() {
    let mut model = CreasePatternModel::default();
    let at = |ax, ay, bx, by, color| {
        LineSegment::with_color(Point::new(ax, ay), Point::new(bx, by), color)
    };
    for k in 0..12 {
        let k = f64::from(k);
        model
            .line_segments
            .push(at(k, 0.0, k + 1.0, 1.0, LineColor::Red1));
        model
            .line_segments
            .push(at(k + 1.0, 0.0, k + 1.0, 3.0, LineColor::Blue2));
        model
            .line_segments
            .push(at(0.0, k + 0.5, 12.0, k + 0.5, LineColor::Cyan3));
    }
    let original_end = model.line_segments.len();
    model
        .line_segments
        .push(at(1.0, 1.0, 4.0, 4.0, LineColor::Red1));
    model
        .line_segments
        .push(at(6.0, -2.0, 6.0, 0.0, LineColor::Blue2));
    model
        .line_segments
        .push(at(-3.0, 0.5, 0.0, 0.5, LineColor::Cyan3));
    model
        .line_segments
        .push(at(12.0, 1.0, 12.0, 13.0, LineColor::Black0));
    let counts = check_case(
        "touching boxes",
        &model,
        original_end,
        divide_intersections_fast,
    );
    assert!(counts[0].pairs > 0);
}

#[test]
fn the_grid_finds_every_box_an_area_meets() {
    let mut rng = Rng(11);
    for _ in 0..200 {
        let span = rng.pick(&[4i64, 30, 500, 1 << 31]);
        let corner = |rng: &mut Rng| -(span / 2) + rng.below(span as usize) as i64;
        let area = |rng: &mut Rng| {
            let (x0, y0) = (corner(rng), corner(rng));
            let w = rng.below(1 + span as usize / 3) as i64;
            let h = rng.below(1 + span as usize / 3) as i64;
            IntegerBox {
                min_x: x0,
                min_y: y0,
                max_x: x0 + w,
                max_y: y0 + h,
            }
        };
        let region = area(&mut rng);
        let boxes: Vec<IntegerBox> = (0..60).map(|_| area(&mut rng)).collect();
        // Half built in, half registered afterwards, as a division does.
        let members: Vec<u32> = (0..30).collect();
        let target = rng.pick(&[1.0, 7.0, 64.0, 5_000.0]);
        let area_of = |line: u32| boxes[line as usize];
        let Some(mut grid) = CellGrid::build(region, target, &members, area_of, UNLIMITED) else {
            panic!("an unlimited budget refused a grid");
        };
        for (line, b) in (30u32..).zip(&boxes[30..]) {
            let span = grid.layout.span(*b);
            assert!(
                grid.register(line, span),
                "an unlimited budget refused a line"
            );
        }
        for _ in 0..40 {
            let query = area(&mut rng);
            let mut found = Vec::new();
            assert!(grid.collect(query, usize::MAX, &mut found));
            assert!(
                found.windows(2).all(|w| w[0] < w[1]),
                "ascending and once each"
            );
            for (line, b) in boxes.iter().enumerate() {
                if b.meets(query) {
                    assert!(
                        found.contains(&(line as u32)),
                        "{b:?} meets {query:?} in {region:?}"
                    );
                }
            }
        }
    }
}

#[test]
fn every_grid_shape_stays_near_its_target() {
    let full = i64::from(i32::MAX) - i64::from(i32::MIN);
    for (width, height) in [
        (1, 1),
        (5, 5),
        (400, 400),
        (full, 5),
        (5, full),
        (full, full),
        (3, 9000),
    ] {
        let region = IntegerBox {
            min_x: -7,
            min_y: 3,
            max_x: width - 8,
            max_y: height + 2,
        };
        for target in [0.0, 1.0, 64.0, 5_000.0, 1e12] {
            let shape = GridShape::over(region, target);
            let cells = shape.columns * shape.rows;
            let bound = target.clamp(1.0, MAX_CELLS as f64) * 1.5 + 1.0;
            assert!(
                (cells as f64) <= bound,
                "{width}x{height} at {target}: {shape:?}"
            );
            assert!(shape.columns * shape.cell_width >= width, "{shape:?}");
            assert!(shape.rows * shape.cell_height >= height, "{shape:?}");
        }
    }
}

#[test]
fn removing_a_set_of_lines_in_one_pass_matches_removing_them_highest_first() {
    let mut rng = Rng(3);
    for _ in 0..100 {
        let lines: Vec<LineSegment> = (0..rng.below(40))
            .map(|k| LineSegment::new(Point::new(k as f64, 0.0), Point::new(k as f64, 1.0)))
            .collect();
        let doomed: BTreeSet<usize> = (0..rng.below(20))
            .map(|_| rng.below(lines.len() + 5))
            .collect();
        let mut expected = lines.clone();
        for &index in doomed.iter().rev() {
            if index < expected.len() {
                expected.remove(index);
            }
        }
        let mut actual = lines;
        remove_lines(&mut actual, &doomed);
        assert_eq!(actual, expected);
    }
}
