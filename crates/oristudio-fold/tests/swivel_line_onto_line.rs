//! One line laid onto another (`compound::swivel_on_edge`, "One line onto
//! another"): a swivel named by the line that moves and the line it lands
//! on, its creases meeting where the line halfway between them crosses a
//! folded edge, found by [`State::swivel_sites`].
//!
//! On the house's left slope (the square's top corners folded to its
//! centre), whose swivel at the apex has its crease at 240° and its second
//! at 255°: the flap on top, the square under it. However it is named, it
//! is that one fold, layers and all, as the edge laid onto a line folds it:
//!
//! - a line on the flap, along the swivel crease, onto the centre line: the
//!   flap's strip carries it, the lines meeting at the apex;
//! - the folded edge itself onto the line of the second crease: the square's
//!   wedge carries it, the lines meeting at the apex;
//! - a line on either part laid onto its mirror image: parallel lines, the
//!   crease halfway between them.
//!
//! Each is also folded on the right slope, the left one's mirror image,
//! where the paper lies clockwise of the folded edge's half that opens:
//! a reading must not depend on which way round the paper lies.
//!
//! One line onto itself names nothing, and an edge laid onto a line still
//! refuses lines that meet where the creases do.
//!
//! Asked of stretches of the target, the sites are the ones that lay the
//! line on one of them, their paper overlapping; and asked several ways at
//! once, each way folds as if asked alone.

mod beloch;
mod support;
mod vertex;

use oristudio_fold::{
    CompoundRefused, Direction, Refused, Seed, State, SwivelByEdge, SwivelEdgeOn, SwivelKind,
    SwivelSite, VertexChoices, VertexFolded, VertexOutcome, lands_on,
};
use oristudio_geometry::Line;
use vertex::cases::{self, house, ray, seen_sheet, the_one};
use vertex::picture;

type Point = [f64; 2];

const APEX: Point = [0.5, 1.0];

/// One of the house's two slopes. The right is the left's mirror image
/// (`x ↦ 1 − x`): its paper lies clockwise of the folded edge's half that
/// opens, the left's counter-clockwise. Angles and points are written as
/// on the left slope.
#[derive(Debug, Clone, Copy)]
enum Slope {
    Left,
    Right,
}

const SLOPES: [Slope; 2] = [Slope::Left, Slope::Right];

impl Slope {
    /// The left slope's angle `degrees`, on this slope.
    fn deg(self, degrees: f64) -> f64 {
        match self {
            Slope::Left => degrees,
            Slope::Right => 180.0 - degrees,
        }
    }

    /// The left slope's sheet point `p`, on this slope.
    fn at(self, p: Point) -> Point {
        match self {
            Slope::Left => p,
            Slope::Right => [1.0 - p[0], p[1]],
        }
    }

    /// A sheet point on the slope's folded edge.
    fn fold(self) -> Point {
        self.at([0.25, 0.75])
    }

    /// The point `distance` from the apex at the left slope's `degrees`.
    fn off_apex(self, degrees: f64, distance: f64) -> Point {
        from_apex(self.deg(degrees), distance)
    }
}

fn close(p: Point, q: Point) -> bool {
    (p[0] - q[0]).hypot(p[1] - q[1]) < 1e-9
}

fn x(at: f64) -> Line {
    Line::from_points([at, 0.0], [at, 1.0]).unwrap_or_else(|| panic!("no line"))
}

/// The point `distance` from `p` at `degrees`.
fn along(p: Point, degrees: f64, distance: f64) -> Point {
    let t = degrees.to_radians();
    [p[0] + distance * t.cos(), p[1] + distance * t.sin()]
}

fn from_apex(degrees: f64, distance: f64) -> Point {
    along(APEX, degrees, distance)
}

/// The house with a valley precrease through every layer along the line
/// through `at` at `degrees`, the side toward `toward` folding.
fn creased(at: Point, degrees: f64, toward: Point) -> State {
    let t = degrees.to_radians();
    cases::precrease(
        &house(),
        at,
        [at[0] + t.cos(), at[1] + t.sin()],
        toward,
        Seed::All,
    )
}

/// The slope's swivel as an edge laid onto a line: the square's raw edge
/// on the slope's side onto its mirror image in the swivel crease.
fn edge_onto_line(state: &State, slope: Slope, kind: SwivelKind) -> SwivelByEdge {
    let raw = slope.at([0.0, 0.3]);
    let target = ray(APEX, slope.deg(240.0))
        .reflect_line(&x(raw[0]))
        .unwrap_or_else(|| panic!("no target"));
    SwivelByEdge {
        pivot: state
            .resolve_point(slope.fold())
            .unwrap_or_else(|| panic!("the slope is off the paper")),
        edge: raw,
        target,
        layers: Seed::All,
        ridge: None,
        direction: Direction::Valley,
        fold: Some(slope.fold()),
        kind,
        line_onto_line: false,
    }
}

/// The line through the sheet point `edge` laid onto `target`, valley, at
/// the first site that lands, as the tool offers it.
fn line_onto_line(state: &State, edge: Point, target: Line, kind: SwivelKind) -> SwivelByEdge {
    let op = SwivelByEdge {
        pivot: [0.0, 0.0],
        edge,
        target,
        layers: Seed::All,
        ridge: None,
        direction: Direction::Valley,
        fold: None,
        kind,
        line_onto_line: true,
    };
    let sites = state.swivel_sites(&op, None);
    let at = |fold: Point| SwivelByEdge {
        pivot: state
            .resolve_point(fold)
            .unwrap_or_else(|| panic!("the site is off the paper")),
        fold: Some(fold),
        ..op.clone()
    };
    let site = sites
        .iter()
        .filter(|site| site.compiles[0])
        .find(|site| {
            !cases::every(state.swivel_by_edge(&at(site.fold), &VertexChoices::default()))
                .is_empty()
        })
        .unwrap_or_else(|| panic!("no site for {edge:?} lands: {sites:?}"));
    assert!(close(site.vertex, APEX), "{sites:?}");
    at(site.fold)
}

/// A line laid onto another lands the slope's swivel at the apex, carried
/// by `on`, the line on the target: the edge laid onto a line's fold, every
/// layer where it puts it.
fn assert_slope_swivel(state: &State, slope: Slope, edge: Point, target: Line, on: SwivelEdgeOn) {
    for kind in [SwivelKind::Open, SwivelKind::Inside] {
        let label = format!("{slope:?} {edge:?} {kind:?}");
        let expected = the_one(
            state.swivel_by_edge(
                &edge_onto_line(state, slope, kind),
                &VertexChoices::default(),
            ),
            &format!("{label}: the edge onto a line"),
        );
        let op = line_onto_line(state, edge, target, kind);
        let analysis = state
            .analyse_swivel_by_edge(&op)
            .unwrap_or_else(|e| panic!("{label}: {e} {e:?}"));
        assert!(close(analysis.vertex, APEX), "{label}: {analysis:?}");
        assert_eq!(
            analysis.fold.as_ref().map(|f| f.edge_on),
            Some(on),
            "{label}"
        );
        let folded = the_one(state.swivel_by_edge(&op, &VertexChoices::default()), &label);
        vertex::check(state, &folded);
        assert!(
            picture(&folded.state) == picture(&expected.state),
            "{label}: not the slope's swivel"
        );
        let lands = folded
            .state
            .resolve_point(edge)
            .unwrap_or_else(|| panic!("{label}: the line is off the paper"));
        let d = target.distance_to_point(lands);
        assert!(d < 1e-9, "{label}: the line lands {d} off the target");
    }
}

fn refusal(outcome: Result<VertexOutcome, CompoundRefused>, label: &str) -> Refused {
    match outcome {
        Err(CompoundRefused::Refused(refused)) => refused,
        Err(CompoundRefused::Broken(b)) => panic!("{label}: broken {b}"),
        Ok(_) => panic!("{label}: landed"),
    }
}

/// A line on the flap along the swivel crease, laid onto the centre line,
/// the two meeting where the creases meet. The flap's strip between the swivel crease and the
/// second folds across the second, laying the line on the target.
#[test]
fn a_line_on_the_flap_swivels_onto_the_centre_line() {
    for slope in SLOPES {
        let state = creased(APEX, slope.deg(240.0), slope.off_apex(232.0, 0.3));
        let on_flap = seen_sheet(
            &state,
            slope.off_apex(242.0, 0.2),
            slope.off_apex(240.0, 0.2),
            0,
        );
        assert_slope_swivel(&state, slope, on_flap, x(0.5), SwivelEdgeOn::Strip);
    }
}

/// The folded edge laid onto the line of the second crease: the square's
/// wedge folds across the swivel crease, the lines meeting at the apex.
#[test]
fn the_folded_edge_swivels_onto_the_second_crease_s_line() {
    let state = house();
    for slope in SLOPES {
        assert_slope_swivel(
            &state,
            slope,
            slope.fold(),
            ray(APEX, slope.deg(255.0)),
            SwivelEdgeOn::Wedge,
        );
    }
}

/// A line parallel to the swivel crease, on the square's wedge, laid onto
/// its mirror image: the crease halfway between them is the swivel crease.
#[test]
fn a_line_on_the_wedge_swivels_onto_its_parallel_image() {
    for slope in SLOPES {
        let at = slope.off_apex(232.0, 0.4);
        let state = creased(at, slope.deg(240.0), slope.at([0.0, 0.45]));
        let target = ray(APEX, slope.deg(240.0))
            .reflect_line(&ray(at, slope.deg(240.0)))
            .unwrap_or_else(|| panic!("no target"));
        // Below the flap: the square's own crease.
        let below = along(at, slope.deg(240.0), 0.4);
        let on_square = seen_sheet(&state, along(below, slope.deg(150.0), 0.01), below, 0);
        assert_slope_swivel(&state, slope, on_square, target, SwivelEdgeOn::Wedge);
    }
}

/// A line parallel to the second crease, on the flap's strip, laid onto its
/// mirror image in it.
#[test]
fn a_line_on_the_strip_swivels_onto_its_parallel_image() {
    for slope in SLOPES {
        let at = slope.off_apex(247.5, 0.3);
        let state = creased(at, slope.deg(255.0), slope.at([0.45, 0.55]));
        let target = ray(APEX, slope.deg(255.0))
            .reflect_line(&ray(at, slope.deg(255.0)))
            .unwrap_or_else(|| panic!("no target"));
        let on_flap = seen_sheet(&state, along(at, slope.deg(165.0), 0.01), at, 0);
        assert_slope_swivel(&state, slope, on_flap, target, SwivelEdgeOn::Strip);
    }
}

/// The raw edge an edge laid onto a line moves, named as a line onto a
/// line: the same swivel.
#[test]
fn an_edge_named_as_a_line_swivels_as_the_edge_does() {
    let state = house();
    for slope in SLOPES {
        let raw = slope.at([0.0, 0.3]);
        let target = ray(APEX, slope.deg(240.0))
            .reflect_line(&x(raw[0]))
            .unwrap_or_else(|| panic!("no target"));
        let label = format!("{slope:?}: the raw edge as a line");
        let op = line_onto_line(&state, raw, target, SwivelKind::Open);
        let folded = the_one(state.swivel_by_edge(&op, &VertexChoices::default()), &label);
        let expected = the_one(
            state.swivel_by_edge(
                &edge_onto_line(&state, slope, SwivelKind::Open),
                &VertexChoices::default(),
            ),
            &label,
        );
        assert!(
            picture(&folded.state) == picture(&expected.state),
            "{label}"
        );
    }
}

#[test]
fn one_line_onto_itself_names_no_swivel() {
    let state = creased(APEX, 240.0, from_apex(232.0, 0.3));
    let on_flap = seen_sheet(&state, from_apex(242.0, 0.2), from_apex(240.0, 0.2), 0);
    let op = SwivelByEdge {
        pivot: APEX,
        edge: on_flap,
        target: ray(APEX, 240.0),
        layers: Seed::All,
        ridge: None,
        direction: Direction::Valley,
        fold: Some(Slope::Left.fold()),
        kind: SwivelKind::Open,
        line_onto_line: true,
    };
    assert!(state.swivel_sites(&op, None).is_empty());
    let refused = refusal(
        state.swivel_by_edge(&op, &VertexChoices::default()),
        "onto itself",
    );
    assert_eq!(refused.refusal.code(), "swivel_target_parallel");
}

/// An edge laid onto a line keeps its rules: lines meeting where the creases
/// do are refused, as before.
#[test]
fn an_edge_onto_a_line_still_refuses_lines_meeting_at_the_vertex() {
    let state = house();
    let mut op = line_onto_line(
        &state,
        Slope::Left.fold(),
        ray(APEX, 255.0),
        SwivelKind::Open,
    );
    op.line_onto_line = false;
    let refused = refusal(
        state.swivel_by_edge(&op, &VertexChoices::default()),
        "an edge meeting at the vertex",
    );
    assert_eq!(refused.refusal.code(), "swivel_pivot_on_edge");
}

/// A line laid onto another, found by its sites, is the fold its site
/// names: the stored op replays where the folder saw it.
#[test]
fn every_site_names_its_own_crossing() {
    for slope in SLOPES {
        let state = creased(APEX, slope.deg(240.0), slope.off_apex(232.0, 0.3));
        let on_flap = seen_sheet(
            &state,
            slope.off_apex(242.0, 0.2),
            slope.off_apex(240.0, 0.2),
            0,
        );
        for (direction, way) in [(Direction::Valley, 0), (Direction::Mountain, 1)] {
            let op = SwivelByEdge {
                direction,
                ..line_onto_line(&state, on_flap, x(0.5), SwivelKind::Open)
            };
            for site in state.swivel_sites(&op, None) {
                if !site.compiles[way] {
                    continue;
                }
                let at = SwivelByEdge {
                    pivot: state
                        .resolve_point(site.fold)
                        .unwrap_or_else(|| panic!("off the paper")),
                    fold: Some(site.fold),
                    ..op.clone()
                };
                let analysis = state
                    .analyse_swivel_by_edge(&at)
                    .unwrap_or_else(|e| panic!("{slope:?} {site:?}: {e}"));
                assert!(
                    close(analysis.vertex, site.vertex),
                    "{slope:?} {site:?}: {analysis:?}"
                );
                let _: Vec<VertexFolded> =
                    cases::every(state.swivel_by_edge(&at, &VertexChoices::default()));
            }
        }
    }
}

/// A line lands on a stretch of the target only where their paper overlaps
/// by more than a feature: end to end, apart, beside or across it is not on
/// it.
#[test]
fn a_line_lands_on_a_stretch_only_where_they_overlap() {
    let landed = [[0.5, 1.0], [0.5, 0.4]];
    for (section, on) in [
        ([[0.5, 0.6], [0.5, 0.2]], true),
        ([[0.5, 0.2], [0.5, 0.6]], true),
        ([[0.5, 0.9], [0.5, 0.8]], true),
        ([[0.5, 1.2], [0.5, 0.1]], true),
        ([[0.5, 0.4], [0.5, 0.1]], false),
        ([[0.5, 0.3], [0.5, 0.1]], false),
        ([[0.6, 0.9], [0.6, 0.5]], false),
        ([[0.3, 0.7], [0.7, 0.7]], false),
    ] {
        assert_eq!(lands_on(landed, section), on, "{section:?}");
    }
}

/// The flap's line laid onto the centre line, asked of stretches of it: the
/// sites are the ones it lists anywhere on the line that lay the line on one
/// of them some way, unchanged. Where it lands at the apex, on the centre
/// line, is a stretch the apex's site lays it on; one past where it ends is
/// not.
#[test]
fn sites_asked_of_stretches_lay_the_line_on_one() {
    for slope in SLOPES {
        let state = creased(APEX, slope.deg(240.0), slope.off_apex(232.0, 0.3));
        let on_flap = seen_sheet(
            &state,
            slope.off_apex(242.0, 0.2),
            slope.off_apex(240.0, 0.2),
            0,
        );
        let op = SwivelByEdge {
            pivot: [0.0, 0.0],
            edge: on_flap,
            target: x(0.5),
            layers: Seed::All,
            ridge: None,
            direction: Direction::Valley,
            fold: None,
            kind: SwivelKind::Open,
            line_onto_line: true,
        };
        let anywhere = state.swivel_sites(&op, None);
        let at_apex = |sites: &[SwivelSite]| {
            sites
                .iter()
                .any(|site| site.compiles[0] && close(site.vertex, APEX))
        };
        let apex = anywhere
            .iter()
            .find(|site| site.compiles[0] && close(site.vertex, APEX))
            .unwrap_or_else(|| panic!("{slope:?}: no site at the apex: {anywhere:?}"));
        let [near, far] = apex.landed[0].unwrap_or_else(|| panic!("{slope:?}: {apex:?}"));
        for end in [near, far] {
            assert!(x(0.5).distance_to_point(end) < 1e-9, "{slope:?}: {apex:?}");
        }
        let below = far[1].min(near[1]);
        for (onto, listed) in [
            (vec![[near, far]], true),
            (vec![[[0.5, below - 0.05], [0.5, below - 0.3]]], false),
        ] {
            let sites = state.swivel_sites(&op, Some(&onto));
            let expected: Vec<SwivelSite> = anywhere
                .iter()
                .filter(|site| {
                    site.landed
                        .iter()
                        .flatten()
                        .any(|&l| onto.iter().any(|&section| lands_on(l, section)))
                })
                .cloned()
                .collect();
            assert_eq!(sites, expected, "{slope:?} onto {onto:?}");
            assert_eq!(
                at_apex(&sites),
                listed,
                "{slope:?} onto {onto:?}: {sites:?}"
            );
        }
    }
}

/// Every way at once, a kind and a direction in place of the op's, folds
/// each way as asking it alone does: a line laid onto a line at its site,
/// and an edge laid onto a line, as a step stores them.
#[test]
fn every_way_at_once_folds_each_as_alone() {
    let ways: Vec<(SwivelKind, Direction)> = [SwivelKind::Open, SwivelKind::Inside]
        .into_iter()
        .flat_map(|kind| [Direction::Valley, Direction::Mountain].map(|d| (kind, d)))
        .collect();
    for slope in SLOPES {
        let state = creased(APEX, slope.deg(240.0), slope.off_apex(232.0, 0.3));
        let on_flap = seen_sheet(
            &state,
            slope.off_apex(242.0, 0.2),
            slope.off_apex(240.0, 0.2),
            0,
        );
        let house = house();
        for (label, state, op) in [
            (
                "a line onto a line",
                &state,
                line_onto_line(&state, on_flap, x(0.5), SwivelKind::Open),
            ),
            (
                "an edge onto a line",
                &house,
                edge_onto_line(&house, slope, SwivelKind::Inside),
            ),
        ] {
            let together = state.swivel_by_edge_ways(&op, &ways, &VertexChoices::default());
            assert_eq!(together.len(), ways.len());
            let mut landed = 0;
            for (&(kind, direction), together) in ways.iter().zip(together) {
                let label = format!("{slope:?} {label}, {kind:?} {direction:?}");
                let alone = state.swivel_by_edge(
                    &SwivelByEdge {
                        kind,
                        direction,
                        ..op.clone()
                    },
                    &VertexChoices::default(),
                );
                match (&together, &alone) {
                    (Err(p), Err(q)) => assert_eq!(p, q, "{label}"),
                    (Ok(_), Ok(_)) => {
                        let (p, q) = (cases::every(together), cases::every(alone));
                        assert_eq!(p.len(), q.len(), "{label}");
                        for (p, q) in p.iter().zip(&q) {
                            assert_eq!(p.report, q.report, "{label}");
                            assert!(p.state.parts() == q.state.parts(), "{label}");
                        }
                        landed += 1;
                    }
                    _ => panic!("{label}: {together:?} against {alone:?}"),
                }
            }
            assert!(landed > 0, "{slope:?} {label}: no way lands");
        }
    }
}
