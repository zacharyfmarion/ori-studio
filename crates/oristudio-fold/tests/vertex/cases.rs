//! The vertex spike's named states (research `r2-spike-squash-petal-rabbit`,
//! `build.mjs` and `cases.mjs`), folded through the engine: the squash
//! routes to the preliminary and waterbomb bases, the petal folds to the
//! bird base, and the rabbit ears and swivel vertices of its case 3.
//! Self-contained, so `crates/oracle-tests` checks the same states (through
//! `#[path]`).
//!
//! The spike's points are model-frame points of its states. Its turn-over
//! composed into the geometry; here it turns the view, so the layer a step
//! names is the one the viewer sees on top ([`seen_top`]).

#![allow(dead_code)]

use oristudio_fold::{
    CompoundRefused, Direction, PetalFold, PetalHinge, PlainFold, RabbitEar, Seed, Sheet, Side,
    Squash, StartSide, State, Swivel, VertexChoices, VertexFolded, VertexOutcome,
};
use oristudio_geometry::Line;

pub type Point = [f64; 2];

pub fn square() -> State {
    State::flat(Sheet::square(), StartSide::Front).unwrap_or_else(|e| panic!("{e}"))
}

/// The point mirrored in x ↦ 1 − x when `mirror`.
pub fn m(mirror: bool, p: Point) -> Point {
    if mirror { [1.0 - p[0], p[1]] } else { p }
}

fn line(p: Point, q: Point) -> Line {
    Line::from_points(p, q).unwrap_or_else(|| panic!("{p:?} = {q:?}"))
}

fn side(line: &Line, p: Point) -> Side {
    Side::of_point(line, p).unwrap_or_else(|| panic!("{p:?} is on the line"))
}

/// A valley through every layer on `toward`'s side of `p q`.
pub fn valley(state: &State, p: Point, q: Point, toward: Point) -> State {
    let l = line(p, q);
    state
        .fold(&PlainFold::new(l, side(&l, toward), Direction::Valley))
        .unwrap_or_else(|e| panic!("{e}"))
        .state
}

/// A valley precrease along `p q`, `toward`'s side moving, with `seed`.
pub fn precrease(state: &State, p: Point, q: Point, toward: Point, seed: Seed) -> State {
    let l = line(p, q);
    state
        .precrease(&PlainFold::new(l, side(&l, toward), Direction::Valley).with_seed(seed))
        .unwrap_or_else(|e| panic!("{e}"))
        .state
}

/// The sheet point under the model point `p` on the layer the viewer sees
/// on top there.
pub fn seen_top(state: &State, p: Point) -> Point {
    let mut stack = state.stack_at(p).unwrap_or_default();
    if state.view().flipped {
        stack.reverse();
    }
    let top = *stack.first().unwrap_or_else(|| panic!("nothing at {p:?}"));
    state.isometry(top).unwrap_or_default().inverse().apply(p)
}

/// The same on the layer seen at the bottom.
pub fn seen_bottom(state: &State, p: Point) -> Point {
    let mut stack = state.stack_at(p).unwrap_or_default();
    if !state.view().flipped {
        stack.reverse();
    }
    let bottom = *stack.first().unwrap_or_else(|| panic!("nothing at {p:?}"));
    state
        .isometry(bottom)
        .unwrap_or_default()
        .inverse()
        .apply(p)
}

/// A vertex fold that must land as it is.
pub fn landed(outcome: Result<VertexOutcome, CompoundRefused>) -> VertexFolded {
    match outcome {
        Ok(VertexOutcome::Landed(folded)) => *folded,
        Ok(VertexOutcome::ChooseOrder(choice)) => {
            panic!("choose an order of {:?}", choice.count())
        }
        Err(e) => panic!("{e} {e:?}"),
    }
}

/// Every state a vertex fold can land: the one, or each order offered.
pub fn every(outcome: Result<VertexOutcome, CompoundRefused>) -> Vec<VertexFolded> {
    match outcome {
        Ok(VertexOutcome::Landed(folded)) => vec![*folded],
        Ok(VertexOutcome::ChooseOrder(choice)) => {
            let mut picks: Vec<Vec<usize>> = vec![Vec::new()];
            for component in choice.completions().components() {
                picks = picks
                    .into_iter()
                    .flat_map(|p| {
                        (0..component.orders.len()).map(move |k| {
                            let mut q = p.clone();
                            q.push(k);
                            q
                        })
                    })
                    .collect();
            }
            picks
                .iter()
                .map(|pick| choice.pick(pick).unwrap_or_else(|e| panic!("{e}")))
                .collect()
        }
        Err(_) => Vec::new(),
    }
}

/// A valley squash of the flap the viewer sees on top at the model point
/// `p`, symmetric or with the spine landing toward `target`.
pub fn squash_op(state: &State, p: Point, target: Option<Point>) -> Squash {
    Squash {
        flap: seen_top(state, p),
        target,
        direction: Direction::Valley,
        hinge: None,
        opening: None,
    }
}

pub fn squash(state: &State, p: Point) -> VertexFolded {
    landed(state.squash(&squash_op(state, p, None), &VertexChoices::default()))
}

/// Where [`two_ply_walls`]' lift meets the diagonal edge, and the right edge.
pub const PLY_WALLS_LIFT: [Point; 2] = [[0.8, 0.8], [1.0, 0.4]];

/// The square folded on its anti-diagonal, then on its diagonal, the far
/// half over: a four-layer triangle whose diagonal edge holds two nested
/// wraps, each one diagonal's halves. Its corner beyond the lift line
/// ([`PLY_WALLS_LIFT`]) is lifted over it, all four layers: a flap whose
/// walls are two plies each, joined on its spine (the lifted diagonal) and
/// its hinge (the lift) alone, its top two plies on no common crease —
/// their anti-diagonal edge stays behind. A synthetic stand-in for a
/// model's lifted centre flap.
pub fn two_ply_walls() -> State {
    let [e1, e2] = PLY_WALLS_LIFT;
    let s = valley(&square(), [1.0, 0.0], [0.0, 1.0], [0.2, 0.2]);
    let s = valley(&s, [0.0, 0.0], [1.0, 1.0], [0.6, 0.9]);
    valley(&s, e1, e2, [0.95, 0.95])
}

/// The valley squash of [`two_ply_walls`]' lifted flap, opening where asked
/// (none: between its walls).
pub fn two_ply_squash(state: &State, opening: Option<usize>) -> Squash {
    Squash {
        opening,
        ..squash_op(state, [0.85, 0.65], None)
    }
}

/// The diagonal route's start (`build.mjs` `smallTriangle`): the square
/// folded on bd onto a, then on ac: a four-layer triangle.
pub fn small_triangle(mirror: bool) -> State {
    let s = valley(
        &square(),
        m(mirror, [1.0, 0.0]),
        m(mirror, [0.0, 1.0]),
        m(mirror, [1.0, 1.0]),
    );
    valley(
        &s,
        m(mirror, [0.0, 0.0]),
        m(mirror, [1.0, 1.0]),
        m(mirror, [1.0, 0.0]),
    )
}

/// The midline route's start (`smallSquare`): folded in half twice.
pub fn small_square() -> State {
    let s = valley(&square(), [0.5, 0.0], [0.5, 1.0], [1.0, 0.5]);
    valley(&s, [0.0, 0.5], [1.0, 0.5], [0.5, 1.0])
}

/// The steps of a route: each parent and what landed on it.
pub struct Route {
    pub steps: Vec<(State, VertexFolded)>,
}

impl Route {
    pub fn last(&self) -> &State {
        &self.steps[self.steps.len() - 1].1.state
    }
}

/// Spike case 1b: the diagonal route squashed, turned over and squashed
/// again: the preliminary base (`mirror` folds the mirror image).
pub fn preliminary(mirror: bool) -> Route {
    let start = small_triangle(mirror);
    let first = squash(&start, m(mirror, [0.1, 0.5]));
    let turned = first.state.turn_over();
    let second = squash(&turned, m(mirror, [0.1, 0.7]));
    Route {
        steps: vec![(start, first), (turned, second)],
    }
}

/// Spike case 1a: the midline route squashed, turned and squashed: the
/// waterbomb base, not the preliminary one.
pub fn waterbomb() -> Route {
    let start = small_square();
    let first = squash(&start, [0.2, 0.1]);
    let turned = first.state.turn_over();
    let second = squash(&turned, [0.1, 0.2]);
    Route {
        steps: vec![(start, first), (turned, second)],
    }
}

/// The landmarks a petal fold on the preliminary base folds by (`cases.mjs`
/// case 2), in the model frame: the closed point T, the open corner, the
/// side corners, H's ends a tan(π/8)/2 along the closed edges from them,
/// and points to seed the kite precreases at.
pub struct PetalMarks {
    pub t: Point,
    pub open: Point,
    pub sides: [Point; 2],
    pub ends: [Point; 2],
    pub near: [Point; 2],
    pub petal: Point,
}

pub fn petal_marks(mirror: bool) -> PetalMarks {
    let t22 = (std::f64::consts::PI / 8.0).tan() * 0.5;
    let at = |p: Point| m(mirror, p);
    PetalMarks {
        t: at([0.5, 0.5]),
        open: at([0.0, 0.0]),
        sides: [at([0.0, 0.5]), at([0.5, 0.0])],
        ends: [at([t22, 0.5]), at([0.5, t22])],
        near: [at([0.03, 0.44]), at([0.44, 0.03])],
        petal: at([0.26, 0.2]),
    }
}

/// The kite precreases on the flap the viewer sees on top (each through its
/// top layer, which the closure takes with the one hinged to it).
pub fn kites(state: &State, marks: &PetalMarks) -> State {
    let mut s = state.clone();
    for k in 0..2 {
        let at = seen_top(&s, marks.near[k]);
        s = precrease(
            &s,
            marks.open,
            marks.ends[k],
            marks.sides[k],
            Seed::Depth { at, layers: 1 },
        );
    }
    s
}

/// A valley petal fold whose H is the precrease through the marks' ends.
pub fn petal_op(state: &State, marks: &PetalMarks) -> PetalFold {
    PetalFold {
        hinge: PetalHinge::Crease {
            line: line(marks.ends[0], marks.ends[1]),
        },
        petal: seen_top(state, marks.petal),
        direction: Direction::Valley,
    }
}

/// The same petal fold with H through the marks' ends, creased or not.
pub fn petal_points_op(state: &State, marks: &PetalMarks) -> PetalFold {
    PetalFold {
        hinge: PetalHinge::Points {
            from: marks.ends[0],
            to: marks.ends[1],
        },
        ..petal_op(state, marks)
    }
}

/// Spike case 2: the preliminary base, kite creases and H precreased, petal
/// folded; turned over, kite creases again, petal folded: the bird base.
/// The route's steps are the two petal folds.
pub fn bird_base(mirror: bool) -> Route {
    let marks = petal_marks(mirror);
    let base = preliminary(mirror).last().clone();
    let front = kites(&base, &marks);
    let front = precrease(&front, marks.ends[0], marks.ends[1], marks.t, Seed::All);
    let first = landed(front.petal_fold(&petal_op(&front, &marks), &VertexChoices::default()));
    let back = kites(&first.state.turn_over(), &marks);
    let second = landed(back.petal_fold(&petal_op(&back, &marks), &VertexChoices::default()));
    Route {
        steps: vec![(front, first), (back, second)],
    }
}

/// Spike case 2 with H named by its ends and never precreased: the
/// preliminary base petal folded with H through two points, turned over and
/// petal folded the same way. The kite creases are precreased first when
/// `kites_first`; otherwise the folds crease them too. The route's steps are
/// the two petal folds.
pub fn bird_base_points(mirror: bool, kites_first: bool) -> Route {
    let marks = petal_marks(mirror);
    let base = preliminary(mirror).last().clone();
    let front = if kites_first {
        kites(&base, &marks)
    } else {
        base
    };
    let first =
        landed(front.petal_fold(&petal_points_op(&front, &marks), &VertexChoices::default()));
    let turned = first.state.turn_over();
    let back = if kites_first {
        kites(&turned, &marks)
    } else {
        turned
    };
    let second =
        landed(back.petal_fold(&petal_points_op(&back, &marks), &VertexChoices::default()));
    Route {
        steps: vec![(front, first), (back, second)],
    }
}

/// The bird base's H at tan(π/8)/2 along each closed edge from its side
/// corner.
pub fn bird_base_share() -> f64 {
    (std::f64::consts::PI / 8.0).tan() * 0.5
}

/// The preliminary base, nothing precreased, and valley petal folds of its
/// front flap with H through two points `s` along each closed edge from its
/// side corner: one every fortieth of the sheet but the bird base's own, the
/// petal below H off the flap's centre crease.
pub fn petal_sweep() -> (State, Vec<(f64, PetalFold)>) {
    let base = preliminary(false).last().clone();
    let ops = (1..20)
        .map(|k| 0.5 * k as f64 / 20.0)
        .filter(|s| (s - bird_base_share()).abs() > 1e-3)
        .map(|s| {
            let op = PetalFold {
                hinge: PetalHinge::Points {
                    from: [s, 0.5],
                    to: [0.5, s],
                },
                petal: seen_top(&base, [0.55 * s, 0.45 * s]),
                direction: Direction::Valley,
            };
            (s, op)
        })
        .collect();
    (base, ops)
}

/// The landmarks of a petal fold on a doubled flap — the preliminary base's
/// front flap squashed, as in the frog base ([`squashed_flap`]) — in the
/// model frame. The squashed flap is a kite from the closed point T at
/// (1/2, 1/2) to the open corner at the origin; its top layer ends at a raw
/// edge across it, square to its centre line, and the layer under it runs
/// on to the open corner.
pub struct DoubledMarks {
    /// H's ends on the squash's creases, halfway from the closed point to
    /// the top layer's raw edge.
    pub ends: [Point; 2],
    /// The top layer's corner, where its raw edge meets the centre line.
    pub corner: Point,
    /// The second layer's corner: the open corner.
    pub open: Point,
    /// Below H on the top layer, between its kite creases.
    pub petal: Point,
    /// Per end, a point on the top layer between the closed edge below the
    /// end and the line from the open corner to the end, and the side
    /// corner beyond it: where the lower edges fold to the centre line.
    pub near: [Point; 2],
    pub sides: [Point; 2],
}

pub fn doubled_marks() -> DoubledMarks {
    let half = std::f64::consts::FRAC_1_SQRT_2 / 2.0;
    let r = (1.0 - std::f64::consts::FRAC_1_SQRT_2) / 2.0;
    DoubledMarks {
        ends: [[r, half], [half, r]],
        corner: [r, r],
        open: [0.0, 0.0],
        petal: [0.205, 0.177],
        near: [[0.0707, 0.2828], [0.2828, 0.0707]],
        sides: [[0.0, 2.0 * r], [2.0 * r, 0.0]],
    }
}

/// The preliminary base with its front flap squashed open, symmetric about
/// the base's centre line: a doubled flap, as the frog base's.
pub fn squashed_flap() -> State {
    squash(preliminary(false).last(), [0.3, 0.1]).state
}

/// The squashed flap's lower edges folded to its centre line and unfolded
/// (the frog base's precreases): a valley from the open corner to each of
/// H's ends through the flap's top two layers.
pub fn lower_edges_to_centre(state: &State, marks: &DoubledMarks) -> State {
    let mut s = state.clone();
    for k in 0..2 {
        let at = seen_top(&s, marks.near[k]);
        s = precrease(
            &s,
            marks.open,
            marks.ends[k],
            marks.sides[k],
            Seed::Depth { at, layers: 2 },
        );
    }
    s
}

/// A valley petal fold of the squashed flap with H through `ends`.
pub fn doubled_petal_op(state: &State, ends: [Point; 2], petal: Point) -> PetalFold {
    PetalFold {
        hinge: PetalHinge::Points {
            from: ends[0],
            to: ends[1],
        },
        petal: seen_top(state, petal),
        direction: Direction::Valley,
    }
}

/// The incenter and bisector rays of a triangle, with its emergent
/// candidates (degrees from the x axis, rounded).
pub fn candidates_of(state: &State, op: &RabbitEar) -> Vec<(i32, Point)> {
    let analysis = state
        .analyse_rabbit_ear(op)
        .unwrap_or_else(|e| panic!("{e}"));
    analysis
        .candidates
        .iter()
        .map(|&c| {
            (
                (c[1].atan2(c[0]).to_degrees().round() as i32).rem_euclid(360),
                c,
            )
        })
        .collect()
}

/// A rabbit ear case: its parent, the op with its emergent ray unset, and
/// the name the spike gave it.
pub struct EarCase {
    pub name: &'static str,
    pub state: State,
    pub op: RabbitEar,
}

fn ear(state: &State, corners: [Point; 3], layers: Seed, stayer_at: Point) -> RabbitEar {
    RabbitEar {
        corners,
        emergent: [1.0, 0.0],
        layers,
        stayer: seen_bottom(state, stayer_at),
        direction: Direction::Valley,
    }
}

/// The spike's cases 3a–3e: a two-layer triangle through both layers and
/// the top one; Beloch's incenter ear on the flat square; the fish base's
/// first ear; an ear on a kite flap.
pub fn ear_cases() -> Vec<EarCase> {
    let tri = valley(&square(), [1.0, 0.0], [0.0, 1.0], [1.0, 1.0]);
    let triangle = [[0.0, 0.0], [1.0, 0.0], [0.0, 1.0]];
    let top = seen_top(&tri, [0.3, 0.3]);
    let flat = precrease(&square(), [0.0, 0.0], [1.0, 1.0], [0.0, 1.0], Seed::All);
    let fish = precrease(&square(), [1.0, 0.0], [0.0, 1.0], [1.0, 1.0], Seed::All);
    let tq = (std::f64::consts::PI / 8.0).tan();
    let kite = precrease(&square(), [0.0, 0.0], [1.0, 1.0], [1.0, 0.0], Seed::All);
    let kite = valley(&kite, [0.0, 0.0], [1.0, tq], [1.0, 0.0]);
    let kite = valley(&kite, [0.0, 0.0], [tq, 1.0], [0.0, 1.0]);
    let kite_corners = [
        [0.0, 0.0],
        [1.0, tq],
        [
            std::f64::consts::FRAC_1_SQRT_2,
            std::f64::consts::FRAC_1_SQRT_2,
        ],
    ];
    let incenter = oristudio_fold::incenter(&kite_corners).unwrap_or_default();
    let flap = seen_top(&kite, incenter);
    vec![
        EarCase {
            name: "3a both layers",
            op: ear(&tri, triangle, Seed::All, [0.6, 0.35]),
            state: tri.clone(),
        },
        EarCase {
            name: "3b top layer",
            op: ear(
                &tri,
                triangle,
                Seed::Depth { at: top, layers: 1 },
                [0.6, 0.35],
            ),
            state: tri,
        },
        EarCase {
            name: "3c flat square",
            op: ear(
                &flat,
                [[0.0, 0.0], [1.0, 0.0], [1.0, 1.0]],
                Seed::Flaps {
                    at: vec![[0.8, 0.2]],
                },
                [0.2, 0.8],
            ),
            state: flat,
        },
        EarCase {
            name: "3d fish ear 1",
            op: ear(
                &fish,
                triangle,
                Seed::Flaps {
                    at: vec![[0.2, 0.2]],
                },
                [0.6, 0.6],
            ),
            state: fish,
        },
        EarCase {
            name: "3e kite flap",
            op: ear(
                &kite,
                kite_corners,
                Seed::Flaps { at: vec![flap] },
                [0.55, 0.27],
            ),
            state: kite,
        },
    ]
}

/// Cases 3a–3d folded the other way: a mountain ear through both layers of
/// the two-layer triangle, through its bottom layer alone (the layer
/// nearest the mountain's side, as the top one is a valley's), and on the
/// flat square and the fish base, the paper that stays seen from the other
/// side.
pub fn mountain_ear_cases() -> Vec<EarCase> {
    let tri = valley(&square(), [1.0, 0.0], [0.0, 1.0], [1.0, 1.0]);
    let ear = |state: &State, layers: Seed| RabbitEar {
        corners: [[0.0, 0.0], [1.0, 0.0], [0.0, 1.0]],
        emergent: [1.0, 0.0],
        layers,
        stayer: seen_top(state, [0.6, 0.35]),
        direction: Direction::Mountain,
    };
    let bottom = seen_bottom(&tri, [0.3, 0.3]);
    let mut out = vec![
        EarCase {
            name: "3a both layers, mountain",
            op: ear(&tri, Seed::All),
            state: tri.clone(),
        },
        EarCase {
            name: "3b bottom layer, mountain",
            op: ear(
                &tri,
                Seed::Depth {
                    at: bottom,
                    layers: 1,
                },
            ),
            state: tri,
        },
    ];
    for valley in ear_cases() {
        let name = match valley.name {
            "3c flat square" => "3c flat square, mountain",
            "3d fish ear 1" => "3d fish ear 1, mountain",
            _ => continue,
        };
        out.push(EarCase {
            name,
            op: RabbitEar {
                direction: Direction::Mountain,
                ..valley.op
            },
            state: valley.state,
        });
    }
    out
}

/// Spike case 3f: a free four-ray vertex on the flat square (Beloch's
/// swivel-rabbit), its emergent ray unset.
pub fn swivel_case() -> (State, Swivel) {
    let h = 0.6;
    (
        square(),
        Swivel {
            vertex: [0.5, h / 2.0],
            toward: [[1.0, h], [0.0, h], [0.5, 0.0]],
            emergent: [1.0, 0.0],
            layers: Seed::All,
            stayer: [0.3, 0.9],
            direction: Direction::Valley,
        },
    )
}

// --- The swivel by its edge (`compound::swivel`) ----------------------------

use oristudio_fold::{SwivelByEdge, SwivelKind};

/// A swivel by its edge: its parent, the op, and the sheet segment of the
/// edge it names (its straight run).
pub struct EdgeSwivelCase {
    pub name: &'static str,
    pub state: State,
    pub op: SwivelByEdge,
    pub edge: [Point; 2],
}

/// The rabbit ear's inradius on a right isosceles triangle with legs 1.
pub fn inradius() -> f64 {
    (2.0 - std::f64::consts::SQRT_2) / 2.0
}

/// A valley swivel by its edge through every layer at its vertex.
pub fn by_edge(pivot: Point, edge: Point, target: Line) -> SwivelByEdge {
    SwivelByEdge {
        pivot,
        edge,
        target,
        layers: Seed::All,
        ridge: None,
        direction: Direction::Valley,
        fold: None,
        kind: SwivelKind::Open,
    }
}

/// The flat square with its diagonal a c (0, 0)–(1, 1) precreased: a centre
/// crease to swivel an edge onto.
pub fn diagonal_square() -> State {
    precrease(&square(), [0.0, 0.0], [1.0, 1.0], [0.0, 1.0], Seed::All)
}

/// The flat square with b d (1, 0)–(0, 1) precreased: the fish base's.
pub fn fish_square() -> State {
    precrease(&square(), [1.0, 0.0], [0.0, 1.0], [1.0, 1.0], Seed::All)
}

/// The fish base's second swivel, on the state its first landed: the top
/// edge onto b d, pivoting at the upper triangle's incenter, through the
/// upper triangle's layer (as spike case 3d's second ear).
pub fn fish_second() -> SwivelByEdge {
    let r = inradius();
    SwivelByEdge {
        layers: Seed::Flaps {
            at: vec![[0.8, 0.8]],
        },
        ..by_edge([1.0 - r, 1.0 - r], [0.5, 1.0], line([1.0, 0.0], [0.0, 1.0]))
    }
}

/// The classic swivels by their edge (the module docs of
/// `compound::swivel`), each through every layer at its vertex:
///
/// - **the rabbit ear** at the incenter of the flat square's half a b c,
///   the bottom edge onto the diagonal (spike case 3c's 270° ear);
/// - **the fish base's first ear**, the left edge onto b d at the incenter
///   of a b d (case 3d's 180° ear; [`fish_second`] is the second);
/// - **the bottom edge onto the centre crease** off the incenter, past it
///   along the bisector at x = 0.8: a swivel that is no rabbit ear;
/// - **a two-layer flap**: the square folded on b d, its raw bottom edge
///   onto the folded edge b d off the incenter;
/// - **a folded edge onto a raw one**: that flap's folded edge b d onto its
///   bottom edge's line;
/// - **the flat square at Beloch's `swivel-rabbit` pivot** (0.5, 0.3), the
///   bottom edge onto where Beloch's swivel lands it: the reflection of a b
///   across the hinge from b — the edge form computes its hinge up the
///   spine where Beloch's runs free.
pub fn edge_swivel_cases() -> Vec<EdgeSwivelCase> {
    let r = inradius();
    let t22 = (std::f64::consts::PI / 8.0).tan();
    let diagonal = line([0.0, 0.0], [1.0, 1.0]);
    let bd = line([1.0, 0.0], [0.0, 1.0]);
    let ab = line([0.0, 0.0], [1.0, 0.0]);
    let bottom = [[0.0, 0.0], [1.0, 0.0]];
    let tri = valley(&square(), [1.0, 0.0], [0.0, 1.0], [1.0, 1.0]);
    let hinge_b = line([1.0, 0.0], [0.0, 0.6]);
    let beloch_target = hinge_b
        .reflect_line(&ab)
        .unwrap_or_else(|| panic!("no reflection"));
    vec![
        EdgeSwivelCase {
            name: "rabbit ear on the diagonal",
            state: diagonal_square(),
            op: by_edge([1.0 - r, r], [0.5, 0.0], diagonal),
            edge: bottom,
        },
        EdgeSwivelCase {
            name: "fish ear 1",
            state: fish_square(),
            op: by_edge([r, r], [0.0, 0.5], bd),
            edge: [[0.0, 0.0], [0.0, 1.0]],
        },
        EdgeSwivelCase {
            name: "bottom edge onto the centre crease",
            state: diagonal_square(),
            op: by_edge([0.8, 0.8 * t22], [0.5, 0.0], diagonal),
            edge: bottom,
        },
        EdgeSwivelCase {
            name: "two-layer flap",
            op: by_edge([0.15, 0.15], [0.5, 0.0], bd),
            state: tri.clone(),
            edge: bottom,
        },
        EdgeSwivelCase {
            name: "folded edge onto a raw one",
            op: by_edge([0.4, 0.2], [0.5, 0.5], ab),
            state: tri,
            edge: [[1.0, 0.0], [0.0, 1.0]],
        },
        EdgeSwivelCase {
            name: "at Beloch's swivel-rabbit pivot",
            state: square(),
            op: by_edge([0.5, 0.3], [0.5, 0.0], beloch_target),
            edge: bottom,
        },
    ]
}

// --- The swivel on a folded edge (`compound::swivel_on_edge`) ---------------

use oristudio_fold::{ReverseChoices, ReverseFold, ReverseKind, ReverseOutcome};

/// An inside reverse fold of every layer along `p q`, the tip on `toward`'s
/// side.
pub fn inside_reverse(state: &State, p: Point, q: Point, toward: Point) -> State {
    let l = line(p, q);
    let op = ReverseFold {
        line: l,
        side: side(&l, toward),
        anchor: Seed::All,
        kind: ReverseKind::Inside,
    };
    match state.reverse_fold(&op, &ReverseChoices::default()) {
        Ok(ReverseOutcome::Landed(folded)) => folded.state,
        Ok(_) => panic!("the reverse fold leaves a choice"),
        Err(e) => panic!("{e:?}"),
    }
}

/// tan(π/8): where a corner's bisector crosses the square's far edge.
pub fn t22() -> f64 {
    (std::f64::consts::PI / 8.0).tan()
}

/// The owner's `squash.osf` (the swivel-on-edge example's start), folded
/// through the engine: the square valley-folded on b d, a c precreased, the
/// two inside reverses that make the preliminary base (its closed point the
/// sheet's centre, its open corner the four corners), turned 1/8 of a turn
/// counter-clockwise so the open corner points down, and the front flap on
/// the right squashed into a kite.
pub fn abrashi_squash() -> State {
    let s = valley(&square(), [1.0, 0.0], [0.0, 1.0], [1.0, 1.0]);
    let s = precrease(&s, [0.0, 0.0], [1.0, 1.0], [1.0, 0.0], Seed::All);
    let s = inside_reverse(&s, [0.5, 0.0], [0.5, 1.0], [1.0, 0.2]);
    let s = inside_reverse(&s, [0.0, 0.5], [1.0, 0.5], [0.2, 1.0]);
    let s = s.rotate(std::f64::consts::FRAC_PI_4);
    landed(s.squash(
        &Squash {
            flap: [0.8521078475219173, 0.5697560410122267],
            target: None,
            direction: Direction::Valley,
            hinge: None,
            opening: None,
        },
        &VertexChoices::default(),
    ))
    .state
}

/// A swivel on a folded edge: its parent, the op (valley), the sheet
/// segment of the edge it names and of the folded edge its creases meet on.
pub struct FoldSwivelCase {
    pub name: &'static str,
    pub state: State,
    pub op: SwivelByEdge,
    pub edge: [Point; 2],
    pub fold: [Point; 2],
}

/// A valley swivel whose creases meet on the folded crease through the
/// sheet point `fold`, laying the edge through the sheet point `edge` on
/// the line of the crease through the sheet point `onto`.
pub fn on_fold(state: &State, fold: Point, edge: Point, onto: Point) -> SwivelByEdge {
    let target = state
        .crease_at(onto)
        .and_then(|c| state.crease_line(c.id))
        .unwrap_or_else(|| panic!("no crease at {onto:?}"));
    SwivelByEdge {
        pivot: state
            .resolve_point(fold)
            .unwrap_or_else(|| panic!("{fold:?} is off the paper")),
        edge,
        target,
        layers: Seed::All,
        ridge: None,
        direction: Direction::Valley,
        fold: Some(fold),
        kind: SwivelKind::Open,
    }
}

/// The kite base: a c precreased, then the bottom and left edges valley
/// folded onto it, their flaps hinged on the kite creases a q₁ and a q₂
/// (q₁ = (1, tan π/8), q₂ = (tan π/8, 1)).
pub fn kite_base() -> State {
    let t = t22();
    let s = precrease(&square(), [0.0, 0.0], [1.0, 1.0], [1.0, 0.0], Seed::All);
    let s = valley(&s, [0.0, 0.0], [1.0, t], [1.0, 0.0]);
    valley(&s, [0.0, 0.0], [t, 1.0], [0.0, 1.0])
}

/// The classic swivels on a folded edge (the module docs of
/// `compound::swivel_on_edge`):
///
/// - **Abrashi's "What is Swivel fold?"** on the owner's squashed
///   preliminary base ([`abrashi_squash`]): the kite's lower-left edge onto
///   the centre line, the creases meeting on its upper-left (folded) edge:
///   the swivel turns about the bottom tip, the top layer folds up along the
///   line to the kite's right corner;
/// - **the kite base narrowed at c**: the right edge's part q₁ c onto the
///   diagonal a c, its creases meeting on the kite crease a q₁ where the
///   bisector from c crosses it, the flap over it folding across the
///   diagonal; and the same on the other side (q₂ c, on a q₂).
pub fn fold_swivel_cases() -> Vec<FoldSwivelCase> {
    let t = t22();
    let squashed = abrashi_squash();
    let h = 1.0 / std::f64::consts::SQRT_2;
    let kite = kite_base();
    vec![
        FoldSwivelCase {
            name: "Abrashi's swivel",
            op: on_fold(
                &squashed,
                [0.75, (0.5 + h) / 2.0],
                [1.0, (h + 1.0) / 2.0],
                [0.75, 0.5],
            ),
            state: squashed,
            edge: [[1.0, h], [1.0, 1.0]],
            fold: [[0.5, 0.5], [1.0, h]],
        },
        FoldSwivelCase {
            name: "kite narrowed at c, right",
            op: on_fold(&kite, [0.5, t / 2.0], [1.0, (t + 1.0) / 2.0], [0.5, 0.5]),
            state: kite.clone(),
            edge: [[1.0, t], [1.0, 1.0]],
            fold: [[0.0, 0.0], [1.0, t]],
        },
        FoldSwivelCase {
            name: "kite narrowed at c, left",
            op: on_fold(&kite, [t / 2.0, 0.5], [(t + 1.0) / 2.0, 1.0], [0.5, 0.5]),
            state: kite,
            edge: [[t, 1.0], [1.0, 1.0]],
            fold: [[0.0, 0.0], [t, 1.0]],
        },
    ]
}

// --- Two pockets on one lower layer (`compound::squash`) ----------------------

/// A plain fold of every layer along the line through the sheet points `p`
/// and `q`'s images, `toward`'s image moving.
fn fold_through(state: &State, [p, q, toward]: [Point; 3], direction: Direction) -> State {
    let image = |s: Point| {
        state
            .image_of(s)
            .unwrap_or_else(|| panic!("no paper at {s:?}"))
    };
    let l = line(image(p), image(q));
    state
        .fold(&PlainFold::new(l, side(&l, image(toward)), direction))
        .unwrap_or_else(|e| panic!("{e}"))
        .state
}

/// An inside reverse fold of every layer along the line through the sheet
/// points `p` and `q`'s images, `tip`'s image on the tip side, its flap
/// opened the first way that lands.
fn inside_reverse_through(state: &State, [p, q, tip]: [Point; 3]) -> State {
    let image = |s: Point| {
        state
            .image_of(s)
            .unwrap_or_else(|| panic!("no paper at {s:?}"))
    };
    let l = line(image(p), image(q));
    let op = ReverseFold {
        line: l,
        side: side(&l, image(tip)),
        anchor: Seed::All,
        kind: ReverseKind::Inside,
    };
    let analysis = state.analyse_reverse(&op).unwrap_or_else(|e| panic!("{e}"));
    for opening in analysis.flaps.iter().flat_map(|f| &f.openings) {
        let choices = ReverseChoices {
            openings: vec![opening.stored.clone()],
            order: None,
        };
        if let Ok(ReverseOutcome::Landed(folded)) = state.reverse_fold(&op, &choices) {
            return folded.state;
        }
    }
    panic!("no opening of the reverse fold lands")
}

/// The square's corners folded to its centre, valleys, then collapsed into
/// a preliminary base behind: in half on the midline y = 1/2, the lower
/// half behind, and its two side corners reversed inside on the book folds.
/// Its front panel (the blintzed square's top quarter, flat, between the
/// side corners (1/4, 3/4) and (3/4, 3/4)) carries two blintz flaps, the
/// doors, each joined to the panel along an upper edge and wrapped with it
/// round a lower edge: two pockets on one lower layer. `mirror` folds the
/// mirror image.
pub fn two_pockets(mirror: bool) -> State {
    let m = |p| m(mirror, p);
    let mut s = square();
    for [p, q, toward] in [
        [[0.1, 0.6], [0.4, 0.9], [0.1, 0.9]],
        [[0.6, 0.9], [0.9, 0.6], [0.9, 0.9]],
        [[0.9, 0.4], [0.6, 0.1], [0.9, 0.1]],
        [[0.4, 0.1], [0.1, 0.4], [0.1, 0.1]],
    ] {
        s = fold_through(&s, [m(p), m(q), m(toward)], Direction::Valley);
    }
    s = fold_through(
        &s,
        [m([0.1, 0.5]), m([0.9, 0.5]), m([0.5, 0.2])],
        Direction::Mountain,
    );
    s = inside_reverse_through(&s, [m([0.05, 0.05]), m([0.2, 0.2]), m([0.05, 0.35])]);
    inside_reverse_through(&s, [m([0.95, 0.05]), m([0.8, 0.2]), m([0.95, 0.35])])
}

/// Model points over [`two_pockets`]' doors as the viewer sees them: the
/// right door above and below the side corners' diagonal, then the left.
pub const DOORS: [Point; 4] = [[0.583, 0.85], [0.583, 0.65], [0.417, 0.85], [0.417, 0.65]];

// --- A closed pocket (`compound::squash_closed`) -----------------------------

/// [`paper_hat`]'s sheet width (its height is 1) and the line its brims
/// fold up on.
pub const HAT_WIDTH: f64 = 0.625;
pub const HAT_BRIM: f64 = 0.5 - HAT_WIDTH / 2.0;

/// A plain fold along `p q` of the layers `seed` names, `toward`'s side moving.
fn fold_seeded(
    state: &State,
    [p, q, toward]: [Point; 3],
    direction: Direction,
    seed: Seed,
) -> State {
    let l = line(p, q);
    state
        .fold(&PlainFold::new(l, side(&l, toward), direction).with_seed(seed))
        .unwrap_or_else(|e| panic!("{e}"))
        .state
}

/// A paper hat from a 1 × 1.6 rectangle (`HAT_WIDTH` × 1): the centre line
/// precreased, the top half folded down over the bottom, its two top corners
/// down to the centre line, the front's strip below them up over the corners
/// and the back's behind. A closed pocket: its front and back walls are
/// joined along both slanted edges, through the corner flaps folded onto
/// the front.
pub fn paper_hat() -> State {
    let (w, c, b) = (HAT_WIDTH, HAT_WIDTH / 2.0, HAT_BRIM);
    let s = precrease(&square_of(w), [c, 0.0], [c, 1.0], [0.05, 0.5], Seed::All);
    let s = valley(&s, [0.0, 0.5], [w, 0.5], [c, 0.9]);
    let s = valley(&s, [c, 0.5], [0.0, b], [0.02, 0.48]);
    let s = valley(&s, [c, 0.5], [w, b], [w - 0.02, 0.48]);
    let strip = [0.2, b / 2.0];
    let front = seen_top(&s, strip);
    let s = fold_seeded(
        &s,
        [[0.0, b], [w, b], strip],
        Direction::Valley,
        Seed::Depth {
            at: front,
            layers: 1,
        },
    );
    fold_seeded(
        &s,
        [[0.0, b], [w, b], strip],
        Direction::Mountain,
        Seed::All,
    )
}

/// Model points on [`paper_hat`]'s right and left halves, above the brims.
pub const HAT_RIGHT: Point = [0.34, 0.42];
pub const HAT_LEFT: Point = [0.285, 0.42];

/// [`paper_hat`] squashed into a square from its right half (a valley,
/// opening under its top three layers: the corner flap's two plies and the
/// front wall), the first order; then the square's two flaps by its meeting
/// corner folded up along the diagonal through its free corners, the front
/// one and the back one: a triangle, a closed pocket of two eight-ply walls.
pub fn hat_triangle() -> State {
    let hat = paper_hat();
    let op = Squash {
        flap: seen_top(&hat, HAT_RIGHT),
        target: None,
        direction: Direction::Valley,
        hinge: None,
        opening: Some(3),
    };
    let square = every(hat.squash(&op, &VertexChoices::default()))
        .into_iter()
        .next()
        .unwrap_or_else(|| panic!("the hat does not squash"))
        .state;
    let (c, b) = (HAT_WIDTH / 2.0, HAT_BRIM);
    let corner = [0.05, b + 0.05];
    let diagonal = [[0.0, 0.5], [c, b], corner];
    let near = seen_top(&square, corner);
    let s = fold_seeded(
        &square,
        diagonal,
        Direction::Valley,
        Seed::Flaps { at: vec![near] },
    );
    let far = seen_bottom(&s, corner);
    fold_seeded(
        &s,
        diagonal,
        Direction::Mountain,
        Seed::Flaps { at: vec![far] },
    )
}

/// A model point on [`hat_triangle`]'s half nearer its meeting edge, where
/// eight layers lie.
pub const TRIANGLE_HALF: Point = [0.25, 0.3];

/// A flat `width` × 1 rectangle, front side up.
fn square_of(width: f64) -> State {
    State::flat(
        Sheet::rectangle(width, 1.0).unwrap_or_else(|e| panic!("{e}")),
        StartSide::Front,
    )
    .unwrap_or_else(|e| panic!("{e}"))
}

// ---------------------------------------------------------------------------
// Flaps the squash reads wider at one vertex (`compound::squash_wider`)

/// [`pleated_walls`]' flap, in its construction's frame: the triangle the
/// four plies lie over, its corner on the sheet's left edge (the spine's far
/// end), the corner where the spine meets the hinge (the vertex) and the
/// hinge's far end.
pub const PLEAT_EDGE: Point = [0.0, 0.5];
pub const PLEAT_VERTEX: Point = [0.5, 0.5];
pub const PLEAT_HINGE_END: Point = [0.5, 0.0];

/// A fan of four 45° wedges round the middle of the square's left edge,
/// folded flat as a pleat — the top corner down onto the next wedge, the top
/// half behind, the bottom corner up — so four plies lie over one triangle
/// ([`PLEAT_EDGE`], [`PLEAT_HINGE_END`], [`PLEAT_VERTEX`]); then the paper
/// beyond the triangle's right edge folded behind, every layer: the hinge.
/// A flap whose walls are two plies each that do not nest: each outer ply is
/// folded onto its own wall's inner one, on the triangle's diagonal edge,
/// and only the inner two are joined across the opening, on its top edge
/// (the spine). The top two share a crease, so the squash always read them
/// as a two-layer flap, held off its hinge. `mirror` folds the mirror image
/// in x ↦ 1 − x.
pub fn pleated_walls(mirror: bool) -> State {
    let at = |p: Point| m(mirror, p);
    let s = pleat(&square(), &at);
    let s = fold_seeded(
        &s,
        [at(PLEAT_EDGE), at(PLEAT_HINGE_END), at([0.05, 0.05])],
        Direction::Valley,
        Seed::All,
    );
    fold_seeded(
        &s,
        [at(PLEAT_HINGE_END), at([0.5, 1.0]), at([0.9, 0.4])],
        Direction::Mountain,
        Seed::All,
    )
}

/// [`pleated_walls_across`]' frame: its construction's points (the
/// square's, with the bottom edge slanting down to y = −0.3 at the left) on
/// the unit sheet.
pub fn pleat_across(p: Point) -> Point {
    [p[0] / 1.3, (p[1] + 0.3) / 1.3]
}

/// [`pleated_walls`] on a sheet whose bottom edge slants, so the bottom
/// corner's wedge runs on past the triangle's right edge: the hinge folded
/// behind before that corner comes up, it leaves the top ply running on
/// across the hinge, loose beyond it, the ply under it folded over it. Its
/// points are [`pleat_across`]'s.
pub fn pleated_walls_across() -> State {
    let at = pleat_across;
    let sheet = Sheet::polygon(vec![
        at([0.0, -0.3]),
        at([1.0, 0.3]),
        at([1.0, 1.0]),
        at([0.0, 1.0]),
    ])
    .unwrap_or_else(|e| panic!("{e}"));
    let flat = State::flat(sheet, StartSide::Front).unwrap_or_else(|e| panic!("{e}"));
    let s = pleat(&flat, &at);
    let s = fold_seeded(
        &s,
        [at(PLEAT_HINGE_END), at([0.5, 1.0]), at([0.9, 0.4])],
        Direction::Mountain,
        Seed::All,
    );
    let corner = at([0.05, -0.1]);
    fold_seeded(
        &s,
        [at(PLEAT_EDGE), at(PLEAT_HINGE_END), corner],
        Direction::Valley,
        Seed::Depth {
            at: corner,
            layers: 1,
        },
    )
}

/// The pleat's first two folds: the top corner's wedge down onto the next
/// one, then the top half behind.
fn pleat(state: &State, at: &dyn Fn(Point) -> Point) -> State {
    let s = fold_seeded(
        state,
        [at(PLEAT_EDGE), at([0.5, 1.0]), at([0.05, 0.95])],
        Direction::Valley,
        Seed::All,
    );
    fold_seeded(
        &s,
        [at(PLEAT_EDGE), at([1.0, 0.5]), at([0.5, 0.9])],
        Direction::Mountain,
        Seed::All,
    )
}

/// How far from the corner [`kite_point`]'s point is folded over.
pub const KITE_HINGE: f64 = 0.4;

/// Where [`kite_point`]'s hinge meets its spine, the corner's bisector:
/// the vertex its squash reads. `mirror` as for [`kite_point`].
pub fn kite_vertex(mirror: bool) -> Point {
    m(
        mirror,
        [KITE_HINGE, KITE_HINGE * (std::f64::consts::PI / 8.0).tan()],
    )
}

/// The point of a kite: the square folded on its diagonal, both layers then
/// on the corner's bisector, and the four-ply point folded over, every
/// layer, square to the bottom edge [`KITE_HINGE`] from the corner. A flap
/// whose walls nest — each ply wrapped round its mirror on the bisector,
/// the spine — and whose lower wall is closed at the point, its two plies
/// folded there on the diagonal: that fold of the wall on itself is no
/// hinge, so the flap squashes only at the spine's other end, the vertex
/// ([`kite_vertex`]). `mirror` folds the mirror image in x ↦ 1 − x.
pub fn kite_point(mirror: bool) -> State {
    let at = |p: Point| m(mirror, p);
    let s = fold_seeded(
        &square(),
        [at([0.0, 0.0]), at([1.0, 1.0]), at([0.2, 0.8])],
        Direction::Valley,
        Seed::All,
    );
    let s = fold_seeded(
        &s,
        [
            at([0.0, 0.0]),
            at([1.0, (std::f64::consts::PI / 8.0).tan()]),
            at([0.9, 0.6]),
        ],
        Direction::Valley,
        Seed::All,
    );
    fold_seeded(
        &s,
        [
            at([KITE_HINGE, 0.0]),
            at([KITE_HINGE, 1.0]),
            at([0.05, 0.01]),
        ],
        Direction::Valley,
        Seed::All,
    )
}

/// Where [`pleated_strip`]'s spine meets its hinge: the vertex its squash
/// reads, unmirrored.
pub const STRIP_VERTEX: Point = [0.6, 0.5];

/// The square's right strip pleated onto the sheet beside it in four plies
/// 0.1 wide — folded over on x = 0.6, then back and forth on x = 0.5 and
/// x = 0.6, the top ply each time — then everything below y = 0.5 folded
/// behind, every layer: the hinge. A flap whose walls are two plies each,
/// joined on x = 0.6 (the spine), the top ply's raw edge there too; the
/// sheet under the bottom ply is folded to it on the spine as well, turned
/// away from the opening, so it is the lower wall's paper. A synthetic
/// stand-in for a kite's layers pleated onto the half of a model they lie
/// on. `mirror` folds the mirror image in x ↦ 1 − x.
pub fn pleated_strip(mirror: bool) -> State {
    let at = |p: Point| m(mirror, p);
    let top = |sheet: Point| Seed::Depth {
        at: at(sheet),
        layers: 1,
    };
    let s = fold_seeded(
        &square(),
        [at([0.6, 0.0]), at([0.6, 1.0]), at([0.9, 0.5])],
        Direction::Valley,
        Seed::All,
    );
    let s = fold_seeded(
        &s,
        [at([0.5, 0.0]), at([0.5, 1.0]), at([0.3, 0.5])],
        Direction::Valley,
        top([0.9, 0.5]),
    );
    let s = fold_seeded(
        &s,
        [at([0.6, 0.0]), at([0.6, 1.0]), at([0.7, 0.5])],
        Direction::Valley,
        top([0.9, 0.5]),
    );
    let s = fold_seeded(
        &s,
        [at([0.5, 0.0]), at([0.5, 1.0]), at([0.45, 0.5])],
        Direction::Valley,
        top([0.95, 0.5]),
    );
    fold_seeded(
        &s,
        [at([0.0, 0.5]), at([1.0, 0.5]), at([0.5, 0.1])],
        Direction::Mountain,
        Seed::All,
    )
}

// ---------------------------------------------------------------------------
// A drawn hinge across walls of several plies (`compound::squash`)

/// [`doubled_corner`]'s corner flap: the line its raw edge lies on, the
/// hinge a folder draws, from the flap's corner on the bottom edge to its
/// apex, where that edge meets the fold through the flap (the vertex).
pub const CORNER_HINGE: [Point; 2] = [[0.5, 0.0], [0.5, 0.5]];
pub const CORNER_VERTEX: Point = [0.5, 0.5];

/// The square's bottom-right corner folded up onto the centre, then the
/// square folded in half behind on the anti-diagonal, through the corner
/// flap: four plies over the flap's front half, the triangle
/// (`CORNER_HINGE[0]`, (0.75, 0.25), [`CORNER_VERTEX`]). Its walls nest on
/// the anti-diagonal, the spine — the flap and the paper under it, each
/// wrapped round its own half behind — but its top two plies share the
/// corner's fold, so the squash reads them as a two-layer flap, held off
/// its hinge by the fold behind. A synthetic stand-in for a model's corner
/// flap doubled by the fold that halves the model, squashed about its raw
/// edge. `mirror` folds the mirror image in x ↦ 1 − x.
pub fn doubled_corner(mirror: bool) -> State {
    let at = |p: Point| m(mirror, p);
    let s = fold_seeded(
        &square(),
        [at([0.5, 0.0]), at([1.0, 0.5]), at([0.95, 0.05])],
        Direction::Valley,
        Seed::All,
    );
    fold_seeded(
        &s,
        [at([0.0, 1.0]), at([1.0, 0.0]), at([0.9, 0.9])],
        Direction::Mountain,
        Seed::All,
    )
}

/// The valley squash of [`doubled_corner`]'s flap, named at `at` (a point of
/// the unmirrored flap), about the hinge a folder draws along its raw edge
/// ([`CORNER_HINGE`]).
pub fn drawn_corner_squash(state: &State, mirror: bool, at: Point) -> Squash {
    let [p, q] = CORNER_HINGE.map(|p| m(mirror, p));
    Squash {
        hinge: Some(line(p, q)),
        ..squash_op(state, m(mirror, at), None)
    }
}
