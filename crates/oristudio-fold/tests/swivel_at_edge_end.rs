//! Swivels whose creases meet where a folded edge ends: a roof's slanted
//! edge swivelled at its apex (`compound::swivel_on_edge`, "At the folded
//! edge's end"; `compound::swivel_valley_mountain`, "At a folded edge's end"
//! and "Along one line"). Two roofs: the house — the square's top corners
//! folded to its centre — its apex on the paper's edge, and the waterbomb
//! base, its apex the paper's centre with paper all round it. On each slope
//! of each, open and inside, the edge laid onto a line lands at the apex and
//! passes the full gate, the edge's part past where it meets the target on
//! the target and the rest where it was; the folder's two lines, and one line
//! drawn as both the valley behind and the mountain in front, land the same
//! fold, layers and all. One line read in front or inside names no swivel,
//! and lines meeting a hair from the apex are refused, as before.

mod beloch;
mod support;
mod vertex;

use oristudio_fold::{
    CompoundRefused, Direction, Refused, Seed, State, SwivelByEdge, SwivelKind,
    SwivelValleyMountain, SwivelValleyOn, VertexChoices, VertexFolded, VertexId, VertexOutcome,
};
use oristudio_geometry::Line;
use vertex::cases;

type Point = [f64; 2];

fn close(p: Point, q: Point) -> bool {
    (p[0] - q[0]).hypot(p[1] - q[1]) < 1e-9
}

/// The line through `at` at `degrees` counter-clockwise from the x axis.
fn ray(at: Point, degrees: f64) -> Line {
    let t = degrees.to_radians();
    Line::from_point_direction(at, [t.cos(), t.sin()]).unwrap_or_else(|| panic!("no line"))
}

/// The square's top corners valley folded to its centre: a roof whose apex,
/// the top edge's midpoint, is on the paper's edge.
fn house() -> State {
    let s = cases::valley(&cases::square(), [0.5, 1.0], [0.0, 0.5], [0.0, 1.0]);
    cases::valley(&s, [0.5, 1.0], [1.0, 0.5], [1.0, 1.0])
}

/// The sheet point under the model point `p` on the `n`th layer the viewer
/// sees at the model point `inside` (the first on top).
fn seen_sheet(state: &State, inside: Point, p: Point, n: usize) -> Point {
    let mut stack = state.stack_at(inside).unwrap_or_default();
    if state.view().flipped {
        stack.reverse();
    }
    let face = *stack
        .get(n)
        .unwrap_or_else(|| panic!("no layer {n} at {inside:?}"));
    state.isometry(face).unwrap_or_default().inverse().apply(p)
}

/// One slope of a roof: its folded edge leaves the apex at `h` degrees, and
/// the swivel's crease leaves it `turn` degrees further, into the paper.
/// The swivel folds toward the viewer, so the flap the viewer sees takes
/// the valley and the mountain, and the edge that moves is the raw edge of
/// the layer under it, along `edge_line`.
struct Slope {
    name: &'static str,
    state: State,
    /// In the model frame, and on the sheet.
    apex: Point,
    apex_sheet: Point,
    h: f64,
    turn: f64,
    /// A sheet point on the folded edge.
    fold: Point,
    edge_line: Line,
    /// Sheet points on the edge: past where it meets the target, and short
    /// of it.
    moves: Point,
    stays: Point,
}

impl Slope {
    /// The swivel's crease: the line the edge folds across onto the target.
    fn swivel(&self) -> Line {
        ray(self.apex, self.h + self.turn)
    }

    /// The flap's hinge: the folded edge reflected in the swivel's crease.
    fn hinge(&self) -> Line {
        ray(self.apex, self.h + 2.0 * self.turn)
    }

    fn by_edge(&self, kind: SwivelKind) -> SwivelByEdge {
        let target = self
            .swivel()
            .reflect_line(&self.edge_line)
            .unwrap_or_else(|| panic!("{}: no target", self.name));
        SwivelByEdge {
            pivot: self
                .state
                .resolve_point(self.fold)
                .unwrap_or_else(|| panic!("{}: the fold is off the paper", self.name)),
            edge: self.moves,
            target,
            layers: Seed::All,
            ridge: None,
            direction: Direction::Valley,
            fold: Some(self.fold),
            kind,
        }
    }
}

fn lines(
    valley: Line,
    mountain: Line,
    kind: SwivelKind,
    on: SwivelValleyOn,
) -> SwivelValleyMountain {
    SwivelValleyMountain {
        valley,
        mountain,
        kind,
        valley_on: on,
    }
}

fn slopes() -> Vec<Slope> {
    let x = |at: f64| Line::from_points([at, 0.0], [at, 1.0]).unwrap_or_else(|| panic!("no line"));
    let house = house();
    // Seen from the back as the route leaves it: its point at (½, ½), the
    // slopes running to (0, 1) and (0, 0), the base on x = 0.
    let waterbomb = cases::waterbomb().last().clone();
    let under = |inside: Point, p: Point| seen_sheet(&waterbomb, inside, p, 1);
    vec![
        Slope {
            name: "the house's left slope",
            state: house.clone(),
            apex: [0.5, 1.0],
            apex_sheet: [0.5, 1.0],
            h: 225.0,
            turn: 15.0,
            fold: [0.25, 0.75],
            edge_line: x(0.0),
            moves: [0.0, 0.3],
            stays: [0.0, 0.05],
        },
        Slope {
            name: "the house's right slope",
            state: house,
            apex: [0.5, 1.0],
            apex_sheet: [0.5, 1.0],
            h: 315.0,
            turn: -15.0,
            fold: [0.75, 0.75],
            edge_line: x(1.0),
            moves: [1.0, 0.3],
            stays: [1.0, 0.05],
        },
        Slope {
            name: "the waterbomb's upper slope",
            state: waterbomb.clone(),
            apex: [0.5, 0.5],
            apex_sheet: [0.5, 0.5],
            h: 135.0,
            turn: 15.0,
            fold: [0.25, 0.25],
            edge_line: x(0.0),
            moves: under([0.02, 0.95], [0.0, 0.95]),
            stays: under([0.02, 0.7], [0.0, 0.7]),
        },
        Slope {
            name: "the waterbomb's lower slope",
            state: waterbomb.clone(),
            apex: [0.5, 0.5],
            apex_sheet: [0.5, 0.5],
            h: 225.0,
            turn: -15.0,
            fold: [0.75, 0.25],
            edge_line: x(0.0),
            moves: under([0.02, 0.05], [0.0, 0.05]),
            stays: under([0.02, 0.3], [0.0, 0.3]),
        },
    ]
}

/// The landed state's sheet point where its new creases meet.
fn vertex_sheet(folded: &VertexFolded) -> Point {
    let state = &folded.state;
    let ends: Vec<Point> = folded
        .report
        .fold
        .created
        .iter()
        .filter_map(|&id| state.crease(id))
        .flat_map(|c| c.vertices.map(|v| state.vertices()[v.0 as usize]))
        .collect();
    *ends
        .iter()
        .max_by_key(|p| ends.iter().filter(|q| close(**p, **q)).count())
        .unwrap_or_else(|| panic!("no new creases"))
}

/// What a fold looks like, whatever built it: every sheet vertex with its
/// image, and the layers on a grid of model points, nearest the model
/// frame's top first, each named by its sheet point there.
fn picture(state: &State) -> Vec<[i64; 4]> {
    let r = |x: f64| (x * 1e7).round() as i64;
    let mut out: Vec<[i64; 4]> = state
        .vertices()
        .iter()
        .enumerate()
        .map(|(k, s)| {
            let at = state
                .vertex_image(VertexId(k as u32))
                .unwrap_or_else(|| panic!("no image of {s:?}"));
            [r(s[0]), r(s[1]), r(at[0]), r(at[1])]
        })
        .collect();
    out.sort_unstable();
    out.dedup();
    for i in 0..40 {
        for j in 0..40 {
            let p = [f64::from(i) * 0.025 + 0.0071, f64::from(j) * 0.025 + 0.0043];
            for face in state.stack_at(p).unwrap_or_default() {
                let s = state.isometry(face).unwrap_or_default().inverse().apply(p);
                out.push([r(p[0]), r(p[1]), r(s[0]), r(s[1])]);
            }
        }
    }
    out
}

/// The one fold a swivel lands.
fn the_one(outcome: Result<VertexOutcome, CompoundRefused>, label: &str) -> VertexFolded {
    if let Err(e) = &outcome {
        panic!("{label}: {e} {e:?}");
    }
    let mut every = cases::every(outcome);
    assert_eq!(every.len(), 1, "{label}: one order");
    every.remove(0)
}

fn refusal(outcome: Result<VertexOutcome, CompoundRefused>, label: &str) -> Refused {
    match outcome {
        Err(CompoundRefused::Refused(refused)) => refused,
        Err(CompoundRefused::Broken(b)) => panic!("{label}: broken {b}"),
        Ok(_) => panic!("{label}: landed"),
    }
}

/// The edge laid onto the target with the slope's crease: its vertex the
/// apex, one fold through the full gate, its new creases meeting at the
/// apex, the edge's part past where it meets the target on the target and
/// the rest where it was.
fn by_edge_checked(slope: &Slope, kind: SwivelKind) -> VertexFolded {
    let label = format!("{} {kind:?}", slope.name);
    let parent = &slope.state;
    let op = slope.by_edge(kind);
    let analysis = parent
        .analyse_swivel_by_edge(&op)
        .unwrap_or_else(|e| panic!("{label}: {e} {e:?}"));
    assert!(close(analysis.vertex, slope.apex), "{label}: {analysis:?}");
    let folded = the_one(
        parent.swivel_by_edge(&op, &VertexChoices::default()),
        &label,
    );
    vertex::check(parent, &folded);
    assert!(close(vertex_sheet(&folded), slope.apex_sheet), "{label}");
    let image = |state: &State, p: Point| {
        state
            .resolve_point(p)
            .unwrap_or_else(|| panic!("{label}: no paper at {p:?}"))
    };
    let d = op
        .target
        .distance_to_point(image(&folded.state, slope.moves));
    assert!(d < 1e-9, "{label}: the edge lands {d} off the target");
    assert!(
        close(
            image(&folded.state, slope.stays),
            image(parent, slope.stays)
        ),
        "{label}: the edge short of the target moved"
    );
    folded
}

fn assert_same_fold(slope: &Slope, op: &SwivelValleyMountain, expected: &VertexFolded) {
    let label = format!("{} {op:?}", slope.name);
    let folded = the_one(
        slope
            .state
            .swivel_valley_mountain(op, &VertexChoices::default()),
        &label,
    );
    vertex::check(&slope.state, &folded);
    assert!(
        picture(&folded.state) == picture(&expected.state),
        "{label}: not the edge-onto-line swivel"
    );
}

#[test]
fn the_edge_onto_a_line_swivels_at_a_roof_s_apex() {
    for slope in slopes() {
        for kind in [SwivelKind::Open, SwivelKind::Inside] {
            by_edge_checked(&slope, kind);
        }
    }
}

/// Open, the flap's crease from the apex is the mountain and its hinge the
/// valley; inside, the other way round, read in front or behind alike.
#[test]
fn the_folder_s_two_lines_swivel_at_a_roof_s_apex() {
    for slope in slopes() {
        let open = by_edge_checked(&slope, SwivelKind::Open);
        let op = lines(
            slope.hinge(),
            slope.swivel(),
            SwivelKind::Open,
            SwivelValleyOn::Front,
        );
        assert_same_fold(&slope, &op, &open);
        let inside = by_edge_checked(&slope, SwivelKind::Inside);
        for on in [SwivelValleyOn::Front, SwivelValleyOn::Behind] {
            let op = lines(slope.swivel(), slope.hinge(), SwivelKind::Inside, on);
            assert_same_fold(&slope, &op, &inside);
        }
    }
}

#[test]
fn one_line_drawn_as_the_valley_behind_and_the_mountain_in_front_swivels_at_a_roof_s_apex() {
    for slope in slopes() {
        let open = by_edge_checked(&slope, SwivelKind::Open);
        let op = lines(
            slope.swivel(),
            slope.swivel(),
            SwivelKind::Open,
            SwivelValleyOn::Behind,
        );
        assert_same_fold(&slope, &op, &open);
    }
}

#[test]
fn one_line_read_in_front_or_inside_names_no_swivel() {
    for slope in slopes() {
        for (kind, on) in [
            (SwivelKind::Open, SwivelValleyOn::Front),
            (SwivelKind::Inside, SwivelValleyOn::Front),
            (SwivelKind::Inside, SwivelValleyOn::Behind),
        ] {
            let label = format!("{} {kind:?} {on:?}", slope.name);
            let op = lines(slope.swivel(), slope.swivel(), kind, on);
            let refused = refusal(
                slope
                    .state
                    .swivel_valley_mountain(&op, &VertexChoices::default()),
                &label,
            );
            assert_eq!(refused.refusal.code(), "swivel_line_meeting", "{label}");
        }
    }
}

/// A meeting a hair along the slope from the apex is near the run's end but
/// not at it: refused, as before, however it is named. Laying the edge onto
/// a line, the other bisector crosses the waterbomb's slope, too steeply.
#[test]
fn lines_meeting_a_hair_from_the_apex_are_refused() {
    for slope in slopes() {
        let t = slope.h.to_radians();
        let q = [
            slope.apex[0] + 5e-5 * t.cos(),
            slope.apex[1] + 5e-5 * t.sin(),
        ];
        let op = lines(
            ray(q, slope.h + 2.0 * slope.turn),
            ray(q, slope.h + slope.turn),
            SwivelKind::Open,
            SwivelValleyOn::Front,
        );
        let refused = refusal(
            slope
                .state
                .swivel_valley_mountain(&op, &VertexChoices::default()),
            slope.name,
        );
        assert_eq!(
            refused.refusal.code(),
            "swivel_line_meeting",
            "{}",
            slope.name
        );

        let mut op = slope.by_edge(SwivelKind::Open);
        op.target = ray(q, slope.h + slope.turn)
            .reflect_line(&slope.edge_line)
            .unwrap_or_else(|| panic!("{}: no target", slope.name));
        let refused = refusal(
            slope.state.swivel_by_edge(&op, &VertexChoices::default()),
            slope.name,
        );
        assert!(
            matches!(
                refused.refusal.code(),
                "swivel_misses_fold" | "swivel_fold_wide"
            ),
            "{}: {refused:?}",
            slope.name
        );
    }
}
